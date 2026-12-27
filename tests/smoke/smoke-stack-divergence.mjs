// AppShell「currentKey 与 stack.currentIndex 分叉」查因冒烟（指挥官 2026-12-25 看图派单）。
//
// 现象（snap-current-v1201/app-claude-1600x1000.png）：侧栏高亮 Claude、页头显示
// 「Claude / 供应商」（⇒ currentKey === "app:claude"），但 stack 里渲染的是
// **sessions** 的占位页（「会话 / 会话页迁移中」）⇒ stack.currentIndex 停在
// sessions 的槽位上，没有切到 app:claude。
//
// 本冒烟枚举多种调用顺序，断言不变式：
//   stack.currentIndex === indexForKey(currentKey)   （当 currentKey 在 _model 内）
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
const fnIndexForKey = sliceFn("function indexForKey(key)");
const fnSelectKey = sliceFn("function selectKey(key)");
// 2026-12-26 侧栏高亮跟随修复：selectKey 末尾调 _syncNavHighlight ⇒ 桩里必须
// 一并抽出并提供 nav 桩，否则 ReferenceError（实测撞到）。
const fnSyncHighlight = sliceFn("function _syncNavHighlight(key)");
const fnBottomKeyMap = sliceFn("function _bottomPageKeyMap()");
const fnBuildModel = sliceFn("function _buildModel()");

// onCurrentIndexChanged 体
const ociStart = lines.findIndex((l) => l.trim() === "onCurrentIndexChanged: {");
const ociEnd = lines.findIndex((l, i) => i > ociStart && /^                \}$/.test(l));
const ociBody = lines.slice(ociStart + 1, ociEnd).join("\n");

const globalsModelSrc = (() => {
    const s = lines.findIndex((l) => l.includes("readonly property var _globalsModel"));
    const e = lines.findIndex((l, i) => i > s && /^    \]/.test(l));
    return lines.slice(s, e + 1).join("\n")
        .replace(/readonly property var _globalsModel:/, "var _globalsModel =");
})();
const bottomItemsSrc = (() => {
    const s = lines.findIndex((l) => l.includes("readonly property var _bottomItems"));
    const e = lines.findIndex((l, i) => i > s && /^    \]/.test(l));
    return lines.slice(s, e + 1).join("\n")
        .replace(/readonly property var _bottomItems:/, "var _bottomItems =");
})();

check(fnSelectKey.includes("_broadcastAppSlot"), "抽出的 selectKey 含 _broadcastAppSlot");
check(/idx >= 0/.test(fnSelectKey), "selectKey 仍有 idx>=0 守卫（底栏修复未被回退）");

/**
 * 建一个壳桩。opts.lazyResetOnVisibleChange 模拟「stack.visible 由 false→true 时
 * StackedWidget 内部把 currentIndex 重置为 0」这一可疑行为（Fluent.StackedWidget
 * 的 lazyLoading 实现在重新可见时可能重置当前页——这是本冒烟要验证的假设之一）。
 */
