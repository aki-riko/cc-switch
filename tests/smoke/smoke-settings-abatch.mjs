// data 规划 A 类 settings 批冒烟：mock 十命令 + save 伴随链路 + 失败回滚。
// 跑法：node tests/smoke/settings-abatch.mjs
// 教训沿用（上一轮 5 FAIL 根因）：**单闭包**——只 new Function 一次，所有场景
// 开关经暴露出的 setter 操作同一份模块变量，避免多闭包副本与共享 registry 分家。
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

const src = readFileSync(ROOT + "qml/pages/settings/mock.js", "utf8")
    .replace(/^\.pragma library\s*$/m, "");

// ---- 单闭包：暴露全部场景开关（getter/setter 都指向同一模块作用域）----
const factory = new Function("Api", src + `
ensureRegistered(Api);
return {
    // 读快照
    get data() { return JSON.parse(JSON.stringify(_data)); },
    get rectifier() { return JSON.parse(JSON.stringify(_rectifier)); },
    get optimizer() { return JSON.parse(JSON.stringify(_optimizer)); },
    get privacyFilter() { return JSON.parse(JSON.stringify(_privacyFilter)); },
    get appModeCalls() { return _appModeCalls.slice(); },
    get configDirCalls() { return _configDirCalls.slice(); },
    get pluginCalls() { return _pluginCalls.slice(); },
    get applySkipCalls() { return _applySkipCalls.slice(); },
    get hasUnifyBackup() { return _hasUnifyBackup; },
    set hasUnifyBackup(v) { _hasUnifyBackup = v; },
    get codexDiskBytes() { return _codexDiskBytes; },
    set codexDiskBytes(v) { _codexDiskBytes = v; },
    get dirOverrides() { return JSON.parse(JSON.stringify(_dirOverrides)); },
    set dirOverrides(v) { _dirOverrides = JSON.parse(JSON.stringify(v)); },
    // 场景开关
    set cfgPanelMode(v) { _cfgPanelMode = v; },
    set configDirMode(v) { _configDirMode = v; },
    setRectifier(v) { _rectifier = v; },
    setOptimizer(v) { _optimizer = v; },
    setPrivacyFilter(v) { _privacyFilter = v; },
    resetPluginCalls() { _pluginCalls.length = 0; },
    resetApplySkip() { _applySkipCalls.length = 0; },
    resetAppModeCalls() { _appModeCalls.length = 0; },
    resetConfigDirCalls() { _configDirCalls.length = 0; }
};`);

const regs = {};
const h = factory({ registerMock: (n, f) => { regs[n] = f; } });

// ==================== 1. get_app_mode ====================
check(typeof regs.get_app_mode === "function", "get_app_mode 已注册");
{
    h.resetAppModeCalls();
    const v = regs.get_app_mode({ appType: "claude" });
    check(v.mode === "route" && v.routeProviderId === "claude-official",
          "get_app_mode(claude) → route+routeProviderId");
    const d = regs.get_app_mode({ appType: "gemini" });
    check(d.mode === "direct", "get_app_mode(gemini) → direct");
    const unknown = regs.get_app_mode({ appType: "opencode" });
    check(unknown.mode === "direct", "未列应用回落 direct（上游 useQueries 缺省等价）");
    let threw = false;
    try { regs.get_app_mode({ app: "claude" }); } catch (e) { threw = true; }
    check(threw, "缺 appType 键抛错（不是 app）");
    check(h.appModeCalls[0] === "claude", "入参记录 appType");
    h.cfgPanelMode = "reject";
    threw = false;
    try { regs.get_app_mode({ appType: "claude" }); } catch (e) { threw = true; }
    check(threw, "reject 态抛错");
    h.cfgPanelMode = "ok";
}

// ==================== 2. get_config_dir ====================
check(typeof regs.get_config_dir === "function", "get_config_dir 已注册");
{
    h.resetConfigDirCalls();
    const r = regs.get_config_dir({ app: "claude" });
    check(r && typeof r.path === "string" && r.path.endsWith(".claude"),
          "host 形状 {path}：" + JSON.stringify(r));
    const cd = regs.get_config_dir({ app: "claude-desktop" });
    check(cd.path.includes("Claude-3p/configLibrary"), "claude-desktop 子目录映射");
    h.dirOverrides = { claude: "Z:\\overridden" };
    const ov = regs.get_config_dir({ app: "claude" });
    check(ov.path === "Z:\\overridden", "覆盖值优先于默认目录");
    h.dirOverrides = {};
    let threw = false;
    try { regs.get_config_dir({}); } catch (e) { threw = true; }
    check(threw, "缺 app 抛错");
}

// ==================== 3. 三配置面板 get/set + 失败回滚语义 ====================
check(typeof regs.get_rectifier_config === "function"
      && typeof regs.set_rectifier_config === "function",
      "rectifier get/set 均已注册（set 为 mock 顶替——backend 未注册）");
check(typeof regs.get_optimizer_config === "function"
      && typeof regs.set_optimizer_config === "function", "optimizer get/set 已注册");
