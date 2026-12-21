/*! 小说写作 plugin · 数据模型、全局配置与规范化校验。 */

// ---------- 枚举与词典 ----------

import { DEFAULT_WEB_SITE_IDS, normalizeWebSites, normalizeCustomWebSites, type CustomWebSite } from './web-sites.ts';

export type GenreId =
  | 'xuanhuan' | 'dushi' | 'yanqing' | 'xuanyi'
  | 'kehuan' | 'lishi' | 'wuxia' | 'other';

export const GENRES: ReadonlyArray<{ id: GenreId; label: string }> = [
  { id: 'xuanhuan', label: '玄幻' },
  { id: 'dushi', label: '都市' },
  { id: 'yanqing', label: '言情' },
  { id: 'xuanyi', label: '悬疑' },
  { id: 'kehuan', label: '科幻' },
  { id: 'lishi', label: '历史' },
  { id: 'wuxia', label: '武侠' },
  { id: 'other', label: '其他' },
];

export function genreLabel(id: string): string {
  return GENRES.find((item) => item.id === id)?.label ?? '其他';
}

export type WorkStatus = 'ongoing' | 'completed' | 'paused';
export type CatchUpPolicy = 'catchup' | 'today' | 'skip';

export type PersonVoice = 'first' | 'third';
export type Pace = 'slow' | 'normal' | 'fast';

export type StylePresetId =
  | 'baihua' | 'gufeng' | 'youmo' | 'lengjun'
  | 'rexue' | 'xini' | 'xuanyi' | 'zhiyu' | 'custom';

export type StyleValues = {
  person: PersonVoice;
  perspective: string;
  languageStyle: string;
  pace: Pace;
  /** 对话占比 0–100。 */
  dialogueRatio: number;
  /** 描写密度 0–100。 */
  descriptionDensity: number;
  mood: string;
};

export type StyleConfig = StyleValues & {
  /** 文风预设；custom 表示用户自定义。 */
  preset: StylePresetId;
  /** 用户自定义文风描述或对预设的补充要求。 */
  custom: string;
};

export type StylePreset = {
  id: StylePresetId;
  label: string;
  hint: string;
  /** 预设对应的具体参数；custom 为 null，由用户自己填写。 */
  values: StyleValues | null;
};

export const STYLE_PRESETS: readonly StylePreset[] = [
  {
    id: 'baihua', label: '白话流畅', hint: '语句直白通顺，节奏平稳，适合长篇连载',
    values: { person: 'third', perspective: '限制视角', languageStyle: '白话', pace: 'normal', dialogueRatio: 40, descriptionDensity: 50, mood: '平稳叙事' },
  },
  {
    id: 'gufeng', label: '古风雅致', hint: '偏文言的书面语，重意境与留白',
    values: { person: 'third', perspective: '限制视角', languageStyle: '古风', pace: 'normal', dialogueRatio: 35, descriptionDensity: 60, mood: '含蓄典雅' },
  },
  {
    id: 'youmo', label: '轻松幽默', hint: '对话俏皮，吐槽与反差，读起来轻快',
    values: { person: 'third', perspective: '限制视角', languageStyle: '幽默', pace: 'fast', dialogueRatio: 50, descriptionDensity: 40, mood: '诙谐轻快' },
  },
  {
    id: 'lengjun', label: '冷峻克制', hint: '短句为主，少形容词，情绪内敛',
    values: { person: 'third', perspective: '限制视角', languageStyle: '冷峻', pace: 'normal', dialogueRatio: 30, descriptionDensity: 45, mood: '冷硬肃杀' },
  },
  {
    id: 'rexue', label: '热血燃向', hint: '动作与冲突密集，情绪外放',
    values: { person: 'third', perspective: '限制视角', languageStyle: '热血', pace: 'fast', dialogueRatio: 50, descriptionDensity: 55, mood: '昂扬激燃' },
  },
  {
    id: 'xini', label: '细腻文艺', hint: '感官与心理描写丰富，慢节奏铺陈',
    values: { person: 'first', perspective: '限制视角', languageStyle: '文艺', pace: 'slow', dialogueRatio: 30, descriptionDensity: 75, mood: '细腻抒情' },
  },
  {
    id: 'xuanyi', label: '悬疑紧凑', hint: '信息密度高，章末强钩子',
    values: { person: 'third', perspective: '限制视角', languageStyle: '冷峻', pace: 'fast', dialogueRatio: 35, descriptionDensity: 55, mood: '悬疑紧张' },
  },
  {
    id: 'zhiyu', label: '温馨治愈', hint: '日常细节与轻柔对话，读感温暖',
    values: { person: 'third', perspective: '限制视角', languageStyle: '温柔', pace: 'slow', dialogueRatio: 55, descriptionDensity: 55, mood: '温暖治愈' },
  },
  { id: 'custom', label: '自定义', hint: '自己填写文风描述，并自由调整各项参数', values: null },
];

