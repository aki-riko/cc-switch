// api.js backend 显式注入批冒烟（指挥官 2026-12-25「api.js 从没连上 backend」修复）。
// 复现对象：`.pragma library` 模块看不到导入方上下文属性 ⇒ 旧实现 typeof backend
// 恒 undefined ⇒ 真机全程静默走 mock、BRIDGE_CALL 计数 0。
//
// 跑法：node tests/smoke/api-backend-inject.mjs
// 做法：把 qml/lib/api.js 源码原文读进来，剥掉 `.pragma library` 后在 node 里以
// `new Function` 包装执行（模块变量成为闭包变量，语义与 Qt 共享库一致），
// 用假 backend 对象记录 call() 调用。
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

const src = readFileSync(ROOT + "qml/lib/api.js", "utf8")
    .replace(/^\.pragma library\s*$/m, "");

// ---- 单闭包工厂：暴露 setter/getter 与假 backend，全部指向同一份模块状态 ----
const factory = new Function(src + `
return {
    // 接线
    setBackend, hasBackend,
    // 内部状态直读（断言用）
    get queueLength() { return _queue.length },
    get declared() { return _backendDeclared },
    get pendingCount() { return Object.keys(_pending).length },
    // 模拟后端回包
    dispatchResponse(id, ok, json) { _dispatchResponse(id, ok, json) },
    dispatchEvent(name, json) { _dispatchEvent(name, json) },
    registerMock, invoke, onEvent,
    // 测试辅助：清空队列（验证超时路径后用）
    _clearQueue() { _queue.length = 0 },
    _setMaxAge(ms) { _queueMaxAgeMs = ms },
};`);

