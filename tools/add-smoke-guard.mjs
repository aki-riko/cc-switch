#!/usr/bin/env node
// add-smoke-guard.mjs — 给 tests/smoke/*.mjs 加「计数断言护栏」。
//
// 为什么需要：本仓冒烟脚本收尾都是 `process.exit(...)`。往文件**末尾**追加断言块
// 时新块落在 exit 之后 ⇒ 静默不执行、脚本仍报全过。smoke-content-search.mjs 与
// smoke-bottom-nav.mjs 各踩过一次（两次都表现为「全绿但新断言一条没跑」）。
//
// 护栏做法（不依赖各脚本的计数变量命名）：
//   ① 在**文件开头**插入一段包装器：把全局 check 函数记数（每个脚本都定义
//      `const check = (cond, msg) => {...}`，这是唯一统一的可挂钩点）；
//   ② 在 exit **之前**插入断言：实际执行条数必须等于 GUARD_EXPECTED，不等即红并
//      点名差多少；
//   ③ EXPECTED 由本工具按脚本内 check( 调用静态计数写入。
// 性质：**追加断言块到文件尾 ⇒ 要么条数对不上直接红，要么必须同步改 EXPECTED**。
// 「追加即失败」是核心——忘了挪位置就会被抓。
//
// 用法：node tools/add-smoke-guard.mjs [--check] [文件…]
//   不给文件名 ⇒ 处理全部 tests/smoke/smoke-*.mjs；--check 只报告不改。
//   目录锚定本文件位置（../tests/smoke：tools/ 在仓库根下一层），故从任何 cwd
//   运行等价——迁移单第 4 条
//   （2026-12-27）。旧版用裸常量 "_scratch" ＋ cwd 相对路径，在别处跑会 ENOENT
//   静默回落、比对失真（2026-12-25 实测踩过）；现改为绝对定位后该坑消失。
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import path from "node:path";

// 扫描目录＝本工具上两级的 tests/smoke（绝对路径；见头注释「目录锚定」条）。
import { fileURLToPath } from "node:url";
const SMOKE_DIR = fileURLToPath(new URL("../tests/smoke", import.meta.url));
const CHECK_ONLY = process.argv.includes("--check");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const targets = args.length > 0
    ? args
    : readdirSync(SMOKE_DIR).filter((n) => n.startsWith("smoke-") && n.endsWith(".mjs"))
                    .map((n) => path.join(SMOKE_DIR, n));

const WRAP_HEAD = `// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
`;

function tailGuard(expected, trailingSrc) {
    return `
// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = ${expected};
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
    // \\s 会落成裸 s（实测），字符类因此静默失效。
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
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    // lastIndexOf 而非 indexOf：自检代码里就有一处 "// __GUARD_ANCHOR__" 字符串
    // 字面量（本行上方），indexOf 会命中它而不是真正的锚点注释行。
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc
        .split("\\n")
        // 正则一律 new RegExp＋字符串：字面量里的反斜杠与右花括号会被外层模板串
        // 吃掉（两种都实测踩过）；本注释自身也在模板串内，不得含反引号。
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== ""
                // 结构性收尾行不算死代码：单独的右括号/方括号/分号、IIFE 的
                // })(); 、以及 })(); 的各种空白变体（skill-zip 冒烟整体包在
                // (async () => {…})() 里，其闭合行曾被误判为死代码）。
                // 反斜杠在「工具源码 → 模板串 → 生成文件」两层转写里极易出错
                // （实测 \\} 落地成 \} ——字符串里的非法转义）。故这里不用正则，
                // 改用逐字符判定：去掉所有收尾符号后若只剩空白 ⇒ 属结构性收尾行。
                && !isStructuralCloser(l)
                // process.exit( 开头不算死代码：脚本主体常包在 async IIFE 里，其收尾
                // exit 位于护栏之后却仍会执行（实测 skill-zip 冒烟如此，误判过）。
                // 用 startsWith 而非正则：反斜杠经两层转写后 \\( 会落成裸 ( ⇒ 非法。
                && !l.startsWith("process.exit(")
                && !(new RegExp("^process\\\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码，"
            + "它们不会被执行。把它们挪到本护栏之前，或删掉。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__   ← 自检扫描的起点：此行**之后**的内容即「护栏后的尾段」。
//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。
`.replace("__TRAILING_B64__", JSON.stringify(Buffer.from(trailingSrc, "utf8").toString("base64")));
}

