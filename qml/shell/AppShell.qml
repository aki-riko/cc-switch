// AppShell — 应用主壳：左侧可折叠 NavigationView + 顶部页头 + 内容 StackedWidget。
//
// 结构对照上游（cc-switch/src/App.tsx + shell/Sidebar.tsx + shell/AppPageHeader.tsx）：
//   - 侧栏「应用」分组：每个应用一行 → 进入该应用的供应商页（上游 AppPage "providers"）。
//   - 全局页（nav.globals 顺序）：MCP、Skills、插件、提示词、会话、授权中心、用量统计。
//   - 底部固定：应用（apps 管理页）、设置（settings）。
//   - 页头 = 左图标+标题(+灰字副标题)，右操作区；应用页副标题为「供应商」。
// 页面清单与占位映射见 qml/README.md。Providers 页（qml/pages/providers/**）由并行
// 会话交付，经 pageSourceFor() 挂接；未交付前该槽位加载失败落空（未联调验证）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../pages/settings" as PagesSettings
import "../pages/mcp" as PagesMCP
import "../pages/prompts" as PagesPrompts
import "../pages/skills" as PagesSkills
import "../pages/plugins" as PagesPlugins
import "../pages/sessions" as PagesSessions
import "../pages/usage" as PagesUsage
import "../pages/apps" as PagesApps
import "../pages/auth" as PagesAuth
import "../theme" as Theme

