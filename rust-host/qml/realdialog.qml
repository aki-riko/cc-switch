// coding: utf-8
import QtQuick
import PrismQML as Fluent

// realdialog.qml —— A 批 a4 的 GUI 独占档专用根文档（**仅 selftest 用**）。
//
// 为什么需要它：`--selftest` 进程从不创建 QQuickWindow，实测 `IModalWindow::Show`
// 在这种无消息泵宿主的进程里直接 AV（owner 是否为 0 都一样，见 main.rs a4 注释）。
// 要真验「弹框 → WM_CLOSE 关闭 → 回投 None 且不挂死」，必须有一个真窗口作宿主。
// 本文件由 CC_SWITCH_HOST_QML 注入，走正常启动路径（build_host_ops(Bridge) ⇒
// 真实现 pick_file），故弹的是真的 IFileOpenDialog。
//
// 流程：建窗 → 显示 → 调 open_file_dialog（worker 异步入队，GUI 线程弹模态）
// → 后台定时器 1.2s 后经 backend 发 WM_CLOSE？——不，WM_CLOSE 由 Rust 侧 a4 的
// 后台线程负责（post_wm_close），本文件只负责触发与收尾判定。
QtObject {
    id: dialogRoot

    objectName: "realdialogRoot"

    property QtObject appWindow: Fluent.Windows {}

    property bool done: false

    Component.onCompleted: {
        appWindow.windowTitle = "CC Switch (A-batch real dialog probe)"
        appWindow.width = 900
        appWindow.height = 600
        appWindow.visible = true
        if (typeof backend === "undefined" || backend === null) {
            console.error("REALDIALOG FAIL: backend context property missing")
            Qt.exit(2)
            return
        }
        backend.response.connect(onDialogResponse)
        // requestId 形如 uuid v4；backend 生成后随请求进 pick_file。
        backend.call("rd1", "open_file_dialog", "{}")
        // 兜底超时：对话框若没被关掉也不能挂死 CI。
        dialogTimeout.start()
    }

    function onDialogResponse(requestId, ok, payloadJson) {
        if (dialogRoot.done || requestId !== "rd1")
            return
        dialogRoot.done = true
        console.log("REALDIALOG_RESPONSE ok=" + ok + " payload=" + payloadJson)
        // a4 断言：取消 ⇒ payload 为 null 且 ok=true（命令本身成功，用户取消）。
        if (ok && payloadJson === "null") {
            backend.observeResponse(requestId, true, payloadJson)
            backend.quitSmoke(0)
        } else {
            backend.observeResponse(requestId, ok, payloadJson)
            backend.quitSmoke(ok ? 1 : 1)
        }
    }

    property Timer dialogTimeout: Timer {
        id: dialogTimeout
        interval: 20000
        running: false
        repeat: false
        onTriggered: {
            if (!dialogRoot.done) {
                console.error("REALDIALOG TIMEOUT: dialog never closed")
                Qt.exit(1)
            }
        }
    }
}