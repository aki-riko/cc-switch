// P0-A 共用件 + PKG-providers 试点冒烟（2026-12-25，指挥官派单）。
//
// 两类断言：
//   A. AppErrorNotice 共用件契约（severity/duration/closable/desktopMode、message/detail
//      转发、detail 折叠区存在性）＋ AppCard 基座替换的行为等价前提。
//   B. providers 三文件的替换点位结构断言：文案逐字保留、可见性条件不变、
//      retry/删除按钮留在共用件外（共用件无动作插槽）、无 col.tool 类残留前缀错误。
// 全部为源码文本/VM 级断言（与本仓既有冒烟同法）；真机行为由 route-smoke judge 佐证。
//
// 跑法：node tests/smoke/pkg-providers.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
// PrismQML 组件树目录在**运行期**求出（PRISM_QML_DIR → cargo metadata 的 vendor 树），
// 不再写死本机绝对路径；解析逻辑共用 tests/smoke/_prismqml-dir.mjs。
import { prismQmlDir } from "./_prismqml-dir.mjs";
const PRISM_QML = prismQmlDir();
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

const notice = readFileSync(ROOT + "qml/components/AppErrorNotice.qml", "utf8");
const card = readFileSync(ROOT + "qml/pages/providers/ProviderCard.qml", "utf8");
const pageSrc = readFileSync(ROOT + "qml/pages/providers/ProvidersPage.qml", "utf8");
const formDlg = readFileSync(ROOT + "qml/pages/providers/ProviderFormDialog.qml", "utf8");
const qmldir = readFileSync(ROOT + "qml/components/qmldir", "utf8");

