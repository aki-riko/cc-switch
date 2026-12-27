// PKG-sessions 冒烟（2026-12-25，指挥官派单）。
//
// 覆盖：SessionsPage 三条错误条换 AppErrorNotice ＋ 行 delegate 换 AppCard；
// MessageBubble 根气泡换 AppCard ＋ 四个内嵌块豁免。
// 派单硬性要求两类断言齐备：**文案逐字保留**、**可见性条件不变**。
// 另含指挥官点名的三处命中计数钩子原样保留断言（配合 smoke-hitrowcount 24/24）。
//
// 跑法：node tests/smoke/pkg-sessions.mjs
import { readFileSync } from "node:fs";
let __guardCount = 0;
// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。用 import.meta.url 而非
// process.cwd()：迁到 tests/smoke 后从任何目录运行都得同一路径（2026-12-27 迁移单）。
import { fileURLToPath as __fut } from "node:url";
const ROOT = __fut(new URL("../../", import.meta.url)).replace(/\\/g, "/");
let failures = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { failures++; console.error("FAIL:", msg); }
    else console.log("ok:", msg);
};

const pageSrc = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
const bubble = readFileSync(ROOT + "qml/pages/sessions/MessageBubble.qml", "utf8");
const stripC = (src) => src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const pageCode = stripC(pageSrc);
const bubbleCode = stripC(bubble);

// ==================== A. SessionsPage 三条错误条 ====================
{
    // A1 会话列表加载失败
    // 审计①后：loadError ← :102 catch ⇒ 拆 detail
    check(/message:\s*"加载会话列表失败"\s*\n\s*detail:\s*page\.loadError/.test(pageSrc),
          "SS-1 [文案逐字·审计①口径] 提示句留 message、loadError 原文进 detail");
    check(/visible: page\.loadError !== ""/.test(pageSrc),
          "SS-2 [可见性] 该错误块 visible 条件仍为 page.loadError !== \"\"");
    check(/onRetryRequested:\s*page\.loadList\(\)/.test(pageSrc),
          "SS-3 原有重试按钮保留（onRetryRequested→page.loadList()，接线不变）");
    check(!/Fluent\.Button \{ text: "重试"; onClicked: page\.loadList\(\) \}/.test(pageSrc),
          "SS-3b 散装重试 Button 已收进共用件 retryText");
    // A2 正文搜索失败原因原文
    check(/message: Theme\.I18n\.tr\("sessionManager\.contentSearchFailed", ""\) \+ "："\s*\n\s*\+ page\._contentError/.test(pageSrc),
          "SS-4 [文案逐字] 正文搜索失败条 message 仍为 i18n(contentSearchFailed)＋全角冒号＋page._contentError");
    check(/visible: page\.contentSearchEnabled && page\._contentError !== ""/.test(pageSrc),
          "SS-5 [可见性] 正文搜索失败条 visible 条件不变（双条件）");
    check(/onClicked: page\.retryContentSearch\(\)/.test(pageSrc),
          "SS-6 其重试按钮留在外部 RowLayout（原本就是兄弟而非同块 ⇒ 不收进 retryText，红线 22）");
    // A3 详情加载失败
    // 审计①后：detailError ← :532 catch／后端 chunk ⇒ 拆 detail
    check(/message:\s*"加载消息失败"\s*\n\s*detail:\s*page\.detailError/.test(pageSrc),
          "SS-7 [文案逐字·审计①口径] 提示句留 message、detailError 原文进 detail");
    check(/visible: page\.detailError !== ""/.test(pageSrc),
          "SS-8 [可见性] 详情错误块 visible 条件不变");
    check(/onRetryRequested:\s*page\.openSession\(page\.selectedSession\)/.test(pageSrc),
          "SS-9 原有重试按钮保留（onRetryRequested→openSession(selectedSession)，接线不变）");
    // error 级着色残留清零
    check((pageCode.match(/getColorByLevel\(Fluent\.Enums\.statusLevel\.error\)/g) || []).length === 0,
          "SS-10 代码面 error 级 getColorByLevel 残留 0 处");
    check(!/text: "(加载会话列表失败|加载消息失败)：" /.test(pageCode),
          "SS-11 两条手拼红字 Label 的 text: 拼接形态已消失（改挂 message:）");
}

