/*! 小说写作 plugin · 定时更新与漏更补更（进程内轮询，宿主在线才触发）。 */

import type { Context } from '../../../core/context.ts';
import type { Work } from './types.ts';
import type { NovelService } from './service.ts';
import type { StoryService } from './story.ts';
import type { CorpusService } from './corpus-service.ts';
import { dateKey, minuteOfDay, parseHHMM } from './time.ts';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type CatchUpResult = { generated: number; skipped: boolean; errors: string[] };

export class SchedulerService {
  private ctx: Context;
  private service: NovelService;
  private story: StoryService;
  private corpus: CorpusService;
  private ticking = false;
  lastTickAt = '';
  lastError = '';

  constructor(ctx: Context, service: NovelService, story: StoryService, corpus: CorpusService) {
    this.ctx = ctx;
    this.service = service;
    this.story = story;
    this.corpus = corpus;
  }

  /** 每分钟由 index 触发；到点且今日未达标则按策略补更，不追溯历史欠账。 */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const config = this.service.config;
      if (!config.enabled) return;
      const now = new Date();
      const today = dateKey(now);
      const works = await this.service.listWorks();
      for (const work of works) {
        if (work.status !== 'ongoing') continue;
        try {
          await this.catchUp(work, today, now);
        } catch (error) {
          this.lastError = errorText(error);
          this.ctx.logger.warn('小说自动更新失败', { workId: work.id, error: this.lastError });
        }
      }
      this.lastTickAt = now.toISOString();
    } finally {
      this.ticking = false;
    }
  }

  private async catchUp(work: Work, today: string, now: Date): Promise<CatchUpResult> {
    const config = this.service.config;
    const target = parseHHMM(work.plan.updateTime) ?? parseHHMM(config.plan.updateTime) ?? 20 * 60;
    if (minuteOfDay(now) < target) return { generated: 0, skipped: true, errors: [] };

    const policy = work.plan.catchUpPolicy;
    if (policy === 'skip') return { generated: 0, skipped: true, errors: [] };

    let todayCount = work.chapters.filter((chapter) => chapter.createdAt.startsWith(today)).length;
    let need = policy === 'today' ? (todayCount < 1 ? 1 : 0) : Math.max(0, work.plan.dailyChapters - todayCount);
    if (need <= 0) return { generated: 0, skipped: false, errors: [] };

    const samples = config.corpusEnabled ? await this.corpus.retrieveForWork(work, 3) : [];
    const errors: string[] = [];
    let generated = 0;
    while (need > 0) {
      try {
        const result = await this.story.generateNext(work.id, { modelId: config.model, samples });
        generated += 1;
        todayCount += 1;
        if (!result.withinTarget) {
          this.ctx.logger.warn('章节字数未达目标区间', { workId: work.id, wordCount: result.chapter.wordCount, target: result.chapter.targetWordCount });
        }
      } catch (error) {
        errors.push(errorText(error));
        break; // 模型/内容失败不再连环重试，下一轮 tick 再补
      }
      need -= 1;
    }
    return { generated, skipped: false, errors };
  }
}
