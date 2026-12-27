// 缺陷 F/G 专项冒烟（2026-12-25，指挥官派单）。
//
// 根因：v1200 把 CliInstallSection 里的 `section.` 过度重命名为 `col.`，但
// `required property string tool` 声明在**根 id `section`**上（不是内层 ColumnLayout
// `col`）。于是全部 27 处 `col.tool` 在运行期都是 `undefined`。这一个缺陷同时解释两条
// ui-verify 记录：
//   · 缺陷 F——面板标题 `toolDisplayName(col.tool)`＝`toolDisplayName(undefined)`
//     ⇒ cliInstall.js:90-93 的 `String(undefined)` ＝ 字面量字符串 "undefined"。
//   · 缺陷 G——请求参数 `{tools:[col.tool]}`＝`{tools:[undefined]}`，序列化后成
//     `[null]`；`{tool:col.tool}` 丢键 ⇒ 后端 serde 报 `missing field 'tool'` /
//     `invalid type: null`。
// 修复：27 处 `col.tool` → `section.tool`（真值所在帧），不改任何其他行为。
//
// 本冒烟从真实 QML 源码抽出 load()/loadPolicy() 函数体，在与真机等价的 VM 上下文里
// （根 stub `section.tool="claude"`）运行，断言发往后端的参数携带**真实工具 id**而非
// undefined/null；并断言标题渲染出真名而非 "undefined"。含反向对照证明本冒烟能抓回归。
//
// 跑法：node tests/smoke/cli-fg.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
let __guardCount = 0;
// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。用 import.meta.url 而非
// process.cwd()：迁到 tests/smoke 后从任何目录运行都得同一路径（2026-12-27 迁移单）。
import { fileURLToPath as __fut } from "node:url";
const ROOT = __fut(new URL("../../", import.meta.url)).replace(/\\/g, "/");
let failures = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { failures++; console.error("FAIL:", msg); }
    else console.log("ok:", msg);
};

