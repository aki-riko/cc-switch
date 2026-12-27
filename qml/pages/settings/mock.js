.pragma library

// Settings 页 mock：仅当无 backend 上下文时由 api.js 使用（见 docs/CONTRACT.md §3）。
// 形状对齐上游 src/types.ts 的 Settings（src/lib/api/settings.ts）：
//   get_settings  → invoke("get_settings")            无参数
//   save_settings → invoke("save_settings", { settings })  返回 boolean
//   get_log_config  → invoke("get_log_config")                 无参数 → LogConfig
//   set_log_config  → invoke("set_log_config", { config })     → boolean
//   set_auto_launch → invoke("set_auto_launch", { enabled }) → bool
//     契约（backend commands/settings.rs:589-596，host/mod.rs:484-486）：OS 层
//     自启动副作用，成功恒返 true；上游仅在 launchOnStartup 值变化时于 save 后补调。
//   get_codex_session_compression    → invoke(...)                    → bool
//   set_codex_session_compression    → invoke(..., { enabled })       → bool
//     契约（backend/src/services/codex_session_compression.rs:28-50）：状态存
//     codex config.toml（不落 settings 表）；set 为幂等写，**返回写入后的实际
//     状态**，调用方据此回填 UI（上游 CodexAuthSettings.tsx:55-67 同语义）。
//   restore_codex_unified_history → invoke(...)                             → RestoreResult
//     （host/mod.rs:988-990；结构 commands/settings.rs:328-336 serde camelCase
//      {restoredJsonlFiles, restoredStateRows, skippedReason?}——skipped_reason
//      skip_if_none，mock 以键缺席表示 null。幂等可重复调；settings.rs:385 注释。）
//   acknowledge_codex_stale_clients → invoke(...)                          → void
//     （host/mod.rs:991-993；backend commands/proxy.rs:167-176——写 ACK 记录当前
//      模型目录与登录，同一份不再提示。App.qml 壳级 ack 入口消费此命令；mock 放本
//      文件因设置页与外壳共用同一注册表、无独立外壳 mock 模块。）
//   list_backup_locations → invoke("list_backup_locations")              → BackupLocation[]
//     （host/mod.rs:730-732 reg_sync!；结构 services/backup_storage.rs:20-33 serde
//      camelCase {id,path,sizeBytes,itemCount,lastModified?,deletable}）。
//   reveal_backup_location → invoke(..., { id })                          → bool
//     （能力 B reveal_path，INVENTORY V1.3 契约 :1717-1721；真实 backend 本批接线中）
//   reveal_app_log_file    → invoke(...)                                 → bool
//   delete_backup_location → invoke(..., { id })                          → u64（释放字节数）
//     （commands/import_export.rs:230-236 spawn_blocking → delete_location；上游
//      BackupStorageSection.tsx:152 只在 deletable 行显示入口，成功后 invalidate
//      列表、id==="skills" 时另刷 skills 备份——useBackupManager.ts:79-87。）
//   ── V1.3 A 批：SQL 导入导出（能力 A 未落地期由 mock 顶替；形状照上游
//      settings.ts:207-220 与 backend import_export.rs:38-42/51-77）──
//   open_file_dialog        → invoke(...)                             → string | null
//   save_file_dialog        → invoke(..., { defaultName })             → string | null
//   import_config_from_file → invoke(..., { filePath })                → ConfigTransferResult
//   export_config_to_file   → invoke(..., { filePath })                → ConfigTransferResult
//   update_tray_menu        → invoke(...)                              → bool
//     ConfigTransferResult = { success: bool, message: string,
//                             filePath?: string, backupId?: string, warning?: string }
//     **success=false 是正常返回而非 reject**（上游 useImportExport.ts:85-92 单独分支）；
//   ── V1.3 E 批前置：配置目录与重启（注册状态已 grep host/mod.rs 核实）──
//   get_app_config_dir_override  → invoke(...)                             → string | null
//     （host/mod.rs:809-811 reg_sync!）。null = 未覆盖（用默认目录）。
//   set_app_config_dir_override  → invoke(..., { path })                   → bool
//     （host/mod.rs:834-837；args.rs:329-331 path: Option<String>——**null 表示恢复默认**）。
//   pick_directory               → invoke(..., { defaultPath })            → string | null
//     （**backend 已同步为上游形状**：入参 defaultPath、返回裸 string|null；上游出处
//      settings.ts:172-174。null = 用户取消）。
//   restart_app                  → invoke(...)                             → bool
//     （**host/mod.rs 尚未注册**，本 mock 是它注册前唯一的可测形态；契约见
//      INVENTORY「V1.3 能力 E」:1732-1737，fire-and-forget）。
//   ── 数据库备份族 + 全局代理（注册状态已 grep host/mod.rs 核实）──
//   list_db_backups   → invoke(...)                                  → BackupEntry[]
//     （host/mod.rs:1057；结构 database/backup.rs:167-173 camelCase
//      {filename, sizeBytes, createdAt(ISO 8601 字符串)}）。
//   create_db_backup  → invoke(...)                                  → string（新文件名）
//     （host/mod.rs:1261）。rename_db_backup { oldFilename, newName } → string
//     （:1230；args.rs:704-707）。delete_db_backup { filename }        → void
//     （:1234；args.rs:712-714）。**restore_db_backup 未注册** ⇒ 本轮不接恢复。
//   set_global_proxy_url → invoke(..., { url })                       → bool
//   restore_db_backup          → invoke(..., { filename })                → {backupId, warning}
//     （import_export.rs:169-…；json!{"backupId":restored,"warning":warning}——
//      **覆盖性操作**，恢复前自动创建安全备份，warning 非空表示后置同步有告警）。
//   get_global_proxy_url       → invoke(...)                             → string | null
//     （global_proxy.rs:27-…，null=未配置）。
//   scan_local_proxies         → invoke(...)                             → DetectedProxy[]
//     （global_proxy.rs:231-…；DetectedProxy={url,proxyType,port} camelCase :203-210）。
//   test_proxy_url             → invoke(..., { url })                    → ProxyTestResult
//     （global_proxy.rs:127-…；ProxyTestResult={success,latencyMs,error?} :111-120）。
//     （host/mod.rs:1065-1068；args.rs:513-515。**空串＝清除代理（直连）**，见上游
//      lib/api/globalProxy.ts:38-41 注释；不是 null）。get_global_proxy_url 与
//      scan_local_proxies/test_proxy_connection 均未注册。
//     取消对话框返回 null（:52-55 / :150-152 静默）。
//     （同上能力 B；commands/config.rs:315）。
//     LogConfig = { enabled: bool, level: String }，两字段 camelCase serde rename
//     且各带 default（true / "info"）—— backend/src/proxy/types.rs:317-336。
//     level 取值 error|warn|info|debug|trace（proxy/types.rs:324 注释）。
//   ── data 规划 A 类 settings 批（2026-12-25；注册状态已逐条 grep host/mod.rs）──
//   get_app_mode {appType} → AppModeView{mode:"direct"|"route"|"stack",
//     attached, routeProviderId?, directProviderId?}（host/mod.rs:858；args.rs:307
//     **键名是 appType**，与 providers 系列的 app 不同；结构 mode/controller.rs:2263-2270
//     camelCase）。上游消费点 RoutingSection.tsx:125-149：六个应用并发查询，非 direct
//     者进「正在使用路由的应用」列表。
//   get_codex_sessions_disk_usage → number(字节)（host/mod.rs:893 reg!）。读失败上游
//     catch(() => null) 静默（CodexAuthSettings.tsx:47-51）。
//   has_codex_unify_history_backup → bool（host/mod.rs:890 reg_sync!）。上游只在
//     「关闭统一历史」确认框弹出前探测一次，决定勾选是否出现（:71-81、:98）。
//   apply_claude_onboarding_skip / clear_claude_onboarding_skip → bool
//     （host/mod.rs:1576/:1581 reg_sync!，无参）。开=写 hasCompletedOnboarding=true，
//     关=删除该字段（上游 useSettings.ts:342-368 注释）。
//   apply_claude_plugin_config {official} → bool（host/mod.rs:1565；
//     settings.ts:192-197）。上游 useSettings.syncClaudePluginIfChanged:200-209：
//     **开→先查当前供应商、按其为 official 与否传 {official:isOfficial}；关→恒传
//     {official:true}**。
//   get_optimizer_config / get_rectifier_config / get_privacy_filter_config → 各自
//     Config 对象（host/mod.rs:957/:960/:963 reg!；结构 proxy/types.rs:162-252
//     serde camelCase + default）。**set_* 三条尚未注册**（commands/settings.rs:783/
//     799/815 有实现、host/mod.rs 零命中）⇒ 上游 set-on-change 语义在 QML 侧照实现，
//     mock 先行顶替写路径。
// fixture 只含本页面触碰的字段fixture 只含本页面触碰的字段 + 少量真实后端常见字段；其余字段 mock 里不存在，
// 页面按「原样保留」策略回传，不会丢。

