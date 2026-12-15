import { escapeAdminAttribute } from './admin-page.js';

export function buildLicenseAdminPage(csrfToken: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="dnf-admin-csrf" content="${escapeAdminAttribute(csrfToken)}">
  <title>DNF 密钥与主播管理</title>
  <link rel="stylesheet" href="/admin/licenses/style.css">
</head>
<body class="lic-body">
  <div class="lic-shell">
    <header class="lic-topbar">
      <div class="lic-brand">
        <div class="lic-logo">DNF</div>
        <div class="lic-brand-copy">
          <div class="lic-title-row">
            <h1>密钥与主播管理</h1>
            <a class="lic-nav-link" href="/admin">管理首页</a>
            <a class="lic-nav-link" href="/admin/broadcasters">主播管理</a>
            <a class="lic-nav-link" href="/admin/library">公共库管理</a>
          </div>
          <p class="lic-sub">同设备多卡自动聚合 · 支持合并主播与指定添入卡密 · 三档云端库权限</p>
        </div>
      </div>
      <div class="lic-top-actions">
        <span id="refresh-status" class="lic-status-text" role="status">正在读取</span>
        <button id="refresh-licenses" type="button" class="btn-ghost">刷新</button>
        <button id="btn-open-merge" type="button" class="btn-ghost">🔗 合并主播</button>
        <button id="btn-open-create" type="button" class="btn-primary">＋ 生成卡密</button>
      </div>
    </header>

    <div id="message" class="lic-toast" role="status" hidden></div>
    <div id="pending-notice" class="lic-pending-bar" hidden>
      <span>上次操作结果未确认。重试将沿用原请求，请勿关闭或刷新此页面。</span>
      <button id="retry-mutation" type="button" class="btn-primary">重试原操作</button>
    </div>

    <section class="lic-kpi-grid" id="kpi-grid"></section>

    <section id="auto-merge-banner" class="lic-banner" hidden>
      <div class="lic-banner-copy">
        <span class="lic-banner-icon">✨</span>
        <span id="auto-merge-text"></span>
      </div>
      <button id="btn-banner-merge" type="button" class="btn-ghost">合并其他设备 →</button>
    </section>

    <section class="lic-toolbar">
      <div class="lic-tabs" role="tablist">
        <button id="view-grouped" type="button" class="lic-tab active">👤 按主播合并视图</button>
        <button id="view-flat" type="button" class="lic-tab">📋 全部卡密平铺</button>
      </div>
      <div class="lic-filters">
        <input id="license-search" type="search" placeholder="搜索主播 / 设备ID / 编号 / 备注..." autocomplete="off">
        <select id="perm-filter" aria-label="按云端库权限筛选">
          <option value="all">全部库权限</option>
          <option value="direct">仅看：管理员直写</option>
          <option value="review">仅看：推送·需审核</option>
          <option value="none">仅看：仅同步</option>
        </select>
        <select id="status-filter" aria-label="按状态筛选">
          <option value="all">全部状态</option>
          <option value="active">可用</option>
          <option value="pending">未激活</option>
          <option value="expired">已过期</option>
          <option value="disabled">已禁用</option>
        </select>
      </div>
    </section>

    <main id="license-content" class="lic-scroll-area" role="region" aria-label="主播与密钥列表"></main>

    <footer class="lic-footer">
      <span id="license-count-summary">读取中...</span>
      <span>点击主播卡片「＋ 添入卡密」可精准归并单张卡密；「移出组」可随时拆出</span>
    </footer>
  </div>

  <!-- 弹窗：生成卡密 -->
  <dialog id="create-dialog" class="lic-dialog" aria-labelledby="create-title">
    <form id="license-form" class="lic-dialog-form">
      <div class="lic-dialog-head">
        <div>
          <h2 id="create-title">＋ 生成新卡密</h2>
          <p class="lic-muted">生成后可直接一键复制或导出文本</p>
        </div>
        <button type="button" class="btn-ghost btn-icon" data-close="create-dialog">✕</button>
      </div>
      <div class="lic-form-grid">
        <label><span>有效时长</span><select id="license-preset" required disabled></select></label>
        <label><span>生成数量</span><input id="license-quantity" type="number" min="1" max="200" step="1" value="1" required></label>
      </div>
      <label class="lic-field"><span>备注 / 归属主播</span><input id="license-label" maxlength="128" autocomplete="off" placeholder="例如：老王-推流机"></label>
      <label class="lic-field"><span>自定义卡密（仅单张有效，留空自动生成）</span><input id="license-key" class="mono" maxlength="256" autocomplete="off" spellcheck="false" placeholder="CDK-..."></label>
      <div id="issued-key" class="lic-issued-box" hidden>
        <div class="lic-issued-head">
          <strong>本次已生成 <span id="issued-count"></span></strong>
          <div class="lic-inline-actions">
            <button id="copy-all-keys" type="button" class="btn-ghost btn-sm">复制全部</button>
            <button id="export-keys" type="button" class="btn-ghost btn-sm">导出文本</button>
            <button id="hide-issued-keys" type="button" class="btn-ghost btn-sm">隐藏</button>
          </div>
        </div>
        <div id="issued-keys" class="lic-issued-list"></div>
      </div>
      <div id="copy-fallback-wrap" class="lic-field" hidden>
        <span>手动复制卡密</span>
        <textarea id="copy-fallback" readonly spellcheck="false" rows="3"></textarea>
      </div>
      <div class="lic-dialog-foot">
        <button type="button" class="btn-ghost" data-close="create-dialog">关闭</button>
        <button id="create-license" type="submit" class="btn-primary" disabled>立即生成</button>
      </div>
    </form>
  </dialog>

  <!-- 弹窗：合并主播 -->
  <dialog id="merge-dialog" class="lic-dialog" aria-labelledby="merge-title">
    <form id="merge-form" class="lic-dialog-form">
      <div class="lic-dialog-head">
        <div>
          <h2 id="merge-title">🔗 合并主播 / 关联多台设备</h2>
          <p class="lic-muted">将同一人的多台电脑或重复卡密归并到同一主播名下（所有原卡密保持有效）</p>
        </div>
        <button type="button" class="btn-ghost btn-icon" data-close="merge-dialog">✕</button>
      </div>
      <label class="lic-field">
        <span>合并后的统一主播名称</span>
        <input id="merge-target-name" maxlength="64" required autocomplete="off" placeholder="例如：老王">
      </label>
      <div class="lic-field">
        <div class="lic-field-head">
          <span>勾选要合并的主播 / 设备组（至少 2 项）</span>
          <span id="merge-selected-count" class="lic-accent-text">已选 0 项</span>
        </div>
        <div id="merge-candidates" class="lic-pick-list"></div>
      </div>
      <div id="merge-preview" class="lic-preview-box" hidden></div>
      <div class="lic-dialog-foot">
        <button type="button" class="btn-ghost" data-close="merge-dialog">取消</button>
        <button id="btn-confirm-merge" type="submit" class="btn-primary">确认合并</button>
      </div>
    </form>
  </dialog>

  <!-- 弹窗：指定添入卡密 -->
  <dialog id="add-to-group-dialog" class="lic-dialog" aria-labelledby="add-group-title">
    <form id="add-to-group-form" class="lic-dialog-form">
      <div class="lic-dialog-head">
        <div>
          <h2 id="add-group-title">＋ 指定添入卡密</h2>
          <p id="add-group-sub" class="lic-muted"></p>
        </div>
        <button type="button" class="btn-ghost btn-icon" data-close="add-to-group-dialog">✕</button>
      </div>
      <input id="add-group-search" type="search" placeholder="搜索卡密编号（如 #6）、设备ID、原主播名或备注..." autocomplete="off">
      <div class="lic-field-head">
        <span class="lic-muted">勾选要精准归入此主播名下的卡密（可单选或多选）</span>
        <span id="add-group-count" class="lic-accent-text">已选 0 张</span>
      </div>
      <div id="add-group-list" class="lic-pick-list"></div>
      <label class="lic-check-row">
        <input id="add-group-sync-perm" type="checkbox" checked>
        <span id="add-group-sync-perm-label">添入后同步沿用目标主播当前的云端库权限</span>
      </label>
      <div class="lic-dialog-foot">
        <button type="button" class="btn-ghost" data-close="add-to-group-dialog">取消</button>
        <button id="btn-confirm-add-group" type="submit" class="btn-primary">确认添入</button>
      </div>
    </form>
  </dialog>

  <!-- 弹窗：单卡 / 组 通用编辑与审计记录 -->
  <dialog id="license-dialog" class="lic-dialog" aria-labelledby="dialog-title">
    <form id="dialog-form" class="lic-dialog-form">
      <div class="lic-dialog-head">
        <div>
          <h2 id="dialog-title"></h2>
          <p id="dialog-subtitle" class="lic-muted"></p>
        </div>
        <button id="dialog-x" type="button" class="btn-ghost btn-icon">✕</button>
      </div>
      <div id="dialog-error" class="lic-error-box" role="alert" hidden></div>
      <label id="dialog-preset-field" class="lic-field" hidden><span>延长时长</span><select id="dialog-preset"></select></label>
      <label id="dialog-device-field" class="lic-field" hidden><span>目标授权设备</span><select id="dialog-device"></select></label>
      <label id="dialog-policy-field" class="lic-field" hidden>
        <span>战力数字前缀处理策略</span>
        <select id="dialog-policy">
          <option value="remove_power_prefixes">剔除数字前缀选手（清理一次）</option>
          <option value="merge_power_prefixes">归并为同一选手别名</option>
          <option value="none">不处理</option>
        </select>
      </label>
      <div id="dialog-library-field" class="lic-radio-group" hidden>
        <label class="lic-radio-card">
          <input type="radio" name="dialog-library-mode" value="none">
          <div>
            <strong>仅同步（禁止推送）</strong>
            <span>只能自动镜像拉取最新云端库，隐藏客户端上传按钮。</span>
          </div>
        </label>
        <label class="lic-radio-card">
          <input type="radio" name="dialog-library-mode" value="review">
          <div>
            <strong class="t-primary">允许推送（需管理员审核）</strong>
            <span>客户端可点击「提交云端审核」，含新增与删除申请，由你审核通过后生效。</span>
          </div>
        </label>
        <label class="lic-radio-card">
          <input type="radio" name="dialog-library-mode" value="direct">
          <div>
            <strong class="t-warn">管理员直写（免审核直接覆盖）</strong>
            <span>客户端确认后直接覆盖云端公共库，服务端自动保留 50 版回滚快照。</span>
          </div>
        </label>
      </div>
      <label id="dialog-rename-field" class="lic-field" hidden>
        <span>新的主播名称</span>
        <input id="dialog-rename" maxlength="64" autocomplete="off" placeholder="例如：老王">
      </label>
      <label id="dialog-key-field" class="lic-field" hidden>
        <span>原始卡密</span>
        <input id="dialog-key" class="mono" maxlength="256" autocomplete="off" spellcheck="false">
      </label>
      <p id="dialog-preview" class="lic-preview-box"></p>
      <div id="audit-list" class="lic-audit-list" hidden></div>
      <div class="lic-dialog-foot">
        <button id="dialog-cancel" type="button" class="btn-ghost">取消</button>
        <button id="dialog-retry" type="button" class="btn-primary" hidden>重试原操作</button>
        <button id="dialog-submit" type="submit" class="btn-primary">确认</button>
      </div>
    </form>
  </dialog>

  <script src="/admin/licenses/app.js" defer></script>
</body>
</html>`;
}

export const LICENSE_ADMIN_CSS = String.raw`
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
  --accent: #38bdf8;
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
button, input, select, textarea { font: inherit; color: inherit; }
.mono { font-family: ui-monospace, SFMono-Regular, Consolas, Menlo, monospace; }
.t-primary { color: var(--primary); }
.t-warn { color: var(--warn); }
.t-success { color: var(--success); }
.t-danger { color: var(--danger); }
.lic-muted { color: var(--muted); font-size: 12px; margin: 2px 0 0; }
.lic-accent-text { color: var(--primary); font-size: 12px; font-weight: 600; }

/* 固定 100vh 应用布局 + 90% 黄金密度 + 内部垂直滚动 */
.lic-body { height: 100vh; overflow: hidden; }
.lic-shell {
  max-width: 1760px; width: 100%; height: 100%; margin: 0 auto;
  padding: 14px 22px; display: flex; flex-direction: column; gap: 11px;
}

.lic-topbar {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; padding-bottom: 11px; border-bottom: 1px solid var(--line);
}
.lic-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.lic-logo {
  width: 39px; height: 39px; border-radius: 10px; flex-shrink: 0;
  display: grid; place-items: center; font-weight: 800; font-size: 13.5px;
  background: rgba(77,163,255,0.16); color: var(--primary);
  border: 1px solid rgba(77,163,255,0.36);
}
.lic-brand-copy { min-width: 0; }
.lic-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.lic-title-row h1 { margin: 0; font-size: 19px; font-weight: 700; }
.lic-nav-link {
  color: var(--muted); font-size: 13px; text-decoration: none;
  padding: 3px 9px; border-radius: 7px; border: 1px solid transparent;
}
.lic-nav-link:hover { color: var(--text); border-color: var(--line); background: var(--surface); }
.lic-sub { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
.lic-top-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.lic-status-text { font-size: 12px; color: var(--muted); margin-right: 4px; }

/* 按钮体系 */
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
.btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 7px; }
.btn-icon { width: 31px; height: 31px; padding: 0; }
button:disabled { opacity: 0.45; cursor: not-allowed; }

/* KPI 卡片 */
.lic-kpi-grid {
  flex-shrink: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;
}
.lic-kpi {
  background: var(--card); border: 1px solid var(--line); border-radius: 12px;
  padding: 12px 15px; text-align: left; cursor: pointer; transition: 140ms ease;
}
.lic-kpi:hover { border-color: var(--primary); background: var(--surface); }
.lic-kpi-title { font-size: 13px; color: var(--muted); font-weight: 500; }
.lic-kpi-val { font-size: 25px; font-weight: 800; margin-top: 3px; font-variant-numeric: tabular-nums; line-height: 1.15; }
.lic-kpi-sub { font-size: 12px; color: var(--muted); margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 智能归组提示条 */
.lic-banner {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 14px; border-radius: 11px;
  background: rgba(77,163,255,0.08); border: 1px solid rgba(77,163,255,0.28);
  font-size: 13px;
}
.lic-banner[hidden] { display: none; }
.lic-banner-copy { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--text); }
.lic-banner-icon { font-size: 15px; flex-shrink: 0; }

/* 工具栏 */
.lic-toolbar {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; padding: 8px 12px;
  background: var(--card); border: 1px solid var(--line); border-radius: 12px;
}
.lic-tabs {
  display: inline-flex; gap: 4px; padding: 3px; border-radius: 8px;
  background: var(--bg); border: 1px solid var(--line);
}
.lic-tab {
  padding: 6px 12px; border: 0; border-radius: 6px; font-size: 13px; font-weight: 600;
  background: transparent; color: var(--muted); cursor: pointer;
}
.lic-tab:hover { color: var(--text); }
.lic-tab.active { background: var(--primary); color: var(--primary-fg); }
.lic-filters { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1; justify-content: flex-end; }
.lic-filters input[type="search"], .lic-filters select,
.lic-dialog input, .lic-dialog select, .lic-dialog textarea {
  background: var(--bg); border: 1px solid var(--line); border-radius: 8px;
  padding: 6px 10px; font-size: 13px; color: var(--text); outline: none;
}
.lic-filters input[type="search"] { width: 260px; max-width: 100%; }
.lic-filters input:focus, .lic-filters select:focus,
.lic-dialog input:focus, .lic-dialog select:focus, .lic-dialog textarea:focus { border-color: var(--primary); }

/* 内部垂直滚动区域 */
.lic-scroll-area {
  flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-right: 4px;
  display: flex; flex-direction: column; gap: 10px;
  scrollbar-width: thin; scrollbar-color: rgba(139,155,180,0.35) transparent;
}
.lic-scroll-area::-webkit-scrollbar, .lic-pick-list::-webkit-scrollbar,
.lic-audit-list::-webkit-scrollbar, .lic-issued-list::-webkit-scrollbar { width: 6px; }
.lic-scroll-area::-webkit-scrollbar-thumb, .lic-pick-list::-webkit-scrollbar-thumb,
.lic-audit-list::-webkit-scrollbar-thumb, .lic-issued-list::-webkit-scrollbar-thumb {
  background: rgba(139,155,180,0.35); border-radius: 999px;
}
.lic-scroll-area::-webkit-scrollbar-thumb:hover { background: rgba(77,163,255,0.65); }

/* 主播卡片与卡密行 */
.group-card {
  background: var(--card); border: 1px solid var(--line); border-radius: 13px; overflow: hidden; flex-shrink: 0;
}
.group-head {
  padding: 11px 16px; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; cursor: pointer; transition: background 120ms ease;
}
.group-head:hover { background: rgba(255,255,255,0.025); }
.group-left { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
.group-avatar {
  width: 39px; height: 39px; border-radius: 10px; flex-shrink: 0;
  display: grid; place-items: center; font-weight: 800; font-size: 14.5px;
  background: rgba(77,163,255,0.14); color: var(--primary); border: 1px solid rgba(77,163,255,0.32);
}
.group-info { min-width: 0; }
.group-title-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.group-name { font-size: 15px; font-weight: 700; }
.group-meta { font-size: 12px; color: var(--muted); margin-top: 3px; display: flex; gap: 8px; flex-wrap: wrap; }
.group-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; flex-shrink: 0; }
.group-body { background: rgba(11,15,23,0.45); }

.lic-row {
  padding: 10px 16px; border-top: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
}
.lic-row:hover { background: rgba(255,255,255,0.02); }
.lic-row-left { display: flex; align-items: center; gap: 10px; min-width: 240px; flex: 1; }
.lic-id-badge {
  min-width: 44px; text-align: center; padding: 3px 8px; border-radius: 7px; font-size: 12.5px; font-weight: 700;
  background: var(--surface); border: 1px solid var(--line); flex-shrink: 0;
}
.lic-row-meta { min-width: 0; }
.lic-row-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 13px; }
.lic-row-owner { font-weight: 700; font-size: 13.5px; color: var(--text); }
.lic-row-sub { font-size: 12px; color: var(--muted); margin-top: 3px; display: flex; gap: 7px; flex-wrap: wrap; }

