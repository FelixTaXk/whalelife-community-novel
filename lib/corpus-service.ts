/*! 小说写作 plugin · 主动学习编排：上传入库、链接抓取、按题材采集（默认/自定义站点、完本筛选）、整本连续学习、特定小说搜索、日志、启停、偏好、删除与检索。 */

import { randomUUID } from 'node:crypto';
import type { Context } from '../../../core/context.ts';
import type { BookCrawlTask, CorpusSample, CorpusSource, GenreId, GlobalConfig, LearningLogEntry, Preference, Work } from './types.ts';
import { genreLabel } from './types.ts';
import { buildWorkQuery, ingestSample, retrieve } from './corpus.ts';
import { checkNovelProse, checkSearchCandidate, isListingLikeUrl, refineSearchQuery } from './web-filter.ts';
import {
  WEB_SITES, cleanNovelTitle, customSiteToDef, deriveBookTitle, extractBookLinks, extractChapterLinks, extractNextChapterLink,
  extractNextPageLink, normalizeCustomWebSites, pickFirstChapterUrl, resolveGenre, siteBookId, siteGenrePage,
  type ChapterLink, type WebSiteDef,
} from './web-sites.ts';
import { Store } from './store.ts';

function newId(prefix = 's'): string {
  return `${prefix}${randomUUID().slice(0, 8)}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 宿主「网上冲浪」插件服务的最小接口子集（可选依赖，不在本插件内自带联网实现）。 */
export interface SurfPageLink { text: string; url: string }
export interface SurfReadData {
  pageRef: string;
  url: string;
  title: string;
  text: string;
  nextOffset?: number;
  truncated: boolean;
  links?: SurfPageLink[];
}
export interface SurfSearchItem { title: string; url: string; snippet: string }
export interface SurfLike {
  read(input: { url?: string; pageRef?: string; offset?: number; sessionId: string }, options?: { signal?: AbortSignal }):
    Promise<{ status: 'ok'; data: SurfReadData } | { status: 'error'; error: { code: string; message: string } }>;
  search(input: { query: string; limit?: number; sessionId: string }, options?: { signal?: AbortSignal }):
    Promise<{ status: 'ok'; data: { results: SurfSearchItem[] } } | { status: 'error'; error: { code: string; message: string } }>;
  status?(): { ready?: boolean };
}

export type LinkImportResult = { sample: CorpusSample; truncated: boolean };
export type SiteLearnRun = {
  siteId: string;
  name: string;
  genreUrl: string;
  found: number;
  added: number;
  failed: number;
  skipped?: string;
  error?: string;
};
export type BookLearnProgress = {
  title: string;
  siteName: string;
  bookUrl: string;
  genreLabel: string;
  onlyCompleted: boolean;
  readChapters: number;
  addedChapters: number;
  done: boolean;
};
export type CrawlSummary = {
  bookTitle: string;
  siteName: string;
  genreLabel: string;
  onlyCompleted: boolean;
  readChapters: number;
  addedChapters: number;
  status: 'reading' | 'done';
  updatedAt: string;
};
export type WebLearnResult = {
  mode: 'sites' | 'search' | 'book';
  query: string;
  /** search 模式下的改写检索词；sites / book 模式为空字符串。 */
  searchQuery: string;
  genre?: GenreId;
  genreLabel?: string;
  found: number;
  added: number;
  failed: number;
  logs: LearningLogEntry[];
  /** sites 模式下的逐站结果。 */
  sites?: SiteLearnRun[];
  /** book（整本连续学习）模式下的本书进度。 */
  book?: BookLearnProgress;
};

const SURF_UNAVAILABLE = '宿主未安装或未启用「网上冲浪」插件，链接抓取与联网检索暂不可用';
const MAX_PAGE_CHARS = 24000;
const MAX_SAMPLE_CHARS = 120000;
const MAX_BOOKS_PER_SITE = 4;
const MAX_CANDIDATES_PER_SITE = 8;
const MAX_CRAWL_TASKS = 30;

/** 校验并规范化 http/https 链接。 */
export function normalizeHttpUrl(input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) throw Error('请输入小说链接');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw Error('链接格式不正确，需要以 http:// 或 https:// 开头');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Error('只支持 http 或 https 链接');
  return url.href;
}

function titleOrFallback(title: unknown, pageTitle: string, url: string): string {
  const given = typeof title === 'string' ? title.trim() : '';
  const fromPage = pageTitle.trim();
  if (given) return given.slice(0, 40);
  if (fromPage) return fromPage.slice(0, 40);
  try { return new URL(url).hostname.slice(0, 40); } catch { return '链接样本'; }
}

type SiteState = {
  site: WebSiteDef;
  run: SiteLearnRun;
  books: string[];
  bookIndex: number;
  booksLoaded: number;
  chapters: ChapterLink[];
  chapterIndex: number;
  attempts: number;
  dead: boolean;
};

export class CorpusService {
  private ctx: Context;
  private store: Store;
  private getSurf: () => SurfLike | null;
  private getConfig: () => GlobalConfig | null;
  // 语料与日志的写入串行化，避免上传、链接抓取与联网采集并发时互相覆盖。
  private chain: Promise<void> = Promise.resolve();

  constructor(ctx: Context, store: Store, getSurf?: () => SurfLike | null, getConfig?: () => GlobalConfig | null) {
    this.ctx = ctx;
    this.store = store;
    this.getSurf = getSurf ?? (() => null);
    this.getConfig = getConfig ?? (() => null);
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  private async writeLog(input: {
    trigger: CorpusSource;
    ok: boolean;
    title?: string;
    sourceRef?: string;
    chars?: number;
    chunks?: number;
    tags?: string[];
    error?: string;
  }): Promise<LearningLogEntry> {
    const entry: LearningLogEntry = {
      id: newId('l'),
      at: new Date().toISOString(),
      trigger: input.trigger,
      ok: input.ok,
      title: (input.title ?? '').slice(0, 60),
      sourceRef: (input.sourceRef ?? '').slice(0, 300),
      chars: input.chars ?? 0,
      chunks: input.chunks ?? 0,
      tags: input.tags ?? [],
      error: input.ok ? '' : (input.error ?? '').slice(0, 200),
    };
    await this.store.appendLog(entry);
    return entry;
  }

  async list(): Promise<CorpusSample[]> {
    return this.store.readCorpus();
  }

  async logs(limit = 30): Promise<LearningLogEntry[]> {
    const entries = await this.store.readLogs();
    const max = Math.max(1, Math.min(200, Math.floor(limit) || 30));
    return entries.slice(0, max);
  }

  /** 是否检测到可用的宿主联网能力（网上冲浪服务）。 */
  webAvailable(): boolean {
    return Boolean(this.getSurf());
  }

  /** 启用的学习网站：设置页勾选的内置默认站点 + 用户手动添加的自定义网站。 */
  private enabledSites(): WebSiteDef[] {
    const config = this.getConfig();
    if (!config) return [...WEB_SITES];
    const wanted = new Set(config.webSites ?? []);
    const builtIn = WEB_SITES.filter((site) => wanted.has(site.id));
    const custom = normalizeCustomWebSites(config.webCustomSites ?? []).map(customSiteToDef).filter((site): site is WebSiteDef => Boolean(site));
    return [...builtIn, ...custom];
  }

  /** 整本连续学习的最新进度（设置页展示用）。 */
  async latestCrawl(): Promise<CrawlSummary | null> {
    const state = await this.store.readCrawlState();
    if (!state.tasks.length) return null;
    const task = [...state.tasks].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    return {
      bookTitle: task.bookTitle, siteName: task.siteName, genreLabel: task.genreLabel, onlyCompleted: task.onlyCompleted,
      readChapters: task.readChapters, addedChapters: task.addedChapters, status: task.status, updatedAt: task.updatedAt,
    };
  }

  private async require(samples: CorpusSample[], id: string): Promise<CorpusSample> {
    const sample = samples.find((entry) => entry.id === id);
    if (!sample) throw Error('没有找到这条学习样本');
    return sample;
  }

  /** 入库一段范文文本（不加锁的内部步骤）；清洗切块、抽取风格画像与标签后持久化。 */
  private async addSample(input: {
    title?: unknown;
    rawText?: unknown;
    source?: CorpusSource;
    sourceRef?: unknown;
    onlyStyle?: boolean;
    preference?: Preference;
    /** 按题材采集时附带的题材标签，便于作品生成时优先检索到同题材样本。 */
    genreTag?: string;
    /** 额外标签（如完本筛选的「完本」）。 */
    tags?: string[];
  }): Promise<CorpusSample> {
    const rawText = typeof input.rawText === 'string' ? input.rawText.slice(0, MAX_SAMPLE_CHARS) : '';
    if (rawText.trim().length < 20) throw Error('学习样本内容太短，至少 20 字');
    const samples = await this.store.readCorpus();
    const sample = ingestSample({
      id: newId(),
      source: input.source ?? 'upload',
      sourceRef: typeof input.sourceRef === 'string' ? input.sourceRef.trim().slice(0, 300) : '',
      title: typeof input.title === 'string' && input.title.trim() ? input.title.trim().slice(0, 40) : '未命名样本',
      rawText,
      onlyStyle: input.onlyStyle !== false,
      preference: input.preference === 'like' || input.preference === 'dislike' ? input.preference : 'none',
      createdAt: new Date().toISOString(),
    });
    const extraTags = [input.genreTag, ...(input.tags ?? [])].filter((tag): tag is string => Boolean(tag));
    if (extraTags.length) sample.tags = [...new Set([...extraTags, ...sample.tags])].slice(0, 12);
    samples.push(sample);
    await this.store.writeCorpus(samples);
    this.ctx.emit('plugin:novel:corpus-added', { id: sample.id, title: sample.title, chunks: sample.chunks.length, source: sample.source });
    return sample;
  }

  /** 上传/粘贴文本入库；成功与失败都写一条学习日志。 */
  async add(input: {
    title?: unknown;
    rawText?: unknown;
    source?: CorpusSource;
    sourceRef?: unknown;
    onlyStyle?: boolean;
    preference?: Preference;
  }): Promise<CorpusSample> {
    return this.serial(async () => {
      const trigger: CorpusSource = input.source === 'link' || input.source === 'web' ? input.source : 'upload';
      const title = typeof input.title === 'string' ? input.title.trim() : '';
      const sourceRef = typeof input.sourceRef === 'string' ? input.sourceRef.trim() : '';
      const chars = typeof input.rawText === 'string' ? input.rawText.length : 0;
      try {
        const sample = await this.addSample(input);
        await this.writeLog({ trigger, ok: true, title: sample.title, sourceRef, chars, chunks: sample.chunks.length, tags: sample.tags });
        return sample;
      } catch (error) {
        await this.writeLog({ trigger, ok: false, title: title || '未命名样本', sourceRef, chars, error: errorText(error) });
        throw error;
      }
    });
  }

  /** 通过宿主「网上冲浪」读取公开网页正文与链接；按游标续读直到达到上限或没有更多内容。 */
  private async readPage(
    surf: SurfLike,
    url: string,
  ): Promise<{ title: string; url: string; text: string; truncated: boolean; links: SurfPageLink[] }> {
    const sessionId = `novel-${randomUUID()}`;
    const signal = AbortSignal.any([this.ctx.signal, AbortSignal.timeout(30000)]);
    const first = await surf.read({ url, sessionId }, { signal });
    if (first.status !== 'ok') throw Error(`网页抓取失败：${first.error.message || first.error.code}`);
    const page = first.data;
    const links: SurfPageLink[] = Array.isArray(page.links)
      ? page.links
        .filter((item) => item && typeof item.url === 'string')
        .map((item) => ({ text: typeof item.text === 'string' ? item.text : '', url: item.url }))
      : [];
    let text = page.text;
    let next = page.nextOffset;
    let moreTruncated = page.truncated;
    let guard = 0;
    while (next !== undefined && text.length < MAX_PAGE_CHARS && guard < 8) {
      const more = await surf.read({ pageRef: page.pageRef, offset: next, sessionId }, { signal });
      if (more.status !== 'ok') break;
      text += more.data.text;
      next = more.data.nextOffset;
      moreTruncated = moreTruncated || more.data.truncated;
      guard++;
    }
    return {
      title: page.title || '',
      url: page.url || url,
      text: text.slice(0, MAX_PAGE_CHARS),
      truncated: moreTruncated || next !== undefined,
      links,
    };
  }

  private async ensureNotDuplicate(url: string): Promise<void> {
    const samples = await this.store.readCorpus();
    if (samples.some((entry) => entry.sourceRef && entry.sourceRef === url)) throw Error('该链接已入库，无需重复学习');
  }

  /** 粘贴小说链接入库：经宿主网上冲浪抓取正文，失败或成功都写学习日志。 */
  async importLink(input: { url?: unknown; title?: unknown; onlyStyle?: boolean; preference?: Preference }): Promise<LinkImportResult> {
    return this.serial(async () => {
      const titleInput = typeof input.title === 'string' ? input.title.trim() : '';
      let url = '';
      try {
        url = normalizeHttpUrl(input.url);
        const urlCheck = isListingLikeUrl(url);
        if (urlCheck.skip) throw Error(`${urlCheck.reason}，请粘贴具体某一章的正文链接`);
        const surf = this.getSurf();
        if (!surf) throw Error(SURF_UNAVAILABLE);
        await this.ensureNotDuplicate(url);
        const page = await this.readPage(surf, url);
        const prose = checkNovelProse({ text: page.text, title: page.title || titleInput, url: page.url });
        if (!prose.ok) throw Error(`不是具体小说正文：${prose.reason}`);
        const sample = await this.addSample({
          title: titleOrFallback(input.title, page.title, page.url),
          rawText: page.text,
          source: 'link',
          sourceRef: url,
          onlyStyle: input.onlyStyle !== false,
          preference: input.preference,
        });
        await this.writeLog({
          trigger: 'link', ok: true, title: sample.title, sourceRef: url,
          chars: page.text.length, chunks: sample.chunks.length, tags: sample.tags,
        });
        return { sample, truncated: page.truncated };
      } catch (error) {
        await this.writeLog({ trigger: 'link', ok: false, title: titleInput || '链接样本', sourceRef: url, error: errorText(error) });
        throw error;
      }
    });
  }

  /**
   * 联网主动学习入口：
   * - 输入是题材词（如「都市」「玄幻」「悬疑」）→ 从启用的默认站点与自定义网站按题材分类采集具体章节；
   *   onlyCompleted=true 时只走各站完本分类页；wholeBook=true 时按「下一章」连续读完整本（分批续读）；
   * - 输入像具体书名+章节 → 走网页搜索抓取具体章节；
   * 两种方式都会过滤目录/榜单/百科/书评，每次跳过或失败都写日志（展示时只显示成功记录）。
   */
  async learnFromWeb(input: { query?: unknown; limit?: unknown; onlyCompleted?: unknown; wholeBook?: unknown }): Promise<WebLearnResult> {
    const query = typeof input.query === 'string' ? input.query.trim().slice(0, 200) : '';
    if (query.length < 2) throw Error('请输入至少 2 个字的小说题材（如「都市」「玄幻」），或「书名 + 章节」');
    const rawLimit = Number(input.limit);
    const limit = Number.isInteger(rawLimit) ? Math.max(1, Math.min(10, rawLimit)) : 3;
    const onlyCompleted = input.onlyCompleted === true;
    const wholeBook = input.wholeBook === true;
    const genre = resolveGenre(query);
    return this.serial(async () => {
      if (genre) {
        return wholeBook ? this.learnWholeBook(query, genre, limit, onlyCompleted) : this.learnFromGenre(query, genre, limit, onlyCompleted);
      }
      return this.learnFromSearch(query, limit);
    });
  }

  /** 按题材从启用的网站采集：题材分类页（或完本分类页）→ 书籍页 → 具体章节页，轮流从各站取候选。 */
  private async learnFromGenre(query: string, genre: GenreId, limit: number, onlyCompleted: boolean): Promise<WebLearnResult> {
    const label = genreLabel(genre);
    const logs: LearningLogEntry[] = [];
    const surf = this.getSurf();
    if (!surf) {
      await this.writeLog({ trigger: 'web', ok: false, title: `按题材采集：${label}`, error: SURF_UNAVAILABLE });
      throw Error(SURF_UNAVAILABLE);
    }
    const sites = this.enabledSites();
    if (!sites.length) {
      const message = '没有启用任何小说网站，请到设置页「主动学习」勾选内置站点或添加自定义网站';
      await this.writeLog({ trigger: 'web', ok: false, title: `按题材采集：${label}`, error: message });
      throw Error(message);
    }

    const states: SiteState[] = [];
    for (const site of sites) {
      const genreUrl = siteGenrePage(site, genre, onlyCompleted);
      const run: SiteLearnRun = { siteId: site.id, name: site.name, genreUrl, found: 0, added: 0, failed: 0 };
      const state: SiteState = {
        site, run, books: [], bookIndex: 0, booksLoaded: 0, chapters: [], chapterIndex: 0, attempts: 0, dead: false,
      };
      if (!genreUrl) {
        const supportsNormal = Boolean(site.genrePages[genre]);
        run.skipped = onlyCompleted && supportsNormal ? `该站暂不支持「${label}」完本筛选，已跳过` : `该站没有「${label}」分类，已跳过`;
        logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: site.homepage, error: run.skipped }));
        state.dead = true;
        states.push(state);
        continue;
      }
      try {
        const page = await this.readPage(surf, genreUrl);
        state.books = extractBookLinks(site, page.links, 6);
        if (!state.books.length) {
          run.error = onlyCompleted
            ? '完本分类页里没有找到书籍链接（可能站点改版或限制访问）'
            : '题材分类页里没有找到书籍链接（可能站点改版或限制访问）';
          logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: page.url || genreUrl, error: run.error }));
          state.dead = true;
        }
      } catch (error) {
        run.error = `题材分类页抓取失败：${errorText(error)}`;
        logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: genreUrl, error: run.error }));
        state.dead = true;
      }
      states.push(state);
    }

    const nextCandidate = async (state: SiteState): Promise<ChapterLink | null> => {
      while (!state.dead) {
        if (state.chapterIndex < state.chapters.length) {
          if (state.attempts >= MAX_CANDIDATES_PER_SITE) return null;
          state.attempts++;
          return state.chapters[state.chapterIndex++];
        }
        if (state.bookIndex >= state.books.length || state.booksLoaded >= MAX_BOOKS_PER_SITE) return null;
        const bookUrl = state.books[state.bookIndex++];
        state.booksLoaded++;
        try {
          const page = await this.readPage(surf, bookUrl);
          const chapters = extractChapterLinks(state.site, bookUrl, page.links, 4);
          if (!chapters.length) {
            state.run.error = '书籍详情页里没有找到具体章节链接';
            logs.push(await this.writeLog({
              trigger: 'web', ok: false, title: `${state.site.name}｜书籍页`, sourceRef: bookUrl,
              error: state.run.error,
            }));
            continue;
          }
          state.chapters = chapters;
          state.chapterIndex = 0;
        } catch (error) {
          state.run.error = `书籍页抓取失败：${errorText(error)}`;
          logs.push(await this.writeLog({
            trigger: 'web', ok: false, title: `${state.site.name}｜书籍页`, sourceRef: bookUrl,
            error: state.run.error,
          }));
        }
      }
      return null;
    };

    let added = 0;
    let failed = 0;
    let found = 0;
    for (let round = 0; round < MAX_CANDIDATES_PER_SITE && added < limit; round++) {
      let progressed = false;
      for (const state of states) {
        if (added >= limit) break;
        const candidate = await nextCandidate(state);
        if (!candidate) continue;
        progressed = true;
        found++;
        state.run.found++;
        let url = candidate.url;
        try {
          url = normalizeHttpUrl(candidate.url);
          await this.ensureNotDuplicate(url);
          const page = await this.readPage(surf, url);
          const prose = checkNovelProse({ text: page.text, title: page.title || candidate.hint, url: page.url });
          if (!prose.ok) throw Error(prose.reason);
          const sample = await this.addSample({
            title: cleanNovelTitle(page.title || candidate.hint, state.site, candidate.hint),
            rawText: page.text,
            source: 'web',
            sourceRef: url,
            onlyStyle: true,
            preference: 'none',
            genreTag: label,
            tags: onlyCompleted ? ['完本'] : [],
          });
          added++;
          state.run.added++;
          state.run.error = undefined;
          logs.push(await this.writeLog({
            trigger: 'web', ok: true, title: `${state.site.name}｜${sample.title}`, sourceRef: url,
            chars: page.text.length, chunks: sample.chunks.length, tags: sample.tags,
          }));
        } catch (error) {
          failed++;
          state.run.failed++;
          logs.push(await this.writeLog({
            trigger: 'web', ok: false, title: `${state.site.name}｜${candidate.hint || '章节'}`,
            sourceRef: url, error: errorText(error),
          }));
        }
      }
      if (!progressed) break;
    }

    if (!added) {
      const reason = found
        ? `${sites.length} 个站点共尝试 ${found} 个章节候选，均未能入库`
        : `启用的网站里没有找到「${label}」${onlyCompleted ? '完本' : ''}可采集章节`;
      logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `按题材采集：${label}`, error: reason }));
    }
    return {
      mode: 'sites', query, searchQuery: '', genre, genreLabel: label,
      found, added, failed, logs,
      sites: states.map((state) => state.run),
    };
  }

  /** 读一章正文：自动合并站内分页（下一页 _2.html 等），并从最后一页链接里找「下一章」。 */
  private async readWholeChapter(surf: SurfLike, site: WebSiteDef, startUrl: string): Promise<{ title: string; text: string; nextUrl: string | null }> {
    let page = await this.readPage(surf, startUrl);
    let title = page.title || '';
    let text = page.text;
    let currentUrl = page.url || startUrl;
    const visited = new Set<string>([startUrl, currentUrl]);
    for (let guard = 0; guard < 8; guard++) {
      const nextPageUrl = extractNextPageLink(site, currentUrl, page.links);
      if (!nextPageUrl || visited.has(nextPageUrl)) break;
      visited.add(nextPageUrl);
      const more = await this.readPage(surf, nextPageUrl);
      if (!title) title = more.title || '';
      text += '\n' + more.text;
      currentUrl = more.url || nextPageUrl;
      page = more;
      if (text.length >= MAX_SAMPLE_CHARS) break;
    }
    const nextUrl = extractNextChapterLink(site, currentUrl, page.links);
    return { title, text, nextUrl };
  }

  /** 为新书任务寻找起点：完本模式只读各站完本分类页；书籍页没有首章时尝试章节列表页模板。 */
  private async findWholeBookStart(
    surf: SurfLike,
    sites: WebSiteDef[],
    tasks: BookCrawlTask[],
    genre: GenreId,
    label: string,
    onlyCompleted: boolean,
    logs: LearningLogEntry[],
  ): Promise<BookCrawlTask | null> {
    const seenBooks = new Set(tasks.map((task) => task.bookUrl));
    for (const site of sites) {
      const pageUrl = siteGenrePage(site, genre, onlyCompleted);
      if (!pageUrl) {
        const supportsNormal = Boolean(site.genrePages[genre]);
        const reason = onlyCompleted && supportsNormal ? `该站暂不支持「${label}」完本筛选，已跳过` : `该站没有「${label}」分类，已跳过`;
        logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: site.homepage, error: reason }));
        continue;
      }
      let genrePage;
      try {
        genrePage = await this.readPage(surf, pageUrl);
      } catch (error) {
        logs.push(await this.writeLog({
          trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: pageUrl,
          error: `题材分类页抓取失败：${errorText(error)}`,
        }));
        continue;
      }
      const books = extractBookLinks(site, genrePage.links, 8).filter((url) => !seenBooks.has(url));
      if (!books.length) {
        logs.push(await this.writeLog({
          trigger: 'web', ok: false, title: `${site.name}｜${label}`, sourceRef: genrePage.url || pageUrl,
          error: onlyCompleted ? '完本分类页里没有找到新书（可能都已学过或站点限制）' : '题材分类页里没有找到新书（可能都已学过或站点限制）',
        }));
        continue;
      }
      for (const bookUrl of books.slice(0, 3)) {
        let bookPage;
        try {
          bookPage = await this.readPage(surf, bookUrl);
        } catch (error) {
          logs.push(await this.writeLog({
            trigger: 'web', ok: false, title: `${site.name}｜书籍页`, sourceRef: bookUrl,
            error: `书籍页抓取失败：${errorText(error)}`,
          }));
          continue;
        }
        let chapterUrl = pickFirstChapterUrl(site, bookUrl, bookPage.links);
        let fallbackLinks = bookPage.links;
        if (!chapterUrl && site.tocUrlTemplate) {
          const id = siteBookId(site, bookUrl);
          if (id) {
            const tocUrl = site.tocUrlTemplate.replace('{id}', id);
            try {
              const tocPage = await this.readPage(surf, tocUrl);
              chapterUrl = pickFirstChapterUrl(site, bookUrl, tocPage.links);
              fallbackLinks = tocPage.links.length ? tocPage.links : fallbackLinks;
            } catch (error) {
              logs.push(await this.writeLog({
                trigger: 'web', ok: false, title: `${site.name}｜章节列表页`, sourceRef: tocUrl,
                error: `章节列表页抓取失败：${errorText(error)}`,
              }));
            }
          }
        }
        if (!chapterUrl) chapterUrl = extractChapterLinks(site, bookUrl, fallbackLinks, 1)[0]?.url ?? '';
        if (!chapterUrl) {
          logs.push(await this.writeLog({
            trigger: 'web', ok: false, title: `${site.name}｜书籍页`, sourceRef: bookUrl,
            error: '书籍详情页与章节列表页里都没有找到具体章节链接',
          }));
          continue;
        }
        const stamp = new Date().toISOString();
        return {
          id: `c${randomUUID().slice(0, 8)}`,
          siteId: site.id, siteName: site.name, bookUrl,
          bookTitle: deriveBookTitle(bookPage.title, bookUrl),
          genre, genreLabel: label, onlyCompleted,
          nextChapterUrl: chapterUrl, lastChapterTitle: '',
          readChapters: 0, addedChapters: 0, status: 'reading', lastError: '',
          createdAt: stamp, updatedAt: stamp,
        };
      }
    }
    return null;
  }

  /**
   * 整本连续学习：找到或续接「题材 + 是否完本」对应的阅读任务，沿章节页「下一章」顺序读取，
   * 每次调用最多读 limit 章并保存进度；到全书末尾后标记完成，下次调用会从该题材下一本未学过的书开始。
   */
  private async learnWholeBook(query: string, genre: GenreId, limit: number, onlyCompleted: boolean): Promise<WebLearnResult> {
    const label = genreLabel(genre);
    const logs: LearningLogEntry[] = [];
    const surf = this.getSurf();
    if (!surf) {
      await this.writeLog({ trigger: 'web', ok: false, title: `整本学习：${label}`, error: SURF_UNAVAILABLE });
      throw Error(SURF_UNAVAILABLE);
    }
    const sites = this.enabledSites();
    if (!sites.length) {
      const message = '没有启用任何小说网站，请到设置页「主动学习」勾选内置站点或添加自定义网站';
      await this.writeLog({ trigger: 'web', ok: false, title: `整本学习：${label}`, error: message });
      throw Error(message);
    }
    const state = await this.store.readCrawlState();
    let task = state.tasks.find((entry) => entry.status === 'reading' && entry.genre === genre && entry.onlyCompleted === onlyCompleted && sites.some((site) => site.id === entry.siteId));
    if (!task) {
      const picked = await this.findWholeBookStart(surf, sites, state.tasks, genre, label, onlyCompleted, logs);
      if (!picked) {
        const message = `没有找到可整本学习的新书（题材「${label}」${onlyCompleted ? '，仅完本' : ''}）`;
        logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `整本学习：${label}`, error: message }));
        throw Error(message);
      }
      task = picked;
      state.tasks = [picked, ...state.tasks].slice(0, MAX_CRAWL_TASKS);
      await this.store.saveCrawlState(state);
    }
    const site = sites.find((entry) => entry.id === task!.siteId);
    if (!site) {
      const message = '整本学习进度对应的网站已被停用或删除，无法继续';
      logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `整本学习：${label}`, error: message }));
      throw Error(message);
    }

    let added = 0;
    let failed = 0;
    let found = 0;
    for (let index = 0; index < limit && task.status === 'reading'; index++) {
      const chapterUrl = task.nextChapterUrl;
      if (!chapterUrl) { task.status = 'done'; break; }
      found++;
      try {
        const chapter = await this.readWholeChapter(surf, site, chapterUrl);
        task.readChapters++;
        try {
          await this.ensureNotDuplicate(chapterUrl);
          const prose = checkNovelProse({ text: chapter.text, title: chapter.title || task.bookTitle, url: chapterUrl });
          if (!prose.ok) throw Error(prose.reason);
          const sample = await this.addSample({
            title: cleanNovelTitle(chapter.title || task.bookTitle, site, task.bookTitle),
            rawText: chapter.text, source: 'web', sourceRef: chapterUrl, onlyStyle: true, preference: 'none',
            genreTag: label, tags: onlyCompleted ? ['完本'] : [],
          });
          added++;
          task.addedChapters++;
          task.lastChapterTitle = sample.title;
          logs.push(await this.writeLog({
            trigger: 'web', ok: true, title: `${site.name}｜${sample.title}`, sourceRef: chapterUrl,
            chars: chapter.text.length, chunks: sample.chunks.length, tags: sample.tags,
          }));
        } catch (error) {
          failed++;
          logs.push(await this.writeLog({
            trigger: 'web', ok: false, title: `${site.name}｜${task.lastChapterTitle || task.bookTitle}`,
            sourceRef: chapterUrl, error: errorText(error),
          }));
        }
        task.nextChapterUrl = chapter.nextUrl ?? '';
        task.lastError = '';
        if (!chapter.nextUrl) task.status = 'done';
      } catch (error) {
        failed++;
        task.lastError = errorText(error);
        logs.push(await this.writeLog({
          trigger: 'web', ok: false, title: `${site.name}｜${task.bookTitle}`, sourceRef: chapterUrl,
          error: `章节抓取失败：${errorText(error)}`,
        }));
        break; // 保留当前章节链接，下一批再重试
      }
      task.updatedAt = new Date().toISOString();
      await this.store.saveCrawlState(state);
    }
    task.updatedAt = new Date().toISOString();
    await this.store.saveCrawlState(state);
    return {
      mode: 'book', query, searchQuery: '', genre, genreLabel: label, found, added, failed, logs,
      book: {
        title: task.bookTitle, siteName: site.name, bookUrl: task.bookUrl, genreLabel: label,
        onlyCompleted, readChapters: task.readChapters, addedChapters: task.addedChapters, done: task.status === 'done',
      },
    };
  }

  /** 联网搜索特定小说章节：把关键词改写成找具体章节的搜索词，过滤目录/榜单/百科/书评；每次尝试都写日志。 */
  private async learnFromSearch(query: string, limit: number): Promise<WebLearnResult> {
    const logs: LearningLogEntry[] = [];
    const searchQuery = refineSearchQuery(query);
    const surf = this.getSurf();
    if (!surf) {
      await this.writeLog({ trigger: 'web', ok: false, title: `检索：${query}`, error: SURF_UNAVAILABLE });
      throw Error(SURF_UNAVAILABLE);
    }
    let results: SurfSearchItem[] = [];
    // 搜索时多取一些候选（最多 10 条），过滤掉列表/百科/书评后再凑够要收录的章节数。
    const poolLimit = Math.min(10, Math.max(limit * 3, 5));
    try {
      const signal = AbortSignal.any([this.ctx.signal, AbortSignal.timeout(30000)]);
      const found = await surf.search({ query: searchQuery, limit: poolLimit, sessionId: `novel-${randomUUID()}` }, { signal });
      if (found.status !== 'ok') throw Error(`搜索失败：${found.error.message || found.error.code}`);
      results = found.data.results;
    } catch (error) {
      logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `检索：${query}`, error: errorText(error) }));
      throw error;
    }
    let added = 0;
    let failed = 0;
    for (const item of results) {
      if (added >= limit) break;
      let url = item.url;
      try {
        url = normalizeHttpUrl(item.url);
        const candidate = checkSearchCandidate({ title: item.title, url });
        if (!candidate.ok) throw Error(candidate.reason);
        await this.ensureNotDuplicate(url);
        const page = await this.readPage(surf, url);
        const prose = checkNovelProse({ text: page.text, title: page.title || item.title, url: page.url });
        if (!prose.ok) throw Error(prose.reason);
        const sample = await this.addSample({
          title: titleOrFallback(item.title, page.title, page.url),
          rawText: page.text,
          source: 'web',
          sourceRef: url,
          onlyStyle: true,
          preference: 'none',
        });
        added++;
        logs.push(await this.writeLog({
          trigger: 'web', ok: true, title: sample.title, sourceRef: url,
          chars: page.text.length, chunks: sample.chunks.length, tags: sample.tags,
        }));
      } catch (error) {
        failed++;
        logs.push(await this.writeLog({ trigger: 'web', ok: false, title: item.title || '检索结果', sourceRef: url, error: errorText(error) }));
      }
    }
    if (!results.length) {
      logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `检索：${query}`, error: '没有搜索到结果' }));
    } else if (!added) {
      logs.push(await this.writeLog({ trigger: 'web', ok: false, title: `检索：${query}`, error: `${results.length} 条搜索结果里没有找到可入库的具体小说章节正文` }));
    }
    return { mode: 'search', query, searchQuery, found: results.length, added, failed, logs };
  }

  /** 启用 / 停用单条样本。 */
  async setEnabled(id: string, enabled: boolean): Promise<CorpusSample> {
    return this.serial(async () => {
      const samples = await this.store.readCorpus();
      const sample = await this.require(samples, id);
      const next: CorpusSample = { ...sample, enabled };
      await this.store.writeCorpus(samples.map((entry) => (entry.id === id ? next : entry)));
      return next;
    });
  }

  /** 标注偏好：like 加权，dislike 降权，none 取消。 */
  async setPreference(id: string, preference: Preference): Promise<CorpusSample> {
    return this.serial(async () => {
      const samples = await this.store.readCorpus();
      const sample = await this.require(samples, id);
      const next: CorpusSample = { ...sample, preference };
      await this.store.writeCorpus(samples.map((entry) => (entry.id === id ? next : entry)));
      return next;
    });
  }

  async remove(id: string): Promise<void> {
    return this.serial(async () => {
      const samples = await this.store.readCorpus();
      const next = samples.filter((entry) => entry.id !== id);
      if (next.length === samples.length) throw Error('没有找到这条学习样本');
      await this.store.writeCorpus(next);
      this.ctx.emit('plugin:novel:corpus-removed', { id });
    });
  }

  /** 按场景检索启用中的样本；供章节生成注入提示词。 */
  async retrieveFor(query: string, limit: number): Promise<CorpusSample[]> {
    const samples = await this.store.readCorpus();
    return retrieve(samples, query, limit);
  }

  /** 按作品题材/角色/设定构造检索词，返回相关样本。 */
  async retrieveForWork(work: Work, limit: number): Promise<CorpusSample[]> {
    const samples = await this.store.readCorpus();
    return retrieve(samples, buildWorkQuery(work), limit);
  }

  async stats(): Promise<{ total: number; enabled: number; likes: number; dislikes: number }> {
    const samples = await this.store.readCorpus();
    return {
      total: samples.length,
      enabled: samples.filter((entry) => entry.enabled).length,
      likes: samples.filter((entry) => entry.preference === 'like').length,
      dislikes: samples.filter((entry) => entry.preference === 'dislike').length,
    };
  }
}