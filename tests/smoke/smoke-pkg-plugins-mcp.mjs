// PKG-plugins + PKG-mcp 合并包冒烟（2026-12-25，指挥官派单）。
//
// 覆盖：PluginsPage 四个错误/警告条＋三张列表卡；McpPage 不可读警示框／取失败提示／
// 发现横幅／服务器卡；McpDiscoveryDialog 勾选卡。另含 AppErrorNotice 新增的
// severity 覆写契约断言。
// 派单要求两类断言齐备：**文案逐字保留**、**可见性条件不变**。
//
// 跑法：node tests/smoke/pkg-plugins-mcp.mjs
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

const plug = readFileSync(ROOT + "qml/pages/plugins/PluginsPage.qml", "utf8");
const mcp = readFileSync(ROOT + "qml/pages/mcp/McpPage.qml", "utf8");
const disc = readFileSync(ROOT + "qml/pages/mcp/McpDiscoveryDialog.qml", "utf8");
const notice = readFileSync(ROOT + "qml/components/AppErrorNotice.qml", "utf8");
const stripC = (src) => src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const plugCode = stripC(plug);

// ==================== A. AppErrorNotice severity 覆写契约（本包新增）====================
{
    check(/property string severity: "error"/.test(notice),
          "AV-1 severity 属性存在且默认为 \"error\"（兜底条语义级不回归）");
    check(/severity:\s*control\.severity/.test(notice),
          "AV-2 InfoBar.severity 接到共用件属性（可覆写而非写死）");
    const dom = readFileSync(path.join(PRISM_QML, "PrismEnums", "Notification.qml"), "utf8");
    for (const sev of ["warning", "attention"])
        check(new RegExp('case "' + sev + '": return').test(dom),
              "AV-3 severity \"" + sev + "\" 在 Notification.getSeverityLevel 取值域内（未猜）");
}

// ==================== B. PluginsPage 四条错误/警告条 ====================
{
    // B1 读取失败（errorMessage）
    check(/message:\s*Theme\.I18n\.fmt\("pluginsPage\.loadFailed", \{ app: page\.appType \}\)/.test(plug),
          "PL-1 [文案逐字] 读取失败条 message 仍为 I18n.fmt(pluginsPage.loadFailed,{app})");
    check(/detail:\s*page\.errorMessage/.test(plug),
          "PL-2 serde 原文（page.errorMessage）进 detail 可展开区");
    check(/visible: page\.errorMessage !== "" && !page\._cliMissing/.test(plug),
          "PL-3 [可见性] 该条 visible 双条件逐字不变（含 CLI 缺失门控）");
    check(/retryText: Theme\.I18n\.tr\("common\.retry", "重试"\)\s*\n\s*onRetryRequested: page\.reload\(\)/.test(plug),
          "PL-4 原有重试按钮保留（接线 page.reload() 不变）");
    // B2 操作失败条（warning 级）
    check(/visible: page\.actionError !== ""\s*\n(?:[^\n]*\n)*?\s*severity: "warning"\s*\n\s*message: page\.actionError/.test(plug),
          "PL-5 [可见性+文案] 操作失败条 visible 不变、message 仍为 page.actionError");
    check(/severity: "warning"/.test(plug),
          "PL-6 原 getBgColor(\"warning\") 底色语义经 severity 覆写保留（未擅自降级为 error）");
    check(/onRetryRequested: \{ page\.actionError = ""; page\.reload\(\); \}/.test(plug),
          "PL-7 其重试的两步动作（清错误位＋重读列表）逐字保留");
    // B3/B4 目录与市场读取失败
    check(/message: Theme\.I18n\.tr\("pluginsPage\.catalogLoadFailed", "读取市场目录失败"\)/.test(plug)
              && /detail: page\.catalogError/.test(plug),
          "PL-8 [文案逐字] 目录读取失败条标题句与 detail 原文均保留");
    check(/visible: page\.view === "discover" && page\.catalogError !== ""/.test(plug),
          "PL-9 [可见性] 目录条 visible 双条件不变");
    check(/message: Theme\.I18n\.tr\("pluginsPage\.marketsLoadFailed", "读取插件市场失败"\)/.test(plug)
              && /detail: page\.marketsError/.test(plug),
          "PL-10 [文案逐字] 市场读取失败条标题句与 detail 原文均保留");
    check(/visible: page\.view === "marketplaces" && page\.marketsError !== ""/.test(plug),
          "PL-11 [可见性] 市场条 visible 双条件不变");
    check((plug.match(/onRetryRequested:/g) || []).length === 4,
          "PL-12 四条各自的重试接线齐备（计数恰为 4，无丢无重）");
    // §13.9：|| true 恒真占位 → 实断言。手拼 Rectangle(getBgColor(...)) 警示框整体
    // 消失，代码面（去注释）getBgColor 清零；注释里引述原块底色的三处说明保留不算。
    check(!/getBgColor\("(?:error|warning)"\)/.test(plugCode),
          "PL-13 [代码面] 手拼 getBgColor(error/warning) 警示框已全部移除（注释引述不计）");
}

