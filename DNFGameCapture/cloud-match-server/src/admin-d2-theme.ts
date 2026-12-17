// D2 墨蓝经典 · 管理后台共享外壳（仅样式与静态导航，不包含任何业务逻辑）。
// 侧栏/顶栏样式在页面自身样式之后加载，因此可以覆盖各管理页原有的深色顶栏布局。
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
      <div class="d2-brand"><span class="d2-logo">点</span><div><b>点将 · 管理后台</b><small>DNF 云端控制台</small></div></div>
      <nav class="d2-menu">
        ${renderD2NavItem(home, active)}
        <div class="d2-cap">业务管理</div>
        ${business.map(item => renderD2NavItem(item, active)).join('\n        ')}
      </nav>
      <div class="d2-side-foot">DNF 云端同步管理中心<br>管理员控制台</div>
    </aside>`;
}

export const D2_ADMIN_CSS = String.raw`
/* ============ D2 墨蓝经典 · 管理后台共享外壳 ============ */
body.d2-admin { color-scheme: light; }
.d2-admin .d2-layout {
  display: flex; width: 100%; height: 100vh; min-height: 0; overflow: hidden;
}
.d2-admin .d2-side {
  width: 216px; flex: 0 0 216px; height: 100vh; position: relative; z-index: 70;
  display: flex; flex-direction: column; background: #001529; color: #c8d1de;
}
.d2-admin .d2-brand { display: flex; align-items: center; gap: 10px; padding: 16px 16px 14px; }
.d2-admin .d2-logo {
  width: 32px; height: 32px; flex: 0 0 32px; border-radius: 7px; display: grid; place-items: center;
  background: #1677ff; color: #fff; font-weight: 800; font-size: 14px;
}
.d2-admin .d2-brand b { display: block; font-size: 15px; color: #fff; letter-spacing: .02em; }
.d2-admin .d2-brand small { display: block; color: #5c7086; font-size: 11px; }
.d2-admin .d2-menu { flex: 1; overflow-y: auto; padding: 4px 8px; }
.d2-admin .d2-cap { padding: 12px 10px 4px; font-size: 11px; color: #52617a; }
.d2-admin .d2-item {
  display: flex; align-items: center; gap: 9px; margin-bottom: 2px; padding: 9px 10px;
  border-radius: 6px; color: #aebccb; text-decoration: none; font-size: 13px; transition: 150ms ease;
}
.d2-admin .d2-item:hover { color: #fff; background: rgba(255, 255, 255, .08); }
.d2-admin .d2-item.active { color: #fff; background: #1677ff; }
.d2-admin .d2-ico { width: 18px; flex: 0 0 18px; text-align: center; }
.d2-admin .d2-label { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.d2-admin .d2-side-foot {
  padding: 12px 16px; border-top: 1px solid rgba(255, 255, 255, .08);
  font-size: 11px; line-height: 1.7; color: #52617a;
}
.d2-admin .d2-main {
  flex: 1; min-width: 0; height: 100vh; display: flex; flex-direction: column;
  overflow: hidden; background: #f0f2f5;
}
.d2-admin .d2-topbar {
  flex: 0 0 auto; min-height: 48px; display: flex; align-items: center; gap: 14px;
  padding: 6px 20px; background: #fff; border-bottom: 1px solid #e6e8eb; z-index: 50;
  flex-wrap: wrap; row-gap: 4px;
}
.d2-admin .d2-crumbs { font-size: 12.5px; color: #8c8c8c; white-space: nowrap; }
.d2-admin .d2-crumbs b { color: #262626; font-weight: 600; }
.d2-admin .d2-topbar > .lic-top-actions,
.d2-admin .d2-topbar > .bc-top-actions,
.d2-admin .d2-topbar > .top-actions,
.d2-admin .d2-topbar > .d2-top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* 各个管理页原来的内容容器：改成侧栏右侧的可伸缩内容区 */
.d2-admin .d2-main > .lic-shell,
.d2-admin .d2-main > .bc-shell,
.d2-admin .d2-main > .app-shell {
  flex: 1 1 auto; min-height: 0; height: auto; max-width: none; width: 100%; margin: 0;
  padding: 16px 20px 18px; gap: 12px; display: flex; flex-direction: column; overflow: hidden;
}
.d2-admin .d2-main > .hub-shell {
  flex: 1 1 auto; min-height: 0; height: auto; max-width: none; margin: 0;
  padding: 16px 20px 40px; gap: 14px; display: flex; flex-direction: column; overflow: auto;
}
.d2-admin .d2-page-head {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap;
}
.d2-admin .d2-page-head h2 { margin: 0; font-size: 18px; font-weight: 600; color: #262626; }
.d2-admin .d2-page-head p { margin: 3px 0 0; font-size: 12px; color: #8c8c8c; line-height: 1.55; }
/* D2 细节收紧：标签更方正、主要卡片圆角与按钮圆角统一 */
.d2-admin .pill { border-radius: 3px; padding: 1px 7px; }
.d2-admin .btn-primary, .d2-admin .btn-ghost, .d2-admin .btn-danger { border-radius: 6px; }
.d2-admin .btn-ghost { background: #fff; border-color: #d9d9d9; color: #262626; }
.d2-admin .btn-ghost:hover:not(:disabled) { background: #fff; border-color: #1677ff; color: #1677ff; }
.d2-admin .btn-primary { background: #1677ff; border-color: #1677ff; color: #fff; }
.d2-admin .btn-primary:hover:not(:disabled) { background: #4096ff; border-color: #4096ff; filter: none; }
.d2-admin .btn-danger { background: #fff; border-color: #ffa39e; color: #cf1322; }
.d2-admin .btn-danger:hover:not(:disabled) { background: #fff1f0; }
.d2-admin .lic-kpi, .d2-admin .lic-toolbar, .d2-admin .group-card, .d2-admin .lic-footer,
.d2-admin .lic-dialog, .d2-admin .bc-kpi, .d2-admin .bc-card, .d2-admin .bc-sync-card,
.d2-admin .bc-dialog, .d2-admin .kpi-card, .d2-admin .panel, .d2-admin .mode-bar,
.d2-admin .section-card, .d2-admin .modal-dialog, .d2-admin dialog { border-radius: 8px; }

/* ============ D2 重点信息层级：名称、版本、关键数字 ============ */
.d2-admin {
  --d2-name: #0958d9;
  --d2-name-strong: #003eb3;
  --d2-version: #531dab;
  --d2-version-bg: #f9f0ff;
  --d2-version-line: #d3adf7;
  --d2-number: #0958d9;
  --d2-heading: #0b2e59;
}
.d2-admin .d2-page-head h2,
.d2-admin .d2-crumbs b,
.d2-admin .panel-title,
.d2-admin .section-title,
.d2-admin .bc-dir-title,
.d2-admin .bc-sync-title-wrap,
.d2-admin .bc-score-title,
.d2-admin .bc-card-label { color: var(--d2-heading); }
/* 主播管理：主播名、版本、节点名、选手名 */
.d2-admin .dir-name,
.d2-admin .sync-node-name,
.d2-admin .bc-detail-title-row h2 { color: var(--d2-name); }
.d2-admin .dir-row.offline .dir-name { color: #7a8aa3; }
.d2-admin .dir-row.active .dir-name { color: var(--d2-name-strong); }
.d2-admin .dir-avatar { color: var(--d2-name); }
.d2-admin .dir-row.active .dir-avatar { background: #e6f4ff; border-color: #91caff; }
.d2-admin .dir-ver,
.d2-admin #detail-version-pill {
  color: var(--d2-version); background: var(--d2-version-bg); border-color: var(--d2-version-line); font-weight: 700;
}
.d2-admin .team-card.red .player-id strong { color: #a8071a; }
.d2-admin .team-card.blue .player-id strong { color: var(--d2-name); }
.d2-admin .history-top { color: var(--d2-name); }
/* 密钥管理：主播组名、卡密名、卡密编号、关键数字 */
.d2-admin .group-name,
.d2-admin .lic-row-owner { color: var(--d2-name); }
.d2-admin .lic-id-badge { color: var(--d2-name); background: #f0f5ff; border-color: #adc6ff; }
.d2-admin .lic-kpi-val:not(.t-primary):not(.t-warn):not(.t-success):not(.t-danger) { color: var(--d2-number); }
/* 公共库与声音：选手/音色/卡密名称、表格标题、未使用自定义颜色的关键数字 */
.d2-admin .pcard-name,
.d2-admin .entity-name-lg,
.d2-admin #detail-heading,
.d2-admin .pending-title,
.d2-admin .vcard-name,
.d2-admin .vban-title,
.d2-admin .cell-title { color: var(--d2-name); }
.d2-admin .player-card.active .pcard-name,
.d2-admin .pending-item.active .pending-title,
.d2-admin .voice-card.active .vcard-name { color: var(--d2-name-strong); }
.d2-admin .kpi-val.c-text { color: var(--d2-number); }
.d2-admin .usage-nums:not(.over):not(.custom) { color: var(--d2-number); }
.d2-admin #tts-license-body td:nth-child(2) > div:first-child { color: var(--d2-name); font-weight: 600; }
.d2-admin .sync-version { color: var(--d2-version); font-weight: 700; }
/* 首页入口：各入口标题跟随其模块重点色 */
.d2-admin .card-gold .hub-card-title { color: #ad6800; }
.d2-admin .card-blue .hub-card-title { color: var(--d2-name); }
.d2-admin .card-green .hub-card-title { color: #237804; }
.d2-admin .card-purple .hub-card-title { color: var(--d2-version); }
@media (max-width: 1180px) {
  .d2-admin .d2-side { width: 188px; flex-basis: 188px; }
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
