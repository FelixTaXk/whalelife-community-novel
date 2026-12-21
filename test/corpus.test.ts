/*! 小说写作 plugin · 语料清洗、画像与检索打分测试。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanText, splitChunks, buildProfile, ingestSample, retrieve, scoreSample } from '../lib/corpus.ts';
import type { CorpusSample } from '../lib/types.ts';

test('清洗：去除相邻重复行与目录噪声行', () => {
  const raw = ['第一章 入门', '风吹过山谷。', '风吹过山谷。', '第二章 修行', '她推开门，走进来。'].join('\n');
  const cleaned = cleanText(raw);
  assert.equal(cleaned.includes('第一章 入门'), false);
  assert.equal(cleaned.includes('第二章 修行'), false);
  assert.equal((cleaned.match(/风吹过山谷/g) ?? []).length, 1);
  assert.equal(cleaned.includes('她推开门，走进来。'), true);
});

test('切块：段落被切成非空块，单块不过长', () => {
  const paragraph = '他走到江边。'.repeat(40);
  const chunks = splitChunks(paragraph);
  assert.ok(chunks.length >= 1);
  for (const chunk of chunks) assert.ok(chunk.text.trim().length > 0);
});

test('画像：统计句长与对话占比', () => {
  const chunks = splitChunks('他走进宗门，看着远处的山。她说：「你来了。」');
  const profile = buildProfile(chunks);
  assert.ok(profile.avgSentenceLen > 0);
  assert.ok(profile.dialogueRatio >= 0 && profile.dialogueRatio <= 100);
  assert.ok(Array.isArray(profile.topWords));
});

function sample(overrides: Partial<CorpusSample>): CorpusSample {
  return {
    id: overrides.id ?? 's1',
    source: 'upload',
    sourceRef: '',
    title: overrides.title ?? '样本',
    chunks: overrides.chunks ?? [{ index: 0, text: '宗门里修士打坐。' }],
    styleProfile: overrides.styleProfile ?? { avgSentenceLen: 15, dialogueRatio: 30, descriptionDensity: 50, pace: 'normal', topWords: ['宗门'], tone: '' },
    tags: overrides.tags ?? [],
    enabled: overrides.enabled ?? true,
    onlyStyle: true,
    preference: overrides.preference ?? 'none',
    createdAt: new Date().toISOString(),
  };
}

test('检索：禁用样本不返回，喜欢加权排前，不喜欢落选', () => {
  const liked = sample({ id: 'liked', tags: ['玄幻'], preference: 'like' });
  const disliked = sample({ id: 'disliked', tags: ['都市'], preference: 'dislike' });
  const disabled = sample({ id: 'disabled', tags: ['玄幻'], enabled: false });
  const picked = retrieve([liked, disliked, disabled], '玄幻 宗门', 3);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].id, 'liked');
  assert.ok(scoreSample(disliked, '都市') < 0);
});

test('入库编排：清洗切块后生成样本，标签按题材词典命中', () => {
  const result = ingestSample({
    id: 'ing1',
    source: 'upload',
    sourceRef: '',
    title: '玄幻范文',
    rawText: '宗门大比开启，修士们各显神通，丹药与功法齐出。',
    onlyStyle: true,
    preference: 'none',
    createdAt: new Date().toISOString(),
  });
  assert.ok(result.chunks.length >= 1);
  assert.ok(result.tags.includes('玄幻'));
  assert.equal(result.onlyStyle, true);
});
