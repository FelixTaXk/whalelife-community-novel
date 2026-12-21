/*! 默认免费小说站点规则测试：题材识别、分类页书籍链接、书籍页章节链接与标题清洗。 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { findWebSite, normalizeWebSites, resolveGenre, extractBookLinks, extractChapterLinks, cleanNovelTitle, DEFAULT_WEB_SITE_IDS, WEB_SITES } from '../lib/web-sites.ts';

test('题材识别：常见题材词归类，具体书名+章节不误判为题材', () => {
  assert.equal(resolveGenre('都市'), 'dushi');
  assert.equal(resolveGenre('都市小说'), 'dushi');
  assert.equal(resolveGenre('玄幻'), 'xuanhuan');
  assert.equal(resolveGenre('都市言情'), 'yanqing');
  assert.equal(resolveGenre('女生'), 'yanqing');
  assert.equal(resolveGenre('修仙'), 'wuxia');
  assert.equal(resolveGenre('恐怖灵异'), 'xuanyi');
  assert.equal(resolveGenre('科幻末世'), 'kehuan');
  assert.equal(resolveGenre('历史军事'), 'lishi');
  assert.equal(resolveGenre('诡秘之主 第一章'), null);
  assert.equal(resolveGenre('我在都市当神'), null);
});

test('默认站点：至少三个内置免费小说站点，配置只保留已知站点', () => {
  assert.ok(WEB_SITES.length >= 3);
  assert.deepEqual(normalizeWebSites(undefined), [...DEFAULT_WEB_SITE_IDS]);
  assert.deepEqual(normalizeWebSites(['bogus', '4yt', 'wodushu', 'wodushu']), ['wodushu', '4yt']);
  assert.deepEqual(normalizeWebSites([]), []);
});

test('四月天：言情书库页提取书籍，书籍页只提取同书章节', () => {
  const site = findWebSite('4yt')!;
  assert.equal(site.genrePages.yanqing, 'https://www.4yt.net/all');
  assert.equal(site.genrePages.dushi, undefined);
  const books = extractBookLinks(site, [
    { url: 'https://www.4yt.net/all/book/32_0_0_0_0_0.html' },
    { url: 'https://www.4yt.net/book/650846.html' },
    { url: 'https://user.4yt.net/see/www/30061478.html' },
  ]);
  assert.deepEqual(books, ['https://www.4yt.net/book/650846.html']);
  const chapters = extractChapterLinks(site, 'https://www.4yt.net/book/650846.html', [
    { text: '关于更新问题', url: 'https://www.4yt.net/chapter/650846/15420862.html' },
    { text: '第一章 渣男的背叛', url: 'https://www.4yt.net/chapter/650846/11959934.html' },
    { text: '第二章 小白兔的逆袭', url: 'https://www.4yt.net/chapter/650846/11959944.html' },
    { text: '别的书', url: 'https://www.4yt.net/chapter/999999/1.html' },
  ]);
  assert.equal(chapters[0].hint, '第一章 渣男的背叛');
  assert.equal(chapters[0].url, 'https://www.4yt.net/chapter/650846/11959934.html');
});

test('分类页：只提取本站书籍详情页链接并去重', () => {
  const site = findWebSite('wodushu')!;
  const books = extractBookLinks(site, [
    { url: 'https://www.wodushu.com/fenlei/dushi/1/' },
    { url: 'https://www.wodushu.com/book/294399/' },
    { url: 'https://www.wodushu.com/book/294399/#top' },
    { url: 'https://www.wodushu.com/author/123/' },
    { url: 'https://other.example.com/book/123/' },
    { url: 'https://www.wodushu.com/book/296776/' },
  ], 5);
  assert.deepEqual(books, ['https://www.wodushu.com/book/294399/', 'https://www.wodushu.com/book/296776/']);
});

test('书籍页：只提取同一本书的具体章节链接，优先「开始阅读/第1章/序章」', () => {
  const site = findWebSite('wodushu')!;
  const bookUrl = 'https://www.wodushu.com/book/114630/';
  const chapters = extractChapterLinks(site, bookUrl, [
    { text: '第761章 真正的商战（完）', url: 'https://www.wodushu.com/read/114630/59235889.html' },
    { text: '开始阅读', url: 'https://www.wodushu.com/read/114630/37426492.html' },
    { text: '别的书', url: 'https://www.wodushu.com/read/999999/12345678.html' },
    { text: '目录', url: 'https://www.wodushu.com/book/114630/' },
  ]);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].hint, '开始阅读');
  assert.equal(chapters[0].url, 'https://www.wodushu.com/read/114630/37426492.html');
  assert.equal(chapters[1].hint, '第761章 真正的商战（完）');

  const biquge = findWebSite('biquge365')!;
  const ch2 = extractChapterLinks(biquge, 'https://www.biquge365.net/book/78201/', [
    { text: '第九百五十章 混沌七公子', url: 'https://www.biquge365.net/chapter/78201/24389215.html' },
    { text: '其他书', url: 'https://www.biquge365.net/chapter/99999/1.html' },
  ]);
  assert.equal(ch2.length, 1);
  assert.equal(ch2[0].url, 'https://www.biquge365.net/chapter/78201/24389215.html');
});

test('样本标题清洗：去掉站点名与「最新章节/免费阅读」噪声', () => {
  const wodushu = findWebSite('wodushu')!;
  assert.equal(cleanNovelTitle('第一章 绯红_诡秘之主_我的书城网', wodushu, '第一章'), '第一章 绯红 · 诡秘之主');
  const biquge = findWebSite('biquge365')!;
  assert.equal(cleanNovelTitle('临渊行_第九百五十章 混沌七公子_笔趣阁', biquge, '第九百五十章'), '临渊行 · 第九百五十章 混沌七公子');
  const site4yt = findWebSite('4yt')!;
  assert.equal(cleanNovelTitle('前任劈腿，她转身闪婚男神_怡芊芊_第一章 渣男的背叛_阅读-四月天小说网', site4yt, '第一章'), '前任劈腿，她转身闪婚男神 · 第一章 渣男的背叛');
  assert.equal(cleanNovelTitle('_笔趣阁_', biquge, '开始阅读'), '开始阅读');
});