let added = 0, ok = 0, mismatch = 0, skipped = 0;
for (const f of targets) {
    const src = readFileSync(f, "utf8");
    const base = path.basename(f);
    // 已加护栏 ⇒ 只核对 EXPECTED
    if (src.includes("GUARD_EXPECTED")) {
        const em = src.match(/GUARD_EXPECTED\s*=\s*(\d+)/);
        // ⚠ 期望值必须与**生成时**同口径比对：优先 .guard-count 实测文件，其次静态
        // 计数。早期版本在这里只比静态计数，于是循环生成 check 的脚本（cli-k2 等）
        // 每次 --check 都报 MISMATCH——那不是护栏坏了，是比对口径错了。
        let expect = null;
        try {
            const raw = readFileSync(f.replace(/\.mjs$/, ".guard-count"), "utf8").trim();
            if (/^\d+$/.test(raw)) expect = Number(raw);
        } catch { /* 回落静态计数 */ }
        if (expect === null)
            expect = (src.match(/\bcheck\s*\(/g) || []).length
                   - (src.includes("__guardCount++") ? 1 : 0);
        if (!em) { console.log(`MISMATCH ${base}: 有护栏但找不到 GUARD_EXPECTED`); mismatch++; }
        else if (Number(em[1]) !== expect) {
            console.log(`MISMATCH ${base}: GUARD_EXPECTED=${em[1]} 期望口径值=${expect}`);
            mismatch++;
        } else { ok++; }
        continue;
    }
    // 找 check 定义行，在其后插计数递增
    const checkDefRe = /const check = \(cond, msg\) => \{\n/;
    if (!checkDefRe.test(src)) { console.log(`SKIP ${base}: 没有统一的 check(cond,msg) 定义`); skipped++; continue; }
    if (!src.includes("process.exit(")) { console.log(`SKIP ${base}: 无 process.exit 收尾`); skipped++; continue; }
    // EXPECTED 来源优先级：①同目录 <脚本名>.guard-count（--measure 生成的运行时
    // 实测值；循环生成的 check 只有这条路才准）；②否则静态 check( 调用计数（低估）。
    let expected = null, expectSource = "static";
    try {
        const raw = readFileSync(f.replace(/\.mjs$/, ".guard-count"), "utf8").trim();
        if (/^\d+$/.test(raw)) { expected = Number(raw); expectSource = "measured"; }
    } catch { /* 无实测文件则回落静态计数 */ }
    if (expected === null) expected = (src.match(/\bcheck\s*\(/g) || []).length;

    // ⚠ 顺序要紧：先插**靠后**的尾部断言，再插靠前的头块——否则前面的插入会
    // 把后面的偏移量整体推后，切片位置就错了（首版因此把尾块切进了字符串中间，
    // 产生 SyntaxError: Invalid or unexpected token）。
    // ⚠ 已有 `let __guardCount` 声明时跳过插入（2026-12-26 指挥官派单）：
    // 手写护栏的脚本可能已自带声明，重复 replace 会插出第二个声明＋两处自增。
    const hasDecl = /(?:let|var)\s+__guardCount\b/.test(src);
    let out = hasDecl ? src
                      : src.replace(checkDefRe, (mm) => mm + "    __guardCount++;\n");
    // 1) 尾部断言：插在**第一个** process.exit 之前的行首。
    //    ⚠ 用 lastIndexOf 会踩坑：有的脚本在中途就有一个收尾 exit（实测
    //    smoke-bottom-nav.mjs 有两处），护栏插到最后那个之前 ⇒ 前面那个先跑掉，
    //    护栏永远不执行（表现为 guard 行为 0 且脚本仍绿）。
    const exitIdx2 = out.indexOf("process.exit(");
    const ins2 = out.lastIndexOf("\n", exitIdx2);
    // 尾段＝插入点之后到原文件尾（即护栏会看到的全部后续内容）
    const trailingSrc = out.slice(ins2 + 1);
    out = out.slice(0, ins2 + 1) + tailGuard(expected, trailingSrc) + out.slice(ins2 + 1);
    // 2) 头部挂钩：插到首个 import 行之后（须在 check 定义之前声明变量）
    //    hasDecl 同样跳过——自带声明的脚本连头部挂钩也不插，否则出现双声明。
    if (!hasDecl) {
        const firstImportEnd = out.indexOf("\n", out.indexOf("import "));
        out = out.slice(0, firstImportEnd + 1) + WRAP_HEAD + out.slice(firstImportEnd + 1);
    }

    if (CHECK_ONLY) { console.log(`WOULD-GUARD ${base} expect=${expected}`); continue; }
    writeFileSync(f, out);
    added++;
    console.log(`GUARD-ADDED ${base} expect=${expected}`);
}
console.log(`\n护栏结果：新增 ${added}、已有且一致 ${ok}、不一致 ${mismatch}、跳过 ${skipped}。`);
process.exit(mismatch > 0 ? 1 : 0);