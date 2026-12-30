import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../theme" as Theme
import "../../components" as Components
import "./mock.js" as Mock
import "./cliInstall.js" as CliTools
import PrismQML as Fluent

// 应用页（Phase 3D）。对照上游 src/components/apps/AppsPage.tsx 的最小可运行子集。
//
// 数据来源（核对上游源码，非猜测）：
//   应用清单+能力位 = 前端静态数据 src/config/appSpecs.ts APP_IDS/APP_SPECS
//   （shared/catalog/appSpecs.json 同源；此处内嵌 19 个 AppId 与能力位摘要）。
//   「在侧栏显示」= settings.visibleApps（get_settings/save_settings，
//   Record<AppId,bool>，types.ts:341；默认全 true）。
//   安装状态类命令（list_tool_installations/get_*_desktop_status 等）本轮不消费。
//
// 点击卡片 → signal appRequested(appId)，供外壳把路由切到对应
// app:<appId> 供应商页槽位（AppShell.pageSourceFor 已有该约定）。
Item {
    id: page

    property var apps: []              // [{id, name, caps}]
    property var visibleApps: ({})     // appId -> bool
    property string loadError: ""
    property bool loading: false
    property string query: ""

    signal appRequested(string appId)

    // 内嵌静态目录：AppId 值 + zh.json apps.* 显示名 + appSpecs 能力位摘要
    // （prompts/mcp/skills/desktopApp 四个代表性能力位，其余见 appSpecs.json）。
    readonly property var appCatalog: [
        { id: "claude",         name: "Claude Code",          prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "claude-desktop", name: "Claude Desktop",  prompts: false, mcp: false, skills: false, desktopApp: true },
        { id: "codex",          name: "Codex",           prompts: true,  mcp: true,  skills: true,  desktopApp: true },
        { id: "gemini",         name: "Gemini CLI",          prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "grokbuild",      name: "Grok Build",      prompts: false, mcp: true,  skills: false, desktopApp: false },
        { id: "opencode",       name: "OpenCode",        prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "openclaw",       name: "OpenClaw",        prompts: false, mcp: false, skills: false, desktopApp: false },
        { id: "hermes",         name: "Hermes",          prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "pi",             name: "Pi",              prompts: false, mcp: true,  skills: false, desktopApp: false },
        { id: "mcode",          name: "MiniMax Code",    prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "kimi",           name: "Kimi Code",            prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "dsh",            name: "DeepSeek Harness",             prompts: true,  mcp: true,  skills: true,  desktopApp: false },
        { id: "agy",            name: "Antigravity",     prompts: false, mcp: true,  skills: false, desktopApp: true },
        { id: "omp",            name: "Oh My Pi",        prompts: false, mcp: true,  skills: false, desktopApp: false },
        { id: "copilot",        name: "Copilot CLI",     prompts: false, mcp: false, skills: false, desktopApp: false },
        { id: "workbuddy",      name: "WorkBuddy",       prompts: false, mcp: true,  skills: false, desktopApp: false },
        { id: "codebuddy",      name: "CodeBuddy CLI",       prompts: false, mcp: false, skills: false, desktopApp: false },
        { id: "zcode",          name: "ZCode",           prompts: false, mcp: true,  skills: false, desktopApp: false },
        { id: "qoder",          name: "Qoder CLI",           prompts: false, mcp: true,  skills: false, desktopApp: false }
    ]

    function load() {
        loading = true;
        loadError = "";
        Api.invoke("get_settings").then(function (settings) {
            var va = {};
            // 默认全 true（上游 DEFAULT_VISIBLE_APPS）
            for (var i = 0; i < page.appCatalog.length; ++i)
                va[page.appCatalog[i].id] = true;
            if (settings && settings.visibleApps) {
                for (var k in settings.visibleApps)
                    va[k] = settings.visibleApps[k] !== false;
            }
            page.visibleApps = va;
            // V1.3 K 批：qoder 卡片要按这两项决定探测哪个工具（toolIdOf）
            page.qoderEditionSetting = (settings && typeof settings.qoderEdition === "string")
                                       ? settings.qoderEdition : "";
            page.languageSetting = (settings && typeof settings.language === "string")
                                   ? settings.language : "";
            page.apps = page.appCatalog.slice();
            page.loading = false;
        }).catch(function (e) {
            page.loading = false;
            page.loadError = e && e.message ? e.message : String(e);
        });
    }

    readonly property var filtered: {
        var q = page.query.trim().toLowerCase();
        var out = [];
        for (var i = 0; i < page.apps.length; ++i) {
            var a = page.apps[i];
            if (q !== "" && a.name.toLowerCase().indexOf(q) < 0 && a.id.indexOf(q) < 0) continue;
            out.push(a);
        }
        return out;
    }

    function setVisible(appId, visible) {
        // 至少留一个应用在侧栏（对齐上游 AppsPage.tsx:470-472）
        var count = 0;
        for (var k in page.visibleApps) if (page.visibleApps[k]) ++count;
        if (!visible && count <= 1) return;
        var prev = JSON.parse(JSON.stringify(page.visibleApps));
        var next = JSON.parse(JSON.stringify(page.visibleApps));
        next[appId] = visible;
        page.visibleApps = next;
        Theme.AppEvents.emit("visible-apps-changed", next);
        // 整对象回传（settings 原样保留策略同 settings 页）：
        // save_settings { settings }，settings 里只带本页受管字段会抹掉其他键——
        // 因此保留 load 时拿到的完整对象不可行（load 未存底），这里显式合并可见性。
        Api.invoke("save_settings", { settings: { visibleApps: next } })
            .catch(function (e) {
                // 失败回滚显示并报错，同时撤回侧栏的乐观显隐
                page.visibleApps = prev;
                Theme.AppEvents.emit("visible-apps-changed", prev);
                page.loadError = e && e.message ? e.message : String(e);
            });
    }

    // ==================== V1.3 H 批：桌面版接入状态 ====================
    // is_desktop_app_installed {app, workbuddyEdition?} → bool
    // （backend host/mod.rs:902-905 → args.rs:341-344 camelCase {app,
    // workbuddyEdition}；commands/config.rs:171-186——app 只接受
    // workbuddy/zcode，其它值原命令即报错）。上游消费点 getDesktopAppStatus
    // （hooks/useAppDisplayOrder.ts:26-48）：connected＝配置文件在不在
    // （get_config_status.exists）、installed＝connected || 应用本体在、
    // appFound＝本体在。ZCode/WorkBuddy 两卡在 AppsPage.tsx:643-664/:665+
    // 用它决定「已接入/未接入」文案与安装按钮可见性。本端卡片无安装按钮
    // （README 既有说明），故只接状态文案。
    // CLI 首选取数不在本页：它在 CliInstallSection.qml 里（H 批因「没有安装行、
    // 写了函数也没触发点」而删除，K 批的面板补上了触发点）。本页只保留
    // toolIdOf 映射与展开态。三条命令已于第十九批注册，见 README「V1.3 L 批」。
    property var desktopStatus: ({})     // appId -> {connected, installed, appFound}

    // ==================== V1.3 K 批：CLI 安装面板 ====================
    // 每个 appId 的安装面板展开态。上游 expanded 是整页一个布尔（AppsPage.tsx:219
    // useToolManagement(expanded, qoderTool)），本端按卡片逐个展开——一屏 19 张卡，
    // 全展开会把网格拉得过长。
    property var installPanels: ({})
    // settings 里决定 qoder 卡片对应哪个工具的两项（下游 toolIdOf 用）
    property string qoderEditionSetting: ""
    property string languageSetting: ""

    Component.onCompleted: {
        Mock.ensureRegistered(Api);
        load();
        loadDesktopStatuses();
    }

    onVisibleChanged: {
        if (visible) loadDesktopStatuses();
    }

    /**
     * appId → 该卡在 list_tool_installations / get_preferred_tool_installation 里
     * 用的工具 ID。只有 qoder 一名多工具：上游 ROW_BY_APP 把 qoder/qodercn 两个工具
     * 都映到同一个 app id（useToolManagement.ts:237-238），再按设置里的
     * qoderEdition 二选一（config/qoder.ts:20-22；edition 取值 lowercase
     * "global"|"cn"，backend settings.rs:30-35）。缺省规则同 qoderEdition()：
     * 中文界面默认国内版、其余默认国际版（config/qoder.ts:7-16）。
     * 非 CLI 应用返回空串（claude-desktop / workbuddy / zcode 三个纯桌面应用）。
     */
    function toolIdOf(appId) {
        if (appId === "claude-desktop" || appId === "workbuddy"
            || appId === "zcode") return "";
        if (appId !== "qoder") return appId;
        var edition = page.qoderEditionSetting;
        if (edition === "cn" || edition === "global") return edition === "cn" ? "qodercn" : "qoder";
        var language = page.languageSetting.toLowerCase();
        return language.indexOf("zh") === 0 ? "qodercn" : "qoder";
    }

    function toggleInstallPanel(appId) {
        var next = JSON.parse(JSON.stringify(page.installPanels));
        next[appId] = (next[appId] !== true);
        page.installPanels = next;
    }

    function loadDesktopStatuses() {
        // 只对 workbuddy / zcode 发探测（is_desktop_app_installed 的合法值域）；
        // connected 走 get_config_status {app}（config.rs:1413-1418 {exists,path}）。
        // 两条都失败不影响页面（状态缺省＝未知，不画状态行）。
        ["workbuddy", "zcode"].forEach(function (appId) {
            var entry = {};
            Promise.all([
                Api.invoke("get_config_status", { app: appId })
                    .then(function (st) { return !!(st && st.exists); })
                    .catch(function () { return null; }),
                Api.invoke("is_desktop_app_installed", { app: appId })
                    .catch(function () { return null; })
            ]).then(function (results) {
                var connected = results[0];
                var appFound = results[1];
                if (connected === null && appFound === null) return;
                entry.connected = connected === true;
                entry.appFound = appFound === true;
                // installed ＝ config.exists || appFound（useAppDisplayOrder.ts:44）
                entry.installed = entry.connected || entry.appFound;
                var next = JSON.parse(JSON.stringify(page.desktopStatus));
                next[appId] = entry;
                page.desktopStatus = next;
            });
        });
        loadCompanionDesktopStatuses();
    }

    // ==================== agy / dsh 桌面版状态（V1.3 追加批） ====================
    // 上游 AppsPage.tsx:361-374 两个 useQuery（get_agy_desktop_status /
    // get_dsh_desktop_status，**均无参**，settings.ts:155-161），消费点：
    //   :757-761 「已安装」分区的子行过滤——section==="installed" 且未装 ⇒ 不显示；
    //   :1010-1011 isAppInstalled 的回落——CLI 未装时以桌面版 installed 为准。
    // 本端对应物：desktopStatus 表加两个条目（形状对齐上游 DesktopAppStatus
    // {supported,installed,running?}），卡片状态行按 installed 画「已安装/未安装」；
    // 查询失败按未安装处理、不弹错（指挥官要求；上游 isPending 期同样什么都不画）。
    readonly property var companionDesktopApps: ["agy", "dsh"]

    function loadCompanionDesktopStatuses() {
        companionDesktopApps.forEach(function (appId) {
            var cmd = appId === "agy" ? "get_agy_desktop_status"
                                      : "get_dsh_desktop_status";
            Api.invoke(cmd)
                .catch(function () { return null; })     // 失败＝按未安装，不弹错
                .then(function (status) {
                    var entry = {
                        supported: !!(status && status.supported),
                        installed: !!(status && status.installed),
                        running: !!(status && status.running),
                    };
                    var next = JSON.parse(JSON.stringify(page.desktopStatus));
                    next[appId] = entry;
                    page.desktopStatus = next;
                });
        });
    }

    // ==================== UI ====================
    ColumnLayout {
        anchors.fill: parent
        spacing: Fluent.Enums.spacing.xl
        Layout.topMargin: Theme.Constants.contentPadding
        // 【D-MARGIN 口径统一】左右留白 24px（Theme.Constants.contentPadding，
        // 上游各页 px-6＝24px 同款；本仓 McpPage/SkillsPage 的 toolRow、
        // ProvidersPage D-MARGIN 均此口径）。为什么加在顶层子项而不是根容器：
        // ColumnLayout 派生自 Item、**没有 padding 属性**（route-smoke 实测六页
        // 全报 "Cannot assign to non-existent property rightPadding"）；能承载
        // padding 的是 Flow/Control 系子项自身，布局子项则用 Layout.* 附件。

        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.l

            // 页内大标题删除（2026-12-29 壳层统一页头已带「应用」标题，见
            // AppShell.qml headerFor——与 Plugins 页同款处置）。搜索与刷新保持原位。
            Item { Layout.fillWidth: true }

            Fluent.LineEdit {
                Layout.preferredWidth: 260
                // 【右缘裁切单·审查 B-1】只写 preferredWidth 挡不住 RowLayout 把
                // 富余宽度分给本项（实测被拉到 ~1075，占位 Item 反而没吃到）；
                // 加上限即恢复「260 定宽＋富余留白」的设计意图。
                Layout.maximumWidth: 260
                inputType: Fluent.Enums.input.type_search
                placeholderText: "搜索应用"
                onTextEdited: page.query = text
            }

            Fluent.Button { text: "刷新"; onClicked: page.load() }
        }

        Fluent.Label {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            text: "在这里选择在侧栏显示哪些应用；点击卡片进入对应供应商页。安装/升级管理见后续版本。"
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.caption
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // 错误态（PKG-apps：手拼红字 Label → Components.AppErrorNotice；文案与
        // 可见性条件不变；原有重试按钮走共用件 retryText（接线 page.load() 不变））
        ColumnLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.loadError !== ""
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true

            // 审计①：loadError 源自 catch(e).message（:79/:108）⇒ 机器原文，
            // 按 D6 判据拆——提示句留 message、原文进 detail。可见性与重试接线不变。
            Components.AppErrorNotice {
                Layout.fillWidth: true
                message: "加载失败"
                detail: page.loadError
                retryText: "重试"
                onRetryRequested: page.load()
            }
        }

        // 空态
        Fluent.Label {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: !page.loading && page.loadError === "" && page.filtered.length === 0
            text: page.query.trim() !== "" ? "没有匹配的应用。" : "应用目录为空。"
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // 卡片网格（Flow 自动换行）
        Fluent.ScrollArea {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: page.loadError === "" && page.filtered.length > 0

            Flow {
                id: cardFlow
                width: parent ? parent.width : 0
                spacing: Fluent.Enums.spacing.xl

                // 卡片宽度自适应内容区（用户截图实证固定 300 致 1280 宽下右侧 ~300px 留白白浪费）：
                // 列数 = floor((可用宽 + 间距)/(基础卡宽 300 + 间距))，上限 4 防超密，下限 2 保可读。
                readonly property real _availableWidth: width - Theme.Constants.contentPadding * 2
                readonly property int _columnCount: Math.max(2, Math.min(4, Math.floor((_availableWidth + Fluent.Enums.spacing.xl) / (300 + Fluent.Enums.spacing.xl))))
                readonly property real _cardWidth: (_availableWidth - spacing * (_columnCount - 1)) / _columnCount

                Repeater {
                    model: page.filtered

                    delegate: Components.AppCard {
                        id: card
                        required property int index
                        required property var modelData

                        // 取 modelData 而非 filtered[index]：filtered 被整体替换时，旧
                        // delegate 销毁前绑定会先重算，index 越界 ⇒ undefined（同
                        // SessionsPage 会话行 2026-12-27 的修法）。
                        readonly property var app: modelData

                        width: cardFlow._cardWidth
                        // PKG-apps：手拼 Rectangle(radius/bgMedium/borderLight＋整卡
                        // MouseArea) → Components.AppCard（clickEnabled+clicked()）。
                        // 高度沿用原公式 col.implicitHeight＋固定内边距；AppCard 非
                        // header 形态 contentLoader 上下边距＝contentPadding(默认 l)，
                        // 故 +xxl 换算成 +2*spacing.l 保几何不变。
                        height: col.implicitHeight + Fluent.Enums.spacing.l * 2
                        clickEnabled: true
                        onClicked: page.appRequested(card.app.id)

                        ColumnLayout {
                            id: col
                            // 🔴 R1 修复（2026-12-25 指挥官比图定位）：原写 Layout.fillWidth——
                            // 但 Card 的内容容器是 **Item 不是 Layout**（Card.qml:252 contentLoader），
                            // Layout 附加属性对它无效 ⇒ col 拿不到宽度上限：文本不换行溢出卡外、
                            // 徽标前的弹簧失效致徽标漂移。非 autoHeight 形态下 contentLoader
                            // 按 anchors 撑满（Card.qml:256-263），正确写法是 anchors.fill: parent
                            // ——与改前 Rectangle 时代的原写法一致；内边距由 contentLoader 的
                            // anchors.margins: contentPadding（默认 l）承担，不另加 margins。
                            anchors.fill: parent
                            spacing: Fluent.Enums.spacing.m

                            RowLayout {
                                Layout.fillWidth: true
                                spacing: Fluent.Enums.spacing.s

                                Fluent.Label {
                                    Layout.fillWidth: true
                                    elide: Text.ElideRight
                                    text: card.app.name
                                    font.pixelSize: Fluent.Enums.typography.subtitle
                                    font.bold: true
                                }

                                // 在侧栏显示开关（card-exempt: pill 药丸徽标非卡片容器，
                                // 且自带独立 MouseArea 点击区；Tag/Badge 无该交互形态）
                                Rectangle {
                                    implicitWidth: visText.implicitWidth + Fluent.Enums.spacing.xl
                                    implicitHeight: visText.implicitHeight + Fluent.Enums.spacing.s
                                    radius: Fluent.Enums.radius.pill
                                    color: (page.visibleApps[card.app.id] !== false)
                                           ? Fluent.Enums.stateColor.selected
                                           : Fluent.Enums.stateColor.track
                                    Fluent.Label {
                                        id: visText
                                        anchors.centerIn: parent
                                        text: (page.visibleApps[card.app.id] !== false) ? "侧栏中" : "已隐藏"
                                        font.pixelSize: Fluent.Enums.typography.captionCompact
                                        customTextColor: Fluent.Enums.secondaryForeground
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        acceptedButtons: Qt.LeftButton
                                        onClicked: page.setVisible(card.app.id,
                                                                  page.visibleApps[card.app.id] === false)
                                    }
                                }
                            }

                            Fluent.Label {
                                text: card.app.id
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                font.family: Fluent.Enums.fontMonospace
                                customTextColor: Fluent.Enums.tertiaryForeground
                            }

                            // V1.3 H 批：WorkBuddy / ZCode 两卡的接入状态行
                            // （上游 useAppDisplayOrder.ts:26-48 getDesktopAppStatus
                            // ＋ AppsPage.tsx:650-652/:678-680 渲染；文案
                            // appsPage.desktopConnected「已接入」/
                            // desktopNotConnected「未接入」。状态未知（两条命令
                            // 都失败）时不显示，与上游 isPending 期一致）。
                            // V1.3 追加批：agy / dsh 两卡走同一行但语义是「已安装/
                            // 未安装」（上游 :757-761/:1010-1011 用 installed 做
                            // 过滤与回落；本端没有分区概念，落在卡片上呈现）。
                            Fluent.Label {
                                readonly property var st: page.desktopStatus[card.app.id]
                                readonly property bool companion:
                                    page.companionDesktopApps.indexOf(card.app.id) >= 0
                                // ⚠ v1200 真机修复（v1200 route-judge 报 :381/:384）：
                                // `visible` 挡得住显示、**挡不住 text 绑定求值**——st 为
                                // undefined（状态还没回来／该应用无条目）时读 st.installed /
                                // st.connected 直接抛 TypeError。故 text 内部先判空。
                                visible: st !== undefined && st !== null
                                text: (st === undefined || st === null) ? ""
                                      : (companion
                                         ? (st.installed
                                            ? Theme.I18n.tr("appsPage.installAlreadyInstalled", "已安装")
                                            : Theme.I18n.tr("common.notInstalled", "未安装"))
                                         : (st.connected
                                            ? Theme.I18n.tr("appsPage.desktopConnected", "")
                                            : Theme.I18n.tr("appsPage.desktopNotConnected", "")))
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                customTextColor: Fluent.Enums.secondaryForeground
                            }

                            RowLayout {
                                id: capsRow
                                spacing: Fluent.Enums.spacing.s
                                readonly property string caps: {
                                    var parts = [];
                                    if (card.app.prompts) parts.push("提示词");
                                    if (card.app.mcp) parts.push("MCP");
                                    if (card.app.skills) parts.push("Skills");
                                    if (card.app.desktopApp) parts.push("桌面版");
                                    return parts.join(" · ");
                                }
                                visible: capsRow.caps !== ""
                                Fluent.Label {
                                    text: capsRow.caps
                                    elide: Text.ElideRight
                                    Layout.fillWidth: true
                                    font.pixelSize: Fluent.Enums.typography.caption
                                    customTextColor: Fluent.Enums.secondaryForeground
                                }

                                // V1.3 K 批：安装列表面板的入口（上游「管理」，
                                // AppsPage.tsx:2140-2152 的 more 菜单里一项）。
                                // 只有 CLI 偏好白名单里的工具才有面板——其余工具的
                                // get_preferred_tool_installation 恒回 supported:false
                                // （backend misc.rs:2879-2887 supports_cli_preference），
                                // 画出来只会是一句「无可用 CLI」。
                                Fluent.Button {
                                    visible: CliTools.supportsPreference(card.app.id)
                                    text: Theme.I18n.tr("appsPage.manageInstallations", "管理")
                                    style: Fluent.Enums.button.style_transparent
                                    onClicked: page.toggleInstallPanel(card.app.id)
                                }
                            }

                            // V1.3 K 批：CLI 安装面板（最小版）。展开即拉
                            // list_tool_installations + get_preferred_tool_installation。
                            // 上游是工具行下方常开的区块（AppsPage.tsx:1927 起）＋菜单项
                            // 「管理」控制 expanded（:2145-2147）；本端卡片网格没有那个
                            // 菜单容器，故用同一个「管理」按钮直接切换展开态。
                            //
                            // **卡片高度按最宽内容算**：Rectangle.height 绑 col.implicitHeight
                            // ＋固定内边距（:235），而本区块的可见性只挂在自己的 visible 上、
                            // 不参与 col 的高度——面板展开后会把自身撑出卡片边界。故把
                            // 「展开时的额外高度」加进 height。上游无此问题：它的安装列表在
                            // AppRow 之外的独立 section 里（:2098-2106 footer 之后），不占行高。
                            // ⚠ 2026-12-29 卡顿根因修复：旧形态是每张卡片**常驻一个**
                            //   CliInstallSection（48.9KB QML，含 onCompleted 即发三条
                            //   后端调用＋事件订阅），19 张卡同时实例化＝首进应用页数秒
                            //   主线程卡顿（用户截图实证）。改 Loader 按需异步：未展开
                            //   零实例；展开时才建组件并触发其取数链，收起即销毁。
                            //   asynchrounous 让编译不进主线程关键路径。
                            Loader {
                                id: installLoader
                                active: page.installPanels[card.app.id] === true
                                asynchronous: true
                                sourceComponent: cliInstallComp
                            }
                            Component {
                                id: cliInstallComp
                                CliInstallSection {
                                    // ⚠ v1200 真机修复的教训保留：delegate 无 toolId 成员，
                                    // 必须经 page.toolIdOf() 映射（qoder 双工具 edition 判定在内）。
                                    tool: page.toolIdOf(card.app.id)
                                    appId: card.app.id
                                }
                            }

                            // 卡片高度补偿：Loader 激活时优先用实装组件的隐式高；
                            // 刚切换（组件尚未创建完）时退到常量估算值防布局跳动归零。
                            readonly property int panelExtraHeight:
                                page.installPanels[card.app.id] === true
                                ? (installLoader.item
                                   ? installLoader.item.implicitHeight + Theme.Constants.spacing.m * 2
                                   : 96)
                                : 0
                        }
                    }
                }
            }
        }
    }
}