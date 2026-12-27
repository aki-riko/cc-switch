.pragma library

// Usage 页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// fixtures 形状逐字段对齐上游 src/types/usage.ts（UsageSummary / DailyStats /
// UsageSummaryByApp），命令名与参数键对齐 src/lib/api/usage.ts 原文：
//   get_usage_summary       { startDate?, endDate?, appType?, providerName?, model? } → UsageSummary
//   get_usage_trends        { startDate?, endDate?, appType?, ... }                  → DailyStats[]
//   get_usage_summary_by_app{ startDate?, endDate?, providerName?, model? }          → UsageSummaryByApp[]
//   get_model_pricing       （无参）                                                → ModelPricingInfo[]
//   get_provider_stats      { startDate?, endDate?, appType?, providerName?, model? } → ProviderStats[]
// totalCost 等金额字段上游是 string（serde decimal），mock 同样给字符串。

var _registered = false;

function register() {
    if (_registered) return;
    _registered = true;
    // 动态引入 api.js 会在 .pragma library 间形成循环；调用方（页面 Component.onCompleted）
    // 先 import api.js 再调本函数注册，这里用全局约定避免直接依赖：
    var api = _api();
    api.registerMock("get_usage_summary", summary);
    api.registerMock("get_usage_trends", trends);
    api.registerMock("get_usage_summary_by_app", summaryByApp);
    api.registerMock("get_model_pricing", modelPricing);
    api.registerMock("get_provider_stats", providerStats);
    api.registerMock("get_model_stats", modelStats);
    api.registerMock("get_request_logs", requestLogs);
    api.registerMock("get_pricing_model_source", pricingModelSource);
    api.registerMock("set_pricing_model_source", setPricingModelSource);
    api.registerMock("get_models_dev_sync_config", modelsDevSyncConfig);
    api.registerMock("get_request_detail", requestDetail);
    api.registerMock("open_app_config_folder", openAppConfigFolder);
    // A 类第二批（2026-12-26）：定价面板的写路径与空态同步按钮。
    // ⚠ 前三条在 backend host/mod.rs **尚未注册**（backend 会话补 reg! 中）——
    // mock 先行是为了让面板在 qmllint／独立预览与 route-smoke 下可跑通全链路；
    // 真后端未注册时 reject 走页面 toast（见 PricingPanelDialog 头注释）。
    api.registerMock("update_model_pricing", updateModelPricing);
    api.registerMock("delete_model_pricing", deleteModelPricing);
    api.registerMock("save_models_dev_sync_config", saveModelsDevSyncConfig);
    api.registerMock("sync_session_usage", syncSessionUsage);
}

// api.js 在 qml/lib/ 下；本文件经 import "../../lib/api.js" as Api 由页面注入，
// 但 mock.js 自身拿不到该引用——改为由页面在 register(Api) 传入。为兼容两种用法，
// register(apiOptional) 可直接收 api 模块对象。
function _apiHolder() { return null; }
function _api() {
    if (_apiHolder._v) return _apiHolder._v;
    // 兜底：V4 中同进程 import 的库互相不可见，正常路径是 register(Api)。
    throw new Error("usage mock: 请先调用 Mock.register(Api)");
}

function registerWith(api) {
    _apiHolder._v = api;
    register();
}

// ==================== fixtures ====================

function _daysAgo(n) {
    var d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

function _dateStr(ms) {
    var d = new Date(ms);
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    if (m.length < 2) m = "0" + m;
    if (day.length < 2) day = "0" + day;
    return d.getFullYear() + "-" + m + "-" + day;
}

// 确定性伪随机（同一输入同一输出，qmllint/node 皆可复算）
function _pseudo(i, seed) {
    var x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    return x - Math.floor(x);
}

function _summaryFor(appType, startMs, endMs, seed) {
    var spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000));
    var base = spanDays * 40 + 120;
    var requests = Math.round(base * (appType === "codex" ? 0.6 : appType === "all" ? 1.0 : 0.8));
    var inputTokens = requests * 3100 + Math.round(_pseudo(seed, 1) * 5000);
    var outputTokens = Math.round(requests * 820 + _pseudo(seed, 2) * 2000);
    var cacheRead = Math.round(inputTokens * 0.42);
    var cacheCreation = Math.round(inputTokens * 0.11);
    var cost = (inputTokens * 3 / 1e6 + outputTokens * 15 / 1e6).toFixed(4);
    return {
        totalRequests: requests,
        totalCost: cost,
        totalInputTokens: inputTokens,
        totalOutputTokens: outputTokens,
        totalCacheCreationTokens: cacheCreation,
        totalCacheReadTokens: cacheRead,
        successRate: 0.97 + _pseudo(seed, 3) * 0.025,
        realTotalTokens: inputTokens + outputTokens + cacheCreation + cacheRead,
        cacheHitRate: cacheRead / (inputTokens + cacheCreation + cacheRead),
    };
}

