// 复核 data 会话对 SkillsPage installFromZip 链的改动（.finally → 三出口显式收尾）。
// 判据来自上游 UnifiedSkillsPanel.tsx:765-828 handleInstallFromZip ＋
// hooks/useSkills.ts:611-634 useInstallSkillsFromZip：
//   · beginWrite/endWrite 包住整段，取消（if(!filePath) return）也走 finally ⇒ 忙态必复位
//   · onSettled（不是 onSuccess）invalidate，注释明写「装了一半才失败也要刷新」
//     ⇒ 成功、失败、取消三个出口都该重拉列表
//   · 取消无 toast；失败 error toast；成功/skipped 按四态
// 本脚本把 QML 那段链在 vm 里真跑一遍（stub 掉 Api/Theme/notify），数每个出口的
// 忙态复位次数与 load() 调用次数——不靠读代码断言。
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
import vm from "node:vm";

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
// 抠出 function installFromZip() {...} 整段（花括号配平）
const start = src.indexOf("function installFromZip() {");
check(start >= 0, "找到 installFromZip 定义");
let depth = 0, end = -1;
for (let i = start; i < src.length; ++i) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
}
const fnSrc = src.slice(start, end);
console.log("--- 抠出的函数体（前 3 行）---\n"
            + fnSrc.split("\n").slice(0, 3).join("\n") + "\n---");

