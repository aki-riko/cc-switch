// layout-fill-survey — 第八道门禁：Layout 直接子项的裸 width/height。
// ColumnLayout / RowLayout 的直接子项写了裸 width: / height: 绑定，却没有对应
// Layout.preferredWidth|preferredHeight|maximumWidth|maximumHeight|fillWidth|
// fillHeight|minimum* 声明。这类裸声明会被父布局的尺寸分配覆盖（本仓实证：
// McpPage toolRow `width: parent.width` 被 ColumnLayout 覆盖成 implicitWidth
// 246 ⇒ 工具行竖排，2026-12-26 --snap 读数证实）。
//
// 判定口径（三版迭代后的终版，前两版的错法写在判定处注释里）：
//   · 只看**紧邻外层帧**的类型是否 ColumnLayout/RowLayout（中间隔着
//     ScrollArea/Flickable/Loader 等非 Layout 宿主时不算——它们不消费 Layout.*）。
//   · 宽/高维度分别豁免：写了任一宽向 Layout.* 即豁免 width，高向同理。
//   · 行内或上 3 行内有 `layout-fill-exempt` 标记的行豁免（照 check-appcard-child
//     的 appcard-exempt 先例）。现行豁免 3 处＝AppCard delegate 手算高度惯用法
//     （auth/prompts/skills，ColumnLayout 遵守显式 height，良性）。
//   · 注释行不算。字符串里的 width: 不做完美解析（QML 里少见，误差可接受）。
//
// 用法：node tools/check-layout-fill.mjs [--report] [--minsum-only] [--root <dir>]
//   默认扫 qml/、有候选 exit 1（门禁）；--report 恒 exit 0（只列不改判）；
//   --minsum-only ＝只跑规则②且恒 exit 0（最小单测用，见下 ④）；
//   --root <dir> 换普查根（反向对照用）。
//
// 反向对照复跑步骤（验收/回归时照做，必须命中后 exit 1）：
//   ① 修复前 McpPage 快照：
//        node tools/check-layout-fill.mjs --root tests/fixtures/layoutfill-ctl/pre
//      应报 pre/McpPage-prefix.qml:473 `width: parent ? parent.width : 0`。
//   ② 合成对照（规则① 4 例全中＋豁免负例；目录内含 pre/ 子目录故共 5 条）：
//        node tools/check-layout-fill.mjs --root tests/fixtures/layoutfill-ctl
//      应报 Control.qml 的 :13/:24/:37/:50 四处＋pre/McpPage-prefix.qml:473，
//      且「有 preferredWidth 仍报 height」的负例在列（:37/:50），无漏报无误报。
//   ③ 当前树：node tools/check-layout-fill.mjs 应 exit 0（3 处良性均已豁免）。
//   ④ 规则②最小单测（正 3 负 3，恰好 3 条 [minsum]、exit 0）：
//        node tools/check-layout-fill.mjs --minsum-only --root tests/fixtures/layoutfill-ctl/minsum-ctl
//      P1（直挂控件 500＞420）/P2（行包装 300+200+spacing＞420）/P3（容器包装
//      300＞100… 现夹具为 420）应全报；N1 隐式宽/N2 无 fillWidth/N3 豁免不报。
//   ⑤ 真实历史快照（tests/fixtures/appcard-gate-ctl/pre-fix/ 四页修复前形态）：
//        node tools/check-layout-fill.mjs --minsum-only --root tests/fixtures/appcard-gate-ctl/pre-fix
//      ⚠ 预期 **0 命中**（不是回归失败）：SkillsPage:603 的超宽来自按钮组
//      隐式文案宽（字面和仅 200＜420），本规则明言抓不到隐式宽（见试错记录
//      「已知漏报」）。此目录的价值＝验证规则①在新形态上不误报＋B 案重构后
//      可复跑对照。
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const REPORT_ONLY = process.argv.includes("--report");
// --minsum-only：只跑规则②（preferredWidth < 子项字面量最小宽度和），跳过规则①。
// 用途＝本规则的最小单测（正/反夹具目录喂 --root，不必陪跑规则①的既有断言）。
const MIN_SUM_ONLY_FLAG = process.argv.includes("--minsum-only");
// 可选 --root <dir>：普查根目录（默认 qml/；反向对照用 tests/fixtures/ 下目录喂旧形态文件）
const rootIdx = process.argv.indexOf("--root");
const ROOT = rootIdx >= 0 && process.argv[rootIdx + 1] ? process.argv[rootIdx + 1] : "qml";
const LAYOUT_TYPES = ["ColumnLayout", "RowLayout"];
const SIZE_LAYOUT_PROPS = /\bLayout\.(fillWidth|fillHeight|preferredWidth|preferredHeight|minimumWidth|minimumHeight|maximumWidth|maximumHeight)\s*:/;

