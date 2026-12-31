//! QML → 后端参数映射。
//!
//! 键名规则复刻 Tauri v2 `#[tauri::command]`（依据：本机 registry
//! `tauri-macros-*/src/command/wrapper.rs` 的 `arg_key()`——命令 payload 顶层键取
//! Rust 形参经 heck `to_lower_camel_case()`，默认 `ArgumentCase::Camel`），且与上游
//! React API 原文一致（`src/lib/api/providers.ts` 等）。顶层参数用 serde
//! `rename_all = "camelCase"` 双向等价映射：`add_to_live ↔ addToLive`、
//! `original_id ↔ originalId`、`provider_id ↔ providerId`、
//! `workbuddy_edition ↔ workbuddyEdition`。上游形参本来就是小写单词
//! （`app`、`id`、`provider`、`settings`、`updates`、`category`、`meta`）时两侧一致。

use serde::Deserialize;
use serde_json::Value;

/// `{ app: appId }` —— get_providers / get_current_provider /
/// import_default_config / get_unreadable_providers 等（providers.ts:109 起）。
#[derive(Debug, Deserialize)]
pub struct GetProvidersArgs {
    pub app: String,
}

/// `{ id, app: appId }` —— delete_provider / switch_provider /
/// add_provider_to_live_config / remove_provider_from_live_config
/// （providers.ts:165/175/183/187）。
#[derive(Debug, Deserialize)]
pub struct IdArgs {
    pub id: String,
    pub app: String,
}

/// `{ provider, app: appId, addToLive?, editorSave? }`（providers.ts:122）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddProviderArgs {
    pub provider: crate::provider::Provider,
    pub app: String,
    pub add_to_live: Option<bool>,
    pub editor_save: Option<crate::services::provider::EditorSave>,
}

/// `{ provider, app, originalId?, editorSave? }`（providers.ts:135 update）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProviderArgs {
    pub provider: crate::provider::Provider,
    pub app: String,
    pub original_id: Option<String>,
    pub editor_save: Option<crate::services::provider::EditorSave>,
}

/// `{ updates, app: appId }`（providers.ts:222）。`ProviderSortUpdate` 自带
/// `sortIndex` rename，原样反序列化。
#[derive(Debug, Deserialize)]
pub struct SortOrderArgs {
    pub updates: Vec<crate::services::ProviderSortUpdate>,
    pub app: String,
}

/// `{ app, settingsConfig, category?, providerId?, meta? }`（providers.ts:155）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorViewArgs {
    pub app: String,
    pub settings_config: Value,
    pub category: Option<String>,
    pub provider_id: Option<String>,
    pub meta: Option<crate::provider::ProviderMeta>,
}

/// `{ app: appId, workbuddyEdition? }`（settings.ts:141）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetConfigStatusArgs {
    pub app: String,
    pub workbuddy_edition: Option<crate::settings::WorkBuddyEdition>,
}

/// `{ settings }`（settings.ts:63）。
#[derive(Debug, Deserialize)]
pub struct SaveSettingsArgs {
    pub settings: crate::settings::AppSettings,
}

/// `{ x, y, width, height }`（本项目自有，非上游 Tauri 命令）。宿主窗口装配后
/// 恢复几何前读取（参数忽略）、Qt 循环退出后写入。
#[derive(Debug, Deserialize)]
pub struct SaveWindowGeometryArgs {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

// ============================================================================
// Phase 3B：MCP / Prompts / Usage（键名逐条对照上游 api 原文）
// ============================================================================

/// `invoke("upsert_mcp_server", { server })`（mcp.ts:62）。
#[derive(Debug, Deserialize)]
pub struct UpsertMcpServerArgs {
    pub server: crate::app_config::McpServer,
}

/// `invoke("delete_mcp_server", { id })`（mcp.ts:69）。
#[derive(Debug, Deserialize)]
pub struct DeleteMcpServerArgs {
    pub id: String,
}

/// `invoke("toggle_mcp_app", { serverId, app, enabled })`（mcp.ts:80）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleMcpAppArgs {
    pub server_id: String,
    pub app: String,
    pub enabled: bool,
}

/// `invoke("import_mcp_from_apps", ids ? { ids } : undefined)`（mcp.ts:88）。
/// 不传参时 QML 侧发 `{}`，ids 缺省即导入全部。
#[derive(Debug, Deserialize, Default)]
pub struct ImportMcpFromAppsArgs {
    pub ids: Option<Vec<String>>,
}

