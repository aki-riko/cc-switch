.pragma library

// Apps 页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// 数据来源说明（核对自上游源码，非猜测）：
//   应用清单与能力位是前端静态数据——src/config/appSpecs.ts 的 APP_IDS/APP_SPECS
//   （shared/catalog/appSpecs.json 导出同一份，19 个 AppId）。
//   「在侧栏显示」开关读写 get_settings/save_settings 的 settings.visibleApps
//   （Record<AppId, boolean>，src/types.ts:341 VisibleApps；默认全 true，
//   appConfig.tsx DEFAULT_VISIBLE_APPS）。
//   上游 AppsPage 另调 get_claude_desktop_status/get_agy_desktop_status/
//   get_dsh_desktop_status/list_tool_installations 等——本轮 UI 不消费，
//   backend 也未全部注册，见 README「未做清单」。
//   本 mock 只覆盖 get_settings / save_settings 里本页触碰的字段。

var _mockReady = false;

// settings.visibleApps 缺省全 true（对齐上游 DEFAULT_VISIBLE_APPS）
var _apps = {
    claude: true, "claude-desktop": true, codex: true, gemini: true,
    grokbuild: true, opencode: true, openclaw: true, hermes: true,
    pi: true, mcode: true, kimi: true, dsh: true, agy: true,
    omp: true, copilot: true, workbuddy: true, codebuddy: true,
    zcode: true, qoder: true
};

