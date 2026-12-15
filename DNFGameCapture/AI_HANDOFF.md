# DNFGameCapture AI 交接手册（开发者内部细节与避坑指南）

> 本文档随每次重要 Git 提交同步更新，专门记录代码里看不出来或极易踩坑的环境约定、架构约束与近期改动，方便下一位 AI 快速接手，不走回头路。
>
> **最后更新**：2026-12-15（当前客户端开发版本：v6.1.1 / 分支 `codex/editable-seat-label-txt-prefix`）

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
- **本机客户端 SQLite 位置**：`C:\Users\BRO\AppData\Roaming\DNFGameCapture\production\player_library.db`（测试时请用临时目录隔离，切勿直接改脏此库）。

### 1.2 服务端构建与一键部署（`cloud-match-server`）
- **线上服务器**：`root@47.109.149.111`（已配置免密 SSH，`ssh -o BatchMode=yes` / `scp -o BatchMode=yes` 直接可用）。
- **线上关键路径与端口**：
  - 应用目录：`/opt/dnf-cloud-match-server`
  - SQLite 数据：`/var/lib/dnf-cloud-match/cloud-match.sqlite`
  - systemd 服务：`dnf-cloud-match.service`
  - 公网 API 端口：`18880`（健康检查 `GET /health`）
  - 管理后台端口：`18881`（健康检查 `GET /admin/health`，页面：`/admin/licenses`、`/admin/broadcasters`、`/admin/library`）
- **部署 3 个必须注意的坑**：
  1. 打包前必须先在 `cloud-match-server` 下跑 `npm run build`（以及 `new Function(LICENSE_ADMIN_JS / BROADCASTER_ADMIN_JS / LIBRARY_ADMIN_JS)` 检查嵌入脚本语法）；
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
- **后台删除选手防复活**：
  - `mutatePublicLibrary(..., 'delete')` 已允许删除承接过历史合并重定向的选手（自动清理悬空重定向并留存快照）；
  - 后台删除弹窗默认勾选 `purgeClients: true`，会为被删选手的所有名称写入 `player_library_rejected_additions (kind='player', client_delete=1)`，客户端同步时通过 `deletedAdditions` 彻底清除残留，旧投稿也无法再顶回。
- **前端内存缓存同步**：
  - `web前端/main.js` 在收到新版本 `savedDB` 时必须同步清理内存 `playerDB`（删除已移除的键、更新已有键），避免删掉的别名/ID 在本次运行中残留于弹窗或自动补全。

### 2.4 后台「24 小时同步记录」数据来源
- `sync_history` 有两条写入路径，改记录逻辑时不要只保留一条：
  - **同步一次**：客户端应用成功后通过 socket `sync:record` 上报（`syncType: 'once'`）；
  - **实时同步**：服务端 `sync:realtime:start` 成功建立关系且源端有快照时直接写入（`syncType: 'realtime'`）。历史版本漏了这条，导致后台「24小时记录」只有同步一次才会出现记录。
- 主播管理页 `/admin/broadcasters` 每 3 秒轮询 `/admin/api/broadcasters/state`，`history` 字段同时展示「实时同步」与「一次性拉取」；`recordSuccessfulSync` 自动只保留 24 小时内记录。

---

## 3. UI 风格与用户偏好约定

