import { escapeAdminAttribute } from './admin-page.js';

export function buildBroadcasterAdminPage(csrfToken: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="dnf-admin-csrf" content="${escapeAdminAttribute(csrfToken)}">
  <title>DNF 主播管理</title>
  <link rel="stylesheet" href="/admin/broadcasters/style.css">
</head>
<body class="bc-body">
  <div class="bc-shell">
    <header class="bc-topbar">
      <div class="bc-brand">
        <div class="bc-logo">📡</div>
        <div class="bc-brand-copy">
          <div class="bc-title-row">
            <h1>DNF 主播管理</h1>
            <a class="bc-nav-link" href="/admin">管理首页</a>
            <a class="bc-nav-link" href="/admin/licenses">密钥管理</a>
            <a class="bc-nav-link" href="/admin/library">公共库管理</a>
            <a class="bc-nav-link" href="/admin/voices">声音管理</a>
          </div>
          <p class="bc-sub">可视化实时同步流向 · 实况比分监控 · 授权密钥与封禁风控</p>
        </div>
      </div>
      <div class="bc-top-actions">
        <div class="bc-live-pill">
          <i class="live-dot"></i>
          <span id="refresh-status" role="status">正在读取</span>
        </div>
        <button id="btn-open-maint" type="button" class="btn-ghost">🧹 维护清理</button>
        <button id="refresh-broadcasters" type="button" class="btn-primary">🔄 刷新</button>
      </div>
    </header>

    <section class="bc-kpi-grid" id="kpi-grid"></section>

    <!-- 可视化实时同步关系区（限高垂直滚动 + 一键收起） -->
    <section class="bc-sync-card">
      <div class="bc-sync-head">
        <div class="bc-sync-title-wrap">
          <strong>⚡ 实时同步关系</strong>
          <span id="sync-badge" class="pill pill-primary">0 条活跃</span>
          <span class="bc-sync-tip">箭头方向 = 数据流向（数据源端 ➔ 跟随端），点击任意节点直接查看赛况</span>
        </div>
        <div class="bc-sync-controls">
          <div class="bc-tabs" role="tablist">
            <button id="tab-sync" type="button" class="bc-tab active">🔀 实时同步 (<span id="relation-count">0</span>)</button>
            <button id="tab-history" type="button" class="bc-tab">🕘 24小时记录 (<span id="history-count">0</span>)</button>
          </div>
          <button id="btn-toggle-sync" type="button" class="btn-ghost btn-sm">收起 ▲</button>
        </div>
      </div>
      <div id="sync-panel" class="bc-sync-body"></div>
      <div id="history-panel" class="bc-sync-body" hidden></div>
    </section>

    <!-- 主工作区：左右独立垂直滚动 -->
    <main class="bc-workspace">
      <aside class="bc-dir-card">
        <div class="bc-dir-head">
          <div class="bc-dir-title">
            <strong>主播大厅</strong>
            <span id="broadcaster-count" class="bc-muted">0</span>
          </div>
          <input id="search-input" type="search" placeholder="搜索主播 / IP / 地区 / 版本 / 密钥备注..." autocomplete="off">
          <div id="dir-filters" class="bc-dir-filters"></div>
        </div>
        <div id="broadcaster-list" class="bc-dir-list"></div>
      </aside>

      <section class="bc-detail-pane" id="detail-pane">
        <div id="empty-state" class="bc-empty">请在左侧主播大厅或上方实时同步关系中选择一位主播</div>
        <div id="detail-content" class="bc-detail-stack" hidden>
          <!-- 1. 主播头卡 -->
          <div class="bc-card">
            <div class="bc-detail-head">
              <div class="bc-detail-left">
                <div id="detail-avatar" class="bc-avatar-lg">主</div>
                <div class="bc-detail-copy">
                  <div class="bc-detail-title-row">
                    <h2 id="detail-name"></h2>
                    <span id="detail-online-pill" class="pill pill-ok"></span>
                    <span id="detail-version-pill" class="pill pill-muted mono"></span>
                    <span id="detail-perm-pill" class="pill pill-muted" hidden></span>
                  </div>
                  <p id="detail-meta" class="bc-muted"></p>
                </div>
              </div>
              <div class="bc-detail-actions">
                <button id="btn-open-ban" type="button" class="btn-danger">🛡️ 封号管理</button>
                <button id="delete-button" type="button" class="btn-ghost">🗑️ 删除离线数据</button>
              </div>
            </div>
            <div id="detail-sync-bar" class="bc-detail-sync-bar" hidden></div>
          </div>

          <!-- 2. 实时赛况快照（视觉置顶） -->
          <div class="bc-card">
            <div class="bc-score-head">
              <div class="bc-score-title">
                <strong>🏆 实时赛况快照</strong>
                <span id="pick-badge" class="pill pill-muted" hidden></span>
              </div>
              <div id="score-board" class="bc-scoreboard">暂无有效比赛快照</div>
            </div>
            <div id="teams" class="bc-teams"></div>
          </div>

          <!-- 3. 网络归属与关联密钥（双列） -->
          <div class="bc-info-grid">
            <div class="bc-card">
              <div class="bc-card-label">🌐 网络与设备归属</div>
              <div class="bc-net-grid">
                <div class="bc-kv"><span>当前 IP</span><strong id="current-ip" class="mono">暂无</strong></div>
                <div class="bc-kv"><span>最后 IP</span><strong id="last-ip" class="mono">暂无</strong></div>
                <div class="bc-kv bc-kv-full"><span>IP 归属地区</span><strong id="ip-region">未知地区</strong></div>
              </div>
            </div>

            <div class="bc-card">
              <div class="bc-card-head-row">
                <span class="bc-card-label">🔑 关联授权密钥</span>
                <span id="license-meta" class="bc-muted">未关联密钥</span>
              </div>
              <div class="bc-key-bar">
                <code id="license-key-display" class="mono bc-key-code">未关联密钥</code>
                <div class="bc-key-btns">
                  <button id="btn-toggle-key" type="button" class="btn-ghost btn-sm" hidden>👁️</button>
                  <button id="btn-copy-key" type="button" class="btn-ghost btn-sm" hidden>📋</button>
                </div>
              </div>
              <div class="bc-bind-row">
                <select id="license-select" aria-label="选择主播对应密钥"></select>
                <button id="bind-license" type="button" class="btn-ghost">绑定 / 换绑</button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- 弹窗：封号与解封 -->
  <dialog id="ban-dialog" class="bc-dialog" aria-labelledby="ban-title">
    <form id="ban-form" class="bc-dialog-form">
      <div class="bc-dialog-head">
        <div>
          <h2 id="ban-title">🛡️ 封号与连接风控</h2>
          <p id="ban-subtitle" class="bc-muted"></p>
        </div>
        <button type="button" class="btn-ghost btn-icon" data-close="ban-dialog">✕</button>
      </div>
      <div id="ban-summary-box" class="bc-ban-box">
        <span>当前客户端状态</span>
        <strong id="ban-status">正常</strong>
      </div>
      <label class="bc-field">
        <span>封禁时长</span>
        <select id="ban-duration">
          <option value="day">1 天</option>
          <option value="week">1 周</option>
          <option value="month">1 个月</option>
          <option value="year">1 年</option>
          <option value="permanent">永久封禁</option>
          <option value="custom">自定义截止时间</option>
        </select>
      </label>
      <label id="ban-custom-field" class="bc-field" hidden>
        <span>封禁截止时间</span>
        <input id="ban-custom-until" type="datetime-local">
      </label>
      <p class="bc-muted">封号后，这台客户端的授权登录、云端连接、实时同步和 OCR 识别均立即不可用。</p>
      <div class="bc-dialog-foot bc-foot-between">
        <button id="unban-button" type="button" class="btn-ghost">解除封禁</button>
        <div class="bc-foot-right">
          <button type="button" class="btn-ghost" data-close="ban-dialog">取消</button>
          <button id="ban-button" type="submit" class="btn-danger">封号并断开</button>
        </div>
      </div>
    </form>
  </dialog>

  <!-- 弹窗：维护清理 -->
  <dialog id="maint-dialog" class="bc-dialog" aria-labelledby="maint-title">
    <div class="bc-dialog-form">
      <div class="bc-dialog-head">
        <div>
          <h2 id="maint-title">🧹 后台维护清理</h2>
          <p class="bc-muted">低频危险清理操作收进弹窗，防止日常巡检误触</p>
        </div>
        <button type="button" class="btn-ghost btn-icon" data-close="maint-dialog">✕</button>
      </div>
      <div class="bc-maint-row">
        <div>
          <strong>清理过期同步记录</strong>
          <p class="bc-muted">清除超过 24 小时的历史同步日志，不影响在线主播与实时同步。</p>
        </div>
        <button id="cleanup-expired" type="button" class="btn-ghost">执行</button>
      </div>
      <div class="bc-maint-row">
        <div>
          <strong class="t-danger">清空离线 / 测试数据</strong>
          <p class="bc-muted">移除所有离线主播和临时测试客户端数据；在线正式主播不受影响。</p>
        </div>
        <button id="cleanup-offline" type="button" class="btn-danger">清空</button>
      </div>
    </div>
  </dialog>

  <div id="toast" class="bc-toast" role="status"></div>
  <script src="/admin/broadcasters/app.js" defer></script>
</body>
</html>`;
}

export const BROADCASTER_ADMIN_CSS = String.raw`
:root {
  color-scheme: dark;
  --bg: #0b0f17;
  --card: #121824;
  --surface: #171f2e;
  --surface-hover: #1e283b;
  --line: #263147;
  --line-strong: #364666;
  --text: #e6edf7;
  --muted: #8b9bb4;
  --primary: #4da3ff;
  --primary-fg: #071220;
  --success: #34d399;
  --warn: #fbbf24;
  --danger: #f87171;
}
* { box-sizing: border-box; }
html, body {
  margin: 0; padding: 0;
  background: var(--bg); color: var(--text);
  font-family: "Microsoft YaHei UI", "PingFang SC", system-ui, -apple-system, sans-serif;
  font-size: 13.5px; line-height: 1.48;
}
button, input, select { font: inherit; color: inherit; }
.mono { font-family: ui-monospace, SFMono-Regular, Consolas, Menlo, monospace; }
.bc-muted { color: var(--muted); font-size: 12px; margin: 2px 0 0; }
.t-danger { color: var(--danger); }
[hidden] { display: none !important; }

/* 固定 100vh 宽屏应用布局（90% 黄金密度） */
.bc-body { height: 100vh; overflow: hidden; }
.bc-shell {
  max-width: 1760px; width: 100%; height: 100%; margin: 0 auto;
  padding: 14px 22px; display: flex; flex-direction: column; gap: 11px;
}

.bc-topbar {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; padding-bottom: 11px; border-bottom: 1px solid var(--line);
}
.bc-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.bc-logo {
  width: 39px; height: 39px; border-radius: 10px; flex-shrink: 0;
  display: grid; place-items: center; font-size: 18px;
  background: rgba(77,163,255,0.16); border: 1px solid rgba(77,163,255,0.36);
}
.bc-brand-copy { min-width: 0; }
.bc-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.bc-title-row h1 { margin: 0; font-size: 19px; font-weight: 700; }
.bc-nav-link {
  color: var(--muted); font-size: 13px; text-decoration: none;
  padding: 3px 9px; border-radius: 7px; border: 1px solid transparent;
}
.bc-nav-link:hover { color: var(--text); border-color: var(--line); background: var(--surface); }
.bc-sub { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
.bc-top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bc-live-pill {
  display: inline-flex; align-items: center; gap: 7px; padding: 6px 11px;
  border-radius: 8px; background: var(--surface); border: 1px solid var(--line);
  font-size: 12px; color: var(--muted);
}
.live-dot {
  width: 8px; height: 8px; border-radius: 50%; background: var(--success);
  box-shadow: 0 0 8px rgba(52,211,153,0.75); display: inline-block;
  animation: pulseDot 1.8s ease-in-out infinite;
}
@keyframes pulseDot { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.84); } }
@keyframes flowDash { to { stroke-dashoffset: -24; } }
.sync-flow-line { stroke-dasharray: 6 6; animation: flowDash 1.1s linear infinite; }

