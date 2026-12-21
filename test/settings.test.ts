/*! 设置页渲染测试：文风预设选项、自定义输入与选中态。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsPage } from '../ui/settings.ts';
import { defaultConfig, normalizeStyle, STYLE_PRESETS } from '../lib/types.ts';
import { webSiteSummaries } from '../lib/web-sites.ts';

function render(config = defaultConfig()): string {
  return settingsPage({
    config,
    models: [{ id: 'm1', name: '测试模型', callable: true }],
    works: [],
    corpus: { total: 0, enabled: 0, likes: 0, dislikes: 0 },
    samples: [],
    learningLogs: [],
    surfAvailable: true,
    webSites: webSiteSummaries(config.webSites),
    crawl: null,
    status: { lastError: '', lastTickAt: '' },
    today: '2026-12-21',
    version: '0.4.0',
  });
}

test('设置页：渲染全部文风预设选项与自定义文风输入框', () => {
  const html = render();
  for (const preset of STYLE_PRESETS) assert.equal(html.includes(`<option value="${preset.id}"`), true, preset.label);
  assert.equal(html.includes('name="stylePreset"'), true);
  assert.equal(html.includes('name="styleCustom"'), true);
  assert.equal(html.includes('<option value="baihua" selected>'), true);
});

test('设置页：自定义文风原文回填并保持选中', () => {
  const config = defaultConfig();
  config.defaultStyle = normalizeStyle({ preset: 'custom', custom: '冷幽默短句、多内心独白', person: 'first', pace: 'fast', dialogueRatio: 25 });
  const html = render(config);
  assert.equal(html.includes('<option value="custom" selected>'), true);
  assert.equal(html.includes('冷幽默短句、多内心独白'), true);
  assert.equal(html.includes('value="first" selected'), true);
});

test('设置页：主动学习包含上传、粘贴链接、按题材采集入口、默认站点勾选与学习日志', () => {
  const config = defaultConfig();
  const html = settingsPage({
    config,
    models: [],
    works: [],
    corpus: { total: 1, enabled: 1, likes: 0, dislikes: 0 },
    samples: [{
      id: 's1', title: '某范文', source: 'web', sourceRef: 'https://example.com/a', tags: ['玄幻'],
      enabled: true, preference: 'like', chunks: 3, chars: 900, createdAt: '2026-12-21T02:00:00.000Z',
    }],
    learningLogs: [{
      id: 'l0', at: '2026-12-21T02:01:00.000Z', trigger: 'web', ok: true, title: '成功范文 · 第一章',
      sourceRef: 'https://example.com/ok', chars: 1200, chunks: 4, tags: ['言情'], error: '',
    }, {
      id: 'l1', at: '2026-12-21T02:00:00.000Z', trigger: 'web', ok: false, title: '检索：玄幻',
      sourceRef: 'https://example.com/b', chars: 0, chunks: 0, tags: [], error: '网页抓取失败：403',
    }],
    surfAvailable: false,
    webSites: webSiteSummaries(['wodushu', 'biquge365']),
    crawl: null,
    status: { lastError: '', lastTickAt: '' },
    today: '2026-12-21',
    version: '0.4.0',
  });
  for (const marker of ['id="corpus-file"', 'id="corpus-text"', 'id="corpus-add-btn"', 'id="corpus-url"', 'id="corpus-link-btn"', 'id="corpus-query"', 'id="corpus-web-btn"', '联网主动学习日志', 'data-sample-action="toggle"', '按题材联网学习', '按题材采集并学习', 'id="corpus-only-completed"', 'id="corpus-whole-book"', '自定义学习网站', 'id="custom-site-add-btn"', '暂无整本学习进度']) {
    assert.equal(html.includes(marker), true, marker);
  }
  assert.equal(html.includes('name="webSites" value="wodushu" checked'), true);
  assert.equal(html.includes('name="webSites" value="biquge365" checked'), true);
  assert.equal(html.includes('name="webSites" value="4yt" checked'), false);
  assert.equal(html.includes('我的书城网'), true);
  assert.equal(html.includes('笔趣阁365'), true);
  assert.equal(html.includes('四月天小说网'), true);
  assert.equal(html.includes('未检测到「网上冲浪」插件'), true);
  // 学习日志只展示成功入库记录，失败/跳过不在页面展示。
  assert.equal(html.includes('成功入库 1 条'), true);
  assert.equal(html.includes('成功范文 · 第一章'), true);
  assert.equal(html.includes('4 块 / 1200 字'), true);
  assert.equal(html.includes('网页抓取失败：403'), false);
  assert.equal(html.includes('检索：玄幻'), false);
});

test('设置页：展示自定义学习网站与整本学习进度', () => {
  const config = defaultConfig();
  config.webCustomSites = [{
    id: 'custom_a1', name: '示例小说站', url: 'https://www.example-novel.com/', genres: ['都市', '玄幻'],
    completedUrl: 'https://www.example-novel.com/full/', bookPattern: '', chapterPattern: '',
  }];
  const html = settingsPage({
    config,
    models: [],
    works: [],
    corpus: { total: 0, enabled: 0, likes: 0, dislikes: 0 },
    samples: [],
    learningLogs: [],
    surfAvailable: true,
    webSites: webSiteSummaries(config.webSites),
    crawl: {
      bookTitle: '测试书', siteName: '我的书城网', genreLabel: '都市', onlyCompleted: true,
      readChapters: 2, addedChapters: 2, status: 'reading', updatedAt: '2026-12-21T03:00:00.000Z',
    },
    status: { lastError: '', lastTickAt: '' },
    today: '2026-12-21',
    version: '0.5.0',
  });
  assert.equal(html.includes('示例小说站'), true);
  assert.equal(html.includes('https://www.example-novel.com/full/'), true);
  assert.equal(html.includes('data-custom-remove="custom_a1"'), true);
  assert.equal(html.includes('整本学习进度：我的书城网《测试书》已读 2 章（入库 2 章）'), true);
  assert.equal(html.includes('进行中，再次点击可续读'), true);
});

test('设置页：文风、主动学习、作品概览各自独立分区；作品概览展示梗概、卷纲与第一章正文', () => {
  const html = settingsPage({
    config: defaultConfig(),
    models: [],
    works: [{
      id: 'w1', title: '暗房', genre: 'dushi', status: 'ongoing', chapters: 2, words: 2600, updatedAt: '2026-12-21T08:00:00.000Z',
      synopsis: '盛夏，许栀回旧城外婆家收拾老屋。',
      volumes: [{ title: '红灯下的旧城', outline: '许栀帮秦看店，慢慢摸到暗房里的底片。', beats: ['归巷', '帮工', '暗处'] }],
      characters: 1, worldbuilding: 2,
      chapterList: [
        { id: 'c1', index: 0, title: '巷子拆了一半，还开着灯', status: 'draft', wordCount: 1406 },
        { id: 'c2', index: 1, title: '红灯下的显影', status: 'draft', wordCount: 1194 },
      ],
      firstChapter: { id: 'c1', title: '巷子拆了一半，还开着灯', body: '外婆家的门锁生了锈，我用肩膀撞了两下才推开。' },
    }],
    corpus: { total: 0, enabled: 0, likes: 0, dislikes: 0 },
    samples: [],
    learningLogs: [],
    surfAvailable: true,
    webSites: webSiteSummaries([]),
    crawl: null,
    status: { lastError: '', lastTickAt: '' },
    today: '2026-12-21',
    version: '0.5.1',
  });
  for (const marker of ['data-tab-panel="style"', 'data-tab-panel="learning"', 'data-tab-panel="works"', 'data-tab-target="works"', 'id="section-style"', 'id="section-learning"', 'id="section-works"', 'class="work-card"', '《暗房》', '盛夏，许栀回旧城外婆家收拾老屋。', '红灯下的旧城', '巷子拆了一半，还开着灯', '外婆家的门锁生了锈', 'data-chapter-id="c1" open', 'data-chapter-id="c2"']) {
    assert.equal(html.includes(marker), true, marker);
  }
  // 作品概览在设置表单之外，且默认隐藏，点击顶部「作品概览」标签后展示。
  assert.equal(html.indexOf('id="section-works"') > html.indexOf('</form>'), true);
  assert.equal(html.includes('data-tab-panel="works" id="section-works" hidden'), true);
});