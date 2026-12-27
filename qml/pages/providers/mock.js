.pragma library

// Providers 页 mock：仅当无 backend 上下文时由 api.js 使用（见 docs/CONTRACT.md §3）。
// fixtures 形状对齐上游 src/types.ts 的 Provider / src/lib/api/providers.ts 的命令入参。
// 假设（已按上游 providers.ts 核对）：invoke 的参数键为 app / provider / id / updates，
// 不是任务简报里的 appType——契约 §3 要求"键名与上游 React API 层一致"。

var _mockReady = false;

var _data = {
    claude: {
        currentId: "claude-official",
        providers: [
            { id: "claude-official", name: "Claude Official", category: "official",
              websiteUrl: "https://www.anthropic.com/claude-code",
              settingsConfig: { env: {} }, sortIndex: 0, createdAt: 1733025600000 },
            { id: "claude-kimi", name: "Kimi", category: "aggregator",
              websiteUrl: "https://www.moonshot.cn/", icon: "kimi", iconColor: "#D4915D",
              settingsConfig: { env: { ANTHROPIC_BASE_URL: "https://api.moonshot.cn/anthropic",
                                       ANTHROPIC_API_KEY: "" } },
              sortIndex: 1, createdAt: 1733112000000, notes: "示例数据" },
            { id: "claude-local", name: "本地 Ollama", category: "local",
              websiteUrl: "", settingsConfig: { env: { ANTHROPIC_BASE_URL: "http://localhost:11434",
                                                       ANTHROPIC_API_KEY: "" } },
              sortIndex: 2, createdAt: 1733198400000 }
        ]
    },
    codex: {
        currentId: "codex-openai",
        providers: [
            { id: "codex-openai", name: "OpenAI 官方", category: "official",
              settingsConfig: {}, sortIndex: 0, createdAt: 1733025600000 },
            { id: "codex-moonshot", name: "Kimi For Codex", category: "aggregator",
              websiteUrl: "https://www.moonshot.cn/",
              settingsConfig: { base_url: "https://api.moonshot.cn/v1", wire_api: "responses",
                                OPENAI_API_KEY: "" },
              sortIndex: 1, createdAt: 1733112000000 }
        ]
    },
    gemini: {
        currentId: "gemini-google",
        providers: [
            { id: "gemini-google", name: "Google 官方", category: "official",
              settingsConfig: {}, sortIndex: 0, createdAt: 1733025600000 },
            // gemini 的键嵌套在 env 下——对齐上游 geminiProviderPresets.ts 与
            // backend json_to_env(settings.get("env"))（gemini_config.rs:204）；
            // 顶层散键后端切供应商时读不到。
            { id: "gemini-packy", name: "Packy", category: "aggregator",
              websiteUrl: "https://www.packyapi.net/",
              settingsConfig: { env: { GOOGLE_GEMINI_BASE_URL: "https://www.packyapi.net",
                                       GEMINI_API_KEY: "",
                                       GEMINI_MODEL: "gemini-3.8-flash" } },
              sortIndex: 1, createdAt: 1733112000000 }
        ]
    },
    // kimi 是 additive 应用（appSpecs.json additive=true）：上游 App.tsx
    // handleAddNativeProvider → add_provider_to_live_config（只写 live 配置、不改默认），
    // 「移出配置」→ remove_provider_from_live_config。inLive 近似 live 成员状态。
    kimi: {
        currentId: null,
        inLive: ["kimi-official"],
        providers: [
            { id: "kimi-official", name: "Kimi 官方", category: "cn_official",
              websiteUrl: "https://platform.kimi.com/",
              settingsConfig: { env: { ANTHROPIC_BASE_URL: "https://api.moonshot.cn/anthropic",
                                       ANTHROPIC_AUTH_TOKEN: "" } },
              sortIndex: 0, createdAt: 1733025600000 },
            { id: "kimi-global", name: "Kimi Global", category: "third_party",
              websiteUrl: "https://www.moonshot.ai/",
              settingsConfig: { env: { ANTHROPIC_BASE_URL: "https://api.moonshot.ai/anthropic",
                                       ANTHROPIC_AUTH_TOKEN: "" } },
              sortIndex: 1, createdAt: 1733112000000 }
        ]
    },
    // V1.3 H 批 fixture：OpenCode（additive 家族）。两家供应商——第一家的
    // settingsConfig.providers.<id>.models 带模型声明（供「设为默认」清单与
    // getOpencodeDeclaredModels 移植件消费），第二家含 disabled:true 的模型
    // （验证过滤）。opencodeDefaultModel 顶层默认模型初值指向第一家的首个模型。
    opencode: {
        currentId: "opencode-anthropic",
        inLive: ["opencode-anthropic"],
        providers: [
            { id: "opencode-anthropic", name: "Anthropic", category: "official",
              websiteUrl: "https://anthropic.com/",
              settingsConfig: { provider: { "opencode-anthropic": { models: {
                  "claude-sonnet-5": { name: "Claude Sonnet 5" },
                  "claude-opus-5": {}
              } } } },
              sortIndex: 0, createdAt: 1733025600000 },
            { id: "opencode-openai", name: "OpenAI", category: "third_party",
              websiteUrl: "",
              settingsConfig: { providers: { "opencode-openai": { models: {
                  "gpt-5": { name: "GPT-5" },
                  "gpt-5-mini": { disabled: true }
              } } } },
              sortIndex: 1, createdAt: 1733112000000 }
        ]
    }
};