function summary(args) {
    var a = args || {};
    var appType = a.appType || "all";
    var end = a.endDate || Date.now();
    var start = a.startDate || _daysAgo(7);
    return _summaryFor(appType, start, end, appType.length);
}

function trends(args) {
    var a = args || {};
    var appType = a.appType || "all";
    var end = a.endDate || Date.now();
    var start = a.startDate || _daysAgo(7);
    var days = Math.max(1, Math.min(60, Math.round((end - start) / 86400000)));
    var out = [];
    for (var i = days - 1; i >= 0; i--) {
        var ms = _daysAgo(i);
        var s = _summaryFor(appType, ms, ms + 86400000, appType.length + i);
        out.push({
            date: _dateStr(ms),
            requestCount: s.totalRequests,
            totalCost: s.totalCost,
            totalTokens: Math.round(s.totalRequests * 3900),
            totalInputTokens: s.totalInputTokens,
            totalOutputTokens: s.totalOutputTokens,
            totalCacheCreationTokens: s.totalCacheCreationTokens,
            totalCacheReadTokens: s.totalCacheReadTokens,
        });
    }
    return out;
}

function summaryByApp(_args) {
    // 上游 UsageSummaryByApp：{ appType, summary }；dashboard 把 claude-desktop 折进 claude。
    var apps = ["claude", "codex", "gemini"];
    return apps.map(function (app) {
        return { appType: app, summary: _summaryFor(app, _daysAgo(7), Date.now(), app.length) };
    });
}
// ModelPricingInfo（backend/src/services/model_pricing.rs:32-40，serde camelCase）：
// { modelId, displayName, inputCostPerMillion, outputCostPerMillion,
//   cacheReadCostPerMillion, cacheCreationCostPerMillion }——金额均为 string。
// 上游 usage.ts:166-167 invoke("get_model_pricing") 无参。
// ⚠ 数据源改读 _pricingStore（本文件 A 类第二批节），令定价面板的增删改能在
// mock 下产生可见的列表变化；样本内容与原固定数组逐字相同。
function modelPricing(_args) {
    return _modelPricingList();
}

// ProviderStats（backend/src/services/usage_stats.rs:120-150，serde camelCase，16 字段）。
// 页面只消费四列口径（providerName/providerId、requestCount、totalCost、totalTokens），
// 其余 12 个速度/首字类字段仍按结构给全（含两个可空 firstToken 中位数），保证
// 「页面读到什么」与真实 backend 返回形状一致。金额上游为 string。
function providerStats(args) {
    var a = args || {};
    var appType = a.appType || "all";
    var rows = [
        { providerId: "claude-official", appType: "claude", providerName: "Claude Official" },
        { providerId: "claude-kimi", appType: "claude", providerName: "Kimi" }
    ];
    if (appType === "codex") rows = [{ providerId: "codex-openai", appType: "codex", providerName: "OpenAI" }];
    return rows.map(function (r, i) {
        var s = _summaryFor(r.appType, a.startDate || _daysAgo(7), a.endDate || Date.now(), r.providerName.length + i);
        return Object.assign({}, r, {
            requestCount: s.totalRequests,
            totalTokens: s.realTotalTokens,
            totalCost: s.totalCost,
            successRate: s.successRate,
            avgLatencyMs: 900 + i * 250,
            cacheReadTokens: s.totalCacheReadTokens,
            cacheableInputTokens: s.totalInputTokens + s.totalCacheCreationTokens + s.totalCacheReadTokens,
            speedOutputTokens: 1200 + i * 300,
            speedGenerationMs: 8000 + i * 900,
            estSpeedOutputTokens: 800 + i * 100,
            estSpeedDurationMs: 15000 + i * 1200,
            firstTokenMedianMs: i === 0 ? 640 : null,
            estFirstTokenMedianMs: i === 0 ? null : 820
        });
    });
}

