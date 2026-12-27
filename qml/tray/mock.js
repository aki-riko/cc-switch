.pragma library

// Tray 面板 mock：仅当无 backend 上下文时由 api.js 使用（见 docs/CONTRACT.md §3）。
// 命令名照抄上游 src/tray-panel/api.ts 的 trayPanelApi 与 usageApi（UsageTab 数据源）：
//   tray_panel_state    → invoke("tray_panel_state")                       → TrayPanelState
//   tray_panel_action   → invoke("tray_panel_action", { id })              → void
//                         底部按钮上游即 action("show_main") / action("quit")
//                         （TrayPanel.tsx:1583-1590 FooterButton onClick）。
//   get_usage_summary   → invoke("get_usage_summary", { startDate, endDate,
//                         appType, providerName, model })（lib/api/usage.ts:59）
//                         → UsageSummary（types/usage.ts）
// TrayPanelState/PanelApp/PanelRow/UsageSummary 字段对照 api.ts:66-113 与 types/usage.ts。

var _mockReady = false;

var _apps = [
    {
        app: "claude",
        name: "Claude",
        current: "Kimi",
        mode: "route",
        modeKind: "route",
        header: null,
        checkedText: null,
        attention: null,
        quota: {
            lines: [
                { text: "5h 剩余 62%", shortLabel: "5h", left: 62, warn: false,
                  resetsAt: null, windowSeconds: 18000, emphasis: "62%" }
            ],
            note: null,
            resetCredits: null
        },
        addId: null,
        addText: "添加供应商",
        rows: [
            { kind: "provider", id: "prov:claude-kimi", text: "Kimi", enabled: true,
              checked: true, provider: { name: "Kimi", hint: null, icon: null,
                                         iconColor: null, quota: null } },
            { kind: "provider", id: "prov:claude-official", text: "Claude Official", enabled: true,
              checked: false, provider: { name: "Claude Official", hint: null, icon: null,
                                          iconColor: null, quota: null } }
        ]
    }
];

var _summary = {
    totalRequests: 128,
    totalCost: "$0.42",
    totalInputTokens: 150000,
    totalOutputTokens: 32000,
    totalCacheCreationTokens: 0,
    totalCacheReadTokens: 40000,
    successRate: 96.1,
    realTotalTokens: 222000,
    cacheHitRate: 21.1
};

// B4 事件 `tray-refresh-requested` 的手动触发入口（node 冒烟/无头调试用）：
// TrayPanel 订阅它并重拉 tray_panel_state。真实路径由 backend 经 bridge 的
// event 信号投递（headless 下 update_tray_menu 改为发该事件、恒返 true）。
var _eventHandlers = {};

function emitTrayRefresh(payload) {
    var list = _eventHandlers["tray-refresh-requested"] || [];
    for (var i = 0; i < list.length; ++i) list[i](payload === undefined ? {} : payload);
    return list.length;
}

function onTrayRefresh(handler) {
    if (!_eventHandlers["tray-refresh-requested"]) _eventHandlers["tray-refresh-requested"] = [];
    _eventHandlers["tray-refresh-requested"].push(handler);
    return function unsubscribe() {
        var list = _eventHandlers["tray-refresh-requested"];
        var at = list ? list.indexOf(handler) : -1;
        if (at >= 0) list.splice(at, 1);
    };
}

// 面板状态被重拉的次数（冒烟断言事件确实驱动了 load）。
var _panelStateLoads = 0;

function installMock(Api) {
    Api.registerMock("__test_resetPanelLoadCount", function () {
        _panelStateLoads = 0;
        return _panelStateLoads;
    });
    Api.registerMock("tray_panel_state", function () {
        _panelStateLoads += 1;
        return JSON.parse(JSON.stringify({
            problems: [],
            feedback: null,
            apps: _apps,
            lightweight: false,
            quitHint: null
        }));
    });
    Api.registerMock("tray_panel_action", function (args) {
        var id = args && args.id;
        if (id !== "show_main" && id !== "quit")
            throw new Error("tray_panel_action：未知 id " + id);
        return null;
    });
    Api.registerMock("get_usage_summary", function () {
        return JSON.parse(JSON.stringify(_summary));
    });
}

// 页面加载时调用一次（幂等）。真实 backend 存在时注册的 handler 闲置不影响真调用。
function ensureRegistered(Api) {
    if (_mockReady) return;
    _mockReady = true;
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}