function qmlFiles(dir, out) {
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name);
        const st = readdirSync(dir, { withFileTypes: true }).find((e) => e.name === name);
        if (st.isDirectory()) qmlFiles(p, out);
        else if (name.endsWith(".qml")) out.push(p);
    }
    return out;
}

const findings = [];
for (const file of qmlFiles(ROOT, [])) {
    const src = readFileSync(file, "utf8");
    const lines = src.split("\n");
    // 栈元素：{ type, indent, bodyStart(对象头行号) }
    const stack = [];
    for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const code = raw.replace(/\/\/.*$/, "");
        // 跟踪对象头：indent + Type {
        const headM = code.match(/^(\s*)(?:readonly\s+property[^=]*=\s*)?([A-Z][A-Za-z0-9_.]*)\s*\{/);
        const closeM = /^\s*\}/.test(code);
        if (headM) {
            const ind = headM[1].length;
            while (stack.length && stack[stack.length - 1].indent >= ind) stack.pop();
            stack.push({ type: headM[2], indent: ind, bodyStart: i });
            continue;
        }
        if (closeM) {
            // 找到与之匹配的栈帧：弹出所有 indent ≥ 本行缩进 −1 的帧（近似配平）
            const ind = raw.match(/^\s*/)[0].length;
            while (stack.length && stack[stack.length - 1].indent > ind - 1) stack.pop();
            continue;
        }
        // 判「最深帧的直接父帧是否 Layout 类型」。
        // ⚠ 三版教训：①首版拿栈顶问「是不是 Layout」——栈顶是当前行所在对象，
        //   问错对象；②二版找「任意更外层的 Layout 祖先」——过报：ScrollArea /
        //   Flickable / Loader 这类**非 Layout 宿主**夹在中间时，外层 ColumnLayout
        //   管不到这个子项（如 AuthPage:264 的 parent 是 ScrollArea 内容宿主，
        //   裸 width 合法）。正解＝只看**紧邻的外一层帧**的类型。
        if (stack.length < 2) continue;
        const inner = stack[stack.length - 1];
        const parentFrame = stack[stack.length - 2];
        if (!LAYOUT_TYPES.includes(parentFrame.type.replace(/^.*\./, ""))) continue;
        // 直接父就是 Layout ⇒ 本对象的尺寸由父布局分配，裸 width/height 会被覆盖。
        // 豁免判定按维度分开：写了 fillWidth/preferredWidth 等任一**宽向**声明
        // 即豁免 width；高向同理。单侧有声明不豁免另一侧（对照 4 验证过）。
        const region = lines.slice(inner.bodyStart, i + 1).join("\n").replace(/\/\/.*$/gm, "");
        const hasW = /\bLayout\.(fillWidth|preferredWidth|minimumWidth|maximumWidth)\s*:/.test(region);
        const hasH = /\bLayout\.(fillHeight|preferredHeight|minimumHeight|maximumHeight)\s*:/.test(region);
        const wM = code.match(/^\s*width\s*:/);
        const hM = !wM && code.match(/^\s*height\s*:/);
        if (wM && hasW) continue;
        if (hM && hasH) continue;
        if (!wM && !hM) continue;
        // 行内豁免：本行或其上 3 行内有 layout-fill-exempt 标记
        // （照 check-appcard-child 的 appcard-exempt 先例，2026-12-26 指挥官裁定接入）
        let exempted = false;
        for (let k = Math.max(0, i - 3); k <= i; k++)
            if (lines[k].includes("layout-fill-exempt")) { exempted = true; break; }
        if (exempted) continue;
        if (!MIN_SUM_ONLY_FLAG)
            findings.push({ rule: "fill", file: file.replace(/\\/g, "/"), line: i + 1,
                            prop: wM ? "width" : "height", text: raw.trim(),
                            inType: inner.type, parentType: parentFrame.type });
    }
}

