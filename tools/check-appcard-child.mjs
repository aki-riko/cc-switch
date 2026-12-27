#!/usr/bin/env node
// check-appcard-child.mjs — 「AppCard 首层子项不得用 Layout.* 附加属性」静态门禁。
//
// 为什么需要它（§13.7 R1 真缺陷，2026-12-25）：
//   Components.AppCard 的基座 Fluent.Card 把内容挂在 **Item**（不是 Layout）上——
//   Card.qml:252 `Item { id: contentLoader ... }`，default property alias
//   content → contentLoader.data（Card.qml:36）。而 contentLoader 的尺寸来自
//   **anchors**（:261-263 anchors.left/right: parent ＋ anchors.margins:
//   contentPadding），与其父级是否 Layout 无关；autoHeight 形态下 _fitContent
//   只解绑 bottom（:259-260），左右照锚。
//   ⇒ 写在内层根容器上的 `Layout.fillWidth` 之类**附加属性没有对象消费**：
//   宽度不被赋值 ⇒ 内层按 implicitWidth 排布 ⇒ 文本不换行溢出卡外、
//   RowLayout 里的弹簧 Item 失效。真机症状见 apps/auth/prompts/skills 四页。
//   **qmllint 不报**（附加属性语法合法），冒烟也抓不到（node:vm 不跑布局引擎）。
//
// 正确写法（三选一）：`anchors.fill: parent` ／ `anchors.left+right: parent.*`
// ／ `width: parent.width`。改造前的手拼 Rectangle 时代用的正是这些。
//
// 判据（可 grep 的自查办法，指挥官指定口径）：
//   取每个 `Components.AppCard {` 块的**第一层子项**（首个 ColumnLayout／RowLayout／
//   Item／Rectangle／Column／Row／Grid／Flow／Fluent.*／Components.* 起始行），
//   检查该子件**自身的属性区**——即从其下一行起、到「缩进回到自身或更浅」的那一行为止
//   ——内是否出现 `Layout.<prop>:`。命中即违规。
//
//   ⚠ **属性区的边界必须按缩进算死，不能给固定行数窗口**：首层子件常在头几行就写完了
//   宽度绑定（如 anchors.left/right），随后紧跟**孙级**容器的声明；若用「后 10 行」这类
//   固定窗口就会越过孙级的起始行、把孙级的 `Layout.fillWidth`（它本该有，孙级确实在
//   Layout 里）误报成首层的违规。本门禁初版正是这么写的，实测误报 9/13 处
//   （McpDiscoveryDialog:159、ProviderCard:65 等——它们的首层子件都有正确的 anchors 绑定）。
//   现改为：只扫 childIndent 之后、**第一个 indent ≤ childIndent 的非空行之前**的区间。
//
//   注意只看首层子项——深层子件的 Layout.* 是正常的（它们确实在 Layout 里）。
//   确需保留的写 `// appcard-exempt:` 注释豁免。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SCAN_DIRS = ["qml/pages", "qml/shell", "qml/components"];

