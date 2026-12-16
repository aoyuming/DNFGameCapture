// Redesigned DNF 共享库管理台 (unified dark-blue 100vh layout with tag-chip editor & tabbed review workspace).
export function buildLibraryAdminPage(csrfToken: string): string {
  const token = csrfToken.replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[value]!);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="dnf-admin-csrf" content="${token}">
  <title>DNF 共享库管理台</title>
  <link rel="stylesheet" href="/admin/library/style.css">
</head>
<body>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-badge">DNF</div>
        <div>
          <div class="brand-title-row">
            <h1>共享库管理台</h1>
            <nav class="top-nav">
              <a href="/admin">管理首页</a>
              <a href="/admin/broadcasters">主播管理</a>
              <a href="/admin/licenses">密钥管理</a>
              <a href="/admin/voices">声音管理</a>
            </nav>
          </div>
          <div class="brand-sub">公共选手库直管 · 标签化编辑游戏ID · 增量投稿与删除审核 · 版本快照回滚</div>
        </div>
      </div>
      <div class="top-actions">
        <div class="sync-pill"><span class="sync-dot"></span><span id="status-text">正在读取公共库...</span></div>
        <button type="button" id="btn-open-import">📥 批量导入</button>
        <button type="button" id="btn-open-ops">📜 变更记录 / 回滚</button>
        <button type="button" id="btn-refresh" class="primary">🔄 刷新</button>
      </div>
    </header>

    <div id="message" role="status" aria-live="polite" hidden></div>

    <section class="kpi-grid" aria-label="公共库统计">
      <div class="kpi-card active-kpi" id="kpi-public" role="button" tabindex="0">
        <div class="kpi-label"><span>公共库 · 选手 / 游戏ID</span><span class="pill pill-blue">主库</span></div>
        <div class="kpi-val c-blue" id="stat-public">0 / 0</div>
        <div class="kpi-sub">宽屏双栏管理 · 点击任意选手标签化增删</div>
      </div>
      <div class="kpi-card" id="kpi-review" role="button" tabindex="0">
        <div class="kpi-label"><span>待审核投稿</span><span class="pill pill-ok" id="kpi-review-badge">已清零</span></div>
        <div class="kpi-val c-text" id="stat-pending">0</div>
        <div class="kpi-sub" id="stat-pending-sub">待审游戏ID：0</div>
      </div>
      <div class="kpi-card" id="kpi-health" role="button" tabindex="0">
        <div class="kpi-label"><span>数据健康体检</span><span class="pill pill-ok" id="kpi-health-badge">健康</span></div>
        <div class="kpi-val c-ok" id="stat-conflict">0 冲突</div>
        <div class="kpi-sub" id="stat-health-sub">重复游戏ID 0 项 · 归属冲突 0 项</div>
      </div>
      <div class="kpi-card" id="kpi-ops" role="button" tabindex="0">
        <div class="kpi-label"><span>历史快照 / 静默规则</span><span class="pill pill-blue">运维</span></div>
        <div class="kpi-val c-text" id="stat-ops">0 / 0</div>
        <div class="kpi-sub">每次发布自动留档 · 支持一键回滚</div>
      </div>
    </section>

    <div class="mode-bar">
      <div class="mode-tabs" role="tablist">
        <button type="button" class="mode-tab active" id="tab-public" role="tab" aria-selected="true">
          📚 公共库管理 <span class="tab-badge" id="tab-public-count">0</span>
        </button>
        <button type="button" class="mode-tab" id="tab-review" role="tab" aria-selected="false">
          📋 审核工作台 <span class="tab-badge" id="tab-review-count">0</span>
        </button>
      </div>
      <div class="mode-right" id="public-toolbar">
        <button type="button" id="btn-public-merge">🔗 合并选手</button>
        <button type="button" id="btn-public-new" class="primary">＋ 新建选手</button>
      </div>
      <div class="mode-right" id="review-toolbar" hidden>
        <button type="button" id="btn-resolve-by-name">🧩 按名称一键合并</button>
        <button type="button" id="btn-approve-added" class="ok">⚡ 一键通过新增</button>
      </div>
    </div>

    <!-- 模式 1：宽屏公共库管理 -->
    <main class="workspace" id="view-public">
      <section class="panel" aria-label="选手目录">
        <div class="panel-head">
          <div class="panel-title">选手目录 <span class="panel-sub" id="public-meta">读取中...</span></div>
          <select id="public-sort" class="compact-select" aria-label="排序方式">
            <option value="count">按游戏ID数</option>
            <option value="name">按名称排序</option>
          </select>
        </div>
        <div class="search-bar">
          <input id="public-search" aria-label="搜索公共库" placeholder="搜索选手名、别名或游戏ID...">
        </div>
        <div class="scroll-list" id="public-player-list"></div>
      </section>

      <section class="panel" aria-label="选手详情编辑">
        <div class="panel-head">
          <div class="panel-title">
            <span id="public-edit-state">选手详情与游戏ID管理</span>
            <span class="pill pill-warn" id="public-dirty-pill" hidden>有未保存修改</span>
            <span class="pill pill-danger" id="public-stale-pill" hidden>公共库版本已变化</span>
          </div>
          <div class="head-actions">
            <button type="button" id="btn-public-text-mode" class="ghost sm">📝 切换批量文本模式</button>
            <button type="button" id="btn-public-reload" class="ghost sm" disabled>↺ 重载</button>
            <button type="button" id="btn-public-save" class="primary sm" disabled>💾 保存修改</button>
          </div>
        </div>
        <div class="editor-body" id="public-editor">
          <p class="empty">正在读取公共库...</p>
        </div>
      </section>
    </main>

    <!-- 模式 2：宽屏审核工作台 -->
    <main class="workspace" id="view-review" hidden>
      <section class="panel" aria-labelledby="pending-heading">
        <div class="panel-head">
          <div class="panel-title"><span id="pending-heading">待审核投稿</span> <span class="panel-sub" id="pending-meta">0 / 0 条</span></div>
          <label class="checkbox-line"><input type="checkbox" id="check-all">全选</label>
        </div>
        <div class="search-bar">
          <input id="pending-search" aria-label="搜索待审核投稿" placeholder="搜索名称 / ID / 主播...">
          <select id="conflict-filter" class="compact-select" aria-label="待审核筛选">
            <option value="all">全部</option>
            <option value="updates_only">仅补充ID</option>
            <option value="has_new_player">含新选手</option>
            <option value="clean">无冲突</option>
            <option value="conflict">有冲突</option>
          </select>
        </div>
        <div class="scroll-list" id="pending-list"></div>
      </section>

      <section class="panel" aria-labelledby="detail-heading">
        <div class="panel-head">
          <div>
            <div class="panel-title"><span id="detail-heading">投稿详情</span> <span class="panel-sub" id="detail-meta">未选择投稿</span></div>
          </div>
          <button type="button" id="btn-detail-reload" class="ghost sm" disabled>↺ 重新载入</button>
        </div>
        <div id="detail-view" class="editor-body"><p class="empty">暂无选中投稿</p></div>
        <footer class="review-footer">
          <div class="review-footer-left">
            <span>已选 <b id="selected-count">0</b> 条</span>
            <span id="selected-info" class="panel-sub"></span>
            <button type="button" id="btn-clear-selected" class="ghost sm" disabled>取消选择</button>
          </div>
          <div class="review-footer-actions">
            <button type="button" id="btn-reject" class="danger" disabled>✕ 驳回当前/选中</button>
            <button type="button" id="btn-approve" class="primary" disabled>✓ 通过当前/选中</button>
          </div>
        </footer>
      </section>
    </main>
  </div>

  <!-- 批量导入弹窗 -->
  <dialog id="import-dialog" class="modal-dialog" aria-labelledby="import-heading">
    <div class="modal-head">
      <h2 id="import-heading">📥 批量导入公共库（旧版文本 / v2 JSON）</h2>
      <button type="button" id="btn-import-close" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <p class="modal-hint">支持直接粘贴 <code>选手=(游戏ID一)(游戏ID二)</code> 格式或新版 v2 JSON，导入前会自动检查归属冲突与重复游戏ID。</p>
      <textarea id="public-import-text" rows="9" aria-label="导入内容" placeholder="大仙=(上海1大仙)(广东1老仙#剑魂)"></textarea>
      <div id="import-result" class="modal-result" role="status"></div>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-import-cancel" class="ghost">取消</button>
      <button type="button" id="btn-public-import" class="primary">检查并导入</button>
    </div>
  </dialog>

  <!-- 运维 / 回滚 / 体检 / 规则弹窗 -->
  <dialog id="ops-dialog" class="modal-dialog modal-lg" aria-labelledby="ops-heading">
    <div class="modal-head">
      <h2 id="ops-heading">🛠️ 公共库维护与历史回滚</h2>
      <button type="button" id="btn-ops-close" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <div class="ops-tabs">
        <button type="button" class="fchip active" id="ops-tab-snap">📜 变更记录与回滚 (<span id="ops-cnt-snap">0</span>)</button>
        <button type="button" class="fchip" id="ops-tab-dup">🔗 共用游戏ID查看 (<span id="ops-cnt-dup">0</span>)</button>
        <button type="button" class="fchip" id="ops-tab-rej">🔇 静默 / 清理规则 (<span id="ops-cnt-rej">0</span>)</button>
      </div>
      <div id="ops-pane-snap" class="ops-list"></div>
      <div id="ops-pane-dup" class="ops-list" hidden></div>
      <div id="ops-pane-rej" class="ops-list" hidden></div>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-ops-done" class="ghost">关闭</button>
    </div>
  </dialog>

  <!-- 合并公共选手弹窗 -->
  <dialog id="merge-dialog" class="modal-dialog" aria-labelledby="merge-heading">
    <div class="modal-head">
      <h2 id="merge-heading">🔗 合并公共选手</h2>
      <button type="button" id="btn-merge-close" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <input id="merge-search" placeholder="筛选选手名称或游戏ID..." aria-label="筛选要合并的选手">
      <div id="merge-options" class="merge-options"></div>
      <label class="field-block"><span>保留选手ID（合并后其余ID自动重定向到此选手）</span><select id="merge-target" aria-label="保留选手ID"></select></label>
      <div class="merge-preview-box">
        <div class="merge-preview-title">合并预览</div>
        <div id="merge-preview" class="merge-preview"></div>
      </div>
      <p id="merge-error" class="review-note" role="status" hidden></p>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-merge-cancel" class="ghost">取消</button>
      <button type="button" id="btn-merge-confirm" class="danger">确认合并</button>
    </div>
  </dialog>

  <!-- 批量冲突合并弹窗 -->
  <dialog id="conflict-batch-dialog" class="modal-dialog modal-xl" aria-labelledby="conflict-batch-heading">
    <div class="modal-head">
      <h2 id="conflict-batch-heading">🧩 批量冲突合并预览</h2>
      <button type="button" id="btn-conflict-batch-x" class="ghost sm">✕</button>
    </div>
    <div class="modal-body conflict-batch-body">
      <p id="conflict-batch-summary" class="modal-hint" aria-live="polite"></p>
      <div class="conflict-batch-tools" role="group" aria-label="冲突组选择操作">
        <button type="button" id="btn-conflict-batch-safe-all" class="ghost sm">选择安全项</button>
        <button type="button" id="btn-conflict-batch-clear" class="ghost sm">清空选择</button>
      </div>
      <div id="conflict-batch-list" class="conflict-batch-list" role="list" aria-label="冲突处理组"></div>
      <p id="conflict-batch-error" class="review-note" role="status" hidden></p>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-conflict-batch-cancel" class="ghost">取消</button>
      <button type="button" id="btn-conflict-batch-confirm" class="danger">确认合并</button>
    </div>
  </dialog>

  <!-- 删除公共选手弹窗 -->
  <dialog id="delete-entity-dialog" class="modal-dialog" aria-labelledby="delete-entity-heading">
    <div class="modal-head">
      <h2 id="delete-entity-heading">🗑️ 删除公共选手</h2>
      <button type="button" id="btn-delete-entity-x" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <p id="delete-entity-desc" class="reject-item-desc"></p>
      <label class="reject-item-check">
        <input type="checkbox" id="delete-entity-purge" checked>
        <span>同时清理所有客户端本机残留，并拦截旧投稿再次顶回（推荐）</span>
      </label>
      <label class="field-block" id="delete-entity-cooldown-wrap"><span>清理与防复活时长（随时可在「静默 / 清理规则」撤销）</span>
        <select id="delete-entity-cooldown">
          <option value="30" selected>30 天（推荐）</option>
          <option value="90">90 天</option>
          <option value="permanent">永久清理</option>
        </select>
      </label>
      <p class="modal-hint">删除前会自动保存一份版本快照，可在「变更记录 / 回滚」随时一键恢复。</p>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-delete-entity-cancel" class="ghost">取消</button>
      <button type="button" id="btn-delete-entity-confirm" class="danger">确认删除</button>
    </div>
  </dialog>

  <!-- 保存修改时删除别名/游戏ID的静默规则确认弹窗 -->
  <dialog id="save-removed-dialog" class="modal-dialog" aria-labelledby="save-removed-heading">
    <div class="modal-head">
      <h2 id="save-removed-heading">💾 确认保存并处理已删除项</h2>
      <button type="button" id="btn-save-removed-x" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <p id="save-removed-desc" class="reject-item-desc"></p>
      <label class="reject-item-check">
        <input type="checkbox" id="save-removed-silence" checked>
        <span>同时加入静默规则，防止旧客户端投稿再次把这些别名/游戏ID顶回（推荐）</span>
      </label>
      <div id="save-removed-opts">
        <label class="reject-item-check">
          <input type="checkbox" id="save-removed-client-delete" checked>
          <span>同时通知客户端自动清理本机残留（新版客户端同步后自动移除）</span>
        </label>
        <label class="field-block"><span>静默与清理时长（随时可在「静默 / 清理规则」撤销；重新加回时也会自动撤销）</span>
          <select id="save-removed-cooldown">
            <option value="7">7 天</option>
            <option value="30" selected>30 天（推荐）</option>
            <option value="90">90 天</option>
            <option value="permanent">永久静默</option>
          </select>
        </label>
      </div>
      <p class="modal-hint">保存前会自动留存版本快照，随时可在「变更记录 / 回滚」一键恢复。</p>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-save-removed-cancel" class="ghost">取消</button>
      <button type="button" id="btn-save-removed-confirm" class="primary">确认保存</button>
    </div>
  </dialog>

  <!-- 单项驳回与静默弹窗 -->
  <dialog id="reject-item-dialog" class="modal-dialog" aria-labelledby="reject-item-heading">
    <div class="modal-head">
      <h2 id="reject-item-heading">🚫 驳回单项新增</h2>
      <button type="button" id="btn-reject-item-x" class="ghost sm">✕</button>
    </div>
    <div class="modal-body">
      <p id="reject-item-desc" class="reject-item-desc"></p>
      <label class="field-block"><span>静默时长（期间不再提示该新增）</span>
        <select id="reject-item-cooldown">
          <option value="7">7 天</option>
          <option value="30" selected>30 天（推荐）</option>
          <option value="90">90 天</option>
          <option value="permanent">永久静默</option>
        </select>
      </label>
      <label class="reject-item-check">
        <input type="checkbox" id="reject-item-client-delete">
        <span>同时通知客户端删除此错误数据（新版客户端同步后自动删除）</span>
      </label>
      <p class="modal-hint">将同时从当前所有待审投稿中移除此新增项；若投稿已无其他新增内容将自动结单。</p>
    </div>
    <div class="modal-foot">
      <button type="button" id="btn-reject-item-cancel" class="ghost">取消</button>
      <button type="button" id="btn-reject-item-confirm" class="danger">确认驳回</button>
    </div>
  </dialog>

  <script src="/admin/library/app.js"></script>
