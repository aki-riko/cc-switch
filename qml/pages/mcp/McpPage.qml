// McpPage — MCP 服务器管理页（Phase 3B）。
//
// 数据契约（命令名/入参照抄上游 src/lib/api/mcp.ts v3.7.0 统一 MCP API）：
//   Api.invoke("get_mcp_servers")                                  → McpServersMap {id: McpServer}
//   Api.invoke("upsert_mcp_server", { server })                    → void（新增与更新同命令）
//   Api.invoke("delete_mcp_server", { id })                        → boolean
//   Api.invoke("toggle_mcp_app", { serverId, app, enabled })       → void
//   Api.invoke("import_mcp_from_apps", ids ? {ids} : undefined)    → number（UI 入口：导入按钮 importAll() 传 {} 导入全部）
//   Api.invoke("get_unreadable_mcp_servers")                       → UnreadableEntry[]
//     （条目 { id, name, error }——backend dao/mod.rs:51 #[serde(rename_all="camelCase")]；
//     删除不可读行与可读行走同一条 delete_mcp_server（上游 services/mcp.rs:326-330
//     delete_server 先查 get_unreadable_mcp_server）。V1.3 M 批接入。）
// McpServer/McpServerSpec/McpApps 字段对照 src/types.ts:896-955；apps 启停是
// 「每服务器 × 每应用」矩阵——本页以 claude/codex/gemini 三个主应用 tab 过滤展示，
// 开关即 toggle_mcp_app(当前 tab 应用)。
//
// 错误态：任何命令 reject（含真实 backend「未注册的命令: xxx」）以错误 Toast
// 呈现后端消息文本；页面不崩、保留已有列表。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock
import "./presets.js" as McpPresets