// OpenCode 顶层 model（get/set_opencode_default_model 的状态；string|null）
var _opencodeDefaultModel = "opencode-anthropic/claude-sonnet-5";

// ---- Codex 旧客户端提示条 fixtures（V1.3 批次，见 README「Codex 提示条」节）----
// _stackFixture：get_proxy_stack 的返回值基座。默认无 staleClients/staleRevision
// 两键（对齐 backend Option + skip_serializing_if：未设时整键缺席）。
var _stackFixture = { active: false, members: [] };
var _stackError = "";          // 非空时 get_proxy_stack 抛错（失败不打挂整页分支用）
// V1.3 追加批 fixtures：live 配置读回／claude-desktop 默认路由。
// 声明必须在 installMock 之前（QML-JS「used before declaration」惯例见 :130 注释）。
var _liveSettings = {};        // app → live settingsConfig 对象；缺该 app ⇒ 抛错
var _liveSettingsError = "";   // 非空时 read_live_provider_settings 抛该错
var _defaultRoutesFixture = null;   // 覆盖默认三条路由的 fixture
var _defaultRoutesError = "";
// 代理接管状态（get_proxy_takeover_status，无参）。返回形状照 backend
// proxy/types.rs:78-87 ProxyTakeoverStatus：六个 bool，键名含带连字符的
// "claude-desktop"。null ⇒ 命令抛错（页面按未接管处理）。
var _takeoverStatus = null;
var _takeoverCalls = [];
var _ackCalls = [];            // acknowledge_codex_stale_clients 调用记录
var _restartCalls = [];        // restart_codex_app_server_daemon 调用记录
var _restartOutcome = "";      // 非空时作为返回值（"notRunning" 测 info toast 分支）
// 「重启桌面版」链路 fixtures（本批新增）：
var _desktopStatusFixture = null;   // get_desktop_app_status 的返回；null ⇒ 抛错（不支持查询）
var _desktopStatusCalls = [];       // 每次调用的参数快照
var _desktopRestartCalls = [];      // restart_desktop_app 的参数快照
var _desktopRestartError = "";      // 非空时 restart_desktop_app 抛错

var _counter = 1000;

// 记录被调用的命令，测试用
var calls = [];

function clone(v) { return JSON.parse(JSON.stringify(v)); }