function installMock(Api) {
    if (_mockReady) return;
    _mockReady = true;

    Api.registerMock("get_settings", function () {
        var va = {};
        for (var k in _apps) va[k] = _apps[k];
        return { visibleApps: va };
    });

    // ---- V1.3 H 批：桌面版接入状态＋CLI 首选 ----
    // get_config_status { app, workbuddyEdition? } → ConfigStatus{exists,path}
    // （config.rs:1413-1418；host/mod.rs:559）。is_desktop_app_installed
    // {app, workbuddyEdition?} → bool（commands/config.rs:171-186，只接受
    // workbuddy/zcode）。失败态注入见文末钩子区。
    Api.registerMock("get_config_status", function (args) {
        var app = args && args.app;
        if (typeof app !== "string" || app === "")
            throw new Error("get_config_status 缺参 app");
        if (_configStatusError !== "") throw new Error(_configStatusError);
        return { exists: _configExists[app] === true,
                 path: "~/.config/" + app };
    });
    Api.registerMock("is_desktop_app_installed", function (args) {
        var app = args && args.app;
        if (app !== "workbuddy" && app !== "zcode")
            throw new Error("is_desktop_app_installed 只接受 workbuddy/zcode，收到: " + app);
        if (_desktopInstalledError !== "") throw new Error(_desktopInstalledError);
        return _desktopInstalled[app] === true;
    });

    Api.registerMock("save_settings", function (args) {
        // 键名对齐上游 settings.ts saveSettings：{ settings }；返回 boolean
        var s = args && args.settings;
        if (!s || typeof s !== "object") throw new Error("参数解析失败: settings 必填");
        if (s.visibleApps) {
            for (var k in s.visibleApps) _apps[k] = !!s.visibleApps[k];
        }
        if (typeof s.qoderEdition === "string") _qoderEdition = s.qoderEdition;
        return true;
    });

    // ---- V1.3 K 批：CLI 安装面板四条 ----
    // **键名一律 snake_case**：三个返回 struct 在 backend 都没有 rename_all
    // （misc.rs:2824-2832 ToolInstallationOverview / tool_discovery.rs:2982-2988
    // ToolInstallLocation / misc.rs:2902-2912 PreferredToolInstallation），序列化键
    // 就是 Rust 字段名原样。上游同名同形（settings.ts:507-524、:562-574）。
    Api.registerMock("list_tool_installations", function (args) {
        var tools = args && args.tools;
        if (!Array.isArray(tools))
            throw new Error("参数解析失败: tools 必填数组");
        if (_listInstallError !== "") throw new Error(_listInstallError);
        var out = [];
        for (var i = 0; i < tools.length; ++i) {
            var tool = String(tools[i]);
            var locations = _installLocations[tool];
            out.push({
                tool: tool,
                installs: locations ? locations.slice() : [],
                is_wsl: _wslTools[tool] === true
            });
        }
        return out;
    });

    Api.registerMock("get_preferred_tool_installation", function (args) {
        var tool = args && args.tool;
        if (typeof tool !== "string" || tool === "")
            throw new Error("参数解析失败: tool 必填");
        if (_getPreferredError !== "") throw new Error(_getPreferredError);
        return _policyFor(tool);
    });

    Api.registerMock("set_preferred_tool_installation", function (args) {
        var tool = args && args.tool;
        var path = (args && args.path !== undefined) ? args.path : null;
        var enabled = (args && args.enabled !== undefined) ? args.enabled : null;
        if (typeof tool !== "string" || tool === "")
            throw new Error("参数解析失败: tool 必填");
        if (_setPreferredError !== "") throw new Error(_setPreferredError);
        return _applyPolicy(tool, path, enabled);
    });

    Api.registerMock("run_tool_lifecycle_action", function (args) {
        var tools = args && args.tools;
        var action = args && args.action;
        if (!Array.isArray(tools) || tools.length === 0)
            throw new Error("参数解析失败: tools 必填非空数组");
        if (action !== "install" && action !== "update" && action !== "uninstall")
            throw new Error("未知动作: " + action);
        if (_lifecycleError !== "") throw new Error(_lifecycleError);
        // 本 mock 只回 resolve（命令返回 ()，成败全由 reject 表达）；进度事件由
        // 页面侧钩子 pushLifecycleProgress 手工推，不在这里模拟时序——冒烟要确定性。
        _lastAction = { tools: tools.slice(), action: action,
                        uninstallPlan: (args && args.uninstallPlan) || null };
        return null;
    });

    // ---- K2 返工②：probe_tool_installations（升级判定现取）----
    // 记录每次调用的完整参数（验证 {tools:[tool], includeLatest:true} 且 false/
    // undefined 键不传——settings.ts:416-421 的展开规则）。返回形状与
    // get_tool_installation_reports 同为 ToolInstallationReport[]；_reports[tool]
    // 复用同一 fixture，null ⇒ 抛错（probe 失败降级场景）。
    Api.registerMock("probe_tool_installations", function (args) {
        var a = args || {};
        _probeCalls.push(JSON.parse(JSON.stringify(a)));
        var tools = Array.isArray(a.tools) ? a.tools : [];
        if (_probeError !== "") throw new Error(_probeError);
        var out = [];
        for (var i = 0; i < tools.length; ++i) {
            var t = String(tools[i]);
            var r = (_reports[t] !== undefined) ? _reports[t] : [makeReport(t)];
            if (r === null) throw new Error("探测失败：" + t);
            for (var j = 0; j < r.length; ++j)
                out.push(JSON.parse(JSON.stringify(r[j])));
        }
        return out;
    });

    // ---- V1.3 追加批：agy / dsh 桌面版状态（均无参）----
    // 返回形状照 backend services/desktop_app DesktopAppStatus
    // {supported, installed, running, displayName?}（displayName Option＋
    // skip_serializing_if ⇒ 未设不放键）。fixture 未设 ⇒ 抛错（＝查询失败，
    // 页面按未安装处理不弹错）。
    Api.registerMock("get_agy_desktop_status", function () {
        _companionStatusCalls.push("agy");
        if (_companionStatusError.agy !== "") throw new Error(_companionStatusError.agy);
        var v = _companionStatus.agy;
        if (v === undefined) throw new Error("agy 桌面状态查询失败");
        return JSON.parse(JSON.stringify(v));
    });

    Api.registerMock("get_dsh_desktop_status", function () {
        _companionStatusCalls.push("dsh");
        if (_companionStatusError.dsh !== "") throw new Error(_companionStatusError.dsh);
        var v = _companionStatus.dsh;
        if (v === undefined) throw new Error("dsh 桌面状态查询失败");
        return JSON.parse(JSON.stringify(v));
    });
}

