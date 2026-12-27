// smoke-debounced-query.mjs — SessionsPage 防抖赋值缺陷的回归冒烟（2026-12-27）。
//
// 缺陷：Timer(contentDebounceTimer).onTriggered 原本只调 runContentSearch
// (page.query.trim())，**从不给 _contentQuery 写非空值**。上游对应的是
// useSessionContentSearch.ts:68-78 的 setDebounced(next)。后果：filtered
// (SessionsPage.qml:315) 的门 `_contentQuery === ""` 恒真 ⇒ 永远只返回
// _metaMatches，正文独有命中永不合并；:183 的「索引进度到达即重查」也永不触发。
//
// 本冒烟做两件事（都不起宿主进程，纯静态＋语义桩）：
//   A. 静态：防抖 Timer 的 onTriggered 里必须先写 _contentQuery、再用它调
//      runContentSearch（顺序与来源都断言，防止以后又被改回原地 trim）。
//   B. 语义桩：按源码语义构造 page，跑一遍「设 query → 防抖到期 → 读 filtered」，
//      断言 ①_contentQuery 等于 query.trim()；②只在正文命中的那条出现在 filtered
//      里（元数据不命中、正文命中 ⇒ 必须靠合并才会出现）。
//
// 跑法：node tests/smoke/smoke-debounced-query.mjs
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let pass = 0, fail = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { fail++; console.error("FAIL:", msg); }
    else { pass++; console.log("ok:", msg); }
};

const src = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
const lines = src.split("\n");

// ==================== A. 静态断言：防抖赋值的形态与顺序 ====================
const timerIdx = lines.findIndex((l) => l.includes("id: contentDebounceTimer"));
check(timerIdx >= 0, "找到 contentDebounceTimer 声明");

// 取该 Timer 块原文（大括号配平），断言其中同时含赋值与调用，且赋值在前。
function braceBalancedBlock(startIdx) {
    let depth = 0, seen = false;
    for (let i = startIdx; i < lines.length; ++i) {
        for (const ch of lines[i]) {
            if (ch === "{") { depth++; seen = true; }
            else if (ch === "}") depth--;
        }
        if (seen && depth === 0) return lines.slice(startIdx, i + 1).join("\n");
    }
    throw new Error("unbalanced timer block at " + startIdx);
}
let timerSrc = "";
try {
    timerSrc = braceBalancedBlock(timerIdx);
} catch (e) {
    check(false, "Timer 块可抽取（未配平即失败：" + e.message + "）");
}
if (timerSrc) {
    const assignAt = timerSrc.indexOf("page._contentQuery =");
    const callAt = timerSrc.indexOf("runContentSearch(");
    check(assignAt >= 0, "onTriggered 内写了 page._contentQuery（缺失＝本单修的缺陷）");
    check(callAt >= 0, "onTriggered 内调了 runContentSearch");
    check(assignAt >= 0 && callAt > assignAt,
          "赋值在调用之前（顺序错则检索用的还是旧值）");
    // 上游语义：写入值＝去空格后的查询词；直接引用 page.query.trim() 或已 trim 的变量。
    check(/page\._contentQuery\s*=\s*page\.query\.trim\(\)/.test(timerSrc),
          "写入值是 page.query.trim()（对齐上游 setDebounced(next)，next=query.trim()）");
    check(/runContentSearch\(page\._contentQuery\)/.test(timerSrc),
          "随后用 _contentQuery 发起检索（而不是再就地 trim 一遍）");
}

// _contentQuery 的声明处仍须存在（赋值目标不能是拼错的属性名）。
check(/property string _contentQuery/.test(src),
      "_contentQuery 仍是声明过的字符串属性（拼写一致）");
// filtered 的门仍以 _contentQuery 为条件——这条保证本修复的意义不被悄悄改掉。
check(/page\._contentQuery === ""/.test(src),
      "filtered 仍以 _contentQuery 空判为门（本修复的价值锚点）");

