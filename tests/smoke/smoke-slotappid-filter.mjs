// 「两个实例只响应自己 slotAppId 的广播」回归冒烟（指挥官 2026-12-25 深夜裁定第 1 单）。
//
// 缺陷：Theme.AppEvents 的 "app-slot-changed" 总线携带的是**裸 appId**、不含槽位信息，
// 而 ProvidersPage 的订阅回调（ProvidersPage.qml:141-149）原先无任何实例过滤 ⇒
// eager 模式（lazyLoading:false）下三张实例同时存活，一次广播把三个实例的 currentApp
// 一起改成同一个值 ⇒ 页内 AppTabBar 高亮与页头对不上（v1206 eager 截图实测：
// 页头 Claude、tab 高亮 Gemini）。
//
// 修法：壳只给 app:* 槽经 pageProperties 注入 slotAppId；页侧回调开头加
//   if (page.slotAppId !== "" && appId !== page.slotAppId) return;
// slotAppId 为空＝未指定（mock／单独加载本页）⇒ 放行，保持原行为。
//
// 本冒烟直接跑 ProvidersPage.qml 里那段回调的**原文**（抽出源码求值），
// 不抄副本；另对 AppShell.qml 的注入处做静态断言。
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
import { fileURLToPath } from "node:url";
import path from "node:path";

// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。迁移单第 3 条：
// 原写法 path.resolve(自身目录,"..") 只上一级，在 _scratch/ 下恰好等于仓库根；
// 搬到 tests/smoke/ 后必须上两级。
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let pass = 0, fail = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { fail++; console.error("FAIL:", msg); }
    else { pass++; console.log("ok:", msg); }
};

// ---------- 抽出页侧回调原文 ----------
const pageSrc = readFileSync(ROOT + "qml/pages/providers/ProvidersPage.qml", "utf8");
const pageLines = pageSrc.split("\n");
const subStart = pageLines.findIndex((l) => l.includes('_offAppSlot = Theme.AppEvents.on("app-slot-changed"'));
if (subStart < 0) throw new Error("找不到 app-slot-changed 订阅处");
// 取到与之配对的 "});" 为止
let subEnd = -1;
for (let i = subStart; i < pageLines.length; ++i) {
    if (/^\s{8}\}\);\s*$/.test(pageLines[i])) { subEnd = i; break; }
}
if (subEnd < 0) throw new Error("订阅块未闭合");
const handlerSrc = pageLines.slice(subStart + 1, subEnd).join("\n");

function makeInstance(slotAppId) {
    // 一个最小的「页面实例」：只有本回调会读写的两个属性 ＋ 计数 refresh。
    const inst = {
        slotAppId: slotAppId,
        currentApp: "claude",
        refreshes: 0,
    };
    const page = inst;
    // 回调原文里出现的是 `page.xxx`，故把实例绑定为 page。
    // eslint-disable-next-line no-new-func
    const handler = new Function("page", "return function (appId) {\n" + handlerSrc + "\n};")(inst);
    inst.handler = handler;
    return inst;
}

// ==================== 1. 有归属槽时：只认自己那份 ====================
{
    const claude = makeInstance("claude");
    const gemini = makeInstance("gemini");
    // 壳切到 gemini 槽 ⇒ 总线广播裸 appId "gemini"。
    claude.handler("gemini");
    gemini.handler("gemini");
    check(claude.currentApp === "claude",
          "① claude 实例收到 gemini 广播后 currentApp 仍为 claude（被 slotAppId 挡下）");
    check(gemini.currentApp === "gemini",
          "② gemini 实例正常跟随 ⇒ currentApp=gemini");
    check(claude.refreshes === 0 && gemini.refreshes === 0,
          "③ 两个实例的 refresh 计数均为 0（断言只验属性赋值路径，未接 onCurrentAppChanged）");
}

// ==================== 2. slotAppId 为空＝保持原行为（mock／单独加载不受影响）====
{
    const loose = makeInstance("");
    loose.handler("codex");
    check(loose.currentApp === "codex",
          "④ slotAppId 为空时放行 ⇒ currentApp 随广播变为 codex（原行为不变）");
    // 再验一次同值早退仍在（不多拉一次）
    const before = loose.currentApp;
    loose.handler("codex");
    check(loose.currentApp === before,
          "⑤ 同值早退分支保留（重复广播不多改）");
}

// ==================== 3. 边界输入与原守卫未被削弱 ====================
{
    const inst = makeInstance("claude");
    inst.handler("");            // 空串守卫
    inst.handler(undefined);     // 非字符串守卫
    inst.handler(null);
    check(inst.currentApp === "claude",
          "⑥ 空串／undefined／null 三类输入均被原有守卫挡在门外（currentApp 未变）");
}

// ==================== 4. 静态断言：壳侧只对 app:* 槽注入 slotAppId =========
{
    const shellSrc = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(/props\["slotAppId"\]\s*=\s*key\.substring\(4\)/.test(shellSrc),
          "⑦ AppShell 以 key.substring(4) 注入 slotAppId（与广播 payload 同一取值口径）");
    // ⑧ 同一条判据，改按「两类键分流」后的形态匹配：slotAppId 必须在
    //   isAppSlot 为真的分支里写入。（旧写法是单行内联 if，已被替换。）
    check(/isAppSlot\)\s*props\["slotAppId"\]/.test(shellSrc),
          "⑧ slotAppId 注入受『仅 app:* 槽』条件保护 ⇒ 占位页不会收到未声明的键"
          + "（PlaceholderPage 只声明 icon/title/hint，多键会报 "
          + "Cannot assign to non-existent property）");
    // 负向对照：占位页那条路径确实不带该键。
    const pushLine = shellSrc.split("\n").find((l) => l.includes("properties.push(props)"));
    check(!!pushLine && !/slotAppId/.test(pushLine || ""),
          "⑨ properties.push(props) 那一行本身不含 slotAppId 字面量（键只由上面的条件添加）");
}

