# DNFGameCapture AI 交接手册（开发者内部细节与避坑指南）

> 本文档随每次重要 Git 提交同步更新，专门记录代码里看不出来或极易踩坑的环境约定、架构约束与近期改动，方便下一位 AI 快速接手，不走回头路。
>
> **最后更新**：2026-12-16（当前客户端版本：v6.1.2 / 分支 `codex/editable-seat-label-txt-prefix`）

---

## 1. 本地编译、运行与线上部署必读（踩坑重灾区）

### 1.1 C++ 客户端编译（Windows）
- **必须使用的 MSBuild**：`E:\vs2026\MSBuild\Current\Bin\MSBuild.exe`
  - ❌ 不要用 `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools`（缺少 MFC 组件，会报 `MSB8041`）。
- **必须编译外层解决方案 `.slnx`，不要直接编译 `.vcxproj`**：
  - ✅ 正确命令：
    ```powershell
    & 'E:\vs2026\MSBuild\Current\Bin\MSBuild.exe' 'C:\Users\BRO\source\repos\DNFGameCapture\DNFGameCapture.slnx' /p:Configuration=Release /p:Platform=x64 /m /nologo /v:minimal
    ```
  - 原因：用户实际运行的程序在 **外层** `C:\Users\BRO\source\repos\DNFGameCapture\x64\Release\DNFGameCapture.exe`；直接编译内层 `DNFGameCapture.vcxproj` 会把产物写到内层 `DNFGameCapture\x64\Release\`，导致外层 EXE 根本没更新。
  - 若链接报 `LNK1104`，说明 `DNFGameCapture.exe` 正在运行，请提示用户关闭后再链接。
- **WebView2 前端资源同步**：
  - 前端源码位于 `DNFGameCapture\web前端\{index.html, main.js, style.css}`；
  - 运行时实际读取 `C:\Users\BRO\source\repos\DNFGameCapture\x64\Release\web前端\`；
  - **每次改完前端文件必须同步复制到 `x64\Release\web前端\`**（纯前端改动无需重新编译 EXE，刷新或重开软件即生效）。
- **客户端发版与打包注意事项**：
  - 升级版本号需同步更新：`DNFGameCaptureDlg.h`（`CURRENT_VERSION`）、`DNFGameCapture.rc`（**UTF-16LE BOM，编辑时务必保持编码不破坏中文资源**）、`web前端/index.html` 与 `main.js`（`WEB_LAYOUT_VERSION` 及 `?v=` 缓存参数）、`scripts/build-and-package-client.ps1`、`scripts/package-production-client.ps1`、`scripts/installer/DNFGameCapture-setup.iss`、`README.md` 与 `DNFGameCapture/README.md`。
  - 使用 `powershell -ExecutionPolicy Bypass -File scripts\package-production-client.ps1 -ClientVersion '6.1.2'` 生成 `C:\Users\BRO\source\repos\DNFGameCapture\x64\Release\update_v612.zip`（脚本会自动校验 EXE `FileVersion`、生产 OSS manifest、`web前端/` SHA256 与音频文件）。
- **本机客户端 SQLite 位置**：`C:\Users\BRO\AppData\Roaming\DNFGameCapture\production\player_library.db`（测试时请用临时目录隔离，切勿直接改脏此库）。

### 1.2 服务端构建与一键部署（`cloud-match-server`）
- **线上服务器**：`root@47.109.149.111`（已配置免密 SSH，`ssh -o BatchMode=yes` / `scp -o BatchMode=yes` 直接可用）。
- **线上关键路径与端口**：
  - 应用目录：`/opt/dnf-cloud-match-server`
  - SQLite 数据：`/var/lib/dnf-cloud-match/cloud-match.sqlite`
  - systemd 服务：`dnf-cloud-match.service`
  - 公网 API 端口：`18880`（健康检查 `GET /health`）
  - 管理后台端口：`18881`（健康检查 `GET /admin/health`，页面：`/admin`、`/admin/licenses`、`/admin/broadcasters`、`/admin/library`、`/admin/voices`、`/admin/tts`）
- **部署 3 个必须注意的坑**：
  1. 打包前必须先在 `cloud-match-server` 下跑 `npm run build`（以及 `new Function(LICENSE_ADMIN_JS / BROADCASTER_ADMIN_JS / LIBRARY_ADMIN_JS / VOICE_ADMIN_JS)` 检查全部嵌入脚本语法）；
  2. 打 `.tar.gz` 时 **必须包含 `dist/`**，仅排除 `node_modules`、`*.sqlite*`、`data`、`.git`；
  3. 上传解压到 `/tmp/cloud-match-server` 后，**必须先执行 `sed -i 's/\r$//' deploy/*.sh`** 清除 Windows CRLF，再执行 `sudo bash ./deploy/install.sh`，最后检查 `systemctl is-active dnf-cloud-match.service` 与 `18880/health`、`18881/admin/health`。
- **本地 Shell 环境**：Windows PowerShell 5.1，禁止使用 `&&` / `||` 连接符，改用 `;` 并检查 `$LASTEXITCODE`。

---

## 2. 核心业务规则与架构红线（切勿轻易推翻）

项目面向 <50 人的小圈子 DNF 主播工具，设计核心原则是 **简单直觉、少摩擦、防误覆盖、可回滚**。

### 2.1 三档云端选手库权限（`licenses` 表）
- `library_admin = 1`（**管理员直写**）：
  - 客户端调用 `POST /api/v2/player-library/admin-publish` 免审直接覆盖发布云端库；
  - **版本乐观锁**：客户端从 `PlayerLibraryModel::Snapshot::remoteRevisions` 取出上次同步到的云端版本号作为 `baseRevision` 发送；若云端 `current.revision > baseRevision`，服务端拦截返回 `409 stale_revision`（附 `serverRevision` 与 `baseRevision`），防止旧客户端误覆盖后台或另一管理员的新改动；
  - **免审但留完整增删记录**：发布成功后自动计算 `computeLibraryDiff`，既写入快照的 `diff_json`（后台「变更记录 / 回滚」展示，并关联主播名/卡密备注/`#ID`/掩码密钥），也写入一条 `status='approved', review_reason='admin_direct_publish', client_visible=1` 的 `player_library_submissions` 记录（不进待审队列，客户端「我的发布记录」可见）；
  - 客户端发布成功后会自动触发一次 `strictMirror = true` 拉取，立即对齐云端 `cloudId` 与 `cloud_mirror_state`。
- `library_submit_review = 1`（**需审核推送**）：
  - 客户端调用 `POST /api/v2/player-library/submit`（返回 `202`）进入后台待审队列，支持附带 `deleteRequests` 申请删除游戏 ID，客户端可在「我的提交记录」查看待审核 / 已通过 / 已驳回状态。
- 两者皆为 `0`（**普通只读主播**）：
  - **没有推送权，但有本地新增私藏游戏 ID / 临时选手并保留的权利！** 切勿对普通主播关闭本地编辑或默认开启 `strictCloudMirror: true`。

### 2.2 游戏 ID 与选手名称规则
- **选手名称**：全库保持唯一（不同实体同名仍由服务端 `409 ownership_conflict` 拦截，并返回 `entityNames` 具体冲突选手名）。
- **游戏 ID**：**允许不同选手共用同一个游戏 ID**（如代打/共号/暂未合并的别名）。前后端（`library-admin-data.ts`、`library-admin-page.ts`、`PlayerLibraryDatabase.cpp`、`web前端/main.js`）均已移除跨选手重复游戏 ID 的强拦截，切勿再加回。
- **前端展示必须与数据库 1:1 一致**：
  - `web前端/main.js` 中的 `mergeAliasIntoArray` / `uniqueAliasArray` 仅做精确去重（`sameAliasStorageEntry`），**绝不可**把无 `#职业` 的短 ID（如 `江苏1参一`）自动折叠进带 `#职业` 的长 ID（如 `江苏1参一#蓝拳`），否则界面显示数量会少于数据库和后台。

### 2.3 云端 ↔ 客户端「三方合并」同步协议（极易踩坑！）
- **服务端下发标记**（`cloud-match-server/src/v2-api.ts`）：
  - 对 **所有角色** 固定下发 `authoritativeCloud: true, strictCloudMirror: false`；
  - ⚠️ 历史教训 1：曾经对管理员发 `authoritativeCloud: false`，导致后台删别名/删游戏 ID/回滚完全无法同步到管理员客户端；
  - ⚠️ 历史教训 2：不要对普通主播默认发 `strictCloudMirror: true`，否则自动同步会把主播自己加的本地临时游戏 ID 清空。
- **客户端 C++ 三方合并**（`PlayerLibraryDatabase.cpp` `ImportV2`）：
  - 利用 `library_meta.cloud_mirror_state`（Base 上次同步基线）vs 本地 SQLite（Local）vs 云端新版（Cloud）：
    - 云端新增 / 删除选手、别名、游戏 ID → 全部同步到本地；
    - 云端合并选手（`entityRedirects`）→ 本地合并，且原选手名下主播自己加的本地游戏 ID 一并保留到合并后的选手名下；
    - 云端拆开选手 / 回滚 → 本地拆开，且 **所有 `authoritativeCloud` 同步** 都会按 `liveOwnerByName` 清洗 `identityMetadata.groups`，避免前台界面残留旧合并组；
    - 本地新增的游戏 ID / 别名 / 临时选手 → 保留不丢；若与云端新选手重名则以云端为主体自动融合并保留本地游戏 ID；
    - 本地删除的游戏 ID / 别名 / 选手 → 若云端同时升版本（未改该条目），同步时保持已删不被塞回；
    - 只有用户手动勾选「完全以云端覆盖本地」时才发送 `strict: true`（注入 `strictCloudMirror: true`），清空本地未发布改动 100% 镜像云端。
- **客户端发布与审核防坑规则（v6.1.2 新增硬约束）**：
  - `/api/v2/player-library/submit` 对命中已有公共选手的投稿**只存增量**（仅保留 `anchorName` + 新增别名/游戏 ID，丢弃未改动选手和旧游戏 ID），避免主播 1 / 管理员先删 `A` 后再审主播 2 新增 `B` 时把 `A` 复活；
  - 后台 `library-admin-page.ts` 的 `isAddition()` 必须排除 `deleteRequests.length > 0` 的投稿，防止「一键通过新增」误执行混在里面的删除申请；
  - `publishEntities` 每次发布都会调用 `revokeRestoredRejectionRules()`：历史回滚或管理员重新恢复曾被删除的选手 / 游戏 ID / 别名时，自动撤销对应的 `player_library_rejected_additions` 静默/客户端清理规则并升版本；
  - 混合投稿因冲突部分通过并执行 `deleteRequests` 后，必须把该条待审记录的 `delete_requests_json` 清空为 `'[]'`；单条驳回（`rejectAdminAddition`）与冲突合并（`resolveAdminConflictGroups`）不可在仍有 `deleteRequests` 时提前结单；
  - `web前端/main.js` 的全部 3 个游戏 ID 编辑/改名入口（铅笔改名 `cmd_identity_rename_id`、展开批量编辑保存 `.identity-id-save`、主面板 `updateAliasForPlayer`）在归一化后旧 ID ≠ 新 ID 时必须调用 `recordPendingGameIdDelete`（纯大小写修改不登记删除）；
  - `DNFGameCaptureDlg.cpp` 管理员直写时绕过本地内容去重器 `m_playerLibraryPushTracker.ShouldSkip`，交由服务端校验 `baseRevision` 与精确 diff（无变化返回 `changed: false`）。
- **后台删除选手 / 别名 / 游戏 ID 防复活**：
  - `mutatePublicLibrary(..., 'delete')` 已允许删除承接过历史合并重定向的选手（自动清理悬空重定向并留存快照）；后台删除弹窗默认勾选 `purgeClients: true`，写入 `kind='player', client_delete=1` 规则；
  - `PUT /admin/api/library/entities/:entityId`（`mutatePublicLibrary(..., 'replace')`）支持 `silenceRemoved`、`clientDeleteRemoved`、`cooldownDays` 参数；后台公共库编辑页保存时若检测到移除了别名或游戏 ID，会弹出 `#save-removed-dialog`（默认勾选静默 + 客户端清理 30 天），自动写入 `kind='alias'` 与 `kind='game_id'` 规则，并返回写入规则后的最新 `published.revision`；重新加回或回滚快照时 `revokeRestoredRejectionRules()` 会自动撤销对应规则。
- **前端内存缓存同步**：
  - `web前端/main.js` 在收到新版本 `savedDB` 时必须同步清理内存 `playerDB`（删除已移除的键、更新已有键），避免删掉的别名/ID 在本次运行中残留于弹窗或自动补全。

### 2.4 后台「24 小时同步记录」数据来源
- `sync_history` 有两条写入路径，改记录逻辑时不要只保留一条：
  - **同步一次**：客户端应用成功后通过 socket `sync:record` 上报（`syncType: 'once'`）；
  - **实时同步**：服务端 `sync:realtime:start` 成功建立关系且源端有快照时直接写入（`syncType: 'realtime'`）。历史版本漏了这条，导致后台「24小时记录」只有同步一次才会出现记录。
- 主播管理页 `/admin/broadcasters` 每 3 秒轮询 `/admin/api/broadcasters/state`，`history` 字段同时展示「实时同步」与「一次性拉取」；`recordSuccessfulSync` 自动只保留 24 小时内记录。

---

## 3. UI 风格与用户偏好约定

- **四大管理后台与管理首页已全部统一视觉规范**（`admin-page.ts`、`license-admin-page.ts`、`broadcaster-admin-page.ts`、`library-admin-page.ts`、`voice-admin-page.ts`）：
  - 深蓝配色（`#0b0f17` 底、`#111723` 面板、`#3b82f6` 主蓝）、`100vh` 锁定视口内部垂直滚动、左右底部齐平、基础字号 `13.5px`（等效原先 90% 缩放观感）、顶部四页互切导航（密钥 / 主播 / 公共库 / 声音）。
  - **用词偏好**：主播管理页用 **「实时同步 / ⚡ 实时同步关系」**，不要写成「实时拓扑」。
  - **密钥管理页**：支持持久化主播分组/合并（`licenses.broadcaster_group_id` / `broadcaster_group_name`）、`+ 添入卡密`、组重命名、组统一权限、拆出防反弹（写入 `solo-<id>`）；展开合并组后每行必须显示该卡原本绑定的主播名称与备注。**合并组默认全部收起**（用户明确要求，不要自动展开第一个多卡组；曾因「集合为空就自动展开」导致唯一展开组收起后被立刻重新展开）。
  - **共享库管理台**：已由三栏改为「📚 公共库管理（默认宽屏双栏 + 标签卡片编辑 + 可切批量文本模式）」与「📋 审核工作台」双 Tab 切换；批量导入、变更记录与回滚、共用游戏 ID 查看、静默/清理规则均收进顶部弹窗；变更记录中直写操作人用青蓝徽章高亮主播名 + 紫色徽章高亮备注 + 绿/黄胶囊展示 `#ID` 与掩码密钥。
  - **声音管理台**（`/admin/voices` & `/admin/tts`）：统一为 4 宫格 KPI + 三 Tab 布局（`🎤 音色与固定台词` / `🎵 服务器音频库` / `⚡ 主播额度与预算`）；访问 `/admin/tts` 由 `admin.ts` 路由到 `buildVoiceAdminPage(token, 'tts')` 直接进入第 3 个 Tab（`tts-admin.ts` 仅保留 API 路由器 `createTtsAdminApi` 与旧导出兼容）；支持单实例播放/停止状态联动、28 句固定台词 5 分类与缺失筛选、拖拽上传 PCM WAV、深蓝 `<dialog>` 弹窗（音色配置、生成任务日志、音频改名、14 天花费/全局审计、单卡额度/加额/审计）。
- **客户端密钥弹窗**：
  - `DNFGameCaptureDlg.cpp` 维护线程安全内存缓存 `DnfGetCachedLocalLicenseKey()`（写入/读取时更新，避免状态推送频繁读盘），通过本地 WebView `sync_state.authKey` 下发；
  - 点击右上角授权状态胶囊自动回填当前卡密但默认 `type="password"` 掩码隐藏（防直播误露），点右侧「显示/隐藏」才切明文（CSS 已隐藏 Edge 默认 `::-ms-reveal` 防重影）。
- **Git 清洁约定**：用户明确要求 Git 只保留源码、脚本和文档，**不要提交**二进制 `.exe`、`.sqlite`、临时文件或 `design/` 预览图。

---

## 4. 近期提交（2026-12-16）核心变更与验证摘要

- **声音管理台重做 + 后台删别名/ID 静默清理（2026-12-16）**：
  - 声音管理台：`voice-admin-page.ts` 全面重构为深蓝 `100vh` 三 Tab 工作台（整合 `/admin/tts` 主播额度与预算）；`admin-page.ts` 升级为深蓝四卡片管理首页；`admin.ts` 将 `/admin/tts` 接入新版页面；三大旧后台顶部补齐 `/admin/voices` 导航；
  - 公共库删别名/游戏 ID 写入静默规则：`library-admin.ts`、`library-admin-data.ts`、`library-admin-page.ts` 支持保存修改时对被移除的别名/游戏 ID 弹窗勾选写入 `kind='alias'` / `kind='game_id'` 静默与客户端清理规则；
  - 验证与部署：4 套管理页 JS `new Function` 语法检查全通过；4 组声音/TTS 端到端集成测试 + 4 项删别名/ID 静默规则专项测试全通过；已部署至 `47.109.149.111` 并验证 `18880/18881` 健康检查 `{"ok":true}`。
- **v6.1.2 同步与审核 6+2 项漏洞修复 + 客户端发版（2026-12-15）**：
  - 服务端：`v2-api.ts`（待审投稿增量存储防复活）、`library-admin-page.ts`（`isAddition` 排除带删除申请投稿）、`library-rejection-rules.ts` & `library-admin-data.ts`（回滚/恢复自动撤销冲突清理规则、部分通过清空 `delete_requests_json`、单条驳回与冲突合并保留待审删除申请）；已部署至 `47.109.149.111` 并验证 `18880/18881` 健康检查通过；
  - 客户端：`web前端/main.js`（3 个游戏 ID 改名/编辑入口自动登记旧 ID 删除申请）、`DNFGameCaptureDlg.cpp`（管理员直写跳过本地内容签名误拦并提示 `changed: false`）；版本号升至 `6.1.2`（`FileVersion 6.1.2.0`、`WEB_LAYOUT_VERSION 20261215-6.1.2-1`），已打包 `x64\Release\update_v612.zip`；
  - 自动化验证：10/10 专项集成测试全通过（涵盖先删 A 后审 B、管理员直写删 X 后审 Y、纯别名增量与去重、`isAddition` 过滤、回滚/重加自动撤规则、前端 3 处改名删除登记、管理员重复发布 `changed: false`、部分通过清空 `delete_requests_json`、单条驳回保留删除申请）。
- **SQLite 自动迁移列**（`cloud-match-server/src/db.ts`）：
  - `licenses`：`broadcaster_group_id TEXT`, `broadcaster_group_name TEXT`
  - `player_library_snapshots`：`diff_json TEXT NOT NULL DEFAULT '{}'`
- **前期基线验证**：管理后台三页重构、三方合并同步、四角色并发冲突与实时同步历史记录（27/27 + 实时同步 socket 集成测试均已通过）。
- **遗留可选待办**（用户尚未要求，按需提出即可）：
  - 后台 `/admin/library` 选手别名标签上可增加一键「✂️ 拆出为独立选手」按钮；
  - 如需给分组管理接口补 `revision` / `requestId` 幂等锁，或将 `sync_state.authKey` 改为按需拉取，可后续排期。
