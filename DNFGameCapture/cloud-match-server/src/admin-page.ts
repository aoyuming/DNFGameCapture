import { renderAdminD2Sidebar } from './admin-d2-theme.js';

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
<body class="hub-body d2-admin">
  <div class="d2-layout">
    ${renderAdminD2Sidebar('home')}
    <div class="d2-main">
      <header class="d2-topbar">
        <span class="d2-crumbs">管理后台 / <b>管理首页</b></span>
        <div class="d2-top-actions"><span class="hub-pill">管理首页</span></div>
      </header>
      <div class="hub-shell">
        <div class="d2-page-head"><div><h2>管理首页</h2><p>统一控制台 · 授权密钥 · 主播实时同步 · 公共选手库 · 声音与 TTS 额度</p></div></div>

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
    </div>
  </div>
</body>
</html>`;
}

export const ADMIN_PAGE_CSS = String.raw`
:root {
  color-scheme: light;
  --bg: #f0f2f5;
  --surface: #ffffff;
  --raised: #fafafa;
  --line: #f0f0f0;
  --line-strong: #d9d9d9;
  --text: #262626;
  --muted: #8c8c8c;
  --accent: #1677ff;
  --danger: #cf1322;
  --green: #389e0d;
  --gold: #d48806;
  --purple: #722ed1;
}
* { box-sizing: border-box; letter-spacing: 0; }
body {
  margin: 0; min-width: 0; min-height: 100vh;
  background: var(--bg); color: var(--text);
  font: 13.5px/1.55 "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Segoe UI", system-ui, sans-serif;
}
h1, h2, p { margin: 0; }
a { color: var(--accent); text-underline-offset: 4px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }
.muted { color: var(--muted); }
.hub-pill {
  padding: 1px 8px; border-radius: 4px; font-size: 11.5px; font-weight: 500;
  background: #f6ffed; color: #389e0d; border: 1px solid #b7eb8f;
}
.hub-main { display: flex; flex-direction: column; gap: 14px; }
.hub-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.hub-card {
  display: flex; align-items: flex-start; gap: 14px; padding: 20px 18px;
  border-radius: 8px; background: var(--surface); border: 1px solid var(--line);
  text-decoration: none; color: var(--text); transition: all .15s ease;
}
.hub-card:hover { border-color: #91caff; box-shadow: 0 2px 10px rgba(22, 119, 255, .08); transform: translateY(-1px); }
.hub-card-icon {
  width: 44px; height: 44px; border-radius: 10px; display: grid; place-items: center;
  font-size: 20px; flex-shrink: 0; background: var(--raised); border: 1px solid var(--line);
}
.card-gold .hub-card-icon { background: #fff7e6; border-color: #ffe58f; }
.card-blue .hub-card-icon { background: #e6f4ff; border-color: #91caff; }
.card-green .hub-card-icon { background: #f6ffed; border-color: #b7eb8f; }
.card-purple .hub-card-icon { background: #f9f0ff; border-color: #d3adf7; }
.hub-card-body { flex: 1; min-width: 0; }
.hub-card-title {
  font-size: 16px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; gap: 8px;
}
.hub-arrow { color: #bfbfbf; font-size: 18px; transition: transform .15s; }
.hub-card:hover .hub-arrow { color: var(--text); transform: translateX(3px); }
.hub-card-desc { color: var(--muted); font-size: 12.5px; margin-top: 6px; line-height: 1.6; }
.hub-quick-row { display: flex; justify-content: flex-end; }
.hub-quick-link {
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 6px;
  background: var(--surface); border: 1px solid #e6e8eb; color: var(--accent);
  text-decoration: none; font-size: 12.5px; font-weight: 600; transition: all .15s;
}
.hub-quick-link:hover { background: #e6f4ff; border-color: #91caff; }
@media (max-width: 760px) { .hub-grid { grid-template-columns: 1fr; } }
`;

// Retain the protected legacy asset URL without loading any management workspace.
export const ADMIN_PAGE_JS = "'use strict';";