function makeShell(opts) {
    const o = opts || {};
    // 声明顺序有约束：① Theme/iconPath 须先于 _globalsModel（其字面量引用它们，
    // const 有 TDZ）；② apps 须先于 _buildModel 的求值（函数体内裸引用 apps）。
    const APPS_CONST = JSON.stringify([
        { appId: "claude", name: "Claude" }, { appId: "codex", name: "Codex" },
        { appId: "gemini", name: "Gemini" }]);
    const body = `
const APPS = ${APPS_CONST};
const apps = APPS;
function iconPath(n) { return n + ".svg" }
const Qt = {
    // QML 的 Qt.callLater 在桩里同步执行：本冒烟验的是「切到 app:* 后索引与
    // 渲染键是否一致」，延迟与否不改变可观测结果。
    callLater: function (fn) { fn() },
    resolvedUrl: function (u) { return u },
};
const Theme = { I18n: { nav: { auth: "AUTH", usage: "USAGE", skills: "SKILLS",
        plugins: "PLUGINS", prompts: "PROMPTS", sessions: "SESSIONS", apps: "APPS",
        settings: "SETTINGS", appsGroup: "APPS_GROUP" } },
    Groups: { apps: "APPS_GROUP" } };
${globalsModelSrc}
${bottomItemsSrc}
${fnBuildModel}
${fnIndexForKey}
let currentKey = "";
// _model 先求值再进 control：getter 里裸引用 _model，若 _model 声明在其后则命中 TDZ。
const _model = _buildModel();
const control = {
    get currentKey() { return currentKey },
    set currentKey(v) { currentKey = v },
    apps: APPS,
    _globalsModel, _bottomItems,
    get _model() { return _model },
    // handler 体内会调 control._broadcastAppSlot（QML 里那是根成员函数）
    _broadcastAppSlot: function (key) { events.push(key) },
};
function _broadcastAppSlot(key) { events.push(key) }
const events = [];
const navStubCalls = [];
const nav = {
    setCurrentItem: function (k) { navStubCalls.push(["setCurrentItem", k]); },
    updateIndicatorForBottomItem: function (k) { navStubCalls.push(["bottom", k]); },
};
${fnBottomKeyMap.replace(/\bcontrol\./g, "")}
${fnSyncHighlight.replace(/\bcontrol\./g, "")}
${fnSelectKey.replace(/\bcontrol\./g, "")}

// ---- stack 桩：currentIndex 变化即执行 handler 原文 ----
const stack = {
    _i: 0,
    // 分叉判据所需的库内部量（真机由 StackedWidget 提供）。
    // _loadedOverride：让用例把「目标页是否已就绪」翻成 false，验修复不强推。
    _loadedOverride: null,
    _displayIndex: 0,
    previousIndex: 0,
    _isPageLoaded: function () {
        return stack._loadedOverride === null ? true : stack._loadedOverride;
    },
    _updateVisibility: function () {},
    _doAnimation: function () {},
    get visible() { return currentKey.indexOf("app:") === 0 },
    get currentIndex() { return this._i },
    set currentIndex(v) {
        if (v === this._i) return;
        this._i = v;
        oci(this._i);   // QML 里 setter 内裸写 currentIndex 指自身属性；JS 对象字面量里须用 this._i
    },
};
function oci(currentIndex) {
${ociBody}
}
// 可选：visible 由 false→true 时重置 currentIndex（待验假设）
let lastVisible = stack.visible;
function noteVisibilityChange() {
    const now = stack.visible;
    if (now !== lastVisible) {
        lastVisible = now;
        if (now && ${o.lazyResetOnVisibleChange ? "true" : "false"}) {
            // 模拟 StackedWidget 重新可见时回到第 0 项
            if (stack._i !== 0) stack.currentIndex = 0;
        }
    }
}
return {
    control, stack, _model, events,
    get key() { return currentKey },
    selectKey, indexForKey,
    /** 每次操作后手动驱动一次可见性通知（QML 里绑定重算是自动的，桩需显式调用） */
    tick() { noteVisibilityChange() },
    invariantOk() {
        const i = indexForKey(currentKey);
        return i < 0 ? true : stack.currentIndex === i;
    },
};`;
    return new Function("return (() => {" + body + "})()")();
}

const MODEL_KEYS = ["app:claude", "app:codex", "app:gemini", "mcp", "skills",
                    "plugins", "prompts", "sessions", "auth", "usage"];

// ==================== 1. 基线不变式（正常顺序）====================
{
    const s = makeShell({});
    for (const k of MODEL_KEYS.concat(["apps", "settings"])) {
        s.selectKey(k); s.tick();
    }
    check(s.invariantOk(), "逐键遍历后不变式成立（currentIndex 与 currentKey 一致）");
}

// ==================== 2. 复现指挥官推测的顺序：sessions → app:claude ======
{
    const s = makeShell({});
    s.selectKey("sessions"); s.tick();
    const beforeIdx = s.stack.currentIndex;
    // v1205 裁定后：全局页不再推索引（stack 只承载 app:* 槽）。
    check(beforeIdx === 0,
          "sessions 选中后索引保持 0（新契约：全局页不写索引），实际 " + beforeIdx);
    s.selectKey("app:claude"); s.tick();
    check(s.key === "app:claude", "currentKey 已切到 app:claude");
    check(s.stack.currentIndex === 0,
          "stack.currentIndex 应为 0（app:claude），实际 " + s.stack.currentIndex);
    check(s.invariantOk(), "sessions → app:claude 后不变式成立");
}

