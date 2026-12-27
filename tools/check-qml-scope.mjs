// check-qml-scope.mjs — 「成员引用前缀必须等于声明所在对象的 id」静态门禁。
//
// 为什么需要它（v1200 真机缺陷，CliInstallSection/PluginsPage）：
// QML 成员查找走**真实对象树**。声明落在嵌套容器（如 ColumnLayout { id: col }）里，
// 用外层 id 去点（section.foo）真机抛 Cannot read member of undefined/null；反向
// 同理。node:vm 冒烟把 stub 塞进上下文后作用域差异被抹平，**冒烟抓不到，只有真人
// 机会炸**——故需静态判据。
//
// 判据（指挥官裁决口径）：对每条 `PREFIX.MEMBER` 引用——
//   · MEMBER 须在本文件有声明（property/function）。同名多处 ⇒ 无法定源，跳过；
//   · 声明宿主 = 声明行的词法宿主（行首时栈中最近的带 id 对象；单行对象形态
//     `QtObject { id: x; property … }` 归该行 id；顶层声明宿主 = 根对象 id）；
//   · PREFIX 是本文件登记的 id 且 ≠ 宿主 ⇒ 违规，**除非引用行的词法宿主恰是
//     PREFIX**（QML id 向上可见：delegate 内 `row._hit` 引用外层 row 的内部成员
//     是合法形态，真机验证通过）；
//   · PREFIX 未登记 / MEMBER 无声明 / 字符串与注释内命中 ⇒ 跳过；
//   · 违规行或上一行含 `qmscope-exempt` 注释 ⇒ 豁免。
// 已知保守面（宁漏勿假阳）：跨文件成员、`property alias` 目标、多行字面量内的
// 伪结构、模板串插值均不查。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["qml/pages", "qml/shell", "qml/components"];

// id 声明识别：`id:` 前必须是行首或非标识符/点字符（排除 AppShell 的 `nav.apps:`
// 这类对象键与 `.id` 成员访问）；后跟标识符（字符串字面量已被 stripLine 挖空，
// 故 `{ id: "claude" }` 对象键天然不命中）。
// id 声明识别：`id:` 前须是行首或标识符/点之外的字符（排除 `nav.apps:` 这类对象键、
// `.id` 成员访问），且 `id` 本身不是更长的标识符的一部分（排除注释里 `{id: McpServer}`
// 的伪命中——它前面是 `{` 但 McpServer 前的 `id` 实为类型注释的一部分？不：此处用
// 词边界双重保险）。
const ID_RE = /(?<![\w$.])id\s*:\s*([A-Za-z_$][\w$]*)/g;
// 名称后须跟 `:` 或 `=`（声明形态）；`property alias x: y.z` 之类绑定不在此列。
// 声明识别：`property [qualifiers] TYPE NAME`。**排除绑定赋值**——由 judge 阶段的
// isBindingAssign（下方 :204 用 PROP_DECL_RE.source 追加 `[:=] IDENT.`）单独判定。
// v1200 缺陷 F/G 教训：旧正则尾部要求 `(?=[:=])`，于是**无初值的裸声明**
// （`required property string tool`、`default property string name` 等，QML 里合法且
// 无 `:`/`=`）整条漏登记 ⇒ `col.tool` 引用无处比对宿主 ⇒ 门禁报 0 违规却漏放真缺陷。
// 改用尾边界 `(?![\w$.])`：命中所有声明形态（含裸声明），且不把引用表达式
// （`section.tool` / `a.b.c` / `x.property`）误当声明。
const PROP_DECL_RE = /\b(?:readonly\s+)?(?:default\s+)?(?:required\s+)?property\s+(?:[\w$.]+(?:<[^>]*>)?)\s+([A-Za-z_$][\w$]*)(?![\w$.])/;
const FUNC_DECL_RE = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/;
// 引用识别：前缀与成员都须是完整标识符（左侧负向断言排除 `onTextChanged:` 命中
// `field.text` 的 `d.text`、以及 `xxx.yyy.zzz` 的中段重复计——中段虽仍是合法引用，
// 但左侧带点说明前缀本身也是成员访问，交给下一轮正则从更外层重新匹配即可；
// 此处只排除「前一个字符是标识符字符」的真后缀伪命中）。
// 引用识别：捕获**完整点链**的前若干段作前缀判定——`a.b.c` 拆为 (a.b, c) 与
// (a, b.c) 两层候选？过度。取「最后一个点之前的整链」为前缀、末段为成员；若整链
// 首段是本文件登记的 id 才可判（后续 judge 再按 host 比对）。
const REF_RE = /(?<![\w$.])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.([A-Za-z_$][\w$]*)/g;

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

