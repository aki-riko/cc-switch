// 底栏弹回缺陷修复冒烟（指挥官 2026-12-25）。
// 复现对象：selectKey("apps"/"settings") 时 indexForKey 兜底返回 0，把 stack.currentIndex
// 写成 0；若原索引非 0 则触发 onCurrentIndexChanged，用 _model[0].key="app:claude"
// **覆盖刚写入的 currentKey** ⇒ 点底栏「应用」「设置」弹回 Claude 供应商页。
//
// 跑法：node tests/smoke/bottom-nav.mjs
// 做法：从 AppShell.qml 源码逐字抽出 _buildModel / indexForKey / selectKey /
//       onCurrentIndexChanged 四段（不手抄，避免与实现脱钩），在 node 里以最小
//       QML 语义桩（属性赋值触发 setter）执行。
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

const src = readFileSync(ROOT + "qml/shell/AppShell.qml", "utf8");
const lines = src.split("\n");

// --- 从源码按标记切片：取函数体原文 -----------------------------------------
// 结束标记可能是函数体的**最后一条语句**（如 `return -1`），故不能用它作截断点；
// 统一改成从签名起做花括号配平，保证拿到完整函数（含收尾 `}`）。
function braceBalanced(startIdx) {
    let depth = 0, seen = false;
    for (let i = startIdx; i < lines.length; ++i) {
        for (const ch of lines[i]) {
            if (ch === "{") { depth++; seen = true }
            else if (ch === "}") depth--;
        }
        if (seen && depth === 0) return lines.slice(startIdx, i + 1).join("\n");
    }
    throw new Error("花括号未配平：" + lines[startIdx]);
}
function sliceFn(signature) {
    const start = lines.findIndex((l) => l.includes(signature));
    if (start < 0) throw new Error("找不到签名：" + signature);
    return braceBalanced(start);
}
const fnBuildModel = sliceFn("function _buildModel()");
const fnIndexForKey = sliceFn("function indexForKey(key)");
const fnSelectKeyFull = sliceFn("function selectKey(key)");
// v1310 修复新增：selectKey/onCurrentIndexChanged 都会调 _broadcastAppSlot，
// 桩里必须一并抽出，否则 ReferenceError。
const fnBroadcast = sliceFn("function _broadcastAppSlot(key)");
// 2026-12-26 侧栏高亮跟随修复新增：selectKey 末尾会调 _syncNavHighlight，
// 桩里必须一并抽出，否则 ReferenceError（实测撞到）。
const fnSyncHighlight = sliceFn("function _syncNavHighlight(key)");
const fnBottomKeyMap = sliceFn("function _bottomPageKeyMap()");

const globalsModelSrc = (() => {
    const s = lines.findIndex((l) => l.includes("readonly property var _globalsModel"));
    const e = lines.findIndex((l, i) => i > s && /^    \]/.test(lines[i]));
    return lines.slice(s, e + 1).join("\n")
        .replace(/readonly property var _globalsModel:/, "var _globalsModel =")
        .replace(/Theme\.I18n\.nav\.(\w+)/g, '"nav.$1"')
        .replace(/iconPath\("(\w+)"\)/g, '"$1.svg"');
})();

const bottomItemsSrc = (() => {
    const s = lines.findIndex((l) => l.includes("readonly property var _bottomItems"));
    const e = lines.findIndex((l, i) => i > s && /^    \]/.test(lines[i]));
    return lines.slice(s, e + 1).join("\n")
        .replace(/readonly property var _bottomItems:/, "var _bottomItems =")
        .replace(/Theme\.I18n\.nav\.(\w+)/g, '"nav.$1"')
        .replace(/iconPath\("(\w+)"\)/g, '"$1.svg"');
})();

const onCIHSrc = (() => {
    const s = lines.findIndex((l) => l.trim() === "onCurrentIndexChanged: {");
    const e = lines.findIndex((l, i) => i > s && /^                \}$/.test(lines[i]));
    return lines.slice(s + 1, e).join("\n");
})();

for (const [name, text] of Object.entries({
    "_buildModel": fnBuildModel, "indexForKey": fnIndexForKey,
    "selectKey": fnSelectKeyFull, "onCurrentIndexChanged": onCIHSrc,
    "_globalsModel": globalsModelSrc, "_bottomItems": bottomItemsSrc,
})) check(text && text.length > 20, "已从源码抽取 " + name);

