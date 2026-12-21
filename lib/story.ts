/*! 小说写作 plugin · 章节状态机、上下文承接、正文生成与样本注入。 */

import { randomUUID } from 'node:crypto';
import type { Context } from '../../../core/context.ts';
import type {
  Chapter, ChapterStatus, CorpusSample, Work,
} from './types.ts';
import {
  genreLabel, countWords, withinTarget, CHAPTER_STATUS_ORDER, describeStyle,
} from './types.ts';
import { Store } from './store.ts';
import { chat, clip, extractJson, resolveModel } from './ai.ts';
import { retrieve } from './corpus.ts';

function newId(prefix: string): string {
  return `${prefix}${randomUUID().slice(0, 8)}`;
}

export type ChapterContext = {
  prevSummary: string;
  prevHook: string;
  recentSummaries: string[];
  cast: string[];
  world: string[];
};

export type ChapterPayload = {
  title: string;
  outline: string;
  body: string;
  summary: string;
  hook: string;
};

export type GenerateResult = {
  chapter: Chapter;
  usedModel: string;
  withinTarget: boolean;
};

const MAX_SAMPLES = 3;
const SAMPLE_CHUNK_PREVIEW = 2;

export class StoryService {
  private ctx: Context;
  private store: Store;
  // 同一插件的章节生成/改稿串行执行，避免定时补更与手动生成同时取到同一个下一章序号。
  private chain: Promise<void> = Promise.resolve();

  constructor(ctx: Context, store: Store) {
    this.ctx = ctx;
    this.store = store;
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.then(() => undefined, () => undefined);
    return run;
  }

  private async requireWork(id: string): Promise<Work> {
    const work = await this.store.readWork(id);
    if (!work) throw Error('没有找到这部作品，先创建或检查 ID');
    return work;
  }

  private async save(work: Work): Promise<void> {
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
  }

  /** 组装本章可用的上下文：上一章摘要/钩子、近期摘要、出场角色、设定。 */
  private buildContext(work: Work): ChapterContext {
    const sorted = [...work.chapters].sort((a, b) => a.index - b.index);
    const prev = sorted[sorted.length - 1];
    const recentSummaries = sorted.slice(-3).map((chapter) => `第${chapter.index + 1}章：${chapter.summary || '（无摘要）'}`);
    const cast = work.characters.map((char) => {
      const role = char.role === 'prototype' ? '主角' : char.role === 'villain' ? '反派' : '配角';
      return `${char.name}（${role}）${char.age ? `，${char.age}` : ''}：${clip(char.personality, 60)}${char.speech ? `；口癖/语气：${clip(char.speech, 40)}` : ''}`;
    });
    const world = work.worldbuilding.map((entry) => `【${entry.category}】${entry.name}：${clip(entry.detail, 100)}`);
    return {
      prevSummary: prev?.summary ?? '',
      prevHook: prev?.hook ?? '',
      recentSummaries,
      cast,
      world,
    };
  }

  private sampleQuery(work: Work): string {
    const parts = [genreLabel(work.genre), work.style.mood, ...work.characters.map((char) => char.name), ...work.worldbuilding.map((entry) => entry.name)];
    return parts.filter(Boolean).join(' ');
  }

  private sampleBlock(samples: CorpusSample[]): string {
    if (!samples.length) return '参照样本：无。';
    const lines = samples.map((sample) => {
      const profile = sample.styleProfile;
      const preview = sample.chunks.slice(0, SAMPLE_CHUNK_PREVIEW).map((chunk) => clip(chunk.text, 160)).join(' / ');
      const profileText = `句式均长 ${profile.avgSentenceLen}，对话占比 ${profile.dialogueRatio}%，描写密度 ${profile.descriptionDensity}，节奏 ${profile.pace}`;
      return `- 《${sample.title || '未命名样本'}》[${profileText}] 片段：${preview || '（无正文片段）'}`;
    });
    return [
      '参照样本（仅借鉴句式节奏与用词习惯，不得照搬情节、人物关系或原文句子）：',
      ...lines,
    ].join('\n');
  }

