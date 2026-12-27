// I18n.qml — 外壳文案入口 singleton（真实 locale + 内置兜底 + {{var}} 插值）。
//
// 数据来源（2026-12-23 契约核对）：
//   shared/locales/prismqml/<code>.json —— data 会话产物，扁平点路径 key、8 语言齐全、
//   5165 叶子 key；其中 875 个含 {{var}} 插值，而 PrismQML Translator.tr() 无插值，
//   故本文件自带 fmt(key, vars)。
//   PrismQML Translator 自身只读它模块内 i18n/ 目录（Translator._i18nPath，同步 XHR），
//   <PrismQML 仓库> 只读不可注入我们的词典 ⇒ 外壳不复用 Translator 取词，自行装载。
//
// 装载方式：与 PrismQML Translator 相同的同步 XHR（Qt.resolvedUrl 相对本文件指向
// ../../shared/locales/prismqml/zh_CN.json；file:// 同步 GET 为 Translator 已验证机制）。
// 加载在 Component.onCompleted 内完成（不在任何属性绑定求值路径上——首版把
// _ensureLoaded() 放进 tr() 再由 nav/common 绑定调用，写 _dict/_loadAttempted
// 触发绑定环，宿主实测 Binding loop detected，已按指挥官要求挪出）；
// 加载失败回退内置精简表，再缺省返回 key。
//
// 语言：默认 zh_CN；setLanguage(code) 可切换（文件名即 code）。
// 宿主配合项：运行时 qml/ 与 shared/ 必须保持仓库内相对布局（load_root 以文件路径
// 加载本单例即满足）；若未来打包把 qml/ 拷到别处，需由宿主提供 LocaleService 传路径
// （未实现，见 README「i18n」节）。
pragma Singleton

import QtQuick