/* 按钮 */
.btn-ghost, .btn-primary, .btn-danger {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  padding: 6px 12px; border-radius: 8px; font-size: 13px; font-weight: 500;
  cursor: pointer; white-space: nowrap; transition: 140ms ease;
}
.btn-ghost { background: var(--surface); border: 1px solid var(--line); color: var(--text); }
.btn-ghost:hover:not(:disabled) { background: var(--surface-hover); border-color: var(--line-strong); }
.btn-primary { background: var(--primary); border: 1px solid transparent; color: var(--primary-fg); font-weight: 700; }
.btn-primary:hover:not(:disabled) { filter: brightness(1.08); }
.btn-danger { background: transparent; border: 1px solid rgba(248,113,113,0.42); color: var(--danger); }
.btn-danger:hover:not(:disabled) { background: rgba(248,113,113,0.14); }
.btn-sm { padding: 4px 10px; font-size: 12px; border-radius: 7px; }
.btn-icon { width: 31px; height: 31px; padding: 0; }
button:disabled { opacity: 0.42; cursor: not-allowed; }

/* 胶囊徽标 */
.pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px;
  border-radius: 999px; font-size: 11.5px; font-weight: 600; white-space: nowrap;
}
.pill-ok { background: rgba(52,211,153,0.14); color: var(--success); border: 1px solid rgba(52,211,153,0.36); }
.pill-primary { background: rgba(77,163,255,0.16); color: var(--primary); border: 1px solid rgba(77,163,255,0.38); }
.pill-warn { background: rgba(251,191,36,0.16); color: var(--warn); border: 1px solid rgba(251,191,36,0.38); }
.pill-danger { background: rgba(248,113,113,0.14); color: var(--danger); border: 1px solid rgba(248,113,113,0.38); }
.pill-muted { background: rgba(139,155,180,0.12); color: var(--muted); border: 1px solid var(--line); }

