.pragma library

// MCP 页 mock：仅当无 backend 上下文时由 api.js 使用（见 docs/CONTRACT.md §3）。
// 命令名/入参/响应形状全部照抄上游 src/lib/api/mcp.ts（v3.7.0 统一 MCP API）：
//   get_mcp_servers                  → invoke("get_mcp_servers")            → McpServersMap = {id: McpServer}
//   upsert_mcp_server                → invoke("upsert_mcp_server", {server}) → void
//   delete_mcp_server                → invoke("delete_mcp_server", {id})     → boolean
//   toggle_mcp_app                   → invoke("toggle_mcp_app", {serverId, app, enabled}) → void
//   import_mcp_from_apps             → invoke("import_mcp_from_apps", ids?{ids}:undefined) → number
//   get_unreadable_mcp_servers       → invoke("get_unreadable_mcp_servers")  → UnreadableEntry[]
//   scan_unmanaged_mcp_servers       → invoke("scan_unmanaged_mcp_servers")（无参）
//                                      → McpDiscoveryResult { servers: [{id, apps[]}], failedApps: string[] }
//     契约依据 backend/src/services/mcp.rs:24-37——两结构体均 #[serde(rename_all="camelCase")]，
//     故 JSON 键为 servers / failedApps；条目只有 id 与发现它的应用名（连接定义/凭据不出后端）。
// McpServer/McpServerSpec/McpApps 字段对照 src/types.ts:896-955。

var _mockReady = false;

var _servers = {
    "mcp-server-time": {
        id: "mcp-server-time",
        name: "时间查询",
        description: "当前时间、时区转换、日期计算",
        tags: ["stdio", "time"],
        server: {
            type: "stdio",
            command: "npx",
            args: ["-y", "@modelcontextprotocol/server-time"],
            env: {}
        },
        apps: { claude: true, codex: false, gemini: true, opencode: false, openclaw: false, hermes: false }
    },
    "mcp-fetch-http": {
        id: "mcp-fetch-http",
        name: "Fetch HTTP",
        description: "",
        server: {
            type: "http",
            url: "https://example.com/mcp",
            headers: {}
        },
        apps: { claude: false, codex: true, gemini: false, opencode: false, openclaw: false, hermes: false }
    }
};

function _clone(value) { return JSON.parse(JSON.stringify(value)); }

// 未纳管发现结果（scan_unmanaged_mcp_servers 的返回形状）
var _discovery = {
    servers: [
        { id: "legacy-claude-mcp", apps: ["claude"] },
        { id: "shared-team-tools", apps: ["claude", "codex"] },
        { id: "broken-app-entry", apps: ["gemini"] }
    ],
    failedApps: ["opencode"]
};

// resync_mcp_to_apps 的受管应用集与失败态注入（测试钩子见文末）。
// _managedApps＝backend services/mcp.rs:673-677 live_sync_apps：AppType::all()
// 去掉 openclaw / claude-desktop。未知应用名从 AppType::FromStr 报错（:688）。
var _knownApps = ["claude", "claude-desktop", "codex", "gemini", "grokbuild",
                  "opencode", "openclaw", "hermes", "pi", "omp", "mcode",
                  "kimi", "dsh", "qoder", "agy", "copilot", "workbuddy",
                  "codebuddy", "zcode"];
var _managedApps = _knownApps.filter(function (a) {
    return a !== "openclaw" && a !== "claude-desktop";
});
var _resyncError = "";       // 整批请求失败文案（后端 reject）
var _resyncFailApps = {};    // app → 错误文案（部分失败的逐应用 error）

// V1.3 M 批：不可读条目（G1）fixture。形状照 backend dao/mod.rs:51-55
// UnreadableEntry{ id, name, error }（#[serde(rename_all="camelCase")]，本形即 camelCase 无变化）。
// setUnreadable(list)/setUnreadableError(msg) 注入三种情况：空结果／有不可读条目／取失败。
var _unreadable = [];
var _unreadableError = "";