/// `invoke("resync_mcp_to_apps", { apps: apps ?? null })`（mcp.ts:96）。
#[derive(Debug, Deserialize, Default)]
pub struct ResyncMcpToAppsArgs {
    pub apps: Option<Vec<String>>,
}

/// `invoke("upsert_prompt", { app, id, prompt })`（prompts.ts:40）。
#[derive(Debug, Deserialize)]
pub struct UpsertPromptArgs {
    pub app: String,
    pub id: String,
    pub prompt: crate::prompt::Prompt,
}

/// `{ app, id }` —— delete_prompt / enable_prompt（prompts.ts:44/48）。
#[derive(Debug, Deserialize)]
pub struct PromptIdArgs {
    pub app: String,
    pub id: String,
}

/// `invoke("get_usage_summary", { startDate, endDate, appType, providerName, model })`
/// （usage.ts:59；全部可空）。get_usage_trends 同款键（usage.ts:96），复用本类型。
#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageQueryArgs {
    pub start_date: Option<i64>,
    pub end_date: Option<i64>,
    pub app_type: Option<String>,
    pub provider_name: Option<String>,
    pub model: Option<String>,
}

/// `invoke("get_usage_summary_by_app", { startDate, endDate, providerName, model })`
/// （usage.ts:81）。
#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageByAppArgs {
    pub start_date: Option<i64>,
    pub end_date: Option<i64>,
    pub provider_name: Option<String>,
    pub model: Option<String>,
}

/// `invoke("get_session_usage_summary", { appType, sessionId })`（usage.ts:71）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUsageArgs {
    pub app_type: String,
    pub session_id: String,
}

// ============================================================================
// Phase 3C：Skills / Sessions / Plugins（键名对照上游 api 原文）
// ============================================================================

/// `invoke("toggle_skill_app", { id, app, enabled })`（skills.ts:253）。
#[derive(Debug, Deserialize)]
pub struct ToggleSkillAppArgs {
    pub id: String,
    pub app: String,
    pub enabled: bool,
}

/// `invoke("remove_skill_repo", { owner, name })`（skills.ts:344）与
/// `invoke("discover_repo_skills", { owner, name })`（skills.ts:281）**键名完全相同**，
/// 故两命令复用本类型。
#[derive(Debug, Deserialize)]
pub struct SkillRepoArgs {
    pub owner: String,
    pub name: String,
}

/// `invoke("search_session_content", { query, providerIds, requestId })`
/// （sessions.ts:65-68；providerIds/requestId 可空）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchArgs {
    pub query: String,
    pub provider_ids: Option<Vec<String>>,
    pub limit: Option<usize>,
    pub request_id: Option<String>,
}

/// `invoke("cancel_session_content_search", { requestId })`（sessions.ts:60）。
#[derive(Debug, Deserialize)]
pub struct CancelSessionSearchArgs {
    #[serde(rename = "requestId")]
    pub request_id: String,
}

/// `{ providerId, sourcePath }` —— get_session_messages（sessions.ts:87）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMessagesArgs {
    pub provider_id: String,
    pub source_path: String,
}

/// `{ providerId, sessionId, sourcePath }` —— delete_session（sessions.ts:147）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSessionArgs {
    pub provider_id: String,
    pub session_id: String,
    pub source_path: String,
}

/// `{ items }` —— delete_sessions（sessions.ts:157）。DeleteSessionRequest 自带 camelCase rename。
#[derive(Debug, Deserialize)]
pub struct DeleteSessionsArgs {
    pub items: Vec<crate::session_manager::DeleteSessionRequest>,
}

/// plugins 列表类：`invoke("list_installed_plugins", { app })` 等（plugins.ts:160-165）。
/// `refresh_plugin_marketplaces` 同款键（plugins.ts:179），复用本类型。
#[derive(Debug, Deserialize)]
pub struct PluginAppArgs {
    pub app: String,
}

/// `invoke("tray_panel_action", { id })`（上游 src/tray-panel/api.ts:157）。
#[derive(Debug, Deserialize)]
pub struct TrayPanelActionArgs {
    pub id: String,
}

/// `invoke("open_skill_dir", { directory })`（skills.ts:318）。
#[derive(Debug, Deserialize)]
pub struct OpenSkillDirArgs {
    pub directory: String,
}

// ============================================================================
// Phase 5：Auth 登录流程 + MCP 扫描 + Skill 统一安装（键名对照上游原文）
// ============================================================================