var _mockReady = false;

var _lastAutoLaunch = null;          // set_auto_launch mock 的最后一次入参（冒烟用）

// restore_codex_unified_history 的场景开关（冒烟/手测用）：
//   "success"（默认）| "nothing" | "toggle_on" | "fail"
var _restoreMode = "success";
var _staleAckCount = 0;              // acknowledge_codex_stale_clients 调用次数

// 备份位置 fixture（id 对齐 settings.backupStorage.items.<id>.name 的词典键）
var _backupLocations = [
    {
        id: "database",
        path: "~/.cc-switch/backups/database",
        sizeBytes: 1572864,
        itemCount: 3,
        lastModified: "2026-12-20T08:00:00Z",
        deletable: false
    },
    {
        id: "codexHistoryUnifyRestore",
        path: "~/.cc-switch/backups/codex-history-unify-restore",
        sizeBytes: 512,
        itemCount: 1,
        deletable: true
    }
];
var _revealedBackupIds = [];         // reveal_backup_location 的入参记录（冒烟用）
var _revealAppLogCalls = 0;
var _deletedBackupIds = [];          // delete_backup_location 的入参记录（冒烟用）

// ── SQL 导入导出 mock 场景（冒烟/手测切换）──
// dialogMode: "pick"（返回一个路径）| "cancel"（返回 null）| "reject"（抛错）
// transferMode: "success" | "partial"（带 warning）| "false"（success=false）| "reject"
var _ieDialogMode = "pick";
var _ieTransferMode = "success";
var _ieLastFilePath = "";
var _ieTrayCalls = 0;
var _lastTrayMenuRequestedAt = 0;     // update_tray_menu 最近一次被调序号