// ModelStats（backend/src/services/usage_stats.rs:319-339，serde camelCase，14 字段）。
// 页面消费八列口径（模型/请求数/成本/Tokens/命中率分子分母/成功率/速度四元组/首字双值）。
// 边界样本刻意覆盖：①est 回落形态（无精确速度、无精确首字 ⇒ 页面显示 ≈前缀）；
// ②无可缓存输入（cacheableInputTokens=0 ⇒ 命中率显示「—」）；③大 Tokens 值（触发 K/M 压缩）。
// 金额与 firstToken 的可空性均照真实结构给全。
function modelStats(args) {
    var a = args || {};
    var appType = a.appType || "all";
    var rows;
    if (appType === "codex") {
        rows = [
            { model: "gpt-5-codex", estShape: true, bigTokens: true },
            { model: "o4-mini", noCache: true }
        ];
    } else {
        rows = [
            { model: "claude-sonnet-4-5", bigTokens: true },
            { model: "claude-opus-4-1" },
            { model: "kimi-k2", estShape: true },
            { model: "qwen3-coder", noCache: true }
        ];
    }
    return rows.map(function (r, i) {
        var s = _summaryFor(r.model.length + i, a.startDate || _daysAgo(7), a.endDate || Date.now(), r.model.length + i);
        var out = {
            model: r.model,
            requestCount: s.totalRequests,
            totalTokens: s.realTotalTokens * (r.bigTokens ? 12 : 1),
            totalCost: s.totalCost,
            avgCostPerRequest: String((Number(s.totalCost) / Math.max(1, s.totalRequests)).toFixed(6)),
            successRate: s.successRate * 100,                       // f32 百分数值（页面 toFixed 直接拼 %）
            cacheReadTokens: r.noCache ? 0 : s.totalCacheReadTokens,
            cacheableInputTokens: r.noCache ? 0
                : (s.totalInputTokens + s.totalCacheCreationTokens + s.totalCacheReadTokens),
            speedOutputTokens: 1500 + i * 200,
            speedGenerationMs: r.estShape ? 0 : 9000 + i * 800,     // 0 ⇒ 精确速度 null ⇒ 走估算
            estSpeedOutputTokens: 900 + i * 100,
            estSpeedDurationMs: 16000 + i * 1100,
            firstTokenMedianMs: r.estShape ? null : (600 + i * 80),
            estFirstTokenMedianMs: r.estShape ? (700 + i * 60) : null
        };
        return out;
    });
}

// ==================== V1.3 第 6/7 项：请求日志 / 计费来源 / 目录同步配置 ====================
//
// get_request_logs（分页）——契约逐字段照 backend/src/services/usage_stats.rs：
//   入参 { filters: LogFilters, page, pageSize }（host/args.rs:468-478；
//        LogFilters 六键均 Option：appType/providerName/model/statusCode/startDate/endDate）
//   返回 PaginatedLogs{ data: RequestLogDetail[], total, page, pageSize }（:356-361）
//   RequestLogDetail 取页面展示的字段（:365-400 serde camelCase）：requestId、
//   providerId/providerName(可空)、appType、model、freshInputTokens、outputTokens、
//   cacheReadTokens、totalCostUsd(string)、latencyMs、durationMs(可空)、
//   firstTokenMs(可空)、createdAt(Unix 秒)。
// 语义要点：分页在后端做——本 handler 按 filters 过滤后切片，故切 appType 或翻页
// 时 total 与数据都随之变化，页面无需缓存全量。
var _logSeed = [
    { requestId: "req-1", providerId: "claude-official", providerName: "Claude Official",
      appType: "claude", model: "claude-sonnet-4-5", totalCostUsd: "0.0231",
      freshInputTokens: 1520, outputTokens: 860, cacheReadTokens: 4096 },
    { requestId: "req-2", providerId: "claude-kimi", providerName: "Kimi",
      appType: "claude", model: "kimi-k2", totalCostUsd: "0.0042",
      freshInputTokens: 640, outputTokens: 310, cacheReadTokens: 0 },
    { requestId: "req-3", providerId: "codex-openai", providerName: "OpenAI",
      appType: "codex", model: "gpt-5-codex", totalCostUsd: "0.0871",
      freshInputTokens: 3100, outputTokens: 1450, cacheReadTokens: 2048 },
    // providerName 缺失（Rust skip_serializing_if 会省略该键）→ 页面须回落 providerId
    { requestId: "req-4", providerId: "local-ollama", appType: "codex",
      model: "qwen3-coder", totalCostUsd: "0", freshInputTokens: 0,
      outputTokens: 0, cacheReadTokens: 0 },
    { requestId: "req-5", providerId: "claude-official", providerName: "Claude Official",
      appType: "claude", model: "claude-opus-4-1", totalCostUsd: "0.1520",
      freshInputTokens: 5200, outputTokens: 2300, cacheReadTokens: 8192 }
];

