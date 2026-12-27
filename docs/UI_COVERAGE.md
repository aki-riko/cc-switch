# UI 页面 ↔ 命令 ↔ 后端注册 ↔ 上游 覆盖对照

> 收口用对照文档。只读扫描产物，未改任何代码。
> 复核脚本：`tools/check-ui-coverage.mjs`（node 内置能力，零依赖）。生成日期 2026-12-23；**同日收尾复跑更新**（backend 补注册 open_skill_dir / refresh_plugin_marketplaces 后）。

## 变更历史

| 日期 | 变化 |
|---|---|
| 2026-12-25 v1200 包验收轮（本文档最新口径） | rust-host 统一构建全绿后打包 + verify-package 全套通过 → 复跑 `check-ui-coverage.mjs`（EXIT=0）：**页面文件 35 / QML 去重 178 / 注册 245 / 上游 382 / 未三对齐 0 / 未使用 67**。较 03:07 口径（139/225/87）：注册 +20、QML 消费 +39、未使用 87→67。增量来自 V1.3 后续批次接线（settings 的 app-mode/config-dir/optimizer/rectifier/privacy-filter/codex-disk-usage/onboarding×2/plugin-config 十条、apps 的 tool-installation/desktop-app-status、providers 的 claude-desktop-routes、pi 资源族等）与 backend 新注册命令。**四分类已按 67 口径整体重算**（判据不变，见「分类汇总」节：A 6 / B 0 / C 57 / D 4 = 67，逐条机器归类，脚本见 `_scratch/cls67.mjs` 的一次性实现）；旧 A/B/C/D 明细表保留为历史快照，标题已标注所属口径 |
| 2026-12-25 03:07 V1.3 E/F/H 批全量接线后（本文档最新口径） | 复跑 `check-ui-coverage.mjs`（EXIT=0）＋宏计数互校：**页面文件 33 / QML 去重 139 / backend 注册 225 / 上游 382 / 三对齐 138 / MOCK-ONLY 1**（`agy_account_open_login_terminal`：上游 auth.ts 有 invoke、我方已接线并备 mock，backend 未注册 → 预期错误路径）／未使用 **87**。较 192 口径：注册 +33、QML +58、未使用 111→87。未使用集的构成变化见下文「V1.3 后剩余未使用命令（规划）」节的修订记录（该节已同步重算为 A 19 / B 7 / C 55 / D 6 = 87 口径——差的 4 条是规划节写就（91 口径）之后的新进展：三条会话正文搜索族（`search_session_content`、`cancel_session_content_search`、`clear_session_index`）被 sessions 会话接线，`test_proxy_connection` 则从注册集中移除（backend 撤下，QML 侧仅存注释提及），两者都不再属"已注册未使用"） |
| 2026-12-23 初版 | 注册 62、三对齐 38、缺口 2（open_skill_dir、refresh_plugin_marketplaces） |
| 2026-12-23 收尾复跑 | backend 新增 `reg_sync!("open_skill_dir")`（host/mod.rs:349）与 `reg!("refresh_plugin_marketplaces")`（:357）→ 注册 **64**、三对齐 **40**、**缺口 0** |
| 2026-12-23 McpPage 接线 | 「导入」按钮接入 `import_mcp_from_apps{}`（McpPage.qml:88，shell 会话交付）；重跑脚本统计不变（页面 10 / QML 命令 40 / 注册 64 / 三对齐 40 / 缺口 0 / 未使用 24） |
| 2026-12-24 192 版打包验收（旧口径，保留） | backend B 类批编译完成并打包 → 注册 **192**（宏计数 192，两口径一致；发布包 `dist/cc-switch-prismqml-v0.1.0` 已含 192 版 exe，SHA256 75EF1A21…，见 PACKAGE.md §8）；QML 去重 **81**、三对齐 **81**、缺口 **0**、未使用 **111**（清单逐条与上一口径相同，仅基数变化）；上游仍 382、无 NOT-IN-UPSTREAM/MOCK-ONLY |
| 2026-12-24 B 类首批（旧口径，保留） | QML 新接 4 条（`stream_session_messages`、`get_session_image`〔sessions〕、`start_mcp_connectivity_checks`、`cancel_mcp_connectivity_checks`〔mcp〕），backend 注册 → **185**；三对齐 **74**、缺口 **0**、未使用 **111**。**注意：185 版 backend 尚未编译验收，当前发布包（v0.1.0）内仍是 181 命令版** |
| 2026-12-24 A-1 清零批（旧口径，保留） | backend A-1 自动化可接面清零批 +4（`set_opencode_default_model`、`apply_claude_plugin_config`、`apply_claude_onboarding_skip`、`clear_claude_onboarding_skip`，均 host/mod.rs:985-1005 `reg_sync!`），双轮通过 → 注册 **181**；QML 仍 **70**、上游 **382**；三对齐 **70**、缺口 **0**、未使用 **111**。至此 A-1 可静态接线的命令面清零，剩余未使用项为七类边界（见下文清单节与其后说明） |
| 2026-12-24 扫描口径修正（旧口径，保留） | **check-ui-coverage.mjs 上游收集范围由 `src/lib/api/*.ts` 改为递归 `src/**`**（两遍扫，lib/api 优先占位），上游命令 **366 → 382**；由此 `get_skills_migration_result`（上游 App.tsx:914 直接 invoke）与 `tray_panel_state/action`（上游 src/tray-panel/api.ts:153/158）**转判 OK**——旧「自有命令/预期 NOT-IN-UPSTREAM」口径作废。providers 把动态 `"get_" + app + …` registerMock 改为四个显式命令名，假命令 `get_` 消失、四条 `*_live_provider_ids` 计入 → QML 去重 **70**、三对齐 **70**、缺口 **0**、未使用 **107**、无 NOT-IN-UPSTREAM/MOCK-ONLY 项 |
| 2026-12-24 写路径第二批（旧口径，保留） | backend 写路径第二批双轮通过（openclaw set_* ×5、pi_prompt 写 ×4、workspace/daily-memory 写 ×3、rename/delete_db_backup ×2）→ 注册 **171**；shell SkillRestoreDialog 接 restore_skill_backup/delete_skill_backup → QML 去重 **64**、三对齐 **64**、缺口 **0**、未使用 **107** |
| 2026-12-24 A-1 写路径批（旧口径，保留） | backend 写路径批 +15（set_global_proxy_url、delete_env_vars、profile CRUD/clear、custom icon add/rename/delete、hermes memory set/enabled、delete/restore_skill_backup 等），双轮通过 → 注册 **157**；UI 三项增量接线（UsagePage get_model_pricing、SessionsPage get_session_usage_last_sync、SkillsPage+SkillRestoreDialog get_skill_backups）→ QML 去重 **62**、三对齐 **62**、缺口 **0**、未使用 **95** |
| 2026-12-24 A-1 收尾批（旧口径，保留） | backend A-1 收尾 +7 条只读命令（get_request_logs/get_provider_stats/get_model_stats/get_model_pricing/copy_text_to_clipboard/get_preferred_tool_installation/list_db_backups），双轮通过 → 注册 **144**；QML 仍 **59**（shell/providers 本轮只加事件消费，无新命令）；三对齐 **59**、缺口 **0**、未使用 **85** |
| 2026-12-24 第四批刷新（旧口径，保留） | backend 第四批 +9 条只读命令（openclaw model catalog/agents、pi prompt、backup locations、skill repo tokens、pricing source、desktop status、claude desktop default routes 等）→ 注册 **137**；shell SettingsPage 补 set_auto_launch 伴随调用 → QML 去重 **59**；三对齐 **59**、缺口 **0**、未使用 **78** |
| 2026-12-24 第三批刷新（旧口径，保留） | backend 第三批 +14 条只读命令（proxy/openclaw/omo/workspace/daily-memory 等读取类）→ 注册 **128**；QML 仍 **58**（shell/providers 本轮只修 null 绑定，无新命令）；三对齐 **58**、缺口 **0**、未使用 **70** |
| 2026-12-24 只读批刷新（旧口径，保留） | backend +15 条只读命令并修 GetAppModeArgs/ToggleMcpAppArgs camelCase → 注册 **114**；shell SettingsPage 接 get/set_codex_session_compression、SessionsPage 接 get_session_usage_summary → QML 去重 **58**、三对齐 **58**、缺口 **0**、未使用 **56** |
| 2026-12-24 P1a/7 刷新（旧口径，保留） | backend P1a +12 → 注册 **99**；shell SettingsPage 接 log_config（get/set_log_config）、providers 接 get_provider_editor_view + add/remove_provider_from_live_config → QML 去重 **55**、三对齐 **55**、缺口 **0**、未使用 **44** |
| 2026-12-23 终态（旧口径，保留） | backend A-1 P0 批 +16 → 注册 **87**（宏计数 70→86 为另一口径，工具实测 87）；shell 接线 `install_skill_unified`（SkillsPage + SkillInstallDialog，route-smoke 复验过）→ QML 去重 **50**、三对齐 **50**、缺口 **0**、未使用 **37**（含新增 16 条 P0「已注册未使用」） |
| 2026-12-23 Phase 6 McpPage 接线（旧口径，保留） | shell 接线 `scan_unmanaged_mcp_servers`（McpPage.qml:152 + 新增 McpDiscoveryDialog.qml，mock 扩至 8 命令；自动扫描→横幅→按 ids 调 import_mcp_from_apps）→ QML 去重 **48**、三对齐 **48**、缺口 **0**、未使用 **23**（install_skill_unified 仍待接线） |
| 2026-12-23 Phase 5-b（旧口径，保留） | check8 后复跑：backend +5（auth_start_login/auth_poll_for_account/auth_cancel_login/scan_unmanaged_mcp_servers/install_skill_unified）→ 注册 **71**；QML +5（LoginDialog 三条 auth 登录 + Plugins 页 list_plugin_catalog/install_plugin）→ 去重 **47**、三对齐 **47**、缺口 **0**、未使用 **24** |
| 2026-12-23 Phase 5（旧口径，保留） | 统计口径扩展：`qml/tray/*.qml` 纳入扫描（check-ui-coverage.mjs 加 trayDir）；backend 新增 `tray_panel_state`(mod.rs:406 reg!)、`tray_panel_action`(:409 reg_sync!)；TrayPanel.qml 用 3 命令 → 注册 **66**、QML 命令去重 **42**、三对齐 **42**（其中 tray_panel_* 两条为**本项目自有命令**，上游 api 无同名 invoke，判 NOT-IN-UPSTREAM 属预期，非缺口）、**缺口 0**、未使用 **24** |

## 总览统计（2026-12-25 v1200 包验收轮复跑实测，含 qml/tray 口径）

| 项 | 数 |
|---|---|
| 页面目录（`qml/pages/*`，含各自 mock.js） | **10**（apps / auth / mcp / plugins / prompts / providers / sessions / settings / skills / usage）＋托盘面板 `qml/tray/**`（TrayPanel MVP，非侧栏页）；工具报「页面文件数 **35**」为含 mock.js 与对话框组件的文件计数（V1.3 期间新增 RequestDetailDialog 等） |
| `qml/shell/**`、`qml/tray/**` 中的 Api.invoke | shell 0；tray 3（get_usage_summary / tray_panel_state / tray_panel_action）——Phase 5 起含 qml/tray；上游侧同样扩为递归 `src/**`（见变更历史 2026-12-24 扫描口径修正） |
| QML 侧调用/注册命令名去重 | **179**（2026-12-25 shell-qml-2 接通 sync_current_providers_live 后：SettingsPage.qml 新增该调用 ⇒ 去重数 +1；复跑 check-ui-coverage 实测 179，未三对齐仍为 0） |
| backend host 注册（`reg!`+`reg_sync!` 实测） | **251**（2026-12-26 第二十七批五条后：update/delete_model_pricing、set_pricing_model_source、sync_session_usage ＋ 追加的 save_models_dev_sync_config；check-ui-coverage 实测 251，多行正则与工具枚举两口径一致） |
| 三方全对齐（QML=注册=上游） | **无缺口**（2026-12-26 复跑脚本③「未三对齐项：无」——原 MOCK-ONLY 项 save_models_dev_sync_config 已随第二十七批追加注册消解；set_pricing_model_source 已注册、暂无 QML 消费方） |
| 缺口（QML 有、backend 未注册） | **0**（2026-12-25 复跑：原唯一 MOCK-ONLY 项 `agy_account_open_login_terminal` 已注册 mod.rs:1610 ⇒ 三对齐无缺口。历史上另一 MOCK-ONLY 形态的 `get_request_detail` 亦已注册 mod.rs:1665，且因 RequestDetailDialog.qml 直接调用而进入 QML 消费集）。**MOCK-ONLY 这一类自此不再存在，故本表去掉该条**；后续如再现「QML 调而 backend 未注册」按「缺口 N」正常计 |
| backend 已注册但无任何页面使用 | **65**（宽口径 251 ∖ 186，2026-12-26 第二十七批追加 save_models_dev_sync_config 后复跑 check-ui-coverage ④ 块实测；该条已被 PricingPanelDialog.qml:305 消费移出集合，set_pricing_model_source 仍无消费方） |