/** 建一个带假 backend 的环境。calls 记录每次 call()。 */
function makeEnv() {
    const calls = [];
    const fakeBackend = {
        call(requestId, command, argsJson) {
            calls.push({ requestId, command, argsJson });
        },
        trayRequest(kind) { calls.push({ kind }); },
    };
    const api = factory();
    return { api, calls, fakeBackend };
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// ==================== 1. 未接线（旧行为的等价场景）====================
{
    const { api } = makeEnv();
    api.registerMock("get_settings", () => ({ fake: true }));
    check(api.hasBackend() === false, "初始 hasBackend()===false");
    check(api.declared === false, "初始 _backendDeclared===false（未有人接线）");
    let resolvedWith = undefined, rejected = null;
    const p = api.invoke("get_settings", {});
    p.then((v) => { resolvedWith = v }).catch((e) => { rejected = e });
    await delay(10);
    check(resolvedWith === undefined && rejected === null,
          "未接线时 invoke **不 resolve 也不 reject**（挂起，而非静默走 mock）");
    check(api.queueLength === 1, "该调用进入挂起队列（queueLength=1）");
}

// ==================== 2. setBackend 之后重放队列并走 backend ====================
{
    const { api, calls, fakeBackend } = makeEnv();
    api.registerMock("get_settings", () => ({ fake: true }));
    const p = api.invoke("get_settings", { k: 1 });
    api.setBackend(fakeBackend);
    check(api.hasBackend() === true, "setBackend 后 hasBackend()===true");
    check(api.declared === true, "_backendDeclared 置真");
    check(api.queueLength === 0, "队列被排空");
    check(calls.length === 1 && calls[0].command === "get_settings"
          && calls[0].argsJson === '{"k":1}',
          "挂起的调用被重放到 backend.call（命令与参数一致）");
    // 后端回包 → promise resolve
    let got = null;
    p.then((v) => { got = v });
    api.dispatchResponse(calls[0].requestId, true, '{"ok":42}');
    await delay(10);
    check(got && got.ok === 42, "response 分发后 promise resolve 出真实载荷 {ok:42}");
    // 后续 invoke 直接走 backend，不再入队
    const before = calls.length;
    api.invoke("get_usage_summary", {});
    await delay(5);
    check(calls.length === before + 1 && api.queueLength === 0,
          "已接线后的新调用直发 backend、不入队");
}

// ==================== 3. 明确无 backend（setBackend(null)）⇒ 走 mock ====================
{
    const { api } = makeEnv();
    api.registerMock("get_settings", () => ({ fromMock: true }));
    api.setBackend(null);
    check(api.hasBackend() === false && api.declared === true,
          "setBackend(null)：hasBackend=false 但 declared=true（区分于「还没接线」）");
    let got = null;
    await api.invoke("get_settings", {}).then((v) => { got = v });
    check(got && got.fromMock === true, "setBackend(null) 后走 mock（qmllint/独立预览路径）");
    let err = null;
    await api.invoke("not_registered_cmd", {}).catch((e) => { err = e });
    check(err && /无 backend 且未注册 mock/.test(err.message),
          "无 backend 且未注册 mock ⇒ reject 且文案含指引");
}

// ==================== 4. 超时未接线 ⇒ reject（不拿假数据冒充）====================
{
    const { api } = makeEnv();
    api.registerMock("get_settings", () => ({ fromMock: true }));
    api._setMaxAge(30);
    let err = null, resolved = false;
    api.invoke("get_settings", {})
       .then(() => { resolved = true })
       .catch((e) => { err = e });
    await delay(60);   // 超过 _queueMaxAgeMs
    check(!resolved && err === null,
          "超时窗口内既没 resolve 也没 reject（清理是惰性的，见 api.js _expireQueue 注释）");
    // 惰性清算的触发点之一：再来一次 invoke
    api.invoke("another_cmd", {}).catch(() => {});
    await delay(10);
    check(err && /未被接线|已放弃/.test(err.message),
          "下一次 invoke 触发惰性清理 ⇒ 前一条被明确 reject："
          + (err ? err.message.slice(0, 46) : "<null>") + "…");
    check(api.queueLength <= 1, "超期项已从队列清出（只剩刚入队的那条）");
}

// ==================== 4b. 超时后明确宣告无 backend ⇒ 挂起项立即结算 ====
{
    const { api } = makeEnv();
    api.registerMock("late_cmd", () => ({ recovered: true }));
    let got = null;
    api.invoke("late_cmd", {}).then((v) => { got = v });
    api.setBackend(null);
    await delay(10);
    check(got && got.recovered === true,
          "setBackend(null) 把挂起项按「无 backend」结算（有 mock ⇒ resolve）");
}

// ==================== 5. setBackend 参数校验（半接线保护）====================
{
    const { api, calls, fakeBackend } = makeEnv();
    api.setBackend(fakeBackend);
    api.setBackend("not-an-object");           // 非法值：应保留既有引用
    check(api.hasBackend() === true, "传入非对象且非 null ⇒ 引用保留（半接线保护）");
    api.invoke("ping", {});
    await delay(5);
    check(calls.length === 1 && calls[0].command === "ping",
          "非法 setBackend 之后仍能正常直发");
    // 重复注入同一对象＝幂等
    api.setBackend(fakeBackend);
    api.setBackend(fakeBackend);
    check(api.hasBackend() === true, "重复 setBackend 同一对象幂等无害");
}

// ==================== 6. response 失败载荷 ⇒ reject(Error(message)) ====================
{
    const { api, calls } = makeEnv();
    api.setBackend({ call(id, cmd, json) { calls.push({ id, cmd, json }) } });
    const p = api.invoke("save_settings", { settings: { x: 1 } });
    let err = null;
    p.catch((e) => { err = e });
    await delay(5);
    api.dispatchResponse(calls[0].id, false, '{"message":"backend rejected"}');
    await delay(10);
    check(err && err.message === "backend rejected",
          "ok=false ⇒ reject 出后端 message（route-smoke 那条 save_settings 的对应路径）");
}

// ==================== 7. onEvent 分发不受接线方式影响 ====================
{
    const { api } = makeEnv();
    let seen = null;
    api.onEvent("provider-switched", (payload) => { seen = payload });
    api.dispatchEvent("provider-switched", '{"app":"codex"}');
    check(seen && seen.app === "codex", "事件分发仍工作（与 backend 引用无关）");
}

// ==================== 8. AppShell/App.qml 接线点存在性（静态核对）====================
{
    const appQml = readFileSync(ROOT + "qml/App.qml", "utf8");
    const trayQml = readFileSync(ROOT + "qml/tray/TrayPanel.qml", "utf8");
    check(/Api\.setBackend\(appRoot\._backendForApi\)/.test(appQml),
          "App.qml 在 onCompleted 里调 Api.setBackend(_backendForApi)");
    check(/readonly property var _backendForApi: typeof backend !== "undefined" \? backend : null/
          .test(appQml), "App.qml 以 typeof 探测上下文属性并归一为 null");
    check(/Api\.setBackend\(typeof backend !== "undefined" \? backend : null\)/.test(trayQml),
          "托盘面板（另一个 QML 根）自行接线，不依赖主窗那次注入");
    check(trayQml.indexOf("Api.setBackend") < trayQml.indexOf("control.load()"),
          "托盘的 setBackend 在其 load() 之前（同块内顺序）");
    // api.js 内部不得再出现对导入方上下文的裸探测
    const libSrc = readFileSync(ROOT + "qml/lib/api.js", "utf8");
    const probeHits = libSrc.split("\n").filter((l) =>
        !/^\s*\/\//.test(l) && /typeof backend\b/.test(l));
    check(probeHits.length === 0,
          "api.js 内已无 `typeof backend` 裸探测（.pragma library 看不到上下文）"
          + (probeHits.length ? "，残留：" + probeHits.join(" | ") : ""));
}

console.log(`\n==== smoke-api-backend-inject: pass=${pass} fail=${fail} ====`);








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
process.exit(fail === 0 ? 0 : 1);