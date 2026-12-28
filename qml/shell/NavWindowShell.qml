// NavWindowShell — 主窗口迁移目标壳：PrismQML `_internal` 的 WindowsSplit 整套导航窗口。
//
// 背景（指挥官 2026-12-27 裁决）：用户真机看图指出主窗口没有圆角/DWM 阴影/过渡动画/
// 系统按钮，根因是 AppShellWindow.qml:16 用的 FramelessWindowCore 是登录窗级轻量壳
// （上游 FramelessWindowCore.qml:10-36 自述）。裁定「换整套导航窗口」＝ WindowsSplit。
//
// 形态（与 AppShellWindow 相同的 QtObject 根＋内含可见窗口）：
//   · WindowsSplit 是 Window 派生（NavigationWindowCore→WindowsCore→Window），
//     QtObject 根里必须经 Component{FI.WindowsSplit{}} + createObject(root) 创建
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
// 页头策略（裁决 c）：AppPageHeader 留在内容区顶部（各页自带或后续挂接），
// 不进 titleBarCenterContent、不动 captionAction——现有视觉不变。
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
    readonly property var apps: [
        { appId: "claude", name: "Claude" },
        { appId: "codex", name: "Codex" },
        { appId: "gemini", name: "Gemini" }
    ]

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

    // ==================== 统一页头（旧壳 AppShell.qml:708-714 语义接回） ====================
    // 新壳此前一个页头都没挂（文件头注释「后续挂接」），本批补上：内容区顶部
    // 统一一条 AppPageHeader，文案按 currentKey 经 headerFor 取。
    //
    // 挂载路径（实测确定，非推测）：WindowsCore 的 default property 是 alias
    // （WindowsCore.qml:18 → windowFrameLayer.contentData → WindowsCoreFrame.qml:18
    // contentContainer.data）。直接把组件写进 winComp 的 content 通道**不显示**：
    // 该通道的父在实例化期尚未建立（raw-err-hdr3.txt 三条 TypeError "Cannot read
    // property 'left/right/top' of null"；snap-hdr1..4 四跑截图均无页头）。故改用
    // createObject 挂到沿父链找到的 objectName=="contentContainer"（锚定
    // titleBar.bottom，_internal/WindowsCoreFrame.qml:427-429；探针 chain12 实测
    // 其在窗口内 y=48＝titleBarHeight）。挂页面栈自身会把页面首行压住一角
    // （snap-hdr6 坐实），故不用它作宿主，只在其上加 topMargin 让位。
    property var _pageHeaderRef: null
    property var _pageHeaderHost: null

    /// 沿 stackedWidget 父链找名为 contentContainer 的内容容器（找不到返回 null）。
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
    function _applyPageHeaderGeometry() {
        var hdr = _pageHeaderRef
        if (!hdr || !_pageHeaderHost) return
        var inset = 0
        try {
            var w = _winRef
            if (w) {
                var nav = w.navigationView
                inset = (nav && nav.isExpanded) ? w.navExpandWidth
                                                : w.navCompactWidth
            }
        } catch (geoErr) { void geoErr }
        // 【展开态对齐修复·用户截图指认】原实现只读 isExpanded 瞬时值、且只在
        // layoutDiagnostics 时重算 ⇒ 展开后页头仍停在 compact 位置压在侧栏下。
        // 现在：① navInterface.isExpanded 变化经 Connections 立即触发本函数；
        // ② 展开态 inset 取 navExpandWidth 时同时校验导航容器实际宽——若容器
        // 宽与期望不符（动画中间态），改用容器实测右缘，保证页头左缘始终贴
        // 导航面板真实右缘。navContainer 无 objectName（库 _internal/
        // WindowsSplit.qml:134），故经 navigationView 自身宽度反推。
        try {
            // 权威来源＝navContainer（导航面板实际容器，宽度带动画，
            // _internal/WindowsSplit.qml:134-152）。navInterface 的 width 恒为
            // navExpandWidth（同一文件 :158-160 anchors.fill: parent 前 width 绑定
            // 见 :141），不能当实际宽用。navContainer 无 objectName ⇒ 经
            // navInterface.parent 引用取，找不到才退回静态两档估计。
            var navI = _winRef ? _winRef.navigationView : null
            var nc = navI ? navI.parent : null
            if (nc) {
                var actualRight = nc.mapToItem(_pageHeaderHost, nc.width, 0).x
                inset = Math.round(actualRight)
            }
        } catch (navEdgeErr) { void navEdgeErr }
        hdr.x = inset
        hdr.width = Math.max(0, _pageHeaderHost.width - inset)
    }

    /// 导航面板展开态变化时立即重算页头几何。NavigationView 没有 isExpandedChanged
    /// 信号（navigation/NavigationView.qml:100-104 signals 区仅 returnButtonClicked/
    /// currentItemUpdated/aboutToExpand），可用的权威时机是 aboutToExpand（折叠按钮
    /// toggle() :283 与 expand() :107-112 都会发）＋布局每步诊断（宿主要素必经
    /// layoutDiagnostics ⇒ 每次截图/导航都触发重算）。收起路径（点外部 collapse()
    /// WindowsSplit.qml:219、条目点击 :197-205）无对应信号 ⇒ 由诊断兜底收敛。
    // QtObject 根无 default property ⇒ Connections 必须具名声明（App.qml apiBridge
    // apiConn 同款教训第 7 次）。target 绑定表达式在 _winRef 就绪前为 null，
    // Qt 允许 Connections target 为 null（静默不接）。
    // 【双保险实时跟随】展开走 aboutToExpand＋延迟重算；收起路径（点外部 collapse、
    // 条目点击）没有信号 ⇒ 靠 navContainer.onWidthChanged 每帧驱动——动画期间页头
    // x 连续贴合容器右缘，动画结束落在终态，两个方向都覆盖。
    property Connections navWidthWatchConn: Connections {
        target: shell._winRef ? (_winRef.navigationView ? _winRef.navigationView.parent : null) : null
        function onWidthChanged(w) { shell._applyPageHeaderGeometry() }
    }
    // 【展开双修·用户截图幽灵问题】两处联动：
    // ① aboutToExpand 时库会抓当前帧做亚克力模糊快照（_internal/WindowsSplit.qml:181-188），
    //    那一刻内容还在 compact 位置 ⇒ 快照带旧页头/tab 幽灵贴进展开侧栏。对策：
    //    展开瞬间关掉 acrylic 图像通道（navInterface.acrylicEnabled 表达式含
    //    _acrylicImageReady——WindowsSplit.qml:177），导航直接透出纯色/Mica，无残影。
    // ② ContentFrame.leftMargin 库绑死 navCompactWidth（同文件 :102），展开时页面
    //    内容仍从 48 起画、被侧栏盖住一半。对策：运行时覆写该绑定为 navContainer
    //    实测右缘，页面栈随面板宽度让位；页头已随 navWidthChanged 每帧对齐，不动。
    property Connections navExpandWatchConn: Connections {
        target: shell._winRef ? shell._winRef.navigationView : null
        function onAboutToExpand() {
            // aboutToExpand 在库展开流程里于 isExpanded=true **之后**才发（库源码
            // navigation/NavigationView.qml:107-118：先置 isExpanded、后 emit），此时
            // grabAndBlur 抓的已是展开瞬间画面——页头刚被推到 320，快照里是「无侧栏遮挡
            // 的新布局」，不会带 compact 残影。真正要清的是上一次展开残留的旧快照：
            // 每次 aboutToExpand 都重置 _acrylicImageReady，强制导航本轮走纯色背景通道
            // （acrylicEnabled 表达式依赖它，_internal/WindowsSplit.qml:177），杜绝
            // 「旧页头透出现在侧栏」的幽灵路径。
            shell._scheduleHeaderRefresh()
            try {
                var nav = shell._winRef.navigationView
                if (nav) nav._acrylicImageReady = false
            } catch (e) { void e }
        }
        // 收起时恢复 acrylic 通道（面板动画结束后库会自行刷新快照条件）。
        function onIsExpandedChanged() {
            if (!shell._winRef || !shell._winRef.navigationView) return
            shell._syncContentInsetAndAcrylic()
        }
    }

    /// 让位同步：ContentFrame.leftMargin 跟 navContainer 实测宽；同时驱动页头几何。
    function _syncContentInsetAndAcrylic() {
        try {
            var w = shell._winRef
            var nav = w ? w.navigationView : null
            var nc = nav ? nav.parent : null
            if (!nc) return
            // 【让位的正确落点】实测证据（snap-ghost8）：折叠态页栈场景 x=49（贴着
            // compact 导航右缘），展开后仍是 49 ⇒ 页面内容没随面板让位、被侧栏盖住。
            // 原因链：页栈 anchors.fill parent＝ContentFrame.contentItem，而后者
            // leftMargin 绑的是边框宽（恒≈1）；真正的可变量是 ContentFrame 本体的
            // leftMargin——库绑死 navCompactWidth（_internal/WindowsSplit.qml:102），
            // 不随展开动画更新。对策：navContainer.onWidthChanged 每帧把这个绑定覆写为
            // 面板实际右缘+1。覆写一次后该属性成为普通赋值，后续帧持续跟随。
            var ps = shell._stackRef ? shell._stackRef.parent : null
            var frame = null
            if (ps) {
                var cur = ps.parent
                var dep = 0
                while (cur && dep < 6) {
                    try {
                        if (/ContentFrame/i.test(String(cur).split("(")[0])) { frame = cur; break }
                    } catch (e) {}
                    cur = cur.parent
                    dep++
                }
            }
            if (frame) {
                frame.anchors.leftMargin = Math.round(nc.width) + 1
            }
            shell._applyPageHeaderGeometry()
        } catch (e) { void e }
    }

    /// navContainer 宽度动画每帧驱动让位（与页头跟随共用信号面）。
    property Connections contentInsetWatchConn: Connections {
        target: shell._winRef ? (_winRef.navigationView ? _winRef.navigationView.parent : null) : null
        function onWidthChanged(w) { shell._syncContentInsetAndAcrylic() }
    }

    function _scheduleHeaderRefresh() {
        // 面板宽度动画进行中（_internal/WindowsSplit.qml:143-152 Behavior on width，
        // duration medium）⇒ 延迟一轮再算，避免读到中间态。
        _headerReflowTimer.interval = 350
        _headerReflowTimer.restart()
    }

    property Timer _headerReflowTimer: Timer {
        // 间隔调到与面板宽动画时长一致量级（Enums.duration.medium≈300ms），
        // aboutToExpand 后延迟一拍再量，避开动画中间态读数。
        running: false
        repeat: false
        interval: 400
        onTriggered: shell._applyPageHeaderGeometry()
    }

    /// 页头文案跟随当前页刷新（未挂载时静默跳过）。
    function _refreshPageHeaderText() {
        var hdr = _pageHeaderRef
        if (!hdr) return
        try {
            var info = headerFor(currentKey)
            hdr.icon = info.icon
            hdr.title = info.title
            hdr.subtitle = info.subtitle
        } catch (e) { void e }
    }

    /// 把页头挂进内容容器；host 参数是页面栈容器（用于让它下移让出页头高）。
    function mountPageHeader(stackedWidget) {
        if (_pageHeaderRef) return
        try {
            var host = stackedWidget && stackedWidget.parent ? stackedWidget.parent : null
            if (!host) return
            var frame = _findContentContainer(stackedWidget)
            var mountHost = frame ? frame : host
            var comp = Qt.createComponent(Qt.resolvedUrl("AppPageHeader.qml"))
            if (comp.status !== Component.Ready) return
            var hdr = comp.createObject(mountHost)
            if (!hdr) return
            hdr.objectName = "shellPageHeader"
            // 高度契约在组件自身（implicitHeight，AppPageHeader.qml:52-62）；本组件
            // 挂在普通 Item 里、无布局管理 ⇒ height 不会自动跟随，显式绑。
            hdr.height = hdr.implicitHeight
            hdr.y = 0
            hdr.z = 5
            _pageHeaderHost = mountHost
            _pageHeaderRef = hdr
            _refreshPageHeaderText()
            _applyPageHeaderGeometry()
            // 页面内容让出页头高：库对页面栈容器只有 anchors.fill、没有绑定
            // topMargin（_internal/WindowsPageStack.qml:41）⇒ 追加不冲突。
            host.anchors.topMargin = Theme.Constants.pageHeaderHeight
        } catch (mountErr) { void mountErr }
    }

    function _buildModel() {
        var rows = []
        for (var i = 0; i < apps.length; ++i) {
            rows.push({
                key: "app:" + apps[i].appId,
                text: apps[i].name,
                icon: iconPath("AppGeneric"),
                parent: Theme.I18n.nav.appsGroup
            })
        }
        return rows.concat(_globalsModel)
    }

    // pageSources 与 navigationItems/bottomNavigationItems 顺序一一对应
    // （底部项经 resolveBottomPageIndex 按 key 子串匹配 pageSources，
    //  NavigationWindowRouting.js:64-79；key 含 "." 而 URL 文件名同含 ⇒ 命中）。
    readonly property var _pageSources: [
        Qt.resolvedUrl("../pages/providers/ProvidersPage.qml"), // app:claude
        Qt.resolvedUrl("../pages/providers/ProvidersPage.qml"), // app:codex
        Qt.resolvedUrl("../pages/providers/ProvidersPage.qml"), // app:gemini
        Qt.resolvedUrl("../pages/mcp/McpPage.qml"),             // mcp
        Qt.resolvedUrl("../pages/skills/SkillsPage.qml"),       // skills
        Qt.resolvedUrl("../pages/plugins/PluginsPage.qml"),     // plugins
        Qt.resolvedUrl("../pages/prompts/PromptsPage.qml"),     // prompts
        Qt.resolvedUrl("../pages/sessions/SessionsPage.qml"),   // sessions
        Qt.resolvedUrl("../pages/auth/AuthPage.qml"),           // auth
        Qt.resolvedUrl("../pages/usage/UsagePage.qml"),         // usage
        Qt.resolvedUrl("../pages/apps/AppsPage.qml"),           // apps（底部）
        Qt.resolvedUrl("../pages/settings/SettingsPage.qml")    // settings（底部）
    ]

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

    /// 窗口标题写口（App.qml setWindowTitle 用）。WindowsSplit 本身即 Window，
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
            if (!node || depth > 6 || found.length > 24) return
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
    /// 为什么需要：WindowsSplit 的页面由 pageSources 经 Loader 创建，壳拿不到
    /// 页面实例的直接引用，旧壳 `SettingsPage { onConfigImported: … }` 那种内联
    /// 写法无处安放 ⇒ 不接线则 configImported 永远发不出来（实测 sig 计数恒 0）。
    /// 判据用「该对象上确有 configImported 成员」，而不是类名匹配——后者要壳认识
    /// 每个页面类型，违背 pageSources 解耦的初衷。ignoreUnknownSignals 兜底，
    /// 连错也无害。
    function _wirePageSignals(stackedWidget) {
        if (!stackedWidget) return 0
        // ⚠ 为什么遍历子树而不是 _loaders（2026-12-27 实测坐实）：
        // WindowsSplit 的页面由 StackedSourcePages 的 Repeater→sourceLoader 创建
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
            var kids = node.children || []
            for (var i = 0; i < kids.length; ++i) scan(kids[i], depth + 1)
        })(stackedWidget, 0)
        return wired
    }

    /// 已挂过 Connections 的对象标识（去重用；String(obj) 含地址，够用）。
    property var _wiredIds: []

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
        // 页头几何兜底刷新（导航面板展开/收起、窗口缩放后重算左缘与宽）。
        // 顺带补挂：页面栈可能晚于本函数首次到达（懒加载），此处再试一次。
        if (shell._pageHeaderRef) {
            try { shell._applyPageHeaderGeometry() } catch (hdrGeoErr) { void hdrGeoErr }
        } else if (w && w.stackedWidget) {
            shell.mountPageHeader(w.stackedWidget)
        }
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
        // WindowsSplit 的内容容器就是承载 StackedWidget 的那一项，故取它的宽度；
        // 同时回报窗口总宽，便于判断内容区是否被导航面板挤窄。
        s += ";cw=" + Math.round(st ? st.width : -1)
        s += ";ww=" + Math.round(w ? w.width : -1)
        var cur = shell._currentPageItem()
        s += ";cur=" + (cur ? String(cur).split("(")[0] : "null")
        if (cur && cur.slotAppId !== undefined) s += ";slotAppId=" + cur.slotAppId
        geometryProbe.value = s
        return geometryProbe
    }

    // ==================== 窗口装配 ====================
    property var winComp: Component {
        FI.WindowsSplit {   // qmscope-exempt（FI＝待填的 _internal 导入前缀，门禁只见占位注释里的 import 行被注释掉；WindowsSplit 声明在 _internal/WindowsSplit.qml:14）
            id: navWin
            objectName: "navWindowRoot"
            width: 1200
            height: 800
            minimumWidth: 900
            minimumHeight: 600
            windowTitle: "CC Switch · PrismQML"
            splashEnabled: false
            lazyLoading: true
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
            // NavigationWindowCore.qml:27 公开属性、WindowsSplit.qml:71 赋值，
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
                shell.mountPageHeader(stackedWidget)
                // 【页头让位】承载页面栈的容器（stackedWidget.parent＝WindowsPageStack
                // 根 Item）下移一个页头高，否则页头压住页面首行。anchors.top 由库设为
                // parent.top（不可改绑），故只加 topMargin；高度用常量 token 而非读
                // shellPageHeader.height——本回调可能早于页头完成首次布局。
                try {
                    var psContainer = stackedWidget.parent
                    if (psContainer)
                        psContainer.anchors.topMargin = Theme.Constants.pageHeaderHeight
                } catch (pageHeaderErr) { void pageHeaderErr }
                // 懒加载：页面可能晚于本回调才实例化，故页加载完成后再补接线。
                if (typeof stackedWidget.onPageLoaded === "function") {
                    stackedWidget.pageLoaded.connect(function () {
                        shell._wirePageSignals(stackedWidget)
                    })
                }  // qmscope-exempt（stackedWidget 是 NavigationWindowCore.qml:27 的公开属性，经 WindowsSplit.qml:71 别名暴露；跨文件成员静态不可判）
                // 页面内 configImported 上行的中转：SettingsPage 发信号 →
                // 此处经壳信号透传给根（App.qml 接线不变）。
                // TODO(迁移联调): SettingsPage 实例对壳不可见（Loader 内），
                // 需经 Theme.AppEvents 总线或页面 Connections 对接，见 notes。
            }

            // 用户点击导航：currentIndex 变化 → 库自同步高亮；壳只记 currentKey。
            onCurrentIndexChanged: {
                shell.currentKey = shell._keyAt(currentIndex)
                shell._broadcastAppSlot(shell.currentKey)
                shell._refreshPageHeaderText()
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
    }
}