const CARD_OPEN_RE = /Components\.AppCard\s*\{/;
// 首层子项的候选起始行：任何新容器/控件的声明（缩进比 AppCard 行更深）
const CHILD_START_RE = /^\s*(ColumnLayout|RowLayout|Item|Rectangle|Column|Row|Grid|Flow|Fluent\.\w+|Components\.\w+)\s*\{/;
const LAYOUT_ATTACH_RE = /^\s*Layout\.[A-Za-z]+\s*:/;
const EXEMPT_RE = /appcard-exempt/;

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

// 去掉整行注释与字符串字面量内容（保留列位），避免注释里的示例误报。
function stripLineComments(raw) {
    let inStr = null;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (inStr === null) {
            if (c === "/" && raw[i + 1] === "/") return raw.slice(0, i);
            if (c === '"' || c === "'" || c === "`") inStr = c;
        } else {
            if (c === inStr) inStr = null;
        }
    }
    return raw;
}

function indentOf(line) {
    const m = line.match(/^\s*/);
    return m ? m[0].length : 0;
}

function scan(file) {
    const raw = readFileSync(file, "utf8").split("\n");
    // 原文留一份供豁免注释检索（豁免注释本身是 // 开头，strip 后会丢）
    const lines = raw.map(stripLineComments);
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
        if (!CARD_OPEN_RE.test(lines[i])) continue;
        const cardIndent = indentOf(lines[i]);
        // 找首层子项：比 AppCard 行更深的第一个容器声明行
        let j = i + 1, childIdx = -1;
        for (; j < lines.length; j++) {
            const t = lines[j];
            if (t.trim() === "") continue;
            if (indentOf(t) <= cardIndent) break;      // 出了本块
            if (CHILD_START_RE.test(t)) { childIdx = j; break; }
        }
        if (childIdx < 0) continue;                     // 空卡或纯属性卡，无首层子项
        const childIndent = indentOf(lines[childIdx]);
        // 扫该子件**自身**的属性区：从下一行起，遇「缩进 ≤ childIndent 的非空行」即止
        // （那一行是它的兄弟或父块收尾 ⇒ 已越出本子件）。不用固定行数窗口——见头注释。
        let found = null;
        for (let k = childIdx + 1; k < lines.length; k++) {
            const t = lines[k];
            if (t.trim() === "") continue;
            if (indentOf(t) <= childIndent) break;
            // 🔴 关键边界：撞上**任何嵌套类型声明行**即止——本仓约定「属性写在子件之前」，
            // 故首层子件自己的属性区必然终止于它的第一个嵌套声明处；再往后的
            // Layout.* 属于孙级（孙级确实在 Layout 里，合法）。初版漏了这条，把
            // 孙级的 Layout.fillWidth 误报成首层违规（实测误报 AppsPage:331 等）。
            // ⚠ 边界必须涵盖**任意**类型名而不只是几个容器类：第二版只列了
            // ColumnLayout/RowLayout/Fluent.*，于是 `Repeater {` 不被当边界，扫描穿进
            // 它的 delegate 又误报 RequestDetailDialog:198／UsagePage:900（两者首层
            // 子件其实都有 width: parent.width）。故改为通用判据：缩进更深且形如
            // `TypeName {` 的行即边界（属性行不含 `{`，不会误伤）。
            if (/^\s*[A-Z][A-Za-z0-9_.]*\s*\{/.test(t)) break;
            if (LAYOUT_ATTACH_RE.test(t)) {
                // 豁免：本行或其上 3 行内有 appcard-exempt 标记
                let exempt = EXEMPT_RE.test(raw[k]) || false;
                if (!exempt)
                    for (let q = Math.max(childIdx, k - 3); q <= k; q++)
                        if (EXEMPT_RE.test(raw[q])) { exempt = true; break; }
                found = { line: k + 1, text: raw[k].trim().slice(0, 88), exempt };
                break;
            }
        }
        if (found && !found.exempt)
            hits.push({ line: found.line, childLine: childIdx + 1, text: found.text });
    }
    return hits;
}

let total = 0, scanned = 0;
for (const dir of SCAN_DIRS) {
    const base = path.join(ROOT, dir);
    let ok = false;
    try { statSync(base); ok = true; } catch { /* 目录不存在则跳过 */ }
    if (!ok) continue;
    for (const f of findQmlFiles(base)) {
        scanned++;
        const hits = scan(f);
        if (hits.length === 0) continue;
        total += hits.length;
        console.log(`\n${path.relative(ROOT, f)}（AppCard ${hits.length} 处）：`);
        for (const h of hits.slice(0, 12))
            console.log(`  :${h.line}  首层子项@:${h.childLine} 用了 ${h.text}`);
        if (hits.length > 12) console.log(`  …另有 ${hits.length - 12} 处`);
    }
}
console.log(`\n扫描 ${scanned} 个 qml 文件。`);
console.log(total === 0
    ? "干净：0 处 AppCard 首层子项使用 Layout.* 附加属性。"
    : `违规：${total} 处。改法：内层根容器改用 anchors.fill: parent／anchors.left+right: parent.*/width: parent.width；确需保留加 // appcard-exempt: 理由。`);
process.exit(total === 0 ? 0 : 1);