/* 单行密钥胶囊（统一最小宽度，上下严格垂直对齐） */
.key-capsule {
  display: inline-flex; align-items: center; justify-content: space-between; gap: 7px;
  min-width: 224px; padding: 4px 9px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line);
  flex-shrink: 0;
}
.key-text { font-size: 12.5px; color: var(--success); max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lic-row-actions { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; flex-shrink: 0; }

/* 徽标胶囊 */
.pill {
  display: inline-flex; align-items: center; padding: 2px 9px; border-radius: 999px;
  font-size: 11.5px; font-weight: 600; white-space: nowrap;
}
.pill-direct { background: rgba(251,191,36,0.16); color: var(--warn); border: 1px solid rgba(251,191,36,0.38); }
.pill-review { background: rgba(77,163,255,0.16); color: var(--primary); border: 1px solid rgba(77,163,255,0.38); }
.pill-sync { background: rgba(139,155,180,0.12); color: var(--muted); border: 1px solid var(--line); }
.pill-merge { background: rgba(56,189,248,0.16); color: var(--accent); border: 1px solid rgba(56,189,248,0.36); }
.pill-ok { background: rgba(52,211,153,0.14); color: var(--success); border: 1px solid rgba(52,211,153,0.35); }
.pill-pending { background: rgba(251,191,36,0.14); color: var(--warn); border: 1px solid rgba(251,191,36,0.35); }
.pill-danger { background: rgba(248,113,113,0.14); color: var(--danger); border: 1px solid rgba(248,113,113,0.38); }

.lic-footer {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
  gap: 10px; flex-wrap: wrap; padding: 10px 16px; border-radius: 10px;
  background: var(--card); border: 1px solid var(--line); font-size: 13px; color: var(--muted);
}
.lic-empty {
  background: var(--card); border: 1px solid var(--line); border-radius: 13px;
  padding: 40px 20px; text-align: center; color: var(--muted); font-size: 13px;
}

/* Toast 与重试栏 */
.lic-toast {
  position: fixed; right: 20px; bottom: 20px; z-index: 60;
  max-width: 440px; padding: 10px 16px; border-radius: 10px;
  background: var(--card); border: 1px solid var(--primary); color: var(--text);
  box-shadow: 0 12px 32px rgba(0,0,0,0.45); font-size: 13px;
}
.lic-toast.error { border-color: var(--danger); color: #fecaca; }
.lic-toast[hidden], .lic-pending-bar[hidden] { display: none; }
.lic-pending-bar {
  flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 8px 14px; border-radius: 10px;
  background: rgba(251,191,36,0.12); border: 1px solid rgba(251,191,36,0.4);
  color: var(--warn); font-size: 12px;
}

/* 弹窗 */
.lic-dialog {
  width: min(560px, calc(100vw - 24px)); max-height: calc(100vh - 32px);
  padding: 0; border: 1px solid var(--line-strong); border-radius: 16px;
  background: var(--card); color: var(--text); overflow: hidden;
  box-shadow: 0 24px 60px rgba(0,0,0,0.6);
}
.lic-dialog::backdrop { background: rgba(5,8,14,0.68); backdrop-filter: blur(4px); }
.lic-dialog-form { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px; max-height: calc(100vh - 34px); overflow-y: auto; }
.lic-dialog-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
.lic-dialog-head h2 { margin: 0; font-size: 16px; font-weight: 700; }
.lic-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--line); }
.lic-form-grid { display: grid; grid-template-columns: 1fr 120px; gap: 10px; }
.lic-form-grid label, .lic-field { display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
.lic-field > span, .lic-form-grid label > span { color: var(--muted); }
.lic-field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
.lic-pick-list {
  display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; padding-right: 4px;
}
.lic-pick-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line);
  cursor: pointer; font-size: 12px;
}
.lic-pick-item:hover { border-color: var(--primary); }
.lic-pick-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
.lic-pick-left input { width: 15px; height: 15px; accent-color: var(--primary); flex-shrink: 0; }
.lic-pick-copy { min-width: 0; }
.lic-pick-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lic-pick-sub { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lic-check-row { display: flex; align-items: center; gap: 8px; font-size: 12px; cursor: pointer; }
.lic-check-row input { width: 15px; height: 15px; accent-color: var(--primary); }
.lic-preview-box {
  margin: 0; padding: 10px 12px; border-radius: 10px;
  background: var(--surface); border: 1px solid var(--line);
  font-size: 12px; color: var(--muted); white-space: pre-line; line-height: 1.65;
}
.lic-preview-box[hidden], .lic-error-box[hidden], .lic-issued-box[hidden],
.lic-radio-group[hidden], .lic-audit-list[hidden], .lic-field[hidden] { display: none !important; }
.lic-error-box {
  padding: 9px 12px; border-radius: 9px;
  background: rgba(248,113,113,0.12); border: 1px solid rgba(248,113,113,0.4);
  color: #fecaca; font-size: 12px;
}
.lic-radio-group { display: flex; flex-direction: column; gap: 8px; }
.lic-radio-card {
  display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px;
  border-radius: 10px; background: var(--surface); border: 1px solid var(--line); cursor: pointer;
}
.lic-radio-card:hover { border-color: var(--primary); }
.lic-radio-card input { margin-top: 3px; accent-color: var(--primary); }
.lic-radio-card strong { display: block; font-size: 13px; }
.lic-radio-card span { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; }
.lic-issued-box {
  padding: 10px 12px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line);
  display: flex; flex-direction: column; gap: 8px;
}
.lic-issued-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; }
.lic-inline-actions { display: flex; gap: 6px; }
.lic-issued-list { max-height: 180px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.lic-issued-row { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.lic-issued-row input { width: 100%; font-family: Consolas, monospace; color: var(--success); }
.lic-audit-list { max-height: 320px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
.lic-audit-item { padding: 10px 12px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); }
.lic-audit-item h3 { margin: 0 0 4px; font-size: 13px; }
.lic-audit-item p { margin: 0; font-size: 12px; color: var(--muted); white-space: pre-wrap; line-height: 1.55; }

@media (max-width: 960px) {
  .lic-body { height: auto; overflow: auto; }
  .lic-shell { height: auto; padding: 12px; }
  .lic-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lic-scroll-area { overflow: visible; }
}
`;

export const LICENSE_ADMIN_JS = String.raw`
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const csrf = document.querySelector('meta[name="dnf-admin-csrf"]')?.content || '';
  const revealed = new Map();
  let licenses = [], presets = [], devices = [], issued = [], busy = false, loaded = false;
  let pending = null, dialog = null, issuedHidden = false;
  let currentView = 'grouped';
  let expandedGroups = new Set();
  let mergeSelected = new Set();
  let addGroupTarget = null;
  let addGroupSelected = new Set();
  let toastTimer = 0;

  const errors = {
    invalid_csrf: '安全令牌已失效，请重新打开管理页。', invalid_request: '请求内容无效，请检查输入。',
    invalid_preset: '有效时长选项已变化，请刷新。', invalid_license_format: '卡密格式无效，请输入原始客户端兼容卡密。',
    license_already_exists: '该卡密已存在。', license_not_found: '密钥不存在，请刷新。',
    stale_license: '此密钥已被其他操作更新，请关闭弹窗后重新操作。',
    request_id_conflict: '请求编号冲突，请刷新后核对密钥记录。', key_unavailable: '该旧卡尚无可显示密钥，请补录原始卡密。',
    key_mismatch: '原始卡密与此记录不匹配。', unknown_device: '设备已不存在，请刷新后重新选择。',
    vault_unavailable: '密钥库暂不可用，请稍后重试。'
  };

  const permMeta = {
    direct: { label: '管理员直写', cls: 'pill-direct', rank: 3 },
    review: { label: '推送·需审核', cls: 'pill-review', rank: 2 },
    none:   { label: '仅同步', cls: 'pill-sync', rank: 1 },
  };
  const policyNames = { remove_power_prefixes: '清理一次', merge_power_prefixes: '归并别名', none: '不处理' };

  const time = value => value === null ? '永久' : new Date(value * 1000).toLocaleString('zh-CN', { hour12: false });
  const unactivated = item => item.activationMode === 'first_use' && item.activatedAt === null;
  function duration(value) {
    if (value === null) return '永久';
    for (const [unit, label] of [[86400, '天'], [3600, '小时'], [60, '分钟'], [1, '秒']]) {
      if (value % unit === 0) return value / unit + label;
    }
    return '时长未知';
  }
  const validity = item => unactivated(item) ? duration(item.durationSeconds) + '（首次使用起算）' : time(item.expiresAt);
  const permOf = item => item.libraryAdmin ? 'direct' : item.librarySubmitReview ? 'review' : 'none';
  const statusOf = item => {
    if (item.disabledAt !== null) return 'disabled';
    if (unactivated(item)) return 'pending';
    if (item.expiresAt !== null && item.expiresAt <= Date.now() / 1000) return 'expired';
    return 'active';
  };
  const maskKey = k => k.length > 12 ? k.slice(0, 8) + '••••' + k.slice(-4) : k;
  const deviceOf = id => devices.find(d => d.deviceId === id);

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function btn(label, onClick, className = 'btn-ghost btn-sm') {
    const el = node('button', label, className);
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
  }
  function message(text, isError = false) {
    const el = $('message');
    el.textContent = text;
    el.className = 'lic-toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 4200 : 2800);
  }
  function requestId() {
    if (globalThis.crypto?.randomUUID) return 'lic-' + crypto.randomUUID().replace(/-/g, '');
    return 'lic-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }
  function fallbackError(error) {
    if (error.auth) return '登录状态已失效，请重新登录。';
    return errors[error.code] || error.message || '操作失败，请稍后重试。';
  }
  async function api(path = '', body) {
    const init = body === undefined
      ? { method: 'GET' }
      : { method: 'POST', headers: { 'content-type': 'application/json', 'x-dnf-admin-csrf': csrf }, body: JSON.stringify(body) };
    let response;
    try { response = await fetch('/admin/api/licenses' + path, init); }
    catch { throw Object.assign(new Error('无法连接服务器，请检查网络后重试。'), { uncertain: body !== undefined }); }
    const payload = await response.json().catch(() => null);
    if (response.status === 401) throw Object.assign(new Error('登录状态已失效，请重新登录。'), { auth: true });
    if (!response.ok || !payload?.ok) {
      throw Object.assign(new Error(errors[payload?.code] || '操作失败（HTTP ' + response.status + '）'), {
        code: payload?.code || 'request_failed', uncertain: response.status >= 500 && body !== undefined,
      });
    }
    return payload;
  }
  async function copy(text) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error();
      await navigator.clipboard.writeText(text);
      $('copy-fallback-wrap').hidden = true;
      message('已复制到剪贴板。');
    } catch {
      $('copy-fallback').value = text;
      $('copy-fallback-wrap').hidden = false;
      $('copy-fallback').focus(); $('copy-fallback').select();
      message('浏览器限制自动复制，已选中文本请按 Ctrl+C。', true);
    }
  }
  function controls() {
    const locked = busy || !!pending;
    $('refresh-licenses').disabled = busy;
    $('create-license').disabled = locked || !loaded;
    $('pending-notice').hidden = !pending;
    $('retry-mutation').disabled = busy || !pending;
    if (dialog) {
      $('dialog-submit').hidden = dialog.action === 'audit';
      $('dialog-submit').disabled = locked || dialog.stale;
      $('dialog-retry').hidden = !pending;
      $('dialog-retry').disabled = busy || !pending;
      $('dialog-cancel').disabled = busy;
    }
  }
  async function run(action) {
    if (busy) return;
    busy = true; controls();
    try { await action(); }
    catch (error) {
      const text = fallbackError(error);
      if (dialog) { $('dialog-error').textContent = text; $('dialog-error').hidden = false; }
      else message(text, true);
    } finally { busy = false; controls(); }
  }

  // 根据持久化的 broadcasterGroupId 或自动同 boundDeviceId 构建主播合并组
  function effectiveGroupKey(item) {
    if (item.broadcasterGroupId) return item.broadcasterGroupId;
    if (item.boundDeviceId) return 'dev:' + item.boundDeviceId;
    return 'unbound:' + item.id;
  }
  function buildGroups(list) {
    const map = new Map();
    for (const item of list) {
      const key = effectiveGroupKey(item);
      if (!map.has(key)) {
        const dev = deviceOf(item.boundDeviceId);
        const explicitName = item.broadcasterGroupName;
        const autoName = dev?.broadcasterName || (item.boundDeviceId ? '设备 ' + item.boundDeviceId : (item.label || '未绑定卡密 #' + item.id));
        map.set(key, {
          groupId: key,
          name: explicitName || autoName,
          isNamed: !!(explicitName || dev?.broadcasterName),
          items: [],
          devices: new Set(),
        });
      }
      const g = map.get(key);
      if (item.broadcasterGroupName) { g.name = item.broadcasterGroupName; g.isNamed = true; }
      g.items.push(item);
      if (item.boundDeviceId) g.devices.add(item.boundDeviceId);
    }
    return [...map.values()].sort((a, b) => {
      if (b.items.length !== a.items.length) return b.items.length - a.items.length;
      return Math.max(...b.items.map(i => i.id)) - Math.max(...a.items.map(i => i.id));
    });
  }
  function highestPerm(items) {
    let best = 'none';
    for (const it of items) {
      const p = permOf(it);
      if (permMeta[p].rank > permMeta[best].rank) best = p;
    }
    return best;
  }

  function filteredLicenses() {
    const q = $('license-search').value.trim().toLowerCase();
    const pf = $('perm-filter').value;
    const sf = $('status-filter').value;
    return licenses.filter(item => {
      if (pf !== 'all' && permOf(item) !== pf) return false;
      if (sf !== 'all' && statusOf(item) !== sf) return false;
      if (q) {
        const dev = deviceOf(item.boundDeviceId);
        const hay = ['#' + item.id, item.label, item.broadcasterGroupName, item.boundDeviceId, dev?.broadcasterName, revealed.get(item.id)]
          .filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderKpis() {
    const allGroups = buildGroups(licenses);
    const multiGroups = allGroups.filter(g => g.items.length > 1);
    const activeCount = licenses.filter(l => statusOf(l) === 'active').length;
    const directCount = licenses.filter(l => permOf(l) === 'direct').length;
    const reviewCount = licenses.filter(l => permOf(l) === 'review').length;

    const cards = [
      { title: '合并后主播 / 设备组', val: allGroups.length, sub: '共 ' + licenses.length + ' 张卡密 · ' + multiGroups.length + ' 组多卡合并', cls: '', onClick: () => { $('perm-filter').value = 'all'; $('status-filter').value = 'all'; render(); } },
      { title: '可用卡密', val: activeCount, sub: licenses.filter(l => statusOf(l) === 'pending').length + ' 张未激活 · ' + licenses.filter(l => statusOf(l) === 'disabled').length + ' 张已禁用', cls: 't-success', onClick: () => { $('perm-filter').value = 'all'; $('status-filter').value = 'active'; render(); } },
      { title: '直写管理员卡密', val: directCount, sub: '免审核覆盖 · 自动存回滚快照', cls: 't-warn', onClick: () => { $('perm-filter').value = 'direct'; $('status-filter').value = 'all'; render(); } },
      { title: '推送需审核卡密', val: reviewCount, sub: '提交新增与删除至后台待审', cls: 't-primary', onClick: () => { $('perm-filter').value = 'review'; $('status-filter').value = 'all'; render(); } },
    ];
    const grid = $('kpi-grid');
    grid.replaceChildren();
    for (const c of cards) {
      const card = node('button', undefined, 'lic-kpi');
      card.type = 'button';
      card.append(
        node('div', c.title, 'lic-kpi-title'),
        node('div', String(c.val), 'lic-kpi-val ' + c.cls),
        node('div', c.sub, 'lic-kpi-sub'),
      );
      card.addEventListener('click', c.onClick);
      grid.append(card);
    }

    // 智能归组提示条
    const autoMulti = multiGroups.filter(g => g.devices.size === 1 && g.items.length > 1);
    if (autoMulti.length) {
      $('auto-merge-banner').hidden = false;
      const sample = autoMulti[0];
      $('auto-merge-text').textContent = '已自动聚合 ' + autoMulti.length + ' 组同设备多卡密（例如「' + sample.name + '」下 #' + sample.items.map(i => i.id).join(' / #') + '）；如有双机或多台电脑，可点「＋ 添入卡密」或「合并主播」归到同一人名下。';
    } else {
      $('auto-merge-banner').hidden = true;
    }
  }

  function renderLicenseRow(item, showOwner, canSplit) {
    const row = node('div', undefined, 'lic-row');
    const left = node('div', undefined, 'lic-row-left');
    left.append(node('span', '#' + item.id, 'lic-id-badge mono'));

    const meta = node('div', undefined, 'lic-row-meta');
    const top = node('div', undefined, 'lic-row-top');
    const dev = deviceOf(item.boundDeviceId);
    const originalOwner = dev?.broadcasterName || item.label || '';
    if (showOwner) {
      top.append(node('span', item.broadcasterGroupName || originalOwner || item.boundDeviceId || '未绑定', 'lic-row-owner'));
    } else if (originalOwner) {
      top.append(node('span', originalOwner, 'lic-row-owner'));
    }
    const st = statusOf(item);
    const stText = { active: '可用', pending: '未激活', expired: '已过期', disabled: '已禁用' }[st];
    const stCls = { active: 'pill-ok', pending: 'pill-pending', expired: 'pill-danger', disabled: 'pill-danger' }[st];
    top.append(node('span', stText, 'pill ' + stCls));
    const pm = permMeta[permOf(item)];
    top.append(node('span', pm.label, 'pill ' + pm.cls));
    top.append(node('span', validity(item), 'lic-muted'));
    meta.append(top);

    const sub = node('div', undefined, 'lic-row-sub');
    sub.append(node('span', '设备：' + (item.boundDeviceId || '未绑定'), 'mono'));
    sub.append(node('span', '· 前缀：' + (policyNames[item.playerNamePolicy] || '清理一次')));
    if (item.label && item.label !== originalOwner) sub.append(node('span', '· 备注：' + item.label));
    meta.append(sub);
    left.append(meta);
    row.append(left);

    // 单行密钥胶囊
    const capsule = node('div', undefined, 'key-capsule');
    if (revealed.has(item.id)) {
      const fullKey = revealed.get(item.id);
      const code = node('code', fullKey, 'key-text mono');
      code.title = fullKey;
      capsule.append(code);
      capsule.append(btn('🙈', () => { revealed.delete(item.id); render(); }, 'btn-ghost btn-sm'));
      capsule.append(btn('📋', () => run(() => copy(fullKey)), 'btn-ghost btn-sm'));
    } else if (item.hasKey) {
      capsule.append(node('code', 'CDK-••••••••', 'key-text mono'));
      capsule.append(btn('👁️ 显示', () => run(async () => {
        const result = await api('/' + item.id + '/reveal', {});
        if (typeof result.key !== 'string' || !result.key) throw new Error('服务器未返回密钥。');
        revealed.set(item.id, result.key);
        render();
      }), 'btn-ghost btn-sm'));
    } else {
      capsule.append(btn('补录密钥', () => openDialog('key', item), 'btn-ghost btn-sm'));
    }
    row.append(capsule);

    // 单行清爽操作
    const acts = node('div', undefined, 'lic-row-actions');
    acts.append(
      btn('库权限', () => openDialog('library', item)),
      btn('前缀', () => openDialog('policy', item)),
      btn('延长', () => openDialog('extend', item)),
      btn('换绑', () => openDialog('rebind', item)),
    );
    if (canSplit) {
      acts.append(btn('移出组', () => run(async () => {
        if (!confirm('将卡密 #' + item.id + ' 移出当前主播合并组并独立显示？')) return;
        await api('/' + item.id + '/group/split', {});
        await refresh();
        message('已将卡密 #' + item.id + ' 移出分组。');
      })));
    }
    acts.append(
      btn(st === 'disabled' ? '启用' : '禁用', () => openDialog('disable', item), st === 'disabled' ? 'btn-ghost btn-sm' : 'btn-danger btn-sm'),
      btn('记录', () => openAudit(item)),
    );
    row.append(acts);
    return row;
  }

  function render() {
    renderKpis();
    const visible = filteredLicenses();
    const content = $('license-content');
    content.replaceChildren();

    if (!visible.length) {
      content.append(node('div', loaded ? '暂无匹配的密钥或主播' : '正在读取密钥列表...', 'lic-empty'));
      $('license-count-summary').textContent = '0 / ' + licenses.length + ' 张卡密';
      controls();
      return;
    }

    if (currentView === 'grouped') {
      const groups = buildGroups(visible);
      $('license-count-summary').textContent = '共 ' + groups.length + ' 个主播/设备组（涵盖 ' + visible.length + ' / ' + licenses.length + ' 张卡密）';
      // 首次自动展开第一个多卡组，方便直接看到效果
      if (!expandedGroups.size) {
        const firstMulti = groups.find(g => g.items.length > 1);
        if (firstMulti) expandedGroups.add(firstMulti.groupId);
      }
      for (const g of groups) {
        const card = node('article', undefined, 'group-card');
        const isMulti = g.items.length > 1;
        const expanded = expandedGroups.has(g.groupId);
        const topPerm = highestPerm(g.items);
        const pm = permMeta[topPerm];
        const devList = [...g.devices];

        const head = node('div', undefined, 'group-head');
        head.addEventListener('click', () => {
          if (expandedGroups.has(g.groupId)) expandedGroups.delete(g.groupId);
          else expandedGroups.add(g.groupId);
          render();
        });

        const left = node('div', undefined, 'group-left');
        left.append(node('div', g.isNamed ? g.name.slice(0, 1) : '💻', 'group-avatar'));
        const info = node('div', undefined, 'group-info');
        const titleLine = node('div', undefined, 'group-title-line');
        titleLine.append(
          node('span', g.name, 'group-name'),
          node('span', g.items.length + ' 张卡密 · ' + devList.length + ' 台设备', 'pill ' + (isMulti ? 'pill-merge' : 'pill-sync')),
          node('span', pm.label, 'pill ' + pm.cls),
        );
        const permsInGroup = new Set(g.items.map(permOf));
        if (permsInGroup.size > 1) titleLine.append(node('span', '（组内权限不同）', 'lic-muted'));
        info.append(titleLine);

        const meta = node('div', undefined, 'group-meta');
        meta.append(node('span', '卡密：' + g.items.map(i => '#' + i.id).join('、')));
        if (devList.length) meta.append(node('span', '· 设备：' + devList.join(' / '), 'mono'));
        info.append(meta);
        left.append(info);
        head.append(left);

        const acts = node('div', undefined, 'group-actions');
        acts.addEventListener('click', e => e.stopPropagation());
        acts.append(
          btn('＋ 添入卡密', () => openAddToGroupDialog(g)),
          btn('✏️ 重命名', () => openGroupRenameDialog(g)),
          btn('🛡️ ' + (isMulti ? '统一库权限' : '库权限'), () => openGroupPermDialog(g)),
          btn(expanded ? '收起 ▲' : '展开 (' + g.items.length + ') ▼', () => {
            if (expandedGroups.has(g.groupId)) expandedGroups.delete(g.groupId);
            else expandedGroups.add(g.groupId);
            render();
          }),
        );
        head.append(acts);
        card.append(head);

        if (expanded) {
          const body = node('div', undefined, 'group-body');
          for (const item of g.items) body.append(renderLicenseRow(item, false, isMulti));
          card.append(body);
        }
        content.append(card);
      }
    } else {
      $('license-count-summary').textContent = '平铺视图：显示 ' + visible.length + ' / ' + licenses.length + ' 张卡密';
      const wrap = node('div', undefined, 'group-card');
      for (const item of visible) wrap.append(renderLicenseRow(item, true, false));
      content.append(wrap);
    }
    controls();
  }

  function presetOptions(select) {
    select.replaceChildren();
    for (const preset of presets) {
      const opt = node('option', preset.label);
      opt.value = preset.id;
      select.append(opt);
    }
  }

  function renderIssued() {
    $('issued-key').hidden = !issued.length;
    if (!issued.length) return;
    $('issued-count').textContent = issued.length + ' 张';
    $('hide-issued-keys').textContent = issuedHidden ? '显示' : '隐藏';
    $('issued-keys').hidden = issuedHidden;
    $('issued-keys').replaceChildren();
    for (const item of issued) {
      const row = node('div', undefined, 'lic-issued-row');
      const input = node('input'); input.readOnly = true; input.value = item.key;
      row.append(node('strong', '#' + item.id, 'mono'), input, btn('复制', () => run(() => copy(item.key))));
      $('issued-keys').append(row);
    }
  }

  async function refresh() {
    $('refresh-status').textContent = '正在读取';
    try {
      const result = await api();
      licenses = Array.isArray(result.licenses) ? result.licenses : [];
      presets = Array.isArray(result.presets) ? result.presets : [];
      devices = Array.isArray(result.devices) ? result.devices : [];
      loaded = true;
      $('license-quantity').max = String(Math.min(200, Number.isInteger(result.maxBatch) ? Math.max(1, result.maxBatch) : 200));
      presetOptions($('license-preset'));
      $('license-preset').disabled = false;
      render();
      $('refresh-status').textContent = '已更新 ' + new Date().toLocaleTimeString('zh-CN', { hour12: false });
    } catch (error) {
      $('refresh-status').textContent = '读取失败';
      throw error;
    }
  }

  async function sendPending() {
    const op = pending;
    if (!op) return;
    let result;
    try {
      result = await api(op.path, op.body);
    } catch (error) {
      if (error.uncertain) op.uncertain = true;
      if (!error.uncertain && !(op.uncertain && (error.auth || error.code === 'invalid_csrf'))) pending = null;
      if (error.code === 'stale_license') {
        if (dialog) dialog.stale = true;
        try { await refresh(); } catch {}
      }
      throw error;
    }
    pending = null;
    if (op.path === '') {
      issued = result.licenses || []; issuedHidden = false; renderIssued();
      $('license-key').value = '';
      message('已生成 ' + issued.length + ' 张卡密。');
    } else {
      if (op.path.endsWith('/key') && result.license) revealed.delete(result.license.id);
      closeDialog();
      message('设置已保存。');
    }
    await refresh();
  }

  function mutate(path, body) {
    if (busy || pending) return;
    run(async () => { pending = { path, body: { ...body, requestId: requestId() } }; controls(); await sendPending(); });
  }

  function closeDialog() {
    $('license-dialog').close();
    dialog = null;
    $('dialog-key').value = '';
    $('audit-list').replaceChildren();
  }

  function openDialog(action, item) {
    if (busy || pending) return;
    dialog = { action, item: { ...item }, stale: false };
    const titles = {
      extend: '延长有效期', rebind: '更换绑定设备', key: '补录原始密钥',
      disable: item.disabledAt !== null ? '启用密钥' : '禁用密钥',
      audit: '操作记录', policy: '配置战力前缀策略', library: '配置云端库推送权限',
    };
    $('dialog-title').textContent = titles[action];
    $('dialog-subtitle').textContent = '#' + item.id + ' · ' + (item.broadcasterGroupName || deviceOf(item.boundDeviceId)?.broadcasterName || item.label || '未备注');
    $('dialog-error').hidden = true;
    $('dialog-preview').hidden = action === 'library' || action === 'audit';
    $('dialog-cancel').textContent = action === 'audit' ? '关闭' : '取消';
    $('dialog-submit').textContent = '确认保存';
    $('dialog-preset-field').hidden = action !== 'extend';
    $('dialog-device-field').hidden = action !== 'rebind';
    $('dialog-key-field').hidden = action !== 'key';
    $('dialog-policy-field').hidden = action !== 'policy';
    $('dialog-library-field').hidden = action !== 'library';
    $('dialog-rename-field').hidden = true;
    $('dialog-key').required = action === 'key';
    $('dialog-rename').required = false;
    $('audit-list').hidden = action !== 'audit';
    $('audit-list').replaceChildren();

    presetOptions($('dialog-preset'));
    $('dialog-device').replaceChildren();
    const unbind = node('option', '解除绑定（下次使用时绑定）'); unbind.value = ''; $('dialog-device').append(unbind);
    for (const d of devices) {
      const opt = node('option', (d.broadcasterName ? '主播 ' + d.broadcasterName : '授权设备') + ' · ' + d.deviceId);
      opt.value = d.deviceId; $('dialog-device').append(opt);
    }
    if (devices.some(d => d.deviceId === item.boundDeviceId)) $('dialog-device').value = item.boundDeviceId;
    $('dialog-policy').value = item.playerNamePolicy || 'remove_power_prefixes';
    const curPerm = permOf(item);
    document.querySelectorAll('input[name="dialog-library-mode"]').forEach(r => { r.checked = r.value === curPerm; });
    preview(); controls(); $('license-dialog').showModal();
  }

  function openGroupPermDialog(g) {
    if (busy || pending) return;
    dialog = { action: 'group-library', group: g, stale: false };
    $('dialog-title').textContent = '🛡️ 统一配置「' + g.name + '」云端库权限';
    $('dialog-subtitle').textContent = '将同步更新名下全部 ' + g.items.length + ' 张卡密（' + g.items.map(i => '#' + i.id).join('、') + '）';
    $('dialog-error').hidden = true; $('dialog-preview').hidden = true;
    $('dialog-cancel').textContent = '取消'; $('dialog-submit').textContent = '统一保存权限';
    ['dialog-preset-field', 'dialog-device-field', 'dialog-key-field', 'dialog-policy-field', 'dialog-rename-field', 'audit-list'].forEach(id => { $(id).hidden = true; });
    $('dialog-library-field').hidden = false;
    $('dialog-key').required = false; $('dialog-rename').required = false;
    const top = highestPerm(g.items);
    document.querySelectorAll('input[name="dialog-library-mode"]').forEach(r => { r.checked = r.value === top; });
    controls(); $('license-dialog').showModal();
  }

  function openGroupRenameDialog(g) {
    if (busy || pending) return;
    dialog = { action: 'group-rename', group: g, stale: false };
    $('dialog-title').textContent = '✏️ 重命名主播组';
    $('dialog-subtitle').textContent = '涵盖 ' + g.items.length + ' 张卡密（' + g.items.map(i => '#' + i.id).join('、') + '）';
    $('dialog-error').hidden = true; $('dialog-preview').hidden = true;
    $('dialog-cancel').textContent = '取消'; $('dialog-submit').textContent = '保存名称';
    ['dialog-preset-field', 'dialog-device-field', 'dialog-key-field', 'dialog-policy-field', 'dialog-library-field', 'audit-list'].forEach(id => { $(id).hidden = true; });
    $('dialog-rename-field').hidden = false;
    $('dialog-rename').value = g.name;
    $('dialog-rename').required = true; $('dialog-key').required = false;
    controls(); $('license-dialog').showModal();
  }

  function preview() {
    if (!dialog || !dialog.item) return;
    const { action, item } = dialog;
    let text = '';
    if (action === 'extend') {
      const preset = presets.find(p => p.id === $('dialog-preset').value);
      if (!preset) return;
      const permanent = unactivated(item) ? item.durationSeconds === null : item.expiresAt === null;
      text = '当前：' + validity(item) + '\n';
      if (permanent) text += '延长后：永久（有效期不变）。';
      else if (preset.durationSeconds === null) text += '延长后：永久。';
      else if (unactivated(item)) text += '延长后：' + duration(item.durationSeconds + preset.durationSeconds) + '（首次使用起算）。';
      else text += '预计到期：' + time(Math.max(item.expiresAt, Math.floor(Date.now() / 1000)) + preset.durationSeconds);
    } else if (action === 'rebind') {
      const d = deviceOf($('dialog-device').value);
      text = d ? '将绑定至：' + (d.broadcasterName || d.deviceId) + ' (' + d.deviceId + ')' : '确认解除设备绑定（下次登录自动绑定）。';
    } else if (action === 'key') text = '仅补录与当前卡密匹配的原始文本，不会更换卡密或改变有效期。';
    else if (action === 'policy') text = '控制客户端对数字战力前缀选手名的处理方式。';
    else if (action === 'disable') text = item.disabledAt !== null ? '确认重新启用此卡密？' : '确认禁用此卡密？禁用后无法再登录服务器。';
    $('dialog-preview').textContent = text;
  }

  const auditActions = {
    create: '生成', batch_create: '批量生成', generate: '生成', enroll_legacy: '旧永久卡登记',
    activate: '激活', extend: '延长', rebind: '换绑', disable: '禁用', enable: '启用',
    player_name_policy: '前缀策略', library_admin: '云端库权限', broadcaster_group: '主播分组/合并',
    recover_key: '补录密钥', reveal: '查看密钥'
  };
  function openAudit(item) {
    openDialog('audit', item);
    run(async () => {
      const result = await api('/' + item.id + '/audit');
      const list = $('audit-list'); list.replaceChildren();
      if (!result.events?.length) { list.append(node('div', '暂无操作记录', 'lic-empty')); return; }
      for (const ev of result.events) {
        const box = node('div', undefined, 'lic-audit-item');
        box.append(
          node('h3', (auditActions[ev.action] || ev.action) + ' · ' + time(ev.createdAt)),
          node('p', JSON.stringify(ev.details || {}, null, 2)),
        );
        list.append(box);
      }
    });
  }

  // 合并主播弹窗
  function openMergeDialog() {
    mergeSelected = new Set();
    $('merge-target-name').value = '';
    const groups = buildGroups(licenses);
    const list = $('merge-candidates');
    list.replaceChildren();
    for (const g of groups) {
      const label = node('label', undefined, 'lic-pick-item');
      const left = node('div', undefined, 'lic-pick-left');
      const cb = node('input'); cb.type = 'checkbox'; cb.value = g.groupId;
      cb.addEventListener('change', () => {
        if (cb.checked) mergeSelected.add(g.groupId);
        else mergeSelected.delete(g.groupId);
        updateMergePreview(groups);
      });
      const copy = node('div', undefined, 'lic-pick-copy');
      copy.append(
        node('div', g.name, 'lic-pick-title'),
        node('div', g.items.length + ' 张卡密（' + g.items.map(i => '#' + i.id).join('、') + '）· 设备 ' + ([...g.devices].join(' / ') || '未绑定'), 'lic-pick-sub'),
      );
      left.append(cb, copy);
      const pm = permMeta[highestPerm(g.items)];
      label.append(left, node('span', pm.label, 'pill ' + pm.cls));
      list.append(label);
    }
    updateMergePreview(groups);
    $('merge-dialog').showModal();
  }
  function updateMergePreview(groups) {
    $('merge-selected-count').textContent = '已选 ' + mergeSelected.size + ' 项';
    const picked = groups.filter(g => mergeSelected.has(g.groupId));
    if (picked.length < 2) { $('merge-preview').hidden = true; return; }
    const allItems = picked.flatMap(g => g.items);
    const devs = [...new Set(allItems.map(i => i.boundDeviceId).filter(Boolean))];
    if (!$('merge-target-name').value.trim()) {
      const firstNamed = picked.find(g => g.isNamed);
      if (firstNamed) $('merge-target-name').value = firstNamed.name;
    }
    $('merge-preview').hidden = false;
    $('merge-preview').textContent = '将合并 ' + allItems.length + ' 张卡密（' + allItems.map(i => '#' + i.id).join('、') + '），覆盖 ' + devs.length + ' 台设备。原卡密均保持有效，随时可移出。';
  }

  // 指定添入卡密弹窗
  function openAddToGroupDialog(g) {
    addGroupTarget = g;
    addGroupSelected = new Set();
    const top = highestPerm(g.items);
    $('add-group-title').textContent = '＋ 向「' + g.name + '」添入卡密 / 设备';
    $('add-group-sub').textContent = '当前已有 ' + g.items.length + ' 张卡密（' + g.items.map(i => '#' + i.id).join('、') + '）';
    $('add-group-sync-perm').checked = true;
    $('add-group-sync-perm-label').textContent = '添入后自动将选中卡密的云端库权限同步为「' + permMeta[top].label + '」';
    $('add-group-search').value = '';
    renderAddGroupList();
    $('add-to-group-dialog').showModal();
  }
  function renderAddGroupList() {
    if (!addGroupTarget) return;
    const q = $('add-group-search').value.trim().toLowerCase();
    const ownedIds = new Set(addGroupTarget.items.map(i => i.id));
    const candidates = licenses.filter(item => {
      if (ownedIds.has(item.id)) return false;
      if (!q) return true;
      const dev = deviceOf(item.boundDeviceId);
      const hay = ['#' + item.id, item.broadcasterGroupName, dev?.broadcasterName, item.boundDeviceId, item.label].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
    $('add-group-count').textContent = '已选 ' + addGroupSelected.size + ' 张';
    const box = $('add-group-list');
    box.replaceChildren();
    if (!candidates.length) { box.append(node('div', '没有可添入的其他卡密', 'lic-empty')); return; }
    for (const item of candidates) {
      const dev = deviceOf(item.boundDeviceId);
      const ownerName = item.broadcasterGroupName || dev?.broadcasterName || '未命名设备';
      const label = node('label', undefined, 'lic-pick-item');
      const left = node('div', undefined, 'lic-pick-left');
      const cb = node('input'); cb.type = 'checkbox'; cb.checked = addGroupSelected.has(item.id);
      cb.addEventListener('change', () => {
        if (cb.checked) addGroupSelected.add(item.id);
        else addGroupSelected.delete(item.id);
        $('add-group-count').textContent = '已选 ' + addGroupSelected.size + ' 张';
      });
      const copy = node('div', undefined, 'lic-pick-copy');
      copy.append(
        node('div', '#' + item.id + ' · ' + ownerName + ' · ' + validity(item), 'lic-pick-title'),
        node('div', '设备 ' + (item.boundDeviceId || '未绑定') + (item.label ? ' · ' + item.label : ''), 'lic-pick-sub mono'),
      );
      left.append(cb, copy);
      const pm = permMeta[permOf(item)];
      label.append(left, node('span', pm.label, 'pill ' + pm.cls));
      box.append(label);
    }
  }

  // 事件绑定
  $('view-grouped').addEventListener('click', () => { currentView = 'grouped'; $('view-grouped').classList.add('active'); $('view-flat').classList.remove('active'); render(); });
  $('view-flat').addEventListener('click', () => { currentView = 'flat'; $('view-flat').classList.add('active'); $('view-grouped').classList.remove('active'); render(); });
  ['license-search', 'perm-filter', 'status-filter'].forEach(id => { $(id).addEventListener('input', render); $(id).addEventListener('change', render); });
  $('refresh-licenses').addEventListener('click', () => run(refresh));
  $('btn-open-merge').addEventListener('click', openMergeDialog);
  $('btn-banner-merge').addEventListener('click', openMergeDialog);
  $('btn-open-create').addEventListener('click', () => $('create-dialog').showModal());
  $('add-group-search').addEventListener('input', renderAddGroupList);
  $('retry-mutation').addEventListener('click', () => run(sendPending));
  $('dialog-retry').addEventListener('click', () => run(sendPending));
  $('dialog-cancel').addEventListener('click', () => { if (!busy) closeDialog(); });
  $('dialog-x').addEventListener('click', () => { if (!busy) closeDialog(); });
  $('dialog-preset').addEventListener('change', preview);
  $('dialog-device').addEventListener('change', preview);
  document.querySelectorAll('[data-close]').forEach(el => {
    el.addEventListener('click', () => { const d = $(el.dataset.close); if (d?.open) d.close(); });
  });

  $('license-form').addEventListener('submit', event => {
    event.preventDefault();
    if (busy || pending || !loaded) return;
    const count = Number($('license-quantity').value);
    const key = $('license-key').value.trim();
    if (!Number.isInteger(count) || count < 1 || count > Number($('license-quantity').max)) return;
    mutate('', { preset: $('license-preset').value, count, label: $('license-label').value.trim(), ...(count === 1 && key ? { key } : {}) });
  });
  $('copy-all-keys').addEventListener('click', () => run(() => copy(issued.map(i => i.key).join('\r\n'))));
  $('hide-issued-keys').addEventListener('click', () => { issuedHidden = !issuedHidden; renderIssued(); });
  $('export-keys').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + issued.map(i => i.key).join('\r\n')], { type: 'text/plain;charset=utf-8' }));
    const a = node('a'); a.href = url; a.download = '卡密-' + issued.length + '张.txt';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $('merge-form').addEventListener('submit', event => {
    event.preventDefault();
    const groups = buildGroups(licenses);
    const picked = groups.filter(g => mergeSelected.has(g.groupId));
    if (picked.length < 2) { message('请至少勾选 2 项进行合并。', true); return; }
    const targetName = $('merge-target-name').value.trim();
    if (!targetName) { message('请输入合并后的主播名称。', true); return; }
    const targetGroupId = picked[0].groupId.startsWith('grp-') ? picked[0].groupId : 'grp-' + Date.now().toString(36);
    const ids = picked.flatMap(g => g.items.map(i => i.id));
    run(async () => {
      await api('/groups/assign', { licenseIds: ids, groupId: targetGroupId, groupName: targetName });
      $('merge-dialog').close();
      expandedGroups.add(targetGroupId);
      await refresh();
      message('已将 ' + ids.length + ' 张卡密合并到主播「' + targetName + '」名下。');
    });
  });

  $('add-to-group-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!addGroupTarget || !addGroupSelected.size) { message('请至少勾选 1 张要添入的卡密。', true); return; }
    const targetGroupId = addGroupTarget.groupId.startsWith('grp-') ? addGroupTarget.groupId : 'grp-' + Date.now().toString(36);
    const existingIds = addGroupTarget.items.map(i => i.id);
    const addedIds = [...addGroupSelected];
    const allIds = [...new Set([...existingIds, ...addedIds])];
    const syncPerm = $('add-group-sync-perm').checked;
    const topPerm = highestPerm(addGroupTarget.items);
    const targetName = addGroupTarget.name;
    run(async () => {
      // 确保原有组内成员也绑定到同一个持久化 groupId
      await api('/groups/assign', { licenseIds: existingIds, groupId: targetGroupId, groupName: targetName });
      await api('/groups/assign', {
        licenseIds: addedIds,
        groupId: targetGroupId,
        groupName: targetName,
        ...(syncPerm ? { syncMode: topPerm } : {}),
      });
      $('add-to-group-dialog').close();
      expandedGroups.add(targetGroupId);
      await refresh();
      message('已将 ' + addedIds.length + ' 张卡密添入主播「' + targetName + '」名下' + (syncPerm ? '并同步权限' : '') + '。');
    });
  });

  $('dialog-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!dialog || dialog.stale || busy || pending) return;
    if (dialog.action === 'group-library') {
      const checked = document.querySelector('input[name="dialog-library-mode"]:checked');
      if (!checked) return;
      const ids = dialog.group.items.map(i => i.id);
      run(async () => {
        await api('/groups/permission', { licenseIds: ids, mode: checked.value });
        closeDialog();
        await refresh();
        message('已统一更新该主播名下 ' + ids.length + ' 张卡密的云端库权限。');
      });
      return;
    }
    if (dialog.action === 'group-rename') {
      const nextName = $('dialog-rename').value.trim();
      if (!nextName) return;
      const targetGroupId = dialog.group.groupId.startsWith('grp-') ? dialog.group.groupId : 'grp-' + Date.now().toString(36);
      const ids = dialog.group.items.map(i => i.id);
      run(async () => {
        await api('/groups/rename', { groupId: targetGroupId, licenseIds: ids, groupName: nextName });
        closeDialog();
        expandedGroups.add(targetGroupId);
        await refresh();
        message('已将主播组重命名为「' + nextName + '」。');
      });
      return;
    }
    const { action, item } = dialog;
    let body;
    if (action === 'extend') body = { preset: $('dialog-preset').value };
    else if (action === 'rebind') body = { deviceId: $('dialog-device').value || null };
    else if (action === 'policy') body = { policy: $('dialog-policy').value };
    else if (action === 'library') {
      const checked = document.querySelector('input[name="dialog-library-mode"]:checked');
      if (!checked) return;
      body = { mode: checked.value };
    }
    else if (action === 'disable') body = { disabled: item.disabledAt === null };
    else if (action === 'key') body = { key: $('dialog-key').value.trim() };
    else return;
    const seg = action === 'policy' ? 'player-name-policy' : action === 'library' ? 'library-admin' : action;
    $('dialog-error').hidden = true;
    mutate('/' + item.id + '/' + seg, { ...body, revision: item.revision });
  });

  run(refresh);
})();
`;
