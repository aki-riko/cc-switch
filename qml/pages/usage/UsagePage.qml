// UsagePage — 用量统计页（Phase 3B）。
//
// 数据来源（逐字核对上游，未猜）：
//   src/lib/api/usage.ts —— get_usage_summary / get_usage_trends / get_usage_summary_by_app；
//     参数键 startDate / endDate / appType / providerName / model（camelCase 原样传）。
//   src/types/usage.ts —— UsageSummary{totalRequests,totalCost:string,
//     totalInputTokens,totalOutputTokens,totalCacheCreationTokens,totalCacheReadTokens,
//     successRate,realTotalTokens,cacheHitRate}；DailyStats{date,requestCount,...}；
//     AppTypeFilter = "all" | "claude"|"codex"|"gemini"|...（第 250 行 union）；
//     UsageRangePreset = today|1d|7d|14d|30d|all|custom（types/usage.ts:196-203，
//     UsageDateRangePicker PRESETS 同值）。本页筛选按任务简报取 all/claude/codex
//     与 today/7d/30d 子集；时间窗换算为毫秒时间戳（与上游 startDate/endDate 一致）。
//   shared/locales/zh.json usage.* 文案（title/subtitle/today/last7days/last30days/
//     totalRequests/totalCost/inputTokens/outputTokens/trends/noData/successRate/
//     cacheHitRate/realTotal 等）经 theme/I18n tr() 取词。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock

Item {
    id: page

    // 取证钩子（masked-dialog 布局核验单）：赋值即开弹窗截证。
    property string probeOpenDialog: ""
    onProbeOpenDialogChanged: {
        const v = probeOpenDialog
        if (v === "") return
        openerTimer.interval = 350
        openerTimer.targetKind = v
        openerTimer.start()
    }
    Timer {
        id: openerTimer
        property string targetKind: ""
        repeat: false
        onTriggered: {
            if (targetKind === "pricing") pricingPanel.openPanel()
            else if (targetKind === "detail") requestDetailDialog.openFor({id:"p1",name:"探针请求"})  // qmscope-exempt（取证探针，requestDetailDialog 为本页已声明弹窗 id）
        }
    }

    // ==================== 筛选状态 ====================
    // appType：上游 AppTypeFilter 子集；null = all（invoke 时省略该键与上游一致——
    // 上游 getUsageSummary 以 appType?: string 传 undefined 即 JSON 缺省）。
    property string appType: ""          // ""=all, "claude", "codex"
    property string rangePreset: "7d"    // "today" | "7d" | "30d"（UsageRangePreset 子集）
    readonly property int maxTrendPoints: 240   // 趋势图点数上限（降采样用，见 downsampleDailyStats）

    // ==================== 数据状态 ====================
    property var summary: null           // UsageSummary | null
    property var trends: null            // DailyStats[] | null
    // ⚠ 定价三件（pricing/pricingError/_pricingColumns/loadPricing）随「模型定价」区块
    // 移入 PricingPanelDialog 而移除（A 类第二批，2026-12-26）——面板自带同名列定义与
    // 装载函数，本页不再持有。计费来源/目录同步同理（见文件尾 pricingPanel 实例）。
    property var providerStats: null     // ProviderStats[] | null（四列只读表，见 loadProviderStats）
    property string providerStatsError: ""
    // A 类缺口第一批（2026-12-26 指挥官派单）：模型统计表（上游 ModelStatsTable.tsx）。
    property var modelStats: null           // ModelStats[] | null（八列只读表，见 loadModelStats）
    property string modelStatsError: ""
    property var modelSort: ({ key: "requests", direction: "desc" })  // 上游 statsSort.ts:33-36 DEFAULT_STATS_SORT
    property int modelStatsPage: 0          // 0-based；上游 useClientPagination 同款（resetKey 变化归零）

    // ---- 明细 tab 互斥（A 类第二批，指挥官 2026-12-26 批准「照上游结构改」）----
    // 键与顺序照上游 TABS（UsageDashboard.tsx:107 ["logs","providers","models"]），
    // 默认 logs（:290-293 useRememberedChoice 第三参）。**不做「记住上次选择」**——
    // 上游那条 hook 落 localStorage，本端无等价持久层且未在批准范围内。
    property int detailTabIndex: 0          // 0＝请求日志（默认）、1＝Provider 统计、2＝模型统计
    property bool loading: false
    property string errorMessage: ""

    // ---- 空态引导（A 类第二批，指挥官 2026-12-26 批准「照上游加引导」）----
    // 判据逐字对齐上游 UsageDashboard.tsx:470-475：另发一条**全时域** get_usage_summary
    // （getUsageSummary() 无参调用），totalRequests===0 即整页替换为居中引导。
    // ⚠ 该判据**与页面当前筛选（appType/rangePreset）无关**——上游 allTimeSummary 的
    // queryFn 不带任何 filters（appType 只在 providerOptions 那条查询里），空/非空
    // 由全库决定，切换筛选不会改变 isEmpty。
    property var allTimeSummary: null     // UsageSummary | null（全时域）
    readonly property bool isEmpty: allTimeSummary !== null && (allTimeSummary.totalRequests ?? -1) === 0
    property bool syncingSession: false   // 「立即同步会话」进行中（上游 :318 syncingSession 同款禁点）
    property string syncMessage: ""      // 同步结果行内提示（成功/失败文案键见 _doSyncSession）

    function loadAllTimeSummary() {
        // 无参＝全时域（args.rs UsageQueryArgs 五键全 Option，缺省即不过滤）
        Api.invoke("get_usage_summary", {}).then(function (s) {
            page.allTimeSummary = (s && typeof s === "object") ? s : null;
        }).catch(function () {
            // 与主 summary 同命令 ⇒ 主区能显示时这里必然也能；失败静默（不打扰空态判据）
            page.allTimeSummary = null;
        });
    }

    // 「立即同步会话」按钮（上游 :415-430 runManualSessionSync → lib/api/usage.ts:218
    // sync_session_usage 无参）。⚠ 该命令 backend host/mod.rs **尚未注册**（backend 会话
    // 补 reg! 中，Tauri lib.rs:1940 已挂）⇒ reject 走错误文案，按钮不禁用（先例同款）。
    function _doSyncSession() {
        if (page.syncingSession) return;
        page.syncingSession = true;
        page.syncMessage = "";
        Api.invoke("sync_session_usage", {}).then(function (result) {
            page.syncingSession = false;
            // SessionSyncResult（backend services/session_usage.rs:32-39，serde camelCase）：
            // errors 是 **string[]**（上游 types/usage.ts:44 同形），文案 {{errors}} 插条数。
            var imported = (result && result.imported != null) ? result.imported : 0;
            var files = (result && result.filesScanned != null) ? result.filesScanned : 0;
            var errors = (result && result.errors) ? result.errors.length : 0;
            page.syncMessage = Theme.I18n.fmt("usage.sessionSync.syncCompleted",
                { imported: imported, files: files, errors: errors });
            // 同步完成后整页重拉（上游 :419 invalidateQueries(usageKeys.all) 的本端等价）
            page.reload();
            page.loadLogs(true);
            page.loadProviderStats(null);
            page.loadModelStats();
            page.loadAllTimeSummary();
        }).catch(function (err) {
            page.syncingSession = false;
            page.syncMessage = Theme.I18n.fmt("usage.sessionSync.syncFailed",
                { error: err && err.message ? err.message : String(err) });
        });
    }

    readonly property var _appOptions: [
        { value: "", labelKey: "nav.apps", fallback: "全部" },
        { value: "claude", labelKey: "", fallback: "Claude" },
        { value: "codex", labelKey: "", fallback: "Codex" }
    ]
    readonly property var _rangeOptions: [
        { value: "today", labelKey: "usage.presetToday", fallback: "今天" },
        { value: "7d", labelKey: "usage.preset7d", fallback: "7天" },
        { value: "30d", labelKey: "usage.preset30d", fallback: "30天" }
    ]

    Component.onCompleted: {
        Mock.registerWith(Api);
        reload();
        loadAllTimeSummary();
        loadLogs(true);
        loadModelStats();
    }

    // get_model_pricing 的装载已随定价区块移入 PricingPanelDialog.reloadAll()
    // （A 类第二批，2026-12-26）。命令契约留档于此以免面板侧重复考古：
    //   无参（backend host/mod.rs reg!，_args 忽略入参；上游 lib/api/usage.ts:166-167
    //   invoke("get_model_pricing") 同），返回 ModelPricingInfo[]
    //   （backend/src/services/model_pricing.rs:32-40，serde rename_all=camelCase）：
    //   { modelId, displayName, inputCostPerMillion, outputCostPerMillion,
    //     cacheReadCostPerMillion, cacheCreationCostPerMillion }，金额均为 string。

    // ⚠ **单位是 Unix 秒，不是毫秒**（v1202 图暴露的功能缺陷，指挥官定位）。
    // 依据链：① 上游 `UsageDateRangePicker.tsx:52-54 toTs()` 返回
    //   `Math.floor(d.getTime() / 1000)`；② 上游展示时反算回毫秒
    //   （`UsageDashboard.tsx:446` `new Date(resolvedRange.startDate * 1000)`）；
    //   ③ 我方后端直接拿它比库列——`usage_stats.rs:697-701`
    //   `conditions.push("l.created_at >= ?", start)`，而该列按 **unix 秒** 存储
    //   （同文件 :148 的 SQL 用 `date(l.created_at, 'unixepoch', 'localtime')`，
    //   'unixepoch' 修饰符只对秒生效）。
    // 传毫秒的后果：时间窗被放大 1000 倍 ⇒ 日期跑到公元 58933 年、统计卡全 0。
    function _startSec() {
        var now = new Date();
        now.setHours(0, 0, 0, 0);
        var ms;
        if (page.rangePreset === "today") ms = now.getTime();
        else if (page.rangePreset === "30d") ms = now.getTime() - 29 * 86400000;
        else ms = now.getTime() - 6 * 86400000;   // 7d
        return Math.floor(ms / 1000);
    }

    function _args() {
        var a = { startDate: page._startSec(), endDate: Math.floor(Date.now() / 1000) };
        if (page.appType !== "") a.appType = page.appType;
        return a;
    }

    function reload() {
        page.loading = true;
        page.errorMessage = "";
        var args = page._args();
        Promise.all([
            Api.invoke("get_usage_summary", args),
            Api.invoke("get_usage_trends", args),
        ]).then(function (results) {
            page.summary = results[0];
            // 日粒度点数≈天数+1（14 天窗口约 15 点），降采样仅作兜底——上限 MAX_TREND_POINTS=240
            // 远大于任何合理窗口，正常不会触发。（旧注称"真实后端 14 天窗口可返回上万点、
            // selftest 实测 14001"：那是 startDate/endDate 误传毫秒所致——跨度被放大 1000 倍，
            // 单位修正为秒后不再成立；见 _startSec() 注释。）
            page.trends = downsampleDailyStats(results[1], page.maxTrendPoints);
            page.loading = false;
        }).catch(function (err) {
            // 真实 backend 未注册命令时（Tauri 化进行中）走这里：可读错误 + 重试按钮
            page.summary = null;
            page.trends = null;
            page.errorMessage = err && err.message ? err.message : String(err);
            page.loading = false;
        });
        loadProviderStats(args);
    }

    // get_provider_stats：参数与 get_usage_summary/trends **完全同型**——backend
    // host/args.rs:483-489 ProviderStatsArgs{startDate,endDate,appType,providerName,model}
    // 五键均 Option，故直接复用 _args()（上游 usage.ts:117-131 getProviderStats 亦同五键；
    // query/usage.ts:290-306 useProviderStats 消费）。返回 ProviderStats[]
    // （backend/src/services/usage_stats.rs:120-150，serde rename_all=camelCase，共 16 字段）。
    // 本页只展示上游 ProviderStatsTable.tsx 的四列口径：供应商 / 请求数 / 成本 / Tokens
    // （该组件第 77-107 行表头即 t("usage.provider"|requests|cost|tokens)），其余 12 个
    // 速度/首字类字段留待后续，不在本轮猜语义。
    function loadProviderStats(args) {
        Api.invoke("get_provider_stats", args || page._args()).then(function (rows) {
            page.providerStats = Array.isArray(rows) ? rows : [];
            page.providerStatsError = "";
        }).catch(function (err) {
            page.providerStats = null;
            page.providerStatsError = err && err.message ? err.message : String(err);
        });
    }

    // ==================== A 类缺口第一批：模型统计表（get_model_stats）====================
    // 上游 components/usage/ModelStatsTable.tsx ＋ UsageDashboard.tsx:897 消费；
    // 查询封装 lib/query/usage.ts:337 useModelStats → lib/api/usage.ts:134-148
    // getModelStats(startDate,endDate,appType,providerName,model)——五键与
    // get_provider_stats **完全同型**，本端 backend 亦复用 ProviderStatsArgs
    // （host/args.rs:531「与 ProviderStatsArgs 完全同型，复用之」，host/mod.rs:1148 reg!）。
    // ⇒ 直接复用 _args()（时间范围跟随页面已有切换，与 loadProviderStats 同款接法）。
    // 返回 ModelStats[]（backend/src/services/usage_stats.rs:319-339，serde camelCase，14 字段）。

    function loadModelStats() {
        Api.invoke("get_model_stats", page._args()).then(function (rows) {
            page.modelStats = Array.isArray(rows) ? rows : [];
            page.modelStatsError = "";
            page.modelStatsPage = 0;   // 上游 useClientPagination resetKey 含 range/filters ⇒ 换参归第 0 页
        }).catch(function (err) {
            page.modelStats = null;
            page.modelStatsError = err && err.message ? err.message : String(err);
        });
    }

    // 表头八列（上游 ModelStatsTable.tsx:72-95 的 SortableHeader 顺序；sortKey 即
    // statsSort.ts:10-19 StatsSortKey）。fixedWidth 约定同 _logColumns（表头与数据行共用）。
    readonly property var _modelStatColumns: [
        // 首列 220：与定价面板的模型列同宽（PricingPanelDialog._columns[0].fixedWidth）。
        // 取 140 时该列文字（如 claude-opus-4-1）会被省略号截断，观感上像"列错位"；
        // 220 是本项目内既有的模型列宽先例，不新造数值。
        { sortKey: "name",          labelKey: "usage.model",           fallback: "模型",   fixedWidth: 220 },
        { sortKey: "requests",      labelKey: "usage.requests",        fallback: "请求数", fixedWidth: 76 },
        { sortKey: "cost",          labelKey: "usage.cost",            fallback: "成本",   fixedWidth: 76 },
        { sortKey: "tokens",        labelKey: "usage.tokens",          fallback: "Tokens", fixedWidth: 76 },
        { sortKey: "hitRate",       labelKey: "usage.logColumns.hitRate", fallback: "命中率", fixedWidth: 76 },
        { sortKey: "successRate",   labelKey: "usage.successRate",     fallback: "成功率", fixedWidth: 76 },
        { sortKey: "speed",         labelKey: "usage.speed",           fallback: "速度",   fixedWidth: 76 },
        { sortKey: "firstToken",    labelKey: "usage.firstToken",      fallback: "首字",   fixedWidth: 60 }
    ]

    // ==================== 表格横向几何（第三轮重构，指挥官规则 33）====================
    // 前两轮修「表头与数据列错开」都在调 margin/fillWidth，两次都没修好 ⇒ 换思路：
    // **表头与每一行不再各自声明宽度**，改由下面两个只读属性一次算出全部列宽，两侧都
    // 用同一个数组的 Repeater ＋逐项显式 `width`。结构上因此不可能再错开。
    //
    // 为什么 Layout.preferredWidth 不够：它是给父布局 stretch 分配用的「偏好值」，会被
    // 分配结果改写（实测两轮里表头列被压到内容宽、行卡列被摊满，就是这个机制）。
    // 显式 `width` 不参与 stretch 分配 ⇒ 表头第 k 列与数据行第 k 列必然同位。
    readonly property int _tableColumnSpacing: Theme.Constants.spacing.m
    readonly property int _tableSidePadding: Theme.Constants.spacing.l
    // 明细块左右外边距（三处 ColumnLayout 的 Layout.leftMargin/rightMargin 同源于此）
    readonly property int _tableOuterMargin: Theme.Constants.spacing.xxl
    // 表格内容区可用宽＝页面宽 − 外块两边距 − 内容区内边距两边距
    readonly property int _tableContentWidth: Math.max(0, width
        - _tableOuterMargin * 2 - _tableSidePadding * 2)
    // 表头 Row 相对块左缘的横移量。为什么需要它：表头是普通 Row（不是布局托管项、
    // 也不在卡里），横向起点＝块左缘；行卡内的文字则被 contentLoader 的四边
    // anchors.margins＝contentPadding 内缩了一份（Card.qml:262-264）。两者要对齐，
    // 表头就得右移「行卡的那份内缩」。
    // ⚠ 这个值必须与**行卡实际写的 contentPadding** 相等——两张表的行卡都是
    // `contentPadding: spacing.xs`，所以这里也是 xs。曾经写成 l(12) 而卡是 xs(4)，
    // 多出的 8px 正是实测每列恒定 +5px 偏差的来源（另 ~3px 来自 Card 边框与字形）。
    readonly property int _tableRowInset: Theme.Constants.spacing.xs

    // 模型统计表列宽表：与 _modelStatColumns 一一对应。**弹性列是第 0 列（模型名）**，
    // 其余七列取各自 fixedWidth ⇒ 窗口变宽只Stretch名称列，数值列位置纹丝不动。
    // 🔴 第五轮（指挥官观察②）改的正是这一点：原实现把剩余宽度全给**末列「首字」**，
    // 1600 档实测「速度」右缘 1067 与「首字」左缘 1538 之间空了 471px，看上去像整表
    // 塌到左边、末列孤零零贴右边。上游口径也是如此——ModelStatsTable.tsx 的表格是
    // `w-max min-w-full` ＋ usageTable.th `text-start`（usageTable.ts:23-24），即按内容
    // 取宽、名称列吃掉富余，数值列紧凑；末列并没有"弹性"语义。
    readonly property var _modelStatCols: {
        var cols = _modelStatColumns;
        var gapTotal = _tableColumnSpacing * (cols.length - 1);
        var fixedSum = 0;
        for (var i = 1; i < cols.length; i++) fixedSum += cols[i].fixedWidth;
        var flex = Math.max(cols[0].fixedWidth,
                            _tableContentWidth - fixedSum - gapTotal);
        var out = [{ w: flex }];
        for (var j = 1; j < cols.length; j++) out.push({ w: cols[j].fixedWidth });
        return out;
    }
    // 模型统计表首列的**内容宽**＝表头可见宽减去该列文字自身的左右留白。
    // 为什么需要这一层：表头第 0 列左对齐、数据行第 0 列也左对齐，两者起点必须重合；
    // 而卡内 Row 的起点＝contentLoader 内缘＝卡左＋border(1)＋contentPadding(xs)，
    // 表头 Row 的起点＝块左＋Layout.leftMargin(xs)。差一个 border(1px)。
    // ⚠ 实测残留：col1 起恒偏 +88..100px（1600 档）——那是**行侧多出一段富余宽**，
    //   来源是 AppCard 基座 contentWidth（MetricsControlSize.js cardContentWidth=300）
    //   在 preferredWidth 生效前参与的分配。改法见下：给行卡显式 contentWidth。
    // 请求日志表列宽表：与模型统计同构——**弹性列是第 0 列「时间」**，其余九列固定。
    // （同上一条的理由：富余宽度归名称/时间列，数值列紧凑，不留末列大空洞。）
    readonly property var _logCols: {
        var cols = _logColumns;
        var gapTotal = _tableColumnSpacing * (cols.length - 1);
        var fixedSum = 0;
        for (var i = 1; i < cols.length; i++) fixedSum += cols[i].fixedWidth;
        var flex = Math.max(cols[0].fixedWidth,
                            _tableContentWidth - fixedSum - gapTotal);
        var out = [{ w: flex }];
        for (var j = 1; j < cols.length; j++) out.push({ w: cols[j].fixedWidth });
        return out;
    }

    // 点表头换列、再点反过来（statsSort.ts:57-67 nextStatsSort）。首次方向按
    // FIRST_DIRECTION（statsSort.ts:44-53）：数量类降序、首字升序（越快越好）、名称 A→Z。
    readonly property var _statsFirstDirection: ({
        name: "asc", requests: "desc", cost: "desc", tokens: "desc",
        hitRate: "desc", successRate: "desc", speed: "desc", firstToken: "asc"
    })
    readonly property int modelStatsPageSize: 20   // 上游 TablePagination.tsx:143 TABLE_PAGE_SIZE

    function onModelHeaderClick(key) {
        var cur = page.modelSort;
        if (cur.key !== key) page.modelSort = { key: key, direction: page._statsFirstDirection[key] };
        else page.modelSort = { key: key, direction: (cur.direction === "asc") ? "desc" : "asc" };
        page.modelStatsPage = 0;
    }

    // parseFiniteNumber（format.ts:8-19）的 QML 等价：**只认 number 与 string**，
    // 其余（null/undefined/布尔/对象）一律 null——上游即按 typeof 分流，
    // 不是「转得动就收」。别用 Number(x) 一把梭：Number(null)=0、Number("")=0
    // 都会被误收成真值 0（首字/速度列会把缺值显示成 0.0s / 0 tok/s）。
    function _finiteNum(v) {
        if (typeof v === "number") return isFinite(v) ? v : null;
        if (typeof v === "string") {
            var parsed = parseFloat(v);
            return isFinite(parsed) ? parsed : null;
        }
        return null;
    }

    // 某列用于比较的数值（statsSort.ts:80-111 getStatsSortValue）；显示「—」的返回 null。
    function _modelStatSortValue(row, key) {
        if (!row) return null;
        switch (key) {
        case "requests": return row.requestCount ?? 0;
        case "cost": return page._finiteNum(row.totalCost);
        case "tokens": return row.totalTokens ?? 0;
        case "hitRate": return (row.cacheableInputTokens > 0)
                ? row.cacheReadTokens / row.cacheableInputTokens : null;
        case "successRate": return row.successRate ?? 0;
        case "speed": {
            var exact = page._aggTps(row.speedOutputTokens, row.speedGenerationMs);
            return (exact != null) ? exact : page._aggTps(row.estSpeedOutputTokens, row.estSpeedDurationMs);
        }
        case "firstToken": {
            var ft = page._nonNeg(row.firstTokenMedianMs);
            return (ft != null) ? ft : page._nonNeg(row.estFirstTokenMedianMs);
        }
        default: return null;
        }
    }
    function _nonNeg(v) { var n = page._finiteNum(v); return (n != null && n >= 0) ? n : null; }
    // getAggregateTokensPerSecond（format.ts:423-433）：Σ输出 ÷ Σ生成秒；无效返回 null。
    function _aggTps(outTok, genMs) {
        var o = page._finiteNum(outTok), m = page._finiteNum(genMs);
        if (o == null || m == null || o <= 0 || m <= 0) return null;
        var tps = o / (m / 1000);
        return (isFinite(tps) && tps > 0) ? tps : null;
    }

    // sortStatsRows（statsSort.ts:126-146）：null 值不论方向排最后；同值先比请求数
    // 从多到少、再比名称（QML 无 Intl.Collator，字符串按码位比较即可——模型名为 ASCII）。
    function sortedModelStats() {
        var rows = (page.modelStats || []).slice();
        var sort = page.modelSort;
        var sign = (sort.direction === "asc") ? 1 : -1;
        function tie(a, b) {
            var d = (b.requestCount ?? 0) - (a.requestCount ?? 0);
            if (d !== 0) return d;
            var an = String(a.model || ""), bn = String(b.model || "");
            return (an < bn) ? -1 : (an > bn ? 1 : 0);
        }
        if (sort.key === "name") {
            rows.sort(function (a, b) {
                var an = String(a.model || ""), bn = String(b.model || "");
                var d = (an < bn) ? -sign : (an > bn ? sign : 0);
                return (d !== 0) ? d : (b.requestCount ?? 0) - (a.requestCount ?? 0);
            });
            return rows;
        }
        rows.sort(function (a, b) {
            var va = page._modelStatSortValue(a, sort.key);
            var vb = page._modelStatSortValue(b, sort.key);
            if (va == null || vb == null) {
                if (va == null && vb == null) return tie(a, b);
                return (va == null) ? 1 : -1;
            }
            var d = sign * (va - vb);
            return (d !== 0) ? d : tie(a, b);
        });
        return rows;
    }

    // formatTokensCompact（format.ts:463-483）：<1 万写全（千分位），以上压成 ≤3 位有效数字 K/M/B。
    function _fmtTokensCompact(v) {
        var num = page._finiteNum(v);
        if (num == null) return "--";
        var abs = Math.abs(num);
        if (abs < 10000) return String(Math.round(num));   // 千分位在 QML 无 Intl，直接整数
        var units = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
        for (var i = 0; i < units.length; i++) {
            if (abs >= units[i][0]) {
                var scaled = Number((num / units[i][0]).toPrecision(3));
                if (Math.abs(scaled) >= 1000 && i > 0) {
                    return String(Number((num / units[i - 1][0]).toPrecision(3))) + units[i - 1][1];
                }
                return String(scaled) + units[i][1];
            }
        }
        return String(num);
    }
    // formatHitPercent（RequestLogTable.tsx:162-166）：截断到一位小数的百分数。
    function _fmtHitPercent(rate) {
        var p = Math.max(0, Math.min(100, rate * 100));
        if (p >= 100) return "100%";
        return (Math.floor(p * 10) / 10).toFixed(1) + "%";
    }
    // formatTokensPerSecond（format.ts:435-438）：≥1 取整否则一位小数；null →「—」。
    function _fmtTps(tps) {
        if (tps == null) return "—";
        return (tps >= 1) ? String(Math.round(tps)) : tps.toFixed(1);
    }
    // formatFirstTokenSeconds（format.ts:441-445）：ms→秒一位小数；无效/负 → null。
    function _fmtFirstToken(ms) {
        var v = page._finiteNum(ms);
        if (v == null || v < 0) return null;
        return (v / 1000).toFixed(1) + "s";
    }

    // 单元格文案（列 index 与 _modelStatColumns 顺序一一对应）。
    // 成本/速度/首字/命中率的 title 悬停语义在 QML 无原生 tooltip ⇒ 不造 hover 层，
    // 精确值以列内可读形式呈现（成本列即上游主显式的 totalCost，其余进 detail 见下）。
    function modelStatCellText(entry, index) {
        if (!entry) return "";
        switch (index) {
        case 0: return String(entry.model || "");                                   // mono+title=model
        case 1: return String(entry.requestCount ?? 0);                             // fmtInt
        case 2: return "$" + String(entry.totalCost ?? "0");                        // money(totalCost,2)≈原串加 $（与页内其他成本列同款）
        case 3: return page._fmtTokensCompact(entry.totalTokens);                   // formatTokensCompact
        case 4: {                                                                   // CacheHitRateCell（statsColumns.tsx:96-127）
            if (!(entry.cacheableInputTokens > 0)) return "—";
            return page._fmtHitPercent(entry.cacheReadTokens / entry.cacheableInputTokens);
        }
        case 5: {                                                                   // successRate（statsColumns.tsx:229）
            var r = entry.successRate ?? 0;
            return r.toFixed(r >= 99.95 ? 0 : 1) + "%";
        }
        case 6: {                                                                   // 速度：精确 Σ出/Σ生成，缺则估算带 ≈（statsColumns.tsx:231-237）
            var exact = page._aggTps(entry.speedOutputTokens, entry.speedGenerationMs);
            if (exact != null) return page._fmtTps(exact);
            var est = page._aggTps(entry.estSpeedOutputTokens, entry.estSpeedDurationMs);
            return (est != null) ? "≈" + page._fmtTps(est) : "—";
        }
        case 7: {                                                                   // 首字中位数：精确缺则估算带 ≈（statsColumns.tsx:238-245）
            var ft = page._fmtFirstToken(entry.firstTokenMedianMs);
            if (ft != null) return ft;
            var eft = page._fmtFirstToken(entry.estFirstTokenMedianMs);
            return (eft != null) ? "≈" + eft : "—";
        }
        default: return "";
        }
    }

    // ==================== V1.3 第 6/7 项：请求日志（分页）+ 定价来源/同步配置 ====================
    //
    // get_request_logs（backend host/mod.rs:1034 reg!，handler request_logs :4554）：
    //   入参 RequestLogsArgs{filters: LogFilters, page: u32, pageSize: u32}
    //   （host/args.rs:468-478，整体 camelCase derive；LogFilters 六键均 Option：
    //    appType/providerName/model/statusCode/startDate/endDate，
    //    services/usage_stats.rs:344-351）。
    //   返回 PaginatedLogs{data: RequestLogDetail[], total, page, pageSize}
    //   （usage_stats.rs:356-361）——**后端已分页**，故本页不缓存全量、每页只拉一页
    //   （上游同构：lib/query/usage.ts:370-378 useRequestLogs 以
    //    (filters,page,pageSize) 为 queryKey 逐页取；components/usage/RequestLogTable.tsx:222
    //    totalPages = ceil(total/pageSize)、:237-244 越界回收到最后一页）。
    //   RequestLogDetail 展示列按上游 components/usage/requestLogColumns.ts 的默认
    //   visible 列取子集（时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度/首字），
    //   上游默认关的 cacheWrite/hitRate/duration/statusCode 本轮不上屏。
    property var logs: null                 // PaginatedLogs | null
    property string logsError: ""
    property int logsPage: 0                // 0-based（与后端/上游一致）
    readonly property int logsPageSize: 20  // 上游 usage.ts:152 getRequestLogs 默认值
    readonly property var logsApps: [       // 请求日志的应用筛选（复用页面 _appOptions 值域）
        { value: "", fallback: "全部" },
        { value: "claude", fallback: "Claude" },
        { value: "codex", fallback: "Codex" }
    ]
    readonly property int logsTotalPages: (logs && logs.total != null && logsPageSize > 0)
        ? Math.max(1, Math.ceil(logs.total / logsPageSize)) : 1

    // 请求日志表头：取上游 components/usage/requestLogColumns.ts 中
    // defaultVisible:true 的列、按该文件顺序，去掉本轮不上屏的四列
    // （cacheWrite/hitRate/duration/statusCode——上游默认即关）。
    // fixedWidth 供表头与数据行共用同一套宽度约定（否则两处各写各的会错位）。
    readonly property var _logColumns: [
        // 第五轮：本列改为弹性列后，此值成为它的**最小宽下限**（见 _logCols）。
        // 保持 92 不动：单元格文字是 logCellText 的 "MM-dd HH:mm"（:516，11 字符），
        // 12px 字体下约 72px，92 已含余量；改大会让 1280 档九列合计吃紧。
        { labelKey: "usage.time",          fallback: "时间",   fixedWidth: 92 },
        { labelKey: "usage.app",           fallback: "应用",   fixedWidth: 60 },
        { labelKey: "usage.provider",      fallback: "供应商", fixedWidth: 120 },
        { labelKey: "usage.model",         fallback: "模型",   fixedWidth: 140 },
        { labelKey: "usage.cost",          fallback: "成本",   fixedWidth: 76 },
        { labelKey: "usage.freshInput",    fallback: "新增输入", fixedWidth: 76 },
        { labelKey: "usage.outputTokens",  fallback: "输出",   fixedWidth: 64 },
        { labelKey: "usage.cacheReadTokens", fallback: "缓存命中", fixedWidth: 76 },
        { labelKey: "usage.speed",         fallback: "速度",   fixedWidth: 76 },
        { labelKey: "usage.firstToken",    fallback: "首字",   fixedWidth: 60 }
    ]

    // 单元格取值：index 与 _logColumns 顺序一一对应。字段名逐条核对自
    // backend/src/services/usage_stats.rs:365-400 RequestLogDetail（serde camelCase）。
    // 时间与速度的单位处理照上游：createdAt/lastSyncAt 是 Unix **秒**（×1000 进 Date）；
    // 速度 = output/(duration||latency) 换算 tok/s（RequestLogTable.tsx:411-420 的
    // tps/firstToken 同源思路）；首字 ms→秒保留一位（同 :413 formatFirstTokenSeconds）。
    function logCellText(e, index) {
        if (!e) return "";
        switch (index) {
        case 0: return Qt.formatDateTime(new Date((e.createdAt || 0) * 1000), "MM-dd HH:mm");
        case 1: return String(e.appType || "");
        // providerName 可空（Rust 侧 skip_serializing_if）→ 回落 providerId
        case 2: return (e.providerName && e.providerName !== "") ? e.providerName : String(e.providerId || "");
        case 3: return String(e.model || "");
        // 成本：上游即 string，原样显示（不自造 unpriced 判定——由后端给值决定）
        case 4: return "$" + String(e.totalCostUsd ?? "0");
        case 5: return String(e.freshInputTokens ?? 0);
        case 6: return String(e.outputTokens ?? 0);
        case 7: return String(e.cacheReadTokens ?? 0);
        case 8: {
            var durMs = (e.durationMs && e.durationMs > 0) ? e.durationMs : (e.latencyMs || 0);
            if (!(e.latencyMs > 0) || !durMs) return "—";
            return ((e.outputTokens || 0) / durMs * 1000).toFixed(0) + " tok/s";
        }
        case 9: return (e.firstTokenMs != null) ? (e.firstTokenMs / 1000).toFixed(1) + "s" : "—";
        default: return "";
        }
    }

    function _logFilters() {
        // LogFilters 六键（host/args.rs:513 RequestLogsArgs{filters,page,page_size}；
        // filters 即 backend services/usage_stats.rs:344-351 的 LogFilters，六键均 Option）。
        // 只填有值的键（Option 语义，缺省即不过滤）。
        var f = {};
        if (page.appType !== "") f.appType = page.appType;
        // 🔴 **必须带时间范围**（指挥官 2026-12-25 裁定照上游补）：原先只发 appType，
        // 导致日志表显示全部历史、与页面顶部的范围选择器脱节。上游做法是
        // `lib/query/usage.ts:373` `{ ...filters, ...resolveUsageRange(range) }`，
        // 其中 `lib/usageRange.ts:35/:40` 明确 `Math.floor(nowMs / 1000)` ⇒ **单位为秒**。
        // 单位依据链见 _startSec() 注释（后端 l.created_at 为 unix 秒，
        // usage_stats.rs:698-701 直接比较；同仓 SQL 用 'unixepoch' 修饰符佐证）。
        f.startDate = page._startSec();
        f.endDate = Math.floor(Date.now() / 1000);
        return f;
    }

    function loadLogs(resetPage) {
        if (resetPage === undefined) resetPage = false;
        if (resetPage) page.logsPage = 0;
        page.loading = true;
        Api.invoke("get_request_logs", {
            filters: page._logFilters(),
            page: page.logsPage,
            pageSize: page.logsPageSize
        }).then(function (res) {
            // 形状守卫：后端可能返回非对象（未注册命令走 catch，这里防 null）
            page.logs = (res && typeof res === "object") ? res : { data: [], total: 0, page: 0, pageSize: page.logsPageSize };
            page.logsError = "";
            // 越界回收（上游 RequestLogTable.tsx:237-244）：停在后页时总数变小 → 收回末页
            var tp = page.logsTotalPages;
            if (page.logsPage >= tp) page.logsPage = tp - 1;
            page.loading = false;
        }).catch(function (err) {
            page.logs = null;
            page.logsError = err && err.message ? err.message : String(err);
            page.loading = false;
        });
        // ⚠ 不用 .finally()：Qt QML JS 引擎无 Promise.prototype.finally，真机报
        // `:231 Property 'finally' of object [object Promise] is not a function`。
        // 收尾在 then/catch 两条路径各置一次 loading=false（行为同原 finally）。
        // 门禁：tools/check-qml-js.mjs「finally」规则。
    }

    function logsPrevPage() { if (page.logsPage > 0) { page.logsPage--; page.loadLogs(); } }
    function logsNextPage() { if (page.logsPage < page.logsTotalPages - 1) { page.logsPage++; page.loadLogs(); } }

    // 计费来源（get_pricing_model_source）与目录同步（get_models_dev_sync_config）的
    // 装载已随本区块移入 PricingPanelDialog（loadBillingSources／loadSyncConfig，
    // A 类第二批 2026-12-26）。命令契约留档：
    //   get_pricing_model_source：host/mod.rs reg!；args.rs:432-434 PricingModelSourceArgs
    //     { appType: String } **必填单键**；返回 String，值域经 AppType::from_str ＋上游
    //     proxy.ts:167-169 归一为 "request"|其它（非 "request" 一律当 "response"）。
    //   get_models_dev_sync_config：无参；返回 ModelsDevSyncState{config, configPath}
    //     （services/model_pricing.rs:121-123）；config 六键见该文件 :64-78（serde camelCase），
    //     lastSyncAt 为 Unix **秒**。

    // 确定性降采样：分桶聚合求和（选求和而非抽样——token/请求数是可加量，
    // 分桶求和保持 total 不歪；均值会低估、等间隔抽样只保形状不保总量）。
    // 上限 MAX_TREND_POINTS=240（任务简报区间 180–300 的中间值；ChartView 自带
    // LTTB 抽样阈值 Enums.chart.lttb_threshold=600，240 远低于它，双保险）。
    // 保证：首桶含第一个点、末桶含最后一个点（时间序不变）；桶内 date 取首点日期。
    function downsampleDailyStats(stats, maxPoints) {
        if (!Array.isArray(stats) || stats.length <= maxPoints) return stats;
        var bucketSize = Math.ceil(stats.length / maxPoints);
        var out = [];
        for (var i = 0; i < stats.length; i += bucketSize) {
            var end = Math.min(i + bucketSize, stats.length);
            var acc = {
                date: stats[i].date,               // 桶代表日期 = 桶内首点
                requestCount: 0, totalCost: "0", totalTokens: 0,
                totalInputTokens: 0, totalOutputTokens: 0,
                totalCacheCreationTokens: 0, totalCacheReadTokens: 0,
            };
            for (var j = i; j < end; j++) {
                var d = stats[j];
                acc.requestCount += d.requestCount || 0;
                acc.totalCost = String((Number(acc.totalCost) + (Number(d.totalCost) || 0)).toFixed(4));
                acc.totalTokens += d.totalTokens || 0;
                acc.totalInputTokens += d.totalInputTokens || 0;
                acc.totalOutputTokens += d.totalOutputTokens || 0;
                acc.totalCacheCreationTokens += d.totalCacheCreationTokens || 0;
                acc.totalCacheReadTokens += d.totalCacheReadTokens || 0;
            }
            out.push(acc);
        }
        return out;
    }

    ColumnLayout {
        anchors.fill: parent
        Layout.topMargin: Theme.Constants.contentPadding
        spacing: Theme.Constants.spacing.l
        // 【D-MARGIN 口径统一】根容器一次性补左右内边距＝contentPadding(24)，
        // 与 Prompts/Sessions/Auth/Apps/Plugins 及 McpPage/ProvidersPage 同口径
        // （上游各页 px-6＝24px）。原筛选行的 spacing.xxl(20) margin 与之不齐，
        // 改由根统一承担后移除行级值，避免叠加。
        // 【D-MARGIN 口径统一】左右留白 24px（Theme.Constants.contentPadding，
        // 上游各页 px-6＝24px 同款；本仓 McpPage/SkillsPage 的 toolRow、
        // ProvidersPage D-MARGIN 均此口径）。为什么加在顶层子项而不是根容器：
        // ColumnLayout 派生自 Item、**没有 padding 属性**（route-smoke 实测六页
        // 全报 "Cannot assign to non-existent property rightPadding"）；能承载
        // padding 的是 Flow/Control 系子项自身，布局子项则用 Layout.* 附件。

        // ==================== 筛选行 ====================
        // 形态照上游 UsageDashboard.tsx 的页头/筛选行二分（用户 2026-12-26 批准
        // 「删页内大标题」时一并指定）：
        //   · AppPageHeader（:990-997）只放标题与右侧动作（同步会话＋设置）——本端标题
        //     由壳页头承担（AppShell 侧栏选中项即页名），故页内**不再有标题与副标题**；
        //   · filterRow（:606-736）是紧随其后的独立一行，左对齐、可换行
        //     （`flex min-h-12 flex-wrap items-center gap-2 px-6 py-2`），组序为
        //     **时间范围选择器 → 竖分隔线 → 应用分组 → 供应商/模型级联**（:610-660）。
        // 本端没有独立的日期选择器控件（get_usage_first_date 那批也未接），故时间范围
        // 沿用本页既有的三枚预设按钮；位置按上游放在**第一位**。
        // ⚠ 与改造前的差异：原先标题占左侧、筛选靠右（Item fillWidth 撑开）；现在整行
        //   左对齐——这是用户批准的既有视觉变更。
        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            id: filterRow
            Layout.fillWidth: true
            Layout.topMargin: Theme.Constants.spacing.l
            spacing: Theme.Constants.spacing.m

            // ==================== 时间范围筛选（上游顺序第一位）====================
            Repeater {
                model: page._rangeOptions
                delegate: Fluent.Button {
                    required property var modelData
                    text: Theme.I18n.tr(modelData.labelKey, modelData.fallback)
                    style: page.rangePreset === modelData.value
                        ? Fluent.Enums.button.style_primary
                        : Fluent.Enums.button.style_transparent
                    onClicked: {
                        // 🔴 切时间范围后日志表必须跟着重查并回到第 0 页（指挥官 2026-12-25 裁定）。
                        // 上游依据：`RequestLogTable.tsx:328-338` 的 useEffect 把
                        // `range.preset`／`range.customStartDate`／`range.customEndDate`
                        // 都列进依赖，变化即 `setPage(0)`；且 `lib/query/usage.ts:359-367`
                        // 的 queryKey 含 preset ⇒ 换范围即换 key、自动重取。
                        // 本端无 react-query 缓存，故显式 loadLogs(true)。
                        page.rangePreset = modelData.value;
                        page.reload();
                        page.loadLogs(true);
                        page.loadModelStats();
                    }
                }
            }

            // 竖分隔线（上游 :614 `<span className="mx-1 h-4 w-px bg-border">`）
            Rectangle {
                Layout.preferredWidth: 1
                Layout.preferredHeight: 16
                Layout.alignment: Qt.AlignVCenter
                color: Fluent.Enums.borderColor
            }

            // ==================== 应用类型筛选 ====================
            // 选中态用 style_primary、未选用 style_transparent（PrismEnums/Button.qml:14-16；
            // flat 在 ButtonCore.qml:74 是 style 派生的只读属性，不能直接赋值）
            Repeater {
                model: page._appOptions
                delegate: Fluent.Button {
                    required property var modelData
                    text: modelData.fallback
                    style: page.appType === modelData.value
                        ? Fluent.Enums.button.style_primary
                        : Fluent.Enums.button.style_transparent
                    // 切应用同时重取请求日志与模型统计——两者共用 appType 维度，
                    // 分开刷会出现"卡片是新的、表还是旧的"。
                    // ⚠ 计费来源不再在此刷：它随「模型定价」区块移入面板，改由
                    // PricingPanelDialog.openPanel()→reloadAll() 打开时拉取
                    // （上游 BillingDefaultsRow 亦在其自身挂载时查，不跟随页面筛选）。
                    onClicked: {
                        page.appType = modelData.value;
                        page.reload();
                        page.loadLogs(true);
                        page.loadModelStats();
                    }
                }
            }

            Item { Layout.fillWidth: true }

            Fluent.Button {
                text: Theme.I18n.tr("common.retry", "重试")
                enabled: !page.loading
                onClicked: page.reload()
            }
            // 「管理定价」入口。上游把它收在**设置抽屉**里（UsageSettingsSheet.tsx:340-347
            // 的 managePricing → setPricingOpen），而设置抽屉本身的入口是页头动作区的
            // 齿轮（UsageDashboard.tsx:551-563 settingsOpen）。本端无设置抽屉 ⇒ 落点取
            // 筛选行右侧，见 docs/UI_COVERAGE.md「A 类缺口第二批实施记录」。
            // 文案键 usage.settings.managePricing（zh_CN：「管理定价…」）逐字照上游。
            Fluent.Button {
                text: Theme.I18n.tr("usage.settings.managePricing", "管理定价…")
                onClicked: pricingPanel.openPanel()
            }
        }

        // ==================== 内容区 ====================
        // Flickable 而非 ScrollView：本项目 qml 树无 QtQuick.Controls 导入先例，
        // Qt 6 Controls 的 ScrollView 是 Basic 样式控件；用内置 Flickable + 滚动条最小化。
        Flickable {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            id: contentFlick
            Layout.fillWidth: true
            // 🔴 空态时连布局位置一起让出：Qt Quick Layout **不跳过 visible=false 的子项**
            // （只跳 invisible-to-layout 的语义在这里不适用），Flickable 虽不绘制但照样占位
            // ⇒ 下方空态引导块的 fillHeight 只能拿到被它挤剩的高度，居中点偏下
            // （v1213 复拍实测 y≈590-680/800）。改绑 height 后空态下本块高度归零、
            // 让位给引导；有数据态 height 照常由 fillHeight 撑起。
            Layout.fillHeight: !page.isEmpty
            height: page.isEmpty ? 0 : contentFlick.height
            contentWidth: width
            boundsBehavior: Flickable.StopAtBounds

            ColumnLayout {
                id: contentCol
                width: contentFlick.width
                spacing: Theme.Constants.spacing.l
                // 🔴 空态时整块隐藏（上游 UsageDashboard.tsx:945/:983-985 的 body 二分：
                // isEmpty ? 居中引导 : <指标条＋图表＋明细面板>——二者互斥，不是叠加）。
                // v1213 出图实测抓到的缺陷：本页原先只让覆盖层 visible，底下内容仍照画
                // ⇒ 截图里指标卡/趋势图/请求日志与「还没有用量数据」同屏叠着。
                // 隐藏而非删除：筛选行在 contentCol **之外**（filterRow），空态下仍可切范围。
                visible: !page.isEmpty

                // ---- 错误态（backend 未注册命令等）----
                // P0-A 口径（指挥官 2026-12-25 定案，见对照表附录 A.5.2/A.5.3）：
                // 居中三件套（标题＋原文＋重试按钮，全 AlignHCenter）→ AppErrorNotice
                // 兜底条（内为 Fluent.InfoBar severity:"error"、duration 0 常驻、closable
                // false）。**居中变左对齐属已授权的观感变化**。
                // serde 原文改放 detail（折进可展开区），主文案给人类可读摘要。
                Components.AppErrorNotice {
                    Layout.fillWidth: true
                    visible: page.errorMessage !== ""
                    // 文案键说明：`common.loadFailed` 在词典中不存在（zh_CN.json grep 零命中），
                    // 故沿用其余各页的既有写法——直接硬编码中文串（AppsPage:269、
                    // ProvidersPage:347 同款）。若后续补词典键，再一并改回 tr()。
                    message: "加载失败"
                    detail: page.errorMessage
                    retryText: Theme.I18n.tr("common.retry", "重试")
                    onRetryRequested: page.reload()
                }

                // ---- 加载态 ----
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    visible: page.loading && page.summary === null
                    text: Theme.I18n.tr("common.loading", "加载中...")
                    color: Fluent.Enums.textColor.secondary
                }

                // ---- 汇总卡片 ----
                RowLayout {
                    Layout.fillWidth: true
                    visible: page.summary !== null
                    spacing: Theme.Constants.spacing.l

                    Repeater {
                        model: [
                            { labelKey: "usage.totalRequests", fallback: "总请求数", value: function (s) { return String(s.totalRequests ?? 0); } },
                            { labelKey: "usage.totalCost", fallback: "总成本", value: function (s) { return "$" + String(s.totalCost ?? "0"); } },
                            { labelKey: "usage.inputTokens", fallback: "输入", value: function (s) { return String(s.totalInputTokens ?? 0); } },
                            { labelKey: "usage.outputTokens", fallback: "输出", value: function (s) { return String(s.totalOutputTokens ?? 0); } },
                            { labelKey: "usage.cacheHitRate", fallback: "缓存命中率", value: function (s) { return ((s.cacheHitRate ?? 0) * 100).toFixed(1) + "%"; } },
                            { labelKey: "usage.realTotal", fallback: "真实消耗 Tokens", value: function (s) { return String(s.realTotalTokens ?? 0); } }
                        ]
                        delegate: Components.AppCard {
                            required property var modelData
                            Layout.fillWidth: true
                            autoHeight: true

                            // 内容作为 default property `content` 的子项直挂（示例
                            // examples/pages/CardPage.qml:46-56 同款写法）：**不用
                            // anchors**——contentLoader 已按 contentPadding 定位子项
                            // （Card.qml:264 anchors.margins），再套 anchors 会与之冲突。
                            ColumnLayout {
                                id: cardCol
                                width: parent.width
                                spacing: Theme.Constants.spacing.xs

                                // ⚠ 两个 Label **不要写 width: parent.width**：那样每个
                                // Label 自身被拉满整行宽，`Layout.alignment: AlignHCenter`
                                // 就无位移空间可言 ⇒ 数字视觉变左对齐（真机 v1201 比对图
                                // 发现，指挥官判为可感知回退）。原改造前写法只给 ColumnLayout
                                // 定宽、Label 保持隐式宽度由 alignment 居中。
                                Fluent.Label {
                                    Layout.alignment: Qt.AlignHCenter
                                    text: Theme.I18n.tr(modelData.labelKey, modelData.fallback)
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                Fluent.Label {
                                    Layout.alignment: Qt.AlignHCenter
                                    text: modelData.value(page.summary || {})
                                    type: Fluent.Enums.label.type_title
                                    color: Fluent.Enums.textColor.primary
                                }
                            }
                        }
                    }
                }

                // ---- 趋势图 ----
                UsageTrendChart {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 320
                    dailyStats: page.trends
                    metric: "requests"
                }

                // ---- 明细 tab 条（A 类第二批，指挥官 2026-12-26 批准「照上游结构改」）----
                // 上游 UsageDashboard.tsx:844-863 detailPanel＝PageTabs＋单 tabpanel；
                // TABS=["logs","providers","models"]（:107）、默认 logs（:290-293）、
                // 每 tab 带计数徽标（:852-855 fmtInt(tabCount)，logs 用 total、
                // providers/models 用数组长度——:752-762 logCount/providerCount/modelCount）。
                // 控件取 PrismQML **TabBar**（独立标签栏形态：只渲染标签、内容由调用方承载，
                // 规范用法 examples/pages/MenuPage.qml:431-458）；不用 TabWidget——它把内容
                // 托管进自身布局，与本页 ColumnLayout+Flickable 滚动结构不合。
                // 三块内容的互斥显隐＝下方三个 ColumnLayout 的 visible 绑 detailTab（见各块）。
                Fluent.TabBar {
                    Layout.fillWidth: true
                    // 🔴 v1214 出图缺陷 1：标签文字全不显示，只画出空选中块与分隔线。
                    // 根因＝`detailsEnabled: true` 把 _hasDetails 置真（TabItem.qml:36-37），
                    // 于是内容宽改取 detailContent.implicitWidth（:41-42）；而 detailContent
                    // 自身 `width: … implicitWidth`（:207-213，tabWidth=0 分支）、其子
                    // detailTitleRow 又写 `width: detailContent.width`（:224）⇒ **循环绑定**，
                    // 宽度收敛到 0 ⇒ 标题 Label 有文字却零宽不可见。compact 路径无此环
                    // （compactText.implicitWidth 直取，:159/:191）。
                    // ⇒ 关掉 detailsEnabled、计数并入标题文本（上游 tabLabel＋计数徽标是
                    // UsageDashboard.tsx:848-856 的 span 组合，本端用「名称 数字」等价呈现）。
                    tabs: [
                        { title: Theme.I18n.tr("usage.requestLogs", "请求日志")
                                  + ((page.logs && page.logs.total != null) ? " " + page.logs.total : ""),
                          icon: "" },
                        { title: Theme.I18n.tr("usage.providerStats", "Provider 统计")
                                  + ((page.providerStats && page.providerStats.length > 0)
                                      ? " " + page.providerStats.length : ""),
                          icon: "" },
                        { title: Theme.I18n.tr("usage.modelStats", "模型统计")
                                  + ((page.modelStats && page.modelStats.length > 0)
                                      ? " " + page.modelStats.length : ""),
                          icon: "" }
                    ]
                    currentIndex: page.detailTabIndex
                    onTabClicked: function (index) { page.detailTabIndex = index; }
                }

                // ---- Provider 统计（只读四列，get_provider_stats；口径与选列依据
                //      见 loadProviderStats 注释：对齐上游 ProviderStatsTable.tsx 表头）----
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    spacing: Theme.Constants.spacing.s
                    // tab 互斥＋原有数据可见性条件并存（上游 :887 tab==="providers" 才渲染）
                    visible: page.detailTabIndex === 1
                             && (page.providerStats !== null || page.providerStatsError !== "")

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.m
                        Fluent.Label {
                            text: Theme.I18n.tr("usage.providerStats", "Provider 统计")
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.primary
                        }
                        Item { Layout.fillWidth: true }
                        Fluent.Button {
                            text: Theme.I18n.tr("common.retry", "重试")
                            visible: page.providerStatsError !== ""
                            onClicked: page.loadProviderStats(null)
                        }
                    }

                    // 独立错误态（不连累汇总卡片/趋势图/定价表）
                    Fluent.Label {
                        visible: page.providerStatsError !== ""
                        text: page.providerStatsError
                        wrapMode: Text.Wrap
                        Layout.fillWidth: true
                        color: Fluent.Enums.statusLevel.getColor("warning")
                    }

                    Repeater {
                        model: page.providerStats || []
                        delegate: Components.AppCard {
                            id: statsCard
                            required property var modelData
                            readonly property var statEntry: modelData
                            Layout.fillWidth: true
                            // 绕开 Card autoHeight 的 64px 下限（MetricsControlSize.js:72）。
                            // ⚠ 加进高度的那份**必须等于** contentPadding——否则上下留白
                            // 一边大一边小、文字偏心（同 modelStatRow/logRow 的教训）。
                            preferredHeight: statsRow.implicitHeight + Theme.Constants.spacing.xs * 2
                            contentPadding: Theme.Constants.spacing.xs

                            // 同 priceCard：三件套 → AppCard，边距交 contentPadding。
                            RowLayout {
                                id: statsRow
                                width: parent.width
                                spacing: Theme.Constants.spacing.m

                                // 供应商名（providerName；空则回落 providerId）
                                Fluent.Label {
                                    Layout.fillWidth: true
                                    text: (statsCard.statEntry.providerName && statsCard.statEntry.providerName !== "")
                                            ? statsCard.statEntry.providerName
                                            : (statsCard.statEntry.providerId || "")
                                    elide: Text.ElideRight
                                    type: Fluent.Enums.label.type_body
                                    color: Fluent.Enums.textColor.primary
                                }
                                // 请求数 / 成本 / Tokens（金额上游为 string，原样显示）
                                Fluent.Label {
                                    text: String(statsCard.statEntry.requestCount ?? 0)
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                Fluent.Label {
                                    text: "$" + String(statsCard.statEntry.totalCost ?? "0")
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                                Fluent.Label {
                                    text: String(statsCard.statEntry.totalTokens ?? 0)
                                    type: Fluent.Enums.label.type_caption
                                    color: Fluent.Enums.textColor.secondary
                                }
                            }
                        }
                    }
                }

                // ---- 模型统计（A 类缺口第一批，2026-12-26；上游 ModelStatsTable.tsx
                //      经 UsageDashboard.tsx:897 消费。列/排序/空态对齐上游，实现见
                //      loadModelStats/_modelStatColumns/sortedModelStats 注释）----
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    spacing: Theme.Constants.spacing.s
                    visible: page.detailTabIndex === 2
                             && (page.modelStats !== null || page.modelStatsError !== "")

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.m
                        Fluent.Label {
                            text: Theme.I18n.tr("usage.modelStats", "模型统计")
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.primary
                        }
                        Item { Layout.fillWidth: true }
                        Fluent.Button {
                            text: Theme.I18n.tr("common.retry", "重试")
                            visible: page.modelStatsError !== ""
                            onClicked: page.loadModelStats()
                        }
                    }

                    // 独立错误态（不连累别的区块，与页内既有各表同款）
                    Fluent.Label {
                        visible: page.modelStatsError !== ""
                        text: page.modelStatsError
                        wrapMode: Text.Wrap
                        Layout.fillWidth: true
                        color: Fluent.Enums.statusLevel.getColor("warning")
                    }

                    // 表头：点列名换排序列、再点反转（onModelHeaderClick＝上游
                    // nextStatsSort）。可点提示＝手形光标。
                    //
                    // 🔴 排序指示改用**字重**而非方向字符（用户 2026-12-26 批准去箭头）：
                    //   · 上游 statsColumns.tsx:41-63 的指示器是 12px lucide 图标，且它与
                    //     列标题同在一个 button 内——图标墨迹落在按钮内部，不参与列文字
                    //     的边界判定；
                    //   · 本端把方向字符拼进 text，它就成为该列文字的最右墨迹 ⇒ 与没有
                    //     指示符的数据行天然差几个像素。实测模型统计第 2 列恒偏 4px，去
                    //     掉字符后归零（两档八列逐像素复测全 ≤2px）；
                    //   · 选字重而不改色/不加下划线：改动面最小、也不新增 i18n 键。
                    //     ⚠ 必须写 **font.weight** 而不是 font.bold：Fluent Label 内部
                    //     绑了 `font.weight: _fontWeight`（Label.qml:128），bold 布尔量在
                    //     weight 已有绑定后被它压掉——首版写 font.bold 实测无视觉变化。
                    //
                    // 🔴 第三轮重构（指挥官规则 33）：列宽一律取 **page._modelStatCols**
                    // （与下方数据行同一个数组），逐项写显式 `width` 而非
                    // Layout.preferredWidth——后者是给父布局 stretch 分配的偏好值，会被
                    // 分配结果改写，这正是前两轮「常量相同却逐列错位」的机制。
                    // ⚠ 用 **Row**（位置器）不用 RowLayout：第三轮实测 RowLayout 会按
                    // stretch 改写子项宽度——列宽明明同引一个数组，表头仍被压成内容宽
                    // （实测八列文字挤在 x≈354-652），数据行却铺满。Row 只按 x 依次摆放、
                    // 不动子项宽度 ⇒ 显式 width 才是真的说了算。仓内先例见
                    // PromptFormDialog.qml:92 / EmptyState.qml:31 的 Row 用法。
                    Row {
                        id: modelStatHeadRow
                        // layout-fill-exempt: 宽度显式给出，不交父布局分配（门禁只认
                        // Layout.*，故在此标记豁免）。减去两侧 margin 才是列排布可用宽。
                        width: page._tableContentWidth - page._tableRowInset * 2
                        visible: page.modelStats !== null && page.sortedModelStats().length > 0
                        // 🔴 两侧 margin 各 ＝ 行卡的 contentPadding（xs）：表头 Row 与
                        // 行卡都从同一个块左缘起算，但行卡内的文字被 contentLoader 的
                        // anchors.margins 内缩了一份 padding（Card.qml:262-264），而本 Row
                        // 没有那份内缩 ⇒ 补上等量 margin，两者内缘才重合。
                        // （前几版一边写 l 一边写 xs、或只在左侧补，实测恒偏 +5px。）
                        Layout.leftMargin: page._tableRowInset
                        Layout.rightMargin: page._tableRowInset
                        spacing: page._tableColumnSpacing
                        Repeater {
                            model: page._modelStatCols
                            delegate: Fluent.Label {
                                required property int index
                                readonly property var colDef: page._modelStatCols[index]
                                readonly property var col: page._modelStatColumns[index]
                                readonly property bool activeCol: col ? (page.modelSort.key === col.sortKey) : false
                                // layout-fill-exempt: 列宽由列定义数组显式给出（结构同源，见段首注释）
                                width: colDef ? colDef.w : 0
                                text: Theme.I18n.tr(col ? col.labelKey : "", col ? col.fallback : "")
                                horizontalAlignment: (index === 0) ? Text.AlignLeft : Text.AlignRight
                                elide: Text.ElideRight
                                type: Fluent.Enums.label.type_caption
                                color: Fluent.Enums.textColor.secondary
                                // 排序中的列表头加重字重（替代原方向字符，理由见上方注释）。
                                // ⚠ 用 font.weight 而非 font.bold——Fluent Label 内部绑了
                                // font.weight（Label.qml:126-128 的 `_fontWeight`），单独写
                                // bold 会被那条绑定压掉（首版实测无视觉变化）。
                                // qmscope-exempt: Font 是 QtQuick.Controls 的全局单例枚举
                                // （Label.qml:70 同款写法），非本页声明成员 ⇒「前缀须有声明
                                // 宿主」这条判据对它不适用。两个枚举常量各占一行，好让门禁的
                                // 「本行或上一行含 qmscope-exempt」判定各自命中。
                                font.weight: activeCol ? Font.DemiBold : Font.Normal  // qmscope-exempt
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: if (parent.col) page.onModelHeaderClick(parent.col.sortKey)
                                }
                            }
                        }
                    }

                    // 行数据＝排序后按页切片（照上游 TablePagination.tsx:150-175
                    // useClientPagination：客户端分页，越界回收到末页）。sortedModelStats
                    // 是纯函数、依赖 page.modelStats/modelSort ⇒ 绑定自动跟踪重算。
                    Repeater {
                        model: {
                            var rows = page.sortedModelStats();
                            var tp = Math.max(1, Math.ceil(rows.length / page.modelStatsPageSize));
                            if (page.modelStatsPage >= tp) page.modelStatsPage = tp - 1;
                            return rows.slice(page.modelStatsPage * page.modelStatsPageSize,
                                              (page.modelStatsPage + 1) * page.modelStatsPageSize);
                        }
                        delegate: Components.AppCard {
                            id: modelStatRow
                            required property var modelData
                            readonly property var entry: modelData
                            // 卡宽＝表头行同款可用宽（同一个 _tableContentWidth ＋ sidePadding）；
                            // **不叠 Layout.fillWidth**（两者并存时结果取决于求值顺序，第二轮实测过）。
                            // 卡宽＝_tableContentWidth ＋ **一侧** sidePadding：
                            // contentLoader 在**四边**都套 anchors.margins＝contentPadding
                            // （Card.qml:262-264）⇒ 卡内可用区＝卡宽 − 2×padding。
                            // 要它恰好等于 _tableContentWidth，卡宽只需加回一份。
                            preferredWidth: page._tableContentWidth + page._tableSidePadding
                            // contentWidth 同值：AppCard 基座的 contentWidth 默认
                            // cardContentWidth=300（MetricsControlSize.js:71 → Widget.qml:114-118
                            // 拿它当 width），只设 preferredWidth 时那个 300 仍参与早期分配 ⇒
                            // 实测行侧比表头多出约 90px。两个尺寸属性一起钉死。
                            contentWidth: page._tableContentWidth + page._tableSidePadding
                            // 行高＝内容高＋上下 padding（指挥官指示②）；文字在行内垂直居中。
                            // ⚠ 上下 padding 必须**等于** preferredHeight 里加的那一份，
                            // 否则文字在卡内偏心：preferredHeight 加了 xs*2、而
                            // contentPadding 只给 xs ⇒ contentLoader 高＝内容高＋xs，
                            // 上下留白一边 xs 一边 0，实测文字压在下边框上（上 6px／下 3px）。
                            preferredHeight: modelStatRowRow.implicitHeight + Theme.Constants.spacing.xs * 2
                            contentPadding: Theme.Constants.spacing.xs

                            // Row（位置器）：与表头同口径——子项显式 width 必须被尊重。
                            Row {
                                id: modelStatRowRow
                                // ⚠ Row 是**位置器**不是布局托管项 ⇒ 不能 anchors.fill
                                // （四边锚会与子项 x 排布抢定位）。卡内可用区起点＝
                                // contentLoader 左缘（Card.qml:262-264 anchors.margins
                                // ＝contentPadding），故锚左＋锚顶、高度取内容高即可；
                                // 每列宽度已由 page._modelStatCols 显式给出。
                                anchors.left: parent.left
                                anchors.top: parent.top
                                height: implicitHeight
                                spacing: page._tableColumnSpacing

                                Repeater {
                                    model: page._modelStatCols
                                    delegate: Fluent.Label {
                                        required property int index
                                        readonly property var colDef: page._modelStatCols[index]
                                        readonly property var col: page._modelStatColumns[index]
                                        // layout-fill-exempt: 列宽由列定义数组显式给出（结构同源，见段首注释）
                                        width: colDef ? colDef.w : 0
                                        // 父级是 Row（位置器）⇒ 垂直居中用 anchors
                                        anchors.verticalCenter: parent.verticalCenter
                                        elide: Text.ElideRight
                                        horizontalAlignment: (index === 0) ? Text.AlignLeft : Text.AlignRight
                                        type: Fluent.Enums.label.type_caption
                                        text: index >= 0 ? page.modelStatCellText(modelStatRow.entry, index) : ""
                                        color: index === 0 ? Fluent.Enums.textColor.primary
                                                           : Fluent.Enums.textColor.secondary
                                    }
                                }
                            }
                        }
                    }

                    // 空态（上游 ModelStatsTable.tsx:99-103 rows.length===0 → usage.noData）
                    Components.EmptyState {
                        visible: page.modelStats !== null && (page.modelStats || []).length === 0
                        Layout.fillWidth: true
                        Layout.preferredHeight: implicitHeight
                        title: Theme.I18n.tr("usage.noData", "暂无数据")
                    }

                    // 分页条（照上游 TablePagination；单页不画——同请求日志表的分页条做法）
                    RowLayout {
                        Layout.fillWidth: true
                        visible: page.modelStats !== null && (page.modelStats || []).length > page.modelStatsPageSize
                        spacing: Theme.Constants.spacing.m
                        Layout.leftMargin: Theme.Constants.spacing.l
                        Fluent.Label {
                            text: Theme.I18n.fmt("usage.totalRecords", { total: (page.modelStats || []).length })
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                        Item { Layout.fillWidth: true }
                        Fluent.Button {
                            enabled: page.modelStatsPage > 0
                            text: Theme.I18n.tr("usage.prevPage", "上一页")
                            onClicked: { if (page.modelStatsPage > 0) { page.modelStatsPage--; } }
                        }
                        Fluent.Label {
                            text: (page.modelStatsPage + 1) + " / "
                                  + Math.max(1, Math.ceil((page.modelStats || []).length / page.modelStatsPageSize))
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                        Fluent.Button {
                            enabled: page.modelStatsPage < Math.max(1, Math.ceil((page.modelStats || []).length / page.modelStatsPageSize)) - 1
                            text: Theme.I18n.tr("usage.nextPage", "下一页")
                            onClicked: page.modelStatsPage++
                        }
                    }
                }

                // ---- 请求日志（分页只读表，get_request_logs）----
                // 后端已分页 ⇒ 每页只拉一页；列取上游默认 visible 子集（见 loadLogs 注释）。
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.leftMargin: Theme.Constants.spacing.xxl
                    Layout.rightMargin: Theme.Constants.spacing.xxl
                    spacing: Theme.Constants.spacing.s
                    // tab 互斥（上游 :870 tab==="logs" 才渲染；本块原无 visible 条件——
                    // 它一直常显，现在受 tab 控制，与原「常显」的差异即本次批准的结构变更）
                    visible: page.detailTabIndex === 0

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.m
                        Fluent.Label {
                            text: Theme.I18n.tr("usage.requestLogs", "请求日志")
                            type: Fluent.Enums.label.type_body_strong
                            color: Fluent.Enums.textColor.primary
                        }
                        Item { Layout.fillWidth: true }
                        Fluent.Button {
                            text: Theme.I18n.tr("common.retry", "重试")
                            visible: page.logsError !== ""
                            onClicked: page.loadLogs()
                        }
                    }

                    Fluent.Label {
                        visible: page.logsError !== ""
                        text: page.logsError
                        wrapMode: Text.Wrap
                        Layout.fillWidth: true
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.statusLevel.getColor("warning")
                    }

                    // 表头（列顺序即上游 requestLogColumns.ts 的顺序；组间留距不画线）
                    // 🔴 第三轮重构：列宽取 **page._logCols**（与下方数据行同一数组），
                    // 逐项显式 width，不用 Layout.preferredWidth（那是父布局 stretch 的
                    // 偏好值、会被改写——与模型统计表同源同因，见 _logCols 注释）。
                    // Row（位置器）而非 RowLayout：理由同模型统计表头——RowLayout 会按
                    // stretch 改写子项宽度，显式 width 才是唯一事实来源。
                    Row {
                        id: logHeadRow
                        // layout-fill-exempt: 宽度显式给出（扣两侧 margin＝行卡 padding）。
                        width: page._tableContentWidth - page._tableRowInset * 2
                        visible: page.logs !== null && (page.logs.data || []).length > 0
                        // 同模型统计表头：两侧 margin 各＝行卡 contentPadding（见该处注释）。
                        Layout.leftMargin: page._tableRowInset
                        Layout.rightMargin: page._tableRowInset
                        spacing: page._tableColumnSpacing
                        Repeater {
                            model: page._logCols
                            delegate: Fluent.Label {
                                required property int index
                                readonly property var colDef: page._logCols[index]
                                readonly property var col: page._logColumns[index]
                                // layout-fill-exempt: 列宽由 page._logCols 显式给出
                                width: colDef ? colDef.w : 0
                                text: col ? col.fallback : ""
                                horizontalAlignment: Text.AlignRight
                                elide: Text.ElideRight
                                type: Fluent.Enums.label.type_caption
                                color: Fluent.Enums.textColor.secondary
                            }
                        }
                    }

                    Repeater {
                        model: (page.logs && page.logs.data) ? page.logs.data : []
                        delegate: Components.AppCard {
                            id: logRow
                            required property var modelData
                            readonly property var entry: modelData
                            // 卡宽＝_tableContentWidth ＋ **一侧** sidePadding：
                            // contentLoader 在**四边**都套 anchors.margins＝contentPadding
                            // （Card.qml:262-264）⇒ 卡内可用区＝卡宽 − 2×padding。
                            // 要它恰好等于 _tableContentWidth，卡宽只需加回一份。
                            preferredWidth: page._tableContentWidth + page._tableSidePadding
                            // contentWidth 同值：AppCard 基座的 contentWidth 默认
                            // cardContentWidth=300（MetricsControlSize.js:71 → Widget.qml:114-118
                            // 拿它当 width），只设 preferredWidth 时那个 300 仍参与早期分配 ⇒
                            // 实测行侧比表头多出约 90px。两个尺寸属性一起钉死。
                            contentWidth: page._tableContentWidth + page._tableSidePadding
                            // 行高＝内容高＋上下 padding（指挥官指示②；绕开 Card autoHeight
                            // 的 cardHeight=64 下限，MetricsControlSize.js:72）。
                            preferredHeight: logRowRow.implicitHeight + Theme.Constants.spacing.xs * 2
                            contentPadding: Theme.Constants.spacing.xs
                            clickEnabled: true
                            // 整行可点 → 打开请求详情（上游 RequestLogTable.tsx:695-696
                            // rowInteractive ＋ onOpenDetail?.(log.requestId)）。点击反馈由
                            // Card 自带 hover/press 承担（Card.qml:275/:294/:296）。
                            onClicked: detailDialog.openFor(logRow.entry.requestId)

                            // Row（位置器）：与表头同口径。
                            Row {
                                id: logRowRow
                                // 同 modelStatRowRow：Row 是位置器 ⇒ 锚左上＋内容高，
                                // 不用 anchors.fill。
                                anchors.left: parent.left
                                anchors.top: parent.top
                                height: implicitHeight
                                spacing: page._tableColumnSpacing

                                // ⚠ 取值经 `page._logColumns[index]` 下标读页面级数组，
                                // 不在 delegate 里用注入的 modelData——真机（ui-verify
                                // 2026-12-25）报过 `fixedWidth of undefined`：嵌套 Repeater
                                // 的 delegate 在模型就绪前被实例化时 modelData 为 undefined。
                                Repeater {
                                    model: page._logCols
                                    delegate: Fluent.Label {
                                        required property int index
                                        readonly property var colDef: page._logCols[index]
                                        // layout-fill-exempt: 列宽由 page._logCols 显式给出
                                        width: colDef ? colDef.w : 0
                                        // 父级是 Row（位置器）⇒ 用 anchors 而非 Layout.alignment
                                        anchors.verticalCenter: parent.verticalCenter
                                        elide: Text.ElideRight
                                        horizontalAlignment: Text.AlignRight
                                        type: Fluent.Enums.label.type_caption
                                        text: index >= 0 ? logCellText(logRow.entry, index) : ""
                                        color: index === 0 ? Fluent.Enums.textColor.primary
                                                           : Fluent.Enums.textColor.secondary
                                    }
                                }
                            }
                        }
                    }

                    // 空态（上游 RequestLogTable.tsx:769-773 用 usage.noData 占满一行）
                    // ——P0-A 口径：手拼居中 Label → Components.EmptyState（其内部即
                    // Fluent.EmptyDataState，见 components/EmptyState.qml:1-21）。
                    // title 传原 i18n 文案；可见性条件原样保留。
                    Components.EmptyState {
                        visible: page.logs !== null && (page.logs.data || []).length === 0
                        Layout.fillWidth: true
                        Layout.preferredHeight: implicitHeight
                        title: Theme.I18n.tr("usage.noData", "暂无数据")
                    }

                    // 分页条（照上游 TablePagination：总条数 + 上/下一页；单页时不画。
                    // 换每页条数的下拉本轮不做——只保留 20 这一默认值，见 logsPageSize）
                    RowLayout {
                        Layout.fillWidth: true
                        visible: page.logs !== null && page.logsTotalPages > 1
                        spacing: Theme.Constants.spacing.m
                        Layout.leftMargin: Theme.Constants.spacing.l
                        Fluent.Label {
                            text: Theme.I18n.fmt("usage.totalRecords", { total: page.logs ? page.logs.total : 0 })
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                        Item { Layout.fillWidth: true }
                        Fluent.Button {
                            enabled: page.logsPage > 0
                            text: Theme.I18n.tr("usage.prevPage", "上一页")
                            onClicked: page.logsPrevPage()
                        }
                        Fluent.Label {
                            text: (page.logsPage + 1) + " / " + page.logsTotalPages
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                        Fluent.Button {
                            enabled: page.logsPage < page.logsTotalPages - 1
                            text: Theme.I18n.tr("usage.nextPage", "下一页")
                            onClicked: page.logsNextPage()
                        }
                    }
                }
            }
        }
        // 滚动条取舍：route-smoke 实测 QtQuick.Controls.Basic 的 attached ScrollBar
        // 在真实进程解析为 Non-existent attached object（UsagePage.qml:303 级联整树
        // 不可用）。回退方案 = 不带 attached ScrollBar，纯 Flickable（页面内容
        // 单屏可容纳；超长数据已在 downsampleDailyStats 限到 ≤240 点）。

        // ==================== 空态引导（占据内容区，替代其显示）====================
        // 上游 UsageDashboard.tsx:945-977：isEmpty（:475 全时域 totalRequests===0）时
        // body 整块换成居中引导——图标＋标题＋正文＋两个按钮（立即同步／配置定价）。
        // 判据定义见 allTimeSummary/isEmpty 声明处（**与筛选无关**）。
        // 「配置模型定价」按钮打开 PricingPanelDialog（上游 :971-974 setPricingOpen(true)
        // → FullScreenPanel；本端等价＝二级面板，见文件尾 pricingPanel 实例）。
        //
        // ⚠ 摆位两处教训（v1213 出图两轮实测）：
        //   ① 本 Item 的直接宿主是**页面根 ColumnLayout**（与上方 Flickable 同级），
        //      不是 contentCol——初版注释写错了归属。layout 托管的子项再挂 anchors
        //      属未定义行为（route-smoke 会报 "managed by a layout"），故一律用 Layout.*。
        //   ② 垂直居中必须自己撑满：只给 fillWidth ＋ preferredHeight=自身 implicitHeight
        //      时，父项高度＝内容高 ⇒ AlignVCenter 无从生效，引导块被顶到内容区底部
        //      （rust-host 截图实测 y≈730-800/1280×800，按钮贴视口底边）。
        //      修法＝fillHeight ＋ AlignVCenter ＋ 内层 centerIn（见下）。
        //   ③ **contentHeight 必须显式设为视口高**：Flickable 默认把 contentHeight 当
        //      implicitHeight 收集 ⇒ 隐藏的内容区留下 0 高度 ⇒ fillHeight 的"满高"变成 0，
        //      引导块退回贴底（v1213 复拍实测：仍在 y≈590-680/800，未居中）。
        //      与上方 contentCol 的 `width: contentFlick.width` 是同一手法的高度版。
        // 与之配对：contentCol 的 `visible: !page.isEmpty`（:674）让两者互斥，
        // 否则会出现"引导浮在指标卡之上"的叠加态（同一轮截图抓到的第一个缺陷）。
        Item {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            id: emptyStateHost
            Layout.fillWidth: true
            // 纯 Layout 属性、不用 anchors（宿主是页面根 ColumnLayout，托管项挂 anchors
            // 会报 "managed by a layout"——本轮实测过）。独占全区域的保障来自上方
            // contentFlick 的 `visible: !page.isEmpty`（Qt Quick Layout 跳过不可见子项），
            // 故这里只需 fillHeight 即可拿到整个内容区高度；内层 centerIn 据此居中。
            Layout.fillHeight: true
            visible: page.isEmpty
            ColumnLayout {
                id: emptyStateCol
                anchors.centerIn: parent
                width: Math.min(implicitWidth, parent.width - Theme.Constants.spacing.xxl * 2)
                spacing: Theme.Constants.spacing.m
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    text: Theme.I18n.tr("usage.empty.title", "还没有用量数据")
                    type: Fluent.Enums.label.type_body_strong
                    color: Fluent.Enums.textColor.primary
                }
                Fluent.Label {
                    Layout.alignment: Qt.AlignHCenter
                    Layout.maximumWidth: 440
                    wrapMode: Text.Wrap
                    horizontalAlignment: Text.AlignHCenter
                    text: Theme.I18n.tr("usage.empty.body", "会话日志和经路由服务的请求都会记在这里。")
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.textColor.secondary
                }
                RowLayout {
                    Layout.alignment: Qt.AlignHCenter
                    spacing: Theme.Constants.spacing.m
                    Fluent.Button {
                        enabled: !page.syncingSession
                        text: page.syncingSession
                                ? Theme.I18n.tr("usage.syncStatus.syncing", "同步中…")
                                : Theme.I18n.tr("usage.sessionSync.syncNow", "立即同步")
                        onClicked: page._doSyncSession()
                    }
                    Fluent.Button {
                        text: Theme.I18n.tr("usage.empty.configurePricing", "配置模型定价")
                        onClicked: pricingPanel.openPanel()
                    }
                }
                // 同步结果行内提示（成功＝syncCompleted 带三个计数；失败＝syncFailed 带原文）
                Fluent.Label {
                    visible: page.syncMessage !== ""
                    Layout.alignment: Qt.AlignHCenter
                    wrapMode: Text.Wrap
                    Layout.maximumWidth: 440
                    horizontalAlignment: Text.AlignHCenter
                    text: page.syncMessage
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.statusLevel.getColor("warning")
                }
            }
        }
    }

    // ---- 请求详情对话框（get_request_detail；上游 RequestDetailPanel 的对话框形态）----
    // overlayTarget 写法照本项目既有对话框实例（SkillsPage.qml:937-939/950-952）。
    RequestDetailDialog {
        id: detailDialog
        overlayTarget: detailDialog.Window.window
                       ? detailDialog.Window.window.contentItem : null
    }

    // ---- 模型定价二级面板（A 类第二批；上游 FullScreenPanel＋PricingConfigPanel 的
    //      本端等价，见 PricingPanelDialog.qml 头注释）----
    PricingPanelDialog {
        id: pricingPanel
        overlayTarget: pricingPanel.Window.window
                       ? pricingPanel.Window.window.contentItem : null
        // 关闭按钮接线（用户截图实证点了没反应：closeRequested 此前无人消费）
        onCloseRequested: pricingPanel.close()
        // 增删改/开关写成功后请本页重拉（上游 invalidateQueries(usageKeys.all) 的本端等价）
        onDataChanged: {
            page.reload();
            page.loadLogs(true);
            page.loadModelStats();
            page.loadAllTimeSummary();
        }
    }
}