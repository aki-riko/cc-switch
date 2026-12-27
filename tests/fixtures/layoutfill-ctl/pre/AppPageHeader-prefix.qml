// AppPageHeader — 内容区页头，对照上游 shell/AppPageHeader.tsx（高 52、左图标+标题、右操作）。
//
// 契约：
//   property string icon         标题前图标名（Icons 注册表名或 ""）
//   property string title        页面标题
//   property string subtitle     灰字副标题（应用名后的页面名，如「供应商」），可空
//   default property actions     右侧操作区（default property，直接写按钮即可）
//   明暗切换按钮：仅当存在 ThemeManager 上下文（prism Registry 注入）时显示；
//   点击走 ThemeManager.toggleTheme()（cpp/include/prism/ThemeManager.h public slot）。
//   高度用 Theme.Constants.pageHeaderHeight；颜色全走 Enums token。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../theme" as Theme

Rectangle {
    id: control

    property string icon: ""
    property string title: ""
    property string subtitle: ""
    default property alias actionItems: actionsRow.children

    // Registry.cpp:49 注入的上下文属性；独立预览/qmllint 下不存在 → 按钮隐藏。
    readonly property var _themeManager: typeof ThemeManager !== "undefined" ? ThemeManager : null

    color: Fluent.Enums.headerColor
    height: Theme.Constants.pageHeaderHeight

    Rectangle {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        height: Fluent.Enums.border.thin // device-pixel-aware 细线令牌（Metrics.border，物理像素 1px）
        color: Fluent.Enums.borderColor
    }

    RowLayout {
        id: titleArea
        anchors.left: parent.left
        anchors.leftMargin: Theme.Constants.spacing.xxxl
        anchors.right: actionsRow.left
        anchors.rightMargin: Theme.Constants.contentGap
        anchors.verticalCenter: parent.verticalCenter
        spacing: Theme.Constants.spacing.s

        Fluent.Icon {
            visible: control.icon !== ""
            Layout.alignment: Qt.AlignVCenter
            iconSize: Fluent.Enums.iconSize.l
            icon: control.icon
            color: Fluent.Enums.foregroundColor
        }

        Fluent.Label {
            Layout.alignment: Qt.AlignVCenter
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
            elide: Text.ElideRight
            text: control.title
        }

        Fluent.Label {
            visible: control.subtitle !== ""
            Layout.alignment: Qt.AlignVCenter
            type: Fluent.Enums.label.type_caption
            color: Fluent.Enums.textColor.secondary
            elide: Text.ElideRight
            text: control.subtitle
        }
    }

    RowLayout {
        id: actionsRow
        anchors.right: parent.right
        anchors.rightMargin: Theme.Constants.spacing.xxl
        anchors.verticalCenter: parent.verticalCenter
        spacing: Theme.Constants.spacing.m

        // 明暗切换（图标按钮）：文案对齐词典 header.toggleDarkMode/toggleLightMode。
        Fluent.Button {
            visible: control._themeManager !== null
            objectName: "pageHeaderToggleTheme"
            style: Fluent.Enums.button.style_transparent
            icon: control._themeManager && control._themeManager.isDark
                  ? Fluent.Enums.iconPath + "DarkTheme.svg"
                  : Fluent.Enums.iconPath + "Color.svg"
            toolTipText: control._themeManager && control._themeManager.isDark
                         ? Theme.I18n.header.toggleLightMode
                         : Theme.I18n.header.toggleDarkMode
            onClicked: if (control._themeManager) control._themeManager.toggleTheme()
        }
    }
}