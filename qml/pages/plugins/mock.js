.pragma library

// Plugins 页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// 形状逐字段对齐上游 src/lib/api/plugins.ts：
//   list_installed_plugins        { app }                     → PluginEntry[]
//   list_plugin_marketplaces      { app }                     → PluginMarketplace[]
//   set_plugin_enabled            { app, id, enabled }        → PluginActionOutcome
//   uninstall_plugin              { app, id }                 → PluginActionOutcome
//   refresh_plugin_marketplaces   { app }                     → PluginActionOutcome
//   list_plugin_catalog           { app }                     → PluginEntry[]（含已安装条目）
//   install_plugin                { app, id }                 → PluginActionOutcome
// PluginApp ∈ AppIdWith<"plugins">：claude/codex/grokbuild/mcode/openclaw/pi/agy
// （PLUGIN_APP_FEATURES 键集，plugins.ts:23-73；本页筛选用 claude/codex 子集）。
// PluginActionOutcome = { changed: boolean, message?: string|null, needsConfiguration?: boolean }

var _registered = false;
var _api = null;

function registerWith(api) {
    _api = api;
    if (_registered) return;
    _registered = true;
    api.registerMock("list_installed_plugins", listInstalled);
    api.registerMock("list_plugin_marketplaces", listMarketplaces);
    api.registerMock("set_plugin_enabled", setEnabled);
    api.registerMock("uninstall_plugin", uninstall);
    api.registerMock("refresh_plugin_marketplaces", refreshMarketplaces);
    api.registerMock("list_plugin_catalog", listCatalog);
    api.registerMock("install_plugin", install);
    // V1.3 L1 批：市场增删两条。backend host/mod.rs **尚未注册**（第二十批在途），
    // 但 commands/plugin_manager.rs:71-85 已有实现、入参形状确定
    // （add {app, source}／remove {app, name}），故 mock 先按该形状提供，使页面的
    // 调用链可被冒烟覆盖。真机上这两条会 reject「未注册的命令」——页面照实显示。
    api.registerMock("add_plugin_marketplace", addMarketplace);
    api.registerMock("remove_plugin_marketplace", removeMarketplace);
    // V1.3 L 批第三批（L2）：更新插件。backend host/mod.rs:802 已注册，入参
    // PluginIdArgs{app,id}（args.rs:367-370）。
    api.registerMock("update_plugin", updatePlugin);
}

// ==================== fixtures ====================
// 模块级可变副本：toggle/uninstall 要跨调用保持状态（页面每次操作后重读列表）。

