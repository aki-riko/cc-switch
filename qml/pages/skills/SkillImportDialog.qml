// SkillImportDialog — 「导入本机已有的 Skill」对话框
// （上游 components/skills/SkillImportDialog.tsx 的 QML 形态，宽 560→本端 560）。
//
// 契约（命令均已核对；**import_skills_from_apps 在 backend host/mod.rs 未注册**——
// commands/skill.rs:142 有实现、Tauri lib.rs:1859 挂了、reg! 缺失，真实后端下会
// reject「未注册的命令」并如实进错误 Toast；mock 已实现等价语义供冒烟）：
//   scan_unmanaged_skills（无参）→ UnmanagedSkill[]
//     （backend app_config.rs:183-197 camelCase {directory,name,description?,foundIn,path}；
//      description skip_serializing_if None）
//   import_skills_from_apps { imports: ImportSkillSelection[] } → InstalledSkill[]
//     （commands/skill.rs:142-151；ImportSkillSelection camelCase
//      {directory, apps: SkillApps}——services/skill.rs:446-452，apps serde default）
//
// 交互语义逐条对齐上游 SkillImportDialog.tsx：
//   - 打开即全选（selected 初值＝全部 directory，:44-46）。
//   - 应用勾选默认＝所有条目 foundIn 里出现过的受管应用（defaultApps，:50-58）；
//     pi/omp 不在候选里（NATIVE_DIR_APPS :15——它们的启用状态由原生目录决定）。
//   - 搜索过滤 name/directory/foundIn 标签（:66-72）；全选/全不选按钮（:143-153）。
//   - 提交（submit :82-104）：对每个勾选项组 apps——默认应用只给在它那里发现过的
//     Skill；额外勾选的应用给全部选中项；openclaw/pi 显式 false 打头，其余
//     IMPORT_APP_IDS 逐个写布尔（防漏字段，注释点名 ZCode 曾被漏）。
//   - 导入按钮文案 skillsPage.import.submit{count}=「导入 N 个」；空选择禁用；
//     isImporting 期间两按钮禁用（:246-262）。
//   - 成功/失败 toast 在页面侧（handleImport，UnifiedSkillsPanel.tsx:737-748：
//     成功 skills.importSuccess{count=imported.length}＋关框；失败 common.error＋原文）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

