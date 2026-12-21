/*! 小说写作 plugin · 默认免费小说站点、用户自定义网站与按题材/完本/整本采集规则（纯数据 + 纯函数）。 */

import type { GenreId } from './types.ts';

/** 一个小说站点的抓取规则：站内题材分类页 → 书籍详情页 → 具体章节页；整本学习时沿「下一章」顺序读取。 */
export type WebSiteDef = {
  id: string;
  name: string;
  host: string;
  homepage: string;
  /** 站内题材分类页；未配置的题材会被跳过并写日志，不会拿其他分类凑数。 */
  genrePages: Partial<Record<GenreId, string>>;
  /** 站内完本（全本）分类页；没有配置的题材在「只采集完本」模式下跳过。 */
  completedGenrePages?: Partial<Record<GenreId, string>>;
  /** 书籍页看不到首章时，用它读取「最新章节列表/开始阅读」页，{id} 为书号。 */
  tocUrlTemplate?: string;
  bookUrlPattern: RegExp;
  chapterUrlPattern: RegExp;
  /** 从书籍 URL 中取书号，用于确认章节属于同一本书。 */
  bookIdPattern: RegExp;
  chapterBookIdPattern: RegExp;
};

/** 题材全集（与 types.ts 的 GenreId 保持一致；只做类型引用，避免运行期循环依赖）。 */
const ALL_GENRES: readonly GenreId[] = ['xuanhuan', 'dushi', 'yanqing', 'xuanyi', 'kehuan', 'lishi', 'wuxia', 'other'];

/**
 * 默认站点清单（全部为游客可直接打开具体章节正文页的公开站点，只读公开网页，不做登录/绕过）。
 * 站点改版或反爬时只影响对应站点，其余站点继续工作，失败原因写入学习日志。
 */
export const WEB_SITES: readonly WebSiteDef[] = [
  {
    id: 'wodushu',
    name: '我的书城网',
    host: 'www.wodushu.com',
    homepage: 'https://www.wodushu.com/',
    genrePages: {
      xuanhuan: 'https://www.wodushu.com/fenlei/xuanhuan/1/',
      wuxia: 'https://www.wodushu.com/fenlei/wuxia/1/',
      dushi: 'https://www.wodushu.com/fenlei/dushi/1/',
      lishi: 'https://www.wodushu.com/fenlei/lishi/1/',
      kehuan: 'https://www.wodushu.com/fenlei/kehuan/1/',
      yanqing: 'https://www.wodushu.com/fenlei/nvsheng/1/',
      other: 'https://www.wodushu.com/fenlei/qita/1/',
    },
    completedGenrePages: {
      xuanhuan: 'https://www.wodushu.com/quanben/fenlei/xuanhuan/1/',
      wuxia: 'https://www.wodushu.com/quanben/fenlei/wuxia/1/',
      dushi: 'https://www.wodushu.com/quanben/fenlei/dushi/1/',
      lishi: 'https://www.wodushu.com/quanben/fenlei/lishi/1/',
      kehuan: 'https://www.wodushu.com/quanben/fenlei/kehuan/1/',
      yanqing: 'https://www.wodushu.com/quanben/fenlei/nvsheng/1/',
      other: 'https://www.wodushu.com/quanben/fenlei/qita/1/',
    },
    bookUrlPattern: /^https?:\/\/www\.wodushu\.com\/book\/\d+\/?$/i,
    chapterUrlPattern: /^https?:\/\/www\.wodushu\.com\/read\/\d+\/\d+(?:_\d+)?\.html?$/i,
    bookIdPattern: /\/book\/(\d+)\/?/i,
    chapterBookIdPattern: /\/read\/(\d+)\/\d+/i,
  },
  {
    id: 'biquge365',
    name: '笔趣阁365',
    host: 'www.biquge365.net',
    homepage: 'https://www.biquge365.net/',
    genrePages: {
      xuanhuan: 'https://www.biquge365.net/sort/1_1/',
      wuxia: 'https://www.biquge365.net/sort/2_1/',
      dushi: 'https://www.biquge365.net/sort/3_1/',
      yanqing: 'https://www.biquge365.net/sort/3_1/',
      kehuan: 'https://www.biquge365.net/sort/5_1/',
      xuanyi: 'https://www.biquge365.net/sort/6_1/',
      lishi: 'https://www.biquge365.net/sort/7_1/',
      other: 'https://www.biquge365.net/sort/8_1/',
    },
    completedGenrePages: {
      xuanhuan: 'https://www.biquge365.net/full/1/',
      wuxia: 'https://www.biquge365.net/full/2/',
      dushi: 'https://www.biquge365.net/full/3/',
      yanqing: 'https://www.biquge365.net/full/3/',
      kehuan: 'https://www.biquge365.net/full/5/',
      xuanyi: 'https://www.biquge365.net/full/6/',
      lishi: 'https://www.biquge365.net/full/7/',
      other: 'https://www.biquge365.net/full/8/',
    },
    tocUrlTemplate: 'https://www.biquge365.net/newbook/{id}/',
    bookUrlPattern: /^https?:\/\/www\.biquge365\.net\/book\/\d+\/?$/i,
    chapterUrlPattern: /^https?:\/\/www\.biquge365\.net\/chapter\/\d+\/\d+\.html?$/i,
    bookIdPattern: /\/book\/(\d+)\/?/i,
    chapterBookIdPattern: /\/chapter\/(\d+)\/\d+/i,
  },
  {
    id: '4yt',
    name: '四月天小说网',
    host: 'www.4yt.net',
    homepage: 'https://www.4yt.net/',
    genrePages: {
      // 四月天为女生/言情向书库，整站都是言情分类，用书库首页作为言情入口。
      yanqing: 'https://www.4yt.net/all',
    },
    bookUrlPattern: /^https?:\/\/www\.4yt\.net\/book\/\d+\.html?$/i,
    chapterUrlPattern: /^https?:\/\/www\.4yt\.net\/chapter\/\d+\/\d+\.html?$/i,
    bookIdPattern: /\/book\/(\d+)\.html?/i,
    chapterBookIdPattern: /\/chapter\/(\d+)\/\d+/i,
  },
];

