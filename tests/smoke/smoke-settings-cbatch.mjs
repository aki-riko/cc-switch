// A 类 settings 散件三条冒烟（2026-12-26）：is_portable_mode / get_auto_update_status /
// get_agy_admin_gateway_path。断言 mock 契约（返回形状照 backend serde 实源）＋
// SettingsPage.qml 接线结构（可见性门控、Timer 红线 25、文案键、onCompleted 挂载）。
// 跑法：node tests/smoke/settings-cbatch.mjs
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
let failures = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { failures++; console.error("FAIL:", msg); }
    else console.log("ok:", msg);
};

const mockSrc = readFileSync(ROOT + "qml/pages/settings/mock.js", "utf8")
    .replace(/^\.pragma library\s*$/m, "");
const page = readFileSync(ROOT + "qml/pages/settings/SettingsPage.qml", "utf8");

// ---- 单闭包跑 mock（与 abatch 同法）----
const calls = { portable: 0, autoUpdate: 0, gateway: 0 };
const api = {
    registerMock(name, fn) { api._m[name] = fn; },
    invoke(name) {
        const f = api._m[name];
        if (!f) throw new Error("no mock for " + name);
        return Promise.resolve(f());
    },
    _m: {},
};
const factory = new Function("Api", mockSrc + `
ensureRegistered(Api);
return {
    cfg: _mockCfg,
};`);
const handle = factory(api);

// A. mock 契约（返回形状对齐 backend 源码字段）
(async () => {
    const st = await api.invoke("get_auto_update_status");
    check(st && typeof st.supported === "boolean" && typeof st.enabled === "boolean"
              && "downloading" in st && "ready" in st && "routingInUse" in st,
          "A1 get_auto_update_status 返回五字段 camelCase（app_update.rs:44-58 AutoUpdateStatus）");
    handle.cfg.autoUpdateSupported = false;
    const st2 = await api.invoke("get_auto_update_status");
    check(st2.supported === false, "A2 supported=false 可注入（门控负例数据源）");
    const port = await api.invoke("is_portable_mode");
    check(port === false, "A3 is_portable_mode 默认裸 false");
    handle.cfg.portable = true;
    check((await api.invoke("is_portable_mode")) === true,
          "A4 is_portable_mode 注入后裸 true（裸 bool 非对象）");
    const gw = await api.invoke("get_agy_admin_gateway_path");
    check(gw === null, "A5 get_agy_admin_gateway_path 默认 null（config.rs Option<String>）");
    handle.cfg.agyGatewayPath = "C:\\agents\\admin.json";
    check((await api.invoke("get_agy_admin_gateway_path")) === "C:\\agents\\admin.json",
          "A6 网关路径注入后原样返回字符串");

    // B. SettingsPage.qml 接线结构断言
    check(/Api\.invoke\("is_portable_mode"\)/.test(page)
              && /_isPortable = v === true/.test(page),
          "B1 is_portable_mode 接线且显式收敛为 bool");
    check(/Api\.invoke\("get_auto_update_status"\)/.test(page)
              && /status\.supported !== false/.test(page),
          "B2 auto-update 状态读取且 supported!==false 语义（缺字段按支持）");
    check(/disabled: !control\._autoUpdateSupported/.test(page)
              && !/visible: control\._autoUpdateSupported/.test(page),
          "B3 返工后：开关行按上游 disabled 灰置而非隐藏（AboutSection.tsx:346）");
    check(/autoUpdate\.unsupported/.test(page),
          "B4 unsupported 说明文案键使用 zh.json 已有键");
    check(/Api\.invoke\("get_agy_admin_gateway_path"\)/.test(page),
          "B5 网关路径命令已接线");
    check(/id: agyGatewayTimer[\s\S]{0,120}interval: 5000/.test(page)
              && /running: control\.visible && control\._isAgyDirectoryKnown/.test(page),
          "B6 轮询 Timer：5s 间隔且页面不可见时停表（红线 25；上游 refetchInterval:5000）");
    check(/severity: "warning"[\s\S]{0,400}mode\.notice\.agyAdminGatewayBody/.test(page)
              && /path: control\._agyAdminGatewayPath/.test(page)
              && !/detail: Theme\.I18n\.fmt\("mode\.notice\.agyAdminGatewayBody"/.test(page),
          "B7 返工后：warning 级＋标题正文合并进常驻 message（不用 detail 折叠）");
    check(/severity: "attention"[\s\S]{0,200}settings\.portableMode/.test(page)
              && !/Components\.EmptyState \{[\s\S]{0,200}settings\.portableMode/.test(page),
          "B8 返工后：便携标记为 attention 提示条常驻（非 EmptyState 空态控件）");
    check(/control\.loadPortableMode\(\)[\s\S]{0,200}control\.loadAutoUpdateStatus\(\)[\s\S]{0,200}control\.loadAgyAdminGatewayPath\(\)/.test(page),
          "B9 onCompleted 三命令首屏挂载齐备");
    check(page.match(/console\.warn\("\[settings\] (is_portable_mode|get_auto_update_status|get_agy_admin_gateway_path) failed/g) !== null
              && (page.match(/console\.warn\("\[settings\] (is_portable_mode|get_auto_update_status|get_agy_admin_gateway_path) failed/g) || []).length === 3
              // 只查本批三函数的 catch（:433/:444/:571 的空 catch 属既有批次遗产）
              && !/function loadPortableMode[\s\S]{0,400}catch\(function \(\) \{ void 0 \}\)/.test(page)
              && !/function loadAutoUpdateStatus[\s\S]{0,400}catch\(function \(\) \{ void 0 \}\)/.test(page)
              && !/function loadAgyAdminGatewayPath[\s\S]{0,400}catch\(function \(\) \{ void 0 \}\)/.test(page),
          "B10 返工后：三处 catch 各带 console.warn 诊断日志且无残留空 catch");

    console.log(`\n${failures === 0 ? "ALL_OK" : "FAILURES=" + failures}  guard=${__guardCount}`);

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
    process.exit(failures === 0 ? 0 : 1);
})();