/* KPI */
.bc-kpi-grid {
  flex-shrink: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;
}
.bc-kpi {
  background: var(--card); border: 1px solid var(--line); border-radius: 12px;
  padding: 11px 15px; text-align: left; cursor: pointer; transition: 140ms ease;
}
.bc-kpi:hover { border-color: var(--primary); background: var(--surface); }
.bc-kpi-title { font-size: 13px; color: var(--muted); font-weight: 500; }
.bc-kpi-val { font-size: 25px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; line-height: 1.15; }
.bc-kpi-sub { font-size: 12px; color: var(--muted); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 实时同步关系可视化面板 */
.bc-sync-card {
  flex-shrink: 0; background: var(--card); border: 1px solid var(--line); border-radius: 13px; overflow: hidden;
}
.bc-sync-head {
  padding: 9px 14px; border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
}
.bc-sync-title-wrap { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 14px; }
.bc-sync-tip { font-size: 12px; color: var(--muted); }
.bc-sync-controls { display: flex; align-items: center; gap: 7px; }
.bc-tabs {
  display: inline-flex; gap: 4px; padding: 3px; border-radius: 8px;
  background: var(--bg); border: 1px solid var(--line);
}
.bc-tab {
  padding: 4px 10px; border: 0; border-radius: 6px; font-size: 12px; font-weight: 600;
  background: transparent; color: var(--muted); cursor: pointer;
}
.bc-tab:hover { color: var(--text); }
.bc-tab.active { background: var(--primary); color: var(--primary-fg); }

.bc-sync-body {
  padding: 10px 14px; max-height: 200px; overflow-y: auto;
  scrollbar-width: thin; scrollbar-color: rgba(139,155,180,0.35) transparent;
}
.bc-sync-body::-webkit-scrollbar, .bc-dir-list::-webkit-scrollbar, .bc-detail-pane::-webkit-scrollbar { width: 6px; }
.bc-sync-body::-webkit-scrollbar-thumb, .bc-dir-list::-webkit-scrollbar-thumb, .bc-detail-pane::-webkit-scrollbar-thumb {
  background: rgba(139,155,180,0.35); border-radius: 999px;
}

.sync-group-list { display: flex; flex-direction: column; gap: 10px; }
.sync-group {
  display: grid; grid-template-columns: minmax(220px, 320px) minmax(0, 1fr); gap: 12px; align-items: center;
  padding: 10px 12px; border-radius: 12px; background: var(--surface); border: 1px solid var(--line);
}
.sync-source-node {
  padding: 10px 12px; border-radius: 10px; background: var(--card); border: 1px solid var(--line);
  cursor: pointer; transition: 130ms ease;
}
.sync-source-node:hover, .sync-source-node.active { border-color: var(--success); }
.sync-node-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 7px; }
.sync-node-main { display: flex; align-items: center; gap: 9px; min-width: 0; }
.sync-avatar {
  width: 36px; height: 36px; border-radius: 9px; flex-shrink: 0;
  display: grid; place-items: center; font-weight: 800; font-size: 15px;
}
.sync-avatar.src { background: rgba(52,211,153,0.16); color: var(--success); border: 1px solid rgba(52,211,153,0.36); }
.sync-avatar.dst { background: rgba(77,163,255,0.16); color: var(--primary); border: 1px solid rgba(77,163,255,0.36); }
.sync-node-copy { min-width: 0; }
.sync-node-name { font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sync-node-sub { font-size: 12.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
.sync-source-foot { margin-top: 8px; padding-top: 7px; border-top: 1px solid var(--line); display: flex; justify-content: flex-end; }

.sync-branches { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.sync-branch { display: flex; align-items: center; gap: 8px; min-width: 0; }
.sync-arrow { flex-shrink: 0; display: flex; align-items: center; }
.sync-viewer-node {
  flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 11px; border-radius: 10px; background: var(--card); border: 1px solid var(--line);
  cursor: pointer; transition: 130ms ease;
}
.sync-viewer-node:hover, .sync-viewer-node.active { border-color: var(--primary); }
.sync-viewer-node.conflict { border-color: rgba(251,191,36,0.55); background: rgba(251,191,36,0.06); }

.history-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 8px; }
.history-card {
  padding: 9px 11px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line);
  font-size: 12px;
}
.history-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; }
.history-sub { display: flex; justify-content: space-between; color: var(--muted); font-size: 11px; margin-top: 5px; }

/* 下方双栏固定滚动（左右底边严格齐平，90% 黄金密度） */
.bc-workspace {
  flex: 1 1 auto; min-height: 0; display: grid;
  grid-template-columns: 350px minmax(0, 1fr); gap: 12px; align-items: stretch;
}
.bc-dir-card {
  background: var(--card); border: 1px solid var(--line); border-radius: 13px;
  display: flex; flex-direction: column; min-height: 0; height: 100%; overflow: hidden;
}
.bc-dir-head {
  flex-shrink: 0; padding: 12px; border-bottom: 1px solid var(--line);
  display: flex; flex-direction: column; gap: 8px;
}
.bc-dir-title { display: flex; align-items: center; justify-content: space-between; font-size: 14.5px; }
.bc-dir-head input {
  width: 100%; background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
  padding: 6px 10px; font-size: 13px; outline: none;
}
.bc-dir-head input:focus { border-color: var(--primary); }
.bc-dir-filters { display: flex; gap: 5px; flex-wrap: wrap; }
.dir-chip {
  padding: 3px 9px; border-radius: 6px; font-size: 12px; border: 1px solid var(--line);
  background: var(--surface); color: var(--muted); cursor: pointer;
}
.dir-chip:hover { color: var(--text); }
.dir-chip.active { background: var(--primary); color: var(--primary-fg); border-color: transparent; font-weight: 700; }
.bc-dir-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 5px; }

