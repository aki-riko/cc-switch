// UsageTrendChart — PrismQML ChartView 的最薄封装（Usage 页趋势图）。
//
// ChartView 属性依据（逐个对照源码，未猜）：
//   <PrismQML 仓库>/prismqml/PrismQML/controls/data/Chart/ChartView.qml
//     chartType / series / chartData / title / boundaryGap / showAreaGradient /
//     yAxisSuffix / showAverage / showMinMax / showTooltip（第 19-52 行公开属性区）
//   PrismEnums/Chart.qml：type_bar=0、type_line=1、orientation_vertical=0（第 10-18 行）
//   官方示例 examples/pages/ChartPage.qml（baselines/action-tooltip-show-060e1a7b）
//     折线图用法：chartType: type_line + chartData [{label}] + series
//     [{name, values:[...], color: Enums.chartColors.palette[i]}]（第 91-107 行）
//
// 契约：
//   property var dailyStats   DailyStats[]（上游 src/types/usage.ts：{date, requestCount,
//                             totalCost:string, totalTokens, totalInputTokens, ...}），null=无数据
//   property string metric   "requests" | "tokens" | "cost" —— 展示哪个序列
// ⚠ P0-A 步骤四改动（对照表附录 A.5.1，指挥官 2026-12-25 定案）：
// 原根为 `Fluent.ShadowedRectangle`（默认阴影档 level4，见 effects/ShadowedRectangle.qml:30）。
// 改因：上游对应的趋势图卡片**没有重阴影**——上游 UsageTrendChart.tsx:388-391 的根只是裸
// `<section>`（仅内边距），卡片外壳在 UsageDashboard.tsx:911＝`rounded-panel border
// border-border bg-surface`，无任何 shadow-* 类 ⇒ 按"视觉以上游为准"改用普通 Card。
// 观感变化：阴影由 level4 降到 Card 默认的 level2 ＋ 加边框（Card 普通型本就带 level2 阴影，
// 见 Card.qml:126-132 的 else 分支；elevated 只在 hover/press 时加深，故无需 type_elevated）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../components" as Components
import "../../theme" as Theme

Components.AppCard {
    id: control

    property var dailyStats: null
    property string metric: "requests"

    // x 轴标签格式化（照上游 UsageTrendChart.tsx buildUsageTrendChartData 的两支按天分支）。
    // 原写法 `String(d.date).slice(5)` 把 RFC3339 串截成 "3-12-25T00:00:00+08:00"
    // （真实后端数据首次走到这里才暴露——mock 是空图表、无对照）：标签互相重叠。
    //
    // 🔴 第二版修正（v1203 图暴露：仍是原始串，说明第一版没生效）：
    // 第一版用 `d.toLocaleDateString(Qt.locale(), {month:"2-digit",…})` —— **QML 的 Date
    // 不是 V8 Date**：它的 `toLocaleDateString(locale, format)` 第二参收
    // Locale.FormatType 或格式串，**不收 JS 那种 options 对象** ⇒ 要么抛错进 catch、
    // 要么返回未格式化结果，两条路都让标签保持原样。
    // 改用 **`Qt.formatDate(date, formatString)`**（与项目内既有五处同款写法一致：
    // AuthPage.qml:347、MessageBubble.qml:63、SessionsPage.qml:1339、SettingsPage.qml:1246、
    // SkillRestoreDialog.qml:261 全用 Qt.formatDateTime；**全项目零处 toLocaleDateString**）。
    // 出处：Qt SDK `qml/builtins.qmltypes` —— formatDate 属 `Qt` 对象（该文件 :2749），
    // 其 QDateTime＋QString 格式串重载在 :4826-4832（另有 QDate/QString :4818、
    // QString/QString :4834，以及 Qt::DateFormat 枚举版 :4840/:4846/:4852；本处用格式串版，
    // 因为要自定义 "MM/dd" 这种组合，枚举版只有 SystemLocale/Short/Long/ISO 四档）。
    // 产出与上游 2-digit 一致：不跨年 "12/19"，跨年 "25/12/19"。
    function _formatAxisLabel(dateStr) {
        var d = new Date(dateStr);
        if (isNaN(d.getTime())) return String(dateStr);      // 解析失败回落原串
        return Qt.formatDate(d, _spansMultipleYears() ? "yy/MM/dd" : "MM/dd");
    }

    // 起止年份是否跨年（上游 :110-112 同判据；取首末点日期而非区间参数——
    // 本组件不接收 startDate/endDate，用首末点等价且更保守）。
    function _spansMultipleYears() {
        if (!Array.isArray(dailyStats) || dailyStats.length < 2) return false;
        var a = new Date(dailyStats[0].date), b = new Date(dailyStats[dailyStats.length - 1].date);
        return !isNaN(a.getTime()) && !isNaN(b.getTime()) && a.getFullYear() !== b.getFullYear();
    }

    readonly property bool _hasData: Array.isArray(dailyStats) && dailyStats.length > 0

    width: parent ? parent.width : 640
    height: 320

    autoHeight: false          // 高度由外部显式给定（上方 height: 320），不随内容自撑

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: Theme.Constants.spacing.xl
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            text: Theme.I18n.tr("usage.trends", "使用趋势")
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
        }

        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true

            Fluent.ChartView {
                anchors.fill: parent
                visible: control._hasData
                chartType: Fluent.Enums.chart.type_line
                title: ""
                boundaryGap: false
                showAreaGradient: true
                yAxisSuffix: control.metric === "cost" ? " USD" : ""
                showAverage: true
                showTooltip: true
                animated: true
                chartData: control._hasData
                    ? control.dailyStats.map(function (d) { return { label: control._formatAxisLabel(d.date) }; })
                    : []
                series: control._hasData ? [{
                    name: control.metric === "requests" ? Theme.I18n.tr("usage.requestsLabel", "次请求")
                        : control.metric === "cost" ? Theme.I18n.tr("usage.costLabel", "总成本")
                        : Theme.I18n.tr("usage.totalTokens", "Tokens"),
                    values: control.dailyStats.map(function (d) {
                        return control.metric === "cost" ? Number(d.totalCost) || 0
                            : control.metric === "tokens" ? (d.totalTokens || 0)
                            : (d.requestCount || 0);
                    }),
                    color: Fluent.Enums.chartColors.palette[0],
                }] : []
            }

            Fluent.Label {
                anchors.centerIn: parent
                visible: !control._hasData
                text: Theme.I18n.tr("usage.noData", "暂无数据")
                color: Fluent.Enums.textColor.secondary
            }
        }
    }
}