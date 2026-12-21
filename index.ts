/*! 小说写作插件：按文风、日更章数与每章字数自动连载；三层大纲、章节保护、钩子承接、可控主动学习。
 * 公开契约：plugins/<id>/plugin.yaml + index.ts 导出 apply(ctx)。
 */

import { readFileSync } from 'node:fs';
import type { Context } from '../../core/context.ts';
import { Store } from './lib/store.ts';
import { NovelService } from './lib/service.ts';
import { StoryService } from './lib/story.ts';
import { CorpusService, type SurfLike } from './lib/corpus-service.ts';
import { SchedulerService } from './lib/scheduler.ts';
import { registerTools } from './lib/tools.ts';
import { registerWeb } from './lib/web.ts';

function manifestVersion(): string {
  try {
    const yaml = readFileSync(new URL('./plugin.yaml', import.meta.url), 'utf8');
    return /^version:\s*(\S+)/m.exec(yaml)?.[1] ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const VERSION = manifestVersion();

export async function apply(ctx: Context) {
  const store = new Store(ctx);
  const service = await NovelService.create(ctx, store);
  const story = new StoryService(ctx, store);
  // 可选对接「网上冲浪」插件：有则支持粘贴链接入库与联网检索学习；没有则不影响其他功能。
  let surf: SurfLike | null = null;
  ctx.optional<SurfLike>('surf', (binding) => {
    surf = binding?.service ?? null;
  });
  const corpus = new CorpusService(ctx, store, () => surf, () => service.config);
  const scheduler = new SchedulerService(ctx, service, story, corpus);

  registerTools(ctx, service, story, corpus);
  registerWeb(ctx, service, story, corpus, scheduler, { version: VERSION });

  // 进程内轮询：到点补更；宿主在线才触发，不追溯历史欠账。
  const ticker = setInterval(() => {
    void scheduler.tick().catch(() => undefined);
  }, 60_000);
  ticker.unref?.();
  ctx.effect(() => () => clearInterval(ticker));

  const kick = () => {
    void scheduler.tick().catch(() => undefined);
  };
  kick();
  ctx.on('whalelife/ready', () => kick());
  // 有真人消息进来时顺手补当天缺的章节；只读配置与落盘，不打扰对话。
  ctx.on('channel/message', () => {
    kick();
  });

  ctx.logger.info('小说写作已启用', {
    enabled: service.config.enabled,
    dailyChapters: service.config.plan.dailyChapters,
    targetWords: service.config.plan.chapterTargetWords,
    updateTime: service.config.plan.updateTime,
    corpusEnabled: service.config.corpusEnabled,
    version: VERSION,
  });
}
