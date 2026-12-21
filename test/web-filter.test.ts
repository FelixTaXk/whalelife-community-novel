/*! 联网学习过滤规则测试：列表/百科/书评过滤、搜索词改写与正文判定。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { checkNovelProse, checkSearchCandidate, isChapterLikeUrl, isListingLikeUrl, refineSearchQuery } from '../lib/web-filter.ts';

const PROSE = `暮色压下来的时候，青石阶上还挂着未干的水珠。林砚背着旧竹篓，站在宗门外门那块斑驳的石碑前，指尖在袖子里微微发紧，掌心的汗水把衣料浸出一小片凉意。
山风从身后的松林里穿过，带着潮湿的草木气息，也把远处演武场的钟声送了过来。他抬头望了一眼那块高悬的匾额，上面的金漆已经剥落大半，却仍能看出「青云」两个字。
「外门弟子，只收灵根未损之人。」执事长老抬起眼皮，语气平淡得像在说一件与己无关的事。周围的少年低着头不敢出声，只有林砚往前迈了半步。
他从怀里取出那半卷焦黑的残破功法，纸页边缘卷曲发脆，隐约有古老符文在暮色里流转。人群里响起一阵压低的议论声，谁也认不出这是什么品阶的功法。
执事长老的目光终于停在那残卷上，停了很久，久到林砚以为自己会被当场赶下山门。
他深吸了一口气，把残卷重新展开在掌心。泛黄的纸页上，那些细小的符文像是感应到了什么，一点一点亮起微弱的金光，映得他半边侧脸都清晰起来。`;

test('列表页识别：纵横分类页、起点分类页、百科、搜索页均被判定为列表/非正文', () => {
  assert.equal(isListingLikeUrl('https://www.zongheng.com/categories?cateFineId=8103&bookType=0').skip, true);
  assert.equal(isListingLikeUrl('https://www.qidian.com/xuanhuan/').skip, false); // 由标题规则拦截
  assert.equal(isListingLikeUrl('https://baike.baidu.com/item/%E9%83%BD%E5%B8%82/1145319').skip, true);
  assert.equal(isListingLikeUrl('https://book.qq.com/search?keyword=%E9%83%BD%E5%B8%82').skip, true);
  assert.equal(isListingLikeUrl('https://www.zongheng.com/book/12345/67890.html').skip, false);
});

test('具体章节 URL 识别：两段数字或 chapter/read 等路径视为章节页，博客文章不算', () => {
  assert.equal(isChapterLikeUrl('https://www.zongheng.com/book/12345/67890.html'), true);
  assert.equal(isChapterLikeUrl('https://www.example.com/novel/12345/67890.html'), true);
  assert.equal(isChapterLikeUrl('https://www.example.com/read/12345'), true);
  assert.equal(isChapterLikeUrl('https://www.example.com/12345/67890/'), true);
  assert.equal(isChapterLikeUrl('https://example.com/blog/how-to-write-novel'), false);
  assert.equal(isChapterLikeUrl('https://www.zongheng.com/categories?cateFineId=8103&bookType=0'), false);
});

test('候选过滤：截图里的纵横榜单页与标题被拒绝，具体章节页通过', () => {
  const listing = checkSearchCandidate({
    title: '都市小说,都市小说排行榜完本,好看的都市小说 - 纵横中文网',
    url: 'https://www.zongheng.com/categories?cateFineId=8103&bookType=0',
  });
  assert.equal(listing.ok, false);
  assert.match(listing.reason, /列表页/);

  const qidian = checkSearchCandidate({
    title: '玄幻小说大全_起点好看的玄幻小说推荐-起点中文网',
    url: 'https://www.qidian.com/xuanhuan/',
  });
  assert.equal(qidian.ok, false);
  assert.match(qidian.reason, /排行榜|目录|标题/);

  const chapter = checkSearchCandidate({
    title: '第一章 残卷_诡秘之主_笔趣阁',
    url: 'https://www.example.com/book/12345/67890.html',
  });
  assert.equal(chapter.ok, true);
  assert.equal(chapter.chapterLike, true);

  const review = checkSearchCandidate({ title: '《诡秘之主》书评：克苏鲁与蒸汽朋克', url: 'https://example.com/blog/review' });
  assert.equal(review.ok, false);
});

test('搜索词改写：没有章节词时补「第1章 正文」，已有章节词则保持原样', () => {
  assert.equal(refineSearchQuery('诡秘之主'), '诡秘之主 第1章 正文 小说');
  assert.equal(refineSearchQuery('都市小说'), '都市小说 第1章 正文');
  assert.equal(refineSearchQuery('诡秘之主 第一章'), '诡秘之主 第一章');
  assert.equal(refineSearchQuery('某某小说 第3章 在线阅读'), '某某小说 第3章 在线阅读');
});

test('正文判定：成段小说正文通过；榜单标题、列表 URL、过短内容、导航列表被拒绝', () => {
  const good = checkNovelProse({ text: PROSE, title: '第一章 残卷_青云录', url: 'https://novel.example.com/book/123/456.html' });
  assert.equal(good.ok, true);
  assert.ok(good.cjk >= 300);

  const byTitle = checkNovelProse({ text: PROSE, title: '都市小说,都市小说排行榜完本,好看的都市小说 - 纵横中文网', url: 'https://novel.example.com/book/123/456.html' });
  assert.equal(byTitle.ok, false);

  const byUrl = checkNovelProse({ text: PROSE, title: '第一章', url: 'https://www.zongheng.com/categories?cateFineId=8103&bookType=0' });
  assert.equal(byUrl.ok, false);

  const tooShort = checkNovelProse({ text: '第一章 残卷\n这是一个很短的简介页。', title: '第一章 残卷', url: 'https://novel.example.com/book/123/456.html' });
  assert.equal(tooShort.ok, false);
  assert.match(tooShort.reason, /中文正文过少/);

  const navList = checkNovelProse({
    text: Array.from({ length: 60 }, (_, index) => `第${index + 1}章 江湖夜雨`).join('\n'),
    title: '第一卷 目录',
    url: 'https://novel.example.com/book/123/456.html',
  });
  assert.equal(navList.ok, false);
});