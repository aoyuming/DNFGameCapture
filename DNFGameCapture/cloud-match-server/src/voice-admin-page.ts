// Redesigned DNF 声音管理台 (unified dark-blue 100vh layout: 音色与固定台词 / 服务器音频库 / 主播额度与预算).
import { escapeAdminAttribute } from './admin-page.js';

export type VoiceAdminTab = 'voices' | 'library' | 'tts';

export function buildVoiceAdminPage(csrfToken: string, initialTab: VoiceAdminTab = 'voices'): string {
  const token = escapeAdminAttribute(csrfToken);
  const tab = escapeAdminAttribute(initialTab);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="dnf-admin-csrf" content="${token}">
  <meta name="dnf-voice-initial-tab" content="${tab}">
  <title>DNF 声音管理台</title>
  <link rel="stylesheet" href="/admin/voices/style.css">
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">🎙️</div>
        <div>
          <div class="brand-title-row">
            <h1>声音管理台</h1>
            <nav class="top-nav">
              <a href="/admin">管理首页</a>
              <a href="/admin/licenses">密钥管理</a>
              <a href="/admin/broadcasters">主播管理</a>
              <a href="/admin/library">公共库管理</a>
            </nav>
          </div>
          <div class="brand-sub">音色与固定播报台词 · 服务器自定义音频库 · 主播 TTS 额度与每日预算风控</div>
        </div>
      </div>
      <div class="top-actions">
        <div class="sync-pill"><span class="sync-dot" id="sync-dot"></span><span id="status-text" role="status">正在读取声音配置...</span></div>
        <button type="button" id="btn-open-jobs">📋 生成任务 <span class="mini-badge" id="jobs-badge">0</span></button>
        <button type="button" id="btn-refresh" class="primary">🔄 刷新</button>
      </div>
    </header>

    <div id="message" role="status" aria-live="polite" hidden></div>

    <section class="kpi-grid" aria-label="声音系统统计">
      <div class="kpi-card active-kpi" id="kpi-voices" role="button" tabindex="0">
        <div class="kpi-label"><span>音色库 · 已启用 / 总数</span><span class="pill pill-blue" id="kpi-voices-badge">台词</span></div>
        <div class="kpi-val c-blue" id="stat-voices">0 / 0</div>
        <div class="kpi-sub" id="stat-voices-sub">固定播报台词覆盖率：0 / 0</div>
      </div>
      <div class="kpi-card" id="kpi-library" role="button" tabindex="0">
        <div class="kpi-label"><span>服务器音频库 · 已发布</span><span class="pill pill-purple">客户端可见</span></div>
        <div class="kpi-val c-text" id="stat-library">0 / 0</div>
        <div class="kpi-sub" id="stat-library-sub">管理员累计生成 0 字（不计入主播额度）</div>
      </div>
      <div class="kpi-card" id="kpi-tts" role="button" tabindex="0">
        <div class="kpi-label"><span>今日 TTS 预算</span><span class="pill pill-ok" id="kpi-tts-badge">待检测</span></div>
        <div class="kpi-val c-ok" id="stat-tts-cost">-</div>
        <div class="kpi-bar-wrap"><div class="kpi-bar"><i id="stat-tts-bar"></i></div></div>
        <div class="kpi-sub" id="stat-tts-sub">北京时间 · 已合成 0 字</div>
      </div>
      <div class="kpi-card" id="kpi-cache" role="button" tabindex="0">
        <div class="kpi-label"><span>TTS 缓存 / 近期任务</span><span class="pill pill-blue" id="kpi-jobs-badge">空闲</span></div>
        <div class="kpi-val c-text" id="stat-cache">0 句</div>
        <div class="kpi-sub" id="stat-cache-sub">缓存复用 0 次 · 点击查看生成任务日志</div>
      </div>
    </section>

    <div class="mode-bar">
      <div class="mode-tabs" role="tablist">
        <button type="button" class="mode-tab active" id="tab-voices" role="tab" aria-selected="true">
          🎤 音色与固定台词 <span class="tab-badge" id="tab-voices-count">0</span>
        </button>
        <button type="button" class="mode-tab" id="tab-library" role="tab" aria-selected="false">
          🎵 服务器音频库 <span class="tab-badge" id="tab-library-count">0</span>
        </button>
        <button type="button" class="mode-tab" id="tab-tts" role="tab" aria-selected="false">
          ⚡ 主播额度与预算 <span class="tab-badge" id="tab-tts-count">0</span>
        </button>
      </div>
      <div class="mode-right" id="toolbar-voices">
        <span class="hint-chip">客户端仅下载缓存，绝不触发付费生成</span>
        <button type="button" id="btn-voice-new" class="primary">＋ 新音色</button>
      </div>
      <div class="mode-right" id="toolbar-library" hidden>
        <span class="hint-chip">管理员生成与上传不计入主播额度和每日 5 元预算</span>
      </div>
      <div class="mode-right" id="toolbar-tts" hidden>
        <button type="button" id="btn-open-tts-recent">📅 14 天账单</button>
        <button type="button" id="btn-open-tts-audit">📜 全局审计记录</button>
      </div>
    </div>

    <!-- Tab 1：音色与固定台词 -->
    <main class="workspace ws-voices" id="view-voices">
      <section class="panel" aria-label="音色目录">
        <div class="panel-head">
          <div class="panel-title">音色目录 <span class="panel-sub" id="voice-list-meta">0 个</span></div>
          <select id="voice-filter" class="compact-select" aria-label="筛选音色">
            <option value="all">全部音色</option>
            <option value="enabled">仅已启用</option>
            <option value="tts">豆包 TTS</option>
            <option value="custom">自定义音频</option>
          </select>
        </div>
        <div class="search-bar">
          <input id="voice-search" type="search" placeholder="搜索音色名称或标识...">
        </div>
        <div class="scroll-list" id="voice-list"></div>
      </section>

      <section class="panel" aria-label="音色详情与固定播报台词">
        <div class="panel-head">
          <div class="panel-title" id="voice-detail-title">固定播报台词</div>
          <div class="head-actions">
            <button type="button" id="btn-voice-edit" disabled>✏️ 编辑音色配置</button>
            <button type="button" id="btn-voice-generate-missing" class="primary" disabled>✨ 生成缺失音频（收费）</button>
          </div>
        </div>
        <div id="voice-banner-slot" class="banner-slot"></div>
        <div class="filter-strip" id="clip-filter-strip">
          <div class="cat-pills" id="clip-cat-pills"></div>
          <div class="filter-right">
            <label class="checkbox-line"><input type="checkbox" id="clip-only-missing"> 仅看缺失</label>
            <input id="clip-search" class="compact-search" type="search" placeholder="搜索台词或 Key...">
          </div>
        </div>
        <div class="table-wrap" id="clips-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:28%">台词内容</th>
                <th style="width:16%">分类 / Key</th>
                <th style="width:24%">音频状态 / 来源</th>
                <th style="width:32%">操作</th>
              </tr>
            </thead>
            <tbody id="clips-body"></tbody>
          </table>
        </div>
      </section>
    </main>

    <!-- Tab 2：服务器音频库（发布给客户端） -->
    <main class="workspace ws-library" id="view-library" hidden>
      <section class="panel" aria-label="音频创作与上传">
        <div class="panel-head">
          <div class="panel-title">新增音频到服务器库</div>
          <div class="seg-tabs">
            <button type="button" class="seg-tab active" id="create-mode-tts">✨ TTS 生成</button>
            <button type="button" class="seg-tab" id="create-mode-upload">📤 上传 WAV</button>
          </div>
        </div>
        <div class="editor-body">
          <div class="info-callout">
            发布后，客户端在「声音管理 → 自定义语音 → 服务器音频库」即可看到、试听并下载使用。<br>
            管理员生成调用付费 TTS，但<strong>不计入主播额度和每日 5 元预算</strong>。
          </div>

          <form id="lib-tts-form" class="stack-form">
            <label class="field">
              <span>选择 TTS 音色</span>
              <select id="lib-voice" required></select>
            </label>
            <label class="field">
              <div class="field-label-row">
                <span>播报文字</span>
                <span class="char-counter" id="lib-char-count">0 / 200</span>
              </div>
              <textarea id="lib-text" maxlength="200" rows="4" required placeholder="例如：欢迎来到今晚的 DNF 决斗赛！"></textarea>
            </label>
            <label class="field">
              <span>客户端显示名称（留空则自动取文字）</span>
              <input id="lib-tts-title" maxlength="30" placeholder="最多 30 字，不含特殊文件名字符">
            </label>
            <button type="submit" class="primary full-btn" id="btn-lib-generate">✨ 生成并发布（收费）</button>
          </form>

          <form id="lib-upload-form" class="stack-form" hidden>
            <div class="dropzone" id="lib-dropzone" role="button" tabindex="0">
              <div class="dropzone-icon">📁</div>
              <div class="dropzone-title" id="lib-drop-title">点击选择或拖拽 WAV 文件到此处</div>
              <div class="dropzone-sub">仅支持 PCM WAV · 时长 ≤ 30 秒 · 大小 ≤ 8 MB</div>
              <input id="lib-file" type="file" accept=".wav,audio/wav" hidden>
            </div>
            <label class="field">
              <span>客户端显示名称（留空默认取文件名）</span>
              <input id="lib-upload-title" maxlength="30" placeholder="例如：开场欢呼音效">
            </label>
            <button type="submit" class="primary full-btn" id="btn-lib-upload">📤 上传并发布</button>
          </form>
        </div>
      </section>

      <section class="panel" aria-label="服务器音频库列表">
        <div class="panel-head">
          <div class="panel-title">已入库音频 <span class="panel-sub" id="lib-list-meta">0 条</span></div>
          <div class="head-actions">
            <select id="lib-status-filter" class="compact-select" aria-label="发布状态">
              <option value="all">全部状态</option>
              <option value="published">仅已发布</option>
              <option value="unpublished">仅未发布</option>
            </select>
            <select id="lib-source-filter" class="compact-select" aria-label="来源筛选">
              <option value="all">全部来源</option>
              <option value="tts">TTS 生成</option>
              <option value="upload">WAV 上传</option>
            </select>
            <input id="lib-search" class="compact-search" type="search" placeholder="搜索名称、文字或音色...">
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:22%">显示名称</th>
                <th style="width:34%">台词文字 / 音色</th>
                <th style="width:10%">大小</th>
                <th style="width:11%">状态</th>
                <th style="width:23%">操作</th>
              </tr>
            </thead>
            <tbody id="lib-body"></tbody>
          </table>
        </div>
      </section>
    </main>

    <!-- Tab 3：主播额度与预算（整合原 /admin/tts） -->
    <main class="workspace ws-tts" id="view-tts" hidden>
      <section class="panel tts-settings-panel" aria-label="全局 TTS 预算与默认额度">
        <form id="tts-settings-form" class="tts-settings-bar">
          <label class="checkbox-line tts-master-toggle">
            <input id="tts-set-enabled" type="checkbox">
            <span><strong>允许主播生成语音</strong>（总开关）</span>
          </label>
          <label class="inline-field">
            <span>每日总预算（元 ≤ <b id="tts-hard-budget">5</b>）</span>
            <input id="tts-set-budget" type="number" min="0" max="5" step="0.1" required>
          </label>
          <label class="inline-field">
            <span>默认每日字数</span>
            <input id="tts-set-daily" type="number" min="0" max="1000000" step="1" required>
          </label>
          <label class="inline-field">
            <span>默认每月字数</span>
            <input id="tts-set-monthly" type="number" min="0" max="10000000" step="1" required>
          </label>
          <button type="submit" class="primary" id="btn-tts-save-settings">💾 保存全局设置</button>
        </form>
        <div class="tts-rule-hint" id="tts-rule-hint">
          单句最多 <b id="tts-max-chars">30</b> 字，每卡每分钟最多真正合成 <b id="tts-per-min">4</b> 句；全局缓存命中免费不扣额度；额外额度在日/月额度用完后扣减，但绝不突破每日总预算。
        </div>
      </section>

      <section class="panel tts-table-panel" aria-label="卡密与主播额度列表">
        <div class="panel-head">
          <div class="panel-title">卡密 / 主播额度 <span class="panel-sub" id="tts-license-count">0 条</span></div>
          <div class="head-actions">
            <label class="checkbox-line"><input id="tts-only-used" type="checkbox"> 仅看本月用过 / 单独配置</label>
            <input id="tts-search" class="compact-search" type="search" placeholder="搜索主播、备注、设备或编号...">
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:17%">卡密编号 / 备注</th>
                <th style="width:17%">主播 / 绑定设备</th>
                <th style="width:17%">今日用量</th>
                <th style="width:17%">本月用量</th>
                <th style="width:9%">额外额度</th>
                <th style="width:8%">状态</th>
                <th style="width:15%">管理</th>
              </tr>
            </thead>
            <tbody id="tts-license-body"></tbody>
          </table>
        </div>
      </section>
    </main>
  </div>

  <!-- 隐藏的固定台词 WAV 文件选择器 -->
  <input type="file" id="clip-upload-input" accept=".wav,audio/wav" hidden>

  <!-- 弹窗 1：新建 / 编辑音色 -->
  <dialog id="voice-dialog">
    <form id="voice-form" class="dlg-shell">
      <div class="dlg-head">
        <h2 id="voice-dlg-title">新建音色</h2>
        <button type="button" class="ghost sm" id="btn-voice-dlg-x">✕</button>
      </div>
      <div class="dlg-body">
        <div class="form-grid-2">
          <label class="field">
            <span>内部标识（创建后不可改）</span>
            <input id="vf-id" required pattern="[a-z0-9][a-z0-9-]{0,63}" maxlength="64" placeholder="例如：my-voice">
          </label>
          <label class="field">
            <span>显示名称</span>
            <input id="vf-label" required maxlength="80" placeholder="例如：热血解说女声">
          </label>
          <label class="field">
            <span>音色类型</span>
            <select id="vf-kind">
              <option value="tts">豆包 TTS（支持在线生成）</option>
              <option value="custom">自定义音频（仅手动上传 WAV）</option>
            </select>
          </label>
          <label class="field" id="vf-resource-wrap">
            <span>豆包模型资源</span>
            <select id="vf-resource">
              <option value="seed-tts-2.0">seed-tts-2.0</option>
              <option value="seed-tts-1.0">seed-tts-1.0</option>
            </select>
          </label>
        </div>
        <label class="field" id="vf-speaker-wrap">
          <span>豆包音色 Speaker ID</span>
          <input id="vf-speaker" maxlength="128" placeholder="例如：zh_female_jiaochuannv_uranus_bigtts">
        </label>
        <label class="checkbox-line">
          <input id="vf-enabled" type="checkbox" checked>
          <span>对客户端可见（启用后主播客户端将自动同步该音色）</span>
        </label>
      </div>
      <div class="dlg-foot">
        <button type="button" id="btn-voice-dlg-cancel">取消</button>
        <button type="submit" class="primary" id="btn-voice-dlg-save">💾 保存音色</button>
      </div>
    </form>
  </dialog>

  <!-- 弹窗 2：最近生成任务日志 -->
  <dialog id="jobs-dialog" class="dlg-wide">
    <div class="dlg-shell">
      <div class="dlg-head">
        <h2>📋 最近固定台词生成任务</h2>
        <button type="button" class="ghost sm" id="btn-jobs-x">✕</button>
      </div>
      <div class="dlg-body">
        <div class="info-callout">
          API 密钥仅从服务器环境变量读取，绝不发给浏览器。失败或中断的任务不会自动重试，避免重复扣费。
        </div>
        <div class="dlg-scroll-table">
          <table class="data-table">
            <thead>
              <tr>
                <th style="width:22%">音色</th>
                <th style="width:24%">台词 Key</th>
                <th style="width:14%">状态</th>
                <th style="width:40%">说明 / 错误</th>
              </tr>
            </thead>
            <tbody id="jobs-body"></tbody>
          </table>
        </div>
      </div>
      <div class="dlg-foot">
        <button type="button" id="btn-jobs-refresh">🔄 刷新任务</button>
        <button type="button" class="primary" id="btn-jobs-close">关闭</button>
      </div>
    </div>
  </dialog>

  <!-- 弹窗 3：服务器音频库条目改名 -->
  <dialog id="lib-rename-dialog">
    <form id="lib-rename-form" class="dlg-shell">
      <div class="dlg-head">
        <h2>✏️ 修改音频显示名称</h2>
        <button type="button" class="ghost sm" id="btn-rename-x">✕</button>
      </div>
      <div class="dlg-body">
        <p class="dlg-sub" id="lib-rename-sub"></p>
        <label class="field">
          <span>新的显示名称（最多 30 字，客户端可见）</span>
          <input id="lib-rename-input" required maxlength="30">
        </label>
      </div>
      <div class="dlg-foot">
        <button type="button" id="btn-rename-cancel">取消</button>
        <button type="submit" class="primary">确认改名</button>
      </div>
    </form>
  </dialog>

  <!-- 弹窗 4：最近 14 天花费 / 全局审计记录 -->
  <dialog id="tts-history-dialog" class="dlg-wide">
    <div class="dlg-shell">
      <div class="dlg-head">
        <h2 id="tts-history-title">📅 最近 14 天 TTS 合成统计</h2>
        <button type="button" class="ghost sm" id="btn-tts-hist-x">✕</button>
      </div>
      <div class="dlg-body">
        <div class="dlg-tabs">
          <button type="button" class="seg-tab active" id="hist-tab-recent">📅 最近 14 天花费</button>
          <button type="button" class="seg-tab" id="hist-tab-audit">📜 全局额度审计</button>
        </div>
        <div id="hist-pane-recent" class="dlg-scroll-table">
          <table class="data-table">
            <thead><tr><th>日期（北京时间）</th><th>合成字数</th><th>预估花费</th><th>合成次数</th></tr></thead>
            <tbody id="tts-recent-body"></tbody>
          </table>
        </div>
        <div id="hist-pane-audit" class="dlg-scroll-list" hidden></div>
      </div>
      <div class="dlg-foot">
        <button type="button" class="primary" id="btn-tts-hist-close">关闭</button>
      </div>
    </div>
  </dialog>

  <!-- 弹窗 5：卡密额度设置 / 加额度 / 单卡审计 -->
  <dialog id="tts-license-dialog">
    <form id="tts-lic-form" class="dlg-shell">
      <div class="dlg-head">
        <h2 id="tts-lic-title">设置额度</h2>
        <button type="button" class="ghost sm" id="btn-tts-lic-x">✕</button>
      </div>
      <div class="dlg-body">
        <p class="dlg-sub" id="tts-lic-sub"></p>
        <div id="tts-lic-error" class="inline-error" role="alert" hidden></div>

        <div id="tts-pane-quota" class="stack-form" hidden>
          <label class="field">
            <span>每日字数上限（留空 = 跟随全局默认 <b class="dflt-day">0</b>）</span>
            <input id="q-daily" type="number" min="0" max="1000000" step="1">
          </label>
          <label class="field">
            <span>每月字数上限（留空 = 跟随全局默认 <b class="dflt-month">0</b>）</span>
            <input id="q-monthly" type="number" min="0" max="10000000" step="1">
          </label>
          <label class="checkbox-line">
            <input id="q-disabled" type="checkbox">
            <span>禁止该卡密生成语音（连缓存复用一并禁止）</span>
          </label>
          <label class="field">
            <span>备注</span>
            <input id="q-note" maxlength="200" autocomplete="off" placeholder="选填，记录特批原因">
          </label>
        </div>

        <div id="tts-pane-bonus" class="stack-form" hidden>
          <div class="quick-btn-row">
            <button type="button" data-add="500">+500 字</button>
            <button type="button" data-add="2000">+2000 字</button>
            <button type="button" data-add="10000">+10000 字</button>
          </div>
          <label class="field">
            <span>增减额外额度（字，填负数可扣减）</span>
            <input id="b-delta" type="number" min="-10000000" max="10000000" step="1">
          </label>
          <label class="field">
            <span>备注（例如：赞助 / 活动补偿）</span>
            <input id="b-note" maxlength="200" autocomplete="off">
          </label>
        </div>

        <div id="tts-pane-audit" class="dlg-scroll-list" hidden></div>
      </div>
      <div class="dlg-foot">
        <button type="button" id="btn-tts-lic-cancel">关闭</button>
        <button type="submit" class="primary" id="btn-tts-lic-submit">确认保存</button>
      </div>
    </form>
  </dialog>

  <script src="/admin/voices/app.js" defer></script>
</body>
</html>`;
}

export const VOICE_ADMIN_CSS = String.raw`
:root {
  color-scheme: dark;
  --bg: #0b0f17;
  --panel: #111723;
  --panel-2: #172031;
  --panel-hover: #1c273b;
  --input-bg: #0c111b;
  --line: #232f45;
  --line-strong: #324360;
  --text: #e8eef8;
  --muted: #8b9bb4;
  --faint: #63738d;
  --accent: #3b82f6;
  --accent-soft: rgba(59, 130, 246, 0.16);
  --ok: #22c55e;
  --ok-soft: rgba(34, 197, 94, 0.14);
  --warn: #f59e0b;
  --warn-soft: rgba(245, 158, 11, 0.15);
  --danger: #ef4444;
  --danger-soft: rgba(239, 68, 68, 0.14);
  --purple: #a855f7;
  --purple-soft: rgba(168, 85, 247, 0.15);
}
* { box-sizing: border-box; letter-spacing: 0; }
html, body {
  height: 100%; margin: 0; overflow: hidden;
  background: var(--bg); color: var(--text);
  font: 13.5px/1.45 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
}
button, input, select, textarea { font: inherit; color: inherit; min-width: 0; }
button {
  border: 1px solid var(--line-strong); background: var(--panel-2); color: var(--text);
  border-radius: 7px; padding: 6px 11px; cursor: pointer; font-weight: 600; font-size: 12.5px;
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  transition: all .14s ease; white-space: nowrap;
}
button:hover:not(:disabled) { border-color: var(--accent); background: var(--panel-hover); }
button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
button.primary:hover:not(:disabled) { background: #2563eb; border-color: #2563eb; }
button.ok { background: var(--ok-soft); border-color: rgba(34, 197, 94, .45); color: #86efac; }
button.ok:hover:not(:disabled) { background: rgba(34, 197, 94, .24); }
button.danger { background: var(--danger-soft); border-color: rgba(239, 68, 68, .42); color: #fca5a5; }
button.danger:hover:not(:disabled) { background: rgba(239, 68, 68, .24); }
button.ghost { background: transparent; border-color: var(--line); color: var(--muted); }
button.ghost:hover:not(:disabled) { color: var(--text); border-color: var(--line-strong); background: var(--panel-2); }
button.playing { background: var(--ok-soft); border-color: var(--ok); color: #86efac; }
button.sm { padding: 4px 9px; font-size: 12px; border-radius: 6px; }
button.full-btn { width: 100%; padding: 9px 14px; font-size: 13px; }
button:disabled { opacity: .45; cursor: not-allowed; }
input, select, textarea {
  width: 100%; border: 1px solid var(--line); background: var(--input-bg); color: var(--text);
  border-radius: 7px; padding: 6px 10px; outline: none; font-size: 13px;
}
input[readonly] { opacity: .65; cursor: not-allowed; }
textarea { resize: vertical; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
input:focus, select:focus, textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }
::-webkit-scrollbar { width: 7px; height: 7px; }
::-webkit-scrollbar-thumb { background: #2a3852; border-radius: 99px; }
::-webkit-scrollbar-track { background: transparent; }

.app-shell {
  height: 100vh; max-width: 1760px; margin: 0 auto; padding: 12px 18px 14px;
  display: flex; flex-direction: column; gap: 11px; overflow: hidden;
}

/* 顶部栏 */
.topbar { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-shrink: 0; }
.brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.brand-badge {
  width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center;
  background: linear-gradient(135deg, #2563eb, #a855f7); font-size: 16px; color: #fff; flex-shrink: 0;
}
.brand-title-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.brand h1 { margin: 0; font-size: 19px; font-weight: 700; }
.top-nav { display: flex; align-items: center; gap: 12px; font-size: 12.5px; }
.top-nav a { color: var(--muted); text-decoration: none; padding: 2px 4px; border-radius: 5px; }
.top-nav a:hover { color: var(--text); }
.brand-sub { color: var(--muted); font-size: 12px; margin-top: 2px; }
.top-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; }
.sync-pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px;
  border-radius: 999px; border: 1px solid var(--line); background: var(--panel); color: var(--muted); font-size: 12px;
}
.sync-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 8px var(--ok); flex-shrink: 0; }
.sync-dot.busy { background: var(--warn); box-shadow: 0 0 8px var(--warn); }
.mini-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 17px;
  padding: 0 5px; border-radius: 999px; font-size: 11px; background: rgba(255,255,255,.12);
}

/* 浮动提示条 */
#message {
  position: fixed; right: 20px; bottom: 20px; max-width: min(560px, calc(100vw - 40px));
  max-height: 180px; overflow: auto; padding: 10px 15px; border-radius: 9px;
  border: 1px solid var(--accent); background: #13223e; color: #eff6ff;
  z-index: 90; font-size: 12.5px; font-weight: 600; line-height: 1.55;
  box-shadow: 0 12px 32px rgba(0, 0, 0, .55); cursor: pointer;
}
#message.error { border-color: var(--danger); background: #3b131b; color: #ffe4e6; }

/* 徽章 */
.pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
  border-radius: 999px; font-size: 11px; font-weight: 700; white-space: nowrap;
}
.pill-blue { background: var(--accent-soft); color: #93c5fd; }
.pill-ok { background: var(--ok-soft); color: #86efac; }
.pill-warn { background: var(--warn-soft); color: #fcd34d; }
.pill-danger { background: var(--danger-soft); color: #fca5a5; }
.pill-purple { background: var(--purple-soft); color: #d8b4fe; }
.pill-muted { background: rgba(139, 155, 180, .14); color: var(--muted); }

/* 4张 KPI 卡 */
.kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; flex-shrink: 0; }
.kpi-card {
  background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 11px 14px;
  cursor: pointer; transition: border-color .15s, background .15s;
}
.kpi-card:hover { border-color: var(--line-strong); background: #141c2b; }
.kpi-card.active-kpi { border-color: var(--accent); box-shadow: inset 0 0 0 1px rgba(59, 130, 246, .35); }
.kpi-label { color: var(--muted); font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.kpi-val { font-size: 23px; font-weight: 800; margin-top: 4px; line-height: 1.15; }
.kpi-val.c-blue { color: #60a5fa; }
.kpi-val.c-ok { color: #4ade80; }
.kpi-val.c-warn { color: #fbbf24; }
.kpi-val.c-danger { color: #f87171; }
.kpi-val.c-text { color: var(--text); }
.kpi-sub { color: var(--faint); font-size: 11.5px; margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kpi-bar-wrap { margin-top: 5px; }
.kpi-bar { height: 5px; border-radius: 99px; background: #1d283d; overflow: hidden; }
.kpi-bar i { display: block; height: 100%; width: 0; background: var(--ok); transition: width .25s ease; }
.kpi-bar i.warn { background: var(--warn); }
.kpi-bar i.full { background: var(--danger); }

/* 模式切换条 */
.mode-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
  background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 7px 10px;
}
.mode-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mode-tab {
  border: 1px solid transparent; background: transparent; color: var(--muted);
  padding: 6px 13px; border-radius: 7px; font-size: 13px; font-weight: 700;
}
.mode-tab:hover:not(:disabled) { color: var(--text); background: var(--panel-2); border-color: transparent; }
.mode-tab.active { background: var(--accent); color: #fff; border-color: var(--accent); }
.tab-badge {
  display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 18px;
  padding: 0 6px; border-radius: 999px; font-size: 11px; font-weight: 700;
  background: rgba(255, 255, 255, .14); color: inherit;
}
.mode-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.hint-chip { font-size: 12px; color: var(--muted); padding: 3px 9px; border-radius: 999px; background: var(--panel-2); border: 1px solid var(--line); }

/* 主工作区容器 */
.workspace { flex: 1; min-height: 0; display: grid; gap: 12px; }
.ws-voices { grid-template-columns: 310px minmax(0, 1fr); }
.ws-library { grid-template-columns: 370px minmax(0, 1fr); }
.ws-tts { display: flex; flex-direction: column; gap: 11px; }

.panel {
  background: var(--panel); border: 1px solid var(--line); border-radius: 11px;
  display: flex; flex-direction: column; min-height: 0; overflow: hidden;
}
.panel-head {
  padding: 10px 14px; border-bottom: 1px solid var(--line); min-height: 48px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-shrink: 0;
}
.panel-title { font-size: 14px; font-weight: 700; display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
.panel-sub { color: var(--muted); font-size: 12px; font-weight: 400; }
.head-actions { display: flex; align-items: center; gap: 7px; flex-shrink: 0; flex-wrap: wrap; }
.compact-select { width: auto; padding: 4px 8px; font-size: 12px; flex-shrink: 0; }
.compact-search { width: 210px; padding: 5px 9px; font-size: 12.5px; }
.checkbox-line { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); cursor: pointer; white-space: nowrap; }
.checkbox-line input { width: 15px; height: 15px; margin: 0; accent-color: var(--accent); flex-shrink: 0; }
.search-bar { padding: 9px 12px; border-bottom: 1px solid var(--line); display: flex; gap: 7px; flex-shrink: 0; }
.scroll-list {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 8px; display: flex; flex-direction: column; gap: 7px;
}
.editor-body {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 14px 16px; display: flex; flex-direction: column; gap: 14px;
}

/* 左侧音色卡片 */
.voice-card {
  width: 100%; text-align: left; display: flex; flex-direction: column; gap: 7px;
  padding: 10px 12px; border-radius: 9px; border: 1px solid var(--line); background: var(--panel-2);
  font-weight: 400; white-space: normal;
}
.voice-card:hover { border-color: var(--line-strong); background: var(--panel-hover); }
.voice-card.active { border-color: var(--accent); background: rgba(59, 130, 246, .13); }
.vcard-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.vcard-name { font-weight: 700; font-size: 13.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vcard-meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 11.5px; color: var(--muted); width: 100%; }
.vcard-id { font-family: Consolas, monospace; font-size: 11px; color: var(--faint); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vcard-progress { width: 100%; height: 4px; border-radius: 99px; background: #0f1624; overflow: hidden; }
.vcard-progress i { display: block; height: 100%; background: var(--accent); border-radius: 99px; }
.vcard-progress i.done { background: var(--ok); }

/* 右栏顶部紧凑音色横幅 */
.banner-slot { padding: 11px 14px 0; flex-shrink: 0; }
.voice-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 10px 14px; border-radius: 9px; border: 1px solid var(--line); background: var(--panel-2);
}
.vban-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
.vban-avatar {
  width: 38px; height: 38px; border-radius: 9px; display: grid; place-items: center; flex-shrink: 0;
  background: linear-gradient(135deg, #2563eb, #6366f1); font-size: 17px; font-weight: 800; color: #fff;
}
.vban-title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vban-sub { font-size: 11.5px; color: var(--muted); font-family: Consolas, monospace; margin-top: 2px; word-break: break-all; }
.vban-right { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--muted); }

/* 分类筛选条 */
.filter-strip {
  padding: 10px 14px; border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; flex-shrink: 0;
}
.cat-pills { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.cat-pill {
  padding: 4px 10px; border-radius: 999px; border: 1px solid var(--line); background: transparent;
  color: var(--muted); font-size: 12px; font-weight: 600;
}
.cat-pill:hover { color: var(--text); border-color: var(--line-strong); background: var(--panel-2); }
.cat-pill.active { background: var(--accent-soft); border-color: var(--accent); color: #93c5fd; }
.filter-right { display: flex; align-items: center; gap: 10px; }

/* 通用数据表格（内部滚动 + 粘性表头） */
.table-wrap { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; text-align: left; }
.data-table thead th {
  position: sticky; top: 0; z-index: 2;
  background: #141c2c; color: var(--muted); font-weight: 600; font-size: 12px;
  padding: 9px 13px; border-bottom: 1px solid var(--line); white-space: nowrap;
}
.data-table tbody td {
  padding: 9px 13px; border-bottom: 1px solid rgba(35, 47, 69, .65); vertical-align: middle;
  overflow-wrap: anywhere;
}
.data-table tbody tr:hover { background: rgba(28, 39, 59, .55); }
.cell-title { font-weight: 700; color: var(--text); }
.cell-mono { font-family: Consolas, monospace; font-size: 11.5px; color: var(--muted); }
.cell-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
.row-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

/* Tab 2 音频创作区 */
.seg-tabs { display: inline-flex; padding: 3px; border-radius: 8px; background: var(--input-bg); border: 1px solid var(--line); gap: 3px; }
.seg-tab { border: none; background: transparent; color: var(--muted); padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 600; }
.seg-tab.active { background: var(--accent); color: #fff; }
.info-callout {
  padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(59, 130, 246, .3);
  background: rgba(59, 130, 246, .08); color: #cbd5e1; font-size: 12px; line-height: 1.6;
}
.stack-form { display: flex; flex-direction: column; gap: 12px; }
.field { display: flex; flex-direction: column; gap: 5px; }
.field > span, .field-label-row { font-size: 12px; color: var(--muted); font-weight: 600; }
.field-label-row { display: flex; align-items: center; justify-content: space-between; }
.char-counter { font-family: Consolas, monospace; font-size: 11.5px; color: var(--faint); }
.char-counter.warn { color: var(--warn); }
.dropzone {
  border: 1.5px dashed var(--line-strong); border-radius: 10px; padding: 24px 14px;
  text-align: center; cursor: pointer; background: var(--input-bg); transition: all .15s;
}
.dropzone:hover, .dropzone.dragover { border-color: var(--accent); background: rgba(59, 130, 246, .08); }
.dropzone-icon { font-size: 26px; margin-bottom: 6px; }
.dropzone-title { font-size: 13px; font-weight: 700; color: var(--text); }
.dropzone-sub { font-size: 11.5px; color: var(--muted); margin-top: 4px; }

/* Tab 3 TTS 额度设置条 */
.tts-settings-panel { flex-shrink: 0; padding: 12px 14px; gap: 8px; }
.tts-settings-bar {
  display: grid; grid-template-columns: auto repeat(3, minmax(140px, 1fr)) auto;
  gap: 12px; align-items: end;
}
.tts-master-toggle { padding: 7px 10px; border-radius: 7px; border: 1px solid var(--line); background: var(--panel-2); color: var(--text); }
.inline-field { display: flex; flex-direction: column; gap: 4px; }
.inline-field > span { font-size: 11.5px; color: var(--muted); }
.tts-rule-hint { font-size: 12px; color: var(--muted); line-height: 1.5; }
.tts-table-panel { flex: 1; min-height: 0; }
.usage-bar-box { display: flex; flex-direction: column; gap: 4px; }
.usage-nums { font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.usage-nums.over { color: #f87171; }
.usage-nums.custom { color: #fbbf24; }
.usage-bar { width: 100%; max-width: 150px; height: 5px; border-radius: 99px; background: #1d283d; overflow: hidden; }
.usage-bar i { display: block; height: 100%; background: var(--accent); }
.usage-bar i.warn { background: var(--warn); }
.usage-bar i.full { background: var(--danger); }

/* 弹窗统一深蓝风格 */
dialog {
  width: min(560px, 94vw); max-height: 86vh; padding: 0; margin: auto;
  border: 1px solid var(--line-strong); border-radius: 12px;
  background: var(--panel); color: var(--text); box-shadow: 0 24px 64px rgba(0, 0, 0, .65);
  overflow: hidden;
}
dialog.dlg-wide { width: min(820px, 95vw); }
dialog::backdrop { background: rgba(5, 8, 15, .72); backdrop-filter: blur(3px); }
.dlg-shell { display: flex; flex-direction: column; max-height: 86vh; }
.dlg-head {
  padding: 13px 16px; border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.dlg-head h2 { margin: 0; font-size: 15.5px; font-weight: 700; }
.dlg-body { padding: 15px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
.dlg-foot {
  padding: 11px 16px; border-top: 1px solid var(--line); background: #0e1420;
  display: flex; justify-content: flex-end; gap: 8px;
}
.dlg-sub { margin: 0; font-size: 12.5px; color: var(--muted); }
.form-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.dlg-tabs { display: flex; gap: 6px; }
.dlg-scroll-table { max-height: 420px; overflow: auto; border: 1px solid var(--line); border-radius: 8px; }
.dlg-scroll-list { max-height: 400px; overflow: auto; display: flex; flex-direction: column; gap: 7px; }
.audit-row {
  padding: 9px 11px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel-2);
  display: flex; flex-direction: column; gap: 4px;
}
.audit-row-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
.audit-row-detail { font-family: Consolas, monospace; font-size: 11.5px; color: var(--muted); word-break: break-all; }
.quick-btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
.inline-error {
  padding: 8px 11px; border-radius: 7px; border: 1px solid var(--danger);
  background: var(--danger-soft); color: #fecaca; font-size: 12.5px;
}
.empty-state { padding: 34px 16px; text-align: center; color: var(--muted); font-size: 13px; }

@media (max-width: 1120px) {
  html, body { overflow: auto; height: auto; }
  .app-shell { height: auto; overflow: visible; }
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ws-voices, .ws-library { grid-template-columns: 1fr; }
  .tts-settings-bar { grid-template-columns: 1fr 1fr; }
}
`;

export const VOICE_ADMIN_JS = String.raw`'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const csrf = document.querySelector('meta[name="dnf-admin-csrf"]')?.content || '';
  const initialTabMeta = document.querySelector('meta[name="dnf-voice-initial-tab"]')?.content || 'voices';

  const ERROR_MESSAGES = {
    invalid_csrf: '安全令牌已失效，请刷新页面后重试。',
    invalid_request: '请求参数无效，请检查输入内容。',
    invalid_voice_request: '音色配置格式无效，请检查标识（仅小写字母/数字/短横线）和豆包 Speaker ID。',
    reserved_voice_id: '该内部标识为系统保留名称（auto / windows），请换一个。',
    voice_exists: '该内部标识已存在，请更换。',
    voice_not_found: '音色不存在。',
    voice_busy: '该音色当前有生成任务正在执行，请稍后再试。',
    voice_limit: '音色数量已达上限（256 个）。',
    custom_voice_upload_only: '自定义类型音色仅支持手动上传 WAV，无法在线 TTS 生成。',
    speaker_required: '豆包 TTS 音色必须填写 Speaker ID。',
    unknown_phrase: '未知的固定播报台词 Key。',
    tts_not_configured: '服务器尚未配置火山引擎 TTS 环境变量（DOUBAO_TTS_API_KEY / DOUBAO_TTS_APP_KEY），无法在线生成（仍可手动上传 WAV）。',
    voice_not_tts: '所选音色不是豆包 TTS 音色。',
    text_too_long: '文字超过 200 字上限。',
    text_invalid_chars: '文字包含不支持的字符（如表情或控制字符）。',
    empty_text: '请输入播报文字。',
    library_full: '服务器音频库已满（500 条），请先删除不需要的音频。',
    library_item_not_found: '该音频条目不存在或已被删除。',
    invalid_title: '名称无效或包含非法字符（\\ / : * ? " < > |）。',
    invalid_wav: '不是有效的 WAV 文件。',
    pcm_wav_required: '仅支持标准 PCM 编码的 WAV 文件（8-48kHz，8/16 位，1-2 声道）。',
    wav_max_30_seconds: 'WAV 音频时长不能超过 30 秒。',
    voice_storage_limit: '服务器音频存储空间已满（1GB 上限）。',
    tts_provider_error: '火山引擎 TTS 服务返回错误，请稍后重试。',
    tts_request_failed: '连接火山引擎 TTS 服务失败。',
    tts_incomplete: 'TTS 返回流不完整。',
    interrupted_no_auto_retry: '服务重启中断，未自动重试以免重复扣费',
    generation_failed_no_auto_retry: '生成失败，未自动重试',
    license_not_found: '未找到对应卡密。',
    internal_error: '服务器内部错误。',
  };

  let activeTab = ['voices', 'library', 'tts'].includes(initialTabMeta) ? initialTabMeta : 'voices';
  const hashTab = (location.hash || '').replace(/^#tab=/, '');
  if (['voices', 'library', 'tts'].includes(hashTab)) activeTab = hashTab;

  let voiceState = null;
  let libState = null;
  let ttsState = null;
  let selectedVoiceId = '';
  let clipCategory = 'all';
  let createMode = 'tts';
  let selectedUploadFile = null;
  let pendingUploadTarget = null;
  let renamingItem = null;
  let ttsDlgMode = '';
  let ttsDlgLicense = null;
  let editingVoiceId = '';
  let voiceSelectSig = '';
  let busy = false;
  let toastTimer = null;

  // 共享音频播放器
  let audioEl = null;
  let playingKey = '';

  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtNum = n => Number(n || 0).toLocaleString('zh-CN');
  const fmtKb = bytes => Math.max(1, Math.round(Number(bytes || 0) / 1024)) + ' KB';
  const fmtTime = sec => sec ? new Date(sec * 1000).toLocaleString('zh-CN', { hour12: false }) : '-';

  function uuid() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function showToast(text, isError = false) {
    const box = $('message');
    if (toastTimer) clearTimeout(toastTimer);
    if (!text) { box.hidden = true; return; }
    box.textContent = text;
    box.classList.toggle('error', !!isError);
    box.hidden = false;
    toastTimer = setTimeout(() => { box.hidden = true; }, isError ? 6500 : 3800);
  }
  $('message').onclick = () => { $('message').hidden = true; };

  function setSyncStatus(text, isBusy = false) {
    $('status-text').textContent = text;
    $('sync-dot').classList.toggle('busy', !!isBusy);
  }

  async function apiFetch(base, path, method = 'GET', body, raw = false) {
    const headers = { 'x-dnf-admin-csrf': csrf };
    if (body !== undefined) headers['Content-Type'] = raw ? 'audio/wav' : 'application/json';
    const res = await fetch(base + path, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(ERROR_MESSAGES[data.code] || ('操作失败：' + (data.code || res.status)));
    }
    return data;
  }

  const voiceApi = (path, method = 'GET', body, raw = false) => apiFetch('/admin/api/voices', path, method, body, raw);
  const libApi = (path, method = 'GET', body, raw = false) => apiFetch('/admin/api/voice-library', path, method, body, raw);
  const ttsApi = (path, method = 'GET', body) => apiFetch('/admin/api/tts', path, method, body, false);

  async function runGuarded(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); }
    catch (err) { showToast(err.message || String(err), true); }
    finally { busy = false; }
  }

  function stopAudio() {
    if (audioEl) {
      try { audioEl.pause(); } catch (_) {}
      audioEl = null;
    }
    if (playingKey) {
      playingKey = '';
      syncPlayButtons();
    }
  }

  function syncPlayButtons() {
    document.querySelectorAll('button[data-play-key]').forEach(btn => {
      const isPlaying = btn.dataset.playKey === playingKey;
      btn.classList.toggle('playing', isPlaying);
      btn.textContent = isPlaying ? '⏹ 停止' : '▶ 试听';
    });
  }

  function togglePlayAudio(key, sha256) {
    if (playingKey === key) {
      stopAudio();
      return;
    }
    stopAudio();
    playingKey = key;
    syncPlayButtons();
    audioEl = new Audio('/admin/api/voices/audio/' + encodeURIComponent(sha256) + '.wav');
    audioEl.onended = () => { playingKey = ''; audioEl = null; syncPlayButtons(); };
    audioEl.onerror = () => { playingKey = ''; audioEl = null; syncPlayButtons(); showToast('浏览器无法播放该音频', true); };
    audioEl.play().catch(() => { playingKey = ''; audioEl = null; syncPlayButtons(); showToast('音频播放被浏览器阻止或失败', true); });
  }

  function phraseGroup(key) {
    if (key.startsWith('ak-')) return { id: 'ak', label: '团灭 AK', cls: 'pill-danger' };
    if (key.includes('victory')) return { id: 'victory', label: '胜利凯旋', cls: 'pill-ok' };
    if (key.startsWith('ink-')) return { id: 'ink', label: '水墨古风', cls: 'pill-purple' };
    if (key.startsWith('pixel-')) return { id: 'pixel', label: '像素英文', cls: 'pill-warn' };
    return { id: 'base', label: '基础击杀', cls: 'pill-blue' };
  }

  function switchTab(tab) {
    activeTab = tab;
    for (const name of ['voices', 'library', 'tts']) {
      const isActive = name === tab;
      $('tab-' + name).classList.toggle('active', isActive);
      $('tab-' + name).setAttribute('aria-selected', String(isActive));
      $('view-' + name).hidden = !isActive;
      $('toolbar-' + name).hidden = !isActive;
    }
    $('kpi-voices').classList.toggle('active-kpi', tab === 'voices');
    $('kpi-library').classList.toggle('active-kpi', tab === 'library');
    $('kpi-tts').classList.toggle('active-kpi', tab === 'tts');
    try { history.replaceState(null, '', location.pathname + '#tab=' + tab); } catch (_) {}
  }

  // ---------- 渲染 KPI ----------
  function renderKpis() {
    if (voiceState) {
      const voices = voiceState.voices || [];
      const enabledCount = voices.filter(v => v.enabled).length;
      const totalPhrases = Object.keys(voiceState.phrases || {}).length;
      const totalExpected = voices.length * totalPhrases;
      const totalReady = voices.reduce((sum, v) => sum + (v.clips?.length || 0), 0);
      $('stat-voices').textContent = enabledCount + ' / ' + voices.length;
      $('tab-voices-count').textContent = String(voices.length);
      $('stat-voices-sub').textContent = '固定台词覆盖率：' + totalReady + ' / ' + totalExpected +
        (voiceState.ttsConfigured ? ' · 豆包 TTS 已就绪' : ' · 仅手动上传');
      $('kpi-voices-badge').textContent = totalExpected > 0 && totalReady >= totalExpected ? '全齐' : ('缺 ' + Math.max(0, totalExpected - totalReady));
      $('kpi-voices-badge').className = 'pill ' + (totalReady >= totalExpected ? 'pill-ok' : 'pill-warn');

      const jobs = voiceState.jobs || [];
      const activeJobs = jobs.filter(j => j.state === 'queued' || j.state === 'running').length;
      const failedJobs = jobs.filter(j => j.state === 'failed').length;
      $('jobs-badge').textContent = String(activeJobs || jobs.length);
      if (activeJobs > 0) {
        $('kpi-jobs-badge').textContent = activeJobs + ' 进行中';
        $('kpi-jobs-badge').className = 'pill pill-warn';
      } else if (failedJobs > 0) {
        $('kpi-jobs-badge').textContent = failedJobs + ' 失败';
        $('kpi-jobs-badge').className = 'pill pill-danger';
      } else {
        $('kpi-jobs-badge').textContent = '空闲';
        $('kpi-jobs-badge').className = 'pill pill-ok';
      }
    }

    if (libState) {
      const st = libState.stats || { items: 0, published: 0, chars: 0 };
      $('stat-library').textContent = st.published + ' / ' + st.items;
      $('tab-library-count').textContent = String(st.items);
      $('stat-library-sub').textContent = '管理员累计生成 ' + fmtNum(st.chars) + ' 字（不计入主播额度）';
    }

    if (ttsState) {
      const t = ttsState.today || { costYuan: 0, budgetYuan: 0, chars: 0 };
      const pct = t.budgetYuan > 0 ? Math.min(100, (t.costYuan / t.budgetYuan) * 100) : 100;
      $('stat-tts-cost').textContent = t.costYuan.toFixed(3) + ' / ' + t.budgetYuan.toFixed(2) + ' 元';
      $('stat-tts-cost').className = 'kpi-val ' + (pct >= 100 ? 'c-danger' : pct >= 80 ? 'c-warn' : 'c-ok');
      const bar = $('stat-tts-bar');
      bar.style.width = pct + '%';
      bar.className = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : '';
      $('stat-tts-sub').textContent = (ttsState.day || '') + '（北京时间）· 已合成 ' + fmtNum(t.chars) + ' 字';
      $('kpi-tts-badge').textContent = ttsState.configured
        ? (ttsState.settings?.enabled ? '已开启' : '总开关已关')
        : '未配密钥';
      $('kpi-tts-badge').className = 'pill ' + (!ttsState.configured ? 'pill-danger' : ttsState.settings?.enabled ? 'pill-ok' : 'pill-warn');

      const cache = ttsState.cache || { entries: 0, megabytes: 0, hits: 0 };
      $('stat-cache').textContent = fmtNum(cache.entries) + ' 句 · ' + cache.megabytes + ' MB';
      $('stat-cache-sub').textContent = '全局复用 ' + fmtNum(cache.hits) + ' 次（免费）· 点击查看生成任务';
      $('tab-tts-count').textContent = String((ttsState.licenses || []).length);
    }
  }

  // ---------- Tab 1：音色与固定台词 ----------
  function renderVoicesTab() {
    if (!voiceState) return;
    const voices = voiceState.voices || [];
    const totalPhrases = Object.keys(voiceState.phrases || {}).length;
    if (!selectedVoiceId || !voices.some(v => v.id === selectedVoiceId)) {
      selectedVoiceId = voices[0]?.id || '';
    }

    const q = $('voice-search').value.trim().toLowerCase();
    const filter = $('voice-filter').value;
    const filteredVoices = voices.filter(v => {
      if (filter === 'enabled' && !v.enabled) return false;
      if (filter === 'tts' && v.kind !== 'tts') return false;
      if (filter === 'custom' && v.kind !== 'custom') return false;
      return !q || v.label.toLowerCase().includes(q) || v.id.toLowerCase().includes(q) || (v.speaker || '').toLowerCase().includes(q);
    });
    $('voice-list-meta').textContent = filteredVoices.length + ' / ' + voices.length + ' 个';

    const listEl = $('voice-list');
    const prevScroll = listEl.scrollTop;
    if (!filteredVoices.length) {
      listEl.innerHTML = '<div class="empty-state">未找到匹配的音色</div>';
    } else {
      listEl.innerHTML = filteredVoices.map(v => {
        const count = (v.clips || []).length;
        const pct = totalPhrases > 0 ? Math.min(100, Math.round((count / totalPhrases) * 100)) : 0;
        return '<button type="button" class="voice-card' + (v.id === selectedVoiceId ? ' active' : '') + '" data-voice-id="' + esc(v.id) + '">'
          + '<div class="vcard-top">'
          + '<span class="vcard-name">' + esc(v.label) + '</span>'
          + '<span class="pill ' + (v.kind === 'tts' ? 'pill-blue' : 'pill-purple') + '">' + (v.kind === 'tts' ? 'TTS' : '自定义') + '</span>'
          + '</div>'
          + '<div class="vcard-meta">'
          + '<span class="vcard-id">' + esc(v.id) + '</span>'
          + '<span>' + (v.enabled ? '<span class="pill pill-ok">可见</span>' : '<span class="pill pill-muted">已停用</span>') + ' ' + count + '/' + totalPhrases + '</span>'
          + '</div>'
          + '<div class="vcard-progress"><i class="' + (count >= totalPhrases && totalPhrases > 0 ? 'done' : '') + '" style="width:' + pct + '%"></i></div>'
          + '</button>';
      }).join('');
    }
    listEl.scrollTop = prevScroll;

    const voice = voices.find(v => v.id === selectedVoiceId) || null;
    $('btn-voice-edit').disabled = !voice;
    const clipMap = new Map((voice?.clips || []).map(c => [c.key, c]));
    const missingKeys = voice ? Object.keys(voiceState.phrases || {}).filter(k => !clipMap.has(k)) : [];
    const genBtn = $('btn-voice-generate-missing');
    genBtn.disabled = !voice || voice.kind !== 'tts' || !voiceState.ttsConfigured || missingKeys.length === 0;
    genBtn.textContent = !voice ? '✨ 生成缺失音频'
      : voice.kind !== 'tts' ? '自定义音色仅支持上传'
      : !voiceState.ttsConfigured ? '未配置 TTS 密钥'
      : missingKeys.length === 0 ? '✅ 全部台词已就绪'
      : '✨ 生成缺失音频（' + missingKeys.length + ' 句·收费）';

    const bannerSlot = $('voice-banner-slot');
    if (!voice) {
      $('voice-detail-title').textContent = '固定播报台词';
      bannerSlot.innerHTML = '<div class="empty-state">请从左侧选择一个音色，或点击右上角「＋ 新音色」创建。</div>';
      $('clip-cat-pills').innerHTML = '';
      $('clips-body').innerHTML = '';
      return;
    }

    $('voice-detail-title').textContent = voice.label + ' · 固定播报台词';
    bannerSlot.innerHTML = '<div class="voice-banner">'
      + '<div class="vban-left">'
      + '<div class="vban-avatar">' + esc(voice.label.slice(0, 1)) + '</div>'
      + '<div>'
      + '<div class="vban-title">' + esc(voice.label)
      + ' <span class="pill ' + (voice.kind === 'tts' ? 'pill-blue' : 'pill-purple') + '">' + (voice.kind === 'tts' ? '豆包 TTS · ' + esc(voice.resource) : '自定义音频') + '</span>'
      + ' <span class="pill ' + (voice.enabled ? 'pill-ok' : 'pill-muted') + '">' + (voice.enabled ? '客户端可见' : '已停用') + '</span>'
      + '</div>'
      + '<div class="vban-sub">ID: ' + esc(voice.id) + (voice.speaker ? ' · Speaker: ' + esc(voice.speaker) : '') + '</div>'
      + '</div></div>'
      + '<div class="vban-right"><span>已配置 <b>' + clipMap.size + '</b> / ' + totalPhrases + ' 句</span></div>'
      + '</div>';

    // 分类胶囊统计
    const phraseEntries = Object.entries(voiceState.phrases || {});
    const counts = { all: phraseEntries.length, base: 0, ink: 0, pixel: 0, ak: 0, victory: 0 };
    for (const [k] of phraseEntries) counts[phraseGroup(k).id]++;
    const cats = [
      ['all', '全部'],
      ['base', '基础击杀'],
      ['ink', '水墨古风'],
      ['pixel', '像素英文'],
      ['ak', '团灭 AK'],
      ['victory', '胜利凯旋'],
    ];
    $('clip-cat-pills').innerHTML = cats.map(([id, label]) =>
      '<button type="button" class="cat-pill' + (clipCategory === id ? ' active' : '') + '" data-cat="' + id + '">' + label + ' (' + counts[id] + ')</button>'
    ).join('');

    const cq = $('clip-search').value.trim().toLowerCase();
    const onlyMissing = $('clip-only-missing').checked;
    const rows = phraseEntries.filter(([k, text]) => {
      const grp = phraseGroup(k);
      if (clipCategory !== 'all' && grp.id !== clipCategory) return false;
      if (onlyMissing && clipMap.has(k)) return false;
      return !cq || k.toLowerCase().includes(cq) || String(text).toLowerCase().includes(cq);
    });

    const wrap = $('clips-wrap');
    const scroll = wrap.scrollTop;
    if (!rows.length) {
      $('clips-body').innerHTML = '<tr><td colspan="4" class="empty-state">当前筛选条件下没有台词</td></tr>';
    } else {
      $('clips-body').innerHTML = rows.map(([k, text]) => {
        const grp = phraseGroup(k);
        const clip = clipMap.get(k);
        const playKey = 'clip:' + voice.id + ':' + k;
        const statusHtml = clip
          ? '<span class="pill ' + (clip.source === 'tts' ? 'pill-blue' : 'pill-purple') + '">' + (clip.source === 'tts' ? 'TTS 合成' : '手动上传') + '</span> '
            + '<span class="cell-mono">' + fmtKb(clip.bytes) + ' · ' + esc(clip.sha256.slice(0, 10)) + '</span>'
          : '<span class="pill pill-warn">未配置</span>';
        const actions = [];
        if (clip) {
          actions.push('<button type="button" class="sm' + (playingKey === playKey ? ' playing' : '') + '" data-play-key="' + esc(playKey) + '" data-sha="' + esc(clip.sha256) + '">' + (playingKey === playKey ? '⏹ 停止' : '▶ 试听') + '</button>');
        }
        actions.push('<button type="button" class="sm" data-clip-act="upload" data-key="' + esc(k) + '">📤 ' + (clip ? '替换 WAV' : '上传 WAV') + '</button>');
        if (voice.kind === 'tts') {
          actions.push('<button type="button" class="sm' + (clip ? '' : ' primary') + '" data-clip-act="generate" data-key="' + esc(k) + '" data-force="' + (clip ? '1' : '0') + '"' + (!voiceState.ttsConfigured ? ' disabled' : '') + '>' + (clip ? '🔄 重生成' : '⚡ 生成') + '</button>');
        }
        return '<tr>'
          + '<td class="cell-title">' + esc(text) + '</td>'
          + '<td><span class="pill ' + grp.cls + '">' + grp.label + '</span><div class="cell-mono" style="margin-top:3px">' + esc(k) + '</div></td>'
          + '<td>' + statusHtml + '</td>'
          + '<td><div class="row-actions">' + actions.join('') + '</div></td>'
          + '</tr>';
      }).join('');
    }
    wrap.scrollTop = scroll;
  }

  // ---------- Tab 2：服务器音频库 ----------
  function renderLibraryTab() {
    if (voiceState) {
      const ttsVoices = (voiceState.voices || []).filter(v => v.kind === 'tts' && v.enabled);
      const sig = ttsVoices.map(v => v.id + ':' + v.label).join('|');
      if (sig !== voiceSelectSig) {
        voiceSelectSig = sig;
        const cur = $('lib-voice').value;
        $('lib-voice').innerHTML = ttsVoices.length
          ? ttsVoices.map(v => '<option value="' + esc(v.id) + '">' + esc(v.label) + '（' + esc(v.resource) + '）</option>').join('')
          : '<option value="">暂无已启用的 TTS 音色</option>';
        if (ttsVoices.some(v => v.id === cur)) $('lib-voice').value = cur;
      }
    }
    if (!libState) return;
    $('btn-lib-generate').disabled = !libState.stats?.configured || !$('lib-voice').value;

    const q = $('lib-search').value.trim().toLowerCase();
    const statusF = $('lib-status-filter').value;
    const sourceF = $('lib-source-filter').value;
    const items = (libState.items || []).filter(item => {
      if (statusF === 'published' && !item.enabled) return false;
      if (statusF === 'unpublished' && item.enabled) return false;
      if (sourceF !== 'all' && item.source !== sourceF) return false;
      return !q || item.title.toLowerCase().includes(q) || (item.text || '').toLowerCase().includes(q) || (item.voiceLabel || '').toLowerCase().includes(q);
    });
    $('lib-list-meta').textContent = items.length + ' / ' + (libState.items || []).length + ' 条';

    if (!items.length) {
      $('lib-body').innerHTML = '<tr><td colspan="5" class="empty-state">暂无符合条件的音频条目，可在左侧生成或上传 WAV</td></tr>';
      return;
    }
    $('lib-body').innerHTML = items.map(item => {
      const playKey = 'lib:' + item.id;
      return '<tr data-lib-id="' + esc(item.id) + '">'
        + '<td><div class="cell-title">' + esc(item.title) + '</div><div class="cell-sub">' + esc(fmtTime(item.createdAt)) + '</div></td>'
        + '<td>' + (item.text ? esc(item.text) : '<span class="cell-sub">（手动上传的音频文件）</span>')
        + '<div class="cell-sub"><span class="pill ' + (item.source === 'tts' ? 'pill-blue' : 'pill-purple') + '">' + esc(item.voiceLabel || (item.source === 'upload' ? '上传' : item.voiceId)) + '</span></div></td>'
        + '<td class="cell-mono">' + fmtKb(item.bytes) + '</td>'
        + '<td>' + (item.enabled ? '<span class="pill pill-ok">已发布</span>' : '<span class="pill pill-warn">未发布</span>') + '</td>'
        + '<td><div class="row-actions">'
        + '<button type="button" class="sm' + (playingKey === playKey ? ' playing' : '') + '" data-play-key="' + esc(playKey) + '" data-sha="' + esc(item.sha256) + '">' + (playingKey === playKey ? '⏹ 停止' : '▶ 试听') + '</button>'
        + '<button type="button" class="sm" data-lib-act="rename">✏️ 改名</button>'
        + '<button type="button" class="sm' + (item.enabled ? '' : ' ok') + '" data-lib-act="toggle">' + (item.enabled ? '下架' : '发布') + '</button>'
        + '<button type="button" class="sm danger" data-lib-act="delete">删除</button>'
        + '</div></td></tr>';
    }).join('');
  }

  // ---------- Tab 3：主播额度与预算 ----------
  function renderUsageCell(used, bonusUsed, limit, isCustom) {
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : (used > 0 ? 100 : 0);
    const numCls = used >= limit && limit > 0 ? 'over' : isCustom ? 'custom' : '';
    const barCls = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : '';
    return '<div class="usage-bar-box">'
      + '<div class="usage-nums ' + numCls + '">' + fmtNum(used) + ' / ' + fmtNum(limit)
      + (isCustom ? ' <span class="pill pill-warn">单独</span>' : '') + '</div>'
      + '<div class="usage-bar"><i class="' + barCls + '" style="width:' + pct + '%"></i></div>'
      + (bonusUsed ? '<div class="cell-sub">已耗额外额度：' + fmtNum(bonusUsed) + ' 字</div>' : '')
      + '</div>';
  }

  function renderTtsTab() {
    if (!ttsState) return;
    const s = ttsState.settings;
    $('tts-hard-budget').textContent = String(ttsState.hardDailyBudgetYuan ?? 5);
    $('tts-set-budget').max = String(ttsState.hardDailyBudgetYuan ?? 5);
    $('tts-max-chars').textContent = String(s.maxTextChars);
    $('tts-per-min').textContent = String(s.licenseGeneratePerMinute);
    if (!document.activeElement?.closest('#tts-settings-form')) {
      $('tts-set-enabled').checked = !!s.enabled;
      $('tts-set-budget').value = s.dailyBudgetYuan;
      $('tts-set-daily').value = s.licenseDailyChars;
      $('tts-set-monthly').value = s.licenseMonthlyChars;
    }

    const q = $('tts-search').value.trim().toLowerCase();
    const onlyUsed = $('tts-only-used').checked;
    const rows = (ttsState.licenses || []).filter(l => {
      if (onlyUsed && !(l.monthUsed || l.monthBonusUsed || l.dailyLimit != null || l.monthlyLimit != null || l.bonusChars || l.ttsDisabled)) return false;
      return !q || [l.id, l.label, l.broadcasterName, l.boundDeviceId, l.note].some(v => String(v ?? '').toLowerCase().includes(q));
    });
    $('tts-license-count').textContent = rows.length + ' / ' + (ttsState.licenses || []).length + ' 条';

    if (!rows.length) {
      $('tts-license-body').innerHTML = '<tr><td colspan="7" class="empty-state">暂无匹配的卡密记录</td></tr>';
      return;
    }
    $('tts-license-body').innerHTML = rows.slice(0, 500).map(l => {
      const dayLim = l.dailyLimit ?? s.licenseDailyChars;
      const monthLim = l.monthlyLimit ?? s.licenseMonthlyChars;
      const statusHtml = l.ttsDisabled
        ? '<span class="pill pill-danger">已禁生成</span>'
        : l.disabledAt
          ? '<span class="pill pill-muted">卡密停用</span>'
          : '<span class="pill pill-ok">正常</span>';
      return '<tr data-tts-lic="' + l.id + '">'
        + '<td><div class="cell-title">#' + l.id + (l.label ? ' ' + esc(l.label) : '') + '</div>' + (l.note ? '<div class="cell-sub">' + esc(l.note) + '</div>' : '') + '</td>'
        + '<td><div>' + (l.broadcasterName ? esc(l.broadcasterName) : '<span class="cell-sub">未关联主播</span>') + '</div><div class="cell-mono">' + esc(l.boundDeviceId || '未绑定设备') + '</div></td>'
        + '<td>' + renderUsageCell(l.dayUsed, l.dayBonusUsed, dayLim, l.dailyLimit != null) + '</td>'
        + '<td>' + renderUsageCell(l.monthUsed, l.monthBonusUsed, monthLim, l.monthlyLimit != null) + '</td>'
        + '<td>' + (l.bonusChars ? '<span class="pill pill-warn">' + fmtNum(l.bonusChars) + ' 字</span>' : '<span class="cell-sub">0</span>') + '</td>'
        + '<td>' + statusHtml + '</td>'
        + '<td><div class="row-actions">'
        + '<button type="button" class="sm ok" data-tts-act="bonus">＋加额</button>'
        + '<button type="button" class="sm" data-tts-act="quota">设额度</button>'
        + '<button type="button" class="sm" data-tts-act="reset-day">清今日</button>'
        + '<button type="button" class="sm ghost" data-tts-act="audit">记录</button>'
        + '</div></td></tr>';
    }).join('');
  }

  // ---------- 渲染任务日志弹窗 ----------
  function renderJobsDialog() {
    if (!voiceState) return;
    const voiceLabels = new Map((voiceState.voices || []).map(v => [v.id, v.label]));
    const jobs = (voiceState.jobs || []).slice(0, 80);
    const stateMap = {
      queued: ['排队中', 'pill-warn'],
      running: ['生成中', 'pill-blue'],
      done: ['已完成', 'pill-ok'],
      reused: ['已复用', 'pill-purple'],
      failed: ['失败', 'pill-danger'],
    };
    if (!jobs.length) {
      $('jobs-body').innerHTML = '<tr><td colspan="4" class="empty-state">暂无固定台词生成任务记录</td></tr>';
      return;
    }
    $('jobs-body').innerHTML = jobs.map(j => {
      const [label, cls] = stateMap[j.state] || [j.state, 'pill-muted'];
      const errText = j.error ? (ERROR_MESSAGES[j.error] || j.error) : (j.state === 'reused' ? '已有同配置音频，免费复用' : '-');
      return '<tr>'
        + '<td><div class="cell-title">' + esc(voiceLabels.get(j.voiceId) || j.voiceId) + '</div><div class="cell-mono">' + esc(j.voiceId) + '</div></td>'
        + '<td><div>' + esc(voiceState.phrases?.[j.key] || j.key) + '</div><div class="cell-mono">' + esc(j.key) + '</div></td>'
        + '<td><span class="pill ' + cls + '">' + label + '</span></td>'
        + '<td class="cell-sub">' + esc(errText) + '</td>'
        + '</tr>';
    }).join('');
  }

  function renderAll() {
    renderKpis();
    renderVoicesTab();
    renderLibraryTab();
    renderTtsTab();
    if ($('jobs-dialog').open) renderJobsDialog();
  }

  async function loadAll(silent = false) {
    if (!silent) setSyncStatus('正在同步数据...', true);
    try {
      const [v, l, t] = await Promise.all([voiceApi('/state'), libApi(''), ttsApi('')]);
      voiceState = v;
      libState = l;
      ttsState = t;
      renderAll();
      setSyncStatus('已同步 · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }), false);
    } catch (err) {
      setSyncStatus('同步失败', false);
      if (!silent) showToast(err.message || String(err), true);
    }
  }

  // ---------- 音色配置弹窗 ----------
  function syncVoiceFormKind() {
    const isTts = $('vf-kind').value === 'tts';
    $('vf-speaker-wrap').hidden = !isTts;
    $('vf-resource-wrap').hidden = !isTts;
    $('vf-speaker').required = isTts;
  }

  function openVoiceDialog(voice) {
    editingVoiceId = voice ? voice.id : '';
    $('voice-dlg-title').textContent = voice ? '编辑音色 · ' + voice.label : '新建音色';
    $('vf-id').value = voice?.id || '';
    $('vf-id').readOnly = !!voice;
    $('vf-label').value = voice?.label || '';
    $('vf-kind').value = voice?.kind || 'tts';
    $('vf-speaker').value = voice?.speaker || '';
    $('vf-resource').value = voice?.resource || 'seed-tts-2.0';
    $('vf-enabled').checked = voice ? !!voice.enabled : true;
    syncVoiceFormKind();
    $('voice-dialog').showModal();
  }

  $('vf-kind').onchange = syncVoiceFormKind;
  $('btn-voice-new').onclick = () => openVoiceDialog(null);
  $('btn-voice-edit').onclick = () => {
    const v = voiceState?.voices.find(item => item.id === selectedVoiceId);
    if (v) openVoiceDialog(v);
  };
  $('btn-voice-dlg-x').onclick = $('btn-voice-dlg-cancel').onclick = () => $('voice-dialog').close();

  $('voice-form').onsubmit = e => {
    e.preventDefault();
    runGuarded(async () => {
      const kind = $('vf-kind').value;
      const payload = {
        id: $('vf-id').value.trim(),
        label: $('vf-label').value.trim(),
        kind,
        speaker: kind === 'tts' ? $('vf-speaker').value.trim() : '',
        resource: $('vf-resource').value,
        enabled: $('vf-enabled').checked,
      };
      await voiceApi(editingVoiceId ? '/' + encodeURIComponent(editingVoiceId) : '', editingVoiceId ? 'PUT' : 'POST', payload);
      $('voice-dialog').close();
      selectedVoiceId = payload.id;
      await loadAll(true);
      showToast('音色「' + payload.label + '」已保存，客户端将自动同步。');
    });
  };

  // ---------- 固定台词生成与上传 ----------
  async function generateClips(voiceId, keys, force) {
    const msg = force
      ? '将重新生成这 ' + keys.length + ' 句台词并覆盖当前版本（旧版本音频保留）。\n这会调用付费 TTS API，确认继续？'
      : '仅为缺失的 ' + keys.length + ' 句台词调用付费 TTS API，已有内容直接复用。确认继续？';
    if (!confirm(msg)) return;
    await voiceApi('/' + encodeURIComponent(voiceId) + '/generate', 'POST', {
      keys,
      force,
      confirmPaid: true,
      requestId: uuid(),
    });
    await loadAll(true);
    showToast('已提交生成任务（' + keys.length + ' 句），失败不会自动重试，可在顶部「生成任务」查看进度。');
  }

  $('btn-voice-generate-missing').onclick = () => runGuarded(async () => {
    const voice = voiceState?.voices.find(v => v.id === selectedVoiceId);
    if (!voice) return;
    const clipSet = new Set((voice.clips || []).map(c => c.key));
    const missing = Object.keys(voiceState.phrases || {}).filter(k => !clipSet.has(k));
    if (!missing.length) return;
    await generateClips(voice.id, missing, false);
  });

  $('voice-list').addEventListener('click', e => {
    const btn = e.target.closest('button[data-voice-id]');
    if (!btn) return;
    selectedVoiceId = btn.dataset.voiceId;
    renderVoicesTab();
  });

  $('clip-cat-pills').addEventListener('click', e => {
    const btn = e.target.closest('button[data-cat]');
    if (!btn) return;
    clipCategory = btn.dataset.cat;
    renderVoicesTab();
  });

  $('clips-body').addEventListener('click', e => {
    const playBtn = e.target.closest('button[data-play-key]');
    if (playBtn) {
      togglePlayAudio(playBtn.dataset.playKey, playBtn.dataset.sha);
      return;
    }
    const actBtn = e.target.closest('button[data-clip-act]');
    if (!actBtn) return;
    const key = actBtn.dataset.key;
    const act = actBtn.dataset.clipAct;
    if (act === 'upload') {
      pendingUploadTarget = { voiceId: selectedVoiceId, key };
      const inp = $('clip-upload-input');
      inp.value = '';
      inp.click();
    } else if (act === 'generate') {
      runGuarded(() => generateClips(selectedVoiceId, [key], actBtn.dataset.force === '1'));
    }
  });

  $('clip-upload-input').onchange = () => {
    const file = $('clip-upload-input').files?.[0];
    const target = pendingUploadTarget;
    pendingUploadTarget = null;
    if (!file || !target) return;
    runGuarded(async () => {
      if (file.size > 8 * 1024 * 1024) throw new Error('WAV 文件不能超过 8MB');
      const voice = voiceState?.voices.find(v => v.id === target.voiceId);
      const exists = voice?.clips?.some(c => c.key === target.key);
      if (exists && !confirm('确定替换「' + (voiceState.phrases?.[target.key] || target.key) + '」的音频？客户端将自动更新，旧版本文件保留。')) return;
      await voiceApi('/' + encodeURIComponent(target.voiceId) + '/clips/' + encodeURIComponent(target.key), 'PUT', file, true);
      await loadAll(true);
      showToast('台词音频已上传发布，客户端将在下次同步时自动更新。');
    });
  };

  // ---------- Tab 2：服务器音频库交互 ----------
  function setCreateMode(mode) {
    createMode = mode;
    $('create-mode-tts').classList.toggle('active', mode === 'tts');
    $('create-mode-upload').classList.toggle('active', mode === 'upload');
    $('lib-tts-form').hidden = mode !== 'tts';
    $('lib-upload-form').hidden = mode !== 'upload';
  }
  $('create-mode-tts').onclick = () => setCreateMode('tts');
  $('create-mode-upload').onclick = () => setCreateMode('upload');

  $('lib-text').oninput = () => {
    const len = [...$('lib-text').value].length;
    const counter = $('lib-char-count');
    counter.textContent = len + ' / 200';
    counter.classList.toggle('warn', len >= 180);
  };

  $('lib-tts-form').onsubmit = e => {
    e.preventDefault();
    runGuarded(async () => {
      const voiceId = $('lib-voice').value;
      const text = $('lib-text').value.trim();
      if (!voiceId) throw new Error('请先在「音色与固定台词」启用至少一个豆包 TTS 音色');
      if (!text) throw new Error('请输入播报文字');
      if (!confirm('将调用付费 TTS 生成这句话（' + [...text].length + ' 字），不计入主播额度。确认继续？')) return;
      showToast('正在调用 TTS 生成音频，请稍候...');
      const res = await libApi('/generate', 'POST', {
        voiceId,
        text,
        title: $('lib-tts-title').value.trim() || undefined,
        requestId: uuid(),
      });
      $('lib-text').value = '';
      $('lib-tts-title').value = '';
      $('lib-char-count').textContent = '0 / 200';
      await loadAll(true);
      showToast('已生成并发布到服务器音频库：' + res.item.title);
    });
  };

  function setSelectedUploadFile(file) {
    selectedUploadFile = file || null;
    if (file) {
      $('lib-drop-title').textContent = '已选择：' + file.name + '（' + fmtKb(file.size) + '）';
      if (!$('lib-upload-title').value.trim()) {
        $('lib-upload-title').value = file.name.replace(/\.wav$/i, '').slice(0, 30);
      }
    } else {
      $('lib-drop-title').textContent = '点击选择或拖拽 WAV 文件到此处';
    }
  }

  const dropzone = $('lib-dropzone');
  dropzone.onclick = () => $('lib-file').click();
  dropzone.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('lib-file').click(); } };
  dropzone.ondragover = e => { e.preventDefault(); dropzone.classList.add('dragover'); };
  dropzone.ondragleave = () => dropzone.classList.remove('dragover');
  dropzone.ondrop = e => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) setSelectedUploadFile(file);
  };
  $('lib-file').onchange = () => setSelectedUploadFile($('lib-file').files?.[0]);

  $('lib-upload-form').onsubmit = e => {
    e.preventDefault();
    runGuarded(async () => {
      if (!selectedUploadFile) throw new Error('请先选择或拖入一个 WAV 文件');
      if (selectedUploadFile.size > 8 * 1024 * 1024) throw new Error('WAV 文件不能超过 8MB');
      const title = ($('lib-upload-title').value.trim() || selectedUploadFile.name.replace(/\.wav$/i, '')).slice(0, 30);
      if (!title) throw new Error('请填写音频显示名称');
      const res = await libApi('/upload?title=' + encodeURIComponent(title), 'PUT', selectedUploadFile, true);
      $('lib-file').value = '';
      $('lib-upload-title').value = '';
      setSelectedUploadFile(null);
      await loadAll(true);
      showToast('已上传并发布：' + res.item.title);
    });
  };

  $('lib-body').addEventListener('click', e => {
    const playBtn = e.target.closest('button[data-play-key]');
    if (playBtn) {
      togglePlayAudio(playBtn.dataset.playKey, playBtn.dataset.sha);
      return;
    }
    const actBtn = e.target.closest('button[data-lib-act]');
    if (!actBtn) return;
    const id = actBtn.closest('tr')?.dataset.libId;
    const item = libState?.items?.find(i => i.id === id);
    if (!item) return;
    const act = actBtn.dataset.libAct;
    if (act === 'rename') {
      renamingItem = item;
      $('lib-rename-sub').textContent = '原名称：' + item.title + (item.text ? ' · 原文：' + item.text : '');
      $('lib-rename-input').value = item.title;
      $('lib-rename-dialog').showModal();
      $('lib-rename-input').select();
      return;
    }
    runGuarded(async () => {
      if (act === 'toggle') {
        await libApi('/' + encodeURIComponent(id), 'PUT', { enabled: !item.enabled });
        await loadAll(true);
        showToast(item.enabled ? '已下架，客户端将不再显示此音频' : '已发布，客户端刷新后即可下载使用');
      } else if (act === 'delete') {
        if (!confirm('确定删除服务器音频「' + item.title + '」？\n已下载到主播本地电脑上的副本不受影响。')) return;
        await libApi('/' + encodeURIComponent(id), 'DELETE');
        await loadAll(true);
        showToast('已删除音频：' + item.title);
      }
    });
  });

  $('btn-rename-x').onclick = $('btn-rename-cancel').onclick = () => $('lib-rename-dialog').close();
  $('lib-rename-form').onsubmit = e => {
    e.preventDefault();
    if (!renamingItem) return;
    const nextTitle = $('lib-rename-input').value.trim();
    if (!nextTitle) return;
    runGuarded(async () => {
      await libApi('/' + encodeURIComponent(renamingItem.id), 'PUT', { title: nextTitle });
      $('lib-rename-dialog').close();
      await loadAll(true);
      showToast('已改名为：' + nextTitle);
    });
  };

  // ---------- Tab 3：TTS 额度与预算交互 ----------
  $('tts-settings-form').onsubmit = e => {
    e.preventDefault();
    runGuarded(async () => {
      await ttsApi('/settings', 'PUT', {
        enabled: $('tts-set-enabled').checked,
        dailyBudgetYuan: Number($('tts-set-budget').value),
        licenseDailyChars: Math.round(Number($('tts-set-daily').value)),
        licenseMonthlyChars: Math.round(Number($('tts-set-monthly').value)),
      });
      document.activeElement?.blur();
      await loadAll(true);
      showToast('TTS 全局预算与默认额度已保存');
    });
  };

  function openTtsHistoryDialog(pane) {
    const isRecent = pane === 'recent';
    $('hist-tab-recent').classList.toggle('active', isRecent);
    $('hist-tab-audit').classList.toggle('active', !isRecent);
    $('hist-pane-recent').hidden = !isRecent;
    $('hist-pane-audit').hidden = isRecent;
    $('tts-history-title').textContent = isRecent ? '📅 最近 14 天 TTS 合成账单' : '📜 全局 TTS 额度审计记录';
    if (isRecent) {
      const recent = ttsState?.recent || [];
      $('tts-recent-body').innerHTML = recent.length
        ? recent.map(r => '<tr><td>' + esc(r.day) + '</td><td>' + fmtNum(r.chars) + ' 字</td><td>' + Number(r.costYuan || 0).toFixed(3) + ' 元</td><td>' + fmtNum(r.requests) + ' 次</td></tr>').join('')
        : '<tr><td colspan="4" class="empty-state">最近 14 天暂无 TTS 合成记录</td></tr>';
    } else {
      $('hist-pane-audit').innerHTML = '<div class="empty-state">正在读取审计记录...</div>';
      ttsApi('/audit').then(res => {
        const labels = { quota: '设置额度', bonus: '增减额外额度', reset: '清零用量', settings: '修改全局设置' };
        const events = res.events || [];
        $('hist-pane-audit').innerHTML = events.length
          ? events.map(ev => '<div class="audit-row"><div class="audit-row-top"><strong>' + esc(labels[ev.action] || ev.action) + '</strong><span class="cell-sub">' + esc(fmtTime(ev.createdAt)) + '</span></div><div class="audit-row-detail">' + esc(JSON.stringify(ev.details)) + '</div></div>').join('')
          : '<div class="empty-state">暂无审计记录</div>';
      }).catch(err => {
        $('hist-pane-audit').innerHTML = '<div class="inline-error">' + esc(err.message) + '</div>';
      });
    }
    if (!$('tts-history-dialog').open) $('tts-history-dialog').showModal();
  }

  $('btn-open-tts-recent').onclick = () => openTtsHistoryDialog('recent');
  $('btn-open-tts-audit').onclick = () => openTtsHistoryDialog('audit');
  $('hist-tab-recent').onclick = () => openTtsHistoryDialog('recent');
  $('hist-tab-audit').onclick = () => openTtsHistoryDialog('audit');
  $('btn-tts-hist-x').onclick = $('btn-tts-hist-close').onclick = () => $('tts-history-dialog').close();

  function openTtsLicenseDialog(kind, license) {
    ttsDlgMode = kind;
    ttsDlgLicense = license;
    $('tts-lic-error').hidden = true;
    $('tts-pane-quota').hidden = kind !== 'quota';
    $('tts-pane-bonus').hidden = kind !== 'bonus';
    $('tts-pane-audit').hidden = kind !== 'audit';
    $('btn-tts-lic-submit').hidden = kind === 'audit';

    const who = '#' + license.id + (license.label ? ' ' + license.label : '') + (license.broadcasterName ? ' · 主播 ' + license.broadcasterName : '');
    $('tts-lic-title').textContent = { quota: '⚙️ 设置卡密额度', bonus: '＋ 增减额外额度', audit: '📋 卡密额度审计记录' }[kind];
    $('tts-lic-sub').textContent = who + (kind === 'bonus' ? '（当前额外额度：' + fmtNum(license.bonusChars) + ' 字）' : '');

    if (kind === 'quota') {
      document.querySelectorAll('.dflt-day').forEach(el => { el.textContent = fmtNum(ttsState.settings.licenseDailyChars); });
      document.querySelectorAll('.dflt-month').forEach(el => { el.textContent = fmtNum(ttsState.settings.licenseMonthlyChars); });
      $('q-daily').value = license.dailyLimit ?? '';
      $('q-monthly').value = license.monthlyLimit ?? '';
      $('q-disabled').checked = !!license.ttsDisabled;
      $('q-note').value = license.note || '';
    } else if (kind === 'bonus') {
      $('b-delta').value = '';
      $('b-note').value = '';
    } else if (kind === 'audit') {
      $('tts-pane-audit').innerHTML = '<div class="empty-state">正在读取...</div>';
      ttsApi('/licenses/' + license.id + '/audit').then(res => {
        const labels = { quota: '设置额度', bonus: '增减额外额度', reset: '清零用量', settings: '修改全局设置' };
        const events = res.events || [];
        $('tts-pane-audit').innerHTML = events.length
          ? events.map(ev => '<div class="audit-row"><div class="audit-row-top"><strong>' + esc(labels[ev.action] || ev.action) + '</strong><span class="cell-sub">' + esc(fmtTime(ev.createdAt)) + '</span></div><div class="audit-row-detail">' + esc(JSON.stringify(ev.details)) + '</div></div>').join('')
          : '<div class="empty-state">该卡密暂无额度变更记录</div>';
      }).catch(err => {
        $('tts-pane-audit').innerHTML = '<div class="inline-error">' + esc(err.message) + '</div>';
      });
    }
    $('tts-license-dialog').showModal();
  }

  $('tts-license-body').addEventListener('click', e => {
    const btn = e.target.closest('button[data-tts-act]');
    if (!btn) return;
    const id = Number(btn.closest('tr')?.dataset.ttsLic);
    const license = ttsState?.licenses?.find(l => l.id === id);
    if (!license) return;
    const act = btn.dataset.ttsAct;
    if (act === 'reset-day') {
      if (!confirm('把 #' + id + ' 今日已用的 ' + fmtNum(license.dayUsed) + ' 字清零？（已耗掉的额外额度不退）')) return;
      runGuarded(async () => {
        await ttsApi('/licenses/' + id + '/reset', 'POST', { scope: 'day' });
        await loadAll(true);
        showToast('已清零 #' + id + ' 今日 TTS 用量');
      });
      return;
    }
    openTtsLicenseDialog(act, license);
  });

  document.querySelectorAll('[data-add]').forEach(btn => {
    btn.onclick = () => {
      $('b-delta').value = String((Math.round(Number($('b-delta').value)) || 0) + Number(btn.dataset.add));
    };
  });

  $('btn-tts-lic-x').onclick = $('btn-tts-lic-cancel').onclick = () => $('tts-license-dialog').close();
  $('tts-lic-form').onsubmit = async e => {
    e.preventDefault();
    if (!ttsDlgLicense) return;
    $('tts-lic-error').hidden = true;
    const numOrNull = v => String(v || '').trim() === '' ? null : Math.max(0, Math.round(Number(v)));
    try {
      if (ttsDlgMode === 'quota') {
        await ttsApi('/licenses/' + ttsDlgLicense.id, 'PUT', {
          dailyLimit: numOrNull($('q-daily').value),
          monthlyLimit: numOrNull($('q-monthly').value),
          disabled: $('q-disabled').checked,
          note: $('q-note').value,
        });
        $('tts-license-dialog').close();
        await loadAll(true);
        showToast('已更新 #' + ttsDlgLicense.id + ' 的 TTS 额度设置');
      } else if (ttsDlgMode === 'bonus') {
        const delta = Math.round(Number($('b-delta').value));
        if (!delta) throw new Error('请输入要增加或扣减的字数');
        const res = await ttsApi('/licenses/' + ttsDlgLicense.id + '/bonus', 'POST', { delta, note: $('b-note').value });
        $('tts-license-dialog').close();
        await loadAll(true);
        showToast('#' + ttsDlgLicense.id + ' 当前额外额度：' + fmtNum(res.quota.bonusChars) + ' 字');
      }
    } catch (err) {
      $('tts-lic-error').textContent = err.message || String(err);
      $('tts-lic-error').hidden = false;
    }
  };

  // ---------- 顶部与筛选事件绑定 ----------
  $('tab-voices').onclick = () => switchTab('voices');
  $('tab-library').onclick = () => switchTab('library');
  $('tab-tts').onclick = () => switchTab('tts');
  $('kpi-voices').onclick = () => switchTab('voices');
  $('kpi-library').onclick = () => switchTab('library');
  $('kpi-tts').onclick = () => switchTab('tts');
  $('kpi-cache').onclick = $('btn-open-jobs').onclick = () => { renderJobsDialog(); $('jobs-dialog').showModal(); };
  $('btn-jobs-x').onclick = $('btn-jobs-close').onclick = () => $('jobs-dialog').close();
  $('btn-jobs-refresh').onclick = () => runGuarded(() => loadAll(false));
  $('btn-refresh').onclick = () => runGuarded(() => loadAll(false));

  $('voice-search').oninput = $('voice-filter').onchange = renderVoicesTab;
  $('clip-search').oninput = $('clip-only-missing').onchange = renderVoicesTab;
  $('lib-search').oninput = $('lib-status-filter').onchange = $('lib-source-filter').onchange = renderLibraryTab;
  $('tts-search').oninput = $('tts-only-used').onchange = renderTtsTab;

  // 键盘回车触发 KPI 卡
  for (const kpiId of ['kpi-voices', 'kpi-library', 'kpi-tts', 'kpi-cache']) {
    $(kpiId).onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $(kpiId).click(); } };
  }

  switchTab(activeTab);
  loadAll(false);

  // 自动定时刷新（有弹窗打开、正在编辑设置或页面隐藏时跳过）
  setInterval(() => {
    if (busy || document.hidden) return;
    if (document.querySelector('dialog[open]')) return;
    if (document.activeElement?.closest('#tts-settings-form')) return;
    loadAll(true);
  }, 10000);
})();
`;