export function stylePresetLabel(id: string): string {
  return STYLE_PRESETS.find((item) => item.id === id)?.label ?? '自定义';
}

export const DEFAULT_STYLE: StyleConfig = {
  preset: 'baihua',
  custom: '',
  person: 'third',
  perspective: '限制视角',
  languageStyle: '白话',
  pace: 'normal',
  dialogueRatio: 40,
  descriptionDensity: 50,
  mood: '平稳叙事',
};

/** 组装给模型看的文风描述，包含预设名称与自定义要求。 */
export function describeStyle(style: StyleConfig): string {
  const custom = style.custom ? `；自定义文风要求：${style.custom}` : '';
  return `文风预设「${stylePresetLabel(style.preset)}」${custom}；人称：${style.person === 'first' ? '第一人称' : '第三人称'}；视角：${style.perspective}；语言风格：${style.languageStyle}；节奏：${style.pace}；对话占比：${style.dialogueRatio}%；描写密度：${style.descriptionDensity}%；基调：${style.mood}`;
}

export type WorldCategory = '背景' | '势力' | '地理' | '体系' | '规则' | '宝物' | '其他';
export const WORLD_CATEGORIES: readonly WorldCategory[] = ['背景', '势力', '地理', '体系', '规则', '宝物', '其他'];

export type CharacterRole = 'prototype' | 'supporting' | 'villain';
export const CHARACTER_ROLE_LABEL: Record<CharacterRole, string> = {
  prototype: '主角',
  supporting: '配角',
  villain: '反派',
};

export type ChapterStatus = 'draft' | 'polish' | 'finalized' | 'archived';
export const CHAPTER_STATUS_ORDER: readonly ChapterStatus[] = ['draft', 'polish', 'finalized', 'archived'];

// ---------- 实体 ----------

export type WorldEntry = {
  id: string;
  category: WorldCategory;
  name: string;
  detail: string;
  tags: string[];
};

export type Character = {
  id: string;
  name: string;
  role: CharacterRole;
  age: string;
  appearance: string;
  personality: string;
  speech: string;
  relations: string;
  arc: string;
  tags: string[];
};

export type ChapterVersion = {
  body: string;
  summary: string;
  hook: string;
  createdAt: string;
};

export type Chapter = {
  id: string;
  index: number;
  title: string;
  outline: string;
  body: string;
  summary: string;
  hook: string;
  status: ChapterStatus;
  wordCount: number;
  targetWordCount: number;
  versions: ChapterVersion[];
  source: 'auto' | 'manual' | 'edited';
  createdAt: string;
  updatedAt: string;
};

export type Volume = {
  id: string;
  title: string;
  outline: string;
  beats: string[];
  chapterIds: string[];
};

export type WorkPlan = {
  dailyChapters: number;
  chapterTargetWords: number;
  chapterWordTolerance: number;
  updateTime: string;
  catchUpPolicy: CatchUpPolicy;
  autoOutline: boolean;
};

export type Work = {
  version: 1;
  id: string;
  title: string;
  genre: GenreId;
  status: WorkStatus;
  synopsis: string;
  style: StyleConfig;
  plan: WorkPlan;
  worldbuilding: WorldEntry[];
  characters: Character[];
  volumes: Volume[];
  chapters: Chapter[];
  lastGeneratedAt: string;
  createdAt: string;
  updatedAt: string;
};

// ---------- 主动学习语料 ----------

export type CorpusSource = 'upload' | 'link' | 'web';
export type Preference = 'like' | 'dislike' | 'none';

export type StyleProfile = {
  avgSentenceLen: number;
  dialogueRatio: number;
  descriptionDensity: number;
  pace: string;
  topWords: string[];
  tone: string;
};

