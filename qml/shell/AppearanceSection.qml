// AppearanceSection — 外观设置区：明暗主题 + 设计皮肤切换（外壳可用的真实入口）。
//
// API 来源（已按 PrismQML 源码核实，2026-12-23）：
//   - cpp/src/Registry.cpp:49 把 ThemeManager/ConfigManager 注册为上下文属性；
//     examples/pages/SettingsPage.qml:132-224 官方用法即 ConfigManager.theme/
//     themeOptions/skin/skinOptions/setTheme/setSkin。
//   - ThemeManager.setThemeFromQml/setSkinFromQml 也存在（cpp/include/prism/ThemeManager.h
//     public slots），但官方示例选 ConfigManager 路径（带持久化语义），此处从之。
//   - 文案 key 来自 shared/locales/prismqml/zh_CN.json：settings.theme /
//     settings.themeDark/themeLight/themeSystem、header.toggleDarkMode/toggleLightMode、
//     apps.claude 等应用名；设计皮肤名称用 PrismQML Translator tr()（skin_fluent_design
//     等 key，见 examples SettingsPage）。
import QtQuick
import PrismQML as Fluent
import "../theme" as Theme

Column {
    id: control

    spacing: Theme.Constants.spacing.l
    width: parent ? parent.width : 0

    // ---- 明暗主题（light/dark/auto 三选一，对齐上游 settings.theme*）----
    Fluent.SettingsCard {
        id: themeCard
        objectName: "appearanceThemeCard"
        width: control.width
        title: Theme.I18n.tr("settings.theme", "明暗")
        content: Theme.I18n.tr("settings.themeHint", "选择应用的外观主题，立即生效。")
        icon: Fluent.Enums.iconPath + "DarkTheme.svg"
        type: Fluent.Enums.settingCard.type_combobox
        readonly property var themeValues:
            typeof ConfigManager !== "undefined" && ConfigManager ? ConfigManager.themeOptions : []
        model: [
            Theme.I18n.tr("settings.themeLight", "月之亮面"),
            Theme.I18n.tr("settings.themeDark", "月之暗面"),
            Theme.I18n.tr("settings.themeSystem", "跟随系统")
        ]
        currentIndex: themeCard.themeValues.length > 0
            ? themeCard.themeValues.indexOf(
                  typeof ConfigManager !== "undefined" && ConfigManager ? ConfigManager.theme : "")
            : 0
        onIndexSelected: function (idx) {
            if (idx >= 0 && idx < themeCard.themeValues.length
                    && typeof ConfigManager !== "undefined" && ConfigManager)
                ConfigManager.setTheme(themeCard.themeValues[idx])
        }
    }

    // ---- 设计皮肤（fluent/neobrutalism/vintage_ticket/neumorphism）----
    Fluent.SettingsCard {
        id: skinCard
        objectName: "appearanceSkinCard"
        width: control.width
        title: { Fluent.Translator._v; return Fluent.Translator.tr("design_skin") }
        content: { Fluent.Translator._v; return Fluent.Translator.tr("design_skin_description") }
        icon: Fluent.Enums.iconPath + "Color.svg"
        type: Fluent.Enums.settingCard.type_combobox
        readonly property var skinValues:
            typeof ConfigManager !== "undefined" && ConfigManager ? ConfigManager.skinOptions : []
        // 官方 examples SettingsPage 同款写法：翻译版本触发器放绑定开头。
        model: {
            Fluent.Translator._v
            return [
                Fluent.Translator.tr("skin_fluent_design"),
                Fluent.Translator.tr("skin_neobrutalism"),
                Fluent.Translator.tr("skin_vintage_ticket"),
                Fluent.Translator.tr("skin_neumorphism")
            ]
        }
        currentIndex: skinCard.skinValues.length > 0
            ? skinCard.skinValues.indexOf(
                  typeof ConfigManager !== "undefined" && ConfigManager ? ConfigManager.skin : "")
            : 0
        onIndexSelected: function (idx) {
            if (idx >= 0 && idx < skinCard.skinValues.length
                    && typeof ConfigManager !== "undefined" && ConfigManager)
                ConfigManager.setSkin(skinCard.skinValues[idx])
        }
    }
}