function _app(key, args) {
    var app = (args && args.app) || "claude";
    if (!_data[app]) throw new Error("未知应用类型: " + app);
    return _data[app];
}

function _sorted(entry) {
    var list = entry.providers.slice();
    list.sort(function (a, b) { return (a.sortIndex || 0) - (b.sortIndex || 0); });
    return list;
}

function _entry(args) {
    return { app: args.app, entry: _app(null, args) };
}

function installMock(Api) {
    if (_mockReady) return;
    _mockReady = true;

    // 对齐上游 UnreadableEntry（types.ts:15）：{id,name,error}；含一条示例坏行。
    // **声明位置有讲究**：delete_provider（下方 :180 起）与 get_unreadable_providers
    // 都读它，而二者原先的声明在本函数第 303 行——真机报
    // 「_unreadable used before declaration」。QML-JS 引擎对该诊断的判定与 V8 不同：
    // 实测（_scratch/probe-decl-order.mjs）V8 里这种「声明在后面的函数里读它、且函数
    // 在声明行之前被调用」只得到 undefined 不报错，但本仓 QML-JS 会警告。故把声明
    // 挪到所有读取点之前（installMock 开头），行为不变。
    var _unreadable = {
        claude: [{ id: "bad-row-1", name: "旧版本残留条目",
                   error: "column providers.settings_config_v2 does not exist" }],
        codex: [],
        gemini: []
    };

    Api.registerMock("get_providers", function (args) {
        var entry = _app(null, args);
        var out = {};
        _sorted(entry).forEach(function (p) { out[p.id] = p; });
        return out;
    });

    Api.registerMock("get_current_provider", function (args) {
        return _app(null, args).currentId;
    });

    // backend serde Provider（backend/src/provider.rs）：id/name/settingsConfig 必填无 default，
        // inFailoverQueue 有 #[serde(default)]；缺 id 时真实 dispatch 报"参数解析失败"而不是自动生成。
    Api.registerMock("add_provider", function (args) {
        var e = _entry(args);
        var p = clone(args.provider || {});
        if (!p.id) throw new Error("参数解析失败: missing field `id`");
        if (!p.name) throw new Error("参数解析失败: missing field `name`");
        if (p.settingsConfig === undefined) throw new Error("参数解析失败: missing field `settingsConfig`");
        if (p.inFailoverQueue === undefined) p.inFailoverQueue = false;
        p.sortIndex = e.entry.providers.length;
        if (!p.createdAt) p.createdAt = Date.now();
        e.entry.providers.push(p);
        return { clientConfigChanged: false }; // ProviderMutationResult { clientConfigChanged }
    });

    Api.registerMock("update_provider", function (args) {
        var e = _entry(args);
        var pp = args.provider || {};
        if (!pp.id) throw new Error("参数解析失败: missing field `id`");
        var id = args.originalId || pp.id;
        for (var i = 0; i < e.entry.providers.length; i++) {
            var p = e.entry.providers[i];
            if (p.id === id) {
                var updated = clone(args.provider || {});
                updated.id = id;
                updated.sortIndex = p.sortIndex;
                updated.createdAt = p.createdAt;
                e.entry.providers[i] = updated;
                return { clientConfigChanged: false };
            }
        }
        throw new Error("找不到 provider: " + id);
    });

    Api.registerMock("delete_provider", function (args) {
        var e = _entry(args);
        var list = e.entry.providers;
        for (var i = 0; i < list.length; i++) {
            if (list[i].id === args.id) { list.splice(i, 1); break; }
        }
        // 不可读行走同一条 delete_provider（上游 delete_inner 先查 get_unreadable_provider）
        var bad = (_unreadable[e.app] || []);
        for (var k = 0; k < bad.length; ++k) {
            if (bad[k].id === args.id) { bad.splice(k, 1); return { clientConfigChanged: false }; }
        }
        // 对齐上游 services/provider/mod.rs delete_inner：被引用（这里=当前激活）的删不掉，返回错误
        if (e.entry.currentId === args.id)
            throw new Error("无法删除当前正在使用的供应商");
        return { clientConfigChanged: false };
    });

    Api.registerMock("switch_provider", function (args) {
        var e = _entry(args);
        var found = e.entry.providers.some(function (p) { return p.id === args.id; });
        if (!found) throw new Error("找不到 provider: " + args.id);
        e.entry.currentId = args.id;
        return { warnings: [] }; // 上游 SwitchResult: { warnings, route?, codexHistorySplit? }
    });

    Api.registerMock("update_providers_sort_order", function (args) {
        var e = _entry(args);
        (args.updates || []).forEach(function (u) {
            e.entry.providers.forEach(function (p) {
                if (p.id === u.id) p.sortIndex = u.sortIndex;
            });
        });
        return true; // 上游返回 boolean
    });

    // add/remove_provider_from_live_config（backend IdArgs {id, app} → bool）。
    // 语义见上游 App.tsx:491/1176：additive 应用的「启用/添加」只写 live 配置不改默认；
    // 移除只出 live 名单，库里记录保留（不同于 delete_provider）。
    // hermes/opencode/openclaw/zcode 的 live 成员查询（上游 isInConfig 用的四条，
    // backend host/mod.rs:601/623/655/672 已注册，无参数 → Vec<String>）。
    // 命令名写成四条显式字面量，避免 tools/check-ui-coverage.mjs 静态扫描把拼接串
    // 切成假命令名；共用一个 handler。本 fixtures 无这四个 app，各返回空数组。
    function liveIdsHandler(args) {
        var e = _data[args && args.app];
        return e && e.inLive ? e.inLive.slice() : [];
    }
    Api.registerMock("get_hermes_live_provider_ids", liveIdsHandler);
    Api.registerMock("get_opencode_live_provider_ids", liveIdsHandler);

    // ---- V1.3 H 批：OpenCode 顶层默认模型两条 ----
    // get_opencode_default_model（无参）→ string|null（providers.ts:295-298
    // 「没写时为 null」）；set_opencode_default_model { model } → void
    // （providers.ts:300-302；backend reg_sync host/mod.rs:1503）。
    // 失败态由 setOpenCodeModelError 注入。
    Api.registerMock("get_opencode_default_model", function () {
        if (_opencodeModelError !== "") throw new Error(_opencodeModelError);
        return _opencodeDefaultModel;
    });
    Api.registerMock("set_opencode_default_model", function (args) {
        var model = args && args.model;
        if (typeof model !== "string" || model === "")
            throw new Error("set_opencode_default_model 缺参 model");
        if (_setOpencodeModelError !== "") throw new Error(_setOpencodeModelError);
        _opencodeDefaultModel = model;
        return null;
    });
    Api.registerMock("get_openclaw_live_provider_ids", liveIdsHandler);
    Api.registerMock("get_zcode_live_provider_ids", liveIdsHandler);

    // ---- V1.2：端点测速与模型列表 ----
    // test_api_endpoints { urls, timeoutSecs? } → EndpointLatencyResult[]
    // （上游 lib/api/vscode.ts:5-10：{url, latency:number|null, status?, error?}）。
    // mock 按 URL 造三种典型结果：正常延迟 / HTTP 错误 / 超时。
    Api.registerMock("test_api_endpoints", function (args) {
        var urls = (args && args.urls) || [];
        return urls.map(function (u) {
            if (/localhost|127\.0\.0\.1/.test(u))
                return { url: u, latency: null, status: undefined, error: "连接超时" };
            if (/moonshot|kimi/i.test(u))
                return { url: u, latency: 240, status: 200, error: undefined };
            return { url: u, latency: null, status: 401, error: "Unauthorized" };
        });
    });

    // get_agy_models { apiKey, baseUrl } → FetchedModel[]
    // （model-fetch.ts:11-17 {id, ownedBy, billing?, isCopilotAuto?}；
    //   model-fetch.ts:117-125 入参两键都可空）
    Api.registerMock("get_agy_models", function () {
        return [
            { id: "gemini-3.8-flash", ownedBy: null },
            { id: "gemini-4-hydrogen", ownedBy: null }
        ];
    });

    // get_opencode_models（无参数）→ OpenCodeModelRef[]
    // （model-fetch.ts:127-136：{providerId, modelId}）
    Api.registerMock("get_opencode_models", function () {
        return [
            { providerId: "anthropic", modelId: "claude-sonnet-4" },
            { providerId: "openai", modelId: "gpt-5.6" },
            { providerId: "zenfree", modelId: "glm-4.6-free" }
        ];
    });

    Api.registerMock("add_provider_to_live_config", function (args) {
        var e = _entry(args);
        if (!e.entry.inLive) e.entry.inLive = [];
        if (e.entry.providers.some(function (p) { return p.id === args.id; })) {
            if (e.entry.inLive.indexOf(args.id) < 0) e.entry.inLive.push(args.id);
            return true;
        }
        throw new Error("找不到 provider: " + args.id);
    });

    Api.registerMock("remove_provider_from_live_config", function (args) {
        var e = _entry(args);
        var live = e.entry.inLive || [];
        var i = live.indexOf(args.id);
        if (i >= 0) live.splice(i, 1);
        return true;
    });

    Api.registerMock("import_default_config", function () {
        return true; // 上游返回 boolean；mock 只报成功
    });

    // ---- V1.3 追加批：live 配置读回 ＋ claude-desktop 默认路由 ----
    // read_live_provider_settings（backend mod.rs:982-984，键 {app}）：返回该应用
    // live 配置文件内容。**只在编辑当前生效供应商时被页面调用**（页面侧判定），
    // mock 无条件可注入；_liveSettings[app] 未设 ⇒ 抛错（回退 SSOT 分支）。
    Api.registerMock("read_live_provider_settings", function (args) {
        var app = (args && args.app) || "";
        if (_liveSettingsError !== "") throw new Error(_liveSettingsError);
        var v = _liveSettings[app];
        if (v === undefined) throw new Error("读取实时配置失败：" + app);
        return clone(v);
    });

    // get_claude_desktop_default_routes（backend host/mod.rs:1121 reg_sync 无参）：
    // 形状照 ClaudeDesktopDefaultRoute（claude_desktop_config.rs:52-59
    // camelCase＋supports1m 显式 rename）。默认回三条真值（对齐 DEFAULT_PROXY_ROUTES
    // 的前三条语义——routeId/envKey/supports1m）。
    Api.registerMock("get_claude_desktop_default_routes", function () {
        if (_defaultRoutesError !== "") throw new Error(_defaultRoutesError);
        if (_defaultRoutesFixture !== null) return clone(_defaultRoutesFixture);
        return [
            { routeId: "claude-sonnet-5", envKey: "ANTHROPIC_DEFAULT_SONNET_MODEL", supports1m: true },
            { routeId: "claude-opus-4-6", envKey: "ANTHROPIC_DEFAULT_OPUS_MODEL", supports1m: false },
            { routeId: "claude-haiku-5-5", envKey: "ANTHROPIC_DEFAULT_HAIKU_MODEL", supports1m: true },
        ];
    });

    // get_proxy_takeover_status（无参；commands/proxy.rs:65-69 → AppState
    // .get_takeover_status()）。fixture 未设 ⇒ 抛错＝页面按未接管处理。
    Api.registerMock("get_proxy_takeover_status", function () {
        _takeoverCalls.push(1);
        if (_takeoverStatus === null) throw new Error("接管状态查询失败");
        return clone(_takeoverStatus);
    });

    // get_provider_editor_view（Phase 7b 只读预览）。响应形状照 backend
    // claude_editor.rs EditorView/InactiveField：{ settings, inactive: [{path[], value}] }。
    // mock 最小实现：settings 原样回显传入的 settingsConfig；claude 模拟一个
    // "行里存着但不随切换生效"的字段来展示 inactive 分支。
    Api.registerMock("get_provider_editor_view", function (args) {
        var settings = (args && args.settingsConfig !== undefined) ? args.settingsConfig : {};
        if (typeof settings !== "object" || settings === null || Array.isArray(settings))
            throw new Error("settingsConfig 必须是 JSON 对象");
        var inactive = [];
        if (args.app === "claude" && settings.env && settings.env.API_TIMEOUT_MS !== undefined)
            inactive.push({ path: ["env", "API_TIMEOUT_MS"], value: settings.env.API_TIMEOUT_MS });
        return { settings: settings, inactive: inactive };
    });

    Api.registerMock("get_unreadable_providers", function (args) {
        var app = (args && args.app) || "claude";
        if (!_unreadable[app]) return [];
        return JSON.parse(JSON.stringify(_unreadable[app]));
    });

    // ---- Codex 旧客户端提示条（get_proxy_stack / acknowledge / restart daemon）----
    // 返回形状照 backend StackView（mode/stack.rs:1078 #[serde(rename_all="camelCase")]）：
    // 顶层 camelCase；staleClients/staleRevision 为 Option ⇒ 未设时整键缺席
    // （skip_serializing_if），mock 同样只在设了值时才放键。
    Api.registerMock("get_proxy_stack", function (_args) {
        var stack = clone(_stackFixture);
        if (_stackError !== "") throw new Error(_stackError);
        return stack;
    });

    Api.registerMock("acknowledge_codex_stale_clients", function () {
        _ackCalls.push(1);
        // 上游语义（codex_client_catalog::acknowledge）：记下当前目录/登录 ⇒
        // 同一份不再提示。真实后端换代发生在目录/登录变更时；smoke 里由
        // setStackFixture 换 revision 模拟"换代后重新显示"。
        return null;
    });

    Api.registerMock("restart_codex_app_server_daemon", function () {
        _restartCalls.push(1);
        if (_restartOutcome !== "") return _restartOutcome;
        return "restarted";   // 上游 RestartOutcome::Restarted（camelCase 序列化）
    });

    // 「重启桌面版」链路两条（本批新增）。返回形状照 backend
    // services/desktop_app/mod.rs:26-31 DesktopAppStatus
    // {supported, installed, running, displayName?}——displayName 为 Option＋
    // skip_serializing_if，fixture 里没给就不放该键。
    Api.registerMock("get_desktop_app_status", function (args) {
        _desktopStatusCalls.push(JSON.parse(JSON.stringify(args || {})));
        if (_desktopStatusFixture === null)
            throw new Error("桌面状态查询失败");
        return JSON.parse(JSON.stringify(_desktopStatusFixture));
    });

    Api.registerMock("restart_desktop_app", function (args) {
        _desktopRestartCalls.push(JSON.parse(JSON.stringify(args || {})));
        if (_desktopRestartError !== "") throw new Error(_desktopRestartError);
        return null;          // Result<(), String>
    });
}

