// coding: utf-8
import QtQuick
import PrismQML as Fluent

// smoke.qml —— rust-host 冒烟占位根文档（CONTRACT §5-S2）。
// ../qml/App.qml（外壳会话交付）不存在时由 Rust 宿主自动加载本文件。
// 形态对齐 prism-host examples/root_probe 用的 AppRootProbe.qml：纯 QtObject
// 根在内部创建 Fluent.Windows 窗口。
//
// 流程：Component.onCompleted 里调 backend.call("r1","get_settings","{}")；
// 收到 response 信号后打印 BRIDGE_SMOKE_OK 标记、经 backend.observeResponse
// 写入 Rust 观测槽，再调 backend.quitSmoke() 结束事件循环（返回码 0）。
QtObject {
    id: smokeRoot

    objectName: "smokeRoot"

    property QtObject appWindow: Fluent.Windows {}

    property bool smokeDone: false

    Component.onCompleted: {
        appWindow.windowTitle = "CC Switch (PrismQML host smoke)"
        appWindow.width = 900
        appWindow.height = 600
        if (typeof backend === "undefined" || backend === null) {
            console.error("SMOKE FAIL: backend context property missing")
            backendQuitFallback(2)
            return
        }
        backend.response.connect(onSmokeResponse)
        // CONTRACT §2：call 立即返回；结果经 response 信号按 requestId 匹配。
        backend.call("r1", "get_settings", "{}")
        // 兜底超时：response 一直不来也须退出，避免 CI 挂死。
        smokeTimeout.start()
    }

    function onSmokeResponse(requestId, ok, payloadJson) {
        if (smokeRoot.smokeDone || requestId !== "r1")
            return
        smokeRoot.smokeDone = true
        if (ok) {
            console.log("BRIDGE_SMOKE_QML_OK requestId=" + requestId
                        + " payload=" + payloadJson)
            backend.observeResponse(requestId, ok, payloadJson)
        } else {
            console.error("BRIDGE_SMOKE_QML_FAIL requestId=" + requestId
                          + " payload=" + payloadJson)
            backend.observeResponse(requestId, ok, payloadJson)
        }
        backend.quitSmoke(ok ? 0 : 1)
    }

    function backendQuitFallback(code) {
        // backend 缺失时的退出路径（理论不可达：注册失败会让宿主先退出）。
        Qt.exit(code)
    }

    property Timer smokeTimeout: Timer {
        id: smokeTimeout
        interval: 30000
        running: false
        repeat: false
        onTriggered: {
            if (!smokeRoot.smokeDone) {
                console.error("SMOKE TIMEOUT: no response for r1")
                Qt.exit(1)
            }
        }
    }
}