// ── V1.3 E 批前置的场景开关（冒烟/手测切换）──
// dirMode: "ok"（正常返回当前值）| "cancel"（pick_directory 返 null）|
//          "reject"（宿主不支持/comdlg32 崩溃期形态）
// restartMode: "ok" | "reject"
var _appCfgDir = "C:\\Users\\demo\\.cc-switch";
var _appCfgDirSaved = "C:\\Users\\demo\\.cc-switch";
var _dirMode = "ok";
var _restartMode = "ok";
var _setDirCalls = [];                // set_app_config_dir_override 入参记录
var _pickDirTitles = [];              // pick_directory 的 title 入参记录
var _restartCalls = 0;

// ── 数据库备份 fixture 与场景开关 ──
var _dbBackups = [
    { filename: "db_backup_20261220_083000.db", sizeBytes: 2097152,
      createdAt: "2026-12-20T08:30:00Z" },
    { filename: "db_backup_20261221_091530_1.db", sizeBytes: 512,
      createdAt: "2026-12-21T09:15:30Z" }
];
var _dbMode = "ok";              // ok | reject
var _dbCreateSeq = 0;
var _renamedFrom = [];
var _deletedFiles = [];

// ── 全局代理 fixture ──
var _proxyUrl = "http://127.0.0.1:7890";
var _proxySetCalls = [];
var _proxyMode = "ok";            // ok | reject（get/scan/test 共用失败开关）
var _proxyGetCalls = 0;
var _scanCalls = 0;
var _testCalls = [];
var _pickCalls = [];              // pick_directory 的 defaultPath 入参记录
var _detectedProxies = [
    { url: "http://127.0.0.1:7890", proxyType: "http", port: 7890 },
    { url: "socks5://127.0.0.1:1080", proxyType: "socks5", port: 1080 }
];
var _restoreCalls = [];

// ── get_config_dir（各应用目录展示行）fixture ──
// 形状照 backend host/mod.rs:1655-1658：**返回 {path}**（与上游 settings.ts:126-131
// 裸 string 不同——host 侧有意包一层，QML 必须读 .path）。mode："ok"|"reject"。
var _configDirBase = "C:\\Users\\demo";
var _configDirMode = "ok";
var _configDirApps = [
    { app: "claude",         sub: ".claude" },
    // 上游 directoryApps.ts:26-31 / config.rs app_config_dir：claude-desktop 走
    // configLibrary 特例（AppData/Local/Claude-3p/configLibrary，非 .claude-desktop）
    { app: "claude-desktop", sub: ".config/Claude-3p/configLibrary" },
    { app: "codex",          sub: ".codex" },
    { app: "gemini",         sub: ".gemini" },
    { app: "grokbuild",      sub: ".grok" },
    { app: "opencode",       sub: ".config/opencode" },
    { app: "openclaw",       sub: ".openclaw" },
    { app: "hermes",         sub: ".hermes" },
    { app: "pi",             sub: ".pi-agent" },
    { app: "mcode",          sub: ".mcode" },
    { app: "kimi",           sub: ".kimi" },
    { app: "dsh",            sub: ".dsh" },
    { app: "agy",            sub: ".gemini/antigravity" },
    { app: "omp",            sub: ".omp" },
    { app: "copilot",        sub: ".copilot" },
    { app: "workbuddy",      sub: ".workbuddy" },
    { app: "codebuddy",      sub: ".codebuddy" },
    { app: "zcode",          sub: ".zcode" },
    { app: "qoder",          sub: ".qoder" }
];
var _configDirCalls = [];             // get_config_dir 入参记录（断言 {app}）
// 各应用目录**覆盖值** fixture：mock 里 get_config_dir 恒回默认路径，覆盖值单独记
// （形状对齐 settings 表 <app>ConfigDir 键；空串=未覆盖=显示默认）。
var _dirOverrides = {};               // { "claude": "", ... }

