// McpDiscoveryDialog — 「导入本机 MCP」勾选对话框（Phase 6）。
//
// 上游对照（src/components/mcp/McpDiscoveryImportDialog.tsx，未猜）：
//   - 数据源 props.servers = UnmanagedMcpServer[]（mcp.ts:15-18 → backend
//     services/mcp.rs:24-29 { id, apps: string[] }）；
//   - 初始全选（:35-37 `new Set(servers.map(s => s.id))`），可搜索过滤、全选/全不选；
//   - 每行显示 id（等宽）+「发现于：{{apps}}」（:118-127）；
//   - 主按钮文案「导入 {{count}} 个」（mcpPage.discovery.submit），count=0 时禁用；
//   - onImport(ids) → 外壳调 import_mcp_from_apps { ids }（只导入勾选的名字，
//     mcp.ts:86-89）。不选应用：导入后在发现它的应用里启用。
//
// 契约：
//   function openFor(servers)   打开并重置为全选
//   signal imported(var ids)    用户确认；ids 为勾选的 server.id 数组
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    signal imported(var ids)

    property var servers: []
    property var selected: ({})
    property string query: ""

    readonly property var visibleServers: _filterVisible(servers, query)
    readonly property int selectedCount: _countSelected(selected)

    function openFor(list) {
        servers = list || []
        var all = {}
        for (var i = 0; i < servers.length; ++i)
            if (servers[i] && servers[i].id) all[servers[i].id] = true
        selected = all
        query = ""
        control.open()
    }

    function _filterVisible(list, q) {
        var normalized = String(q || "").trim().toLowerCase()
        var out = []
        var items = list || []
        for (var i = 0; i < items.length; ++i) {
            var s = items[i]
            if (!s) continue
            if (normalized === "") { out.push(s); continue }
            // 上游 :39-44：按 id 与各 app 标签匹配
            var haystack = [String(s.id || "")].concat((s.apps || []).map(String))
            for (var j = 0; j < haystack.length; ++j) {
                if (haystack[j].toLowerCase().indexOf(normalized) >= 0) {
                    out.push(s)
                    break
                }
            }
        }
        return out
    }

    function _countSelected(map) {
        var n = 0
        for (var key in map || {})
            if (map[key]) n += 1
        return n
    }

    function _toggle(id, checked) {
        var next = {}
        for (var key in selected) next[key] = selected[key]
        next[id] = !!checked
        selected = next
    }

    function _selectAll(value) {
        var next = {}
        var items = visibleServers
        for (var i = 0; i < items.length; ++i)
            if (items[i] && items[i].id) next[items[i].id] = value
        selected = next
    }

    implicitWidth: 560  // 上游 V7Dialog width={560}
    implicitHeight: col.implicitHeight + Theme.Constants.spacing.xxxl * 2

    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("mcpPage.discovery.dialogTitle", "导入本机 MCP")
        }
        Fluent.Label {
            wrapMode: Text.Wrap
            Layout.fillWidth: true
            type: Fluent.Enums.label.type_caption
            color: Fluent.Enums.textColor.secondary
            text: Theme.I18n.tr("mcpPage.discovery.dialogLead", "")
        }

        Components.AppTextField {
            Layout.fillWidth: true
            placeholder: Theme.I18n.tr("mcpPage.discovery.searchPlaceholder", "搜索名称或应用")
            text: control.query
            onTextChanged: control.query = text
        }

        RowLayout {
            spacing: Theme.Constants.spacing.s

            Components.AppButton {
                text: Theme.I18n.tr("mcpPage.discovery.selectAll", "全选")
                onClicked: control._selectAll(true)
            }
            Components.AppButton {
                text: Theme.I18n.tr("mcpPage.discovery.selectNone", "全不选")
                onClicked: control._selectAll(false)
            }
            Item { Layout.fillWidth: true }
        }

        // 条目列表：勾选框 + id（等宽）+「发现于：…」
        ListView {
            Layout.fillWidth: true
            Layout.preferredHeight: Math.min(280, contentHeight)
            spacing: Theme.Constants.spacing.xs
            clip: true
            model: control.visibleServers.length

            // PKG-mcp：卡片三件套 → Components.AppCard。注意原半径是 **small**
            // （非 medium/card），AppCard 的 borderRadius 默认取 skin.radius.card ⇒
            // 显式保留原值以免观感变化（红线 22）。高度沿用原公式。
            delegate: Components.AppCard {
                required property int index
                readonly property var item: control.visibleServers[index]
                width: ListView.view.width
                height: rowCol.implicitHeight + Theme.Constants.spacing.s * 2
                borderRadius: Fluent.Enums.radius.small
                color: Fluent.Enums.cardColor
                border.width: Fluent.Enums.border.thin
                border.color: Fluent.Enums.borderColor

                ColumnLayout {
                    id: rowCol
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    anchors.leftMargin: Theme.Constants.spacing.m
                    anchors.rightMargin: Theme.Constants.spacing.m
                    spacing: 2

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.s

                        Fluent.CheckBox {
                            checked: control.selected[item ? item.id : ""] === true
                            onToggled: control._toggle(item ? item.id : "", checked)
                        }
                        Fluent.Label {
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.primary
                            elide: Text.ElideRight
                            text: item ? (item.id || "") : ""
                        }
                    }
                    Fluent.Label {
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                        text: Theme.I18n.fmt("mcpPage.discovery.foundIn", {
                            apps: item ? (item.apps || []).join(
                                Theme.I18n.tr("mcpPage.listSeparator", "、")) : ""
                        })
                    }
                }
            }
        }

        RowLayout {
            Layout.alignment: Qt.AlignRight
            spacing: Theme.Constants.spacing.m

            Components.AppButton {
                text: Theme.I18n.common.cancel
                onClicked: control.close()
            }
            Components.AppButton {
                primary: true
                text: Theme.I18n.fmt("mcpPage.discovery.submit", { count: control.selectedCount })
                enabled: control.selectedCount > 0
                onClicked: {
                    var ids = []
                    var list = control.servers
                    for (var i = 0; i < list.length; ++i)
                        if (list[i] && control.selected[list[i].id] === true)
                            ids.push(list[i].id)
                    control.imported(ids)
                    control.close()
                }
            }
        }
    }
}