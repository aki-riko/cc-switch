// V1.3 P 批冒烟：prompts 页 P2（目标文件位置＋复制路径）/ P3（搜索）/ P4（17 应用）。
// 跑法：node tests/smoke/prompts-pbatch.mjs
// mock 走 node:vm 装载（与 smoke-v13-abatch.mjs 同一手法）；QML 侧用源码形状断言。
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
    ctx.installMock(ctx.Api);
    const hookNames = ["setFileLocationError", "openFolderCalls", "copyTextCalls",
                       "promptAppsSnapshot", "resetPromptsMock",
                       // V1.3 P1 批
                       "setFileContent", "setFileContentError", "importCalls"];
    const exposedExpr = "({" + hookNames.map((n) => n + ": typeof " + n
        + " === 'function' ? " + n + " : null").join(", ") + "})";
    return { regs, ctx, exposed: vm.runInContext(exposedExpr, ctx) };
}

const m = loadMock("qml/pages/prompts/mock.js");
const qml = readFileSync(ROOT + "qml/pages/prompts/PromptsPage.qml", "utf8");
const appsJs = readFileSync(ROOT + "qml/pages/prompts/promptApps.js", "utf8");

// ==================== P4：17 个应用 tab ====================
{
    const ids = m.exposed.promptAppsSnapshot();
    check(ids.length === 17, "P4-1 mock 认得 17 个应用（实得 " + ids.length + "）");
    // 与 catalog 的 APP_IDS_WITH.prompts 完全一致（顺序也一致）
    const catIds = JSON.parse(readFileSync(ROOT + "shared/catalog/appSpecs.json", "utf8"))
        .APP_IDS_WITH.prompts;
    check(JSON.stringify(catIds) === JSON.stringify(ids),
          "P4-2 mock 清单与 shared/catalog/appSpecs.json 的 APP_IDS_WITH.prompts 逐位一致");
    // promptApps.js（QML 侧静态内嵌）与 mock 侧、catalog 三方一致
    const aCtx = {};
    vm.createContext(aCtx);
    vm.runInContext(appsJs.replace(/^\.pragma library\s*$/m, ""), aCtx);
    const embedIds = aCtx.promptApps.map((p) => p.key);
    check(JSON.stringify(embedIds) === JSON.stringify(catIds),
          "P4-3 promptApps.js 的 key 序列与 catalog 逐位一致");
    check(aCtx.promptApps.every((p) => typeof p.text === "string" && p.text !== ""),
          "P4-4 每条都有非空显示名");
    // 显示名照上游 AppGlyph.tsx 的品牌名（不翻译）
    check(aCtx.displayName("claude") === "Claude Code"
              && aCtx.displayName("copilot") === "GitHub Copilot CLI"
              && aCtx.displayName("gemini") === "Gemini CLI",
          "P4-5 显示名与上游 APP_DISPLAY_NAME 一致（AppGlyph.tsx:7-27）");
    check(aCtx.displayName("not-an-app") === "not-an-app",
          "P4-6 未知 id 原样返回（照 MCP 页 _appName 同款约定）");
    check(aCtx.indexOfApp("qoder") === 16 && aCtx.indexOfApp("nope") === -1,
          "P4-7 indexOfApp 正确（末位 16／未知 -1）");
    // 每个 app key 都能被 backend AppType::from_str 接受（规范小写形）
    const modSrc = readFileSync(ROOT + "backend/src/app_config.rs", "utf8");
    const bad = ids.filter((id) => !new RegExp('"' + id + '"').test(modSrc));
    check(bad.length === 0,
          "P4-8 全部 17 个 key 命中 AppType::from_str 的字面量"
          + (bad.length ? "，未命中：" + bad.join(",") : ""));
    // mock 对每个应用都能回一个 map（不抛错）
    let threwApp = null;
    for (const id of ids) {
        try { m.regs.get_prompts({ app: id }); } catch (e) { threwApp = id + ":" + e.message; break; }
    }
    check(threwApp === null, "P4-9 17 个应用逐个 get_prompts 都不抛错"
          + (threwApp ? "，首个失败 " + threwApp : ""));
    // 空 map 是常态（不为凑数造假数据）
    const emptyCount = ids.filter((id) => Object.keys(m.regs.get_prompts({ app: id })).length === 0).length;
    check(emptyCount >= 13, "P4-10 空 map 应用占多数（≥13 个，实得 " + emptyCount + "）");
    // QML 侧接线
    check(/import "\.\/promptApps\.js" as PromptApps/.test(qml)
              && /PromptApps\.promptApps/.test(qml),
          "P4-11 PromptsPage 引入并使用 PromptApps.promptApps");
    check(!/\{ key: "claude", text: "Claude" \}/.test(qml),
          "P4-12 旧的三应用硬编码已从页面移除");
    // 切换语义不变：onActivated → currentApp；onCurrentAppChanged → refresh()
    check(/onActivated: function \(index\)/.test(qml) && /page\.currentApp = item\.key/.test(qml),
          "P4-13 下拉切换写回 currentApp");
    check(/onCurrentAppChanged: refresh\(\)/.test(qml),
          "P4-14 切应用仍触发 refresh（丢弃过期请求的逻辑保留）");
}

