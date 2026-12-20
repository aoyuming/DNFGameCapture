# DNFGameCapture AI 交接手册（开发者内部细节与避坑指南）

> 本文档随每次重要 Git 提交同步更新，专门记录代码里看不出来或极易踩坑的环境约定、架构约束与近期改动，方便下一位 AI 快速接手，不走回头路。
>
> **最后更新**：2026-12-21（当前客户端版本：v6.1.4 / 分支 `codex/editable-seat-label-txt-prefix`）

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
  - 使用 `powershell -ExecutionPolicy Bypass -File scripts\package-production-client.ps1 -ClientVersion '6.1.4'` 生成 `C:\Users\BRO\source\repos\DNFGameCapture\x64\Release\update_v614.zip`（脚本会自动校验 EXE `FileVersion`、生产 OSS manifest、`web前端/` SHA256 与音频文件）。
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
- **后台与直写删除选手 / 别名 / 游戏 ID 防复活（v6.1.4 加固红线）**：
  - `mutatePublicLibrary(..., 'delete')` 已允许删除承接过历史合并重定向的选手（自动清理悬空重定向并留存快照）；后台删除弹窗默认勾选 `purgeClients: true`，写入 `kind='player', client_delete=1` 规则；
  - `PUT /admin/api/library/entities/:entityId`（`mutatePublicLibrary(..., 'replace')`）支持 `silenceRemoved`、`clientDeleteRemoved`、`cooldownDays` 参数；后台公共库编辑页保存时若检测到移除了别名或游戏 ID，会弹出 `#save-removed-dialog`（默认勾选静默 + 客户端清理 30 天），自动写入 `kind='alias'` 与 `kind='game_id'` 规则；
  - **客户端管理员直写删除 & 审核通过删除申请同样自动写清理规则**：`adminPublishPlayerLibrary` 删除游戏 ID / 别名 / 整位选手以及 `reviewAdminSubmissions` 批准 `deleteRequests` 时，均自动写入 30 天 `client_delete=1` 静默清理规则（自动跳过合并/拆分迁移的实体与别名；同一发布事务通过 `createRejectionRule(..., { skipRevisionBump: alreadyBumped })` 避免版本号跳号）；重新加回或回滚快照时 `revokeRestoredRejectionRules()` 会自动撤销对应规则；
  - **客户端严禁比分同步 / 场上旧配置回灌选手库**：一次同步（`cmd_cloud_sync_once`）与实时同步（`HandleCloudMatchRealtimeSnapshot`）不再调用 `QueueSyncedPlayerLibrary` 把远端场上旧 ID 倒灌进本地 `player_library.db`；`StartAliasDbAutoSyncAttempt` 与 `OnBnClickedApply` 统一用 `SaveAliasDB(false)`，`OnBnClickedQuickAdd` 仅写入本次手动新增的 ID；每次权威云端拉取后通过 `PruneActiveRosterAfterCloudLibraryPull`（非实时跟随状态下）同步清理 `m_players` / `players_config.txt` 里已被云端删除的过期 ID（同时完整保留本地自增 ID 与本地临时选手）。
- **前端内存缓存同步**：
  - `web前端/main.js` 在收到新版本 `savedDB` 时必须同步清理内存 `playerDB`（删除已移除的键、更新已有键），避免删掉的别名/ID 在本次运行中残留于弹窗或自动补全。

### 2.4 后台「24 小时同步记录」数据来源
- `sync_history` 有两条写入路径，改记录逻辑时不要只保留一条：
  - **同步一次**：客户端应用成功后通过 socket `sync:record` 上报（`syncType: 'once'`）；
  - **实时同步**：服务端 `sync:realtime:start` 成功建立关系且源端有快照时直接写入（`syncType: 'realtime'`）。历史版本漏了这条，导致后台「24小时记录」只有同步一次才会出现记录。
- 主播管理页 `/admin/broadcasters` 每 3 秒轮询 `/admin/api/broadcasters/state`，`history` 字段同时展示「实时同步」与「一次性拉取」；`recordSuccessfulSync` 自动只保留 24 小时内记录。