// --- 最小 QML 语义桩 -------------------------------------------------------
// 桩只实现一件事：给 stack.currentIndex 赋值且值变化时，同步执行 onCurrentIndexChanged
// 函数体——这正是 QML 里 currentIndex 通知 → handler 的顺序。
// 关键同构点：QML 中 `_model`/`_globalsModel`/`apps`/`currentKey`/`stack` 都是**根成员**，
// 而被抽出的函数体在根的**词法作用域**里裸引用它们 ⇒ 这里把它们做成同名局部变量、
// `stack` 做成普通局部对象（裸写 `currentKey = key` 才能命中同一份状态；若塞进对象再
// 裸引用会 ReferenceError）。这样片段仍是**源码原文**，不做 hand-transcribe。
const STUB_THEME = `const Theme = { I18n: { nav: { auth: "认证中心", usage: "用量统计",
        skills: "技能", plugins: "插件", prompts: "提示词", sessions: "会话" } },
    Groups: { apps: "appsGroup" },
    // AppEvents 单例桩：壳的 _broadcastAppSlot 会 emit("app-slot-changed")，
    // 桩只需记下调用供断言（v1310 app:* 槽位不重拉缺陷的修复点）。
    AppEvents: { emitted: [], emit: function (name, payload) { this.emitted.push([name, payload]); } } };
    // QML signal 在 JS 桩里没有对应物：_broadcastAppSlot 内的 appSlotChanged(key)
    // 是信号发射语句，这里补同名空函数吃掉它（真机由 QML 引擎解析）。
    // ⚠ 必须待在模板串**内部**——makeShell 用 new Function 造独立作用域，放在
    // 模块顶层的话体内不可见（实测 ReferenceError）。本段注释内也不得出反引号。
    function appSlotChanged(key) { void key; }
    // Qt 桩：selectKey 末尾用 Qt.callLater 把重同步推到事件循环末尾（真机语义），
    // 桩里同步执行即可——本冒烟只看导航后的索引/键一致性。
    const Qt = {
        callLater: function (fn) { fn() },
        resolvedUrl: function (u) { return u },
    };
    // 壳的新成员（修分叉缺陷时加入）：桩只需提供它调用的库内部量。
    function _resyncStackIfStale() {
        var idx = indexForKey(currentKey);
        if (idx < 0) return;
        if (stack._displayIndex !== idx) {
            stack._displayIndex = idx;
            stack.previousIndex = idx;
            stack._updateVisibility(idx);
            return;
        }
        if (!stack._isPageLoaded(idx)) return;
        stack.previousIndex = stack._displayIndex;
        stack._doAnimation(stack._displayIndex, idx);
        stack._displayIndex = idx;
    }
`