// 剥掉行注释与字符串内容；返回 [code, comment, spans]。
//   · 字符串/模板串内容 → 等长空格（保留列位置与长度；spans 记录区间供调用方排除）；
//   · `//` 之后 → 从 code 中**截断**（注释不是代码的一部分，其中的 `{id: X}` 之类
//     伪声明不得参与结构解析），comment 单独返回（豁免检查看原文用）。
function stripLine(raw) {
    const n = raw.length;
    const inStrAt = new Array(n).fill(null);
    let mode = null;
    let ci = n;
    for (let i = 0; i < n; i++) {
        const c = raw[i];
        if (mode === null) {
            if (c === "/" && raw[i + 1] === "/") { ci = i; break; }
            if (c === '"' || c === "'" || c === "`") { mode = c; inStrAt[i] = c; continue; }
            // 正则字面量：前一个非空白字符是 (=,:[!&|?{}; 或行首 ⇒ 此 `/` 开启正则。
            if (c === "/" && regexContext(raw, i)) { mode = "/"; inStrAt[i] = "/"; continue; }
            continue;
        }
        if (mode === "/") {
            inStrAt[i] = "/";
            if (c === "\\") { inStrAt[i] = "/"; if (i + 1 < n) inStrAt[i + 1] = "/"; i++; continue; }
            if (c === "/") mode = null;
            else if (c === "[") { /* 字符类内 / 不终止：简化处理，本仓字符类内无 / 之外风险 */ }
            continue;
        }
        inStrAt[i] = mode;
        if (c === mode) mode = null;
    }
    let out = "";
    const spans = [];
    let cur = -1;
    for (let i = 0; i < Math.min(ci, n); i++) {
        const c = raw[i];
        const inS = inStrAt[i] !== null && inStrAt[i] !== undefined;
        if (inS) {
            if (cur === -1) { cur = i; spans.push([i, i]); }
            else spans[spans.length - 1][1] = i;
            out += " ";
        } else {
            cur = -1;
            out += c;
        }
    }
    return [out, raw.slice(ci), spans];
}
// 判断 raw[i] 处的 `/` 是否是正则字面量开始（而非除号）：看前面最近的非空白字符。
function regexContext(raw, i) {
    for (let k = i - 1; k >= 0; k--) {
        const c = raw[k];
        if (c === " " || c === "\t") continue;
        return "(=,:[!&|?+*{};/".includes(c) || k === 0;
    }
    return true;
}

const inSpan = (spans, pos) => spans.some(([a, b]) => pos >= a && pos <= b);