### 2.5 卡密独立名称（同电脑多卡不联动，2026-12-17）
- 每张卡密自己的名称保存于 `licenses.card_name`；后台 `/admin/licenses` 卡密行标题改读该字段（缺失时依次回退 `label`、`未命名卡密 #id`），备注与绑定设备仍在副行，合并组头仍显示组名/设备主播名。不要再把设备级 `memberships.broadcaster_name` 或 `broadcaster_license_links.broadcaster_name` 接回卡密行标题，否则同一电脑上的多张卡又会一起变名。
- 客户端点「修改主播名称」（socket `broadcaster:rename`）成功后，`socket.ts` 通过握手 `licenseDeviceId` + `auth_sessions` 最新活跃会话定位这台电脑当前激活的卡密，只更新该卡密的 `card_name`；兼容切换卡密后旧 socket 未重连的情况。设备级主播名与归属 link 仍按原逻辑更新（云端大厅/归属使用），与卡密独立名称分开管理。
- `db.ts` 首次新增 `card_name` 列时一次性回填现有卡密：优先该设备最新 `broadcaster_license_links` 的主播名，其次 `label`；**不要每次启动重跑回填或覆盖已保存的名称**。新建卡密初始 `card_name=''`（展示备注），由客户端改名写入。
- 现有内嵌 `LICENSE_ADMIN_JS` 的卡密行标题/搜索使用 `cardName`；平铺视图标题为「组名 · 卡密名」。组「重命名」只改 `broadcaster_group_name`，不改单卡 `card_name`。

---

## 3. UI 风格与用户偏好约定

- **五大管理后台（首页 / 密钥 / 主播 / 公共库 / 声音与 TTS）已统一为「温润暖纸（Warm Editorial）」风格（2026-12-20）**（共享外壳与视觉系统集中在 `admin-d2-theme.ts`）：
  - **配色与骨架**：暖米纸画布 `#f5f3ee` + 浅暖纸侧栏 `#faf8f4`（细暖边 `#e5dfd3`，替代旧深蓝黑侧栏 `#001529`）+ 纯白卡片 `#ffffff` + 次级暖象牙 `#f9f7f2` / 暖沙 `#f1ede4` + 琥珀金棕主色调 `#b45309`（柔和暖杏高亮 `#fef3c7` / 边框 `#fcd34d` / 深琥珀字 `#92400e`），与客户端暖纸金棕风格保持统一；保留各页 `100vh` 与内部滚动、基础字号 `13.5px`。
  - **视觉焦点红线（避免“一锅蓝”导致抓不到重点）**：未选中的列表名称（选手 / 主播 / 卡密 / 音色）、常规 KPI 静态数字、正文与游戏 ID 统一用**温润深炭黑 `#1c1917`**（副文与说明用清晰的暖石板灰 `#57534e` / `#78716c`，避免过浅发虚）；**仅当前选中行**亮暖杏底 `#fffbeb` + 3px 琥珀左竖条；语义状态保留清晰区分：在线/健康/首位主名用翠绿 `#15803d`，版本/职业标签用紫 `#6d28d9`，封禁/删除/红队用玫瑰红 `#be123c`，蓝队保留 `#1d4ed8`。
  - `D2_ADMIN_CSS` 由 `admin.ts` 追加到每个页面 CSS 之后（含 `/admin/tts`）；**纯改 UI 外观时不得改动各页内嵌 `*_ADMIN_JS` 业务逻辑和现有业务元素 ID**（功能类修复按对应业务规则执行）。
  - **用词偏好**：主播管理页用 **「实时同步 / ⚡ 实时同步关系」**，不要写成「实时拓扑」。
  - **密钥管理页**：支持持久化主播分组/合并（`licenses.broadcaster_group_id` / `broadcaster_group_name`）、`+ 添入卡密`、组重命名、组统一权限、拆出防反弹（写入 `solo-<id>`）；展开合并组后每行显示该卡自己的独立名称（`card_name`；现有卡迁移时以原本绑定的设备主播名做首次快照，之后由客户端单独改名，不随同电脑其他卡联动）、备注与绑定设备。组重命名只改组名，不改卡名。**合并组默认全部收起**（用户明确要求，不要自动展开第一个多卡组；曾因「集合为空就自动展开」导致唯一展开组收起后被立刻重新展开）。
  - **共享库管理台**：已由三栏改为「📚 公共库管理（默认宽屏双栏 + 标签卡片编辑 + 可切批量文本模式）」与「📋 审核工作台」双 Tab 切换；批量导入、变更记录与回滚、共用游戏 ID 查看、静默/清理规则均收进顶部弹窗；变更记录中直写操作人用青蓝徽章高亮主播名 + 紫色徽章高亮备注 + 绿/黄胶囊展示 `#ID` 与掩码密钥。
  - **声音管理台**（`/admin/voices` & `/admin/tts`）：统一为 4 宫格 KPI + 三 Tab 布局（`🎤 音色与固定台词` / `🎵 服务器音频库` / `⚡ 主播额度与预算`）；访问 `/admin/tts` 由 `admin.ts` 路由到 `buildVoiceAdminPage(token, 'tts')` 直接进入第 3 个 Tab（`tts-admin.ts` 仅保留 API 路由器 `createTtsAdminApi` 与旧导出兼容）；支持单实例播放/停止状态联动、28 句固定台词 5 分类与缺失筛选、拖拽上传 PCM WAV、D2 风格 `<dialog>` 弹窗（音色配置、生成任务日志、音频改名、14 天花费/全局审计、单卡额度/加额/审计）。
