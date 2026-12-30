// A 类缺口第一批·模型统计表冒烟（指挥官 2026-12-26 派单）。
//
// 三类断言：
//   A. UsagePage.qml 结构：loadModelStats/_modelStatColumns/排序/分页/空态/表头点击的
//      接线存在性，列序与上游 ModelStatsTable.tsx 一致，时间范围跟随页面切换
//      （appType/rangePreset onClicked 均调 loadModelStats）。
//   B. mock.js 的 modelStats fixture 形状对齐 backend ModelStats（14 字段）＋边界样本。
//   C. open_app_config_folder 接线：定价目录来源行有按钮、失败提示独立、无 DatabaseUpgrade。
// 数值函数（排序/格式化）从 UsagePage.qml/mock.js **抽原文求值**，不抄副本。
// 跑法：node tests/smoke/model-stats-table.mjs（项目根）
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
import { fileURLToPath } from "node:url";
import path from "node:path";
// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。迁移单第 3 条：
// 原写法 path.resolve(自身目录,"..") 只上一级，在 _scratch/ 下恰好等于仓库根；
// 搬到 tests/smoke/ 后必须上两级。
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let __guardCount = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; }
    else console.log("ok:", msg);
};

const pageSrc = readFileSync(ROOT + "qml/pages/usage/UsagePage.qml", "utf8");
const mockSrc = readFileSync(ROOT + "qml/pages/usage/mock.js", "utf8");
// A 类第二批后，「打开目录」按钮连同计费来源/目录同步区块一并迁入定价二级面板
// （指挥官 2026-12-26 裁决第五项选②：并入定价面板作「定价设置」分区）。
// ⇒ 下面 OC-* 四条的断言目标随之从 UsagePage 换成本面板。
const panelSrc = readFileSync(ROOT + "qml/pages/usage/PricingPanelDialog.qml", "utf8");

// ==================== A. 结构断言 ====================
check(/Api\.invoke\("get_model_stats",\s*page\._args\(\)\)/.test(pageSrc),
      "MS-1 get_model_stats 经 _args() 调用（五键同型 ProviderStatsArgs，时间范围跟随页面）");
check(/property var modelSort: \(\{ key: "requests", direction: "desc" \}\)/.test(pageSrc),
      "MS-2 默认排序＝请求数降序（上游 statsSort.ts:33-36 DEFAULT_STATS_SORT）");
check(/property int modelStatsPageSize: 20/.test(pageSrc),
      "MS-3 客户端分页 20/页（上游 TablePagination.tsx:143 TABLE_PAGE_SIZE）");
check(/Theme\.I18n\.tr\("usage\.modelStats",\s*"模型统计"\)/.test(pageSrc),
      "MS-4 区块标题走 usage.modelStats（zh.json＝模型统计）");