// ==================== C. PluginsPage 三张列表卡 ====================
{
    check((plug.match(/delegate: Components\.AppCard \{/g) || []).length === 3,
          "PC-1 三张列表卡 delegate 全换 AppCard（entryCard/catalogCard/marketCard，实得 3）");
    check(!/delegate: Rectangle \{/.test(plugCode),
          "PC-2 代码面无残留 delegate: Rectangle（卡片形态全清）");
    for (const cid of ["entryCard", "catalogCard", "marketCard"])
        check(new RegExp("id: " + cid).test(plug), "PC-3 " + cid + " 的 id 与属性声明保留");
    for (const rid of ["row", "catRow", "mktRow"])
        check(new RegExp("implicitHeight: " + rid + "\\.implicitHeight \\+ Theme\\.Constants\\.spacing\\.l").test(plug),
              "PC-4 " + rid + " 卡片高度公式逐字保留（几何来源不变，未改 autoHeight）");
    check(!/radius: Theme\.Constants\.radius\.medium/.test(plugCode),
          "PC-5 代码面 radius.medium 手拼清零（卡片与错误条都已换控件）");
    check(/color: Fluent\.Enums\.cardColor/.test(plug),
          "PC-6 卡片底色 cardColor 经 Card alias 保留");
}

// ==================== D. McpPage ====================
{
    // D1 不可读条目警示框
    check(/message: Theme\.I18n\.fmt\("unreadableEntry\.title", \{ name: unreadRow\.displayName \}\)/.test(mcp),
          "MC-1 [文案逐字] 不可读条目标题行仍为 I18n.fmt(unreadableEntry.title,{name})");
    check(/detail: Theme\.I18n\.tr\("unreadableEntry\.hint", ""\)\s*\n\s*\+ " " \+ \(unreadRow\.entry\.error \|\| ""\)/.test(mcp),
          "MC-2 [文案逐字] 说明＋serde 原文进 detail（拼接式逐字保留）");
    check(/delegate: ColumnLayout \{\s*\n\s*id: unreadRow/.test(mcp),
          "MC-3 delegate 改 ColumnLayout 容器（手拼 Rectangle 警示框已拆）");
    check(/onConfirmed: control\.deleteUnreadable\(unreadRow\.entry\.id\)/.test(mcp)
              && /unreadDeleteConfirm\.open\(\)/.test(mcp),
          "MC-4 删除按钮流程原样（open → ConfirmDialog.onConfirmed → deleteUnreadable）");
    // D2 不可读集合取失败提示
    // 审计①后：_unreadableError ← :177/:207 _errorText(String(e.message)) ⇒ 拆 detail
    check(/message: Theme\.I18n\.tr\("common\.error", "错误"\)\s*\n\s*detail: control\._unreadableError/.test(mcp),
          "MC-5 [文案逐字·审计①口径] 「错误」标题句留 message、_unreadableError 原文进 detail");
    check(/visible: control\._unreadableError !== ""/.test(mcp),
          "MC-6 [可见性] 该条 visible 条件不变");
    // D3 发现横幅
    check(/severity: control\._scanError !== "" \? "error" : "attention"/.test(mcp),
          "MC-7 双级 severity 按原 getBgColor 三元语义映射（error／attention）");
    check(/visible: control\._visibleDiscovered\.length > 0 \|\| control\._scanError !== ""\s*\n\s*\|\| \(control\._discovered && \(control\._discovered\.failedApps \|\| \[\]\)\.length > 0\)/.test(mcp),
          "MC-8 [可见性] 横幅三条件或逻辑逐字不变");
    // ⚠ 只匹配文案**键**：改后 failed 段的 tr(...) 调用跨行折行（"检查本机…"另起一行），
    // 带完整实参的单行正则会失配（本文件踩过）。中文原文由 MC-9d/9e 与源码对读覆盖。
    check(/Theme\.I18n\.tr\("mcpPage\.discovery\.failed"/.test(mcp)
              && /Theme\.I18n\.fmt\("mcpPage\.discovery\.available"/.test(mcp)
              && /Theme\.I18n\.fmt\("mcpPage\.discovery\.partial"/.test(mcp)
              && /Theme\.I18n\.tr\("mcpPage\.discovery\.readOnly"/.test(mcp),
          "MC-9 [文案逐字] 横幅四段文案键全部保留（failed/available/partial/readOnly）");
    // 指挥官裁定②（2026-12-25）：四段**全部常驻可见**——不用 detail，全进 message。
    // 断言「默认可见」＝四段都挂在 message 绑定里、且该块不再有 detail。
    // ⚠ 切片用**行扫描**而非拼死的模式串：缩进与锚点文本一改就失配（本文件踩过）。
    const lines = mcp.split("\n");
    let bStart = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].indexOf("severity: control._scanError !== \"\" ? \"error\" : \"attention\"") >= 0) {
            // 向上找该块的 Components.AppErrorNotice { 起点
            for (let j = i; j >= 0 && j > i - 6; j--)
                if (lines[j].indexOf("Components.AppErrorNotice {") >= 0) { bStart = j; break; }
            break;
        }
    }
    let bEnd = -1;
    if (bStart >= 0) {
        let depth = 0, seen = false;
        for (let k = bStart; k < lines.length; k++) {
            for (const ch of lines[k]) { if (ch === "{") { depth++; seen = true; } else if (ch === "}") depth--; }
            if (seen && depth <= 0) { bEnd = k + 1; break; }
        }
    }
    const banner = bStart >= 0 && bEnd > bStart ? lines.slice(bStart, bEnd).join("\n") : "";
    const bannerCode = stripC(banner);
    check(banner.length > 0, "MC-9a 已抽出发现横幅的 AppErrorNotice 块（行扫描定位）");
    check(/message: \{/.test(bannerCode) && /parts\.join\("/.test(bannerCode),
          "MC-9b **四段文案默认可见**：拼进单一 message（parts.join），不走 detail 折叠区");
    check(!/\bdetail:/.test(bannerCode),
          "MC-9c 横幅块内无 detail（首版折进 Expander 默认折叠的写法已按裁定撤掉）");
    for (const key of ["discovery.failed", "discovery.partial", "discovery.available",
                       "discovery.readOnly"])
        check(bannerCode.indexOf(key) >= 0, "MC-9d 段 " + key + " 在 message 绑定内（常驻）");
    // 四段的原有可见性分支条件逐字保留（搬进 message 绑定的 if 里）
    check(/control\._scanError !== ""/.test(bannerCode)
              && /control\._scanError === ""/.test(bannerCode)
              && /\(control\._discovered\.failedApps \|\| \[\]\)\.length > 0/.test(bannerCode)
              && /control\._visibleDiscovered\.length > 0/.test(bannerCode),
          "MC-9e 四段各自的可见性分支条件在 message 绑定内逐字保留");
    check(/Theme\.I18n\.tr\("mcpPage\.listSeparator", "、"\)/.test(mcp),
          "MC-10 partial 的 apps 拼接分隔符与空值防护写法保留");
    for (const btn of ["mcpPage.discovery.retry", "mcpPage.discovery.review", "mcpPage.discovery.ignore"])
        check(mcp.indexOf(btn) >= 0, "MC-11 动作按钮 " + btn + " 保留在外层动作行（三枚并列不入单槽）");
    // D4 服务器卡
    check(/delegate: Components\.AppCard \{/.test(mcp)
              && /height: rowColumn\.implicitHeight \+ Theme\.Constants\.spacing\.l \* 2/.test(mcp),
          "MC-12 服务器列表卡换 AppCard 且高度公式保留");
    check(!/radius: Fluent\.Enums\.radius\.(card|medium)/.test(stripC(mcp)),
          "MC-13 代码面 radius 手拼清零");
}

// ==================== E. McpDiscoveryDialog ====================
{
    check(/delegate: Components\.AppCard \{/.test(disc),
          "DK-1 勾选列表卡换 AppCard");
    check(/borderRadius: Fluent\.Enums\.radius\.small/.test(disc),
          "DK-2 **显式保留原 small 半径**——AppCard 默认取 skin.radius.card，不覆写即改观感");
    check(/height: rowCol\.implicitHeight \+ Theme\.Constants\.spacing\.s \* 2/.test(disc),
          "DK-3 高度公式逐字保留");
    check(/checked: control\.selected\[item \? item\.id : ""\] === true/.test(disc),
          "DK-4 勾选框绑定原样（未受基座替换影响）");
    // 去注释版判定：DK-2 的说明注释里复现了 radius.small 字样（本单自己写的），
    // 按原文判会假阴 ⇒ 用 stripC 后的代码面判「radius: 后紧跟 color:」的相邻形态。
    check(!/radius: Fluent\.Enums\.radius\.small\s*\n\s*color:/.test(stripC(disc)),
          "DK-5 手拼 radius.small 紧接 color 的原三件套形态已消失（代码面）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 55;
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