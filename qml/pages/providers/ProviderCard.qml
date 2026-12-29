import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../components" as Components
import PrismQML as Fluent

// 单个供应商卡片。对照上游 ProviderCard.tsx 的精简版：
// 名称 + 使用中徽标 + base URL 摘要 + 切换/编辑/删除/上移/下移。
// 上游的额度页脚、连通检测、拖拽、故障转移队列本轮不做。
//
// P0-A 试点（§6.4 第 2 步）：基座由 Fluent.Card 换成 Components.AppCard（薄封装，
// 契约继承 Card：cardType/title/content/clickEnabled/signal clicked() 全数可用）。
// 本卡不设 title ⇒ AppCard 的「非空标题自动 type_header」分支不触发，默认路径与
// 原 Fluent.Card 完全一致；cardType 仍按 isCurrent 显式指定（实例化处绑定优先级
// 高于组件内绑定）。
Components.AppCard {
    id: root

    // Provider 对象（上游 src/types.ts），含 settingsConfig
    property var provider: ({})
    property bool isCurrent: false
    property bool isFirst: false
    property bool isLast: false
    // 卡片正文文字（settingsConfig 里的 base url 键，跨 claude/codex/gemini）
    property string baseUrlText: ""
    // 非空 = 删除按钮禁用并显示该原因（对齐上游 deleteDisabledReason）
    property string deleteBlockedReason: ""
    // additive 应用（kimi/copilot/qoder）：主按钮文案为「启用」并多一个「移出配置」
    property string switchText: "切换"
    property bool showRemoveFromConfig: false
    property bool inLiveConfig: false
    // V1.3 H 批（OpenCode 默认模型芯片，presentation.ts:1451-1461）：
    // defaultModelChipLabel 非空 = 这张卡是默认模型所属家 → 显示「默认模型 <model>」
    // 芯片且删除按钮禁用（reason 由页面给 providerCard.reason.defaultCannotRemove）；
    // setDefaultModels 非空 = 可设默认为这家（「设为默认」入口，单模型直接设、
    // 多模型弹选择）。
    property string defaultModelChipLabel: ""
    property var setDefaultModels: []      // string[] 模型 id 列表
    // 与 setDefaultModels 同长的按钮文案数组（页面拼好传入：单模型＝
    // providerCard.action.setDefault「设为默认」；多模型＝该文案＋模型名，
    // 对齐上游 submenu options 的 label 语义 presentation.ts:957-965）
    property var setDefaultLabels: []
    signal setDefaultModel(string modelId)

    function _modelIdsFor(index) {
        return (index >= 0 && index < setDefaultModels.length)
               ? String(setDefaultModels[index]) : "";
    }

    signal switchRequested()
    signal editRequested()
    signal deleteRequested()
    signal removeFromConfigRequested()
    signal moveUpRequested()
    signal moveDownRequested()

    cardType: isCurrent ? Fluent.Enums.card.type_elevated : Fluent.Enums.card.type_hover
    Layout.fillWidth: true

    ColumnLayout {
        anchors.fill: parent
        spacing: Fluent.Enums.spacing.m

        RowLayout {
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.l

            Fluent.Label {
                text: root.provider.name || ""
                font.pixelSize: Fluent.Enums.typography.subtitle
                font.bold: true
            }

            // card-exempt: 胶囊徽标非卡片容器——Fluent.Tag/Badge 的圆角与内边距
            // 形态（Tag._tagRadius=radius.small＋点标记）与本处 pill 药丸不符，
            // 换控件即改视觉 ⇒ 按红线 22 保留手拼。
            Rectangle {
                visible: root.isCurrent
                radius: Fluent.Enums.radius.pill   // card-exempt: pill 药丸徽标，见上
                color: Fluent.Enums.stateColor.selected
                implicitWidth: badgeText.implicitWidth + Fluent.Enums.spacing.xl
                implicitHeight: badgeText.implicitHeight + Fluent.Enums.spacing.s
                Fluent.Label {
                    id: badgeText
                    anchors.centerIn: parent
                    text: "使用中"
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.accentColor
                }
            }

            Rectangle {
                visible: root.inLiveConfig
                radius: Fluent.Enums.radius.pill   // card-exempt: pill 药丸徽标，同 isCurrent 那枚
                color: Fluent.Enums.stateColor.track
                implicitWidth: liveText.implicitWidth + Fluent.Enums.spacing.l
                implicitHeight: liveText.implicitHeight + Fluent.Enums.spacing.xs
                Fluent.Label {
                    id: liveText
                    anchors.centerIn: parent
                    text: "已加入配置"
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.secondaryForeground
                }
            }

            // 「默认模型 <model>」芯片（上游 presentation.ts:1456-1461 tone
            // "outline" → CardChipBadge :110-131 描边样式）。文案键
            // providerCard.chip.defaultModel{model}。
            Rectangle {
                visible: root.defaultModelChipLabel !== ""
                radius: Fluent.Enums.radius.pill   // card-exempt: outline 描边芯片（上游 CardChipBadge:110-131），Tag 无 outline 形态
                color: "transparent"
                border.width: 1
                border.color: Fluent.Enums.stateColor.borderStrong
                implicitWidth: defaultChipText.implicitWidth + Fluent.Enums.spacing.l
                implicitHeight: defaultChipText.implicitHeight + Fluent.Enums.spacing.xs
                Fluent.Label {
                    id: defaultChipText
                    anchors.centerIn: parent
                    text: root.defaultModelChipLabel
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.secondaryForeground
                }
            }

            Item { Layout.fillWidth: true }

            // 「设为默认」（上游 presentation.ts:944-969 setDefaultMenuItem：放
            // 「更多」菜单不占主操作位；本端无下拉菜单 → 平铺按钮，单模型直接设、
            // 多模型逐个列出（submenu 的等价物）。文案由页面按上游 label 规则
            // 拼好传入（providerCard.action.setDefault ＋ 多模型时附模型名）。
            Repeater {
                model: root.setDefaultLabels
                delegate: Fluent.Button {
                    required property int index
                    required property var modelData
                    text: String(modelData)
                    onClicked: root.setDefaultModel(root._modelIdsFor(index))
                }
            }

            // 切换
            Fluent.Button {
                visible: !root.isCurrent || root.showRemoveFromConfig
                text: root.switchText
                style: Fluent.Enums.button.style_primary
                enabled: !root.isCurrent
                onClicked: root.switchRequested()
            }

            Fluent.Button {
                visible: root.showRemoveFromConfig
                text: "移出配置"
                onClicked: root.removeFromConfigRequested()
            }

            Fluent.Button { icon: "Edit"; onClicked: root.editRequested() }
            Fluent.Button {
                icon: "Delete"; enabled: root.deleteBlockedReason === ""
                onClicked: root.deleteRequested()
            }
            Fluent.Button {
                icon: "ArrowUp"
                enabled: !root.isFirst
                onClicked: root.moveUpRequested()
            }
            Fluent.Button {
                icon: "ArrowDown"
                enabled: !root.isLast
                onClicked: root.moveDownRequested()
            }
        }

        Fluent.Label {
            visible: root.baseUrlText !== ""
            text: root.baseUrlText
            font.pixelSize: Fluent.Enums.typography.caption
            customTextColor: Fluent.Enums.secondaryForeground
        }

        Fluent.Label {
            visible: root.deleteBlockedReason !== ""
            text: root.deleteBlockedReason
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.statusLevel.getColorByLevel(Fluent.Enums.statusLevel.warning)
        }
    }
}