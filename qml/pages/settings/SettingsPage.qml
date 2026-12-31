// SettingsPage — 设置页（Phase 3 首批迁移）。
//
// 数据契约（按上游 src/lib/api/settings.ts 原文核对，未猜）：
//   Api.invoke("get_settings")                    → AppSettings 对象
//   Api.invoke("save_settings", { settings })    → boolean；键名 settings，值为完整对象
// 字段名逐一对照上游 src/types.ts Settings 与 settings/sections/GeneralSection.tsx：
//   minimizeToTrayOnClose / launchOnStartup / silentStartup（默认 false）/
//   autoUpdateEnabled / checkToolUpdatesOnStartup（默认 false）/ enableLocalProxy /
//   skillSyncMethod（"auto"|"symlink"|"copy"，默认 "auto"）。
//
// 「原样保留」策略：加载时把后端返回的完整对象存进 _fullSettings；UI 只改受管
// 字段，保存时以其为底深拷贝、覆盖受管字段后整体回传——未编辑字段一个不丢。
// 加载失败以错误 Toast 呈现；保存中由 AppButton loading 态表达。
//
// 分组：外观（复用 shell/AppearanceSection，ConfigManager 直连，不经 save_settings）
// + 窗口与托盘 + 更新 + 路由 + Skills。文案 key 全部已对 shared/locales/prismqml/
// zh_CN.json 核实存在（缺失时 tr 的第二参数兜底）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../shell" as Shell
import "../../theme" as Theme
import "./mock.js" as Mock