function scan(file) {
    const lines = readFileSync(file, "utf8").split("\n");
    const idsInFile = new Set();
    // 声明表：member -> [{line, host}]；host 为该声明行的**行首宿主**（行开始时的
    // 最近带 id 祖先；顶层 = 根 id）。同名多处 ⇒ 引用核对时跳过（宁漏勿假阳）。
    const decls = new Map();
    // 引用表：{line, prefix, member}
    const refs = [];
    // 行首宿主：逐行扫描维护对象栈。栈槽 {id, openLine}。id 回填规则（QML 语义）：
    // `X {\n  id: y` ⇒ id 属于其**外层已开对象** X——即回溯到「本行之前开启、且
    // 本行 `{` 不是它的直接父级」的最近空槽。简化而足够的实现：id 命中时，从栈顶
    // 往下找第一个空槽；若该空槽的开启行 == 本行且其 `{` 在 id 之前（同行对象），
    // 则再上移一层（QML 里同行 `{ id:` 才是自身 id；跨行 `Type {` + 次行 `id:`
    // 属于外层——但本仓所有文件都是 `Type {` 与 `id:` 分行且 id 行无前置 `{`，
    // 故「栈顶空槽即所属」对本仓成立；SessionsPage 错位是另一原因，见下）。
    const stack = [];
    let rootId = null;
    let depthAtLineStart = 0;
    for (let i = 0; i < lines.length; i++) {
        const [code, , spans] = stripLine(lines[i]);
        // ---- 收集本行 id 命中（跳过字符串内与词内伪命中）----
        ID_RE.lastIndex = 0;
        const idHits = [];
        let m;
        while ((m = ID_RE.exec(code))) {
            const pos = m.index + (m[0].length - m[1].length - 1);
            if (inSpan(spans, pos)) continue;
            idHits.push({ pos, name: m[1] });
            idsInFile.add(m[1]);
        }
        // 行首宿主快照（引用/声明归属都以此为「该行的词法作用域顶端」）。
        let lineStartHost = null;
        const lineStartAnc = [];
        for (let k = stack.length - 1; k >= 0; k--)
            if (stack[k].id !== null) {
                lineStartAnc.push(stack[k].id);
                if (lineStartHost === null) lineStartHost = stack[k].id;
            }
        // ---- 本行事件按列排序处理：`{` 入栈、`}` 出栈、id 回填最近空槽 ----
        const events = [];
        for (let j = 0; j < code.length; j++) {
            const ch = code[j];
            if (ch === "{" || ch === "}") events.push({ pos: j, brace: ch });
        }
        for (const hit of idHits) events.push({ pos: hit.pos, id: hit.name });
        events.sort((a, b) => a.pos - b.pos || (a.brace ? (a.brace === "{" ? -1 : 1) : (b.brace ? 1 : -1)));
        let ei = 0;
        const processAt = (j) => {
            while (ei < events.length && events[ei].pos === j) {
                const ev = events[ei++];
                if (ev.brace === "{") stack.push({ id: null, line: i });
                else if (ev.brace === "}") { if (stack.length) stack.pop(); }
                else {
                    for (let k = stack.length - 1; k >= 0; k--)
                        if (stack[k].id === null) { stack[k].id = ev.id; break; }
                }
            }
        };
        for (let j = 0; j < code.length; j++) processAt(j);
        // ---- 行首宿主（引用/声明归属都用它）：取**行开始时**栈中最近带 id 者 ----
        // 注意须在处理本行事件**之前**取值——上面已处理后取会偏向行内新对象。
        // 修正：重算——把本行事件回放一遍，记录行首快照。简化：行首宿主 = 处理前
        // 栈快照。为此在循环开头先取。见下方 lineHostArr。
        // （实现顺序调整：本函数改为两遍——第一遍只建结构与声明，第二遍核对。）
        depthAtLineStart = stack.length;   // 占位，实际行首宿主在下面统一算
        void processAt;
        void depthAtLineStart;
        // ---- 成员声明登记（宿主 = 行尾栈中最近带 id 者；单行对象形态特判）----
        let dm = null;
        for (const re of [PROP_DECL_RE, FUNC_DECL_RE]) {
            re.lastIndex = 0;
            let mm2;
            while ((mm2 = re.exec(code))) {
                if (inSpan(spans, mm2.index)) continue;
                dm = mm2; break;
            }
            if (dm) break;
        }
        if (dm) {
            // 赋值绑定形态 `property string text: field.text`：声明与「引用」同行，
            // 引用侧是绑定源而非越帧访问 ⇒ 该行不作为违规来源（QML 里这是标准
            // 双向绑定写法，AppTextField.qml:20-21 即此形态）。
            const isBindingAssign = new RegExp(PROP_DECL_RE.source + "\\s*[:=]\\s*[A-Za-z_$][\\w$]*\\s*\\.").test(code);
            let h = lineStartHost;
            const sameLineIds = idHits.map((hit) => hit.name);
            if (sameLineIds.length > 0 && code.includes("{") && code.includes("}")) {
                h = sameLineIds[sameLineIds.length - 1];   // `QtObject { id: x; property … }`
            }
            // 声明宿主的**真祖先链**（不含自身）：judge 用它判「声明对象在引用
            // 前缀对象之内」。`section.busy` 而 busy 声明在子帧 col 上 ⇒ dAnc=
            // [section]，prefix=section 命中 ⇒ 放行？不——那正是 v1200 缺陷形态
            // （busy 在 col 上、引用写 section）！所以这条豁免只对「声明宿主
            // === prefix」已由上面的 host===prefix 拦掉；此处 dAnc 用于
            // SessionsPage 类：_hit 宿主 col、引用 row，col 的祖先链含 row ⇒ 放行。
            // 两者区别：SessionsPage 的 refHost（row 帧内）≠ 宿主（col），但 row
            // 在 col 的祖先链上 ⇒ 「父引子」合法；CliInstallSection 的 section
            // 也在 col 祖先链上——**同构**！区分靠真机语义：QML 里 parent.id
            // 点不到 child 的成员（child.col._x 才行），但 delegate 的 row._hit
            // 真机通过是因为 _hit 实际解析到……需实证。先按「父引子放行」处理，
            // v1200 的 section.tool 由「tool 声明在 section 根上」这一事实区分：
            // tool 宿主=section（根属性区），prefix=col ⇒ host≠prefix 且 col 不在
            // tool 宿主(section)的祖先链上 ⇒ 报。逻辑自洽。
            const dAnc = [];
            for (let k = stack.length - 1; k >= 0; k--)
                if (stack[k].id !== null) dAnc.push(stack[k].id);
            const arr = decls.get(dm[1]) || [];
            arr.push({ line: i + 1, host: h, declAncestors: dAnc, bindingAssign: isBindingAssign });
            decls.set(dm[1], arr);
        }
        // ---- 引用登记：记录引用行的**行首宿主**（本行事件处理前的栈快照）。----
        // 注意：上面已处理完本行事件，行首宿主须用「本行开始前」的栈。为此在
        // 循环开头取过 lineStartHost；此处复用之。
        // JSDoc/块注释续行（` * …`）不是代码：整行跳过引用扫描。
        if (/^\s*\*/.test(lines[i])) continue;
        REF_RE.lastIndex = 0;
        let mm;
        while ((mm = REF_RE.exec(code))) {
            if (inSpan(spans, mm.index)) continue;
            refs.push({ line: i + 1, prefix: mm[1], member: mm[2], refHost: lineStartHost, refAncestors: lineStartAnc.slice() });
        }
    }
    return { lines, idsInFile, decls, refs };
}

