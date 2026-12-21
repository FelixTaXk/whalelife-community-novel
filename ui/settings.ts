/*! 小说写作 plugin · 设置页。 */

import type { GlobalConfig } from '../lib/types.ts';
import { GENRES, STYLE_PRESETS } from '../lib/types.ts';
import { BASE_CSS, escapeHtml } from './theme.ts';

export type WorkChapterSummary = {
  id: string;
  index: number;
  title: string;
  status: 'draft' | 'polish' | 'finalized' | 'archived';
  wordCount: number;
};

export type WorkSummary = {
  id: string;
  title: string;
  genre: GlobalConfig['defaultGenre'];
  status: 'ongoing' | 'completed' | 'paused';
  chapters: number;
  words: number;
  updatedAt: string;
  synopsis: string;
  volumes: Array<{ title: string; outline: string; beats: string[] }>;
  characters: number;
  worldbuilding: number;
  chapterList: WorkChapterSummary[];
  /** 第一章正文随页面直接渲染，保证作品概览里能直接读到开头；其他章节点开时再按需加载。 */
  firstChapter: { id: string; title: string; body: string } | null;
};

export type SampleSummary = {
  id: string;
  title: string;
  source: 'upload' | 'link' | 'web';
  sourceRef: string;
  tags: string[];
  enabled: boolean;
  preference: 'like' | 'dislike' | 'none';
  chunks: number;
  chars: number;
  createdAt: string;
};

export type LearningLogView = {
  id: string;
  at: string;
  trigger: 'upload' | 'link' | 'web';
  ok: boolean;
  title: string;
  sourceRef: string;
  chars: number;
  chunks: number;
  tags: string[];
  error: string;
};

export type SettingsData = {
  config: GlobalConfig;
  models: Array<{ id: string; name: string; callable: boolean }>;
  works: WorkSummary[];
  corpus: { total: number; enabled: number; likes: number; dislikes: number };
  samples: SampleSummary[];
  learningLogs: LearningLogView[];
  surfAvailable: boolean;
  webSites: Array<{ id: string; name: string; host: string; enabled: boolean }>;
  crawl: {
    bookTitle: string;
    siteName: string;
    genreLabel: string;
    onlyCompleted: boolean;
    readChapters: number;
    addedChapters: number;
    status: 'reading' | 'done';
    updatedAt: string;
  } | null;
  status: { lastError: string; lastTickAt: string };
  today: string;
  version: string;
};

const STATUS_LABEL: Record<WorkSummary['status'], string> = {
  ongoing: '连载',
  completed: '完结',
  paused: '暂停',
};

const CHAPTER_STATUS_LABEL: Record<WorkChapterSummary['status'], string> = {
  draft: '草稿',
  polish: '待润色',
  finalized: '已定稿',
  archived: '已归档',
};

const SOURCE_LABEL: Record<SampleSummary['source'], string> = {
  upload: '上传/粘贴',
  link: '链接抓取',
  web: '联网检索',
};

const PREFERENCE_LABEL: Record<SampleSummary['preference'], string> = {
  like: '喜欢',
  dislike: '不喜欢',
  none: '未标注',
};

