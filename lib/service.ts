/*! 小说写作 plugin · 作品 / 设定 / 角色编排服务。 */

import { randomUUID } from 'node:crypto';
import type { Context } from '../../../core/context.ts';
import type {
  Character, CharacterRole, GenreId, GlobalConfig, Volume,
  Work, WorldCategory, WorldEntry, WorkStatus,
} from './types.ts';
import {
  GENRES, normalizeConfig, normalizeWork, normalizeStyle, normalizePlan, defaultConfig,
} from './types.ts';
import { Store } from './store.ts';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function newId(prefix: string): string {
  return `${prefix}${randomUUID().slice(0, 8)}`;
}

export type CreateWorkInput = {
  title?: unknown;
  genre?: unknown;
  synopsis?: unknown;
  style?: unknown;
  plan?: unknown;
};

export class NovelService {
  private ctx: Context;
  private store: Store;
  private current: GlobalConfig;

  private constructor(ctx: Context, store: Store, config: GlobalConfig) {
    this.ctx = ctx;
    this.store = store;
    this.current = config;
  }

  static async create(ctx: Context, store?: Store): Promise<NovelService> {
    const owned = store ?? new Store(ctx);
    const raw = await owned.readConfig().catch(() => defaultConfig());
    return new NovelService(ctx, owned, raw);
  }

  get config(): GlobalConfig {
    return this.current;
  }

  async saveConfig(raw: unknown): Promise<GlobalConfig> {
    const normalized = normalizeConfig(raw, this.current);
    await this.store.saveConfig(normalized);
    this.current = normalized;
    return normalized;
  }

  // ---------- 作品 ----------

  async listWorks(): Promise<Work[]> {
    return this.store.listWorks();
  }

  async getWork(id: string): Promise<Work | null> {
    return this.store.readWork(id);
  }

  private async requireWork(id: string): Promise<Work> {
    const work = await this.store.readWork(id);
    if (!work) throw Error('没有找到这部作品，先创建或检查 ID');
    return work;
  }

  async createWork(input: CreateWorkInput): Promise<Work> {
    const title = text(input.title, 40);
    if (!title) throw Error('作品要有个书名');
    const genre: GenreId = GENRES.some((item) => item.id === input.genre) ? (input.genre as GenreId) : this.current.defaultGenre;
    const now = new Date().toISOString();
    const fallback = normalizeWork({
      id: newId('w'),
      title,
      genre,
      status: 'ongoing',
      synopsis: text(input.synopsis, 2000),
      style: input.style,
      plan: input.plan,
      worldbuilding: [],
      characters: [],
      volumes: [],
      chapters: [],
      createdAt: now,
      updatedAt: now,
    });
    if (!fallback) throw Error('作品数据不合法');
    // 未显式指定时继承全局默认文风与更新计划；只传 preset 时自动套用该预设的参数。
    fallback.style = normalizeStyle(input.style, this.current.defaultStyle);
    fallback.plan = normalizePlan(input.plan, this.current.plan);
    await this.store.writeWork(fallback);
    this.ctx.emit('plugin:novel:work-created', { id: fallback.id, title });
    return fallback;
  }

  async updateWork(id: string, patch: Partial<{
    title: unknown; synopsis: unknown; genre: unknown; status: unknown;
    style: unknown; plan: unknown;
  }>): Promise<Work> {
    const work = await this.requireWork(id);
    const next = normalizeWork({
      ...work,
      title: patch.title !== undefined ? text(patch.title, 40) : work.title,
      synopsis: patch.synopsis !== undefined ? text(patch.synopsis, 2000) : work.synopsis,
      genre: patch.genre !== undefined && GENRES.some((item) => item.id === patch.genre) ? patch.genre as GenreId : work.genre,
      status: patch.status === 'completed' || patch.status === 'paused' ? patch.status as WorkStatus : work.status,
      style: patch.style !== undefined ? normalizeStyle(patch.style, work.style) : work.style,
      plan: patch.plan !== undefined ? normalizePlan(patch.plan, work.plan) : work.plan,
      updatedAt: new Date().toISOString(),
    });
    if (!next) throw Error('更新后的作品数据不合法');
    if (!next.title) throw Error('书名不能为空');
    await this.store.writeWork(next);
    return next;
  }

  async removeWork(id: string): Promise<void> {
    await this.requireWork(id);
    await this.store.removeWork(id);
    this.ctx.emit('plugin:novel:work-removed', { id });
  }

  // ---------- 世界观设定 ----------

  async addWorld(workId: string, input: { name?: unknown; category?: unknown; detail?: unknown; tags?: unknown }): Promise<WorldEntry> {
    const work = await this.requireWork(workId);
    const name = text(input.name, 24);
    if (!name) throw Error('设定条目要有名称');
    const category: WorldCategory = ['背景', '势力', '地理', '体系', '规则', '宝物', '其他'].includes(String(input.category))
      ? (input.category as WorldCategory) : '其他';
    const entry: WorldEntry = {
      id: newId('s'),
      category,
      name,
      detail: text(input.detail, 2000),
      tags: Array.isArray(input.tags) ? input.tags.map((tag) => text(tag, 12)).filter(Boolean).slice(0, 8) : [],
    };
    work.worldbuilding.push(entry);
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
    return entry;
  }

