.pragma library

// Plugins 页应用清单＋功能位表（V1.3 L 批第二批）。
//
// 两个数据源，都是静态内嵌（裁决 2026-12-25：与 prompts/promptApps.js、mcp/presets.js、
// providers/presets.js 同一做法——上游也都是编译期常量，无命令无异步）：
//   1) 应用清单＝shared/catalog/appSpecs.json 的 APP_IDS_WITH.plugins（7 条，顺序一致）
//   2) 功能位表＝cc-switch/src/lib/api/plugins.ts:21-73 PLUGIN_APP_FEATURES
//      （每位 boolean，逐条抄录，未自行推断）
// CLI 名与登录命令＝同文件 :98-111 PLUGIN_CLI_NAME / PLUGIN_LOGIN_COMMAND
// （PLUGIN_LOGIN_COMMAND 是 Partial<Record>，只有 mcode 一项，其余走回退 `${app} login`）。
//
// **为什么不与 prompts/promptApps.js 共用一张表**（指挥官裁决）：两张表字段集不同
// （promptApps 只要 key/text；这里还要五位功能位），来源集合也不同
// （APP_IDS_WITH.prompts 17 个 vs APP_IDS_WITH.plugins 7 个），合并会让任一侧改动
// 牵动另一侧。共同真值源是 shared/catalog/appSpecs.json 的 APP_IDS_WITH.*，两侧各自
// 内嵌并各配一条「与 catalog 逐位对拍」的冒烟断言。

var pluginApps = [
    { key: "claude", text: "Claude Code" },
    { key: "codex", text: "Codex" },
    { key: "grokbuild", text: "Grok Build" },
    { key: "openclaw", text: "OpenClaw" },
    { key: "pi", text: "Pi" },
    { key: "mcode", text: "MiniMax Code" },
    { key: "agy", text: "Antigravity" }
];

// 功能位矩阵（plugins.ts:21-73）。五个位的含义见该文件的 PluginAppFeatures 接口
// （:8-19）注释：marketplaces＝有市场页可增删；refresh＝能从来源刷新目录；
// update＝能更新已装插件；confirmInstall＝CLI 要求显式确认信任才肯安装；
// restartNote＝改动何时生效（"session" 重启会话 / "gateway" 重启网关）。
var PLUGIN_FEATURES = {
    claude:    { marketplaces: true,  refresh: true,  update: true,  confirmInstall: false, restartNote: "session" },
    codex:     { marketplaces: true,  refresh: true,  update: true,  confirmInstall: false, restartNote: "session" },
    grokbuild: { marketplaces: true,  refresh: true,  update: true,  confirmInstall: true,  restartNote: "session" },
    mcode:     { marketplaces: false, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
    openclaw:  { marketplaces: false, refresh: true,  update: true,  confirmInstall: true,  restartNote: "gateway" },
    pi:        { marketplaces: false, refresh: true,  update: true,  confirmInstall: true,  restartNote: "session" },
    agy:       { marketplaces: false, refresh: true,  update: true,  confirmInstall: false, restartNote: "session" }
};

// CLI 名（plugins.ts:98-106）。PLUGIN_IN_USE 类错误提示要用它。
var PLUGIN_CLI_NAMES = {
    claude: "claude", codex: "codex", grokbuild: "grok", mcode: "mcode",
    openclaw: "openclaw", pi: "pi", agy: "agy"
};

// 登录命令（plugins.ts:109-111，Partial——只有 mcode）。缺失时调用方回退 `${cli} login`
// （上游 :305 `PLUGIN_LOGIN_COMMAND[app] ?? \`${app} login\``——注意上游回退用的是
// **app id** 而非 CLI 名，这里照抄不改）。
var PLUGIN_LOGIN_COMMANDS = { mcode: "mcode login" };

function featuresOf(app) {
    var f = PLUGIN_FEATURES[app];
    // 未知应用按最保守的全关处理（不让任何入口凭空出现）
    return f || { marketplaces: false, refresh: false, update: false,
                  confirmInstall: false, restartNote: "session" };
}

function cliName(app) {
    return PLUGIN_CLI_NAMES[app] !== undefined ? PLUGIN_CLI_NAMES[app] : String(app);
}

// 登录命令：照上游 `PLUGIN_LOGIN_COMMAND[app] ?? \`${app} login\`` 的回退语义。
function loginCommand(app) {
    return PLUGIN_LOGIN_COMMANDS[app] !== undefined ? PLUGIN_LOGIN_COMMANDS[app]
                                                    : String(app) + " login";
}

// restartNote 文案键（上游 :215-219 按 restartNote 值二选一）。
function restartNoteKey(app) {
    return featuresOf(app).restartNote === "gateway"
        ? "pluginsPage.restartNoteGateway" : "pluginsPage.restartNote";
}

function displayName(app) {
    for (var i = 0; i < pluginApps.length; ++i) {
        if (pluginApps[i].key === app) return pluginApps[i].text;
    }
    return String(app);
}

function indexOfApp(app) {
    for (var i = 0; i < pluginApps.length; ++i) {
        if (pluginApps[i].key === app) return i;
    }
    return -1;
}

// 当前应用是否具备某项能力（便捷包装，避免页面里到处写 featuresOf(x).y）。
function supports(app, feature) {
    return featuresOf(app)[feature] === true;
}