// ==================== P3：搜索过滤 ====================
{
    // 把 QML 里的 _filtered 谓词抠出来在 vm 里真跑（不靠读代码断言）
    const start = qml.indexOf("function _filtered()");
    check(start >= 0, "P3-1 找到 _filtered 定义");
    let depth = 0, end = -1;
    for (let i = start; i < qml.length; ++i) {
        if (qml[i] === "{") depth++;
        else if (qml[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    const fnSrc = qml.slice(start, end);
    const prompts = [
        { id: "p-team-style", name: "团队编码规范", description: "仓库统一约定",
          content: "# 规范\n注释只写 why" },
        { id: "p-review", name: "评审清单", content: "边界条件、错误处理" },
        { id: "p-mixed", name: "AlphaBeta", description: "", content: "XYZ body" },
    ];
    const mk = (query) => {
        const c = { page: { searchQuery: query, prompts: prompts } };
        vm.createContext(c);
        vm.runInContext(fnSrc.replace("page.searchQuery", "page.searchQuery")
            .replace(/page\.prompts/g, "page.prompts"), c);
        return c._filtered();
    };
    check(mk("").length === 3 && mk("   ").length === 3,
          "P3-2 空/纯空格查询返回全部（上游 :35-36 同语义）");
    check(mk("评审").length === 1 && mk("评审")[0].id === "p-review",
          "P3-3 按 name 命中");
    check(mk("团队编码规范").length === 1, "P3-4 按 name 中文命中");
    check(mk("仓库统一约定").length === 1, "P3-5 按 description 命中");
    check(mk("边界条件").length === 1, "P3-6 按 content 命中");
    check(mk("p-review").length === 1, "P3-7 按 id 命中");
    check(mk("alphabeta").length === 1, "P3-8 大小写不敏感（toLowerCase）");
    check(mk("  评审  ").length === 1, "P3-9 前后空格被 trim 掉");
    check(mk("xyz body").length === 1, "P3-10 content 多词子串命中");
    check(mk("完全不存在的词").length === 0, "P3-11 零命中返回空数组（搜索空结果场景）");
    check(mk("XYZ BODY").length === 1, "P3-12 大写查询照样命中小写内容");
    // 上游 filterPromptEntries 是 some(...)：一个字段命中即保留，不重复计数
    const both = mk("注释只写 why");
    check(both.length === 1 && both[0].id === "p-team-style",
          "P3-13 单条只计一次（break 语义等价于上游 some）");

    // QML 接线与 i18n 键
    check(/readonly property var visiblePrompts: _filtered\(\)/.test(qml),
          "P3-14 visiblePrompts 绑定到 _filtered");
    check(/model: page\.visiblePrompts/.test(qml),
          "P3-15 Repeater 迭代过滤后的集合");
    // 只看代码不看注释：剥掉 // 行注释后再断言（注释里特意提了旧写法 page.prompts[index]）
    const qmlCode = qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    check(/item\.modelData/.test(qmlCode) && !/page\.prompts\[index\]/.test(qmlCode),
          "P3-16 delegate 用 modelData 而非旧下标（过滤后下标不再对应；按去注释后的代码判）");
    check(/Theme\.I18n\.tr\("prompts\.searchPlaceholder"/.test(qml)
              && /Theme\.I18n\.fmt\("prompts\.searchFound"/.test(qml)
              && /Theme\.I18n\.fmt\("prompts\.noSearchResults"/.test(qml),
          "P3-17 三个文案键走仓内既有 i18n（searchPlaceholder/searchFound/noSearchResults）");
    check(/prompts\.clearSearch/.test(qml) && /page\.searchQuery = ""/.test(qml),
          "P3-18 清除按钮清空查询并复位输入框");
    // 零命中时主区隐藏、空态文案不抢话
    check(/visible: page\.loadError === "" && page\.visiblePrompts\.length > 0/.test(qml),
          "P3-19 主区可见性改用 visiblePrompts（零命中即整块隐藏）");
}

// ==================== P2：目标文件位置＋复制路径 ====================
{
    m.exposed.resetPromptsMock();
    const loc = m.regs.get_prompt_file_location({ app: "claude" });
    check(typeof loc.path === "string" && typeof loc.displayPath === "string",
          "P2-1 get_prompt_file_location 回 {path, displayPath}（camelCase 键名，"
          + "backend commands/prompt.rs:73-78 rename_all=\"camelCase\"）");
    check(!("display_path" in loc), "P2-2 不含 snake_case 的 display_path 键");
    const loc2 = m.regs.get_prompt_file_location({ app: "codex" });
    check(loc2.path !== loc.path, "P2-3 逐应用路径不同（切应用后位置跟着变）");

    m.regs.open_prompt_folder({ app: "gemini" });
    check(JSON.stringify(m.exposed.openFolderCalls()) === '["gemini"]',
          "P2-4 open_prompt_folder 记录调用应用且返回真值语义");
    let threw = null;
    try { m.regs.open_prompt_folder({ app: "not-an-app" }); } catch (e) { threw = e.message; }
    check(threw !== null, "P2-5 未知应用在 open_prompt_folder 抛错（不静默）");

    m.regs.copy_text_to_clipboard({ text: "C:/x/prompt.md" });
    check(JSON.stringify(m.exposed.copyTextCalls()) === '["C:/x/prompt.md"]',
          "P2-6 copy_text_to_clipboard 入参键为 text");
    threw = null;
    try { m.regs.copy_text_to_clipboard({}); } catch (e) { threw = e.message; }
    check(threw !== null, "P2-7 copy_text_to_clipboard 缺 text 抛错");

    // 降级路径：取位置失败 → 页面 fileLocation=null → 两个按钮 enabled=false
    m.exposed.setFileLocationError("宿主未就绪");
    threw = null;
    try { m.regs.get_prompt_file_location({ app: "claude" }); } catch (e) { threw = e.message; }
    check(threw === "宿主未就绪", "P2-8 注入错误时 get_prompt_file_location reject 原文");
    m.exposed.resetPromptsMock();

    // QML 接线
    check(/Api\.invoke\("get_prompt_file_location", \{ app: app \}\)/.test(qml),
          "P2-9 页面调 get_prompt_file_location {app}");
    check(/Api\.invoke\("open_prompt_folder", \{ app: app \}\)/.test(qml),
          "P2-10 页面调 open_prompt_folder {app}");
    // 复制的是完整 path，不是 displayPath 的 ~ 缩写形（上游 usePromptPageCommon.ts:43）
    check(/var text = String\(page\.fileLocation\.path\)/.test(qml)
              && !/copy_text_to_clipboard", \{ text: .*displayPath/.test(qml),
          "P2-11 复制的是 fileLocation.path（完整路径），非 displayPath");
    check(/enabled: !!page\.fileLocation/.test(qml)
              && /enabled: !!\(page\.fileLocation && page\.fileLocation\.path\)/.test(qml),
          "P2-12 位置未就绪时两个菜单项禁用（null 保护）");
    check(/Theme\.I18n\.tr\("prompts\.openFolder"/.test(qml)
              && /Theme\.I18n\.tr\("prompts\.copyFilePath"/.test(qml)
              && /Theme\.I18n\.fmt\("prompts\.copiedPath"/.test(qml),
          "P2-13 文案走既有 i18n 键（openFolder/copyFilePath/copiedPath）");
}

// ==================== P1：导入现有内容（三态判定＋命令）====================
{
    m.exposed.resetPromptsMock();
    // ---- 文件名表照上游 promptUtils.tsx:14-34（含未列出应用回退 AGENTS.md）----
    const aCtx = {};
    vm.createContext(aCtx);
    vm.runInContext(readFileSync(ROOT + "qml/pages/prompts/promptApps.js", "utf8")
                    .replace(/^\.pragma library\s*$/m, ""), aCtx);
    check(aCtx.promptFileName("claude") === "CLAUDE.md"
              && aCtx.promptFileName("gemini") === "GEMINI.md"
              && aCtx.promptFileName("hermes") === "SOUL.md"
              && aCtx.promptFileName("copilot") === "copilot-instructions.md"
              && aCtx.promptFileName("workbuddy") === "MEMORY.md"
              && aCtx.promptFileName("codebuddy") === "CODEBUDDY.md",
          "P1-1 六个特例文件名与上游 PROMPT_FILE_NAME 一致");
    // dsh/agy/zcode/qoder 上游表里没有 → 回退 AGENTS.md（照抄不自行推断）
    check(aCtx.promptFileName("dsh") === "AGENTS.md"
              && aCtx.promptFileName("qoder") === "AGENTS.md"
              && aCtx.promptFileName("whatever") === "AGENTS.md",
          "P1-2 未列出的应用回退 AGENTS.md（上游 `?? \"AGENTS.md\"` 同语义）");

    // ---- 三态判定的谓词从 QML 源码抠出来真跑 ----
    const qml2 = readFileSync(ROOT + "qml/pages/prompts/PromptsPage.qml", "utf8");
    const startIdx = qml2.indexOf("function _importReason()");
    check(startIdx >= 0, "P1-3 找到 _importReason 定义");
    let d = 0, endIdx = -1;
    for (let i = startIdx; i < qml2.length; ++i) {
        if (qml2[i] === "{") d++;
        else if (qml2[i] === "}") { d--; if (d === 0) { endIdx = i + 1; break; } }
    }
    const reasonSrc = qml2.slice(startIdx, endIdx);
    const runReason = (fileContent, prompts, app) => {
        const c = {
            page: { fileContent: fileContent, prompts: prompts || [] },
            Theme: { I18n: { tr: (k) => "[" + k + "]",
                             fmt: (k, v) => JSON.stringify([k, v]) } },
            PromptApps: aCtx,
            console,
        };
        // QML 里 currentApp 是无 id 限定符的根成员；vm 上下文需平铺同名绑定
        c.currentApp = app || "claude";
        vm.createContext(c);
        vm.runInContext(reasonSrc, c);
        return c._importReason();
    };
    const sample = [{ id: "p-x", name: "既有那条", content: "同一份正文\n" }];
    let r;
    r = runReason(null, []);
    check(JSON.parse(r)[0] === "prompts.importReason.missing"
              && JSON.parse(r)[1].file === "CLAUDE.md",
          "P1-4 文件不存在 → importReason.missing（带文件名 CLAUDE.md）");
    r = runReason("   \n  ", []);
    check(JSON.parse(r)[0] === "prompts.importReason.empty"
              && JSON.parse(r)[1].file === "CLAUDE.md",
          "P1-5 纯空白内容 → importReason.empty");
    r = runReason("同一份正文", sample);
    check(JSON.parse(r)[0] === "prompts.importReason.duplicate"
              && JSON.parse(r)[1].name === "既有那条",
          "P1-6 与库里某条正文全等 → duplicate（带那条的名字；两端 trim 后比对）");
    r = runReason("全新内容", sample);
    check(r === "", "P1-7 三态都不命中 → 空串（按钮可点、无提示）");
    r = runReason(undefined, []);
    check(JSON.parse(r)[0] === "prompts.importReason.missing",
          "P1-8 undefined 内容与 null 同判为 missing");
    // duplicate 用 p.name || p.id 兜底
    r = runReason("X", [{ id: "fallback-id", name: "", content: "X" }]);
    check(JSON.parse(r)[1].name === "fallback-id",
          "P1-9 duplicate 名字缺失时回退用 id（照上游 name: duplicate[1].name 的兜底意图）");

    // ---- 命令契约 ----
    m.exposed.setFileContent(null, false);
    let out = m.regs.get_current_prompt_file_content({ app: "claude" });
    check(out === null, "P1-10 文件不存在时 get_current_prompt_file_content 回 null（backend Ok(None)）");
    let threw = null;
    try { m.regs.import_prompt_from_file({ app: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null, "P1-11 文件不存在时导入抛错（不静默成功）");

    m.exposed.setFileContent("# 新内容\n", true);
    out = m.regs.get_current_prompt_file_content({ app: "claude" });
    check(out === "# 新内容\n", "P1-12 文件存在时回原文字符串");
    const before = Object.keys(m.regs.get_prompts({ app: "claude" })).length;
    const newId = m.regs.import_prompt_from_file({ app: "claude" });
    check(typeof newId === "string" && /^imported-\d+$/.test(newId),
          "P1-13 返回**新条目 id**（形如 imported-<序号>），不是内容字符串——backend prompt.rs:256 Ok(id)");
    const after = m.regs.get_prompts({ app: "claude" });
    check(Object.keys(after).length === before + 1 && after[newId],
          "P1-14 导入后库里多一条且键就是返回的 id");
    check(after[newId].enabled === false && typeof after[newId].content === "string",
          "P1-15 新条目 enabled:false（后端 Prompt{enabled:false}，prompt.rs:252）");
    check(JSON.stringify(m.exposed.importCalls()) === '["claude"]',
          "P1-16 入参键为 app");

    m.exposed.setFileContentError("读文件失败");
    threw = null;
    try { m.regs.get_current_prompt_file_content({ app: "claude" }); }
    catch (e) { threw = e.message; }
    check(threw === "读文件失败", "P1-17 注入错误时整条 reject 原文");
    m.exposed.resetPromptsMock();

    // ---- QML 接线 ----
    check(/Api\.invoke\("get_current_prompt_file_content", \{ app: app \}\)/.test(qml2),
          "P1-18 页面调 get_current_prompt_file_content {app}");
    check(/Api\.invoke\("import_prompt_from_file", \{ app: app \}\)/.test(qml2),
          "P1-19 页面调 import_prompt_from_file {app}");
    check(/PromptApps\.promptFileName\(page\.currentApp\)|PromptApps\.promptFileName\(currentApp\)/.test(qml2),
          "P1-20 「导入当前的 <文件名>」的文件名走 promptFileName()");
    check(/Theme\.I18n\.fmt\("prompts\.toast\.imported"/.test(qml2),
          "P1-21 成功文案走 prompts.toast.imported");
    // 首屏不闪「不存在」：未取过一轮前 _importReasonText 返回空
    check(/function _importReasonText\(\)/.test(qml2)
              && /if \(!page\._fileContentLoaded\) return ""/.test(qml2),
          "P1-22 首屏保护：文件原文未取到前不显示原因（避免闪「不存在」）");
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
const GUARD_EXPECTED = 68;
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