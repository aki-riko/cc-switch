#!/usr/bin/env node
// check-qml-scope.mjs — 「成员引用前缀必须等于声明所在对象的 id」静态门禁。
//
// 为什么需要它（v1200 真机缺陷，CliInstallSection/PluginsPage）：
// QML 成员查找走**真实对象树**。声明落在嵌套容器（如 ColumnLayout { id: col }）里，
// 就只能用该容器 id 访问；用外层 id 去点（section.foo）真机抛 Cannot read member
// of undefined/null；反向同理（挂在根上的声明用内层 id 引用，importDialog._importing
// 实为 control._importing）。node:vm 冒烟把 stub 塞进上下文后作用域差异被抹平，
// **冒烟抓不到，只有真机会炸**——故需静态判据。
//
// 判据（指挥官裁决口径）：对每条 `PREFIX.MEMBER` 引用——
//   · MEMBER 须在本文件有声明（property/function）。文件内多处同名声明 ⇒ 无法静态
//     定源，跳过（宁漏勿假阳）；
//   · 声明宿主 = 声明行所在最内层带 id 的对象；文件顶层声明宿主 = 根对象 id
//     （QML 语义：id 命名整个开放对象及其后代属性区）；
//   · PREFIX 是本文件登记的 id 且 ≠ 宿主 ⇒ 违规；PREFIX 未登记 ⇒ 跳过；
//   · 违规行或上一行含 `qmscope-exempt` 注释 ⇒ 豁免。
// 保守面（已知漏报，接受）：绑定赋值误认声明、多行字面量里的伪声明、跨对象
// 「父 id 引子对象成员」的合法形态均会跳过或不报；本门禁只抓 v1200 那一类
// 「声明在 A、引用写 B.id」的确定性错位。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["qml/pages", "qml/shell", "qml/components"];

const ID_RE = /(?:^|[^\w$.])id\s*:\s*([A-Za-z_$][\w$]*)/;
const PROP_DECL_RE = /\b(?:readonly\s+)?(?:default\s+)?(?:required\s+)?property\s+(?:[\w$.]+(?:<[^>]*>)?)\s+([A-Za-z_$][\w$]*)/;
const FUNC_DECL_RE = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/;
const REF_RE = /\b([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\b/g;

function findQmlFiles(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) {
            if (name === "node_modules" || name.startsWith(".")) continue;
            findQmlFiles(full, out);
        } else if (name.endsWith(".qml")) out.push(full);
    }
    return out;
}

// 剥掉行注释与字符串内容；返回 [code, comment]。字符串**内容**替换为空格（保留
// 长度与列位置），这样 `{ id: "claude" }` 这类对象字面量键不会伪装成 QML id 声明，
// 引号里的花括号也不会干扰结构解析。
function stripLine(raw) {
    let inStr = null, ci = raw.length;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (inStr) { if (c === "\\") { i++; continue; } if (c === inStr) inStr = null; }
        else if (c === '"' || c === "'") inStr = c;
        else if (c === "/" && raw[i + 1] === "/") { ci = i; break; }
    }
    let out = "";
    let prev = null;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (i >= ci) { out += c; continue; }
        if (prev !== null && prev !== c) {          // 字符串字符 → 空格
            out += " ";
            if (c === prev) inStr = null;
            prev = null;
            continue;
        }
        if (inStr === null && (c === '"' || c === "'")) { inStr = c; prev = c; out += " "; continue; }
        if (inStr !== null) { prev = c; out += (c === "\n" ? "\n" : " "); continue; }
        prev = null;
        out += c;
    }
    return [out, raw.slice(ci)];
}

