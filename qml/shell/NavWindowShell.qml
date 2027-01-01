// NavWindowShell — 主窗口迁移目标壳：PrismQML `_internal` 的 WindowsLeftNavigation 左侧常驻导航窗口（用户裁决 2026-12-29，替换原 WindowsSplit）。
//
// 背景（指挥官 2026-12-27 裁决）：用户真机看图指出主窗口没有圆角/DWM 阴影/过渡动画/
// 系统按钮，根因是 AppShellWindow.qml:16 用的 FramelessWindowCore 是登录窗级轻量壳
// （上游 FramelessWindowCore.qml:10-36 自述）。裁定「换整套导航窗口」＝ WindowsSplit；2026-12-29 用户二次裁决改为左侧常驻展开导航 WindowsLeftNavigation。
//
// 形态（与 AppShellWindow 相同的 QtObject 根＋内含可见窗口）：
//   · WindowsLeftNavigation 继承 NavigationWindowCore→WindowsCore→Window，同为 Window 派生（NavigationWindowCore→WindowsCore→Window），
//     QtObject 根里必须经 Component{FI.WindowsLeftNavigation{}} + createObject(root) 创建
//     ——直接属性绑定会撞 WindowsCore.qml:18 的 default property alias（实测报
//     "Cannot assign to non-existent default property"，_scratch 探针 abs9/abs11）。
//   · _internal 导入用选项 (iv) `qrc:/qt/qml/PrismQML/_internal`（2026-12-27 验收通过：
//     root-iv 探针 EXIT=0、SNAP_DONE taken=24 missing=0、stack/pageProperties/slotAppId 全通，
//     且与 file:/// 形态对照结果相同 ⇒ 单一来源、不依赖磁盘路径）。
//
// 保留的宿主契约（main.rs 消费者清单见摸底报告 d 项）：
//   · objectName "appShellRoot"（find_child_by_name 定位锚，main.rs:1809/1868/1910/1959）
//   · navigatePage(key) / currentPageKey()（route-smoke/snap-seq 全部导航入口）
//   · layoutDiagnostics() ＋ geo= 载体直接子项（SNAP_CLAUDE-TARGET 读数通道）
//   · signal configImported(reason) / appSlotChanged(key)（App.qml 桥接与 ProvidersPage 广播）
//   · closeRequestHideOnly=true（关闭即隐藏；默认 false 会真关应用——WindowsCore.qml:26）
//
// 页头策略（用户 2026-12-29 裁决）：不设内容区顶部横条，页标题合并进窗口标题栏
// （左导航形态标题栏由 leftTitleText 直绑 windowTitle，见 _internal/WindowsCoreFrame.qml:250-268；壳层绑定链不变）。
// 侧栏展开为库原生覆盖抽屉（内容不让位、亚克力快照库自管），壳层零 hack。
//
// 删除项（裁决 d）：_syncNavHighlight / _bottomPageKeyMap 不再需要——库自带全套：
// NavigationWindowCore.qml:310-316 onCurrentIndexChanged/onNavigationViewChanged →
// NavigationWindowRouting.syncSelection（_currentKey/_bottomPageIndexMap/
// updateIndicatorForBottomItem 一次做齐，NavigationWindowRouting.js:90-121）。
import QtQuick
import PrismQML as Fluent
// (iv) qrc URL 目录导入（2026-12-27 裁决采用；_internal 无 qmldir，只能目录 URL 形态；
// 实跑证据见 _scratch/nav-window-spike/raw-out-iv.txt：EXIT=0、SNAP_DONE taken=24 missing=0）。
import "qrc:/qt/qml/PrismQML/_internal" as FI
import "../pages/providers" as PagesProviders
import "../pages/mcp" as PagesMCP
import "../pages/prompts" as PagesPrompts
import "../pages/skills" as PagesSkills
import "../pages/plugins" as PagesPlugins
import "../pages/sessions" as PagesSessions
import "../pages/usage" as PagesUsage
import "../pages/apps" as PagesApps
import "../pages/auth" as PagesAuth
import "../pages/settings" as PagesSettings
import "../theme" as Theme
import "../lib/api.js" as Api

