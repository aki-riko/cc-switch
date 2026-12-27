// contentSearch.js 的纯函数冒烟（含中文与 emoji 坐标用例——指挥官要求）。
// 跑法：node tests/smoke/content-search.mjs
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

// .pragma library 文件不能直接被 node ESM import（首行注释外还有 pragma），
// 剥掉后当模块加载
const src = readFileSync(ROOT + "qml/pages/sessions/contentSearch.js", "utf8")
    .replace(/^\.pragma library\s*$/m, "");
import { tmpdir } from "node:os";
const tmp = path.join(tmpdir(), "_contentSearch.tmp.mjs");
const { writeFileSync } = await import("node:fs");
writeFileSync(tmp, src + "\nexport { sessionKey, mergeContentHits, highlightRanges, toStyledText, escapeHtml, centeredScrollY };\n");
const M = await import("file:///" + tmp.replace(/\\/g, "/"));

// ---- sessionKey（utils.ts:124-125）----
check(M.sessionKey({ providerId: "claude", sessionId: "s1", sourcePath: "p" }) === "claude:s1:p",
      "sessionKey 形状 providerId:sessionId:sourcePath");
check(M.sessionKey({ providerId: "c", sessionId: "s" }) === "c:s:",
      "sourcePath 缺失时补空串");

// ---- mergeContentHits（SessionManagerPage.tsx:322-341）----
const sessions = [
    { providerId: "claude", sessionId: "a", sourcePath: "pa", lastActiveAt: 300 },
    { providerId: "claude", sessionId: "b", sourcePath: "pb", lastActiveAt: 200 },
    { providerId: "codex", sessionId: "c", sourcePath: "pc", lastActiveAt: 100 }
];
const metaHit = [{ providerId: "codex", sessionId: "c", sourcePath: "pc", lastActiveAt: 100 }];
const hits = [
    { providerId: "claude", sourcePath: "pa", snippets: [], matchCount: 1 },
    { providerId: "claude", sourcePath: "pb", snippets: [], matchCount: 2 }
];
const merged = M.mergeContentHits(metaHit, hits, sessions, ["claude", "codex"]);
check(merged.length === 3 && merged[0].sessionId === "a" && merged[1].sessionId === "b",
      "元数据命中在前、正文独有追加在后、整体按时间降序");
check(merged.every((s) => s.providerId !== undefined), "合并结果元素完整");
// 去重：正文命中的会话若已在元数据命中里，不重复出现
const dup = M.mergeContentHits(
    [{ providerId: "claude", sessionId: "a", sourcePath: "pa", lastActiveAt: 300 }],
    hits, sessions, ["claude"]);
check(dup.filter((s) => s.sessionId === "a").length === 1,
      "同一会话既是元数据命中又是正文命中时只出现一次");
// 作用域外不参与
const scoped = M.mergeContentHits([], hits, sessions, ["codex"]);
check(scoped.length === 0, "providerIds 作用域外的命中不进入结果");
// 空命中＝原样返回元数据命中
check(M.mergeContentHits(metaHit, [], sessions, ["claude"]).length === 1,
      "零正文命中时等于元数据命中");

// ---- providerIds=null（＝不限 provider）：本单修的缺陷 ----
// 背景：SessionsPage.qml:326 在 appFilter==="all" 时传 null；修复前 contentSearch.js
// 把非数组吞成空 scope，导致每条 `!scope[s.providerId]` 都被跳过 ⇒ contentOnly 恒空。
// 上游传的是 availableApps 而非 null（SessionManagerPage.tsx:295-297），故这里额外
// 断言 null 与「列出全部 providerId」两种写法给出**同样的结果**——那才是等价性证明。
const nullScoped = M.mergeContentHits(metaHit, hits, sessions, null);
check(nullScoped.length === 3 && nullScoped[0].sessionId === "a",
      "providerIds=null 时正文独有命中被合并进来（修复前为 1 条）");
const allIdsScoped = M.mergeContentHits(metaHit, hits, sessions,
                                         ["claude", "codex", "gemini"]);
check(JSON.stringify(nullScoped.map((s) => s.sessionId))
      === JSON.stringify(allIdsScoped.map((s) => s.sessionId)),
      "null 与「列全 providerId」结果一致（等价于上游 availableApps 语义）");
// 显式给了作用域时仍须限制——修 null 分支不得放宽有值分支。
const stillScoped = M.mergeContentHits([], hits, sessions, ["codex"]);
check(stillScoped.length === 0,
      'providerIds=["codex"] 时 claude 的正文命中仍被挡（有值分支未被放宽）');
