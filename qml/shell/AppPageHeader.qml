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

    /// 布局取证用只读快照（2026-12-26 v1211「页头高 0」查因）。titleArea 是本组件
    /// 内部 id，宿主经 find_child_by_name 够不着 ⇒ 由本函数把关键几何拼串递出。
    /// 字段：ih＝implicitHeight、hh＝height、tw＝标题行宽、
    ///       tx0..txN＝行内各子项的 x（含图标位）、y＝本组件 y。只读，无副作用。
    function diagGeometry() {
        // 保留一位小数 ＋ 令牌原值：区分「绑定没生效」与「布局把高度压掉」。
        // ⚠ 不能读 control.Layout.*（那是附加属性组，实例上取不到具名成员）。
        var parts = ["ih:" + control.implicitHeight.toFixed(1),
                     "hh:" + control.height.toFixed(1),
                     // tbh 改读 Enums.window（titleBarHeight 属该组，Metrics.qml:306-311）
                     // ——原先读 controlSize.titleBarHeight 恒为 undefined，无诊断价值。
                     "tok:" + Theme.Constants.pageHeaderHeight
                     + ",tbh:" + Fluent.Enums.window.titleBarHeight
                     + ",sx:" + Theme.Constants.spacing.xs,
                     "tw:" + Math.round(titleArea.width),
                     "ty:" + Math.round(titleArea.y)]
        for (var i = 0; i < titleArea.children.length; ++i) {
            var c = titleArea.children[i]
            if (!c || !c.visible) continue
            parts.push("tx" + i + ":" + Math.round(c.x))
        }
        return parts.join("|")
    }
    // 高度契约（上游 AppPageHeader.tsx:19 PAGE_HEADER_HEIGHT=52 / :61 h-[52px]）
    // 写在 **implicitHeight** 而不是 height：本组件被放进 ColumnLayout
    // （AppShell 右列），布局分配高度读的是 implicitHeight（或
    // Layout.preferredHeight），**不读 height**；布局一旦分配就把值写进 height，
    // 反过来覆写了 height 上的绑定 ⇒ 52 从未生效，实际高落到 Rectangle 默认的
    // implicitHeight=0（v1211 真机读数 ih:0|hh:0|ty:-9 坐实：页头被压成 0 高，
    // titleArea 垂直居中于 0 高之上偏出半行，标题被窗口上沿裁掉一半）。
    // 选 implicitHeight 而非 Layout.preferredHeight：后者是给宿主在 ColumnLayout
    // 里指定用的附加属性，本组件也可能被直接摆放（无布局语境），
    // implicitHeight 在两种语境下都有效。
    implicitHeight: Theme.Constants.pageHeaderHeight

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

        // 弹性占位（最小改动修「标题分散」）：本 RowLayout 无 fillWidth 项，
        // 富余宽度被摊到各子项之间（v1211 读数 tx0:0|tx1:182|tx2:519 —— 三个子项
        // 本该紧排在 leftMargin 之后，实测彼此隔出一大片空）。上游
        // AppPageHeader.tsx:61 的排版是 items-center 紧排、剩余空间留在右侧
        // （flex 默认 justify-start）⇒ 用末尾占位吃掉富余宽度即复现该行为。
        Item { Layout.fillWidth: true }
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