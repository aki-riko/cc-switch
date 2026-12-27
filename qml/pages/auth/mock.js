.pragma library

// Auth（授权中心）页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// 命令与入参逐字核对自上游 src/lib/api/auth.ts：
//   auth_get_status          { authProvider }                     → ManagedAuthStatus
//   auth_set_default_account { authProvider, accountId }           → void
//   auth_remove_account      { authProvider, accountId }           → void
//   auth_logout              { authProvider }                      → void
// （键名是 camelCase 的 authProvider/accountId，不是 provider/id——原文如此。）
// ManagedAuthAccount（auth.ts:30）：
//   { id, provider, login, avatar_url, authenticated_at, is_default,
//     github_domain, requires_reauth, reauth_required?, plan?, ... }
// ManagedAuthStatus：{ provider, authenticated, default_account_id, accounts[] }
// 登录流程（auth_start_login/poll/cancel，返回 device_code/user_code/verification_uri）
// 本轮不做 UI；backend 也未注册这组命令（grep host/mod.rs 无命中）。

var _mockReady = false;

var _status = {
    codex_oauth: {
        provider: "codex_oauth",
        authenticated: true,
        default_account_id: "acc-codex-1",
        accounts: [
            { id: "acc-codex-1", provider: "codex_oauth", login: "alice@example.com",
              avatar_url: null, authenticated_at: 1735484400000, is_default: true,
              github_domain: "", requires_reauth: false },
            { id: "acc-codex-2", provider: "codex_oauth", login: "bob@work.dev",
              avatar_url: null, authenticated_at: 1735311600000, is_default: false,
              github_domain: "", requires_reauth: true }
        ]
    },
    claude_official: {
        provider: "claude_official",
        authenticated: true,
        default_account_id: "acc-claude-1",
        accounts: [
            { id: "acc-claude-1", provider: "claude_official", login: "carol@example.com",
              avatar_url: null, authenticated_at: 1735398000000, is_default: true,
              github_domain: "", requires_reauth: false, plan: "max",
              rate_limit_tier: "default_claude_max_20x" }
        ]
    },
    github_copilot: {
        provider: "github_copilot",
        authenticated: false,
        default_account_id: null,
        accounts: []
    },
    // 其余 provider 未列入 fixtures：auth_get_status 对未知 provider 抛错（页面显示错误态）
};

function installMock(Api) {
    if (_mockReady) return;
    _mockReady = true;

    function statusFor(args) {
        var s = _status[args.authProvider];
        if (!s) throw new Error("未支持的授权平台: " + args.authProvider);
        return JSON.parse(JSON.stringify(s));
    }

    Api.registerMock("auth_get_status", statusFor);

    Api.registerMock("auth_set_default_account", function (args) {
        var s = _status[args.authProvider];
        if (!s) throw new Error("未支持的授权平台: " + args.authProvider);
        for (var i = 0; i < s.accounts.length; ++i) {
            s.accounts[i].is_default = (s.accounts[i].id === args.accountId);
            if (s.accounts[i].is_default) s.default_account_id = args.accountId;
        }
        return undefined;
    });

    Api.registerMock("auth_remove_account", function (args) {
        var s = _status[args.authProvider];
        if (!s) throw new Error("未支持的授权平台: " + args.authProvider);
        s.accounts = s.accounts.filter(function (a) { return a.id !== args.accountId; });
        if (s.default_account_id === args.accountId) {
            s.default_account_id = s.accounts.length ? s.accounts[0].id : null;
            if (s.accounts.length) s.accounts[0].is_default = true;
        }
        s.authenticated = s.accounts.length > 0;
        return undefined;
    });

    _extendMock(Api);

    // get_claude_login_switch（无参数）→ ClaudeLoginSwitchStatus
    // （上游 lib/api/auth.ts:371-379）。fixtures：WSL 受阻形态供验收可见。
    Api.registerMock("get_claude_login_switch", function () {
        return { active: false, blocked: "wsl", live: "carol@example.com" };
    });

    Api.registerMock("auth_logout", function (args) {
        var s = _status[args.authProvider];
        if (!s) throw new Error("未支持的授权平台: " + args.authProvider);
        s.accounts = [];
        s.default_account_id = null;
        s.authenticated = false;
        return undefined;
    });
}

function ensureRegistered(Api) {
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}
// ==================== Phase 5：登录流程 ====================
// 命令与入参逐字核对自上游 src/lib/api/auth.ts：
//   auth_start_login     { authProvider, githubDomain: string|null,
//                          targetAccountId: string|null, loginMethod?: string }
//     → ManagedAuthDeviceCodeResponse { provider, device_code, user_code,
//        verification_uri, expires_in, interval, browser_opened?, login_surface? }
//   auth_poll_for_account { authProvider, deviceCode, githubDomain: string|null }
//     → ManagedAuthAccount | null（null=仍在等待）
//   auth_cancel_login     { authProvider, deviceCode } → boolean
// mock 行为：start 返回 device code；poll 在启动后约 6 秒返回新账号（模拟浏览器授权），
// 其间返回 null；cancel 清除进行中的流程并使后续 poll 返回 null。
var _flow = null; // { authProvider, deviceCode, startedAt, cancelled }