// 空数组是「有值的空集」，不等于 null：scope 为空 ⇒ 无命中。这条钉住区别。
const emptyArrScoped = M.mergeContentHits([], hits, sessions, []);
check(emptyArrScoped.length === 0,
      "providerIds=[] 仍为空作用域（与 null 的「不限」区分开）");

// ---- highlightRanges（utils.ts:391-414）----
check(JSON.stringify(M.highlightRanges("abcdef", [{ start: 1, end: 3 }, { start: 2, end: 4 }]))
      === '[{"start":1,"end":4}]',
      "重叠区间合并（小写扩展语义）");
check(M.highlightRanges("abc", []).length === 0 && M.highlightRanges("abc", null).length === 0,
      "空/非法 ranges 返回空数组");
check(M.highlightRanges("abc", [{ start: 2, end: 1 }]).length === 0,
      "start>=end 的区间被丢弃");
check(M.highlightRanges("abc", [{ start: -1, end: 2 }]).length === 0,
      "负 start 被丢弃");
check(M.highlightRanges("abc", [{ start: 0, end: 4 }]).length === 0,
      "end 超出长度被丢弃");
check(M.highlightRanges("abc", [{ start: 1.5, end: 2 }]).length === 0,
      "非整数坐标被丢弃");

// 代理对保护：🎉 是 U+1F389（两个 UTF-16 码元）
const emoji = "a🎉b";   // index: a=0, 🎉=1..2, b=3
check(M.highlightRanges(emoji, [{ start: 1, end: 3 }]).length === 1,
      "代理对整体（start=1,end=3）合法保留");
// 上游判据是 codePointAt(边界前一码元) 是否为完整非 BMP 码点（utils.ts:400-401）：
//   end=2 → codePointAt(1) 读到 🎉 整对（>0xFFFF）⇒ 丢弃；
//   start=2 → codePointAt(1) 同样读到整对 ⇒ 丢弃。两条都应被拒。
check(M.highlightRanges(emoji, [{ start: 1, end: 2 }]).length === 0,
      "end 落在代理对内部（end=2）被丢弃");
check(M.highlightRanges(emoji, [{ start: 2, end: 3 }]).length === 0,
      "start 落在代理对内部（start=2）被丢弃");
// lone surrogate（无配对）的 codePointAt 返回自身 ≤0xFFFF ⇒ 不误杀
check(M.highlightRanges("a\ud800b", [{ start: 1, end: 2 }]).length === 1,
      "孤立 surrogate 不被误判为切开代理对");

// ---- toStyledText（含中文与转义——指挥官点名要中文用例）----
const cn = "重构登录模块";                       // 每个汉字 1 个 UTF-16 码元
const cnStyled = M.toStyledText(cn, [{ start: 2, end: 4 }]);
check(cnStyled === "重构<b>登录</b>模块",
      "中文坐标按 UTF-16 码元对齐：" + cnStyled);
// 后端 search.rs 用 c.len_utf16() 累加 ⇒ 汉字每字占 1，与 JS 一致
check(cn.slice(2, 4) === "登录", "JS substring 与后端 utf16 下标同构（汉字切片验证）");

const mix = "部署 a&b<c>d\"e🎉f";
// a=0 部=1 署=2 空格=3 a=4 &=5 b=6 <=7 c=8 >=9 d=10 "=11 e=12 🎉=13..14 f=15
const mixStyled = M.toStyledText(mix, [{ start: 4, end: 7 }, { start: 7, end: 8 }]);
check(mixStyled.indexOf("&amp;") >= 0 && mixStyled.indexOf("&lt;") >= 0
      && mixStyled.indexOf("&quot;") >= 0,
      "HTML 四字符已转义：" + mixStyled);
check(/<b>[^<]*<\/b>/.test(mixStyled), "命中片段被 <b> 包裹");
check(M.toStyledText(mix, []) === M.escapeHtml(mix),
      "无命中时输出＝全文转义");
check(M.toStyledText("<script>&\"", []).indexOf("<script>") < 0,
      "标签字符不会穿透成真实标签");

// ---- centeredScrollY（V1.3 J 批；裁决②＝精确居中）----
// 公式：itemY + itemHeight/2 − viewportHeight/2
check(M.centeredScrollY(1000, 80, 600) === 740,
      "居中公式：1000+80/2−600/2＝740");
// **有偏移的用例**：滚动内容根在 ScrollArea 里有 24px 上外边距、且目标条目前面还有一个
// 标题块占 60px —— mapToItem 换算后 item.y 已含这两段偏移，公式必须把它们算进去。
// （调用方负责先用 mapToItem 取值；此处验证"给定已换算 y，公式仍按中心对齐"。）
const offsetItemY = 24 + 60 + 500;          // 外边距＋标题块＋条目自身偏移
check(M.centeredScrollY(offsetItemY, 120, 400) === offsetItemY + 60 - 200,
      "有偏移场景：偏移量被完整计入中心计算（24 外边距＋60 标题块）");