function formatTime(value: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

function modelOptions(models: SettingsData['models'], selected: string): string {
  const list = models.map((model) => `<option value="${escapeHtml(model.id)}"${model.id === selected ? ' selected' : ''}>${escapeHtml(model.name)}${model.callable ? '' : '（当前不可调用）'}</option>`);
  return `<option value=""${selected ? '' : ' selected'}">跟随默认模型</option>${list.join('')}`;
}

export function settingsPage(data: SettingsData): string {
  const { config: cfg, models, works, corpus, samples, learningLogs, surfAvailable, webSites, crawl, status, version } = data;
  const style = cfg.defaultStyle;
  const plan = cfg.plan;
  const genreOptions = GENRES.map((genre) => `<option value="${genre.id}"${cfg.defaultGenre === genre.id ? ' selected' : ''}>${genre.label}</option>`).join('');
  const presetOptions = STYLE_PRESETS.map((preset) => `<option value="${preset.id}"${style.preset === preset.id ? ' selected' : ''}>${escapeHtml(preset.label)}</option>`).join('');
  const presetHint = STYLE_PRESETS.find((preset) => preset.id === style.preset)?.hint ?? '';
  const presetData = Object.fromEntries(STYLE_PRESETS.map((preset) => [preset.id, { hint: preset.hint, values: preset.values }]));
  const tickLine = status.lastTickAt
    ? `上次自动检查：${escapeHtml(new Date(status.lastTickAt).toLocaleString('zh-CN'))}`
    : '还没跑过自动检查（启用后每分钟检查一次）。';
  const errorLine = status.lastError ? `<div class="alert bad">最近一次更新出错：${escapeHtml(status.lastError)}</div>` : '';

  const workCards = works.map((work) => {
    const genreText = GENRES.find((g) => g.id === work.genre)?.label ?? '其他';
    const chaptersHtml = work.chapterList.length
      ? work.chapterList.map((chapter) => {
        const isFirst = chapter.index === 0;
        const bodyHtml = isFirst && work.firstChapter
          ? `<div class="chapter-body" data-loaded="true">${escapeHtml(work.firstChapter.body || '（这一章还没有正文）')}</div>`
          : '<div class="chapter-body" data-loaded="false">展开后加载正文…</div>';
        return `<details class="chapter-detail" data-work-id="${escapeHtml(work.id)}" data-chapter-id="${escapeHtml(chapter.id)}"${isFirst ? ' open' : ''}>
          <summary><span>第${chapter.index + 1}章 ${escapeHtml(chapter.title)}</span><span class="muted">${CHAPTER_STATUS_LABEL[chapter.status] ?? escapeHtml(chapter.status)} · ${chapter.wordCount} 字</span></summary>
          ${bodyHtml}
        </details>`;
      }).join('')
      : '<p class="muted">还没有章节正文。</p>';
    const volumesHtml = work.volumes.length
      ? `<div class="work-block"><div class="work-label">卷纲</div>${work.volumes.map((volume) => `<div class="volume-item"><strong>${escapeHtml(volume.title || '未命名卷')}</strong><p class="work-text">${escapeHtml(volume.outline || '（未填卷纲）')}</p>${volume.beats.length ? `<div class="hint">关键节点：${volume.beats.map((beat) => escapeHtml(beat)).join('；')}</div>` : ''}</div>`).join('')}</div>`
      : '';
    return `<article class="work-card">
      <div class="work-head">
        <div>
          <h3>《${escapeHtml(work.title)}》</h3>
          <div class="hint">${escapeHtml(genreText)} · ${work.chapters} 章 · ${work.words} 字 · ${work.characters} 个角色 · ${work.worldbuilding} 条设定 · 更新于 ${escapeHtml(formatTime(work.updatedAt))}</div>
        </div>
        <span class="pill">${STATUS_LABEL[work.status]}</span>
      </div>
      <div class="work-block"><div class="work-label">全书梗概</div><p class="work-text">${escapeHtml(work.synopsis || '（未填梗概）')}</p></div>
      ${volumesHtml}
      <div class="work-block"><div class="work-label">章节正文（第一章默认展开）</div>${chaptersHtml}</div>
    </article>`;
  }).join('');

  const sampleRows = samples.map((sample) => `
    <tr>
      <td><div>${escapeHtml(sample.title)}</div><div class="hint">${escapeHtml(formatTime(sample.createdAt))} · ${sample.chunks} 块 · ${sample.chars} 字</div></td>
      <td>${SOURCE_LABEL[sample.source]}${sample.sourceRef ? `<div class="hint" style="word-break:break-all">${escapeHtml(sample.sourceRef)}</div>` : ''}</td>
      <td>${sample.tags.length ? sample.tags.map((tag) => `<span class="pill">${escapeHtml(tag)}</span>`).join(' ') : '<span class="muted">无</span>'}</td>
      <td><span class="pill ${sample.enabled ? 'good' : ''}">${sample.enabled ? '启用' : '停用'}</span><div class="hint">${PREFERENCE_LABEL[sample.preference]}</div></td>
      <td>
        <button type="button" class="small" data-sample-action="toggle" data-id="${escapeHtml(sample.id)}" data-next="${sample.enabled ? 'false' : 'true'}">${sample.enabled ? '停用' : '启用'}</button>
        <button type="button" class="small" data-sample-action="preference" data-id="${escapeHtml(sample.id)}" data-value="like">喜欢</button>
        <button type="button" class="small" data-sample-action="preference" data-id="${escapeHtml(sample.id)}" data-value="dislike">不喜欢</button>
        <button type="button" class="small" data-sample-action="remove" data-id="${escapeHtml(sample.id)}">删除</button>
      </td>
    </tr>`).join('');

  // 学习日志只展示成功入库记录；失败/跳过只计入本次操作结果，不在日志列表展示。
  const visibleLogs = learningLogs.filter((log) => log.ok);
  const logRows = visibleLogs.map((log) => `
    <tr>
      <td class="muted" style="white-space:nowrap">${escapeHtml(formatTime(log.at))}</td>
      <td>${SOURCE_LABEL[log.trigger] ?? escapeHtml(log.trigger)}</td>
      <td><span class="pill good">成功</span></td>
      <td>${escapeHtml(log.title || '—')}${log.sourceRef ? `<div class="hint" style="word-break:break-all">${escapeHtml(log.sourceRef)}</div>` : ''}</td>
      <td>${log.chunks} 块 / ${log.chars} 字</td>
    </tr>`).join('');

  const linkHint = surfAvailable
    ? '只接受具体某本小说某一章的正文页链接；目录、排行榜、分类、百科、书评等页面会被拒绝并记入学习日志。请遵守目标站点规则与版权要求，样本仅用于学习文风。'
    : '未检测到「网上冲浪」插件或服务未就绪，链接抓取与联网检索暂不可用；安装并启用后自动可用。';
  const siteChecks = webSites.map((site) => `<label class="check"><input type="checkbox" name="webSites" value="${escapeHtml(site.id)}"${site.enabled ? ' checked' : ''}> ${escapeHtml(site.name)}<span class="hint">${escapeHtml(site.host)}</span></label>`).join('');
  const customSites = Array.isArray(cfg.webCustomSites) ? cfg.webCustomSites : [];
  const customSiteRows = customSites.map((site) => `<tr><td>${escapeHtml(site.name)}</td><td style="word-break:break-all">${escapeHtml(site.url)}${site.completedUrl ? `<div class="hint">完本页：${escapeHtml(site.completedUrl)}</div>` : ''}</td><td>${site.genres.length ? site.genres.map((g) => `<span class="pill">${escapeHtml(g)}</span>`).join(' ') : '<span class="muted">任意题材</span>'}</td><td><button type="button" class="small" data-custom-remove="${escapeHtml(site.id)}">移除</button></td></tr>`).join('');
  const crawlLine = crawl
    ? `整本学习进度：${escapeHtml(crawl.siteName)}《${escapeHtml(crawl.bookTitle)}》已读 ${crawl.readChapters} 章（入库 ${crawl.addedChapters} 章）· ${crawl.status === 'done' ? '本书已读完' : '进行中，再次点击可续读'} · 更新于 ${escapeHtml(formatTime(crawl.updatedAt))}`
    : '暂无整本学习进度。';

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device,initial-scale=1">
<title>小说写作设置</title><style>${BASE_CSS}</style></head><body><main>
<header>
  <div>
    <h1>小说写作</h1>
    <p class="sub">按文风、日更章数与每章字数自动连载；版本 ${escapeHtml(version)}</p>
  </div>
  <div class="muted">${tickLine}</div>
</header>
${errorLine}
<div class="tabs" role="tablist" aria-label="设置分区">
  <button type="button" class="tab-btn active" role="tab" aria-selected="true" data-tab-target="style">文风</button>
  <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab-target="learning">主动学习</button>
  <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab-target="works">作品概览</button>
  <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab-target="plan">更新计划</button>
  <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab-target="basic">基础设置</button>
</div>

<form id="novel-form">
  <section class="card tab-panel" data-tab-panel="basic" id="section-basic" hidden>
    <h2>基础设置</h2>
    <div class="grid">
      <label class="check"><input type="checkbox" name="enabled" ${cfg.enabled ? 'checked' : ''}> 启用自动更新</label>
      <label>对话模型
        <select name="model">${modelOptions(models, cfg.model)}</select>
      </label>
      <label>默认题材
        <select name="defaultGenre">${genreOptions}</select>
      </label>
    </div>
  </section>

  <section class="card tab-panel" data-tab-panel="style" id="section-style">
    <h2>文风设置</h2>
    <div class="grid">
      <label class="wide">文风预设
        <select name="stylePreset">
          ${presetOptions}
        </select>
        <span class="hint" id="style-preset-hint">${escapeHtml(presetHint)}</span>
      </label>
      <label>人称
        <select name="stylePerson">
          <option value="third"${style.person === 'third' ? ' selected' : ''}>第三人称</option>
          <option value="first"${style.person === 'first' ? ' selected' : ''}>第一人称</option>
        </select>
      </label>
      <label>叙事视角
        <input name="stylePerspective" value="${escapeHtml(style.perspective)}" placeholder="如 限制视角 / 全知视角">
      </label>
      <label>语言风格
        <input name="styleLanguage" value="${escapeHtml(style.languageStyle)}" placeholder="白话 / 古风 / 幽默 / 冷峻 / 热血">
      </label>
      <label>节奏
        <select name="stylePace">
          <option value="slow"${style.pace === 'slow' ? ' selected' : ''}>舒缓</option>
          <option value="normal"${style.pace === 'normal' ? ' selected' : ''}>适中</option>
          <option value="fast"${style.pace === 'fast' ? ' selected' : ''}>紧凑</option>
        </select>
      </label>
      <label>对话占比（0–100）
        <input type="number" name="styleDialogue" min="0" max="100" value="${style.dialogueRatio}">
      </label>
      <label>描写密度（0–100）
        <input type="number" name="styleDescription" min="0" max="100" value="${style.descriptionDensity}">
      </label>
      <label class="wide">整体基调
        <input name="styleMood" value="${escapeHtml(style.mood)}" placeholder="如 平稳叙事 / 热血燃 / 含蓄抒情">
      </label>
      <label class="wide">自定义文风描述
        <textarea name="styleCustom" maxlength="120" placeholder="选「自定义」时填写想要的文风；选预设时可留空，也可写补充要求。例如：冷幽默短句、多内心独白、少用成语、对白带江湖气">${escapeHtml(style.custom)}</textarea>
      </label>
    </div>
    <p class="hint">选择预设会自动带出对应的人称、节奏、对话占比等参数，之后仍可手动微调；选「自定义」时以你填写的描述为准。</p>
  </section>

  <section class="card tab-panel" data-tab-panel="plan" id="section-plan" hidden>
    <h2>更新计划</h2>
    <div class="grid3">
      <label>每日章节数
        <input type="number" name="planChapters" min="1" max="10" value="${plan.dailyChapters}">
      </label>
      <label>每章目标字数
        <input type="number" name="planWords" min="300" max="20000" value="${plan.chapterTargetWords}">
      </label>
      <label>字数浮动区间（%）
        <input type="number" name="planTolerance" min="5" max="50" value="${plan.chapterWordTolerance}">
      </label>
      <label>每日更新时间
        <input type="time" name="planTime" value="${escapeHtml(plan.updateTime)}">
      </label>
      <label>漏更补更策略
        <select name="planPolicy">
          <option value="catchup"${plan.catchUpPolicy === 'catchup' ? ' selected' : ''}>补齐当天缺口</option>
          <option value="today"${plan.catchUpPolicy === 'today' ? ' selected' : ''}>只补当天一章</option>
          <option value="skip"${plan.catchUpPolicy === 'skip' ? ' selected' : ''}>不自动补更</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" name="planAutoOutline" ${plan.autoOutline ? 'checked' : ''}> 写正文前先出章纲</label>
    </div>
    <p class="hint">补更只处理当天缺口，不追溯历史欠账；定时更新依赖插件进程在线，离线期间不保证到点触发。</p>
  </section>

  <section class="card tab-panel" data-tab-panel="learning" id="section-learning" hidden>
    <h2>主动学习</h2>
    <div class="grid">
      <label class="check"><input type="checkbox" name="corpusEnabled" ${cfg.corpusEnabled ? 'checked' : ''}> 启用学习样本库</label>
      <label class="check"><input type="checkbox" name="corpusOnlyStyle" ${cfg.corpusOnlyStyle ? 'checked' : ''}> 样本只学文风，不参考情节</label>
    </div>
    <p class="hint">样本共 ${corpus.total} 条，启用 ${corpus.enabled} 条；喜欢 ${corpus.likes}，不喜欢 ${corpus.dislikes}。样本仅用于对齐句式节奏与用词，不照搬情节原文。</p>

    <hr style="border:none;border-top:1px solid var(--line);margin:18px 0">
    <h2 style="font-size:14px">① 上传文件 / 粘贴范文</h2>
    <div class="grid">
      <label>样本标题（可选）
        <input id="corpus-title" maxlength="40" placeholder="不填则使用文件名、网页标题或「未命名样本」">
      </label>
      <label>选择文本文件（.txt / .md）
        <input type="file" id="corpus-file" accept=".txt,.md,text/plain,text/markdown">
      </label>
      <label class="wide">范文正文
        <textarea id="corpus-text" rows="4" placeholder="直接粘贴小说片段或章节正文，也可以先选择上面的文本文件自动填入。"></textarea>
      </label>
    </div>
    <div class="row">
      <button type="button" class="primary" id="corpus-add-btn">入库学习</button>
      <span class="msg" id="corpus-msg"></span>
    </div>
    <p class="hint">支持浏览器端读取 TXT / MD 纯文本（单文件最多 2MB），单个样本最多入库约 12 万字；图片、PDF 等需先转成文本。</p>

    <hr style="border:none;border-top:1px solid var(--line);margin:18px 0">
    <h2 style="font-size:14px">② 粘贴具体小说章节链接</h2>
    <div class="grid">
      <label class="wide">具体章节正文页链接（http 或 https）
        <input id="corpus-url" inputmode="url" placeholder="https://example.com/book/12345/67890.html">
      </label>
    </div>
    <div class="row">
      <button type="button" id="corpus-link-btn" ${surfAvailable ? '' : 'disabled'}>抓取链接并入库</button>
      <span class="msg" id="corpus-link-msg"></span>
    </div>
    <p class="hint">${escapeHtml(linkHint)}</p>

    <hr style="border:none;border-top:1px solid var(--line);margin:18px 0">
    <h2 style="font-size:14px">③ 按题材联网学习（默认站点 + 自定义网站）</h2>
    <p class="hint" style="margin-top:6px">默认免费小说网站（只读公开章节页，可勾选启用）：</p>
    <div class="grid">${siteChecks}</div>

    <h2 style="font-size:14px;margin-top:16px">自定义学习网站（最多 10 个，保存设置后生效）</h2>
    <p class="hint" style="margin-top:4px">可添加允许抓取的免费小说网站；填了「完本页」才能参与「只采集完本」筛选。适配规则可选：不填时按常见书籍/章节链接自动识别。</p>
    <div class="grid">
      <label>网站名称
        <input id="custom-site-name" maxlength="20" placeholder="如 某某小说网">
      </label>
      <label>网站入口 URL（http/https）
        <input id="custom-site-url" inputmode="url" placeholder="https://www.example.com">
      </label>
      <label>适用题材（逗号分隔，留空=任意题材）
        <input id="custom-site-genres" placeholder="如 都市,玄幻">
      </label>
      <label>完本分类页 URL（可选）
        <input id="custom-site-completed" inputmode="url" placeholder="https://www.example.com/full/">
      </label>
      <label>书籍链接正则（可选，含书号捕获组）
        <input id="custom-site-book" placeholder="（?:book|novel)/(\\d+)">
      </label>
      <label>章节链接正则（可选，含书号与章节号）
        <input id="custom-site-chapter" placeholder="(?:book|chapter)/(\\d+)/(\\d+)\\.html">
      </label>
    </div>
    <div class="row">
      <button type="button" id="custom-site-add-btn">添加到自定义网站</button>
      <span class="msg" id="custom-site-msg"></span>
    </div>
    <div id="custom-site-list">${customSites.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px">
      <thead><tr style="color:var(--muted);text-align:left"><th style="padding:6px 8px">名称</th><th style="padding:6px 8px">入口 / 完本页</th><th style="padding:6px 8px">适用题材</th><th style="padding:6px 8px">操作</th></tr></thead>
      <tbody id="custom-site-rows">${customSiteRows}</tbody></table>` : '<p class="muted" id="custom-site-empty" style="margin-top:8px">还没有自定义网站。</p>'}</div>

    <div class="grid" style="margin-top:14px">
      <label class="wide">小说题材（或 书名 + 章节）
        <input id="corpus-query" maxlength="200" placeholder="如：都市、玄幻、言情、悬疑、科幻、历史、武侠；或 诡秘之主 第一章">
      </label>
      <label>最多收录 / 每批章节数
        <select id="corpus-limit">
          <option value="1">1 章</option>
          <option value="2">2 章</option>
          <option value="3" selected>3 章</option>
          <option value="4">4 章</option>
          <option value="5">5 章</option>
          <option value="6">6 章</option>
          <option value="8">8 章</option>
          <option value="10">10 章</option>
        </select>
      </label>
      <label class="check"><input type="checkbox" id="corpus-only-completed"> 只采集完本（走各站完本分类页；无完本页的站点自动跳过）</label>
      <label class="check"><input type="checkbox" id="corpus-whole-book"> 整本连续学习（按「下一章」读完整本，每次按所选章数续读并保存进度）</label>
    </div>
    <div class="row">
      <button type="button" id="corpus-web-btn" ${surfAvailable ? '' : 'disabled'}>按题材采集并学习</button>
      <span class="msg" id="corpus-web-msg"></span>
    </div>
    <p class="hint">输入题材（如「都市」）时，按各站题材分类页 → 书籍详情页 → 具体章节页逐层抓取，多个站点轮流各取章节，缺该分类的站点自动跳过；勾选「只采集完本」改读完本分类页；勾选「整本连续学习」从首章起沿「下一章」顺序按批读取整本，再次点击继续同一本书；输入「书名 + 第几章」时走网页检索。目录、榜单、百科、书评与导航页都会被过滤，每次跳过或失败都会写明原因。${surfAvailable ? '当前联网能力可用。' : '当前联网能力不可用。'}</p>
    <p class="hint">${crawlLine}</p>

    <hr style="border:none;border-top:1px solid var(--line);margin:18px 0">
    <h2 style="font-size:14px">已入库样本（${samples.length}）</h2>
    ${samples.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="color:var(--muted);text-align:left">
        <th style="padding:6px 8px">标题 / 入库信息</th><th style="padding:6px 8px">来源</th><th style="padding:6px 8px">标签</th><th style="padding:6px 8px">状态</th><th style="padding:6px 8px">操作</th>
      </tr></thead><tbody id="sample-rows">${sampleRows}</tbody></table>` : '<p class="muted" id="sample-empty">还没有学习样本，可以先上传一段喜欢的范文试试。</p>'}

    <hr style="border:none;border-top:1px solid var(--line);margin:18px 0">
    <h2 style="font-size:14px">联网主动学习日志（成功入库 ${visibleLogs.length} 条）</h2>
    <p class="hint" style="margin-top:4px">仅展示成功入库的记录；失败的抓取与自动跳过的站点不在此列出。</p>
    ${visibleLogs.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px">
      <thead><tr style="color:var(--muted);text-align:left">
        <th style="padding:6px 8px">时间</th><th style="padding:6px 8px">来源</th><th style="padding:6px 8px">结果</th><th style="padding:6px 8px">标题 / 链接</th><th style="padding:6px 8px">详情</th>
      </tr></thead><tbody>${logRows}</tbody></table>` : '<p class="muted">还没有成功入库的学习日志。上传范文、粘贴链接或按题材采集成功后，会记录在这里（最多展示 20 条）。</p>'}
  </section>

  <div class="row" id="save-row">
    <button type="submit" class="primary">保存设置</button>
    <span class="msg" id="novel-msg"></span>
  </div>
</form>

<section class="card tab-panel" data-tab-panel="works" id="section-works" hidden>
  <div class="section-head">
    <h2>作品概览</h2>
    <button type="button" class="small" id="works-refresh">刷新作品概览</button>
  </div>
  <p class="hint" style="margin-top:-4px">这里直接展示作品梗概、卷纲与章节正文；第一章默认展开，其他章节点开标题即可阅读。通过 QQ 人格新建或更新作品后，点「刷新作品概览」即可看到最新内容。</p>
  ${works.length ? workCards : '<p class="muted">还没有作品，可在对话里让助手创建一本。</p>'}
</section>
</main>
<script>
const form = document.getElementById('novel-form');
const msg = document.getElementById('novel-msg');
const tabButtons = Array.from(document.querySelectorAll('[data-tab-target]'));
const tabPanels = Array.from(document.querySelectorAll('[data-tab-panel]'));
const saveRow = document.getElementById('save-row');
const TAB_KEYS = ['style', 'learning', 'works', 'plan', 'basic'];
function showTab(key) {
  if (!TAB_KEYS.includes(key)) key = 'style';
  tabButtons.forEach((btn) => {
    const on = btn.getAttribute('data-tab-target') === key;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  tabPanels.forEach((panel) => { panel.hidden = panel.getAttribute('data-tab-panel') !== key; });
  if (saveRow) saveRow.hidden = key === 'works';
}
tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.getAttribute('data-tab-target');
    showTab(key);
    if (history.replaceState) history.replaceState(null, '', '#' + key);
  });
});
const initialTab = (location.hash || '').replace(/^#/, '');
showTab(TAB_KEYS.includes(initialTab) ? initialTab : 'style');
const STYLE_PRESETS = ${JSON.stringify(presetData)};
let customSites = ${JSON.stringify(customSites).replace(/</g, '\\u003c')};
const STYLE_FIELD_MAP = { person: 'stylePerson', perspective: 'stylePerspective', languageStyle: 'styleLanguage', pace: 'stylePace', dialogueRatio: 'styleDialogue', descriptionDensity: 'styleDescription', mood: 'styleMood' };
const presetSelect = form.querySelector('[name="stylePreset"]');
const presetHint = document.getElementById('style-preset-hint');
if (presetSelect) {
  presetSelect.addEventListener('change', () => {
    const preset = STYLE_PRESETS[presetSelect.value];
    if (presetHint) presetHint.textContent = preset ? preset.hint : '';
    if (!preset || !preset.values) return;
    for (const [key, value] of Object.entries(preset.values)) {
      const el = form.elements.namedItem(STYLE_FIELD_MAP[key]);
      if (el) el.value = String(value);
    }
  });
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const fd = new FormData(form);
  const num = (name, fallback) => { const n = Number(fd.get(name)); return Number.isFinite(n) ? n : fallback; };
  const presetId = STYLE_PRESETS[String(fd.get('stylePreset') || '')] ? String(fd.get('stylePreset')) : 'baihua';
  const config = {
    enabled: fd.get('enabled') === 'on',
    model: String(fd.get('model') || ''),
    defaultGenre: String(fd.get('defaultGenre') || 'other'),
    defaultStyle: {
      preset: presetId,
      custom: String(fd.get('styleCustom') || '').trim().slice(0, 120),
      person: fd.get('stylePerson') === 'first' ? 'first' : 'third',
      perspective: String(fd.get('stylePerspective') || '限制视角'),
      languageStyle: String(fd.get('styleLanguage') || '白话'),
      pace: ['slow', 'fast'].includes(fd.get('stylePace')) ? fd.get('stylePace') : 'normal',
      dialogueRatio: Math.min(100, Math.max(0, num('styleDialogue', 40))),
      descriptionDensity: Math.min(100, Math.max(0, num('styleDescription', 50))),
      mood: String(fd.get('styleMood') || '平稳叙事'),
    },
    plan: {
      dailyChapters: Math.min(10, Math.max(1, num('planChapters', 1))),
      chapterTargetWords: Math.min(20000, Math.max(300, num('planWords', 2000))),
      chapterWordTolerance: Math.min(50, Math.max(5, num('planTolerance', 15))),
      updateTime: String(fd.get('planTime') || '20:00'),
      catchUpPolicy: ['today', 'skip'].includes(fd.get('planPolicy')) ? fd.get('planPolicy') : 'catchup',
      autoOutline: fd.get('planAutoOutline') === 'on',
    },
    corpusEnabled: fd.get('corpusEnabled') === 'on',
    corpusOnlyStyle: fd.get('corpusOnlyStyle') === 'on',
    webSites: fd.getAll('webSites').map((id) => String(id)),
    webCustomSites: customSites,
  };
  msg.textContent = '保存中…';
  try {
    const res = await fetch('/plugins/novel/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save', config }),
    });
    const data = await res.json();
    if (data.ok) { msg.textContent = '已保存。'; setTimeout(() => location.reload(), 500); }
    else { msg.textContent = data.error || '保存失败'; }
  } catch (error) {
    msg.textContent = '保存失败：' + (error && error.message ? error.message : error);
  }
});

function escHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
const customMsg = document.getElementById('custom-site-msg');
const customList = document.getElementById('custom-site-list');
function renderCustomSites() {
  if (!customList) return;
  if (!customSites.length) {
    customList.innerHTML = '<p class="muted" id="custom-site-empty" style="margin-top:8px">还没有自定义网站。</p>';
    return;
  }
  const rows = customSites.map((site) => '<tr><td>' + escHtml(site.name) + '</td><td style="word-break:break-all">' + escHtml(site.url) + (site.completedUrl ? '<div class="hint">完本页：' + escHtml(site.completedUrl) + '</div>' : '') + '</td><td>' + ((site.genres && site.genres.length) ? site.genres.map((g) => '<span class="pill">' + escHtml(g) + '</span>').join(' ') : '<span class="muted">任意题材</span>') + '</td><td><button type="button" class="small" data-custom-remove="' + escHtml(site.id) + '">移除</button></td></tr>').join('');
  customList.innerHTML = '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px"><thead><tr style="color:var(--muted);text-align:left"><th style="padding:6px 8px">名称</th><th style="padding:6px 8px">入口 / 完本页</th><th style="padding:6px 8px">适用题材</th><th style="padding:6px 8px">操作</th></tr></thead><tbody id="custom-site-rows">' + rows + '</tbody></table>';
}
const customAddBtn = document.getElementById('custom-site-add-btn');
if (customAddBtn) {
  customAddBtn.addEventListener('click', () => {
    const val = (id) => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const name = val('custom-site-name').slice(0, 20);
    const url = val('custom-site-url');
    const genres = val('custom-site-genres').split(/[,，、\\s]+/).map((g) => g.trim()).filter(Boolean).slice(0, 8);
    const completedUrl = val('custom-site-completed');
    const bookPattern = val('custom-site-book');
    const chapterPattern = val('custom-site-chapter');
    if (!name) { customMsg.textContent = '请填写网站名称。'; return; }
    const checkUrl = (value, label) => {
      try { const u = new URL(value); if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad'); return true; }
      catch (e) { customMsg.textContent = label + '格式不正确，需要以 http:// 或 https:// 开头。'; return false; }
    };
    if (!url || !checkUrl(url, '入口 URL')) { if (!url) customMsg.textContent = '请填写网站入口 URL。'; return; }
    if (completedUrl && !checkUrl(completedUrl, '完本分类页 URL')) return;
    if (customSites.length >= 10) { customMsg.textContent = '最多添加 10 个自定义网站。'; return; }
    try { if (bookPattern) new RegExp(bookPattern); if (chapterPattern) new RegExp(chapterPattern); }
    catch (e) { customMsg.textContent = '链接正则写法有误：' + (e && e.message ? e.message : e); return; }
    customSites.push({
      id: 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, url, genres, completedUrl, bookPattern, chapterPattern,
    });
    renderCustomSites();
    ['custom-site-name', 'custom-site-url', 'custom-site-genres', 'custom-site-completed', 'custom-site-book', 'custom-site-chapter'].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ''; });
    customMsg.textContent = '已添加「' + name + '」，请点击页面底部「保存设置」后生效。';
  });
}
if (customList) {
  customList.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-custom-remove]');
    if (!btn) return;
    const id = btn.getAttribute('data-custom-remove');
    customSites = customSites.filter((site) => site.id !== id);
    renderCustomSites();
    if (customMsg) customMsg.textContent = '已移除，请点击页面底部「保存设置」后生效。';
  });
}

const corpusMsg = document.getElementById('corpus-msg');
const linkMsg = document.getElementById('corpus-link-msg');
const webMsg = document.getElementById('corpus-web-msg');
async function corpusPost(payload) {
  const res = await fetch('/plugins/novel/corpus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data = {};
  try { data = await res.json(); } catch (error) { data = {}; }
  if (!data.ok) throw new Error(data.error || ('请求失败（HTTP ' + res.status + '）'));
  return data;
}

const fileInput = document.getElementById('corpus-file');
const textArea = document.getElementById('corpus-text');
const titleInput = document.getElementById('corpus-title');
if (fileInput) {
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      corpusMsg.textContent = '文件超过 2MB，请拆分后再上传。';
      fileInput.value = '';
      return;
    }
    corpusMsg.textContent = '正在读取文件…';
    try {
      const text = await file.text();
      textArea.value = text;
      if (titleInput && !titleInput.value.trim()) titleInput.value = file.name.replace(/\\.[^.]+$/, '').slice(0, 40);
      corpusMsg.textContent = '已读取「' + file.name + '」，共 ' + text.length + ' 字符，确认后点击「入库学习」。';
    } catch (error) {
      corpusMsg.textContent = '读取文件失败：' + (error && error.message ? error.message : error);
    }
  });
}

const addBtn = document.getElementById('corpus-add-btn');
if (addBtn) {
  addBtn.addEventListener('click', async () => {
    const rawText = textArea.value;
    if (rawText.trim().length < 20) { corpusMsg.textContent = '范文内容太短，至少 20 字。'; return; }
    addBtn.disabled = true;
    corpusMsg.textContent = '正在入库学习…';
    try {
      const data = await corpusPost({ action: 'add', title: titleInput.value.trim(), rawText, source: 'upload', onlyStyle: true, preference: 'none' });
      corpusMsg.textContent = '已入库《' + data.sample.title + '》：' + data.sample.chunks.length + ' 块，标签：' + (data.sample.tags.join('、') || '无');
      setTimeout(() => location.reload(), 700);
    } catch (error) {
      addBtn.disabled = false;
      corpusMsg.textContent = error.message;
    }
  });
}

const urlInput = document.getElementById('corpus-url');
const linkBtn = document.getElementById('corpus-link-btn');
if (linkBtn) {
  linkBtn.addEventListener('click', async () => {
    const url = urlInput.value.trim();
    if (!url) { linkMsg.textContent = '请先粘贴小说链接。'; return; }
    linkBtn.disabled = true;
    linkMsg.textContent = '正在抓取公开网页正文…';
    try {
      const data = await corpusPost({ action: 'addLink', url, onlyStyle: true, preference: 'none' });
      linkMsg.textContent = '已抓取并入库《' + data.sample.title + '》｜' + data.sample.chunks.length + ' 块' + (data.truncated ? '（来源较长，仅取前约 2.4 万字）' : '');
      setTimeout(() => location.reload(), 700);
    } catch (error) {
      linkBtn.disabled = false;
      linkMsg.textContent = error.message;
      setTimeout(() => location.reload(), 1500);
    }
  });
}

const queryInput = document.getElementById('corpus-query');
const limitSelect = document.getElementById('corpus-limit');
const onlyCompletedInput = document.getElementById('corpus-only-completed');
const wholeBookInput = document.getElementById('corpus-whole-book');
const webBtn = document.getElementById('corpus-web-btn');
if (webBtn) {
  webBtn.addEventListener('click', async () => {
    const query = queryInput.value.trim();
    if (query.length < 2) { webMsg.textContent = '请至少输入 2 个字的题材（如「都市」），或「书名 + 章节」。'; return; }
    const onlyCompleted = Boolean(onlyCompletedInput && onlyCompletedInput.checked);
    const wholeBook = Boolean(wholeBookInput && wholeBookInput.checked);
    webBtn.disabled = true;
    webMsg.textContent = wholeBook ? '正在连续读取整本（按下一章），可能需要较长时间…' : '正在抓取，可能需要十几秒…';
    try {
      const data = await corpusPost({ action: 'webSearch', query, limit: Number(limitSelect.value) || 3, onlyCompleted, wholeBook });
      if (data.mode === 'book' && data.book) {
        webMsg.textContent = '整本学习《' + data.book.title + '》（' + data.book.siteName + '）：本次读 ' + data.found + ' 章，入库 ' + data.added + ' 章；累计已读 ' + data.book.readChapters + ' 章、入库 ' + data.book.addedChapters + ' 章，' + (data.book.done ? '本书已读完。' : '进度已保存，再次点击继续。');
      } else if (data.mode === 'sites') {
        const used = (data.sites || []).filter((site) => site.added > 0).map((site) => site.name + ' ' + site.added + ' 章');
        webMsg.textContent = '按题材「' + (data.genreLabel || query) + '」' + (onlyCompleted ? '（仅完本）' : '') + '采集：成功入库 ' + data.added + ' 篇具体章节，尝试 ' + data.found + ' 个章节候选，跳过/失败 ' + data.failed + ' 条' + (used.length ? '（' + used.join('、') + '）' : '') + '。';
      } else {
        webMsg.textContent = '已检索 ' + data.found + ' 条候选，成功入库 ' + data.added + ' 篇章节，跳过/失败 ' + data.failed + ' 条。';
      }
      setTimeout(() => location.reload(), 1200);
    } catch (error) {
      webBtn.disabled = false;
      webMsg.textContent = error.message;
      setTimeout(() => location.reload(), 2000);
    }
  });
}

const worksRefresh = document.getElementById('works-refresh');
if (worksRefresh) {
  worksRefresh.addEventListener('click', () => location.reload());
}
document.querySelectorAll('details.chapter-detail').forEach((details) => {
  details.addEventListener('toggle', async () => {
    if (!details.open) return;
    const body = details.querySelector('.chapter-body');
    if (!body || body.getAttribute('data-loaded') === 'true') return;
    const workId = details.getAttribute('data-work-id');
    const chapterId = details.getAttribute('data-chapter-id');
    body.textContent = '正在加载正文…';
    try {
      const res = await fetch('/plugins/novel/chapter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read', workId, chapterId }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || '加载失败');
      body.textContent = data.chapter && data.chapter.body ? data.chapter.body : '（这一章还没有正文）';
      body.setAttribute('data-loaded', 'true');
    } catch (error) {
      body.textContent = '正文加载失败：' + (error && error.message ? error.message : error);
    }
  });
});

const sampleRows = document.getElementById('sample-rows');
if (sampleRows) {
  sampleRows.addEventListener('click', async (event) => {
    const btn = event.target.closest('button[data-sample-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-sample-action');
    const id = btn.getAttribute('data-id');
    if (action === 'remove' && !confirm('确定删除这条学习样本？')) return;
    btn.disabled = true;
    try {
      if (action === 'toggle') await corpusPost({ action: 'toggle', id, enabled: btn.getAttribute('data-next') === 'true' });
      else if (action === 'preference') await corpusPost({ action: 'preference', id, preference: btn.getAttribute('data-value') });
      else if (action === 'remove') await corpusPost({ action: 'remove', id });
      location.reload();
    } catch (error) {
      btn.disabled = false;
      corpusMsg.textContent = error.message;
    }
  });
}
</script>
</body></html>`;
}
