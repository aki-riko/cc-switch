// AppSwitchRow — SettingsCard（type_switch）薄封装：label + help + 开关。
//
// 契约（全部继承 SettingsCard，未新增属性）：
//   label   → SettingsCard.title（开关行标题）
//   help    → SettingsCard.content（说明文字；空则无说明）
//   icon    → SettingsCard.icon（图标路径或 ""）
//   checked / signal switchToggled(bool)  透传
//   type 固定 type_switch，调用方不必也不应再设。
import QtQuick
import PrismQML as Fluent

Fluent.SettingsCard {
    id: control

    property string label: ""
    property string help: ""

    type: Fluent.Enums.settingCard.type_switch
    title: control.label
    content: control.help
}