function requestLogs(args) {
    var a = args || {};
    var f = a.filters || {};
    var pageSize = (typeof a.pageSize === "number" && a.pageSize > 0) ? a.pageSize : 20;
    var page = (typeof a.page === "number" && a.page >= 0) ? a.page : 0;
    if (a.filters !== undefined && typeof f !== "object") throw new Error("get_request_logs: filters 须为对象");
    var rows = _logSeed.map(function (r, i) {
        var out = Object.assign({}, r);
        // 可选字段按真实形状给出（有值/为空两种都要覆盖，页面两处做了回落分支）
        out.createdAt = Math.floor(Date.now() / 1000) - i * 1800;
        out.latencyMs = 900 + i * 250;
        out.durationMs = (i % 2 === 0) ? (2400 + i * 300) : null;   // 一半有 duration 一半没有
        out.firstTokenMs = (i === 3) ? null : (520 + i * 90);        // 一条无首字（流式外场景）
        out.statusCode = 200;
        return out;
    });
    // filters 过滤（Option 语义：缺省键即不过滤；statusCode 为数值比较）
    if (f.appType) rows = rows.filter(function (r) { return r.appType === f.appType; });
    if (f.providerName) rows = rows.filter(function (r) { return r.providerName === f.providerName; });
    if (f.model) rows = rows.filter(function (r) { return r.model === f.model; });
    if (f.statusCode != null) rows = rows.filter(function (r) { return r.statusCode === f.statusCode; });
    var total = rows.length;
    var data = rows.slice(page * pageSize, page * pageSize + pageSize);
    return { data: data, total: total, page: page, pageSize: pageSize };
}

// get_pricing_model_source —— host/mod.rs:1020 reg!；入参 PricingModelSourceArgs
// { appType: String }（args.rs:432-434，**必填单键**）；返回 **String**
// （host 侧 AppType::from_str + DAO 取库内值；上游 proxy.ts:167-169 同签名）。
// 值域按上游归一：「request」原样，其余一律视作 response（PricingConfigPanel.tsx:124-127）。
// 计费来源的可变 store ＋写路径（set_pricing_model_source，host/mod.rs:1166 reg!；
// 参数键 {appType, value}——backend host/args.rs:1113 SetPricingModelSourceArgs
// ＋上游 proxy.ts:173 同形）。只读查询改读本 store ⇒ 编辑面板保存后回读可见变化。
var _billingSourceStore = { claude: "request", codex: "response" };

function pricingModelSource(args) {
    var a = args || {};
    if (!a.appType) throw new Error("get_pricing_model_source: 缺少 appType");
    var v = _billingSourceStore[a.appType];
    return (v === "request") ? "request" : "response";
}

function setPricingModelSource(args) {
    var a = args || {};
    if (!a.appType) throw new Error("set_pricing_model_source: 缺少 appType");
    if (a.value !== "request" && a.value !== "response")
        throw new Error("set_pricing_model_source: value 须为 request|response，收到 " + String(a.value));
    _billingSourceStore[a.appType] = a.value;
    return true;
}

