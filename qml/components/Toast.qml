// Toast — NotificationManager.toast.* 的薄封装（右下角 in-app 提示）。
//
// 契约：
//   function show(title, message, severity)
//     severity ∈ "info" | "success" | "warning" | "error" | "attention" | "processing"
//   duration / position / mode 用 NotificationManager 默认值
//   （Enums.duration.notification、posBottomRight、mode_in_app）。
//   parentItem 为 Toast 挂载宿主，默认取 App 根；由外壳在组件实例化后设置。
import QtQuick
import PrismQML as Fluent

QtObject {
    id: control

    // ==================== Functions ====================
    // 默认挂载宿主解析：窗口链某环可能为 undefined（route-smoke 实测 Qt.application.windows
    // 在某些孵化时序下取不到），逐级判空安全回退 null——NotificationManager 对 null parent
    // 自有兜底，正常路径（末窗 contentItem）行为与视觉不变。
    function _defaultParentItem() {
        var windows = (Qt.application && Qt.application.windows) || []
        if (windows.length === 0) return null
        var lastWindow = windows[windows.length - 1]
        return lastWindow ? (lastWindow.contentItem || null) : null
    }

    // ==================== Properties ====================
    property Item parentItem: _defaultParentItem()

    function _dispatch(title, message, kind) {
        var manager = Fluent.NotificationManager
        if (kind === "success")
            manager.toast.success(control.parentItem, title, message)
        else if (kind === "warning")
            manager.toast.warning(control.parentItem, title, message)
        else if (kind === "error")
            manager.toast.error(control.parentItem, title, message)
        else if (kind === "attention")
            manager.toast.attention(control.parentItem, title, message)
        else if (kind === "processing")
            manager.toast.processing(control.parentItem, title, message)
        else
            manager.toast.info(control.parentItem, title, message)
    }

    function show(title, message, severity) {
        _dispatch(String(title), String(message === undefined ? "" : message),
                  String(severity === undefined ? "info" : severity))
    }
}