function ensureRegistered(Api) {
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
    // K2 四条（v0955 修复：原先散在模块顶层引用全局 Api，加载即炸——现经此入口注入）
    try { _registerToolVersions(Api); } catch (e) { /* 同上 */ }
    try { _registerToolUpdates(Api); } catch (e) { /* 同上 */ }
    try { _registerUninstallCandidates(Api); } catch (e) { /* 同上 */ }
    try { _registerToolReports(Api); } catch (e) { /* 同上 */ }
    // K2：包一层记录 plan（后注册覆盖先注册，故放在 installMock 之后）
    try { _wrapForPlanRecording(); } catch (e) { /* 同上 */ }
}

// ==================== V1.3 H 批测试钩子 ====================
// 桌面状态 fixture：默认 zcode 已装、workbuddy 配置文件在但本体没装
// （验证 installed ＝ connected || appFound 的两种组合）。
var _configExists = { workbuddy: true, zcode: true };
var _desktopInstalled = { workbuddy: false, zcode: true };
var _configStatusError = "";
var _desktopInstalledError = "";
// V1.3 追加批：agy/dsh 桌面状态 fixtures（声明先于 installMock 读取点，
// 「used before declaration」惯例同 providers/mock.js:130 注释）。
var _companionStatus = {
    agy: { supported: true, installed: true, running: false },
    dsh: { supported: true, installed: false, running: false },
};
var _companionStatusError = { agy: "", dsh: "" };
var _companionStatusCalls = [];

function setConfigStatusError(message) { _configStatusError = message || ""; }
function setDesktopInstalledError(message) { _desktopInstalledError = message || ""; }
function setDesktopInstalled(app, value) { _desktopInstalled[app] = !!value; }
function setConfigExists(app, value) { _configExists[app] = !!value; }

// ==================== V1.3 K 批：CLI 安装面板 fixture ====================
// list_tool_installations 的返回（键名 snake_case，见上方注册处的出处注释）。
// fixture 刻意造出三种真实情形，覆盖面板的全部分支：
//   claude   —— 两处安装（npm ＋ 原生），其中 npm 那处被禁用 ⇒ 「默认」胶囊、
//              「已禁用」Pill、「启用 CLI」按钮都出现在同一个工具上；
//   codex    —— 单处安装、无显式首选 ⇒ selection "automatic"，只画行不画下拉；
//   opencode —— WSL 工具 ⇒ get_preferred_tool_installation 根本不发（is_wsl 跳过）。
var _installLocations = {
    claude: [
        { path: "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd",
          source: "npm", is_path_default: true },
        { path: "C:\\Users\\dev\\.local\\bin\\claude.exe",
          source: "curl", is_path_default: false }
    ],
    codex: [
        { path: "/usr/local/bin/codex", source: "homebrew", is_path_default: true }
    ]
};
var _wslTools = { opencode: true };
// 每个工具的偏好状态：{ path, disabled_paths[] }；不存在即用空策略。
var _policies = {
    claude: { path: "", disabled_paths: ["C:\\Users\\dev\\.local\\bin\\claude.exe"] }
};
var _getPreferredError = "";
var _setPreferredError = "";
var _listInstallError = "";
var _lifecycleError = "";
var _lastAction = null;
var _qoderEdition = "";

// CLI 偏好白名单（backend misc.rs:2865-2878；cliInstall.js PREFERENCE_TOOLS 同源）
var _PREFERENCE_TOOLS = ["claude", "codex", "grok", "opencode", "openclaw",
                         "pi", "mcode", "agy", "qoder", "qodercn"];

/** 按 backend preferred_tool_installation 的判定顺序拼一个策略对象（misc.rs:2914-2976） */
function _policyFor(tool) {
    var supported = _PREFERENCE_TOOLS.indexOf(String(tool)) !== -1;
    var state = _policies[tool] || { path: "", disabled_paths: [] };
    var disabled = state.disabled_paths || [];
    // supports_cli_preference：Windows 上还要 wsl_distro_for_tool 为空（misc.rs:2879-2887）
    if (_wslTools[tool] === true) supported = false;
    var path = (state.path && state.path !== "") ? String(state.path) : null;
    var selection;
    if (!supported) selection = "unknown";
    else if (disabled.length > 0 && path === null) selection = "ambiguous";
    else if (path !== null && disabled.indexOf(path) !== -1) selection = "disabled";
    else if (path !== null) selection = "explicit";
    else selection = "automatic";
    return {
        supported: supported,
        bundled_available: false,
        path: path,
        disabled_paths: disabled.slice(),
        disabled_real_paths: [],
        selected_path: (path === null) ? null : path,
        selected_real_path: (path === null) ? null : path,
        selection: selection
    };
}

