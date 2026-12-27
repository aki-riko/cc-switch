// LoadingIndicator — Fluent.ProgressRing（不确定模式）薄封装，附中文"加载中"文案。
//
// 契约：
//   property bool  running    是否显示/旋转，默认 true
//   property string text      环下方文字；空 → "加载中..."（zh.json common.loading）
//   颜色/动效全走 Enums token；尺寸用 ProgressRing 自带 implicit 尺寸。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../theme" as Theme

ColumnLayout {
    id: control

    property bool running: true
    property string text: Theme.I18n.common.loading
    visible: control.running

    spacing: Theme.Constants.spacing.m

    Fluent.ProgressRing {
        Layout.alignment: Qt.AlignHCenter
        indeterminate: control.running
        paused: !control.running
    }

    Fluent.Label {
        visible: control.text !== ""
        Layout.alignment: Qt.AlignHCenter
        type: Fluent.Enums.label.type_caption
        color: Fluent.Enums.textColor.secondary
        text: control.text
    }
}