var _installed = {
    claude: [
        { id: "commit@anthropics", name: "commit", marketplace: "anthropics",
          displayName: "Commit Helper", version: "1.2.0",
          description: "生成规范的提交信息", category: "command",
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.claude/plugins/commit",
          updatedAt: "2026-12-01T08:00:00Z" },
        { id: "pr-review@anthropics", name: "pr-review", marketplace: "anthropics",
          displayName: "PR Reviewer", version: "0.9.3",
          description: "拉取 PR 并生成评审意见", category: "skill",
          installed: true, enabled: false, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.claude/plugins/pr-review",
          updatedAt: "2026-11-20T08:00:00Z" },
        { id: "internal-tools@corp", name: "internal-tools", marketplace: "corp",
          displayName: null, version: "2.0.1",
          description: "公司内部工具集", category: null,
          installed: true, enabled: true, scope: "project", projectPath: "/repo/acme",
          manageable: false, removable: false, installable: true,
          installPath: null, updatedAt: "2026-12-10T08:00:00Z" }
    ],
    // V1.3 L 批第二批：五个新应用的已安装 fixture。
    // mcode 三项功能位全 false（PLUGIN_FEATURES）——它是「装了插件但本页几乎无入口」
    // 的极端样例，用来验功能位门控不会漏出可点却无效的按钮。
    grokbuild: [
        { id: "grok-tools@vercel", name: "grok-tools", marketplace: "vercel",
          displayName: "Grok Tools", version: "1.0.0", description: "Grok 工作流",
          category: "skill", installed: true, enabled: true, scope: "user",
          manageable: true, removable: true, installable: true,
          installPath: "~/.grok/plugins/grok-tools", updatedAt: "2026-12-08T08:00:00Z" }
    ],
    mcode: [
        { id: "mcode-helper@mcode", name: "mcode-helper", marketplace: "",
          displayName: null, version: "0.1.0", description: null, category: null,
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: false, installPath: null,
          updatedAt: "2026-12-09T08:00:00Z" }
    ],
    openclaw: [
        { id: "openclaw-core", name: "core", marketplace: "clawhub",
          displayName: "OpenClaw Core", version: "2.2.0", description: "自带核心插件",
          category: null, installed: true, enabled: true, scope: "user",
          manageable: true, removable: false, installable: true,
          installPath: null, updatedAt: "2026-12-11T08:00:00Z" }
    ],
    pi: [
        { id: "npm:@pi/tools", name: "@pi/tools", marketplace: "",
          displayName: null, version: "1.4.0", description: null, category: null,
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: true, installPath: null,
          updatedAt: "2026-12-12T08:00:00Z" }
    ],
    agy: [
        { id: "agy-assist@agy-market", name: "agy-assist", marketplace: "agy-market",
          displayName: "Antigravity Assist", version: "0.5.0", description: null,
          category: "command", installed: true, enabled: false, scope: "user",
          manageable: true, removable: true, installable: true,
          installPath: null, updatedAt: "2026-12-13T08:00:00Z" }
    ],
    codex: [
        { id: "codex-helpers@openai", name: "codex-helpers", marketplace: "openai",
          displayName: "Codex Helpers", version: "3.1.0",
          description: "Codex 工作流增强", category: "mcp",
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.codex/plugins/codex-helpers",
          updatedAt: "2026-12-05T08:00:00Z" }
    ]
};

// V1.3 L 批第二批：为其余五个应用补 fixture。mcode 刻意留空市场（其 features
// marketplaces=false），openclaw/pi/agy 有市场条目但 features.marketplaces=false
// ——正好用来验「功能位关掉时入口不显示」与「后端仍有数据」两件事互不干扰。
var _marketplaces = {
    grokbuild: [
        { name: "vercel", source: "vercel/agent-plugins", location: "~/.grok/plugins/vercel", removable: true }
    ],
    mcode: [],
    openclaw: [
        { name: "clawhub", source: "openclaw/clawhub", location: null, removable: false }
    ],
    pi: [
        { name: "npm-pi-tools", source: "npm:@pi/tools", location: null, removable: true }
    ],
    agy: [
        { name: "agy-market", source: "antigravity/market", location: "~/.agy/market", removable: true }
    ],
    claude: [
        { name: "anthropics", source: "anthropics/claude-code", location: "~/.claude/plugins/marketplaces/anthropics", removable: true },
        { name: "corp", source: "corp/tools", location: null, removable: false }
    ],
    codex: [
        { name: "openai", source: "openai/codex-plugins", location: "~/.codex/marketplaces/openai", removable: true }
    ]
};

function _ok(changed, message) {
    return { changed: changed, message: message || null };
}

// V1.3 L 批第二批：按应用注入读取失败（整条 reject）。用于验「CLI 未安装」的整页空态
// ——后端在 services/plugin_manager/mod.rs:377/398 返回裸串 PLUGIN_CLI_NOT_INSTALLED，
// setCliMissing(app) 即模拟该状态。清空传空串。
var _readErrors = {};

function setReadError(app, message) {
    if (message) _readErrors[app || "claude"] = message;
    else delete _readErrors[app || "claude"];
}

function listInstalled(args) {
    var app = (args && args.app) || "claude";
    var err = _readErrors[app];
    if (err) throw new Error(err);
    return JSON.parse(JSON.stringify(_installed[app] || []));
}

function listMarketplaces(args) {
    var app = (args && args.app) || "claude";
    return JSON.parse(JSON.stringify(_marketplaces[app] || []));
}

