/*! 主动学习编排测试：上传日志、链接抓取、联网检索与具体章节过滤/失败日志。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { Store } from '../lib/store.ts';
import { CorpusService, normalizeHttpUrl, type SurfLike, type SurfSearchItem } from '../lib/corpus-service.ts';

const SAMPLE = `暮色压下来的时候，青石阶上还挂着未干的水珠。林砚背着旧竹篓，站在宗门外门那块斑驳的石碑前，指尖在袖子里微微发紧，掌心的汗水把衣料浸出一小片凉意。
山风从身后的松林里穿过，带着潮湿的草木气息，也把远处演武场的钟声送了过来。他抬头望了一眼那块高悬的匾额，上面的金漆已经剥落大半，却仍能看出「青云」两个字。
「外门弟子，只收灵根未损之人。」执事长老抬起眼皮，语气平淡得像在说一件与己无关的事。周围的少年低着头不敢出声，只有林砚往前迈了半步。
他从怀里取出那半卷焦黑的残破功法，纸页边缘卷曲发脆，隐约有古老符文在暮色里流转。人群里响起一阵压低的议论声，谁也认不出这是什么品阶的功法。
执事长老的目光终于停在那残卷上，停了很久，久到林砚以为自己会被当场赶下山门。
他深吸了一口气，把残卷重新展开在掌心。泛黄的纸页上，那些细小的符文像是感应到了什么，一点一点亮起微弱的金光，映得他半边侧脸都清晰起来。`;

type FakePage = string | { title: string; text: string; links?: Array<{ text: string; url: string }> };

function setup(surf: SurfLike | null = null, sitesOrConfig?: string[] | Record<string, unknown>) {
  const files = new Map<string, unknown>();
  const ctx: any = {
    signal: new AbortController().signal,
    config: {
      async read(file: string) { return files.has(file) ? JSON.parse(JSON.stringify(files.get(file))) : {}; },
      async save(file: string, value: unknown) { files.set(file, JSON.parse(JSON.stringify(value))); },
    },
    emit() {},
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  };
  const store = new Store(ctx);
  const config = Array.isArray(sitesOrConfig) ? { webSites: sitesOrConfig } : sitesOrConfig;
  const getConfig = config === undefined ? undefined : () => config as any;
  const corpus = new CorpusService(ctx, store, () => surf, getConfig);
  return { corpus, store, files };
}

function fakeSurf(pages: Record<string, FakePage>, results: SurfSearchItem[] = []): SurfLike {
  return {
    async read(input) {
      const key = input.url ?? '';
      if (input.pageRef && input.offset !== undefined) return { status: 'ok', data: { pageRef: input.pageRef, url: key || 'https://example.com', title: '', text: '', truncated: false, links: [] } };
      const raw = pages[key];
      if (raw === undefined) return { status: 'error', error: { code: 'fetch_failed', message: 'HTTP 404' } };
      const title = typeof raw === 'string' ? '第一章 残卷' : raw.title;
      const text = typeof raw === 'string' ? raw : raw.text;
      const links = typeof raw === 'string' ? [] : (raw.links ?? []);
      return { status: 'ok', data: { pageRef: `page_${Object.keys(pages).indexOf(key)}`, url: key, title, text, truncated: false, links } };
    },
    async search() {
      return { status: 'ok', data: { results } };
    },
  };
}

test('链接校验：只接受 http/https，非法链接给出中文提示', () => {
  assert.equal(normalizeHttpUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.throws(() => normalizeHttpUrl(''), /请输入小说链接/);
  assert.throws(() => normalizeHttpUrl('ftp://example.com/a'), /只支持 http 或 https/);
  assert.throws(() => normalizeHttpUrl('不是链接'), /链接格式不正确/);
});

test('上传入库：成功写一条 upload 来源日志', async () => {
  const { corpus, store } = setup();
  const sample = await corpus.add({ title: '玄幻样本', rawText: SAMPLE });
  assert.equal(sample.source, 'upload');
  const logs = await store.readLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].trigger, 'upload');
  assert.equal(logs[0].ok, true);
  assert.equal(logs[0].chunks, sample.chunks.length);
});

test('上传入库失败（内容过短）：也写失败日志', async () => {
  const { corpus, store } = setup();
  await assert.rejects(() => corpus.add({ title: '太短', rawText: '只有几个字' }), /太短/);
  const logs = await store.readLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].ok, false);
  assert.equal(logs[0].trigger, 'upload');
});

test('链接入库：经网上冲浪抓取具体章节正文入库，重复链接被拒绝并记日志', async () => {
  const url = 'https://novel.example.com/book/12345/67890.html';
  const { corpus, store } = setup(fakeSurf({ [url]: SAMPLE }));
  const result = await corpus.importLink({ url });
  assert.equal(result.sample.source, 'link');
  assert.equal(result.sample.sourceRef, url);
  assert.equal(result.sample.title, '第一章 残卷');
  assert.ok(result.sample.chunks.length >= 1);
  let logs = await store.readLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].trigger, 'link');
  assert.equal(logs[0].ok, true);
  assert.equal(logs[0].sourceRef, url);

  await assert.rejects(() => corpus.importLink({ url }), /已入库/);
  logs = await store.readLogs();
  assert.equal(logs.length, 2);
  assert.equal(logs[0].ok, false);
  assert.equal(logs[0].trigger, 'link');
});

test('链接入库：目录/排行榜页面被拒绝，并写失败日志', async () => {
  const { corpus, store } = setup(fakeSurf({}));
  await assert.rejects(
    () => corpus.importLink({ url: 'https://www.zongheng.com/categories?cateFineId=8103&bookType=0' }),
    /不是具体章节正文/,
  );
  const logs = await store.readLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].ok, false);
  assert.match(logs[0].error, /列表页|目录|排行榜/);
});

test('链接入库：页面标题是榜单/正文过短时按非具体小说正文拒绝', async () => {
  const url = 'https://novel.example.com/book/12345/67890.html';
  const listingTitle = fakeSurf({ [url]: { title: '都市小说,都市小说排行榜完本,好看的都市小说 - 纵横中文网', text: SAMPLE } });
  const a = setup(listingTitle);
  await assert.rejects(() => a.corpus.importLink({ url }), /不是具体小说正文/);

  const shortPage = fakeSurf({ [url]: { title: '第一章 残卷', text: '只有一小段简介，没有成段正文。' } });
  const b = setup(shortPage);
  await assert.rejects(() => b.corpus.importLink({ url }), /不是具体小说正文/);
});

test('链接入库：未安装网上冲浪时明确失败并写日志', async () => {
  const { corpus, store } = setup(null);
  await assert.rejects(() => corpus.importLink({ url: 'https://novel.example.com/book/12345/67890.html' }), /网上冲浪/);
  const logs = await store.readLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].ok, false);
  assert.match(logs[0].error, /网上冲浪/);
});

test('联网检索学习：只收录具体章节，目录/榜单/非章节页被跳过并记原因，全部写入学习日志', async () => {
  const good = 'https://novel.example.com/book/12345/67890.html';
  const bad = 'https://www.zongheng.com/categories?cateFineId=8103&bookType=0';
  const article = 'https://example.com/blog/how-to-write-novel';
  const surf = fakeSurf({ [good]: SAMPLE }, [
    { title: '都市小说,都市小说排行榜完本 - 纵横中文网', url: bad, snippet: '摘要' },
    { title: '好章节', url: good, snippet: '摘要' },
    { title: '写小说技巧分享', url: article, snippet: '摘要' },
    { title: '非网页', url: 'ftp://example.com/x', snippet: '摘要' },
  ]);
  const { corpus, store } = setup(surf);
  const result = await corpus.learnFromWeb({ query: '诡秘之主 第一章', limit: 3 });
  assert.equal(result.mode, 'search');
  assert.equal(result.searchQuery, '诡秘之主 第一章');
  assert.equal(result.found, 4);
  assert.equal(result.added, 1);
  assert.equal(result.failed, 3);
  assert.equal(result.logs.length, 4);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 1);
  assert.equal(samples[0].source, 'web');
  assert.equal(samples[0].sourceRef, good);
  const logs = await store.readLogs();
  assert.equal(logs.length, 4);
  assert.equal(logs.filter((log) => log.ok).length, 1);
  assert.equal(logs.every((log) => log.trigger === 'web'), true);
  assert.equal(logs.some((log) => /列表页/.test(log.error)), true);
  assert.equal(logs.some((log) => /未识别为具体小说章节页/.test(log.error)), true);
});

test('联网检索学习：章节 URL 打开后是榜单/导航页时同样拒绝，并写入总结日志', async () => {
  const url = 'https://novel.example.com/book/12345/67890.html';
  const surf = fakeSurf({ [url]: { title: '都市小说排行榜完本 - 纵横中文网', text: SAMPLE } }, [
    { title: '第一章 残卷', url, snippet: '摘要' },
  ]);
  const { corpus, store } = setup(surf);
  const result = await corpus.learnFromWeb({ query: '诡秘之主 第1章', limit: 2 });
  assert.equal(result.mode, 'search');
  assert.equal(result.searchQuery, '诡秘之主 第1章');
  assert.equal(result.added, 0);
  assert.equal(result.failed, 1);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 0);
  const logs = await store.readLogs();
  assert.equal(logs.length, 2);
  assert.equal(logs.every((log) => log.ok === false), true);
});

test('按题材采集：从默认免费小说网站的分类页→书籍页→具体章节页轮流入库，样本带题材标签', async () => {
  const surf = fakeSurf({
    'https://www.wodushu.com/fenlei/nvsheng/1/': {
      title: '女生_好看的女生小说_我的书城网', text: '分类页',
      links: [
        { text: '女生', url: 'https://www.wodushu.com/fenlei/nvsheng/1/' },
        { text: 'www.wodushu.com', url: 'https://www.wodushu.com/book/294399/' },
        { text: 'www.wodushu.com', url: 'https://www.wodushu.com/book/296776/' },
      ],
    },
    'https://www.wodushu.com/book/294399/': {
      title: '测试书_作者_测试书最新章节_我的书城网', text: '书籍页',
      links: [
        { text: '开始阅读', url: 'https://www.wodushu.com/read/294399/37426492.html' },
        { text: '第761章 真正的商战（完）', url: 'https://www.wodushu.com/read/294399/59235889.html' },
        { text: '别的书', url: 'https://www.wodushu.com/read/999999/123456.html' },
      ],
    },
    'https://www.wodushu.com/read/294399/37426492.html': { title: '第一章 楔子_测试书_我的书城网', text: SAMPLE },
    'https://www.biquge365.net/sort/3_1/': {
      title: '都市言情小说_笔趣阁', text: '分类页',
      links: [{ text: 'www.biquge365.net', url: 'https://www.biquge365.net/book/406071/' }],
    },
    'https://www.biquge365.net/book/406071/': {
      title: '测试书二_第一章 初遇_笔趣阁', text: '书籍页',
      links: [{ text: '第一章 初遇', url: 'https://www.biquge365.net/chapter/406071/1001.html' }],
    },
    'https://www.biquge365.net/chapter/406071/1001.html': { title: '测试书二_第一章 初遇_笔趣阁', text: SAMPLE },
    'https://www.4yt.net/all': {
      title: '书库-四月天小说网', text: '书库',
      links: [
        { text: 'www.4yt.net', url: 'https://www.4yt.net/book/650846.html' },
        { text: '怡芊芊', url: 'https://user.4yt.net/see/www/30061478.html' },
      ],
    },
    'https://www.4yt.net/book/650846.html': {
      title: '前任劈腿，她转身闪婚男神_怡芊芊_作品介绍_最新章节_全文无弹窗免费阅读-四月天小说网', text: '书籍页',
      links: [
        { text: '关于更新问题', url: 'https://www.4yt.net/chapter/650846/15420862.html' },
        { text: '第一章 渣男的背叛', url: 'https://www.4yt.net/chapter/650846/11959934.html' },
        { text: '第二章 小白兔的逆袭', url: 'https://www.4yt.net/chapter/650846/11959944.html' },
      ],
    },
    'https://www.4yt.net/chapter/650846/11959934.html': {
      title: '前任劈腿，她转身闪婚男神_怡芊芊_第一章 渣男的背叛_阅读-四月天小说网', text: SAMPLE,
    },
  });
  const { corpus, store } = setup(surf);
  const result = await corpus.learnFromWeb({ query: '言情', limit: 3 });
  assert.equal(result.mode, 'sites');
  assert.equal(result.genre, 'yanqing');
  assert.equal(result.genreLabel, '言情');
  assert.equal(result.added, 3);
  assert.equal(result.found, 3);
  assert.equal(result.failed, 0);
  assert.equal(result.logs.filter((log) => log.ok).length, 3);
  assert.equal(result.sites?.length, 3);
  for (const run of result.sites ?? []) assert.equal(run.added, 1, run.name);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 3);
  assert.deepEqual(samples.map((sample) => new URL(sample.sourceRef).hostname).sort(), ['www.4yt.net', 'www.biquge365.net', 'www.wodushu.com']);
  assert.equal(samples.every((sample) => sample.source === 'web' && sample.tags.includes('言情')), true);
  assert.equal(samples.some((sample) => sample.title === '第一章 楔子 · 测试书'), true);
  assert.equal(samples.some((sample) => sample.title === '测试书二 · 第一章 初遇'), true);
  assert.equal(samples.some((sample) => sample.title === '前任劈腿，她转身闪婚男神 · 第一章 渣男的背叛'), true);

  // 再采集一次：相同章节已入库，应逐条跳过并写日志，不会重复入库。
  const again = await corpus.learnFromWeb({ query: '言情小说', limit: 3 });
  assert.equal(again.added, 0);
  assert.ok(again.failed >= 3);
  assert.equal((await store.readCorpus()).length, 3);
});

test('按题材采集：缺分类的站点写跳过日志，某本书抓取失败后继续换书，其余站点继续入库', async () => {
  const surf = fakeSurf({
    'https://www.biquge365.net/sort/6_1/': {
      title: '悬疑', text: '分类页',
      links: [
        { text: 'x', url: 'https://www.biquge365.net/book/999/' },
        { text: 'y', url: 'https://www.biquge365.net/book/1000/' },
      ],
    },
    // book/999 缺失 → 记失败日志并换下一本；book/1000 正常出章节
    'https://www.biquge365.net/book/1000/': {
      title: '悬疑书_笔趣阁', text: '书籍页',
      links: [{ text: '第3章 黑影', url: 'https://www.biquge365.net/chapter/1000/999.html' }],
    },
    'https://www.biquge365.net/chapter/1000/999.html': { title: '悬疑书_第3章 黑影_笔趣阁', text: SAMPLE },
  });
  const { corpus, store } = setup(surf);
  const result = await corpus.learnFromWeb({ query: '悬疑', limit: 3 });
  assert.equal(result.mode, 'sites');
  assert.equal(result.added, 1);
  assert.equal(result.failed, 0); // 站点级错误不计入章节候选失败数
  const byId = Object.fromEntries((result.sites ?? []).map((run) => [run.siteId, run]));
  assert.match(byId.wodushu.skipped ?? '', /没有「悬疑」分类/);
  assert.match(byId['4yt'].skipped ?? '', /没有「悬疑」分类/);
  assert.equal(byId.biquge365.added, 1);
  const logs = await store.readLogs();
  assert.equal(logs.some((log) => /没有「悬疑」分类/.test(log.error)), true);
  assert.equal(logs.some((log) => /书籍页抓取失败/.test(log.error)), true);
  assert.equal(logs.filter((log) => log.ok).length, 1);
  const samples = await store.readCorpus();
  assert.equal(samples[0].tags.includes('悬疑'), true);
});

test('按题材采集：未勾选任何站点或未安装网上冲浪时明确报错并写日志', async () => {
  const none = setup(fakeSurf({}), []);
  await assert.rejects(() => none.corpus.learnFromWeb({ query: '都市', limit: 2 }), /没有启用任何小说网站/);
  assert.equal((await none.store.readLogs())[0].ok, false);

  const noSurf = setup(null);
  await assert.rejects(() => noSurf.corpus.learnFromWeb({ query: '都市', limit: 2 }), /网上冲浪/);
  assert.match((await noSurf.store.readLogs())[0].error, /网上冲浪/);
});

test('按题材采集：只采集完本走各站完本分类页，无完本页站点记跳过，样本带「完本」标签', async () => {
  const surf = fakeSurf({
    'https://www.wodushu.com/quanben/fenlei/nvsheng/1/': {
      title: '完本女生_我的书城网', text: '完本分类',
      links: [{ text: 'www.wodushu.com', url: 'https://www.wodushu.com/book/7001/' }],
    },
    'https://www.wodushu.com/book/7001/': {
      title: '完本书一_第一章 初见_我的书城网', text: '书籍页',
      links: [{ text: '开始阅读', url: 'https://www.wodushu.com/read/7001/1001.html' }],
    },
    'https://www.wodushu.com/read/7001/1001.html': { title: '完本书一_第一章 初见_我的书城网', text: SAMPLE },
    'https://www.biquge365.net/full/3/': {
      title: '完本言情_笔趣阁', text: '完本分类',
      links: [{ text: 'www.biquge365.net', url: 'https://www.biquge365.net/book/7101/' }],
    },
    'https://www.biquge365.net/book/7101/': {
      title: '完本书二_第一章 重逢_笔趣阁', text: '书籍页',
      links: [{ text: '第一章 重逢', url: 'https://www.biquge365.net/chapter/7101/2001.html' }],
    },
    'https://www.biquge365.net/chapter/7101/2001.html': { title: '完本书二_第一章 重逢_笔趣阁', text: SAMPLE },
  });
  const { corpus, store } = setup(surf);
  const result = await corpus.learnFromWeb({ query: '言情', limit: 2, onlyCompleted: true });
  assert.equal(result.mode, 'sites');
  assert.equal(result.added, 2);
  const byId = Object.fromEntries((result.sites ?? []).map((run) => [run.siteId, run]));
  assert.equal(byId.wodushu.genreUrl, 'https://www.wodushu.com/quanben/fenlei/nvsheng/1/');
  assert.equal(byId.biquge365.genreUrl, 'https://www.biquge365.net/full/3/');
  assert.match(byId['4yt'].skipped ?? '', /暂不支持「言情」完本筛选/);
  assert.equal(byId.wodushu.added, 1);
  assert.equal(byId.biquge365.added, 1);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 2);
  assert.equal(samples.every((sample) => sample.tags.includes('完本') && sample.tags.includes('言情')), true);
});

const CUSTOM_SITE = {
  id: 'demo', name: '示例小说网', url: 'https://www.demo-novel.com/', genres: ['都市'],
  completedUrl: 'https://www.demo-novel.com/full/', bookPattern: '', chapterPattern: '',
};

test('自定义学习网站：按题材走用户入口页→书籍页→章节页抓取，样本带自定义站名', async () => {
  const surf = fakeSurf({
    'https://www.demo-novel.com/': {
      title: '示例小说网', text: '书库',
      links: [
        { text: '示例书', url: 'https://www.demo-novel.com/book/12345/' },
        { text: '无关', url: 'https://www.demo-novel.com/about' },
      ],
    },
    'https://www.demo-novel.com/book/12345/': {
      title: '示例书_第一章 初遇_示例小说网', text: '书籍页',
      links: [{ text: '开始阅读', url: 'https://www.demo-novel.com/chapter/12345/67890.html' }],
    },
    'https://www.demo-novel.com/chapter/12345/67890.html': { title: '示例书_第一章 初遇_示例小说网', text: SAMPLE },
  });
  const { corpus, store } = setup(surf, { webSites: [], webCustomSites: [CUSTOM_SITE] });
  const result = await corpus.learnFromWeb({ query: '都市', limit: 1 });
  assert.equal(result.mode, 'sites');
  assert.equal(result.added, 1);
  assert.equal(result.sites?.[0].siteId, 'custom:demo');
  assert.equal(result.sites?.[0].name, '示例小说网');
  const samples = await store.readCorpus();
  assert.equal(samples.length, 1);
  assert.equal(samples[0].sourceRef, 'https://www.demo-novel.com/chapter/12345/67890.html');
  assert.equal(samples[0].tags.includes('都市'), true);
});

test('自定义学习网站：只采集完本用「完本页」；没填完本页则跳过并写明原因', async () => {
  const completedSurf = fakeSurf({
    'https://www.demo-novel.com/full/': {
      title: '完本_示例小说网', text: '完本',
      links: [{ text: '示例书', url: 'https://www.demo-novel.com/book/12345/' }],
    },
    'https://www.demo-novel.com/book/12345/': {
      title: '示例书_第一章 初遇_示例小说网', text: '书籍页',
      links: [{ text: '开始阅读', url: 'https://www.demo-novel.com/chapter/12345/67891.html' }],
    },
    'https://www.demo-novel.com/chapter/12345/67891.html': { title: '示例书_第一章 初遇_示例小说网', text: SAMPLE },
  });
  const ok = setup(completedSurf, { webSites: [], webCustomSites: [CUSTOM_SITE] });
  const result = await ok.corpus.learnFromWeb({ query: '都市', limit: 1, onlyCompleted: true });
  assert.equal(result.added, 1);
  assert.equal(result.sites?.[0].genreUrl, 'https://www.demo-novel.com/full/');
  assert.equal((await ok.store.readCorpus())[0].tags.includes('完本'), true);

  const noCompleted = setup(fakeSurf({}), {
    webSites: [], webCustomSites: [{ ...CUSTOM_SITE, completedUrl: '' }],
  });
  const skipped = await noCompleted.corpus.learnFromWeb({ query: '都市', limit: 1, onlyCompleted: true });
  assert.equal(skipped.added, 0);
  assert.match(skipped.sites?.[0].skipped ?? '', /暂不支持「都市」完本筛选/);
});

test('整本连续学习：从章节目录取首章→沿下一章分批续读并保存进度，读完再换下一本', async () => {
  const surf = fakeSurf({
    'https://www.biquge365.net/full/1/': {
      title: '完本玄幻_笔趣阁', text: '完本分类',
      links: [
        { text: '玄幻书一', url: 'https://www.biquge365.net/book/81001/' },
        { text: '玄幻书二', url: 'https://www.biquge365.net/book/81002/' },
      ],
    },
    // 书籍页没有「开始阅读」，只有最新章节 → 靠 tocUrlTemplate 走 /newbook/{id}/ 找首章。
    'https://www.biquge365.net/book/81001/': {
      title: '玄幻书一_最新章节_笔趣阁', text: '书籍页',
      links: [{ text: '第30章 终章', url: 'https://www.biquge365.net/chapter/81001/1030.html' }],
    },
    'https://www.biquge365.net/newbook/81001/': {
      title: '玄幻书一_章节列表_笔趣阁', text: '目录页',
      links: [
        { text: '开始阅读', url: 'https://www.biquge365.net/chapter/81001/1001.html' },
        { text: '第2章 风云', url: 'https://www.biquge365.net/chapter/81001/1002.html' },
      ],
    },
    'https://www.biquge365.net/chapter/81001/1001.html': {
      title: '玄幻书一_第1章 初遇_笔趣阁', text: SAMPLE,
      links: [{ text: '下一章', url: 'https://www.biquge365.net/chapter/81001/1002.html' }],
    },
    'https://www.biquge365.net/chapter/81001/1002.html': {
      title: '玄幻书一_第2章 风云_笔趣阁', text: SAMPLE,
      links: [],
    },
    'https://www.biquge365.net/book/81002/': {
      title: '玄幻书二_第一章 启程_笔趣阁', text: '书籍页',
      links: [{ text: '开始阅读', url: 'https://www.biquge365.net/chapter/81002/2001.html' }],
    },
    'https://www.biquge365.net/chapter/81002/2001.html': {
      title: '玄幻书二_第一章 启程_笔趣阁', text: SAMPLE,
      links: [],
    },
  });
  const { corpus, store } = setup(surf, { webSites: ['biquge365'] });

  const first = await corpus.learnFromWeb({ query: '玄幻', limit: 1, onlyCompleted: true, wholeBook: true });
  assert.equal(first.mode, 'book');
  assert.equal(first.added, 1);
  assert.equal(first.book?.title, '玄幻书一');
  assert.equal(first.book?.readChapters, 1);
  assert.equal(first.book?.addedChapters, 1);
  assert.equal(first.book?.done, false);
  assert.equal((await store.readCorpus()).length, 1);
  assert.equal((await corpus.latestCrawl())?.status, 'reading');

  const second = await corpus.learnFromWeb({ query: '玄幻', limit: 1, onlyCompleted: true, wholeBook: true });
  assert.equal(second.added, 1);
  assert.equal(second.book?.title, '玄幻书一');
  assert.equal(second.book?.readChapters, 2);
  assert.equal(second.book?.done, true);
  assert.equal((await store.readCorpus()).length, 2);
  assert.equal((await corpus.latestCrawl())?.status, 'done');

  // 再点一次：同题材从下一本没学过的书开始，不重复同一 bookUrl。
  const third = await corpus.learnFromWeb({ query: '玄幻', limit: 1, onlyCompleted: true, wholeBook: true });
  assert.equal(third.added, 1);
  assert.equal(third.book?.title, '玄幻书二');
  assert.equal(third.book?.readChapters, 1);
  assert.equal(third.book?.done, true);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 3);
  assert.equal(samples.every((sample) => sample.tags.includes('完本') && sample.tags.includes('玄幻')), true);

  // 两本书都学完后，没有新书时明确报错。
  await assert.rejects(
    () => corpus.learnFromWeb({ query: '玄幻', limit: 1, onlyCompleted: true, wholeBook: true }),
    /没有找到可整本学习的新书/,
  );
});

test('整本连续学习：自动合并同一章分页（下一页）后再找下一章，样本包含两页正文', async () => {
  const surf = fakeSurf({
    'https://www.wodushu.com/quanben/fenlei/dushi/1/': {
      title: '完本都市_我的书城网', text: '完本分类',
      links: [{ text: 'www.wodushu.com', url: 'https://www.wodushu.com/book/9001/' }],
    },
    'https://www.wodushu.com/book/9001/': {
      title: '分页书_第一章 起风_我的书城网', text: '书籍页',
      links: [{ text: '开始阅读', url: 'https://www.wodushu.com/read/9001/5001.html' }],
    },
    'https://www.wodushu.com/read/9001/5001.html': {
      title: '分页书_第一章 起风_我的书城网', text: SAMPLE,
      links: [{ text: '下一页', url: 'https://www.wodushu.com/read/9001/5001_2.html' }],
    },
    'https://www.wodushu.com/read/9001/5001_2.html': {
      title: '分页书_第一章 起风_我的书城网', text: SAMPLE + '\n他合上残卷，沿着石阶一步步走向山门深处。',
      links: [{ text: '下一章', url: 'https://www.wodushu.com/read/9001/5002.html' }],
    },
    'https://www.wodushu.com/read/9001/5002.html': {
      title: '分页书_第二章 入山_我的书城网', text: SAMPLE, links: [],
    },
  });
  const { corpus, store } = setup(surf, { webSites: ['wodushu'] });
  const first = await corpus.learnFromWeb({ query: '都市', limit: 1, onlyCompleted: true, wholeBook: true });
  assert.equal(first.mode, 'book');
  assert.equal(first.added, 1);
  assert.equal(first.book?.readChapters, 1);
  assert.equal(first.book?.done, false);
  const samples = await store.readCorpus();
  assert.equal(samples.length, 1);
  const chars = samples[0].chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  assert.ok(chars > SAMPLE.length, `应合并分页正文，实际 ${chars} 字`);
  assert.equal(samples[0].chunks.map((chunk) => chunk.text).join('').includes('沿着石阶一步步走向山门深处'), true);

  const second = await corpus.learnFromWeb({ query: '都市', limit: 1, onlyCompleted: true, wholeBook: true });
  assert.equal(second.added, 1);
  assert.equal(second.book?.title, '分页书');
  assert.equal(second.book?.readChapters, 2);
  assert.equal(second.book?.done, true);
});