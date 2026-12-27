// AppCard — Fluent.Card 的薄封装。
//
// 契约：
//   title       标题（继承 Card.title）；非空且未显式指定 cardType 时自动切换
//               type_header 带标题卡片，空时维持 base 默认
//   content     default property（继承 Card 的 default property alias → contentLoader.data）
//   clickEnabled + signal clicked()  继承；可点击卡片
//   颜色/圆角/阴影全走 Enums token，不硬编码。
import QtQuick
import PrismQML as Fluent

Fluent.Card {
    id: control

    property bool explicitCardTypeSet: false

    cardType: !explicitCardTypeSet && control.title !== ""
        ? Fluent.Enums.card.type_header
        : Fluent.Enums.card.type_default

    // 外层对 cardType 的显式赋值会被上面的绑定吞掉；用 onCardTypeChanged 记录人工意图。
    onTitleChanged: if (title !== "" && !explicitCardTypeSet)
                        cardType = Fluent.Enums.card.type_header
}