/** 写回策略并返回新值（对齐 set_preferred_tool_installation 的三条校验与返回） */
function _applyPolicy(tool, path, enabled) {
    if (_PREFERENCE_TOOLS.indexOf(String(tool)) === -1)
        throw new Error("Unsupported tool");
    if (enabled !== null && enabled !== undefined && path === null)
        throw new Error("Select an installation to change its status.");
    var state = _policies[tool] || { path: "", disabled_paths: [] };
    if (!(state.disabled_paths instanceof Array)) state.disabled_paths = [];
    if (path === null) {
        // path:null ⇒ 取消显式首选（前端 selectPreferred 的「自动」项）
        state.path = "";
    } else if (enabled === true) {
        // 「启用 CLI」：从 disabled_paths 里拿掉这一处
        var kept = [];
        for (var i = 0; i < state.disabled_paths.length; ++i)
            if (state.disabled_paths[i] !== path) kept.push(state.disabled_paths[i]);
        state.disabled_paths = kept;
    } else {
        state.path = String(path);
    }
    _policies[tool] = state;
    return _policyFor(tool);
}

// ==================== V1.3 K 批测试钩子 ====================
function setListInstallError(message) { _listInstallError = message || ""; }
function setGetPreferredError(message) { _getPreferredError = message || ""; }
function setSetPreferredError(message) { _setPreferredError = message || ""; }
function setLifecycleError(message) { _lifecycleError = message || ""; }
function lastLifecycleAction() { return _lastAction; }
function resetLifecycleCalls() { _lastAction = null; }
function installLocationsOf(tool) {
    var locations = _installLocations[tool];
    return locations ? locations.slice() : [];
}
function setInstallLocations(tool, list) {
    _installLocations[tool] = (list instanceof Array) ? list.slice() : [];
}
function setToolIsWsl(tool, value) { _wslTools[tool] = !!value; }
function policySnapshot(tool) { return _policyFor(tool); }
function resetInstallations() {
    _installLocations = {
        claude: [
            { path: "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd",
              source: "npm", is_path_default: true },
            { path: "C:\\Users\\dev\\.local\\bin\\claude.exe",
              source: "curl", is_path_default: false }
        ],
        codex: [
            { path: "/usr/local/bin/codex", source: "homebrew", is_path_default: true }
        ]
    };
    _wslTools = { opencode: true };
    _policies = {
        claude: { path: "", disabled_paths: ["C:\\Users\\dev\\.local\\bin\\claude.exe"] }
    };
    _listInstallError = "";
    _getPreferredError = "";
    _setPreferredError = "";
    _lifecycleError = "";
    _lastAction = null;
}

// ==================== V1.3 K2 批：版本探测／更新检查／卸载候选 ====================
// 三条命令的返回结构照 backend 实测（三个 struct 均无 rename_all ⇒ snake_case）：
//   get_tool_versions → ToolVersion[]（misc.rs:152-171）
//   get_tool_installation_updates → ToolInstallationUpdate[]（misc.rs:593-601）
//   prepare_tool_uninstall → ToolUninstallCandidate[]（misc.rs:553-561，install 被 flatten）
// 六个场景由测试钩子注入（见文末）：有新版本 / 已最新 / 探测失败 / 需确认 /
// 无需确认 / 卸载多候选。

var _versions = {};          // tool → ToolVersion[] | null（null ＝ 抛错）
var _updates = {};           // tool → ToolInstallationUpdate[] | null
var _uninstallCands = {};    // tool → ToolUninstallCandidate[] | null
var _lifecyclePlans = [];    // 记录每次 run_tool_lifecycle_action 收到的 plan（原样回传验证用）