- **客户端密钥弹窗**：
  - `DNFGameCaptureDlg.cpp` 维护线程安全内存缓存 `DnfGetCachedLocalLicenseKey()`（写入/读取时更新，避免状态推送频繁读盘），通过本地 WebView `sync_state.authKey` 下发；
  - 点击右上角授权状态胶囊自动回填当前卡密但默认 `type="password"` 掩码隐藏（防直播误露），点右侧「显示/隐藏」才切明文（CSS 已隐藏 Edge 默认 `::-ms-reveal` 防重影）。
- **客户端右侧主播栏（2026-12-18 重做红线）**：
  - **正式用语**：界面文案统一使用「实时同步中 / 级联同步 / 主源 / 中转 / 跟随 / 双机同步中」，禁止使用「套娃」等口语；
  - **视觉焦点**：仅 `● 实时同步中`（红色加粗 + 呼吸点 + 无边框柔红计数胶囊）作唯一强焦点；`其他在线主播` 与 `击杀动态` 用 `11.5px` 柔和灰 + `2.5×11px` 细竖条，不加粗、不加黑轮廓、不加圆点；多主源组间仅用虚线分隔，不显示每组上方冗余「同步组 X」标签；
  - **双机合并**：局域网双机协同的两台机器在图谱和列表中均合并为同一节点/同一卡片（一行一名字 + 两行均带版本号），切勿再加回占用顶部空间的独立双机状态卡；
  - **动态外窗扩宽（绝不压缩左侧比分板）**：0~1 级侧栏 `280px`（`+0`）、2 级 `312px`（`+32`）、3 级及以上封顶 `428px`（`+148`），经 `cmd_set_broadcaster_sidebar_extra_width` → `CWebScoreDlg::SetBroadcasterSidebarExtraWidth`（上限夹紧 `160px`）等量扩宽主窗口；
  - **垂直高度预算（`syncBroadcasterVerticalBudget`）**：图谱紧贴自身内容高度（不拉出空点阵）；无其他独立在线主播时隐藏空区块让高度；多在线主播与图谱并存且紧张时优先保障图谱，「其他在线主播」按前 2 条卡片实测高度封顶并内部滚动；「离线主播」默认折叠且自然跟在列表最末尾（`.bm-offline-list` 必须保持 `overflow: visible; max-height: none`，避免在 `#broadcaster-list` 内形成嵌套滚动卡死滚轮）；「击杀动态」**有数据优先显示**（0 条收 1 行让 3 条空位、1 条显 1 条让 2 条空位、2 条显 2 条让 1 条空位、3+ 条显 3 条滚动，绝不可把已有击杀隐藏折叠）。
- **Git 清洁约定**：用户明确要求 Git 只保留源码、脚本和文档，**不要提交**二进制 `.exe`、`.sqlite`、临时文件或 `design/` 预览图。

---