Item {
    id: control

    // 取证钩子（masked-dialog 布局核验单）：赋值即开表单弹窗截证。
    property string probeOpenDialog: ""
    onProbeOpenDialogChanged: {
        const v = probeOpenDialog
        if (v === "") return
        openerTimer.interval = 350
        openerTimer.targetKind = v
        openerTimer.start()
    }
    Timer {
        id: openerTimer
        property string targetKind: ""
        repeat: false
        onTriggered: { if (targetKind === "form") formDialog.openFor({}) }
    }

    // ==================== Internal State ====================
    property var _serversMap: null        // {id: McpServer}；null=未加载
    property bool _loading: false
    property string _appFilter: "claude"  // 列表按该应用的启用状态展示开关
    property int _bulkPending: 0          // setAllEnabled 在途请求数
    property int _bulkFailed: 0           // setAllEnabled 失败计数
    // ---- V1.3 M 批：搜索（G2）＋批量作用域跟随搜索（G3）＋不可读条目提示条（G1）----
    // 搜索文本＝白名单字段拼接（上游 UnifiedMcpPanel.getMcpSearchText :67-90：
    // id/name/description/tags/type/command/args/cwd/url/homepage/docs/source，
    // 显式排除 env 与 headers——凭据不进搜索文本）。
    property string _searchQuery: ""      // 原始输入；过滤前先 trim+toLowerCase
    // 不可读条目（上游 UnreadableEntriesNotice.tsx:28-70：danger 提示条＋删除按钮，
    // 不进正常列表、不能编辑切换；本页照 ProvidersPage 同款布局）。
    property var _unreadable: []
    property string _unreadableError: ""
    property bool _unreadableLoading: false   // 防连点重复请求（上游 deletion.isPending 同语义）

    // ---- 未纳管发现（scan_unmanaged_mcp_servers，Phase 6）----
    // 后端 services/mcp.rs:24-37：McpDiscoveryResult{ servers: UnmanagedMcpServer[],
    // failed_apps: Vec<String> }，两结构体均 #[serde(rename_all="camelCase")] →
    // JSON 键为 servers / failedApps；条目 { id, apps: string[] }（连接定义与凭据
    // 不出后端，只有名字与发现它的应用）。
    property var _discovered: null        // {servers:[], failedApps:[]} | null
    property bool _scanning: false
    property string _scanError: ""
    property var _dismissedIds: []        // 用户点「忽略」的条目 id（上游 dismissedDiscovery 同语义）
    // ---- 连通性检查（start_mcp_connectivity_checks，V1.1 Channel→事件通道）----
    // 上游 lib/api/mcp.ts:26-37 startConnectivityChecks(serverIds, onResult) → batchId；
    // 每条结果 McpConnectivityResult{ serverId, status: "connected"|"authRequired"|"failed" }
    // （mcp.ts:16-20）。UI 语义 hooks/useMcpConnectivity.ts:28-90：页面本地、只由用户触发、
    // 无轮询无重试；发出前把所有目标置 "checking"，收到结果按 generation 过滤后落定，
    // "failed" 映射为 "disconnected"（useMcpConnectivity.ts:79-81）。
    property var _connectStates: ({})      // serverId -> unchecked|checking|connected|authRequired|disconnected
    property string _batchId: ""
    property bool _checking: false
    property var _offConnChunk: null
    property var _offConnDone: null
    property var _offConnErr: null
    property int _connGeneration: 0

    readonly property var _appTabs: ["claude", "codex", "gemini"]
    // 「启用到应用」矩阵列（对齐上游 APP_IDS_WITH.mcp：17 个支持 MCP 的应用；
    // Claude Desktop/OpenClaw 不支持故无列）。列序与后端 McpApps::ORDER 一致。
    readonly property var _matrixApps: ["claude", "codex", "gemini", "grokbuild",
                                        "opencode", "agy", "copilot", "dsh", "kimi",
                                        "workbuddy", "codebuddy", "mcode", "hermes",
                                        "pi", "omp", "zcode", "qoder"]
    readonly property int _matrixColOuter: 36
    readonly property int _matrixCellSize: 28
    readonly property int _rowTailW: 80
    readonly property var _matrixColLabel: ({
        claude: "CL", codex: "CX", gemini: "GE", grokbuild: "GB",
        opencode: "OC", agy: "AG", copilot: "CP", dsh: "DS", kimi: "KM",
        workbuddy: "WB", codebuddy: "CB", mcode: "MC", hermes: "HE",
        pi: "PI", omp: "OM", zcode: "ZC", qoder: "QD"
    })
    readonly property var _notify: Components.Toast {}

    // ==================== Functions ====================
    // 只检查「在当前 tab 启用」的服务器（上游 isEnabled：apps[任一 mcp 应用]；
    // 本页以当前 tab 为过滤口径，与列表展示一致）。
    // 照上游 useMcpConnectivity：新批次前先取消仍在跑的旧批（checkAll → cancelAll，
    // :104-107），卸载时也取消（useEffect(() => cancelAll, …)，:42）。
    // cancel 语义（:84-92）：把未出结果的 id 置回 unchecked，再调
    // cancel_mcp_connectivity_checks { batchId }（mcp.ts:38-42，返回 null，无事件）。
    function checkConnectivity() {
        _cancelRunningChecks()
        // 上游 isEnabled＝APP_IDS_WITH.mcp.some(app => server.apps[app])：在任一
        // 受管应用启用即检查（矩阵改造后已无「当前 tab 应用」，旧 _enabledFor 只认 claude）。
        var ids = _serverIds().filter(function (id) { return _isEnabledAnywhere(id) })
        if (ids.length === 0) return
        _connGeneration += 1
        var gen = _connGeneration
        var next = JSON.parse(JSON.stringify(_connectStates))
        ids.forEach(function (id) { next[id] = "checking" })
        _connectStates = next
        _checking = true

        Api.invoke("start_mcp_connectivity_checks", { serverIds: ids }).then(function (resp) {
            _batchId = (resp && resp.requestId !== undefined) ? String(resp.requestId)
                                                              : String(gen)
            _offConnChunk = Api.onEvent("start_mcp_connectivity_checks:chunk", function (payload) {
                if (!payload || String(payload.requestId) !== _batchId) return
                // 键名 serverId/status 照 mcp.ts:17-19
                var sid = payload.serverId
                var st = (payload.status === "failed") ? "disconnected" : payload.status
                var merged = JSON.parse(JSON.stringify(control._connectStates))
                merged[sid] = st
                control._connectStates = merged
            })
            _offConnDone = Api.onEvent("start_mcp_connectivity_checks:done", function (payload) {
                if (!payload || String(payload.requestId) !== _batchId) return
                // backend 契约：收齐 serverIds 条数或 total==0 都必发 :done{requestId,received}
                // （host/mod.rs:2118-2127 / :2140-2146）。received < 已提交 ids 时把仍停在
                // checking 的置回 unchecked——它们的结果不会再来了，留在"检查中…"会骗人。
                var received = (typeof payload.received === "number") ? payload.received : ids.length
                if (received < ids.length) {
                    var merged = JSON.parse(JSON.stringify(control._connectStates))
                    for (var k in merged) {
                        if (merged[k] === "checking") merged[k] = "unchecked"
                    }
                    control._connectStates = merged
                }
                control._teardownConnectivity()   // _checking=false，按钮恢复可用
            })
            _offConnErr = Api.onEvent("start_mcp_connectivity_checks:error", function (payload) {
                if (!payload || String(payload.requestId) !== _batchId) return
                var msg = payload.message !== undefined ? payload.message : "连通性检查失败"
                var merged2 = JSON.parse(JSON.stringify(control._connectStates))
                ids.forEach(function (id) { if (merged2[id] === "checking") merged2[id] = "disconnected" })
                control._connectStates = merged2
                control._teardownConnectivity()
                control._notify.show("start_mcp_connectivity_checks", msg, "error")
            })
        }).catch(function (error) {
            _checking = false
            _notify.show("start_mcp_connectivity_checks", _errorText(error), "error")
        })
    }

    // 取消仍在进行的一批：未落定的置回 unchecked 并发取消命令（上游 :84-92 同序）
    function _cancelRunningChecks() {
        if (!_checking || _batchId === "") return
        var merged = JSON.parse(JSON.stringify(_connectStates))
        for (var k in merged) {
            if (merged[k] === "checking") merged[k] = "unchecked"
        }
        _connectStates = merged
        var batchId = _batchId
        Api.invoke("cancel_mcp_connectivity_checks", { batchId: batchId })
            .catch(function () { /* 取消失败不影响界面 */ })
        _teardownConnectivity()
    }

    function _teardownConnectivity() {
        _checking = false
        if (_offConnChunk) { _offConnChunk(); _offConnChunk = null }
        if (_offConnDone) { _offConnDone(); _offConnDone = null }
        if (_offConnErr) { _offConnErr(); _offConnErr = null }
    }

    function _errorText(error) {
        return String(error && error.message ? error.message : error)
    }

    function load() {
        _loading = true
        Api.invoke("get_mcp_servers").then(function (result) {
            _serversMap = (result && typeof result === "object") ? result : {}
            _loading = false
            // 上游 useMcpDiscovery 在列表就绪后才拉发现（!isLoading && !isError）。
            scanUnmanaged()
        }).catch(function (error) {
            _loading = false
            _notify.show("get_mcp_servers", _errorText(error), "error")
        })
        // 不可读条目与列表并行取（上游 UnreadableEntriesNotice 独立 useQuery；
        // ProvidersPage.qml:169-170 同款「失败不打挂整页」：reject → 空数组＋错误行）。
        Api.invoke("get_unreadable_mcp_servers").then(function (list) {
            control._unreadable = Array.isArray(list) ? list : []
            control._unreadableError = ""
        }).catch(function (error) {
            control._unreadable = []
            control._unreadableError = _errorText(error)
        })
    }

    function _enabledFor(serverId) {
        var server = _serversMap ? _serversMap[serverId] : null
        return !!(server && server.apps && server.apps[control._appFilter])
    }

    // ==================== V1.3 M 批 G1：不可读条目 ====================
    // 删除走与可读行同一条 delete_mcp_server（上游 services/mcp.rs:326-330：
    // delete_server 先查不可读行，命中即删库行返回 true，不碰 live 配置）。
    function deleteUnreadable(entryId) {
        Api.invoke("delete_mcp_server", { id: entryId }).then(function () {
            loadUnreadable()
        }).catch(function (error) {
            _notify.show("delete_mcp_server", _errorText(error), "error")
        })
    }

    function loadUnreadable() {
        if (_unreadableLoading) return
        _unreadableLoading = true
        Api.invoke("get_unreadable_mcp_servers").then(function (list) {
            control._unreadableLoading = false
            control._unreadable = Array.isArray(list) ? list : []
            control._unreadableError = ""
        }).catch(function (error) {
            control._unreadableLoading = false
            control._unreadable = []
            control._unreadableError = _errorText(error)
        })
    }

    // ==================== V1.3 M 批 G2/G3：搜索与批量作用域 ====================
    // getMcpSearchText 的白名单照抄上游 UnifiedMcpPanel.tsx:67-90：显式排除
    // env 与 headers（凭据不进搜索文本）；非字符串值丢弃，拼接后转小写。
    function mcpSearchText(id, server) {
        var s = server || {}
        var spec = s.server || {}
        var values = [
            String(id), s.id, s.name, s.description,
            (Array.isArray(s.tags) ? s.tags : []).join("\n"),
            spec.type, spec.command,
            (Array.isArray(spec.args) ? spec.args : []).join("\n"),
            spec.cwd, spec.url, s.homepage, s.docs, s.source
        ]
        return values.filter(function (v) { return typeof v === "string" })
                     .join("\n").toLowerCase()
    }

    readonly property string _searchNorm: _searchQuery.trim().toLowerCase()

    // 过滤后的可见 id 列表（上游 filteredServerEntries :272-279，includes 子串匹配）。
    readonly property var _visibleIds: _filterBySearch(_serverIds())

    function _filterBySearch(ids) {
        if (!_searchNorm) return ids
        var out = []
        for (var i = 0; i < ids.length; ++i) {
            if (mcpSearchText(ids[i], _serversMap ? _serversMap[ids[i]] : null)
                    .indexOf(_searchNorm) >= 0)
                out.push(ids[i])
        }
        return out
    }

    // resolveBulkScope（AppMatrix.tsx:33-42）：有搜索词时批量只作用于可见行，
    // 无搜索词作用于全部。上游 kind:"search"|"filter"|null 用于 toast 文案区分；
    // 本端 bulk toast 只有 common.bulkToggleFailed 一个键（无 scope 变体），故 kind
    // 仅决定目标集，不进文案——与上游 appMatrix.toast.enabled/disabled 用 count 的做法一致。
    function _bulkTargets() {
        return _searchNorm ? _visibleIds : _serverIds()
    }

    function toggleServer(serverId, enabled) {
        Api.invoke("toggle_mcp_app", { serverId: serverId, app: control._appFilter, enabled: enabled })
            .then(function () { load() })
            .catch(function (error) {
                _notify.show("toggle_mcp_app", _errorText(error), "error")
                load()
            })
    }

    // 矩阵单格（上游 MatrixCell onClick → handleCellClick）：按应用写开关，回包后刷新整表。
    function toggleApp(serverId, app, enabled) {
        Api.invoke("toggle_mcp_app", { serverId: serverId, app: app, enabled: enabled })
            .then(function () { load() })
            .catch(function (error) {
                _notify.show("toggle_mcp_app", _errorText(error), "error")
                load()
            })
    }

    function _isEnabledForApp(serverId, app) {
        var server = _serversMap ? _serversMap[serverId] : null
        return !!(server && server.apps && server.apps[app])
    }

    // 列头计数：该应用已启用的服务器数（上游 UnifiedMcpPanel.tsx:938-941）。
    function _enabledCount(app) {
        var ids = _serverIds()
        var n = 0
        for (var i = 0; i < ids.length; ++i)
            if (_isEnabledForApp(ids[i], app)) n += 1
        return n
    }

    function _isEnabledAnywhere(serverId) {
        for (var i = 0; i < control._matrixApps.length; ++i)
            if (_isEnabledForApp(serverId, control._matrixApps[i])) return true
        return false
    }

    // 行首连接状态点（上游 UnifiedMcpPanel.tsx:980-985：未在任一应用启用的行固定 disabled）。
    function _connectionState(serverId) {
        if (!_isEnabledAnywhere(serverId)) return "disabled"
        return control._connectStates[serverId] || "unchecked"
    }

    function deleteServer(serverId) {
        Api.invoke("delete_mcp_server", { id: serverId }).then(function () { load() })
            .catch(function (error) {
                _notify.show("delete_mcp_server", _errorText(error), "error")
            })
    }

    function saveDraft(draft) {
        Api.invoke("upsert_mcp_server", { server: draft }).then(function () {
            _notify.show(Theme.I18n.tr("mcp.msg.saved", "已保存"), "", "success")
            load()
        }).catch(function (error) {
            _notify.show(Theme.I18n.tr("mcp.error.saveFailed", "保存失败"), _errorText(error), "error")
        })
    }

    // 「从应用导入」：上游 UnifiedMcpPanel.handleImport(ids?) 的无勾选路径——
    // invoke("import_mcp_from_apps", {})（后端 ImportMcpFromAppsArgs.ids 为
    // Option<Vec<String>>，缺省即全部）。返回 number=导入条数；随后刷新列表并
    // 按 mcp.unifiedPanel.importSuccess（{{count}} 插值）提示。后端 best-effort：
    // reject 时错误仍进 Toast，列表照常刷新（部分应用可能已入库）。
    // 导入在途门闩：日志里出现同一入口连发两次 import_mcp_from_apps（r100/r104），
    // 客户端双击即会重复提交；与 _resyncing 同款防重入，按钮在途禁点。
    property bool _importing: false
    function importAll() {
        if (_importing) return
        _importing = true
        Api.invoke("import_mcp_from_apps", {}).then(function (count) {
            _importing = false
            load()
            _notify.show(Theme.I18n.fmt("mcp.unifiedPanel.importSuccess", { count: Number(count) || 0 }),
                         "", "success")
        }).catch(function (error) {
            _importing = false
            load()
            _notify.show("import_mcp_from_apps", _errorText(error), "error")
        })
    }

    // 全部启用/禁用：逐服务器发 toggle_mcp_app（与上游 AppMatrix 逐格写一致语义），
    // 计数到零后统一 load；有失败按 common.bulkToggleFailed 文案提示。
    // G3：目标集走 _bulkTargets()——有搜索词时只作用于可见行（上游 handleBulk
    // targets = scope.rows.filter，UnifiedMcpPanel.tsx:474-480），且跳过已是目标态的行
    // （Boolean(server.apps[app]) !== enabled 过滤，:478-479）——空集直接不发命令。
    function setAllEnabled(enabled) {
        if (!_serversMap) return
        var ids = _bulkTargets().filter(function (id) {
            return _enabledFor(id) !== enabled
        })
        if (ids.length === 0) return
        _bulkPending = ids.length
        _bulkFailed = 0
        for (var i = 0; i < ids.length; ++i)
            Api.invoke("toggle_mcp_app", { serverId: ids[i], app: control._appFilter, enabled: enabled })
                .then(function () { _bulkSettle() })
                .catch(function (error) {
                    _bulkFailed += 1
                    _notify.show("toggle_mcp_app", _errorText(error), "warning")
                    _bulkSettle()
                })
    }

    function _bulkSettle() {
        _bulkPending -= 1
        if (_bulkPending > 0) return
        load()
        if (_bulkFailed > 0)
            _notify.show(Theme.I18n.tr("common.error", "错误"),
                         Theme.I18n.fmt("common.bulkToggleFailed", { count: _bulkFailed }),
                         "warning")
    }

    // 「按这里的开关重写各应用配置」（上游 UnifiedMcpPanel.handleResyncAll :441-471，
    // MoreHorizontal 菜单项 :710-717；本端无下拉菜单，按既有工具行惯例平铺）。
    // invoke("resync_mcp_to_apps", { apps: null })——缺省＝全部受管应用（mcp.ts:95-96、
    // 后端 services/mcp.rs:683 空列表也回全部）。逐应用返回
    // McpAppSyncOutcome{ app, ok, error? }（mcp.ts:101-105 / backend mod.rs:2227-2239，
    // camelCase，成功项无 error 键）。完成提示（对齐上游）：全成 → toast.success
    // mcpPage.toast.resynced{count=outcomes.length}；部分失败 → toast.warning
    // mcpPage.toast.resyncPartial{count=失败数, apps=失败应用名以 listSeparator 连接}；
    // 整批 reject → toast.error common.error＋错误原文（上游 :466-468）。
    // 完成后刷新列表（上游 onSettled invalidate ["mcp","all"]，useMcp.ts:134-135）。
    property bool _resyncing: false

    // 上游 applyResyncOutcomes 用 APP_DISPLAY_NAME 把 AppId 转显示名
    // （UnifiedMcpPanel.tsx:455-458；未知 id 原样）。子集照 AppGlyph.tsx:7-27。
    readonly property var _appDisplayNames: ({
        claude: "Claude Code", "claude-desktop": "Claude Desktop", codex: "Codex",
        gemini: "Gemini CLI", grokbuild: "Grok Build", opencode: "OpenCode",
        openclaw: "OpenClaw", hermes: "Hermes", pi: "Pi", mcode: "MiniMax Code",
        kimi: "Kimi Code", dsh: "DeepSeek Harness", qoder: "Qoder CLI",
        agy: "Antigravity", omp: "Oh My Pi", copilot: "GitHub Copilot CLI",
        workbuddy: "WorkBuddy", codebuddy: "CodeBuddy CLI", zcode: "ZCode"
    })

    function _appName(app) {
        return _appDisplayNames[app] !== undefined ? _appDisplayNames[app] : String(app)
    }

    function resyncToApps() {
        if (_resyncing) return
        _resyncing = true
        Api.invoke("resync_mcp_to_apps", { apps: null }).then(function (outcomes) {
            _resyncing = false
            load()
            var list = Array.isArray(outcomes) ? outcomes : []
            var failed = list.filter(function (o) { return !o.ok })
            if (failed.length === 0) {
                _notify.show(Theme.I18n.fmt("mcpPage.toast.resynced",
                                             { count: list.length }), "", "success")
            } else {
                _notify.show(Theme.I18n.fmt("mcpPage.toast.resyncPartial",
                                            { count: failed.length,
                                              apps: failed.map(function (o) { return control._appName(o.app) })
                                                       .join(Theme.I18n.tr("mcpPage.listSeparator", "、")) }),
                             "", "warning")
            }
        }).catch(function (error) {
            _resyncing = false
            load()
            _notify.show(Theme.I18n.tr("common.error", "错误"), _errorText(error), "error")
        })
    }

    function serverSummary(server) {
        var spec = (server && server.server) || {}
        if (spec.url) return String(spec.url)
        var args = (spec.args || []).join(" ")
        return ((spec.command || "") + (args !== "" ? " " + args : "")).trim()
    }

    // ==================== V1.3 G6：文档链接 ====================
    // hasDocs/取值链都在 presets.js（出处见其头注释）。openExternal 走 open_external
    // （reg_sync host/mod.rs:1710；SkillsPage.openRepoUrl :393-397 同款惯例——上游
    // 只 console.error，本端页面惯例失败必可见，用 warning toast）。
    function hasDocsFor(serverId) {
        return McpPresets.hasDocs(serverId, _serversMap ? _serversMap[serverId] : null)
    }

    function openDocs(serverId) {
        var url = McpPresets.docsUrlOf(serverId, _serversMap ? _serversMap[serverId] : null)
        if (url === "") return
        Api.invoke("open_external", { url: url }).catch(function (error) {
            _notify.show("open_external", _errorText(error), "warning")
        })
    }

    // ==================== 未纳管发现（Phase 6） ====================
    // 上游 useMcp.ts:18-26 useMcpDiscovery：只在 MCP 页挂载时拉一次、staleTime 30s、
    // retry:false、列表加载成功后才查（UnifiedMcpPanel.tsx:200）。此处等价实现：
    // load() 成功后自动扫一次，工具行「扫描本机」按钮可手动重扫（= 上游 retry）。
    function scanUnmanaged() {
        control._scanning = true
        control._scanError = ""
        Api.invoke("scan_unmanaged_mcp_servers").then(function (result) {
            control._discovered = (result && typeof result === "object")
                ? { servers: result.servers || [], failedApps: result.failedApps || [] }
                : { servers: [], failedApps: [] }
            control._scanning = false
        }).catch(function (error) {
            control._discovered = null
            control._scanError = _errorText(error)
            control._scanning = false
        })
    }

    // 可展示的未纳管条目：排除已点「忽略」且集合未变的（上游 showDiscovery/dismissedDiscovery）。
    readonly property var _visibleDiscovered: _filterDismissed(
        _discovered ? (_discovered.servers || []) : [])

    function _filterDismissed(servers) {
        var out = []
        for (var i = 0; i < servers.length; ++i) {
            var s = servers[i]
            if (!s || !s.id) continue
            if (_dismissedIds.indexOf(s.id) >= 0) continue
            out.push(s)
        }
        return out
    }

    function dismissDiscovery() {
        var ids = []
        var list = _discovered ? (_discovered.servers || []) : []
        for (var i = 0; i < list.length; ++i)
            if (list[i] && list[i].id) ids.push(list[i].id)
        _dismissedIds = ids
    }

    // 勾选导入：上游 McpDiscoveryImportDialog onImport(ids) → handleImport(ids)
    // → invoke("import_mcp_from_apps", { ids })（只导入勾选的名字，mcp.ts:86-89）。
    function importSelected(ids) {
        if (_importing) return
        _importing = true
        Api.invoke("import_mcp_from_apps", { ids: ids }).then(function (count) {
            _importing = false
            load()   // load() 成功回包后自带一次 scanUnmanaged，不再重复发扫描
            _notify.show(Theme.I18n.fmt("mcp.unifiedPanel.importSuccess", { count: Number(count) || 0 }),
                         "", "success")
        }).catch(function (error) {
            _importing = false
            load()   // 与 importAll 一致：best-effort 可能已写入部分，刷新列表
            _notify.show("import_mcp_from_apps", _errorText(error), "error")
        })
    }

    function _serverIds() {
        if (!_serversMap) return []
        return Object.keys(_serversMap)
    }

    // ==================== 诊断（§11 D1：工具行右缘裁切取证） ====================
    /// toolRowDiagnostics() — 只读取证，返回字符串，不改任何视觉属性。
    /// 【为什么要有它】照 shell/AppShell.layoutDiagnostics 的先例：宿主只有
    /// find_child_by_name ＋ property_string 两条通道，几何计算必须在 QML 侧做。
    /// 量 §11 D1 判据的四项：①toolRow.width／rightPadding；②每个子项的名字＋
    /// x+width；③SegmentedControl.implicitWidth；④越界判定（x+width >
    /// width − rightPadding）。结果同时写进 diagProbe 的 objectName（同 AppShell
    /// 的 geometryProbe 手法——宿主用 find_child_by_name("mcpToolRowProbe") ＋
    /// property_string("objectName") 取回）。格式分号分隔，便于解析。
    function toolRowDiagnostics() {
        const w = toolRow.width
        // toolRow 现为 RowLayout（无 rightPadding 属性），右留白由外部 Layout.rightMargin 承担
        const rp = Theme.Constants.contentPadding
        const limit = w - rp
        var parts = []
        var over = 0
        for (var i = 0; i < toolRow.children.length; ++i) {
            const c = toolRow.children[i]
            const nm = c.objectName && c.objectName.length > 0
                    ? c.objectName : String(c).split("(")[0]
            const right = c.x + c.width
            const isOver = right > limit
            if (isOver) over++
            parts.push(nm + ":x" + Math.round(c.x)
                       + "+w" + Math.round(c.width) + "=r" + Math.round(right)
                       + (isOver ? "!OV" : ""))
        }
        var seg = null
        for (var j = 0; j < toolRow.children.length; ++j) {
            const k = toolRow.children[j]
            if (k && String(k).indexOf("SegmentedControl") >= 0) { seg = k; break }
        }
        const out = "mcpToolRow="
            + "pw:" + Math.round(w)
            + ";rp:" + Math.round(rp)
            + ";limit:" + Math.round(limit)
            + ";segIw:" + (seg ? Math.round(seg.implicitWidth) : -1)
            + ";over:" + over
            + ";n:" + toolRow.children.length
            + ";kids:" + parts.join("|")
        diagProbe.result = out
        return out
    }

    // ==================== Content 内容 ====================
    ColumnLayout {
        anchors.fill: parent
        Layout.topMargin: Theme.Constants.contentPadding
        spacing: 0

        // ---- 顶部动作行（对齐上游 AppPageHeader actions：检查连通性／从应用导入／
        // 添加 MCP／更多菜单。本端页标题合并进窗口标题栏，动作行留在内容区首行右对齐）----
        RowLayout {
            id: toolRow
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.topMargin: Theme.Constants.contentPadding
            spacing: Theme.Constants.spacing.m

            Components.LoadingIndicator {
                visible: control._loading
                running: control._loading
            }
            Item { Layout.fillWidth: true }

            Components.AppButton {
                text: Theme.I18n.tr("mcpPage.checkConnectivity", "检查连通性")
                icon: Fluent.Enums.iconPath + "Pulse.svg"
                style: Fluent.Enums.button.style_transparent
                enabled: !control._checking && !control._loading
                onClicked: control.checkConnectivity()
            }
            Components.AppButton {
                text: Theme.I18n.tr("mcpPage.importFromApps", "从应用导入")
                icon: Fluent.Enums.iconPath + "ArrowDownload.svg"
                style: Fluent.Enums.button.style_transparent
                enabled: !control._importing && !control._loading
                onClicked: control.importAll()
            }
            Components.AppButton {
                objectName: "btnMcpAdd"
                primary: true
                text: Theme.I18n.tr("mcpPage.add", "添加 MCP")
                icon: Fluent.Enums.iconPath + "Add.svg"
                enabled: !control._loading
                onClicked: formDialog.openFor({})
            }
            // 「按这里的开关重写各应用配置」：上游收在「更多」菜单里；本端暂不引入
            // 下拉菜单，保留一个瞬态样式文字钮（完整文案走 toolTipText，不再用会误导的
            // 省略号图标直触发写操作）。
            Components.AppButton {
                text: Theme.I18n.tr("mcpPage.resync", "")
                style: Fluent.Enums.button.style_transparent
                enabled: !_resyncing && !!_serversMap
                onClicked: control.resyncToApps()
            }
        }

        // ---- 搜索行（上游 MatrixSearch＋计数＋右侧覆盖说明，UnifiedMcpPanel.tsx:739-766）----
        RowLayout {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.topMargin: Theme.Constants.spacing.s
            spacing: Theme.Constants.spacing.m
            visible: control._serversMap !== null && control._serverIds().length > 0

            Fluent.LineEdit {
                id: searchField
                Layout.preferredWidth: 320
                // 仅 preferred 会被 RowLayout 拉伸吃满整行（同 AppsPage.qml:253 注释），
                // 必须给 maximumWidth 才是上游 w-[320px] 的定宽搜索框。
                Layout.maximumWidth: 320
                inputType: Fluent.Enums.input.type_search
                placeholderText: Theme.I18n.tr("mcpPage.searchPlaceholder", "搜索名称、命令或地址")
                onTextEdited: control._searchQuery = text
            }
            Fluent.Label {
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
                // 上游计数逻辑（:753-760）：有搜索词→countFiltered{shown,count}；无→count。
                text: control._searchNorm !== ""
                      ? Theme.I18n.fmt("mcpPage.countFiltered",
                          { shown: control._visibleIds.length,
                            count: control._serverIds().length })
                      : Theme.I18n.fmt("mcpPage.count", { count: control._serverIds().length })
            }
            Components.AppButton {
                visible: control._searchNorm !== ""
                text: Theme.I18n.tr("appMatrix.clearSearch", "清空搜索")
                style: Fluent.Enums.button.style_transparent
                onClicked: {
                    searchField.text = ""
                    control._searchQuery = ""
                }
            }
            Item { Layout.fillWidth: true }
            Fluent.Label {
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
                elide: Text.ElideRight
                text: Theme.I18n.tr("mcpPage.overwriteNote", "直接改应用配置里的同名项会被覆盖")
            }
        }

        // ---- V1.3 M 批 G1：不可读条目提示条（上游 UnreadableEntriesNotice.tsx:28-70，
        // 布局照 ProvidersPage.qml:279-341 同款）----
        // danger 色逐条列出 {id,name,error}；只能删除（delete_mcp_server 同一路径），
        // 不进正常列表、不能编辑切换。空集不占位。
        Repeater {
            model: control._unreadable

            // PKG-mcp：手拼警示框（radius＋error 描边＋两段着色 Label）→
            // Components.AppErrorNotice，处置与 ProvidersPage 不可读条目同款。
            // 标题句进 message、说明＋serde 原文（entry.error）进 detail；删除按钮
            // 留在共用件外部的动作行（原本就是同行兄弟，收进去会改排布）。
            delegate: ColumnLayout {
                id: unreadRow
                required property int index
                required property var modelData

                readonly property var entry: control._unreadable[index] || {}
                readonly property string displayName: (entry.name || entry.id)

                Layout.fillWidth: true
                Layout.leftMargin: Theme.Constants.contentPadding
                Layout.rightMargin: Theme.Constants.contentPadding
                spacing: Theme.Constants.spacing.s

                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    message: Theme.I18n.fmt("unreadableEntry.title", { name: unreadRow.displayName })
                    detail: Theme.I18n.tr("unreadableEntry.hint", "")
                            + " " + (unreadRow.entry.error || "")
                }

                RowLayout {
                    Layout.fillWidth: true
                    spacing: Theme.Constants.spacing.m

                    Item { Layout.fillWidth: true }

                    Components.AppButton {
                            text: Theme.I18n.tr("common.delete", "删除")
                            enabled: !control._unreadableLoading
                            // 上游同款确认对话框（UnreadableEntriesNotice.tsx:82-95：
                            // confirmTitle/confirmMessage{name}＋confirm 才发删除）。
                            onClicked: unreadDeleteConfirm.open()
                        }

                    Components.ConfirmDialog {
                        id: unreadDeleteConfirm
                        message: Theme.I18n.fmt("unreadableEntry.confirmMessage",
                                                { name: unreadRow.displayName })
                        confirmText: Theme.I18n.tr("common.delete", "删除")
                        level: Fluent.Enums.statusLevel.error
                        onConfirmed: control.deleteUnreadable(unreadRow.entry.id)
                    }
                }
            }
        }
        // 不可读集合取失败提示（ProvidersPage 同款降级：错误行进提示条不打挂整页）
        // PKG-mcp：手拼 error 色 Label → AppErrorNotice（原本无重试 ⇒ 不传 retryText）
        // 审计①：_unreadableError 源自 _errorText(error)＝String(e.message)（:155-157，
        // 赋值点 :177/:207）⇒ 机器原文，按 D6 拆——「错误」标题句留 message、原文进 detail。
        Components.AppErrorNotice {
            visible: control._unreadableError !== ""
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            message: Theme.I18n.tr("common.error", "错误")
            detail: control._unreadableError
        }

        // ---- 未纳管发现横幅（上游 NoticeSlot/Notice，UnifiedMcpPanel.tsx:768-800）----
        // 有未纳管条目 → 「本机有 N 个 …尚未纳入」+ 查看并导入 / 忽略；
        // 扫描失败或部分应用读失败 → mcpPage.discovery.failed / .partial + 重新检查。
        // PKG-mcp：发现横幅手拼 Rectangle(getBgColor attention/error 双级) →
        // Components.AppErrorNotice。**可见性三条件逐字保留**；severity 按原底色语义
        // 动态取 error／attention（原 color 三元式的等价映射，底色 API 同源
        // StatusLevel.getBgColor）。
        // ⚠ 指挥官裁定（2026-12-25）：**四段说明全部常驻可见**——首版把三段折进
        // detail（Expander 默认折叠）使默认可见文字变少，属可感知变化，红线 22 不批。
        // 改为四段以 "\n" 拼接进 message；InfoBar 的 contentLabel 是
        // wrapMode: Text.Wrap（InfoBarContent.qml:173）⇒ 换行显示不裁字。
        // 不给共用件加 detailExpanded 参数。三个动作按钮留在共用件外的动作行。
        ColumnLayout {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: control._visibleDiscovered.length > 0 || control._scanError !== ""
                     || (control._discovered && (control._discovered.failedApps || []).length > 0)
            spacing: Theme.Constants.spacing.xs

            Components.AppErrorNotice {
                Layout.fillWidth: true
                severity: control._scanError !== "" ? "error" : "attention"
                // 四段说明按原可见性分支拼接为单一常驻文本（各段的 visible 条件
                // 逐字对应原来的四个 Label）：
                //   scanError≠""      → failed ＋ 原因原文（原第 1 段）
                //   partial 非空      → partial（原第 2 段）
                //   有未纳管条目      → available（原第 3 段）
                //   scanError==""     → readOnly（原第 4 段）
                message: {
                    var parts = [];
                    if (control._scanError !== "")
                        parts.push(Theme.I18n.tr("mcpPage.discovery.failed",
                                                 "检查本机 MCP 配置失败。")
                                   + " " + control._scanError);
                    if (control._scanError === "" && control._discovered
                        && (control._discovered.failedApps || []).length > 0)
                        parts.push(Theme.I18n.fmt("mcpPage.discovery.partial", {
                            // 访问安全写法：QML 求值器会先算绑定再判 visible，
                            // _discovered === null 时不能直接取 .failedApps
                            // （route-smoke 实测 TypeError）——沿用原注释所述防护。
                            apps: ((control._discovered && control._discovered.failedApps) || []).join(
                                Theme.I18n.tr("mcpPage.listSeparator", "、"))
                        }));
                    if (control._scanError === "" && control._visibleDiscovered.length > 0)
                        parts.push(Theme.I18n.fmt("mcpPage.discovery.available",
                            { count: control._visibleDiscovered.length }));
                    if (control._scanError === "")
                        parts.push(Theme.I18n.tr("mcpPage.discovery.readOnly",
                            "发现过程只读取应用的用户级配置，点击导入后才会加入管理。"));
                    return parts.join("\n");
                }
            }

            RowLayout {
                Layout.alignment: Qt.AlignRight
                spacing: Theme.Constants.spacing.s

                    Components.AppButton {
                        visible: control._scanError !== ""
                        text: Theme.I18n.tr("mcpPage.discovery.retry", "重新检查")
                        enabled: !control._scanning
                        onClicked: control.scanUnmanaged()
                    }
                    Components.AppButton {
                        visible: control._visibleDiscovered.length > 0
                        primary: true
                        text: Theme.I18n.tr("mcpPage.discovery.review", "查看并导入")
                        enabled: !control._scanning
                        onClicked: discoveryDialog.openFor(control._visibleDiscovered)
                    }
                Components.AppButton {
                    visible: control._visibleDiscovered.length > 0
                    text: Theme.I18n.tr("mcpPage.discovery.ignore", "忽略")
                    onClicked: control.dismissDiscovery()
                }
            }
        }

        // ---- 列表 / 空态（对齐上游 UnifiedMcpPanel 矩阵表：表头列＝应用＋启用计数，
        // 每行左侧名称/摘要、右侧每应用一列勾选框、行尾编辑/删除，整行点击进编辑）----
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            Components.EmptyState {
                // 搜索零命中也走空态（上游 filteredServerEntries.length===0 → 空态提示）。
                visible: !control._loading && control._serverIds().length > 0
                         && control._visibleIds.length === 0
                         && control._searchNorm !== ""
                anchors.centerIn: parent
                title: Theme.I18n.fmt("mcpPage.noMatch", { query: control._searchQuery })
                icon: "Search"
                Components.AppButton {
                    text: Theme.I18n.tr("mcpPage.clearSearch", "清除搜索")
                    onClicked: {
                        searchField.text = ""
                        control._searchQuery = ""
                    }
                }
            }

            Components.EmptyState {
                visible: !control._loading && control._serverIds().length === 0
                anchors.centerIn: parent
                title: Theme.I18n.tr("mcpPage.emptyTitle", "还没有 MCP 服务器")
                subtitle: Theme.I18n.tr("mcpPage.emptyBody", "已经在应用里配过的 MCP，可以直接导入")
                icon: "Server"
                Components.AppButton {
                    text: Theme.I18n.tr("mcpPage.importFromApps", "从应用导入")
                    icon: Fluent.Enums.iconPath + "ArrowDownload.svg"
                    enabled: !control._importing && !control._loading
                    onClicked: control.importAll()
                }
                Components.AppButton {
                    primary: true
                    text: Theme.I18n.tr("mcpPage.add", "添加 MCP")
                    icon: Fluent.Enums.iconPath + "Add.svg"
                    enabled: !control._loading
                    onClicked: formDialog.openFor({})
                }
            }

            // 列头（上游 UnifiedMcpPanel.tsx:931-965：名称 flex + 各应用列 36px +
            // 行尾 64px 留白）。左/右内缘与下方卡片行内容区对齐（列表 24 + 卡片内 16）。
            RowLayout {
                id: matrixHeader
                // 勾选某格后 load() 会把 _loading 置 true；表头若跟着隐藏会让列表
                // 闪跳上移（header.bottom→parent.top）。只在确实没有行时隐藏。
                visible: control._visibleIds.length > 0
                anchors.top: parent.top
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.topMargin: Theme.Constants.spacing.m
                anchors.leftMargin: Theme.Constants.contentPadding + Theme.Constants.spacing.l
                anchors.rightMargin: Theme.Constants.contentPadding + Theme.Constants.spacing.l
                height: 36
                spacing: 0

                Fluent.Label {
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    font.bold: true
                    color: Fluent.Enums.textColor.secondary
                    text: Theme.I18n.tr("mcpPage.columnName", "名称")
                }
                Repeater {
                    // 无数据时模型给空数组：避免启动阶段（所有页 eager 预加载）
                    // 白白实例化 17 位列头，拖慢首帧。
                    model: control._visibleIds.length > 0 ? control._matrixApps : []
                    delegate: Item {
                        required property string modelData
                        Layout.preferredWidth: control._matrixColOuter
                        Layout.preferredHeight: 36
                        Column {
                            anchors.centerIn: parent
                            spacing: 0
                            Fluent.Label {
                                anchors.horizontalCenter: parent.horizontalCenter
                                text: control._matrixColLabel[modelData] || modelData
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                font.bold: true
                                customTextColor: Fluent.Enums.secondaryForeground
                            }
                            Fluent.Label {
                                anchors.horizontalCenter: parent.horizontalCenter
                                text: String(control._enabledCount(modelData))
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                customTextColor: Fluent.Enums.secondaryForeground
                            }
                        }
                    }
                }
                Item { Layout.preferredWidth: control._rowTailW }
            }

            ListView {
                id: serverList
                // G2：列表只展示搜索命中的行；计数已由上方「已显示 N／共 M」交代。
                visible: control._visibleIds.length > 0
                anchors.top: matrixHeader.visible ? matrixHeader.bottom : parent.top
                anchors.topMargin: Theme.Constants.spacing.s
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.bottom: parent.bottom
                anchors.leftMargin: Theme.Constants.contentPadding
                anchors.rightMargin: Theme.Constants.contentPadding
                spacing: Theme.Constants.spacing.s
                clip: true
                model: control._visibleIds

                // PKG-mcp：卡片三件套（radius.card／cardColor／border＋手算 height）
                // → Components.AppCard。color/border 经 Card alias 直转 ⇒ 视觉不变；
                // height 沿用原公式（rowColumn.implicitHeight＋spacing.l*2）。
                delegate: Components.AppCard {
                    id: mcpRow
                    required property var modelData
                    readonly property string serverId: String(modelData)
                    readonly property var server: control._serversMap[serverId] || {}
                    readonly property string connState: control._connectionState(serverId)
                    width: ListView.view.width
                    height: rowColumn.implicitHeight + Theme.Constants.spacing.l * 2
                    color: Fluent.Enums.cardColor
                    border.width: Fluent.Enums.border.thin
                    border.color: Fluent.Enums.borderColor
                    clickEnabled: true
                    onClicked: formDialog.openFor(server)

                    ColumnLayout {
                        id: rowColumn
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.verticalCenter: parent.verticalCenter
                        anchors.leftMargin: Theme.Constants.spacing.l
                        anchors.rightMargin: Theme.Constants.spacing.l
                        spacing: Theme.Constants.spacing.xs

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 0

                            // 左区：状态点＋名称（自定义名时附 id）＋未启用徽标 / 摘要 / 连通性
                            ColumnLayout {
                                Layout.fillWidth: true
                                Layout.rightMargin: Theme.Constants.spacing.m
                                spacing: 2

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Theme.Constants.spacing.xs

                                    Rectangle {
                                        Layout.preferredWidth: 8
                                        Layout.preferredHeight: 8
                                        Layout.alignment: Qt.AlignVCenter
                                        radius: 4
                                        color: {
                                            var st = mcpRow.connState
                                            if (st === "connected")
                                                return Fluent.Enums.statusLevel.getColorByLevel(
                                                    Fluent.Enums.statusLevel.success)
                                            if (st === "authRequired")
                                                return Fluent.Enums.statusLevel.getColorByLevel(
                                                    Fluent.Enums.statusLevel.warning)
                                            if (st === "disconnected")
                                                return Fluent.Enums.statusLevel.getColorByLevel(
                                                    Fluent.Enums.statusLevel.error)
                                            return Fluent.Enums.textColor.secondary
                                        }
                                    }
                                    Fluent.Label {
                                        Layout.maximumWidth: 280
                                        type: Fluent.Enums.label.type_body_strong
                                        color: Fluent.Enums.textColor.primary
                                        elide: Text.ElideRight
                                        text: server.name || mcpRow.serverId
                                    }
                                    Fluent.Label {
                                        visible: !!(server.name && server.name.trim() !== ""
                                                    && server.name.trim() !== mcpRow.serverId)
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.tertiary
                                        elide: Text.ElideRight
                                        text: mcpRow.serverId
                                    }
                                    // 「打开文档」（G6）：上游在同一条 MoreHorizontal 菜单里
                                    // （hasDocs 门控的 DropdownMenuItem，UnifiedMcpPanel.tsx:1001-1005
                                    // ＋:1185-1193）；本端无下拉组件→平铺为行内图标按钮（与本页
                                    // 重同步按钮同一处理惯例）。Globe 图标照 SkillRepoDialog:367。
                                    Components.AppButton {
                                        visible: control.hasDocsFor(modelData)
                                        style: Fluent.Enums.button.style_transparent
                                        icon: Fluent.Enums.iconPath + "Globe.svg"
                                        toolTipText: Theme.I18n.tr("mcpPage.openDocs", "打开文档")
                                        onClicked: control.openDocs(modelData)
                                    }
                                    Fluent.Label {
                                        visible: !control._isEnabledAnywhere(mcpRow.serverId)
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                        text: Theme.I18n.tr("mcpPage.notEnabled", "未启用")
                                    }
                                }
                                Fluent.Label {
                                    visible: control.serverSummary(server) !== ""
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                    font.family: Fluent.Enums.fontMonospace
                                    elide: Text.ElideRight
                                    Layout.fillWidth: true
                                    text: control.serverSummary(server)
                                }
                                Fluent.Label {
                                    visible: mcpRow.connState === "checking"
                                             || mcpRow.connState === "connected"
                                             || mcpRow.connState === "authRequired"
                                             || mcpRow.connState === "disconnected"
                                    type: Fluent.Enums.label.type_caption
                                    color: (mcpRow.connState === "connected")
                                           ? Fluent.Enums.statusLevel.getColorByLevel(
                                               Fluent.Enums.statusLevel.success)
                                           : ((mcpRow.connState === "authRequired")
                                              ? Fluent.Enums.statusLevel.getColorByLevel(
                                                  Fluent.Enums.statusLevel.warning)
                                              : Fluent.Enums.textColor.secondary)
                                    Layout.fillWidth: true
                                    text: ({
                                        checking: Theme.I18n.tr("mcpPage.connection.checking", "正在检查连接"),
                                        connected: Theme.I18n.tr("mcpPage.connection.connected", "连接成功"),
                                        authRequired: Theme.I18n.tr("mcpPage.connection.authRequired", "需要授权"),
                                        disconnected: Theme.I18n.tr("mcpPage.connection.disconnected", "连接失败")
                                    })[mcpRow.connState] || ""
                                }
                            }

                            // 中区：应用矩阵（每应用一格 CheckBox，立即 toggle_mcp_app）
                            RowLayout {
                                spacing: 0
                                Repeater {
                                    model: control._matrixApps
                                    delegate: Item {
                                        required property string modelData
                                        Layout.preferredWidth: control._matrixColOuter
                                        Layout.preferredHeight: control._matrixCellSize
                                        Layout.alignment: Qt.AlignVCenter
                                        Fluent.CheckBox {
                                            anchors.centerIn: parent
                                            width: control._matrixCellSize
                                            height: control._matrixCellSize
                                            checked: control._isEnabledForApp(mcpRow.serverId, modelData)
                                            toolTipText: Theme.I18n.tr(
                                                checked ? "appMatrix.cell.on" : "appMatrix.cell.off", "")
                                                            .replace("{{name}}", mcpRow.serverId)
                                                            .replace("{{app}}", control._appName(modelData))
                                            onToggled: function (nowChecked) {
                                                control.toggleApp(mcpRow.serverId, modelData, nowChecked)
                                            }
                                        }
                                    }
                                }
                            }

                            // 行尾：编辑 / 删除（与表头右侧 80px 留白对位）
                            RowLayout {
                                Layout.preferredWidth: control._rowTailW
                                Layout.alignment: Qt.AlignRight | Qt.AlignVCenter
                                spacing: 0
                                Components.AppButton {
                                    style: Fluent.Enums.button.style_transparent
                                    icon: Fluent.Enums.iconPath + "Edit.svg"
                                    toolTipText: Theme.I18n.tr("mcp.editServer", "编辑 MCP")
                                    onClicked: formDialog.openFor(server)
                                }
                                Components.ConfirmDialog {
                                    id: deleteConfirm
                                    message: Theme.I18n.fmt("mcp.confirm.deleteMessage", { id: mcpRow.serverId })
                                    confirmText: Theme.I18n.common.delete
                                    level: Fluent.Enums.statusLevel.error
                                    onConfirmed: control.deleteServer(mcpRow.serverId)
                                }
                                Components.AppButton {
                                    style: Fluent.Enums.button.style_transparent
                                    icon: Fluent.Enums.iconPath + "Delete.svg"
                                    toolTipText: Theme.I18n.tr("mcp.error.deleteFailed", "删除")
                                    onClicked: deleteConfirm.open()
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // ---- 新增/编辑表单（窗口级覆盖层）----
    McpFormDialog {
        id: formDialog
        overlayTarget: formDialog.Window.window ? formDialog.Window.window.contentItem : null
        onSaved: function (draft) { control.saveDraft(draft) }
    }

    // ---- 未纳管导入勾选对话框（Phase 6）----
    McpDiscoveryDialog {
        id: discoveryDialog
        overlayTarget: discoveryDialog.Window.window
                       ? discoveryDialog.Window.window.contentItem : null
        onImported: function (ids) { control.importSelected(ids) }
    }

    Component.onDestruction: control._cancelRunningChecks()

    Component.onCompleted: {
        Mock.ensureRegistered(Api)
        control.load()
    }

    /// toolRowDiagnostics() 的结果载体（照 AppShell geometryProbe 的同款手法，
    /// 按指挥官 2026-12-26 指示改进：objectName 固定名，结果放独立的 string
    /// 属性——不再借用 objectName 当载体）。宿主经
    /// find_child_by_name("mcpToolRowProbe") ＋ property_string("result") 取回。
    QtObject {
        id: diagProbe
        objectName: "mcpToolRowProbe"
        property string result: ""
    }
}