.dir-row {
  width: 100%; text-align: left; padding: 9px 10px; border-radius: 10px;
  border: 1px solid transparent; background: transparent; cursor: pointer;
  display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; transition: 120ms ease;
}
.dir-row:hover { background: var(--surface); border-color: var(--line); }
.dir-row.active { background: rgba(77,163,255,0.12); border-color: rgba(77,163,255,0.45); }
.dir-row-left { display: flex; align-items: flex-start; gap: 9px; min-width: 0; flex: 1; }
.dir-avatar-wrap { position: relative; flex-shrink: 0; }
.dir-avatar {
  width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center;
  background: var(--surface); border: 1px solid var(--line); font-weight: 700; font-size: 13px;
}
.dir-row.offline .dir-avatar { opacity: 0.5; }
.dir-dot {
  width: 9px; height: 9px; border-radius: 50%; position: absolute; right: -2px; bottom: -2px;
  border: 2px solid var(--card); background: var(--muted);
}
.dir-row.online .dir-dot { background: var(--success); }
.dir-row.banned .dir-dot { background: var(--danger); }
.dir-copy { min-width: 0; flex: 1; }
.dir-name-line { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dir-name { font-size: 13.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dir-row.offline .dir-name { color: var(--muted); }
.dir-ver { font-size: 11px; padding: 1px 5px; border-radius: 5px; background: var(--surface); border: 1px solid var(--line); color: var(--muted); }
.dir-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dir-tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.dir-rev { font-size: 11px; color: var(--muted); flex-shrink: 0; }

/* 右侧详情：高度撑满 100%，与左侧主播大厅底部严格对齐！ */
.bc-detail-pane {
  min-height: 0; height: 100%; overflow-y: auto; padding-right: 4px;
  display: flex; flex-direction: column;
}
.bc-detail-stack {
  flex: 1 1 auto; min-height: 100%;
  display: flex; flex-direction: column; gap: 12px;
}
.bc-card { background: var(--card); border: 1px solid var(--line); border-radius: 13px; padding: 14px 16px; }
.bc-detail-stack > .bc-card:nth-child(2) {
  flex: 1 1 auto; display: flex; flex-direction: column;
}
.bc-empty {
  flex: 1 1 auto; display: grid; place-items: center;
  background: var(--card); border: 1px solid var(--line); border-radius: 13px;
  padding: 50px 20px; text-align: center; color: var(--muted); font-size: 14px;
}
.bc-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.bc-detail-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.bc-avatar-lg {
  width: 44px; height: 44px; border-radius: 11px; flex-shrink: 0;
  display: grid; place-items: center; font-weight: 800; font-size: 18px;
  background: rgba(77,163,255,0.16); color: var(--primary); border: 1px solid rgba(77,163,255,0.36);
}
.bc-detail-copy { min-width: 0; }
.bc-detail-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bc-detail-title-row h2 { margin: 0; font-size: 18px; font-weight: 700; }
.bc-detail-actions { display: flex; gap: 7px; flex-wrap: wrap; }
.bc-detail-sync-bar {
  margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
}

/* 实况比分与阵容 */
.bc-score-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.bc-score-title { display: flex; align-items: center; gap: 8px; font-size: 14.5px; }
.bc-scoreboard {
  display: inline-flex; align-items: center; gap: 12px; padding: 6px 15px;
  border-radius: 10px; background: var(--surface); border: 1px solid var(--line);
  font-size: 13px; color: var(--muted); font-weight: 600;
}
.sb-red { color: var(--danger); font-weight: 900; font-size: 21px; line-height: 1; }
.sb-blue { color: var(--primary); font-weight: 900; font-size: 21px; line-height: 1; }
.bc-teams { flex: 1 1 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: stretch; }
.team-card {
  background: var(--surface); border: 1px solid var(--line); border-radius: 11px; overflow: hidden;
  display: flex; flex-direction: column;
}
.team-card.red { border-top: 3px solid var(--danger); }
.team-card.blue { border-top: 3px solid var(--primary); }
.team-head {
  padding: 9px 12px; border-bottom: 1px solid var(--line);
  display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 700;
}
.team-card.red .team-head span:first-child { color: var(--danger); }
.team-card.blue .team-head span:first-child { color: var(--primary); }
.player-item {
  flex: 1 1 auto; padding: 9px 12px; border-bottom: 1px solid rgba(255,255,255,0.06);
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.player-item:last-child { border-bottom: 0; }
.player-id { min-width: 0; flex: 1; }
.player-id strong { display: block; font-size: 14.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.player-id small { display: block; font-size: 11.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; }
.player-stats { display: flex; gap: 5px; flex-shrink: 0; font-size: 12px; }
.stat-tag {
  min-width: 46px; text-align: center; padding: 3px 7px; border-radius: 6px;
  background: var(--card); border: 1px solid var(--line); font-weight: 600;
}

/* 底部网络与密钥双卡：等高、内部上下严丝合缝对齐 */
.bc-info-grid { flex-shrink: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: stretch; }
.bc-info-grid > .bc-card { display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
.bc-card-label { font-size: 13px; font-weight: 700; color: var(--muted); margin-bottom: 0; display: block; }
.bc-card-head-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.bc-net-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; flex: 1; }
.bc-kv { padding: 8px 11px; border-radius: 9px; background: var(--surface); border: 1px solid var(--line); display: flex; flex-direction: column; justify-content: center; }
.bc-kv-full { grid-column: 1 / -1; }
.bc-kv span { display: block; font-size: 11.5px; color: var(--muted); }
.bc-kv strong { display: block; font-size: 13.5px; margin-top: 3px; overflow-wrap: anywhere; }
.bc-key-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 41px; padding: 6px 10px; border-radius: 9px; background: var(--bg); border: 1px solid var(--line);
}
.bc-key-code { font-size: 13px; color: var(--success); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bc-key-btns { display: flex; gap: 5px; flex-shrink: 0; }
.bc-bind-row { display: flex; gap: 8px; align-items: stretch; }
.bc-bind-row select {
  flex: 1; min-width: 0; min-height: 36px; background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
  padding: 5px 9px; font-size: 12.5px; outline: none;
}

/* 弹窗 & Toast */
.bc-dialog {
  width: min(460px, calc(100vw - 24px)); padding: 0; border: 1px solid var(--line-strong);
  border-radius: 16px; background: var(--card); color: var(--text);
  box-shadow: 0 24px 60px rgba(0,0,0,0.6);
}
.bc-dialog::backdrop { background: rgba(5,8,14,0.68); backdrop-filter: blur(4px); }
.bc-dialog-form { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; }
.bc-dialog-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
.bc-dialog-head h2 { margin: 0; font-size: 16px; }
.bc-ban-box {
  display: flex; align-items: center; justify-content: space-between; padding: 10px 12px;
  border-radius: 10px; background: var(--surface); border: 1px solid var(--line); font-size: 12px;
}
.bc-ban-box.is-banned { border-color: rgba(248,113,113,0.45); color: var(--danger); }
.bc-field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.bc-field span { color: var(--muted); }
.bc-field select, .bc-field input {
  background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 7px 10px; font-size: 12px;
}
.bc-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--line); }
.bc-foot-between { justify-content: space-between; }
.bc-foot-right { display: flex; gap: 8px; }
.bc-maint-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 12px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line);
}
.bc-toast {
  position: fixed; right: 20px; bottom: 20px; z-index: 60;
  max-width: 420px; padding: 10px 15px; border-radius: 10px;
  background: var(--card); border: 1px solid var(--primary); color: var(--text);
  box-shadow: 0 12px 30px rgba(0,0,0,0.5); font-size: 13px;
  opacity: 0; pointer-events: none; transform: translateY(8px); transition: 180ms ease;
}
.bc-toast.show { opacity: 1; transform: none; }

