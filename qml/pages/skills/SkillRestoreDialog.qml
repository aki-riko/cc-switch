// SkillRestoreDialog — 「从备份中恢复」列表对话框（只读展示）。
//
// 「从备份中恢复」列表对话框：restore/delete 两按钮 + 确认/刷新流程。
//
// 契约（命令均已注册，键名照抄 backend args camelCase）：
//   restore_skill_backup { backupId, currentApp } → InstalledSkill
//     （host/mod.rs:841-844 → args.rs:588-593 RestoreSkillBackupArgs；
//      上游 skills.ts:248 同键名）
//   delete_skill_backup { backupId } → bool
//     （host/mod.rs:837-840 → args.rs:581-585 SkillBackupDeleteArgs）
//   交互语义逐条对齐上游 UnifiedSkillsPanel.tsx:
//   - handleRestoreFromBackup :844-866：成功 → 关对话框 + 成功 toast(name=installed[0].name)；
//     失败 → 错误 toast(restoring 按钮态文案 restoring/失败 failed)。恢复目标应用 =
//     页面 currentApp（上游 installTo 的首个 target，本页单应用过滤同款简化）。
//   - confirmDeleteBackup :868-911：确认弹窗（deleteConfirmTitle/Message，{{name}} 插值）
//     → 删除 → **无论成败都显式重拉 backups**（上游注释 :878-881：remove_dir_all
//     可能部分完成，仅 invalidate 不够）→ 重拉失败不得把已完成的删除误报为失败
//     （:884-889 console.error 后继续）；删除成功 → 关确认 + 成功 toast(name)；
//     删除失败 → 若重拉结果里该条已不在则也关确认（:894-900），否则保留，toast
//     deleteFailed(描述=原始错误)。
//   行内容与布局沿用首轮只读版（上游 SkillRestoreDialog.tsx:82-95 对齐说明保留于下）。
//   pending = restoring || deleting 时两按钮禁用（上游 :112-126 disabled={pending}）。
//
//   function openFor(backups)  打开并展示传入的 SkillBackupEntry[]（非数组归一为 []）
//   property var _backups: SkillBackupEntry[] | null
//     SkillBackupEntry（backend services/skill.rs:372-379，serde camelCase）：
//       { backupId: String, backupPath: String, createdAt: i64（秒）,
//         skill: InstalledSkill }
//   signal restoreRequested(string backupId)   页面执行恢复
//   signal deleteConfirmed(string backupId, string name)  页面执行删除
//   signal refreshCompleted(var backups)        页面删除流程后的显式重拉结果回填
//   （信号命名避开基类 accepted/rejected/closed——OverlayDialogCore 占用，重名即
//    Duplicate signal name 使类型 unavailable，route-smoke 实测教训。）
//   时间格式化对齐上游 formatSkillBackupDate（:8-13）：Unix 秒 ×1000 → 本地化串。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）；上限 640 对齐原 implicitHeight 封顶意图。
    body.width: Math.min(implicitWidth, 640)
    body.height: Math.min(implicitHeight, 640)

    signal restoreRequested(string backupId)
    signal deleteConfirmed(string backupId, string name)
    signal refreshCompleted(var backups)

    property var _backups: null          // SkillBackupEntry[]；null=未加载
    // 按钮忙态由页面经属性驱动（与 _installing/_backupsLoading 同款分工）：
    property bool _restoring: false
    property bool _deleting: false
    readonly property bool _pending: _restoring || _deleting

    // 删除确认（上游 confirmDeleteBackup 前置的 confirm 弹窗）。嵌套在 MaskedDialog
    // 内是上游同款模式（UnifiedSkillsPanel 的 confirm 与各子 Dialog 并存）。
    Components.ConfirmDialog {
        id: deleteConfirm
        message: Theme.I18n.fmt("skills.restoreFromBackup.deleteConfirmMessage",
                                { name: deleteConfirm._entryName })
        confirmText: Theme.I18n.common.delete || ""
        level: Fluent.Enums.statusLevel.error
        property string _entryName: ""
        onConfirmed: control.deleteConfirmed(control._entryId, deleteConfirm._entryName)
    }

    function requestDelete(index) {
        var e = control._entry(index)
        if (!e) return
        deleteConfirm._entryName = e.skill ? (e.skill.name || "") : ""
        control._entryId = e.backupId || ""
        deleteConfirm.open()
    }
    // 页面在删除失败但条目已不在时调用（上游 :894-900 setConfirm(null) 等价）。
    function dismissDeleteConfirm() {
        deleteConfirm.close()
    }
    property string _entryId: ""

    function openFor(backups) {
        _backups = Array.isArray(backups) ? backups : []
        control.open()
    }

    implicitWidth: 600                   // 上游 V7Dialog width={600}（:33）
    implicitHeight: Math.min(col.implicitHeight + Theme.Constants.spacing.xxxl * 2,
                             560)

    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skills.restoreFromBackup.title", "从备份中恢复")
        }
        Fluent.Label {
            type: Fluent.Enums.label.type_caption
            color: Fluent.Enums.textColor.secondary
            wrapMode: Text.Wrap
            Layout.fillWidth: true
            text: Theme.I18n.tr("skills.restoreFromBackup.description", "")
        }

        // 空态（上游 :64-66 empty 文案）
        Fluent.Label {
            visible: control._backups === null || control._backups.length === 0
            type: Fluent.Enums.label.type_body
            color: Fluent.Enums.textColor.secondary
            Layout.alignment: Qt.AlignHCenter
            Layout.topMargin: Theme.Constants.spacing.xl
            Layout.bottomMargin: Theme.Constants.spacing.xl
            text: Theme.I18n.tr("skills.restoreFromBackup.empty", "暂无可恢复的 Skills 备份")
        }

        ListView {
            id: backupList
            visible: control._backups !== null && control._backups.length > 0
            Layout.fillWidth: true
            Layout.preferredHeight: Math.min(contentHeight, 360)
            clip: true
            model: control._backups ? control._backups.length : 0

            delegate: Rectangle {
                readonly property var backup: control._backups ? control._backups[index] : null
                readonly property var skill: backup ? backup.skill : null
                width: backupList.width
                height: rowCol.implicitHeight + Theme.Constants.spacing.m * 2
                // 无 zebra token（Enums 只有 surfaceColor，项目内无 alternates 先例）：
                // 奇偶行都透明，行间靠顶部分隔线区分（对齐上游 li border-t）。
                color: "transparent"
                border.width: index > 0 ? Fluent.Enums.border.thin : 0
                border.color: Fluent.Enums.dividerColor
                // card-exempt: 列表行分隔形态（透明底+顶部细线）非卡片容器——AppCard
                // 自带底色与内边距会破坏"透明行叠分隔线"的上游观感（li border-t）。
                radius: Fluent.Enums.radius.small

                // 两栏布局对齐上游 SkillRestoreDialog.tsx:76-127：左信息列 flex-1，
                // 右按钮列 shrink-0；pending 时两按钮同禁（:112/:121）。
                RowLayout {
                    id: rowCol
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    anchors.leftMargin: Theme.Constants.spacing.m
                    anchors.rightMargin: Theme.Constants.spacing.m
                    spacing: Theme.Constants.spacing.m

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.xs

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Theme.Constants.spacing.s
                            Fluent.Label {
                                type: Fluent.Enums.label.type_body_strong
                                color: Fluent.Enums.textColor.primary
                                elide: Text.ElideRight
                                Layout.maximumWidth: 240
                                text: control._backupName(index)
                            }
                            Fluent.Label {
                                type: Fluent.Enums.label.type_caption
                                color: Fluent.Enums.textColor.secondary
                                elide: Text.ElideRight
                                Layout.fillWidth: true
                                text: control._backupDirectory(index)
                            }
                        }
                        Fluent.Label {
                            visible: control._backupDescription(index) !== ""
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                            text: control._backupDescription(index)
                        }
                        Fluent.Label {
                            // createdAt key 实值即「备份时间」纯标签（无占位符），拼法照上游 :93。
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                            text: Theme.I18n.tr("skills.restoreFromBackup.createdAt", "")
                                  + ": " + control._backupDate(index)
                        }
                        Fluent.Label {
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                            elide: Text.ElideMiddle
                            Layout.fillWidth: true
                            text: control._backupPath(index)
                        }
                    }

                    ColumnLayout {
                        spacing: Theme.Constants.spacing.xs
                        Components.AppButton {
                            enabled: !control._pending
                            text: control._restoring
                                  ? Theme.I18n.tr("skills.restoreFromBackup.restoring", "恢复中...")
                                  : Theme.I18n.tr("skills.restoreFromBackup.restore", "恢复")
                            onClicked: {
                                var e = control._entry(index)
                                if (e && e.backupId) control.restoreRequested(e.backupId)
                            }
                        }
                        Components.AppButton {
                            style: Fluent.Enums.button.style_transparent
                            enabled: !control._pending
                            text: control._deleting
                                  ? Theme.I18n.tr("skills.restoreFromBackup.deleting", "删除中...")
                                  : Theme.I18n.tr("skills.restoreFromBackup.delete", "删除")
                            onClicked: control.requestDelete(index)
                        }
                    }
                }
            }
        }

        RowLayout {
            Layout.fillWidth: true
            Item { Layout.fillWidth: true }
            Components.AppButton {
                text: Theme.I18n.common.close || ""
                enabled: !control._pending
                onClicked: control.close()
            }
        }
    }

    function _entry(index) {
        return control._backups && index >= 0 && index < control._backups.length
               ? control._backups[index] : null
    }
    function _backupName(index) {
        var e = control._entry(index)
        return e && e.skill ? (e.skill.name || e.skill.id || "") : ""
    }
    function _backupDirectory(index) {
        var e = control._entry(index)
        return e && e.skill ? (e.skill.directory || "") : ""
    }
    function _backupDescription(index) {
        var e = control._entry(index)
        return e && e.skill && e.skill.description ? String(e.skill.description) : ""
    }
    function _backupPath(index) {
        var e = control._entry(index)
        return e ? (e.backupPath || "") : ""
    }
    // 对齐上游 formatSkillBackupDate：Unix 秒 → 本地化日期串；非法值退回原样字符串。
    function _backupDate(index) {
        var e = control._entry(index)
        if (!e || typeof e.createdAt !== "number") return ""
        var d = new Date(e.createdAt * 1000)
        return isNaN(d.getTime()) ? String(e.createdAt)
                                  : Qt.formatDateTime(d, "yyyy-MM-dd hh:mm")
    }
}