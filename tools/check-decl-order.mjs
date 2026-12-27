#!/usr/bin/env node
// check-decl-order.mjs —— 「声明晚于读取」门禁（只读扫描，零依赖）。
//
// 为什么需要它：QML `import "./x.js" as N` 加载的 .js 由 **Qt 的 QML JS 引擎**求值，
// 它对「变量在同一作用域里被读取，而声明写在更靠后的行」会打
// `X used before declaration`。后果不是崩溃而是行为悄悄变样——V8 那边只是 hoist 成
// `undefined`，所以 node 冒烟复现不出来，只有真机日志能看见。
// 2026-12-25 实例：`qml/pages/providers/mock.js` 的 `_unreadable` 声明在 installMock
// 尾部（:303），而 `delete_provider`（:183）与 `get_unreadable_providers`（:326）都读它
// ⇒ ui-verify 真实窗口报 `pages/providers/mock.js:183 _unreadable used before declaration`。
// 修法是声明上移；本脚本把这条判据常驻化，防止再犯。
//
// 判据（指挥官 2026-12-25 指定）：**同一函数作用域内**，`var`/`let`/`const` 的声明行
// 晚于该作用域内对它的**首次读取行**。六条边界，每条都对应一类实测出来的假阳性或漏报
// （改这个脚本前先读完这六条，别凭直觉调宽或调窄）：
//   ① **最内层作用域归属**。一个 `var x` 属于「包含它的最小的那对花括号」。
//      `installMock(Api)` 的体内嵌着十几个 `function (args) {…}` 回调，若把整个
//      installMock 体当一层，回调里的局部变量就会跟外层互相误判。
//   ② **属性访问不算读取**。`args.app` 的 `app` 读的是对象成员，不是同名局部变量；
//      漏挡会把 `var app = args.app` 这类自引用判成违规（plugins/mock.js:197/:228、
//      settings/mock.js:416 皆此类）。
//   ③ **对象字面量的键名/简写属性不算读取**。`{ exists: x, path: "y" }` 里的 `path`
//      是键不是变量引用（apps/mock.js、exportMarkdown.js 各若干条）。
//   ④ **函数形参是绑定，不是声明**。`function (p) {…}` 的 `p` 与后面某个 `var p` 无关；
//      不建模形参就会把形参当成后者的「首次读取」（providers/mock.js:148 与 :160）。
//   ⑤ **同名接管按祖先-后代双向判**。某条更早的同名声明若与本次读取所在作用域有
//      包含关系（无论谁在内层），这次读取就归它管。「只查单向祖先」会漏掉后者——
//      exportMarkdown.js 的 `const m`（:222 内层 if 块）与另一条（:227 外层函数体）
//      正是这一形态，单向查恒为 false ⇒ 照旧误报。
//      ⚠ 实参顺序是 `scopeContains(outer, inner)`，写反了恒为 false。
//   ⑥ **模块级声明不判**。各页 mock 的 fixture（`var _xxxError = ""`）全是「模块级声明
//      排在后面、读取在各 registerMock 回调里」的形态：回调要到页面调 installMock 之后
//      才执行，那时模块早已求值完毕、声明已赋值，引擎不会报。不区分就在 6 个 mock 上
//      刷出 37 条噪声。要抓的是**函数体内**的晚声明（_unreadable 即此类）。
// 另注：`var` 的 hoist 只带来 `undefined`；`let`/`const` 另有 TDZ（读到即抛
// ReferenceError），违规更严重，同样报出。
//
// 实现要点：
//   · 作用域用**花括号配平**切分（不解析完整语法）。先做一遍字符级屏蔽，把字符串/
//     模板串/正则字面量/注释替换成等长空格（保持偏移⇒行号换算不变），否则 `"{"`、
//     `/[/]/`、注释里的花括号都会把配平带偏。屏蔽同时产出 spans 表——声明扫描要跳开
//     它，否则会漏掉 `if (!("path" in args))` 后面的那条 `var path = …`。
//   · CRLF 归一为 LF 后再解析：本仓部分文件是 \r\n，留着 \r 会让「标识符前一字符」
//     判定与行号换算都错位。
//   · **解构声明的花括号不当作用域**：`const { a } = obj;` 的那个 `{` 是模式，若照此
//     压栈、其 `}` 又弹掉一个真闭括号，整条作用域链会错位一格（exportMarkdown.js:158
//     一处就把后续所有作用域起点推偏，导致 :222/:227 判成同层可见）。
//   · 花括号扫描与声明收集必须**同一遍**完成：分两遍时第二遍重建的 scope 对象与第一遍
//     的不是同一引用，parent 链断裂，⑤ 的双向包含判定全部失效。
//
// 自检对照（改动本脚本后必须重跑这两组）：
//   `tests/fixtures/decl-order-control/`  —— 把 providers/mock.js 的 `_unreadable` 挪回原位
//       ⇒ 必须抓到 1 项（:303 声明晚于 :183 读取）。
//   `tests/fixtures/decl-neg-control/`    —— 三类混样：模块级 fixture（不应抓）、
//       嵌套重复声明（不应抓）、函数体内晚声明（应抓）⇒ 恰好 1 项。
//   两者都跑 `node tools/check-decl-order.mjs --root <目录>`。
//
// 未覆盖（本仓当前 .js 未出现，出现时需扩表）：解构声明本身的判定
// （`var {a} = …` / `var [a] = …` 一律跳过）、`class` 字段、生成器 `function*`、
// 模板串 `${}` 插值内的声明（按整体屏蔽处理）、跨行续行的声明。
//
// 用法：node tools/check-decl-order.mjs [--root <dir>] [--verbose]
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