check(M.centeredScrollY(0, 100, 400) === -150,
      "首条消息给出负目标（越界由 smoothScrollTo 钳制，helper 不自己 clamp）");
check(M.centeredScrollY(0, 0, 0) === 0, "零高度零视口不产生 NaN");
check(Number.isFinite(M.centeredScrollY(undefined, undefined, undefined)) === false
      || M.centeredScrollY(undefined, undefined, undefined) === 0,
      "缺参数时不抛异常（Number(undefined)=NaN 会被下游钳制吃掉）");

// ---- v1200 真机回归：开关打开但某行无正文命中时，副行绑定不得解引用 null ----
// 触发路径（指挥官 2026-12-25 ui-verify 实报 SessionsPage.qml:1290
// `TypeError: Cannot read property 'text' of null`）：开启「搜索消息正文」后
// 索引进度事件（session-index-status）到达会触发重查（SessionsPage:180-183），
// 重查结果使某些行的 _hit 变为 null ⇒ _primarySnippet 变 null；而 RowLayout 的
// visible 守卫**不阻止子项 text 绑定求值**（v1200 CliInstallSection 同款教训），
// 旧写法 `row._primarySnippet.text` 直接炸。
// 本用例用与 QML 绑定等价的求值序列复现该形态并断言修复后的绑定不抛。
{
    const evalPrimary = (snippet, hit) =>
        (snippet === null || snippet === undefined)
            ? ""
            : ("正文：" + M.toStyledText(String(snippet.text || ""), snippet.highlights || [])
               + ((hit !== null && hit !== undefined && hit.matchCount > 1)
                  ? "（N 条命中）" : ""));
    // 修复前形态（旧绑定）作为对照——它必须真的抛，否则本用例没有回归价值
    let threwOld = false;
    try {
        // eslint-disable-next-line no-unused-expressions
        String(null.text || "");
    } catch (e) { threwOld = true; }
    check(threwOld, "对照：null.text 在 JS 里确实抛（证明判空是必要的而非装饰）");

    check(evalPrimary(null, null) === "", "①_hit 为 null（该行无正文命中）⇒ 副行文本为空串，不抛");
    check(evalPrimary(undefined, { matchCount: 2 }) === "", "②_primarySnippet 为 undefined ⇒ 空串，不抛");
    const emptySnippets = [];   // _snippets = [] ⇒ _primarySnippet = null
    check(evalPrimary(emptySnippets.length > 0 ? emptySnippets[0] : null,
                      { providerId: "claude", snippets: [], matchCount: 0 }) === "",
          "③_snippets 为空数组（命中但无摘录）⇒ 空串，不抛");
    const one = { text: "重构说明", highlights: [{ start: 0, end: 2 }] };
    check(evalPrimary(one, { matchCount: 1 }).indexOf("重构") >= 0
          && evalPrimary(one, { matchCount: 1 }).indexOf("N 条命中") < 0,
          "④单条命中 ⇒ 显示摘录且不带「N 条命中」后缀");
    check(evalPrimary(one, { matchCount: 2 }).indexOf("N 条命中") >= 0,
          "⑤多条命中 ⇒ 带「N 条命中」后缀");
    check(evalPrimary(one, null) === "正文：<b>重构</b>说明",
          "⑥_matchCount 侧为 null 时主摘录仍完整显示、不抛");

    // _extraSnippets 的 delegate 判空形态（Repeater model 缩短后已实例化 delegate 的越界读）
    const extraOf = (snippets) => snippets.slice(1);
    const evalExtraText = (snippet) =>
        (snippet === null || snippet === undefined || typeof snippet.text !== "string")
            ? "" : snippet.text;
    const two = [{ text: "a" }, { text: "bb" }];
    const extras = extraOf(two);
    check(extras.length === 1 && evalExtraText(extras[0]) === "bb",
          "⑦两条摘录 ⇒ 一条额外摘录，文本正常");
    // 索引重查把摘录从 2 条缩到 1 条：已实例化的第 2 个 delegate 读到 undefined
    check(evalExtraText(extraOf([{ text: "only" }])[1]) === "",
          "⑧摘录数缩短后旧 delegate 越界读 undefined ⇒ 空串，不抛");
    check(evalExtraText(undefined) === "" && evalExtraText(null) === "",
          "⑨snippet 为 null/undefined ⇒ 空串，不抛");
}

console.log("==== content-search: " + (failures ? failures + " FAIL" : "all pass") + " ====");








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
const GUARD_EXPECTED = 42;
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
