// smoke-provider-textedit-delay.mjs — ProviderFormDialog settingsConfig 文本框光标延迟根因取证＋回归断言。
// 背景（2026-12-29 用户报「设置 JSON 区光标切换有延迟」）：弹窗内该 TextEdit 旧形态是
//   text: root.configDraft ＋ onTextEdited: root.configDraft = text ——声明式双向绑定环。
// 每键时序：Qt TextEdit.text 变更 → onTextEdited → configDraft 赋值 → `text:` 绑定重算
// 并回写 textEdit.text（值同则不触发 changed，但绑定重排链每键都跑一次全量），叠加
// DialogBoxCore bodyLayout implicitHeight=childrenRect.height 的整窗联动 ⇒ 按键延迟感。
// 修法见 ProviderFormDialog.qml:~502 注释：编辑器为唯一事实源，onTextEdited 单向同步。
// ⚠ QtQuick TextEdit.textEdited() 信号无参数——handler 内 text 引用的是编辑器自身属性，
//   function(text){} 形参形态会拿到 undefined。本冒烟以真实信号语义模拟执行验证同步链。
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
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
// 断言直调 check（无包装层），保证 guard 静态计数与实际执行一致。
// 0. onTextEdited handler 形态：无参、读编辑器真实属性、同步到 configDraft
const codeOnly = src.split("\n").filter(l => !l.trim().startsWith("//")).join("\n");
const handler = codeOnly.match(/onTextEdited:\s*([^\n]+)/);
check(handler !== null, "handler-exists: 找不到 onTextEdited handler");
if (handler) {
    check(!/\bfunction\s*\(\s*text\s*\)/.test(handler[1]),
        "handler-no-arg-function-form: handler 用了带参 function(text)——textEdited() 信号无参数，形参会拿到 undefined");
    check(/root\.configDraft\s*=\s*settingsTextEdit\.text/.test(handler[1].replace(/\s+/g, "")),
        "handler-syncs-from-editor: handler 未从 settingsTextEdit.text 取值同步 configDraft");
}
// 1. settingsConfig 编辑区的绑定环已拆除：`text:` 声明式绑定不得出现在该 TextEdit 块内
const teBlock = src.slice(src.indexOf("Fluent.TextEdit {\n            id: settingsTextEdit"));
const teEnd = teBlock.indexOf("\n        }") + 10;
const block = teBlock.slice(0, teEnd);
check(!/\btext:\s*root\.configDraft\b/.test(block), "no-declarative-text-binding: text: root.configDraft 仍在编辑器块内");
// 2. openFor/applyPreset 必须命令式回填 settingsTextEdit.text（拆环后唯一写入通道）
check(/settingsTextEdit\.text\s*=\s*(initial|seedText)/.test(src), "openFor-sets-text-directly: openFor 未直写 settingsTextEdit.text");
check(/settingsTextEdit\.text\s*=\s*presetText/.test(src), "applyPreset-sets-text-directly: applyPreset 未直写 settingsTextEdit.text");
// 3. _loadEditorView/_readLiveForCurrent/_seedClaudeDesktopDefaults 三条异步回填路径同样直写
for (const [fn, seg] of [["_loadEditorView", src.slice(src.indexOf("function _loadEditorView"), src.indexOf("function _loadEditorView") + 1800)],
                          ["_readLiveForCurrent", src.slice(src.indexOf("function _readLiveForCurrent"), src.indexOf("function _readLiveForCurrent") + 1800)],
                          ["_seedClaudeDesktopDefaults", src.slice(src.indexOf("function _seedClaudeDesktopDefaults"), src.indexOf("function _seedClaudeDesktopDefaults") + 1800)]]) {
    check(/settingsTextEdit\.text\s*=/.test(seg), fn + "-direct-write: " + fn + " 没走直写");
}
// 4. 全部程序性写入点直写编辑器本体（openFor/applyPreset/editorView/live/openclaw/seed
//    七处 + 关键字段面板 _setDraftValue 第八处，2027-01-01）
check((src.match(/settingsTextEdit\.text\s*=/g)||[]).length===8, "eight-direct-write-sites: 八个程序性写入点应全部直写编辑器（现缺）");
// 5. 预览区只读 TextEdit 的单向绑定保留（展示态无输入回环问题）
check(!/text:\s*root\.configDraft/.test(codeOnly), "editor-no-remaining-bind-loop: 残留 text: root.configDraft 绑定环（代码行）");
// 6. 动态取证：以真实信号语义驱动 handler，验证按键→configDraft 同步链无断链。
//    QtQuick textEdited() 不带参数；旧带参形态下形参为 undefined，此模拟即捕获该缺陷。
{
    const editor = { text: '{"a":1}' };           // Qt TextEdit：text 属性始终是当前缓冲区内容
    const root = { configDraft: '' };
    const handlerSrc = handler && handler[1].trim();
    const h = new Function('root','settingsTextEdit', `return (${handlerSrc});`);
    editor.text = '{"a":2}';                      // 用户敲键：Qt 先更新编辑器 text，再发无参信号
    h(root, editor);                               // handler 内 text 解析为编辑器属性而非形参
    check(root.configDraft === '{"a":2}', "runtime-key-sync: 按键后 configDraft 应为 '" + '{"a":2}' + "'，实为 " + JSON.stringify(root.configDraft));
}
console.log(`\nRESULT pass=${pass} fail=${fail}`);

// ==================== 计数断言护栏（尾部断言） ====================
const GUARD_EXPECTED = 12;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
process.exit(fail === 0 ? 0 : 1);