Item {
    id: control
    // 供宿主 find_child_by_name 定位本根（顶部空白查因 C4/C5 需要读它的 height
    // 与父链尺寸）。与 appShellSidebar / appShellStack 同款做法，无视觉影响。
    objectName: "appShellRoot"

    // ==================== Public Props 公开属性 ====================
    // 当前选中导航 key："app:<appId>" / 全局页 key / "apps" / "settings"。
    property string currentKey: ""
    // 应用列表 [{ appId, name }]。默认对齐上游 AppId 常用三项；后端就绪后由宿主刷新。
    property var apps: [
        { appId: "claude", name: "Claude" },
        { appId: "codex", name: "Codex" },
        { appId: "gemini", name: "Gemini" }
    ]

    // ==================== Internal Props 内部属性 ====================
    readonly property var _globalsModel: [
        { key: "mcp", text: "MCP", icon: iconPath("Server") },
        { key: "skills", text: Theme.I18n.nav.skills, icon: iconPath("Code") },
        { key: "plugins", text: Theme.I18n.nav.plugins, icon: iconPath("AppsAddIn") },
        { key: "prompts", text: Theme.I18n.nav.prompts, icon: iconPath("Book") },
        { key: "sessions", text: Theme.I18n.nav.sessions, icon: iconPath("History") },
        { key: "auth", text: Theme.I18n.nav.auth, icon: iconPath("Shield") },
        { key: "usage", text: Theme.I18n.nav.usage, icon: iconPath("DataUsage") }
    ]
    readonly property var _bottomItems: [
        { key: "apps", text: Theme.I18n.nav.apps, icon: iconPath("Apps") },
        { key: "settings", text: Theme.I18n.nav.settings, icon: iconPath("Settings") }
    ]
    // 合并模型：apps 行（parent=「应用」形成分组，NavigationTree 约定）+ globals。
    readonly property var _model: _buildModel()

    // ==================== Functions ====================
    function iconPath(name) {
        return Fluent.Enums.iconPath + name + ".svg"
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

    // 选中 key → 栈槽位索引；_model 里没有的键（含 apps/settings——它们只走 Loader，
    // 不在 _model 内）返回 -1，由 selectKey 决定是否动 stack（2026-12-25 底栏弹回修复：
    // 旧兜底值 0 会把非 app 键的选择经 onCurrentIndexChanged 改写成 _model[0].key）。
    function indexForKey(key) {
        for (var i = 0; i < _model.length; ++i)
            if (_model[i].key === key) return i
        return -1
    }

    // key → 页头 {icon, title, subtitle}（variant="app" 时 title=应用名、subtitle=供应商）。
    function headerFor(key) {
        if (key.indexOf("app:") === 0) {
            var appId = key.substring(4)
            var appName = appId
            for (var i = 0; i < apps.length; ++i)
                if (apps[i].appId === appId) appName = apps[i].name
            return { icon: iconPath("AppGeneric"), title: appName,
                     subtitle: Theme.I18n.nav.providers }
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

    // key → 内容页 QML url。app:* 槽位指向 Providers 会话交付物；其余为占位页。
    function pageSourceFor(key) {
        if (key.indexOf("app:") === 0)
            return Qt.resolvedUrl("../pages/providers/ProvidersPage.qml")
        return Qt.resolvedUrl("PlaceholderPage.qml")
    }

    // 占位页文案（上游词典无「迁移中」类条目，属外壳自有文案，保持内置中文）。
    function placeholderInfo(key) {
        var texts = {
            mcp: Theme.I18n.pages.mcpPlaceholder,
            skills: Theme.I18n.pages.skillsPlaceholder,
            plugins: Theme.I18n.pages.pluginsPlaceholder,
            prompts: Theme.I18n.pages.promptsPlaceholder,
            sessions: Theme.I18n.pages.sessionsPlaceholder,
            auth: Theme.I18n.pages.authPlaceholder,
            usage: Theme.I18n.pages.usagePlaceholder,
            apps: Theme.I18n.pages.appsPlaceholder,
            settings: Theme.I18n.pages.settingsPlaceholder
        }
        return { title: headerFor(key).title, hint: texts[key] || "" }
    }

    // ==================== Public API ====================
    /// 页面 → 外壳的信号透传通道（V1.3 A 批）。SettingsPage 发 configImported，
    /// 本壳转发给根（App.qml 的同名信号）——子页与根之间没有 id 通路（Loader 内
    /// 实例对根不可见），故经壳中转；三处文件同属外壳会话归属，改动自洽。
    signal configImported(string reason)

    /// 当前 app:* 槽位变化时广播，页面据此校正自己的 currentApp。
    /// 两条出口并存：①本壳信号（同一对象树内的连接者可用）；②Theme.AppEvents
    /// 总线（跨 Loader/StackedWidget 稳定，ProvidersPage 走这条——见该文件订阅处）。
    /// 只在 key 以 app: 开头时发；全局页不需要应用维度。
    signal appSlotChanged(string key)

    function _broadcastAppSlot(key) {
        if (key.indexOf("app:") !== 0) return
        appSlotChanged(key)
        // app:<appId> → <appId>；ProvidersPage 的 currentApp 值域就是裸 appId。
        Theme.AppEvents.emit("app-slot-changed", key.substring(4))
    }

    function selectKey(key) {
        currentKey = key
        _broadcastAppSlot(key)
        // 🔴 只有 app:* 键才写 stack.currentIndex（指挥官 2026-12-25 v1205 裁定）。
        // 旧写法对全部在 _model 内的键都写 ⇒ 点全局页（sessions 等）时
        // currentIndex 被推到全局槽（如 7），而 stack.visible=false（子树不渲染），
        // 库的惰性切换在该状态下中途停住并留下两个坏状态：
        //   ① 槽 7 的 Loader 被命令式置 visible=true（打断绑定，见下）；
        //   ② _displayIndex 冻结在旧值（0）。
        // 之后切回 app:claude（currentIndex=0）时库判 `currentIndex === _displayIndex`
        // 直接早退（StackedWidgetLifecycle.js:57-60），槽 7 再也没人隐藏 ⇒ 它与
        // 槽 0 同时可见、z 相同，后建的会话占位页叠在供应商页上（v1205 实测
        // sp: 槽 0 与槽 7 双 visible=1）。真机读数坐实：ci:0;di:0 而槽 7 vis=1。
        // stack 本来就只承载 app:* 槽（visible 绑定 :477 同条件），全局页各有
        // 自己的 Loader，故不写 currentIndex 对用户零可见变化；onCurrentIndexChanged
        // 的回写（currentKey=…）只服务于「外部改索引」方向，底栏导航走的都是
        // selectKey，不受影响（bottom-nav 冒烟 36 条覆盖）。
        var idx = indexForKey(key)
        if (idx >= 0 && key.indexOf("app:") === 0) stack.currentIndex = idx
        _syncNavHighlight(key)
    }

    /// 侧栏高亮跟随 currentKey（指挥官 2026-12-26 裁定：真缺陷，对真实用户可见）。
    /// 【为什么需要它】库的高亮只有一个来源——`NavigationBar.qml:133`
    /// `selected: itemVisible && index === control.currentIndex`（底部项同理 :203），
    /// 而那个 `currentIndex` 声明在 `NavigationPanelCore.qml:15`，**库内部没有任何
    /// 一处写它**（点击路径也只发信号：`NavigationBar.qml:136` →
    /// `_onItemClicked` → `NavigationPanelCore.qml:315-329` 只 emit itemClicked，
    /// 注释明写「上层 window 接收后改 window.currentIndex」；全库唯一的赋值点是
    /// 公开方法 `setCurrentItem(key)`，:196-199）。本壳原先从不回写 ⇒ **程序化导航
    /// （托盘跳转、AppsPage 的 onAppRequested、navigatePage）一律不改高亮**，
    /// 高亮停在旧项；用户点侧栏则正常（那条路径由点击自带索引语义）。
    /// 上游同构：Sidebar.tsx:320/340/370 的高亮是 `selected` prop，纯派生自
    /// activeApp／currentView ⇒ 「程序化导航后高亮跟随」就是上游行为。
    ///
    /// 【两条入口，缺一不可】
    /// · 顶部项（_model 内的键）走 `nav.setCurrentItem(key)`（库公开方法，:196-199）——
    ///   按裁定用它而不直写 nav.currentIndex，以免打断 window→nav 的单向 binding。
    /// · 底部项（apps／settings）**不在 `_keyMap` 里**（`_rebuildRouteMap` 只用 model
    ///   建映射，NavigationPanelCore.qml:206-208），`setCurrentItem` 对它们会走
    ///   key/text 回退并在分组头/缺失时返 -1 ⇒ 底部高亮另有通道：
    ///   `updateIndicatorForBottomItem(key)`（:240-273）＋ `_currentKey`。
    ///   ⚠ 该函数把指示器移到 `model.length + bottomIndex`，属"指示器"而非
    ///     `currentIndex`；底部项的 selected 判定是
    ///     `currentIndex === _bottomPageIndexMap[item.key]`（NavigationBar.qml:203），
    ///     故底部键还需让 currentIndex 落到那个映射值。**本轮先只修顶部项**，
    ///     底部两项的行为待冒烟读数确认后再定（见 tests/smoke/smoke-nav-highlight.mjs）。
    /// 【两套选中状态必须互斥】v1209 看图发现上一轮"修了一半"：底色与指示条
    /// 各自跟随一套状态，从底部项切到顶部项时底部那套没清掉，反之亦然。行号依据：
    /// · 顶部项底色：NavigationBar.qml:133 `selected: … index === control.currentIndex`
    ///   ⇒ 只随 currentIndex。
    /// · 底部项底色：NavigationView.qml:425-434 与 NavigationBar.qml:196-205，
    ///   判据同为 `currentIndex === _bottomPageIndexMap[item.key]`。
    /// · **指示条**位置由 `_currentKey` 决定：非空时走底部路径
    ///   （NavigationPanelCore.qml:117-119 `_updateIndicatorPositionRealtime`、
    ///   :282 `_updateIndicatorWithAnimation` 早退、:334-336），为空时才按
    ///   currentIndex 算顶部位置 ⇒ `_currentKey` 实质是"底部模式开关"。
    ///   切到顶部键后它仍留着上一次底部键的值 ⇒ 指示条继续画在底部项上。
    /// ⇒ 修法就是让两套互斥：进顶部键时清 `_currentKey`；进底部键时由
    ///   `updateIndicatorForBottomItem` 内部置上它（:272），无需另写。
    /// 库自己的对称做法可佐证：NavigationWindowRouting.js:96-98 在找不到底部项时
    /// 同样把 `_currentKey` 置空。
    /// 【会不会打断绑定】不会。`_currentKey` 声明为普通可写字符串属性
    /// （NavigationPanelCore.qml:61），全库对它只有赋值语句、没有任何绑定表达式
    /// （grep `_currentKey` 的写入点：:272/:318/:336 与 routing 模块，全是命令式）。
    function _syncNavHighlight(key) {
        var idx = indexForKey(key)
        if (idx >= 0) {
            nav.setCurrentItem(key)
            // 离开底部项：清掉"底部模式"标记，否则指示条留在底部。
            nav._currentKey = ""
            return
        }
        for (var i = 0; i < _bottomItems.length; ++i) {
            if (_bottomItems[i].key !== key) continue
            // 进入底部项。⚠ v1210 看图发现这里**少了一半**：只调了指示器通道，
            // 没让 currentIndex 落到底部那一项 ⇒ 顶部底色继续亮着旧项
            // （实测 auth→settings 后 ni 仍是 8＝auth，而 settings 自己没底色）。
            //
            // 库对底部项的语义（点击路径）：`handleBottomItemClicked`
            // （NavigationWindowRouting.js:122-145）把 `window.currentIndex` 设为
            // `resolveBottomPageIndex(item, pageSources)` 的结果——底部项自己的页号
            // 语义（同文件 :64-80：键形如 page_N 取其数字，否则在 pageSources 里按
            // key 子串匹配，都失败则 -1），注释明写「只修改窗口源索引；直接写 stack
            // 会破坏其声明式绑定」。指示器侧另有等价公式：`_initIndicatorPosition`
            // （NavigationPanelCore.qml:334-336）用 `model.length + bottomIndex`。
            //
            // 本壳的底部两项不在 _model 内（:50-53），故两条库路径都用不上：
            // · `setCurrentItem` 对它们返 -1（_keyMap 只由 model 建，:206-208）；
            // · `resolveBottomPageIndex` 依赖 window._safeBottomNavigationItems 与
            //   pageSources，而本壳的 nav 是裸 NavigationView、不走 NavigationWindowCore
            //   ⇒ 那两个前置量都不存在，调它只会得 -1。**只能按同一公式自写。**
            //
            // 【写入点与绑定的关系】`currentIndex` 是普通可写属性
            // （NavigationPanelCore.qml:15），全库对它只有赋值、无绑定表达式 ⇒
            // 直写不打断 binding。写它会触发 onCurrentIndexChanged（:356-373），
            // 那里只做 currentItemChanged ＋ 排一次指示器动画，**不回发 itemClicked**
            // ⇒ 与 selectKey 之间无循环（冒烟以调用计数坐实）。
            //
            // 【为何还要补 _bottomPageIndexMap】底部 selected 的判据是
            // `currentIndex === _bottomPageIndexMap[key]`
            // （NavigationBar.qml:196-205／NavigationView.qml:425-434）。该映射在全库
            // 只有一个写入点——NavigationWindowRouting.js:105-109，属 NavigationWindowCore
            // 路径，本壳不经它 ⇒ 映射恒为空对象，任何比较都为 false。只改索引不补映射，
            // 底部照样不亮。故两处一起写。
            var targetIndex = control._model.length + i
            nav.currentIndex = targetIndex
            nav._bottomPageIndexMap = _bottomPageKeyMap()
            nav.updateIndicatorForBottomItem(key)   // 内含 _currentKey = key（:272）
            return
        }
    }

    /// 底部键 → 页号的映射，供库的底部 selected 判据使用
    /// （NavigationBar.qml:196-205 比的是 `currentIndex === _bottomPageIndexMap[key]`）。
    /// 键集与索引必须与 `_syncNavHighlight` 写 currentIndex 时用的公式一致：
    /// `_model.length ＋ 该项在 _bottomItems 中的下标`。库自己那份映射是增量维护的
    /// （NavigationWindowRouting.js:105-109 沿旧映射加一项），我方整体重建即可——
    /// 本壳的底部集合是静态常量（:50-53），不存在增量场景。
    function _bottomPageKeyMap() {
        var map = ({})
        for (var i = 0; i < _bottomItems.length; ++i) {
            var k = _bottomItems[i].key
            if (k) map[k] = _model.length + i
        }
        return map
    }

    /// 宿主 route-smoke 断言用：读 StackedWidget 的可见性真值。
    /// 注：rust-host/main.rs 已查明 prism 有 `property_bool`（rootqml.rs:229），
    /// 该路径直接读 stack 的 visible，不走本函数；保留本函数无害（探针可用）。
    /// （可见性条件即 stack 上的 `indexOf("app:") === 0`——stack 只承载 app:* 槽位。）
    function stackVisible() { return stack.visible }

    /// 布局取证用只读快照（2026-12-25「内容下沉约 480px」查因，指挥官派单 §8.2）。
    /// 返回普通 JS 对象，字段全为数值，宿主可逐字段读：
    ///   windowH / columnY / columnH —— 右列 ColumnLayout 的几何
    ///   headerH                      —— 页头高度
    ///   activeLoaderY / H            —— **当前可见**那一页 Loader 的 y 与高度
    ///   hiddenShareSum               —— 其余（不可见）Loader 的高度之和；
    ///                                  >0 即证明空槽仍在参与布局分配
    ///   firstContentY                —— 当前页内容起点距窗口顶的距离
    /// 【为什么要有它】宿主侧只有 find_child_by_name + property_* 两条通道，
    /// QmlObject 又无 parent 访问 ⇒ 无法从子项上溯父级自行算布局；把「谁在位、
    /// 占多少」在 QML 侧算好再暴露是唯一可行的取证口。只读，不改任何视觉属性。
    function layoutDiagnostics() {
        var loaders = [settingsLoader, mcpLoader, promptsLoader, usageLoader,
                       skillsLoader, pluginsLoader, sessionsLoader,
                       appsLoader, authLoader]
        var out = {
            windowH: control.height,
            // C4/C5 用：本根与其父（FramelessWindowCore 的 contentArea）的尺寸差。
            // parent 在 QML 里是 contentArea（AppShellWindow 把 AppShell 作为
            // FramelessWindowCore 的 default property 子项 ⇒ 其 parent 即 contentArea）。
            parentH: control.parent ? control.parent.height : -1,
            parentW: control.parent ? control.parent.width : -1,
            ownY: control.y,
            ownX: control.x,
            columnY: contentColumn.y,
            columnH: contentColumn.height,
            headerH: pageHeader.height,
            activeLoaderY: -1, activeLoaderH: -1,
            hiddenShareSum: 0, firstContentY: -1
        }
        for (var i = 0; i < loaders.length; ++i) {
            var l = loaders[i]
            if (!l) continue
            if (l.visible) {
                out.activeLoaderY = l.y
                out.activeLoaderH = l.height
                var inner = l.item
                out.firstContentY = (inner && inner.children.length > 0)
                    ? (l.y + inner.children[0].y) : l.y
            } else {
                out.hiddenShareSum += l.height
            }
        }
        // 把结果同时写进诊断载体的 objectName：宿主只有 find_child_by_name ＋
        // property_string 两条通道（QmlObject 无 parent 访问），objectName 是唯一
        // 能把任意计算结果递出去的载体。**不占用 appShellStack 这个名字**——
        // rust-host/main.rs:1221 按精确名 "appShellStack" 查它，改名会让那条
        // stack-visibility 断言取不到句柄。格式 geo=<字段>:<值>;… 便于解析。
        var geo = "geo="
            + "w:" + Math.round(out.windowH)
            + ";cy:" + Math.round(out.columnY)
            + ";ch:" + Math.round(out.columnH)
            + ";hh:" + Math.round(out.headerH)
            + ";ay:" + Math.round(out.activeLoaderY)
            + ";ah:" + Math.round(out.activeLoaderH)
            + ";hs:" + Math.round(out.hiddenShareSum)
            + ";fy:" + Math.round(out.firstContentY)
            // C4/C5：本根相对父容器（contentArea）的偏移与父容器尺寸。
            // py>0 或 ph 明显小于 w ⇒ 中间层吃掉了空间（顶部空白的候选成因之一）。
            + ";px:" + Math.round(out.ownX)
            + ";py:" + Math.round(out.ownY)
            + ";pw:" + Math.round(out.parentW)
            + ";ph:" + Math.round(out.parentH)
            // 分叉取证三件套（2026-12-25 app-claude 截图派单）：库的渲染键是
            // `_displayIndex` 而非 `currentIndex`（StackedSourcePages.qml:157
            // `visible: index === _displayIndex`）。二者不等 ⇒ 页头与内容必然不一致。
            // ci＝currentIndex、di＝_displayIndex、dk＝当前可见那槽的 key。
            + ";ci:" + stack.currentIndex
            + ";di:" + stack._displayIndex
            // sv＝stack.visible。分叉机制的判定项：本 stack 的 visible 只在
            // currentKey 以 app: 开头时为真（:477），故停在任一全局页期间 stack
            // 整棵子树不渲染 ⇒ 惰性切换（HelperLoader.onLoaded →
            // flushPendingLazySwitch）没有机会跑完，_displayIndex 会冻结在旧值。
            + ";sv:" + (stack.visible ? 1 : 0)
            + ";dk:" + (stack._displayIndex >= 0 && stack._displayIndex < control._model.length
                        ? control._model[stack._displayIndex].key : "-")
            // 渲染取证四件套（2026-12-25 v1203「索引已对齐但内容区全白」派单）：
            // 针对 stack 当前渲染槽（_displayIndex）读**它的 Loader 与页面本体**，
            // 判定空白到底卡在哪一层。全部只读，不改任何视觉属性。
            //   lp＝_loaders[di] 存在？ lr＝其 status（Qt Loader：Null=0 Ready=2
            //        Loading=1 Error=3） li＝loader.item 存在？
            //   lo＝item.opacity lv2＝item.visible lw/lh＝item 宽高
            //   po＝ProvidersPage 根（item 本身即页面根）opacity——与 lo 同源，
            //        分开列是为了肉眼核对「item 存在但 opacity=0」这一形态。
            // 判读表（指挥官 2026-12-25 深夜裁决用）：
            //   lr≠2 ⇒ 目标 Loader 未就绪，问题在惰性管线，与本壳重同步无关；
            //   lr=2 且 lo=0 ⇒ opacity 卡 0（裸重放动画被打断的形态）；
            //   lr=2 且 lo=1 且 lw/lh>0 ⇒ 内容在画，空的是页面自身数据态。
            var di = stack._displayIndex
            var diagLoader = (di >= 0 && stack._loaders && di < stack._loaders.length)
                    ? stack._loaders[di] : null
            var diagItem = (diagLoader && diagLoader.item) ? diagLoader.item : null
            out.renderProbe = {
                lp: diagLoader ? 1 : 0,
                lr: diagLoader ? diagLoader.status : -1,
                li: diagItem ? 1 : 0,
                lo: diagItem ? diagItem.opacity : -1,
                lv2: diagItem ? (diagItem.visible ? 1 : 0) : -1,
                lw: diagItem ? diagItem.width : -1,
                lh: diagItem ? diagItem.height : -1,
                po: diagItem ? diagItem.opacity : -1
            }
            geo = geo
                + ";lp:" + out.renderProbe.lp
                + ";lr:" + out.renderProbe.lr
                + ";li:" + out.renderProbe.li
                + ";lo:" + out.renderProbe.lo
                + ";lv2:" + out.renderProbe.lv2
                + ";lw:" + Math.round(out.renderProbe.lw)
                + ";lh:" + Math.round(out.renderProbe.lh)
                + ";po:" + out.renderProbe.po
            // ca＝当前渲染槽那一份 ProvidersPage 实例自报的 currentApp，sa＝它收到的
            // slotAppId。两者相等即「页头与页内 tab 一致」的直接判据——比看截图可靠。
            // 只读，不改任何视觉属性。
            var diagCurApp = (diagItem && diagItem.currentApp !== undefined)
                    ? String(diagItem.currentApp) : "-"
            var diagSlotId = (diagItem && diagItem.slotAppId !== undefined)
                    ? String(diagItem.slotAppId) : "-"
            // tc／tb：AppTabBar 的选中索引与其指示器实际横坐标。
            // 为什么要两个：SegmentedControl 把「选中」与「高亮画在哪」分开——
            //   currentIndex（SegmentedControl.qml:18）由宿主回写；
            //   高亮位置另经 onCurrentIndexChanged → slideSyncTimer.schedule(true)
            //   （:124-127）→ _updateSlidePosition（:68-81）用 navIndicator
            //   **动画**滑到目标位。⇒ tc 对而截图错位＝动画未走完，不是状态错。
            // AppTabBar 未给 SegmentedControl 设 objectName，故这里按类型名扫当前页
            // 的直接子项找它；找不到就报 -1，不猜。
            var diagTc = -1
            var diagTb = -1
            // 递归扫两层找 SegmentedControl：AppTabBar 嵌在页面根下的布局容器里，
            // 未必是直接子项。找到即读，找不到保持 -1（并在 kc 里留下结构线索）。
            function _findSegmented(node, depth) {
                if (!node || depth > 5) return null
                for (var k = 0; k < node.children.length; ++k) {
                    var kid = node.children[k]
                    if (!kid) continue
                    var cls = String(kid).split("(")[0].split(".").pop()
                    if (cls.indexOf("SegmentedControl") >= 0) return kid
                    // AppTabBar 自己也是候选：它继承 SegmentedControl，类名字符串里
                    // 写的是 AppTabBar_QMLTYPE_nnn，用 indexOf 匹配不到 ⇒ 按属性判定。
                    if (cls.indexOf("AppTabBar") >= 0
                            && kid.currentIndex !== undefined
                            && kid._slideX !== undefined) return kid
                    var found = _findSegmented(kid, depth + 1)
                    if (found) return found
                }
                return null
            }
            if (diagItem) {
                var seg = _findSegmented(diagItem, 0)
                if (seg) {
                    diagTc = seg.currentIndex
                    diagTb = Math.round(seg._slideX)
                }
                var kidNames = []
                for (var ch = 0; ch < diagItem.children.length; ++ch) {
                    var c0 = diagItem.children[ch]
                    kidNames.push(c0 ? String(c0).split("(")[0].split(".").pop() : "null")
                }
                out.tabChildKinds = kidNames.join(",")
            }
            geo = geo + ";ca:" + diagCurApp + ";sa:" + diagSlotId
            // ni／nk：侧栏当前选中的索引与键（高亮是否跟随 currentKey 的直接判据）。
            // NavigationPanelCore.currentIndex 是公开属性（:15），currentKey 是
            // 只读派生属性（:93 keyForPage(_safeModel, currentIndex)）。
            var diagNi = -2
            var diagNk = "-"
            try {
                diagNi = nav.currentIndex
                diagNk = nav.currentKey  // qmscope-exempt（读的是 nav 自己的 currentKey，NavigationPanelCore.qml:93；与根的同名属性无关，静态不可判跨对象成员）
            } catch (diagErr) { diagNi = -3 }
            geo = geo + ";tc:" + diagTc + ";tb:" + diagTb
                     + ";ni:" + diagNi + ";nk:" + diagNk
            // nb／nck：底部选中状态两件套。「指示条在哪」由 _currentKey 决定
            // （NavigationPanelCore.qml:117-119/282/334-336），「底部哪一项亮底色」
            // 由 currentIndex 与 _bottomPageIndexMap 比对决定。两者都读出来才能
            // 判定 v1209 那种"一半在一半在"的形态。
            var diagNb = "-"
            try { diagNb = String(nav._currentKey) } catch (diagErrNb) { diagNb = "?" }
            geo = geo + ";nb:" + diagNb
            // 页头取证（v1211 派单：hh:0 查因）——全部只读。
            // ih＝pageHeader 的 implicitHeight、ih2＝其 height；
            // tw＝titleArea 宽、tx1/tx2＝标题与副标题两个 Label 的 x。
            // 判据：ih==0 而 ih2==0 ⇒ 坐实"ColumnLayout 看 implicitHeight、
            // Rectangle 默认 0 ⇒ 页头被压成 0 高"；tx 远离 leftMargin ⇒ 分散属实。
            // titleArea 是组件内部 id，壳够不着 ⇒ 组件自带只读函数把几何递出来。
            geo = geo + ";hdr:" + pageHeader.diagGeometry()
            // §11 D3「各页顶部大片空白」取证（只量不改）：内容区可见页的
            // 根布局首个子项 y（cy0）＝该页自己吃掉的顶部空间；与页头高（hh）、
            // 页头底边（hy+h）合起来就是三层构成。
            var visLoader = null
            for (var vi = 0; vi < loaders.length; ++vi) {
                if (loaders[vi] && loaders[vi].visible) { visLoader = loaders[vi]; break }
            }
            // ⚠ 第一版直接扫 item.children 的首个可见子项得到 -1：各页根容器
            //   的结构不一（有的首层是布局壳、内容在更深处）。改为**深度优先求
            //   最小绝对 y**：沿 children 下钻，把每个可见且有高度的节点按
            //   「父的绝对 y ＋ 自己的 y」折算后取最小 ⇒ 得到的就是用户看到的
            //   第一行像素位置，正是 §11 D3 要量的量。
            function _minAbsY(node, parentY, depth) {
                if (!node || depth > 6) return -1
                var best = -1
                var kids = node.children || []
                for (var i = 0; i < kids.length; ++i) {
                    var k = kids[i]
                    if (!k || !k.visible || k.height <= 0) continue
                    var abs = parentY + k.y
                    if (best < 0 || abs < best) best = abs
                    var deeper = _minAbsY(k, abs, depth + 1)
                    if (deeper >= 0 && (best < 0 || deeper < best)) best = deeper
                }
                return best
            }
            var cy0 = -1
            if (visLoader && visLoader.item) {
                cy0 = Math.round(_minAbsY(visLoader.item,
                                          visLoader.y + (visLoader.item.y || 0), 0))
            }
            geo = geo + ";cy0:" + cy0
            // ---- v1212 问 1 取证：工具栏按钮里的图标为何看不见 ----
            // 读 buttonContentIcon（库 ButtonContent.qml:239 给的 objectName）的
            // 实态：visible/opacity/color/source/尺寸 ＋ 按钮自身的底色与文字色。
            // 判据：icon 存在且 source 非空但 color 与按钮底色接近 ⇒ "画了看不见"；
            //       icon 不存在或可见为假 ⇒ "根本没画"。
            // 只问**当前页**那颗按钮：mcp 页问 btnMcpAdd、app:* 页问 btnProvAdd。
            // （首版两颗都问，于是当页那颗明明在子树里、另一颗却报 not-found，
            //   读数看着像"没找到"，实际是问错了对象。）
            var probeName = (currentKey === "mcp") ? "btnMcpAdd" : "btnProvAdd"
            geo = geo + ";btn:" + _btnProbe(probeName)
            // ---- v1212 问 3 取证：侧栏内那块 40×40 空白是谁 ----
            geo = geo + ";navkids:" + _navVisibleKids(nav)
                     + ";kc:" + (out.tabChildKinds || "-")
            // 「内容区谁在画」取证（指挥官 2026-12-25 A/B 裁定后派单）。
            // B 树实测：ci/di/dk 全对齐、lr:1，画面仍是会话占位页 ⇒ 画它的
            // 未必是 stack 的那一页。两段都是纯只读遍历。
            // ① 本根直接子项中「可见且非零尺寸」者清单（找 stack/九 Loader 之外的可见者）。
            var vvParts = []
            for (var c = 0; c < control.children.length; ++c) {
                var child = control.children[c]
                if (!child || !child.visible) continue
                if (child.width <= 0 || child.height <= 0) continue
                var nm = child.objectName && child.objectName.length > 0
                        ? child.objectName : String(child).split("(")[0]
                vvParts.push(c + "." + nm + "@"
                             + Math.round(child.x) + "," + Math.round(child.y)
                             + " " + Math.round(child.width) + "x"
                             + Math.round(child.height))
            }
            // ② stack 各页槽位状态清单（确认 di 槽画的是什么、有没有第二个可见槽）。
            var spParts = []
            var slotLoaders = stack._loaders || []
            for (var t = 0; t < slotLoaders.length; ++t) {
                var sl = slotLoaders[t]
                var it = (sl && sl.item) ? sl.item : null
                var slotKey = (t >= 0 && t < control._model.length)
                        ? control._model[t].key : "?"
                spParts.push(t + "|"
                             + (it ? String(it).split("(")[0] : "-") + "|"
                             + slotKey + "|"
                             + (it ? Math.round(it.z) : -1) + "|"
                             + (it ? it.opacity : -1) + "|"
                             + (sl ? (sl.visible ? 1 : 0) : -1) + "|"
                             + Math.round(it ? it.width : -1) + "x"
                             + Math.round(it ? it.height : -1))
            }
            geo = geo + ";vv:" + vvParts.join("|")
                     + ";sp:" + spParts.join("|")
            geometryProbe.objectName = geo
        return out
    }

    /// 按钮图标取证（v1212 问 1）：在给定容器里按 objectName 找按钮，再往子树里
    /// 找名为 buttonContentIcon 的 Icon 实例，回报它与按钮的可见性/颜色/几何。
    /// 纯只读；找不到就回 "n/a" 让判读一眼看出没找到，不猜。
    function _findByName(node, name, depth) {
        // 深度上限 10：按钮本体在页面子树的第 2-3 层，其内部的 ButtonContent 还要
        // 再往下几层（首版取 6，导致"清单里明明有 btnMcpAdd 却报 not-found"）。
        if (!node || depth > 10) return null
        if (node.objectName === name) return node
        var kids = node.children || []
        for (var i = 0; i < kids.length; ++i) {
            var found = _findByName(kids[i], name, depth + 1)
            if (found) return found
        }
        return null
    }

    function _btnProbe(btnObjName) {
        // 按**当前键**决定去哪找这个按钮：mcp 在 mcpLoader 里，app:* 在 stack 槽里。
        // （首版按 containerId 字符串分派，而调用方传的是按钮名 ⇒ 永远落进 else
        //   分支，app 页那次还因为 stack._loaders[idx].item 未就绪报 no-item。）
        var rootItem = null
        if (currentKey === "mcp") rootItem = mcpLoader.item
        else {
            var idx = indexForKey(currentKey)
            if (idx >= 0 && stack._loaders && idx < stack._loaders.length
                    && stack._loaders[idx])
                rootItem = stack._loaders[idx].item
        }
        if (!rootItem) return btnObjName + "=no-item(key=" + currentKey + ")"
        var btn = _findByName(rootItem, btnObjName, 0)
        if (!btn) {
            // 找不到时把子树里的 objectName 与类名倒出来，免得靠猜。
            var names = []
            ;(function collect(n, d) {
                if (!n || d > 3 || names.length > 24) return
                var kids = n.children || []
                for (var i = 0; i < kids.length; ++i) {
                    var k = kids[i]
                    if (!k) continue
                    var nm = (k.objectName && k.objectName.length > 0)
                            ? k.objectName : String(k).split("(")[0].split(".").pop()
                    names.push("d" + d + ":" + nm)
                    collect(k, d + 1)
                }
            })(rootItem, 0)
            var dumpTxt = names.join(",")
            if (dumpTxt.length > 260) dumpTxt = dumpTxt.slice(0, 260) + "…"
            return btnObjName + "=not-found children=[" + dumpTxt + "]"
        }
        var ic = _findByName(btn, "buttonContentIcon", 0)
        var out = btnObjName
            + ":vis=" + (btn.visible ? 1 : 0)
            + ",en=" + (btn.enabled ? 1 : 0)
            + ",bg=" + String(btn.color)
            + ",fg=" + String(btn.textColor !== undefined ? btn.textColor : "?")
        if (!ic) return out + ",icon=absent"
        out += ",icVis=" + (ic.visible ? 1 : 0)
             + ",icOp=" + (ic.opacity !== undefined ? ic.opacity.toFixed(2) : "?")
             + ",icColor=" + String(ic.color)
             + ",icSize=" + Math.round(ic.width) + "x" + Math.round(ic.height)
             + ",src=" + String(ic.source).slice(-40)
        return out
    }
    /// 侧栏内可见子项清单（v1212 问 3）：深度最多 3 层，格式同 vv
    /// （objectName 或类名 @ x,y 宽×高），用 "|" 分隔。用来指认左上角那块空白。
    function _navVisibleKids(node) {
        var parts = []
        function walk(n, depth) {
            if (!n || depth > 3) return
            var kids = n.children || []
            for (var i = 0; i < kids.length; ++i) {
                var k = kids[i]
                if (!k) continue
                if (k.visible && k.width > 0 && k.height > 0) {
                    var nm = (k.objectName && k.objectName.length > 0)
                            ? k.objectName : String(k).split("(")[0].split(".").pop()
                    parts.push("d" + depth + "." + nm + "@"
                               + Math.round(k.x) + "," + Math.round(k.y) + " "
                               + Math.round(k.width) + "x" + Math.round(k.height))
                }
                walk(k, depth + 1)
            }
        }
        walk(node, 0)
        return parts.join("|")
    }

    /// layoutDiagnostics() 的结果载体（只为把字符串递给宿主）。
    /// QtObject ＋ 固定 objectName，宿主据此定位；无视觉影响。
    QtObject {
        id: geometryProbe
        objectName: "layoutProbe"
    }

    // ==================== Content 内容 ====================
    RowLayout {
        anchors.fill: parent
        spacing: 0

        // ---- 侧栏：裁剪外框 + 宽度动画（照抄 NavigationPanelShowcase 的壳模式）----
        Rectangle {
            id: sidebarFrame
            objectName: "appShellSidebar"
            Layout.fillHeight: true
            // 布局托管宽度用 Layout.preferredWidth（layout-positioning 告警的正确写法）；
            // Behavior on width 仍负责折叠动画。
            Layout.preferredWidth: nav.isExpanded ? Theme.Constants.sidebarExpandedWidth
                                                  : Theme.Constants.sidebarCompactWidth
            color: Fluent.Enums.surfaceColor
            clip: true

            Behavior on width {
                NumberAnimation {
                    duration: Fluent.Enums.duration.medium
                    easing.type: Easing.OutCubic
                }
            }

            Fluent.NavigationView {
                id: nav
                objectName: "appShellNav"
                // left/compact 模式禁止绑定到外框宽：面板保持设计宽度、由外框揭示（showcase 同法）。
                width: Theme.Constants.sidebarExpandedWidth
                height: parent.height
                showReturnButton: false
                titleBarHeight: 0 // 页面内无窗口标题栏，不预留高度（showcase 同法）
                paneDisplayMode: Fluent.Enums.navigation.pane_unspecified
                isExpanded: true
                model: control._model
                bottomItems: control._bottomItems
                backgroundColor: Fluent.Enums.transparent

                onItemClicked: function (index) {
                    if (index >= 0 && index < control._model.length)
                        control.selectKey(control._model[index].key)
                }
                onBottomItemClicked: function (index) {
                    if (index >= 0 && index < control._bottomItems.length)
                        control.selectKey(control._bottomItems[index].key)
                }
            }
        }

        // ---- 右列：页头 + 内容栈 ----
        // id 仅供 layoutDiagnostics() 读取几何（宿主断言用），不改任何视觉属性。
        ColumnLayout {
            id: contentColumn
            objectName: "appShellContentColumn"   // 供宿主 layoutDiagnostics 取证（与 sidebar/stack 同款做法）
            Layout.fillWidth: true
            Layout.fillHeight: true
            spacing: 0

            AppPageHeader {
                id: pageHeader
                Layout.fillWidth: true
                icon: control.headerFor(control.currentKey).icon
                title: control.headerFor(control.currentKey).title
                subtitle: control.headerFor(control.currentKey).subtitle
            }

            // ---- 设置页：真实 SettingsPage（Phase 3 首批迁移；内含外观区）----
            Loader {
                id: settingsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "settings"
                                 ? settingsPageComponent : null
            }
            Component {
                id: settingsPageComponent
                PagesSettings.SettingsPage {
                    onConfigImported: function (reason) {
                        control.configImported(reason)
                    }
                }
            }

            // ---- MCP 页：真实 McpPage（Phase 3B）----
            Loader {
                id: mcpLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "mcp"
                                 ? mcpPageComponent : null
            }
            Component {
                id: mcpPageComponent
                PagesMCP.McpPage {}
            }

            // ---- Prompts 页：真实 PromptsPage（模块 PagesPrompts 已就位）----
            Loader {
                id: promptsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "prompts"
                                 ? promptsPageComponent : null
            }
            Component {
                id: promptsPageComponent
                PagesPrompts.PromptsPage {}
            }

            // ---- Usage 页：模块 qmldir 已就位，与其它页同款 sourceComponent 模式。----
            Loader {
                id: usageLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "usage"
                                 ? usagePageComponent : null
            }
            Component {
                id: usagePageComponent
                PagesUsage.UsagePage {}
            }

            // ---- Skills 页：真实 SkillsPage（Phase 3C）----
            Loader {
                id: skillsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "skills"
                                 ? skillsPageComponent : null
            }
            Component {
                id: skillsPageComponent
                PagesSkills.SkillsPage {}
            }

            // ---- Plugins / Sessions 页：真实实现（模块 qmldir 已就位）----
            Loader {
                id: pluginsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "plugins"
                                 ? pluginsPageComponent : null
            }
            Component {
                id: pluginsPageComponent
                PagesPlugins.PluginsPage {}
            }

            Loader {
                id: sessionsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "sessions"
                                 ? sessionsPageComponent : null
            }
            Component {
                id: sessionsPageComponent
                PagesSessions.SessionsPage {}
            }

            // ---- Apps 页：真实 AppsPage；卡片点击 appRequested → 切到该应用的
            //      供应商槽位（stack 的 app:* 行，即 ProvidersPage）。----
            Loader {
                id: appsLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "apps"
                                 ? appsPageComponent : null
            }
            Component {
                id: appsPageComponent
                PagesApps.AppsPage {
                    onAppRequested: function (appId) {
                        control.selectKey("app:" + appId)
                    }
                }
            }

            // ---- Auth 页：真实 AuthPage（最后一个占位被替换）----
            Loader {
                id: authLoader
                Layout.fillWidth: true
                Layout.fillHeight: true
                // 空槽不占布局：sourceComponent 为 null 时 Loader 仍可见，
                // 会继续参与 ColumnLayout 的高度分配，十个 fillHeight 项平分剩余高度，
                // 当前页只拿到一小份（2026-12-25 ui-verify 实测缺陷 B）。
                visible: sourceComponent !== null
                sourceComponent: control.currentKey === "auth"
                                 ? authPageComponent : null
            }
            Component {
                id: authPageComponent
                PagesAuth.AuthPage {}
            }

            Fluent.StackedWidget {
                id: stack
                objectName: "appShellStack"
                Layout.fillWidth: true
                Layout.fillHeight: true
                // stack 只承载 app:* 槽位的真实页（pageSourceFor :106-110：app:* →
                // ProvidersPage，其余 → PlaceholderPage）。早期全局页还靠 stack 占位时
                // 条件是「非 app:* 才显示」；九页各自有了真实 Loader 之后没改回来 ⇒
                // 全局页底部叠出「XX 迁移中」（缺陷 A）、app:* 页 ProvidersPage 永不可见
                // （缺陷 B 的内容区全空）。2026-12-25 指挥官裁决改回 === 0。
                visible: control.currentKey.indexOf("app:") === 0
                enabled: visible
                lazyLoading: true
                lazyLoadingStyle: Fluent.Enums.lazyLoadingStyle.style_ring
                animationType: Fluent.Enums.animation.opacity

                // pageSources/pageProperties 是 StackedWidget 自带属性，直接赋值。

                onCurrentIndexChanged: {
                    if (currentIndex < 0 || currentIndex >= control._model.length) return
                    var key = control._model[currentIndex].key
                    if (key !== control.currentKey) {
                        control.currentKey = key
                        control._broadcastAppSlot(key)
                    }
                }

                Component.onCompleted: {
                    var sources = []
                    var properties = []
                    for (var i = 0; i < control._model.length; ++i) {
                        var key = control._model[i].key
                        sources.push(control.pageSourceFor(key))
                        var info = control.placeholderInfo(key)
                        // ⚠ 不要往 pageProperties 里加自定义键：试过塞 appKey，
                        // v1310 真机实测 apps 页判 ERROR——PlaceholderPage 只声明了
                        // icon/title/hint 三个属性，多出来的键触发
                        // `Cannot assign to non-existent property`。槽位→页面的通知
                        // 一律走 Theme.AppEvents 总线（见 _broadcastAppSlot），页面
                        // 订阅即可，不需要页面预先声明属性。
                        //
                        // 🔴 slotAppId 是唯一经授权的例外（指挥官 2026-12-25 深夜裁定），
                        // 且**只给 app:* 槽加**——占位页那条路径不认这个键（上面那条
                        // 教训仍然有效：setSource(url, props) 会把每个键写进 item，
                        // 目标没声明就报 Cannot assign to non-existent property）。
                        // 为什么需要它：广播发的是裸 appId、不带槽位信息 ⇒ **多实例并存时**
                        // 每次广播会把所有存活实例的 currentApp 一起改成同一个值，页内
                        // tab 高亮与页头对不上（v1206 实测形态：页头 Claude、tab 高亮
                        // Gemini）。传 slotAppId 让每个实例只认自己那份。
                        // ⚠ 现状（2026-12-26）：stack 为惰性（eager 已撤回——它追的是
                        // 宿主 pump 假象，v1208 ab-lazy 对照坐实）。本键现在有**两个**作用：
                        // ① 多实例并存时防串台（当前单实例，此项影响为零）；
                        // ② **首次进入某槽时初始化该页 currentApp 的唯一来源**——
                        //    惰性下页面晚于广播创建，那条 app-slot-changed 已错过，
                        //    ProvidersPage 的 Component.onCompleted 靠本键自校正
                        //    （否则第一次打开 Codex／Gemini 看到的是 Claude 的数据）。
                        // ⇒ 删除条件不再是"确认永远单实例"，而是"另有首帧初始化通道"。
                        // 🔴 两类键严格分流，互不越界（judge (b) 由 0→6 的成因修正）：
                        //   · icon/title/hint —— **只给占位页槽**。这三个属性只有
                        //     PlaceholderPage 声明了（PlaceholderPage.qml:14-16），
                        //     app:* 槽的目标是 ProvidersPage，没声明 ⇒ setSource(url,props)
                        //     逐键写 item 时报 `Cannot assign to non-existent property`
                        //     （实测 StackedWidget.qml:159 各 2 条、共 6 条 WARN）。
                        //     :820-822 那段注释早就写明这条教训，本处却把三键给了全部槽。
                        //   · slotAppId —— **只给 app:* 槽**（ProvidersPage 声明了它，
                        //     ProvidersPage.qml:22-24；占位页没有 ⇒ 给它反而会报同类错）。
                        var isAppSlot = key.indexOf("app:") === 0
                        var props = ({})
                        if (isAppSlot) props["slotAppId"] = key.substring(4)
                        else {
                            props["icon"] = ""
                            props["title"] = info.title
                            props["hint"] = info.hint
                        }
                        properties.push(props)
                    }
                    pageSources = sources
                    pageProperties = properties
                    control.selectKey(control.currentKey !== ""
                                      ? control.currentKey
                                      : control._model[0].key)
                }
            }
        }
    }

    Component.onCompleted: {
        if (currentKey === "" && _model.length > 0)
            currentKey = _model[0].key
    }
}