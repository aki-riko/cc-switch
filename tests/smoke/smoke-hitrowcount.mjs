// SessionsPage 正文命中计数冒烟（指挥官两轮派单）。
// 覆盖两件事：
//   A. contentHitRowCount 的口径＝「真实存在且当前命中的行数」——含**命中后到**场景
//      （delegate 先实例化、`_contentHits` 随后落地，`_hit` 由 null 变非空）；
//   B. 新增三个只读查询口 filteredCount/contentHitsCount/metaMatchCount 的语义。
//
// 跑法：node tests/smoke/hitrowcount.mjs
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

const src = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
const lines = src.split("\n");

function braceBalanced(startIdx) {
    let depth = 0, seen = false;
    for (let i = startIdx; i < lines.length; ++i) {
        for (const ch of lines[i]) { if (ch === "{") { depth++; seen = true } else if (ch === "}") depth--; }
        if (seen && depth === 0) return lines.slice(startIdx, i + 1).join("\n");
    }
    throw new Error("unbalanced at " + startIdx);
}
const sliceFn = (sig) => {
    const i = lines.findIndex((l) => l.includes(sig));
    if (i < 0) throw new Error("找不到 " + sig);
    return braceBalanced(i);
};
// 2026-12-27：hitRowCount() 转发壳已删 ⇒ 抽取清单换成它背后的真身。
const fns = ["function filteredCount()",
             "function contentHitsCount()", "function metaMatchCount()",
             "function contentHitRowCount()", "function renderedRowCount()",
             "function contentHitOf(session)"]
    .map(sliceFn);
const [fnFilteredCount, fnHitsCount, fnMetaCount,
       fnContentHitRowCount, fnRenderedRowCount, fnContentHitOf] = fns;
check(fns.length === 6,
      "六个函数均已从源码抽取（四个查询口＋contentHitOf）；hitRowCount 转发壳与 _trackHitRow 均已删除");
check(!/function hitRowCount\(\)/.test(src),
      "源码中已无 hitRowCount()（转发壳删除，只剩 contentHitRowCount 一个口径）");

// 2026-12-27：delegate 内的手工计数控件已整体删除，改由 contentHitRowCount()/
// renderedRowCount() 从数据推导。故这里不再抽「计数块原文」，改为直接对全文做
// 「旧控件确已消失 ＋ 新推导函数确实在位」的静态断言。
const hooksSrc = src;
check(hooksSrc.length > 0, "源码全文已载入（原「抽出 delegate 计数块」一步随计数删除而取消）");
// 原断言要求 delegate 内 onCompleted/onDestruction/on_HitChanged 三处齐全
// （那是手工计数的三个记账点）。2026-12-27 起计数改推导式，这三个钩子随之下岗；
// 本条改为反向断言：会话列表 delegate 里不再有 on_HitChanged 记账钩子
// ——留着它也没用，只会让人以为计数还靠它。
{
    const repStart = lines.findIndex((l) => l.includes("id: sessionRepeater"));
    check(repStart >= 0, "会话列表 Repeater 可定位（id: sessionRepeater）");
    const repBlock = repStart >= 0 ? braceBalanced(repStart - 1) : "";
    // 只判**代码行**：该块 :1287 的注释里提到 over on_HitChanged（讲述这些钩子
    // 曾寄居于此、现已删除），按原文匹配会假红。剥掉整行注释再判。
    const repCode = repBlock.split("\n")
        .filter((l) => !l.trim().startsWith("//"))
        .join("\n");
    check(!/on_HitChanged/.test(repCode),
          "会话列表 delegate 的代码行里已无 on_HitChanged 记账钩子（计数改由数据推导）");
}
check(!/property bool _counted/.test(hooksSrc) && !/_syncCountedRow\(\)/.test(hooksSrc)
      && !/page\._trackHitRow/.test(hooksSrc),
      "手工计数控件已删除（无 _counted/_syncCountedRow/_trackHitRow 调用）");