QtObject {
    id: catalog

    // ==================== Public Props ====================
    property string language: "zh_CN"

    // ==================== Internal State ====================
    property var _dict: null          // 当前语言词典；null=未装载
    property bool _loadAttempted: false

    // 内置兜底表：locale 文件不可用时维持外壳基本可用（key 与 prismqml/*.json 同名）。
    readonly property var _fallback: ({
        "nav.expandSidebar": "展开侧栏",
        "nav.collapseSidebar": "收起侧栏",
        "nav.appsGroup": "应用",
        "nav.skills": "Skills",
        "nav.plugins": "插件",
        "nav.prompts": "提示词",
        "nav.sessions": "会话",
        "nav.auth": "授权中心",
        "nav.usage": "用量统计",
        "nav.apps": "应用",
        "nav.settings": "设置",
        "appPage.providers": "供应商",
        "common.cancel": "取消",
        "common.confirm": "确定",
        "common.close": "关闭",
        "common.loading": "加载中...",
        "common.retry": "重试",
        "common.refresh": "刷新",
        "common.search": "查询",
        "common.delete": "删除",
        "common.save": "保存",
        "header.toggleDarkMode": "切换到暗色模式",
        "header.toggleLightMode": "切换到亮色模式"
    })

    // 迁移占位文案（上游词典没有对应条目，属外壳自有文案，保留内置）。
    readonly property var pages: ({
        mcpPlaceholder: "MCP 管理页迁移中",
        skillsPlaceholder: "Skills 页迁移中",
        pluginsPlaceholder: "插件页迁移中",
        promptsPlaceholder: "提示词页迁移中",
        sessionsPlaceholder: "会话页迁移中",
        authPlaceholder: "授权中心页迁移中",
        usagePlaceholder: "用量统计页迁移中",
        appsPlaceholder: "应用管理页迁移中",
        settingsPlaceholder: "设置页迁移中"
    })

    // ==================== Section Views（沿用旧访问形态，取自词典+兜底） ====================
    // 绑定依赖 _dict：onCompleted 装载完成（或 setLanguage 重载）后自动重算；
    // 求值路径只读 _dict/_fallback，不再有任何写入 ⇒ 无绑定环。
    readonly property var nav: _sectionView([
        ["expandSidebar", "nav.expandSidebar"],
        ["collapseSidebar", "nav.collapseSidebar"],
        ["appsGroup", "nav.appsGroup"],
        ["skills", "nav.skills"],
        ["plugins", "nav.plugins"],
        ["prompts", "nav.prompts"],
        ["sessions", "nav.sessions"],
        ["auth", "nav.auth"],
        ["usage", "nav.usage"],
        ["apps", "nav.apps"],
        ["settings", "nav.settings"],
        ["providers", "appPage.providers"]
    ])
    readonly property var common: _sectionView([
        ["cancel", "common.cancel"],
        ["confirm", "common.confirm"],
        ["close", "common.close"],
        ["loading", "common.loading"],
        ["retry", "common.retry"],
        ["refresh", "common.refresh"],
        ["search", "common.search"],
        ["delete", "common.delete"],
        ["save", "common.save"]
    ])
    readonly property var header: _sectionView([
        ["toggleDarkMode", "header.toggleDarkMode"],
        ["toggleLightMode", "header.toggleLightMode"]
    ])

    // ==================== Functions ====================
    function _entry(key, fallback) {
        return (typeof catalog._fallback[key] === "string") ? catalog._fallback[key] : (fallback || key)
    }

    // 构建一组 section 视图对象。调用方绑定依赖 _dict/_loadAttempted（经 _raw），
    // 函数体内对这两个属性的读取建立依赖，装载完成后绑定自动失效重算。
    function _sectionView(pairs) {
        var dict = _dict // 绑定依赖锚点之一
        var attempted = _loadAttempted // 绑定依赖锚点之二（装载失败也触发一次重算）
        void dict; void attempted
        var out = ({})
        for (var i = 0; i < pairs.length; ++i)
            out[pairs[i][0]] = tr(pairs[i][1])
        return out
    }

    function _ensureLoaded() {
        if (_loadAttempted) return
        _loadAttempted = true
        var url = Qt.resolvedUrl("../../shared/locales/prismqml/" + language + ".json")
        try {
            var xhr = new XMLHttpRequest()
            xhr.open("GET", url, false) // 同步：与 PrismQML Translator._loadTranslation 同机制
            xhr.send()
            if (xhr.status === 200 || xhr.status === 0) {
                _dict = JSON.parse(xhr.responseText)
                return
            }
            console.warn("I18n: 无法加载 " + url + "，status=" + xhr.status + "，回退内置表")
        } catch (e) {
            console.warn("I18n: 加载 " + url + " 异常：" + e + "，回退内置表")
        }
        _dict = null
    }

    /** tr(key, fallback)：词典 → 内置表 → fallback → key。只读，不触发加载。 */
    function tr(key, fallback) {
        var k = String(key)
        if (_dict && typeof _dict[k] === "string" && _dict[k] !== "")
            return _dict[k]
        if (catalog._fallback[k] !== undefined)
            return catalog._fallback[k]
        return fallback !== undefined ? fallback : k
    }

    /** fmt(key, vars)：取词后做 {{var}} 替换（PrismQML tr() 无插值，此处自封装）。 */
    function fmt(key, vars) {
        var text = tr(key)
        if (!vars) return text
        for (var name in vars)
            text = text.split("{{" + name + "}}").join(String(vars[name]))
        return text
    }

    /** setLanguage(code)：切换语言并重新装载；code 须为 shared/locales/prismqml/ 下文件名。 */
    function setLanguage(code) {
        var next = String(code)
        if (next === language) return
        language = next
        _dict = null
        _loadAttempted = false
        _ensureLoaded()
    }

    // ==================== Lifecycle ====================
    // 装载不进任何属性绑定求值路径（首版 Binding loop 根因）；在单例完成时执行。
    Component.onCompleted: _ensureLoaded()
}