</body>
</html>`;
}

export const LIBRARY_ADMIN_CSS = String.raw`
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
button.sm { padding: 4px 9px; font-size: 12px; border-radius: 6px; }
button:disabled { opacity: .45; cursor: not-allowed; }
input, select, textarea {
  width: 100%; border: 1px solid var(--line); background: var(--input-bg); color: var(--text);
  border-radius: 7px; padding: 6px 10px; outline: none; font-size: 13px;
}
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
  background: linear-gradient(135deg, #2563eb, #0ea5e9); font-weight: 800; font-size: 13px; color: #fff; flex-shrink: 0;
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

/* 消息提示条 */
#message {
  position: fixed; right: 20px; bottom: 20px; max-width: min(560px, calc(100vw - 40px));
  max-height: 180px; overflow: auto; padding: 10px 15px; border-radius: 9px;
  border: 1px solid var(--accent); background: #13223e; color: #eff6ff;
  z-index: 90; font-size: 12.5px; font-weight: 600; line-height: 1.55;
  box-shadow: 0 12px 32px rgba(0, 0, 0, .55); cursor: pointer;
}
#message.error { border-color: var(--danger); background: #3b131b; color: #ffe4e6; }

/* 4张 KPI 卡 */
.kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; flex-shrink: 0; }
.kpi-card {
  background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 11px 14px;
  cursor: pointer; transition: border-color .15s, background .15s;
}
.kpi-card:hover { border-color: var(--line-strong); background: #141c2b; }
.kpi-card.active-kpi { border-color: var(--accent); box-shadow: inset 0 0 0 1px rgba(59, 130, 246, .35); }
.kpi-label { color: var(--muted); font-size: 12px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.kpi-val { font-size: 24px; font-weight: 800; margin-top: 4px; line-height: 1.15; }
.kpi-val.c-blue { color: #60a5fa; }
.kpi-val.c-ok { color: #4ade80; }
.kpi-val.c-warn { color: #fbbf24; }
.kpi-val.c-text { color: var(--text); }
.kpi-sub { color: var(--faint); font-size: 11.5px; margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 模式切换条 */
.mode-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
  background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 7px 10px;
}
.mode-tabs { display: flex; align-items: center; gap: 6px; }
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
.tab-badge.alert { background: var(--warn); color: #111827; }
.mode-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* 双栏主工作区（100vh 剩余高度全占满） */
.workspace {
  flex: 1; min-height: 0; display: grid; grid-template-columns: 360px minmax(0, 1fr); gap: 12px;
}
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
.checkbox-line { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); cursor: pointer; white-space: nowrap; }
.checkbox-line input { width: 15px; height: 15px; margin: 0; accent-color: var(--accent); }
.search-bar {
  padding: 9px 12px; border-bottom: 1px solid var(--line); display: flex; gap: 7px; flex-shrink: 0;
}
.search-bar input { flex: 1; min-width: 0; }
.scroll-list {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 8px; display: flex; flex-direction: column; gap: 6px;
}
.editor-body {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 14px 16px; display: flex; flex-direction: column; gap: 13px;
}
.empty { color: var(--muted); margin: 0; padding: 18px 12px; text-align: center; line-height: 1.6; }

/* 徽标 */
.pill {
  display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px;
  font-size: 11px; font-weight: 600; white-space: nowrap;
}
.pill-ok { background: var(--ok-soft); color: #86efac; }
.pill-warn { background: var(--warn-soft); color: #fcd34d; }
.pill-danger { background: var(--danger-soft); color: #fca5a5; }
.pill-blue { background: var(--accent-soft); color: #93c5fd; }

/* 左侧选手卡片 */
.player-card {
  display: flex; align-items: center; justify-content: flex-start; gap: 10px;
  padding: 9px 11px; border-radius: 9px; border: 1px solid transparent;
  background: rgba(255, 255, 255, .016); cursor: pointer; text-align: left; width: 100%; font-weight: 400;
}
.player-card:hover:not(:disabled) { background: var(--panel-2); border-color: var(--line); }
.player-card.active { background: rgba(59, 130, 246, .14); border-color: rgba(59, 130, 246, .65); }
.avatar {
  width: 34px; height: 34px; border-radius: 9px; background: var(--panel-2); border: 1px solid var(--line-strong);
  display: grid; place-items: center; font-weight: 700; color: #93c5fd; flex-shrink: 0; font-size: 14px;
}
.player-card.active .avatar { background: var(--accent); border-color: var(--accent); color: #fff; }
.pcard-info { flex: 1; min-width: 0; }
.pcard-name { font-weight: 700; font-size: 13.5px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pcard-aliases { color: var(--muted); font-size: 11.5px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.count-pill {
  padding: 3px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700;
  background: var(--panel-2); border: 1px solid var(--line); color: #93c5fd; flex-shrink: 0;
}

/* 右侧公共库编辑区 */
.entity-banner {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 12px 14px; border-radius: 10px; background: var(--panel-2); border: 1px solid var(--line);
}
.entity-banner-left { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
.entity-avatar-lg {
  width: 42px; height: 42px; border-radius: 11px; background: linear-gradient(135deg, #2563eb, #3b82f6);
  display: grid; place-items: center; font-size: 17px; font-weight: 800; color: #fff; flex-shrink: 0;
}
.entity-name-lg { font-size: 16.5px; font-weight: 800; overflow-wrap: anywhere; }
.entity-id-mono { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; color: var(--muted); margin-top: 2px; overflow-wrap: anywhere; }
.entity-banner-actions { display: flex; gap: 7px; flex-wrap: wrap; flex-shrink: 0; }

.section-card {
  border: 1px solid var(--line); border-radius: 10px; background: rgba(12, 17, 27, .55);
  padding: 12px 14px; display: flex; flex-direction: column; gap: 10px;
}
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.section-title { font-weight: 700; font-size: 13.5px; display: flex; align-items: center; gap: 7px; }
.section-hint { color: var(--muted); font-size: 12px; }
.chip-wrap { display: flex; flex-wrap: wrap; gap: 7px; }
.alias-chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px 5px 11px;
  border-radius: 999px; background: var(--accent-soft); border: 1px solid rgba(59, 130, 246, .38);
  color: #dbeafe; font-size: 12.5px; font-weight: 600; max-width: 100%; overflow-wrap: anywhere;
}
.alias-chip.main-chip { background: rgba(34, 197, 94, .16); border-color: rgba(34, 197, 94, .45); color: #bbf7d0; }
.chip-del {
  width: 18px; height: 18px; border-radius: 50%; border: 0; padding: 0; flex-shrink: 0;
  background: rgba(255, 255, 255, .12); color: inherit; font-size: 12px; display: grid; place-items: center;
}
.chip-del:hover:not(:disabled) { background: var(--danger); color: #fff; border: 0; }

.gameid-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 7px; }
.gid-chip {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 7px 9px 7px 11px; border-radius: 8px; background: var(--panel); border: 1px solid var(--line);
}
.gid-chip:hover { border-color: var(--line-strong); }
.gid-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.gid-job {
  display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 11px; margin-left: 5px;
  background: var(--purple-soft); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, .3);
}
.quick-add-row { display: flex; gap: 8px; }
.quick-add-row input { flex: 1; }

/* 审核列表与详情 */
.pending-item {
  display: flex; gap: 9px; align-items: flex-start; padding: 10px 11px; border-radius: 9px;
  border: 1px solid var(--line); background: rgba(255, 255, 255, .016);
}
.pending-item:hover { background: var(--panel-2); }
.pending-item.active { background: rgba(59, 130, 246, .14); border-color: rgba(59, 130, 246, .65); }
.pending-item.conflict { border-left: 3px solid var(--warn); }
.pending-item.has-delete { border-left: 3px solid var(--danger); }
.pending-item input[type="checkbox"] { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--accent); flex-shrink: 0; }
.pending-open {
  flex: 1; min-width: 0; display: block; text-align: left; border: 0; background: transparent;
  padding: 0; font-weight: 400; white-space: normal;
}
.pending-open:hover:not(:disabled) { background: transparent; border: 0; }
.pending-title { display: block; font-weight: 700; font-size: 13px; color: var(--text); overflow-wrap: anywhere; }
.pending-device { display: block; margin-top: 2px; color: var(--faint); font-size: 11px; font-family: ui-monospace, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pending-sub { display: block; color: var(--muted); font-size: 11.5px; margin-top: 4px; line-height: 1.45; overflow-wrap: anywhere; }
.pending-tags { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 6px; }

.detail-summary { color: var(--muted); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.submission-summary {
  padding: 10px 12px; border-radius: 9px; border: 1px solid var(--line); background: var(--panel-2);
  font-size: 12.5px; line-height: 1.6; overflow-wrap: anywhere;
}
.submission-summary p { margin: 2px 0; }
.submission-summary p:nth-child(2) { color: #93c5fd; font-weight: 600; }
.conflict-row {
  color: #fde68a; border: 1px solid rgba(245, 158, 11, .35); border-left: 3px solid var(--warn);
  background: rgba(245, 158, 11, .1); padding: 9px 11px; border-radius: 8px;
  font-size: 12.5px; line-height: 1.55; overflow-wrap: anywhere;
}
.conflict-row.delete-box {
  color: #fecaca; border-color: rgba(239, 68, 68, .42); border-left-color: var(--danger);
  background: rgba(239, 68, 68, .1);
}
.conflict-merge { max-width: 100%; white-space: normal; text-align: left; }
.reconciliation-list, .unchanged-entities, .automatic-group-list {
  border: 1px solid var(--line); border-radius: 9px; padding: 0 12px; background: rgba(12, 17, 27, .45);
  font-size: 12px; overflow-wrap: anywhere;
}
summary { cursor: pointer; padding: 9px 0; color: var(--muted); font-weight: 600; }
.reconciliation-rows { max-height: 180px; overflow: auto; padding-bottom: 8px; }
.reconciliation-rows p { margin: 0 0 6px; line-height: 1.55; }
.review-entity {
  border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; margin: 0;
  background: rgba(12, 17, 27, .5); display: flex; flex-direction: column; gap: 9px; min-width: 0;
}
.review-entity legend { color: #93c5fd; font-weight: 700; font-size: 13px; padding: 0 6px; }
.review-entity label span { display: block; color: var(--muted); font-size: 12px; margin-bottom: 4px; }
.delta-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.entity-delta { font-size: 12.5px; line-height: 1.55; color: #86efac; }
.entity-delta p { margin: 5px 0 4px; color: var(--muted); font-size: 12px; }
.delta-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 6px; }
.delta-chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 6px 4px 10px;
  border: 1px solid rgba(34, 197, 94, .35); background: var(--ok-soft); border-radius: 999px;
  font-size: 12px; color: var(--text); max-width: 100%; overflow-wrap: anywhere;
}
.delta-chip button { padding: 2px 7px; font-size: 11px; border-radius: 999px; }
.review-note { color: #fbbf24; font-size: 12px; margin: 0; overflow-wrap: anywhere; }
.review-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.review-footer {
  padding: 9px 14px; border-top: 1px solid var(--line); background: #0e1420;
  display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-shrink: 0; flex-wrap: wrap;
}
.review-footer-left { display: flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--muted); }
.review-footer-left b { color: var(--text); }
.review-footer-actions { display: flex; align-items: center; gap: 8px; }

/* 弹窗通用样式 */
.modal-dialog {
  width: min(640px, calc(100vw - 24px)); max-height: calc(100dvh - 32px);
  padding: 0; border: 1px solid var(--line-strong); border-radius: 12px;
  background: var(--panel); color: var(--text); box-shadow: 0 24px 64px rgba(0, 0, 0, .65);
  overflow: hidden;
}
.modal-dialog.modal-lg { width: min(760px, calc(100vw - 24px)); }
.modal-dialog.modal-xl { width: min(920px, calc(100vw - 24px)); height: min(740px, calc(100dvh - 28px)); }
.modal-dialog[open] { display: flex; flex-direction: column; }
.modal-dialog::backdrop { background: rgba(3, 6, 12, .74); backdrop-filter: blur(2px); }
.modal-head {
  padding: 13px 16px; border-bottom: 1px solid var(--line);
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
}
.modal-head h2 { margin: 0; font-size: 15px; font-weight: 700; }
.modal-body {
  padding: 14px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 11px;
  flex: 1; min-height: 0;
}
.modal-foot {
  padding: 11px 16px; border-top: 1px solid var(--line); background: #0e1420;
  display: flex; justify-content: flex-end; gap: 8px; flex-shrink: 0;
}
.modal-hint { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.modal-result { color: #fbbf24; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.field-block { display: flex; flex-direction: column; gap: 5px; }
.field-block > span { color: var(--muted); font-size: 12px; }

/* 运维弹窗列表 */
.ops-tabs { display: flex; gap: 7px; flex-wrap: wrap; }
.fchip {
  padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 600;
  border: 1px solid var(--line); background: transparent; color: var(--muted);
}
.fchip.active { background: var(--accent-soft); border-color: rgba(59, 130, 246, .55); color: #93c5fd; }
.ops-list { display: flex; flex-direction: column; gap: 7px; }
.ops-row {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
  padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--input-bg);
}
.ops-diff-box {
  margin-top: 7px; padding-top: 7px; border-top: 1px dashed rgba(255, 255, 255, .1);
  display: flex; flex-direction: column; gap: 4px; font-size: 12px;
}
.ops-diff-add { color: #86efac; }
.ops-diff-del { color: #fca5a5; }
.actor-kind { color: var(--muted); font-size: 12px; font-weight: 600; }
.actor-who {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 9px; border-radius: 6px; font-size: 12.5px; font-weight: 700;
  background: rgba(56, 189, 248, .2); border: 1px solid rgba(56, 189, 248, .55); color: #7dd3fc;
}
.actor-label {
  display: inline-flex; align-items: center;
  padding: 2px 8px; border-radius: 6px; font-size: 11.5px; font-weight: 600;
  background: var(--purple-soft); border: 1px solid rgba(168, 85, 247, .4); color: #d8b4fe;
}
.ops-meta { min-width: 0; overflow-wrap: anywhere; line-height: 1.5; font-size: 12.5px; }
.ops-sub { color: var(--muted); font-size: 11.5px; margin-top: 2px; }
.ops-actions { display: flex; gap: 6px; flex-shrink: 0; }

/* 合并弹窗 */
.merge-options {
  max-height: 210px; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px;
  padding: 6px 10px; background: var(--input-bg); display: flex; flex-direction: column; gap: 4px;
}
.merge-options label { display: flex; align-items: center; gap: 8px; padding: 5px 4px; cursor: pointer; font-size: 12.5px; overflow-wrap: anywhere; }
.merge-options input { width: 16px; height: 16px; flex-shrink: 0; accent-color: var(--accent); }
.merge-preview-box { border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; background: rgba(12, 17, 27, .55); }
.merge-preview-title { font-weight: 700; font-size: 12.5px; margin-bottom: 6px; color: #93c5fd; }
.merge-preview { font-size: 12px; line-height: 1.65; color: var(--muted); overflow-wrap: anywhere; }
.merge-preview p { margin: 4px 0; }

/* 批量冲突合并弹窗 */
.conflict-batch-body { overflow: hidden; }
.conflict-batch-tools { display: flex; gap: 8px; flex-shrink: 0; }
.conflict-batch-list {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  border-block: 1px solid var(--line);
}
.conflict-batch-row {
  display: grid; grid-template-columns: 40px minmax(0, 1fr) 240px; gap: 10px;
  padding: 11px 4px; border-bottom: 1px solid rgba(255, 255, 255, .07); min-width: 0;
}
.conflict-batch-row:last-child { border-bottom: 0; }
.conflict-batch-check { display: flex; align-items: flex-start; justify-content: center; padding-top: 4px; cursor: pointer; }
.conflict-batch-check input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
.conflict-batch-copy, .conflict-batch-target { min-width: 0; overflow-wrap: anywhere; }
.conflict-batch-kind { display: block; color: #60a5fa; font-size: 13px; font-weight: 700; }
.conflict-batch-row[data-kind="ambiguous"] .conflict-batch-kind { color: #fbbf24; }
.conflict-batch-line { margin: 4px 0 0; color: var(--muted); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.conflict-batch-line strong { color: var(--text); }
.conflict-batch-target > span { display: block; color: var(--muted); font-size: 12px; margin-bottom: 5px; }
.conflict-batch-fixed { color: var(--text); font-size: 12px; line-height: 1.55; }
.conflict-batch-reason { color: #fbbf24; font-size: 12px; line-height: 1.55; }

/* 单项驳回弹窗 */
.reject-item-desc { margin: 0; color: #93c5fd; font-size: 13.5px; font-weight: 600; line-height: 1.55; overflow-wrap: anywhere; }
.reject-item-check { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; line-height: 1.5; cursor: pointer; }
.reject-item-check input { width: 16px; height: 16px; margin-top: 2px; flex-shrink: 0; accent-color: var(--danger); }

@media (max-width: 1080px) {
  html, body { overflow: auto; height: auto; }
  .app-shell { height: auto; overflow: visible; }
  .workspace { grid-template-columns: 1fr; }
  .panel { max-height: 680px; }
  .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 680px) {
  .topbar { flex-direction: column; align-items: flex-start; }
  .conflict-batch-row { grid-template-columns: 36px minmax(0, 1fr); }
  .conflict-batch-target { grid-column: 2; }
}
`;

export const LIBRARY_ADMIN_JS = String.raw`
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const csrf = document.querySelector('meta[name="dnf-admin-csrf"]').content;
  const fields = [['names', '并列名称 / 别名'], ['gameIds', '游戏ID']];
  const CONFLICT_BATCH_GROUP_LIMIT = 100;
  const conflictBatchLimitMessage = '单次最多选择 100 组冲突。当前批次已满，请先提交后再处理其余候选。';
  const conflictBatchStaleMessage = '冲突数据已变化，已刷新预览并清空旧选择，请重新核对。';
  let state = { revision: 0, entities: [], submissions: [], conflictResolutionGroups: [], conflictResolutionStats: {}, rejectionRules: [], publicGameIdDuplicates: [], snapshots: [], stats: {} };
  let loaded = false, busy = false, active = null, reviewDirty = false, reviewRevision = 0;
  let mode = 'public', modeInitialized = false, opsTab = 'snap';
  let publicId = null, publicDirty = false, publicRevision = 0, publicTextMode = false, publicCreating = false;
  let publicDraftNames = [], publicDraftGameIds = [];
  const selected = new Map();
  const conflictBatchSelections = new Map();
  let mergeRevision = 0, conflictBatchRevision = 0;
  let pendingRejectItem = null;
  const refreshInterval = 5000;
  let refreshTimer = null, refreshFlight = null, refreshRequested = false;
  let refreshGeneration = 0, latestRevision = 0, composing = false, authExpired = false;

  const errors = {
    stale_revision: '公共库版本已变化。草稿已保留，请重新载入后核对再提交。',
    stale_submission: '投稿已被修改。草稿已保留，请重新载入后核对。',
    stale_conflict_group: '冲突数据已变化，请刷新后重新确认。',
    submission_not_pending: '投稿已被其他管理员处理，列表将自动更新。',
    ownership_conflict: '存在归属冲突，未写入任何数据。',
    reconciliation_confirmation_required: '保存需要确认当前选手关联。草稿已保留，请重新载入并核对关联后再保存。',
    retired_entity_id: '此选手ID已合并停用，请使用保留的公共选手ID。',
    entity_has_redirects: '此选手承接历史ID，不能删除。可将其合并到另一公共选手。',
    invalid_request: '请求无效，请检查必填名称、ID长度和数量。',
    invalid_library: '内容格式无效，请检查名称、ID长度和数量。',
    duplicate_entity_id: '投稿内实体ID重复，请明确整理为一个实体后保存。',
    invalid_json: 'JSON格式错误。',
    library_too_large: '内容或合并后的公共库超过256 KiB限制。',
    invalid_csrf: '安全令牌已失效，请重新打开管理台。',
    entity_already_exists: '实体已存在。',
    entity_not_found: '实体已被删除，草稿已保留。',
    submission_not_found: '投稿不存在。',
    internal_error: '服务器处理失败，未完成操作。',
  };

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  let msgTimer = null;
  function message(text, error = false) {
    const box = $('message');
    box.textContent = text;
    box.className = error ? 'error' : '';
    box.hidden = false;
    clearTimeout(msgTimer);
    if (!error) msgTimer = setTimeout(() => { box.hidden = true; }, 4500);
    if ($('merge-dialog').open) { $('merge-error').textContent = text; $('merge-error').hidden = false; }
    if ($('conflict-batch-dialog').open) { $('conflict-batch-error').textContent = text; $('conflict-batch-error').hidden = false; }
  }
  $('message').onclick = () => { $('message').hidden = true; };

  function anyDialogOpen() {
    return $('import-dialog').open || $('ops-dialog').open || $('merge-dialog').open ||
      $('conflict-batch-dialog').open || $('reject-item-dialog').open || $('delete-entity-dialog').open;
  }

  function conflictText(conflict) {
    const label = fields.find(field => field[0] === conflict.kind)?.[1] || conflict.kind;
    const owners = Array.isArray(conflict.entityNames) && conflict.entityNames.length
      ? conflict.entityNames.join(' / ')
      : conflict.entityIds.join(' / ');
    return label + '「' + conflict.value + '」：' + owners;
  }

  async function api(path, body, method = 'POST', signal) {
    const response = await fetch('/admin/api/library' + path, {
      method: body === undefined ? 'GET' : method,
      cache: 'no-store',
      signal,
      headers: { 'Content-Type': 'application/json', 'x-dnf-admin-csrf': csrf },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 401 || response.status === 403) {
      authExpired = true;
      throw new Error('登录或安全令牌已失效，请重新打开管理台。草稿已保留。');
    }
    let data;
    try { data = await response.json(); } catch { throw new Error('服务器返回了无效响应。'); }
    if (!response.ok || !data.ok) {
      const detail = data.conflicts?.slice(0, 8).map(conflictText).join('；');
      const error = new Error((errors[data.code] || (data.code?.startsWith('invalid_import_line_')
        ? '导入第 ' + data.code.split('_').pop() + ' 行格式无效，未导入。' : data.code || '请求失败')) + (detail ? ' ' + detail : ''));
      error.code = data.code;
      throw error;
    }
    latestRevision = Math.max(latestRevision, Number(data.revision) || 0);
    authExpired = false;
    return data;
  }

  async function run(task) {
    if (busy) return;
    ++refreshGeneration;
    busy = true; controls(); document.body.setAttribute('aria-busy', 'true');
    try {
      if (refreshFlight) await refreshFlight.catch(() => {});
      await task();
    } catch (error) {
      message(error.message || '网络连接失败，请重试。', true);
    } finally {
      busy = false; document.body.removeAttribute('aria-busy'); controls();
      scheduleRefresh(refreshRequested ? 0 : refreshInterval);
    }
  }

  function scheduleRefresh(delay = refreshInterval) {
    clearTimeout(refreshTimer); refreshTimer = null;
    if (document.hidden || authExpired) return;
    refreshTimer = setTimeout(autoRefresh, delay);
  }

  async function autoRefresh() {
    clearTimeout(refreshTimer); refreshTimer = null;
    if (document.hidden || authExpired) return;
    if (busy || composing || anyDialogOpen()) { refreshRequested = true; return; }
    if (refreshFlight) return;
    refreshRequested = false;
    try { await refresh(true); }
    catch (error) { if (authExpired) message(error.message, true); }
    finally { scheduleRefresh(); }
  }

  function switchMode(nextMode) {
    mode = nextMode === 'review' ? 'review' : 'public';
    const isPub = mode === 'public';
    $('view-public').hidden = !isPub;
    $('view-review').hidden = isPub;
    $('public-toolbar').hidden = !isPub;
    $('review-toolbar').hidden = isPub;
    $('tab-public').classList.toggle('active', isPub);
    $('tab-review').classList.toggle('active', !isPub);
    $('tab-public').setAttribute('aria-selected', String(isPub));
    $('tab-review').setAttribute('aria-selected', String(!isPub));
    $('kpi-public').classList.toggle('active-kpi', isPub);
    $('kpi-review').classList.toggle('active-kpi', !isPub);
    controls();
  }

  function switchOpsTab(tab) {
    opsTab = tab;
    for (const key of ['snap', 'dup', 'rej']) {
      $('ops-tab-' + key).classList.toggle('active', key === tab);
      $('ops-pane-' + key).hidden = key !== tab;
    }
  }

  function openOpsDialog(tab = 'snap') {
    switchOpsTab(tab);
    renderSnapshots(); renderPublicDupGameIds(); renderRejectionRules();
    if (!$('ops-dialog').open) $('ops-dialog').showModal();
  }

  function controls() {
    const locked = busy || !loaded;
    $('btn-refresh').disabled = busy;
    $('btn-refresh').textContent = busy ? '处理中...' : '🔄 刷新';
    $('btn-open-import').disabled = locked;
    $('btn-open-ops').disabled = locked;
    $('btn-public-new').disabled = locked;
    $('btn-public-merge').disabled = locked || state.entities.length < 2;
    $('btn-public-text-mode').disabled = locked || (!publicId && !publicCreating);
    $('btn-public-reload').disabled = locked || !publicId;
    const canSave = !locked && (publicCreating ? publicDraftNames.length > 0 : (!!publicId && publicDirty));
    $('btn-public-save').disabled = !canSave;
    $('btn-public-save').textContent = publicCreating ? '＋ 确认新增' : '💾 保存修改';
    $('public-dirty-pill').hidden = !publicDirty;
    $('public-stale-pill').hidden = !(publicDirty && publicRevision !== state.revision);
    $('public-edit-state').textContent = publicCreating
      ? '新建选手草稿'
      : publicId ? '选手详情与游戏ID管理' : '请选择左侧选手或新建';

    $('btn-merge-confirm').disabled = locked || mergeIds().length < 2 || mergeIds().length > 100 || !$('merge-target').value;

    const conflictGroups = Array.isArray(state.conflictResolutionGroups) ? state.conflictResolutionGroups : [];
    $('btn-resolve-by-name').disabled = locked || !conflictGroups.length;
    const conflictGroupsByToken = new Map(conflictGroups.map(group => [group.token, group]));
    for (const row of $('conflict-batch-list').querySelectorAll('.conflict-batch-row')) {
      const group = conflictGroupsByToken.get(row.dataset.token), check = row.querySelector('input[type="checkbox"]');
      const select = row.querySelector('select');
      if (select) select.disabled = locked || !group || group.kind !== 'public_merge';
      const hasPublicTarget = group?.kind === 'public_merge' && group.publicEntityIds.includes(select?.value);
      check.disabled = locked || !group || group.kind === 'ambiguous' || (group.kind === 'public_merge' && !hasPublicTarget);
    }
    const conflictChoices = resolutionChoices();
    const checkedConflictCount = $('conflict-batch-list').querySelectorAll('input[type="checkbox"]:checked').length;
    $('btn-conflict-batch-safe-all').disabled = locked || !conflictGroups.some(group => group.kind === 'unique_name_target' ||
      group.kind === 'new_name_target' ||
      (group.kind === 'public_merge' && conflictBatchSelections.get(group.token)?.targetEntityId));
    $('btn-conflict-batch-clear').disabled = busy || !checkedConflictCount;
    $('btn-conflict-batch-cancel').disabled = busy;
    $('btn-conflict-batch-confirm').disabled = locked || !conflictChoices.length || checkedConflictCount > CONFLICT_BATCH_GROUP_LIMIT ||
      conflictChoices.length !== checkedConflictCount;
    $('btn-conflict-batch-confirm').textContent = busy && $('conflict-batch-dialog').open ? '合并中...' : '确认合并';

    $('btn-detail-reload').disabled = busy || !active;
    const targets = selected.size || (active?.status === 'pending' ? 1 : 0);
    const approvalTargets = selected.size ? state.submissions.filter(item => selected.has(item.id)) : active ? [active] : [];
    $('btn-approve').disabled = busy || !targets || approvalTargets.some(item => !item.valid);
    $('btn-reject').disabled = busy || !targets;
    $('btn-approve-added').disabled = busy || !state.submissions.some(isAddition);
    $('btn-clear-selected').disabled = busy || !selected.size;
    if ($('btn-review-save')) $('btn-review-save').disabled = busy || !reviewDirty || active?.status !== 'pending';
    if (active?.status !== 'pending') $('detail-view').querySelectorAll('input,textarea,select,button').forEach(el => { el.disabled = true; });
    $('selected-count').textContent = selected.size;
    $('selected-info').textContent = active ? '当前 #' + active.id : '';
    if ($('review-edit-state')) {
      $('review-edit-state').textContent = (reviewDirty ? '未保存的审核修改' : '已载入审核内容') +
        (reviewRevision !== state.revision ? ' · 公共库版本已变化' : '');
    }
    $('btn-public-import').disabled = locked;
    $('btn-reject-item-confirm').disabled = busy;
    $('btn-delete-entity-confirm').disabled = busy;
    $('btn-save-removed-confirm').disabled = busy;
  }

  const normalize = value => String(value || '').normalize('NFC').trim().toLocaleLowerCase();
  const matches = (entity, q) => !q || [entity.entityId, ...entity.names, ...entity.gameIds].some(value => normalize(value).includes(q));
  function lines(value) { return String(value || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean); }
  function dedupeList(arr) {
    const out = [], seen = new Set();
    for (const raw of arr) {
      const v = String(raw || '').trim();
      if (!v) continue;
      const k = normalize(v);
      if (seen.has(k)) continue;
      seen.add(k); out.push(v);
    }
    return out;
  }

  function isAddition(item) {
    return item.valid
      && !item.conflicts.length
      && !(Array.isArray(item.deleteRequests) && item.deleteRequests.length > 0)
      && (item.addedEntityCount === undefined || item.addedEntityCount + item.updatedEntityCount > 0);
  }
  function changeSummary(item) {
    const base = item.addedEntityCount === undefined ? item.entities.length + ' 个实体' :
      '新增 ' + item.addedEntityCount + ' · 补充 ' + item.updatedEntityCount + ' · 无变化 ' + item.unchangedCount;
    const delCount = Array.isArray(item.deleteRequests) ? item.deleteRequests.length : 0;
    return delCount > 0 ? base + ' · 申请删除 ' + delCount + ' 个游戏ID' : base;
  }
  function additionsSummary(item) {
    return item.additions ? '名称 +' + item.additions.names + ' · 游戏ID +' + item.additions.gameIds : '';
  }

  function renderKpis() {
    const pending = Number(state.stats.pending) || 0;
    const subConflicts = Number(state.stats.conflicts) || 0;
    const pendingGids = Number(state.stats.pendingGameIds) || 0;
    const pubDupCount = Array.isArray(state.publicGameIdDuplicates) ? state.publicGameIdDuplicates.length : 0;
    const snapCount = Array.isArray(state.snapshots) ? state.snapshots.length : 0;
    const rejCount = Array.isArray(state.rejectionRules) ? state.rejectionRules.length : 0;
    const totalHealthIssues = subConflicts;

    $('stat-public').textContent = (state.stats.entities || 0) + ' / ' + (state.stats.gameIds || 0);
    $('tab-public-count').textContent = String(state.stats.entities || 0);

    $('stat-pending').textContent = String(pending);
    $('stat-pending').className = 'kpi-val ' + (pending > 0 ? 'c-warn' : 'c-text');
    $('kpi-review-badge').textContent = pending > 0 ? pending + ' 条待审' : '已清零';
    $('kpi-review-badge').className = 'pill ' + (pending > 0 ? 'pill-warn' : 'pill-ok');
    const delSubmissions = state.submissions.filter(s => s.deleteRequests?.length).length;
    $('stat-pending-sub').textContent = '待审游戏ID：' + pendingGids + (delSubmissions ? ' · 含 ' + delSubmissions + ' 条删除申请' : '');
    $('tab-review-count').textContent = String(pending);
    $('tab-review-count').className = 'tab-badge' + (pending > 0 ? ' alert' : '');

    $('stat-conflict').textContent = totalHealthIssues + ' 冲突';
    $('stat-conflict').className = 'kpi-val ' + (totalHealthIssues > 0 ? 'c-warn' : 'c-ok');
    $('kpi-health-badge').textContent = totalHealthIssues > 0 ? '需关注' : '健康';
    $('kpi-health-badge').className = 'pill ' + (totalHealthIssues > 0 ? 'pill-warn' : 'pill-ok');
    $('stat-health-sub').textContent = '投稿名称冲突 ' + subConflicts + ' 项 · 共用游戏ID ' + pubDupCount + ' 项（允许）';

    $('stat-ops').textContent = snapCount + ' / ' + rejCount;
    $('ops-cnt-snap').textContent = String(snapCount);
    $('ops-cnt-dup').textContent = String(pubDupCount);
    $('ops-cnt-rej').textContent = String(rejCount);
  }

  function renderPublicList() {
    const q = normalize($('public-search').value);
    const sortBy = $('public-sort').value;
    let list = state.entities.filter(entity => matches(entity, q));
    list = [...list].sort((a, b) => sortBy === 'name'
      ? (a.names[0] || '').localeCompare(b.names[0] || '', 'zh-CN')
      : (b.gameIds.length - a.gameIds.length) || (a.names[0] || '').localeCompare(b.names[0] || '', 'zh-CN'));
    $('public-meta').textContent = list.length + ' / ' + state.entities.length + ' 位 · v' + state.revision;

    const container = $('public-player-list');
    const scroll = container.scrollTop;
    container.replaceChildren();
    if (!list.length) {
      container.append(node('p', 'empty', state.entities.length ? '未找到匹配的选手或游戏ID' : '公共库暂无选手，可点击右上角「新建选手」添加'));
      return;
    }
    for (const entity of list) {
      const btn = node('button', 'player-card' + (!publicCreating && entity.entityId === publicId ? ' active' : ''));
      btn.type = 'button';
      const mainName = entity.names[0] || entity.entityId;
      const aliases = entity.names.slice(1);
      btn.append(node('div', 'avatar', mainName.slice(0, 1)));
      const info = node('div', 'pcard-info');
      info.append(node('div', 'pcard-name', mainName));
      info.append(node('div', 'pcard-aliases', aliases.length ? '别名：' + aliases.join(' / ') : '暂无其他别名'));
      btn.append(info, node('span', 'count-pill', entity.gameIds.length + ' ID'));
      btn.onclick = () => {
        if (!publicCreating && entity.entityId === publicId) return;
        if (publicDirty && !confirm('放弃当前选手尚未保存的修改？')) return;
        ++refreshGeneration;
        fillPublic(entity);
      };
      container.append(btn);
    }
    container.scrollTop = scroll;
  }

  function fillPublic(entity, creating = false) {
    publicCreating = creating;
    publicId = creating ? null : (entity?.entityId || null);
    publicRevision = state.revision;
    publicDirty = false;
    publicDraftNames = creating ? [] : [...(entity?.names || [])];
    publicDraftGameIds = creating ? [] : [...(entity?.gameIds || [])];
    renderPublicList();
    renderPublicEditor();
    controls();
  }

  function checkDuplicateGameIdOwner(gid) {
    const norm = normalize(gid);
    return state.entities.find(entity => entity.entityId !== publicId && entity.gameIds.some(other => normalize(other) === norm));
  }

  function renderPublicEditor() {
    const container = $('public-editor');
    const scroll = container.scrollTop;
    container.replaceChildren();
    $('btn-public-text-mode').textContent = publicTextMode ? '🏷️ 切换标签卡片模式' : '📝 切换批量文本模式';

    if (!publicId && !publicCreating) {
      container.append(node('p', 'empty', '请从左侧选择一位选手查看/编辑，或点击「＋ 新建选手」。'));
      return;
    }

    const displayName = publicDraftNames[0] || (publicCreating ? '新建选手' : publicId);
    const banner = node('div', 'entity-banner');
    const bLeft = node('div', 'entity-banner-left');
    bLeft.append(node('div', 'entity-avatar-lg', displayName.slice(0, 1)));
    const bText = node('div');
    bText.append(node('div', 'entity-name-lg', publicDraftNames.length ? publicDraftNames.join(' / ') : '（请添加选手名称）'));
    bText.append(node('div', 'entity-id-mono', (publicId ? 'ID: ' + publicId : '新选手（保存后自动生成ID）') +
      ' · ' + publicDraftNames.length + ' 个名称 · ' + publicDraftGameIds.length + ' 个游戏ID'));
    bLeft.append(bText);
    const bActs = node('div', 'entity-banner-actions');
    if (publicId) {
      const mergeBtn = node('button', 'sm', '🔗 合并到其他选手');
      mergeBtn.type = 'button';
      mergeBtn.onclick = () => run(() => openMerge([publicId]));
      const delBtn = node('button', 'danger sm', '🗑️ 删除选手');
      delBtn.type = 'button';
      delBtn.onclick = () => {
        $('delete-entity-desc').textContent = '确认删除公共选手「' + (publicDraftNames.join(' / ') || displayName) +
          '」（含 ' + publicDraftGameIds.length + ' 个游戏ID）？';
        $('delete-entity-purge').checked = true;
        $('delete-entity-cooldown').value = '30';
        $('delete-entity-cooldown-wrap').hidden = false;
        $('delete-entity-dialog').showModal();
      };
      bActs.append(mergeBtn, delBtn);
    }
    banner.append(bLeft, bActs);
    container.append(banner);

    if (publicTextMode) {
      const nameCard = node('div', 'section-card');
      nameCard.append(node('div', 'section-title', '🏷️ 并列名称 / 别名（每行 1 个）'));
      const nameArea = node('textarea'); nameArea.id = 'public-names'; nameArea.rows = 4;
      nameArea.placeholder = '每行输入一个名称或别名，第一行为主名';
      nameArea.value = publicDraftNames.join('\n');
      nameArea.oninput = () => { ++refreshGeneration; publicDraftNames = dedupeList(lines(nameArea.value)); publicDirty = true; controls(); };
      nameCard.append(nameArea);

      const gidCard = node('div', 'section-card');
      gidCard.append(node('div', 'section-title', '🎮 绑定游戏ID（每行 1 个，共 ' + publicDraftGameIds.length + ' 个）'));
      const gidArea = node('textarea'); gidArea.id = 'public-game-ids'; gidArea.rows = 10;
      gidArea.placeholder = '每行输入一个游戏ID，支持「大区+ID#职业」';
      gidArea.value = publicDraftGameIds.join('\n');
      gidArea.oninput = () => { ++refreshGeneration; publicDraftGameIds = dedupeList(lines(gidArea.value)); publicDirty = true; controls(); };
      gidCard.append(gidArea);
      container.append(nameCard, gidCard);
      container.scrollTop = scroll;
      return;
    }

    // 标签卡片模式 - 并列名称 / 别名
    const aliasCard = node('div', 'section-card');
    const aliasHead = node('div', 'section-head');
    aliasHead.append(node('div', 'section-title', '🏷️ 并列名称 / 别名 (' + publicDraftNames.length + ')'),
      node('span', 'section-hint', '首位为主名，其余为并列别名；修改后记得点右上角保存'));
    aliasCard.append(aliasHead);

    const aliasWrap = node('div', 'chip-wrap');
    if (!publicDraftNames.length) {
      aliasWrap.append(node('span', 'section-hint', '暂无名称，请在下方输入框添加'));
    } else {
      publicDraftNames.forEach((name, idx) => {
        const chip = node('span', 'alias-chip' + (idx === 0 ? ' main-chip' : ''));
        chip.append(document.createTextNode((idx === 0 ? '★ ' : '') + name));
        if (publicDraftNames.length > 1 || publicCreating) {
          const del = node('button', 'chip-del', '×'); del.type = 'button'; del.title = '移除此名称';
          del.onclick = () => {
            ++refreshGeneration;
            publicDraftNames.splice(idx, 1);
            publicDirty = true;
            renderPublicEditor(); controls();
          };
          chip.append(del);
        }
        aliasWrap.append(chip);
      });
    }
    aliasCard.append(aliasWrap);

    const aliasAddRow = node('div', 'quick-add-row');
    const aliasInput = node('input'); aliasInput.id = 'quick-alias-input'; aliasInput.placeholder = '输入新选手名或别名，按回车添加...';
    const doAddAlias = () => {
      const val = aliasInput.value.trim();
      if (!val) return;
      if (publicDraftNames.some(n => normalize(n) === normalize(val))) {
        message('该名称已在当前选手列表中。', true); return;
      }
      ++refreshGeneration;
      publicDraftNames.push(val);
      publicDirty = true;
      renderPublicEditor(); controls();
      const nextInp = $('quick-alias-input'); if (nextInp) nextInp.focus();
    };
    aliasInput.onkeydown = e => { if (e.key === 'Enter' && !composing) { e.preventDefault(); doAddAlias(); } };
    const aliasBtn = node('button', '', '＋ 添加别名'); aliasBtn.type = 'button'; aliasBtn.onclick = doAddAlias;
    aliasAddRow.append(aliasInput, aliasBtn);
    aliasCard.append(aliasAddRow);
    container.append(aliasCard);

    // 标签卡片模式 - 绑定游戏ID
    const gidCard = node('div', 'section-card');
    const gidHead = node('div', 'section-head');
    gidHead.append(node('div', 'section-title', '🎮 绑定游戏ID (' + publicDraftGameIds.length + ')'),
      node('span', 'section-hint', '自动高亮 #职业 标签 · 支持多选手共用同一游戏ID'));
    gidCard.append(gidHead);

    const gidAddRow = node('div', 'quick-add-row');
    const gidInput = node('input'); gidInput.id = 'quick-gid-input'; gidInput.placeholder = '输入新游戏ID（如：上海1王大枪#枪炮师），按回车添加...';
    const doAddGid = () => {
      const val = gidInput.value.trim();
      if (!val) return;
      if (publicDraftGameIds.some(g => normalize(g) === normalize(val))) {
        message('该游戏ID已在当前选手列表中。', true); return;
      }
      ++refreshGeneration;
      publicDraftGameIds.unshift(val);
      publicDirty = true;
      renderPublicEditor(); controls();
      const nextInp = $('quick-gid-input'); if (nextInp) nextInp.focus();
    };
    gidInput.onkeydown = e => { if (e.key === 'Enter' && !composing) { e.preventDefault(); doAddGid(); } };
    const gidBtn = node('button', 'primary', '＋ 添加游戏ID'); gidBtn.type = 'button'; gidBtn.onclick = doAddGid;
    gidAddRow.append(gidInput, gidBtn);
    gidCard.append(gidAddRow);

    if (!publicDraftGameIds.length) {
      gidCard.append(node('p', 'empty', '暂无游戏ID，可在上方输入添加或切到「批量文本模式」粘贴多条。'));
    } else {
      const grid = node('div', 'gameid-grid');
      publicDraftGameIds.forEach((gid, idx) => {
        const chip = node('div', 'gid-chip');
        const txt = node('span', 'gid-text'); txt.title = gid;
        const hashIdx = gid.indexOf('#');
        if (hashIdx > 0 && hashIdx < gid.length - 1) {
          txt.append(document.createTextNode('🎮 ' + gid.slice(0, hashIdx)));
          txt.append(node('span', 'gid-job', '#' + gid.slice(hashIdx + 1)));
        } else {
          txt.textContent = '🎮 ' + gid;
        }
        const del = node('button', 'chip-del', '×'); del.type = 'button'; del.title = '移除此游戏ID';
        del.onclick = () => {
          ++refreshGeneration;
          publicDraftGameIds.splice(idx, 1);
          publicDirty = true;
          renderPublicEditor(); controls();
        };
        chip.append(txt, del);
        grid.append(chip);
      });
      gidCard.append(grid);
    }
    container.append(gidCard);
    container.scrollTop = scroll;
  }

  let pendingSaveRemoved = null;

  async function commitWritePublic(payload, silenceOpts = null) {
    const body = { revision: publicRevision, entity: payload };
    if (publicId && silenceOpts) {
      body.silenceRemoved = !!silenceOpts.silenceRemoved;
      body.clientDeleteRemoved = !!silenceOpts.clientDeleteRemoved;
      body.cooldownDays = silenceOpts.cooldownDays;
    }
    const result = await api(publicId ? '/entities/' + encodeURIComponent(publicId) : '/entities',
      body, publicId ? 'PUT' : 'POST');
    publicCreating = false;
    publicId = result.entity.entityId;
    publicDirty = false;
    await refresh();
    const ruleTip = result.purgedRuleCount
      ? '（已写入 ' + result.purgedRuleCount + ' 条静默' + (silenceOpts?.clientDeleteRemoved ? '与客户端清理' : '') + '规则）'
      : '';
    message('公共库已保存（版本 v' + state.revision + '）' + ruleTip + '。');
  }

  async function writePublic() {
    const names = dedupeList(publicDraftNames);
    const gameIds = dedupeList(publicDraftGameIds);
    if (!names.length) throw new Error('请至少填写一个选手名称。');
    const payload = { ...(publicId ? { entityId: publicId } : {}), names, gameIds };
    if (publicId) {
      const original = state.entities.find(entity => entity.entityId === publicId);
      if (original) {
        const nextNameSet = new Set(names.map(normalize));
        const nextGidSet = new Set(gameIds.map(normalize));
        const removedNames = original.names.filter(n => !nextNameSet.has(normalize(n)));
        const removedGameIds = original.gameIds.filter(g => !nextGidSet.has(normalize(g)));
        if (removedNames.length || removedGameIds.length) {
          pendingSaveRemoved = { payload, removedNames, removedGameIds };
          const parts = [];
          if (removedNames.length) parts.push('移除别名（' + removedNames.length + '）：' + removedNames.join('、'));
          if (removedGameIds.length) parts.push('移除游戏ID（' + removedGameIds.length + '）：' + removedGameIds.slice(0, 8).join('、') + (removedGameIds.length > 8 ? ' 等' : ''));
          $('save-removed-desc').textContent = '选手「' + names[0] + '」本次将' + parts.join('；') + '。';
          $('save-removed-silence').checked = true;
          $('save-removed-client-delete').checked = true;
          $('save-removed-cooldown').value = '30';
          $('save-removed-opts').hidden = false;
          $('save-removed-dialog').showModal();
          return;
        }
      }
    }
    await commitWritePublic(payload);
  }

  function visiblePending() {
    const q = normalize($('pending-search').value), filter = $('conflict-filter').value;
    return state.submissions.filter(item => {
      if (q && !(normalize(item.deviceId).includes(q) || normalize(item.sourceBroadcasterName || '').includes(q) || item.entities.some(entity => matches(entity, q)))) return false;
      if (filter === 'conflict') return !item.valid || item.conflicts.length;
      if (filter === 'clean') return item.valid && !item.conflicts.length;
      if (filter === 'updates_only') return item.valid && !item.conflicts.length && item.addedEntityCount === 0 && item.updatedEntityCount > 0;
      if (filter === 'has_new_player') return item.valid && item.addedEntityCount > 0;
      return true;
    });
  }

  function renderPending() {
    const list = $('pending-list'), scroll = list.scrollTop, visible = visiblePending();
    list.replaceChildren();
    $('pending-meta').textContent = visible.length + ' / ' + state.submissions.length + ' 条';
    if (!visible.length) list.append(node('p', 'empty', '当前没有待审核的投稿记录。'));
    for (const item of visible) {
      const hasConflict = !item.valid || item.conflicts.length > 0;
      const hasDelete = Array.isArray(item.deleteRequests) && item.deleteRequests.length > 0;
      const row = node('div', 'pending-item' + (item.id === active?.id ? ' active' : '') + (hasDelete ? ' has-delete' : hasConflict ? ' conflict' : ''));
      const check = node('input'); check.type = 'checkbox'; check.checked = selected.has(item.id);
      check.setAttribute('aria-label', '选择投稿 ' + item.id);
      check.onchange = () => {
        ++refreshGeneration;
        if (check.checked) selected.set(item.id, { submissionRevision: item.submissionRevision, revision: state.revision });
        else selected.delete(item.id);
        renderPending(); controls();
      };
      const open = node('button', 'pending-open'); open.type = 'button'; open.dataset.submissionId = item.id;
      open.append(node('span', 'pending-title', '投稿 #' + item.id + ' · ' + (item.sourceBroadcasterName || '未关联主播')));
      const device = node('span', 'pending-device', item.deviceId + ' · ' + new Date(item.createdAt * 1000).toLocaleString());
      device.title = item.deviceId; open.append(device);
      open.append(node('span', 'pending-sub', changeSummary(item)));
      const tags = node('div', 'pending-tags');
      if (item.additions && (item.additions.names || item.additions.gameIds)) {
        tags.append(node('span', 'pill pill-ok', additionsSummary(item)));
      }
      if (hasDelete) tags.append(node('span', 'pill pill-danger', '⚠ 删 ' + item.deleteRequests.length + ' 个ID'));
      if (hasConflict) tags.append(node('span', 'pill pill-warn', !item.valid ? '格式无效' : item.conflicts.length + ' 项冲突'));
      const guard = selected.get(item.id);
      if (guard && (guard.submissionRevision !== item.submissionRevision || guard.revision !== state.revision)) {
        tags.append(node('span', 'pill pill-warn', '已选版本过期'));
      }
      if (tags.children.length) open.append(tags);
      open.onclick = () => run(() => openSubmission(item.id));
      row.append(check, open);
      list.append(row);
    }
    list.scrollTop = scroll;
    const count = visible.filter(item => selected.has(item.id)).length;
    $('check-all').checked = visible.length > 0 && count === visible.length;
    $('check-all').indeterminate = count > 0 && count < visible.length;
  }

  async function openSubmission(id) {
    if (reviewDirty && !confirm('放弃当前投稿尚未保存的审核修改？')) return;
    const result = await api('/submissions/' + id);
    active = result.submission; reviewRevision = result.revision; reviewDirty = false;
    renderDetail(); renderPending(); controls();
  }

  function renderDetail() {
    const container = $('detail-view'), scroll = container.scrollTop;
    container.replaceChildren();
    if (!active) {
      $('detail-heading').textContent = '投稿详情';
      $('detail-meta').textContent = '未选择投稿';
      container.append(node('p', 'empty', state.submissions.length ? '点击左侧一条待审投稿查看详情' : '暂无待审核投稿，可切回「公共库管理」直接编辑选手库'));
      return;
    }
    $('detail-heading').textContent = '投稿 #' + active.id + ' · ' + (active.sourceBroadcasterName || '未关联主播');
    $('detail-meta').textContent = ({ pending: '待审核', approved: '已通过', rejected: '已驳回' }[active.status] || active.status) +
      ' · ' + new Date(active.createdAt * 1000).toLocaleString();

    const summary = node('div', 'submission-summary');
    summary.append(node('p', '', '设备 ' + active.deviceId + ' · 原始 ' + (active.rawEntityCount ?? active.entities.length) +
      ' · 归并后 ' + active.entities.length + ' 个实体' +
      (active.matchedEntityCount === undefined ? '' : ' · 匹配公共实体 ' + active.matchedEntityCount)));
    summary.append(node('p', '', changeSummary(active)));
    if (active.additions) summary.append(node('p', '', additionsSummary(active)));
    container.append(summary);

    if (active.deleteRequests?.length) {
      const delBox = node('div', 'conflict-row delete-box');
      delBox.append(node('strong', '', '⚠️ 客户端申请从公共库删除以下游戏ID（共 ' + active.deleteRequests.length + ' 条）'));
      const tip = node('div', '', '点击【通过】将从云端公共库移除这些游戏ID（自动留存回滚快照）；点击【驳回】则保留云端原数据。');
      tip.style.fontSize = '11.5px'; tip.style.opacity = '0.88'; tip.style.margin = '4px 0 6px';
      delBox.append(tip);
      for (const req of active.deleteRequests) {
        delBox.append(node('div', '', '• 选手「' + req.playerName + '」 → 删除游戏ID：' + req.gameId));
      }
      container.append(delBox);
    }

    if (active.reconciliations?.length) {
      const details = node('details', 'reconciliation-list');
      details.append(node('summary', '', '身份归并记录 · ' + active.reconciliations.length));
      const reasons = { entity_redirect: '已确认的公共实体合并', name_match: '按名称/别名自动匹配已有公共选手' };
      const rows = node('div', 'reconciliation-rows');
      for (const item of active.reconciliations) {
        rows.append(node('p', '', item.submittedEntityId + ' → ' + item.entityId + ' · ' + (reasons[item.reason] || item.reason)));
      }
      details.append(rows); container.append(details);
    }

    if (active.automaticGroups?.length) {
      const details = node('details', 'automatic-group-list'); details.open = true;
      details.append(node('summary', '', '审核通过后自动归并 · ' + active.automaticGroups.length + ' 组'));
      const entities = new Map([...state.entities, ...active.entities].map(entity => [entity.entityId, entity]));
      for (const ids of active.automaticGroups) {
        details.append(node('p', '', ids.map(id => (entities.get(id)?.names.join(' / ') || id) + ' [' + id + ']').join(' + ')));
      }
      container.append(details);
    }

    const status = node('div', 'review-note'); status.id = 'review-edit-state'; container.append(status);

    if (!active.valid) {
      container.append(node('div', 'conflict-row', '投稿格式无效，可驳回；不可直接通过。'));
    } else if (active.conflicts.length) {
      for (const conflict of active.conflicts) {
        const row = node('div', 'conflict-row', '归属冲突 · ' + conflictText(conflict));
        for (const id of conflict.entityIds) {
          const owner = state.entities.find(entity => entity.entityId === id);
          if (owner) row.append(node('div', '', '公共库：' + owner.names.join(' / ') + ' [' + id + ']'));
        }
        container.append(row);
      }
      if (state.entities.length > 1) {
        for (const [index, ids] of conflictGroups(active.conflicts).entries()) {
          const owners = state.entities.filter(entity => ids.includes(entity.entityId));
          if (owners.length < 2) continue;
          const merge = node('button', 'conflict-merge', '🔗 确认是同一人后合并：' + owners.map(entity => entity.names.join(' / ')).join(' + '));
          merge.type = 'button';
          merge.id = 'btn-conflict-merge' + (index ? '-' + index : '');
          merge.onclick = () => run(() => openMerge(ids, reviewRevision));
          container.append(merge);
        }
      }
    }

    const changes = new Map((active.entityChanges || []).map(item => [item.entityId, item]));
    const unchanged = node('details', 'unchanged-entities');
    unchanged.append(node('summary', '', '无变化实体 · ' + (active.unchangedCount || 0)));
    active.entities.forEach((entity, index) => {
      const change = changes.get(entity.entityId);
      const fieldset = node('fieldset', 'review-entity'); fieldset.dataset.index = index;
      fieldset.append(node('legend', '', '选手 ' + (index + 1) + ' · ' + (entity.names[0] || entity.entityId)));
      if (change) {
        const delta = node('div', 'entity-delta');
        const head = node('div', 'delta-head');
        head.append(node('strong', '', { added: '🟢 新增选手', updated: '🔵 补充公共选手', unchanged: '⚪ 无变化' }[change.status] || change.status));
        const isPublicEntity = state.entities.some(item => item.entityId === entity.entityId);
        const targetName = entity.names[0] || entity.entityId;
        if (active.status === 'pending' && change.status === 'added' && !isPublicEntity) {
          const rejectPlayerBtn = node('button', 'danger sm', '驳回此新选手');
          rejectPlayerBtn.type = 'button';
          rejectPlayerBtn.onclick = () => openRejectItem({ kind: 'player', entityId: null, targetName, value: '' });
          head.append(rejectPlayerBtn);
        }
        delta.append(head);
        for (const [field, label] of fields) if (change.additions[field].length) {
          delta.append(node('p', '', label + ' +' + change.additions[field].length + '：'));
          const chips = node('div', 'delta-chips');
          const rejectKind = field === 'gameIds' ? 'game_id' : 'alias';
          for (const val of change.additions[field]) {
            const chip = node('span', 'delta-chip');
            chip.append(document.createTextNode(val));
            if (active.status === 'pending' && (field === 'gameIds' || isPublicEntity)) {
              const btn = node('button', 'danger', '驳回');
              btn.type = 'button'; btn.title = '驳回此新增并静默，可选通知客户端删除';
              btn.onclick = () => openRejectItem({ kind: rejectKind, entityId: isPublicEntity ? entity.entityId : null, targetName, value: val });
              chip.append(btn);
            }
            chips.append(chip);
          }
          delta.append(chips);
        }
        fieldset.append(delta);
      }

      const targetLabel = node('label'); targetLabel.append(node('span', '', '目标选手ID'));
      const idInput = node('input'); idInput.value = entity.entityId; idInput.dataset.field = 'entityId'; idInput.maxLength = 128;
      targetLabel.append(idInput); fieldset.append(targetLabel);

      const ownerLabel = node('label'); ownerLabel.append(node('span', '', '关联已有公共选手'));
      const ownerSel = node('select');
      const placeholder = node('option', '', '保留当前目标'); placeholder.value = ''; ownerSel.append(placeholder);
      for (const item of state.entities) {
        const option = node('option', '', item.names.join(' / ') + ' [' + item.entityId + ']'); option.value = item.entityId; ownerSel.append(option);
      }
      ownerSel.onchange = () => { if (ownerSel.value) { idInput.value = ownerSel.value; reviewDirty = true; controls(); } };
      ownerLabel.append(ownerSel); fieldset.append(ownerLabel);

      for (const [field, label] of fields) {
        const wrap = node('label'); wrap.append(node('span', '', label));
        const input = node('textarea'); input.rows = field === 'gameIds' ? 3 : 2;
        input.value = entity[field].join('\n'); input.dataset.field = field;
        wrap.append(input); fieldset.append(wrap);
      }
      const remove = node('button', 'danger sm', '移除此选手'); remove.type = 'button';
      remove.onclick = () => {
        if (!confirm('从待审内容中移除此选手？公共库不会被删除。')) return;
        fieldset.remove(); reviewDirty = true; controls();
      };
      fieldset.append(remove);

      const hasConflict = active.conflicts.some(conflict => conflict.entityIds.includes(entity.entityId));
      (change?.status === 'unchanged' && !hasConflict ? unchanged : container).append(fieldset);
    });
    if (unchanged.querySelector('.review-entity')) container.append(unchanged);

    if (active.valid && active.status === 'pending') {
      const actions = node('div', 'review-actions');
      const save = node('button', 'primary', '💾 保存审核修改'); save.type = 'button'; save.id = 'btn-review-save';
      save.onclick = () => run(async () => {
        const entities = readReview();
        const inferred = !!active.reconciliations?.length;
        if (!confirm(inferred ? '保存将确认当前显示的选手关联；原始投稿会保留，公共库仍需审核通过后更新。是否继续？' : '保存这份审核修改？公共库将在通过审核后增量更新。')) return;
        const result = await api('/submissions/' + active.id, {
          revision: reviewRevision, submissionRevision: active.submissionRevision, entities,
          ...(inferred ? { confirmReconciliations: true } : {}),
        }, 'PUT');
        active = result.submission; reviewDirty = false; reviewRevision = result.revision;
        if (selected.has(active.id)) selected.set(active.id, { submissionRevision: active.submissionRevision, revision: result.revision });
        renderDetail(); await refresh(); message('审核修改已保存，归属冲突已重新检查。');
      });
      actions.append(save); container.append(actions);
    }
    container.scrollTop = scroll; controls();
  }

  function readReview() {
    return [...$('detail-view').querySelectorAll('.review-entity')].sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index)).map(row => {
      const entity = { entityId: row.querySelector('[data-field="entityId"]').value.trim() };
      for (const [field] of fields) entity[field] = lines(row.querySelector('[data-field="' + field + '"]').value);
      return entity;
    });
  }

  function renderPublicDupGameIds() {
    const dups = Array.isArray(state.publicGameIdDuplicates) ? state.publicGameIdDuplicates : [];
    const list = $('ops-pane-dup'); list.replaceChildren();
    if (!dups.length) {
      list.append(node('div', 'ops-row', '✅ 体检通过：当前公共库 ' + state.entities.length + ' 位选手中没有跨选手重复的游戏ID。'));
      return;
    }
    for (const dup of dups) {
      const row = node('div', 'ops-row');
      const meta = node('div', 'ops-meta');
      const owners = dup.entityIds.map(id => {
        const entity = state.entities.find(item => item.entityId === id);
        return entity ? entity.names.join(' / ') : id;
      });
      const title = node('div');
      title.append(node('span', 'pill pill-danger', dup.entityIds.length + ' 人共用'), document.createTextNode(' ' + dup.value));
      meta.append(title, node('div', 'ops-sub', '归属选手：' + owners.join(' ｜ ')));
      const acts = node('div', 'ops-actions');
      const jumpBtn = node('button', 'ghost sm', '定位编辑'); jumpBtn.type = 'button';
      jumpBtn.onclick = () => {
        const first = state.entities.find(item => item.entityId === dup.entityIds[0]);
        $('ops-dialog').close();
        switchMode('public');
        if (first && (!publicDirty || confirm('放弃当前未保存修改并跳转？'))) fillPublic(first);
      };
      const mergeBtn = node('button', 'sm', '合并选手'); mergeBtn.type = 'button';
      mergeBtn.onclick = () => { $('ops-dialog').close(); run(() => openMerge(dup.entityIds, state.revision)); };
      acts.append(jumpBtn, mergeBtn);
      row.append(meta, acts);
      list.append(row);
    }
  }

  function renderSnapshots() {
    const snaps = Array.isArray(state.snapshots) ? state.snapshots : [];
    const list = $('ops-pane-snap'); list.replaceChildren();
    if (!snaps.length) { list.append(node('p', 'empty', '暂无变更记录或历史快照（每次修改、审核或管理员直写发布前自动留档）。')); return; }
    for (const snap of snaps) {
      const row = node('div', 'ops-row');
      const meta = node('div', 'ops-meta');
      const title = node('div');
      title.style.display = 'flex';
      title.style.alignItems = 'center';
      title.style.gap = '6px';
      title.style.flexWrap = 'wrap';
      title.append(node('span', 'pill pill-blue', 'v' + snap.revision + ' → v' + (snap.revision + 1)));
      const a = snap.actor;
      if (a?.kind === 'client_admin' || snap.source?.startsWith('client_admin:')) {
        const who = a?.broadcasterName || a?.groupName || a?.licenseLabel || a?.deviceId || snap.source.slice('client_admin:'.length);
        title.append(node('span', 'actor-kind', '⚡ 管理员直写'));
        title.append(node('span', 'actor-who', '👤 ' + who));
        if (a?.licenseLabel && a.licenseLabel !== who) {
          title.append(node('span', 'actor-label', a.licenseLabel));
        }
        if (a?.licenseId) title.append(node('span', 'pill pill-ok', '#' + a.licenseId));
        if (a?.maskedKey) {
          const keyBadge = node('span', 'pill pill-warn', a.maskedKey);
          keyBadge.style.fontFamily = 'ui-monospace, Consolas, monospace';
          title.append(keyBadge);
        } else if (a?.deviceId && who !== a.deviceId) {
          title.append(node('span', 'panel-sub', '设备 ' + a.deviceId));
        }
      } else if (a?.kind === 'rollback' || snap.source?.startsWith('rollback:')) {
        title.append(document.createTextNode('↺ 版本回滚 (' + snap.source + ')'));
      } else if (snap.source === 'admin' || a?.kind === 'admin') {
        title.append(document.createTextNode('🛠️ 后台直接修改'));
      } else {
        title.append(document.createTextNode(snap.source || 'admin'));
      }
      meta.append(title, node('div', 'ops-sub',
        new Date(snap.createdAt * 1000).toLocaleString() +
        ' · 回滚基线：v' + snap.revision + '（' + snap.entityCount + ' 位选手 / ' + snap.gameIdCount + ' 游戏ID）' +
        (snap.diff?.summary ? ' · ' + snap.diff.summary : '')));

      if (snap.diff && snap.diff.counts) {
        const d = snap.diff;
        const lines = [];
        for (const p of (d.addedPlayers || [])) {
          const gids = p.gameIds?.length ? '（' + p.gameIds.join('、') + '）' : '';
          lines.push({ cls: 'ops-diff-add', text: '+ 新增选手「' + p.playerName + '」' + gids });
        }
        for (const r of (d.removedPlayers || [])) {
          const gids = r.gameIds?.length ? '（原含 ' + r.gameIds.length + ' 个ID：' + r.gameIds.slice(0, 6).join('、') + (r.gameIds.length > 6 ? ' 等' : '') + '）' : '';
          lines.push({ cls: 'ops-diff-del', text: '− 删除选手「' + r.playerName + '」' + gids });
        }
        for (const u of (d.updatedPlayers || [])) {
          if (u.addedNames?.length) lines.push({ cls: 'ops-diff-add', text: '+ 选手「' + u.playerName + '」新增别名：' + u.addedNames.join('、') });
          if (u.removedNames?.length) lines.push({ cls: 'ops-diff-del', text: '− 选手「' + u.playerName + '」删除别名：' + u.removedNames.join('、') });
          if (u.addedGameIds?.length) lines.push({ cls: 'ops-diff-add', text: '+ 选手「' + u.playerName + '」新增游戏ID：' + u.addedGameIds.join('、') });
          if (u.removedGameIds?.length) lines.push({ cls: 'ops-diff-del', text: '− 选手「' + u.playerName + '」删除游戏ID：' + u.removedGameIds.join('、') });
        }
        if (lines.length) {
          const diffBox = node('div', 'ops-diff-box');
          for (const item of lines.slice(0, 20)) diffBox.append(node('div', item.cls, item.text));
          if (lines.length > 20) diffBox.append(node('div', 'ops-sub', '… 还有 ' + (lines.length - 20) + ' 条明细'));
          meta.append(diffBox);
        }
      }

      const btn = node('button', 'sm', '↺ 回滚到 v' + snap.revision); btn.type = 'button';
      btn.onclick = () => run(async () => {
        if (!confirm('确认回滚公共库到快照 v' + snap.revision + '（' + snap.entityCount + ' 位选手 / ' + snap.gameIdCount + ' 游戏ID）？当前版本也会自动存为快照，可随时再切回。')) return;
        const result = await api('/snapshots/' + snap.id + '/rollback', {}, 'POST');
        $('ops-dialog').close();
        await refresh();
        message('已回滚到快照 v' + result.restoredFromRevision + '，当前新版本号 v' + result.revision + '。');
      });
      row.append(meta, btn);
      list.append(row);
    }
  }

  function renderRejectionRules() {
    const rules = Array.isArray(state.rejectionRules) ? state.rejectionRules : [];
    const list = $('ops-pane-rej'); list.replaceChildren();
    if (!rules.length) { list.append(node('p', 'empty', '当前没有生效中的静默或客户端删除规则。')); return; }
    const nowSec = Math.floor(Date.now() / 1000);
    const kindNames = { game_id: '游戏ID', alias: '别名', player: '新选手' };
    for (const rule of rules) {
      const row = node('div', 'ops-row');
      const meta = node('div', 'ops-meta');
      const expiry = rule.expiresAt ? '剩余 ' + Math.max(1, Math.ceil((rule.expiresAt - nowSec) / 86400)) + ' 天' : '永久';
      const detail = rule.kind === 'player'
        ? (kindNames[rule.kind] + '「' + rule.targetName + '」')
        : (rule.targetName + ' · ' + (kindNames[rule.kind] || rule.kind) + '：' + rule.value);
      const title = node('div');
      title.append(node('span', 'pill ' + (rule.clientDelete ? 'pill-danger' : 'pill-warn'), rule.clientDelete ? '客户端同步删除' : '仅静默'),
        document.createTextNode(' ' + detail));
      meta.append(title, node('div', 'ops-sub', '有效期：' + expiry));
      const revoke = node('button', 'ghost sm', '撤销'); revoke.type = 'button';
      revoke.onclick = () => run(async () => {
        if (!confirm('撤销这条静默规则？撤销后若主播再次提交将重新进入待审列表。')) return;
        await api('/rejections/' + rule.id, undefined, 'DELETE');
        await refresh();
        renderRejectionRules();
        message('已撤销静默规则。');
      });
      row.append(meta, revoke);
      list.append(row);
    }
  }

  function refresh(silent = false) {
    if (refreshFlight) return refreshFlight;
    const generation = refreshGeneration, controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const obsolete = () => silent && (generation !== refreshGeneration || busy || composing || document.hidden || anyDialogOpen());
    refreshFlight = (async () => {
      const next = await api('/state', undefined, 'GET', controller.signal);
      if (obsolete() || next.revision < latestRevision) return;
      if (loaded && JSON.stringify(next) === JSON.stringify(state)) return;
      let nextActive = active;
      if (active && !reviewDirty) {
        nextActive = next.submissions.find(item => item.id === active.id);
        if (!nextActive) {
          try { nextActive = (await api('/submissions/' + active.id, undefined, 'GET', controller.signal)).submission; }
          catch (error) { if (error.code !== 'submission_not_found') throw error; nextActive = null; }
        }
      }
      if (obsolete() || next.revision < latestRevision) return;
      state = next; loaded = true;
      for (const id of selected.keys()) if (!state.submissions.some(item => item.id === id)) selected.delete(id);

      if (!modeInitialized) {
        modeInitialized = true;
        switchMode((state.stats.pending || 0) > 0 ? 'review' : 'public');
      }

      if (!publicDirty && !publicCreating) {
        let entity = state.entities.find(item => item.entityId === publicId);
        if (publicId && !entity && !silent) message('正在查看的选手已被删除。', true);
        if (!entity && state.entities.length) {
          const sorted = [...state.entities].sort((a, b) => b.gameIds.length - a.gameIds.length);
          entity = sorted[0];
        }
        fillPublic(entity || null, false);
      } else {
        renderPublicList();
      }

      if (active && !reviewDirty) {
        const changed = JSON.stringify(active) !== JSON.stringify(nextActive) || reviewRevision !== state.revision;
        active = nextActive; reviewRevision = state.revision;
        if (changed) renderDetail();
      } else if (!active && state.submissions.length && mode === 'review') {
        renderDetail();
      }

      $('status-text').textContent = '版本 v' + state.revision + ' · 已同步 ' + new Date().toLocaleTimeString();
      renderKpis();
      renderPending();
      if ($('ops-dialog').open) { renderPublicDupGameIds(); renderSnapshots(); renderRejectionRules(); }
      if ($('conflict-batch-dialog').open) renderConflictBatch();
      controls();
    })().finally(() => { clearTimeout(timeout); refreshFlight = null; });
    return refreshFlight;
  }

  /* 冲突批量合并逻辑 */
  function currentConflictGroups() { return Array.isArray(state.conflictResolutionGroups) ? state.conflictResolutionGroups : []; }
  function publicEntityLabel(entityId) {
    const entity = state.entities.find(item => item.entityId === entityId);
    return entity ? entity.names.join(' / ') + ' [' + entity.entityId + ']' : entityId;
  }
  function appendConflictBatchLine(container, label, value) {
    const line = node('p', 'conflict-batch-line');
    line.append(node('strong', '', label + '：'), document.createTextNode(value || '无'));
    container.append(line);
  }
  function rememberConflictBatchRow(row) {
    const check = row.querySelector('input[type="checkbox"]'), select = row.querySelector('select');
    conflictBatchSelections.set(row.dataset.token, {
      checked: check.checked,
      targetEntityId: select ? select.value : row.dataset.targetEntityId || '',
    });
  }
  function setConflictBatchError(text = '') {
    $('conflict-batch-error').textContent = text;
    $('conflict-batch-error').hidden = !text;
  }
  function resolutionChoices() {
    const authorized = new Map(currentConflictGroups().map(group => [group.token, group]));
    const choices = [];
    for (const row of $('conflict-batch-list').querySelectorAll('.conflict-batch-row')) {
      const check = row.querySelector('input[type="checkbox"]');
      if (!check.checked) continue;
      const group = authorized.get(row.dataset.token);
      if (!group || group.kind === 'ambiguous') continue;
      const isAutoTarget = group.kind === 'unique_name_target' || group.kind === 'new_name_target';
      const targetEntityId = isAutoTarget ? row.dataset.targetEntityId : row.querySelector('select')?.value;
      const authorizedTarget = isAutoTarget ? targetEntityId === group.suggestedTargetEntityId : group.publicEntityIds.includes(targetEntityId);
      if (authorizedTarget && choices.length < CONFLICT_BATCH_GROUP_LIMIT) choices.push({ token: group.token, targetEntityId });
    }
    return choices;
  }
  function conflictBatchPreview(choices = resolutionChoices()) {
    const groups = new Map(currentConflictGroups().map(group => [group.token, group]));
    const submissionIds = new Set(), redirectedIds = new Set(), mergedPublicIds = new Set();
    const existingRedirects = new Set((state.entityRedirects || []).map(redirect => redirect.fromEntityId + '\0' + redirect.toEntityId));
    let sourceCount = 0;
    for (const choice of choices) {
      const group = groups.get(choice.token);
      if (!group) continue;
      sourceCount += group.sources.length;
      for (const source of group.sources) submissionIds.add(source.submissionId);
      for (const entityId of group.publicEntityIds) if (entityId !== choice.targetEntityId) mergedPublicIds.add(entityId);
      for (const entityId of [...group.publicEntityIds, ...group.sources.map(source => source.entityId)]) {
        if (entityId !== choice.targetEntityId && !existingRedirects.has(entityId + '\0' + choice.targetEntityId)) redirectedIds.add(entityId);
      }
    }
    return { selectedGroupCount: choices.length, submissionCount: submissionIds.size, sourceCount, mergedPublicEntityCount: mergedPublicIds.size, redirectCount: redirectedIds.size };
  }
  function renderConflictBatchSummary() {
    const groups = currentConflictGroups(), provided = state.conflictResolutionStats || {};
    const uniqueCount = Number(provided.uniqueNameTargets) || groups.filter(g => g.kind === 'unique_name_target').length;
    const newTargetCount = Number(provided.newNameTargets) || groups.filter(g => g.kind === 'new_name_target').length;
    const safeTotalCount = uniqueCount + newTargetCount;
    const publicMergeCount = Number(provided.publicMerges) || groups.filter(g => g.kind === 'public_merge').length;
    const ambiguousCount = Number(provided.ambiguous) || groups.filter(g => g.kind === 'ambiguous').length;
    const preview = conflictBatchPreview();
    const deferredSafeCount = Math.max(0, safeTotalCount - CONFLICT_BATCH_GROUP_LIMIT);
    $('conflict-batch-summary').textContent = '按名称可合并 ' + safeTotalCount + ' 组（已有公共目标 ' + uniqueCount + '，新建选手 ' + newTargetCount + '） · 已选择 ' +
      preview.selectedGroupCount + ' / ' + CONFLICT_BATCH_GROUP_LIMIT + ' 组 · 延后 ' + deferredSafeCount + ' 组 · 已跳过 ' + (publicMergeCount + ambiguousCount) +
      ' 组（公共实体合并 ' + publicMergeCount + '，需人工整理 ' + ambiguousCount + '）。关联投稿 ' + preview.submissionCount + ' 条 / 实体 ' + preview.sourceCount + ' 个。';
  }
  function renderConflictBatch() {
    const list = $('conflict-batch-list'), scroll = list.scrollTop;
    list.replaceChildren();
    const kindLabels = { unique_name_target: '唯一名称目标', new_name_target: '合并为新选手', public_merge: '公共实体合并', ambiguous: '无法自动处理' };
    for (const group of currentConflictGroups()) {
      const row = node('div', 'conflict-batch-row');
      row.setAttribute('role', 'listitem'); row.dataset.token = group.token; row.dataset.kind = group.kind;
      const isAutoTarget = group.kind === 'unique_name_target' || group.kind === 'new_name_target';
      const defaultTarget = isAutoTarget ? group.suggestedTargetEntityId || '' : '';
      const saved = conflictBatchSelections.get(group.token) || { checked: false, targetEntityId: defaultTarget };
      const targetEntityId = isAutoTarget ? defaultTarget : group.publicEntityIds.includes(saved.targetEntityId) ? saved.targetEntityId : '';
      row.dataset.targetEntityId = targetEntityId;

      const checkLabel = node('label', 'conflict-batch-check');
      const check = node('input'); check.type = 'checkbox';
      check.checked = group.kind !== 'ambiguous' && !!saved.checked && (group.kind !== 'public_merge' || !!targetEntityId);
      check.onchange = () => {
        if (check.checked && $('conflict-batch-list').querySelectorAll('input[type="checkbox"]:checked').length > CONFLICT_BATCH_GROUP_LIMIT) {
          check.checked = false; setConflictBatchError(conflictBatchLimitMessage);
        } else setConflictBatchError();
        rememberConflictBatchRow(row); renderConflictBatchSummary(); controls();
      };
      checkLabel.append(check);

      const copy = node('div', 'conflict-batch-copy');
      copy.append(node('span', 'conflict-batch-kind', kindLabels[group.kind] || group.kind));
      appendConflictBatchLine(copy, '冲突名称', group.conflictNames.join(' / '));
      appendConflictBatchLine(copy, '来源ID', group.sources.map(s => s.entityId + '（投稿 #' + s.submissionId + '）').join(' / '));
      const members = [...group.publicEntityIds.map(entityId => state.entities.find(e => e.entityId === entityId)).filter(Boolean), ...group.sources];
      for (const [field, label] of fields) {
        const values = new Set();
        for (const member of members) for (const value of member[field]) values.add(normalize(value));
        appendConflictBatchLine(copy, '合并后' + label, values.size + ' 项');
      }

      let target;
      if (group.kind === 'unique_name_target') {
        target = node('div', 'conflict-batch-target'); target.append(node('span', '', '保留公共选手'), node('div', 'conflict-batch-fixed', publicEntityLabel(targetEntityId)));
      } else if (group.kind === 'new_name_target') {
        target = node('div', 'conflict-batch-target'); target.append(node('span', '', '新建公共选手'), node('div', 'conflict-batch-fixed', (group.conflictNames.join(' / ') || '新选手') + ' [' + targetEntityId + ']'));
      } else if (group.kind === 'public_merge') {
        target = node('label', 'conflict-batch-target'); target.append(node('span', '', '保留公共选手'));
        const select = node('select');
        const ph = node('option', '', '请选择保留选手'); ph.value = ''; select.append(ph);
        for (const entityId of group.publicEntityIds) {
          const opt = node('option', '', publicEntityLabel(entityId)); opt.value = entityId; select.append(opt);
        }
        select.value = targetEntityId;
        select.onchange = () => {
          row.dataset.targetEntityId = select.value;
          if (!select.value) check.checked = false;
          setConflictBatchError(); rememberConflictBatchRow(row); renderConflictBatchSummary(); controls();
        };
        target.append(select);
      } else {
        target = node('div', 'conflict-batch-target'); target.append(node('span', '', '处理说明'));
        const publicLabels = group.publicEntityIds.map(publicEntityLabel);
        target.append(node('div', 'conflict-batch-reason', publicLabels.length ? '目标不唯一：' + publicLabels.join(' / ') + '，需人工整理。' : '没有唯一公共目标，需人工整理。'));
      }
      row.append(checkLabel, copy, target); list.append(row);
      rememberConflictBatchRow(row);
    }
    if (!list.children.length) list.append(node('p', 'empty', '当前没有可预览的冲突组。'));
    list.scrollTop = scroll; renderConflictBatchSummary(); controls();
  }
  function openConflictBatch() {
    if (publicDirty || reviewDirty) throw new Error('有未保存的修改，请先保存或重新载入后再批量处理冲突。');
    const groups = currentConflictGroups();
    if (!groups.length) throw new Error('当前没有可处理的冲突组。');
    conflictBatchRevision = state.revision; conflictBatchSelections.clear();
    let selectedSafeCount = 0;
    for (const group of groups) {
      const isAutoTarget = group.kind === 'unique_name_target' || group.kind === 'new_name_target';
      const checked = isAutoTarget && selectedSafeCount < CONFLICT_BATCH_GROUP_LIMIT;
      if (checked) ++selectedSafeCount;
      conflictBatchSelections.set(group.token, { checked, targetEntityId: isAutoTarget ? group.suggestedTargetEntityId || '' : '' });
    }
    setConflictBatchError(); renderConflictBatch(); $('conflict-batch-dialog').showModal(); controls();
  }

  /* 合并公共选手逻辑 */
  function mergeIds() { return [...$('merge-options').querySelectorAll('input:checked')].map(input => input.value); }
  function conflictGroups(conflicts) {
    const neighbors = new Map();
    for (const conflict of conflicts) for (const id of conflict.entityIds) {
      const edges = neighbors.get(id) || new Set();
      edges.add(conflict.entityIds[0]); neighbors.set(id, edges);
      const first = neighbors.get(conflict.entityIds[0]) || new Set(); first.add(id); neighbors.set(conflict.entityIds[0], first);
    }
    const seen = new Set(), groups = [];
    for (const id of neighbors.keys()) {
      if (seen.has(id)) continue;
      const group = [], pending = [id]; seen.add(id);
      while (pending.length) {
        const current = pending.pop(); group.push(current);
        for (const next of neighbors.get(current)) if (!seen.has(next)) { seen.add(next); pending.push(next); }
      }
      groups.push(group);
    }
    return groups;
  }
  function renderMergePreview() {
    const ids = new Set(mergeIds()), target = $('merge-target').value;
    const entities = state.entities.filter(entity => ids.has(entity.entityId));
    $('merge-target').replaceChildren();
    for (const entity of entities) {
      const option = node('option', '', entity.names.join(' / ') + ' [' + entity.entityId + ']'); option.value = entity.entityId; $('merge-target').append(option);
    }
    if (ids.has(target)) $('merge-target').value = target;
    const targetEntityId = $('merge-target').value;
    const ordered = [...entities.filter(e => e.entityId === targetEntityId), ...entities.filter(e => e.entityId !== targetEntityId)];
    const preview = $('merge-preview'); preview.replaceChildren();
    preview.append(node('p', '', '已选 ' + entities.length + ' 位选手 · 保留ID：' + (targetEntityId || '未选择')));
    for (const [field, label] of fields) {
      const union = new Map();
      for (const entity of ordered) for (const value of entity[field]) if (!union.has(normalize(value))) union.set(normalize(value), value);
      preview.append(node('p', '', label + ' (' + union.size + ')：' + [...union.values()].join(' / ')));
    }
    controls();
  }
  function filterMergeOptions() {
    const q = normalize($('merge-search').value);
    for (const label of $('merge-options').querySelectorAll('label')) {
      const checked = label.querySelector('input').checked;
      label.hidden = !checked && q && !label.dataset.search.includes(q);
    }
  }
  function openMerge(ids, revision = state.revision) {
    if (publicDirty || reviewDirty) throw new Error('有未保存的修改，请先保存或重新载入后再合并公共选手。');
    mergeRevision = revision; const selectedIds = new Set(ids);
    $('merge-search').value = '';
    $('merge-error').hidden = true; $('merge-error').textContent = '';
    $('merge-options').replaceChildren(); $('merge-target').replaceChildren();
    for (const entity of state.entities) {
      const label = node('label');
      label.dataset.search = normalize([entity.entityId, ...entity.names, ...entity.gameIds].join(' '));
      const input = node('input'); input.type = 'checkbox'; input.value = entity.entityId;
      input.checked = selectedIds.has(entity.entityId);
      input.onchange = renderMergePreview;
      label.append(input, node('span', '', entity.names.join(' / ') + ' (' + entity.gameIds.length + ' ID)'));
      $('merge-options').append(label);
    }
    renderMergePreview(); $('merge-dialog').showModal();
  }

  async function review(action, allClean = false) {
    const refs = allClean ? state.submissions.filter(isAddition).map(item => ({ id: item.id, submissionRevision: item.submissionRevision }))
      : selected.size ? [...selected].map(([id, guard]) => ({ id, submissionRevision: guard.submissionRevision })) : active ? [{ id: active.id, submissionRevision: active.submissionRevision }] : [];
    if (!refs.length) return;
    if (refs.length > 100) throw new Error('单次最多审核100条，请缩小选择范围。');
    if (reviewDirty && refs.some(ref => ref.id === active?.id) && action === 'approve') throw new Error('当前投稿有未保存的审核修改，请先保存。');
    if (!confirm((action === 'approve' ? '审核通过' : '驳回') + '这 ' + refs.length + ' 条投稿？' +
      (action === 'approve' ? '名称归属冲突将按整位选手跳过并保留待审。' : '此操作不可撤销。'))) return;
    const revision = allClean ? state.revision : selected.size ? Math.min(...[...selected.values()].map(guard => guard.revision)) : reviewRevision;
    const result = await api('/review', { revision, action, submissions: refs, ...(action === 'approve' ? { skipConflicts: true } : {}) });
    for (const ref of refs) selected.delete(ref.id);
    if (refs.some(ref => ref.id === active?.id)) reviewDirty = false;
    await refresh();
    message(action === 'approve'
      ? '审核完成：接受 ' + result.acceptedEntityCount + ' 位选手，跳过 ' + result.skippedEntityCount + ' 位选手，剩余待审 ' + result.pendingSubmissionCount + ' 条。'
      : '已驳回 ' + refs.length + ' 条投稿。');
  }

  function openRejectItem(item) {
    pendingRejectItem = item;
    $('reject-item-desc').textContent = item.kind === 'player'
      ? '驳回新增选手「' + item.targetName + '」'
      : item.kind === 'alias'
        ? '驳回选手「' + item.targetName + '」的新增别名：' + item.value
        : '驳回选手「' + item.targetName + '」的新增游戏ID：' + item.value;
    $('reject-item-cooldown').value = '30';
    $('reject-item-client-delete').checked = false;
    $('reject-item-dialog').showModal();
  }

  /* 事件绑定 */
  $('tab-public').onclick = () => switchMode('public');
  $('tab-review').onclick = () => switchMode('review');
  $('kpi-public').onclick = () => switchMode('public');
  $('kpi-review').onclick = () => switchMode('review');
  $('kpi-health').onclick = () => {
    const dupLen = Array.isArray(state.publicGameIdDuplicates) ? state.publicGameIdDuplicates.length : 0;
    if (dupLen > 0 || (state.stats.conflicts || 0) === 0) openOpsDialog('dup');
    else switchMode('review');
  };
  $('kpi-ops').onclick = () => openOpsDialog('snap');
  $('btn-open-ops').onclick = () => openOpsDialog('snap');
  $('ops-tab-snap').onclick = () => switchOpsTab('snap');
  $('ops-tab-dup').onclick = () => switchOpsTab('dup');
  $('ops-tab-rej').onclick = () => switchOpsTab('rej');
  $('btn-ops-close').onclick = $('btn-ops-done').onclick = () => $('ops-dialog').close();

  $('btn-open-import').onclick = () => { $('import-result').textContent = ''; $('import-dialog').showModal(); };
  $('btn-import-close').onclick = $('btn-import-cancel').onclick = () => $('import-dialog').close();
  $('btn-public-import').onclick = () => run(async () => {
    const text = $('public-import-text').value;
    if (!text.trim()) throw new Error('请先粘贴要导入的内容。');
    if (new TextEncoder().encode(text).length > 262144) throw new Error(errors.library_too_large);
    const revision = state.revision;
    const result = await api('/import/preview', { revision, text });
    $('import-result').textContent = result.entities.length + ' 个实体；' + result.conflicts.length + ' 项归属冲突。' + result.conflicts.map(conflictText).join('；');
    if (result.conflicts.length) throw new Error('导入存在归属冲突，请修改导入内容后重试。公共库未改变。');
    if (!confirm('确认增量导入 ' + result.entities.length + ' 个实体？')) return;
    await api('/import', { revision, text });
    $('import-dialog').close();
    await refresh();
    message('导入完成，共处理 ' + result.entities.length + ' 个实体。');
  });

  $('btn-refresh').onclick = () => run(refresh);
  $('public-search').oninput = $('public-sort').onchange = renderPublicList;
  $('pending-search').oninput = $('conflict-filter').onchange = () => { renderPending(); controls(); };
  $('check-all').onchange = () => {
    ++refreshGeneration;
    for (const item of visiblePending()) {
      if ($('check-all').checked) selected.set(item.id, { submissionRevision: item.submissionRevision, revision: state.revision });
      else selected.delete(item.id);
    }
    renderPending(); controls();
  };
  $('btn-clear-selected').onclick = () => { ++refreshGeneration; selected.clear(); renderPending(); controls(); };

  $('btn-public-new').onclick = () => {
    if (publicDirty && !confirm('放弃尚未保存的修改？')) return;
    ++refreshGeneration;
    switchMode('public');
    fillPublic(null, true);
    const inp = $('quick-alias-input') || $('public-names');
    if (inp) inp.focus();
  };
  $('btn-public-text-mode').onclick = () => { publicTextMode = !publicTextMode; renderPublicEditor(); };
  $('btn-public-reload').onclick = () => run(async () => {
    if (publicDirty && !confirm('放弃草稿并载入公共库最新内容？')) return;
    const result = await api('/entities/' + encodeURIComponent(publicId));
    publicDirty = false; await refresh(); fillPublic(result.entity, false); publicRevision = result.revision;
  });
  $('btn-public-save').onclick = () => run(writePublic);
  $('btn-public-merge').onclick = () => run(() => openMerge(publicId ? [publicId] : []));
  $('merge-search').oninput = filterMergeOptions;
  $('merge-target').onchange = renderMergePreview;
  $('btn-merge-cancel').onclick = $('btn-merge-close').onclick = () => $('merge-dialog').close();
  $('btn-merge-confirm').onclick = () => run(async () => {
    const entityIds = mergeIds(), targetEntityId = $('merge-target').value;
    if (!confirm('确认将 ' + entityIds.length + ' 位选手合并为 ' + publicEntityLabel(targetEntityId) + '？全部名称和游戏ID将保留，其他选手ID永久停用。')) return;
    const result = await api('/entities/merge', { revision: mergeRevision, targetEntityId, entityIds, confirm: true });
    $('merge-dialog').close(); publicCreating = false; publicId = result.entity.entityId;
    await refresh(); message('公共选手已合并，待审核内容已重新检查。');
  });

  $('btn-detail-reload').onclick = () => run(() => openSubmission(active.id));
  $('detail-view').addEventListener('input', () => { ++refreshGeneration; reviewDirty = true; controls(); });
  $('btn-approve').onclick = () => run(() => review('approve'));
  $('btn-approve-added').onclick = () => run(() => review('approve', true));
  $('btn-reject').onclick = () => run(() => review('reject'));

  $('btn-resolve-by-name').onclick = () => run(openConflictBatch);
  $('btn-conflict-batch-safe-all').onclick = () => {
    const authorized = new Map(currentConflictGroups().map(group => [group.token, group]));
    const rows = [...$('conflict-batch-list').querySelectorAll('.conflict-batch-row')];
    const eligible = [
      ...rows.filter(r => ['unique_name_target', 'new_name_target'].includes(authorized.get(r.dataset.token)?.kind)),
      ...rows.filter(r => { const g = authorized.get(r.dataset.token); return g?.kind === 'public_merge' && g.publicEntityIds.includes(r.querySelector('select')?.value); }),
    ];
    const selectedRows = new Set(eligible.slice(0, CONFLICT_BATCH_GROUP_LIMIT));
    for (const row of rows) { row.querySelector('input[type="checkbox"]').checked = selectedRows.has(row); rememberConflictBatchRow(row); }
    setConflictBatchError(); renderConflictBatchSummary(); controls();
  };
  $('btn-conflict-batch-clear').onclick = () => {
    for (const row of $('conflict-batch-list').querySelectorAll('.conflict-batch-row')) {
      row.querySelector('input[type="checkbox"]').checked = false; rememberConflictBatchRow(row);
    }
    setConflictBatchError(); renderConflictBatchSummary(); controls();
  };
  $('btn-conflict-batch-cancel').onclick = $('btn-conflict-batch-x').onclick = () => $('conflict-batch-dialog').close();
  $('btn-conflict-batch-confirm').onclick = () => {
    const choices = resolutionChoices();
    const checkedCount = $('conflict-batch-list').querySelectorAll('input[type="checkbox"]:checked').length;
    if (!choices.length || choices.length !== checkedCount || checkedCount > CONFLICT_BATCH_GROUP_LIMIT) return;
    run(async () => {
      const preview = conflictBatchPreview(choices);
      if (!confirm('确认处理 ' + preview.selectedGroupCount + ' 组冲突？关联投稿 ' + preview.submissionCount + ' 条 / 实体 ' + preview.sourceCount + ' 个。')) return;
      let result;
      try {
        result = await api('/conflicts/resolve', { revision: conflictBatchRevision, groups: choices, confirm: true });
      } catch (error) {
        if (error.code !== 'stale_conflict_group' && error.code !== 'stale_revision') throw error;
        await refresh();
        conflictBatchRevision = state.revision; conflictBatchSelections.clear();
        for (const group of currentConflictGroups()) {
          const isAuto = group.kind === 'unique_name_target' || group.kind === 'new_name_target';
          conflictBatchSelections.set(group.token, { checked: false, targetEntityId: isAuto ? group.suggestedTargetEntityId || '' : '' });
        }
        renderConflictBatch(); message(conflictBatchStaleMessage, true); return;
      }
      $('conflict-batch-dialog').close();
      await refresh();
      message('冲突合并完成：已处理 ' + result.resolvedGroupCount + ' 组冲突，公共库版本 v' + result.revision + '。');
    });
  };

  $('btn-reject-item-cancel').onclick = $('btn-reject-item-x').onclick = () => $('reject-item-dialog').close();
  $('btn-reject-item-confirm').onclick = () => run(async () => {
    if (!pendingRejectItem) return;
    const cooldownRaw = $('reject-item-cooldown').value;
    const cooldownDays = cooldownRaw === 'permanent' ? null : Number(cooldownRaw);
    const clientDelete = $('reject-item-client-delete').checked;
    const result = await api('/rejections', {
      kind: pendingRejectItem.kind,
      ...(pendingRejectItem.entityId ? { entityId: pendingRejectItem.entityId } : {}),
      targetName: pendingRejectItem.targetName,
      ...(pendingRejectItem.value ? { value: pendingRejectItem.value } : {}),
      cooldownDays, clientDelete,
    }, 'POST');
    $('reject-item-dialog').close();
    pendingRejectItem = null;
    await refresh();
    message('已驳回并' + (cooldownDays === null ? '永久静默' : '静默 ' + cooldownDays + ' 天') +
      (clientDelete ? '（已加入客户端自动删除清单）' : '') +
      (result.autoClosedSubmissionCount ? '，自动结单 ' + result.autoClosedSubmissionCount + ' 条已空投稿。' : '。'));
  });

  $('delete-entity-purge').onchange = () => {
    $('delete-entity-cooldown-wrap').hidden = !$('delete-entity-purge').checked;
  };
  $('btn-delete-entity-cancel').onclick = $('btn-delete-entity-x').onclick = () => $('delete-entity-dialog').close();
  $('btn-delete-entity-confirm').onclick = () => run(async () => {
    if (!publicId) return;
    const purgeClients = $('delete-entity-purge').checked;
    const cdRaw = $('delete-entity-cooldown').value;
    const cooldownDays = cdRaw === 'permanent' ? null : Number(cdRaw);
    const result = await api('/entities/' + encodeURIComponent(publicId), {
      revision: publicRevision,
      purgeClients,
      cooldownDays,
    }, 'DELETE');
    $('delete-entity-dialog').close();
    publicDirty = false; publicId = null; publicCreating = false;
    await refresh();
    message('公共选手已删除' + (purgeClients
      ? '（已写入 ' + (result.purgedRuleCount || 1) + ' 条全员清理与防复活规则，其他客户端下次同步将自动清除残留）。'
      : '。'));
  });

  $('save-removed-silence').onchange = () => {
    $('save-removed-opts').hidden = !$('save-removed-silence').checked;
  };
  $('btn-save-removed-cancel').onclick = $('btn-save-removed-x').onclick = () => {
    pendingSaveRemoved = null;
    $('save-removed-dialog').close();
  };
  $('btn-save-removed-confirm').onclick = () => run(async () => {
    if (!pendingSaveRemoved) return;
    const { payload } = pendingSaveRemoved;
    const silenceRemoved = $('save-removed-silence').checked;
    const clientDeleteRemoved = silenceRemoved && $('save-removed-client-delete').checked;
    const cdRaw = $('save-removed-cooldown').value;
    const cooldownDays = cdRaw === 'permanent' ? null : Number(cdRaw);
    $('save-removed-dialog').close();
    pendingSaveRemoved = null;
    await commitWritePublic(payload, { silenceRemoved, clientDeleteRemoved, cooldownDays });
  });

  for (const dlgId of ['import-dialog', 'ops-dialog', 'merge-dialog', 'conflict-batch-dialog', 'reject-item-dialog', 'delete-entity-dialog', 'save-removed-dialog']) {
    $(dlgId).addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    $(dlgId).addEventListener('close', autoRefresh);
  }
  window.addEventListener('beforeunload', event => { if (publicDirty || reviewDirty) { event.preventDefault(); event.returnValue = ''; } });
  window.addEventListener('focus', autoRefresh);
  document.addEventListener('visibilitychange', () => {
    ++refreshGeneration;
    if (document.hidden) { clearTimeout(refreshTimer); refreshTimer = null; }
    else autoRefresh();
  });
  document.addEventListener('compositionstart', () => { composing = true; ++refreshGeneration; clearTimeout(refreshTimer); refreshTimer = null; });
  document.addEventListener('compositionend', () => { composing = false; autoRefresh(); });

  run(refresh);
})();
`;