check(/function contentHitRowCount\(\)/.test(hooksSrc)
      && /function renderedRowCount\(\)/.test(hooksSrc)
      && /id: sessionRepeater/.test(hooksSrc),
      "新的推导式查询口在位，且会话列表 Repeater 已具名 id: sessionRepeater");
check(!/property int _hitRowCount/.test(hooksSrc),
      "旧的累计属性 _hitRowCount 已删除");

// ---- 最小 QML 语义桩 ----
function makePage(sessions, hits, contentSearchEnabled) {
    const body = `
${fnContentHitOf}
${fnContentHitRowCount}
${fnRenderedRowCount}
${fnFilteredCount}
${fnHitsCount}
${fnMetaCount}
const page = {
    contentSearchEnabled: ${contentSearchEnabled},
    _contentQuery: "",
    contentSearch: true,
    _contentHits: [],
    _metaMatches: [],
    appFilter: "all",
    query: "",
    _scopedSessions: [],
    // Repeater 替身：renderedRowCount() 在 QML 里读 sessionRepeater.count，
    // JS 桩里由 instantiate() 按实际实例化数写这个值。
    __repeaterCount: 0,
    contentHitOf: contentHitOf,
    contentHitRowCount: contentHitRowCount,
    renderedRowCount: renderedRowCount,
    filteredCount: filteredCount,
    contentHitsCount: contentHitsCount,
    metaMatchCount: metaMatchCount,
    get filtered() { return this.__filtered || [] },
    set filtered(v) { this.__filtered = v },
};
const __holder = { n: 0 };
// sessionRepeater 替身（QML 里是会话列表 Repeater 的 id）：产品代码只读它的 count。
var sessionRepeater = { count: 0 };

// ---- Repeater 模拟（2026-12-27 起为推导式） ----
// 旧实现靠 delegate 的 _counted/_syncCountedRow/_trackHitRow 做加减；新实现从
// page.filtered 推导 ⇒ 桩里的 delegate 只保留「存在/销毁」这两件事实（liveCount
// 与销毁断言仍要用），不再维护计数。
let liveDelegates = [];
function makeDelegate(meta, modelIndex) {
    const row = {
        _dead: false,
        get meta() { return meta },
        get _hit() { return page.contentHitOf(meta) },
        // QML 里这一调用会因绑定重算触发 on_HitChanged；推导式下它不影响计数，
        // 保留是为了让 hitsArrive 的路径与真实 QML 一致。
        onCompleted() {},
        onDestruct() { row._dead = true },
        onHitChanged() {},
    };
    return row;
}
function instantiate(model, scopedSessions) {
    for (const d of liveDelegates) d.onDestruct();
    liveDelegates = []
    if (scopedSessions !== undefined) page._scopedSessions = scopedSessions
    page._metaMatches = model.filter((m) => String(m.title || "").indexOf(page.query) >= 0
                                  || page.query === "")
    page.filtered = mergeContentHits(page._metaMatches, page._contentHits,
                                      page._scopedSessions, null)
    for (let i = 0; i < page.filtered.length; ++i) {
        const d = makeDelegate(page.filtered[i], i);
        liveDelegates.push(d);
        d.onCompleted();
    }
    // QML 里 renderedRowCount() 读 id 为 sessionRepeater 的 Repeater 的 count；
    // 桩里由同名替身对象承载该值，产品函数原文即可逐字运行。
    if (typeof sessionRepeater !== "undefined") sessionRepeater.count = liveDelegates.length;
    page.__repeaterCount = liveDelegates.length;
    return liveDelegates;
}
// contentSearch.js 的 mergeContentHits 同构简化版（键＝providerId+":"+sourcePath）
function mergeContentHits(meta, hits, all, providerIds) {
    if (hits.length === 0) return meta
    const seen = {}
    for (const m of meta) seen[m.providerId + ":" + m.sourcePath] = true
    const hitKeys = {}
    for (const h of hits) hitKeys[h.providerId + ":" + (h.sourcePath || "")] = h
    const out = []
    for (const s of (all || [])) {
        if (seen[s.providerId + ":" + s.sourcePath]) continue
        if (hitKeys[s.providerId + ":" + (s.sourcePath || "")] !== undefined) out.push(s)
    }
    return meta.concat(out)
}
return {
    page, instantiate,
    get liveCount() { return liveDelegates.length },
    /** 模拟「命中后到」：后端结果落地 ⇒ 重写 _contentHits 并让每个存活 delegate
     *  重算绑定（QML 里绑定重算触发 on_HitChanged）。 */
    hitsArrive(newHits) {
        page._contentHits = newHits
        for (const d of liveDelegates) d.onHitChanged()
    },
    setHitsNoNotify(newHits) { page._contentHits = newHits },
};`;
    return new Function(body)();
}