function scan(file) {
    const lines = readFileSync(file, "utf8").split("\n");
    const idsInFile = new Set();
    // ---- 第一遍：结构扫描。维护对象栈；每个对象槽 {id}。
    // id 归属规则：`X { id: y` —— id 命中时回填给**它前面最近开启的空槽**（从栈顶
    // 往下找第一个 id===null 的槽即最新开对象，正常 QML 写法下就是所属对象）。
    // 每行记录：行首宿主（声明归属用）、行内新声明（成员→宿主）。
    const stack = [];
    const lineHost = new Array(lines.length);   // 每行开始时的宿主 id（null=顶层）
    const declHostAt = [];                      // {line, member, host}
    let rootId = null;
    for (let i = 0; i < lines.length; i++) {
        const [code] = stripLine(lines[i]);
        ID_RE.lastIndex = 0;
        const idHits = [];
        let m;
        while ((m = ID_RE.exec(code))) { idHits.push(m[1]); idsInFile.add(m[1]); }
        // 行首宿主（用于本行声明归属；取行开始时栈中最近的已登记 id）。
        let host = null;
        for (let k = stack.length - 1; k >= 0; k--)
            if (stack[k].id !== null) { host = stack[k].id; break; }
        lineHost[i] = host;
        // 处理花括号与 id。单行内「先 { 后 id」⇒ id 属于该 `{` 开的对象：
        // 逐字符扫，遇 `{` 入栈；遇 `id:` 词（前后非标识符字符）时把名字回填给
        // 栈中最近的空槽（最新开的、尚未命名对象即其所属）。
        for (let j = 0; j < code.length; j++) {
            const ch = code[j];
            if (ch === "{") { stack.push({ id: null }); continue; }
            if (ch === "}") { if (stack.length) stack.pop(); continue; }
            if (ch !== "i" || !/[A-Za-z_$]/.test(code[j - 1] || " ")) continue;
            const mm = /^id\s*:\s*([A-Za-z_$][\w$]*)/.exec(code.slice(j));
            if (!mm) continue;
            const beforeOk = j === 0 || !/[A-Za-z0-9_$.]/.test(code[j - 1]);
            if (!beforeOk) continue;
            idsInFile.add(mm[1]);
            for (let k = stack.length - 1; k >= 0; k--)
                if (stack[k].id === null) { stack[k].id = mm[1]; break; }
            j += mm[0].length - 1;
        }
        // 本行成员声明：宿主 = 行尾栈中最近的已登记 id；若无 ⇒ 看是否在顶层对象
        // 刚打开且 id 尚未出现（后续行才写 id）——此时先记 null，二遍结算为根 id。
        const dm = code.match(PROP_DECL_RE) || code.match(FUNC_DECL_RE);
        if (dm) {
            let h = null;
            for (let k = stack.length - 1; k >= 0; k--)
                if (stack[k].id !== null) { h = stack[k].id; break; }
            declHostAt.push({ line: i + 1, member: dm[1], host: h });
        }
    }
    // ---- 第二遍：根 id = 文件第一个顶层对象的 id。深度 0 处开的对象即根。
    let depth = 0;
    for (let i = 0; i < lines.length; i++) {
        const [code] = stripLine(lines[i]);
        const opens = [...code].filter((c) => c === "{").length;
        const closes = [...code].filter((c) => c === "}").length;
        if (depth === 0 && opens > 0) {
            const idM = code.match(ID_RE);
            if (idM) { rootId = idM[1]; break; }
            for (let k = i + 1; k < Math.min(i + 9, lines.length); k++) {
                const [c2] = stripLine(lines[k]);
                if (c2.includes("{")) break;
                const m2 = c2.match(ID_RE);
                if (m2) { rootId = m2[1]; break; }
            }
            break;
        }
        depth += opens - closes;
    }
    // 声明表：member -> [{host,line}]；host null 且 depth==0（顶层声明）⇒ 根 id。
    const decls = new Map();
    for (const d of declHostAt) {
        const arr = decls.get(d.member) || [];
        arr.push({ host: d.host ?? rootId, line: d.line });
        decls.set(d.member, arr);
    }
    // ---- 引用核对 ----
    const violations = [];
    for (let i = 0; i < lines.length; i++) {
        const [code, comment] = stripLine(lines[i]);
        if (comment.includes("qmscope-exempt")) continue;
        const prev = i > 0 ? stripLine(lines[i - 1])[1] : "";
        if (prev.includes("qmscope-exempt")) continue;
        REF_RE.lastIndex = 0;
        let mm;
        while ((mm = REF_RE.exec(code))) {
            const [, prefix, member] = mm;
            if (!idsInFile.has(prefix)) continue;
            const ds = decls.get(member);
            if (!ds || ds.length === 0) continue;
            if (ds.length > 1) continue;               // 同名多处 ⇒ 宁漏勿假阳
            const host = ds[0].host;
            if (host === prefix) continue;
            violations.push({ line: i + 1, text: lines[i].trim().slice(0, 90), member, host, got: prefix, declLine: ds[0].line });
        }
    }
    return { violations, rootId };
}

let total = 0;
for (const dir of SCAN_DIRS) {
    const base = path.join(ROOT, dir);
    try { statSync(base); } catch { continue; }
    for (const f of findQmlFiles(base)) {
        const { violations, rootId } = scan(f);
        if (violations.length === 0) continue;
        total += violations.length;
        console.log(`\n${path.relative(ROOT, f)}（根 id=${rootId}）：${violations.length} 处`);
        for (const x of violations.slice(0, 15))
            console.log(`  :${x.line}  ${x.member}（声明@:${x.declLine} 宿主=${x.host}）被 ${x.got} 引用  |  ${x.text}`);
        if (violations.length > 15) console.log(`  …另有 ${violations.length - 15} 处`);
    }
}
console.log(total === 0 ? "干净：0 处 id 前缀与声明宿主不一致。"
                        : `违规：${total} 处（把声明挪到引用前缀所在对象，或改用正确前缀；确属合法跨层引用则在该行加 qmscope-exempt 注释）。`);
process.exit(total === 0 ? 0 : 1);