export const DEFAULT_WEB_SITE_IDS: readonly string[] = WEB_SITES.map((site) => site.id);

export function findWebSite(id: string): WebSiteDef | undefined {
  return WEB_SITES.find((site) => site.id === id);
}

/** 取某题材的入口页；completedOnly 为 true 时取完本分类页，未配置则返回空字符串。 */
export function siteGenrePage(site: WebSiteDef, genre: GenreId, completedOnly = false): string {
  if (completedOnly) return site.completedGenrePages?.[genre] ?? '';
  return site.genrePages[genre] ?? '';
}

/** 站点是否支持该题材分类（含完本筛选）。 */
export function siteSupportsGenre(site: WebSiteDef, genre: GenreId, completedOnly = false): boolean {
  return Boolean(siteGenrePage(site, genre, completedOnly));
}

/** 归一化配置里的内置站点列表：只保留内置站点 id，去重并保持清单顺序。 */
export function normalizeWebSites(value: unknown, fallback: readonly string[] = DEFAULT_WEB_SITE_IDS): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const wanted = new Set(value.map((entry) => String(entry)));
  return WEB_SITES.map((site) => site.id).filter((id) => wanted.has(id));
}

// ---------- 用户手动添加的自定义学习网站 ----------

export type CustomWebSite = {
  id: string;
  name: string;
  /** 书库 / 分类 / 列表入口页 URL（自定义站点只有这一个入口，按 genres 决定用于哪些题材）。 */
  url: string;
  /** 适用题材词（如 ['都市', '玄幻']）；空数组表示任意题材都使用该入口。 */
  genres: string[];
  /** 选填：完本列表入口 URL；填了才能在「只采集完本」模式使用。 */
  completedUrl: string;
  /** 选填：书籍详情页 URL 正则；不填用通用规则。 */
  bookPattern: string;
  /** 选填：章节正文页 URL 正则；不填用通用规则。 */
  chapterPattern: string;
};

function validHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.href;
  } catch {
    return '';
  }
}