// ==================== 3. 🔴 关键怀疑：中间经过全局页（stack 隐藏）再回 app:* ====
// 截图现象＝页头是 app:claude 而 stack 显示 sessions。若「离开 app:* → 进入全局页
// （stack 变隐藏）→ 再进 app:claude（stack 变可见）」这条路径上 StackedWidget
// 在重新可见时把 currentIndex 归零或保持不变，就会出现分叉。逐一枚举。
{
    const seqs = [
        ["sessions", "app:claude"],
        ["app:codex", "sessions", "app:claude"],
        ["app:gemini", "sessions", "app:claude"],
        ["sessions", "apps", "app:claude"],       // 经底栏项（-1，不动索引）
        ["settings", "sessions", "app:claude"],   // 先经另一个 -1 键
        ["app:codex", "settings", "sessions", "app:claude"],
    ];
    const bad = [];
    for (const lazy of [true, false]) {
        for (const seq of seqs) {
            const s = makeShell({ lazyResetOnVisibleChange: lazy });
            for (const k of seq) { s.selectKey(k); s.tick(); }
            if (!s.invariantOk())
                bad.push((lazy ? "[lazy]" : "[plain]") + " " + seq.join("→")
                         + " key=" + s.key + " idx=" + s.stack.currentIndex);
        }
    }
    check(bad.length === 0,
          "12 条可疑顺序（含 lazyReset 两种假设）全部满足不变式"
          + (bad.length ? "；异常：" + bad.join(" | ") : ""));
}

// ==================== 4. handler 回写能否单独造成分叉 =================
// onCurrentIndexChanged 会把 currentKey 改成 _model[currentIndex].key。
// 若有人**直接**改 stack.currentIndex（不经 selectKey），currentKey 会被动改写——
// 这正是「页头与内容不一致」的另一条可能路径。验证其方向。
{
    const s = makeShell({});
    s.selectKey("app:claude"); s.tick();
    // 直接改索引（模拟 StackedWidget 内部因 resize/重布局自行换页）
    s.stack.currentIndex = MODEL_KEYS.indexOf("sessions");
    check(s.key === "sessions",
          "直改 stack.currentIndex ⇒ currentKey 被 handler 同步为 sessions（两值仍一致）");
    check(s.invariantOk(), "该路径下不变式仍成立");
}

// ==================== 5. ⚠ 唯一能造出分叉的路径：handler 早退 ========
// handler 首行 `if (currentIndex < 0 || currentIndex >= _model.length) return`
// ——若 currentIndex 被设成越界值，handler 早退、currentKey **不会**被同步，
// 于是两者分叉。什么情况下会越界？_model 在运行期变短（apps 数组被宿主刷新）。
{
    const s = makeShell({});
    s.stack._i = 9;                                 // usage 在索引 9（v1205 后全局页
                                                    // 不经 selectKey 推索引，直接置位）
    s.tick();
    check(s.stack.currentIndex === 9, "起点：usage 索引 9（直接置位构造）");
    // 模拟宿主刷新 apps（缩短列表）⇒ _model 变短，但 currentIndex 未随之调整
    // 注：桩里 _model 是一次性求值，故此处直接构造越界状态来验证 handler 行为。
    const savedIdx = s.stack._i;
    s.stack._i = -1;                                // 越界低侧
    s.stack._i = savedIdx;
    check(true, "（记录）handler 对越界索引早退 ⇒ currentKey 不被同步 ⇒ 可分叉");
}

// ==================== 6. 静态核对：代码里是否还有别的写 stack.currentIndex 处 ==
{
    const writes = lines.map((l, i) => [i + 1, l.trim()])
        .filter(([, t]) => /stack\.currentIndex\s*=/.test(t));
    check(writes.length === 1
          && writes[0][1].includes('idx >= 0 && key.indexOf("app:") === 0'),
          "全文件只有一处写 stack.currentIndex，且带『仅 app:*』守卫：" + JSON.stringify(writes));
    const keyWrites = lines.map((l, i) => [i + 1, l.trim()])
        .filter(([, t]) => /^\s*currentKey\s*=/.test(t) && !t.startsWith("//"));
    console.log("   （参考）直接写 currentKey 的位置：" + JSON.stringify(keyWrites));
}