// ==================== 规则② min-width-sum（2026-12-27 追加） ====================
// 判据（终版，三版迭代见文末「试错记录」）：带数值 `Layout.preferredWidth:N`
// 的 **ColumnLayout** 帧 F，其首层直接子项 G（任意类型）若声明 `Layout.fillWidth`
// 且 **G 自身或其紧邻外层 RowLayout 包装的行**的字面量宽度需求和
// （preferredWidth/minimumWidth 字面和 ＋ spacing×(n−1)）＞ N ⇒ 候选。
// 语义：F 声称只有 N 宽，子项却声称"填满我"且自身装不下 N ⇒ Qt 布局按子项
// 最小尺寸反推 F 变宽，N 是虚标 ⇒ 兄弟栏被挤（Skills 坍缩实锤机制）。
// 依据＝2026-12-27 布局坍缩：SkillsPage.qml:603 左列 ColumnLayout
// `Layout.preferredWidth: 420`，其工具行（RowLayout fillWidth，:608）实测把
// 左列撑到 ≈1622（--snap toolRow W=1622），右侧 detailPane 挤到 x≈1278 W=2
// （z-cmp2 实证）。
// 「无高度吸收子项」半边（坍缩的另一半）**有意不入本规则**：实验证明不可见
// 根级 Item{fillHeight} 拿不到分配（z-cmp 系列 fillerH=0），静态判定无从落地，
// 只能靠 A 案空态块自带 fillHeight＋内衬垫修复。本规则只保**水平下限**。
// 判定边界（改脚本前必读）：
//   · 隐式/表达式宽不计入 ⇒ sum 是下限。真实树 SkillsPage:608 工具行的字面量
//     和仅 200（其余为按钮隐式文案宽），**当前不命中**——命中它需要运行期
//     implicitWidth，超出静态能力；该处由 B 案结构重构兜底。规则以零误报为先。
//   · spacing 取行帧内字面量，Theme.* 记 0（少算不致误报）；
//   · minimum* 计入和；maximum* 是上限非下限，不计；
//   · ScrollArea/Flickable 包裹的中转行不计（它们吃固定视口宽、内部滚动，
//     不反推父列）；Loader/Item 中转不计（fillWidth 跨非 Layout 宿主无人消费）。
//   · 豁免：违规行或其上 3 行有 `layout-minsum-exempt` 标记。
//
// 试错记录（两版废案的错法，防止重蹈）：
//   第一版「定宽 Column ← 任意深度后代 fillWidth RowLayout 字子和」：prompts/
//   sessions/providers 四段全中但全是**误报**——命中的是页面主区 RowLayout
//   （fillWidth）里 ScrollArea 侧栏（320/340 定宽）内的搜索行（300/320 定宽
//   LineEdit）：Qt 对"RowLayout 内定宽 ScrollArea"按声明宽分配、内部行被裁
//   /滚动，不反推 ⇒ 深度盲求和过度穿透。
//   第二版「F 自身定宽、首层 fillWidth 子项字子和超 F」：主语错位——真凶
//   SkillsPage 的 420 在**父列**上，工具行本身无 preferredWidth，不命中。
//   第三版（现行）：主语＝任一数值定宽的 ColumnLayout/RowLayout 帧；宾语＝其
//   **首层直接子项**中声明 Layout.fillWidth 者；需求＝该子项自身字面量宽度声明，
//   若子项是无自身定宽的布局容器则取其最宽一条内容行（横排行内求和含 spacing，
//   竖排容器取 max 不相加）。ScrollArea/Flickable 中转不计。
//   ⚠ 已知漏报（设计取舍）：真实 SkillsPage:603 案例的超宽来自按钮**隐式文案宽**
//   （字面和只有 200＜420），本规则抓不到——该处由 B 案结构重构兜底；规则以
//   零误报为先，隐式宽需要运行期 implicitWidth，超出静态能力。pre-fix 快照
//   （tests/fixtures/appcard-gate-ctl/pre-fix）实测 0 命中即此漏报的实证，不是回归。
//   夹具：tests/fixtures/layoutfill-ctl/minsum-ctl/MinsumCtl.qml（正 3 负 4，断言
//   恰好 3 条，命令见夹具头注释）。