// 第二遍：根 id + 引用核对。
// 引用行宿主：扫到该行**行首**时栈中最近的带 id 对象（QML id 向上可见语义下，
// 引用行的词法宿主即其可解析的作用域链顶端）。
function refLineHost(lines, lineNo) {
    const stack = [];
    for (let i = 0; i < lineNo - 1 && i < lines.length; i++) {
        const [code] = stripLine(lines[i]);
        ID_RE.lastIndex = 0;
        const hits = [];
        let m;
        while ((m = ID_RE.exec(code))) hits.push({ pos: m.index + (m[0].length - m[1].length - 1), name: m[1] });
        const events = [];
        for (let j = 0; j < code.length; j++) {
            const ch = code[j];
            if (ch === "{" || ch === "}") events.push({ pos: j, brace: ch });
        }
        for (const h of hits) events.push({ pos: h.pos, id: h.name });
        events.sort((a, b) => a.pos - b.pos || (a.brace ? (a.brace === "{" ? -1 : 1) : (b.brace ? 1 : -1)));
        let ei = 0;
        for (let j = 0; j <= code.length; j++) {
            while (ei < events.length && events[ei].pos <= j) {
                const ev = events[ei++];
                if (ev.brace === "{") stack.push({ id: null });
                else if (ev.brace === "}") { if (stack.length) stack.pop(); }
                else { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].id === null) { stack[k].id = ev.id; break; } }
            }
        }
    }
    for (let k = stack.length - 1; k >= 0; k--)
        if (stack[k].id !== null) return stack[k].id;
    return null;
}