// 页面加载时调用一次（幂等）。注意：若 api.js 在真实 backend 下注册后忽略 mock，
// 这里注册的 handler 只是闲置，不影响真调用。
function ensureRegistered(Api) {
    calls.push("ensure");
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}

// ==================== V1.3 H 批测试钩子（OpenCode 默认模型）====================
var _opencodeModelError = "";
var _setOpencodeModelError = "";
function setOpenCodeModelError(message) { _opencodeModelError = message || ""; }
function setSetOpencodeModelError(message) { _setOpencodeModelError = message || ""; }
function opencodeDefaultModelState() { return _opencodeDefaultModel; }
function resetOpencodeDefault() {
    _opencodeModelError = ""; _setOpencodeModelError = "";
    _opencodeDefaultModel = "opencode-anthropic/claude-sonnet-5";
}

// ==================== Codex 旧客户端提示条测试钩子 ====================
// setStackFixture(payload, options)：payload=get_proxy_stack 整个返回值；options 支持
//   { error: string, restartOutcome: string }。传 undefined 还原默认（无 staleClients）。
function setStackFixture(payload, options) {
    var opts = options || {};
    _stackFixture = (payload === undefined || payload === null)
        ? { active: false, members: [] } : clone(payload);
    _stackError = opts.error || "";
    _restartOutcome = opts.restartOutcome || "";
    _ackCalls = []; _restartCalls = [];
    // 桌面版链路 fixtures（setDesktopStatus/setDesktopRestartError 可单独覆盖）
    _desktopStatusFixture = (opts.desktopStatus === undefined) ? null
        : (opts.desktopStatus === false ? { supported: false, installed: false,
                                            running: false }
           : clone(opts.desktopStatus));
    _desktopStatusCalls = []; _desktopRestartCalls = [];
    _desktopRestartError = "";
}
// 桌面版链路钩子：status fixture（null＝默认；{supported,installed,running,displayName?}
// 或传 false＝显式不支持）；错误注入；调用记录。
function setDesktopStatus(fixture) {
    _desktopStatusFixture = (fixture === undefined) ? null
        : (fixture === false ? { supported: false, installed: false, running: false }
           : clone(fixture));
    _desktopStatusCalls = []; _desktopRestartCalls = [];
}
function setDesktopRestartError(message) { _desktopRestartError = message || ""; }
function desktopStatusCalls() { return clone(_desktopStatusCalls); }
function desktopRestartCalls() { return clone(_desktopRestartCalls); }
function stackFixtureState() { return clone(_stackFixture); }
function ackCalls() { return _ackCalls.length; }
function restartCalls() { return _restartCalls.length; }
function resetStaleFixtures() { setStackFixture(undefined); }