// ==================== A. 共用件契约 ====================
{
    check(/Fluent\.InfoBar\s*\{/.test(notice),
          "PA-1 AppErrorNotice 封装 Fluent.InfoBar（§6.1 指定控件）");
    check(/severity:\s*"error"/.test(notice),
          "PA-2 severity=\"error\" 写死在共用件内");
    check(/duration:\s*0/.test(notice),
          "PA-3 duration:0 常驻不自闭（SettingsPage :2411-2423 先例同款口径）");
    check(/closable:\s*false/.test(notice),
          "PA-4 closable:false 兜底条不可手关");
    check(/desktopMode:\s*true/.test(notice),
          "PA-5 desktopMode:true 跳过弹出动画器（CodexStaleNotice 同款顾虑）");
    check(/property string message: ""/.test(notice)
              && /message:\s*control\.message/.test(notice),
          "PA-6 message 属性透传到 InfoBar.message");
    check(/property string detail: ""/.test(notice)
              && /Fluent\.Expander\s*\{/.test(notice)
              && /text:\s*control\.detail/.test(notice),
          "PA-7 detail 折进 Fluent.Expander 可展开区（customContent 是水平 Loader 放不下长文，故不用它）");
    check(/expanded:\s*false/.test(notice),
          "PA-8 detail 区默认折叠不占高度");
    check(/AppErrorNotice AppErrorNotice\.qml/.test(qmldir),
          "PA-9 qmldir 已导出 AppErrorNotice（页面 import 得到的前提）");
    // ---- 重试入口（指挥官定稿：retryText + retryRequested()，按钮走 customContent）----
    check(/property string retryText: ""/.test(notice)
              && /signal retryRequested\(\)/.test(notice),
          "PA-10 retryText 属性与 retryRequested() 信号声明在共用件上");
    check(/readonly property bool _hasRetry: retryText !== ""/.test(notice)
              && /visible: control\._hasRetry/.test(notice),
          "PA-11 retryText 空 ⇒ 不显示按钮（非空才显示）");
    check(/onClicked:\s*control\.retryRequested\(\)/.test(notice),
          "PA-12 按钮点击转发共用件信号 retryRequested()");
    // 定稿口径：按钮放 InfoBar.customContent（单按钮宽度小，水平 Loader 放得下）。
    // 长消息挤出检查（源码几何证据，替代真机截图）：InfoBarContent.qml:136 textRow
    // 左右锚固定（iconContainer.right~closeBtn.left），contentLabel :167-173
    // width=min(implicitWidth, availableTextWidth)＋wrapMode:Wrap——长文本只缩自身、
    // 折行不撑行宽 ⇒ 槽区（textRow.right~closeBtn.left）宽度恒定，按钮不会被挤出。
    const barBlock = notice.slice(notice.indexOf("Fluent.InfoBar {"),
                                  notice.indexOf("Fluent.Expander {"));
    check(/customContent:\s*Component\s*\{\s*\n\s*Fluent\.Button/.test(barBlock)
              && /onClicked:\s*control\.retryRequested\(\)/.test(barBlock),
          "PA-13 重试按钮挂在 InfoBar.customContent 内（定稿裁定，不再放条下方）");
    check(/closable:\s*false/.test(barBlock),
          "PA-14 closable:false ⇒ 关闭钮让位，customContent 右界即 parent.right（余量最大）");
}

// ==================== B1b. 长 message 截断/换行行为（源码几何证据） ====================
// 指挥官要求「长 message 的截断检查：必须 elide 或换行，不许把按钮挤出条外」。
// qml.exe 独立跑 QML 在本环境打不出 console（多次尝试均静默退出），改以 PrismQML
// 实源几何为证并逐条断言；真机整体验证由 route-smoke judge 承担。
{
    const src = readFileSync(path.join(PRISM_QML, "controls",
        "feedback", "InfoBar", "_internal", "InfoBarContent.qml"), "utf8");
    // (1) message 长文本的处置是换行不是溢出：contentLabel wrapMode: Text.Wrap
    check(/wrapMode:\s*Text\.Wrap/.test(src),
          "PE-1 InfoBar message 长文本 wrapMode:Text.Wrap（换行不溢出）");
    // (2) 消息宽度受行宽钳制，不会撑破行 ⇒ 不挤占 customContent 槽区
    check(/width:\s*Math\.min\(implicitWidth,\s*Math\.max\(\s*\n?\s*0,\s*\n?\s*textRow\.availableTextWidth/.test(src),
          "PE-2 contentLabel width=min(implicitWidth, availableTextWidth)——长文只缩自身");
    // (3) customContent 槽锚定不随消息长度变化：left=textRow.right、right=closeBtn.left
    check(/id:\s*customContentLoaderHorizontal[\s\S]{0,400}?anchors\.left:\s*textRow\.right/.test(src)
              && /id:\s*customContentLoaderHorizontal[\s\S]{0,400}?anchors\.right:\s*closeBtn\.visible \? closeBtn\.left : parent\.right/.test(src),
          "PE-3 customContent 槽锚 textRow.right~closeBtn.left，几何恒定 ⇒ 按钮不被挤出条外");
    // (4) textRow 本身左右锚固定（宽度与消息长度无关）
    check(/id:\s*textRow[\s\S]{0,500}?anchors\.left:[^\n]*iconContainer\.right/.test(src)
              && /id:\s*textRow[\s\S]{0,500}?anchors\.right:/.test(src),
          "PE-4 textRow 左右锚固定，宽度不随消息长度增长");
}

// ==================== B1. ProviderCard 基座替换 ====================
{
    check(/Components\.AppCard\s*\{/.test(card) && /import "\.\.\/\.\.\/components" as Components/.test(card),
          "PB-1 ProviderCard 基座换为 Components.AppCard 且 import 就位");
    check(!/Fluent\.Card\s*\{/.test(card),
          "PB-2 不再直接以 Fluent.Card 为基座");
    // AppCard 契约继承：cardType/title/content 全数可用 ⇒ isCurrent 显式指定仍合法
    check(/cardType:\s*isCurrent \? Fluent\.Enums\.card\.type_elevated : Fluent\.Enums\.card\.type_hover/.test(card),
          "PB-3 cardType 按 isCurrent 显式指定的原逻辑保持不动（红线 22）");
    check(/Layout\.fillWidth: true/.test(card),
          "PB-4 Layout.fillWidth 附着属性沿用（AppCard 经 Widget 基类支持）");
    // 内容子件一行未动：ColumnLayout 结构与全部信号仍在
    for (const sig of ["switchRequested", "editRequested", "deleteRequested",
                       "removeFromConfigRequested", "moveUpRequested", "moveDownRequested"])
        check(new RegExp("signal " + sig + "\\(\\)").test(card),
              "PB-5 信号 " + sig + " 保留");
}

// ==================== B2. ProvidersPage 错误条替换 ====================
{
    // 审计①后：loadError ← :294/:550/:558 catch ⇒ 提示句留 message、原文进 detail
    check(/Components\.AppErrorNotice\s*\{[\s\S]{0,200}?message:\s*"加载失败"\s*\n\s*detail:\s*page\.loadError/.test(pageSrc),
          "PC-1 加载失败错误条走 AppErrorNotice；提示句留 message、loadError 原文进 detail（审计①口径）");
    check(/visible: page\.loadError !== ""/.test(pageSrc),
          "PC-2 可见性条件不变（page.loadError !== \"\"）");
    check(/retryText:\s*"重试"\s*\n\s*onRetryRequested:\s*page\.refresh\(\)/.test(pageSrc),
          "PC-3 retry 走共用件内建入口（retryText:\"重试\"＋onRetryRequested→page.refresh()，接线不变）");
    check(!/Fluent\.Button \{ text: "重试"; onClicked: page\.refresh\(\) \}/.test(pageSrc),
          "PC-3b 调用方布局里的散装重试按钮已收进共用件");
    check(!/text: "加载失败：" \+ page\.loadError[\s\S]{0,120}getColorByLevel/.test(pageSrc),
          "PC-4 手拼红字 Label（text 拼接＋error 色 customTextColor）已消失");
}

// ==================== B3. 不可读条目警示框替换 ====================
{
    check(/message:\s*"「" \+ \(unreadRow\.entry\.name \|\| unreadRow\.entry\.id\)\s*\n\s*\+ "」的数据无法读取"/.test(pageSrc),
          "PD-1 警示框标题行进 message，文案逐字保留");
    check(/detail: "可能由更新版本的 CC Switch 写入。数据已原样保留，不能编辑或启用；"\s*\n\s*\+ "升级后即可恢复，也可以删除。 " \+ \(unreadRow\.entry\.error \|\| ""\)/.test(pageSrc),
          "PD-2 说明＋serde 原文（entry.error）进 detail，文案逐字保留");
    check(/page\._pendingDeleteId = unreadRow\.entry\.id;/.test(pageSrc)
              && /deleteConfirm\.open\(\);/.test(pageSrc),
          "PD-3 删除按钮流程原样（_pendingDeleteId → ConfirmDialog.open）");
    check(!/border\.color: Fluent\.Enums\.statusLevel\s*\n?\s*\.getColorByLevel\(Fluent\.Enums\.statusLevel\.error\)\s*\n\s*\n\s*ColumnLayout \{\s*\n\s*id: unreadCol/.test(pageSrc),
          "PD-4 手拼 Rectangle 警示框（radius+error 描边+unreadCol）已拆");
    check(/delegate: ColumnLayout \{\s*\n\s*id: unreadRow/.test(pageSrc),
          "PD-5 delegate 改为 ColumnLayout 容器（无 radius 手拼）");
}

// ==================== B4. ProviderFormDialog 错误条替换 ====================
{
    check(/import "\.\.\/\.\.\/components" as Components/.test(formDlg),
          "PF-1 components import 就位");
    check(/Components\.AppErrorNotice\s*\{\s*\n\s*visible: root\.errorMessage !== ""\s*\n\s*Layout\.fillWidth: true\s*\n\s*message: root\.errorMessage/.test(formDlg),
          "PF-2 errorMessage 错误 Label 换 AppErrorNotice，可见性条件与文案承接不变");
    check(!/font\.pixelSize: Fluent\.Enums\.typography\.bodySmall\s*\n\s*customTextColor: Fluent\.Enums\.statusLevel\.getColorByLevel\(Fluent\.Enums\.statusLevel\.error\)/.test(formDlg),
          "PF-3 手拼 bodySmall 红字 Label 已消失");
    // 生成中…/previewError 那行 warning 色 Label 属"进度指示"而非错误兜底条 ⇒ 豁免保留
    check(/text: root\.previewBusy \? "生成中…" : root\.previewError/.test(formDlg),
          "PF-4 previewError 行内 warning Label 保留（进度语义非兜底条，§6.3-2b 豁免项）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 42;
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