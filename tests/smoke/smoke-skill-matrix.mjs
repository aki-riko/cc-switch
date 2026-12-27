// smoke-skill-matrix — Skills 行尾「启用到应用」矩阵移植的冒烟（2026-12-27 派单）。
// 判据全部来自上游真实源码，逐条可指行号：
//   · 命令名与参数：上游 skillsApi.toggleApp(id, app, enabled) → toggle_skill_app
//     { id, app, enabled }（useSkills.ts:347-357 mutationFn；backend host/mod.rs:713
//     已注册，ToggleSkillAppArgs{ id,app,enabled } args.rs:174-178 同键名）。
//   · 乐观更新＋失败回滚：onMutate 先翻格（setInstalledSkillApp useSkills.ts:384-397），
//     onError/onSettled 重拉（:365-381）⇒ 本端 toggleSkill 必须①先改本地 _skills
//     ②调命令 ③失败 toast＋load() 重拉（以后端为准＝回滚语义）。
//   · tooltip 文案走上游 i18n 键 appMatrix.cell.on/off（AppMatrix.tsx:126 label、
//     zh.json cell.on="{{name}} · {{app}}：已启用"）。
// 本脚本把 QML 里 toggleSkill 整段在 vm 里真跑（stub Api/notify），断言：
//   M1 命令名／参数键值与上游一致；M2 调用前 _skills 已乐观翻转；
//   M3 reject 路径 toast（标题=命令名）且 load 被调（回滚以库为准）；
//   M4 resolve 路径也 load（onSettled 同构）；M5 静态面：矩阵 Repeater 绑定
//   _matrixApps、CheckBox checked 绑 skill.apps[modelData]、tooltip 用 cell 键。
import { readFileSync } from "node:fs";
import vm from "node:vm";
// 首版教训：IIFE 内任何同步抛出都会变成 unhandled rejection ⇒ exit 0 假绿
// （M1+ 全部静默未跑）。挂全局钩子把栈打出来。
process.on("unhandledRejection", (e) => {
    console.error("UNHANDLED:", e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n | ") : e);
});

// ==================== 计数护栏（头部挂钩） ====================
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

const src = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8").replace(/\r\n/g, "\n");

// ---- 抠出 function toggleSkill(...) {...}（花括号配平，同 skill-zip-exits 手法）----
const start = src.indexOf("function toggleSkill(id, app, enabled) {");
check(start >= 0, "M0 找到 toggleSkill 定义");
let depth = 0, end = -1;
for (let i = start; i < src.length; ++i) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
}
check(end > start, "M0b toggleSkill 花括号配平闭合");
const fnSrc = src.slice(start, end);