function makeShell(apps) {
    const body = `${STUB_THEME}
         function iconPath(name) { return "icons/" + name + ".svg" }
         ${globalsModelSrc}
         ${bottomItemsSrc}
         ${fnBuildModel}
         ${fnIndexForKey}
         ${fnBottomKeyMap.replace(/\bcontrol\./g, "")}
${fnSyncHighlight.replace(/\bcontrol\./g, "")}
         ${fnSelectKeyFull}
         ${fnBroadcast}
         // nav 桩：记录高亮回写调用（_syncNavHighlight 会调这两个方法）。
         const navCalls = [];
         const nav = {
             setCurrentItem: function (k) {
                 navCalls.push(["setCurrentItem", k]);
                 // 库会写 currentIndex（NavigationPanelCore.qml:196-199）⇒ 桩照做。
                 const at = _model.findIndex((r) => r.key === k);
                 if (at >= 0) nav._idx = at;
             },
             updateIndicatorForBottomItem: function (k) {
                 navCalls.push(["bottom", k]);
                 nav._currentKey = k;
             },
             _idx: -1,
             _bottomPageIndexMap: ({}),
             set currentIndex(v) { this._idx = v; },
             get currentIndex() { return this._idx; },
         };
         let currentKey = "";
         function oci(currentIndex) {
             // control＝QML 里的根对象别名；currentKey **必须可写**——
            // handler 的最后一句就是 control.currentKey = key，只给 getter
            // 会把回写静默丢弃（严格模式下本该抛错，但 new Function 体是非严格）。
            const control = {
                _model: _buildModel(),
                get currentKey() { return currentKey },
                set currentKey(v) { currentKey = v },
                // handler 体里写的是 control._broadcastAppSlot(key)——QML 里它是根
                // 成员，桩中同样挂到 control 上（否则 TypeError: not a function）。
                _broadcastAppSlot: function (k) { _broadcastAppSlot(k) },
            };
${onCIHSrc}
         }
         // _model 提升为局部变量：QML 里它是根成员、被上述函数裸引用（_model.length /
         // _model[i]），JS 侧同构做法就是同名局部量。AppShell.qml 中它是 property
         // 绑定（值变化时重算）；本冒烟只测路由逻辑，一次性求值足够。
         const _model = _buildModel();
         const stack = {
             _i: 0,
             _displayIndex: 0,
             previousIndex: 0,
             _isPageLoaded: function () { return true },
             _updateVisibility: function (i) { void i },
             _doAnimation: function (a, b) { void a; void b },
             get visible() { return currentKey.indexOf("app:") === 0 },
             get currentIndex() { return this._i },
             set currentIndex(v) {
                 if (v === this._i) return;   // 同值不发通知（QML 语义）
                 this._i = v;
                 oci(v);                      // ← 触发器体原文（control._model 同 QML）
             },
         };
         return {
             _model,
             get _globalsModel() { return _globalsModel },
             get _bottomItems() { return _bottomItems },
             get currentKey() { return currentKey },
             set currentKey(v) { currentKey = v },
             get stack() { return stack },
             indexForKey, selectKey,
             get navCalls() { return navCalls },
             // 模板串内定义的 Theme 常量（含 AppEvents.emitted）——回归断言要读它，
             // 而模块顶层拿不到 new Function 体内的绑定，故经返回值透出。
             get _theme() { return Theme },
         };`;
    const s = new Function("apps", "return (() => {" + body + "})()")(apps);
    return s;
}

const DIAG = [];

const APPS = [
    { appId: "claude", name: "Claude" },
    { appId: "codex", name: "Codex" },
    { appId: "gemini", name: "Gemini" },
];

// ==================== 1. 模型构成未变（侧栏分组依赖） ====================
{
    const s = makeShell(APPS);
    const keys = s._model.map((r) => r.key);
    check(keys.length === 10, "_model 共 10 项（3 app + 7 globals），未被本次改动动过");
    check(!keys.includes("apps") && !keys.includes("settings"),
          "_model 不含 apps/settings（_bottomItems 仍单独喂侧栏 bottomItems）");
    const grouped = s._model.filter((r) => "parent" in r);
    check(grouped.length === 3 && grouped.every((r) => r.key.indexOf("app:") === 0),
          "恰好 3 行带 parent（即「应用」分组的三个 app 槽位）——构成未受本批影响");
    check(s.indexForKey("mcp") === 3 && s.indexForKey("app:codex") === 1,
          "_model 内的键索引正常（mcp=3、app:codex=1）");
    check(s.indexForKey("apps") === -1 && s.indexForKey("settings") === -1,
          "indexForKey 对 apps/settings 返回 -1（修复点）");
    check(s.indexForKey("bogus-key") === -1, "indexForKey 对非法键返回 -1（不再兜底 0）");
}

