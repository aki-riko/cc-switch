// sync_current_providers_live 尾随同步冒烟（指挥官 2026-12-25 附加小项）。
// 覆盖两条上游调用路径的去重与失败处理差异：
//   ① 插件开关路径 —— apply_claude_plugin_config 之后必调一次，失败 toast；
//   ② 目录变更路径 —— 仅当插件路径**没做过**且 syncsLive 应用目录变化才调，失败不 toast；
//   ③ syncsLive=false 的应用目录变了也不调。
//
// 跑法：node tests/smoke/live-sync.mjs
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

// ---- settings/mock.js 原文装载（单闭包，沿用既有教训：只 new Function 一次）----
const mockSrc = readFileSync(ROOT + "qml/pages/settings/mock.js", "utf8")
    .replace(/^\.pragma library\s*$/m, "");
const regs = {};
const h = new Function("Api", mockSrc + `
ensureRegistered(Api);
return {
    get liveSyncCalls() { return _liveSyncCalls.slice() },
    set liveSyncMode(v) { _liveSyncMode = v },
    resetLiveSync() { _liveSyncCalls.length = 0 },
    get pluginCalls() { return _pluginCalls.slice() },
    resetPluginCalls() { _pluginCalls.length = 0 },
};`)({ registerMock: (n, f) => { regs[n] = f; } });

check(typeof regs.sync_current_providers_live === "function",
      "mock 已注册 sync_current_providers_live");
{
    h.resetLiveSync();
    const r = regs.sync_current_providers_live(undefined);
    check(r === true && h.liveSyncCalls.length === 1 && h.liveSyncCalls[0] === null,
          "无参调用返回 true 且入参记为 null（与后端无参契约一致）");
    h.liveSyncMode = "reject";
    let threw = false;
    try { regs.sync_current_providers_live(undefined); } catch (e) { threw = true }
    check(threw, "reject 模式抛错（供失败分支验证）");
    h.liveSyncMode = "ok";
}

// ---- 从 SettingsPage.qml 抽三个函数原文 ----
const lines = readFileSync(ROOT + "qml/pages/settings/SettingsPage.qml", "utf8").split("\n");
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
const fnSyncLive = sliceFn("function syncLiveAfterChange(toastOnError)");
const fnPluginComp = sliceFn("function syncClaudePluginCompanion(prevEnabled)");
const fnDirSync = sliceFn("function syncLiveAfterDirectoryChange(prevDirs, pluginSynced)");
check(fnSyncLive.includes('"sync_current_providers_live"'),
      "syncLiveAfterChange 内确实发该命令");
check(/toastOnError/.test(fnSyncLive), "带 toastOnError 开关（区分两条路径的失败处理）");
check(/return true/.test(fnPluginComp) && /return false/.test(fnPluginComp),
      "companion 返回布尔＝「本次是否已做过同步」（上游 pluginSynced 语义）");

// ---- 页面桩 ----
function makePage(fullSettings) {
    const toasts = [];
    const warns = [];
    const body = `
${fnSyncLive}
${fnPluginComp}
${fnDirSync}
const control = {
    _fullSettings: ${JSON.stringify(fullSettings)},
    _directoryApps: [
        { app: "claude", field: "claudeConfigDir" },
        { app: "codex", field: "codexConfigDir" },
        { app: "pi", field: "piConfigDir" },
        { app: "dsh", field: "dshConfigDir" }
    ],
    _liveSyncFields: {
        claude: true, "claude-desktop": true, codex: true, gemini: true,
        grokbuild: true, opencode: true, openclaw: true, hermes: true,
        agy: true, zcode: true
    },
    _notify: { show: function (title, msg, sev) { __toasts.push([title, sev]) } },
};
// QML 中 control.syncLiveAfterChange(...) 解析到根自身的函数成员；
// JS 侧同构地显式挂上，源码片段因此可以原样保留 control. 前缀。
// （注意：本行位于模板字符串内，不得出现反引号——会提前闭合。）
control.syncLiveAfterChange = syncLiveAfterChange;
control.syncClaudePluginCompanion = syncClaudePluginCompanion;
control.syncLiveAfterDirectoryChange = syncLiveAfterDirectoryChange;
control.notifyPluginSyncFailed = function (error) {
    __toasts.push([String((Theme.I18n.tr("notifications.syncClaudePluginFailed", "")) || ""),
                   String(error && error.message ? error.message : error), "error"]);
};
return {
    control,
    syncLiveAfterChange, syncClaudePluginCompanion, syncLiveAfterDirectoryChange,
    toasts: __toasts, warns: __warns,
};`;
    // __toasts/__warns/Api/Theme 由外层注入
    return new Function("__toasts", "__warns", "Api", "Theme",
        "return (() => {" + body + "})()")(toasts, warns, apiShim, {
            I18n: { tr: (k, d) => d || k },
        });
}

// regs 是 mock 的原始 handler 表（handler(args) 同步返回或抛错）；页面代码用的是
// api.js 的 invoke(command, args) → Promise 形态，这里做一层同构适配。
const apiShim = {
    invoke(command, args) {
        const fn = regs[command];
        if (!fn) return Promise.reject(new Error("mock 未注册: " + command));
        try {
            return Promise.resolve(fn(args === undefined ? undefined : args));
        } catch (e) {
            return Promise.reject(e instanceof Error ? e : new Error(String(e)));
        }
    },
};