Item {
    id: control

    // ==================== Internal State ====================
    property var _fullSettings: null      // 后端完整对象（原样保留基底）

    // V1.3 A 批：导入成功后经外壳转发到根的 configImported（shell/AppShell.qml
    // 同名信号 → App.qml）。子页与根之间无 id 通路，故走这层中转。
    signal configImported(string reason)
    property bool _loading: false
    property bool _saving: false

    // ==================== 日志配置（独立命令，不走 save_settings） ====================
    // 契约（读自 backend，未猜）：
    //   get_log_config → LogConfig{ enabled: bool, level: String }
    //     （backend/src/proxy/types.rs:317-327，#[serde(rename_all="camelCase")]，
    //       两字段均带 serde default：true / "info"）
    //   set_log_config { config } → bool（host/mod.rs:476 + args.rs:318-322；
    //     整对象写入，故必须回传完整 LogConfig 而非增量）
    //   上游 UI 语义（components/settings/LogConfigPanel.tsx:31-41）：改动即写、
    //     失败回滚本地值并 toast —— 本页同款「改即存」策略。
    property var _logConfig: null         // { enabled, level } | null
    readonly property var _logLevels: ["error", "warn", "info", "debug", "trace"]

    // ==================== Codex 会话压缩（独立命令，不走 save_settings） ====================
    // 契约（读自 backend，未猜）：
    //   get_codex_session_compression → bool（host/mod.rs:460-462 →
    //     services/codex_session_compression.rs:28 is_enabled，以 config.toml 为准）
    //   set_codex_session_compression { enabled } → bool（host/args.rs:306-310；
    //     service set_enabled :37-50「已是目标态不写文件，返回写入后的状态」→
    //     **返回值才是权威状态**，上游据此回填 UI）
    //   两者均与 AppSettings 字段无关（不落 settings 表），故不进 save 载荷。
    //   上游 UI 语义（components/settings/CodexAuthSettings.tsx:55-67）：
    //   改即存、用返回值覆盖本地态、失败 toast 并保留原值。
    property bool _codexCompression: false
    property bool _codexCompressionLoading: false

    // ==================== Functions ====================
    function _get(key, fallback) {
        if (!_fullSettings) return fallback
        var value = _fullSettings[key]
        return (value === undefined || value === null) ? fallback : value
    }

    function load() {
        _loading = true
        Api.invoke("get_settings").then(function (settings) {
            _fullSettings = (settings && typeof settings === "object") ? settings : {}
            _loading = false
        }).catch(function (error) {
            _loading = false
            _notify.show(Theme.I18n.tr("common.error", "错误"),
                         String(error && error.message ? error.message : error),
                         "error")
        })
    }

    function loadLogConfig() {
        Api.invoke("get_log_config").then(function (config) {
            control._logConfig = (config && typeof config === "object") ? config : null
        }).catch(function (error) {
            control._logConfig = null
            control._notify.show("get_log_config",
                                 String(error && error.message ? error.message : error),
                                 "warning")
        })
    }

    // 改即存（上游 LogConfigPanel.handleChange 同语义）：合并成完整 LogConfig 整体回传。
    function setLogConfig(updates) {
        var base = control._logConfig || { enabled: true, level: "info" }
        var next = { enabled: base.enabled, level: base.level }
        for (var key in updates) next[key] = updates[key]
        var previous = control._logConfig
        control._logConfig = next
        Api.invoke("set_log_config", { config: next }).then(function () {
            control._logConfig = next
        }).catch(function (error) {
            control._logConfig = previous          // 失败回滚（上游同款）
            control._notify.show("set_log_config",
                                 String(error && error.message ? error.message : error),
                                 "error")
        })
    }

    function loadCodexCompression() {
        control._codexCompressionLoading = true
        Api.invoke("get_codex_session_compression").then(function (enabled) {
            control._codexCompression = !!enabled
            control._codexCompressionLoading = false
        }).catch(function (error) {
            // 与上游一致：读失败静默降级为 false（CodexAuthSettings.tsx:42 .catch(() => false)）
            control._codexCompression = false
            control._codexCompressionLoading = false
            void error
        })
    }

    function setCodexCompression(enabled) {
        Api.invoke("set_codex_session_compression", { enabled: enabled })
            .then(function (actual) {
                // 用后端返回的写入后状态覆盖，而非直接采信请求值
                control._codexCompression = !!actual
            })
            .catch(function (error) {
                _notify.show("set_codex_session_compression",
                             String(error && error.message ? error.message : error),
                             "error")
                control.loadCodexCompression()   // 回滚到权威值
            })
    }

    // ==================== data 规划 A 类批：新增接线（2026-12-25）====================
    // 十命令逐条核对结论（注册状态 grep backend/src/host/mod.rs）：
    //   ✅已接（本轮或既有批次）：get_app_mode（本轮）、get_config_dir（本轮）、
    //     get_rectifier/get_optimizer/get_privacy_filter_config（get 三条 :957/:960/:963
    //     早已注册；**set_* 三条未注册**——commands/settings.rs:783/799/815 有实现、
    //     host 零命中 ⇒ mock 顶替写路径，QML 照上游契约写好，注册后无需改动）、
    //     get_codex_sessions_disk_usage（:893 本轮接）、has_codex_unify_history_backup
    //     （:890 本轮接）、apply/clear_claude_onboarding_skip（:1576/:1581 本轮接）、
    //     apply_claude_plugin_config（:1565 本轮接）。

    // ---- 整流器 / 优化器 / 隐私过滤（三面板，改即存）----
    // 契约：get_*_config → Config 对象（proxy/types.rs:162-252 serde camelCase +
    // default）；set_*_config { config } → bool（上游 settings.ts:465-486；整对象回传）。
    // 上游语义（RectifierConfigPanel.tsx:39-60、PrivacyFilterConfigPanel.tsx:26-34）：
    // **改即存**——先乐观写本地值、set 失败回滚 + toast；子开关 disabled={!enabled}；
    // mediaHeuristic 额外依赖 requestMediaFallback（:120-140 双 disabled）；
    // isLoading 期间整卡不渲染（:62 return null）。
    property var _rectifier: null          // null=未加载
    property var _optimizer: null
    property var _privacyFilter: null

    function loadConfigPanels() {
        Api.invoke("get_rectifier_config").then(function (c) {
            control._rectifier = (c && typeof c === "object") ? c : null
        }).catch(function (error) {
            control._rectifier = null      // 上游 catch 只 console.error → 保持 null
            void error
        })
        Api.invoke("get_optimizer_config").then(function (c) {
            control._optimizer = (c && typeof c === "object") ? c : null
        }).catch(function (error) { control._optimizer = null; void error })
        Api.invoke("get_privacy_filter_config").then(function (c) {
            control._privacyFilter = (c && typeof c === "object") ? c : null
        }).catch(function (error) { control._privacyFilter = null; void error })
    }

    // 改即存通用形：合并完整对象、乐观更新、失败回滚+toast（上游 handleChange 同构）。
    function savePanelConfig(cfgName, command, updates) {
        var base = control["_" + cfgName]
        if (!base) return
        var next = JSON.parse(JSON.stringify(base))
        for (var key in updates) next[key] = updates[key]
        var previous = base
        control["_" + cfgName] = next
        Api.invoke(command, { config: next }).then(function () {
            control["_" + cfgName] = next
        }).catch(function (error) {
            control["_" + cfgName] = previous       // 上游同款回滚
            control._notify.show(command,
                String(error && error.message ? error.message : error), "error")
        })
    }
    function setRectifier(updates) { control.savePanelConfig("rectifier", "set_rectifier_config", updates) }
    function setOptimizer(updates) { control.savePanelConfig("optimizer", "set_optimizer_config", updates) }
    function setPrivacyFilter(updates) { control.savePanelConfig("privacyFilter", "set_privacy_filter_config", updates) }

    // ---- Claude 插件 / 初次安装确认（save() 伴随命令）----
    // 上游触发点在保存链路（useSettings.ts:342-368 autoSave / :485-506 manualSave）：
    //   skipClaudeOnboarding 变化 → apply/clear_claude_onboarding_skip（无参），
    //     失败 toast（skipFailed/clearSkipFailed），不回滚已存设置；
    //   enableClaudePluginIntegration 变化 → syncClaudePluginIfChanged（:200-209）：
    //     **开**→ get_current_provider{app:"claude"} 取当前 id → get_providers{app:"claude"}
    //     判 category → apply_claude_plugin_config{official:isOfficial}；
    //     **关**→ 恒 {official:true}；随后 syncCurrentProvidersLiveSafe——本后端
    //     **未注册**该命令（grep 0 命中）⇒ 跳过并在 README 记档。
    function syncClaudeOnboardingCompanion(prevEnabled) {
        var nextValue = !!control._fullSettings.skipClaudeOnboarding
        if (nextValue === prevValue) return
        Api.invoke(nextValue ? "apply_claude_onboarding_skip"
                             : "clear_claude_onboarding_skip")
            .catch(function (error) {
                control._notify.show(Theme.I18n.tr(nextValue
                    ? "notifications.skipClaudeOnboardingFailed"
                    : "notifications.clearClaudeOnboardingSkipFailed", ""),
                    String(error && error.message ? error.message : error), "error")
            })
    }

    // （旧版 syncClaudePluginCompanion 已下移合并到本节的带尾随同步版本，避免两份同名。）
    function notifyPluginSyncFailed(error) {
        control._notify.show(
            Theme.I18n.tr("notifications.syncClaudePluginFailed", "同步 Claude 插件失败"),
            String(error && error.message ? error.message : error), "error")
    }

    // ---- 尾随同步 sync_current_providers_live（2026-12-25 接通）----
    // 【注册现状】backend/src/host/mod.rs:900 `reg!("sync_current_providers_live", …)`
    //   → commands::sync_current_providers_live_headless（commands/import_export.rs）。
    //   此前 README 记的「后端未注册」是旧口径，已按实际行号更正。
    // 【上游调用点，逐条对齐】
    //   ① 插件开关路径 —— useSettings.ts:194-224 syncClaudePluginIfChanged：
    //      apply_claude_plugin_config 之后**无条件** await syncCurrentProvidersLiveSafe()，
    //      !ok 则 console.warn + toast(notifications.syncClaudePluginFailed)。
    //   ② 目录覆盖变更路径 —— useSettings.ts:534-551：save 成功后，若插件同步
    //      **没做过**（!pluginSynced）且任一 syncsLive 应用目录发生变化，再同步一次；
    //      !ok 只 console.warn，**不 toast**。
    //   syncsLive=true 的应用集（config/directoryApps.ts:11-…）：claude /
    //   claude-desktop / codex / gemini / grokbuild / opencode / openclaw / hermes /
    //   agy / zcode —— pi/mcode/kimi/dsh/omp/copilot/workbuddy/codebuddy/qoder 为 false。
    // 【为什么用 syncLiveAfterChange 而不是各处内联】两条路径共用同一条
    //   「无参调用 + 失败处理」逻辑，差别只在失败是否 toast ⇒ 一个带 flag 的函数即可，
    //   与上游 syncCurrentProvidersLiveSafe（postChangeSync.ts:7-19，吞异常返 ok）同构。
    function syncLiveAfterChange(toastOnError) {
        Api.invoke("sync_current_providers_live").then(function () {
            // 上游成功分支无任何 UI 动作（postChangeSync.ts:11-14 只返回 ok:true）
        }).catch(function (error) {
            console.warn("[settings] sync_current_providers_live failed: "
                         + String(error && error.message ? error.message : error))
            if (!toastOnError) return
            control.notifyPluginSyncFailed(error)
        })
    }

    /// 插件同步链路的尾随同步。返回值语义与上游一致：**true＝本次已做过同步**，
    /// 供 save() 判断目录变更路径是否还需补一次（useSettings.ts:534-543 pluginSynced）。
    function syncClaudePluginCompanion(prevEnabled) {
        var enabled = !!control._fullSettings.enableClaudePluginIntegration
        if (enabled === prevEnabled) return false
        if (!enabled) {
            // 关路径：恒 official:true（上游 :208）
            Api.invoke("apply_claude_plugin_config", { official: true })
                .then(function () { control.syncLiveAfterChange(true) })
                .catch(function (error) { notifyPluginSyncFailed(error) })
            return true
        }
        // 开路径：查当前供应商 id → 查全量 → 判 category（上游 :201-207 逐行照抄）
        Api.invoke("get_current_provider", { app: "claude" })
            .then(function (currentId) {
                if (!currentId)
                    return Api.invoke("apply_claude_plugin_config", { official: false })
                        .then(function () { control.syncLiveAfterChange(true) })
                return Api.invoke("get_providers", { app: "claude" }).then(function (all) {
                    var entry = (all && currentId in all) ? all[currentId] : null
                    var isOfficial = !!(entry && entry.category === "official")
                    return Api.invoke("apply_claude_plugin_config", { official: isOfficial })
                        .then(function () { control.syncLiveAfterChange(true) })
                })
            })
            .catch(function (error) { notifyPluginSyncFailed(error) })
        return true
    }

    /// 目录覆盖变更后的尾随同步（上游 useSettings.ts:534-551）。
    /// prevDirs 必须是 save **之前**捕获的目录字段快照（sanitizeDirectoryFields 等价：
    /// 只取 _directoryApps 里 syncsLive 为真的那些 field）。
    /// pluginSynced 为真时跳过——插件路径已经同步过，不重复发。
    function syncLiveAfterDirectoryChange(prevDirs, pluginSynced) {
        if (pluginSynced) return
        var changed = false
        for (var i = 0; i < control._directoryApps.length; ++i) {
            var entry = control._directoryApps[i]
            if (!control._liveSyncFields[entry.app]) continue  // syncsLive=false 的不参与
            var before = prevDirs ? prevDirs[entry.field] : undefined
            var after = control._fullSettings ? control._fullSettings[entry.field] : undefined
            if (before !== after) { changed = true; break }
        }
        if (!changed) return
        control.syncLiveAfterChange(false)     // 目录路径失败只 warn、不 toast（上游同）
    }

    // config/directoryApps.ts 中 syncsLive=true 的应用集合（2026-12-25 逐项核对）。
    readonly property var _liveSyncFields: ({
        claude: true, "claude-desktop": true, codex: true, gemini: true,
        grokbuild: true, opencode: true, openclaw: true, hermes: true,
        agy: true, zcode: true
    })

    // ---- Codex：磁盘占用 + 统一历史备份探测 + 统一开关 ----
    // 磁盘占用（CodexAuthSettings.tsx:43-51）：读失败 catch(() => null) **静默**，
    // UI 只在非 null 时显示 description 行（:166-170，formatBytes + Usage key）。
    property var _codexDiskBytes: null      // number|null；null=不显示
    function loadCodexDiskUsage() {
        Api.invoke("get_codex_sessions_disk_usage").then(function (bytes) {
            control._codexDiskBytes = (typeof bytes === "number") ? bytes : null
        }).catch(function (error) { control._codexDiskBytes = null; void error })
    }
    readonly property string _codexCompressionUsageText: control._codexDiskBytes === null
        ? ""
        : Theme.I18n.fmt("settings.codexSessionCompressionUsage",
                         { size: control._formatBytes(control._codexDiskBytes || 0) })

    // 统一历史备份探测（:71-81）只在**关闭**确认框弹出前发一次，决定「还原备份」
    // 勾选是否出现（showRestoreOption :96-98 = hasBackup || 设置里曾勾迁入）。
    property bool _hasUnifyBackup: false
    property bool _unifySaving: false       // 上游 onChange 保存中禁用开关/确认按钮

    function requestUnifyToggle(enable) {
        if (control._unifySaving) return
        if (!enable) {
            // 关：先探测有无迁移备份再弹确认框（上游 handleUnifyHistoryChange :72-81）
            Api.invoke("has_codex_unify_history_backup")
                .catch(function () { return false })     // :77 .catch(() => false)
                .then(function (hasBackup) {
                    control._hasUnifyBackup = !!hasBackup
                    unifyOffConfirm.open()
                })
            return
        }
        unifyOnConfirm.open()
    }

    /// 确认开启：save({unify:true, migrateExisting})（handleEnableConfirm :84-92）。
    /// ConfirmDialog 无 checkbox 属性 ⇒ 用两个确认按钮表达勾选项（有意差异，README 记档）。
    function confirmUnifyOn(migrateExisting) {
        if (!_fullSettings || control._unifySaving) return
        control._unifySaving = true
        control._prevLaunchOnStartup = !!_fullSettings.launchOnStartup
        var payload = JSON.parse(JSON.stringify(_fullSettings))
        payload.unifyCodexSessionHistory = true
        payload.unifyCodexMigrateExisting = !!migrateExisting
        control.savePayloadWithSwitches(payload)
    }

    /// 确认关闭：先 save({unify:false, migrate:false})，**保存失败绝不还原**
    /// （:104-108），成功且勾选保留才调 restore（handleDisableConfirm :102-132）。
    function confirmUnifyOff(restoreBackup) {
        if (!_fullSettings || control._unifySaving) return
        control._unifySaving = true
        control._prevLaunchOnStartup = !!_fullSettings.launchOnStartup
        var payload = JSON.parse(JSON.stringify(_fullSettings))
        payload.unifyCodexSessionHistory = false
        payload.unifyCodexMigrateExisting = false
        Api.invoke("save_settings", { settings: payload }).then(function () {
            control._unifySaving = false
            control._fullSettings = payload
            if (!restoreBackup) return
            control.restoreUnifiedHistory()
        }).catch(function (error) {
            control._unifySaving = false
            control._notify.show(Theme.I18n.tr("settings.saveFailedGeneric", "保存失败，请重试"),
                String(error && error.message ? error.message : error), "error")
        })
    }

    // save() 共用尾段：launchOnStartup 变化才补调 set_auto_launch（同 save() :1060-1078）。
    // prevLaunchSnapshot 由调用方在改动前置入。
    property var _prevLaunchOnStartup: false
    function savePayloadWithSwitches(payload) {
        var prevLaunch = !!(_prevLaunchOnStartup)
        Api.invoke("save_settings", { settings: payload }).then(function () {
            control._saving = false
            control._unifySaving = false
            control._fullSettings = payload
            control._notify.show(Theme.I18n.tr("mcp.msg.saved", "已保存"), "", "success")
            if (payload.launchOnStartup !== prevLaunch) {
                Api.invoke("set_auto_launch", { enabled: payload.launchOnStartup })
                    .catch(function (error) {
                        control._notify.show(
                            Theme.I18n.tr("settings.autoLaunchFailed", "设置开机自启失败"),
                            String(error && error.message ? error.message : error),
                            "error")
                    })
            }
        }).catch(function (error) {
            control._saving = false
            control._unifySaving = false
            control._notify.show(Theme.I18n.tr("settings.saveFailedGeneric", "保存失败，请重试"),
                String(error && error.message ? error.message : error), "error")
        })
    }

    // ---- get_app_mode：路由分组「正在使用路由的应用」（RoutingSection.tsx:124-149、:390-410）----
    // 六应用清单照 appSpecs.ts:380-383（localProxy 全部 ∪ routeMode-only）＝
    // claude/codex/gemini/grokbuild/agy/claude-desktop，顺序同默认序。
    // 非 direct 者进列表；name = providers[routeProviderId].name，查不到显示 "—"（:143-148）。
    readonly property var _routeModeApps: [
        { app: "claude", nameKey: "apps.claude" },
        { app: "codex", nameKey: "apps.codex" },
        { app: "gemini", nameKey: "apps.gemini" },
        { app: "grokbuild", nameKey: "apps.grokbuild" },
        { app: "agy", nameKey: "apps.agy" },
        { app: "claude-desktop", nameKey: "apps.claudeDesktop" }
    ]
    property var _appModes: ({})             // app → AppModeView
    property var _providerNames: ({})        // providerId → name
    property bool _routingLoaded: false

    function loadAppModes() {
        control._appModes = ({})
        control._providerNames = ({})
        control._routingLoaded = false
        var apps = []
        control._routeModeApps.forEach(function (e) { apps.push(e.app) })
        var pending = apps.length
        function done() {
            pending -= 1
            if (pending === 0) control._routingLoaded = true
        }
        var offCount = 0
        apps.forEach(function (app) {
            Api.invoke("get_app_mode", { appType: app }).then(function (view) {
                var next = Object.assign({}, control._appModes)
                next[app] = (view && typeof view === "object") ? view : null
                control._appModes = next
            }).catch(function () { void 0 }).then(done)   // 单条失败静默（上游 useQueries 同）
        })
        // 路由目标名字解析：对六个 app 并发 get_providers 合并 id→name 表
        // （上游按 app 各挂一个 useProvidersQuery；本外壳无查询缓存 ⇒ 逐 app 拉取）。
        apps.forEach(function (app) {
            Api.invoke("get_providers", { app: app }).then(function (all) {
                if (!all || typeof all !== "object") return
                var names = Object.assign({}, control._providerNames)
                for (var id in all)
                    if (all[id] && all[id].name) names[id] = all[id].name
                control._providerNames = names
            }).catch(function () { void 0 }).then(function () { offCount += 1 })
        })
        void offCount
    }

    // 「正在使用路由的应用」行数据（上游 :139-149 usingApps 派生）。
    readonly property var _usingRouteApps: {
        var out = []
        if (!control._routingLoaded) return out
        control._routeModeApps.forEach(function (entry) {
            var view = control._appModes[entry.app]
            if (!view || !view.mode || view.mode === "direct") return
            var name = "—"
            if (view.routeProviderId && control._providerNames
                    && view.routeProviderId in control._providerNames)
                name = control._providerNames[view.routeProviderId]
            out.push({ app: entry.app,
                       appName: Theme.I18n.tr(entry.nameKey, entry.app),
                       mode: view.mode,
                       modeLabel: Theme.I18n.tr("mode.names." + view.mode, view.mode),
                       detail: Theme.I18n.fmt(view.mode === "stack"
                           ? "routingSettings.stackDetail" : "routingSettings.routeDetail",
                           { name: name }) })
        })
        return out
    }
    readonly property string _usingAppsTitle: Theme.I18n.fmt(
        "routingSettings.usingApps", { count: control._usingRouteApps.length })

    // ---- get_config_dir：存储位置分组的逐应用目录展示行 ----
    // **形状差记档**：host 注册版是无参回调 {path}（mod.rs:1655-1658），上游是
    // {app} → 裸 string（settings.ts:126-131）。QML 统一读 `r.path ?? r` 兼容两形。
    // 上游消费点是 DirectoryInput.resolvedValue（输入框占位底值）＋覆盖后显示覆盖值
    // （DirectorySettings.tsx:11-33）。本批做成只读展示行（应用名 + 生效路径），
    // 19 应用逐个可编辑输入框+浏览/重置超出本批范围（README 记档为有意差异）。
    readonly property var _directoryApps: [
        { app: "claude", field: "claudeConfigDir", nameKey: "apps.claude" },
        { app: "claude-desktop", field: "claudeDesktopConfigDir", nameKey: "apps.claude-desktop" },
        { app: "codex", field: "codexConfigDir", nameKey: "apps.codex" },
        { app: "gemini", field: "geminiConfigDir", nameKey: "apps.gemini" },
        { app: "grokbuild", field: "grokConfigDir", nameKey: "apps.grokbuild" },
        { app: "opencode", field: "opencodeConfigDir", nameKey: "apps.opencode" },
        { app: "openclaw", field: "openclawConfigDir", nameKey: "apps.openclaw" },
        { app: "hermes", field: "hermesConfigDir", nameKey: "apps.hermes" },
        { app: "pi", field: "piConfigDir", nameKey: "apps.pi" },
        { app: "mcode", field: "mcodeConfigDir", nameKey: "apps.mcode" },
        { app: "kimi", field: "kimiConfigDir", nameKey: "apps.kimi" },
        { app: "dsh", field: "dshConfigDir", nameKey: "apps.dsh" },
        { app: "agy", field: "agyConfigDir", nameKey: "apps.agy" },
        { app: "omp", field: "ompConfigDir", nameKey: "apps.omp" },
        { app: "copilot", field: "copilotConfigDir", nameKey: "apps.copilot" },
        { app: "workbuddy", field: "workbuddyConfigDir", nameKey: "apps.workbuddy" },
        { app: "codebuddy", field: "codebuddyConfigDir", nameKey: "apps.codebuddy" },
        { app: "zcode", field: "zcodeConfigDir", nameKey: "apps.zcode" },
        { app: "qoder", field: "qoderConfigDir", nameKey: "apps.qoder" }
    ]
    property var _resolvedDirs: ({})         // app → 默认目录字符串
    property bool _configDirsLoaded: false

    // ======== A 类散件三接入（2026-12-26；上游出处见各段注释）========
    // get_auto_update_status（UpdateContext.tsx:71-81 refreshAutoUpdate）：
    // supported/enabled 等字段照 backend AutoUpdateStatus serde camelCase
    // （backend/src/app_update.rs:44-58）。上游用它做开关的 disabled/说明文案
    // （AboutSection.tsx:341-346）——照上游：supported=false 时 disabled＋说明键。
    property bool _autoUpdateSupported: true      // 未加载前默认可用（避免误 disable 闪现）
    property bool _isPortable: false              // is_portable_mode（misc.rs：bool）
    property string _agyAdminGatewayPath: ""      // get_agy_admin_gateway_path（config.rs：string|null）

    /// is_portable_mode：一次性、无参、返回裸 bool。失败保持 false=桌面版形态，补日志。
    function loadPortableMode() {
        Api.invoke("is_portable_mode").then(function (v) {
            control._isPortable = v === true
        }).catch(function (error) {
            // 同上：失败静默保持 false（桌面版形态），只补日志。
            console.warn("[settings] is_portable_mode failed: "
                         + String(error && error.message ? error.message : error))
        })
    }

    /// get_auto_update_status：挂载期取一次（上游 UpdateContext useEffect 同语义），
    /// 只影响开关可见性与说明文案，不接管 checked（checked 仍走 save 载荷链）。
    function loadAutoUpdateStatus() {
        Api.invoke("get_auto_update_status").then(function (status) {
            if (!status || typeof status !== "object") return
            control._autoUpdateSupported = status.supported !== false
        }).catch(function (error) {
            // 全局规则「每个 catch 必有日志」：行为仍静默（保持 _autoUpdateSupported=true
            // 不误藏开关），只多记一条带诊断上下文的告警（照本文件 :245 既有写法）。
            console.warn("[settings] get_auto_update_status failed: "
                         + String(error && error.message ? error.message : error))
        })
    }

    /// get_agy_admin_gateway_path：上游 SwitchModePanel.tsx:164-169 每 5s 轮询
    /// （enabled: app==="agy"）。红线 25：Timer 只负责触发，invoke 本身异步；
    /// 页面不可见（settingsLoader visible=false / sourceComponent=null）时停表。
    Timer {
        id: agyGatewayTimer
        interval: 5000
        repeat: true
        running: control.visible && control._isAgyDirectoryKnown
        onTriggered: control.loadAgyAdminGatewayPath()
    }
    readonly property bool _isAgyDirectoryKnown: control._configDirsLoaded

    function loadAgyAdminGatewayPath() {
        Api.invoke("get_agy_admin_gateway_path").then(function (p) {
            control._agyAdminGatewayPath = (typeof p === "string") ? p : ""
        }).catch(function (error) {
            // 同上：静默语义不变（保持旧值，下轮 Timer 自重试＝上游 query 同语义），
            // 只补日志保留诊断上下文。
            console.warn("[settings] get_agy_admin_gateway_path failed: "
                         + String(error && error.message ? error.message : error))
        })
    }

    function loadConfigDirs() {
        control._resolvedDirs = ({})
        control._configDirsLoaded = false
        control._directoryApps.forEach(function (entry) {
            Api.invoke("get_config_dir", { app: entry.app }).then(function (result) {
                var path = ""
                if (typeof result === "string") path = result
                else if (result && typeof result.path === "string") path = result.path
                var next = Object.assign({}, control._resolvedDirs)
                next[entry.app] = path
                control._resolvedDirs = next
            }).catch(function () { void 0 }).then(function () {
                control._configDirsLoaded = true     // 单条失败不阻塞整组判定
            })
        })
    }

    /// 展示值：覆盖值优先，空则回落默认目录（DirectoryInput displayValue :27-30 语义）。
    function directoryDisplay(app, field) {
        var ov = control._fullSettings ? control._get(field, "") : ""
        return ov !== "" ? ov : (control._resolvedDirs[app] || "")
    }    // ==================== Codex 统一会话历史还原（restore_codex_unified_history） ====================
    // 契约（读自 backend，未猜）：
    //   restore_codex_unified_history → { restoredJsonlFiles, restoredStateRows,
    //     skippedReason? }（host/mod.rs:988-990 → commands/settings.rs:387-…；
    //     结构 settings.rs:328-336 serde camelCase，skipped_reason skip_if_none）。
    //   幂等，可安全重试（settings.rs:385 注释「幂等，可安全重试」）。
    //   上游触发时机（CodexAuthSettings.tsx:100-132 handleDisableConfirm）：**关闭
    //   「统一 Codex 会话历史」开关的确认弹窗**里带「把迁入的官方会话还原回官方组」
    //   勾选（默认勾上），用户确认后先 save(unify=false) —— 保存失败则绝不还原
    //   （:105-107 注释：否则开关仍开着而会话已被翻回，历史被拆成两半）—— 成功且
    //   勾选保留时才调本命令。三种结果各有一条 toast：
    //     skippedReason === "unify_toggle_on" → info SkippedToggleOn
    //     skippedReason 其他值               → info RestoreNothing
    //     无 skippedReason                    → success RestoreCompleted(files/rows)
    //     reject                              → error RestoreFailed
    // 本页面没有 unify 开关 UI（save_settings 已覆盖该字段原样保留），故按上游语义
    // 提供独立入口：确认框 → 调命令 → 四分支 toast。**不改动 _fullSettings**：
    // 该命令只写 codex 会话目录，不落 settings 表。
    property bool _restoreBusy: false

    function restoreUnifiedHistory() {
        if (control._restoreBusy) return
        control._restoreBusy = true
        Api.invoke("restore_codex_unified_history").then(function (result) {
            control._restoreBusy = false
            var r = (result && typeof result === "object") ? result : {}
            if (r.skippedReason) {
                // 上游 :114-121：跳过不算成功，两条 info 文案按原因分流。
                var key = r.skippedReason === "unify_toggle_on"
                    ? "settings.unifyCodexHistoryRestoreSkippedToggleOn"
                    : "settings.unifyCodexHistoryRestoreNothing"
                control._notify.show(Theme.I18n.tr(key, ""), "", "info")
                return
            }
            control._notify.show(Theme.I18n.fmt(
                "settings.unifyCodexHistoryRestoreCompleted",
                { files: r.restoredJsonlFiles || 0, rows: r.restoredStateRows || 0 }),
                "", "success")
        }).catch(function (error) {
            control._restoreBusy = false
            // 失败不改任何状态（命令本身幂等，重试点按钮即可）。
            control._notify.show(
                Theme.I18n.tr("settings.unifyCodexHistoryRestoreFailed",
                              "还原官方会话历史失败，请重试"),
                String(error && error.message ? error.message : error), "error")
        })
    }

    // ==================== 打开位置按钮（V1.3 能力 B/C：reveal_path / open_path） ====
    // 契约与出处（读上游+backend INVENTORY「V1.3 HostOps 能力扩展契约」:1717-1727，未猜）：
    //   reveal_app_log_file  → 无参 → bool（能力 B reveal_path；上游消费点
    //     SettingsPage.tsx:455-466 handleRevealLogFile，按钮在该文件 :671-681——
    //     「应用诊断日志」分组的**标题行右侧 actions 位**，文案
    //     settings.advanced.logConfig.openLog「打开日志」+ FolderOpen 图标）。
    //   reveal_backup_location { id } → bool（能力 B；上游 BackupStorageSection.tsx:
    //     :47-54 handleReveal + :141-149 每行 FolderOpen 小按钮，aria-label
    //     settings.backupStorage.reveal「在文件管理器中显示」）。
    //   数据源 list_backup_locations（host/mod.rs:730-732 已注册；结构
    //     services/backup_storage.rs:20-33 serde camelCase
    //     {id,path,sizeBytes,itemCount,lastModified?,deletable}）。
    //   **两条 reveal 命令在 host/mod.rs 尚未注册**（INVENTORY:89 标 P2；backend
    //     本批接线中）⇒ 真实进程会落「未注册的命令」或「宿主不支持：…」错误串，
    //     按指令一律只 toast、不改任何状态。
    property var _backupLocations: null      // BackupLocation[]；null=未加载
    property bool _revealBusy: false

    function loadBackupLocations() {
        Api.invoke("list_backup_locations").then(function (result) {
            control._backupLocations = Array.isArray(result) ? result : []
        }).catch(function (error) {
            control._backupLocations = []
            control._notify.show("list_backup_locations",
                String(error && error.message ? error.message : error), "warning")
        })
    }

    // 上游 handleReveal 语义（BackupStorageSection.tsx:47-54）：成功静默、失败
    // toast（extractErrorMessage(error) || revealFailed）。这里补上错误文本参数
    // ——本项目 Toast 是 title+message 双段，塞进 message 更实用，title 用固定词。
    function revealBackupLocation(id) {
        if (control._revealBusy) return
        control._revealBusy = true
        Api.invoke("reveal_backup_location", { id: id })
            .then(function () { control._revealBusy = false })
            .catch(function (error) {
                control._revealBusy = false
                var msg = String(error && error.message ? error.message : error)
                control._notify.show(
                    Theme.I18n.tr("settings.backupStorage.revealFailed", "打开文件夹失败"),
                    msg, "error")
            })
    }

    // 上游 handleRevealLogFile 语义（SettingsPage.tsx:455-466）：成功静默、失败
    // toast openLogFailed（{{error}} 插值）。命令返回 bool，成功即已打开。
    function revealAppLogFile() {
        if (control._revealBusy) return
        control._revealBusy = true
        Api.invoke("reveal_app_log_file")
            .then(function () { control._revealBusy = false })
            .catch(function (error) {
                control._revealBusy = false
                control._notify.show(Theme.I18n.fmt(
                    "settings.advanced.logConfig.openLogFailed",
                    { error: String(error && error.message ? error.message : error) }),
                    "", "error")
            })
    }

    // 行文案：类别名取 settings.backupStorage.items.<id>.name（上游 itemText
    // BackupStorageSection.tsx:41-42，缺条目回退 id 本身——上游 defaultValue: id）。
    function backupName(index) {
        var loc = control._backupLocations
            && index >= 0 && index < control._backupLocations.length
            ? control._backupLocations[index] : null
        // 与确认框标题共用同一取词函数（避免两份实现漂移）。
        return control.backupNameOf(loc)
    }

    // 元信息行：<大小> · <条目数>（上游 :135-141 formatBytes + itemCount key）。
    // 字节格式化用与上游同义的 KB/MB/GB 阶梯（1024 进制）。
    function backupMeta(index) {
        var loc = control._backupLocations
            && index >= 0 && index < control._backupLocations.length
            ? control._backupLocations[index] : null
        if (!loc) return ""
        var countText = Theme.I18n.fmt("settings.backupStorage.itemCount",
                                       { count: loc.itemCount || 0 })
        return control._formatBytes(Number(loc.sizeBytes) || 0) + " · " + countText
    }

    // 「删除一类备份」（delete_backup_location → u64 释放字节数；实现
    // commands/import_export.rs:230-236 spawn_blocking → backup_storage::delete_location）。
    // 上游语义逐条复刻：
    //   · 只有 deletable 为真的行才显示删除按钮（BackupStorageSection.tsx:152）；
    //   · 前置确认弹窗（:172-215 Dialog）——标题 deleteConfirmTitle {{name}}、
    //     正文含 items.<id>.hint + deleteConfirmMessage {{path}} {{size}}；
    //   · 成功后 invalidate 备份列表（useBackupManager.ts:79-87）⇒ 等价于重拉
    //     list_backup_locations；且 **id === "skills" 时另刷 skills 备份**
    //     （注释「Skills 页的备份列表与这里删的是同一个目录」）——本外壳无跨页
    //     查询缓存，SkillsPage 自行重拉，故此处只重拉本页列表并在 README 记明差异；
    //   · 成功 toast deleteSuccess {{size}}（formatBytes 同 backupMeta 阶梯）、
    //     失败 toast deleteFailed。isDeleting 期间确认框两按钮均禁用（:196/:205）。
    property var _pendingDelete: null       // 待确认删除的 BackupLocation
    property bool _deletingBusy: false

    function requestDeleteBackup(index) {
        var loc = control._backupLocations
            && index >= 0 && index < control._backupLocations.length
            ? control._backupLocations[index] : null
        if (!loc || !loc.id) return
        control._pendingDelete = loc
        deleteBackupConfirm.open()
    }

    function doDeleteBackup() {
        var loc = control._pendingDelete
        if (!loc || control._deletingBusy) return
        control._deletingBusy = true
        Api.invoke("delete_backup_location", { id: loc.id })
            .then(function (freedBytes) {
                control._deletingBusy = false
                control._pendingDelete = null
                control._notify.show(Theme.I18n.fmt(
                    "settings.backupStorage.deleteSuccess",
                    { size: control._formatBytes(Number(freedBytes) || 0) }),
                    "", "success")
                control.loadBackupLocations()   // 上游 invalidate 的等价动作
            })
            .catch(function (error) {
                control._deletingBusy = false
                control._notify.show(
                    Theme.I18n.tr("settings.backupStorage.deleteFailed", "删除失败"),
                    String(error && error.message ? error.message : error),
                    "error")
            })
    }

    // 确认框三段文案的派生只读属性（绑定依赖 _pendingDelete，删除完成置 null
    // 后自动回落空串；QML 绑定求值，无需手工同步）。
    readonly property string _pendingDeleteName: control._pendingDelete
        ? control.backupNameOf(control._pendingDelete) : ""
    readonly property string _pendingDeleteSize: control._pendingDelete
        ? control._formatBytes(Number(control._pendingDelete.sizeBytes) || 0) : ""
    /// 上游确认框正文第一段 items.<id>.hint。上游 itemText 只对 name 给
    /// defaultValue: id；hint 缺条目时 t() 回 key 本身——这里取空串更干净
    /// （不向用户暴露点分键名），属有意差异，README 记明。
    readonly property string _pendingDeleteHint: {
        var loc = control._pendingDelete
        if (!loc || !loc.id) return ""
        return Theme.I18n.tr("settings.backupStorage.items." + loc.id + ".hint", "")
    }

    function backupNameOf(loc) {
        if (!loc || !loc.id) return ""
        return Theme.I18n.tr("settings.backupStorage.items." + loc.id + ".name",
                             String(loc.id))
    }

    // 字节格式化（1024 进制阶梯）：backupMeta 与本函数共用，避免两份实现漂移。
    function _formatBytes(bytes) {
        var v = Number(bytes) || 0
        var units = ["B", "KB", "MB", "GB", "TB"]
        var u = 0
        while (v >= 1024 && u < units.length - 1) { v /= 1024; ++u }
        return (u === 0 ? String(Math.round(v)) : v.toFixed(1)) + " " + units[u]
    }

    // ==================== SQL 导入导出（V1.3 A 批） ====================
    // 上游完整流程逐环节照抄 hooks/useImportExport.ts + components/settings/
    // ImportExportSection.tsx（行号见各分支注释）。关键语义：
    //   · 左按钮**双态**：未选文件→开对话框；已选→导入；进行中→禁用+「导入中...」
    //     （ImportExportSection.tsx:69 onClick={!selectedFile ? onSelectFile : onImport}，
    //      disabled={isImporting} :70，三态文案 :75-84）。
    //   · 对话框返回 null（用户取消）**静默**，不 toast（useImportExport.ts:52-55、
    //     :150-152）。
    //   · `success === false` 是**正常返回**而非 reject：走 message ‖ configCorrupted
    //     的 error 分支（:85-92）。
    //   · warning 非空 → partial-success（warning toast + 常驻卡片保留原因，:104-124）；
    //     warning 空 → success（importSuccess，:117-123）。
    //   · 成功先触发 onImportSuccess 再看 warning（:98-103 注释：解耦，避免后置同步
    //     部分失败时 UI 不刷新）。
    //   · 失败/部分成功时 selectedFile **保留**（上游不清，让用户看到是哪个文件）。
    // 命令形状（未注册期由 mock 覆盖；真实 backend 未接前会落「未注册的命令」toast，
    // 属预期）：open_file_dialog / save_file_dialog{defaultName} /
    // export_config_to_file{filePath} / import_config_from_file{filePath}。
    // ConfigTransferResult = { success, message, filePath?, backupId?, warning? }
    // （上游 settings.ts:13-19；backend import_export.rs:38-42 内联 json! 同键名）。
    property string _ieSelectedPath: ""     // 选中的 SQL 文件绝对路径；""=未选
    property string _ieStatus: "idle"       // idle | importing | success | partial | error
    property string _ieMessage: ""          // 卡片正文（error/partial 的原因文本）
    property string _ieBackupId: ""         // 导入返回的备份 ID（success 卡片显示）
    property bool _ieBusy: false            // 导入或导出飞行中

    /// 上游 useImportExport.ts:141-144 的时间戳格式：
    /// cc-switch-export-<YYYYMMDD_HHMMSS>.sql（本地时间）。
    function _ieDefaultName() {
        var now = new Date()
        function pad(n) { return (n < 10 ? "0" : "") + String(n) }
        var stamp = String(now.getFullYear()) + pad(now.getMonth() + 1)
                  + pad(now.getDate()) + "_" + pad(now.getHours())
                  + pad(now.getMinutes()) + pad(now.getSeconds())
        return "cc-switch-export-" + stamp + ".sql"
    }

    /// 只取路径末段作显示名（上游 ImportExportSection.tsx:39-42 按 /[\\/]/ 切分）。
    function _ieFileName(path) {
        if (!path) return ""
        var segs = String(path).split(/[\\/]/)
        return segs[segs.length - 1] || path
    }

    function clearIeSelection() {
        control._ieSelectedPath = ""
        control._ieStatus = "idle"
        control._ieMessage = ""
        control._ieBackupId = ""
    }

    // 上游 selectImportFile（:50-66）。
    function ieSelectFile() {
        Api.invoke("open_file_dialog").then(function (path) {
            if (!path) return                       // 取消：静默
            control._ieSelectedPath = String(path)
            control._ieStatus = "idle"
            control._ieMessage = ""
        }).catch(function (error) {
            control._notify.show(Theme.I18n.tr("settings.selectFileFailed", ""),
                String(error && error.message ? error.message : error), "error")
        })
    }

    // 上游 importConfig（:68-137）。
    function ieImport() {
        if (!control._ieSelectedPath) {
            control._notify.show(Theme.I18n.tr("settings.selectFileFailed", ""), "", "error")
            return
        }
        if (control._ieBusy) return                 // 防重入（:78）
        control._ieBusy = true
        control._ieStatus = "importing"
        control._ieMessage = ""
        Api.invoke("import_config_from_file", { filePath: control._ieSelectedPath })
            .then(function (result) {
                control._ieBusy = false
                var r = (result && typeof result === "object") ? result : {}
                if (r.success === false) {
                    // :85-92 —— 正常返回里的失败分支，不是 reject。
                    control._ieStatus = "error"
                    var msg = (r.message && String(r.message))
                              || Theme.I18n.tr("settings.configCorrupted", "")
                    control._ieMessage = msg
                    control._notify.show(msg, "", "error")
                    return
                }
                control._ieBackupId = r.backupId ? String(r.backupId) : ""
                // :98-103 —— 成功即刻触发外部刷新，与后面的 warning 判定解耦。
                control._onImportSuccess()
                var warning = r.warning ? String(r.warning).trim() : ""
                if (!warning) {
                    control._ieStatus = "success"
                    control._ieMessage = ""
                    control._notify.show(Theme.I18n.tr("settings.importSuccess", ""),
                                         "", "success")
                } else {
                    control._ieStatus = "partial"
                    control._ieMessage = warning
                    control._notify.show(Theme.I18n.fmt(
                        "settings.importPartialSuccess", {}) + "\n" + warning,
                        "", "warning")
                }
            })
            .catch(function (error) {
                control._ieBusy = false
                control._ieStatus = "error"
                var msg = String(error && error.message ? error.message : error)
                control._ieMessage = msg
                control._notify.show(Theme.I18n.fmt("settings.importFailedError",
                                                    { message: msg }), "", "error")
            })
    }

    // 上游 onImportSuccess（App.tsx:1443-1462）的等价物：本外壳无全局查询缓存，
    // 故发壳级信号让 providers 页下次显示时重拉；随后调 update_tray_menu——
    // **未注册时静默**（只 console.warn，不 toast），托盘菜单由宿主侧维护。
    function _onImportSuccess() {
        configImported("config-imported")
        Api.invoke("update_tray_menu").then(function () {
            // ok
        }).catch(function (error) {
            console.warn("SettingsPage: update_tray_menu 不可用（未注册或宿主不支持）: "
                         + String(error && error.message ? error.message : error))
        })
    }

    // 上游 exportConfig（:139-172）。
    function ieExport() {
        if (control._ieBusy) return
        control._ieBusy = true
        Api.invoke("save_file_dialog", { defaultName: control._ieDefaultName() })
            .then(function (destination) {
                if (!destination) {                 // :150-152 取消 → 静默
                    control._ieBusy = false
                    return
                }
                return Api.invoke("export_config_to_file",
                                  { filePath: String(destination) })
                    .then(function (result) {
                        control._ieBusy = false
                        var r = (result && typeof result === "object") ? result : {}
                        if (r.success !== false) {
                            var display = r.filePath ? String(r.filePath)
                                                     : String(destination)
                            control._notify.show(Theme.I18n.tr("settings.configExported", "")
                                                 + "\n" + display, "", "success")
                        } else {
                            var m = r.message ? ": " + String(r.message) : ""
                            control._notify.show(Theme.I18n.tr("settings.exportFailed", "") + m,
                                                 "", "error")
                        }
                    })
                    .catch(function (error) {
                        control._ieBusy = false
                        var msg = String(error && error.message ? error.message : error)
                        control._notify.show(Theme.I18n.fmt("settings.exportFailedError",
                                                            { message: msg }), "", "error")
                    })
            })
            .catch(function (error) {
                control._ieBusy = false
                control._notify.show("save_file_dialog",
                    String(error && error.message ? error.message : error), "error")
            })
    }

    // 状态卡片标题/正文（上游 ImportStatusMessage 四态的文案组合，:132-208）。
    function _ieCardTitle() {
        switch (control._ieStatus) {
        case "importing": return Theme.I18n.tr("settings.importing", "导入中...")
        case "success":   return Theme.I18n.tr("settings.importSuccess", "")
        case "partial":   return Theme.I18n.tr("settings.importPartialSuccess", "")
        case "error":     return Theme.I18n.tr("settings.importFailed", "导入失败")
        default:          return ""
        }
    }
    function _ieCardBody() {
        var lines = []
        if (control._ieStatus === "importing") {
            lines.push(Theme.I18n.common.loading || "")
        }
        if (control._ieBackupId !== "") {
            // 上游 success/partial 块都显示「备份ID: xxx」（:158-162 / :180-184）
            lines.push((Theme.I18n.tr("settings.backupId", "备份ID") + ": "
                        + control._ieBackupId))
        }
        if (control._ieStatus === "success") {
            lines.push(Theme.I18n.tr("settings.autoReload", "数据已刷新"))
        } else if (control._ieStatus === "partial") {
            if (control._ieMessage !== "") lines.push(control._ieMessage)
            lines.push(Theme.I18n.tr("settings.importPartialHint", ""))
        } else if (control._ieStatus === "error") {
            lines.push(control._ieMessage !== "" ? control._ieMessage
                                                 : Theme.I18n.tr("settings.importFailed", ""))
        }
        return lines.join("\n")
    }

    // ==================== CC Switch 配置目录（V1.3 E 批前置） ====================
    // 契约（grep backend/src/host/mod.rs 核实注册状态，未猜）：
    //   get_app_config_dir_override  无参 → string | null（host/mod.rs:809-811 reg_sync!）
    //   set_app_config_dir_override { path: Option<String> } → bool
    //                                （host/mod.rs:834-837；args.rs:329-331
    //                                 SetAppConfigDirOverrideArgs { path: Option<String> }
    //                                 —— **null 表示恢复默认**，不是报错）
    //   pick_directory { defaultPath } → string | null
    //                                （**backend 已同步为上游形状**：入参 defaultPath、
    //                                 返回裸 string|null，见 host/mod.rs pick_directory
    //                                 注册处与上游 settings.ts:172-174。null = 用户取消）
    //   restart_app               → bool（**host/mod.rs 未注册**，见 README E 批节）
    // 上游 UI（components/settings/SettingsPage.tsx:565-603「存储位置」区块 +
    // components/settings/DirectorySettings.tsx:19-77 DirectoryInput）：
    //   · 一个文本输入（placeholder settings.browsePlaceholderApp）+ 浏览按钮 +
    //     重置按钮（DirectorySettings.tsx:54-74，aria-label browseDirectory/resetDefault）；
    //   · 显示值 = value ?? resolvedValue ?? ""（:30-33，覆盖值为空时回落到解析值）；
    //   · **校验只有一条**：sanitizeDir = trim 后非空否则 undefined
    //     （config/directoryApps.ts:199-203）——不做存在性/合法性检查；
    //   · 重置 = 把该字段置 undefined（useDirectorySettings.ts:518-528），即"下次保存时
    //     传 null"，**不立即调命令**；
    //   · 目录变化后标题行右侧出现「保存」按钮（SettingsPage.tsx:568-580 appConfigDirty）。
    property string _appCfgDir: ""            // 当前覆盖值（"" = 未覆盖，用默认）
    property string _appCfgDirInitial: ""     // 载入时的基线（比对判脏用）
    property string _appCfgDirEditing: ""     // 输入框实时值
    property bool _appCfgDirBusy: false
    property bool _restartBusy: false

    /// sanitizeDir 等价：trim 后空串归一为 ""（= null 语义）。
    function _sanitizeDir(value) {
        return value ? String(value).trim() : ""
    }

    function loadAppConfigDir() {
        Api.invoke("get_app_config_dir_override").then(function (path) {
            var v = (typeof path === "string") ? path.trim() : ""
            control._appCfgDir = v
            control._appCfgDirInitial = v
            control._appCfgDirEditing = v
        }).catch(function (error) {
            control._notify.show("get_app_config_dir_override",
                String(error && error.message ? error.message : error), "warning")
        })
    }

    /// 浏览（上游 browseAppConfigDir useDirectorySettings.ts:467-485）：取消静默、
    /// 成功写入编辑值、失败 toast。**不立即下发命令**——与手输一致，等「保存」。
    function browseAppConfigDir() {
        if (control._appCfgDirBusy) return
        control._appCfgDirBusy = true
        // 契约同步（backend 已按上游改形）：入参 { defaultPath }（当前编辑值或空串）、
        // 返回**裸 string|null**，不再包 { path }。
        var current = control._sanitizeDir(control._appCfgDirEditing)
        Api.invoke("pick_directory", { defaultPath: current })
            .then(function (pickedRaw) {
                control._appCfgDirBusy = false
                var picked = control._sanitizeDir(pickedRaw)
                if (!picked) return                 // 取消或空值：静默
                control._appCfgDirEditing = picked
            })
            .catch(function (error) {
                control._appCfgDirBusy = false
                // comdlg32 崩溃期后端可能报「宿主不支持」或未注册——一律只 toast。
                control._notify.show(Theme.I18n.tr("settings.browseDirectory", "浏览目录"),
                    String(error && error.message ? error.message : error), "error")
            })
    }

    /// 重置（上游 resetAppConfigDir :518-528）：清空编辑值＝下次保存传 null，不立即调命令。
    function resetAppConfigDir() {
        control._appCfgDirEditing = ""
    }

    /// 相对基线是否有改动（上游 appConfigDirty SettingsPage.tsx:506-508 同款 trim 比对）。
    readonly property bool appConfigDirty: control._appCfgDirEditing !== control._appCfgDirInitial

    /// 保存配置目录 + 判定是否需要重启（上游 handleSave :418-430 + useSettings.ts:630-631）。
    /// 顺序硬约束：先 set 命令成功，再比对是否变化，变化才弹重启提示。
    function saveAppConfigDir() {
        if (control._appCfgDirBusy) return
        var next = control._sanitizeDir(control._appCfgDirEditing)
        var previous = control._appCfgDirInitial
        if (next === previous) return              // 无变化不发命令也不弹提示
        control._appCfgDirBusy = true
        Api.invoke("set_app_config_dir_override", { path: next === "" ? null : next })
            .then(function () {
                control._appCfgDirBusy = false
                control._appCfgDir = next
                control._appCfgDirInitial = next
                control._notify.show(Theme.I18n.tr("notifications.settingsSaved",
                                                   "设置已保存"), "", "success")
                // 只有目录真变了才提示重启（上游唯一判据 appDirChanged）。
                // restartConfirm 是子项 id（非根属性），不能写 control.restartConfirm。
                restartConfirm.open()
            })
            .catch(function (error) {
                control._appCfgDirBusy = false
                control._notify.show("set_app_config_dir_override",
                    String(error && error.message ? error.message : error), "error")
            })
    }

    /// 「稍后重启」（上游 handleRestartLater :433-436）：关提示即可，设置已存。
    function deferRestart() { /* ConfirmDialog 关闭即完成，无额外动作 */ }

    /// 「立即重启」（上游 handleRestartNow :438-452）：调 restart_app；失败 toast；
    /// fire-and-forget——成功也只表示"已提交"，进程可能立刻消失，故不做后续 UI 更新。
    function restartNow() {
        if (control._restartBusy) return
        control._restartBusy = true
        Api.invoke("restart_app").then(function () {
            control._restartBusy = false
        }).catch(function (error) {
            control._restartBusy = false
            control._notify.show(Theme.I18n.tr("settings.restartFailed",
                "应用重启失败，请手动关闭后重新打开。"),
                String(error && error.message ? error.message : error), "error")
        })
    }

    // ==================== 数据库备份（list/create/rename/delete_db_backup） ==========
    // 注册状态（grep host/mod.rs 核实）：list :1057 / create :1261 / rename :1230 /
    // delete :1234 **均已注册**；**restore_db_backup 未注册**（零命中；实现存在但只在
    // commands/import_export.rs:169）⇒ 按指令「未注册就报不接」：**本轮不做恢复按钮**，
    // 只给列表 + 创建/重命名/删除三项写操作。
    // 数据结构 BackupEntry（database/backup.rs:167-173 serde camelCase，与上游
    // settings.ts:629-633 同形）：{ filename, sizeBytes, createdAt(ISO 8601 字符串) }。
    // 参数键名照 args.rs：rename { oldFilename, newName }（:704-707）、
    // delete { filename }（:712-714）、create/list 无参。
    // 上游 UI（components/settings/BackupListSection.tsx）：标题「数据库备份」+
    // 「立即备份」按钮（:326-362，disabled=isCreating||isRestoring）；空态
    // backupManager.empty（:367-371）；每行显示 getDisplayName(filename)（:55-66 从
    // db_backup_YYYYMMDD_HHMMSS[_N].db 解析出 "YYYY-MM-DD HH:MM:SS"，否则去 .db 后缀）
    // + formatBackupDate · formatBytes（:425-428）；行尾三按钮 重命名/删除/恢复
    // （:432-470）。重命名是**行内编辑**（:126-136 editingFilename/editValue，
    // handleConfirmRename :157-174：空值直接 return 不发命令，成功 renameSuccess、
    // 失败 renameFailed）。删除有确认框（deleteConfirmTitle/Message）。
    property var _dbBackups: null            // BackupEntry[]；null=未加载
    property string _dbBusyId: ""            // 当前飞行中的备份文件名（"" = 空闲）
    property bool _dbRestoring: false        // 恢复专属（决定按钮文案 restoring）
    property bool _dbCreating: false
    property string _renamingFile: ""        // 正在行内重命名的 filename
    property string _renameValue: ""
    property var _pendingDbDelete: null      // 待确认删除的 BackupEntry

    function loadDbBackups() {
        Api.invoke("list_db_backups").then(function (result) {
            control._dbBackups = Array.isArray(result) ? result : []
        }).catch(function (error) {
            control._dbBackups = []
            control._notify.show("list_db_backups",
                String(error && error.message ? error.message : error), "warning")
        })
    }

    /// 上游 createMutation（useBackupManager.ts:24-27）：成功后 refreshAll——既刷本列表
    /// 也刷「其他备份」总览（本页两处都在，故一并重拉）。
    function createDbBackup() {
        if (control._dbCreating) return
        control._dbCreating = true
        Api.invoke("create_db_backup").then(function () {
            control._dbCreating = false
            control._notify.show(Theme.I18n.tr("settings.backupManager.createSuccess",
                                               "备份创建成功"), "", "success")
            control.loadDbBackups()
            control.loadBackupLocations()
        }).catch(function (error) {
            control._dbCreating = false
            control._notify.show(Theme.I18n.tr("settings.backupManager.createFailed",
                                               "备份创建失败"),
                String(error && error.message ? error.message : error), "error")
        })
    }

    function startRenameDbBackup(filename) {
        control._renamingFile = filename
        control._renameValue = control.displayNameOf(filename)
    }
    function cancelRenameDbBackup() {
        control._renamingFile = ""
        control._renameValue = ""
    }
    /// handleConfirmRename 等价：空值（trim 后）直接 return，不发命令。
    function confirmRenameDbBackup(oldFilename) {
        var next = String(control._renameValue || "").trim()
        if (!next) return
        control._dbBusyId = oldFilename
        Api.invoke("rename_db_backup", { oldFilename: oldFilename, newName: next })
            .then(function () {
                control._dbBusyId = ""
                control.cancelRenameDbBackup()
                control._notify.show(Theme.I18n.tr("settings.backupManager.renameSuccess",
                                                   "备份重命名成功"), "", "success")
                control.loadDbBackups()
            })
            .catch(function (error) {
                control._dbBusyId = ""
                control._notify.show(Theme.I18n.tr("settings.backupManager.renameFailed",
                                                   "重命名失败"),
                    String(error && error.message ? error.message : error), "error")
            })
    }

    function requestDeleteDbBackup(entry) {
        control._pendingDbDelete = entry
        dbBackupDeleteConfirm.open()
    }
    function doDeleteDbBackup() {
        var entry = control._pendingDbDelete
        if (!entry || !entry.filename || control._dbBusyId !== "") return
        control._dbBusyId = entry.filename
        Api.invoke("delete_db_backup", { filename: entry.filename })
            .then(function () {
                control._dbBusyId = ""
                control._pendingDelete = null
                control._notify.show(Theme.I18n.tr("settings.backupManager.deleteSuccess",
                                                   "备份已删除"), "", "success")
                control.loadDbBackups()
                control.loadBackupLocations()
            })
            .catch(function (error) {
                control._dbBusyId = ""
                control._notify.show(Theme.I18n.tr("settings.backupManager.deleteFailed",
                                                   "删除失败"),
                    String(error && error.message ? error.message : error), "error")
            })
    }

    /// 复用「其他备份」的字节阶梯实现，避免两份漂移。
    function formatBytes(bytes) {
        return control._formatBytes(Number(bytes) || 0)
    }

    // ---- 恢复备份（restore_db_backup；backend 本批注册中）----
    // 契约：{ filename } → { backupId, warning }（import_export.rs:169-… json!
    // {"backupId": restored, "warning": warning}）。**覆盖性操作**：恢复到所选备份会
    // 覆盖当前数据库，恢复前自动创建安全备份（上游 confirmMessage 原文即此义）。
    // 上游 handleRestore（BackupListSection.tsx:98-126）：成功 → 关确认框 + toast
    // restoreSuccess，描述里带 safetyBackupId 与 warning（有 warning 时走 **warning**
    // 而非 success，:107-108）；失败 → toast（错误消息 ‖ restoreFailed）。
    property var _pendingDbRestore: null
    function requestRestoreDbBackup(entry) {
        if (!entry || !entry.filename) return
        control._pendingDbRestore = entry
        dbBackupRestoreConfirm.open()
    }
    function doRestoreDbBackup() {
        var entry = control._pendingDbRestore
        if (!entry || !entry.filename || control._dbBusyId !== "") return
        control._dbBusyId = entry.filename
        control._dbRestoring = true
        Api.invoke("restore_db_backup", { filename: entry.filename })
            .then(function (result) {
                control._dbBusyId = ""
                control._dbRestoring = false
                control._pendingDbRestore = null
                var r = (result && typeof result === "object") ? result : {}
                // 有 warning ⇒ warning 级而非 success（上游 :107-108 notify 选择）。
                var severity = r.warning ? "warning" : "success"
                var detailLines = []
                if (r.backupId) {
                    detailLines.push(Theme.I18n.tr("settings.backupManager.safetyBackupId",
                                                   "安全备份ID") + ": " + String(r.backupId))
                }
                if (r.warning) detailLines.push(String(r.warning))
                control._notify.show(
                    Theme.I18n.tr("settings.backupManager.restoreSuccess",
                                  "恢复成功！安全备份已创建"),
                    detailLines.join("\n"), severity)
                // 上游 useBackupManager restore onSuccess：invalidate 全部查询 +
                // refetch 列表（:30-36）⇒ 本页两处重拉。
                control.loadDbBackups()
                control.loadBackupLocations()
                control.load()          // 设置本体也被覆盖 ⇒ 重拉
            })
            .catch(function (error) {
                control._dbBusyId = ""
                control._dbRestoring = false
                var detail = String(error && error.message ? error.message : error)
                control._notify.show(Theme.I18n.tr("settings.backupManager.restoreFailed",
                                                   "恢复失败"), detail, "error")
            })
    }

    /// getDisplayName 等价（BackupListSection.tsx:55-66）：从
    /// db_backup_YYYYMMDD_HHMMSS[_N].db 解析为 "YYYY-MM-DD HH:MM:SS"，
    /// 不匹配则去掉 .db 后缀原样返回。
    function displayNameOf(filename) {
        var name = String(filename || "")
        var m = name.match(/^db_backup_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(?:_\d+)?\.db$/)
        if (m) return m[1] + "-" + m[2] + "-" + m[3] + " " + m[4] + ":" + m[5] + ":" + m[6]
        return name.replace(/\.db$/, "")
    }

    function _entry(index) {
        return control._dbBackups && index >= 0 && index < control._dbBackups.length
               ? control._dbBackups[index] : null
    }
    function _entryFilename(index) {
        var e = control._entry(index)
        return e && e.filename ? String(e.filename) : ""
    }
    function _entryCreatedAt(index) {
        var e = control._entry(index)
        return e && e.createdAt ? String(e.createdAt) : ""
    }
    function _entrySizeBytes(index) {
        var e = control._entry(index)
        return e ? (Number(e.sizeBytes) || 0) : 0
    }

    /// createdAt 是 ISO 8601 字符串（非 Unix 秒），Date 解析后本地化。
    function backupDateText(iso) {
        if (!iso) return ""
        var d = new Date(String(iso))
        return isNaN(d.getTime()) ? String(iso)
                                  : Qt.formatDateTime(d, "yyyy-MM-dd hh:mm")
    }

    // ==================== 全局出站代理（set_global_proxy_url） ====================
    // 契约（grep host/mod.rs 核实）：**set_global_proxy_url 已注册**
    // （host/mod.rs:1065-1068；args.rs:513-515 GlobalProxyUrlArgs { url: String }，
    // 实现 commands/global_proxy.rs——先验证再在同一把更新锁内写 DB 并 apply 运行态）。
    // **get_global_proxy_url 未注册**（零命中）⇒ 首屏无法回填已存值，输入框从空开始；
    // 这与上游不同（上游 useGlobalProxy 有 get 查询），属已知差异，README 记明。
    // 上游 UI（components/settings/GlobalProxySettings.tsx）：分组内一段说明
    // （globalProxy.hint「…留空表示直连。」:154）+ 等宽字体 URL 输入框（placeholder
    // 硬编码 "http://127.0.0.1:7890 / socks5://127.0.0.1:1080" :159）+ 扫描/测试/清除
    // 三个图标按钮 + 保存按钮。**空值语义**：setGlobalProxyUrl 的注释明确「空字符串表示
    // 清除代理（直连）」（lib/api/globalProxy.ts:38-41）⇒ **传 ""，不是 null**。
    // 校验：上游无格式校验，只有 trim 后判空（mergeAuth :48 `if (!baseUrl.trim()) return ""`）
    // ⇒ 本页同款：trim；空串照发（表示清除）。
    // 扫描/测试两按钮依赖 scan_local_proxies / test_proxy_connection——两者在
    // host/mod.rs 均**未注册**（grep 零命中）⇒ 本轮不做这两个按钮，只接 set 路径。
    property string _proxyUrlEditing: ""
    property string _proxyUrlSaved: ""
    property bool _proxySaving: false

    /// 首屏回填（backend 本批注册 get_global_proxy_url）。返回值可能含 user:pass@
    /// 认证段 ⇒ 用 splitProxyUrl 拆三字段（上游 extractAuth 同款，:93-100）。
    /// 命令不可用时只 warning toast，输入框留空、不阻断页面。
    function loadGlobalProxyUrl() {
        Api.invoke("get_global_proxy_url").then(function (url) {
            var parts = control.splitProxyUrl(typeof url === "string" ? url : "")
            control._proxyUrlSaved = parts[0]
            control._proxyUserSaved = parts[1]
            control._proxyPassSaved = parts[2]
            control._proxyUrlEditing = parts[0]
            control._proxyUserEditing = parts[1]
            control._proxyPassEditing = parts[2]
        }).catch(function (error) {
            control._proxyUrlSaved = ""
            control._proxyUrlEditing = ""
            control._notify.show("get_global_proxy_url",
                String(error && error.message ? error.message : error), "warning")
        })
    }

    readonly property bool proxyDirty: control._proxyUrlEditing !== control._proxyUrlSaved

    /// handleClear 等价（:129-134）：只清三个编辑值并置脏，**不立即发命令**。
    function clearGlobalProxyUrl() {
        control._proxyUrlEditing = ""
        control._proxyUserEditing = ""
        control._proxyPassEditing = ""
    }

    // ---- 上游的三字段拆分（url/用户名/密码）----
    // 上一轮只做了单框；本批补全是因为扫描结果的 handleSelect 要按三字段回填
    // （GlobalProxySettings.tsx:120-127），单框无法表达"选中扫描到的代理"。
    // extractAuth/mergeAuth 照抄上游 :22-70 语义：QML 无 URL 对象，改用正则拆
    // scheme://[user[:pass]@]host[:port]——**有意差异**记在 README（不做百分号解码，
    // 因后端 set 命令收整串、上游也是把 mergeAuth 结果原样传给它）。
    property string _proxyUserEditing: ""
    property string _proxyPassEditing: ""
    property string _proxyUserSaved: ""
    property string _proxyPassSaved: ""
    readonly property bool proxyAuthDirty: control.proxyDirty
                                           || control._proxyUserEditing !== control._proxyUserSaved
                                           || control._proxyPassEditing !== control._proxyPassSaved

    /// 上游 extractAuth（:22-39）。
    function splitProxyUrl(url) {
        var value = String(url || "").trim()
        if (!value) return ["", "", ""]
        var m = value.match(/^(\w+:\/\/)(?:([^:@/]*)(?::([^@/]*))?@)?(.*)$/)
        if (!m) return [value, "", ""]
        return [m[1] + (m[4] || ""), m[2] || "", m[3] || ""]
    }

    /// 上游 mergeAuth（:42-70）：base 空 → 空串；无用户名 → base 原样；
    /// 有用户名 → 插到 scheme:// 之后。QML 无 URL setter 的自动编码 ⇒ 手动
    /// encodeComponent（对应上游 catch 分支的 encodeURIComponent 写法）。
    function joinProxyUrl(baseUrl, username, password) {
        var base = String(baseUrl || "").trim()
        if (!base) return ""
        var user = String(username || "").trim()
        if (!user) return base
        var m = base.match(/^(\w+:\/\/)(.+)$/)
        var auth = String(password || "") !== ""
                 ? encodeURIComponent(user) + ":" + encodeURIComponent(String(password)) + "@"
                 : encodeURIComponent(user) + "@"
        return m ? (m[1] + auth + m[2]) : (base.indexOf("@") >= 0 ? base : (base + auth))
    }

    /// 保存：三字段合并成完整 URL 后下发（上游 fullUrl useMemo :87-90 + handleSave）。
    function saveGlobalProxyFull() {
        var full = control.joinProxyUrl(control._proxyUrlEditing,
                                        control._proxyUserEditing,
                                        control._proxyPassEditing)
        if (control._proxySaving) return
        control._proxySaving = true
        Api.invoke("set_global_proxy_url", { url: full })
            .then(function () {
                control._proxySaving = false
                control._proxyUrlSaved = control._proxyUrlEditing
                control._proxyUserSaved = control._proxyUserEditing
                control._proxyPassSaved = control._proxyPassEditing
                control._notify.show(Theme.I18n.tr("settings.globalProxy.saved",
                                                   "代理设置已保存"), "", "success")
            })
            .catch(function (error) {
                control._proxySaving = false
                control._notify.show(Theme.I18n.fmt("settings.globalProxy.saveFailed",
                    { error: String(error && error.message ? error.message : error) }),
                    "", "error")
            })
    }

    // ---- 扫描本地代理（scan_local_proxies → DetectedProxy[]）----
    // DetectedProxy（global_proxy.rs:203-210 serde camelCase）= {url, proxyType, port}。
    // 上游 handleScan（:115-118）→ setDetected(result)，结果渲染为可点按钮列表
    // （:263-274），点一个即 handleSelect(p.url) 回填三字段并置脏。
    property var _detectedProxies: null      // DetectedProxy[]；null=未扫描
    property bool _proxyScanning: false
    property bool _proxyTesting: false

    function scanLocalProxies() {
        if (control._proxyScanning) return
        control._proxyScanning = true
        control._detectedProxies = []
        Api.invoke("scan_local_proxies").then(function (result) {
            control._proxyScanning = false
            control._detectedProxies = Array.isArray(result) ? result : []
            // 扫到 0 个不弹错误（上游无此分支），只留空列表 ⇒ UI 自然不显示结果行。
        }).catch(function (error) {
            control._proxyScanning = false
            control._detectedProxies = []
            control._notify.show(Theme.I18n.fmt("settings.globalProxy.scanFailed",
                { error: String(error && error.message ? error.message : error) }),
                "", "error")
        })
    }

    function detectedUrlAt(index) {
        var p = control._detectedProxies
              && index >= 0 && index < control._detectedProxies.length
              ? control._detectedProxies[index] : null
        return p && p.url ? String(p.url) : ""
    }

    /// 上游 handleSelect（:120-127）：把所选 URL 拆回三字段、置脏、清空结果列表。
    function selectDetectedProxy(index) {
        var p = control._detectedProxies
              && index >= 0 && index < control._detectedProxies.length
              ? control._detectedProxies[index] : null
        if (!p || !p.url) return
        var parts = control.splitProxyUrl(p.url)
        control._proxyUrlEditing = parts[0]
        control._proxyUserEditing = parts[1]
        control._proxyPassEditing = parts[2]
        control._detectedProxies = []
    }

    // ---- 测试连接（test_proxy_url → ProxyTestResult{success,latencyMs,error?}）----
    // 命令名照 backend global_proxy.rs:127 `pub async fn test_proxy_url(url)`；
    // 注册键名待 backend 确认（本会话 grep host/mod.rs 时四条均未出现，见 README
    // 「未注册清单」——若注册名为 test_proxy_connection 则改一行即可，已在函数注释标注）。
    // 上游 useTestProxy（useGlobalProxy.ts:59-80）：result.success → toast
    // testSuccess {{latency}}；否则 toast testFailed {{error}}；reject → onError。
    // **进行中状态**由 _proxyTesting 驱动按钮文案/禁用（上游 isPending :191-193）。
    function testProxyConnection() {
        var full = control.joinProxyUrl(control._proxyUrlEditing,
                                        control._proxyUserEditing,
                                        control._proxyPassEditing)
        if (!full) return                      // 上游 :110 `if (fullUrl)` 同款：空则不发
        if (control._proxyTesting) return
        control._proxyTesting = true
        Api.invoke("test_proxy_url", { url: full }).then(function (result) {
            control._proxyTesting = false
            var r = (result && typeof result === "object") ? result : {}
            if (r.success) {
                control._notify.show(Theme.I18n.fmt("settings.globalProxy.testSuccess",
                    { latency: r.latencyMs || 0 }), "", "success")
            } else {
                control._notify.show(Theme.I18n.fmt("settings.globalProxy.testFailed",
                    { error: r.error ? String(r.error) : "" }), "", "error")
            }
        }).catch(function (error) {
            control._proxyTesting = false
            control._notify.show(Theme.I18n.fmt("settings.globalProxy.testFailed",
                { error: String(error && error.message ? error.message : error) }),
                "", "error")
        })
    }

    function save() {
        if (!_fullSettings || _saving) return
        _saving = true
        var payload = JSON.parse(JSON.stringify(_fullSettings))
        payload.minimizeToTrayOnClose = minimizeTraySwitch.checked
        payload.launchOnStartup = launchOnStartupSwitch.checked
        // 仅在开机自启状态真正改变时补调系统 API（上游 useSettings.ts:468-481）：
        // set_auto_launch 是 OS 层副作用伴随命令，save 成功后才发；
        // 失败不回滚已存设置，只 toast（上游同语义，toast 后不改 launchOnStartup 开关）。
        var prevLaunchOnStartup = !!(_fullSettings && _fullSettings.launchOnStartup)
        payload.silentStartup = silentStartupSwitch.checked
        payload.autoUpdateEnabled = autoUpdateSwitch.checked
        payload.checkToolUpdatesOnStartup = checkUpdatesSwitch.checked
        payload.enableLocalProxy = localProxySwitch.checked
        payload.skillSyncMethod = syncMethodCard._values[
            Math.max(0, syncMethodCard.currentIndex)]
        // data 规划 A 类批：两开关进 save 载荷；伴随命令基线在写前捕获
        // （上游 useSettings.ts:342-368 autoSave / :485-506 manualSave 同款时序）。
        var prevSkipOnboarding = !!(_fullSettings.skipClaudeOnboarding)
        var prevPluginEnabled = !!(_fullSettings.enableClaudePluginIntegration)
        // 目录字段快照（上游 sanitizeDirectoryFields(data) 的等价物，useSettings.ts:536）：
        // 必须在改值**之前**捕获，之后与 payload 逐 field 比对判断有无变化。
        var prevDirs = {}
        for (var di = 0; di < control._directoryApps.length; ++di) {
            var dField = control._directoryApps[di].field
            prevDirs[dField] = (_fullSettings ? _fullSettings[dField] : undefined)
        }
        payload.skipClaudeOnboarding = skipOnboardingSwitch.checked
        payload.enableClaudePluginIntegration = claudePluginSwitch.checked
        Api.invoke("save_settings", { settings: payload }).then(function () {
            _saving = false
            _fullSettings = payload
            _notify.show(Theme.I18n.tr("mcp.msg.saved", "已保存"), "", "success")
            if (payload.launchOnStartup !== prevLaunchOnStartup) {
                Api.invoke("set_auto_launch", { enabled: payload.launchOnStartup })
                    .catch(function (error) {
                        control._notify.show(
                            Theme.I18n.tr("settings.autoLaunchFailed", "设置开机自启失败"),
                            String(error && error.message ? error.message : error),
                            "error")
                    })
            }
            // 伴随命令（顺序照上游：先 onboarding 后 plugin；失败只 toast 不回滚）
            control.syncClaudeOnboardingCompanion(prevSkipOnboarding)
            // 返回值＝「插件路径是否已做过尾随同步」（上游 pluginSynced 语义，
            // useSettings.ts:190/534）：为真则目录变更那条不再重复发。
            var pluginSynced = control.syncClaudePluginCompanion(prevPluginEnabled)
            control.syncLiveAfterDirectoryChange(prevDirs, pluginSynced)
        }).catch(function (error) {
            _saving = false
            _notify.show(Theme.I18n.tr("settings.saveFailedGeneric", "保存失败，请重试"),
                         String(error && error.message ? error.message : error),
                         "error")
        })
    }

    // ==================== Content 内容 ====================
    ColumnLayout {
        anchors.fill: parent
        Layout.topMargin: Theme.Constants.contentPadding
        spacing: 0

        Fluent.ScrollArea {
            Layout.fillWidth: true
            Layout.fillHeight: true

            Column {
                // ⚠ 这里**不再**加 padding（2026-12-28 修右侧裁切）：
                // Fluent.ScrollArea 的 contentHolder 已经做了
                // `x=padding; width=flickable.width-padding*2`
                // （ScrollAreaDefault.qml:304-306；padding 默认 Enums.spacing.xl，
                //  ScrollArea.qml:36），即外层已提供留白。本页原先在 Column 上又加
                // 一层 `padding: Theme.Constants.contentPadding`（Constants.qml:48
                //  ＝spacing.xxxl），而 48 处子项写 `width: parent.width` ⇒ 子项与
                // contentHolder 同宽却整体左移了一个 contentPadding，右边界越出
                // contentHolder（实测见 _scratch/nav-window-spike/raw-out-setw-b6.txt：
                // 宽档 overCount=100）。留白改由 ScrollArea 一侧承担，与本仓其它页
                // 一致（ProvidersPage.qml:493-494 用外层 margin、AppsPage/AuthPage/
                // PromptsPage 不加内层 padding）。
                width: parent ? parent.width : 0
                spacing: Theme.Constants.spacing.xxl

                // 首屏不再有「左侧全空的保存行」（审查 B-5）。上游做法是**分节标题行
                // 右侧**放本节操作（SettingsLayout.tsx:9-34 SettingsBlock 的 actions
                // 槽＋ms-auto 右推；SettingsPage.tsx:567-582「数据位置」分节即据此挂
                // appConfigDirty 时的保存钮）。本页 save() 的载荷横跨多个分节
                // （minimizeToTray/launchOnStartup/silentStartup/autoUpdate/… 见
                // save() :2740-2770），属全局保存 ⇒ 挂到**第一个含受管开关的分节**
                // （窗口与终端）的标题行右侧，语义与改前完全一致（同一枚按钮、同一
                // enabled/loading/onClicked），只是不再独占一行悬在空白里。
                // 逐分节各自保存属更大改动（要拆载荷），留待单独一轮。

                // ======== 外观（复用外壳外观区，ConfigManager 直连） ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.general.appearance", "外观")
                    groupContent: Shell.AppearanceSection { width: parent.width }
                }

                // ======== 窗口与托盘 ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.general.windowAndTerminal", "窗口与终端")

                    // 全局保存钮移入本分节标题行右侧（上游 SettingsBlock actions 同款
                    // 落点；按钮属性逐项照搬改前的悬浮行，行为不变）。
                    groupAction: RowLayout {
                        spacing: Theme.Constants.spacing.m
                        Components.LoadingIndicator {
                            visible: control._loading
                            running: control._loading
                        }
                        Components.AppButton {
                            primary: true
                            text: Theme.I18n.common.save
                            enabled: !control._busy && control._fullSettings !== null
                            loading: control._saving
                            onClicked: control.save()
                        }
                    }

                    Components.AppSwitchRow {
                        id: minimizeTraySwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.minimizeToTray", "关闭时最小化到托盘")
                        help: Theme.I18n.tr("settings.general.minimizeToTrayHelp", "")
                        icon: Fluent.Enums.iconPath + "Apps.svg"
                        checked: control._get("minimizeToTrayOnClose", true)
                    }
                    Components.AppSwitchRow {
                        id: launchOnStartupSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.launchOnStartup", "开机自启")
                        help: Theme.I18n.tr("settings.launchOnStartupDescription", "")
                        icon: Fluent.Enums.iconPath + "AppRecent.svg"
                        checked: control._get("launchOnStartup", false)
                    }
                    Components.AppSwitchRow {
                        id: silentStartupSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.silentStartup", "静默启动")
                        help: Theme.I18n.tr("settings.silentStartupDescription", "")
                        icon: Fluent.Enums.iconPath + "DarkTheme.svg"
                        checked: control._get("silentStartup", false)
                    }
                }

                // ======== Claude Code（上游 AppConfigSection.tsx:151-179 app==="claude"
                // 块：两开关都是 onAutoSave 即改即存；本批把伴随命令挪到 save() 链路
                // ——本页无逐开关 auto-save 机制，随全局「保存」一并提交并在其后调
                // apply/clear_*（README 记档为有意差异）。走 save_settings 字段，
                // **不单独发 set 命令**：上游这两项本就是 settings 表字段。 ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("apps.claudeCode", "Claude Code")

                    Components.AppSwitchRow {
                        id: claudePluginSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.enableClaudePluginIntegration", "")
                        help: Theme.I18n.tr("settings.enableClaudePluginIntegrationDescription", "")
                        icon: Fluent.Enums.iconPath + "AppsSettings.svg"   // fluent 无 Plug.svg（ls 目录核实），取语义最近的设置类图标
                        checked: control._get("enableClaudePluginIntegration", false)
                    }
                    Components.AppSwitchRow {
                        id: skipOnboardingSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.skipClaudeOnboarding", "")
                        help: Theme.I18n.tr("settings.skipClaudeOnboardingDescription", "")
                        icon: Fluent.Enums.iconPath + "BoxCheckmark.svg"   // fluent 无 Checkbox.svg；与上游 lucide Check 同义的勾选形
                        checked: control._get("skipClaudeOnboarding", false)
                    }
                }

                // ======== 更新 ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.general.updates", "各应用的新版本")

                    Components.AppSwitchRow {
                        id: autoUpdateSwitch
                        width: parent.width
                        // 上游 AboutSection.tsx:341-346：unsupported 时 **disabled ＋
                        // description=autoUpdate.unsupported**，行不隐藏。红线 22 以上游为准
                        // （先前按派单做的"隐藏整行"已按指挥官返工撤回）。
                        // checked 同上游 :345 `autoUpdateEnabled && autoUpdateSupported`。
                        disabled: !control._autoUpdateSupported
                        label: Theme.I18n.tr("autoUpdate.toggle", "自动下载更新")
                        help: control._autoUpdateSupported
                              ? Theme.I18n.tr("autoUpdate.toggleHelp", "")
                              : Theme.I18n.tr("autoUpdate.unsupported", "")
                        icon: Fluent.Enums.iconPath + "ArrowClockwise.svg"
                        checked: control._get("autoUpdateEnabled", false)
                                 && control._autoUpdateSupported
                    }
                    Components.AppSwitchRow {
                        id: checkUpdatesSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.general.checkToolUpdates", "启动时检查各应用的新版本")
                        help: Theme.I18n.tr("settings.general.checkToolUpdatesHelp", "")
                        icon: Fluent.Enums.iconPath + "AppsList.svg"
                        checked: control._get("checkToolUpdatesOnStartup", false)
                    }

                    // ---- 应用本体「检查更新」（上游 AboutSection.tsx:283-293 按钮的
                    // 对应物；上游在关于段，本端设置页无独立关于段，放更新组）。
                    // 上游按 canSelfUpdate 分流 check_update/download_update，本端
                    // 有意简化：只发事件请求壳级 AutoUpdater.check()（检查→有新版
                    // 弹确认框→下载受上方「自动下载更新」开关门控）。全部反馈
                    // （检查中环/已最新/失败 toast）由壳级门面 presenter 负责
                    // （notifyWhenUpToDate 按上游 :211 开启）；宿主未 enable
                    // updater（便携版/smoke）时事件无人消费、静默，与上游便携版
                    // 降级同向。i18n 键 settings.checkForUpdates 上游已全量带。
                    Components.AppButton {
                        text: Theme.I18n.tr("settings.checkForUpdates", "检查更新")
                        onClicked: Theme.AppEvents.emit("app-update-check-requested", null)
                    }
                }

                // ======== 路由 ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.tabProxy", "路由")

                    // 全局出站代理（set_global_proxy_url）。上游位置：RoutingSection
                    // 内嵌 GlobalProxySettings（components/settings/GlobalProxySettings.tsx
                    // :152-215）——说明段 + 等宽输入框 + 扫描/测试/清除图标按钮 + 保存。
                    // 本页只接 set 路径（scan/test 两命令未注册，见函数段注释）。
                    Components.AppTextField {
                        width: parent.width
                        label: Theme.I18n.tr("settings.globalProxy.label", "全局代理")
                        // placeholder 照上游硬编码原文（:159，非 i18n key）
                        placeholder: "http://127.0.0.1:7890 / socks5://127.0.0.1:1080"
                        text: control._proxyUrlEditing
                        onTextChanged: control._proxyUrlEditing = text
                    }

                    // 用户名/密码两框（上游 GlobalProxySettings.tsx:220-256；password
                    // 用 AppTextField.password → LineEdit type_password）。**有意差异**：
                    // 上游密码框带眼睛切换显隐，PrismQML password 模式无该开关 ⇒ 不做。
                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.m

                        Components.AppTextField {
                            Layout.fillWidth: true
                            placeholder: Theme.I18n.tr("settings.globalProxy.username",
                                                       "用户名（可选）")
                            text: control._proxyUserEditing
                            onTextChanged: control._proxyUserEditing = text
                        }
                        Components.AppTextField {
                            Layout.fillWidth: true
                            password: true
                            placeholder: Theme.I18n.tr("settings.globalProxy.password",
                                                       "密码（可选）")
                            text: control._proxyPassEditing
                            onTextChanged: control._proxyPassEditing = text
                        }
                    }

                    Fluent.Label {
                        width: parent.width
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        wrapMode: Text.Wrap
                        text: Theme.I18n.tr("settings.globalProxy.hint", "")
                    }

                    // 扫描结果列表（上游 :263-274：每项一枚可点按钮，点即回填三字段）
                    Flow {
                        visible: control._detectedProxies !== null
                                 && control._detectedProxies.length > 0
                        width: parent.width
                        spacing: Theme.Constants.spacing.xs
                        Repeater {
                            model: control._detectedProxies
                                ? control._detectedProxies.length : 0
                            delegate: Components.AppButton {
                                // PrismQML button.style_* 无 borderless；浅底次要按钮用 default
                                // （合法枚举：default/primary/transparent/filled/text/hyperlink/gradient）。
                                style: Fluent.Enums.button.style_default
                                text: control.detectedUrlAt(index)
                                onClicked: control.selectDetectedProxy(index)
                            }
                        }
                    }

                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.s

                        Components.AppButton {
                            enabled: !control._proxyScanning && !control._proxyTesting
                                     && !control._proxySaving
                            // 进行中状态：文案转 common.loading 并禁用（上游 isPending
                            // :191-193 以 Loader 换图标 + disabled 表达，本页用文案）。
                            text: control._proxyScanning
                                  ? Theme.I18n.common.loading || ""
                                  : Theme.I18n.tr("settings.globalProxy.scan", "扫描本地代理")
                            icon: Fluent.Enums.iconPath + "Search.svg"
                            onClicked: control.scanLocalProxies()
                        }
                        Components.AppButton {
                            enabled: !control._proxyTesting && !control._proxyScanning
                                     && !control._proxySaving
                            text: control._proxyTesting
                                  ? Theme.I18n.common.loading || ""
                                  : Theme.I18n.tr("settings.globalProxy.test", "测试连接")
                            onClicked: control.testProxyConnection()
                        }
                        Components.AppButton {
                            style: Fluent.Enums.button.style_transparent
                            enabled: !control._proxySaving
                            text: Theme.I18n.tr("settings.globalProxy.clear", "清除")
                            icon: Fluent.Enums.iconPath + "Dismiss.svg"
                            onClicked: control.clearGlobalProxyUrl()
                        }
                        Item { Layout.fillWidth: true }
                        Components.AppButton {
                            enabled: !control._proxySaving && control.proxyAuthDirty
                            primary: true
                            text: Theme.I18n.common.save || ""
                            icon: Fluent.Enums.iconPath + "Save.svg"
                            onClicked: control.saveGlobalProxyFull()
                        }
                    }

                    Components.AppSwitchRow {
                        id: localProxySwitch
                        width: parent.width
                        label: "本地路由"
                        help: ""
                        icon: Fluent.Enums.iconPath + "Cloud.svg"
                        checked: control._get("enableLocalProxy", false)
                    }

                    // ---- 正在使用路由的应用（get_app_mode × 六应用；上游
                    // RoutingSection.tsx:390-410 usingApps 块）。非 direct 者列名。 ----
                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.xs
                        visible: control._usingRouteApps.length > 0
                                 || control._routingLoaded
                        Fluent.Label {
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.secondary
                            text: control._usingAppsTitle
                        }
                    }
                    // 【空态整理·用户截图指认】原形态＝单个 EmptyState 把「没有应用在用
                    // 路由」整句当 title 渲染，而 EmptyDataState 的 title 用
                    // type_subtitle 且**不折行**（EmptyDataState.qml:52-58 无 wrapMode）
                    // ⇒ 30 余字的单行长条横向撑出版面、上下又留出 64px 图标位，
                    // 在分节里既抢版面又显突兀。改成 EmptyState 的两段式：
                    // title 只留短句、说明走 subtitle 槽（该组件已支持，
                    // components/EmptyState.qml:19/:45-56，带 AlignHCenter＋自动高），
                    // 图标尺寸由组件统一收敛的 _iconBox=64 承担，不再受库默认 128 影响。
                    Components.EmptyState {
                        visible: control._routingLoaded
                                 && control._usingRouteApps.length === 0
                        // width 必给：不给时落 implicitWidth=300，而内部按
                        // anchors.horizontalCenter 居中（EmptyDataState.qml:54）
                        // ⇒ 中线偏在分节左起约 150 处，长文案向左溢出被卡片边缘裁掉。
                        width: parent.width
                        title: Theme.I18n.tr("routingSettings.noAppsTitle", "没有应用在用路由")
                        subtitle: Theme.I18n.tr("routingSettings.noAppsHint",
                                                "在应用页的「路由」或「聚合」页签里进入。")
                        icon: "Router"
                    }
                    Repeater {
                        model: control._usingRouteApps
                        // PKG-settings 判据1：手拼卡片三件套（cardColor＋radius.small）
                        // → Components.AppCard（§6.3／§9.1 卡片容器分诊）。内容经 Card 的
                        // default property `content` 进 contentLoader.data，故原直接子项
                        // Column 整体缩进一层放进 content 块内——层级不变、视觉不变。
                        delegate: Components.AppCard {
                            required property var modelData
                            width: parent.width
                            // 行形态照本页既有「浅底信息行」（数据库备份分组同款）。
                            height: routeRowCol.implicitHeight + Theme.Constants.spacing.m * 2
                            // AppCard 的内容走 default property content（Card.qml:36
                            // → contentLoader.data）⇒ 原直接子项 Column 收进该块内。
                            Column {
                                id: routeRowCol
                                width: parent.width - Theme.Constants.spacing.m * 2
                                anchors.centerIn: parent
                                spacing: Theme.Constants.spacing.xxs
                                Fluent.Label {
                                    type: Fluent.Enums.label.type_body
                                    color: Fluent.Enums.textColor.primary
                                    text: modelData.appName + " · " + modelData.modeLabel
                                }
                                Fluent.Label {
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                    text: modelData.detail
                                }
                            }
                        }
                    }

                    // ---- 整流器 + Bedrock 请求优化器（上游 RectifierConfigPanel.tsx，
                    // 挂载点 RoutingSection.tsx:457 ⇒ 同在本路由分组内）。改即存。 ----
                    Fluent.Label {
                        width: parent.width
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.secondary
                        visible: control._rectifier !== null
                        text: Theme.I18n.tr("settings.advanced.rectifier.title", "整流器")
                    }
                    Components.AppSwitchRow {
                        width: parent.width
                        visible: control._rectifier !== null
                        label: Theme.I18n.tr("settings.advanced.rectifier.enabled", "")
                        icon: Fluent.Enums.iconPath + "AppsSettings.svg"
                        checked: control._rectifier ? !!control._rectifier.enabled : false
                        onSwitchToggled: function (isChecked) {
                            control.setRectifier({ enabled: isChecked })
                        }
                    }
                    RowLayout {
                        width: parent.width
                        visible: control._rectifier !== null
                        spacing: Theme.Constants.spacing.xs
                        Fluent.Label {
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.secondary
                            text: Theme.I18n.tr("settings.advanced.rectifier.requestGroup", "")
                        }
                    }
                    // 四个子开关：disabled={!enabled}；mediaHeuristic 双依赖
                    // （上游 :120-140 disabled={!enabled || !requestMediaFallback}）。
                    Repeater {
                        model: control._rectifier !== null ? [
                            { key: "thinkingSignature", enabledKey: "enabled" },
                            { key: "thinkingBudget", enabledKey: "enabled" },
                            { key: "mediaFallback", enabledKey: "enabled" },
                            { key: "mediaHeuristic", enabledKey: "mediaFallback" }
                        ] : []
                        delegate: Components.AppSwitchRow {
                            required property var modelData
                            width: parent.width
                            label: Theme.I18n.tr("settings.advanced.rectifier."
                                                 + modelData.key, "")
                            help: Theme.I18n.tr("settings.advanced.rectifier."
                                                + modelData.key + "Description", "")
                            icon: Fluent.Enums.iconPath + "BracesCheckmark.svg"
                            checked: control._rectifier
                                     ? !!control._rectifier["request" + modelData.key]
                                     : false
                            enabled: control._rectifier !== null
                                     && !!control._rectifier[modelData.enabledKey]
                            onSwitchToggled: function (isChecked) {
                                var updates = {}
                                updates["request" + modelData.key] = isChecked
                                control.setRectifier(updates)
                            }
                        }
                    }

                    // ---- Bedrock 请求优化器（同上游面板下半段 :143-206）----
                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.xs
                        visible: control._optimizer !== null
                        Fluent.Label {
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.secondary
                            text: Theme.I18n.tr("settings.advanced.optimizer.title", "")
                        }
                    }
                    Fluent.Label {
                        width: parent.width
                        visible: control._optimizer !== null
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        wrapMode: Text.Wrap
                        text: Theme.I18n.tr("settings.advanced.optimizer.description", "")
                    }
                    Components.AppSwitchRow {
                        width: parent.width
                        visible: control._optimizer !== null
                        label: Theme.I18n.tr("settings.advanced.optimizer.enabled", "")
                        icon: Fluent.Enums.iconPath + "ArrowClockwise.svg"
                        checked: control._optimizer ? !!control._optimizer.enabled : false
                        onSwitchToggled: function (isChecked) {
                            control.setOptimizer({ enabled: isChecked })
                        }
                    }
                    Repeater {
                        model: control._optimizer !== null ? [
                            { key: "thinkingOptimizer" }, { key: "cacheInjection" }
                        ] : []
                        delegate: Components.AppSwitchRow {
                            required property var modelData
                            width: parent.width
                            label: Theme.I18n.tr("settings.advanced.optimizer."
                                                 + modelData.key, "")
                            help: Theme.I18n.tr("settings.advanced.optimizer."
                                                + modelData.key + "Description", "")
                            icon: Fluent.Enums.iconPath + "ArrowClockwise.svg"
                            checked: control._optimizer
                                     ? !!control._optimizer[modelData.key] : false
                            enabled: control._optimizer !== null
                                     && !!control._optimizer.enabled
                            onSwitchToggled: function (isChecked) {
                                var updates = {}
                                updates[modelData.key] = isChecked
                                control.setOptimizer(updates)
                            }
                        }
                    }
                }

                // ======== 隐私过滤器（get/set_privacy_filter_config；上游
                // PrivacyFilterConfigPanel.tsx，挂载点 SettingsPage.tsx:665 ⇒
                // 独立分组，位于云同步与日志之间。本批放在路由组后。改即存。）========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.advanced.privacyFilter.title", "")

                    Components.AppSwitchRow {
                        width: parent.width
                        visible: control._privacyFilter !== null
                        label: Theme.I18n.tr("settings.advanced.privacyFilter.enabled", "")
                        icon: Fluent.Enums.iconPath + "BoxCheckmark.svg"
                        checked: control._privacyFilter
                                 ? !!control._privacyFilter.enabled : false
                        onSwitchToggled: function (isChecked) {
                            control.setPrivacyFilter({ enabled: isChecked })
                        }
                    }
                    Components.AppSwitchRow {
                        width: parent.width
                        visible: control._privacyFilter !== null
                        label: Theme.I18n.tr("settings.advanced.privacyFilter.filterToolResults", "")
                        help: Theme.I18n.tr("settings.advanced.privacyFilter.filterToolResultsDescription", "")
                        icon: Fluent.Enums.iconPath + "BracesCheckmark.svg"
                        checked: control._privacyFilter
                                 ? !!control._privacyFilter.filterToolResults : false
                        enabled: control._privacyFilter !== null
                                 && !!control._privacyFilter.enabled
                        onSwitchToggled: function (isChecked) {
                            control.setPrivacyFilter({ filterToolResults: isChecked })
                        }
                    }
                }

                // ======== Skills ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("skills.storageSheet.title", "存储与同步")

                    Fluent.SettingsCard {
                        id: syncMethodCard
                        width: parent.width
                        title: Theme.I18n.tr("skills.storageSheet.syncTitle", "同步到各应用的方式")
                        icon: Fluent.Enums.iconPath + "Book.svg"
                        type: Fluent.Enums.settingCard.type_combobox
                        readonly property var _values: ["auto", "symlink", "copy"]
                        model: [
                            Theme.I18n.tr("skills.storageSheet.syncAuto", "自动：优先用软链接，失败时复制（推荐）"),
                            Theme.I18n.tr("skills.storageSheet.syncSymlink", "只用软链接"),
                            Theme.I18n.tr("skills.storageSheet.syncCopy", "只用复制")
                        ]
                        currentIndex: Math.max(0, _values.indexOf(
                            control._get("skillSyncMethod", "auto")))
                    }
                }

                // ======== 高级 · 应用诊断日志（get/set_log_config） ========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.advanced.logConfig.title",
                                              "应用诊断日志")

                    // 「打开日志」（reveal_app_log_file，能力 B）。上游位置一致：
                    // SettingsPage.tsx:671-681 把该按钮放在日志分组标题行的 actions
                    // 槽，FolderOpen 图标 + settings.advanced.logConfig.openLog 文案。
                    groupAction: Components.AppButton {
                        enabled: !control._revealBusy
                        text: Theme.I18n.tr("settings.advanced.logConfig.openLog",
                                            "打开日志")
                        icon: Fluent.Enums.iconPath + "FolderOpen.svg"
                        onClicked: control.revealAppLogFile()
                    }

                    Components.AppSwitchRow {
                        id: logEnabledSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.advanced.logConfig.enabled",
                                             "启用应用诊断日志")
                        help: Theme.I18n.tr("settings.advanced.logConfig.enabledDescription", "")
                        icon: Fluent.Enums.iconPath + "Book.svg"
                        checked: control._logConfig
                                 ? control._logConfig.enabled !== false : true
                        onSwitchToggled: function (isChecked) {
                            control.setLogConfig({ enabled: isChecked })
                        }
                    }

                    // 级别选择：enabled=false 时禁用（上游 LogConfigPanel:79）。
                    Fluent.SettingsCard {
                        id: logLevelCard
                        width: parent.width
                        title: Theme.I18n.tr("settings.advanced.logConfig.level", "日志级别")
                        icon: Fluent.Enums.iconPath + "AppsList.svg"
                        type: Fluent.Enums.settingCard.type_combobox
                        enabled: logEnabledSwitch.checked
                        model: ["error", "warn", "info", "debug", "trace"].map(function (level) {
                            return level + " — " + Theme.I18n.tr(
                                "settings.advanced.logConfig.levelDesc." + level, "")
                        })
                        currentIndex: Math.max(0, control._logLevels.indexOf(
                            control._logConfig ? control._logConfig.level : "info"))
                        onIndexSelected: function (idx) {
                            if (idx >= 0 && idx < control._logLevels.length)
                                control.setLogConfig({ level: control._logLevels[idx] })
                        }
                    }
                }

                // ======== 其他备份（list_backup_locations + reveal_backup_location）====
                // 上游 BackupStorageSection.tsx 的等价最小接入：默认折叠的列表
                // （上游 :39 注释「默认折叠：备份类别多时列表较长」），每行显示
                // 类别名（settings.backupStorage.items.<id>.name）、路径、大小·条目数，
                // 右侧一个 FolderOpen 小按钮（:141-149，aria-label = reveal
                // 「在文件管理器中显示」）。**删除按钮不在本轮范围**（delete_
                // backup_location 未在本批指令内），故只放显示按钮。
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.backupStorage.title", "其他备份")

                    Components.EmptyState {
                        visible: control._backupLocations !== null
                                 && control._backupLocations.length === 0
                        // 同路由分节：补 width，否则 300 宽居中导致文案偏左溢出。
                        width: parent.width
                        title: Theme.I18n.tr("settings.backupStorage.loadFailed",
                                             "读取备份占用失败")
                        icon: "Archive"
                    }

                    Repeater {
                        model: control._backupLocations ? control._backupLocations.length : 0
                        // PKG-settings 判据1：同 ① 的分诊——cardColor＋radius.small
                        // 属卡片语义 ⇒ AppCard；上游行底 bg-subtle 的差异由 AppCard 的
                        // cardType 承担（默认 type_default 即本页既有观感）。
                        delegate: Components.AppCard {
                            readonly property var loc: control._backupLocations
                                ? control._backupLocations[index] : null
                            width: parent.width
                            height: rowCol.implicitHeight + Theme.Constants.spacing.m * 2

                            RowLayout {
                                id: rowCol
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                anchors.leftMargin: Theme.Constants.spacing.m
                                anchors.rightMargin: Theme.Constants.spacing.m
                                spacing: Theme.Constants.spacing.m

                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: Theme.Constants.spacing.xs

                                    Fluent.Label {
                                        type: Fluent.Enums.label.type_body_strong
                                        color: Fluent.Enums.textColor.primary
                                        elide: Text.ElideRight
                                        Layout.fillWidth: true
                                        text: control.backupName(index)
                                    }
                                    Fluent.Label {
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                        elide: Text.ElideMiddle
                                        Layout.fillWidth: true
                                        text: control.loc ? (control.loc.path || "") : ""
                                    }
                                    Fluent.Label {
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                        text: control.backupMeta(index)
                                    }
                                }

                                Components.AppButton {
                                    style: Fluent.Enums.button.style_transparent
                                    enabled: !control._revealBusy
                                    icon: Fluent.Enums.iconPath + "FolderOpen.svg"
                                    toolTipText: Theme.I18n.tr(
                                        "settings.backupStorage.reveal",
                                        "在文件管理器中显示")
                                    onClicked: {
                                        if (control.loc && control.loc.id)
                                            control.revealBackupLocation(control.loc.id)
                                    }
                                }

                                // 删除按钮：上游同样只在 deletable 为真的行出现
                                // （BackupStorageSection.tsx:152 `location.deletable &&`；
                                // deletable=false 的整目录类别由上方列表逐个管理）。
                                // 图标：上游是 Trash2，本 fluent 目录无 Trash.svg——项目内
                                // 删除动作用 Delete.svg（SkillsPage uninstall、McpPage
                                // deleteConfirm 均此），照抄保持视觉一致。
                                Components.AppButton {
                                    visible: control.loc ? control.loc.deletable !== false
                                                          : false
                                    style: Fluent.Enums.button.style_transparent
                                    enabled: !control._deletingBusy
                                    icon: Fluent.Enums.iconPath + "Delete.svg"
                                    toolTipText: Theme.I18n.tr(
                                        "settings.backupStorage.delete", "删除")
                                    onClicked: control.requestDeleteBackup(index)
                                }
                            }
                        }
                    }
                }

                // ======== 存储位置 · CC Switch 配置目录（V1.3 E 批前置）========
                // 上游 components/settings/SettingsPage.tsx:565-603「存储位置」区块：
                // SettingsBlock(title=settings.data.location, actions=脏时显示「保存」按钮)
                // 内包 SettingsCard → SettingsRow(label=appConfigDir, help=…Description)
                // → DirectoryInput（文本框 + 浏览 + 重置）。本页按既有 SettingsGroup +
                // AppSwitchRow/AppTextField 形态复刻同样的三件套与"脏了才出保存按钮"。
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.data.location", "存储位置")

                    // 脏时才出现「保存」（上游 :568-580 `appConfigDirty ? <Button> : null`）
                    groupAction: Components.AppButton {
                        visible: control.appConfigDirty
                        enabled: !control._appCfgDirBusy
                        text: Theme.I18n.common.save || ""
                        icon: Fluent.Enums.iconPath + "Save.svg"
                        onClicked: control.saveAppConfigDir()
                    }

                    Components.AppTextField {
                        width: parent.width
                        label: Theme.I18n.tr("settings.appConfigDir", "CC Switch 配置目录")
                        placeholder: Theme.I18n.tr("settings.browsePlaceholderApp", "")
                        text: control._appCfgDirEditing
                        onTextChanged: control._appCfgDirEditing = text
                    }

                    Fluent.Label {
                        width: parent.width
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        wrapMode: Text.Wrap
                        text: Theme.I18n.tr("settings.appConfigDirDescription", "")
                    }


                    // ---- A 类散件（2026-12-26）：agy 系统级网关提示 + 便携模式标记 ----
                    // 上游位置：SwitchModePanel.tsx:455-466（agy 且探到网关路径时的
                    // warning Notice，正文 mode.notice.agyAdminGatewayBody 带 {{path}}）；
                    // AboutSection.tsx:249-256（版本旁 portable Badge，zh.json
                    // settings.portableMode）。本端并入存储位置分组（同为"安装形态/
                    // 配置来源"语义区），文案逐字取 zh.json。
                    // 指挥官返工（2026-12-26）：①级别照 PluginsPage.qml:655 先例覆写
                    // severity:"warning"（AppErrorNotice 默认 error，上游是 warning Notice）；
                    // ②按 §11.2 判据——Body 是写给用户的操作说明（"改名或删除…再重启"），
                    // 必须常驻 ⇒ 标题＋正文合并进 message，不用 detail 折叠（detail 只放
                    // 机器原文）。两键文案仍逐字取 zh.json，只做拼接。
                    Components.AppErrorNotice {
                        width: parent.width
                        visible: control._agyAdminGatewayPath !== ""
                        severity: "warning"
                        message: Theme.I18n.fmt("mode.notice.agyAdminGateway", "") + "\n"
                                 + Theme.I18n.fmt("mode.notice.agyAdminGatewayBody",
                                                  { path: control._agyAdminGatewayPath })
                    }
                    // 指挥官返工（2026-12-26）：EmptyState 是"列表为空"语义、还塞空态插图，
                    // 误用 ⇒ 改提示条常驻。severity 取 attention：枚举里**没有**
                    // informational（PrismEnums/Notification.qml:83-93 取值域＝success/
                    // warning/error/attention/processing/caution＋default info），
                    // attention 是其中"需注意但非错误"的一档，最贴近上游 Badge 语义。
                    Components.AppErrorNotice {
                        width: parent.width
                        visible: control._isPortable
                        severity: "attention"
                        message: Theme.I18n.tr("settings.portableMode", "")
                    }
                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.s

                        Components.AppButton {
                            enabled: !control._appCfgDirBusy
                            icon: Fluent.Enums.iconPath + "FolderSearch.svg"
                            text: Theme.I18n.tr("settings.browseDirectory", "浏览目录")
                            onClicked: control.browseAppConfigDir()
                        }
                        Components.AppButton {
                            style: Fluent.Enums.button.style_transparent
                            enabled: !control._appCfgDirBusy
                            icon: Fluent.Enums.iconPath + "ArrowUndo.svg"   // fluent 无裸 Undo.svg，取 ArrowUndo（上游图标为 lucide Undo2 同义）
                            text: Theme.I18n.tr("settings.resetDefault", "恢复默认目录")
                            toolTipText: Theme.I18n.tr("settings.resetDefault", "")
                            onClicked: control.resetAppConfigDir()
                        }
                        Item { Layout.fillWidth: true }
                    }

                    // ---- 各应用配置目录展示行（get_config_dir；上游消费点
                    // DirectoryInput.resolvedValue DirectorySettings.tsx:11-33——
                    // **只读展示**：应用名 + 生效路径（覆盖值优先、否则默认目录）。
                    // 逐应用可编辑输入框+浏览/重置属 useDirectorySettings 全量形态，
                    // 超出本批（README 记档有意差异）。加载完成后才显示。 ----
                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.xs
                        visible: control._configDirsLoaded
                                 && control._directoryApps.length > 0
                        Fluent.Label {
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.secondary
                            text: Theme.I18n.tr("settings.appConfig.configDir", "")
                        }
                    }
                    Repeater {
                        model: control._configDirsLoaded
                               ? control._directoryApps : []
                        delegate: RowLayout {
                            required property var modelData
                            width: parent.width
                            spacing: Theme.Constants.spacing.s
                            Fluent.Label {
                                Layout.preferredWidth: 160
                                type: Fluent.Enums.label.type_body
                                color: Fluent.Enums.textColor.primary
                                text: Theme.I18n.tr(modelData.nameKey, modelData.app)
                            }
                            Fluent.Label {
                                Layout.fillWidth: true
                                type: Fluent.Enums.label.type_caption
                                color: Fluent.Enums.textColor.secondary
                                elide: Text.ElideMiddle
                                text: control.directoryDisplay(modelData.app,
                                                               modelData.field)
                            }
                        }
                    }
                }

                // ======== 数据库备份（list/create/rename/delete_db_backup）========
                // 上游 components/settings/BackupListSection.tsx:326-470。行组件与
                // 确认框复用本页「其他备份」的既有形态（Rectangle + 分隔线 +
                // ConfirmDialog），保持视觉一致。恢复按钮**本轮不做**——
                // restore_db_backup 未注册（见函数段注释）。
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.backupManager.title", "数据库备份")

                    groupAction: Components.AppButton {
                        enabled: !control._dbCreating && control._dbBusyId === ""
                        text: control._dbCreating
                              ? Theme.I18n.tr("settings.backupManager.creating", "备份中...")
                              : Theme.I18n.tr("settings.backupManager.createBackup", "立即备份")
                        icon: Fluent.Enums.iconPath + "Save.svg"
                        onClicked: control.createDbBackup()
                    }

                    Fluent.Label {
                        width: parent.width
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        wrapMode: Text.Wrap
                        text: Theme.I18n.tr("settings.backupManager.description", "")
                    }

                    Components.EmptyState {
                        visible: control._dbBackups !== null && control._dbBackups.length === 0
                        // 同上：补 width 使空态文案在本分节内居中而非偏左。
                        width: parent.width
                        title: Theme.I18n.tr("settings.backupManager.empty", "暂无备份")
                        icon: "Database"
                    }

                    Repeater {
                        model: control._dbBackups ? control._dbBackups.length : 0
                        // card-exempt: 这不是卡片而是**列表分隔**——底色 transparent、
                        // 只有 index>0 时的上边分隔线（§9.1 分诊判据：卡片须有底色＋圆角）。
                        // 换 AppCard 会引入描边与 contentPadding ⇒ 观感变化，按红线 22 保留。
                        delegate: Rectangle {
                            readonly property var entry: control._dbBackups[index]
                            width: parent.width
                            height: dbRowCol.implicitHeight + Theme.Constants.spacing.m * 2
                            color: "transparent"
                            border.width: index > 0 ? Fluent.Enums.border.thin : 0
                            border.color: Fluent.Enums.dividerColor
                            radius: Fluent.Enums.radius.small

                            RowLayout {
                                // id 作用域是组件级：与「其他备份」delegate 的同名 rowCol
                                // 冲突（duplicate-ids 实测），故此处用 dbRowCol。
                                id: dbRowCol
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                anchors.leftMargin: Theme.Constants.spacing.m
                                anchors.rightMargin: Theme.Constants.spacing.m
                                spacing: Theme.Constants.spacing.m

                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: Theme.Constants.spacing.xs

                                    // 行内重命名编辑态（上游 :126-136 editingFilename）
                                    Components.AppTextField {
                                        visible: control._renamingFile !== ""
                                                 && control._renamingFile === control._entryFilename(index)
                                        // ColumnLayout 托管项用 Layout.* 而非 width（否则
                                        // layout-positioning 告警：undefined behavior）。
                                        Layout.fillWidth: true
                                        placeholder: Theme.I18n.tr(
                                            "settings.backupManager.namePlaceholder",
                                            "输入新名称")
                                        text: control._renameValue
                                        onTextChanged: control._renameValue = text
                                        onAccepted: control.confirmRenameDbBackup(
                                                        control._entryFilename(index))
                                    }
                                    Fluent.Label {
                                        visible: !(control._renamingFile !== ""
                                                   && control._renamingFile === control._entryFilename(index))
                                        // 等宽字体族走 font.family（Enums.fontMonospace 是
                                        // string，PrismQML Enums.qml）；type 是 int 枚举
                                        // （Label.qml `property int type`），赋字符串会被拒 ⇒
                                        // 原写法既报 QString→int 又让本行失效、回落默认字号。
                                        // 项目内其余 9 处等宽文本同为 font.family 写法。
                                        font.family: Fluent.Enums.fontMonospace
                                        color: Fluent.Enums.textColor.primary
                                        elide: Text.ElideMiddle
                                        Layout.fillWidth: true
                                        text: control.displayNameOf(
                                                  control._entryFilename(index))
                                    }
                                    Fluent.Label {
                                        visible: control._renamingFile === ""
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                        text: control.backupDateText(control._entryCreatedAt(index))
                                              + " · " + control.formatBytes(Number(
                                                  control._entrySizeBytes(index)))
                                    }
                                }

                                RowLayout {
                                    spacing: Theme.Constants.spacing.xs
                                    Components.AppButton {
                                        style: Fluent.Enums.button.style_transparent
                                        enabled: control._dbBusyId === ""
                                        text: control._dbBusyId === control._entryFilename(index)
                                              && control._dbRestoring
                                              ? Theme.I18n.tr("settings.backupManager.restoring",
                                                              "恢复中...")
                                              : Theme.I18n.tr("settings.backupManager.restore",
                                                              "恢复")
                                        onClicked: control.requestRestoreDbBackup(
                                                       control._entry(index))
                                    }
                                    Components.AppButton {
                                        style: Fluent.Enums.button.style_transparent
                                        enabled: control._dbBusyId === ""
                                        icon: Fluent.Enums.iconPath + "Edit.svg"
                                        toolTipText: Theme.I18n.tr("settings.backupManager.rename",
                                                                   "重命名")
                                        onClicked: control.startRenameDbBackup(
                                                       control._entryFilename(index))
                                    }
                                    Components.AppButton {
                                        style: Fluent.Enums.button.style_transparent
                                        enabled: control._dbBusyId === ""
                                        icon: Fluent.Enums.iconPath + "Delete.svg"
                                        toolTipText: Theme.I18n.tr("settings.backupManager.delete",
                                                                   "删除")
                                        onClicked: control.requestDeleteDbBackup(
                                                       control._entry(index))
                                    }
                                }
                            }
                        }
                    }
                }

                // ======== SQL 导入导出（V1.3 A 批；上游 ImportExportSection）========
                SettingsGroup {
                    groupTitle: Theme.I18n.tr("settings.importExport", "SQL 导入导出")

                    Fluent.Label {
                        width: parent.width
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        wrapMode: Text.Wrap
                        text: Theme.I18n.tr("settings.importExportHint", "")
                    }

                    RowLayout {
                        width: parent.width
                        spacing: Theme.Constants.spacing.m

                        // ---- 左：双态导入按钮（未选→选文件；已选→导入）----
                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: Theme.Constants.spacing.xs

                            Components.AppButton {
                                primary: true
                                Layout.fillWidth: true
                                enabled: !control._ieBusy
                                // 三态文案与图标照 ImportExportSection.tsx:75-84：
                                // importing（Loader）→ selectedFile（CheckCircle2+导入）
                                // → 未选（FolderOpen+选择 SQL 文件）。PrismQML 无内置
                                // loading 旋转图标位，importing 态用文本表达（差异记录在 README）。
                                // 「已选」态图标：fluent 目录无裸 Checkmark/Check.svg，取
                                // BoxCheckmark.svg（最接近上游 CheckCircle2 语义的既有件）。
                                icon: control._ieStatus === "importing"
                                      ? "" : (control._ieSelectedPath !== ""
                                              ? Fluent.Enums.iconPath + "BoxCheckmark.svg"
                                              : Fluent.Enums.iconPath + "FolderOpen.svg")
                                text: control._ieStatus === "importing"
                                      ? Theme.I18n.tr("settings.importing", "导入中...")
                                      : control._ieSelectedPath !== ""
                                        ? Theme.I18n.tr("settings.import", "导入")
                                        : Theme.I18n.tr("settings.selectConfigFile",
                                                        "选择 SQL 文件")
                                onClicked: control._ieSelectedPath !== ""
                                           ? control.ieImport() : control.ieSelectFile()
                            }

                            // 已选文件时显示文件名（上游 :86-90 小字）+ 清除按钮
                            // （上游是右上角 XCircle 浮标；PrismQML 无该定位惯例，
                            //  改为同行文本按钮——README 记为有意差异）。
                            RowLayout {
                                visible: control._ieSelectedPath !== ""
                                Layout.fillWidth: true
                                spacing: Theme.Constants.spacing.xs
                                Fluent.Label {
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                    elide: Text.ElideMiddle
                                    text: control._ieFileName(control._ieSelectedPath)
                                }
                                Components.AppButton {
                                    style: Fluent.Enums.button.style_transparent
                                    text: Theme.I18n.common.clear || ""
                                    icon: Fluent.Enums.iconPath + "Dismiss.svg"
                                    enabled: !control._ieBusy
                                    onClicked: control.clearIeSelection()
                                }
                            }
                        }

                        // ---- 右：导出按钮（无状态切换，上游 :105-112）----
                        Components.AppButton {
                            primary: true
                            enabled: !control._ieBusy
                            icon: Fluent.Enums.iconPath + "Save.svg"
                            text: Theme.I18n.tr("settings.exportConfig", "导出 SQL 备份")
                            onClicked: control.ieExport()
                        }
                    }

                    // ---- 四态状态卡片（上游 ImportStatusMessage :126-208）----
                    // status==="idle" 不渲染（:132-134）。PrismQML 有 Fluent.InfoBar
                    // （InfoBarCore：title/message/severity/closable/duration），
                    // **duration: 0 关掉自动关闭计时**即成为常驻条——先前"InfoBar
                    // 自动关闭与本需求冲突"的顾虑由此解除，无需退化方案、不改 PrismQML。
                    Fluent.InfoBar {
                        visible: control._ieStatus !== "idle"
                        width: parent.width
                        duration: 0                       // 常驻，不自闭
                        closable: control._ieStatus !== "importing"
                        severity: control._ieStatus === "success" ? "success"
                                  : control._ieStatus === "partial" ? "warning"
                                  : control._ieStatus === "error" ? "error"
                                  : "info"
                        title: control._ieCardTitle()
                        message: control._ieCardBody()
                    }
                }

                // ======== Codex（has_codex_unify_history_backup / get_codex_sessions_disk_usage
                // + get/set_codex_session_compression）——上游 CodexAuthSettings.tsx:137-208。
                // 顺序照上游：统一历史开关 → 压缩开关（其 description 显示磁盘占用行）。 ========
                SettingsGroup {
                    groupTitle: "Codex"

                    // 统一 Codex 会话历史（save_settings 字段，非独立命令）。开→带
                    // 「迁入既有会话」勾选的确认框；关→先探测有无迁移备份再弹关闭
                    // 确认框（可勾选还原）。**PrismQML ConfirmDialog 无 checkbox 属性**
                    // （实装文件核实仅 title/message/confirmText/cancelText/level），
                    // 勾选项改用两枚确认按钮表达：主按钮=默认勾选项（上游
                    // checkboxDefaultChecked 语义）、副按钮=不勾选路径。有意差异记档。
                    Components.AppSwitchRow {
                        id: unifyHistorySwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.unifyCodexSessionHistory", "")
                        help: Theme.I18n.tr("settings.unifyCodexSessionHistoryDescription", "")
                        icon: Fluent.Enums.iconPath + "Database.svg"
                        checked: control._get("unifyCodexSessionHistory", false)
                        enabled: !control._unifySaving
                        onSwitchToggled: function (isChecked) {
                            control.requestUnifyToggle(isChecked)
                        }
                    }

                    Components.AppSwitchRow {
                        id: codexCompressionSwitch
                        width: parent.width
                        label: Theme.I18n.tr("settings.codexSessionCompression",
                                             "压缩 Codex 历史会话")
                        // 上游 :166-170：sessionsBytes 非 null 时 description 追加
                        // 磁盘占用行（formatBytes + Usage key）；null 时不加。
                        help: control._codexCompressionUsageText !== ""
                              ? Theme.I18n.tr("settings.codexSessionCompressionDescription", "")
                                + "\n" + control._codexCompressionUsageText
                              : Theme.I18n.tr("settings.codexSessionCompressionDescription", "")
                        icon: Fluent.Enums.iconPath + "Database.svg"
                        checked: control._codexCompression
                        enabled: !control._codexCompressionLoading
                        onSwitchToggled: function (isChecked) {
                            control.setCodexCompression(isChecked)
                        }
                    }

                    // 「按备份还原官方会话历史」（restore_codex_unified_history）。
                    // 上游是关闭统一开关确认框里的勾选项（CodexAuthSettings.tsx:100-132、
                    // :193-208 ConfirmDialog checkboxLabel）；本页无那个开关 UI，故做
                    // 成独立按钮 + 确认框，确认语义与文案照抄上游
                    // confirm.unifyCodexHistoryOff.*（title/message/confirm 三 key）。
                    Components.AppButton {
                        enabled: !control._restoreBusy
                        // 词典无独立按钮 key（上游该动作只作为关闭确认框的勾选项存在，
                        // confirm.unifyCodexHistoryOff.restoreBackup 即其语义原文）→
                        // 复用该既有 key 作文案，不新造 key。
                        text: control._restoreBusy
                              ? Theme.I18n.tr("common.loading", "加载中...")
                              : Theme.I18n.tr("confirm.unifyCodexHistoryOff.restoreBackup",
                                              "")
                        icon: Fluent.Enums.iconPath + "ArchiveArrowBack.svg"
                        onClicked: restoreHistoryConfirm.open()
                    }

                    // 「删除一类备份」确认（上游 BackupStorageSection.tsx:172-215
                    // Dialog 等价）。正文两段照上游 :186-196：items.<id>.hint 一段
                    // + deleteConfirmMessage（{{path}} {{size}}）一段；message 是单串，
                    // 以换行拼接。isDeleting 期间确认文案转 deleting（上游两按钮
                    // disabled={isDeleting} :196/:205 的等价表达）。
                    // 「需要重启应用」提示（上游 SettingsPage.tsx:744-773）。
                    // 两按钮语义：稍后＝关提示（无动作）；立即＝restart_app，失败 toast。
                    Components.ConfirmDialog {
                        id: restartConfirm
                        title: Theme.I18n.tr("settings.restartRequired", "需要重启应用")
                        message: Theme.I18n.tr("settings.restartRequiredMessage", "")
                        confirmText: Theme.I18n.tr("settings.restartNow", "立即重启")
                        cancelText: Theme.I18n.tr("settings.restartLater", "稍后重启")
                        level: Fluent.Enums.statusLevel.info
                        onConfirmed: control.restartNow()
                    }

                    // 「确认删除备份」（上游 BackupListSection.tsx 的 deleteFilename
                    // 确认态；文案 key deleteConfirmTitle/deleteConfirmMessage）。
                    Components.ConfirmDialog {
                        id: dbBackupDeleteConfirm
                        title: Theme.I18n.tr("settings.backupManager.deleteConfirmTitle",
                                             "确认删除备份")
                        message: Theme.I18n.fmt(
                            "settings.backupManager.deleteConfirmMessage", {})
                        confirmText: Theme.I18n.common.delete || ""
                        level: Fluent.Enums.statusLevel.error
                        onConfirmed: control.doDeleteDbBackup()
                    }

                    // 「确认恢复备份」（上游 BackupListSection.tsx:483+ Dialog；
                    // confirmTitle/confirmMessage 两 key 已核实——message 原文即说明
                    // 「覆盖当前数据库 + 自动创建安全备份」，覆盖性语义写在文案里）。
                    Components.ConfirmDialog {
                        id: dbBackupRestoreConfirm
                        title: Theme.I18n.tr("settings.backupManager.confirmTitle",
                                             "确认恢复备份")
                        message: Theme.I18n.tr("settings.backupManager.confirmMessage", "")
                        confirmText: control._dbRestoring
                                     ? Theme.I18n.tr("settings.backupManager.restoring",
                                                     "恢复中...")
                                     : Theme.I18n.tr("settings.backupManager.restore",
                                                     "恢复")
                        level: Fluent.Enums.statusLevel.attention
                        onConfirmed: control.doRestoreDbBackup()
                    }

                    Components.ConfirmDialog {
                        id: deleteBackupConfirm
                        title: Theme.I18n.fmt("settings.backupStorage.deleteConfirmTitle",
                                              { name: control._pendingDeleteName })
                        message: control._pendingDeleteHint
                                 + "\n" + Theme.I18n.fmt(
                                     "settings.backupStorage.deleteConfirmMessage",
                                     { path: control._pendingDelete
                                               ? control._pendingDelete.path : "",
                                       size: control._pendingDeleteSize })
                        confirmText: control._deletingBusy
                                     ? Theme.I18n.tr("settings.backupStorage.deleting",
                                                     "删除中...")
                                     : Theme.I18n.tr("settings.backupStorage.delete",
                                                     "删除")
                        level: Fluent.Enums.statusLevel.error
                        onConfirmed: control.doDeleteBackup()
                    }

                    // 旧的独立「按备份还原」入口保留原样（restoreUnifiedHistory 四分支
                    // toast 逻辑不动）；新增的统一开关两确认框如下。
                    Components.ConfirmDialog {
                        id: restoreHistoryConfirm
                        title: Theme.I18n.tr("confirm.unifyCodexHistoryOff.title", "")
                        message: Theme.I18n.tr("confirm.unifyCodexHistoryOff.message", "")
                        confirmText: Theme.I18n.tr("confirm.unifyCodexHistoryOff.confirm", "")
                        level: Fluent.Enums.statusLevel.info
                        onConfirmed: control.restoreUnifiedHistory()
                    }

                    // 「开启统一历史」确认（上游 :180-190）。勾选=同时迁入现有官方会话
                    // （checkboxDefaultChecked，默认勾上）⇒ 主按钮=迁入并开启、副按钮=
                    // 只开启不迁入（PrismQML 无 checkbox ⇒ ConfirmDialog 只有
                    // confirm/cancel 两出口，用两枚语义按钮表达，README 记档）。
                    Components.ConfirmDialog {
                        id: unifyOnConfirm
                        title: Theme.I18n.tr("confirm.unifyCodexHistory.title", "")
                        message: Theme.I18n.tr("confirm.unifyCodexHistory.migrateExisting", "")
                               + "\n\n"
                               + Theme.I18n.tr("confirm.unifyCodexHistory.message", "")
                        confirmText: Theme.I18n.tr("confirm.unifyCodexHistory.confirm", "")
                        cancelText: Theme.I18n.tr("common.cancel", "取消")
                        level: Fluent.Enums.statusLevel.info
                        // 主按钮＝带勾选路径（migrateExisting=true）；取消＝关框不开启。
                        // 「开启但不迁入」在本组件下没有第三出口——**有意取舍**：
                        // 主按钮走默认勾选（与上游 checkboxDefaultChecked 一致），
                        // 「开而不迁」用户可事后在关闭确认框选还原（README 记档）。
                        onConfirmed: control.confirmUnifyOn(true)
                    }

                    // 「关闭统一历史」确认（上游 :193-208）。勾选仅在
                    // showRestoreOption（hasUnifyBackup || 曾勾迁入）时出现且默认
                    // 勾上；主按钮=关闭并还原（勾选默认）、副出口=取消。
                    // **确认文案含还原说明**——message 后拼 restoreBackup key 原文。
                    Components.ConfirmDialog {
                        id: unifyOffConfirm
                        property bool _showRestore: control._hasUnifyBackup
                                                    || control._get("unifyCodexMigrateExisting", false)
                        title: Theme.I18n.tr("confirm.unifyCodexHistoryOff.title", "")
                        message: Theme.I18n.tr("confirm.unifyCodexHistoryOff.message", "")
                               + (_showRestore
                                  ? "\n" + Theme.I18n.tr(
                                        "confirm.unifyCodexHistoryOff.restoreBackup", "")
                                  : "")
                        confirmText: Theme.I18n.tr("confirm.unifyCodexHistoryOff.confirm", "")
                        cancelText: Theme.I18n.tr("common.cancel", "取消")
                        level: Fluent.Enums.statusLevel.info
                        onConfirmed: control.confirmUnifyOff(
                            unifyOffConfirm._showRestore)
                    }
                }
            }
        }
    }

    readonly property bool _busy: _loading || _saving

    // Toast 封装实例（挂载宿主由 Toast 组件默认取窗口 contentItem）。
    readonly property QtObject _notify: Components.Toast {}

    // 分组卡片容器（上游 SettingsBlock 语义：标题 + 一组设置项）。
    component SettingsGroup: Column {
        property string groupTitle
        // 两个内容槽，对齐上游 SettingsBlock 的**两个**独立入口
        // （SettingsLayout.tsx:9-39）：
        //   · groupAction → 标题行右侧（上游 :30-34 的 `actions`，容器 ms-auto
        //     右对齐；SettingsPage.tsx:671-681 用它挂「打开日志」按钮）；
        //   · groupContent → 标题行下方的正文（上游 :37 `{children}`，即默认槽）。
        // **两者不是二选一**：V1.3 B/C 批把 default alias 从 groupContent 直接改成
        // groupAction 时漏掉了外观分组的既有 `groupContent:` 用法，导致整页
        // "Cannot assign to non-existent property"（199 版 route/tray-smoke exit=2
        // 实测）。故正文槽必须保留，且 `default` 归还给它——未加属性名的子项
        // 落正文，与上游 children 语义一致。
        default property alias groupContent: groupColumn.children
        property alias groupAction: actionSlot.children
        width: parent ? parent.width : 0
        spacing: Theme.Constants.spacing.m

        RowLayout {
            width: parent.width
            spacing: Theme.Constants.spacing.s

            Fluent.Label {
                type: Fluent.Enums.label.type_body_strong
                color: Fluent.Enums.textColor.secondary
                text: groupTitle
            }
            Item { Layout.fillWidth: true }
            RowLayout {
                id: actionSlot
                visible: actionSlot.children.length > 0
                spacing: Theme.Constants.spacing.xs
            }
        }

        Column {
            id: groupColumn
            width: parent.width
            spacing: Theme.Constants.spacing.s
        }
    }

    Component.onCompleted: {
        Mock.ensureRegistered(Api)
        control.load()
        control.loadLogConfig()
        control.loadCodexCompression()
        control.loadBackupLocations()
        control.loadAppConfigDir()
        control.loadDbBackups()
        control.loadGlobalProxyUrl()
        // data 规划 A 类批新增的四组首屏读取
        control.loadConfigPanels()      // rectifier / optimizer / privacyFilter
        control.loadCodexDiskUsage()    // Codex 会话目录占用行
        control.loadAppModes()          // 路由分组「正在使用路由的应用」
        control.loadConfigDirs()        // 存储位置分组的逐应用目录展示行
        // A 类散件三接入的首屏读取（各自 catch 静默，不阻塞首屏）
        control.loadPortableMode()      // is_portable_mode
        control.loadAutoUpdateStatus()  // get_auto_update_status（开关可见性门控）
        control.loadAgyAdminGatewayPath() // get_agy_admin_gateway_path 首轮（Timer 续跑）
    }
}