function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

/** 规范化用户自定义网站列表：丢弃缺名称 / 非法 URL / 非法正则的条目，最多 10 个。 */
export function normalizeCustomWebSites(value: unknown, fallback: CustomWebSite[] = []): CustomWebSite[] {
  if (!Array.isArray(value)) return fallback.map((site) => ({ ...site, genres: [...site.genres] }));
  const out: CustomWebSite[] = [];
  const usedIds = new Set<string>();
  for (const item of value.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 30) : '';
    const url = validHttpUrl(raw.url);
    if (!name || !url) continue;
    let id = typeof raw.id === 'string' && /^[\w-]{3,36}$/.test(raw.id.trim()) ? raw.id.trim() : `custom-${Math.random().toString(36).slice(2, 10)}`;
    while (usedIds.has(id)) id = `${id}-${out.length}`;
    usedIds.add(id);
    const rawGenres = Array.isArray(raw.genres)
      ? raw.genres.map((entry) => String(entry).trim()).filter(Boolean)
      : typeof raw.genres === 'string'
        ? raw.genres.split(/[,，、\s]+/).map((entry) => entry.trim()).filter(Boolean)
        : [];
    const genres = rawGenres.slice(0, 10).map((entry) => entry.slice(0, 20));
    const completedUrl = validHttpUrl(raw.completedUrl);
    const rawBookPattern = typeof raw.bookPattern === 'string' ? raw.bookPattern.trim() : '';
    const rawChapterPattern = typeof raw.chapterPattern === 'string' ? raw.chapterPattern.trim() : '';
    const bookPattern = rawBookPattern && isValidRegex(rawBookPattern) ? rawBookPattern.slice(0, 240) : '';
    const chapterPattern = rawChapterPattern && isValidRegex(rawChapterPattern) ? rawChapterPattern.slice(0, 240) : '';
    out.push({ id, name, url, genres, completedUrl, bookPattern, chapterPattern });
  }
  return out;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 把用户自定义网站转成统一抓取规则；URL 非法返回 null。 */
export function customSiteToDef(custom: CustomWebSite): WebSiteDef | null {
  const home = parseUrl(custom.url);
  if (!home) return null;
  const host = home.hostname.toLowerCase();
  const homeHost = host.replace(/^www\./, '');
  const hostRe = `(?:www\\.)?${escapeRegExp(homeHost)}`;
  const genericBook = new RegExp(`^https?://${hostRe}/(?:[\\w-]+/)*(?:book|novel|info|xs|b)/(\\d+)(?:\\.html?)?/?(?:\\?.*)?$`, 'i');
  const genericChapter = new RegExp(`^https?://${hostRe}/(?:[\\w-]+/)*(?:book|read|chapter|txt|novel|xs)/(\\d+)/(\\d+)(?:_\\d+)?\\.html?$`, 'i');
  const customBook = custom.bookPattern ? new RegExp(custom.bookPattern, 'i') : null;
  const customChapter = custom.chapterPattern ? new RegExp(custom.chapterPattern, 'i') : null;
  const bookUrlPattern = customBook ?? genericBook;
  const chapterUrlPattern = customChapter ?? genericChapter;
  const bookIdPattern = customBook ?? /\/(?:book|novel|info|xs|b)\/(\d+)/i;
  const chapterBookIdPattern = customChapter ?? /(\d+)[/_]/;

  const wantedGenres = custom.genres
    .map((token) => resolveGenre(token))
    .filter((genre): genre is GenreId => Boolean(genre));
  const targets = wantedGenres.length ? [...new Set(wantedGenres)] : [...ALL_GENRES];
  const genrePages: Partial<Record<GenreId, string>> = {};
  const completedGenrePages: Partial<Record<GenreId, string>> = {};
  for (const genre of targets) {
    genrePages[genre] = home.href;
    if (custom.completedUrl) completedGenrePages[genre] = custom.completedUrl;
  }
  return {
    id: `custom:${custom.id}`,
    name: custom.name,
    host,
    homepage: home.origin,
    genrePages,
    completedGenrePages: custom.completedUrl ? completedGenrePages : undefined,
    bookUrlPattern,
    chapterUrlPattern,
    bookIdPattern,
    chapterBookIdPattern,
  };
}

