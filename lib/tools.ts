/*! 小说写作 plugin · 给模型调用的读写工具（全部 safe，异常转文字，不抛给宿主）。 */

import type { Context } from '../../../core/context.ts';
import type { NovelService } from './service.ts';
import type { StoryService } from './story.ts';
import type { CorpusService } from './corpus-service.ts';
import type { Chapter, CorpusSample, Work } from './types.ts';
import { genreLabel } from './types.ts';
import { generateSynopsis, generateVolumeOutline } from './outline.ts';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function workSummary(work: Work): string {
  const words = work.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
  const statusLabel = work.status === 'completed' ? '完结' : work.status === 'paused' ? '暂停' : '连载';
  return `${work.id}｜《${work.title}》｜${genreLabel(work.genre)}｜${statusLabel}｜${work.chapters.length} 章｜${words} 字`;
}

function chapterLine(chapter: Chapter): string {
  const status = { draft: '草稿', polish: '待润色', finalized: '已定稿', archived: '已归档' }[chapter.status];
  return `第${chapter.index + 1}章 ${chapter.title}｜章节ID：${chapter.id}｜${status}｜${chapter.wordCount} 字${chapter.hook ? `｜钩子：${chapter.hook}` : ''}`;
}

export function registerTools(
  ctx: Context,
  service: NovelService,
  story: StoryService,
  corpus: CorpusService,
): void {
  ctx.tools.register({
    name: 'novel_works',
    description: '列出全部小说作品，或读取单部作品详情。用户问“我写了哪些小说”“这本小说怎么样”时调用，不要凭记忆编造。',
    schema: {
      type: 'object',
      properties: {
        workId: { type: 'string', description: '要读取的作品 ID；留空则列出全部作品' },
      },
      required: [],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '读取作品' },
    run: async (args: any) => {
      try {
        const workId = typeof args?.workId === 'string' ? args.workId : '';
        if (workId) {
          const work = await service.getWork(workId);
          if (!work) return '没有找到这部作品。';
          const chapters = work.chapters.map(chapterLine).join('\n') || '还没有章节。';
          const volumes = work.volumes.length
            ? work.volumes.map((volume) => `《${volume.title}》${volume.outline}${volume.beats.length ? `（关键节点：${volume.beats.join('；')}）` : ''}`).join('\n')
            : '（暂无卷纲）';
          const first = work.chapters[0];
          const readHint = first
            ? `读取第1章正文：调用 novel_chapter，action=read，workId=${work.id}，chapterId=${first.id}（或用 index=0）；其他章节同理。`
            : '还没有章节正文可读。';
          return [
            workSummary(work),
            `梗概：${work.synopsis || '（未填）'}`,
            `卷纲：\n${volumes}`,
            `角色 ${work.characters.length} 个｜世界观设定 ${work.worldbuilding.length} 条`,
            `章节：\n${chapters}`,
            readHint,
          ].join('\n');
        }
        const works = await service.listWorks();
        if (!works.length) return '还没有作品，可以先创建一本。';
        return works.map(workSummary).join('\n');
      } catch (error) {
        return `读取作品失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_work',
    description: '创建、更新或删除小说作品。action: create / update / remove。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['create', 'update', 'remove'] },
        workId: { type: 'string', description: 'update/remove 时必填' },
        title: { type: 'string', description: '书名' },
        genre: { type: 'string', enum: ['xuanhuan', 'dushi', 'yanqing', 'xuanyi', 'kehuan', 'lishi', 'wuxia', 'other'] },
        synopsis: { type: 'string', description: '全书梗概' },
        status: { type: 'string', enum: ['ongoing', 'completed', 'paused'] },
        style: { type: 'object', description: '文风参数：preset 可选 baihua 白话流畅 / gufeng 古风雅致 / youmo 轻松幽默 / lengjun 冷峻克制 / rexue 热血燃向 / xini 细腻文艺 / xuanyi 悬疑紧凑 / zhiyu 温馨治愈 / custom 自定义；custom 字段写自定义文风描述；也可再传 person/perspective/languageStyle/pace/dialogueRatio/descriptionDensity/mood 微调，只传 preset 即整套套用' },
        plan: { type: 'object', description: '更新计划：dailyChapters/chapterTargetWords/chapterWordTolerance/updateTime/catchUpPolicy/autoOutline' },
      },
      required: ['action'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '编辑作品' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        if (action === 'create') {
          const work = await service.createWork({
            title: args?.title, genre: args?.genre, synopsis: args?.synopsis, style: args?.style, plan: args?.plan,
          });
          return `已创建：${workSummary(work)}`;
        }
        if (action === 'update') {
          const work = await service.updateWork(String(args?.workId ?? ''), {
            title: args?.title, synopsis: args?.synopsis, genre: args?.genre, status: args?.status, style: args?.style, plan: args?.plan,
          });
          return `已更新：${workSummary(work)}`;
        }
        if (action === 'remove') {
          await service.removeWork(String(args?.workId ?? ''));
          return '作品已删除。';
        }
        return 'action 只能是 create / update / remove。';
      } catch (error) {
        return `编辑作品失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_world',
    description: '维护世界观设定条目。action: add / update / remove。category: 背景/势力/地理/体系/规则/宝物/其他。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'update', 'remove'] },
        workId: { type: 'string' },
        entryId: { type: 'string', description: 'update/remove 时必填' },
        name: { type: 'string' },
        category: { type: 'string' },
        detail: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['action', 'workId'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '设定管理' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        const workId = String(args?.workId ?? '');
        if (action === 'add') {
          const entry = await service.addWorld(workId, { name: args?.name, category: args?.category, detail: args?.detail, tags: args?.tags });
          return `已加设定：【${entry.category}】${entry.name}`;
        }
        if (action === 'update') {
          const entry = await service.updateWorld(workId, String(args?.entryId ?? ''), {
            name: args?.name, category: args?.category, detail: args?.detail, tags: args?.tags,
          });
          return `已更新设定：【${entry.category}】${entry.name}`;
        }
        if (action === 'remove') {
          await service.removeWorld(workId, String(args?.entryId ?? ''));
          return '设定已删除。';
        }
        return 'action 只能是 add / update / remove。';
      } catch (error) {
        return `设定操作失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_character',
    description: '维护角色卡。action: add / update / remove。role: prototype 主角 / supporting 配角 / villain 反派。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'update', 'remove'] },
        workId: { type: 'string' },
        characterId: { type: 'string', description: 'update/remove 时必填' },
        name: { type: 'string' },
        role: { type: 'string' },
        age: { type: 'string' },
        appearance: { type: 'string' },
        personality: { type: 'string' },
        speech: { type: 'string', description: '口癖/说话习惯' },
        relations: { type: 'string' },
        arc: { type: 'string', description: '成长弧线' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['action', 'workId'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '角色管理' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        const workId = String(args?.workId ?? '');
        if (action === 'add') {
          const character = await service.addCharacter(workId, {
            name: args?.name, role: args?.role, age: args?.age, appearance: args?.appearance,
            personality: args?.personality, speech: args?.speech, relations: args?.relations, arc: args?.arc, tags: args?.tags,
          });
          return `已加角色：${character.name}（${character.role === 'prototype' ? '主角' : character.role === 'villain' ? '反派' : '配角'}）`;
        }
        if (action === 'update') {
          const character = await service.updateCharacter(workId, String(args?.characterId ?? ''), {
            name: args?.name, role: args?.role, age: args?.age, appearance: args?.appearance,
            personality: args?.personality, speech: args?.speech, relations: args?.relations, arc: args?.arc, tags: args?.tags,
          });
          return `已更新角色：${character.name}`;
        }
        if (action === 'remove') {
          await service.removeCharacter(workId, String(args?.characterId ?? ''));
          return '角色已删除。';
        }
        return 'action 只能是 add / update / remove。';
      } catch (error) {
        return `角色操作失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_chapter',
    description: '生成、读取、修改或流转章节状态。action: generate / read / edit / status。read 时传 chapterId 或 index（章节序号从 0 起）任一即可读取正文；edit/status 需要 chapterId。定稿/归档章节不会被自动覆盖。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['generate', 'read', 'edit', 'status'] },
        workId: { type: 'string' },
        chapterId: { type: 'string', description: 'read/edit/status 时的章节 ID；read 时可用 index 代替' },
        index: { type: 'integer', description: 'generate 时指定章节序号（从 0 起）；read 时也可用 index 定位章节（如 0 表示第一章）' },
        body: { type: 'string', description: 'edit 时的新正文' },
        status: { type: 'string', enum: ['draft', 'polish', 'finalized', 'archived'] },
      },
      required: ['action', 'workId'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '章节操作' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        const workId = String(args?.workId ?? '');
        const config = service.config;
        const work = await service.getWork(workId);
        if (!work) return '没有找到这部作品。';
        if (action === 'generate') {
          const samples = config.corpusEnabled ? await corpus.retrieveForWork(work, 3) : [];
          const index = Number(args?.index);
          const result = Number.isInteger(index) && index >= 0
            ? await story.generateChapter(workId, index, { modelId: config.model, samples })
            : await story.generateNext(workId, { modelId: config.model, samples });
          const { chapter } = result;
          return `已生成第${chapter.index + 1}章《${chapter.title}》｜${chapter.wordCount} 字｜${result.withinTarget ? '达标' : '字数偏离目标区间'}\n${chapterLine(chapter)}`;
        }
        const chapterId = String(args?.chapterId ?? '');
        const wantedIndex = Number(args?.index);
        const chapter = work.chapters.find((item) => item.id === chapterId)
          ?? (action === 'read' && !chapterId && Number.isInteger(wantedIndex) && wantedIndex >= 0
            ? work.chapters.find((item) => item.index === wantedIndex)
            : undefined);
        if (!chapter) return '没有找到这一章。可以先用 novel_works 传入 workId 查看章节 ID 列表。';
        if (action === 'read') {
          return [`${chapterLine(chapter)}`, chapter.outline ? `章纲：${chapter.outline}` : '', chapter.body].filter(Boolean).join('\n');
        }
        if (action === 'edit') {
          const next = await story.editBody(workId, chapterId, String(args?.body ?? ''));
          return `已保存修改：第${next.index + 1}章《${next.title}》｜${next.wordCount} 字`;
        }
        if (action === 'status') {
          const next = await story.setStatus(workId, chapterId, String(args?.status ?? '') as Chapter['status']);
          return `章节状态已改为：${next.status}`;
        }
        return 'action 只能是 generate / read / edit / status。';
      } catch (error) {
        return `章节操作失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_corpus',
    description: '主动学习样本库。action: add（上传/粘贴文本）/ addLink（粘贴具体某一章的小说正文页链接，经宿主网上冲浪抓取；目录/排行/百科/书评页会被拒绝）/ webSearch（输入题材如「都市」「玄幻」「悬疑」时，从设置页启用的默认免费小说网站（我的书城网、笔趣阁365、四月天小说网）和用户自定义学习网站按题材分类抓具体章节正文；可传 onlyCompleted 只采集完本分类页、wholeBook 从首章沿「下一章」整本连续学习（每次按 limit 章续读并保存进度）；输入「书名 + 章节」时按网页搜索抓取；自动过滤列表/百科/书评）/ logs（查看学习日志）/ list / toggle / preference / remove。样本只用于对齐文风与结构，不照搬情节；链接与联网采集依赖宿主已安装并启用「网上冲浪」插件。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['add', 'addLink', 'webSearch', 'logs', 'list', 'toggle', 'preference', 'remove'] },
        id: { type: 'string' },
        title: { type: 'string' },
        rawText: { type: 'string', description: 'add 时入库的范文文本' },
        source: { type: 'string', enum: ['upload', 'link', 'web'] },
        sourceRef: { type: 'string' },
        url: { type: 'string', description: 'addLink 时具体某一章的正文页链接（http/https），不能是目录/排行/分类页' },
        query: { type: 'string', description: 'webSearch 时的小说题材（如「都市」「玄幻」「悬疑」「言情」「科幻」「历史」「武侠」），或「具体书名 + 章节」（如「诡秘之主 第一章」）' },
        limit: { type: 'integer', description: 'webSearch 时最多收录的章节数（或整本连续学习时每批读取的章节数），1-10，默认 3' },
        onlyCompleted: { type: 'boolean', description: 'webSearch 按题材采集时是否只采集完本分类页；无完本页的站点自动跳过' },
        wholeBook: { type: 'boolean', description: 'webSearch 按题材时是否启用整本连续学习：从首章沿「下一章」按批读取整本，进度持久化，再次调用继续读' },
        onlyStyle: { type: 'boolean' },
        preference: { type: 'string', enum: ['like', 'dislike', 'none'] },
        enabled: { type: 'boolean' },
      },
      required: ['action'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '学习样本' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        if (action === 'add') {
          const sample = await corpus.add({
            title: args?.title, rawText: args?.rawText, source: args?.source, sourceRef: args?.sourceRef,
            onlyStyle: args?.onlyStyle, preference: args?.preference,
          });
          return `已入库《${sample.title}》｜${sample.chunks.length} 块｜标签：${sample.tags.join('、') || '无'}`;
        }
        if (action === 'addLink') {
          const result = await corpus.importLink({ url: args?.url ?? args?.sourceRef, title: args?.title, onlyStyle: args?.onlyStyle, preference: args?.preference });
          const sample = result.sample;
          return `链接已抓取入库《${sample.title}》｜${sample.chunks.length} 块｜标签：${sample.tags.join('、') || '无'}${result.truncated ? '｜来源较长，仅取前约 2.4 万字' : ''}`;
        }
        if (action === 'webSearch') {
          const result = await corpus.learnFromWeb({
            query: args?.query,
            limit: args?.limit,
            onlyCompleted: args?.onlyCompleted === true,
            wholeBook: args?.wholeBook === true,
          });
          const lines = result.logs
            .map((log) => `${log.ok ? '成功' : '跳过/失败'}｜${log.title}${log.ok ? `｜${log.chunks} 块｜${log.chars} 字` : `｜${log.error}`}`)
            .join('\n');
          if (result.mode === 'book' && result.book) {
            const book = result.book;
            return `整本连续学习《${book.title}》（${book.siteName}${book.onlyCompleted ? '，仅完本' : ''}）：本次读取 ${result.found} 章、成功入库 ${result.added} 章，失败/跳过 ${result.failed} 条；累计已读 ${book.readChapters} 章、入库 ${book.addedChapters} 章，${book.done ? '本书已读完，下次会从同题材下一本新书开始' : '进度已保存，再次调用会继续同一本书'}。\n${lines}`;
          }
          if (result.mode === 'sites') {
            const siteLine = (result.sites ?? [])
              .map((site) => `${site.name}：入库 ${site.added} 章${site.skipped ? `（${site.skipped}）` : site.error ? `（${site.error}）` : ''}`)
              .join('；');
            return `按题材「${result.genreLabel}」${args?.onlyCompleted ? '（仅完本）' : ''}从启用的网站采集：尝试 ${result.found} 个章节候选，成功入库 ${result.added} 篇具体章节，跳过/失败 ${result.failed} 条。\n站点：${siteLine}\n${lines}`;
          }
          return `联网检索「${result.query}」（实际检索词：${result.searchQuery}）：${result.found} 条候选，成功入库 ${result.added} 篇具体章节，跳过/失败 ${result.failed} 条。\n${lines}`;
        }
        if (action === 'logs') {
          const limit = Math.max(1, Math.min(200, Math.floor(Number(args?.limit)) || 20));
          const logs = (await corpus.logs(200)).filter((log) => log.ok).slice(0, limit);
          if (!logs.length) return '还没有成功入库的学习日志（失败/跳过记录不展示）。';
          return '（仅展示成功入库记录，失败/跳过不展示）\n' + logs
            .map((log) => `${log.at}｜${log.trigger}｜成功｜${log.title}｜${log.chunks} 块${log.sourceRef ? `｜${log.sourceRef}` : ''}`)
            .join('\n');
        }
        if (action === 'list') {
          const samples = await corpus.list();
          if (!samples.length) return '样本库为空。';
          return samples.map((sample) =>
            `${sample.id}｜《${sample.title}》｜${sample.enabled ? '启用' : '停用'}｜偏好：${sample.preference}｜${sample.chunks.length} 块｜来源：${sample.source}｜标签：${sample.tags.join('、') || '无'}`,
          ).join('\n');
        }
        if (action === 'toggle') {
          const next = await corpus.setEnabled(String(args?.id ?? ''), Boolean(args?.enabled));
          return `样本已${next.enabled ? '启用' : '停用'}：《${next.title}》`;
        }
        if (action === 'preference') {
          const next = await corpus.setPreference(String(args?.id ?? ''), String(args?.preference ?? 'none') as CorpusSample['preference']);
          return `偏好已标注：《${next.title}》→ ${next.preference}`;
        }
        if (action === 'remove') {
          await corpus.remove(String(args?.id ?? ''));
          return '样本已删除。';
        }
        return 'action 只能是 add / addLink / webSearch / logs / list / toggle / preference / remove。';
      } catch (error) {
        return `样本操作失败：${errorText(error)}`;
      }
    },
  });

  ctx.tools.register({
    name: 'novel_outline',
    description: '生成全书梗概或分卷卷纲。action: synopsis / volume。生成结果会写回作品。',
    schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['synopsis', 'volume'] },
        workId: { type: 'string' },
        idea: { type: 'string', description: 'synopsis 时的已有想法' },
        goal: { type: 'string', description: 'volume 时本卷目标' },
      },
      required: ['action', 'workId'],
    },
    danger: 'safe',
    origin: { platform: '小说写作', action: '大纲生成' },
    run: async (args: any) => {
      try {
        const action = String(args?.action ?? '');
        const workId = String(args?.workId ?? '');
        const work = await service.getWork(workId);
        if (!work) return '没有找到这部作品。';
        const modelId = service.config.model;
        if (action === 'synopsis') {
          const outline = await generateSynopsis(ctx, work, String(args?.idea ?? ''), modelId);
          await service.updateWork(workId, { synopsis: outline.synopsis });
          return `梗概已生成：${outline.logline}\n${outline.synopsis}${outline.mainConflict ? `\n核心冲突：${outline.mainConflict}` : ''}`;
        }
        if (action === 'volume') {
          const volume = await generateVolumeOutline(ctx, work, String(args?.goal ?? ''), modelId);
          await service.addVolume(workId, { title: volume.title, outline: volume.outline, beats: volume.beats });
          return `卷纲已生成：《${volume.title}》\n${volume.outline}\n关键节点：${volume.beats.join('；') || '无'}`;
        }
        return 'action 只能是 synopsis / volume。';
      } catch (error) {
        return `大纲生成失败：${errorText(error)}`;
      }
    },
  });
}