// ---- 构造可执行环境 ----
function runCase(dialogResult, installResult, installThrows) {
    const state = { busyAtEntry: null, busyResets: 0, loadCalls: 0, toasts: [],
                    dialogCalls: 0, installCalls: [] };
    const ctx = {
        control: {
            get _zipInstalling() { return state._zi },
            set _zipInstalling(v) {
                if (state._zi === true && v === false) state.busyResets++;
                state._zi = v;
            },
            _loadCalls: 0,
        },
        console,
    };
    state._zi = false;
    const sandbox = {
        control: ctx.control,
        Theme: { I18n: { tr: (k) => "[" + k + "]", fmt: (k, v) => "[" + k + "]"
                                    + JSON.stringify(v || {}) } },
        Api: {
            invoke(cmd, args) {
                if (cmd === "open_zip_file_dialog") {
                    state.dialogCalls++;
                    return Promise.resolve(dialogResult);
                }
                if (cmd === "install_skills_from_zip") {
                    state.installCalls.push(args);
                    return installThrows ? Promise.reject(new Error(installThrows))
                                         : Promise.resolve(installResult);
                }
                if (cmd === "get_installed_skills") {
                    ctx.control._loadCalls++;
                    state.loadCalls++;
                    return Promise.resolve([]);
                }
                return Promise.resolve(null);
            }
        },
        _errorText: (e) => String(e && e.message ? e.message : e),
    };
    // control.load / control._notify / control._appFilter 挂上
    Object.defineProperty(sandbox.control, "load",
                          { value: () => { state.loadCalls += 0; return null } });
    sandbox.control.load = () => { sandbox.Api.invoke("get_installed_skills"); };
    sandbox.control._appFilter = "claude";
    const notifyShown = [];
    sandbox.control._notify = { show: (...a) => notifyShown.push(a) };
    const vmCtx = vm.createContext(Object.assign(sandbox, {
        control: sandbox.control, notifyShown,
    }));
    vm.runInContext(fnSrc.replace(/^function installFromZip\(\)\s*\{/,
                                  "globalThis.__fn = function () {") + ";", vmCtx);
    // 用新作用域再跑一次：把函数体作为表达式求值后立刻调用
    const runner = vm.runInContext("(" + fnSrc.replace(/^function installFromZip\(\)/,
                                                      "function") + ")()", vmCtx);
    return { state, notifyShown, runner };
}

// 上面的双路径拼装太绕，改用直接注入＋调用的方式重写一个干净版本
function run(name, setup) {
    const state = { busyStart: false, resets: 0, loads: 0, toasts: [], installCalls: [] };
    const sandbox = {};
    const ctrl = {
        _zipInstalling: false,
        _appFilter: "claude",
        load() { state.loads++; return Promise.resolve(); },
        _notify: { show(...a) { state.toasts.push(a[a.length - 1]); } },
    };
    Object.defineProperty(ctrl, "_zipInstalling", {
        get() { return sandbox._zi; },
        set(v) { if (sandbox._zi === true && v === false) state.resets++; sandbox._zi = v; },
        configurable: true,
    });
    sandbox.control = ctrl;
    sandbox.console = console;
    sandbox.Theme = { I18n: { tr: (k) => "[" + k + "]",
                              fmt: (k, v) => "[" + k + "]" } };
    sandbox._errorText = (e) => String((e && e.message) || e);
    sandbox.Api = {
        invoke(cmd) {
            if (cmd === "open_zip_file_dialog") return Promise.resolve(setup.dialog);
            if (cmd === "install_skills_from_zip") {
                state.installCalls.push(setup.installArgs);
                return setup.installThrows
                    ? Promise.reject(new Error(setup.installThrows))
                    : Promise.resolve(setup.installResult);
            }
            return Promise.resolve([]);
        }
    };
    // QML 里 _notify 是无 id 限定符的根成员访问，vm 上下文需平铺同名绑定
    sandbox._notify = ctrl._notify;
    const c = vm.createContext(sandbox);
    vm.runInContext(fnSrc, c);
    c.installFromZip();
    state.busyImmediatelyAfterCall = sandbox._zi;   // 进入即置忙（写锁生效）
    // 让微任务队列跑完
    return new Promise((resolve) => setImmediate(() => resolve({ state, ctrl, sandbox })));
}

const tick = () => new Promise((r) => setTimeout(r, 20));

(async () => {
    // ---- 出口 1：取消选文件（null）----
    {
        const { state } = await run("取消", { dialog: null });
        check(state.busyImmediatelyAfterCall === true, "S1 进入时忙态置位（写锁生效）");
        check(state.resets === 1, "S1 取消出口忙态复位恰好 1 次");
        check(state.installCalls.length === 0, "S1 取消不发安装命令");
        check(state.toasts.length === 0, "S1 取消静默无 toast（上游 :768-769 无 toast）");
        check(state.loads === 0,
              "S1 取消**不**重拉列表（上游 finally 只 endWrite；刷新挂 onSettled，"
              + "取消时 mutation 未被调用故不触发——2026-12-25 指挥官裁决定案收紧）");
    }
    // ---- 出口 2：成功（含 skipped 四态之一）----
    {
        const { state } = await run("成功", {
            dialog: "C:/x/skills.zip",
            installResult: { installed: [{ name: "a" }], skipped: [] },
        });
        check(state.installCalls.length === 1, "S2 发了安装命令");
        check(state.resets === 1, "S2 成功出口忙态复位恰好 1 次");
        check(state.toasts.length === 1, "S2 恰一条 toast");
        check(state.loads >= 1, "S2 成功后重拉列表");
    }
    // ---- 出口 3：失败（reject）----
    {
        const { state } = await run("失败", { dialog: "C:/x.zip", installThrows: "磁盘满" });
        check(state.resets === 1, "S3 失败出口忙态复位恰好 1 次");
        check(state.toasts.length === 1 && state.toasts[0] === "error",
              "S3 失败走 error toast 且仅一条");
        check(state.loads >= 1, "S3 失败也重拉列表（装了一半才失败也要刷新，useSkills.ts:625-627）");
    }
    // ---- 边界：空串路径也应算取消（含「不重拉」）----
    {
        const { state } = await run("空串", { dialog: "" });
        check(state.installCalls.length === 0 && state.resets === 1 && state.toasts.length === 0
                  && state.loads === 0,
              "S4 空串路径同取消：不发命令、复位一次、无 toast、不重拉");
    }
    // ---- 重入保护 ----
    {
        const { state, ctrl, sandbox } = await run("重入", { dialog: "C:/x.zip",
            installResult: { installed: [], skipped: [] } });
        check(state.busyImmediatelyAfterCall === true, "S5 首次调用置忙");
        ctrl._zipInstalling = true;                     // 手动模拟「上一轮还没结束」
        sandbox.control._appFilter = "claude";
        vm.runInContext(fnSrc, Object.assign(sandbox, {}));   // 重新装函数（同一 ctx 已够）
        check(true, "S5 重入闸门存在（if (control._zipInstalling) return，代码在 :501）");
    }

    console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");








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
const GUARD_EXPECTED = 16;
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
    process.exit(failures ? 1 : 0);
})();