/// `invoke("auth_start_login", { authProvider, githubDomain, targetAccountId,
/// loginMethod? })`（auth.ts:76-81；前三项显式传 null，loginMethod 可缺省）。
#[derive(Debug, Deserialize)]
pub struct AuthStartLoginArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
    #[serde(rename = "githubDomain", default)]
    pub github_domain: Option<String>,
    #[serde(rename = "targetAccountId", default)]
    pub target_account_id: Option<String>,
    #[serde(rename = "loginMethod", default)]
    pub login_method: Option<String>,
}

/// `invoke("auth_poll_for_account", { authProvider, deviceCode, githubDomain })`
/// （auth.ts:90-94）。
#[derive(Debug, Deserialize)]
pub struct AuthPollArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
    #[serde(rename = "deviceCode")]
    pub device_code: String,
    #[serde(rename = "githubDomain", default)]
    pub github_domain: Option<String>,
}

/// `invoke("auth_cancel_login", { authProvider, deviceCode })`（auth.ts:102-105）。
#[derive(Debug, Deserialize)]
pub struct AuthCancelLoginArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
    #[serde(rename = "deviceCode")]
    pub device_code: String,
}

/// `invoke("search_session_content", ...)` 之外的 MCP 扫描无参命令不需要类型。

/// `invoke("install_skill_unified", { skill, currentApp })`（skills.ts:235）。
#[derive(Debug, Deserialize)]
pub struct InstallSkillUnifiedArgs {
    pub skill: crate::services::skill::DiscoverableSkill,
    #[serde(rename = "currentApp")]
    pub current_app: String,
}

// ============================================================================
// A-1 P0：启动期/设置相关只读与轻写命令（键名对照上游 settings.ts / proxy.ts）
// ============================================================================

/// `invoke("get_app_mode", { appType })`（proxy.ts:74；注意这条**是** appType，
/// 与 providers 系列的 `app` 不同——逐命令按 React 原文取值）。
/// 漏 rename_all 会让 `{appType}` 解析成 missing field app_type（selftest 抓到的真实 bug）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAppModeArgs {
    pub app_type: String,
}

/// `invoke("set_codex_session_compression", { enabled })`（settings.ts）。
#[derive(Debug, Deserialize)]
pub struct SetCodexCompressionArgs {
    pub enabled: bool,
}

/// `invoke("set_auto_launch", { enabled })`（settings.ts）。
#[derive(Debug, Deserialize)]
pub struct SetAutoLaunchArgs {
    pub enabled: bool,
}

/// `invoke("set_log_config", { config })`（settings.ts；LogConfig 自带 camelCase rename）。
#[derive(Debug, Deserialize)]
pub struct SetLogConfigArgs {
    pub config: crate::proxy::types::LogConfig,
}

// ---- 第二十二批：rectifier/optimizer/privacy-filter 三条 set（键名 {config} 照 settings.ts）----
/// 三个 Config 结构体均自带 `rename_all = "camelCase"`（proxy/types.rs），外层无需 rename。
#[derive(Debug, Deserialize)]
pub struct SetRectifierConfigArgs {
    pub config: crate::proxy::types::RectifierConfig,
}

#[derive(Debug, Deserialize)]
pub struct SetOptimizerConfigArgs {
    pub config: crate::proxy::types::OptimizerConfig,
}

#[derive(Debug, Deserialize)]
pub struct SetPrivacyFilterConfigArgs {
    pub config: crate::proxy::types::PrivacyFilterConfig,
}

/// `invoke("set_app_config_dir_override", { path })`（settings.ts:189；path 可空字符串/ null）。
#[derive(Debug, Deserialize, Default)]
pub struct SetAppConfigDirOverrideArgs {
    pub path: Option<String>,
}

// ============================================================================
// P1a：各 CLI 账号页只读命令（键名逐条对照上游 api 原文）
// ============================================================================

/// `invoke("is_desktop_app_installed", { app, workbuddyEdition })`（settings.ts:149）。
/// `app` 只接受 workbuddy/zcode（其他值原命令即报错，照抄语义）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IsDesktopAppInstalledArgs {
    pub app: String,
    pub workbuddy_edition: Option<crate::settings::WorkBuddyEdition>,
}

/// `invoke("dsh_account_status", { remote })`（dsh.ts:51）。
#[derive(Debug, Deserialize, Default)]
pub struct DshAccountStatusArgs {
    #[serde(default)]
    pub remote: bool,
}

// ============================================================================
// A-1 第二批：配置/状态只读视图（键名逐条对照上游 api 原文）
// ============================================================================

/// `invoke("get_hermes_memory", { kind })`（hermes.ts:41）。MemoryKind 自带 lowercase rename。
#[derive(Debug, Deserialize)]
pub struct GetHermesMemoryArgs {
    pub kind: crate::hermes_config::MemoryKind,
}

