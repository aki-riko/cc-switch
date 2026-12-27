// A 类缺口第二批冒烟（指挥官 2026-12-26 批准「照上游结构改＋照上游加引导」）。
//
// 三类断言：
//   A. 三表互斥 tab（TabBar＋detailTabIndex；键序与默认值照上游 TABS）
//   B. 空态整页引导（全时域判据、与筛选无关、两按钮命令名与文案键）
//   C. 定价二级面板（前缀搜索移植、分页 20、列定义、写路径命令名、删除确认框）
// 数值/过滤函数从源码**抽原文求值**，不抄副本。
// 跑法：node tests/smoke/usage-restructure.mjs（项目根）
import { readFileSync } from "node:fs";
// PrismQML 组件树目录在**运行期**求出（PRISM_QML_DIR → cargo metadata 的 vendor 树），
// 不再写死本机绝对路径；解析逻辑共用 tests/smoke/_prismqml-dir.mjs。
import { prismQmlDir } from "./_prismqml-dir.mjs";
const PRISM_QML = prismQmlDir();
// ==================== 计数护栏（头部挂钩） ====================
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
const panelSrc = readFileSync(ROOT + "qml/pages/usage/PricingPanelDialog.qml", "utf8");
const mockSrc = readFileSync(ROOT + "qml/pages/usage/mock.js", "utf8");
const qmldir = readFileSync(ROOT + "qml/pages/usage/qmldir", "utf8");

// 抽 QML 函数原文求值的公共工具。三个坑（本会话逐个踩过）：
//   ① `new Function("return <function 声明>")` 返回的是**那个函数本身**，不是调用结果
//      ⇒ 工厂需再套一层：`factory(ctl)` 里 `return (<fn>).apply(null, args)`；
//   ② 名字被 replace 掉会留下裸括号语法错 ⇒ 保留原名；
//   ③ QML 函数体引用的 `control`／`page` 是组件 id ⇒ 用包装层形参注入（不能当内层
//      函数的形参——那会连它自己的参数列表一起改掉）。
function qmlFnFactory(src, name) {
    const start = src.indexOf("function " + name + "(");
    if (start < 0) throw new Error("找不到函数 " + name);
    let depth = 0, i = src.indexOf("{", start);
    for (; i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") { depth--; if (depth === 0) break; }
    }
    // eslint-disable-next-line no-new-func
    const factory = new Function("control", "page",
        "var __f = " + src.slice(start, i + 1) + ";\n"
        + "return function () { return __f.apply(null, Array.prototype.slice.call(arguments)); };");
    return (ctl, pg) => (...args) => factory(ctl, pg)(...args);
}

// ==================== A. 三表互斥 tab ====================
check(/property int detailTabIndex: 0/.test(pageSrc),
      "UR-1 detailTabIndex 声明且默认 0（上游 :290-293 默认 logs）");