pragma ComponentBehavior: Bound

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）。
    body.width: implicitWidth
    body.height: implicitHeight

    // 页面接线：提交勾选项（ImportSkillSelection[]），页面调 import_skills_from_apps
    signal importRequested(var imports)

    property var _skills: []           // UnmanagedSkill[]
    property string _query: ""
    property var _selectedDirs: []     // string[]（勾选的 directory）
    property var _selectedApps: []     // string[]（勾选的应用 id）
    property bool _importing: false    // 页面驱动（isImporting 语义）

    // APP_DISPLAY_NAME 子集（AppGlyph.tsx:7-27；品牌名不翻译）
    readonly property var _appNames: ({
        claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI",
        grokbuild: "Grok Build", opencode: "OpenCode", openclaw: "OpenClaw",
        hermes: "Hermes", pi: "Pi", mcode: "MiniMax Code", kimi: "Kimi Code",
        dsh: "DeepSeek Harness", qoder: "Qoder CLI", agy: "Antigravity",
        omp: "Oh My Pi", copilot: "GitHub Copilot CLI",
        workbuddy: "WorkBuddy", codebuddy: "CodeBuddy CLI", zcode: "ZCode"
    })

    // IMPORT_APP_IDS（SkillImportDialog.tsx:15-18）＝APP_IDS_WITH.skills 去掉
    // pi/omp（appSpecs.ts APP_SPECS：claude/codex/gemini/grokbuild/opencode/hermes/
    // mcode/kimi/dsh/agy/copilot/workbuddy/codebuddy/zcode/qoder 有 skills 能力，
    // claude-desktop/openclaw 没有）。
    readonly property var _importAppIds: [
        "claude", "codex", "gemini", "grokbuild", "opencode", "hermes",
        "mcode", "kimi", "dsh", "agy", "copilot", "workbuddy",
        "codebuddy", "zcode", "qoder"
    ]
    readonly property var _nativeDirApps: ["pi", "omp"]

    function openFor(skills) {
        var list = Array.isArray(skills) ? skills : []
        _skills = list
        _query = ""
        // 打开即全选（上游 :44-46）
        var dirs = []
        for (var i = 0; i < list.length; ++i) dirs.push(String(list[i].directory))
        _selectedDirs = dirs
        // 默认勾「发现于」里出现过的受管应用（上游 :50-58 defaultApps）
        var appSet = {}
        for (var j = 0; j < list.length; ++j) {
            var found = list[j].foundIn || []
            for (var k = 0; k < found.length; ++k) {
                if (_importAppIds.indexOf(found[k]) >= 0) appSet[found[k]] = true
            }
        }
        var apps = []
        for (var m = 0; m < _importAppIds.length; ++m)
            if (appSet[_importAppIds[m]]) apps.push(_importAppIds[m])
        _selectedApps = apps
        control.open()
    }

    // foundLabel（上游 :60-65）：受管应用→显示名；agents→固定路径文案；cc-switch→键文案
    function _foundLabel(found) {
        if (_importAppIds.indexOf(found) >= 0 || _nativeDirApps.indexOf(found) >= 0)
            return _appNames[found] !== undefined ? _appNames[found] : found
        if (found === "agents") return "~/.agents/skills"
        if (found === "cc-switch") return Theme.I18n.tr("skillsPage.import.foundCcSwitch", "")
        return found
    }

    // 过滤（上游 :66-72：name/directory/foundIn 标签任一命中）
    readonly property var _visible: {
        var q = control._query.trim().toLowerCase()
        var out = []
        for (var i = 0; i < control._skills.length; ++i) {
            var s = control._skills[i]
            if (q === "") { out.push(s); continue }
            var labels = []
            var found = s.foundIn || []
            for (var j = 0; j < found.length; ++j) labels.push(control._foundLabel(found[j]))
            var hay = [String(s.name || ""), String(s.directory || "")].concat(labels)
            for (var k = 0; k < hay.length; ++k) {
                if (hay[k].toLowerCase().indexOf(q) >= 0) { out.push(s); break }
            }
        }
        return out
    }

    function _toggleDir(directory, checked) {
        var next = control._selectedDirs.slice()
        var at = next.indexOf(directory)
        if (checked && at < 0) next.push(directory)
        else if (!checked && at >= 0) next.splice(at, 1)
        control._selectedDirs = next
    }

    function _toggleApp(app, checked) {
        var next = control._selectedApps.slice()
        var at = next.indexOf(app)
        if (checked && at < 0) next.push(app)
        else if (!checked && at >= 0) next.splice(at, 1)
        control._selectedApps = next
    }

    // submit（上游 :82-104）：默认应用只给在它那里发现过的 Skill；额外勾选的应用
    // 给全部选中项；apps 对象 openclaw/pi 显式 false 打头＋IMPORT_APP_IDS 逐个写。
    function submit() {
        if (_selectedDirs.length === 0 || _importing) return
        var appSet = {}
        for (var a = 0; a < _selectedApps.length; ++a) appSet[_selectedApps[a]] = true
        var imports = []
        for (var i = 0; i < _skills.length; ++i) {
            var s = _skills[i]
            if (_selectedDirs.indexOf(String(s.directory)) < 0) continue
            var chosen = {}
            for (var b in appSet)
                if (!(_importAppIds.indexOf(b) >= 0 && (s.foundIn || []).indexOf(b) < 0))
                    chosen[b] = true
            var apps = { openclaw: false, pi: false }
            for (var c = 0; c < _importAppIds.length; ++c)
                apps[_importAppIds[c]] = chosen[_importAppIds[c]] === true
            imports.push({ directory: s.directory, apps: apps })
        }
        control.importRequested(imports)
    }

    implicitWidth: 560                   // 上游 V7Dialog width={560}（SkillImportDialog.tsx:108）
    implicitHeight: Math.min(col.implicitHeight + Theme.Constants.spacing.xxxl * 2, 640)

    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skillsPage.import.title", "")
        }
        Fluent.Label {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            type: Fluent.Enums.label.type_caption
            customTextColor: Fluent.Enums.textColor.secondary
            // lead（说明会复制一份、原文件不动）。上游 helpTitle/help 是 HelpTip
            // 悬浮提示；本端无 HelpTip，且 **Fluent.Label 没有任何 tooltip 成员**
            // （PrismQML controls/data/Label/Label.qml 可写属性仅 skinContext/type/
            // url/underlineOnHover/customTextColor），原先写的 `toolTipText` 是不存在
            // 的属性 ⇒ 类型解析期判死整页（load_root 返 Err、零窗口）。toolTipText
            // 属 QtQuick.Tooltip 附加属性，需 Controls import + hoverHandler，故按
            // 本注释原有思路**直接把文案显示出来**。
            text: Theme.I18n.tr("skillsPage.import.lead", "")
                  + "\n" + Theme.I18n.tr("skillsPage.import.helpTitle", "") + "："
                  + Theme.I18n.tr("skillsPage.import.help", "")
        }

        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.s

            Components.AppTextField {
                Layout.fillWidth: true
                placeholder: Theme.I18n.tr("skillsPage.import.searchPlaceholder", "")
                text: control._query
                onTextChanged: control._query = text
            }
            Components.AppButton {
                text: Theme.I18n.tr("skillsPage.import.selectAll", "")
                onClicked: {
                    // 上游全选＝对**全部** skills 置选（不是当前过滤结果，:145-147）
                    var all = []
                    for (var j = 0; j < control._skills.length; ++j)
                        all.push(String(control._skills[j].directory))
                    control._selectedDirs = all
                }
            }
            Components.AppButton {
                text: Theme.I18n.tr("skillsPage.import.selectNone", "")
                onClicked: control._selectedDirs = []
            }
        }

        // 条目列表（上游 :155-203：勾选框＋name＋directory（不同时才显示）＋
        // 「发现于：<标签串>」，title=path 悬停）
        Fluent.ScrollArea {
            Layout.fillWidth: true
            Layout.preferredHeight: Math.min(listCol.implicitHeight, 212)  // 上游 max-h-[212px]
            clip: true

            ColumnLayout {
                id: listCol
                width: parent ? parent.width : 0
                spacing: Theme.Constants.spacing.xs

                Repeater {
                    model: control._visible

                    delegate: RowLayout {
                        required property int index
                        required property var modelData
                        readonly property var skill: control._visible[index]
                        readonly property string dirKey: String(skill.directory || "")
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.s

                        Fluent.CheckBox {
                            checked: control._selectedDirs.indexOf(dirKey) >= 0
                            onToggled: control._toggleDir(dirKey, checked)
                        }

                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: 2

                            RowLayout {
                                Layout.fillWidth: true
                                spacing: Theme.Constants.spacing.xs

                                Fluent.Label {
                                    elide: Text.ElideRight
                                    Layout.fillWidth: true
                                    font.pixelSize: Fluent.Enums.typography.body
                                    font.bold: true
                                    text: String(skill.name || "")
                                }
                                // showDir（上游 :160-161）：directory 与 name 不同才显示
                                Fluent.Label {
                                    visible: dirKey.toLowerCase() !== String(skill.name || "").toLowerCase()
                                    elide: Text.ElideRight
                                    Layout.maximumWidth: 180
                                    font.pixelSize: Fluent.Enums.typography.captionCompact
                                    customTextColor: Fluent.Enums.textColor.secondary
                                    text: dirKey
                                }
                            }
                            Fluent.Label {
                                Layout.fillWidth: true
                                elide: Text.ElideRight
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                customTextColor: Fluent.Enums.textColor.secondary
                                // 上游把完整路径放在 tooltip 里；Label 无 tooltip 成员
                                // （见 :173-178 注释）⇒ 完整路径直接拼进行文，省略号
                                // 仍由 elide 处理，鼠标不可达时信息不丢。
                                text: {
                                    var labels = []
                                    var found = skill.foundIn || []
                                    for (var i = 0; i < found.length; ++i)
                                        labels.push(control._foundLabel(found[i]))
                                    var base = Theme.I18n.fmt("skillsPage.import.foundIn",
                                                          { places: labels.join(Theme.I18n.tr("mcpPage.listSeparator", "、")) })
                                    var path = String(skill.path || "")
                                    return path ? base + "\n" + path : base
                                }
                            }
                        }
                    }
                }
            }
        }

        // 应用选择区（上游 :205-236；两列网格→本端 FlowLayout 等价，
        // PrismQML controls/containers/Layout/FlowLayout.qml：columnCount 固定列数、
        // 高度自适应内容，包一层 ColumnLayout 供其测量）
        Fluent.Label {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
            // 同 :173-178——appsHelpTitle/appsHelp 改为直接显示，不用 tooltip。
            text: Theme.I18n.tr("skillsPage.import.appsTitle", "")
                  + "\n" + Theme.I18n.tr("skillsPage.import.appsHelpTitle", "") + "："
                  + Theme.I18n.tr("skillsPage.import.appsHelp", "")
        }
        ColumnLayout {
            Layout.fillWidth: true

            Fluent.FlowLayout {
                id: appFlow
                Layout.fillWidth: true
                columnCount: 2

                Repeater {
                    model: control._importAppIds

                    delegate: RowLayout {
                        required property int index
                        required property var modelData
                        readonly property string app: String(modelData)
                        spacing: Theme.Constants.spacing.xs

                        Fluent.CheckBox {
                            checked: control._selectedApps.indexOf(app) >= 0
                            onToggled: control._toggleApp(app, checked)
                        }
                        Fluent.Label {
                            elide: Text.ElideRight
                            text: control._appNames[app] !== undefined ? control._appNames[app] : app
                        }
                    }
                }
            }
        }

        RowLayout {
            Layout.alignment: Qt.AlignRight
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Item { Layout.fillWidth: true }
            Components.AppButton {
                text: Theme.I18n.common.cancel || ""
                enabled: !control._importing
                onClicked: control.close()
            }
            Components.AppButton {
                primary: true
                // submit{count}＝「导入 N 个」；空选择或导入中禁用（上游 :246-262）
                text: Theme.I18n.fmt("skillsPage.import.submit", { count: control._selectedDirs.length })
                enabled: !control._importing && control._selectedDirs.length > 0
                onClicked: control.submit()
            }
        }
    }
}