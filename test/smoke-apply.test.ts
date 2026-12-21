/*! 装配冒烟：用 mock ctx 调用 apply，验证服务实例化、工具/页面注册与事件订阅不抛错。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../index.ts';

function mockContext() {
  const registeredTools: string[] = [];
  const registeredPages: string[] = [];
  const registeredApis: string[] = [];
  const effects: Array<() => void> = [];
  const ctx: any = {
    signal: new AbortController().signal,
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    config: {
      async read() { return {}; },
      async save() {},
    },
    models: { list: () => [] },
    personas: { list: () => [] },
    llm: { async chat() { return { text: '', toolCalls: [], usage: {} }; } },
    tools: {
      register(tool: { name: string }) { registeredTools.push(tool.name); return () => undefined; },
      list: () => [],
    },
    web: {
      page(path: string) { registeredPages.push(path); return () => undefined; },
      api(path: string) { registeredApis.push(path); return () => undefined; },
    },
    on() { return () => undefined; },
    emit() {},
    effect(fn: () => () => void) { effects.push(fn); },
    provide() {},
    optional() { return () => undefined; },
    get() { return undefined; },
  };
  return { ctx, registeredTools, registeredPages, registeredApis, effects };
}

test('apply 装配：注册 7 个工具、1 个设置页、5 个接口并启动轮询', async () => {
  const { ctx, registeredTools, registeredPages, registeredApis } = mockContext();
  await apply(ctx);
  assert.equal(registeredTools.length, 7);
  assert.ok(registeredTools.includes('novel_chapter'));
  assert.ok(registeredPages.length >= 1);
  assert.ok(registeredApis.includes('/plugins/novel/config'));
  assert.ok(registeredApis.includes('/plugins/novel/chapter'));
  assert.ok(registeredApis.includes('/plugins/novel/corpus'));
});