// ---------- 题材识别 ----------

/** 用户输入的是小说题材（如「都市」「玄幻小说」「悬疑」）时返回题材 id；像具体书名/章节时返回 null。 */
const GENRE_ALIAS_PAIRS: ReadonlyArray<{ word: string; genre: GenreId }> = [
  { genre: 'xuanhuan', word: '玄幻奇幻' }, { genre: 'xuanhuan', word: '玄幻魔法' }, { genre: 'xuanhuan', word: '东方玄幻' },
  { genre: 'xuanhuan', word: '玄幻' }, { genre: 'xuanhuan', word: '奇幻' },
  { genre: 'yanqing', word: '都市言情' }, { genre: 'yanqing', word: '现代言情' }, { genre: 'yanqing', word: '古代言情' },
  { genre: 'yanqing', word: '言情' }, { genre: 'yanqing', word: '女生' }, { genre: 'yanqing', word: '女频' },
  { genre: 'yanqing', word: '甜宠' }, { genre: 'yanqing', word: '爱情' },
  { genre: 'xuanyi', word: '恐怖灵异' }, { genre: 'xuanyi', word: '灵异悬疑' }, { genre: 'xuanyi', word: '恐怖小说' },
  { genre: 'xuanyi', word: '悬疑' }, { genre: 'xuanyi', word: '推理' }, { genre: 'xuanyi', word: '灵异' },
  { genre: 'xuanyi', word: '恐怖' }, { genre: 'xuanyi', word: '惊悚' },
  { genre: 'kehuan', word: '科幻末世' }, { genre: 'kehuan', word: '科幻小说' }, { genre: 'kehuan', word: '科幻' },
  { genre: 'kehuan', word: '末世' },
  { genre: 'lishi', word: '历史军事' }, { genre: 'lishi', word: '架空历史' }, { genre: 'lishi', word: '历史小说' },
  { genre: 'lishi', word: '历史' }, { genre: 'lishi', word: '军事' }, { genre: 'lishi', word: '军史' },
  { genre: 'wuxia', word: '武侠仙侠' }, { genre: 'wuxia', word: '仙侠修真' }, { genre: 'wuxia', word: '修真小说' },
  { genre: 'wuxia', word: '武侠小说' }, { genre: 'wuxia', word: '武侠' }, { genre: 'wuxia', word: '仙侠' },
  { genre: 'wuxia', word: '修真' }, { genre: 'wuxia', word: '修仙' },
  { genre: 'dushi', word: '现代都市' }, { genre: 'dushi', word: '都市生活' }, { genre: 'dushi', word: '都市小说' },
  { genre: 'dushi', word: '都市' },
  { genre: 'other', word: '其他' }, { genre: 'other', word: '其它' }, { genre: 'other', word: '综合' },
  { genre: 'other', word: '不限' }, { genre: 'other', word: '随便' }, { genre: 'other', word: '网游' },
  { genre: 'other', word: '游戏' },
].sort((a, b) => b.word.length - a.word.length);

export function resolveGenre(raw: string): GenreId | null {
  let query = raw.trim().replace(/[\s,，、/]+/g, '');
  if (!query || query.length > 12) return null;
  // 允许「都市」「都市小说」「都市题材」「都市类小说」这类纯题材写法；带书名/章节的输入不做题材解析。
  for (let index = 0; index < 3; index++) {
    const next = query.replace(/(?:小说|分类|频道|题材|类型|类|文)$/, '');
    if (next === query || !next) break;
    query = next;
  }
  const hit = GENRE_ALIAS_PAIRS.find((pair) => pair.word === query);
  return hit ? hit.genre : null;
}

// ---------- URL 与链接提取 ----------

function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

function parseUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function sameSiteHost(site: WebSiteDef, url: URL): boolean {
  return normalizeHost(url.hostname) === normalizeHost(site.host);
}

