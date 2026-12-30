// ProvidersPageSlot — 每个应用侧栏槽位的轻量占位页。
// 19 个应用槽若各自 eager 实例化一份完整 ProvidersPage，启动需多建 16 份重界面；
// 本包装只为槽位保留 slotAppId/probeOpenForm 表面，首次可见时才加载真正的
// ProvidersPage（之后常驻保留状态）。文件名含 ProvidersPage，使宿主读数 cur= 仍匹配。
import QtQuick

Item {
    id: root

    // 壳经 pageProperties 注入；转给内部真正页面。
    property string slotAppId: ""
    // 宿主探针 SNAP_SEQ_PROBE 写这个字符串属性触发打开表单。
    property string probeOpenForm: ""
    // 首次显示后保持激活，避免切走销毁状态/重复拉取。
    property bool _activated: false

    onSlotAppIdChanged: {
        if (loader.item && loader.item.slotAppId !== slotAppId)  // qmscope-exempt（loader.item 为动态加载的 ProvidersPage 实例）
            loader.item.slotAppId = slotAppId  // qmscope-exempt（跨 Loader 转发到 ProvidersPage 同名属性）
    }
    onProbeOpenFormChanged: {
        if (loader.item && loader.item.probeOpenForm !== probeOpenForm)  // qmscope-exempt（loader.item 为动态加载的 ProvidersPage 实例）
            loader.item.probeOpenForm = probeOpenForm  // qmscope-exempt（跨 Loader 转发探针属性）
    }
    onVisibleChanged: if (visible) _activated = true
    Component.onCompleted: if (visible) _activated = true

    Loader {
        id: loader
        anchors.fill: parent
        active: root._activated
        source: "ProvidersPage.qml"
        onLoaded: {
            if (root.slotAppId !== "" && item.slotAppId !== root.slotAppId)  // qmscope-exempt（Loader.item 动态类型）
                item.slotAppId = root.slotAppId  // qmscope-exempt（注入内部 ProvidersPage）
            if (root.probeOpenForm !== "" && item.probeOpenForm !== root.probeOpenForm)  // qmscope-exempt（Loader.item 动态类型）
                item.probeOpenForm = root.probeOpenForm  // qmscope-exempt（注入内部 ProvidersPage）
        }
    }
}