function _defaultVersions(tool) {
    // 缺省：claude 落后一版、其余已是最新
    return [{
        name: String(tool), version: "1.0.0", latest_version: "2.0.0",
        error: null, installed_but_broken: false, desktop_managed: false,
        env_type: "windows", wsl_distro: null, update_blocked_by_node: null,
        manual_update_only: false
    }];
}

// ⚠ 2026-12-25 v0955 真机修复：本块原写在模块顶层，`.pragma library` 下
// 没有全局 Api ⇒ 加载即 ReferenceError（apps/mock.js:340）。收进子函数、
// 由 ensureRegistered 传入真 Api 调用。
function _registerToolVersions(Api) {
    Api.registerMock("get_tool_versions", function (args) {
        var tools = (args && args.tools) || [];
        var out = [];
        for (var i = 0; i < tools.length; ++i) {
            var t = String(tools[i]);
            var v = (_versions[t] !== undefined) ? _versions[t] : _defaultVersions(t);
            if (v === null) throw new Error("探测失败：" + t);
            out.push(JSON.parse(JSON.stringify(v)));
        }
        return out;
    });
}

// ⚠ 2026-12-25 v0955 真机修复：本块原写在模块顶层，`.pragma library` 下
// 没有全局 Api ⇒ 加载即 ReferenceError（apps/mock.js:340）。收进子函数、
// 由 ensureRegistered 传入真 Api 调用。
function _registerToolUpdates(Api) {
    Api.registerMock("get_tool_installation_updates", function (args) {
        var tool = String((args && args.tool) || "");
        var u = (_updates[tool] !== undefined) ? _updates[tool] : [];
        if (u === null) throw new Error("更新检查失败：" + tool);
        return JSON.parse(JSON.stringify(u));
    });
}

// ⚠ 2026-12-25 v0955 真机修复：本块原写在模块顶层，`.pragma library` 下
// 没有全局 Api ⇒ 加载即 ReferenceError（apps/mock.js:340）。收进子函数、
// 由 ensureRegistered 传入真 Api 调用。
function _registerUninstallCandidates(Api) {
    Api.registerMock("prepare_tool_uninstall", function (args) {
        var tool = String((args && args.tool) || "");
        var c = (_uninstallCands[tool] !== undefined) ? _uninstallCands[tool] : [];
        if (c === null) throw new Error("候选枚举失败：" + tool);
        return JSON.parse(JSON.stringify(c));
    });
}

// run_tool_lifecycle_action 的既有 mock 会被上面覆盖顺序影响——这里包一层记录 plan：
// 在 installMock 里注册的原始实现之外，额外记下每次调用收到的 plan 字段。
var _planRecorderOn = false;
function _wrapForPlanRecording() {
    if (_planRecorderOn) return;      // installMock 可能被子进程重复调用
    _planRecorderOn = true;
    Api.registerMock("run_tool_lifecycle_action", function (args) {
        var a = args || {};
        _lifecyclePlans.push({
            action: String(a.action || ""),
            uninstall_plan: (a.uninstall_plan === undefined) ? null : a.uninstall_plan,
            update_plan: (a.update_plan === undefined) ? null : a.update_plan,
        });
        var loc = _installLocations[a.tools && a.tools[0]];
        if (!loc || loc.length === 0) return null;
        return null;
    });
}

// ---- K2 批测试钩子 ----
// setToolVersions(tool, list|null)：list=null ⇒ 命令抛错（探测失败场景）。
// setToolUpdates(tool, list|null)：同上。setUninstallCandidates(tool, list|null)。
// lifecyclePlans()：历次动作收到的 plan 快照（验证「plan 原样回传」）。
// resetK2Fixtures()：全清。
function setToolVersions(tool, list) { _versions[tool] = list; }
function setToolUpdates(tool, list) { _updates[tool] = list; }
function setUninstallCandidates(tool, list) { _uninstallCands[tool] = list; }
function lifecyclePlans() { return JSON.parse(JSON.stringify(_lifecyclePlans)); }
function resetK2Fixtures() {
    _versions = {};
    _updates = {};
    _uninstallCands = {};
    _reports = {};
    _lifecyclePlans = [];
    // K2 返工②：probe 记录与错误注入一并清
    _probeCalls = [];
    _probeError = "";
}