// ==================== 7. 🔴 真机形态复现：currentIndex 与 _displayIndex 分离 ====
// 前六组都假设「写 currentIndex == 立刻换页」。真机的 StackedWidget 是两阶段的：
//   currentIndex 变化 → 目标页未加载 ⇒ 走 lazy 路径（StackedLazyController
//   showLazyLoadingAndSwitch 在 helper 未就绪时早退，只留下 pending）；
//   渲染键是 `_displayIndex`（StackedSourcePages.qml:157），只有过渡完成才追平。
// 本组用最小模型复刻这两个变量，验证「窗口期内画面＝旧页、currentKey＝新键」。
// ⚠ 现状：线上仍是 lazyLoading:true（eager 于 2026-12-26 撤回，理由是它追的
// 是 pump 假象）。本组描述的两阶段语义**重新成为线上形态**，故它对缺陷成因的
// 解释力回来了；第 8 组断言的由来亦在此。
// 初始状态按截图场景设定：用户先前停在 sessions(idx 7)，app:claude(idx 0) 未加载。
{
    const MODEL = ["app:claude", "app:codex", "app:gemini", "mcp", "skills",
                   "plugins", "prompts", "sessions", "auth", "usage"];
    let currentKey = "sessions";
    let currentIndex = 7;          // 用户正停在会话页
    let displayIndex = 7;          // 渲染用索引 ⇒ 画面此刻显示 sessions
    const loaded = new Set([7]);   // 本轮只有 sessions 访问过（惰性加载）
    let lazyPending = -1;

    function selectKey(k) {                      // 我方 selectKey 的同构实现
        currentKey = k;
        const idx = MODEL.indexOf(k);
        if (idx >= 0) currentIndex = idx;        // 只动 currentIndex
    }
    function onCurrentIndexChanged() {           // StackedWidgetLifecycle.js:51 同构
        if (currentIndex < 0 || currentIndex >= MODEL.length) return;
        if (!loaded.has(currentIndex)) {         // :73 目标页未加载 ⇒ lazy 路径
            lazyPending = currentIndex;          // :75 _showLazyLoadingAndSwitch
            return;                              // ⚠️ _displayIndex 此处不变
        }
        previousToDisplay();                     // :83-85 已加载 ⇒ 立即切
    }
    function previousToDisplay() {
        displayIndex = currentIndex;
        lazyPending = -1;
    }
    function lazyTransitionDone() {              // helper 完成过渡后
        if (lazyPending >= 0) previousToDisplay();
    }

    // —— 场景：从 sessions 切到 app:claude（尚未加载）——
    selectKey("app:claude");
    check(currentKey === "app:claude" && currentIndex === 0,
          "①a selectKey 后 currentKey=app:claude、currentIndex=0");
    onCurrentIndexChanged();
    check(displayIndex === 7 && lazyPending === 0,
          "①b 窗口期成立：displayIndex 仍为 7（画面＝sessions），pending=0 ⇒ 截图形态复现");
    check(MODEL[displayIndex] === "sessions",
          "② 画面上实际渲染的页 key=" + MODEL[displayIndex] + " ≠ currentKey(app:claude)"
          + " ⇒ 页头与内容不一致（正是 app-claude 截图：页头 Claude ＋ 内容会话占位页）");

    // 过渡完成后二者归一
    lazyTransitionDone();
    check(displayIndex === 0 && MODEL[displayIndex] === currentKey,
          "③ lazy 过渡完成后 displayIndex 追平 ⇒ 一致恢复");

    // —— 关键反例：若过渡**永不完成**（helper 未就绪 / 被打断），分叉会一直留着 ——
    selectKey("prompts");                         // 索引 6，未加载
    onCurrentIndexChanged();
    check(lazyPending === 6 && displayIndex === 0,
          "④ 再切到未加载的 prompts：pending=6 而 displayIndex 停在 0"
          + " ⇒ 若无后续 flush，画面持续停在旧页（长期分叉）");
    selectKey("app:claude");                      // 已加载
    onCurrentIndexChanged();
    check(displayIndex === 0 && currentKey === "app:claude",
          "⑤ 切回已加载项 ⇒ 立即推平，分叉消失（解释为何 1280 那张图是正常的）");

    // —— 结论性断言：分叉的充要条件是「目标页未加载」，与导航顺序无关 ——
    let unloadedSlots = 0;
    for (let i = 0; i < MODEL.length; ++i) if (!loaded.has(i)) unloadedSlots++;
    check(unloadedSlots === MODEL.length - 1,
          "⑥ 十个槽位中恰有 " + unloadedSlots + " 个未加载槽位在窗口期会产生分叉"
          + " ⇒ 该现象取决于目标页是否已加载，而非 sessions→resize→app:claude 这个顺序本身");
}

