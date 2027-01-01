import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import "./presets.js" as Presets
import PrismQML as Fluent

// 增/编辑供应商对话框。字段对齐上游 AddProviderDialog.tsx 的提交结构：
//   add_provider(provider={name, websiteUrl?, category?, settingsConfig}, app, ...)
//   update_provider(provider, app, originalId, ...)
// settingsConfig 以 JSON 文本编辑（上游表单同样序列化为 JSON 字符串提交，
// 见 AddProviderDialog.tsx 中 JSON.parse(values.settingsConfig)）。
// 本轮未做：预设选择、notes/icon/iconColor、meta、编辑器三方合并（editorSave）。
Fluent.DialogBoxCore {
    id: root

    // null = 新增；非 null = 编辑该 provider（上游 Provider 对象）
    property var editingProvider: null
    property string appName: ""
    property bool busy: false
    // 校验/后端错误信息，空串隐藏
    property string errorMessage: ""
    // settingsConfig 的 JSON 草稿；codex 允许 {auth, config(TOML)} 形状（见 applyPreset 注释）
    property string configDraft: "{}"
    // get_provider_editor_view 只读预览状态（Phase 7b）
    property bool previewExpanded: false
    property bool previewBusy: false
    property string previewError: ""
    property var previewView: null      // EditorView { settings, inactive[] }
    // ---- V1.2：端点测速与模型列表 ----
    // test_api_endpoints（lib/api/vscode.ts:17-25）：入参 { urls, timeoutSecs? }，
    // 返回 EndpointLatencyResult[]{ url, latency:number|null, status?, error? }
    // （vscode.ts:5-10）。超时秒数照上游 EndpointSpeedTest.tsx:12-18 的按应用表
    // （codex/grokbuild 12，其余 8）。
    property bool speedTesting: false
    property string speedResult: ""     // 人类可读结果文本（逐行）
    // get_agy_models（model-fetch.ts:117-125）{ apiKey, baseUrl } → FetchedModel[]
    //   FetchedModel{id, ownedBy, billing?, isCopilotAuto?}（model-fetch.ts:11-17）
    // get_opencode_models（model-fetch.ts:134-136，无参数）→ OpenCodeModelRef[]
    //   { providerId, modelId }（model-fetch.ts:127-130）
    property bool modelsLoading: false
    property string modelsResult: ""
    property var modelsList: []

    signal saved()   // 保存成功（调用方负责刷新）

    // DialogBoxCore 基类没有 title 属性（只有 a11yName），标题放 body 首行
    readonly property string dialogTitle: editingProvider ? "编辑供应商" : "添加供应商"
    a11yName: dialogTitle

    // closed() 是基类 OverlayDialogCore 自带的信号；在 onClosed 处理器里再调
    // closed() 会递归发同一信号直至 Maximum call stack size exceeded（用户日志
    // 2026-12-30 实测），不需要也不该转发。

    function _seedFor(app) {
        // 按应用给不同的常用键占位（键名核对自上游各 *ProviderPresets.ts；
        // gemini 的键在 env 下，同 claude——backend json_to_env 只读 settings.env）。
        // 侧栏扩全 19 应用后，非 claude/codex/gemini 不能沿用 Claude 的 env 键，
        // 否则把错误 schema 写进别的应用配置；这些应用先给空对象由用户填写。
        if (app === "codex")
            return JSON.stringify({ auth: {}, config: "" }, null, 2);
        if (app === "gemini")
            return JSON.stringify({ env: { GOOGLE_GEMINI_BASE_URL: "", GEMINI_API_KEY: "" } }, null, 2);
        if (app === "claude")
            return JSON.stringify({ env: { ANTHROPIC_BASE_URL: "", ANTHROPIC_API_KEY: "" } }, null, 2);
        return "{}";
    }

    // ==================== 关键字段面板（2027-01-01） ====================
    // 上游为 claude/codex/gemini 提供专属表单（ProviderForm.tsx 组件分发 +
    // *FormFields.tsx），本端此前只有一块通用 JSON 框。本节给 env 扁平键的
    // claude/gemini 补结构化入口：面板是 **configDraft（JSON）的视图**，
    // JSON 仍是唯一事实源——字段失焦才写回（onEditingFinished），写回＝
    // parse→setPath→重序列化→双写 configDraft+编辑器（拆环纪律第七注释块，
    // 见 settingsTextEdit 块注释）。codex 的 config 是 TOML 原文、无扁平键
    // 可暴露，grokbuild/agy 等上游形态各异（AgyConfigEditor 等），本批不做，
    // 保持 JSON 框即最诚实的编辑面。键名与本文件 _seedFor/_baseUrlFromDraft
    // 一致（gemini 第三键 GEMINI_MODEL 出处见下方提示文案 :526-528 同段）。
    readonly property var _specTable: ({
        "claude": [
            { key: "env.ANTHROPIC_BASE_URL", label: "ANTHROPIC_BASE_URL（接口地址）" },
            { key: "env.ANTHROPIC_API_KEY", label: "ANTHROPIC_API_KEY（密钥）" }
        ],
        "gemini": [
            { key: "env.GOOGLE_GEMINI_BASE_URL", label: "GOOGLE_GEMINI_BASE_URL（接口地址）" },
            { key: "env.GEMINI_API_KEY", label: "GEMINI_API_KEY（密钥）" },
            { key: "env.GEMINI_MODEL", label: "GEMINI_MODEL（模型，可选）" }
        ]
    })
    // 当前应用的面板字段（openFor 按 tab 赋值；空数组＝不显示面板）
    property var _specFields: []

    function _draftValue(key) {
        var parts = key.split(".");
        var cfg;
        try { cfg = JSON.parse(root.configDraft); } catch (e) { return ""; }
        var node = cfg;
        for (var i = 0; i < parts.length; ++i) {
            if (!node || typeof node !== "object") return "";
            node = node[parts[i]];
        }
        return typeof node === "string" ? node : "";
    }

    function _setDraftValue(key, value) {
        var parts = key.split(".");
        var cfg;
        // JSON 正被手改且暂不合法（中间态 "{\"a\"" ）⇒ 不覆盖用户原文，
        // 本次失焦编辑丢弃；字段值在下次合法化或重开对话框时与 JSON 对齐。
        try { cfg = JSON.parse(root.configDraft); } catch (e) { return; }
        if (cfg === null || typeof cfg !== "object") return;
        var node = cfg;
        for (var i = 0; i < parts.length - 1; ++i) {
            if (!node[parts[i]] || typeof node[parts[i]] !== "object") node[parts[i]] = {};
            node = node[parts[i]];
        }
        var leaf = parts[parts.length - 1];
        if (node[leaf] === value) return;      // 未变不写，不重排 JSON
        node[leaf] = value;
        var newText = JSON.stringify(cfg, null, 2);
        configDraft = newText;
        settingsTextEdit.text = newText;       // 程序性直写（与 openFor/applyPreset 同通道）
    }

    // configDraft → 字段单向刷新。只在 JSON/程序性写入后触发（用户打字在
    // 字段侧到 onEditingFinished 才回流，不会自我回环）；委托不存在（首次
    // open 前）或 JSON 中间态不合法时静默跳过。
    function _syncKeyFields() {
        if (root._specFields.length === 0 || !fieldsRepeater) return;
        for (var i = 0; i < root._specFields.length; ++i) {
            var item = fieldsRepeater.itemAt(i);
            if (!item) continue;
            // 聚焦中的字段正被用户编辑：JSON 侧回刷（异步回包）跳过它，
            // 否则半截输入会被后端旧值顶掉；失焦时 onEditingFinished 已把
            // 现值写进草稿，下次回刷自然对齐。
            if (item.focused) continue;
            var v = root._draftValue(root._specFields[i].key);
            if (item.text !== v) item.text = v;
        }
    }

    // 编辑路径上的字段值回写点之一：JSON 变化即刷新面板（每键一次小对象
    // parse，µs 级；与 2026-12-29 拆掉的**绑定环**不同，这里是显式单向流）。
    // 用信号处理器而不是在 7 处直写点逐个补调用，新写入点自动被覆盖。
    onConfigDraftChanged: root._syncKeyFields()

    // ==================== 预设填充 ====================
    // 静态子集 presets.js 的来源与生成方式见该文件头注释。只对已收录预设的
    // claude/codex/gemini 提供；其他应用返回空列表，避免把 Claude 预设填充到别家。
    function _presetList(app) {
        if (app === "codex") return Presets.codexPresets;
        if (app === "gemini") return Presets.geminiPresets;
        if (app === "claude") return Presets.claudePresets;
        return [];
    }

    function _presetNames(app) {
        return _presetList(app).map(function (p) { return p.name; });
    }

    // 选中预设后把实际字段填进表单。codex 预设带 config（TOML 文本，上游存
    // settingsConfig.config / auth），不是 JSON object —— settingsConfig 框显示原文，
    // 保存时 codex 允许 config/auth 形状（对齐上游 Provider.settingsConfig: Record<string, any>）。
    function applyPreset(index) {
        var list = _presetList(appName);
        if (index < 0 || index >= list.length) return;
        var p = list[index];
        nameField.text = p.name || "";
        websiteField.text = p.websiteUrl || "";
        var idx = p.category ? categoryCombo.model.indexOf(p.category) : -1;
        categoryCombo.currentIndex = idx >= 0 ? idx : 0;
        var presetText;
        if (appName === "codex") {
            var seed = {};
            if (p.auth && Object.keys(p.auth).length) seed.auth = p.auth;
            if (p.config) seed.config = p.config;
            presetText = JSON.stringify(seed, null, 2);
        } else {
            presetText = JSON.stringify(p.settingsConfig || {}, null, 2);
        }
        configDraft = presetText;
        settingsTextEdit.text = presetText;   // 拆环后唯一同步通道（见编辑器块注释）
    }

    function openFor(provider, app) {
        appName = app;
        // 预设名下拉随当前 tab 重建；先清空防止旧列表的选中索引落到新列表上
        presetCombo.presetNames = [];
        // live 配置读取的会话令牌：关窗/再开时作废在途结果（上游 formSessionToken
        // ＋ cancelled 标志的等价物，EditProviderDialog.tsx:283-285 cleanup）。
        _liveSeq++;
        if (provider) {
            editingProvider = provider;
            var initial = JSON.stringify(provider.settingsConfig || {}, null, 2);
            configDraft = initial;
            settingsTextEdit.text = initial;
            nameField.text = provider.name || "";
            categoryCombo.currentIndex = 0;
            websiteField.text = provider.websiteUrl || "";
            if (provider.category) {
                var idx = categoryCombo.model.indexOf(provider.category);
                categoryCombo.currentIndex = idx >= 0 ? idx : 0;
            }
            _loadInitialSettings(provider, app);
        } else {
            editingProvider = null;
            nameField.text = "";
            categoryCombo.currentIndex = 0;
            websiteField.text = "";
            var seedText = root._seedFor(app);
            configDraft = seedText;
            settingsTextEdit.text = seedText;
            _seedClaudeDesktopDefaults(app);
        }
        presetCombo.presetNames = root._presetNames(app);
        // 关键字段面板随 tab 切换（配置在 configDraft 之后重刷，见 _specTable 注释）。
        root._specFields = root._specTable[app] || [];
        root._syncKeyFields();
        errorMessage = "";
        previewExpanded = false;
        previewBusy = false;
        previewError = "";
        previewView = null;
        root.open();
    }

    // ==================== 初始配置读回（对齐上游 EditProviderDialog.tsx:183-285 的分支顺序） ====================
    // 上游 load() 的三段判定，按顺序：
    //   ① :197-217 editorView 族（appSpecs editorView:true＝claude/codex/gemini/
    //     grokbuild/agy）→ get_provider_editor_view，view.settings **替换**初始值
    //     （commitLiveState(true, view.settings, view)），失败 toast＋回退 SSOT；
    //     codex 额外传 provider.meta（:205）。我方该命令 backend 覆盖
    //     Claude/Codex/Gemini/GrokBuild/Agy 五支（services/provider/mod.rs:6735-6754），
    //     与本表单可达的 claude/codex/gemini 相符。
    //   ② :220-224 代理接管模式 → 直接回退 SSOT，不读 live。数据源上游是
    //     get_proxy_takeover_status（无参；App.tsx:431-433 useProxyStatus()
    //     .takeoverStatus[appId]），返回 {claude,codex,gemini,grokbuild,
    //     "claude-desktop",agy}（backend proxy/types.rs:78-87 同形）。该命令由
    //     backend 第二十五批注册（此前 INVENTORY:223 P2 未注册）。**位置照上游**：
    //     上游 :197 的 editorView 分支在 :220 之前 ⇒ 这个前置**只挡④通用 live
    //     读取，不挡①editorView**。命令失败按未接管处理（不弹错）。
    //   ③ :226-260 跳过名单（opencode/pi/mcode/kimi/qoder/dsh/omp/copilot/workbuddy/
    //     codebuddy/zcode additive 族）与 openclaw（另一命令）之后，剩下的才是通用
    //     read_live_provider_settings；且只有编辑的正是当前生效供应商才读
    //     （:262-277），失败回退 SSOT。本表单可达应用里属这一档的是
    //     claude-desktop / hermes（appSpecs 核对：两者 editorView=false、非 additive）。
    property int _liveSeq: 0
    // 打开表单时拉一次的接管状态（appId → bool）；null＝未知/查询失败 ⇒ 按未接管。
    property var takeoverStatus: null

    // ① editorView 族（appSpecs editorView:true 的五个；backend editor_view 亦覆盖这五支）
    readonly property var editorViewApps: ["claude", "codex", "gemini", "grokbuild", "agy"]
    // ③ 通用 live 读取的适用应用（上游 editorView=false ∧ 非 additive ∧ 非 openclaw）
    readonly property var liveReadApps: ["claude-desktop", "hermes"]
    // ③ 的跳过名单（上游 :231-243 原样；命中即不读，与不在 liveReadApps 等效，
    // 保留它让分支表与上游逐行可对）
    readonly property var additiveSkipApps: ["opencode", "pi", "mcode", "kimi",
                                             "qoder", "dsh", "omp", "copilot",
                                             "workbuddy", "codebuddy", "zcode"]

    // 拉一次接管状态（上游 App.tsx:421 useProxyStatus 的等价物）。**每次打开编辑
    // 表单都重新拉、不缓存复用**：上游 useProxyStatus.ts:95/:146/:178 在进出代理
    // 模式等三处 mutation 后 invalidate takeoverStatus，React Query 会重取；本表单
    // 长驻，若缓存则用户在别处切了接管后再打开会拿到旧状态。命令只是一次无参读取，
    // 开销可忽略。失败置 null（＝按未接管）。
    function loadTakeoverStatus() {
        return Api.invoke("get_proxy_takeover_status")
            .catch(function () { return null; })
            .then(function (status) {
                root.takeoverStatus = (status && typeof status === "object") ? status : null;
                return root.takeoverStatus;
            });
    }

    function _loadInitialSettings(provider, app) {
        var seq = ++root._liveSeq;
        if (editorViewApps.indexOf(app) >= 0) {
            _loadEditorView(provider, app, seq);   // ①不受②影响（上游分支顺序如此）
            return;
        }
        if (additiveSkipApps.indexOf(app) >= 0) return;   // ②/③ 的跳过档
        if (app === "openclaw") {                          // 上游 openclaw 专属单供应商 live 读取
            _loadOpenclawLive(provider, seq);
            return;
        }
        if (liveReadApps.indexOf(app) < 0) return;        // 其余不读
        // ② 代理接管：live 配置已被代理改写，读它会显示代理地址/占位符 ⇒ 回退
        // SSOT（上游 :220-224）。接管状态异步取得，判定放在它 resolve 之后；
        // 命令不可用（未注册/失败）时 takeoverStatus 为 null ⇒ 按未接管继续读。
        loadTakeoverStatus().then(function (status) {
            if (seq !== root._liveSeq) return;      // 期间关窗或换了对象
            if (status !== null && status[app] === true) return;
            _readLiveForCurrent(provider, app, seq);
        });
    }

    // ① editorView 分支：view.settings 替换草稿；meta 只给 codex（上游 :205）。
    // 失败回退 SSOT（草稿保持 openFor 已填的存档值）并提示——上游同样 toast。
    function _loadEditorView(provider, app, seq) {
        var args = { app: app, settingsConfig: provider.settingsConfig || {} };
        if (provider.category) args.category = provider.category;
        if (provider.id) args.providerId = provider.id;
        if (app === "codex" && provider.meta !== undefined) args.meta = provider.meta;
        Api.invoke("get_provider_editor_view", args)
            .then(function (view) {
                if (seq !== root._liveSeq) return;
                if (!view || typeof view.settings !== "object" || view.settings === null) return;
                var newText = JSON.stringify(view.settings, null, 2);
                configDraft = newText;
                settingsTextEdit.text = newText;
            })
            .catch(function (e) {
                if (seq !== root._liveSeq) return;
                // 上游 :208-216：读不了配置文件时回退显示保存的配置 ＋ toast
                errorMessage = "读取实时配置失败，显示的是库中存档："
                               + String(e && e.message ? e.message : e);
            });
    }

    // ②.5 OpenClaw：上游 EditProviderDialog.tsx:247-260 用 get_openclaw_live_provider
    // 按 provider.id 读单家 live 对象；失败静默回退 SSOT（同上游 catch 分支）。
    function _loadOpenclawLive(provider, seq) {
        Api.invoke("get_openclaw_live_provider", { providerId: provider.id })
            .then(function (live) {
                if (seq !== root._liveSeq) return;
                if (live === undefined || live === null) return;
                if (typeof live !== "object" || Array.isArray(live)) return;
                var newText = JSON.stringify(live, null, 2);
                configDraft = newText;
                settingsTextEdit.text = newText;
            })
            .catch(function () { /* 读取失败回退库中存档，不打断编辑 */ });
    }

    // ③ 通用 live 读取：先确认编辑的正是当前生效供应商，再读 live。
    function _readLiveForCurrent(provider, app, seq) {
        Api.invoke("get_current_provider", { app: app })
            .then(function (id) {
                if (seq !== root._liveSeq) return null;
                var currentId = id || "";
                if (!currentId || currentId !== provider.id) return null;  // 不是当前生效的
                return Api.invoke("read_live_provider_settings", { app: app });
            })
            .then(function (live) {
                if (seq !== root._liveSeq) return;      // 窗口已关或换了对象
                if (live === undefined || live === null) return;
                if (typeof live !== "object" || Array.isArray(live)) return;
                // 只换 settingsConfig 草稿；名称等字段不动（上游 initialSettingsConfig
                // 同样只影响 settingsConfig 一项，EditProviderDialog.tsx:291-294）。
                var newText = JSON.stringify(live, null, 2);
                configDraft = newText;
                settingsTextEdit.text = newText;
            })
            .catch(function () { /* 读失败回退 SSOT（上面已填），不打断编辑 */ });
    }

    // ==================== claude-desktop 默认代理路由预填 ====================
    // 上游 ClaudeDesktopProviderForm.tsx:416-427＋:752-763：get_claude_desktop_default_routes
    // （无参）取默认四档路由，**只在"当前没有任何已有路由"时**用默认值回填
    // （didSeedDefaultProxyRoutes：initialData.meta.claudeDesktopModelRoutes 非空
    // ⇒ 不回填——即指挥官说的「只在新建时预填，编辑已有供应商不覆盖」；上游的
    // "新建 vs 编辑"判据就是这条 meta 字段）。本表单没有 claude-desktop 专属
    // 路由面板（上游那是整块 RouteRow 编辑器），等价落点＝新建 claude-desktop
    // 供应商时把四档 env 键预进 settingsConfig 草稿；编辑已有供应商不动草稿
    // （openFor 的 provider 分支不进这里）。第一档（sonnet）带 ANTHROPIC_MODEL
    // 预填的语义在本端没有 model 输入框可承载，只落四个 env 键（差异记 README）。
    function _seedClaudeDesktopDefaults(app) {
        if (app !== "claude-desktop") return;
        var seq = ++root._liveSeq;
        Api.invoke("get_claude_desktop_default_routes")
            .catch(function () { return null; })     // 取不到就保持通用占位，不弹错
            .then(function (routes) {
                if (seq !== root._liveSeq) return;   // 窗口已关/换了对象
                if (!Array.isArray(routes) || routes.length === 0) return;
                var cfg;
                try { cfg = JSON.parse(root.configDraft); } catch (e) { cfg = {}; }
                if (!cfg.env || typeof cfg.env !== "object") cfg.env = {};
                for (var i = 0; i < routes.length; ++i) {
                    var r = routes[i];
                    if (r && typeof r.envKey === "string" && r.envKey !== "")
                        cfg.env[r.envKey] = "";      // 值留空由用户填（supports1m/
                }                                    // routeId 本端无消费点）
                var newText = JSON.stringify(cfg, null, 2);
                configDraft = newText;
                settingsTextEdit.text = newText;
            });
    }

    // ==================== V1.2：测速与模型列表 ====================
    // 从当前草稿里取 base url（键名随应用）；取不到就报"没有可测地址"。
    function _baseUrlFromDraft() {
        var cfg;
        try { cfg = JSON.parse(root.configDraft); } catch (e) { return ""; }
        if (cfg === null || typeof cfg !== "object") return "";
        var env = (cfg.env && typeof cfg.env === "object") ? cfg.env : {};
        var keys;
        if (root.appName === "codex") keys = ["base_url"];
        else if (root.appName === "gemini") keys = ["GOOGLE_GEMINI_BASE_URL"];
        else keys = ["ANTHROPIC_BASE_URL"];
        for (var i = 0; i < keys.length; ++i) {
            var v = env[keys[i]] !== undefined ? env[keys[i]] : cfg[keys[i]];
            if (typeof v === "string" && v.trim() !== "") return v.trim();
        }
        // codex 的 config 是 TOML 文本，从中抓 base_url = "…"
        if (typeof cfg.config === "string") {
            var m = cfg.config.match(/base_url\s*=\s*"([^"]+)"/);
            if (m) return m[1];
        }
        return "";
    }

    // 超时秒数照上游 EndpointSpeedTest.tsx:12-18 ENDPOINT_TIMEOUT_SECS
    function _timeoutSecsFor(app) {
        return (app === "codex" || app === "grokbuild") ? 12 : 8;
    }

    function _speedTest() {
        var url = root._baseUrlFromDraft();
        if (url === "") {
            root.speedResult = "没有可测地址：先在 settingsConfig 里填 base url。";
            return;
        }
        root.speedTesting = true;
        root.speedResult = "";
        Api.invoke("test_api_endpoints", { urls: [url],
                                           timeoutSecs: root._timeoutSecsFor(root.appName) })
            .then(function (results) {
                root.speedTesting = false;
                var list = Array.isArray(results) ? results : [];
                if (list.length === 0) { root.speedResult = "测速无结果。"; return; }
                var lines = [];
                for (var i = 0; i < list.length; ++i) {
                    var r = list[i];
                    var parts = [r.url || ""];
                    if (typeof r.latency === "number") parts.push(r.latency + " ms");
                    else parts.push("—");
                    if (r.status !== undefined && r.status !== null) parts.push("HTTP " + r.status);
                    if (r.error) parts.push(String(r.error));
                    lines.push(parts.join("  ·  "));
                }
                root.speedResult = lines.join("\n");
            })
            .catch(function (e) {
                root.speedTesting = false;
                root.speedResult = "测速失败：" + (e && e.message ? e.message : String(e));
            });
    }

    // 模型列表：agy → get_agy_models {apiKey, baseUrl}；opencode → get_opencode_models（无参）。
    // 上游消费点：GeminiFormFields.tsx:101（agy 分支）、useOmoModelSource.ts:74。
    function _fetchModels() {
        root.modelsLoading = true;
        root.modelsResult = "";
        root.modelsList = [];
        var p;
        if (root.appName === "agy") {
            var cfg = {};
            try { cfg = JSON.parse(root.configDraft); } catch (e) { cfg = {}; }
            var env = (cfg.env && typeof cfg.env === "object") ? cfg.env : cfg;
            p = Api.invoke("get_agy_models", {
                apiKey: (typeof env.GEMINI_API_KEY === "string" && env.GEMINI_API_KEY !== "")
                        ? env.GEMINI_API_KEY : null,
                baseUrl: root._baseUrlFromDraft() || null
            });
        } else if (root.appName === "opencode") {
            p = Api.invoke("get_opencode_models", {});
        } else {
            root.modelsLoading = false;
            root.modelsResult = "该应用没有模型列表命令（agy / opencode）。";
            return;
        }
        p.then(function (models) {
            root.modelsLoading = false;
            var list = Array.isArray(models) ? models : [];
            root.modelsList = list;
            if (list.length === 0) { root.modelsResult = "模型列表为空。"; return; }
            // 两分支分开拼名：agy 条目是 {id}；opencode 条目是 {providerId, modelId}，
            // 上游展示格式 `${providerId} / ${modelId}`（useOmoModelSource.ts:254-258）。
            var names = [];
            for (var i = 0; i < list.length && i < 20; ++i) {
                var m = list[i];
                if (root.appName === "agy") {
                    names.push(String(m.id !== undefined ? m.id : ""));
                } else {
                    names.push(String(m.providerId !== undefined ? m.providerId : "")
                               + " / "
                               + String(m.modelId !== undefined ? m.modelId : ""));
                }
            }
            root.modelsResult = "可用模型 " + list.length + " 个：" + names.join("、")
                                + (list.length > 20 ? " …" : "");
        }).catch(function (e) {
            root.modelsLoading = false;
            root.modelsResult = "获取模型列表失败：" + (e && e.message ? e.message : String(e));
        });
    }

    // ==================== 预览（get_provider_editor_view）====================
    // 入参键名逐字对齐 backend args.rs EditorViewArgs（camelCase rename_all）：
    //   { app, settingsConfig, category?, providerId?, meta? }
    // 可选键只在有值时传（上游 providers.ts:155 同款 spread 条件）。
    function _togglePreview() {
        if (previewExpanded) { previewExpanded = false; return; }
        previewExpanded = true;
        previewBusy = true;
        previewError = "";
        var cfg;
        try {
            cfg = JSON.parse(configDraft);
        } catch (e) {
            previewBusy = false;
            previewError = "settingsConfig 不是合法 JSON，无法预览";
            return;
        }
        var args = { app: appName, settingsConfig: cfg };
        var catIdx = categoryCombo.currentIndex;
        if (catIdx > 0) args.category = categoryCombo.model[catIdx];
        if (editingProvider) {
            args.providerId = editingProvider.id;
            if (editingProvider.meta !== undefined) args.meta = editingProvider.meta;
        }
        Api.invoke("get_provider_editor_view", args).then(function (view) {
            previewBusy = false;
            previewView = view || { settings: {}, inactive: [] };
        }).catch(function (e) {
            previewBusy = false;
            previewError = e && e.message ? e.message : String(e);
        });
    }

    // ==================== Body ====================
    ColumnLayout {
        // ⚠ 不用 anchors.fill: parent——DialogBoxCore 的 bodyLayout
        //   implicitHeight＝childrenRect.height（DialogBoxCore.qml:223），fill 形态下
        //   「容器高←childrenRect←被压扁的子项」互为因果 ⇒ 弹窗被压扁、footer 按钮
        //   横切内容中部（2026-12-28 用户截图实证）。自然堆叠自撑才是本库契约。
        spacing: Fluent.Enums.spacing.xl

        Fluent.Label {
            text: root.dialogTitle
            font.pixelSize: Fluent.Enums.typography.subtitle
            font.bold: true
        }

        Fluent.LineEdit {
            id: nameField
            Layout.fillWidth: true
            label: "名称 *"
            placeholderText: "供应商名称"
        }

        RowLayout {
            spacing: Fluent.Enums.spacing.l

            Fluent.ComboBox {
                id: categoryCombo
                Layout.preferredWidth: 200
                model: ["（不设置）", "official", "cn_official", "cloud_provider",
                        "aggregator", "third_party", "custom", "local"]
            }

            Fluent.Label {
                text: "分类（可选，对齐上游 ProviderCategory）"
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }
        }

        RowLayout {
            visible: presetCombo.presetNames.length > 0
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.l

            Fluent.ComboBox {
                id: presetCombo
                Layout.preferredWidth: 320
                // 预设名列表随当前 tab 变化；选中即填充（applyPreset）
                property var presetNames: []
                model: presetNames
                onActivated: function (index) { root.applyPreset(index); }
            }

            Fluent.Label {
                text: "从预设填充（共 " + presetCombo.presetNames.length + " 条，来自 shared/catalog）"
                wrapMode: Text.WordWrap
                Layout.fillWidth: true
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }
        }

        Fluent.LineEdit {
            id: websiteField
            Layout.fillWidth: true
            label: "网站链接（可选）"
        }

        // ---- 关键字段面板（仅 claude/gemini；数据层见 _specTable 注释块）。
        // 与下方 JSON 框同源共编辑：失焦写回、JSON 变化回刷，无双绑环。
        Repeater {
            id: fieldsRepeater
            model: root._specFields
            delegate: Fluent.LineEdit {
                required property var modelData
                Layout.fillWidth: true
                label: modelData.label
                // 初值只在创建时取一次，不留对 configDraft 的声明式绑定——
                // 之后由 _syncKeyFields 命令式改写，避免用户正在编辑时被
                // JSON 侧回刷打断（2026-12-29 拆环纪律的字段侧等价物）。
                Component.onCompleted: text = root._draftValue(modelData.key)
                onEditingFinished: root._setDraftValue(modelData.key, text)
            }
        }

        Fluent.Label {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
            visible: root._specFields.length > 0
            text: "上方字段与下方 JSON 是同一份配置的两个入口：字段失焦即写入 JSON，JSON 改完看字段回显。"
        }

        Fluent.Label {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
            text: root.appName === "codex"
                  ? "settingsConfig。codex：{ auth: {...}, config: \"config.toml 原文\" }（对齐上游 CodexProviderPreset 的 auth/config 字段）。"
                  : root.appName === "gemini"
                    ? "settingsConfig（JSON 对象）。gemini：env 对象内放 GOOGLE_GEMINI_BASE_URL / GEMINI_API_KEY / GEMINI_MODEL（对齐上游预设与 backend json_to_env）。"
                    : root.appName === "claude"
                      ? "settingsConfig（JSON 对象）。claude 常用 env.ANTHROPIC_BASE_URL / ANTHROPIC_API_KEY。"
                      : "settingsConfig（JSON 对象）。按该应用的配置格式填写。"
        }

        // ⚠ 光标延迟根因修复（2026-12-29 用户报「设置 JSON 区打字卡顿」）：旧形态
        //   `text: root.configDraft` ＋ `onTextEdited: root.configDraft = text` 构成
        //   声明式双向绑定环——每键触发链＝TextEdit.text changed → onTextEdited →
        //   configDraft 赋值 → `text:` 绑定重算并回写 textEdit.text；叠加弹窗
        //   DialogBoxCore bodyLayout implicitHeight=childrenRect.height 的整窗联动，
        //   按键延迟感来自这条环。改为单向流：编辑器为唯一事实源（不再绑定 text），
        //   onTextEdited 命令式同步 configDraft 供保存/预览消费；所有程序性写入点
        //   （openFor/applyPreset/_loadEditorView/_readLiveForCurrent/
        //   _seedClaudeDesktopDefaults）一律直写 settingsTextEdit.text，保证显示与
        //   草稿始终一致。回归断言见 tests/smoke/smoke-provider-textedit-delay.mjs。
        Fluent.TextEdit {
            id: settingsTextEdit
            Layout.fillWidth: true
            Layout.preferredHeight: 180
            multilineType: Fluent.Enums.input.multiline_plain
            onTextEdited: root.configDraft = settingsTextEdit.text
        }

        RowLayout {
            spacing: Fluent.Enums.spacing.l

            Fluent.Button {
                text: root.previewExpanded ? "收起预览" : "预览生效配置"
                enabled: !root.previewBusy
                onClicked: root._togglePreview()
            }

            // 着色豁免（§6.3-2b 非"错误兜底条"用途）：这是**行内进度指示**——
            // previewBusy 期间显示"生成中…"、完毕显示 warning 级预览错误，与按钮同行。
            // AppErrorNotice 是整块兜底条（常驻+不可关+可展开），语义与排版都不合；
            // 且它带 elide 单行截断，兜底条的多行折行反而会改变既有观感 ⇒ 保留。
            Fluent.Label {
                visible: root.previewBusy || root.previewError !== ""
                text: root.previewBusy ? "生成中…" : root.previewError
                elide: Text.ElideRight
                Layout.fillWidth: true
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.statusLevel
                    .getColorByLevel(Fluent.Enums.statusLevel.warning)
            }
        }

        RowLayout {
            spacing: Fluent.Enums.spacing.l

            Fluent.Button {
                text: root.speedTesting ? "测速中…" : "端点测速"
                enabled: !root.speedTesting
                onClicked: root._speedTest()
            }

            // 模型列表（仅 agy / opencode 有对应命令，见 _fetchModels）
            Fluent.Button {
                visible: root.appName === "agy" || root.appName === "opencode"
                text: root.modelsLoading ? "获取中…" : "获取模型列表"
                enabled: !root.modelsLoading
                onClicked: root._fetchModels()
            }

            Fluent.Label {
                visible: root.modelsResult !== ""
                text: root.modelsResult
                wrapMode: Text.WordWrap
                Layout.fillWidth: true
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }
        }

        // 测速结果（EndpointLatencyResult 逐条：延迟 ms / HTTP 状态 / 错误文本）
        Fluent.Label {
            visible: root.speedResult !== ""
            text: root.speedResult
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.captionCompact
            font.family: Fluent.Enums.fontMonospace
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // 只读预览（get_provider_editor_view 的 settings + inactive；对齐上游
        // CommonConfigEditor 的"编辑器底部 JSON"语义的最小版本——不做三方合并差异）
        ColumnLayout {
            id: previewCol
            visible: root.previewExpanded
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true

            readonly property var view: root.previewView

            Fluent.Label {
                visible: root.previewView !== null && (root.previewView.inactive || []).length > 0
                text: "以下字段行里存着、但不随切换生效："
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }
            Repeater {
                model: root.previewView !== null ? (root.previewView.inactive || []) : []
                delegate: Fluent.Label {
                    required property int index
                    required property var modelData
                    Layout.fillWidth: true
                    text: "  · " + (modelData.path || []).join(".") + " = "
                          + JSON.stringify(modelData.value !== undefined ? modelData.value : null)
                    elide: Text.ElideRight
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    font.family: Fluent.Enums.fontMonospace
                    customTextColor: Fluent.Enums.secondaryForeground
                }
            }
            Fluent.TextEdit {
                Layout.fillWidth: true
                Layout.preferredHeight: 120
                multilineType: Fluent.Enums.input.multiline_plain
                readOnly: true
                text: root.previewView !== null
                      ? JSON.stringify(root.previewView.settings || {}, null, 2) : ""
            }
        }

        // P0-A 试点：手拼红字 Label → Components.AppErrorNotice（可见性条件不变）。
        // 审计①判定：**合规（用户文案/混源）**，不拆。errorMessage 来源混合：
        // :214「读取实时配置失败…」与 :702 校验文案为用户可读，:696 result.message
        // 为后端原文。拆 detail 会截断用户句子 ⇒ 保持原样。
        Components.AppErrorNotice {
            visible: root.errorMessage !== ""
            Layout.fillWidth: true
            message: root.errorMessage
        }

    }

    // ==================== Footer ====================
    footer: Component {
        Row {
            spacing: Fluent.Enums.spacing.l

            Fluent.Button {
                text: root.busy ? "保存中..." : "保存"
                style: Fluent.Enums.button.style_primary
                enabled: !root.busy
                width: Fluent.Enums.dialog.buttonWidth
                height: Fluent.Enums.dialog.buttonHeight
                onClicked: root._save()
            }
            Fluent.Button {
                text: "取消"
                style: Fluent.Enums.button.style_default
                width: Fluent.Enums.dialog.buttonWidth
                height: Fluent.Enums.dialog.buttonHeight
                onClicked: root.close()
            }
        }
    }

    // ==================== 逻辑 ====================
    // 校验对齐 backend/src/services/provider/mod.rs validate_provider_settings：
    // claude/gemini：settingsConfig 为对象；codex：必须有 auth（对象），config 为字符串。
    function _validate() {
        var name = nameField.text.trim();
        if (name === "") return "名称必填";
        var cfg;
        try {
            cfg = JSON.parse(root.configDraft);
        } catch (e) {
            return "settingsConfig 不是合法 JSON：" + e.message;
        }
        if (typeof cfg !== "object" || cfg === null || Array.isArray(cfg))
            return "settingsConfig 必须是 JSON 对象";
        if (root.appName === "codex") {
            if (typeof cfg.auth !== "object" || cfg.auth === null || Array.isArray(cfg.auth))
                return "Codex：缺少 auth 配置（必须是 JSON 对象，可为空 {}）";
            if (cfg.config !== undefined && cfg.config !== null && typeof cfg.config !== "string")
                return "Codex：config 字段必须是字符串（config.toml 原文）";
        } else if (root.appName === "gemini") {
            if (cfg.env !== undefined && (typeof cfg.env !== "object" || cfg.env === null || Array.isArray(cfg.env)))
                return "Gemini：env 必须是 JSON 对象";
            if (cfg.config !== undefined && cfg.config !== null
                && !(typeof cfg.config === "object" && !Array.isArray(cfg.config)))
                return "Gemini：config 必须是 JSON 对象或省略";
        }
        return "";
    }

    // 上游 Provider serde（backend/src/provider.rs）：id/name/settingsConfig 必填；
    // inFailoverQueue 有 default。新增时前端生成 id（DB 按 id upsert）。
    function _newId(name) {
        return "provider-" + Date.now().toString(36) + "-" + (++_idSeq);
    }

    property int _idSeq: 0

    function _buildProvider() {
        var base = root.editingProvider || {};
        var provider = {
            id: root.editingProvider ? root.editingProvider.id : root._newId(nameField.text.trim()),
            name: nameField.text.trim(),
            settingsConfig: JSON.parse(root.configDraft),
            // 后端 save_provider 是整行 UPDATE（不做字段合并），读取时带回的可选字段必须原样回传，
            // 否则编辑保存会把 created_at/sort_index 抹成 NULL（backend dao/providers.rs:460-490）。
            inFailoverQueue: base.inFailoverQueue === true,
            createdAt: base.createdAt !== undefined ? base.createdAt : null,
            sortIndex: base.sortIndex !== undefined ? base.sortIndex : null,
            notes: base.notes !== undefined ? base.notes : null,
            icon: base.icon !== undefined ? base.icon : null,
            iconColor: base.iconColor !== undefined ? base.iconColor : null,
            meta: base.meta !== undefined ? base.meta : null
        };
        var catIdx = categoryCombo.currentIndex;
        provider.category = catIdx > 0 ? categoryCombo.model[catIdx] : null;
        var site = websiteField.text.trim();
        provider.websiteUrl = site !== "" ? site : (base.websiteUrl !== undefined ? base.websiteUrl : null);
        return provider;
    }

    function _onSaved(result) {
        root.busy = false;
        if (result && result.ok) {
            root.saved();
            root.close();
        } else {
            root.errorMessage = (result && result.message) ? result.message : "保存失败";
        }
    }

    function _save() {
        var err = root._validate();
        if (err !== "") { root.errorMessage = err; return; }
        root.errorMessage = "";
        root.busy = true;
        var provider = root._buildProvider();
        var p = Promise.resolve();
        if (root.editingProvider) {
            // 键名对齐上游 providers.ts update：{ provider, app, originalId }
            p = Api.invoke("update_provider", { provider: provider, app: root.appName,
                                                originalId: root.editingProvider.id });
        } else {
            // 键名对齐上游 providers.ts add：{ provider, app }
            p = Api.invoke("add_provider", { provider: provider, app: root.appName });
        }
        p.then(function () {
            root._onSaved({ ok: true });
        }).catch(function (e) {
            root._onSaved({ ok: false, message: e && e.message ? e.message : String(e) });
        });
    }
}