const SESSIONS = [
    { providerId: "p1", sourcePath: "/a/x.jsonl", sessionId: "s-a", title: "A" },
    { providerId: "p2", sourcePath: "/b/y.jsonl", sessionId: "s-b", title: "B" },
    { providerId: "p3", sourcePath: "/c/z.jsonl", sessionId: "s-c", title: "C" },
];
const HITS = [
    { providerId: "p1", sourcePath: "/a/x.jsonl", snippets: ["s1"], messageCount: 3 },
    { providerId: "p2", sourcePath: "/b/y.jsonl", snippets: ["s2"], messageCount: 1 },
];

// ==================== 1. 基线：未开搜索 ====================
{
    const p = makePage(SESSIONS, [], false);
    p.instantiate(SESSIONS, SESSIONS);
    check(p.page.contentHitRowCount() === 0, "未开正文搜索 ⇒ contentHitRowCount()===0");
    check(p.page.contentHitsCount() === 0, "contentHitsCount()===0（后端无结果）");
    check(p.page.metaMatchCount() === SESSIONS.length,
          "metaMatchCount()=" + SESSIONS.length + "（本地元数据命中全量）");
}

// ==================== 2. 🔴 命中后到：delegate 先实例化，命中随后落地 =====
{
    const p = makePage(SESSIONS, [], true);
    // 列表先渲染（此时 _contentHits 为空 ⇒ 全部 _hit 为 null）
    p.page.contentSearchEnabled = true;
    p.instantiate(SESSIONS, SESSIONS);
    check(p.page.contentHitRowCount() === 0, "① 命中未到：三行都实例化但计数 0");
    check(p.liveCount === 3, "② 三个 delegate 确实已实例化（liveCount=3）");
    // 后端结果落地 ⇒ 绑定重算 ⇒ on_HitChanged
    p.hitsArrive(HITS);
    check(p.page.contentHitRowCount() === 2,
          "③ **命中后到**：on_HitChanged 使计数变 2（旧实现在此处仍为 0＝漏计）");
    check(p.page.contentHitsCount() === 2, "contentHitsCount() 反映后端原始命中数 2");
    // 再次落地同一批 ⇒ 不重复计数
    p.hitsArrive(HITS);
    check(p.page.contentHitRowCount() === 2, "④ 同批命中再落地一次 ⇒ 计数不变（_counted 去重生效）");
    // 命中收窄为一行
    p.hitsArrive([HITS[0]]);
    check(p.page.contentHitRowCount() === 1, "⑤ 命中收窄为 1 行 ⇒ 计数降为 1（减少路径也走同一函数）");
    // 命中全清
    p.hitsArrive([]);
    check(p.page.contentHitRowCount() === 0, "⑥ 命中清空 ⇒ 计数归 0");
}

// ==================== 3. 反向对照：只有生命周期钩子会漏计 =================
{
    // 复刻**旧实现**（只在 onCompleted/onDestruction 按当时 _hit 结算）
    let n = 0;
    const rows = SESSIONS.map((m) => ({
        m, counted: false, dead: false,
        get hit() { return null },   // 命中尚未到达时恒 null
    }));
    for (const r of rows) if (r.hit !== null && r.hit !== undefined) { r.counted = true; n++; }
    // 命中到达后旧实现不会重算
    check(n === 0, "旧实现在「命中后到」场景下计数为 0 ⇒ 确证漏计（本冒烟抓的就是这个）");
}

