// 侧栏高亮跟随 currentKey 的回归冒烟（指挥官 2026-12-26 裁定）。
//
// 缺陷：库的高亮唯一来源是 NavigationBar.qml:133 的
//   selected: itemVisible && index === control.currentIndex
// 而那个 currentIndex 全库只有公开方法 setCurrentItem(key) 会写
// （NavigationPanelCore.qml:196-199）；点击路径也只发信号
// （NavigationBar.qml:136 → _onItemClicked → NavigationPanelCore.qml:315-329，
// 注释明写「上层 window 接收后改 window.currentIndex」）。本壳原先从不回写 ⇒
// 程序化导航（托盘跳转／AppsPage onAppRequested／navigatePage）一律不改高亮。
//
// 修法：selectKey 末尾调 _syncNavHighlight(key)——顶部项走 nav.setCurrentItem，
// 底部项走 nav.updateIndicatorForBottomItem（底部键不在 _keyMap 内，
// NavigationPanelCore.qml:206-208 只用 model 建映射）。
//
// 本冒烟把 AppShell.qml 里 selectKey／_syncNavHighlight 的**原文**抽出来跑，
// nav 用桩记录调用；另做静态核对确保没有直写 nav.currentIndex（裁定的要求）。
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

const lines = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8").split("\n");
function braceBalanced(startIdx) {
    let depth = 0, seen = false;
    for (let i = startIdx; i < lines.length; ++i) {
        for (const ch of lines[i]) { if (ch === "{") { depth++; seen = true } else if (ch === "}") depth--; }
        if (seen && depth === 0) return lines.slice(startIdx, i + 1).join("\n");
    }
    throw new Error("unbalanced at " + startIdx);
}
const sliceFn = (sig) => {
    const i = lines.findIndex((l) => l.includes(sig));
    if (i < 0) throw new Error("找不到 " + sig);
    return braceBalanced(i);
};
const fnSelectKey = sliceFn("function selectKey(key)");
const fnSyncHighlight = sliceFn("function _syncNavHighlight(key)");
// v1210 反方向修复新增：底部键需一并写 currentIndex 与底部映射。
const fnBottomKeyMap = sliceFn("function _bottomPageKeyMap()");
const fnIndexForKey = sliceFn("function indexForKey(key)");

check(fnSyncHighlight.includes("nav.setCurrentItem"),
      "① 顶部项走库的公开方法 setCurrentItem（裁定要求：不直写 nav.currentIndex）");
// ② 分路核对（v1210 更新）：顶部那条路走库的公开方法、不直写索引；
// 底部那条路**必须**直写——库没有可用入口（setCurrentItem 对底部键返 -1，
// resolveBottomPageIndex 依赖本壳不具备的两个前置量），理由见 AppShell 注释。
{
    const topBranch = fnSyncHighlight.slice(0, fnSyncHighlight.indexOf("for (var i = 0"));
    check(topBranch.includes("nav.setCurrentItem(key)")
          && !/nav\.currentIndex\s*=/.test(topBranch),
          "② 顶部那条路：走 setCurrentItem 且不直写 nav.currentIndex");
    const bottomBranch = fnSyncHighlight.slice(fnSyncHighlight.indexOf("for (var i = 0"));
    check(/nav\.currentIndex = /.test(bottomBranch),
          "②b 底部那条路：直写 nav.currentIndex（库无可用入口，见 AppShell 注释）");
}
check(fnSelectKey.includes("_syncNavHighlight(key)"),
      "③ selectKey 末尾确实调用了 _syncNavHighlight ⇒ 所有经 selectKey 的导航都会跟随");

// ---------- 运行期：三条程序化路径 + 底栏键 ----------
const APPS = [{ appId: "claude", name: "Claude" }, { appId: "codex", name: "Codex" },
              { appId: "gemini", name: "Gemini" }];
const MODEL_KEYS = ["app:claude", "app:codex", "app:gemini", "mcp", "skills",
                    "plugins", "prompts", "sessions", "auth", "usage"];
const BOTTOM_KEYS = ["apps", "settings"];

