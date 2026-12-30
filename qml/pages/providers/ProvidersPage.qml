import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock
import PrismQML as Fluent

// Providers 管理页。对照上游 src/components/providers/（ProviderList + ProviderCard
// + Add/EditProviderDialog）的最小可运行子集：应用 tab、列表、切换、排序、增删改、
// 导入默认配置。数据全部经 Api.invoke；无 backend 上下文时走 mock.js fixtures。
//
// 挂载假设（需外壳会话确认）：qml/App.qml 用
//   ProvidersPage { anchors.fill: parent }
// 直接实例化本文件；页面自带标题区，不依赖外部页头。i18n 假设：内置中文文案
// （取自 shared/locales/zh.json 的 provider/providerCard/common 键值），不接外部翻译函数。
Item {
    id: page

    property string currentApp: "claude"
    // 本实例所属的槽位 appId（由 AppShell 经 pageProperties 注入，只有 app:* 槽会带）。
    // 空＝未指定（mock／单独加载本页的冒烟）⇒ app-slot-changed 过滤放行，保持原行为。
    property string slotAppId: ""
    property var providers: []          // 已按 sortIndex 排序的 Provider 数组
    property string currentId: ""       // get_current_provider 返回值
    property string loadError: ""
    property bool loading: false
    property string importResult: ""    // 导入默认配置的结果提示
    // 取证入口（2026-12-28 UI 缺陷单）：壳 proxySetProperty 赋非空串即打开新增
    // 表单对话框（route-smoke/snap-seq 下无点击通道，对话框像素取证用）。
    // 正常用户路径不受影响；宿主探针读完可复位。
    property string probeOpenForm: ""
    onProbeOpenFormChanged: {
        if (probeOpenForm !== "") {
            formDialog.openFor(null, page.currentApp)
            probeOpenForm = ""
        }
    }
    // 库里读不出来的条目（UnreadableEntry {id,name,error}）：不在 providers 里，只能删除
    property var unreadable: []
    // V1.3 H 批引入：设为默认模型的成功/失败提示（照本页既有 Toast 惯例，
    // 与 sessions/mcp/skills 页同款 Components.Toast {}）
    readonly property var _notify: Components.Toast {}

    readonly property var appItems: [
        { key: "claude", text: "Claude" },
        { key: "codex", text: "Codex" },
        { key: "gemini", text: "Gemini" },
        // kimi 是 additive 应用（shared/catalog/appSpecs.json APP_SPECS.kimi.additive）：
        // 上游 App.tsx:1744-1753 —— kimi/copilot/qoder 的「切换」实为 addToLiveConfig
        // （只写 live 配置不改默认），additive 应用另有「移出配置」。
        { key: "kimi", text: "Kimi" }
    ]

    // 上游 additive 值域（appSpecs.ts additive:true）：切换＝add_provider_to_live_config、
    // 卡片显示「启用」＋「移出配置」。侧栏已扩全 19 应用，不再只限旧三 tab 子集。
    readonly property var additiveApps: ["opencode", "openclaw", "hermes", "pi", "mcode",
                                         "kimi", "dsh", "omp", "copilot", "workbuddy",
                                         "codebuddy", "zcode", "qoder"]

    readonly property bool isAdditiveApp: additiveApps.indexOf(currentApp) >= 0

    function isAdditiveAppFor(app) { return additiveApps.indexOf(app) >= 0 }

    // 各 app 的 live 成员查询命令——全部照抄上游 ProviderList.tsx:225-249 isInConfig
    // 的分支，不新增任何上游没有的命令名。四条均已在 backend 注册
    // （host/mod.rs:601/623/655/672 reg_sync!，无参数 → Vec<String>）。
    // kimi/qoder/dsh/mcode/codebuddy/copilot/workbuddy 走 provider.meta.liveConfigManaged
    // （同 switch 的前半段），不需要命令。
    function liveIdsCommand(app) {
        if (app === "hermes") return "get_hermes_live_provider_ids";
        if (app === "openclaw") return "get_openclaw_live_provider_ids";
        if (app === "opencode") return "get_opencode_live_provider_ids";
        if (app === "zcode") return "get_zcode_live_provider_ids";
        return "";   // 其余 app（含 kimi）：用 meta.liveConfigManaged 或无判定
    }

    // 该供应商是否已在其 live 配置里（逐支对齐上游 isInConfig）
    function isInLiveConfig(provider) {
        if (provider === undefined || provider === null) return false;
        var meta = provider.meta;
        if (liveIdsCommand(currentApp) === "") {
            // 上游 switch 前半段：kimi/qoder/dsh/mcode/codebuddy/copilot/workbuddy
            //   return provider.meta?.liveConfigManaged === true;
            // None（旧数据/未知）与 Some(false) 都不算已加入。
            return meta !== undefined && meta !== null
                   && meta.liveConfigManaged === true;
        }
        // 上游 switch 后半段：xxxLiveIds?.includes(provider.id) ?? false
        // —— ids 读不到（null）时同样返回 false。
        if (liveProviderIds === null) return false;
        return liveProviderIds.indexOf(provider.id) >= 0;
    }

    // settingsConfig 里 base url 的常见键，跨三种应用；仅用于卡片摘要展示
    readonly property var baseUrlKeys: [
        "ANTHROPIC_BASE_URL", "base_url", "GOOGLE_GEMINI_BASE_URL"
    ]

    // ConfirmDialog 只回信号不带数据，用它暂存删除目标 id
    property string _pendingDeleteId: ""
    // additive 应用的 live 配置成员 id 列表（仅当该 app 有对应的
    // get_<app>_live_provider_ids 上游命令时才去取；失败/无命令为 null → 不按已添加画）
    property var liveProviderIds: null
    // V1.3 H 批：OpenCode 顶层默认模型原文 "<providerId>/<model>"（空串=没写/非
    // opencode tab）。只在 currentApp==="opencode" 时可能有值。
    property string opencodeDefaultModel: ""
    property bool opencodeDefaultLoaded: false   // 本 tab 是否已完成一次读取

    // 默认模型属于哪张卡＋模型名（上游 ProviderList.tsx:419-427 defaultPrimary
    // 按第一个 "/" 切分；slash<=0 时不显示芯片）。
    readonly property var opencodeDefaultCard: {
        if (currentApp !== "opencode" || !opencodeDefaultLoaded) return null;
        var slash = opencodeDefaultModel.indexOf("/");
        if (slash <= 0) return null;
        return { providerId: opencodeDefaultModel.slice(0, slash),
                 model: opencodeDefaultModel.slice(slash + 1) };
    }

    Component.onCompleted: {
        // 🔴 首帧自校正：惰性模式下本实例是**晚于**壳那次 app-slot-changed 广播才
        // 创建的（Loader asynchronous ＋ 订阅在本函数里，见下），那条广播已经错过 ⇒
        // currentApp 停在声明处的默认值 "claude"（:21）。真实后果：第一次打开
        // Codex／Gemini 槽看到的是 Claude 的供应商数据（v1209 真机实测
        // ca:claude 而 sa:gemini）。修法与上游语义一致——上游由外部注入 appId
        // （App.tsx:1740 appId={activeApp}），页内不自行决定；这里用壳经
        // pageProperties 注入的 slotAppId 补上同一件事。
        // ⚠ setSource 时属性已写入 ⇒ onCompleted 时刻可读到（探针核实过；若将来
        //   改为异步写属性，改用 onSlotAppIdChanged）。空值＝未指定，保持原行为。
        if (page.slotAppId !== "" && page.currentApp !== page.slotAppId)
            page.currentApp = page.slotAppId;
        Mock.ensureRegistered(Api);
        // V1.3 A 批：壳级事件总线订阅 config-imported（见下方 _offCfgImport）
        _offCfgImport = Theme.AppEvents.on("config-imported", function (_reason) {
            if (page.visible) page.refresh();
            else page._configImportDirty = true;
        });
        // B4 事件订阅（backend host/mod.rs:958 在 switch_provider 成功后发这两个）。
        // 上游消费逻辑在 App.tsx:561-590：provider-switched 只按 ["providers", appType]
        // 前缀失效查询（等价于重取列表+当前项）；proxy-flags-changed 的同形 payload
        // 在上游属 proxy/failover 面板（AutoFailoverConfigPanel），providers 页不显示
        // 这两个标志 → 同样只做刷新，不加视觉元素。
        _offSwitched = Api.onEvent("provider-switched", function (payload) {
            if (payload && payload.appType === page.currentApp) page.refresh();
        });
        _offProxyFlags = Api.onEvent("proxy-flags-changed", function (payload) {
            if (payload && payload.appType === page.currentApp) page.refresh();
        });
        // official-account-cards-updated（官方账号卡变化）：payload 只有 {appType}
        // （backend host/mod.rs:108 emit_official_cards_updated）。上游唯一监听者就是
        // App.tsx:596 —— invalidateQueries(["providers", appType])，故此处同样只刷新。
        _offCardsUpdated = Api.onEvent("official-account-cards-updated", function (payload) {
            if (payload && payload.appType === page.currentApp) page.refresh();
        });
        // ---- 壳槽位 → currentApp 接线（v1310 route-smoke 实测缺陷修复）----
        // 症状：navigatePage("app:claude"/"app:codex"/"app:gemini") 三槽的 backend
        // 调用增量全为 0——currentApp 只有默认值 "claude"，全文件唯一写它的地方是
        // 页内 AppTabBar 的 onAppChanged（要点 tab 才触发），壳切槽位从不通知本页。
        // 上游语义：App.tsx:1022-1029 selectApp() 同时 setActiveApp(app) ＋
        // setCurrentView("providers")——「选哪个应用」与「看哪个应用页」是同一动作；
        // 本端把两者拆开（壳持 currentKey、页持 currentApp）却没人桥接。
        // 修法：订阅壳广播的 app-slot-changed（AppShell._broadcastAppSlot 经
        // Theme.AppEvents 发出，payload 为裸 appId）。同值不赋值 ⇒ 不多拉一次。
        // 🔴 slotAppId 过滤（指挥官 2026-12-25 深夜裁定）：总线不带槽位信息 ⇒
        // **多实例并存时**一次广播会把所有存活实例的 currentApp 一起改成同一个值，
        // 页内 tab 高亮与页头对不上（v1206 实测形态：页头 Claude、tab 高亮 Gemini）。
        // 只在「本实例声明了归属槽」时生效；slotAppId 为空＝未指定
        // （mock／单独加载本页），放行以保持原行为。
        // ⚠ 现状（2026-12-26）：stack 为惰性（eager 已撤回，它追的是 pump 假象）。
        // 本键的两个作用：①多实例并存时防串台（当前单实例，影响为零）；
        // ②首次进入某槽时初始化 currentApp 的唯一来源——见下方 Component.onCompleted
        // 里的首帧自校正（惰性下页面晚于广播创建，那条广播已错过）。
        // 页内 AppTabBar 仍直接写 currentApp（:314 附近），与这条入向过滤互不干扰——
        // 上游正是「一个页面 ＋ 外部决定 appId」（App.tsx:1740 appId={activeApp}，
        // 页内 tabs 切的是 currentView 而非 app，App.tsx:1639-1672）。
        _offAppSlot = Theme.AppEvents.on("app-slot-changed", function (appId) {
            if (typeof appId !== "string" || appId === "") return;
            if (page.slotAppId !== "" && appId !== page.slotAppId) return;
            if (page.currentApp === appId) return;
            page.currentApp = appId;
        });
    }

    Component.onDestruction: {
        if (_offSwitched) _offSwitched();
        if (_offProxyFlags) _offProxyFlags();
        if (_offCardsUpdated) _offCardsUpdated();
        if (_offCfgImport) { _offCfgImport(); _offCfgImport = null; }
        if (_offAppSlot) { _offAppSlot(); _offAppSlot = null; }
    }

    property var _offSwitched: null
    property var _offProxyFlags: null
    property var _offCardsUpdated: null
    property var _offCfgImport: null      // Theme.AppEvents.on 返回的退订函数
    property var _offAppSlot: null        // 同上：app-slot-changed 的退订函数

    onCurrentAppChanged: { refresh(); loadStaleStack() }

    // ==================== Codex 旧客户端提示条（get_proxy_stack.staleClients） ====================
    // 上游消费点 SwitchModePanel.tsx:538-541：codex ∧ 有 staleClients ∧
    // (daemon||others) ∧ 未关掉当前一代，四条全真才显示（auth/unverified 只影响
    // 文案分支，不独立触发——上游同）。staleDismissed 的落点：上游存组件外模块级
    // 变量 codexStaleDismiss.ts（面板按应用卸载而切走再切回仍保持关闭），QML 侧
    // 用页面文件内 QtObject 承载同一语义。
    property var _staleClients: null
    property string _staleRevision: ""
    readonly property bool staleNoticeVisible: currentApp === "codex"
        && _staleClients !== null
        && (_staleClients.daemon === true || _staleClients.others === true)
        && _staleDismissedModule.value !== _staleRevision

    function loadStaleStack() {
        if (currentApp !== "codex") {
            page._staleClients = null;
            return Promise.resolve(null);
        }
        var app = currentApp;
        // 「重启桌面版」按钮的门控数据（上游 CodexStaleClientsNotice.tsx:38-42
        // useQuery ["desktop-app-status","codex"]，staleTime 10s 的等价物＝每次
        // 进 codex tab 重取一次）。与 stack 并行取，失败＝null（按钮不显示）。
        loadDesktopStatus();
        // 失败不打挂整页：提示条是附加信息，取不到就当没有（同 unreadable 分支的
        // catch-return 惯例，refresh() 内 :170-171）。
        return Api.invoke("get_proxy_stack", { appType: app })
            .catch(function () { return null; })
            .then(function (stack) {
                if (page.currentApp !== app) return null;   // 快速切 tab 丢弃过期结果
                var clients = appRoot.codexStaleClientsFor(app, stack);
                page._staleClients = clients;
                page._staleRevision = (stack && typeof stack.staleRevision === "string")
                                      ? stack.staleRevision : "";
                return clients;
            });
    }

    // get_desktop_app_status {app:"codex", forceRefresh:false}（desktopApp.ts:17-19
    // 的同形调用；键名照 backend DesktopAppStatusArgs camelCase）。返回
    // {supported, installed, running, displayName?}（services/desktop_app/mod.rs:26-31）。
    property var _desktopStatus: null
    property int _desktopStatusSeq: 0

    function loadDesktopStatus() {
        var seq = ++page._desktopStatusSeq;
        return Api.invoke("get_desktop_app_status", { app: "codex", forceRefresh: false })
            .catch(function () { return null; })
            .then(function (status) {
                if (seq !== page._desktopStatusSeq) return null;   // 乱序丢弃
                page._desktopStatus = status;
                return status;
            });
    }

    // CodexStaleNotice.invalidateDesktopStatus 的落点：上游两处
    // invalidateQueries(["desktop-app-status","codex"]) ＋ codex 时
    // ["providers","codex"]（desktopRestartToast.ts:123-131）——即重取状态＋重拉
    // stack（后者驱动 staleClients/revision 变化）。
    function _invalidateCodexDesktop() {
        loadDesktopStatus();
        refresh();
        loadStaleStack();
    }

    // X 关闭落点（CodexStaleNotice dismissed(revision) → 这里）：记下这一代已关。
    // acknowledge 命令已由组件 onClosed 先行调过 App 根（只有 unverified 才真发，
    // App.qml:266 门控）；后端记账不影响本地可见性——换代由下一次拉取的
    // staleRevision 变化驱动（上游同语义，SwitchModePanel.tsx:548-549）。
    function _onStaleDismissed(revision) {
        _staleDismissedModule.value = revision;
    }

    QtObject { id: _staleDismissedModule; property string value: "" }

    // ---- V1.3 A 批：SQL 导入成功后的跨页刷新（Theme.AppEvents "config-imported"）----
    // 订阅入口为壳级事件总线单例 Theme.AppEvents（qml/theme/AppEvents.qml，契约见
    // qml/README「壳级事件总线」）：不依赖对象树与宿主上下文属性，对 Loader/
    // StackedWidget 两种装载方式都成立。原 parent 链找 ccSwitchAppRoot 的写法已删。
    // 事件源：SettingsPage SQL 导入成功 → AppShell → App.qml:166 emit
    // "config-imported"（payload 为字符串 reason，本处理器不用它过滤）。
    // 页面不可见时只置脏标记，下次显示再刷，避免后台无谓请求。
    property bool _configImportDirty: false

    onVisibleChanged: {
        if (!visible) return;
        if (_configImportDirty) {
            _configImportDirty = false;
            refresh();
        }
    }

    function refresh() {
        loading = true;
        loadError = "";
        var app = currentApp;
        Promise.all([
            Api.invoke("get_providers", { app: app }),
            Api.invoke("get_current_provider", { app: app }),
            // 上游 UnreadableEntriesNotice 同款：与列表并行取，失败不打挂整页
            Api.invoke("get_unreadable_providers", { app: app })
                .catch(function () { return []; }),
            // additive 应用的「已加入配置」分区依据（上游 ProviderList.tsx:225-249
            // isInConfig → opencode/openclaw/hermes/zcode 用 live ids）。kimi 属同一族；
            // 命令不存在时降级为 null（界面按"未知"处理，不报错）。
            (liveIdsCommand(app) !== "")
                ? Api.invoke(liveIdsCommand(app), {}).catch(function () { return null; })
                : Promise.resolve(null),
            // V1.3 H 批：OpenCode 顶层默认模型（上游 ProviderList.tsx:152-156
            // useQuery enabled appId==="opencode" → get_opencode_default_model；
            // string|null，没写为 null）。其余 app 不发命令、结果哨兵 "__skip__"。
            (app === "opencode")
                ? Api.invoke("get_opencode_default_model")
                      .then(function (m) { return typeof m === "string" ? m : ""; })
                      .catch(function () { return ""; })
                : Promise.resolve("__skip__")
        ]).then(function (results) {
            if (page.currentApp !== app) return; // 快速切 tab 时丢弃过期结果
            var map = results[0] || {};
            var list = [];
            for (var id in map)
                list.push(map[id]);
            list.sort(function (a, b) { return (a.sortIndex || 0) - (b.sortIndex || 0); });
            page.providers = list;
            page.currentId = results[1] || "";
            page.unreadable = Array.isArray(results[2]) ? results[2] : [];
            page.liveProviderIds = Array.isArray(results[3]) ? results[3] : null;
            // OpenCode 顶层默认模型（"<providerId>/<model>" 或空）——卡片
            // 「默认模型 <model>」芯片的来源（上游 presentation.ts:1451-1461）。
            page.opencodeDefaultModel = (results[4] === "__skip__") ? "" : String(results[4] || "");
            page.opencodeDefaultLoaded = (app === "opencode");
            page.loading = false;
        }).catch(function (e) {
            page.loading = false;
            page.loadError = e && e.message ? e.message : String(e);
        });
    }

    // ==================== UI ====================
    ColumnLayout {
        anchors.fill: parent
        spacing: Fluent.Enums.spacing.xl
        Layout.topMargin: Theme.Constants.contentPadding

        RowLayout {
            Layout.fillWidth: true
            // D-MARGIN：内容左右边距对齐其它页口径（Theme.Constants.contentPadding，
            // 与 McpPage toolRow/搜索行同款）。本块自始无根级边距（dist v0.1.0 同 md5），
            // 2026-12-26 指挥官裁定补齐。
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            spacing: Fluent.Enums.spacing.xl

            // 侧栏已列出全部 19 个应用并决定当前应用（上游 App.tsx 同构：选哪个应用
            // 与看哪个应用页是同一动作）；页内不再放重复的 AppTabBar。
            Item { Layout.fillWidth: true }

            Fluent.Button {
                objectName: "btnProvAdd"   // 取证定位用（v1212 问 1）；不改行为
                text: "添加"
                icon: "Add"
                style: Fluent.Enums.button.style_primary
                onClicked: formDialog.openFor(null, page.currentApp)
            }

            Fluent.Button {
                text: "导入默认配置"
                enabled: !page.loading
                onClicked: page._importDefault()
            }
        }

        Fluent.Label {
            visible: page.importResult !== ""
            // D-MARGIN：内容左右边距对齐其它页口径（Theme.Constants.contentPadding，
            // 与 McpPage toolRow/搜索行同款）。本块自始无根级边距（dist v0.1.0 同 md5），
            // 2026-12-26 指挥官裁定补齐。
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            text: page.importResult
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // 错误状态（P0-A 试点：手拼红字 Label → Components.AppErrorNotice 兜底条。
        // 文案与可见性条件保持不变；retryText 走共用件内建重试入口（指挥官
        // 2026-12-25 口径），按钮从调用方布局收进共用件——onClicked 接线不变）
        ColumnLayout {
            visible: page.loadError !== ""
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding

            // 审计①：loadError 源自 catch(e).message（:294/:550/:558）⇒ 机器原文，拆 detail。
            Components.AppErrorNotice {
                Layout.fillWidth: true
                message: "加载失败"
                detail: page.loadError
                retryText: "重试"
                onRetryRequested: page.refresh()
            }
        }

        // 空态（对照上游 ProviderEmptyState.tsx 的精简版）
        ColumnLayout {
            visible: !page.loading && page.loadError === "" && page.providers.length === 0
                     && page.unreadable.length === 0
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true
            // 空态成组居中（2026-12-28 UI 缺陷单）：旧形态「fillHeight 块＋首尾
            // 弹性垫」把两条文案撕开贴向上下缘（用户截图：主文案顶在 tab 下方、
            // 提示文案孤悬页面中部）。改为「上下弹性垫夹住一个固定高的内组」：
            // 垫吸走全部余量、内组两行文案按 spacing.s 成组、水平居中于内容区。
            // 零新增可见元素；A 案的防坍缩语义（块自身 fillHeight）保留。
            Layout.fillHeight: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Item { Layout.fillHeight: true }
            // ⚠ a1280b 实测教训（两轮）：①ColumnLayout＋AlignHCenter 无效——
            //   Fluent.Label 是 Text 子类（Label.qml:14），Qt Layout 给非 Layout
            //   项的 alignment 对 Text 不起居中作用，且 Label 继承的 fillWidth
            //   让它撑满后文字仍左贴；②普通 Item＋anchors.horizontalCenter 同样
            //   无效（本宿主 cxx-qt 渲染路径下 a1280b 与 a1280 md5 相同＝改动
            //   未产生像素差）。可用的形态＝**Text 自身水平对齐**：Fluent.Text
            //   （原生 Text）设 horizontalAlignment: Text.AlignHCenter ＋ 满宽，
            //   文字在自身宽度内居中——与 EmptyDataState.qml:57 库内同款写法。
            ColumnLayout {
                Layout.fillWidth: true
                spacing: Fluent.Enums.spacing.s
                // 手拼空态两行文案保留：本处是「有操作指引」的空态（告诉用户
                // 下一步点「添加」或「导入默认配置」），Components.EmptyState 是
                // 无动作的整页占位；换成它要新增按钮区＝改交互，留待单独一轮。
                // ⚠ 用原生 Text（Fluent 模块 qmldir 无 Text 导出）＋水平对齐；
                //   颜色/字号取与旧 Fluent.Label 相同的 token。
                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: "还没有供应商"
                    color: Fluent.Enums.textColor.primary
                    font.pixelSize: Fluent.Enums.typography.body
                }
                Text {
                    Layout.fillWidth: true
                    horizontalAlignment: Text.AlignHCenter
                    text: "可点「添加」新建，或「导入默认配置」把现有配置导入。"
                    color: Fluent.Enums.secondaryForeground
                    font.pixelSize: Fluent.Enums.typography.caption
                }
            }
            Item { Layout.fillHeight: true }
        }

        // Codex 旧客户端提示条（上游 SwitchModePanel.tsx:537-552 notices 槽的第一席：
        // 排在错误/空态之上、列表之上）。可见性/换代逻辑见上方 loadStaleStack 段。
        CodexStaleNotice {
            visible: page.staleNoticeVisible
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            staleClients: page._staleClients
            notify: page._notify
            desktopStatus: page._desktopStatus
            invalidateDesktopStatus: function () { page._invalidateCodexDesktop() }
            onDismissed: page._onStaleDismissed(revision)
        }

        // 不可读条目提示（对齐上游 common/UnreadableEntriesNotice.tsx：danger 色、
        // 标题 unreadableEntry.title、正文 hint+error、只能删除；文案取 zh.json）
        Repeater {
            model: page.unreadable

            delegate: ColumnLayout {
                id: unreadRow
                // D-MARGIN：delegate 是布局内元素，边距同其它直接子块口径。
                Layout.leftMargin: Theme.Constants.contentPadding
                Layout.rightMargin: Theme.Constants.contentPadding
                required property int index
                required property var modelData

                readonly property var entry: page.unreadable[index]

                Layout.fillWidth: true
                spacing: Fluent.Enums.spacing.s

                // P0-A：手拼警示框（Rectangle+radius+error 描边＋两段红字 Label）→
                // Components.AppErrorNotice。标题行进 message、说明＋serde 原文进
                // detail 可展开区；文案逐字保留。删除按钮留在共用件外（无动作插槽）。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    message: "「" + (unreadRow.entry.name || unreadRow.entry.id)
                             + "」的数据无法读取"
                    detail: "可能由更新版本的 CC Switch 写入。数据已原样保留，不能编辑或启用；"
                            + "升级后即可恢复，也可以删除。 " + (unreadRow.entry.error || "")
                }

                RowLayout {
                    Layout.fillWidth: true
                    spacing: Fluent.Enums.spacing.m

                    Item { Layout.fillWidth: true }

                    Fluent.Button {
                        text: "删除"   // zh.json common.delete
                        onClicked: {
                            page._pendingDeleteId = unreadRow.entry.id;
                            deleteConfirm.targetName = unreadRow.entry.name || unreadRow.entry.id;
                            deleteConfirm.message = "删除「" + deleteConfirm.targetName
                                + "」？只删除 CC Switch 里的这条记录，不改动各应用自己的配置文件。";
                            deleteConfirm.open();
                        }
                    }
                }
            }
        }

        // 列表
        Fluent.ScrollArea {
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: page.loadError === "" && page.providers.length > 0
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding

            ColumnLayout {
                width: parent ? parent.width : 0
                spacing: Fluent.Enums.spacing.l

                Repeater {
                    model: page.providers

                    delegate: ProviderCard {
                        required property int index
                        required property var modelData

                        provider: page.providers[index]
                        isCurrent: page.providers[index].id === page.currentId
                        isFirst: index === 0
                        isLast: index === page.providers.length - 1
                        baseUrlText: page._baseUrlOf(page.providers[index])
                        // 删除保护：当前激活的卡禁用删除并给出原因（上游 deleteDisabledReason）
                        deleteBlockedReason: {
                            // 上游 presentation.ts:1450-1464：opencode/openclaw 的
                            // 默认模型那家也不能移除（reason.defaultCannotRemove）
                            var dc = page.opencodeDefaultCard;
                            if (dc !== null && dc.providerId === page.providers[index].id)
                                return Theme.I18n.tr("providerCard.reason.defaultCannotRemove", "");
                            return page._blockedDeleteReason(page.providers[index]);
                        }

                        // additive 应用（kimi）：上游「切换」=addToLiveConfig（App.tsx:1744），
                        // 「移出配置」走 removeFromLiveConfig（App.tsx:1176，不删库记录）
                        switchText: page.isAdditiveApp ? "启用" : "切换"
                        showRemoveFromConfig: page.isAdditiveApp
                        // 已在 live 配置里的标记（上游 isInConfig；读不到 ids 时不显示）
                        inLiveConfig: page.isAdditiveApp && page.isInLiveConfig(page.providers[index])
                        // V1.3 H 批：OpenCode 默认模型芯片＋「设为默认」入口
                        // （上游 presentation.ts:1451-1471——默认那家显示芯片并禁删；
                        // 其余家有模型清单时给「设为默认」）。仅 opencode tab。
                        defaultModelChipLabel: {
                            if (page.currentApp !== "opencode" || page.opencodeDefaultCard === null)
                                return "";
                            var dc = page.opencodeDefaultCard;
                            return dc.providerId === page.providers[index].id
                                   ? Theme.I18n.fmt("providerCard.chip.defaultModel",
                                                    { model: dc.model })
                                   : "";
                        }
                        setDefaultModels: {
                            if (page.currentApp !== "opencode") return [];
                            var pid = page.providers[index].id;
                            // 已是默认的那家不再给设默认入口（上游 :1452-1471 else 分支）
                            if (page.opencodeDefaultCard !== null
                                && page.opencodeDefaultCard.providerId === pid) return [];
                            var ids = page._opencodeModelIds(page.providers[index]);
                            return ids.length > 0 ? ids : [];
                        }
                        setDefaultLabels: {
                            var base = Theme.I18n.tr("providerCard.action.setDefault", "");
                            var models = parent.setDefaultModels;
                            var out = [];
                            for (var mi = 0; mi < models.length; ++mi)
                                out.push(models.length > 1
                                         ? base + " " + String(models[mi]) : base);
                            return out;
                        }
                        onSetDefaultModel: function (modelId) {
                            page.setOpenCodeDefaultModel(page.providers[index], modelId);
                        }
                        onSwitchRequested: page._switchTo(page.providers[index].id)
                        onRemoveFromConfigRequested: page._removeFromConfig(page.providers[index].id)
                        onEditRequested: formDialog.openFor(page.providers[index], page.currentApp)
                        onDeleteRequested: page._askDelete(page.providers[index])
                        onMoveUpRequested: page._move(index, -1)
                        onMoveDownRequested: page._move(index, +1)
                    }
                }
            }
        }

        Item { Layout.fillHeight: true }
    }

    // ==================== 表单与确认对话框 ====================
    ProviderFormDialog {
        id: formDialog
        onSaved: page.refresh()
    }

    Fluent.ConfirmDialog {
        id: deleteConfirm
        level: Fluent.Enums.statusLevel.error
        title: "删除供应商"
        confirmText: "删除"
        property string targetName: ""
        message: ""
        onConfirmed: page._deleteConfirmed()
    }

    // ==================== 操作 ====================
    function _baseUrlOf(provider) {
        var cfg = (provider && provider.settingsConfig) || {};
        // claude 预设把键放在 env 下
        var env = cfg.env || {};
        var keys = page.baseUrlKeys;
        for (var i = 0; i < keys.length; ++i) {
            var v = env[keys[i]] || cfg[keys[i]];
            if (v) return String(v);
        }
        return "";
    }

    function _switchTo(id) {
        // additive 应用走 add_provider_to_live_config；键名照 backend IdArgs {id, app}
        var cmd = page.isAdditiveApp ? "add_provider_to_live_config" : "switch_provider";
        Promise.resolve(Api.invoke(cmd, { id: id, app: page.currentApp }))
            .then(function () { page.refresh(); })
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); });
    }

    function _removeFromConfig(id) {
        // remove_provider_from_live_config { id, app } → bool；只移出 live 配置，库里记录保留
        Promise.resolve(Api.invoke("remove_provider_from_live_config",
                                   { id: id, app: page.currentApp }))
            .then(function () { page.refresh(); })
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); });
    }

    // 删除保护：对齐上游 presentation.ts —— 当前使用中的卡删除按钮禁用，
    // 原因文案 providerCard.reason.inUseCannotDelete（zh.json）。
    function _blockedDeleteReason(provider) {
        return provider.id === page.currentId
            ? "正在用的这家不能删除，先切到别家。" : "";
    }

    // ---- V1.3 H 批：OpenCode 顶层默认模型（get/set_opencode_default_model）----
    // 上游 useProviderActions.ts:441-481 setOpenCodeDefaultModel：从该供应商
    // settingsConfig 声明里取模型清单（getOpencodeDeclaredModels，
    // opencodeFormUtils.ts:153-184：settingsConfig.providers[id]/provider[id]
    // 下的 models 对象，过滤空 id 与 disabled:true）；空清单 → error
    // notifications.openclawNoModels；所选模型不在清单 → notifications.openclawModelNotFound；
    // 成功写 "<providerId>/<model>" 并 toast notifications.openclawDefaultModelSet、
    // invalidate 后重取（本页＝refresh）。
    // getOpencodeDeclaredModels 的移植子集（QML JS）：
    function _opencodeModelIds(provider) {
        var cfg = (provider && provider.settingsConfig) || {};
        var declaration = cfg;
        if (cfg !== null && typeof cfg === "object"
            && ("$schema" in cfg || "provider" in cfg || "providers" in cfg)) {
            var pick = function (key) {
                var section = cfg[key];
                return (section !== null && typeof section === "object")
                       ? section[provider.id] : undefined;
            };
            declaration = pick("providers") !== undefined ? pick("providers")
                        : (pick("provider") !== undefined ? pick("provider") : cfg);
        }
        var models = (declaration !== null && typeof declaration === "object")
                     ? declaration.models : undefined;
        if (models === null || typeof models !== "object") return [];
        var ids = [];
        for (var id in models) {
            if (id.trim() === "") continue;
            var m = models[id];
            if (m !== null && typeof m === "object" && m.disabled === true) continue;
            ids.push(id);
        }
        return ids;
    }

    function setOpenCodeDefaultModel(provider, modelId) {
        var modelIds = page._opencodeModelIds(provider);
        if (modelIds.length === 0) {
            _notify.show(Theme.I18n.tr("notifications.openclawNoModels", ""), "", "error");
            return;
        }
        var selected = (modelId !== undefined && modelId !== null && modelId !== "")
                       ? modelId : modelIds[0];
        if (modelIds.indexOf(selected) < 0) {
            _notify.show(Theme.I18n.tr("notifications.openclawModelNotFound", ""), "", "error");
            return;
        }
        Api.invoke("set_opencode_default_model", { model: provider.id + "/" + selected })
            .then(function () {
                _notify.show(Theme.I18n.tr("notifications.openclawDefaultModelSet", ""),
                             "", "success");
                page.refresh();     // invalidate ["opencodeDefaultModel"] 等价
            })
            .catch(function (e) {
                _notify.show(Theme.I18n.tr("common.error", "错误"),
                             e && e.message ? e.message : String(e), "error");
            });
    }

    function _askDelete(provider) {
        page._pendingDeleteId = provider.id;
        deleteConfirm.targetName = provider.name || provider.id;
        deleteConfirm.message = "确定删除「" + deleteConfirm.targetName + "」？删除后无法恢复。";
        deleteConfirm.open();
    }

    function _deleteConfirmed() {
        // 通过 pending 记录目标；ConfirmDialog 只回信号不带数据
        Promise.resolve(Api.invoke("delete_provider", { id: page._pendingDeleteId,
                                                        app: page.currentApp }))
            .then(function () { page.refresh(); })
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); });
    }

    function _move(index, delta) {
        var list = page.providers.slice();
        var j = index + delta;
        if (j < 0 || j >= list.length) return;
        var tmp = list[index]; list[index] = list[j]; list[j] = tmp;
        var updates = [];
        for (var i = 0; i < list.length; ++i) {
            list[i].sortIndex = i;
            updates.push({ id: list[i].id, sortIndex: i });
        }
        page.providers = list; // 乐观更新，失败时 refresh 拉回
        Promise.resolve(Api.invoke("update_providers_sort_order",
                                   { updates: updates, app: page.currentApp }))
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); page.refresh(); });
    }

    function _importDefault() {
        page.importResult = "";
        Promise.resolve(Api.invoke("import_default_config", { app: page.currentApp }))
            .then(function (ok) {
                page.importResult = ok ? "已导入默认配置" : "导入未生效（返回 false）";
                page.refresh();
            })
            .catch(function (e) { page.importResult = "导入失败：" + (e && e.message ? e.message : String(e)); });
    }
}