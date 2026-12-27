// AppTextField — Fluent.LineEdit 的薄封装，统一输入框默认值。
//
// 契约：
//   property string label         输入框上方标签文字（空则无标签）
//   property string placeholder   占位文案（继承 LineEdit.placeholderText）
//   property string text          当前内容（双向：外部可写，编辑会更新）
//   property bool   password      true → inputType type_password
//   property bool   readOnly      只读
//   signal accepted()             回车提交（透传）
//   signal editingFinished()      失焦结束编辑（透传）
import QtQuick
import PrismQML as Fluent
import "../theme" as Theme

Column {
    id: control

    property string label: ""
    property alias placeholder: field.placeholderText
    property string text: field.text
    onTextChanged: if (text !== field.text) field.text = text  // qmscope-exempt（field.text 是 LineEdit 内建成员，非本文件声明）
    property bool password: false
    property bool readOnly: false

    signal accepted()
    signal editingFinished()

    spacing: Theme.Constants.spacing.xs

    Fluent.Label {
        visible: control.label !== ""
        text: control.label
        type: Fluent.Enums.label.type_caption
        color: Fluent.Enums.textColor.secondary
    }

    Fluent.LineEdit {
        id: field

        width: control.width
        inputType: control.password ? Fluent.Enums.input.type_password
                                    : Fluent.Enums.input.type_normal
        readOnly: control.readOnly
        onAccepted: control.accepted()
        onEditingFinished: control.editingFinished()
    }
}