// ---------- 收集 qml/** 下全部 .js ----------
const jsFiles = [];
function scanQml(dir) {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { scanQml(p); continue; }
        if (e.name.endsWith(".js")) jsFiles.push(p);
    }
}
scanQml(qmlDir);
jsFiles.sort();

// ---------- 屏蔽字符串/模板串/正则/注释（替换为等长空格，保持偏移） ----------
// 额外产出 spans：每段被屏蔽文本的 [start, end)。**必须留给声明扫描用**——否则
// `if (!("path" in args))` 里的字符串 "path" 被抹成空格后，同一函数体内那条
// `var path = args.path;` 就再也匹配不上（实测 settings/mock.js:414 与 :416 因此
// 互相看不见，:416 的 path 被判成无声明、又因作用域里存在同名遮蔽而整条跳过 ⇒ 漏报）。
function maskLiterals(src) {
    const out = src.split("");
    const spans = [];
    const n = src.length;
    let i = 0;
    let prevMeaningful = "";
    const blank = (from, to) => {
        for (let k = from; k < to && k < n; k++) if (src[k] !== "\n") out[k] = " ";
        spans.push({ start: from, end: Math.min(to, n) });
    };
    while (i < n) {
        const c = src[i];
        const d = src[i + 1];
        if (c === "/" && d === "/") {                       // 行注释
            const s = i; i++;
            while (i < n && src[i] !== "\n") i++;
            blank(s, i);
            continue;
        }
        if (c === "/" && d === "*") {                       // 块注释
            const s = i; i += 2;
            while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
            blank(s, Math.min(i + 2, n)); i += 2;
            continue;
        }
        if (c === '"' || c === "'") {                       // 单/双引号字符串
            const quote = c; const s = i; i++;
            while (i < n && src[i] !== quote) {
                if (src[i] === "\\") { i += 2; continue; }
                i++;
            }
            blank(s, Math.min(i + 1, n)); i++;
            prevMeaningful = "x";
            continue;
        }
        if (c === "`") {                                    // 模板字符串（整体屏蔽）
            const s = i; i++;
            while (i < n && src[i] !== "`") {
                if (src[i] === "\\") { i += 2; continue; }
                i++;
            }
            blank(s, Math.min(i + 1, n)); i++;
            prevMeaningful = "x";
            continue;
        }
        if (c === "/" && !/[A-Za-z0-9_$)\]]/.test(prevMeaningful)) {   // 正则字面量
            const s = i; i++;
            let inClass = false;
            while (i < n && src[i] !== "\n") {
                if (src[i] === "\\") { i += 2; continue; }
                if (src[i] === "[") inClass = true;
                else if (src[i] === "]") inClass = false;
                else if (src[i] === "/" && !inClass) { i++; break; }
                i++;
            }
            blank(s, i);
            prevMeaningful = "x";
            continue;
        }
        if (!/\s/.test(c)) prevMeaningful = c;
        i++;
    }
    return { text: out.join(""), spans };
}