// ==================== 2. 缺陷复现基线（旧行为会弹回） ====================
{
    // 【为什么这个缺陷不能只靠真机事后读键来发现】旧实现下 selectKey("apps") 的时序是
    //   ① currentKey="apps" → ② 写 currentIndex=0 → handler 把 currentKey 改回 "app:claude"。
    // **最终状态**与「从未点过」一致，宿主事后读 currentKey 看不出差别；只有 handler
    // 触发那一刻（currentIndex 由非 0 变 0）才留痕。故本段既做纯逻辑对照，也经桩里的
    // 真 handler 走一遍，两者都须坐实链条。
    const keys = ["app:claude", "app:codex", "app:gemini", "mcp", "skills",
                  "plugins", "prompts", "sessions", "auth", "usage"];
    const oldIndexForKey = (shell) => (k) => {         // 修复前的 indexForKey：兜底 0
        const model = shell._model || keys.map((x) => ({ key: x }));
        for (let i = 0; i < model.length; ++i)
            if (model[i].key === k) return i;
        return 0;
    };
    // (a) 纯逻辑对照：照抄旧实现两步，证明链条成立
    {
        const trace = [];
        let currentKey = "app:codex", curIdx = 1;      // 起手停在 app:codex
        const idxOf = oldIndexForKey({ _model: keys.map((x) => ({ key: x })) });
        for (const k of ["apps", "settings"]) {
            currentKey = k                             // ① selectKey 第一句
            const idx = idxOf(k)                       // 兜底 0
            if (idx !== curIdx) {                      // ② onCurrentIndexChanged
                const back = keys[idx]
                if (back !== currentKey) currentKey = back
                curIdx = idx
            }
            trace.push(k + "->" + currentKey)
        }
        check(trace.join(",") === "apps->app:claude,settings->settings",
              "旧实现：首次从非首槽位点底栏即弹回 app:claude；此后索引已是 0，"
              + "再点不再弹回（got " + trace.join(", ") + "）");
    }
    // (b) 同一链条经桩内真 handler 复演（手工执行旧实现的两步）
    {
        const s = makeShell(APPS);
        const oldIdx = oldIndexForKey(s);
        s.selectKey("app:codex");
        check(s.currentKey === "app:codex" && s.stack.currentIndex === 1,
              "前置：停在 app:codex（索引 1）");
        s.currentKey = "apps";
        s.stack.currentIndex = oldIdx("apps");          // = 0 ⇒ 索引变化 ⇒ handler 触发
        DIAG.push("2b after manual=" + s.currentKey + " idx=" + s.stack.currentIndex
            + " keys=" + JSON.stringify(s._model.map((r) => r.key)));
        check(s.currentKey === "app:claude",
              "经真 handler：旧实现选 apps 后 currentKey 被改回 app:claude");
        check(s.stack.visible === true,
              "旧实现下弹回后 stack 变可见（即 ui-verify 观察到的缺陷 B 一面）");
        s.currentKey = "settings";
        s.stack.currentIndex = oldIdx("settings");     // 已是 0 ⇒ 同值不通知
        check(s.currentKey === "settings",
              "第二次点底栏时索引已为 0 ⇒ 不发通知 ⇒ currentKey 留在 settings"
              + "（缺陷只在『从非首槽位出发』时出现，与指挥官描述一致）");
    }
}

// ==================== 3. 修复后：底栏两键不再被弹回 ====================
for (const bottom of ["apps", "settings"]) {
    const s = makeShell(APPS);
    s.selectKey("app:codex");
    check(s.currentKey === "app:codex", `[${bottom}] 前置：停在 app:codex`);
    s.selectKey(bottom);
    check(s.currentKey === bottom,
          `[${bottom}] 先选全局页再选底栏 ⇒ currentKey 停在 ${bottom}，未被改回`);
    check(s.stack.currentIndex === 1,
          `[${bottom}] stack 索引保持在 app:* 槽位未被改写（但 visible=false，见第 5 组）`);
}

// ==================== 4. 从任一全局页出发同样成立（逐键遍历） ====================
{
    const globalKeys = ["mcp", "skills", "plugins", "prompts", "sessions", "auth", "usage"];
    let bad = [];
    for (const from of globalKeys) {
        for (const to of ["apps", "settings"]) {
            const s = makeShell(APPS);
            s.selectKey(from);
            s.selectKey(to);
            if (s.currentKey !== to) bad.push(`${from}→${to}=${s.currentKey}`);
        }
    }
    check(bad.length === 0, "7 个全局页 × 2 个底栏键＝14 组合全部不被弹回" +
          (bad.length ? "，异常：" + bad.join(",") : ""));
}