// ==================== K2 返工②：probe_tool_installations 状态 ====================
// 每次调用的参数快照（验证键名与省略规则）；_probeError 非空 ⇒ 整条命令抛错。
var _probeCalls = [];
var _probeError = "";
function probeCalls() { return JSON.parse(JSON.stringify(_probeCalls)); }
function setProbeError(message) { _probeError = message || ""; }

// ==================== V1.3 K2 返工：get_tool_installation_reports ====================
// 升级要不要弹确认框由这份报告的 needs_confirmation 决定（上游 useToolManagement.ts
// :2102-2104），与「有没有 plan」无关。返回结构 ToolInstallationReport
// （backend misc.rs:2709-2726，无 rename_all ⇒ snake_case）：
//   { tool, installs[], is_conflict, needs_confirmation, confirmation_token?,
//     command, anchored, unmanaged, package_version?, update_plan? }
var _reports = {};          // tool → ToolInstallationReport[] | null

function setToolReports(tool, list) { _reports[tool] = list; }

/** 造一份报告（缺省即「不需要确认、非 unmanaged」的常态）。 */
function makeReport(tool, over) {
    var base = {
        tool: String(tool), installs: [], is_conflict: false,
        needs_confirmation: false, confirmation_token: null,
        command: "", anchored: false, unmanaged: false,
        package_version: null, update_plan: null
    };
    var extra = over || {};
    for (var k in extra)
        if (Object.prototype.hasOwnProperty.call(extra, k)) base[k] = extra[k];
    return base;
}

// ⚠ 2026-12-25 v0955 真机修复：本块原写在模块顶层，`.pragma library` 下
// 没有全局 Api ⇒ 加载即 ReferenceError（apps/mock.js:340）。收进子函数、
// 由 ensureRegistered 传入真 Api 调用。
function _registerToolReports(Api) {
    Api.registerMock("get_tool_installation_reports", function (args) {
        var tools = (args && args.tools) || [];
        var out = [];
        for (var i = 0; i < tools.length; ++i) {
            var t = String(tools[i]);
            // _reports[tool] 存的是**该工具的整份报告数组**（一个工具可能有多条报告），
            // 故逐条 push；缺省给一条最普通的。null ⇒ 整条命令抛错（探测失败场景）。
            var r = (_reports[t] !== undefined) ? _reports[t] : [makeReport(t)];
            if (r === null) throw new Error("读取安装报告失败：" + t);
            for (var j = 0; j < r.length; ++j)
                out.push(JSON.parse(JSON.stringify(r[j])));
        }
        return out;
    });
}

// ---- K2 返工测试钩子（并入 resetK2Fixtures）----
function reportsSnapshot(tool) {
    var r = _reports[tool];
    return (r === undefined) ? null : JSON.parse(JSON.stringify(r));
}

// ==================== V1.3 追加批测试钩子（agy/dsh 桌面状态）====================
// setCompanionDesktopStatus(app, obj|null, error)：obj=null ⇒ 未设（命令抛错＝
// 页面按未安装处理）；error 非空 ⇒ 该 app 抛该错。companionStatusCalls()：
// 调用记录（验证「只在进页/可见时拉、每条各一次」）。
function setCompanionDesktopStatus(app, obj, errorMessage) {
    if (obj === null || obj === undefined) delete _companionStatus[app];
    else _companionStatus[app] = JSON.parse(JSON.stringify(obj));
    _companionStatusError[app] = errorMessage || "";
    _companionStatusCalls = [];
}
function companionStatusCalls() { return _companionStatusCalls.slice(); }
function resetCompanionFixtures() {
    _companionStatus = {
        agy: { supported: true, installed: true, running: false },
        dsh: { supported: true, installed: false, running: false },
    };
    _companionStatusError = { agy: "", dsh: "" };
    _companionStatusCalls = [];
}