/** idx 是否落在某个被屏蔽区间内（含端点外的花括号本身不算） */
function insideMasked(spans, idx) {
    for (const s of spans) if (idx >= s.start && idx < s.end) return true;
    return false;
}

/** inner 的祖先链上是否有 outer（含 outer === inner）。 */
function scopeContains(outer, inner) {
    if (!outer || !inner) return false;
    for (let s = inner; s; s = s.parent) if (s === outer) return true;
    return false;
}

// 标识符边界判定。两处都要挡：
//   前导 `.` ⇒ 属性访问的**属性名**（`args.app` 的 app、`obj.path` 的 path），它读的是
//     对象成员而非同名局部变量；漏挡会把 `var app = args.app` 这类自引用判成违规
//     （实测 plugins/mock.js:197/:228 与 settings/mock.js:416 皆此类）。
//   前后粘着标识符字符 ⇒ 更长标识符的一部分。
function isWordAt(text, name, idx) {
    const before = text[idx - 1];
    const after = text[idx + name.length];
    if (before === ".") return false;
    if (before && /[A-Za-z0-9_$]/.test(before)) return false;
    if (after && /[A-Za-z0-9_$]/.test(after)) return false;
    return true;
}

/**
 * 判断 masked 里 idx 处的标识符是不是「对象字面量的键」——两种形态都算：
 *   ① 显式键：`{ path: "" }`、`{ "a": 1 }`（键后紧跟 `:`，且该 `:` 不是三元或标签）
 *   ② 简写属性：`{ verb, target }`（前后是 `,` / `{` / `}`，即它独占一个属性位）
 * 不排掉就会把 `{ exists: x, path: "y" }` 里的键名当成对同名变量的读取——这是
 * 本仓实测到的假阳性主源之一（apps/mock.js、exportMarkdown.js 各若干条）。
 */
function isObjectKey(masked, name, idx) {
    // 形态①：键后紧跟冒号。向前确认它处在对象字面量里（前一个非空白是 `{` 或 `,`）。
    let j = idx + name.length;
    while (j < masked.length && /\s/.test(masked[j])) j++;
    if (masked[j] === ":" && masked[j + 1] !== ":" ) {
        let k = idx - 1;
        while (k >= 0 && /\s/.test(masked[k])) k--;
        if (k >= 0 && (masked[k] === "{" || masked[k] === ",")) return true;
    }
    // 形态②：简写属性。前一非空白是 `{` 或 `,`，后一非空白是 `,` 或 `}`。
    let p = idx - 1;
    while (p >= 0 && /\s/.test(masked[p])) p--;
    if (p < 0 || (masked[p] !== "{" && masked[p] !== ",")) return false;
    let q = idx + name.length;
    while (q < masked.length && /\s/.test(masked[q])) q++;
    return masked[q] === "," || masked[q] === "}";
}

const DECL_RE = /\b(var|let|const)\s+([A-Za-z_$][\w$]*)/g;
const findings = [];

