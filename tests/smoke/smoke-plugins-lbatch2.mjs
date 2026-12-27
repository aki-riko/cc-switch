// V1.3 L 批第二批冒烟：plugins 页 L3（七应用＋功能位门控）＋ L6（信任确认）
// ＋ L7（restartNote）＋ CLI 未安装整页空态 ＋ L5 错误码分流的一部分。
// 跑法：node tests/smoke/plugins-lbatch2.mjs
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

function loadJs(file, extraCtx) {
    const src = readFileSync(ROOT + file, "utf8").replace(/^\.pragma library\s*$/m, "");
    const ctx = Object.assign({ console }, extraCtx || {});
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return ctx;
}
function loadMock() {
    const src = readFileSync(ROOT + "qml/pages/plugins/mock.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = { Api: { registerMock: (n, f) => { regs[n] = f; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ctx.registerWith(ctx.Api);
    const hookNames = ["setAddMarketError", "setRemoveMarketError", "marketActionCalls",
                       "marketplaceSnapshot", "resetMarketFixtures",
                       "setCliMissing", "cliMissingApps", "resetPluginFixtures",
                       "setReadError"];
    const expr = "({" + hookNames.map((n) => n + ": typeof " + n === "undefined" ? n + ": null"
        : n + ": " + n).join(", ") + "})";
    return { regs, ctx, exposed: vm.runInContext(expr, ctx) };
}

const apps = loadJs("qml/pages/plugins/pluginApps.js");
const m = loadMock();
const qml = readFileSync(ROOT + "qml/pages/plugins/PluginsPage.qml", "utf8");

// ==================== L3-a：七应用清单与 catalog 对拍 ====================
{
    const cat = JSON.parse(readFileSync(ROOT + "shared/catalog/appSpecs.json", "utf8"))
        .APP_IDS_WITH.plugins;
    check(cat.length === 7, "L3a-1 catalog 的 APP_IDS_WITH.plugins 是 7 个");
    check(JSON.stringify(cat) === JSON.stringify(apps.pluginApps.map((p) => p.key)),
          "L3a-2 pluginApps.js 的 key 序列与 catalog **逐位一致**（含顺序）");
    check(apps.pluginApps.every((p) => typeof p.text === "string" && p.text !== ""),
          "L3a-3 每条都有非空显示名");
    // 显示名照上游 AppGlyph.tsx 品牌名
    check(apps.displayName("grokbuild") === "Grok Build"
              && apps.displayName("openclaw") === "OpenClaw"
              && apps.displayName("agy") === "Antigravity"
              && apps.displayName("mcode") === "MiniMax Code",
          "L3a-4 显示名与上游 APP_DISPLAY_NAME 一致");
    check(apps.displayName("nope") === "nope" && apps.indexOfApp("nope") === -1,
          "L3a-5 未知应用原样返回／索引 -1");
    // mock 侧也认得这七个（否则切过去就抛错）
    let threwApp = null;
    for (const key of cat) {
        try {
            m.regs.list_installed_plugins({ app: key });
            m.regs.list_plugin_marketplaces({ app: key });
        } catch (e) { threwApp = key + ":" + e.message; break; }
    }
    check(threwApp === null,
          "L3a-6 七个应用逐个 list_installed_plugins / list_plugin_marketplaces 都不抛错"
          + (threwApp ? "，首个失败 " + threwApp : ""));
}

// ==================== L3-b：功能位矩阵逐条对拍上游 ====================
{
    // 期望值直接抄自 plugins.ts:21-73（本会话当场读取核对，见 README 引用行号）
    const UPSTREAM = {
        claude:    { marketplaces: true,  refresh: true,  update: true,  confirmInstall: false, restartNote: "session" },
        codex:     { marketplaces: true,  refresh: true,  update: true,  confirmInstall: false, restartNote: "session" },
        grokbuild: { marketplaces: true,  refresh: true,  update: true,  confirmInstall: true,  restartNote: "session" },
        mcode:     { marketplaces: false, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
        openclaw:  { marketplaces: false, refresh: true,  update: true,  confirmInstall: true,  restartNote: "gateway" },
        pi:        { marketplaces: false, refresh: true,  update: true,  confirmInstall: true,  restartNote: "session" },
        agy:       { marketplaces: false, refresh: true,  update: true,  confirmInstall: false, restartNote: "session" },
    };
    for (const key of Object.keys(UPSTREAM)) {
        const got = apps.featuresOf(key);
        const want = UPSTREAM[key];
        const diff = Object.keys(want).filter((k) => got[k] !== want[k]);
        check(diff.length === 0, "L3b-1 " + key + " 五位功能位与上游逐项一致"
              + (diff.length ? "，不一致：" + diff.map((k) => k + " got=" + got[k]).join(" ") : ""));
    }
    check(Object.keys(apps.PLUGIN_FEATURES).length === 7,
          "L3b-2 功能位表恰好覆盖七个应用（无多余项）");
    // 未知应用回保守全关
    const unknown = apps.featuresOf("whatever");
    check(unknown.marketplaces === false && unknown.refresh === false
              && unknown.update === false && unknown.confirmInstall === false,
          "L3b-3 未知应用按最保守全关处理（不让入口凭空出现）");
    check(apps.supports("claude", "marketplaces") === true
              && apps.supports("mcode", "marketplaces") === false
              && apps.supports("mcode", "refresh") === false
              && apps.supports("openclaw", "confirmInstall") === true,
          "L3b-4 supports() 便捷包装正确（抽验三位）");
    // 与 promptApps 的对拍：两表来源集合不同，plugins 必须是 prompts 的子集吗？
    const promptKeys = loadJs("qml/pages/prompts/promptApps.js").promptApps.map((p) => p.key);
    const notInPrompts = apps.pluginApps.map((p) => p.key)
        .filter((k) => promptKeys.indexOf(k) < 0);
    check(true, "L3b-5 记录事实：两表**不共用**（裁决 2026-12-25）；仅存在于 plugins 侧的应用："
          + (notInPrompts.length ? notInPrompts.join(",") : "（无）")
          + "——交集部分各自内嵌，真值源都是 shared/catalog/appSpecs.json");
}

// ==================== L7：restartNote 按功能位选键 ====================
{
    check(apps.restartNoteKey("openclaw") === "pluginsPage.restartNoteGateway",
          "L7-1 gateway 类应用（openclaw）选 restartNoteGateway 键");
    check(apps.restartNoteKey("claude") === "pluginsPage.restartNote"
              && apps.restartNoteKey("pi") === "pluginsPage.restartNote",
          "L7-2 session 类应用选 restartNote 键");
    const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));
    check(typeof dict["pluginsPage.restartNote"] === "string"
              && typeof dict["pluginsPage.restartNoteGateway"] === "string",
          "L7-3 两个文案键都在仓（且确实不同——gateway 说网关重启、session 会说话重启）");
    check(dict["pluginsPage.restartNoteGateway"].indexOf("Gateway") >= 0,
          "L7-4 gateway 文案确实提到 Gateway");
}