// ==================== V1.3 追加批测试钩子（live 读回／默认路由）====================
// setLiveSettings(app, obj|null)：obj=null ⇒ 该 app 未设（命令抛错＝回退 SSOT）。
// setLiveSettingsError(msg)：整条命令抛该错。
// setDefaultRoutesFixture(arr|null, error)：覆盖/还原默认路由与错误注入。
// resetLiveRouteFixtures()：全清。
function setLiveSettings(app, obj) {
    if (obj === null || obj === undefined) delete _liveSettings[app];
    else _liveSettings[app] = clone(obj);
}
function setLiveSettingsError(message) { _liveSettingsError = message || ""; }
function liveSettingsOf(app) {
    var v = _liveSettings[app];
    return v === undefined ? null : clone(v);
}
function setDefaultRoutesFixture(arr, errorMessage) {
    _defaultRoutesFixture = (arr === undefined || arr === null) ? null : clone(arr);
    _defaultRoutesError = errorMessage || "";
}
function defaultRoutesFixture() { return clone(_defaultRoutesFixture); }
function resetLiveRouteFixtures() {
    _liveSettings = {}; _liveSettingsError = "";
    _defaultRoutesFixture = null; _defaultRoutesError = "";
    setTakeoverStatus(null);
}

// ==================== V1.3 追加批·代理接管状态钩子 ====================
// setTakeoverStatus(obj|null)：obj 形如 {codex:true,"claude-desktop":true,...}
// （键名照 ProxyTakeoverStatus，含带连字符的 "claude-desktop"）；null ⇒ 命令抛错。
// takeoverCalls()：调用次数（验证"拉一次即复用、不重复发"）。
function setTakeoverStatus(obj) {
    _takeoverStatus = (obj === null || obj === undefined) ? null : clone(obj);
    _takeoverCalls = [];
}
function takeoverCalls() { return _takeoverCalls.length; }