export type CorpusChunk = { index: number; text: string };

export type CorpusSample = {
  id: string;
  source: CorpusSource;
  sourceRef: string;
  title: string;
  chunks: CorpusChunk[];
  styleProfile: StyleProfile;
  tags: string[];
  enabled: boolean;
  onlyStyle: boolean;
  preference: Preference;
  createdAt: string;
};

/** 主动学习日志：上传、链接抓取、联网检索的每次入库尝试都可追溯。 */
export type LearningLogEntry = {
  id: string;
  at: string;
  trigger: CorpusSource;
  ok: boolean;
  title: string;
  sourceRef: string;
  chars: number;
  chunks: number;
  tags: string[];
  error: string;
};

// ---------- 全局配置 ----------

export type GlobalConfig = {
  version: 1;
  enabled: boolean;
  model: string;
  defaultGenre: GenreId;
  defaultStyle: StyleConfig;
  plan: WorkPlan;
  corpusEnabled: boolean;
  corpusOnlyStyle: boolean;
  /** 联网按题材采集时启用的默认免费小说站点 id 列表。 */
  webSites: string[];
  /** 用户手动添加的联网学习网站（入口页 + 可选完本页与链接正则）。 */
  webCustomSites: CustomWebSite[];
};

/** 整本连续学习的进度任务（按题材 + 是否完本记录当前阅读到哪一章）。 */
export type BookCrawlTask = {
  id: string;
  siteId: string;
  siteName: string;
  bookUrl: string;
  bookTitle: string;
  genre: GenreId;
  genreLabel: string;
  onlyCompleted: boolean;
  nextChapterUrl: string;
  lastChapterTitle: string;
  readChapters: number;
  addedChapters: number;
  status: 'reading' | 'done';
  lastError: string;
  createdAt: string;
  updatedAt: string;
};

// ---------- 基础规范化工具 ----------

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function integer(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function time(value: unknown, fallback: string): string {
  if (typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())) return value.trim();
  return fallback;
}

function tagList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    const tag = text(entry, 12);
    if (tag && !seen.has(tag)) seen.add(tag);
    if (seen.size >= max) break;
  }
  return [...seen];
}

export function normalizeStyle(value: unknown, fallback: StyleConfig = DEFAULT_STYLE): StyleConfig {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const hasPreset = STYLE_PRESETS.some((item) => item.id === raw.preset);
  const preset: StylePresetId = hasPreset ? (raw.preset as StylePresetId) : fallback.preset;
  const presetValues = hasPreset ? STYLE_PRESETS.find((item) => item.id === preset)?.values : null;
  // 显式传入命名预设时以其参数为底，再叠加显式字段；未传预设或选自定义时以 fallback 为底。
  const base: StyleValues = presetValues ?? {
    person: fallback.person,
    perspective: fallback.perspective,
    languageStyle: fallback.languageStyle,
    pace: fallback.pace,
    dialogueRatio: fallback.dialogueRatio,
    descriptionDensity: fallback.descriptionDensity,
    mood: fallback.mood,
  };
  const person: PersonVoice = raw.person === 'first' ? 'first' : raw.person === 'third' ? 'third' : base.person;
  const pace: Pace = raw.pace === 'slow' || raw.pace === 'fast' || raw.pace === 'normal' ? raw.pace : base.pace;
  return {
    preset,
    custom: text(raw.custom, 120),
    person,
    perspective: text(raw.perspective, 20) || base.perspective,
    languageStyle: text(raw.languageStyle, 20) || base.languageStyle,
    pace,
    dialogueRatio: integer(raw.dialogueRatio, base.dialogueRatio, 0, 100),
    descriptionDensity: integer(raw.descriptionDensity, base.descriptionDensity, 0, 100),
    mood: text(raw.mood, 24) || base.mood,
  };
}

export function normalizePlan(value: unknown, fallback: WorkPlan = defaultPlan()): WorkPlan {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const catchUpPolicy: CatchUpPolicy =
    raw.catchUpPolicy === 'today' || raw.catchUpPolicy === 'skip' ? raw.catchUpPolicy : 'catchup';
  return {
    dailyChapters: integer(raw.dailyChapters, fallback.dailyChapters, 1, 10),
    chapterTargetWords: integer(raw.chapterTargetWords, fallback.chapterTargetWords, 300, 20000),
    chapterWordTolerance: integer(raw.chapterWordTolerance, fallback.chapterWordTolerance, 5, 50),
    updateTime: time(raw.updateTime, fallback.updateTime),
    catchUpPolicy,
    autoOutline: bool(raw.autoOutline, fallback.autoOutline),
  };
}

