#!/usr/bin/env node
// check-qml-js.mjs —— QML-JS 语法门禁（只读扫描，零依赖）。
//
// 为什么需要它：本项目的 JS 由 **Qt 的 QML JS 引擎**解析，不是 V8/Node。该引擎拒收
// 若干 ES2020+ 语法与个别运行期成员，而现有两道检查都看不见：`qmllint` 是 QML lint、
// **不进被 import 的 .js 内部也不进内联 JS 的 JS 表达式**；`node --check` 反而**通过**
// （Node 认这些语法）。后果分两档——解析期错误让整壳 load_root 返 Err、**一帧都不画**
// （2026-12-25 exportMarkdown.js 事故），运行期成员缺失只刷屏日志不阻断
// （同日 UsagePage/SkillsPage 的 Promise.finally）。
//
// ── 判定来源：本机 Qt 6.11.1 + 项目宿主 exe 逐特性实测，不是文档推断 ──────────
// 方法：一特性一 probe.js，经 CC_SWITCH_HOST_QML
// 指定根文档跑真机，HOST_FAIL ⇒ 不支持。实测矩阵：
//   不支持（解析期）：ES `export` 语句（顶层与函数内皆拒）、ES `import` 语句、
//                     对象展开 `{...o}`、逻辑赋值 `??=` / `||=` / `&&=`、async 函数
//   支持：            数组展开 `[...xs]`、实参位置展开 `f(...xs)`、push(...xs)、
//                     `?.` 与 `?.()`、`??`、默认参数、解构默认值、getter/setter、
//                     计算键、方法简写、模板字符串、箭头函数、class、for-of、
//                     generator、Promise.then/catch、正则命名捕获组、属性简写
//   不支持（运行期）：`Promise.prototype.finally` —— then/catch 之后不得再链 .finally(
//                     （真机 UsagePage.qml / SkillsPage.qml 均报 not a function）
// ⚠️ 对象展开与数组展开的结论**相反**，是实测出来的，别凭直觉合并成一条规则。
//
// ── 作用范围（两类文件的规则集不同，这是本脚本的核心口径）────────────────────
// · `.js`（被 QML `import "./x.js" as N` 引入的那些）：跑全部 6 条规则。
// · `.qml`（含其内联 JS）：**只跑 promise-finally 一条**。其余五条在纯 QML 语法里
//   会大量误报——例如 QML 属性绑定行 `text: { ... }` 会被对象展开规则当成违规，
//   `??=` 之外的 `&&=` 也常出现在 QML 表达式里。
// 两处 .finally 事故都在 .qml 内联 JS 里，故 .qml 侧必须有覆盖，不能只扫 .js。
//
// ── 已知边界（如实记录，别当万能）──────────────────────────────────────────
// · 逐行正则，**不做词法分析**：跨行写法（`{` 与 `...o` 分处两行）抓不到；
//   为降低字符串误报，匹配前先剥掉同行引号内内容（见 stripStrings），但
//   多行模板字符串与转义引号的极端情形仍可能漏判。
// · 注释行不计违规（isCommentLine）——本仓库大量注释里就写着 `{ ... }` 这类示意文本。
// · 只覆盖上表所列。**运行期的其它 API 缺失不在范围内**，仍需真机验收。
// · 门禁通过 ≠ 能起窗：它只管「这段 JS 能否被引擎解析/这些成员是否存在」。
//
// 用法：node tools/check-qml-js.mjs [--root <dir>] [--verbose]
// 退出码：0 = 干净；1 = 有问题项。
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = (() => {
    const i = process.argv.indexOf("--root");
    return i > 0 ? path.resolve(process.argv[i + 1]) : path.resolve(here, "..");
})();
const verbose = process.argv.includes("--verbose");
const qmlDir = path.join(root, "qml");

const rel = (p) => path.relative(root, p).split(path.sep).join("/");

// ---------- 遍历 qml/** 一次，同时收集 .qml 清单与被 import 的 .js ----------
// 早先实现走两遍（scanQml + scanQmlForFinally 各读一次全树）；合并为一次遍历。
const importRe = /^\s*import\s+"([^"]+\.js)"\s+as\s+\w+/gm;

/** @type {Map<string, string[]>} 被 import 的 .js 绝对路径 → 引入方列表 */
const importedJs = new Map();
/** @type {string[]} 所有 .qml 文件绝对路径 */
const qmlFiles = [];

function collect(dir) {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { collect(p); continue; }
        if (!e.name.endsWith(".qml")) continue;
        qmlFiles.push(p);
        const src = readFileSync(p, "utf8");
        let m;
        importRe.lastIndex = 0;
        while ((m = importRe.exec(src)) !== null) {
            const target = path.resolve(path.dirname(p), m[1]);
            if (!importedJs.has(target)) importedJs.set(target, []);
            importedJs.get(target).push(rel(p));
        }
    }
}
collect(qmlDir);