const BASE = { enableClaudePluginIntegration: false, claudeConfigDir: "/a", codexConfigDir: "/b", piConfigDir: "/p", dshConfigDir: "/d" };

// ==================== 1. 插件开路径：必发一次尾随同步 ====================
{
    h.resetLiveSync(); h.resetPluginCalls();
    const p = makePage(BASE);
    p.control._fullSettings.enableClaudePluginIntegration = true;
    const ret = p.syncClaudePluginCompanion(false);
    check(ret === true, "① 开路径返回 true（告知调用方已做过同步）");
}

// ==================== 2. 插件关路径：同样发一次 ====================
{
    h.resetLiveSync();
    const p = makePage(BASE);
    p.control._fullSettings.enableClaudePluginIntegration = false;
    const ret = p.syncClaudePluginCompanion(true);
    check(ret === true, "② 关路径也返回 true");
}

// ==================== 3. 未变化 ⇒ 不做事、返回 false ====================
{
    h.resetLiveSync();
    const p = makePage(BASE);
    const ret = p.syncClaudePluginCompanion(false);   // prev=false，现值也是 false
    check(ret === false, "③ 开关未变化 ⇒ 返回 false 且不发任何命令");
    check(h.liveSyncCalls.length === 0, "④ 未变化时不发尾随同步");
}

// ==================== 4. 目录变更路径：pluginSynced=true 时跳过 ====================
{
    h.resetLiveSync();
    const p = makePage(BASE);
    p.syncLiveAfterDirectoryChange({ claudeConfigDir: "/OLD", codexConfigDir: "/b" }, true);
    check(h.liveSyncCalls.length === 0,
          "⑤ pluginSynced=true ⇒ 目录变更也不发（上游 useSettings.ts:539 的去重）");
}

// ==================== 5. 目录变更路径：syncsLive 应用变了才发 ====================
{
    h.resetLiveSync();
    const p = makePage(BASE);
    p.control._fullSettings.claudeConfigDir = "/NEW";     // claude syncsLive=true
    p.syncLiveAfterDirectoryChange({ claudeConfigDir: "/OLD" }, false);
    check(h.liveSyncCalls.length === 1,
          "⑥ syncsLive 应用的目录变化 ⇒ 发一次");
}

// ==================== 6. syncsLive=false 的应用变了不发 ====================
{
    h.resetLiveSync(); h.resetPluginCalls();
    const p = makePage(BASE);
    p.control._fullSettings.piConfigDir = "/PI-NEW";      // pi syncsLive=false
    p.control._fullSettings.dshConfigDir = "/DSH-NEW";    // dsh syncsLive=false
    // prevDirs 必须是**全量**目录快照（save() 里的捕获方式），否则缺项会以
    // undefined≠现值 被判成变化——这是用例数据的坑，不是实现的坑。
    p.syncLiveAfterDirectoryChange(
        { claudeConfigDir: "/a", codexConfigDir: "/b",
          piConfigDir: "/PI-OLD", dshConfigDir: "/DSH-OLD" }, false);
    check(h.liveSyncCalls.length === 0,
          "⑦ 只改 syncsLive=false 的应用 ⇒ 不发（config/directoryApps.ts 的取舍被尊重）");
    check(p.control._liveSyncFields.pi === undefined
          && p.control._liveSyncFields.dsh === undefined,
          "⑦b pi/dsh 确实不在 _liveSyncFields 内（对照 directoryApps.ts 的 false 项）");
    check(p.control._liveSyncFields.claude === true && p.control._liveSyncFields.zcode === true,
          "⑦c claude/zcode 在集合内（对照 directoryApps.ts 的 true 项）");
}

// ==================== 7. 目录没变 ⇒ 不发 ====================
{
    h.resetLiveSync();
    const p = makePage(BASE);
    p.syncLiveAfterDirectoryChange(
        { claudeConfigDir: "/a", codexConfigDir: "/b",
          piConfigDir: "/p", dshConfigDir: "/d" }, false);
    check(h.liveSyncCalls.length === 0, "⑧ 目录全无变化 ⇒ 不发");
}

// ==================== 8. 失败处理差异：插件路径 toast、目录路径不 toast =====
// ESM 顶层不能 return ⇒ 用 async IIFE 收尾。
await (async () => {
    h.resetLiveSync(); h.liveSyncMode = "reject";
    const p = makePage(BASE);
    p.control._fullSettings.claudeConfigDir = "/NEW";
    p.syncLiveAfterDirectoryChange({ claudeConfigDir: "/OLD" }, false);
    await new Promise((r) => setTimeout(r, 20));   // 让 promise 链 settle
    check(p.toasts.length === 0,
          "⑨ 目录路径失败**不 toast**（上游 useSettings.ts:545-549 只 console.warn）");

    // 插件路径失败应 toast
    h.resetLiveSync();
    const q = makePage(BASE);
    q.control._fullSettings.enableClaudePluginIntegration = true;
    q.syncClaudePluginCompanion(false);
    await new Promise((r) => setTimeout(r, 40));   // 多跳 promise（get_current_provider 链）
    check(q.toasts.length >= 1,
          "⑩ 插件路径失败**要 toast**（上游 :212-221 syncClaudePluginFailed）");
    h.liveSyncMode = "ok";
})();

console.log(`\n==== smoke-live-sync: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 18;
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