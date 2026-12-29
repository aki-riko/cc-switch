import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import PrismQML as Fluent

// 提示词新增/编辑对话框。对照上游 PromptFormPanel.tsx 的表单字段与提交结构：
//   upsert_prompt { app, id, prompt }，prompt = Prompt{ id, name, content,
//   description?, enabled, createdAt?, updatedAt? }（src/lib/api/prompts.ts）。
// 必填校验对齐上游：name 非空（nameRequired）；content 允许为空但上游有字节数
// 提示（bodyBytes），这里只做 name 必填 + content 字符串检查。
Fluent.DialogBoxCore {
    id: root

    // null = 新增；非 null = 编辑该 Prompt
    property var editingPrompt: null
    property string appName: ""
    property bool busy: false
    property string errorMessage: ""

    signal saved()   // 保存成功（调用方负责刷新）

    // DialogBoxCore 基类无 title 属性（只有 a11yName），标题放 body 首行
    readonly property string dialogTitle: editingPrompt ? "编辑提示词" : "添加提示词"
    a11yName: dialogTitle

    function openFor(prompt, app) {
        appName = app;
        editingPrompt = prompt;
        nameField.text = prompt ? (prompt.name || "") : "";
        descField.text = prompt ? (prompt.description || "") : "";
        contentArea.text = prompt ? (prompt.content || "") : "";
        errorMessage = "";
        root.open();
    }

    // ==================== Body ====================
    ColumnLayout {
        // ⚠ 不用 anchors.fill: parent，理由同 ProviderFormDialog（DialogBoxCore
        //   childrenRect↔fill 反馈环压扁弹窗）。
        spacing: Fluent.Enums.spacing.xl

        Fluent.Label {
            text: root.dialogTitle
            font.pixelSize: Fluent.Enums.typography.subtitle
            font.bold: true
        }

        Fluent.LineEdit {
            id: nameField
            Layout.fillWidth: true
            label: "名称 *"
            placeholderText: "例如 团队编码规范"
        }

        Fluent.LineEdit {
            id: descField
            Layout.fillWidth: true
            label: "说明"
            placeholderText: "可选，只在 CC Switch 里显示"
        }

        Fluent.Label {
            text: "正文（写入应用提示词文件的内容，Markdown）"
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
        }

        Fluent.TextEdit {
            id: contentArea
            Layout.fillWidth: true
            Layout.preferredHeight: 240
            multilineType: Fluent.Enums.input.multiline_plain
            placeholderText: "# 文件名\n\n用 Markdown 写给应用的长期说明…"
        }

        // P0-A：错误条走共用件；该处原本无重试按钮 ⇒ 不加 retryText（行为不变）。
        // 审计①判定：**合规（用户文案/混源）**，不拆。errorMessage 来源混合：
        // :113「名称必填」为页面自写校验文案，:137 catch 分支才是机器原文。
        // 拆 detail 会把校验句截断 ⇒ 保持原样。
        Components.AppErrorNotice {
            visible: root.errorMessage !== ""
            Layout.fillWidth: true
            message: root.errorMessage
        }

    }

    // ==================== Footer ====================
    footer: Component {
        Row {
            spacing: Fluent.Enums.spacing.l

            Fluent.Button {
                text: root.busy ? "保存中..." : "保存"
                style: Fluent.Enums.button.style_primary
                enabled: !root.busy
                width: Fluent.Enums.dialog.buttonWidth
                height: Fluent.Enums.dialog.buttonHeight
                onClicked: root._save()
            }
            Fluent.Button {
                text: "取消"
                style: Fluent.Enums.button.style_default
                width: Fluent.Enums.dialog.buttonWidth
                height: Fluent.Enums.dialog.buttonHeight
                onClicked: root.close()
            }
        }
    }

    // ==================== 逻辑 ====================
    function _save() {
        var name = nameField.text.trim();
        if (name === "") { root.errorMessage = "名称必填"; return; }
        root.errorMessage = "";
        root.busy = true;

        var base = root.editingPrompt || {};
        var prompt = {
            id: base.id !== undefined ? base.id : ("prompt-" + Date.now().toString(36)),
            name: name,
            content: contentArea.text,
            description: descField.text.trim() || undefined,
            // 新建默认启用（上游新表单默认 enabled: true；编辑保留原值）
            enabled: base.enabled !== undefined ? base.enabled : true,
            createdAt: base.createdAt,
            updatedAt: Date.now()
        };
        // 键名对齐上游 prompts.ts：upsert_prompt { app, id, prompt }
        Api.invoke("upsert_prompt", { app: root.appName, id: prompt.id, prompt: prompt })
            .then(function () {
                root.busy = false;
                root.saved();
                root.close();
            })
            .catch(function (e) {
                root.busy = false;
                root.errorMessage = e && e.message ? e.message : String(e);
            });
    }
}