/*! 小说写作 plugin · 主动学习：清洗切块、风格画像抽取、标签与检索打分。 */

import type { CorpusChunk, CorpusSample, Preference, StyleProfile, Work } from './types.ts';
import { countWords, genreLabel } from './types.ts';

const MAX_CHUNK_LEN = 600;
const MIN_CHUNK_LEN = 20;
const STOP_WORDS = new Set([
  '的', '了', '和', '是', '在', '我', '他', '她', '它', '我们', '你们', '他们', '就', '都', '也', '又',
  '不', '人', '上', '下', '中', '大', '小', '一', '个', '这', '那', '有', '没', '看', '说', '去', '来',
  '把', '被', '让', '向', '从', '对', '为', '着', '过', '吗', '呢', '吧', '啊', '呀', '哦', '嗯',
]);

/** 清洗：压缩空白、去掉目录/版权类噪声行、去除完全重复的相邻行。 */
export function cleanText(raw: string): string {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^(第[一二三四五六七八九十百千0-9]+[章节回卷].{0,20}$|版权所有|版权所有翻版必究|本章未完|点击下一章|书名|作者：?\s*$)/.test(line));
  const dedup: string[] = [];
  for (const line of lines) {
    if (dedup[dedup.length - 1] === line) continue;
    dedup.push(line);
  }
  return dedup.join('\n');
}

/** 按句子切分，保留句末标点。 */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？!?…])/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

/** 段落优先切块；超长段落按句子二次切分，保证单块可注入上下文。 */
export function splitChunks(text: string): CorpusChunk[] {
  const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter((p) => p.length >= MIN_CHUNK_LEN);
  const chunks: CorpusChunk[] = [];
  let index = 0;
  for (const paragraph of paragraphs) {
    if (countWords(paragraph) <= MAX_CHUNK_LEN) {
      chunks.push({ index: index++, text: paragraph });
      continue;
    }
    const sentences = splitSentences(paragraph);
    let buffer = '';
    for (const sentence of sentences) {
      if (countWords(buffer + sentence) > MAX_CHUNK_LEN && buffer) {
        chunks.push({ index: index++, text: buffer.trim() });
        buffer = sentence;
      } else {
        buffer += sentence;
      }
    }
    if (buffer.trim().length >= MIN_CHUNK_LEN) chunks.push({ index: index++, text: buffer.trim() });
  }
  return chunks;
}