function testPattern(pattern: RegExp, url: URL): boolean {
  pattern.lastIndex = 0;
  if (pattern.test(url.href)) return true;
  pattern.lastIndex = 0;
  return pattern.test(url.pathname + url.search);
}

/** 从匹配结果中取第一个捕获组；没有捕获组时取匹配文本里的第一段数字。 */
function extractPatternId(pattern: RegExp, url: URL): string {
  const texts = [url.href, url.pathname + url.search];
  for (const text of texts) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    pattern.lastIndex = 0;
    if (!match) continue;
    if (match[1]) return match[1];
    const digits = match[0].match(/\d+/);
    if (digits) return digits[0];
  }
  return '';
}

export function siteBookId(site: WebSiteDef, raw: string): string {
  const url = parseUrl(raw);
  if (!url || !sameSiteHost(site, url)) return '';
  return extractPatternId(site.bookIdPattern, url);
}

function siteChapterBookId(site: WebSiteDef, raw: string): string {
  const url = parseUrl(raw);
  if (!url || !sameSiteHost(site, url)) return '';
  return extractPatternId(site.chapterBookIdPattern, url);
}

/** 从分类页提取同一站点的书籍详情页链接（去重、限量）。 */
export function extractBookLinks(site: WebSiteDef, links: ReadonlyArray<{ url: string }>, max = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const url = parseUrl(link.url);
    if (!url || !sameSiteHost(site, url) || !testPattern(site.bookUrlPattern, url)) continue;
    url.hash = '';
    const href = url.href;
    if (seen.has(href)) continue;
    seen.add(href);
    out.push(href);
    if (out.length >= max) break;
  }
  return out;
}

export type ChapterLink = { url: string; hint: string };

const PREFERRED_CHAPTER_HINT_RE = /开始阅读|第\s*(?:1|一)\s*章|序章|楔子|前言/;
const CHAPTER_HINT_MAX = 4;

