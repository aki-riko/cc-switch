// TrayPanel — 托盘弹出面板 MVP（独立小窗口，非主 AppShell 子页）。
//
// 数据契约（命令名照抄上游 src/tray-panel/api.ts 的 trayPanelApi；禁猜已核对）：
//   Api.invoke("tray_panel_state")                              → TrayPanelState
//     （api.ts:157 `state: () => invoke<TrayPanelState>("tray_panel_state")`；
//       TrayPanelState{problems[],feedback,apps:PanelApp[],lightweight,quitHint}
//       字段对照 api.ts:66-113）
//   Api.invoke("tray_panel_action", { id })                     → void
//     （底部按钮上游即 action("show_main") / action("quit")——TrayPanel.tsx:1583/1590；
//       本面板另发同名信号 openMainRequested/quitRequested 供宿主托盘接线，
//       两路并存：signal 给宿主自接线，action 保持与上游同链路）
//   UsageTab 等价页数据（lib/api/usage.ts 原文）：
//   Api.invoke("get_usage_summary", { startDate, endDate })     → UsageSummary
//     （UsageTab.tsx:91 usageApi.getUsageSummary(startDate, endDate)；
//       入参键 startDate/endDate camelCase 原样传，可空=全量）
//
// MVP 取舍（README 有完整对照）：面板体只渲染 apps[].name/current/rows 勾选行与
// quota.lines 文本（PanelQuota/PanelRow 完整交互——搜索、切换、配置子卡——留后续）；
// UsageTab 等价页为 summary 数字卡片简化版（趋势图/范围选择器留后续）。
//
// 错误态：tray_panel_state / get_usage_summary reject → 各自区域错误提示 + 重试；
// 空态：apps 为空 → 「暂无可用技能」式 EmptyState。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../lib/api.js" as Api
import "../components" as Components
import "../theme" as Theme
import "./mock.js" as Mock