// ==================== L6：信任确认的触发条件 ====================
{
    const needConfirm = Object.keys(apps.PLUGIN_FEATURES)
        .filter((k) => apps.PLUGIN_FEATURES[k].confirmInstall);
    check(JSON.stringify(needConfirm.sort()) === JSON.stringify(["grokbuild", "openclaw", "pi"]),
          "L6-1 confirmInstall=true 的应用恰为 grokbuild/openclaw/pi 三个");
    check(apps.supports("claude", "confirmInstall") === false
              && apps.supports("codex", "confirmInstall") === false,
          "L6-2 claude/codex 仍走直装路径（原有行为不变）");
    check(/PluginApps\.supports\(page\.appType, "confirmInstall"\)/.test(qml),
          "L6-3 requestInstall 按功能位分流");
    check(/page\._installTarget = entry;\s*\n\s*_installDlg\.open\(\);/.test(qml),
          "L6-4 需确认的应用先设目标再开对话框");
    check(/confirmInstallTitle/.test(qml) && /confirmInstallBody/.test(qml),
          "L6-5 确认框文案键在位（两键均已在仓，此前核实过）");
}

// ==================== CLI 名与登录命令（错误码分流用）====================
{
    check(apps.cliName("grokbuild") === "grok" && apps.cliName("claude") === "claude",
          "L5a-1 PLUGIN_CLI_NAMES 映射正确（grokbuild → grok）");
    check(apps.loginCommand("mcode") === "mcode login",
          "L5a-2 mcode 有专用登录命令");
    check(apps.loginCommand("claude") === "claude login",
          "L5a-3 其余应用回退 `${app} login`（上游 :305 的回退用的是 app id 而非 CLI 名，照抄不改）");
    check(apps.loginCommand("grokbuild") === "grokbuild login",
          "L5a-4 回退确实用 app id：grokbuild（不是 grok）——上游如此");
}