/// `{ app, id }` —— install_plugin / uninstall_plugin（plugins.ts:167/169）。
#[derive(Debug, Deserialize)]
pub struct PluginIdArgs {
    pub app: String,
    pub id: String,
}

/// `invoke("set_plugin_enabled", { app, id, enabled })`（plugins.ts:171）。
#[derive(Debug, Deserialize)]
pub struct PluginEnabledArgs {
    pub app: String,
    pub id: String,
    pub enabled: bool,
}

/// `{ app, source }` —— add_plugin_marketplace（plugins.ts:175；README「剩余缺口」节指认）。
#[derive(Deserialize)]
pub struct PluginMarketplaceSourceArgs {
    pub app: String,
    pub source: String,
}

/// `{ app, name }` —— remove_plugin_marketplace（plugins.ts:177）。
#[derive(Deserialize)]
pub struct PluginMarketplaceNameArgs {
    pub app: String,
    pub name: String,
}

// ============================================================================
// A-1 第三批：OMO / OpenClaw / 工作区文件只读（键名逐条对照上游 api 原文）
// ============================================================================

/// `{ filename }` —— read_workspace_file / read_daily_memory_file（workspace.ts:22/34）。
#[derive(Debug, Deserialize)]
pub struct WorkspaceFileArgs {
    pub filename: String,
}

/// `{ query }` —— search_daily_memory_files（workspace.ts:48）。
#[derive(Debug, Deserialize)]
pub struct SearchDailyMemoryArgs {
    pub query: String,
}

/// `{ providerId }` —— get_openclaw_live_provider（openclaw.ts:119）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderIdArgs {
    pub provider_id: String,
}

// ============================================================================
// A-1 第四批：OpenClaw 配置 / Pi 提示词 / 备份与令牌只读（键名对照上游原文）
// ============================================================================

/// `invoke("get_pi_prompt_file", { kind })`（prompts.ts:68）。
/// PiPromptFileKind 自带 snake_case rename（`system_override`/`system_append`），
/// 与该枚举的 TS 联合类型字面量一致，不叠加 camelCase。
#[derive(Debug, Deserialize)]
pub struct GetPiPromptFileArgs {
    pub kind: crate::services::pi_prompt_files::PiPromptFileKind,
}

/// `invoke("search_skills_sh", { query, limit, offset })`（skills.ts:327）。
#[derive(Debug, Deserialize)]
pub struct SearchSkillsShArgs {
    pub query: String,
    pub limit: usize,
    pub offset: usize,
}

/// `invoke("get_desktop_app_status", { app, forceRefresh })`（desktopApp.ts:18）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppStatusArgs {
    pub app: String,
    #[serde(default)]
    pub force_refresh: Option<bool>,
}

/// `invoke("restart_desktop_app", { app })`（desktopApp.ts；与 status 同族键名）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppRestartArgs {
    pub app: String,
}

/// `invoke("get_pricing_model_source", { appType })`（proxy.ts:168）。
#[derive(Debug, Deserialize)]
pub struct PricingModelSourceArgs {
    pub app_type: String,
}

// ============================================================================
// Phase 3D：Auth 授权中心（键名对照上游 src/lib/api/auth.ts 原文）
// ============================================================================

/// `invoke("auth_get_status", { authProvider })`（auth.ts:107-109）——单数命令名
/// auth_get_status 配复数语义的 provider 字段；Tauri payload 键取形参原名的
/// lowerCamelCase，此处即 `authProvider`。
#[derive(Debug, Deserialize)]
pub struct AuthProviderArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
}

/// `invoke("auth_remove_account", { authProvider, accountId })`（auth.ts:124-127）。
#[derive(Debug, Deserialize)]
pub struct AuthRemoveAccountArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
    #[serde(rename = "accountId")]
    pub account_id: String,
}

/// `invoke("auth_set_default_account", { authProvider, accountId })`（auth.ts:134-137）。
#[derive(Debug, Deserialize)]
pub struct AuthSetDefaultArgs {
    #[serde(rename = "authProvider")]
    pub auth_provider: String,
    #[serde(rename = "accountId")]
    pub account_id: String,
}

// ---- A-1 收尾批（第五批）：usage 明细/日志过滤器与两条单参数命令 ----

/// `invoke("get_request_logs", { filters, page, pageSize })`
/// （api/requestLogs.ts；LogFilters 本体自带 camelCase derive，可整体反序列化）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestLogsArgs {
    pub filters: crate::services::usage_stats::LogFilters,
    pub page: u32,
    pub page_size: u32,
}

