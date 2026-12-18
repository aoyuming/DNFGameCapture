#include "pch.h"
#include "resource.h"  // 👈 【关键修复】：告诉代码去这里找对话框的 ID
#include "DNFGameCaptureDlg.h" // 替换为你实际的工程头文件
#include "WebScoreDlg.h"
#include <WebView2EnvironmentOptions.h>

void WriteMatchLog(const CString& logLine);

namespace {
    // 参考图1的紧凑 CSS 视口尺寸。窗口外框会按当前系统边框自动反推。
    // 加宽：主界面「连杀」列占了 50 多 px，选手名要保证完整显示「90老王」，
    // 底部操作坞也不再被 @media(max-width:1140) 藏掉按钮。
    constexpr int kCompactClientWidth = 1240;
    constexpr int kExpandedClientWidth = 1450;
    constexpr int kReferenceClientHeight = 700;
    // The sync banner occupies 54 CSS px; leave 10 px of breathing room.
    constexpr int kRealtimeSyncExtraClientHeight = 64;
    constexpr int kAppearanceExtraClientHeight = 300;
    constexpr int kBroadcasterPreviewClientHeight = 760;
    constexpr int kPlayerIdentityClientHeight = 720;
    // 统一占屏比例基准：2560x1440 显示器下视觉倍率 1.25
    // （紧凑窗口 1550x875，占屏宽 60.5%、高 60.8%；展开日志 1813x875，占屏宽 70.8%、高 60.8%）。
    // 在任意分辨率（1080P/2K/4K 等）和任意 Windows DPI 缩放下，均保持相同的占屏比例。
    constexpr double kReferenceScreenWidth = 2560.0;
    constexpr double kReferenceScreenHeight = 1440.0;
    constexpr double kReferenceVisualScale = 1.25;
    constexpr COLORREF kWebViewBackgroundColor = RGB(20, 24, 30);
    constexpr UINT kWebViewLoadingControlId = 0x7F01;
    constexpr UINT_PTR kWebViewRetryTimerId = 0x7F12;

    UINT GetWindowDpiValue(HWND hwnd, UINT dpiOverride = 0)
    {
        if (dpiOverride >= 48) return dpiOverride;
        UINT dpi = 96;
        HMODULE user32 = ::GetModuleHandleW(L"user32.dll");
        if (user32 && hwnd) {
            using GetDpiForWindowFn = UINT(WINAPI*)(HWND);
            auto getDpiForWindow = reinterpret_cast<GetDpiForWindowFn>(
                ::GetProcAddress(user32, "GetDpiForWindow"));
            if (getDpiForWindow) dpi = getDpiForWindow(hwnd);
        }
        if (dpi == 0) dpi = 96;
        return dpi;
    }

    double GetDpiScaleForWindow(HWND hwnd, UINT dpiOverride = 0)
    {
        return static_cast<double>(GetWindowDpiValue(hwnd, dpiOverride)) / 96.0;
    }

    bool GetMonitorMetricsForWindow(HWND hwnd, int& outMonW, int& outMonH, CRect* outWork = nullptr)
    {
        outMonW = 0;
        outMonH = 0;
        MONITORINFO mi = { sizeof(mi) };
        HMONITOR monitor = hwnd
            ? ::MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
            : ::MonitorFromPoint(POINT{ 0, 0 }, MONITOR_DEFAULTTOPRIMARY);
        if (!monitor || !::GetMonitorInfo(monitor, &mi)) return false;
        outMonW = mi.rcMonitor.right - mi.rcMonitor.left;
        outMonH = mi.rcMonitor.bottom - mi.rcMonitor.top;
        if (outWork) *outWork = CRect(mi.rcWork);
        return outMonW > 0 && outMonH > 0;
    }

    constexpr double kMinUserScaleMultiplier = 0.45;
    constexpr double kMaxUserScaleMultiplier = 2.00;

    CString GetWebWindowConfigIniPath()
    {
        wchar_t exePath[MAX_PATH] = {};
        const DWORD len = ::GetModuleFileNameW(nullptr, exePath, MAX_PATH);
        if (len == 0 || len >= MAX_PATH) return L"";
        CString dir(exePath);
        const int slash = dir.ReverseFind(L'\\');
        if (slash < 0) return L"";
        return dir.Left(slash + 1) + L"config.ini";
    }

    double GetBaseScreenVisualScaleForWindow(HWND hwnd)
    {
        double baseScale = kReferenceVisualScale;
        int monW = 0;
        int monH = 0;
        if (GetMonitorMetricsForWindow(hwnd, monW, monH)) {
            const double screenScale = (std::min)(
                static_cast<double>(monW) / kReferenceScreenWidth,
                static_cast<double>(monH) / kReferenceScreenHeight);
            if (screenScale > 0.0) {
                baseScale = kReferenceVisualScale * screenScale;
            }
        }
        if (baseScale < 0.45) baseScale = 0.45;
        return baseScale;
    }

    double GetEffectiveVisualScaleForWindow(
        HWND hwnd,
        int refCssW,
        int refCssH,
        double userScaleMultiplier = 1.0)
    {
        double multiplier = userScaleMultiplier;
        if (multiplier < kMinUserScaleMultiplier) multiplier = kMinUserScaleMultiplier;
        if (multiplier > kMaxUserScaleMultiplier) multiplier = kMaxUserScaleMultiplier;

        double desired = GetBaseScreenVisualScaleForWindow(hwnd) * multiplier;
        int monW = 0;
        int monH = 0;
        CRect work;
        if (GetMonitorMetricsForWindow(hwnd, monW, monH, &work)) {
            if (hwnd && refCssW > 0 && refCssH > 0) {
                CRect windowRect, clientRect;
                ::GetWindowRect(hwnd, &windowRect);
                ::GetClientRect(hwnd, &clientRect);
                const int frameW = (std::max)(0, static_cast<int>(windowRect.Width() - clientRect.Width()));
                const int frameH = (std::max)(0, static_cast<int>(windowRect.Height() - clientRect.Height()));
                const int availW = (std::max)(640, static_cast<int>(work.Width() - 16 - frameW));
                const int availH = (std::max)(420, static_cast<int>(work.Height() - 16 - frameH));
                const double maxScaleW = static_cast<double>(availW) / static_cast<double>(refCssW);
                const double maxScaleH = static_cast<double>(availH) / static_cast<double>(refCssH);
                const double maxFit = (std::min)(maxScaleW, maxScaleH);
                if (maxFit > 0.0 && desired > maxFit) desired = maxFit;
            }
        }
        if (desired < 0.45) desired = 0.45;
        return desired;
    }

    double GetDpiNormalizedWebZoom(
        HWND hwnd,
        int refCssW,
        int refCssH,
        double userScaleMultiplier = 1.0,
        UINT dpiOverride = 0)
    {
        const double dpiScale = GetDpiScaleForWindow(hwnd, dpiOverride);
        const double visualScale = GetEffectiveVisualScaleForWindow(
            hwnd, refCssW, refCssH, userScaleMultiplier);
        double zoom = visualScale / dpiScale;
        if (zoom < 0.35) zoom = 0.35;
        if (zoom > 3.00) zoom = 3.00;
        return zoom;
    }

    int ScaleCssSizeToNativePixels(int cssSize, double visualScale)
    {
        return static_cast<int>(cssSize * visualScale + 0.5);
    }
}

IMPLEMENT_DYNAMIC(CWebScoreDlg, CDialogEx)

CWebScoreDlg::CWebScoreDlg(CWnd* pParent /*=nullptr*/)
	: CDialogEx(IDD_WEB_SCORE_DIALOG, pParent)
{
}

CWebScoreDlg::~CWebScoreDlg()
{
}