QtObject {
    id: shell

    // ==================== Public API（宿主元对象调用；名称与旧壳一致） ====================
    objectName: "appShellRoot"

    /// 当前页面键（宿主断言用；与旧 AppShell.currentKey 同语义）。
    property string currentKey: ""

    /// 壳侧透传信号（App.qml 的 Connections 与旧壳同款接线）。
    signal configImported(string reason)
    signal appSlotChanged(string key)

    // ==================== 内部状态 ====================
    // 全部 19 个应用槽位（顺序同上游 AppType::ALL / AppsPage 目录）。每行带
    // visible 字段（受 settings.visibleApps 控制，见 _buildModel），页面槽位数与
    // pageSources 恒定对应，不因隐藏而重排索引。
    readonly property var apps: [
        { appId: "claude", name: "Claude Code" },
        { appId: "claude-desktop", name: "Claude Desktop" },
        { appId: "codex", name: "Codex" },
        { appId: "gemini", name: "Gemini CLI" },
        { appId: "grokbuild", name: "Grok Build" },
        { appId: "opencode", name: "OpenCode" },
        { appId: "openclaw", name: "OpenClaw" },
        { appId: "hermes", name: "Hermes" },
        { appId: "pi", name: "Pi" },
        { appId: "mcode", name: "MiniMax Code" },
        { appId: "kimi", name: "Kimi Code" },
        { appId: "dsh", name: "DeepSeek Harness" },
        { appId: "agy", name: "Antigravity" },
        { appId: "omp", name: "Oh My Pi" },
        { appId: "copilot", name: "Copilot CLI" },
        { appId: "workbuddy", name: "WorkBuddy" },
        { appId: "codebuddy", name: "CodeBuddy CLI" },
        { appId: "zcode", name: "ZCode" },
        { appId: "qoder", name: "Qoder CLI" }
    ]
    // settings.visibleApps 的镜像（appId -> bool；缺省 true）。AppsPage 切换时经
    // AppEvents "visible-apps-changed" 推送新 map，本壳重算 _model 的 visible 位。
    property var _visibleApps: ({})
    property var _offVisibleApps: null

    // ==================== 自动更新门面（2027-01-01，完整下载链） ====================
    // 宿主 enable_auto_update 注入 context property `appUpdater`（main.rs），
    // 这里把 PrismQML 内建门面 AutoUpdater（UpdateDialog + Toast + 下载编排）
    // 挂进窗口树——**必须在窗口建好后**：它的 toast 走 NotificationManager
    // （parent 经 Window.window 找窗口）、确认弹窗 OverlayDialogCore 首开重父
    // 到 contentItem，都依赖窗口存在；而 QtObject 根（本壳/App 根）不在窗口树。
    // 门面内部走库 Translator（auto 跟随系统语言，词典为 PrismQML 自带
    // i18n/*.json），与应用 Theme.I18n 词典是两套，属库自带文案、不并入我们
    // 的 8 语言维护（check-i18n 范围不变）。
    property var _autoUpdater: null
    property var _offUpdateCheck: null

    function _mountAutoUpdater(win) {
        // 宿主未 enable（smoke 模式、无 appUpdater）⇒ 不挂门面：检查更新按钮
        // 在自动化环境本就点不到，挂个 updater=null 的浮空 Item 没有语义。
        if (!win || !win.contentItem) return
        if (typeof appUpdater === "undefined" || !appUpdater) return
        var au = shell._autoUpdaterComp.createObject(win.contentItem)
        if (!au) return
        shell._autoUpdater = au
        // autoDownload 保持库默认 true（确认框点「下载并安装」即下载）。不接
        // settings.autoUpdateEnabled：库侧 autoDownload=false 时确认只发
        // downloadRequested 信号不下载（AutoUpdaterUpdateDialog.qml:28-38），
        // 本应用不订阅该信号＝按钮死路；而开关的上游语义（Tauri 后台自动下载，
        // UpdateContext.tsx:183-203）依赖 PrismQML 门面没有的后台路径——
        // checkSilently 发现新版同样弹确认框（AutoUpdaterSignalConnections
        // .qml:23-29），无"免确认自动下"分支。开关仍随设置保存，行为差异
        // 记录在 RELEASE_NOTES §5-7。
        au.checkSilently()
    }

    readonly property Component _autoUpdaterComp: Component {
        Fluent.AutoUpdater {
            // context property（main.rs enable_auto_update 注入；C++ App.cpp:168
            // setContextProperty("appUpdater")）。
            updater: typeof appUpdater !== "undefined" ? appUpdater : null
            // 上游 AboutSection.tsx:211 手动检查即使「已是最新」也 toast ⇒ true
            // （门面上默认 false，需显式开）。silentArgs 用默认 Inno 静默参数
            // （/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-），与本项目
            // installer 的 Inno Setup 匹配。
            notifyWhenUpToDate: true
        }
    }

    function _applyVisibleApps(map) {
        var next = {}
        for (var i = 0; i < shell.apps.length; ++i) {
            var id = shell.apps[i].appId
            next[id] = !(map && map[id] === false)
        }
        shell._visibleApps = next
    }

    function _loadVisibleApps() {
        Api.invoke("get_settings").then(function (settings) {
            shell._applyVisibleApps(settings && settings.visibleApps ? settings.visibleApps : null)
        }).catch(function () { /* 读不到设置按全部可见兜底，不影响页面 */ })
    }

    // 合并导航模型（AppShell._buildModel 原样搬来）：apps 行（parent=「应用」分组）
    // ＋全局页。key 字段保留——底部项选中判定读 item.key
    // （NavigationBar.qml:199-203 `_bottomPageIndexMap[item.key]`）。
    readonly property var _globalsModel: [
        { key: "mcp", text: "MCP", icon: iconPath("Server") },
        { key: "skills", text: Theme.I18n.nav.skills, icon: iconPath("Code") },
        { key: "plugins", text: Theme.I18n.nav.plugins, icon: iconPath("AppsAddIn") },
        { key: "prompts", text: Theme.I18n.nav.prompts, icon: iconPath("Book") },
        { key: "sessions", text: Theme.I18n.nav.sessions, icon: iconPath("History") },
        { key: "auth", text: Theme.I18n.nav.auth, icon: iconPath("Shield") },
        { key: "usage", text: Theme.I18n.nav.usage, icon: iconPath("DataUsage") }
    ]
    // 【图标补齐】settings 项的 icon 原先缺失（用户报「设置按钮图标没了」）；
    // 逐项与旧壳 AppShell.qml:51-52 对照后补上。_globalsModel 七项与 apps 项
    // 均已核对在位（同旧壳 :42-51）。
    readonly property var _bottomItems: [
        { key: "apps", text: Theme.I18n.nav.apps, icon: iconPath("Apps") },
        { key: "settings", text: Theme.I18n.nav.settings, icon: iconPath("Settings") }
    ]
    readonly property var _model: _buildModel()

    /// 窗口标题＝当前页标题（用户裁决：页标题合并进原生标题栏）。
    /// app:* 槽位显示「应用名 · 供应商」；全局页用词典 nav.* 文案。
    readonly property string _navWindowTitle: {
        var k = currentKey
        if (k && String(k).indexOf("app:") === 0) {
            var appId = String(k).substring(4)
            for (var i = 0; i < apps.length; ++i)
                if (apps[i].appId === appId)
                    return apps[i].name + " · " + Theme.I18n.tr("appPage.providers", "")
            return appId
        }
        var map = {
            mcp: "MCP", skills: "Skills", plugins: "插件",
            prompts: "提示词", sessions: "会话",
            auth: Theme.I18n.nav.auth, usage: Theme.I18n.nav.usage,
            apps: Theme.I18n.nav.apps, settings: Theme.I18n.nav.settings
        }
        return map[k] || k
    }

    function iconPath(name) {
        return Fluent.Enums.iconPath + name + ".svg"
    }

    // key → 页头 {icon, title, subtitle}。语义照旧壳 AppShell.qml:85-108 的
    // headerFor 原样搬来（variant="app" 时 title=应用名、subtitle=供应商；
    // 全局页走词典 nav.* 文案）。新壳此前一个页头都没挂（文件头注释「后续挂接」），
    // 本批统一接回——这是本工单第 1 项的主体。
    function headerFor(key) {
        if (String(key).indexOf("app:") === 0) {
            var appId = String(key).substring(4)
            var appName = appId
            for (var i = 0; i < apps.length; ++i)
                if (apps[i].appId === appId) appName = apps[i].name
            return { icon: iconPath("AppGeneric"), title: appName,
                     subtitle: Theme.I18n.tr("appPage.providers", "") }
        }
        var titles = {
            mcp: "MCP", skills: Theme.I18n.nav.skills, plugins: Theme.I18n.nav.plugins,
            prompts: Theme.I18n.nav.prompts, sessions: Theme.I18n.nav.sessions,
            auth: Theme.I18n.nav.auth, usage: Theme.I18n.nav.usage,
            apps: Theme.I18n.nav.apps, settings: Theme.I18n.nav.settings
        }
        var icons = {
            mcp: iconPath("Server"), skills: iconPath("Code"),
            plugins: iconPath("AppsAddIn"), prompts: iconPath("Book"),
            sessions: iconPath("History"), auth: iconPath("Shield"),
            usage: iconPath("DataUsage"), apps: iconPath("Apps"),
            settings: iconPath("Settings")
        }
        return { icon: icons[key] || "", title: titles[key] || key, subtitle: "" }
    }

    function _findContentContainer(stackedWidget) {
        var cur = stackedWidget ? stackedWidget.parent : null
        var depth = 0
        while (cur && depth < 14) {
            try { if (cur.objectName === "contentContainer") return cur } catch (e) {}
            cur = cur.parent
            depth++
        }
        return null
    }

    /// 页头左缘＝导航面板右缘、宽＝容器宽减它。面板展开/收起与窗口缩放后都要
    /// 重算，否则错位 ⇒ 存成函数供 layoutDiagnostics 兜底调用（宿主要素每步必调）。

    /// 导航面板展开态变化时立即重算页头几何。NavigationView 没有 isExpandedChanged
    /// 信号（navigation/NavigationView.qml:100-104 signals 区仅 returnButtonClicked/
    /// currentItemUpdated/aboutToExpand），可用的权威时机是 aboutToExpand（折叠按钮
    /// toggle() :283 与 expand() :107-112 都会发）＋布局每步诊断（宿主要素必经
    /// layoutDiagnostics ⇒ 每次截图/导航都触发重算）。收起路径（点外部 collapse()
    function _buildModel() {
        var rows = []
        for (var i = 0; i < apps.length; ++i) {
            rows.push({
                key: "app:" + apps[i].appId,
                text: apps[i].name,
                icon: iconPath("AppGeneric"),
                visible: shell._visibleApps[apps[i].appId] !== false,
                parent: Theme.I18n.nav.appsGroup
            })
        }
        return rows.concat(_globalsModel)
    }

    // pageSources 与 navigationItems/bottomNavigationItems 顺序一一对应
    // （底部项经 resolveBottomPageIndex 按 key 子串匹配 pageSources，
    //  NavigationWindowRouting.js:64-79；key 含 "." 而 URL 文件名同含 ⇒ 命中）。
    // 每个应用槽先实例化轻量包装页，真正 ProvidersPage 首次显示时才创建。
    readonly property url _providerPageUrl: Qt.resolvedUrl("../pages/providers/ProvidersPageSlot.qml")
    // 与 navigationItems(19 apps + 7 globals) / bottomNavigationItems(2) 顺序一一对应。
    // 底部项经 resolveBottomPageIndex 按 key 子串匹配 pageSources（NavigationWindowRouting.js:64-79）。
    readonly property var _pageSources: {
        var out = []
        for (var i = 0; i < apps.length; ++i) out.push(_providerPageUrl)
        out.push(Qt.resolvedUrl("../pages/mcp/McpPage.qml"))         // mcp
        out.push(Qt.resolvedUrl("../pages/skills/SkillsPage.qml"))   // skills
        out.push(Qt.resolvedUrl("../pages/plugins/PluginsPage.qml")) // plugins
        out.push(Qt.resolvedUrl("../pages/prompts/PromptsPage.qml")) // prompts
        out.push(Qt.resolvedUrl("../pages/sessions/SessionsPage.qml")) // sessions
        out.push(Qt.resolvedUrl("../pages/auth/AuthPage.qml"))       // auth
        out.push(Qt.resolvedUrl("../pages/usage/UsagePage.qml"))     // usage
        out.push(Qt.resolvedUrl("../pages/apps/AppsPage.qml"))       // apps（底部）
        out.push(Qt.resolvedUrl("../pages/settings/SettingsPage.qml")) // settings（底部）
        return out
    }

    property var _winRef: null
    property var _stackRef: null
    // 必证项④：信号连通性计数（_broadcastAppSlot / configImported 各 +1）。
    // 只增不减，供探针读数核对「新壳确实在发这两个信号」。
    property var _probeCounts: ({ appSlot: 0, configImported: 0 })

    // ==================== 读数通道（snap/route-smoke 取证契约） ====================
    // 宿主读法：find_child_by_name("appShellRoot") → invoke("layoutDiagnostics") →
    // 在直接子项里找 objectName 以 "geo=" 开头的载体（main.rs:1905-1935）。
    property QtObject geometryProbe: QtObject {
        objectName: "geo=PENDING"
        property string value: "PENDING"
        onValueChanged: objectName = "geo=" + value
    }

    /// 页面代理结果载体（A′，2026-12-27 rust-host 规格）。
    /// 为什么需要它：SessionsPage 不是 appShellRoot 的 QObject 后代——整棵子树
    /// 431 个节点全扫无候选，crate 0.11.1 又无「QML 对象→句柄」接口 ⇒ 宿主
    /// find_child_by_name/child_at 都够不着栈顶页。改由壳侧代理：宿主调壳函数、
    /// 壳操作当前页、结果写进本载体供宿主读（读法同 geometryProbe：
    /// find_child_by_name("appShellRoot") → 直接子项里找 objectName 以
    /// "pageProxy=" 开头的对象）。
    /// ⚠ 必须是属性形态而不是裸子元素：QtObject 根无 default property。
    property QtObject pageProbe: QtObject {
        objectName: "pageProxy=PENDING"
        property string value: "PENDING"
        onValueChanged: objectName = "pageProxy=" + value
    }

    /// 栈顶页实例（唯一取页口径；layoutDiagnostics 与本文件的两个 proxy 共用）。
    function _currentPageItem() {
        var st = shell._stackRef
        if (!st && shell._winRef && shell._winRef.stackedWidget) {
            st = shell._winRef.stackedWidget
            shell._stackRef = st
        }
        if (!st) return null
        return st._getCurrentItem ? st._getCurrentItem() : st.currentWidget
    }

    /// 调栈顶页的方法。payload ＝ method + "\u0001" + args（crate 的 invoke_string
    /// 只支持单参 ⇒ 方法与参数合并成一个串传进来）。args 为空即无参调用。
    /// 结果写进 pageProbe.value；先置 PENDING 再写结果，避免两次结果相同时
    /// onValueChanged 不触发、objectName 停在旧值（宿主会读到上一轮的串）。
    function proxyInvoke(payload) {
        pageProbe.value = "PENDING"
        var text = (payload === undefined || payload === null) ? "" : String(payload)
        var sep = text.indexOf("\u0001")
        if (sep < 0) {
            pageProbe.value = "ERR=throw:badpayload:" + text
            return pageProbe
        }
        var method = text.substring(0, sep)
        var args = text.substring(sep + 1)
        var it = shell._currentPageItem()
        if (!it) {
            pageProbe.value = "ERR=nopage"
            return pageProbe
        }
        if (typeof it[method] !== "function") {
            pageProbe.value = "ERR=nosuchmethod:" + method
            return pageProbe
        }
        try {
            // invoke_string 只能传字符串（crate 单 QVariant）⇒ 布尔型形参（如
            // toggleContentSearch(enabled: bool)）会把 "true" 当字符串收下，写进
            // settings 时变成 "sessionContentSearchEnabled":"true" 被后端
            // AppSettings(bool) 拒收，.then 不执行。字面量 true/false 还原成布尔。
            var arg = args
            if (args === "true") arg = true
            else if (args === "false") arg = false
            var r = (args.length === 0) ? it[method]() : it[method](arg)
            pageProbe.value = "OK=fn:" + method + ";ret=" + _textOf(r)
        } catch (err) {
            // 异常文本原样写（宿主把第一个 ';' 之后全当作 ret，故分号无需处理）。
            pageProbe.value = "ERR=throw:" + method + ":" + String(err)
        }
        return pageProbe
    }

    /// 读栈顶页的属性。结果格式 OK=prop:<name>;v=<String(值)>。
    function proxyReadProperty(name) {
        pageProbe.value = "PENDING"
        var key = (name === undefined || name === null) ? "" : String(name)
        var it = shell._currentPageItem()
        if (!it) {
            pageProbe.value = "ERR=nopage"
            return pageProbe
        }
        if (!(key in it)) {
            pageProbe.value = "ERR=noprop:" + key
            return pageProbe
        }
        try {
            pageProbe.value = "OK=prop:" + key + ";v=" + _textOf(it[key])
        } catch (err) {
            pageProbe.value = "ERR=throw:" + key + ":" + String(err)
        }
        return pageProbe
    }

    /// 给栈顶页的字符串属性赋值（A′ 第三件，2026-12-27）。
    /// 为什么必须有它：proxyInvoke 只能调函数 ⇒ 触发不了页面的 onXxxChanged
    /// 链路。实测缺口：SessionsPage 的 query 赋不进去 ⇒ onQueryChanged
    /// （SessionsPage.qml:262-275）不跑 ⇒ _contentQuery 恒为空 ⇒ 命中行的
    /// 渲染层验证不到。QML 侧 `it[name] = value` 会正常发 changed 信号。
    /// payload ＝ name + "\u0001" + value。
    /// 类型门：只收当前值为 string 的属性，其余回 ERR=type:<name>:<typeof>
    /// ——避免这个口以后被拿去绕过页面函数直接改 bool 开关（那样的改动看不见
    /// 谁做的、也绕过了页面自己的副作用）。
    function proxySetProperty(payload) {
        pageProbe.value = "PENDING"
        var text = (payload === undefined || payload === null) ? "" : String(payload)
        var sep = text.indexOf("\u0001")
        if (sep < 0) {
            pageProbe.value = "ERR=throw:badpayload:" + text
            return pageProbe
        }
        var name = text.substring(0, sep)
        var value = text.substring(sep + 1)
        var it = shell._currentPageItem()
        if (!it) {
            pageProbe.value = "ERR=nopage"
            return pageProbe
        }
        if (!(name in it) || it[name] === undefined) {
            pageProbe.value = "ERR=noprop:" + name
            return pageProbe
        }
        var currentType = typeof it[name]
        if (currentType !== "string") {
            pageProbe.value = "ERR=type:" + name + ":" + currentType
            return pageProbe
        }
        try {
            it[name] = value
            pageProbe.value = "OK=set:" + name + ";v=" + _textOf(it[name])
        } catch (err) {
            pageProbe.value = "ERR=throw:set:" + String(err)
        }
        return pageProbe
    }

    /// 值的字符串化：undefined/null → 空（规格：ret 遇这两者写空）。
    function _textOf(value) {
        if (value === undefined || value === null) return ""
        return String(value)
    }

    // ==================== 窗口控制（App.qml 的 activate/setWindowTitle 落点） ====================
    /// 唤起主窗（托盘「显示主窗口」/ 宿主 activateWindow 用）。
    /// 与旧 AppShellWindow.activate() 同语义：置可见＋提升＋请求激活。
    /// closeRequestHideOnly=true 下窗口被隐藏而非销毁，故此处直接复活即可
    /// （探针 root-close 实测：hide-only 后重新 visible=true 稳定生效）。
    /// SettingsPage 的 configImported 经此上行（页面实例在 Loader 内、对壳不可见，
    /// 故走壳公开函数而不是 Connections；App.qml 的 configImportConn 仍保留，
    /// 两条通路都通到同一个根信号）。
    function emitConfigImported(reason) {
        _probeCounts["configImported"] = (_probeCounts["configImported"] || 0) + 1
        configImported(String(reason))
    }

    function activate() {
        if (!shell._winRef) return
        shell._winRef.visible = true
        shell._winRef.raise()
        shell._winRef.requestActivate()
    }

    /// 信号链自证（宿主 invoke 用）：直接发一次 configImported 并回读计数。
    /// 为什么需要它：SettingsPage 的真导入要用户点按钮才发生，探针序列里
    /// configImported 计数恒为 0，无法区分「链路不通」与「没人触发」。
    /// 这里用自识别 reason ("selftest") 发一次，调用方随后读 layoutDiagnostics
    /// 的 sig= 第二段即可判定链路是否通。**不发业务副作用**（不写配置、不刷新页）。
    function selfTestSignals() {
        var before = _probeCounts["configImported"] || 0
        emitConfigImported("selftest")
        var after = _probeCounts["configImported"] || 0
        _lastSelfTest = "before=" + before + "/after=" + after
        return _lastSelfTest
    }

    property string _lastSelfTest: ""

    /// 窗口标题写口（App.qml setWindowTitle 用）。WindowsLeftNavigation 继承的窗口本体即 Window，
    /// 无旧壳那层 `.window` 中间对象，故用函数而不是属性别名。
    function setWindowTitleText(title) {
        if (!shell._winRef) return
        shell._winRef.windowTitle = String(title)
    }

    // ==================== Public API（导航） ====================
    /// 与旧壳 selectKey 同集合的键；库的 currentIndex 是唯一事实源。
    /// 高亮跟随由库完成（onCurrentIndexChanged → syncSelection），无需自管。
    function navigatePage(key) {
        var idx = -1
        for (var i = 0; i < _pageSources.length; ++i) {
            if (_keyAt(i) === key) { idx = i; break }
        }
        if (idx >= 0 && _winRef) {
            currentKey = key
            _broadcastAppSlot(key)
            _winRef.currentIndex = idx
        }
    }

    function currentPageKey() {
        if (!currentKey) return ""
        return currentKey
    }

    /// 槽位索引 → 键（_pageSources 顺序即槽位顺序：顶部页 0..T-1，底部接续）。
    function _keyAt(index) {
        if (index >= 0 && index < _model.length) return _model[index].key
        var bottomIndex = index - _model.length
        if (bottomIndex >= 0 && bottomIndex < _bottomItems.length)
            return _bottomItems[bottomIndex].key
        return ""
    }

    function _broadcastAppSlot(key) {
        if (key.indexOf("app:") !== 0) return
        _probeCounts["appSlot"] = (_probeCounts["appSlot"] || 0) + 1
        appSlotChanged(key)
        Theme.AppEvents.emit("app-slot-changed", key.substring(4))
    }

    /// 侧栏高亮实态读数（必证项①用；纯只读）。
    /// 遍历 navigationView 子树，收集带 selected 属性的委托实例，回报 key=选中位。
    /// 为什么不用 nav._model：顶部委托的数据源不是这个属性名（NavigationView 经
    /// NavigationTree 生成展示行），迭代它恒得空集——首版探针踩过这个坑。
    function _navHighlightReadout() {
        var w = shell._winRef
        if (!w) return "nowin"
        var nav = w.navigationView
        if (!nav) return "nonav"
        var parts = ["ci=" + nav.currentIndex]
        parts.push("ck=" + (nav._currentKey === undefined ? "?" : String(nav._currentKey)))
        var found = []
        ;(function walk(node, depth) {
            // `apps` 现在有 19+7=26 个顶部行，底部 apps/settings 也是行委托；原 24 上限
            // 会把底部两项截掉。放宽到 64。
            if (!node || depth > 6 || found.length > 64) return
            var kids = node.children || []
            for (var i = 0; i < kids.length; ++i) {
                var k = kids[i]
                if (!k) continue
                if (k.selected !== undefined && k.enabled !== undefined) {
                    var cls = String(k).split("(")[0].split(".").pop()
                    var key = (k.key !== undefined) ? String(k.key)
                            : ((k.text !== undefined) ? String(k.text) : "?")
                    found.push(cls + "#" + key + "=" + (k.selected ? 1 : 0))
                }
                walk(k, depth + 1)
            }
        })(nav, 0)
        parts.push("sel=[" + found.join(",") + "]")
        return parts.join(";")
    }

    /// 给已加载页面的 configImported 信号接线（替代旧壳的内联 handler）。
    /// 为什么需要：WindowsLeftNavigation 的页面由 pageSources 经 Loader 创建，壳拿不到
    /// 页面实例的直接引用，旧壳 `SettingsPage { onConfigImported: … }` 那种内联
    /// 写法无处安放 ⇒ 不接线则 configImported 永远发不出来（实测 sig 计数恒 0）。
    /// 判据用「该对象上确有 configImported 成员」，而不是类名匹配——后者要壳认识
    /// 每个页面类型，违背 pageSources 解耦的初衷。ignoreUnknownSignals 兜底，
    /// 连错也无害。
    function _wirePageSignals(stackedWidget) {
        if (!stackedWidget) return 0
        // ⚠ 为什么遍历子树而不是 _loaders（2026-12-27 实测坐实）：
        // WindowsLeftNavigation 的页面由 StackedSourcePages 的 Repeater→sourceLoader 创建
        // （StackedSourcePages.qml:60-70），那批 Loader **不是** StackedWidget._loaders
        // ——按 _loaders 找页面时 SettingsPage 根本不在其中（实测：settings 导航后
        // _loaders 前 4 项是 [ProvidersPage,-,-,-]，SettingsPage 出现在全子树深度 3）。
        // 故改为递归子树判成员。深度上限 8 与宿主侧 find_sessions_page 同口径。
        var wired = 0
        ;(function scan(node, depth) {
            if (!node || depth > 8) return
            if (node.configImported !== undefined
                    && _wiredIds.indexOf(String(node)) === -1) {
                var conn = configBridgeComp.createObject(node)
                conn.target = node
                _pageConns.push(conn)
                _wiredIds.push(String(node))
                wired += 1
            }
            // AppsPage 卡片点击 appRequested → 切到对应供应商槽位（旧壳 AppShell.qml:854
            // 的内联接线；切新壳后页面由 pageSources 创建，必须在此动态接回，否则点击无响应）。
            if (node.appRequested !== undefined
                    && shell._wiredAppReqIds.indexOf(String(node)) === -1) {
                node.appRequested.connect(function (appId) {
                    shell.navigatePage("app:" + String(appId))
                })
                shell._wiredAppReqIds.push(String(node))
            }
            var kids = node.children || []
            for (var i = 0; i < kids.length; ++i) scan(kids[i], depth + 1)
        })(stackedWidget, 0)
        return wired
    }

    /// 已挂过 Connections 的对象标识（去重用；String(obj) 含地址，够用）。
    property var _wiredIds: []
    /// 已接 appRequested 的页面对象标识（去重）。
    property var _wiredAppReqIds: []

    /// 取证计数：接线被调用了几次、最后一次挂上几条。

    /// 已挂出的转发连接（持有引用，防止被 GC 掉）。
    property list<QtObject> _pageConns: []

    // ⚠ 必须是属性形态而不是裸子元素：QtObject 根无 default property，
    // 裸 `Component {}` 会报 "Cannot assign to non-existent default property"
    // （本轮实测 :269:5）。项目内同款教训见 App.qml 头部注释。
    property Component configBridgeComp: Component {
        id: configBridgeComp
        Connections {
            ignoreUnknownSignals: true
            function onConfigImported(reason) {
                shell.emitConfigImported(String(reason))
            }
        }
    }

    function layoutDiagnostics() {
        var w = shell._winRef
        var st = (w && w.stackedWidget) ? w.stackedWidget : null
        if (st && !shell._stackRef) shell._stackRef = st
        // 惰性补挂页面信号（事件时机不可靠：onStackedWidgetChanged 早于页面懒加载，
        // pageLoaded 经 connect 未触发——两轮实测 wiredN 恒 0）。本函数是宿主每步
        // 必经入口，在此补挂即覆盖全部时机。
        if (st) shell._wirePageSignals(st)
        var s = "key=" + shell.currentKey
        s += ";ci=" + (w ? w.currentIndex : -1)
        s += ";stack=" + (st ? "OK" : "NULL")
        // 必证项①：库侧高亮状态（nav.currentIndex / _currentKey / 逐行 selected）。
        s += ";hl:" + shell._navHighlightReadout()
        // 必证项③④：closeRequestHideOnly 实态＋两个信号的发射计数。
        s += ";hideOnly=" + (w && w.closeRequestHideOnly !== undefined
                                 ? (w.closeRequestHideOnly ? 1 : 0) : "?")
        s += ";sig=" + ((_probeCounts["appSlot"] || 0)) + "/"
        s += ((_probeCounts["configImported"] || 0))
        if (shell._lastSelfTest.length > 0) s += ";selftest=" + shell._lastSelfTest
        // 内容区宽（替代旧壳 appShellContentColumn.width 的读数口）。
        // WindowsLeftNavigation 的内容容器就是承载 StackedWidget 的那一项，故取它的宽度；
        // 同时回报窗口总宽，便于判断内容区是否被导航面板挤窄。
        s += ";cw=" + Math.round(st ? st.width : -1)
        s += ";ww=" + Math.round(w ? w.width : -1)
        var cur = shell._currentPageItem()
        s += ";cur=" + (cur ? String(cur).split("(")[0] : "null")
        if (cur && cur.slotAppId !== undefined) s += ";slotAppId=" + cur.slotAppId
        // eager 预加载逐页取证（2026-12-29）：递归扫 stackedWidget 子树里所有
        // Loader 的 status（Loading→Ready 的时刻差即该页构建耗时），拼进载体串。
        if (st) {
            var loaderStats = []
            ;(function scanLoaders(node, depth) {
                if (!node || depth > 8) return
                if (node.status !== undefined && node.source !== undefined) {
                    loaderStats.push(String(node.source).split("/").pop() + "=" + node.status)
                }
                var kids = node.children || []
                for (var i = 0; i < kids.length; ++i) scanLoaders(kids[i], depth + 1)
            })(st, 0)
            s += ";loaders=" + loaderStats.join(",")
        }
        geometryProbe.value = s
        return geometryProbe
    }

    // ==================== 窗口装配 ====================
    property var winComp: Component {
        FI.WindowsLeftNavigation {   // qmscope-exempt（FI＝_internal 导入前缀；WindowsLeftNavigation 声明在 _internal/WindowsLeftNavigation.qml:16。用户裁决 2026-12-29：侧栏换成左侧常驻导航，替换原 WindowsSplit）
            id: navWin
            objectName: "navWindowRoot"
            width: 1200
            height: 800
            minimumWidth: 900
            minimumHeight: 600
            // 【左导航形态实况】WindowsLeftNavigation 是 WinUI Left 左侧常驻导航：
            // ·原标题文本仍渲染——leftTitleText 直绑 control.windowTitle
            //   （_internal/WindowsCoreFrame.qml:250-268，无 visible 覆盖，仅弹省略号），
            //   壳层动态标题绑定链路不变、视觉生效；但标题栏中间固定放库内置搜索框
            //   （WindowsLeftNavigation.qml:164 titleBarCenterContent），标题区空间
            //   被压缩到返回键+切换钮右侧的窄条，长标题会截断——如需完整标题请知悉。
            // ·展开态导航面板不再叠加亚克力快照（原 WindowsSplit 展开时 grabAndBlur
            //   整块左侧内容做模糊底，_internal/WindowsSplit.qml:176-189）：左导航
            //   背景直接用实色 Enums.backgroundColor（WindowsLeftNavigation.qml:76），
            //   用户报的「每项背后灰圆角块透页面内容」观感随组件换装天然消除。
            // ·选中样式为库中性款（ToggleNavigationBarItem.qml:56-66：选中项静态浅灰底
            //   +宿主强调竖条，未选中透明），只有当前页一项高亮，符合裁决。
            // ·内容区顶部自带与标题栏等高的间距（WindowsLeftNavigation.qml:95
            //   anchors.topMargin: titleBarHeight），无需壳层再加顶距。
            windowTitle: shell._navWindowTitle
            // 【标题重叠修复】PrismQML 0.11.1 的 WindowsCoreFrame.qml:251-258 中，
            // leftTitleText 在返回键可见时只按 backButton.right 定位，未计入紧邻右侧的
            // 面板折叠钮（leftPaneToggleButton），导致标题压住折叠钮。左导航常驻展开，
            // 折叠钮无业务依赖（项目内零引用）⇒ 关闭折叠钮，保留返回键，标题自然让位。
            _leftPaneToggleVisible: false
            // 【去掉标题栏搜索框】用户裁决：左侧导航已有搜索功能，标题栏中间不再放库内置搜索框
            // （WindowsLeftNavigation.qml:164 默认挂 LocalSearchBar；WindowsCoreFrame 按 null 则不加载）。
            titleBarCenterContent: null
            splashEnabled: false
            // 【转圈卡顿优化·实测选型】保持懒加载（内存友好），但把视觉时长压到原生最小：
            // lazyAnimationType=none ⇒ 跳过 cover(420ms)+circle reveal(500ms)≈920ms 的过场动画，
            // loaderActivationHeadroom 额外延迟一并归零 ⇒ 切页从固定转圈 ~0.9s 降到仅页面加载耗时
            // （实测各页 ready ≈200-1000ms，大头在真实数据获取而非动画）。样式保持 style_ring
            // （库默认圆环指示器与导航观感一致）；animationType/duration 不动——那是页间切换动画，
            // 用户没抱怨那一段。对照证据见交接笔记 2026-12-29 lazy-audit 节。
            // 【转圈卡顿处置·对照实测结论见交接笔记】懒加载通道在 none 动画下仍触发
            // 导航状态错位（route-smoke 五页失败：栈顶与目标页不符），怀疑库懒加载切换
            // 时序 bug。用户倾向原生行为优先且拒绝花哨过渡 ⇒ 改 eager 全预加载：启动即
            // 建全部页面实例（当前规模约 12 页、内存开销可控），切页零转圈零动画等待，
            // 数据加载仍走各页异步链路不受影响。
            lazyLoading: false
            shadowMode: Fluent.Enums.windowShadow.mode_native
            // 【云母接线】照 PrismQML Gallery（examples/main.qml:42-43）把
            // ConfigManager 的开关绑进来。改前 micaEnabled 用库默认 false，
            // WindowsSplit 的 Component.onCompleted（_internal/WindowsSplit.qml
            // :36-42）随即把这个 false 打进 MicaManager.setMicaEffect ⇒ 用户看不到
            // 云母。ConfigManager 两值默认均 true（vendor/cpp/include/prism/
            // ConfigManager.h:117-118），探针实测 raw-out-mica2.txt：
            // CFG mica=true dwmShadow=true。NavigationWindowCore 的 ConfigManager
            // Connections（NavigationWindowCore.qml:409-419）只响应**变更**、不
            // 主动初始化 ⇒ 必须由壳在创建期带上真值。ConfigManager 是
            // Registry.cpp:48 注入的上下文属性，独立预览/qmllint 下不存在
            // ⇒ 带守卫回落 false（与 Gallery 同款写法）。
            // 阴影侧：shadowMode 已是 mode_native，ShadowManager.useNative=true
            // （同次探针读数）——DWM 原生阴影链路本身通，offscreen 下看不见属预期。
            micaEnabled: typeof ConfigManager !== "undefined"
                         ? ConfigManager.micaEnabled : false
            navigationItems: shell._model
            bottomNavigationItems: shell._bottomItems
            pageSources: shell._pageSources

            // 关闭即隐藏（裁决）：默认 false 时点 X 会真关整个应用。
            closeRequestHideOnly: true

            // pageProperties 注入必须在 stackedWidget 就绪后（裁决 b）——
            // NavigationWindowCore.qml:27 公开属性、WindowsLeftNavigation.qml:112 赋值，
            // 用 onStackedWidgetChanged 事件而不是定时器碰运气。
            // 三个 app:* 槽共用 ProvidersPage，靠 slotAppId 区分广播过滤
            // （ProvidersPage.qml:22-24 声明、app-slot-changed handler 消费）。
            onStackedWidgetChanged: {
                if (!stackedWidget) return
                shell._stackRef = stackedWidget
                // 页面信号接线（stack 已就绪时先接一轮；后续新加载的页由
                // pageLoaded 再补一轮——懒加载下页面晚于 stack 就绪）。
                shell._wirePageSignals(stackedWidget)
                var props = []
                for (var i = 0; i < shell._model.length; ++i) {
                    var entry = ({})
                    if (shell._model[i].key.indexOf("app:") === 0)
                        entry["slotAppId"] = shell._model[i].key.substring(4)
                    props.push(entry)
                }
                stackedWidget.pageProperties = props

                // 懒加载：页面可能晚于本回调才实例化，故页加载完成后再补接线。
                if (typeof stackedWidget.onPageLoaded === "function") {
                    stackedWidget.pageLoaded.connect(function () {
                        shell._wirePageSignals(stackedWidget)
                    })
                }  // qmscope-exempt（stackedWidget 是 NavigationWindowCore.qml:27 的公开属性，经 WindowsLeftNavigation.qml:112 window.stackedWidget=item.stackAlias 赋值暴露；跨文件成员静态不可判）
                // 页面内 configImported 上行的中转：SettingsPage 发信号 →
                // 此处经壳信号透传给根（App.qml 接线不变）。
                // TODO(迁移联调): SettingsPage 实例对壳不可见（Loader 内），
                // 需经 Theme.AppEvents 总线或页面 Connections 对接，见 notes。
            }

            // 用户点击导航：currentIndex 变化 → 库自同步高亮；壳只记 currentKey。
            onCurrentIndexChanged: {
                shell.currentKey = shell._keyAt(currentIndex)
                shell._broadcastAppSlot(shell.currentKey)
            }


            // 页面加载完成钩子（将来给 ProvidersPage 首帧校正留口）。
            // 现行为与旧壳一致：无额外动作。

        }
    }

    Component.onCompleted: {
        var w = shell.winComp.createObject(shell)
        shell._winRef = w
        if (w && w.stackedWidget) shell._stackRef = w.stackedWidget
        shell.currentKey = "app:claude"
        geometryProbe.value = "created stack=" + (shell._stackRef ? "OK" : "NULL")
        _offVisibleApps = Theme.AppEvents.on("visible-apps-changed", function (map) {
            shell._applyVisibleApps(map)
        })
        _offUpdateCheck = Theme.AppEvents.on("app-update-check-requested", function () {
            // 设置页「检查更新」按钮（上游 AboutSection.tsx:209 checkUpdate 的对应物）。
            // 未挂载（smoke/宿主未 enable 的降级态）时静默——toast 由门面负责，
            // 这里没有门面就没有可报之事，与 _loadVisibleApps 的静默兜底同风格。
            if (shell._autoUpdater) shell._autoUpdater.check()
        })
        shell._mountAutoUpdater(w)
        shell._loadVisibleApps()
    }
}