## 4. 近期提交核心变更与验证摘要

- **双机协同断线自动转移云端实时跟随者（2026-12-21，纯服务端零升级生效）**：
  - **场景**：采集端与操作端处于局域网双机协同（`client:lan_peer`），第三方主播（如马区）实时同步其中一台时，若该台退出而双机对端仍在线，服务端自动把其所有实时跟随者平滑转移至在线对端（双向对称，两台皆退才断开）。
  - **服务端**（`cloud-match-server/src/sync-relations.ts`、`socket.ts`）：新增原子事务 `transferRealtimeSyncTarget`（含 32 跳多跳防环路检查与心跳刷新）；`socket.ts` 维护 2 分钟 TTL 的 `recentLanPeers` 双机短期记忆（解决局域网 TCP 比云端 WebSocket 早断几十毫秒的竞态）并按 4 级优先级查找在线对端（本端实时 `lanPeer` → 反向在线对端 `lanPeer` → 2 分钟 `recentLanPeers` → 唯一在线主播名兜底）；转移后先广播 `sync:relations_changed`（现有客户端 `DNFGameCaptureDlg.cpp` 会自动更新 `m_cloudRealtimeTargetDeviceId`，无需客户端升级），并仅在对端快照 `receivedAt >= 退出方快照 receivedAt` 时才立即补推 `sync:realtime_snapshot`（防止旧快照回退覆盖跟随者当前比分），同步写入 24 小时同步记录。
  - **验证与部署**：`npm run build` + 4 套后台 JS 语法校验 + 5 组真实 Socket.IO 多端集成测试（采集端退出转操作端、局域网先断竞态兜底、防旧快照回退、操作端退出反向转移与双退断开、防环路保护）全部通过；已部署至 `47.109.149.111`（备份 `/var/backups/dnf-cloud-match/upgrade-20261220T171014Z-UrEIhW`，`18880/18881` 健康检查 `{"ok":true}`，`socket.js` / `sync-relations.js` SHA256 与本地一致）。

- **五大管理后台「温润暖纸（Warm Editorial）」视觉重设计（2026-12-20，仅 UI 共享样式）**：
  - 参照 `design/dnf_admin_redesign.html` 的 `warm-editorial` 设计系统重写 `cloud-match-server/src/admin-d2-theme.ts`：浅暖纸侧栏 `#faf8f4` + 暖米纸画布 `#f5f3ee` + 琥珀金棕主色调 `#b45309` + 沉稳炭黑主内容 `#1c1917` + 唯一暖杏选中高亮与 3px 琥珀左竖条；未改动任何内嵌业务 JS 与元素 ID。
  - **验证与部署**：`npm run build` 与 4 套后台 JS `new Function` 语法校验通过；用线上只读库副本 + 无头 Edge 实测渲染全部 5 页（首页 / 密钥 / 主播 / 公共库 / 声音）并修正主播筛选 `.dir-chip.active` 覆盖细节；已部署至 `47.109.149.111`（备份 `/var/backups/dnf-cloud-match/upgrade-20261220T080708Z-Wa277y`，`18880/18881` 健康检查 `{"ok":true}`，线上 `admin-d2-theme.js` SHA256 与本地一致）。