  async updateWorld(workId: string, entryId: string, patch: Partial<{
    name: unknown; category: unknown; detail: unknown; tags: unknown;
  }>): Promise<WorldEntry> {
    const work = await this.requireWork(workId);
    const entry = work.worldbuilding.find((item) => item.id === entryId);
    if (!entry) throw Error('没有找到这条设定');
    const next: WorldEntry = {
      ...entry,
      name: patch.name !== undefined ? text(patch.name, 24) || entry.name : entry.name,
      category: patch.category !== undefined && ['背景', '势力', '地理', '体系', '规则', '宝物', '其他'].includes(String(patch.category))
        ? patch.category as WorldCategory : entry.category,
      detail: patch.detail !== undefined ? text(patch.detail, 2000) : entry.detail,
      tags: Array.isArray(patch.tags) ? patch.tags.map((tag) => text(tag, 12)).filter(Boolean).slice(0, 8) : entry.tags,
    };
    if (!next.name) throw Error('设定名称不能为空');
    work.worldbuilding = work.worldbuilding.map((item) => (item.id === entryId ? next : item));
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
    return next;
  }

  async removeWorld(workId: string, entryId: string): Promise<void> {
    const work = await this.requireWork(workId);
    work.worldbuilding = work.worldbuilding.filter((item) => item.id !== entryId);
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
  }

  // ---------- 角色 ----------

  async addCharacter(workId: string, input: {
    name?: unknown; role?: unknown; age?: unknown; appearance?: unknown;
    personality?: unknown; speech?: unknown; relations?: unknown; arc?: unknown; tags?: unknown;
  }): Promise<Character> {
    const work = await this.requireWork(workId);
    const name = text(input.name, 24);
    if (!name) throw Error('角色要有名字');
    const role: CharacterRole = input.role === 'supporting' || input.role === 'villain' ? input.role : 'prototype';
    const character: Character = {
      id: newId('c'),
      name,
      role,
      age: text(input.age, 12),
      appearance: text(input.appearance, 500),
      personality: text(input.personality, 500),
      speech: text(input.speech, 300),
      relations: text(input.relations, 300),
      arc: text(input.arc, 500),
      tags: Array.isArray(input.tags) ? input.tags.map((tag) => text(tag, 12)).filter(Boolean).slice(0, 8) : [],
    };
    work.characters.push(character);
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
    return character;
  }

  async updateCharacter(workId: string, charId: string, patch: Partial<{
    name: unknown; role: unknown; age: unknown; appearance: unknown; personality: unknown;
    speech: unknown; relations: unknown; arc: unknown; tags: unknown;
  }>): Promise<Character> {
    const work = await this.requireWork(workId);
    const character = work.characters.find((item) => item.id === charId);
    if (!character) throw Error('没有找到这个角色');
    const next: Character = {
      ...character,
      name: patch.name !== undefined ? text(patch.name, 24) || character.name : character.name,
      role: patch.role === 'supporting' || patch.role === 'villain' ? patch.role : character.role,
      age: patch.age !== undefined ? text(patch.age, 12) : character.age,
      appearance: patch.appearance !== undefined ? text(patch.appearance, 500) : character.appearance,
      personality: patch.personality !== undefined ? text(patch.personality, 500) : character.personality,
      speech: patch.speech !== undefined ? text(patch.speech, 300) : character.speech,
      relations: patch.relations !== undefined ? text(patch.relations, 300) : character.relations,
      arc: patch.arc !== undefined ? text(patch.arc, 500) : character.arc,
      tags: Array.isArray(patch.tags) ? patch.tags.map((tag) => text(tag, 12)).filter(Boolean).slice(0, 8) : character.tags,
    };
    if (!next.name) throw Error('角色名字不能为空');
    work.characters = work.characters.map((item) => (item.id === charId ? next : item));
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
    return next;
  }

  async removeCharacter(workId: string, charId: string): Promise<void> {
    const work = await this.requireWork(workId);
    work.characters = work.characters.filter((item) => item.id !== charId);
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
  }

  // ---------- 卷 ----------

  async addVolume(workId: string, input: { title?: unknown; outline?: unknown; beats?: unknown }): Promise<Volume> {
    const work = await this.requireWork(workId);
    const title = text(input.title, 24) || `卷 ${work.volumes.length + 1}`;
    const beats = Array.isArray(input.beats)
      ? input.beats.map((beat) => text(beat, 40)).filter(Boolean).slice(0, 6) : [];
    const volume: Volume = {
      id: newId('v'),
      title,
      outline: text(input.outline, 1000),
      beats,
      chapterIds: [],
    };
    work.volumes.push(volume);
    await this.store.writeWork({ ...work, updatedAt: new Date().toISOString() });
    return volume;
  }

  /** 供日志与排错使用的错误文本截取。 */
  static errorText(error: unknown): string {
    return errorText(error);
  }
}
