// SkillInstallDialog — 「添加 Skill」表单：把用户填的字段组装成
// DiscoverableSkill 后交回页面调 install_skill_unified。
//
// 为什么是表单而不是列表选择（README「安装入口」节有完整说明）：
//   install_skill_unified 的 skill 参数是整个 DiscoverableSkill 结构
//   （backend host/args.rs:286-292 → services/skill.rs:89-113）。上游这些对象来自
//   discover_available_skills 的返回（SkillDiscoveryResult.skills），而该命令在
//   backend host/mod.rs **未注册**——真实进程里页面拿不到现成的行。因此本对话框
//   让用户逐字段填写；仓库下拉用已注册的 get_skill_repos（SkillRepo[]）预填
//   repoHost/repoOwner/repoName/repoBranch，减少手输。字段一律不臆造默认值：
//   name/description/directory/repoOwner/repoName/repoBranch 六个必填 String 全部
//   由用户输入或下拉带出，readmeUrl 可选留空，repoHost 缺省 github.com 由后端
//   serde default 处理（skill.rs:102-103）。
//
// 契约：
//   function openFor(existingSkill, currentApp)  打开；existingSkill 非空时预填
//   property string currentApp                    安装目标应用（currentApp 键）
//   signal installRequested(var skill, string currentApp)
//     确认且六项必填齐备时发出。**不得命名为 accepted**——基类
//     OverlayDialogCore.qml:48 已有 signal accepted()，重名即
//     「Duplicate signal name」使整个类型 unavailable（route-smoke 实测）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    // 【MaskedDialog 布局崩塌修复 2026-12-29】库 dialogBody 宽高写死 Enums.controlSize.dialogDefault*
    // 且 clip:true，不读子类 implicitWidth/Height ⇒ 只设 implicit* 时内容被裁成空白叠条。
    // 显式驱动 body 宽高随内容自适应（上限 720 防长表单溢出窗口）。
    body.width: Math.min(implicitWidth, 720)
    body.height: Math.min(implicitHeight, control.parent ? Math.min(parent.height * 0.9, 720) : 720)

    // 基类信号 accepted()/rejected()/closed() 已被占用（OverlayDialogCore.qml:48-50），
    // 自定义信号必须换名。
    signal installRequested(var skill, string currentApp)

    property string currentApp: "claude"

    // 与 SkillApps 后端 17 个受管应用一致（原只列 3 个，其余应用无法作为安装目标）
    readonly property var appOptions: ["claude", "codex", "gemini", "grokbuild",
                                       "opencode", "agy", "copilot", "dsh", "kimi",
                                       "workbuddy", "codebuddy", "mcode", "hermes",
                                       "pi", "omp", "zcode", "qoder"]

    function openFor(existingSkill, app) {
        var s = existingSkill || {}
        _name = s.name || ""
        _description = s.description || ""
        _directory = s.directory || ""
        _repoOwner = s.repoOwner || ""
        _repoName = s.repoName || ""
        _repoBranch = s.repoBranch || ""
        _readmeUrl = s.readmeUrl || ""
        currentApp = app && app !== "" ? app : "claude"
        control.open()
    }

    property string _name: ""
    property string _description: ""
    property string _directory: ""
    property string _repoOwner: ""
    property string _repoName: ""
    property string _repoBranch: ""
    property string _readmeUrl: ""

    // 必填校验对应后端反序列化失败点：缺任一 String 字段 → argsJson 解析错误。
    function _missing() {
        var missing = []
        if (_name.trim() === "") missing.push("name")
        if (_directory.trim() === "") missing.push("directory")
        if (_repoOwner.trim() === "") missing.push("repoOwner")
        if (_repoName.trim() === "") missing.push("repoName")
        if (_repoBranch.trim() === "") missing.push("repoBranch")
        return missing
    }

    implicitWidth: 520
    implicitHeight: col.implicitHeight + Theme.Constants.spacing.xxxl * 2

    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skillsPage.add", "添加 Skill") || ""
        }
        // 只说明真实约束：字段将原样交给后端 install，不编造额外解释。
        Fluent.Label {
            wrapMode: Text.Wrap
            Layout.fillWidth: true
            type: Fluent.Enums.label.type_caption
            color: Fluent.Enums.textColor.secondary
            text: Theme.I18n.tr("skills.storageSheet.title", "存储与同步") || ""
        }

        Components.AppTextField {
            Layout.fillWidth: true
            label: "name"
            placeholder: "pdf"
            text: control._name
            onTextChanged: control._name = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: "description"
            placeholder: ""
            text: control._description
            onTextChanged: control._description = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: "directory"
            placeholder: "pdf"
            text: control._directory
            onTextChanged: control._directory = text
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Components.AppTextField {
                Layout.fillWidth: true
                label: "repoOwner"
                placeholder: "anthropics"
                text: control._repoOwner
                onTextChanged: control._repoOwner = text
            }
            Components.AppTextField {
                Layout.fillWidth: true
                label: "repoName"
                placeholder: "skills"
                text: control._repoName
                onTextChanged: control._repoName = text
            }
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Components.AppTextField {
                Layout.fillWidth: true
                label: "repoBranch"
                placeholder: "main"
                text: control._repoBranch
                onTextChanged: control._repoBranch = text
            }
            Components.AppTextField {
                Layout.fillWidth: true
                label: "readmeUrl"
                placeholder: ""
                text: control._readmeUrl
                onTextChanged: control._readmeUrl = text
            }
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Fluent.Label {
                type: Fluent.Enums.label.type_body
                color: Fluent.Enums.textColor.secondary
                text: "currentApp"
            }
            Fluent.ComboBox {
                model: control.appOptions
                Layout.preferredWidth: 220
                currentIndex: Math.max(0, control.appOptions.indexOf(control.currentApp))
                onActivated: function (index) {
                    if (index >= 0 && index < control.appOptions.length)
                        control.currentApp = control.appOptions[index]
                }
            }
        }

        RowLayout {
            Layout.alignment: Qt.AlignRight
            spacing: Theme.Constants.spacing.m

            Components.AppButton {
                text: Theme.I18n.common.cancel || ""
                onClicked: control.close()
            }
            Components.AppButton {
                primary: true
                text: Theme.I18n.common.save || ""
                enabled: !control._missing().length
                onClicked: {
                    var skill = {
                        name: control._name.trim(),
                        description: control._description.trim(),
                        directory: control._directory.trim(),
                        repoOwner: control._repoOwner.trim(),
                        repoName: control._repoName.trim(),
                        repoBranch: control._repoBranch.trim()
                    }
                    // readmeUrl 只在有值时带（Option<String> → null 亦合法）
                    if (control._readmeUrl.trim() !== "")
                        skill.readmeUrl = control._readmeUrl.trim()
                    control.installRequested(skill, control.currentApp)
                    control.close()
                }
            }
        }
    }
}