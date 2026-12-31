// smoke-provider-key-fields.mjs — ProviderFormDialog 关键字段面板（2027-01-01）回归。
// 背景：上游为 claude/codex/gemini 提供专属表单，本端补「关键字段面板」：
// JSON（configDraft）为唯一事实源，面板是视图——字段失焦写回（onEditingFinished →
// _setDraftValue），JSON 变化回刷（onConfigDraftChanged → _syncKeyFields）。
// 本冒烟以源码提取 + node 驱动验证同步链与 spec 表与 _seedFor 的键一致性
// （两处手写同一组 env 键，漂移是这里最现实的回归面）。
import { readFileSync } from "node:fs";
let __guardCount = 0;
import { resolve as res, fileURLToPath } from "node:url";
const ROOT = res(fileURLToPath(import.meta.url), "../..");
const f = res(ROOT, "qml/pages/providers/ProviderFormDialog.qml");
const src = readFileSync(f, "utf8");
let pass = 0, fail = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (cond) { pass++; console.log("PASS", msg); }
    else { fail++; console.log("FAIL", msg, ""); }
};

// 1. spec 表存在且只覆盖 env 扁平键应用（codex=TOML 原文不进面板，有意差异）
const specMatch = src.match(/_specTable:\s*\(\{(.*?)\}\)/s);
check(specMatch !== null, "specTable-exists: 找不到 _specTable");
const specApps = [...((specMatch ? specMatch[1] : "").matchAll(/"(claude|codex|gemini|grokbuild|agy)":/g))].map(m => m[1]);
check(JSON.stringify(specApps.sort()) === JSON.stringify(["claude", "gemini"]),
    "specTable-apps: 面板应用集合应为 claude/gemini（codex 是 TOML 原文），实为 " + JSON.stringify(specApps));

// 2. 键一致性：_seedFor 的占位键必须都在 spec 表里（种子=面板默认视图）
const seedBlock = src.slice(src.indexOf("function _seedFor"), src.indexOf("// ==================== 关键字段面板"));
for (const [app, envKey] of [["claude", "ANTHROPIC_BASE_URL"], ["claude", "ANTHROPIC_API_KEY"],
                             ["gemini", "GOOGLE_GEMINI_BASE_URL"], ["gemini", "GEMINI_API_KEY"]]) {
    const inSeed = new RegExp(`app === "${app}"[\\s\\S]{0,200}${envKey}`).test(seedBlock);
    const inSpec = src.includes(`"env.${envKey}"`);
    check(inSeed && inSpec, `key-pair:${app}.${envKey} 必须同时出现在 _seedFor 与 _specTable`);
}

// 3. 双向通道都在：字段→JSON 走 onEditingFinished，JSON→字段挂 onConfigDraftChanged
check(/onEditingFinished:\s*root\._setDraftValue\(modelData\.key, text\)/.test(src),
    "field-writes-back: 委托缺 onEditingFinished → _setDraftValue 写回");
check(/onConfigDraftChanged:\s*root\._syncKeyFields\(\)/.test(src),
    "json-refreshes-fields: 缺 onConfigDraftChanged → _syncKeyFields 回刷");

// 4. 运行时驱动：提取两个纯函数，模拟 Qt 侧行为验证同步语义。
//    QML 语义映射：函数体内裸 `configDraft = …` 写的是 root 属性，node 侧用
//    闭包变量镜像（进入时从 root 拷入、退出时写回）；settingsTextEdit 用桩。
const grabBody = (name, params) => {
    const m = src.match(new RegExp(`function ${name}\\(${params}\\) \\{([\\s\\S]*?)\\n    \\}`));
    if (!m) { check(false, `extract-${name}: 函数体提取失败（签名变化？）`); return null; }
    return m[1];
};
{
    const draftBody = grabBody("_draftValue", "key");
    const setBody = grabBody("_setDraftValue", "key, value");
    const settingsTextEditStub = { text: "" };
    const root = { configDraft: JSON.stringify({ env: { ANTHROPIC_BASE_URL: "https://a" }, note: "keep" }) };
    // 直接构造：body 内引用 root.xxx 与裸 configDraft（QML 里即 root 属性）
    const dvRun = new Function("root", "key", "var configDraft = root.configDraft;\n" + draftBody);
    const sdRun = (key, value) => {
        const fn = new Function("root", "settingsTextEdit", "key", "value",
            "var configDraft = root.configDraft;\n" + setBody + "\nroot.configDraft = configDraft;");
        fn(root, settingsTextEditStub, key, value);
    };
    // 读：嵌套命中 / 缺路径返回空串
    check(dvRun(root, "env.ANTHROPIC_BASE_URL") === "https://a", "read-hit: 嵌套键读取失败");
    check(dvRun(root, "env.NOPE") === "", "read-miss: 缺键应为空串");
    // 写：改值且保留无关键，编辑器桩同步
    sdRun("env.ANTHROPIC_BASE_URL", "https://b");
    let cfg = JSON.parse(root.configDraft);
    check(cfg.env.ANTHROPIC_BASE_URL === "https://b" && cfg.note === "keep",
        "write-merge: 写回应改目标键并保留无关键");
    check(settingsTextEditStub.text === root.configDraft, "write-syncs-editor: 写回未同步编辑器桩");
    // 写不存在的中间层 → 自动建
    sdRun("env.GEMINI_MODEL", "x");
    cfg = JSON.parse(root.configDraft);
    check(cfg.env.GEMINI_MODEL === "x", "write-mkpath: 缺失路径应自动补齐");
    // 非法 JSON 中间态 → 写丢弃：草稿保留用户输入的原文（不覆盖）
    root.configDraft = '{"a":';
    sdRun("env.X", "y");
    check(root.configDraft === '{"a":', "invalid-json-keeps: 中间态应保留用户 JSON 原文而非覆盖");
    check(dvRun(root, "env.X") === "", "invalid-json-read-empty: 中间态读应为空串");
}

// 5. openFor 接线：spec 表按 app 落到 _specFields（空数组＝无面板应用静默）
check(/_specFields = root\._specTable\[app\] \|\| \[\]/.test(src),
    "openfor-wires-specs: openFor 未按 app 装配 _specFields");

// 6. 拆环纪律不破：编辑器块内没有新增 `text: root.configDraft` 声明式绑定
const teBlock = src.slice(src.indexOf("id: settingsTextEdit"));
check(!/\btext:\s*root\.configDraft\b/.test(teBlock.slice(0, 900)),
    "no-rebind-loop: settingsTextEdit 块重新出现 text: root.configDraft 绑定");

console.log(`\nRESULT pass=${pass} fail=${fail}`);
const GUARD_EXPECTED = 17;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED + " 条。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
process.exit(fail === 0 ? 0 : 1);
