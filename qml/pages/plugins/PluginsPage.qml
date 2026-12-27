// PluginsPage — 插件管理页（Phase 3C）。
//
// 数据来源（逐字核对上游 src/lib/api/plugins.ts，未猜）：
//   list_installed_plugins      { app }                → PluginEntry[]
//   list_plugin_marketplaces    { app }                → PluginMarketplace[]
//   set_plugin_enabled          { app, id, enabled }   → PluginActionOutcome
//   uninstall_plugin            { app, id }            → PluginActionOutcome
//   refresh_plugin_marketplaces { app }                → PluginActionOutcome
// PluginApp = AppIdWith<"plugins">（PLUGIN_APP_FEATURES 键集 :23-73）：本页筛选用
// claude / codex 子集（两者 features 全开：marketplaces/refresh/update 均 true）。
// PluginEntry 字段（:109-133）：id/name/marketplace/displayName/version/description/
// category/installed/enabled/scope/manageable/removable/installable/…——列表行展示
// name（回落 displayName）、version、description、enabled、scope；manageable=false
// 的行禁用开关；removable=false 隐藏卸载。
// PluginActionOutcome（:143-147）：{ changed, message?, needsConfiguration? }。
// 文案 key 全部取自 shared/locales/prismqml/zh_CN.json 的 pluginsPage.*（82 键，已核值）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock
import "./pluginApps.js" as PluginApps

