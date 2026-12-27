// App.qml — Rust 宿主 load_root 加载的应用根（对照 PrismQML AppRootProbe 的根形态）。
//
// 形态：QtObject 根；主窗口由内嵌 Shell.AppShellWindow（FramelessWindowCore 包装）持有。
// 宿主只经 load_root / register_object("backend") / context 属性驱动，不触碰内部结构。
//
// backend 接线：_ApiBridge 用 Connections 把 Bridge 的 response/event 分发进
// lib/api.js；无 backend 上下文（qmllint/独立预览）时 target 为 null，不报错。
// B4 事件消费（外壳侧）：provider-switched / proxy-flags-changed 在 App 级订阅
// （上游 App.tsx:554-620 即外壳级监听），转成 signal 供 shell/** 驱动刷新；
// 订阅在 Component.onCompleted 建立、onDestruction 取消（api.onEvent 返回退订函数）。
//
// 主题/皮肤：明暗与皮肤由 ThemeManager 全局持有（QML 侧 ThemeManager.setSkinFromQml
// 与宿主侧 prism::setSkin 等价，均落 ConfigManager）。当前皮肤经 Enums.skin 只读展示；
// 设置页的皮肤切换 UI 待设置会话交付（P3），本文件仅暴露 currentSkin()。
import QtQuick
import PrismQML as Fluent
import "lib/api.js" as Api
import "components" as Components
import "shell" as Shell
import "theme" as Theme