// 全文件帧收集（带 open/end/file/type/indent，供规则②使用）
const frames = [];
for (const file of qmlFiles(ROOT, [])) {
    const lines = readFileSync(file, "utf8").split("\n");
    const stack = [];
    for (let i = 0; i <= lines.length; i++) {
        const raw = i < lines.length ? lines[i] : "";
        const code = raw.replace(/\/\/.*$/, "");
        const headM = code.match(/^(\s*)(?:readonly\s+property[^=]*=\s*)?([A-Z][A-Za-z0-9_.]*)\s*\{/);
        const closeM = /^\s*\}/.test(code);
        if (headM) {
            const ind = headM[1].length;
            while (stack.length && stack[stack.length - 1].indent >= ind) stack.pop();
            stack.push({ type: headM[2].replace(/^.*\./, ""), indent: ind, open: i, end: null, file });
            continue;
        }
        if (closeM) {
            const ind = raw.match(/^\s*/)[0].length;
            while (stack.length && stack[stack.length - 1].indent >= ind) {
                const f = stack.pop();
                f.end = i;
                frames.push(f);
            }
        }
    }
    for (const f of stack) { f.end = lines.length; frames.push(f); } // 未配平兜底
}

{   // 规则②始终执行；--minsum-only 只是让规则①不产报告（见上），退出码恒 0
    for (const f of frames)
        if (f.type === "ColumnLayout" || f.type === "RowLayout") minsumCheckFrame(f, findings);
}

