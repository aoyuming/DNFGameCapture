// 温润暖纸（Warm Editorial）· 管理后台共享外壳与设计系统（仅样式与静态导航，不包含任何业务逻辑）。
// 在各管理页自身样式之后加载，统一覆盖五大后台（首页/密钥/主播/公共库/声音与TTS）的配色、侧栏、卡片与层级。
export type AdminD2Page = 'home' | 'licenses' | 'broadcasters' | 'library' | 'voices';

const D2_NAV_ITEMS: ReadonlyArray<{ page: AdminD2Page; href: string; icon: string; label: string }> = [
  { page: 'home', href: '/admin', icon: '🏠', label: '管理首页' },
  { page: 'licenses', href: '/admin/licenses', icon: '🔑', label: '密钥管理' },
  { page: 'broadcasters', href: '/admin/broadcasters', icon: '📡', label: '主播管理' },
  { page: 'library', href: '/admin/library', icon: '📚', label: '公共库管理' },
  { page: 'voices', href: '/admin/voices', icon: '🎤', label: '声音管理' },
];

type D2NavItem = (typeof D2_NAV_ITEMS)[number];

function renderD2NavItem(item: D2NavItem, active: AdminD2Page): string {
  const current = item.page === active;
  return `<a class="d2-item${current ? ' active' : ''}" href="${item.href}" title="${item.label}"${current ? ' aria-current="page"' : ''}><span class="d2-ico" aria-hidden="true">${item.icon}</span><span class="d2-label">${item.label}</span></a>`;
}

export function renderAdminD2Sidebar(active: AdminD2Page): string {
  const [home, ...business] = D2_NAV_ITEMS;
  return `<aside class="d2-side" aria-label="管理后台导航">
      <div class="d2-brand"><span class="d2-logo">点</span><div><b>点将 · 云端控制台</b><small>DNF 管理后台</small></div></div>
      <nav class="d2-menu">
        <div class="d2-cap">总览</div>
        ${renderD2NavItem(home, active)}
        <div class="d2-cap">业务工作台</div>
        ${business.map(item => renderD2NavItem(item, active)).join('\n        ')}
      </nav>
      <div class="d2-side-foot">DNF 云端同步管理中心<br>温润暖纸 · 管理员控制台</div>
    </aside>`;
}