check(/Components\.EmptyState \{[\s\S]{0,300}usage\.noData/.test(pageSrc),
      "MS-5 空态用 EmptyState + usage.noData（上游 ModelStatsTable.tsx:99-103）");
// ⚠ v1214-fix 第二轮把表头委托从「RowLayout 单元格 ＋ 内层 Label」压平为单个
// Fluent.Label（见 UsagePage :950 注释），MouseArea 因此改用 parent.col 取列对象
// ⇒ 断言同步改为匹配 parent.col 形态（保留旧形态兼容，两者命中其一即通过）。
check(/onClicked: if \((?:parent\.)?col\) page\.onModelHeaderClick\((?:parent\.)?col\.sortKey\)/.test(pageSrc),
      "MS-6 表头点击换排序列（列对象经下标或 parent 取，两种委托形态都算）");

// 列序逐列对照上游 ModelStatsTable.tsx:72-95（name/requests/cost/tokens/hitRate/successRate/speed/firstToken）
// ⚠ 非贪婪 `[\s\S]*?\]` 会在**第一条注释里的右方括号**处截断——第三轮给首列加了
// 说明注释（含「fixedWidth」等字样与中文括号无关，但注释里出现的 `]` 会先命中）。
// 改为从声明起做**方括号配平扫描**（照 smoke-usage-restructure 的 tabs 抽取同款做法）。
const grabBalanced = (src, key) => {
    const k = src.indexOf(key);
    if (k < 0) return null;
    const open = src.indexOf("[", k);
    if (open < 0) return null;
    let depth = 0;
    for (let q = open; q < src.length; q++) {
        if (src[q] === "[") depth++;
        else if (src[q] === "]") { depth--; if (depth === 0) return src.slice(open + 1, q); }
    }
    return null;
};
const colBody = grabBalanced(pageSrc, "_modelStatColumns:");
const colBlock = colBody === null ? null : [null, colBody];
check(colBlock !== null, "MS-7 _modelStatColumns 存在");
if (colBlock) {
    const keys = [...colBlock[1].matchAll(/sortKey: "([a-zA-Z]+)"/g)].map((m) => m[1]);
    const expect = ["name", "requests", "cost", "tokens", "hitRate", "successRate", "speed", "firstToken"];
    check(keys.join(",") === expect.join(","),
          "MS-8 八列 sortKey 顺序＝上游（" + keys.join(",") + "）");
    const labels = [...colBlock[1].matchAll(/labelKey: "([^"]+)"/g)].map((m) => m[1]);
    check(labels.join(",") === ["usage.model", "usage.requests", "usage.cost", "usage.tokens",
                                "usage.logColumns.hitRate", "usage.successRate", "usage.speed",
                                "usage.firstToken"].join(","),
          "MS-9 i18n 键与上游 t() 键一致（statsColumns.tsx 共用表头）");
}

// 时间范围/应用切换均须刷新本表（对齐 loadLogs/loadPricingSources 的接线点）
// 应用切换处理器在 onItemClicked(index) 内已解析 target = page._appOptions[index]；
// 这里不能用非 delegate 作用域里不存在的 modelData（旧断言把 ReferenceError 当契约钉住了）。
const appClick = pageSrc.match(/page\.appType = target\.value;([\s\S]*?)\}/);
check(appClick && /page\.loadModelStats\(\)/.test(appClick[1]),
      "MS-10 切应用时刷新模型统计表");
const rangeClick = pageSrc.match(/page\.rangePreset = modelData\.value;([\s\S]*?)\}/);
check(rangeClick && /page\.loadModelStats\(\)/.test(rangeClick[1]),
      "MS-11 切时间范围时刷新模型统计表");
check(/Component\.onCompleted[\s\S]*?loadModelStats\(\)/.test(pageSrc),
      "MS-12 onCompleted 装载模型统计");