// ==================== B. 行 delegate 换 AppCard：三钩子＋查询口原样 ====================
{
    // 取 delegate 内「属性区＋计数钩子」整段：从注释锚点到该行 delegate 的最后一个
    // 语句前。按**标记文本**切片而非拼接多行模式——本单在 Layout.fillWidth 与
    // implicitHeight 之间插了说明注释，拼死的两行模式会失配（实测踩过）。
    // 2026-12-27：delegate 的手工计数控件（_counted/_syncCountedRow/_trackHitRow
    // ＋三处钩子）已整体删除，改由 contentHitRowCount()/renderedRowCount() 从数据
    // 推导 ⇒ 本组断言由「原样保留」翻成「旧控件确已消失＋新推导口在位」。
    // 原先按 `_counted` 锚点切片的方式随之失效（锚文本已不存在），改为直接对全文判。
    const hasOldHooks = /property bool _counted/.test(pageCode)
        || /function _syncCountedRow/.test(pageCode)
        || /page\._trackHitRow/.test(pageCode)
        || /property int _hitRowCount/.test(pageCode);
    check(!hasOldHooks,
          "SH-0/1 手工计数控件已整体删除（无 _counted/_syncCountedRow/_trackHitRow/_hitRowCount）");
    check(/function contentHitRowCount\(\)/.test(pageCode),
          "SH-2 contentHitRowCount() 推导式查询口在位（替代原生命周期计数）");
    check(/function renderedRowCount\(\)/.test(pageCode)
              && /id: sessionRepeater/.test(pageCode),
          "SH-3 renderedRowCount() 与会话列表 Repeater 的 id 都在位");
    check(/readonly property var meta: modelData/.test(pageCode),
          "SH-4 行 delegate 取 modelData 而非 filtered[index]（2026-12-27 的越界修复未被回退）");
    check(!/function hitRowCount\(\)/.test(pageCode)
              && /function contentHitRowCount\(\)/.test(pageCode),
          "SH-5 hitRowCount() 转发壳已删除（rust-host 第三版只调 contentHitRowCount/renderedRowCount）");
    // 基座替换与点击行为
    check(/delegate: Components\.AppCard \{\s*\n\s*id: row/.test(pageSrc),
          "SH-6 行 delegate 基座换为 Components.AppCard");
    check(/clickEnabled: true/.test(pageSrc)
              && /page\.toggleSelected\(row\.meta, !row\.checked\)/.test(pageSrc)
              && /page\.openSession\(row\.meta\)/.test(pageSrc),
          "SH-7 整行点击的双分支逻辑（多选切换／打开详情）原样迁到 clicked()");
    check(!/MouseArea \{\s*\n\s*anchors\.fill: parent\s*\n\s*acceptedButtons: Qt\.LeftButton\s*\n\s*onClicked: \{\s*\n\s*if \(page\.selectionMode\)/.test(pageSrc),
          "SH-8 整行 MouseArea 已由 AppCard 内建点击取代");
    // 颜色/描边按选中态切换的语义保留（经 Card alias 直转）
    check(/color: selected \? Fluent\.Enums\.stateColor\.selected\s*\n\s*: Fluent\.Enums\.stateColor\.bgMedium/.test(pageSrc)
              && /border\.width: selected \? 1 : 0/.test(pageSrc),
          "SH-9 选中态底色与描边宽度切换语义原样（经 Card color/border alias）");
}

// ==================== C. MessageBubble 根气泡换 AppCard ＋ 四内嵌块豁免 ====================
{
    check(/Components\.AppCard \{\s*\n\s*id: root/.test(bubble)
              && /import "\.\.\/\.\.\/components" as Components/.test(bubble),
          "SB-1 根气泡换为 Components.AppCard 且 import 就位");
    check(/autoHeight: true/.test(bubble),
          "SB-2 autoHeight:true 代原「调用方量 childrenRect」的手算高度");
    check(/color: isUser \? Fluent\.Enums\.stateColor\.selected\s*\n\s*: Fluent\.Enums\.stateColor\.bgMedium/.test(bubble),
          "SB-3 用户/助手双色底色语义原样（经 Card color alias）");
    check(/border\.width: flashHighlight \? 2 : 1/.test(bubble)
              && /border\.color: flashHighlight \? Fluent\.Enums\.accentColor/.test(bubble),
          "SB-4 flashHighlight 命中跳转高亮（1px↔2px＋强调色）机制原样保留");
    check(!/anchors\.margins: Fluent\.Enums\.spacing\.l/.test(bubbleCode.split("ColumnLayout")[1] || ""),
          "SB-5 内层 ColumnLayout 手算边距交 contentPadding 承担（等值 spacing.l）");
    // 四个内嵌块的豁免注释齐备
    const exempt = (bubble.match(/card-exempt:/g) || []).length;
    check(exempt === 4,
          "SB-6 四个 small 圆角内嵌块（思考/图片/工具调用/工具结果）均带 card-exempt 说明（实得 " + exempt + "）");
    const smallHits = (bubble.match(/radius: Fluent\.Enums\.radius\.small/g) || []).length;
    check(smallHits === 4,
          "SB-7 残留 radius.small 共 4 处，全为上述已注明的内嵌块（非卡片容器）");
    check(!/radius: Fluent\.Enums\.radius\.medium/.test(bubble),
          "SB-8 根容器的 radius.medium 手拼已消失（改由 AppCard 的 borderRadius token）");
    // 调用方不再手算气泡高度
    // 用去注释版判定：本单在删除处留了说明注释，注释里复现了该字样 ⇒ 按代码面判。
    check(!/implicitHeight: childrenRect\.height/.test(pageCode),
          "SB-9 调用方 implicitHeight: childrenRect.height 手算已删（代码面无残留；交 Card 自撑）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 30;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
{
    function isStructuralCloser(line) {
        var t = line.trim();
        if (t === "") return true;
        for (var q = 0; q < t.length; q++) {
            var c = t.charAt(q);
            if (c !== "}" && c !== ")" && c !== "(" && c !== "]" && c !== ";" && c !== ",") return false;
        }
        return true;
    }
    const fs = await import("node:fs");
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc.split("\n")
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== "" && !isStructuralCloser(l)
                && !l.startsWith("process.exit(") && !(new RegExp("^process\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__
process.exit(failures ? 1 : 0);