function makeShell() {
    const body = `
const apps = ${JSON.stringify(APPS)};
const Theme = { Constants: { sidebarExpandedWidth: 280, sidebarCompactWidth: 64 },
                I18n: { nav: { auth: "AUTH", usage: "USAGE", skills: "SKILLS",
                        plugins: "PLUGINS", prompts: "PROMPTS", sessions: "SESSIONS",
                        apps: "APPS", settings: "SETTINGS", appsGroup: "APPS_GROUP" } },
                Groups: { apps: "APPS_GROUP" },
                AppEvents: { emit: function () {} } };
function iconPath(n) { return n + ".svg" }
const _globalsModel = [
    { key: "mcp", text: "MCP" }, { key: "skills", text: "S" },
    { key: "plugins", text: "P" }, { key: "prompts", text: "PR" },
    { key: "sessions", text: "SE" }, { key: "auth", text: "A" },
    { key: "usage", text: "U" } ];
const _bottomItems = [ { key: "apps", text: "APPS" }, { key: "settings", text: "SET" } ];
// nav 桩 ＋ 调用记录。**两者都必须待在沙箱体内**：makeShell 用 new Function 造独立
// 作用域，模块顶层的常量在体内不可见；反过来，体外定义的 nav 桩也看不见体内的 calls
// （两次 ReferenceError 都是这么来的）。故整组一起放进来，再经返回值透出给断言。
const calls = [];
const nav = {
    // setCurrentItem 在库里会写 currentIndex（NavigationPanelCore.qml:196-199：
    // pageForKey 命中即 currentIndex = page）。桩要如实照做，否则顶部那条路
    // 的索引读数永远停在初值，第 7 组的「前进前置」与「回顶部」两条断言会误红。
    setCurrentItem: function (k) {
        calls.push(["setCurrentItem", k]);
        const keys = ["app:claude", "app:codex", "app:gemini", "mcp", "skills",
                      "plugins", "prompts", "sessions", "auth", "usage"];
        const at = keys.indexOf(k);
        if (at >= 0) nav._idx = at;
    },
    // 模拟库行为：updateIndicatorForBottomItem 内部会置 _currentKey = key
    // （NavigationPanelCore.qml:272）。桩照做，否则测不出"底部模式开关"的效果。
    updateIndicatorForBottomItem: function (k) {
        calls.push(["bottom", k]);
        nav._currentKey = k;
    },
    // 普通可写属性（真实对象同构：NavigationPanelCore.qml:61，无绑定）。
    _currentKey: "",
    // currentIndex 可读写：真实对象是普通可写属性（NavigationPanelCore.qml:15）。
    // v1210 反方向修复后壳**确实**会为底部键写它 ⇒ 桩必须如实承接，否则第 7 组
    // 全部读成 -1（前几轮正因桩未更新而整组 FAIL）。写入同时记一条 directIndex
    // 供「单次导航只写一次」那类计数断言复核。
    _idx: -1,
    _bottomPageIndexMap: ({}),
    set currentIndex(v) { this._idx = v; calls.push(["directIndex", v]); },
    get currentIndex() { return this._idx; },
};
${fnIndexForKey}
// indexForKey 读的是根对象的 _model（AppShell 里是 readonly property var _model）。
// 桩里给一个同名常量即可满足其裸引用；构成与真机一致（apps ＋ globals）。
const _model = apps.map((a) => ({ key: "app:" + a.appId, text: a.name }))
    .concat(_globalsModel);
${fnBottomKeyMap.replace(/\bcontrol\./g, "")}
${fnSyncHighlight.replace(/\bcontrol\./g, "")}
let currentKey = "";
function _broadcastAppSlot(k) { void k }
var stack = { set currentIndex(v) { void v }, get currentIndex() { return 0 } };
${fnSelectKey.replace(/\bcontrol\./g, "")}
return {
    nav, calls,
    selectKey,
    get key() { return currentKey },
    indexForKey,
};`;
    // eslint-disable-next-line no-new-func
    // 说明：body 里直接裸引用 `nav`，而 makeShell 的形参就叫 nav ⇒ new Function
    // 的参数即其绑定值。（此前试过在 body 里 replace("nav,", …) 注入别名，
    // 结果把 return 块里的 `nav, calls,` 也改坏了——那处是对象字面量的键值列表，
    // 不是声明语句。故改回最朴素的办法：形参同名。）
    // nav/calls 现在都在体内 ⇒ new Function 不再需要参数。
    return new Function("return (() => {" + body + "})()")();
}