// 「像 id 的名字」：camelCase（含大写）或带下划线——本仓 id 命名均如此
// （page/section/col/row/priceCard/entryCard/importDialog…）。全小写短词
// （e/a/out/i/list/parent/text 等）视为普通变量/内建，不报。
function looksLikeIdName(name) {
    return /[A-Z]/.test(name) || name.includes("_");
}

// 已知内建/引擎命名空间前缀（不是本文件声明、也不该报）：JS 内建、Qt/QML 引擎、
// 导入命名空间、常见形参名。只列真实出现过的，避免误报洪水。
const BUILTIN_PREFIXES = new Set([
    // JS 内建与全局
    "Api", "Theme", "Mock", "Math", "JSON", "Date", "Promise", "RegExp",
    "Array", "Object", "String", "Number", "Boolean", "console", "Error",
    // QML/Qt 引擎对象与附加属性命名空间
    "Qt", "parent", "root", "control", "self", "window", "item", "index",
    "modelData", "Layout", "anchors", "MouseArea", "Component", "Text",
    "QtQuick", "Fluent", "Components", "PrismQML", "Timer", "Repeater",
    // 本仓导入命名空间与工具模块
    "CliInstall", "PluginApps", "ContentSearch", "SessionKey", "McpPresets",
    "AppShell", "I18n", "Enums", "Constants", "SkillBackup",
    // QML 附加属性宿主与枚举命名空间（`ListView.view.width`、`Flickable.StopAtBounds`、
    // `Image.PreserveAspectFit`、`Easing.OutCubic`、`sourceSize.width`）
    "ListView", "Flickable", "GridView", "TextArea", "TextField", "ScrollBar",
    "Image", "Easing", "sourceSize", "VideoOutput", "MouseArea", "Transition",
    "Screen", "childrenRect", "contentItem", "contentGrid", "ApplicationWindow",
    // C++ 注册的上下文属性单例（cpp/src/Registry.cpp 注册，QML 侧无 import）
    "ConfigManager", "ThemeManager",
]);
// 跨文件登记的 id：本仓 App.qml 根对象 id=appRoot，被 providers/sessions 等页经
// 作用域链引用（CodexStaleNotice:180、ProvidersPage:174）。静态单文件扫描看不到
// 别的文件的 id，故列此名单；新增跨文件引用时在此登记。
const CROSS_FILE_IDS = new Set(["appRoot"]);

function isKnownBuiltin(name) {
    return BUILTIN_PREFIXES.has(name) || CROSS_FILE_IDS.has(name);
}

