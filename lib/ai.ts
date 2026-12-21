/*! 小说写作 plugin · 模型选择、对话封装与返回解析。 */

import type { Context } from '../../../core/context.ts';
import type { ModelChoice } from '../../../core/model-connection.ts';

const CHAT_TIMEOUT_MS = 60_000;

/** 选取当前可调用的对话模型；优先指定模型，否则回落第一个 callable。 */
export function resolveModel(ctx: Context, modelId: string): ModelChoice | null {
  const models = ctx.models.list('chat');
  if (modelId) {
    const picked = models.find((model) => model.id === modelId && model.callable);
    if (picked) return picked;
  }
  return models.find((model) => model.callable) ?? null;
}

export type ChatResult = { text: string; model: string; finishReason: string };

/** 调一次对话模型；超时或不可用抛错，由调用方保留草稿/骨架并记录日志。 */
export async function chat(
  ctx: Context,
  modelId: string,
  system: string,
  user: string,
  maxTokens: number,
): Promise<ChatResult> {
  const model = resolveModel(ctx, modelId);
  if (!model) throw Error('当前没有可调用的对话模型，请在模型页配置后再试');
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]);
  const reply = await ctx.llm.chat({
    model: model.id,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    signal,
  });
  return { text: reply.text ?? '', model: model.id, finishReason: reply.finish_reason ?? '' };
}

/** 从模型返回中提取 JSON 对象；容忍围栏、解释文字与尾逗号。 */
export function extractJson<T = Record<string, unknown>>(raw: string): T | null {
  if (!raw) return null;
  const body = raw.replace(/```(?:json)?/gi, '').trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const slice = body.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.parse(slice) as T;
  } catch {
    return null;
  }
}

/** 截取文本前 N 字，用于上下文摘要控制。 */
export function clip(text: string, max: number): string {
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
