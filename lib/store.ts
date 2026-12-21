/*! 小说写作 plugin · 持久化读写：全局配置、作品、语料样本。 */

import type { Context } from '../../../core/context.ts';
import type { BookCrawlTask, CorpusSample, GlobalConfig, LearningLogEntry, Work } from './types.ts';
import { normalizeConfig, normalizeWork, normalizeCorpusSample } from './types.ts';

const CONFIG_FILE = 'config.json';
const CORPUS_FILE = 'corpus.json';
const LOG_FILE = 'learning-log.json';
const CRAWL_FILE = 'crawl-state.json';
const WORKS_DIR = 'works';
const MAX_LOGS = 200;
const MAX_CRAWL_TASKS = 30;

export class Store {
  private ctx: Context;

  constructor(ctx: Context) {
    this.ctx = ctx;
  }

  // ---------- 全局配置 ----------

  async readConfig(): Promise<GlobalConfig> {
    const raw = await this.ctx.config.read<unknown>(CONFIG_FILE).catch(() => ({}));
    return normalizeConfig(raw ?? {});
  }

  async saveConfig(config: GlobalConfig): Promise<void> {
    await this.ctx.config.save(CONFIG_FILE, config);
  }

  // ---------- 作品 ----------

  private workFile(id: string): string {
    return `${WORKS_DIR}/${id}.json`;
  }

  async listWorks(): Promise<Work[]> {
    // 配置存储不保证提供目录枚举；作品清单由各作品文件读回，缺失文件静默跳过。
    const known = await this.ctx.config.read<Record<string, unknown>>('works-index.json').catch((): Record<string, unknown> => ({}));
    const rawIds = Array.isArray(known.ids) ? known.ids : [];
    const ids = rawIds.map((id: unknown) => String(id));
    const works: Work[] = [];
    for (const id of ids) {
      const work = await this.readWork(id);
      if (work) works.push(work);
    }
    return works.sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  }

  async readWork(id: string): Promise<Work | null> {
    if (!id) return null;
    const raw = await this.ctx.config.read<unknown>(this.workFile(id)).catch(() => null);
    return normalizeWork(raw);
  }

  async writeWork(work: Work): Promise<void> {
    await this.ctx.config.save(this.workFile(work.id), work);
    await this.syncIndex(work.id, true);
  }

  async removeWork(id: string): Promise<void> {
    // 仅从索引移除；作品文件作为孤儿保留，不进入列表，避免删除 API 差异。
    await this.syncIndex(id, false);
  }

  private async syncIndex(id: string, present: boolean): Promise<void> {
    const known = await this.ctx.config.read<Record<string, unknown>>('works-index.json').catch((): Record<string, unknown> => ({}));
    const rawIds = Array.isArray(known.ids) ? known.ids : [];
    const ids = rawIds.map((cid: unknown) => String(cid));
    const next = present ? [...new Set([...ids, id])] : ids.filter((cid: string) => cid !== id);
    await this.ctx.config.save('works-index.json', { version: 1, ids: next });
  }

  // ---------- 语料样本 ----------

  async readCorpus(): Promise<CorpusSample[]> {
    const raw = await this.ctx.config.read<unknown>(CORPUS_FILE).catch(() => ({}));
    const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const list = Array.isArray(record.samples) ? record.samples : [];
    return list
      .map(normalizeCorpusSample)
      .filter((entry): entry is CorpusSample => Boolean(entry));
  }

  async writeCorpus(samples: CorpusSample[]): Promise<void> {
    await this.ctx.config.save(CORPUS_FILE, { version: 1, samples });
  }

  // ---------- 主动学习日志 ----------

  async readLogs(): Promise<LearningLogEntry[]> {
    const raw = await this.ctx.config.read<unknown>(LOG_FILE).catch(() => ({}));
    const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const list = Array.isArray(record.entries) ? record.entries : [];
    return list.filter((item): item is LearningLogEntry => Boolean(item) && typeof item === 'object');
  }

  /** 新日志放最前，最多保留 MAX_LOGS 条，避免日志文件无限增长。 */
  async appendLog(entry: LearningLogEntry): Promise<void> {
    const existing = await this.readLogs();
    const entries = [entry, ...existing].slice(0, MAX_LOGS);
    await this.ctx.config.save(LOG_FILE, { version: 1, entries });
  }

  // ---------- 整本连续学习进度 ----------

  async readCrawlState(): Promise<{ version: 1; tasks: BookCrawlTask[] }> {
    const raw = await this.ctx.config.read<unknown>(CRAWL_FILE).catch(() => ({}));
    const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const tasks = (Array.isArray(record.tasks) ? record.tasks : [])
      .filter((item): item is BookCrawlTask => Boolean(item) && typeof item === 'object' && typeof (item as BookCrawlTask).bookUrl === 'string')
      .slice(0, MAX_CRAWL_TASKS);
    return { version: 1, tasks };
  }

  async saveCrawlState(state: { version: 1; tasks: BookCrawlTask[] }): Promise<void> {
    await this.ctx.config.save(CRAWL_FILE, { version: 1, tasks: state.tasks.slice(0, MAX_CRAWL_TASKS) });
  }
}
