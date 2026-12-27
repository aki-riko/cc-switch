// AppShellWindow — 把 AppShell 包进 FramelessWindowCore（无边框主窗口）。
//
// 契约：QtObject 形态，内含一个可见 Window；供 App.qml（load_root 根）或
// 独立预览入口实例化。窗口尺寸/标题可在外部覆盖。
//
// shellItem：主壳实例的只读别名，供外壳根（App.qml）经元对象/脚本驱动导航
// （navigatePage/currentPageKey），不必深入窗口内容树。
import QtQuick
import PrismQML as Fluent

QtObject {
    id: host

    property alias shellItem: shell

    property QtObject window: Fluent.FramelessWindowCore {
        id: mainWindow
        objectName: "appShellWindow"
        visible: true
        width: 1200
        height: 800
        minimumWidth: 900
        minimumHeight: 600
        windowTitle: "CC Switch · PrismQML"

        AppShell {
            id: shell
            anchors.fill: parent
        }
    }

    function activate() {
        window.visible = true
        window.raise()
        window.requestActivate()
    }
}