function installMock(Api) {
    Api.registerMock("get_mcp_servers", function () {
        return _clone(_servers);
    });
    Api.registerMock("upsert_mcp_server", function (args) {
        var server = args && args.server;
        if (!server || !server.id || typeof server.name !== "string" || !server.server)
            throw new Error("upsert_mcp_server 缺少 server（需 id/name/server）");
        _servers[server.id] = _clone(server);
        return null;
    });
    Api.registerMock("delete_mcp_server", function (args) {
        var id = args && args.id;
        if (!id || !_servers[id]) {
            // 不可读行走同一条 delete_mcp_server（上游 services/mcp.rs:326-330：
            // delete_server 先查不可读行，命中即删库行返回 true，不碰 live 配置）。
            for (var k = 0; k < _unreadable.length; ++k) {
                if (_unreadable[k].id === id) {
                    _unreadable.splice(k, 1);
                    return true;
                }
            }
            return false;
        }
        delete _servers[id];
        return true;
    });
    Api.registerMock("toggle_mcp_app", function (args) {
        var server = args && _servers[args.serverId];
        if (!server) throw new Error("toggle_mcp_app：未知 serverId " + (args && args.serverId));
        if (!server.apps) server.apps = {};
        server.apps[args.app] = !!args.enabled;
        return null;
    });
    Api.registerMock("import_mcp_from_apps", function (args) {
        var ids = (args && args.ids) ? args.ids : null;
        // 真实后端 best-effort 导入并把条目纳入管理；此处等价：从发现集移除被导入的
        // 名字（未传的 id 视为全部），使下次扫描不再报同一批条目。
        if (!ids) {
            var all = [];
            for (var i = 0; i < _discovery.servers.length; ++i)
                all.push(_discovery.servers[i].id);
            ids = all;
        }
        var kept = [];
        for (var j = 0; j < _discovery.servers.length; ++j) {
            if (ids.indexOf(_discovery.servers[j].id) < 0)
                kept.push(_discovery.servers[j]);
        }
        _discovery.servers = kept;
        return ids.length;
    });

    Api.registerMock("scan_unmanaged_mcp_servers", function () {
        return JSON.parse(JSON.stringify(_discovery));
    });
    Api.registerMock("get_unreadable_mcp_servers", function () {
        if (_unreadableError !== "") throw new Error(_unreadableError);
        return JSON.parse(JSON.stringify(_unreadable));
    });

    // resync_mcp_to_apps { apps?: string[]|null } → McpAppSyncOutcome[]
    // （backend services/mcp.rs:681-697 resync_targets：apps 缺省或空＝全部受管应用
    // ——除 openclaw/claude-desktop 外的 AppType；不认识的应用名报错不静默跳过。
    // 逐应用结果 { app, ok, error? }，成功项无 error 键——skip_serializing_if None，
    // McpAppSyncOutcome serde mcp.rs:14-21）。失败态由 setResyncError/setResyncFailApps
    // 注入（测试钩子，见文末）。
    Api.registerMock("resync_mcp_to_apps", function (args) {
        var apps = (args && args.apps) ? args.apps : null;
        if (!Array.isArray(apps)) apps = _managedApps.slice();
        var out = [];
        for (var i = 0; i < apps.length; ++i) {
            var app = String(apps[i]);
            if (_knownApps.indexOf(app) < 0)
                throw new Error(app + " 不是受支持的应用");   // AppType FromStr（services/mcp.rs:688）
            var rec = { app: app, ok: true };
            if (_resyncFailApps[app] !== undefined) {
                rec.ok = false;
                rec.error = _resyncFailApps[app];
            }
            out.push(rec);
        }
        if (_resyncError !== "") throw new Error(_resyncError);
        return out;
    });
}

// 页面加载时调用一次（幂等）。真实 backend 存在时注册的 handler 闲置不影响真调用。
function ensureRegistered(Api) {
    try { installConnectivityMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
    if (_mockReady) return;
    _mockReady = true;
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}
// ---- V1.1 连通性检查（Channel→事件通道）----
// 命令返回 { requestId }，之后逐个 serverId 推 "<cmd>:chunk"
// （payload {requestId, serverId, status}，status 值域见上游 mcp.ts:19），最后 :done。
var _connSeq = 0;
var cancelled = [];

function installConnectivityMock(Api) {
    if (Api.__emitLater === undefined) return;
    Api.registerMock("start_mcp_connectivity_checks", function (args) {
        var ids = (args && args.serverIds) || [];
        var rid = "mc-" + (++_connSeq);
        ids.forEach(function (id, i) {
            // 前两个 connected、第三个 authRequired、其余 failed（覆盖三种上游状态）
            var status = (i === 0 || i === 1) ? "connected"
                       : (i === 2) ? "authRequired" : "failed";
            Api.__emitLater(10 * (i + 1), rid + ":chunk",
                { requestId: rid, serverId: id, status: status });
        });
        // :done payload = { requestId, received }（INVENTORY B 类 §3；received=收齐条数）
        // total==0 也必发 :done（对齐 backend host/mod.rs:2118-2127 修复）
        Api.__emitLater(10 * (ids.length + 1), rid + ":done",
            { requestId: rid, received: ids.length });
        return { requestId: rid };
    });

    // cancel_mcp_connectivity_checks { batchId } → null；同步取消，无事件
    // （上游 mcp.ts:38-42 / INVENTORY B 类 §3）。mock 记录以便冒烟断言。
    Api.registerMock("cancel_mcp_connectivity_checks", function (args) {
        cancelled.push((args && args.batchId) || "");
        return null;
    });
}


// ==================== V1.3 F 批测试钩子（resync_mcp_to_apps）====================
// setResyncError(message)：整批请求失败（页面走 common.error toast）。
// setResyncFailApps({ app: "错误文案", ... })：指定应用回 success:false。
function setResyncError(message) { _resyncError = message || ""; }
function setResyncFailApps(map) { _resyncFailApps = map || {}; }
function resetResync() { _resyncError = ""; _resyncFailApps = {}; }

// ==================== V1.3 M 批测试钩子（G1 不可读条目 / G2/G3 搜索批量）================
// setUnreadable([{id,name,error},…])：注入不可读条目（空数组=无不可读条目场景）。
// setUnreadableError(msg)：get_unreadable_mcp_servers 整条 reject（提示条降级路径）。
// unreadableSnapshot()：当前 fixture（断言删除后集合变化用）。
function setUnreadable(list) { _unreadable = list ? JSON.parse(JSON.stringify(list)) : []; }
function setUnreadableError(msg) { _unreadableError = msg || ""; }
function unreadableSnapshot() { return JSON.parse(JSON.stringify(_unreadable)); }
function resetUnreadable() { _unreadable = []; _unreadableError = ""; }
