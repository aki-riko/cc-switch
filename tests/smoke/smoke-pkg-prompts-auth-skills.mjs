// PKG-prompts / PKG-auth / PKG-skills 语义控件替换冒烟（2026-12-25，指挥官派单）。
// 断言两类：A. 共用件契约（沿用 providers 试点已验证面）；B. 三包替换点位结构断言——
// 文案逐字保留、可见性条件不变、重试接线不变、豁免注释在位。
// 全部为源码文本断言（与本仓既有冒烟同法）；真机行为由 route-smoke judge 佐证。
// 跑法：node tests/smoke/pkg-prompts-auth-skills.mjs
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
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

const pp = readFileSync(ROOT + "qml/pages/prompts/PromptsPage.qml", "utf8");
const pf = readFileSync(ROOT + "qml/pages/prompts/PromptFormDialog.qml", "utf8");
const ap = readFileSync(ROOT + "qml/pages/auth/AuthPage.qml", "utf8");
const ld = readFileSync(ROOT + "qml/pages/auth/LoginDialog.qml", "utf8");
const sp = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8");
const sr = readFileSync(ROOT + "qml/pages/skills/SkillRestoreDialog.qml", "utf8");
const sd = readFileSync(ROOT + "qml/pages/skills/SkillRepoDialog.qml", "utf8");

// ==================== A. 共用件契约（回归护栏：本轮未改共用件，防漂移） ====================
{
    const notice = readFileSync(ROOT + "qml/components/AppErrorNotice.qml", "utf8");
    check(/severity:\s*"error"/.test(notice), "A1 AppErrorNotice severity=error 写死");
    check(/duration:\s*0/.test(notice) && /closable:\s*false/.test(notice), "A2 常驻不可手关口径未漂移");
    check(/property string retryText/.test(notice) && /signal retryRequested\(\)/.test(notice), "A3 retryText/retryRequested 契约在位");
}

// ==================== B. PKG-prompts ====================
{
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,220}visible: page\.loadError !== ""/.test(pp),
          "P1 PromptsPage 错误条走 AppErrorNotice 且可见性条件不变");
    // 审计①后：机器原文拆入 detail（PromptsPage loadError ← :75/:542 catch）
    check(pp.includes('message: "加载提示词失败"') && pp.includes("detail: page.loadError"),
          "P2 提示句留 message、loadError 原文进 detail（审计①拆分后口径）");
    check(/retryText: "重试"/.test(pp) && /onRetryRequested: page\.refresh\(\)/.test(pp),
          "P3 重试按钮接回原 page.refresh()");
    check(/delegate: Components\.AppCard\s*\{/.test(pp),
          "P4 列表卡 delegate → AppCard");
    check(/clickEnabled: true[\s\S]{0,200}onClicked: page\.selectedId = item\.prompt\.id/.test(pp),
          "P5 选中点击接线不变（MouseArea→Card.clicked 同一赋值目标）");
    check(!/radius: Fluent\.Enums\.radius\.medium/.test(pp.split("Repeater")[1] || ""),
          "P6 卡片容器 radius 手拼已清（剩 pill 徽标豁免）");
    check(/card-exempt[\s\S]{0,160}radius: Fluent\.Enums\.radius\.pill/.test(pp),
          "P7 「已启用」pill 徽标带 card-exempt 注释");
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,160}message: root\.errorMessage/.test(pf)
              && !/^\s*retryText:/m.test(pf),
          "P8 PromptFormDialog 错误条走共用件且无重试（原本就无）");
    check(/import "\.\.\/\.\.\/components" as Components/.test(pf),
          "P9 PromptFormDialog 已补 components import");
}