void CWebScoreDlg::DoDataExchange(CDataExchange* pDX)
{
	CDialogEx::DoDataExchange(pDX);
}

BEGIN_MESSAGE_MAP(CWebScoreDlg, CDialogEx)
	ON_WM_SIZE()
    ON_WM_GETMINMAXINFO()
    ON_WM_SHOWWINDOW()
    ON_WM_TIMER()
    ON_WM_ERASEBKGND()
    ON_WM_CTLCOLOR()
    ON_MESSAGE(WM_DPICHANGED, &CWebScoreDlg::OnDpiChanged)
    ON_MESSAGE(WM_DISPLAYCHANGE, &CWebScoreDlg::OnDisplayChange)
    ON_MESSAGE(WM_EXITSIZEMOVE, &CWebScoreDlg::OnExitSizeMove)
    ON_WM_CLOSE() // 🚨 【新增】：绑定点 X 的消息
END_MESSAGE_MAP()


BOOL CWebScoreDlg::OnInitDialog()
{
    CDialogEx::OnInitDialog();

    m_webViewBackgroundBrush.CreateSolidBrush(kWebViewBackgroundColor);
    m_webViewLoadingFont.CreatePointFont(110, L"Microsoft YaHei");
    CRect loadingRect;
    GetClientRect(&loadingRect);
    m_webViewLoadingLabel.Create(
        L"正在加载计分界面...",
        WS_CHILD | SS_CENTER | SS_CENTERIMAGE,
        loadingRect,
        this,
        kWebViewLoadingControlId);
    m_webViewLoadingLabel.SetFont(&m_webViewLoadingFont);
    SetWebViewLoadingState(true, L"正在加载计分界面...");

    // 🚨 动态读取版本号并设置窗口标题
    CString title;
    title.Format(L"DNF点将工具 - v%s", CURRENT_VERSION);
    SetWindowText(title);

    // 去掉系统白色标题栏，但保留 WS_THICKFRAME + WM_NCCALCSIZE(0) 支持原生 8 方向自由拖拽缩放。
    LoadUserWindowScale();
    ApplyBorderlessWindowStyle();

    InitWebView2();
    ApplyFixedWindowHeight();

    return TRUE;
}

BOOL CWebScoreDlg::OnEraseBkgnd(CDC* pDC)
{
    if (!pDC) return TRUE;
    CRect rect;
    GetClientRect(&rect);
    pDC->FillSolidRect(&rect, kWebViewBackgroundColor);
    return TRUE;
}

HBRUSH CWebScoreDlg::OnCtlColor(CDC* pDC, CWnd* pWnd, UINT nCtlColor)
{
    HBRUSH brush = CDialogEx::OnCtlColor(pDC, pWnd, nCtlColor);
    if (pWnd && pWnd->GetSafeHwnd() == m_webViewLoadingLabel.GetSafeHwnd()) {
        pDC->SetTextColor(RGB(225, 230, 238));
        pDC->SetBkColor(kWebViewBackgroundColor);
        pDC->SetBkMode(OPAQUE);
        return static_cast<HBRUSH>(m_webViewBackgroundBrush.GetSafeHandle());
    }
    return brush;
}

