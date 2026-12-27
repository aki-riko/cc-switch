// V1.3 L 批（第一批）冒烟：plugins 页 L4 搜索过滤 ＋ L1 市场管理只读视图。
// 跑法：node tests/smoke/plugins-lbatch.mjs
// 手法同前三页：mock 走 node:vm 真跑，QML 侧用「抠函数体真跑」＋源码形状断言。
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

function loadMock(file) {
    const src = readFileSync(ROOT + file, "utf8").replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = { Api: { registerMock: (n, f) => { regs[n] = f; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ctx.registerWith(ctx.Api);
    const hookNames = ["setAddMarketError", "setRemoveMarketError",
                       "marketActionCalls", "marketplaceSnapshot",
                       "resetMarketFixtures"];
    const expr = "({" + hookNames.map((n) => n + ": typeof " + n
        + " === 'function' ? " + n + " : null").join(", ") + "})";
    return { regs, ctx, exposed: vm.runInContext(expr, ctx) };
}

const m = loadMock("qml/pages/plugins/mock.js");
const qml = readFileSync(ROOT + "qml/pages/plugins/PluginsPage.qml", "utf8");
const qmlCode = qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");

// ==================== L4：搜索过滤（谓词从 QML 源码抠出来真跑）====================
{
    // _projectPathOf ＋ pluginSearchText ＋ _filterEntries 三个函数一起装载
    function extract(name) {
        const start = qml.indexOf("function " + name + "(");
        if (start < 0) return null;
        let d = 0;
        for (let i = start; i < qml.length; ++i) {
            if (qml[i] === "{") d++;
            else if (qml[i] === "}") { d--; if (d === 0) return qml.slice(start, i + 1); }
        }
        return null;
    }
    const fPath = extract("_projectPathOf");
    const fText = extract("pluginSearchText");
    const fFilter = extract("_filterEntries");
    check(fPath && fText && fFilter, "L4-1 三个函数都能从源码抠出");

    const mk = (query, list) => {
        const c = { _searchNorm: String(query).trim().toLowerCase(), console };
        vm.createContext(c);
        vm.runInContext(fPath, c);
        vm.runInContext(fText.replace("pluginSearchText", "_pst"), c);
        vm.runInContext(fFilter.replace("_filterEntries", "_fe")
                        .replace("pluginSearchText", "_pst"), c);
        vm.runInContext("_searchNorm = " + JSON.stringify(String(query).trim().toLowerCase()), c);
        return vm.runInContext("_fe(" + JSON.stringify(list) + ")", c);
    };
    const sample = [
        { id: "commit@anthropics", name: "commit", displayName: "Commit Helper",
          description: "生成规范的提交信息", category: "command", marketplace: "anthropics",
          scope: "user" },
        { id: "internal-tools@corp", name: "internal-tools", displayName: null,
          description: "公司内部工具集", category: null, marketplace: "corp",
          scope: "project", projectPath: "/repo/acme" },
        { id: "pi-x", name: "Pi Plugin", description: "", category: null,
          marketplace: "", scope: "local", projectPath: "  /tmp/proj  " },
    ];
    check(mk("", sample).length === 3 && mk("   ", sample).length === 3,
          "L4-2 空/纯空格查询返回全部");
    check(mk("commit", sample).length === 1
              && mk("commit", sample)[0].id === "commit@anthropics",
          "L4-3 按 id/name 子串命中（只命中真正含该词的那条——displayName 也参与匹配）");
    check(mk("helper", sample).length === 1
              && mk("helper", sample)[0].displayName === "Commit Helper",
          "L4-3b displayName 参与匹配");
    check(mk("公司内部工具集", sample).length === 1, "L4-4 按 description 中文命中");
    check(mk("anthropics", sample).length === 1, "L4-5 按 marketplace 命中");
    check(mk("/repo/acme", sample).length === 1,
          "L4-6 按 projectPath 命中（scope=project 时才计入，照 projectPathOf :130-131）");
    check(mk("/tmp/proj", sample).length === 1
              && mk("user", sample).every(function (e) { return e.id !== "pi-x"; }),
          "L4-7 projectPathOf 语义：scope 为 user 时不计项目路径，其余 trim 后计入");
    check(mk("command", sample).length === 1, "L4-8 按 category 命中");
    check(mk("完全不存在的词", sample).length === 0, "L4-9 零命中返回空数组");
    check(mk("COMMIT", sample).length >= 1, "L4-10 大小写不敏感");
    check(mk("null", sample).length === 0,
          "L4-11 字段值为 null 时不参与匹配（不被字符串化成 \"null\" 误命中）");

    // QML 接线
    check(/readonly property var installedVisible: _filterEntries\(entries\)/.test(qml),
          "L4-12 installedVisible 绑定到过滤结果");
    check(/readonly property var discoverVisible: view === "discover" \? _filterEntries\(availableEntries\) : \[\]/.test(qml),
          "L4-13 discoverVisible 只在发现视图算（上游 :259-263 同款惰性）");
    check(/model: page\.view === "installed" \? page\.installedVisible : \[\]/.test(qml)
              && /model: page\.view === "discover" \? page\.discoverVisible : \[\]/.test(qml),
          "L4-14 两个列表模型都改用了过滤后的集合");
    check(!/model: page\.view === "installed" \? \(page\.entries \|\| \[\]\) : \[\]/.test(qmlCode),
          "L4-15 旧的未过滤模型已不在");
    check(/Theme\.I18n\.tr\("pluginsPage\.searchPlaceholder"/.test(qml)
              && /Theme\.I18n\.fmt\("pluginsPage\.countFiltered"/.test(qml)
              && /Theme\.I18n\.fmt\("pluginsPage\.count"/.test(qml)
              && /Theme\.I18n\.fmt\("pluginsPage\.noMatches"/.test(qml),
          "L4-16 四个文案键全走仓内既有 i18n");
    check(/visible: \(page\.view === "installed" \|\| page\.view === "discover"\)\s*\n?\s*&& page\._searchNorm !== ""/.test(qml.replace(/\r/g, "")),
          "L4-17 搜索零命中的专用空态存在（与「库里真空」分开）");
}

// ==================== L1：市场管理（只读列表 ＋ 增删接线）====================
{
    m.exposed.resetMarketFixtures();
    const before = m.exposed.marketplaceSnapshot("claude");
    check(before.length === 2 && before[0].name === "anthropics",
          "L1-1 市场列表基线：claude 两个市场");
    check(before[1].removable === false,
          "L1-2 fixture 含 removable=false 的市场（验移除按钮门控的输入）");

    // add：成功
    const out = m.regs.add_plugin_marketplace({ app: "claude", source: "acme/new-market" });
    check(out.changed === true, "L1-3 添加成功 changed=true");
    check(m.exposed.marketplaceSnapshot("claude").length === 3,
          "L1-4 添加后列表 +1");
    const added = m.exposed.marketplaceSnapshot("claude")
        .find((x) => x.name === "new-market");
    check(added && added.source === "acme/new-market" && added.removable === true,
          "L1-5 新条目 name 取 source 末段、source 保留原值、removable=true");

    // add：同名冲突 → changed=false 且不重复插入
    const dup = m.regs.add_plugin_marketplace({ app: "claude", source: "x/new-market" });
    check(dup.changed === false && m.exposed.marketplaceSnapshot("claude").length === 3,
          "L1-6 同名市场不重复插入，changed=false");

    // add：缺 source → 抛错（命令参数校验）
    let threw = null;
    try { m.regs.add_plugin_marketplace({ app: "claude", source: "   " }); }
    catch (e) { threw = e.message; }
    check(threw !== null, "L1-7 source 为空白时抛错");

    // remove：removable=false 的市场移除不掉
    const rmBlocked = m.regs.remove_plugin_marketplace({ app: "claude", name: "corp" });
    check(rmBlocked.changed === false, "L1-8 removable=false 的市场移除被拒");

    // remove：成功的
    const rmOk = m.regs.remove_plugin_marketplace({ app: "claude", name: "new-market" });
    check(rmOk.changed === true
              && m.exposed.marketplaceSnapshot("claude").length === 2,
          "L1-9 可移除的市场移除成功且列表 -1");

    // 按应用隔离
    check(m.exposed.marketplaceSnapshot("codex").length === 1
              && m.exposed.marketplaceSnapshot("codex")[0].name === "openai",
          "L1-10 各应用市场列表互不干扰");

    // 错误注入（页面照实显示的路径）
    m.exposed.setAddMarketError("未注册的命令: add_plugin_marketplace");
    threw = null;
    try { m.regs.add_plugin_marketplace({ app: "claude", source: "a/b" }); }
    catch (e) { threw = e.message; }
    check(threw === "未注册的命令: add_plugin_marketplace",
          "L1-11 add 失败态抛出后端原文（真机上正是这条——命令尚未注册）");
    m.exposed.setRemoveMarketError("宿主未就绪");
    threw = null;
    try { m.regs.remove_plugin_marketplace({ app: "claude", name: "x" }); }
    catch (e) { threw = e.message; }
    check(threw === "宿主未就绪", "L1-12 remove 失败态抛出后端原文");
    check(JSON.stringify(m.exposed.marketActionCalls()).indexOf("add:claude:a/b") < 0,
          "L1-13 失败的调用不计入成功序列");
    m.exposed.resetMarketFixtures();

    // QML 接线与调用形状
    check(/Api\.invoke\("list_plugin_marketplaces", \{ app: page\.appType \}\)/.test(qml),
          "L1-14 loadMarkets 调 list_plugin_marketplaces {app}");
    check(/Api\.invoke\("add_plugin_marketplace", \{ app: page\.appType, source: source \}\)/.test(qml),
          "L1-15 addMarketplace 调用形状 {app, source}（对齐 plugin_manager.rs:71-77）");
    check(/Api\.invoke\("remove_plugin_marketplace", \{ app: page\.appType, name: market\.name \}\)/.test(qml),
          "L1-16 removeMarketplace 调用形状 {app, name}（对齐 :79-85）");
    check(/onClicked: page\.addMarketplace\(\)/.test(qml)
              && /page\.removeMarketplace\(page\._removeMarketTarget\)/.test(qml),
          "L1-17 两个按钮已接到对应函数");
    check(/visible: marketCard\.market\.removable !== false/.test(qml),
          "L1-18 removable=false 的市场不给移除按钮");
    check(/confirmRemoveMarketTitle/.test(qml) && /confirmRemoveMarketBody/.test(qml),
          "L1-19 移除前走确认框，文案键已在仓");
    check(/page\.view === "marketplaces"/.test(qml)
              && /switchView\("marketplaces"\)/.test(qml),
          "L1-20 第三视图存在且有入口");
    // 失败时保留输入内容（上游 addMarketplace :468-470）
    const failBranch = qml.slice(qml.indexOf("function addMarketplace"));
    const failBody = failBranch.slice(0, failBranch.indexOf("\n    }\n"));
    check(/page\.marketSourceInput = ""/.test(failBody.split(".catch")[0])
              && !/marketSourceInput = ""/.test(failBody.split(".catch")[1] || ""),
          "L1-21 添加成功才清空输入，失败保留（让用户改了再试）");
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
const GUARD_EXPECTED = 39;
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