Item {
    id: control

    // ==================== Signals（供宿主托盘接线） ====================
    signal openMainRequested()
    signal quitRequested()

    // ==================== B4 事件订阅（tray-refresh-requested） ====================
    // backend 的 update_tray_menu 在 headless 下改为发 B4 事件
    // `tray-refresh-requested`（payload 无或 {}，恒返 true）。**面板收得到的依据**：
    //   · rust-host/src/main.rs:792-793 install_event_emitter 后 register_object
    //     ("backend")，早于任何 load_root；
    //   · 面板小窗是**同一个 QML 引擎**里的另一次 load_root（tray.rs:200
    //     `with_app(|app| app.load_root(&path))`），不是新引擎 ⇒ 上下文属性
    //     `backend` 同样可见；
    //   · 既有证据：面板壳 rust-host/qml/tray_panel_shell.qml:41-47 的 trayBridge
    //     正用 `typeof backend !== "undefined"` 探测并调 backend.trayRequest(...)。
    // ⇒ 与 App.qml apiBridge 同款接线（Connections 具名属性 + ignoreUnknownSignals），
    //   订阅建于既有 onCompleted、退订于新增 onDestruction。
    property QtObject eventBridge: QtObject {
        readonly property var backendOrNull: typeof backend !== "undefined" ? backend : null

        property Connections conn: Connections {
            target: control.eventBridge.backendOrNull
            ignoreUnknownSignals: true

            function onEvent(name, payloadJson) {
                Api._dispatchEvent(String(name), String(payloadJson))
            }
        }
    }

    // 【api.js 显式注入，2026-12-25】托盘面板是**另一个 QML 根**（宿主对
    // tray_panel_shell.qml 单独 load_root，tray.rs:200），而 lib/api.js 是
    // `.pragma library`——同一个模块实例、同一份 `_backend`，但主窗那次注入
    // 发生在**主窗进程内**的同一引擎里，且面板小窗可能在主窗之前打开
    // （托盘常驻场景），故本组件必须自己接线，不能指望 App.qml 已经调过。
    // setBackend 幂等：后到者以同一对象覆盖，无副作用。
    // 时机＝本根 onCompleted 首句，早于同块内的 load()（见 :331 起）。
    Component.onCompleted: {
        Api.setBackend(typeof backend !== "undefined" ? backend : null)
        Mock.ensureRegistered(Api)
        control.load()
        // 事件订阅放在 load() 之后：首屏拉取不依赖订阅就绪，顺序与既有一致。
        control._offTrayRefresh = Api.onEvent("tray-refresh-requested", function () {
            // 后端只说「该刷了」，不带 payload ⇒ 重拉权威状态（load 自带 loading 态）。
            control.load()
        })
    }

    property var _offTrayRefresh: null

    // ==================== Internal State ====================
    property var _panelState: null       // TrayPanelState；null=未加载
    property bool _loading: false
    property int _tabIndex: 0            // 0=配置（provider 摘要） 1=用量
    property var _usageSummary: null     // UsageSummary；null=未加载
    property bool _usageLoading: false
    readonly property var _notify: Components.Toast {}

    // 面板宽度约束（任务书 360–420px）。
    readonly property int panelWidth: 400

    // ==================== Functions ====================
    function _errorText(error) {
        return String(error && error.message ? error.message : error)
    }

    function load() {
        _loading = true
        Api.invoke("tray_panel_state").then(function (state) {
            _panelState = (state && typeof state === "object") ? state : null
            _loading = false
        }).catch(function (error) {
            _loading = false
            _notify.show("tray_panel_state", _errorText(error), "error")
        })
    }

    function loadUsage() {
        _usageLoading = true
        Api.invoke("get_usage_summary", {}).then(function (summary) {
            _usageSummary = (summary && typeof summary === "object") ? summary : null
            _usageLoading = false
        }).catch(function (error) {
            _usageLoading = false
            _notify.show("get_usage_summary", _errorText(error), "error")
        })
    }

    // 底部动作：与上游同链路发 action，同时发信号给宿主。
    function showMain() {
        Api.invoke("tray_panel_action", { id: "show_main" })
            .catch(function (error) {
                _notify.show("tray_panel_action", _errorText(error), "warning")
            })
        control.openMainRequested()
    }

    function quit() {
        Api.invoke("tray_panel_action", { id: "quit" })
            .catch(function (error) {
                _notify.show("tray_panel_action", _errorText(error), "warning")
            })
        control.quitRequested()
    }

    function _get(summary, key, fallback) {
        if (!_usageSummary) return fallback
        var value = _usageSummary[key]
        return (value === undefined || value === null) ? fallback : value
    }

    // ==================== Content 内容 ====================
    ColumnLayout {
        anchors.fill: parent
        spacing: 0

        // ---- 顶部 tab（对齐上游 configTab/usageTab 语义，文案见 README）----
        RowLayout {
            Layout.fillWidth: true
            Layout.margins: Theme.Constants.spacing.m
            spacing: Theme.Constants.spacing.m

            Fluent.SegmentedControl {
                items: ["配置", "用量"]
                currentIndex: control._tabIndex
                onItemClicked: function (index) {
                    control._tabIndex = index
                    if (index === 1 && control._usageSummary === null)
                        control.loadUsage()
                }
            }

            Item { Layout.fillWidth: true }

            Components.LoadingIndicator {
                visible: control._loading || control._usageLoading
                running: control._loading || control._usageLoading
            }
        }

        // ---- 内容区 ----
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            // == 配置 tab：各 app 当前 provider 摘要 ==
            ColumnLayout {
                visible: control._tabIndex === 0
                anchors.fill: parent
                anchors.margins: Theme.Constants.spacing.m
                spacing: Theme.Constants.spacing.s

                Components.EmptyState {
                    visible: !control._loading && (control._panelState === null
                             || (control._panelState.apps || []).length === 0)
                    Layout.alignment: Qt.AlignHCenter
                    title: "暂无应用数据"
                    icon: "AppsList"
                    actionItems: Components.AppButton {
                        text: "重试"
                        onClicked: control.load()
                    }
                }

                ListView {
                    visible: control._panelState !== null
                             && (control._panelState.apps || []).length > 0
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    spacing: Theme.Constants.spacing.xs
                    clip: true
                    model: control._panelState
                           ? (control._panelState.apps || []).length : 0

                    // 手拼卡片三件套（radius/color/border）→ Fluent.Card（对照表 §1.1／§3.1）。
                    // Card 的内容走 default property `content`（Card.qml:36 → contentLoader.data），
                    // 圆角/色/边框由 cardType 决定 ⇒ 原三行删除而非保留叠加（§6.0 注意事项 1）。
                    // autoHeight: true ＋ 显式 width 保持原有「随内容高、满列宽」的视觉。
                    delegate: Fluent.Card {
                        required property int index
                        readonly property var app: control._panelState.apps[index]
                        width: ListView.view.width
                        height: appColumn.implicitHeight + Theme.Constants.spacing.m * 2
                        cardType: Fluent.Enums.card.type_default
                        autoHeight: false

                        ColumnLayout {
                            id: appColumn
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.leftMargin: Theme.Constants.spacing.m
                            anchors.rightMargin: Theme.Constants.spacing.m
                            anchors.topMargin: Theme.Constants.spacing.s
                            anchors.bottomMargin: Theme.Constants.spacing.s
                            spacing: Theme.Constants.spacing.xs

                            // app 名 + 当前 provider（PanelApp.name/current）
                            RowLayout {
                                Layout.fillWidth: true
                                spacing: Theme.Constants.spacing.s

                                Fluent.Label {
                                    type: Fluent.Enums.label.type_body_strong
                                    color: Fluent.Enums.textColor.primary
                                    text: app ? (app.name || app.app || "") : ""
                                }
                                Fluent.Label {
                                    visible: app && app.current
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.accentColor
                                    elide: Text.ElideRight
                                    Layout.maximumWidth: 200
                                    text: app ? ("· " + (app.current || "")) : ""
                                }
                                Item { Layout.fillWidth: true }
                            }

                            // provider 行（checked 行加粗标「使用中」语义由 current 表达；
                            // 完整 rows 交互留后续批次）
                            // Repeater 注入的名字是 index/modelData——首版误声明
                            // required rowIndex，无人初始化 → Cannot create delegate
                            // （--tray-smoke 实测）。改回项目惯例 required int index。
                            Repeater {
                                model: app && app.rows ? app.rows.length : 0
                                delegate: RowLayout {
                                    required property int index
                                    readonly property var row: app ? app.rows[index] : null
                                    Layout.fillWidth: true
                                    spacing: Theme.Constants.spacing.s

                                    Fluent.Toggle {
                                        checked: row ? !!row.checked : false
                                        enabled: false // MVP：切换行交互留后续
                                    }
                                    Fluent.Label {
                                        type: Fluent.Enums.label.type_body
                                        color: row && row.checked
                                               ? Fluent.Enums.textColor.primary
                                               : Fluent.Enums.textColor.secondary
                                        elide: Text.ElideRight
                                        Layout.maximumWidth: 300
                                        text: row ? (row.text || "") : ""
                                    }
                                }
                            }

                            // quota.lines 文本摘要（PanelQuotaLine.text）；同上行修正 index。
                            Repeater {
                                model: app && app.quota && app.quota.lines
                                       ? app.quota.lines.length : 0
                                delegate: Fluent.Label {
                                    required property int index
                                    readonly property var line: app.quota.lines[index]
                                    type: Fluent.Enums.label.type_caption
                                    // StatusLevel.getColor("warning")（StateColor.qml:100）
                                    color: line && line.warn
                                           ? Fluent.Enums.statusLevel.getColor("warning")
                                           : Fluent.Enums.textColor.secondary
                                    elide: Text.ElideRight
                                    Layout.fillWidth: true
                                    text: line ? (line.text || "") : ""
                                }
                            }
                        }
                    }
                }
            }

            // == 用量 tab：UsageSummary 数字卡片简化版 ==
            ColumnLayout {
                visible: control._tabIndex === 1
                anchors.fill: parent
                anchors.margins: Theme.Constants.spacing.m
                spacing: Theme.Constants.spacing.m

                GridLayout {
                    columns: 2
                    columnSpacing: Theme.Constants.spacing.xl
                    rowSpacing: Theme.Constants.spacing.m

                    Fluent.Label { type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary; text: "请求数" }
                    Fluent.Label { type: Fluent.Enums.label.type_body_strong; color: Fluent.Enums.textColor.primary; text: String(control._get(_usageSummary, "totalRequests", "—")) }

                    Fluent.Label { type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary; text: "费用" }
                    Fluent.Label { type: Fluent.Enums.label.type_body_strong; color: Fluent.Enums.textColor.primary; text: String(control._get(_usageSummary, "totalCost", "—")) }

                    Fluent.Label { type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary; text: "Tokens" }
                    Fluent.Label { type: Fluent.Enums.label.type_body_strong; color: Fluent.Enums.textColor.primary; text: String(control._get(_usageSummary, "realTotalTokens", "—")) }

                    Fluent.Label { type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary; text: "成功率" }
                    Fluent.Label { type: Fluent.Enums.label.type_body_strong; color: Fluent.Enums.textColor.primary; text: String(control._get(_usageSummary, "successRate", "—")) + "%" }
                }

                Item { Layout.fillHeight: true }
            }
        }

        // ---- 底部：打开主界面 / 退出（对齐上游 FooterButton texts.openMain/quit）----
        RowLayout {
            Layout.fillWidth: true
            Layout.margins: Theme.Constants.spacing.m
            spacing: Theme.Constants.spacing.m

            Components.AppButton {
                Layout.fillWidth: true
                text: "打开主界面"
                icon: Fluent.Enums.iconPath + "Apps.svg"
                onClicked: control.showMain()
            }
            Components.AppButton {
                text: "退出"
                icon: Fluent.Enums.iconPath + "Dismiss.svg"
                onClicked: control.quit()
            }
        }
    }

    Component.onDestruction: {
        if (control._offTrayRefresh) {
            control._offTrayRefresh()
            control._offTrayRefresh = null
        }
    }
}