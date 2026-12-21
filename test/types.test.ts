/*! 小说写作 plugin · 配置与模型规范化纯函数测试。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countWords, defaultConfig, normalizeConfig, normalizeStyle, normalizeWork, withinTarget, describeStyle, STYLE_PRESETS,
} from '../lib/types.ts';

test('默认配置：启用、中性文风、日更 1 章、2000 字、20:00 更新', () => {
  const config = defaultConfig();
  assert.equal(config.enabled, true);
  assert.equal(config.plan.dailyChapters, 1);
  assert.equal(config.plan.chapterTargetWords, 2000);
  assert.equal(config.plan.updateTime, '20:00');
  assert.equal(config.corpusEnabled, true);
});

test('配置规范化：非法值回落默认，数值被 clamp，策略枚举回落', () => {
  const normalized = normalizeConfig({
    plan: { dailyChapters: 99, chapterTargetWords: 50, chapterWordTolerance: 99, updateTime: '99:99', catchUpPolicy: 'bogus' },
  });
  assert.equal(normalized.plan.dailyChapters, 10);
  assert.equal(normalized.plan.chapterTargetWords, 300);
  assert.equal(normalized.plan.chapterWordTolerance, 50);
  assert.equal(normalized.plan.updateTime, '20:00');
  assert.equal(normalized.plan.catchUpPolicy, 'catchup');
});

test('字数统计：中文字符 + 英文词，剔除空白标点', () => {
  assert.equal(countWords('你好，世界！'), 4);
  assert.equal(countWords('hello world 小说'), 4);
  assert.equal(countWords(''), 0);
});

test('目标区间：容差内达标，超出上下限不达标', () => {
  assert.equal(withinTarget(2000, 2000, 15), true);
  assert.equal(withinTarget(1700, 2000, 15), true); // 下限 1700
  assert.equal(withinTarget(2300, 2000, 15), true); // 上限 2300
  assert.equal(withinTarget(1600, 2000, 15), false);
  assert.equal(withinTarget(2400, 2000, 15), false);
});

test('作品规范化：缺标题返回 null，合法作品回填默认状态', () => {
  assert.equal(normalizeWork({ id: 'w1', title: '' }), null);
  const work = normalizeWork({ id: 'w1', title: '测试书', genre: 'xuanhuan' });
  assert.ok(work);
  assert.equal(work!.title, '测试书');
  assert.equal(work!.status, 'ongoing');
  assert.equal(work!.chapters.length, 0);
});

test('文风预设：至少 8 种命名预设 + 自定义，默认白话流畅', () => {
  assert.equal(STYLE_PRESETS.filter((preset) => preset.id !== 'custom' && preset.values).length >= 8, true);
  assert.equal(STYLE_PRESETS.some((preset) => preset.id === 'custom' && preset.values === null), true);
  assert.equal(defaultConfig().defaultStyle.preset, 'baihua');
  assert.equal(defaultConfig().defaultStyle.custom, '');
});

test('文风预设规范化：只传 preset 即整套套用，显式字段可微调', () => {
  const gufeng = normalizeStyle({ preset: 'gufeng' });
  assert.equal(gufeng.preset, 'gufeng');
  assert.equal(gufeng.languageStyle, '古风');
  assert.equal(gufeng.mood, '含蓄典雅');
  assert.equal(gufeng.dialogueRatio, 35);
  const tuned = normalizeStyle({ preset: 'gufeng', dialogueRatio: 10, pace: 'fast' });
  assert.equal(tuned.dialogueRatio, 10);
  assert.equal(tuned.pace, 'fast');
  assert.equal(tuned.perspective, '限制视角');
});

test('文风自定义：preset=custom 保留自定义描述与参数，未知预设回落 fallback', () => {
  const custom = normalizeStyle({ preset: 'custom', custom: '冷幽默短句，多内心独白，少用成语', languageStyle: '冷幽默', pace: 'fast', dialogueRatio: 20 });
  assert.equal(custom.preset, 'custom');
  assert.equal(custom.custom, '冷幽默短句，多内心独白，少用成语');
  assert.equal(custom.languageStyle, '冷幽默');
  assert.equal(custom.pace, 'fast');
  const fallback = defaultConfig().defaultStyle;
  assert.equal(normalizeStyle({ preset: 'nope' }, fallback).preset, fallback.preset);
  const prompt = describeStyle(custom);
  assert.equal(prompt.includes('自定义'), true);
  assert.equal(prompt.includes('冷幽默短句'), true);
});