// 注：上面的 body 里 nav 由参数注入；_syncNavHighlight 直接引用它。
{
    // ---- 路径 A：托盘跳转等程序化导航到全局页 ----
    const s = makeShell();
    s.selectKey("app:claude");
    check(s.calls.some((c) => c[0] === "setCurrentItem" && c[1] === "app:claude"),
          "④ 程序化导航到 app:claude ⇒ nav.setCurrentItem('app:claude') 被调用");
    s.calls.length = 0;
    s.selectKey("usage");
    check(s.calls.some((c) => c[0] === "setCurrentItem" && c[1] === "usage"),
          "⑤ 程序化导航到 usage ⇒ 高亮跟随（原先会停在旧项）");

    // ---- 路径 B：AppsPage 的 onAppRequested 等价形态（selectKey("app:"+appId)）----
    s.calls.length = 0;
    s.selectKey("app:gemini");
    check(s.key === "app:gemini"
          && s.calls.some((c) => c[0] === "setCurrentItem" && c[1] === "app:gemini"),
          "⑥ onAppRequested 等价路径（selectKey('app:' + appId)）⇒ currentKey 与高亮同时更新");

    // ---- 路径 C：navigatePage 等价形态（App.qml:49-51 就是转调 selectKey）----
    s.calls.length = 0;
    s.selectKey("mcp");
    check(s.key === "mcp" && s.calls.filter((c) => c[0] === "setCurrentItem").length === 1,
          "⑦ navigatePage 等价路径 ⇒ 恰好一次高亮回写，无重复");

    // ---- 底栏键 ----
    s.calls.length = 0;
    s.selectKey("apps");
    const bottomHit = s.calls.some((c) => c[0] === "bottom" && c[1] === "apps");
    check(bottomHit,
          "⑧ 底栏键 apps ⇒ 走 updateIndicatorForBottomItem（底部键不在 _keyMap 内，"
          + "setCurrentItem 对其返 -1，故必须有这条专用通道）");
    check(!s.calls.some((c) => c[0] === "setCurrentItem" && c[1] === "apps"),
          "⑨ 底栏键不再误走 setCurrentItem（那条对底部键无效）");

    // ---- 无循环：回写不得再发 itemClicked ----
    // 库侧证据是静态的（onCurrentIndexChanged 只发 currentItemChanged＋驱动动画，
    // NavigationPanelCore.qml:356-373，不回发 itemClicked）；此处验我方不制造循环。
    s.calls.length = 0;
    s.selectKey("app:codex");
    check(s.calls.filter((c) => c[0] === "setCurrentItem").length === 1,
          "⑩ 单次导航只有一次回写 ⇒ selectKey 与高亮之间无递归");
}

// ==================== 6. 🔴 顶部/底部两套选中状态互斥（v1209 看图补全）========
// 缺陷形态：底色与指示条各跟一套状态——指示条位置由 `_currentKey` 决定
// （NavigationPanelCore.qml:117-119/:282/:334-336：非空走底部路径）。从底部切到
// 顶部时若不清它，指示条就留在底部项上；反向同理。
{
    // ---- 方向一：settings（底部）→ app:codex（顶部）----
    const s1 = makeShell();
    s1.selectKey("settings");
    check(s1.nav._currentKey === "settings",
          "⑪ 进底部项 settings ⇒ _currentKey='settings'（库的底部通道内置该赋值）");
    s1.selectKey("app:codex");
    check(s1.nav._currentKey === "",
          "⑫ 再进顶部项 app:codex ⇒ _currentKey 被清空 ⇒ 指示条不再留在底部");
    check(s1.calls.some((c) => c[0] === "setCurrentItem" && c[1] === "app:codex"),
          "⑬ 顶部底色照旧由 setCurrentItem 驱动（清 _currentKey 不影响顶部那条路）");

    // ---- 方向二：auth（顶部）→ settings（底部）----
    const s2 = makeShell();
    s2.selectKey("auth");
    check(s2.nav._currentKey === "",
          "⑭ 进顶部项 auth ⇒ _currentKey 为空（顶部模式）");
    s2.selectKey("settings");
    check(s2.nav._currentKey === "settings",
          "⑮ 再进底部项 settings ⇒ _currentKey='settings'（底部模式恢复）");

    // ---- 反复横跳不得累积残留 ----
    const s3 = makeShell();
    for (const k of ["apps", "usage", "settings", "mcp", "skills", "app:claude"])
        s3.selectKey(k);
    check(s3.nav._currentKey === "",
          "⑯ 六次顶部/底部交替后仍为空（末项是 app:claude ⇒ 顶部模式，无残留）");

    // ---- 静态核对：清理语句确实在源码里，且写的是库的可写属性而非私有变量 ----
    const src = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(/nav\._currentKey = ""/.test(src),
          '⑰ AppShell 内确有 nav._currentKey 置空那句（进顶部键时清底部模式）');
    // ⑱ v1210 更新：不再是"全文件不直写"，而是**只有底部那条路直写**。
    // 顶部那条路仍走库的公开方法 setCurrentItem（第②条已核）。
    check((src.match(/nav\.currentIndex\s*=/g) || []).length === 1,
          "⑱ 全文只有一处写 nav.currentIndex，即底部键那条路（顶部仍走 setCurrentItem）");
}