var _data = {
    showInTray: true,
    minimizeToTrayOnClose: true,
    launchOnStartup: false,
    silentStartup: false,
    enableLocalProxy: false,
    autoUpdateEnabled: false,
    checkToolUpdatesOnStartup: false,
    skillSyncMethod: "auto",       // "auto" | "symlink" | "copy"
    skillStorageLocation: "cc_switch", // "cc_switch" | "unified"
    language: "zh_CN",
    // ── data 规划 A 类批：三组开关的 settings 表字段（backend settings.rs:540/546/
    //    621 serde 键原样）──
    enableClaudePluginIntegration: false,   // :540
    skipClaudeOnboarding: false,            // :546
    unifyCodexSessionHistory: false,        // :621
    unifyCodexMigrateExisting: null         // :627 Option<bool>
};

// LogConfig fixture（与 LogConfig::default 一致：enabled=true / level="info"）
var _logConfig = { enabled: true, level: "info" };

// Codex 会话压缩 fixture（config.toml feature 键缺省 → false）
var _codexCompression = false;

// ── data 规划 A 类 settings 批 fixture ──
// RectifierConfig 默认值照 proxy/types.rs:162-183（四子开关 default_true）
var _rectifier = { enabled: true, requestThinkingSignature: true,
                  requestThinkingBudget: true, requestMediaFallback: true,
                  requestMediaHeuristic: true };
// OptimizerConfig 默认照 :217-237（enabled=false，两子开关 true）
var _optimizer = { enabled: false, thinkingOptimizer: true, cacheInjection: true };
// PrivacyFilterConfig 默认照 :245-252（两键均 false）
var _privacyFilter = { enabled: false, filterToolResults: false };
// "ok" | "reject"（三条 get/set 共用的失败开关）
var _cfgPanelMode = "ok";
// get_app_mode：六应用固定映射（mock 不做状态机；mode.names 词典齐备）
//   六应用清单照上游 appSpecs.ts:380-383 ROUTE_MODE_APP_IDS = localProxy 全部
//   （claude/codex/gemini/grokbuild/agy）∪ routeMode-only（claude-desktop），顺序同默认序。
var _appModes = {
    claude:           { mode: "route",  attached: true,
                        routeProviderId: "claude-official" },
    codex:            { mode: "stack",  attached: true,
                        routeProviderId: null, directProviderId: "codex-official" },
    gemini:           { mode: "direct", attached: false,
                        directProviderId: "gemini-official" },
    grokbuild:        { mode: "direct", attached: false,
                        directProviderId: "grokbuild-official" },
    agy:              { mode: "route",  attached: true,
                        routeProviderId: null },
    "claude-desktop": { mode: "direct", attached: false }
};
var _appModeCalls = [];               // get_app_mode 入参记录（断言键名 appType）
// Codex 会话目录占用（字节）与统一历史备份探测
var _codexDiskBytes = 1048576;        // 1 MB
var _hasUnifyBackup = true;
// apply_* 调用记录
var _applySkipCalls = [];             // "on" | "off"
var _pluginCalls = [];                // { official: bool }
var _liveSyncMode = "ok";             // ok | reject（sync_current_providers_live 的失败模拟）
var _liveSyncCalls = [];              // 该命令的入参记录（无参 ⇒ 恒 null）
var _getProvidersCalls = 0;

var _LOG_LEVELS = ["error", "warn", "info", "debug", "trace"];

// A 类散件三命令的 mock 行为开关（模块级；冒烟经工厂 setter 改）。
var _mockCfg = {};