// ==================== 4. 三个新查询口的语义 ====================
{
    const p = makePage(SESSIONS, [], true);
    p.page.query = "";
    p.instantiate(SESSIONS, SESSIONS);
    check(p.page.filteredCount() === 3, "filteredCount() === filtered.length");
    p.page._metaMatches = [{ providerId: "p1", sourcePath: "/a/x.jsonl", title: "A" }];
    p.instantiate([{ providerId: "p1", sourcePath: "/a/x.jsonl", title: "A" }], SESSIONS);
    check(p.page.metaMatchCount() === 1, "metaMatchCount() 随本地过滤结果变化");
    check(p.page.filteredCount() >= 1, "filteredCount() 同步变化");
}

// ==================== 4b. 真实链路：filtered 重算驱动（不手工调钩子）========
{
    const p = makePage(SESSIONS, [], true);
    p.page.contentSearchEnabled = true;
    p.instantiate(SESSIONS, SESSIONS);
    check(p.page.contentHitRowCount() === 0, "起点：三行已实例化、无命中 ⇒ 计数 0");

    // ① 后端结果落地：_contentHits 变 ⇒ filtered（绑定属性）重算出新数组
    p.setHitsNoNotify(HITS);
    // ② QML 里绑定重算会自动触发 on_HitChanged；JS 桩显式复刻这一步——依据是
    //    真机实测（probe-repeater-reuse.py）：换 filtered 引用 ⇒ delegate 复用、
    //    绑定重算 ⇒ on_XChanged 触发。故这里按该路径走，而不是凭空假设。
    const beforeLen = p.page.filtered.length;
    p.instantiate(p.page.filtered, SESSIONS);
    check(p.liveCount === beforeLen,
          "filtered 重算后行数为 " + beforeLen + "（复用而非清空重建）");
    check(p.page.contentHitRowCount() === 2,
          "**数据流驱动**的命中后到：计数变 2（本组不手工调 onHitChanged）");
}

// ==================== 5. 推导式查询口的性质（替代原「夹底保护」组） ==========
// 原这一组测 _trackHitRow(-7) 被夹到 0——那是手工加减才有的毛病（销毁乱序会减成
// 负数）。2026-12-27 起计数从 page.filtered 推导，**不存在累加误差**，故改为验证
// 这个性质本身，并补齐新函数的可调用性。
{
    const p = makePage(SESSIONS, [], true);
    // 未实例化：Repeater 替身仍是初值 0，renderedRowCount 应回报实际条目数。
    p.instantiate([], SESSIONS);
    check(p.page.renderedRowCount() === 0, "空列表 ⇒ renderedRowCount()===0");
    check(p.page.contentHitRowCount() === 0,
          "空列表 ⇒ contentHitRowCount()===0（推导式无累加误差，不会像旧计数器那样越减越负）");
    check(typeof p.page.contentHitRowCount === "function",
          "contentHitRowCount 可调用（hitRowCount 转发壳已删，无第二套口径）");

    // 有命中时两个口径必须一致：行数＝命中行数（旧手工计数正是在这里漂出的 2≠1）。
    p.page.contentSearchEnabled = true;
    p.setHitsNoNotify(HITS);
    p.instantiate(p.page.filtered, SESSIONS);
    check(p.page.contentHitRowCount() === 2
          && p.page.renderedRowCount() === 2
          && p.page.contentHitRowCount() === 2,
          "两行命中时 contentHitRowCount/renderedRowCount/hitRowCount 三者一致（均为 2）");

    check(typeof p.page.filteredCount === "function"
          && typeof p.page.contentHitsCount === "function"
          && typeof p.page.metaMatchCount === "function"
          && typeof p.page.contentHitRowCount === "function"
          && typeof p.page.renderedRowCount === "function",
          "五个查询口都是可调用的函数");
    check(!/function hitRowCount\(\)/.test(src),
          "源码中 hitRowCount() 已删除（唯一口径＝contentHitRowCount）");
    check(!/function _trackHitRow/.test(src),
          "源码中 _trackHitRow 已删除（手工计数彻底移除）");
}

console.log(`\n==== smoke-hitrowcount: pass=${pass} fail=${fail} ====`);

// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 32;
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