QtObject {
    id: appRoot

    objectName: "ccSwitchAppRoot"

    // ==================== Public API（供宿主元对象调用） ====================
    function activateWindow() {
        shellHost.activate()
    }

    function setWindowTitle(title) {
        shellHost.setWindowTitleText(String(title))
    }

    // 当前皮肤名（"fluent" | "neobrutalism" | "vintage_ticket" | "neumorphism"）。
    function currentSkin() {
        return Fluent.Enums.skin
    }

    // ==================== GUI 路由冒烟入口（宿主 --route-smoke 稳定契约） ====================
    // key 合法清单与侧栏点击完全同集合：
    //   mcp / prompts / usage / skills / plugins / sessions / apps / auth / settings
    //   app:claude / app:codex / app:gemini
    // 非清单内的 key 原样交给 selectKey，不抛错：currentKey 被改成该值但 stack 索引
    // 不动（indexForKey 返回 -1），因此页面无对应 Loader ⇒ 内容区空。
    // 与修复前不同——旧行为是兜底落到第一个 app 槽位（底栏弹回缺陷，2026-12-25 修）。
    // 宿主校验请对照 currentPageKey() 回读。
    function navigatePage(key) {
        shellHost.navigatePage(String(key))
    }

    // 当前页面键回读（宿主断言用）。
    function currentPageKey() {
        return shellHost.currentPageKey()
    }

    // ==================== Content 内容 ====================
    property QtObject shellHost: Shell.NavWindowShell {}

    // ==================== backend 接线（api.js 的显式注入点） ====================
    // 【为什么必须在 QML 侧注入】lib/api.js 是 `.pragma library`，Qt 共享 JS 库
    // 看不到导入方的上下文属性 ⇒ 库内 `typeof backend` 恒为 undefined，旧实现据此
    // 判定「无 backend」而静默走 mock（rust-host 实测 route-smoke 全程 BRIDGE_CALL=0）。
    // 现由这里——能看见上下文属性 `backend` 的作用域——把对象显式交给 api.js。
    //
    // 【为何这个时机足够早】三条依据（先查证再下结论，非推测）：
    //   ① 宿主侧顺序固定：register_object("backend", …) 在 main.rs:1749，
    //      load_root(root_path) 在 :1761 ⇒ 本文件被解析时 backend 已注册进引擎；
    //   ② 下面这条属性绑定在**对象创建期**求值（与 shellHost/_notify 同批），
    //      早于任何 Component.onCompleted；
    //   ③ 十个页面的首次 invoke 全部不早于各自的 Component.onCompleted
    //      （AppsPage:135、AuthPage:115、McpPage:936、PluginsPage:108、
    //      PromptsPage:42、ProvidersPage:105、SessionsPage:60、SettingsPage:2580、
    //      SkillsPage:993、UsagePage:54），而页面所在子树挂在 shellHost 之下、
    //      在本根之后创建 ⇒ 接线必在其前。
    //    即便时序判断有偏差也不赌：api.js 对「尚未 setBackend」的调用是**入队挂起**
    //    而非静默走 mock，接线迟到只延迟、不会拿到假数据（超时则明确 reject）。
    readonly property var _backendForApi: typeof backend !== "undefined" ? backend : null

    // backend 信号接线。target 为 null 时 Connections 静默不接（Qt6 允许）。
    // QtObject 无 default property：子对象必须显式声明为具名属性（宿主 RCA 同款写法），
    // 内嵌裸 Connections {} 会报 "Cannot assign to non-existent default property"。
    property QtObject apiBridge: QtObject {
        readonly property var backendOrNull: appRoot._backendForApi

        property Connections apiConn: Connections {
            target: appRoot.apiBridge.backendOrNull
            ignoreUnknownSignals: true

            function onResponse(requestId, ok, payloadJson) {
                Api._dispatchResponse(String(requestId), !!ok, String(payloadJson))
            }
            function onEvent(name, payloadJson) {
                Api._dispatchEvent(String(name), String(payloadJson))
            }
        }
    }

    // ==================== B4 事件消费（外壳侧） ====================
    // 上游 App.tsx:554-620 对外壳级事件的消费全部是 react-query invalidateQueries
    // （["providers", appType] 前缀失效等）——本外壳没有全局查询缓存，等价物就是
    // 让在位页面重拉自己的数据。providers 页已自行订阅两事件并按 appType 过滤
    // （pages/providers/ProvidersPage.qml:58-63，其他会话文件、只读不动）；外壳
    // 这里补齐的是 providers 页之外的消费面：托盘面板打开时同步最新状态
    // （对应上游 provider-switched 处理里的 refreshAdditiveLiveState/updateTrayMenu，
    // tray.rs:4118 托盘切卡同样发这两个事件）。proxy-flags-changed 在上游属
    // failover/auto-failover 面板消费（AutoFailoverConfigPanel），本外壳无该 UI →
    // 仅转发留痕，不产生刷新动作。
    signal shellEvent(string name, var payload)
    property var _offSwitched: null
    property var _offProxyFlags: null
    property var _offCodexMigration: null

    Component.onCompleted: {
        // 【首句＝api.js 接线，必须最早】`.pragma library` 模块看不到导入方的上下文
        // 属性 ⇒ 只有这里（QML 作用域）能把 backend 交给 api.js。放在既有的
        // onCompleted **首句**而不是新开一个块：QtObject 根上两个
        // `Component.onCompleted` 会报 "Property value set multiple times"
        // （2026-12-25 真机实测，v1300 route-smoke 的 (b)=1 即此）。
        Api.setBackend(appRoot._backendForApi)
        console.log("App.qml: root loaded, skin=" + Fluent.Enums.skin
                    + " isDark=" + Fluent.Enums.isDark)
        _offSwitched = Api.onEvent("provider-switched", function (payload) {
            appRoot.shellEvent("provider-switched", payload)
        })
        _offProxyFlags = Api.onEvent("proxy-flags-changed", function (payload) {
            appRoot.shellEvent("proxy-flags-changed", payload)
        })
        // codex-unify-migration-finished（backend host/mod.rs:1274-1292）：save_settings
        // 开 unify-codex-enable 后后台迁入结束即发。上游消费在 App 级 toast
        // （App.tsx:634-637 → utils/codexHistorySplitHint.ts:18-42），语义逐条复刻：
        //   error 非空 → 错误 toast（migrationFailed，error 插值）；
        //   否则 count = migratedStateRows || migratedJsonlFiles，count<=0 静默；
        //   count>0 → 成功 toast（migrationFinished，count 插值）。
        // duration/closeButton 等 sonner 选项无 PrismQML Toast 等价物，不加视觉。
        _offCodexMigration = Api.onEvent("codex-unify-migration-finished",
                                         function (payload) {
            _notifyCodexMigration(payload)
        })
        // get_skills_migration_result（host/mod.rs:510-512 reg_sync!，一次性取走
        // 语义 init_status.rs:96-103 take）：上游消费同在 App 级——App.tsx:910-935
        // useEffect 挂载时查一次并 toast。本外壳的等价时机就是根加载完成。三分支
        // 复刻：error → toast(skillsFailed+Description)；count>0 → toast success
        // （count 插值）；count<=0/None → 静默。
        checkSkillsMigration()
    }

    // Skills SSOT 迁移结果提示（与 notifyTrayRefresh 同款 signal 留痕：Skills 页
    // 若已挂载可连它触发 load()；无消费者时静默无副作用）。
    signal skillsMigrationApplied(int count)

    // SQL 配置导入成功后的跨页刷新信号（V1.3 A 批，settings 会话发出）。
    // 上游 App.tsx:1443-1462 handleImportSuccess 的等价物：它 invalidate
    // ["providers"] 并 refetchQueries——本外壳**没有全局查询缓存**，故取最小等价：
    // 发一个壳级信号，让 providers 页在下次显示/激活时重拉。选信号而非直接调
    // providers 页方法，理由有三：① settings 页不持有 providers 页引用（两者是
    // AppShell 里并列的 Loader/槽位，互不可见）；② 不改他人页面即可被消费
    // （ProvidersPage 已有 onCurrentAppChanged → refresh() 的既有入口，将来接一行
    //  Connections 即可，属该页归属方的改动）；③ 无消费者时空发无害，与本项目
    // notifyTrayRefresh/skillsMigrationApplied 同款模式，行为一致。
    /// @param reason 固定为 "config-imported"，便于将来多来源刷新时区分。
    signal configImported(string reason)

    // 壳侧透传接线（AppShell.configImported → 本根信号）。QtObject 无 default
    // property，Connections 必须具名声明（apiBridge.apiConn 同款教训）。
    property Connections configImportConn: Connections {
        target: appRoot.shellHost
        ignoreUnknownSignals: true
        function onConfigImported(reason) {
            appRoot.configImported(String(reason))
        }
    }

    // ==================== 事件总线桥（V1.3 A 批稳定暴露方式） ====================
    // 根上的这些信号原先只向上走、下游页面拿不到（providers 只能沿 parent 链反查
    // objectName，Loader/StackedWidget 下不可靠）。现统一桥到 Theme.AppEvents 单例，
    // 任何页面 `Theme.AppEvents.on("<name>", handler)` 即可订阅，**不依赖对象树**。
    // 原信号全部保留（向后兼容：已连它们的代码不受影响），总线是新增的平行出口。
    //
    // 事件名对照（订阅方用左列字符串）：
    //   "provider-switched" / "proxy-flags-changed"  ← B4 后端事件（shellEvent 转发）
    //   "config-imported"      ← SQL 配置导入成功（SettingsPage 发出）
    //   "tray-refresh-requested"← 托盘刷新请求（notifyTrayRefresh）
    //   "skills-migration"     ← Skills SSOT 迁移结果（payload=count）
    //   "codex-stale-acknowledged" ← 过期客户端提示已确认
    property Connections eventBusBridge: Connections {
        target: appRoot
        ignoreUnknownSignals: true
        function onShellEvent(name, payload) {
            Theme.AppEvents.emit(String(name), payload)
        }
        function onConfigImported(reason) {
            Theme.AppEvents.emit("config-imported", String(reason))
        }
        function onNotifyTrayRefresh(name) {
            Theme.AppEvents.emit("tray-refresh-requested", String(name))
        }
        function onSkillsMigrationApplied(count) {
            Theme.AppEvents.emit("skills-migration", count)
        }
        function onCodexStaleAcknowledged() {
            Theme.AppEvents.emit("codex-stale-acknowledged", null)
        }
    }

    function checkSkillsMigration() {
        Api.invoke("get_skills_migration_result").then(function (result) {
            if (!result || typeof result !== "object") return
            if (result.error) {
                _notify.show(
                    Theme.I18n.tr("migration.skillsFailed", "自动导入技能失败"),
                    Theme.I18n.tr("migration.skillsFailedDescription", ""),
                    "error")
                return
            }
            var count = result.count || 0
            if (count <= 0) return
            _notify.show(
                Theme.I18n.fmt("migration.skillsSuccess", { count: count }),
                "", "success")
            appRoot.skillsMigrationApplied(count)
        }).catch(function () {
            // 上游 :931-933 catch 只 console.error（含「未注册的命令」情形），不打扰用户。
        })
    }

    Component.onDestruction: {
        if (_offSwitched) { _offSwitched(); _offSwitched = null }
        if (_offProxyFlags) { _offProxyFlags(); _offProxyFlags = null }
        if (_offCodexMigration) { _offCodexMigration(); _offCodexMigration = null }
    }

    // Toast 封装实例（与 SettingsPage 同款弱类型声明；挂载宿主由 Toast 组件默认取窗口）。
    readonly property QtObject _notify: Components.Toast {}

    function _notifyCodexMigration(payload) {
        if (!payload || typeof payload !== "object") return
        if (payload.error) {
            // 上游 :24-31 单条 toast.error（defaultValue 整句含 {{error}}），无标题/正文拆分；
            // 这里映射为 Toast(title=整句, message="")，severity error。
            _notify.show(
                Theme.I18n.fmt("notifications.codexHistorySplit.migrationFailed",
                               { error: String(payload.error) }),
                "",
                "error")
            return
        }
        var rows = payload.migratedStateRows || 0
        var files = payload.migratedJsonlFiles || 0
        var count = rows || files            // state DB 读不到时只剩 jsonl 计数
        if (count <= 0) return               // 上游 :33 同语义：0 条不打扰
        _notify.show(
            Theme.I18n.fmt("notifications.codexHistorySplit.migrationFinished",
                           { count: count }),
            "",
            "success")
    }

    // 托盘刷新消费者：TrayPanel 的实例化归宿主托盘接线（tray/README 契约），本根
    // 不新建可见容器；这里只做订阅侧——把两事件转成 notifyTrayRefresh signal，
    // 宿主托盘若已接入（AppShellWindow/tray.rs 侧）连它调 panel.load() 即可；
    // 无消费者时 signal 空发无副作用。退订与订阅同生命周期（onDestruction）。
    signal notifyTrayRefresh(string name)

    // ==================== Codex 过期客户端确认（acknowledge_codex_stale_clients） =====
    // 上游消费点在 **providers 页** SwitchModePanel.tsx:537-552 →
    // components/providers/CodexStaleClientsNotice.tsx（数据源 get_proxy_stack 返回的
    // ProxyStack.staleClients，types/proxy.ts:134-141）。该面板属 providers 会话，
    // 本会话只接命令侧：提供 acknowledgeStaleClients() 供任何持有 staleClients 的
    // 页面调用，并在 codex 应用页激活且数据可用时给出可关闭提示条。
    //
    // 语义（照抄上游 CodexStaleClientsNotice.tsx:57-60 dismiss()）：**仅当
    // staleClients.unverified 为真**才调 acknowledge——daemon/others 两类是"看得见
    // 进程"的情形，关掉提示不需要后端记账；unverified（Windows 看不到桌面版/插件
    // 进程）时后端记下当前模型目录与登录，同一份不再提示
    // （backend commands/proxy.rs:167-176 → services/…/codex_client_catalog.rs
    //  acknowledge()，写 ACK_FILENAME）。
    //
    // **数据源现状（未猜）**：get_proxy_stack 在 backend host/mod.rs **尚未注册**
    // （INVENTORY.md:221 标 P2）⇒ 真实进程里本提示条恒不显示（staleClients 取不到），
    // 属预期而非缺陷；命令注册齐 + providers 页接通后可直接复用本函数。
    property bool _staleAckBusy: false

    function codexStaleClientsFor(appType, stackPayload) {
        var stack = (stackPayload && typeof stackPayload === "object") ? stackPayload : null
        return (stack && stack.staleClients && typeof stack.staleClients === "object")
               ? stack.staleClients : null
    }

    // 关掉「看不到进程」类提示：只有 unverified 才发命令（上游同判定）。
    // 失败只 toast，不改任何本地状态（提示条仍在，可再点）。
    function acknowledgeStaleClients(staleClients) {
        if (!staleClients || !staleClients.unverified) return
        if (appRoot._staleAckBusy) return
        appRoot._staleAckBusy = true
        Api.invoke("acknowledge_codex_stale_clients").then(function () {
            appRoot._staleAckBusy = false
            appRoot.codexStaleAcknowledged()
        }).catch(function (error) {
            appRoot._staleAckBusy = false
            appRoot._notify.show("acknowledge_codex_stale_clients",
                String(error && error.message ? error.message : error), "error")
        })
    }

    /// 上游 onDismiss 语义的落点：后端已记账 ⇒ 提示条可关（由调用方移除）。
    signal codexStaleAcknowledged()

    property Connections trayEvConn: Connections {
        target: appRoot
        ignoreUnknownSignals: true
        function onShellEvent(name, payload) {
            appRoot.notifyTrayRefresh(name)
        }
    }
}