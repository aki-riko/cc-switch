import QtQuick
import QtQuick.Layouts

// min-sum 规则最小单测夹具（配合 node tools/check-layout-fill.mjs --minsum-only）。
// 期望输出恰好 3 条 [minsum]：P1（直挂控件 500＞420）/P2（行包装 300+200+
// spacing10=510＞420）/P3（竖排容器两行合计 620＞420，全量和保守口径命中）；
// N0（竖排单行 300＜420 不报）/N1（隐式宽不计）/N2（无 fillWidth 不反推）/
// N3（豁免标记）不报。
// 断言命令：node tools/check-layout-fill.mjs --minsum-only --root tests/fixtures/layoutfill-ctl/minsum-ctl（仓库根执行）
//   应恰好列出上述 3 条（exit 0）；多一条少一条都算夹具或规则回归。
Item {
    id: ctl

    // P1：定宽 420 帧 ← fillWidth 子项自身带 500 定宽（直接超标）
    Item {
        ColumnLayout {
            Layout.preferredWidth: 420
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredWidth: 500
            }
        }
    }

    // P2：定宽 420 帧 ← fillWidth RowLayout 包装，内含 300+200+spacing＝510
    Item {
        ColumnLayout {
            Layout.preferredWidth: 420
            RowLayout {
                Layout.fillWidth: true
                spacing: 10
                Rectangle { Layout.preferredWidth: 300 }
                Rectangle { Layout.preferredWidth: 200 }
            }
        }
    }

    // N0（原 P3，改判负例）：竖排容器单行 300＜420 不反推 ⇒ 不报
    Item {
        RowLayout {
            Layout.preferredWidth: 420
            ColumnLayout {
                Layout.fillWidth: true
                Rectangle { Layout.preferredWidth: 300 }
            }
        }
    }

    // P3：定宽 420 帧 ← fillWidth ColumnLayout 包装，**两行合计 620＞420**
    // （Qt 对 ColumnLayout 的最小宽度＝最宽一行，但本例故意造「多行都窄、
    // 规则按全量和保守判定」的边界——见脚本试错记录：全量和口径宁多勿漏，
    // 此处 300+320=620＞420 报出属预期保守命中）
    Item {
        RowLayout {
            Layout.preferredWidth: 420
            ColumnLayout {
                Layout.fillWidth: true
                Rectangle { Layout.preferredWidth: 300 }
                Rectangle { Layout.preferredWidth: 320 }
            }
        }
    }

    // N1：fillWidth 子项无字面量宽度需求（隐式宽不计是设计取舍）
    Item {
        ColumnLayout {
            Layout.preferredWidth: 420
            RowLayout {
                Layout.fillWidth: true
                Text { text: "a" }
            }
        }
    }

    // N2：子项无 fillWidth ⇒ 不反推父帧
    Item {
        ColumnLayout {
            Layout.preferredWidth: 420
            RowLayout {
                Rectangle { Layout.preferredWidth: 500 }
            }
        }
    }

    // N3：豁免标记 layout-minsum-exempt（同 P1 形态但带豁免）
    Item {
        ColumnLayout {
            Layout.preferredWidth: 420
            // layout-minsum-exempt: 实测走特殊路径，静态和失真
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredWidth: 500
            }
        }
    }
}