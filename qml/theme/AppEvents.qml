// AppEvents — 壳级事件总线（QtObject 单例，V1.3 A 批跨页刷新用）。
//
// 为什么需要它而不是"沿 parent 链找 ccSwitchAppRoot"：
//   页面实例由 AppShell 的 Loader（真实页）或 StackedWidget pageSources（app:* 槽）
//   创建，两条路径下页面的 parent 链都经过 Repeater/StackLayout 的内部项，且 Loader
//   的 sourceComponent=null 会**销毁**页面——parent 链既不稳定也不保证存在。原先
//   providers 页靠 objectName 反查根对象，属"碰巧能通"的写法。
//   单例走 QML 模块解析（theme 模块已被 AppShell 与全部 components import），
//   不依赖对象树、不依赖宿主注册上下文属性（rust-host 只 register_object("backend")，
//   main.rs:793；prism-host 无 set_context_property 公开 API——grep 无命中），
//   因此对任何装载方式都成立。
//
// 契约：
//   signal raised(string name, var payload)   任意事件的统一上行通道
//   function emit(name, payload)              壳/页面侧发事件
//   function on(name, handler) → unsubscribe  订阅（返回退订函数，须自行调用）
//   多订阅者、handler 抛错互不影响（与 lib/api.js 的 _dispatchEvent 同语义）。
//
// ⚠️ 约束（pragma Singleton 实测教训，Constants.qml:11-13 同源）：本文件内
// **不得**写 `property alias X: <别的单例>.Y`——别名解析在单例初始化期找不到目标 id。
// 需要转发时写函数或直接持 var。
//
// 用法（页面侧，见 qml/README「壳级事件总线」节）：
//   import "../theme" as Theme
//   Component.onCompleted: _off = Theme.AppEvents.on("config-imported", handler)
//   Component.onDestruction: if (_off) _off()
pragma Singleton

import QtQuick

QtObject {
    id: bus

    /// 统一上行通道：(事件名, payload)。订阅方按需过滤 name。
    signal raised(string name, var payload)

    property var _handlers: ({})

    function emit(name, payload) {
        bus.raised(String(name), payload === undefined ? null : payload)
    }

    /**
     * on(name, handler) → 退订函数。handler(payload) 收到事件负载。
     * 单个 handler 抛错被隔离（try/catch + console.warn），不影响其他订阅者与派发方。
     */
    function on(name, handler) {
        var key = String(name)
        if (!bus._handlers[key]) bus._handlers[key] = []
        bus._handlers[key].push(handler)
        return function unsubscribe() {
            var list = bus._handlers[key]
            if (!list) return
            var at = list.indexOf(handler)
            if (at >= 0) list.splice(at, 1)
        }
    }

    // raised → 分发给本总线内的订阅者（与 api.js _dispatchEvent 同款隔离语义）。
    property Connections selfConn: Connections {
        target: bus
        ignoreUnknownSignals: true
        function onRaised(name, payload) {
            var list = bus._handlers[name]
            if (!list || !list.length) return
            for (var i = 0; i < list.length; ++i) {
                try {
                    list[i](payload)
                } catch (e) {
                    console.warn("AppEvents: handler 抛出异常, event=" + name, e)
                }
            }
        }
    }
}