- **三大管理后台已全部统一视觉规范**（`license-admin-page.ts`、`broadcaster-admin-page.ts`、`library-admin-page.ts`）：
  - 深蓝配色（`#0b0f17` 底、`#111723` 面板、`#3b82f6` 主蓝）、`100vh` 锁定视口内部垂直滚动、左右底部齐平、基础字号 `13.5px`（等效原先 90% 缩放观感）、顶部三页互切导航。
  - **用词偏好**：主播管理页用 **「实时同步 / ⚡ 实时同步关系」**，不要写成「实时拓扑」。
  - **密钥管理页**：支持持久化主播分组/合并（`licenses.broadcaster_group_id` / `broadcaster_group_name`）、`+ 添入卡密`、组重命名、组统一权限、拆出防反弹（写入 `solo-<id>`）；展开合并组后每行必须显示该卡原本绑定的主播名称与备注。**合并组默认全部收起**（用户明确要求，不要自动展开第一个多卡组；曾因「集合为空就自动展开」导致唯一展开组收起后被立刻重新展开）。
  - **共享库管理台**：已由三栏改为「📚 公共库管理（默认宽屏双栏 + 标签卡片编辑 + 可切批量文本模式）」与「📋 审核工作台」双 Tab 切换；批量导入、变更记录与回滚、共用游戏 ID 查看、静默/清理规则均收进顶部弹窗；变更记录中直写操作人用青蓝徽章高亮主播名 + 紫色徽章高亮备注 + 绿/黄胶囊展示 `#ID` 与掩码密钥。
- **客户端密钥弹窗**：
  - `DNFGameCaptureDlg.cpp` 维护线程安全内存缓存 `DnfGetCachedLocalLicenseKey()`（写入/读取时更新，避免状态推送频繁读盘），通过本地 WebView `sync_state.authKey` 下发；
  - 点击右上角授权状态胶囊自动回填当前卡密但默认 `type="password"` 掩码隐藏（防直播误露），点右侧「显示/隐藏」才切明文（CSS 已隐藏 Edge 默认 `::-ms-reveal` 防重影）。
- **Git 清洁约定**：用户明确要求 Git 只保留源码、脚本和文档，**不要提交**二进制 `.exe`、`.sqlite`、临时文件或 `design/` 预览图。

---

## 4. 本次提交（2026-12-15）核心变更与验证摘要

- **SQLite 自动迁移新增列**（`cloud-match-server/src/db.ts`）：
  - `licenses`：`broadcaster_group_id TEXT`, `broadcaster_group_name TEXT`
  - `player_library_snapshots`：`diff_json TEXT NOT NULL DEFAULT '{}'`
- **已完成自动化测试（27 / 27 全通过）**：
  - 服务端集成测试 8 项（三后台 JS 语法、卡密分组与防反弹、全员同步标记、直写明细与归属人、版本乐观锁 `409 stale_revision`、删除带重定向选手+全员清理墓碑、快照回滚、权限隔离）；
  - 客户端 C++ 真实 `PlayerLibraryDatabase.cpp` + SQLite 同步测试 9 项（首次同步、共用游戏 ID、云端删别名/ID 保留本地 ID、本机删 ID 后遇云端升版本的三方合并、后台合并保留本地私藏 ID、后台拆开清洗 `groups`、墓碑清理、重名自动融合、严格覆盖）；
  - 四角色（管理员1 / 管理员2 / 审稿员 / 普通主播）真实服务端 + 真实 C++ 客户端并发冲突联调 6 项；
  - 前端 `uniqueAliasArray` 1:1 保留验证与线上 `18880/18881` 健康冒烟 4 项。
- **遗留可选待办**（用户尚未要求，按需提出即可）：
  - 后台 `/admin/library` 选手别名标签上可增加一键「✂️ 拆出为独立选手」按钮；
  - 准备对外发布新版客户端时，升级版本号并重新编译打包。

### 2026-12-15 管理后台补充修复
- **密钥管理页**：主播合并组默认全部收起，移除「首次自动展开第一个多卡组」逻辑（此前收起唯一展开组后集合为空，会被立即自动重新展开）。
- **24 小时同步记录**：`sync:realtime:start` 成功建立关系且有源快照时，服务端补写一条 `sync_history`（`sync_type='realtime'`）；同步一次仍由客户端 `sync:record` 写入。已用真实 socket.io 双设备集成测试验证（实时同步开始即产生记录、停止后保留、同步一次记录不受影响），并已部署到线上验证 `18880/18881` 健康检查通过。
