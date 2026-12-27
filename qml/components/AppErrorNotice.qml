// AppErrorNotice — 错误兜底条共用件（P0-A；PKG-providers 试点首发）。
//
// 背景：缺陷 G（MANUAL_TEST_RESULTS §19/§21）遗留的待改造项——各页失败态把 serde
// 原文直接糊成红字 Label。本件按 PRISMQML_COMPONENT_MAP §6.1 契约封装 Fluent.InfoBar：
// severity="error"、常驻不自闭、不可手关（错误兜底条不该被 X 掉）。
//
// 契约（对外只收三个属性＋一个信号）：
//   message         主文案（进 InfoBar.message；空则整条隐藏由调用方 visible 控制）
//   detail          可选补充：serde 原文等长文本折进可展开区（Fluent.Expander，标题「详情」），
//                   默认折叠不占高度；空则无展开区。多行长文不放 customContent
//                   （该槽水平模式锚 textRow.right，右侧余量窄，见 retryText 条），
//                   改用 message 下方的独立 Expander。
//   severity        可选，默认 "error"。取值域＝PrismEnums/Notification.qml 的
//                   getSeverityLevel（info/success/warning/error/attention/processing/
//                   caution）。PKG-plugins 的操作失败条与 PKG-mcp 的发现横幅原本分别是
//                   warning／attention 级底色，换共用件后须覆写以保观感（红线 22）。
//   retryText       可选重试入口（指挥官 2026-12-25 定稿）：非空 = 显示一个按钮并接
//                   signal retryRequested()；空 = 不显示按钮。
//                   按钮放 **InfoBar.customContent**（定稿裁定：单按钮宽度小，水平
//                   Loader 放得下）。实源核验该槽锚 textRow.right~closeBtn.left
//                   （InfoBarContent.qml:177-187），message 长文本时 textRow.width
//                   不变（contentLabel 只缩不改行宽）⇒ 按钮始终留在条内，不被挤出。
//
// InfoBarCore 实源核验（对照表 §2.1 同口径）：message :16、severity :18、closable :19、
// duration :20、desktopMode :23、customContent :30；无 action/按钮专用槽（仅 closed()
// 信号 :97）⇒ 重试用 customContent 承载。duration 常量取 0＝关掉自动关闭
// 计时（SettingsPage 既有先例 :2411-2423 同款；Enums.duration.persistent=-1 也常驻，
// 但 _autoCloseActive 判定以 duration>0 为闸，0 更保守且与项目内先例一致）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent

Item {
    id: control

    property string message: ""
    property string detail: ""
    property string retryText: ""
    // severity 可覆写（PKG-plugins/mcp 遇到 warning／attention 级的既有提示条）。
    // 取值域见 PrismEnums/Notification.qml getSeverityLevel：info/success/warning/
    // error/attention/processing/caution。默认 "error"——兜底条的语义级。
    property string severity: "error"

    signal retryRequested()

    // 高度＝信息条自撑高度＋（detail 非空时）展开区高度。展开区默认折叠，
    // 故高度按折叠态计；展开时 Expander 自身增高由外层布局跟随。
    readonly property bool _hasDetail: detail !== ""
    readonly property bool _hasRetry: retryText !== ""

    // 重试按钮走 InfoBar.customContent（在条内部）⇒ 高度仍只由条＋展开区决定。
    implicitWidth: bar.implicitWidth
    implicitHeight: bar.implicitHeight + (_hasDetail ? expander.implicitHeight : 0)

    ColumnLayout {
        id: col
        anchors.fill: parent
        spacing: Fluent.Enums.spacing.s

        Fluent.InfoBar {
            id: bar
            Layout.fillWidth: true
            desktopMode: true      // 内嵌常驻条：跳过弹出动画器（CodexStaleNotice 同款顾虑）
            duration: 0            // 常驻不自闭
            closable: false        // 兜底条不提供手动关闭
            severity: control.severity   // 默认 "error"；调用方可覆写为 warning/attention
            message: control.message

            // 重试入口（指挥官定稿：单个按钮宽度小，水平 Loader 放得下）。
            // 槽锚 textRow.right~closeBtn.left（InfoBarContent.qml:177-187）；本件
            // closable:false ⇒ 右界即 parent.right，余量最大。长 message 不会把按钮
            // 挤出条外：textRow.width 恒定，contentLabel 只缩自身宽度、折行不撑行宽
            // （InfoBarContent.qml:160-174 width=min(implicitWidth, availableTextWidth)）。
            customContent: Component {
                Fluent.Button {
                    visible: control._hasRetry
                    text: control.retryText
                    onClicked: control.retryRequested()
                }
            }
        }

        Fluent.Expander {
            id: expander
            visible: control._hasDetail
            Layout.fillWidth: true
            title: "详情"
            expanded: false
            // expandContent 是 default property alias → contentArea.data（ExpanderCore.qml:29）
            Fluent.Label {
                width: parent.width
                wrapMode: Text.WordWrap
                text: control.detail
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }
        }

    }
}