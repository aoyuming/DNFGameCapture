// ==========================================
// 1. 核心：WebView2 同步引擎
// ==========================================
let playerDB = {};
let savedDB = {};
let isSyncingFromServer = false;
let hasReceivedInitialData = false;
let bridgeAckReceived = false;
let bridgeMessageObserved = false;
let isMonitoring = false;
let isStartPending = false;
let isProMode = false;
let isKillDisplayWindowVisible = false;
let deathXAlgorithm = 0;
let deathPatchInstalled = false;
let outputSeatLabelToKillFile = false;
let preferLocalAliases = false;
// 红队后选时，红队的 4、5 选可改为“同选”（本机设置，C++ 保存并用于击杀.txt）。
let samePick45 = false;
let redPickMode = 'second';
let scoreboardTextStyles = {};
let killDisplaySettings = {};
let keyMappingSettings = null;
let selectedKeyMappingSlot = 0;
let keyMappingCaptureSlot = -1;
let keyMappingSyncTimer = null;
let keyMappingAdminPromptVisible = false;
let pendingTeamSyncSnapshot = null;
let cloudMatchState = null;
let cloudRoomFirstRun = false;
let cloudSelectedRoomId = '';
let cloudRoomChoosing = false;
let cloudRoomJoinTarget = null;
let cloudServerDraft = '';
let cloudNamePromptVisible = false;
let cloudNamePromptHandled = false;
let cloudLastNameErrorPrompt = '';
let cloudPreviewDeviceId = '';
let systemFonts = [];
let appearanceScope = 'scoreboard';
let activeScoreboardStyleKey = 'teamName';
let activeKillDisplayStyleKey = 'teamName';
let scoreboardStyleSyncTimer = null;
let killDisplaySettingsSyncTimer = null;
let recentEvents = [];
let matchHistory = { entries: [], cursor: 0, maxSteps: 30, canUndo: false, canRedo: false };
let isReviewPanelOpen = false;
let isOperationHistoryOpen = false;
let cxxConsoleLogs = [];
let isConsolePanelOpen = false;
let cloudRenameRequestPending = false;
let cloudRenameRequestedName = '';
let lastSentWebHeight = 0;
let webResizeTimer = null;
let draggedRow = null;
let isDbInitialized = false;
let isCloudDirectMode = false;
let cloudDirectToggleLock = false;
let aliasDbAutoSyncState = null;
let playerIdentityState = null;
let playerLibraryState = { loaded: false, ready: false, busy: false, storage: 'legacy', revision: 0, error: '' };
let hasPlayerLibraryBridge = false;
let playerIdentityRevisionKey = '';
let savedDBRevisionKey = '';
let librarySnapshotJob = null;
let identityGroupsByName = new Map();
let identityEntriesByName = new Map();
let identityMembers = [];
let identityCommandPending = null;
let identityRequestSerial = 0;
let identityLibraryNotice = '';
const identityEditorDrafts = new Map();
let identityDetailSignature = '';
let identitySuggestionResizeObserver = null;
const identityHandledResults = new Set();
let identitySelectedNames = new Set();
let identitySearchQuery = '';
let identityFocusedName = '';
let identityExpandedIdGroups = new Set();
let lastDirectAliasPayload = '';
let directAliasSyncTimer = null;
const cloudDirectPressedKeys = new Set();
// Web 端编辑游戏ID后，C++ 可能会立刻推回一次旧状态；这里短时间记录改名映射，避免旧游戏ID被同步回来。
let pendingAliasRenameRecords = [];
// 新选手首次绑定游戏ID时，弹窗会让输入框失焦；用这个标记避免 blur 提前同步空游戏ID状态。
let pendingAliasPromptActive = false;
let pendingAliasPromptName = '';
let pendingAliasPopoverName = '';
let pendingAliasPopoverInput = null;
let activeAliasPopoverInput = null;
let ignoreNextDocumentClickUntil = 0;
const WEB_LAYOUT_VERSION = '20261218-6.1.2-22';

const PENDING_DELETE_GAME_IDS_STORAGE_KEY = 'dnf_pending_delete_game_ids_v1';
let pendingDeleteGameIdRequests = [];
const myLibrarySubmissionsState = {
    loaded: false,
    loading: false,
    error: '',
    submissions: [],
};

function loadPendingDeleteRequests() {
    try {
        const raw = localStorage.getItem(PENDING_DELETE_GAME_IDS_STORAGE_KEY);
        if (!raw) { pendingDeleteGameIdRequests = []; return; }
        const parsed = JSON.parse(raw);
        pendingDeleteGameIdRequests = Array.isArray(parsed)
            ? parsed.filter(item => item && typeof item.playerName === 'string' && typeof item.gameId === 'string' && item.playerName.trim() && item.gameId.trim())
            : [];
    } catch (_) {
        pendingDeleteGameIdRequests = [];
    }
}
function savePendingDeleteRequests() {
    try {
        localStorage.setItem(PENDING_DELETE_GAME_IDS_STORAGE_KEY, JSON.stringify(pendingDeleteGameIdRequests));
    } catch (_) {}
}
function recordPendingGameIdDelete(playerName, gameId, entityId = '') {
    const cleanName = String(playerName || '').trim();
    const cleanId = String(gameId || '').trim();
    if (!cleanName || !cleanId) return;
    const normName = cleanName.toLowerCase();
    const normId = cleanId.toLowerCase();
    if (!pendingDeleteGameIdRequests.some(item => item.playerName.toLowerCase() === normName && item.gameId.toLowerCase() === normId)) {
        const entry = { playerName: cleanName, gameId: cleanId };
        if (entityId && typeof entityId === 'string' && entityId.trim()) entry.entityId = entityId.trim();
        pendingDeleteGameIdRequests.push(entry);
        savePendingDeleteRequests();
    }
    if (document.getElementById('submission-history-overlay')?.dataset.open === 'true') {
        renderSubmissionHistoryModal();
    }
}
function cancelPendingGameIdDelete(playerName, gameId) {
    const cleanId = String(gameId || '').trim().toLowerCase();
    if (!cleanId) return;
    const cleanName = String(playerName || '').trim().toLowerCase();
    const before = pendingDeleteGameIdRequests.length;
    pendingDeleteGameIdRequests = pendingDeleteGameIdRequests.filter(item => {
        if (item.gameId.toLowerCase() !== cleanId) return true;
        if (cleanName && item.playerName.toLowerCase() !== cleanName) return true;
        return false;
    });
    if (pendingDeleteGameIdRequests.length !== before) {
        savePendingDeleteRequests();
        if (document.getElementById('submission-history-overlay')?.dataset.open === 'true') {
            renderSubmissionHistoryModal();
        }
    }
}
function clearPendingDeleteRequests() {
    if (!pendingDeleteGameIdRequests.length) return;
    pendingDeleteGameIdRequests = [];
    savePendingDeleteRequests();
    if (document.getElementById('submission-history-overlay')?.dataset.open === 'true') {
        renderSubmissionHistoryModal();
    }
}
loadPendingDeleteRequests();

function requestMyLibrarySubmissions(silent = false) {
    if (!window.chrome?.webview) return;
    myLibrarySubmissionsState.loading = true;
    if (!silent) {
        myLibrarySubmissionsState.error = '';
        if (document.getElementById('submission-history-overlay')?.dataset.open === 'true') {
            renderSubmissionHistoryModal();
        }
    }
    window.chrome.webview.postMessage({ action: 'cmd_fetch_my_library_submissions' });
}

function updateSubmissionHistoryButtonBadge() {
    const btn = document.getElementById('btn-submission-history');
    if (!btn) return;
    const canPush = aliasDbAutoSyncState?.libraryAdmin === true || aliasDbAutoSyncState?.librarySubmitReview === true;
    btn.hidden = !canPush;
    const pendingCount = (myLibrarySubmissionsState.submissions || []).filter(s => s.status === 'pending').length;
    const localDelCount = pendingDeleteGameIdRequests.length;
    if (pendingCount > 0) {
        btn.textContent = `📋 我的提交记录（${pendingCount} 待审）`;
    } else if (localDelCount > 0) {
        btn.textContent = aliasDbAutoSyncState?.libraryAdmin
            ? `📋 我的发布记录（${localDelCount} 待删）`
            : `📋 我的提交记录（${localDelCount} 待删）`;
    } else {
        btn.textContent = aliasDbAutoSyncState?.libraryAdmin ? '📋 我的发布记录' : '📋 我的提交记录';
    }
}

function formatSubmissionTime(unixSec) {
    if (!unixSec || !Number.isFinite(Number(unixSec))) return '-';
    return new Date(Number(unixSec) * 1000).toLocaleString('zh-CN', { hour12: false });
}

function ensureSubmissionHistoryModal() {
    let overlay = document.getElementById('submission-history-overlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'submission-history-overlay';
    overlay.className = 'submission-history-overlay';
    overlay.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:2147483000', 'display:none',
        'align-items:center', 'justify-content:center',
        'background:rgba(8,12,20,0.62)', 'backdrop-filter:blur(4px)', 'padding:18px',
    ].join(';');
    overlay.innerHTML = `
        <div class="submission-history-dialog" role="dialog" aria-modal="true" aria-label="云端提交审核记录" style="width:min(680px,96vw);max-height:82vh;display:flex;flex-direction:column;background:#161b26;color:#e6edf3;border:1px solid rgba(255,255,255,0.12);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,0.48);overflow:hidden;font-family:inherit;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);">
                <div>
                    <div style="font-size:15px;font-weight:700;">📋 云端发布 / 提交记录</div>
                    <div id="submission-history-subtitle" style="font-size:12px;color:#94a3b8;margin-top:2px;">展示本机最近 25 次管理员直写发布（增删明细）及提交审核结果</div>
                </div>
                <div style="display:flex;gap:8px;align-items:center;">
                    <button type="button" id="btn-submission-history-refresh" style="padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#e6edf3;font-size:12px;cursor:pointer;">🔄 刷新</button>
                    <button type="button" id="btn-submission-history-close" style="padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:transparent;color:#cbd5e1;font-size:14px;cursor:pointer;">✕</button>
                </div>
            </div>
            <div id="submission-history-body" style="padding:14px 18px;overflow:auto;flex:1;display:flex;flex-direction:column;gap:10px;"></div>
        </div>`;
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeSubmissionHistoryModal();
    });
    document.body.appendChild(overlay);
    overlay.querySelector('#btn-submission-history-close')?.addEventListener('click', closeSubmissionHistoryModal);
    overlay.querySelector('#btn-submission-history-refresh')?.addEventListener('click', () => requestMyLibrarySubmissions(false));
    return overlay;
}

function closeSubmissionHistoryModal() {
    const overlay = document.getElementById('submission-history-overlay');
    if (!overlay) return;
    overlay.style.display = 'none';
    overlay.dataset.open = 'false';
}

function openSubmissionHistoryModal() {
    const overlay = ensureSubmissionHistoryModal();
    overlay.style.display = 'flex';
    overlay.dataset.open = 'true';
    renderSubmissionHistoryModal();
    requestMyLibrarySubmissions(false);
}

function renderSubmissionHistoryModal() {
    const overlay = ensureSubmissionHistoryModal();
    const body = overlay.querySelector('#submission-history-body');
    if (!body) return;
    const parts = [];

    if (pendingDeleteGameIdRequests.length) {
        const itemsHtml = pendingDeleteGameIdRequests
            .map(req => `<span style="display:inline-block;padding:2px 8px;margin:2px 4px 2px 0;border-radius:6px;background:rgba(248,113,113,0.16);color:#fecaca;font-size:12px;">${escapeHtml(req.playerName)} → ${escapeHtml(req.gameId)}</span>`)
            .join('');
        const delHint = aliasDbAutoSyncState?.libraryAdmin
            ? '点击「更多 → 发布到云端库（管理员）」后，这些删除将直接生效并写入下方发布记录。'
            : '点击「更多 → 提交云端审核」时，会一并提交给管理员审核删除。';
        parts.push(`
            <div style="padding:10px 12px;border-radius:10px;border:1px solid rgba(251,191,36,0.35);background:rgba(251,191,36,0.08);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                    <span style="font-size:12px;font-weight:700;color:#fde68a;">⏳ 本机待同步的游戏ID删除（${pendingDeleteGameIdRequests.length} 条）</span>
                    <button type="button" id="btn-clear-pending-deletes" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(251,191,36,0.4);background:transparent;color:#fde68a;font-size:11px;cursor:pointer;">清空待删清单</button>
                </div>
                <div>${itemsHtml}</div>
                <div style="font-size:11px;color:#cbd5e1;margin-top:6px;">${delHint}</div>
            </div>`);
    }

    if (myLibrarySubmissionsState.loading && !myLibrarySubmissionsState.loaded) {
        parts.push('<div style="padding:28px;text-align:center;color:#94a3b8;font-size:13px;">正在从服务器拉取发布与审核记录...</div>');
    } else if (myLibrarySubmissionsState.error) {
        parts.push(`<div style="padding:14px;border-radius:10px;background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.35);color:#fecaca;font-size:13px;">${escapeHtml(myLibrarySubmissionsState.error)}</div>`);
    } else if (!myLibrarySubmissionsState.submissions.length) {
        parts.push('<div style="padding:28px;text-align:center;color:#94a3b8;font-size:13px;">暂无发布或提交记录。管理员直写发布或提交云端审核后，可在此查看增加了哪些、删除了哪些明细。</div>');
    } else {
        for (const sub of myLibrarySubmissionsState.submissions) {
            const isDirect = !!(sub.isDirectPublish || sub.reviewReason === 'admin_direct_publish');
            const badgeStyle = isDirect
                ? 'background:rgba(59,130,246,0.2);color:#93c5fd;border:1px solid rgba(59,130,246,0.45);'
                : sub.status === 'approved'
                    ? 'background:rgba(34,197,94,0.18);color:#86efac;border:1px solid rgba(34,197,94,0.35);'
                    : sub.status === 'rejected'
                        ? 'background:rgba(239,68,68,0.18);color:#fca5a5;border:1px solid rgba(239,68,68,0.35);'
                        : 'background:rgba(245,158,11,0.18);color:#fcd34d;border:1px solid rgba(245,158,11,0.35);';
            const badgeText = isDirect
                ? `⚡ 管理员直写生效${sub.publishedRevision ? ' · v' + sub.publishedRevision : ''}`
                : (sub.status === 'approved' ? '✅ 已通过' : sub.status === 'rejected' ? '❌ 已驳回' : '⏳ 待审核');
            const detailLines = [];
            if (isDirect && sub.diff && typeof sub.diff === 'object') {
                const d = sub.diff;
                for (const p of (d.addedPlayers || [])) {
                    const gids = Array.isArray(p.gameIds) && p.gameIds.length ? `（${p.gameIds.map(escapeHtml).join('、')}）` : '';
                    detailLines.push(`<div style="font-size:12px;color:#86efac;margin-top:3px;">+ 新增选手「${escapeHtml(p.playerName)}」${gids}</div>`);
                }
                for (const r of (d.removedPlayers || [])) {
                    const gids = Array.isArray(r.gameIds) && r.gameIds.length ? `（原含 ${r.gameIds.length} 个ID：${r.gameIds.slice(0, 6).map(escapeHtml).join('、')}${r.gameIds.length > 6 ? ' 等' : ''}）` : '';
                    detailLines.push(`<div style="font-size:12px;color:#fca5a5;margin-top:3px;">− 删除选手「${escapeHtml(r.playerName)}」${gids}</div>`);
                }
                for (const u of (d.updatedPlayers || [])) {
                    if (Array.isArray(u.addedNames) && u.addedNames.length) {
                        detailLines.push(`<div style="font-size:12px;color:#86efac;margin-top:3px;">+ 选手「${escapeHtml(u.playerName)}」新增别名：${u.addedNames.map(escapeHtml).join('、')}</div>`);
                    }
                    if (Array.isArray(u.removedNames) && u.removedNames.length) {
                        detailLines.push(`<div style="font-size:12px;color:#fca5a5;margin-top:3px;">− 选手「${escapeHtml(u.playerName)}」删除别名：${u.removedNames.map(escapeHtml).join('、')}</div>`);
                    }
                    if (Array.isArray(u.addedGameIds) && u.addedGameIds.length) {
                        detailLines.push(`<div style="font-size:12px;color:#86efac;margin-top:3px;">+ 选手「${escapeHtml(u.playerName)}」新增游戏ID：${u.addedGameIds.map(escapeHtml).join('、')}</div>`);
                    }
                    if (Array.isArray(u.removedGameIds) && u.removedGameIds.length) {
                        detailLines.push(`<div style="font-size:12px;color:#fca5a5;margin-top:3px;">− 选手「${escapeHtml(u.playerName)}」删除游戏ID：${u.removedGameIds.map(escapeHtml).join('、')}</div>`);
                    }
                }
            } else {
                if (Array.isArray(sub.addedPreview) && sub.addedPreview.length) {
                    const addHtml = sub.addedPreview.map(ent => {
                        const ids = Array.isArray(ent.gameIds) && ent.gameIds.length ? `（${ent.gameIds.map(escapeHtml).join('、')}）` : '';
                        return `<div style="font-size:12px;color:#cbd5e1;margin-top:3px;">+ 选手「${escapeHtml(ent.playerName)}」${ids}</div>`;
                    }).join('');
                    detailLines.push(addHtml);
                }
                if (Array.isArray(sub.deleteRequests) && sub.deleteRequests.length) {
                    const delHtml = sub.deleteRequests.map(req =>
                        `<div style="font-size:12px;color:#fca5a5;margin-top:3px;">− 申请删除：选手「${escapeHtml(req.playerName)}」→ ${escapeHtml(req.gameId)}</div>`
                    ).join('');
                    detailLines.push(delHtml);
                }
            }
            const timeLine = isDirect
                ? `发布于 ${formatSubmissionTime(sub.createdAt)}`
                : `提交于 ${formatSubmissionTime(sub.createdAt)}${sub.reviewedAt ? ' · 审核于 ' + formatSubmissionTime(sub.reviewedAt) : ''}`;
            const noteHtml = (!isDirect && sub.reviewNote) ? `<div style="font-size:12px;color:#93c5fd;margin-top:6px;">审核说明：${escapeHtml(sub.reviewNote)}</div>` : '';
            parts.push(`
                <div style="padding:12px 14px;border-radius:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.09);">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <span style="font-weight:700;font-size:13px;">#${escapeHtml(String(sub.id))}</span>
                            <span style="padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;${badgeStyle}">${badgeText}</span>
                            <span style="font-size:12px;color:#e2e8f0;">${escapeHtml(sub.summary || '')}</span>
                        </div>
                        <span style="font-size:11px;color:#94a3b8;">${timeLine}</span>
                    </div>
                    ${detailLines.length ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed rgba(255,255,255,0.08);">${detailLines.join('')}</div>` : ''}
                    ${noteHtml}
                </div>`);
        }
    }

    body.innerHTML = parts.join('');
    body.querySelector('#btn-clear-pending-deletes')?.addEventListener('click', () => {
        clearPendingDeleteRequests();
        updateSubmissionHistoryButtonBadge();
    });
}
const ALIAS_POPOVER_OFFSET_X = 8;
const CLOUD_MATCH_WEB_THEMES = new Set([
    'dark-esports', 'frost-broadcast', 'black-gold', 'mist-blue', 'glacier-blue'
]);
// 亮色主题：名字 / 击杀数字需要按底色做对比度修正
const RD_LIGHT_THEMES = new Set(['frost-broadcast', 'glacier-blue']);
const KEY_MAPPING_SLOT_COUNT = 14;
const KEY_MAPPING_DEFAULT_LABELS = ['Q', 'W', 'E', 'R', 'T', 'Y', 'Ctrl', 'A', 'S', 'D', 'F', 'G', 'H', 'Alt'];
const KEY_MAPPING_DEFAULT_VKS = [81, 87, 69, 82, 84, 89, 17, 65, 83, 68, 70, 71, 72, 18];
let lastLayoutFitScale = 1;
let lastLayoutDiagSignature = '';
let layoutDiagnosticsTimer = null;
const randomToolState = {
    fixedIds: new Set(),
    fixedOrder: [],
    // 固定到哪一组：id → 组下标（0 起）；-1 = 只保证入选、组别随机
    fixedGroup: new Map(),
    lastResult: null,
    activeSuggestLine: -1
};
let pendingClearAllUntil = 0;
let autocompleteWorker = null;
let autocompleteWorkerFailed = false;
let autocompleteRequestSerial = 0;
let autocompleteNamesRevision = 0;
let autocompleteWorkerNamesRevision = -1;
const autocompletePendingRequests = new Map();
let autocompleteMainNamesCache = [];
let autocompleteMainNamesCacheDirty = true;

function invalidateAutocompleteNamesCache() {
    autocompleteMainNamesCacheDirty = true;
}

function canEditPlayerLibrary() {
    return playerLibraryState.ready && !playerLibraryState.busy && !librarySnapshotJob &&
        !identityCommandPending && !!playerIdentityState &&
        playerIdentityState.revision === playerLibraryState.revision;
}

function getPlayerLibraryResetBlockReason() {
    if (!canEditPlayerLibrary()) return playerLibraryState.error || '选手库正在加载或保存，请稍后重试。';
    if (aliasDbAutoSyncState?.inFlight || aliasDbAutoSyncState?.manualInFlight) {
        return '游戏ID库正在自动或手动同步，请等待同步结束后重试。';
    }
    if (cloudMatchState?.realtimeFollowing) return '正在实时跟随比赛，请先停止实时跟随后重试。';
    return '';
}

function applyRealtimeReadOnlyState() {
    const locked = cloudMatchState?.realtimeFollowing === true;
    document.body.classList.toggle('realtime-readonly', locked);
    const banner = document.getElementById('realtime-readonly-banner');
    if (banner) banner.hidden = !locked;

    document.querySelectorAll('.team-score-input, .name-input, .stat-kill, .stat-death, .stat-ak, .stat-streak').forEach(input => {
        input.disabled = locked;
        input.setAttribute('aria-disabled', String(locked));
    });
    // 翻转红蓝只改变本机显示方向，实时同步期间保持可用。
    const swapButton = document.getElementById('btn-swap');
    if (swapButton) {
        swapButton.disabled = false;
        swapButton.removeAttribute('aria-disabled');
    }
    document.querySelectorAll('#btn-reset, #btn-clear-teams, #btn-random-apply, .identity-link-button').forEach(button => {
        button.disabled = locked;
        button.setAttribute('aria-disabled', String(locked));
    });
    document.querySelectorAll('.seat-label-toggle').forEach(button => {
        button.disabled = locked || button.hidden;
        button.setAttribute('aria-disabled', String(locked));
    });
    document.querySelectorAll('.player-row').forEach(row => {
        row.draggable = false;
        row.classList.remove('dragging', 'drag-over', 'drag-source', 'drag-target');
    });
    document.querySelectorAll('.drag-handle').forEach(handle => {
        handle.setAttribute('aria-disabled', String(locked));
    });

    const monitor = document.querySelector('#btn-monitor');
    if (locked && monitor) {
        monitor.disabled = true;
        monitor.className = 'ctrl-btn btn-monitor-stop btn-monitor-disabled';
        monitor.innerHTML = '<span aria-hidden="true">&#9940;</span> 实时同步中';
        monitor.title = '正在实时同步其他主播，停止实时同步后才能编辑或运行本地 OCR。';
    }
    const undo = document.querySelector('#btn-match-history-undo');
    const redo = document.querySelector('#btn-match-history-redo');
    if (undo) undo.disabled = locked || !matchHistory.canUndo;
    if (redo) redo.disabled = locked || !matchHistory.canRedo;
    document.querySelectorAll('.operation-history-item').forEach(item => {
        item.setAttribute('aria-disabled', String(locked));
        item.tabIndex = locked ? -1 : 0;
    });
    document.querySelectorAll('.btn-review-undo').forEach(button => {
        if (locked) button.disabled = true;
    });

    const stopRealtime = document.getElementById('btn-broadcaster-stop-realtime');
    if (locked && stopRealtime) stopRealtime.disabled = false;
    if (locked) {
        document.querySelectorAll('.popover').forEach(popover => popover.classList.remove('active'));
        draggedRow = null;
        ctrlSwapState.active = false;
        ctrlSwapState.sourceRow = null;
        ctrlSwapState.targetRow = null;
    }
}

function updatePlayerLibraryControls() {
    const ready = canEditPlayerLibrary();
    const notice = document.getElementById('identity-library-status');
    const status = playerLibraryState.error || identityLibraryNotice ||
        (!(playerLibraryState.loaded || playerLibraryState.ready) || librarySnapshotJob ? '选手库加载中' :
            identityCommandPending?.action === 'cmd_identity_reset_local' ?
                '正在删除全部本地选手，停止监控并清空场上8个位置的名称、ID和个人战绩；队伍总分、最近战绩记录和云端库保持不变。' :
                playerLibraryState.busy || identityCommandPending ? '选手库保存中' : '本地选手库');
    if (notice && notice.textContent !== status) notice.textContent = status;
    const panel = document.getElementById('identity-overlay');
    panel?.setAttribute('aria-busy', String(!!librarySnapshotJob || playerLibraryState.busy || !!identityCommandPending));
    document.querySelectorAll('#btn-identity-merge, .identity-id-save, .identity-add-alias, .identity-delete-alias, .identity-name-edit, .identity-unmerge, .identity-game-id-edit, .identity-game-id-delete, .identity-game-id-add, .identity-suggestion-merge, .identity-suggestion-ignore, .identity-suggestion-ignore-all, .btn-edit-alias, .btn-perm-unbind, .add-alias-btn, .add-name-alias-btn, .edit-name-alias-btn, .delete-name-alias-btn, #btn-sync-alias-db, #btn-push-alias-db').forEach(button => {
        // aria-disabled keeps the focused save button in place during async commits.
        button.setAttribute('aria-disabled', String(!ready));
    });
    document.querySelectorAll('.identity-edit-ids, .identity-id-add, .identity-id-remove').forEach(button => {
        button.setAttribute('aria-disabled', String(!playerLibraryState.ready));
    });
    document.querySelectorAll('.identity-id-input').forEach(input => { input.readOnly = !playerLibraryState.ready; });
    const reset = document.getElementById('btn-reset-local-library');
    if (reset) {
        const reason = getPlayerLibraryResetBlockReason();
        reset.disabled = !!reason;
        reset.setAttribute('aria-disabled', String(!!reason));
        reset.title = reason || '删除全部本地选手，停止监控并清空场上8个位置的名称、ID和个人战绩；队伍总分、最近战绩记录和云端库保持不变';
    }
}

function receivePlayerLibraryState(data) {
    if (data.playerLibrary) {
        hasPlayerLibraryBridge = true;
        const state = data.playerLibrary;
        const revision = Number(state.revision || 0);
        if (revision < playerLibraryState.revision && state.storage === playerLibraryState.storage) return;
        playerLibraryState = {
            loaded: state.loaded === undefined ? !!state.ready : !!state.loaded,
            ready: !!state.ready, busy: !!state.busy,
            storage: state.storage === 'sqlite-v2' ? 'sqlite-v2' : 'legacy',
            revision, error: String(state.error || '')
        };
    } else if (!hasPlayerLibraryBridge && (data.playerIdentity || data.fullAliasDB || data.savedDB)) {
        playerLibraryState = { loaded: true, ready: true, busy: false, storage: 'legacy',
            revision: Number(data.playerIdentity?.revision || playerLibraryState.revision || 1), error: '' };
    }
    const key = `${playerLibraryState.storage}:${playerLibraryState.revision}`;
    const aliasMap = data.fullAliasDB || data.savedDB;
    const identity = data.playerIdentity;
    const needsIdentity = identity && Number(identity.revision || 0) === playerLibraryState.revision && key !== playerIdentityRevisionKey;
    const needsAliases = aliasMap && key !== savedDBRevisionKey;
    if (librarySnapshotJob && librarySnapshotJob.key !== key) librarySnapshotJob = null;
    const pending = librarySnapshotJob;
    if ((playerLibraryState.loaded || playerLibraryState.ready) && (needsIdentity || needsAliases) &&
        (!pending || (!pending.identity && needsIdentity) || (!pending.aliasMap && needsAliases))) {
        const job = { key, identity: needsIdentity ? identity : pending?.identity,
            aliasMap: needsAliases ? aliasMap : pending?.aliasMap };
        librarySnapshotJob = job;
        const work = preparePlayerLibrarySnapshot(job.identity, job.aliasMap);
        const advance = () => {
            if (librarySnapshotJob !== job) return;
            try {
                const start = performance.now();
                let next;
                do { next = work.next(); } while (!next.done && performance.now() - start < 6);
                if (!next.done) { setTimeout(advance, 0); return; }
                const snapshot = next.value;
                if (job.identity) {
                    playerIdentityState = snapshot.identity;
                    identityGroupsByName = snapshot.groupsByName;
                    identityEntriesByName = snapshot.entriesByName;
                    identityMembers = snapshot.members;
                    playerIdentityRevisionKey = key;
                }
                if (job.aliasMap) {
                    savedDB = snapshot.aliases;
                    savedDBRevisionKey = key;
                    // 同步清理内存中的 playerDB，防止云端删除的别名/游戏ID在本次运行中继续残留显示
                    for (const nameKey of Object.keys(playerDB)) {
                        if (Object.prototype.hasOwnProperty.call(savedDB, nameKey)) {
                            playerDB[nameKey] = [...savedDB[nameKey]];
                        } else {
                            delete playerDB[nameKey];
                        }
                    }
                }
                librarySnapshotJob = null;
                invalidateAutocompleteNamesCache();
                finishPlayerIdentityCommand();
                if (document.getElementById('identity-overlay')?.classList.contains('active')) renderPlayerIdentityPanel();
                const popover = document.querySelector('.alias-popover.active');
                const activeName = popover?.closest('.player-row')?.querySelector('.name-input')?.value.trim();
                if (activeName) renderAliasMenu(activeName, popover);
                updatePlayerLibraryControls();
                if (document.getElementById('btn-monitor')) updateStartButtonGuard();
            } catch (error) {
                librarySnapshotJob = null;
                playerLibraryState.error = String(error.message || error);
                updatePlayerLibraryControls();
            }
        };
        setTimeout(advance, 0);
    }
    if (data.libraryResult) handlePlayerLibraryResult(data.libraryResult, true);
    if (!librarySnapshotJob && finishPlayerIdentityCommand() &&
        document.getElementById('identity-overlay')?.classList.contains('active')) renderPlayerIdentityPanel();
    updatePlayerLibraryControls();
}

function* preparePlayerLibrarySnapshot(rawIdentity, aliasMap) {
    const identity = rawIdentity ? normalizePlayerIdentityState({ revision: rawIdentity.revision }) : playerIdentityState;
    const groupsByName = rawIdentity ? new Map() : identityGroupsByName;
    const entriesByName = rawIdentity ? new Map() : identityEntriesByName;
    const members = [];
    if (rawIdentity) {
        for (const raw of rawIdentity.groups || []) {
            const group = normalizePlayerIdentityState({ groups: [raw] }).groups[0];
            if (group) {
                identity.groups.push(group);
                for (const name of group.names) {
                    groupsByName.set(name, group);
                    members.push({ name, group, ids: group.ids });
                    yield;
                }
            }
            yield;
        }
        const standalone = [];
        for (const raw of rawIdentity.entries || []) {
            const name = String(raw?.name || '').trim();
            if (!name) continue;
            const group = groupsByName.get(name);
            const entry = group ? { name, ids: group.ids } :
                normalizePlayerIdentityState({ entries: [raw] }).entries[0];
            identity.entries.push(entry);
            entriesByName.set(name, entry);
            if (!group) {
                standalone.push({ ...entry, group: null });
            }
            yield;
        }
        standalone.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
        for (const entry of standalone) { members.push(entry); yield; }
        for (const match of rawIdentity.exactMatches || []) {
            identity.exactMatches.push(...normalizePlayerIdentityState({ exactMatches: [match] }).exactMatches);
            yield;
        }
        for (const suggestion of rawIdentity.overlapSuggestions || []) {
            if (!suggestion?.ignored) {
                identity.overlapSuggestions.push(...normalizePlayerIdentityState({ overlapSuggestions: [suggestion] }).overlapSuggestions);
            }
            yield;
        }
    }
    const aliases = Object.create(null);
    if (aliasMap) {
        for (const name in aliasMap) {
            const entity = groupsByName.get(name) || entriesByName.get(name);
            const raw = aliasMap[name];
            aliases[name] = entity ? entity.ids : uniqueAliasArray(Array.isArray(raw) ? raw :
                String(raw || '').split(/[()（）]/).filter(value => value.trim()));
            yield;
        }
    }
    return { identity, groupsByName, entriesByName, members, aliases };
}

function handlePlayerLibraryResult(result, fromState = false) {
    const requestId = result?.requestId;
    if (requestId != null) {
        const key = String(requestId);
        if (identityHandledResults.has(key)) return;
        identityHandledResults.add(key);
        if (identityHandledResults.size > 64) identityHandledResults.delete(identityHandledResults.values().next().value);
        if (!identityCommandPending || String(identityCommandPending.requestId) !== key) return;
    }
    const ok = result?.ok !== false && result?.success !== false && !result?.error;
    identityLibraryNotice = ok ? '' : String(result.error || result.message || '选手库保存失败');
    if (identityCommandPending) {
        if (!ok) {
            const reset = identityCommandPending.action === 'cmd_identity_reset_local' ||
                identityCommandPending.action === 'cmd_identity_create_player';
            identityCommandPending = null;
            if (reset) showAlert(escapeHtml(identityLibraryNotice));
        }
        else {
            identityCommandPending.confirmed = true;
            if (!fromState) window.chrome?.webview?.postMessage({ action: 'cmd_identity_refresh' });
        }
    }
    updatePlayerLibraryControls();
}

function finishPlayerIdentityCommand() {
    const pending = identityCommandPending;
    if (!pending?.confirmed || librarySnapshotJob || playerLibraryState.busy || !playerLibraryState.ready ||
        playerIdentityState?.revision !== playerLibraryState.revision) return;
    const selection = pending.selectionChange;
    const reset = pending.action === 'cmd_identity_reset_local';
    const created = pending.action === 'cmd_identity_create_player';
    if ((selection || reset || created) && playerIdentityState.revision <= pending.revision) return;
    if (reset) {
        identityLibraryNotice = '已删除全部本地选手，已停止监控并清空场上8个位置的名称、ID和个人战绩；队伍总分、最近战绩记录和云端库保持不变。';
        playerDB = {};
        invalidateAutocompleteNamesCache();
        identityEditorDrafts.clear();
        identitySelectedNames.clear();
        identityExpandedIdGroups.clear();
        identityFocusedName = '';
        identityDetailSignature = '';
    }
    if (selection) {
        const replacement = findIdentityEntryByName(selection.replacement) ? selection.replacement : '';
        if (replacement && identityFocusedName === selection.name) {
            identityFocusedName = replacement;
        } else if (!findIdentityEntryByName(identityFocusedName)) {
            identityFocusedName = replacement || selection.fallback?.find(findIdentityEntryByName) || identityMembers[0]?.name || '';
        }
        if (replacement) {
            if (identitySelectedNames.delete(selection.name)) identitySelectedNames.add(replacement);
        } else if (!findIdentityEntryByName(selection.name)) identitySelectedNames.delete(selection.name);
        identityDetailSignature = '';
    }
    const draft = identityEditorDrafts.get(pending.draftKey);
    if (draft && JSON.stringify(draft.values) === pending.draftValues) {
        identityEditorDrafts.delete(pending.draftKey);
        identityDetailSignature = '';
    } else if (draft) {
        draft.revision = playerIdentityState.revision;
    }
    identityCommandPending = null;
    if (created) setTimeout(() => triggerSync(), 0);
    return true;
}

function filterAutocompleteNames(names, query, showAll, activeNames) {
    const cleanQuery = String(query || '').trim();
    if (!showAll && !cleanQuery) return [];
    const active = new Set(activeNames || []);
    return (names || []).filter(name =>
        !active.has(name) && (!cleanQuery || name.includes(cleanQuery)));
}

function ensureAutocompleteWorker() {
    if (autocompleteWorker || autocompleteWorkerFailed || typeof Worker === 'undefined') return autocompleteWorker;
    try {
        autocompleteWorker = new Worker(`autocomplete-worker.js?v=${WEB_LAYOUT_VERSION}`);
        autocompleteWorker.onmessage = event => {
            const message = event?.data || {};
            if (message.type !== 'matches') return;
            const requestId = Number(message.requestId || 0);
            const pending = autocompletePendingRequests.get(requestId);
            if (!pending) return;
            autocompletePendingRequests.delete(requestId);
            pending.callback(Array.isArray(message.matches) ? message.matches : []);
        };
        autocompleteWorker.onerror = () => {
            autocompleteWorkerFailed = true;
            autocompleteWorker?.terminate?.();
            autocompleteWorker = null;
            for (const [requestId, pending] of autocompletePendingRequests) {
                autocompletePendingRequests.delete(requestId);
                pending.callback(filterAutocompleteNames(
                    pending.names, pending.query, pending.showAll, pending.activeNames));
            }
        };
    } catch (error) {
        autocompleteWorkerFailed = true;
        console.warn('[选手补全] Worker不可用，使用异步回退', error);
    }
    return autocompleteWorker;
}

function getLibraryMainNamesForAutocomplete() {
    if (autocompleteMainNamesCacheDirty) {
        const names = new Set([...Object.keys(savedDB || {}), ...identityEntriesByName.keys(), ...identityGroupsByName.keys(), ...Object.keys(playerDB || {})]);
        autocompleteMainNamesCache = Array.from(names)
            .map(name => String(name || '').trim())
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { sensitivity: 'accent' }));
        autocompleteMainNamesCacheDirty = false;
        ++autocompleteNamesRevision;
    }
    return autocompleteMainNamesCache;
}

function requestAutocompleteSuggestions(query, showAll, activeNames, callback) {
    const names = getLibraryMainNamesForAutocomplete();
    const requestId = ++autocompleteRequestSerial;
    const worker = ensureAutocompleteWorker();
    if (worker && autocompleteNamesRevision !== autocompleteWorkerNamesRevision) {
        autocompleteWorkerNamesRevision = autocompleteNamesRevision;
        worker.postMessage({ type: 'set-names', names, revision: autocompleteNamesRevision });
    }

    if (worker) {
        autocompletePendingRequests.set(requestId, {
            callback,
            names,
            query,
            showAll,
            activeNames
        });
        worker.postMessage({
            type: 'query',
            requestId,
            query,
            showAll,
            activeNames
        });
        return requestId;
    }

    setTimeout(() => callback(filterAutocompleteNames(names, query, showAll, activeNames)), 0);
    return requestId;
}

function applyWebTheme(value) {
    const theme = CLOUD_MATCH_WEB_THEMES.has(value) ? value : 'dark-esports';
    document.documentElement.dataset.theme = theme;
    const select = document.getElementById('web-theme-select');
    if (select && select.value !== theme) select.value = theme;
    if (typeof redrawBroadcasterMindmapArrows === 'function') {
        requestAnimationFrame(() => redrawBroadcasterMindmapArrows());
    }
    return theme;
}

function requestWebTheme(value) {
    const theme = applyWebTheme(value);
    window.chrome?.webview?.postMessage({ action: 'cmd_set_web_theme', theme });
    return theme;
}

applyWebTheme('dark-esports');

// Ctrl 选择互换模式状态（与所在行无关，模块级即可，但放在 createPlayerRow 外更好）
// 建议放在文件顶部全局区域，或至少在 createPlayerRow 外定义
let ctrlSwapState = {
    active: false,
    sourceRow: null,
    targetRow: null,
    currentIndex: -1
};

function normalizeAliasTextForCompare(s) {
    return (s || '').trim();
}

function getAliasDuplicateId(aliasName) {
    const clean = normalizeAliasTextForCompare(aliasName);
    if (!clean) return '';
    const halfSharp = clean.indexOf('#');
    const fullSharp = clean.indexOf('＃');
    let sharp = -1;
    if (halfSharp >= 0 && fullSharp >= 0) sharp = Math.min(halfSharp, fullSharp);
    else sharp = halfSharp >= 0 ? halfSharp : fullSharp;
    return (sharp >= 0 ? clean.slice(0, sharp) : clean).trim();
}

function sameAliasId(a, b) {
    const aa = getAliasDuplicateId(a);
    const bb = getAliasDuplicateId(b);
    return !!aa && !!bb && aa === bb;
}

function getAliasJobKey(aliasName) {
    const clean = normalizeAliasTextForCompare(aliasName);
    if (!clean) return '';
    const halfSharp = clean.indexOf('#');
    const fullSharp = clean.indexOf('＃');
    let sharp = -1;
    if (halfSharp >= 0 && fullSharp >= 0) sharp = Math.min(halfSharp, fullSharp);
    else sharp = halfSharp >= 0 ? halfSharp : fullSharp;
    return sharp >= 0 ? clean.slice(sharp + 1).trim() : '';
}

function aliasHasDeclaredJob(aliasName) {
    return !!getAliasJobKey(aliasName);
}

function positionMoreControlsMenu() {
    const menu = document.getElementById('more-controls-menu');
    const button = document.getElementById('btn-more-controls');
    if (!menu || !button) return;
    // .app-shell is scaled to fit the WebView. A fixed element inside that
    // transformed tree is positioned against the shell instead of the viewport.
    if (menu.parentElement !== document.body) document.body.appendChild(menu);
    const margin = 12;
    const gap = 8;
    const buttonRect = button.getBoundingClientRect();
    const menuWidth = Math.max(260, Math.min(520, window.innerWidth - margin * 2));
    const left = Math.max(margin, Math.min(buttonRect.right - menuWidth,
        window.innerWidth - margin - menuWidth));
    const availableAbove = Math.max(0, buttonRect.top - margin - gap);
    const availableBelow = Math.max(0, window.innerHeight - buttonRect.bottom - margin - gap);
    const openAbove = availableAbove >= availableBelow;
    const chosenSpace = openAbove ? availableAbove : availableBelow;
    const useViewportFallback = chosenSpace < 160;
    const moreMenuMaxHeight = useViewportFallback
        ? Math.max(80, window.innerHeight - margin * 2)
        : chosenSpace;
    menu.style.setProperty('--more-menu-left', `${left}px`);
    menu.style.setProperty('--more-menu-top', useViewportFallback
        ? `${margin}px` : (openAbove ? 'auto' : `${buttonRect.bottom + gap}px`));
    menu.style.setProperty('--more-menu-bottom', useViewportFallback
        ? 'auto' : (openAbove ? `${window.innerHeight - buttonRect.top + gap}px` : 'auto'));
    menu.style.setProperty('--more-menu-width', `${menuWidth}px`);
    menu.style.setProperty('--more-menu-max-height', `${moreMenuMaxHeight}px`);
    menu.dataset.placement = openAbove ? 'top' : 'bottom';
}

function setMoreControlsOpen(open) {
    const menu = document.getElementById('more-controls-menu');
    const button = document.getElementById('btn-more-controls');
    const panel = document.querySelector('.control-panel');
    if (!menu || !button) return;
    if (open) positionMoreControlsMenu();
    menu.classList.toggle('active', open);
    menu.setAttribute('aria-hidden', open ? 'false' : 'true');
    button.classList.toggle('active', open);
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    panel?.classList.toggle('more-controls-open', open);
}

function toggleMoreControlsMenu() {
    const menu = document.getElementById('more-controls-menu');
    setMoreControlsOpen(!menu?.classList.contains('active'));
}

function sameAliasStorageEntry(a, b) {
    const aa = normalizeAliasTextForCompare(a);
    const bb = normalizeAliasTextForCompare(b);
    if (!aa || !bb) return false;
    if (aa === bb) return true;
    if (!sameAliasId(aa, bb)) return false;
    const aj = getAliasJobKey(aa);
    const bj = getAliasJobKey(bb);
    if (aj || bj) return !!aj && !!bj && aj === bj;
    return true;
}

function aliasBlocksSamePlayerAlias(existingAlias, candidateAlias) {
    const existing = normalizeAliasTextForCompare(existingAlias);
    const candidate = normalizeAliasTextForCompare(candidateAlias);
    if (!existing || !candidate) return false;
    return sameAliasStorageEntry(existing, candidate);
}

function mergeAliasIntoArray(out, rawAlias) {
    const alias = normalizeAliasTextForCompare(rawAlias);
    if (!alias) return 'none';
    for (let i = 0; i < out.length; i++) {
        const existing = normalizeAliasTextForCompare(out[i]);
        if (!existing) continue;
        if (sameAliasStorageEntry(existing, alias)) {
            return 'none';
        }
    }
    out.push(alias);
    return 'added';
}

function findAliasByDuplicateId(arr, aliasName) {
    const targetId = getAliasDuplicateId(aliasName);
    if (!targetId) return '';
    return uniqueAliasArray(arr || []).find(alias => getAliasDuplicateId(alias) === targetId) || '';
}

function aliasArrayHasDuplicateId(arr, aliasName) {
    return !!findAliasByDuplicateId(arr, aliasName);
}

function findSamePlayerAliasBlock(arr, aliasName) {
    const clean = normalizeAliasTextForCompare(aliasName);
    if (!clean) return '';
    return uniqueAliasArray(arr || []).find(alias => aliasBlocksSamePlayerAlias(alias, clean)) || '';
}

function aliasArrayHasSamePlayerBlock(arr, aliasName) {
    return !!findSamePlayerAliasBlock(arr, aliasName);
}

function uniqueAliasArray(arr) {
    const out = [];
    (arr || []).forEach(item => {
        mergeAliasIntoArray(out, item);
    });
    return out;
}

function formatAliasArrayForCpp(arr) {
    return uniqueAliasArray(arr).map(alias => `(${alias})`).join('');
}

function normalizeAllAliasStores() {
    for (const key in playerDB) {
        playerDB[key] = uniqueAliasArray(playerDB[key]);
    }
    for (const key in savedDB) {
        savedDB[key] = uniqueAliasArray(savedDB[key]);
    }
    invalidateAutocompleteNamesCache();
}

function removeAliasFromArray(arr, aliasName) {
    const target = normalizeAliasTextForCompare(aliasName);
    return uniqueAliasArray((arr || []).filter(a => {
        const clean = normalizeAliasTextForCompare(a);
        return !target || !sameAliasStorageEntry(clean, target);
    }));
}

function applyPendingAliasRenamesToDb(dbObj) {
    const now = Date.now();
    pendingAliasRenameRecords = pendingAliasRenameRecords.filter(r => r && r.until > now);
    for (const r of pendingAliasRenameRecords) {
        if (!r.playerName || !dbObj[r.playerName]) continue;
        dbObj[r.playerName] = removeAliasFromArray(dbObj[r.playerName], r.oldAlias);
        const newAlias = normalizeAliasTextForCompare(r.newAlias);
        dbObj[r.playerName] = uniqueAliasArray(dbObj[r.playerName]);
        if (newAlias) mergeAliasIntoArray(dbObj[r.playerName], newAlias);
        dbObj[r.playerName] = uniqueAliasArray(dbObj[r.playerName]);
    }
}

function restorePendingAliasPopover() {
    if (!pendingAliasPopoverName) return false;

    let inputElem = pendingAliasPopoverInput;
    if (!inputElem || !document.contains(inputElem)) {
        inputElem = document.querySelector('.player-row.active-row .name-input');
    }
    if (!inputElem) return false;

    inputElem.value = pendingAliasPopoverName;
    inputElem.classList.remove('input-error');
    inputElem.removeAttribute('data-error-msg');
    return !!openAliasPopover(inputElem, pendingAliasPopoverName);
}

function clearPendingAliasPopoverLock() {
    pendingAliasPopoverName = '';
    pendingAliasPopoverInput = null;
    activeAliasPopoverInput = null;
}

function closeAliasPopovers() {
    document.querySelectorAll('.alias-popover').forEach(popElement => popElement.classList.remove('active'));
    clearPendingAliasPopoverLock();
}

function closeAliasPopoverForInput(inputElem) {
    const row = inputElem?.closest('.player-row');
    const aliasPopover = row?.querySelector('.alias-popover');
    if (aliasPopover) aliasPopover.classList.remove('active');
    if (!activeAliasPopoverInput || activeAliasPopoverInput === inputElem) clearPendingAliasPopoverLock();
}

function openAliasPopover(inputElem, playerName, options = {}) {
    const cleanName = String(playerName || '').trim();
    const row = inputElem?.closest('.player-row');
    if (!row || !cleanName) return null;

    const autoPopover = row.querySelector('.autocomplete-popover');
    const aliasPopover = row.querySelector('.alias-popover');
    if (!aliasPopover) return null;

    document.querySelectorAll('.alias-popover').forEach(popElement => {
        if (popElement !== aliasPopover) popElement.classList.remove('active');
    });
    document.querySelectorAll('.player-row').forEach(item => {
        if (item !== row) item.classList.remove('active-row');
    });

    if (autoPopover && !options.keepAutoPopover) autoPopover.classList.remove('active');
    row.classList.add('active-row');
    renderAliasMenu(cleanName, aliasPopover);
    aliasPopover.classList.add('active');

    activeAliasPopoverInput = inputElem;
    pendingAliasPopoverInput = inputElem;
    pendingAliasPopoverName = cleanName;

    scheduleAliasPopoverLayout(aliasPopover);
    return aliasPopover;
}

function alignAliasPopoverToAnchor(popElement) {
    const row = popElement?.closest('.player-row');
    // 游戏ID / 别名列表的左边对齐选手名称输入框的右边
    const nameInput = row?.querySelector('.name-wrapper .name-input');
    const parent = popElement?.offsetParent;
    if (nameInput && parent && nameInput.offsetWidth) {
        const parentRect = parent.getBoundingClientRect();
        const scale = parentRect.width / parent.offsetWidth || 1;
        const inputRight = nameInput.getBoundingClientRect().right;
        popElement.style.left = `${Math.round((inputRight - parentRect.left) / scale - parent.clientLeft)}px`;
        return;
    }
    const identityLink = row?.querySelector('.identity-link-button');
    const dragHandle = row?.querySelector('.drag-handle');
    if (!popElement || (!identityLink && !dragHandle)) return;

    const anchorLeft = identityLink
        ? identityLink.offsetLeft
        : dragHandle.offsetLeft + ALIAS_POPOVER_OFFSET_X;
    popElement.style.left = `${Math.round(anchorLeft)}px`;
}

function clampAliasPopoverToViewport(popElement) {
    if (!popElement || !popElement.classList.contains('active')) return;

    const margin = 8;
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth || 0;
    let viewportHeight = document.documentElement.clientHeight || window.innerHeight || 0;
    // A scaled scoreboard can extend past the shorter, overflow-hidden body.
    if (getComputedStyle(document.body).overflowY === 'hidden') {
        viewportHeight = Math.min(viewportHeight, document.body.getBoundingClientRect().bottom);
    }

    popElement.classList.remove('alias-fit-sm', 'alias-fit-xs');
    popElement.style.left = '';
    popElement.style.top = '';
    popElement.style.width = '';
    popElement.style.maxHeight = '';
    alignAliasPopoverToAnchor(popElement);

    let rect = popElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // The scoreboard can be scaled; viewport pixels must be converted to local CSS pixels.
    const scale = rect.width / popElement.offsetWidth || 1;
    const normalLeft = popElement.offsetLeft;
    const rightEdge = viewportWidth ? viewportWidth - margin : 0;
    const preferredMaxWidth = rect.width / scale;
    const minWidth = Math.min(420, preferredMaxWidth);
    const rightSpaceWidth = viewportWidth ? (rightEdge - rect.left) / scale : preferredMaxWidth;

    if (viewportWidth && rightSpaceWidth < preferredMaxWidth && rightSpaceWidth >= minWidth) {
        popElement.style.width = `${Math.floor(rightSpaceWidth)}px`;
        rect = popElement.getBoundingClientRect();
    }

    // 游戏ID与名称保持统一标准字号，不再根据文本长度自动缩小字体（超长时由 CSS 省略号与 title 提示展示）。
    rect = popElement.getBoundingClientRect();

    if (viewportWidth && rect.right > rightEdge) {
        let left = normalLeft - (rect.right - rightEdge) / scale;
        popElement.style.left = `${Math.round(left)}px`;
        rect = popElement.getBoundingClientRect();
    }

    if (viewportWidth && rect.left < margin) {
        let left = popElement.offsetLeft;
        left += (margin - rect.left) / scale;
        popElement.style.left = `${Math.round(left)}px`;
        rect = popElement.getBoundingClientRect();
    }

    if (viewportHeight) {
        const minimumHeight = Math.min(320 * scale, viewportHeight - margin * 2);
        const desiredTop = Math.max(margin, Math.min(rect.top, viewportHeight - margin - minimumHeight));
        popElement.style.top = `${popElement.offsetTop + (desiredTop - rect.top) / scale}px`;
        rect = popElement.getBoundingClientRect();
        const availableHeight = viewportHeight - margin - Math.max(margin, rect.top);
        popElement.style.maxHeight = `${Math.min(400, Math.max(0, Math.floor(availableHeight / scale)))}px`;
    }
}

function scheduleAliasPopoverLayout(popElement) {
    if (!popElement) return;
    const run = () => clampAliasPopoverToViewport(popElement);
    if (window.requestAnimationFrame) {
        window.requestAnimationFrame(run);
    } else {
        setTimeout(run, 0);
    }
}

function layoutActiveAliasPopovers() {
    document.querySelectorAll('.alias-popover.active').forEach(popElement => {
        scheduleAliasPopoverLayout(popElement);
    });
}

function getLayoutDiagnostics() {
    const shell = document.querySelector('.app-shell');
    const body = document.body;
    const html = document.documentElement;
    const previousScale = lastLayoutFitScale || 1;

    if (shell) shell.style.setProperty('--layout-fit-scale', '1');
    const shellRect = withDefaultScoreboardLayoutMeasurement(() =>
        shell ? shell.getBoundingClientRect() : { width: 0, height: 0 }
    );
    const viewportW = window.innerWidth || html.clientWidth || 0;
    const viewportH = window.innerHeight || html.clientHeight || 0;
    const bodyStyle = window.getComputedStyle(body);
    const padLeft = parseFloat(bodyStyle.paddingLeft) || 0;
    const padRight = parseFloat(bodyStyle.paddingRight) || 0;
    const padTop = parseFloat(bodyStyle.paddingTop) || 0;
    const padBottom = parseFloat(bodyStyle.paddingBottom) || 0;
    const usableW = Math.max(1, viewportW - padLeft - padRight);
    const usableH = Math.max(1, viewportH - padTop - padBottom);
    const naturalW = Math.ceil(shellRect.width || body.scrollWidth || 0);
    const naturalH = Math.ceil(shellRect.height || body.scrollHeight || 0);
    const widthScale = naturalW > usableW ? usableW / naturalW : 1;
    const fitScale = Math.max(0.5, Math.min(1, widthScale));

    if (shell) shell.style.setProperty('--layout-fit-scale', String(fitScale));
    lastLayoutFitScale = fitScale;

    return {
        layoutVersion: WEB_LAYOUT_VERSION,
        metaLayoutVersion: document.querySelector('meta[name="dnf-web-layout-version"]')?.content || '',
        href: location.href,
        innerWidth: viewportW,
        innerHeight: viewportH,
        devicePixelRatio: Number(window.devicePixelRatio || 1),
        bodyScrollWidth: body.scrollWidth,
        bodyScrollHeight: body.scrollHeight,
        htmlClientWidth: html.clientWidth,
        htmlClientHeight: html.clientHeight,
        appShellNaturalWidth: naturalW,
        appShellNaturalHeight: naturalH,
        usableWidth: Math.round(usableW),
        usableHeight: Math.round(usableH),
        fitScale,
        previousScale,
        appearanceOpen: isAppearancePanelOpen()
    };
}

function applyLayoutFitScale(sendDiag = false, reason = 'layout') {
    const diag = getLayoutDiagnostics();
    if (sendDiag && window.chrome?.webview) {
        const signature = [
            reason,
            diag.innerWidth,
            diag.bodyScrollWidth,
            diag.appShellNaturalWidth,
            diag.fitScale.toFixed(3),
            diag.devicePixelRatio
        ].join('|');
        if (signature !== lastLayoutDiagSignature) {
            lastLayoutDiagSignature = signature;
            window.chrome.webview.postMessage({
                action: 'web_layout_diagnostics',
                reason,
                data: diag
            });
        }
    }
    layoutActiveAliasPopovers();
    return diag;
}

function scheduleLayoutFit(sendDiag = false, reason = 'layout') {
    if (layoutDiagnosticsTimer) clearTimeout(layoutDiagnosticsTimer);
    layoutDiagnosticsTimer = setTimeout(() => {
        applyLayoutFitScale(sendDiag, reason);
    }, 50);
}

if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function (event) {
        try {
            const msg = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
            if (!bridgeMessageObserved && window.chrome?.webview) {
                bridgeMessageObserved = true;
                window.chrome.webview.postMessage({
                    action: 'web_bridge_received',
                    receivedAction: String(msg?.action || '')
                });
            }
            if (msg.action === 'web_bridge_ack') {
                bridgeAckReceived = true;
                console.info('[web bridge] C++ message channel acknowledged');
            }
            else if (msg.action === 'custom_voice_result') {
                window.SceneRulesUI?.voiceResult(msg);
            }
            else if (msg.action === 'scene_state') {
                try { window.SceneStateUI?.receive(msg.data); } catch (err) { console.warn('[scene state]', err); }
            }
            else if (msg.action === 'sync_state') {
                hasReceivedInitialData = true;

                // ========================================================
                // 🚨 核心修复：无条件服从 C++ 的场上活跃选手状态！
                // ========================================================
                if (msg.data.players) {
                    msg.data.players.forEach(p => {
                        // 如果这个选手正在场上（红蓝两队 8 个框里）
                        if (p.name && p.name.trim() !== '') {
                            // 直接用 C++ 传来的最新游戏ID列表，强行覆盖 Web 端的展示库！
                            // 这样 C++ 无论是加回来、还是在 C++ 里临时删掉，Web 端都能瞬间无缝同步！
                            // C++ 推回的场上游戏ID也要去重；否则 Web 添加一次后，旧同步/新同步叠加会显示多份。
                            if (!Object.prototype.hasOwnProperty.call(playerDB, p.name)) invalidateAutocompleteNamesCache();
                            playerDB[p.name] = uniqueAliasArray(p.aliases);
                        }
                    });
                }
                receivePlayerLibraryState(msg.data);
                applyStateFromServer(msg.data);
                try { window.SceneRulesUI?.receive(msg.data.sceneRules); window.SceneRulesUI?.receiveVoices(msg.data.customVoices); window.SceneRulesUI?.receiveTts?.(msg.data.ttsGen); } catch (err) { console.warn('[scene rules]', err); }
                scheduleLayoutFit(true, 'sync-state');

                if (!restorePendingAliasPopover()) {
                    let activeRowInput = document.querySelector('.player-row.active-row .name-input');
                    let aliasPopover = document.querySelector('.alias-popover.active');
                    if (activeRowInput && aliasPopover) {
                        let activeName = activeRowInput.value.trim();
                        if (activeName && playerDB[activeName]) {
                            openAliasPopover(activeRowInput, activeName);
                        }
                    }
                }
            }
            else if (msg.action === 'console_logs') {
                appendConsoleLogs(msg.logs || []);
            }
            else if (msg.action === 'web_zoom_calibrated') {
                scheduleLayoutFit(true, 'zoom-calibrated');
            }
            else if (msg.action === 'key_mapping_admin_required') {
                showKeyMappingAdminPrompt(msg.message);
            }
            else if (msg.action === 'team_sync_snapshot') {
                showTeamSyncSnapshot(msg.data);
            }
            else if (msg.action === 'team_sync_error') {
                pendingTeamSyncSnapshot = null;
                showAlert(msg.message);
            }
            else if (msg.action === 'match_history_error') {
                showAlert(msg.message || '比赛操作历史操作失败。');
            }
            else if (msg.action === 'cloud_broadcaster_prompt' || msg.action === 'cloud_room_prompt') {
                if (!cloudMatchState) cloudMatchState = normalizeCloudMatchState({ shouldPrompt: true });
                else cloudMatchState.shouldPrompt = true;
                setTimeout(() => promptForBroadcasterName(), 0);
            }
            else if (msg.action === 'identity_result' || msg.action === 'identity_error') {
                handlePlayerLibraryResult({ ...msg, ok: msg.action === 'identity_result',
                    error: msg.action === 'identity_error' ? String(msg.error || msg.message || '选手库保存失败') : msg.error });
            }
            else if (msg.action === 'alias_submit_cleared_deletes') {
                clearPendingDeleteRequests();
                updateSubmissionHistoryButtonBadge();
            }
            else if (msg.action === 'my_library_submissions') {
                myLibrarySubmissionsState.loading = false;
                myLibrarySubmissionsState.loaded = true;
                if (msg.ok && Array.isArray(msg.submissions)) {
                    myLibrarySubmissionsState.error = '';
                    myLibrarySubmissionsState.submissions = msg.submissions;
                } else {
                    myLibrarySubmissionsState.error = String(msg.error || '拉取提交记录失败');
                }
                updateSubmissionHistoryButtonBadge();
                if (document.getElementById('submission-history-overlay')?.dataset.open === 'true') {
                    renderSubmissionHistoryModal();
                }
            }
            else if (msg.action === 'alias_submit_result') {
                showAlert(msg.message);
                if (aliasDbAutoSyncState?.libraryAdmin && !String(msg.message || '').includes('失败') && !String(msg.message || '').includes('拦截')) {
                    clearPendingDeleteRequests();
                    updateSubmissionHistoryButtonBadge();
                }
                if (aliasDbAutoSyncState?.libraryAdmin || aliasDbAutoSyncState?.librarySubmitReview) {
                    requestMyLibrarySubmissions(true);
                }
            }
            else if (msg.action === 'auth_result' || msg.action === 'start_guard' || msg.action === 'patch_result' || msg.action === 'alias_sync_result' || msg.action === 'copy_window_clipboard_result' || msg.action === 'kill_obs_url_result' || msg.action === 'key_mapping_error') { showAlert(msg.message); }
            else if (msg.action === 'alias_direct_sync_result') {
                if (String(msg.message || '').includes('失败')) showAlert(msg.message);
                else console.info('[alias direct sync]', msg.message);
            }
        } catch (e) { console.error('解析 C++ 消息失败', e); }
    });

    let handshakeTimer = setInterval(() => {
        if (!hasReceivedInitialData) window.chrome.webview.postMessage({ action: "page_ready" });
        else clearInterval(handshakeTimer);
    }, 500);
}

function buildFormattedAliasDB() {
    const formattedDB = Object.create(null);
    const serializedIds = new Map();
    for (const key in savedDB) {
        const ids = findIdentityEntryByName(key)?.ids || savedDB[key];
        if (!serializedIds.has(ids)) serializedIds.set(ids, formatAliasArrayForCpp(ids));
        if (key && key.trim()) formattedDB[key] = serializedIds.get(ids);
    }
    return formattedDB;
}

function stableAliasDbPayload(dbObj) {
    const sorted = {};
    Object.keys(dbObj || {}).sort().forEach(key => {
        sorted[key] = dbObj[key];
    });
    return JSON.stringify(sorted);
}

function queueDirectAliasDbSync(formattedDB, force = false) {
    if (!isCloudDirectMode || !window.chrome?.webview || !canEditPlayerLibrary()) return;

    const payload = stableAliasDbPayload(formattedDB);
    if (!force && payload === lastDirectAliasPayload) return;
    lastDirectAliasPayload = payload;

    clearTimeout(directAliasSyncTimer);
    directAliasSyncTimer = setTimeout(() => {
        window.chrome.webview.postMessage({
            action: "cmd_direct_sync_alias_db",
            data: { fullAliasDB: formattedDB }
        });
    }, force ? 50 : 800);
}

function toggleCloudDirectMode() {
    if (!canEditPlayerLibrary()) return;
    isCloudDirectMode = !isCloudDirectMode;
    const fullAliasDB = buildFormattedAliasDB();

    if (isCloudDirectMode) {
        showAlert('管理员直写模式已开启。<br>当前游戏ID库会同步一次，之后你对游戏ID库的修改会直接写入云端公共库。');
        queueDirectAliasDbSync(fullAliasDB, true);
    } else {
        showAlert('管理员直写模式已关闭。');
        if (window.chrome?.webview) {
            window.chrome.webview.postMessage({ action: "cmd_set_alias_direct_mode", enabled: false });
        }
    }
}


function pushStateToServer(libraryEdit = null) {
    if (!window.chrome || !window.chrome.webview || isSyncingFromServer ||
        cloudMatchState?.realtimeFollowing === true) return;

    let activeNames = Array.from(document.querySelectorAll('.name-input'))
        .map(inp => inp.value.trim())
        .filter(name => name !== '');

    // Discard only inactive match overrides; library IDs are resolved lazily on re-entry.
    for (let name in playerDB) {
        if (!activeNames.includes(name)) {
            delete playerDB[name];
            invalidateAutocompleteNamesCache();
        }
    }
    // Permanent compatibility writes are explicit, never part of ordinary score updates.
    const formattedDB = libraryEdit && canEditPlayerLibrary() ?
        { ...buildFormattedAliasDB(), ...libraryEdit } : null;

    let state = {
        blueScore: parseInt(document.querySelector('#team-blue .team-score-input').value) || 0,
        redScore: parseInt(document.querySelector('#team-red .team-score-input').value) || 0,
        redPickMode,
        players: []
    };
    if (formattedDB) {
        state.fullAliasDB = formattedDB;
        state.playerLibraryRevision = playerLibraryState.revision;
    }

    document.querySelectorAll('#team-red .player-row').forEach(row => state.players.push(getRowData(row, 0)));
    document.querySelectorAll('#team-blue .player-row').forEach(row => state.players.push(getRowData(row, 1)));
    window.chrome.webview.postMessage({ action: "update_state", data: state });
    if (isCloudDirectMode && formattedDB) queueDirectAliasDbSync(formattedDB);
}

function getRowData(row, teamId) {
    let nameElem = row.querySelector('.name-input');
    let name = nameElem.value.trim();
    if (nameElem.classList.contains('input-error')) name = '';

    const aliases = name ? getCleanAliases(name) : [];

    return {
        team: teamId, name: name,
        kills: parseInt(row.querySelector('.stat-kill').value) || 0,
        deaths: parseInt(row.querySelector('.stat-death').value) || 0,
        akCount: parseInt(row.querySelector('.stat-ak').value) || 0,
        currentStreak: parseInt(row.querySelector('.stat-streak')?.value) || 0,
        aliases: name ? aliases : []
    };
}

const PICK_LABEL_SEQUENCES = {
    first: {
        red: ['x选', '1选', '4选', '6选'],
        blue: ['h选', '2选', '3选', '5选']
    },
    second: {
        red: ['h选', '2选', '4选', '5选'],
        blue: ['x选', '1选', '3选', '6选']
    }
};

function getSeatLabelInput(row) {
    return row?.querySelector('.seat-label-input') || row?.querySelector('.seat-number');
}

function getSeatLabelToggle(row) {
    return row?.querySelector('.seat-label-toggle');
}

function getTeamRows(teamId) {
    const selector = teamId === 0 ? '#team-red .player-row' : '#team-blue .player-row';
    return Array.from(document.querySelectorAll(selector));
}

function getSeatTeamId(row) {
    if (row?.closest('#team-red')) return 0;
    if (row?.closest('#team-blue')) return 1;
    return -1;
}

function getSeatRowIndex(row) {
    const teamId = getSeatTeamId(row);
    return teamId >= 0 ? getTeamRows(teamId).indexOf(row) : -1;
}

function normalizeRedPickMode(value) {
    return String(value || '').toLowerCase() === 'second' ? 'second' : 'first';
}

function cleanSeatLabel(value) {
    return String(value || '').replace(/[|\r\n]/g, '').trim().slice(0, 16);
}

function normalizePickChoice(value) {
    const raw = cleanSeatLabel(value).toLowerCase();
    if (!raw) return '';
    if (raw.startsWith('x') || raw.includes('先')) return 'x选';
    if (raw.startsWith('h') || raw.includes('后')) return 'h选';
    return '';
}

function displayPickChoiceLabel(value) {
    const normalized = normalizePickChoice(value);
    if (normalized === 'x选') return '先选';
    if (normalized === 'h选') return '后选';
    return value || '';
}

function getPickLabelsForTeam(teamId) {
    const mode = normalizeRedPickMode(redPickMode);
    const side = teamId === 0 ? 'red' : 'blue';
    const labels = PICK_LABEL_SEQUENCES[mode][side];
    if (samePick45 && mode === 'second' && side === 'red') {
        return labels.map(label => (label === '4选' || label === '5选') ? '同选' : label);
    }
    return labels;
}

function isSamePickSeatRow(row) {
    return !!row && getSeatTeamId(row) === 0 &&
        normalizeRedPickMode(redPickMode) === 'second' &&
        [2, 3].includes(getSeatRowIndex(row));
}

// 红队后选时，直接点击红队 4 选 / 5 选徽标即可在“4选、5选”和“同选”之间切换。
function updateSamePick45Toggle() {
    getTeamRows(0).forEach(row => {
        const input = getSeatLabelInput(row);
        if (!input) return;
        const toggleable = isSamePickSeatRow(row);
        input.classList.toggle('same-pick-toggleable', toggleable);
        input.title = toggleable
            ? (samePick45 ? '点击恢复为 4 选 / 5 选' : '点击把 4 选、5 选改为同选')
            : '按先后手自动生成';
    });
}

function setSamePick45(enabled) {
    if (cloudMatchState?.realtimeFollowing === true) return;
    if (normalizeRedPickMode(redPickMode) !== 'second') return;
    samePick45 = !!enabled;
    refreshPickLabels();
    window.chrome?.webview?.postMessage({ action: 'cmd_set_same_pick_45', enabled: samePick45 });
}

function getPickLabelForRow(row) {
    const teamId = getSeatTeamId(row);
    const idx = getSeatRowIndex(row);
    if (teamId < 0 || idx < 0) return '';
    return getPickLabelsForTeam(teamId)[idx] || '';
}

function getRedPickModeFromTeamChoice(teamId, choice) {
    const normalized = normalizePickChoice(choice);
    if (normalized === 'x选') return teamId === 0 ? 'first' : 'second';
    if (normalized === 'h选') return teamId === 0 ? 'second' : 'first';
    return redPickMode;
}

function refreshPickLabels() {
    [0, 1].forEach(teamId => {
        const rows = getTeamRows(teamId);
        const labels = getPickLabelsForTeam(teamId);
        rows.forEach((row, idx) => {
            const input = getSeatLabelInput(row);
            const toggle = getSeatLabelToggle(row);
            if (!input && !toggle) return;
            const isTop = idx === 0;
            const label = labels[idx] || '';
            if (input) {
                if ('value' in input) input.value = label;
                else input.textContent = label;
                input.readOnly = true;
                input.hidden = isTop;
                input.setAttribute('aria-readonly', 'true');
                input.tabIndex = -1;
                input.title = '按先后手自动生成';
            }
            if (toggle) {
                toggle.textContent = displayPickChoiceLabel(label);
                toggle.value = label;
                toggle.dataset.pickLabel = label;
                toggle.hidden = !isTop;
                toggle.disabled = !isTop;
                toggle.tabIndex = isTop ? 0 : -1;
                toggle.title = '点击切换先选 / 后选';
                toggle.setAttribute('aria-label', `当前${displayPickChoiceLabel(label)}，点击切换`);
            }
        });
    });
    updateSamePick45Toggle();
}

function postRedPickModeToServer() {
    if (window.chrome?.webview) {
        window.chrome.webview.postMessage({ action: 'cmd_set_red_pick_mode', mode: redPickMode });
    }
}

function setRedPickMode(mode, sync = false) {
    if (sync && cloudMatchState?.realtimeFollowing === true) {
        refreshPickLabels();
        return;
    }
    const next = normalizeRedPickMode(mode);
    const changed = redPickMode !== next;
    redPickMode = next;
    refreshPickLabels();
    if (sync && !isSyncingFromServer) {
        if (changed) postRedPickModeToServer();
        triggerSync();
    }
}

function setPickModeFromInput(row, value, sync = true) {
    const teamId = getSeatTeamId(row);
    if (teamId < 0) {
        refreshPickLabels();
        return;
    }
    setRedPickMode(getRedPickModeFromTeamChoice(teamId, value), sync);
}

function togglePickModeForRow(row, sync = true) {
    const current = normalizePickChoice(getPickLabelForRow(row));
    const next = current === 'x选' ? 'h选' : 'x选';
    setPickModeFromInput(row, next, sync);
}

function resetSeatLabelsToDefault() {
    setRedPickMode('second', false);
}

const SCOREBOARD_TEXT_STYLE_TYPES = [
    {
        key: 'teamName',
        cssKey: 'team-name',
        label: '队名',
        allowTeamColor: true,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 38, colorMode: 'team', color: '#ffffff', strokeColor: '#000000', strokeWidth: 0, glow: 8 }
    },
    {
        key: 'score',
        cssKey: 'score',
        label: '比分',
        allowTeamColor: true,
        defaults: { fontFamily: 'Arial Black', fontSize: 39, colorMode: 'team', color: '#ffffff', strokeColor: '#000000', strokeWidth: 0, glow: 12 }
    },
    {
        key: 'header',
        cssKey: 'header',
        label: '表头',
        allowTeamColor: false,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 22, colorMode: 'custom', color: '#8b8b9f', strokeColor: '#000000', strokeWidth: 0, glow: 0 }
    },
    {
        key: 'pickLabel',
        cssKey: 'pick-label',
        label: '选人顺序',
        allowTeamColor: false,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 18, colorMode: 'custom', color: '#a6b7bf', strokeColor: '#000000', strokeWidth: 1, glow: 0 }
    },
    {
        key: 'playerName',
        cssKey: 'player-name',
        label: '选手名',
        allowTeamColor: false,
        defaults: { fontFamily: 'Arial Black', fontSize: 22, colorMode: 'custom', color: '#ffffff', strokeColor: '#000000', strokeWidth: 1, glow: 2 }
    },
    {
        key: 'statNumber',
        cssKey: 'stat-number',
        label: '战绩数字',
        allowTeamColor: false,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 25, colorMode: 'custom', color: '#ffffff', strokeColor: '#000000', strokeWidth: 1, glow: 0 }
    }
];

const KILL_DISPLAY_LAYOUT_DEFAULTS = {
    showDeathNumber: 1,
    bgAlpha: 0,
    panelAlpha: 31,
    rowAlpha: 0,
    canvasPadding: 0,
    panelPadding: 14,
    teamGap: 0,
    rowGap: 0,
    rowHeight: 48,
    panelRadius: 0,
    rowRadius: 0,
    boardBorder: 0,
    shadow: 0,
    pickColumnWidth: 54,
    statColumnWidth: 61,
    akColumnWidth: 24,
    pageScale: 100,
    teamNameOffsetX: -9,
    teamNameOffsetY: -9,
    pickLabelOffsetX: -7,
    pickLabelOffsetY: 0,
    playerNameOffsetX: 0,
    playerNameOffsetY: 0,
    killNumberOffsetX: -7,
    killNumberOffsetY: 0,
    deathNumberOffsetX: -11,
    deathNumberOffsetY: 0,
    akMarkOffsetX: 2,
    akMarkOffsetY: 0,
    akCountBadgeOffsetX: 12,
    akCountBadgeOffsetY: -26,
    skin: 3, // 默认击杀展示风格：水墨国风（kill.js 中 KILL_DISPLAY_SKINS 的序号 3）
    bgImageRev: 0,
    bgImageScale: 100,
    bgImageX: 0,
    bgImageY: 0,
    bgImageOpacity: 100,
    fxEnabled: 1,
    fxFullscreen: 0,
    fxFullscreenScale: 100,
    fxFullscreenTipOff: 0,
    // 特效管理面板
    fxTextOn: 1, fxKillOn: 1,
    fxEvtDouble: 1, fxEvtTriple: 1, fxEvtFirst: 1, fxEvtShutdown: 1, fxEvtRevenge: 1, fxEvtAk: 1, fxEvtVictory: 1,
    fxTextDelay: 0, fxTextIn: 0, fxTextMs: 3500,
    fxKillDelay: 0, fxKillIn: 0, fxKillMs: 3500,
    fxFsDelay: 0, fxFsIn: 0, fxFsMs: 3500,
    // 语音播报：开关（默认不播放，勾选后才播放）+ 音色序号（音色列表由 C++ 下发 state.killVoices）
    fxVoiceOn: 0, fxVoice: 0,
    // 台词套：0 = 跟随展示风格；1..9 = 指定某个风格的台词（双杀！/ 双斩 / Double! …）
    fxVoiceStyle: 0
};

// 由击杀展示窗口右上角「界面风格」面板维护的字段：主窗口不编辑，但保存时必须原样保留。
const KILL_DISPLAY_LAYOUT_PASSTHROUGH_FIELDS = [
    { key: 'skin', min: 0, max: 8 },
    { key: 'bgImageRev', min: 0, max: 2147483647 },
    { key: 'bgImageScale', min: 10, max: 400 },
    { key: 'bgImageX', min: -3000, max: 3000 },
    { key: 'bgImageY', min: -3000, max: 3000 },
    { key: 'bgImageOpacity', min: 0, max: 100 },
    { key: 'fxEnabled', min: 0, max: 1 },
    { key: 'fxFullscreen', min: 0, max: 1 },
    { key: 'fxFullscreenScale', min: 50, max: 200 },
    { key: 'fxFullscreenTipOff', min: 0, max: 1 },
    { key: 'fxTextOn', min: 0, max: 1 },
    { key: 'fxKillOn', min: 0, max: 1 },
    { key: 'fxEvtDouble', min: 0, max: 1 },
    { key: 'fxEvtTriple', min: 0, max: 1 },
    { key: 'fxEvtFirst', min: 0, max: 1 },
    { key: 'fxEvtShutdown', min: 0, max: 1 },
    { key: 'fxEvtRevenge', min: 0, max: 1 },
    { key: 'fxEvtAk', min: 0, max: 1 },
    { key: 'fxEvtVictory', min: 0, max: 1 },
    { key: 'fxTextDelay', min: 0, max: 5000 },
    { key: 'fxTextIn', min: 0, max: 2000 },
    { key: 'fxTextMs', min: 1000, max: 10000 },
    { key: 'fxKillDelay', min: 0, max: 5000 },
    { key: 'fxKillIn', min: 0, max: 2000 },
    { key: 'fxKillMs', min: 1000, max: 10000 },
    { key: 'fxFsDelay', min: 0, max: 5000 },
    { key: 'fxFsIn', min: 0, max: 2000 },
    { key: 'fxFsMs', min: 1000, max: 10000 },
    { key: 'fxVoiceOn', min: 0, max: 1 },
    { key: 'fxVoice', min: 0, max: 65535 },
    { key: 'fxVoiceStyle', min: 0, max: 9 }
];

const KILL_DISPLAY_LAYOUT_FIELDS = [
    { key: 'bgAlpha', label: '背景透明度', min: 0, max: 100, unit: '%' },
    { key: 'panelAlpha', label: '面板透明度', min: 0, max: 100, unit: '%' },
    { key: 'rowAlpha', label: '行背景透明度', min: 0, max: 100, unit: '%' },
    { key: 'canvasPadding', label: '整体留边', min: 0, max: 40, unit: 'px' },
    { key: 'panelPadding', label: '面板内边距', min: 0, max: 40, unit: 'px' },
    { key: 'teamGap', label: '队伍间距', min: 0, max: 40, unit: 'px' },
    { key: 'rowGap', label: '行距', min: 0, max: 20, unit: 'px' },
    { key: 'rowHeight', label: '行高', min: 32, max: 90, unit: 'px' },
    { key: 'panelRadius', label: '面板圆角', min: 0, max: 28, unit: 'px' },
    { key: 'rowRadius', label: '行圆角', min: 0, max: 22, unit: 'px' },
    { key: 'boardBorder', label: '边框宽度', min: 0, max: 6, unit: 'px' },
    { key: 'shadow', label: '整体阴影', min: 0, max: 48, unit: 'px' },
    { key: 'pickColumnWidth', label: '选人列宽', min: 36, max: 110, unit: 'px' },
    { key: 'statColumnWidth', label: '战绩列宽', min: 28, max: 90, unit: 'px' },
    { key: 'akColumnWidth', label: 'AK列宽', min: 24, max: 80, unit: 'px' },
    { key: 'pageScale', label: '整体缩放', min: 60, max: 180, unit: '%' },
    { key: 'teamNameOffsetX', label: '队名横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'teamNameOffsetY', label: '队名纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'pickLabelOffsetX', label: '选人横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'pickLabelOffsetY', label: '选人纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'playerNameOffsetX', label: '选手横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'playerNameOffsetY', label: '选手纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'killNumberOffsetX', label: '杀横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'killNumberOffsetY', label: '杀纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'deathNumberOffsetX', label: '死横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'deathNumberOffsetY', label: '死纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'akMarkOffsetX', label: 'AK横移', min: -180, max: 180, unit: 'px', hidden: true },
    { key: 'akMarkOffsetY', label: 'AK纵移', min: -120, max: 120, unit: 'px', hidden: true },
    { key: 'akCountBadgeOffsetX', label: 'AK次数横移', min: -80, max: 80, unit: 'px', hidden: true },
    { key: 'akCountBadgeOffsetY', label: 'AK次数纵移', min: -80, max: 80, unit: 'px', hidden: true }
];
const KILL_HORIZONTAL_ONLY_OFFSET_Y_KEYS = [
    'pickLabelOffsetY',
    'playerNameOffsetY',
    'killNumberOffsetY',
    'deathNumberOffsetY',
    'akMarkOffsetY'
];

const KILL_DISPLAY_TEXT_STYLE_TYPES = [
    {
        key: 'teamName',
        cssKey: 'team-name',
        label: '队名',
        allowTeamColor: true,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 54, colorMode: 'team', color: '#ffffff', strokeColor: '#000000', strokeWidth: 4, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'score',
        cssKey: 'score',
        label: '比分',
        allowTeamColor: true,
        defaults: { fontFamily: 'Arial Black', fontSize: 70, colorMode: 'team', color: '#ffffff', strokeColor: '#000000', strokeWidth: 3, glow: 2, letterSpacing: 0 }
    },
    {
        key: 'header',
        cssKey: 'header',
        label: '表头',
        allowTeamColor: false,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 31, colorMode: 'custom', color: '#b9ab8f', strokeColor: '#000000', strokeWidth: 2, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'pickLabel',
        cssKey: 'pick-label',
        label: '选人顺序',
        allowTeamColor: false,
        defaults: { fontFamily: 'Arial Black', fontSize: 27, colorMode: 'custom', color: '#c8a86a', strokeColor: '#000000', strokeWidth: 3, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'playerName',
        cssKey: 'player-name',
        label: '选手名',
        allowTeamColor: false,
        defaults: { fontFamily: 'Arial', fontSize: 43, colorMode: 'custom', color: '#f2ead8', strokeColor: '#000000', strokeWidth: 5, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'killNumber',
        cssKey: 'kill-number',
        label: '杀',
        allowTeamColor: false,
        defaults: { fontFamily: 'FZXS24', fontSize: 50, colorMode: 'custom', color: '#f2ead8', strokeColor: '#000000', strokeWidth: 4, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'deathNumber',
        cssKey: 'death-number',
        label: '死',
        allowTeamColor: false,
        defaults: { fontFamily: 'FZXS24', fontSize: 50, colorMode: 'custom', color: '#9c9486', strokeColor: '#000000', strokeWidth: 4, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'akMark',
        cssKey: 'ak-mark',
        label: 'AK标记',
        allowTeamColor: false,
        defaults: { fontFamily: 'FZXS24', fontSize: 40, colorMode: 'custom', color: '#e0473a', strokeColor: '#000000', strokeWidth: 3, glow: 0, letterSpacing: 0 }
    },
    {
        key: 'akCountBadge',
        cssKey: 'ak-count',
        label: 'AK次数',
        allowTeamColor: false,
        defaults: { fontFamily: 'Microsoft YaHei', fontSize: 30, colorMode: 'custom', color: '#e0473a', strokeColor: '#000000', strokeWidth: 1, glow: 0, letterSpacing: 0 }
    }
];

function getScoreboardStyleType(key) {
    return SCOREBOARD_TEXT_STYLE_TYPES.find(t => t.key === key) || SCOREBOARD_TEXT_STYLE_TYPES[0];
}

function getKillDisplayStyleType(key) {
    return KILL_DISPLAY_TEXT_STYLE_TYPES.find(t => t.key === key) || KILL_DISPLAY_TEXT_STYLE_TYPES[0];
}

function getCurrentAppearanceStyleTypes() {
    return appearanceScope === 'kill' ? KILL_DISPLAY_TEXT_STYLE_TYPES : SCOREBOARD_TEXT_STYLE_TYPES;
}

function getCurrentAppearanceStyleType(key) {
    return appearanceScope === 'kill' ? getKillDisplayStyleType(key) : getScoreboardStyleType(key);
}

function getCurrentAppearanceStyleKey() {
    return appearanceScope === 'kill' ? activeKillDisplayStyleKey : activeScoreboardStyleKey;
}

function setCurrentAppearanceStyleKey(key) {
    if (appearanceScope === 'kill') activeKillDisplayStyleKey = key;
    else activeScoreboardStyleKey = key;
}

function getCurrentAppearanceStyles() {
    return appearanceScope === 'kill' ? (killDisplaySettings.textStyles || {}) : scoreboardTextStyles;
}

function cloneScoreboardStyle(style) {
    return { ...style };
}

function clampNumber(value, min, max, fallback) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function normalizeHexColor(value, fallback = '#ffffff') {
    let raw = String(value || '').trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(raw)) {
        raw = `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
    }
    return /^#[0-9a-f]{6}$/.test(raw) ? raw : fallback;
}

function hexToRgbParts(hex) {
    const color = normalizeHexColor(hex, '#ffffff');
    return [
        Number.parseInt(color.slice(1, 3), 16),
        Number.parseInt(color.slice(3, 5), 16),
        Number.parseInt(color.slice(5, 7), 16)
    ].join(', ');
}

function cleanFontFamilyName(value, fallback = 'Microsoft YaHei') {
    const cleaned = String(value || '')
        .replace(/["'\\\r\n]/g, '')
        .trim()
        .slice(0, 80);
    return cleaned || fallback;
}

function cssFontFamily(value) {
    const font = cleanFontFamilyName(value);
    return `"${font}", "Microsoft YaHei", sans-serif`;
}

function getDefaultScoreboardTextStyles() {
    return SCOREBOARD_TEXT_STYLE_TYPES.reduce((acc, type) => {
        acc[type.key] = cloneScoreboardStyle(type.defaults);
        return acc;
    }, {});
}

function normalizeScoreboardTextStyle(key, value = {}) {
    const type = getScoreboardStyleType(key);
    const defaults = type.defaults;
    const style = value && typeof value === 'object' ? value : {};
    const requestedColorMode = String(style.colorMode || defaults.colorMode);
    const colorMode = type.allowTeamColor && requestedColorMode === 'team' ? 'team' : 'custom';
    return {
        fontFamily: cleanFontFamilyName(style.fontFamily, defaults.fontFamily),
        fontSize: clampNumber(style.fontSize, 10, 48, defaults.fontSize),
        colorMode: type.allowTeamColor ? (requestedColorMode === 'custom' ? 'custom' : colorMode) : 'custom',
        color: normalizeHexColor(style.color, defaults.color),
        strokeColor: normalizeHexColor(style.strokeColor, defaults.strokeColor),
        strokeWidth: clampNumber(style.strokeWidth, 0, 4, defaults.strokeWidth),
        glow: clampNumber(style.glow, 0, 24, defaults.glow)
    };
}

function normalizeScoreboardTextStyles(styles = {}) {
    const normalized = {};
    SCOREBOARD_TEXT_STYLE_TYPES.forEach(type => {
        normalized[type.key] = normalizeScoreboardTextStyle(type.key, styles?.[type.key]);
    });
    return normalized;
}

function getDefaultKillDisplayLayout() {
    return { ...KILL_DISPLAY_LAYOUT_DEFAULTS };
}

function getDefaultKillDisplayTextStyles() {
    return KILL_DISPLAY_TEXT_STYLE_TYPES.reduce((acc, type) => {
        acc[type.key] = cloneScoreboardStyle(type.defaults);
        return acc;
    }, {});
}

function getDefaultKillDisplaySettings() {
    return {
        obsUrl: 'http://127.0.0.1:18777/kill.html',
        layout: getDefaultKillDisplayLayout(),
        textStyles: getDefaultKillDisplayTextStyles()
    };
}

function normalizeKillDisplayLayout(layout = {}) {
    const normalized = {};
    KILL_DISPLAY_LAYOUT_FIELDS.forEach(field => {
        normalized[field.key] = KILL_HORIZONTAL_ONLY_OFFSET_Y_KEYS.includes(field.key)
            ? 0
            : clampNumber(layout?.[field.key], field.min, field.max, KILL_DISPLAY_LAYOUT_DEFAULTS[field.key]);
    });
    normalized.showDeathNumber = clampNumber(layout?.showDeathNumber, 0, 1, KILL_DISPLAY_LAYOUT_DEFAULTS.showDeathNumber) ? 1 : 0;
    KILL_DISPLAY_LAYOUT_PASSTHROUGH_FIELDS.forEach(field => {
        normalized[field.key] = clampNumber(layout?.[field.key], field.min, field.max, KILL_DISPLAY_LAYOUT_DEFAULTS[field.key]);
    });
    return normalized;
}

function normalizeKillDisplayTextStyle(key, value = {}) {
    const type = getKillDisplayStyleType(key);
    const defaults = type.defaults;
    const style = value && typeof value === 'object' ? value : {};
    const requestedColorMode = String(style.colorMode || defaults.colorMode);
    return {
        fontFamily: cleanFontFamilyName(style.fontFamily, defaults.fontFamily),
        fontSize: clampNumber(style.fontSize, 10, 76, defaults.fontSize),
        colorMode: type.allowTeamColor ? (requestedColorMode === 'custom' ? 'custom' : 'team') : 'custom',
        color: normalizeHexColor(style.color, defaults.color),
        strokeColor: normalizeHexColor(style.strokeColor, defaults.strokeColor),
        strokeWidth: clampNumber(style.strokeWidth, 0, 8, defaults.strokeWidth),
        glow: clampNumber(style.glow, 0, 36, defaults.glow),
        letterSpacing: clampNumber(style.letterSpacing, -4, 16, defaults.letterSpacing || 0)
    };
}

function normalizeKillDisplayTextStyles(styles = {}) {
    const normalized = {};
    KILL_DISPLAY_TEXT_STYLE_TYPES.forEach(type => {
        const legacyStatStyle = (type.key === 'killNumber' || type.key === 'deathNumber') ? styles?.statNumber : null;
        normalized[type.key] = normalizeKillDisplayTextStyle(type.key, styles?.[type.key] || legacyStatStyle);
    });
    return normalized;
}

function normalizeKillDisplaySettings(settings = {}) {
    const defaults = getDefaultKillDisplaySettings();
    return {
        obsUrl: String(settings?.obsUrl || defaults.obsUrl),
        layout: normalizeKillDisplayLayout(settings?.layout || defaults.layout),
        textStyles: normalizeKillDisplayTextStyles(settings?.textStyles || defaults.textStyles)
    };
}

function applyKillDisplaySettings(settings = killDisplaySettings) {
    killDisplaySettings = normalizeKillDisplaySettings(settings);
    syncMainShowDeathToggle();
    syncMainFxFullscreenToggle();
}

function syncMainFxFullscreenToggle() {
    renderFxManager();
}

const KILL_FX_FULLSCREEN_TIP = '此特效为击杀全屏特效，需要单独开一个游戏进程捕获放到DNF上一层然后覆盖到全屏';

function setKillDisplayFxFullscreen(enabled, tipOff = false) {
    killDisplaySettings = normalizeKillDisplaySettings(killDisplaySettings);
    const layout = killDisplaySettings.layout;
    const nextValue = enabled ? 1 : 0;
    const nextTipOff = tipOff ? 1 : (layout.fxFullscreenTipOff === 1 ? 1 : 0);
    if (layout.fxFullscreen === nextValue && layout.fxFullscreenTipOff === nextTipOff) {
        syncMainFxFullscreenToggle();
        return;
    }
    layout.fxFullscreen = nextValue;
    layout.fxFullscreenTipOff = nextTipOff;
    applyKillDisplaySettings(killDisplaySettings);
    queueKillDisplaySettingsSync();
}

function onMainFxFullscreenToggleChange(input) {
    if (!input.checked) {
        setKillDisplayFxFullscreen(false);
        return;
    }
    if (normalizeKillDisplayLayout(killDisplaySettings.layout).fxFullscreenTipOff === 1) {
        setKillDisplayFxFullscreen(true);
        return;
    }
    input.checked = false; // 确认前先不开启
    const html = `<div class="kill-fx-tip">${KILL_FX_FULLSCREEN_TIP}</div>`
        + '<label class="kill-fx-tip-noremind" style="display:inline-flex;align-items:center;gap:6px;margin-top:12px;cursor:pointer;font-size:13px;">'
        + '<input type="checkbox" id="kill-fx-tip-noremind"><span>不再提示</span></label>';
    showConfirm(html, (ok) => {
        const noRemind = !!document.getElementById('kill-fx-tip-noremind')?.checked;
        if (ok) {
            setKillDisplayFxFullscreen(true, noRemind);
        } else {
            syncMainFxFullscreenToggle();
        }
    }, { okText: '知道了，开启', cancelText: '取消' });
}

/* ================= 特效管理面板（主界面「主播工具」按钮） =================
 * 所有设置都保存在 killDisplaySettings.layout（config.ini [KillDisplay]），
 * 击杀展示窗口与全屏特效窗口收到同步后立即生效。 */
const FX_MANAGER_KEYS = [
    'fxEnabled', 'fxTextOn', 'fxKillOn', 'fxFullscreen',
    'fxEvtDouble', 'fxEvtTriple', 'fxEvtFirst', 'fxEvtShutdown', 'fxEvtRevenge', 'fxEvtAk', 'fxEvtVictory',
    'fxTextDelay', 'fxTextIn', 'fxTextMs', 'fxKillDelay', 'fxKillIn', 'fxKillMs',
    'fxFsDelay', 'fxFsIn', 'fxFsMs', 'fxFullscreenScale',
    'fxVoiceOn', 'fxVoice', 'fxVoiceStyle'
];
// 云端音色列表由 C++ 缓存并下发；未连接前仅显示自动与本机离线语音。
let killVoices = [
    { index: 0, id: 'auto', label: '默认（LOL音效播报）' },
    { index: 5, id: 'windows', label: 'Windows 系统语音（离线）' }
];
let streamerToolsTab = 'display';

function renderFxVoiceOptions(layout) {
    const select = document.getElementById('fxm-voice-select');
    if (!select) return;
    const signature = killVoices.map(v => `${v.index}:${v.label}`).join('|');
    if (select.dataset.signature !== signature) {
        select.innerHTML = '';
        killVoices.forEach(v => {
            const option = document.createElement('option');
            option.value = String(v.index);
            option.textContent = v.label;
            select.appendChild(option);
        });
        select.dataset.signature = signature;
    }
    const current = killVoices.some(v => v.index === layout.fxVoice) ? layout.fxVoice : (killVoices[0]?.index ?? 0);
    if (document.activeElement !== select) select.value = String(current);
    const style = document.getElementById('fxm-voice-style');
    if (style && document.activeElement !== style) style.value = String(layout.fxVoiceStyle || 0);
    const preview = document.getElementById('fxm-preview-voice');
    if (preview && preview.dataset.signature !== signature) {
        const previous = preview.value;
        preview.replaceChildren(new Option('跟随播报音色', '-1'));
        killVoices.forEach(v => preview.add(new Option(v.label, String(v.index))));
        preview.value = killVoices.some(v => String(v.index) === previous) ? previous : '-1';
        preview.dataset.signature = signature;
    }
}

function selectStreamerToolsTab(tab, focus = false) {
    if (!['display', 'effects', 'voice', 'rules', 'scene'].includes(tab)) return;
    streamerToolsTab = tab;
    document.querySelectorAll('[data-streamer-tab]').forEach(button => {
        const active = button.dataset.streamerTab === tab;
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
        if (active && focus) button.focus();
    });
    document.querySelectorAll('[data-streamer-pane]').forEach(pane => { pane.hidden = pane.dataset.streamerPane !== tab; });
    const reset = document.getElementById('btn-fx-manager-reset');
    if (reset) reset.hidden = tab === 'display' || tab === 'rules' || tab === 'scene';
    if (tab === 'scene') window.SceneStateUI?.refresh();
}

function getVoicePreviewSelection(layout) {
    const ui = Number(document.getElementById('fxm-preview-skin')?.value ?? -1);
    const selectedVoice = Number(document.getElementById('fxm-preview-voice')?.value ?? -1);
    const styleSkin = layout.fxVoiceStyle >= 1 && layout.fxVoiceStyle <= 9 ? layout.fxVoiceStyle - 1 : layout.skin;
    const skin = Number.isInteger(ui) && ui >= 0 && ui <= 8 ? ui : styleSkin;
    const voice = killVoices.some(v => v.index === selectedVoice) ? selectedVoice : layout.fxVoice;
    const candidate = document.getElementById('fxm-preview-event')?.value;
    const event = ['double', 'triple', 'first', 'shutdown', 'revenge', 'ak', 'victory'].includes(candidate) ? candidate : 'victory';
    return { skin, voice, event };
}

function formatFxManagerValue(key, value) {
    if (/Ms$/.test(key)) return `${(value / 1000).toFixed(1)} 秒`;
    if (/In$/.test(key)) return value > 0 ? `${(value / 1000).toFixed(2)} 秒` : '默认';
    if (/Delay$/.test(key)) return value > 0 ? `${(value / 1000).toFixed(2)} 秒` : '立即';
    if (key === 'fxFullscreenScale') return `${value}%`;
    return String(value);
}

function renderFxManager() {
    const panel = document.getElementById('fx-manager-overlay');
    if (!panel) return;
    const layout = normalizeKillDisplayLayout(killDisplaySettings.layout);
    panel.querySelectorAll('[data-fx-toggle]').forEach(input => {
        input.checked = layout[input.dataset.fxToggle] !== 0;
    });
    const fs = document.getElementById('fxm-fullscreen');
    if (fs) fs.checked = layout.fxFullscreen === 1;
    panel.querySelectorAll('[data-fx-range]').forEach(input => {
        const key = input.dataset.fxRange;
        if (document.activeElement !== input) input.value = String(layout[key]);
        const out = panel.querySelector(`[data-fx-out="${key}"]`);
        if (out) out.textContent = formatFxManagerValue(key, layout[key]);
    });
    const master = layout.fxEnabled !== 0;
    panel.classList.toggle('fxm-all-off', !master);
    const cardState = {
        text: layout.fxTextOn !== 0,
        kill: layout.fxKillOn !== 0 && layout.fxFullscreen !== 1,
        fs: layout.fxFullscreen === 1
    };
    panel.querySelectorAll('[data-fx-card]').forEach(card => {
        card.classList.toggle('is-off', !master || !cardState[card.dataset.fxCard]);
    });
    const handoff = document.getElementById('fxm-kill-handoff');
    if (handoff) handoff.hidden = layout.fxFullscreen !== 1;
    renderFxVoiceOptions(layout);
    document.getElementById('fxm-voice')?.classList.toggle('is-off', !master || layout.fxVoiceOn !== 1);
    const voiceTest = document.getElementById('btn-fx-voice-test');
    if (voiceTest) {
        voiceTest.disabled = !master || layout.fxVoiceOn !== 1;
        voiceTest.title = voiceTest.disabled ? '请先勾选语音播报并开启特效' : '优先播放本地缓存，缺失时从服务器下载；不调用付费 API';
    }
    const hint = document.getElementById('streamer-preview-hint');
    if (hint) hint.textContent = !master ? '全部特效已关闭，请在「特效管理」中开启后试听。'
        : layout.fxVoiceOn !== 1 ? '请先开启语音播报；默认静音，勾选后才下载和播放。'
        : '试听仅使用所选UI与音色，不改变直播设置；优先复用缓存，缺失时下载，不调用付费生成。';
    const btn = document.getElementById('btn-fx-manager');
    if (btn) { btn.classList.toggle('is-open', panel.classList.contains('active')); btn.setAttribute('aria-expanded', String(panel.classList.contains('active'))); }
}

function setFxManagerValue(key, value) {
    killDisplaySettings = normalizeKillDisplaySettings(killDisplaySettings);
    killDisplaySettings.layout[key] = value;
    applyKillDisplaySettings(killDisplaySettings);
    queueKillDisplaySettingsSync();
    // 触发事件勾选 = 场景规则里对应预设的开关（双向同步）
    if (/^fxEvt/.test(key)) window.SceneRulesUI?.onEventToggle(key, value);
}

function openFxManager() {
    const panel = document.getElementById('fx-manager-overlay');
    if (!panel) return;
    panel.classList.add('active');
    panel.setAttribute('aria-hidden', 'false');
    selectStreamerToolsTab(streamerToolsTab, true);
    renderFxManager();
}

function closeFxManager() {
    const panel = document.getElementById('fx-manager-overlay');
    if (!panel) return;
    panel.classList.remove('active');
    panel.setAttribute('aria-hidden', 'true');
    document.getElementById('btn-fx-manager')?.focus();
    renderFxManager();
}

function resetFxManagerDefaults() {
    killDisplaySettings = normalizeKillDisplaySettings(killDisplaySettings);
    FX_MANAGER_KEYS.forEach(key => { killDisplaySettings.layout[key] = KILL_DISPLAY_LAYOUT_DEFAULTS[key]; });
    applyKillDisplaySettings(killDisplaySettings);
    queueKillDisplaySettingsSync();
    window.SceneRulesUI?.syncFromLayout();
}

function initFxManager() {
    const panel = document.getElementById('fx-manager-overlay');
    if (!panel) return;
    document.getElementById('btn-fx-manager')?.addEventListener('click', () => {
        if (panel.classList.contains('active')) closeFxManager(); else openFxManager();
    });
    document.getElementById('btn-fx-manager-close')?.addEventListener('click', closeFxManager);
    document.getElementById('btn-fx-manager-done')?.addEventListener('click', closeFxManager);
    document.getElementById('btn-fx-manager-reset')?.addEventListener('click', () => {
        showConfirm('将文字 / 击杀 / 全屏特效的开关、触发事件、延迟、出现和持续时间恢复为默认值？<br><small>全屏特效与语音播报将关闭，音色恢复为默认LOL；展示页面开关不变。</small>', ok => {
            if (ok) resetFxManagerDefaults();
        }, { okText: '恢复默认', cancelText: '取消' });
    });
    panel.addEventListener('mousedown', event => { if (event.target === panel) closeFxManager(); });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && panel.classList.contains('active')
            && !document.getElementById('custom-modal')?.classList.contains('active')) closeFxManager();
    });
    panel.querySelectorAll('[data-fx-toggle]').forEach(input => {
        input.addEventListener('change', () => setFxManagerValue(input.dataset.fxToggle, input.checked ? 1 : 0));
    });
    panel.querySelectorAll('[data-fx-range]').forEach(input => {
        input.addEventListener('input', () => {
            const min = Number(input.min), max = Number(input.max);
            setFxManagerValue(input.dataset.fxRange, clampNumber(input.value, min, max, min));
        });
    });
    document.getElementById('fxm-fullscreen')?.addEventListener('change', function () {
        onMainFxFullscreenToggleChange(this);
    });
    document.getElementById('fxm-voice-select')?.addEventListener('change', function () {
        setFxManagerValue('fxVoice', clampNumber(this.value, 0, 65535, 0));
    });
    document.getElementById('fxm-voice-style')?.addEventListener('change', function () {
        setFxManagerValue('fxVoiceStyle', clampNumber(this.value, 0, 9, 0));
    });
    panel.querySelectorAll('[data-streamer-tab]').forEach(button => {
        button.addEventListener('click', () => selectStreamerToolsTab(button.dataset.streamerTab));
        button.addEventListener('keydown', event => {
            const tabs = ['display', 'effects', 'voice', 'rules'];
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const index = tabs.indexOf(button.dataset.streamerTab);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
            selectStreamerToolsTab(tabs[next], true);
        });
    });
    panel.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const elements = [...panel.querySelectorAll('button, input, select, [tabindex="0"]')].filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
        const first = elements[0], last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
    document.getElementById('btn-fx-voice-test')?.addEventListener('click', () => {
        const layout = normalizeKillDisplayLayout(killDisplaySettings.layout);
        if (layout.fxVoiceOn !== 1 || layout.fxEnabled === 0) return;
        const { skin, voice, event } = getVoicePreviewSelection(layout);
        if (window.chrome?.webview) window.chrome.webview.postMessage({ action: 'cmd_kill_voice_test', voice, skin, event });
    });
    document.getElementById('btn-fx-voice-stop')?.addEventListener('click', () => {
        window.chrome?.webview?.postMessage({ action: 'cmd_stop_kill_voice_test' });
    });
    renderFxManager();
}

function syncMainShowDeathToggle() {
    const input = document.getElementById('kill-show-death-toggle-main');
    if (!input) return;
    const enabled = normalizeKillDisplayLayout(killDisplaySettings.layout).showDeathNumber === 1;
    input.checked = enabled;
    input.closest('.kill-show-death-toggle')?.classList.toggle('active', enabled);
}

function normalizeSystemFonts(fonts = []) {
    const seen = new Set();
    const result = [];
    [...(Array.isArray(fonts) ? fonts : []), 'Microsoft YaHei', 'SimHei', 'Arial', 'Arial Black'].forEach(name => {
        const cleaned = cleanFontFamilyName(name, '');
        const key = cleaned.toLowerCase();
        if (!cleaned || seen.has(key)) return;
        seen.add(key);
        result.push(cleaned);
    });
    return result;
}

function getStyleColorForSide(type, style, side) {
    if (type.allowTeamColor && style.colorMode === 'team') {
        return side === 'red' ? '#ff0055' : '#00e5ff';
    }
    return style.color;
}

function setScoreboardStyleVars(type, style) {
    const root = document.documentElement;
    const base = `--sb-${type.cssKey}`;
    root.style.setProperty(`${base}-font-family`, cssFontFamily(style.fontFamily));
    root.style.setProperty(`${base}-font-size`, `${style.fontSize}px`);
    root.style.setProperty(`${base}-stroke-color`, style.strokeColor);
    root.style.setProperty(`${base}-stroke-width`, `${style.strokeWidth}px`);
    root.style.setProperty(`${base}-glow`, `${style.glow}px`);

    if (type.allowTeamColor) {
        const redColor = getStyleColorForSide(type, style, 'red');
        const blueColor = getStyleColorForSide(type, style, 'blue');
        root.style.setProperty(`${base}-red-color`, redColor);
        root.style.setProperty(`${base}-blue-color`, blueColor);
        root.style.setProperty(`${base}-red-glow-rgb`, hexToRgbParts(redColor));
        root.style.setProperty(`${base}-blue-glow-rgb`, hexToRgbParts(blueColor));
    } else {
        root.style.setProperty(`${base}-color`, style.color);
        root.style.setProperty(`${base}-glow-rgb`, hexToRgbParts(style.color));
    }
}

function getScoreboardStyleVarNames(type) {
    const base = `--sb-${type.cssKey}`;
    const names = [
        `${base}-font-family`,
        `${base}-font-size`,
        `${base}-stroke-color`,
        `${base}-stroke-width`,
        `${base}-glow`
    ];
    if (type.allowTeamColor) {
        names.push(
            `${base}-red-color`,
            `${base}-blue-color`,
            `${base}-red-glow-rgb`,
            `${base}-blue-glow-rgb`
        );
    } else {
        names.push(`${base}-color`, `${base}-glow-rgb`);
    }
    return names;
}

function withDefaultScoreboardLayoutMeasurement(callback) {
    const root = document.documentElement;
    const previousVars = new Map();

    SCOREBOARD_TEXT_STYLE_TYPES.forEach(type => {
        getScoreboardStyleVarNames(type).forEach(name => {
            if (!previousVars.has(name)) {
                previousVars.set(name, {
                    value: root.style.getPropertyValue(name),
                    priority: root.style.getPropertyPriority(name)
                });
            }
        });
    });

    root.classList.add('layout-fit-measure-defaults');
    SCOREBOARD_TEXT_STYLE_TYPES.forEach(type => {
        setScoreboardStyleVars(type, type.defaults);
    });

    try {
        return callback();
    } finally {
        previousVars.forEach((prev, name) => {
            if (prev.value) root.style.setProperty(name, prev.value, prev.priority);
            else root.style.removeProperty(name);
        });
        root.classList.remove('layout-fit-measure-defaults');
    }
}

function applyScoreboardTextStyles(styles = scoreboardTextStyles) {
    scoreboardTextStyles = normalizeScoreboardTextStyles(styles);
    SCOREBOARD_TEXT_STYLE_TYPES.forEach(type => {
        setScoreboardStyleVars(type, scoreboardTextStyles[type.key]);
    });
}

function isAppearancePanelOpen() {
    return !!document.getElementById('appearance-overlay')?.classList.contains('active');
}

function fillAppearanceFontOptions(selectedFont) {
    const select = document.getElementById('style-font-family');
    if (!select) return;
    const fonts = normalizeSystemFonts(systemFonts);
    select.innerHTML = '';
    fonts.forEach(font => {
        const option = document.createElement('option');
        option.value = font;
        option.textContent = font;
        option.style.fontFamily = cssFontFamily(font);
        select.appendChild(option);
    });
    const cleaned = cleanFontFamilyName(selectedFont);
    if (!fonts.some(font => font.toLowerCase() === cleaned.toLowerCase())) {
        const option = document.createElement('option');
        option.value = cleaned;
        option.textContent = cleaned;
        select.appendChild(option);
    }
    select.value = cleaned;
}

function renderAppearanceScopeTabs() {
    const title = document.getElementById('appearance-title');
    const subtitle = document.querySelector('.appearance-subtitle');
    if (title) title.textContent = appearanceScope === 'kill' ? '击杀展示页外观' : '记分板外观';
    if (subtitle) subtitle.textContent = appearanceScope === 'kill'
        ? '只影响 OBS/直播伴侣展示页'
        : '只影响上方红蓝记分板文字';

    const tabs = document.getElementById('appearance-scope-tabs');
    if (!tabs) return;
    const scopes = [
        { key: 'scoreboard', label: '主计分板' },
        { key: 'kill', label: '击杀展示页' }
    ];
    tabs.innerHTML = '';
    scopes.forEach(scope => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = scope.key === 'kill' ? 'appearance-scope-kill' : 'appearance-scope-scoreboard';
        btn.className = `appearance-scope-tab${appearanceScope === scope.key ? ' active' : ''}`;
        btn.textContent = scope.label;
        btn.addEventListener('click', () => {
            appearanceScope = scope.key;
            renderAppearanceScopeTabs();
            renderAppearanceStyleList();
            renderKillLayoutEditor();
            syncAppearanceEditorFromActiveStyle();
        });
        tabs.appendChild(btn);
    });
}

function renderAppearanceStyleList() {
    const list = document.getElementById('appearance-style-list');
    if (!list) return;
    list.innerHTML = '';
    const activeKey = getCurrentAppearanceStyleKey();
    getCurrentAppearanceStyleTypes().forEach(type => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `appearance-style-item${type.key === activeKey ? ' active' : ''}`;
        btn.textContent = type.label;
        btn.addEventListener('click', () => {
            setCurrentAppearanceStyleKey(type.key);
            renderAppearanceStyleList();
            syncAppearanceEditorFromActiveStyle();
        });
        list.appendChild(btn);
    });
}

function renderKillLayoutEditor() {
    const section = document.getElementById('kill-layout-section');
    if (!section) return;
    section.hidden = appearanceScope !== 'kill';
    section.innerHTML = '';
    if (appearanceScope !== 'kill') return;

    const layout = normalizeKillDisplayLayout(killDisplaySettings.layout);
    const title = document.createElement('div');
    title.className = 'kill-layout-title';
    title.textContent = '展示页空间参数';
    section.appendChild(title);

    const showDeathToggle = document.createElement('label');
    showDeathToggle.className = 'kill-layout-toggle';
    showDeathToggle.innerHTML = `
        <input id="kill-layout-showDeathNumber" type="checkbox" ${layout.showDeathNumber === 1 ? 'checked' : ''}>
        <span>显示死亡次数</span>
    `;
    section.appendChild(showDeathToggle);

    const grid = document.createElement('div');
    grid.className = 'kill-layout-grid';
    KILL_DISPLAY_LAYOUT_FIELDS.filter(field => !field.hidden).forEach(field => {
        const value = layout[field.key];
        const item = document.createElement('label');
        item.className = 'kill-layout-field';
        item.innerHTML = `
            <span>${field.label}</span>
            <div class="style-range-row">
                <input id="kill-layout-${field.key}" type="range" min="${field.min}" max="${field.max}" step="1" value="${value}">
                <input id="kill-layout-${field.key}-value" type="number" min="${field.min}" max="${field.max}" step="1" value="${value}">
                <em>${field.unit}</em>
            </div>
        `;
        grid.appendChild(item);
    });
    section.appendChild(grid);

    document.getElementById('kill-layout-showDeathNumber')?.addEventListener('change', (event) => {
        setKillDisplayShowDeathNumber(event.target.checked);
    });

    KILL_DISPLAY_LAYOUT_FIELDS.forEach(field => {
        const range = document.getElementById(`kill-layout-${field.key}`);
        const input = document.getElementById(`kill-layout-${field.key}-value`);
        const handle = (source) => {
            const value = clampNumber(source.value, field.min, field.max, KILL_DISPLAY_LAYOUT_DEFAULTS[field.key]);
            if (range) range.value = value;
            if (input) input.value = value;
            killDisplaySettings.layout[field.key] = value;
            queueKillDisplaySettingsSync();
        };
        range?.addEventListener('input', () => handle(range));
        input?.addEventListener('change', () => handle(input));
    });
}

function setPairedInputValue(primaryId, valueId, value) {
    const primary = document.getElementById(primaryId);
    const mirror = document.getElementById(valueId);
    if (primary) primary.value = value;
    if (mirror) mirror.value = value;
}

function setPairedColorValue(colorId, textId, value) {
    const color = normalizeHexColor(value);
    const colorInput = document.getElementById(colorId);
    const textInput = document.getElementById(textId);
    if (colorInput) colorInput.value = color;
    if (textInput) textInput.value = color;
}

function syncAppearanceEditorFromActiveStyle() {
    const type = getCurrentAppearanceStyleType(getCurrentAppearanceStyleKey());
    const styles = getCurrentAppearanceStyles();
    const style = appearanceScope === 'kill'
        ? normalizeKillDisplayTextStyle(type.key, styles[type.key])
        : normalizeScoreboardTextStyle(type.key, styles[type.key]);
    fillAppearanceFontOptions(style.fontFamily);

    const fontMax = appearanceScope === 'kill' ? 76 : 48;
    const strokeMax = appearanceScope === 'kill' ? 8 : 4;
    const glowMax = appearanceScope === 'kill' ? 36 : 24;
    ['style-font-size', 'style-font-size-value'].forEach(id => document.getElementById(id)?.setAttribute('max', String(fontMax)));
    ['style-stroke-width', 'style-stroke-width-value'].forEach(id => document.getElementById(id)?.setAttribute('max', String(strokeMax)));
    ['style-glow', 'style-glow-value'].forEach(id => document.getElementById(id)?.setAttribute('max', String(glowMax)));

    setPairedInputValue('style-font-size', 'style-font-size-value', style.fontSize);
    setPairedInputValue('style-stroke-width', 'style-stroke-width-value', style.strokeWidth);
    setPairedInputValue('style-glow', 'style-glow-value', style.glow);
    setPairedColorValue('style-color', 'style-color-text', style.color);
    setPairedColorValue('style-stroke-color', 'style-stroke-color-text', style.strokeColor);

    const colorMode = document.getElementById('style-color-mode');
    const colorModeRow = colorMode?.closest('.style-field');
    if (colorMode) {
        colorMode.value = type.allowTeamColor ? style.colorMode : 'custom';
        colorMode.disabled = !type.allowTeamColor;
    }
    colorModeRow?.classList.toggle('disabled', !type.allowTeamColor);

    const colorDisabled = type.allowTeamColor && style.colorMode === 'team';
    const colorRow = document.getElementById('style-color')?.closest('.style-field');
    colorRow?.classList.toggle('disabled', colorDisabled);
    document.getElementById('style-color')?.toggleAttribute('disabled', colorDisabled);
    document.getElementById('style-color-text')?.toggleAttribute('disabled', colorDisabled);
}

function readAppearanceNumber(rangeId, inputId, min, max, fallback) {
    const textValue = document.getElementById(inputId)?.value;
    const rangeValue = document.getElementById(rangeId)?.value;
    return clampNumber(textValue !== '' ? textValue : rangeValue, min, max, fallback);
}

function readAppearanceColor(colorId, textId, fallback) {
    const textValue = document.getElementById(textId)?.value;
    const colorValue = document.getElementById(colorId)?.value;
    return normalizeHexColor(textValue || colorValue, fallback);
}

function updateActiveStyleFromEditor(changedId = '') {
    const type = getCurrentAppearanceStyleType(getCurrentAppearanceStyleKey());
    const styles = getCurrentAppearanceStyles();
    const current = appearanceScope === 'kill'
        ? normalizeKillDisplayTextStyle(type.key, styles[type.key])
        : normalizeScoreboardTextStyle(type.key, styles[type.key]);
    if (changedId === 'style-color') {
        const text = document.getElementById('style-color-text');
        if (text) text.value = normalizeHexColor(document.getElementById('style-color')?.value, current.color);
    }
    if (changedId === 'style-stroke-color') {
        const text = document.getElementById('style-stroke-color-text');
        if (text) text.value = normalizeHexColor(document.getElementById('style-stroke-color')?.value, current.strokeColor);
    }

    const next = {
        fontFamily: cleanFontFamilyName(document.getElementById('style-font-family')?.value, current.fontFamily),
        fontSize: readAppearanceNumber('style-font-size', 'style-font-size-value', 10, appearanceScope === 'kill' ? 76 : 48, current.fontSize),
        colorMode: type.allowTeamColor ? (document.getElementById('style-color-mode')?.value === 'team' ? 'team' : 'custom') : 'custom',
        color: readAppearanceColor('style-color', 'style-color-text', current.color),
        strokeColor: readAppearanceColor('style-stroke-color', 'style-stroke-color-text', current.strokeColor),
        strokeWidth: readAppearanceNumber('style-stroke-width', 'style-stroke-width-value', 0, appearanceScope === 'kill' ? 8 : 4, current.strokeWidth),
        glow: readAppearanceNumber('style-glow', 'style-glow-value', 0, appearanceScope === 'kill' ? 36 : 24, current.glow)
    };
    if (appearanceScope === 'kill') {
        next.letterSpacing = clampNumber(current.letterSpacing, -4, 16, 0);
    }
    if (appearanceScope === 'kill') {
        killDisplaySettings.textStyles[type.key] = normalizeKillDisplayTextStyle(type.key, next);
        applyKillDisplaySettings(killDisplaySettings);
    } else {
        scoreboardTextStyles[type.key] = normalizeScoreboardTextStyle(type.key, next);
        applyScoreboardTextStyles(scoreboardTextStyles);
    }
    syncAppearanceEditorFromActiveStyle();
    if (appearanceScope === 'kill') queueKillDisplaySettingsSync();
    else queueScoreboardTextStyleSync();
}

function queueScoreboardTextStyleSync() {
    if (isSyncingFromServer) return;
    clearTimeout(scoreboardStyleSyncTimer);
    scoreboardStyleSyncTimer = setTimeout(() => {
        if (window.chrome?.webview) {
            window.chrome.webview.postMessage({
                action: 'cmd_set_scoreboard_text_styles',
                styles: scoreboardTextStyles
            });
        }
    }, 160);
}

function queueKillDisplaySettingsSync() {
    if (isSyncingFromServer) return;
    clearTimeout(killDisplaySettingsSyncTimer);
    killDisplaySettingsSyncTimer = setTimeout(() => {
        if (window.chrome?.webview) {
            window.chrome.webview.postMessage({
                action: 'cmd_set_kill_display_settings',
                settings: killDisplaySettings
            });
        }
    }, 160);
}

function setKillDisplayShowDeathNumber(enabled) {
    killDisplaySettings = normalizeKillDisplaySettings(killDisplaySettings);
    const nextValue = enabled ? 1 : 0;
    if (killDisplaySettings.layout.showDeathNumber === nextValue) {
        syncMainShowDeathToggle();
        return;
    }
    killDisplaySettings.layout.showDeathNumber = nextValue;
    applyKillDisplaySettings(killDisplaySettings);
    if (isAppearancePanelOpen() && appearanceScope === 'kill') {
        renderKillLayoutEditor();
    }
    queueKillDisplaySettingsSync();
}

function resetCurrentAppearanceStyle() {
    const type = getCurrentAppearanceStyleType(getCurrentAppearanceStyleKey());
    if (appearanceScope === 'kill') {
        killDisplaySettings.textStyles[type.key] = cloneScoreboardStyle(type.defaults);
        applyKillDisplaySettings(killDisplaySettings);
        queueKillDisplaySettingsSync();
    } else {
        scoreboardTextStyles[type.key] = cloneScoreboardStyle(type.defaults);
        applyScoreboardTextStyles(scoreboardTextStyles);
        queueScoreboardTextStyleSync();
    }
    syncAppearanceEditorFromActiveStyle();
}

function resetAllAppearanceSettings() {
    if (appearanceScope === 'kill') {
        killDisplaySettings = getDefaultKillDisplaySettings();
        applyKillDisplaySettings(killDisplaySettings);
        renderKillLayoutEditor();
        queueKillDisplaySettingsSync();
    } else {
        scoreboardTextStyles = getDefaultScoreboardTextStyles();
        applyScoreboardTextStyles(scoreboardTextStyles);
        queueScoreboardTextStyleSync();
    }
    renderAppearanceStyleList();
    syncAppearanceEditorFromActiveStyle();
}

function resetCurrentScoreboardStyle() {
    const previousScope = appearanceScope;
    appearanceScope = 'scoreboard';
    resetCurrentAppearanceStyle();
    appearanceScope = previousScope;
}

function resetAllScoreboardStyles() {
    const previousScope = appearanceScope;
    appearanceScope = 'scoreboard';
    resetAllAppearanceSettings();
    appearanceScope = previousScope;
}

function setAppearancePanelWindowExpanded(expanded) {
    if (!window.chrome?.webview) return;
    window.chrome.webview.postMessage({
        action: 'cmd_set_appearance_panel_open',
        open: !!expanded
    });
}

function openAppearancePanel() {
    const overlay = document.getElementById('appearance-overlay');
    if (!overlay) return;
    renderAppearanceScopeTabs();
    renderAppearanceStyleList();
    renderKillLayoutEditor();
    syncAppearanceEditorFromActiveStyle();
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('appearance-open');
    setAppearancePanelWindowExpanded(true);
    scheduleLayoutFit(false, 'appearance-open');
}

function closeAppearancePanel() {
    const overlay = document.getElementById('appearance-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('appearance-open');
    setAppearancePanelWindowExpanded(false);
    scheduleLayoutFit(false, 'appearance-close');
}

scoreboardTextStyles = getDefaultScoreboardTextStyles();
killDisplaySettings = getDefaultKillDisplaySettings();
systemFonts = normalizeSystemFonts(systemFonts);
applyScoreboardTextStyles(scoreboardTextStyles);
applyKillDisplaySettings(killDisplaySettings);

function getRandomGroupRowData(row) {
    const nameElem = row.querySelector('.name-input');
    const name = (nameElem?.value || '').trim();
    return {
        name,
        inputError: !!nameElem?.classList.contains('input-error'),
        errorMsg: nameElem?.getAttribute('data-error-msg') || '',
        kills: row.querySelector('.stat-kill')?.value || '0',
        deaths: row.querySelector('.stat-death')?.value || '0',
        akCount: row.querySelector('.stat-ak')?.value || '-',
        currentStreak: row.querySelector('.stat-streak')?.value || '0'
    };
}

function setRandomGroupRowData(row, data) {
    const nameElem = row.querySelector('.name-input');
    if (nameElem) {
        nameElem.value = data?.name || '';
        nameElem.classList.toggle('input-error', !!data?.inputError);
        if (data?.errorMsg) nameElem.setAttribute('data-error-msg', data.errorMsg);
        else nameElem.removeAttribute('data-error-msg');
    }
    row.querySelector('.stat-kill').value = data?.kills || '0';
    row.querySelector('.stat-death').value = data?.deaths || '0';
    row.querySelector('.stat-ak').value = data?.akCount || '-';
    const streak = row.querySelector('.stat-streak');
    if (streak) streak.value = data?.currentStreak || '0';
}

function shuffleInPlace(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

function resetRandomGroupTransientUi() {
    document.querySelectorAll('.popover').forEach(p => p.classList.remove('active'));
    clearPendingAliasPopoverLock();
    draggedRow = null;
    ctrlSwapState.active = false;
    ctrlSwapState.sourceRow = null;
    ctrlSwapState.targetRow = null;
    ctrlSwapState.currentIndex = -1;
    document.querySelectorAll('.player-row').forEach(row => {
        row.draggable = false;
        row.classList.remove('active-row', 'dragging', 'drag-over', 'drag-source', 'drag-target');
    });
}

function cloneRandomRowData(data) {
    return {
        seatNumber: data?.seatNumber || '',
        name: data?.name || '',
        inputError: !!data?.inputError,
        errorMsg: data?.errorMsg || '',
        kills: data?.kills || '0',
        deaths: data?.deaths || '0',
        akCount: data?.akCount || '-',
        currentStreak: data?.currentStreak || '0'
    };
}

function makeRandomRowData(name, seatNumber = '') {
    return {
        seatNumber,
        name: name || '',
        inputError: false,
        errorMsg: '',
        kills: '0',
        deaths: '0',
        akCount: '-',
        currentStreak: '0'
    };
}

function getRandomParticipantLabel(data, fallback) {
    const name = (data?.name || '').trim();
    if (name) return name;
    const seat = (data?.seatNumber || '').trim();
    return seat ? `位置${seat}` : fallback;
}

function getAllLibraryMainNames() {
    const names = new Set([...Object.keys(savedDB || {}), ...Object.keys(playerDB || {})]);
    return Array.from(names)
        .map(name => String(name || '').trim())
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

function normalizeRandomRosterLines(raw) {
    const text = String(raw || '').replace(/\r/g, '');
    if (!text.trim()) return [];
    const lines = text.split('\n');
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
    return lines;
}

function getRandomRosterLines() {
    const input = document.getElementById('random-roster-input');
    return normalizeRandomRosterLines(input?.value || '');
}

function getRandomSeatLabel(row, fallbackIndex) {
    return getPickLabelForRow(row) || String(fallbackIndex + 1);
}

function getRandomSeatSortValue(seatLabel, fallbackIndex) {
    const n = Number.parseInt(seatLabel, 10);
    return Number.isFinite(n) ? n : fallbackIndex + 1;
}

function getRandomPlaceholderSeatNumber(seatLabel, fallbackIndex) {
    const normalized = normalizePickChoice(seatLabel);
    if (normalized === 'x选') return '7';
    if (normalized === 'h选') return '8';

    const n = Number.parseInt(seatLabel, 10);
    return Number.isFinite(n) ? String(n) : String(fallbackIndex + 1);
}

function makeRandomSeatPlaceholder(seatNumber) {
    return `[编号${seatNumber}]`;
}

function isRandomSeatPlaceholderName(name) {
    return /^\[编号\d+\]$/.test(String(name || '').trim());
}

function normalizeRandomRosterSourceName(name) {
    const clean = String(name || '').trim();
    return isRandomSeatPlaceholderName(clean) ? '' : clean;
}

function getRandomApplyName(displayName, seatNumber, isPlaceholder = false) {
    const clean = String(displayName || '').trim();
    if (!clean || isPlaceholder || isRandomSeatPlaceholderName(clean)) return '';

    const duplicateSuffix = clean.match(/^(.*)\[编号\d+\]$/);
    if (duplicateSuffix && duplicateSuffix[1].trim()) return duplicateSuffix[1].trim();

    return clean;
}

function buildUniqueRandomRosterItems(rawItems) {
    const prepared = rawItems.map((item, idx) => {
        const seatNumber = String(item.seatNumber || idx + 1).trim() || String(idx + 1);
        const rawName = normalizeRandomRosterSourceName(item.name);
        const isPlaceholder = rawName === '';
        const baseName = rawName || makeRandomSeatPlaceholder(seatNumber);
        return { rawName, baseName, seatNumber, isPlaceholder };
    });
    const counts = new Map();
    prepared.forEach(item => counts.set(item.baseName, (counts.get(item.baseName) || 0) + 1));
    return prepared.map(item => {
        const duplicated = !item.isPlaceholder && (counts.get(item.baseName) || 0) > 1;
        const displayName = duplicated ? `${item.baseName}[编号${item.seatNumber}]` : item.baseName;
        return { ...item, displayName, duplicated };
    });
}

function buildDefaultRandomRosterLinesFromSeats() {
    const rows = Array.from(document.querySelectorAll('.player-row')).map((row, idx) => {
        const seatNumber = getRandomPlaceholderSeatNumber(getRandomSeatLabel(row, idx), idx);
        const name = normalizeRandomRosterSourceName(row.querySelector('.name-input')?.value || '');
        return {
            name,
            seatNumber,
            sortValue: getRandomSeatSortValue(seatNumber, idx),
            originalIndex: idx
        };
    });
    rows.sort((a, b) => (a.sortValue - b.sortValue) || (a.originalIndex - b.originalIndex));
    return buildUniqueRandomRosterItems(rows).map(item => item.displayName);
}

function ensureRandomRosterDefaultFromSeats() {
    const input = document.getElementById('random-roster-input');
    if (!input || input.value.trim()) return false;
    const lines = buildDefaultRandomRosterLinesFromSeats();
    if (lines.length === 0) return false;
    input.value = lines.join('\n');
    randomToolState.fixedIds.clear();
    randomToolState.fixedOrder = [];
    invalidateRandomToolResult('已默认载入当前 8 个座位，可以随机分组或者抽签。');
    return true;
}

function getRandomRosterLineRange(textarea) {
    const value = textarea?.value || '';
    const caret = textarea?.selectionStart || 0;
    const start = value.lastIndexOf('\n', Math.max(0, caret - 1)) + 1;
    let end = value.indexOf('\n', caret);
    if (end < 0) end = value.length;
    return { start, end, text: value.slice(start, end), index: value.slice(0, start).split('\n').length - 1 };
}

function getRosterRandomParticipants() {
    const lines = getRandomRosterLines();
    const rosterItems = buildUniqueRandomRosterItems(lines.map((line, idx) => ({
        name: line,
        seatNumber: String(idx + 1)
    })));
    return rosterItems.map((item, idx) => {
        return {
            id: `roster:${idx}:${item.displayName}`,
            source: 'roster',
            label: item.displayName,
            isPlaceholder: item.isPlaceholder,
            meta: item.duplicated ? `重复名/编号${item.seatNumber}` : (item.isPlaceholder ? '编号' : '名单'),
            rowData: makeRandomRowData(getRandomApplyName(item.displayName, item.seatNumber, item.isPlaceholder), item.seatNumber)
        };
    });
}

function getRandomToolParticipants() {
    return getRosterRandomParticipants();
}

function invalidateRandomToolResult(message = '输入名单后，可以随机分组或者抽签。') {
    randomToolState.lastResult = null;
    const result = document.getElementById('random-result');
    if (result) result.innerHTML = `<div class="random-empty">${escapeHtml(message)}</div>`;
}

function updateRandomRosterSuggestions() {
    const textarea = document.getElementById('random-roster-input');
    const box = document.getElementById('random-roster-suggestions');
    if (!textarea || !box) return;
    // Opening/resetting the dialog is not an edit: never show candidates without roster focus.
    if (document.activeElement !== textarea || !document.getElementById('random-tool-overlay')?.classList.contains('active')) {
        box.classList.remove('active');
        box.innerHTML = '';
        return;
    }
    const range = getRandomRosterLineRange(textarea);
    randomToolState.activeSuggestLine = range.index;
    const query = range.text.trim();
    if (!query) {
        box.classList.remove('active');
        box.innerHTML = '';
        return;
    }
    const names = getAllLibraryMainNames()
        .filter(name => name.includes(query))
        .slice(0, 8);
    if (names.length === 0) {
        box.classList.remove('active');
        box.innerHTML = '';
        return;
    }
    box.innerHTML = names.map(name => `<div class="random-roster-suggestion" data-name="${escapeHtml(name)}">${escapeHtml(name)}</div>`).join('');
    box.classList.add('active');
    box.querySelectorAll('.random-roster-suggestion').forEach(item => {
        item.addEventListener('mousedown', (e) => {
            e.preventDefault();
            applyRandomRosterSuggestion(item.getAttribute('data-name') || '');
        });
    });
}

function applyRandomRosterSuggestion(name) {
    const textarea = document.getElementById('random-roster-input');
    if (!textarea || !name) return;
    const range = getRandomRosterLineRange(textarea);
    textarea.value = textarea.value.slice(0, range.start) + name + textarea.value.slice(range.end);
    const caret = range.start + name.length;
    textarea.focus();
    textarea.setSelectionRange(caret, caret);
    document.getElementById('random-roster-suggestions')?.classList.remove('active');
    invalidateRandomToolResult('名单已更新，请重新随机分组或者抽签。');
    renderRandomParticipants();
}

function handleRandomRosterInput() {
    invalidateRandomToolResult('名单已更新，请重新随机分组或者抽签。');
    renderRandomParticipants();
    updateRandomRosterSuggestions();
}

// 一键导入编号：用 [编号1]…[编号8] 直接覆盖待分名单（原名单和固定人员都清掉）。
// 编号是座位占位：应用到红蓝时按编号排座、名字留空。
function importRandomRosterSeatNumbers() {
    const input = document.getElementById('random-roster-input');
    if (!input) return;
    input.value = Array.from({ length: 8 }, (_, idx) => makeRandomSeatPlaceholder(idx + 1)).join('\n');
    randomToolState.fixedIds.clear();
    randomToolState.fixedOrder = [];
    randomToolState.lastResult = null;
    randomToolState.activeSuggestLine = -1;
    document.getElementById('random-roster-suggestions')?.classList.remove('active');
    renderRandomParticipants();
    invalidateRandomToolResult('已导入编号 1～8（覆盖原名单），可以随机分组或者抽签。');
}

function syncRandomFixedState(participants) {
    const ids = new Set(participants.map(p => p.id));
    randomToolState.fixedOrder = randomToolState.fixedOrder.filter(id => ids.has(id));
    randomToolState.fixedIds = new Set(randomToolState.fixedOrder);
    for (const id of [...randomToolState.fixedGroup.keys()]) {
        if (!randomToolState.fixedIds.has(id)) randomToolState.fixedGroup.delete(id);
    }
}

// value：'' = 不固定；'-1' = 固定入选、组别随机；'0'…'N-1' = 固定到第 N 组
function setRandomFixed(id, value) {
    if (!id) return;
    const group = value === '' ? null : Number(value);
    if (group === null || !Number.isInteger(group)) {
        randomToolState.fixedIds.delete(id);
        randomToolState.fixedOrder = randomToolState.fixedOrder.filter(item => item !== id);
        randomToolState.fixedGroup.delete(id);
    } else {
        if (!randomToolState.fixedIds.has(id)) {
            randomToolState.fixedIds.add(id);
            randomToolState.fixedOrder.push(id);
        }
        randomToolState.fixedGroup.set(id, group >= 0 ? group : -1);
    }
    invalidateRandomToolResult('固定人员已更新，请重新随机分组。');
    renderRandomParticipants();
}

// 「分成几组」输入框当前的组数；非法输入按默认 2 组显示固定选项
function getRandomGroupCountInput() {
    const value = Number((document.getElementById('random-group-sizes')?.value || '').trim());
    return Number.isInteger(value) && value > 0 ? Math.min(value, 50) : 2;
}

function renderRandomParticipants() {
    const list = document.getElementById('random-participant-list');
    if (!list) return;
    const participants = getRandomToolParticipants();
    const countEl = document.getElementById('random-participant-count');
    if (countEl) countEl.textContent = String(participants.length);
    syncRandomFixedState(participants);
    if (participants.length === 0) {
        list.innerHTML = '<div class="random-empty">暂无参与人员。</div>';
        return;
    }
    const groupCount = getRandomGroupCountInput();
    list.innerHTML = participants.map(p => {
        const fixed = randomToolState.fixedIds.has(p.id);
        const group = fixed ? (randomToolState.fixedGroup.get(p.id) ?? -1) : null;
        const optionCount = Math.max(groupCount, Number.isInteger(group) ? group + 1 : 0);
        const options = ['<option value="">不固定</option>', '<option value="-1">固定·组随机</option>'];
        for (let g = 0; g < optionCount; g++) {
            options.push(`<option value="${g}">固定到 ${g + 1} 组${g >= groupCount ? '（超出组数）' : ''}</option>`);
        }
        return `<div class="random-participant-row">
            <span class="random-person-name" title="${escapeHtml(p.label)}">${escapeHtml(p.label)}</span>
            <span class="random-person-meta">${escapeHtml(p.meta || '')}</span>
            <select class="random-fixed-select${fixed ? ' active' : ''}" data-id="${escapeHtml(p.id)}" data-value="${fixed ? group : ''}" title="固定此人：只保证入选，或指定分到哪一组" aria-label="固定 ${escapeHtml(p.label)}">${options.join('')}</select>
        </div>`;
    }).join('');
    list.querySelectorAll('.random-fixed-select').forEach(select => {
        select.value = select.dataset.value || '';
        select.addEventListener('change', () => setRandomFixed(select.getAttribute('data-id') || '', select.value));
    });
}

function getDefaultRandomGroupSizes(count) {
    const larger = Math.ceil(count / 2);
    const smaller = Math.floor(count / 2);
    if (count % 2 === 1 && Math.random() < 0.5) return [smaller, larger];
    return [larger, smaller];
}

function buildBalancedRandomGroupSizes(count, groupCount) {
    const base = Math.floor(count / groupCount);
    const sizes = Array(groupCount).fill(base);
    const extraIndexes = Array.from({ length: groupCount }, (_, idx) => idx);
    shuffleInPlace(extraIndexes);
    for (let i = 0; i < count % groupCount; i++) {
        sizes[extraIndexes[i]] += 1;
    }
    return sizes;
}

function parseRandomGroupSizes(count) {
    const input = document.getElementById('random-group-sizes');
    const raw = (input?.value || '2').trim() || '2';
    const groupCount = Number(raw);
    if (!Number.isInteger(groupCount) || groupCount <= 0) {
        return { error: '分成几组必须是大于 0 的整数。' };
    }
    if (groupCount > count) {
        return { error: `当前只有 ${count} 人，不能分成 ${groupCount} 组。` };
    }
    if (groupCount === 2 && count > 0) return { sizes: getDefaultRandomGroupSizes(count) };
    return { sizes: buildBalancedRandomGroupSizes(count, groupCount) };
}

function getRandomGroupCountFromSizes(sizes) {
    return Array.isArray(sizes) ? sizes.length : 0;
}

function buildRandomSlotOrder(sizes) {
    const slots = [];
    const maxSize = Math.max(...sizes);
    for (let pos = 0; pos < maxSize; pos++) {
        for (let groupIdx = 0; groupIdx < sizes.length; groupIdx++) {
            if (pos < sizes[groupIdx]) slots.push(groupIdx);
        }
    }
    return slots;
}

function buildRandomGrouping(participants, sizes) {
    const byId = new Map(participants.map(p => [p.id, p]));
    const fixed = randomToolState.fixedOrder.map(id => byId.get(id)).filter(Boolean);
    const capacity = sizes.reduce((sum, n) => sum + n, 0);
    if (fixed.length > capacity) {
        return { error: `固定人员 ${fixed.length} 人，超过当前分组容量 ${capacity} 人。` };
    }
    const fixedIds = new Set(fixed.map(p => p.id));
    const randomPool = participants.filter(p => !fixedIds.has(p.id));
    shuffleInPlace(randomPool);

    if (fixed.length === 0) {
        const groups = [];
        let cursor = 0;
        sizes.forEach(size => {
            groups.push(randomPool.slice(cursor, cursor + size));
            cursor += size;
        });
        return {
            type: 'groups',
            groups,
            leftover: randomPool.slice(cursor),
            sizes,
            fixedCount: 0
        };
    }

    // 先把指定了组的人放进对应组；其余固定的人（组随机）和随机池再按剩余名额轮流填满。
    const groupCount = sizes.length;
    const pinned = sizes.map(() => []);
    const floating = [];
    for (const participant of fixed) {
        const group = randomToolState.fixedGroup.get(participant.id);
        if (!Number.isInteger(group) || group < 0) { floating.push(participant); continue; }
        if (group >= groupCount) {
            return { error: `${formatRandomParticipant(participant)} 固定在 ${group + 1} 组，但当前只分 ${groupCount} 组。` };
        }
        pinned[group].push(participant);
    }
    // 组的人数（如 5 人分 2 组 = 3 + 2）优先把较大的名额给固定人数多的组；并列时保持随机。
    let finalSizes = sizes;
    if (pinned.some(list => list.length)) {
        const sortedSizes = [...sizes].sort((a, b) => b - a);
        const order = shuffleInPlace(Array.from({ length: groupCount }, (_, idx) => idx))
            .sort((a, b) => pinned[b].length - pinned[a].length);
        finalSizes = Array(groupCount);
        order.forEach((groupIdx, k) => { finalSizes[groupIdx] = sortedSizes[k]; });
    }
    for (let g = 0; g < groupCount; g++) {
        if (pinned[g].length > finalSizes[g]) {
            return { error: `${g + 1}组固定了 ${pinned[g].length} 人，超过该组名额 ${finalSizes[g]} 人。` };
        }
    }
    const groups = pinned.map(list => [...list]);
    const slots = buildRandomSlotOrder(finalSizes.map((size, g) => size - pinned[g].length));
    const openCount = slots.length;
    const selected = [...floating, ...randomPool.slice(0, Math.max(0, openCount - floating.length))];
    selected.forEach((participant, idx) => {
        const groupIdx = slots[idx];
        if (Number.isInteger(groupIdx)) groups[groupIdx].push(participant);
    });
    return {
        type: 'groups',
        groups,
        leftover: randomPool.slice(Math.max(0, openCount - floating.length)),
        sizes: finalSizes,
        fixedCount: fixed.length
    };
}

function formatRandomParticipant(participant) {
    return participant?.label || participant?.rowData?.name || '空位';
}

function formatRandomResultText(result) {
    if (!result) return '';
    if (result.type === 'draw') {
        return `抽签：${(result.picks || []).map(formatRandomParticipant).join('、') || '空'}`;
    }
    if (!Array.isArray(result.groups)) return '';
    const lines = [];
    result.groups.forEach((group, idx) => {
        lines.push(`${idx + 1}组：${group.map(formatRandomParticipant).join('、') || '空'}`);
    });
    if (result.leftover?.length) {
        lines.push(`候补：${result.leftover.map(formatRandomParticipant).join('、')}`);
    }
    return lines.join('\n');
}

function renderRandomResult(result) {
    const box = document.getElementById('random-result');
    if (!box) return;
    if (!result) {
        box.innerHTML = '<div class="random-empty">输入名单后，可以随机分组或者抽签。</div>';
        return;
    }
    if (result.error) {
        box.innerHTML = `<div class="random-error">${escapeHtml(result.error)}</div>`;
        return;
    }
    if (result.type === 'draw') {
        box.innerHTML = `<div class="random-draw-result">抽签结果：<b>${escapeHtml((result.picks || []).map(formatRandomParticipant).join('、') || '空')}</b></div>`;
        return;
    }
    const groupsHtml = result.groups.map((group, idx) => `
        ${idx === 0 ? '<div class="random-success">已生成随机分组。</div>' : ''}
        <div class="random-group">
            <div class="random-group-title">${idx + 1}组 (${group.length}人)</div>
            <div class="random-group-list">
                ${group.map(p => `<span class="random-chip" title="${escapeHtml(formatRandomParticipant(p))}">${escapeHtml(formatRandomParticipant(p))}</span>`).join('') || '<span class="random-empty">空</span>'}
            </div>
        </div>
    `).join('');
    const leftoverHtml = result.leftover?.length ? `
        <div class="random-group">
            <div class="random-group-title">候补/未分配 (${result.leftover.length}人)</div>
            <div class="random-group-list">
                ${result.leftover.map(p => `<span class="random-chip" title="${escapeHtml(formatRandomParticipant(p))}">${escapeHtml(formatRandomParticipant(p))}</span>`).join('')}
            </div>
        </div>` : '';
    box.innerHTML = groupsHtml + leftoverHtml;
}

function requestWebWindowClipboardShot() {
    if (!window.chrome?.webview) return;
    window.requestAnimationFrame(() => {
        setTimeout(() => {
            window.chrome.webview.postMessage({ action: 'cmd_copy_web_window_to_clipboard' });
        }, 80);
    });
}

function runRandomToolGrouping(options = {}) {
    const notify = options.notify !== false;
    const returnError = options.returnError === true;
    if (isMonitoring) {
        const result = { error: '请先停止监控，再进行随机分组。' };
        if (notify) showAlert(`随机分组失败：${result.error}`);
        return returnError ? result : null;
    }

    const participants = getRandomToolParticipants();
    syncRandomFixedState(participants);
    if (participants.length === 0) {
        const result = { error: '当前没有可随机的人员。' };
        randomToolState.lastResult = result;
        renderRandomResult(result);
        if (notify) showAlert(`随机分组失败：${result.error}`);
        return returnError ? result : null;
    }

    const parsed = parseRandomGroupSizes(participants.length);
    if (parsed.error) {
        const result = { error: parsed.error };
        randomToolState.lastResult = result;
        renderRandomResult(result);
        if (notify) showAlert(`随机分组失败：${result.error}`);
        return returnError ? result : null;
    }

    const result = buildRandomGrouping(participants, parsed.sizes);
    randomToolState.lastResult = result;
    renderRandomResult(result);
    if (result.error) {
        if (notify) showAlert(`随机分组失败：${result.error}`);
        return returnError ? result : null;
    }
    if (notify) {
        const assignedCount = result.groups.reduce((sum, group) => sum + group.length, 0);
        const leftoverCount = result.leftover?.length || 0;
        const suffix = leftoverCount > 0 ? `，候补 ${leftoverCount} 人` : '';
        showAlert(
            `随机分组成功：已分成 ${getRandomGroupCountFromSizes(result.sizes)} 组，已分配 ${assignedCount} 人${suffix}。`,
            requestWebWindowClipboardShot
        );
    }
    return result;
}

function applyRandomResultToTeams() {
    if (cloudMatchState?.realtimeFollowing === true) {
        showAlert('正在实时同步其他主播，请先停止实时同步再应用分组。');
        return;
    }
    if (isMonitoring) {
        showAlert('请先停止监控，再应用随机分组。');
        return;
    }
    const result = randomToolState.lastResult && randomToolState.lastResult.type === 'groups' && !randomToolState.lastResult.error
        ? randomToolState.lastResult
        : runRandomToolGrouping({ notify: false, returnError: true });
    if (!result) {
        showAlert('应用失败：当前没有可应用的随机分组结果。');
        return;
    }
    if (result.error) {
        showAlert(`应用失败：${result.error}`);
        return;
    }
    if (result.groups.length !== 2) {
        showAlert('应用失败：只有 2 组结果可以直接应用到红蓝座位。');
        return;
    }
    if (result.groups[0].length > 4 || result.groups[1].length > 4) {
        showAlert('应用失败：红蓝每队最多 4 个座位，请调整分成几组。');
        return;
    }

    resetRandomGroupTransientUi();
    const redRows = Array.from(document.querySelectorAll('#team-red .player-row'));
    const blueRows = Array.from(document.querySelectorAll('#team-blue .player-row'));
    const redPlayers = result.groups[0];
    const bluePlayers = result.groups[1];

    redRows.forEach((row, idx) => setRandomGroupRowData(row, redPlayers[idx]?.rowData || null));
    blueRows.forEach((row, idx) => setRandomGroupRowData(row, bluePlayers[idx]?.rowData || null));
    refreshPickLabels();

    triggerSync();
    showAlert(`应用成功：已写入红蓝座位，共 ${redPlayers.length + bluePlayers.length} 人。`);
}

function parseRandomDrawCount(maxCount) {
    const raw = (document.getElementById('random-draw-count')?.value || '1').trim();
    const count = Number(raw);
    if (!Number.isInteger(count) || count <= 0) {
        return { error: '抽签人数必须是大于 0 的整数。' };
    }
    if (count > maxCount) {
        return { error: `抽签人数 ${count} 人，但当前名单只有 ${maxCount} 人。` };
    }
    return { count };
}

function drawRandomParticipant() {
    const participants = getRandomToolParticipants();
    syncRandomFixedState(participants);
    if (participants.length === 0) {
        const result = { error: '当前没有可抽签的人员。' };
        randomToolState.lastResult = result;
        renderRandomResult(result);
        showAlert(`抽签失败：${result.error}`);
        return;
    }
    const parsed = parseRandomDrawCount(participants.length);
    if (parsed.error) {
        const result = { error: parsed.error };
        randomToolState.lastResult = result;
        renderRandomResult(result);
        showAlert(`抽签失败：${result.error}`);
        return;
    }
    const pool = [...participants];
    shuffleInPlace(pool);
    const result = { type: 'draw', picks: pool.slice(0, parsed.count) };
    randomToolState.lastResult = result;
    renderRandomResult(result);
    showAlert(`抽签成功：${result.picks.map(formatRandomParticipant).join('、')}。`, requestWebWindowClipboardShot);
}

function copyRandomResult() {
    const text = formatRandomResultText(randomToolState.lastResult);
    if (!text) {
        showAlert('复制失败：当前还没有可复制的随机结果。');
        return;
    }
    const notifyCopySuccess = () => showAlert('复制成功：随机结果已复制。');
    const notifyCopyFail = () => showAlert('复制失败：浏览器暂时无法写入剪贴板。');
    const fallbackCopy = () => {
        try {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.left = '-9999px';
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(area);
            if (ok) notifyCopySuccess();
            else notifyCopyFail();
        } catch (e) {
            notifyCopyFail();
        }
    };
    if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).then(notifyCopySuccess).catch(fallbackCopy);
    } else {
        fallbackCopy();
    }
}

function resetRandomToolToInitialState(options = {}) {
    const notify = options.notify !== false;
    const input = document.getElementById('random-roster-input');
    if (input) {
        input.value = buildDefaultRandomRosterLinesFromSeats().join('\n');
    }

    const groupSizesInput = document.getElementById('random-group-sizes');
    if (groupSizesInput) groupSizesInput.value = '2';

    const drawCountInput = document.getElementById('random-draw-count');
    if (drawCountInput) drawCountInput.value = '1';

    randomToolState.fixedIds.clear();
    randomToolState.fixedOrder = [];
    randomToolState.lastResult = null;
    randomToolState.activeSuggestLine = -1;
    document.getElementById('random-roster-suggestions')?.classList.remove('active');
    renderRandomParticipants();
    invalidateRandomToolResult('已恢复到默认名单，可以随机分组或者抽签。');
    if (notify) showAlert('重置成功：随机工具已重新读取当前 8 个座位。');
}

function openRandomTool() {
    if (isMonitoring) {
        showAlert('请先停止监控，再打开随机分组。');
        return;
    }
    resetRandomGroupTransientUi();
    const overlay = document.getElementById('random-tool-overlay');
    if (!overlay) return;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    document.getElementById('btn-random-teams')?.setAttribute('aria-expanded', 'true');
    setMoreControlsOpen(false);
    resetRandomToolToInitialState({ notify: false });
    // Focus the dialog, not the prefilled last name. Tab/click enters roster editing explicitly.
    overlay.querySelector('.random-tool-panel')?.focus({ preventScroll: true });
}

function closeRandomTool() {
    const overlay = document.getElementById('random-tool-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    document.getElementById('btn-random-teams')?.setAttribute('aria-expanded', 'false');
    document.getElementById('random-roster-suggestions')?.classList.remove('active');
}

function shouldPreserveNoAliasInput(inputElem, serverName) {
    if (!inputElem || inputElem.classList.contains('input-error')) return false;

    const currentName = inputElem.value.trim();
    const incomingName = String(serverName || '').trim();
    if (!currentName || incomingName) return false;

    const aliases = uniqueAliasArray([...(playerDB[currentName] || []), ...(savedDB[currentName] || [])]);
    return aliases.length === 0;
}

window.addEventListener('resize', () => {
    if (document.getElementById('more-controls-menu')?.classList.contains('active')) {
        positionMoreControlsMenu();
    }
});

document.getElementById('more-controls-menu')?.addEventListener('focusin', (event) => {
    event.target?.scrollIntoView?.({ block: 'nearest' });
});

const CLOUD_ROOM_NAMES = Object.freeze({
    'li-yong': '李永房',
    'wen-rou': '温柔房',
    '59': '59房'
});
const CLOUD_MATCH_DEFAULT_SERVER_URL = '';
const CLOUD_MATCH_DISPLAY_STATES = new Set(['online', 'reconnecting', 'offline', 'not-joined']);
const cloudRoomNameSegmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'grapheme' }) : null;

function normalizeCloudMatchState(value = {}) {
    const unified = value.unifiedPool && typeof value.unifiedPool === 'object'
        ? value.unifiedPool : {};
    const broadcasters = Array.isArray(value.broadcasters) ? value.broadcasters : [];
    const realtimeRelations = Array.isArray(value.realtimeRelations)
        ? value.realtimeRelations : [];
    const syncHistory = value.syncHistory && typeof value.syncHistory === 'object'
        ? value.syncHistory : {};
    const roomId = value.roomId === 'all-broadcasters' || unified.joined === true
        ? 'all-broadcasters' : (Object.prototype.hasOwnProperty.call(CLOUD_ROOM_NAMES, value.roomId)
            ? value.roomId : '');
    const broadcasterName = String(unified.broadcasterName || value.broadcasterName || '');
    const displayState = CLOUD_MATCH_DISPLAY_STATES.has(value.displayState)
        ? value.displayState : 'not-joined';
    return {
        joined: (value.joined === true || unified.joined === true) && !!roomId,
        roomId,
        roomName: '',
        broadcasterName,
        serverUrl: String(value.serverUrl || CLOUD_MATCH_DEFAULT_SERVER_URL),
        configured: value.configured === true,
        connected: value.connected === true,
        connecting: value.connecting === true,
        reconnecting: value.reconnecting === true,
        displayState,
        displayText: String(value.displayText || (broadcasterName ? '统一在线主播池' : '未连接云端')),
        joining: value.joining === true,
        registering: value.registering === true,
        restoring: value.restoring === true,
        roomConfirmed: value.roomConfirmed === true,
        renaming: value.renaming === true,
        leaving: value.leaving === true,
        lastError: String(value.lastError || ''),
        clientRevision: Math.max(0, Number(value.clientRevision || 0)),
        shouldPrompt: value.shouldPrompt === true,
        syncPanel: normalizeCloudSyncPanel(value.syncPanel),
        unifiedPool: {
            joined: unified.joined === true || (value.joined === true && roomId === 'all-broadcasters'),
            deviceId: String(unified.deviceId || value.deviceId || ''),
            broadcasterName
        },
        broadcasters,
        syncHistory: {
            incoming: Array.isArray(syncHistory.incoming) ? syncHistory.incoming : [],
            outgoing: Array.isArray(syncHistory.outgoing) ? syncHistory.outgoing : [],
            all: Array.isArray(syncHistory.all) ? syncHistory.all : []
        },
        realtimeRelations,
        previewSnapshot: value.previewSnapshot && typeof value.previewSnapshot === 'object'
            ? value.previewSnapshot : null,
        realtimeFollowing: value.realtimeFollowing === true,
        realtimeTargetDeviceId: String(value.realtimeTargetDeviceId || '')
    };
}

function cloudBroadcasterName(deviceId) {
    const normalizedId = String(deviceId || '');
    const member = cloudMatchState?.broadcasters?.find(item =>
        String(item?.deviceId || '') === normalizedId);
    if (member?.broadcasterName) return String(member.broadcasterName);
    const history = cloudMatchState?.syncHistory?.all || [];
    for (const record of history) {
        if (String(record?.sourceDeviceId || '') === normalizedId && record?.sourceName) {
            return String(record.sourceName);
        }
        if (String(record?.targetDeviceId || '') === normalizedId && record?.targetName) {
            return String(record.targetName);
        }
    }
    return normalizedId ? `主播 ·${normalizedId.slice(-4)}` : '未知主播';
}

function cloudBroadcasterTime(seconds, includeDate = false) {
    const value = Number(seconds || 0);
    if (!Number.isFinite(value) || value <= 0) return '暂无快照';
    const date = new Date(value * 1000);
    if (Number.isNaN(date.getTime())) return '时间未知';
    return date.toLocaleString('zh-CN', includeDate ? {
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    } : { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function cloudOfflineElapsed(offlineExpiresAt, nowSeconds = Date.now() / 1000) {
    const expiresAt = Number(offlineExpiresAt || 0);
    if (!Number.isFinite(expiresAt) || expiresAt <= 0) return '离线时间未知';
    const retentionSeconds = 24 * 60 * 60;
    const elapsed = Math.max(0, nowSeconds - (expiresAt - retentionSeconds));
    if (elapsed < 60) return '刚刚离线';
    const hours = Math.floor(elapsed / 3600);
    const minutes = Math.floor((elapsed % 3600) / 60);
    if (hours <= 0) return `离线 ${Math.max(1, minutes)}分钟`;
    return minutes > 0 ? `离线 ${hours}小时${minutes}分` : `离线 ${hours}小时`;
}

function sortBroadcasterDirectory(members, nowSeconds = Date.now() / 1000) {
    const retentionSeconds = 24 * 60 * 60;
    const onlineWindowSeconds = 12 * 60 * 60;
    return [...(members || [])]
        .filter(member => {
            if (member?.online === true) return true;
            const offlineExpiresAt = Number(member?.offlineExpiresAt || 0);
            if (!Number.isFinite(offlineExpiresAt) || offlineExpiresAt <= 0) return false;
            // 离线到期时间 = 最后在线时间 + 24 小时（服务端保留期）。
            // 列表只展示 12 小时内在线过的主播；60 秒容差用于吸收客户端时钟偏差。
            const lastSeenAt = offlineExpiresAt - retentionSeconds;
            const elapsed = nowSeconds - lastSeenAt;
            return elapsed >= -60 && elapsed < onlineWindowSeconds;
        })
        .sort((a, b) => {
            const aOnline = a?.online === true;
            const bOnline = b?.online === true;
            if (aOnline !== bOnline) return aOnline ? -1 : 1;
            const aTime = Number(aOnline ? a?.receivedAt : a?.offlineExpiresAt) || 0;
            const bTime = Number(bOnline ? b?.receivedAt : b?.offlineExpiresAt) || 0;
            if (aTime !== bTime) return bTime - aTime;
            return String(a?.broadcasterName || '').localeCompare(
                String(b?.broadcasterName || ''), 'zh-Hans-CN');
        });
}

function cloudRelationSummary(deviceId) {
    const id = String(deviceId || '');
    const history = cloudMatchState?.syncHistory?.all || [];
    const relations = cloudMatchState?.realtimeRelations || [];
    const syncedBy = new Set();
    const syncedTargets = new Set();
    const realtimeViewers = new Set();
    const realtimeTargets = new Set();
    history.forEach(record => {
        if (String(record?.sourceDeviceId || '') === id) {
            syncedBy.add(String(record?.targetName || cloudBroadcasterName(record?.targetDeviceId)));
        }
        if (String(record?.targetDeviceId || '') === id) {
            syncedTargets.add(String(record?.sourceName || cloudBroadcasterName(record?.sourceDeviceId)));
        }
    });
    relations.forEach(relation => {
        if (String(relation?.targetDeviceId || '') === id) {
            realtimeViewers.add(String(relation?.viewerName || cloudBroadcasterName(relation?.viewerDeviceId)));
        }
        if (String(relation?.viewerDeviceId || '') === id) {
            realtimeTargets.add(String(relation?.targetName || cloudBroadcasterName(relation?.targetDeviceId)));
        }
    });
    return {
        syncedBy: [...syncedBy],
        syncedTargets: [...syncedTargets],
        realtimeViewers: [...realtimeViewers],
        realtimeTargets: [...realtimeTargets]
    };
}

function cloudReverseSyncBlocked(targetDeviceId) {
    const selfId = String(cloudMatchState?.unifiedPool?.deviceId || '');
    const targetId = String(targetDeviceId || '');
    if (!selfId || !targetId) return false;
    return (cloudMatchState?.realtimeRelations || []).some(relation =>
        String(relation?.viewerDeviceId || '') === targetId &&
        String(relation?.targetDeviceId || '') === selfId);
}

function appendBroadcasterRelation(container, text, kind = '') {
    const tag = document.createElement('span');
    tag.className = `broadcaster-relation-tag ${kind}`.trim();
    tag.textContent = text;
    container.appendChild(tag);
}

const BM_AVATAR_COLORS = ['#e05260', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#14b8a6'];
const BM_SIDEBAR_BASE_WIDTH = 280;
let bmOfflineExpanded = false;
let bmLastRenderSignature = '';
let bmLastFocusPairKey = '';
let bmLastViewModel = null;
let bmSvgMarkerSeq = 0;
let bmLastReportedExtraWidth = -1;

function syncBroadcasterSidebarWidthForDepth(maxDepth) {
    const depth = Math.max(0, Number(maxDepth) || 0);
    // 0~1级用默认 280px；2级用 312px(+32)；3级及以上封顶 428px(+148)，由宿主窗口同步扩宽，绝不压缩左侧
    const targetWidth = depth >= 3 ? 428 : (depth === 2 ? 312 : BM_SIDEBAR_BASE_WIDTH);
    const extraWidth = Math.max(0, targetWidth - BM_SIDEBAR_BASE_WIDTH);
    document.documentElement.style.setProperty('--bm-sidebar-width', `${targetWidth}px`);
    if (extraWidth !== bmLastReportedExtraWidth) {
        bmLastReportedExtraWidth = extraWidth;
        window.chrome?.webview?.postMessage({
            action: 'cmd_set_broadcaster_sidebar_extra_width',
            extraWidth
        });
    }
}

function normalizeBroadcasterVersionText(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return '';
    const clean = raw.replace(/[^0-9A-Za-z._+-]/g, '').slice(0, 24);
    return clean ? (/^v/i.test(clean) ? clean : `v${clean}`) : '';
}

function cloudBroadcasterVersionText(member) {
    return normalizeBroadcasterVersionText(member?.clientVersion);
}

function setTextIfChanged(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
}

function bmAvatarColor(name, online) {
    if (!online) return '#64748b';
    let hash = 0;
    for (const ch of String(name || '?')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return BM_AVATAR_COLORS[hash % BM_AVATAR_COLORS.length];
}

function bmLocalClientVersionText() {
    const el = document.getElementById('rd-version');
    const txt = el ? el.textContent.trim() : '';
    return normalizeBroadcasterVersionText(txt);
}

function buildBroadcasterViewModel(state) {
    const selfId = String(state?.unifiedPool?.deviceId || '');
    const selfNameRaw = String(state?.broadcasterName || state?.unifiedPool?.broadcasterName || '本机').trim() || '本机';
    const rawList = sortBroadcasterDirectory(state?.broadcasters || []);
    const rawById = new Map();
    rawList.forEach(item => {
        const id = String(item?.deviceId || '');
        if (id) rawById.set(id, item);
    });

    const localLan = (typeof keyMappingSettings !== 'undefined' && keyMappingSettings?.lan) ? keyMappingSettings.lan : null;
    const rawRelations = Array.isArray(state?.realtimeRelations) ? state.realtimeRelations : [];
    const relationNodeSet = new Set();
    rawRelations.forEach(rel => {
        const tid = String(rel?.targetDeviceId || '');
        const vid = String(rel?.viewerDeviceId || '');
        if (tid) relationNodeSet.add(tid);
        if (vid) relationNodeSet.add(vid);
    });

    const nodeMap = new Map();
    rawList.forEach(item => {
        const id = String(item?.deviceId || '');
        if (!id) return;
        const lp = item?.lanPeer && item.lanPeer.connected && item.lanPeer.peerName ? item.lanPeer : null;
        nodeMap.set(id, {
            id,
            name: String(item?.broadcasterName || '未命名主播'),
            ver: cloudBroadcasterVersionText(item),
            online: item?.online === true,
            hasSnapshot: Number(item?.snapshotRevision || 0) > 0,
            snapshotRevision: Number(item?.snapshotRevision || 0),
            receivedAt: Number(item?.receivedAt || 0),
            offlineExpiresAt: Number(item?.offlineExpiresAt || 0),
            updatedAtText: Number(item?.snapshotRevision || 0) > 0
                ? cloudBroadcasterTime(item?.receivedAt)
                : '暂无快照',
            offlineText: item?.online === true ? '' : cloudOfflineElapsed(item?.offlineExpiresAt),
            isSelf: !!selfId && id === selfId,
            lanRole: lp?.role || '',
            dualPeer: lp ? String(lp.peerName || '').trim() : '',
            dualPeerVer: lp ? normalizeBroadcasterVersionText(lp.peerVersion) : '',
            dualPeerDeviceId: lp && lp.peerDeviceId && lp.peerDeviceId !== id ? String(lp.peerDeviceId) : '',
        });
    });

    // 确保本机节点存在于 nodeMap（用于思维导图、双机合并与悬浮详情）
    if (selfId) {
        const existingSelf = nodeMap.get(selfId);
        const selfVer = existingSelf?.ver || bmLocalClientVersionText();
        const selfNode = existingSelf || {
            id: selfId,
            name: selfNameRaw,
            ver: selfVer,
            online: state?.connected === true,
            hasSnapshot: true,
            snapshotRevision: 0,
            receivedAt: 0,
            offlineExpiresAt: 0,
            updatedAtText: '实时',
            offlineText: '',
            isSelf: true,
            lanRole: '',
            dualPeer: '',
            dualPeerVer: '',
            dualPeerDeviceId: '',
        };
        selfNode.isSelf = true;
        if (!selfNode.name) selfNode.name = selfNameRaw;
        if (!selfNode.ver) selfNode.ver = selfVer;
        if (localLan?.connected && localLan?.remoteDeviceName) {
            const localPeerId = String(localLan.remoteCloudDeviceId || '').trim();
            const linkedCloud = localPeerId && localPeerId !== selfId ? nodeMap.get(localPeerId) : null;
            if (!selfNode.dualPeer) {
                selfNode.dualPeer = linkedCloud?.name || String(localLan.remoteDeviceName).trim();
            }
            if (!selfNode.dualPeerVer) {
                selfNode.dualPeerVer = linkedCloud?.ver || normalizeBroadcasterVersionText(localLan.remoteClientVersion) || selfNode.ver;
            }
            if (!selfNode.dualPeerDeviceId && localPeerId && localPeerId !== selfId) {
                selfNode.dualPeerDeviceId = localPeerId;
            }
            if (!selfNode.lanRole) selfNode.lanRole = localLan.role === 'client' ? 'client' : 'server';
        }
        nodeMap.set(selfId, selfNode);
    }

    // 若局域网双机两端同时连上云端，自动合并为一个节点/一张卡片，避免重复出现两条
    const aliasToPrimary = new Map();
    const foldedIds = new Set();
    const scorePrimary = (node) => {
        let s = 0;
        if (node.isSelf) s += 10000;
        if (relationNodeSet.has(node.id)) s += 1000;
        if (node.lanRole === 'server') s += 100;
        if (node.hasSnapshot) s += 50;
        s += Math.min(40, Math.floor((node.receivedAt || 0) / 1e8));
        return s;
    };
    for (const node of [...nodeMap.values()]) {
        if (foldedIds.has(node.id) || !node.online) continue;
        const peerId = node.dualPeerDeviceId;
        if (!peerId || peerId === node.id || foldedIds.has(peerId)) continue;
        const peer = nodeMap.get(peerId);
        if (!peer || !peer.online) continue;
        const aScore = scorePrimary(node);
        const bScore = scorePrimary(peer);
        const primary = aScore >= bScore ? node : peer;
        const secondary = primary === node ? peer : node;
        primary.dualPeer = secondary.name || primary.dualPeer;
        primary.dualPeerVer = secondary.ver || primary.dualPeerVer || primary.ver;
        primary.dualPeerDeviceId = secondary.id;
        if (!primary.hasSnapshot && secondary.hasSnapshot) {
            primary.hasSnapshot = true;
            primary.snapshotRevision = secondary.snapshotRevision;
            primary.receivedAt = secondary.receivedAt;
            primary.updatedAtText = secondary.updatedAtText;
        }
        foldedIds.add(secondary.id);
        aliasToPrimary.set(secondary.id, primary.id);
    }

    const resolveId = (id) => {
        const clean = String(id || '');
        return aliasToPrimary.get(clean) || clean;
    };

    // 构建多主源多级级联森林
    const parentOf = new Map();
    const childrenOf = new Map();
    const graphNodeIds = new Set();
    rawRelations.forEach(rel => {
        const tid = resolveId(rel?.targetDeviceId);
        const vid = resolveId(rel?.viewerDeviceId);
        if (!tid || !vid || tid === vid) return;
        if (!nodeMap.has(tid)) {
            nodeMap.set(tid, {
                id: tid,
                name: String(rel?.targetName || cloudBroadcasterName(tid)),
                ver: '',
                online: true,
                hasSnapshot: true,
                snapshotRevision: 1,
                receivedAt: 0,
                offlineExpiresAt: 0,
                updatedAtText: '实时',
                offlineText: '',
                isSelf: !!selfId && tid === selfId,
                lanRole: '',
                dualPeer: '',
                dualPeerVer: '',
                dualPeerDeviceId: '',
            });
        }
        if (!nodeMap.has(vid)) {
            nodeMap.set(vid, {
                id: vid,
                name: String(rel?.viewerName || cloudBroadcasterName(vid)),
                ver: '',
                online: true,
                hasSnapshot: true,
                snapshotRevision: 1,
                receivedAt: 0,
                offlineExpiresAt: 0,
                updatedAtText: '实时',
                offlineText: '',
                isSelf: !!selfId && vid === selfId,
                lanRole: '',
                dualPeer: '',
                dualPeerVer: '',
                dualPeerDeviceId: '',
            });
        }
        parentOf.set(vid, tid);
        if (!childrenOf.has(tid)) childrenOf.set(tid, []);
        if (!childrenOf.get(tid).includes(vid)) childrenOf.get(tid).push(vid);
        graphNodeIds.add(tid);
        graphNodeIds.add(vid);
    });

    const roots = [...graphNodeIds].filter(id => !parentOf.has(id));
    const reached = new Set();
    const markTree = (id) => {
        if (reached.has(id)) return;
        reached.add(id);
        (childrenOf.get(id) || []).forEach(markTree);
    };
    roots.forEach(markTree);
    graphNodeIds.forEach(id => {
        if (!reached.has(id)) {
            roots.push(id);
            markTree(id);
        }
    });

    const measureSubtree = (id, seen = new Set()) => {
        if (seen.has(id)) return { depth: 1, count: 0, hasMe: false };
        seen.add(id);
        const kids = childrenOf.get(id) || [];
        let maxChildDepth = 0;
        let total = 1;
        let hasMe = !!selfId && id === selfId;
        kids.forEach(kid => {
            const sub = measureSubtree(kid, seen);
            if (sub.depth > maxChildDepth) maxChildDepth = sub.depth;
            total += sub.count;
            if (sub.hasMe) hasMe = true;
        });
        return { depth: 1 + maxChildDepth, count: total, hasMe };
    };

    const trees = roots.map(rootId => ({ rootId, ...measureSubtree(rootId) }))
        .sort((a, b) => Number(b.hasMe) - Number(a.hasMe) || b.count - a.count);
    const maxDepth = trees.reduce((acc, t) => Math.max(acc, t.depth), 0);

    // 独立主播列表（排除本机、已合并折叠的副机、以及已在思维导图中的节点）
    const others = [];
    for (const item of rawList) {
        const id = String(item?.deviceId || '');
        if (!id || id === selfId || foldedIds.has(id) || graphNodeIds.has(id)) continue;
        const node = nodeMap.get(id);
        if (node) others.push(node);
    }
    const onlineOthers = others.filter(n => n.online);
    const offlineOthers = others.filter(n => !n.online);

    const totalOtherVisible = [...nodeMap.values()].filter(n => !n.isSelf && !foldedIds.has(n.id));
    const totalOnlineCount = totalOtherVisible.filter(n => n.online).length;
    const totalOfflineCount = totalOtherVisible.length - totalOnlineCount;

    return {
        selfId,
        selfName: selfNameRaw,
        connected: state?.connected === true,
        nodeMap,
        aliasToPrimary,
        forest: { trees, parentOf, childrenOf, allNodes: graphNodeIds, maxDepth },
        onlineOthers,
        offlineOthers,
        totalOnlineCount,
        totalOfflineCount,
    };
}

function bmTraceUpstreamNames(id, vm) {
    const chain = [];
    const seen = new Set([id]);
    let cur = vm.forest.parentOf.get(id);
    while (cur && !seen.has(cur)) {
        seen.add(cur);
        const info = vm.nodeMap.get(cur);
        chain.unshift(info ? (info.isSelf ? `我（${info.name}）` : info.name) : cur);
        cur = vm.forest.parentOf.get(cur);
    }
    return chain;
}

function bmRenderBranchHtml(nodeId, depth, vm, visited) {
    if (visited.has(nodeId)) return '';
    visited.add(nodeId);
    const info = vm.nodeMap.get(nodeId) || { id: nodeId, name: nodeId, online: true, isSelf: false };
    const kids = (vm.forest.childrenOf.get(nodeId) || []).filter(cid => !visited.has(cid));
    const hasKids = kids.length > 0;
    const isMe = info.isSelf === true;
    const isDual = !!info.dualPeer;
    const role = depth === 0 ? 'root' : (hasKids ? 'relay' : 'leaf');
    const primaryName = isMe ? (depth > 0 ? '我' : '我（本机）') : info.name;

    const line1Right = (isMe && depth > 0)
        ? '<button type="button" class="bm-stop-btn" data-bm-stop="1" title="停止实时同步">停止</button>'
        : (role === 'root'
            ? `<span class="bm-pill ${isMe ? 'me' : ''}">主源</span>`
            : (role === 'relay' ? '<span class="bm-pill relay">中转</span>' : ''));

    return `<div class="bm-branch" data-branch-node="${escapeHtml(nodeId)}">`
        + `<div class="bm-node role-${role}${isMe ? ' is-me' : ''}${isDual ? ' is-dual' : ''}${hasKids ? ' has-children' : ''}"`
        + ` data-node-id="${escapeHtml(nodeId)}" data-role="${role}" data-is-me="${isMe ? '1' : '0'}" data-bm-preview="${escapeHtml(nodeId)}">`
        + `<div class="bm-node-row">`
        + `<span class="bm-node-left"><span class="bm-dot${info.online ? '' : ' offline-dot'}"></span><span class="bm-name">${escapeHtml(primaryName)}</span></span>`
        + line1Right
        + `</div>`
        + (isDual
            ? `<div class="bm-node-row">`
              + `<span class="bm-node-left"><span class="bm-dot dual-dot"></span><span class="bm-name peer-name">${escapeHtml(info.dualPeer)}</span></span>`
              + `<span class="bm-pill dual">双机</span>`
              + `</div>`
            : '')
        + `</div>`
        + (hasKids
            ? `<div class="bm-children">${kids.map(cid => bmRenderBranchHtml(cid, depth + 1, vm, visited)).join('')}</div>`
            : '')
        + `</div>`;
}

function bmRenderTreesHtml(vm) {
    return vm.forest.trees.map((tree) => `<div class="bm-tree" data-root="${escapeHtml(tree.rootId)}">`
        + `<svg class="bm-svg"></svg>`
        + bmRenderBranchHtml(tree.rootId, 0, vm, new Set())
        + `</div>`).join('');
}

function bmDrawTreeArrows(container, vm) {
    if (!container || !vm) return;
    const ns = 'http://www.w3.org/2000/svg';
    const styles = getComputedStyle(document.documentElement);
    const cDefault = styles.getPropertyValue('--bm-edge-default').trim() || '#c9780a';
    const cMe = styles.getPropertyValue('--bm-edge-me').trim() || '#0284c7';
    const cHost = styles.getPropertyValue('--bm-edge-host').trim() || '#16a34a';
    const cRelay = styles.getPropertyValue('--bm-edge-relay').trim() || '#7c3aed';

    container.querySelectorAll('.bm-tree').forEach(treeEl => {
        const svg = treeEl.querySelector(':scope > .bm-svg');
        if (!svg) return;
        const tRect = treeEl.getBoundingClientRect();
        if (!tRect.width || !tRect.height) return;

        svg.setAttribute('viewBox', `0 0 ${tRect.width} ${tRect.height}`);
        svg.innerHTML = '';

        const defs = document.createElementNS(ns, 'defs');
        const makeMarker = (color) => {
            const id = `bm-arr-${++bmSvgMarkerSeq}`;
            const mk = document.createElementNS(ns, 'marker');
            mk.setAttribute('id', id);
            mk.setAttribute('viewBox', '0 0 10 10');
            mk.setAttribute('refX', '8.2');
            mk.setAttribute('refY', '5');
            mk.setAttribute('markerWidth', '5.5');
            mk.setAttribute('markerHeight', '5.5');
            mk.setAttribute('orient', 'auto');
            const p = document.createElementNS(ns, 'path');
            p.setAttribute('d', 'M 0 1.4 L 9 5 L 0 8.6 z');
            p.setAttribute('fill', color);
            mk.appendChild(p);
            defs.appendChild(mk);
            return id;
        };
        const mDefault = makeMarker(cDefault);
        const mMe = makeMarker(cMe);
        const mHost = makeMarker(cHost);
        const mRelay = makeMarker(cRelay);
        svg.appendChild(defs);

        const edges = [];
        treeEl.querySelectorAll('.bm-branch').forEach(branch => {
            const parentNode = branch.querySelector(':scope > .bm-node');
            const childrenBox = branch.querySelector(':scope > .bm-children');
            if (!parentNode || !childrenBox) return;

            const pId = parentNode.dataset.nodeId;
            const pRole = parentNode.dataset.role;
            const pIsMe = parentNode.dataset.isMe === '1';
            const pRect = parentNode.getBoundingClientRect();
            const sx = pRect.right - tRect.left + 1;
            const sy = pRect.top + pRect.height / 2 - tRect.top;

            childrenBox.querySelectorAll(':scope > .bm-branch > .bm-node').forEach(childNode => {
                const cId = childNode.dataset.nodeId;
                const cIsMe = childNode.dataset.isMe === '1';
                const cRect = childNode.getBoundingClientRect();
                const ex = cRect.left - tRect.left - 2;
                const ey = cRect.top + cRect.height / 2 - tRect.top;
                const spanX = Math.max(10, ex - sx);
                const dy = ey - sy;
                let d;
                if (Math.abs(dy) < 2) {
                    d = `M ${sx} ${sy} L ${ex} ${ey}`;
                } else {
                    const midX = sx + Math.round(spanX * 0.42);
                    const dir = dy > 0 ? 1 : -1;
                    const r = Math.min(7, Math.abs(dy) / 2, Math.max(2, midX - sx - 1), Math.max(2, ex - midX - 6));
                    d = `M ${sx} ${sy} L ${midX - r} ${sy} Q ${midX} ${sy} ${midX} ${sy + dir * r} L ${midX} ${ey - dir * r} Q ${midX} ${ey} ${midX + r} ${ey} L ${ex} ${ey}`;
                }

                let color = cDefault;
                let marker = mDefault;
                if (cIsMe) { color = cMe; marker = mMe; }
                else if (pIsMe && pRole === 'root') { color = cHost; marker = mHost; }
                else if (pRole === 'relay') { color = cRelay; marker = mRelay; }

                const g = document.createElementNS(ns, 'g');
                g.setAttribute('class', 'bm-edge-group');
                g.dataset.from = pId;
                g.dataset.to = cId;

                const base = document.createElementNS(ns, 'path');
                base.setAttribute('d', d);
                base.setAttribute('class', 'bm-edge-base');
                base.setAttribute('stroke', color);

                const flow = document.createElementNS(ns, 'path');
                flow.setAttribute('d', d);
                flow.setAttribute('class', 'bm-edge-flow');
                flow.setAttribute('stroke', color);
                flow.setAttribute('marker-end', `url(#${marker})`);

                g.appendChild(base);
                g.appendChild(flow);
                svg.appendChild(g);
                edges.push({ from: pId, to: cId, el: g });
            });
        });

        const getLineage = (startId) => {
            const set = new Set([startId]);
            let cur = startId;
            const upSeen = new Set([cur]);
            while (vm.forest.parentOf.has(cur)) {
                const p = vm.forest.parentOf.get(cur);
                if (upSeen.has(p)) break;
                upSeen.add(p);
                set.add(p);
                cur = p;
            }
            const down = (id) => {
                (vm.forest.childrenOf.get(id) || []).forEach(k => {
                    if (!set.has(k)) { set.add(k); down(k); }
                });
            };
            down(startId);
            return set;
        };

        treeEl.querySelectorAll('.bm-node').forEach(node => {
            node.addEventListener('mouseenter', () => {
                const lineage = getLineage(node.dataset.nodeId);
                edges.forEach(e => {
                    const hit = lineage.has(e.from) && lineage.has(e.to);
                    e.el.classList.toggle('active', hit);
                    e.el.classList.toggle('dim', !hit);
                });
                treeEl.querySelectorAll('.bm-node').forEach(n => {
                    n.classList.toggle('highlighted', lineage.has(n.dataset.nodeId));
                });
            });
            node.addEventListener('mouseleave', () => {
                edges.forEach(e => e.el.classList.remove('active', 'dim'));
                treeEl.querySelectorAll('.bm-node').forEach(n => n.classList.remove('highlighted'));
            });
        });
    });
}

// 动态分配右侧栏垂直高度：
// 1) 击杀动态有数据优先显示（0条收1行让出3条空位、1条显1条让出2条空位、2条显2条让出1条空位、3+条显3条）；
// 2) 没有其他独立在线主播时自动隐藏空区块让出高度；
// 3) 有多个其他独立在线主播且空间紧张时，优先保障「实时同步中」图谱高度，
//    「其他在线主播」最多占前 2 条卡片高度并在内部滚动，绝不侵占图谱视野；图谱矮时剩余空间自动还给在线列表。
function syncBroadcasterVerticalBudget() {
    const sidebar = document.getElementById('broadcaster-sidebar');
    const scrollArea = document.getElementById('broadcaster-scroll-area');
    const mmCanvas = document.getElementById('broadcaster-mindmap-canvas');
    const mmHead = document.getElementById('broadcaster-mindmap-head');
    const listSection = document.querySelector('#broadcaster-sidebar .broadcaster-list-section');
    const listHeading = listSection?.querySelector('.broadcaster-section-heading');
    const listEl = document.getElementById('broadcaster-list');
    const offlineWrap = document.getElementById('broadcaster-offline-wrap');
    const feedSection = document.querySelector('#broadcaster-sidebar .rd-feed');
    const feedList = document.getElementById('rd-feed-list');
    const feedCount = document.getElementById('rd-feed-count');
    if (!sidebar || !scrollArea || !feedSection) return;

    const events = (typeof recentEvents !== 'undefined' && Array.isArray(recentEvents)) ? recentEvents : [];
    const shownRows = Math.min(3, events.length);
    const rowHeightFor = (rows) => (rows <= 0 ? 0 : rows * 30 + (rows - 1) * 5 + 2);

    const isEmpty = events.length === 0;
    feedSection.classList.toggle('is-empty', isEmpty);
    feedSection.classList.remove('is-yielded');
    if (feedList) {
        feedList.style.setProperty('--bm-feed-max-height', `${rowHeightFor(shownRows)}px`);
    }
    if (feedCount) {
        feedCount.textContent = isEmpty ? '暂无击杀记录' : `${events.length} 条`;
    }

    const hasGraph = !!(mmCanvas && !mmCanvas.hidden && mmCanvas.childElementCount > 0);
    if (!hasGraph) {
        if (mmCanvas) mmCanvas.style.setProperty('--bm-mm-max-height', '272px');
        if (listEl) listEl.style.removeProperty('--bm-others-max-height');
        return;
    }

    const sbH = sidebar.clientHeight;
    const headerH = document.querySelector('#broadcaster-sidebar .broadcaster-sidebar-header')?.offsetHeight || 42;
    const selfH = (document.getElementById('broadcaster-self')?.offsetHeight || 28) + 8;
    const totalAvailable = sbH - headerH - selfH;
    if (totalAvailable <= 120) return;

    const mmHeadH = (mmHead?.offsetHeight || 20) + 6;
    const hasVisibleOthers = !!(listSection && !listSection.hidden && listEl);
    const othersHeadH = hasVisibleOthers ? ((listHeading?.offsetHeight || 18) + 6 + 10) : 0;
    // 离线主播自然跟在内容最末尾，不再提前扣除固定预留高度
    const scrollChrome = 22;
    const feedHeaderCollapsedH = 32;
    const feedFullExtraChrome = 12;
    const feedTotalH = shownRows > 0
        ? (feedHeaderCollapsedH + feedFullExtraChrome + rowHeightFor(shownRows))
        : feedHeaderCollapsedH;

    const combinedRoom = Math.max(
        110,
        Math.floor(totalAvailable - scrollChrome - mmHeadH - othersHeadH - feedTotalH)
    );

    // 测量图谱自然高度
    const prevMmMax = mmCanvas.style.maxHeight;
    mmCanvas.style.maxHeight = 'none';
    const graphNaturalH = Math.ceil(mmCanvas.scrollHeight) + 2;
    mmCanvas.style.maxHeight = prevMmMax;

    if (!hasVisibleOthers) {
        mmCanvas.style.setProperty('--bm-mm-max-height', `${combinedRoom}px`);
        return;
    }

    // 测量其他在线主播列表自然高度与前 2 条卡片高度
    const prevListMax = listEl.style.maxHeight;
    listEl.style.maxHeight = 'none';
    const listNaturalH = Math.ceil(listEl.scrollHeight);
    const cards = Array.from(listEl.querySelectorAll(':scope > .bm-card'));
    const twoCardsH = cards.length >= 2
        ? Math.ceil(cards[0].offsetHeight + cards[1].offsetHeight + 5)
        : (cards.length === 1 ? Math.ceil(cards[0].offsetHeight) : listNaturalH);
    listEl.style.maxHeight = prevListMax;

    if (graphNaturalH + listNaturalH <= combinedRoom) {
        mmCanvas.style.setProperty('--bm-mm-max-height', `${combinedRoom}px`);
        listEl.style.removeProperty('--bm-others-max-height');
        return;
    }

    const baseOthersCap = Math.min(listNaturalH, twoCardsH);
    const graphAlloc = Math.max(100, combinedRoom - baseOthersCap);
    const actualGraphUsed = Math.min(graphNaturalH, graphAlloc);
    const finalOthersCap = Math.max(baseOthersCap, combinedRoom - actualGraphUsed);

    mmCanvas.style.setProperty('--bm-mm-max-height', `${graphAlloc}px`);
    listEl.style.setProperty('--bm-others-max-height', `${finalOthersCap}px`);
}

function redrawBroadcasterMindmapArrows() {
    if (!bmLastViewModel) return;
    const mm = document.getElementById('broadcaster-mindmap-canvas');
    if (mm && !mm.hidden) bmDrawTreeArrows(mm, bmLastViewModel);
    const zoomOverlay = document.getElementById('broadcaster-zoom-overlay');
    const zc = document.getElementById('broadcaster-zoom-canvas');
    if (zoomOverlay?.classList.contains('open') && zc) bmDrawTreeArrows(zc, bmLastViewModel);
}

function bmCenterViewportOnSelfPair(canvas, vm, smooth = false) {
    if (!canvas || !vm || !vm.selfId) return;
    const meNode = canvas.querySelector(`.bm-node[data-node-id="${CSS.escape(vm.selfId)}"]`);
    if (!meNode) {
        if (smooth) canvas.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
        else { canvas.scrollLeft = 0; canvas.scrollTop = 0; }
        return;
    }
    const parentId = vm.forest.parentOf.get(vm.selfId);
    const pairNode = parentId ? canvas.querySelector(`.bm-node[data-node-id="${CSS.escape(parentId)}"]`) : null;
    const cRect = canvas.getBoundingClientRect();
    const mRect = meNode.getBoundingClientRect();
    let minLeft = mRect.left - cRect.left + canvas.scrollLeft;
    let maxRight = mRect.right - cRect.left + canvas.scrollLeft;
    if (pairNode) {
        const pRect = pairNode.getBoundingClientRect();
        minLeft = Math.min(minLeft, pRect.left - cRect.left + canvas.scrollLeft);
        maxRight = Math.max(maxRight, pRect.right - cRect.left + canvas.scrollLeft);
    }
    const pairCenter = (minLeft + maxRight) / 2;
    const targetLeft = Math.max(0, Math.round(pairCenter - canvas.clientWidth / 2));
    if (smooth) canvas.scrollTo({ left: targetLeft, top: 0, behavior: 'smooth' });
    else { canvas.scrollLeft = targetLeft; canvas.scrollTop = 0; }
}

function bmBindDragScroll(canvas) {
    if (!canvas || canvas.dataset.bmDragBound === '1') return;
    canvas.dataset.bmDragBound = '1';
    let down = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    let dragged = false;
    canvas.addEventListener('mousedown', e => {
        if (e.button !== 0 || e.target.closest('button')) return;
        down = true;
        dragged = false;
        startX = e.pageX;
        startY = e.pageY;
        startLeft = canvas.scrollLeft;
        startTop = canvas.scrollTop;
        canvas.classList.add('dragging');
    });
    window.addEventListener('mousemove', e => {
        if (!down) return;
        const dx = e.pageX - startX;
        const dy = e.pageY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragged = true;
        canvas.scrollLeft = startLeft - dx;
        canvas.scrollTop = startTop - dy;
    });
    window.addEventListener('mouseup', () => {
        if (!down) return;
        down = false;
        canvas.classList.remove('dragging');
        if (dragged) {
            canvas.dataset.bmJustDragged = '1';
            setTimeout(() => { delete canvas.dataset.bmJustDragged; }, 80);
        }
    });
}

function showBroadcasterHoverPopover(anchorEl, deviceId) {
    const pop = document.getElementById('broadcaster-hover-popover');
    const vm = bmLastViewModel;
    if (!pop || !vm) return;
    const info = vm.nodeMap.get(deviceId);
    if (!info) return;

    const upstream = bmTraceUpstreamNames(deviceId, vm);
    const children = (vm.forest.childrenOf.get(deviceId) || []).map(cid => {
        const c = vm.nodeMap.get(cid);
        return c ? (c.isSelf ? `我（${c.name}）` : c.name) : cid;
    });
    const relSummary = cloudRelationSummary(deviceId);
    const peerRelSummary = info.dualPeerDeviceId ? cloudRelationSummary(info.dualPeerDeviceId) : null;
    const syncedBySet = new Set([...(relSummary.syncedBy || []), ...(peerRelSummary?.syncedBy || [])]);
    const syncedTargetsSet = new Set([...(relSummary.syncedTargets || []), ...(peerRelSummary?.syncedTargets || [])]);

    let rows = '';
    const mainVerPart = info.ver ? `（${info.ver}）` : '';
    rows += `<div class="bm-hp-row"><span class="bm-hp-k">主节点全名</span><span class="bm-hp-v">${escapeHtml(info.name + mainVerPart)}</span></div>`;
    if (info.dualPeer) {
        const peerVerPart = info.dualPeerVer ? `（${info.dualPeerVer}）` : '';
        rows += `<div class="bm-hp-row"><span class="bm-hp-k">双机协同端</span><span class="bm-hp-v dual">${escapeHtml(info.dualPeer + peerVerPart)}</span></div>`;
        rows += `<div class="bm-hp-row"><span class="bm-hp-k">协同状态</span><span class="bm-hp-v dual">局域网双机同步中</span></div>`;
    }
    const updateStatusText = info.online
        ? (info.hasSnapshot ? `在线 · ${info.updatedAtText}` : '在线 · 暂无比赛快照')
        : `${info.offlineText || '离线'} · ${info.updatedAtText}`;
    rows += `<div class="bm-hp-row"><span class="bm-hp-k">数据更新</span><span class="bm-hp-v">${escapeHtml(updateStatusText)}</span></div>`;

    if (upstream.length || children.length || syncedBySet.size || syncedTargetsSet.size) {
        rows += `<div class="bm-hp-div"></div>`;
        if (upstream.length) {
            rows += `<div class="bm-hp-row"><span class="bm-hp-k">上游来源</span><span class="bm-hp-v follow">${escapeHtml(upstream.join(' → '))}</span></div>`;
        }
        if (children.length) {
            rows += `<div class="bm-hp-row"><span class="bm-hp-k">向下推送</span><span class="bm-hp-v relay">${escapeHtml(children.join('、'))}</span></div>`;
        }
        if (syncedBySet.size) {
            rows += `<div class="bm-hp-row"><span class="bm-hp-k">历史同步</span><span class="bm-hp-v">${escapeHtml(`曾被 ${[...syncedBySet].join('、')} 同步`)}</span></div>`;
        }
        if (syncedTargetsSet.size) {
            rows += `<div class="bm-hp-row"><span class="bm-hp-k">同步记录</span><span class="bm-hp-v">${escapeHtml(`同步过 ${[...syncedTargetsSet].join('、')}`)}</span></div>`;
        }
    }

    const footText = info.isSelf
        ? '当前本机客户端节点'
        : (info.hasSnapshot ? '点击打开比赛数据预览与同步操作' : '该主播当前暂无可预览快照');

    pop.innerHTML = `<div class="bm-hp-head">`
        + `<span class="bm-hp-title">${escapeHtml(info.isSelf ? `本机 · ${info.name}` : info.name)}</span>`
        + `<span class="bm-hp-status${info.online ? '' : ' offline'}">${info.online ? '在线' : '离线'}</span>`
        + `</div>${rows}<div class="bm-hp-foot">${escapeHtml(footText)}</div>`;

    const rect = anchorEl.getBoundingClientRect();
    pop.classList.add('show');
    pop.setAttribute('aria-hidden', 'false');
    const popW = pop.offsetWidth || 256;
    const popH = pop.offsetHeight || 140;
    let left = rect.left - popW - 10;
    if (left < 10) left = Math.min(window.innerWidth - popW - 10, rect.right + 10);
    let top = rect.top + rect.height / 2 - popH / 2;
    top = Math.max(10, Math.min(window.innerHeight - popH - 10, top));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
}

function hideBroadcasterHoverPopover() {
    const pop = document.getElementById('broadcaster-hover-popover');
    if (pop) {
        pop.classList.remove('show');
        pop.setAttribute('aria-hidden', 'true');
    }
}

function bmRenderCardHtml(node) {
    const isDual = !!node.dualPeer;
    const firstChar = Array.from(node.name || '?')[0] || '?';
    const avBg = bmAvatarColor(node.name, node.online);
    const summary = cloudRelationSummary(node.id);
    const syncedBy = summary.syncedBy || [];
    const subText = node.hasSnapshot
        ? `${node.online ? '在线' : node.offlineText} · 更新 ${node.updatedAtText}`
        : `${node.online ? '在线' : node.offlineText} · 暂无比赛快照`;
    const peerVer = node.dualPeerVer || node.ver;

    return `<button type="button" class="broadcaster-card bm-card ${node.online ? 'online' : 'offline'}${isDual ? ' is-dual' : ''}${node.hasSnapshot ? '' : ' is-no-snapshot'}"`
        + ` data-device-id="${escapeHtml(node.id)}" data-bm-preview="${escapeHtml(node.id)}"${node.hasSnapshot ? '' : ' aria-disabled="true"'}>`
        + `<span class="bm-avatar${node.online ? '' : ' offline'}${isDual ? ' dual' : ''}" style="background:${avBg}">`
        + `${escapeHtml(firstChar)}<span class="bm-avatar-dot"></span>`
        + `</span>`
        + `<span class="bm-card-main">`
        + `<span class="bm-card-row">`
        + `<span class="bm-card-name">${escapeHtml(node.name)}</span>`
        + (node.ver ? `<span class="bm-ver-badge">${escapeHtml(node.ver)}</span>` : '')
        + `</span>`
        + (isDual
            ? `<span class="bm-card-row">`
              + `<span class="bm-card-name peer-line">${escapeHtml(node.dualPeer)}</span>`
              + (peerVer ? `<span class="bm-ver-badge">${escapeHtml(peerVer)}</span>` : '')
              + `</span>`
            : '')
        + `<span class="bm-card-sub">${escapeHtml(subText)}</span>`
        + (syncedBy.length ? `<span class="bm-hist-chip">↻ 曾被 ${escapeHtml(syncedBy.join('、'))} 同步</span>` : '')
        + `</span>`
        + `<span class="bm-card-side">`
        + (isDual ? `<span class="bm-dual-badge">双机同步中</span>` : '')
        + `<span class="bm-card-preview">${node.hasSnapshot ? '预览 ›' : '无数据'}</span>`
        + `</span>`
        + `</button>`;
}

function bmBindNodeInteractions(container) {
    if (!container) return;
    container.querySelectorAll('[data-bm-preview]').forEach(el => {
        el.addEventListener('mouseenter', () => {
            showBroadcasterHoverPopover(el, el.dataset.bmPreview || '');
        });
        el.addEventListener('mouseleave', hideBroadcasterHoverPopover);
    });
    container.querySelectorAll('[data-bm-stop]').forEach(btn => {
        btn.addEventListener('click', e => {
            e.stopPropagation();
            hideBroadcasterHoverPopover();
            window.chrome?.webview?.postMessage({ action: 'cmd_cloud_realtime_stop' });
        });
    });
    container.querySelectorAll('.bm-node[data-bm-preview]').forEach(node => {
        node.addEventListener('click', e => {
            if (e.target.closest('[data-bm-stop]')) return;
            const canvas = node.closest('.bm-mindmap-canvas');
            if (canvas?.dataset.bmJustDragged === '1') return;
            const id = node.dataset.bmPreview || '';
            if (!id || node.dataset.isMe === '1') return;
            hideBroadcasterHoverPopover();
            closeBroadcasterZoomModal();
            openBroadcasterPreview(id);
        });
    });
}

function openBroadcasterZoomModal() {
    const overlay = document.getElementById('broadcaster-zoom-overlay');
    const canvas = document.getElementById('broadcaster-zoom-canvas');
    if (!overlay || !canvas || !bmLastViewModel) return;
    hideBroadcasterHoverPopover();
    canvas.innerHTML = bmLastViewModel.forest.trees.length
        ? bmRenderTreesHtml(bmLastViewModel)
        : '<div class="broadcaster-list-empty">当前暂无实时同步关系</div>';
    bmBindDragScroll(canvas);
    bmBindNodeInteractions(canvas);
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => bmDrawTreeArrows(canvas, bmLastViewModel));
}

function closeBroadcasterZoomModal() {
    const overlay = document.getElementById('broadcaster-zoom-overlay');
    if (!overlay) return;
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
    hideBroadcasterHoverPopover();
}

function renderBroadcasterSidebar() {
    const state = cloudMatchState || normalizeCloudMatchState();
    const status = document.getElementById('broadcaster-cloud-status');
    if (status) {
        status.dataset.state = state.connected ? 'online' :
            (state.connecting || state.reconnecting ? 'working' : 'offline');
        status.textContent = state.connected ? '云端已连接' :
            (state.connecting || state.reconnecting ? '正在连接云端' :
                (state.lastError || '云端离线'));
        status.title = state.lastError || status.textContent;
    }

    const input = document.getElementById('cloud-broadcaster-name-input');
    if (input && document.activeElement !== input) input.value = state.broadcasterName || '';
    const save = document.getElementById('btn-cloud-rename-broadcaster');
    if (save) {
        const firstJoin = !state.unifiedPool?.joined;
        save.disabled = state.renaming || state.joining || state.registering;
        const label = firstJoin
            ? (state.joining ? '连接中' : '连接')
            : (state.renaming || state.joining ? '保存中' : '保存');
        if (save.textContent !== label) save.textContent = label;
        const title = firstJoin ? '填写主播名称并连接云端' : '修改主播名称';
        if (save.title !== title) save.title = title;
    }

    const vm = buildBroadcasterViewModel(state);
    bmLastViewModel = vm;
    syncBroadcasterSidebarWidthForDepth(vm.forest.maxDepth);

    const listCount = document.getElementById('broadcaster-list-count');
    if (listCount) setTextIfChanged(listCount, `${vm.totalOnlineCount} 在线 · ${vm.totalOfflineCount} 离线`);

    const selfSummary = document.getElementById('broadcaster-relation-summary');
    if (selfSummary) {
        const relation = cloudRelationSummary(vm.selfId);
        const lines = [];
        if (relation.syncedBy.length) lines.push(`被 ${relation.syncedBy.join('、')} 同步过`);
        if (relation.syncedTargets.length) lines.push(`同步过 ${relation.syncedTargets.join('、')}`);
        if (relation.realtimeViewers.length) lines.push(`正在被 ${relation.realtimeViewers.join('、')} 实时同步`);
        if (relation.realtimeTargets.length) lines.push(`正在实时同步 ${relation.realtimeTargets.join('、')}`);
        selfSummary.textContent = lines.join(' · ') || (state.connected ? '本机暂无同步关系' : '同步关系将在连接后显示');
    }

    // 计算数据指纹，无实质变更时跳过 DOM 重建，避免闪烁或打断滚动/悬停
    const sigPayload = {
        c: vm.connected,
        s: vm.selfId,
        sn: vm.selfName,
        oe: bmOfflineExpanded,
        trees: vm.forest.trees.map(t => [t.rootId, t.count, t.depth]),
        edges: [...vm.forest.parentOf.entries()],
        nodes: [...vm.nodeMap.values()].map(n => [
            n.id, n.name, n.ver, n.online, n.hasSnapshot, n.updatedAtText, n.offlineText,
            n.dualPeer, n.dualPeerVer, (cloudRelationSummary(n.id).syncedBy || []).join(',')
        ]),
    };
    const nextSignature = JSON.stringify(sigPayload);
    if (nextSignature === bmLastRenderSignature) return;
    bmLastRenderSignature = nextSignature;

    hideBroadcasterHoverPopover();

    // 1. 实时同步思维导图区
    const mmTitle = document.getElementById('broadcaster-mindmap-title');
    const mmCanvas = document.getElementById('broadcaster-mindmap-canvas');
    const mmEmpty = document.getElementById('broadcaster-mindmap-empty');
    const btnFocus = document.getElementById('btn-broadcaster-focus-me');
    const btnZoom = document.getElementById('btn-broadcaster-zoom');
    const hasGraph = vm.forest.trees.length > 0;

    if (mmTitle) {
        mmTitle.classList.toggle('is-live', hasGraph);
        if (hasGraph) {
            const metaText = `${vm.forest.trees.length}组 · ${vm.forest.allNodes.size}人${vm.forest.maxDepth > 2 ? ` · ${vm.forest.maxDepth}级` : ''}`;
            mmTitle.innerHTML = `<span class="bm-live-dot" aria-hidden="true"></span><span>实时同步中</span><span class="bm-sec-count">${escapeHtml(metaText)}</span>`;
        } else {
            mmTitle.textContent = '实时同步关系';
        }
    }
    if (btnFocus) {
        btnFocus.hidden = !(hasGraph && vm.selfId && vm.forest.allNodes.has(vm.selfId) && (vm.forest.maxDepth > 3 || vm.forest.trees.length > 1));
    }
    if (btnZoom) btnZoom.hidden = !hasGraph;
    if (mmEmpty) mmEmpty.hidden = hasGraph;
    if (mmCanvas) {
        mmCanvas.hidden = !hasGraph;
        if (hasGraph) {
            mmCanvas.innerHTML = bmRenderTreesHtml(vm);
            bmBindDragScroll(mmCanvas);
            bmBindNodeInteractions(mmCanvas);
            const focusPairKey = `${vm.selfId}:${vm.forest.parentOf.get(vm.selfId) || ''}`;
            const shouldCenter = focusPairKey !== bmLastFocusPairKey;
            bmLastFocusPairKey = focusPairKey;
            requestAnimationFrame(() => {
                bmDrawTreeArrows(mmCanvas, vm);
                if (shouldCenter) bmCenterViewportOnSelfPair(mmCanvas, vm, false);
                else mmCanvas.scrollTop = 0;
                syncBroadcasterVerticalBudget();
            });
        } else {
            mmCanvas.innerHTML = '';
            bmLastFocusPairKey = '';
        }
    }

    // 若全景弹窗处于打开状态，同步更新
    const zoomOverlay = document.getElementById('broadcaster-zoom-overlay');
    const zoomCanvas = document.getElementById('broadcaster-zoom-canvas');
    if (zoomOverlay?.classList.contains('open') && zoomCanvas) {
        zoomCanvas.innerHTML = hasGraph
            ? bmRenderTreesHtml(vm)
            : '<div class="broadcaster-list-empty">当前暂无实时同步关系</div>';
        bmBindDragScroll(zoomCanvas);
        bmBindNodeInteractions(zoomCanvas);
        requestAnimationFrame(() => bmDrawTreeArrows(zoomCanvas, vm));
    }

    // 2. 其他在线主播列表（有同步图谱且无其他独立在线主播时自动隐藏，让出高度）
    const scrollArea = document.getElementById('broadcaster-scroll-area');
    const listSection = document.querySelector('#broadcaster-sidebar .broadcaster-list-section');
    const hideEmptyOtherSection = hasGraph && vm.onlineOthers.length === 0;
    if (listSection) listSection.hidden = hideEmptyOtherSection;

    const listTitle = document.getElementById('broadcaster-list-title');
    if (listTitle) setTextIfChanged(listTitle, hasGraph ? '其他在线主播' : '在线主播');

    // 先把离线折叠条暂移出 list，避免 list.innerHTML 清空时把它删掉
    const offlineWrap = document.getElementById('broadcaster-offline-wrap');
    if (offlineWrap && scrollArea && offlineWrap.parentElement !== scrollArea) {
        scrollArea.appendChild(offlineWrap);
    }

    const list = document.getElementById('broadcaster-list');
    if (list) {
        if (hideEmptyOtherSection) {
            list.innerHTML = '';
        } else if (!vm.onlineOthers.length) {
            const emptyText = !vm.connected
                ? '连接云端后显示主播列表'
                : (vm.offlineOthers.length ? '当前无在线主播（可展开下方离线主播）' : '暂无其他在线主播');
            list.innerHTML = `<div class="broadcaster-list-empty">${escapeHtml(emptyText)}</div>`;
        } else {
            list.innerHTML = vm.onlineOthers.map(bmRenderCardHtml).join('');
            bmBindNodeInteractions(list);
        }
    }

    // 3. 离线主播（默认不显示，点击展开才渲染卡片；有在线列表时自然跟在列表最末尾，不占固定预留高度）
    const offlineToggle = document.getElementById('btn-broadcaster-offline-toggle');
    const offlineLabel = document.getElementById('broadcaster-offline-label');
    const offlineArrow = document.getElementById('broadcaster-offline-arrow');
    const offlineList = document.getElementById('broadcaster-offline-list');
    if (offlineWrap && offlineList) {
        if (!vm.offlineOthers.length) {
            offlineWrap.hidden = true;
            offlineList.hidden = true;
            offlineList.innerHTML = '';
        } else {
            offlineWrap.hidden = false;
            if (!hideEmptyOtherSection && list) {
                list.appendChild(offlineWrap);
            } else if (scrollArea) {
                scrollArea.appendChild(offlineWrap);
            }
            if (offlineLabel) setTextIfChanged(offlineLabel, `离线主播（${vm.offlineOthers.length} 位 · 保留 24 小时快照）`);
            if (offlineArrow) setTextIfChanged(offlineArrow, bmOfflineExpanded ? '收起 ▲' : '展开 ▼');
            if (offlineToggle) offlineToggle.setAttribute('aria-expanded', bmOfflineExpanded ? 'true' : 'false');
            offlineList.hidden = !bmOfflineExpanded;
            if (bmOfflineExpanded) {
                offlineList.innerHTML = vm.offlineOthers.map(bmRenderCardHtml).join('');
                bmBindNodeInteractions(offlineList);
            } else {
                offlineList.innerHTML = '';
            }
        }
    }

    requestAnimationFrame(() => syncBroadcasterVerticalBudget());
}

function isBroadcasterPreviewOpen() {
    return document.getElementById('broadcaster-preview-overlay')?.classList.contains('active') === true;
}

function openBroadcasterPreview(deviceId) {
    const normalizedId = String(deviceId || '');
    if (!normalizedId) return;
    cloudPreviewDeviceId = normalizedId;
    const overlay = document.getElementById('broadcaster-preview-overlay');
    if (!overlay) return;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    window.chrome?.webview?.postMessage({
        action: 'cmd_set_broadcaster_preview_open', open: true
    });
    renderBroadcasterPreview();
    window.chrome?.webview?.postMessage({
        action: 'cmd_cloud_preview_broadcaster', deviceId: normalizedId
    });
}

function closeBroadcasterPreview() {
    const overlay = document.getElementById('broadcaster-preview-overlay');
    if (overlay) {
        overlay.classList.remove('active');
        overlay.setAttribute('aria-hidden', 'true');
    }
    window.chrome?.webview?.postMessage({
        action: 'cmd_set_broadcaster_preview_open', open: false
    });
    cloudPreviewDeviceId = '';
}

function appendPreviewMetric(container, label, value) {
    const item = document.createElement('div');
    item.className = 'broadcaster-preview-metric';
    const heading = document.createElement('span');
    heading.textContent = label;
    const content = document.createElement('strong');
    content.textContent = String(value ?? '-');
    item.append(heading, content);
    container.appendChild(item);
}

function buildPreviewTeam(teamName, players, teamClass) {
    const section = document.createElement('section');
    section.className = `broadcaster-preview-team ${teamClass}`;
    const heading = document.createElement('div');
    heading.className = 'broadcaster-preview-team-title';
    heading.textContent = teamName;
    section.appendChild(heading);
    (players || []).forEach((player, index) => {
        const row = document.createElement('div');
        row.className = 'broadcaster-preview-player';
        const identity = document.createElement('div');
        identity.className = 'broadcaster-preview-player-identity';
        const main = document.createElement('strong');
        const mainName = String(player?.name || '空位');
        main.textContent = `${index + 1}. ${mainName}`;
        main.title = mainName;
        const aliases = document.createElement('span');
        const aliasList = Array.isArray(player?.aliases) ? player.aliases : [];
        aliases.textContent = aliasList.length ? `游戏ID：${aliasList.join('、')}` : '游戏ID：无';
        aliases.title = aliases.textContent;
        identity.append(main, aliases);
        const stats = document.createElement('div');
        stats.className = 'broadcaster-preview-player-stats';
        stats.textContent = `杀 ${Number(player?.kills || 0)} · 死 ${Number(player?.deaths || 0)} · AK ${Number(player?.akCount || 0)} · 连杀 ${Number(player?.currentStreak || 0)}`;
        row.append(identity, stats);
        section.appendChild(row);
    });
    return section;
}

function renderBroadcasterPreview() {
    const title = document.getElementById('broadcaster-preview-title');
    const meta = document.getElementById('broadcaster-preview-meta');
    const body = document.getElementById('broadcaster-preview-body');
    const relationsBody = document.getElementById('broadcaster-preview-relations-body');
    const notice = document.getElementById('broadcaster-preview-notice');
    if (!body || !relationsBody) return;
    const member = cloudMatchState?.broadcasters?.find(item =>
        String(item?.deviceId || '') === cloudPreviewDeviceId);
    const preview = cloudMatchState?.previewSnapshot;
    const matches = preview && String(preview.sourceDeviceId || '') === cloudPreviewDeviceId;
    const name = String(member?.broadcasterName || preview?.sourceName || cloudBroadcasterName(cloudPreviewDeviceId));
    if (title) title.textContent = `${name} · 数据预览`;
    if (meta) {
        meta.textContent = matches
            ? `${preview.online === false ? '离线数据' : '在线'} · 更新 ${cloudBroadcasterTime(preview.receivedAt, true)} · 版本 ${Number(preview.snapshotRevision || 0)}`
            : (cloudMatchState?.lastError || '正在读取主播快照...');
    }
    body.replaceChildren();
    if (!matches || !preview.snapshot) {
        const loading = document.createElement('div');
        loading.className = 'broadcaster-preview-empty';
        loading.textContent = cloudMatchState?.lastError || '正在读取完整比赛数据...';
        body.appendChild(loading);
    } else {
        const snapshot = preview.snapshot;
        const summary = document.createElement('div');
        summary.className = 'broadcaster-preview-summary';
        appendPreviewMetric(summary, '比分', `${Number(snapshot.redScore || 0)} : ${Number(snapshot.blueScore || 0)}`);
        appendPreviewMetric(summary, '红方', snapshot.redPickMode === 'first' ? '先手' : '后手');
        appendPreviewMetric(summary, '显示设置', '本地独立，不参与同步');
        body.appendChild(summary);
        const teams = document.createElement('div');
        teams.className = 'broadcaster-preview-teams';
        const players = Array.isArray(snapshot.players) ? snapshot.players : [];
        teams.append(
            buildPreviewTeam('红队', players.slice(0, 4), 'red'),
            buildPreviewTeam('蓝队', players.slice(4, 8), 'blue')
        );
        body.appendChild(teams);

        const recognitions = document.createElement('section');
        recognitions.className = 'broadcaster-preview-recognitions';
        const recognitionsTitle = document.createElement('div');
        recognitionsTitle.className = 'broadcaster-preview-section-title';
        recognitionsTitle.textContent = '最近识别';
        recognitions.appendChild(recognitionsTitle);
        const events = Array.isArray(preview.recentEvents) ? preview.recentEvents.slice(0, 8) : [];
        if (!events.length) {
            const empty = document.createElement('div');
            empty.className = 'broadcaster-preview-empty-inline';
            empty.textContent = '暂无最近识别记录';
            recognitions.appendChild(empty);
        } else {
            events.forEach(event => {
                const line = document.createElement('div');
                line.className = 'broadcaster-preview-recognition';
                const result = event?.killer || event?.dead
                    ? `${event?.killer || '待确认'} 击杀 ${event?.dead || '待确认'}`
                    : String(event?.status || event?.text || '识别事件');
                line.textContent = `${event?.time || ''} ${result}`.trim();
                recognitions.appendChild(line);
            });
        }
        body.appendChild(recognitions);
    }

    relationsBody.replaceChildren();
    const relation = cloudRelationSummary(cloudPreviewDeviceId);
    const relationLines = [];
    if (relation.syncedBy.length) relationLines.push(`被 ${relation.syncedBy.join('、')} 同步过`);
    if (relation.syncedTargets.length) relationLines.push(`同步过 ${relation.syncedTargets.join('、')}`);
    if (relation.realtimeViewers.length) relationLines.push(`正在被 ${relation.realtimeViewers.join('、')} 实时同步`);
    if (relation.realtimeTargets.length) relationLines.push(`正在实时同步 ${relation.realtimeTargets.join('、')}`);
    (relationLines.length ? relationLines : ['暂无同步关系']).forEach(text => {
        const line = document.createElement('div');
        line.className = 'broadcaster-preview-relation-line';
        line.textContent = text;
        relationsBody.appendChild(line);
    });

    const selfId = String(cloudMatchState?.unifiedPool?.deviceId || '');
    const isSelf = cloudPreviewDeviceId === selfId;
    const canSync = !!matches && !isSelf && Number(preview?.snapshotRevision || 0) > 0;
    const reverseSyncBlocked = cloudReverseSyncBlocked(cloudPreviewDeviceId);
    if (notice) {
        notice.classList.toggle('reverse-blocked', reverseSyncBlocked);
        notice.textContent = reverseSyncBlocked
            ? `${name} 正在实时同步你的数据，禁止反向同步，避免循环覆盖`
            : '仅预览，不会修改本地数据';
    }
    const followingThis = cloudMatchState?.realtimeFollowing === true &&
        cloudMatchState?.realtimeTargetDeviceId === cloudPreviewDeviceId;
    const once = document.getElementById('btn-broadcaster-sync-once');
    const realtime = document.getElementById('btn-broadcaster-sync-realtime');
    const stop = document.getElementById('btn-broadcaster-stop-realtime');
    if (once) once.disabled = !canSync || reverseSyncBlocked || cloudMatchState?.realtimeFollowing === true;
    if (realtime) {
        realtime.disabled = !canSync || reverseSyncBlocked || preview?.online === false || cloudMatchState?.realtimeFollowing === true;
        realtime.hidden = followingThis;
    }
    if (stop) stop.hidden = !followingThis;
}

function promptForBroadcasterName(message = '') {
    if (cloudNamePromptVisible || cloudMatchState?.unifiedPool?.joined) return;
    cloudNamePromptVisible = true;
    const prompt = message || '请输入主播名称。该名称会显示给其他主播，用于查看和同步比分、名单与战绩。';
    showPrompt(escapeHtml(prompt), value => {
        cloudNamePromptVisible = false;
        if (value === null) return;
        const info = cloudRoomNameInfo(value);
        if (!info.valid) {
            showAlert('主播名称需要填写 1 到 32 个可见字符。', () => promptForBroadcasterName());
            return;
        }
        window.chrome?.webview?.postMessage({ action: 'cmd_cloud_join_unified', name: info.normalized });
    }, {
        value: cloudMatchState?.broadcasterName || '',
        placeholder: '例如：主播小明'
    });
}

function normalizeCloudSyncPanel(value = {}) {
    const source = value && typeof value === 'object' ? value : {};
    return {
        open: source.open === true,
        loading: source.loading === true,
        error: String(source.error || ''),
        members: Array.isArray(source.members) ? source.members : [],
        groups: Array.isArray(source.groups) ? source.groups : [],
        consensusDeviceId: typeof source.consensusDeviceId === 'string'
            ? source.consensusDeviceId : '',
        selectedDeviceId: String(source.selectedDeviceId || ''),
        selectedRevision: Math.max(0, Number(source.selectedRevision || 0)),
        preview: source.preview && typeof source.preview === 'object'
            ? source.preview : null,
        busy: source.busy === true,
        canApply: source.canApply === true,
        undoAvailable: source.undoAvailable === true,
        undoReason: String(source.undoReason || ''),
        lastResult: String(source.lastResult || '')
    };
}

function isCloudRoomBusy(state = cloudMatchState) {
    return !!(state?.joining || state?.registering || state?.restoring ||
        state?.renaming || state?.leaving);
}

function renderCloudRoomStatus() {
    const status = document.getElementById('cloud-room-status');
    if (!status) return;
    const state = cloudMatchState || normalizeCloudMatchState();
    status.dataset.state = state.displayState;
    status.textContent = state.displayText;
    status.title = state.displayText;
}

function cloudRoomNameInfo(value) {
    const normalized = String(value || '').normalize('NFC').trim();
    const graphemeCount = cloudRoomNameSegmenter
        ? Array.from(cloudRoomNameSegmenter.segment(normalized)).length
        : Array.from(normalized).length;
    const forbidden = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(normalized);
    const visible = /[\p{L}\p{N}\p{P}\p{S}]/u.test(normalized);
    return {
        normalized,
        graphemeCount,
        valid: graphemeCount >= 1 && graphemeCount <= 32 && !forbidden && visible
    };
}

function cloudRoomServerUrlInfo(value) {
    let normalized = String(value || '').trim();
    if (normalized && !/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized)) {
        normalized = `http://${normalized}`;
    }
    try {
        const parsed = new URL(normalized);
        const validProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:';
        const valid = validProtocol && !!parsed.hostname && !parsed.username &&
            !parsed.password && !parsed.search && !parsed.hash;
        if (!valid) return { normalized, valid: false };
        const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
        return { normalized: `${parsed.protocol}//${parsed.host}${path}`, valid: true };
    } catch {
        return { normalized, valid: false };
    }
}

function isCloudRoomPanelOpen() {
    return document.getElementById('cloud-room-overlay')?.classList.contains('active') === true;
}

function setCloudRoomInlineError(message) {
    const error = document.getElementById('cloud-room-error');
    if (error) error.textContent = message || '';
}

function updateCloudRoomNameValidation() {
    const input = document.getElementById('cloud-room-name-input');
    const joinButton = document.getElementById('btn-cloud-room-join');
    const count = document.getElementById('cloud-room-name-count');
    if (!input || !joinButton) return false;
    const info = cloudRoomNameInfo(input.value);
    const serverInfo = cloudRoomServerUrlInfo(cloudServerDraft ||
        document.getElementById('cloud-room-server-input')?.value || '');
    if (count) count.textContent = `${info.graphemeCount} / 32`;
    const busy = isCloudRoomBusy();
    joinButton.disabled = !cloudSelectedRoomId || !info.valid || !serverInfo.valid || !!busy;
    if (!serverInfo.valid) setCloudRoomInlineError('当前授权未提供有效的云端服务器地址。');
    else if (info.graphemeCount > 32) setCloudRoomInlineError('主播名称不能超过 32 个字符。');
    else if (info.normalized && !info.valid) setCloudRoomInlineError('主播名称包含不可用字符。');
    else if (!cloudMatchState?.lastError) setCloudRoomInlineError('');
    return info.valid;
}

function cloudRoomJoinProgressText(state = {}) {
    if (state.registering) return '正在注册本机身份...';
    if (state.restoring) return '正在恢复原房间...';
    if (state.reconnecting) return '连接失败，正在重试...';
    if (state.connecting) return '正在连接云端服务器...';
    if (state.joining) return '正在确认加入房间...';
    return '';
}

function renderCloudRoomPanel() {
    if (!cloudMatchState) cloudMatchState = normalizeCloudMatchState();
    const state = cloudMatchState;
    const serverInput = document.getElementById('cloud-room-server-input');
    if (!cloudServerDraft) cloudServerDraft = state.serverUrl || CLOUD_MATCH_DEFAULT_SERVER_URL;
    if (serverInput && document.activeElement !== serverInput) {
        serverInput.value = cloudServerDraft;
    }
    if (serverInput) serverInput.disabled = isCloudRoomBusy(state) || state.joined;
    const serverHint = document.getElementById('cloud-room-server-hint');
    if (serverHint) serverHint.textContent = state.joined
        ? '退出当前房间后可以修改服务器地址'
        : '加入房间时自动保存，允许填写 IP:端口或完整网址';
    const current = document.getElementById('cloud-room-current');
    const chooser = document.getElementById('cloud-room-first-run');
    const nameStage = document.getElementById('cloud-room-name-stage');
    const close = document.getElementById('btn-cloud-room-close');
    const joinedRequestedRoom = state.joined && state.roomConfirmed &&
        !state.restoring && cloudRoomChoosing && cloudRoomJoinTarget &&
        !state.joining && !state.registering && !state.lastError &&
        state.roomId === cloudRoomJoinTarget.roomId &&
        cloudRoomNameInfo(state.broadcasterName).normalized === cloudRoomJoinTarget.broadcasterName;
    if (joinedRequestedRoom) {
        cloudRoomFirstRun = false;
        cloudRoomChoosing = false;
        cloudSelectedRoomId = '';
        cloudRoomJoinTarget = null;
    }
    const showChooser = !state.joined || cloudRoomChoosing;
    if (close) close.hidden = cloudRoomFirstRun && !state.joined;
    if (current) current.hidden = !state.joined || showChooser;
    if (chooser) chooser.hidden = !showChooser;
    if (nameStage) nameStage.hidden = !showChooser || !cloudSelectedRoomId;

    const room = document.getElementById('cloud-room-current-room');
    if (room) room.textContent = state.joined
        ? `${state.roomName || CLOUD_ROOM_NAMES[state.roomId]} · ${state.broadcasterName}`
        : '未加入房间';
    const connection = document.getElementById('cloud-room-connection');
    if (connection) {
        const working = state.joining || state.registering || state.renaming || state.leaving;
        connection.textContent = state.restoring ? '正在恢复原房间' :
            (working ? '处理中' : (!state.roomConfirmed && state.joined ? '房间状态未确认' :
                (state.connected ? '已连接' : (state.reconnecting ? '重连中' :
                    (state.connecting ? '连接中' : '离线')))));
        connection.dataset.state = state.connected && state.roomConfirmed ? 'online' :
            (working || state.connecting || state.reconnecting ? 'working' : 'offline');
    }

    const renameInput = document.getElementById('cloud-room-rename-input');
    if (renameInput && document.activeElement !== renameInput) {
        renameInput.value = state.broadcasterName;
    }
    if (renameInput) renameInput.disabled = isCloudRoomBusy(state);
    const renameButton = document.getElementById('btn-cloud-room-rename');
    const changeButton = document.getElementById('btn-cloud-room-change');
    const leaveButton = document.getElementById('btn-cloud-room-leave');
    const busy = isCloudRoomBusy(state);
    if (renameButton) {
        renameButton.disabled = busy;
        renameButton.textContent = state.renaming ? '修改中...' : '修改名称';
    }
    if (changeButton) changeButton.disabled = busy;
    if (leaveButton) {
        leaveButton.disabled = busy;
        leaveButton.textContent = state.leaving ? '退出中...' : '退出房间';
    }

    document.querySelectorAll('.cloud-room-option').forEach(option => {
        const selected = option.dataset.cloudRoomId === cloudSelectedRoomId;
        option.classList.toggle('selected', selected);
        option.setAttribute('aria-checked', selected ? 'true' : 'false');
        option.disabled = busy;
    });
    const selectedLabel = document.getElementById('cloud-room-selected');
    if (selectedLabel) {
        const joinProgress = cloudRoomJoinProgressText(state);
        selectedLabel.textContent = cloudSelectedRoomId
            ? (joinProgress
                ? `${CLOUD_ROOM_NAMES[cloudSelectedRoomId]} · ${joinProgress}`
                : `准备加入：${CLOUD_ROOM_NAMES[cloudSelectedRoomId]}`)
            : '尚未选择房间';
    }
    const joinButton = document.getElementById('btn-cloud-room-join');
    const joinBusy = state.joining || state.registering;
    if (joinButton) {
        joinButton.hidden = joinBusy;
        joinButton.textContent = joinBusy ? '加入中...' : '加入房间';
    }
    const cancelJoinButton = document.getElementById('btn-cloud-room-cancel-join');
    if (cancelJoinButton) {
        cancelJoinButton.hidden = !joinBusy;
        cancelJoinButton.disabled = !joinBusy;
        cancelJoinButton.textContent = state.restoring ? '取消恢复' : '取消加入';
    }
    const backButton = document.getElementById('btn-cloud-room-back');
    if (backButton) backButton.disabled = busy;
    const nameInput = document.getElementById('cloud-room-name-input');
    if (nameInput) nameInput.disabled = busy;
    setCloudRoomInlineError(state.lastError);
    updateCloudRoomNameValidation();
}

function openCloudRoomPanel(firstRun = false) {
    const overlay = document.getElementById('cloud-room-overlay');
    if (!overlay) return;
    setMoreControlsOpen(false);
    cloudRoomFirstRun = firstRun && !cloudMatchState?.joined;
    cloudRoomChoosing = !cloudMatchState?.joined;
    cloudSelectedRoomId = '';
    cloudRoomJoinTarget = null;
    cloudServerDraft = cloudMatchState?.serverUrl || CLOUD_MATCH_DEFAULT_SERVER_URL;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    renderCloudRoomPanel();
}

function closeCloudRoomPanel(force = false) {
    if (cloudRoomFirstRun && !cloudMatchState?.joined && !force) return;
    const overlay = document.getElementById('cloud-room-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    cloudRoomFirstRun = false;
    cloudRoomChoosing = false;
    cloudSelectedRoomId = '';
    cloudRoomJoinTarget = null;
    cloudServerDraft = '';
}

function restoreCloudRoomPromptFromState() {
    if (!cloudMatchState || cloudMatchState.joined || isCloudRoomBusy()) return;
    if (cloudMatchState.shouldPrompt && !isCloudRoomPanelOpen()) {
        openCloudRoomPanel(true);
    }
}

function sendCloudRoomCommand(action, payload = {}) {
    window.chrome?.webview?.postMessage({ action, ...payload });
}

function isCloudSyncPanelOpen() {
    return document.getElementById('cloud-sync-overlay')?.classList.contains('active') === true;
}

function sendCloudSyncCommand(action, payload = {}) {
    window.chrome?.webview?.postMessage({ action, ...payload });
}

function openCloudSyncPanel() {
    const overlay = document.getElementById('cloud-sync-overlay');
    if (!overlay) return;
    setMoreControlsOpen(false);
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    renderCloudSyncPanel();
    sendCloudSyncCommand('cmd_cloud_sync_open');
}

function closeCloudSyncPanel() {
    const overlay = document.getElementById('cloud-sync-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    sendCloudSyncCommand('cmd_cloud_sync_close');
}

function cloudSyncMemberName(deviceId) {
    const member = cloudMatchState?.syncPanel?.members?.find(item =>
        String(item?.deviceId || '') === String(deviceId || ''));
    return String(member?.broadcasterName || member?.deviceSuffix || deviceId || '未知主播');
}

function cloudSyncSnapshotTime(receivedAt) {
    const seconds = Number(receivedAt || 0);
    if (!Number.isFinite(seconds) || seconds <= 0) return '无快照';
    const date = new Date(seconds * 1000);
    return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleTimeString('zh-CN', {
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
}

function appendCloudSyncBadge(container, text, className = '') {
    const badge = document.createElement('span');
    badge.className = `cloud-sync-badge ${className}`.trim();
    badge.textContent = text;
    container.appendChild(badge);
}

function renderCloudSyncMembers(panel) {
    const list = document.getElementById('cloud-sync-member-list');
    if (!list) return;
    list.replaceChildren();
    const members = panel.members || [];
    const count = document.getElementById('cloud-sync-member-count');
    if (count) count.textContent = String(members.length);
    if (members.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'cloud-sync-preview-empty';
        empty.textContent = panel.loading ? '正在读取成员数据...' : '当前房间暂无成员数据。';
        list.appendChild(empty);
        return;
    }

    members.forEach(member => {
        const hasSnapshot = member?.state !== 'no_data' && Number(member?.clientRevision || 0) > 0;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cloud-sync-member';
        button.disabled = !hasSnapshot || panel.busy;
        button.classList.toggle('selected', String(member?.deviceId || '') === panel.selectedDeviceId);
        button.dataset.deviceId = String(member?.deviceId || '');
        button.dataset.clientRevision = String(Number(member?.clientRevision || 0));

        const name = document.createElement('span');
        name.className = 'cloud-sync-member-name';
        name.textContent = String(member?.broadcasterName || '未命名主播');
        const device = document.createElement('span');
        device.className = 'cloud-sync-member-device';
        device.textContent = `设备 ·${String(member?.deviceSuffix || '----')}`;
        const meta = document.createElement('span');
        meta.className = 'cloud-sync-member-meta';
        meta.textContent = `${member?.online ? '在线' : '离线'} · ${cloudSyncSnapshotTime(member?.receivedAt)}`;
        const metrics = document.createElement('span');
        metrics.className = 'cloud-sync-member-metrics';
        metrics.textContent = hasSnapshot
            ? `相似 ${Number(member?.similarity || 0)}% · 身份 ${Number(member?.identityMatchPercent || 0)}%`
            : '暂无比赛快照';
        const badges = document.createElement('span');
        badges.className = 'cloud-sync-badges';
        if (String(member?.deviceId || '') === panel.consensusDeviceId) {
            appendCloudSyncBadge(badges, '参考数据', 'reference');
        }
        if (member?.stale === true) appendCloudSyncBadge(badges, '陈旧', 'warning');
        if (member?.excludedFromConsensus === true) appendCloudSyncBadge(badges, '已排除', 'warning');
        if (member?.sourceRoot && member.sourceRoot !== member.deviceId) {
            appendCloudSyncBadge(badges, `来源 ·${String(member.sourceRoot).slice(-4)}`);
        }
        if (member?.swapped === true) appendCloudSyncBadge(badges, '红蓝已对齐');
        button.append(name, device, meta, metrics, badges);
        list.appendChild(button);
    });
}

function renderCloudSyncGroups(panel) {
    const container = document.getElementById('cloud-sync-groups');
    if (!container) return;
    container.replaceChildren();
    if (!panel.groups?.length) {
        const empty = document.createElement('span');
        empty.className = 'cloud-sync-member-meta';
        empty.textContent = '暂无达到阈值的相似组';
        container.appendChild(empty);
        return;
    }
    panel.groups.forEach((group, index) => {
        const item = document.createElement('span');
        item.className = 'cloud-sync-group';
        const names = Array.isArray(group?.memberDeviceIds)
            ? group.memberDeviceIds.map(cloudSyncMemberName) : [];
        item.textContent = `组 ${index + 1}：${names.join('、')}`;
        container.appendChild(item);
    });
}

const CLOUD_SYNC_GROUP_LABELS = Object.freeze({
    score: '比分', roster: '名单', stats: '战绩', state: '比赛状态'
});
const CLOUD_SYNC_FIELD_LABELS = Object.freeze({
    redScore: '红方比分', blueScore: '蓝方比分', mainName: '选手', aliases: '游戏ID',
    kills: '击杀', deaths: '死亡', ak: 'AK', streak: '连杀',
    redPickFirst: '红方先后手', lastKillTeam: '上一击杀队伍'
});

function cloudSyncDisplayValue(field, value) {
    if (Array.isArray(value)) return value.length ? value.join('、') : '无';
    if (field === 'redPickFirst') return value === 'first' ? '先手' : '后手';
    if (field === 'lastKillTeam') return Number(value) === 0 ? '红方' : (Number(value) === 1 ? '蓝方' : '无');
    return String(value ?? '无');
}

function renderCloudSyncPreview(panel) {
    const preview = panel.preview;
    const empty = document.getElementById('cloud-sync-preview-empty');
    const groups = document.getElementById('cloud-sync-difference-groups');
    const actions = document.getElementById('cloud-sync-preview-actions');
    const orientation = document.getElementById('cloud-sync-orientation');
    if (!groups || !empty || !actions) return;
    groups.replaceChildren();
    const hasPreview = !!preview && Array.isArray(preview.groups);
    empty.hidden = hasPreview;
    actions.hidden = !hasPreview;
    if (orientation) orientation.textContent = hasPreview && preview.swapped
        ? '已自动对齐红蓝方向' : '';
    if (!hasPreview) {
        empty.textContent = panel.loading && panel.selectedDeviceId
            ? '正在获取该主播快照...' : '选择一位有快照的主播查看差异。';
        return;
    }

    preview.groups.forEach(group => {
        const section = document.createElement('section');
        section.className = 'cloud-sync-difference-group';
        const heading = document.createElement('div');
        heading.className = 'cloud-sync-difference-heading';
        heading.textContent = CLOUD_SYNC_GROUP_LABELS[group?.id] || String(group?.id || '差异');
        section.appendChild(heading);
        const items = Array.isArray(group?.items) ? group.items : [];
        if (items.length === 0) {
            const same = document.createElement('div');
            same.className = 'cloud-sync-difference-same';
            same.textContent = '与本地一致';
            section.appendChild(same);
        } else {
            items.forEach(item => {
                const row = document.createElement('div');
                row.className = 'cloud-sync-difference-item';
                const label = document.createElement('span');
                label.className = 'cloud-sync-difference-label';
                const seat = Number.isInteger(item?.seat) ? `${item.seat + 1}号位 · ` : '';
                label.textContent = `${seat}${CLOUD_SYNC_FIELD_LABELS[item?.field] || item?.field || '字段'}`;
                const local = document.createElement('span');
                local.className = 'cloud-sync-difference-local';
                local.textContent = cloudSyncDisplayValue(item?.field, item?.local);
                const arrow = document.createElement('span');
                arrow.className = 'cloud-sync-difference-arrow';
                arrow.textContent = '→';
                const remote = document.createElement('span');
                remote.className = 'cloud-sync-difference-remote';
                remote.textContent = cloudSyncDisplayValue(item?.field, item?.remote);
                row.append(label, local, arrow, remote);
                section.appendChild(row);
            });
        }
        groups.appendChild(section);
    });

    const apply = document.getElementById('btn-cloud-sync-apply');
    const cancel = document.getElementById('btn-cloud-sync-cancel-preview');
    if (apply) apply.disabled = !panel.canApply || panel.busy;
    if (cancel) cancel.disabled = panel.busy;
}

function renderCloudSyncPanel() {
    const panel = cloudMatchState?.syncPanel || normalizeCloudSyncPanel();
    const joined = cloudMatchState?.joined && cloudMatchState?.roomConfirmed;
    const context = document.getElementById('cloud-sync-context');
    if (context) context.textContent = joined
        ? `${cloudMatchState.roomName || CLOUD_ROOM_NAMES[cloudMatchState.roomId]} · 本机 ${cloudMatchState.broadcasterName}`
        : '未加入云端比赛房间';
    const notJoined = document.getElementById('cloud-sync-not-joined');
    if (notJoined) notJoined.hidden = !!joined;
    const workspace = document.getElementById('cloud-sync-workspace');
    if (workspace) workspace.hidden = !joined;
    const refresh = document.getElementById('btn-cloud-sync-refresh');
    if (refresh) refresh.disabled = !joined || panel.loading || panel.busy;

    const status = document.getElementById('cloud-sync-status-line');
    if (status) {
        const displayError = cloudMatchState?.lastError || panel.error;
        status.classList.toggle('error', !!displayError);
        status.textContent = displayError || (panel.loading ? '正在读取云端数据...' : panel.lastResult);
    }
    renderCloudSyncMembers(panel);
    renderCloudSyncGroups(panel);
    renderCloudSyncPreview(panel);

    const undo = document.getElementById('btn-cloud-sync-undo');
    if (undo) undo.disabled = !panel.undoAvailable || panel.busy;
    const undoReason = document.getElementById('cloud-sync-undo-reason');
    if (undoReason) undoReason.textContent = panel.undoReason ||
        (panel.undoAvailable ? '可安全恢复最近一次云端同步前的数据。' : '');
}

function createDefaultKeyMappingSettings() {
    return {
        enabled: false,
        windowVisible: false,
        httpReady: false,
        lan: {
            role: 'standalone',
            running: false,
            connected: false,
            reconnecting: false,
            discovering: false,
            status: '',
            isAdmin: false,
            adminRequired: false,
            port: 18778,
            serverAddress: '',
            serverPairCode: '----',
            clientPairCode: '',
            serverId: '',
            remoteDeviceName: '',
            remoteCloudDeviceId: '',
            remoteClientVersion: '',
            localAddresses: [],
            servers: [],
            teamSyncPending: false,
            teamSyncCanUndo: false,
            teamSyncSupported: true,
            teamSyncPushSupported: false,
            teamSyncBidirectionalSupported: false,
            remoteControlSupported: false,
            teamSyncSubscribed: false,
            teamSyncClientWriteAllowed: false,
            teamSyncAutoReceive: false,
            teamSyncAllowClientWrite: true,
            teamSyncAutoSend: false,
            serverSilentMode: true,
            teamSyncLastAutoResult: '',
            remoteTelemetryValid: false,
            remoteMonitoring: false,
            remoteStartPending: false,
            remoteOcrReady: false,
            remoteWindowFound: false,
            remoteDeathAlgorithm: 0,
            remoteRecentEventCount: 0
        },
        slots: Array.from({ length: KEY_MAPPING_SLOT_COUNT }, (_, index) => ({
            index,
            vk: KEY_MAPPING_DEFAULT_VKS[index],
            label: KEY_MAPPING_DEFAULT_LABELS[index],
            color: '#00E5FF',
            opacity: 42
        }))
    };
}

function normalizeKeyColor(value) {
    const text = String(value || '').trim().toUpperCase();
    return /^#[0-9A-F]{6}$/.test(text) ? text : '#00E5FF';
}

function normalizeKeyMappingSettings(value = {}) {
    const defaults = createDefaultKeyMappingSettings();
    const incomingSlots = Array.isArray(value.slots) ? value.slots : [];
    const incomingLan = value.lan && typeof value.lan === 'object' ? value.lan : {};
    const role = ['standalone', 'server', 'client'].includes(incomingLan.role)
        ? incomingLan.role : 'standalone';
    return {
        enabled: value.enabled === true,
        windowVisible: value.windowVisible === true,
        httpReady: value.httpReady === true,
        lan: {
            ...defaults.lan,
            ...incomingLan,
            role,
            port: Math.max(1024, Math.min(65535, Number(incomingLan.port || 18778))),
            localAddresses: Array.isArray(incomingLan.localAddresses) ? incomingLan.localAddresses : [],
            servers: Array.isArray(incomingLan.servers) ? incomingLan.servers : []
        },
        slots: defaults.slots.map((slot, index) => {
            const incoming = incomingSlots[index];
            if (!incoming || typeof incoming !== 'object') return { ...slot };
            return {
                index,
                vk: Math.max(0, Math.min(254, Number(incoming.vk ?? slot.vk))),
                label: String(incoming.label ?? slot.label).slice(0, 16),
                color: normalizeKeyColor(incoming.color ?? slot.color),
                opacity: Math.max(0, Math.min(100, Number(incoming.opacity ?? 42)))
            };
        })
    };
}

function sendKeyLanCommand(action, payload = {}) {
    window.chrome?.webview?.postMessage({ action, ...payload });
}

function keyLanStatusText(lan) {
    if (lan.role === 'standalone') return '单机模式（本机采集与控制）';
    const labels = {
        starting: '正在启动',
        listening: '等待客户端（推流机）连接',
        connecting: '正在连接采集端服务器',
        connected: `已连接${lan.remoteDeviceName ? ` · ${lan.remoteDeviceName}` : ''}`,
        reconnecting: '连接已断开，2 秒后重连',
        stopped: '未启动',
        bind_failed: '启动失败：端口可能被占用',
        socket_failed: '网络初始化失败',
        rejected_pair_code: '配对码错误',
        rejected_busy: '服务器已有其他客户端连接',
        rejected_version: '协议版本不一致',
        rejected_non_lan: '仅允许局域网私网 IP 连接'
    };
    if (lan.discovering) return '正在搜索局域网采集服务器';
    return labels[lan.status] || (lan.role === 'server' ? '采集服务器未启动' : '客户端未连接');
}

function showKeyMappingAdminPrompt(message) {
    if (keyMappingAdminPromptVisible) return;
    keyMappingAdminPromptVisible = true;
    showConfirm(`${escapeHtml(message || 'DNF 内按键需要管理员权限。').replace(/\n/g, '<br>')}<br><br>` +
        '点击“管理员重启”保存配置并以管理员身份重启；取消后按键响应保持关闭。', (ok) => {
        keyMappingAdminPromptVisible = false;
        if (ok) {
            sendKeyLanCommand('cmd_restart_as_admin');
            return;
        }
        if (keyMappingSettings) {
            keyMappingSettings.enabled = false;
            sendKeyMappingSettings(true);
            renderKeyMappingPanel();
        }
    }, { okText: '管理员重启', cancelText: '取消' });
}

function renderKeyLanPanel() {
    if (!keyMappingSettings) return;
    const lan = keyMappingSettings.lan || createDefaultKeyMappingSettings().lan;
    const roleSelect = document.getElementById('key-lan-role');
    if (roleSelect) roleSelect.value = lan.role;

    const status = document.getElementById('key-lan-status');
    if (status) {
        status.textContent = keyLanStatusText(lan);
        status.dataset.state = lan.connected ? 'connected' : (lan.running || lan.reconnecting ? 'working' : 'idle');
    }

    const serverPanel = document.getElementById('key-lan-server-panel');
    const clientPanel = document.getElementById('key-lan-client-panel');
    if (serverPanel) serverPanel.hidden = lan.role !== 'server';
    if (clientPanel) clientPanel.hidden = lan.role !== 'client';

    if (lan.role === 'server') {
        document.getElementById('key-lan-local-addresses').textContent =
            lan.localAddresses.length ? lan.localAddresses.join(' / ') : '启动后显示';
        document.getElementById('key-lan-server-pair-code').textContent = lan.serverPairCode || '----';
        document.getElementById('key-lan-server-client').textContent = lan.connected
            ? `已连接：${lan.remoteDeviceName || '客户端'}` : '等待客户端';
        const port = document.getElementById('key-lan-server-port');
        if (document.activeElement !== port) port.value = String(lan.port);
        const toggle = document.getElementById('btn-key-lan-server-toggle');
        toggle.textContent = lan.running ? '停止服务器' : '启动服务器';
        toggle.classList.toggle('danger', lan.running);
    }

    if (lan.role === 'client') {
        const address = document.getElementById('key-lan-server-address');
        const pairCode = document.getElementById('key-lan-pair-code');
        const port = document.getElementById('key-lan-client-port');
        if (document.activeElement !== address) address.value = lan.serverAddress || '';
        if (document.activeElement !== pairCode) pairCode.value = lan.clientPairCode || '';
        if (document.activeElement !== port) port.value = String(lan.port);

        const list = document.getElementById('key-lan-server-list');
        const previousAddress = list.selectedOptions[0]?.dataset?.address || '';
        list.replaceChildren();
        if (!lan.servers.length) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent = lan.discovering ? '正在搜索...' : '没有发现服务器，可手动输入 IP';
            list.appendChild(option);
        } else {
            lan.servers.forEach((server, index) => {
                const option = document.createElement('option');
                option.value = String(index);
                option.dataset.address = String(server.address || '');
                option.dataset.port = String(server.port || lan.port);
                option.textContent = `${server.name || '按键服务器'} · ${server.address}`;
                if (server.address === previousAddress || (!previousAddress && server.address === lan.serverAddress)) {
                    option.selected = true;
                }
                list.appendChild(option);
            });
        }
        const discover = document.getElementById('btn-key-lan-discover');
        discover.disabled = lan.discovering;
        discover.textContent = lan.discovering ? '搜索中...' : '搜索服务器';
        const toggle = document.getElementById('btn-key-lan-client-toggle');
        toggle.textContent = lan.running ? '断开连接' : '连接';
        toggle.classList.toggle('danger', lan.running);

    }

    const keyStatus = document.getElementById('key-lan-key-status');
    if (keyStatus) {
        if (lan.role === 'server') {
            keyStatus.textContent = lan.connected
                ? `正在接收 ${lan.remoteDeviceName || '客户端'} 的 14 位按键状态，使用服务器本机样式显示。`
                : '服务器启动后，将接收客户端的 14 位按键亮灭状态。';
        } else if (lan.role === 'client') {
            keyStatus.textContent = lan.connected
                ? '正在向服务器发送 14 位按键亮灭状态，不传输键名和样式。'
                : '连接服务器后发送本机按键位置状态。';
        } else {
            keyStatus.textContent = '单机模式只在本机响应和显示按键，不进行网络传输。';
        }
    }

    const autoWrap = document.getElementById('key-team-auto-wrap');
    const autoReceive = document.getElementById('team-sync-auto-receive');
    const allowWriteWrap = document.getElementById('key-team-allow-write-wrap');
    const allowWrite = document.getElementById('team-sync-allow-client-write');
    const silentWrap = document.getElementById('lan-server-silent-wrap');
    const silentToggle = document.getElementById('lan-server-silent-mode');
    const autoSendWrap = document.getElementById('key-team-auto-send-wrap');
    const autoSend = document.getElementById('team-sync-auto-send');
    const telemetryStatus = document.getElementById('lan-remote-telemetry-status');
    const syncActions = document.getElementById('key-team-sync-actions');
    const syncButton = document.getElementById('btn-key-team-sync');
    const undoButton = document.getElementById('btn-key-team-undo-sync');
    const syncStatus = document.getElementById('key-team-sync-status');
    const isClient = lan.role === 'client';
    const isServer = lan.role === 'server';
    if (autoWrap) autoWrap.hidden = !isClient;
    if (allowWriteWrap) allowWriteWrap.hidden = !isServer;
    if (silentWrap) silentWrap.hidden = !isServer;
    if (autoSendWrap) autoSendWrap.hidden = !isClient;
    if (syncActions) syncActions.hidden = !isClient;
    if (autoReceive) {
        autoReceive.checked = lan.teamSyncAutoReceive === true;
        autoReceive.disabled = isClient && lan.connected && lan.teamSyncPushSupported === false;
    }
    if (allowWrite) {
        allowWrite.checked = lan.teamSyncAllowClientWrite === true;
        allowWrite.disabled = !isServer;
    }
    if (silentToggle) {
        silentToggle.checked = lan.serverSilentMode !== false;
        silentToggle.disabled = !isServer;
    }
    if (telemetryStatus) {
        if (isServer) {
            telemetryStatus.textContent = lan.running
                ? `采集端运行中（权威数据源）：本机负责 DNF 画面采集与 OCR${lan.serverSilentMode !== false ? ' · 静默模式已开启（静音且隐藏本机展示窗）' : ''}。`
                : '服务器端（游戏机）：启动后负责采集 DNF 画面并向推流机同步比分、击杀记录、血条与日志。';
        } else if (isClient) {
            if (lan.connected && lan.remoteTelemetryValid) {
                const monText = lan.remoteMonitoring ? '识别中' : (lan.remoteStartPending ? 'OCR 启动中' : '待机未运行');
                const ocrText = lan.remoteOcrReady ? 'OCR 就绪' : 'OCR 待启动';
                const winText = lan.remoteWindowFound ? '已检测到 DNF 窗口' : '未检测到 DNF 窗口';
                const algoText = lan.remoteDeathAlgorithm === 1 ? '打补丁红蓝' : '大X颜色个数';
                telemetryStatus.textContent = `采集端状态：${monText} · ${ocrText} · ${winText} · 算法:${algoText} · 已同步 ${lan.remoteRecentEventCount || 0} 条击杀记录（本机已锁定禁用本地捕获与 OCR）。`;
            } else if (lan.connected) {
                telemetryStatus.textContent = '已连接采集端服务器，正在等待采集端状态同步（本机已锁定禁用本地捕获与 OCR）。';
            } else {
                telemetryStatus.textContent = '客户端（推流机 · 纯操控端）：已锁定禁用本地画面捕获与 OCR，连接采集端后可远程启停监控、修改阵容/比分并在本机输出 OBS。';
            }
        } else {
            telemetryStatus.textContent = '单机模式：所有采集、OCR 与展示均在本机运行。';
        }
    }
    if (autoSend) {
        autoSend.checked = lan.teamSyncAutoSend === true;
        autoSend.disabled = !isClient || (lan.connected &&
            (lan.teamSyncBidirectionalSupported === false ||
                lan.teamSyncClientWriteAllowed === false));
        autoSend.title = lan.connected && lan.teamSyncClientWriteAllowed === false
            ? '需要服务器先勾选允许客户端修改比赛状态' : '';
    }
    if (syncButton) {
        syncButton.disabled = !isClient || lan.teamSyncAutoReceive === true || !lan.connected ||
            lan.teamSyncPending || lan.teamSyncSupported === false;
        syncButton.textContent = lan.teamSyncPending ? '获取中...' : '获取服务器比赛状态';
    }
    if (undoButton) {
        undoButton.hidden = lan.teamSyncAutoReceive === true || !lan.teamSyncCanUndo;
        undoButton.disabled = lan.teamSyncAutoReceive === true;
    }
    if (syncStatus) {
        if (lan.role === 'server') {
            syncStatus.textContent = lan.connected
                ? `${lan.teamSyncSubscribed
                    ? '客户端已开启自动接收；服务器变化会主动推送。'
                    : '客户端未开启自动接收。'} ${lan.teamSyncAllowClientWrite
                    ? '已允许客户端提交修改。' : '客户端修改权限已关闭。'}`
                : '客户端连接后，可手动获取或订阅服务器比赛状态。';
        } else if (!isClient) {
            syncStatus.textContent = '切换为服务器或客户端后，可以同步比分、名单和战绩。';
        } else if (lan.connected && lan.teamSyncPushSupported === false) {
            syncStatus.textContent = '服务器版本不支持自动同步，请升级服务器软件；手动同步仍可使用。';
        } else if (lan.teamSyncAutoReceive) {
            const base = lan.connected
                ? (lan.teamSyncSubscribed ? '已自动订阅，服务器变化后会直接覆盖本地状态。' : '正在订阅服务器比赛状态。')
                : '已记住自动接收，连接服务器后会立即同步。';
            syncStatus.textContent = lan.teamSyncLastAutoResult ? `${base} ${lan.teamSyncLastAutoResult}` : base;
            if (lan.teamSyncAutoSend) {
                syncStatus.textContent += lan.teamSyncClientWriteAllowed
                    ? ' 本机后续修改会自动提交给服务器。'
                    : ' 正在等待服务器授权客户端修改。';
            }
        } else if (lan.teamSyncPending) {
            syncStatus.textContent = '正在读取服务器快照，本地状态不会改变。';
        } else if (lan.connected) {
            syncStatus.textContent = '手动获取比分、8 人队伍和战绩；确认前不会覆盖本地。';
        } else {
            syncStatus.textContent = '连接后可手动获取服务器的比分、队伍和战绩。';
        }
    }
}

function normalizeAliasDbAutoSyncState(value = {}) {
    const input = value && typeof value === 'object' ? value : {};
    const push = input.lastPush && typeof input.lastPush === 'object'
        ? input.lastPush : {};
    const pull = input.lastPull && typeof input.lastPull === 'object'
        ? input.lastPull : {};
    return {
        enabled: input.enabled !== false,
        inFlight: input.inFlight === true,
        manualInFlight: input.manualInFlight === true,
        authorized: input.authorized === true,
        libraryAdmin: input.libraryAdmin === true,
        librarySubmitReview: input.librarySubmitReview === true,
        appendSupported: input.appendSupported === true,
        lastSuccessAt: Math.max(0, Number(input.lastSuccessAt || 0)),
        nextDueAt: Math.max(0, Number(input.nextDueAt || 0)),
        lastPush: {
            status: String(push.status || 'pending'),
            message: String(push.message || '尚未执行')
        },
        lastPull: {
            status: String(pull.status || 'failed'),
            message: String(pull.message || '尚未执行')
        },
        lastResult: String(input.lastResult || '')
    };
}

function renderAliasDbAutoSync(value = aliasDbAutoSyncState || {}) {
    const aliasDbAutoSync = normalizeAliasDbAutoSyncState(value);
    aliasDbAutoSyncState = aliasDbAutoSync;

    const toggle = document.getElementById('alias-auto-sync-enabled');
    if (toggle) {
        toggle.checked = aliasDbAutoSync.enabled;
        // The user may turn the feature off while a request is in flight;
        // C++ invalidates that request by generation and discards its result.
        toggle.disabled = false;
    }

    const state = document.getElementById('alias-auto-sync-state');
    if (state) {
        const working = aliasDbAutoSync.inFlight || aliasDbAutoSync.manualInFlight;
        state.textContent = aliasDbAutoSync.manualInFlight
            ? '手动同步中'
            : (aliasDbAutoSync.inFlight
                ? '执行中'
                : (aliasDbAutoSync.enabled ? '已启用' : '已关闭'));
        state.dataset.state = working ? 'working'
            : (aliasDbAutoSync.enabled ? 'enabled' : 'disabled');
    }

    const lastSuccess = document.getElementById('alias-auto-sync-last-success');
    if (lastSuccess) {
        lastSuccess.textContent = aliasDbAutoSync.lastSuccessAt > 0
            ? `上次成功：${cloudBroadcasterTime(aliasDbAutoSync.lastSuccessAt, true)}`
            : '上次成功：尚未执行';
    }

    const next = document.getElementById('alias-auto-sync-next');
    if (next) {
        let nextText = '下次执行：已关闭';
        if (aliasDbAutoSync.enabled) {
            nextText = aliasDbAutoSync.nextDueAt > 0
                ? `下次执行：${cloudBroadcasterTime(aliasDbAutoSync.nextDueAt, true)}`
                : (aliasDbAutoSync.authorized
                    ? '下次执行：立即执行'
                    : '下次执行：授权成功后立即执行');
        }
        next.textContent = nextText;
    }

    const push = document.getElementById('alias-auto-sync-push-result');
    const canPush = aliasDbAutoSync.libraryAdmin || aliasDbAutoSync.librarySubmitReview;
    if (push) {
        push.hidden = !canPush;
        push.textContent = `${aliasDbAutoSync.libraryAdmin ? '发布' : '提交审核'}：${aliasDbAutoSync.lastPush.message}`;
    }
    const pull = document.getElementById('alias-auto-sync-pull-result');
    if (pull) pull.textContent = `拉取：${aliasDbAutoSync.lastPull.message}`;

    const warning = document.getElementById('alias-auto-sync-warning');
    if (warning) {
        const showUnsupported = aliasDbAutoSync.enabled &&
            aliasDbAutoSync.authorized &&
            aliasDbAutoSync.lastPush.status === 'unsupported';
        warning.hidden = !showUnsupported;
        warning.textContent = showUnsupported
            ? '当前云函数不支持追加模式：自动任务只拉取，不会发送自动上传。请先更新云函数。'
            : '';
    }

    const busy = aliasDbAutoSync.inFlight || aliasDbAutoSync.manualInFlight;
    const syncBtn = document.getElementById('btn-sync-alias-db');
    if (syncBtn) {
        syncBtn.disabled = busy;
        syncBtn.title = busy ? '自动游戏ID库同步执行中，请稍候' : '';
    }
    const pushBtn = document.getElementById('btn-push-alias-db');
    if (pushBtn) {
        const isDirectAdmin = aliasDbAutoSync.libraryAdmin;
        const isReviewSubmit = !isDirectAdmin && aliasDbAutoSync.librarySubmitReview;
        pushBtn.hidden = !isDirectAdmin && !isReviewSubmit;
        pushBtn.textContent = isDirectAdmin ? '⬆ 发布到云端库（管理员）' : '⬆ 提交云端审核';
        pushBtn.disabled = busy || (!isDirectAdmin && !isReviewSubmit);
        pushBtn.title = busy
            ? '自动游戏ID库同步执行中，请稍候'
            : (isDirectAdmin
                ? '管理员直写权限：确认后将直接覆盖更新云端公共库（自动保存旧版快照）'
                : '需审核推送权限：确认后提交至后台待审队列，等待管理员审核生效');
    }
    updateSubmissionHistoryButtonBadge();
    if ((aliasDbAutoSync.libraryAdmin || aliasDbAutoSync.librarySubmitReview) &&
        aliasDbAutoSync.authorized &&
        !myLibrarySubmissionsState.loaded &&
        !myLibrarySubmissionsState.loading) {
        requestMyLibrarySubmissions(true);
    }
    updatePlayerLibraryControls();
}

function getCurrentMatchSnapshotFromWeb() {
    const players = [];
    document.querySelectorAll('#team-red .player-row').forEach(row => players.push(getRowData(row, 0)));
    document.querySelectorAll('#team-blue .player-row').forEach(row => players.push(getRowData(row, 1)));
    return {
        redScore: Number(document.querySelector('#team-red .team-score-input')?.value || 0),
        blueScore: Number(document.querySelector('#team-blue .team-score-input')?.value || 0),
        redPickMode,
        isFlipped: (document.getElementById('teams-wrap') || document.getElementById('main-container'))
            ?.style?.flexDirection === 'row-reverse',
        outputSeatLabelToKillFile,
        players
    };
}

function buildTeamSyncDiffHtml(snapshot, localBaseline) {
    const local = localBaseline || getCurrentMatchSnapshotFromWeb();
    const lines = [];
    const add = (label, before, after) => {
        if (String(before) === String(after)) return;
        lines.push(`<div><strong>${escapeHtml(label)}</strong>：` +
            `<span style="color:#f3a6a6">${escapeHtml(String(before))}</span> → ` +
            `<span style="color:#9ed4ff">${escapeHtml(String(after))}</span></div>`);
    };

    add('红队比分', local.redScore, snapshot.redScore);
    add('蓝队比分', local.blueScore, snapshot.blueScore);
    add('红队选人', local.redPickMode === 'first' ? '先选' : '后选', snapshot.redPickMode === 'first' ? '先选' : '后选');
    add('红蓝翻转', local.isFlipped ? '已翻转' : '未翻转', snapshot.isFlipped ? '已翻转' : '未翻转');
    add('TXT 选人顺序', local.outputSeatLabelToKillFile ? '输出' : '不输出',
        snapshot.outputSeatLabelToKillFile ? '输出' : '不输出');
    const teamText = value => Number(value) === 0 ? '红队' : (Number(value) === 1 ? '蓝队' : '无');
    add('上一击击杀队伍', teamText(local.lastKillerTeam), teamText(snapshot.lastKillerTeam));
    (Array.isArray(snapshot.players) ? snapshot.players : []).forEach((player, index) => {
        const before = local.players[index] || {};
        const seat = `${index < 4 ? '红' : '蓝'}${(index % 4) + 1}`;
        add(`${seat} 选手`, before.name || '空', player.name || '空');
        add(`${seat} 游戏ID`, (before.aliases || []).join('、') || '无', (player.aliases || []).join('、') || '无');
        add(`${seat} 战绩`, `${before.kills || 0}/${before.deaths || 0}/A${before.akCount || 0}`,
            `${player.kills || 0}/${player.deaths || 0}/A${player.akCount || 0}`);
        add(`${seat} 连杀进度`, before.currentStreak || 0, player.currentStreak || 0);
    });

    if (!lines.length) lines.push('<div>服务器比赛状态与本地相同。</div>');
    return '<div style="max-height:300px;overflow:auto;text-align:left;line-height:1.7">' +
        '<div style="margin-bottom:8px;color:#ffd87a">确认后将覆盖本地比分、队伍和战绩，最近识别记录不会同步。</div>' +
        lines.join('') + '</div>';
}

function showTeamSyncSnapshot(data) {
    const snapshot = data?.snapshot;
    const localBaseline = data?.localBaseline;
    if (!snapshot || !Array.isArray(snapshot.players) || snapshot.players.length !== 8) {
        pendingTeamSyncSnapshot = null;
        showAlert('服务器比赛状态格式无效，本地数据未修改。');
        return;
    }
    pendingTeamSyncSnapshot = snapshot;
    showConfirm(buildTeamSyncDiffHtml(snapshot, localBaseline), (ok) => {
        if (ok) {
            sendKeyLanCommand('cmd_apply_team_sync');
        } else {
            sendKeyLanCommand('cmd_cancel_team_sync');
        }
        pendingTeamSyncSnapshot = null;
    }, { okText: '确认覆盖本地', cancelText: '取消' });
}

function isKeyMappingPanelOpen() {
    return document.getElementById('key-mapping-overlay')?.classList.contains('active') === true;
}

function openKeyMappingPanel() {
    const overlay = document.getElementById('key-mapping-overlay');
    if (!overlay) return;
    keyMappingSettings = normalizeKeyMappingSettings(keyMappingSettings || {});
    keyMappingCaptureSlot = -1;
    setMoreControlsOpen(false);
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    renderKeyMappingPanel();
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: true });
}

function closeKeyMappingPanel() {
    const overlay = document.getElementById('key-mapping-overlay');
    if (!overlay) return;
    keyMappingCaptureSlot = -1;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: false });
}

function isKeyLanPanelOpen() {
    return document.getElementById('key-lan-overlay')?.classList.contains('active') === true;
}

function openKeyLanPanel() {
    const overlay = document.getElementById('key-lan-overlay');
    if (!overlay) return;
    keyMappingSettings = normalizeKeyMappingSettings(keyMappingSettings || {});
    setMoreControlsOpen(false);
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    renderKeyLanPanel();
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: true });
}

function closeKeyLanPanel() {
    const overlay = document.getElementById('key-lan-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: false });
}

function sendKeyMappingSettings(immediate = false) {
    if (!window.chrome?.webview || !keyMappingSettings) return;
    if (keyMappingSyncTimer) clearTimeout(keyMappingSyncTimer);
    const send = () => window.chrome.webview.postMessage({
        action: 'cmd_set_key_mapping_settings',
        settings: {
            enabled: keyMappingSettings.enabled,
            slots: keyMappingSettings.slots.map(slot => ({
                vk: slot.vk,
                label: slot.label,
                color: slot.color,
                opacity: slot.opacity
            }))
        }
    });
    if (immediate) send();
    else keyMappingSyncTimer = setTimeout(send, 90);
}

function keyLabelFromEvent(event) {
    const named = {
        ' ': 'Space',
        Spacebar: 'Space',
        Control: 'Ctrl',
        CapsLock: 'Caps',
        ArrowUp: 'Up',
        ArrowDown: 'Down',
        ArrowLeft: 'Left',
        ArrowRight: 'Right'
    };
    if (named[event.key]) return named[event.key];
    if (String(event.key || '').length === 1) return String(event.key).toUpperCase();
    return String(event.key || event.code || '').replace(/^Key/, '').replace(/^Digit/, '').slice(0, 16);
}

function beginKeyBindingCapture(index = selectedKeyMappingSlot) {
    selectedKeyMappingSlot = Math.max(0, Math.min(KEY_MAPPING_SLOT_COUNT - 1, Number(index) || 0));
    keyMappingCaptureSlot = selectedKeyMappingSlot;
    renderKeyMappingPanel();
}

function renderKeyMappingGrid() {
    const grid = document.getElementById('key-mapping-grid');
    if (!grid || !keyMappingSettings) return;
    grid.replaceChildren();
    keyMappingSettings.slots.forEach((slot, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'key-slot-button';
        if (index === selectedKeyMappingSlot) button.classList.add('selected');
        if (index === keyMappingCaptureSlot) button.classList.add('capturing');
        button.style.setProperty('--slot-color', slot.color);
        button.title = `技能 ${index + 1}：${slot.label || '未绑定'}`;
        button.innerHTML = `<span class="key-slot-number">${index + 1}</span>` +
            `<span class="key-slot-label">${escapeHtml(slot.label || '--')}</span>`;
        button.addEventListener('click', () => beginKeyBindingCapture(index));
        grid.appendChild(button);
    });
}

function syncKeySlotEditor() {
    if (!keyMappingSettings) return;
    const slot = keyMappingSettings.slots[selectedKeyMappingSlot];
    document.getElementById('key-slot-editor-index').textContent = `技能 ${selectedKeyMappingSlot + 1}`;
    const captureState = document.getElementById('key-capture-state');
    captureState.textContent = keyMappingCaptureSlot >= 0 ? '请按一个键盘按键' : '点击格子后按键';
    captureState.classList.toggle('active', keyMappingCaptureSlot >= 0);
    const capture = document.getElementById('key-binding-capture');
    capture.textContent = slot.label || '未绑定';
    capture.style.borderColor = slot.color;
    document.getElementById('key-slot-color').value = slot.color;
    document.getElementById('key-slot-color-text').value = slot.color;
    document.getElementById('key-slot-opacity').value = String(slot.opacity);
    document.getElementById('key-slot-opacity-value').value = String(slot.opacity);
}

function renderKeyMappingPanel() {
    if (!keyMappingSettings) keyMappingSettings = createDefaultKeyMappingSettings();
    const status = document.getElementById('key-mapping-status');
    status.textContent = '默认 QWERTY+Ctrl / ASDFGH+Alt · 点击技能格后直接按键绑定';
    document.getElementById('key-mapping-enabled').checked = keyMappingSettings.enabled;
    const displayButton = document.getElementById('btn-key-display-toggle');
    displayButton.textContent = keyMappingSettings.windowVisible ? '关闭响应窗口' : '打开响应窗口';
    displayButton.classList.toggle('accent', keyMappingSettings.windowVisible);
    document.getElementById('btn-key-display-toggle').disabled = !keyMappingSettings.httpReady;
    renderKeyMappingGrid();
    syncKeySlotEditor();
}

function resetKeyMappingDefaults() {
    if (!keyMappingSettings) keyMappingSettings = createDefaultKeyMappingSettings();
    keyMappingSettings.slots.forEach((slot, index) => {
        slot.vk = KEY_MAPPING_DEFAULT_VKS[index];
        slot.label = KEY_MAPPING_DEFAULT_LABELS[index];
    });
    selectedKeyMappingSlot = 0;
    keyMappingCaptureSlot = -1;
    renderKeyMappingPanel();
    sendKeyMappingSettings(true);
}

function applyKeySlotStyleFromInputs(sourceId) {
    if (!keyMappingSettings) return;
    const slot = keyMappingSettings.slots[selectedKeyMappingSlot];
    if (sourceId === 'key-slot-color' || sourceId === 'key-slot-color-text') {
        const raw = document.getElementById(sourceId).value;
        if (/^#[0-9a-f]{6}$/i.test(raw)) slot.color = normalizeKeyColor(raw);
    } else {
        const value = Math.max(0, Math.min(100, Number(document.getElementById(sourceId).value || 0)));
        slot.opacity = value;
    }
    renderKeyMappingPanel();
    sendKeyMappingSettings();
}

document.addEventListener('keydown', (event) => {
    if (keyMappingCaptureSlot < 0 || !isKeyMappingPanelOpen()) return;
    const vk = Number(event.keyCode || event.which || 0);
    if (vk <= 0 || vk > 254) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const slot = keyMappingSettings.slots[keyMappingCaptureSlot];
    slot.vk = vk;
    slot.label = keyLabelFromEvent(event);
    selectedKeyMappingSlot = keyMappingCaptureSlot;
    keyMappingCaptureSlot = -1;
    renderKeyMappingPanel();
    sendKeyMappingSettings(true);
}, true);

function applyStateFromServer(state) {
    isSyncingFromServer = true;
    applyWebTheme(state.webTheme);

    isMonitoring = state.isMonitoring;
    isStartPending = !!state.isStartPending && !isMonitoring;
    const incomingLan = state.keyMappingSettings?.lan || keyMappingSettings?.lan || {};
    const isLanClient = incomingLan.role === 'client';
    const isLanClientConnected = isLanClient && incomingLan.connected === true;
    const btnMonitor = document.getElementById('btn-monitor');
    btnMonitor.disabled = false;
    btnMonitor.removeAttribute('aria-busy');
    if (isMonitoring) {
        btnMonitor.innerHTML = isLanClient ? '🛑 停止远程采集' : '🛑 停止';
        btnMonitor.className = 'ctrl-btn btn-monitor-stop';
        btnMonitor.title = isLanClient ? '停止采集端服务器（游戏机）监控' : '';
    } else if (isStartPending) {
        btnMonitor.innerHTML = isLanClient ? '⏳ 采集端启动OCR...' : '⏳ 开启OCR服务中...';
        btnMonitor.className = 'ctrl-btn btn-monitor-pending';
        btnMonitor.disabled = true;
        btnMonitor.setAttribute('aria-busy', 'true');
        btnMonitor.title = isLanClient ? '采集端服务器的 OCR 服务正在启动中，请稍候...' : 'OCR 服务正在启动中，请稍候...';
    } else if (isLanClient && !isLanClientConnected) {
        btnMonitor.innerHTML = '🔗 待连采集端';
        btnMonitor.className = 'ctrl-btn btn-monitor-start';
        btnMonitor.title = '当前为双机客户端（操控端），已禁用本地 OCR；请先在「更多 → 双机协同」中连接采集端服务器。';
    } else {
        btnMonitor.innerHTML = isLanClient ? '▶ 远程运行' : '▶ 运行';
        btnMonitor.className = 'ctrl-btn btn-monitor-start';
        btnMonitor.title = isLanClient ? '远程启动采集端服务器（游戏机）监控' : '';
    }
    syncKillDisplayToggle(state);

    const teamsWrap = document.getElementById('teams-wrap') || document.getElementById('main-container');
    teamsWrap.style.flexDirection = state.isFlipped ? 'row-reverse' : 'row';

    samePick45 = !!state.samePick45;
    setRedPickMode(state.redPickMode || (state.redPickFirst === false ? 'second' : 'first'), false);

    outputSeatLabelToKillFile = !!state.outputSeatLabelToKillFile;
    const outputSeatToggle = document.getElementById('output-seat-label-toggle');
    if (outputSeatToggle) outputSeatToggle.checked = outputSeatLabelToKillFile;

    preferLocalAliases = !!state.preferLocalAliases;
    const preferLocalAliasesToggle = document.getElementById('prefer-local-aliases-toggle');
    if (preferLocalAliasesToggle) preferLocalAliasesToggle.checked = preferLocalAliases;

    systemFonts = normalizeSystemFonts(state.systemFonts);
    scoreboardTextStyles = normalizeScoreboardTextStyles(state.scoreboardTextStyles);
    killDisplaySettings = normalizeKillDisplaySettings(state.killDisplaySettings);
    if (Array.isArray(state.killVoices) && state.killVoices.length) {
        killVoices = state.killVoices
            .filter(v => v && Number.isInteger(v.index) && v.label)
            .map(v => ({ index: v.index, id: String(v.id || ''), label: String(v.label) }));
    }
    syncMainFxFullscreenToggle();
    const voiceSync = document.getElementById('voice-cloud-status');
    if (voiceSync) voiceSync.textContent = ({ waiting: '等待服务器音色列表', syncing: '正在同步音色与缓存…', disabled: '列表已同步；勾选后才下载音频', ready: '所选音色已缓存，直接本地播放', partial: '部分音频待下载，暂用离线语音', offline: '服务器暂不可用，保留并使用已有缓存' })[state.killVoiceSync?.status] || '等待同步';
    keyMappingSettings = normalizeKeyMappingSettings(state.keyMappingSettings || keyMappingSettings || {});
    aliasDbAutoSyncState = normalizeAliasDbAutoSyncState(state.aliasDbAutoSync || aliasDbAutoSyncState || {});
    renderAliasDbAutoSync(aliasDbAutoSyncState);
    cloudMatchState = normalizeCloudMatchState(state.cloudMatch || cloudMatchState || {});
    updatePlayerLibraryControls();
    if (cloudRenameRequestPending && !cloudMatchState.renaming) {
        if (cloudMatchState.lastError) {
            cloudRenameRequestPending = false;
            cloudRenameRequestedName = '';
            setTimeout(() => showAlert(cloudMatchState.lastError), 0);
        } else if (cloudMatchState.broadcasterName === cloudRenameRequestedName) {
            cloudRenameRequestPending = false;
            cloudRenameRequestedName = '';
        }
    }
    renderBroadcasterSidebar();
    if (isBroadcasterPreviewOpen()) renderBroadcasterPreview();
    applyScoreboardTextStyles(scoreboardTextStyles);
    applyKillDisplaySettings(killDisplaySettings);
    if (isKeyMappingPanelOpen()) renderKeyMappingPanel();
    if (isKeyLanPanelOpen()) renderKeyLanPanel();
    if (cloudMatchState.shouldPrompt && !cloudNamePromptHandled) {
        cloudNamePromptHandled = true;
        setTimeout(() => promptForBroadcasterName(), 0);
    }
    const duplicateNameError = !cloudMatchState.joined &&
        cloudMatchState.lastError.includes('名称') &&
        (cloudMatchState.lastError.includes('重复') ||
            cloudMatchState.lastError.includes('已存在') ||
            cloudMatchState.lastError.includes('被在线主播使用'));
    if (duplicateNameError && cloudLastNameErrorPrompt !== cloudMatchState.lastError) {
        cloudLastNameErrorPrompt = cloudMatchState.lastError;
        setTimeout(() => promptForBroadcasterName(cloudMatchState.lastError), 0);
    } else if (!duplicateNameError) {
        cloudLastNameErrorPrompt = '';
    }
    if (keyMappingSettings.lan.adminRequired && !keyMappingSettings.lan.isAdmin) {
        setTimeout(() => showKeyMappingAdminPrompt('DNF 以更高权限运行，按键映射需要管理员权限才能读取游戏内按键。'), 0);
    }
    if (isAppearancePanelOpen()) {
        renderAppearanceScopeTabs();
        renderAppearanceStyleList();
        renderKillLayoutEditor();
        syncAppearanceEditorFromActiveStyle();
    }

    deathXAlgorithm = Number(state.deathXAlgorithm || 0);
    deathPatchInstalled = !!state.deathPatchInstalled;
    const algoSelect = document.getElementById('death-algo-select');
    if (algoSelect && algoSelect.value !== String(deathXAlgorithm)) {
        algoSelect.value = String(deathXAlgorithm);
    }

    isProMode = state.isMfcVisible;
    const btnPro = document.getElementById('btn-pro');
    if (btnPro) {
        if (isLanClient) {
            btnPro.innerHTML = '🔒 采集端专属';
            btnPro.disabled = true;
            btnPro.style.background = '#333846';
            btnPro.title = '双机客户端（操控端）已禁用本地画面采集与专业校准，请在服务器端（游戏机）使用。';
        } else {
            btnPro.disabled = false;
            btnPro.innerHTML = isProMode ? '🙈 隐藏专业' : '👑 专业模式';
            btnPro.style.background = isProMode ? '#3a1a52' : '#5a2a82';
            btnPro.title = '';
        }
    }

    const btnAuth = document.getElementById('btn-auth');
    const authText = state.authText || '未激活';
    if (typeof state.authKey === 'string') {
        currentAuthKey = state.authKey.trim();
    }
    const authValidLike = state.isAuthValid || (state.authText && state.authText.includes("试用"));
    if (btnAuth) {
        // 按钮内显示精简状态，超出部分用 ...；完整授权日期放到悬浮提示里。
        btnAuth.innerHTML = `🔑 授权 <span class="auth-short">${escapeHtml(authText)}</span>`;
        btnAuth.title = '';
        btnAuth.setAttribute('data-auth-tooltip', `授权状态：${authText}`);
        btnAuth.style.borderColor = authValidLike ? "#00e5ff" : "#ff0055";
        btnAuth.style.color = authValidLike ? "#00e5ff" : "#ff0055";
    }

    // 🚨 接收来自 C++ 的最新输出目录并显示
    if (state.outputDir) {
        document.getElementById('dir-display').innerText = `📁 输出目录: ${state.outputDir}`;
    }

    if (Date.now() < pendingClearAllUntil) {
        recentEvents = [];
        renderReviewEvents();
        document.querySelector('#team-blue .team-score-input').value = 0;
        document.querySelector('#team-red .team-score-input').value = 0;
        document.querySelectorAll('.player-row').forEach(row => {
            const nameInp = row.querySelector('.name-input');
            if (nameInp) {
                nameInp.value = '';
                nameInp.classList.remove('input-error');
                nameInp.removeAttribute('data-error-msg');
            }
            row.querySelector('.stat-kill').value = '0';
            row.querySelector('.stat-death').value = '0';
            row.querySelector('.stat-ak').value = '-';
            const streak = row.querySelector('.stat-streak');
            if (streak) streak.value = '0';
        });
        resetSeatLabelsToDefault();
        isSyncingFromServer = false;
        updateStartButtonGuard();
        applyRealtimeReadOnlyState();
        return;
    }

    recentEvents = Array.isArray(state.recentEvents) ? state.recentEvents : [];
    matchHistory = normalizeMatchHistoryState(state.matchHistory);
    renderReviewEvents();

    document.querySelector('#team-blue .team-score-input').value = state.blueScore;
    document.querySelector('#team-red .team-score-input').value = state.redScore;

    const rows = document.querySelectorAll('.player-row');
    state.players.forEach((p, idx) => {
        if (idx >= 8) return;
        let row = rows[idx];
        let nameInp = row.querySelector('.name-input');
        if (!nameInp.classList.contains('input-error') && !shouldPreserveNoAliasInput(nameInp, p.name)) {
            nameInp.value = p.name;
        }
        row.querySelector('.stat-kill').value = p.kills;
        row.querySelector('.stat-death').value = p.deaths;
        row.querySelector('.stat-ak').value = p.akCount === 0 ? '-' : p.akCount;
        const streak = row.querySelector('.stat-streak');
        if (streak && document.activeElement !== streak) streak.value = Number(p.currentStreak) || 0;
    });
    rememberScoresForStreakPrompt();
    refreshPickLabels();
    isSyncingFromServer = false;
    updateStartButtonGuard();
    applyRealtimeReadOnlyState();
}

// 手动改大比分后询问是否清零所有选手的连杀：停手约 1 秒后问一次；程序识别 / 同步带来的比分变化不问
let streakPromptTimer = 0;
let streakPromptScores = '';
function currentScoreKey() {
    return (document.querySelector('#team-red .team-score-input')?.value || '0') + ':' + (document.querySelector('#team-blue .team-score-input')?.value || '0');
}
function rememberScoresForStreakPrompt() {
    if (!streakPromptTimer) streakPromptScores = currentScoreKey();
}
function watchScoreForStreakPrompt(input) {
    const check = () => setTimeout(() => {
        if (currentScoreKey() === streakPromptScores) return;
        clearTimeout(streakPromptTimer);
        streakPromptTimer = setTimeout(askResetStreaks, 1000);
    }, 0);
    ['mousedown', 'wheel', 'keyup', 'blur', 'change'].forEach(ev => input.addEventListener(ev, check));
    input.addEventListener('focus', () => { if (!streakPromptTimer) streakPromptScores = currentScoreKey(); });
}
function askResetStreaks() {
    if (document.activeElement?.classList?.contains('team-score-input')) {   // 还在改：失焦或停手后再问
        streakPromptTimer = setTimeout(askResetStreaks, 800);
        return;
    }
    if (customModal.classList.contains('active')) { streakPromptTimer = setTimeout(askResetStreaks, 800); return; }
    streakPromptTimer = 0;
    const scores = currentScoreKey();
    if (scores === streakPromptScores) return;
    streakPromptScores = scores;
    const hasStreak = [...document.querySelectorAll('.stat-streak')].some(i => (parseInt(i.value) || 0) > 0);
    // 比分变了 = 新的一局：不再弹窗，直接重置本局数据——所有选手连杀清零、场上全部复活。
    // 「连续阵亡没人头」、击杀记录、一血、复仇是跨局计算的，保留不动（需要时在「主播工具 → 情景状态」里手动清）。
    if (hasStreak) {
        document.querySelectorAll('.stat-streak').forEach(i => { i.value = '0'; });
        triggerSync();
    }
    window.chrome?.webview?.postMessage({ action: 'cmd_scene_reset', drought: false, history: false });
    if (typeof showToast === 'function') showToast(`比分改为 ${scores.replace(':', ' : ')}：已按新的一局处理（连杀清零、全部复活）`);
}

const triggerSync = () => {
    updateStartButtonGuard();
    pushStateToServer();
};

function getWebContentHeight() {
    const scrollTop = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    let bottom = 0;

    document.querySelectorAll('body *').forEach(el => {
        if (el.closest('.popover')) return;
        if (el.closest('.operation-history-overlay, .review-backdrop, .review-panel')) return;
        if (el.id === 'custom-modal' && !el.classList.contains('active')) return;
        if (el.closest('#custom-modal') && !document.getElementById('custom-modal')?.classList.contains('active')) return;

        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed') return;

        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) bottom = Math.max(bottom, rect.bottom + scrollTop);
    });

    const body = document.body;
    const html = document.documentElement;
    return Math.ceil(Math.max(
        bottom + 36,
        body.scrollHeight, body.offsetHeight,
        html.scrollHeight, html.offsetHeight,
        700
    ));
}

function requestWebWindowResize(force = false) {
    scheduleLayoutFit(!!force, force ? 'resize-force' : 'resize');
}

function getActivePlayerNames() {
    return Array.from(document.querySelectorAll('.name-input'))
        .map(input => input.value.trim())
        .filter(Boolean);
}

function getReviewEventStatus(event = {}) {
    return event.status || (event.statsApplied ? '已计入' : '未计入');
}

function normalizeMatchHistoryState(value = {}) {
    const entries = Array.isArray(value.entries) ? value.entries.map((entry, index) => ({
        id: entry?.id ?? index + 1,
        step: Number(entry?.step || index + 1),
        label: String(entry?.label || '比赛状态变更'),
        source: String(entry?.source || '本机'),
        time: String(entry?.time || '--:--:--'),
        detail: String(entry?.detail || '场上状态'),
        applied: entry?.applied !== false,
        current: entry?.current === true,
        redo: entry?.redo === true
    })) : [];
    const maxSteps = Math.max(1, Math.min(200, Number(value.maxSteps || 30)));
    const cursor = Math.max(0, Math.min(entries.length, Number(value.cursor || 0)));
    return {
        entries,
        cursor,
        maxSteps,
        canUndo: value.canUndo === true || cursor > 0,
        canRedo: value.canRedo === true || cursor < entries.length
    };
}

function getReviewEventClass(event = {}) {
    return event.undone ? 'is-undone' : (event.statsApplied ? 'is-applied' : 'is-pending');
}

function isReviewEventUndoable(event = {}) {
    return !!event && !event.readOnly && (!!event.undone || !!event.statsApplied);
}

function getReviewEventSource(event = {}) {
    return event.cloudSynced ? '云端同步' : '本机识别';
}

function getReviewEventMatchText(event = {}) {
    return `${event.killer || '待定'}击杀${event.dead || '待定'}`;
}

function getReviewEventDetailText(event = {}) {
    return [
        event.algorithm ? `算法：${event.algorithm}` : '',
        event.triggerSide ? `触发：${event.triggerSide}` : '',
        event.snapshotPath ? `截图：${event.snapshotPath}` : '',
        event.ocrSummary ? `OCR：${event.ocrSummary}` : '',
        event.candidateSummary ? `候选：${event.candidateSummary}` : ''
    ].filter(Boolean).join('\n');
}

function getMatchHistoryEntryState(entry, actualIndex) {
    if (entry?.redo || actualIndex >= matchHistory.cursor) return '待重做';
    if (actualIndex === matchHistory.cursor - 1) return '当前';
    return '已执行';
}

function getMatchHistoryEntryClass(entry, actualIndex) {
    if (actualIndex >= matchHistory.cursor) return 'is-redo';
    return actualIndex === matchHistory.cursor - 1 ? 'is-current' : 'is-applied';
}

function renderOperationHistory() {
    const list = document.getElementById('operation-history-list');
    const count = document.getElementById('operation-history-count');
    const dialogCount = document.getElementById('operation-history-count-dialog');
    const stepState = document.getElementById('operation-history-step-state');
    const undoButton = document.getElementById('btn-match-history-undo');
    const redoButton = document.getElementById('btn-match-history-redo');
    const maxStepsInput = document.getElementById('match-history-max-steps');
    const entries = Array.isArray(matchHistory.entries) ? matchHistory.entries : [];
    const countText = String(entries.length);

    if (count) count.textContent = countText;
    if (dialogCount) dialogCount.textContent = countText;
    if (stepState) stepState.textContent = `${matchHistory.cursor}/${matchHistory.maxSteps} 步`;
    const realtimeLocked = cloudMatchState?.realtimeFollowing === true;
    if (undoButton) undoButton.disabled = realtimeLocked || !matchHistory.canUndo;
    if (redoButton) redoButton.disabled = realtimeLocked || !matchHistory.canRedo;
    if (maxStepsInput && document.activeElement !== maxStepsInput) {
        maxStepsInput.value = String(matchHistory.maxSteps);
    }
    if (!list) {
        return;
    }

    if (entries.length === 0) {
        list.innerHTML = '<div class="operation-history-empty">暂无可查看的操作记录</div>';
        return;
    }

    const displayEntries = entries.map((entry, actualIndex) => ({ entry, actualIndex })).reverse();
    list.innerHTML = displayEntries.map(({ entry, actualIndex }) => {
        const status = getMatchHistoryEntryState(entry, actualIndex);
        const detail = entry.detail || '场上状态';
        const historyId = Number(entry.id) || 0;
        const isCurrent = actualIndex === matchHistory.cursor - 1;
        return `
            <div class="operation-history-item ${getMatchHistoryEntryClass(entry, actualIndex)}" role="button" tabindex="${realtimeLocked ? '-1' : '0'}" data-history-id="${historyId}" aria-disabled="${realtimeLocked ? 'true' : 'false'}" aria-current="${isCurrent ? 'step' : 'false'}" title="${realtimeLocked ? '实时同步期间不能回溯' : '点击回溯到此操作完成后'}" aria-label="${escapeHtml(`${entry.time || ''} ${entry.label || '比赛状态变更'} ${detail} 点击回溯到此步`.trim())}">
                <div class="operation-history-item-head">
                    <span class="operation-history-item-time">${escapeHtml(entry.time || '--:--:--')}</span>
                    <span class="operation-history-item-match">${escapeHtml(entry.label || '比赛状态变更')}</span>
                    <span class="operation-history-item-source">${escapeHtml(entry.source || '本机')}</span>
                </div>
                <div class="operation-history-item-foot">
                    <span class="operation-history-item-detail" title="${escapeHtml(detail)}">${escapeHtml(detail)}</span>
                    <span class="operation-history-item-status">${escapeHtml(status)}</span>
                </div>
            </div>`;
    }).join('');
}

function renderReviewEvents() {
    const list = document.getElementById('review-list');
    const count = document.getElementById('review-count');
    const toggleCount = document.getElementById('review-toggle-count');
    renderOperationHistory();
    if (!list || !count) return;

    count.textContent = String(recentEvents.length);
    if (toggleCount) toggleCount.textContent = String(recentEvents.length);
    if (recentEvents.length === 0) {
        list.innerHTML = '<div class="review-empty">暂无识别记录</div>';
        requestWebWindowResize(true);
        return;
    }

    list.innerHTML = recentEvents.map(ev => {
        const status = getReviewEventStatus(ev);
        const cls = getReviewEventClass(ev);
        const killer = ev.killer || '待定';
        const dead = ev.dead || '待定';
        const matchText = getReviewEventMatchText(ev);
        const detail = getReviewEventDetailText(ev);

        return `
            <div class="review-item ${cls}" data-id="${ev.id}">
                <div class="review-main">
                    <span class="review-time">${escapeHtml(ev.time || '--:--:--')}</span>
                    <span class="review-match" title="${escapeHtml(matchText)}"><span class="review-winner">${escapeHtml(killer)}</span><b>击杀</b><span class="review-loser">${escapeHtml(dead)}</span></span>
                    <span class="review-status">${escapeHtml(status)}</span>
                </div>
                <div class="review-sub" title="${escapeHtml(detail)}">${escapeHtml(ev.triggerSide || '未知触发侧')}</div>
                <div class="review-actions">
                    <button class="review-btn btn-review-undo" data-id="${ev.id}" ${ev.readOnly || (!ev.undone && !ev.statsApplied) ? 'disabled' : ''}>${ev.undone ? '恢复' : '撤销'}</button>
                </div>
            </div>`;
    }).join('');
    requestWebWindowResize(true);
}

function sendReviewUndo(eventId) {
    if (!window.chrome?.webview || cloudMatchState?.realtimeFollowing === true) return;
    window.chrome.webview.postMessage({ action: 'cmd_undo_event', id: Number(eventId) });
}

function sendMatchHistoryCommand(action) {
    if (!window.chrome?.webview || cloudMatchState?.realtimeFollowing === true) return false;
    window.chrome.webview.postMessage({ action });
    return true;
}

function restoreMatchHistoryEntry(entryId) {
    if (cloudMatchState?.realtimeFollowing === true) return false;
    const id = Number(entryId);
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    const entries = Array.isArray(matchHistory.entries) ? matchHistory.entries : [];
    const index = entries.findIndex(entry => Number(entry.id) === id);
    if (index < 0 || index === matchHistory.cursor - 1) return false;
    if (!window.chrome?.webview) return false;
    window.chrome.webview.postMessage({ action: 'cmd_match_history_restore', id });
    return true;
}

function sendMatchHistoryMaxSteps(value) {
    const maxSteps = Math.max(1, Math.min(200, Number.parseInt(value, 10) || 30));
    const input = document.getElementById('match-history-max-steps');
    if (input) input.value = String(maxSteps);
    if (!window.chrome?.webview) return false;
    window.chrome.webview.postMessage({
        action: 'cmd_set_match_history_max_steps',
        maxSteps
    });
    return true;
}

function isMatchHistoryShortcutTarget(target) {
    if (!target) return false;
    if (target.isContentEditable) return true;
    return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

// 比赛历史快捷键只作用于主界面，文本输入框保留浏览器自己的撤销行为。
document.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (cloudMatchState?.realtimeFollowing === true) return;
    if (isMatchHistoryShortcutTarget(event.target)) return;
    if (document.getElementById('custom-modal')?.classList.contains('active')) return;

    if (event.key && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.stopPropagation();
        sendMatchHistoryCommand('cmd_match_history_undo');
    } else if (event.key && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        event.stopPropagation();
        sendMatchHistoryCommand('cmd_match_history_redo');
    }
}, true);

function setReviewPanelOpen(open) {
    isReviewPanelOpen = !!open;
    const panel = document.getElementById('review-panel');
    const backdrop = document.getElementById('review-backdrop');
    const toggle = document.getElementById('btn-review-toggle');
    panel?.classList.toggle('is-open', isReviewPanelOpen);
    backdrop?.classList.toggle('is-open', isReviewPanelOpen);
    panel?.setAttribute('aria-hidden', isReviewPanelOpen ? 'false' : 'true');
    toggle?.setAttribute('aria-expanded', isReviewPanelOpen ? 'true' : 'false');
}

function toggleReviewPanel() {
    setReviewPanelOpen(!isReviewPanelOpen);
}

function setOperationHistoryOpen(open) {
    isOperationHistoryOpen = !!open;
    if (isOperationHistoryOpen) {
        setReviewPanelOpen(false);
        renderOperationHistory();
    }
    const overlay = document.getElementById('operation-history-overlay');
    const toggle = document.getElementById('btn-operation-history');
    overlay?.classList.toggle('is-open', isOperationHistoryOpen);
    overlay?.setAttribute('aria-hidden', isOperationHistoryOpen ? 'false' : 'true');
    toggle?.classList.toggle('is-open', isOperationHistoryOpen);
    toggle?.setAttribute('aria-expanded', isOperationHistoryOpen ? 'true' : 'false');
    document.body.classList.toggle('operation-history-open', isOperationHistoryOpen);
}

function toggleOperationHistory() {
    setOperationHistoryOpen(!isOperationHistoryOpen);
}

function syncKillDisplayToggle(state = {}) {
    const btn = document.getElementById('btn-kill-display-toggle');
    if (!btn) return;

    const ready = state.killDisplayHttpReady !== false;
    isKillDisplayWindowVisible = !!state.killDisplayWindowVisible;
    btn.classList.toggle('is-open', isKillDisplayWindowVisible);
    btn.checked = isKillDisplayWindowVisible;
    btn.disabled = !ready && !isKillDisplayWindowVisible;
    const status = document.getElementById('streamer-display-status');
    if (status) { status.textContent = isKillDisplayWindowVisible ? '显示中' : ready ? '已隐藏' : '展示服务暂不可用'; status.classList.toggle('is-visible', isKillDisplayWindowVisible); }
    btn.title = ready
        ? (isKillDisplayWindowVisible ? '点击关闭击杀展示页面' : '点击打开击杀展示页面')
        : (state.killDisplayHttpError || '击杀展示页本地服务未启动');
}

function setConsolePanelOpen(open, notifyCpp = true) {
    isConsolePanelOpen = !!open;
    const panel = document.getElementById('console-panel');
    const toggle = document.getElementById('btn-console-open');
    if (panel) {
        panel.hidden = !isConsolePanelOpen;
        panel.setAttribute('aria-hidden', isConsolePanelOpen ? 'false' : 'true');
    }
    if (toggle) {
        toggle.classList.toggle('active', isConsolePanelOpen);
        toggle.setAttribute('aria-expanded', isConsolePanelOpen ? 'true' : 'false');
        toggle.title = isConsolePanelOpen ? '关闭 C++ 运行日志' : '打开 C++ 运行日志';
    }
    if (isConsolePanelOpen) setMoreControlsOpen(false);
    if (notifyCpp && window.chrome?.webview) {
        window.chrome.webview.postMessage({
            action: 'cmd_set_console_panel_open',
            open: isConsolePanelOpen
        });
    }
    scheduleLayoutFit(true, isConsolePanelOpen ? 'console-open' : 'console-close');
}

// ==========================================
// 2. 内置弹窗系统
// ==========================================
function sanitizeConsoleColor(value) {
    const text = String(value || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(text) ? text : '#d7dde8';
}

function renderConsoleLogs() {
    const list = document.getElementById('console-list');
    const count = document.getElementById('console-count');
    const toggleCount = document.getElementById('console-toggle-count');
    if (!list || !count) return;

    count.textContent = String(cxxConsoleLogs.length);
    if (toggleCount) toggleCount.textContent = String(cxxConsoleLogs.length);
    if (cxxConsoleLogs.length === 0) {
        list.innerHTML = '<div class="console-empty">暂无日志</div>';
        return;
    }

    list.innerHTML = cxxConsoleLogs.map(log => {
        const color = sanitizeConsoleColor(log.color);
        return `<div class="console-line" style="color:${color}">${escapeHtml(log.text || '')}</div>`;
    }).join('');
    list.scrollTop = list.scrollHeight;
}

function appendConsoleLogs(logs) {
    if (!Array.isArray(logs) || logs.length === 0) return;
    for (const log of logs) {
        cxxConsoleLogs.push({
            text: String(log?.text || ''),
            color: sanitizeConsoleColor(log?.color)
        });
    }
    if (cxxConsoleLogs.length > 400) cxxConsoleLogs = cxxConsoleLogs.slice(-400);
    renderConsoleLogs();
}

const customModal = document.getElementById('custom-modal');
const modalMsg = document.getElementById('modal-msg');
const modalInputWrap = document.getElementById('modal-input-wrap');
const modalInput = document.getElementById('modal-input');
const modalInputToggle = document.getElementById('modal-input-toggle');
const modalInputHelp = document.getElementById('modal-input-help');
const modalCancel = document.getElementById('modal-cancel');
const modalOk = document.getElementById('modal-ok');
let currentModalCallback = null;
let currentAuthKey = '';

let currentModalOptions = {};

if (modalInputToggle) {
    modalInputToggle.addEventListener('click', () => {
        const revealed = modalInput.type === 'text';
        modalInput.type = revealed ? 'password' : 'text';
        modalInputToggle.textContent = revealed ? '显示' : '隐藏';
        modalInput.focus();
    });
}

const DNF_AREA_RE = /(广东|北京|上海|江苏|浙江|福建|四川|山东|河南|湖北|湖南|河北|辽宁|吉林|黑龙江|安徽|江西|广西|陕西|山西|重庆|天津|云南|贵州|新疆|西藏|青海|甘肃|宁夏|内蒙古|东北|西北|西南|跨)([1-9])/;
const DNF_JOB_KEYWORDS = [
    '鬼剑士','剑魂','狂战士','阿修罗','鬼泣','剑影','驭剑士','暗殿骑士','契魔者','流浪武士','刃影',
    '格斗家','气功师','散打','街霸','柔道','柔道家','男柔道','女柔道',
    '神枪手','漫游枪手','枪炮师','机械师','弹药专家','合金战士',
    '魔法师','元素师','召唤师','战斗法师','魔道学者','小魔女','次元行者','血法师','逐风者','冰结师',
    '圣职者','圣骑士','蓝拳','蓝拳圣使','蓝拳使者','驱魔师','复仇者','巫女','异端审判者','诱魔者','帕拉丁',
    '暗夜使者','刺客','死灵术士','忍者','影舞者',
    '守护者','精灵骑士','混沌魔灵','龙骑士','黑暗武士','缔造者'
];

function escapeHtml(str) {
    return String(str || '').replace(/[&<>'"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch]));
}

function parseInlineMainAliasInput(raw) {
    const text = (raw || '').trim();
    const sep = text.indexOf('|');
    if (sep <= 0 || sep >= text.length - 1) return null;
    const mainName = text.slice(0, sep).trim();
    const aliasName = text.slice(sep + 1).trim();
    if (!mainName || !aliasName) return null;
    return { mainName, aliasName };
}

function parseAliasInput(raw) {
    const original = (raw || '').trim();
    const parts = original.split('#');
    let body = (parts[0] || '').trim();
    const declaredJob = parts.length > 1 ? parts.slice(1).join('#').trim() : '';
    const areaMatch = body.match(DNF_AREA_RE);
    const declaredArea = areaMatch ? areaMatch[0] : '';
    let realId = body;
    if (declaredArea) realId = (body.slice(0, areaMatch.index) + body.slice(areaMatch.index + declaredArea.length)).trim();
    const isOnlyArea = !!declaredArea && realId === '' && !declaredJob;
    const jobLike = DNF_JOB_KEYWORDS.some(job => original === job || original.includes(job));
    const isSymbolLike = realId !== '' && !/[\u4e00-\u9fa5A-Za-z0-9]/.test(realId);
    return { original, realId, declaredArea, declaredJob, isOnlyArea, jobLike, isSymbolLike };
}

function getAliasValidationError(raw) {
    const alias = (raw || '').trim();
    if (!alias) return '游戏ID不能为空';
    const p = parseAliasInput(alias);
    if (!p.realId) return `游戏ID【${alias}】缺少真实ID，不能只填大区或职业。`;
    // 允许游戏ID列表保留 2 字短 ID；短 ID 只做警告，并在开始监控时拦截。
    return '';
}

function isLegacyShortAliasWithoutMeta(raw) {
    const alias = (raw || '').trim();
    if (!alias) return false;
    const p = parseAliasInput(alias);
    const realLen = Array.from(p.realId || '').length;
    return !!p.realId && realLen < 3 && !p.declaredArea && !p.declaredJob;
}

function getLegacyShortAliasDeleteReason(raw) {
    const id = parseAliasInput(raw).realId || raw;
    return `游戏ID【${raw}】是旧库短ID，真实ID少于3个字符且没有大区/#职业，容易误识别。不会自动删除；建议后续改成“上海1${id}”或“${id}#职业”。`;
}

function getActiveShortIdViolations() {
    const violations = [];
    document.querySelectorAll('.player-row').forEach(row => {
        const input = row.querySelector('.name-input');
        if (!input) return;
        const playerName = input.value.trim();
        if (!playerName || input.classList.contains('input-error')) return;
        const aliases = getCleanAliases(playerName);
        const badAliases = aliases.filter(a => isLegacyShortAliasWithoutMeta(a));
        if (badAliases.length > 0) {
            violations.push({ row, input, playerName, badAliases });
        }
    });
    return violations;
}

function getActiveNoAliasViolations() {
    const violations = [];
    document.querySelectorAll('.player-row').forEach(row => {
        const input = row.querySelector('.name-input');
        if (!input) return;
        const playerName = input.value.trim();
        if (!playerName || input.classList.contains('input-error')) return;
        const aliases = getCleanAliases(playerName);
        if (aliases.length === 0) {
            violations.push({ row, input, playerName });
        }
    });
    return violations;
}

function getActiveSameJobShortWarnings() {
    const warnings = [];
    const teamGroups = [
        Array.from(document.querySelectorAll('#team-red .player-row')),
        Array.from(document.querySelectorAll('#team-blue .player-row'))
    ];

    teamGroups.forEach((rows, teamIdx) => {
        const byJob = new Map();
        rows.forEach(row => {
            const input = row.querySelector('.name-input');
            if (!input) return;
            const playerName = input.value.trim();
            if (!playerName || input.classList.contains('input-error')) return;
            const aliases = getCleanAliases(playerName);
            aliases.forEach(alias => {
                const meta = parseAliasInput(alias);
                const realLen = Array.from(meta.realId || '').length;
                const isShortOrSymbol = meta.isSymbolLike || (realLen > 0 && realLen < 3);
                if (!isShortOrSymbol || !meta.declaredJob) return;
                const key = meta.declaredJob.trim();
                if (!key) return;
                if (!byJob.has(key)) byJob.set(key, []);
                byJob.get(key).push({ row, input, playerName, alias, job: key, teamIdx });
            });
        });

        byJob.forEach(items => {
            const uniquePlayers = new Set(items.map(x => x.playerName));
            if (uniquePlayers.size < 2) return;
            const names = Array.from(uniquePlayers).join('、');
            items.forEach(item => {
                warnings.push({
                    row: item.row,
                    input: item.input,
                    playerName: item.playerName,
                    alias: item.alias,
                    job: item.job,
                    message: `同队存在多个短ID/纯符号ID声明了 #${item.job}：${names}。如果 OCR 只读到职业，程序不会强判；建议补更完整ID或大区。`
                });
            });
        });
    });

    return warnings;
}

function updateStartButtonGuard() {
    const btnMonitor = document.getElementById('btn-monitor');
    if (!btnMonitor) return [];
    if (cloudMatchState?.realtimeFollowing === true) {
        btnMonitor.disabled = true;
        btnMonitor.className = 'ctrl-btn btn-monitor-stop btn-monitor-disabled';
        btnMonitor.innerHTML = '<span aria-hidden="true">&#9940;</span> 实时同步中';
        btnMonitor.title = '正在实时同步其他主播，请先停止实时同步。';
        return [];
    }

    document.querySelectorAll('.player-row.short-id-block-row, .player-row.short-id-warn-row, .player-row.same-job-warn-row, .player-row.no-alias-block-row').forEach(row => {
        row.classList.remove('short-id-block-row', 'short-id-warn-row', 'same-job-warn-row', 'no-alias-block-row');
        row.removeAttribute('data-short-id-warning');
        row.removeAttribute('data-no-alias-warning');
        row.removeAttribute('data-same-job-warning');
    });

    const shortWarnings = getActiveShortIdViolations();
    shortWarnings.forEach(v => {
        const msg = `该选手存在旧库短ID：${v.badAliases.join('、')}。不会自动删除，但建议补充大区或 #职业。`;
        v.row.classList.add('short-id-warn-row');
        v.row.setAttribute('data-short-id-warning', msg);
        if (v.input) v.input.title = msg;
    });

    const sameJobWarnings = getActiveSameJobShortWarnings();
    sameJobWarnings.forEach(v => {
        v.row.classList.add('same-job-warn-row');
        v.row.setAttribute('data-same-job-warning', v.message);
        if (v.input && !v.input.title) v.input.title = v.message;
    });

    const noAliasViolations = getActiveNoAliasViolations();
    noAliasViolations.forEach(v => {
        const msg = '该选手没有可用于识别的游戏ID。';
        v.row.classList.add('no-alias-block-row');
        v.row.setAttribute('data-no-alias-warning', msg);
        if (v.input) v.input.title = msg;
    });

    if (!isMonitoring && isStartPending) {
        btnMonitor.disabled = true;
        btnMonitor.classList.add('btn-monitor-disabled');
        btnMonitor.title = 'OCR 服务正在启动中，请稍候...';
        return noAliasViolations.concat(shortWarnings);
    }

    // 允许游戏ID列表存在 2 字短 ID，但开始监控必须拦截：短 ID 容易被 OCR 误识别。
    const shouldBlockStart = !isMonitoring && (noAliasViolations.length > 0 || shortWarnings.length > 0);
    btnMonitor.disabled = shouldBlockStart;
    btnMonitor.classList.toggle('btn-monitor-disabled', shouldBlockStart);

    if (shouldBlockStart) {
        const titleParts = [];
        if (noAliasViolations.length) {
            const names = noAliasViolations.map(v => v.playerName).join('、');
            titleParts.push(`以下选手没有可识别的游戏ID：${names}`);
        }
        if (shortWarnings.length) {
            const names = shortWarnings.map(v => `【${v.playerName}】${v.badAliases.join('、')}`).join('；');
            titleParts.push(`以下选手存在未加大区/#职业的2字短ID：${names}`);
        }
        btnMonitor.title = `无法开始：${titleParts.join('；')}`;
    } else {
        const titleParts = [];
        if (sameJobWarnings.length) titleParts.push('同队存在相同 #职业 的短ID/纯符号ID；只靠职业时不会强判。');
        btnMonitor.title = titleParts.join(' ');
    }

    return noAliasViolations.concat(shortWarnings);
}

function getStartGuardMessage() {
    const noAlias = getActiveNoAliasViolations();
    const shortIds = getActiveShortIdViolations();
    const lines = [];
    noAlias.forEach(v => lines.push(`【${v.playerName}】没有可识别的游戏ID`));
    shortIds.forEach(v => lines.push(`【${v.playerName}】存在未加大区/#职业的2字短ID：${v.badAliases.join('、')}`));
    if (!lines.length) return '';
    return `检测到上场选手信息不完整，暂不能开始监控：\n\n${lines.join('\n')}\n\n请绑定游戏ID；2字短ID请补充大区或 #职业。`;
}

function getNoAliasGuardMessage(violations = getActiveNoAliasViolations()) {
    if (!violations.length) return '';
    const lines = violations.map(v => `【${v.playerName}】没有可识别的游戏ID`);
    return `检测到上场选手信息不完整，暂不能开始监控：\n\n${lines.join('\n')}\n\n请绑定游戏ID。`;
}

function isAliasInputValid(raw) {
    return !getAliasValidationError(raw);
}

function renderAliasInputHelp() {
    if (!modalInputHelp || currentModalOptions.type !== 'alias') return;
    const val = modalInput.value.trim();
    const p = parseAliasInput(val);
    let html = `
        <div class="alias-help-title">推荐格式：</div>
        <div class="alias-help-examples">
            <span>王大枪</span><span>上海1王大枪</span><span>王大枪上海1</span><span>上海1王大枪#枪炮师</span>
        </div>
        <div class="alias-help-note">职业属性写在 <b>#</b> 后面。更容易识别成功</div>
        <div class="alias-help-note">真实ID少于3个字符时最好加上大区或者职业。</div>
    `;
    if (val) {
        html += `<div class="alias-parse-result">已识别：ID=<b>${escapeHtml(p.realId || '未检测到')}</b>`;
        if (p.declaredArea) html += `　大区=<b>${escapeHtml(p.declaredArea)}</b>`;
        if (p.declaredJob) html += `　职业=<b>${escapeHtml(p.declaredJob)}</b>`;
        html += `</div>`;
        const aliasRuleError = getAliasValidationError(val);
        const dupOwner = findDuplicateGameIdOwner(val, pendingAliasPromptName);
        if (p.isOnlyArea) html += `<div class="alias-help-warning">当前只检测到大区，缺少真实ID，例如“${escapeHtml(p.declaredArea)}一~一.”。</div>`;
        else if (aliasRuleError) html += `<div class="alias-help-warning">${escapeHtml(aliasRuleError)}</div>`;
        else if (dupOwner) html += `<div class="alias-help-info">提示：游戏ID【${escapeHtml(val)}】目前也在选手【${escapeHtml(dupOwner.ownerName)}】名下（允许共用）。</div>`;
        else if (p.realId && !p.declaredArea && p.isSymbolLike) html += `<div class="alias-help-warning">这是纯符号/难OCR ID，建议加大区提高命中率。</div>`;
        else if (p.jobLike && !p.declaredJob && !p.declaredArea) html += `<div class="alias-help-info">检测到职业词：会按真实ID保存；如要声明职业属性，请写成“真实ID#职业”。</div>`;
    }
    modalInputHelp.innerHTML = html;
}

function resetModalInputUi() {
    customModal.classList.remove('identity-merge-modal');
    customModal.classList.remove('secret-prompt-modal');
    modalInput.type = 'text';
    modalInput.placeholder = '';
    if (modalInputWrap) modalInputWrap.style.display = 'none';
    if (modalInputToggle) {
        modalInputToggle.style.display = 'none';
        modalInputToggle.textContent = '显示';
    }
    currentModalOptions = {};
    modalOk.textContent = '确定';
    modalCancel.textContent = '取消';
    if (modalInputHelp) {
        modalInputHelp.style.display = 'none';
        modalInputHelp.innerHTML = '';
    }
}

modalInput.addEventListener('input', () => {
    if (currentModalOptions.type === 'alias') renderAliasInputHelp();
});

function showAliasPrompt(playerName, callback, msg = null, initialValue = '') {
    if (!canEditPlayerLibrary()) return;
    pendingAliasPromptActive = true;
    pendingAliasPromptName = (playerName || '').trim();

    showPrompt(msg || `为【${playerName}】绑定新游戏ID:`, (val) => {
        pendingAliasPromptActive = false;
        pendingAliasPromptName = '';
        callback(val);
    }, {
        type: 'alias',
        placeholder: '例：“王大枪”或者“上海1王大枪#枪炮师”',
        value: initialValue || ''
    });
}


function showConfirm(msg, callback, options = {}) {
    resetModalInputUi();
    currentModalOptions = {};
    modalMsg.innerHTML = msg;
    modalInput.style.display = 'none';
    modalCancel.style.display = 'inline-block';
    modalOk.textContent = options.okText || '确定';
    modalCancel.textContent = options.cancelText || '取消';
    if (options.variant === 'identity-merge') {
        customModal.classList.add('identity-merge-modal');
    }
    customModal.classList.add('active');
    currentModalCallback = callback;
}
function showPrompt(msg, callback, options = {}) {
    resetModalInputUi();
    currentModalOptions = options || {};
    modalMsg.innerHTML = msg;
    modalOk.textContent = '确定';
    modalCancel.textContent = '取消';
    modalCancel.style.display = 'inline-block';
    if (modalInputWrap) modalInputWrap.style.display = 'flex';
    modalInput.style.display = 'block';
    const isSecret = !!options.secret;
    if (isSecret) customModal.classList.add('secret-prompt-modal');
    modalInput.type = isSecret ? 'password' : 'text';
    if (modalInputToggle) {
        modalInputToggle.style.display = isSecret ? 'inline-flex' : 'none';
        modalInputToggle.style.alignItems = 'center';
        modalInputToggle.style.justifyContent = 'center';
        modalInputToggle.textContent = '显示';
    }
    modalInput.value = options.value || '';
    modalInput.placeholder = options.placeholder || '';
    if (modalInputHelp) {
        modalInputHelp.style.display = options.type === 'alias' ? 'block' : 'none';
        modalInputHelp.innerHTML = '';
    }
    customModal.classList.add('active');
    if (options.type === 'alias') renderAliasInputHelp();
    modalInput.focus();
    currentModalCallback = callback;
}
function showAlert(msg, onOk = null) {
    resetModalInputUi();
    modalMsg.innerHTML = msg.replace(/\n/g, '<br>');
    modalInput.style.display = 'none';
    modalCancel.style.display = 'none';
    customModal.classList.add('active');
    currentModalCallback = (res) => {
        modalCancel.style.display = 'inline-block';
        if (res === true && typeof onOk === 'function') onOk();
    };
}

function normalizePlayerIdentityState(value) {
    const state = value && typeof value === 'object' ? value : {};
    const normalizeNames = list => Array.isArray(list) ? list.map(v => String(v || '').trim()).filter(Boolean) : [];
    const normalizeIds = list => uniqueAliasArray(normalizeNames(list));
    return {
        revision: Number(state.revision ?? 1),
        entries: Array.isArray(state.entries) ? state.entries.map(entry => ({
            name: String(entry?.name || '').trim(),
            ids: normalizeIds(entry?.ids)
        })).filter(entry => entry.name) : [],
        groups: Array.isArray(state.groups) ? state.groups.map(group => ({
            groupId: String(group?.groupId || ''),
            source: group?.source === 'manual' ? 'manual' : 'automatic',
            names: normalizeNames(group?.names),
            ids: normalizeIds(group?.ids)
        })).filter(group => group.groupId && group.names.length >= 1) : [],
        exactMatches: Array.isArray(state.exactMatches) ? state.exactMatches.map(item => ({
            groupId: String(item?.groupId || ''),
            names: normalizeNames(item?.names)
        })).filter(item => item.groupId && item.names.length) : [],
        overlapSuggestions: Array.isArray(state.overlapSuggestions) ? state.overlapSuggestions.map(item => ({
            leftName: String(item?.leftName || '').trim(),
            rightName: String(item?.rightName || '').trim(),
            commonIdCount: Number(item?.commonIdCount || 0),
            commonGameIds: normalizeIds(item?.commonGameIds),
            ignored: !!item?.ignored
        })).filter(item => item.leftName && item.rightName && item.commonIdCount >= 1) : []
    };
}

function getIdentityGroupForName(name) {
    const target = String(name || '').trim();
    if (!target || !playerIdentityState) return null;
    return identityGroupsByName.get(target) || null;
}

function sendPlayerIdentityCommand(action, payload = {}) {
    if (action === 'cmd_identity_refresh') {
        window.chrome?.webview?.postMessage({ action });
        return true;
    }
    if (!canEditPlayerLibrary() || !window.chrome?.webview) return false;
    if (action === 'cmd_identity_reset_local' &&
        (payload.confirmed !== true || getPlayerLibraryResetBlockReason())) return false;
    const draftKey = payload.draftKey;
    const draft = identityEditorDrafts.get(draftKey);
    const { draftKey: unused, selectionChange, ...command } = payload;
    const requestId = `web-identity-${++identityRequestSerial}`;
    identityCommandPending = { action, requestId, revision: draft?.revision ?? payload.revision ?? playerIdentityState.revision,
        draftKey, draftValues: draft ? JSON.stringify(draft.values) : '', selectionChange, confirmed: false };
    identityLibraryNotice = '';
    window.chrome.webview.postMessage({ action, ...command,
        revision: identityCommandPending.revision, requestId });
    updatePlayerLibraryControls();
    return true;
}

function requestPlayerLibraryReset() {
    const blocked = getPlayerLibraryResetBlockReason();
    if (blocked) { showAlert(escapeHtml(blocked)); return; }
    const revision = playerIdentityState.revision;
    showConfirm('确定删除全部本地选手吗？<br><br>' +
        '将停止监控，删除全部本地选手（名称、游戏ID、身份归并关系），并清空场上8个位置的选手名称、ID和个人战绩。<br><br>' +
        '选手库与players_config.txt一并备份并清空；备份失败则不删除。队伍总分、最近战绩记录和云端库保持不变，不向云端提交删除。<br><br>' +
        '删除成功后关闭自动同步；恢复公共库请手动点击“同步云端库”。', ok => {
        if (!ok) return;
        const reason = getPlayerLibraryResetBlockReason();
        if (reason) { showAlert(escapeHtml(reason)); return; }
        clearPendingDeleteRequests();
        updateSubmissionHistoryButtonBadge();
        sendPlayerIdentityCommand('cmd_identity_reset_local', { confirmed: true, revision });
    }, { okText: '删除本地选手库' });
}

function identityIdsFromText(text) {
    return uniqueAliasArray(String(text || '').split(/[()（）,，\n\r\t ]+/).map(value => value.trim()).filter(Boolean));
}

function renderIdentityIdEditor(group, standaloneName = '') {
    const groupId = escapeHtml(group?.groupId || '');
    const name = String(standaloneName || '').trim();
    const escapedName = escapeHtml(name);
    const editorKey = group ? 'group:' + group.groupId : 'name:' + name;
    const label = '游戏ID';
    const ids = identityEditorDrafts.get(editorKey)?.values || (group ? group.ids : identityIdsForName(name));
    const rows = ids.map(id => `
        <div class="identity-id-editor-row">
            <input type="text" class="identity-id-input" value="${escapeHtml(id)}" title="${label}">
            <button type="button" class="identity-card-action identity-id-remove" title="删除这条${label}">删除</button>
        </div>`).join('');
    return `
        <div class="identity-id-editor" data-group-id="${groupId}" data-name="${escapedName}" data-editor-key="${escapeHtml(editorKey)}">
            <div class="identity-id-editor-title">${group ? '共用' : '独立选手'}${label}</div>
            <div class="identity-id-editor-rows">${rows || `<div class="identity-empty">暂无${label}</div>`}</div>
            <div class="identity-id-editor-actions">
                <button type="button" class="identity-card-action identity-id-add" data-group-id="${groupId}" data-name="${escapedName}">+ 添加${label}</button>
                <button type="button" class="identity-card-action identity-id-reset">撤销修改</button>
                <button type="button" class="identity-card-action primary identity-id-save" data-group-id="${groupId}" data-name="${escapedName}">${group ? '保存整组' : '保存' + label}</button>
            </div>
        </div>`;
}

function identityValueMatches(value, query) {
    return !query || String(value || '').toLocaleLowerCase().includes(query);
}

function identityIdsForName(name) {
    const entry = identityEntriesByName.get(name);
    if (entry) return entry.ids;
    const group = getIdentityGroupForName(name);
    return group ? group.ids : [];
}

function findIdentityEntryByName(name) {
    const target = String(name || '').trim();
    if (!target || !playerIdentityState) return null;
    return identityEntriesByName.get(target) || (identityGroupsByName.has(target) ? { name: target, ...identityGroupsByName.get(target) } : null);
}

function renderIdentitySelectionSummary() {
    const names = [...identitySelectedNames].map(name => String(name || '').trim()).filter(Boolean);
    const count = document.getElementById('identity-selected-count');
    const selectedNames = document.getElementById('identity-selected-names');
    if (count) count.textContent = '已选择 ' + names.length + ' 个名称';
    if (selectedNames) {
        selectedNames.textContent = names.length ? names.join('、') : '暂无选手';
        selectedNames.title = names.length ? names.join('、') : '暂无选手';
    }
}

function buildIdentityMergePreview(names) {
    const query = identitySearchQuery.trim().toLocaleLowerCase();
    const ids = [];
    const seen = new Set();
    const rows = names.map(name => {
        const group = getIdentityGroupForName(name);
        const key = group ? 'group:' + group.groupId : 'name:' + name;
        if (seen.has(key)) return '';
        seen.add(key);
        const sourceIds = identityIdsForName(name);
        ids.push(...sourceIds);
        const label = group ? group.names.join('、') : name;
        return `<div class="identity-merge-source"><b>${escapeHtml(label)}</b><span>${sourceIds.length ? sourceIds.map(escapeHtml).join('、') : '暂无游戏ID'}</span></div>`;
    }).join('');
    const merged = uniqueAliasArray(ids);
    return {
        query,
        rows,
        merged: merged.length ? merged.map(escapeHtml).join('、') : '暂无游戏ID'
    };
}

function renderIdentityNameBadge(name, group) {
    if (!group) return '<span class="identity-name-meta">独立选手</span>';
    return `<span class="identity-name-meta">同一选手 · ${group.names.length} 个名称</span>`;
}

function renderIdentityIdChips(group, name, ids) {
    const label = '游戏ID';
    const target = `data-group-id="${escapeHtml(group?.groupId || '')}" data-name="${escapeHtml(group ? '' : name)}"`;
    const chips = ids.length ? ids.map((id, index) => `<span class="identity-id-chip identity-editable-chip identity-game-id-chip">
        <button type="button" class="identity-chip-edit identity-game-id-edit" ${target} data-id-index="${index}" title="编辑${label}：${escapeHtml(id)}" aria-label="编辑${label}：${escapeHtml(id)}">
            <span class="identity-chip-label">${escapeHtml(id)}</span><span class="identity-chip-hint" aria-hidden="true">点击编辑</span>
        </button>
        <button type="button" class="identity-chip-delete identity-game-id-delete" ${target} data-id-index="${index}" title="删除${label}：${escapeHtml(id)}" aria-label="删除${label}：${escapeHtml(id)}">&times;</button>
    </span>`).join('') : `<span class="identity-empty">暂无${label}</span>`;
    return `${chips}<button type="button" class="identity-id-chip identity-chip-add identity-game-id-add" ${target}>+ 添加${label}</button>`;
}

function renderIdentityDetailPane() {
    const detail = document.getElementById('identity-detail-pane');
    if (!detail || !playerIdentityState) return;

    const name = identityFocusedName || '';
    const signature = JSON.stringify([name, playerIdentityRevisionKey, [...identityExpandedIdGroups]]);
    if (signature === identityDetailSignature) return;
    identityDetailSignature = signature;
    const active = document.activeElement;
    const activeEditor = active?.closest?.('.identity-id-editor');
    const focusKey = activeEditor?.dataset.editorKey;
    const inputIndex = activeEditor ? Array.from(activeEditor.querySelectorAll('.identity-id-input')).indexOf(active) : -1;
    const selection = inputIndex >= 0 ? [active.selectionStart, active.selectionEnd] : null;
    const group = getIdentityGroupForName(name);
    const names = group ? group.names : (name ? [name] : []);
    const ids = group ? group.ids : identityIdsForName(name);
    if (!name || !findIdentityEntryByName(name)) {
        detail.innerHTML = '<div class="identity-empty-state">从左侧选择一个选手查看游戏ID。</div>';
        return;
    }

    const groupActionText = !group ? '删除本地选手' : group.source === 'manual' ? '删除别名' : '解除关联';
    const namesHtml = names.map(item => `
        <div class="identity-related-name-row">
            <span class="identity-related-name identity-editable-chip identity-name-chip${item === name ? ' is-current' : ''}">
                <button type="button" class="identity-chip-edit identity-name-edit" data-name="${escapeHtml(item)}" title="编辑名称：${escapeHtml(item)}" aria-label="编辑名称：${escapeHtml(item)}">
                    <span class="identity-chip-label">${escapeHtml(item)}</span><span class="identity-chip-hint" aria-hidden="true">点击编辑</span>
                </button>
                <button type="button" class="identity-chip-delete identity-delete-alias" data-group-id="${escapeHtml(group?.groupId || '')}" data-name="${escapeHtml(item)}" title="${groupActionText}：${escapeHtml(item)}" aria-label="${groupActionText}：${escapeHtml(item)}">&times;</button>
            </span>
            <button type="button" class="identity-member-open identity-name-select" data-name="${escapeHtml(item)}" aria-pressed="${item === name}" title="查看选手详情：${escapeHtml(item)}">${item === name ? '当前' : '查看'}</button>
        </div>`).join('');
    const summaryIds = renderIdentityIdChips(group, name, ids);
    const editorKey = group ? 'group:' + group.groupId : 'name:' + name;
    const isIdsExpanded = identityExpandedIdGroups.has(editorKey);
    const editor = isIdsExpanded ? renderIdentityIdEditor(group, group ? '' : name) : '';
    const actions = group ?
        `<button type="button" class="identity-card-action identity-add-alias" data-group-id="${escapeHtml(group.groupId)}">添加别名</button>
         <button type="button" class="identity-card-action identity-unmerge" data-group-id="${escapeHtml(group.groupId)}">拆散身份组</button>` :
        `<button type="button" class="identity-card-action identity-add-alias" data-source-name="${escapeHtml(name)}">添加别名</button>`;

    detail.innerHTML = `
        <div class="identity-detail-header">
            <div>
                <div class="identity-detail-kicker">当前选手</div>
                <h3>${escapeHtml(name)}</h3>
            </div>
            <span class="identity-detail-count">${group ? `同一选手 · 共 ${group.names.length} 个名称` : '独立选手'}</span>
        </div>
        <div class="identity-detail-actions" role="group" aria-label="选手操作">${actions}</div>
        <div class="identity-detail-section">
            <div class="identity-detail-label">关联名称</div>
            <div class="identity-related-names">${namesHtml}</div>
        </div>
        <div class="identity-detail-section">
            <div class="identity-detail-label">游戏ID <span>${ids.length} 个</span></div>
            ${isIdsExpanded ? '' : `<div class="identity-id-list">${summaryIds}</div>`}
            ${editor}
        </div>`;
    if (focusKey && inputIndex >= 0) {
        const restored = Array.from(detail.querySelectorAll('.identity-id-editor'))
            .find(item => item.dataset.editorKey === focusKey)?.querySelectorAll('.identity-id-input')[inputIndex];
        restored?.focus({ preventScroll: true });
        if (selection) restored?.setSelectionRange(...selection);
    }
}

function sizeIdentitySuggestionViewport(list) {
    const rows = Array.from(list.querySelectorAll('.identity-suggestion-row'));
    if (!rows.length) return;
    // Measure natural wrapped rows before giving every scroll row the same height.
    list.style.setProperty('grid-auto-rows', 'max-content');
    const rowHeight = Math.max(...rows.map(row => row.offsetHeight));
    list.style.removeProperty('grid-auto-rows');
    if (!rowHeight) return;
    const gap = parseFloat(window.getComputedStyle(list).rowGap) || 0;
    const visibleRows = Math.min(2, rows.length);
    list.style.setProperty('--identity-suggestion-row-height', `${rowHeight}px`);
    list.style.setProperty('--identity-suggestion-list-height', `${rowHeight * visibleRows + gap * (visibleRows - 1)}px`);
}

function observeIdentitySuggestionViewport(suggestions) {
    identitySuggestionResizeObserver?.disconnect();
    const list = suggestions?.querySelector('.identity-suggestion-list');
    if (!list) return;
    sizeIdentitySuggestionViewport(list);
    if (typeof ResizeObserver !== 'undefined') {
        let previousWidth = -1;
        identitySuggestionResizeObserver = new ResizeObserver(entries => {
            const width = entries[0]?.contentRect.width;
            if (!width || width === previousWidth) return;
            previousWidth = width;
            requestAnimationFrame(() => { if (list.isConnected) sizeIdentitySuggestionViewport(list); });
        });
        identitySuggestionResizeObserver.observe(list);
    }
    document.fonts?.ready.then(() => { if (list.isConnected) sizeIdentitySuggestionViewport(list); });
}

function visibleIdentityOverlaps() {
    const query = String(identitySearchQuery || '').trim().toLocaleLowerCase();
    return (playerIdentityState?.overlapSuggestions || []).filter(item => !item.ignored &&
        Number(item.commonIdCount || 0) >= 1 && item.leftName && item.rightName &&
        (!query || identityValueMatches(item.leftName, query) || identityValueMatches(item.rightName, query) ||
            (item.commonGameIds || []).some(id => identityValueMatches(id, query))));
}

function renderIdentityOverlapRow(item, focusedName = '') {
    const gameIds = Array.isArray(item.commonGameIds) ? item.commonGameIds : [];
    const tags = gameIds.map(id =>
        `<span class="identity-shared-id" title="${escapeHtml(id)}"><span class="identity-shared-kind">游戏ID · </span>${escapeHtml(id)}</span>`).join('');
    const summary = `${Number(item.commonIdCount || 0)} 个相同游戏ID`;
    return `<div class="identity-suggestion-row${item.leftName === focusedName || item.rightName === focusedName ? ' identity-focused-suggestion' : ''}">
        <div class="identity-suggestion-content"><div class="identity-shared-names" title="${escapeHtml(item.leftName)} + ${escapeHtml(item.rightName)}">${escapeHtml(item.leftName)} + ${escapeHtml(item.rightName)} · ${summary}</div>
            <div class="identity-shared-ids">${tags}${!gameIds.length ? '<span class="identity-shared-unavailable">ID明细未提供，请更新客户端。</span>' : ''}</div>
        </div><div class="identity-suggestion-actions"><button class="identity-card-action identity-suggestion-merge" data-left-name="${escapeHtml(item.leftName)}" data-right-name="${escapeHtml(item.rightName)}">确认同一人</button><button class="identity-card-action identity-suggestion-ignore" data-left-name="${escapeHtml(item.leftName)}" data-right-name="${escapeHtml(item.rightName)}">忽略</button></div>
    </div>`;
}

function renderPlayerIdentityPanel() {
    const list = document.getElementById('identity-member-list');
    const suggestions = document.getElementById('identity-suggestions');
    if (!list) return;
    if (!playerIdentityState) {
        list.innerHTML = `<div class="identity-empty-state">${playerLibraryState.error ? '选手库不可用' : '选手库加载中'}</div>`;
        updatePlayerLibraryControls();
        return;
    }

    const query = identitySearchQuery.trim().toLocaleLowerCase();
    const focusedName = identityFocusedName;
    const visibleMembers = identityMembers.filter(member => !query ||
        identityValueMatches(member.name, query) || member.ids.some(id => identityValueMatches(id, query)));

    const html = visibleMembers.map(member => `
        <div class="identity-member-row${member.name === focusedName ? ' identity-focused-member' : ''}" data-name="${escapeHtml(member.name)}">
            <label class="identity-name-check">
                <input type="checkbox" class="identity-name-input" data-name="${escapeHtml(member.name)}" ${identitySelectedNames.has(member.name) ? 'checked' : ''}>
                <span class="identity-member-name">${escapeHtml(member.name)}</span>
            </label>
            ${renderIdentityNameBadge(member.name, member.group)}
            <button type="button" class="identity-member-open" data-name="${escapeHtml(member.name)}" title="查看选手详情">查看</button>
        </div>`).join('');

    list.innerHTML = html || (query ?
        '<div class="identity-empty-state">没有匹配的选手名称或游戏ID。</div>' :
        '<div class="identity-empty-state">暂无可管理的选手游戏ID。</div>');
    renderIdentityDetailPane();
    renderIdentitySelectionSummary();

    const overlapItems = visibleIdentityOverlaps();
    overlapItems.sort((left, right) =>
        Number(right.leftName === focusedName || right.rightName === focusedName) -
        Number(left.leftName === focusedName || left.rightName === focusedName));
    if (suggestions) {
        suggestions.hidden = overlapItems.length === 0;
        suggestions.innerHTML = overlapItems.length ?
            `<div class="identity-suggestion-heading"><div class="identity-suggestion-title">独立选手的共用ID</div><button type="button" class="identity-card-action identity-suggestion-ignore-all" title="忽略当前列表中的全部提示，包括滚动区域内的提示">全部忽略</button></div>` +
            `<div class="identity-suggestion-list">` +
            overlapItems.map(item => renderIdentityOverlapRow(item, focusedName)).join('') +
            `</div>` : '';
    }
    observeIdentitySuggestionViewport(suggestions);
    if (focusedName) {
        requestAnimationFrame(() => list.querySelector('.identity-focused-member')?.scrollIntoView({ block: 'nearest' }));
    }
    updatePlayerLibraryControls();
}

function openPlayerIdentityPanel(preselectedName = '') {
    const overlay = document.getElementById('identity-overlay');
    if (!overlay) return;
    identityFocusedName = String(preselectedName || '').trim();
    identitySelectedNames = new Set();
    identitySearchQuery = '';
    identityExpandedIdGroups = new Set();
    const searchInput = document.getElementById('identity-search-input');
    if (searchInput) searchInput.value = '';
    const group = getIdentityGroupForName(preselectedName);
    if (group) group.names.forEach(name => identitySelectedNames.add(name));
    else if (preselectedName) identitySelectedNames.add(preselectedName);
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
    // 兼容尚未替换的新旧宿主：旧版已支持外观面板扩高，新版再使用身份面板专用高度。
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: true });
    window.chrome?.webview?.postMessage({ action: 'cmd_set_identity_panel_open', open: true, name: identityFocusedName });
    renderPlayerIdentityPanel();
}

function closePlayerIdentityPanel() {
    const overlay = document.getElementById('identity-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
    window.chrome?.webview?.postMessage({ action: 'cmd_set_appearance_panel_open', open: false });
    window.chrome?.webview?.postMessage({ action: 'cmd_set_identity_panel_open', open: false });
}

function confirmIdentityMerge(names) {
    if (!canEditPlayerLibrary()) return;
    const cleanNames = [...new Set((names || []).map(name => String(name || '').trim()).filter(Boolean))];
    if (cleanNames.length < 2) {
        showAlert('请至少选择两个选手名称。');
        return;
    }
    const preview = buildIdentityMergePreview(cleanNames);
    const revision = playerIdentityState.revision;
    showConfirm(`确定把以下名称归并为同一选手吗？<div class="identity-merge-preview"><div class="identity-merge-label">原始游戏ID集合</div>${preview.rows}<div class="identity-merge-label">合并后的并集</div><div class="identity-merge-union">${preview.merged}</div></div><div class="identity-merge-note">只修改本地游戏ID库，之后按现有同步策略上传。</div>`, ok => {
        if (ok) sendPlayerIdentityCommand('cmd_identity_merge', { names: cleanNames, revision });
    }, { okText: '确认归并', variant: 'identity-merge' });
}

function confirmExistingIdentityAlias(groupId, sourceName, existingName) {
    if (!canEditPlayerLibrary()) return;
    const revision = playerIdentityState.revision;
    const cleanExistingName = String(existingName || '').trim();
    const sourceGroup = groupId
        ? playerIdentityState?.groups.find(group => group.groupId === groupId)
        : getIdentityGroupForName(sourceName);
    const existingGroup = getIdentityGroupForName(cleanExistingName);
    const names = [];
    const appendNames = list => (list || []).forEach(name => {
        const cleanName = String(name || '').trim();
        if (cleanName && !names.includes(cleanName)) names.push(cleanName);
    });

    appendNames(sourceGroup?.names || [sourceName]);
    appendNames(existingGroup?.names || [cleanExistingName]);

    if (existingGroup && sourceGroup && existingGroup.groupId === sourceGroup.groupId) {
        showAlert(`“${escapeHtml(cleanExistingName)}”已经是当前身份组成员，无需重复添加。`);
        return;
    }
    if (names.length < 2) {
        showAlert('当前身份组信息已过期，请刷新后重试。');
        return;
    }

    const preview = buildIdentityMergePreview(names);
    showConfirm(
        `<div class="identity-existing-alias-preview">` +
        `<div class="identity-existing-alias-title">名称“${escapeHtml(cleanExistingName)}”已经存在</div>` +
        `<div class="identity-existing-alias-note">是否将它加入当前身份组？已有名称和游戏ID不会被直接覆盖。</div>` +
        `<div class="identity-merge-label">参与合并的名称和原有游戏ID</div>` +
        `${preview.rows}` +
        `<div class="identity-merge-label">合并后的游戏ID列表</div>` +
        `<div class="identity-merge-union">${preview.merged}</div>` +
        `</div>` +
        `<div class="identity-merge-note">确认后只修改本地身份组和游戏ID库，之后按现有同步策略上传。</div>`,
        ok => {
            if (ok) sendPlayerIdentityCommand('cmd_identity_merge', { names, revision });
        },
        { okText: '确认加入', variant: 'identity-merge' }
    );
}

function confirmIdentityAliasDeletion(groupId, name) {
    if (!canEditPlayerLibrary()) return;
    const revision = playerIdentityState.revision;
    const cleanName = String(name || '').trim();
    if (!cleanName || !findIdentityEntryByName(cleanName)) return;
    const group = playerIdentityState?.groups.find(item => item.groupId === groupId);
    if (groupId && !group?.names.includes(cleanName)) return;
    const isManualGroup = group?.source === 'manual';
    const actionText = !group ? '将从本地选手库删除该独立选手及其游戏ID；当前比赛中的名称、已选ID和战绩保持不变。' : isManualGroup ?
        '新增别名会从本地游戏ID库删除；原有选手名称会解除归并并恢复归并前的游戏ID。' :
        '自动识别组没有归并前快照，本次只解除自动关联，不会删除本地游戏ID资料。';
    showConfirm(`确定处理名称“${escapeHtml(cleanName)}”吗？<br><br>${actionText}<br><br>只修改本地身份组和游戏ID库，不会修改比赛快照、战绩或云端数据。`, ok => {
        if (ok) sendPlayerIdentityCommand('cmd_identity_delete_alias', {
            groupId,
            name: cleanName, revision, selectionChange: { name: cleanName, fallback: group?.names.filter(item => item !== cleanName) || [] }
        });
    }, { okText: !group ? '删除本地选手' : isManualGroup ? '删除别名' : '解除关联' });
}

function promptIdentityNameChange(name) {
    if (!canEditPlayerLibrary() || !findIdentityEntryByName(name)) return;
    const revision = playerIdentityState.revision;
    const openPrompt = (value = name, warning = '') => showPrompt(`编辑名称“${escapeHtml(name)}”${warning ? `<br><span class="identity-rename-warning">${warning}</span>` : ''}`, newValue => {
        if (!canEditPlayerLibrary()) return;
        const newName = String(newValue || '').trim();
        if (!newName || newName === name) return;
        if (findIdentityEntryByName(newName)) {
            openPrompt(newName, '该选手名称已存在，请使用其他名称。');
            return;
        }
        sendPlayerIdentityCommand('cmd_identity_rename_name', {
            name, newName, revision, selectionChange: { name, replacement: newName }
        });
    }, { value, placeholder: '选手名称' });
    openPrompt();
}

function ignoreIdentityOverlap(leftName, rightName) {
    if (!canEditPlayerLibrary()) return;
    const revision = playerIdentityState.revision;
    const left = String(leftName || '').trim();
    const right = String(rightName || '').trim();
    if (!left || !right || left === right) return;
    showConfirm(`忽略“${escapeHtml(left)} + ${escapeHtml(right)}”这条共用ID提示吗？<br><br>之后不再提示这两个名称，选手和ID不会被修改。`, ok => {
        if (ok) sendPlayerIdentityCommand('cmd_identity_ignore_overlap', {
            leftName: left,
            rightName: right, revision
        });
    }, { okText: '确认忽略' });
}

function ignoreAllIdentityOverlaps() {
    if (!canEditPlayerLibrary()) return;
    const pairs = visibleIdentityOverlaps().map(item => ({ leftName: item.leftName, rightName: item.rightName }));
    if (!pairs.length) return;
    const revision = playerIdentityState.revision;
    showConfirm(`忽略当前列表中的全部 ${pairs.length} 条共用ID提示吗？<br><br>包括滚动区域内的提示。只忽略这批名称关联，不删除游戏ID，也不合并选手。`, ok => {
        if (ok && canEditPlayerLibrary()) sendPlayerIdentityCommand('cmd_identity_ignore_overlaps', { pairs, revision });
    }, { okText: '全部忽略' });
}

function promptIdentityIdChange(groupId, name, action, index = -1) {
    if (!canEditPlayerLibrary()) return;
    const group = groupId ? playerIdentityState.groups.find(item => item.groupId === groupId) : null;
    const entry = groupId ? group : findIdentityEntryByName(name);
    if (!entry) return;
    const label = '游戏ID';
    const ids = [...entry.ids];
    if (action !== 'add' && (!Number.isInteger(index) || index < 0 || index >= ids.length)) return;
    const revision = playerIdentityState.revision;
    const save = values => {
        if (!canEditPlayerLibrary()) return;
        if (!values.length) {
            showAlert('至少保留一个有效游戏ID。');
            return;
        }
        sendPlayerIdentityCommand('cmd_identity_update_ids', {
            groupId, name: group ? '' : name, ids: uniqueAliasArray(values), revision
        });
    };
    const scope = group ? `<br>此操作会更新身份组内所有名称共用的${label}。` : '';
    if (action === 'delete') {
        const deletingId = ids[index];
        const ownerName = group ? (group.names[0] || name) : name;
        const ownerCloudId = entry?.cloudId || '';
        showConfirm(`确定删除${label}“${escapeHtml(deletingId)}”吗？${scope}`, ok => {
            if (ok) {
                recordPendingGameIdDelete(ownerName, deletingId, ownerCloudId);
                updateSubmissionHistoryButtonBadge();
                save(ids.filter((_, itemIndex) => itemIndex !== index));
            }
        }, { okText: '删除' + label });
        return;
    }
    const openPrompt = (initialValue = action === 'add' ? '' : ids[index], warning = '') => showPrompt(`${action === 'add' ? '添加' : '编辑'}${label}${scope}${warning ? `<br><span class="identity-rename-warning">${warning}</span>` : ''}`, value => {
        if (!canEditPlayerLibrary()) return;
        const next = String(value || '').trim();
        if (!next) return;
        if (action === 'edit') {
            if (ids.some((id, otherIndex) => otherIndex !== index && sameAliasStorageEntry(id, next))) {
                openPrompt(next, '该游戏ID已存在');
                return;
            }
            const oldId = ids[index];
            if (next !== oldId) {
                const ownerName = group ? (group.names[0] || name) : name;
                const ownerCloudId = entry?.cloudId || '';
                const normOld = String(oldId || '').normalize('NFC').trim().toLowerCase();
                const normNew = next.normalize('NFC').trim().toLowerCase();
                if (normOld && normOld !== normNew) {
                    recordPendingGameIdDelete(ownerName, oldId, ownerCloudId);
                }
                cancelPendingGameIdDelete(ownerName, next);
                updateSubmissionHistoryButtonBadge();
                sendPlayerIdentityCommand('cmd_identity_rename_id', {
                    name: group ? group.names[0] : name, oldId, newId: next, revision
                });
            }
            return;
        }
        if (action === 'add') {
            cancelPendingGameIdDelete(group ? (group.names[0] || name) : name, next);
            updateSubmissionHistoryButtonBadge();
        }
        save(action === 'add' ? [...ids, next] : ids.map((id, itemIndex) => itemIndex === index ? next : id));
    }, { value: initialValue, placeholder: '游戏ID#职业' });
    openPrompt();
}

function promptIdentityAlias(groupId = '', sourceName = '') {
    if (!canEditPlayerLibrary()) return;
    const revision = playerIdentityState.revision;
    showPrompt('输入新的别名：', value => {
        const newName = String(value || '').trim();
        if (!newName) return;

        if (findIdentityEntryByName(newName)) {
            confirmExistingIdentityAlias(groupId, sourceName, newName);
            return;
        }
        sendPlayerIdentityCommand('cmd_identity_add_alias', { groupId, sourceName, newName, revision });
    }, { placeholder: '例如：老王、旋律' });
}

function confirmIdentityUnmerge(groupId) {
    if (!canEditPlayerLibrary()) return;
    const group = playerIdentityState.groups.find(item => item.groupId === groupId);
    if (!group) return;
    const revision = playerIdentityState.revision;
    const choices = group.names.map(name => `<option value="${escapeHtml(name)}"${name === identityFocusedName ? ' selected' : ''}>${escapeHtml(name)}</option>`).join('');
    showConfirm('确定解除这个同一选手组吗？归并前的游戏ID库会恢复。' +
        `<label class="identity-split-owner" for="identity-split-owner">归并后新增ID归属<select id="identity-split-owner">${choices}</select></label>`, ok => {
        if (!ok) return;
        const keepNewIdsWith = document.getElementById('identity-split-owner')?.value;
        if (!group.names.includes(keepNewIdsWith)) return;
        sendPlayerIdentityCommand('cmd_identity_unmerge', { groupId, splitAll: true, keepNewIdsWith, revision });
    }, { okText: '解除归并' });
}

document.getElementById('identity-member-list')?.addEventListener('change', event => {
    const input = event.target.closest('.identity-name-input');
    if (!input) return;
    const name = input.dataset.name || '';
    if (input.checked) identitySelectedNames.add(name);
    else identitySelectedNames.delete(name);
    renderIdentitySelectionSummary();
});

document.getElementById('identity-member-list')?.addEventListener('click', event => {
    if (event.target.closest('.identity-name-input')) return;
    const button = event.target.closest('button');
    const row = event.target.closest('.identity-member-row');
    const name = button?.dataset.name || row?.dataset.name || '';
    if (!name) return;
    identityFocusedName = name;
    renderPlayerIdentityPanel();
});

document.getElementById('identity-search-input')?.addEventListener('input', event => {
    identitySearchQuery = String(event.target.value || '');
    renderPlayerIdentityPanel();
});

function rememberIdentityEditorDraft(editor) {
    if (!editor) return;
    const key = editor.dataset.editorKey;
    identityEditorDrafts.set(key, {
        values: Array.from(editor.querySelectorAll('.identity-id-input')).map(input => input.value),
        revision: identityEditorDrafts.get(key)?.revision ?? playerIdentityState?.revision ?? playerLibraryState.revision
    });
}

document.getElementById('identity-detail-pane')?.addEventListener('input', event => {
    if (event.target.matches('.identity-id-input')) rememberIdentityEditorDraft(event.target.closest('.identity-id-editor'));
});

document.getElementById('identity-detail-pane')?.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.getAttribute('aria-disabled') === 'true') return;
    if (button.classList.contains('identity-name-select')) {
        identityFocusedName = button.dataset.name || '';
        renderPlayerIdentityPanel();
        return;
    }
    const groupId = button.dataset.groupId || '';
    const name = button.dataset.name || '';
    const editor = button.closest('.identity-id-editor');
    if (button.classList.contains('identity-name-edit')) {
        promptIdentityNameChange(name);
        return;
    }
    const idAction = ['edit', 'delete', 'add'].find(action => button.classList.contains(`identity-game-id-${action}`));
    if (idAction) {
        event.preventDefault();
        event.stopPropagation();
        promptIdentityIdChange(groupId, name, idAction, Number(button.dataset.idIndex));
        return;
    }
    if (button.classList.contains('identity-id-reset')) {
        identityEditorDrafts.delete(editor?.dataset.editorKey);
        identityDetailSignature = '';
        renderIdentityDetailPane();
        updatePlayerLibraryControls();
        return;
    }
    if (button.classList.contains('identity-id-add')) {
        const rows = editor?.querySelector('.identity-id-editor-rows');
        if (!rows) return;
        if (rows.querySelector('.identity-empty')) rows.innerHTML = '';
        const row = document.createElement('div');
        row.className = 'identity-id-editor-row';
        const label = '游戏ID';
        row.innerHTML = `<input type="text" class="identity-id-input" title="${label}" placeholder="输入${label}"><button type="button" class="identity-card-action identity-id-remove" title="删除这条${label}">删除</button>`;
        rows.appendChild(row);
        rememberIdentityEditorDraft(editor);
        row.querySelector('.identity-id-input')?.focus();
        return;
    }
    if (button.classList.contains('identity-id-remove')) {
        button.closest('.identity-id-editor-row')?.remove();
        rememberIdentityEditorDraft(editor);
        return;
    }
    if (button.classList.contains('identity-id-save')) {
        const values = Array.from(editor?.querySelectorAll('.identity-id-input') || []).map(input => input.value);
        const ids = identityIdsFromText(values.join('\n'));
        if (!ids.length) {
            showAlert('至少保留一个有效游戏ID。');
            return;
        }
        const saveGroup = groupId ? playerIdentityState.groups.find(item => item.groupId === groupId) : null;
        const saveEntry = saveGroup || findIdentityEntryByName(name);
        const ownerName = saveGroup ? (saveGroup.names[0] || name) : name;
        const ownerCloudId = saveEntry?.cloudId || '';
        const prevIds = Array.isArray(saveEntry?.ids) ? saveEntry.ids : [];
        const nextKeySet = new Set(ids.map(v => String(v || '').normalize('NFC').trim().toLowerCase()));
        for (const oldId of prevIds) {
            const normOld = String(oldId || '').normalize('NFC').trim().toLowerCase();
            if (normOld && !nextKeySet.has(normOld)) {
                recordPendingGameIdDelete(ownerName, oldId, ownerCloudId);
            }
        }
        for (const newId of ids) cancelPendingGameIdDelete(ownerName, newId);
        updateSubmissionHistoryButtonBadge();
        rememberIdentityEditorDraft(editor);
        sendPlayerIdentityCommand('cmd_identity_update_ids',
            { groupId, name, ids, draftKey: editor.dataset.editorKey });
        return;
    }
    if (button.classList.contains('identity-edit-ids')) {
        const editorKey = button.dataset.editorKey ||
            (groupId ? 'group:' + groupId : 'name:' + name);
        if (identityExpandedIdGroups.has(editorKey)) identityExpandedIdGroups.delete(editorKey);
        else identityExpandedIdGroups.add(editorKey);
        renderPlayerIdentityPanel();
        return;
    }
    if (button.classList.contains('identity-delete-alias')) {
        event.preventDefault();
        event.stopPropagation();
        confirmIdentityAliasDeletion(groupId, button.dataset.name || '');
        return;
    }
    if (button.classList.contains('identity-add-alias')) {
        promptIdentityAlias(groupId, button.dataset.sourceName || '');
    }
    else if (button.classList.contains('identity-unmerge')) {
        confirmIdentityUnmerge(groupId);
    }
});

document.getElementById('identity-suggestions')?.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.classList.contains('identity-suggestion-merge')) {
        confirmIdentityMerge([button.dataset.leftName, button.dataset.rightName]);
    } else if (button.classList.contains('identity-suggestion-ignore')) {
        ignoreIdentityOverlap(button.dataset.leftName, button.dataset.rightName);
    } else if (button.classList.contains('identity-suggestion-ignore-all')) {
        ignoreAllIdentityOverlaps();
    }
});
modalCancel.onclick = () => { customModal.classList.remove('active'); if (currentModalCallback) currentModalCallback(null); };
// 对话框的键盘事件（原位置，只需增加 stopImmediatePropagation）
document.addEventListener('keydown', function (e) {
    if (!customModal.classList.contains('active')) return;

    if (e.key === 'Enter') {
        e.preventDefault();
        modalOk.click();
        e.stopImmediatePropagation();   // ← 阻止后续监听器执行
    } else if (e.key === 'Escape') {
        e.preventDefault();
        modalCancel.click();
        e.stopImmediatePropagation();   // ← 阻止后续监听器执行
    }
});

modalOk.onclick = () => { customModal.classList.remove('active'); if (currentModalCallback) { let res = modalInput.style.display === 'none' ? true : modalInput.value; currentModalCallback(res); } };

function getCleanAliases(playerName) {
    playerDB[playerName] = uniqueAliasArray(getAliasesForPlayerName(playerName));
    return playerDB[playerName];
}

function hasAtLeastOneAlias(playerName) {
    return getCleanAliases(playerName).length > 0;
}

function findDuplicateGameIdOwner(aliasValue, currentPlayerName = '', currentGroupId = '') {
    const candidate = String(aliasValue || '').trim();
    if (!candidate) return null;
    const normId = value => String(value || '').normalize('NFC').trim().replace(/\uFF03/g, '#').toLocaleLowerCase();
    const candNorm = normId(candidate);
    const sameId = existing => sameAliasStorageEntry(existing, candidate) || normId(existing) === candNorm;
    const ownNames = new Set();
    const trimmedName = String(currentPlayerName || '').trim();
    if (trimmedName) ownNames.add(trimmedName);
    const ownGroup = (currentGroupId && playerIdentityState?.groups?.find(g => g.groupId === currentGroupId)) ||
        (trimmedName ? getIdentityGroupForName(trimmedName) : null);
    if (ownGroup?.names) {
        for (const member of ownGroup.names) ownNames.add(String(member || '').trim());
    }
    if (playerIdentityState) {
        for (const group of (playerIdentityState.groups || [])) {
            if (ownGroup && group.groupId === ownGroup.groupId) continue;
            if ((group.names || []).some(n => ownNames.has(String(n || '').trim()))) continue;
            const hit = (group.ids || []).find(sameId);
            if (hit) return { ownerName: (group.names || []).join(' / '), gameId: hit };
        }
        for (const [entryName, entry] of identityEntriesByName.entries()) {
            if (ownNames.has(entryName)) continue;
            const hit = (entry?.ids || []).find(sameId);
            if (hit) return { ownerName: entryName, gameId: hit };
        }
    }
    for (const [dbName, dbIds] of Object.entries(playerDB || {})) {
        if (ownNames.has(dbName) || !Array.isArray(dbIds)) continue;
        const hit = dbIds.find(sameId);
        if (hit) return { ownerName: dbName, gameId: hit };
    }
    return null;
}

function bindAliasToPlayer(playerName, aliasName) {
    const aliasClean = normalizeAliasTextForCompare(aliasName);
    if (!playerName || !aliasClean || !canEditPlayerLibrary()) return false;
    const group = getIdentityGroupForName(playerName);
    const entry = findIdentityEntryByName(playerName);
    const ownerName = group ? (group.names[0] || playerName) : playerName;
    cancelPendingGameIdDelete(ownerName, aliasClean);
    updateSubmissionHistoryButtonBadge();
    const ids = uniqueAliasArray(group?.ids || entry?.ids || getAliasesForPlayerName(playerName));
    mergeAliasIntoArray(ids, aliasClean);
    if (entry) return sendPlayerIdentityCommand('cmd_identity_update_ids', {
        groupId: group?.groupId || '', name: group ? '' : playerName, ids
    });
    // A brand-new match player still uses the existing fullAliasDB compatibility write.
    playerDB[playerName] = ids;
    invalidateAutocompleteNamesCache();
    pushStateToServer({ [playerName]: formatAliasArrayForCpp(ids) });
    return true;
}

function updateAliasForPlayer(playerName, oldAlias, newAlias) {
    const oldClean = (oldAlias || '').trim();
    const newClean = (newAlias || '').trim();
    if (!playerName || !oldClean || !newClean || !canEditPlayerLibrary()) return false;

    const group = getIdentityGroupForName(playerName);
    const entry = findIdentityEntryByName(playerName);
    const ownerName = group ? (group.names[0] || playerName) : playerName;
    const ownerCloudId = entry?.cloudId || group?.cloudId || '';
    const normOld = oldClean.normalize('NFC').trim().toLowerCase();
    const normNew = newClean.normalize('NFC').trim().toLowerCase();
    if (normOld && normOld !== normNew) {
        recordPendingGameIdDelete(ownerName, oldClean, ownerCloudId);
    }
    cancelPendingGameIdDelete(ownerName, newClean);
    updateSubmissionHistoryButtonBadge();
    const ids = removeAliasFromArray(group?.ids || entry?.ids || getAliasesForPlayerName(playerName), oldClean);
    mergeAliasIntoArray(ids, newClean);
    if (entry) return sendPlayerIdentityCommand('cmd_identity_update_ids', {
        groupId: group?.groupId || '', name: group ? '' : playerName, ids
    });
    playerDB[playerName] = ids;
    pushStateToServer({ [playerName]: formatAliasArrayForCpp(ids) });
    return true;
}

function getAliasesForPlayerName(playerName) {
    const name = String(playerName || '').trim();
    if (!name) return [];
    if (Object.prototype.hasOwnProperty.call(playerDB, name)) {
        return Array.isArray(playerDB[name]) ? playerDB[name] : [];
    }
    const entry = findIdentityEntryByName(name);
    return entry ? entry.ids : (Array.isArray(savedDB[name]) ? savedDB[name] : []);
}

function findAliasConflict(playerName, aliasName, selfInput = null) {
    const aliasClean = (aliasName || '').trim();
    if (!aliasClean) return null;
    for (let inp of document.querySelectorAll('.name-input')) {
        if (selfInput && inp === selfInput) continue;
        let otherMain = inp.value.trim();
        if (!otherMain || otherMain === playerName) continue;
        if (otherMain === aliasClean) return otherMain;
        if (aliasArrayHasDuplicateId(getAliasesForPlayerName(otherMain), aliasClean)) return otherMain;
    }
    return null;
}

// ==========================================
// 3. 战场级查重引擎
// ==========================================
function getFieldConflict(newMainName, excludeInput) {
    if (!newMainName) return null;
    let newAliases = getAliasesForPlayerName(newMainName);
    let fieldInputs = document.querySelectorAll('.name-input');
    for (let inp of fieldInputs) {
        if (inp === excludeInput) continue;
        let otherMain = inp.value.trim();
        if (!otherMain) continue;
        let otherAliases = getAliasesForPlayerName(otherMain);
        if (otherMain === newMainName) return { owner: otherMain, reason: '选手已被占用' };
        if (otherAliases.some(alias => normalizeAliasTextForCompare(alias) === newMainName)) return { owner: otherMain, reason: `名字是[${otherMain}]的游戏ID` };
        if (newAliases.some(alias => normalizeAliasTextForCompare(alias) === otherMain)) return { owner: otherMain, reason: `携带的游戏ID包含了[${otherMain}]` };
        for (let a of newAliases) {
            const matchedAlias = findAliasByDuplicateId(otherAliases, a);
            if (matchedAlias) {
                return { owner: otherMain, reason: `游戏IDID[${getAliasDuplicateId(a)}]与对方游戏ID[${matchedAlias}]冲突` };
            }
        }
    }
    return null;
}

// ==========================================
// 4. 渲染选手行与交互
function createPlayerRow(seatNumber = '') {

    const row = document.createElement('div');
    row.className = 'player-row';
    // 🚨 默认关闭，防止平时点到输入框误触拖拽
    row.draggable = false;

    // 🚨 1. HTML 结构：把拖拽柄放回 name-wrapper 里面（原来齿轮的位置）
    row.innerHTML = `
        <div class="name-wrapper">
            <input type="text" class="seat-number seat-label-input" value="" autocomplete="off" title="按先后手自动生成" readonly>
            <button type="button" class="seat-number seat-label-toggle" title="点击切换先选 / 后选" hidden></button>
            <input type="text" class="name-input" placeholder="" autocomplete="off">
            <button type="button" class="identity-link-button" title="管理同一选手名称"><span aria-hidden="true">👥</span><span>关联</span></button>
            <div class="drag-handle" title="按住拖动以交换位置">⋮⋮</div>
            <div class="popover autocomplete-popover"></div>
            <div class="popover alias-popover"></div>
        </div>
        <div class="stats-group">
            <div class="stat-item"><input type="text" class="stat-kill" value="0"></div>
            <div class="stat-item"><input type="text" class="stat-death" value="0"></div>
            <div class="stat-item"><input type="text" class="stat-ak" value="-"></div>
            <div class="stat-item"><input type="text" class="stat-streak" value="0" title="当前连杀（手动改比分时可选择清零）"></div>
        </div>`;

    const nameInput = row.querySelector('.name-input');
    const autoPopover = row.querySelector('.autocomplete-popover');
    const aliasPopover = row.querySelector('.alias-popover');
    const dragHandle = row.querySelector('.drag-handle'); // 获取拖拽柄
    const identityLink = row.querySelector('.identity-link-button');
    identityLink.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openPlayerIdentityPanel(nameInput.value.trim());
    });

    bindProNumberControls(row.querySelector('.stat-kill'));
    bindProNumberControls(row.querySelector('.stat-death'));
    bindProNumberControls(row.querySelector('.stat-ak'), true);
    bindProNumberControls(row.querySelector('.stat-streak'));

    const seatInput = row.querySelector('.seat-label-input');
    seatInput.addEventListener('focus', function () {
        nameInput.focus();
    });
    const nameWrapper = row.querySelector('.name-wrapper');
    nameWrapper.addEventListener('mousedown', function (event) {
        if (event.button !== 0 || nameInput.disabled) return;
        const target = event.target;
        if (target === nameInput) return;
        if (target !== nameWrapper && !target.closest?.('.rd-mvp, .rd-kd')) return;
        event.preventDefault();
        nameInput.focus();
        const end = nameInput.value.length;
        try { nameInput.setSelectionRange(end, end); } catch (err) { /* ignore */ }
    });
    const seatToggle = row.querySelector('.seat-label-toggle');
    seatToggle.addEventListener('click', function () {
        togglePickModeForRow(row, true);
    });

    // ==========================================
    // 🚨 2. 精确拖拽控制 (只在按住柄时开启)
    // ==========================================
    dragHandle.addEventListener('mousedown', () => {
        if (!cloudMatchState?.realtimeFollowing) row.draggable = true;
    });
    dragHandle.addEventListener('mouseup', () => row.draggable = false);
    dragHandle.addEventListener('mouseleave', () => row.draggable = false);

    row.addEventListener('dragstart', function (e) {
        if (cloudMatchState?.realtimeFollowing === true) {
            e.preventDefault();
            this.draggable = false;
            return;
        }
        document.querySelectorAll('.popover').forEach(p => p.classList.remove('active'));
        clearPendingAliasPopoverLock();
        draggedRow = this;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', '');
        setTimeout(() => this.classList.add('dragging'), 0);
    });

    row.addEventListener('dragend', function () {
        this.classList.remove('dragging');
        draggedRow = null;
        document.querySelectorAll('.player-row').forEach(r => r.classList.remove('drag-over'));
        this.draggable = false; // 拖拽完立刻关掉
    });

    row.addEventListener('dragover', function (e) {
        if (cloudMatchState?.realtimeFollowing === true) return false;
        e.preventDefault();
        if (draggedRow !== this) this.classList.add('drag-over');
        return false;
    });

    row.addEventListener('dragleave', function () {
        this.classList.remove('drag-over');
    });

    row.addEventListener('drop', function (e) {
        if (cloudMatchState?.realtimeFollowing === true) return false;
        e.stopPropagation();
        this.classList.remove('drag-over');
        if (draggedRow !== this && draggedRow) {
            swapDOMNodes(draggedRow, this); // 调用前面写的 DOM 互换函数
            refreshPickLabels();
            triggerSync();
        }
        return false;
    });

    // ==========================================
    // 🚨 3. 智能焦点与补全逻辑融合
    // ==========================================
    let currentFocusIndex = -1;
    let autocompleteRenderVersion = 0;
    function clearActiveItems() { autoPopover.querySelectorAll('.suggestion-item').forEach(item => item.classList.remove('keyboard-focus')); }

    nameInput.addEventListener('keydown', function (e) {
        // 对话框激活时，禁止任何名字输入框的键盘行为
        if (customModal.classList.contains('active')) return;

        if (cloudMatchState?.realtimeFollowing === true && e.ctrlKey &&
            (e.key === 'ArrowUp' || e.key === 'ArrowDown' ||
                e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

         // ========== Ctrl 选择互换模式 ==========
        if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            e.stopPropagation();

            const allRows = Array.from(document.querySelectorAll('.player-row'));
            const sourceRow = this.closest('.player-row');
            if (!sourceRow) return;

            if (!ctrlSwapState.active) {
                ctrlSwapState.active = true;
                ctrlSwapState.sourceRow = sourceRow;
                ctrlSwapState.currentIndex = allRows.indexOf(sourceRow);
                sourceRow.classList.add('drag-source');
            }

            let newIndex = ctrlSwapState.currentIndex;
            // 向上/向下：纵向移动（同一队内）
            if (e.key === 'ArrowUp') {
                newIndex = Math.max(0, newIndex - 1);
            } else if (e.key === 'ArrowDown') {
                newIndex = Math.min(allRows.length - 1, newIndex + 1);
            } else if (e.key === 'ArrowLeft') {
                // 左键：如果是蓝队行（索引>=4），则跳到对应的红队行；否则不变
                if (newIndex >= 4) newIndex = newIndex - 4;
            } else if (e.key === 'ArrowRight') {
                // 右键：如果是红队行（索引<4），则跳到对应的蓝队行；否则不变
                if (newIndex < 4) newIndex = newIndex + 4;
            }

            // 更新目标行高亮
            if (newIndex !== ctrlSwapState.currentIndex) {
                if (ctrlSwapState.targetRow) ctrlSwapState.targetRow.classList.remove('drag-target');
                ctrlSwapState.currentIndex = newIndex;
                ctrlSwapState.targetRow = allRows[newIndex];
                ctrlSwapState.targetRow.classList.add('drag-target');
            }
            return;
        }

        if (!e.ctrlKey && !e.altKey && !autoPopover.classList.contains('active') &&
            aliasPopover.classList.contains('active')) {
            const items = [...aliasPopover.querySelectorAll('.alias-name-item')];
            const index = items.findIndex(item => item.classList.contains('keyboard-focus'));
            if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                e.stopPropagation();
                const next = index < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) :
                    (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                items.forEach(item => item.classList.remove('keyboard-focus'));
                items[next].classList.add('keyboard-focus');
                items[next].scrollIntoView({ block: 'nearest' });
                return;
            }
            if (e.key === 'Enter' && index >= 0) {
                e.preventDefault();
                e.stopPropagation();
                this.dispatchEvent(new CustomEvent('select-name-alias', { detail: items[index].dataset.name }));
                return;
            }
        }

        if (e.key === 'Enter') {
            e.preventDefault();
            const name = this.value.trim();

            // 如果补全列表有高亮项，优先选中
            if (autoPopover.classList.contains('active') && currentFocusIndex > -1) {
                const items = autoPopover.querySelectorAll('.suggestion-item');
                if (items[currentFocusIndex]) {
                    items[currentFocusIndex].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
                }
                return;
            }

            if (name === '') return;

            const inlinePair = parseInlineMainAliasInput(name);
            if (inlinePair) {
                const aliasError = getAliasValidationError(inlinePair.aliasName);
                if (aliasError) {
                    showAlert(`❌ ${aliasError}`);
                    return;
                }
                const conflictOwner = findAliasConflict(inlinePair.mainName, inlinePair.aliasName, this);
                if (conflictOwner) {
                    showAlert(`游戏ID【${inlinePair.aliasName}】已被场上选手【${conflictOwner}】占用，无法添加！`);
                    return;
                }
                this.value = inlinePair.mainName;
                bindAliasToPlayer(inlinePair.mainName, inlinePair.aliasName);
                autoPopover.classList.remove('active');
                openAliasPopover(this, inlinePair.mainName);
                triggerSync();
                return;
            }

            // 检查冲突
            if (this.classList.contains('input-error')) {
                showAlert(this.getAttribute('data-error-msg'));
                return;
            }

            // 隐藏补全弹窗，保留游戏ID面板
            autoPopover.classList.remove('active');
            if (!hasAtLeastOneAlias(name)) {
                openAliasPopover(this, name);
                return;
            }

            const self = this;
            setTimeout(() => {
                showAliasPrompt(name, (newAlias) => {
                    if (newAlias && newAlias.trim()) {
                        const aliasClean = newAlias.trim();
                        const aliasError = getAliasValidationError(aliasClean);
                        if (aliasError) {
                            customModal.classList.remove('active');
                            setTimeout(() => {
                                showAlert(`❌ ${aliasError}`);
                                self.focus();
                            }, 100);
                            return;
                        }
                        let conflictOwner = findAliasConflict(name, aliasClean, self);
                        if (conflictOwner) {
                            customModal.classList.remove('active');
                            setTimeout(() => {
                                showAlert(`游戏ID【${aliasClean}】已被场上选手【${conflictOwner}】占用，无法添加！`);
                                self.focus();
                            }, 100);
                            return;
                        }
                        const existingAlias = findSamePlayerAliasBlock(getCleanAliases(name), aliasClean);
                        if (existingAlias) {
                            showAlert(`游戏ID【${aliasClean}】已存在或被包含于【${existingAlias}】，不会重复添加。`);
                            openAliasPopover(self, name);
                            return;
                        }
                        bindAliasToPlayer(name, aliasClean);
                        triggerSync();
                        openAliasPopover(self, name);
                    }
                    self.focus();
                });
            }, 10);
            return;
        }

      
        // ----- 方向键处理 (上/下/左/右) -----
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            // 补全列表激活 + 上下键 → 用补全列表的选项切换
            if (autoPopover.classList.contains('active') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                const items = autoPopover.querySelectorAll('.suggestion-item');
                if (items.length === 0) return;
                e.preventDefault();
                if (e.key === 'ArrowDown') {
                    currentFocusIndex++;
                    if (currentFocusIndex >= items.length) currentFocusIndex = 0;
                } else {
                    currentFocusIndex--;
                    if (currentFocusIndex < 0) currentFocusIndex = items.length - 1;
                }
                clearActiveItems();
                items[currentFocusIndex].classList.add('keyboard-focus');
                items[currentFocusIndex].scrollIntoView({ block: 'nearest' });
            } else {
                // 补全列表未激活 或 按下的是左右键 → 用方向键移动焦点到其他输入框
                e.preventDefault();
                const allInputs = Array.from(document.querySelectorAll('.name-input'));
                const total = allInputs.length;
                let idx = allInputs.indexOf(this);
                if (idx === -1) return;

                if (e.key === 'ArrowDown') {
                    idx = (idx + 1) % total;
                } else if (e.key === 'ArrowUp') {
                    idx = (idx - 1 + total) % total;
                } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    // 红队索引 0-3，蓝队索引 4-7，左右键跳到另一队的同一行
                    const isRed = idx < 4;
                    const rowInTeam = idx % 4;
                    if ((isRed && e.key === 'ArrowLeft') || (!isRed && e.key === 'ArrowRight')) {
                        // 已经是最左边或最右边，不移动
                        return;
                    }
                    idx = isRed ? (4 + rowInTeam) : rowInTeam;
                }
                allInputs[idx].focus();
            }
            return;   // 方向键处理后直接返回，不继续执行其他逻辑
        }
    });

    nameInput.addEventListener('select-name-alias', function (event) {
        const selectedName = event.detail;
        const currentName = this.value.trim();
        if (!getIdentityGroupForName(currentName)?.names.includes(selectedName)) return;
        const conflict = getFieldConflict(selectedName, this);
        if (conflict) {
            showAlert(`无法选择【${selectedName}】：${conflict.reason}`);
            return;
        }
        playerDB[selectedName] = uniqueAliasArray(getCleanAliases(currentName));
        this.value = selectedName;
        this.dataset.previousMainName = selectedName;
        this.focus();
        processInputLogic(this, false);
        openAliasPopover(this, selectedName);
        triggerSync();
    });

    nameInput.addEventListener('click', function (e) {
        e.stopPropagation();
        if (this.value.trim() && !aliasPopover.classList.contains('active')) openAliasPopover(this, this.value.trim());
    });

    // 🌟 核心改动点：判断当前输入框有没有值
    nameInput.addEventListener('focus', function () {
        if (pendingAliasPopoverInput && pendingAliasPopoverInput !== this) {
            clearPendingAliasPopoverLock();
        }
        this.dataset.previousMainName = this.value.trim();
        document.querySelectorAll('.popover').forEach(p => { if (p !== autoPopover && p !== aliasPopover) p.classList.remove('active'); });
        document.querySelectorAll('.player-row').forEach(r => r.classList.remove('active-row'));
        row.classList.add('active-row');

        if (this.value.trim() !== '') {
            // 【有名字】：弹游戏ID设置
            openAliasPopover(this, this.value.trim());
        } else {
            // 【没名字】：弹所有的补全列表！
            processInputLogic(this, true);
        }

        // 自动将光标移动到文本末尾
        const currentVal = this.value;
        if (currentVal.length > 0) {
            setTimeout(() => this.setSelectionRange(currentVal.length, currentVal.length), 0);
        }
    });

    nameInput.addEventListener('blur', function () {
        const row = this.closest('.player-row');
        const autoPopover = row.querySelector('.autocomplete-popover');
        const aliasPopover = row.querySelector('.alias-popover');

        if (this.classList.contains('input-error')) {
            showAlert(this.getAttribute('data-error-msg'));
            this.value = ''; this.classList.remove('input-error');
        }

        const currentName = this.value.trim();
        this.dataset.previousMainName = currentName;

        const inlinePair = parseInlineMainAliasInput(currentName);
        if (inlinePair) {
            const aliasError = getAliasValidationError(inlinePair.aliasName);
            if (aliasError) {
                this.value = '';
                showAlert(`❌ ${aliasError}`);
                triggerSync();
                return;
            }
            const conflictOwner = findAliasConflict(inlinePair.mainName, inlinePair.aliasName, this);
            if (conflictOwner) {
                this.value = '';
                showAlert(`游戏ID【${inlinePair.aliasName}】已被场上选手【${conflictOwner}】占用，无法添加！`);
                triggerSync();
                return;
            }
            this.value = inlinePair.mainName;
            bindAliasToPlayer(inlinePair.mainName, inlinePair.aliasName);
            openAliasPopover(this, inlinePair.mainName);
            triggerSync();
            return;
        }

        // 如果是“新选手首次绑定游戏ID”弹窗导致的失焦，不能立刻 triggerSync；
        // 否则 getRowData 会因为游戏ID为空把选手清空，C++ 再同步回来就会把输入框清掉。
        if (currentName && !hasAtLeastOneAlias(currentName) && pendingAliasPromptActive && pendingAliasPromptName === currentName) {
            return;
        }

        if (currentName && !hasAtLeastOneAlias(currentName)) {
            // 允许只输入选手留在选手框中；用红色高亮和运行按钮拦截提醒，不再清空输入框。
            openAliasPopover(this, currentName);
            triggerSync();
            return;
        }
        triggerSync();
    });

    let isComposing = false;
    nameInput.addEventListener('compositionstart', () => isComposing = true);
    nameInput.addEventListener('compositionend', function () { isComposing = false; updateNameInputPopovers(this); });

    nameInput.addEventListener('input', function () {
        if (!isComposing) {
            updateNameInputPopovers(this);
        }
    });

    function updateNameInputPopovers(inputElem) {
        const val = inputElem.value.trim();
        processInputLogic(inputElem, val === '');
        const hasExactMain = Object.prototype.hasOwnProperty.call(playerDB, val) ||
            Object.prototype.hasOwnProperty.call(savedDB, val);
        const autoPopover = inputElem.closest('.player-row')?.querySelector('.autocomplete-popover');
        const hasSuggestions = !!(autoPopover?.classList.contains('active') &&
            autoPopover.querySelector('.suggestion-item'));

        if (val === '' || inputElem.classList.contains('input-error')) {
            closeAliasPopoverForInput(inputElem);
        } else if (hasExactMain) {
            if (!playerDB[val] && savedDB[val]) playerDB[val] = uniqueAliasArray(savedDB[val]);
            openAliasPopover(inputElem, val, { keepAutoPopover: true });
        } else if (!hasSuggestions) {
            openAliasPopover(inputElem, val);
        } else {
            closeAliasPopoverForInput(inputElem);
        }
    }

    function renderAutocompleteMatches(inputElem, value, renderVersion, matches) {
        if (renderVersion !== autocompleteRenderVersion || !inputElem.isConnected || inputElem.value.trim() !== value) return;
        autoPopover.innerHTML = '';
        autoPopover.classList.toggle('active', matches.length > 0);
        if (!matches.length) return;

        let offset = 0;
        const appendBatch = () => {
            if (renderVersion !== autocompleteRenderVersion || !inputElem.isConnected || inputElem.value.trim() !== value) return;
            const batch = matches.slice(offset, offset + 64);
            autoPopover.insertAdjacentHTML('beforeend', batch.map(n => {
                const itemConflict = getFieldConflict(n, inputElem);
                const conflictText = itemConflict ? `已被【${itemConflict.owner}】占用：${itemConflict.reason}` : '';
                const itemClass = `popover-item suggestion-item${itemConflict ? ' suggestion-conflict' : ''}`;
                const conflictAttrs = itemConflict ? ` title="${escapeHtml(conflictText)}" data-conflict-reason="${escapeHtml(conflictText)}"` : '';
                const conflictBadge = itemConflict ? '<span class="suggestion-conflict-badge">冲突</span>' : '';
                return `<div class="${itemClass}" data-name="${escapeHtml(n)}"${conflictAttrs}><span class="suggestion-name">${escapeHtml(n)}</span>${conflictBadge}</div>`;
            }).join(''));

            autoPopover.querySelectorAll('.suggestion-item:not([data-autocomplete-bound])').forEach(item => {
                item.dataset.autocompleteBound = '1';
                item.addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    e.stopPropagation();

                    const selectedName = item.dataset.name || item.innerText;
                    if (!Object.prototype.hasOwnProperty.call(playerDB, selectedName) && savedDB[selectedName]) {
                        playerDB[selectedName] = uniqueAliasArray(savedDB[selectedName]);
                    }
                    inputElem.value = selectedName;

                    processInputLogic(inputElem, false);

                    if (!inputElem.classList.contains('input-error')) {
                        ignoreNextDocumentClickUntil = Date.now() + 350;
                        autoPopover.classList.remove('active');
                        openAliasPopover(inputElem, inputElem.value);
                        setTimeout(() => {
                            if (pendingAliasPopoverInput === inputElem && pendingAliasPopoverName === inputElem.value.trim()) {
                                triggerSync();
                            }
                        }, 80);
                    }
                });
            });

            offset += batch.length;
            if (offset < matches.length) requestAnimationFrame(appendBatch);
        };
        appendBatch();
    }

    function processInputLogic(inputElem, forceShowAll) {
        const activeNames = Array.from(document.querySelectorAll('.name-input'))
            .map(inp => inp.value.trim())
            .filter(name => name !== '');
        const val = inputElem.value.trim();
        const conflict = getFieldConflict(val, inputElem);

        if (val && conflict) {
            inputElem.classList.add('input-error');
            inputElem.setAttribute('data-error-msg', `❌ 无法上场！已被【${conflict.owner}】占用。\n原因：${conflict.reason}`);
            closeAliasPopoverForInput(inputElem);
        } else {
            inputElem.classList.remove('input-error');
            inputElem.removeAttribute('data-error-msg');
        }

        currentFocusIndex = -1;
        const renderVersion = ++autocompleteRenderVersion;
        autoPopover.innerHTML = '';
        autoPopover.classList.remove('active');
        requestAutocompleteSuggestions(val, forceShowAll, activeNames, matches => {
            renderAutocompleteMatches(inputElem, val, renderVersion, matches);
        });
    }

    return row;
}

// 🚨 拖拽数据安全交换函数 (直接在底层互换整个 DOM 节点，解决一切幽灵状态)
function swapDOMNodes(node1, node2) {
    if (cloudMatchState?.realtimeFollowing === true) return;
    // 创建一个临时占位符
    const marker = document.createElement('div');

    // 将占位符插入到 node1 的位置
    node1.parentNode.insertBefore(marker, node1);

    // 把 node1 挪到 node2 的位置
    node2.parentNode.insertBefore(node1, node2);

    // 把 node2 挪到占位符的位置
    marker.parentNode.insertBefore(node2, marker);

    // 清理占位符
    marker.parentNode.removeChild(marker);
}

// 辅助函数：数字控制 (支持滚轮、右键、以及手动打字输入)
function bindProNumberControls(inputElem, isAK = false) {
    inputElem.addEventListener('contextmenu', e => e.preventDefault());

    // 🚨 修复 1：获取焦点时自动全选，方便直接打字覆盖
    inputElem.addEventListener('focus', function () {
        if (this.value === '-') this.value = '';
        this.select();
    });

    inputElem.addEventListener('mousedown', function (e) {
        if (e.button !== 0 && e.button !== 2) return;

        // 🚨 修复 2：如果还没获取焦点，直接 return 放行！让鼠标能正常点进去打字！
        // 只有当它已经被选中（光标在里面）时，再次点击才会触发加减功能。
        if (document.activeElement !== this) return;

        e.preventDefault();
        let v = parseInt(this.value) || 0;
        if (e.button === 0) v++; else v--;
        this.value = (isAK && v <= 0) ? '-' : Math.max(0, v);
        this.select(); // 保持全选状态
        triggerSync();
    });

    inputElem.addEventListener('wheel', function (e) {
        // 只有在聚焦状态下滚轮才生效，防止平时网页上下滚动时误触改变战绩
        if (document.activeElement !== this) return;

        e.preventDefault();
        let v = parseInt(this.value) || 0;
        if (e.deltaY < 0) v++; else v--;
        this.value = (isAK && v <= 0) ? '-' : Math.max(0, v);
        this.select();
        triggerSync();
    });

    // 🚨 修复 3：手动打字完毕后，失去焦点时自动规范化数据并同步给 C++
    inputElem.addEventListener('blur', function () {
        let val = parseInt(this.value);
        if (isNaN(val) || val < 0) {
            this.value = isAK ? '-' : '0';
        } else {
            this.value = (isAK && val === 0) ? '-' : val;
        }
        triggerSync();
    });

    // 🚨 修复 4：支持打完字按回车立刻生效
    inputElem.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') this.blur();
    });
}

function reopenAliasPopoverFromMenu(popElement, playerName) {
    const row = popElement?.closest('.player-row');
    const inputElem = row?.querySelector('.name-input');
    if (inputElem) {
        openAliasPopover(inputElem, playerName);
        return;
    }
    renderAliasMenu(playerName, popElement);
    popElement.classList.add('active');
    scheduleAliasPopoverLayout(popElement);
}

function renderAliasMenu(playerName, popElement) {
    const focusedName = popElement.dataset.playerName === playerName ?
        popElement.querySelector('.alias-name-item.keyboard-focus')?.dataset.name : '';
    const scrollTop = popElement.dataset.playerName === playerName ? popElement.querySelector('.alias-id-list')?.scrollTop || 0 : 0;
    const nameScrollTop = popElement.dataset.playerName === playerName ? popElement.querySelector('.alias-name-list')?.scrollTop || 0 : 0;
    const group = getIdentityGroupForName(playerName);
    const names = group ? group.names.filter(name => name !== playerName) : [];
    const nameHtml = names.map(name => `<div class="popover-item alias-name-item" tabindex="0" data-name="${escapeHtml(name)}" aria-label="选择名称 ${escapeHtml(name)}">
        <span class="alias-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>
        <div class="alias-actions">
            <button type="button" class="edit-name-alias-btn" title="修改名称别名" aria-label="修改名称别名">&#9998;</button>
            <button type="button" class="delete-name-alias-btn" title="删除名称别名" aria-label="删除名称别名">&#215;</button>
        </div>
    </div>`).join('');
    popElement.dataset.playerName = playerName;
    const gameHtml = getCleanAliases(playerName).map((a, i) => {
        const legacyShort = isLegacyShortAliasWithoutMeta(a);
        const itemClass = legacyShort ? 'popover-item alias-row alias-legacy-short' : 'popover-item alias-row';
        const aliasTitle = legacyShort ? getLegacyShortAliasDeleteReason(a) : a;

        return `
        <div class="${itemClass}">
            <span class="alias-name" title="${escapeHtml(aliasTitle)}">${legacyShort ? '⚠️' : '🎮'} ${escapeHtml(a)}</span>
            <div class="alias-actions">
                <span class="btn-edit-alias" data-idx="${i}" title="修改游戏ID名称，并同步修改永久游戏ID库">✎</span>
                <span class="btn-temp-unbind" data-idx="${i}" title="临时解绑 (本次添加隐藏此ID不参与名称匹配，删除选手后重新添加即可恢复)">X</span>
                <span class="btn-perm-unbind" data-idx="${i}" title="永久解绑 (从库选手信息里面彻底删除)">🗑️</span>
            </div>
        </div>`;
    }).join('');
    popElement.innerHTML = `<div class="alias-id-column">
            <div class="alias-section-title alias-ids-title">游戏ID</div>
            <div class="alias-id-list">${gameHtml}</div>
            <div class="alias-add-actions" role="group" aria-label="添加ID">
                <button type="button" class="add-alias-btn">+ 添加游戏ID</button>
            </div>
        </div>
        <div class="alias-name-column">
            <div class="alias-section-title alias-names-title">名称别名</div>
            <div class="alias-name-list" aria-label="名称别名">${nameHtml || '<div class="alias-empty">暂无别名</div>'}</div>
            <div class="alias-name-actions"><button type="button" class="add-name-alias-btn">+ 添加名称别名</button></div>
        </div>`;
    popElement.querySelector('.alias-id-list').scrollTop = scrollTop;
    popElement.querySelector('.alias-name-list').scrollTop = nameScrollTop;
    if (focusedName) [...popElement.querySelectorAll('.alias-name-item')]
        .find(item => item.dataset.name === focusedName)?.classList.add('keyboard-focus');
    updatePlayerLibraryControls();
    scheduleAliasPopoverLayout(popElement);

    popElement.querySelectorAll('button').forEach(button => {
        button.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
    });
    popElement.querySelector('.add-name-alias-btn').addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        promptIdentityAlias(group?.groupId || '', playerName);
    });
    popElement.querySelectorAll('.alias-name-item').forEach(item => {
        const select = () => popElement.closest('.player-row')?.querySelector('.name-input')
            ?.dispatchEvent(new CustomEvent('select-name-alias', { detail: item.dataset.name }));
        item.addEventListener('mousedown', event => {
            if (event.target.closest('button') || event.button !== 0) return;
            event.preventDefault(); event.stopPropagation();
            select();
        });
        item.addEventListener('keydown', event => {
            if (event.target !== item) return;
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault(); event.stopPropagation(); select();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault(); event.stopPropagation();
                const items = [...popElement.querySelectorAll('.alias-name-item')];
                items[(items.indexOf(item) + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
            }
        });
        item.querySelector('.edit-name-alias-btn').addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation();
            promptIdentityNameChange(item.dataset.name);
        });
        item.querySelector('.delete-name-alias-btn').addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation();
            confirmIdentityAliasDeletion(group.groupId, item.dataset.name);
        });
    });
    // ==========================================
    // 1. 绑定新游戏ID逻辑
    // ==========================================
    popElement.querySelector('.add-alias-btn').addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        showAliasPrompt(playerName, (newAlias) => {
            if (newAlias && newAlias.trim() !== '') {
                const aliasTrimmed = newAlias.trim();
                const aliasError = getAliasValidationError(aliasTrimmed);
                if (aliasError) {
                    showAlert(`❌ ${aliasError}`);
                    return;
                }
                let conflictOwner = findAliasConflict(playerName, aliasTrimmed);
                if (conflictOwner) {
                    showAlert(`❌ 绑定失败！该游戏ID已被场上选手【${conflictOwner}】占用！`);
                    return;
                }
                cancelPendingGameIdDelete(playerName, aliasTrimmed);
                updateSubmissionHistoryButtonBadge();

                const existingAlias = findSamePlayerAliasBlock(getCleanAliases(playerName), aliasTrimmed);
                if (existingAlias) {
                    showAlert(`游戏ID【${aliasTrimmed}】已存在或被包含于【${existingAlias}】，不会重复添加。`);
                    reopenAliasPopoverFromMenu(popElement, playerName);
                    return;
                }
                bindAliasToPlayer(playerName, aliasTrimmed);

                reopenAliasPopoverFromMenu(popElement, playerName);
                triggerSync();
            }
        });
    });

    // ==========================================
    // 2. 修改游戏ID名称逻辑：当前选手列表 + 永久游戏ID库一起修改
    // ==========================================
    popElement.querySelectorAll('.btn-edit-alias').forEach(btn => {
        btn.addEventListener('mousedown', (e) => {
            e.preventDefault(); e.stopPropagation();
            const idx = parseInt(e.target.getAttribute('data-idx'), 10);
            const oldAlias = getCleanAliases(playerName)[idx];
            if (!oldAlias) return;

            showAliasPrompt(playerName, (editedAlias) => {
                if (editedAlias === null) return;
                const aliasTrimmed = (editedAlias || '').trim();
                if (!aliasTrimmed) return;

                const aliasError = getAliasValidationError(aliasTrimmed);
                if (aliasError) {
                    showAlert(`❌ ${aliasError}`);
                    return;
                }

                if (aliasTrimmed === oldAlias) {
                    reopenAliasPopoverFromMenu(popElement, playerName);
                    return;
                }

                const samePlayerAliases = (playerDB[playerName] || []).filter((_, i) => i !== idx);
                const samePlayerAlias = findSamePlayerAliasBlock(samePlayerAliases, aliasTrimmed);
                if (samePlayerAlias) {
                    showAlert(`❌ 修改失败！该选手已有或包含游戏ID【${samePlayerAlias}】。`);
                    return;
                }

                const conflictOwner = findAliasConflict(playerName, aliasTrimmed);
                if (conflictOwner) {
                    showAlert(`❌ 修改失败！该游戏ID已被场上选手【${conflictOwner}】占用！`);
                    return;
                }

                updateAliasForPlayer(playerName, oldAlias, aliasTrimmed);
                reopenAliasPopoverFromMenu(popElement, playerName);
                triggerSync();
            }, `修改【${playerName}】的游戏ID名称：`, oldAlias);
        });
    });

    // ==========================================
    // 2. 临时解绑逻辑 (只删 UI 内存，换人后自动恢复)
    // ==========================================
    popElement.querySelectorAll('.btn-temp-unbind').forEach(btn => {
        btn.addEventListener('mousedown', (e) => {
            e.preventDefault(); e.stopPropagation();
            const idx = e.target.getAttribute('data-idx');
            const targetAlias = getCleanAliases(playerName)[idx];

            // 允许临时解绑最后一个游戏ID；选手保留，选手框会变红，运行按钮会被禁用。
            // 从当前活跃库中移除
            playerDB[playerName].splice(idx, 1);

            reopenAliasPopoverFromMenu(popElement, playerName);

            // 触发同步（这会告诉 C++ 场上目前没这个游戏ID了，但不会从底层库里抹除它）
            triggerSync();
        });
    });

    // ==========================================
    // 3. 永久解绑逻辑 (通知 C++ 彻底删库)
    // ==========================================
    popElement.querySelectorAll('.btn-perm-unbind').forEach(btn => {
        btn.addEventListener('mousedown', (e) => {
            e.preventDefault(); e.stopPropagation();
            if (!canEditPlayerLibrary()) return;
            const revision = playerIdentityState.revision;
            const idx = e.target.getAttribute('data-idx');
            const targetAlias = getCleanAliases(playerName)[idx];

            const confirmText = `⚠️ 确定要【永久删除】游戏ID [${targetAlias}] 吗？

如果这是最后一个游戏ID，选手会保留在列表中，但运行按钮会变灰，直到重新绑定游戏ID。`;

            showConfirm(confirmText, (isOk) => {
                if (isOk && canEditPlayerLibrary()) {
                    const ownerEntry = findIdentityEntryByName(playerName);
                    recordPendingGameIdDelete(playerName, targetAlias, ownerEntry?.cloudId || '');
                    updateSubmissionHistoryButtonBadge();
                    // 发送专属的终极删除指令给 C++
                    if (window.chrome && window.chrome.webview) {
                        window.chrome.webview.postMessage({
                            action: "cmd_delete_alias",
                            mainName: playerName,
                            aliasName: targetAlias,
                            revision
                        });
                    }

                    reopenAliasPopoverFromMenu(popElement, playerName);
                }
            });
        });
    });
}

// ==========================================
// 5. 初始化与全局事件
// ==========================================
const blueTeam = document.getElementById('team-blue');
const redTeam = document.getElementById('team-red');
for (let i = 0; i < 4; i++) {
    redTeam.querySelector('.rows-container').appendChild(createPlayerRow(i + 1));
    blueTeam.querySelector('.rows-container').appendChild(createPlayerRow(i + 5));
}
refreshPickLabels();
applyRealtimeReadOnlyState();

document.querySelectorAll('.team-score-input').forEach(input => { input.type = 'text'; bindProNumberControls(input); watchScoreForStreakPrompt(input); });
updateStartButtonGuard();

document.addEventListener('click', (e) => {
    if (Date.now() < ignoreNextDocumentClickUntil) return;
    if (
        e.target.closest('#custom-modal') ||
        e.target.closest('.popover') ||
        e.target.closest('.more-controls-wrap') ||
        e.target.closest('.more-controls-menu') ||
        e.target.classList.contains('name-input') ||
        e.target.classList.contains('gear-btn') ||
        // 在名字后面按下、松开时落在名字框外（同一名字区域内）也算点名字，不能把刚打开的游戏ID列表关掉。
        (e.target.closest('.name-wrapper') && !e.target.closest('button, .drag-handle, .seat-label-input'))
    ) return;
    setMoreControlsOpen(false);
    document.querySelectorAll('.popover').forEach(p => p.classList.remove('active'));
    clearPendingAliasPopoverLock();
    // 点击任意空白处，撤销所有选手的置顶层级
    document.querySelectorAll('.player-row').forEach(r => r.classList.remove('active-row'));
});

document.addEventListener('input', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('name-input')) {
        updateStartButtonGuard();
    }
});

document.getElementById('btn-swap').addEventListener('click', () => {
    // 翻转红蓝只改变本机显示方向，实时同步期间也允许点击。
    window.chrome.webview.postMessage({ action: "cmd_swap" });
});
document.getElementById('btn-random-teams')?.addEventListener('click', openRandomTool);
document.getElementById('btn-key-mapping')?.addEventListener('click', openKeyMappingPanel);
document.getElementById('btn-key-lan')?.addEventListener('click', openKeyLanPanel);
document.getElementById('btn-cloud-sync')?.addEventListener('click', openCloudSyncPanel);
document.getElementById('btn-more-controls')?.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMoreControlsMenu();
});
document.getElementById('more-controls-menu')?.addEventListener('click', (e) => {
    const actionButton = e.target.closest('button.ctrl-btn');
    if (actionButton) setMoreControlsOpen(false);
});
document.getElementById('btn-monitor').addEventListener('click', () => {
    if (cloudMatchState?.realtimeFollowing === true) {
        applyRealtimeReadOnlyState();
        return;
    }
    const lan = keyMappingSettings?.lan;
    if (lan?.role === 'client' && !lan.connected) {
        showAlert('当前为双机客户端（操控端），已禁用本地画面采集与 OCR。<br><br>请先打开「更多 → 双机协同」连接游戏机采集端服务器后再点击远程运行。');
        return;
    }
    if (isStartPending && !isMonitoring) {
        showAlert(lan?.role === 'client' ? '采集端 OCR 服务正在启动中，请稍候...' : 'OCR 服务正在启动中，请稍候...');
        return;
    }

    const violations = updateStartButtonGuard();
    if (!isMonitoring && violations.length > 0) {
        showAlert(getStartGuardMessage());
        return;
    }

    if (!isMonitoring && deathXAlgorithm === 1 && !deathPatchInstalled) {
        const msg = `⚠️ 当前选择的是【打补丁红蓝判断】。<br><br>` +
            `开始监控前需要把${lan?.role === 'client' ? '采集端服务器（游戏机）' : ''} EXE 同目录下的 <b>sprite(击杀大XX).NPK</b> 复制到游戏的 <b>ImagePacks2</b> 文件夹。<br><br>` +
            `请先关闭游戏客户端；如果游戏正在运行，复制后也需要重新上游戏才会生效。<br><br>` +
            `点击【确定】开始自动打补丁并继续监控；点击【取消】则不打补丁，也不会开始监控。`;
        showConfirm(msg, (ok) => {
            if (!ok) {
                updateStartButtonGuard();
                return;
            }
            window.chrome.webview.postMessage({ action: "cmd_monitor", state: true });
        });
        return;
    }

    window.chrome.webview.postMessage({ action: "cmd_monitor", state: !isMonitoring });
});
const deathAlgoSelect = document.getElementById('death-algo-select');
if (deathAlgoSelect) {
    deathAlgoSelect.addEventListener('change', () => {
        deathXAlgorithm = parseInt(deathAlgoSelect.value, 10) || 0;
        if (window.chrome?.webview) {
            window.chrome.webview.postMessage({ action: "cmd_set_death_algorithm", value: deathXAlgorithm });
        }
    });
}

document.getElementById('btn-auth').addEventListener('click', () => {
    showPrompt("请输入授权卡密 (CDK):", (c) => {
        if (c) window.chrome.webview.postMessage({ action: "cmd_auth", code: c.trim() });
    }, {
        secret: true,
        value: currentAuthKey,
        placeholder: '请输入授权卡密 (CDK)'
    });
});
document.getElementById('btn-kill-display-toggle')?.addEventListener('change', function () {
    if (window.chrome?.webview) window.chrome.webview.postMessage({ action: 'cmd_set_kill_display_visible', visible: this.checked });
});
document.getElementById('btn-key-mapping-close')?.addEventListener('click', closeKeyMappingPanel);
document.getElementById('key-mapping-overlay')?.addEventListener('click', (event) => {
    if (event.target?.id === 'key-mapping-overlay') closeKeyMappingPanel();
});
document.getElementById('btn-key-lan-close')?.addEventListener('click', closeKeyLanPanel);
document.getElementById('key-lan-overlay')?.addEventListener('click', (event) => {
    if (event.target?.id === 'key-lan-overlay') closeKeyLanPanel();
});
document.getElementById('btn-cloud-refresh-broadcasters')?.addEventListener('click', () => {
    window.chrome?.webview?.postMessage({ action: 'cmd_cloud_refresh_broadcasters' });
});
document.getElementById('broadcaster-sidebar')?.addEventListener('click', event => {
    if (event.target.closest('[data-bm-stop]')) return;
    const card = event.target.closest('.broadcaster-card');
    if (!card || card.disabled || card.classList.contains('is-no-snapshot')) return;
    hideBroadcasterHoverPopover();
    openBroadcasterPreview(card.dataset.deviceId || '');
});
document.getElementById('btn-broadcaster-offline-toggle')?.addEventListener('click', () => {
    bmOfflineExpanded = !bmOfflineExpanded;
    bmLastRenderSignature = '';
    renderBroadcasterSidebar();
});
document.getElementById('btn-broadcaster-focus-me')?.addEventListener('click', () => {
    const mm = document.getElementById('broadcaster-mindmap-canvas');
    if (mm && bmLastViewModel) bmCenterViewportOnSelfPair(mm, bmLastViewModel, true);
});
document.getElementById('btn-broadcaster-zoom')?.addEventListener('click', openBroadcasterZoomModal);
document.getElementById('btn-broadcaster-zoom-close')?.addEventListener('click', closeBroadcasterZoomModal);
document.getElementById('broadcaster-zoom-overlay')?.addEventListener('click', event => {
    if (event.target?.id === 'broadcaster-zoom-overlay') closeBroadcasterZoomModal();
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.getElementById('broadcaster-zoom-overlay')?.classList.contains('open')) {
        closeBroadcasterZoomModal();
    }
});
window.addEventListener('resize', () => {
    if (bmLastViewModel) {
        requestAnimationFrame(() => {
            redrawBroadcasterMindmapArrows();
            syncBroadcasterVerticalBudget();
        });
    }
});
document.getElementById('btn-cloud-rename-broadcaster')?.addEventListener('click', () => {
    const input = document.getElementById('cloud-broadcaster-name-input');
    const info = cloudRoomNameInfo(input?.value || '');
    if (!info.valid) {
        showAlert('主播名称需要填写 1 到 32 个可见字符。');
        return;
    }
    const action = cloudMatchState?.unifiedPool?.joined
        ? 'cmd_cloud_rename_broadcaster' : 'cmd_cloud_join_unified';
    if (action === 'cmd_cloud_rename_broadcaster') {
        cloudRenameRequestPending = true;
        cloudRenameRequestedName = info.normalized;
    }
    window.chrome?.webview?.postMessage({ action, name: info.normalized });
});
document.getElementById('cloud-broadcaster-name-input')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        document.getElementById('btn-cloud-rename-broadcaster')?.click();
    }
});
document.getElementById('btn-broadcaster-preview-close')?.addEventListener('click', closeBroadcasterPreview);
document.getElementById('broadcaster-preview-overlay')?.addEventListener('click', event => {
    if (event.target?.id === 'broadcaster-preview-overlay') closeBroadcasterPreview();
});
document.getElementById('btn-broadcaster-sync-once')?.addEventListener('click', () => {
    const preview = cloudMatchState?.previewSnapshot;
    if (!preview || String(preview.sourceDeviceId || '') !== cloudPreviewDeviceId) return;
    if (cloudReverseSyncBlocked(cloudPreviewDeviceId)) {
        showAlert('该主播正在实时同步你的数据，不能反向同步。请先停止现有实时同步关系。');
        return;
    }
    const name = String(preview.sourceName || cloudBroadcasterName(cloudPreviewDeviceId));
    showConfirm(`确认同步【${escapeHtml(name)}】的当前比赛数据？<br><br>` +
        '比分、战绩、先后手和红蓝方向采用该主播数据；选手和游戏ID会与本地合并。', ok => {
        if (!ok) return;
        window.chrome?.webview?.postMessage({
            action: 'cmd_cloud_sync_broadcaster',
            deviceId: cloudPreviewDeviceId,
            snapshotRevision: Number(preview.snapshotRevision || 0)
        });
    }, { okText: '确认同步', cancelText: '取消' });
});
document.getElementById('btn-broadcaster-sync-realtime')?.addEventListener('click', () => {
    const preview = cloudMatchState?.previewSnapshot;
    if (!preview || preview.online === false ||
        String(preview.sourceDeviceId || '') !== cloudPreviewDeviceId) return;
    if (cloudReverseSyncBlocked(cloudPreviewDeviceId)) {
        showAlert('该主播正在实时同步你的数据，不能反向同步。请先停止现有实时同步关系。');
        return;
    }
    window.chrome?.webview?.postMessage({
        action: 'cmd_cloud_realtime_start',
        deviceId: cloudPreviewDeviceId,
        name: String(preview.sourceName || cloudBroadcasterName(cloudPreviewDeviceId))
    });
});
document.getElementById('btn-broadcaster-stop-realtime')?.addEventListener('click', () => {
    window.chrome?.webview?.postMessage({ action: 'cmd_cloud_realtime_stop' });
});
document.getElementById('key-mapping-enabled')?.addEventListener('change', function () {
    keyMappingSettings.enabled = this.checked;
    sendKeyMappingSettings(true);
    renderKeyMappingPanel();
});
document.getElementById('btn-key-display-toggle')?.addEventListener('click', () => {
    window.chrome?.webview?.postMessage({ action: 'cmd_toggle_key_display' });
});
document.getElementById('alias-auto-sync-enabled')?.addEventListener('change', function () {
    const enabled = this.checked;
    aliasDbAutoSyncState = normalizeAliasDbAutoSyncState({
        ...(aliasDbAutoSyncState || {}), enabled
    });
    renderAliasDbAutoSync(aliasDbAutoSyncState);
    window.chrome?.webview?.postMessage({
        action: 'cmd_set_alias_auto_sync',
        enabled
    });
});
document.getElementById('key-lan-role')?.addEventListener('change', function () {
    const role = ['standalone', 'server', 'client'].includes(this.value) ? this.value : 'standalone';
    keyMappingSettings.lan.role = role;
    keyMappingSettings.lan.running = false;
    keyMappingSettings.lan.connected = false;
    renderKeyLanPanel();
    sendKeyLanCommand('cmd_set_key_lan_role', { role });
});
document.getElementById('btn-key-lan-server-toggle')?.addEventListener('click', () => {
    const lan = keyMappingSettings.lan;
    if (lan.running) {
        sendKeyLanCommand('cmd_stop_key_lan_server');
        return;
    }
    const port = Math.max(1024, Math.min(65535,
        Number(document.getElementById('key-lan-server-port').value || 18778)));
    sendKeyLanCommand('cmd_start_key_lan_server', { port });
});
document.getElementById('btn-key-lan-regenerate')?.addEventListener('click', () => {
    showConfirm('重新生成配对码后，已保存旧配对码的客户端需要输入新码。确定继续吗？', (ok) => {
        if (ok) sendKeyLanCommand('cmd_regenerate_key_pair_code');
    });
});
document.getElementById('btn-key-lan-discover')?.addEventListener('click', () => {
    const port = Math.max(1024, Math.min(65535,
        Number(document.getElementById('key-lan-client-port').value || 18778)));
    sendKeyLanCommand('cmd_discover_key_lan_servers', { port });
});
document.getElementById('key-lan-server-list')?.addEventListener('change', function () {
    const option = this.selectedOptions[0];
    if (!option?.dataset?.address) return;
    document.getElementById('key-lan-server-address').value = option.dataset.address;
    document.getElementById('key-lan-client-port').value = option.dataset.port || '18778';
});
document.getElementById('key-lan-pair-code')?.addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(0, 4);
});
document.getElementById('btn-key-lan-client-toggle')?.addEventListener('click', () => {
    const lan = keyMappingSettings.lan;
    if (lan.running) {
        sendKeyLanCommand('cmd_disconnect_key_lan');
        return;
    }
    const address = document.getElementById('key-lan-server-address').value.trim();
    const pairCode = document.getElementById('key-lan-pair-code').value.trim();
    const port = Math.max(1024, Math.min(65535,
        Number(document.getElementById('key-lan-client-port').value || 18778)));
    if (!address || !/^\d{4}$/.test(pairCode)) {
        showAlert('请输入服务器 IP 和 4 位配对码。');
        return;
    }
    sendKeyLanCommand('cmd_connect_key_lan', { address, pairCode, port });
});
document.getElementById('btn-key-team-sync')?.addEventListener('click', () => {
    if (!keyMappingSettings?.lan?.connected) {
        showAlert('请先连接局域网服务器。');
        return;
    }
    pendingTeamSyncSnapshot = null;
    pushStateToServer();
    sendKeyLanCommand('cmd_request_team_sync');
});
document.getElementById('btn-key-team-undo-sync')?.addEventListener('click', () => {
    showConfirm('确定撤销本次比赛状态同步，恢复同步前的本地比分、队伍和战绩吗？', (ok) => {
        if (ok) sendKeyLanCommand('cmd_undo_team_sync');
    }, { okText: '确认撤销', cancelText: '取消' });
});
document.getElementById('team-sync-auto-receive')?.addEventListener('change', function () {
    const enabled = this.checked;
    keyMappingSettings.lan.teamSyncAutoReceive = enabled;
    keyMappingSettings.lan.teamSyncCanUndo = false;
    pendingTeamSyncSnapshot = null;
    renderKeyLanPanel();
    sendKeyLanCommand('cmd_set_team_sync_auto_receive', { enabled });
});
document.getElementById('team-sync-allow-client-write')?.addEventListener('change', function () {
    keyMappingSettings.lan.teamSyncAllowClientWrite = this.checked;
    renderKeyLanPanel();
    sendKeyLanCommand('cmd_set_team_sync_allow_client_write', { enabled: this.checked });
});
document.getElementById('lan-server-silent-mode')?.addEventListener('change', function () {
    keyMappingSettings.lan.serverSilentMode = this.checked;
    renderKeyLanPanel();
    sendKeyLanCommand('cmd_set_lan_server_silent_mode', { enabled: this.checked });
});
document.getElementById('team-sync-auto-send')?.addEventListener('change', function () {
    const enabled = this.checked;
    keyMappingSettings.lan.teamSyncAutoSend = enabled;
    if (enabled) keyMappingSettings.lan.teamSyncAutoReceive = true;
    renderKeyLanPanel();
    sendKeyLanCommand('cmd_set_team_sync_auto_send', { enabled });
});
document.getElementById('btn-key-reset-defaults')?.addEventListener('click', resetKeyMappingDefaults);
document.getElementById('key-binding-capture')?.addEventListener('click', () => beginKeyBindingCapture());
document.getElementById('btn-key-binding-clear')?.addEventListener('click', () => {
    const slot = keyMappingSettings.slots[selectedKeyMappingSlot];
    slot.vk = 0;
    slot.label = '';
    keyMappingCaptureSlot = -1;
    renderKeyMappingPanel();
    sendKeyMappingSettings(true);
});
['key-slot-color', 'key-slot-color-text', 'key-slot-opacity', 'key-slot-opacity-value'].forEach(id => {
    const element = document.getElementById(id);
    if (!element) return;
    element.addEventListener(element.type === 'text' || element.type === 'number' ? 'change' : 'input', () => {
        applyKeySlotStyleFromInputs(id);
    });
});
document.getElementById('btn-key-style-apply-all')?.addEventListener('click', () => {
    const source = keyMappingSettings.slots[selectedKeyMappingSlot];
    keyMappingSettings.slots.forEach(slot => {
        slot.color = source.color;
        slot.opacity = source.opacity;
    });
    renderKeyMappingPanel();
    sendKeyMappingSettings(true);
});
document.getElementById('kill-show-death-toggle-main')?.addEventListener('change', function () {
    setKillDisplayShowDeathNumber(this.checked);
});
initFxManager();
document.getElementById('btn-reset-local-library')?.addEventListener('click', requestPlayerLibraryReset);
document.getElementById('btn-sync-alias-db')?.addEventListener('click', () => {
    if (!canEditPlayerLibrary()) return;
    if (aliasDbAutoSyncState?.inFlight) {
        showAlert('自动游戏ID库同步正在执行，请稍候。');
        return;
    }
    const syncConfirmHtml = `确定从云端公共库同步最新选手与游戏ID吗？<br><br>云端公共库的修改、合并、拆开、别名删除与游戏ID删除会自动同步对齐；你本机自己新增的游戏ID与临时选手会保留。<br><br><label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13px;font-weight:normal;margin-top:4px;"><input type="checkbox" id="sync-strict-mirror-check" style="width:15px;height:15px;"><span>完全以云端覆盖本地（清除本机未发布改动与历史残留）</span></label>`;
    showConfirm(syncConfirmHtml, (ok) => {
        if (!ok || !window.chrome?.webview || !canEditPlayerLibrary()) return;
        const strict = !!document.getElementById('sync-strict-mirror-check')?.checked;
        if (strict) {
            clearPendingDeleteRequests();
            updateSubmissionHistoryButtonBadge();
        }
        window.chrome.webview.postMessage({ action: "cmd_sync_alias_db", strict });
    });
});
document.getElementById('btn-push-alias-db')?.addEventListener('click', () => {
    if (!canEditPlayerLibrary()) return;
    const isDirectAdmin = aliasDbAutoSyncState?.libraryAdmin === true;
    const isReviewSubmit = !isDirectAdmin && aliasDbAutoSyncState?.librarySubmitReview === true;
    if (!isDirectAdmin && !isReviewSubmit) {
        showAlert('云端库由管理员统一维护，当前卡密仅支持拉取同步。');
        return;
    }
    if (aliasDbAutoSyncState?.inFlight || aliasDbAutoSyncState?.manualInFlight) {
        showAlert('游戏ID库同步正在执行，请稍候。');
        return;
    }
    const namesSet = new Set();
    const uniqueGameIds = new Set();
    const members = (typeof identityMembers !== 'undefined' && Array.isArray(identityMembers)) ? identityMembers : [];
    if (members.length) {
        for (const member of members) {
            const cleanName = String(member?.name || '').trim();
            if (cleanName) namesSet.add(cleanName);
            for (const id of (Array.isArray(member?.ids) ? member.ids : [])) {
                const cleaned = String(id || '').trim().toLowerCase();
                if (cleaned) uniqueGameIds.add(cleaned);
            }
        }
    } else if (typeof savedDB !== 'undefined' && savedDB && typeof savedDB === 'object') {
        for (const name of Object.keys(savedDB)) {
            const cleanName = String(name || '').trim();
            if (cleanName) namesSet.add(cleanName);
            for (const id of (Array.isArray(savedDB[name]) ? savedDB[name] : [])) {
                const cleaned = String(id || '').trim().toLowerCase();
                if (cleaned) uniqueGameIds.add(cleaned);
            }
        }
    }
    if (typeof playerDB !== 'undefined' && playerDB && typeof playerDB === 'object') {
        for (const name of Object.keys(playerDB)) {
            const cleanName = String(name || '').trim();
            if (cleanName) namesSet.add(cleanName);
            for (const id of (Array.isArray(playerDB[name]) ? playerDB[name] : [])) {
                const cleaned = String(id || '').trim().toLowerCase();
                if (cleaned) uniqueGameIds.add(cleaned);
            }
        }
    }
    const playerCount = namesSet.size;
    const gameIdCount = uniqueGameIds.size;
    const deleteReqs = isReviewSubmit ? [...pendingDeleteGameIdRequests] : [];
    const deleteSummaryHtml = deleteReqs.length
        ? `<br>• 含 <b>${deleteReqs.length} 条删除游戏ID申请</b>：${deleteReqs.slice(0, 4).map(r => `${escapeHtml(r.playerName)}→${escapeHtml(r.gameId)}`).join('、')}${deleteReqs.length > 4 ? ' 等' : ''}`
        : '';
    const confirmHtml = isDirectAdmin
        ? `⚠️ <b>管理员直写发布确认</b><br><br>本次将把本地选手库（共 <b>${playerCount} 位选手 / ${gameIdCount} 个游戏ID</b>）直接覆盖发布为最新云端公共库。<br><br>• 无需后台审核，所有主播下次同步将以此版本为准；<br>• 覆盖前服务端会自动保留旧版快照，可在后台随时一键回滚。<br><br>确定立即覆盖发布吗？`
        : `📤 <b>提交云端审核确认</b><br><br>本次将把本地变更（库内共 <b>${playerCount} 位选手 / ${gameIdCount} 个游戏ID</b>）提交到云端待审核队列。<br><br>• 提交后不会直接覆盖云端公共库；<br>• 需等待管理员在后台审核通过后才会向全体主播生效；${deleteSummaryHtml}<br><br>确定提交审核吗？`;
    showConfirm(confirmHtml, (ok) => {
        if (!ok || !window.chrome?.webview || !canEditPlayerLibrary()) return;
        const fullAliasDB = buildFormattedAliasDB();
        window.chrome.webview.postMessage({
            action: "cmd_push_alias_db",
            data: {
                fullAliasDB,
                deleteRequests: deleteReqs,
            }
        });
    }, {
        okText: isDirectAdmin ? '确认覆盖发布' : '确认提交审核',
        cancelText: '取消',
    });
});
document.getElementById('btn-submission-history')?.addEventListener('click', () => {
    setMoreControlsOpen(false);
    openSubmissionHistoryModal();
});
document.getElementById('btn-pro').addEventListener('click', () => window.chrome.webview.postMessage({ action: "cmd_toggle_mfc", show: !isProMode }));
document.getElementById('btn-appearance')?.addEventListener('click', openAppearancePanel);
document.getElementById('btn-appearance-close')?.addEventListener('click', closeAppearancePanel);
document.getElementById('web-theme-select')?.addEventListener('change', function () {
    requestWebTheme(this.value);
});
document.getElementById('appearance-overlay')?.addEventListener('click', (e) => {
    if (e.target?.id === 'appearance-overlay') closeAppearancePanel();
});
document.getElementById('btn-style-reset-current')?.addEventListener('click', resetCurrentAppearanceStyle);
document.getElementById('btn-style-reset-all')?.addEventListener('click', resetAllAppearanceSettings);
document.getElementById('btn-kill-display-open')?.addEventListener('click', () => {
    if (window.chrome?.webview) window.chrome.webview.postMessage({ action: 'cmd_open_kill_display' });
});
document.getElementById('btn-kill-obs-copy')?.addEventListener('click', () => {
    if (window.chrome?.webview) window.chrome.webview.postMessage({ action: 'cmd_copy_kill_obs_url' });
});
[
    'style-font-family',
    'style-font-size',
    'style-font-size-value',
    'style-color-mode',
    'style-color',
    'style-color-text',
    'style-stroke-color',
    'style-stroke-color-text',
    'style-stroke-width',
    'style-stroke-width-value',
    'style-glow',
    'style-glow-value'
].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const eventName = el.type === 'range' || el.type === 'color' ? 'input' : 'change';
    el.addEventListener(eventName, () => updateActiveStyleFromEditor(id));
});
document.getElementById('output-seat-label-toggle')?.addEventListener('change', function () {
    outputSeatLabelToKillFile = !!this.checked;
    if (window.chrome?.webview) {
        window.chrome.webview.postMessage({ action: 'cmd_set_output_seat_label', enabled: outputSeatLabelToKillFile });
    }
});
document.addEventListener('click', event => {
    const seat = event.target.closest?.('.seat-label-input.same-pick-toggleable, .rd-seat.rd-seat-toggle');
    if (!seat) return;
    const row = seat.closest('.player-row');
    if (!isSamePickSeatRow(row)) return;
    event.preventDefault();
    setSamePick45(!samePick45);
});
document.getElementById('prefer-local-aliases-toggle')?.addEventListener('change', function () {
    preferLocalAliases = !!this.checked;
    if (window.chrome?.webview) {
        window.chrome.webview.postMessage({
            action: 'cmd_set_prefer_local_aliases',
            enabled: preferLocalAliases
        });
    }
});

function normalizeFunctionKey(e) {
    if (e.key === 'F1' || e.code === 'F1') return 'F1';
    if (e.key === 'F12' || e.code === 'F12') return 'F12';
    if (e.key === 'Control' || e.code === 'ControlLeft' || e.code === 'ControlRight') return 'Control';
    return '';
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        setMoreControlsOpen(false);
    }

    const key = normalizeFunctionKey(e);
    if (!key) return;
    if (isAppearancePanelOpen()) return;
    cloudDirectPressedKeys.add(key);

    if (key === 'F1' || key === 'F12') {
        e.preventDefault();
        e.stopImmediatePropagation();
    }

    if ((e.ctrlKey || cloudDirectPressedKeys.has('Control')) &&
        cloudDirectPressedKeys.has('F1') &&
        cloudDirectPressedKeys.has('F12') &&
        !cloudDirectToggleLock) {
        cloudDirectToggleLock = true;
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleCloudDirectMode();
    }
}, true);

document.addEventListener('keyup', (e) => {
    const key = normalizeFunctionKey(e);
    if (key) cloudDirectPressedKeys.delete(key);
    if (!cloudDirectPressedKeys.has('F1') || !cloudDirectPressedKeys.has('F12') || !e.ctrlKey) {
        cloudDirectToggleLock = false;
    }
}, true);

// 🚨 绑定新加的“更改目录”事件
document.getElementById('dir-display').addEventListener('click', () => {
    if (window.chrome?.webview) window.chrome.webview.postMessage({ action: "cmd_browse_dir" });
});

function confirmReviewEventAction(button) {
    if (!button) return;
    if (cloudMatchState?.realtimeFollowing === true) return;
    const eventId = button.getAttribute('data-id');
    const actionText = button.textContent.trim().startsWith('恢复') ? '恢复' : '撤销';
    showConfirm(`确定${actionText}这条自动识别战绩吗？`, (ok) => {
        if (ok) sendReviewUndo(eventId);
    });
}

document.getElementById('review-list')?.addEventListener('click', (e) => {
    confirmReviewEventAction(e.target.closest('.btn-review-undo'));
});
document.getElementById('btn-review-toggle')?.addEventListener('click', toggleReviewPanel);
document.getElementById('btn-review-close')?.addEventListener('click', () => setReviewPanelOpen(false));
document.getElementById('review-backdrop')?.addEventListener('click', () => setReviewPanelOpen(false));
document.getElementById('btn-operation-history')?.addEventListener('click', toggleOperationHistory);
document.getElementById('btn-operation-history-close')?.addEventListener('click', () => setOperationHistoryOpen(false));
document.getElementById('btn-match-history-undo')?.addEventListener('click', () => {
    sendMatchHistoryCommand('cmd_match_history_undo');
});
document.getElementById('btn-match-history-redo')?.addEventListener('click', () => {
    sendMatchHistoryCommand('cmd_match_history_redo');
});
document.getElementById('operation-history-list')?.addEventListener('click', (event) => {
    const item = event.target.closest('.operation-history-item[data-history-id]');
    if (item) restoreMatchHistoryEntry(item.dataset.historyId);
});
document.getElementById('operation-history-list')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const item = event.target.closest('.operation-history-item[data-history-id]');
    if (!item) return;
    event.preventDefault();
    restoreMatchHistoryEntry(item.dataset.historyId);
});
document.getElementById('match-history-max-steps')?.addEventListener('change', (event) => {
    sendMatchHistoryMaxSteps(event.target.value);
});
document.getElementById('match-history-max-steps')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    sendMatchHistoryMaxSteps(event.target.value);
    event.target.blur();
});
document.getElementById('operation-history-overlay')?.addEventListener('click', (e) => {
    if (e.target?.id === 'operation-history-overlay') setOperationHistoryOpen(false);
});
document.getElementById('btn-console-clear')?.addEventListener('click', () => {
    cxxConsoleLogs = [];
    renderConsoleLogs();
});
document.getElementById('btn-console-open')?.addEventListener('click', (event) => {
    event.stopPropagation();
    setConsolePanelOpen(!isConsolePanelOpen);
});
document.getElementById('btn-console-close')?.addEventListener('click', (event) => {
    event.stopPropagation();
    setConsolePanelOpen(false);
});
renderConsoleLogs();

document.getElementById('btn-random-tool-close')?.addEventListener('click', closeRandomTool);
document.getElementById('random-tool-overlay')?.addEventListener('mousedown', (e) => {
    if (e.target?.id === 'random-tool-overlay') closeRandomTool();
});
const randomRosterInput = document.getElementById('random-roster-input');
randomRosterInput?.addEventListener('input', handleRandomRosterInput);
randomRosterInput?.addEventListener('keyup', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) updateRandomRosterSuggestions();
});
randomRosterInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        document.getElementById('random-roster-suggestions')?.classList.remove('active');
        event.stopPropagation();
    }
});
randomRosterInput?.addEventListener('click', updateRandomRosterSuggestions);
randomRosterInput?.addEventListener('focus', updateRandomRosterSuggestions);
randomRosterInput?.addEventListener('blur', () => {
    document.getElementById('random-roster-suggestions')?.classList.remove('active');
});
document.getElementById('random-group-sizes')?.addEventListener('input', () => {
    invalidateRandomToolResult('分组数量已更新，请重新随机。');
    renderRandomParticipants();
});
document.getElementById('random-draw-count')?.addEventListener('input', () => {
    invalidateRandomToolResult('抽签人数已更新，请重新抽签或随机分组。');
});
document.getElementById('btn-random-run')?.addEventListener('click', runRandomToolGrouping);
document.getElementById('btn-random-draw')?.addEventListener('click', drawRandomParticipant);
document.getElementById('btn-random-apply')?.addEventListener('click', applyRandomResultToTeams);
document.getElementById('btn-random-copy')?.addEventListener('click', copyRandomResult);
document.getElementById('btn-random-import-numbers')?.addEventListener('click', importRandomRosterSeatNumbers);
document.getElementById('btn-random-reset')?.addEventListener('click', resetRandomToolToInitialState);

function resetSeatNumbers() {
    resetSeatLabelsToDefault();
}

function clearAllTeamsData() {
    if (cloudMatchState?.realtimeFollowing === true) {
        showAlert('正在实时同步其他主播，请先停止实时同步再清空场上数据。');
        return;
    }
    if (isMonitoring) {
        showAlert('请先停止监控，再清空场上数据。');
        return;
    }
    pendingClearAllUntil = Date.now() + 3000;
    resetRandomGroupTransientUi();
    closeRandomTool();
    document.querySelectorAll('.name-input').forEach(input => {
        input.value = '';
        input.classList.remove('input-error');
        input.removeAttribute('data-error-msg');
    });
    document.querySelectorAll('.stat-kill, .stat-death, .stat-streak').forEach(input => input.value = '0');
    document.querySelectorAll('.stat-ak').forEach(input => input.value = '-');
    document.querySelectorAll('.team-score-input').forEach(input => input.value = '0');
    resetSeatNumbers();
    recentEvents = [];
    renderReviewEvents();
    if (window.chrome?.webview) {
        window.chrome.webview.postMessage({ action: 'cmd_reset_stats', clearPlayers: true });
        triggerSync();
        [80, 250, 800, 1800].forEach(delay => setTimeout(triggerSync, delay));
        setTimeout(() => {
            pendingClearAllUntil = 0;
            triggerSync();
        }, 2600);
    } else {
        triggerSync();
        pendingClearAllUntil = 0;
    }
    showAlert('清空成功：场上座位、战绩、大比分、最近识别和冷却已清空。');
}
document.getElementById('btn-clear-teams')?.addEventListener('click', () => {
    if (cloudMatchState?.realtimeFollowing === true) return;
    showConfirm('⚠️ 确定清空当前场上 8 个座位、战绩、大比分、最近识别和冷却吗？', (res) => {
        if (res) clearAllTeamsData();
    });
});
document.getElementById('btn-reset').addEventListener('click', () => {
    if (cloudMatchState?.realtimeFollowing === true) return;
    showConfirm('确定重置所有战绩吗？', (res) => {
        if (res) {
            document.querySelectorAll('.stat-kill, .stat-death, .stat-streak').forEach(i => i.value = '0');
            document.querySelectorAll('.stat-ak').forEach(i => i.value = '-');
            document.querySelectorAll('.team-score-input').forEach(i => i.value = '0');
            resetSeatLabelsToDefault();
            recentEvents = [];
            renderReviewEvents();
            if (window.chrome?.webview) {
                window.chrome.webview.postMessage({ action: 'cmd_reset_stats' });
            } else {
                triggerSync();
            }
        }
    });
});

document.getElementById('btn-identity-groups')?.addEventListener('click', () => {
    openPlayerIdentityPanel();
});
document.getElementById('btn-identity-close')?.addEventListener('click', closePlayerIdentityPanel);
document.getElementById('btn-identity-refresh')?.addEventListener('click', () => {
    sendPlayerIdentityCommand('cmd_identity_refresh');
});
document.getElementById('btn-identity-merge')?.addEventListener('click', () => {
    confirmIdentityMerge([...identitySelectedNames]);
});
document.getElementById('identity-overlay')?.addEventListener('click', event => {
    if (event.target.id === 'identity-overlay') closePlayerIdentityPanel();
});
document.addEventListener('keydown', event => {
    const overlay = document.getElementById('identity-overlay');
    if (overlay?.classList.contains('active') && event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closePlayerIdentityPanel();
    }
}, true);

// 1) 先把所有战绩输入框的 Tab 顺序移除，这样 Tab 永远跳不到它们
document.querySelectorAll('.stat-kill, .stat-death, .stat-ak, .stat-streak').forEach(inp => {
    inp.setAttribute('tabindex', '-1');
});

document.addEventListener('keydown', function (e) {
    if (isAppearancePanelOpen()) {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeAppearancePanel();
        }
        return;
    }
    // ==========================================
    // 1. Tab：名字输入框之间循环切换
    // ==========================================
    if (e.key === 'Tab') {
        if (customModal.classList.contains('active')) return;
        const focused = document.activeElement;
        if (!focused || !focused.classList.contains('name-input')) return;
        e.preventDefault();
        const nameInputs = Array.from(document.querySelectorAll('.name-input'));
        const total = nameInputs.length;
        let currentIdx = nameInputs.indexOf(focused);
        const forward = !e.shiftKey;
        const nextIdx = forward ? (currentIdx + 1) % total : (currentIdx - 1 + total) % total;
        nameInputs[nextIdx].focus();
    }
    // ==========================================
    // 2. Escape：对话框关闭 / 输入框失焦
    // ==========================================
    else if (e.key === 'Escape') {
        // 对话框激活：由对话框自己的监听器处理（那边已经 stopImmediatePropagation）
        if (customModal.classList.contains('active')) return;
        if (isBroadcasterPreviewOpen()) {
            e.preventDefault();
            closeBroadcasterPreview();
            return;
        }
        if (isConsolePanelOpen) {
            e.preventDefault();
            setConsolePanelOpen(false);
            return;
        }
        if (isKeyMappingPanelOpen()) {
            e.preventDefault();
            closeKeyMappingPanel();
            return;
        }
        if (isKeyLanPanelOpen()) {
            e.preventDefault();
            closeKeyLanPanel();
            return;
        }
        if (isOperationHistoryOpen) {
            e.preventDefault();
            setOperationHistoryOpen(false);
            return;
        }
        if (isReviewPanelOpen) {
            e.preventDefault();
            setReviewPanelOpen(false);
            return;
        }
        if (document.querySelector('.alias-popover.active')) {
            e.preventDefault();
            closeAliasPopovers();
            document.querySelectorAll('.player-row').forEach(r => r.classList.remove('active-row'));
            return;
        }

        const focused = document.activeElement;
        // 当前有输入焦点 → 失焦（自动保存、关闭弹窗）
        if (focused && (focused.tagName === 'INPUT' || focused.tagName === 'TEXTAREA')) {
            e.preventDefault();
            focused.blur();
        }
    }
    // ==========================================
    // 3. 方向键：无焦点时自动聚焦第一个名字框
    // ==========================================
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // 对话框激活时不理会
        if (customModal.classList.contains('active')) return;

        const active = document.activeElement;
        // 如果已经聚焦在某个输入框或文本域，方向键交给原本的控件行为处理（比如名字框内移动光标、下拉切换等）
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

        // 没有任何输入焦点 → 把焦点给第一个名字输入框
        const firstInput = document.querySelector('.name-input');
        if (firstInput) {
            e.preventDefault();          // 阻止页面滚动（如果你不希望页面上下左右移动）
            firstInput.focus();
            // 如果名字框里已经有内容，全选方便直接覆盖；如果是空的，光标自然在开头
            if (firstInput.value) {
                firstInput.select();
            }
        }
    }
});

document.addEventListener('keyup', function (e) {
    if (isAppearancePanelOpen()) return;
    if (cloudMatchState?.realtimeFollowing === true) {
        if (ctrlSwapState.sourceRow) ctrlSwapState.sourceRow.classList.remove('drag-source');
        if (ctrlSwapState.targetRow) ctrlSwapState.targetRow.classList.remove('drag-target');
        ctrlSwapState.active = false;
        ctrlSwapState.sourceRow = null;
        ctrlSwapState.targetRow = null;
        ctrlSwapState.currentIndex = -1;
        return;
    }
    if (e.key === 'Control' && ctrlSwapState.active) {
        // 执行交换
        if (ctrlSwapState.targetRow && ctrlSwapState.sourceRow !== ctrlSwapState.targetRow) {
            swapDOMNodes(ctrlSwapState.sourceRow, ctrlSwapState.targetRow);
            refreshPickLabels();
            triggerSync();
        }
        // 清理高亮样式
        if (ctrlSwapState.sourceRow) ctrlSwapState.sourceRow.classList.remove('drag-source');
        if (ctrlSwapState.targetRow) ctrlSwapState.targetRow.classList.remove('drag-target');

        // 焦点切回源输入框（此时它已随 DOM 移动到目标位置）
        const sourceInput = ctrlSwapState.sourceRow?.querySelector('.name-input');
        if (sourceInput) setTimeout(() => sourceInput.focus(), 0);

        // 重置状态
        ctrlSwapState.active = false;
        ctrlSwapState.sourceRow = null;
        ctrlSwapState.targetRow = null;
        ctrlSwapState.currentIndex = -1;
    }
});

if (window.ResizeObserver) {
    const webSizeObserver = new ResizeObserver(() => requestWebWindowResize());
    webSizeObserver.observe(document.body);
}
window.addEventListener('load', () => scheduleLayoutFit(true, 'load'));
window.addEventListener('resize', requestWebWindowResize);
window.addEventListener('resize', layoutActiveAliasPopovers);
setInterval(() => renderBroadcasterSidebar(), 30 * 1000);
setTimeout(() => scheduleLayoutFit(true, 'startup-300ms'), 300);

// ==========================================================================
// UI 重设计 v2（2026-09-26）
// 只读取现有 DOM 与全局状态，不修改比赛数据；新增的窗口按钮只发送
// cmd_web_window_drag / cmd_web_window_minimize / cmd_web_window_close，
// 由 WebScoreDlg 在本窗口内直接处理。
// ==========================================================================
(function initRedesignUi() {
    const RD_REFRESH_MS = 500;
    const RD_AVATAR_COLORS = ['#e5484d', '#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#6366f1'];
    let rdRunningSince = 0;
    let rdLastFeedSignature = '';
    let rdContrastKey = '';

    function rdText(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));
    }

    function rdIcon(name) {
        return `<svg class="rd-i" aria-hidden="true"><use href="#rd-i-${name}"/></svg>`;
    }

    function rdNumber(input) {
        const n = parseInt(input?.value, 10);
        return Number.isFinite(n) ? n : 0;
    }

    function rdPost(action) {
        try { window.chrome?.webview?.postMessage({ action }); } catch (_) { /* 浏览器预览时无宿主 */ }
    }

    function rdFormatDuration(ms) {
        const total = Math.max(0, Math.floor(ms / 1000));
        const h = String(Math.floor(total / 3600)).padStart(2, '0');
        const m = String(Math.floor(total / 60) % 60).padStart(2, '0');
        const s = String(total % 60).padStart(2, '0');
        return `${h}:${m}:${s}`;
    }

    // ---------- 按钮图标（main.js 每次刷新状态都会重写这些按钮的内容） ----------
    function rdDecorateButton(btn, build) {
        if (!btn) return;
        const apply = () => {
            if (btn.dataset.rdSig && btn.innerHTML === btn.dataset.rdSig) return;
            const html = build(btn.textContent.replace(/\s+/g, ' ').trim(), btn);
            if (html !== null && html !== undefined) btn.innerHTML = html;
            btn.dataset.rdSig = btn.innerHTML;
        };
        apply();
        new MutationObserver(apply).observe(btn, { childList: true, characterData: true, subtree: true });
    }

    rdDecorateButton(document.getElementById('btn-monitor'), text => {
        if (text.includes('实时同步')) return `${rdIcon('lock')}<span>实时同步中</span>`;
        if (text.includes('待连')) return `${rdIcon('lock')}<span>待连采集端</span>`;
        if (text.includes('采集端启动')) return `${rdIcon('wait')}<span>采集端启动OCR…</span>`;
        if (text.includes('OCR') || text.includes('开启')) return `${rdIcon('wait')}<span>OCR 启动中…</span>`;
        if (text.includes('停止远程')) return `${rdIcon('stop')}<span>停止远程采集</span>`;
        if (text.includes('停止')) return `${rdIcon('stop')}<span>停止识别</span>`;
        if (text.includes('远程运行')) return `${rdIcon('play')}<span>远程开始识别</span>`;
        return `${rdIcon('play')}<span>开始识别</span>`;
    });

    rdDecorateButton(document.getElementById('btn-pro'), text => {
        if (text.includes('采集端专属')) return `${rdIcon('lock')}<span>仅采集端可用</span>`;
        return text.includes('隐藏') ? `${rdIcon('eye-off')}<span>隐藏专业</span>` : `${rdIcon('crown')}<span>专业模式</span>`;
    });

    rdDecorateButton(document.getElementById('btn-auth'), (text, btn) => {
        const color = (btn.style.color || '').replace(/\s/g, '').toLowerCase();
        const bad = color === '#ff0055' || color === 'rgb(255,0,85)';
        btn.classList.toggle('rd-auth-bad', bad);
        let short = btn.querySelector('.auth-short');
        if (!short) {
            short = document.createElement('span');
            short.className = 'auth-short';
            short.textContent = text.replace(/^🔑\s*/, '') || '授权';
            btn.textContent = '';
            btn.appendChild(short);
        }
        const value = short.textContent.trim();
        short.dataset.rdPrefix = (!bad && value && !/授权|激活|试用/.test(value)) ? '已授权 · ' : (bad && value && !/授权|激活/.test(value) ? '授权 · ' : '');
        btn.querySelector('.rd-auth-icon')?.remove();
        btn.insertAdjacentHTML('afterbegin', `<svg class="rd-i rd-auth-icon" aria-hidden="true"><use href="#rd-i-${bad ? 'shield-x' : 'shield'}"/></svg>`);
        return null;
    });

    // 默认使用晨光简约；C++ 推送已保存的主题后会以保存值为准。
    if (typeof applyWebTheme === 'function' && document.documentElement.dataset.theme === 'dark-esports') {
        applyWebTheme('frost-broadcast');
    }

    // ---------- 顶栏：版本、风格切换、日志、窗口控制与拖动 ----------
    const version = document.getElementById('rd-version');
    if (version) {
        // 优先显示 C++ 通过 ?appVersion= 传入的 EXE 实际版本，避免前端资源版本与 EXE 版本不一致时误导用户。
        // 没有该参数（例如直接打开页面）时再回退到前端资源版本号。
        const exeVersion = new URLSearchParams(window.location.search).get('appVersion') || '';
        const match = String(exeVersion || (typeof WEB_LAYOUT_VERSION !== 'undefined' ? WEB_LAYOUT_VERSION : '')).match(/(\d+\.\d+\.\d+)/);
        version.textContent = match ? `v${match[1]}` : '';
    }

    // 外观面板里的主题下拉框与顶栏切换使用同一套名称（value 不变）。
    const rdThemeNames = {
        'dark-esports': '深空导播台', 'black-gold': '青玉白银', 'mist-blue': '雾蓝暮色',
        'glacier-blue': '冰川淡蓝', 'frost-broadcast': '晨光暖白'
    };
    document.querySelectorAll('#web-theme-select option').forEach(option => {
        if (rdThemeNames[option.value]) option.textContent = rdThemeNames[option.value];
    });

    document.querySelectorAll('#rd-theme-switch [data-rd-theme]').forEach(button => {
        button.addEventListener('click', () => {
            const value = button.dataset.rdTheme;
            const select = document.getElementById('web-theme-select');
            if (select) {
                select.value = value;
                select.dispatchEvent(new Event('change', { bubbles: true }));
            } else if (typeof applyWebTheme === 'function') {
                applyWebTheme(value);
            }
            rdRefresh();
        });
    });

    // 名字后面的空白、MVP 标签、击杀条都属于“名字区域”：按下时把焦点交给名字框，
    // 这样点名字后面也能稳定打开游戏ID / 别名列表，而不是一闪而过。
    document.addEventListener('mousedown', event => {
        if (event.button !== 0) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('button, input, .drag-handle, .popover, .rd-seat')) return;
        const wrapper = target.closest('.player-row .name-wrapper');
        if (!wrapper) return;
        const input = wrapper.querySelector('.name-input');
        if (!input || input.disabled) return;
        event.preventDefault();
        if (document.activeElement !== input) input.focus();
        else if (input.value.trim()) input.click();
    }, true);

    document.getElementById('rd-btn-stop-realtime')?.addEventListener('click', () => {
        rdPost('cmd_cloud_realtime_stop');
    });

    document.getElementById('rd-btn-console')?.addEventListener('click', () => {
        document.getElementById('btn-console-open')?.click();
    });

    let windowResizeHintTimer = 0;
    function showWindowResizeHint(message, durationMs = 2800) {
        let el = document.getElementById('rd-win-resize-hint');
        if (!el) {
            el = document.createElement('div');
            el.id = 'rd-win-resize-hint';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            el.style.cssText = [
                'position:fixed',
                'left:50%',
                'bottom:18px',
                'transform:translateX(-50%) translateY(8px)',
                'z-index:2147483641',
                'pointer-events:none',
                'padding:8px 16px',
                'border-radius:999px',
                'background:rgba(17,24,39,0.92)',
                'color:#f8fafc',
                'font-size:13px',
                'font-weight:500',
                'letter-spacing:0.2px',
                'box-shadow:0 8px 24px rgba(0,0,0,0.32),0 0 0 1px rgba(255,255,255,0.14)',
                'backdrop-filter:blur(8px)',
                'white-space:nowrap',
                'opacity:0',
                'transition:opacity 180ms ease,transform 180ms ease',
            ].join(';');
            document.body.appendChild(el);
        }
        el.textContent = message;
        el.style.opacity = '1';
        el.style.transform = 'translateX(-50%) translateY(0)';
        if (windowResizeHintTimer) {
            clearTimeout(windowResizeHintTimer);
            windowResizeHintTimer = 0;
        }
        if (durationMs > 0) {
            windowResizeHintTimer = setTimeout(() => {
                windowResizeHintTimer = 0;
                el.style.opacity = '0';
                el.style.transform = 'translateX(-50%) translateY(8px)';
            }, durationMs);
        }
    }

    function triggerResetWindowSize() {
        try { window.getSelection?.()?.removeAllRanges?.(); } catch (_) {}
        rdPost('cmd_web_window_reset_size');
        showWindowResizeHint('已恢复默认窗口大小', 1800);
    }

    const DOUBLE_CLICK_RESET_IGNORE_SELECTOR = [
        'button',
        'input',
        'select',
        'textarea',
        'a',
        'label',
        '[contenteditable]',
        '.name-wrapper',
        '.drag-handle',
        '.popover',
        '.rd-popover',
        '.submission-history-overlay',
        '.console-log-list',
        'pre',
        'code',
        '[role="button"]',
        '[role="textbox"]',
        '[role="menuitem"]',
        '[data-auth-tooltip]',
    ].join(', ');

    document.getElementById('rd-win-min')?.addEventListener('click', () => rdPost('cmd_web_window_minimize'));
    document.getElementById('rd-win-close')?.addEventListener('click', () => rdPost('cmd_web_window_close'));
    document.getElementById('rd-topbar')?.addEventListener('mousedown', event => {
        if (event.button !== 0) return;
        if (event.target.closest('button, input, select, textarea, a, label, [data-auth-tooltip]')) return;
        event.preventDefault();
        if (event.detail >= 2) {
            triggerResetWindowSize();
            return;
        }
        rdPost('cmd_web_window_drag');
    });

    // 桌面端无边框窗口：任意空白处双击恢复默认大小 + 8 方向透明边缘缩放热区
    if (window.chrome?.webview) {
        document.addEventListener('dblclick', event => {
            if (event.button !== 0) return;
            const target = event.target;
            if (!target || typeof target.closest !== 'function') return;
            // 顶栏已由 mousedown detail>=2 触发，避免重复触发
            if (target.closest('#rd-topbar')) return;
            if (target.closest(DOUBLE_CLICK_RESET_IGNORE_SELECTOR)) return;
            event.preventDefault();
            triggerResetWindowSize();
        });
    }

    if (window.chrome?.webview && !document.getElementById('rd-win-resize-handles')) {
        const host = document.createElement('div');
        host.id = 'rd-win-resize-handles';
        host.setAttribute('aria-hidden', 'true');
        const edgeDefs = [
            { edge: 'top', cursor: 'ns-resize', style: 'top:0;left:12px;right:12px;height:5px;' },
            { edge: 'bottom', cursor: 'ns-resize', style: 'bottom:0;left:12px;right:12px;height:8px;' },
            { edge: 'left', cursor: 'ew-resize', style: 'left:0;top:12px;bottom:12px;width:8px;' },
            { edge: 'right', cursor: 'ew-resize', style: 'right:0;top:12px;bottom:12px;width:8px;' },
            { edge: 'top_left', cursor: 'nwse-resize', style: 'top:0;left:0;width:12px;height:12px;' },
            { edge: 'top_right', cursor: 'nesw-resize', style: 'top:0;right:0;width:6px;height:6px;' },
            { edge: 'bottom_left', cursor: 'nesw-resize', style: 'bottom:0;left:0;width:14px;height:14px;' },
            { edge: 'bottom_right', cursor: 'nwse-resize', style: 'bottom:0;right:0;width:14px;height:14px;' },
        ];
        let activeResizePointerId = null;
        let resizeMoveRaf = 0;
        let didResizeMove = false;
        const finishResize = (handleEl) => {
            if (activeResizePointerId === null) return;
            const pid = activeResizePointerId;
            const moved = didResizeMove;
            activeResizePointerId = null;
            didResizeMove = false;
            if (resizeMoveRaf) {
                cancelAnimationFrame(resizeMoveRaf);
                resizeMoveRaf = 0;
            }
            try { handleEl?.releasePointerCapture?.(pid); } catch (_) {}
            rdPost('cmd_web_window_resize_end');
            if (moved) {
                showWindowResizeHint('已保存自定义窗口大小 · 双击窗口任意空白处可恢复默认', 3200);
            } else {
                showWindowResizeHint('拖住边框可调整窗口大小 · 双击窗口任意空白处可恢复默认', 2000);
            }
        };
        edgeDefs.forEach(({ edge, cursor, style }) => {
            const handle = document.createElement('div');
            handle.style.cssText = `position:fixed;${style}z-index:2147483640;background:transparent;cursor:${cursor};user-select:none;-webkit-user-select:none;touch-action:none;`;
            handle.addEventListener('pointerdown', event => {
                if (event.button !== 0) return;
                event.preventDefault();
                event.stopPropagation();
                activeResizePointerId = event.pointerId;
                didResizeMove = false;
                try { handle.setPointerCapture(event.pointerId); } catch (_) {}
                rdPost(`cmd_web_window_resize_${edge}`);
                showWindowResizeHint('正在调整窗口大小 · 双击窗口任意空白处可恢复默认', 0);
            });
            handle.addEventListener('pointermove', event => {
                if (activeResizePointerId !== event.pointerId) return;
                event.preventDefault();
                didResizeMove = true;
                if (!resizeMoveRaf) {
                    resizeMoveRaf = requestAnimationFrame(() => {
                        resizeMoveRaf = 0;
                        if (activeResizePointerId !== null) {
                            rdPost('cmd_web_window_resize_move');
                        }
                    });
                }
            });
            handle.addEventListener('pointerup', event => {
                if (activeResizePointerId !== event.pointerId) return;
                event.preventDefault();
                finishResize(handle);
            });
            handle.addEventListener('pointercancel', event => {
                if (activeResizePointerId !== event.pointerId) return;
                finishResize(handle);
            });
            handle.addEventListener('lostpointercapture', () => {
                if (activeResizePointerId !== null) finishResize(handle);
            });
            host.appendChild(handle);
        });
        document.body.appendChild(host);
    }

    // ---------- 状态 ----------
    function rdMonitorState() {
        const monitor = document.getElementById('btn-monitor');
        if (!monitor) return 'stopped';
        if (monitor.classList.contains('btn-monitor-disabled')) return 'locked';
        if (monitor.classList.contains('btn-monitor-pending')) return 'pending';
        if (monitor.classList.contains('btn-monitor-stop')) return 'running';
        return 'stopped';
    }

    function rdUpdateStatus() {
        const state = rdMonitorState();
        if (state === 'running') {
            if (!rdRunningSince) rdRunningSince = Date.now();
        } else {
            rdRunningSince = 0;
        }
        const lan = keyMappingSettings?.lan;
        const isLanClient = lan?.role === 'client';
        const isLanServer = lan?.role === 'server' && lan?.running;
        let text = { running: '识别中', pending: 'OCR 启动中', locked: '实时同步中', stopped: '未运行' }[state];
        if (isLanClient) {
            if (!lan.connected) {
                text = '双机未连采集端';
            } else {
                text = { running: '远程识别中', pending: '采集端OCR启动中', locked: '实时同步中', stopped: '远程未运行' }[state];
            }
        } else if (isLanServer) {
            text = `${text} · 采集端`;
        }
        const pill = document.getElementById('rd-status');
        if (pill) pill.dataset.state = state;
        const label = document.getElementById('rd-status-text');
        if (label) label.textContent = text;
        const extra = document.getElementById('rd-status-extra');
        if (extra) extra.textContent = state === 'running' ? rdFormatDuration(Date.now() - rdRunningSince) : '';

        const sb = document.getElementById('rd-sb-state');
        if (sb) sb.dataset.state = state;
        const sbText = document.getElementById('rd-sb-state-text');
        if (sbText) sbText.textContent = isLanClient ? `双机控制：${text}` : `识别：${text}`;

        const theme = document.documentElement.dataset.theme;
        document.querySelectorAll('#rd-theme-switch [data-rd-theme]').forEach(button => {
            button.classList.toggle('is-active', button.dataset.rdTheme === theme);
        });
    }

    // ---------- 选手行 ----------
    function rdAliasesFor(name) {
        if (!name || typeof playerDB === 'undefined' || !playerDB) return [];
        const list = playerDB[name];
        return Array.isArray(list) ? list.filter(Boolean) : [];
    }

    function rdEnsure(wrapper, cls, tag, where) {
        let el = wrapper.querySelector(`:scope > .${cls}`);
        if (!el) {
            el = document.createElement(tag);
            el.className = cls;
            el.setAttribute('aria-hidden', 'true');
            if (where) where(el); else wrapper.appendChild(el);
        }
        return el;
    }

    // MVP 角标放到选手名文字的正上方（按实际文字宽度居中）
    let rdMeasureCtx = null;
    function rdPlaceMvp(nameInput, mvp) {
        const cs = getComputedStyle(nameInput);
        if (!rdMeasureCtx) rdMeasureCtx = document.createElement('canvas').getContext('2d');
        rdMeasureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const padL = parseFloat(cs.paddingLeft) || 0;
        const padR = parseFloat(cs.paddingRight) || 0;
        const inner = Math.max(0, nameInput.clientWidth - padL - padR);
        const textWidth = Math.min(rdMeasureCtx.measureText(nameInput.value || '').width, inner);
        const left = `${Math.round(nameInput.offsetLeft + nameInput.clientLeft + padL + textWidth / 2)}px`;
        const top = `${Math.round(nameInput.offsetTop - mvp.offsetHeight - 2)}px`;
        if (mvp.style.left !== left) mvp.style.left = left;
        if (mvp.style.top !== top) mvp.style.top = top;
    }

    function rdSeatLabel(row) {
        const toggle = row.querySelector('.seat-label-toggle');
        if (toggle && !toggle.hidden) return (toggle.textContent || '').trim();
        const input = row.querySelector('.seat-label-input');
        return (input && !input.hidden ? input.value : '').trim();
    }

    function rdTeamIsFirst(teamEl) {
        const top = teamEl?.querySelector('.player-row .seat-label-toggle');
        return !!top && (top.textContent || '').includes('先');
    }

    function rdUpdateRows() {
        const rows = Array.from(document.querySelectorAll('#team-red .player-row, #team-blue .player-row'));
        let topKills = 0;
        let topCount = 0;
        const info = rows.map(row => {
            const name = (row.querySelector('.name-input')?.value || '').trim();
            const kills = rdNumber(row.querySelector('.stat-kill'));
            const deaths = rdNumber(row.querySelector('.stat-death'));
            if (name && kills > topKills) { topKills = kills; topCount = 1; }
            else if (name && kills > 0 && kills === topKills) topCount += 1;
            return { row, name, kills, deaths };
        });
        const firstSide = {
            red: rdTeamIsFirst(document.getElementById('team-red')),
            blue: rdTeamIsFirst(document.getElementById('team-blue'))
        };

        info.forEach(({ row, name, kills, deaths }) => {
            const wrapper = row.querySelector('.name-wrapper');
            const nameInput = row.querySelector('.name-input');
            if (!wrapper || !nameInput) return;
            const side = row.closest('#team-red') ? 'red' : 'blue';

            // 座位徽标
            const seat = rdEnsure(wrapper, 'rd-seat', 'span', el => wrapper.prepend(el));
            const label = rdSeatLabel(row);
            const big = label.replace(/选$/, '') || '-';
            const seatHtml = `${rdText(big)}<small>选</small>`;
            if (seat.dataset.rdHtml !== seatHtml) { seat.innerHTML = seatHtml; seat.dataset.rdHtml = seatHtml; }
            wrapper.classList.toggle('rd-first', firstSide[side]);
            const seatToggle = typeof isSamePickSeatRow === 'function' && isSamePickSeatRow(row);
            seat.classList.toggle('rd-seat-toggle', seatToggle);
            if (seatToggle) seat.title = row.querySelector('.seat-label-input')?.title || '';
            else seat.removeAttribute('title');

            if (!nameInput.getAttribute('placeholder')) nameInput.setAttribute('placeholder', '输入选手名 / 游戏ID');
            row.classList.toggle('rd-empty', !name);

            // MVP
            const mvp = rdEnsure(wrapper, 'rd-mvp', 'span', el => nameInput.insertAdjacentElement('afterend', el));
            mvp.textContent = 'MVP';
            mvp.hidden = !(name && topKills > 0 && topCount === 1 && kills === topKills);
            if (!mvp.hidden) rdPlaceMvp(nameInput, mvp);

            // 游戏ID标签不再显示在名字下方（空间留给选手名称）
            wrapper.querySelector(':scope > .rd-ids')?.remove();

            // 击杀占比条已取消（名字下方不再显示进度条）
            wrapper.querySelector(':scope > .rd-kd')?.remove();

            // 击杀高亮
            const previous = row.dataset.rdKills;
            row.dataset.rdKills = String(kills);
            if (previous !== undefined && kills > Number(previous)) {
                row.classList.remove('rd-hit');
                void row.offsetWidth;
                row.classList.add('rd-hit');
                setTimeout(() => row.classList.remove('rd-hit'), 1700);
            }
        });

        // 比分横幅副标题与局数
        ['red', 'blue'].forEach(side => {
            const team = document.getElementById(`team-${side}`);
            const label = team?.querySelector('.team-name-label');
            if (!label) return;
            const teamRows = info.filter(item => item.row.closest(`#team-${side}`));
            const filled = teamRows.filter(item => item.name).length;
            const kills = teamRows.reduce((sum, item) => sum + item.kills, 0);
            const sub = `${filled} / ${teamRows.length || 4} 人 · 击杀 ${kills} · ${firstSide[side] ? '先手' : '后手'}`;
            if (label.dataset.rdSub !== sub) label.dataset.rdSub = sub;
        });
        const container = document.getElementById('main-container');
        if (container) {
            const red = rdNumber(document.querySelector('#team-red .team-score-input'));
            const blue = rdNumber(document.querySelector('#team-blue .team-score-input'));
            const round = `第 ${red + blue + 1} 局`;
            if (container.dataset.rdRound !== round) container.dataset.rdRound = round;
        }
    }

    // ---------- 击杀动态 ----------
    function rdSideOf(name) {
        const clean = String(name || '').trim();
        if (!clean) return '';
        for (const input of document.querySelectorAll('#team-red .name-input')) if (input.value.trim() === clean) return 'red';
        for (const input of document.querySelectorAll('#team-blue .name-input')) if (input.value.trim() === clean) return 'blue';
        return '';
    }

    function rdUpdateFeed() {
        const list = document.getElementById('rd-feed-list');
        if (!list) return;
        const feedSection = list.closest('.rd-feed');
        const events = (typeof recentEvents !== 'undefined' && Array.isArray(recentEvents)) ? recentEvents : [];
        const top = events.slice(0, 60);
        const count = document.getElementById('rd-feed-count');
        if (count) count.textContent = events.length ? `${events.length} 条` : '暂无击杀记录';
        if (feedSection) feedSection.classList.toggle('is-empty', top.length === 0);
        const signature = JSON.stringify(top.map(ev => [ev.id, ev.killer, ev.dead, ev.undone, ev.time])) + '|' +
            Array.from(document.querySelectorAll('.name-input')).map(i => i.value).join(',');
        if (signature === rdLastFeedSignature) return;
        rdLastFeedSignature = signature;
        if (!top.length) {
            list.innerHTML = '<div class="rd-feed-empty">暂无击杀记录</div>';
            if (typeof syncBroadcasterVerticalBudget === 'function') syncBroadcasterVerticalBudget();
            return;
        }
        list.innerHTML = top.map(ev => {
            const killer = ev.killer || '待定';
            const dead = ev.dead || '待定';
            const ks = rdSideOf(killer);
            const ds = rdSideOf(dead);
            const time = String(ev.time || '--:--').replace(/^(\d{2}):(\d{2}):(\d{2})$/, '$1:$2:$3');
            return `<div class="rd-feed-item${ev.undone ? ' rd-undone' : ''}">`
                + `<span class="rd-feed-time">${rdText(time)}</span>`
                + `<span class="rd-feed-name${ks ? ` rd-side-${ks}` : ''}" title="${rdText(killer)}">${rdText(killer)}</span>`
                + rdIcon('sword')
                + `<span class="rd-feed-name${ds ? ` rd-side-${ds}` : ''}" title="${rdText(dead)}">${rdText(dead)}</span>`
                + '</div>';
        }).join('');
        if (typeof syncBroadcasterVerticalBudget === 'function') syncBroadcasterVerticalBudget();
    }

    // ---------- 状态栏 / 主播头像 / 对比度 ----------
    // 选手库统计：savedDB 是完整库，playerDB 是本次会话新增/编辑的部分；两者合并去重。
    let rdLibStatsCache = { saved: null, sessionSig: '', result: { players: 0, ids: 0 } };
    function rdLibraryStats() {
        const saved = (typeof savedDB !== 'undefined' && savedDB && typeof savedDB === 'object') ? savedDB : {};
        const session = (typeof playerDB !== 'undefined' && playerDB && typeof playerDB === 'object') ? playerDB : {};
        const sessionKeys = Object.keys(session);
        const sessionSig = sessionKeys.length + ':' + sessionKeys.reduce((n, k) => n + (Array.isArray(session[k]) ? session[k].length : 0), 0);
        const members = (typeof identityMembers !== 'undefined' && Array.isArray(identityMembers)) ? identityMembers : [];
        const source = members.length ? members : saved;
        if (rdLibStatsCache.saved === source && rdLibStatsCache.sessionSig === sessionSig) return rdLibStatsCache.result;
        const names = new Set();
        const ids = new Set();
        if (members.length) {
            // 本地选手库（身份库）：每个成员带自己的游戏ID列表；归并组内共享的ID只算一次。
            members.forEach(member => {
                const clean = String(member?.name || '').trim();
                if (!clean) return;
                names.add(clean);
                (Array.isArray(member.ids) ? member.ids : []).forEach(id => {
                    const v = String(id || '').trim().toLowerCase();
                    if (v) ids.add(v);
                });
            });
        }
        const collect = (db) => {
            Object.keys(db).forEach(name => {
                const clean = String(name || '').trim();
                if (!clean) return;
                names.add(clean);
                const list = Array.isArray(db[name]) ? db[name] : [];
                list.forEach(id => {
                    const v = String(id || '').trim().toLowerCase();
                    if (v) ids.add(v);
                });
            });
        };
        if (!members.length) collect(saved);
        collect(session);
        rdLibStatsCache = { saved: source, sessionSig, result: { players: names.size, ids: ids.size } };
        return rdLibStatsCache.result;
    }

    function rdUpdateStatusbar() {
        const algo = document.getElementById('death-algo-select');
        const algoText = document.getElementById('rd-sb-algo');
        if (algo && algoText) {
            const option = algo.options[algo.selectedIndex];
            algoText.textContent = `死亡X：${option ? option.text : '-'}`;
        }
        const lib = document.getElementById('rd-sb-lib');
        if (lib) {
            const stats = rdLibraryStats();
            lib.textContent = `选手库：${stats.players.toLocaleString()} 人 · ${stats.ids.toLocaleString()} 个游戏ID`;
            lib.title = `本地选手库共 ${stats.players} 名选手，绑定 ${stats.ids} 个游戏ID（去重）`;
        }
        const cloud = document.getElementById('rd-sb-cloud');
        const cloudStatus = document.getElementById('broadcaster-cloud-status');
        if (cloud && cloudStatus) cloud.textContent = `云端：${cloudStatus.textContent.trim() || '-'}`;
    }

    function rdUpdateAvatars() {
        document.querySelectorAll('#broadcaster-list .broadcaster-card:not(.bm-card)').forEach(card => {
            const name = card.querySelector('.broadcaster-card-name')?.textContent.trim() || '?';
            const first = Array.from(name)[0] || '?';
            let av = card.querySelector(':scope > .rd-av');
            if (!av) {
                av = document.createElement('span');
                av.className = 'rd-av';
                av.setAttribute('aria-hidden', 'true');
                card.prepend(av);
            }
            if (av.textContent !== first) av.textContent = first;
            let hash = 0;
            for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
            av.style.background = card.classList.contains('online') ? RD_AVATAR_COLORS[hash % RD_AVATAR_COLORS.length] : '#64748b';
        });
    }

    function rdLuminance(color) {
        const probe = document.createElement('span');
        probe.style.color = color;
        probe.style.display = 'none';
        document.body.appendChild(probe);
        const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || [0, 0, 0];
        probe.remove();
        const [r, g, b] = rgb.slice(0, 3).map(Number);
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }

    function rdUpdateContrast() {
        const root = document.documentElement;
        if (!RD_LIGHT_THEMES.has(root.dataset.theme)) {
            if (rdContrastKey) {
                root.classList.remove('rd-fix-name', 'rd-fix-stat', 'rd-fix-header');
                rdContrastKey = '';
            }
            return;
        }
        const styles = getComputedStyle(root);
        const vars = {
            'rd-fix-name': styles.getPropertyValue('--sb-player-name-color').trim(),
            'rd-fix-stat': styles.getPropertyValue('--sb-stat-number-color').trim(),
            'rd-fix-header': styles.getPropertyValue('--sb-header-color').trim()
        };
        const key = JSON.stringify(vars);
        if (key === rdContrastKey) return;
        rdContrastKey = key;
        Object.entries(vars).forEach(([cls, color]) => {
            root.classList.toggle(cls, !color || rdLuminance(color) > 0.62);
        });
    }

    function rdRefresh() {
        try {
            rdUpdateStatus();
            rdUpdateRows();
            rdUpdateFeed();
            rdUpdateStatusbar();
            rdUpdateAvatars();
            rdUpdateContrast();
        } catch (err) {
            console.warn('[UI重设计] 刷新失败', err);
        }
    }

    rdRefresh();
    setInterval(rdRefresh, RD_REFRESH_MS);
    document.addEventListener('input', () => setTimeout(rdRefresh, 0), true);
})();
