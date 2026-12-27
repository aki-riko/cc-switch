// 审计①②执行冒烟（2026-12-25，指挥官立项裁定）。
//
// 覆盖三块：
//   A. 审计①第一步的来源判定证据（每处的赋值点行号存在且形态为机器原文/用户文案）；
//   B. 审计①第二步的改写契约：拆分的 7 处「提示句留 message＋原文进 detail」，
//      混源注记的 6 处「结构不变＋注释在位」；可见性与 retry 接线一字未动；
//   C. 审计②的两处改造：SkillsPage 卡片 → AppCard、RequestDetailDialog 错误块
//      → AppErrorNotice（标题句 message＋原文 detail）。
// 派单要求三类断言齐备：**文案、可见性、重试**。
//
// 跑法：node tests/smoke/audit-split.mjs
import { readFileSync } from "node:fs";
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
const rd = (f) => readFileSync(ROOT + "qml/pages/" + f + ".qml", "utf8");
const stripC = (src) => src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const F = {};
for (const k of ["apps/AppsPage", "apps/CliInstallSection", "auth/AuthPage",
                 "auth/LoginDialog", "prompts/PromptsPage", "prompts/PromptFormDialog",
                 "providers/ProvidersPage", "providers/ProviderFormDialog",
                 "sessions/SessionsPage", "mcp/McpPage", "skills/SkillsPage",
                 "skills/SkillRepoDialog", "usage/RequestDetailDialog"])
    F[k] = rd(k.replace("/", "/"));