void CWebScoreDlg::LayoutWebViewLoadingLabel(int cx, int cy)
{
    if (!m_webViewLoadingLabel.GetSafeHwnd()) return;
    // 失败/重试提示只占底部一小块，不能盖住已经绘制完成的计分板。
    const int labelWidth = (std::min)(520, (std::max)(240, cx - 24));
    const int labelHeight = (std::min)(32, (std::max)(24, cy - 12));
    const int left = (std::max)(12, (cx - labelWidth) / 2);
    const int top = (std::max)(8, cy - labelHeight - 10);
    m_webViewLoadingLabel.MoveWindow(left, top, labelWidth, labelHeight, FALSE);
    if (m_webViewLoadingLabel.IsWindowVisible()) {
        m_webViewLoadingLabel.SetWindowPos(
            &wndTop, left, top, labelWidth, labelHeight,
            SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

void CWebScoreDlg::SetWebViewLoadingState(bool loading, const wchar_t* message)
{
    if (!m_webViewLoadingLabel.GetSafeHwnd()) return;
    if (message && *message) m_webViewLoadingLabel.SetWindowText(message);
    m_webViewPageReady = !loading;
    if (loading) {
        const CString loadingText = message ? message : L"";
        const bool showLoadingMessage =
            loadingText.Find(L"失败") >= 0 ||
            loadingText.Find(L"重试") >= 0 ||
            loadingText.Find(L"错误") >= 0 ||
            loadingText.Find(L"请检查") >= 0;
        CRect rect;
        GetClientRect(&rect);
        LayoutWebViewLoadingLabel(rect.Width(), rect.Height());
        m_webViewLoadingLabel.ShowWindow(showLoadingMessage ? SW_SHOW : SW_HIDE);
        if (showLoadingMessage) m_webViewLoadingLabel.BringWindowToTop();
    }
    else {
        m_webViewLoadingLabel.ShowWindow(SW_HIDE);
    }
}

bool CWebScoreDlg::SwitchToWebViewRecoveryDataFolder(HRESULT result)
{
    if (result != HRESULT_FROM_WIN32(ERROR_BUSY) ||
        m_webViewUsingFallbackDataFolder) {
        return false;
    }

    wchar_t tempPath[MAX_PATH] = {};
    const DWORD length = ::GetTempPathW(static_cast<DWORD>(std::size(tempPath)), tempPath);
    if (length == 0 || length >= std::size(tempPath)) return false;

    CString folder(tempPath, static_cast<int>(length));
    folder.TrimRight(L"\\/");
    CString suffix;
    suffix.Format(L"\\DNFGameCapture-WebView2-%lu-%llu",
        static_cast<unsigned long>(::GetCurrentProcessId()),
        static_cast<unsigned long long>(::GetTickCount64()));
    folder += suffix;

    if (!::CreateDirectoryW(folder, nullptr) &&
        ::GetLastError() != ERROR_ALREADY_EXISTS) {
        return false;
    }

    m_webViewUserDataFolder = folder;
    m_webViewUsingFallbackDataFolder = true;
    WriteMatchLog(L"[WebView启动] 检测到用户数据目录忙（0x800700AA），切换备用目录：" + folder);
    return true;
}

void CWebScoreDlg::ScheduleWebViewRetry(const CString& reason)
{
    if (!m_hWnd || !::IsWindow(m_hWnd)) return;

    const UINT delayMs = (std::min)(5000u,
        500u + m_webViewInitAttempt * 500u);
    KillTimer(kWebViewRetryTimerId);
    m_webViewRetryScheduled = true;
    SetTimer(kWebViewRetryTimerId, delayMs, nullptr);

    CString line;
    line.Format(L"[WebView启动] %s；将在 %u ms 后重试，第 %u 次。",
        reason.GetString(), delayMs, m_webViewInitAttempt + 1);
    WriteMatchLog(line);
}

// ==========================================
// 🚨 窗口生命周期控制：彻底禁止 Web 窗口销毁，改为隐藏
// ==========================================
void CWebScoreDlg::OnClose() {
    ShowWindow(SW_HIDE); // 点 X 只是隐藏
}

void CWebScoreDlg::ApplyBorderlessWindowStyle()
{
    ModifyStyle(WS_CAPTION | WS_MAXIMIZEBOX | WS_BORDER | WS_DLGFRAME | WS_THICKFRAME,
        WS_POPUP | WS_MINIMIZEBOX | WS_SYSMENU, 0);
    ModifyStyleEx(WS_EX_DLGMODALFRAME | WS_EX_CLIENTEDGE | WS_EX_WINDOWEDGE | WS_EX_STATICEDGE,
        WS_EX_APPWINDOW, SWP_FRAMECHANGED);

    // Windows 11：无边框窗口也保留圆角（DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2）。
    HMODULE dwm = ::LoadLibraryW(L"dwmapi.dll");
    if (dwm) {
        using DwmSetWindowAttributeFn = HRESULT(WINAPI*)(HWND, DWORD, LPCVOID, DWORD);
        auto setAttribute = reinterpret_cast<DwmSetWindowAttributeFn>(
            ::GetProcAddress(dwm, "DwmSetWindowAttribute"));
        if (setAttribute) {
            const int cornerPreference = 2;
            setAttribute(GetSafeHwnd(), 33, &cornerPreference, sizeof(cornerPreference));
        }
        ::FreeLibrary(dwm);
    }
}

void CWebScoreDlg::LoadUserWindowScale()
{
    m_userScaleMultiplier = 1.0;
    const CString iniPath = GetWebWindowConfigIniPath();
    if (iniPath.IsEmpty()) return;
    wchar_t buf[64] = {};
    ::GetPrivateProfileStringW(L"WebWindow", L"ScaleMultiplier", L"1.0", buf, 64, iniPath);
    const double parsed = _wtof(buf);
    if (parsed >= kMinUserScaleMultiplier && parsed <= kMaxUserScaleMultiplier) {
        m_userScaleMultiplier = parsed;
    }
}

void CWebScoreDlg::SaveUserWindowScale() const
{
    const CString iniPath = GetWebWindowConfigIniPath();
    if (iniPath.IsEmpty()) return;
    CString val;
    val.Format(L"%.4f", m_userScaleMultiplier);
    ::WritePrivateProfileStringW(L"WebWindow", L"ScaleMultiplier", val, iniPath);
}

void CWebScoreDlg::ResetUserWindowScale()
{
    m_userResizing = false;
    m_resizeEdge = 0;
    m_userScaleMultiplier = 1.0;
    m_webZoomCalibrated = false;
    SaveUserWindowScale();
    if (m_initialWindowSizeApplied) {
        ApplyExpandedWindowSize();
    }
    ApplyDpiNormalizedZoom();
    WriteWebHostDiagnostics(L"双击顶栏恢复默认占屏比例");
}

void CWebScoreDlg::BeginUserWindowResize(int edge)
{
    if (!m_hWnd || IsZoomed() || edge == 0) return;
    ::GetCursorPos(&m_resizeStartCursor);
    GetWindowRect(&m_resizeStartRect);
    m_resizeEdge = edge;
    m_userResizing = true;
}

void CWebScoreDlg::UpdateUserWindowResize()
{
    if (!m_hWnd || !m_userResizing || m_resizeEdge == 0) return;

    POINT curPt = {};
    if (!::GetCursorPos(&curPt)) return;

    const int dx = curPt.x - m_resizeStartCursor.x;
    const int dy = curPt.y - m_resizeStartCursor.y;

    const int refCssW = (std::max)(1, GetReferenceClientWidth());
    const int refCssH = (std::max)(1, GetReferenceClientHeight());
    const double aspect = static_cast<double>(refCssW) / static_cast<double>(refCssH);

    int maxW = 3840;
    int maxH = 2160;
    int monW = 0;
    int monH = 0;
    CRect work;
    if (GetMonitorMetricsForWindow(m_hWnd, monW, monH, &work)) {
        maxW = (std::max)(600, static_cast<int>(work.Width() - 8));
        maxH = (std::max)(340, static_cast<int>(work.Height() - 8));
    }

    const double baseScale = GetBaseScreenVisualScaleForWindow(m_hWnd);
    int minW = (std::max)(600, static_cast<int>(refCssW * baseScale * kMinUserScaleMultiplier + 0.5));
    int minH = (std::max)(340, static_cast<int>(minW / aspect + 0.5));
    if (minW > maxW) minW = maxW;
    if (minH > maxH) minH = maxH;

    const int startW = (std::max)(1, static_cast<int>(m_resizeStartRect.Width()));
    const int startH = (std::max)(1, static_cast<int>(m_resizeStartRect.Height()));

    int rawW = startW;
    int rawH = startH;
    const bool leftEdge = (m_resizeEdge == WMSZ_LEFT || m_resizeEdge == WMSZ_TOPLEFT || m_resizeEdge == WMSZ_BOTTOMLEFT);
    const bool rightEdge = (m_resizeEdge == WMSZ_RIGHT || m_resizeEdge == WMSZ_TOPRIGHT || m_resizeEdge == WMSZ_BOTTOMRIGHT);
    const bool topEdge = (m_resizeEdge == WMSZ_TOP || m_resizeEdge == WMSZ_TOPLEFT || m_resizeEdge == WMSZ_TOPRIGHT);
    const bool bottomEdge = (m_resizeEdge == WMSZ_BOTTOM || m_resizeEdge == WMSZ_BOTTOMLEFT || m_resizeEdge == WMSZ_BOTTOMRIGHT);

    if (leftEdge) rawW = startW - dx;
    else if (rightEdge) rawW = startW + dx;

    if (topEdge) rawH = startH - dy;
    else if (bottomEdge) rawH = startH + dy;

    const bool heightDriven = (m_resizeEdge == WMSZ_TOP || m_resizeEdge == WMSZ_BOTTOM);
    const bool cornerDrag = (leftEdge || rightEdge) && (topEdge || bottomEdge);

    int targetW = startW;
    int targetH = startH;
    if (heightDriven) {
        targetH = (std::max)(minH, (std::min)(maxH, rawH));
        targetW = static_cast<int>(targetH * aspect + 0.5);
    }
    else if (cornerDrag) {
        const double deltaRatioW = fabs(static_cast<double>(rawW - startW)) / static_cast<double>(startW);
        const double deltaRatioH = fabs(static_cast<double>(rawH - startH)) / static_cast<double>(startH);
        if (deltaRatioH > deltaRatioW) {
            targetH = (std::max)(minH, (std::min)(maxH, rawH));
            targetW = static_cast<int>(targetH * aspect + 0.5);
        }
        else {
            targetW = (std::max)(minW, (std::min)(maxW, rawW));
            targetH = static_cast<int>(targetW / aspect + 0.5);
        }
    }
    else {
        targetW = (std::max)(minW, (std::min)(maxW, rawW));
        targetH = static_cast<int>(targetW / aspect + 0.5);
    }

    if (targetW > maxW) {
        targetW = maxW;
        targetH = static_cast<int>(targetW / aspect + 0.5);
    }
    if (targetH > maxH) {
        targetH = maxH;
        targetW = static_cast<int>(targetH * aspect + 0.5);
    }
    if (targetW < minW) {
        targetW = minW;
        targetH = static_cast<int>(targetW / aspect + 0.5);
    }
    if (targetH < minH) {
        targetH = minH;
        targetW = static_cast<int>(targetH * aspect + 0.5);
    }

    int newX = leftEdge ? (m_resizeStartRect.right - targetW) : m_resizeStartRect.left;
    int newY = topEdge ? (m_resizeStartRect.bottom - targetH) : m_resizeStartRect.top;

    CRect curRect;
    GetWindowRect(&curRect);
    if (abs(curRect.left - newX) < 1 && abs(curRect.top - newY) < 1 &&
        abs(curRect.Width() - targetW) < 1 && abs(curRect.Height() - targetH) < 1) {
        return;
    }

    SetWindowPos(nullptr, newX, newY, targetW, targetH, SWP_NOZORDER | SWP_NOACTIVATE);
}

void CWebScoreDlg::EndUserWindowResize()
{
    if (!m_userResizing) return;
    m_userResizing = false;
    m_resizeEdge = 0;

    CRect clientRect;
    GetClientRect(&clientRect);
    const int refCssW = (std::max)(1, GetReferenceClientWidth());
    const int refCssH = (std::max)(1, GetReferenceClientHeight());
    if (clientRect.Width() > 0 && clientRect.Height() > 0) {
        const double actualScale = (std::min)(
            static_cast<double>(clientRect.Width()) / static_cast<double>(refCssW),
            static_cast<double>(clientRect.Height()) / static_cast<double>(refCssH));
        const double baseScale = GetBaseScreenVisualScaleForWindow(m_hWnd);
        double newMultiplier = baseScale > 0.0 ? (actualScale / baseScale) : 1.0;
        if (newMultiplier < kMinUserScaleMultiplier) newMultiplier = kMinUserScaleMultiplier;
        if (newMultiplier > kMaxUserScaleMultiplier) newMultiplier = kMaxUserScaleMultiplier;
        m_userScaleMultiplier = newMultiplier;
        SaveUserWindowScale();
    }

    GetMonitorMetricsForWindow(m_hWnd, m_lastMonitorWidth, m_lastMonitorHeight);
    m_lastWindowDpi = GetWindowDpiValue(m_hWnd);
    m_webZoomCalibrated = false;
    ApplyDpiNormalizedZoom();
    WriteWebHostDiagnostics(L"用户手动调整窗口大小");
}

bool CWebScoreDlg::HandleWindowChromeMessage(const CString& json)
{
    if (json.Find(L"\"cmd_web_window_") < 0) return false;

    if (json.Find(L"\"cmd_web_window_drag\"") >= 0) {
        if (!IsZoomed()) {
            ::ReleaseCapture();
            SendMessage(WM_NCLBUTTONDOWN, HTCAPTION, 0);
        }
        return true;
    }
    if (json.Find(L"\"cmd_web_window_reset_size\"") >= 0) {
        ResetUserWindowScale();
        return true;
    }
    if (json.Find(L"\"cmd_web_window_resize_move\"") >= 0) {
        UpdateUserWindowResize();
        return true;
    }
    if (json.Find(L"\"cmd_web_window_resize_end\"") >= 0) {
        EndUserWindowResize();
        return true;
    }
    if (json.Find(L"\"cmd_web_window_resize_") >= 0) {
        int edge = 0;
        if (json.Find(L"\"cmd_web_window_resize_top_left\"") >= 0) edge = WMSZ_TOPLEFT;
        else if (json.Find(L"\"cmd_web_window_resize_top_right\"") >= 0) edge = WMSZ_TOPRIGHT;
        else if (json.Find(L"\"cmd_web_window_resize_bottom_left\"") >= 0) edge = WMSZ_BOTTOMLEFT;
        else if (json.Find(L"\"cmd_web_window_resize_bottom_right\"") >= 0) edge = WMSZ_BOTTOMRIGHT;
        else if (json.Find(L"\"cmd_web_window_resize_left\"") >= 0) edge = WMSZ_LEFT;
        else if (json.Find(L"\"cmd_web_window_resize_right\"") >= 0) edge = WMSZ_RIGHT;
        else if (json.Find(L"\"cmd_web_window_resize_top\"") >= 0) edge = WMSZ_TOP;
        else if (json.Find(L"\"cmd_web_window_resize_bottom\"") >= 0) edge = WMSZ_BOTTOM;

        if (edge != 0) {
            BeginUserWindowResize(edge);
        }
        return true;
    }
    if (json.Find(L"\"cmd_web_window_minimize\"") >= 0) {
        ShowWindow(SW_MINIMIZE);
        return true;
    }
    if (json.Find(L"\"cmd_web_window_close\"") >= 0) {
        OnClose();
        return true;
    }
    return false;
}

void CWebScoreDlg::OnShowWindow(BOOL bShow, UINT nStatus)
{
    CDialogEx::OnShowWindow(bShow, nStatus);
    if (!m_webviewController) return;

    m_webviewController->put_IsVisible(bShow ? TRUE : FALSE);
    if (bShow) {
        CRect bounds;
        GetClientRect(&bounds);
        m_webviewController->put_Bounds(bounds);
    }
}

void CWebScoreDlg::OnCancel() {
    ShowWindow(SW_HIDE); // 按 Esc 只是隐藏
}

void CWebScoreDlg::OnOK() {
    // 拦截回车键，什么都不做，防止意外关闭
}

void CWebScoreDlg::InitWebView2()
{
    if (!m_hWnd || !::IsWindow(m_hWnd) || m_webviewController ||
        m_webViewInitInFlight) {
        return;
    }

    m_webViewInitInFlight = true;
    ++m_webViewInitAttempt;
    m_webViewInitStartedAt = ::GetTickCount64();
    m_webViewControllerStartedAt = 0;

    // 不使用 WebView2 的系统默认用户数据目录，避免和 Edge 或其他
    // WebView2 进程争用同一个 profile，导致首次环境创建长时间等待。
    if (m_webViewUserDataFolder.IsEmpty()) {
        wchar_t tempPath[MAX_PATH] = {};
        const DWORD length = ::GetTempPathW(
            static_cast<DWORD>(std::size(tempPath)), tempPath);
        if (length > 0 && length < std::size(tempPath)) {
            CString folder(tempPath, static_cast<int>(length));
            folder.TrimRight(L"\\/");
            folder += L"\\DNFGameCapture-WebView2-Profile";
            if (::CreateDirectoryW(folder, nullptr) ||
                ::GetLastError() == ERROR_ALREADY_EXISTS) {
                m_webViewUserDataFolder = folder;
                WriteMatchLog(L"[WebView启动] 使用应用专用用户数据目录：" + folder);
            }
        }
    }

    LPCWSTR userDataFolder = m_webViewUserDataFolder.IsEmpty()
        ? nullptr : m_webViewUserDataFolder.GetString();
    const HRESULT environmentRequestResult =
        CreateCoreWebView2EnvironmentWithOptions(nullptr, userDataFolder, nullptr,
        Microsoft::WRL::Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
            [this](HRESULT result, ICoreWebView2Environment* env) -> HRESULT {

                // 🚨【关键修复 1】：拦截空指针和失败状态
                if (FAILED(result) || env == nullptr) {
                    m_webViewInitInFlight = false;
                    CString timing;
                    timing.Format(L"[WebView启动] 环境创建失败耗时=%llu ms。",
                        static_cast<unsigned long long>(::GetTickCount64() - m_webViewInitStartedAt));
                    WriteMatchLog(timing);
                    CString reason;
                    reason.Format(L"WebView2环境创建失败；hr=0x%08X。",
                        static_cast<unsigned int>(result));
                    const bool switchedToRecovery =
                        SwitchToWebViewRecoveryDataFolder(result);
                    WriteMatchLog(L"[WebView启动] " + reason);
                    CString failureMessage;
                    failureMessage.Format(L"计分界面正在重试（环境 0x%08X，备用目录%s）...",
                        static_cast<unsigned int>(result),
                        switchedToRecovery ? L"已切换" : L"未切换");
                    SetWebViewLoadingState(true, failureMessage.GetString());
                    ScheduleWebViewRetry(reason);
                    return S_OK;
                }

                m_webViewControllerStartedAt = ::GetTickCount64();
                CString environmentTiming;
                environmentTiming.Format(L"[WebView启动] 环境创建回调耗时=%llu ms。",
                    static_cast<unsigned long long>(m_webViewControllerStartedAt - m_webViewInitStartedAt));
                WriteMatchLog(environmentTiming);

                const HRESULT controllerRequestResult = env->CreateCoreWebView2Controller(m_hWnd,
                    Microsoft::WRL::Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                        [this](HRESULT result, ICoreWebView2Controller* controller) -> HRESULT {

                            // 🚨【关键修复 2】：控制器拦截
                            if (FAILED(result) || controller == nullptr) {
                                m_webViewInitInFlight = false;
                                CString reason;
                                reason.Format(L"WebView2控制器创建失败；hr=0x%08X。",
                                    static_cast<unsigned int>(result));
                                const bool switchedToRecovery =
                                    SwitchToWebViewRecoveryDataFolder(result);
                                WriteMatchLog(L"[WebView启动] " + reason);
                                CString failureMessage;
                                failureMessage.Format(L"计分界面正在重试（控制器 0x%08X，备用目录%s）...",
                                    static_cast<unsigned int>(result),
                                    switchedToRecovery ? L"已切换" : L"未切换");
                                SetWebViewLoadingState(true, failureMessage.GetString());
                                ScheduleWebViewRetry(reason);
                                return S_OK;
                            }

                            m_webviewController = controller;
                            m_webviewController->put_IsVisible(
                                ::IsWindowVisible(m_hWnd) ? TRUE : FALSE);
                            m_webview.Reset();
                            const HRESULT coreWebViewResult =
                                m_webviewController->get_CoreWebView2(&m_webview);
                            if (FAILED(coreWebViewResult) || !m_webview) {
                                m_webviewController.Reset();
                                m_webViewInitInFlight = false;
                                CString reason;
                                reason.Format(L"获取CoreWebView2接口失败；hr=0x%08X。",
                                    static_cast<unsigned int>(coreWebViewResult));
                                WriteMatchLog(L"[WebView启动] " + reason);
                                CString failureMessage;
                                failureMessage.Format(L"计分界面正在重试（接口 0x%08X）...",
                                    static_cast<unsigned int>(coreWebViewResult));
                                SetWebViewLoadingState(true, failureMessage.GetString());
                                ScheduleWebViewRetry(reason);
                                return S_OK;
                            }

                            m_webViewInitInFlight = false;
                            m_webViewRetryScheduled = false;
                            KillTimer(kWebViewRetryTimerId);
                            CString timing;
                            timing.Format(L"[WebView启动] 环境和控制器创建耗时=%llu ms。",
                                static_cast<unsigned long long>(::GetTickCount64() - m_webViewInitStartedAt));
                            WriteMatchLog(timing);
                            CString controllerTiming;
                            controllerTiming.Format(L"[WebView启动] 控制器创建回调耗时=%llu ms。",
                                static_cast<unsigned long long>(::GetTickCount64() - m_webViewControllerStartedAt));
                            WriteMatchLog(controllerTiming);

                            // 调整网页大小铺满窗口
                            CRect rect;
                            GetClientRect(&rect);
                            m_webviewController->put_Bounds(rect);
                            Microsoft::WRL::ComPtr<ICoreWebView2Controller2> controller2;
                            if (SUCCEEDED(m_webviewController.As(&controller2)) && controller2) {
                                const COREWEBVIEW2_COLOR backgroundColor = { 0xFF, 0x14, 0x18, 0x1E };
                                controller2->put_DefaultBackgroundColor(backgroundColor);
                            }
                            // WebView2 控制器是后创建的子窗口，再次置顶保证加载提示不会被覆盖。
                            if (!m_webViewPageReady) m_webViewLoadingLabel.BringWindowToTop();
                            ApplyDpiNormalizedZoom();
                            WriteWebHostDiagnostics(L"WebView2控制器已创建");

                            // 接收来自 JS 的 JSON 数据
                            EventRegistrationToken token;
                            m_webview->add_WebMessageReceived(Microsoft::WRL::Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                                [this](ICoreWebView2* webview, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {

                                    LPWSTR message;
                                    args->get_WebMessageAsJson(&message);

                                    if (HandleWindowChromeMessage(CString(message))) {
                                        CoTaskMemFree(message);
                                        return S_OK;
                                    }

                                    CString* pJsonStr = new CString(message);

                                    // 🚨 【核心修复 2】：使用全局绝对定位获取主窗口，绝不迷路！
                                    CWnd* pMainWnd = AfxGetMainWnd();
                                    if (pMainWnd != nullptr) {
                                        pMainWnd->PostMessage(WM_WEB_CMD_RECEIVED, 0, (LPARAM)pJsonStr);
                                    }
                                    else {
                                        // 如果连主窗口都找不到，弹窗报警，防止内存泄漏
                                        MessageBox(L"找不到主程序窗口，消息发送失败！", L"致命错误", MB_ICONERROR);
                                        delete pJsonStr;
                                    }

                                    CoTaskMemFree(message);
                                    return S_OK;
                                }).Get(), &token);

                            EventRegistrationToken navigationToken;
                            m_webview->add_NavigationCompleted(
                                Microsoft::WRL::Callback<ICoreWebView2NavigationCompletedEventHandler>(
                                    [this](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
                                        BOOL success = FALSE;
                                        COREWEBVIEW2_WEB_ERROR_STATUS webErrorStatus =
                                            COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                                        if (args) {
                                            args->get_IsSuccess(&success);
                                            args->get_WebErrorStatus(&webErrorStatus);
                                        }
                                        if (!success) {
                                            CString line;
                                            line.Format(L"[WebView启动] 本地页面导航失败，WebErrorStatus=%d，保留加载提示。",
                                                static_cast<int>(webErrorStatus));
                                            WriteMatchLog(line);
                                            CString failureMessage;
                                            failureMessage.Format(L"计分界面加载失败（WebView错误 %d），请检查 web前端 文件后重试。",
                                                static_cast<int>(webErrorStatus));
                                            SetWebViewLoadingState(true, failureMessage.GetString());
                                        }
                                        else {
                                            // 页面导航成功后即使前端握手稍晚或丢失，也不能让原生
                                            // 加载层永久盖住已经绘制出的计分界面。page_ready 仍会
                                            // 继续负责桥接确认和首帧状态同步。
                                            WriteMatchLog(L"[WebView启动] 本地页面导航成功，解除原生加载覆盖层，等待前端page_ready。");
                                            if (!m_webViewPageReady) {
                                                SetWebViewLoadingState(false);
                                            }
                                        }
                                        return S_OK;
                                    }).Get(), &navigationToken);

                            // 加载本地网页
                            wchar_t exePath[MAX_PATH];
                            GetModuleFileName(NULL, exePath, MAX_PATH);
                            CString pagePath = exePath;
                            pagePath = pagePath.Left(pagePath.ReverseFind(L'\\') + 1) + L"web前端\\index.html";
                            CString pageDir = pagePath.Left(pagePath.ReverseFind(L'\\'));
                            CString pageUri;
                            Microsoft::WRL::ComPtr<ICoreWebView2_3> webView3;
                            const HRESULT mappingQueryResult = m_webview.As(&webView3);
                            HRESULT mappingResult = E_NOINTERFACE;
                            if (SUCCEEDED(mappingQueryResult) && webView3) {
                                mappingResult = webView3->SetVirtualHostNameToFolderMapping(
                                    L"appassets.example", pageDir.GetString(),
                                    COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
                            }
                            if (SUCCEEDED(mappingResult)) {
                                pageUri = L"http://appassets.example/index.html";
                            }
                            else {
                                pageUri = L"file:///";
                                CString normalizedPagePath = pagePath;
                                normalizedPagePath.Replace(L'\\', L'/');
                                pageUri += normalizedPagePath;
                                CString mappingLog;
                                mappingLog.Format(L"[WebView启动] 虚拟主机映射失败；hr=0x%08X，回退file URI。",
                                    static_cast<unsigned int>(mappingResult));
                                WriteMatchLog(mappingLog);
                            }
                            pageUri += L"?appVersion=";
                            pageUri += CURRENT_VERSION;
                            WriteMatchLog(L"[WebView启动] 正在导航本地页面：" + pageUri);
                            const HRESULT navigateResult = m_webview->Navigate(pageUri.GetString());
                            if (FAILED(navigateResult)) {
                                CString line;
                                line.Format(L"[WebView启动] Navigate调用失败；hr=0x%08X；路径=%s。",
                                    static_cast<unsigned int>(navigateResult), pagePath.GetString());
                                WriteMatchLog(line);
                                SetWebViewLoadingState(true,
                                    L"计分界面启动失败，请关闭后重新打开。 ");
                            }

                            return S_OK;
                        }).Get());
                if (FAILED(controllerRequestResult)) {
                    m_webViewInitInFlight = false;
                    const bool switchedToRecovery =
                        SwitchToWebViewRecoveryDataFolder(controllerRequestResult);
                    CString reason;
                    reason.Format(L"请求创建WebView2控制器失败；hr=0x%08X。",
                        static_cast<unsigned int>(controllerRequestResult));
                    WriteMatchLog(L"[WebView启动] " + reason);
                    CString failureMessage;
                    failureMessage.Format(L"计分界面正在重试（控制器请求 0x%08X，备用目录%s）...",
                        static_cast<unsigned int>(controllerRequestResult),
                        switchedToRecovery ? L"已切换" : L"未切换");
                    SetWebViewLoadingState(true, failureMessage.GetString());
                    ScheduleWebViewRetry(reason);
                }
                return S_OK;
            }).Get());
    if (FAILED(environmentRequestResult)) {
        m_webViewInitInFlight = false;
        const bool switchedToRecovery =
            SwitchToWebViewRecoveryDataFolder(environmentRequestResult);
        CString reason;
        reason.Format(L"请求创建WebView2环境失败；hr=0x%08X。",
            static_cast<unsigned int>(environmentRequestResult));
        WriteMatchLog(L"[WebView启动] " + reason);
        CString failureMessage;
        failureMessage.Format(L"计分界面正在重试（环境请求 0x%08X，备用目录%s）...",
            static_cast<unsigned int>(environmentRequestResult),
            switchedToRecovery ? L"已切换" : L"未切换");
        SetWebViewLoadingState(true, failureMessage.GetString());
        ScheduleWebViewRetry(reason);
    }
}

void CWebScoreDlg::OnGetMinMaxInfo(MINMAXINFO* lpMMI)
{
    CDialogEx::OnGetMinMaxInfo(lpMMI);
    if (!lpMMI) return;
    lpMMI->ptMinTrackSize.x = 600;
    lpMMI->ptMinTrackSize.y = 340;

    int monW = 0;
    int monH = 0;
    CRect work;
    if (GetMonitorMetricsForWindow(m_hWnd, monW, monH, &work)) {
        lpMMI->ptMaxTrackSize.x = work.Width();
        lpMMI->ptMaxTrackSize.y = work.Height();
    }
}

// 窗口拉伸时，网页跟着等比缩放铺满窗口
void CWebScoreDlg::OnSize(UINT nType, int cx, int cy)
{
	CDialogEx::OnSize(nType, cx, cy);
	if (m_webviewController != nullptr) {
		CRect bounds(0, 0, cx, cy);
		m_webviewController->put_Bounds(bounds);
        if (cx > 0 && cy > 0) {
            if (m_userResizing) {
                const int refCssW = (std::max)(1, GetReferenceClientWidth());
                const int refCssH = (std::max)(1, GetReferenceClientHeight());
                const double liveScale = (std::min)(
                    static_cast<double>(cx) / static_cast<double>(refCssW),
                    static_cast<double>(cy) / static_cast<double>(refCssH));
                const double dpiScale = GetDpiScaleForWindow(m_hWnd, m_pendingDpiOverride);
                double liveZoom = liveScale / dpiScale;
                if (liveZoom < 0.35) liveZoom = 0.35;
                if (liveZoom > 3.00) liveZoom = 3.00;
                if (fabs(liveZoom - m_currentWebZoom) >= 0.004) {
                    m_currentWebZoom = liveZoom;
                    m_webviewController->put_ZoomFactor(m_currentWebZoom);
                }
            }
            else if (!m_webZoomCalibrated) {
                ApplyDpiNormalizedZoom();
            }
        }
	}
    LayoutWebViewLoadingLabel(cx, cy);
}

void CWebScoreDlg::OnTimer(UINT_PTR nIDEvent)
{
    if (nIDEvent == kWebViewRetryTimerId) {
        KillTimer(kWebViewRetryTimerId);
        m_webViewRetryScheduled = false;
        if (!m_webviewController && !m_webViewInitInFlight) {
            SetWebViewLoadingState(true, L"正在重新连接计分界面...");
            InitWebView2();
        }
        return;
    }

    CDialogEx::OnTimer(nIDEvent);
}

// 暴露给主窗口的方法：向网页发数据
bool CWebScoreDlg::SendStateToWeb(const CString& jsonStr)
{
	if (m_webview == nullptr) {
		const ULONGLONG now = ::GetTickCount64();
		if (m_lastWebMessageFailure != E_POINTER ||
		    now - m_lastWebMessageFailureTick >= 2000) {
			WriteMatchLog(L"[WebView桥] 消息未发送：WebView2 页面对象尚未创建。");
			m_lastWebMessageFailure = E_POINTER;
			m_lastWebMessageFailureTick = now;
		}
		return false;
	}

	HRESULT hr = m_webview->PostWebMessageAsJson(jsonStr.GetString());
	if (FAILED(hr)) {
		const ULONGLONG now = ::GetTickCount64();
		if (hr != m_lastWebMessageFailure ||
		    now - m_lastWebMessageFailureTick >= 2000) {
			CString line;
			line.Format(L"[WebView桥] PostWebMessageAsJson失败；hr=0x%08X；UTF-16长度=%d；窗口句柄=%p。",
				static_cast<unsigned int>(hr), jsonStr.GetLength(), m_hWnd);
			WriteMatchLog(line);
			m_lastWebMessageFailure = hr;
			m_lastWebMessageFailureTick = now;
		}
		return false;
	}
	else if (!m_webMessageSuccessLogged) {
		WriteMatchLog(L"[WebView桥] PostWebMessageAsJson首次发送成功。");
		m_webMessageSuccessLogged = true;
	}
	return true;
}

bool CWebScoreDlg::CopyWindowImageToClipboard(CString& errorMsg)
{
    errorMsg.Empty();

    HWND hwnd = GetSafeHwnd();
    if (!hwnd || !::IsWindow(hwnd) || !::IsWindowVisible(hwnd) || ::IsIconic(hwnd)) {
        errorMsg = L"截图复制失败，请确认 Web 计分窗口未最小化。";
        return false;
    }

    RECT rc = {};
    if (!::GetWindowRect(hwnd, &rc)) {
        errorMsg = L"截图复制失败：无法读取 Web 计分窗口位置。";
        return false;
    }

    int width = rc.right - rc.left;
    int height = rc.bottom - rc.top;
    if (width <= 0 || height <= 0) {
        errorMsg = L"截图复制失败：Web 计分窗口尺寸异常。";
        return false;
    }

    HDC hScreen = ::GetDC(NULL);
    if (!hScreen) {
        errorMsg = L"截图复制失败：无法获取屏幕画面。";
        return false;
    }

    HDC hMem = ::CreateCompatibleDC(hScreen);
    HBITMAP hBmp = hMem ? ::CreateCompatibleBitmap(hScreen, width, height) : NULL;
    if (!hMem || !hBmp) {
        if (hBmp) ::DeleteObject(hBmp);
        if (hMem) ::DeleteDC(hMem);
        ::ReleaseDC(NULL, hScreen);
        errorMsg = L"截图复制失败：无法创建截图缓冲区。";
        return false;
    }

    HGDIOBJ oldBmp = ::SelectObject(hMem, hBmp);
    BOOL copied = ::BitBlt(hMem, 0, 0, width, height, hScreen, rc.left, rc.top, SRCCOPY | CAPTUREBLT);
    ::SelectObject(hMem, oldBmp);
    ::DeleteDC(hMem);
    ::ReleaseDC(NULL, hScreen);

    if (!copied) {
        ::DeleteObject(hBmp);
        errorMsg = L"截图复制失败：无法抓取 Web 计分窗口画面。";
        return false;
    }

    if (!::OpenClipboard(hwnd)) {
        ::DeleteObject(hBmp);
        errorMsg = L"截图复制失败：系统剪贴板正被其他程序占用。";
        return false;
    }

    ::EmptyClipboard();
    if (!::SetClipboardData(CF_BITMAP, hBmp)) {
        ::CloseClipboard();
        ::DeleteObject(hBmp);
        errorMsg = L"截图复制失败：无法写入系统剪贴板。";
        return false;
    }

    ::CloseClipboard();
    return true;
}

void CWebScoreDlg::ResizeWindowToSize(int targetWindowW, int targetWindowH)
{
    if (!m_hWnd || targetWindowW <= 0 || targetWindowH <= 0) return;

    CRect windowRect;
    GetWindowRect(&windowRect);

    MONITORINFO mi = { sizeof(mi) };
    HMONITOR monitor = ::MonitorFromWindow(m_hWnd, MONITOR_DEFAULTTONEAREST);
    if (!::GetMonitorInfo(monitor, &mi)) return;

    CRect work(mi.rcWork);
    int maxWindowW = work.Width() - 24;
    int maxWindowH = work.Height() - 24;
    if (targetWindowW > maxWindowW) targetWindowW = maxWindowW;
    if (targetWindowH > maxWindowH) targetWindowH = maxWindowH;
    if (targetWindowW < 640) targetWindowW = 640;
    if (targetWindowH < 420) targetWindowH = 420;

    int newX = windowRect.left;
    if (newX + targetWindowW > work.right) newX = work.right - targetWindowW;
    if (newX < work.left) newX = work.left;

    int newY = windowRect.top;
    if (newY + targetWindowH > work.bottom) newY = work.bottom - targetWindowH;
    if (newY < work.top) newY = work.top;

    if (abs(windowRect.Width() - targetWindowW) < 2 && abs(windowRect.Height() - targetWindowH) < 2) {
        if (!m_webZoomCalibrated) ApplyDpiNormalizedZoom();
        return;
    }
    SetWindowPos(nullptr, newX, newY, targetWindowW, targetWindowH, SWP_NOZORDER | SWP_NOACTIVATE);
    if (!m_webZoomCalibrated) ApplyDpiNormalizedZoom();
}

void CWebScoreDlg::ResizeWindowForClientSize(int targetClientW, int targetClientH)
{
    if (!m_hWnd || targetClientW <= 0 || targetClientH <= 0) return;

    CRect windowRect;
    CRect clientRect;
    GetWindowRect(&windowRect);
    GetClientRect(&clientRect);

    const int frameW = max(0, windowRect.Width() - clientRect.Width());
    const int frameH = max(0, windowRect.Height() - clientRect.Height());
    ResizeWindowToSize(targetClientW + frameW, targetClientH + frameH);
}

void CWebScoreDlg::ApplyDpiNormalizedZoom()
{
    if (m_webviewController == nullptr) return;
    // 按屏幕分辨率与用户缩放倍率保持恒定占屏比例，并按当前系统 DPI 抵消缩放。
    m_currentWebZoom = GetDpiNormalizedWebZoom(
        m_hWnd, GetReferenceClientWidth(), GetReferenceClientHeight(),
        m_userScaleMultiplier, m_pendingDpiOverride);
    m_webviewController->put_ZoomFactor(m_currentWebZoom);
}

LRESULT CWebScoreDlg::OnDpiChanged(WPARAM wParam, LPARAM lParam)
{
    (void)lParam;
    m_pendingDpiOverride = static_cast<UINT>(HIWORD(wParam));
    m_webZoomCalibrated = false;
    if (m_initialWindowSizeApplied) {
        ApplyExpandedWindowSize();
    }
    ApplyDpiNormalizedZoom();
    WriteWebHostDiagnostics(L"显示器DPI变化重算缩放");
    m_pendingDpiOverride = 0;
    return 0;
}

LRESULT CWebScoreDlg::OnDisplayChange(WPARAM wParam, LPARAM lParam)
{
    (void)wParam;
    (void)lParam;
    m_webZoomCalibrated = false;
    if (m_initialWindowSizeApplied) {
        ApplyExpandedWindowSize();
    }
    ApplyDpiNormalizedZoom();
    WriteWebHostDiagnostics(L"显示器分辨率变化重算尺寸");
    return 0;
}

LRESULT CWebScoreDlg::OnExitSizeMove(WPARAM wParam, LPARAM lParam)
{
    (void)wParam;
    (void)lParam;
    if (!m_initialWindowSizeApplied) return 0;

    if (m_userResizing) {
        EndUserWindowResize();
        return 0;
    }

    int monW = 0;
    int monH = 0;
    GetMonitorMetricsForWindow(m_hWnd, monW, monH);
    const UINT currentDpi = GetWindowDpiValue(m_hWnd);
    if ((monW > 0 && monW != m_lastMonitorWidth) ||
        (monH > 0 && monH != m_lastMonitorHeight) ||
        (currentDpi != m_lastWindowDpi)) {
        m_webZoomCalibrated = false;
        ApplyExpandedWindowSize();
        ApplyDpiNormalizedZoom();
        WriteWebHostDiagnostics(L"跨屏拖动切换显示器重算比例");
    }
    return 0;
}

bool CWebScoreDlg::CalibrateZoomFromWebMetrics(int innerWidth, int innerHeight, const CString& reason)
{
    if (m_userResizing || m_webviewController == nullptr || innerWidth <= 0 || innerHeight <= 0) return false;

    const int referenceClientWidth = GetReferenceClientWidth();
    const int referenceClientHeight = GetReferenceClientHeight();

    double actualZoom = m_currentWebZoom > 0.0
        ? m_currentWebZoom
        : GetDpiNormalizedWebZoom(m_hWnd, referenceClientWidth, referenceClientHeight,
            m_userScaleMultiplier, m_pendingDpiOverride);
    double controllerZoom = 0.0;
    if (SUCCEEDED(m_webviewController->get_ZoomFactor(&controllerZoom)) && controllerZoom > 0.0) {
        actualZoom = controllerZoom;
    }

    const double widthRatio = static_cast<double>(innerWidth) /
        static_cast<double>(referenceClientWidth);
    const double heightRatio = static_cast<double>(innerHeight) / static_cast<double>(referenceClientHeight);
    double measuredRatio = widthRatio;
    if (heightRatio > 0.0 && heightRatio < measuredRatio) measuredRatio = heightRatio;
    if (measuredRatio <= 0.0) return false;

    double correctedZoom = actualZoom * measuredRatio;
    if (correctedZoom < 0.35) correctedZoom = 0.35;
    if (correctedZoom > 3.00) correctedZoom = 3.00;

    if (fabs(correctedZoom - actualZoom) < 0.015) return false;

    CString line;
    line.Format(L"[Web布局诊断][C++] 自动校正WebViewZoom：原因=%s；JS inner=%dx%d；目标CSS=%dx%d；原Zoom=%.3f；新Zoom=%.3f；说明=按前端实测视口反推，修正系统/兼容性DPI未被GetDpiForWindow捕获的额外缩放。",
        reason.GetString(),
        innerWidth, innerHeight,
        referenceClientWidth, referenceClientHeight,
        actualZoom, correctedZoom);
    WriteMatchLog(line);

    m_currentWebZoom = correctedZoom;
    m_webZoomCalibrated = true;
    m_webviewController->put_ZoomFactor(correctedZoom);
    return true;
}

void CWebScoreDlg::WriteWebHostDiagnostics(const CString& reason)
{
    if (!m_hWnd) return;

    wchar_t exePath[MAX_PATH] = {};
    GetModuleFileName(NULL, exePath, MAX_PATH);

    CRect clientRect;
    CRect windowRect;
    GetClientRect(&clientRect);
    GetWindowRect(&windowRect);

    int monW = 0;
    int monH = 0;
    GetMonitorMetricsForWindow(m_hWnd, monW, monH);
    const double ratioW = monW > 0 ? (100.0 * windowRect.Width() / static_cast<double>(monW)) : 0.0;
    const double ratioH = monH > 0 ? (100.0 * windowRect.Height() / static_cast<double>(monH)) : 0.0;

    const double effectiveScale = GetEffectiveVisualScale();
    double zoom = GetDpiNormalizedWebZoom(
        m_hWnd, GetReferenceClientWidth(), GetReferenceClientHeight(),
        m_userScaleMultiplier, m_pendingDpiOverride);
    if (m_webviewController != nullptr) {
        double actualZoom = 0.0;
        if (SUCCEEDED(m_webviewController->get_ZoomFactor(&actualZoom)) && actualZoom > 0.0) {
            zoom = actualZoom;
        }
    }

    CString line;
    line.Format(L"[Web布局诊断][C++] 原因=%s；exe版本=%s；exe路径=%s；显示器=%dx%d；窗口=%dx%d(占屏=%.1f%%x%.1f%%)；client=%dx%d；DPI缩放=%.3f；WebViewZoom=%.3f；布局期望CSS=%dx%d；用户倍率=%.3f；目标视觉缩放=%.3f。",
        reason.GetString(),
        CURRENT_VERSION,
        exePath,
        monW, monH,
        windowRect.Width(), windowRect.Height(),
        ratioW, ratioH,
        clientRect.Width(), clientRect.Height(),
        GetDpiScaleForWindow(m_hWnd, m_pendingDpiOverride),
        zoom,
        GetReferenceClientWidth(), GetReferenceClientHeight(),
        m_userScaleMultiplier,
        effectiveScale);
    WriteMatchLog(line);
}

void CWebScoreDlg::ApplyFixedWindowHeight()
{
    CRect windowRect;
    GetWindowRect(&windowRect);
    if (m_baseWindowWidth <= 0 || m_baseWindowHeight <= 0) {
        m_baseWindowWidth = windowRect.Width();
        m_baseWindowHeight = windowRect.Height();
    }

    if (m_initialWindowSizeApplied) return;
    m_initialWindowSizeApplied = true;

    // 窗口按目标视觉基准缩放一次即可；WebView2 Zoom 已经负责抵消系统 DPI。
    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(L"固定Web窗口尺寸已应用");
}

void CWebScoreDlg::ApplyExpandedWindowSize()
{
    const int targetClientHeight = GetReferenceClientHeight();

    GetMonitorMetricsForWindow(m_hWnd, m_lastMonitorWidth, m_lastMonitorHeight);
    m_lastWindowDpi = GetWindowDpiValue(m_hWnd, m_pendingDpiOverride);

    const double effectiveScale = GetEffectiveVisualScale();
    ResizeWindowForClientSize(
        ScaleCssSizeToNativePixels(GetReferenceClientWidth(), effectiveScale),
        ScaleCssSizeToNativePixels(targetClientHeight, effectiveScale));
    ApplyDpiNormalizedZoom();
}

double CWebScoreDlg::GetEffectiveVisualScale() const
{
    return GetEffectiveVisualScaleForWindow(
        m_hWnd, GetReferenceClientWidth(), GetReferenceClientHeight(), m_userScaleMultiplier);
}

int CWebScoreDlg::GetReferenceClientWidth() const
{
    const int baseWidth = m_consolePanelExpanded ? kExpandedClientWidth : kCompactClientWidth;
    return baseWidth + m_broadcasterSidebarExtraWidth;
}

int CWebScoreDlg::GetReferenceClientHeight() const
{
    int targetClientHeight = m_aliasPopoverExpanded ? max(680, kReferenceClientHeight) : kReferenceClientHeight;
    if (m_appearanceExpanded) {
        targetClientHeight = max(targetClientHeight,
            kReferenceClientHeight + kAppearanceExtraClientHeight);
    }
    if (m_broadcasterPreviewExpanded) {
        targetClientHeight = max(targetClientHeight, kBroadcasterPreviewClientHeight);
    }
    if (m_playerIdentityExpanded) {
        targetClientHeight = max(targetClientHeight, kPlayerIdentityClientHeight);
    }

    // Add after panel sizing so opening/closing a panel cannot lose banner space.
    if (m_realtimeSyncExpanded) {
        targetClientHeight += kRealtimeSyncExtraClientHeight;
    }
    return targetClientHeight;
}

void CWebScoreDlg::SetAppearancePanelExpanded(bool expanded)
{
    if (m_appearanceExpanded == expanded) return;
    m_appearanceExpanded = expanded;

    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(m_appearanceExpanded ? L"外观面板打开扩高" : L"外观面板关闭还原");
}

void CWebScoreDlg::SetBroadcasterPreviewExpanded(bool expanded)
{
    if (m_broadcasterPreviewExpanded == expanded) return;
    m_broadcasterPreviewExpanded = expanded;

    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(m_broadcasterPreviewExpanded ?
        L"主播预览打开扩高" : L"主播预览关闭还原");
}

void CWebScoreDlg::SetConsolePanelExpanded(bool expanded)
{
    if (m_consolePanelExpanded == expanded) return;
    m_consolePanelExpanded = expanded;

    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(m_consolePanelExpanded ?
        L"C++日志面板打开扩宽" : L"C++日志面板关闭还原");
}

void CWebScoreDlg::SetPlayerIdentityPanelExpanded(bool expanded)
{
    if (m_playerIdentityExpanded == expanded) return;
    m_playerIdentityExpanded = expanded;

    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(m_playerIdentityExpanded ?
        L"选手身份面板打开扩高" : L"选手身份面板关闭还原");
}

void CWebScoreDlg::SetAliasPopoverExpanded(bool expanded)
{
    if (m_aliasPopoverExpanded == expanded) return;
    m_aliasPopoverExpanded = expanded;
    ApplyExpandedWindowSize();
}

void CWebScoreDlg::SetRealtimeSyncExpanded(bool expanded)
{
    if (m_realtimeSyncExpanded == expanded) return;
    m_realtimeSyncExpanded = expanded;
    ApplyExpandedWindowSize();
    WriteWebHostDiagnostics(expanded ?
        L"实时同步提示显示扩高" : L"实时同步提示隐藏还原");
}

void CWebScoreDlg::SetBroadcasterSidebarExtraWidth(int extraWidth)
{
    const int clamped = max(0, min(160, extraWidth));
    if (m_broadcasterSidebarExtraWidth == clamped) return;
    m_broadcasterSidebarExtraWidth = clamped;
    if (!m_userResizing) {
        ApplyExpandedWindowSize();
    }
    CString reason;
    reason.Format(L"主播同步图谱动态扩宽(+%dpx)", clamped);
    WriteWebHostDiagnostics(reason);
}