function setEnabled(args) {
    var a = args || {};
    var list = _installed[a.app] || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === a.id) {
            list[i].enabled = !!a.enabled;
            return _ok(true, list[i].enabled ? "已启用" : "已停用");
        }
    }
    return _ok(false, "未找到插件 " + a.id);
}

function uninstall(args) {
    var a = args || {};
    var list = _installed[a.app] || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === a.id) {
            list.splice(i, 1);
            markCatalogUninstalled(a.app, a.id);
            return _ok(true, "已卸载");
        }
    }
    return _ok(false, "未找到插件 " + a.id);
}

// 卸载后把目录里的同 id 条目标记回未装——发现列表据此重新出现该项。
function markCatalogUninstalled(app, id) {
    var catalog = _catalog[app] || [];
    for (var i = 0; i < catalog.length; i++) {
        if (catalog[i].id === id || catalog[i].installedId === id
            || catalog[i].catalogId === id) {
            catalog[i].installed = false;
            catalog[i].enabled = false;
        }
    }
}

function refreshMarketplaces(_args) {
    return _ok(true, "已刷新");
}

// ==================== 发现/安装（Phase 5） ====================
// 目录 fixture：含已安装条目（catalog 里 installed=true 的那些），另有两个未装条目
// ——上游 availableFromCatalog 正是从「目录 − 已安装」算出可新装列表。
// needsConfiguration=true 的样本用于验证 installedNeedsConfig 提示分支。

var _catalog = {
    claude: [
        { id: "commit@anthropics", name: "commit", marketplace: "anthropics",
          displayName: "Commit Helper", version: "1.2.0",
          description: "生成规范的提交信息", category: "command",
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.claude/plugins/commit",
          updatedAt: "2026-12-01T08:00:00Z" },
        { id: "pr-review@anthropics", name: "pr-review", marketplace: "anthropics",
          displayName: "PR Reviewer", version: "0.9.3",
          description: "拉取 PR 并生成评审意见", category: "skill",
          installed: true, enabled: false, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.claude/plugins/pr-review",
          updatedAt: "2026-11-20T08:00:00Z" },
        { id: "internal-tools@corp", name: "internal-tools", marketplace: "corp",
          displayName: null, version: "2.0.1",
          description: "公司内部工具集", category: null,
          installed: true, enabled: true, scope: "project", projectPath: "/repo/acme",
          manageable: false, removable: false, installable: true,
          installPath: null, updatedAt: "2026-12-10T08:00:00Z" },
        // 未装：可直接安装
        { id: "security-scan@anthropics", name: "security-scan", marketplace: "anthropics",
          displayName: "Security Scan", version: "1.0.0",
          description: "扫描依赖里的已知漏洞", category: "command",
          installed: false, enabled: false, scope: "user", manageable: true,
          removable: true, installable: true, installPath: null,
          updatedAt: "2026-12-15T08:00:00Z" },
        // 未装：marketplace 不允许安装 → notInstallable
        { id: "legacy-pack@corp", name: "legacy-pack", marketplace: "corp",
          displayName: "Legacy Pack", version: "0.4.0",
          description: "只读资料包（市场不允许安装）", category: null,
          installed: false, enabled: false, scope: "user", manageable: false,
          removable: false, installable: false, installPath: null,
          updatedAt: "2026-10-01T08:00:00Z" },
        // 未装：catalogId/installedId 与 id 不同——验证页面按 installedIdOf 去重、
        // 安装后 id 归一（upstream installedIdOf: usePlugins.ts:161）
        { id: "acme-tools-pkg", name: "acme-tools", marketplace: "",
          displayName: "Acme Tools", version: "2.1.0",
          description: "内部工具包", category: null,
          installed: false, enabled: false, scope: null, manageable: true,
          removable: true, installable: true, installPath: null,
          installedId: "acme-tools", catalogId: "acme-tools",
          updatedAt: "2026-12-18T08:00:00Z" }
    ],
    codex: [
        { id: "codex-helpers@openai", name: "codex-helpers", marketplace: "openai",
          displayName: "Codex Helpers", version: "3.1.0",
          description: "Codex 工作流增强", category: "mcp",
          installed: true, enabled: true, scope: "user", manageable: true,
          removable: true, installable: true, installPath: "~/.codex/plugins/codex-helpers",
          updatedAt: "2026-12-05T08:00:00Z" },
        { id: "codex-lint@openai", name: "codex-lint", marketplace: "openai",
          displayName: "Codex Lint", version: "0.2.0",
          description: "提交前跑 lint 规则", category: "command",
          installed: false, enabled: false, scope: "user", manageable: true,
          removable: true, installable: true, installPath: null,
          updatedAt: "2026-12-16T08:00:00Z" }
    ]
};