// ==================== 5. app:* 与全局页互切仍正常（无回归） ====================
{
    const s = makeShell(APPS);
    s.selectKey("app:claude");
    check(s.currentKey === "app:claude" && s.stack.currentIndex === 0, "选 app:claude");
    s.selectKey("mcp");
    // v1205 裁定后：全局页不再推索引（stack 只承载 app:* 槽，隐藏期间写索引
    // 只会留下坏状态）。mcp 是全局页 ⇒ 索引停在 app:claude 的 0。
    check(s.currentKey === "mcp" && s.stack.currentIndex === 0,
          "app:* → mcp：currentKey 同步为 mcp、索引保持 0（新契约：全局页不写索引）");
    s.selectKey("app:gemini");
    check(s.currentKey === "app:gemini" && s.stack.currentIndex === 2,
          "mcp → app:gemini：currentKey 与索引同步（stack 显示）");
    check(s.stack.visible === true, "回到 app:* 后 stack.visible 恢复 true");
}

// ==================== 6. 启动首帧语义（Component.onCompleted 走的路径） ====================
{
    const s = makeShell(APPS);
    // AppShell.qml:411-416 / stack Component.onCompleted 都用 _model[0].key 兜底
    check(s._model[0].key === "app:claude", "_model[0].key 仍为 app:claude（H7 不变）");
    s.selectKey(s._model[0].key);
    check(s.currentKey === "app:claude" && s.stack.currentIndex === 0,
          "首帧默认选中 app:claude 行为不变");
}

// ==================== 7. apps 列表变化时索引随之（不硬编码） ====================
{
    const s = makeShell([{ appId: "claude", name: "Claude" }]);
    check(s.indexForKey("mcp") === 1, "只剩 1 个应用时 mcp 索引变为 1");
    const s2 = makeShell([]);
    check(s2.indexForKey("mcp") === 0, "无应用时 mcp 索引为 0");
}

// 诊断落盘走系统临时目录（迁移单第 6 条：不写进 tests/，也不依赖 _scratch 存在）。
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
writeFileSync(path.join(tmpdir(), "dbg-smoke-diag.txt"),
    DIAG.join("\n") + "\n", "utf8");
// ---- v1310 修复回归：app:* 槽位切换必须广播 app-slot-changed ----
// 缺陷：壳切 app:claude/codex/gemini 三槽时 ProvidersPage 的 currentApp 从不变化
// （全文件唯一写它的地方是页内 AppTabBar.onAppChanged），route-smoke 实测三槽
// backend 调用增量均为 0 ⇒ 页面一直显示 claude 的列表。修法：selectKey 与
// stack.onCurrentIndexChanged 都调 _broadcastAppSlot，经 Theme.AppEvents 发
// "app-slot-changed"，payload 为**裸 appId**（ProvidersPage.currentApp 值域）。
{
    const s = makeShell(APPS);
    s._theme.AppEvents.emitted.length = 0;
    s.selectKey("app:codex");
    const got = s._theme.AppEvents.emitted.filter((e) => e[0] === "app-slot-changed");
    check(got.length === 1 && got[0][1] === "codex",
          "①selectKey(\"app:codex\") ⇒ 恰好一次 app-slot-changed，payload 为裸 appId \"codex\"（got "
          + JSON.stringify(got) + "）");

    s._theme.AppEvents.emitted.length = 0;
    s.selectKey("apps");
    const globalHits = s._theme.AppEvents.emitted.filter((e) => e[0] === "app-slot-changed");
    check(globalHits.length === 0,
          "②全局页键（apps）不广播——只有 app:* 才带应用维度（got " + JSON.stringify(globalHits) + "）");

    s._theme.AppEvents.emitted.length = 0;
    s.selectKey("settings");
    check(s._theme.AppEvents.emitted.filter((e) => e[0] === "app-slot-changed").length === 0,
          "③settings 同样不广播");

    // ④同值再选不重复广播造成的多余拉取？壳侧照发（幂等由页面侧 currentApp===appId
    //    早退保证）——此处钉住「壳不去重」这一分工，防止将来两边都做去重导致漏发。
    s._theme.AppEvents.emitted.length = 0;
    s.selectKey("app:gemini");
    s.selectKey("app:gemini");
    check(s._theme.AppEvents.emitted.filter((e) => e[0] === "app-slot-changed").length === 2,
          "④壳侧不去重（连发两次），去重责任在页面侧——分工写死防两边都做");
}

console.log("==== bottom-nav(+appSlot): " + (fail ? fail + " FAIL" : "all pass") + " ====");






console.log(`\n==== smoke-bottom-nav: pass=${pass} fail=${fail} ====`);


//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。





// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 36;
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