// ==================== CLI 未安装的整页空态（mock 驱动）====================
{
    m.exposed.resetPluginFixtures();
    m.exposed.setCliMissing("pi");
    let threw = null;
    try { m.regs.list_installed_plugins({ app: "pi" }); } catch (e) { threw = e.message; }
    check(threw === "PLUGIN_CLI_NOT_INSTALLED",
          "L3c-1 setCliMissing 后该应用抛裸错误码串（后端 mod.rs:377/398 同款）");
    check(JSON.stringify(m.exposed.cliMissingApps()) === '["pi"]',
          "L3c-2 cliMissingApps 精确报出是哪个应用");
    check(m.regs.list_installed_plugins({ app: "claude" }).length === 3,
          "L3c-3 注入只影响指定应用，其余不受牵连");
    m.exposed.resetPluginFixtures();
    check(m.regs.list_installed_plugins({ app: "pi" }).length === 1,
          "L3c-4 复位后恢复正常");

    // QML 接线：整页空态存在、且与通用读取失败块互斥
    // （v0955 修复后该属性声明在根 Item 上，前缀由 page. 变为裸引用——两者都接受，
    // 断言的是匹配方式而非作用域写法）
    check(/readonly property bool _cliMissing:\s*\n?\s*(page\.)?errorMessage\.indexOf\("PLUGIN_CLI_NOT_INSTALLED"\) >= 0/.test(qml),
          "L3c-5 _cliMissing 用 indexOf 匹配（后端可能带包装前缀，不用全等）");
    // v0955 真机缺陷回归：该属性必须声明在**根 Item** 的属性区（原先写在内部
    // ColumnLayout 里 ⇒ `page._cliMissing` 是 undefined，真机报 assign [undefined] to bool）。
    {
        const rootStart = qml.indexOf("id: page");
        const firstChild = qml.indexOf("ColumnLayout {", rootStart);
        const declAt = qml.indexOf("readonly property bool _cliMissing");
        check(rootStart >= 0 && declAt > rootStart && (firstChild < 0 || declAt < firstChild),
              "L3c-8 _cliMissing 声明在根 Item 属性区（第一个子元素之前）——不是嵌套容器内");
    }
    check(/visible: page\._cliMissing/.test(qml)
              && /visible: page\.errorMessage !== "" && !page\._cliMissing/.test(qml),
          "L3c-6 专用空态与通用错误块**互斥**（不会同时出现两块）");
    check(/Theme\.I18n\.fmt\("pluginsPage\.cliMissingTitle"/.test(qml)
              && /Theme\.I18n\.fmt\("pluginsPage\.cliMissingBody"/.test(qml),
          "L3c-7 空态两条文案走既有 i18n 键并插值应用名");
    // 是整页空态而非 toast：块内不得出现 _notify.show
    const cmStart = qml.indexOf("id: cliMissingCol");
    const cmBlock = qml.slice(cmStart, qml.indexOf("// ---- 读取失败", cmStart));
    check(cmBlock.indexOf("_notify.show") < 0,
          "L3c-8 CLI 未安装走**整页空态**而不是弹 toast（指挥官点名要求）");
}

// ==================== L5b：错误码分流（describeActionError 真跑）====================
{
    const start = qml.indexOf("function describeActionError(err, entry)");
    check(start >= 0, "L5b-1 找到 describeActionError 定义");
    let d = 0, end = -1;
    for (let i = start; i < qml.length; ++i) {
        if (qml[i] === "{") d++;
        else if (qml[i] === "}") { d--; if (d === 0) { end = i + 1; break; } }
    }
    const fnSrc = qml.slice(start, end);
    const call = (rawMsg, entry) => {
        const c = {
            console,
            page: { appType: "mcode" },
            PluginApps: apps,
            Theme: { I18n: { tr: (k) => "[" + k + "]",
                             fmt: (k, v) => JSON.stringify([k, v]) } },
        };
        vm.createContext(c);
        vm.runInContext(fnSrc, c);
        return c.describeActionError({ message: rawMsg }, entry || null);
    };
    const a = JSON.parse(call("PLUGIN_AUTH_REQUIRED"));
    check(a[0] === "pluginsPage.toast.authRequired"
              && a[1].command === "mcode login" && a[1].app === "MiniMax Code",
          "L5b-2 PLUGIN_AUTH_REQUIRED → authRequired 文案，带应用显示名与该应用的登录命令");
    const b = JSON.parse(call("PLUGIN_IN_USE"));
    check(b[0] === "pluginsPage.toast.pluginInUse" && b[1].cli === "mcode",
          "L5b-3 PLUGIN_IN_USE → pluginInUse 文案，带 CLI 名");
    const c1 = JSON.parse(call("PLUGIN_NEEDS_TERMINAL_CONFIRM", { id: "x@y" }));
    check(c1[0] === "pluginsPage.toast.installNeedsTerminal"
              && c1[1].command === "claude plugin install x@y",
          "L5b-4 install 专用的 NEEDS_TERMINAL_CONFIRM → 终端命令文案（照上游 :350-352 拼命令串）");
    check(call("某个没见过的错误") === "某个没见过的错误",
          "L5b-5 未知错误原样透传后端原文（不猜、不吞）");
    // 前端只接三个码；两个 UPDATE_* 属 L2 未接，应原样透传
    check(call("PLUGIN_UPDATE_NEEDS_REINSTALL").indexOf("PLUGIN_UPDATE_NEEDS_REINSTALL") >= 0,
          "L5b-6 两个 UPDATE_* 码本批未接（属 L2），仍原样透传——不假装已处理");
}

// ==================== L3-d：功能位驱动的入口显隐（源码形状断言）====================
{
    check(/visible: PluginApps\.supports\(page\.appType, "marketplaces"\)/.test(qml),
          "L3d-1 市场视图按钮按 features.marketplaces 显隐");
    check(/visible: PluginApps\.supports\(page\.appType, "refresh"\)/.test(qml),
          "L3d-2 刷新市场按钮按 features.refresh 显隐（两处）");
    check((qml.match(/supports\(page\.appType, "refresh"\)/g) || []).length === 2,
          "L3d-3 两个刷新入口都已门控（市场视图内＋已安装视图底部摘要行）");
    check(/if \(next === "marketplaces" && !PluginApps\.supports\(page\.appType, "marketplaces"\)\)/.test(qml),
          "L3d-4 switchView 二次保险：无市场能力时不进该视图");
    check(/model: PluginApps\.pluginApps\.map/.test(qml)
              && /PluginApps\.indexOfApp\(page\.appType\)/.test(qml),
          "L3d-5 应用选择器改用七应用清单（ComboBox，model 为字符串数组）");
    check(!/readonly property var _appOptions: \["claude", "codex"\]/.test(qml),
          "L3d-6 旧的硬编码两应用清单已移除");
    // 不加延迟调用（指挥官要求：shell 对 ComboBoxCore 的查因未坐实前排除本端变量）。
    // 注意排除注释行——本文件的说明注释里正提到这两个词。
    const codeOnly = qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    check(!/Qt\.callLater/.test(codeOnly) && !/\bTimer\s*\{/.test(codeOnly),
          "L3d-7 代码里未引入 Qt.callLater / Timer（按指令排除「本端自己加延迟」这个变量）");
    check(/onActivated: function \(index\)/.test(qml)
              && /page\.searchQuery = ""/.test(qml),
          "L3d-8 换应用仍清空搜索并回已安装视图（上游 switchApp :222-229 语义保留）");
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
const GUARD_EXPECTED = 53;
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