function loadJs(file) {
    const src = readFileSync(ROOT + file, "utf8").replace(/^\.pragma library\s*$/m, "");
    const ctx = { console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return ctx;
}
const ci = loadJs("qml/pages/apps/cliInstall.js");
const qml = readFileSync(ROOT + "qml/pages/apps/CliInstallSection.qml", "utf8");

// ---- 从真实 QML 抽出一个顶层 function 的完整函数体（含 body）----
function extractFn(name) {
    const i = qml.indexOf("function " + name + "(");
    if (i < 0) throw new Error("未找到函数 " + name);
    let j = qml.indexOf("{", i), d = 0;
    for (; j < qml.length; j++) {
        if (qml[j] === "{") d++;
        else if (qml[j] === "}") { d--; if (!d) break; }
    }
    return qml.slice(i, j + 1);
}

// ==================== 缺陷 G：请求参数携带真实 tool id ====================
// 抽出 load() + loadPolicy()，在带 section.tool="claude" 的 stub 里跑，捕获参数。
{
    const loadBody = extractFn("load");
    const policyBody = extractFn("loadPolicy");
    const calls = [];
    // 后端 mock：list_tool_installations 回一条 tool 匹配的 overview；preferred 回 null。
    const invokeImpl = (cmd, args) => {
        calls.push({ cmd, args });
        if (cmd === "list_tool_installations")
            return Promise.resolve([{ tool: "claude", installs: [], is_wsl: false }]);
        if (cmd === "get_preferred_tool_installation")
            return Promise.resolve(null);
        return Promise.resolve(null);
    };
    const ctx = {
        console,
        Api: { invoke(cmd, args) { return invokeImpl(cmd, args); } },
        CliInstall: ci,
        notify: () => {},
        // 真值所在帧：required property string tool 声明在根 section 上（修复后
        // 函数体经 section.tool 读取）。col 只承载状态成员，不承载 tool。
        section: { tool: "claude" },
        col: {
            loaded: true, loadError: "", _loadSeq: 0,
            overview: null, policy: null,
            versionsLoading: false, _versionsSeq: 0, versionsError: "",
            // loadPolicy 不 stub——让下方注入的真实实现执行，以便它发 preferred 调用。
        },
    };
    vm.createContext(ctx);
    // 两段函数体都声明为全局 function；load() 内 .then 会以 col.loadPolicy() 调用它
    // （真机里 loadPolicy 是 col 的兄弟函数）。VM 里把全局函数接到 stub 的 col 上。
    vm.runInContext(loadBody + "\n" + policyBody, ctx);
    ctx.col.loadPolicy = ctx.loadPolicy;
    ctx.load();
    // 让 .then 微任务落地
    await new Promise((r) => setTimeout(r, 5));

    const listCall = calls.find((c) => c.cmd === "list_tool_installations");
    check(listCall !== undefined, "FG-1 load() 发出 list_tool_installations");
    check(Array.isArray(listCall.args.tools) && listCall.args.tools.length === 1
              && listCall.args.tools[0] === "claude",
          "FG-2 list_tool_installations 入参 tools=['claude']（真实 id，非 undefined/null）"
          + "——实际=" + JSON.stringify(listCall.args.tools));
    const polCall = calls.find((c) => c.cmd === "get_preferred_tool_installation");
    check(polCall !== undefined, "FG-3 load() 链式发出 get_preferred_tool_installation");
    check(polCall && polCall.args.tool === "claude",
          "FG-4 get_preferred_tool_installation 入参 tool='claude'（真实 id）"
          + "——实际=" + JSON.stringify(polCall && polCall.args.tool));
    // load() 的 .then 用 entry.tool === section.tool 判定匹配 ⇒ overview 应被填充而非 null
    check(ctx.col.overview !== null && ctx.col.overview.tool === "claude",
          "FG-5 overview 匹配成功（entry.tool===section.tool ⇒ 填 overview，证明比较两侧同帧）");
}

// ==================== 缺陷 F：标题渲染真名而非 "undefined" ====================
{
    // 修复后路径：toolDisplayName(真实 id) → 真名
    check(ci.toolDisplayName("claude") === "Claude Code",
          "FG-6 toolDisplayName('claude')==='Claude Code'（修复后 section.tool 的真值）");
    // 回归锚点：修复前 col.tool===undefined ⇒ toolDisplayName(undefined)==='undefined'
    check(ci.toolDisplayName(undefined) === "undefined",
          "FG-7 回归锚点：旧路径 toolDisplayName(undefined)==='undefined'"
          + "（正是缺陷 F 里标题显示的字符串）");
    // 断言源码里标题绑定读的是 section.tool（不再是 col.tool）
    check(/text:\s*CliInstall\.toolDisplayName\(section\.tool\)/.test(qml),
          "FG-8 标题绑定 text 读 section.tool（真值所在帧）");
    check(!/\bcol\.tool\b/.test(qml),
          "FG-9 全文件不再有 col.tool 残留（over-rename 彻底纠正）");
    // 全部 27 处 invoke 参数位都用 section.tool（抽样三处关键命令）
    for (const cmd of ["list_tool_installations", "get_tool_versions",
                       "get_preferred_tool_installation"])
        check(new RegExp('Api\\.invoke\\("' + cmd + '"[\\s\\S]{0,80}?section\\.tool')
                  .test(qml),
              "FG-10 " + cmd + " 的参数取自 section.tool");
}

// ==================== 反向对照：本冒烟能抓回归 ====================
// 若有人把 section.tool 改回 col.tool（stub 里 col 无 tool），请求会变 [null]/丢键。
{
    const loadBody = extractFn("load").replace(/\bsection\.tool\b/g, "col.tool");
    const calls = [];
    const ctx = {
        console,
        Api: { invoke(cmd, args) { calls.push({ cmd, args });
            return cmd === "list_tool_installations"
                ? Promise.resolve([{ tool: "undefined", installs: [], is_wsl: false }])
                : Promise.resolve(null); } },
        CliInstall: ci, notify: () => {},
        section: { tool: "claude" },   // 正确帧仍有值，但被改成读 col.tool
        col: { loaded: true, loadError: "", _loadSeq: 0, overview: null,
               loadPolicy() {} },      // 故意不提供 col.tool
    };
    vm.createContext(ctx);
    vm.runInContext(loadBody, ctx);
    ctx.load();
    await new Promise((r) => setTimeout(r, 5));
    const t = calls.find((c) => c.cmd === "list_tool_installations").args.tools[0];
    check(t === undefined || String(t) === "undefined",
          "FG-11 反向对照：把 section.tool 退回 col.tool ⇒ tools[0]=undefined"
          + "（会被序列化/serde 当成 null）——证明本冒烟对该回归敏感。实际=" + JSON.stringify(t));
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 13;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
{
    function isStructuralCloser(line) {
        var t = line.trim();
        if (t === "") return true;
        for (var q = 0; q < t.length; q++) {
            var c = t.charAt(q);
            if (c !== "}" && c !== ")" && c !== "(" && c !== "]" && c !== ";" && c !== ",") return false;
        }
        return true;
    }
    const fs = await import("node:fs");
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc.split("\n")
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== "" && !isStructuralCloser(l)
                && !l.startsWith("process.exit(") && !(new RegExp("^process\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__
process.exit(failures ? 1 : 0);