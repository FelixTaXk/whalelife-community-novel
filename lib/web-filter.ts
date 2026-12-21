/*! 小说写作 plugin · 链接与联网检索的「具体小说章节」过滤与正文判定（纯函数）。 */

/** 百科、社区、问答、书评等非小说正文站点。 */
const NON_NOVEL_HOST_RE = /(?:^|\.)(?:baike\.baidu\.com|wikipedia\.org|zhihu\.com|douban\.com|tieba\.baidu\.com|jianshu\.com|weibo\.com|bilibili\.com|csdn\.net)$|(?:wiki|fandom|huijiwiki)\./i;

/** 目录/排行榜/书库/分类/搜索/作者等列表型路径片段。 */
const LIST_SEGMENT_RE = /(?:^|\/)(?:categories?|category|booklist|book-list|book-list|bookshelf|library|shuku|quanben|rank|ranking|ranklist|paihang|paihangbang|top|toplist|top100|class|classes|fenlei|sort|search|tag|tags|author|authors|writer|zuojia|zhuanti|topic|forum|bbs|list)(?:\/|$|\.)/i;

/** 列表型查询参数（纵横 categories?cateFineId=...&bookType=0、起点/其他站点的分类与分页参数）。 */
const LIST_QUERY_RE = /(?:^|&)(?:cate(?:field|fineid|id|type)?|cat|booktype|class|classes|sort|rank|ranktype|area|status|size|page|p)=\d/i;

/** 标题明显是榜单、分类、百科、书评的页面。 */
const LIST_TITLE_RE = /(?:排行榜|完本小说|小说大全|好看的|小说推荐|分类|书库|列表|专题|百度百科|维基百科|灰机wiki|_wiki|知乎|贴吧|论坛|书评|豆瓣|问答)/i;

/** 像一个具体章节/正文页的 URL 特征。 */
const CHAPTER_URL_RE = /(?:\/(?:chapter|chapters|read|reader|txt|content|novel|book|books|xiaoshuo|shu|b|du|c)\/[^/]*(?:\d+|\.html?|\.php|\.aspx?)(?:\/|$))|(?:\/\d{2,}\/\d{2,}(?:\/|\.html?|\.php|\.aspx?|$))|(?:\/\d{2,}_\d{2,}(?:\/|\.html?|\.php|\.aspx?|$))|(?:[?&](?:chapterid|chapter_id|chapter|id)=\d+)/i;

const CHAPTER_TITLE_RE = /第[0-9零一二三四五六七八九十百千万两]+[章节回卷]|正文|章节/;

function safeUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

/** 判断 URL 是否明显是目录、排行榜、分类、搜索、百科或社区页面。 */
export function isListingLikeUrl(raw: string): { skip: boolean; reason: string } {
  const url = safeUrl(raw);
  if (!url) return { skip: true, reason: '链接格式不正确' };
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  const search = url.search.toLowerCase();
  if (NON_NOVEL_HOST_RE.test(host) || /\/wiki\//.test(path)) {
    return { skip: true, reason: '百科/社区/问答类页面，不是具体小说正文' };
  }
  if (LIST_SEGMENT_RE.test(path)) {
    return { skip: true, reason: '链接是目录/排行榜/分类/书库等列表页，不是具体章节正文' };
  }
  if (LIST_QUERY_RE.test(search)) {
    return { skip: true, reason: '链接带分类/排行/列表参数，是列表页而非具体章节' };
  }
  return { skip: false, reason: '' };
}

/** 判断 URL 是否像具体的章节/正文页。 */
export function isChapterLikeUrl(raw: string): boolean {
  const url = safeUrl(raw);
  if (!url) return false;
  if (isListingLikeUrl(raw).skip) return false;
  return CHAPTER_URL_RE.test(url.pathname + url.search);
}

export type CandidateCheck = { ok: boolean; reason: string; chapterLike: boolean };

/** 联网检索候选预过滤：剔除百科/榜单/目录/书评，只保留像具体小说章节的结果。 */
export function checkSearchCandidate(item: { title?: string; url: string }): CandidateCheck {
  const urlCheck = isListingLikeUrl(item.url);
  if (urlCheck.skip) return { ok: false, reason: urlCheck.reason, chapterLike: false };
  const title = (item.title ?? '').trim();
  if (LIST_TITLE_RE.test(title)) return { ok: false, reason: '标题更像排行榜/目录/百科/书评页，不是具体小说章节', chapterLike: false };
  const chapterLike = isChapterLikeUrl(item.url) || CHAPTER_TITLE_RE.test(title);
  if (!chapterLike) return { ok: false, reason: '未识别为具体小说章节页（疑似介绍、资讯或书评页）', chapterLike: false };
  return { ok: true, reason: '', chapterLike: true };
}

/** 把用户的检索词改写成「找具体第一章正文」的搜索词。已含章节/正文词时原样保留。 */
export function refineSearchQuery(raw: string): string {
  const query = raw.trim().replace(/\s+/g, ' ');
  if (!query) return query;
  if (/第[0-9零一二三四五六七八九十百千万两]+[章节回卷]|章节|正文|在线阅读|全文阅读/.test(query)) return query;
  if (query.includes('小说')) return `${query} 第1章 正文`;
  return `${query} 第1章 正文 小说`;
}

export type ProseCheck = { ok: boolean; reason: string; cjk: number; proseRatio: number };

function cjkCount(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
}

const NAV_LINE_RE = /^(?:上一章|下一章|上一页|下一页|目录|返回目录|返回书页|加入书架|加入书签|投推荐票|投月票|推荐票|月票|打赏|最新章节|章节目录|首页|书架|登录|注册|手机阅读|字体|背景|设置)/;
const PROSE_PUNCT_RE = /[，。！？…；：、“”「」『』《》,.!?;:]/g;

/**
 * 判断抓取到的网页文本是否像具体小说章节正文：
 * 拒绝列表/百科标题、来源 URL 为列表页、中文过短、短句/导航占比过高的页面。
 */
export function checkNovelProse(input: { text: string; title?: string; url?: string }): ProseCheck {
  const text = (input.text ?? '').trim();
  const title = (input.title ?? '').trim();
  const url = input.url ?? '';
  const cjk = cjkCount(text);
  if (url) {
    const urlCheck = isListingLikeUrl(url);
    if (urlCheck.skip) return { ok: false, reason: urlCheck.reason, cjk, proseRatio: 0 };
  }
  if (title && LIST_TITLE_RE.test(title)) {
    return { ok: false, reason: '页面标题更像排行榜/目录/百科/书评页，不是具体小说章节', cjk, proseRatio: 0 };
  }
  if (cjk < 300) {
    return { ok: false, reason: `中文正文过少（${cjk} 字），疑似目录、简介或短页面`, cjk, proseRatio: 0 };
  }
  const lines = text.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
  let proseChars = 0;
  for (const line of lines) {
    if (NAV_LINE_RE.test(line)) continue;
    const lineCjk = cjkCount(line);
    if (lineCjk < 15) continue;
    const punct = (line.match(PROSE_PUNCT_RE) ?? []).length;
    if (punct < 2) continue;
    proseChars += lineCjk;
  }
  const proseRatio = Math.min(1, proseChars / Math.max(1, cjk));
  if (proseRatio < 0.45) {
    return { ok: false, reason: `正文成段比例偏低（${Math.round(proseRatio * 100)}%），疑似目录、书单或导航页面`, cjk, proseRatio };
  }
  return { ok: true, reason: '', cjk, proseRatio };
}