// ==================== 7. 🔴 反方向补全：底部键导航后索引落到映射值 ==========
// v1210 看图：settings 页顶部「授权中心」底色还亮着、settings 自己没底色；
// rust-host 对照表显示 auth/settings/apps 三步 ni 都是 8 ⇒ 进底部键时索引从未变。
// 修法：按库的公式（NavigationPanelCore.qml:334-336 的 model.length + bottomIndex）
// 写 nav.currentIndex，并补 nav._bottomPageIndexMap（底部 selected 的判据比的是它，
// NavigationBar.qml:196-205；该映射在库内只由 NavigationWindowRouting.js:105-109
// 维护，本壳不经那条路径 ⇒ 必须自填，否则判据恒假）。
{
    const MODEL_N = 10;                       // 3 app + 7 globals
    const EXPECT_APPS = MODEL_N + 0;          // apps 在 _bottomItems[0]
    const EXPECT_SETTINGS = MODEL_N + 1;      // settings 在 _bottomItems[1]

    // ---- 方向一：auth（顶部，索引 8）→ settings（底部）----
    const s1 = makeShell();
    s1.selectKey("auth");
    check(s1.nav.currentIndex === 8,
          "⑲ 前置：auth 是顶部第 9 项（索引 8）");
    s1.selectKey("settings");
    check(s1.nav.currentIndex === EXPECT_SETTINGS,
          "⑳a auth → settings 后 currentIndex=" + s1.nav.currentIndex
          + "（应为 " + EXPECT_SETTINGS + " ＝ model.length+1）⇒ 顶部底色必熄");
    check(s1.nav.currentIndex !== 8,
          "⑳b 索引确已离开 auth 的 8（v1210 缺陷的直接判据）");
    check(s1.nav._bottomPageIndexMap && s1.nav._bottomPageIndexMap["settings"] === EXPECT_SETTINGS,
          "⑳c 底部映射已填且指向同一索引（selected 判据才可能命中）");
    check(s1.nav._currentKey === "settings",
          "⑳d 底部模式标记为 settings（指示条落在设置项上）");

    // ---- 方向二：auth → apps ----
    const s2 = makeShell();
    s2.selectKey("auth");
    s2.selectKey("apps");
    check(s2.nav.currentIndex === EXPECT_APPS,
          "㉑ auth → apps 后 currentIndex=" + s2.nav.currentIndex
          + "（应为 " + EXPECT_APPS + " ＝ model.length+0）");
    check(s2.nav._bottomPageIndexMap["apps"] === EXPECT_APPS
          && s2.nav._currentKey === "apps",
          "㉑b apps 的映射与底部模式标记一致");

    // ---- 无循环：单次进底部键只写一次索引 ----
    const s3 = makeShell();
    s3.selectKey("auth");
    s3.selectKey("settings");
    const writes = s3.calls.filter((c) => c[0] === "directIndex").length;
    check(writes === 1,
          "㉒ 单次进底部键只写一次 currentIndex（无递归／无重复写）：" + writes);

    // ---- 回到顶部后两套状态再次互斥 ----
    s3.selectKey("app:codex");
    check(s3.nav._currentKey === "" && s3.nav.currentIndex === 1,
          "㉓ 底部 → 顶部：_currentKey 清空且索引回到 app:codex 的 1");

    // ---- 静态核对：两个写入点都在源码里 ----
    const srcFile = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(srcFile.includes("nav.currentIndex = targetIndex"),
          "㉔ 源码含写 nav.currentIndex 那句（按 model.length＋下标 的公式）");
    check(srcFile.includes("nav._bottomPageIndexMap = _bottomPageKeyMap()"),
          "㉕ 源码含补写底部映射那句（否则判据永假）");
}

console.log(`\n==== smoke-nav-highlight: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 30;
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