export function defaultPlan(): WorkPlan {
  return {
    dailyChapters: 1,
    chapterTargetWords: 2000,
    chapterWordTolerance: 15,
    updateTime: '20:00',
    catchUpPolicy: 'catchup',
    autoOutline: true,
  };
}

export function defaultConfig(): GlobalConfig {
  return {
    version: 1,
    enabled: true,
    model: '',
    defaultGenre: 'other',
    defaultStyle: { ...DEFAULT_STYLE },
    plan: defaultPlan(),
    corpusEnabled: true,
    corpusOnlyStyle: true,
    webSites: [...DEFAULT_WEB_SITE_IDS],
    webCustomSites: [],
  };
}

export function normalizeConfig(value: unknown, fallback: GlobalConfig = defaultConfig()): GlobalConfig {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const genre: GenreId = GENRES.some((item) => item.id === raw.defaultGenre) ? (raw.defaultGenre as GenreId) : fallback.defaultGenre;
  return {
    version: 1,
    enabled: bool(raw.enabled, fallback.enabled),
    model: text(raw.model, 80),
    defaultGenre: genre,
    defaultStyle: normalizeStyle(raw.defaultStyle, fallback.defaultStyle),
    plan: normalizePlan(raw.plan, fallback.plan),
    corpusEnabled: bool(raw.corpusEnabled, fallback.corpusEnabled),
    corpusOnlyStyle: bool(raw.corpusOnlyStyle, fallback.corpusOnlyStyle),
    webSites: normalizeWebSites(raw.webSites, fallback.webSites),
    webCustomSites: normalizeCustomWebSites(raw.webCustomSites, fallback.webCustomSites),
  };
}

// ---------- 作品规范化 ----------

function normalizeWorldEntry(value: unknown): WorldEntry | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const name = text(raw.name, 24);
  if (!name) return null;
  const category = WORLD_CATEGORIES.includes(raw.category as WorldCategory) ? (raw.category as WorldCategory) : '其他';
  return {
    id: text(raw.id, 40) || `w${Date.now().toString(36)}`,
    category,
    name,
    detail: text(raw.detail, 2000),
    tags: tagList(raw.tags, 8),
  };
}

function normalizeCharacter(value: unknown): Character | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const name = text(raw.name, 24);
  if (!name) return null;
  const role: CharacterRole = raw.role === 'supporting' || raw.role === 'villain' ? raw.role : 'prototype';
  return {
    id: text(raw.id, 40) || `c${Date.now().toString(36)}`,
    name,
    role,
    age: text(raw.age, 12),
    appearance: text(raw.appearance, 500),
    personality: text(raw.personality, 500),
    speech: text(raw.speech, 300),
    relations: text(raw.relations, 300),
    arc: text(raw.arc, 500),
    tags: tagList(raw.tags, 8),
  };
}

