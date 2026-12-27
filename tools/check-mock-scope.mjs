#!/usr/bin/env node
// check-mock-scope.mjs — `.pragma library` mock 文件里「顶层引用 Api」的静态门禁。
//
// 为什么需要它（v0955 真机缺陷）：qml/pages/**/mock.js 与 qml/tray/mock.js 都是
// `.pragma library`——QML-JS 引擎按独立作用域求值，**没有全局 Api**。Api 只是
// installMock(Api)/ensureRegistered(Api) 的形参；写在函数体外的 `Api.registerMock(...)`
// 在模块加载那一刻就 ReferenceError（真机 route-smoke 报 apps/mock.js:340）。
//
// 这类错误冒烟抓不到：冒烟用 node:vm 把 Api 塞进上下文再 ensureRegistered，
// 加载期与运行期的作用域差异被抹平了。**只有真机（QML-JS）会炸**——故需静态判据。
//
// 判据：逐行扫描每个 mock.js，跳过注释行与字符串字面量；若某行在**任何函数体之外**
// （缩进为 0 且不在 function 块内）出现裸标识符 `Api`，即报错。实现上用括号深度＋
// 花括号深度跟踪：函数定义 `function name(...) {` 之后的花括号层记为「函数内」。
// 保守起见我采取更严的等价判据——**只允许出现在 `function`/`=>` 之后**：凡顶层
// （花括号深度 0）出现 `Api.` 即违规。这与 QML-JS 的实际语义一致：模块顶层代码
// 里的 Api 没有绑定来源。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function findMockFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) {
            if (name === "node_modules" || name.startsWith(".")) continue;
            findMockFiles(full, out);
        } else if (name.endsWith("mock.js")) out.push(full);
    }
    return out;
}

// 去掉行注释与字符串内容后判断该行的 Api 引用是否处于「顶层语句」位置。
// 简化而足够严格的近似：一行若以 `Api.` 或 `= Api.` / `(Api` 等形式出现在**行首
// 非空白即 Api**、且该行不处于 function/对象方法定义的内部缩进层级，即违规。
// 更可靠的口径：先剥注释与字符串，再看 Api 之前是否有未闭合的 `{`（函数体开始）。
function scan(file) {
    const src = readFileSync(file, "utf8");
    const lines = src.split("\n");
    let braceDepth = 0;          // 花括号深度（函数体/对象字面量共用）
    let fnDepth = 0;             // 其中属于 function 体的层数
    const stack = [];            // 每层是否为函数体
    const violations = [];
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        // 剥掉行注释（本仓 mock.js 不用块注释跨行含 Api，够用且不误报）
        let line = raw.replace(/\/\/.*$/, "");
        // 剥字符串字面量内容（避免 "Api." 出现在文案里被误判）
        line = line.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");
        // 本行是否**开启**一个函数体：function ... { 或 => { 或方法简写 name(...) {
        const opensFunction = /\bfunction\b[\s\S]*\{|=>\s*\{|\b[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{\s*$/.test(line);
        // 判定：在本行处理之前若 fnDepth===0 且本行含 Api. ⇒ 顶层引用
        if (fnDepth === 0 && /\bApi\s*\./.test(line))
            violations.push({ line: i + 1, text: raw.trim().slice(0, 90) });
        // 更新花括号栈
        for (const ch of line) {
            if (ch === "{") {
                stack.push(opensFunction);
                if (opensFunction) fnDepth++;
            } else if (ch === "}") {
                const wasFn = stack.pop();
                if (wasFn) fnDepth--;
            }
        }
        opensFunction && false;   // 显式无操作，保持可读
    }
    return violations;
}

// ── 规则二：registerMock("命令名", fnName) 的 fnName 必须在本文件内有定义 ─────────
// 来历（2026-12-26 usage 页真缺陷，route-smoke judge 抓到）：mock.js 注册表新增一行
// `api.registerMock("open_app_config_folder", openAppConfigFolder)` 却忘了写同名函数
// ⇒ 页面一加载就 `ReferenceError: openAppConfigFolder is not defined`
// （usage/mock.js:31）。这类「注册了但没写函数」的形态七道门禁与 check-mock-scope
// 规则一都查不到——规则一只看 Api 引用的层级，不看标识符是否有定义。
// 判据：取 registerMock 第二实参里的**裸标识符**（排除字面量/成员表达式/箭头函数），
// 在本文件内找 `function <name>` 或 `var|let|const <name>` 定义；找不到即违规。
function scanUndefinedMocks(file) {
    const src = readFileSync(file, "utf8");
    const lines = src.split("\n");
    // 收集本文件内的函数/变量定义名
    const defined = new Set();
    for (const line of lines) {
        const bare = line.replace(/\/\/.*$/, "");
        for (const m of bare.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)/g)) defined.add(m[1]);
        for (const m of bare.matchAll(/\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)/g)) defined.add(m[1]);
    }
    const violations = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].replace(/\/\/.*$/, "");
        for (const m of line.matchAll(/registerMock\(\s*"[^"]+"\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
            if (!defined.has(m[1]))
                violations.push({ line: i + 1, text: lines[i].trim().slice(0, 90), name: m[1] });
        }
    }
    return violations;
}

const files = [path.join(ROOT, "qml", "pages"), path.join(ROOT, "qml", "tray")]
    .filter((d) => { try { statSync(d); return true; } catch { return false; } })
    .flatMap((d) => findMockFiles(d));

let total = 0;
console.log(`扫描 mock.js：${files.length} 个`);
for (const f of files) {
    const v = scan(f);
    if (v.length === 0) continue;
    total += v.length;
    console.log(`\n${path.relative(ROOT, f)}：${v.length} 处`);
    for (const x of v.slice(0, 12))
        console.log(`  :${x.line}  ${x.text}`);
    if (v.length > 12) console.log(`  …另有 ${v.length - 12} 处`);
}
console.log(total === 0 ? "\n规则一（顶层 Api 引用）：干净 0 处。"
                        : `\n规则一违规：${total} 处（把注册挪进 installMock(Api)/ensureRegistered(Api) 调用的子函数）。`);

// ---- 规则二输出 ----
let undefTotal = 0;
for (const f of files) {
    const v = scanUndefinedMocks(f);
    if (v.length === 0) continue;
    undefTotal += v.length;
    console.log(`\n${path.relative(ROOT, f)}：registerMock 引用未定义函数 ${v.length} 处`);
    for (const x of v) console.log(`  :${x.line}  ${x.name} :: ${x.text}`);
}
if (undefTotal > 0)
    console.log(`\n规则二违规：${undefTotal} 处（补上同名 function，或改用已有的 handler）。`);
else
    console.log("规则二（registerMock 目标有定义）：干净 0 处。");

process.exit((total === 0 && undefTotal === 0) ? 0 : 1);