// ==================== C. PKG-auth ====================
{
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,220}visible: page\.loadError !== ""/.test(ap),
          "C1 AuthPage 错误条走 AppErrorNotice 且可见性不变");
    // 审计①后：AuthPage loadError ← :134 catch ⇒ 拆 detail
    check(ap.includes('message: "加载授权状态失败"') && ap.includes("detail: page.loadError"),
          "C2 提示句留 message、loadError 原文进 detail（审计①拆分后口径）");
    check(/retryText: "重试"[\s\S]{0,60}onRetryRequested: page\.refresh\(\)/.test(ap),
          "C3 重试接线不变");
    check(/delegate: Components\.AppCard\s*\{[\s\S]{0,300}readonly property var account/.test(ap),
          "C4 账号卡 delegate → AppCard 且 account 属性保留");
    check(!/clickEnabled/.test(ap.split("delegate: Components.AppCard")[1]?.slice(0, 400) || "x"),
          "C5 账号卡原本无点击区 ⇒ 未加 clickEnabled（行为不变）");
    const pills = (ap.match(/card-exempt[^]*?radius: Fluent\.Enums\.radius\.pill/g) || []).length;
    check(pills === 2, `C6 两枚 pill 徽标（默认/需要重新登录）均带 card-exempt 注释（实得 ${pills}）`);
    check(ld.includes('"登录失败：" + root.errorMessage'), "C7 LoginDialog 主文案逐字保留");
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,200}retryText: "重试"[\s\S]{0,80}onRetryRequested: root\.startLogin\(\)/.test(ld),
          "C8 LoginDialog 重试经 retryText 接回 startLogin()");
    check(/Fluent\.Button \{ text: "关闭"; onClicked: root\.cancelFlow\(\) \}/.test(ld),
          "C9 「关闭」按钮保持共用件外原样（双动作都保留）");
    check(/visible: root\.phase === "error"/.test(ld), "C10 error 分支可见性条件不变");
}

// ==================== D. PKG-skills ====================
{
    check(/delegate: Components\.AppCard\s*\{[\s\S]{0,200}readonly property var hit/.test(sp),
          "D1 ssh 命中卡 delegate → AppCard");
    check(/onClicked: control\.requestInstall\(\{\s*key: sshDelegate\.hit\.key/.test(sp),
          "D2 安装点击接线不变（同目标函数与参数）");
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,160}message: control\._sshError/.test(sp)
              && !/retryText/.test(sp.split("_sshError")[1]?.slice(0, 200) || "x"),
          "D3 SkillsPage sshError 走共用件且无重试（原本就无）");
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,160}message: control\._formError/.test(sd)
              && /Components\.AppErrorNotice\s*\{[\s\S]{0,160}message: control\._tokenError/.test(sd),
          "D4 SkillRepoDialog 两处表单错误均走共用件");
    check(/card-exempt[\s\S]{0,120}radius: Fluent\.Enums\.radius\.small/.test(sr),
          "D5 SkillRestoreDialog 列表行 radius 带 card-exempt 注释（透明行+分隔线形态非卡片）");
    // EmptyState 既有用法未被误动。2026-12-27 B 案单列化：detailPane 删除连带其
    // 内 EmptyState（原第二处）消失，空态一处保留 ⇒ 期望值 2→1（源码为权威）。
    check((sp.match(/Components\.EmptyState\s*\{/g) || []).length === 1,
          "D6 SkillsPage 空态 EmptyState 保留（B 案后仅一处，detailPane 处已随重构删除）");
}

console.log(`\n${failures === 0 ? "ALL_OK" : "FAILURES=" + failures}  guard=${__guardCount}`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
// 28＝运行实测执行数（2026-12-25 复核），同目录 .guard-count 文件同值。
// 无删断言；28 个 check( 调用点全部可达（无循环少跑）。
const GUARD_EXPECTED = 28;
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
        // ⚠ 行尾 \r 必须显式吃掉：本文件是 CRLF（工具写入），JS 的 $ 只锚串尾，
        //   /\/\/.*$/ 对 "…\r" 行**不匹配**（$ 前还有 \r）⇒ 注释剥不掉、三条
        //   锚点注释被当死代码误报 GUARD-FAIL（2026-12-27 实测）。加 \r? 修正。
        .map((l) => l.replace(new RegExp("//.*\\r?$"), "").trim())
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