check(typeof regs.get_privacy_filter_config === "function"
      && typeof regs.set_privacy_filter_config === "function", "privacy get/set 已注册");
{
    const rc = regs.get_rectifier_config();
    check(rc.enabled === true && rc.requestMediaHeuristic === true,
          "rectifier 默认值照 types.rs（四子开关 default_true）");
    const oc = regs.get_optimizer_config();
    check(oc.enabled === false && oc.thinkingOptimizer === true,
          "optimizer 默认值照 types.rs（enabled=false 两子 true）");
    const pc = regs.get_privacy_filter_config();
    check(pc.enabled === false && pc.filterToolResults === false,
          "privacy 默认值照 types.rs（两键 false）");
    // set 写路径：整对象回传、字段全落
    regs.set_rectifier_config({ config: { enabled: false, requestThinkingSignature: false,
        requestThinkingBudget: true, requestMediaFallback: false,
        requestMediaHeuristic: true } });
    const after = regs.get_rectifier_config();
    check(after.enabled === false && after.requestThinkingSignature === false
          && after.requestMediaHeuristic === true, "set_rectifier 整对象写入生效");
    // reject 态（QML 侧据此回滚）
    h.cfgPanelMode = "reject";
    let threw = false;
    try { regs.set_optimizer_config({ config: regs.get_optimizer_config() }); }
    catch (e) { threw = true; }
    check(threw, "set_optimizer reject 态抛错 ⇒ QML 回滚分支可达");
    threw = false;
    try { regs.set_privacy_filter_config({ config: {} }); } catch (e) { threw = true; }
    check(threw, "set_privacy reject 态抛错");
    h.cfgPanelMode = "ok";
    let threw2 = false;
    try { regs.set_rectifier_config({}); } catch (e) { threw2 = true; }
    check(threw2, "set_rectifier 缺 config 抛错");
}

// ==================== 4. save 伴随链路（onboarding / plugin）====================
check(typeof regs.apply_claude_onboarding_skip === "function"
      && typeof regs.clear_claude_onboarding_skip === "function"
      && typeof regs.apply_claude_plugin_config === "function",
      "三 apply/clear 命令已注册");
check(typeof regs.get_current_provider === "function"
      && typeof regs.get_providers === "function",
      "plugin 开路径依赖的只读命令在 mock 内可用");
{
    // 开 onboarding skip
    regs.apply_claude_onboarding_skip();
    regs.clear_claude_onboarding_skip();
    check(h.applySkipCalls.join(",") === "on,off", "on/off 调用序列记录");
    h.resetApplySkip();
    // plugin 关路径：恒 official:true
    regs.apply_claude_plugin_config({ official: true });
    check(h.pluginCalls.length === 1 && h.pluginCalls[0].official === true,
          "关路径 {official:true}");
    h.resetPluginCalls();
    // plugin 开路径复刻（QML syncClaudePluginCompanion 同构）：
    const currentId = regs.get_current_provider({ app: "claude" });
    check(currentId === "claude-official", "get_current_provider 返回裸 id 字符串");
    const all = regs.get_providers({ app: "claude" });
    const isOfficial = !!(all[currentId] && all[currentId].category === "official");
    check(isOfficial === true, "category 判定 official=true");
    regs.apply_claude_plugin_config({ official: isOfficial });
    check(h.pluginCalls[0].official === true, "开路径按当前供应商 category 传参");
    h.resetPluginCalls();
    // 当前供应商为 custom 时应传 false
    let threw = false;
    try { regs.apply_claude_plugin_config({}); } catch (e) { threw = true; }
    check(threw, "缺 official 布尔抛错");
    // reject 态
    h.cfgPanelMode = "reject";
    threw = false;
    try { regs.apply_claude_onboarding_skip(); } catch (e) { threw = true; }
    check(threw, "apply_onboarding reject 态抛错 ⇒ toast 分支可达");
    h.cfgPanelMode = "ok";
}

// ==================== 5. Codex：磁盘占用 + 备份探测 ====================
check(typeof regs.get_codex_sessions_disk_usage === "function"
      && typeof regs.has_codex_unify_history_backup === "function",
      "codex 两新命令已注册");
{
    check(typeof regs.get_codex_sessions_disk_usage() === "number",
          "磁盘占用返回 number（字节）");
    h.codexDiskBytes = 2097152;
    check(regs.get_codex_sessions_disk_usage() === 2097152, "占用值可切换（冒烟断言用）");
    h.codexDiskBytes = 1048576;
    h.hasUnifyBackup = false;
    check(regs.has_codex_unify_history_backup() === false, "备份探测 false 态");
    h.hasUnifyBackup = true;
    check(regs.has_codex_unify_history_backup() === true, "备份探测 true 态");
    h.cfgPanelMode = "reject";
    let threw = false;
    try { regs.get_codex_sessions_disk_usage(); } catch (e) { threw = true; }
    check(threw, "磁盘占用 reject 态抛错 ⇒ QML catch(()=>null) 分支可达");
    h.cfgPanelMode = "ok";
}

// ==================== 6. _data 新增字段（save 载荷键）====================
{
    const d = h.data;
    check(d.enableClaudePluginIntegration === false
          && d.skipClaudeOnboarding === false, "两 Claude 开关初值 false");
    check(d.unifyCodexSessionHistory === false
          && d.unifyCodexMigrateExisting === null,
          "unify 两键初值 false/null（Option<bool> 语义）");
    // save_settings 整对象替换后保留新键
    d.skipClaudeOnboarding = true;
    regs.save_settings({ settings: d });
    check(h.data.skipClaudeOnboarding === true, "save_settings 保留新键");
    h.data.skipClaudeOnboarding = false;
}

console.log("\n==== " + pass + " passed, " + fail + " failed ====");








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
const GUARD_EXPECTED = 40;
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
process.exit(fail ? 1 : 0);