// get_models_dev_sync_config —— 返回 ModelsDevSyncState{config, configPath}
// （backend/src/services/model_pricing.rs:121-123；config 为 ModelsDevSyncConfig
//  :64-78 serde camelCase）。lastSyncAt 是 Unix **秒**（Rust i64，与上游一致）。
function modelsDevSyncConfig(_args) {
    return {
        config: Object.assign({}, _syncStore),
        configPath: "<mock>/model-pricing.json"
    };
}

// open_app_config_folder —— 无参、返回 bool（backend host/mod.rs:1828 reg_sync!；
// 上游 lib/api/settings.ts:176-178 亦为无参 invoke）。mock 只需存在且可解析：
// 页面上「打开目录」按钮的成功路径不读返回值（失败才提示），故返回 true 即可。
// ⚠ 本函数**必须与 :31 的 registerMock 同名存在**——漏定义时 QML 报的是
// 「ReferenceError: openAppConfigFolder is not defined」（route-smoke judge 抓到），
// 静态七门禁与 check-mock-scope 都不查这种「注册了但没写函数」的形态。
function openAppConfigFolder(_args) {
    return true;
}

// ==================== A 类第二批（2026-12-26）：定价写路径与手动同步 ====================
//
// update_model_pricing —— 上游 lib/api/usage.ts:170-184 updateModelPricing 六键
// {modelId,displayName,inputCost,outputCost,cacheReadCost,cacheCreationCost}；
// backend commands/usage.rs 同名命令（Tauri lib.rs:1932 挂 update_model_pricing）。
// mock 语义：modelId 已存在则改价，否则追加（与真库 upsert 行为同向）。
var _pricingStore = [
    { modelId: "claude-sonnet-4.5", displayName: "Claude Sonnet 4.5",
      inputCostPerMillion: "3.00", outputCostPerMillion: "15.00",
      cacheReadCostPerMillion: "0.30", cacheCreationCostPerMillion: "3.75" },
    { modelId: "gpt-5.2", displayName: "GPT-5.2",
      inputCostPerMillion: "1.75", outputCostPerMillion: "14.00",
      cacheReadCostPerMillion: "0.18", cacheCreationCostPerMillion: "2.19" },
    // displayName 为 null 的样本：面板模型列须回落显示 modelId（上游 :521-533 双 span）
    { modelId: "gemini-4-hydrogen", displayName: null,
      inputCostPerMillion: "1.25", outputCostPerMillion: "5.00",
      cacheReadCostPerMillion: "0.13", cacheCreationCostPerMillion: "1.25" }
];

function _pricingFind(modelId) {
    for (var i = 0; i < _pricingStore.length; i++)
        if (_pricingStore[i].modelId === modelId) return i;
    return -1;
}

// get_model_pricing 改为读同一份可变 store，令「新增/编辑/删除后列表随之变」可被冒烟验证。
function _modelPricingList() {
    return _pricingStore.map(function (r) { return Object.assign({}, r); });
}

function updateModelPricing(args) {
    var a = args || {};
    var id = String(a.modelId || "");
    if (!id) throw new Error("update_model_pricing: 缺少 modelId");
    var row = {
        modelId: id,
        displayName: String(a.displayName || "") || null,
        inputCostPerMillion: String(a.inputCost ?? ""),
        outputCostPerMillion: String(a.outputCost ?? ""),
        cacheReadCostPerMillion: String(a.cacheReadCost ?? ""),
        cacheCreationCostPerMillion: String(a.cacheCreationCost ?? "")
    };
    var idx = _pricingFind(id);
    if (idx >= 0) _pricingStore[idx] = row; else _pricingStore.push(row);
    return true;
}

function deleteModelPricing(args) {
    var a = args || {};
    var idx = _pricingFind(String(a.modelId || ""));
    if (idx >= 0) _pricingStore.splice(idx, 1);
    return true;
}

