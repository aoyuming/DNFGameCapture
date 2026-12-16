export function escapeAdminAttribute(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

export function buildAdminPage(csrfToken: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="dnf-admin-csrf" content="${escapeAdminAttribute(csrfToken)}">
  <title>DNF 云端同步管理</title>
  <link rel="stylesheet" href="/admin/style.css">
</head>
<body class="hub-body">
  <div class="hub-shell">
    <header class="hub-topbar">
      <div class="hub-brand">
        <div class="hub-logo">DNF</div>
        <div>
          <h1>DNF 云端同步管理中心</h1>
          <p class="hub-sub">统一控制台 · 授权密钥 · 主播实时同步 · 公共选手库 · 声音与 TTS 额度</p>
        </div>
      </div>
      <span class="hub-pill">管理首页</span>
    </header>

    <main class="hub-main">
      <nav class="hub-grid" aria-label="管理工作区">
        <a class="hub-card card-gold" href="/admin/licenses" aria-label="管理密钥">
          <div class="hub-card-icon">🔑</div>
          <div class="hub-card-body">
            <div class="hub-card-title">密钥与主播管理 <span class="hub-arrow">→</span></div>
            <p class="hub-card-desc">发卡续期、同设备多卡合并、主播分组与三档云端库权限分配</p>
          </div>
        </a>
        <a class="hub-card card-blue" href="/admin/broadcasters" aria-label="管理主播">
          <div class="hub-card-icon">📡</div>
          <div class="hub-card-body">
            <div class="hub-card-title">主播管理 <span class="hub-arrow">→</span></div>
            <p class="hub-card-desc">可视化实时同步流向、实况比分监控、24 小时同步记录与风控封禁</p>
          </div>
        </a>
        <a class="hub-card card-green" href="/admin/library" aria-label="管理共享库">
          <div class="hub-card-icon">📚</div>
          <div class="hub-card-body">
            <div class="hub-card-title">共享库管理台 <span class="hub-arrow">→</span></div>
            <p class="hub-card-desc">公共选手库标签化直管、增量投稿与删除审核、快照回滚与静默规则</p>
          </div>
        </a>
        <a class="hub-card card-purple" href="/admin/voices" aria-label="声音管理">
          <div class="hub-card-icon">🎙️</div>
          <div class="hub-card-body">
            <div class="hub-card-title">声音管理台 <span class="hub-arrow">→</span></div>
            <p class="hub-card-desc">音色与固定播报台词、服务器自定义音频库、主播 TTS 额度与每日预算</p>
          </div>
        </a>
      </nav>
      <div class="hub-quick-row">
        <a class="hub-quick-link" href="/admin/tts" aria-label="语音生成额度">⚡ 直达：主播语音生成额度与预算风控 →</a>
      </div>
    </main>
  </div>
</body>
</html>`;
}

export const ADMIN_PAGE_CSS = String.raw`
:root {
  color-scheme: dark;
  --bg: #0b0f17;
  --surface: #111723;
  --raised: #172031;
  --line: #232f45;
  --line-strong: #324360;
  --text: #e8eef8;
  --muted: #8b9bb4;
  --accent: #3b82f6;
  --danger: #ef4444;
  --green: #22c55e;
  --gold: #f59e0b;
  --purple: #a855f7;
}
* { box-sizing: border-box; letter-spacing: 0; }
body {
  margin: 0; min-width: 0; min-height: 100vh;
  background: var(--bg); color: var(--text);
  font: 13.5px/1.5 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
}
h1, h2, p { margin: 0; }
a { color: var(--accent); text-underline-offset: 4px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }
.muted { color: var(--muted); }

/* 深蓝统一管理首页 */
.hub-shell {
  max-width: 1120px; margin: 0 auto; min-height: 100vh;
  padding: 28px 24px 40px; display: flex; flex-direction: column; gap: 28px;
}
.hub-topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  padding: 16px 20px; border-radius: 12px; background: var(--surface); border: 1px solid var(--line);
}
.hub-brand { display: flex; align-items: center; gap: 14px; }
.hub-logo {
  width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0;
  background: linear-gradient(135deg, #2563eb, #0ea5e9); font-weight: 800; font-size: 14px; color: #fff;
}
.hub-topbar h1 { font-size: 20px; font-weight: 800; }
.hub-sub { color: var(--muted); font-size: 12.5px; margin-top: 3px; }
.hub-pill {
  padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;
  background: rgba(59, 130, 246, .16); color: #93c5fd; border: 1px solid rgba(59, 130, 246, .35);
}
.hub-main { display: flex; flex-direction: column; gap: 16px; }
.hub-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.hub-card {
  display: flex; align-items: flex-start; gap: 15px; padding: 22px 20px;
  border-radius: 12px; background: var(--surface); border: 1px solid var(--line);
  text-decoration: none; color: var(--text); transition: all .16s ease;
}
.hub-card:hover { background: var(--raised); border-color: var(--line-strong); transform: translateY(-2px); }
.hub-card-icon {
  width: 46px; height: 46px; border-radius: 11px; display: grid; place-items: center;
  font-size: 22px; flex-shrink: 0; background: var(--raised); border: 1px solid var(--line);
}
.card-gold:hover { border-color: rgba(245, 158, 11, .55); }
.card-gold .hub-card-icon { background: rgba(245, 158, 11, .14); border-color: rgba(245, 158, 11, .35); }
.card-blue:hover { border-color: rgba(59, 130, 246, .55); }
.card-blue .hub-card-icon { background: rgba(59, 130, 246, .15); border-color: rgba(59, 130, 246, .35); }
.card-green:hover { border-color: rgba(34, 197, 94, .55); }
.card-green .hub-card-icon { background: rgba(34, 197, 94, .14); border-color: rgba(34, 197, 94, .35); }
.card-purple:hover { border-color: rgba(168, 85, 247, .55); }
.card-purple .hub-card-icon { background: rgba(168, 85, 247, .15); border-color: rgba(168, 85, 247, .35); }
.hub-card-body { flex: 1; min-width: 0; }
.hub-card-title {
  font-size: 16.5px; font-weight: 800; display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.hub-arrow { color: var(--muted); font-size: 18px; transition: transform .15s; }
.hub-card:hover .hub-arrow { color: var(--text); transform: translateX(3px); }
.hub-card-desc { color: var(--muted); font-size: 12.5px; margin-top: 7px; line-height: 1.6; }
.hub-quick-row { display: flex; justify-content: flex-end; }
.hub-quick-link {
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 9px;
  background: var(--surface); border: 1px solid var(--line); color: #93c5fd;
  text-decoration: none; font-size: 12.5px; font-weight: 600; transition: all .15s;
}
.hub-quick-link:hover { background: var(--raised); border-color: var(--accent); color: #fff; }
@media (max-width: 760px) { .hub-grid { grid-template-columns: 1fr; } .hub-shell { padding: 16px 12px; } }
`;

// Retain the protected legacy asset URL without loading any management workspace.
export const ADMIN_PAGE_JS = "'use strict';";