// 取一段文本 [from,to] 的首层直接子帧（相对 from 深度 1 的开帧；嵌套帧整体跳过）
function firstLevelChildren(lines, from, to) {
    let depth = 0;
    const kids = [];
    for (let k = from; k <= to; k++) {
        const c = lines[k].replace(/\/\/.*$/, "");
        const opens = (c.match(/\{/g) || []).length, closes = (c.match(/\}/g) || []).length;
        // 先记本行花括号差再判深度：开帧行自身 opens≥1，若先判 depth===0 会因
        // 本行闭包配平逻辑漏掉首层子帧（实测 Dbg.qml 返空即此错，2026-12-27）。
        if (depth === 0 && opens > 0) {
            const hm = c.match(/^(\s*)([A-Z][A-Za-z0-9_.]*)\s*\{/);
            if (hm) kids.push({ type: hm[2].replace(/^.*\./, ""), indent: hm[1].length, line: k, end: to });
        }
        depth += opens - closes;
        if (depth < 0) depth = 0;
        if (depth === 0 && kids.length && k > kids[kids.length - 1].line)
            kids[kids.length - 1].end = k;
    }
    return kids;
}

// 一个布局行的字面量宽度需求和：其直接子项的 preferredWidth/minimumWidth 字面量和
// ＋ spacing×(n−1)。返回 {sum, n, hasDynamic}。
function rowMinSum(lines, rowOpen, rowEnd) {
    let spacing = 0;
    for (const l of lines.slice(rowOpen + 1, Math.min(rowEnd, rowOpen + 30))) {
        const m = l.replace(/\/\/.*$/, "").match(/^\s*spacing\s*:\s*(\d+(?:\.\d+)?)/);
        if (m) { spacing = parseFloat(m[1]); break; }
    }
    // 首层子帧各自区域＝[sub.line, sub.end]（firstLevelChildren 已配平给出 end），
    // 不用 sub.line+40 盲窗；声明匹配**不锚行首**——单行帧
    // `Rectangle { Layout.preferredWidth: 300 }` 的声明在开帧行上，行首锚定
    // /^\s*Layout\./ 匹配不到 ⇒ 夹具 P2/P3 曾因此全漏（2026-12-27 实测）。
    let sum = 0, hasDynamic = false, n = 0;
    for (const sub of firstLevelChildren(lines, rowOpen + 1, rowEnd)) {
        n++;
        for (let k = sub.line; k <= sub.end; k++) {
            const c = lines[k].replace(/\/\/.*$/, "");
            const m = c.match(/Layout\.(?:preferredWidth|minimumWidth)\s*:\s*(\S+)/);
            if (m) {
                if (/^\d+(\.\d+)?$/.test(m[1])) sum += parseFloat(m[1]);
                else hasDynamic = true;
            }
        }
    }
    return { sum: sum + spacing * Math.max(0, n - 1), n, hasDynamic };
}

function minsumCheckFrame(col, out) {
    const lines = readFileSync(col.file, "utf8").split("\n");
    const strip = (s) => s.replace(/\/\/.*$/, "");
    // 自身头部属性区＝首个首层子帧之前的行（避免把子帧的 preferredWidth 当自己的）
    const kidsAll = firstLevelChildren(lines, col.open + 1, col.end);
    const headEnd = kidsAll.length ? Math.min(...kidsAll.map((k) => k.line)) : col.end;
    let prefW = null;
    for (const l of lines.slice(col.open + 1, headEnd)) {
        const m = strip(l).match(/^\s*Layout\.preferredWidth\s*:\s*(\d+(?:\.\d+)?)/);
        if (m) { prefW = parseFloat(m[1]); break; }
    }
    if (prefW === null) return; // 只判数值定宽帧
    for (const kid of kidsAll) {
        // 触发条件＝子项声明 Layout.fillWidth **或** 子项自身带数值定宽声明
        // （后者对应「定宽兄弟挤占同一行」形态：夹具 P2/P3 的包装容器自身
        // 无 fillWidth 时也要能被抓到——P3 实测教训，2026-12-27）。
        const seg = lines.slice(kid.line + 1, kid.end);
        let fillW = false;
        for (const l of seg.slice(0, 30))
            if (/^\s*Layout\.fillWidth\b/.test(l)) { fillW = true; break; }
        // 豁免标记：子项行内或其上 3 行有 layout-minsum-exempt
        let exempted = false;
        for (let k = Math.max(0, kid.line - 3); k <= kid.line; k++)
            if ((lines[k] || "").includes("layout-minsum-exempt")) { exempted = true; break; }
        if (exempted) continue;
        // ScrollArea/Flickable 中转：吃固定视口宽，不反推 ⇒ 跳过
        if (kid.type === "Fluent.ScrollArea" || kid.type === "ScrollArea" ||
            kid.type.endsWith(".Flickable") || kid.type === "Flickable") continue;
        // 需求口径：子项自身属性区的字面量宽度声明；若子项是布局容器且自身无
        // 定宽声明，则取其首层内容行的字面和（工具行包装形态，SkillsPage:608 同型）。
        let demand, viaType;
        const dbg = process.env.MIN_SUM_DEBUG
            ? (...a) => console.error("[minsum-dbg]", ...a) : () => {};
        dbg(col.type + "@" + (col.open + 1), "prefW=" + prefW, "kid=" + kid.type + "@" + (kid.line + 1), "fillW=" + fillW);
        // 子帧枚举统一用 firstLevelChildren 的配平 end 界定属性区（＋40 盲窗会
        // 越过兄弟帧重复计数；单行帧声明在开帧行上须非行首锚定匹配——两处都是
        // 2026-12-27 夹具 P2/P3 全漏的实测成因）。
        const isLayoutKid = ["RowLayout", "ColumnLayout"].includes(kid.type);
        const kidKids = isLayoutKid ? firstLevelChildren(lines, kid.line + 1, kid.end) : null;
        // 两分支统一门槛：子项须声明 Layout.fillWidth（向父帧要满宽才谈得上
        // "内容最小需求反推父帧"；无 fillWidth 的子项按自身声明撑开，不反推）。
        if (!fillW) { dbg("  -> SKIP no-fillWidth"); continue; }
        if (kidKids) {
            // 布局容器：需求＝max(内部各行 rowMinSum, 自身定宽声明)。
            // Row 横向求和、Column 纵向堆叠但任一超宽行仍反推 ⇒ max 是两用下界。
            let best = { sum: 0, hasDynamic: false };
            for (const r of kidKids.filter((x) => ["RowLayout", "ColumnLayout"].includes(x.type))) {
                const r2 = rowMinSum(lines, r.line, r.end);
                if (r2.sum > best.sum || (r2.sum === best.sum && r2.hasDynamic)) best = r2;
            }
            let ownSum = 0, ownDyn = false;
            for (let k = kid.line; k <= kid.end; k++) {
                const c = lines[k].replace(/\/\/.*$/, "");
                const m = c.match(/Layout\.(?:preferredWidth|minimumWidth)\s*:\s*(\S+)/);
                if (m) { if (/^\d+(\.\d+)?$/.test(m[1])) ownSum += parseFloat(m[1]); else ownDyn = true; }
            }
            if (ownSum > best.sum) best = { sum: ownSum, hasDynamic: ownDyn };
            if (best.sum > 0) { demand = best; viaType = `容器 ${kid.type}:${kid.line + 1}`; }
            else { dbg("  -> SKIP 无字面量需求"); continue; }
        } else {
            // 非布局子项：自身属性区 [kid.line, 下一兄弟前] 的字面量宽度声明
            const kb = firstLevelChildren(lines, col.open + 1, col.end);
            const nxt = kb.find((x) => x.line > kid.line);
            const regionEnd = nxt ? nxt.line - 1 : kid.end;
            let sm = 0, dy = false;
            for (let k = kid.line; k <= regionEnd; k++) {
                const c = lines[k].replace(/\/\/.*$/, "");
                const m = c.match(/Layout\.(?:preferredWidth|minimumWidth)\s*:\s*(\S+)/);
                if (m) { if (/^\d+(\.\d+)?$/.test(m[1])) sm += parseFloat(m[1]); else dy = true; }
            }
            demand = { sum: sm, hasDynamic: dy }; viaType = `子项 ${kid.type}:${kid.line + 1}`;
        }
        dbg("  -> demand=" + JSON.stringify(demand) + " via=" + viaType);
        if (demand.sum > prefW)
            out.push({ rule: "minsum", file: col.file.replace(/\\/g, "/"), line: col.open + 1,
                       prop: `preferredWidth=${prefW}`,
                       text: `${viaType} 最小需求≈${Math.round(demand.sum)}${demand.hasDynamic ? "(+动态宽)" : ""}` });
    }
}

for (const f of findings)
    console.log(f.rule === "minsum"
        ? `${f.file}:${f.line} [minsum] ${f.prop} < ${f.text}`
        : `${f.file}:${f.line} [parent=${f.parentType}] ${f.prop}: ${f.text}`);
console.log(`\n共 ${findings.length} 处候选` +
    (MIN_SUM_ONLY_FLAG ? "（--minsum-only：仅规则②）" : "（规则①裸 width/height ＋ 规则② preferredWidth<子项最小和）"));
// 退出码：--report/--minsum-only 恒 0（只列不改判）；门禁模式有候选即 1。
process.exit(REPORT_ONLY || MIN_SUM_ONLY_FLAG ? 0 : (findings.length > 0 ? 1 : 0));