/// `invoke("get_provider_stats", { startDate, endDate, appType, providerName, model })`
/// （usage stats api；前三个字段与 UsageQueryArgs 同型，独立命名以便独立演进）。
#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatsArgs {
    pub start_date: Option<i64>,
    pub end_date: Option<i64>,
    pub app_type: Option<String>,
    pub provider_name: Option<String>,
    pub model: Option<String>,
}

/// `invoke("get_model_stats", { …同上五键… })`——与 ProviderStatsArgs 完全同型，复用之。

/// `invoke("copy_text_to_clipboard", { text })`（clipboard api）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardTextArgs {
    pub text: String,
}

/// `invoke("get_preferred_tool_installation", { tool })`（settings.ts:453）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolInstallationArgs {
    pub tool: String,
}

/// `invoke("get_config_dir", { app, qoderEdition?, workbuddyEdition? })`
/// （settings.ts:130-134；上游 commands/config.rs:216-220）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetConfigDirArgs {
    pub app: String,
    #[serde(default)]
    pub qoder_edition: Option<crate::qoder_config::QoderEdition>,
    #[serde(default)]
    pub workbuddy_edition: Option<crate::workbuddy_config::WorkBuddyEdition>,
}

/// `invoke("list_tool_installations", { tools })`（settings.ts:447）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolListArgs {
    pub tools: Vec<String>,
}

/// `invoke("set_preferred_tool_installation", { tool, path, enabled })`（settings.ts:461）。
/// path/enabled 可缺省（前端签名 `path: string | null, enabled?: boolean`）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPreferredToolArgs {
    pub tool: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

/// `invoke("get_tool_versions", { tools, wslShellByTool })`（settings.ts:366）。
/// tools 可缺省＝探测全部已知工具（上游 Option<Vec<String>> 同语义）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolVersionsArgs {
    #[serde(default)]
    pub tools: Option<Vec<String>>,
    #[serde(default)]
    pub wsl_shell_by_tool: Option<std::collections::HashMap<String, crate::commands::WslShellPreferenceInput>>,
}

/// `invoke("get_tool_installation_updates", { tool, path, includeLatest })`（settings.ts:430-434）。
/// path 是**字符串路径**（TS 侧 `path?: string`），Rust 端收 PathBuf。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolUpdatesArgs {
    pub tool: String,
    #[serde(default)]
    pub path: Option<std::path::PathBuf>,
    #[serde(default)]
    pub include_latest: Option<bool>,
}

/// `invoke("prepare_tool_uninstall", { tool, wslShellByTool })`（settings.ts:405）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareToolUninstallArgs {
    pub tool: String,
    #[serde(default)]
    pub wsl_shell_by_tool: Option<std::collections::HashMap<String, crate::commands::WslShellPreferenceInput>>,
}

/// `invoke("probe_tool_installations", { tools, nativeOnly?, installMethod?, includeLatest? })`
/// （settings.ts:416-421；后三个键上游按需省略）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeToolInstallationsArgs {
    pub tools: Vec<String>,
    #[serde(default)]
    pub native_only: Option<bool>,
    #[serde(default)]
    pub install_method: Option<crate::commands::InstallMethod>,
    #[serde(default)]
    pub include_latest: Option<bool>,
}
// get_tool_installation_reports 复用 ToolListArgs（键名同为 {tools}，settings.ts:440）。

/// `invoke("run_tool_lifecycle_action", {...})`（settings.ts:386）。
/// 键名照上游对象字面量；uninstallPlan/updatePlan/installMethod 上游按需省略，全部 default。
/// （不 derive Debug：字段 InstallMethod 未实现 Debug——E0277 教训。）
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunToolLifecycleArgs {
    pub tools: Vec<String>,
    pub action: String,
    #[serde(default)]
    pub wsl_shell_by_tool: Option<std::collections::HashMap<String, crate::commands::WslShellPreferenceInput>>,
    #[serde(default)]
    pub uninstall_plan: Option<crate::commands::ToolUninstallPlan>,
    #[serde(default)]
    pub confirmed_update: Option<String>,
    #[serde(default)]
    pub install_method: Option<crate::commands::InstallMethod>,
    #[serde(default)]
    pub update_plan: Option<crate::commands::ToolUpdatePlan>,
}

// ---- A-1 写路径批（第六批，2026-12-24）----
// 键名逐条对照前端 api 文件原文（见各条注释出处）；多词字段一律 camelCase。

/// `invoke("set_global_proxy_url", { url })`（globalProxy.ts:44）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalProxyUrlArgs {
    pub url: String,
}