export const D2_ADMIN_CSS = String.raw`
/* ============ 温润暖纸（Warm Editorial）· 管理后台统一视觉系统 ============ */
:root,
body.d2-admin {
  color-scheme: light;
  --bg: #f5f3ee;
  --sidebar-bg: #faf8f4;
  --panel: #ffffff;
  --panel-2: #f9f7f2;
  --panel-hover: #f1ede4;
  --card: #ffffff;
  --surface: #f9f7f2;
  --surface-2: #f9f7f2;
  --surface-3: #f1ede4;
  --surface-hover: #f1ede4;
  --input-bg: #ffffff;
  --line: #e5dfd3;
  --line-strong: #cfc6b5;
  --border: #e5dfd3;
  --border-strong: #cfc6b5;
  --text: #1c1917;
  --text-2: #44403c;
  --muted: #78716c;
  --faint: #a8a29e;
  --primary: #b45309;
  --primary-fg: #ffffff;
  --accent: #b45309;
  --accent-soft: #fef3c7;
  --accent-border: #fcd34d;
  --accent-text: #92400e;
  --ok: #15803d;
  --ok-soft: #f0fdf4;
  --success: #15803d;
  --warn: #b45309;
  --warn-soft: #fffbeb;
  --danger: #be123c;
  --danger-soft: #fff1f2;
  --purple: #6d28d9;
  --purple-soft: #f5f3ff;
  --shadow-sm: 0 1px 2px rgba(28, 25, 23, 0.04);
  --shadow-md: 0 6px 20px rgba(28, 25, 23, 0.06);
  --d2-ink: #1c1917;
  --d2-ink-sub: #57534e;
  --d2-name: #1c1917;
  --d2-name-strong: #92400e;
  --d2-version: #6d28d9;
  --d2-version-bg: #f5f3ff;
  --d2-version-line: #ddd6fe;
  --d2-number: #1c1917;
  --d2-heading: #1c1917;
}

html, body.d2-admin {
  background: #f5f3ee;
  color: #1c1917;
  font-family: "Inter", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", sans-serif;
}

body.d2-admin ::-webkit-scrollbar { width: 7px; height: 7px; }
body.d2-admin ::-webkit-scrollbar-thumb { background: #cfc6b5; border-radius: 99px; }
body.d2-admin ::-webkit-scrollbar-thumb:hover { background: #a8a29e; }
body.d2-admin ::-webkit-scrollbar-track { background: transparent; }

/* 整体骨架与浅暖纸侧栏 */
.d2-admin .d2-layout {
  display: flex; width: 100%; height: 100vh; min-height: 0; overflow: hidden;
  background: #f5f3ee;
}
.d2-admin .d2-side {
  width: 224px; flex: 0 0 224px; height: 100vh; position: relative; z-index: 70;
  display: flex; flex-direction: column;
  background: #faf8f4; color: #44403c;
  border-right: 1px solid #e5dfd3;
}
.d2-admin .d2-brand { display: flex; align-items: center; gap: 10px; padding: 16px 14px 12px; }
.d2-admin .d2-logo {
  width: 34px; height: 34px; flex: 0 0 34px; border-radius: 10px; display: grid; place-items: center;
  background: linear-gradient(135deg, #d97706, #b45309); color: #fff; font-weight: 900; font-size: 15px;
  box-shadow: 0 4px 12px rgba(180, 83, 9, 0.24);
}
.d2-admin .d2-brand b { display: block; font-size: 14.5px; color: #1c1917; font-weight: 800; letter-spacing: -0.01em; }
.d2-admin .d2-brand small { display: block; color: #78716c; font-size: 11px; margin-top: 1px; }
.d2-admin .d2-menu { flex: 1; overflow-y: auto; padding: 4px 10px; }
.d2-admin .d2-cap {
  padding: 12px 10px 4px; font-size: 11px; font-weight: 700;
  letter-spacing: 0.05em; color: #a8a29e;
}
.d2-admin .d2-item {
  display: flex; align-items: center; gap: 9px; margin-bottom: 3px; padding: 9px 11px;
  border-radius: 9px; border: 1px solid transparent;
  color: #44403c; text-decoration: none; font-size: 13.5px; font-weight: 600;
  transition: all 150ms ease;
}
.d2-admin .d2-item:hover { color: #1c1917; background: #f1ede4; }
.d2-admin .d2-item.active {
  color: #92400e; background: #fef3c7; border-color: #fcd34d; font-weight: 700;
  box-shadow: 0 1px 2px rgba(180, 83, 9, 0.08);
}
.d2-admin .d2-ico { width: 18px; flex: 0 0 18px; text-align: center; font-size: 14.5px; }
.d2-admin .d2-label { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.d2-admin .d2-side-foot {
  margin: 10px; padding: 10px 12px; border-radius: 10px;
  background: #f5f3ee; border: 1px solid #e5dfd3;
  font-size: 11px; line-height: 1.65; color: #78716c;
}

/* 右侧主区与白纸顶栏 */
.d2-admin .d2-main {
  flex: 1; min-width: 0; height: 100vh; display: flex; flex-direction: column;
  overflow: hidden; background: #f5f3ee;
}
.d2-admin .d2-topbar {
  flex: 0 0 auto; min-height: 50px; display: flex; align-items: center; gap: 14px;
  padding: 7px 22px; background: #ffffff; border-bottom: 1px solid #e5dfd3; z-index: 50;
  flex-wrap: wrap; row-gap: 4px;
}
.d2-admin .d2-crumbs { font-size: 12.5px; color: #78716c; white-space: nowrap; }
.d2-admin .d2-crumbs b { color: #1c1917; font-weight: 700; }
.d2-admin .d2-topbar > .lic-top-actions,
.d2-admin .d2-topbar > .bc-top-actions,
.d2-admin .d2-topbar > .top-actions,
.d2-admin .d2-topbar > .d2-top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.d2-admin .d2-main > .lic-shell,
.d2-admin .d2-main > .bc-shell,
.d2-admin .d2-main > .app-shell {
  flex: 1 1 auto; min-height: 0; height: auto; max-width: none; width: 100%; margin: 0;
  padding: 16px 22px 18px; gap: 12px; display: flex; flex-direction: column; overflow: hidden;
}
.d2-admin .d2-main > .hub-shell {
  flex: 1 1 auto; min-height: 0; height: auto; max-width: none; margin: 0;
  padding: 18px 22px 40px; gap: 14px; display: flex; flex-direction: column; overflow: auto;
}
.d2-admin .d2-page-head {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap;
}
.d2-admin .d2-page-head h2 { margin: 0; font-size: 19px; font-weight: 800; color: #1c1917; letter-spacing: -0.02em; }
.d2-admin .d2-page-head p { margin: 3px 0 0; font-size: 12.5px; color: #78716c; line-height: 1.55; }

/* 卡片、容器与弹窗圆角与柔和暖影 */
.d2-admin .lic-kpi, .d2-admin .lic-toolbar, .d2-admin .group-card, .d2-admin .lic-footer,
.d2-admin .bc-kpi, .d2-admin .bc-card, .d2-admin .bc-sync-card,
.d2-admin .kpi-card, .d2-admin .panel, .d2-admin .mode-bar,
.d2-admin .hub-card {
  background: #ffffff;
  border-color: #e5dfd3;
  border-radius: 12px;
  box-shadow: var(--shadow-sm);
}
.d2-admin .lic-dialog, .d2-admin .bc-dialog, .d2-admin .modal-dialog, .d2-admin dialog {
  background: #ffffff;
  border-color: #cfc6b5;
  border-radius: 14px;
  box-shadow: 0 20px 50px rgba(28, 25, 23, 0.22);
}
.d2-admin .section-card,
.d2-admin .entity-banner,
.d2-admin .vban,
.d2-admin .submission-summary,
.d2-admin .review-entity,
.d2-admin .reconciliation-list,
.d2-admin .unchanged-entities,
.d2-admin .automatic-group-list {
  background: #f9f7f2;
  border-color: #e5dfd3;
  border-radius: 10px;
}

/* 按钮与表单：琥珀金棕主操作 + 暖纸次级按钮 */
.d2-admin button,
.d2-admin .btn-primary,
.d2-admin .btn-ghost,
.d2-admin .btn-danger { border-radius: 8px; }
.d2-admin button:not(.primary):not(.btn-primary):not(.danger):not(.btn-danger):not(.ok):not(.mode-tab):not(.lic-tab):not(.bc-filter):not(.dir-chip):not(.cat-pill):not(.seg-tab):not(.fchip):not(.player-card):not(.dir-row):not(.voice-card):not(.pending-open):not(.chip-del):not(.group-head):not(.bc-tab),
.d2-admin .btn-ghost {
  background: #ffffff; border-color: #cfc6b5; color: #1c1917;
}
.d2-admin button:not(.primary):not(.btn-primary):not(.danger):not(.btn-danger):not(.ok):not(.mode-tab):not(.lic-tab):not(.bc-filter):not(.dir-chip):not(.cat-pill):not(.seg-tab):not(.fchip):not(.player-card):not(.dir-row):not(.voice-card):not(.pending-open):not(.chip-del):not(.group-head):not(.bc-tab):hover:not(:disabled),
.d2-admin .btn-ghost:hover:not(:disabled) {
  background: #fffbeb; border-color: #b45309; color: #92400e;
}
.d2-admin button.primary,
.d2-admin .btn-primary {
  background: #b45309; border-color: #b45309; color: #ffffff;
}
.d2-admin button.primary:hover:not(:disabled),
.d2-admin .btn-primary:hover:not(:disabled) {
  background: #92400e; border-color: #92400e; color: #ffffff; filter: none;
}
.d2-admin button.danger,
.d2-admin .btn-danger {
  background: #fff1f2; border-color: #fecdd3; color: #be123c;
}
.d2-admin button.danger:hover:not(:disabled),
.d2-admin .btn-danger:hover:not(:disabled) {
  background: #ffe4e6; border-color: #fda4af; color: #9f1239;
}
.d2-admin button.ok {
  background: #f0fdf4; border-color: #bbf7d0; color: #15803d;
}
.d2-admin button.ok:hover:not(:disabled) {
  background: #dcfce7; border-color: #86efac; color: #166534;
}
.d2-admin input, .d2-admin select, .d2-admin textarea {
  border-color: #cfc6b5; background: #ffffff; color: #1c1917; border-radius: 8px;
}
.d2-admin input::placeholder, .d2-admin textarea::placeholder { color: #a8a29e; }
.d2-admin input:focus, .d2-admin select:focus, .d2-admin textarea:focus {
  border-color: #b45309; box-shadow: 0 0 0 3px #fef3c7;
}

/* 顶部状态胶囊与消息提示条 */
.d2-admin .sync-pill {
  background: #f9f7f2; border-color: #e5dfd3; color: #57534e;
}
.d2-admin #message,
.d2-admin .lic-toast,
.d2-admin .bc-toast {
  border-color: #fcd34d; background: #fffbeb; color: #92400e;
  box-shadow: 0 10px 28px rgba(28, 25, 23, 0.16);
}
.d2-admin #message.error,
.d2-admin .lic-toast.error,
.d2-admin .bc-toast.error {
  border-color: #fecdd3; background: #fff1f2; color: #be123c;
}

/* 标签 / 徽标统一温润语义色 */
.d2-admin .pill { border-radius: 6px; padding: 2px 8px; font-weight: 700; }
.d2-admin .pill-blue,
.d2-admin .pill-primary,
.d2-admin .pill-direct,
.d2-admin .pill-merge {
  background: #fef3c7; color: #92400e; border: 1px solid #fcd34d;
}
.d2-admin .pill-ok { background: #f0fdf4; color: #15803d; border: 1px solid #bbf7d0; }
.d2-admin .pill-warn,
.d2-admin .pill-review,
.d2-admin .pill-pending { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
.d2-admin .pill-danger { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
.d2-admin .pill-purple { background: #f5f3ff; color: #6d28d9; border: 1px solid #ddd6fe; }
.d2-admin .pill-sync,
.d2-admin .pill-muted { background: #f1ede4; color: #57534e; border: 1px solid #e5dfd3; }

/* 分段 Tab 与筛选胶囊 */
.d2-admin .mode-tabs,
.d2-admin .lic-tabs,
.d2-admin .seg-tabs {
  background: #f1ede4; border: 1px solid #e5dfd3; border-radius: 10px; padding: 3px;
}
.d2-admin .mode-tab,
.d2-admin .lic-tab,
.d2-admin .seg-tab { color: #78716c; border-radius: 7px; }
.d2-admin .mode-tab:hover:not(:disabled),
.d2-admin .lic-tab:hover:not(:disabled),
.d2-admin .seg-tab:hover:not(:disabled) { color: #1c1917; background: rgba(255, 255, 255, 0.6); }
.d2-admin .mode-tab.active,
.d2-admin .lic-tab.active,
.d2-admin .seg-tab.active {
  background: #b45309; color: #ffffff; border-color: #b45309;
  box-shadow: 0 1px 3px rgba(180, 83, 9, 0.2);
}
.d2-admin .fchip,
.d2-admin .bc-filter,
.d2-admin .dir-chip,
.d2-admin .cat-pill {
  background: #f9f7f2; border: 1px solid #e5dfd3; color: #57534e; border-radius: 8px;
}
.d2-admin .fchip:hover,
.d2-admin .bc-filter:hover,
.d2-admin .dir-chip:hover,
.d2-admin .cat-pill:hover { background: #f1ede4; color: #1c1917; border-color: #cfc6b5; }
.d2-admin .fchip.active,
.d2-admin .bc-filter.active,
.d2-admin .dir-chip.active,
.d2-admin .cat-pill.active {
  background: #fef3c7; border-color: #fcd34d; color: #92400e; font-weight: 700;
}

/* 区块标题、副文与 KPI 层次 */
.d2-admin .panel-title,
.d2-admin .section-title,
.d2-admin .bc-dir-title,
.d2-admin .bc-sync-title-wrap,
.d2-admin .bc-score-title,
.d2-admin .bc-card-label { color: #1c1917; font-weight: 700; }
.d2-admin .panel-head,
.d2-admin .modal-head,
.d2-admin .search-bar { border-bottom-color: #e5dfd3; }
.d2-admin .review-footer,
.d2-admin .modal-foot { background: #faf8f4; border-top-color: #e5dfd3; }
.d2-admin .panel-sub,
.d2-admin .section-hint,
.d2-admin .kpi-label,
.d2-admin .lic-kpi-title,
.d2-admin .bc-kpi-title { color: #57534e; font-weight: 600; }
.d2-admin .kpi-sub,
.d2-admin .lic-kpi-sub,
.d2-admin .bc-kpi-sub,
.d2-admin .pcard-aliases,
.d2-admin .entity-id-mono,
.d2-admin .group-meta,
.d2-admin .lic-row-sub,
.d2-admin .cell-sub { color: #78716c; }

.d2-admin .kpi-card:hover { border-color: #cfc6b5; background: #fffdf9; }
.d2-admin .kpi-card.active-kpi {
  border-color: #b45309;
  box-shadow: 0 0 0 1px rgba(180, 83, 9, 0.25), var(--shadow-sm);
}
.d2-admin .kpi-val,
.d2-admin .kpi-val.c-text,
.d2-admin .kpi-val.c-blue,
.d2-admin .lic-kpi-val:not(.t-warn):not(.t-success):not(.t-danger),
.d2-admin .bc-kpi-val:not(.t-warn):not(.t-success):not(.t-danger) { color: #1c1917; letter-spacing: -0.02em; }
.d2-admin .kpi-card.active-kpi .kpi-val.c-blue { color: #b45309; }
.d2-admin .kpi-val.c-ok,
.d2-admin .lic-kpi-val.t-success,
.d2-admin .bc-kpi-val.t-success { color: #15803d; }
.d2-admin .kpi-val.c-warn,
.d2-admin .lic-kpi-val.t-warn,
.d2-admin .bc-kpi-val.t-warn { color: #b45309; }
.d2-admin .kpi-val.c-danger,
.d2-admin .lic-kpi-val.t-danger,
.d2-admin .bc-kpi-val.t-danger { color: #be123c; }
.d2-admin .bc-kpi-val.t-primary,
.d2-admin .lic-kpi-val.t-primary { color: #b45309; }
.d2-admin .usage-nums:not(.over):not(.custom) { color: #1c1917; font-weight: 700; }

/* 公共库与声音：未选中温润墨黑、选中项暖杏高亮 + 琥珀竖条 */
.d2-admin .pcard-name,
.d2-admin .entity-name-lg,
.d2-admin #detail-heading,
.d2-admin .pending-title,
.d2-admin .vcard-name,
.d2-admin .vban-title,
.d2-admin .cell-title { color: #1c1917; }
.d2-admin .entity-name-lg,
.d2-admin .vban-title { font-weight: 800; letter-spacing: -0.01em; }
.d2-admin .player-card,
.d2-admin .pending-item,
.d2-admin .voice-card {
  background: #ffffff; border: 1px solid #ece6db; border-radius: 10px;
}
.d2-admin .player-card:hover:not(:disabled),
.d2-admin .pending-item:hover,
.d2-admin .voice-card:hover { background: #faf8f4; border-color: #cfc6b5; }
.d2-admin .player-card.active,
.d2-admin .pending-item.active,
.d2-admin .voice-card.active {
  background: #fffbeb; border-color: #fcd34d;
  box-shadow: inset 3px 0 0 #b45309;
}
.d2-admin .player-card.active .pcard-name,
.d2-admin .pending-item.active .pending-title,
.d2-admin .voice-card.active .vcard-name { color: #92400e; }
.d2-admin .avatar {
  background: #f1ede4; border-color: #e5dfd3; color: #57534e;
}
.d2-admin .player-card.active .avatar,
.d2-admin .entity-avatar-lg,
.d2-admin .vban-avatar,
.d2-admin .bc-avatar-lg {
  background: linear-gradient(135deg, #d97706, #b45309);
  border-color: #b45309; color: #ffffff;
}
.d2-admin .count-pill {
  background: #f1ede4; border-color: #e5dfd3; color: #57534e; font-weight: 600;
}
.d2-admin .player-card.active .count-pill {
  background: #fef3c7; border-color: #fcd34d; color: #92400e; font-weight: 700;
}
.d2-admin .alias-chip {
  background: #f1ede4; border-color: #d6cfc2; color: #292524; font-weight: 600;
}
.d2-admin .alias-chip.main-chip {
  background: #f0fdf4; border-color: #bbf7d0; color: #15803d; font-weight: 700;
}
.d2-admin .gid-chip {
  background: #ffffff; border-color: #e5dfd3; border-radius: 8px;
}
.d2-admin .gid-chip:hover { border-color: #fcd34d; background: #fffdf7; }
.d2-admin .gid-text { color: #1c1917; font-weight: 500; }
.d2-admin .gid-job {
  background: #f5f3ff; color: #6d28d9; border-color: #ddd6fe; font-weight: 600;
}
.d2-admin .review-entity legend,
.d2-admin .submission-summary p:nth-child(2) { color: #92400e; }
.d2-admin .sync-version { color: #6d28d9; font-weight: 700; }

/* 密钥管理：主播组暖纸卡片、编号暖沙徽章 */
.d2-admin .group-name,
.d2-admin .lic-row-owner { color: #1c1917; font-weight: 700; }
.d2-admin .group-avatar {
  background: #fef3c7; border: 1px solid #fcd34d; color: #92400e;
}
.d2-admin .group-body { background: #f9f7f2; border-top-color: #e5dfd3; }
.d2-admin .lic-row { background: #ffffff; border-color: #e5dfd3; }
.d2-admin .lic-id-badge {
  color: #57534e; background: #f1ede4; border-color: #e5dfd3; font-weight: 600;
}

/* 主播管理：在线温润黑、离线柔暖灰、选中暖杏高亮；红蓝阵容保真 */
.d2-admin .dir-name,
.d2-admin .sync-node-name,
.d2-admin .bc-detail-title-row h2 { color: #1c1917; font-weight: 700; }
.d2-admin .dir-row { border-color: #ece6db; background: #ffffff; border-radius: 10px; }
.d2-admin .dir-row:hover { background: #faf8f4; border-color: #cfc6b5; }
.d2-admin .dir-row.offline .dir-name { color: #a8a29e; font-weight: 500; }
.d2-admin .dir-row.active {
  background: #fffbeb; border-color: #fcd34d; box-shadow: inset 3px 0 0 #b45309;
}
.d2-admin .dir-row.active .dir-name { color: #92400e; }
.d2-admin .dir-avatar { background: #f1ede4; border-color: #e5dfd3; color: #57534e; }
.d2-admin .dir-row.active .dir-avatar {
  background: linear-gradient(135deg, #d97706, #b45309); border-color: #b45309; color: #ffffff;
}
.d2-admin .dir-ver,
.d2-admin #detail-version-pill {
  color: #6d28d9; background: #f5f3ff; border-color: #ddd6fe; font-weight: 700;
}
.d2-admin .bc-sync-canvas,
.d2-admin .sync-stage { background: #f9f7f2; border-color: #e5dfd3; }
.d2-admin .team-card { background: #f9f7f2; border-color: #e5dfd3; }
.d2-admin .team-card.red .player-id strong { color: #be123c; }
.d2-admin .team-card.blue .player-id strong { color: #1d4ed8; }
.d2-admin .history-top { color: #1c1917; font-weight: 600; }

/* 声音与 TTS 表格 */
.d2-admin table th { background: #f9f7f2; color: #57534e; border-bottom-color: #e5dfd3; }
.d2-admin table td { border-bottom-color: #ece6db; }
.d2-admin #tts-license-body td:nth-child(2) > div:first-child { color: #1c1917; font-weight: 700; }
.d2-admin .usage-bar-track,
.d2-admin .quota-bar-track { background: #f1ede4; }
.d2-admin .usage-bar-fill:not(.warn):not(.over) { background: #b45309; }

/* 管理首页入口卡片：暖纸质感 + 四色图标点睛 */
.d2-admin .hub-card:hover {
  border-color: #b45309; box-shadow: var(--shadow-md);
}
.d2-admin .hub-quick-link {
  background: #f9f7f2; border-color: #e5dfd3; color: #44403c;
}
.d2-admin .hub-quick-link:hover {
  background: #fef3c7; border-color: #fcd34d; color: #92400e;
}
.d2-admin .card-gold .hub-card-icon { background: #fffbeb; border-color: #fde68a; }
.d2-admin .card-blue .hub-card-icon { background: #eff6ff; border-color: #bfdbfe; }
.d2-admin .card-green .hub-card-icon { background: #f0fdf4; border-color: #bbf7d0; }
.d2-admin .card-purple .hub-card-icon { background: #f5f3ff; border-color: #ddd6fe; }
.d2-admin .card-gold .hub-card-title { color: #b45309; }
.d2-admin .card-blue .hub-card-title { color: #1d4ed8; }
.d2-admin .card-green .hub-card-title { color: #15803d; }
.d2-admin .card-purple .hub-card-title { color: #6d28d9; }

@media (max-width: 1180px) {
  .d2-admin .d2-side { width: 196px; flex-basis: 196px; }
}
@media (max-width: 1120px) {
  body.d2-admin { height: auto; overflow: auto; }
  .d2-admin .d2-layout { height: auto; min-height: 100vh; overflow: visible; }
  .d2-admin .d2-side { position: sticky; top: 0; align-self: flex-start; }
  .d2-admin .d2-main { height: auto; min-height: 100vh; overflow: visible; }
  .d2-admin .d2-topbar { position: sticky; top: 0; }
  .d2-admin .d2-main > .lic-shell,
  .d2-admin .d2-main > .bc-shell,
  .d2-admin .d2-main > .app-shell { flex: 1 1 auto; height: auto; overflow: visible; }
}
@media (max-width: 980px) {
  .d2-admin .d2-side { width: 64px; flex-basis: 64px; }
  .d2-admin .d2-brand { justify-content: center; padding: 14px 0; }
  .d2-admin .d2-brand > div,
  .d2-admin .d2-label,
  .d2-admin .d2-cap,
  .d2-admin .d2-side-foot { display: none; }
  .d2-admin .d2-item { justify-content: center; padding: 10px 0; }
}
`;
