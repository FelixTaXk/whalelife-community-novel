/*! 工具输出契约测试：作品详情暴露章节 ID，章节可按 chapterId 或 index 读取正文。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { Store } from '../lib/store.ts';
import { NovelService } from '../lib/service.ts';
import { registerTools } from '../lib/tools.ts';

async function setup() {
  const files = new Map<string, unknown>();
  const tools = new Map<string, any>();
  const ctx: any = {
    signal: new AbortController().signal,
    config: {
      async read(file: string) { return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : {}; },
      async save(file: string, value: unknown) { files.set(file, JSON.parse(JSON.stringify(value))); },
    },
    emit() {},
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    tools: { register(def: any) { tools.set(def.name, def); return () => undefined; } },
  };
  const store = new Store(ctx);
  const service = await NovelService.create(ctx, store);
  const work = await service.createWork({ title: '暗房', genre: 'dushi', synopsis: '盛夏回旧城。' });
  const now = new Date().toISOString();
  work.chapters.push({
    id: 'cfirst01', index: 0, title: '巷子拆了一半，还开着灯', outline: '回旧城', body: '外婆家的门锁生了锈。',
    summary: '回旧城', hook: '暗房门开着', status: 'draft', wordCount: 12, targetWordCount: 2000,
    versions: [], source: 'auto', createdAt: now, updatedAt: now,
  });
  await store.writeWork(work);
  registerTools(ctx, service, {} as any, {} as any);
  return { tools, workId: work.id };
}

test('novel_works 详情：章节行带章节 ID，并给出读取正文的调用方式', async () => {
  const { tools, workId } = await setup();
  const worksTool = tools.get('novel_works');
  const text: string = await worksTool.run({ workId });
  assert.match(text, /章节ID：cfirst01/);
  assert.match(text, new RegExp(`workId=${workId}`));
  assert.match(text, /chapterId=cfirst01/);
  assert.match(text, /index=0/);
});

test('novel_chapter：read 支持 chapterId，也支持按 index 读取第一章正文', async () => {
  const { tools, workId } = await setup();
  const chapterTool = tools.get('novel_chapter');
  const byId: string = await chapterTool.run({ action: 'read', workId, chapterId: 'cfirst01' });
  assert.match(byId, /外婆家的门锁生了锈/);
  const byIndex: string = await chapterTool.run({ action: 'read', workId, index: 0 });
  assert.match(byIndex, /巷子拆了一半，还开着灯/);
  assert.match(byIndex, /外婆家的门锁生了锈/);
  const missing: string = await chapterTool.run({ action: 'read', workId, index: 9 });
  assert.match(missing, /没有找到这一章/);
});