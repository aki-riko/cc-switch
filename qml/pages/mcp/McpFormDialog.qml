// McpFormDialog — MCP 服务器新增/编辑表单对话框（MaskedDialog 实现）。
//
// 契约：
//   property var draft     打开前由调用方填好的 McpServer 形状草稿（或新建空壳）；
//                          对话框只编辑副本，确认时经 saved(draft) 交出。
//   signal saved(var draft)  用户点确定且校验通过；draft = {id,name,description,
//                          command,args,env,url,type}（stdio 用 command/args/env，
//                          http/sse 用 url；上游 McpServerSpec 字段子集）。
//   open() 打开。
// 校验对齐上游词典错误文案 key：mcp.error.idRequired / mcp.error.commandRequired /
// mcp.wizard.urlRequired / mcp.error.jsonInvalid。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）。
    body.width: implicitWidth
    body.height: Math.min(implicitHeight, 720)

    signal saved(var draft)

    property var draft: ({})

    // 内部编辑态（脱离 draft 原件）。
    property string _id: ""
    property string _name: ""
    property string _description: ""
    property int _typeIndex: 0            // 0 stdio / 1 http / 2 sse
    property string _command: ""
    property string _argsText: ""         // 空格分隔
    property string _envText: ""          // 一行一个 KEY=VALUE
    property string _url: ""
    readonly property var _typeValues: ["stdio", "http", "sse"]

    readonly property var typeLabels: [
        Theme.I18n.tr("mcp.type", "类型") + " · stdio",
        "HTTP",
        "SSE"
    ]

    // 打开时从 draft 装载编辑态。
    function openFor(serverDraft) {
        draft = serverDraft || {}
        _id = draft.id || ""
        _name = draft.name || ""
        _description = draft.description || ""
        var spec = draft.server || {}
        _typeIndex = Math.max(0, ["stdio", "http", "sse"].indexOf(spec.type || "stdio"))
        _command = spec.command || ""
        _argsText = (spec.args || []).join(" ")
        var envLines = []
        var env = spec.env || {}
        for (var key in env) envLines.push(key + "=" + env[key])
        _envText = envLines.join("\n")
        _url = spec.url || ""
        control.open()
    }

    function _validate() {
        if (_id.trim() === "")
            return Theme.I18n.tr("mcp.error.idRequired", "请填写标识")
        if (_typeIndex === 0 && _command.trim() === "")
            return Theme.I18n.tr("mcp.error.commandRequired", "请填写命令")
        if (_typeIndex > 0 && _url.trim() === "")
            return Theme.I18n.tr("mcp.wizard.urlRequired", "请输入 URL")
        return ""
    }

    function _buildDraft() {
        var env = {}
        var lines = _envText.split("\n")
        for (var i = 0; i < lines.length; ++i) {
            var at = lines[i].indexOf("=")
            if (at > 0) env[lines[i].substring(0, at).trim()] = lines[i].substring(at + 1)
        }
        var spec = { type: _typeValues[_typeIndex] }
        if (_typeIndex === 0) {
            spec.command = _command.trim()
            spec.args = _argsText.trim() === "" ? [] : _argsText.trim().split(/\s+/)
            spec.env = env
        } else {
            spec.url = _url.trim()
            spec.headers = {}
        }
        var out = {
            id: _id.trim(),
            name: _name.trim() !== "" ? _name.trim() : _id.trim(),
            description: _description,
            server: spec,
            // 新建默认启用到全部 17 个受管应用（对齐上游 appsOf：新建时
            // defaults=visibleAppIds，默认可见应用全部为 true；原实现只给 6 个旧键
            // 且全 false，新建后必须逐个手点矩阵才生效）。
            apps: (control.draft && control.draft.apps) ? control.draft.apps
                                                        : { claude: true, codex: true, gemini: true,
                                                            grokbuild: true, opencode: true, agy: true,
                                                            copilot: true, dsh: true, kimi: true,
                                                            workbuddy: true, codebuddy: true,
                                                            mcode: true, hermes: true, pi: true,
                                                            omp: true, zcode: true, qoder: true }
        }
        return out
    }

    implicitWidth: 560
    implicitHeight: formColumn.implicitHeight + Theme.Constants.spacing.xxxl * 2

    ColumnLayout {
        id: formColumn
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.l

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: control.draft && control.draft.id
                  ? Theme.I18n.tr("mcp.editServer", "编辑 MCP")
                  : Theme.I18n.tr("mcp.addServer", "新增 MCP")
        }

        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.form.title", "MCP 标题（唯一）")
            placeholder: Theme.I18n.tr("mcp.form.namePlaceholder", "例如 mcp-server-time")
            text: control._id
            readOnly: !!(control.draft && control.draft.id) // 上游语义：id 创建后不可改
            onTextChanged: control._id = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.form.name", "显示名称")
            placeholder: ""
            text: control._name
            onTextChanged: control._name = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.form.description", "描述")
            placeholder: Theme.I18n.tr("mcp.form.descriptionPlaceholder", "可选的描述信息")
            text: control._description
            onTextChanged: control._description = text
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Fluent.Label {
                text: Theme.I18n.tr("mcp.type", "类型")
                color: Fluent.Enums.textColor.secondary
                type: Fluent.Enums.label.type_body
            }
            Fluent.SegmentedControl {
                items: control.typeLabels
                currentIndex: control._typeIndex
                onItemClicked: function (index) { control._typeIndex = index }
            }
        }

        Components.AppTextField {
            visible: control._typeIndex === 0
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.command", "命令")
            placeholder: Theme.I18n.tr("mcp.wizard.commandPlaceholder", "npx 或 uvx")
            text: control._command
            onTextChanged: control._command = text
        }
        Components.AppTextField {
            visible: control._typeIndex === 0
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.args", "参数")
            placeholder: Theme.I18n.tr("mcp.argsPlaceholder", "例如 mcp-server-fetch --help")
            text: control._argsText
            onTextChanged: control._argsText = text
        }
        Components.AppTextField {
            visible: control._typeIndex === 0
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.env", "环境变量 (一行一个，KEY=VALUE)")
            placeholder: "FOO=bar"
            text: control._envText
            onTextChanged: control._envText = text
        }
        Components.AppTextField {
            visible: control._typeIndex > 0
            Layout.fillWidth: true
            label: Theme.I18n.tr("mcp.wizard.url", "URL")
            placeholder: Theme.I18n.tr("mcp.wizard.urlPlaceholder", "https://api.example.com/mcp")
            text: control._url
            onTextChanged: control._url = text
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
                text: Theme.I18n.common.save
                onClicked: {
                    var problem = control._validate()
                    if (problem !== "") {
                        control._notice.show(problem, "", "warning")
                        return
                    }
                    control.saved(control._buildDraft())
                    control.close()
                }
            }
        }
    }

    readonly property QtObject _notice: Components.Toast {}
}