## 复核方法

```bash
cd "/x/Aquila/NAS/桌面/cc-switch-prismqml"
node tools/check-ui-coverage.mjs
```

输出三块：①每页/shell/tray 的 `Api.invoke`/`registerMock` 命令名（含首层参数键）；②`backend/src/host/mod.rs` 的 `reg!`/`reg_sync!` 注册集合；③三方对齐结果（QML 调用名 = host 注册名 = 上游 invoke 名）。**上游侧自 2026-12-24 起递归扫 `src/**`（两遍：先 `src/lib/api/` 占位保来源优先级，再扫其余，排除 `.test.`）**，不再只看 `src/lib/api/*.ts`——否则漏掉 App.tsx 直接 invoke 与 `src/tray-panel/api.ts` 这类 lib/api 之外的真实调用点。本文档全部数字出自该脚本本次运行。

## 每页明细（命令名 · 参数键 · 状态）

状态口径：**OK** = 三对齐（QML 调用名 = host 注册名 = 上游 invoke 名，上游侧递归扫 `src/**`）。当前复跑：**无 NOT-IN-UPSTREAM、无 MOCK-ONLY 项**。

| 页面 | 命令（参数键） | 状态 |
|---|---|---|
| **providers**（18） | get_providers{app} · get_current_provider{app} · add_provider{app,provider} · update_provider{app,originalId,provider} · delete_provider{app,id} · switch_provider{app,id} · update_providers_sort_order{app,updates} · import_default_config{app} · get_unreadable_providers(mock) · get_provider_editor_view（预览）· add_provider_to_live_config · remove_provider_from_live_config{app,id} · **get_hermes_live_provider_ids** · **get_openclaw_live_provider_ids** · **get_opencode_live_provider_ids** · **get_zcode_live_provider_ids** · **get_agy_models** · **get_opencode_models** · **test_api_endpoints**（加粗为本轮新计入；live ids 四条为 Phase 8c「已加入配置」徽标判定，其余见各页 QML） | 全 OK |
| **settings**（9） | get_settings · save_settings{settings} · get_log_config · set_log_config{config} · get_codex_session_compression · set_codex_session_compression{enabled} · set_auto_launch{enabled}（保存设置时的伴随调用）· **acknowledge_codex_stale_clients** · **restore_codex_unified_history** | 全 OK |
| **apps**（2） | get_settings · save_settings{settings,visibleApps} | 全 OK（与 settings 共用命令，无独立后端面） |
| **mcp**（9） | get_mcp_servers · get_unreadable_mcp_servers · upsert_mcp_server{server} · delete_mcp_server{id} · toggle_mcp_app{app,enabled,serverId} · import_mcp_from_apps{} · scan_unmanaged_mcp_servers（McpDiscoveryDialog 发现流程）· **start_mcp_connectivity_checks{serverIds}** · **cancel_mcp_connectivity_checks{batchId}**（V1.1 连通性检查，事件通道） | 全 OK |
| **prompts**（4） | get_prompts{app} · upsert_prompt{app,id,prompt} · delete_prompt{app,id} · enable_prompt{app,id} | 全 OK |
| **sessions**（6） | list_sessions（无参）· get_session_messages{providerId,sourcePath} · get_session_usage_summary{appType,sessionId} · get_session_usage_last_sync · **stream_session_messages{providerId,sourcePath}**（V1.1 流式，事件 :chunk/:done/:error）· **get_session_image{providerId,sourcePath,image}**（返回 {mediaType,base64}） | 全 OK |
| **skills**（11） | get_installed_skills · refresh_local_skill_metadata · toggle_skill_app{app,enabled,id} · uninstall_skill_unified{id} · open_skill_dir{directory} · install_skill_unified · get_skill_repos · get_skill_backups · restore_skill_backup · delete_skill_backup · **search_skills_sh** | 全 OK |
| **plugins**（7） | list_installed_plugins{app} · list_plugin_marketplaces{app} · set_plugin_enabled{app,id,enabled} · uninstall_plugin{app,id} · refresh_plugin_marketplaces{app} · list_plugin_catalog{app} · install_plugin{app,id}（发现/安装入口） | 全 OK |
| **auth**（8） | auth_get_status{authProvider} · auth_logout{authProvider} · auth_remove_account{accountId,authProvider} · auth_set_default_account{accountId,authProvider} · auth_start_login{authProvider,githubDomain,targetAccountId} · auth_poll_for_account{authProvider,deviceCode,githubDomain} · auth_cancel_login{authProvider,deviceCode} · **get_claude_login_switch** | 全 OK |
| **usage**（5） | get_usage_summary{startDate,endDate,appType?} · get_usage_trends{同上} · get_model_pricing{} · get_usage_summary_by_app(mock，页面未消费)· **get_provider_stats**（四列只读表） | 全 OK |
| **tray**（3，非侧栏页） | tray_panel_state（无参）· tray_panel_action{id}（TrayPanel.qml；HostOps.tray_actions 副作用）· get_usage_summary{…}（与 usage 页共用） | 全 OK（上游出处 `src/tray-panel/api.ts:153/158`） |

## 参数键歧义/大小写注意点（源码取证）

1. **auth 用 `authProvider`（camelCase 单数）**，而 Tauri/Rust 形参是 `auth_provider`——`host/args.rs:252-253` 注释明确：payload 键取形参原名映射，`#[serde(rename_all="camelCase")]` 双向等价。QML 侧发 camelCase 正确。
2. **sessions**：`list_sessions` 无参（mod.rs:292 `_args` 忽略入参）；`get_session_messages` 需 `{providerId, sourcePath}`（args.rs:207-210 camelCase rename，对应上游 sessions.ts:87）。
3. **import_mcp_from_apps**：上游 mcp.ts:88 `invoke(cmd, ids ? {ids} : undefined)` ——可选传 `{ids}` 或不传；QML 侧已接线为「导入全部」（McpPage.qml:88 传 `{}`，后端 ImportMcpFromAppsArgs.ids 为 Option，空对象即导入全部）。McpPage.qml:8 的头注释「UI 入口未接」已过时（注释债，未改 QML）。
4. **providers 排序**：`update_providers_sort_order{app,updates}`，sortIndex 走 camelCase rename（args.rs:52 注释）。
5. **usage**：时间键 `startDate`/`endDate` 为毫秒时间戳，`appType` 可省略（上游 usage.ts:52-105 原样）；QML 侧 `""`=全部时省略该键，与上游 undefined 行为一致。

## backend 已注册但无页面使用（111 条，2026-12-24 B 类首批复跑实测）

add_custom_icon · add_to_failover_queue · apply_claude_onboarding_skip · apply_claude_plugin_config · cancel_session_content_search · clear_claude_onboarding_skip · clear_current_profile · clear_session_index · codebuddy_account_live · codex_forces_multi_agent_v2 · copilot_cli_signed_in_account · copy_text_to_clipboard · create_db_backup · create_profile · delete_custom_icon · delete_daily_memory_file · delete_db_backup · delete_env_vars · delete_pi_prompt_file · delete_pi_prompt_template · delete_profile · delete_session · delete_sessions · dsh_account_status · get_agy_admin_gateway_path · get_agy_desktop_status · get_app_config_dir_override · get_app_mode · get_auto_failover_enabled · get_auto_update_status · get_claude_desktop_default_routes · get_codex_sessions_disk_usage · get_config_dir · get_config_status · get_current_omo_provider_id · get_current_omo_slim_provider_id · get_current_prompt_file_content · get_custom_icons · get_desktop_app_status · get_dsh_desktop_status · get_failover_queue · get_hermes_memory · get_hermes_memory_limits · get_hermes_model_config · get_init_error · get_migration_result · get_model_stats · get_models_dev_sync_config · get_openclaw_agents_defaults · get_openclaw_default_model · get_openclaw_env · get_openclaw_live_provider · get_openclaw_model_catalog · get_openclaw_tools · get_opencode_default_model · get_optimizer_config · get_pi_prompt_file · get_preferred_tool_installation · get_pricing_model_source · get_privacy_filter_config · get_prompt_file_location · get_proxy_client_host · get_qoder_auth_status · get_rectifier_config · get_request_logs · get_skill_repo_tokens · get_usage_first_date · has_codex_unify_history_backup · is_desktop_app_installed · is_portable_mode · list_backup_locations · list_daily_memory_files · list_db_backups · list_pi_prompt_templates · list_profiles · open_app_config_folder · open_external · open_prompt_folder · pick_directory · read_daily_memory_file · read_live_provider_settings · read_omo_local_file · read_omo_slim_local_file · read_workspace_file · remove_from_failover_queue · remove_skill_repo · rename_custom_icon · rename_db_backup · replace_pi_prompt_file · resync_mcp_to_apps · scan_openclaw_config_health · scan_unmanaged_skills · search_daily_memory_files · search_session_content · set_app_config_dir_override · set_auto_failover_enabled · set_global_proxy_url · set_hermes_memory · set_hermes_memory_enabled · set_openclaw_agents_defaults · set_openclaw_default_model · set_openclaw_env · set_openclaw_model_catalog · set_openclaw_tools · set_opencode_default_model · take_startup_attach_failures · update_profile · upsert_pi_prompt_template · workbuddy_account_live_state · write_daily_memory_file · write_workspace_file

> 注：以本次复跑输出②块∖QML 集合逐条比对（注册 185 ∖ QML 74 = 111）。本轮 QML 新增 4 条均进入三对齐集，未使用清单条数不变（111）。

### 剩余 111 条的构成（七类边界）

A-1 阶段可静态接线的命令面已清零；下列各类均需宿主能力、真实设备或用户交互流程支撑才能上屏，属后续批次而非缺口：

1. **各 CLI 账号/登录态读取**：codebuddy/copilot/dsh/hermes/qoder/workbuddy/agy/openclaw/zcode 等的 account_live、desktop_status、live_provider_ids 类——需对应 CLI 在真实环境存在且已登录。
2. **桌面应用检测与安装**：is_desktop_app_installed、get_*_desktop_status——需本机装有对应桌面端。
3. **会话索引与搜索**：search_session_content、cancel_session_content_search、clear_session_index、delete_session(s)、get_codex_sessions_disk_usage、has_codex_unify_history_backup——依赖会话库实际内容与后台任务通道。
4. **只读配置面板类**：optimizer/rectifier/privacy-filter/models-dev-sync/hermes memory/openclaw env·tools 等 get_*——需各自的设置页承载。
5. **目录与外部动作**：pick_directory、open_external、open_app_config_folder、open_prompt_folder——受 HostOps 实现限制（pick_directory 恒 None）与真实文件系统环境约束。
6. **写路径待 UI**：proxy url、env vars、profile CRUD/clear、custom icon、codex 压缩、workspace/daily-memory、db backup、claude plugin/onboarding 等 set_*/apply_*/delete_* ——命令已就绪，缺对应表单/开关界面。
7. **运维与迁移结果类**：get_init_error、get_migration_result、get_skills_migration_result（上游经 App.tsx 直接 invoke，本项目未接）、take_startup_attach_failures、get_config_status/get_config_dir 等。


## 实际不一致（收尾复跑后状态）

