/*! 小说写作 plugin · 页面与接口注册。 */

import type { Context } from '../../../core/context.ts';
import type { NovelService } from './service.ts';
import type { StoryService } from './story.ts';
import type { CorpusService } from './corpus-service.ts';
import type { SchedulerService } from './scheduler.ts';
import { settingsPage, type SettingsData } from '../ui/settings.ts';
import { dateKey } from './time.ts';
import { webSiteSummaries } from './web-sites.ts';

function sendJson(res: any, code: number, body: unknown): void {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function sendHtml(res: any, html: string): void {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}

async function readJson(req: any, signal: AbortSignal): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 2 * 1024 * 1024) throw Error('请求体过大（上限 2MB）');
    chunks.push(buffer);
  }
  signal.throwIfAborted();
  const text = Buffer.concat(chunks).toString('utf8').trim();
  return text ? JSON.parse(text) : {};
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type WebOptions = { version: string };

export function registerWeb(
  ctx: Context,
  service: NovelService,
  story: StoryService,
  corpus: CorpusService,
  scheduler: SchedulerService,
  options: WebOptions,
): void {
  const base = '/plugins/novel/';

  async function snapshot(): Promise<SettingsData> {
    let models: SettingsData['models'] = [];
    try {
      models = ctx.models.list('chat').map((model) => ({ id: model.id, name: model.name, callable: model.callable }));
    } catch (error) {
      ctx.logger.warn('小说读取模型列表失败', { error: errorText(error) });
    }
    const works = await service.listWorks();
    const samples = await corpus.list();
    return {
      config: service.config,
      models,
      works: works.map((work) => {
        const first = work.chapters.find((chapter) => chapter.index === 0) ?? work.chapters[0] ?? null;
        return {
          id: work.id,
          title: work.title,
          genre: work.genre,
          status: work.status,
          chapters: work.chapters.length,
          words: work.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0),
          updatedAt: work.updatedAt,
          synopsis: work.synopsis,
          volumes: work.volumes.map((volume) => ({ title: volume.title, outline: volume.outline, beats: [...volume.beats] })),
          characters: work.characters.length,
          worldbuilding: work.worldbuilding.length,
          chapterList: work.chapters.map((chapter) => ({
            id: chapter.id, index: chapter.index, title: chapter.title, status: chapter.status, wordCount: chapter.wordCount,
          })),
          firstChapter: first ? { id: first.id, title: first.title, body: first.body } : null,
        };
      }),
      corpus: await corpus.stats(),
      samples: samples.map((sample) => ({
        id: sample.id,
        title: sample.title,
        source: sample.source,
        sourceRef: sample.sourceRef,
        tags: sample.tags,
        enabled: sample.enabled,
        preference: sample.preference,
        chunks: sample.chunks.length,
        chars: sample.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0),
        createdAt: sample.createdAt,
      })),
      learningLogs: (await corpus.logs(200)).filter((log) => log.ok).slice(0, 20),
      surfAvailable: corpus.webAvailable(),
      webSites: webSiteSummaries(service.config.webSites),
      crawl: await corpus.latestCrawl(),
      status: { lastError: scheduler.lastError, lastTickAt: scheduler.lastTickAt },
      today: dateKey(new Date()),
      version: options.version,
    };
  }

  ctx.web.page(base + 'settings', async (_req, res) => {
    try {
      sendHtml(res, settingsPage(await snapshot()));
    } catch (error) {
      ctx.logger.warn('小说设置页渲染失败', { error: errorText(error) });
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('设置页加载失败，请稍后重试');
    }
  }, { title: '小说写作设置', settings: true, navigation: true });

  ctx.web.api(base + 'config', async (req, res, { signal }) => {
    try {
      const body = await readJson(req, signal);
      const action = String(body?.action ?? 'read');
      if (action === 'read') {
        sendJson(res, 200, { ok: true, ...(await snapshot()) });
        return;
      }
      if (action === 'save') {
        const config = await service.saveConfig(body?.config && typeof body.config === 'object' ? body.config : {});
        sendJson(res, 200, { ok: true, config, snapshot: await snapshot() });
        return;
      }
      throw Error('操作无效');
    } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) });
    }
  });

  ctx.web.api(base + 'data', async (_req, res) => {
    try {
      sendJson(res, 200, { ok: true, ...(await snapshot()) });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) });
    }
  });

  ctx.web.api(base + 'work', async (req, res, { signal }) => {
    try {
      const body = await readJson(req, signal);
      const action = String(body?.action ?? '');
      if (action === 'create') {
        const work = await service.createWork({
          title: body?.title, genre: body?.genre, synopsis: body?.synopsis, style: body?.style, plan: body?.plan,
        });
        sendJson(res, 200, { ok: true, work, snapshot: await snapshot() });
        return;
      }
      if (action === 'update') {
        const work = await service.updateWork(String(body?.workId ?? ''), {
          title: body?.title, synopsis: body?.synopsis, genre: body?.genre, status: body?.status, style: body?.style, plan: body?.plan,
        });
        sendJson(res, 200, { ok: true, work, snapshot: await snapshot() });
        return;
      }
      if (action === 'remove') {
        await service.removeWork(String(body?.workId ?? ''));
        sendJson(res, 200, { ok: true, snapshot: await snapshot() });
        return;
      }
      throw Error('作品动作只能是 create / update / remove');
    } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) });
    }
  });

  ctx.web.api(base + 'chapter', async (req, res, { signal }) => {
    try {
      const body = await readJson(req, signal);
      const action = String(body?.action ?? '');
      const workId = String(body?.workId ?? '');
      const config = service.config;
      const work = await service.getWork(workId);
      if (!work) throw Error('没有找到这部作品');
      if (action === 'generate') {
        const samples = config.corpusEnabled ? await corpus.retrieveForWork(work, 3) : [];
        const index = Number(body?.index);
        const result = Number.isInteger(index) && index >= 0
          ? await story.generateChapter(workId, index, { modelId: config.model, samples })
          : await story.generateNext(workId, { modelId: config.model, samples });
        sendJson(res, 200, { ok: true, chapter: result.chapter, withinTarget: result.withinTarget, snapshot: await snapshot() });
        return;
      }
      const chapterId = String(body?.chapterId ?? '');
      const chapter = work.chapters.find((item) => item.id === chapterId);
      if (!chapter) throw Error('没有找到这一章');
      if (action === 'read') {
        sendJson(res, 200, { ok: true, chapter });
        return;
      }
      if (action === 'edit') {
        const next = await story.editBody(workId, chapterId, String(body?.body ?? ''));
        sendJson(res, 200, { ok: true, chapter: next, snapshot: await snapshot() });
        return;
      }
      if (action === 'status') {
        const next = await story.setStatus(workId, chapterId, String(body?.status ?? '') as typeof chapter.status);
        sendJson(res, 200, { ok: true, chapter: next, snapshot: await snapshot() });
        return;
      }
      throw Error('章节动作只能是 generate / read / edit / status');
    } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) });
    }
  });

  ctx.web.api(base + 'corpus', async (req, res, { signal }) => {
    try {
      const body = await readJson(req, signal);
      const action = String(body?.action ?? '');
      if (action === 'add') {
        const sample = await corpus.add({
          title: body?.title, rawText: body?.rawText, source: body?.source, sourceRef: body?.sourceRef,
          onlyStyle: body?.onlyStyle, preference: body?.preference,
        });
        sendJson(res, 200, { ok: true, sample, snapshot: await snapshot() });
        return;
      }
      if (action === 'list') {
        sendJson(res, 200, { ok: true, samples: await corpus.list() });
        return;
      }
      if (action === 'addLink') {
        const result = await corpus.importLink({
          url: body?.url, title: body?.title, onlyStyle: body?.onlyStyle, preference: body?.preference,
        });
        sendJson(res, 200, { ok: true, sample: result.sample, truncated: result.truncated, snapshot: await snapshot() });
        return;
      }
      if (action === 'webSearch') {
        const result = await corpus.learnFromWeb({
          query: body?.query,
          limit: body?.limit,
          onlyCompleted: body?.onlyCompleted,
          wholeBook: body?.wholeBook,
        });
        sendJson(res, 200, { ok: true, ...result, snapshot: await snapshot() });
        return;
      }
      if (action === 'logs') {
        const limit = Math.max(1, Math.min(200, Math.floor(Number(body?.limit)) || 30));
        const logs = (await corpus.logs(200)).filter((log) => log.ok).slice(0, limit);
        sendJson(res, 200, { ok: true, logs });
        return;
      }
      if (action === 'toggle') {
        const next = await corpus.setEnabled(String(body?.id ?? ''), Boolean(body?.enabled));
        sendJson(res, 200, { ok: true, sample: next, snapshot: await snapshot() });
        return;
      }
      if (action === 'preference') {
        const next = await corpus.setPreference(String(body?.id ?? ''), String(body?.preference ?? 'none') as 'like' | 'dislike' | 'none');
        sendJson(res, 200, { ok: true, sample: next, snapshot: await snapshot() });
        return;
      }
      if (action === 'remove') {
        await corpus.remove(String(body?.id ?? ''));
        sendJson(res, 200, { ok: true, snapshot: await snapshot() });
        return;
      }
      throw Error('样本动作只能是 add / list / addLink / webSearch / logs / toggle / preference / remove');
    } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) });
    }
  });
}