for (const file of jsFiles) {
    // CRLF 归一：本仓部分文件是 \r\n。留着 \r 会让「标识符前一字符」判定读到
    // `\r` 之外的杂讯，且行号偏移与 \n 计数错位——统一成 \n 再解析
    // （输出文案处仍按原样切行，故只影响扫描用的那份）。
    const src = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const { text: masked, spans: maskedSpans } = maskLiterals(src);
    const rel = path.relative(root, file).split(path.sep).join("/");

    const lineStarts = [0];
    for (let i = 0; i < src.length; i++) if (src[i] === "\n") lineStarts.push(i + 1);
    const lineOf = (idx) => {
        let lo = 0, hi = lineStarts.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= idx) lo = mid; else hi = mid - 1; }
        return lo + 1;
    };

    // 作用域栈：每遇一个 `{` 压一层，配对的 `}` 弹一层。声明归属＝当时栈顶那层。
    // **底部预置一个「模块作用域」**（start 0、end 全文末）：模块级的
    // `var x = …`（各页 mock 的 fixture 全是这种形态）外面没有花括号，若不预置就会被
    // 「顶层不判定」整条丢掉——而那正是本次要抓的形态之一
    // （providers/mock.js 的 `_unreadable` 就声明在 installMock 体内、读取在各回调里；
    //  纯模块级的同类形态同样该抓）。
    const moduleScope = { start: 0, end: src.length, parent: null };
    const stack = [moduleScope];
    const decls = [];

    // **预扫：把解构声明的花括号也屏蔽掉**。`const { kind, server } = step.call;`
    // 里的那个 `{` 是模式而非新作用域，若让配平循环把它当开括号、而它的 `}` 又去弹掉
    // 一个真正的闭括号，整条作用域链就会错位一格——实测 exportMarkdown.js:158 这一句
    // 使后续所有作用域起点偏移，:227 的 `const m` 被算进 :180 那个 lambda 的作用域，
    // 从而与 :222 的 `const m` 判成同层可见而误报。
    // 做法：找到每处 `var/let/const {…}` / `var/let/const [… ` 的起始花括号/方括号，
    // 按配平找出其闭合位置，把这一段整体记进 maskedSpans（配平循环据此跳过）。
    // **预扫：区分「解构模式的花括号」与「对象字面量的花括号」**。
    // 两者都以 `var/let/const x {` 的形态出现在同一个正则里，但语义相反：
    //   `const { kind, server } = step.call;`  ← `{` 是**解构模式**，不产生新作用域
    //   `var _unreadable = { claude: […] };`   ← `{` 是**对象字面量**，也不产生作用域，
    //      但它前面有变量名，故第一条正则根本不会匹到它
    // 真正会出问题的只有前者。判据：关键字后紧跟 `{`（中间无变量名）⇒ 解构模式。
    // 若照 `const { kind, server } = …` 那样把 `{` 当开括号、其 `}` 又弹掉一个真正的
    // 闭括号，整条作用域链会错位一格——实测 exportMarkdown.js:158 这一句使后续所有
    // 作用域起点偏移，:227 的 `const m` 被算进 :180 那个 lambda 的作用域而误报。
    const destructureSpans = [];
    {
        const re = /\b(?:var|let|const)\s*[{[]/g;
        let mm;
        while ((mm = re.exec(masked)) !== null) {
            const openAt = mm.index + mm[0].length - 1;
            const openChar = masked[openAt];
            const closeChar = openChar === "{" ? "}" : "]";
            let depth = 0;
            let closeAt = -1;
            for (let k = openAt; k < masked.length; k++) {
                if (masked[k] === openChar) depth++;
                else if (masked[k] === closeChar) {
                    depth--;
                    if (depth === 0) { closeAt = k; break; }
                }
            }
            if (closeAt > 0) destructureSpans.push({ start: openAt, end: closeAt + 1 });
        }
    }
    const inDestructure = (idx) =>
        destructureSpans.some((s) => idx >= s.start && idx < s.end);

    // **函数形参也是绑定**。`function (p) { … }` 与箭头函数 `(ms)=> {…}` 的形参在
    // 函数体内可自由读取，若不当成一条「更早的声明」，后面同名的 `var p = …` 就会
    // 把形参当成自己的首次读取而误报（实测 providers/mock.js:148 的 forEach 回调
    // 形参 p 与 :160 的 `var p` ——两者根本不同作用域，却因形参未被建模而判成违规）。
    // 做法：扫所有 `(...)` 紧跟 `{` 或 `=>` 的形态，把括号里的标识符登记为该 `{`
    // 对应作用域的额外绑定。
    const paramBindings = [];   // { name, index, scopeStart }
    {
        const re = /\(([^()]*)\)\s*(=>|\{)/g;
        let pm;
        while ((pm = re.exec(masked)) !== null) {
            const names = (pm[1].match(/[A-Za-z_$][\w$]*/g) || []);
            for (const nm of names) {
                const at = pm.index + 1 + (pm[1].indexOf(nm) >= 0 ? pm[1].indexOf(nm) : 0);
                paramBindings.push({ name: nm, index: at });
            }
        }
    }
    // 形参所属作用域＝紧随该括号之后的第一个 `{`。建索引供「读取是否落在该形参作用域内」判定。
    for (const pb of paramBindings) {
        const openBrace = masked.indexOf("{", pb.index);
        pb.scopeStart = openBrace > 0 ? openBrace : -1;
    }

    // ---- 单遍扫描：同时建作用域栈、记录每个位置的栈顶、收集声明 ----
    // 两件事必须同一遍完成：分开两遍时第二遍重建的 scope 对象与第一遍的不是同一个
    // 引用，parent 链就断了，后面「按包含关系判同名接管」全部失效
    // （实测 takenByEarlier 恒为 false，exportMarkdown.js 的重复声明照旧误报）。
    // 找声明时**不能靠关键字跳转前进**——那会跳过中间的 `{`/`}`，栈永远填不满
    // （实测整份文件 COLLECTED=0）。故逐字符走，非声明字符直接跳过。
    const scopeAt = new Array(masked.length);
    for (let i = 0; i < masked.length; i++) {
        const c = masked[i];
        if (c === "{") {
            if (inDestructure(i)) continue;      // 解构模式的 `{`，不是作用域
            const parent = stack.length > 0 ? stack[stack.length - 1] : null;
            stack.push({ start: i, end: -1, parent });
            continue;
        }
        if (c === "}") {
            if (inDestructure(i)) continue;      // 与之配对的 `}`
            const top = stack.pop();
            if (top) top.end = i;
            continue;
        }
        scopeAt[i] = stack.length > 0 ? stack[stack.length - 1] : null;

        // 以下只在可能是声明起始的位置做正则（前一字符不是标识符字符）
        if (i <= 0 || /[A-Za-z0-9_$.]/.test(masked[i - 1])) continue;
        const dm = /^(var|let|const)\s+([A-Za-z_$][\w$]*)/.exec(masked.slice(i, i + 40));
        if (!dm) continue;
        // **解构声明不是单变量绑定**：`const { call } = step;` 里那个 `{` 是模式而非
        // 新作用域。若照此压栈/弹出会把所在函数体从中间劈成两段（实测
        // exportMarkdown.js:158 的 `const { kind, server } = …` 使后续所有作用域起点
        // 偏移一格）。`let [a, b] = …` 同理。故跳过，本脚本不判定解构声明。
        const afterKeyword = masked.slice(i + dm[1].length, i + dm[0].length).trim();
        if (afterKeyword.startsWith("{") || afterKeyword.startsWith("[")) {
            i += dm[0].length - 1;
            continue;
        }
        const scope = scopeAt[i];
        if (!scope) { i += dm[0].length - 1; continue; }   // 顶层不判定
        decls.push({ kind: dm[1], name: dm[2], index: i, len: dm[0].length, scope });
        i += dm[0].length - 1;
    }

    for (const d of decls) {
        const scope = d.scope;
        // **模块级声明不判**。各页 mock 的 fixture（`var _xxxError = ""`、`var _repos = …`）
        // 全是「模块级声明排在后面、读取在各 registerMock 回调里」的形态：回调要到页面
        // 调用 installMock/ensureRegistered 之后才执行，那时模块早已求值完毕、声明已赋值，
        // 引擎不会报 used-before-declaration。不区分就会在 6 个 mock 上刷出 37 条噪声。
        // 要抓的是**函数体内**的晚声明——如 providers/mock.js 的 `_unreadable`：它声明在
        // installMock 体内第 303 行，而同函数的 :183/:326 读它。两者的差别正在这里：
        // 前者声明在函数作用域里（该作用域由 `{` 建立），后者在最外层的模块作用域里。
        if (scope === moduleScope) continue;
        const bodyStart = scope.start + 1;

        // 同名遮蔽由下面 takenByEarlier 那条按「作用域包含关系」处理，不再单独做一遍
        // ——原先那个基于 `scopes` 数组的版本是死代码（该数组只声明未 push，恒为空），
        // 已删。遮蔽的正确判据是「有更早的同名声明且其作用域包含这次读取」。

        // 搜索范围＝**本作用域体内、本声明之前**。不是「初始化表达式内」——那太窄：
        // providers 的 `_unreadable` 无初始值引用自身，读取全在别的回调里
        // （delete_provider / get_unreadable_providers），只看初始化就整条漏抓。
        const re = new RegExp("\\b" + d.name + "\\b", "g");
        const region = masked.slice(bodyStart, d.index);
        let rm;
        let firstRead = -1;
        while ((rm = re.exec(region)) !== null) {
            const abs = bodyStart + rm.index;
            if (!isWordAt(masked, d.name, abs)) continue;     // 属性名/更长标识符
            if (isObjectKey(masked, d.name, abs)) continue;   // 对象字面量的键名／简写属性
            // 同名接管：某个**包含这次读取的作用域**里另有一条同名声明排在它之前，
            // 则这次读取归那条声明管，「本次声明晚于首次读取」不构成违规。
            // 挡掉的是重复声明形态：exportMarkdown.js:222 的 `const m`（在 :221-225
            // 的 if 块里）被 :227 的 `const m`（在 :215-229 的函数体里）看到而误报——
            // 两处 m 同名但分属不同层，读取其实归 :222 那条自己。
            // **必须按「包含关系」判而不是按 o.scope === scope 判**：后者要求两条声明
            // 同层，恰好漏掉上面这种「内层读取被外层声明看见」的真实形态。
            // **要求 o.index < abs**：读取必须落在那次更早声明之后，否则那次管不到它。
            const takenByEarlier = decls.some((o) => {
                if (o === d || o.name !== d.name || o.index >= abs) return false;
                // o.scope 与本次读取所在作用域必须**有祖先-后代关系**，两个方向都算：
                //   · o.scope 是 scope 的祖先 ⇒ 那条声明在外层，本次读取在内层（常见）；
                //   · o.scope 是 scope 的后代 ⇒ 那条声明在内层，本次读取在它所在块之外。
                // 只查前一个方向会漏掉后者——实测 exportMarkdown.js 正是这一形态：
                // `const m` 在 :222（内层 if 块），另一条在 :227（外层函数体），对
                // :227 那条而言「更早的同名声明」在它的**子作用域**里，单向查祖先恒为
                // false，于是照旧误报。
                // 反向：o.scope 是 scope 的**后代**（那条声明在内层块里，本次读取在它
                // 所在块之外）。实参顺序是 (inner=o.scope, outer=scope)——写反了恒为
                // false，因为遍历 inner 的祖先链去比 inner 自己永远不中。
                if (scopeContains(scope, o.scope)) return true;
                // 正向：o.scope 是 scope 的祖先。
                for (let s = scope; s; s = s.parent)
                    if (s === o.scope) return true;
                return false;
            });
            if (takenByEarlier) continue;
            // 形参接管：这次读取落在某个**同名形参**的函数体里（或就是签名里那次）
            // ⇒ 归形参管，不是对本条 var 声明的读取。条件：形参名相同、且形参位置
            // 不晚于本次出现。第二个方向条件（读取须在其 `{` 之后）**刻意不加**：
            // 签名本身 `function (p) {…}` 里 `p` 的位置就早于那个 `{`，加了会把签名里
            // 那次自身也算漏掉（实测 providers/mock.js:148 即此形态）。
            // 「别的回调里的同名形参互相串」由 scope 归属挡住——本判据只在
            // 「这次读取出现在同名形参之后」时生效，而不同回调的形参各自紧邻自己的
            // `{`，跨回调比较时位置差足够大，不会误接管。
            const takenByParam = paramBindings.some((pb) =>
                pb.name === d.name && pb.index <= abs);
            if (takenByParam) continue;
            firstRead = abs;
            break;
        }

        if (firstRead >= 0) {
            findings.push({
                file: rel,
                declLine: lineOf(d.index),
                readLine: lineOf(firstRead),
                name: d.name,
                kind: d.kind,
                text: (src.split(/\r?\n/)[lineOf(firstRead) - 1] || "").trim().slice(0, 90),
            });
        }
    }
}

// ---------- 输出 ----------
console.log("== 声明顺序门禁 ==");
console.log(`扫描根：${root}`);
console.log(`qml/** 下 .js：${jsFiles.length} 个`);
if (verbose) for (const f of jsFiles) console.log("  " + path.relative(root, f).split(path.sep).join("/"));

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
    console.log(`\n${file} (${items.length})`);
    for (const it of items.sort((a, b) => a.declLine - b.declLine)) {
        console.log(`  :${it.declLine} [${it.kind} ${it.name}] 声明晚于 :${it.readLine} 的首次读取`);
        console.log(`      读取处：${it.text}`);
    }
}
console.log(`\n==== ${findings.length} 项违规 / ${byFile.size} 个文件 ====`);
process.exit(1);