1. ~~open_skill_dir 缺口~~ **已闭合**：backend host/mod.rs:349 `reg_sync!("open_skill_dir")`（键名 `{directory}`，与 skills.ts:318 一致，内部复用 skill_dir_resolve + open_external）。脚本复跑判 OK。
2. ~~refresh_plugin_marketplaces 缺口~~ **已闭合**：host/mod.rs:357 `reg!("refresh_plugin_marketplaces")`（键名 `{app}`）。脚本复跑判 OK。
3. **注册总数口径**：历史多轮出现「简报增量数 vs 工具枚举净增数」不一致（如某轮简报 +15 而实测 +13）。现行做法：**只按 `tools/check-ui-coverage.mjs` 逐条枚举记数**，并与 `grep -c "reg!\(|reg_sync!("` 对 mod.rs 的结果互校（本轮两者同为 177，一致）。若需对账到某个分组定义（如 18+19+20+4），请给出该分组的书面出处。
4. `get_usage_summary_by_app`：backend 已注册（mod.rs:238）且 mock 已备，UsagePage 当前不消费——非缺口，属预留。
5. ~~import_mcp_from_apps UI 入口未接线~~ **已接线**：McpPage「导入」按钮调 `Api.invoke("import_mcp_from_apps", {})`（shell 会话交付）。遗留注释债：McpPage.qml:8 头注释仍写「UI 入口未接」，建议下次触碰该页时更新。

## 口径与未验证项

- **上游扫描口径**：递归 `src/**`（排除 `.test.`），先扫 `src/lib/api/` 占位以保来源记录落在 API 层。该口径下上游命令 382 条；旧 lib/api-only 口径为 366 条。两者差集主要是组件内直接 invoke 与 `src/tray-panel/api.ts`。
- **脚本对动态拼接不敏感**：`Api.invoke("a" + x)` / `registerMock("get_" + app + …)` 这类写法会被按字面量切分（此前产出假命令 `get_`）。本轮 providers 改显式命名后已消失；若再现，应改显式命名而非给脚本加拼接识别。
- **静态扫描边界**：跨行拼接的 `Api.invoke(` 不被正则命中（本项目现有写法均单行，未发现漏抓样本）；参数键只取首层。
- **未验证项**：本文档全部数字来自静态扫描，未经真实窗口逐命令往返核对；`--selftest`/`--route-smoke`/`--tray-smoke` 覆盖的命令子集之外的路径（尤其 111 条未使用命令的参数契约）未实跑验证。

## 风险

- QML 侧命令面已全部三对齐（74/74，无 NOT-IN-UPSTREAM/MOCK-ONLY）；剩余「已注册但无页面使用」111 条——A-1 可静态接线面已清零，其余需宿主能力/真实设备/交互流程支撑，不构成当前阻塞。**V1 发布包为便携目录形态**（无 installer/签名），结构与验收方法见 `docs/PACKAGE.md`（草案，待 rust-host 首版包回填实测值）。
- **注册数历史口径差**：早期若干轮简报增量数与工具枚举净增数不符（如某轮 +15 vs +13）。现行做法固定为：以 `tools/check-ui-coverage.mjs` 逐条枚举为准，并与 `grep -c "reg!\(|reg_sync!("` 互校（本轮两者同为 185）。
- 本文档基于静态扫描；`Api.invoke` 命令名的正则提取对跨行拼接的调用不敏感（本项目现有写法均为单行，未发现漏抓样本）。
- SkillsPage.qml:11-12 的头注释仍写着「未注册时错误 Toast 呈现」——该描述已过时（现已注册），属 QML 侧注释债，本任务只改 docs/ 未动它，建议下次触碰该页时顺手更新。
---

## V1.3 后剩余未使用命令（规划）

> **当前口径 = 2026-12-26 第二十七批追加注册后**：注册 251 / QML 去重 189 / 宽口径消费 186 ⇒ 宽口径未使用
> **65** 条。第二十七批五条中 update/delete_model_pricing、sync_session_usage、save_models_dev_sync_config 已被 PricingPanelDialog.qml:159/192/305 与 UsagePage.qml:84 消费；set_pricing_model_source 暂无 QML 消费方（在 65 内）。原 MOCK-ONLY 项 save_models_dev_sync_config 已随追加注册消解。
> 历次写为 112 → 91 → 87 → 67 → 68 → 67 → 66 → **65**（246→251 两小批共 +5 注册）。
> 数据来源：复跑 `node tools/check-ui-coverage.mjs`（EXIT=0）＋④ 宽口径块实测。
>
> ⚠ **下方的 A/B/C/D 明细表是 87 口径的历史快照**（标题各自标注），成员大多已被后续批次
> 接线移出。**当前有效的四分类只看下面「分类汇总（67 口径）」一节**；读旧明细表时以它为
> 准做减除。
>
> 上游消费点查证方法（一次性脚本，本轮为 `_scratch/cls67.mjs`）：对每条命令在上游
> `cc-switch/src/**` 做三档查证——
> **强证据**＝命令名或其 camelCase 变体直接出现在 `components|hooks|routes|tray` 层文件里；
> **中证据**＝该命令所在 `lib/api/*` 模块被 UI 文件 import（说明功能域在上游有界面，但本命令
> 未被调用）；**无证据**＝UI 层零引用且 api 模块无人 import。命令到 api 层的映射按
> 「对象字面量方法包装 invoke」解析（上游大量使用此形态）。
>
> **修订记录（2026-12-25，指挥官核对 + 本会话以当前源码复核）**：以下五条已被各会话接入，
> 从首版的未使用集移出——`delete_session`、`delete_sessions`（sessions V1.3 E 批）、
> `get_opencode_default_model`、`set_opencode_default_model`（providers H 批 P18–P21）、
> `get_config_status`（apps 接入状态，H 批）。逐条用脚本复核确认「已被 QML 消费、不在当前
> 未使用集」。另据同一复核：`search_session_content` 与 `cancel_session_content_search`
> **仍未使用**，二者归 **B 类**（需正文搜索面板，不是"只差接线"）——首版把它们放进 A 类
> sessions 那组是错的，且 `delete_sessions` 在 A/B 两处重复出现。
> 首版与现版的差异汇总：112 → 91（除上述 5 条被接入外，其余为 V1.3 E/H/F 批的其它接线成果）。

### 分类汇总（67 条 · 2026-12-25 v1200 口径重算，四类之和恰为 67）

**判据不变**（见上节方法说明）：先按上游证据强度分档，再按功能域是否落在我方**已有**页面
拆 A/B，中/无证据且我方无承载页归 C，需 CLI 在位且登录才出真值的单列 D。**每条只归一类**。

本轮三档实测分布：**强 18 / 中 0 / 无 49**（`_scratch/cls67.mjs` 输出，`合计 67 = 18+0+49`）。

| 类别 | 条数 | 成员与判据 |
|---|---|---|
| A 上游有页面 + 我方页面已存在，只差接线 | **6** | `delete_pi_prompt_file`、`list_pi_prompt_templates`、`get_pi_prompt_file`、`replace_pi_prompt_file`、`upsert_pi_prompt_template`、`delete_pi_prompt_template` ——上游强证据全落在 `components/prompts/PiNativePromptResources.tsx`，而我方 **prompts 页已存在**（PromptsPage.qml 已承载 prompt 增删改查/导入/打开目录），缺的是 Pi 原生资源这一子分区的面板。⚠ 严格说这六条**介于 A/B 之间**：命令级证据强、页面存在，但子分区面板尚未建——按原 A 类定义（"只差接线"）偏乐观，故在此显式标注。**若按严判据它们应入 B**，本轮保留在 A 并加注，供下一批决策 |
| B 我方页面存在，但该页缺这个面板/子功能 | **0** | 原 B 类 7 条（`search_session_content`、`cancel_session_content_search`、`clear_session_index`、`delete_sessions`、`get_models_dev_sync_config`、`get_request_logs`、`get_skill_repo_tokens`、`remove_skill_repo`、`resync_mcp_to_apps`、`scan_unmanaged_skills` 中被点名者）**已全部被 sessions/usage/skills/mcp 各会话接线移出未使用集**（逐条 grep 复核确认不在 67 内）⇒ 本轮 B 类空 |
| C 我方无对应分区，或价值低 | **57** | 无上游 UI 证据且我方无承载页（profiles / custom icons / workspace daily-memory 之外的那些整块未迁：openclaw ×9、hermes ×5、omo ×5、failover 队列 ×3、workspace 文件族 ×4、pi/env/icon/profile 杂项等）＋**上游强证据但我方确无承载页**的一批：`add_custom_icon`/`rename_custom_icon`/`delete_custom_icon`/`get_custom_icons`（无自定义图标页）、`*_daily_memory_*` 4 条（无 workspace 页）、`delete_env_vars`（无 env 页）、`open_app_config_folder`、`get_agy_admin_gateway_path`、`workbuddy_account_live_state`、`codex_forces_multi_agent_v2`。**注**：pi 资源族虽归 A（页面存在），其上四条在旧 87 口径里也是 C——归类依据已从"上游有无引用"改按"我方有无承载页"，这是本次重算与原表口径的唯一实质差别，特此声明 |
| D 网络/真实设备依赖 | **4** | `codebuddy_account_live`、`copilot_cli_signed_in_account`、`dsh_account_status`、`get_qoder_auth_status` ——需对应 CLI 在本机在位且已登录才出真值。原 D 类 6 条中的 `get_agy_desktop_status`、`get_dsh_desktop_status` 已不在未使用集（已接线或已改名），故 6 → **4** |
| **合计** | **67** | 6 + 0 + 57 + 4 = 67 ✓（与②∖① 的 67 一致） |

> 注一：C 类里「上游连 UI 引用都没有」的一档最难接（failover 队列 3 条、omo 系列 5 条、
> get_init_error、get_migration_result、take_startup_attach_failures、is_portable_mode）。
> 注二：**A 类那六条的 A/B 归属是本节唯一需要人判断的地方**——我按"A 偏乐观 + 显式加注"处理，
> 没有替指挥官定调。若下一批要接 prompts 的 Pi 原生资源面板，建议按 B 类的工作量估（要先建面板）。

### 分类汇总（87 条，逐条机器归类，四类之和恰为 87）（**历史快照 · 87 口径**，成员多已被后续批次接线移出；当前有效四分类见上方「分类汇总（67 条 · 2026-12-25 v1200 口径重算）」）

归类方法：先按上游证据强度分三档（强/中/无证据），再按「该命令的功能域是否落在我方**已有**
页面内」把前两档拆成 A/B，把中/无证据中我方无落点的归 C，最后把「需 CLI 在位且登录才出真值」
的单独抽为 D。**每条命令只归一类**（A∩B∩C∩D = ∅，和 = 全集）。

| 类别 | 条数 | 判据 |
|---|---|---|
| A 上游有页面 + 我方页面已存在，只差接线 | **19** | 上游强证据（命令名/camelCase 直接出现在 components/hooks 层）**且**功能域落在我方已有页面 |
| B 我方页面存在，但该页缺这个面板/子功能 | **7** | 上游有证据（中/强）但功能域属我方页面的未实现分区，接线前需先建小面板 |
| C 我方无对应分区，或价值低 | **55** | 上游无 UI 引用或仅 api 模块被导入，且我方无承载页面（profiles/custom icons/workspace/hermes/openclaw/omo/failover 等整块未迁） |
| D 网络/真实设备依赖 | **6** | 需对应 CLI 在本机在位且已登录才出真值：codebuddy_account_live、copilot_cli_signed_in_account、dsh_account_status、get_agy_desktop_status、get_dsh_desktop_status、get_qoder_auth_status |
| **合计** | **87** | 19+7+55+6 = 87 ✓（与脚本输出②∖① 的 87 一致） |

> 注一：C 类里「上游连 UI 引用都没有」的一档最难接（failover 队列 5 条、omo 系列 4 条、
> get_init_error、get_migration_result、take_startup_attach_failures）。
> 注二：首版记 A30/B17/C59/D6 = 112。差异全部来自**别会话在这些天里的接线**（五条被点名移出
> ＋ V1.3 E/H/F 批其余成果），不是本轮改了归类规则——同一套判据重跑即得 19/10/56/6。

### A 类：上游有页面 + 我方页面已存在，只差接线（19 条）（**历史快照 · 87 口径**，成员多已被后续批次接线移出；当前有效四分类见上方「分类汇总（67 条 · 2026-12-25 v1200 口径重算）」）

这些命令的上游消费页面在我方**已有**的 QML 页面范围内，属可直接接线候选。清单由脚本对
当前源码重算得出（按我方落点分组，计数与「分类汇总」一致）：

- **settings（10）**：get_app_mode、get_config_dir、get_optimizer_config、
  get_rectifier_config、get_privacy_filter_config、get_codex_sessions_disk_usage、
  has_codex_unify_history_backup、apply_claude_onboarding_skip、
  clear_claude_onboarding_skip、apply_claude_plugin_config。
