/*! 小说写作 plugin · 三层大纲：全书梗概 → 分卷卷纲。章纲在 story.ts 随章节生成。 */

import type { Context } from '../../../core/context.ts';
import type { Work } from './types.ts';
import { describeStyle, genreLabel } from './types.ts';
import { chat, clip, extractJson, resolveModel } from './ai.ts';

export type SynopsisOutline = {
  logline: string;
  synopsis: string;
  themes: string[];
  mainConflict: string;
};

export type VolumeOutline = {
  title: string;
  outline: string;
  beats: string[];
};

function styleLine(work: Work): string {
  return describeStyle(work.style);
}

function worldLine(work: Work): string {
  if (!work.worldbuilding.length) return '世界观设定：暂无，可在梗概中先搭基础背景。';
  const lines = work.worldbuilding.map((entry) => `- 【${entry.category}】${entry.name}：${clip(entry.detail, 120)}`);
  return `世界观设定：\n${lines.join('\n')}`;
}

function characterLine(work: Work): string {
  if (!work.characters.length) return '主要角色：暂无。';
  const lines = work.characters.map((char) => `- ${char.name}（${char.role === 'prototype' ? '主角' : char.role === 'villain' ? '反派' : '配角'}）：${clip(char.personality, 80)}${char.speech ? `；说话：${clip(char.speech, 60)}` : ''}`);
  return `主要角色：\n${lines.join('\n')}`;
}

export function buildSynopsisPrompt(work: Work, idea: string): { system: string; user: string } {
  const system = [
    '你是小说大纲策划助手，只输出一个 JSON 对象，不要解释，不要代码块。',
    '围绕给定题材、已有想法、世界观与角色搭一条完整可连载的故事线；不要照搬任何现有作品的具体情节。',
    '返回格式：{"logline":"一句话故事，不超过30字","synopsis":"全书梗概，300-500字","themes":["主题1","主题2"],"mainConflict":"核心冲突，不超过40字"}。',
  ].join('\n');
  const user = [
    `题材：${genreLabel(work.genre)}`,
    styleLine(work),
    worldLine(work),
    characterLine(work),
    idea ? `已有想法：${clip(idea, 500)}` : '已有想法：暂无，请自行构思一个稳妥的开篇方向。',
    work.synopsis ? `已有梗概：${clip(work.synopsis, 500)}` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

export function buildVolumePrompt(work: Work, goal: string): { system: string; user: string } {
  const system = [
    '你是小说分卷大纲助手，只输出一个 JSON 对象，不要解释，不要代码块。',
    '承接全书梗概，规划当前这一卷的主线推进、关键转折与收尾悬念；不要照搬现有作品情节。',
    '返回格式：{"title":"卷名，不超过12字","outline":"本卷卷纲，200-400字","beats":["关键节点1","关键节点2","关键节点3"]}。',
  ].join('\n');
  const user = [
    `题材：${genreLabel(work.genre)}`,
    `全书梗概：${clip(work.synopsis, 600)}`,
    styleLine(work),
    worldLine(work),
    characterLine(work),
    goal ? `本卷目标：${clip(goal, 300)}` : '',
  ].filter(Boolean).join('\n\n');
  return { system, user };
}

function parseSynopsis(raw: string): SynopsisOutline | null {
  const payload = extractJson<Record<string, unknown>>(raw);
  if (!payload) return null;
  const synopsis = typeof payload.synopsis === 'string' ? payload.synopsis.trim() : '';
  if (!synopsis) return null;
  return {
    logline: typeof payload.logline === 'string' ? payload.logline.trim().slice(0, 30) : '',
    synopsis,
    themes: Array.isArray(payload.themes) ? payload.themes.map((t) => String(t).slice(0, 12)).filter(Boolean).slice(0, 5) : [],
    mainConflict: typeof payload.mainConflict === 'string' ? payload.mainConflict.trim().slice(0, 40) : '',
  };
}

function parseVolume(raw: string): VolumeOutline | null {
  const payload = extractJson<Record<string, unknown>>(raw);
  if (!payload) return null;
  const outline = typeof payload.outline === 'string' ? payload.outline.trim() : '';
  if (!outline) return null;
  return {
    title: typeof payload.title === 'string' ? payload.title.trim().slice(0, 12) : `卷 ${1}`,
    outline,
    beats: Array.isArray(payload.beats) ? payload.beats.map((b) => String(b).slice(0, 40)).filter(Boolean).slice(0, 6) : [],
  };
}

/** 生成全书梗概；模型不可用或返回非法时抛错，由调用方保留已有内容。 */
export async function generateSynopsis(ctx: Context, work: Work, idea: string, modelId: string): Promise<SynopsisOutline> {
  if (!resolveModel(ctx, modelId)) throw Error('当前没有可调用的对话模型');
  const prompt = buildSynopsisPrompt(work, idea);
  const reply = await chat(ctx, modelId, prompt.system, prompt.user, 3000);
  const parsed = parseSynopsis(reply.text);
  if (!parsed) throw Error('模型返回的梗概格式无效，已保留原有内容');
  return parsed;
}

/** 生成分卷卷纲。 */
export async function generateVolumeOutline(ctx: Context, work: Work, goal: string, modelId: string): Promise<VolumeOutline> {
  if (!resolveModel(ctx, modelId)) throw Error('当前没有可调用的对话模型');
  const prompt = buildVolumePrompt(work, goal);
  const reply = await chat(ctx, modelId, prompt.system, prompt.user, 3000);
  const parsed = parseVolume(reply.text);
  if (!parsed) throw Error('模型返回的卷纲格式无效，已保留原有内容');
  return parsed;
}
