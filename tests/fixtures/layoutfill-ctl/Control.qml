import QtQuick
import QtQuick.Layouts

// 反向对照 1：修复前的 McpPage toolRow 形态（ColumnLayout 直接子 Flow 写裸 width）
Item {
    id: ctl

    ColumnLayout {
        anchors.fill: parent

        Flow {
            id: toolRow
            width: parent ? parent.width : 0
            Text { text: "a" }
        }
    }

    // 对照 2：AppPageHeader 同型——RowLayout 里 RowLayout 直接子项写裸 height
    RowLayout {
        anchors.fill: parent

        Rectangle {
            id: headerRect
            height: 52
            Text { text: "b" }
        }
    }

    // 对照 3：合法豁免——直接子项写了 Layout.preferredWidth，另有 width 不算违规？
    // （按口径：属性区已有 Layout 尺寸声明 ⇒ 不报。这行用来验证豁免路径真的生效。）
    ColumnLayout {
        anchors.fill: parent

        Rectangle {
            Layout.preferredWidth: 100
            width: 100
            height: 40
            Text { text: "c" }
        }
    }

    // 对照 4：负面对照——有 Layout.preferredWidth 但写的是 height，而属性区没有
    // Layout.maximumHeight/fillHeight ⇒ 仍应报 height（防「有任一 Layout 尺寸
    // 属性就全豁免」的过宽实现）。
    ColumnLayout {
        anchors.fill: parent

        Rectangle {
            Layout.preferredWidth: 100
            height: 40
            Text { text: "d" }
        }
    }
}