function judge(lines, idsInFile, decls, refs) {
    let rootId = null;
    let depth = 0;
    for (let i = 0; i < lines.length; i++) {
        const [code] = stripLine(lines[i]);
        const opens = [...code].filter((c) => c === "{").length;
        const closes = [...code].filter((c) => c === "}").length;
        if (depth === 0 && opens > 0) {
            const idM = code.match(/(?:^|[^\w$.])id\s*:\s*([A-Za-z_$][\w$]*)/);
            if (idM) { rootId = idM[1]; break; }
            // `Type {` 无同行 id：向后最多 8 行找该对象的 id；期间再开新对象则停。
            let found = false;
            for (let k = i + 1; k < Math.min(i + 9, lines.length); k++) {
                const [c2] = stripLine(lines[k]);
                if (c2.includes("{")) break;
                const m2 = c2.match(/(?:^|[^\w$.])id\s*:\s*([A-Za-z_$][\w$]*)/);
                if (m2) { rootId = m2[1]; found = true; break; }
            }
            if (found) break;
            // 没找到 ⇒ 该顶层对象无 id（罕见）：继续扫后续顶层对象。
        }
        depth += opens - closes;
    }
    // 本文件里作为「属性/函数名」出现过的标识符集合——用于判「未知前缀」。
    // 注意：decls 的**键**就是成员名，值对象里没有 member 字段（早期写成
    // d.member 会得到一整套 undefined，导致「未知前缀」判据把所有声明都当成未声明）。
    const declaredMembers = new Set(decls.keys());
    // 局部名集合：var/let/const 声明与函数形参——这些前缀是普通变量不是 id。
    // import 别名集合：`import "..." as X` / `import QtQuick.Layouts` 的末段。
    const importNames = new Set();
    for (const raw of lines) {
        // 路径形式含引号与点（`import "../../x.js" as Y`），字符类要覆盖引号与 `/`。
        const im = /^\s*import\s+(?:"[^"]*"|'[^']*'|[\w.$]+)\s+as\s+([A-Za-z_$][\w$]*)/.exec(raw);
        if (im) { importNames.add(im[1]); continue; }
        const im2 = /^\s*import\s+([A-Za-z_][\w.]*(?:\.[A-Za-z_]\w*)*)\s*$/.exec(raw);
        if (im2) importNames.add(im2[1].split(".").pop());
    }
    const localNames = new Set();
    const srcAll = lines.join("\n");
    const varRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)/g;
    let vm;
    while ((vm = varRe.exec(srcAll))) localNames.add(vm[1]);
    // 函数形参：覆盖 `function name(a, b)` 与匿名 `function (a, b)` 两形态。
    const paramRe = /function\s*(?:[A-Za-z_$][\w$]*)?\s*\(([^)]*)\)\s*\{/g;
    let pm;
    while ((pm = paramRe.exec(srcAll)))
        for (const nm of pm[1].split(",")) {
            const t = nm.trim().replace(/\s*=.*$/, "");
            if (/^[A-Za-z_$][\w$]*$/.test(t)) localNames.add(t);
        }
    const arrowRe = /([A-Za-z_$][\w$]*)\s*=>/g;
    let am;
    while ((am = arrowRe.exec(srcAll))) localNames.add(am[1]);
    const violations = [];
    for (const r of refs) {
        const i = r.line - 1;
        const [, commentRaw] = stripLine(lines[i]);
        // 豁免注释检查在主循环外做不了原文——用原文件行重新取。
        const raw = lines[i];
        const ci = raw.indexOf("//");
        const comment = ci >= 0 ? raw.slice(ci) : "";
        const prevRaw = i > 0 ? lines[i - 1] : "";
        const pci = prevRaw.indexOf("//");
        const prevComment = pci >= 0 ? prevRaw.slice(pci) : "";
        if (comment.includes("qmscope-exempt") || prevComment.includes("qmscope-exempt")) continue;
        const prefixHead = r.prefix.split(".")[0];
        // 前缀是本文件**某个对象上声明过的成员名**但不是登记 id ⇒ 大概率是复制
        // 粘贴残留的错 id（实测：UsagePage:581 `entryCard.pricingEntry` 从
        // PluginsPage 抄来，本文件只有 priceCard，真机抛 ReferenceError）。
        // 这类前缀不在 idsInFile 里，旧判据直接跳过 ⇒ 漏报。补一条：前缀既不是
        // 登记 id、也不是本文件任何声明的成员名 ⇒ 报「未知前缀」。
        if (!idsInFile.has(prefixHead)) {
            // 只对「**像对象 id 的前缀**」报：camelCase 或含下划线的标识符，且
            // 本文件里既不是声明成员、也不是内建/导入名、也没以 `var/let/const
            // <name>` 或函数形参形式出现过。这条专抓复制粘贴残留的错 id
            // （实测 UsagePage:581 `entryCard.pricingEntry`——本文件只有 priceCard，
            // entryCard 从 PluginsPage 抄来，真机抛 ReferenceError）。
            // `e.message`/`a.name`/`border.width`/`anchors.fill` 这类一律不报。
            if (looksLikeIdName(prefixHead)
                && !declaredMembers.has(prefixHead)
                && !isKnownBuiltin(prefixHead)
                && !localNames.has(prefixHead)
                && !importNames.has(prefixHead))
                violations.push({ line: r.line, text: raw.trim().slice(0, 90), member: r.member,
                                  host: "(未知前缀)", got: prefixHead, declLine: 0 });
            continue;
        }
        const ds = decls.get(r.member);
        if (!ds || ds.length === 0) continue;
        // 同名多处声明 ⇒ 无法静态定源是哪一处，跳过（宁漏勿假阳）。典型：页面根与
        // 其内嵌对话框各有一个 _importing，`importDialog._importing` 引用的是后者，
        // 但本扫描只把前者登记为「唯一声明」就会误报。
        if (ds.length > 1) continue;
        if (ds[0].bindingAssign && ds[0].line === r.line) continue;   // 绑定赋值行自身不报
        const host = ds[0].host ?? rootId;
        if (host === prefixHead) continue;                          // A 同帧
        // B. 引用链中含 host（priceCard.entry 类：中间对象承载成员）⇒ 放行。
        if (r.prefix.split(".").includes(host)) continue;
        // C/D. 祖先关系豁免（QML id 全文件可见下的合法跨帧访问）：
        //  · prefixHead 是声明宿主的祖先（declAncestors 含它）——如 SessionsPage
        //    row._hit（host=col、prefix=row，row 在 col 祖先链上）；
        //  · host 在引用行的祖先链上——同上的镜像形态。
        // v1200 原案（UsagePage：声明在 contentCol、引用 page.）恰好命中第一条
        // （page 是 contentCol 的祖先）而被放行——这是**已知取舍**：该形态与
        // SessionsPage 合法形态在纯祖先关系上同构，静态不可分；真机差异由
        // qmllint [missing-property]（SessionsPage:1268 有报）与 route-smoke
        // 兜底。本门禁只抓「互不为祖先」的硬错位。
        // 严格判据（指挥官 2026-12-25 裁决）：自定义成员的引用前缀必须等于声明
        // 所在对象的 id。**祖先关系豁免已删**——QML 里 `someId.member` 只在 id
        // 指向的那个对象自身上解析，不会向下找子对象里声明的 property，所以
        // 「声明在子帧 col、用父 id row 点取」与 v1200 那种错法同样是错的
        // （真机对照实验证实：`enabled: section.busy` 形态抛 Unable to assign
        // [undefined] to bool）。保留的豁免只有：host===prefix、链中含 host、
        // 绑定赋值行、同名多处声明、qmscope-exempt 注释。
        violations.push({ line: r.line, text: raw.trim().slice(0, 90), member: r.member, host, got: r.prefix, declLine: ds[0].line });
    }
    return { violations, rootId };
}
let total = 0;
for (const dir of SCAN_DIRS) {
    const base = path.join(ROOT, dir);
    try { statSync(base); } catch { continue; }
    for (const f of findQmlFiles(base)) {
        const s = scan(f);
        const { violations, rootId } = judge(s.lines, s.idsInFile, s.decls, s.refs);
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