function installMock(Api) {
    Api.registerMock("get_log_config", function () {
        return JSON.parse(JSON.stringify(_logConfig));
    });
    Api.registerMock("set_log_config", function (args) {
        var c = args && args.config;
        if (!c || typeof c !== "object")
            throw new Error("set_log_config 缺少 config");
        if (typeof c.enabled !== "boolean")
            throw new Error("set_log_config config.enabled 需为布尔");
        if (_LOG_LEVELS.indexOf(c.level) < 0)
            throw new Error("set_log_config config.level 非法：" + c.level);
        _logConfig = { enabled: c.enabled, level: c.level };
        return true;
    });
    Api.registerMock("get_codex_session_compression", function () {
        return _codexCompression;
    });
    Api.registerMock("set_codex_session_compression", function (args) {
        if (!args || typeof args.enabled !== "boolean")
            throw new Error("set_codex_session_compression 缺少 enabled 布尔");
        // 幂等写并返回写入后的实际状态（镜像 service set_enabled 返回值语义）。
        _codexCompression = args.enabled;
        return _codexCompression;
    });
    Api.registerMock("set_auto_launch", function (args) {
        if (!args || typeof args.enabled !== "boolean")
            throw new Error("set_auto_launch 缺少 enabled 布尔");
        // OS 副作用 mock：记录最后一次意图供冒烟断言，恒返 true（同后端）。
        _lastAutoLaunch = args.enabled;
        return true;
    });
    Api.registerMock("acknowledge_codex_stale_clients", function () {
        _staleAckCount += 1;         // 计数供冒烟断言「只有 unverified 才发」
        return null;                 // 后端 Result<(), String> → void
    });
    Api.registerMock("restore_codex_unified_history", function () {
        // 三分支镜像后端语义：有账本→计数；无账本/开关被重开→skippedReason；
        // 失败→抛错（页面走 catch，不改任何状态）。
        if (_restoreMode === "nothing")
            return { restoredJsonlFiles: 0, restoredStateRows: 0,
                     skippedReason: "no_backup_ledger" };
        if (_restoreMode === "toggle_on")
            return { restoredJsonlFiles: 0, restoredStateRows: 0,
                     skippedReason: "unify_toggle_on" };
        if (_restoreMode === "fail")
            throw new Error("还原失败（mock）");
        return { restoredJsonlFiles: 4, restoredStateRows: 12 };
    });
    Api.registerMock("list_backup_locations", function () {
        return JSON.parse(JSON.stringify(_backupLocations));
    });
    Api.registerMock("reveal_backup_location", function (args) {
        var id = args && args.id;
        if (typeof id !== "string" || id === "")
            throw new Error("reveal_backup_location 缺少 id");
        var known = _backupLocations.some(function (l) { return l.id === id; });
        if (!known) throw new Error("reveal_backup_location：未知类别 " + id);
        _revealedBackupIds.push(id);
        return true;                  // 上游 commands/import_export.rs:240 返回 bool
    });
    Api.registerMock("delete_backup_location", function (args) {
        var id = args && args.id;
        if (typeof id !== "string" || id === "")
            throw new Error("delete_backup_location 缺少 id");
        var at = -1;
        for (var i = 0; i < _backupLocations.length; ++i)
            if (_backupLocations[i].id === id) { at = i; break; }
        if (at < 0) throw new Error("delete_backup_location：未知类别 " + id);
        // 镜像后端语义：返回**释放的字节数**（u64），并把该类别移出列表。
        var freed = _backupLocations[at].sizeBytes || 0;
        _backupLocations.splice(at, 1);
        _deletedBackupIds.push(id);
        return freed;
    });
    Api.registerMock("reveal_app_log_file", function () {
        _revealAppLogCalls += 1;
        return true;
    });
    // ── V1.3 A 批五命令 mock ──
    Api.registerMock("open_file_dialog", function () {
        if (_ieDialogMode === "reject") throw new Error("对话框不可用（mock）");
        if (_ieDialogMode === "cancel") return null;      // 用户取消
        return "C:\\Users\\demo\\Downloads\\cc-switch-export-20261224_201601.sql";
    });
    Api.registerMock("save_file_dialog", function (args) {
        var name = args && args.defaultName;
        if (typeof name !== "string" || name === "")
            throw new Error("save_file_dialog 缺少 defaultName");
        if (_ieDialogMode === "reject") throw new Error("对话框不可用（mock）");
        if (_ieDialogMode === "cancel") return null;
        // 镜像上游 set_file_name 语义：以传入默认名为基础落到下载目录。
        _ieLastFilePath = "C:\\Users\\demo\\Downloads\\" + name;
        return _ieLastFilePath;
    });
    Api.registerMock("import_config_from_file", function (args) {
        var path = args && args.filePath;
        if (typeof path !== "string" || path === "")
            throw new Error("import_config_from_file 缺少 filePath");
        if (_ieTransferMode === "reject")
            throw new Error("导入配置失败: 磁盘读取错误（mock）");
        if (_ieTransferMode === "false")
            return { success: false, message: "", backupId: undefined };
        if (_ieTransferMode === "partial")
            return { success: true, message: "", backupId: "bk_20261224_x",
                     warning: "同步到当前供应商失败：provider 表缺少外键目标行" };
        return { success: true, message: "", backupId: "bk_20261224_ok" };
    });
    Api.registerMock("export_config_to_file", function (args) {
        var path = args && args.filePath;
        if (typeof path !== "string" || path === "")
            throw new Error("export_config_to_file 缺少 filePath");
        if (_ieTransferMode === "reject")
            throw new Error("导出配置失败: 目标不可写（mock）");
        if (_ieTransferMode === "false")
            return { success: false, message: "目标磁盘已满", filePath: path };
        return { success: true, message: "SQL exported successfully", filePath: path };
    });
    Api.registerMock("update_tray_menu", function () {
        _ieTrayCalls += 1;
        // 镜像 backend headless 新语义：改发 B4 事件（payload 空对象）、恒返 true。
        // 事件投递本身由 api.js 的 _dispatchEvent 承担；此处只记录"已请求刷新"，
        // 订阅方是 qml/tray/TrayPanel.qml（tray-refresh-requested）。
        _lastTrayMenuRequestedAt = _ieTrayCalls;
        return true;
    });
    // ── V1.3 E 批前置四命令 mock ──
    Api.registerMock("get_app_config_dir_override", function () {
        if (_dirMode === "reject") throw new Error("宿主不支持：config_dir");
        return _appCfgDir === "" ? null : _appCfgDir;
    });
    Api.registerMock("set_app_config_dir_override", function (args) {
        // path 允许 null（= 恢复默认），故只校验"键存在且为字符串或 null"。
        if (!args || !("path" in args))
            throw new Error("set_app_config_dir_override 缺少 path 键");
        var path = args.path;
        if (path !== null && typeof path !== "string")
            throw new Error("set_app_config_dir_override path 需为字符串或 null");
        _setDirCalls.push(path);
        _appCfgDirSaved = (path === null) ? "" : String(path).trim();
        _appCfgDir = _appCfgDirSaved;
        return true;
    });
    // 形状已同步为上游：入参 defaultPath、返回**裸 string|null**。
    Api.registerMock("pick_directory", function (args) {
        _pickDirTitles.push((args && args.defaultPath !== undefined)
                            ? args.defaultPath : "<none>");
        if (_dirMode === "reject") throw new Error("宿主不支持：pick_directory");
        if (_dirMode === "cancel") return null;                 // 用户取消
        return "C:\\Users\\demo\\picked-dir";
    });
    Api.registerMock("restart_app", function () {
        _restartCalls += 1;
        if (_restartMode === "reject") throw new Error("宿主不支持：restart_app");
        return true;                     // fire-and-forget：仅表示"已提交"
    });
    // ── 数据库备份四命令 mock ──
    Api.registerMock("list_db_backups", function () {
        if (_dbMode === "reject") throw new Error("列表读取失败（mock）");
        return JSON.parse(JSON.stringify(_dbBackups));
    });
    Api.registerMock("create_db_backup", function () {
        if (_dbMode === "reject") throw new Error("磁盘只读（mock）");
        _dbCreateSeq += 1;
        var d = new Date();
        function pad(n) { return (n < 10 ? "0" : "") + n; }
        var name = "db_backup_" + d.getFullYear() + pad(d.getMonth() + 1)
                 + pad(d.getDate()) + "_" + pad(d.getHours()) + pad(d.getMinutes())
                 + pad(d.getSeconds()) + ".db";
        _dbBackups.push({ filename: name, sizeBytes: 1024,
                          createdAt: d.toISOString() });
        return name;
    });
    Api.registerMock("rename_db_backup", function (args) {
        if (!args || typeof args.oldFilename !== "string" || !args.oldFilename)
            throw new Error("rename_db_backup 缺少 oldFilename");
        if (typeof args.newName !== "string" || args.newName.trim() === "")
            throw new Error("rename_db_backup newName 为空");
        if (_dbMode === "reject") throw new Error("重命名失败（mock）");
        _renamedFrom.push(args.oldFilename);
        for (var i = 0; i < _dbBackups.length; ++i)
            if (_dbBackups[i].filename === args.oldFilename) {
                _dbBackups[i].filename = args.newName.trim() + ".db";
                break;
            }
        return args.newName.trim() + ".db";
    });
    Api.registerMock("delete_db_backup", function (args) {
        var fn = args && args.filename;
        if (typeof fn !== "string" || fn === "")
            throw new Error("delete_db_backup 缺少 filename");
        if (_dbMode === "reject") throw new Error("删除失败（mock）");
        for (var i = 0; i < _dbBackups.length; ++i)
            if (_dbBackups[i].filename === fn) { _dbBackups.splice(i, 1); break; }
        _deletedFiles.push(fn);
        return null;
    });

    // ── 全局代理（get 未注册 ⇒ 首屏读取必失败，与真实后端一致）──
    Api.registerMock("set_global_proxy_url", function (args) {
        if (!args || typeof args.url !== "string")
            throw new Error("set_global_proxy_url 缺少 url 字符串");
        _proxyUrl = String(args.url).trim();
        _proxySetCalls.push(_proxyUrl);
        return true;
    });
    // ── 数据库备份恢复 ──
    Api.registerMock("restore_db_backup", function (args) {
        var fn = args && args.filename;
        if (typeof fn !== "string" || fn === "")
            throw new Error("restore_db_backup 缺少 filename");
        if (_dbMode === "reject") throw new Error("恢复失败（mock）");
        _restoreCalls.push(fn);
        // 有既有备份时带 warning（模拟后置同步告警），否则干净成功。
        var withWarning = _dbBackups.length > 1;
        return { backupId: "safety_" + Date.now(),
                 warning: withWarning ? "部分供应商同步失败" : null };
    });

    // ── 全局代理读取 / 扫描 / 测试 ──
    Api.registerMock("get_global_proxy_url", function () {
        _proxyGetCalls += 1;
        if (_proxyMode === "reject") throw new Error("宿主不支持：get_global_proxy_url");
        return _proxyUrl === "" ? null : _proxyUrl;
    });
    Api.registerMock("scan_local_proxies", function () {
        _scanCalls += 1;
        if (_proxyMode === "reject") throw new Error("扫描超时（mock）");
        return JSON.parse(JSON.stringify(_detectedProxies));
    });
    Api.registerMock("test_proxy_url", function (args) {
        var url = args && args.url;
        if (typeof url !== "string" || url === "")
            throw new Error("test_proxy_url 缺少 url");
        _testCalls.push(url);
        if (_proxyMode === "timeout")
            return { success: false, latencyMs: 0, error: "连接超时" };
        if (_proxyMode === "reject") throw new Error("测试异常（mock）");
        return { success: true, latencyMs: 42, error: null };
    });
    // ── data 规划 A 类 settings 批 mock（契约出处见文件头注释）──
    Api.registerMock("get_app_mode", function (args) {
        var app = args && args.appType !== undefined ? args.appType : null;
        _appModeCalls.push(app);
        if (typeof app !== "string")
            throw new Error("get_app_mode 缺少 appType（注意不是 app）");
        if (_cfgPanelMode === "reject")
            throw new Error("读取应用模式失败（mock）");
        var view = _appModes[app];
        if (!view)
            return { mode: "direct", attached: false };
        return JSON.parse(JSON.stringify(view));
    });
    Api.registerMock("get_codex_sessions_disk_usage", function () {
        if (_cfgPanelMode === "reject")
            throw new Error("目录读取失败（mock）");
        return _codexDiskBytes;
    });
    Api.registerMock("has_codex_unify_history_backup", function () {
        return _hasUnifyBackup;
    });
    Api.registerMock("apply_claude_onboarding_skip", function () {
        _applySkipCalls.push("on");
        if (_cfgPanelMode === "reject")
            throw new Error("写入 hasCompletedOnboarding 失败（mock）");
        return true;
    });
    Api.registerMock("clear_claude_onboarding_skip", function () {
        _applySkipCalls.push("off");
        if (_cfgPanelMode === "reject")
            throw new Error("删除 hasCompletedOnboarding 失败（mock）");
        return true;
    });
    Api.registerMock("apply_claude_plugin_config", function (args) {
        if (!args || typeof args.official !== "boolean")
            throw new Error("apply_claude_plugin_config 缺少 official 布尔");
        _pluginCalls.push({ official: args.official });
        if (_cfgPanelMode === "reject")
            throw new Error("应用插件配置失败（mock）");
        return true;
    });
    // get_current_provider/get_providers 的**只读依赖**：syncClaudePluginIfChanged
    // 开路径先取当前供应商 **id 字符串**（providers.ts:112-114 → string），再取
    // 全量映射按 id 判 category（上游 useSettings.ts:201-207 逐行照抄）。真实
    // backend 下这两条本就注册；mock 侧为设置页冒烟自带最小形状。providers 页
    // 自己的 mock.js 同名注册以后写者为准——两边语义一致（id→Provider 映射），
    // 不冲突。
    Api.registerMock("get_current_provider", function (args) {
        var app = args && args.app;
        if (typeof app !== "string" || app === "")
            throw new Error("get_current_provider 缺少 app");
        if (app !== "claude") return null;
        return "claude-official";        // string|null（本 mock claude 恒有值）
    });
    Api.registerMock("get_providers", function (args) {
        var app = args && args.app;
        if (typeof app !== "string" || app === "")
            throw new Error("get_providers 缺少 app");
        if (app !== "claude") return {};
        _getProvidersCalls += 1;
        return {
            "claude-official": { id: "claude-official",
                                 name: "Claude Official",
                                 category: "official" },
            "claude-custom": { id: "claude-custom",
                               name: "Claude Custom",
                               category: "custom" }
        };
    });
    Api.registerMock("get_rectifier_config", function () {
        if (_cfgPanelMode === "reject")
            throw new Error("读取整流器配置失败（mock）");
        return JSON.parse(JSON.stringify(_rectifier));
    });
    Api.registerMock("set_rectifier_config", function (args) {
        var c = args && args.config;
        if (!c || typeof c !== "object")
            throw new Error("set_rectifier_config 缺少 config");
        if (_cfgPanelMode === "reject")
            throw new Error("保存整流器配置失败（mock）");
        _rectifier = { enabled: !!c.enabled,
                       requestThinkingSignature: !!c.requestThinkingSignature,
                       requestThinkingBudget: !!c.requestThinkingBudget,
                       requestMediaFallback: !!c.requestMediaFallback,
                       requestMediaHeuristic: !!c.requestMediaHeuristic };
        return true;
    });
    Api.registerMock("get_optimizer_config", function () {
        if (_cfgPanelMode === "reject")
            throw new Error("读取优化器配置失败（mock）");
        return JSON.parse(JSON.stringify(_optimizer));
    });
    Api.registerMock("set_optimizer_config", function (args) {
        var c = args && args.config;
        if (!c || typeof c !== "object")
            throw new Error("set_optimizer_config 缺少 config");
        if (_cfgPanelMode === "reject")
            throw new Error("保存优化器配置失败（mock）");
        _optimizer = { enabled: !!c.enabled,
                       thinkingOptimizer: !!c.thinkingOptimizer,
                       cacheInjection: !!c.cacheInjection };
        return true;
    });
    Api.registerMock("get_privacy_filter_config", function () {
        if (_cfgPanelMode === "reject")
            throw new Error("读取隐私过滤配置失败（mock）");
        return JSON.parse(JSON.stringify(_privacyFilter));
    });
    Api.registerMock("set_privacy_filter_config", function (args) {
        var c = args && args.config;
        if (!c || typeof c !== "object")
            throw new Error("set_privacy_filter_config 缺少 config");
        if (_cfgPanelMode === "reject")
            throw new Error("保存隐私过滤配置失败（mock）");
        _privacyFilter = { enabled: !!c.enabled,
                           filterToolResults: !!c.filterToolResults };
        return true;
    });

    // get_config_dir：逐应用目录展示行。**注意本 mock 与真实 backend 的形状差**：
    // host/mod.rs:1655-1658 是无参回调、返回 {path:<数据目录>}；上游是 {app,...} →
    // 裸 string。QML 侧统一读 `r.path ?? r` 兼容两形（README 记档）。入参校验按上游。
    Api.registerMock("get_config_dir", function (args) {
        var app = args && args.app;
        if (typeof app !== "string" || app === "")
            throw new Error("get_config_dir 缺少 app");
        if (_configDirMode === "reject")
            throw new Error("读取配置目录失败（mock）：" + app);
        _configDirCalls.push(app);
        var ov = _dirOverrides[app];
        if (ov) return { path: ov };
        var hit = null;
        for (var i = 0; i < _configDirApps.length; ++i)
            if (_configDirApps[i].app === app) { hit = _configDirApps[i]; break; }
        var sub = hit ? hit.sub : "." + app;
        return { path: _configDirBase + "/" + sub };
    });

    Api.registerMock("get_settings", function () {
        // 返回副本，防止页面误改 fixture 原件。
        return JSON.parse(JSON.stringify(_data));
    });
    Api.registerMock("save_settings", function (args) {
        var incoming = (args && args.settings) ? args.settings : null;
        if (!incoming || typeof incoming !== "object")
            throw new Error("save_settings 缺少 settings 对象");
        // 合并语义与真实后端一致：调用方给全量对象，这里整体替换。
        _data = JSON.parse(JSON.stringify(incoming));
        return true;
    });

    // sync_current_providers_live（host/mod.rs:900；无参、无返回值语义）。
    // 记录调用次数与入参形态，供冒烟断言「插件路径 / 目录变更路径各调了几次」。
    // cfgMode="rejectLiveSync" 时抛错，用于验失败分支（warn vs toast 的差异）。
    Api.registerMock("sync_current_providers_live", function (args) {
        _liveSyncCalls.push(args === undefined ? null : args);
        if (_liveSyncMode === "reject")
            throw new Error("mock: sync_current_providers_live rejected");
        return true;
    });

    // ---- A 类散件三命令（2026-12-26；返回形状照 backend serde 实源）----
    // is_portable_mode → 裸 bool（misc.rs is_portable）。mockCfg.portable 可控。
    Api.registerMock("is_portable_mode", function () {
        return _mockCfg.portable === true;
    });
    // get_auto_update_status → AutoUpdateStatus camelCase
    // （backend/src/app_update.rs:44-58：supported/enabled/downloading/ready/routingInUse）。
    Api.registerMock("get_auto_update_status", function () {
        return {
            supported: _mockCfg.autoUpdateSupported !== false,
            enabled: !!(_data && _data.autoUpdateEnabled),
            downloading: _mockCfg.autoUpdateDownloading === true,
            ready: _mockCfg.readyUpdate || null,
            routingInUse: _mockCfg.routingInUse === true
        };
    });
    // get_agy_admin_gateway_path → 裸 string|null（config.rs admin_gateway_path）。
    Api.registerMock("get_agy_admin_gateway_path", function () {
        return typeof _mockCfg.agyGatewayPath === "string" ? _mockCfg.agyGatewayPath : null;
    });
}

// 页面加载时调用一次（幂等）。真实 backend 存在时注册的 handler 闲置不影响真调用。
function ensureRegistered(Api) {
    if (_mockReady) return;
    _mockReady = true;
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}