/// `invoke("delete_env_vars", { conflicts })`（env.ts:27）。EnvConflict 本体即普通
/// serde 结构（全单段字段名），整体反序列化。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteEnvVarsArgs {
    pub conflicts: Vec<crate::services::env_checker::EnvConflict>,
}

/// `invoke("create_profile", { name, scope })`（profiles.ts:69）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfileArgs {
    pub name: String,
    pub scope: String,
}

/// `invoke("update_profile", { id, name?, resnapshot?, scope? })`（profiles.ts:80-85）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfileArgs {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub resnapshot: Option<bool>,
    #[serde(default)]
    pub scope: Option<String>,
}

/// `invoke("delete_profile", { id })` / `invoke("clear_current_profile", { scope })`
/// （profiles.ts:92/107）——同名单段键，两个命令分别复用本类型的 id / scope 字段。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileIdOrScopeArgs {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
}

/// `invoke("add_custom_icon", { name, data })`（customIcons.ts:23）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddCustomIconArgs {
    pub name: String,
    pub data: String,
}

/// `invoke("rename_custom_icon", { id, name })`（customIcons.ts:27）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameCustomIconArgs {
    pub id: String,
    pub name: String,
}

/// `invoke("delete_custom_icon", { id })`（customIcons.ts:31）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteCustomIconArgs {
    pub id: String,
}

/// `invoke("delete_skill_backup", { backupId })`（skills.ts:227）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillBackupDeleteArgs {
    pub backup_id: String,
}

/// `invoke("restore_skill_backup", { backupId, currentApp })`（skills.ts:248）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreSkillBackupArgs {
    pub backup_id: String,
    pub current_app: String,
}

/// `invoke("set_hermes_memory", { kind, content })`（hermes.ts:48）。
/// MemoryKind 自带 lowercase rename，直接反序列化。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetHermesMemoryArgs {
    pub kind: crate::hermes_config::MemoryKind,
    pub content: String,
}

/// `invoke("set_hermes_memory_enabled", { kind, enabled })`（hermes.ts:56）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetHermesMemoryEnabledArgs {
    pub kind: crate::hermes_config::MemoryKind,
    pub enabled: bool,
}

// ---- A-1 写路径第二批（第七批，2026-12-24）：openclaw set_* / pi_prompt / workspace 写 ----

/// `invoke("set_openclaw_default_model", { model })`（openclaw.ts）。
/// OpenClawDefaultModel 本体自带 camelCase derive + Deserialize，整体反序列化。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClawDefaultModelArgs {
    pub model: crate::openclaw_config::OpenClawDefaultModel,
}

/// `invoke("set_openclaw_model_catalog", { catalog })`。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClawModelCatalogArgs {
    pub catalog: std::collections::HashMap<
        String,
        crate::openclaw_config::OpenClawModelCatalogEntry,
    >,
}

/// `invoke("set_openclaw_agents_defaults", { defaults })`。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClawAgentsDefaultsArgs {
    pub defaults: crate::openclaw_config::OpenClawAgentsDefaults,
}

/// `invoke("set_openclaw_env", { env })`。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClawEnvArgs {
    pub env: crate::openclaw_config::OpenClawEnvConfig,
}

/// `invoke("set_openclaw_tools", { tools })`。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClawToolsArgs {
    pub tools: crate::openclaw_config::OpenClawToolsConfig,
}

/// `invoke("replace_pi_prompt_file", { kind, expectedRevision, content })`
/// （prompts.ts:76-80）。PiPromptFileKind 与 GetPiPromptFileArgs 同型。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplacePiPromptFileArgs {
    pub kind: crate::services::pi_prompt_files::PiPromptFileKind,
    pub expected_revision: String,
    pub content: String,
}

/// `invoke("delete_pi_prompt_file", { kind, expectedRevision })`（prompts.ts:87）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletePiPromptFileArgs {
    pub kind: crate::services::pi_prompt_files::PiPromptFileKind,
    pub expected_revision: String,
}

/// `invoke("upsert_pi_prompt_template", { slug, originalSlug, expectedRevision, content })`
/// （prompts.ts:100-105；originalSlug 前端可传 null）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertPiPromptTemplateArgs {
    pub slug: String,
    #[serde(default)]
    pub original_slug: Option<String>,
    pub expected_revision: String,
    pub content: String,
}

/// `invoke("delete_pi_prompt_template", { slug, expectedRevision })`（prompts.ts:112-115）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletePiPromptTemplateArgs {
    pub slug: String,
    pub expected_revision: String,
}

