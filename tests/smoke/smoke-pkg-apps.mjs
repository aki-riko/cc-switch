// PKG-apps 冒烟（2026-12-25，指挥官放行单）。
//
// 覆盖两文件三处错误条换共用件＋卡片 delegate 换 AppCard。按派单要求，两类断言齐备：
//   · 「文案逐字保留」——每处替换后的 message/detail 字符串与替换前源码逐字比对；
//   · 「可见性条件不变」——每条替换前后的 visible 表达式原样。
// 另含 §6.3 判据（radius 手拼/错误条残留）与行为不变的结构断言。
//
// 跑法：node tests/smoke/pkg-apps.mjs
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

const pageSrc = readFileSync(ROOT + "qml/pages/apps/AppsPage.qml", "utf8");
const cli = readFileSync(ROOT + "qml/pages/apps/CliInstallSection.qml", "utf8");

// ==================== A. AppsPage 加载失败错误条 ====================
{
    // 审计①后口径：AppsPage loadError ← :79/:108 catch(e).message ⇒ 机器原文，
    // 提示句留 message、原文进 detail。断言同时覆盖「提示句未被篡改」与「原文已分离」。
    check(/message:\s*"加载失败"\s*\n\s*detail:\s*page\.loadError/.test(pageSrc),
          "AP-1 [文案逐字·审计①口径] 提示句「加载失败」留 message、loadError 原文进 detail");
    // 可见性条件不变（替换前：ColumnLayout visible: page.loadError !== ""）
    check(/visible: page\.loadError !== ""/.test(pageSrc),
          "AP-2 [可见性] 错误块 visible 条件仍为 page.loadError !== \"\"");
    check(/Components\.AppErrorNotice\s*\{/.test(pageSrc)
              && /import "\.\.\/\.\.\/components" as Components/.test(pageSrc),
          "AP-3 已接入 Components.AppErrorNotice 且 import 就位");
    // 原有重试按钮保留 ⇒ 走 retryText（接线 page.load() 不变）
    check(/retryText:\s*"重试"\s*\n\s*onRetryRequested:\s*page\.load\(\)/.test(pageSrc),
          "AP-4 原有重试按钮保留为 retryText＋onRetryRequested→page.load()（接线不变）");
    check(!/Fluent\.Button \{ text: "重试"; onClicked: page\.load\(\) \}/.test(pageSrc),
          "AP-4b 散装重试 Button 已收进共用件");
    check(!/text: "加载失败：" \+ page\.loadError[\s\S]{0,140}getColorByLevel/.test(pageSrc),
          "AP-5 手拼红字 Label（拼接＋error 色）已消失");
}

// ==================== B. AppsPage 卡片 delegate → AppCard ====================
{
    check(/delegate: Components\.AppCard\s*\{\s*\n\s*id: card/.test(pageSrc),
          "AC-1 卡片 delegate 基座换为 Components.AppCard");
    check(!/delegate: Rectangle \{\s*\n\s*id: card/.test(pageSrc),
          "AC-2 不再是手拼 Rectangle delegate");
    // 点击行为不变：原 MouseArea onClicked appRequested → clickEnabled+clicked
    check(/clickEnabled: true/.test(pageSrc)
              && /onClicked:\s*page\.appRequested\(card\.app\.id\)/.test(pageSrc),
          "AC-3 整卡点击行为改走 clickEnabled+clicked()，目标仍是 appRequested(card.app.id)");
    check(!/MouseArea \{\s*\n\s*anchors\.fill: parent\s*\n\s*acceptedButtons: Qt\.LeftButton\s*\n\s*onClicked: page\.appRequested/.test(pageSrc),
          "AC-4 整卡 MouseArea 已由 AppCard 内建点击取代");
    // 卡内其余内容一行未动：侧栏开关 pill（自带独立 MouseArea）仍在
    check(/id: visText/.test(pageSrc) && /page\.setVisible\(card\.app\.id/.test(pageSrc),
          "AC-5 卡内「侧栏中/已隐藏」药丸与其独立点击处理保持不动");
    check(/CliInstallSection \{/.test(pageSrc)
              && /tool: page\.toolIdOf\(card\.app\.id\)/.test(pageSrc),
          "AC-6 CLI 安装面板挂载与 toolIdOf 映射保持不动");
}

// 注释剔除版源码：注释里也会出现 "retryText"/"读取安装列表失败" 等字样（本单注释
// 就在解释这些决策），按注释判定会假阳/假阴 ⇒ 一律用去注释后的源码做结构断言。
const stripComments = (src) => src.split("\n")
    .filter((l) => !/^\s*\/\//.test(l)).join("\n");
const cliCode = stripComments(cli);

// ==================== C. CliInstallSection 三条错误（缺陷 G 遗留项）====================
{
    // ①读取安装列表失败
    // 审计①后口径：CliInstallSection loadError ← :146 catch ⇒ 拆 detail
    check(/message:\s*"读取安装列表失败"\s*\n\s*detail:\s*col\.loadError/.test(cli),
          "CI-1 [文案逐字·审计①口径] 提示句「读取安装列表失败」留 message、loadError 原文进 detail");
    check(/Components\.AppErrorNotice \{\s*\n\s*visible: col\.loadError !== ""/.test(cli),
          "CI-2 [可见性] loadError 条 visible 条件仍为 col.loadError !== \"\"");
    // 整块（AppErrorNotice{…}）内不得出现 retryText/onRetryRequested
    const block = cliCode.slice(cliCode.indexOf("Components.AppErrorNotice"),
                                cliCode.indexOf("// ==================== V1.3 K2"));
    check(/读取安装列表失败/.test(block) && !/retryText|onRetryRequested/.test(block),
          "CI-3 loadError 条所在块无 retryText/onRetryRequested（原本无重试按钮 ⇒ 不新增）");
    // ②versionsError：提示句进 message、serde 原文进 detail
    check(/message:\s*Theme\.I18n\.tr\("settings\.checkUpdateFailed", "检查更新失败，请稍后重试。"\)\s*\n\s*detail:\s*col\.versionsError/.test(cli),
          "CI-4 [文案逐字] versionsError 条＝i18n 提示句(message)＋serde 原文(detail)，两段逐字保留");
    check(/visible: col\.versionsError !== ""/.test(cli),
          "CI-5 [可见性] versionsError 条 visible 条件不变");
    // ③updatesError 同款
    check(/message:\s*Theme\.I18n\.tr\("settings\.checkUpdateFailed", "检查更新失败，请稍后重试。"\)\s*\n\s*detail:\s*col\.updatesError/.test(cli),
          "CI-6 [文案逐字] updatesError 条同形（提示句 message＋serde 原文 detail）");
    check(/visible: col\.updatesError !== ""/.test(cli),
          "CI-7 [可见性] updatesError 条 visible 条件不变");
    check((cli.match(/检查更新失败，请稍后重试。/g) || []).length === 2,
          "CI-8 两条联网命令的 i18n 提示句各保留一处（共 2，未丢未重）");
    // 三处都不得新增重试（原来都没有）
    check(!/onRetryRequested/.test(cliCode),
          "CI-9 CliInstallSection 三条错误原本均无重试按钮 ⇒ 全文无 onRetryRequested（代码面）");
    // 旧的手拼红字 secondary/error 错误条已全部消失
    check(!/customTextColor: Fluent\.Enums\.textColor\.secondary[\s\S]{0,200}?visible: col\.updatesError/.test(cliCode),
          "CI-10 手拼错误 Label 形态已消失（updatesError 块不再带 customTextColor）");
}

// ==================== D. §6.3 判据（apps 目录）====================
{
    const radiusHits = (pageSrc + "\n" + cli).split("\n")
        .filter((l) => /radius: Fluent\.Enums\.radius|radius: Theme\.Constants\.radius/.test(l));
    // 残留须逐处判定：只允许「非卡片容器」的药丸/小徽章（见 §6.3 card-exempt）。
    const pillOrBadge = radiusHits.filter((l) => /radius\.(pill|small)/.test(l));
    check(radiusHits.length === 2 && pillOrBadge.length === 2,
          "AD-1 radius 手拼残留仅剩 2 处且均为药丸/小徽章类（AppsPage:338 pill、CliInstall:868 small，均已注明 card-exempt）");
    // 两处卡片容器都已换成 AppCard
    check(/Components\.AppCard \{\s*\n\s*id: section/.test(cli),
          "AD-1b CliInstallSection 根容器已换 Components.AppCard（autoHeight 代手算 implicitHeight）");
    check(!/text: "[^"]*(失败|错误)[^"]*" *\+/.test(stripComments(pageSrc)),
          "AD-2 AppsPage 手拼错误条文本拼接 0 命中");
    check((cliCode.match(/"读取安装列表失败"/g) || []).length === 1,
          "AD-3 CliInstallSection 代码面仅一处「读取安装列表失败」提示句");
    // 该处确实挂在 AppErrorNotice 上而非 Fluent.Label
    check(/message: "读取安装列表失败"/.test(cliCode)
              && /detail: col\.loadError/.test(cliCode)
              && !/text: "读取安装列表失败/.test(cliCode),
          "AD-4 提示句宿主是 AppErrorNotice.message、原文在 detail，不再是 Label.text");
    // error 级着色残留：warning 级的三处（installed_but_broken/nodeGap/isDisabled）属
    // 状态标记而非兜底条 ⇒ 允许保留；error 级须为 0。
    const errLevel = (cliCode.match(/getColorByLevel\(Fluent\.Enums\.statusLevel\.error\)/g) || []).length;
    check(errLevel === 0,
          "AD-5 CliInstallSection 代码面 error 级 getColorByLevel 残留 0 处（实得 " + errLevel + "；余下均为 warning 级状态标记）");
    const pageErrLevel = (stripComments(pageSrc).match(/getColorByLevel\(Fluent\.Enums\.statusLevel\.error\)/g) || []).length;
    check(pageErrLevel === 0,
          "AD-6 AppsPage 代码面 error 级着色残留 0 处（实得 " + pageErrLevel + "）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 29;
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