// ---------- 规则表 ----------
// scopes 决定该规则作用于哪类文件："js" | "qml"。口径依据见文件头「作用范围」节。
const RULES = [
    {
        id: "es-export",
        scopes: ["js"],
        desc: "ES `export` 语句 —— QML import 不走 ES module 解析（顶层/函数内均拒）",
        // 行首 export（含 export default / export { … } / export * from）
        test: (line) => /^\s*export(\s+(default|const|let|var|function|class|\{|\*))/.test(line),
    },
    {
        id: "es-import-stmt",
        scopes: ["js"],
        desc: "ES `import` 语句（QML 侧已用 `import \"x.js\" as N` 完成引入，文件内再写即多余且判死）",
        test: (line) => /^\s*import\s+[\w{*][^;]*\s+from\s+["']/.test(line)
                        || /^\s*import\s+["'][^"']+["']\s*;?\s*$/.test(line),
    },
    {
        id: "object-spread",
        scopes: ["js"],
        desc: "对象展开 `{ ...o }` —— **实测不支持**（数组展开与实参展开支持，见头注）",
        // 只认对象字面量语境的 `{` 后跟 `...`
        test: (line) => /\{\s*\.\.\.[A-Za-z_$(]/.test(line),
    },
    {
        id: "logical-assign",
        scopes: ["js"],
        desc: "逻辑赋值 `??=` / `||=` / `&&=`",
        test: (line) => /(\?\?=|\|\|=|&&=)/.test(line),
    },
    {
        id: "async-function",
        scopes: ["js"],
        desc: "`async` 函数 —— 实测解析即拒（Expected token `;`）",
        // 只认三种 async 形态；不用「行尾有 async 且以 ) 结尾」的宽判据（会误报长行）
        test: (line) => /\basync\s+function\b/.test(line)
                        || /\basync\s+[A-Za-z_$][\w$]*\s*=>/.test(line)
                        || /\basync\s*\(/.test(line),
    },
    {
        // 2026-12-25 增（指挥官令）。真机 UsagePage.qml / SkillsPage.qml 两处都报过
        // `Property 'finally' of object [object Promise] is not a function`——
        // Qt QML JS 引擎的 Promise 无 finally。**唯一同时作用于 .qml 与 .js 的规则**。
        id: "promise-finally",
        scopes: ["js", "qml"],
        desc: "`.finally(...)` —— Qt QML JS 引擎的 Promise 没有 finally（运行期 not a function）",
        test: (line) => /\.finally\s*\(/.test(line),
    },
];

// ---------- 预处理：注释行跳过 + 字符串内容剥离 ----------
const isCommentLine = (line) => {
    const t = line.trim();
    return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
};

// 把同行引号内的内容换成等长占位符，避免 `"… { ...o } …"` 这类字符串被当代码匹配。
// 有意不做完整词法分析：只需消掉最常见的字符串误报，代价是模板字符串跨行不处理
// （见文件头「已知边界」）。
function stripStrings(line) {
    return line
        .replace(/"(?:[^"\\]|\\.)*"/g, (s) => '"'.padEnd(s.length, " "))
        .replace(/'(?:[^'\\]|\\.)*'/g, (s) => "'".padEnd(s.length, " "))
        .replace(/`(?:[^`\\]|\\.)*`/g, (s) => "`".padEnd(s.length, " "));
}

// ---------- 扫描 ----------
const findings = [];

function scanFile(file, scope, lines, importerLabel) {
    const applicable = RULES.filter((r) => r.scopes.includes(scope));
    lines.forEach((raw, i) => {
        if (isCommentLine(raw)) return;
        const line = stripStrings(raw);
        for (const r of applicable) {
            if (!r.test(line)) continue;
            findings.push({
                file: rel(file),
                line: i + 1,
                rule: r.id,
                desc: r.desc,
                text: raw.trim().slice(0, 90),
                importedBy: importerLabel,
            });
        }
    });
}

// .qml 全树（含内联 JS）——按 scopes 自动只会命中 promise-finally
for (const p of qmlFiles) {
    scanFile(p, "qml", readFileSync(p, "utf8").split(/\r?\n/), "(.qml 内联 JS)");
}

// 被 import 的 .js
for (const [file, importers] of importedJs) {
    if (!existsSync(file)) {
        findings.push({
            file: rel(file),
            line: 0, rule: "missing-file",
            desc: "被 QML import 但目标不存在",
            text: "imported by: " + importers.join(", "),
            importedBy: importers.join(", "),
        });
        continue;
    }
    scanFile(file, "js", readFileSync(file, "utf8").split(/\r?\n/),
             importers.join(", "));
}

// ---------- 输出 ----------
console.log("== QML-JS 语法门禁 ==");
console.log(`扫描根：${root}`);
console.log(`.qml 文件：${qmlFiles.length} 个（只跑 promise-finally 一条规则）`);
console.log(`被 QML import 的 .js：${importedJs.size} 个（跑全部 ${RULES.length} 条）`);
if (verbose) {
    for (const [f, imps] of [...importedJs].sort())
        console.log(`  ${rel(f)} ← ${imps.join(", ")}`);
}

if (findings.length === 0) {
    console.log("\n干净：0 项违规。");
    process.exit(0);
}

const byFile = new Map();
for (const f of findings) {
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(f);
}
for (const [file, items] of [...byFile].sort()) {
    console.log(`\n${file} (${items.length})  ← ${items[0].importedBy}`);
    for (const it of items.sort((a, b) => a.line - b.line)) {
        console.log(`  :${it.line} [${it.rule}] ${it.desc}`);
        console.log(`      ${it.text}`);
    }
}
console.log(`\n==== ${findings.length} 项违规 / ${byFile.size} 个文件 ====`);
process.exit(1);