function listCatalog(args) {
    var app = (args && args.app) || "claude";
    return JSON.parse(JSON.stringify(_catalog[app] || []));
}

// installedFromCatalog（usePlugins.ts:169-189）的等价实现：把目录条目转成已安装条目。
function _installedFromCatalog(app, entry, enabled) {
    var id = entry.installedId || entry.id;
    return {
        id: id,
        name: id === entry.id ? entry.name : id,
        marketplace: entry.marketplace || "",
        displayName: entry.displayName || null,
        version: entry.version || null,
        description: entry.description || null,
        category: entry.category || null,
        installed: true,
        enabled: enabled,
        scope: app === "claude" ? "user" : null,
        projectPath: null,
        manageable: true,
        removable: true,
        installable: true,
        installedId: null,
        catalogId: null,
        installPath: null,
        updatedAt: entry.updatedAt || null
    };
}

function install(args) {
    var a = args || {};
    var app = a.app || "claude";
    var catalog = _catalog[app] || [];
    for (var i = 0; i < catalog.length; i++) {
        if (catalog[i].id !== a.id) continue;
        if (catalog[i].installable === false)
            return _ok(false, "插件不可安装：" + a.id);
        // 上游：outcome.needsConfiguration 为真时新装条目默认停用（Claude Code /plugin 语义）。
        // fixture 里没有该字段时取 false（与后端 plugin_manager::install_plugin 的
        // PluginActionOutcome 默认一致）。
        var needsConfig = catalog[i].needsConfiguration === true;
        var list = _installed[app] || (_installed[app] = []);
        list.push(_installedFromCatalog(app, catalog[i], !needsConfig));
        catalog[i].installed = true;
        catalog[i].enabled = !needsConfig;
        return { changed: true, message: needsConfig ? "已安装但默认停用" : "已安装",
                 needsConfiguration: needsConfig };
    }
    return _ok(false, "目录里没有该插件 " + a.id);
}

// ==================== V1.3 L1 批：市场增删 ====================
// 入参形状照 backend commands/plugin_manager.rs:71-85：
//   add_plugin_marketplace    { app, source }  → PluginActionOutcome
//   remove_plugin_marketplace { app, name }    → PluginActionOutcome
// 行为对齐上游 hooks/usePlugins 的语义：添加成功即进列表；移除只对该应用生效。
var _marketActions = [];          // 测试钩子：记录调用序列
var _setAddMarketError = "";      // 注入 add 失败
var _setRemoveMarketError = "";   // 注入 remove 失败

function addMarketplace(args) {
    var a = args || {};
    var app = a.app || "claude";
    var source = String(a.source || "").trim();
    if (source === "") throw new Error("参数解析失败: source 必填");
    if (_setAddMarketError !== "") throw new Error(_setAddMarketError);
    var list = _marketplaces[app] || (_marketplaces[app] = []);
    // 名字取 source 的最后一段（与真实 CLI 从仓库名推市场名的做法一致）
    var name = source.split("/").pop() || source;
    for (var i = 0; i < list.length; i++) {
        if (list[i].name === name)
            return _ok(false, "市场已存在：" + name);
    }
    list.push({ name: name, source: source, location: null, removable: true });
    _marketActions.push("add:" + app + ":" + source);
    return _ok(true, "已添加市场 " + name);
}