// §13.9 改造：锚点定位＋花括号配平取块（替代固定字符窗口）。
// 逐行扫描（每行先 stripC），锚正则允许跨至多 4 行拼接匹配；命中后从该块首行
// 起做花括号配平，depth 回零即截出整块。返回 null 表示找不到锚或配平失败。
const braceBlock = (src, anchorRe) => {
    const lines = src.split("\n");
    let hit = -1;
    outer:
    for (let i = 0; i < lines.length; i++) {
        for (let w = 2; w <= 4; w++) {
            const seg = lines.slice(i, i + w).map((l) => stripC(l)).join("\n").trim();
            if (anchorRe.test(seg)) { hit = i; break outer; }
        }
    }
    if (hit < 0) return null;
    let depth = 0, started = false;
    for (let j = hit; j < lines.length; j++) {
        const code = stripC(lines[j]);
        if (!started && /^\s*[A-Z][A-Za-z0-9_.]*\s*\{/.test(code)) started = true;
        for (const ch of code) {
            if (ch === "{") depth++;
            else if (ch === "}") { depth--; if (depth === 0 && started) return lines.slice(hit, j + 1).join("\n"); }
        }
    }
    return null;
};

// ==================== A. 来源判定的证据行（源码可验） ====================
{
    // 机器原文路径必须是 catch(e).message / String(error) 形态
    const machineSites = [
        ["apps/AppsPage", /page\.loadError = e && e\.message \? e\.message : String\(e\);/],
        ["auth/AuthPage", /page\.loadError = e && e\.message \? e\.message : String\(e\);/],
        ["prompts/PromptsPage", /page\.loadError = e && e\.message \? e\.message : String\(e\);/],
        ["providers/ProvidersPage", /page\.loadError = e && e\.message \? e\.message : String\(e\);/],
        ["sessions/SessionsPage", /page\.detailError = e && e\.message \? e\.message : String\(e\);/],
    ];
    for (const [k, re] of machineSites)
        check(re.test(F[k]), "AV-A " + k + " 的错误变量确有 catch(e).message 赋值路径（机器原文判定依据）");
    check(/return String\(error && error\.message \? error\.message : error\)/.test(F["mcp/McpPage"]),
          "AV-B McpPage._errorText 是 String(e.message) 形态（_unreadableError 为机器原文的依据）");
    // 用户文案路径须仍在（这些处不拆的理由）
    check(F["auth/LoginDialog"].indexOf('"登录响应缺少 device_code"') >= 0
              && F["auth/LoginDialog"].indexOf('"登录已过期，请重试。"') >= 0,
          "AV-C LoginDialog 两处用户自写中文文案仍在 ⇒ 混源判定成立，不拆");
    check(F["prompts/PromptFormDialog"].indexOf('"名称必填"') >= 0,
          "AV-D PromptFormDialog「名称必填」校验文案仍在 ⇒ 混源，不拆");
    check(F["skills/SkillsPage"].indexOf('"至少输入两个字符"') >= 0,
          "AV-E SkillsPage ssh 校验文案仍在 ⇒ 混源，不拆");
    check(F["skills/SkillRepoDialog"].indexOf('skills.repo.httpsOnly') >= 0
              && F["skills/SkillRepoDialog"].indexOf('skills.repo.invalidUrl') >= 0,
          "AV-F SkillRepoDialog 两条 i18n 用户文案仍在 ⇒ 混源，不拆");
}

// ==================== B. 拆分处契约：文案／可见性／重试三类 ====================
{
    const splits = [
        ["apps/AppsPage", "加载失败", "page.loadError"],
        ["apps/CliInstallSection", "读取安装列表失败", "col.loadError"],
        ["auth/AuthPage", "加载授权状态失败", "page.loadError"],
        ["prompts/PromptsPage", "加载提示词失败", "page.loadError"],
        ["providers/ProvidersPage", "加载失败", "page.loadError"],
        ["sessions/SessionsPage", "加载会话列表失败", "page.loadError"],
        ["sessions/SessionsPage", "加载消息失败", "page.detailError"],
        ["mcp/McpPage", null, null],   // 「错误」标题句＋_unreadableError，单独断言
    ];
    for (const [k, prefix, orig] of splits) {
        if (prefix === null) continue;
        const src = F[k];
        check(new RegExp('message:\\s*"' + prefix + '"').test(src),
              "BV-1 [文案] " + k + " 提示句「" + prefix + "」独占 message（冒号后原文已移出）");
        check(new RegExp("detail:\\s*" + orig.replace(/\./g, "\\.")).test(src),
              "BV-2 [文案] " + k + " 原文 " + orig + " 进 detail");
        check(!new RegExp('message:[^\\n]*' + prefix + '[^\\n]*\\+').test(stripC(src)),
              "BV-3 [文案] " + k + " message 不再拼接原文（无 message+原变量 形态）");
    }
    check(/message: Theme\.I18n\.tr\("common\.error", "错误"\)\s*\n\s*detail: control\._unreadableError/.test(F["mcp/McpPage"]),
          "BV-4 [文案] McpPage 取失败提示：「错误」标题句留 message、_unreadableError 进 detail");
    // 可见性：拆分不得动任何 visible 条件
    const visCases = [
        ["apps/AppsPage", /visible: page\.loadError !== ""/],
        ["apps/CliInstallSection", /visible: col\.loadError !== ""/],
        ["auth/AuthPage", /visible: page\.loadError !== ""/],
        ["prompts/PromptsPage", /visible: page\.loadError !== ""/],
        ["providers/ProvidersPage", /visible: page\.loadError !== ""/],
        ["sessions/SessionsPage", /visible: page\.loadError !== ""/],
        ["mcp/McpPage", /visible: control\._unreadableError !== ""/],
    ];
    for (const [k, re] of visCases)
        check(re.test(F[k]), "BW-1 [可见性] " + k + " 的 visible 条件未被拆分改动");
    // 重试：原有 retryText/onRetryRequested 全部保留；原本无重试的仍无
    check(/onRetryRequested: page\.load\(\)/.test(F["apps/AppsPage"])
              && /onRetryRequested: page\.refresh\(\)/.test(F["auth/AuthPage"])
              && /onRetryRequested: page\.refresh\(\)/.test(F["prompts/PromptsPage"])
              && /onRetryRequested: page\.refresh\(\)/.test(F["providers/ProvidersPage"])
              && /onRetryRequested: page\.loadList\(\)/.test(F["sessions/SessionsPage"])
              && /onRetryRequested: page\.openSession\(page\.selectedSession\)/.test(F["sessions/SessionsPage"]),
          "BX-1 [重试] 六处原有重试接线逐字保留（load／refresh×3／loadList／openSession）");
    // §13.9：+600 固定窗 → 「visible: control._unreadableError !== ""」锚点＋花括号配平取块
    const unreadBlock = braceBlock(F["mcp/McpPage"], /Components\.AppErrorNotice \{[^\n]*\n[^}]*visible: control\._unreadableError !== ""/);
    check(unreadBlock !== null
              && !/retryText|onRetryRequested/.test(stripC(unreadBlock)),
          "BX-2 [重试] McpPage 取失败条所在 AppErrorNotice 块内无重试（整块配平取证）");
}

// ==================== B2. 混源注记处：结构不变＋说明在位 ====================
{
    const notes = [
        ["auth/LoginDialog", "合规（用户文案/混源）", 'message: "登录失败：" + root.errorMessage'],
        ["prompts/PromptFormDialog", "合规（用户文案/混源）", "message: root.errorMessage"],
        ["providers/ProviderFormDialog", "合规（用户文案/混源）", "message: root.errorMessage"],
        ["skills/SkillRepoDialog", "合规（用户文案/混源）", "message: control._formError"],
        ["skills/SkillRepoDialog", "合规（用户文案/混源）", "message: control._tokenError"],
        ["skills/SkillsPage", "合规（用户文案/混源）", "message: control._sshError"],
    ];
    let i = 0;
    for (const [k, tag, msgLine] of notes) {
        const src = F[k];
        const pos = src.indexOf(tag);
        check(pos >= 0, "BY-" + (++i) + " " + k + " 有「" + tag + "」判定注记");
        check(src.indexOf(msgLine) >= 0, "BY-" + (++i) + "a " + k + " 该处 message 保持原样未拆");
        // 该块内不应出现新加的 detail
        // §13.9：±700 字符窗 → 自注记行向下找最近的 Components.AppErrorNotice {，
        // 花括号配平取整块后只查该块（块外不属本注记的管辖范围）。
        const noticeBlock = braceBlock(src.slice(pos), /Components\.AppErrorNotice \{/);
        check(noticeBlock !== null
                  && !/\bdetail:/.test(stripC(noticeBlock).replace(/detail:\s*(control|root|page)\.(versionsError|updatesError|loadError)/g, "")),
              "BY-" + (++i) + "b " + k + " 该混源块（AppErrorNotice 配平整块）未擅自加 detail");
    }
}

// ==================== C. 审计②的两处改造 ====================
{
    const sp = F["skills/SkillsPage"];
    check(/delegate: Components\.AppCard \{/.test(sp),
          "CV-1 SkillsPage 列表卡 delegate 换为 Components.AppCard");
    check(/clickEnabled: true\s*\n\s*onClicked: control\._selectedIndex = index/.test(sp),
          "CV-2 整行选中点击改走 clickEnabled+clicked()，目标赋值逐字不变");
    check(!/MouseArea \{\s*\n\s*id: rowTapArea/.test(stripC(sp)),
          "CV-3 手铺整行 MouseArea(rowTapArea) 已由 AppCard 内建点击取代");
    check(/height: rowColumn\.implicitHeight \+ Theme\.Constants\.spacing\.m \* 2/.test(sp),
          "CV-4 卡片高度公式沿用（几何来源不变）");
    check(/color: index === control\._selectedIndex\s*\n\s*\? Fluent\.Enums\.selectedColor : Fluent\.Enums\.cardColor/.test(sp),
          "CV-5 选中态底色三元语义保留（经 Card color alias）");

    const rq = F["usage/RequestDetailDialog"];
    check(/Components\.AppErrorNotice \{\s*\n\s*visible: control\.detail && control\.detail\.errorMessage/.test(rq),
          "CW-1 RequestDetailDialog 错误块换 AppErrorNotice，可见性条件逐字不变");
    check(/message: Theme\.I18n\.tr\("usage\.errorMessage", "错误信息"\)/.test(rq),
          "CW-2 [文案] 「错误信息」标题句留 message（原独立 Label 的文案）");
    check(/detail: String\(control\.detail \? \(control\.detail\.errorMessage \|\| ""\) : ""\)/.test(rq),
          "CW-3 [文案] detail.errorMessage 后端原文进 detail（String(...) 防护写法保留）");
    check(!/getBgColor\("error"\)/.test(stripC(rq)),
          "CW-4 手拼 getBgColor(error) 底色块已消失");
    // ⚠ 窗口须限定在本块内：同文件 :144 另有一处 AppErrorNotice **合法带 retryText**
    // （load 失败条），宽窗口会把它的 retryText 扫进来造成假阳性（本文件踩过）。
    const cwBlock = rq.slice(rq.indexOf('message: Theme.I18n.tr("usage.errorMessage"'),
                             rq.indexOf("usage.errorMessage") + 260);
    check(!/retryText|onRetryRequested/.test(cwBlock),
          "CW-5 [重试] 该处原本无重试按钮 ⇒ 未新增（块内限定窗口判定）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 69;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
{
    function isStructuralCloser(line) {
        var t = line.trim();
        if (t === "") return true;
        for (var q = 0; q < t.length; q++) {
            var c = t.charAt(q);
            if (c !== "}" && c !== ")" && c !== "(" && c !== "]" && c !== ";" && c !== ",") return false;
        }
        return true;
    }
    const fs = await import("node:fs");
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc.split("\n")
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== "" && !isStructuralCloser(l)
                && !l.startsWith("process.exit(") && !(new RegExp("^process\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__
process.exit(failures ? 1 : 0);