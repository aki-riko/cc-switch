import QtQuick
import QtQuick.Layouts

// 反向对照①：改造前的写法（内层根容器用 Layout.fillWidth）——门禁必须报错
Rectangle {
    id: cardRoot
    width: 300
    Components.AppCard {
        id: card
        clickEnabled: true
        ColumnLayout {
            id: col
            Layout.fillWidth: true
            spacing: 8
            RowLayout {
                Layout.fillWidth: true
                Item { Layout.fillWidth: true }
            }
        }
    }
}