function makeRunner(invokeImpl) {
    const state = { invokes: [], toasts: [], loads: 0 };
    const control = {
        _skills: [
            { id: "s1", name: "alpha", apps: { claude: true, codex: false } },
            { id: "s2", name: "beta", apps: { claude: false } },
        ],
        _notify: { show(t, b, l) { state.toasts.push([t, b, l]); } },
        load() { state.loads++; },
        _errorText(e) { return String(e && e.message ? e.message : e); },
    };
    const sandbox = {
        control,
        Api: {
            invoke(cmd, args) {
                state.invokes.push([cmd, JSON.parse(JSON.stringify(args))]);
                return invokeImpl(cmd, args);
            },
        },
        Theme: undefined,
        console,
    };
    sandbox.__sink = {};
    vm.createContext(sandbox);
    // toggleSkill 内引用 _skills/_notify/load/_errorText 为裸名 ⇒ with(control)
    // 解析；函数经 __sink 交回宿主。三版踩坑记录（都造成"M0 之后静默 exit 0"假绿）：
    //   v1 sandbox.globalThis 取不到 context 内的赋值 ⇒ __ts undefined；
    //   v2 fnSrc 带 QML 缩进前导 ⇒ /^function…/ 不中，replace 静默未命中，
    //      IIFE 返回函数声明语句的值 undefined；
    //   v3 文件尾还有一行**顶层** process.exit——模块加载完即执行，异步 IIFE
    //      的 await 还没醒进程就退了。三坑叠加才显形，逐个拆掉后 14 条断言全跑。
    vm.runInContext("__sink.ts = (function(){ with (control) {\n"
        + fnSrc.trimStart().replace(/^function toggleSkill\(id, app, enabled\) \{/,
                   "return function (id, app, enabled) {")
        + "\n} })()", sandbox);
    return { state, control, call: (id, app, en) => sandbox.__sink.ts(id, app, en) };
}

(async () => {
    // ---- M1/M2/M3 失败路径 ----
    {
        const r = makeRunner((cmd) => Promise.reject(new Error("boom")));
        // toggleSkill 是 fire-and-forget（QML 无 return）；等 30ms 宏任务让
        // promise 链落定后再断言（首版在链未清完时读 state 拿旧值）。
        r.call("s1", "codex", true);
        await new Promise((res) => setTimeout(res, 30));
        check(r.state.invokes.length === 1 && r.state.invokes[0][0] === "toggle_skill_app",
              "M1a 命令名=toggle_skill_app（上游 useSkills.ts:356 toggleApp）");
        const a = r.state.invokes[0][1];
        check(a && a.id === "s1" && a.app === "codex" && a.enabled === true
                  && Object.keys(a).sort().join(",") === "app,enabled,id",
              "M1b 参数键＝{id,app,enabled} 且值对（args.rs:174-178 ToggleSkillAppArgs）");
        check(r.control._skills[0].apps.codex === true,
              "M2 乐观更新：调用返回前本地 _skills 已翻转（useSkills.ts onMutate 同构）");
        check(r.state.toasts.length === 1 && r.state.toasts[0][0] === "toggle_skill_app"
                  && r.state.toasts[0][2] === "error",
              "M3a 失败 toast 标题=命令名、级别 error");
        check(r.state.loads >= 1, "M3b 失败后 load() 重拉（onSettled invalidate 同构，以后端为准回滚）");
    }
    // ---- M4 成功路径 ----
    {
        const r = makeRunner(() => Promise.resolve(null));
        r.call("s2", "claude", true);
        await new Promise((res) => setTimeout(res, 30));
        check(r.state.loads >= 1 && r.state.toasts.length === 0,
              "M4 成功后 load() 重拉且无 toast");
    }
    // ---- M5 静态面（源码断言）----
    check(/readonly property var _matrixApps:/.test(src),
          "M5a 矩阵列集合 _matrixApps 声明在位");
    check(/model: control\._matrixApps/.test(src),
          "M5b Repeater model 绑 _matrixApps");
    check(/checked: skill && skill\.apps\s*\n?\s*\? !!skill\.apps\[modelData\] : false/.test(src),
          "M5c CheckBox checked 绑 skill.apps[modelData]");
    check(/appMatrix\.cell\.(on|off)/.test(src),
          "M5d tooltip 走上游 i18n 键 appMatrix.cell.on/off");
    check(/Fluent\.CheckBox/.test(src),
          "M5e 控件用 Fluent.CheckBox（Toggle checkbox 别名，非手绘）");
    check(!/retryText/.test(src.split("_sshError")[1]?.slice(0, 200) || "x"),
          "M5f （回归哨兵）sshError 段未被本轮误动");

    if (failures > 0) console.error("\nFAILURES=" + failures + "  guard=" + __guardCount);
    else console.log("\nALL_OK  guard=" + __guardCount);
    console.log("guard: " + __guardCount + " 条断言全部执行");

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 14;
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
    process.exit(failures === 0 ? 0 : 1);
})();
// __GUARD_ANCHOR__   ← 自检扫描的起点：此行**之后**的内容即「护栏后的尾段」。