function normalizeChapter(value: unknown, index: number): Chapter | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const status: ChapterStatus = CHAPTER_STATUS_ORDER.includes(raw.status as ChapterStatus)
    ? (raw.status as ChapterStatus) : 'draft';
  const body = typeof raw.body === 'string' ? raw.body : '';
  const target = integer(raw.targetWordCount, 2000, 300, 20000);
  return {
    id: text(raw.id, 40) || `ch${index + 1}`,
    index,
    title: text(raw.title, 40) || `第 ${index + 1} 章`,
    outline: text(raw.outline, 2000),
    body,
    summary: text(raw.summary, 500),
    hook: text(raw.hook, 300),
    status,
    wordCount: countWords(body),
    targetWordCount: target,
    versions: Array.isArray(raw.versions) ? raw.versions.slice(0, 10).map((entry) => {
      const version = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      return {
        body: typeof version.body === 'string' ? version.body : '',
        summary: text(version.summary, 500),
        hook: text(version.hook, 300),
        createdAt: typeof version.createdAt === 'string' ? version.createdAt : new Date().toISOString(),
      };
    }) : [],
    source: raw.source === 'manual' || raw.source === 'edited' ? raw.source : 'auto',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

export function normalizeWork(value: unknown): Work | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const id = text(raw.id, 40);
  if (!id) return null;
  const title = text(raw.title, 40);
  if (!title) return null;
  const genre: GenreId = GENRES.some((item) => item.id === raw.genre) ? (raw.genre as GenreId) : 'other';
  const status: WorkStatus = raw.status === 'completed' || raw.status === 'paused' ? raw.status : 'ongoing';
  const worldbuilding = Array.isArray(raw.worldbuilding)
    ? raw.worldbuilding.map(normalizeWorldEntry).filter((entry): entry is WorldEntry => Boolean(entry)) : [];
  const characters = Array.isArray(raw.characters)
    ? raw.characters.map(normalizeCharacter).filter((entry): entry is Character => Boolean(entry)) : [];
  const chapters = Array.isArray(raw.chapters)
    ? raw.chapters.map(normalizeChapter).filter((entry): entry is Chapter => Boolean(entry)) : [];
  const volumes = Array.isArray(raw.volumes)
    ? raw.volumes.slice(0, 20).map((entry, index) => {
      const volume = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      return {
        id: text(volume.id, 40) || `v${index + 1}`,
        title: text(volume.title, 24) || `卷 ${index + 1}`,
        outline: text(volume.outline, 1000),
        beats: Array.isArray(volume.beats) ? volume.beats.map((b) => text(b, 40)).filter(Boolean).slice(0, 6) : [],
        chapterIds: Array.isArray(volume.chapterIds) ? volume.chapterIds.map((cid) => text(cid, 40)).filter(Boolean) : [],
      };
    }) : [];
  return {
    version: 1,
    id,
    title,
    genre,
    status,
    synopsis: text(raw.synopsis, 2000),
    style: normalizeStyle(raw.style, DEFAULT_STYLE),
    plan: normalizePlan(raw.plan, defaultPlan()),
    worldbuilding,
    characters,
    volumes,
    chapters,
    lastGeneratedAt: typeof raw.lastGeneratedAt === 'string' ? raw.lastGeneratedAt : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

// ---------- 语料样本规范化 ----------

export function normalizeCorpusSample(value: unknown): CorpusSample | null {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const id = text(raw.id, 40);
  if (!id) return null;
  const source: CorpusSource = raw.source === 'link' || raw.source === 'web' ? raw.source : 'upload';
  const preference: Preference = raw.preference === 'like' || raw.preference === 'dislike' ? raw.preference : 'none';
  const profile = raw.styleProfile && typeof raw.styleProfile === 'object'
    ? (raw.styleProfile as Record<string, unknown>) : {};
  const chunks = Array.isArray(raw.chunks)
    ? raw.chunks.slice(0, 200).map((entry, index) => {
      const chunk = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
      return { index, text: typeof chunk.text === 'string' ? chunk.text : '' };
    }).filter((chunk) => chunk.text.trim().length > 0)
    : [];
  return {
    id,
    source,
    sourceRef: text(raw.sourceRef, 300),
    title: text(raw.title, 40),
    chunks,
    styleProfile: {
      avgSentenceLen: Number(profile.avgSentenceLen) || 0,
      dialogueRatio: integer(profile.dialogueRatio, 0, 0, 100),
      descriptionDensity: integer(profile.descriptionDensity, 0, 0, 100),
      pace: text(profile.pace, 12) || 'normal',
      topWords: tagList(profile.topWords, 20),
      tone: text(profile.tone, 24),
    },
    tags: tagList(raw.tags, 10),
    enabled: bool(raw.enabled, true),
    onlyStyle: bool(raw.onlyStyle, true),
    preference,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

// ---------- 字数统计 ----------

/** 中文按字符计，英文按词计；去除空白与标点后的有效字数。 */
export function countWords(textInput: string): number {
  if (!textInput) return 0;
  const cjk = (textInput.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) ?? []).length;
  const words = (textInput.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9']+/g) ?? []).length;
  return cjk + words;
}

/** 章节字数是否落在目标区间内。 */
export function withinTarget(wordCount: number, target: number, tolerance: number): boolean {
  const lower = Math.round(target * (1 - tolerance / 100));
  const upper = Math.round(target * (1 + tolerance / 100));
  return wordCount >= lower && wordCount <= upper;
}