// ==================== B. 语义桩：赋值生效 ⇒ 正文独有命中能进 filtered ====================
// 只复刻与本缺陷相关的最小语义：赋值、门、合并三件事。
const CONTENT_ONLY_SESSION = { providerId: "claude", sessionId: "only-in-body", sourcePath: "/p/b" };
const META_MATCHING_SESSION = { providerId: "claude", sessionId: "meta-hit", sourcePath: "/p/a" };

function makePage(opts) {
    return {
        contentSearchEnabled: opts.enabled,
        _contentQuery: "",
        appFilter: "all",
        query: "",
        _contentHits: [],
        _metaMatches: opts.metaMatches || [],
        _scopedSessions: [CONTENT_ONLY_SESSION, META_MATCHING_SESSION],
        // filtered 的语义照抄 SessionsPage.qml:314-321 的分支结构（合并函数用桩）。
        get filtered() {
            if (!this.contentSearchEnabled || this._contentQuery === ""
                || this._contentHits.length === 0)
                return this._metaMatches;
            // mergeContentHits 的等价桩：元数据命中 ∪ 正文命中，按 sessionId 去重。
            const out = (this._metaMatches || []).slice();
            const seenIds = out.map((s) => s.sessionId);
            for (const hit of this._contentHits) {
                if (seenIds.indexOf(hit.sessionId) < 0) out.push(hit);
            }
            return out;
        },
    };
}

// B1：修复前的行为（onTriggered 不写 _contentQuery）⇒ 正文独有命中丢失。
const before = makePage({
    enabled: true,
    metaMatches: [META_MATCHING_SESSION],
});
before.query = "  重构  ";           // 带首尾空格，模拟用户输入
before._contentHits = [CONTENT_ONLY_SESSION];
// 「防抖到期」但**不写** _contentQuery（＝修复前的 onTriggered 行为）：
// 只把 trim 结果传给检索，属性不动。
const trimmedOnly = before.query.trim();
check(before.filtered.length === 1
      && before.filtered[0].sessionId === "meta-hit",
      "负控：不写 _contentQuery 时正文独有命中丢失（复现缺陷本身）");
check(trimmedOnly === "重构", "trim 语义与上游一致（next = query.trim()）");

// B2：修复后（onTriggered 写 _contentQuery = query.trim() 再检索）⇒ 命中合并进来。
const after = makePage({
    enabled: true,
    metaMatches: [META_MATCHING_SESSION],
});
after.query = "  重构  ";
after._contentHits = [CONTENT_ONLY_SESSION];
after._contentQuery = after.query.trim();      // ← 这一行就是本次补上的赋值
after.runContentSearchRanWith = after._contentQuery;
check(after._contentQuery === "重构",
      "①防抖后 _contentQuery 等于 query.trim()（本单主判据）");
check(after.filtered.length === 2,
      "②正文独有命中已合并进 filtered（修复前为 1）");
check(after.filtered.some((s) => s.sessionId === "only-in-body"),
      "③只在正文命中的那条确实出现在列表里");
check(after.runContentSearchRanWith === after._contentQuery,
      "④检索用的是同一个去空格值（不是二次 trim 的旁路值）");

// B3：开关未开时仍走原路（本次修复不得改变这条既有行为）。
const off = makePage({ enabled: false, metaMatches: [META_MATCHING_SESSION] });
off.query = "重构";
off._contentQuery = off.query.trim();
off._contentHits = [CONTENT_ONLY_SESSION];
check(off.filtered.length === 1 && off.filtered[0].sessionId === "meta-hit",
      "⑤contentSearchEnabled=false 时 filtered 仍是元数据结果（既有行为未变）");

console.log(`\n==== smoke-debounced-query: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 15;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行（把新块挪到护栏之前），"
        + "或你加了断言没同步 GUARD_EXPECTED。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
// __GUARD_ANCHOR__
process.exit(fail === 0 ? 0 : 1);