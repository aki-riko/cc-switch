// AppButton — Fluent.Button 的薄封装。
//
// 契约（全部继承自 ButtonCore，本封装只改默认值）：
//   text     按钮文字
//   icon     图标名（Icons 注册表名或 ""），空则纯文字
//   style    样式枚举；primary=true 时强制 style_primary，否则保持默认
//   loading / checked / menuItems 等按 ButtonCore 原样可用
//   signal clicked()             点击
//   用法：AppButton { primary: true; text: "保存"; onClicked: ... }
import QtQuick
import PrismQML as Fluent

Fluent.Button {
    id: control

    property bool primary: false

    style: control.primary ? Fluent.Enums.button.style_primary
                           : Fluent.Enums.button.style_default
}