function removeMarketplace(args) {
    var a = args || {};
    var app = a.app || "claude";
    var name = String(a.name || "");
    if (name === "") throw new Error("参数解析失败: name 必填");
    if (_setRemoveMarketError !== "") throw new Error(_setRemoveMarketError);
    var list = _marketplaces[app] || [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].name !== name) continue;
        if (list[i].removable === false)
            return _ok(false, "该市场不可移除：" + name);
        list.splice(i, 1);
        _marketActions.push("remove:" + app + ":" + name);
        return _ok(true, "已移除市场 " + name);
    }
    return _ok(false, "没有这个名字的市场：" + name);
}

// ---- V1.3 L1/L4 批测试钩子 ----
// setAddMarketError / setRemoveMarketError(msg)：让对应命令整条 reject（验错误照实显示）。
// marketActionCalls()：调用序列快照。marketplaceSnapshot(app)：当前市场列表快照。
// resetMarketFixtures()：清注入与记录。
function setAddMarketError(msg) { _setAddMarketError = msg || ""; }
function setRemoveMarketError(msg) { _setRemoveMarketError = msg || ""; }
function marketActionCalls() { return _marketActions.slice(); }
function marketplaceSnapshot(app) {
    return JSON.parse(JSON.stringify((_marketplaces[(app || "claude")] || [])));
}
function resetMarketFixtures() {
    _setAddMarketError = "";
    _setRemoveMarketError = "";
    _marketActions.length = 0;
}


// ---- V1.3 L 批第二批测试钩子 ----
// setCliMissing(app)：让该应用 list_installed_plugins 抛 PLUGIN_CLI_NOT_INSTALLED
// （页面据此显示整页空态而非 toast）。setCatalogError(app,msg)：目录读取失败。
// cliMissingApps()：当前处于 CLI 未安装状态的应用列表。resetPluginFixtures()：全清。
function setCliMissing(app) { setReadError(app, "PLUGIN_CLI_NOT_INSTALLED"); }
function cliMissingApps() {
    var out = [];
    for (var k in _readErrors) {
        if (_readErrors[k].indexOf("PLUGIN_CLI_NOT_INSTALLED") >= 0) out.push(k);
    }
    return out;
}
function resetPluginFixtures() {
    _readErrors = {};
    resetMarketFixtures();
}


// ==================== V1.3 L 批第三批（L2）：更新插件 mock ====================
// 四种结果路径都要能被测到（上游 PluginsPage.tsx:391-409 的文案分流）：
//   changed=true      → toast.updated
//   changed=false     → toast.upToDate（**不是失败**——已是最新走 success）
//   PLUGIN_UPDATE_NEEDS_REINSTALL       → updateNeedsReinstall 描述行
//   PLUGIN_UPDATE_UNSUPPORTED_SOURCE    → updateUnsupportedSource 描述行
// 两个错误码是裸串（services/plugin_manager/mod.rs:57/61），照此抛出。
var _updateOutcomes = {};    // "app:id" → { throw: "错误码" } | { changed: bool }
var _updateCalls = [];

function setUpgradeOutcome(app, id, outcome) {
    _updateOutcomes[(app || "claude") + ":" + id] = outcome || {};
}

function updateCalls() { return _updateCalls.slice(); }

function updatePlugin(args) {
    var a = args || {};
    var app = a.app || "claude";
    var id = String(a.id || "");
    if (id === "") throw new Error("参数解析失败: id 必填");
    var list = _installed[app] || [];
    var target = null;
    for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { target = list[i]; break; }
    }
    if (!target) throw new Error("找不到已安装的插件: " + id);
    _updateCalls.push(app + ":" + id);
    var rec = _updateOutcomes[app + ":" + id];
    if (rec && rec.throw) throw new Error(rec.throw);
    // 缺省＝已是最新（changed=false）；真实后端对无更新的插件正是这样回。
    var changed = !!(rec && rec.changed);
    if (changed && typeof target.version === "string") {
        // 模拟版本前移，便于肉眼验收「更新后列表变了」
        target.version = target.version.replace(/^(\d+)/, function (m) {
            return String(Number(m) + 1);
        });
        target.updatedAt = new Date().toISOString();
    }
    return _ok(changed, changed ? "已更新" : "已是最新");
}

function resetUpdateFixtures() {
    _updateOutcomes = {};
    _updateCalls.length = 0;
}