  buildChapterPrompt(
    work: Work,
    chapterIndex: number,
    context: ChapterContext,
    samples: CorpusSample[],
    targetWords: number,
  ): { system: string; user: string } {
    const s = work.style;
    const system = [
      '你是小说正文写作助手，只输出一个 JSON 对象，不要解释，不要代码块。',
      `按给定文风写作：${describeStyle(s)}。`,
      s.custom ? `自定义文风要求优先于预设默认：${s.custom}` : '',
      '承接上一章的情节、人物位置与情绪；本章开头不要重复复述上一章已发生的事。',
      '不要照搬任何参照样本的情节、人物关系或原文句子；样本只用于对齐句式节奏与用词。',
      `正文字数围绕目标 ${targetWords} 字（可上下浮动 ${work.plan.chapterWordTolerance}%），章节末尾留一个向下一章的钩子。`,
      '返回格式：{"title":"章节标题，不超过20字","outline":"本章章纲，80-200字","body":"本章正文","summary":"本章摘要，60-120字","hook":"章末钩子，不超过40字"}。',
    ].join('\n');
    const user = [
      `题材：${genreLabel(work.genre)}`,
      work.synopsis ? `全书梗概：${clip(work.synopsis, 400)}` : '',
      context.world.length ? `世界观设定：\n${context.world.join('\n')}` : '',
      context.cast.length ? `出场角色：\n${context.cast.join('\n')}` : '',
      context.recentSummaries.length ? `近期章节：\n${context.recentSummaries.join('\n')}` : '',
      context.prevHook ? `上一章钩子：${context.prevHook}` : '',
      `本章序号：第 ${chapterIndex + 1} 章`,
      this.sampleBlock(samples),
    ].filter(Boolean).join('\n\n');
    return { system, user };
  }

  private parseChapterPayload(raw: string): ChapterPayload | null {
    const payload = extractJson<Record<string, unknown>>(raw);
    if (!payload) return null;
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    if (!body) return null;
    return {
      title: typeof payload.title === 'string' ? payload.title.trim().slice(0, 20) : '',
      outline: typeof payload.outline === 'string' ? payload.outline.trim().slice(0, 2000) : '',
      body,
      summary: typeof payload.summary === 'string' ? payload.summary.trim().slice(0, 500) : '',
      hook: typeof payload.hook === 'string' ? payload.hook.trim().slice(0, 300) : '',
    };
  }

  /** 下一章序号；无章节时为 0。 */
  nextIndex(work: Work): number {
    return work.chapters.length ? Math.max(...work.chapters.map((chapter) => chapter.index)) + 1 : 0;
  }

  /** 生成指定序号章节；已 finalized/archived 的章节不会被自动覆盖，需显式 force 且仅对草稿态生效。 */
  async generateChapter(
    workId: string,
    chapterIndex: number,
    options: { force?: boolean; modelId: string; samples: CorpusSample[] },
  ): Promise<GenerateResult> {
    return this.serial(() => this.generateChapterInner(workId, chapterIndex, options));
  }

