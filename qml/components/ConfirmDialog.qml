// ConfirmDialog — Fluent.ConfirmDialog 的薄封装，默认中文取消文案与危险等级。
//
// 契约（信号流已对照 ConfirmDialog/OverlayDialogCore 源码）：
//   property string message      消息正文
//   property string confirmText  确认按钮文案；空 → 基类按 level 自动（删除/确认/知道了）
//   property int  level          statusLevel，默认 error（destructive 视觉）
//   property bool isOpen         是否处于打开状态（只读）
//   signal confirmed()           用户点确认按钮（基类 confirmed → 本组件同名转发）
//   signal dismissed()           用户点取消按钮（基类 cancelled；确认路径不触发——
//                                基类确认序列是 confirmed→accept，取消序列是
//                                cancelled→reject，二者互斥）
//   用法：open() 打开；onConfirmed / onDismissed 接业务；无需自行关闭。
import QtQuick
import PrismQML as Fluent
import "../theme" as Theme

Fluent.ConfirmDialog {
    id: control

    // message / confirmText / level / isOpen 均直接继承基类属性，不再重声明。
    cancelText: Theme.I18n.common.cancel

    signal dismissed()

    onCancelled: control.dismissed()
}