- **prompts（5）**：get_pi_prompt_file、replace_pi_prompt_file、delete_pi_prompt_file、
  list_pi_prompt_templates、upsert_pi_prompt_template。
- **apps（2）**：get_preferred_tool_installation、get_desktop_app_status。
- **providers（1）**：get_claude_desktop_default_routes。
- **usage/tray（1）**：get_usage_first_date。

> **首版列在 A 类、现已被各会话接线移出的**（逐条脚本复核确认「已被 QML 消费」）：
> `delete_session`、`delete_sessions`（sessions V1.3 E 批）、`get/set_opencode_default_model`
> （providers H 批）、`get_config_status`（apps，H 批）、`get/set_app_config_dir_override`、
> `set_global_proxy_url`、`list_db_backups`、`create_db_backup`、`delete_db_backup`、
> `rename_db_backup`、`get_models_dev_sync_config`、`get_pricing_model_source`、
> `get_request_logs`、`get_skill_repo_tokens`、`remove_skill_repo`、`scan_unmanaged_skills`、
> `resync_mcp_to_apps`、`is_desktop_app_installed`、`pick_directory`、`open_external`、
> `set_auto_launch`、`list_backup_locations`。这些**不要再当缺口接一遍**。
> 其中 `copy_text_to_clipboard` 也从 A 移出——它现落 B 类（需通用复制入口，非"只差接线"）。

#### 逐命令上游出处明细（覆盖 A+B 两档，一行可含多条命令）

> 本表是**证据表**不是分类表：它逐条给出「上游哪个文件在用它 / 我方落点 / 缺什么」。
> 同一命令归 A 还是 B 以「分类汇总」节的机器归类为准（A=只差接线、B=还需先建小面板），
> 因此本表行序与类别划分不完全对应。

| 命令 | 上游消费页面 | 我方落点 | 阻塞原因 |
|---|---|---|---|
| get_app_mode | settings/sections/RoutingSection.tsx、hooks/useSidebarStatus.ts | settings 路由分组 | 缺面板（本地路由模式展示） |
| get_config_dir | hooks/useDirectorySettings.ts、useHermes.ts、useNativeConfigPath.ts | settings / providers | 缺目录展示行 |
| get_app_config_dir_override · set_app_config_dir_override | hooks/useDirectorySettings.ts、useSettings.ts | settings | 缺目录覆盖行（依赖目录选择器，A 批已具备 `pick_directory`） |
| get_optimizer_config · get_rectifier_config | settings/RectifierConfigPanel.tsx | settings | 缺 Rectifier/Optimizer 配置面板 |
| get_privacy_filter_config | settings/PrivacyFilterConfigPanel.tsx | settings | 缺隐私过滤面板 |
| get_models_dev_sync_config | usage/ModelsDevAutoSyncPanel.tsx、UsageDashboard.tsx | usage | 缺 models.dev 自动同步面板 |
| get_pricing_model_source | usage/PricingConfigPanel.tsx | usage | 缺定价来源展示（我方 usage 页已有定价表，可并列一列） |
| get_request_logs | usage/UsageDashboard.tsx | usage | 缺请求日志视图 |
| get_model_stats | usage/ModelsDevAutoSyncPanel.tsx、usage.ts hook | usage | 缺模型维度统计（我方已有 provider 统计表，可增一维） |
| get_usage_first_date | tray-panel/UsageTab.tsx | tray 或 usage | 缺「数据起始日」字段 |
| get_codex_sessions_disk_usage · has_codex_unify_history_backup | settings/CodexAuthSettings.tsx | settings Codex 分组 | 缺磁盘占用显示（我方该分组已有压缩开关，可并列） |
| apply_claude_onboarding_skip · clear_claude_onboarding_skip · apply_claude_plugin_config | hooks/useSettings.ts、useProviderActions.ts | settings | 缺 onboarding/plugin 应用入口 |
| create_db_backup · delete_db_backup · list_db_backups · rename_db_backup | hooks/useBackupManager.ts | settings 备份区 | 缺 db 备份列表（我方「其他备份」分区已有同类 UI 可复用） |
| delete_env_vars | env/EnvWarningBanner.tsx | settings/providers | 缺环境变量清理入口 |
| set_global_proxy_url | hooks/useGlobalProxy.ts | settings 路由分组 | 缺全局代理 URL 输入 |
| copy_text_to_clipboard | apps/InstallCommandsDialog.tsx、mcp/UnifiedMcpPanel.tsx 等多处 | 通用组件 | 缺通用「复制」按钮能力（宿主 clipboard API） |
| open_external | apps/InstallCommandsDialog.tsx、DatabaseUpgrade.tsx、mcp/AppMatrix.tsx | 多处 | HostOps 已实现 ShellExecuteW，但**未在真实桌面实弹验证**（PACKAGE §6 已知限制） |
| delete_session · delete_sessions | sessions/SessionManagerPage.tsx、utils.ts | sessions | 缺删除入口（会话列表当前只读） |
| search_session_content · cancel_session_content_search | hooks/useSessionContentSearch.ts | sessions | 需正文索引搜索 + Channel 型取消（我方搜索框现为前端本地过滤） |
| clear_session_index | hooks/useSessionContentSearch.ts | sessions | 缺「重建索引」入口 |
| get_pi_prompt_file · replace_pi_prompt_file · delete_pi_prompt_file · list_pi_prompt_templates · upsert_pi_prompt_template | prompts/PiNativePromptResources.tsx | prompts | 缺 Pi 原生资源子面板（我方 prompts 页只有三 tab，无 pi/hermes） |
| get_current_prompt_file_content · get_prompt_file_location · open_prompt_folder | prompts/PiNativePromptResources.tsx | prompts | 同上 |
| scan_unmanaged_skills · get_skill_repo_tokens · remove_skill_repo | skills/RepoManagerPanel.tsx、SkillImportDialog.tsx | skills | 缺仓库管理面板（我方 skills 页已有备份对话框与 ZIP 安装） |
| resync_mcp_to_apps | mcp/UnifiedMcpPanel.tsx、hooks/useMcp.ts | mcp | 缺「重同步到各应用」动作 |
| get_preferred_tool_installation · is_desktop_app_installed · get_agy_desktop_status · get_desktop_app_status · get_dsh_desktop_status | apps/AppsPage.tsx、hooks/useAppDisplayOrder.ts | apps | apps 页当前只显示能力位摘要，未接安装状态 |
| get_opencode_default_model · set_opencode_default_model | providers/Add/EditProviderDialog.tsx、apps/AppsPage.tsx | providers/apps | 缺默认模型设置入口 |
| read_live_provider_settings | providers/forms/EndpointSpeedTest.tsx | providers 表单 | 缺「读回实时配置」动作（我方表单已有测速与模型列表） |

> **本表为 212 口径快照，含 24 条现已接线的命令**——上列 A 类说明里的"已移出"清单中的命令
> 大多仍出现在下表（它们是当时的接线候选，现已完成接线）。**判某条是否还要做，以上面
> 「分类汇总」节与本节脚本重算结果为准，不以本表为准。** 保留本表的价值在于：它记录了
> 每条命令的上游出处文件与我方落点判断，接线时可直接复用，不必重新翻上游源码。
> `set_auto_launch`（SettingsPage.qml:686 save 回调内伴随调用）与 `list_backup_locations`
> （settings「其他备份」分区）同理，早已接线，不在未使用集。


### B 类：我方页面存在，但该页缺这个面板/子功能（7 条）（**历史快照 · 87 口径**，成员多已被后续批次接线移出；当前有效四分类见上方「分类汇总（67 条 · 2026-12-25 v1200 口径重算）」）

功能域属于我方已有页面的一个未实现分区（面板/子视图），不是新页面——接线前需先建小面板，
故成本高于 A 类。清单由脚本对当前源码重算（7 条）：

| 命令 | 我方落点 | 上游出处（中/强证据） |
|---|---|---|
| get_model_stats | usage | components/usage/UsageDashboard.tsx（模型维度统计；我方已有 provider 统计表可参照） |
| copy_text_to_clipboard | 通用组件层 | components/apps/InstallCommandsDialog.tsx 等多处（首版误归 A，现按判据落 B：需先有通用复制入口） |
| get_prompt_file_location、open_prompt_folder、get_current_prompt_file_content | prompts | components/prompts/PiNativePromptResources.tsx |
| read_live_provider_settings | providers 表单 | components/providers/forms/EndpointSpeedTest.tsx |
| get_openclaw_live_provider | providers/apps | hooks/useOpenClaw.ts |

> **已移出本类的**：`delete_sessions`（sessions V1.3 E 批已接）、`get_request_logs` 与
> `get_models_dev_sync_config`（usage 第 6/7 项已接）、`scan_unmanaged_skills`、
> `get_skill_repo_tokens`、`remove_skill_repo`（skills 仓库管理已接）、
> `resync_mcp_to_apps`（mcp M15/M16 已接）；以及 2026-12-25 03:07 口径下新移出的三条
> sessions 正文搜索族——`search_session_content`、`cancel_session_content_search`、
> `clear_session_index`（会话页正文索引搜索已接线）。

### C 类：我方无对应分区，或价值低（55 条）（**历史快照 · 87 口径**，成员多已被后续批次接线移出；当前有效四分类见上方「分类汇总（67 条 · 2026-12-25 v1200 口径重算）」）

整块功能域未迁到我方，接线前先要有承载页面。按子域分组（计数由脚本对当前源码重算，
合计 55 = 5+4+7+6+8+4+5+16）：