function topWords(text: string, limit: number): string[] {
  const freq = new Map<string, number>();
  const words = text.match(/[\u4e00-\u9fff]{2,4}|[A-Za-z0-9']+/g) ?? [];
  for (const word of words) {
    if (STOP_WORDS.has(word) || /^[A-Za-z0-9']+$/.test(word) && word.length <= 2) continue;
    freq.set(word, (freq.get(word) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word]) => word);
}

/** 从切块抽取可量化的风格画像；只存统计特征，不存原文情节。 */
export function buildProfile(chunks: CorpusChunk[]): StyleProfile {
  if (!chunks.length) {
    return { avgSentenceLen: 0, dialogueRatio: 0, descriptionDensity: 0, pace: 'normal', topWords: [], tone: '' };
  }
  const sentences: string[] = [];
  let dialogue = 0;
  let descriptive = 0;
  let descriptiveLen = 0;
  let totalLen = 0;
  for (const chunk of chunks) {
    for (const sentence of splitSentences(chunk.text)) {
      sentences.push(sentence);
      const len = countWords(sentence);
      totalLen += len;
      const hasDialogue = /[「」""'']/.test(sentence);
      if (hasDialogue) dialogue += 1;
      else {
        descriptive += 1;
        descriptiveLen += len;
      }
    }
  }
  const avgSentenceLen = sentences.length ? Math.round(totalLen / sentences.length) : 0;
  const dialogueRatio = sentences.length ? Math.round((dialogue / sentences.length) * 100) : 0;
  const descriptionDensity = descriptive ? Math.round(descriptiveLen / descriptive) : 0;
  const pace: StyleProfile['pace'] = avgSentenceLen >= 28 ? 'slow' : avgSentenceLen <= 12 ? 'fast' : 'normal';
  const fullText = chunks.map((chunk) => chunk.text).join(' ');
  return {
    avgSentenceLen,
    dialogueRatio,
    descriptionDensity,
    pace,
    topWords: topWords(fullText, 10),
    tone: '',
  };
}

/** 规则标签：题材/场景/人物类型关键词命中。P0 用内置词典匹配。 */
const TAG_LEXICON: ReadonlyArray<{ tag: string; words: string[] }> = [
  { tag: '玄幻', words: ['修仙', '灵根', '丹药', '宗门', '妖族', '秘境', '功法', '境界'] },
  { tag: '都市', words: ['公司', '职场', '城市', '地铁', '酒吧', '创业', '白领'] },
  { tag: '言情', words: ['喜欢', '心跳', '告白', '恋爱', '牵手', '心动', '约会'] },
  { tag: '悬疑', words: ['凶手', '案件', '线索', '谜', '侦探', '尸体', '真相'] },
  { tag: '科幻', words: ['飞船', '星际', 'AI', '机器人', '未来', '星舰', '基因'] },
  { tag: '历史', words: ['皇帝', '将军', '王朝', '朝堂', '古人', '战马', '城池'] },
  { tag: '武侠', words: ['侠客', '江湖', '武功', '门派', '剑法', '恩怨', '武林'] },
];

export function extractTags(text: string): string[] {
  const tags: string[] = [];
  for (const entry of TAG_LEXICON) {
    if (entry.words.some((word) => text.includes(word))) tags.push(entry.tag);
  }
  return tags.slice(0, 6);
}

/** 入库编排：清洗 → 切块 → 画像 → 标签。返回待持久化样本（不含原始整文）。 */
export function ingestSample(input: {
  id: string;
  source: CorpusSample['source'];
  sourceRef: string;
  title: string;
  rawText: string;
  onlyStyle: boolean;
  preference: Preference;
  createdAt: string;
}): CorpusSample {
  const cleaned = cleanText(input.rawText);
  const chunks = splitChunks(cleaned);
  const styleProfile = buildProfile(chunks);
  const tags = extractTags(cleaned);
  return {
    id: input.id,
    source: input.source,
    sourceRef: input.sourceRef,
    title: input.title,
    chunks,
    styleProfile,
    tags,
    enabled: true,
    onlyStyle: input.onlyStyle,
    preference: input.preference,
    createdAt: input.createdAt,
  };
}

/** 由作品构造检索关键词：题材、基调、角色名、设定名。 */
export function buildWorkQuery(work: Work): string {
  return [genreLabel(work.genre), work.style.mood, ...work.characters.map((char) => char.name), ...work.worldbuilding.map((entry) => entry.name)]
    .filter(Boolean)
    .join(' ');
}

/** 检索打分：标签命中 + 关键词重叠；偏好加权，不喜欢的降权。 */
export function scoreSample(sample: CorpusSample, query: string): number {
  if (!sample.enabled) return -1;
  const queryWords = new Set(query.split(/[\s,，、/]+/).filter(Boolean));
  let score = 0;
  for (const tag of sample.tags) {
    if (query.includes(tag)) score += 3;
  }
  for (const word of sample.styleProfile.topWords) {
    if (queryWords.has(word) || query.includes(word)) score += 1;
  }
  if (sample.preference === 'like') score += 2;
  if (sample.preference === 'dislike') score -= 5;
  return score;
}

/** 按打分检索 Top N 相关样本；dislike 样本分数过低时自然落选。 */
export function retrieve(samples: CorpusSample[], query: string, limit: number): CorpusSample[] {
  return samples
    .filter((sample) => sample.enabled)
    .map((sample) => ({ sample, score: scoreSample(sample, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit))
    .map((entry) => entry.sample);
}