// save_models_dev_sync_config —— 整对象提交（上游 usage.ts:190-196）。
// 只回写 autoSyncEnabled 一项即可满足面板开关；其余键原样保留。
function saveModelsDevSyncConfig(args) {
    var cfg = (args && args.config) || {};
    _syncStore.autoSyncEnabled = !!cfg.autoSyncEnabled;
    return true;
}
var _syncStore = {
    source: "models.dev",
    autoSyncEnabled: true,
    includeCommonModels: true,
    selectedModelKeys: ["claude-sonnet-4-5", "gpt-5-codex"],
    excludedCommonModelKeys: [],
    lastSyncAt: Math.floor(Date.now() / 1000) - 3600,
    lastSyncError: null
};

// sync_session_usage —— 无参（上游 usage.ts:218-220）；返回 SessionSyncResult
// （backend services/session_usage.rs:32-39，serde camelCase）。errors 是 **string[]**，
// 故 mock 给空数组并给非零计数——面板的成功文案 {{imported}}/{{files}}/{{errors}} 三插位
// 都能被真实填充（errors.length===0 显示 0 也是合法取值）。
function syncSessionUsage(_args) {
    return { imported: 3, skipped: 1, filesScanned: 7,
             suspectedDuplicates: 0, deferredFiles: 0, errors: [] };
}

// ==================== V1.3：请求详情（get_request_detail）====================
// 契约：{ requestId } → RequestLog | null（上游 lib/api/usage.ts:162-164）。
// **backend host/mod.rs 未注册该命令**（commands/usage.rs:174 本体在、Tauri lib.rs:1930
// 挂着，host 适配层缺 reg!），故真实后端下会 reject「未注册的命令」——本 mock 只为
// 让页面与对话框在联调前可见可验，形状照上游 types/usage.ts:3-35。
// 三条边界样本刻意覆盖：①req-2 无 providerName/firstTokenMs/durationMs（会话日志形态，
// dataSource 非 proxy ⇒ 走估算分支）；②req-4 totalCostUsd "0"（未定价路径）；
// ③req-5 pricingTier "fast,long_context" + costMultiplier "1.5"（加价档位行全出）。
function requestDetail(args) {
    var a = args || {};
    if (!a.requestId) throw new Error("get_request_detail: 缺少 requestId");
    var base = _logSeed.filter(function (r) { return r.requestId === a.requestId; })[0];
    if (!base) return null;                                  // 未知 id → null（上游同款）
    var idx = _logSeed.indexOf(base);
    var common = {
        requestId: base.requestId,
        providerId: base.providerId,
        appType: base.appType,
        model: base.model,
        inputTokens: base.freshInputTokens + 512,           // 与 freshInputTokens 不同 ⇒ 缓存包含态
        freshInputTokens: base.freshInputTokens,
        outputTokens: base.outputTokens,
        cacheReadTokens: base.cacheReadTokens,
        cacheCreationTokens: idx * 128,
        inputCostUsd: "0.0041",
        outputCostUsd: "0.0093",
        cacheReadCostUsd: "0.0012",
        cacheCreationCostUsd: "0.0030",
        totalCostUsd: base.totalCostUsd,
        isStreaming: true,
        latencyMs: 900 + idx * 250,
        statusCode: 200,
        createdAt: Math.floor(Date.now() / 1000) - idx * 1800,
        costMultiplier: "1"
    };
    if (idx === 1) {
        // 会话日志导入形态：无 providerName、无首字/耗时、dataSource 非 proxy
        return Object.assign(common, { dataSource: "session-import" });
    }
    if (idx === 3) {
        // 未定价样本：总额 0（对话框应显示「未定价」而非 $0.0000）
        return Object.assign(common, { dataSource: "proxy", errorMessage: "upstream returned 429 too_many_requests" });
    }
    if (idx === 4) {
        // 加价档位与倍率全开的样本
        return Object.assign(common, {
            dataSource: "proxy",
            providerName: base.providerName,
            firstTokenMs: 610,
            durationMs: 2400,
            pricingTier: "fast,long_context",
            costMultiplier: "1.5",
            reasoningEffort: "high",
            requestModel: "claude-opus-4-1-20250805"
        });
    }
    return Object.assign(common, { dataSource: "proxy", providerName: base.providerName, firstTokenMs: 520, durationMs: 2100 });
}