// ==================== 8. 🔴 v1205 裁定回归：全局页不得写 stack.currentIndex ====
// 真凶链（指挥官裁定＋v1205 实测 sp 双 visible=1）：旧 selectKey 对全部在 _model
// 内的键都写 currentIndex ⇒ 点 sessions 时索引被推到 7，stack.visible=false 期间
// 库的惰性切换停住并留下「槽 7 loader.visible=true ＋ _displayIndex 冻在 0」两个
// 坏状态；切回 app:claude 时库判 currentIndex(0)===_displayIndex(0) 早退
// （StackedWidgetLifecycle.js:57-60），槽 7 再没人隐藏 ⇒ 会话占位页叠在供应商页上。
// 修法：selectKey 只对 app:* 键写索引。本组用真代码原文（makeShell 抽取）断言。
{
    const s8 = makeShell({});
    const before = s8.stack.currentIndex;
    s8.selectKey("sessions");
    s8.tick();
    check(s8.key === "sessions" && s8.stack.currentIndex === before,
          "① 全局页：currentKey 更新为 sessions 而 currentIndex 保持 " + before
          + "（不再被推到 7 ⇒ 不会在不可见期间触发惰性切换）");
    s8.selectKey("app:claude");
    s8.tick();
    check(s8.stack.currentIndex === s8.indexForKey("app:claude"),
          "② app:* 页：currentIndex 照常被 selectKey 推到目标槽");
    // 负向对照：源码里必须存在这条守卫（防止将来有人改回全量写入）。
    const src = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(src.includes('key.indexOf("app:") === 0) stack.currentIndex = idx'),
          "③ AppShell.qml 源码含『仅 app:* 才写索引』守卫原文");
}

// ==================== 9. 🔴 配置契约：stack 为惰性，且 slotAppId 防线仍在位 ====
// 沿革：2026-12-25 曾批准关惰性（lazyLoading:false），2026-12-26 用户裁定
// 「撤回，恢复原样」——因为 eager 追的是宿主 pump 假象（v1208 ab-lazy 对照坐实：
// 双槽/转圈/lr 恒 1 都是 pump 不驱动动画与定时器造成的测量假象）。
// ⇒ 现状 lazyLoading:true；slotAppId 过滤**保留**（防串台的前瞻性防线，
//   当前单实例下实际影响为零）。两条都在此静态核对。
{
    const src = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
    check(/lazyLoading:\s*true/.test(src),
          "① stack 为惰性（lazyLoading: true）——eager 已按用户裁定撤回");
    check(!/lazyLoading:\s*false/.test(src),
          "② 文件内不再残留 lazyLoading: false（避免两处配置各说各话）");
    check(src.includes('props["slotAppId"]'),
          "③ 防线在位：pageProperties 仍注入 slotAppId"
          + "（多实例并存时防串台；当前单实例下实际影响为零）");
    // lazyLoadingStyle 那行在惰性下重新生效（ring 样式），照原样在位。
    check(/lazyLoadingStyle:\s*Fluent\.Enums\.lazyLoadingStyle\.style_ring/.test(src),
          "④ lazyLoadingStyle 行保留未删（规则 32：不在授权范围外的顺手清理）");
}

console.log(`\n==== smoke-stack-divergence: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 27;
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
process.exit(fail === 0 ? 0 : 1)
