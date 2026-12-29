// RequestDetailDialog — 请求详情对话框（上游 components/usage/RequestDetailPanel.tsx
// 的对话框形态：上游是 Sheet 抽屉、点表格一行打开，见 RequestLogTable.tsx:695-696
// onOpenDetail?.(log.requestId) → RequestDetailPanel）。
//
// 契约（读 backend + 上游源码，未猜）：
//   get_request_detail { requestId } → RequestLog | null
//     · 上游 lib/api/usage.ts:162-164 getRequestDetail(requestId) → Promise<RequestLog|null>
//     · **backend host/mod.rs 未注册该命令**（grep reg!/reg_sync! 零命中）——
//       commands/usage.rs:174 get_request_detail 本体在、Tauri lib.rs:1930 挂着，
//       host 适配层缺 reg! ⇒ 真实后端下会 reject「未注册的命令」。本轮按
//       「页面就绪、等 backend 注册」交付：错误路径可读、页面不崩，
//       mock 下全链路可见。见 docs/UI_COVERAGE.md 的规划节与 usage README。
//   返回形状 = 上游 types/usage.ts:3-35 RequestLog（camelCase），关键字段：
//     requestId/providerId/providerName?/appType/model/requestModel?/
//     reasoningEffort?/pricingTier?/pricingModel?/costMultiplier/
//     inputTokens/freshInputTokens/outputTokens/cacheReadTokens/cacheCreationTokens/
//     inputCostUsd/outputCostUsd/cacheReadCostUsd/cacheCreationCostUsd/totalCostUsd/
//     isStreaming/latencyMs/firstTokenMs?/durationMs?/statusCode/errorMessage?/
//     createdAt(Unix **秒**)/dataSource?
//
// 四组分区照上游 useDetailSections()（RequestDetailPanel.tsx:123-404）：
//   基本信息 / Tokens / 成本 / 性能，外加 errorMessage 非空时的红字块（:429-437）。
//   三态照上游面板 :472-499：加载中（占位）/ 有数据（正文）/ 出错或无记录
//   （「加载失败」+重试 与「未找到」分开说——上游注释明写这个区分是有意的）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）。
    body.width: implicitWidth
    body.height: Math.min(implicitHeight, 720)

    // ==================== 状态 ====================
    property string requestId: ""
    property var detail: null            // RequestLog | null
    property bool loading: false
    property string loadError: ""        // 非空 → 「加载失败」+重试
    property bool notFound: false        // 命令返回 null → 「未找到」（与失败分开）

    implicitWidth: 520
    implicitHeight: Math.min(col.implicitHeight + Theme.Constants.spacing.xxxl * 2,
                              Screen.desktopAvailableHeight - Theme.Constants.spacing.xxxl * 2)

    function openFor(id) {
        control.requestId = String(id || "")
        control.detail = null
        control.loadError = ""
        control.notFound = false
        control.open()
        control.load()
    }

    function load() {
        if (control.requestId === "") return;
        control.loading = true;
        control.loadError = "";
        control.notFound = false;
        Api.invoke("get_request_detail", { requestId: control.requestId })
            .then(function (res) {
                control.loading = false;
                // null 是合法返回（上游类型就是 RequestLog | null）→ 走「未找到」分支
                if (res === null || res === undefined) { control.notFound = true; return; }
                control.detail = res;
            })
            .catch(function (err) {
                control.loading = false;
                control.detail = null;
                control.loadError = err && err.message ? err.message : String(err);
            });
    }

    // ---- 派生量（逐条对照上游 useDetailSections 的判定，注释标出处行号）----
    // ⚠ detail 为 null 时一律短路：本组件随页面创建即求值（Loader 不激活也会算
    // 绑定），真机报 `:75 Cannot read property 'dataSource'`——旧写法只判了
    // `!detail.dataSource`，detail 为 null 即崩。四行同规。
    readonly property bool _isProxy: !detail || !detail.dataSource || detail.dataSource === "proxy"
    readonly property var _tiers: {
        // pricingTier：Codex `fast`/`long_context`、DeepSeek `peak`/`off_peak`，逗号分隔
        if (!detail) return { fast: false, longContext: false, period: "" };
        var raw = String(detail.pricingTier || "");
        var parts = raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        return { fast: parts.indexOf("fast") >= 0, longContext: parts.indexOf("long_context") >= 0,
                 period: (parts.indexOf("peak") >= 0 || parts.indexOf("off_peak") >= 0)
                         ? (parts.indexOf("peak") >= 0 ? "peak" : "offPeak") : "" };
    }
    readonly property bool _unpriced: !detail || !String(detail.totalCostUsd || "").match(/[1-9]/)
    readonly property bool _cacheInclusive: !!detail && detail.inputTokens !== detail.freshInputTokens

    // ==================== UI ====================
    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        RowLayout {
            Layout.fillWidth: true
            Fluent.Label {
                type: Fluent.Enums.label.type_subtitle
                color: Fluent.Enums.textColor.primary
                text: Theme.I18n.tr("usage.requestDetail", "请求详情")
            }
            Item { Layout.fillWidth: true }
            Fluent.Button {
                text: Theme.I18n.tr("common.close", "关闭")
                onClicked: control.close()
            }
        }

        Loader {
            Layout.fillWidth: true
            active: control.loading || control.detail !== null || control.loadError !== ""
                     || control.notFound
            sourceComponent: control.loading ? loadComp
                           : control.detail !== null ? bodyComp
                           : control.loadError !== "" ? errorComp
                           : notFoundComp
        }
    }

    // 加载占位（上游 :474-476 用 animate-pulse 占位块；这里用文本+指示器）
    Component {
        id: loadComp
        ColumnLayout {
            spacing: Theme.Constants.spacing.s
            Components.LoadingIndicator {}
            Fluent.Label {
                text: Theme.I18n.tr("common.loading", "加载中…")
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }
        }
    }

    // 出错态：与「无记录」分开呈现（上游 :478-490 的注释明写这是有意的区分）
    // ——P0-A 口径：红字 Label ＋ 独立按钮 → AppErrorNotice 兜底条（InfoBar severity
    // error＋常驻＋不可关；serde 原文折进 detail 可展开区）。
    // ⚠ 「出错」与「未找到」两个分支**保持分离**（上方 notFoundComp 不动），这是
    //   上游有意的区分，换控件不得把两者合并。
    Component {
        id: errorComp
        Components.AppErrorNotice {
            Layout.fillWidth: true
            width: parent ? parent.width : implicitWidth
            message: Theme.I18n.tr("usage.requestLoadFailed", "加载请求详情失败")
            detail: control.loadError
            retryText: Theme.I18n.tr("common.retry", "重试")
            onRetryRequested: control.load()
        }
    }

    Component {
        id: notFoundComp
        Fluent.Label {
            text: Theme.I18n.tr("usage.requestNotFound", "未找到该请求记录")
            type: Fluent.Enums.label.type_body
            color: Fluent.Enums.textColor.secondary
        }
    }

    // 正文：四组分区 + 错误信息块（照上游 :410-437 的顺序）
    Component {
        id: bodyComp
        ColumnLayout {
            spacing: Theme.Constants.spacing.l

            Repeater {
                model: control._sections()
                delegate: ColumnLayout {
                    required property var modelData
                    Layout.fillWidth: true
                    spacing: Theme.Constants.spacing.xs

                    Fluent.Label {
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                        text: modelData.title
                    }
                    // 四组分区的外框：手拼 Rectangle 三件套 → AppCard（P0-A 口径）。
                    // 内层 rowsCol 的 anchors margin（spacing.l）交给 Card 的 contentPadding
                    // （默认同为 spacing.l）；**内层的行结构不动**——label＋撑开 Item＋value
                    // 那是数据行布局，不属卡片语义（对照表 §6.2 PKG-usage 的 R2 条）。
                    Components.AppCard {
                        Layout.fillWidth: true
                        autoHeight: true

                        ColumnLayout {
                            id: rowsCol
                            width: parent.width
                            spacing: 2

                            Repeater {
                                model: modelData.rows
                                delegate: RowLayout {
                                    required property var modelData
                                    Layout.fillWidth: true
                                    Fluent.Label {
                                        type: Fluent.Enums.label.type_caption
                                        color: Fluent.Enums.textColor.secondary
                                        text: modelData.label
                                    }
                                    Item { Layout.fillWidth: true }
                                    Fluent.Label {
                                        Layout.maximumWidth: 300
                                        elide: Text.ElideRight
                                        wrapMode: Text.Wrap
                                        rightPadding: 0
                                        horizontalAlignment: Text.AlignRight
                                        text: modelData.value
                                        color: modelData.muted ? Fluent.Enums.textColor.secondary
                                                               : Fluent.Enums.textColor.primary
                                        type: modelData.strong
                                              ? Fluent.Enums.label.type_body
                                              : Fluent.Enums.label.type_caption
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // errorMessage 非空时单独提示块（上游 :429-437 标题＋正文两块）。
            // 审计②（§12.5-②）：手拼「标题 Label ＋ getBgColor(error) Rectangle ＋
            // 正文 Label」三件 → Components.AppErrorNotice。按 D6 判据拆分：
            // 「错误信息」标题句留 message、detail.errorMessage（后端原文）进 detail；
            // 可见性条件逐字不变；该处原本无重试按钮 ⇒ 不传 retryText。
            Components.AppErrorNotice {
                visible: control.detail && control.detail.errorMessage
                Layout.fillWidth: true
                message: Theme.I18n.tr("usage.errorMessage", "错误信息")
                detail: String(control.detail ? (control.detail.errorMessage || "") : "")
            }
        }
    }

    // ==================== 行构造（照上游 useDetailSections）====================
    function _fmtMs(ms) { return (Number(ms) / 1000).toFixed(1) + "s"; }

    function _sections() {
        var d = control.detail;
        if (!d) return [];
        var out = [];

        // ---- 基本信息（上游 :140-215）----
        var basic = [];
        basic.push({ label: Theme.I18n.tr("usage.time", "时间"),
                     value: Qt.formatDateTime(new Date((d.createdAt || 0) * 1000), "yyyy-MM-dd HH:mm:ss") });
        basic.push({ label: Theme.I18n.tr("usage.app", "应用"), value: String(d.appType || "") });
        basic.push({ label: Theme.I18n.tr("usage.provider", "供应商"),
                     value: (d.providerName && d.providerName !== "") ? d.providerName : String(d.providerId || "") });
        if (control._isProxy)
            basic.push({ label: Theme.I18n.tr("usage.detail.providerId", "供应商 ID"),
                         value: String(d.providerId || "") });
        basic.push({ label: Theme.I18n.tr("usage.model", "模型"), value: String(d.model || "") });
        basic.push({ label: Theme.I18n.tr("usage.reasoningEffort", "思考强度"),
                     value: (d.reasoningEffort && d.reasoningEffort !== "") ? d.reasoningEffort : "—" });
        if (d.requestModel && d.requestModel !== d.model)
            basic.push({ label: Theme.I18n.tr("usage.requestModel", "请求模型"), value: String(d.requestModel) });
        if (d.pricingModel && d.pricingModel !== d.model)
            basic.push({ label: Theme.I18n.tr("usage.pricingModel", "计价模型"), value: String(d.pricingModel) });
        if (control._isProxy)
            basic.push({ label: Theme.I18n.tr("usage.detail.source", "来源"),
                         value: Theme.I18n.fmt("usage.detail.sourceProxy", { code: d.statusCode }) });
        basic.push({ label: Theme.I18n.tr("usage.requestId", "请求 ID"), value: String(d.requestId || "") });
        out.push({ title: Theme.I18n.tr("usage.basicInfo", "基本信息"), rows: basic });

        // ---- Tokens（上游 :217-245）----
        var tokens = [];
        tokens.push({ label: Theme.I18n.tr("usage.freshInput", "新增输入"),
                      value: control._cacheInclusive
                              ? String(d.freshInputTokens ?? 0) + " ("
                                + Theme.I18n.tr("usage.rawInputLabel", "原始输入") + ": "
                                + String(d.inputTokens ?? 0) + ")"
                              : String(d.freshInputTokens ?? 0) });
        tokens.push({ label: Theme.I18n.tr("usage.outputTokens", "输出"), value: String(d.outputTokens ?? 0) });
        tokens.push({ label: Theme.I18n.tr("usage.cacheReadTokens", "缓存命中"), value: String(d.cacheReadTokens ?? 0) });
        tokens.push({ label: Theme.I18n.tr("usage.pricing.cacheWrite", "缓存写入"), value: String(d.cacheCreationTokens ?? 0) });
        out.push({ title: Theme.I18n.tr("usage.detail.tokensTitle", "Token 用量"), rows: tokens });

        // ---- 成本（上游 :247-301）----
        var cost = [];
        cost.push({ label: Theme.I18n.tr("usage.freshInput", "新增输入"), value: "$" + String(d.inputCostUsd ?? "0") });
        cost.push({ label: Theme.I18n.tr("usage.outputTokens", "输出"), value: "$" + String(d.outputCostUsd ?? "0") });
        cost.push({ label: Theme.I18n.tr("usage.cacheReadTokens", "缓存命中"), value: "$" + String(d.cacheReadCostUsd ?? "0") });
        cost.push({ label: Theme.I18n.tr("usage.pricing.cacheWrite", "缓存写入"), value: "$" + String(d.cacheCreationCostUsd ?? "0") });
        var t = control._tiers;
        if (t.longContext)
            cost.push({ label: Theme.I18n.tr("usage.longContext", "长上下文"),
                        value: Theme.I18n.tr("usage.longContextRate", "加价档位已生效") });
        if (t.period)
            cost.push({ label: Theme.I18n.tr("usage.pricePeriod", "计价时段"),
                        value: Theme.I18n.tr("usage." + t.period + "Price", t.period === "peak" ? "峰时价" : "谷时价") });
        if (t.fast)
            cost.push({ label: Theme.I18n.tr("usage.fastMode", "快速模式"), value: "×2" });
        var mult = Number(d.costMultiplier);
        if (!isNaN(mult) && mult !== 1)
            cost.push({ label: Theme.I18n.tr("usage.costMultiplier", "成本倍率"),
                        value: "×" + String(t.fast ? (mult * 2) : d.costMultiplier) });
        cost.push({ label: (Number.isFinite(mult) && mult !== 1)
                            ? Theme.I18n.tr("usage.detail.total", "合计") + " ("
                              + Theme.I18n.tr("usage.withMultiplier", "含倍率") + ")"
                            : Theme.I18n.tr("usage.detail.total", "合计"),
                     value: control._unpriced ? Theme.I18n.tr("usage.unpriced", "未定价")
                                              : "$" + String(d.totalCostUsd ?? "0"),
                     strong: !control._unpriced, muted: control._unpriced });
        out.push({ title: Theme.I18n.fmt("usage.detail.costTitle", { currency: "USD" }), rows: cost });

        // ---- 性能（上游 :303-400：proxy 与非 proxy 两条分支）----
        // 阈值常量取上游 components/usage/format.ts:273 SPEED_MIN_OUTPUT_TOKENS=100
        //（已核对该文件实际值，非猜测）；估算下限 :373 SPEED_ESTIMATE_MIN_OUTPUT_TOKENS=200
        // 只用于会话导入形态的估算文案分支，本实现未用到它（该形态直接给估算耗时）。
        var perf = [];
        if (control._isProxy) {
            perf.push({ label: Theme.I18n.tr("usage.speed", "速度"),
                        value: (d.firstTokenMs != null && d.outputTokens >= 100)
                                ? Theme.I18n.fmt("usage.speedValue",
                                    { value: Math.round((d.outputTokens / ((d.durationMs > 0) ? d.durationMs : d.latencyMs)) * 1000) }) + " tok/s"
                                : (d.firstTokenMs == null ? Theme.I18n.tr("usage.detail.noFirstToken", "无首字数据")
                                   : Theme.I18n.tr("usage.detail.speedTooFew", "输出过少，不估算")) });
            if (d.firstTokenMs != null)
                perf.push({ label: Theme.I18n.tr("usage.detail.firstToken", "首字"), value: control._fmtMs(d.firstTokenMs) });
            if (d.latencyMs != null)
                perf.push({ label: Theme.I18n.tr("usage.detail.duration", "总耗时"), value: control._fmtMs(d.latencyMs) });
        } else {
            // 会话日志导入：耗时/首字是按时间戳估的
            perf.push({ label: Theme.I18n.tr("usage.speed", "速度"),
                        value: (d.latencyMs > 0) ? control._fmtMs(d.latencyMs)
                                                 : Theme.I18n.tr("usage.detail.noTimingSession", "本条无耗时数据") });
            if (d.firstTokenMs != null)
                perf.push({ label: Theme.I18n.tr("usage.detail.firstTokenEstimated", "首字（估算）"), value: control._fmtMs(d.firstTokenMs) });
        }
        out.push({ title: Theme.I18n.tr("usage.detail.performance", "性能"), rows: perf });

        return out;
    }
}