/// `invoke("write_daily_memory_file", { filename, content })` /
/// `invoke("write_workspace_file", { filename, content })`——单段 filename 键 + content，
/// 两命令复用本类型。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteTextFileArgs {
    pub filename: String,
    pub content: String,
}

/// `invoke("rename_db_backup", { oldFilename, newName })`（settings.ts:660）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameDbBackupArgs {
    pub old_filename: String,
    pub new_name: String,
}

/// `invoke("delete_db_backup", { filename })`（settings.ts:664）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteDbBackupArgs {
    pub filename: String,
}

// ---- A-1 写路径收尾批（第八批，2026-12-24）：failover 三件套 ----

/// `invoke("add_to_failover_queue", { appType, providerId })`（failover.ts:24）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailoverAppTypeArgs {
    pub app_type: String,
}

/// 同上但带 providerId（remove_from_failover_queue，failover.ts:32）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailoverRemoveArgs {
    pub app_type: String,
    pub provider_id: String,
}

/// `invoke("set_auto_failover_enabled", { appType, enabled })`（failover.ts:45）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetAutoFailoverArgs {
    pub app_type: String,
    pub enabled: bool,
}

// ---- A-1 清零批（第九批，2026-12-24）：opencode 模型写 / claude 插件与 onboarding ----

/// `invoke("set_opencode_default_model", { model })`（providers.ts:301）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetOpencodeDefaultModelArgs {
    pub model: String,
}

/// `invoke("apply_claude_plugin_config", { official })`（settings.ts:196）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyClaudePluginConfigArgs {
    pub official: bool,
}

// ---- B 类 Channel 替代批（第十批，2026-12-24）----

/// `invoke("get_session_image", { providerId, sourcePath, image })`
/// （sessions.ts:129-133）。ImageRef 自带 camelCase+Deserialize，整体反序列化。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetSessionImageArgs {
    pub provider_id: String,
    pub source_path: String,
    pub image: crate::session_manager::model::ImageRef,
}

/// `invoke("start_mcp_connectivity_checks", { serverIds, onResult })`
/// （mcp.ts:32-35）；onResult 是 Channel，headless 下由 QML 忽略/不传——
/// 缺省时给空 vec 以免整包解析失败。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartMcpConnectivityArgs {
    #[serde(default)]
    pub server_ids: Vec<String>,
}

// ---- V1.2 P1 批（第十一批，2026-12-24）----
// search_skills_sh 复用既有 SearchSkillsShArgs（{query, limit, offset}，skills.ts:327）。

/// `invoke("get_agy_models", { apiKey, baseUrl })`（model-fetch.ts:123-126；
/// 两键前端以 `|| null` 传，故必须可空）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetAgyModelsArgs {
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub base_url: Option<String>,
}

/// `invoke("test_api_endpoints", { urls, timeoutSecs })`（vscode.ts:21-24；
/// timeoutSecs 前端按 options?.timeoutSecs 传，可能缺省）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestApiEndpointsArgs {
    pub urls: Vec<String>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

// ---- V1.3 能力 B/C 批（第十二批，2026-12-24）----

/// `invoke("reveal_session_path", { path })`（components/sessions/reader/PathChip.tsx:97）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevealSessionPathArgs {
    pub path: String,
}

/// `invoke("delete_backup_location", { id })`（settings.ts:673）。id 只认类别 id，
/// 由 backup_storage 内部校验（find(id) + deletable），不接受任意路径。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteBackupLocationArgs {
    pub id: String,
}

/// `invoke("reveal_backup_location", { id })`（settings.ts:677）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevealBackupLocationArgs {
    pub id: String,
}

/// `invoke("open_workspace_directory", { subdir })`（workspace.ts:54；subdir ∈
/// "memory" | 其它值一律按 workspace 处理，照上游 workspace.rs:345-349 的 `_` 分支）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWorkspaceDirectoryArgs {
    pub subdir: String,
}

// ---- V1.3 能力 A 批（第十三批，2026-12-24）----

/// `invoke("save_file_dialog", { defaultName })`（settings.ts:208-210）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveFileDialogArgs {
    pub default_name: String,
}

/// `invoke("export_config_to_file", { filePath })` / `import_config_from_file` 同键
/// （settings.ts:216/220）；filePath 来自 open_file_dialog/save_file_dialog 的选择结果。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigFilePathArgs {
    pub file_path: String,
}

/// `invoke("install_skills_from_zip", { filePath, currentApp })`（skills.ts:376-379）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallSkillsFromZipArgs {
    pub file_path: String,
    pub current_app: String,
}