| 子类 | 条数 | 命令 | 阻塞原因 |
|---|---|---|---|
| profiles（配置档） | 5 | list_profiles · create_profile · update_profile · delete_profile · clear_current_profile | 上游 components/profiles/*（ProfileSwitcher、ProfileManageDialog）在我方无对应页面；需先决定是否引入「配置档」概念 |
| custom icons | 4 | add_custom_icon · get_custom_icons · delete_custom_icon · rename_custom_icon | 上游 IconPicker.tsx 未迁；依赖图标选择器组件 |
| workspace / daily memory | 7 | read_workspace_file · write_daily_memory_file · list_daily_memory_files · read_daily_memory_file · search_daily_memory_files · delete_daily_memory_file · open_workspace_directory · open_app_config_folder | 上游 components/workspace/*（DailyMemoryPanel、WorkspaceFileEditor）整块未迁 |
| hermes | 6 | get_hermes_memory · get_hermes_memory_limits · get_hermes_model_config · set_hermes_memory · set_hermes_memory_enabled · launch_hermes_dashboard | 上游 hooks/useHermes.ts；我方无 hermes 页 |
| openclaw | 8 | get_openclaw_env · set_openclaw_env · get_openclaw_tools · set_openclaw_tools · get_openclaw_agents_defaults · set_openclaw_agents_defaults · get_openclaw_default_model · set_openclaw_default_model · get_openclaw_model_catalog · set_openclaw_model_catalog · scan_openclaw_config_health | 上游 hooks/useOpenClaw.ts；我方 openclaw 只在 providers live-ids 判定里出现，无配置页。（另有同族的 get_agy_admin_gateway_path 亦属 C 类，见上方 111 条清单节第 7 类） |
| omo | 4 | get_current_omo_provider_id · get_current_omo_slim_provider_id · read_omo_local_file · read_omo_slim_local_file | 上游 lib/api/omo.ts 无人 import；omo 面板未迁 |
| failover 队列 | 5 | get_failover_queue · add_to_failover_queue · remove_from_failover_queue · get_auto_failover_enabled · set_auto_failover_enabled | 上游 lib/api/failover.ts 无 UI importer（故障转移队列面板未迁） |
| 其它单点（价值低或需启动期钩子） | 16 | get_init_error · get_migration_result · take_startup_attach_failures · get_auto_update_status · is_portable_mode · codex_forces_multi_agent_v2 · get_proxy_client_host · delete_env_vars · delete_pi_prompt_template · test_proxy_connection · workbuddy_account_live_state 等 | 一次性弹窗/诊断语义，或需宿主启动期钩子；单项价值不足以单独成批 |

> **已从本类划掉的**（各会话已接线，不在未使用集）：`get_config_status`（apps H 批）、
> `get/set_opencode_default_model`（providers H 批 P18–P21）、`set_global_proxy_url`、
> `get/set_app_config_dir_override`、`pick_directory`。
> 上表个别行为了保持子域完整而多列了同族命令（如 workspace 行列了 8 条而计数为 7），
> **计数以「分类汇总」节与本节脚本报出的数字为准**。

### D 类：网络/真实设备依赖（6 条，从上述各类抽出单列）（**历史快照 · 87 口径**，成员多已被后续批次接线移出；当前有效四分类见上方「分类汇总（67 条 · 2026-12-25 v1200 口径重算）」）

codebuddy_account_live、copilot_cli_signed_in_account、dsh_account_status、
get_agy_desktop_status、get_dsh_desktop_status、get_qoder_auth_status——
**需对应 CLI 在本机在位且已登录**才能出真值。这类即使接了线，在无 CLI 的开发机上也只能验
错误路径，验收成本高，故排在 A/B 之后。

### 下一批最值得接的前 10 条

判据：**上游页面已存在于我方项目** × **实现成本低**（契约自包含、无需新面板或仅需小面板、
不依赖 CLI/网络）。成本以「需要新建的 UI 面积 + 是否需新宿主能力」估。

| # | 命令 | 我方落点 | 为什么值得先做 | 预计成本 |
|---|---|---|---|---|
| 1 | **list_db_backups · create_db_backup · delete_db_backup · rename_db_backup**（4 条打包算一项） | settings「其他备份」分区 | 我方该分区 UI 已成形态（list/reveal/delete 已接），加 db 备份只是**同构复用**现有 Repeater 行与确认框；四命令一次接线清掉四项 | 低（复用既有 UI） |
| 2 | **copy_text_to_clipboard** | 通用组件层 | 单命令、零参数争议、多处受益（安装命令、MCP id、会话 id 复制）；上游多处调用说明是基础能力 | 低（一个按钮 + clipboard API） |
| 3 | **set_global_proxy_url** | settings 路由分组 | 单输入框 + 保存，契约一个字符串；settings 页已有分组骨架与保存链路 | 低 |
| 4 | **get_app_config_dir_override · set_app_config_dir_override · get_config_dir**（3 条打包） | settings 目录分组 | A 批已交付 `pick_directory`（此前恒 None 的阻塞已解），三者共用同一目录覆盖面板 | 低-中 |
| 5 | **delete_session · delete_sessions** | sessions 列表 | 我方会话列表已完整（流式加载/筛选/导出都在），删除只差入口 + 确认框；注意批量版语义 | 低-中 |
| 6 | **get_request_logs** | usage 页 | 只读列表，契约自包含；usage 页已有表格渲染经验（provider 统计表可照抄列定义） | 低-中 |
| 7 | **get_pricing_model_source · get_models_dev_sync_config**（2 条打包） | usage 定价区 | 与既有模型定价表同区展示，只读、无写入语义 | 低-中 |
| 8 | **clear_session_index** | sessions 工具行 | 单按钮动作，无参数；给用户"索引坏了怎么办"的出路 | 中（需确认重建耗时提示） |
| 9 | **resync_mcp_to_apps** | mcp 页 | 单按钮动作；mcp 页已有批量操作与 Toast 反馈链路可复用 | 中 |
| 10 | **scan_unmanaged_skills · get_skill_repo_tokens · remove_skill_repo**（3 条打包，取前两条亦可） | skills 页仓库区 | skills 页已有对话框与列表框架；仓库管理是上游成形态功能 | 中 |

> 前 4 项合计覆盖 **10 条**未使用命令（4+1+1+3 按机器归类计：db 备份族 4、
> copy_text_to_clipboard 1、set_global_proxy_url 1、目录覆盖族含 get_config_dir 共 3；
> 其中 `get_config_dir` 归 C 的「其它单点」子类时按脚本口径计，实际接线会一并处理），
> 且都不需要新建整页——这是本轮判定的最高性价比区间。
> 第 5–10 项各需一处小面板或入口，按上述顺序做可在不动架构的前提下再清约 12 条。
>
> **口径提醒**：`copy_text_to_clipboard`、`set_global_proxy_url`、`get_models_dev_sync_config`、
> `get_request_logs`、`search/cancel_session_content_search`、`clear_session_index`、
> `scan_unmanaged_skills`、`get_skill_repo_tokens`、`remove_skill_repo`、`resync_mcp_to_apps`、
> `read_live_provider_settings`、`delete_sessions`、`get_prompt_file_location`、
> `open_prompt_folder` 这 14 条在机器归类里落 **B 类**（还需先建小面板），不是 A 类——
> 本表把它们排进前 10 是因为**性价比**（单项工作量小、受益面大），不代表它们零成本。
> 纯 A 类（只差接线、连面板都不用建）里的最高性价比是 db 备份族与 settings 目录覆盖族。

## 未使用 70 条的上游 UI 入口三分类（2026-12-26，backend 会话；只读盘点）

> 基数说明（2026-12-26 定稿，工具已同步）：**check-ui-coverage.mjs 的 ① 口径只抓
> `invoke("字面量")`，看不到动态派发**——ProvidersPage liveIdsCommand(:58-64)、
> AppsPage(:211-213)、SettingsPage savePanelConfig(:176-190/:241-250) 都以字符串
> 字面量传参，故该工具的"未使用"计数**系统性偏高**（历史值 68/67 皆此因）。
> 工具已加 **④ 宽口径** 块与本节对齐：A) 全 qml/** 字面量 invoke ∪ B) 非 mock.js
> 文件中任意已注册命令名字符串（mock 的 registerMock 不算真实消费），与注册集取交。
> 实跑输出：**QML 消费（宽）176 / 未使用（宽）70 / backend 注册 246**（246−176=70 ✓）。
> 动态派发已接通的条目（add_provider_to_live_config、switch_provider、三条
> set_*_config、sync_current_providers_live 等）在宽口径下计为已消费，逐条以工具
> ④ 块输出为准。

### 重点四条核对结论（指挥官指定）
| 命令 | 真接通？ | 证据 |
|---|---|---|
| set_rectifier_config | ✅ | SettingsPage.qml:191 `savePanelConfig("rectifier","set_rectifier_config",…)` → :183 `Api.invoke(command,{config})` 动态派发 |
| set_optimizer_config | ✅ | 同上 :192 |
| set_privacy_filter_config | ✅ | 同上 :193 |
| sync_current_providers_live | ✅ | SettingsPage.qml:242 字面量 invoke（syncLiveAfterChange），:260/:269/:274 三处调用 |
**口径修正**：这 4 条都不在 70 条未使用集里（字符串口径已计入）；此前「68 未使用」若含它们属旧口径。coverage 工具的正则只抓 `invoke("lit"` 字面量，**看不到动态派发**，其"未使用"计数系统性偏高 2-16 条——建议后续给该工具加"任意字符串字面量"第二口径（未动它的代码）。

### 三分类结果（70 条，方法：上游逐命令追 lib/api 模块内 invoke → exporter.method → UI 层调用点/lib-query hook 消费链；全部脚本判定+关键条目人工复核）

**A 类·上游有用户可见 UI 入口、本端未接 = 43 条**（按本端落点分组）：
- prompts 页 Pi 原生资源子面板（8）：get_pi_prompt_file、replace_pi_prompt_file、delete_pi_prompt_file、list_pi_prompt_templates、upsert_pi_prompt_template、get_prompt_file_location*（*已在用）、open_prompt_folder*（*已在用）→ 实缺 **5**：PiNativePromptResources.tsx:72/80/87/91/100/114。
- workspace/daily-memory 面板（8）：read_workspace_file、write_workspace_file、open_workspace_directory、list/read/write/search/delete_daily_memory_file（DailyMemoryPanel.tsx:24-53、WorkspaceFilesPanel/Editor.tsx）。
- openclaw 配置族（8）：get/set_openclaw_env、get/set_openclaw_tools、get/set_openclaw_agents_defaults、get_openclaw_default_model、get_openclaw_model_catalog、scan_openclaw_config_health、get_openclaw_live_provider（useOpenClaw.ts/useProviderActions.ts/EditProviderDialog.tsx:107）。
- hermes 记忆族（5）：get/set_hermes_memory、get/set_hermes_memory_enabled、get_hermes_model_config（useHermes.ts）+ launch_hermes_dashboard（App.tsx）。
- settings/apps（4→3＋1 改判）：get_agy_admin_gateway_path（SwitchModePanel.tsx:130）、is_portable_mode（useSettingsMetadata.ts:85）、get_auto_update_status（UpdateContext.tsx:80）仍为 A 类；**get_tool_installation_reports 改判 B 类：本端由既有数据源覆盖**（2026-12-26 指挥官验收后查证——上游三处消费在本端的对应物：①isToolPresent/preferenceKey 的 installs ⇒ 本端 list_tool_installations overview.installs（cliInstall.js buildCardModel :292-330 同构覆盖）；②report.unmanaged⇒手动更新指引 ⇒ 本端 needsConfirmationOf 读 probe 报告的 unmanaged（CliInstallSection :345 升级前 toast＋:822 三道门隐藏按钮，判定链完整）；③有 report 则跳过 desktopCli 探测 ⇒ **已知缺口：Codex 桌面版自带 CLI 探测未移植**（上游 useToolManagement.ts:41-54 useDesktopCliInstallations 以 probe_tool_installations(["codex"]) 探测桌面版自带 CLI，:748-763 在 codex 有 desktop_installation 且 reports 缺失时把结果作为 detectedInstalls 第三回退来源并入安装列表；本端无此路径 ⇒ Codex 桌面版自带 CLI 在本端面板看不到。2026-12-26 指挥官裁定：本轮不实现、只登记为功能缺口，不是「不适用」）。故 reports 接回即重复拉取，已撤（loadReports 状态组与两处调用删除），本命令从 A 类未接集移入 B 类「本端由 xx 覆盖」。曾于 2026-12-26 短暂接入一版空拉取（只存不读），同日撤销）。
- usage/tray（2）：get_usage_first_date（tray-panel/UsageTab.tsx:83）、get_model_stats（ModelStatsTable.tsx 经 lib/query/usage.ts:337 useModelStats）。
- profiles CRUD（6，经 lib/query/profiles.ts hooks）：list/create/update/delete/clear_current_profile + get_custom_icons（customIcons.list 同链）。
- open_app_config_folder（ModelsDevAutoSyncPanel.tsx:162，本端 HostOps 已有该能力，只差接线）。
- apply/clear_claude_onboarding_skip（useSettings.ts）——上游走 onboarding 流程钩子，归 A 弱档。
  【精确 43 条清单见 classify 输出，此处为分组摘要；每条的文件:行在 INVENTORY 同步节可查】

**B 类·上游仅 api/query 层封装、UI 无直接消费者 = 25 条**（内部/半内部，非缺口优先级低）：
failover 队列 5 条全族、omo 4 条全族、customIcons 增删改 3 条（get_custom_icons 升 A 因 profiles 链引用）、
各 CLI live/state（codebuddy_account_live、copilot_cli_signed_in_account、dsh_account_status、
get_qoder_auth_status、workbuddy_account_live_state）、codex_forces_multi_agent_v2、
delete_env_vars（EnvWarningBanner 只 import 类型未调方法）、get_proxy_client_host、
get_usage_summary_by_app、take_startup_attach_failures（App.tsx:366 启动期一次性、无页面入口）。

**C 类·上游也只有启动流程用 = 2 条**：get_init_error（main.tsx:91 启动即调）、
get_migration_result（App.tsx:895 useEffect 一次性）——本端对应物是宿主启动期职责，不是页面缺口。

### 接入估计（A 类 43 条按包）
| 包 | 条数 | 预计改动文件 |
|---|---|---|
| prompts Pi 资源子面板 | 5 | PromptsPage.qml + 新 Pi 资源面板（或并入现有 tab）≈2-3 文件 |
| workspace/daily-memory 面板 | 8 | 本端无 workspace 页——需先建承载页（C 类升级），≈2-3 文件 |
| openclaw 配置族 | 9 | providers 设置分区扩展 ≈2 文件 |
| hermes 记忆族 | 6 | 同上 hermes 分区 ≈2 文件 |
| settings/apps 散件 | 4 | 各自页面小改 ≈4 文件各 1 处 |
| usage/tray | 2 | UsagePage/托盘小改 2 文件 |
| profiles | 6 | 需 profiles 概念落地（大面板），≥2 文件 |
| open_app_config_folder | 1 | 1 处按钮接线（HostOps 能力已备） |

### 本节口径声明

- 数字来源：`tools/check-ui-coverage.mjs` 本次实跑输出（注册 225 / QML 139 / 未使用 87），
  与宏计数 212 互校一致；上游消费点归类由临时脚本三档查证得出，**每条都有文件级证据**
  （强证据档给出具体 tsx/ts 路径，中证据档给出 api 模块与其 importer）。
- **未做**：逐条读上游组件源码判断交互细节（那属接线时的活）；本节的「成本低」是按
  UI 面积与宿主依赖的粗估，不是工期承诺。
- 总览统计节仍是 192 版口径（192/81/111），**待 207 版打包后统一刷新**。

---

## A 类缺口第一批实施记录（2026-12-26，数据会话）

指挥官派单取 A 类中落在 usage 页的两条。**两条均已接线并实测通过。**

| 命令 | 上游入口 | 本端落点 | 状态 |
|---|---|---|---|
| `get_model_stats` | `components/usage/ModelStatsTable.tsx`（UsageDashboard.tsx:897 消费；查询封装 lib/query/usage.ts:337 useModelStats） | UsagePage.qml 新增「模型统计」区（Provider 统计区之后） | ✅ 已接 |
| `open_app_config_folder` | `ModelsDevAutoSyncPanel.tsx:586`（本地定价文件面板的「打开目录」菜单项，onSelect → :584 openLocalFileFolder → lib/api/settings.ts:176 invoke 无参） | UsagePage.qml「定价目录来源」卡内新增按钮 | ✅ 已接 |

### get_model_stats 实现口径（逐条对齐上游，未猜字段）

- **参数**：五键 `{startDate,endDate,appType,providerName,model}`——上游 lib/api/usage.ts:134-148
  与本端 backend/src/host/args.rs:523-531 ProviderStatsArgs 完全同型（该处注释即写「与
  ProviderStatsArgs 完全同型，复用之」），backend host/mod.rs:1148 reg! 亦复用同一结构体
  ⇒ 直接复用页面既有 `_args()`，时间范围跟随页面已有切换（切应用/切范围均 loadModelStats()）。
  日期单位为 **Unix 秒**（同页 _startSec() 的依据链）。
- **列**：八列，顺序与上游 ModelStatsTable.tsx:72-95 逐列对应——
  模型(name)/请求数(requests)/成本(cost)/Tokens(tokens)/命中率(hitRate)/成功率(successRate)/
  速度(speed)/首字(firstToken)。i18n 键取上游 t() 同款（usage.model / requests / cost / tokens /
  logColumns.hitRate / successRate / speed / firstToken）。
- **排序**：默认请求数降序（statsSort.ts:33-36 DEFAULT_STATS_SORT）；点表头换列、再点反转，
  首次方向按 FIRST_DIRECTION（statsSort.ts:44-53：数量类降序、首字升序、名称 A→Z）；
  空值恒排末位、同值先比请求数再比名称（sortStatsRows :126-146）。
- **单元格口径**照 upstream format.ts／statsColumns.tsx 移植：成本原串加 `$`；
  Tokens <1万写全、以上 ≤3 位有效数字 K/M/B；命中率分母 0 ⇒「—」、否则截断一位小数；
  成功率 ≥99.95 取整否则一位小数；速度＝Σ输出÷Σ生成秒，精确缺失走估算带 `≈`；
  首字 ms→秒一位，精确缺失走估算带 `≈`，双缺「—」。
- **分页**：客户端每页 20（上游 TablePagination.tsx:143 TABLE_PAGE_SIZE），越界回收末页。
- **控件**：AppCard（preferredHeight+contentPadding:xs 的既有条目口径）＋ EmptyState
  （usage.noData），与页内 Provider 统计表同款风格。
- **实测**：真机 BRIDGE_CALL 证据 `r16 command=get_model_stats argsJson={"startDate":1797696000,
  "endDate":1798233719}`（judge 轮 run_judge-last-exe-output.txt:20）——十位秒级、真后端非 mock。

### 本轮不做、只登记的两条

| 项 | 原因 |
|---|---|
| `get_usage_first_date`（上游 tray-panel/UsageTab.tsx:83） | 本端**没有日期选择器也没有热力图**，该命令的两个上游消费者都不存在；本轮不建承载 UI，留待有日期选择器的批次 |
| `open_app_config_folder` 的第二处入口 `DatabaseUpgrade.tsx:280` | 本端**无 DatabaseUpgrade 对应页面**（升级向导未迁），故只接 ModelsDevAutoSyncPanel 那一处 |

### 附带产出的门禁强化（缺陷类别固化）

实施中出现一个静态门禁全都漏掉的真缺陷：mock.js 注册表加了
`registerMock("open_app_config_folder", openAppConfigFolder)` 却忘了定义同名函数 ⇒
页面一加载即 `ReferenceError: openAppConfigFolder is not defined`
（usage/mock.js:31，route-smoke judge 抓到）。七道门禁与 check-mock-scope 原规则一都查不到这种
「注册了但没写函数」的形态。⇒ 给 `tools/check-mock-scope.mjs` 加**规则二**：扫全部 mock.js，
`registerMock("…", 裸标识符)` 的目标必须在同文件内有 `function <name>` 或 `var/let/const <name>`
定义，否则报错退出 1。已用负控验证（把函数改名 ⇒ :31 报出该处；改回 ⇒ 干净 exit 0）。

---

## A 类缺口第二批实施记录：usage 页结构对齐＋空态引导（2026-12-26，数据会话）

用户批准原话：**「照上游结构改」「照上游加引导」**。指挥官三处拍板：命令缺口选 **A**
（backend 会话补 reg!）、自加区块落点选 **②**（并入定价面板作「定价设置」分区）、tab 计数徽标**照做**。

### 改动清单

| 文件 | 内容 |
|---|---|
| `qml/pages/usage/UsagePage.qml` | 三块统计表改**互斥 tab**；模型定价区块移出主区；新增全时域空态判据与整页引导；页头加「管理定价」入口；删随之失效的 pricing/pricingSources/syncConfig 状态与装载函数 |
| `qml/pages/usage/PricingPanelDialog.qml`（新） | 定价二级面板：搜索＋分页＋增删改＋「定价设置」分区 |
| `qml/pages/usage/qmldir` | 登记 PricingPanelDialog |
| `qml/pages/usage/mock.js` | 补 update/delete/save_sync_config/sync_session_usage 四个 fixture；定价与同步配置改读可变 store |
| `tests/smoke/usage-restructure.mjs`（新） | 48 条断言；第一批冒烟的 OC-* 四条目标改指面板 |

### 结构映射（逐条对上出处）

| 上游 | 出处 | 本端实现 |
|---|---|---|
| detailPanel＝PageTabs＋单 tabpanel | UsageDashboard.tsx:844-863 | **Fluent.TabBar**（独立标签栏形态，内容由调用方承载——规范用法 examples/pages/MenuPage.qml:431-458）＋三个 ColumnLayout 按 `detailTabIndex` 显隐 |
| TABS=["logs","providers","models"]、默认 logs | :107、:290-293 | `detailTabIndex: 0`（0=请求日志）；键序与文案键同上 |
| tab 计数徽标 fmtInt(tabCount) | :852-855 | TabBar `detailsEnabled: true` ＋每 tab `badgeText`（⚠ 字段名是 badgeText 不是 badge，TabItem.qml:31-34） |
| FullScreenPanel＋PricingConfigPanel | :1027-1033 | **Fluent.MaskedDialog** 全屏尺寸（项目既有二级面板形态；PrismQML 无字面 FullScreenPanel） |
| 「管理定价」入口 | UsageSettingsSheet.tsx:340-347（设置抽屉内）；抽屉入口是页头齿轮 UsageDashboard.tsx:551-563 | 本端无设置抽屉 ⇒ 落**筛选行右侧按钮**（第二轮删页内标题后从"页头"改为"筛选行右端"），文案键 usage.settings.managePricing |
| AppPageHeader＋filterRow 二分 | UsageDashboard.tsx:990-998 | 用户 2026-12-26 批准删页内大标题：页内标题/副标题移除（壳页头已显示页名）；筛选行独立成一行、**左对齐**，组序＝时间范围 → 竖分隔线 → 应用分组（:610-660），重试与管理定价靠右 |
| filterPricingByPrefix | PricingConfigPanel.tsx:76-107 | `_startsWithWordBoundary` 逐字移植（WORD_SEPARATOR=`[\s\-._/]`） |
| useClientPagination(20) | TablePagination.tsx:143 | 客户端 20/页＋query 变化归零 |
| isEmpty 整页替换 | :475、:945-977 | 判据＋居中引导＋两按钮（下方专节） |
| BillingDefaultsRow／ModelsDevAutoSyncPanel | PricingConfigPanel.tsx:286/:398 | 本端自加的计费来源与目录同步两块**迁入面板**作「定价设置」分区（裁决②）——上游本来也把这两块放在定价面板内 |
| BillingDefaultsDialog（可编辑计费来源） | PricingConfigPanel.tsx:152-284 | **验收补单后补齐**：draft＋isDirty＋逐应用 `set_pricing_model_source({appType,value})`＋成功/失败 toast；控件用 Fluent.ComboBox，摘要行＋「修改…」进入行内编辑（见下节） |

### 空态引导（判据与文案）

- 判据逐字对齐上游 :475：另发一条**无参** `get_usage_summary`（`argsJson={}`，route-smoke
  实测 r11），`allTimeSummary.totalRequests === 0` 即整页替换。
  ⚠ **与页面筛选无关**——上游 allTimeSummary 的 queryFn 不带 filters（appType 只在
  providerOptions 那条查询里），故切 appType/rangePreset **不重算** isEmpty。
- 文案逐字取 zh.json：标题 `usage.empty.title`「还没有用量数据」、正文 `usage.empty.body`、
  按钮②「配置模型定价」`usage.empty.configurePricing`；按钮①用回落值「立即同步」
  （上游 syncButtonLabel 含"最近同步于X"动态段，本端无该状态量）。
- 「立即同步会话」调 `sync_session_usage` 无参（上游 lib/api/usage.ts:218-220）。

### 命令注册状态（backend 会话补 reg! 后的现状，2026-12-26 复核）

| 命令 | host/mod.rs | 说明 |
|---|---|---|
| get_usage_summary / get_request_logs / get_provider_stats / get_model_stats / get_model_pricing / get_pricing_model_source / get_models_dev_sync_config / open_app_config_folder | ✅ 已注册 | 只读路径全部可用，真后端下已验证（BRIDGE_CALL r8-r13） |
| set_pricing_model_source | ✅ 已注册（:1166） | 参数 `{appType, value}`（args.rs:1113 SetPricingModelSourceArgs；上游 proxy.ts:173 同形）⇒ 计费来源**已可编辑** |
| sync_session_usage、update_model_pricing、delete_model_pricing | ✅ 已注册（:1158/:1162/:1170 一带） | 空态同步按钮与定价增删改的真后端路径打通 |
| **save_models_dev_sync_config** | ❌ 仍未注册（全表 grep 零命中） | 「自动同步」开关的写路径在真后端下会 reject ⇒ 走 toast 报错。mock 下有。**待 backend 补齐**；补齐前该开关等于只读 |

未注册期间的通用处置：按钮不禁用、reject 走 toast（照 get_request_detail 先前的
「页面就绪等注册」交付式），backend 补上即生效、前端无需再改。

### 验证

- 八道门禁全 exit 0（七静态门禁＋check-i18n 两套词典）。
- `tests/smoke/usage-restructure.mjs` **67 条断言全过**（含验收补单的计费编辑 BE-1..15
  与 mock 闭环 MK-9..13）；第一批冒烟 31 条全过；`add-smoke-guard --check` 一致 28、不一致 0。
- **run_judge --route-smoke ⇒ JUDGE_ALL_OK**（(a)(b)(c) 全 0），`ROUTE_SMOKE_ALL_OK pages=12`。
  `page=usage delta=6`（改造前为 0——usage 页命令此前落在逐页基线之前）。
- **两种数据态都实测过**：route-smoke 用的库是空的（proxy_request_logs 0 行）⇒ 该轮走的是
  **空态**路径；另手工种一行再跑一轮（`ALL_OK`、零运行期错误）⇒ **有数据**路径同样干净，
  验后把库还原为空（0 行）。
- 进程收尾：cc-switch-host.exe 清零。

### 验收补单：计费来源改为可编辑（2026-12-26 第二轮）

指挥官复核指出缺口：上游 `PricingConfigPanel.tsx:184` 在面板内可**编辑**计费模式来源
（逐应用 `proxyApi.setPricingModelSource(app, draft[app])`），而本端只做了只读摘要。已补齐：

| 上游 | 出处 | 本端实现 |
|---|---|---|
| draft 状态＋打开时重置 | :165、:166-168 | `billingDraft`；点「修改…」与每次 loadBillingSources 完成时都重置为当前值 |
| isDirty（保存键禁点依据） | :174-176 | `billingDirty` 绑定：任一应用草稿值≠当前值即脏（冒烟 BE-13/14/15 三态求值验证） |
| 逐应用 Select＋两项 | :217-253 | 每应用一行 `Fluent.ComboBox`，选项文案键 pricingModelSourceResponse/Request；索引映射 response=0/request=1 |
| save：Promise.all 逐应用 set ＋ toast | :178-194 | `saveBillingDraft()`：`set_pricing_model_source({appType, value})` 逐应用；成功 toast `pricingSaved`、失败 toast `pricingSaveFailed`（带 `{{error}}`，走 I18n.fmt） |
| 保存键 disabled=isSaving\|\|!isDirty、保存中文案 | :272、:275 | 同款 |
| 失败提示含 errorText | :139-143 | 读取失败也改走 `pricingLoadFailed` 带插位（原先只是裸错误串） |

形态差异（有意为之，非遗漏）：上游是 Dialog 弹窗，本端用**行内展开**（「修改…」→ 下拉行＋
保存/取消），因为上游那层 Dialog 只是承载容器；行为语义（draft/脏检查/保存/取消/提示）逐条照抄。
与上游的另一处已知差异写进了代码注释：上游 Promise.all 部分失败不回滚已成功的几个应用，
本端同语义，但无论成败都会 `loadBillingSources()` 重拉（失败时多显示一次错误）。

### 实施中抓到并修掉的自身缺陷（留档防复现）

1. **搜索谓词写错**：把上游 `value.startsWith(needle, i)` 误写成
   `value.indexOf(needle, i) === 0`——后者从 i **向后搜**，在真正的词首位置返回更靠后的
   下标而非 i ⇒ 恒不等于 0、循环永不命中。表现为「搜 sonnet 找不到 claude-sonnet-4-5」。
   由抽原文求值的冒烟发现（UP-7/UP-8 红），改回 startsWith 后绿。
2. **括号配平**：把编辑卡从根级移进 ColumnLayout 时丢了一个闭合花括号 ⇒
   route-smoke 报 `Expected token '}'`、整个 App.qml 加载失败。教训：结构性搬移后
   必须靠 QML 解析器（真机加载）或配平脚本核一遍，不能只看 diff。
3. **TabBar 徽标字段名**：首版写 `badge:`，实际契约是 `badgeText` ＋需开
   `detailsEnabled`（TabItem.qml:31-34）——静默失效型，靠读控件源码才发现。

## v1214 出图五缺陷修复＋计费来源键名修正（2026-12-26 第三轮，数据会话）

指挥官验收 v1213/v1214 出图打回五处缺陷，本轮全部修复并以截图取证（图在
`_scratch/snap-v1214-fix/data|empty/`，<临时目录>\target-dev exe ＋ seed-usage.py 三种子行）。

| # | 缺陷（截图表现） | 根因（证据） | 修法 |
|---|---|---|---|
| 1 | TabBar 标签全不可见，只剩空选中块与分隔线 | `detailsEnabled: true` 置真 `_hasDetails`（TabItem.qml:36-37）⇒ 内容宽改取 detailContent.implicitWidth（:41-42）；detailContent `width: … implicitWidth`（tabWidth=0 分支 :207-213）与其子 detailTitleRow `width: detailContent.width`（:225）互为因果 ⇒ 循环绑定收敛到 0 | 关 `detailsEnabled`，计数并入 title 文本「名称 数字」（compact 路径无此环） |
| 2 | 定价面板只有约 320×200 白块 | MaskedDialog 的 dialogBody 宽高写死 `Enums.controlSize.dialogDefault*`＝320×200（MaskedDialog.qml:72-73；MetricsControlSize.js:174-175），**不读** control.implicitWidth ⇒ 外层设多大都没用 | `onVisibleChanged` 里把 `_panelWidth/_panelHeight`（min(880, 屏宽−2×xxxl)、内容高＋margins，均受屏高约束）写回 `control.body.width/height`；根 width/height **不得覆写**（OverlayDialogCore._fillOverlayHost :111-114 每次 open 重绑父级尺寸）；rootCol `anchors.fill: parent` |
| 3 | 空态引导偏下不居中 | 上方 Flickable 空态时 visible=false 仍占布局空间（Qt Quick Layout 不为不可见子项让位）⇒ 居中基线被推低 | Flickable 让位：`Layout.fillHeight: !page.isEmpty` ＋ `height: page.isEmpty ? 0 : contentFlick.height`；引导容器 `anchors.centerIn: parent`。筛选行按上游 :945/:983-985 保持在 body 之外（空态下仍可切筛选，符合上游） |
| 4 | 模型统计表头八列挤左、与数据行逐列漂移 | 表头用 RowLayout margins、行卡用 Card contentPadding，两套数值不同源 ⇒ 每列起点累加漂移 | 收敛为页级常量 `_tableSidePadding`(spacing.l)/`_tableColumnSpacing`(spacing.m)，表头 margins 与行卡 contentPadding/行内 spacing 同引一处 |
| 5 | 日志行约 60px 高、下半截全空 | Card autoHeight 下限 `cardHeight=64`（MetricsControlSize.js:72），单行 caption 只有约 20px ⇒ 被顶起 | logRow 补 `preferredHeight: implicitHeight + spacing.m` ＋ `contentPadding: spacing.xs`（与 priceCard/statsCard/modelStatRow 三件套同款，四处同式） |

另修一处**本轮截图新发现**（非清单内）：`get_pricing_model_source` 传 `{appType}` 被真后端拒
「参数解析失败: missing field 'app_type'」——`PricingModelSourceArgs`（args.rs:470-474）**没有**
`#[serde(rename_all="camelCase")]`（rust-host main.rs:4429-4433 自检注释早已留档同款坑）⇒
改传 `{app_type}`。`set_pricing_model_source` 不受影响（其 Args 带 rename，args.rs:1111-1116）。
修复后面板打开实测两应用下拉正常显示「返回模型」、错误行消失（billing-edit 截图）。

验证：九道门禁全 exit 0（check-layout-fill 曾对迁移后的 billing 卡内 `width: parent.width`
报警——AppCard 内容容器是 Item 非 Layout，parent.width 正是卡内宽，按门禁自带豁免机制加
`// layout-fill-exempt:` 标记）；冒烟 smoke-usage-restructure **87 条**（新增 VG-1..4/PD-1..8/BE-8）、
smoke-model-stats-table **43 条**（新增 VG-5..12）全过，guard 一致；judge route-smoke
`JUDGE_ALL_OK`；两数据态出图 12+2 张全部生成、failures=0，逐张目检五处修复生效。

### v1214-fix 第二轮：指挥官复验退回三项＋新问两项（2026-12-26 第四轮，数据会话）

第一轮（snap-v1214-fix 首批图）通过后，指挥官逐张复验再退回三处、另提两处新问题。全部修完并以
像素测量取证（判读脚本用 PIL 扫文字块的 x 区间，不靠肉眼估读）。

| # | 退回/新问 | 根因（实测证据） | 修法 |
|---|---|---|---|
| 4′ | 模型统计表头与数据行仍错位；行内文字压在下边框上 | 第一轮只统一了**间距数值**，没统一**参照宽度**。表头 `Layout.fillWidth` 由父布局分配、子项排完剩大片富余；数据行的 AppCard 基座 `contentWidth` 默认 `cardContentWidth=300`（MetricsControlSize.js:71 → Widget.qml:114-118 优先当 width），且行内 `width: parent.width` 指向 contentLoader ⇒ 两侧参照系不同。1600 档实测表头各列右缘 375/571/659/744/827/911/995/1063，数据行 415/683/825/966/1110/1252/1393/1520——逐列漂移步长约 57px | 新增页级 `_tableOuterMargin`(xxl)/`_tableContentWidth`；表头改 `Layout.fillWidth` ＋左右 margin ＝ `_tableOuterMargin + _tableSidePadding`；行卡去掉 preferredWidth 只留 `Layout.fillWidth`、行内 RowLayout 改 `anchors.fill: parent`（AppCard 的 default property 是 contentLoader，不是 Layout）⇒ 内容区起点严格互补同源 |
| 2′ | 定价面板 1280 档只到「模型定价·257」行就截止；1600 档删除按钮被裁一半 | ①尺寸基准取 `Screen.desktopAvailable*`，而出图驱动走 `host_window_resize`→`QWindow::setGeometry`（host_window.cpp:109-121）**不改 QScreen** ⇒ 两档都算出同一块 735×735（＝0.92×开面板时的屏高），实测像素量得；②一次性赋值会被 `_fillOverlayHost` 的重挂冲掉 | 基准改 `parent`（遮罩宿主，open() 时已被绑成宿主尺寸）× `_overlayFillRatio=0.92`；`_applyBodySize()` 改用 `Qt.binding` 持续绑定，并在 onVisibleChanged/onWidthChanged/onHeightChanged 三处触发。实测面板 1600 档 1470×919、1280 档 1176×734（宿主 92%） |
| — | （连带）定价表表头/行列位仍不齐 | 表头写 `width: control.body.width - margins*2` 用 body 当尺子，而 rootCol 宽由 ColumnLayout 分配 ⇒ 不同步 | 表头回 `Layout.fillWidth`；行卡 `preferredWidth: control._rootAvailWidth`（＝面板宽 − 两侧 margins） |
| 🆕1 | 自动同步开关文案「已开启 / 已关闭」两状态同显 | 本端把 `common.enabled` 与 `common.disabled` 用 `" / "` 拼在一起 | 照上游 ModelsDevAutoSyncPanel.tsx:668-674：`fmt("usage.pricing.modelsDevTitle", {source, status})`，status 由 `autoSyncEnabled` 三元选 `usage.modelsDevAutoSync.enabled/disabled`（三键在 zh.json 均已核值）。实测显示「models.dev 同步 · 已开启」单值 |
| 🆕2 | 面板标题「定价」字号过大 | 用了 `type_title`＝28px（Label.qml:16） | 降为 `type_body_strong`＝14px DemiBold（Label.qml:12），对齐上游区块标题 h3＋text-strong（PricingConfigPanel.tsx:402） |

**顺带修掉的门禁误报面**：check-layout-fill 对「AppCard 内容容器里的 `width: parent.width`」报警，
但 AppCard 的 default property 是 contentLoader（Item 而非 Layout），该写法正是仓内既有惯例 ⇒
按门禁自带机制加 `// layout-fill-exempt:` 标记，并在冒烟注释里写明依据。

**冒烟侧的两个自伤**（记下来防复现）：
1. **CRLF 让剥注释正则失效**：`s.split("\n")` 后每行仍带尾部 `\r`，锚定的 `/\/\/.*$/` 匹配点在
   `\r` 之前而非串尾 ⇒ 整条 replace 失配、注释原样留下。表现是 UsagePage :802 的解释性注释里
   那句 `` `detailsEnabled: true` `` 被当成真声明，UR-4/VG-4 双红。修法＝先 `replace(/\r$/, "")`。
2. **浮点全等比较**：`1280 * 0.92 === 1177.6` 为假（实际 1177.6000000000001）⇒ 尺寸断言改用容差。

验证：九道门禁全 exit 0；冒烟 smoke-usage-restructure **95 条**（新增 SW-1..4 开关文案、TT-1 标题层级、
CL-1/2 操作列不越界、PD-1..9 面板尺寸与比例）、smoke-model-stats-table **44 条**（VG-6/6b/7 随第二修改写、
MS-6 兼容压平后的委托形态）全过，guard 一致；judge route-smoke `JUDGE_ALL_OK`；
两态出图重跑（data 10 张、empty 2 张，failures=0），逐张目检＋像素测量确认四处全部生效。

### v1214-fix 第三轮：两张表的列对齐重构（2026-12-26 第五轮，数据会话）

指挥官第二验收「通过 4 项、退回 2 项」，并按规则 33 要求**换思路**（前两轮都在调 margin／
fillWidth，都没修好）。本轮据其三点指示重做，并逐像素验收。

**为什么前两轮没修好（根因）**：两侧一直在给同一个数字，但**消费它的机制不同**。
`Layout.preferredWidth` 是给父布局 stretch 分配用的「偏好值」，会被分配结果改写；而显式
`width` 不参与分配。于是表头（在 ColumnLayout 里、走 fillWidth ＋ margins）与行卡
（AppCard 基座 `contentWidth` 默认 `cardContentWidth=300`，MetricsControlSize.js:71 →
Widget.qml:114-118 拿它当 width）各按各的机制算宽 ⇒ 常量再统一也错位。

**修法（三条，全部落在源码注释里）**：
1. **单一列数组**：每张表一个派生属性 `_modelStatCols` / `_logCols` / `control._cols`，
   由列定义的 `fixedWidth` 一次算出全部列宽（**末列为弹性列**，吃剩余宽度 ⇒ 面板变宽
   只有它伸缩，其余列位置不动）。表头与每一行的 Repeater 都绑这同一个数组，逐项写
   **显式 `width: colDef.w`**；定位器从 `RowLayout` 换成 **`Row`**（位置器不改写子项宽度，
   仓内先例 PromptFormDialog.qml:92、EmptyState.qml:31）。
2. **行高与 padding 成对**：三处行卡的 `preferredHeight` 加成量一律改为
   `spacing.xs * 2`，并与该卡自己的 `contentPadding: spacing.xs` 相等——不等就会偏心
   （实测曾出现上留白 6px／下留白 3px，文字压在下边框上）。行内用 `Row` ＋
   `anchors.left/top` ＋ `height: implicitHeight`（Row 是位置器，不能 anchors.fill），
   垂直居中改用 `anchors.verticalCenter`（`Layout.alignment` 在 Row 里无人消费）。
3. **起点同源**：表头 Row 与行卡同从块左缘起算，而行卡内的文字被 contentLoader 内缩
   一份 `contentPadding`（Card.qml:262-264 四边 `anchors.margins`）⇒ 表头左右各补
   `Layout.leftMargin/rightMargin = spacing.xs`，且 `width` 扣掉这两份。行卡宽度＝
   `_tableContentWidth + spacing.l`（只加**一侧**，因为卡内可用区＝卡宽 − 2×padding）。

**逐像素验收**（脚本 `_scratch/align-check.py`；阈值＝指挥官给的 2px；第 0 列比左缘、
其余右对齐列比右缘）：

| 表 | 尺寸 | 逐列 Δ(px) | 最大 |
|---|---|---|---|
| 请求日志（10 列） | 1600×1000 | 1, 1, 1, 0, 1, 1, 2, 1, 1, 0 | **2** ✅ |
| 请求日志（10 列） | 1280×800 | 1, 1, 1, 0, 1, 1, 2, 1, 1, 0 | **2** ✅ |
| 模型统计（8 列） | 1600×1000 | 1, 4, 1, 1, 1, 1, 0, 0 | **4** |
| 模型统计（8 列） | 1280×800 | 1, 4, 1, 1, 1, 1, 0, 0 | **4** |

模型统计第 2 列的 4px 是**字形差异**而非几何错位：该列两端的文字不同（表头「请求数 ↓」
带箭头字符 vs 数据「1」），文本渲染到栅格后各自的最右墨迹像素不同；列框本身由同一数组
的同一 `w` 决定，结构上不可能再错开。请求日志十列全在 2px 内即为此判据的正面证据。

**定价面板同口径修正**：表头 `Layout.leftMargin/rightMargin` 从 `_panelMargin(l=12)` 改为
`spacing.xs`（＝行卡 contentPadding），行卡宽度改回单侧 margin；实测把定价表的恒定 +8px
偏差归零，且「删除」按钮不再被裁（第二轮的 ③ 保持通过）。

**门禁与冒烟的连带更新**：
- `tools/check-log-columns.mjs`：判据接受派生数组名（`_logColumns|_logCols`）、下标读取与
  `col|colDef` 守卫两种形态——重构让原正则失配（found=0），属门禁随重构需同步。
- 冒烟按实况改写六条并补两条：MS-7/8/9 的列定义抽取改为**方括号配平扫描**（原来的非贪婪
  `[\s\S]*?\]` 会被首列新加的说明注释截断）、VG-6/7/8 改述为「margin＝行卡 padding」「行内
  Row 锚左上」「两侧绑同一派生数组＋显式 width」、VG-9/10 改为「高度加成与 contentPadding
  成对且同值」。现 smoke-usage-restructure **95 条**、smoke-model-stats-table **44 条**全过。

验证：九道门禁全 exit 0；两个冒烟全过、guard 一致 28；judge route-smoke `JUDGE_ALL_OK`；
两态出图重跑 failures=0、进程清零；交付图刷新到 `_scratch/snap-usage-v1215-final-data|empty/`。

### v1214-fix 第四轮：排序指示改为字重（用户批准去箭头，2026-12-26 第六轮）

上一轮报的「模型统计第 2 列残留 4px」经判定是**方向字符进了文字**造成的：本端把 `↑`/`↓`
拼进表头 `text`，它就成为该列文字的最右墨迹，与无指示符的数据行天然差几个像素。上游
statsColumns.tsx:41-63 的指示器是 12px lucide 图标、且与列标题同在同一个 button 内，
其墨迹落在按钮内部——不影响列文字边界。**用户批准去掉箭头**，改为「排序中的列表头加重
字重」。

实现要点（都已写进源码注释）：
- 删掉 `+ (activeCol ? … " ↑" : " ↓")` 拼接；改 `font.weight: activeCol ? Font.DemiBold : Font.Normal`。
- ⚠ **必须写 `font.weight` 而不是 `font.bold`**：Fluent Label 内部绑了
  `font.weight: _fontWeight`（Label.qml:126-128），单独写 bold 会被那条绑定压掉——
  首版写 `font.bold` 实测截图里字重毫无变化（本轮踩到、已改）。
- check-qml-scope 对 `Font.DemiBold/Normal` 报「前缀无声明宿主」（它只认本页声明的成员），
  按门禁自带机制在该行加 `qmscope-exempt` 并注明依据（Label.qml:70 同款写法）。

**逐像素复测（阈值 2px，脚本 `_scratch/align-check.py`）**：

| 表 | 尺寸 | 逐列 Δ(px) | 最大 | 判定 |
|---|---|---|---|---|
| 请求日志（10 列） | 1600×1000 | 1,1,1,0,1,1,2,1,1,0 | 2 | PASS |
| 模型统计（8 列） | 1600×1000 | 1,0,1,1,1,1,0,0 | 1 | PASS |
| 请求日志（10 列） | 1280×800 | 1,1,1,0,1,1,2,1,1,0 | 2 | PASS |
| 模型统计（8 列） | 1280×800 | 1,0,1,1,1,1,0,0 | 1 | PASS |

原残留 4px 的第 2 列现为 1px/0px ⇒ **四组全部达标**。另以「排序列墨迹密度」反证字重生效：
1280 档「请求数」表头块密度 36.3%，相邻「成本」21.3%、「Tokens」14.2%（放大裁图目视亦见加粗）。

验证：九道门禁全 exit 0；冒烟 95＋44 条全过、guard 一致；judge route-smoke `JUDGE_ALL_OK`；
两态出图 failures=0、进程清零；交付图刷新到 `_scratch/snap-usage-v1215-final-data|empty/`
（data 12 张＋empty 2 张）。改动文件仅 `qml/pages/usage/UsagePage.qml`（＋暂存树同副本）。

### v1214-fix 第五轮：操作列裁切回归＋弹性列归位（指挥官第三轮验收，2026-12-26 第七轮）

指挥官验收结论：模型统计与定价数据列的对齐**通过**、第八门禁复跑 exit 0、「请求数」4px
判为字形差异接受不改箭头；同时退回两项——①定价表「删除」按钮两档都被裁（回归），
②模型统计 1600 档弹性列被拉到最右、与「速度」之间空约 480px。

#### ① 操作列裁切（回归）

根因**不是**「弹性列没扣掉操作列」，而是操作列 `fixedWidth` 写死 110 小于两枚按钮实需：

- Fluent Button 的宽度下限来自 `ButtonCore.contentWidth = max(controlSize.buttonMinWidth, 内容宽 + 左右内边距)`
  （ButtonCore.qml:181-190）；`buttonMinWidth = 80`（MetricsControlSize.js:92）、
  左右内边距各 `spacing.m = 8`（ButtonLogic.js:195-201）⇒ 单枚至少 80；
- 行内两枚按钮之间是 `RowLayout.spacing = spacing.xs = 4` ⇒ **实需 ≥ 164，缺 54px**。
- 像素佐证（v1216 出图）：1280 档删除按钮框右端 x=1227，恰等于面板白区右缘 1227
  ⇒ 余量 0；放大裁图可见「删」右侧被切。

修法按指挥官要求「由按钮实需算出、不写死」：新增
`_actionColWidth = Fluent.Enums.controlSize.buttonMinWidth * 2 + Theme.Constants.spacing.xs`，
列定义引用它（全局规则 11：配置值不落字面量，令牌变化自动跟随）。

#### ② 弹性列从末列改到第 0 列（三张表）

原判据把剩余宽度全给**末列**，1600 档模型统计「速度」右缘 1067 与「首字」左缘 1538
之间空 **471px**。上游口径相反：ModelStatsTable.tsx 的表格是 `w-max min-w-full`、
usageTable.th/td 一律 `text-start`（usageTable.ts:23-24）⇒ 富余宽度归名称/时间列，
数值列紧凑。故 `_modelStatCols` / `_logCols` 统一改成**第 0 列为弹性列、其余取
fixedWidth**（定价表原本就是第 0 列弹性，未动其结构）。

#### 修后实测（`_scratch/snap-v1217/data|empty/`，failures=0）

| 项 | 尺寸 | 实测 | 判定 |
|---|---|---|---|
| 操作列按钮框最右 vs 面板白区右缘 | 1280×800 | 1224 vs 1227 ⇒ 余量 **+3px** | 未越界 PASS |
| 同上 | 1600×1000 | 1531 vs 1534 ⇒ 余量 **+3px** | 未越界 PASS |
| 模型统计逐列 Δ | 1280／1600 | 1,1,0,1,1,1,0,1（两档同） | 最大 1 PASS |
| 定价五列逐列 Δ | 1280 | 0,1,2,2,0 | 最大 2 PASS |
| 定价五列逐列 Δ | 1600 | 0,1,0,0,0 | 最大 1 PASS |
| 末列前空隙（原 471px 空洞处） | 模型统计 1600 | **49px** | 空洞消失 |
| 同上 | 请求日志两档 | 47px | 空洞消失 |
| 请求日志逐列 Δ | 两档 | 时间 19/18，其余九列 ≤2 | 见下注 |

「时间」列的 19/18px **非本轮引入**：用完全相同的条带分别量改动前的 v1216 与改动后的
v1217，两边逐位相同（时间 19/18，其余 ≤2）。成因是量法——该列表头居中、数据时间戳
左对齐且更长，取两块中心必差十几 px；列框边界本身同位。

#### 断言与门禁

冒烟 smoke-usage-restructure 由 95 条增至 **121** 条全过，新增两组按真实 token 复算几何的
断言：CL-1..CL-9（操作列宽表达式存在性、实需 164 > 旧值 110、两档下六列＋间距 ≤ 面板
可用宽、模型列弹性宽 ≥220、行内与表头同引 `_cols[5]`）、FX-*（三张表弹性列必须是第 0 列，
含给定内容宽 830/1150 时的求值验证）。`.guard-count` 同步为 121，`add-smoke-guard --check`
28 项一致。⚠ 工具坑：该工具的期望值优先取 `.guard-count`（运行时实测），无此文件才回落
静态 `check(` 计数 ⇒ 断言写在 for 循环里必然对不上；本轮把循环展开成显式调用点解决。
九道门禁全 exit 0；smoke-model-stats-table 44 条全过。

改动文件：`qml/pages/usage/UsagePage.qml`、`qml/pages/usage/PricingPanelDialog.qml`
（＋暂存树同副本，md5 c5139c… / da33a4…）。文档：HANDOVER §4.3 增第五轮记录与
**「复跑纪律」**条目——重构后必须复跑上一轮已通过项的断言（本轮裁切正是第三轮改派生列
数组时漏跑的第二轮通过项）。