/** 从书籍详情页（或最新章节列表页）提取同一本书的具体章节链接；优先「开始阅读/第1章/序章」，其余按页面顺序。 */
export function extractChapterLinks(
  site: WebSiteDef,
  bookUrl: string,
  links: ReadonlyArray<{ text?: string; url: string }>,
  max = CHAPTER_HINT_MAX,
): ChapterLink[] {
  const wantedBook = siteBookId(site, bookUrl);
  if (!wantedBook) return [];
  const seen = new Set<string>();
  const candidates: ChapterLink[] = [];
  for (const link of links) {
    const url = parseUrl(link.url);
    if (!url || !sameSiteHost(site, url)) continue;
    url.hash = '';
    const href = url.href;
    if (!testPattern(site.chapterUrlPattern, url)) continue;
    if (siteChapterBookId(site, href) !== wantedBook) continue;
    if (seen.has(href)) continue;
    seen.add(href);
    const hint = (link.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    candidates.push({ url: href, hint });
  }
  const preferred = candidates.filter((item) => PREFERRED_CHAPTER_HINT_RE.test(item.hint));
  const rest = candidates.filter((item) => !PREFERRED_CHAPTER_HINT_RE.test(item.hint));
  return [...preferred, ...rest].slice(0, max);
}

/** 只挑「开始阅读 / 第1章 / 序章」这类明确的首章链接；没有返回 null。 */
export function pickFirstChapterUrl(site: WebSiteDef, bookUrl: string, links: ReadonlyArray<{ text?: string; url: string }>): string | null {
  const chapters = extractChapterLinks(site, bookUrl, links, 10);
  const first = chapters.find((item) => PREFERRED_CHAPTER_HINT_RE.test(item.hint));
  return first ? first.url : null;
}

/** 从章节页链接里找同一本书的「下一章」链接；到最后一章时返回 null。 */
export function extractNextChapterLink(site: WebSiteDef, currentUrl: string, links: ReadonlyArray<{ text?: string; url: string }>): string | null {
  const current = parseUrl(currentUrl);
  if (!current) return null;
  const currentKey = current.href.replace(/#.*$/, '');
  const bookId = siteChapterBookId(site, currentUrl);
  for (const link of links) {
    const text = (link.text ?? '').replace(/\s+/g, '').trim();
    if (!/^下一章/.test(text)) continue;
    const url = parseUrl(link.url);
    if (!url || !sameSiteHost(site, url)) continue;
    url.hash = '';
    if (url.href === currentKey) continue;
    if (!testPattern(site.chapterUrlPattern, url)) continue;
    if (bookId && siteChapterBookId(site, url.href) !== bookId) continue;
    return url.href;
  }
  return null;
}

function chapterBaseKey(url: URL): string {
  return url.pathname.replace(/_\d+(\.html?)$/i, '$1') + url.search;
}

/** 从章节页链接里找同一章的分页「下一页」（如 wodushu 的 _2.html）；没有返回 null。 */
export function extractNextPageLink(site: WebSiteDef, currentUrl: string, links: ReadonlyArray<{ text?: string; url: string }>): string | null {
  const current = parseUrl(currentUrl);
  if (!current) return null;
  const currentKey = current.href.replace(/#.*$/, '');
  const baseKey = chapterBaseKey(current);
  for (const link of links) {
    const text = (link.text ?? '').replace(/\s+/g, '').trim();
    if (!/^下一页/.test(text)) continue;
    const url = parseUrl(link.url);
    if (!url || !sameSiteHost(site, url)) continue;
    url.hash = '';
    if (url.href === currentKey) continue;
    if (chapterBaseKey(url) !== baseKey) continue;
    if (!testPattern(site.chapterUrlPattern, url)) continue;
    return url.href;
  }
  return null;
}

const TITLE_NOISE_RE = /(?:最新章节|全文阅读|免费阅读|无弹窗|笔趣阁|小说网|小说阅读网|在线阅读|章节目录|章节列表)/;
const CHAPTER_IN_TITLE_RE = /第\s*[0-9零一二三四五六七八九十百千万两]+\s*[章节回卷节]|序章|楔子|番外/;

/** 把网页标题清洗成适合样本列表展示的「书名 · 章节名」（最多 40 字）。 */
export function cleanNovelTitle(pageTitle: string, site: WebSiteDef, fallback = ''): string {
  const raw = (pageTitle ?? '').replace(/\s+/g, ' ').trim();
  const host = site.host.toLowerCase();
  const bareHost = host.replace(/^www\./, '');
  const parts = raw.split(/[_|｜\-–—]/).map((part) => part.trim()).filter(Boolean).filter((part) => {
    const low = part.toLowerCase();
    if (low === host || low === bareHost) return false;
    if (part === site.name) return false;
    if (TITLE_NOISE_RE.test(part)) return false;
    return true;
  });
  const chapterIndex = parts.findIndex((part) => CHAPTER_IN_TITLE_RE.test(part));
  const chosen = chapterIndex > 1 ? [parts[0], parts[chapterIndex]] : parts.slice(0, 2);
  const joined = chosen.join(' · ').trim();
  const cleaned = (joined || fallback.trim() || raw).slice(0, 40);
  return cleaned || '章节样本';
}

/** 从书籍详情页标题里尽量取出书名（最多 40 字）。 */
export function deriveBookTitle(pageTitle: string, bookUrl: string): string {
  const raw = (pageTitle ?? '').replace(/\s+/g, ' ').trim();
  const parts = raw.split(/[_|｜\-–—]/).map((part) => part.trim()).filter(Boolean).filter((part) => !TITLE_NOISE_RE.test(part));
  const first = parts[0] ?? '';
  const cleaned = first.replace(/(?:最新章节|全文阅读|免费阅读|无弹窗|小说)$/, '').trim().slice(0, 40);
  if (cleaned) return cleaned;
  try { return new URL(bookUrl).hostname; } catch { return '未命名书籍'; }
}

/** 给设置页展示用的站点清单。 */
export function webSiteSummaries(enabledIds: readonly string[]): Array<{ id: string; name: string; host: string; enabled: boolean }> {
  const enabled = new Set(enabledIds);
  return WEB_SITES.map((site) => ({ id: site.id, name: site.name, host: site.host, enabled: enabled.has(site.id) }));
}