- **防云端已删游戏 ID 复活（服务端 + 客户端双端闭环）+ 关联名称紧凑横排布局 + v6.1.4 发版（2026-12-19）**：
  - **根因**：(1) 一次同步 / 实时同步曾通过 `QueueSyncedPlayerLibrary` 将其他主播场上快照里的旧 ID 倒灌进本地 `player_library.db`，启动自动同步 `StartAliasDbAutoSyncAttempt` / `OnBnClickedApply` 的 `SaveAliasDB(true)` 又会把 `players_config.txt` 旧阵容回灌入库，三方合并误判为本机新增并在管理员直写时推回云端（如 `v206→v207` 复活 11 个旧 ID）；(2) 客户端管理员直写删除（`adminPublishPlayerLibrary`）与审核通过删除申请（`reviewAdminSubmissions`）未写入 `client_delete=1` 清理规则。
  - **服务端**（`library-admin-data.ts`、`library-rejection-rules.ts`）：管理员直写删除游戏 ID / 别名 / 选手及审核批准 `deleteRequests` 自动写入 30 天 `client_delete=1` 清理规则（合并/拆分迁移不误写）；`createRejectionRule` 新增 `skipRevisionBump` 消除同事务批量建规则导致的版本跳号；已部署至 `47.109.149.111`（备份 `/var/backups/dnf-cloud-match/upgrade-20261219T134757Z-mWgUDD`，`18880/18881` 健康检查通过），并将线上 `v207` 回滚至 `v206` 且为 11 个复活旧 ID 补齐 `client_delete=1` 清理规则（线上 `v219`，生效规则 38 条）。
  - **客户端**（`DNFGameCaptureDlg.{h,cpp}`、`web前端/{index.html, main.js, style.css}`）：切断一次同步/实时同步/启动自动同步/应用保存对选手库的旧阵容回灌；`OnBnClickedQuickAdd` 仅写入本次显式新增 ID；新增 `PruneActiveRosterAfterCloudLibraryPull` 在云端拉取后（非实时跟随状态下）同步清理 `m_players` 与 `players_config.txt` 中已被云端删除的旧 ID；「选手身份与游戏ID」弹窗「关联名称」改为紧凑横排折行拆分胶囊布局（`WEB_LAYOUT_VERSION = 20261219-6.1.4-1`）。
  - **验证**：6 项服务端单测 + 7 场景真实 C++ `PlayerLibraryDatabase` × 真实本地 `cloud-match-server` HTTP 全链路回归（覆盖管理员 A/B、普通主播 C、审核投稿 D、回滚撤销、实时跟随保护）+ 本机真实 `player_library.db` & `players_config.txt` 隔离副本直拉线上 `v219` 清理实测（大锤 `34→24`、冲哥 `12→11`、场上老王 `32→22`）全部通过；版本号升至 `6.1.4`（`6.1.4.0`），已生成并校验 `x64\Release\update_v614.zip`。

- **客户端右侧主播栏思维导图重构 + 局域网双机云端广播 + 动态扩宽（2026-12-18）**：
  - **服务端**（`cloud-match-server/src/unified.ts`、`socket.ts`）：新增向下兼容的无 ACK 事件 `client:lan_peer`（60 次/分窗口限流 + 变化去重），在 `buildUnifiedDirectory` 为在线主播附带 `lanPeer`（若对端同在线则自动补齐实时主播名与版本号，断线自动清空）。
  - **客户端 C++**（`KeyMappingLanService.{h,cpp}`、`CloudMatchClient.{h,cpp}`、`WebScoreDlg.{h,cpp}`、`DNFGameCaptureDlg.cpp`）：局域网双机握手（`hello`/`accepted`）额外交换可选 `cloudDeviceId` 与 `clientVersion` 并通过 `SetLanPeerStatus` 上报云端；新增 `SetBroadcasterSidebarExtraWidth` 接入 `GetReferenceClientWidth()`，按同步级数动态扩宽主窗口且不压缩左侧比分板。
  - **前端**（`web前端/{index.html, main.js, style.css}`，`WEB_LAYOUT_VERSION = 20261218-6.1.3-1`）：重做多主源多级级联思维导图（圆角正交树干分叉箭线、流动动画、自适应节点宽、悬停血缘高亮与详情浮层、`定位`/`全景图` 弹窗）、双机成对合并卡片、离线默认折叠无嵌套滚动、以及图谱优先 + 击杀有数据优先的动态垂直预算；覆盖全部 5 套主题，并同步至 `x64\Release\web前端\`。
  - **发版与验证**：版本号升至 `6.1.3`（`FileVersion 6.1.3.0`，已生成并通过 `package-production-client.ps1` 校验 `x64\Release\update_v613.zip`）；服务端 `npm run build`、4 套后台 JS `new Function` 语法检查与 `client:lan_peer` Socket.IO 集成测试全通过，已部署至 `47.109.149.111`（备份 `/var/backups/dnf-cloud-match/upgrade-20261217T175258Z-L8d4HT`，线上 `socket.js`/`unified.js` SHA256 与本地一致，`18880/18881` 健康检查通过）；纯正式前端无头 Edge 端到端与 0/1/2/5 条击杀 + 多在线主播垂直预算测试全通过。

- **管理后台重点信息强调色（2026-12-17，仅 UI）**：
  - 在 `admin-d2-theme.ts` 的 `D2_ADMIN_CSS` 新增「D2 重点信息层级」：实体名称/表格标题/选中态用深蓝 `#0958d9`（激活 `#003eb3`），版本标签用紫 `#531dab`（`#f9f0ff` 底、`#d3adf7` 边），页面/区块标题用深墨蓝 `#0b2e59`，无语义色的关键 KPI 数字用 `#0958d9`，首页四入口标题跟随金/蓝/绿/紫模块色；覆盖主播管理、密钥管理、公共库、声音、首页与 TTS 页。
  - 公共库顶栏状态里的版本拆为 `<span class="sync-version">版本 vXXX</span>` + 同步时间（`library-admin-page.ts` 仅在展示层用 `replaceChildren`，不改业务逻辑/元素 ID；其余内嵌 JS 未动）。
  - 本地用生产库快照 + 无头 Edge 核对：主播名/版本、密钥组名/卡密名、公共库选手名/版本、音色与 TTS 名称、首页入口标题的计算颜色均按规范生效，六页加载无 JS 异常；`npm run build` 与 4 套内嵌 JS `new Function` 检查通过。
  - 已部署到 `47.109.149.111`（备份：`/var/backups/dnf-cloud-match/upgrade-20261217T091346Z-YjLA2M`）；`18880/18881` 健康检查通过，线上关键 CSS/JS 资源均含对应强调规则。