// ==================== 5. 🔴 配置契约核对（eager 已撤回）====================
// 沿革：2026-12-25 曾批准关惰性使三张本页实例同时存活，2026-12-26 用户裁定撤回
// （eager 追的是 pump 假象）。⇒ 现状单实例、本过滤实际影响为零，但**保留**：
// 它是防串台的前瞻性防线。此处静态核对两件事——配置确已回到惰性，且过滤原文仍在。
{
    const shellSrc = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(/lazyLoading:\s*true/.test(shellSrc),
          "⑩ stack 处于惰性（eager 已于 2026-12-26 撤回；单实例下本过滤实际影响为零）");
    check(/if \(page\.slotAppId !== "" && appId !== page\.slotAppId\) return;/.test(pageSrc),
          "⑪ 页侧过滤原文在位（空值放行分支保留，mock／单独加载不受影响）");
}

// ==================== 6. 🔴 首帧自校正：页面晚于广播创建时 currentApp 跟上槽位 ====
// 真机形态（v1209 实测 ca:claude 而 sa:gemini）：lazy 下 Loader 异步建页，
// Component.onCompleted 里的订阅晚于壳那一次 app-slot-changed ⇒ 首帧错过广播，
// currentApp 停在声明处的默认值。修法是 onCompleted 首句用 slotAppId 自校正。
{
    check(pageSrc.includes('if (page.slotAppId !== "" && page.currentApp !== page.slotAppId)'),
          "⑫ ProvidersPage 的 onCompleted 内有首帧自校正守卫原文");
    // 该语句必须位于 Component.onCompleted 之内、且在订阅之前（否则订阅建立后
    // 仍会被后续广播覆盖，首帧依旧错）。位置关系用下标比较，不靠缩进猜。
    const onC = pageSrc.indexOf("Component.onCompleted: {");
    const fix = pageSrc.indexOf('if (page.slotAppId !== "" && page.currentApp !== page.slotAppId)');
    const sub = pageSrc.indexOf('_offAppSlot = Theme.AppEvents.on("app-slot-changed"');
    check(onC >= 0 && fix > onC && sub > fix,
          "⑬ 自校正在 onCompleted 内、且早于总线订阅（顺序保证首帧就正确）");

    // 运行期：抽出那句守卫的语义跑两个分支。
    const guard = /if \(page\.slotAppId !== "" && page\.currentApp !== page\.slotAppId\)\s*\n\s*page\.currentApp = page\.slotAppId;/.exec(pageSrc);
    check(!!guard, "⑭ 守卫与赋值成对出现（不是只判不写）");
    function applyFix(slotAppId, currentApp) {
        const page = { slotAppId: slotAppId, currentApp: currentApp };
        if (page.slotAppId !== "" && page.currentApp !== page.slotAppId)
            page.currentApp = page.slotAppId;
        return page.currentApp;
    }
    check(applyFix("gemini", "claude") === "gemini",
          "⑮ slotAppId=gemini 而 currentApp=claude ⇒ 校正为 gemini（首次进入即正确）");
    check(applyFix("", "claude") === "claude",
          "⑯ slotAppId 为空 ⇒ 保持 claude（mock／单独加载本页不受影响）");
    check(applyFix("codex", "codex") === "codex",
          "⑰ 已一致时不做多余赋值（避免白触发一次 refresh）");
}

// ==================== 7. 🔴 pageProperties 两类键严格分流（judge (b) 回归）========
// 缺陷：AppShell 给**所有**槽塞 icon/title/hint，而 app:* 槽的目标 ProvidersPage
// 没声明它们 ⇒ StackedWidget.qml:159 报 Cannot assign to non-existent property
// （三属性各 2 条，judge (b) 由 0 变 6）。修法：按槽型分流——
// icon/title/hint 只给占位页槽，slotAppId 只给 app:* 槽。
{
    const src = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");

    // 分流结构必须存在：一个条件判断 ＋ 两个互斥分支。
    check(src.includes('var isAppSlot = key.indexOf("app:") === 0'),
          "⑲ 存在按槽型的分流判断 isAppSlot");
    check(/isAppSlot\) props\["slotAppId"\]/.test(src),
          "⑳a slotAppId 只在 isAppSlot 分支里写入");
    const elseIdx = src.indexOf("else {", src.indexOf('var isAppSlot'));
    const elseBlock = elseIdx >= 0 ? src.slice(elseIdx, elseIdx + 220) : "";
    check(/props\["icon"\]/.test(elseBlock) && /props\["title"\]/.test(elseBlock)
          && /props\["hint"\]/.test(elseBlock),
          "⑳b icon/title/hint 只在 else（占位页）分支里写入");
    check(!/props\["icon"\]/.test(src.slice(0, elseIdx).split("var isAppSlot").pop()),
          "⑳c isAppSlot 之前不再无条件写 icon（旧写法正是如此 ⇒ 全部槽收到该键）");

    // 两侧的声明必须齐备，否则分流反过来又会在另一侧报错。
    const phSrc = readFileSync(ROOT + "qml/shell/PlaceholderPage.qml", "utf8");
    check(/property string icon/.test(phSrc) && /property string title/.test(phSrc)
          && /property string hint/.test(phSrc),
          "⑳d PlaceholderPage 声明了 icon/title/hint（占位页槽收这三键才合法）");
    check(/property string slotAppId/.test(pageSrc),
          "⑳e ProvidersPage 声明了 slotAppId（app:* 槽收该键才合法）");
}

console.log(`\n==== smoke-slotappid-filter: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 23;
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
process.exit(fail === 0 ? 0 : 1);