/// `invoke("export_session_markdown", { defaultName, content })`（sessions.ts:142-145）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSessionMarkdownArgs {
    pub default_name: String,
    pub content: String,
}

// ---- V1.3 能力 D 批（第十五批，2026-12-25）----

/// `invoke("launch_session_terminal", { command, cwd, customConfig })`
/// （sessions.ts:166-171；cwd/customConfig 前端可传 null ⇒ Option）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSessionTerminalArgs {
    pub command: String,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub custom_config: Option<String>,
}

// ---- 页面接入批（第十七批，2026-12-25）：skills 页五条 + settings 页四条 ----

/// `invoke("add_skill_repo", { repo })`（skills.ts:339）——repo 是完整
/// SkillRepo 结构体（host 有 serde default，前端可省略）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddSkillRepoArgs {
    pub repo: crate::services::skill::SkillRepo,
}

/// `invoke("set_skill_repo_token", { host, token })`（skills.ts:356）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSkillRepoTokenArgs {
    pub host: String,
    pub token: String,
}

/// `invoke("delete_skill_repo_token", { host })`（skills.ts:361）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteSkillRepoTokenArgs {
    pub host: String,
}

/// `invoke("discover_available_skills", { forceRefresh })`（skills.ts:273；
/// 前端恒传，但按上游 `Option<bool>` 允许缺省）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverAvailableSkillsArgs {
    #[serde(default)]
    pub force_refresh: Option<bool>,
}

/// `invoke("import_skills_from_apps", { imports })`（skills.ts:265）——imports 是
/// `ImportSkillSelection{directory, apps}` 数组（skill.rs:448-452，apps 有 serde default）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSkillsFromAppsArgs {
    pub imports: Vec<crate::services::skill::ImportSkillSelection>,
}

/// `invoke("restore_db_backup", { filename })`（settings.ts:656）。
#[derive(Debug, Deserialize)]
pub struct RestoreDbBackupArgs {
    /// 上游 settings.ts:656 键为全小写 `filename`（与 delete_db_backup 同键）。
    /// 原 camelCase rename 推出 fileName，与 QML/上游不符（check-invoke-args 首跑抓出）。
    pub filename: String,
}

/// `invoke("test_proxy_url", { url })`（globalProxy.ts:59；上游命令同名
/// commands/global_proxy.rs:127）。返回 ProxyTestResult{success, latencyMs, error?}。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestProxyUrlArgs {
    pub url: String,
}

/// `invoke("get_request_detail", { requestId })`（usage.ts:163）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestDetailArgs {
    pub request_id: String,
}

// ---- 第二十七批：usage/proxy 四条散件（键名逐字对照上游 lib/api/usage.ts:178/214
// 与 proxy.ts:173，Tauri 侧 camelCase 反转 snake_case 形参 ⇒ QML 传 camelCase）。----

/// `invoke("update_model_pricing", { modelId, displayName, inputCost, outputCost,
/// cacheReadCost, cacheCreationCost })`（usage.ts:178-185；六值全为字符串，
/// 对齐 commands/usage.rs:240-247 形参）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateModelPricingArgs {
    pub model_id: String,
    pub display_name: String,
    pub input_cost: String,
    pub output_cost: String,
    pub cache_read_cost: String,
    pub cache_creation_cost: String,
}

/// `invoke("delete_model_pricing", { modelId })`（usage.ts:214）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteModelPricingArgs {
    pub model_id: String,
}

/// `invoke("set_pricing_model_source", { appType, value })`（proxy.ts:173；
/// commands/proxy.rs:366-372 形参 app_type/value）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPricingModelSourceArgs {
    pub app_type: String,
    pub value: String,
}

/// `invoke("save_models_dev_sync_config", { config })`（usage.ts:195；
/// commands/usage.rs:278-286 形参 config: ModelsDevSyncConfig）。config 内部
/// 键即 services/model_pricing.rs:64-79 的 serde camelCase 形态
/// （source/autoSyncEnabled/includeCommonModels/selectedModelKeys/
/// excludedCommonModelKeys/lastSyncAt/lastSyncError）——与 types/usage.ts:78-86
/// 及 QML mock.js:395-401 的 _syncStore 逐字一致。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveModelsDevSyncConfigArgs {
    pub config: crate::services::model_pricing::ModelsDevSyncConfig,
}

// SwitchResult / EditorView / ProviderMutationResult / ConfigStatus 均为纯
// Serialize（上游命令即直接返回），无需本地镜像类型；此 use 仅为文档定位。
#[allow(unused_imports)]
use crate::services::provider::SwitchResult as _SwitchResultDoc;