- **卡密独立名称修复（2026-12-17，功能修复）**：
  - 根因：密钥管理页卡密行标题原本读取设备级主播名（`listLicenseDevices` 的 `broadcasterName`），同一电脑上的多张卡密共用同一设备广播身份，客户端改主播名后后台所有卡一起变；且原本没有按卡密保存名称。
  - 改动：`db.ts` 增加 `licenses.card_name` 并在首次升级时按旧显示名回填（2026-12-17 生产迁移 23/23 张卡密全部回填成功，`#1/#2/#3` 冻结为迁移前的 `老王-测试2`）；`license-store.ts` 新增 `getActiveLicenseIdForDevice` / `setLicenseCardName`；`socket.ts` 在 `broadcaster:rename` 成功后只更新当前激活卡密；`license-admin-page.ts` 卡密行标题改用 `cardName`，搜索支持卡名，平铺视图显示「组名 · 卡密名」。设备级主播名/归属逻辑保持不变。
  - 验证：socket 集成测试覆盖同电脑切卡后旧 socket 改名只更新新卡，以及重连后改名仍只更新当前卡；无头 Edge 用生产库快照实测卡密 #3 改独立名称后仅 #3 变化，`#1/#2` 保持原名，备注、搜索、平铺视图、无 JS 异常全部通过。
  - 已部署到 `47.109.149.111`（备份：`/var/backups/dnf-cloud-match/upgrade-20261217T081922Z-2P70nl`）；`18880/18881` 健康检查通过，`/admin` 与 `/admin/licenses` 相关资源返回 200，线上卡密行已使用新 JS。客户端切卡时本地主播名自动回填未改（可选，见待办）。

- **D2 墨蓝经典后台改版（2026-12-17，仅 UI 层）**：
  - 新增 `cloud-match-server/src/admin-d2-theme.ts`（`AdminD2Page`、`renderAdminD2Sidebar()`、`D2_ADMIN_CSS`）；管理首页、密钥、主播、公共库、声音与 TTS 页面统一为深蓝侧栏 + 面包屑顶栏 + 浅灰内容区 + 白卡片；`admin.ts` 在各页 CSS 之后追加共享样式。
  - 各页仅替换静态顶栏/外壳并映射配色；D2 改版当时未改动任何 `*_ADMIN_JS`（逐字节比对通过；后续卡密独立名称/重点色修复另见对应条目），原有静态业务元素 ID 全部保留；本地用生产库快照 + 无头 Edge/CDP 回归：页面加载、密钥组展开/收起、生成卡密弹窗、主播 24h 记录切换与维护弹窗、公共库审核工作台/变更记录弹窗、声音三个 Tab 与任务弹窗、首页入口链接全部通过，未捕获 JS 异常。
  - 已部署到 `47.109.149.111`；`/admin`、`/admin/licenses`、`/admin/broadcasters`、`/admin/library`、`/admin/voices`、`/admin/tts` 全部返回 200 且包含 `.d2-layout`，`18880/18881` 健康检查通过。

