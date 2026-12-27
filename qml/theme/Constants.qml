// Constants.qml — cc-switch-prismqml 应用层尺寸/间距令牌 singleton
//
// 原则（PrismQML 铁律）：颜色一律走 Enums（Enums.*），本文件只放"上游界面规格
// → PrismQML token"的换算常量，不自造第二套主题系统。数字全部引用
// Enums.spacing / radius / typography / controlSize / duration，不在这里写字面量。
//
// 用法：
//   import "../theme" as Theme   // qml/shell、qml/components 下按路径换算
//   height: Theme.Constants.pageHeaderHeight
// ⚠ 引擎约束（宿主探针实测 2026-12-23，见共享笔记 app-qml-load-failure-rca.md）：
// pragma Singleton 文件内 `property alias X: Fluent.Enums.Y` 解析别名时找不到 id
// "Fluent"（Invalid alias reference，级联击穿整个组件树）；同位置必须用
// `property var`。对外属性名不变，调用方零改动。I18n.qml 已同查：其引用全为
// 限定访问（Fluent.Translator._v 等），无 alias，安全。
pragma Singleton

import QtQuick
import PrismQML as Fluent

QtObject {
    id: constants

    // 转发改 property var（不是 alias）：取值仍是同一 token 对象，成员访问不变。
    readonly property var spacing: Fluent.Enums.spacing
    readonly property var radius: Fluent.Enums.radius
    readonly property var typography: Fluent.Enums.typography
    readonly property var duration: Fluent.Enums.duration

    // ---- 页头高度：对齐上游 AppPageHeader.tsx PAGE_HEADER_HEIGHT = 52px。
    // 上游没有现成 token；取最接近的间距令牌组合（48 + 4），不新造字面量。
    //
    // ⚠ 取值路径修正（2026-12-26 v1211 真机取证）：原写
    //   `Fluent.Enums.controlSize.titleBarHeight`，而 titleBarHeight 在库里属
    //   **Enums.window** 组（PrismEnums/Metrics.qml:306-311，值 48），
    //   controlSize 是 MetricsControlSize.create(...) 生成的另一组
    //   （同文件 :303）⇒ 原写法取到 undefined，QML 把 undefined 参与算术当 0
    //   ⇒ 本属性恒为 0。真机读数坐实（tok:0, tbh:undefined, sx:4）。
    //   这就是「所有页面页头高 0、标题被上沿裁半」的直接成因——不是布局压掉了
    //   height，而是绑定右端本来就是 0。
    readonly property int pageHeaderHeight:
        Fluent.Enums.window.titleBarHeight + Fluent.Enums.spacing.xs

    // ---- 侧栏：直接复用 NavigationView 的折叠/展开宽度令牌。
    readonly property int sidebarExpandedWidth: Fluent.Enums.controlSize.navPanelExpandWidth
    readonly property int sidebarCompactWidth: Fluent.Enums.controlSize.navPanelCompactWidth

    // ---- 内容区内边距：复用大号间距令牌。
    readonly property int contentPadding: Fluent.Enums.spacing.xxxl
    readonly property int contentGap: Fluent.Enums.spacing.l

    // ---- 空态/占位页文字等级
    readonly property var placeholderLabelType: Fluent.Enums.label.type_subtitle
}