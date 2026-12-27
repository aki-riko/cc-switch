.pragma library

// Prompts 页应用清单静态子集（V1.3 P4 批）。
// 来源：shared/catalog/appSpecs.json 的 APP_IDS_WITH.prompts ＋
// cc-switch/src/components/shell/AppGlyph.tsx:7-27 的 APP_DISPLAY_NAME
// （数据会话 tools/extract-catalog.mjs 自 appSpecs.ts / AppGlyph.tsx 导出）。
//
// 裁决理由（为何内嵌而非异步读 JSON）：与 qml/pages/mcp/presets.js、
// providers/presets.js 同一做法——上游 APP_IDS_WITH.prompts 也是纯静态常量
// （config/appSpecs.ts:372-377 编译期 Object.fromEntries），无命令无异步；本仓已有
// 两处同款先例。此处仅 17 条字符串对，异步化只会让首屏 tab 行「先空后现」。
//
// 生成方式：node 一次性抽取，保持同样字段集（key/text）。手工再生成时勿增删字段。
// key 必须与 backend AppType::from_str 的规范小写形一致
// （backend/src/app_config.rs:646-672：claude/codex/gemini/grokbuild/opencode/
//  hermes/pi/mcode/kimi/dsh/agy/omp/copilot/workbuddy/codebuddy/zcode/qoder 全部命中；
//  未收录 openclaw / claude-desktop，因 appSpecs 里这两项 prompts=false）。
var promptApps = [
    { key: "claude", text: "Claude Code" },
    { key: "codex", text: "Codex" },
    { key: "gemini", text: "Gemini CLI" },
    { key: "grokbuild", text: "Grok Build" },
    { key: "opencode", text: "OpenCode" },
    { key: "hermes", text: "Hermes" },
    { key: "pi", text: "Pi" },
    { key: "mcode", text: "MiniMax Code" },
    { key: "kimi", text: "Kimi Code" },
    { key: "dsh", text: "DeepSeek Harness" },
    { key: "agy", text: "Antigravity" },
    { key: "omp", text: "Oh My Pi" },
    { key: "copilot", text: "GitHub Copilot CLI" },
    { key: "workbuddy", text: "WorkBuddy" },
    { key: "codebuddy", text: "CodeBuddy CLI" },
    { key: "zcode", text: "ZCode" },
    { key: "qoder", text: "Qoder CLI" }
];

// 显示名查表（未知 id 原样返回——照 MCP 页 _appName 的同款约定）。
function displayName(app) {
    for (var i = 0; i < promptApps.length; ++i) {
        if (promptApps[i].key === app) return promptApps[i].text;
    }
    return String(app);
}

// index of app in the list（-1 表示不在册，如旧配置里的 claude-desktop）。
function indexOfApp(app) {
    for (var i = 0; i < promptApps.length; ++i) {
        if (promptApps[i].key === app) return i;
    }
    return -1;
}

// ---- V1.3 P1：各应用的提示词文件名（「导入当前的 <文件名>」文案用）----
// 来源：cc-switch/src/components/prompts/promptUtils.tsx:14-34 PROMPT_FILE_NAME
// ＋ promptFileName()——未列出的应用回退 "AGENTS.md"（上游 `?? "AGENTS.md"`）。
// 注意这张表**不含** dsh / agy / zcode / qoder（上游 Partial<Record> 没写这几项），
// 它们走回退值 AGENTS.md——照抄，不自行推断。
var PROMPT_FILE_NAMES = {
    claude: "CLAUDE.md",
    codex: "AGENTS.md",
    gemini: "GEMINI.md",
    grokbuild: "AGENTS.md",
    opencode: "AGENTS.md",
    hermes: "SOUL.md",
    pi: "AGENTS.md",
    mcode: "AGENTS.md",
    kimi: "AGENTS.md",
    omp: "AGENTS.md",
    copilot: "copilot-instructions.md",
    workbuddy: "MEMORY.md",
    codebuddy: "CODEBUDDY.md"
};

function promptFileName(app) {
    return PROMPT_FILE_NAMES[app] !== undefined ? PROMPT_FILE_NAMES[app] : "AGENTS.md";
}