// ==================== B. 数值函数抽原文求值 ====================
// QML 的 page 函数互相以 `page.fn(...)` 引用 ⇒ 不能逐个注入；把全部函数原文拼进
// **一个**闭包，闭包内 const page = 状态对象本体，函数间引用即自洽。
function extractFn(src, name) {
    const start = src.indexOf("function " + name + "(");
    if (start < 0) throw new Error("找不到函数 " + name);
    let depth = 0, i = src.indexOf("{", start);
    for (; i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
}
const FN_NAMES = ["_finiteNum", "_nonNeg", "_aggTps", "_modelStatSortValue", "sortedModelStats",
                  "_fmtTokensCompact", "_fmtHitPercent", "_fmtTps", "_fmtFirstToken",
                  "modelStatCellText"];
{
    const parts = FN_NAMES.map((n) => extractFn(pageSrc, n)).join("\n");
    // eslint-disable-next-line no-new-func
    const factory = new Function(`
        const page = {
            _statsFirstDirection: { name: "asc", requests: "desc", cost: "desc", tokens: "desc",
                                     hitRate: "desc", successRate: "desc", speed: "desc", firstToken: "asc" },
            modelSort: { key: "requests", direction: "desc" },
            modelStatsPage: 0,
            modelStatsPageSize: 20,
            modelStats: null,
            onModelHeaderClick: function (key) {
                var cur = page.modelSort;
                if (cur.key !== key) page.modelSort = { key: key, direction: page._statsFirstDirection[key] };
                else page.modelSort = { key: key, direction: (cur.direction === "asc") ? "desc" : "asc" };
                page.modelStatsPage = 0;
            },
        };
        ${parts}
        ${FN_NAMES.map((n) => `page.${n} = ${n};`).join("\n        ")}
        return page;`);
    const pageStub = factory();

    pageStub.modelStats = [
        { model: "b-mod", requestCount: 5, totalCost: "1.5", totalTokens: 48200,
          cacheReadTokens: 400, cacheableInputTokens: 1000, successRate: 99.96,
          speedOutputTokens: 1000, speedGenerationMs: 2000,
          estSpeedOutputTokens: 500, estSpeedDurationMs: 1000,
          firstTokenMedianMs: null, estFirstTokenMedianMs: 700 },
        { model: "a-mod", requestCount: 5, totalCost: "2.0", totalTokens: 999,
          cacheReadTokens: 0, cacheableInputTokens: 0, successRate: 90,
          speedOutputTokens: 0, speedGenerationMs: 0,
          estSpeedOutputTokens: 800, estSpeedDurationMs: 4000,
          firstTokenMedianMs: 640, estFirstTokenMedianMs: null },
        { model: "c-mod", requestCount: 9, totalCost: "0.25", totalTokens: 12345678,
          cacheReadTokens: 900, cacheableInputTokens: 1000, successRate: 50,
          speedOutputTokens: null, speedGenerationMs: null,
          estSpeedOutputTokens: null, estSpeedDurationMs: null,
          firstTokenMedianMs: null, estFirstTokenMedianMs: null },
    ];
    let rows = pageStub.sortedModelStats();
    check(rows.map((r) => r.model).join(",") === "c-mod,a-mod,b-mod",
          "MS-13 默认按请求数降序（同请求数按名称 A→Z tiebreak，上游 statsSort.ts:126-146）");

    // 首字升序（firstToken 首次点击＝asc）：sortValue 口径＝精确 ?? est
    // （statsSort.ts:104-110）⇒ a 精确 640 < b est 700 < c 双 null。
    // null 值不论方向排最后（statsSort.ts:137-140 va==null ⇒ +1）。
    pageStub.onModelHeaderClick("firstToken");
    check(pageStub.modelSort.key === "firstToken" && pageStub.modelSort.direction === "asc",
          "MS-14 首点首字列＝升序（FIRST_DIRECTION.firstToken=asc）");
    rows = pageStub.sortedModelStats();
    check(rows.map((r) => r.model).join(",") === "a-mod,b-mod,c-mod",
          "MS-15 首字升序严格按 sortValue：a 精确 640 < b est 700 < c 双 null（末位）");

    pageStub.onModelHeaderClick("hitRate");   // 新列首次点击
    check(pageStub.modelSort.direction === "desc", "MS-17 命中率首点＝降序");
    rows = pageStub.sortedModelStats();
    check(rows[rows.length - 1].cacheableInputTokens === 0,
          "MS-18 无可缓存输入（命中率「—」）恒排最后，不论方向");

    pageStub.onModelHeaderClick("name");
    check(pageStub.modelSort.direction === "asc"
          && pageStub.sortedModelStats().map((r) => r.model).join(",") === "a-mod,b-mod,c-mod",
          "MS-19 名称列升序 A→Z");

    // 单元格文案
    const c = pageStub.modelStatCellText;
    const rowA = pageStub.modelStats.find((r) => r.model === "a-mod");
    const rowC = pageStub.modelStats.find((r) => r.model === "c-mod");
    const rowB = pageStub.modelStats.find((r) => r.model === "b-mod");
    check(c(rowA, 4) === "—" && c(rowB, 4) === "40.0%",
          "MS-20 命中率：分母 0 ⇒「—」；否则截断一位小数（formatHitPercent 语义）");
    // 速度/首字的 est 回落口径（statsColumns.tsx:145-158／209-245）：精确值缺失才用估算。
    // a-mod：speedOutputTokens=0 ⇒ _aggTps 返 null（分母条件 o<=0）⇒ 走 est（800/4000ms＝200 tok/s）带 ≈；
    //        firstTokenMedianMs=640 精确 ⇒ 0.6s 无 ≈。
    // b-mod：1000/2000ms ⇒ 精确 500；firstTokenMedianMs=null ⇒ est 700ms＝0.7s 带 ≈。
    // c-mod：四元组与双首字全 null ⇒ 「—」「—」。
    check(c(rowA, 6) === "≈200" && c(rowB, 6) === "500",
          "MS-21 速度：b 精确 1000tok/2s＝500；a 分子 0 ⇒ 走 est 800/4s＝≈200（≥1 取整）");
    check(c(rowA, 7) === "0.6s" && c(rowB, 7) === "≈0.7s" && c(rowC, 7) === "—",
          "MS-22 首字：a 精确 640ms→0.6s；b 精确缺失走 est 700ms→≈0.7s；c 双缺「—」（ms→秒一位）");
    check(c(rowA, 5) === "90.0%" && c(rowB, 5) === "100%",
          "MS-23 成功率：<99.95 一位小数、≥99.95 取整（statsColumns.tsx:229 toFixed 规则）");
    check(c(rowC, 3) === "12.3M" && c(rowA, 3) === "999",
          "MS-24 Tokens 压缩：<1 万写全、以上 ≤3 位有效数字 K/M/B（formatTokensCompact）");
    check(c(rowA, 2) === "$2.0" && c(rowA, 1) === "5",
          "MS-25 成本原串加 $、请求数原样（与页内既有成本列同款口径）");

    // 分页边界：pageSize=20、3 行 ⇒ 单页
    check(pageStub.modelStatsPage === 0, "MS-26 装载后回第 0 页（useClientPagination resetKey 语义）");
}

// ==================== C. mock fixture 形状 ====================
{
    // mock.js 是 .pragma library 的纯 JS ⇒ 直接把依赖函数与 modelStats 拼进一个闭包求值
    // eslint-disable-next-line no-new-func
    const build = new Function("return (function(){ "
        + extractFn(mockSrc, "_daysAgo") + " "
        + extractFn(mockSrc, "_pseudo") + " "
        + extractFn(mockSrc, "_summaryFor") + " "
        + extractFn(mockSrc, "modelStats") + " return modelStats; })()")();
    const rowsAll = build({});
    const rowsCodex = build({ appType: "codex" });
    const FIELDS = ["model", "requestCount", "totalTokens", "totalCost", "avgCostPerRequest",
                    "successRate", "cacheReadTokens", "cacheableInputTokens",
                    "speedOutputTokens", "speedGenerationMs", "estSpeedOutputTokens",
                    "estSpeedDurationMs", "firstTokenMedianMs", "estFirstTokenMedianMs"];
    check(rowsAll.length >= 4 && rowsCodex.length >= 2,
          "MS-27 mock 按 appType 出行（claude 4 行 / codex 2 行）");
    check(FIELDS.every((f) => f in rowsAll[0]) && Object.keys(rowsAll[0]).length === FIELDS.length,
          "MS-28 fixture 字段集＝backend ModelStats 14 字段（usage_stats.rs:319-339）");
    check(typeof rowsAll[0].totalCost === "string" && typeof rowsAll[0].avgCostPerRequest === "string",
          "MS-29 金额字段为 string（serde decimal 对齐）");
    check(rowsAll.some((r) => r.speedGenerationMs === 0)
          && rowsAll.some((r) => r.firstTokenMedianMs === null),
          "MS-30 边界样本齐：est 回落形态＋可空首字");
    check(rowsAll.some((r) => r.cacheableInputTokens === 0),
          "MS-31 边界样本齐：无可缓存输入（命中率「—」路径）");
    check(rowsAll.some((r) => r.totalTokens > 10000),
          "MS-32 边界样本齐：大 Tokens 值（触发 K/M 压缩显示）");
}

// ==================== D. open_app_config_folder 接线 ====================
// ⚠ A 类第二批（2026-12-26）把「打开目录」按钮连同计费来源／目录同步区块一并迁入
// PricingPanelDialog（指挥官裁决第五项选②），故这四条的断言目标由 UsagePage 换成面板。
check(/Api\.invoke\("open_app_config_folder", \{\}\)/.test(panelSrc),
      "OC-1 定价目录来源行按钮调 open_app_config_folder（上游 settings.ts:177 无参调用；第二批起位于 PricingPanelDialog）");
check(/usage\.modelsDevAutoSync\.openFolder/.test(panelSrc)
      && /打开目录/.test(panelSrc),
      "OC-2 按钮文案走 usage.modelsDevAutoSync.openFolder（zh.json＝打开目录，回退中文）");
check(/syncOpenFolderError/.test(panelSrc)
      && /openFolderFailed/.test(panelSrc),
      "OC-3 失败提示独立行（上游 openFolderFailed 语义），不连累别的区块");
const upCmdPos = panelSrc.indexOf('invoke("open_app_config_folder"');
const syncCardStart = panelSrc.lastIndexOf("Components.AppCard {", upCmdPos);
const syncVisibleIdx = panelSrc.indexOf("visible: control.syncConfig !== null", syncCardStart);
check(syncVisibleIdx > syncCardStart && syncVisibleIdx < upCmdPos,
      "OC-4 按钮在「定价目录来源」卡内且随 syncConfig 可见性受控（对应上游 :586 位置）");


// ==================== E. v1214 出图缺陷修复断言（缺陷3/4/5）====================
{
    const stripC = (s) => s.split("\n").map((l) => l.replace(/\r$/, "").replace(/\/\/.*$/, "")).join("\n");
    const code = stripC(pageSrc);

    // ---- 缺陷 4：表头与数据行列宽同源（同一对具名常量，不再各写各的 margins）----
    check(/readonly property int _tableSidePadding: Theme\.Constants\.spacing\.l/.test(code)
            && /readonly property int _tableColumnSpacing: Theme\.Constants\.spacing\.m/.test(code),
          "VG-5 列几何收敛为一对页面级常量（_tableSidePadding/_tableColumnSpacing）");
    // ⚠ 终点须取到数据行卡处：表头 delegate 的 preferredWidth 在 Repeater 声明之后，
    // 切到第一个 `model: page._modelStatColumns` 就停会把它排除掉（首跑实测踩中）。
    const headSeg = code.slice(code.indexOf("id: modelStatHeadRow"),
                               code.lastIndexOf("Components.AppCard {",
                                               code.indexOf("id: modelStatRowRow")));
    // 🔴 v1214-fix 第二修：统一的是「**内容区起点**」而不是裸的 sidePadding。
    // 表头处在有外块 margin 的 ColumnLayout 里，数据行卡在同样带外块 margin 的容器里、
    // 但卡自己还有一层 contentPadding；两侧要让内容区对齐，边距必须互补：
    //   表头左右 margin ＝ _tableOuterMargin ＋ _tableSidePadding（把外块那份也收进来）
    //   行卡 contentPadding ＝ _tableSidePadding，行内 anchors.fill 吃满卡内可用区
    // 🔴 第三轮定稿：两侧 margin 各＝**行卡的 contentPadding**（_tableRowInset ＝ xs），
    // 而不是外块边距之和。理由：表头 Row 与行卡同从块左缘起算，行卡内的文字被
    // contentLoader 内缩一份 padding（Card.qml:262-264），表头补等量 margin 即重合。
    check(/spacing: page\._tableColumnSpacing/.test(headSeg)
            && /Layout\.leftMargin: page\._tableRowInset/.test(headSeg)
            && /Layout\.rightMargin: page\._tableRowInset/.test(headSeg)
            && /readonly property int _tableRowInset: Theme\.Constants\.spacing\.xs/.test(code),
          "VG-6 表头两侧 margin 各＝_tableRowInset，且该常量＝行卡 contentPadding(xs)"
          + "（两侧内缘同源；写外块边距之和会让表头整体内移一份）");
    check(/readonly property int _tableOuterMargin: Theme\.Constants\.spacing\.xxl/.test(code)
            && /readonly property int _tableContentWidth: Math\.max\(0, width/.test(code),
          "VG-6b 外块边距与内容区宽也收敛为页级常量（不再散在各行写字面量）");
    const rowSeg = code.slice(code.indexOf("id: modelStatRowRow"),
                              code.indexOf("id: modelStatHeadRow") > 0
                                  ? code.indexOf("// 空态（上游 ModelStatsTable.tsx", code.indexOf("id: modelStatRowRow"))
                                  : code.length);
    // ⚠ 第三轮把两张表的行卡 contentPadding 统一成 `spacing.xs`（与高度加成里的
    // 那份相等），不再是 page._tableSidePadding(l)。断言随之改。
    check(/contentPadding: Theme\.Constants\.spacing\.xs/.test(code.slice(
              code.lastIndexOf("Components.AppCard {", code.indexOf("id: modelStatRowRow")),
              code.indexOf("id: modelStatRowRow")))
            && /spacing: page\._tableColumnSpacing/.test(rowSeg)
            && /anchors\.left: parent\.left/.test(rowSeg)
            && !/anchors\.fill: parent/.test(rowSeg),
          "VG-7 行卡 contentPadding＝同一常量、行内 spacing＝同一常量、行内 **Row** 锚左上 "
          + "（Row 是位置器不能 anchors.fill；卡宽/contentWidth 已显式钉死）");
    // 🔴 第三轮：列宽的**唯一来源**是派生数组 _modelStatCols（由 _modelStatColumns
    // 的 fixedWidth 算出，末列为弹性列），两侧都写显式 width: colDef.w。
    // Layout.preferredWidth 之所以被弃用：它是给父布局 stretch 的偏好值、会被改写。
    check(/width: colDef \? colDef\.w : 0/.test(headSeg)
            && /width: colDef \? colDef\.w : 0/.test(rowSeg)
            && /model: page\._modelStatCols/.test(headSeg)
            && /model: page\._modelStatCols/.test(rowSeg),
          "VG-8 表头与行的每列都绑同一个派生数组 _modelStatCols 并写显式 width（列宽单源）");

    // ---- 缺陷 5：日志行高＝内容高＋小边距（不再被 Card 64px 下限顶起）----
    const logCardStart = code.lastIndexOf("Components.AppCard {", code.indexOf("id: logRow"));
    const logCardSeg = code.slice(logCardStart, code.indexOf("clickEnabled: true", logCardStart));
    // 🔴 第三轮：加进高度的那份必须**等于** contentPadding，否则文字在卡内偏心
    // （曾出现 preferredHeight 加 m(8)、padding 只给 xs(4) ⇒ 上 6px 下 3px）。
    check(/preferredHeight: logRowRow\.implicitHeight \+ Theme\.Constants\.spacing\.xs \* 2/.test(logCardSeg)
            && /contentPadding: Theme\.Constants\.spacing\.xs/.test(logCardSeg),
          "VG-9 日志行 preferredHeight＝内容高＋spacing.xs×2、contentPadding＝xs"
          + "（两份必须相等，否则文字偏心；同时绕开 Card autoHeight 的 64px 下限）");
    const heightForms = (code.match(
        /preferredHeight: \w+\.implicitHeight \+ Theme\.Constants\.spacing\.xs \* 2/g) || []).length;
    const paddingForms = (code.match(/contentPadding: Theme\.Constants\.spacing\.xs/g) || []).length;
    check(heightForms >= 3 && heightForms === paddingForms,
          "VG-10 每张表行卡的「高度加成」与「contentPadding」成对出现且同值（现各 "
          + heightForms + "/" + paddingForms + " 处）");

    // ---- 缺陷 3：空态垂直居中——空态时 Flickable 让出布局空间 ----
    check(/Layout\.fillHeight: !page\.isEmpty/.test(code)
            && /height: page\.isEmpty \? 0 : contentFlick\.height/.test(code),
          "VG-11 空态下内容 Flickable 让位（fillHeight 取反＋height 归零；"
          + "不可见但仍占布局空间＝垂直居中失败的根因）");
    const emptyStart = code.indexOf("visible: page.isEmpty");
    const emptySeg = code.slice(Math.max(0, emptyStart - 200), emptyStart + 700);
    check(/anchors\.centerIn: parent/.test(emptySeg),
          "VG-12 空态引导容器在覆盖层内垂直居中（anchors.centerIn）");
}

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 44;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行（把新块挪到护栏之前），"
        + "或你加了断言没同步 GUARD_EXPECTED。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
// 护栏之后的任何可执行语句都是死代码（process.exit 已定去留）。这段自检把
// 「追加到文件最末尾」这种形态也抓住——纯计数断言抓不到它：新块的 check 在
// 护栏之后执行不了，__guardCount 不变，条数依旧相符。故显式扫描尾段。
{
    // 结构性收尾行判定：整行只由 } ) ] ; , 与空白构成 ⇒ 是收尾符号而非语句。
    // 逐字符判定而不用正则：反斜杠经「工具源码 → 模板串 → 生成文件」两层转写后
    // \s 会落成裸 s（实测），字符类因此静默失效。
    function isStructuralCloser(line) {
        var t = line.trim();
        if (t === "") return true;
        for (var q = 0; q < t.length; q++) {
            var c = t.charAt(q);
            // 允许集含左括号：IIFE 闭合形态是 })(); ——带一个 "("。漏了它就会把
            // async IIFE 包裹的脚本（skill-zip 冒烟）的正常收尾误判成死代码。
            if (c !== "}" && c !== ")" && c !== "(" && c !== "]" && c !== ";" && c !== ",") return false;
        }
        return true;
    }
    // ⚠ 运行时读**自身源文件**取尾段，不用工具插入时拍的快照：快照含护栏自身，
    // 自检会扫到自己刚写进去的 base64 负载并报假阳（实测 bottom-nav 误报一行，
    // 那行其实是护栏自己的字符串）。以 ANCHOR 注释为界取其后内容。
    const fs = await import("node:fs");
    // file:// URL → 本地路径：剥掉前导斜杠的 Windows 盘符形式，再解 percent-编码。
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    // lastIndexOf 而非 indexOf：自检代码里就有一处 "// __GUARD_ANCHOR__" 字符串
    // 字面量（本行上方），indexOf 会命中它而不是真正的锚点注释行。
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc
        .split("\n")
        // 正则一律 new RegExp＋字符串：字面量里的反斜杠与右花括号会被外层模板串
        // 吃掉（两种都实测踩过）；本注释自身也在模板串内，不得含反引号。
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== ""
                // 结构性收尾行不算死代码：单独的右括号/方括号/分号、IIFE 的
                // })(); 、以及 })(); 的各种空白变体（skill-zip 冒烟整体包在
                // (async () => {…})() 里，其闭合行曾被误判为死代码）。
                // 反斜杠在「工具源码 → 模板串 → 生成文件」两层转写里极易出错
                // （实测 \} 落地成 } ——字符串里的非法转义）。故这里不用正则，
                // 改用逐字符判定：去掉所有收尾符号后若只剩空白 ⇒ 属结构性收尾行。
                && !isStructuralCloser(l)
                // process.exit( 开头不算死代码：脚本主体常包在 async IIFE 里，其收尾
                // exit 位于护栏之后却仍会执行（实测 skill-zip 冒烟如此，误判过）。
                // 用 startsWith 而非正则：反斜杠经两层转写后 \( 会落成裸 ( ⇒ 非法。
                && !l.startsWith("process.exit(")
                && !(new RegExp("^process\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码，"
            + "它们不会被执行。把它们挪到本护栏之前，或删掉。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__   ← 自检扫描的起点：此行**之后**的内容即「护栏后的尾段」。
//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。
process.exit(process.exitCode || 0);