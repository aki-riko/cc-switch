// PlaceholderPage — 尚未迁移页面的占位页（图标 + 标题 + 说明）。
//
// 契约：
//   property string icon     Icons 注册表名或 ""（空则不显示图标）
//   property string title    页面标题
//   property string hint     说明文字，默认空
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent

ColumnLayout {
    id: control

    property string icon: ""
    property string title: ""
    property string hint: ""

    anchors.centerIn: parent
    spacing: Fluent.Enums.spacing.xl

    Fluent.Icon {
        visible: control.icon !== ""
        Layout.alignment: Qt.AlignHCenter
        iconSize: Fluent.Enums.iconSize.display
        icon: control.icon
        color: Fluent.Enums.disabledForeground
    }

    Fluent.Label {
        Layout.alignment: Qt.AlignHCenter
        type: Fluent.Enums.label.type_subtitle
        color: Fluent.Enums.textColor.primary
        text: control.title
    }

    Fluent.Label {
        visible: control.hint !== ""
        Layout.alignment: Qt.AlignHCenter
        type: Fluent.Enums.label.type_body
        color: Fluent.Enums.textColor.tertiary
        text: control.hint
    }
}