// V1.3 D 批：agy 登录形态分流测试用。上游 AgyOAuthSection.tsx:204/332-350 按
// backend 回回的 login_surface 决定「重新打开」按钮打桌面端还是终端；ACP 流
// （login_surface==="acp" 或有 verification_uri）不给重开按钮。
// setLoginSurface("desktop"|"terminal"|"acp"|null) 切换下一轮 auth_start_login 的返回。
var _nextLoginSurface = null;
function setLoginSurface(value) { _nextLoginSurface = value; }

function _extendMock(Api) {
    Api.registerMock("auth_start_login", function (args) {
        var provider = args.authProvider;
        if (!_status[provider]) {
            // fixtures 里没有的 provider 给一个可登录的空壳（对齐上游任何平台都能发起登录）
            _status[provider] = { provider: provider, authenticated: false,
                                 default_account_id: null, accounts: [] };
        }
        if (_flow && !_flow.cancelled) throw new Error("已有进行中的登录流程，请先取消");
        _flow = { authProvider: provider,
                  deviceCode: "dc-" + Date.now().toString(36),
                  startedAt: Date.now(), cancelled: false };
        return {
            provider: provider,
            device_code: _flow.deviceCode,
            user_code: "ABCD-1234",
            verification_uri: "https://example.com/device",
            expires_in: 300,
            interval: 5,
            browser_opened: true,
            // V1.3 D 批测试钩子：置 null 表示不携带该键（其余平台原状）
            login_surface: _nextLoginSurface
        };
    });

    Api.registerMock("auth_poll_for_account", function (args) {
        if (!_flow || _flow.cancelled || _flow.deviceCode !== args.deviceCode)
            return null; // 无进行中流程/已取消 → 上游语义：继续轮询拿不到账号
        if (Date.now() - _flow.startedAt < 6000) return null; // 模拟等待授权
        // 授权完成：收录一个新账号（形状照 ManagedAuthAccount）
        var s = _status[_flow.authProvider];
        var account = {
            id: "acc-new-" + Date.now().toString(36),
            provider: _flow.authProvider,
            login: "new-user@example.com",
            avatar_url: null,
            authenticated_at: Date.now(),
            is_default: s.accounts.length === 0,
            github_domain: "",
            requires_reauth: false
        };
        s.accounts.push(account);
        if (account.is_default) s.default_account_id = account.id;
        s.authenticated = true;
        _flow = null;
        return account;
    });

    Api.registerMock("auth_cancel_login", function (args) {
        if (_flow && _flow.deviceCode === args.deviceCode) _flow.cancelled = true;
        return true;
    });

    // ---- V1.3 D 批：三条「打开外部程序」命令 ----
    // workbuddy_account_open_app {edition}（auth.ts:239-244；edition null → 当前版本，
    //   backend host/mod.rs:1420-1429）。返回 void（上游 Promise<void>）。
    // agy_account_open_desktop（auth.ts:154-156）、
    // codebuddy_account_open_login_terminal（auth.ts:318-321）均无参、返回 void。
    // 失败态由 setOpenAppError 切换（模拟宿主不支持：backend host_open_* 回调缺失时
    // 报「宿主能力未注入」一类文案）。调用记录供冒烟断言参数形状。
    Api.registerMock("workbuddy_account_open_app", function (args) {
        if (args && args.edition !== undefined && args.edition !== null
            && args.edition !== "cn" && args.edition !== "global" && args.edition !== "ai")
            throw new Error("无效的 WorkBuddy 版本: " + args.edition);
        if (_openAppError !== "") throw new Error(_openAppError);
        _openAppCalls.push({ cmd: "workbuddy_account_open_app",
                             edition: (args && args.edition !== undefined) ? args.edition : null });
        return null;
    });
    Api.registerMock("agy_account_open_desktop", function () {
        if (_openAppError !== "") throw new Error(_openAppError);
        _openAppCalls.push({ cmd: "agy_account_open_desktop", edition: null });
        return null;
    });
    Api.registerMock("codebuddy_account_open_login_terminal", function () {
        if (_openAppError !== "") throw new Error(_openAppError);
        _openAppCalls.push({ cmd: "codebuddy_account_open_login_terminal", edition: null });
        return null;
    });
}


// ==================== V1.3 D 批测试钩子 ====================
var _openAppError = "";
var _openAppCalls = [];

function setOpenAppError(message) { _openAppError = message || ""; }
function openAppCalls() { return _openAppCalls.slice(); }
function resetOpenAppCalls() { _openAppCalls.length = 0; }