  private async generateChapterInner(
    workId: string,
    chapterIndex: number,
    options: { force?: boolean; modelId: string; samples: CorpusSample[] },
  ): Promise<GenerateResult> {
    const work = await this.requireWork(workId);
    const existing = work.chapters.find((chapter) => chapter.index === chapterIndex);
    if (existing && (existing.status === 'finalized' || existing.status === 'archived')) {
      throw Error(`第 ${chapterIndex + 1} 章已是${existing.status === 'finalized' ? '定稿' : '归档'}状态，不会自动覆盖；如需重写请先改为草稿`);
    }
    if (!resolveModel(this.ctx, options.modelId)) throw Error('当前没有可调用的对话模型');

    const context = this.buildContext(work);
    const samples = options.samples.length ? options.samples : retrieve(options.samples, this.sampleQuery(work), MAX_SAMPLES);
    const target = work.plan.chapterTargetWords;
    const prompt = this.buildChapterPrompt(work, chapterIndex, context, samples, target);
    // 输出预算：正文 + JSON 元数据；推理型模型还要预留思考 tokens，预算过小会被截断成不完整 JSON。
    let maxTokens = Math.min(32000, Math.max(1800, Math.round(target * 2.5 + 1000)));
    let reply = await chat(this.ctx, options.modelId, prompt.system, prompt.user, maxTokens);
    let parsed = this.parseChapterPayload(reply.text);
    if (!parsed && reply.finishReason === 'length') {
      maxTokens = Math.min(32000, Math.round(maxTokens * 1.6));
      reply = await chat(this.ctx, options.modelId, prompt.system, prompt.user, maxTokens);
      parsed = this.parseChapterPayload(reply.text);
      if (!parsed && reply.finishReason === 'length') {
        throw Error(`模型输出达到长度上限（max_tokens=${maxTokens}）仍未完成章节 JSON，请降低每章目标字数或换用输出上限更高的模型`);
      }
    }
    if (!parsed) throw Error('模型返回的章节格式无效，已保留原有内容');

    const now = new Date().toISOString();
    const wordCount = countWords(parsed.body);
    const within = withinTarget(wordCount, target, work.plan.chapterWordTolerance);
    const versions = existing ? [...existing.versions] : [];
    if (existing?.body) {
      versions.push({ body: existing.body, summary: existing.summary, hook: existing.hook, createdAt: now });
    }
    const chapter: Chapter = {
      id: existing?.id ?? newId('ch'),
      index: chapterIndex,
      title: parsed.title || `第 ${chapterIndex + 1} 章`,
      outline: parsed.outline || existing?.outline || '',
      body: parsed.body,
      summary: parsed.summary,
      hook: parsed.hook,
      status: existing?.status === 'polish' ? 'polish' : 'draft',
      wordCount,
      targetWordCount: target,
      versions: versions.slice(-10),
      source: 'auto',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const chapters = existing
      ? work.chapters.map((item) => (item.id === chapter.id ? chapter : item))
      : [...work.chapters, chapter];
    // 新章节归入当前最后一卷；已在卷中则不重复挂载。
    let volumes = work.volumes;
    if (volumes.length) {
      const last = volumes[volumes.length - 1];
      if (!last.chapterIds.includes(chapter.id)) {
        volumes = volumes.map((volume, index) =>
          index === volumes.length - 1 ? { ...volume, chapterIds: [...volume.chapterIds, chapter.id] } : volume,
        );
      }
    }
    await this.save({ ...work, chapters, volumes, lastGeneratedAt: now });
    this.ctx.emit('plugin:novel:chapter-generated', { workId, chapterId: chapter.id, index: chapterIndex, wordCount });
    return { chapter, usedModel: reply.model, withinTarget: within };
  }

  /** 生成下一章；在串行区内读取最新章节取序号，避免并发重复编号。 */
  async generateNext(workId: string, options: { force?: boolean; modelId: string; samples: CorpusSample[] }): Promise<GenerateResult> {
    return this.serial(async () => {
      const work = await this.requireWork(workId);
      return this.generateChapterInner(workId, this.nextIndex(work), options);
    });
  }

  /** 章节状态流转；定稿/归档受保护，不被普通改动覆盖。 */
  async setStatus(workId: string, chapterId: string, status: ChapterStatus): Promise<Chapter> {
    return this.serial(() => this.setStatusInner(workId, chapterId, status));
  }

  private async setStatusInner(workId: string, chapterId: string, status: ChapterStatus): Promise<Chapter> {
    const work = await this.requireWork(workId);
    if (!CHAPTER_STATUS_ORDER.includes(status)) throw Error('章节状态只能是 draft / polish / finalized / archived');
    const chapter = work.chapters.find((item) => item.id === chapterId);
    if (!chapter) throw Error('没有找到这一章');
    const next: Chapter = { ...chapter, status, updatedAt: new Date().toISOString() };
    work.chapters = work.chapters.map((item) => (item.id === chapterId ? next : item));
    await this.save(work);
    return next;
  }

  /** 手动改稿：保留旧版本，正文标记为 edited。 */
  async editBody(workId: string, chapterId: string, body: string): Promise<Chapter> {
    return this.serial(() => this.editBodyInner(workId, chapterId, body));
  }

  private async editBodyInner(workId: string, chapterId: string, body: string): Promise<Chapter> {
    const work = await this.requireWork(workId);
    const chapter = work.chapters.find((item) => item.id === chapterId);
    if (!chapter) throw Error('没有找到这一章');
    const trimmed = body.trim();
    if (!trimmed) throw Error('正文不能为空');
    const now = new Date().toISOString();
    const versions = [...chapter.versions, { body: chapter.body, summary: chapter.summary, hook: chapter.hook, createdAt: now }].slice(-10);
    const next: Chapter = {
      ...chapter,
      body: trimmed,
      wordCount: countWords(trimmed),
      versions,
      source: 'edited',
      updatedAt: now,
    };
    work.chapters = work.chapters.map((item) => (item.id === chapterId ? next : item));
    await this.save(work);
    return next;
  }
}
