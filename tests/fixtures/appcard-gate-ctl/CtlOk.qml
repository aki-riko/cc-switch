import QtQuick
import QtQuick.Layouts

// 反向对照②：修好后的写法（anchors.fill）＋豁免注释各一例——门禁必须放行
Rectangle {
    id: cardRoot2
    width: 300
    Components.AppCard {
        id: card2
        ColumnLayout {
            id: col2
            anchors.fill: parent
            RowLayout {
                Layout.fillWidth: true   // 孙级，合法
                Item { Layout.fillWidth: true }
            }
        }
    }
    Components.AppCard {
        id: card3
        ColumnLayout {
            id: col3
            // appcard-exempt: 该卡内容宽度由外部显式绑定，故意不走 anchors
            Layout.fillWidth: true
        }
    }
}