- **声音管理台重做 + 后台删别名/ID 静默清理（2026-12-16）**：
  - 声音管理台：`voice-admin-page.ts` 全面重构为 `100vh` 三 Tab 工作台（整合 `/admin/tts` 主播额度与预算；2026-12-17 起外观为 D2 浅色侧栏风格）；`admin-page.ts` 升级为四卡片管理首页；`admin.ts` 将 `/admin/tts` 接入新版页面；三大旧后台顶部补齐 `/admin/voices` 导航；
  - 公共库删别名/游戏 ID 写入静默规则：`library-admin.ts`、`library-admin-data.ts`、`library-admin-page.ts` 支持保存修改时对被移除的别名/游戏 ID 弹窗勾选写入 `kind='alias'` / `kind='game_id'` 静默与客户端清理规则；
  - 验证与部署：4 套管理页 JS `new Function` 语法检查全通过；4 组声音/TTS 端到端集成测试 + 4 项删别名/ID 静默规则专项测试全通过；已部署至 `47.109.149.111` 并验证 `18880/18881` 健康检查 `{"ok":true}`。
- **v6.1.2 同步与审核 6+2 项漏洞修复 + 客户端发版（2026-12-15）**：
  - 服务端：`v2-api.ts`（待审投稿增量存储防复活）、`library-admin-page.ts`（`isAddition` 排除带删除申请投稿）、`library-rejection-rules.ts` & `library-admin-data.ts`（回滚/恢复自动撤销冲突清理规则、部分通过清空 `delete_requests_json`、单条驳回与冲突合并保留待审删除申请）；已部署至 `47.109.149.111` 并验证 `18880/18881` 健康检查通过；
  - 客户端：`web前端/main.js`（3 个游戏 ID 改名/编辑入口自动登记旧 ID 删除申请）、`DNFGameCaptureDlg.cpp`（管理员直写跳过本地内容签名误拦并提示 `changed: false`）；版本号升至 `6.1.2`（`FileVersion 6.1.2.0`、`WEB_LAYOUT_VERSION 20261215-6.1.2-1`），已打包 `x64\Release\update_v612.zip`；
  - 自动化验证：10/10 专项集成测试全通过（涵盖先删 A 后审 B、管理员直写删 X 后审 Y、纯别名增量与去重、`isAddition` 过滤、回滚/重加自动撤规则、前端 3 处改名删除登记、管理员重复发布 `changed: false`、部分通过清空 `delete_requests_json`、单条驳回保留删除申请）。
- **SQLite 自动迁移列**（`cloud-match-server/src/db.ts`）：
  - `licenses`：`card_name TEXT NOT NULL DEFAULT ''`（首次新增时回填一次）、`broadcaster_group_id TEXT`、`broadcaster_group_name TEXT`
  - `player_library_snapshots`：`diff_json TEXT NOT NULL DEFAULT '{}'`
- **前期基线验证**：管理后台三页重构、三方合并同步、四角色并发冲突与实时同步历史记录（27/27 + 实时同步 socket 集成测试均已通过）。
- **遗留可选待办**（用户尚未要求，按需提出即可）：
  - 后台 `/admin/library` 选手别名标签上可增加一键「✂️ 拆出为独立选手」按钮；
  - 如需给分组管理接口补 `revision` / `requestId` 幂等锁，或将 `sync_state.authKey` 改为按需拉取，可后续排期。
  - 客户端切换卡密后自动回填/显示该卡已保存的 `card_name`（当前后台已按卡保存，客户端本地仍是单个主播名；如需要可在 v2 auth 响应带出该字段并在切卡/启动流程应用）。
  - 后台密钥页给单张卡密直接改名（目前由客户端「修改主播名称」写入 `card_name`；组「重命名」只改主播组名）。