Item {
    id: page

    // ==================== 状态 ====================
    property string appType: "claude"       // PluginApp 子集
    property var entries: null              // PluginEntry[] | null
    property var marketplaces: null         // PluginMarketplace[] | null
    property bool loading: false
    property string errorMessage: ""        // 读取失败（含 backend 未注册命令）
    property string actionError: ""         // 单条操作失败（可读可重试）
    property string pendingId: ""           // 进行中的条目 id（禁用按钮防重入）
    // ---- V1.3 L 批第二批：CLI 未安装的整页空态判定 ----
    // 后端错误串是裸的 "PLUGIN_CLI_NOT_INSTALLED"（services/plugin_manager/mod.rs:377/398），
    // 故用 indexOf 而非全等匹配（后端可能带前缀包装）。
    // ⚠ 必须声明在根 Item 上：v0955 真机报 `page._cliMissing` 为 undefined——它原先
    // 写在下面 ColumnLayout 内部（:571-575 的位置），作用域不在根 ⇒ page. 前缀取不到。
    readonly property bool _cliMissing:
        errorMessage.indexOf("PLUGIN_CLI_NOT_INSTALLED") >= 0

    // ---- 发现视图（Phase 5）----
    // view: "installed" | "discover" | "marketplaces"（第三个为 V1.3 L1 批新增）。
    // 同页切换，不新增路由。
    property string view: "installed"
    // 目录含已安装条目（upstream listCatalog 注释「所有市场里的插件（含已安装的）」）；
    // 可新装列表由 availableFromCatalog 语义在 JS 里算出。
    property var catalog: null              // PluginEntry[] | null
    property bool catalogLoading: false
    property string catalogError: ""

    // ---- V1.3 L4 批：搜索 ----
    // 上游 filterPlugins（PluginsPage.tsx:98-114）同时作用于已安装列表与发现列表
    // （:255-263 两处 useMemo），关键词跨视图保留（换应用才清空，见 switchApp）。
    property string searchQuery: ""

    // ---- V1.3 L1 批：市场管理视图 ----
    // 只读列表 ＋ 增删按钮（两条命令 backend 尚未注册 → 调用形状先接好，报错照实显示）。
    property bool marketsLoading: false
    property string marketsError: ""
    property string marketSourceInput: ""     // 「添加市场」的来源输入框内容
    property bool addingMarket: false         // 添加在途（禁用输入与按钮）
    property string marketActionError: ""     // 增/删失败的照实文案
    property var _removeMarketTarget: null    // 待确认移除的市场对象

    // V1.3 L 批第二批：应用清单从硬编码 2 个改为 catalog 的 7 个支持插件的应用。
    // 形态照 Prompts 页同批做法用 ComboBox（上游 PluginsPage 是 AppPicker 下拉），
    // **不加 Qt.callLater / Timer 之类延迟调用**——shell 对 ComboBoxCore 报
    // `sync`/`_getItemText is not a function` 的查因还没坐实（推测是页面销毁后延迟
    // 求值的生命周期问题），先排除「本端自己引入延迟」这个变量。
    readonly property var _appOptions: PluginApps.pluginApps
    // Toast（成功/失败提示走 components/Toast，与 settings/mcp 页同款用法）
    readonly property QtObject _notify: Components.Toast {}
    // 发现列表 = 目录 − 已安装（按 installedIdOf 去重：installedId 优先于 id）。
    readonly property var availableEntries: _availableFromCatalog(catalog, entries)

    function _installedIds(list) {
        var ids = [];
        var items = list || [];
        for (var i = 0; i < items.length; i++) {
            var e = items[i];
            if (!e) continue;
            if (e.id) ids.push(e.id);
            if (e.catalogId) ids.push(e.catalogId);
        }
        return ids;
    }

    // upstream PluginsPage.tsx:157-168 availableFromCatalog 的等价实现。
    function _availableFromCatalog(catalogList, installedList) {
        if (!catalogList) return [];
        var taken = {};
        var ids = _installedIds(installedList);
        for (var j = 0; j < ids.length; j++) taken[ids[j]] = true;
        var out = [];
        for (var i = 0; i < catalogList.length; i++) {
            var entry = catalogList[i];
            if (!entry) continue;
            if (taken[entry.installedId || entry.id] === true) continue;
            out.push(entry);
        }
        return out;
    }

    Component.onCompleted: {
        Mock.registerWith(Api);
        reload();
        loadCatalog();
    }

    // ==================== V1.3 L4：搜索过滤 ====================
    // 谓词照抄上游 filterPlugins（PluginsPage.tsx:98-114）：id/name/displayName/
    // description/category/marketplace/projectPath 七字段任一子串命中即保留；
    // query 先 trim＋toLowerCase，空则原样返回。非字符串字段跳过（上游靠 ?. 与
    // some 的组合天然容忍 undefined）。
    // projectPathOf 照 usePlugins.ts:130-131：scope==="user" 时不算项目路径。
    function _projectPathOf(entry) {
        if (!entry) return "";
        if (entry.scope === "user") return "";
        return String(entry.projectPath || "").trim();
    }

    function pluginSearchText(entry) {
        var e = entry || {};
        var values = [String(e.id || ""), e.name, e.displayName, e.description,
                      e.category, e.marketplace, _projectPathOf(e)];
        return values.filter(function (v) { return typeof v === "string" })
                     .join("\n").toLowerCase();
    }

    readonly property string _searchNorm: searchQuery.trim().toLowerCase()

    function _filterEntries(list) {
        var items = list || [];
        if (!_searchNorm) return items;
        var out = [];
        for (var i = 0; i < items.length; ++i) {
            if (pluginSearchText(items[i]).indexOf(_searchNorm) >= 0) out.push(items[i]);
        }
        return out;
    }

    // 可见集：两个视图各按自己的源列表过滤（上游 :255-263 同款——已安装过滤全部，
    // 发现只在当前视图算）。
    readonly property var installedVisible: _filterEntries(entries)
    readonly property var discoverVisible: view === "discover" ? _filterEntries(availableEntries) : []

    // 当前视图的可见集与总数（计数文案用；市场视图不参与搜索，返回空/0）。
    function _visibleForView() {
        if (page.view === "discover") return page.discoverVisible;
        if (page.view === "installed") return page.installedVisible;
        return [];
    }

    function _totalForView() {
        if (page.view === "discover") return page.availableEntries.length;
        if (page.view === "installed") return (page.entries || []).length;
        return 0;
    }

    // ==================== V1.3 L1：市场管理（只读列表 ＋ 增删接线）====================
    // 三条命令的注册状态（2026-12-25 盘点核实）：list_plugin_marketplaces 与
    // refresh_plugin_marketplaces 已注册；add/remove_plugin_marketplace **未注册**
    // （backend commands/plugin_manager.rs:71-85 有实现、只差 host/mod.rs 的 reg!）。
    // 故增删按钮先接好调用形状，命令缺失时 api.js 会 reject「无 backend 且未注册
    // mock」或真实 backend 的「未注册的命令: …」，两种都照实进 actionError 显示。
    function loadMarkets() {
        page.marketsLoading = true;
        page.marketsError = "";
        Api.invoke("list_plugin_marketplaces", { app: page.appType })
            .then(function (items) {
                page.marketplaces = items || [];
                page.marketsLoading = false;
            })
            .catch(function (err) {
                page.markets = null;
                page.marketsError = err && err.message ? err.message : String(err);
                page.marketsLoading = false;
            });
    }

    // add_plugin_marketplace { app, source }（plugins.ts:175／plugin_manager.rs:71-77）
    function addMarketplace() {
        var source = String(page.marketSourceInput).trim();
        if (source === "" || page.addingMarket) return;
        page.addingMarket = true;
        page.marketActionError = "";
        Api.invoke("add_plugin_marketplace", { app: page.appType, source: source })
            .then(function () {
                page.addingMarket = false;
                page.marketSourceInput = "";   // 成功后清空（上游 :466-469 失败才保留输入）
                page.reload();
            })
            .catch(function (err) {
                page.addingMarket = false;
                // 失败时**保留**输入内容让用户改了再试（上游 addMarketplace :468-470）
                page.marketActionError = err && err.message ? err.message : String(err);
            });
    }

    // remove_plugin_marketplace { app, name }（plugins.ts:177／plugin_manager.rs:79-85）
    function removeMarketplace(market) {
        if (!market) return;
        page.marketActionError = "";
        Api.invoke("remove_plugin_marketplace", { app: page.appType, name: market.name })
            .then(function () { page.reload(); })
            .catch(function (err) {
                page.marketActionError = err && err.message ? err.message : String(err);
            });
    }

    function switchView(next) {
        // V1.3 L3：切到当前应用不支持的视图时不进（上游 :226 同款回落——无市场能力却
        // 停在市场视图会被拨回 installed）。按钮已按位显隐，这里是二次保险：程序化
        // 调用或功能位变化时也不会落到一个空视图上。
        if (next === "marketplaces" && !PluginApps.supports(page.appType, "marketplaces"))
            next = "installed";
        page.view = next;
        if (next === "discover" && page.catalog === null && !page.catalogLoading)
            loadCatalog();
        // 市场视图的列表随 reload 已经取过（reload 里并行取了 marketplaces），
        // 但为避免停留在旧数据，进视图时重取一次（上游 marketplaces query 同语义）。
        if (next === "marketplaces") loadMarkets();
    }

    // upstream :234-237 —— 目录只在已安装列表读取成功后拉取（CLI 缺失时不双报错）。
    function loadCatalog() {
        page.catalogLoading = true;
        page.catalogError = "";
        Api.invoke("list_plugin_catalog", { app: page.appType })
            .then(function (items) {
                page.catalog = items || [];
                page.catalogLoading = false;
            })
            .catch(function (err) {
                page.catalog = null;
                page.catalogError = err && err.message ? err.message : String(err);
                page.catalogLoading = false;
            });
    }

    function _name(e) {
        return (e.displayName && e.displayName !== "") ? e.displayName
            : (e.name || e.id);
    }

    function reload() {
        page.loading = true;
        page.errorMessage = "";
        Promise.all([
            Api.invoke("list_installed_plugins", { app: page.appType }),
            Api.invoke("list_plugin_marketplaces", { app: page.appType }),
        ]).then(function (results) {
            page.entries = results[0];
            page.marketplaces = results[1];
            page.loading = false;
        }).catch(function (err) {
            page.entries = null;
            page.marketplaces = null;
            page.errorMessage = err && err.message ? err.message : String(err);
            page.loading = false;
        });
        // 目录随之重读：装卸改变「可新装」集合（upstream reconcile:["installed"]）。
        loadCatalog();
    }

    // ==================== 安装（Phase 5） ====================
    // upstream PluginsPage.tsx:319-352：confirmInstall 功能位为真的应用先弹确认框，
    // false → 直接装。V1.3 L 批第二批起七个应用都在册：grokbuild/openclaw/pi 走确认，
    // 其余四个直装（分流见下方 requestInstall）。
    property var _installTarget: null

    // V1.3 L 批第二批（L6）：confirmInstall=true 的应用先弹信任确认框再装。
    // 上游 requestInstall（PluginsPage.tsx:321-324）：
    //   if (features.confirmInstall) setInstallTarget(entry); else void install(entry);
    // 对话框 _installDlg 早已存在（此前因两个应用都是 confirmInstall=false 而空转），
    // 现在真正接上：grokbuild / openclaw / pi 三个应用会走确认路径。
    function requestInstall(entry) {
        if (page.pendingId !== "") return;
        if (PluginApps.supports(page.appType, "confirmInstall")) {
            page._installTarget = entry;
            _installDlg.open();
            return;
        }
        page.doInstall(entry);
    }

    // restartNote 文案键按应用功能位二选一（上游 :215-219：gateway → restartNoteGateway，
    // 其余 → restartNote）。显示名用品牌名而非 app id——上游 APP_DISPLAY_NAME。
    function _restartNote() {
        return Theme.I18n.tr(PluginApps.restartNoteKey(page.appType), "")
            .replace("{{app}}", PluginApps.displayName(page.appType));
    }

    function doInstall(entry) {
        page.pendingId = entry.id;
        page.actionError = "";
        Api.invoke("install_plugin", { app: page.appType, id: entry.id })
            .then(function (outcome) {
                page.pendingId = "";
                if (!outcome || !outcome.changed) {
                    page.actionError = Theme.I18n.fmt(
                        "pluginsPage.toast.installFailed", { name: page._name(entry) });
                    return;
                }
                // 成功提示：needsConfiguration → installedNeedsConfig（默认停用需配置），
                // 否则 restartNote（改动何时生效，按应用功能位选键——L7）。
                var desc = outcome.needsConfiguration
                    ? Theme.I18n.fmt("pluginsPage.toast.installedNeedsConfig", { app: page.appType })
                    : page._restartNote();
                page._notify.show(
                    Theme.I18n.fmt("pluginsPage.toast.installed", { name: page._name(entry) }),
                    desc, "success");
                // upstream onSuccess 用 installedFromCatalog 立即补进已安装列表，
                // 再 reconcile 已安装；此处直接重读两列表保持一致。
                page.reload();
            })
            .catch(function (err) {
                page.pendingId = "";
                page.actionError = describeActionError(err, entry);
            });
    }

    // ---- V1.3 L 批第二批（L5 的一部分）：错误码到文案的分流 ----
    // 上游把后端返回的错误码字符串映射成专用文案（PluginsPage.tsx:303-313 通用分流、
    // :349-353 install 专用）。错误码常量见 plugins.ts:75-97。本端只接**已在仓且有
    // 明确触发场景**的两个：authRequired（PLUGIN_AUTH_REQUIRED）与 pluginInUse
    // （PLUGIN_IN_USE）——CLI_NOT_INSTALLED 走整页空态而非 toast（见 _cliMissing），
    // 两个 UPDATE_* 属 L2 未接。其余原样透传后端原文。
    function describeActionError(err, entry) {
        var raw = (err && err.message) ? String(err.message) : String(err);
        var appName = PluginApps.displayName(page.appType);
        if (raw.indexOf("PLUGIN_AUTH_REQUIRED") >= 0) {
            return Theme.I18n.fmt("pluginsPage.toast.authRequired",
                { app: appName, command: PluginApps.loginCommand(page.appType) });
        }
        if (raw.indexOf("PLUGIN_IN_USE") >= 0) {
            return Theme.I18n.fmt("pluginsPage.toast.pluginInUse",
                { app: appName, cli: PluginApps.cliName(page.appType) });
        }
        if (entry && raw.indexOf("PLUGIN_NEEDS_TERMINAL_CONFIRM") >= 0) {
            return Theme.I18n.fmt("pluginsPage.toast.installNeedsTerminal",
                { command: "claude plugin install " + entry.id });
        }
        return raw;
    }

    function doToggle(entry, enabled) {
        page.pendingId = entry.id;
        page.actionError = "";
        Api.invoke("set_plugin_enabled", { app: page.appType, id: entry.id, enabled: enabled })
            .then(function (outcome) {
                page.pendingId = "";
                if (!outcome || !outcome.changed) {
                    page.actionError = Theme.I18n.fmt("pluginsPage.toast.toggleFailed", { name: page._name(entry) });
                    return;
                }
                reload();
            })
            .catch(function (err) {
                page.pendingId = "";
                page.actionError = (err && err.message ? err.message : String(err));
            });
    }

    // ==================== V1.3 L 批第三批（L2）：更新已装插件 ====================
    // 上游 PluginsPage.tsx:384-409 `update`：task=update_plugin、reconcile=["installed"]；
    // 成功文案**按 outcome.changed 二分**——changed→toast.updated{name}、未变→
    // toast.upToDate{name}；失败→toast.updateFailed{name} 为标题，描述行再按两个错误码
    // 分流（NEEDS_REINSTALL / UNSUPPORTED_SOURCE，:403-408）。后端两个码是裸串
    // （services/plugin_manager/mod.rs:57/61），故用 indexOf 匹配。
    // 命令已注册（host/mod.rs:802，入参 PluginIdArgs{app,id}＝{app,id}）。
    function doUpdate(entry) {
        if (page.pendingId !== "") return;
        page.pendingId = entry.id;
        page.actionError = "";
        var label = page._name(entry);
        Api.invoke("update_plugin", { app: page.appType, id: entry.id })
            .then(function (outcome) {
                page.pendingId = "";
                // changed=false 不是失败：「已是最新」走 success 而非 error（上游同上）
                page._notify.show(
                    Theme.I18n.fmt(outcome && outcome.changed
                        ? "pluginsPage.toast.updated" : "pluginsPage.toast.upToDate",
                        { name: label }),
                    "", "success");
                reload();
            })
            .catch(function (err) {
                page.pendingId = "";
                var raw = (err && err.message) ? String(err.message) : String(err);
                // 标题＋专用描述行分离（上游 failure 是标题、describeError 是描述）。
                // 本端 actionError 只有一条，故拼成「标题：描述」两行文本展示。
                var detail = raw.indexOf("PLUGIN_UPDATE_NEEDS_REINSTALL") >= 0
                    ? Theme.I18n.tr("pluginsPage.toast.updateNeedsReinstall", "")
                    : (raw.indexOf("PLUGIN_UPDATE_UNSUPPORTED_SOURCE") >= 0
                       ? Theme.I18n.tr("pluginsPage.toast.updateUnsupportedSource", "")
                       : "");
                var head = Theme.I18n.fmt("pluginsPage.toast.updateFailed", { name: label });
                // 后端原文若就是那个码，不重复显示给用户
                var isBareCode = raw.indexOf("PLUGIN_UPDATE_") === 0;
                page.actionError = detail !== ""
                    ? head + "：" + detail
                    : (isBareCode ? head : head + "：" + raw);
            });
    }

    function doUninstall(entry) {
        page.pendingId = entry.id;
        page.actionError = "";
        Api.invoke("uninstall_plugin", { app: page.appType, id: entry.id })
            .then(function (outcome) {
                page.pendingId = "";
                if (!outcome || !outcome.changed) {
                    page.actionError = Theme.I18n.fmt("pluginsPage.toast.uninstallFailed", { name: page._name(entry) });
                    return;
                }
                reload();
            })
            .catch(function (err) {
                page.pendingId = "";
                page.actionError = (err && err.message ? err.message : String(err));
            });
    }

    function doRefreshMarkets() {
        page.actionError = "";
        Api.invoke("refresh_plugin_marketplaces", { app: page.appType })
            .then(function () { reload(); })
            .catch(function (err) {
                page.actionError = err && err.message ? err.message : String(err);
            });
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: Theme.Constants.spacing.l

        // ==================== 页头 ====================
        RowLayout {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.spacing.xxl
            Layout.rightMargin: Theme.Constants.spacing.xxl
            Layout.topMargin: Theme.Constants.spacing.l
            spacing: Theme.Constants.spacing.m

            ColumnLayout {
                spacing: 2
                Fluent.Label {
                    text: Theme.I18n.tr("pluginsPage.title", "插件")
                    type: Fluent.Enums.label.type_title
                    color: Fluent.Enums.textColor.primary
                }
                // V1.3 L 批第二批（L7）：文案键按应用功能位二选一、显示名用品牌名。
                // gateway 类应用（openclaw）的提示与 session 类不同。
                Fluent.Label {
                    text: page._restartNote()
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.textColor.secondary
                }
            }
            Item { Layout.fillWidth: true }

            // 视图切换（upstream SegmentedControl items :556-571 的 installed/discover 两项；
            // marketplaces 项本页未实现市场管理视图，故不加）。计数用真实长度：
            // viewDiscoverCount/viewInstalledCount 各带 {{count}} 插值。
            RowLayout {
                spacing: Theme.Constants.spacing.s
                visible: page.view !== ""

                Fluent.Button {
                    text: Theme.I18n.fmt("pluginsPage.viewInstalledCount",
                        { count: (page.entries || []).length })
                    style: page.view === "installed"
                        ? Fluent.Enums.button.style_primary
                        : Fluent.Enums.button.style_transparent
                    onClicked: page.switchView("installed")
                }
                Fluent.Button {
                    text: Theme.I18n.fmt("pluginsPage.viewDiscoverCount",
                        { count: page.availableEntries.length })
                    style: page.view === "discover"
                        ? Fluent.Enums.button.style_primary
                        : Fluent.Enums.button.style_transparent
                    onClicked: page.switchView("discover")
                }
                // V1.3 L1/L3：第三个视图「市场」。上游该入口受 features.marketplaces
                // 门控（App.tsx 侧与 :226 switchApp 的回落），本批七个应用里只有
                // claude/codex/grokbuild 三个为 true，故按位显隐。切到无市场能力的应用时
                // 若正停在该视图，switchApp 会把它拨回 installed（上游 :226-229 同款）。
                Fluent.Button {
                    visible: PluginApps.supports(page.appType, "marketplaces")
                    text: Theme.I18n.tr("pluginsPage.viewMarketplaces", "市场")
                    style: page.view === "marketplaces"
                        ? Fluent.Enums.button.style_primary
                        : Fluent.Enums.button.style_transparent
                    onClicked: page.switchView("marketplaces")
                }
            }
        }

        // ---- V1.3 L4：搜索行 ----
        // 上游 SearchField ＋ 计数在工具条右侧（PluginsPage.tsx:731-746）；本端工具条
        // 已满（应用按钮 ＋ 三视图 ＋ 重试），单独一行放在其下——与 MCP G2／Prompts P3
        // 两页的同款处理。计数文案键已在仓：有词→countFiltered{shown,count}，无词→count。
        RowLayout {
            Layout.fillWidth: true
            Layout.leftMargin: Theme.Constants.spacing.xxl
            Layout.rightMargin: Theme.Constants.spacing.xxl
            visible: page.view !== "marketplaces"
            spacing: Theme.Constants.spacing.m

            Fluent.LineEdit {
                id: searchField
                Layout.preferredWidth: 320
                inputType: Fluent.Enums.input.type_search
                placeholderText: Theme.I18n.tr("pluginsPage.searchPlaceholder", "搜索插件")
                onTextEdited: page.searchQuery = text
            }

            Components.AppButton {
                visible: page._searchNorm !== ""
                text: Theme.I18n.tr("common.clear", "清除")
                onClicked: {
                    searchField.text = "";
                    page.searchQuery = "";
                }
            }

            Fluent.Label {
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
                text: page._searchNorm !== ""
                      ? Theme.I18n.fmt("pluginsPage.countFiltered",
                          { shown: page._visibleForView().length,
                            count: page._totalForView() })
                      : Theme.I18n.fmt("pluginsPage.count",
                          { count: page._totalForView() })
            }
        }

        // ---- 应用筛选（仍在页头 RowLayout 内，故缩进与其原有位置一致）----
        // V1.3 L 批第二批：7 个按钮挤不下一行，改用 ComboBox（与 Prompts 页同批同款）。
        // model 用字符串数组（ProviderFormDialog.qml:289-293 先例），不假设对象形状。
        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Fluent.ComboBox {
                id: appPicker
                model: PluginApps.pluginApps.map(function (item) { return item.text; })
                Layout.preferredWidth: 220
                currentIndex: Math.max(0, PluginApps.indexOfApp(page.appType))
                onActivated: function (index) {
                    var item = PluginApps.pluginApps[index];
                    if (!item) return;
                    // upstream switchApp :222-229：换应用清空搜索并回到已安装视图
                    page.appType = item.key;
                    page.searchQuery = "";
                    page.view = "installed";
                    page.catalog = null;
                    page.reload();
                }
            }

            Item { Layout.fillWidth: true }

            Fluent.Button {
                text: Theme.I18n.tr("common.retry", "重试")
                enabled: !page.loading
                onClicked: page.reload()
            }
        }

    // ==================== 内容区 ====================
        Flickable {
            id: contentFlick
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: width
            boundsBehavior: Flickable.StopAtBounds

            ColumnLayout {
                id: contentCol
                width: contentFlick.width
                spacing: Theme.Constants.spacing.m

                // ---- V1.3 L 批第二批：CLI 未安装的**整页空态**（不是 toast）----
                // 上游 PluginsPage.tsx:495+637-646：loadError === PLUGIN_CLI_NOT_INSTALLED
                // 时整页换成 CenteredState（标题 cliMissingTitle ＋ 正文 cliMissingBody），
                // 而不是弹一条 toast——这是指挥官点名要求的处理方式。后端在
                // services/plugin_manager/mod.rs:377/398 返回裸串 "PLUGIN_CLI_NOT_INSTALLED"。
                // 排在通用读取失败块之前，且后者让位（互斥）。
                ColumnLayout {
                    id: cliMissingCol
                    Layout.fillWidth: true
                    Layout.alignment: Qt.AlignHCenter
                    visible: page._cliMissing
                    spacing: Theme.Constants.spacing.s

                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.fmt("pluginsPage.cliMissingTitle",
                            { app: PluginApps.displayName(page.appType) })
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.fmt("pluginsPage.cliMissingBody",
                            { app: PluginApps.displayName(page.appType) })
                        wrapMode: Text.Wrap
                        horizontalAlignment: Text.AlignHCenter
                        Layout.maximumWidth: 560
                        color: Fluent.Enums.textColor.secondary
                    }
                    Components.AppButton {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("common.retry", "重试")
                        enabled: !page.loading
                        onClicked: page.reload()
                    }
                }

                // ---- 读取失败（含「未注册的命令」错误态）----
                // CLI 未安装时由上面的专用空态接管，这里不重复显示。
                // PKG-plugins：手拼 Rectangle(getBgColor("error")) ＋ 三段居中 Label/Button
                // → Components.AppErrorNotice。标题句进 message、serde 原文进 detail
                // 可展开区；原有重试按钮走 retryText（接线 page.reload() 不变）。
                // ⚠ 可见性条件逐字保留（含 && !page._cliMissing）。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.errorMessage !== "" && !page._cliMissing
                    message: Theme.I18n.fmt("pluginsPage.loadFailed", { app: page.appType })
                    detail: page.errorMessage
                    retryText: Theme.I18n.tr("common.retry", "重试")
                    onRetryRequested: page.reload()
                }

                // ---- 操作失败条（可重试：重试即重新执行该动作，按钮文案沿用通用重试）----
                // PKG-plugins：同①换 AppErrorNotice。**severity 差异如实记录**：
                // 原块底色是 getBgColor("warning")（操作失败属警告级），而共用件内定
                // severity:"error" ⇒ 底色由淡黄转淡红。文案/可见性/重试接线逐字不变。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.actionError !== ""
                    // 原块底色是 getBgColor("warning") ⇒ 覆写 severity 保观感（红线 22）
                    severity: "warning"
                    message: page.actionError
                    // 失败原因多为环境类（CLI 未装/占用），重试 = 重读列表回到已知状态，
                    // 用户可对目标条目重新执行原操作。
                    retryText: Theme.I18n.tr("common.retry", "重试")
                    onRetryRequested: { page.actionError = ""; page.reload(); }
                }

                // ---- 加载态 ----
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.view === "installed"
                        && page.loading && page.entries === null && page.errorMessage === ""
                    text: Theme.I18n.fmt("pluginsPage.loading", { app: page.appType })
                    color: Fluent.Enums.textColor.secondary
                }

                // ---- V1.3 L4：搜索零命中的空态（与「库里真空」分开，两者文案不同）----
                ColumnLayout {
                    id: noMatchCol
                    Layout.fillWidth: true
                    Layout.alignment: Qt.AlignHCenter
                    visible: (page.view === "installed" || page.view === "discover")
                        && page._searchNorm !== "" && page._visibleForView().length === 0
                    spacing: Theme.Constants.spacing.s

                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.fmt("pluginsPage.noMatches",
                            { query: page.searchQuery.trim() })
                        wrapMode: Text.Wrap
                        horizontalAlignment: Text.AlignHCenter
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Components.AppButton {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("common.clear", "清除")
                        onClicked: {
                            searchField.text = "";
                            page.searchQuery = "";
                        }
                    }
                }

                // ---- 空态：还没有安装插件 ----
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.alignment: Qt.AlignHCenter
                    // V1.3 L4：有搜索词时改走「无匹配」分支（下方另一块），此处只管库里真空
                    visible: page.view === "installed"
                        && !page.loading && page.errorMessage === ""
                        && page.entries !== null && page.entries.length === 0
                        && page._searchNorm === ""
                    spacing: Theme.Constants.spacing.s

                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("pluginsPage.emptyInstalledTitle", "还没有安装插件")
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.fmt("pluginsPage.emptyInstalledBody", { app: page.appType })
                        color: Fluent.Enums.textColor.secondary
                    }
                }

                // ---- 插件列表 ----
                Repeater {
                    visible: page.view === "installed"
                    // V1.3 L4：迭代搜索过滤后的集合
                    model: page.view === "installed" ? page.installedVisible : []
                    // PKG-plugins：卡片三件套（radius.medium／cardColor／手算
                    // implicitHeight）→ Components.AppCard。color 经 Card alias
                    // （Card.qml:34-35）直转 ⇒ 视觉不变；高度沿用原公式
                    // （row.implicitHeight＋spacing.l），不设 autoHeight
                    // ⇒ 几何来源与改前完全一致。
                    delegate: Components.AppCard {
                        id: entryCard
                        required property var modelData
                        readonly property var entry: modelData
                        Layout.fillWidth: true
                        Layout.leftMargin: Theme.Constants.spacing.xxl
                        Layout.rightMargin: Theme.Constants.spacing.xxl
                        color: Fluent.Enums.cardColor
                        implicitHeight: row.implicitHeight + Theme.Constants.spacing.l

                        RowLayout {
                            id: row
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.leftMargin: Theme.Constants.spacing.l
                            anchors.rightMargin: Theme.Constants.spacing.l
                            spacing: Theme.Constants.spacing.m

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                RowLayout {
                                    spacing: Theme.Constants.spacing.s
                                    Fluent.Label {
                                        text: page._name(entryCard.entry)
                                        type: Fluent.Enums.label.type_body_strong
                                        color: Fluent.Enums.textColor.primary
                                    }
                                    Fluent.Label {
                                        visible: entryCard.entry.version != null && entryCard.entry.version !== ""
                                        text: entryCard.entry.version || ""
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                    }
                                    Fluent.Label {
                                        // scope 展示（{{scope}} 范围）；project/local 等只读范围提示由 upstream 文案承担
                                        visible: entryCard.entry.scope != null && entryCard.entry.scope !== ""
                                        text: Theme.I18n.fmt("pluginsPage.scope", { scope: entryCard.entry.scope || "" })
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                    }
                                }
                                Fluent.Label {
                                    visible: entryCard.entry.description != null && entryCard.entry.description !== ""
                                    text: entryCard.entry.description || ""
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                Fluent.Label {
                                    // 来源市场（无市场概念的为空串 → 不显示）
                                    visible: entryCard.entry.marketplace !== ""
                                    text: entryCard.entry.marketplace
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                            }

                            // 启用/禁用开关：manageable=false 的行禁用（upstream :131 注释——
                            // Claude Code 只管 user 范围）
                            Fluent.ToggleSwitch {
                                id: enableSwitch
                                checked: entryCard.entry.enabled === true
                                enabled: entryCard.entry.manageable === true
                                    && page.pendingId === ""
                                onToggled: page.doToggle(entryCard.entry, checked)
                            }

                            // 卸载：removable=false（旧缓存按 manageable）隐藏；先弹确认框
                            // V1.3 L2：更新按钮。上游放在 MoreHorizontal 下拉里并受
                            // canUpdate={features.update} 门控（:788/:1276-1279）；本端无下拉
                            // 组件 → 平铺为行内按钮，门控口径相同（与本页既有惯例一致）。
                            Fluent.Button {
                                visible: PluginApps.supports(page.appType, "update")
                                text: Theme.I18n.tr("pluginsPage.update", "更新")
                                enabled: page.pendingId === ""
                                onClicked: page.doUpdate(entryCard.entry)
                            }

                            Fluent.Button {
                                text: Theme.I18n.tr("pluginsPage.uninstall", "卸载")
                                visible: entryCard.entry.removable !== false
                                enabled: page.pendingId === ""
                                onClicked: {
                                    _uninstallTarget = entryCard.entry;
                                    _uninstallDlg.message = Theme.I18n.fmt(
                                        "pluginsPage.confirmUninstallBody", { app: page.appType });
                                    _uninstallDlg.open();
                                }
                            }
                        }
                    }
                }

                // ==================== 发现视图（Phase 5）====================
                // upstream：目录读取失败 → catalogLoadFailed；加载中 → loadingCatalog；
                // 空（都装好了）→ emptyDiscoverTitle/Body；条目行按 PluginEntry 字段显示，
                // installable=false 的行不给安装按钮而显示 notInstallable（:1294-1309）。

                // ---- 目录读取失败 ----
                // PKG-plugins：同①换 AppErrorNotice（标题句 message＋原文 detail＋retryText）。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.view === "discover" && page.catalogError !== ""
                    message: Theme.I18n.tr("pluginsPage.catalogLoadFailed", "读取市场目录失败")
                    detail: page.catalogError
                    retryText: Theme.I18n.tr("common.retry", "重试")
                    onRetryRequested: page.loadCatalog()
                }

                // ---- 目录加载态 ----
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.view === "discover" && page.catalogLoading
                        && page.catalogError === ""
                    text: Theme.I18n.fmt("pluginsPage.loadingCatalog", { app: page.appType })
                    color: Fluent.Enums.textColor.secondary
                }

                // ---- 发现空态 ----
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.view === "discover" && !page.catalogLoading
                        && page.catalogError === "" && page.catalog !== null
                        && page.availableEntries.length === 0
                        && page._searchNorm === ""
                    spacing: Theme.Constants.spacing.s

                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("pluginsPage.emptyDiscoverTitle", "没有可新装的插件")
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("pluginsPage.emptyDiscoverBody", "")
                        wrapMode: Text.Wrap
                        horizontalAlignment: Text.AlignHCenter
                        color: Fluent.Enums.textColor.secondary
                    }
                    Fluent.Button {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("pluginsPage.refreshCatalog", "刷新目录")
                        enabled: !page.catalogLoading
                        onClicked: page.loadCatalog()
                    }
                }

                // ---- 目录条目列表 ----
                Repeater {
                    // V1.3 L4：迭代搜索过滤后的集合
                    model: page.view === "discover" ? page.discoverVisible : []
                    // PKG-plugins：卡片三件套（radius.medium／cardColor／手算
                    // implicitHeight）→ Components.AppCard。color 经 Card alias
                    // （Card.qml:34-35）直转 ⇒ 视觉不变；高度沿用原公式
                    // （catRow.implicitHeight＋spacing.l），不设 autoHeight
                    // ⇒ 几何来源与改前完全一致。
                    delegate: Components.AppCard {
                        id: catalogCard
                        required property var modelData
                        readonly property var entry: modelData
                        Layout.fillWidth: true
                        Layout.leftMargin: Theme.Constants.spacing.xxl
                        Layout.rightMargin: Theme.Constants.spacing.xxl
                        color: Fluent.Enums.cardColor
                        implicitHeight: catRow.implicitHeight + Theme.Constants.spacing.l

                        RowLayout {
                            id: catRow
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.leftMargin: Theme.Constants.spacing.l
                            anchors.rightMargin: Theme.Constants.spacing.l
                            spacing: Theme.Constants.spacing.m

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                RowLayout {
                                    spacing: Theme.Constants.spacing.s
                                    Fluent.Label {
                                        text: page._name(catalogCard.entry)
                                        type: Fluent.Enums.label.type_body_strong
                                        color: Fluent.Enums.textColor.primary
                                    }
                                    Fluent.Label {
                                        visible: catalogCard.entry.version != null
                                            && catalogCard.entry.version !== ""
                                        text: catalogCard.entry.version || ""
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                    }
                                }
                                Fluent.Label {
                                    visible: catalogCard.entry.description != null
                                        && catalogCard.entry.description !== ""
                                    text: catalogCard.entry.description || ""
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                // 来源市场（无市场概念的为空串 → 不显示，同已安装行）
                                Fluent.Label {
                                    visible: catalogCard.entry.marketplace !== ""
                                    text: catalogCard.entry.marketplace
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                // 交给 CLI 的 id（确认框正文里 upstream 用 code 块展示同一信息）
                                Fluent.Label {
                                    text: catalogCard.entry.id || ""
                                    elide: Text.ElideMiddle
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.disabled
                                }
                            }

                            // installable=false：不给按钮，显示「不可安装」（upstream :1307-1310）
                            Fluent.Label {
                                visible: catalogCard.entry.installable === false
                                text: Theme.I18n.tr("pluginsPage.notInstallable", "不可安装")
                                type: Fluent.Enums.label.type_caption
                                color: Fluent.Enums.textColor.disabled
                            }

                            Fluent.Button {
                                visible: catalogCard.entry.installable !== false
                                text: page.pendingId === catalogCard.entry.id
                                    ? Theme.I18n.tr("pluginsPage.installing", "安装中…")
                                    : Theme.I18n.tr("pluginsPage.install", "安装")
                                enabled: page.pendingId === ""
                                onClicked: page.requestInstall(catalogCard.entry)
                            }
                        }
                    }
                }

                // ==================== V1.3 L1：市场管理视图 ====================
                // 上游 renderMarketplaces（PluginsPage.tsx:803-910）的三态结构：加载 →
                // 失败（带重试）→ 空态 → 列表。本批只做**只读列表 ＋ 增删接线**：
                // add/remove_plugin_marketplace 两条 backend 未注册，故调用形状先接好，
                // 报错照实显示（不伪装成功）。上游每条市场行还显示 location 与
                // removable=false 时隐藏移除按钮——这里一并照做。

                // ---- 市场视图：读取失败 ----
                // PKG-plugins：同①换 AppErrorNotice。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.view === "marketplaces" && page.marketsError !== ""
                    message: Theme.I18n.tr("pluginsPage.marketsLoadFailed", "读取插件市场失败")
                    detail: page.marketsError
                    retryText: Theme.I18n.tr("common.retry", "重试")
                    onRetryRequested: page.loadMarkets()
                }

                // ---- 市场视图：加载态 ----
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.view === "marketplaces" && page.marketsLoading
                        && page.marketsError === ""
                    text: Theme.I18n.fmt("pluginsPage.loading", { app: page.appType })
                    color: Fluent.Enums.textColor.secondary
                }

                // ---- 市场视图：工具行（添加市场 ＋ 刷新市场）----
                RowLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.view === "marketplaces"
                    spacing: Theme.Constants.spacing.m

                    Fluent.LineEdit {
                        id: marketSourceField
                        Layout.preferredWidth: 320
                        placeholderText: "owner/repo"
                        enabled: !page.addingMarket
                        text: page.marketSourceInput
                        onTextEdited: page.marketSourceInput = text
                    }
                    Components.AppButton {
                        primary: true
                        text: Theme.I18n.tr("pluginsPage.addMarketplace", "添加市场")
                        enabled: !page.addingMarket
                            && String(page.marketSourceInput).trim() !== ""
                        onClicked: page.addMarketplace()
                    }
                    Item { Layout.fillWidth: true }
                    // V1.3 L3：按 features.refresh 显隐（七个应用里 mcode 为 false）
                    Components.AppButton {
                        visible: PluginApps.supports(page.appType, "refresh")
                        text: Theme.I18n.tr("pluginsPage.refreshMarketplaces", "刷新市场")
                        enabled: !page.marketsLoading && !page.loading
                        onClicked: page.doRefreshMarkets()
                    }
                }
                // 「正在下载市场仓库」等待提示（上游 :1017-1021；仓库大时最长 5 分钟）
                Fluent.Label {
                    visible: page.addingMarket
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.textColor.secondary
                    text: Theme.I18n.tr("pluginsPage.addMarketplaceWaiting", "")
                }
                // 增删失败文案（命令未注册时也会走到这里——照实显示后端原文）
                Fluent.Label {
                    visible: page.marketActionError !== ""
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.statusLevel.getColor("warning")
                    text: page.marketActionError
                }

                // ---- 市场视图：空态 ----
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.view === "marketplaces" && !page.marketsLoading
                        && page.marketsError === "" && page.marketplaces !== null
                        && (page.marketplaces || []).length === 0
                    spacing: Theme.Constants.spacing.s

                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.tr("pluginsPage.emptyMarketsTitle", "还没有添加市场")
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Fluent.Label {
                        Layout.alignment: Qt.AlignHCenter
                        text: Theme.I18n.fmt("pluginsPage.emptyMarketsBody", { app: page.appType })
                        wrapMode: Text.Wrap
                        horizontalAlignment: Text.AlignHCenter
                        color: Fluent.Enums.textColor.secondary
                    }
                }

                // ---- 市场列表 ----
                Repeater {
                    model: page.view === "marketplaces" ? (page.marketplaces || []) : []
                    // PKG-plugins：卡片三件套（radius.medium／cardColor／手算
                    // implicitHeight）→ Components.AppCard。color 经 Card alias
                    // （Card.qml:34-35）直转 ⇒ 视觉不变；高度沿用原公式
                    // （mktRow.implicitHeight＋spacing.l），不设 autoHeight
                    // ⇒ 几何来源与改前完全一致。
                    delegate: Components.AppCard {
                        id: marketCard
                        required property var modelData
                        readonly property var market: modelData
                        Layout.fillWidth: true
                        Layout.leftMargin: Theme.Constants.spacing.xxl
                        Layout.rightMargin: Theme.Constants.spacing.xxl
                        color: Fluent.Enums.cardColor
                        implicitHeight: mktRow.implicitHeight + Theme.Constants.spacing.l

                        RowLayout {
                            id: mktRow
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.leftMargin: Theme.Constants.spacing.l
                            anchors.rightMargin: Theme.Constants.spacing.l
                            spacing: Theme.Constants.spacing.m

                            ColumnLayout {
                                Layout.fillWidth: true
                                spacing: 2

                                Fluent.Label {
                                    text: marketCard.market.name || ""
                                    type: Fluent.Enums.label.type_body_strong
                                    color: Fluent.Enums.textColor.primary
                                }
                                // 来源与位置（PluginMarketplace.source / .location，
                                // plugins.ts:143-148；两者都可能为 null → 不显示）
                                Fluent.Label {
                                    visible: marketCard.market.source != null
                                        && marketCard.market.source !== ""
                                    text: marketCard.market.source
                                    elide: Text.ElideMiddle
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                Fluent.Label {
                                    visible: marketCard.market.location != null
                                        && marketCard.market.location !== ""
                                    text: marketCard.market.location
                                    elide: Text.ElideMiddle
                                    Layout.fillWidth: true
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.disabled
                                }
                            }

                            // removable=false 的市场不给移除按钮（上游 :967 的确认框也带此门控）
                            Fluent.Button {
                                visible: marketCard.market.removable !== false
                                text: Theme.I18n.tr("pluginsPage.removeMarketplace", "移除")
                                enabled: !page.addingMarket && !page.marketsLoading
                                onClicked: {
                                    page._removeMarketTarget = marketCard.market;
                                    _removeMarketDlg.open();
                                }
                            }
                        }
                    }
                }

                // ---- 市场行摘要（已安装视图底部的旧有入口，保持不动）----
                RowLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    visible: page.view === "installed"
                        && !page.loading && page.errorMessage === "" && page.marketplaces !== null

                    Fluent.Label {
                        text: (page.marketplaces || []).length + " " + Theme.I18n.tr("pluginsPage.viewMarketplaces", "市场")
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Item { Layout.fillWidth: true }
                    // V1.3 L3：两个入口都按功能位显隐（与上方视图按钮、市场视图内按钮同口径）
                    Components.AppButton {
                        visible: PluginApps.supports(page.appType, "refresh")
                        text: Theme.I18n.tr("pluginsPage.refreshMarketplaces", "刷新市场")
                        enabled: !page.loading
                        onClicked: page.doRefreshMarkets()
                    }
                    // 直达市场视图（替代「只能看数量」的旧状态）。文案复用第三个视图按钮
                    // 的同一键——仓内没有 manageMarkets 这样的专用键，不新造。
                    Components.AppButton {
                        visible: PluginApps.supports(page.appType, "marketplaces")
                        text: Theme.I18n.tr("pluginsPage.viewMarketplaces", "市场")
                        onClicked: page.switchView("marketplaces")
                    }
                }
            }
        }

        // 滚动条取舍：route-smoke 实测 QtQuick.Controls.Basic 的 attached ScrollBar
        // 在真实进程解析为 Non-existent attached object（与 UsagePage 同根因）。
        // 回退方案 = 不带 attached ScrollBar，纯 Flickable。
    }

    // ==================== 安装确认（保留给 confirmInstall=true 的应用） ====================
    // claude/codex 的 features.confirmInstall=false（plugins.ts:26/33），故当前路径
    // 不弹框；扩到 grokbuild/openclaw/pi 时把 requestInstall 改为
    // { _installTarget = entry; _installDlg.open(); }。
    Components.ConfirmDialog {
        id: _installDlg
        title: _installTarget
            ? Theme.I18n.fmt("pluginsPage.confirmInstallTitle", { name: page._name(_installTarget) })
            : ""
        message: _installTarget
            ? Theme.I18n.fmt("pluginsPage.confirmInstallBody", { app: page.appType })
            : ""
        level: Fluent.Enums.statusLevel.info
        onConfirmed: {
            if (_installTarget) page.doInstall(_installTarget);
            _installTarget = null;
        }
        onDismissed: _installTarget = null
    }

    // ==================== 卸载确认 ====================
    property var _uninstallTarget: null
    Components.ConfirmDialog {
        id: _uninstallDlg
        title: _uninstallTarget ? Theme.I18n.fmt("pluginsPage.confirmUninstallTitle", { name: page._name(_uninstallTarget) }) : ""
        onConfirmed: {
            if (_uninstallTarget) page.doUninstall(_uninstallTarget);
            _uninstallTarget = null;
        }
        onDismissed: _uninstallTarget = null
    }

    // ==================== V1.3 L1：移除市场确认 ====================
    // 上游 :965-975 同款：标题带市场名、正文说明「不再列出该市场的插件、已装的也可能
    // 被一并卸载」。两个文案键均已在仓（confirmRemoveMarketTitle/Body）。
    Components.ConfirmDialog {
        id: _removeMarketDlg
        title: page._removeMarketTarget
            ? Theme.I18n.fmt("pluginsPage.confirmRemoveMarketTitle",
                { name: page._removeMarketTarget.name || "" })
            : ""
        message: page._removeMarketTarget
            ? Theme.I18n.fmt("pluginsPage.confirmRemoveMarketBody", { app: page.appType })
            : ""
        confirmText: Theme.I18n.tr("pluginsPage.removeMarketplace", "移除")
        level: Fluent.Enums.statusLevel.error
        onConfirmed: {
            if (page._removeMarketTarget) page.removeMarketplace(page._removeMarketTarget);
            page._removeMarketTarget = null;
        }
        onDismissed: page._removeMarketTarget = null
    }
}