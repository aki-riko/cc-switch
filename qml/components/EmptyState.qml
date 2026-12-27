// EmptyState — Fluent.EmptyDataState 的薄封装，统一图标名与中文默认文案。
//
// 契约：
//   property string title   空态标题；空 → "暂无数据"（走 Theme.I18n）
//   property string icon    图标名（Icons 注册表名，如 "Info"），默认 "Info"
//   property alias  action  底部操作区（default 之外：显式放内容进去）
//   尺寸自适应内容；居中摆放由外层容器负责。
import QtQuick
import PrismQML as Fluent

Item {
    id: control

    property string title: ""
    property string icon: ""
    default property alias actionItems: actionRow.children

    readonly property string defaultTitle: "暂无数据" // 对齐 PrismQML Translator tr("no_data") 默认值

    implicitWidth: 300
    implicitHeight: emptyState.height + (actionRow.children.length > 0 ? actionRow.height : 0)

    Fluent.EmptyDataState {
        id: emptyState
        anchors.top: parent.top
        anchors.horizontalCenter: parent.horizontalCenter
        title: control.title !== "" ? control.title : control.defaultTitle
        image: control.icon !== "" ? control.icon : "Info"
    }

    Row {
        id: actionRow
        anchors.top: emptyState.bottom
        anchors.horizontalCenter: parent.horizontalCenter
        topPadding: Fluent.Enums.spacing.l
        spacing: Fluent.Enums.spacing.s
    }
}