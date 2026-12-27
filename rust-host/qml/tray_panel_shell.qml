// tray_panel_shell.qml — 托盘面板小窗的根壳（宿主 load_root 目标）。
//
// 为什么需要这层壳而不是直接 load_root TrayPanel.qml：
//   TrayPanel.qml 是 `Item` 形态、无窗口；prism-host 无「把任意 QML 装进新窗口」
//   的公开 API（Window::add_overlay 挂在既有 window 的 contentContainer 之下，
//   而 WindowType 只有 Split/Bar/LeftNavigation 三种 Fluent 窗口，window.rs:23-27），
//   所以复用主窗同款形态：FramelessWindowCore 包一个 Item。
//
// 信号接线（Rust 侧无 per-object signal→callback 通道，见 rust-host/src/tray.rs
// 模块头「能力缺口」）：两个信号都转成 backend.trayRequest(kind) —— 与托盘
// 菜单项共用 Rust 入口 handle_panel_request，行为一致（show_main 激活主窗、
// quit 退出）。backend 上下文缺失时（独立预览）静默不接，与 App.qml apiBridge 同法。
import QtQuick
import PrismQML as Fluent
// 共享 qml 树在仓库根 qml/（本文件位于 rust-host/qml/，与 App.qml 引 ../tray
// 的相对关系一致：从 qml/tray 视角上跳一级即 qml/）。
import "../../qml/tray" as Tray

QtObject {
    id: host

    property QtObject window: Fluent.FramelessWindowCore {
        id: mainWindow
        objectName: "trayPanelWindow"
        visible: true
        width: 400
        height: 520
        windowTitle: "CC Switch · 托盘面板"

        // 宿主按 resize(400,520) 校准；此处初值仅为未及调用时的合理默认。
        Tray.TrayPanel {
            id: panel
            anchors.fill: parent
            onOpenMainRequested: trayRequest("show_main")
            onQuitRequested: trayRequest("quit")
        }
    }

    property QtObject trayBridge: QtObject {
        readonly property var backendOrNull: typeof backend !== "undefined" ? backend : null

        function trayRequest(kind) {
            if (backendOrNull !== null)
                backend.trayRequest(String(kind))
        }
    }

    Component.onCompleted: panel.load()
}