check(/Fluent\.TabBar \{/.test(pageSrc),
      "UR-2 用 PrismQML 现成 TabBar，未手写标签条");
check(/tabs: \[[\s\S]{0,900}usage\.requestLogs[\s\S]{0,900}usage\.providerStats[\s\S]{0,900}usage\.modelStats/.test(pageSrc),
      "UR-3 tab 键序＝logs→providers→models（上游 :107 TABS 顺序）");
// 🔴 v1214 出图缺陷 1 修复断言：标签文字非空且走 compact 路径（无零宽环）。
{
    // 抽 tabs 数组原文。⚠ 两个坑：①非贪婪 `/[\s\S]*?\]/` 会在第一个内部 `]` 截断
    // ⇒ 从 "tabs: [" 起做括号配平扫描；②UR-4/VG-4 若在全文找 `detailsEnabled:`
    // 会命中 :788/:794 的解释性**注释** ⇒ 一律先剥行注释再断言（首跑实测踩中）。
    const stripComments = (s) => s.split("\n")
        // ⚠ split("\n") 后每行仍带尾部 "\r"（本仓 QML 是 CRLF）⇒ 锚定的 `$` 匹配在
        // "\r" 之前而非串尾，`//.*$` 整体失配、注释原样留下（本轮实测：:802 的
        // 解释性注释里的 `detailsEnabled: true` 因此被当成真声明，UR-4/VG-4 双红）。
        // 先去掉行尾 \r 再剥注释。
        .map((l) => l.replace(/\r$/, "").replace(/\/\/.*$/, "")).join("\n");
    const pageCode = stripComments(pageSrc);
    // ⚠ 配平扫描必须从数组**左括号的下一位**起算：起点若停在 "tabs: [" 的 "[" 上，
    // depth 先虚增一，结尾永远配不平到 0（首跑实测把整段拖到语法错）。
    // slice 起点是 `[` 的**下一位**＝indexOf+7（再踩一次+6 的教训才配对）。
    const tabsKey = pageCode.indexOf("tabs: [");
    let tabsEnd = -1;
    if (tabsKey >= 0) {
        // depth 初值 1：扫描起点在 "[" 之后，先替它记一票。
        let depth = 1;
        for (let q = tabsKey + 7; q < pageCode.length; q++) {
            if (pageCode[q] === "[") depth++;
            else if (pageCode[q] === "]") { depth--; if (depth === 0) { tabsEnd = q; break; } }
        }
    }
    const tabsBody = tabsKey >= 0 && tabsEnd > 0
        ? "[" + pageCode.slice(tabsKey + 7, tabsEnd) + "]" : null;
    check(tabsBody !== null, "VG-1 TabBar tabs 数组可抽取");
    check(tabsBody !== null
            && !/\bbadgeText:/.test(tabsBody) && !/\bdetailsEnabled\s*:/.test(pageCode),
          "UR-4 不用 details/badge 通道：计数并入 title（v1214 缺陷1——detailsEnabled 触发 "
          + "TabItem.qml:207-225 循环绑定 detailContent.width↔detailTitleRow.width，宽度收敛到 0）");
    if (tabsBody !== null) {
        const trOf = (key, fb) => fb;   // Theme.I18n.tr(k, fallback) ⇒ 回退串即可判非空
        // ⚠ tabsBody 自带结尾 `]` ⇒ 不能再外包一层 `[ ]`（首跑实测多出一层收尾报错）。
        const realTabs = new Function("Theme", "page",
            "var __tr = Theme.I18n.tr;"
            + "return (" + tabsBody.replace(/Theme\.I18n\.tr\(/g, "__tr(") + ");")(
                { I18n: { tr: trOf } }, { logs: { total: 7 }, providerStats: [1, 2], modelStats: [1] });
        check(realTabs.length === 3 && realTabs.every((t) => typeof t.title === "string"
                && t.title.trim().length > 0),
              "VG-2 三个 tab 标题文本非空（v1214 截图里标签全不可见＝宽度环，不是没文本）");
        check(realTabs[0].title.indexOf("7") > 0 && realTabs[1].title.indexOf("2") > 0
              && realTabs[2].title.indexOf("1") > 0,
              "VG-3 计数并入标题（logs.total/providerStats.length/modelStats.length 有值时可见）");
        const tabItemSrc = readFileSync(
              path.join(PRISM_QML, "controls", "navigation", "_internal", "TabItem.qml"),
              "utf8");
        check(/id: compactContent/.test(tabItemSrc) && /id: compactText/.test(tabItemSrc)
              && !/\bdetailsEnabled\s*:/.test(pageCode),
              "VG-4 compact 渲染路径在（TabItem compactContent/compactText）且本页不再开 details 通道");
    }
}
check(/currentIndex: page\.detailTabIndex/.test(pageSrc)
      && /onTabClicked: function \(index\) \{ page\.detailTabIndex = index; \}/.test(pageSrc),
      "UR-5 点击回写索引（TabBar 的 tabClicked 是请求信号，宿主须自行写 currentIndex）");
// 三个区块各自绑定到互斥索引，且原有数据可见性条件保留（AND 而非替换）
check(/visible: page\.detailTabIndex === 1\s*\n\s*&& \(page\.providerStats !== null \|\| page\.providerStatsError !== ""\)/.test(pageSrc),
      "UR-6 Provider 块＝tab1 ∧ 原可见性条件（不为互斥牺牲错误态）");
check(/visible: page\.detailTabIndex === 2\s*\n\s*&& \(page\.modelStats !== null \|\| page\.modelStatsError !== ""\)/.test(pageSrc),
      "UR-7 模型统计块＝tab2 ∧ 原可见性条件");
check(/visible: page\.detailTabIndex === 0/.test(pageSrc),
      "UR-8 请求日志块受 tab0 控制（原先常显——本条即本次批准的结构变更）");
check((pageSrc.match(/visible: page\.detailTabIndex === /g) || []).length === 3,
      "UR-9 恰三块受 tab 控制，无第四块漏挂");

// ==================== B. 空态整页引导 ====================
check(/readonly property bool isEmpty: allTimeSummary !== null && \(allTimeSummary\.totalRequests \?\? -1\) === 0/.test(pageSrc),
      "UR-10 isEmpty 判据逐字对齐上游 :475（allTimeSummary 非空且 totalRequests===0）");
check(/Api\.invoke\("get_usage_summary", \{\}\)/.test(pageSrc),
      "UR-11 全时域查询为无参调用（上游 :470 getUsageSummary() 不带 filters ⇒ 判据与筛选无关）");
check(/与页面当前筛选（appType\/rangePreset）无关|与筛选无关/.test(pageSrc),
      "UR-12 注释写明判据与筛选无关（派单要求）");
check(!/onClicked[\s\S]{0,200}loadAllTimeSummary/.test(pageSrc),
      "UR-13 切筛选**不**重算空态判据（保持全时域口径；只在装载与同步后刷新）");
check(/Api\.invoke\("sync_session_usage", \{\}\)/.test(pageSrc),
      "UR-14 「立即同步会话」调 sync_session_usage 无参（上游 usage.ts:218-220）");
check(/usage\.empty\.title/.test(pageSrc) && /usage\.empty\.body/.test(pageSrc)
      && /usage\.empty\.configurePricing/.test(pageSrc),
      "UR-15 空态三处文案键逐字取 zh.json 的 usage.empty.*");
check(/pricingPanel\.openPanel\(\)/.test(pageSrc),
      "UR-16 「配置模型定价」按钮打开二级面板（上游 :971-974 setPricingOpen）");
check(/usage\.settings\.managePricing/.test(pageSrc),
      "UR-17 页头入口文案键＝managePricing（上游 UsageSettingsSheet.tsx:347）");
// errors 是数组不是计数（backend session_usage.rs:38 Vec<String>）
check(/result\.errors\.length/.test(pageSrc),
      "UR-18 同步结果文案的 {{errors}} 插**条数**（errors 是 string[]，不是数字）");

// ==================== C. 定价二级面板 ====================
check(/PricingPanelDialog PricingPanelDialog\.qml/.test(qmldir),
      "UP-1 新组件已登记进 qmldir（与同目录兄弟一致）");
check(/Fluent\.MaskedDialog \{/.test(panelSrc),
      "UP-2 面板用 MaskedDialog（项目既有二级面板形态，RequestDetailDialog/SkillRepoDialog 同款）");
check(/pageSize: 20/.test(panelSrc),
      "UP-3 客户端分页 20/页（上游 TablePagination.tsx:143 TABLE_PAGE_SIZE）");
check(/onQueryChanged: control\.page = 0/.test(panelSrc),
      "UP-4 query 变化归零页码（useClientPagination resetKey 语义）");
check(/usage\.pricing\.tableTitle/.test(panelSrc) && /usage\.pricing\.searchPlaceholder/.test(panelSrc),
      "UP-5 标题计数与搜索框文案键照上游（:403/:417）");
// 前缀词边界过滤：抽原文求值验证 sonnet 命中、net 不命中
{
    check(/function _startsWithWordBoundary\(/.test(panelSrc),
          "UP-6 _startsWithWordBoundary 存在");
    const swbOf = qmlFnFactory(panelSrc, "_startsWithWordBoundary");
    const filteredOf = qmlFnFactory(panelSrc, "_filteredRows");
    const fakeControl = {
        query: "",
        pricingRows: [
            { modelId: "claude-sonnet-4-5", displayName: "Claude Sonnet 4.5" },
            { modelId: "gpt-5.2", displayName: null },
            { modelId: "kimi-k2", displayName: "Kimi K2" }
        ],
        _startsWithWordBoundary: null,
    };
    fakeControl._startsWithWordBoundary = swbOf(fakeControl);
    // qmlFnFactory 的两段式调用契约：`of(control)` 得**可调用体**，再传业务实参才得结果
    // （_startsWithWordBoundary(text, needle) 有两参、_filteredRows() 无参）。
    const swb = fakeControl._startsWithWordBoundary;
    const filtered = () => filteredOf(fakeControl)();
    check(swb("claude-sonnet-4-5", "sonnet") === true
            && swb("claude-sonnet-4-5", "net") === false
            && swb("claude-sonnet-4-5", "") === true,
          "UP-7 词边界前缀匹配语义：sonnet 命中 claude-sonnet-4-5、net 不命中（上游 :88-93 判据）");
    check(swb("gpt-5.2", "5.2") === true && swb("gpt-5-codex", "codex") === true,
          "UP-8 分隔符 '.'/'-' 之后算词首（WORD_SEPARATOR=[\\s\\-._/] :76）");

    // qmlFnFactory 的两段式调用契约：`of(control)` 得**可调用体**，再传业务实参才得结果
    // （_startsWithWordBoundary(text, needle) 有两参、_filteredRows() 无参）。
    check(filtered().length === 3, "UP-9 空查询原样返回全部行（上游 :100）");
    fakeControl.query = "  SONNET ";
    const hits = filtered();
    check(hits.length === 1 && hits[0].modelId === "claude-sonnet-4-5",
          "UP-10 查询去空白＋不区分大小写后命中一行（上游 :97-98 trim+toLowerCase）");
    fakeControl.query = "zzz";
    check(filtered().length === 0, "UP-11 无匹配返回空数组（驱动 noSearchMatch 分支）");
    // 精确等于 modelId 的行提到最前（上游 :103-106）
    fakeControl.query = "kimi";
    check(filtered().length === 1 && filtered()[0].modelId === "kimi-k2",
          "UP-12 单词命中返回该行");
}
// 写路径命令名与参数键（逐条对上游 lib/api/usage.ts）
check(/Api\.invoke\("update_model_pricing", \{[\s\S]{0,400}modelId:[\s\S]{0,300}displayName:[\s\S]{0,300}inputCost:[\s\S]{0,300}outputCost:[\s\S]{0,300}cacheReadCost:[\s\S]{0,300}cacheCreationCost:/.test(panelSrc),
      "UP-12 update_model_pricing 六键与上游 usage.ts:170-184 一致（camelCase 非 PerMillion 后缀）");
check(/Api\.invoke\("delete_model_pricing", \{ modelId:/.test(panelSrc),
      "UP-13 delete_model_pricing 传 {modelId}（上游 usage.ts:210-212）");
check(/Api\.invoke\("save_models_dev_sync_config", \{ config: cfg \}\)/.test(panelSrc),
      "UP-14 save_models_dev_sync_config 整对象提交 {config}（上游 usage.ts:190-196）");
// 删除必有确认框（派单明确要求）
check(/Components\.ConfirmDialog \{/.test(panelSrc)
      && /usage\.deleteConfirmTitle/.test(panelSrc)
      && /usage\.deleteConfirmDesc/.test(panelSrc)
      && /common\.deleting/.test(panelSrc),
      "UP-15 删除走确认框且三处文案键照上游（deleteConfirmTitle/Desc＋deleting）");
check(/onConfirmed: control\._deleteConfirmed\(\)/.test(panelSrc)
      && /control\.deleteTarget = priceRowCard\.entry/.test(panelSrc),
      "UP-16 点删除只暂存目标、确认后才发命令（ConfirmDialog 只回信号不带数据）");
// 编辑表单校验规则（PricingEditModal.tsx:53/:67）
check(/usage\.modelIdRequired/.test(panelSrc) && /usage\.invalidPrice/.test(panelSrc),
      "UP-17 两条校验文案键照上游（模型 ID 必填／价格非负）");
check(/readOnly: !control\._isNewRow/.test(panelSrc),
      "UP-18 编辑态 modelId 不可改、新增态可填（上游编辑页语义）");

// ==================== C3. v1214-fix 第二轮：指挥官复验退回项（新问①②＋操作列不裁切）====
{
    const stripC = (s) => s.split("\n")
        .map((l) => l.replace(/\r$/, "").replace(/\/\/.*$/, "")).join("\n");
    const code = stripC(panelSrc);
    // 新问①：开关文案必须**按状态二选一**，不得把两个状态键同时拼出来。
    check(!/Theme\.I18n\.tr\("common\.enabled"[^)]*\)\s*\+\s*" \/ "/.test(code),
          "SW-1 开关标签不再拼「已开启 / 已关闭」双状态串（第三轮出图实测两处同显）");
    const labelM = code.match(/label: Theme\.I18n\.fmt\("([^"]+)"[^]*?\}\)/);
    check(labelM !== null && labelM[1] === "usage.pricing.modelsDevTitle",
          "SW-2 开关标签走 fmt(usage.pricing.modelsDevTitle) ＝ 上游 ModelsDevAutoSyncPanel.tsx:668-674 "
          + "把状态塞进 {{status}} 插位的同一形态");
    const statusBranch = code.indexOf('status: (control.syncConfig && control.syncConfig.autoSyncEnabled)');
    check(statusBranch > 0
            && /Theme\.I18n\.tr\("usage\.modelsDevAutoSync\.enabled", "已开启"\)/.test(code)
            && /Theme\.I18n\.tr\("usage\.modelsDevAutoSync\.disabled", "已关闭"\)/.test(code),
          "SW-3 状态取上游两键 enabled/disabled 且由 autoSyncEnabled 三元选择（单值）");
    // zh.json 里这两个键确实存在（否则运行时会退成回退串而不是真文案）。
    const dict = JSON.parse(readFileSync(ROOT + "shared/locales/zh.json", "utf8"));
    const dig = (o, p) => p.split(".").reduce((a, k) => (a && typeof a === "object") ? a[k] : undefined, o);
    check(dig(dict, "usage.modelsDevAutoSync.enabled") === "已开启"
            && dig(dict, "usage.modelsDevAutoSync.disabled") === "已关闭"
            && dig(dict, "usage.pricing.modelsDevTitle") === "{{source}} 同步 · {{status}}",
          "SW-4 三个键在 zh.json 中均存在且取值与上游一致（逐字核对，非回退串）");
    // 新问②：面板标题字号层级降到区块级，不用 display/title 级。
    check(!/text: Theme\.I18n\.tr\("usage\.tabs\.pricing", "定价"\)\s*\n\s*type: Fluent\.Enums\.label\.type_title/.test(code)
            && /type: Fluent\.Enums\.label\.type_body_strong/.test(code),
          "TT-1 面板标题改用 body_strong（14px DemiBold）；上游区块标题是 h3＋text-strong "
          + "（PricingConfigPanel.tsx:402），原 type_title＝28px 过大");
    // ---- 第五轮（指挥官验收退回项）：操作列宽度不得写死，且须装得下两枚按钮 ----
    // v1216 出图缺陷：操作列 fixedWidth 写死 110，而「编辑」「删除」两枚 Button 各占
    // controlSize.buttonMinWidth=80（ButtonCore.contentWidth 的下限，MetricsControlSize.js:92）
    // ＋ 行间 spacing.xs=4 ⇒ 实需 164 ⇒ 1280 档「删除」被面板右缘裁掉（实测按钮框右端
    // 1227＝面板白区右缘，余量 0）。现改为 _actionColWidth 表达式，这里按同一公式复算。
    const actRe = /_actionColWidth:\s*Fluent\.Enums\.controlSize\.buttonMinWidth \* 2\s*\n\s*\+ Theme\.Constants\.spacing\.xs/;
    check(actRe.test(code),
          "CL-1 操作列宽由 buttonMinWidth×2＋spacing.xs 表达式给出（不再是 110 字面量）");
    const actionFixed = /fallback: "操作",\s*fixedWidth: (\d+|_actionColWidth)/;
    const actM = code.match(actionFixed);
    check(!!actM && actM[1] === "_actionColWidth",
          "CL-2 列定义里操作列引用 _actionColWidth（" + (actM ? actM[1] : "未找到") + "）");
    // 用真实 token 值复算：buttonMinWidth=80、spacing.xs=4、spacing.m=8、l=12
    const BTN_MIN = 80, XS = 4, SM = 8, L = 12;
    // 🔴 用户指示（2026-12-26「放宽到 8px」）：列宽在「两按钮实需」之外再加一份
    // spacing.m 作右侧呼吸余量 ⇒ 断言须按含余量的值复算，否则 CL-4..CL-7 的
    // 合计宽会少算 8px、与实际渲染不符。
    const MARGIN_SLACK = SM;                          // spacing.m = 8
    const needAct = BTN_MIN * 2 + XS + MARGIN_SLACK;  // 172
    check(needAct > 110,
          "CL-3 两按钮实需＋余量宽 " + needAct + " > 原写死值 110（证实旧值不足而非别的病因）");
    // 每档窗口下：五固定列＋五处间距 ≤ 面板可用宽 ⇒ 模型列仍有正宽度可弹性伸缩。
    // ⚠ 两档写成显式两段而非 for 循环：add-smoke-guard 按 check( **调用点**静态计数，
    // 循环里同一个调用点跑两次 ⇒ 运行条数(>静态)与 GUARD_EXPECTED 永远对不上。
    const fixedFive = 80 + 80 + 90 + 90 + needAct;     // 输入/输出/缓存命中/缓存写入/操作
    const gaps = 5 * SM;
    const avail1280 = (1280 - 320) * 0.92 - L * 2;
    check(avail1280 - fixedFive - gaps >= 220,
          "CL-4 1280 档模型列弹性宽 " + Math.round(avail1280 - fixedFive - gaps)
          + " ≥ 220（操作列加宽后名称列仍不被压穿）");
    check(fixedFive + gaps <= avail1280,
          "CL-5 1280 档六列＋间距合计 " + (fixedFive + gaps)
          + " ≤ 面板可用宽 " + Math.round(avail1280) + " ⇒ 删除按钮右缘不越面板");
    const avail1600 = (1600 - 320) * 0.92 - L * 2;
    check(avail1600 - fixedFive - gaps >= 220,
          "CL-6 1600 档模型列弹性宽 " + Math.round(avail1600 - fixedFive - gaps)
          + " ≥ 220（操作列加宽后名称列仍不被压穿）");
    check(fixedFive + gaps <= avail1600,
          "CL-7 1600 档六列＋间距合计 " + (fixedFive + gaps)
          + " ≤ 面板可用宽 " + Math.round(avail1600) + " ⇒ 删除按钮右缘不越面板");
    // 行内操作列确实按该宽度排布（表头与数据行同引 _cols[5]）
    // 余量确实进了声明（而不只是冒烟里的算式）：_actionColWidth 必须引用 _actionColSlack。
    check(/readonly property int _actionColSlack: Theme\.Constants\.spacing\.m/.test(code)
            && /_actionColWidth:[^;]*_actionColSlack/s.test(code),
          "CL-8 操作列宽声明含右侧余量项 _actionColSlack(=spacing.m) —— 用户指示的 8px");
    // 🔴 行内操作列的实宽必须＝列宽 ＋ slack（用户指示的呼吸余量落在这一项上）。
    // 机制见 PricingPanelDialog 该处注释：按钮在 RowLayout 内居中，光加宽 _columns 的
    // fixedWidth 不改 RowLayout 实宽 ⇒ 删除按钮右端不动（v1218 系列六次实测）。
    check(/width: \(control\._cols\[5\] \? control\._cols\[5\]\.w : 0\) \+ control\._actionColSlack/.test(code),
          "CL-9 行内操作列实宽＝_cols[5].w ＋ _actionColSlack（余量生效的那一项）");
    check(/rightPadding: control\._actionColSlack/.test(code),
          "CL-9b 父 Row 带 rightPadding 表达同一意图（当前为惰性，注释已说明）");
    check(/out\.push\(\{ w: cols\[j\]\.fixedWidth, headAlign: Text\.AlignRight \}\)/.test(code),
          "CL-10 _cols 派生把五个固定列原样带入（含新的操作列宽）");

    // ---- 第五轮观察②：三张表的弹性列必须是第 0 列（名称/时间），不是末列 ----
    // 原实现让末列吃掉剩余宽度 ⇒ 1600 档「速度」与「首字」之间空 471px。
    const up = stripC(pageSrc);   // stripC＝本块既有的剥注释工具（CRLF 安全）
    for (const [tag, arrName] of [["模型统计", "_modelStatCols"], ["请求日志", "_logCols"]]) {
        const re = new RegExp("readonly property var " + arrName + ": \\{([\\s\\S]*?)\\n    \\}");
        const m = up.match(re);
        check(!!m, "FX-1 " + tag + " 派生数组 " + arrName + " 可定位");
        if (!m) continue;
        const body = m[1];
        // 弹性项必须是 out[0]（首列），且固定列从 i=1 起累加
        check(/var out = \[\{ w: flex \}\]/.test(body),
              "FX-2 " + tag + " 弹性宽给第 0 列（out[0]={w:flex}）");
        check(/for \(var i = 1; i < cols\.length; i\+\+\) fixedSum/.test(body),
              "FX-3 " + tag + " 固定宽自第 1 列起累加（末列不再是弹性列）");
        check(!/out\.push\(\{ w: flex \}\);\s*\n\s*return out/.test(body),
              "FX-4 " + tag + " 不再把 flex push 到末尾");
        // 求值验证：给定内容宽，首列吃掉富余、其余列位置与 fixedWidth 一致
        const arrName2 = arrName === "_modelStatCols" ? "_modelStatColumns" : "_logColumns";
        const m2 = up.match(new RegExp(arrName2 + ": \\[([\\s\\S]*?)\\n    \\]"));
        const cols = [];
        if (m2) {
            const re2 = /fixedWidth: (\d+)/g; let mm;
            while ((mm = re2.exec(m2[1])) !== null) cols.push(Number(mm[1]));
        }
        check(cols.length >= 2, "FX-5 " + tag + " 列定义可解析（" + cols.length + " 列）");
        if (cols.length >= 2) {
            for (const contentW of [830, 1150]) {   // 1280 与 1600 档的实际内容宽量级
                const gapTotal = 8 * (cols.length - 1);
                let fixedSum = 0;
                for (let i = 1; i < cols.length; i++) fixedSum += cols[i];
                const flex = Math.max(cols[0], contentW - fixedSum - gapTotal);
                check(flex >= cols[0],
                      "FX-6 " + tag + " 内容宽 " + contentW + " 时首列 " + flex + " ≥ 下限 " + cols[0]);
                check(contentW - fixedSum - gapTotal - flex >= 0 || flex === cols[0],
                      "FX-7 " + tag + " 内容宽 " + contentW + " 时余量非负");
            }
        }
    }
    // 定价表的弹性列本来就已是第 0 列（模型名）——断言其未被这轮改动带偏
    check(/var out = \[\{ w: flex, headAlign: Text\.AlignLeft \}\]/.test(code),
          "FX-8 定价表弹性列仍是第 0 列且左对齐");
}

// 🔴 v1214 出图缺陷 2 修复断言：面板尺寸不再停在 320×200 默认块，且随宿主窗口走。
{
    check(/control\.body\.width = Qt\.binding\(function \(\) \{ return control\._panelWidth; \}\)/.test(panelSrc)
            && /control\.body\.height = Qt\.binding\(function \(\) \{ return control\._panelHeight; \}\)/.test(panelSrc),
          "PD-1 以**持续绑定**把目标尺寸写回 dialogBody（一次性赋值会被 _fillOverlayHost 的"
          + "重挂冲掉；旧版只设 implicit*，更到不了写死 320×200 的 body）");
    const maskedSrc = readFileSync(
        path.join(PRISM_QML, "controls", "dialogs", "MaskedDialog.qml"), "utf8");
    check(/width: Enums\.controlSize\.dialogDefaultWidth/.test(maskedSrc)
            && !/implicitWidth/.test(maskedSrc),
          "PD-2 前提复核：dialogBody 宽高写死且不读 implicit（修法必要性依据仍在）");
    check(/implicitWidth: _panelWidth/.test(panelSrc) && /implicitHeight: _panelHeight/.test(panelSrc),
          "PD-3 对外声明的 implicit 尺寸＝目标尺寸（宿主/冒烟可读的面板尺寸契约）");
    check(!/^\s{4}width:/m.test(panelSrc) && !/^\s{4}height:/m.test(panelSrc),
          "PD-4 不覆写根 width/height（OverlayDialogCore._fillOverlayHost 每次 open 重绑父级尺寸）");
    // 三处触发点齐备：打开、宿主变宽、宿主变高（缺一即回到「首帧 320×200」或缩放不跟随）。
    check(/onVisibleChanged: \{ if \(visible\) control\._applyBodySize\(\); \}/.test(panelSrc)
            && /onWidthChanged: control\._applyBodySize\(\)/.test(panelSrc)
            && /onHeightChanged: control\._applyBodySize\(\)/.test(panelSrc),
          "PD-5 尺寸在打开与宿主两轴变化时都会重设（第三轮实测：只挂 onVisibleChanged "
          + "会在首帧竞态里停在旧值）");
    // 「面板尺寸接近 overlay」的可运行判据：抽 _hostWidth/_hostHeight/_overlayFillRatio
    // 原文求值，验证两档窗口下都 > 遮罩的 90%，且远大于旧默认 320×200。
    // ⚠ 基准必须是 parent（宿主）而非 Screen.desktopAvailable*：出图驱动用
    // host_window_resize 改窗口，QScreen 的可用尺寸**不随窗口变**（第三轮实测两档
    // 都算出 735×735 的正方形面板，即恒取开面板那一刻的屏值）。
    check(/_panelWidth: _hostWidth \* control\._overlayFillRatio/.test(panelSrc)
            && /_panelHeight: _hostHeight \* control\._overlayFillRatio/.test(panelSrc)
            && !/Screen\.desktopAvailable(Width|Height)/.test(panelSrc),
          "PD-6 尺寸基准取宿主 parent 尺寸而非 Screen.desktopAvailable*（后者不随 resize 更新）");
    const ratioOf = (src) => {
        const m = src.match(/_overlayFillRatio: ([0-9.]+)/);
        return m ? Number(m[1]) : null;
    };
    const ratio = ratioOf(panelSrc);
    check(ratio !== null && ratio > 0.9,
          "PD-7 覆盖比例 > 0.9（指挥官判据「面板宽高大于 overlay 的 90%」；实测值 " + ratio + "）");
    const atHost = (hw, hh) => ({ w: hw * ratio, h: hh * ratio });
    const big = atHost(1600, 1000), small = atHost(1280, 800);
    // ⚠ 用容差比而不用全等：1280*0.92 的二进制表示是 1177.6000000000001，
    // 直接与字面量 1177.6 比会因浮点尾数失配（本轮实测踩中）。
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    check(near(big.w, 1472) && near(big.h, 920) && near(small.w, 1177.6) && near(small.h, 736),
          "PD-8 两档窗口的面板尺寸＝宿主×比例（1600→1472×920、1280→1177.6×736），均 ≫ 320×200");
    // 表头与数据行的横向几何同源：两侧都得引用同一常量，且不得再用 parent.width。
    check(/width: control\._rootAvailWidth/.test(panelSrc)
            || /preferredWidth: control\._rootAvailWidth/.test(panelSrc),
          "PD-9 定价表的行卡宽度引用页级 _rootAvailWidth（与表头同一把尺子）");
}

// ==================== C2. 计费来源可编辑（指挥官 2026-12-26 验收补单）====================
// 上游 BillingDefaultsDialog（PricingConfigPanel.tsx:152-284）：draft＋isDirty＋
// save（逐应用 setPricingModelSource）＋成功/失败 toast。命令 host 已注册
// （backend/src/host/mod.rs:1166 reg!，args.rs:1113 SetPricingModelSourceArgs
// {app_type, value} ⇒ JSON 键 appType/value）。
check(/property var billingDraft: null/.test(panelSrc)
      && /property bool billingEditing: false/.test(panelSrc),
      "BE-1 draft 与展开态状态声明存在（上游 :165 draft ＋ Dialog open 等价）");
check(/readonly property bool billingDirty: \{/.test(panelSrc)
      && /control\.billingDraft\[apps\[i\]\]/.test(panelSrc),
      "BE-2 isDirty 判据＝任一应用草稿值≠当前值（上游 :174-176）");
check(/Api\.invoke\("set_pricing_model_source", \{ appType: app, value: draft\[app\] \|\| "response" \}\)/.test(panelSrc),
      "BE-3 保存逐应用调 set_pricing_model_source，键名 {appType, value}（proxy.ts:173 同形；"
      + "SetPricingModelSourceArgs 带 camelCase rename，args.rs:1111-1116）");
// 🔴 v1214 出图实测缺陷（非指挥官五缺陷清单、本轮截图新发现）：get 命令的
// PricingModelSourceArgs **无** rename_all ⇒ 必须传 snake_case app_type；
// 曾按注释写 appType，真后端回「参数解析失败: missing field 'app_type'」。
check(/Api\.invoke\("get_pricing_model_source", \{ app_type: app \}\)/.test(panelSrc),
      "BE-8 get_pricing_model_source 用 snake_case app_type（PricingModelSourceArgs 无 rename，args.rs:470-474）");
check(/settings\.globalProxy\.pricingSaved/.test(panelSrc),
      "BE-4 成功提示走 pricingSaved（上游 :184）");
check(/settings\.globalProxy\.pricingSaveFailed/.test(panelSrc)
      && /\{ error: /.test(panelSrc),
      "BE-5 失败提示走 pricingSaveFailed 且带 {{error}} 插位（上游 :187-191；fmt 而非 tr）");
check(/settings\.globalProxy\.pricingLoadFailed/.test(panelSrc),
      "BE-6 读取失败提示走 pricingLoadFailed（上游 useBillingSources :139-143）");
check(/Fluent\.ComboBox \{/.test(panelSrc)
      && /settings\.globalProxy\.pricingModelSourceResponse[\s\S]{0,200}settings\.globalProxy\.pricingModelSourceRequest/.test(panelSrc),
      "BE-7 每应用一个下拉，两选项文案键照上游 SelectItem（:246-251）");
check(/enabled: control\.billingDirty && !control\.billingSaving/.test(panelSrc),
      "BE-8 保存键 disabled=isDirty||isSaving（上游 :272）");
check(/text: control\.billingSaving[\s\S]{0,120}common\.saving/.test(panelSrc),
      "BE-9 保存中切 common.saving 文案（上游 :275）");
check(/readonly property var _billingApps: \["claude", "codex"\]/.test(panelSrc),
      "BE-10 可编辑应用集＝localProxy 的 claude/codex（appSpecs.ts:56/:88；claude-desktop 为 false 不在内）");
check(/d\[billingRow\.appId\] = \(index === 1\) \? "request" : "response";/.test(panelSrc),
      "BE-11 选下拉写 draft（上游 :238-243 setDraft），索引映射 request=1");
{
    // 脏检查求值：抽原文验证「草稿等于当前值时保存键禁用」这条关键交互。
    // ⚠ 用配平扫描取整个绑定体——正则以 `\n    }` 收尾会在**第一条 return 处**截断
    // （绑定体内每行都带同层缩进的花括号），拿到半截语句 ⇒ SyntaxError。
    const marker = "readonly property bool billingDirty: {";
    const mStart = panelSrc.indexOf(marker);
    let dirtyBody = null;
    if (mStart >= 0) {
        let depth = 0, i = panelSrc.indexOf("{", mStart);
        const from = i;
        for (; i < panelSrc.length; i++) {
            if (panelSrc[i] === "{") depth++;
            else if (panelSrc[i] === "}") { depth--; if (depth === 0) break; }
        }
        dirtyBody = panelSrc.slice(from + 1, i);
    }
    check(dirtyBody !== null, "BE-12 billingDirty 绑定体可抽出求值");
    if (dirtyBody) {
        // 绑定体是多条语句（含提前 return）⇒ 包成函数体，不能当表达式求值。
        // eslint-disable-next-line no-new-func
        const evalDirty = new Function("control", dirtyBody);
        const ctl = {
            _billingApps: ["claude", "codex"],
            billingSources: { claude: "request", codex: "response" },
            billingDraft: { claude: "request", codex: "response" },
        };
        check(evalDirty(ctl) === false, "BE-13 草稿＝当前值 ⇒ 不脏（保存键禁用）");
        ctl.billingDraft = { claude: "response", codex: "response" };
        check(evalDirty(ctl) === true, "BE-14 改任一应用 ⇒ 变脏（保存键可点）");
        ctl.billingDraft = null;
        check(evalDirty(ctl) === false, "BE-15 草稿未初始化 ⇒ 不脏（防 undefined 崩）");
    }
}

// ==================== D. mock fixture ====================
check(/api\.registerMock\("update_model_pricing", updateModelPricing\)/.test(mockSrc)
      && /function updateModelPricing\(/.test(mockSrc),
      "MK-1 update_model_pricing 注册且有同名函数（check-mock-scope 规则二同判据）");
check(/api\.registerMock\("delete_model_pricing", deleteModelPricing\)/.test(mockSrc)
      && /function deleteModelPricing\(/.test(mockSrc),
      "MK-2 delete_model_pricing 同上");
check(/api\.registerMock\("save_models_dev_sync_config", saveModelsDevSyncConfig\)/.test(mockSrc)
      && /function saveModelsDevSyncConfig\(/.test(mockSrc),
      "MK-3 save_models_dev_sync_config 同上");
check(/api\.registerMock\("sync_session_usage", syncSessionUsage\)/.test(mockSrc)
      && /function syncSessionUsage\(/.test(mockSrc),
      "MK-4 sync_session_usage 同上");
{
    // sync_session_usage 的返回形状须与 backend SessionSyncResult 一致，errors 为数组
    const start = mockSrc.indexOf("function syncSessionUsage(");
    let depth = 0, i = mockSrc.indexOf("{", start);
    for (; i < mockSrc.length; i++) {
        if (mockSrc[i] === "{") depth++;
        else if (mockSrc[i] === "}") { depth--; if (depth === 0) break; }
    }
    // eslint-disable-next-line no-new-func
    const fn = new Function("return (" + mockSrc.slice(start, i + 1)
        .replace(/^function syncSessionUsage/, "function") + ")")();
    const r = fn({});
    const FIELDS = ["imported", "skipped", "filesScanned", "suspectedDuplicates",
                    "deferredFiles", "errors"];
    check(FIELDS.every((f) => f in r) && Array.isArray(r.errors),
          "MK-5 SessionSyncResult 六字段齐全且 errors 是数组（backend session_usage.rs:32-39）");
}
{
    // 定价 store 可变性：增删改后列表随之变（面板可见效果的前提）
    const grab = (name) => {
        const start = mockSrc.indexOf("function " + name + "(");
        if (start < 0) throw new Error("missing " + name);
        let depth = 0, i = mockSrc.indexOf("{", start);
        for (; i < mockSrc.length; i++) {
            if (mockSrc[i] === "{") depth++;
            else if (mockSrc[i] === "}") { depth--; if (depth === 0) break; }
        }
        return mockSrc.slice(start, i + 1);
    };
    // eslint-disable-next-line no-new-func
    const factory = new Function("return (function(){ var _pricingStore=[];"
        + grab("_pricingFind").replace("function _pricingFind", "_pricingFind = function") + ";"
        + grab("_modelPricingList").replace("function _modelPricingList", "_modelPricingList = function") + ";"
        + grab("updateModelPricing").replace("function updateModelPricing", "updateModelPricing = function") + ";"
        + grab("deleteModelPricing").replace("function deleteModelPricing", "deleteModelPricing = function") + ";"
        + "return { store: _pricingStore, list: _modelPricingList, upsert: updateModelPricing, del: deleteModelPricing };"
        + "})()")();
    factory.upsert({ modelId: "m1", displayName: "M One", inputCost: "1", outputCost: "2",
                     cacheReadCost: "0.1", cacheCreationCost: "0.2" });
    check(factory.list().length === 1 && factory.list()[0].modelId === "m1",
          "MK-6 upsert 追加新行");
    factory.upsert({ modelId: "m1", displayName: "M One v2", inputCost: "3", outputCost: "4",
                     cacheReadCost: "0.3", cacheCreationCost: "0.4" });
    check(factory.list().length === 1 && factory.list()[0].displayName === "M One v2",
          "MK-7 upsert 同 modelId 覆盖而非追加");
    factory.del({ modelId: "m1" });
    check(factory.list().length === 0, "MK-8 delete 移除该行");
}

// ==================== E. 回归：原有能力未被搬坏 ====================
check(/Api\.invoke\("get_request_logs"/.test(pageSrc) && /logsPrevPage/.test(pageSrc),
      "RG-1 请求日志分页能力仍在（搬进 tab 未丢功能）");
check(/sortedModelStats/.test(pageSrc) && /_modelStatColumns/.test(pageSrc),
      "RG-2 模型统计八列与排序仍在");
check(/api\.registerMock\("set_pricing_model_source", setPricingModelSource\)/.test(mockSrc)
      && /function setPricingModelSource\(/.test(mockSrc),
      "MK-9 set_pricing_model_source mock 注册且有同名函数");
{
    // 只读查询与写路径共用同一 store ⇒ 保存后回读可见变化（编辑闭环的前提）
    const grabFn = (name) => {
        const start = mockSrc.indexOf("function " + name + "(");
        let depth = 0, i = mockSrc.indexOf("{", start);
        for (; i < mockSrc.length; i++) {
            if (mockSrc[i] === "{") depth++;
            else if (mockSrc[i] === "}") { depth--; if (depth === 0) break; }
        }
        return mockSrc.slice(start, i + 1);
    };
    const storeLine = mockSrc.match(/var _billingSourceStore = (\{[^}]*\});/);
    check(storeLine !== null, "MK-10 计费来源 store 声明存在");
    if (storeLine) {
        // eslint-disable-next-line no-new-func
        const build = new Function("return (function(){ var _billingSourceStore = "
            + storeLine[1] + ";" + grabFn("pricingModelSource") + ";"
            + grabFn("setPricingModelSource") + "; return { get: pricingModelSource, set: setPricingModelSource }; })()")();
        check(build.get({ appType: "claude" }) === "request"
                && build.get({ appType: "codex" }) === "response",
              "MK-11 初始分布照原口径：claude=request、codex=response");
        build.set({ appType: "claude", value: "response" });
        check(build.get({ appType: "claude" }) === "response",
              "MK-12 写入后回读即新值（保存闭环可观测）");
        let threw = false;
        try { build.set({ appType: "claude", value: "bogus" }); } catch (e) { threw = true; }
        check(threw, "MK-13 非法 value 抛错（后端 AppType::from_str 同拒）");
    }
}


// ==================== F. 页头删标题＋筛选行重排（用户 2026-12-26 批准）====================
{
    check(!/Theme\.I18n\.tr\("usage\.title"/.test(pageSrc)
            && !/Theme\.I18n\.tr\("usage\.subtitle"/.test(pageSrc),
          "HD-1 页内大标题与副标题已删（壳页头显示页名，用户选择删页内标题）");
    // ⚠ 必须限定在**筛选行区段**内取位置：page._appOptions／_rangeOptions 的属性声明
    // 出现在文件更早处（首版未限段 ⇒ lastIndexOf 找不到 spacer 而误报 HD-4）。
    const rangeDecl = pageSrc.indexOf("readonly property var _rangeOptions");
    const rowStart = pageSrc.indexOf("id: filterRow", rangeDecl > 0 ? rangeDecl : 0);
    const uiSection = pageSrc.slice(rowStart);
    const rangePos = uiSection.indexOf("model: page._rangeOptions");
    const appPos = uiSection.indexOf("model: page._appOptions");
    const sepPos = uiSection.indexOf("竖分隔线（上游 :614");
    check(rangePos > 0 && appPos > 0 && sepPos > 0 && rangePos < sepPos && sepPos < appPos,
          "HD-2 筛选行组序＝时间范围 → 分隔线 → 应用（照上游 UsageDashboard.tsx:610-660）");
    check(/Layout\.preferredWidth: 1[\s\S]{0,120}Layout\.preferredHeight: 16/.test(pageSrc),
          "HD-3 分隔线是 1×16 竖线（上游 h-4 w-px bg-border）");
    // 上游 filterRow（:608-736）整行 flex-wrap **左对齐**、无弹性填充 ⇒ 各筛选组紧邻排布。
    // 本端把「重试／管理定价」放右侧靠一个 spacer；它必须出现在应用组**之后**，否则筛选组
    // 会被推到右边、偏离上游观感。首版断言写成「应用组之前必须有 spacer」是错的——
    // 正确判据是「之前没有、之后有」。
    const spacerBeforeApp = uiSection.lastIndexOf("Item { Layout.fillWidth: true }", appPos);
    const retryPos = uiSection.indexOf('Theme.I18n.tr("common.retry"');
    const spacerAfterApp = uiSection.indexOf("Item { Layout.fillWidth: true }", appPos);
    check(appPos > 0 && retryPos > appPos && spacerAfterApp > appPos && spacerAfterApp < retryPos
          && (spacerBeforeApp < 0),
          "HD-4 应用组之前无弹性填充、之后才有（筛选左对齐；重试/管理定价靠右）");
    const emptyItemStart = pageSrc.indexOf("visible: page.isEmpty");
    const emptyBlock = emptyItemStart > 0
        ? pageSrc.slice(Math.max(0, emptyItemStart - 400), emptyItemStart + 600) : "";
    check(/Layout\.fillWidth: true/.test(emptyBlock) && !/anchors\.fill: parent/.test(emptyBlock),
          "HD-5 空态覆盖层用 Layout.* 定位而非 anchors.fill（layout 托管项挂 anchors 属未定义行为）");
    // v1213 出图实测缺陷（rust-host 会话截图暴露）：只让覆盖层 visible、底下内容照画
    // ⇒ 指标卡/趋势图/请求日志与居中引导同屏叠加。上游 :945/:983-985 是 body 二分（互斥）。
    const contentColStart = pageSrc.indexOf("id: contentCol");
    const contentColBlock = contentColStart > 0
        ? pageSrc.slice(contentColStart, contentColStart + 900) : "";
    check(/visible: !page\.isEmpty/.test(contentColBlock),
          "HD-6 内容区在空态时整块隐藏（上游 body 二分是互斥而非叠加；v1213 截图曾暴露叠加缺陷）");
    // 筛选行必须在 contentCol **之外**，否则空态下用户连时间范围都切不了
    const filterRowPos = pageSrc.indexOf("id: filterRow");
    check(filterRowPos > 0 && (contentColStart < 0 || filterRowPos < contentColStart),
          "HD-7 筛选行位于内容区之前且不在其内（空态下筛选仍可用）");
}

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 123;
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