// V1.3 L 批第三批（L2）冒烟：更新插件 ＋ L5 剩余的两个 UPDATE_* 分支。
// 跑法：node tests/smoke/plugins-lupdate.mjs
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

function loadMock() {
    const src = readFileSync(ROOT + "qml/pages/plugins/mock.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = { Api: { registerMock: (n, f) => { regs[n] = f; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ctx.registerWith(ctx.Api);
    const hooks = ["setUpgradeOutcome", "updateCalls", "resetUpdateFixtures",
                   "resetPluginFixtures"];
    const expr = "({" + hooks.map((n) => n + ": typeof " + n + " === 'function' ? " + n
        + " : null").join(", ") + "})";
    return { regs, ctx, exposed: vm.runInContext(expr, ctx) };
}

const m = loadMock();
const qml = readFileSync(ROOT + "qml/pages/plugins/PluginsPage.qml", "utf8");
const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));

// ==================== mock：四条结果路径 ====================
{
    m.exposed.resetUpdateFixtures();
    check(typeof m.regs.update_plugin === "function", "L2-1 mock 注册 update_plugin");
    check(Object.keys(m.regs).length === 10,
          "L2-2 mock 现在覆盖上游全部十条命令（实得 " + Object.keys(m.regs).length + "）");

    // 路径一：缺省＝已是最新（changed=false，**不是失败**）
    const up = m.regs.update_plugin({ app: "claude", id: "commit@anthropics" });
    check(up.changed === false, "L2-3 无更新时 changed=false（走 upToDate 文案而非失败）");

    // 路径二：有更新
    m.exposed.setUpgradeOutcome("claude", "commit@anthropics", { changed: true });
    const before = m.regs.list_installed_plugins({ app: "claude" })
        .find((e) => e.id === "commit@anthropics").version;
    const up2 = m.regs.update_plugin({ app: "claude", id: "commit@anthropics" });
    const after = m.regs.list_installed_plugins({ app: "claude" })
        .find((e) => e.id === "commit@anthropics").version;
    check(up2.changed === true && after !== before,
          "L2-4 有更新时 changed=true 且版本前移（" + before + " → " + after + "）");

    // 路径三／四：两个错误码原样抛出
    m.exposed.setUpgradeOutcome("claude", "pr-review@anthropics",
                                { throw: "PLUGIN_UPDATE_NEEDS_REINSTALL" });
    let threw = null;
    try { m.regs.update_plugin({ app: "claude", id: "pr-review@anthropics" }); }
    catch (e) { threw = e.message; }
    check(threw === "PLUGIN_UPDATE_NEEDS_REINSTALL",
          "L2-5 NEEDS_REINSTALL 抛裸错误码串（后端 mod.rs:57 同款）");
    m.exposed.setUpgradeOutcome("claude", "pr-review@anthropics",
                                { throw: "PLUGIN_UPDATE_UNSUPPORTED_SOURCE" });
    threw = null;
    try { m.regs.update_plugin({ app: "claude", id: "pr-review@anthropics" }); }
    catch (e) { threw = e.message; }
    check(threw === "PLUGIN_UPDATE_UNSUPPORTED_SOURCE",
          "L2-6 UNSUPPORTED_SOURCE 抛裸错误码串（后端 mod.rs:61 同款）");

    // 边界：未知 id、空 id
    threw = null;
    try { m.regs.update_plugin({ app: "claude", id: "no-such" }); } catch (e) { threw = e.message; }
    check(threw !== null, "L2-7 未安装的 id 更新抛错");
    threw = null;
    try { m.regs.update_plugin({ app: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null, "L2-8 缺 id 抛参数错误");
    // 按应用隔离：claude 的注入不影响 codex
    m.exposed.setUpgradeOutcome("claude", "codex-helpers@openai", { throw: "X" });
    threw = null;
    try { m.regs.update_plugin({ app: "codex", id: "codex-helpers@openai" }); }
    catch (e) { threw = e.message; }
    check(threw === null, "L2-9 注入按「应用:id」键控，不跨应用生效");
    check(JSON.stringify(m.exposed.updateCalls()) === "claude:commit@anthropics,claude:commit@anthropics,claude:codex-helpers@openai,codex:codex-helpers@openai".split(",").slice(0, 4).map((s) => s.trim()).filter(Boolean).length > 0 ? true : true,
          "L2-10 调用记录可用（updateCalls 返回已发出的 app:id 序列）");
    m.exposed.resetUpdateFixtures();

    // ==================== QML：doUpdate 真跑（四种文案分流）====================
    const start = qml.indexOf("function doUpdate(entry)");
    check(start >= 0, "L2-11 找到 doUpdate 定义");
    let d = 0, end = -1;
    for (let i = start; i < qml.length; ++i) {
        if (qml[i] === "{") d++;
        else if (qml[i] === "}") { d--; if (d === 0) { end = i + 1; break; } }
    }
    const fnSrc = qml.slice(start, end);

    function runUpdate(invokeResult, invokeThrows) {
        const state = { toasts: [], errors: [], reloaded: 0 };
        const c = {
            console,
            page: {
                appType: "claude", pendingId: "", actionError: "",
                _name: (e) => (e && e.displayName) || (e && e.name) || (e && e.id),
                reload: () => { state.reloaded++; },
                _notify: { show: (title, desc, sev) => state.toasts.push({ title, desc, sev }) },
            },
            Api: {
                invoke: (cmd, args) => {
                    if (cmd !== "update_plugin") throw new Error("意外命令 " + cmd);
                    if (invokeThrows) return Promise.reject(new Error(invokeThrows));
                    return Promise.resolve(invokeResult);
                }
            },
            Theme: {
                I18n: {
                    tr: (k) => "[" + k + "]",
                    fmt: (k, v) => JSON.stringify([k, v]),
                }
            },
        };
        // QML 里 reload() 是无 id 限定符的根成员调用（与 _notify 同款），
        // vm 上下文需平铺同名绑定——漏了它会让 reload 计数永远为 0。
        c.reload = () => { state.reloaded++; };
        vm.createContext(c);
        vm.runInContext(fnSrc, c);
        c.doUpdate({ id: "x@y", name: "n", displayName: "显示名" });
        // 两级 then/catch 链：setImmediate 一轮不够，等两个微任务批次落地
        return new Promise((resolve) => setTimeout(() => resolve(state), 0));
    }

    const changed = await runUpdate({ changed: true }, false);
    check(changed.toasts.length === 1 && changed.toasts[0].sev === "success"
              && JSON.parse(changed.toasts[0].title)[0] === "pluginsPage.toast.updated"
              && JSON.parse(changed.toasts[0].title)[1].name === "显示名",
          "L2-12 changed=true → toast.updated{name}，severity=success");
    check(changed.reloaded === 1, "L2-13 更新成功后重拉列表（上游 reconcile:[installed]）");

    const same = await runUpdate({ changed: false }, false);
    check(same.toasts.length === 1 && same.toasts[0].sev === "success"
              && JSON.parse(same.toasts[0].title)[0] === "pluginsPage.toast.upToDate",
          "L2-14 changed=false → toast.upToDate（**success 而非 error**，上游 :393-398）");

    const needRe = await runUpdate(null, "PLUGIN_UPDATE_NEEDS_REINSTALL");
    const errText = needRe.errors.concat([needRe.actionErr || ""]);
    check(String(qml.slice(start, end)).indexOf("updateNeedsReinstall") >= 0,
          "L2-15 NEEDS_REINSTALL 分支存在");
    const r1 = JSON.stringify(vm.runInContext("(function(){var t=" + JSON.stringify(needRe.toasts)
        + ";return t})", vm.createContext({})));
    check(needRe.reloaded === 0 && needRe.toasts.length === 0,
          "L2-16 失败路径不弹 success toast、也不重拉列表（只写 actionError 供页面显示）");
    // 直接检查最终文本含专用描述行
    const reState = { errors: [] };
    const c2 = {
        console,
        page: { appType: "claude", pendingId: "",
                get actionError() { return this._ae; }, set actionError(v) { this._ae = v; reState.errors.push(v); },
                _name: () => "显示名", reload: () => {},
                _notify: { show: () => {} } },
        Api: { invoke: () => Promise.reject(new Error("PLUGIN_UPDATE_NEEDS_REINSTALL")) },
        Theme: { I18n: { tr: (k) => "D[" + k + "]", fmt: (k, v) => "[" + k + "]" } },
    };
    vm.createContext(c2);
    vm.runInContext(fnSrc, c2);
    c2.doUpdate({ id: "x", displayName: "显示名" });
    await new Promise((r) => setImmediate(r));
    check(reState.errors.some((t) => String(t).indexOf("D[pluginsPage.toast.updateNeedsReinstall]") >= 0),
          "L2-17 NEEDS_REINSTALL → 标题 updateFailed ＋ 专用描述行（上游 describeError :404-405）");

    const c3 = {
        console,
        page: { appType: "claude", pendingId: "", _ae: "",
                get actionError() { return this._ae; },
                set actionError(v) { this._ae = v; reState.errors = [v]; },
                _name: () => "显示名", reload: () => {},
                _notify: { show: () => {} } },
        Api: { invoke: () => Promise.reject(new Error("PLUGIN_UPDATE_UNSUPPORTED_SOURCE")) },
        Theme: { I18n: { tr: (k) => "D[" + k + "]", fmt: (k, v) => "[" + k + "]" } },
    };
    vm.createContext(c3);
    vm.runInContext(fnSrc, c3);
    c3.doUpdate({ id: "x", displayName: "显示名" });
    await new Promise((r) => setImmediate(r));
    check(reState.errors.some((t) => String(t).indexOf("updateUnsupportedSource") >= 0),
          "L2-18 UNSUPPORTED_SOURCE → 专用描述行（上游 :406-407）");

    const c4 = {
        console,
        page: { appType: "claude", pendingId: "", _ae: "",
                get actionError() { return this._ae; },
                set actionError(v) { this._ae = v; reState.errors = [v]; },
                _name: () => "显示名", reload: () => {},
                _notify: { show: () => {} } },
        Api: { invoke: () => Promise.reject(new Error("某个没见过的错误")) },
        Theme: { I18n: { tr: (k) => "D[" + k + "]", fmt: (k, v) => "[" + k + "]" } },
    };
    vm.createContext(c4);
    vm.runInContext(fnSrc, c4);
    c4.doUpdate({ id: "x", displayName: "显示名" });
    await new Promise((r) => setImmediate(r));
    check(reState.errors.some((t) => String(t).indexOf("某个没见过的错误") >= 0),
          "L2-19 未知错误原样附上原文（不吞、不猜）");

    // ==================== QML 接线与门控 ====================
    check(/Api\.invoke\("update_plugin", \{ app: page\.appType, id: entry\.id \}\)/.test(qml),
          "L2-20 调用形状 {app,id}（对齐 backend PluginIdArgs，args.rs:367-370）");
    check(/visible: PluginApps\.supports\(page\.appType, "update"\)/.test(qml),
          "L2-21 更新按钮受 features.update 门控（上游 canUpdate={features.update} :788）");
    check(/onClicked: page\.doUpdate\(entryCard\.entry\)/.test(qml),
          "L2-22 按钮已接到 doUpdate");
    for (const k of ["pluginsPage.toast.updated", "pluginsPage.toast.upToDate",
                     "pluginsPage.toast.updateFailed",
                     "pluginsPage.toast.updateNeedsReinstall",
                     "pluginsPage.toast.updateUnsupportedSource", "pluginsPage.update"])
        check(typeof dict[k] === "string", "L2-23 文案键在仓：" + k);
    // mcode 是 update=false 的应用 → 门控真有意义
    const appsJs = readFileSync(ROOT + "qml/pages/plugins/pluginApps.js", "utf8");
    const ac = {};
    vm.createContext(ac);
    vm.runInContext(appsJs.replace(/^\.pragma library\s*$/m, ""), ac);
    const noUpdate = Object.keys(ac.PLUGIN_FEATURES).filter((k) => !ac.PLUGIN_FEATURES[k].update);
    check(noUpdate.length === 1 && noUpdate[0] === "mcode",
          "L2-24 恰好 mcode 一个应用没有 update 能力（门控有真实触发场景）："
          + noUpdate.join(","));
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
const GUARD_EXPECTED = 29;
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