@media (max-width: 1024px) {
  .bc-body { height: auto; overflow: auto; }
  .bc-shell { height: auto; padding: 12px; }
  .bc-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bc-workspace { grid-template-columns: 1fr; }
  .bc-dir-list { max-height: 360px; }
  .bc-teams, .bc-info-grid, .sync-group { grid-template-columns: 1fr; }
}
`;

export const BROADCASTER_ADMIN_JS = String.raw`
(() => {
  'use strict';
  const csrf = document.querySelector('meta[name="dnf-admin-csrf"]')?.content || '';
  const $ = id => document.getElementById(id);

  let state = { broadcasters: [], unregisteredDevices: [], relations: [], history: [] };
  let licenses = [];
  const revealedKeys = new Map();
  const keyErrors = new Map();
  const revealingKeys = new Set();
  let selectedId = '';
  let query = '';
  let dirFilter = 'all';
  let activeSyncTab = 'sync';
  let syncCollapsed = false;
  let showFullKey = false;
  let refreshPending = false;
  let toastTimer = 0;

  const text = (el, val) => { if (el) el.textContent = String(val ?? ''); };
  const versionText = item => item?.clientVersion ? 'v' + String(item.clientVersion).replace(/^v/i, '') : '版本未知';
  const formatTime = sec => sec ? new Date(sec * 1000).toLocaleString('zh-CN', { hour12: false }) : '暂无';
  const formatLocalInput = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const formatBanStatus = ban => !ban ? '正常' : ban.expiresAt ? '已封禁至 ' + formatTime(ban.expiresAt) : '永久封禁';
  const maskKey = k => k.length > 12 ? k.slice(0, 8) + '••••' + k.slice(-4) : k;
  const formatDurationSince = sec => {
    if (!sec) return '';
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - sec);
    if (diff < 60) return '已同步 ' + diff + ' 秒';
    if (diff < 3600) return '已同步 ' + Math.floor(diff / 60) + ' 分钟';
    return '已同步 ' + Math.floor(diff / 3600) + ' 小时 ' + Math.floor((diff % 3600) / 60) + ' 分';
  };
  const toast = msg => {
    const el = $('toast');
    text(el, msg);
    el?.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el?.classList.remove('show'), 2400);
  };
  const node = (tag, txt, cls) => {
    const el = document.createElement(tag);
    if (txt !== undefined) el.textContent = txt;
    if (cls) el.className = cls;
    return el;
  };
  const confirmDanger = (first, second) => window.confirm(first) && window.prompt(second + '\n请输入“确认”继续：') === '确认';

  async function request(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { 'content-type': 'application/json', 'x-dnf-admin-csrf': csrf, ...(options.headers || {}) },
    });
    const payload = await response.json().catch(() => ({ ok: false, code: 'invalid_response' }));
    if (!response.ok || !payload.ok) throw new Error(payload.code || 'request_failed');
    return payload;
  }

  function allItems() {
    const unreg = (state.unregisteredDevices || []).map(item => ({
      ...item, registered: false, broadcasterName: '未注册名称 · ' + (item.deviceSuffix || item.deviceId.slice(-5)),
      snapshotRevision: 0, receivedAt: null, snapshot: null, lastIp: item.lastIp || null,
    }));
    return (state.broadcasters || []).map(item => ({ ...item, registered: true })).concat(unreg);
  }
  function broadcasterById(id) { return allItems().find(item => item.deviceId === id); }
  function syncRoleOf(deviceId) {
    const incoming = (state.relations || []).filter(r => r.targetDeviceId === deviceId);
    const outgoing = (state.relations || []).find(r => r.viewerDeviceId === deviceId);
    return { incoming, outgoing };
  }
  function isBidirectional(rel) {
    return (state.relations || []).some(o => o.viewerDeviceId === rel.targetDeviceId && o.targetDeviceId === rel.viewerDeviceId);
  }

  function renderKpis() {
    const items = allItems();
    const onlineCount = items.filter(i => i.online).length;
    const rels = state.relations || [];
    const sourceCount = new Set(rels.map(r => r.targetDeviceId)).size;
    const unregCount = items.filter(i => !i.registered).length;
    const banCount = items.filter(i => !!i.ban).length;
    const cards = [
      { title: '在线主播 / 客户端', val: onlineCount, sub: '共 ' + items.length + ' 台 · ' + (items.length - onlineCount) + ' 台离线', cls: 'color:var(--success)', filter: 'online' },
      { title: '实时同步链路', val: rels.length, sub: rels.length ? sourceCount + ' 个数据源端正在向 ' + rels.length + ' 台同步' : '当前无实时同步', cls: 'color:var(--primary)', filter: 'syncing' },
      { title: '未填写名称设备', val: unregCount, sub: '已连接云端但尚未填主播名', cls: 'color:var(--warn)', filter: 'unreg' },
      { title: '封禁中客户端', val: banCount, sub: '授权登录与 OCR 已停用', cls: 'color:var(--danger)', filter: 'banned' },
    ];
    const grid = $('kpi-grid');
    grid.replaceChildren();
    for (const c of cards) {
      const btn = node('button', undefined, 'bc-kpi');
      btn.type = 'button';
      const val = node('div', String(c.val), 'bc-kpi-val');
      val.style.cssText = c.cls;
      btn.append(node('div', c.title, 'bc-kpi-title'), val, node('div', c.sub, 'bc-kpi-sub'));
      btn.addEventListener('click', () => { dirFilter = c.filter; renderDirectory(); });
      grid.append(btn);
    }
  }

  function syncTabVisibility() {
    $('btn-toggle-sync').textContent = syncCollapsed ? '展开 ▼' : '收起 ▲';
    $('tab-sync').classList.toggle('active', activeSyncTab === 'sync');
    $('tab-history').classList.toggle('active', activeSyncTab === 'history');
    if (syncCollapsed) {
      $('sync-panel').hidden = true;
      $('history-panel').hidden = true;
    } else {
      $('sync-panel').hidden = activeSyncTab !== 'sync';
      $('history-panel').hidden = activeSyncTab !== 'history';
    }
  }

  function createFlowArrow(conflict) {
    const wrap = node('div', undefined, 'sync-arrow');
    const color = conflict ? 'var(--warn)' : 'var(--primary)';
    wrap.innerHTML = '<svg width="42" height="18" viewBox="0 0 42 18" style="overflow:visible">' +
      '<line x1="0" y1="9" x2="34" y2="9" stroke="' + color + '" stroke-width="2" class="sync-flow-line"></line>' +
      '<polygon points="32,4 41,9 32,14" fill="' + color + '"></polygon></svg>';
    return wrap;
  }

  function renderSyncPanel() {
    const rels = state.relations || [];
    const hist = state.history || [];
    text($('relation-count'), rels.length);
    text($('history-count'), hist.length);
    text($('sync-badge'), rels.length ? rels.length + ' 条活跃' : '空闲');

    const panel = $('sync-panel');
    panel.replaceChildren();
    if (!rels.length) {
      panel.append(node('div', '当前暂无正在进行的实时同步关系 · 当有主播开启实时同步时，此处将实时展示「数据源端 ➔ 跟随端」流向', 'bc-muted'));
    } else {
      const bySource = new Map();
      for (const r of rels) {
        if (!bySource.has(r.targetDeviceId)) {
          bySource.set(r.targetDeviceId, { sourceId: r.targetDeviceId, sourceName: r.targetName, viewers: [] });
        }
        bySource.get(r.targetDeviceId).viewers.push(r);
      }
      const list = node('div', undefined, 'sync-group-list');
      for (const g of bySource.values()) {
        const groupEl = node('div', undefined, 'sync-group');
        const srcObj = broadcasterById(g.sourceId);
        const isChain = rels.some(r => r.viewerDeviceId === g.sourceId);

        const srcCard = node('div', undefined, 'sync-source-node' + (selectedId === g.sourceId ? ' active' : ''));
        srcCard.addEventListener('click', () => { selectedId = g.sourceId; showFullKey = false; render(); });
        const top = node('div', undefined, 'sync-node-top');
        const srcBadge = node('span', '📡 数据源端', 'pill pill-ok');
        top.append(srcBadge, node('span', isChain ? '⛓ 二级接力' : '广播给 ' + g.viewers.length + ' 人', isChain ? 'pill pill-warn' : 'bc-muted'));
        const main = node('div', undefined, 'sync-node-main');
        const copy = node('div', undefined, 'sync-node-copy');
        copy.append(
          node('div', g.sourceName, 'sync-node-name'),
          node('div', (srcObj ? versionText(srcObj) + ' · ' + (srcObj.region || '未知地区') + ' · ' : '') + g.sourceId, 'sync-node-sub mono'),
        );
        main.append(node('div', g.sourceName.slice(0, 1), 'sync-avatar src'), copy);
        srcCard.append(top, main);

        if (g.viewers.length > 1) {
          const foot = node('div', undefined, 'sync-source-foot');
          const stopAll = node('button', '断开全部 ' + g.viewers.length + ' 路跟随', 'btn-danger btn-sm');
          stopAll.type = 'button';
          stopAll.addEventListener('click', async e => {
            e.stopPropagation();
            if (!window.confirm('确认断开「' + g.sourceName + '」名下全部 ' + g.viewers.length + ' 路实时同步？')) return;
            try {
              for (const v of g.viewers) {
                await request('/admin/api/realtime/' + encodeURIComponent(v.viewerDeviceId) + '/stop', { method: 'POST', body: '{}' });
              }
              toast('已断开全部跟随');
              await refresh();
            } catch (err) { toast('断开失败：' + err.message); }
          });
          foot.append(stopAll);
          srcCard.append(foot);
        }

        const branches = node('div', undefined, 'sync-branches');
        for (const v of g.viewers) {
          const branch = node('div', undefined, 'sync-branch');
          const bidir = isBidirectional(v);
          branch.append(createFlowArrow(bidir));
          const vCard = node('div', undefined, 'sync-viewer-node' + (selectedId === v.viewerDeviceId ? ' active' : '') + (bidir ? ' conflict' : ''));
          vCard.addEventListener('click', () => { selectedId = v.viewerDeviceId; showFullKey = false; render(); });

          const vLeft = node('div', undefined, 'sync-node-main');
          const vCopy = node('div', undefined, 'sync-node-copy');
          const vTitle = node('div', undefined, 'dir-name-line');
          vTitle.append(node('span', v.viewerName, 'sync-node-name'), node('span', '📺 跟随端', 'pill pill-primary'));
          if (bidir) vTitle.append(node('span', '⚠ 双向冲突', 'pill pill-warn'));
          const vObj = broadcasterById(v.viewerDeviceId);
          vCopy.append(vTitle, node('div', formatDurationSince(v.startedAt) + (vObj ? ' · ' + versionText(vObj) : '') + ' · 开始 ' + formatTime(v.startedAt), 'sync-node-sub'));
          vLeft.append(node('div', v.viewerName.slice(0, 1), 'sync-avatar dst'), vCopy);

          const stopBtn = node('button', '⏹ 断开', 'btn-danger btn-sm');
          stopBtn.type = 'button';
          stopBtn.addEventListener('click', e => {
            e.stopPropagation();
            mutate('/admin/api/realtime/' + encodeURIComponent(v.viewerDeviceId) + '/stop', 'POST');
          });
          vCard.append(vLeft, stopBtn);
          branch.append(vCard);
          branches.append(branch);
        }

        groupEl.append(srcCard, branches);
        list.append(groupEl);
      }
      panel.append(list);
    }

    const hPanel = $('history-panel');
    hPanel.replaceChildren();
    if (!hist.length) {
      hPanel.append(node('div', '24 小时内暂无成功同步记录', 'bc-muted'));
    } else {
      const grid = node('div', undefined, 'history-grid');
      for (const item of hist) {
        const card = node('div', undefined, 'history-card');
        const top = node('div', undefined, 'history-top');
        top.append(
          node('span', item.sourceName + ' ➔ ' + item.targetName),
          node('span', item.syncType === 'realtime' ? '实时同步' : '一次性拉取', 'pill ' + (item.syncType === 'realtime' ? 'pill-primary' : 'pill-muted')),
        );
        const sub = node('div', undefined, 'history-sub');
        sub.append(node('span', formatTime(item.createdAt)), node('span', item.merged ? '含本地合并' : '镜像同步'));
        card.append(top, sub);
        grid.append(card);
      }
      hPanel.append(grid);
    }
    syncTabVisibility();
  }

  function renderDirectory() {
    const filters = [
      { id: 'all', label: '全部' },
      { id: 'online', label: '在线' },
      { id: 'syncing', label: '同步中' },
      { id: 'unreg', label: '未注册' },
      { id: 'banned', label: '已封禁' },
    ];
    const fBox = $('dir-filters');
    fBox.replaceChildren();
    for (const f of filters) {
      const b = node('button', f.label, 'dir-chip' + (dirFilter === f.id ? ' active' : ''));
      b.type = 'button';
      b.addEventListener('click', () => { dirFilter = f.id; renderDirectory(); });
      fBox.append(b);
    }

    const items = allItems();
    const visible = items.filter(item => {
      const { incoming, outgoing } = syncRoleOf(item.deviceId);
      if (dirFilter === 'online' && !item.online) return false;
      if (dirFilter === 'syncing' && !incoming.length && !outgoing) return false;
      if (dirFilter === 'unreg' && item.registered) return false;
      if (dirFilter === 'banned' && !item.ban) return false;
      return true;
    });
    const unregCount = items.filter(i => !i.registered).length;
    text($('broadcaster-count'), visible.length + ' / ' + items.length + (unregCount ? '（' + unregCount + ' 未注册）' : ''));

    const list = $('broadcaster-list');
    list.replaceChildren();
    if (!visible.length) {
      list.append(node('div', '暂无匹配的主播或设备', 'bc-muted'));
      return;
    }

    for (const item of visible) {
      const row = node('button', undefined, 'dir-row ' + (item.online ? 'online' : 'offline') + (item.ban ? ' banned' : '') + (item.deviceId === selectedId ? ' active' : ''));
      row.type = 'button';
      const left = node('div', undefined, 'dir-row-left');
      const avWrap = node('div', undefined, 'dir-avatar-wrap');
      avWrap.append(node('div', item.registered ? item.broadcasterName.slice(0, 1) : '💻', 'dir-avatar'), node('i', undefined, 'dir-dot'));
      const copy = node('div', undefined, 'dir-copy');
      const nameLine = node('div', undefined, 'dir-name-line');
      nameLine.append(node('span', item.broadcasterName, 'dir-name'), node('span', versionText(item), 'dir-ver mono'));
      if (item.ban) nameLine.append(node('span', '已封', 'pill pill-danger'));
      copy.append(nameLine);
      copy.append(node('div', (item.region || '未知地区') + ' · ' + (item.currentIp || item.lastIp || 'IP 未知'), 'dir-sub mono'));

      const { incoming, outgoing } = syncRoleOf(item.deviceId);
      if (incoming.length || outgoing) {
        const tags = node('div', undefined, 'dir-tags');
        if (incoming.length) tags.append(node('span', '📡 供 ' + incoming.length + ' 人同步', 'pill pill-ok'));
        if (outgoing) tags.append(node('span', '📺 跟 ' + outgoing.targetName, 'pill pill-primary'));
        copy.append(tags);
      }
      left.append(avWrap, copy);
      row.append(left, node('span', item.registered ? 'r' + (item.snapshotRevision || 0) : '未注册', 'dir-rev mono'));
      row.addEventListener('click', () => { selectedId = item.deviceId; showFullKey = false; render(); });
      list.append(row);
    }
  }

  function renderTeamCard(title, players, side) {
    const card = node('section', undefined, 'team-card ' + side);
    const head = node('div', undefined, 'team-head');
    head.append(node('span', title), node('span', (players?.length || 0) + ' 人上场', 'bc-muted'));
    card.append(head);
    for (const p of players || []) {
      const row = node('div', undefined, 'player-item');
      const idBox = node('div', undefined, 'player-id');
      idBox.append(node('strong', p?.mainName || '未设置'), node('small', (p?.aliases || []).join(' / ') || '无游戏ID'));
      const stats = node('div', undefined, 'player-stats mono');
      stats.append(
        node('span', '杀 ' + (p?.kills || 0), 'stat-tag'),
        node('span', '死 ' + (p?.deaths || 0), 'stat-tag'),
      );
      if (p?.ak) stats.append(node('span', 'AK ' + p.ak, 'pill pill-danger'));
      if ((p?.streak || 0) >= 2) stats.append(node('span', '连' + p.streak, 'pill pill-warn'));
      row.append(idBox, stats);
      card.append(row);
    }
    return card;
  }

  async function revealSelectedKey(item) {
    const licenseId = item?.license?.id;
    if (!licenseId || !item.license.hasKey || revealedKeys.has(licenseId) || revealingKeys.has(licenseId)) return;
    revealingKeys.add(licenseId); keyErrors.delete(licenseId);
    try {
      const result = await request('/admin/api/licenses/' + licenseId + '/reveal', { method: 'POST', body: '{}' });
      if (typeof result.key !== 'string' || !result.key) throw new Error('服务器未返回卡密');
      revealedKeys.set(licenseId, result.key);
    } catch (error) {
      keyErrors.set(licenseId, '读取失败：' + error.message);
    } finally {
      revealingKeys.delete(licenseId);
      const current = broadcasterById(selectedId);
      if (current?.license?.id === licenseId) renderAttribution(current);
    }
  }

  function renderAttribution(item) {
    text($('current-ip'), item.currentIp || (item.online ? '未知' : '当前离线'));
    text($('last-ip'), item.lastIp || '暂无');
    text($('ip-region'), item.region || '未知地区');

    const select = $('license-select');
    const prevValue = select.value;
    const available = licenses.filter(l => l.activatedAt !== null && l.boundDeviceId);
    select.replaceChildren();
    if (!available.length) {
      const opt = node('option', '暂无已激活密钥'); opt.value = ''; select.append(opt);
    } else {
      for (const l of available) {
        const opt = node('option', '#' + l.id + ' · ' + (l.broadcasterGroupName || l.label || '未备注') + ' · ' + l.boundDeviceId);
        opt.value = String(l.id); select.append(opt);
      }
    }
    if (item.license && available.some(l => l.id === item.license.id)) select.value = String(item.license.id);
    else if (prevValue && available.some(l => String(l.id) === prevValue)) select.value = prevValue;

    select.disabled = !available.length || !item.registered;
    $('bind-license').disabled = !available.length || !item.registered;

    const fullLicense = item.license ? licenses.find(l => l.id === item.license.id) : null;
    const permPill = $('detail-perm-pill');
    if (fullLicense) {
      permPill.hidden = false;
      const isDirect = fullLicense.libraryAdmin;
      const isReview = !isDirect && fullLicense.librarySubmitReview;
      permPill.textContent = isDirect ? '管理员直写' : isReview ? '推送·需审核' : '仅同步';
      permPill.className = 'pill ' + (isDirect ? 'pill-warn' : isReview ? 'pill-primary' : 'pill-muted');
    } else {
      permPill.hidden = true;
    }

    text($('license-meta'), item.license
      ? (item.license.source === 'authenticated' ? '登录会话关联' : item.license.source === 'manual' ? '人工绑定' : '自动关联') + ' · #' + item.license.id
      : '未关联密钥');

    const keyEl = $('license-key-display');
    const toggleBtn = $('btn-toggle-key');
    const copyBtn = $('btn-copy-key');
    if (!item.license) {
      text(keyEl, '未关联密钥'); toggleBtn.hidden = true; copyBtn.hidden = true;
    } else if (!item.registered) {
      text(keyEl, '填写主播名称并关联后可查看完整卡密'); toggleBtn.hidden = true; copyBtn.hidden = true;
    } else if (!item.license.hasKey) {
      text(keyEl, '该旧卡暂无可显示密钥'); toggleBtn.hidden = true; copyBtn.hidden = true;
    } else if (revealedKeys.has(item.license.id)) {
      const k = revealedKeys.get(item.license.id);
      text(keyEl, showFullKey ? k : maskKey(k));
      toggleBtn.hidden = false; copyBtn.hidden = false;
      toggleBtn.textContent = showFullKey ? '🙈' : '👁️';
    } else {
      text(keyEl, keyErrors.get(item.license.id) || '正在读取卡密...');
      toggleBtn.hidden = true; copyBtn.hidden = true;
    }
  }

  function renderDetail() {
    const item = broadcasterById(selectedId);
    $('empty-state').hidden = !!item;
    $('detail-content').hidden = !item;
    if (!item) return;

    text($('detail-avatar'), item.registered ? item.broadcasterName.slice(0, 1) : '💻');
    text($('detail-name'), item.broadcasterName);
    const onlinePill = $('detail-online-pill');
    if (item.ban) {
      onlinePill.textContent = formatBanStatus(item.ban);
      onlinePill.className = 'pill pill-danger';
    } else if (item.online) {
      onlinePill.textContent = '● 在线';
      onlinePill.className = 'pill pill-ok';
    } else {
      onlinePill.textContent = '离线';
      onlinePill.className = 'pill pill-muted';
    }
    text($('detail-version-pill'), versionText(item));
    text($('detail-meta'), item.registered
      ? '设备 ' + item.deviceId + ' · 快照更新于 ' + formatTime(item.receivedAt) + ' · r' + (item.snapshotRevision || 0)
      : '设备 ' + item.deviceId + ' · 尚未填写主播名称 · 首次连接 ' + formatTime(item.createdAt) + ' · 最后活动 ' + formatTime(item.lastSeenAt));

    const banBtn = $('btn-open-ban');
    banBtn.textContent = item.ban ? '🛡️ 解封 / 改时长' : '🛡️ 封号管理';
    banBtn.className = item.ban ? 'btn-primary' : 'btn-danger';
    $('delete-button').disabled = item.online || !item.registered;

    // 同步状态横条
    const { incoming, outgoing } = syncRoleOf(item.deviceId);
    const syncBar = $('detail-sync-bar');
    syncBar.replaceChildren();
    if (incoming.length || outgoing) {
      syncBar.hidden = false;
      const tags = node('div', undefined, 'bc-detail-title-row');
      if (incoming.length) tags.append(node('span', '📡 正在向 ' + incoming.map(x => x.viewerName).join('、') + ' 实时广播战绩', 'pill pill-ok'));
      if (outgoing) tags.append(node('span', '📺 正在实时跟随「' + outgoing.targetName + '」· ' + formatDurationSince(outgoing.startedAt), 'pill pill-primary'));
      syncBar.append(tags);
      if (outgoing) {
        const stop = node('button', '⏹ 强制停止同步', 'btn-danger btn-sm');
        stop.type = 'button';
        stop.addEventListener('click', () => mutate('/admin/api/realtime/' + encodeURIComponent(item.deviceId) + '/stop', 'POST'));
        syncBar.append(stop);
      }
    } else {
      syncBar.hidden = true;
    }

    renderAttribution(item);
    if (item.registered) void revealSelectedKey(item);

    // 实时赛况快照
    const snap = item.snapshot;
    const pick = $('pick-badge');
    const sb = $('score-board');
    const teams = $('teams');
    teams.replaceChildren();
    if (snap) {
      pick.hidden = false;
      pick.textContent = '红方' + (snap.redPickFirst ? '先手' : '后手');
      sb.innerHTML = '<span>红队</span><span class="sb-red mono">' + Number(snap.redScore || 0) + '</span><span>VS</span><span class="sb-blue mono">' + Number(snap.blueScore || 0) + '</span><span>蓝队</span>';
      teams.append(renderTeamCard('红队阵容', snap.redPlayers || [], 'red'), renderTeamCard('蓝队阵容', snap.bluePlayers || [], 'blue'));
    } else {
      pick.hidden = true;
      sb.textContent = '暂无有效比赛快照';
    }
  }

  function render() {
    if (!selectedId) {
      const items = allItems();
      const preferred = items.find(i => i.online && i.registered) || items[0];
      if (preferred) selectedId = preferred.deviceId;
    }
    renderKpis();
    renderSyncPanel();
    renderDirectory();
    renderDetail();
  }

  async function refresh() {
    if (refreshPending) return;
    refreshPending = true;
    const requestedQuery = query;
    $('refresh-broadcasters').disabled = true;
    try {
      const suffix = requestedQuery ? '?q=' + encodeURIComponent(requestedQuery) : '';
      const [bState, licRes] = await Promise.all([
        request('/admin/api/broadcasters/state' + suffix),
        request('/admin/api/licenses'),
      ]);
      state = bState;
      if (!Array.isArray(state.unregisteredDevices)) state.unregisteredDevices = [];
      licenses = Array.isArray(licRes.licenses) ? licRes.licenses : [];
      if (selectedId && !broadcasterById(selectedId)) selectedId = '';
      text($('refresh-status'), '已同步 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false }));
      render();
    } catch (error) {
      text($('refresh-status'), '读取失败');
      toast('后台读取失败：' + error.message);
    } finally {
      refreshPending = false;
      $('refresh-broadcasters').disabled = false;
      if (requestedQuery !== query) refresh();
    }
  }

  async function mutate(url, method = 'POST', body = {}) {
    try {
      await request(url, { method, body: JSON.stringify(body) });
      toast('操作完成');
      await refresh();
    } catch (error) {
      toast('操作失败：' + error.message);
    }
  }

  // 事件绑定
  $('tab-sync').addEventListener('click', () => { activeSyncTab = 'sync'; syncCollapsed = false; syncTabVisibility(); });
  $('tab-history').addEventListener('click', () => { activeSyncTab = 'history'; syncCollapsed = false; syncTabVisibility(); });
  $('btn-toggle-sync').addEventListener('click', () => { syncCollapsed = !syncCollapsed; syncTabVisibility(); });
  $('search-input').addEventListener('input', e => { query = e.target.value.trim(); refresh(); });
  $('refresh-broadcasters').addEventListener('click', refresh);
  $('btn-open-maint').addEventListener('click', () => $('maint-dialog').showModal());
  document.querySelectorAll('[data-close]').forEach(el => {
    el.addEventListener('click', () => { const d = $(el.dataset.close); if (d?.open) d.close(); });
  });

  $('btn-toggle-key').addEventListener('click', () => { showFullKey = !showFullKey; const item = broadcasterById(selectedId); if (item) renderAttribution(item); });
  $('btn-copy-key').addEventListener('click', async () => {
    const item = broadcasterById(selectedId);
    const k = item?.license?.id ? revealedKeys.get(item.license.id) : '';
    if (!k) return;
    try { await navigator.clipboard.writeText(k); toast('已复制卡密 #' + item.license.id); }
    catch { toast('复制失败，请手动展开选中复制'); }
  });
  $('bind-license').addEventListener('click', () => {
    const item = broadcasterById(selectedId);
    const licenseId = Number($('license-select')?.value || 0);
    if (!item || !Number.isSafeInteger(licenseId) || licenseId <= 0) { toast('请选择已激活密钥'); return; }
    if (window.confirm('确认将 #' + licenseId + ' 绑定给 ' + item.broadcasterName + '？')) {
      mutate('/admin/api/broadcasters/' + encodeURIComponent(item.deviceId) + '/license', 'PUT', { licenseId });
    }
  });
  $('delete-button').addEventListener('click', () => {
    const item = broadcasterById(selectedId);
    if (item && confirmDanger('将删除 ' + item.broadcasterName + ' 的离线大厅数据。', '此操作保留设备身份，但比赛快照和同步记录无法恢复。')) {
      mutate('/admin/api/broadcasters/' + encodeURIComponent(item.deviceId) + '/data', 'DELETE');
    }
  });

  $('btn-open-ban').addEventListener('click', () => {
    const item = broadcasterById(selectedId);
    if (!item) return;
    text($('ban-title'), '🛡️ 封号与连接风控 · ' + item.broadcasterName);
    text($('ban-subtitle'), '设备 ' + item.deviceId + ' · ' + (item.region || '未知地区'));
    text($('ban-status'), formatBanStatus(item.ban));
    $('ban-summary-box').classList.toggle('is-banned', !!item.ban);
    text($('ban-button'), item.ban ? '更新封禁并断开' : '封号并断开');
    $('unban-button').disabled = !item.ban;
    $('ban-dialog').showModal();
  });
  $('ban-duration').addEventListener('change', e => {
    const custom = e.target.value === 'custom';
    $('ban-custom-field').hidden = !custom;
    const input = $('ban-custom-until');
    if (custom && !input.value) input.value = formatLocalInput(new Date(Date.now() + 24 * 60 * 60 * 1000));
  });
  $('ban-form').addEventListener('submit', async e => {
    e.preventDefault();
    const item = broadcasterById(selectedId);
    const duration = $('ban-duration').value;
    if (!item || !duration) return;
    const payload = { duration };
    if (duration === 'custom') {
      const ts = new Date($('ban-custom-until').value || '').getTime();
      if (!Number.isFinite(ts) || ts <= Date.now()) { toast('请选择将来的封禁截止时间'); return; }
      payload.expiresAt = Math.floor(ts / 1000);
    }
    if (window.confirm('确认封禁 ' + item.broadcasterName + '？客户端会立即断开，授权登录、云端连接和 OCR 都将停用。')) {
      $('ban-dialog').close();
      await mutate('/admin/api/broadcasters/' + encodeURIComponent(item.deviceId) + '/ban', 'PUT', payload);
    }
  });
  $('unban-button').addEventListener('click', async () => {
    const item = broadcasterById(selectedId);
    if (item?.ban && window.confirm('确认解封 ' + item.broadcasterName + '？')) {
      $('ban-dialog').close();
      await mutate('/admin/api/broadcasters/' + encodeURIComponent(item.deviceId) + '/ban', 'DELETE');
    }
  });

  $('cleanup-expired').addEventListener('click', async () => {
    if (window.confirm('立即清理已过期记录？')) {
      $('maint-dialog').close();
      await mutate('/admin/api/cleanup/expired');
    }
  });
  $('cleanup-offline').addEventListener('click', async () => {
    if (confirmDanger('将清空全部离线主播和临时多开测试数据。', '在线正式主播不会被删除。')) {
      $('maint-dialog').close();
      await mutate('/admin/api/cleanup/offline');
    }
  });

  refresh();
  setInterval(refresh, 3000);
})();
`;
