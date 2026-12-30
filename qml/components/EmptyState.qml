// EmptyState — Fluent.EmptyDataState 的薄封装，统一图标名与中文默认文案。
//
// 契约：
//   property string title   空态标题；空 → "暂无数据"（走 Theme.I18n）
//   property string icon    图标名（Icons 注册表名，如 "Info"），默认 "Info"
//   property alias  action  底部操作区（default 之外：显式放内容进去）
//   尺寸自适应内容；居中摆放由外层容器负责。
import QtQuick
import PrismQML as Fluent
import "../theme" as Theme

Item {
    id: control

    property string title: ""
    property string icon: ""
    // 可选副文案（2026-12-28 空态规格统一单新增；向后兼容——缺省空串时不占位，
    // 既有用点行为不变）。用于「主提示＋操作指引」两行形态的空态。
    property string subtitle: ""
    // 统一图标规格：库默认 imageWidth/Height=128（EmptyDataState.qml:17-18），
    // 128px 圆图在页面中部显得过大且把文案推离中心（2026-12-28 用户真机截图
    // 指认会话页）。统一收敛到 64px，全部 EmptyState 用点同改，不单页特例。
    readonly property int _iconBox: 64
    default property alias actionItems: actionRow.children

    readonly property string defaultTitle: "暂无数据" // 对齐 PrismQML Translator tr("no_data") 默认值

    implicitWidth: 300
    implicitHeight: emptyState.height
                   + (control.subtitle !== "" ? control._subHeight : 0)
                   + (actionRow.children.length > 0
                      ? Fluent.Enums.spacing.l + actionRow.childrenRect.height : 0)

    readonly property int _subHeight: subLabel.implicitHeight + Theme.Constants.spacing.s

    Fluent.EmptyDataState {
        id: emptyState
        anchors.top: parent.top
        anchors.horizontalCenter: parent.horizontalCenter
        title: control.title !== "" ? control.title : control.defaultTitle
        image: control.icon !== "" ? control.icon : "Info"
        imageWidth: control._iconBox
        imageHeight: control._iconBox
    }

    // 副文案行（仅 subtitle 非空时出现）。居中口径与 EmptyDataState 内部标题
    // 一致：水平居中于本组件宽。
    Text {
        id: subLabel
        anchors.top: emptyState.bottom
        anchors.topMargin: Theme.Constants.spacing.s
        anchors.horizontalCenter: parent.horizontalCenter
        visible: control.subtitle !== ""
        text: control.subtitle
        color: Fluent.Enums.secondaryForeground
        font.pixelSize: Fluent.Enums.typography.caption
        horizontalAlignment: Text.AlignHCenter
    }

    Row {
        id: actionRow
        // 有副文案时排在副文案下方，不能仍锚在图标块底部——否则按钮盖住
        // subtitle（MCP 空态实测重叠）；无副文案时保持原锚点。
        anchors.top: control.subtitle !== "" ? subLabel.bottom : emptyState.bottom
        anchors.horizontalCenter: parent.horizontalCenter
        topPadding: Fluent.Enums.spacing.l
        spacing: Fluent.Enums.spacing.s
    }
}