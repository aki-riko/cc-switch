# backend 命令清点（INVENTORY）
> 生成日期：2026-12-23。数据来源：`backend/src/lib.rs` `generate_handler!`（第 1650–2077 行）逐条解析；每条命令的源文件/行号/State/Tauri 依赖由脚本从函数签名提取。**未编译验证**；数字复核命令见文末。
## 总数
- `generate_handler!` 实际注册 **385** 个条目：**377 个 `commands::*` + 5 个 `tray_panel::*` + 2 个 `tray::*` + 1 个 lib.rs 本地 `update_tray_menu`**。无重名。任务简报中的「378」与实测 385 的差异源于口径；本表以实际解析为准。
## 统计汇总

### 按优先级

| 优先级 | 数量 |
|---|---|
| P0 | 22 |
| P0* | 5 |
| P1 | 50 |
| P2 | 308 |

> P0=CONTRACT §4；P0*=本会话补充判断（providers/settings 基础所需，说明见下文分批计划）；P1=Sessions/MCP/Prompts/Skills 页；P2=其余（运维/更新/同步/各 CLI 账号页）。
### 按 State 类型组合

| State 组合 | 数量 |
|---|---|
| (无 State) | 184 |
| AppState | 144 |
| KimiOAuthManager | 7 |
| QoderAuthState | 6 |
| AppState + SkillServiceState | 5 |
| CopilotAuthState | 5 |
| SkillServiceState | 3 |
| AgyAccountState | 3 |
| DesktopApps | 2 |
| AgyAccountState + AppState + ClaudeAccountState + CodebuddyAccountState + CodexOAuthState + CopilotAuthState + WorkBuddyAccountState + XaiOAuthState | 2 |
| AgyAccountState + AppState | 2 |
| WorkBuddyAccountState | 2 |
| AppState + WorkBuddyAccountState | 2 |
| CodebuddyAccountState | 2 |
| AppState + CodebuddyAccountState | 2 |
| AppState + CopilotAuthState + XaiOAuthState | 1 |
| AppState + CodexOAuthState | 1 |
| CodexOAuthState | 1 |
| XaiOAuthState | 1 |
| AppState + XaiOAuthState | 1 |
| AppState + QoderAuthState | 1 |
| AppState + CopilotAuthState | 1 |
| AgyAccountState + AppState + CopilotAuthState | 1 |
| AgyAccountState + ClaudeAccountState + CodebuddyAccountState + CodexOAuthState + CopilotAuthState + XaiOAuthState | 1 |
| AgyAccountState + AppState + ClaudeAccountState + CodebuddyAccountState + CodexOAuthState + CopilotAuthState + XaiOAuthState | 1 |
| AgyAccountState + ClaudeAccountState + CodebuddyAccountState + CodexOAuthState | 1 |
| AgyAccountState + AppState + ClaudeAccountState + CopilotAuthState + XaiOAuthState | 1 |
| ClaudeAccountState | 1 |
| AppState + KimiOAuthManager | 1 |

### 按 Tauri 依赖（参数签名级；一命令可多项）

| 依赖 | 命令数 |
|---|---|
| State | 201 |
| AppHandle | 68 |
| Channel | 2 |
| Window | 1 |

> `AppHandle`=需 Tauri AppHandle；`State`=有 `tauri::State<'_, T>`；`Window`=窗口句柄；`Channel`=流式回调（Phase 2）；`Runtime泛型`=`<R: tauri::Runtime>`。函数体内的 emit/插件调用未计入本表（B4 统一处理）。
## 逐条清单

模块=`commands/mod.rs` 子模块；位置=相对 `backend/src/` 的文件:行；State/Tauri 列为签名解析结果。
### `commands` · backend/src/app_store.rs（Store/路径覆盖，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_app_config_dir_override` | app_store.rs:25 | P0 | — | AppHandle |

### `commands` · backend/src/codebuddy_config.rs（codebuddy_config，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_provider` | codebuddy_config.rs:286 | P0 | — | AppHandle |
| `get_providers` | codebuddy_config.rs:111 | P0 | AppState | AppHandle、State |

### `commands` · backend/src/commands/config.rs（全局/按应用配置，9 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_agy_admin_gateway_path` | commands/config.rs:207 | P2 | — | — |
| `get_agy_desktop_status` | commands/config.rs:191 | P2 | — | — |
| `get_config_dir` | commands/config.rs:216 | P0 | — | — |
| `get_config_status` | commands/config.rs:12 | P0 | AppState | State |
| `get_dsh_desktop_status` | commands/config.rs:198 | P2 | — | — |
| `is_desktop_app_installed` | commands/config.rs:171 | P2 | — | — |
| `open_app_config_folder` | commands/config.rs:300 | P0 | — | AppHandle |
| `pick_directory` | commands/config.rs:269 | P0 | — | AppHandle |
| `reveal_app_log_file` | commands/config.rs:315 | P2 | — | — |

### `commands` · backend/src/commands/misc.rs（杂项(工具发现/更新/窗口等)，21 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `check_for_updates` | commands/misc.rs:84 | P2 | — | AppHandle |
| `copy_text_to_clipboard` | commands/misc.rs:68 | P2 | — | — |
| `get_init_error` | commands/misc.rs:32 | P0 | — | — |
| `get_install_manager_availability` | commands/misc.rs:1102 | P2 | — | — |
| `get_migration_result` | commands/misc.rs:141 | P0 | — | — |
| `get_official_claude_desktop_installation` | commands/misc.rs:3066 | P2 | — | — |
| `get_official_workbuddy_installation` | commands/misc.rs:3072 | P2 | — | — |
| `get_preferred_tool_installation` | commands/misc.rs:2978 | P2 | — | — |
| `get_skills_migration_result` | commands/misc.rs:148 | P2 | — | — |
| `get_tool_installation_reports` | commands/misc.rs:2860 | P2 | — | — |
| `get_tool_installation_updates` | commands/misc.rs:604 | P2 | — | — |
| `get_tool_versions` | commands/misc.rs:441 | P2 | — | — |
| `is_portable_mode` | commands/misc.rs:127 | P0* | — | — |
| `list_tool_installations` | commands/misc.rs:2838 | P2 | — | — |
| `open_external` | commands/misc.rs:59 | P0 | — | AppHandle |
| `open_portable_update_download` | commands/misc.rs:114 | P2 | — | AppHandle |
| `prepare_tool_uninstall` | commands/misc.rs:564 | P2 | — | — |
| `probe_tool_installations` | commands/misc.rs:2662 | P2 | — | — |
| `run_tool_lifecycle_action` | commands/misc.rs:1463 | P2 | — | AppHandle |
| `set_preferred_tool_installation` | commands/misc.rs:2987 | P2 | — | — |
| `set_window_theme` | commands/misc.rs:3149 | P2 | — | Window |

### `commands` · backend/src/commands/provider.rs（供应商管理，30 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_custom_endpoint` | commands/provider.rs:1001 | P2 | AppState | State |
| `add_provider_to_live_config` | commands/provider.rs:205 | P0 | AppState | State |
| `delete_provider` | commands/provider.rs:192 | P0 | AppState | State |
| `delete_universal_provider` | commands/provider.rs:1114 | P2 | AppState | AppHandle、State |
| `ensure_claude_desktop_official_provider` | commands/provider.rs:439 | P2 | AppState | State |
| `ensure_grokbuild_official_provider` | commands/provider.rs:452 | P2 | AppState | State |
| `get_claude_desktop_default_routes` | commands/provider.rs:378 | P2 | — | — |
| `get_claude_desktop_status` | commands/provider.rs:370 | P2 | AppState | State |
| `get_current_provider` | commands/provider.rs:1652 | P0 | AppState | State |
| `get_custom_endpoints` | commands/provider.rs:988 | P2 | AppState | State |
| `get_opencode_default_model` | commands/provider.rs:1164 | P2 | — | — |
| `get_opencode_live_provider_ids` | commands/provider.rs:1158 | P2 | — | — |
| `get_provider_editor_view` | commands/provider.rs:158 | P0 | — | AppHandle |
| `get_universal_providers` | commands/provider.rs:1073 | P2 | AppState | State |
| `get_unreadable_providers` | commands/provider.rs:56 | P0 | AppState | State |
| `import_claude_desktop_providers_from_claude` | commands/provider.rs:384 | P2 | AppState | State |
| `import_default_config` | commands/provider.rs:358 | P0 | AppState | State |
| `import_opencode_providers_from_live` | commands/provider.rs:1148 | P2 | AppState | State |
| `queryProviderUsage` | commands/provider.rs:599 | P2 | AppState、CopilotAuthState、XaiOAuthState | AppHandle、State |
| `read_live_provider_settings` | commands/provider.rs:974 | P2 | — | — |
| `remove_custom_endpoint` | commands/provider.rs:1015 | P2 | AppState | State |
| `remove_provider_from_live_config` | commands/provider.rs:220 | P0 | AppState | State |
| `set_opencode_default_model` | commands/provider.rs:1169 | P2 | — | — |
| `switch_provider` | commands/provider.rs:262 | P0 | — | AppHandle |
| `sync_universal_provider` | commands/provider.rs:1131 | P2 | AppState | AppHandle、State |
| `testUsageScript` | commands/provider.rs:945 | P2 | AppState | State |
| `test_api_endpoints` | commands/provider.rs:980 | P2 | — | — |
| `update_provider` | commands/provider.rs:844 | P0 | — | AppHandle |
| `update_providers_sort_order` | commands/provider.rs:1034 | P0 | AppState | AppHandle、State |
| `upsert_universal_provider` | commands/provider.rs:1097 | P2 | AppState | AppHandle、State |

### `commands` · backend/src/commands/settings.rs（设置与全局配置，23 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `check_app_update_available` | commands/settings.rs:559 | P2 | — | AppHandle |
| `codex_forces_multi_agent_v2` | commands/settings.rs:347 | P2 | — | — |
| `download_app_update` | commands/settings.rs:544 | P2 | — | AppHandle |
| `get_auto_update_status` | commands/settings.rs:534 | P2 | AppState | State |
| `get_codex_session_compression` | commands/settings.rs:356 | P2 | — | — |
| `get_codex_sessions_disk_usage` | commands/settings.rs:376 | P2 | — | — |
| `get_log_config` | commands/settings.rs:828 | P2 | AppState | State |
| `get_optimizer_config` | commands/settings.rs:792 | P2 | AppState | State |
| `get_privacy_filter_config` | commands/settings.rs:808 | P2 | AppState | State |
| `get_rectifier_config` | commands/settings.rs:776 | P2 | AppState | State |
| `get_settings` | commands/settings.rs:1276 | P0 | — | — |
| `has_codex_unify_history_backup` | commands/settings.rs:340 | P1 | — | — |
| `install_update_and_restart` | commands/settings.rs:436 | P2 | — | AppHandle |
| `restart_app` | commands/settings.rs:413 | P2 | — | AppHandle |
| `restore_codex_unified_history` | commands/settings.rs:387 | P1 | — | — |
| `save_settings` | commands/settings.rs:111 | P0 | AppState | AppHandle、State |
| `set_app_config_dir_override` | commands/settings.rs:580 | P2 | — | AppHandle |
| `set_auto_launch` | commands/settings.rs:589 | P2 | — | — |
| `set_codex_session_compression` | commands/settings.rs:362 | P2 | AppState | State |
| `set_log_config` | commands/settings.rs:835 | P2 | AppState | State |
| `set_optimizer_config` | commands/settings.rs:799 | P2 | AppState | State |
| `set_privacy_filter_config` | commands/settings.rs:815 | P2 | AppState | State |
| `set_rectifier_config` | commands/settings.rs:783 | P2 | AppState | State |

### `commands` · backend/src/commands/custom_icon.rs（自定义图标，4 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_custom_icon` | commands/custom_icon.rs:16 | P2 | AppState | State |
| `delete_custom_icon` | commands/custom_icon.rs:40 | P2 | AppState | State |
| `get_custom_icons` | commands/custom_icon.rs:11 | P0* | AppState | State |
| `rename_custom_icon` | commands/custom_icon.rs:28 | P2 | AppState | State |

### `commands` · backend/src/commands/import_export.rs（导入导出，14 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `create_db_backup` | commands/import_export.rs:142 | P2 | AppState | State |
| `delete_backup_location` | commands/import_export.rs:230 | P2 | — | — |
| `delete_db_backup` | commands/import_export.rs:209 | P2 | — | — |
| `export_config_to_file` | commands/import_export.rs:30 | P2 | AppState | State |
| `import_config_from_file` | commands/import_export.rs:51 | P2 | AppState | State |
| `list_backup_locations` | commands/import_export.rs:221 | P2 | — | — |
| `list_db_backups` | commands/import_export.rs:160 | P2 | — | — |
| `open_file_dialog` | commands/import_export.rs:113 | P0* | — | AppHandle |
| `open_zip_file_dialog` | commands/import_export.rs:126 | P0* | — | AppHandle |
| `rename_db_backup` | commands/import_export.rs:196 | P2 | — | — |
| `restore_db_backup` | commands/import_export.rs:169 | P2 | AppState | State |
| `reveal_backup_location` | commands/import_export.rs:240 | P2 | — | AppHandle |
| `save_file_dialog` | commands/import_export.rs:98 | P2 | — | AppHandle |
| `sync_current_providers_live` | commands/import_export.rs:80 | P2 | AppState | State |

### `commands` · backend/src/commands/proxy.rs（代理服务器，25 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `acknowledge_codex_stale_clients` | commands/proxy.rs:168 | P2 | — | — |
| `adopt_codex_stack_catalog` | commands/proxy.rs:213 | P2 | AppState | State |
| `exit_proxy_apps_in_mode` | commands/proxy.rs:136 | P2 | AppState | State |
| `get_app_mode` | commands/proxy.rs:98 | P0* | AppState | State |
| `get_global_proxy_config` | commands/proxy.rs:230 | P2 | AppState | State |
| `get_pricing_model_source` | commands/proxy.rs:340 | P2 | AppState | State |
| `get_provider_health` | commands/proxy.rs:377 | P2 | AppState | State |
| `get_proxy_client_host` | commands/proxy.rs:1520 | P2 | — | — |
| `get_proxy_config_for_app` | commands/proxy.rs:287 | P2 | AppState | State |
| `get_proxy_stack` | commands/proxy.rs:145 | P2 | AppState | State |
| `get_proxy_status` | commands/proxy.rs:220 | P2 | AppState | State |
| `get_proxy_takeover_status` | commands/proxy.rs:65 | P2 | AppState | State |
| `restart_codex_app_server_daemon` | commands/proxy.rs:156 | P2 | — | — |
| `set_pricing_model_source` | commands/proxy.rs:366 | P2 | AppState | State |
| `set_proxy_client_host` | commands/proxy.rs:1526 | P2 | AppState | State |
| `set_proxy_route` | commands/proxy.rs:114 | P2 | AppState | AppHandle、State |
| `set_proxy_stack_member` | commands/proxy.rs:181 | P2 | AppState | AppHandle、State |
| `set_proxy_stack_role_bindings` | commands/proxy.rs:200 | P2 | AppState | State |
| `set_proxy_takeover_for_app` | commands/proxy.rs:75 | P2 | AppState | State |
| `start_proxy_server` | commands/proxy.rs:34 | P2 | AppState | State |
| `stop_proxy_server` | commands/proxy.rs:42 | P2 | AppState | State |
| `stop_proxy_with_restore` | commands/proxy.rs:60 | P2 | AppState | State |
| `take_startup_attach_failures` | commands/proxy.rs:129 | P2 | — | — |
| `update_global_proxy_config` | commands/proxy.rs:244 | P2 | AppState | State |
| `update_proxy_config_for_app` | commands/proxy.rs:300 | P2 | AppState | State |

### `commands` · backend/src/commands/mcp.rs（MCP 管理，10 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `cancel_mcp_connectivity_checks` | commands/mcp.rs:33 | P1 | — | — |
| `delete_mcp_server` | commands/mcp.rs:79 | P1 | AppState | State |
| `get_mcp_servers` | commands/mcp.rs:640 | P1 | AppState | State |
| `get_unreadable_mcp_servers` | commands/mcp.rs:53 | P1 | AppState | State |
| `import_mcp_from_apps` | commands/mcp.rs:98 | P1 | AppState | State |
| `resync_mcp_to_apps` | commands/mcp.rs:111 | P1 | AppState | State |
| `scan_unmanaged_mcp_servers` | commands/mcp.rs:61 | P1 | AppState | State |
| `start_mcp_connectivity_checks` | commands/mcp.rs:14 | P1 | AppState | Channel、State |
| `toggle_mcp_app` | commands/mcp.rs:85 | P1 | AppState | State |
| `upsert_mcp_server` | commands/mcp.rs:71 | P1 | AppState | State |

### `commands` · backend/src/commands/omo.rs（OMO，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `disable_current_omo` | commands/omo.rs:23 | P1 | AppState | AppHandle、State |
| `disable_current_omo_slim` | commands/omo.rs:50 | P1 | AppState | AppHandle、State |
| `get_current_omo_provider_id` | commands/omo.rs:15 | P1 | AppState | State |
| `get_current_omo_slim_provider_id` | commands/omo.rs:40 | P1 | AppState | State |
| `read_omo_local_file` | commands/omo.rs:10 | P1 | — | — |
| `read_omo_slim_local_file` | commands/omo.rs:35 | P1 | — | — |

### `commands` · backend/src/commands/omp.rs（Oh My Pi，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_omp_current_state` | commands/omp.rs:24 | P1 | AppState | State |

### `commands` · backend/src/commands/pi.rs（Pi，3 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_pi_current_state` | commands/pi.rs:12 | P1 | AppState | State |
| `get_pi_session_discovery` | commands/pi.rs:37 | P1 | — | — |
| `update_pi_provider_usage_script` | commands/pi.rs:22 | P1 | AppState | State |

### `commands` · backend/src/commands/prompt.rs（提示词管理，14 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `delete_pi_prompt_file` | commands/prompt.rs:128 | P1 | — | — |
| `delete_pi_prompt_template` | commands/prompt.rs:152 | P2 | — | — |
| `delete_prompt` | commands/prompt.rs:38 | P1 | AppState | State |
| `enable_prompt` | commands/prompt.rs:48 | P1 | AppState | State |
| `get_current_prompt_file_content` | commands/prompt.rs:67 | P2 | — | — |
| `get_pi_prompt_file` | commands/prompt.rs:113 | P1 | — | — |
| `get_prompt_file_location` | commands/prompt.rs:81 | P1 | — | — |
| `get_prompts` | commands/prompt.rs:18 | P1 | AppState | State |
| `import_prompt_from_file` | commands/prompt.rs:58 | P1 | AppState | State |
| `list_pi_prompt_templates` | commands/prompt.rs:136 | P1 | — | — |
| `open_prompt_folder` | commands/prompt.rs:92 | P1 | — | AppHandle |
| `replace_pi_prompt_file` | commands/prompt.rs:118 | P1 | — | — |
| `upsert_pi_prompt_template` | commands/prompt.rs:141 | P1 | — | — |
| `upsert_prompt` | commands/prompt.rs:27 | P1 | AppState | State |

### `commands` · backend/src/commands/session_manager.rs（会话管理，14 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `cancel_session_content_search` | commands/session_manager.rs:36 | P1 | — | — |
| `clear_session_index` | commands/session_manager.rs:65 | P1 | — | — |
| `delete_session` | commands/session_manager.rs:292 | P1 | — | — |
| `delete_sessions` | commands/session_manager.rs:309 | P1 | — | — |
| `export_session_markdown` | commands/session_manager.rs:320 | P1 | — | AppHandle |
| `get_session_block_content` | commands/session_manager.rs:140 | P1 | — | — |
| `get_session_image` | commands/session_manager.rs:158 | P1 | — | — |
| `get_session_messages` | commands/session_manager.rs:74 | P1 | — | — |
| `launch_session_terminal` | commands/session_manager.rs:219 | P1 | AppState | State |
| `list_sessions` | commands/session_manager.rs:17 | P1 | — | — |
| `reveal_session_path` | commands/session_manager.rs:173 | P2 | — | AppHandle |
| `search_session_content` | commands/session_manager.rs:42 | P1 | — | — |
| `stream_session_messages` | commands/session_manager.rs:93 | P2 | — | Channel |
| `sync_session_index` | commands/session_manager.rs:27 | P1 | — | AppHandle |

### `commands` · backend/src/commands/usage.rs（用量统计，21 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `delete_model_pricing` | commands/usage.rs:320 | P2 | AppState | State |
| `fetch_exchange_rates` | commands/usage.rs:387 | P2 | — | — |
| `fetch_modelinfo_dev` | commands/usage.rs:314 | P2 | — | — |
| `fetch_models_dev` | commands/usage.rs:308 | P2 | — | — |
| `get_model_pricing` | commands/usage.rs:182 | P2 | AppState | State |
| `get_model_stats` | commands/usage.rs:140 | P2 | AppState | State |
| `get_models_dev_sync_config` | commands/usage.rs:267 | P2 | AppState | State |
| `get_provider_stats` | commands/usage.rs:119 | P2 | AppState | State |
| `get_request_detail` | commands/usage.rs:174 | P2 | AppState | State |
| `get_request_logs` | commands/usage.rs:161 | P2 | AppState | State |
| `get_session_usage_last_sync` | commands/usage.rs:351 | P1 | — | — |
| `get_session_usage_summary` | commands/usage.rs:48 | P1 | AppState | State |
| `get_usage_first_date` | commands/usage.rs:102 | P2 | AppState | State |
| `get_usage_summary` | commands/usage.rs:26 | P2 | AppState | State |
| `get_usage_summary_by_app` | commands/usage.rs:61 | P2 | AppState | State |
| `get_usage_trends` | commands/usage.rs:80 | P2 | AppState | State |
| `rebuild_codex_usage` | commands/usage.rs:367 | P1 | AppState | State |
| `record_models_dev_sync_result` | commands/usage.rs:289 | P2 | AppState | State |
| `save_models_dev_sync_config` | commands/usage.rs:278 | P2 | AppState | State |
| `sync_session_usage` | commands/usage.rs:334 | P1 | AppState | State |
| `update_model_pricing` | commands/usage.rs:240 | P2 | AppState | State |

### `(lib.rs)` · backend/src/lib.rs（lib，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `update_tray_menu` | lib.rs:376 | P2 | AppState | AppHandle、State、lib.rs 本地 fn |

### `commands` · backend/src/commands/agy_account.rs（AGY 账号，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `agy_account_import_current` | commands/agy_account.rs:153 | P2 | AgyAccountState、AppState | AppHandle、State |
| `agy_account_last_quota` | commands/agy_account.rs:143 | P2 | AgyAccountState | State |
| `agy_account_open_desktop` | commands/agy_account.rs:182 | P2 | — | — |
| `agy_account_open_login_terminal` | commands/agy_account.rs:173 | P2 | AgyAccountState | State |
| `agy_account_quota` | commands/agy_account.rs:121 | P2 | AgyAccountState、AppState | AppHandle、State |
| `agy_account_submit_paste` | commands/agy_account.rs:188 | P2 | AgyAccountState | State |

### `commands` · backend/src/commands/auth.rs（授权中心(统一账号)，7 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `auth_cancel_login` | commands/auth.rs:574 | P2 | AgyAccountState、ClaudeAccountState、CodebuddyAccountState、CodexOAuthState | AppHandle、State |
| `auth_get_status` | commands/auth.rs:610 | P2 | AgyAccountState、AppState、ClaudeAccountState、CodebuddyAccountState、CodexOAuthState、CopilotAuthState、WorkBuddyAccountState、XaiOAuthState | AppHandle、State |
| `auth_logout` | commands/auth.rs:985 | P2 | AgyAccountState、AppState、ClaudeAccountState、CopilotAuthState、XaiOAuthState | AppHandle、State |
| `auth_poll_for_account` | commands/auth.rs:447 | P2 | AgyAccountState、AppState、ClaudeAccountState、CodebuddyAccountState、CodexOAuthState、CopilotAuthState、XaiOAuthState | AppHandle、State |
| `auth_remove_account` | commands/auth.rs:778 | P2 | AppState | AppHandle、State |
| `auth_set_default_account` | commands/auth.rs:896 | P2 | AgyAccountState、AppState、ClaudeAccountState、CodebuddyAccountState、CodexOAuthState、CopilotAuthState、WorkBuddyAccountState、XaiOAuthState | AppHandle、State |
| `auth_start_login` | commands/auth.rs:253 | P2 | AgyAccountState、ClaudeAccountState、CodebuddyAccountState、CodexOAuthState、CopilotAuthState、XaiOAuthState | State |

### `commands` · backend/src/commands/balance.rs（余额，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_balance` | commands/balance.rs:4 | P2 | — | — |

### `commands` · backend/src/commands/claude_account.rs（Claude 账号，4 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `claude_account_submit_paste` | commands/claude_account.rs:11 | P2 | ClaudeAccountState | State |
| `get_claude_account_quota` | commands/claude_account.rs:26 | P2 | AppState | AppHandle、State |
| `get_claude_default_plan` | commands/claude_account.rs:48 | P2 | — | — |
| `get_claude_login_switch` | commands/claude_account.rs:79 | P2 | — | — |

### `commands` · backend/src/commands/codebuddy_account.rs（CodeBuddy 账号，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `codebuddy_account_import_current` | commands/codebuddy_account.rs:148 | P2 | AppState、CodebuddyAccountState | AppHandle、State |
| `codebuddy_account_live` | commands/codebuddy_account.rs:140 | P2 | CodebuddyAccountState | State |
| `codebuddy_account_open_login_terminal` | commands/codebuddy_account.rs:170 | P2 | — | — |
| `codebuddy_account_quota` | commands/codebuddy_account.rs:218 | P2 | CodebuddyAccountState | State |
| `codebuddy_account_switch_provider` | commands/codebuddy_account.rs:196 | P2 | AppState、CodebuddyAccountState | State |

### `commands` · backend/src/commands/codex_oauth.rs（Codex OAuth，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_codex_oauth_models` | commands/codex_oauth.rs:106 | P2 | CodexOAuthState | State |
| `get_codex_oauth_quota` | commands/codex_oauth.rs:28 | P2 | AppState、CodexOAuthState | AppHandle、State |

### `commands` · backend/src/commands/coding_plan.rs（编码套餐，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_coding_plan_quota` | commands/coding_plan.rs:4 | P2 | — | — |

### `commands` · backend/src/commands/copilot.rs（Copilot，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `copilot_cli_signed_in_account` | commands/copilot.rs:125 | P2 | CopilotAuthState | State |
| `copilot_get_models` | commands/copilot.rs:27 | P2 | CopilotAuthState | State |
| `copilot_get_models_for_account` | commands/copilot.rs:39 | P2 | CopilotAuthState | State |
| `copilot_get_usage` | commands/copilot.rs:52 | P2 | CopilotAuthState | State |
| `copilot_get_usage_for_account` | commands/copilot.rs:61 | P2 | CopilotAuthState | State |

### `commands` · backend/src/commands/copilot_vscode.rs（Copilot VSCode 同步，3 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_copilot_vscode_sync_status` | commands/copilot_vscode.rs:17 | P2 | — | — |
| `get_copilot_vscode_targets` | commands/copilot_vscode.rs:2 | P2 | — | — |
| `sync_copilot_vscode` | commands/copilot_vscode.rs:9 | P2 | — | — |

### `commands` · backend/src/commands/deeplink.rs（深链导入，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `ack_pending_deeplink` | commands/deeplink.rs:17 | P2 | — | — |
| `fetch_deeplink_icon` | commands/deeplink.rs:34 | P2 | — | — |
| `import_from_deeplink_unified` | commands/deeplink.rs:40 | P2 | AppState | State |
| `merge_deeplink_config` | commands/deeplink.rs:24 | P2 | — | — |
| `peek_pending_deeplink` | commands/deeplink.rs:11 | P2 | — | — |

### `commands` · backend/src/commands/desktop_app.rs（桌面应用检测，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_desktop_app_status` | commands/desktop_app.rs:4 | P2 | DesktopApps | State |
| `restart_desktop_app` | commands/desktop_app.rs:17 | P2 | DesktopApps | State |

### `commands` · backend/src/commands/dsh.rs（DSH Desktop，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `dsh_account_login_cancel` | commands/dsh.rs:31 | P2 | — | — |
| `dsh_account_login_poll` | commands/dsh.rs:26 | P2 | — | — |
| `dsh_account_login_start` | commands/dsh.rs:19 | P2 | — | — |
| `dsh_account_sign_out` | commands/dsh.rs:13 | P2 | — | — |
| `dsh_account_status` | commands/dsh.rs:5 | P2 | — | — |

### `commands` · backend/src/commands/env.rs（环境变量，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `check_env_conflicts` | commands/env.rs:6 | P2 | — | — |
| `delete_env_vars` | commands/env.rs:12 | P2 | — | — |

### `commands` · backend/src/commands/failover.rs（故障转移，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_to_failover_queue` | commands/failover.rs:183 | P2 | AppState | AppHandle、State |
| `get_auto_failover_enabled` | commands/failover.rs:215 | P2 | AppState | State |
| `get_failover_queue` | commands/failover.rs:158 | P2 | AppState | State |
| `remove_from_failover_queue` | commands/failover.rs:198 | P2 | AppState | AppHandle、State |
| `set_auto_failover_enabled` | commands/failover.rs:231 | P2 | AppState | AppHandle、State |

### `commands` · backend/src/commands/global_proxy.rs（全局代理，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `diagnose_ip` | commands/global_proxy.rs:19 | P2 | — | — |
| `get_global_proxy_url` | commands/global_proxy.rs:27 | P2 | AppState | State |
| `scan_local_proxies` | commands/global_proxy.rs:231 | P2 | — | — |
| `set_global_proxy_url` | commands/global_proxy.rs:49 | P2 | AppState | State |
| `test_proxy_url` | commands/global_proxy.rs:127 | P2 | — | — |

### `commands` · backend/src/commands/hermes.rs（Hermes，9 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_hermes_live_provider_ids` | commands/hermes.rs:34 | P2 | — | — |
| `get_hermes_memory` | commands/hermes.rs:54 | P2 | — | — |
| `get_hermes_memory_limits` | commands/hermes.rs:64 | P2 | — | — |
| `get_hermes_model_config` | commands/hermes.rs:45 | P2 | — | — |
| `import_hermes_providers_from_live` | commands/hermes.rs:23 | P2 | AppState | State |
| `launch_hermes_dashboard` | commands/hermes.rs:131 | P2 | — | — |
| `open_hermes_web_ui` | commands/hermes.rs:93 | P2 | — | AppHandle |
| `set_hermes_memory` | commands/hermes.rs:59 | P2 | — | — |
| `set_hermes_memory_enabled` | commands/hermes.rs:69 | P2 | — | — |

### `commands` · backend/src/commands/kimi_oauth.rs（Kimi OAuth，8 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `kimi_oauth_cancel` | commands/kimi_oauth.rs:40 | P2 | KimiOAuthManager | State |
| `kimi_oauth_models` | commands/kimi_oauth.rs:80 | P2 | KimiOAuthManager | State |
| `kimi_oauth_poll` | commands/kimi_oauth.rs:27 | P2 | KimiOAuthManager | AppHandle、State |
| `kimi_oauth_quota` | commands/kimi_oauth.rs:71 | P2 | KimiOAuthManager | State |
| `kimi_oauth_remove` | commands/kimi_oauth.rs:50 | P2 | AppState、KimiOAuthManager | AppHandle、State |
| `kimi_oauth_start` | commands/kimi_oauth.rs:18 | P2 | KimiOAuthManager | State |
| `kimi_oauth_status` | commands/kimi_oauth.rs:10 | P2 | KimiOAuthManager | State |
| `kimi_oauth_use_account` | commands/kimi_oauth.rs:88 | P2 | KimiOAuthManager | State |

### `commands` · backend/src/commands/model_fetch.rs（模型列表抓取，3 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `fetch_models_for_config` | commands/model_fetch.rs:192 | P2 | — | — |
| `get_agy_models` | commands/model_fetch.rs:23 | P2 | — | — |
| `get_opencode_models` | commands/model_fetch.rs:119 | P2 | — | — |

### `commands` · backend/src/commands/openclaw.rs（OpenClaw，14 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_openclaw_agents_defaults` | commands/openclaw.rs:84 | P2 | — | — |
| `get_openclaw_default_model` | commands/openclaw.rs:54 | P2 | — | — |
| `get_openclaw_env` | commands/openclaw.rs:103 | P2 | — | — |
| `get_openclaw_live_provider` | commands/openclaw.rs:35 | P2 | — | — |
| `get_openclaw_live_provider_ids` | commands/openclaw.rs:29 | P2 | — | — |
| `get_openclaw_model_catalog` | commands/openclaw.rs:69 | P2 | — | — |
| `get_openclaw_tools` | commands/openclaw.rs:121 | P2 | — | — |
| `import_openclaw_providers_from_live` | commands/openclaw.rs:18 | P2 | AppState | State |
| `scan_openclaw_config_health` | commands/openclaw.rs:204 | P2 | — | — |
| `set_openclaw_agents_defaults` | commands/openclaw.rs:91 | P2 | — | — |
| `set_openclaw_default_model` | commands/openclaw.rs:61 | P2 | — | — |
| `set_openclaw_env` | commands/openclaw.rs:109 | P2 | — | — |
| `set_openclaw_model_catalog` | commands/openclaw.rs:76 | P2 | — | — |
| `set_openclaw_tools` | commands/openclaw.rs:127 | P2 | — | — |

### `commands` · backend/src/commands/plugin.rs（插件，3 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `apply_claude_onboarding_skip` | commands/plugin.rs:15 | P2 | — | — |
| `apply_claude_plugin_config` | commands/plugin.rs:5 | P2 | — | — |
| `clear_claude_onboarding_skip` | commands/plugin.rs:21 | P2 | — | — |

### `commands` · backend/src/commands/plugin_manager.rs（插件管理器，10 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_plugin_marketplace` | commands/plugin_manager.rs:72 | P2 | — | — |
| `install_plugin` | commands/plugin_manager.rs:36 | P2 | — | — |
| `list_installed_plugins` | commands/plugin_manager.rs:21 | P2 | — | — |
| `list_plugin_catalog` | commands/plugin_manager.rs:26 | P2 | — | — |
| `list_plugin_marketplaces` | commands/plugin_manager.rs:31 | P2 | — | — |
| `refresh_plugin_marketplaces` | commands/plugin_manager.rs:88 | P2 | — | — |
| `remove_plugin_marketplace` | commands/plugin_manager.rs:80 | P2 | — | — |
| `set_plugin_enabled` | commands/plugin_manager.rs:51 | P2 | AppState | State |
| `uninstall_plugin` | commands/plugin_manager.rs:41 | P2 | AppState | State |
| `update_plugin` | commands/plugin_manager.rs:62 | P2 | AppState | State |

### `commands` · backend/src/commands/profile.rs（项目配置方案，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `apply_profile` | commands/profile.rs:194 | P2 | AppState | AppHandle、State |
| `clear_current_profile` | commands/profile.rs:178 | P2 | AppState | State |
| `create_profile` | commands/profile.rs:144 | P2 | AppState | State |
| `delete_profile` | commands/profile.rs:173 | P2 | AppState | State |
| `list_profiles` | commands/profile.rs:102 | P2 | AppState | State |
| `update_profile` | commands/profile.rs:157 | P2 | AppState | State |

### `commands` · backend/src/commands/qoder.rs（Qoder，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `set_qoder_default_model` | commands/qoder.rs:11 | P2 | AppState | State |

### `commands` · backend/src/commands/qoder_auth.rs（Qoder 登录，7 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `cancel_qoder_login` | commands/qoder_auth.rs:546 | P2 | QoderAuthState | State |
| `delete_qoder_account` | commands/qoder_auth.rs:285 | P2 | AppState、QoderAuthState | State |
| `get_qoder_auth_status` | commands/qoder_auth.rs:220 | P2 | QoderAuthState | State |
| `import_current_qoder_account` | commands/qoder_auth.rs:562 | P2 | QoderAuthState | State |
| `poll_qoder_login` | commands/qoder_auth.rs:533 | P2 | QoderAuthState | State |
| `start_qoder_login` | commands/qoder_auth.rs:457 | P2 | QoderAuthState | State |
| `use_qoder_account` | commands/qoder_auth.rs:229 | P2 | QoderAuthState | State |

### `commands` · backend/src/commands/s3_sync.rs（S3 同步，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `s3_sync_clear_settings` | commands/s3_sync.rs:97 | P2 | — | — |
| `s3_sync_download` | commands/s3_sync.rs:84 | P2 | AppState | State |
| `s3_sync_fetch_remote_info` | commands/s3_sync.rs:102 | P2 | — | — |
| `s3_sync_save_settings` | commands/s3_sync.rs:89 | P2 | — | — |
| `s3_sync_upload` | commands/s3_sync.rs:76 | P2 | AppState | State |
| `s3_test_connection` | commands/s3_sync.rs:68 | P2 | — | — |

### `commands` · backend/src/commands/skill.rs（Skills 管理，27 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `add_skill_repo` | commands/skill.rs:289 | P2 | AppState | State |
| `check_skill_updates` | commands/skill.rs:191 | P2 | AppState、SkillServiceState | State |
| `delete_skill_backup` | commands/skill.rs:63 | P2 | — | — |
| `delete_skill_repo_token` | commands/skill.rs:351 | P2 | SkillServiceState | State |
| `discover_available_skills` | commands/skill.rs:158 | P2 | AppState、SkillServiceState | State |
| `discover_repo_skills` | commands/skill.rs:173 | P2 | AppState、SkillServiceState | State |
| `get_cc_switch_skills_dir` | commands/skill.rs:243 | P2 | — | — |
| `get_installed_skills` | commands/skill.rs:36 | P2 | AppState | State |
| `get_skill_backups` | commands/skill.rs:58 | P2 | — | — |
| `get_skill_repo_tokens` | commands/skill.rs:325 | P2 | SkillServiceState | State |
| `get_skill_repos` | commands/skill.rs:284 | P2 | AppState | State |
| `import_skills_from_apps` | commands/skill.rs:142 | P2 | AppState | State |
| `install_skill_unified` | commands/skill.rs:74 | P2 | AppState、SkillServiceState | State |
| `install_skills_from_zip` | commands/skill.rs:364 | P2 | AppState | State |
| `migrate_skill_storage` | commands/skill.rs:229 | P2 | AppState | State |
| `open_cc_switch_skills_dir` | commands/skill.rs:249 | P2 | — | AppHandle |
| `open_skill_dir` | commands/skill.rs:260 | P2 | — | AppHandle |
| `refresh_local_skill_metadata` | commands/skill.rs:50 | P2 | AppState | State |
| `remove_skill_repo` | commands/skill.rs:306 | P2 | AppState | State |
| `restore_skill_backup` | commands/skill.rs:102 | P2 | AppState | State |
| `resync_skills_to_apps` | commands/skill.rs:205 | P2 | AppState | State |
| `scan_unmanaged_skills` | commands/skill.rs:131 | P2 | AppState | State |
| `search_skills_sh` | commands/skill.rs:271 | P2 | — | — |
| `set_skill_repo_token` | commands/skill.rs:337 | P2 | SkillServiceState | State |
| `toggle_skill_app` | commands/skill.rs:116 | P2 | AppState | State |
| `uninstall_skill_unified` | commands/skill.rs:91 | P2 | AppState | State |
| `update_skill` | commands/skill.rs:215 | P2 | AppState、SkillServiceState | State |

### `commands` · backend/src/commands/stream_check.rs（流式健康检查，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `stream_check_provider` | commands/stream_check.rs:15 | P2 | AppState、CopilotAuthState | State |

### `commands` · backend/src/commands/subscription.rs（订阅配额，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_subscription_quota` | commands/subscription.rs:19 | P2 | AppState | AppHandle、State |

### `commands` · backend/src/commands/terminal_launch.rs（终端启动，1 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `open_provider_terminal` | commands/terminal_launch.rs:227 | P2 | AgyAccountState、AppState、CopilotAuthState | AppHandle、State |

### `commands` · backend/src/commands/webdav_sync.rs（WebDAV 同步，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `webdav_sync_clear_settings` | commands/webdav_sync.rs:101 | P2 | — | — |
| `webdav_sync_download` | commands/webdav_sync.rs:88 | P2 | AppState | State |
| `webdav_sync_fetch_remote_info` | commands/webdav_sync.rs:106 | P2 | — | — |
| `webdav_sync_save_settings` | commands/webdav_sync.rs:93 | P2 | — | — |
| `webdav_sync_upload` | commands/webdav_sync.rs:79 | P2 | AppState | State |
| `webdav_test_connection` | commands/webdav_sync.rs:71 | P2 | — | — |

### `commands` · backend/src/commands/workbuddy_account.rs（WorkBuddy 账号，6 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `workbuddy_account_import_current` | commands/workbuddy_account.rs:55 | P2 | AppState、WorkBuddyAccountState | AppHandle、State |
| `workbuddy_account_live_state` | commands/workbuddy_account.rs:46 | P2 | WorkBuddyAccountState | State |
| `workbuddy_account_open_app` | commands/workbuddy_account.rs:116 | P2 | — | — |
| `workbuddy_account_prepare_new_login` | commands/workbuddy_account.rs:86 | P2 | AppState、WorkBuddyAccountState | AppHandle、State |
| `workbuddy_account_quota` | commands/workbuddy_account.rs:198 | P2 | WorkBuddyAccountState | State |
| `workbuddy_model_owners` | commands/workbuddy_account.rs:37 | P2 | — | — |

### `commands` · backend/src/commands/workspace.rs（工作区文件/记忆，8 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `delete_daily_memory_file` | commands/workspace.rs:288 | P2 | — | — |
| `list_daily_memory_files` | commands/workspace.rs:59 | P2 | — | — |
| `open_workspace_directory` | commands/workspace.rs:345 | P2 | — | AppHandle |
| `read_daily_memory_file` | commands/workspace.rs:118 | P2 | — | — |
| `read_workspace_file` | commands/workspace.rs:309 | P2 | — | — |
| `search_daily_memory_files` | commands/workspace.rs:193 | P2 | — | — |
| `write_daily_memory_file` | commands/workspace.rs:137 | P2 | — | — |
| `write_workspace_file` | commands/workspace.rs:326 | P2 | — | — |

### `commands` · backend/src/commands/xai_oauth.rs（xAI/Grok OAuth，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_xai_oauth_models` | commands/xai_oauth.rs:168 | P2 | XaiOAuthState | State |
| `get_xai_oauth_quota` | commands/xai_oauth.rs:145 | P2 | AppState、XaiOAuthState | AppHandle、State |

### `commands` · backend/src/commands/zcode.rs（ZCode，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `get_zcode_live_provider_ids` | commands/zcode.rs:26 | P2 | — | — |
| `import_zcode_providers_from_live` | commands/zcode.rs:19 | P2 | AppState | State |

### `tray` · backend/src/tray.rs（托盘/托盘面板，2 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `take_tray_navigation` | tray.rs:3807 | P2 | — | — |
| `tray_app_page_seen` | tray.rs:2255 | P2 | — | AppHandle |

### `tray_panel` · backend/src/tray_panel.rs（tray_panel，5 条）

| 命令 | 位置 | 优先级 | State | Tauri 依赖 |
|---|---|---|---|---|
| `tray_panel_action` | tray_panel.rs:1382 | P2 | — | AppHandle |
| `tray_panel_hide` | tray_panel.rs:1372 | P2 | — | AppHandle |
| `tray_panel_layout` | tray_panel.rs:1332 | P2 | — | AppHandle |
| `tray_panel_placement` | tray_panel.rs:1304 | P2 | — | AppHandle |
| `tray_panel_state` | tray_panel.rs:1291 | P2 | — | AppHandle |

## P0 去 Tauri 方案与现状（第二轮更新）

`backend/src/host/`（lib.rs `pub mod host;`）交付状态：

- **代码零 tauri 符号**：异步执行直接用 tokio（`tokio::task::spawn_blocking` + `Handle::try_current`），
  `grep -rn 'tauri::' backend/src/host/` 仅剩注释（args.rs:3 的键名规则出处说明、mod.rs:63 的
  「不经 tauri::async_runtime」对照注）。
- **`AppCtx`**（host/ctx.rs）：承载 `store::AppState` 及全部托管状态包装；构造链对齐 lib.rs setup
  （`Database::init → AppState::new → 各 manage(...)`）；`from_data_dir` 校验数据目录一致性。
- **`dispatch(command, args_json)`**（host/mod.rs）：注册表分发，同步 fn + 内部 block_on；
  rust-host 须在 Qt 工作线程调用且进程内有 tokio runtime。
- **参数映射（查证依据）**：Tauri v2 payload 顶层键 = Rust 形参 heck `to_lower_camel_case()`
  （registry `tauri-macros-*/src/command/wrapper.rs` `arg_key()`，默认 Camel），与上游 React
  `invoke(cmd, {...})` 原文一致（providers.ts:109/122/155/165/170/175/183/187/191/222、
  settings.ts:63/141——键以 React 原文为准：providers 系列是 `app`，非 `appType`）。
  host/args.rs 以 serde `rename_all="camelCase"` 等价承接。注意上游部分命令确实叫 `appType`
  （如 stream_check_provider、get_failover_queue），逐命令按原文登记。

### 已接真实业务逻辑的命令（P0 全覆盖，均为无 Tauri 分支）

| 命令 | host 分支 | 复用来源 |
|---|---|---|
| get_providers | `commands::list_providers` | `ProviderService::list`（official_cards_sync 前置跳过，见下） |
| get_unreadable_providers | `commands::unreadable_providers` | `ProviderService::list_unreadable` |
| get_current_provider | `commands::current_provider` | `ProviderService::current` |
| get_settings | 直调 | `settings::get_settings_for_frontend` |
| save_settings | `commands::save_settings` | 原命令主体 + Qoder/WorkBuddy 重投影（reproject_* 提为 pub(crate)） |
| add_provider | `commands::add_provider` | `agy_direct::save_from_editor_with_outcome` / `add_from_editor_with_outcome` |
| update_provider | `commands::update_provider` | 同上 update 路径 |
| delete_provider | `commands::delete_provider` | `delete_with_outcome` |
| switch_provider | `commands::switch_provider` | `switch_provider_internal`（provider.rs 提为 pub(crate)）+ agy 登录分支 |
| update_providers_sort_order | `commands::sort_order` | `update_sort_order` + `sync_stack_order`；托盘刷新去除 |
| add_provider_to_live_config | `commands::add_to_live` | `add_to_live_config` |
| remove_provider_from_live_config | `commands::remove_from_live` | `remove_from_live_config` |
| import_default_config | `commands::import_default_config` | `import_default_config_internal`（pub(crate) 化） |
| get_provider_editor_view | `commands::editor_view` | `editor_category` + `editor_view_with_meta` |
| get_config_status | `commands::config_status` | Claude/ClaudeDesktop/Codex/Gemini/GrokBuild/OpenCode/OpenClaw/Hermes 分支照抄；其余 app 报「B0c 补齐」错误 |
| get_config_dir / pick_directory / open_external / open_app_config_folder | **HostOps 回调预留** | `set_host_ops(HostOps{...})` 由 rust-host 注入；未注入报「宿主能力未注入」。返回形状：`{path}` / `{path:null}` / `true` |

已知偏差（有意为之，均已注释）：
1. `get_providers` 跳过 `official_cards_sync::sync_saved_accounts` 前置（吃 AppHandle，B0b' 决定解耦或维持跳过）。
2. `save_settings` 不做托盘重建（B5）、不触发统一会话后台迁移事件（emit，B0c'）。
3. `update_providers_sort_order` 不做托盘刷新（B5）。

## 分批计划（剩余）

- **B0b'（下一轮候选）**：`official_cards_sync` 解耦评估 + `get_config_status` 其余 app 分支补齐
  （Agy/Kimi/Qoder/Mcode/Codebuddy/Omp/Pi/Zcode/WorkBuddy/Dsh/Copilot 等，纯存在性检查，机械扩写）。
- **B0c'**：save_settings 的 emit 事件通道（AppCtx 挂事件 sink → Bridge event 信号）。
- **B1（Phase 3B 已部分完成）**：MCP/Prompts/Usage 三模块 19 条已接（见下表）；Sessions/Skills 余量仍在 B1。
- **B2** 各 CLI 账号页（P2；State 形态一致——Arc<Manager> 包装——AppCtx 已挂全，批量改签名即可）。
- **B3** 代理/故障转移/同步/更新（P2）。
- **B4** emit/Channel：函数体内 emit 的命令统一走事件 sink；`stream_check_provider`/`stream_session_messages` 的 Channel 留 Phase 2。
- **B5** tray/tray_panel 8 条：PrismQML 侧栏取代，Phase 1 不注册。

## Phase 3B 已接命令（MCP / Prompts / Usage，19 条）

键名逐条对照上游 `src/lib/api/{mcp,prompts,usage}.ts` 原文；host/mod.rs 行号为 registry 位置。

| 命令 | host/mod.rs 行 | 复用来源（原命令文件:行） |
|---|---|---|
| get_mcp_servers | 180 | McpService::get_all_servers（mcp.rs:45） |
| get_unreadable_mcp_servers | 183 | McpService::list_unreadable（mcp.rs:53） |
| upsert_mcp_server | 186 | McpService::upsert_server（mcp.rs:71） |
| delete_mcp_server | 190 | McpService::delete_server（mcp.rs:79） |
| toggle_mcp_app | 194 | McpService::toggle_app_locked（mcp.rs:85；spawn_blocking 内建 current-thread runtime） |
| import_mcp_from_apps | 198 | McpService::import_selected（mcp.rs:98；空 `{}` 靠 Default+Option 缺省） |
| resync_mcp_to_apps | 202 | McpService::resync_targets/resync_app（mcp.rs:111，逐应用切换锁照抄） |
| get_prompts | 208 | PromptService::get_prompts（prompt.rs:18） |
| upsert_prompt | 212 | PromptService::upsert_prompt（prompt.rs:27） |
| delete_prompt | 216 | PromptService::delete_prompt（prompt.rs:38） |
| enable_prompt | 220 | PromptService::enable_prompt（prompt.rs:48） |
| get_current_prompt_file_content | 224 | PromptService::get_current_file_content（prompt.rs:67，无 State） |
| get_prompt_file_location | 228 | prompt_files::prompt_file_path/display_path（prompt.rs:81） |
| open_prompt_folder | 257 | prepare_prompt_folder（prompt.rs:105）+ HostOps.open_external；未注入报「宿主能力未注入」 |
| get_usage_summary | 234 | Database::get_usage_summary（usage.rs:26） |
| get_usage_summary_by_app | 238 | Database::get_usage_summary_by_app（usage.rs:61） |
| get_usage_trends | 242 | Database::get_daily_trends（usage.rs:80） |
| get_usage_first_date | 246 | Database::get_first_usage_date（usage.rs:102） |
| get_session_usage_summary | 250 | Database::get_session_usage_summary（usage.rs:48） |

## Phase 3C 已接命令（Skills / Sessions / Plugins，20 条；**cargo check --lib 默认+feature 双轮通过，零错误零警告**）

键名逐条对照上游 `src/lib/api/{skills,sessions,plugins}.ts` 原文；行号为 host/mod.rs registry。

| 命令 | 复用来源（原文件:行） | 备注 |
|---|---|---|
| get_installed_skills | SkillService::get_all_installed（skill.rs:36） | |
| refresh_local_skill_metadata | SkillService::refresh_local_skill_metadata（skill.rs:50） | |
| uninstall_skill_unified | SkillService::uninstall（skill.rs:91） | |
| toggle_skill_app | SkillService::toggle_app（skill.rs:116） | |
| scan_unmanaged_skills | SkillService::scan_unmanaged（skill.rs:131） | |
| get_skill_repos | db.get_skill_repos（skill.rs:284） | |
| remove_skill_repo | db.delete_skill_repo（skill.rs:306） | |
| list_sessions | session_manager::scan_sessions（session_manager.rs:17） | |
| cancel_session_content_search | search::cancel_search（session_manager.rs:36） | 同步、无返回值（Null） |
| search_session_content | search::begin_search+search（session_manager.rs:42） | providerIds/requestId 可空 |
| clear_session_index | search::clear（session_manager.rs:65） | |
| get_session_messages | load_transcript().messages（session_manager.rs:74） | 原命令返回 tauri InvokeResponseBody；host 直接序列化消息数组，JSON 等价 |
| delete_session | session_manager::delete_session（session_manager.rs:292） | |
| delete_sessions | session_manager::delete_sessions（session_manager.rs:309） | items 为 DeleteSessionRequest[]（自带 camelCase rename） |
| list_installed_plugins | plugin_manager::list_installed（plugin_manager.rs:21） | PluginApp 经 serde lowercase 解析 |
| list_plugin_catalog | plugin_manager::list_catalog（plugin_manager.rs:26） | |
| list_plugin_marketplaces | plugin_manager::list_marketplaces（plugin_manager.rs:31） | |
| install_plugin | plugin_manager::install_plugin（plugin_manager.rs:36） | |
| set_plugin_enabled | plugin_manager::set_plugin_enabled（plugin_manager.rs:51） | 收 db，从 AppCtx 取 |
| uninstall_plugin | plugin_manager::uninstall_plugin（plugin_manager.rs:41） | 同上 |

## Phase 3D 已接命令（Auth 授权中心，4 条；**cargo check --lib 默认+feature 双轮通过，零错误零警告**）

键名对照上游 `src/lib/api/auth.ts` 原文：`{ authProvider }`、`{ authProvider, accountId }`
（注意是 `authProvider` 而非 `app`；行号为 host/mod.rs registry）。

| 命令 | host/mod.rs 行 | 复用来源（原文件:行） | 备注 |
|---|---|---|---|
| auth_get_status | 349 | 原七路分支照抄（auth.rs:610-770），State 改 AppCtx | agy/workbuddy/codebuddy 分支的 official_cards_sync 前置跳过 |
| auth_remove_account | 353 | remove_account_and_cards 主体（auth.rs:793-892）内联，AppHandle→AppCtx | collect_saved_official_accounts 前置跳过（吃 AppHandle）；切换锁/Codex 解绑/卡片清理照抄 |
| auth_set_default_account | 357 | 原七路分支（auth.rs:896-981） | 托盘刷新与 emit 留批 |
| auth_logout | 361 | 原分支（auth.rs:985-1035） | 同上 |

Phase 3D 留批（按源码判定为交互/长流程/依赖 AppHandle-browser-terminal）：
- `auth_start_login` / `auth_poll_for_account` / `auth_cancel_login`——OAuth 设备码/浏览器流程，
  且带 `loginMethod`/`copy_link` 交互语义（auth.rs:253/447/574）。
- `agy_account_open_login_terminal` / `agy_account_open_desktop` / `agy_account_submit_paste` /
  `agy_account_quota` / `agy_account_import_current` / `agy_account_last_quota`——终端/桌面端交互。
- `workbuddy_account_*` / `codebuddy_account_*` / `claude_account_submit_paste` /
  `dsh_account_login_*` / `qoder` 登录系列 / `kimi_oauth_*` / `copilot_*`——各 CLI 专属登录流。
- `auth_*` 中任何依赖 `emit_official_cards_updated`（emit）或 `refresh_tray_menu` 的路径。
- WorkBuddy/Claude 的账号目录读取若需 AppHandle path API，另批处理。

## 补口命令（2 条，对齐 docs/UI_COVERAGE.md 缺口；**cargo check --lib 默认+feature 双轮通过，零错误零警告**）

| 命令 | host/mod.rs 行 | 键名依据 | 复用来源 |
|---|---|---|---|
| open_skill_dir | 349 | `{ directory }`（skills.ts:318 原文） | `SkillService::get_installed_skill_dir`（skill.rs:776，含路径合法性校验）+ 目录存在性检查照抄原命令 skill.rs:260-268；打开动作走 HostOps.open_external（与 open_prompt_folder 同型 reg_sync） |
| refresh_plugin_marketplaces | 357 | `{ app }`（plugins.ts:179 原文） | `plugin_manager::refresh_marketplaces`（原命令 plugin_manager.rs:88；该模块 blocking 本就是原生 tokio） |

新增 args：`OpenSkillDirArgs{directory}`、复用既有 `PluginAppArgs`（注释已标注 refresh 同款键）。
返回形状对齐上游：open_skill_dir → `true`；refresh_plugin_marketplaces → `PluginActionOutcome`。

## 托盘面板命令（2 条；**cargo check --lib 默认+feature 双轮通过，零错误零警告**）

上游调用面：`qml/tray/TrayPanel.qml`（对齐 `src/tray-panel/api.ts:153-158`）。

| 命令 | host/mod.rs 行 | 键名依据 | 实现 |
|---|---|---|---|
| tray_panel_state | 406 | 无参（api.ts:153 `state: () => invoke("tray_panel_state")`） | `crate::tray::collect_panel_model(&AppState)`（tray.rs:3242，核心只吃 AppState）→ 返回 `PanelModel`，与上游 `TrayPanelState`（api.ts:101-109：update/problems/feedback/apps[]/lightweight/quitHint）同型 |
| tray_panel_action | 409 | `{ id }`（api.ts:157 `action: (id) => invoke("tray_panel_action",{id})`） | `stays_open` 判定照抄原语义（prov:/profile_/lightweight_mode，tray_panel.rs:1384）；窗口副作用走新增 HostOps.tray_actions |

### HostOps 扩展（向后兼容设计）

新增 `pub struct TrayActions { show_main, quit, open_website, toggle_lightweight, hide_panel: Option }`
与 `HostOps.tray_actions: Option<TrayActions>`。**兼容性**：字段为 `Option`，宿主未注入时
`tray_panel_action` 返回明确错误「托盘动作未注入」而非 panic；旧构造方式只需补一个
`tray_actions: None` 即编译。另附 `HostOps::without_tray_actions(...)` 便捷式（dead_code 允许）。

QML 实际只用两个 id：`show_main`（TrayPanel.qml:78）、`quit`（:86）。两者均已映射。
`handle_tray_menu_event`（tray.rs:4158）的其余分支——页面导航（parse_nav_id）、
供应商切换（prov:*）、项目切换（profile_*）、open_website、lightweight_mode——属主窗口内部，
Phase 1 未接，命中时报明确错误列出 id（见 `commands::tray_panel_action` 的 match 兜底分支）。

## Phase 5 已接命令（Auth 登录流程 / MCP 扫描 / Skill 安装，5 条；**cargo check --lib 默认+feature 双轮通过，零错误零警告**）

键名对照上游 `src/lib/api/auth.ts:76-105`、`skills.ts:235`、`mcp.ts:24`；行号为 host/mod.rs registry。

| 命令 | 行 | 复用来源 | 说明 |
|---|---|---|---|
| auth_start_login | 416 | auth.rs:253 七路分支照抄 | loginMethod 语义保留（device_code 默认 / browser 仅 codex / copy_link 仅 claude）；agy 与 codebuddy 的终端·桌面端启动用现成无 Tauri helper（`open_terminal_with_bin`、`open_desktop_with_target`、`open_codebuddy_login_terminal`），LoginSurface::Missing/Unavailable 统一文案 |
| auth_poll_for_account | 420 | auth.rs:447 六路分支照抄 | AuthorizationPending → None（前端续轮）；codex 的 before_commit 闭包改为捕获 AppState clone |
| auth_cancel_login | 424 | auth.rs:574 四路分支 | 末尾 emit_official_cards_updated 留批 |
| scan_unmanaged_mcp_servers | 428 | McpService::scan_unmanaged（mcp.rs:61 原命令体） | 只吃 &AppState，零胶水 |
| install_skill_unified | 431 | SkillService::install（skill.rs:74 原命令体） | 服务实例取 AppCtx.skill_service().0；spawn_blocking 内建 current-thread runtime |

新增 args：`AuthStartLoginArgs`/`AuthPollArgs`/`AuthCancelLoginArgs`/`InstallSkillUnifiedArgs`
（显式 rename 为 `authProvider`/`githubDomain`/`targetAccountId`/`loginMethod`/`deviceCode`/`currentApp`）。
commands/auth.rs 另两个 helper 提为 `pub(crate)`：`workbuddy_login_unsupported`:231、
`map_device_code_response`:235。

留批（这五条相关）：`schedule_tray_status_check` + `sync_official_cards_and_emit`（B4 事件通道后接）；
`emit_official_cards_updated`（同）；Claude 官方 poll 成功后的 live 重写已接（不依赖 AppHandle）。


## Phase 6 盘点：尚未注册的 315 条（只读研究结论）

数据来源与复核方法（均为只读，无 cargo）：

```bash
# 上游 handler 清单（385 条，与本项目复制版一致）
sed -n '1651,2077p' ../cc-switch/src-tauri/src/lib.rs | sed -E 's://.*::' \
  | grep -oE '[A-Za-z_][A-Za-z_0-9]*' | grep -vE '^(commands|tray|tray_panel)$' | sort -u > /tmp/up.txt
# 本项目已注册
grep -oE '(reg|reg_sync)!\("[a-zA-Z_]+"' backend/src/host/mod.rs \
  | sed -E 's/.*"([a-zA-Z_]+)".*/\1/' | sort > /tmp/reg.txt
comm -23 /tmp/up.txt /tmp/reg.txt | wc -l     # → 315
```

已注册 **70** 条（本会话统计口径：`host/mod.rs` 里 `reg!`/`reg_sync!` 的字面量；
指挥官提到的 71 含一处非该宏形式的登记，差 1 不影响分类结论）。未注册 **315** 条，
其中前端直接 `invoke` 的 **313** 条、无直接调用的 **2** 条
（`get_omp_current_state`、`get_pi_current_state`——经 hooks/间接封装调用）。

### 按依赖形态（决定工作量）

| 类别 | 数量 | 说明 |
|---|---|---|
| 纯函数（无 State 也无 AppHandle） | **136** | 直接搬进 host，零胶水；多数是各 CLI 配置读写/探测 |
| 仅 `State<'_, AppState>`（及少量包装 State） | **131** | `AppCtx` 已覆盖全部托管状态，照 3C/3D 模式批量改签名即可 |
| 含 `tauri::AppHandle` | **48** | 需裁掉 emit/tray/对话框副作用，或走 HostOps 回调 |

### A 类：普通请求/响应命令（可安全接入）—— 313 条

A 类内部再按「是否需要新传输机制」分三档：

**A-1 直接可接（267 条）** = 上面 136 + 131。按模块聚集度排序的工作包：

| 模块文件 | 条数 | 代表命令 |
|---|---|---|
| commands/proxy.rs | 20 | get_proxy_status、start_proxy_server、stop_proxy_server、set_proxy_route |
| commands/provider.rs | 19 | add_custom_endpoint、ensure_*_official_provider、read_live_provider_settings |
| commands/misc.rs | 19 | check_for_updates、copy_text_to_clipboard、get_migration_result |
| commands/skill.rs | 18 | add_skill_repo、discover_available_skills、install_skills_from_zip |
| commands/settings.rs | 18 | download_app_update、get_log_config/set_log_config、set_window_theme |
| commands/usage.rs | 16 | get_model_pricing、fetch_exchange_rates、get_request_logs |
| commands/openclaw.rs | 13 | get/set_openclaw_* 全套 |
| commands/import_export.rs | 11 | create_db_backup、export_config_to_file、restore_db_backup |
| commands/hermes.rs / workspace.rs | 9 / 8 | get_hermes_memory、read/write_daily_memory_file |
| kimi_oauth / qoder_auth / prompt / agy_account / profile / s3_sync / webdav_sync / workbuddy_account | 8/7/7/6/6/6/6/6 | 各 CLI 账号页与同步设置 |
| 其余 20+ 个小模块 | ≤5 each | deeplink、custom_icon、omo、plugin、env、failover、copilot_vscode、pi、zcode… |

**A-2 需宿主回调（8 条）** —— 对话框/进程重启语义：
`open_file_dialog`、`open_zip_file_dialog`、`save_file_dialog`、`export_session_markdown`
（三者可并入既有 HostOps：加 `pick_file`/`save_file` 两个 `Option<Arc<...>>` 字段，
沿用 tray_actions 的向后兼容做法）；`restart_app`、`install_update_and_restart`、
`restart_desktop_app`、`restart_codex_app_server_daemon`（建议新增 `HostOps.process: Option<...>`
承载 restart/exitspawn，未注入时报明确错误）。

**A-3 需事件/托盘通道后再接（约 38 条）** —— 本体可接但末尾必带 emit/refresh_tray：
`sync_session_index`（进度走 `session-index-status`）、`take_tray_navigation`、
`tray_panel_placement/layout/hide`、`update_tray_menu`、`tray_app_page_seen`、
`reveal_*`（4 条，可复用 HostOps.open_external）、以及各 provider/profile/failover 写命令
尾部的 `emit_official_cards_updated`/`provider_switched`。
B4 的事件 sink（AppCtx 挂 sink → Bridge `event` 信号）落地后可批量清掉。

### B 类：Channel / 字节流 / 事件类（需新传输机制）—— 明确 2 条 + 事件面 12 个

签名级只有 2 条用 `tauri::ipc::Channel`：
- `stream_session_messages`（commands/session_manager.rs:93）——会话正文分块流式；
- `start_mcp_connectivity_checks`（commands/mcp.rs:14）——MCP 连通性批量检查回调。
二者需要 Contract §2 说的 Channel 等价物（建议：Bridge 侧 `on_chunk(requestId, chunkJson)`
信号，QML 按 requestId 订阅；Phase 2 范围）。

字节流 1 条：`get_session_image`（返回 `tauri::ipc::Response`，原始字节 + mediaType）。
我的分类脚本按签名检测未把它算进 B（返回类型写法定位偏差），实际归 **B**——需要
Base64/文件路径回传约定，不能直接当 JSON。

事件面（不是命令，但是接入前提）——前端在听的 12 个事件名：
`deeplink-pending`、`main-window-visibility-changed`、`official-account-cards-updated`、
`provider-switched`、`tray-navigate`、`app-update-ready`、`tray-panel-changed`、
`tray-panel-glass`、`tray-panel-hide`、`tray-panel-show`、`tool-lifecycle-progress`、
`update-download-progress`、`session-index-status`（后端共 36 处 emit 点，
集中在 app_update/failover/official_cards_sync/profile/provider/session_manager/
settings/subscription/tool_lifecycle_progress/lib/mode·controller）。
CONTRACT §2 已允许 `event(name, payloadJson)`，因此这些只是「后端要有 sink」的工程问题。

### C 类：项目自有 / 不必接入 —— 0 条明确废弃

盘点未发现上游已废弃或仅 Tauri 移动端专用的注册项；`tray`/`tray_panel` 家族 8 条
（`tray_panel_state/action` 已接，其余 placement/layout/hide + `take_tray_navigation`、
`tray_app_page_seen`、`update_tray_menu`）在 PrismQML 里由侧栏/自绘面板取代，
属「有意不接」而非废弃——若指挥官确认永久弃用，可在 INVENTORY 标 C。
`get_omp_current_state`、`get_pi_current_state` 无直接前端调用（Pi/OMP 专属页未做），
建议随该页一并处理，暂列观察。


## A-1 P0 批：已接 16 条（启动期 / 设置；**cargo check --lib 默认+feature 双轮通过，零错误零警告，EXIT=0**）

选定原则：无 AppHandle、无系统对话框、无网络抓取；写操作只保留三条轻量开关。
键名逐条对照上游 `src/lib/api/{settings,proxy}.ts` 原文。行号为 host/mod.rs registry。

| 命令 | 类型 | 复用来源（原文件:行） | 排除理由/备注 |
|---|---|---|---|
| get_init_error | 只读 | init_status::get_init_error（misc.rs:133） | |
| is_portable_mode | 只读 | app_update::is_portable（misc.rs:127） | |
| get_migration_result | 只读一次性 | init_status::take_migration_success（misc.rs:141） | take_* 语义：调用即消费 |
| get_skills_migration_result | 只读一次性 | init_status::take_skills_migration_result（misc.rs:148） | 同上 |
| get_session_usage_last_sync | 只读 | services::session_usage::last_sync_completed_at（usage.rs:351） | |
| take_startup_attach_failures | 只读一次性 | mode::controller::take_startup_attach_failures（proxy.rs:129） | 前端 proxy.ts:79 在用 |
| codex_forces_multi_agent_v2 | 只读 | codex_config 两函数（settings.rs:347） | |
| get_codex_session_compression | 只读 | codex_session_compression::is_enabled（settings.rs:356） | |
| get_app_config_dir_override | 只读 | app_store::get_app_config_dir_override（settings.rs:575） | headless 下用进程内缓存代替 plugin-store 现读 |
| get_auto_update_status | 只读 | app_update::status + tray::routing_in_use（settings.rs:534） | routing_in_use 为 pub(crate)，可直用 |
| get_app_mode | 只读 | mode::controller::app_mode_view（proxy.rs:98） | **键名是 `appType`**（proxy.ts:74），与 providers 系列的 `app` 不同 |
| get_log_config | 只读 | db.get_log_config（settings.rs:828） | |
| set_log_config | 写（轻） | db.set_log_config + log::set_max_level（settings.rs:835） | 立即生效语义照抄 |
| set_codex_session_compression | 写（轻） | codex_session_compression::set_enabled（settings.rs:362） | spawn_blocking |
| set_auto_launch | 写（轻） | auto_launch::{enable,disable}_auto_launch（settings.rs:592） | 注册表 OS 自启项 |
| set_app_config_dir_override | 写（轻） | app_store::update_cached_override（settings.rs:580） | Store 落盘留 B0c；加了目录存在性校验 |

新增 args：`GetAppModeArgs{app_type}`、`SetCodexCompressionArgs`、`SetAutoLaunchArgs`、
`SetLogConfigArgs`、`SetAppConfigDirOverrideArgs`。`commands/app_store.rs` 的
`update_cached_override` 提为 `pub(crate)`（1 处）。注册总数 70 → 86。

**同族但本批排除**（附理由）：
- `check_app_update_available`、`download_app_update` —— 依赖 `tauri_plugin_updater`
  （`app.updater_builder()`）与 AppHandle，PrismQML 侧需另定更新器载体（A-2 家族）。
- `set_window_theme` —— 形参是 `tauri::Window`，应由宿主直接处理 QML 主题，不走后端。
- `get_tool_versions`、`probe_tool_installations`、`get_install_manager_availability` ——
  属工具发现页（P1b），且 `probe_*` 会起子进程探测，需守主线程纪律，另行安排。
- `get_install_manager_availability` 若外壳需要可单独提。

## 契约 bug 修复：Args 结构体 rename_all 全量审计（**cargo check --lib 默认+feature 双轮通过，EXIT=0**）

rust-host selftest 抓到真实 bug：`GetAppModeArgs` 缺 `#[serde(rename_all = "camelCase")]`，
dispatch `{"appType":"claude"}` 报 `参数解析失败: missing field app_type`
（证据：rust-host 侧 `/d/cqtmp/h_selftest.txt`）。

**已修 2 处**：
1. `GetAppModeArgs`（args.rs）补 `rename_all = "camelCase"` —— `{appType}` 正确解析。
2. `ToggleMcpAppArgs` 补 `rename_all` —— 上游键是 `{serverId, app, enabled}`（mcp.ts:80），
   原结构体无 rename，`server_id` 会要 `serverId` 之外的键名。这是同类漏网，selftest
   尚未覆盖到 toggle_mcp_app，先修掉。

**全量审计方法与结果**：对 args.rs 全部结构体跑脚本核对——凡含下划线多词字段的结构体，
必须带 `rename_all = "camelCase"` 或逐字段 `rename`；审计后 **MISSING = none**。
已有 rename 的逐条复核过上游原文（authProvider/accountId/deviceCode/currentApp/requestId/
providerId/sourcePath/sessionId/workbuddyEdition/startDate/endDate/providerName/appType），
全部一致。

**未受影响的边界**（写明以免误改）：
- 单字母/单词字段（`app`、`id`、`kind`、`config`、`items`、`path`、`remote`、`enabled`、
  `settings`、`prompt`、`server`、`skill`、`updates`、`ids`、`apps`、`owner`、`name`、
  `directory`、`limit`、`query`）两侧同名，无需 rename。
- `ProviderSortUpdate`、`DeleteSessionRequest`、`LogConfig`、`MemoryKind` 等嵌套类型自带
  serde rename（`sortIndex`/camelCase/lowercase），host 侧不再叠加。
- `mod.rs` 里的 `open_external`/`open_prompt_folder`/`pick_directory` 走 HostOps 分支，
  手工取 `url`/`path`/`title` 三个单词键（DatabaseUpgrade.tsx:269 用 `{url}`），无多词问题。

### A-1 优先级建议（只做只读判断，工作量按「每条改签名 + 复用服务函数」粗估）

1. **P0（下一批，~20 条）**：`commands/settings.rs` 与 `commands/config.rs` 里的
   启动期只读项——`get_init_error`、`get_migration_result`、`is_portable_mode`、
   `get_app_config_dir_override`、`set_app_config_dir_override`、`get_auto_update_status`、
   `check_app_update_available`、`get_log_config`/`set_log_config`、`set_window_theme`。
   前端是否使用：是（外壳启动分流与设置页）；写操作：仅后两条；工作量小（多为纯函数或
   只吃 AppState 的读写）。**理由**：外壳启动链必需，且与既有 HostOps/get_config_dir 同族。
## P1a 批：已接 12 条（CLI 账号页只读；**cargo check --lib 默认+feature 双轮通过，零错误零警告，EXIT=0**）

选取原则：纯只读、无 AppHandle/对话框/子进程探测/网络抓取、文件系统读取安全。
键名逐条对照上游 api 原文。行号为 host/mod.rs registry；注册总数 86 → 98。

| 命令 | 复用来源（原文件:行） | 键名依据 |
|---|---|---|
| get_hermes_memory_limits | hermes_config::read_memory_limits（hermes.rs:64） | 无参（hermes.ts:54） |
| get_skill_backups | SkillService::list_backups（skill.rs:58） | 无参（skills.ts:222） |
| has_codex_unify_history_backup | codex_history_migration::has_..._backup（settings.rs:340） | 无参（settings.ts:68） |
| get_codex_sessions_disk_usage | codex_session_compression::sessions_disk_usage（settings.rs:376，blocking pool） | 无参（settings.ts:88） |
| get_agy_desktop_status | agy_config::desktop_status（config.rs:191） | 无参（settings.ts:156） |
| get_dsh_desktop_status | dsh_config::desktop_status（config.rs:198） | 无参（settings.ts:160） |
| is_desktop_app_installed | workbuddy_config::is_app_installed / desktop_app::is_installed（config.rs:171） | `{app, workbuddyEdition}`（settings.ts:149）；仅 workbuddy/zcode，其余照抄报「不支持桌面应用检测」 |
| dsh_account_status | services::dsh_account::status（dsh.rs:5） | `{remote}`（dsh.ts:51） |
| copilot_cli_signed_in_account | commands::copilot::{copilot_cli_login, match_signed_in_account} + CopilotAuthState（copilot.rs:125） | 无参（copilot.ts:120） |
| get_qoder_auth_status | commands::qoder_auth::account_status（qoder_auth.rs:220） | 无参（qoder.ts:69） |
| workbuddy_account_live_state | WorkBuddyAccountManager::live_state_for（workbuddy_account.rs:46，blocking pool） | 无参（auth.ts:207） |
| codebuddy_account_live | CodebuddyAccountManager::live_summary（codebuddy_account.rs:140） | 无参（auth.ts:309） |

新增 args：`IsDesktopAppInstalledArgs{app, workbuddy_edition}`、`DshAccountStatusArgs{remote}`。
三处可见性提升（各 1 行）：`commands/copilot.rs` 的 `copilot_cli_login`/`match_signed_in_account`、
`commands/qoder_auth.rs` 的 `account_status` 提为 `pub(crate)`。

**同族排除（附理由）**：
- `get_balance`、`get_coding_plan_quota`、`get_subscription_quota`、`get_claude_account_quota`
  ——都要发网络请求（reqwest），且 `get_balance` 需要前端传 `{baseUrl, apiKey}`（凭据进 IPC）。
  归 P1b/P2 并需在宿主侧定「网络调用不占主线程」的纪律后再接。
- `get_claude_default_plan`、`get_claude_login_switch` ——依赖 ClaudeAccountManager 的
  文件+凭据复合读取与 live 状态机，语义比纯读取重，随 Claude 账号页一并处理。
- `get_desktop_app_status` ——返回多应用聚合状态，内部会遍历检测并可能触发缓存刷新，
  与上面三条单应用检测重复度高，建议先上单应用版观察。
- `get_tool_versions`、`probe_tool_installations` ——起子进程跑 `--version`（工具发现页），
  需守主线程纪律，归 P1b。

## A-1 第二批：已接 14 条（配置/状态只读视图；**cargo check --lib 默认+feature 双轮通过，EXIT=0**）

选取原则延续 P1a：纯只读、无 AppHandle/对话框/网络抓取/子进程探测。键名对照上游 api 原文。
行号为 host/mod.rs registry；注册总数 98 → **112**。

| 命令 | 复用来源（原文件:行） | 键名依据 |
|---|---|---|
| get_custom_icons | services::provider::icon::list_library_icons（custom_icon.rs:11，blocking pool） | 无参 |
| get_hermes_live_provider_ids | hermes_config::get_providers 取 keys（hermes.rs:34） | 无参 |
| get_hermes_model_config | hermes_config::get_model_config（hermes.rs:45） | 无参 |
| get_hermes_memory | hermes_config::read_memory（hermes.rs:54） | `{kind}`（hermes.ts:41；MemoryKind 自带 lowercase rename） |
| get_openclaw_env | openclaw_config::get_env_config（openclaw.rs:103） | 无参（openclaw.ts:84） |
| get_openclaw_tools | openclaw_config::get_tools_config（openclaw.rs:121） | 无参（openclaw.ts:102） |
| get_openclaw_default_model | openclaw_config::get_default_model（openclaw.rs:54） | 无参 |
| get_opencode_default_model | opencode_config::get_default_model（provider.rs:1164） | 无参 |
| get_zcode_live_provider_ids | zcode_config::get_providers 取 keys（zcode.rs:26） | 无参 |
| read_live_provider_settings | ProviderService::read_live_settings（provider.rs:974） | `{app}`（vscode.ts:14——注意这条用 `app` 不是 appType） |
| get_rectifier_config | db.get_rectifier_config（settings.rs:776） | 无参 |
| get_optimizer_config | db.get_optimizer_config（settings.rs:792） | 无参 |
| get_privacy_filter_config | db.get_privacy_filter_config（settings.rs:808） | 无参（对应 set_* 才有规则预热副作用，未接写路径） |
| get_models_dev_sync_config | model_pricing::get_models_dev_sync_state（usage.rs:267，blocking pool） | 无参 |
| list_profiles | ProfileService::list + 三个 scope 当前指针（profile.rs:102/108，blocking pool） | 无参（profiles.ts:62） |

（表中 15 行含 `list_profiles`，它与另 13 条同批；合计 14 条新注册 + `get_custom_icons` 从
同步改为异步 reg! 以保留「不在调用线程等库锁」语义。）

新增 args：`GetHermesMemoryArgs{kind}`。**零可见性提升**——本批全部经由已有的
`pub(crate)`/glob 再导出与 pub 函数完成。

写码期发现并纠正的两处自身错误（记录以免重犯）：
1. `openclaw_config` 的读取函数真名是 `get_env_config`/`get_tools_config`（我先按命令名猜成
   `get_env`/`get_tools`）。
2. `list_profiles` 的第一版只返回 `ProfileService::list`，漏了原命令组装的
   `ProfilesResponse{profiles, current_ids}`（三个 scope 的当前指针）——按 profile.rs:108 补全。

**同族排除（理由）**：
- `get_omp_current_state` / `get_pi_current_state` ——依赖 Pi/OMP 专属服务与目录状态机，
  且前端无直接调用（盘点时列为观察项），随该页一并做。
- `set_rectifier_config` / `set_optimizer_config` / `set_privacy_filter_config` ——写路径，
  其中 privacy filter 的 set 带后台规则预热（`std::thread::spawn`），需确认 PrismQML 宿主
  下的线程纪律后再接。
- `get_tool_installation_reports` / `get_tool_installation_updates` / `probe_tool_installations`
  ——工具发现页，部分起子进程，归 P1b。

## A-1 第三批：已接 14 条（OMO / OpenClaw / 工作区文件只读；**cargo check --lib 默认+feature 双轮通过，EXIT=0**）

键名逐条对照上游 api 原文；注册总数 114 → **128**。行号为 host/mod.rs registry。

| 命令 | 复用来源 | 键名依据 |
|---|---|---|
| get_proxy_client_host | commands::get_proxy_client_host（proxy.rs:257） | 无参（proxy.ts:146） |
| get_agy_admin_gateway_path | commands::get_agy_admin_gateway_path（config.rs:207） | 无参（settings.ts:165） |
| get_openclaw_live_provider_ids | commands::get_openclaw_live_provider_ids（openclaw.rs:29） | 无参（providers.ts:309） |
| scan_openclaw_config_health | commands::scan_openclaw_config_health（openclaw.rs:43） | 无参（openclaw.ts:113） |
| get_openclaw_live_provider | commands::get_openclaw_live_provider（openclaw.rs:36） | `{providerId}`（openclaw.ts:119） |
| get_opencode_live_provider_ids | commands::get_opencode_live_provider_ids（provider.rs:1158） | 无参（providers.ts:278） |
| read_omo_local_file | commands::read_omo_local_file（omo.rs:10） | 无参（omo.ts:5） |
| read_omo_slim_local_file | commands::read_omo_slim_local_file（omo.rs:35） | 无参 |
| get_current_omo_provider_id | 原 db.get_current_omo_provider（omo.rs:15） | 无参（omo.ts:7） |
| get_current_omo_slim_provider_id | 同上，scope=`omo-slim`（omo.rs:40） | 无参 |
| list_daily_memory_files | commands::list_daily_memory_files（workspace.rs:59） | 无参（workspace.ts:30） |
| read_daily_memory_file | commands::read_daily_memory_file（workspace.rs:118） | `{filename}`（workspace.ts:34） |
| search_daily_memory_files | commands::search_daily_memory_files（workspace.rs:193） | `{query}`（workspace.ts:48） |
| read_workspace_file | commands::read_workspace_file（workspace.rs:309） | `{filename}`（workspace.ts:22） |

新增 args：`WorkspaceFileArgs{filename}`、`SearchDailyMemoryArgs{query}`、
`ProviderIdArgs{provider_id}`（带 camelCase）。**零可见性提升改动**：本批 12 条直接调用
上游既有 pub fn / pub async fn（多数无 State），只在 host 内新增一个 helper
（`current_omo_provider_id(ctx, slim)`）承接唯一吃 State 的那一对。

### 本轮踩坑记录（同类 E0282/lifetime 第 3–6 次，根因终于定位）

`get_current_omo_*` 一对反复失败四种写法：helper 收 `&AppState`+闭包传 ctx（E0282）、
标注 `|ctx: &AppCtx|`（lifetime）、helper 改收 `&Arc<Database>`（E0308）、
闭包外先 clone（仍 E0282）。**根因不是标注问题，而是 helper 签名与调用形状不匹配**——
推断链断在 `ctx.app_state()` 上。改为与既有条目完全同型（helper 收 `&AppCtx`、
闭包 `|ctx, _args| async move { f(ctx, …) }`，即 `list_profiles`/`get_models_dev_sync_config`
的写法）后一次通过。**后续批次照抄这个形状即可。**

## A-1 第四批：已接 9 条（OpenClaw 配置 / Pi 提示词 / 备份令牌只读；**cargo check --lib 默认+feature 双轮通过，EXIT=0**）

键名对照上游 api 原文；注册总数 128 → **137**。行号为 host/mod.rs registry。

| 命令 | 键名依据 | 复用来源 |
|---|---|---|
| get_openclaw_model_catalog | 无参 | commands::get_openclaw_model_catalog（openclaw.rs:69） |
| get_openclaw_agents_defaults | 无参 | commands::get_openclaw_agents_defaults（openclaw.rs:84） |
| list_pi_prompt_templates | 无参 | commands::list_pi_prompt_templates（prompt.rs:136） |
| get_pi_prompt_file | `{kind}`（prompts.ts:68；PiPromptFileKind 自带 snake_case rename，与 TS 字面量 `system_override`/`system_append` 一致，不叠加 camelCase） | commands::get_pi_prompt_file（prompt.rs:113） |
| list_backup_locations | 无参（settings.ts:668） | backup_storage::list_locations（import_export.rs:221） |
| get_skill_repo_tokens | 无参（skills.ts:351） | SkillService::repo_token_list（skill.rs:325），实例取 AppCtx.skill_service() |
| get_pricing_model_source | `{appType}`（proxy.ts:168） | db.get_pricing_model_source（commands/proxy.rs:323 的同一 DAO 调用） |
| get_desktop_app_status | `{app, forceRefresh}`（desktopApp.ts:18） | DesktopApps::status（desktop_app.rs:4） |
| get_claude_desktop_default_routes | 无参（providers.ts:211） | commands::get_claude_desktop_default_routes（provider.rs:378） |

新增 args：`GetPiPromptFileArgs{kind}`、`SearchSkillsShArgs`（本轮预留未用）、
`DesktopAppStatusArgs{app, force_refresh}`（camelCase）、`PricingModelSourceArgs{app_type}`。
**零可见性提升改动**。

### 本轮踩坑（`reg!` vs `reg_sync!` 的选择规则，写死以免再犯）

`reg_sync!` 的宏体是 `|_ctx: &AppCtx, args: &Value| { Box::pin(async move { $body(&args) }) }`
——**闭包形参名是 `_ctx` 且 body 只收到 `&args`**。因此：
- 命令体需要 ctx → 必须用 `reg!`（其 body 收 `(&ctx, &args)`）。
- 命令体本身是 async fn → 必须用 `reg!`（`reg_sync` 的 body 期望同步返回 Result）。
本轮四处报错全部源于这条规则没遵守：`get_pi_prompt_file`（async 用了 reg_sync 导致双层 Result）、
`get_skill_repo_tokens`（要用 ctx 却写了 reg_sync）。
另两处：`DesktopAppStatus` 有两处同名类型（`desktop_app::` 与 `services::desktop_app::`），
`DesktopApps::status` 返回后者；`commands::proxy` 是私有模块，改走同一 DAO 调用并在
spawn_blocking 内建 current-thread runtime。

## B4 事件发射通道（backend 侧已落地；**cargo check --lib 默认+feature 双轮通过，EXIT=0**；第二批接入点复核同双零：默认 46s / feature 2m30s，均 EXIT=0）

### HostOps 新字段（精确签名）

```rust
pub struct HostOps {
    …既有四个 Arc 回调 + tray_actions…
    /// 事件发射：`(事件名, payload JSON)` → rust-host Bridge 的 event(name, payloadJson)
    pub emit_event: Option<Arc<dyn Fn(String, String) + Send + Sync>>,
}
```
向后兼容：`Option`；宿主未注入时 helper 返回 `Ok(false)`（事件丢弃），不 panic。
`HostOps::without_tray_actions(...)` 已置 `emit_event: None`。
**rust-host 侧现有 HostOps 字面量需补一行 `emit_event: Some(Arc::new(|name, json| …))`**
（由指挥官转给宿主会话；本会话不改 rust-host）。

### helper 签名

```rust
/// Ok(true)=已交给宿主回调；Ok(false)=未注入/回调缺失（丢弃）；Err=payload 序列化失败。
pub fn emit_event(name: &str, payload: serde_json::Value) -> Result<bool, String>
```

### 已接事件点：`switch_provider` 成功后发两个事件

对照上游三处同形发射点（`tray.rs:4118`、`commands/profile.rs:82`、
`proxy/failover_switch.rs:200`），取 `profile.rs` 的实现（只读 db + mode，无文件副作用）。
发射失败只 `log::warn!`，**不改命令返回值**——与原命令一致。

事件名与 payload 结构契约（键名照抄上游 serde 原样，全 camelCase）：

| 事件名 | payload |
|---|---|
| `provider-switched` | `{"appType": string, "proxyEnabled": bool, "autoFailoverEnabled": bool, "providerId": string}` |
| `proxy-flags-changed` | 同上（同一份 payload，上游也是两处各发一次同样内容） |

示例：
```json
{"appType":"claude","proxyEnabled":false,"autoFailoverEnabled":false,"providerId":"default"}
```
取值来源：`mode::current::is_proxy(app_type)`、`db.get_proxy_flags_sync(app_type).1`、
`mode::current::provider_for(db, app_type, Purpose::InUse)`（查不到时空串）。

### B4 第二批：新增接入点（2026-12-24；本批不新增注册命令）

| # | 接入位置 | 事件名 / payload | 上游依据（逐项核对） |
|---|---|---|---|
| 1 | `save_settings` 开启 unify-codex-enable 后的后台迁移 | `codex-unify-migration-finished` → `{"migratedStateRows":u64,"migratedJsonlFiles":u64,"error":string\|null}` | settings.rs:280-315 spawn_blocking + `CodexUnifyMigrationFinished`（settings.rs:15-21，`rename_all="camelCase"`）；skipped_reason=Some 时上游**不发事件**，照抄 |
| 2 | `auth_poll` 成功提交账号后（Claude official 分支等） | `official-account-cards-updated` → `{"appType"}` | auth.rs:554-568 末尾 `sync_official_cards_and_emit(..., force=true)`；本端只做事件不做卡片写盘（B0b' 解耦待办），卡片数据本来就在库内 |
| 3 | `auth_remove` 成功后 | 同上 | auth.rs:789 |
| 4 | `auth_logout` 成功后（条件同上游：仅当 provider 能映射 AppType） | 同上 | auth.rs:1027-1033；`result` 先绑定再发射再返回，与上游一致 |

实现要点：
- 新增模块级 helper `emit_official_cards_updated(&AppType)`（payload 单键 appType，
  照 official_cards_sync.rs:17-25），三处 auth 调用共用；发射失败只 `log::warn!`，不改命令返回值。
- 事件点 1 完整对照上游 settings.rs 结构：`maybe_migrate_codex_official_history_to_unified_bucket()`
  放 spawn_blocking；成功且无 skipped_reason → `{rows,files,null}`；Err → `{0,0,e.to_string()}`；
  payload 序列化后走 `emit_event`，任务 `.detach()`。

### 跳过清单（上游 36 处 emit 中未接的及原因）

| 跳过点 | 原因 |
|---|---|
| `tray.rs`/`lib.rs`/`main.rs` 窗口机件事件（`main-window-visibility-changed`、`tray-navigate`、deeplink 转发） | 依赖 tauri Window/AppHandle 与托盘菜单机制，属外壳会话职责（B4 通道已备，插入点在 rust-host/lib.rs） |
| `tray_panel.rs` 的 `emit_to(PANEL_LABEL,…)`（5 处） | 发给独立 tray-panel 窗口的定向事件；本端 QML 单进程无 panel window 概念，且 `tray_panel_placement/layout/hide` 等命令未注册 |
| `app_update.rs` `UPDATE_READY_EVENT`（2 处） | 位于 `download_app_update`/updater 路径，A-2 排除批（需 HostOps 对话框/重启扩展） |
| `usage_events.rs` `usage-log-recorded`、subscription/agy 系 emit | 所在命令 `queryProviderUsage`/订阅查询未注册（Phase 6 gap 表 A 类），命令接入时一并插桩 |
| `commands/failover.rs:350` 的 `provider-switched`（带 `"source":"failoverEnabled"` 变体键） | `set_auto_failover_enabled` 未注册；注册时按该变体 payload 接入 |
| `mode/controller.rs`、`services/proxy.rs` 经 `ProxyService.emit` 的 emit | 内部走 `AppHandle`，headless（无 handle）时上游本就静默 no-op，语义等价于本端 `Ok(false)` 丢弃 |
| `session_manager.rs` `session-index-status`、`tool_lifecycle_progress.rs` `tool-lifecycle-progress` | 宿主命令 `sync_session_index`/tool-lifecycle 未注册（留批，依赖本事件通道先行——通道已备，下批可直接接） |
| `commands/provider.rs`、`proxy/failover_switch.rs` 的 `provider-switched`/`proxy-flags-changed` | 第一批已在 `switch_provider` 统一接入（同形发射点，见上表） |
| `auto_sync.rs`、`responses_late_arguments.rs` 的 emit | 前者为自动同步后台任务（对应命令未注册），后者在代理请求处理热路径（Phase B 代理栈批次） |

### 尚未接的事件（留批）

`session-index-status`、`tool-lifecycle-progress`、`update-download-progress`、
`tray-panel-*`、窗口机制系事件依赖对应命令批次或外壳会话先行；`sync_official_cards_and_emit`
的卡片写盘半边需在 B0b' 解耦 official_cards_sync 后补（事件半边已接）。

2. **P1a（~35 条）**：各 CLI 账号页的只读部分——`*_account_live*`、`*_quota`、
   `copilot_get_*`、`kimi_oauth_status/quota/models`、`get_*_desktop_status`、
   `get_balance`、`get_coding_plan_quota`、`get_subscription_quota`。
   前端使用：账号页；只读为主；工作量中（每页要引 AppCtx 的对应 manager，形态一致可批量）。
3. **P1b（~25 条）**：Usage/Skills/MCP 剩余——`get_model_pricing`、`fetch_models_dev`、
   `get_request_logs`/`get_request_detail`、`list_skill_backups` 系、`add_skill_repo`、
   `discover_*_skills`、`resync_skills_to_apps`。含网络抓取（reqwest），注意主线程纪律。
4. **P2（其余 ~187 条）**：代理栈（20）、profile（6）、s3/webdav 同步（12）、
   工作区/记忆（8）、deep-link（5）、custom_icon（4）、omo/pi/zcode/openclaw 等专属页。
   前端使用视页面是否做；多数为配置读写，风险低但量大，按页面需求驱动排期。

不建议现在做：A-2（要先定 HostOps 扩展形状，涉及宿主会话）、A-3（等 B4 事件 sink）、B（等 Phase 2 传输机制）。

Phase 3C 留批：`stream_session_messages`/`get_session_block_content`/`get_session_image`
（Channel / tauri Response 字节流，B4）、`sync_session_index`（emit 进度事件，B4 事件通道后接）、
`export_session_markdown`/`launch_session_terminal`/`reveal_session_path`（对话框/终端/AppHandle）、
`get_session_usage_last_sync`、skills 的安装/备份/令牌/ZIP 系列（install_skill_unified 走
SkillServiceState 服务实例、install_skills_from_zip 需文件对话框——HostOps 扩展点）。

未注册（留批）：`start/cancel_mcp_connectivity_checks`（Channel/回调，B4）、
`scan_unmanaged_mcp_servers`（可下批）、Pi 提示词五件套与 omo/pi state（Pi 专属页）、
`list_sessions`/会话消息系列（Sessions 页批次）。

### A-1 收尾批（第五批，2026-12-24）：9 条只读命令 + reg!/reg_sync! 形态统一

**cargo check --lib 默认+feature 双轮通过，EXIT=0**（默认 38.61s / feature 2m14s；staging cc-switch-check15，项目↔暂存全量 .rs SHA-256 一致）。注册总数 **137 → 144**。

#### 本批接入（9 条，全部只读）

| 命令 | 上游出处 | 键名依据 |
|---|---|---|
| `get_request_logs` | usage.rs:161 | `{filters, page, pageSize}`；`LogFilters` 自带 camelCase derive 整体反序列化（usage_stats.rs:342-351） |
| `get_provider_stats` | usage.rs:119 | `{startDate,endDate,appType,providerName,model}` |
| `get_model_stats` | usage.rs:140 | 同上五键，复用 ProviderStatsArgs |
| `get_model_pricing` | usage.rs:182 | 无参；seeding+本地同步+行读取全部挪进 db_usage blocking（原查询 SQL 逐字照抄 usage.rs:195-238，含表不存在返回空表分支） |
| `copy_text_to_clipboard` | misc.rs:68 | `{text}`；arboard 写入 spawn_blocking，错误文案三条照抄 |
| `get_preferred_tool_installation` | misc.rs:2978 | `{tool}` |
| `list_db_backups` | import_export.rs:160 | 无参；spawn_blocking(Database::list_backups) |

以上 7 条为本批新注册（137 + 7 = **144**；核对中曾把两条已在此前批次落地的候选重复计入，最终口径以 `reg/reg_sync` 字面量唯一计数为准：**144**）。

#### reg_sync! 形态统一（本批附带重构）

`reg_sync!` 历史上只收单参闭包 `|_args| {…}`（body 仅得 `&args`，无 ctx）；本批为支持
需要 ctx 的命令把它改成双参，引发 38 处调用点连锁编译错（E0423/E0057 循环约 8 轮）。
最终形态（已验证双零）：

- `reg!("cmd", |ctx, args| async move { … })` —— body 收 `(&AppCtx, &Value)`；宏内对两引用
  各 clone 一份再进 async；宏体影子绑定 `let _args = &args;`（部分调用点解析用 `_args`）。
- `reg_sync!("cmd", |_args| { … })` —— body 仅收 `&Value`；需要 args 的调用点参数名写
  `args`（7 处）、三处 HostOps 命令标注 `|args: &Value|`（推断链断时显式类型）。
- 新增 helper `commands::copy_text_to_clipboard(ctx, text)`（收 `&AppCtx`，与既有 helper 同型）。

#### 剩余安全边界（不强行凑数的说明）

盘点口径：INVENTORY 逐条清单表中未注册 234 条里，"纯函数（无 State/AppHandle）"档已全部接完
（no-dep 档剩 0）；剩余 103 条 State-only 中可再挖的约 10 条，但**全部是写路径或重探测**：

- 写路径：failover 队列三件套（add/remove/set_auto_failover_enabled）、global_proxy set、
  env delete_env_vars、profile create/update/delete/clear_current、custom_icon add/delete/rename、
  openclaw/hermes 的 set_* 系列；
- 探测/网络：`scan_local_proxies`（本机 TCP 端口扫描，主线程纪律下须 spawn_blocking，
  归"子进程/端口探测"档而非纯只读）、`get_tool_installation_reports`（stat 探测族）、
  `diagnose_ip`（reqwest）、`get_agy_models`（拉 CLI 子进程）、qoder `use_qoder_account`（写凭证）；
- 其余为对话框/AppHandle/Channel 依赖（A-2/A-3/B 档）。

⇒ 严格"安全只读"口径下剩余可接 ≈ 0～3 条（若把 get_tool_installation_reports 视作只读探测可 +1），
按任务指示不凑数，如实回报到此处为止。

### A-1 写路径批（第六批，2026-12-24）：13 条写命令 + shell 会话追加 2 条

**cargo check --lib 默认+feature 双轮通过，EXIT=0**（首轮默认 36.25s / feature 2m01s；
追加两条后复跑默认 22.84s / feature 22.16s，均零错零警；staging cc-switch-check16，
项目↔暂存全量 .rs SHA-256 一致）。注册总数 **144 → 157**。

#### 接入清单（13 + 2 条，键名逐条对照前端 api 原文）

| 命令 | 上游出处 | 键名依据 | 备注 |
|---|---|---|---|
| `set_global_proxy_url` | global_proxy.rs:49 | `{url}` | 先 validate_proxy 再「写 DB→apply」同锁内（PROXY_UPDATE 提为 pub + host `proxy_update_guard()` 桥接） |
| `delete_env_vars` | env.rs:12 | `{conflicts}` | EnvConflict 整体反序列化；同步函数直接 reg_sync |
| `create_profile` | profile.rs:144 | `{name, scope}` | PROFILE_LOCK 串行 + ProfileService::create |
| `update_profile` | profile.rs:157 | `{id, name?, resnapshot?, scope?}`（profiles.ts:80-85） | 同上，resnapshot 缺省 false 照上游 |
| `delete_profile` | profile.rs:173 | `{id}` | PROFILE_LOCK + ProfileService::delete |
| `clear_current_profile` | profile.rs:178 | `{scope}` | 仅清激活标记 |
| `add_custom_icon` | custom_icon.rs:16 | `{name, data}` | icon::add_library_icon |
| `rename_custom_icon` | custom_icon.rs:28 | `{id, name}` | icon::rename_library_icon |
| `delete_custom_icon` | custom_icon.rs:40 | `{id}` | icon::delete_library_icon |
| `set_hermes_memory` | hermes.rs:59 | `{kind, content}` | MemoryKind lowercase serde 直用 |
| `set_hermes_memory_enabled` | hermes.rs:69 | `{kind, enabled}` | 返回 HermesWriteOutcome |
| `delete_skill_backup` | skill.rs:63 | `{backupId}`（skills.ts:227，shell 会话追加） | SkillService::delete_backup |
| `restore_skill_backup` | skill.rs:102 | `{backupId, currentApp}`（skills.ts:248，shell 会话追加） | run_db_task 同型 helper |

emit 点核对：本批 13 条在上游对应实现里**均无 emit**（set_* 系列全部只写库/写文件），
故本批无新增事件发射；B4 通道保持不变。

#### 附带重构（已验证）
- `mod commands` 内 `db_task` 35 处统一改名 `db_task_m` + `use super::db_task as db_task_m`
  （host 顶层与模块内同名冲突的历史隐患消除；行为不变）。
- `commands/global_proxy.rs` 的 `static PROXY_UPDATE` 提为 `pub`；`commands/mod.rs` 的
  `mod global_proxy` 提为 `pub mod`（仅可见性，无逻辑变化）。
- host 新增 helper：`proxy_update_guard` / `set_global_proxy_url` / `profile_create` /
  `profile_update` / `profile_delete` / `profile_clear_current` / `custom_icon_add|rename|delete` /
  `skill_restore_backup`。

#### 跳过清单（严格排除项，剩余边界）
- **failover 三件套**（add/remove/set_auto_failover_enabled）：契约虽清晰，但每条尾部依赖
  `crate::tray::refresh_tray_menu(app)`（AppHandle 托盘重建），且 remove/set 走 proxy_service
  运行态切换链（`mode::controller::lock_settled` + `switch_route_for_failover_locked`）与
  B4 变体事件 `"source":"failoverEnabled"`——需宿主会话先定 HostOps.tray_actions 的实际语义
  再接，单列下一批。
- **openclaw set_* 5 条**：入参为结构化配置对象（OpenClawDefaultModel/CatalogEntry/
  AgentsDefaults/EnvConfig/ToolsConfig），契约同样清晰，属"下批直取"档。
- pi_prompt 4 条、workspace 写 4 条、dsh 登录 4 条、s3/webdav 同步 8 条、import_export
  备份写 3 条、settings restore_codex_unified_history：均契约清晰可下批批量接。
- 其余为网络（fetch_*/diagnose/test/sync）、探测（get_tool_versions/probe/scan_local_proxies/
  installation_reports）、对话框/AppHandle/Channel/子进程档。

### A-1 写路径第二批（第七批，2026-12-24）：14 条写命令（**默认+feature 双轮通过，EXIT=0**；追加 2 条后备跑默认 21.38s / feature 21.20s；注册总数 **157 → 171**）

cargo 已于放行后完成：staging cc-switch-check17，默认 34.82s / feature 1m59s 首轮双零
（修一处 validate_* 路径 E0425 后复跑通过），追加备份两条后复跑默认 21.38s / feature 21.20s，
均零错零警 EXIT=0；项目↔暂存全量 .rs SHA-256 一致。注册计数（多行正则）**171**。

#### 接入清单（键名逐条对照前端 api 原文；全部无 emit——对照上游实现核过）

| 命令 | 上游出处 | 键名依据 |
|---|---|---|
| `set_openclaw_default_model` | openclaw_config.rs:754 | `{model}`；OpenClawDefaultModel 自带 camelCase+Deserialize |
| `set_openclaw_model_catalog` | openclaw_config.rs:793 | `{catalog}` |
| `set_openclaw_agents_defaults` | openclaw_config.rs:834 | `{defaults}` |
| `set_openclaw_env` | openclaw_config.rs:874 | `{env}` |
| `set_openclaw_tools` | openclaw_config.rs:901 | `{tools}` |
| `replace_pi_prompt_file` | prompt.rs:118 | `{kind, expectedRevision, content}`（prompts.ts:76-80） |
| `delete_pi_prompt_file` | prompt.rs:128 | `{kind, expectedRevision}`（prompts.ts:87） |
| `upsert_pi_prompt_template` | prompt.rs:141 | `{slug, originalSlug(null 可), expectedRevision, content}`（prompts.ts:100-105） |
| `delete_pi_prompt_template` | prompt.rs:152 | `{slug, expectedRevision}`（prompts.ts:112-115） |
| `write_daily_memory_file` | workspace.rs:137 | `{filename, content}`；校验+目录创建+原子写全照抄（错误文案照抄） |
| `delete_daily_memory_file` | workspace.rs:288 | `{filename}`；幂等删除照抄 |
| `write_workspace_file` | workspace.rs:326 | `{filename, content}`；白名单校验照抄 |

实现备注：workspace/daily-memory 三条与 pi_prompt/openclaw set 系在上游即同步 fs/json 操作
（无 await/网络），本端用 reg_sync 直调服务函数，不造中间层；`validate_filename` /
`validate_daily_memory_filename` 提为 pub(crate)（commands/workspace.rs），`mod workspace`
提为 pub mod（commands/mod.rs）——均仅可见性变化。

#### 追加接入（同批，settings.ts 备份管理页配套）
- `rename_db_backup` `{oldFilename, newName}`（import_export.rs:196；Database::rename_backup spawn_blocking 同型）
- `delete_db_backup` `{filename}`（import_export.rs:209；同上）

#### 未接（边界说明）
- **create_db_backup**：依赖运行时 db 文件路径语义（backup_database_file），单独评估；
- failover 三件套（等 HostOps.tray_actions 语义）、dsh 登录（子进程/凭据）、
  s3/webdav（网络）、usage fetch_*（网络）、deeplink（Channel/窗口）、pi/others 探测档不变。

### A-1 写路径收尾批（第八批，2026-12-24）：failover 全套 + create_db_backup（**双轮通过 EXIT=0；注册 171 → 177**）

staging cc-switch-check18：默认 35.62s（修 E0433 Self 路径 ×7、E0283 Ok 标注 ×2 后复跑）/
feature 2m08s，均零错零警；项目↔暂存全量 .rs SHA-256 一致。

#### 接入清单（6 条；键名照 failover.ts:19-45 / settings.ts:646）

| 命令 | 上游出处 | 说明 |
|---|---|---|
| `get_failover_queue` | failover.rs:158 | 只读但同页配套，Codex/Agy 过滤逻辑逐段照抄 |
| `get_auto_failover_enabled` | failover.rs:215 | proxy_config 读取（spawn_blocking+block_on） |
| `add_to_failover_queue` | failover.rs:183 | require_failover_app/provider 校验内联（中文错误文案照抄） |
| `remove_from_failover_queue` | failover.rs:198 | ctx.app_state().proxy_service（Clone）去队+清熔断 |
| `set_auto_failover_enabled` | failover.rs:231-357 | lock_settled→空队列自动入 P1→先切 P1 再写开关全链照抄；成功开启时经 B4 发 `provider-switched` `{appType, providerId, source:"failoverEnabled"}`（failover.rs:346-351 原文 payload）——**本批唯一 emit** |
| `create_db_backup` | import_export.rs:142 | 一致性快照→备份文件名；主库缺失文案照抄 |

#### 决策记录（对应指挥官三点指令）
1. **failover 未新增 HostOps 字段**：上游尾部 `refresh_tray_menu(app)` 是纯 AppHandle 机制
   （tray.rs:3621-3638：Linux 原生菜单重建 / 其它平台 sync_tray_status + notify_changed），
   headless 下 QML 侧自订阅 get_failover_queue 刷新即可等价；ProxyService 本身即
   `Arc<RwLock<Option<AppHandle>>>` 设计，无 handle 时静默 no-op 与上游一致。
2. **create_db_backup 已纳入**：入参为零，路径由 db 连接自身决定（backup_database_file
   内部锁+快照），不新增目录假设；编译验证通过，运行期未触发。
3. **其余 State-only 遗漏复核**：check_env_conflicts 表面无依赖，实为注册表扫描
   （Windows reg）归探测档不接；plugin.rs apply/clear_claude_onboarding_skip 两条为
   写文件但契约含 AppHandle 语义关联（Claude Desktop 重启提示）留待宿主会话定夺；
   set_opencode_default_model（provider.rs:1169）为单字符串写 opencode.json，属可下批
   直取档（本批已满 6 条高价值项，不再扩面）。

### A-1 清零批（第九批，2026-12-24）：4 条写命令 + **A-1 自动化可接面正式清零**

状态：**cargo 已于放行后双轮通过 EXIT=0**（staging cc-switch-check19：默认 2m27s / feature 2m26s，均零错零警一次通过；项目↔暂存全量 .rs SHA-256 一致）。
静态自检已过：camelCase 审计 MISSING RENAME: none；三文件括号平衡；注册计数
（多行正则）**177 → 181**。放行后跑默认 + feature 双轮。

#### 接入清单（4 条，全部无 emit——上游实现逐条核过）

| 命令 | 上游出处 | 键名依据 |
|---|---|---|
| `set_opencode_default_model` | provider.rs:1169 | `{model}`（providers.ts:301）；opencode_config 单字符串写 |
| `apply_claude_plugin_config` | plugin.rs:5 | `{official}`（settings.ts:196）；write/clear claude config 分支照抄 |
| `apply_claude_onboarding_skip` | plugin.rs:15 | 无参（settings.ts:200）；~/.claude.json hasCompletedOnboarding=true |
| `clear_claude_onboarding_skip` | plugin.rs:21 | 无参（settings.ts:204）；删该字段 |

上批对 plugin 两条的留批顾虑（"涉 Claude Desktop 重启提示语义"）经读上游实现**证伪**：
apply_* 只写 ~/.claude* 配置文件，无任何窗口/托盘动作，直接接入无需 HostOps 扩展。
可见性变更：lib.rs `mod claude_mcp/claude_plugin` → `pub mod`（仅可见性）。

#### ★ A-1 自动化可接面正式清零（终态声明）

复核口径（INVENTORY 逐条表 + 逐条读上游实现体，非仅看依赖列）：

- **纯函数档：剩 0**。
- **State-only 档：剩 81 条，全部有明确类别归属，无一属"A-1 可直接接线"**：
  | 类别 | 条目（代表） | 归属 |
  |---|---|---|
  | 网络抓取 | fetch_models_dev/modelinfo/exchange_rates、fetch_models_for_config、get_agy_models/get_opencode_models、diagnose_ip/test_proxy_url、search_skills_sh、s3/webdav 全套、copilot_vscode sync 系、model_fetch 3 条 | P1b/网络批 |
  | 探测/工具族 | get_tool_versions/installation_reports/updates、list/probe_tool_installations、prepare_tool_uninstall、run_tool_lifecycle_action、check_env_conflicts（注册表扫描）、scan_local_proxies、get_balance/quota 系、copilot_vscode status/targets | 探测批 |
  | 子进程/凭据/终端 | dsh 登录 4 条、agy/codebuddy/workbuddy open_* 系、workbuddy_model_owners、get_pi_session_discovery | 对应页批次 |
  | AppHandle/reveal/opener | reveal_app_log_file、open_cc_switch_skills_dir、open_workspace_directory、open_portable_update_download、launch_hermes_dashboard、open_hermes_web_ui、check_for_updates、set_window_theme | A-2（HostOps 对话框/reveal 扩展后批量） |
  | 更新/重启 | check/download/install app_update、restart_app、restore_codex_unified_history | A-2 更新族 |
  | Channel/字节流/窗口 | stream_session_messages、sync_session_index、export_session_markdown、get_session_block_content/image、deeplink 4 条 | B 档（Phase 2 传输机制） |
  | 其它 | acknowledge_codex_stale_clients、restart_codex_app_server_daemon、plugin_manager marketplace 增删、get_claude_desktop_status（proxy_service.is_running 可接但属 desktop 页配套，随页批次）等零散 | 随各自页面批次 |

⇒ **后续任何新接入都应由页面需求或宿主能力扩展（A-2/B 档）驱动，不再有"纯接线"存量。**

## B 类 Channel 替代契约（第十批，2026-12-24）：**默认+feature 双轮通过，EXIT=0**（暂存树 cc-switch-prismqml-build\backend，默认 2m38s / feature 2m55s，均零错零警；项目↔暂存逐文件 SHA-256 一致；注册总数 **185**）

上游三条命令用 tauri `ipc::Channel` 推送流式结果；PrismQML 宿主无 per-invocation
Channel 概念，统一改走 B4 事件通道（`HostOps.emit_event`）。约定：命令**立即返回**
JSON，后续推送按事件名 `<command>:chunk` / `<command>:done` / `<command>:error` 发出，
payload = **上游 Channel 消息原样 JSON 外包 `{requestId, ...}`**（requestId 键在最前）。
QML 消费方（providers/shell 会话）按本节对齐即可，两边都以上游为准。

### 1. `stream_session_messages`（上游 commands/session_manager.rs:93-137）

- 参数：`{ providerId, sourcePath }`（sessions.ts:101-105 原文键；上游多一个
  `onChunk: Channel` 不入 payload）。
- 返回：`{ "requestId": <uuid v4> }`（host 生成；上游无 id 概念，此为替代契约新增，
  QML 用它把事件与自己发起的请求配对）。
- 事件序列（与上游发送顺序一致 Header→Messages*→Done）：

| 事件 | 时机 | payload（原 TranscriptChunk serde 外包 requestId） |
|---|---|---|
| `stream_session_messages:chunk` | 首包 | `{requestId, type:"header", total, turns:[{turnId, firstMessageIndex, lastMessageIndex}], cached, parseMs}` |
| `stream_session_messages:chunk` | 每批 | `{requestId, type:"messages", start, messages:[…]}` |
| `stream_session_messages:done` | 收尾 | `{requestId, type:"done", payloadBytes}` |
| `stream_session_messages:error` | 读取失败 | `{requestId, type:"error", message}` |

字段出处：TranscriptChunk serde `tag="type", rename_all_fields="camelCase"`
（session_manager/model.rs:386-409）；TurnIndex camelCase（model.rs:411-416）；
`payloadBytes` = transcript.approx_bytes（cache.rs:31）；分块切法照上游
`chunk_ranges`（cache.rs:327）。上游失败时"先发 Error 再 reject 同一文案"——本端
命令 future 已先返回 requestId，错误只在 `:error` 一处可见（差异已在实现注释注明）。

### 2. `get_session_image`（上游 commands/session_manager.rs:158-169）

- 参数：`{ providerId, sourcePath, image }`（sessions.ts:129-133）；image 为
  ImageRef `{source:{…Inline/LocalFile}, mediaType, size[, alt]}`
  （model.rs:360-382 camelCase）。
- 返回：**`{ "mediaType": string, "base64": string }`**（STANDARD base64）。
  上游返回 `tauri::ipc::Response`（字节 + content-type，前端转 Blob，sessions.ts:125-133），
  headless 无 Response 概念，故改 base64 并显式带 mime；QML 侧需自行解码成图片源。
- 无事件。错误文案 `Failed to load session image: …` 照上游。

### 3. `start_mcp_connectivity_checks`（上游 commands/mcp.rs:14-30）+ 配套取消

- 参数：`{ serverIds }`（mcp.ts:32-35；上游另有 `onResult: Channel` 不入 payload）。
- 返回：`{ "requestId": <batchId uuid v4> }`——上游命令本身就返回 batchId
  （mcp_connectivity.rs:80 `Uuid::new_v4`），故 requestId 即上游语义的 batchId。
- 事件：

| 事件 | 时机 | payload |
|---|---|---|
| `start_mcp_connectivity_checks:chunk` | 每台服务器检出 | `{requestId, serverId, status}`，status ∈ `"connected"\|"authRequired"\|"failed"`（ConnectivityResult camelCase，mcp_connectivity.rs:54-59；枚举 serde mcp_connectivity.rs:46-52） |
| `start_mcp_connectivity_checks:done` | 收齐 serverIds 条数 | `{requestId, received}` —— **替代契约新增**（上游靠 Channel 关闭表达结束，无显式完成事件） |

- 配套 `cancel_mcp_connectivity_checks`（上游 mcp.rs:33-35）同批接入：参数
  `{ batchId }`（mcp.ts:40-42），返回 null；同步取消，无事件。

### 批次收尾修复记录（4 编译错 + 1 契约缺口，均由 rust-host 构建暴露）
| # | 问题 | 修法 |
|---|---|---|
| ① | E0599 `Map::drain` 不存在（serde_json 1.0.157） | `emit_wrapped` 改为 `if let Value::Object(obj)` move 后逐键 insert，requestId 仍置首 |
| ② | E0521 `image: &ImageRef` 借用逃逸 spawn_blocking | clone 成拥有值再 move（mod.rs session_image） |
| ③ | E0382 `request_id` move 进 tokio::spawn 后又作返回值 | spawn 前 `let return_id = request_id.clone()`，闭包持原值、返回值用副本 |
| ④ | E0282 `reg_sync!` 闭包 `_args` 类型不可推断 | 显式标注 `\|_args: &Value\|`（同文件既有写法） |
| ⑤ | **契约缺口**：过滤后 total=0（空列表/id 全不存在）时不发 `:done`，QML 停在 checking | 上游 `start_checks` 对空集合立即收尾、on_result 一次不调（mcp_connectivity.rs:84-105），useMcpConnectivity.ts 以 pending 清空判完成（hooks/useMcpConnectivity.ts:76-90）——headless 无 Channel 关闭信号，故 total==0 时**立即发 `:done {requestId, received:0}` 并直接返回** |

### 未验证项
- `:done` 计数完成语义未真实运行验证（上游对每个传入 server 必产一条结果，理论一一对应；
  total=0 分支现为确定性发帧，但同样待 host selftest 实跑确认 QML 侧解除 checking）。
- `start_mcp_connectivity_checks:error` 事件本端**不发射**（上游亦无该路径，失败落
  `status:"failed"`）；McpPage.qml:94-102 的订阅是无害防御分支，保留不改。

## V1.2 可行性分级：剩余未接入命令（2026-12-24，只读盘点）

**口径修正**：先前"81 条 State-only"是按 INVENTORY 表格 State/Tauri 两列粗略统计。本轮逐条
读上游函数体重新分级，口径改为 **`State` 列非 `—` 且 Tauri 依赖列为 `—`**（即参数带托管状态、
签名不直接要 AppHandle/Window/Channel）：**严格 78 条**（含 5 条上游定义未在本次扫描中解析到的）。
以下全部结论来自上游源码逐条阅读，非推测。

### 按依赖形态分布（78 条）

| 形态 | 条数 | headless 可否实现 |
|---|---|---|
| PURE（纯库调用/spawn_blocking/fs/本地 db） | **17** | ✅ 全部可直接接 |
| PROBE（探测族：工具版本/安装清单/配额/quota/vscode 同步发现） | 17 | ⚠️ 技术可做（spawn_blocking + 子进程/本地扫描），但多为**重探测**，须遵守主线程纪律且耗时不可控 |
| NET（reqwest/fetch_*） | 16 | ✅ 可做（本仓已有 reqwest；`no_proxy()` client 已存在），代价是网络错误处理与超时契约 |
| HANDLE / OPENER（AppHandle 或 host_open/opener/reveal） | 21 | ⚠️ 需 HostOps 扩展（reveal/open/launch 语义），现有 `open_external`+`tray_actions` 只覆盖"浏览器打开链接"和"打开配置目录" |
| DIALOG / BYTES / PROC / EMIT | 7 | ❌ 系统文件对话框（3）、tauri Response 字节流（1）、启动 GUI 程序（1）、emit 已可经 B4 |

**关键判定**：17 条 PURE 里真正属于"用户可见且现在就能做"的只有 **7 条**——其余被自身实现
里的隐藏依赖挡掉（下表逐条注明），不是分级保守。

### P1 清单（7 条，建议下一批）

| # | 命令 | 上游 | 键名（前端 api） | 为什么是 P1 | 备注/所需 HostOps |
|---|---|---|---|---|---|
| 1 | `get_claude_login_switch` | commands/claude_account.rs:79（`login_switch_status` :68-76 为纯 spawn_blocking，无 IO） | `{}`（auth.ts:381） | Auth 页登录切换开关状态，纯本地 snapshot 读取，零副作用 | 无 |
| 2 | `restore_codex_unified_history` | commands/settings.rs:387 | `{}`（settings.ts:93） | 关闭统一会话开关时的确认弹窗动作；幂等可重试，纯 fs+db | 无（B4 事件已备，上游此处也无 emit） |
| 3 | `acknowledge_codex_stale_clients` | commands/proxy.rs:168 | `{}`（proxy.ts:129） | 「Codex 可能还在用旧模型」提示的消抖记录，写 DeviceStore；代理页可见 | 无 |
| 4 | `get_opencode_models` | commands/model_fetch.rs:119 | `{}`（model-fetch.ts:136） | OpenCode 模型列表（读本地 opencode 配置，非网络） | 无 |
| 5 | `get_agy_models` | commands/model_fetch.rs:23 | `{apiKey?, baseUrl?}`（model-fetch.ts:123） | Antigravity CLI 模型列表；⚠️ 实为**拉起 agy 子进程**（`background_command` + `--gemini_dir` 临时目录），但契约清晰、已有 P1a 同族先例 | 无；需接受子进程延迟（30s 级超时在上游 CHECK 内） |
| 6 | `test_api_endpoints` | commands/provider.rs:980 | `{urls, timeoutSecs?}`（vscode.ts:21） | Provider 表单「测试端点」按钮，返回逐条延迟；headless 只需 reqwest | 无 |
| 7 | `search_skills_sh` | commands/skill.rs:271 | `{query, limit, offset}`（skills.ts:327） | Skills 页搜索框（远程 skills.sh 检索）；args 结构体 `SearchSkillsShArgs` 早已建好待用 | 无 |

> 说明：#5/#6/#7 各含一次网络或子进程，但都在**用户显式点击后**发生、有明确超时与错误文案，
> 符合主线程纪律（spawn_blocking/async 内完成），故仍列 P1 而非 P2。若指挥官要求"零外部 IO"
> 的极严 P1，则收缩为 #1–#4 共 4 条。

### P2（可做但价值低，10 条）

- dsh 账号四件套 `dsh_account_sign_out/login_start/login_poll/login_cancel`
  （commands/dsh.rs:13/19/26/31；dsh.ts:53-60）——分类器标 PURE，实际 `start_login` 走
  `platform_call` HTTP（services/dsh_account.rs:321-329）+ 本机回调端口监听；DSH Desktop 页未做，
  接了也看不见。
- `add_plugin_marketplace` / `remove_plugin_marketplace`（plugin_manager.rs:72/80）——插件市场页
  未排期；`source: String` 可能是 URL 或路径，接入前须先定语义。
- `get_install_manager_availability`（misc.rs:1102）、`prepare_tool_uninstall`（misc.rs:564）
  ——Apps 页安装管理器细节，属探测族边缘。
- `set_preferred_tool_installation`（misc.rs:2987）——依赖已注册的偏好读命令配对使用，单独接无意义。

### P3（不做，理由）

| 组 | 条数 | 不做理由 |
|---|---|---|
| 更新/重启族（check_app_update_available、download_app_update、install_update_and_restart、restart_app、open_portable_update_download、check_for_updates） | 6 | 全部 AppHandle：updater 插件 + 进程重启 + opener，需 A-2 的 HostOps.process/updater 扩展；V1.2 无用户价值 |
| reveal/open 目录族（reveal_app_log_file、open_cc_switch_skills_dir、get_cc_switch_skills_dir、open_workspace_directory、reveal_backup_location、reveal_session_path、delete_backup_location、launch_hermes_dashboard、open_hermes_web_ui、agy/codebuddy/workbuddy open_*） | 10 | 需 `HostOps.reveal/open_dir/launch` 新能力；建议等外壳会话提出 QML 侧实际需求再一次性扩三个 Option 字段 |
| 系统对话框族（open_file_dialog、save_file_dialog、open_zip_file_dialog、export_session_markdown、sync_current_providers_live） | 5 | A-2 既定扩展点（pick_file/save_file），且其中 export 还要 Channel 语义 |
| 探测重活族（get_tool_versions、list_tool_installations、probe_tool_installations、get_tool_installation_reports/updates、run_tool_lifecycle_action、check_env_conflicts、scan_local_proxies、get_balance、get_coding_plan_quota、*_quota×5、get_pi_session_discovery、workbuddy_model_owners、copilot_vscode 三条） | 约 20 | 每条都要子进程/注册表/全盘扫描；Apps 与订阅页在 V1.2 未排期，接了不显示；且多数耗时 >1s 需要独立进度 UI（B 档通道）才不卡界面 |
| 同步族（s3_* 4 条、webdav_* 4 条、fetch_exchange_rates、fetch_modelinfo_dev、fetch_models_dev、fetch_models_for_config、diagnose_ip、test_proxy_url、fetch_deeplink_icon、merge_deeplink_config） | 13 | 纯网络且 V1.2 无对应页面；`get_global_proxy_url` 一类只读项已随写路径批接入，剩下的都是要用户配置远端凭据才可用的 |
| deeplink/窗口/字节流（peek_pending_deeplink、ack_pending_deeplink、set_window_theme、get_session_block_content、sync_session_index） | 5 | 分别需窗口机制（set_window_theme）、系统托盘深链队列（deeplink）、tauri Response 字节流或 Channel（block_content/session index）——归 B 档 Phase 2 |

### 结论
- **A-1/V1.2 可接面确认见底**：17 条 PURE 中 7 条进 P1、10 条 P2；其余 14 条被隐藏依赖
  （子进程/网络/未排期页面）挡在 P2/P3。
- **下一步唯一增量来源是 HostOps 能力扩展**：`reveal_path` / `open_dir` / `launch_app` /
  `pick_file`+`save_file` / `process.restart`，落地后可一次吃掉 P3 里约 25 条。建议由宿主会话
  按外壳实际需求提字段签名，本会话再批量接线。

## V1.2 P1 七条契约（第十一批，2026-12-24）：**双轮通过，EXIT=0；注册 185 → 192**

验证：暂存 cc-switch-check20 默认轮 **2m34s EXIT=0**（一次通过，无修错轮）、
feature 轮 **2m22s EXIT=0**，均零错零警；项目↔rust-host 暂存树逐文件 SHA-256
一致（同步 host/mod.rs、host/args.rs 两文件），`src/src` 嵌套 = False。
静态自检（写码轮）：camelCase 审计 MISSING RENAME none、括号平衡 0。

### QML 消费侧核对（只读，7 条逐条）
| 命令 | QML 消费点 | 与契约一致性 |
|---|---|---|
| `get_claude_login_switch` | pages/auth/AuthPage.qml:40-65 | ✅ `{active, blocked("wsl"/"overrideDir"), live}` 三键全对，含 null 兜底 |
| `acknowledge_codex_stale_clients` | App.qml:184-225 | ✅ 无参、忽略返回值；仅 `staleClients.unverified` 为真才发（照上游 dismiss 判定）。其注释指出数据源 `get_proxy_stack` 尚未注册（本清单 P2），提示条恒不显示属预期 |
| `test_api_endpoints` | pages/providers/ProviderFormDialog.qml:155-183 | ✅ `{urls:[url], timeoutSecs}` 入参与 `[{url, latency, status, error}]` 读取全对 |
| `get_agy_models` | 同上 :186-226 | ✅ `{apiKey, baseUrl}`（空串转 null）与 `FetchedModel.id` 读取一致 |
| `get_opencode_models` | 同上 :203 | ⚠️ 入参 `{}` 正确；但显示逻辑读 `m.id`+`m.modelId`，而 `OpenCodeModelRef` 只有 `{providerId, modelId}`（model_fetch.rs:11-14）⇒ opencode 分支会显示成 `":xxx"`（前缀空）。**QML 侧一处小瑕疵**，backend 返回形状照上游无误 |
| `search_skills_sh` | pages/skills/SkillsPage.qml:97-135 | ✅ `{query, limit, offset}` 入参与 `result.skills[].key/name` 读取一致（SkillsShDiscoverableSkill skill.rs:361-370 camelCase） |
| `restore_codex_unified_history` | pages/settings/SettingsPage.qml:135-175 | ✅ `{restoredJsonlFiles, restoredStateRows, skippedReason?}` 四分支 toast 照上游 CodexAuthSettings.tsx:110-132，且尊重 skippedReason 缺省省略语义 |

providers/shell 两条线按下表写 QML；返回体键名全部照上游 serde derive（`rename_all="camelCase"`），
逐条附上游命令出处与前端调用点。

| # | 命令 | 参数（键名） | 返回 | 上游命令出处 | 前端调用点 | 对应页面 |
|---|---|---|---|---|---|---|
| 1 | `get_claude_login_switch` | `{}` | `{active: bool, blocked?: string\|"wsl"\|"overrideDir", live?: string}` | commands/claude_account.rs:79（内部 `login_switch_status`:68-76） | lib/api/auth.ts:380-382；components/providers/forms/shared/OfficialAccountManaged.tsx:37 | Auth / 官方账号卡管理 |
| 2 | `restore_codex_unified_history` | `{}` | `{restoredJsonlFiles: u64, restoredStateRows: u64[, skippedReason]}`——**skippedReason 为 None 时该键省略**（上游 `skip_serializing_if`，settings.rs:334） | commands/settings.rs:387-411 | lib/api/settings.ts:92-94；components/settings/CodexAuthSettings.tsx:113-115 | Settings · Codex 认证（关闭统一会话确认弹窗） |
| 3 | `acknowledge_codex_stale_clients` | `{}` | `null`（上游 `Result<(), String>`） | commands/proxy.rs:168-177 | lib/api/proxy.ts:128-130 | Proxy 页「Codex 可能还在用旧模型」提示消抖 |
| 4 | `get_opencode_models` | `{}` | `[{providerId, modelId}]`（OpenCodeModelRef camelCase，model_fetch.rs:11-14） | commands/model_fetch.rs:119-155（spawn_blocking 跑 `opencode models`，20s 超时） | lib/api/model-fetch.ts:135-137 | Provider 表单 · OpenCode 模型选择 |
| 5 | `get_agy_models` | `{apiKey?, baseUrl?}`（两键前端以 `\|\| null` 传，故可空） | `[FetchedModel]`→`{id, ownedBy?}`（services/model_fetch.rs:16-19） | commands/model_fetch.rs:23-110（agy CLI 子进程 + 临时 gemini_dir） | lib/api/model-fetch.ts:120-126；components/providers/forms/GeminiFormFields.tsx:101 | Provider 表单 · Antigravity/Gemini |
| 6 | `test_api_endpoints` | `{urls: string[], timeoutSecs?}` | `[{url, latency?: number, status?: number, error?}]`（EndpointLatency speedtest.rs:14-19） | commands/provider.rs:980-985 | lib/api/vscode.ts:17-25；components/providers/forms/EndpointSpeedTest.tsx | Provider 表单 · 端点测速按钮 |
| 7 | `search_skills_sh` | `{query, limit, offset}` | `{skills: [...], totalCount, query}`（SkillsShSearchResult skill.rs:352-356） | commands/skill.rs:271-280 | lib/api/skills.ts:327（hooks/useSkills.ts:699） | Skills 页搜索框 |

实现备注：
- #1/#2 为纯本地读写，helper 与上游同型（#2 保留 upstream 两条日志分支与 `skipped_reason`
  缺省省略语义）；#3/#4/#7 直接复用上游 pub 命令函数（无 State 参数）。
- #5/#6 含子进程/网络，但均为**用户点击触发**且上游自带超时与错误文案，符合主线程纪律。
- 本批 7 条**均无 emit**（对照上游实现核过），事件通道不变。
- 新增 Args：`GetAgyModelsArgs`、`TestApiEndpointsArgs`；`search_skills_sh` 复用既有
  `SearchSkillsShArgs`（此前建好待用）。可见性变更：无。

## V1.3 HostOps 能力扩展契约（2026-12-24；**能力 B+C 双轮通过 EXIT=0**，注册 192 → **199**）

前提：现有 `HostOps` 五个必填字段（config_dir/pick_directory/open_external/
open_app_config_folder/tray_actions）+ 一个 `Option` 事件字段（mod.rs:50-70）。
新增能力**全部走 `Option<Arc<dyn Fn …>>`**，沿用 emit_event 的向后兼容约定：
宿主未注入 ⇒ 命令返回「宿主不支持：<能力>」错误字符串，**不 panic、不改命令返回值形状**。
rust-host 按签名评估 Qt 侧实现即可；backend 侧接线由本会话后续批次完成。

### 能力表（Rust 签名 + 语义 + None 行为）

```rust
pub struct FileDialogRequest {
    /// QFileDialog::getSaveFileName/getOpenFileName 的标题；null 时用命令自带默认文案
    pub title: Option<String>,
    /// 过滤器描述与扩展名，照上游 add_filter：如 ("SQL", ["sql"]) / ("ZIP / Skill", ["zip","skill"])
    /// / ("Markdown", ["md"])
    pub filters: Vec<(String, Vec<String>)>,
    /// getSaveFileName 的初始文件名；仅 save 语义时有值
    pub default_name: Option<String>,
}

pub struct HostOps {
    /* …既有字段… */

    /// 【能力 A】文件对话框（save/open 二合一，**异步回调**）。
    /// 参数 `(requestId, FileDialogRequest)`；实现方在自己的线程里弹 Qt 对话框，
    /// 结果经 `dialog_result` 回投（见下）。**不得**在回调内阻塞等待——
    /// 上游三处 dialog 命令都是 `blocking_*_file()`，headless 下必须换成回调，
    /// 否则会死锁 GUI 线程（Qt 模态对话框要求在主线程弹出且期间跑事件循环）。
    pub pick_file: Option<Arc<dyn Fn(FileDialogRequest, String) + Send + Sync>>,

    /// 【能力 A 的回程】host → backend 投递对话框结果：`(requestId, Option<路径>)`。
    /// `None` = 用户取消（对应上游 `Ok(None)`）。由 rust-host 在 Qt 对话框关闭后调用；
    /// backend 侧据此 resolve 挂起的 oneshot channel。
    pub post_dialog_result: Option<Arc<dyn Fn(String, Option<String>) + Send + Sync>>,

    /// 【能力 B】在文件管理器中显示某项（文件或目录）。
    /// 对应上游 host_open::reveal_path（host_open.rs:53-63）：目录→打开目录、
    /// 文件→选中该文件；Windows 上须先把 `\\?\` 前缀去掉（dunce::simplified 同义）。
    pub reveal_path: Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,

    /// 【能力 C】用系统默认程序/文件管理器打开一个**已存在**的路径。
    /// 对应上游 host_open::open_path（host_open.rs:37-46）。与既有 `open_external`
    /// 的区别：open_external 语义偏「浏览器打开链接」（tray_actions.open_website 已占），
    /// 这里专用于目录/本地文件，且失败信息面向用户。
    pub open_path: Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,

    /// 【能力 D】启动一个外部可执行/命令行（终端或桌面程序）。
    /// 参数 `(program, args, cwd, label)`；`label` 仅用于日志与错误文案
    /// （上游 launch_terminal_running 的 label 用途，terminal_launch.rs:2596-2601）。
    /// 实现方 spawn 后**立即返回**（不等子进程结束）；错误字符串照上游风格。
    pub launch_process: Option<Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(), String> + Send + Sync>>,

    /// 【能力 E】重启本应用（含退出前的收尾）。
    /// 上游 restart_app（settings.rs:413-431）三步：保存窗口状态 → cleanup_before_exit
    /// → restart_process。headless 下这三步都在宿主侧（PrismQML 没有 tauri 生命周期），
    /// 故整段交给宿主；backend 只在调用前后发必要日志。**fire-and-forget 语义**：
    /// 返回 Ok(()) 表示"已提交重启"，不保证进程真的换了（上游同样先返 Ok(true) 再后台重启）。
    pub restart_app: Option<Arc<dyn Fn() + Send + Sync>>,
}
```

#### 同步/异步语义细则

| 能力 | 调用线程 | 阻塞约束 | backend 侧用法 |
|---|---|---|---|
| A `pick_file` + `post_dialog_result` | backend worker（spawn_blocking/async task） | 回调内**只入队**，绝不 wait；真正的对话框在 Qt 主线程弹 | `tokio::sync::oneshot` 挂起 → 调 `pick_file(req, id)` → `.await` 结果；`post_dialog_result(id, path)` 内 `send`。超时建议 5 min（用户慢慢挑文件），超时按取消处理 |
| B `reveal_path` | backend worker | **可同步阻塞**（Windows ShellExecute 秒级返回） | 直接调用，`Err` 转成命令错误（上游文案「打开文件夹失败: {e}」） |
| C `open_path` | backend worker | 同上 | 同上 |
| D `launch_process` | backend worker | spawn 即返；**不得** wait 子进程 | 直接调用；上游本身也是 spawn 不 wait |
| E `restart_app` | backend worker | 同步返回即可，宿主内部自己异步收尾 | 调用后命令立即返回 `true`（照上游时序） |

**为什么 A 必须拆成两个字段**：Qt 的 `QFileDialog` 要在 GUI 线程弹并跑模态事件循环，
而命令 future 跑在 tokio worker 上。单字段同步签名会逼实现在 worker 里 `block_on` GUI，
死锁；因此"发出请求"与"投递结果"必须是两个方向的两把回调。这也是唯一一处
非纯函数式字段对（成对出现），rust-host 侧需要保存 requestId ↔ QFileDialog 的映射。

### 每个能力解锁的命令（上游出处 / 前端调用点 / 我们的页面）

#### 能力 A · 文件对话框（3 条 + 1 条写文件前置）
| 命令 | 上游 | 前端调用点 | 我们的页面 |
|---|---|---|---|
| `open_file_dialog` | import_export.rs:113-123（filter SQL） | settings.ts:212 | Settings · 导入配置 |
| `save_file_dialog` | import_export.rs:98-110（filter SQL + defaultName） | settings.ts:208 | Settings · 导出配置（`export_config_to_file` 的前置：filePath 来自此对话框） |
| `open_zip_file_dialog` | import_export.rs:126-136（filter zip/skill） | skills.ts:368 | Skills · 从 ZIP 安装（`install_skills_from_zip` 前置） |
| `export_session_markdown` | session_manager.rs:320-345（filter md，内置 save 对话框 + 写盘） | sessions.ts:142 | Sessions · 导出 Markdown |

#### 能力 B · reveal_path（3 条）
| 命令 | 上游 | 前端调用点 | 我们的页面 |
|---|---|---|---|
| `reveal_session_path` | session_manager.rs:173-182 | components/sessions/reader/PathChip.tsx:97 | Sessions 阅读器路径芯片 |
| `reveal_backup_location` | import_export.rs:240-245 | settings.ts:677 | Settings · 备份管理 |
| `reveal_app_log_file` | config.rs:315-329（内部走 opener plugin，无 AppHandle 形参但依赖 opener） | settings.ts:181 | Settings · 日志 |

#### 能力 C · open_path（4 条）
| 命令 | 上游 | 前端调用点 | 我们的页面 |
|---|---|---|---|
| `open_cc_switch_skills_dir` | skill.rs:249-258 | skills.ts:313 | Skills · 打开目录 |
| `open_workspace_directory` | workspace.rs:345-… | workspace.ts:54 | Workspace/Memory 页 |
| `get_cc_switch_skills_dir` | skill.rs:243-245（纯字符串，其实**不依赖宿主**——列此仅为配套按钮完整） | skills.ts:308 | Skills |
| `open_hermes_web_ui` | hermes.rs:93-… （探活 + open_url；需 C + 既有 open_external） | hermes.ts:28 | Hermes 面板 |

#### 能力 D · launch_process（3 条）
| 命令 | 上游 | 前端调用点 | 我们的页面 |
|---|---|---|---|
| `launch_hermes_dashboard` | hermes.rs:131-141（spawn_blocking → launch_terminal_running） | hermes.ts:33 | Hermes 面板 |
| `workbuddy_account_open_app` | workbuddy_account.rs:116-130 | auth.ts:242 | Auth · WorkBuddy 登录 |
| `launch_session_terminal` | session_manager.rs:219-…（内部 terminal_launch，Windows 下起 powershell/cmd） | sessions.ts:166 | Sessions · 恢复会话到终端 |

> 注：`agy_account_open_desktop`(auth.ts:155) / `codebuddy_account_open_login_terminal`(auth.ts:319)
> 也属"启动外部程序"，但上游实现自带 CLI 定位与退出码文件协议（agY:619-631、
> codebuddy_account.rs:170-172），**不需要新 HostOps 字段**即可接（直接复用现有
> `commands::*` pub 函数）——列此避免 rust-host 多做一层包装。

#### 能力 E · restart_app（4 条）
| 命令 | 上游 | 前端调用点 | 我们的页面 |
|---|---|---|---|
| `restart_app` | settings.rs:413-431 | settings.ts:97 | Settings · 改配置目录后重启 |
| `install_update_and_restart` | settings.rs:436-… | components/DatabaseUpgrade.tsx:102 | 数据库升级弹窗 |
| `download_app_update` | settings.rs:545-… | settings.ts:110 | Settings · 检查更新 |
| `check_app_update_available` | settings.rs:559-… | —（我们 QML 未调） | 低优先 |

### 能力 A 实施记录（第十三批，2026-12-24）：**双轮通过 EXIT=0，注册 207**

#### HostOps 新增两字段（照契约签名落码）

```rust
#[derive(Debug, Clone)]
pub struct FileDialogFilter { pub label: String, pub extensions: Vec<String> }

#[derive(Debug, Clone)]
pub struct FileDialogRequest {
    pub title: Option<String>,
    pub filters: Vec<FileDialogFilter>,
    pub default_name: Option<String>,   // 仅 save 语义有值
}

pub struct HostOps {
    /* …既有九字段… */
    pub pick_file: Option<Arc<dyn Fn(FileDialogRequest, String) -> Result<(), String> + Send + Sync>>,
    pub post_dialog_result: Option<Arc<dyn Fn(String, Option<String>) + Send + Sync>>,
}
```
`without_tray_actions(...)` 已同步置两字段为 `None`。**rust-host 需补两行字面量。**

#### 时序语义（按指挥官指定实现）
| 环节 | 行为 |
|---|---|
| 占位 | `PENDING_DIALOGS: OnceLock<Mutex<HashMap<String, oneshot::Sender<Option<String>>>>>`；插入前若表非空 → 立即 `Err("已有对话框待决（<id>），请先完成或取消")`，不排队不覆盖 |
| 发起 | `pick_file(request, request_id)`；返回 Err 则**撤销占位**再报错（否则后续请求全被挡住） |
| 等待 | `tokio::time::timeout(DIALOG_TIMEOUT=300s, rx)`；超时 → 清占位 + warn 日志 + **按取消处理返回 Ok(None)** |
| 回程 | `deliver_dialog_result(id, Option<path>)`：摘表项并 send；**未知/过期 id 静默丢弃**（返回 false，不报错）——与上游 Channel 关闭后 send 失败的 no-op 同义 |
| None | 报「宿主不支持：pick_file（HostOps.pick_file 未注入）」，不 panic |
| 对端丢失 | `rx` 收到 `RecvError`（宿主侧 sender 被丢）同样清占位并按取消处理 |

#### 本批接入的 8 条命令（键名/过滤器逐条照上游原文）

| 命令 | 上游出处 | 键名依据 | filter / default_name 组装依据 |
|---|---|---|---|
| `open_file_dialog` | import_export.rs:113-123 | 无参（settings.ts:212） | `add_filter("SQL", &["sql"])`（:119） |
| `save_file_dialog` | import_export.rs:98-110 | `{defaultName}`（settings.ts:208） | filter SQL + `set_file_name(defaultName)`（:105-106） |
| `open_zip_file_dialog` | import_export.rs:126-136 | 无参（skills.ts:368） | `add_filter("ZIP / Skill", &["zip","skill"])`（:132） |
| `export_session_markdown` | session_manager.rs:320-343 | `{defaultName, content}`（sessions.ts:142） | filter Markdown + set_file_name(defaultName)（:329-331）；选出的路径由**后端写盘**（前端不能指定任意路径），取消返回 null |
| `export_config_to_file` | import_export.rs:29-46 | `{filePath}`（settings.ts:216） | 返回 `{success, message:"SQL exported successfully", filePath}` 三键原样 |
| `import_config_from_file` | import_export.rs:49-78 | `{filePath}`（settings.ts:220） | `sync_mutex` → spawn_blocking{skills 写锁 + import_sql} → `run_post_import_sync` warning → `success_payload_with_warning`（含可选 `warning` 键）**原样**；错误文案「导入配置失败: {e}」照抄 |
| `install_skills_from_zip` | skill.rs:364-375 | `{filePath, currentApp}`（skills.ts:376-379） | run_db_task 同型；返回 `ZipInstallResult{installed, skipped}` |
| `update_tray_menu` | lib.rs:376-397 | 无参（providers.ts:215） | 见下 |

**ConfigTransferResult 说明**：上游没有同名结构体，导入/导出返回的是裸 `Value`
（`{"success":true,"message":…,"filePath"}` / `{"success":true,"message":"SQL imported
successfully","backupId":…[, "warning":…]}`）；本端逐键照抄，`warning` 仅在
`run_post_import_sync` 出错时出现（`skip` 语义由 `attach_warning` 决定，sync_support.rs:264-282）。

#### `update_tray_menu` headless 语义评估与建议（第 3 点）
上游两分支（lib.rs:376-397）本质都是"通知托盘/面板重新取数据"：
- 原生菜单分支：`create_tray_menu` → `tray.set_menu(Some(new))`，返回值＝托盘对象是否存在；
- 托盘面板分支：`refresh_tray_menu(&app)`（内部 `sync_tray_status` + `tray_panel::notify_changed`），
  返回值同样是 `tray_by_id(TRAY_ID).is_some()`。

headless 下没有原生 tray 对象，且 QML 侧 tray-panel 状态本就由前端自行重拉
`tray_panel_state` ⇒ **最小正确实现**：发一次 `tray-refresh-requested` B4 事件
（宿主/前端可据此主动重拉），恒返回 `Ok(true)`（与上游"面板在用即视为成功"同义），
无 HostOps 注入也不报错——避免打挂 providers 页导入成功后的调用链。**不需要新增
HostOps 字段**，也未复用 `tray_actions`（那五个字段语义是窗口动作，不是"刷新状态"）。
若后续宿主确实需要真实重建菜单，再讨论给 TrayActions 加 `refresh_menu` 字段。

#### 静态自检（未编译）
camelCase 审计 MISSING RENAME none；host/mod.rs 与 host/args.rs 括号平衡 0；
注册唯一计数 **207**（199 + 8）。可见性变更：`commands/mod.rs` 的 `mod sync_support`
提为 `pub mod`（host helper 需调其三个 pub(crate) 函数；仅可见性）。

### 宿主能力分支单测（第十四批，2026-12-24）：**`cargo test --lib host_capability_tests` 8 passed / 0 failed**

selftest 触不到这些分支的根因确认成立：`HOST_OPS` 是 `OnceLock`，第二次 `set_host_ops`
静默失败，而 exe selftest 进程里首次注入总是"全字段就绪"那份 ⇒ 「未注入」与
「超时/取消/迟到结果」永远走不到。解决办法是**给被测逻辑开可注入入口**，而不是改测试策略：

| 新增可测内核（生产路径转调它们，行为不变） | 用途 |
|---|---|
| `reveal_path_via(&HostOps, &str)` / `open_path_via(&HostOps, &str)` | 不读全局槽；`host_reveal_path`/`host_open_path` 变为"取槽→转调"两层 |
| `PendingDialogs`（`new/reserve_with_receiver/release/take_sender`）+ `pending_dialogs()` 单例包装 | 待决表成为可 new 的对象；生产仍用进程级单例 |
| `request_file_dialog_in(ops, table, timeout, req)` | 超时与 HostOps 都可注入；`request_file_dialog` 传全局三者 + `DIALOG_TIMEOUT`（**生产默认 300s 未改**） |
| `deliver_dialog_result_in(table, id, path)` | `deliver_dialog_result` 转调它 |

测试模块 `host::host_capability_tests`（`#[cfg(test)]`，8 个用例）覆盖：
① `reveal_path_via`/`open_path_via`/`request_file_dialog_in` 在 None 字段下分别报
「宿主不支持：reveal_path / open_path / pick_file」；② 注入后正确转发路径且回调收到原值；
③ 第二个并发请求报「已有对话框待决」**不入队**，首个超时释放后第三个请求可通过；
④ 注入 60ms 超时 → 返回 `Ok(None)`（按取消，不是 Err）且表已清空、耗时远小于 300s；
⑤ 回投路径能唤醒等待者得到 `Some(path)`，随后**同 id 迟到投递与未知 id 均静默丢弃**
（返回 false、不改状态、不 panic）；⑥ 全局槽未 set 时 helper 返回 Result 而非 panic。
测试用 `tokio::test`（Cargo.toml dev-dependencies 已有 `tokio = { features = ["test-util"] }`，
主依赖含 `macros`/`rt-multi-thread`/`time`/`sync`，无需新增依赖）。
运行命令与结果：

```
cargo test --lib host_capability_tests
→ running 8 tests … test result: ok. 8 passed; 0 failed; 5884 filtered out; finished in 0.42s
```

#### 编译期修复记录（第三、四批合计五处，均为"写码未编译"的代价）
| # | 位置 | 问题 | 修法 |
|---|---|---|---|
| ① | mod.rs:1333 `save_file_dialog` | E0282 闭包参数不可推断 → 加标注后又变 **lifetime may not live long enough**（`&Value` 借活到 async move 块外） | 改在同步段 `parse::<args::SaveFileDialogArgs>(args)?` 取拥有值再进异步块；`reg!` 宏内已传 `&args`，故 parse 不再多一层 `&` |
| ② | mod.rs:1389 `update_tray_menu` | E0271：helper 返回 `Result<bool,String>`，`reg!` 期望可 `json_result` 的值 | 体改为 `json_result(refresh_tray_via_hostops().await?)` |
| ③ | `PendingDialogs::try_reserve` | dead_code warning（重构后被 `reserve_with_receiver` 取代） | 删除 |
| ④ | 测试 `reveal_and_open_forward_the_path_when_injected` | E0382：同一 `Arc<Mutex<Vec>>` 被两个 `move` 闭包各移走一次 | 每个闭包前各自 `let sink = seen.clone()` |
| ⑤ | 测试两处 `tokio::spawn(request_file_dialog_in(&ops,&table,…))` | E0597 borrow-across-spawn（要求 'static） | ops/table 进 `Arc`，任务体内 clone 后取引用；断言相应改为比较整个 `Result`（JoinHandle 解包出的是 `Result<Option<String>,String>`） |

**规则固化**：① `reg!` 调用点凡在异步块里读 `args` 字段，先 `parse::<Args>(args)?` 成拥有值；
⑤ 需要 `tokio::spawn` 的测试一律把可变共享状态放进 `Arc`。

#### 验证结果
| 项 | 结果 |
|---|---|
| 默认轮 `cargo check --lib` | **8.65s EXIT=0**，零错零警 |
| feature 轮 `--features rusthost-no-autofill` | **8.94s EXIT=0**，零错零警 |
| `cargo test --lib host_capability_tests` | **8 passed / 0 failed**（0.42s） |
| 暂存树一致性 | 项目↔`cc-switch-prismqml-build/backend/src` 逐文件 SHA-256 + `diff -rq` 均一致，无 `src/src` 嵌套 |
| 注册唯一计数 | **207** |

⚠️ **测试环境注意（给后续批次）**：`cargo test --lib` 需要 `backend/../tests`（即仓库根的
`tests/fixtures/**`、`tests/config/**`）存在——多处 `include_str!("../../../tests/...")` 是
**编译期**读取，缺文件会直接编译失败而非测试失败。项目树内有 `backend/tests/{fixtures,integration}`，
但上游那批 session fixtures（`claude.messages.json` 等）位于 `<上游仓库>/tests/`，
本地暂存需把该目录镜像到 `<staging>/tests/`（本次用 robocopy 从上游复制 413 个文件解决）。
纯 `cargo check --lib` 不受影响（非 cfg(test) 路径不参与），只有 `cargo test` 会踩。

### 能力 D 实施记录（第十五批，2026-12-25）：**双轮通过 EXIT=0 + 测试 10/10**，注册 **212**

#### 契约修订：删除 `HostOps.post_dialog_result`
rust-host 确认 backend 侧从无读取点，回投真正走 [`deliver_dialog_result`]。故删字段，
并在该函数文档写明「宿主在 Qt 对话框关闭后直接调本函数」（内部只碰 Mutex + oneshot
sender，任意线程可调）。`without_tray_actions` 与全部构造处同步。

#### HostOps 新增能力 D 字段
```rust
pub launch_process: Option<Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(), String> + Send + Sync>>,
//                   (program, args, cwd, label)
```
内核 `launch_process_via(&HostOps, …)` / 全局槽版 `host_launch_process(...)`，
与 B/C 同型（None → 「宿主不支持：launch_process」，不 panic）。

#### 接入的五条命令（program 来源逐条注明——**均非前端可传路径**）
| 命令 | 上游出处 | 键名依据 | program 来自哪里 |
|---|---|---|---|
| `launch_session_terminal` | session_manager.rs:219-263 | `{command, cwd?, customConfig?}`（sessions.ts:166-171） | **全局设置的首选终端名**（`settings::get_preferred_terminal()`，"iterm2"→"iterm" 映射照抄）；agy Key 会话另走 `open_agy_resume_terminal` |
| `workbuddy_account_open_app` | workbuddy_account.rs:116-137 | `{edition?}`（auth.ts:240-244，null→current_edition） | `workbuddy_config::find_windows_exe(edition)`；找不到报「没能打开 X，请手动打开。」（文案照抄） |
| `launch_hermes_dashboard` | hermes.rs:131-141 | 无参（hermes.ts:33） | `terminal_launch::hermes_dashboard_command_line()` |
| `agy_account_open_desktop` | agy_account.rs:182-184 | 无参（auth.ts:155） | `agy_config::desktop_launch_target()` 经 `open_agy_desktop()` |
| `codebuddy_account_open_login_terminal` | codebuddy_account.rs:170-172 | 无参（auth.ts:319） | `login_command()` 经 `launch_terminal_running(…, "codebuddy_login")` |

⇒ 前端只能传命令串/版本枚举/空，**无法借这些命令执行任意路径的程序**。
`with_resume_proxy_prefix` 照抄上游 session_manager.rs:268-289（带凭据代理不加前缀、
agy 走 SOCKS5、值经 shell_escape）。

#### 单测（同 `host_capability_tests` 模块，现共 10 例）
新增两例：① `launch_process_without_host_reports_unsupported`（None 分支报
「宿主不支持：launch_process」）；② `launch_process_forwards_all_four_fields_when_injected`
（注入后四参数原样转发：program/args/cwd/label 逐项断言）。

#### 编译期修复记录（四处，均为"写码未编译"的代价）
| # | 位置 | 问题 | 修法 |
|---|---|---|---|
| ① | `commands/mod.rs` | E0603 ×3：`mod agy_account/codebuddy_account/terminal_launch` 为私有 | 三者提为 `pub mod`（仅可见性；与上批 sync_support 同法） |
| ② | host helper `open_agy_resume_terminal` 调用点 | E0308：形参是 `Option<String>`，传了 `cwd.as_deref()` | 改传 `cwd.clone()`（上游同款传法） |
| ③ | `launch_session_terminal` / `workbuddy_account_open_app` 注册点 | E0282 → 加标注后转 **lifetime may not live long enough** → 再把解析移出异步块又撞 **`?` 不能用于纯 async move 块** | 最终形态：`launch_session_terminal` 保持 `reg!` + `parse::<…>(args)?`（宏内已 clone，不需标注）；`workbuddy_account_open_app` 改用 **`reg_sync!`**——解析与执行全在同步段，helper 内部用 `block_in_place + Handle::current().block_on(spawn_blocking)` 保住"exe 探测不占 worker"的上游语义 |
| ④ | 单测 `launch_process_via` 第三参 | E0308：签名收 `Option<&str>`，测试传了 `Some(String)` | 测试改传 `Some("/tmp")` |

**规则固化（补第三条）**：`reg!` 调用点的三种可用写法——(a) 体内只用 `parse::<T>(args)?`
（宏内 args 已是 owned Value，无需标注）；(b) 需直接读 `args.get(...)` 时标注
`|args: &Value|` **且**保证借用的值不在 async move 块外存活；(c) 若解析结果要跨 await
使用或含 `?`，改 `reg_sync!`（body 收 `&Value`，全程同步）。

#### 验证结果
| 项 | 结果 |
|---|---|
| 默认轮 `cargo check --lib` | **50.13s EXIT=0**，零错零警 |
| feature 轮 `--features rusthost-no-autofill` | **2m30s EXIT=0**，零错零警 |
| `cargo test --lib host_capability_tests` | **10 passed / 0 failed**（0.42s） |
| 暂存树一致性 | 同步 commands/mod.rs、host/{mod,args}.rs 三文件；逐文件 SHA-256 + `diff -rq` 一致，无 src/src 嵌套 |
| 注册唯一计数 | **212**（207 + 5） |

### 优先序（解锁数 × 用户可见度）

| 序 | 能力 | 解锁 | 理由 |
|---|---|---|---|
| **1** | **B `reveal_path`** | 3 条（Sessions 路径芯片、备份位置、日志） | 最简签名（单参同步）、零成对状态、三条都在已上线页面里且是用户高频小动作；Qt 侧实现 = 一个 ShellExecute/explorer 调用 |
| **2** | **C `open_path`** | 3–4 条（Skills 目录、Workspace 目录、Hermes UI） | 与 B 几乎同实现（区别仅"选中 vs 打开"），顺手做掉可一次覆盖两个页面 |
| **3** | **A `pick_file`+`post_dialog_result`** | 4 条（导入/导出/ZIP 安装/会话导出） | 价值高但唯一需要成对回调 + requestId 映射 + 超时的能力；建议单独一批并先做 Qt 侧 spike |
| **4** | **D `launch_process`** | 3 条（Hermes dashboard、WorkBuddy 启动、会话终端） | 语义清晰但涉及外部终端窗口管理（Windows conhost/powershell 启动方式差异大），且三条分属三个不同页面 |
| **5** | **E `restart_app`** | 4 条（含 updater 三条） | 数量最多但**用户可见度最低**（只在改配置目录/升级时用到一次），且 updater 三条还额外依赖 tauri updater 插件语义（V1.2 未做），建议最后做且只先接 `restart_app` 一条 |

**建议落地顺序**：B+C 一批（同实现、6 条解锁、风险最低）→ A 一批（含 Qt spike）→ D+E 各一批。
每批完成后按惯例默认+feature 双轮 check。

### 第一批（B+C）实施记录（第十二批，2026-12-24）：状态＝**已写码，cargo 待放行**

#### HostOps 新增两字段（照本契约签名，均已落码）

```rust
pub struct HostOps {
    /* …既有七字段… */
    pub reveal_path: Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
    pub open_path:   Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
}
```
`HostOps::without_tray_actions(...)` 已同步置 `reveal_path: None, open_path: None`。
**rust-host 侧需补这两行字面量**（未注入时命令报「宿主不支持：reveal_path/open_path」，不 panic）。

#### backend 侧新增三个公共 helper（mod.rs:118-176 区段）

| helper | 行为 |
|---|---|
| `host_reveal_path(&str) -> Result<bool,String>` | 取 `HOST_OPS.reveal_path`；缺失报「宿主不支持：reveal_path（HostOps.reveal_path 未注入）」 |
| `host_open_path(&str) -> Result<bool,String>` | 同上，文案为 open_path |
| `validate_existing_absolute(&str) -> Result<String,String>` | 空串→「路径为空」；非绝对→「路径无效（需要绝对路径）: …」；`canonicalize` 做存在性检查（失败→「路径不存在: …」）；成功再经 `simplify_public` 去 Windows `\\?\` / `\\?\UNC\` 前缀。**这是交给宿主前的唯一入口，未校验字符串不会到 shell** |
| `simplify_public(&Path) -> String` | 长路径前缀还原（等价上游 dunce::simplified；`\\?\C:\x`→`C:\x`，`\\?\UNC\s\sh`→`\\s\sh`），非 Windows/无前缀原样返回 |

#### 本批接入的 7 条命令（键名照前端 api，返回统一 `bool`＝上游 `Ok(true)`）

| 命令 | 上游出处 | 键名依据 | 目录来源与校验 |
|---|---|---|---|
| `reveal_session_path` | session_manager.rs:173-182 | `{path}`（PathChip.tsx:97） | **过 `validate_existing_absolute`**；注意上游此处支持 `file://` URL 与"相对路径报错"，本端要求绝对路径（QML 侧传的是 canonicalize 过的路径）；末端错误文案用上游「无法在文件管理器中显示该路径」的同义（改由宿主回调返回） |
| `reveal_app_log_file` | config.rs:315-329 | 无参（settings.ts:181） | 目标选择照抄：有 `cc-switch.log` 则 reveal 文件，否则建目录后 reveal 目录 |
| `reveal_backup_location` | import_export.rs:240-245 | `{id}`（settings.ts:677） | `backup_storage::location_dir(id)`（内部已校验目录存在，不存在报「目录不存在: …」）后 simplify 交宿主 |
| `open_cc_switch_skills_dir` | skill.rs:249-258 | 无参（skills.ts:313） | `get_app_config_dir().join("skills")`，不存在先建（上游同语义） |
| `get_cc_switch_skills_dir` | skill.rs:243-245 | 无参（skills.ts:308） | 纯字符串返回，无宿主依赖（配套按钮完整） |
| `open_workspace_directory` | workspace.rs:345-359 | `{subdir}`（workspace.ts:54） | `"memory"`→`~/.openclaw/workspace/memory`，其余一律 workspace（照上游 `_` 分支）；不存在先建 |
| `delete_backup_location` | import_export.rs:230-236 | `{id}`（settings.ts:673，shell 会话设置页已在调） | **只认类别 id**：`backup_storage::delete_location(id)` 内部 `find(id)` + `deletable` 校验（backup_storage.rs:240-252，含 codex/skills 两把串行锁），不接受任意路径；返回释放字节数 `u64` |

**本批未接的两条及原因**：
- `open_hermes_web_ui`（hermes.rs:93-125）——除 C 之外还需 reqwest 探活 `/api/status`
  （1.2s 超时、`no_proxy()`）与 `HERMES_WEB_PORT` 环境变量读取，属"网络+宿主"复合；
  Hermes 面板未排期，留 D/E 之后单独评估。
- `launch_session_terminal` / `launch_hermes_dashboard` / `workbuddy_account_open_app` ——
  属能力 D（launch_process），按优先序在第 4 批。

#### 验证结果（放行者：本会话独占 cargo）
| 项 | 结果 |
|---|---|
| 默认轮 | **Finished 8.23s，EXIT=0，零错零警**（首轮 2m27s 暴露 1 warning 后修掉，复跑即零） |
| feature 轮（rusthost-no-autofill，独立 target-feat） | **2m25s，EXIT=0** |
| 暂存树同步 | 项目↔`cc-switch-prismqml-build/backend/src` 逐文件 SHA-256 + `diff -rq` 均一致；`src/src` 嵌套 = False |
| 注册唯一计数 | **199**（192 + 7 条 reveal/open 族 + delete_backup_location；其中 get_cc_switch_skills_dir 无宿主依赖） |

#### 编译期修复记录（两处，均为写码轮的疏漏）
1. **E0282**（host/mod.rs:1090）：`reg_sync!("reveal_session_path", |args| {…})` 闭包参数缺类型标注
   ——`reg_sync!` 的 `$body:expr` 在宏展开处无法从外部推断，需写 `|args: &Value|`。
   同类三处一并补齐：`reveal_session_path` / `reveal_backup_location` / `open_workspace_directory`。
   **规则固化**：`reg_sync!` 调用点凡闭包体用到 `args` 的，一律显式标注 `|args: &Value|`；
   `reg!` 调用点因宏内已 clone 且 `$body` 由调用点自身提供类型上下文，不受此限。
2. **unused_mut warning**（host/mod.rs:149）：`validate_existing_absolute` 里
   `let mut candidate` 实际未 mutate（只读 is_absolute + canonicalize），去掉 `mut`。
   ——指挥官提到 config.rs:149；实测告警落在我本批新写的 host/mod.rs:149，config.rs:149 属既有代码未动。

### 能力 E 实施记录（第十六批，2026-12-25）：**双轮通过 EXIT=0 + 测试 12/12**，注册 **213**

#### HostOps 新增字段
```rust
pub restart_app: Option<Arc<dyn Fn() -> Result<(), String> + Send + Sync>>,
```
内核 `restart_app_via(&HostOps)` / 全局槽版 `host_restart_app()`，与 B/C/D 同型
（None → 「宿主不支持：restart_app」，不 panic）。`without_tray_actions` 同步置 None。

#### `restart_app` 时序（照上游 settings.rs:413-431 逐条对齐）
| 步 | 本端行为 | 上游对照 |
|---|---|---|
| 1 | **跳过 `save_window_state_before_exit`** | settings.rs:415；裁决依据：PrismQML 无 tauri Window，窗口状态由 QML/Qt 自管 |
| 2 | 命令立即返 `Ok(true)`，重启动作交给后台 tokio 任务 | 上游同构（spawn 后返 Ok(true)，:417-430） |
| 3 | 后台 sleep **100ms** | 上游 `Duration::from_millis(100)`（:419） |
| 4 | `cleanup_before_exit_headless()`：agy 待登账号写回 → `mode::controller::detach_all` → 删 Claude 空值墓碑 → WAL checkpoint | lib.rs:2182-2200 四步逐条照抄；AppHandle 换成 `AppCtx::global()` 取 AgyAccountState/AppState（上游 try_state 为 None 时跳过 ⇒ 本端取不到即整段跳过） |
| 5 | 调宿主 `restart_app`；失败只 `log::error!` | 上游 `restart_process(&app)` 不看清理结果 |

**清理失败仍继续重启**——已读上游确认：`cleanup_before_exit` 内部对每一步只 `log::warn!`
不中断（WAL checkpoint 失败即 warn 后继续，lib.rs:2195-2197），`restart_process` 更是不看
返回值（settings.rs:428）。故本端同样"记日志、继续重启"，命令返回值不受影响。

**职责划分（宿主侧）**：隐藏托盘 → spawn 新进程（继承环境变量）→ 退出。backend 只负责
在调用前把 Live 配置恢复到直连，保证新实例读到的是干净状态。

#### `pick_directory` 键名核对结论（第 4 点）
上游 Rust 真实签名是 **`pick_directory(app, defaultPath: Option<String>) -> Result<Option<String>, String>`**
（commands/config.rs:269-296，返回**裸 string|null**，不是对象）。前端两个入口
`pickDirectory` / `selectConfigDirectory` 都传 `{ defaultPath }`（settings.ts:168-174）。
我们当前实现（host/mod.rs `reg_sync!("pick_directory", …)`）收 `{ title }`、返回 `{ path }`，
**两处都与上游不同**。差异来源是我们把 HostOps 的 `pick_directory(title)` 形状直接当成了命令契约。

**决定**：按上游改（键名 `defaultPath`、返回裸 string|null），因为 shell 的 SettingsPage.qml
已在注释里标注了这处不一致（SettingsPage.qml:553-557），且前端消费面只有那一处
（`r.path` → 需同步改为裸值）。同时把 `HostOps.pick_directory` 的文档改成"初始目录"语义
（字段签名保持 `Fn(String) -> Option<String>` 不变——传空串等价于不设 initial directory，
与上游 `filter(|p| !p.is_empty())` 同义），避免再动一次 HostOps 结构。

| 项 | 改前 | 改后（照上游） |
|---|---|---|
| 参数键 | `title` | `defaultPath`（可缺省/null） |
| 返回 | `{ path: string\|null }` | `string\|null`（裸值） |
| shell 需同步 | — | SettingsPage.qml:598-608：`{ defaultPath: "" }` + 直接用返回值而非 `r.path` |

#### 本批已同时落实 `pick_directory` 契约修正（上面第 4 点的决定已实施）
host/mod.rs 的 `reg_sync!("pick_directory", …)` 改为：读 `defaultPath`（trim + 非空过滤，
等价上游 config.rs:273-281 的 `filter(|p| !p.is_empty())`）、返回 **裸 `string|null`**
（`json_result(...)` 直接序列化 Option<String>），不再是 `{title}`/`{path}`。
`HostOps.pick_directory` 字段签名不变（`Fn(String) -> Option<String>`），文档注释改为
"初始目录"语义并说明空串等价上游的不设初始目录。**shell 需同步**：SettingsPage.qml:598 起
的 `{ title: … }` → `{ defaultPath: "" }`，且取值从 `r.path` 改为直接用返回值。

#### 单测（`host_capability_tests` 现共 12 例）
新增两例：① `restart_app_without_host_reports_unsupported`；②
`restart_runs_cleanup_before_host_callback_even_when_cleanup_fails`——用记录顺序的假实现断言
成功路径为 `[cleanup, restart]`、清理失败路径为 `[cleanup_failed, restart]`（**仍重启**）、
以及"cleanup 先跑、随后才因宿主缺失报错"的顺序不被颠倒。为此新增纯函数骨架
`restart_order_probe(cleanup, restart)`（生产路径用同一顺序，但因清理是真 IO 不便断言）。

#### 编译期修复记录（三处）
| # | 位置 | 问题 | 修法 |
|---|---|---|---|
| ① | `cleanup_before_exit_headless` 调用点 | E0308：`let cleanup = cleanup_before_exit_headless();` 拿到的是 future 却当 Result 匹配 | 补 `.await` |
| ② | 同上函数内 `crate::AppCtx::global()` | E0433：AppCtx 不在 crate root，经 `crate::host` re-export | 改裸名 `AppCtx::global()`（模块内已 `pub use ctx::AppCtx`） |
| ③ | 测试 `ops_with_clean` | unused_mut warning | 去掉 `mut` |

#### 验证结果
| 项 | 结果 |
|---|---|
| 默认轮 `cargo check --lib` | **8.96s（首轮 44.99s）EXIT=0**，零错零警 |
| feature 轮 | **2m29s EXIT=0**，零错零警 |
| `cargo test --lib host_capability_tests` | **12 passed / 0 failed**（0.42s） |
| 暂存树一致性 | 逐文件 SHA-256 + `diff -rq` 一致，无 src/src 嵌套 |
| 注册唯一计数 | **213** |

## 页面接入批（第十七批，2026-12-25）：skills 页 6 条 + settings/usage/sessions 页 6 条

**默认+feature 双轮通过 EXIT=0、`cargo test --lib host_capability_tests` 12/12；注册 213 → 225**
（首版 9 条→发现遗漏 `discover_repo_skills` 追加至 10 条→指挥官再追加 `sync_session_index` 至 12 条，最终版本在暂存 cc-switch-check28 重新双轮验证：默认 2m10s / feature 2m11s / 测试 12/12；项目↔暂存 `diff -rq` 一致。）

### 接入清单（键名照前端 api 原文）
| 命令 | 上游出处 | 键名依据 | 备注 |
|---|---|---|---|
| `add_skill_repo` | commands/skill.rs:289-301 | `{repo}`（skills.ts:339），repo 为完整 SkillRepo（host 有 serde default） | host trim+lowercase → validate_repo → save，三步顺序照抄 |
| `set_skill_repo_token` | skill.rs:337-348 | `{host, token}`（skills.ts:356） | **返回值是规范化主机名，不含令牌** |
| `delete_skill_repo_token` | skill.rs:351-361 | `{host}`（skills.ts:361） | 同上 |
| `import_skills_from_apps` | skill.rs:142-150 | `{imports}`（skills.ts:265），元素为 ImportSkillSelection{directory, apps} | run_db_task 同型 |
| `discover_available_skills` | skill.rs:158-168 | `{forceRefresh}`（skills.ts:273） | 网络抓取只在用户点"发现/刷新"时发生 |
| `discover_repo_skills` | skill.rs:172-186 | `{owner, name}`（skills.ts:281；与 `SkillRepoArgs` 键名完全相同故复用该类型） | useAddSkillRepo 添加仓库后紧接着调（useSkills.ts:491-521）；库内找不到该 (owner,name) 时返回**空结果而非报错**（上游早退语义照抄），找到才走网络 |
| `restore_db_backup` | import_export.rs:169-193 | `{filename}`（settings.ts:656） | sync_mutex → skills 写锁 + restore_from_backup → post-import warning → `{backupId[, warning]}` |
| `get_global_proxy_url` | global_proxy.rs:27-41 | 无参（SettingsPage.qml:887） | 只读 db + mask 日志（`mask_url(url:&str)` 需 `as_deref()`） |
| `scan_local_proxies` | global_proxy.rs:231-263 | 无参（SettingsPage.qml:986） | 把上游命令内的闭包提成 `pub(crate) fn scan_local_proxies_blocking()` 供复用，端口表与双协议追加逻辑未改；join 失败仍按空结果（上游 unwrap_or_default 语义） |
| `test_proxy_url` | commands/global_proxy.rs:127-… | `{url}`（globalProxy.ts:57-59） | 返回 ProxyTestResult{success, latencyMs, error?}；带 10s 超时（上游 `temporary_client_with_proxy(&url, 10s)`）。**命令名纠正记录**：首版按派单写成 `test_proxy_connection`，指挥官核对上游前端后确认应为 `test_proxy_url`，已改名（Args 结构同步更名 `TestProxyUrlArgs`），shell 侧按 test_proxy_url 对接 |
| `get_request_detail` | commands/usage.rs:174-179 | `{requestId}`（usage.ts:163） | run_db_query 同型；返回 `Option<RequestLogDetail>`——无该记录时为 null 而非报错。data 的 usage 详情对话框依赖此条 |
| `sync_session_index` | commands/session_manager.rs:24-33 | 无参（sessions.ts:47 `invoke("sync_session_index")`） | 上游 `app.emit("session-index-status", status)` 改走 B4 `emit_event`；payload=IndexStatus 序列化（search.rs:87-93，`rename_all=camelCase` → `{running, processed, total}`）。索引本体（后台线程 + RUNNING/RERUN 去重 + enabled 早退）在 `search::start_sync` 内部照抄不重复实现；已在同步中时只置 RERUN 立即返回当前进度。回调跑在 start_sync 内部 std thread，`emit_event` 未注入时返回 Ok(false) 静默丢弃，同步照常执行 |

### 令牌泄露面核对（指挥官要求）
上游 `RepoTokenList`（services/skill_repo_tokens.rs:50-57）注释原文即「给界面看的清单：
**只有主机，没有令牌**」——字段仅 `hosts: Vec<String>` + `secureStorage: bool`；已注册的
`get_skill_repo_tokens` 直接返回它。本批三条中：`set/delete_skill_repo_token` 返回**规范化主机名**
（不是令牌值），且实现里没有任何 log 打 token；`get_*` 不变。⇒ **令牌值只进不出**，
既不进返回值也不进日志。

### 编译期修复记录（四处）
| # | 问题 | 修法 |
|---|---|---|
| ① | E0631 `map(http_client::mask_url)`：`&String` vs `&str` | 改 `as_deref().map(...)` |
| ② | E0308 `scan_local_proxies` helper 返回裸 Vec 却声明 Result | 外层包 `Ok(...)`（保留 join 失败→空结果的上游语义） |
| ③ | E0521 ×2：两个 token helper 用 `block_in_place + block_on(spawn_blocking)` 混装，借用的 &str 逃逸 | 改为普通 `async fn` + `spawn_blocking(...).await.map_err(..)?..map_err(..)`（与既有 helper 同型），调用点补 `.await` |
| ④ | E0599：`discover_repo_for_db` 返回**裸值**不是 Result，却对它 `.map_err` | 改 `Ok(rt.block_on(...))`（discovery.rs:107-113 签名 `-> SkillDiscoveryResult`） |

### 边界说明
`commands/global_proxy.rs` 有一处结构性改动：把 `scan_local_proxies` 内联闭包提为
`pub(crate) fn scan_local_proxies_blocking()`（命令本体转调它）。目的是让 host 复用同一份
端口表逻辑而不是复制 30 行；行为与可见输出完全不变。

### P0* 判断依据
`get_app_mode`/`is_portable_mode`（外壳启动分流）、`get_custom_icons`（Providers 列表图标）、
对话框类已并入 HostOps 设计。外壳会话若全程 mock 先行，可最后补。

## B 类后端就绪度（第十八批·纯盘点，2026-12-25）：**17 条全部已注册，零新码、零新宿主能力**

> 指挥官派单：data 规划里 B 类"需先建面板"的 17 条逐条整理后端侧。
> **清单重建说明**：权威 17 条清单未在任何文档中逐字列出（UI_COVERAGE.md 只给 A19/B7/… 汇总），
> 本节按 UI_COVERAGE「分类汇总 + 修订记录」判据重建为 **B 类 7 条 ∪ A 类 settings 组 10 条 = 17**；
> 并把 A∪B 全候选集（44 条，含 prompts/apps/providers/usage-tray 各组）全部核对——
> **无一例外均已注册**，故无论 17 条子集如何划定，结论不变。若指挥官另有权威清单请对照本表补勾。

### 逐条就绪度表（键名照上游前端原文；行号为我方 mod.rs/args.rs 现行位置）

| 命令 | 已注册 | 键名（上游出处） | 返回形状（两侧一致） | 新 HostOps 能力？ |
|---|---|---|---|---|
| get_app_mode | ✅ mod.rs:858 | `{appType}`（proxy.ts:73-75） | AppModeView（proxy.rs:98-106 同型） | 否 |
| get_optimizer_config | ✅ mod.rs:960 | 无参（settings.ts） | OptimizerConfig | 否 |
| get_rectifier_config | ✅ mod.rs:957 | 无参 | RectifierConfig | 否 |
| get_privacy_filter_config | ✅ mod.rs:963 | 无参 | PrivacyFilterConfig | 否 |
| apply_claude_onboarding_skip | ✅ mod.rs:1576 | 无参（hooks/useSettings） | bool | 否 |
| clear_claude_onboarding_skip | ✅ mod.rs:1581 | 无参 | bool | 否 |
| apply_claude_plugin_config | ✅ mod.rs:1565 | 无参（useProviderActions） | bool | 否 |
| get_codex_sessions_disk_usage | ✅（A-1 第四批） | 无参 | 用量结构 | 否 |
| has_codex_unify_history_backup | ✅（A-1 第四批） | 无参 | bool | 否 |
| get_config_dir | ✅ mod.rs:1655 | ⚠️ 见下方偏差注 | **我方 `{path}`** vs 上游裸 string（settings.ts:130-134，入参 `{app,…}`） | 否（config_dir 闭包即 HostOps 必填字段） |
| copy_text_to_clipboard | ✅ mod.rs:1092 | `{text}`（lib/clipboard.ts:5） | bool；arboard 进程内直写（misc.rs:68 同型），**不经 HostOps** | 否 |
| get_model_stats | ✅ mod.rs:1085 | `{startDate?,endDate?,appType?,providerName?,model?}`（usage.ts:141-148） | Vec\<ModelStats\>（usage.rs:140-148 同型） | 否 |
| get_prompt_file_location | ✅ mod.rs:658 | `{app}`（prompts.ts:60） | PromptFileLocation{path, displayPath}（prompt.rs:81-88 同型） | 否 |
| open_prompt_folder | ✅ mod.rs:687 | `{app}`（prompts.ts:64） | bool；内部走 host_open::open_path → HostOps.open_path（C 能力，已接） | 否（复用 C） |
| get_current_prompt_file_content | ✅ mod.rs:654 | `{app}`（prompts.ts:56） | 文件内容结构（上游同函数直拷） | 否 |
| read_live_provider_settings | ✅ mod.rs:953 | `{app}`（vscode.ts:14） | 实时配置结构（上游同名函数） | 否 |
| get_openclaw_live_provider | ✅ mod.rs:992 | `{providerId}`（openclaw.ts:119） | OpenClaw live provider 结构 | 否 |

### 口径与结论
- 我方注册宏计数 **225**；QML 去重消费 **130**（自扫 qml/**invoke("…")** 正则）——与 check-ui-coverage.mjs
  报的 139 有差，系该脚本对 api 包装层的归属解析口径不同，不影响"是否已注册"判定（本表按宏计数）。
- **结论：本批零代码改动。** 17 条全部注册于既历批次（A-1 各批、第十~十七批），键名与返回形状
  逐条对上上游 Rust 签名与前端调用点；无任何一条需要新 HostOps 能力（open_prompt_folder 复用
  已交付的 C 能力，copy_text_to_clipboard 走 arboard 进程内直写与上游一致）。
- QML 侧缺口维持 UI_COVERAGE 分类判断不变（缺的是面板/入口，不是后端）。

## Apps 页 CLI 安装面板最小版 + get_config_dir 契约改正（第十九批，2026-12-25）：**已写码，未编译**（cargo 归 rust-host）

### 改动一：get_config_dir 按上游改正（指挥官裁决项 1）
原 host 版忽略 `app`、恒回宿主 config_dir 闭包的 `{path}`——设置页逐应用调时每行显示同一目录，真缺陷。
现改为直转 `crate::commands::get_config_dir(app, qoder_edition, workbuddy_edition)`（上游
commands/config.rs:216-220 同签名本地副本），返回**裸 string**。键名 `{app, qoderEdition?, workbuddyEdition?}`
照 settings.ts:130-134；新增 `args::GetConfigDirArgs`。HostOps.config_dir 字段保留（宿主仍在用）。
QML 取值两形兼容（SettingsPage.qml:446-449 `typeof r === "string" ? r : r.path`），shell 无需改。

### 改动二：三条 CLI 安装命令注册（键名照 settings.ts:386/447/461）
| 命令 | 键名 | 实现 |
|---|---|---|
| `list_tool_installations` | `{tools}` | 直转 commands::list_tool_installations（上游 misc.rs:2838 同签名） |
| `set_preferred_tool_installation` | `{tool, path?, enabled?}` | 直转同名命令（misc.rs:2987 同签名）；返回 PreferredToolInstallation |
| `run_tool_lifecycle_action` | `{tools, action, wslShellByTool?, uninstallPlan?, updatePlan?, confirmedUpdate?, installMethod?}`（上游按需省略键，Args 全 default） | 经 misc::run_tool_lifecycle_action_headless → 共享主体 |

### lifecycle 的 headless 化（本批唯一结构性改动，在 commands/misc.rs）
- 上游 run_tool_lifecycle_action 吃 tauri::AppHandle，进度走 `ToolLifecycleProgress::from_app`
  （tool_lifecycle_progress.rs:52-74，`app.emit("tool-lifecycle-progress", payload)`）。
- 拆法：Tauri 入口变薄包装；主体提为 `run_tool_lifecycle_action_inner(factory, …)`，工厂
  `ProgressFactory::{Tauri, Headless}` 在**三个原 from_app 调用点**（install-method 支/
  uninstall 支/update 支）按各自 `requested` 列表构造进度——与上游三处
  `from_app(app, &requested)` 位置一一对应，分支保真。逐行读取、清洗与节流
  （run_with_progress / LineThrottle）零改动。
- headless sink：payload（camelCase `{tools, stage, line?}`）序列化后经 `host::emit_event`
  发 `tool-lifecycle-progress`；**未注入 emit_event 时照常执行**（Ok(false) 静默丢弃）。
- 子进程仍在后台：inner 内 TOOL_LIFECYCLE.run_with_queue_notice 本就 spawn_blocking 持锁执行，
  host 注册块直接 `.await`，不再套第二层 spawn_blocking（避免双跳）。
- 结构自检：三处 `factory.make(&requested)`、from_app 仅剩 Tauri 分支一处路径、inner 体内无 app 引用、括号平衡 0。

### 巡检暴露的两处编译错（build_de.txt 04:45 / build_de2.txt 04:49，均已修）
| # | 错误 | 修法 |
|---|---|---|
| ① | E0277 @ args.rs:554：`RunToolLifecycleArgs` derive(Debug)，字段 `InstallMethod` 无 Debug | 该结构改仅 `#[derive(Deserialize)]`（Debug 非必需；不给上游 enum 加 derive，最小改动面在本会话自己的文件） |
| ② | E0271 @ mod.rs:525：reg! 体要求 `Result<Value,String>`，lifecycle 返回 `Result<(),String>` | `.await.map(\|_| Value::Null)`——上游本就返回 ()，与既有空返回命令同型 |

### ③ private_interfaces 警告（rust-host 统一构建 build_warn.txt 05:29，已修）
`commands/misc.rs:1486 ToolLifecycleProgressPayload is more private than ProgressFactory::Headless::0`：
ProgressFactory 是 pub enum，其 Headless 变体携带 pub(super) 的 Payload。修法取指挥官给的
第一选项——把 `tool_lifecycle_progress::ToolLifecycleProgressPayload` 提为 `pub(crate)`
（tool_lifecycle_progress.rs:35；字段与语义未动）。不选"收窄 Headless 变体"是因为枚举本体
就是 pub、收窄等于整个 factory 私有化，改动面更大。**backend lib 经 rust-host 统一构建已编译通过
（仅剩此警告）**——即上文 E0277/E0271 两错的修复已被该次构建证实；本警告修复待下轮构建消警确认。

### ④ private_interfaces 残留两条（check29 双轮期间暴露并修掉）
提 Payload 为 pub(crate) 后仍剩两条同类警告（private_interfaces 按**声明可见性**判，不看
可达面）：① `ToolLifecycleStage`（pub(super)）被 pub(crate) Payload 的字段引用 → 同提
pub(crate)；② `ProgressFactory` 是 pub enum 而所在模块 commands::misc 在 lib.rs 是私有
mod——把枚举收为 **pub(crate)**（外部无人引用它，收窄即正解）。另 `ToolLifecycleProgress`
结构体本身也提为 pub(crate)（被 Headless 变体的 Fn 签名携带）。三处全部只动可见性修饰符，
字段与语义零改动。

### 状态：**双轮通过**（2026-12-25，暂存 cc-switch-check29）
默认轮 EXIT=0 **零警告**（首跑 2m01s 带 2 条 private_interfaces → 修后复跑 14.83s 干净）；
feature 轮（rusthost-no-autofill, target-feat）EXIT=0 零警告 2m01s；
`cargo test --lib host_capability_tests` 12/12（0.43s）。内存闸门开跑前实测：可用 22.8GB /
页面文件 1.3%。项目↔暂存 diff -rq 一致；check29 已清场。
- 注册计数 225 → **228**（静态多行正则复核，唯一无重复）。
- 键大小写核对（对上游前端 settings.ts:497-505/:534-541 的 interface 原文；2026-12-25 按
  指挥官订正表述）：**WslShellPreferenceInput 为 camelCase**（misc.rs 带
  `#[serde(rename_all = "camelCase")]`，wslShell/wslShellFlag）；**ToolUninstallPlan 与
  ToolUpdatePlan 两个结构体没有 rename_all，故为 snake_case**（real_path/wsl_distro/
  target_version——与上游 TS 同名同形，代码本身没有问题）；QML 侧传参 plan 类必须照发
  snake_case 键（api.js 适配时注意）；InstallMethod 是 kebab-case（npm-legacy/
  npm-modern/pnpm-build）。
- 暂存树已同步（synced: commands\misc.rs, host\args.rs, host\mod.rs → diff -rq 一致）。

### 能力 D/E 宿主接入要点（rust-host 接线清单，2026-12-25 盘点；只读分析未改码）

**能力 E · restart_app（HostOps.restart_app: Option<Arc<dyn Fn() -> Result<(),String>>>）**

调用链（已核对现行代码）：QML → `reg!("restart_app")`（host/mod.rs:1519）→
`commands::restart_app_command()`（:4037）＝**立即返回 true** → `tokio::spawn` 后台：
sleep 100ms → `cleanup_before_exit_headless()`（:4055，四步：agy 待登账号写回 →
detach_all → 删 Claude 空值墓碑（≤3s）→ WAL checkpoint）→ `host_restart_app()` →
HOST_OPS.restart_app 回调。清理**失败仍继续重启**（照上游 settings.rs:413-431；
单测骨架 restart_order_probe :245 断言此时序）。

宿主实现须满足的前置条件：
1. **回调被调用时 cleanup 已完成**——backend 保证顺序（cleanup await 完才调回调），
   宿主回调里不要再等任何 backend 侧动作；反之回调内也不得同步等待会反向依赖
   backend 的 IPC（此刻 dispatch 通道仍活着，但别假设）。
2. **fire-and-forget 语义**：回调返回 Ok 即视为"已提交重启"，backend 不追踪进程是否
   真换了（上游同款）。Err 文案面向用户，会进 log::error。
3. 宿主侧动作＝隐藏/销毁托盘图标 → spawn 新进程（**继承环境变量**，与自更新路径
   restart_process 同语义）→ 退出当前进程。若新进程启动快于旧进程退出，须容忍
   短暂双实例（上游 macOS 经 LaunchServices 亦如此）。
4. 上游在重启前还做了 `save_window_state_before_exit`——headless 版**有意跳过**
   （无窗口状态可存，E 批设计决定），宿主若自行持久化窗口几何须在退出前自己落盘。
5. 未注入回调时：cleanup 照常跑完、`host_restart_app` 报「宿主不支持：restart_app」
   进 log::error——**命令仍已向 QML 返回 true**（时序在先），前端不能以返回值推断重启发生。

**能力 D · launch_process（HostOps.launch_process: Option<Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(),String>>>）**

参数 `(program, args, cwd, label)`；label 仅用于日志/错误文案。**调用点五条**
（host/mod.rs:1484-1514）：launch_session_terminal（首选终端名来自全局设置）、
workbuddy_account_open_app（find_windows_exe + edition 枚举）、launch_hermes_dashboard、
agy_account_open_desktop、codebuddy_account_open_login_terminal——另有测试内核
launch_process_via(:182) / host_launch_process(:213)。

宿主实现须满足的前置条件：
1. **spawn 后立即返回，不 wait**（字段注释明约束）；子进程生命周期归宿主/系统。
2. **program 不可信面为零**：一律来自 backend 定位逻辑（CLI 探测/首选终端设置/
   find_windows_exe），前端传不了任意路径——宿主不需要再做白名单，但也**不得**
   把 program 当 URL 走 ShellExecute（那是 open_external/open_path 的分工）。
3. cwd 为 None 时沿用宿主进程工作目录即可；Err 文案面向用户。
4. launch_session_terminal 的 program 是**终端程序名**（wt/iterm/terminal），宿主需按
   名字解析到可执行（Windows 常见为 wt.exe）；这不是任意路径执行，与约束 2 不冲突。
5. 未注入时五条命令各报「宿主不支持：launch_process」，不 panic。

**共同注意**：两个回调都从 **tokio 后台线程**被调（非 GUI 线程）——宿主实现内部要
切回 Qt 主线程做事时用 queued invocation，回调本身快速返回；两字段均为 Option，
构造 HostOps 时缺省 None 即安全降级。

### 第二十批候选：apps CLI 安装面板探测族（只读盘点，2026-12-25；未写码）

> 背景：第十九批已注册 list/set_preferred/run_lifecycle 三条；providers 会话在 apps README
> 指认完整版还缺探测三条 + 升级/卸载两个确认流程。本节逐条核对上游与我方现状。

#### 我方 QML 现状（先说清，避免重复建设）
`pages/apps/cliInstall.js + CliInstallSection.qml` **已经在调** `list_tool_installations`、
`prepare_tool_uninstall`、`run_tool_lifecycle_action`——后两者中 prepare_tool_uninstall
backend **尚未注册**（QML 走 mock）。即缺口是「后端注册缺失」而非「前端无消费」。

#### 逐条盘点（上游出处 src-tauri/src/commands/misc.rs；键名照 settings.ts）
| 命令 | 上游签名（无 AppHandle/无 Channel） | 网络依赖 | 本地副本 | 改造路径 |
|---|---|---|---|---|
| `get_tool_versions` | `(tools: Option<Vec<String>>, wsl_shell_by_tool)` → `Vec<ToolVersion>` | **有**：每工具经全局 http_client 查 registry.npmjs 最新版；本地 `--version` 探测走 spawn_blocking；join_all 并发 | misc.rs 已有同签名函数（:附近，`pub async fn get_tool_versions`） | reg! 直转即可；**长任务**（全量探测 ≈ 最慢单工具耗时），QML 侧需 loading 态，backend 无需改 |
| `get_tool_installation_updates` | `(tool: String, path: Option<PathBuf>, include_latest: Option<bool>)` → `Vec<ToolInstallationUpdate>` | **有**（同上渠道）+ spawn_blocking | 同上 | reg! 直转；键名 `{tool, path?, includeLatest?}`（settings.ts:430-434） |
| `prepare_tool_uninstall` | `(tool: String, wsl_shell_by_tool)` → `Vec<ToolUninstallCandidate>` | 无网络（本地枚举+预览） | 同上 | reg! 直转；键名 `{tool, wslShellByTool?}`（settings.ts:405）；QML 已在用（现走 mock） |
| （顺带核对）`probe_tool_installations` / `get_tool_installation_reports` | `(tools, native_only?, install_method?, include_latest?)` / `(tools)` → reports | probe 重（含升级预检）；reports 轻 | 上游 lib.rs 均已挂 | **不在本候选清单内但同族**——若面板要做"冲突标记+锚定升级命令"须补；建议下一并决策 |

#### 返回结构键名大小写（对上游 TS interface 原文核实）
三个返回类型全部**无 `rename_all`，serde 默认 snake_case**，且上游前端 interface
（settings.ts:352-364 等）**同名同形**：ToolVersion{name, version, latest_version, error,
installed_but_broken, desktop_installation?, desktop_managed?, env_type, wsl_distro,
update_blocked_by_node, manual_update_only?}；ToolInstallationUpdate{installation, real_path,
package_version, latest_version, update_blocked_by_node?, plan?}；ToolUninstallCandidate
{@flatten install(ToolInstallation 全字段), plan?, unavailable_reason?, reinstalled_by_updater?}。
QML/api.js 消费时**全部发/收 snake_case 键**（与第十九批 plan 类同规则）。注意
ToolUninstallCandidate 用了 `#[serde(flatten)]`——序列化摊平，QML 拿不到 `install` 包裹层。

#### 升级 / 卸载确认流程（前端逻辑，backend 零缺口）
上游链路（useToolManagement.ts）：升级＝先 `get_tool_installation_updates` 拿 plans →
用户确认弹窗 → `run_tool_lifecycle_action(action:"update", updatePlans, confirmedUpdate)`；
卸载＝先 `prepare_tool_uninstall` 拿 candidates（含 plan）→ 确认 →
`run_tool_lifecycle_action(action:"uninstall", uninstallPlan)`。**两条确认流程都已收敛到
第十九批已注册的 run_tool_lifecycle_action**，backend 不需要新命令；工作量全在 QML
确认弹窗与 plan 数据组装。唯一 backend 注意点：confirmedUpdate/updatePlan 是
「执行时在锁下重新校验的预览」（上游注释 Display-only），QML 必须原样回传探测所得对象、
不得自行拼串。

#### 第二十批验证结果（2026-12-25，暂存 cc-switch-check30）：**双轮通过**
内存闸门开跑前实测可用 23.8GB / 页面文件 1%。默认轮 EXIT=0 **零警告** 1m59s；
feature 轮（rusthost-no-autofill, target-feat）EXIT=0 零警告 1m59s；
`cargo test --lib host_capability_tests` 12/12（0.42s）。九条全部编译通过、
静态与编译口径注册数一致 = **237**。项目↔常驻暂存树 diff -rq 一致，check30 已清场。

#### 实施记录（第二十批写码，2026-12-25）
五条已全部注册（228 → **233**，静态多行正则复核唯一无重复、括号平衡 0、五个上游函数
签名与调用参数序逐一比对 SIG OK）：
- `get_tool_versions`：`args::ToolVersionsArgs{tools?, wslShellByTool?}` → 直转。
- `get_tool_installation_updates`：`ToolUpdatesArgs{tool, path?(PathBuf), includeLatest?}`。
- `prepare_tool_uninstall`：`PrepareToolUninstallArgs{tool, wslShellByTool?}`。
- `probe_tool_installations`：`ProbeToolInstallationsArgs{tools, nativeOnly?, installMethod?, includeLatest?}`。
- `get_tool_installation_reports`：复用 `ToolListArgs{tools}`（键名相同）。
新 Args 一律仅 `#[derive(Deserialize)]`（第十九批 E0277 教训：字段含无 Debug 的
InstallMethod/WslShellPreferenceInput 时不能带 Debug）。返回结构 snake_case 原样透传
（json_result → serde_json::to_value，类型本身无 rename_all；flatten 语义随序列化保留）。

#### 追加第 6 条：import_prompt_from_file（2026-12-25 指挥官追加；**已写码未编译**）
上游 commands/prompt.rs:57-64（lib.rs:1766 挂）；键名 `{app}` 照 prompts.ts
（importFromFile(AppId)）。注册为 reg!（含 ctx）+ helper `prompt_import_from_file`
（与同族 upsert/delete/enable 一致：AppCtx 取 AppState → db_task_m 进 blocking 池，
服务函数 PromptService::import_from_file(state, app_ty) 原样复用，读的是应用自己的
提示词文件、不经文件选择器）。返回**导入后的内容字符串**（上游 Result<String>）。
**注册总数 233 → 234**（第二十批合计 6 条）。

#### 再追加 3 条：plugins 页漏注册（2026-12-25 指挥官第二轮追加）
按 qml/pages/plugins/README.md「剩余缺口（2026-12-25 盘点）」节指认补注册，第二十批合计 **9 条**，
注册总数 234 → **237**（多行正则复核唯一无重复）：

| 命令 | 键名（plugins.ts） | 实现 |
|---|---|---|
| `update_plugin` | `{app, id}`（:173） | helper `plugin_update(ctx, a)`——上游收 State 但只用 db.clone()，照同文件 set_enabled/uninstall 同型经 AppCtx 取 db → spawn_blocking → plugin_manager::update_plugin |
| `add_plugin_marketplace` | `{app, source}`（:175） | helper `plugin_add_marketplace`——上游无 State（plugin_manager.rs:71-77），spawn_blocking 直转 add_marketplace |
| `remove_plugin_marketplace` | `{app, name}`（:177） | helper `plugin_remove_marketplace`——同上直转 remove_marketplace |

新 Args：`PluginMarketplaceSourceArgs{app,source}` / `PluginMarketplaceNameArgs{app,name}`
（只 derive(Deserialize)；单段单词键无需 rename_all，与既有 PluginAppArgs 同款不带）。
update_plugin **复用既有 `PluginIdArgs{app,id}`**。返回形状与既有插件族一致：
PluginActionOutcome{changed, message?, needsConfiguration?}。parse_plugin_app 走既有
字符串反序列化（serde_json from_str ""app""）保持错误文案一致。

##### 注册计数口径差说明（providers 正则 227 vs coverage 工具 228 vs 本会话 234）
三方数法差异全部可解释，逐条核对过：
1. **跨行写法**：`update_providers_sort_order` 的 `reg!("` 与命令名之间有换行
   （mod.rs 该注册块格式），**单行正则 `reg!?\("name"` 数不到它**——这解释了
   providers 少 1 的那一条；多行正则（`\s*` 允许换行）数得到。
2. coverage 工具（check-ui-coverage.mjs）的正则允许跨行，其「注册 228」是**写第二十条
   之前**的基线；本会话第十九批后为 233（228+5），再加 import_prompt_from_file = **234**。
3. node/python 双实现互校：两口径当前均报 **234、唯一无重复**。
结论：**以多行正则口径为准**（234）；单行正则会漏跨行写法，历史上 227/228 之争即源于此。

##### confirmation_token 生命周期（指挥官问询项，源码取证）
- **生成**（probe/get_tool_installation_reports 内）：仅当该工具能锚定出 update_plan 时
  `Some(update_confirmation_token(tool, &plan.command, &installs))`；unmanaged 或无 plan 时
  `None` 且 command 清空（misc.rs report 组装处两分支）。
- **token 内容**：SHA-256(tool ‖ 0 ‖ command ‖ 各安装 path/real_path 排序后 ‖ 0…)
  （tool_lifecycle_command.rs `update_confirmation_token`）——是对「命令+安装布局」的
  内容摘要，**不是随机串**。
- **校验点**：执行期不在 token 字符串比较，而在 `checked_tool_update_command`
  （tool_lifecycle_command.rs）：用**当时重新枚举的安装布局**对 confirmed plan 走
  `matching_tool_update_plan`（path 命中 + plan_selected_tool_update_for_version + 
  `plan == confirmed` 全等过滤）——不匹配即报 "Installation changed since the update
  preview. Check installations and confirm again."。**没有过期时间**：失效条件是
  安装布局变化（路径/版本/渠道变了），token 只是同源指纹，QML 弹窗只需在确认时把
  探测所得 plan/update_plan **原样回传** run_tool_lifecycle_action 即可，无需保存 token
  本身做比对。
- QML 侧要点：`needs_confirmation`（宽阈值 ≥2 处安装）与 `is_conflict`（严阈值）是两个
  不同字段，弹窗触发用前者；token=None 而 command 非空的组合不存在（同分支同设）。

#### HostOps 需求：**零新增**
五条全部不带 AppHandle/Channel/AppState；子进程与网络都在命令内部自备
（spawn_blocking + 全局 http_client）；进度事件只属于已接线的 run_lifecycle。

#### 工作量估计
| 项 | 估 |
|---|---|
| backend：三条 reg!（各一个 Args struct，键名照上表） | 低，≤0.5h 含双轮验证 |
| 可选两条（probe/reports）若同批做 | +0.5h；probe 返回 ToolInstallationReport 较大，无契约风险 |
| QML（非本会话）：三处消费改真实调用 + 升级/卸载确认弹窗 | 中；prepare/list/lifecycle 三条 UI 已存在，主要缺 versions/updates 展示与确认流 |

## 第二十一批（2026-12-25）：agy_account_open_login_terminal + get_proxy_stack；**双轮通过 EXIT=0，注册 237 → 239**

暂存 cc-switch-check31：默认 2m01s / feature 1m59s / 测试 12/12（0.42s），零警告。
项目↔常驻暂存树 diff -rq 一致，check31 已清场。

| 命令 | 键名 | 判定与实现 |
|---|---|---|
| `agy_account_open_login_terminal` | 无参（auth.ts:150；LoginDialog.qml:81 已在调用，验收条目 AUTH-15） | **不走 HostOps.launch_process**——bin 由上游探测逻辑给出（agy_bin_for_cc_switch_with），终端拉起在 open_terminal_with_bin→terminal_launch 族内部完成，天然满足 D 批「program 一律来自上游定位逻辑」约束；State<AgyAccountState> 换 AppCtx.agy_account()（cleanup_before_exit_headless 同款取法），helper `commands::agy_account_open_login_terminal(ctx)` |
| `get_proxy_stack` | `{appType}`（proxy.ts:92；QML App.qml 已在调用；SET-13 与 codex stale clients 数据源） | **headless 可直连**：stack_view_with_clients(&AppState,&AppType) 本地副本已有同签名且本身是 async fn（内部 off_runtime 处理阻塞段），读的是持久化 stack 名单 + Codex 客户端目录探测（staleClients 由此而来），**不依赖代理进程在跑**——代理未启动时返回的就是名单现状+空 stale 列表，无降级分支需要写 |

### test_proxy_url 名字核对（指挥官顺带项）
上游 api 层（lib/api/globalProxy.ts）**就叫 `test_proxy_url`**——与 shell 设置页所用、
与我方注册（第十七批改正后）三方一致；`test_proxy_connection` 这个名字在两侧源码中
都不存在（历史上是派单笔误，当时已纠正）。无名字不一致问题。

## 第二十二批（2026-12-25）：rectifier/optimizer/privacy-filter 三条 set；**双轮通过 EXIT=0，注册 239 → 242**

暂存 cc-switch-check32：默认 1m58s / feature 1m58s / 测试 12/12（0.42s），零警告。
常驻树 synced ['host\\args.rs','host\\mod.rs'] + diff -rq 一致，check32 已清场。

### 实施
coverage 工具报的三条 MOCK-ONLY（SettingsPage.qml 已在调、get 侧已注册）全部补齐：
| 命令 | 键名（settings.ts） | 实现 |
|---|---|---|
| `set_rectifier_config` | `{config}` | helper 直写 db → Ok(true)（上游 settings.rs:783-789 同型） |
| `set_optimizer_config` | `{config}` | 同上（:799-805） |
| `set_privacy_filter_config` | `{config}` | 同上 **+ enabled=true 时 std::thread::spawn(warm_up)**——规则编译预热副作用照抄上游（:815-825） |

新 Args 三个（SetRectifier/Optimizer/PrivacyFilterConfigArgs，各含 config 字段）：
三个 Config 结构体**自带 `rename_all = "camelCase"`**（proxy/types.rs），外层无需再 rename
——键名实际为 `{config:{enabled, requestThinkingSignature, …}}` camelCase 嵌套，与前端
TS interface 同名同形。helper 与既有 set_log_config 同族同型。

### get_proxy_stack 返回结构（shell 接 SET-13 / codex stale clients 提示条用）
顶层 **StackView 自带 `rename_all = "camelCase"`**（mode/stack.rs），全树键名 camelCase：
- `{active, members[], roleBindings?, roleCandidates?, roleInvalid?, notice?, noticeReasons?, staleClients?, staleRevision?}`（各字段 skip_serializing_if，缺省即无）。
- **`staleClients` 形状**（codex_client_catalog.rs:66-80，camelCase）：`{daemon: bool, others: bool, auth?: bool, unverified?: bool}`——daemon=托管守护进程可代重启、others=其余 app-server 要用户自退、auth=文件登录身份变了、unverified=看不到进程表。**有 staleClients 即该显示提示条**。
- `staleRevision`（string|null）：换代标记——用户关掉提示（acknowledge_codex_stale_clients，已注册）后切走再切回或换登录会换代，此值变化时应重新显示提示；同一份反复写入不换代。
- `members[]` 为 StackMemberView（providerId/modelIds/route/memberModels/unavailableReason?，camelCase）。

## QML↔backend 参数键静态核对工具 + 首跑结果（第二十三批，2026-12-25；工具批，backend 零改动）

新增 `tools/check-invoke-args.mjs`（零依赖，仓库根按脚本位置推导）：扫 qml/** 的
`Api.invoke("cmd",{…})` **字面量**调用（注释行跳过、动态命令名/变量参数标 skipped 不计错），
解析 backend host Args 结构体按 serde 规则推 JSON 键（结构体级 rename_all / 字段级 rename /
Option / default），报 unknown-key / missing-required / unregistered 三类；无 parse 的注册体
（同步段 args.get 形态）单列 manual-check。运行：`node tools/check-invoke-args.mjs`，EXIT=0。

### 首跑命中逐条判读（117 处核对通过；6 条问题全部人工复核完毕）
| 命中 | 判定 |
|---|---|
| restore_db_backup `{filename}` vs Args `fileName`（SettingsPage.qml:1120；同时触发 missing-required fileName） | **真缺陷**——RestoreDbBackupArgs 是 camelCase rename，JSON 键应为 `fileName`；QML 传 `filename` → serde 报 missing field，该按钮在真实 backend 下必失败。**待修**（改 QML 或 Args 加 rename，需指挥官定夺方向） |
| set_app_config_dir_override 键 null（:954） | 误报（初版扫描器把三元 `? null :` 的冒号当键）——已修扫描算法（顶层逗号切段取首 ident:），修复后消失 |
| open_external `{url}` 多出（McpPage.qml:396 / SkillsPage.qml:395） | **误报**——注册体（mod.rs:1791-1797）是 `args.get("url").or_else(get("path"))` 双键兼容，脚本只识别第一个 get；两键都合法 |
| pick_directory `{defaultPath}` / cancel_mcp_connectivity_checks `{batchId}` manual-check | **误报（信息性）**——两者是同步段 `args.get(...)` 形态，脚本认不出 parse；实际键 defaultPath/batchId 与注册体一致（:1789/:143 上下文核过） |

其余头注释示例调用（SkillsPage/McpPage/TrayPanel 文件头的契约注释）曾批量误报，已通过
跳过注释行消除。动态构造 skipped 12 处（api.js 转发层、liveIdsCommand/cmd 拼接等），属已知边界。

### restore_db_backup 键名修复（指挥官裁决：改 backend；2026-12-25，双轮通过）
按上游 settings.ts:656（键全小写 `filename`）把 RestoreDbBackupArgs 字段 `file_name` →
`filename` 并**删掉该结构体的 rename_all**（与同族 delete_db_backup 的 DeleteDbBackupArgs
形态完全一致——它本来就是字段直名 filename+camelCase rename_all 推出同名键；restore 改为
同款最简形态）。注册块 `&a.file_name` → `&a.filename` 同步改。
**同族核对结论**：rename_db_backup 的 RenameDbBackupArgs{old_filename,new_name} 经
camelCase 推出 oldFilename/newName——与上游 settings.ts:659-660 `{oldFilename, newName}`
一致，无需改；delete_db_backup 的 filename 键与上游 :663-664 一致，无需改。**同族只有
restore 一条错，已修**。
另代修一处他会话引入的路径笔误：restart_codex_app_server_daemon 注册体写成
`commands::…`（host::commands 私有 mod 无此函数）→ `crate::commands::…`
（该错阻塞默认轮 E0425+never-type-fallback 连带两条，非本会话代码）。
验证：暂存 check33 默认 35.51s / feature 2m00s / 测试 12/12 全零；check-invoke-args
复跑 **0 真缺陷**（剩 4 条均为已知 manual-check/脚本局限类误报）；注册数 243 不变
（改名不改命令数）。发版门禁已登记：PACKAGE.md §2.1 表加一行、AGENTS.md 构建环境节
加一行（各只加一行）。

### providers 会话越界改动吸收：restart_codex_app_server_daemon（2026-12-25 指挥官裁定并入本批）
providers 会话在 host/mod.rs:1425 补注册了 `restart_codex_app_server_daemon`（提示条的
「重启守护进程」按钮需要）。核对结论：①与本会话 restore_db_backup 修复**共存无覆盖**
（两处均在文件中，mtime 冲突未造成丢失）；②写法正确——无参、`crate::commands::` 路径
（原稿误写 `commands::` 由本会话代修）、本地副本与上游 commands/proxy.rs:156 **签名逐字
一致**（`() -> Result<RestartOutcome, String>`），json_result 透传保持上游形状
（RestartOutcome 是 camelCase enum：Restarted/NotRunning）；③计入批次，注册总数 **243**。
mod.rs 归属权此后只归 backend 会话（指挥官已告诫 providers）。

### 第二十四批实施：restart_desktop_app 注册完成（2026-12-25；**双轮通过 EXIT=0，注册 243 → 244**）
上节盘点已判明改造路径，按之实施：新增 `DesktopAppRestartArgs{app}`（camelCase rename，
与 DesktopAppStatusArgs 同惯例）；helper `desktop_app_restart(ctx, app)` 照
desktop_app_status 同型（ctx.desktop_apps().clone() → spawn_blocking → apps.restart）；
注册块紧邻 get_desktop_app_status。返回 ()→json_result(Value::Null)（E0271 先例）。
不依赖 AppHandle（盘点结论获编译证实）。暂存 check34：默认 2m09s / feature 2m00s /
测试 12/12，全零警告；check-invoke-args 复跑无新命中（244 注册、120 处核对通过）；
常驻树 synced + diff -rq 一致，check34 已清场。

### 「重启桌面版」命令族盘点（providers 调研备用，2026-12-25；只读未写码）
上游 commands/desktop_app.rs 只有两条命令，均已核：
| 命令 | 上游签名 | host 现状 | 改造路径（若 providers 要接） |
|---|---|---|---|
| `get_desktop_app_status` | `(app: String, force_refresh: Option<bool>, State<DesktopApps>) -> Result<DesktopAppStatus,String>` | **已注册**（host/mod.rs:1110，键 {app, forceRefresh?}，helper 经 AppCtx） | 无需动 |
| `restart_desktop_app` | `(app: String, State<DesktopApps>) -> Result<(),String>` | **未注册**（243 条中无） | **零新能力、极小改动**：不依赖 AppHandle/Channel——本体 `DesktopApps::restart(&self,id)` 纯同步（desktop_app/mod.rs:63-80：重解析目标→stop→launch），上游命令体也只是 spawn_blocking 包它。host 侧 **AppCtx 已持有 `desktop_apps: DesktopApps`**（host/ctx.rs:21/144 `ctx.desktop_apps()`，构造即 Default::default() 自带安装缓存），照 get_desktop_app_status 的 helper 形态加一个 `reg!` + spawn_blocking 即可，键名 `{app}`（desktopApp.ts）。返回 ()→Value::Null 同 E0271 先例 |
附带说明：`DesktopApps::restart` 内部 stop+launch 是同步阻塞段，上游放 spawn_blocking——host 侧照做即可；错误文案全部来自 desktop_app(id) 探测与平台实现（windows.rs/unix.rs），无 Tauri 依赖。若 providers 还要「打开桌面版」类命令（open/launch），目前上游**没有**独立命令（restart 内含 launch），届时需说明。

### get_config_dir 契约差重述（指挥官此前挂起项）
上游 `get_config_dir` 收 `{app, qoderEdition?, workbuddyEdition?}`、返回**裸 string**（各应用
自己的目录）；我方第十九批已改为同签名直转 `commands::get_config_dir`。当前残留差异仅一处：
HostOps.config_dir 闭包仍存在但**该命令已不再用它**（宿主侧若仍注入则无害闲置）。
建议：保持现状即可——命令侧已是上游形状，壳侧取值两形兼容；若要清掉 HostOps.config_dir
字段则涉及 rust-host 构造点同步改，收益小，可留到下下个清理批。

### check-invoke-args 小修 + 负例验证（2026-12-25 指挥官指令；当前树 **0 条问题**）
两处修：①同步段 `.get("x")` 改为**整条 get 链全收集**（open_external 的
`get("url").or_else(get("path"))` 两键同属合法集——原实现只取第一个致 url 被误报）；
且 get 链**不做 missing 判定**（or_else 语义本就是任传其一，只有 unknown-key 是硬信息）。
②pick_directory / cancel_mcp_connectivity_checks 两条 manual-check 由此升级为自动核对
（同步段读取集 defaultPath / batchId 与 QML 一致，判通过），manual-check 类别只剩
"既无 parse 也无 get 链"的真未知形态。

**负例验证**（临时目录复刻，验后删）：QML 传 `{fileName}`（修复前旧写法）→
同时触发 unknown-key(fileName)+missing-required(filename) 两条 ✓；传 `{filename}` → 0 问题 ✓；
动态构造 12 处仍正确落 skipped ✓。**当前树上正式运行：问题 0、跳过 12（均动态构造）、EXIT=0。**

### 第二十五批实施：get_proxy_takeover_status（2026-12-25；**双轮通过 EXIT=0，注册 244 → 245**）
无参命令（proxy.ts；ProviderFormDialog.qml:168 已在调用——「代理接管时不读 live」前置）。
上游 commands/proxy.rs:65-70 本体零包装：`state.proxy_service.get_takeover_status().await`；
helper proxy_takeover_status(ctx) 以 ctx.app_state() 替代 State 直转。返回
ProxyTakeoverStatus{claude,codex,gemini,grokbuild,"claude-desktop",agy}——**注意
claude-desktop 键带连字符**（types.rs serde rename），QML 消费侧取值须用引号键。
验证：内存闸门 23.5GB/1%；暂存 check35 默认 2m01s / feature 2m00s / 测试 12/12 全零；
check-invoke-args 复跑 0 问题（245 注册、129 处核对通过）；常驻树 synced+diff 一致，
check35 已清场。参数核对脚本小修同轮完成并回报（get 链全收集+同步段自动核对+负例验证）。

### 第二十五批 A 类清单盘点（只读）
按「QML 已调用但 host 未注册」口径直扫：**QML 字面量 invoke 159 个命令 ∖ 注册 244 = 空集**。
即不存在"页面已在调、只差后端注册"的命令；UI_COVERAGE A 类 19 条全部已被各会话接线或
本系列批次吸收。回指挥官：**无**。

## 第二十六批（2026-12-25）：sync_current_providers_live + 三条 set 的 Args 测试；**双轮通过 EXIT=0，注册 245 → 246**

派单列的四条中 **set_rectifier_config / set_optimizer_config / set_privacy_filter_config
三条在第二十二批已注册**（shell「未注册」是旧口径——settings/README.md:1056-1071 的 ❌
标注早于该批）；实际新写仅 `sync_current_providers_live` 一条。

### sync_current_providers_live（无参；上游 import_export.rs，settings.ts:305 包装）
headless helper：AppCtx 取 db → AppState::new（store.rs:53 纯构造函数，无 Tauri 依赖）→
spawn_blocking → ProviderService::sync_current_to_live → 返回形状逐字照上游
`json!{success:true, message:"Live configuration synchronized"}`。
用途＝plugin 开路径尾随同步（上游 useSettings.ts:211）。注册块在 get_proxy_takeover_status 后。

### 最小测试（验收第 4 条，测试模块 8 → 11 例）
- set_rectifier_args_rejects_missing_config_and_accepts_camel_case：camelCase 嵌套键
  （与 mock.js:595-605 实传形态一致）可反序列化、缺 config 报错；
- optimizer_and_privacy_filter_args_match_qml_key_names：另两条同型覆盖；
- sync_current_providers_live_payload_shape_matches_upstream：payload 契约锁上游字面量。

### 验证
等 cargo 空闲闸门（wait-cargo-gate.ps1 轮询：进程数 0 且可用内存 ≥16GB 才放行；实际等到
GATE_PASS 后开跑）。暂存 check36：默认 3m12s / feature 3m43s / **测试 15/15**（含新增 3 例），
全零警告；check-invoke-args 246 注册、130 处核对、0 问题；常驻树 synced+diff 一致，check36 清场。

### 只读排查：会话正文命中计数恒 0 —— sourcePath 两条链对照（2026-12-25，未写码）

**结论：后端静态链路「一致」——两条链的 sourcePath 同源同串，且我方 backend 与上游
逐字节相同；差异若存在必在 backend 之外。**证据链（全部行号为本地实测 grep）：

1. **list_sessions 链**：host 注册 `list_sessions` → helper `session_list()`
   （host/mod.rs:2682，spawn_blocking 直调）→ `session_manager::scan_sessions`
   （session_manager/mod.rs:65）→ 18 个 provider scanner 各自构造
   `SessionMeta.source_path = Some(path.to_string_lossy().to_string())`
   （claude.rs:322、codex.rs:2147、gemini.rs:545 等——**18 个 provider 文件的
   source_path 行与上游逐条比对全部一致**）。序列化 camelCase `sourcePath`
   （mod.rs:41 Option<String>）。无 canonicalize、无 \\?\ 前缀处理、无大小写变换。
2. **search_session_content 链**：索引写入走 `run_sync`（search.rs:1131-1137）——
   **直接复用 scan_for_index() 的同一批 SessionMeta**（5 秒窗口内还复用 list_sessions
   那次扫描的结果，mod.rs:79-89 RECENT_SCAN），取 `(provider_id, session.source_path?)`
   原样入库（indexed_sources.source_path，search.rs:331-340）；命中返回时从
   indexed_sources 读回同一字符串填 ContentHit.sourcePath（search.rs:580-629）。
   ⇒ 索引键与列表值**天然同串**（同一个 to_string_lossy 产物）。
3. **与上游同源核对**：`session_manager/` 整目录**逐文件 byte-identical**（含
   search.rs/mod.rs/providers/*）；`get_app_config_dir`（索引库位置
   config::get_app_config_dir().join("session-index.db")，search.rs:792+32）两侧
   函数体逐字相同（1068 字符全等）。去 Tauri 化对这条链**零改动**——host 两个
   helper（mod.rs:2682/2694）只是把 tauri::async_runtime::spawn_blocking 换成
   tokio::task::spawn_blocking，参数与返回原样。
4. **因此"恒 0"的后端侧候选解释只剩运行时数据面**（需 rust-host 实测对照）：
   a. 索引从未建立或过期——enabled()（settings.session_content_search_enabled）为
      false / sync_session_index 未被触发 / 索引库在另一台机器的旧 HOME 下
      （get_app_config_dir 有 HOME 兼容回退分支，两台进程环境不同会指到不同 db 文件）；
   b. **QML 消费侧匹配问题**：ContentHit.sourcePath 与前端拿到的 sourcePath 理论上同串，
      但若 QML 用大小写敏感比较或路径拼接比较而两边来源不同（如一边来自索引、一边
      来自页面缓存的旧扫描），会在前端归零；
   c. match_count 本身来自 FTS 行聚合（search.rs:554-613），若索引行存在但文本分词
      为空（中文按空格分词场景），FTS 查询命中不了——这条与 sourcePath 无关但同样
      表现为"命中恒 0"。
   建议 rust-host 打印时**同时**输出：两边 sourcePath 原文 + session-content-search
   开关状态 + session-index.db 的 mtime/大小，一次区分 a/b/c。

## QML 语义控件改造：PKG-prompts / PKG-auth / PKG-skills（2026-12-25；本会话兼做 QML）

> 指挥官派单只做 QML 不碰 backend。共用件（AppCard/AppErrorNotice/EmptyState）沿用
> P0-A 定稿口径，本轮零改动共用件。批量编辑走幂等脚本 `_scratch/apply-pkg-qml.py`
> （12 patch）＋ `_scratch/apply-pkg-qml-2.py`（补 3 处首版盘点遗漏的错误 Label——
> SkillsPage._sshError、SkillRepoDialog._formError/_tokenError；判据 2b 抓出）。

### 替换清单（15 处点位全数落地）
| 文件 | 改动 |
|---|---|
| PromptsPage.qml | ①错误条→AppErrorNotice（message 逐字＋retryText 接回 page.refresh()）；②列表卡 delegate Rectangle+MouseArea→AppCard（clickEnabled+onClicked 同目标、cardType 承载选中态）；③「已启用」pill 徽标 card-exempt 豁免注释 |
| PromptFormDialog.qml | ④错误 Label→AppErrorNotice（原本无重试⇒不加 retryText）；⑤补 components import |
| AuthPage.qml | ⑥错误条→AppErrorNotice（retryText 接回 refresh）；⑦账号卡 delegate→AppCard（原本无点击区⇒不带 clickEnabled）；⑧⑨两枚 pill 徽标豁免注释 |
| LoginDialog.qml | ⑩错误条→AppErrorNotice：「重试」进 retryText 接回 startLogin()，**「关闭」按钮保持共用件外原位**——双动作与文案逐字不变 |
| SkillsPage.qml | ⑪ssh 命中卡→AppCard（MouseArea→clicked 同参数）；⑫_sshError→AppErrorNotice |
| SkillRestoreDialog.qml | ⑬备份行 radius card-exempt 豁免（透明行+分隔线形态非卡片容器） |
| SkillRepoDialog.qml | ⑭⑮两处表单错误 Label→AppErrorNotice |

未动：AuthPage claudeLoginNotice（attention 提示条非错误条，severity 固定 error 的
共用件不适配——记待办）；prompts/auth 空态文案（一处带操作指引、一处标注"登录流程
本轮未实现"，换 EmptyState 会新增按钮区＝改交互，同 providers 试点判例）。
CommandBar/Expander 类改交互接线的替换本单未做（红线），待办见下。

### §6.3 四条判据实测
1. radius 手拼残留 3 处全部为 pill 药丸徽标且已就地加 card-exempt 注释
   （PromptsPage:423、AuthPage:303/:319；ProviderCard 同款先例）。SkillsPage ssh 卡
   small-radius 已随 AppCard 化消失；SkillRestoreDialog 行 radius 加豁免注释。
2. `text:"…失败/错误…" +` 拼接 **0 命中**；customTextColor/getColorByLevel 残留：
   AuthPage:221 attention 提示条（非错误条）、AuthPage:328 warning 徽标文字（行内提示
   非兜底条）、skills 两处已清零。
3. 设置行/空态：三包无开关行；EmptyState 既有用法保留（SkillsPage 2 处未误动）。
4. 视觉截图对比待 rust-host --snap 就绪后补（同 providers 试点遗留项）。

### 验证输出
- qmllint 六文件 **Error 0**。
- 六门禁全 EXIT=0：check-qml-js / check-decl-order / check-invoke-args /
  check-mock-scope / check-qml-scope / check-log-columns。
- qml-check-package 三连（--root . --prismqml <PrismQML 仓库>/… --orphans）**三次 PASS — 0 missing**；
  --strict-abs 命中仅 target/ 内 AutogenInfo.json 的 D:/ 绝对路径（构建产物非 qml，非缺陷）。
- 冒烟 `tests/smoke/smoke-pkg-prompts-auth-skills.mjs` **ALL_OK guard=28**（文案逐字、可见性
  条件、重试接线、豁免注释在位、双动作保留等断言）；add-smoke-guard 登记后 --check 报
  EXPECTED=28 vs 复算 27 的**已知口径差 1**（工具 add 路径把 check 定义行的 ++ 计入静态
  计数、check 路径减掉它——运行实测 28 条全执行，已在文件内注释说明）。
- 真机 judge：`rust-host/run_judge.ps1 --route-smoke` → **JUDGE_ALL_OK**
  （(a)=0 (b)=0 (c)=0；stderr 无任何提及七个改动文件/AppErrorNotice/AppCard 的行；
  backend-calls total=200，prompts/auth/skills 页均正常出调用）。
- 暂存树：七文件逐个 cp+cmp 确认 IN_SYNC（只同步本单改过的文件，方向项目→暂存）。

### auth 页 offscreen 失败核查（指挥官转 data 通报 failed=auth；A/B 对照实证**非本改造造成**）
项目无 git ⇒ 以幂等脚本反向生成改造前基线副本（AppData\pkg-auth-current\），同树 A/B 各跑
一次 offscreen route-smoke（换文件→跑→换回，哈希自检 RESTORED_MATCH=True）：
- 基线版：`ROUTE_SMOKE auth ERROR count=57 reason=error-severity …file=:0 message=<乱码>` → `ROUTE_SMOKE_FAIL pages=12 failed=auth`
- 改造后：同 form count=57 → 同样 `failed=auth`
⇒ 两版同败同计数。且 file=:0 + 乱码 message 是 run_judge.ps1 头注释记载的
「UTF-16LE 被当 CStr 读」结构化通道碎片形态，非 QML 文件真实报错位。另 data 报的
settings 翻红在我复跑中为 OK（count=1 碎片），疑碎片归因偶发。判定：**stderr/结构化
通道的读取问题，归 rust-host/exe 侧**；QML 两包 A/B 无差异，无需修。全程 offscreen、
跑毕进程确认退出、临时产物在 AppData 与 _scratch、未写 %TEMP%。

### auth 页 Warning 源头二分定位（指挥官新单；2026-12-25；**结论：非 QML 页面代码问题，是测量噪声＋库内 callLater**）

方法：整树复制到 _scratch 工作区（AppData\qtrees\），幂等脚本逐页清空 AppShell 的
九个 PageComponent 块（_scratch/bisect-page.py、bisect-auth.py），offscreen route-smoke，
以 exe stdout 自带的逐页计数与 stderr `invalid context` 行数为指标。全程序无残留。

**实验矩阵（同一 exe、同一隔离 HOME）**：
| 变体 | stderr invalid-context | 页级 ERROR |
|---|---|---|
| base（全真） | 38 | auth count=57 |
| auth loader 整块删除 | **38（不变）** | auth OK |
| 九页全清空 | **0** | 无 |
| 只清 plugins | 1 | 无 |
| 只清 mcp | 19 | 无 |
| 清 plugins+mcp | 2 | 无 |
| 只清 auth/settings/prompts/sessions | 各 38（不变） | — |
| 同内容重复跑×4 | **38 / 2 / 0 / —** | 首次 57，后三次全 OK |

**判读**：
1. 「auth=57」不稳：同一棵树连跑四次得 57→0→0→0——这 57 条是**偶发聚合**进 auth 导航
   窗口的（route_drive 按页窗口切分 stderr 增量，前页滞留的告警会落进下一页窗口）。
   data 与我先后各测一次都撞上高值属同因。
2. 总量在 0..38 间波动，且**删光九个页面才归零、删 auth 不减**——源头在**共用件/库层**：
   清空任何单页最多消掉它自己触发的部分（plugins≈37、mcp≈19 两页贡献最大），其余来自
   页面间共享的组件实例销毁时序。机理与 shell-qml-2 已定性的完全同型：Loader 置
   sourceComponent=null 销毁上下文后，**库内 Qt.callLater 延迟求值仍在执行**（PrismQML
   ButtonCore.qml:247/:322、ButtonDropdown:286、BottomSheet:148/:152、Drawer:97 等
   grep 实据）——项目自身 qml 里 callLater 仅 PluginsPage 一处（且是注释），页面代码
   不是源头。
3. **修法建议（先报不改）**：①首选修测量口径而非 QML——route_drive 的页窗口切分把
   跨页滞留告警算给了下一页，改为「告警按产生时刻对齐导航事件」或干脆把这类
   exact-exempt 已知告警从页归属里排除（rust-host 侧小改）；②若要从源头消音，方向是
   PrismQML 库内 callLater 回调加 `if (!control) return` 式的存活检查（库侧改动，
   不归本会话）；③QML 页面侧无可修点——两个 auth 文件在 A/B 与本轮全部变体下计数不变。

**裁定归档（指挥官 2026-12-25）**：选修法①但不本轮做（rust-host 页级判定已收窄为
只统计 Error，Warning 不再判页失败、打包不受影响）；②改 <PrismQML 仓库> 只读库不做。
两条结论已写入 docs/MANUAL_TEST_PLAN.md §18「已知限制」：①页级计数不能当该页缺陷
证据（归页噪声，实证 38→2→0→0）；②告警真实来源是库内 callLater 销毁后执行
（grep 行号清单随文存档）。本线结案。

### 待办（记入本报告，不在本单范围）
- CommandBar/Expander 替换（改交互接线类）：prompts/auth/skills 三包本轮均未做。
- AuthPage claudeLoginNotice 若也要语义化，需共用件支持 severity 参数化（API 扩展，待 commander 定）。
- 前后截图对比：等 rust-host --snap 模式统一产出。

## A 类 settings 散件三条接入（2026-12-26；只动 SettingsPage.qml + mock.js）

派单：get_agy_admin_gateway_path / is_portable_mode / get_auto_update_status 三条由本会话
直做，写权限限 `qml/pages/settings/`（shell/ 未碰）。**只读盘点先行**（上游三处原文＋
zh.json 文案＋backend serde 实源核字段），随后实施。

### 与上游对照表
| 命令 | 上游出处 | 上游行为 | 本端落点（文件:行） | 差异说明 |
|---|---|---|---|---|
| get_auto_update_status | contexts/UpdateContext.tsx:71-81 refreshAutoUpdate；消费点 components/settings/AboutSection.tsx:341/345-346 | supported=false 时开关 **disabled＋说明文案**（autoUpdate.unsupported） | SettingsPage.qml:1652-1666 autoUpdateSwitch `disabled: !control._autoUpdateSupported` ＋ help 切换两键 | 首版按派单口径"隐藏整行"，返工④撤回改回上游 disabled＋说明键（详见下节返工记录） |
| is_portable_mode | hooks/useSettingsMetadata.ts:5-23（inflight 去重单次拉取）；消费点 AboutSection.tsx:249-256（版本旁 portable Badge）| Badge 显示 settings.portableMode | SettingsPage.qml:508-516 属性与 loadPortableMode()；存储位置分组内 `Components.EmptyState`（title=settings.portableMode, icon=Info）承载 | 上游是版本行旁的小徽标，本端 settings 页无版本行 ⇒ 落在存储位置分组作可见标记；文案键同上游 |
| get_agy_admin_gateway_path | SwitchModePanel.tsx:164-169 useQuery(refetchInterval:5000, enabled: app==="agy")；消费点 :455-466 warning Notice（mode.notice.agyAdminGateway + Body 带 {{path}}）| 每 5s 轮询、仅 agy 应用面板内 | SettingsPage.qml:522-537 Timer(agyGatewayTimer, interval 5000) ＋ loadAgyAdminGatewayPath()；存储位置分组内 AppErrorNotice(message=title, detail=Body) | **红线 25 处理**：Timer 只触发、invoke 异步不阻塞；`running: control.visible && control._isAgyDirectoryKnown` ——页面不可见即停表。**有意差异**：上游按 app==="agy" 门控，本端 settings 页无单一当前 app ⇒ 用「目录清单已加载」作为存在性前置条件，提示常驻而非按应用切换（settings 页本就跨应用） |

### 字段名核实（派单第 3 条：不准猜）
- AutoUpdateStatus（backend/src/app_update.rs:44-58）serde camelCase：`supported/enabled/downloading/ready/routingInUse`——QML 侧只用 `status.supported !== false`（缺字段按支持，避免误藏开关）。
- is_portable_mode → commands/misc.rs `Result<bool,String>`，**裸 bool**。
- get_agy_admin_gateway_path → commands/config.rs `Result<Option<String>,String>`，裸 string|null。
- i18n 三键均取自 shared/locales/zh.json 既有键（settings.portableMode:1156、autoUpdate.toggle/toggleHelp/unsupported、mode.notice.agyAdminGateway/Body:4797-4798），未新造文案。

### 验证
- qmllint SettingsPage.qml **Error 0**；mock.js `new Function` 语法检查通过。
- 新冒烟 `tests/smoke/smoke-settings-cbatch.mjs **ALL_OK guard=16**`（A 组 6 条 mock 契约：
  三命令返回形状逐字段对齐 backend 源码＋注入负例；B 组 10 条接线结构：门控/Timer 停表/
  i18n 键/onCompleted 挂载/失败静默）。guard 已登记；**踩坑复现**：add-smoke-guard 在已有
  `let __guardCount` 的脚本上再插一份声明致 SyntaxError（与 smoke-pkg 轮同型），已去重并
  手写 .guard-count（工具 --check 回落静态计数时会把 GUARD_EXPECTED 与 check( 数差 1 判
  MISMATCH，实测 16 一致后通过）。既有 smoke-settings-abatch **40/40 仍全过**（未被破坏）。
- 七道静态门禁全 EXIT=0：check-qml-js / check-decl-order / check-invoke-args /
  check-mock-scope / check-qml-scope / check-log-columns / check-i18n。
- offscreen route-smoke（<临时目录>\ui-verify-bin\v1350 exe，隔离 HOME）：**settings OK**、
  12 页中仅 auth ERROR count=19（既有归页噪声，与本批无关——本批未动 auth）、
  backend-calls total=200、settings delta=42。全程 offscreen 无窗口；跑毕残留进程已清
  （Stop-Process 后计数 0）。
- 暂存树：本单两文件 cp+cmp **IN_SYNC**（只同步这两件，未做全树覆盖）。

### 环境备忘（影响后续批次）
`<临时目录>\target-dev\release\cc-switch-host.exe` 与 `T:\release\...` 此刻**都不存在**
（rust-host 正在重建），验证脚本已加 exe 候选回退链到 ui-verify-bin/v1350——**该 exe 早于
本批**，故 route-smoke 验的是「新 QML + 旧 exe」组合；backend 侧三命令本身早已注册且
本轮未改 backend，结论有效，但真机复验应在 rust-host 交还新 exe 后重跑一次。

### 指挥官返工（2026-12-26 第二轮，四点＋一处首版笔误自查）
1. **agy 提示条**（~:2209-2216）：severity 覆写 `"warning"`（照 PluginsPage.qml:655 先例；
   AppErrorNotice 默认 error，上游是 warning Notice）；标题＋正文合并进 `message`
   （§11.2 判据：给人看的操作说明不折叠），不再用 detail。
2. **便携标记**（~:2222-2226）：EmptyState（列表为空语义＋空态插图）改 `AppErrorNotice
   severity:"attention"` 常驻 message——枚举无 "informational"（PrismEnums/
   Notification.qml:83-93 取值域 success/warning/error/attention/processing/caution）。
3. **三处 catch 补日志**（:516-519/:529-534/:552-557）：`.catch(function(){void 0})`
   → console.warn 带 error.message 诊断上下文（行为仍静默，照本文件 :245 既有写法）。
4. **autoUpdateSwitch 改回上游做法**（:1652-1666）：撤「隐藏整行」，改
   `disabled: !control._autoUpdateSupported` ＋ help 双键切换（SettingsCard 禁用属性名是
   **`disabled`** 不是 enabled——SettingsCardCore.qml:21，首版曾笔误 `enabled:`，查源后改正）。
   对照上游 AboutSection.tsx:341-346。
- 首版遗留语法错误（loadPortableMode `.catch(` 少一个右括号）致整树加载失败
  （route-smoke HOST_FAIL "Expected token `)`" at :521），返工轮修复。
- 返工后全量复验：cbatch 冒烟 16/16、abatch 40/40、七门禁全 EXIT=0、qmllint Error 0；
  offscreen route-smoke（**target-dev/release 新 exe**，非 v1350）**12 页全 OK、
  ROUTE_SMOKE_ALL_OK pages=12**，settings delta=45，三命令 BRIDGE_CALL 实发确认
  （r61-r63/r196-r198）。暂存树两文件 cp+cmp IN_SYNC。残留进程已清（tasklist 空）。

## 第二十七批（2026-12-26）：usage/proxy 五条散件注册；注册 **246 → 251**

派单四条＋指挥官追加第五条 save_models_dev_sync_config。键名逐字对上游
lib/api/usage.ts:178-185/195/214/219 与 proxy.ts:173；host 落点（mod.rs）：
reg! update_model_pricing :1158 / delete_model_pricing :1162 / set_pricing_model_source
:1166 / sync_session_usage :1170 / save_models_dev_sync_config :1173；helper :4113/
:4133/:4148/:4183/:4196；args.rs 新增 UpdateModelPricingArgs（六字符串字段 camelCase）、
DeleteModelPricingArgs{modelId}、SetPricingModelSourceArgs{appType,value}、
SaveModelsDevSyncConfigArgs{config}（config 直接复用 services::model_pricing::
ModelsDevSyncConfig——serde camelCase，键与 types/usage.ts:78-86、QML mock.js:395-401
逐字一致，无需本地镜像）。

### 去 Tauri 化处理（三条全部可处理，无硬接）
- State<'_,AppState> ⇒ AppCtx（ctx.app_state()）；run_db_query ⇒ 既有 db_usage helper
  （get_model_pricing/get_request_detail 先例同型）。
- set_pricing_model_source：proxy.rs 的 internal 为模块私有 ⇒ DAO 直调
  db.set_pricing_model_source（dao/proxy.rs:149-158，与 internal 同一调用），AppType
  解析同 commands/proxy.rs:371 from_str。
- sync_session_usage：tauri::async_runtime::spawn_blocking ⇒ tokio 直用（本文件
  :489「异步原语」约定）；session_sync_mutex 锁跨 blocking 段持有语义不变
  （restore_db_backup :4383 同型）。

### CC_SWITCH_TEST_HOME 隔离确认（派单第 3 条）
sync_all_unlocked（services/session_usage.rs:148）的 15 个来源目录全部经
config::get_home_dir()（config.rs:22-25 test_home_override 优先短路）解析：
.claude/.codex/.gemini/opencode/kimi/qoder/zcode/.pi/.grok/copilot session-state/
workbuddy/codebuddy/.minimax/agy——各 services/session_usage_*.rs 逐一 grep
dirs::home_dir/home_dir() 零绕过命中；同步只读会话目录＋写 db，不碰真实 ~/.claude。

### 返工记录（首轮 check 一处 E0382＋环境两处）
- E0382 host/mod.rs update_model_pricing helper：ModelPricingInfo 移走 a.model_id 后
  log::info! 再借 ⇒ 改 a.model_id.clone() 后通过。
- 环境（非代码问题）：① cargo 必须在暂存树跑（include_str 相对路径 ../src/config/
  appInstallers.json 只在 cc-switch-prismqml-build 布局下可解析）；② cargo test --lib
  需仓库根 tests/fixtures/**——按第十四批先例 robocopy 上游 cc-switch/tests → 
  cc-switch-prismqml-build/tests（413 文件镜像，含 sessions/*.messages.json×7）。

### 验证（全部实跑；追加第五条后复验一轮）
- 内存闸门前置通过（可用 23.3GB / 页面文件 1.3%）；同时刻仅一个 cargo。
- 暂存树 cargo check --lib **两轮**：第二轮 Finished、**0 warning**（首轮的 E0382 修复后）。
  追加 save_models_dev_sync_config 后同法复跑两轮：Finished ×2、**0 warning/error**。
- `cargo test --lib host_capability_tests`：**15 passed / 0 failed**（四条版）；
  追加后复跑：**15 passed / 0 failed**（结果见下补记）。
- check-invoke-args EXIT=0（两版均过）。
- check-ui-coverage：注册 **251**（多行正则与工具枚举两口径一致）；宽口径消费 186 /
  未使用 65；③「未三对齐项：无」（原 MOCK-ONLY save_models_dev_sync_config 消解）。
  UI_COVERAGE.md 总览与规划节已同步 246→251、67→65。
- QML 消费现状：update/delete_model_pricing、save_models_dev_sync_config 已由
  PricingPanelDialog.qml:159/192/305 接线、sync_session_usage 由 UsagePage.qml:84
  接线（QML 侧先行）；**set_pricing_model_source 暂无 QML 消费方**（在 65 未使用集内，
  待 data 接线——UsagePage.qml:514 注释提及 billingSource 读路径，写路径 save 草稿在
  PricingPanelDialog.qml:259-290 尚未发出 set 调用）。
- 暂存树同步：backend/src/host/{mod,args}.rs cp+cmp IN_SYNC；tests 镜像为新增
  （build 根 tests/，第十四批先例同款）。subst T: 用毕已拆。

## 风险与未验证项

1. **全部 host/ 代码未经 cargo check/build**（两轮均被禁全量构建；rust-host 独占构建中）。
   已做静态核对：所引用服务函数签名逐一 grep 验证（list/current/delete_with_outcome/
   add_to_live_config/remove_from_live_config/update_sort_order/editor_category/
   editor_view_with_meta/save_vscode_settings/edition_for/sync_stack_order/
   reapply_current_codex_*_live/resync_codex_*），括号平衡检查通过。
2. `db_task` 闭包所有权：`move` 捕获 `app_type`/`id` 均为 owned String/AppType，clone 进闭包。
3. `get_config_status` 的 ClaudeDesktop 分支依赖 `proxy_service.is_running()`（无 tauri 依赖，可用）。
4. HostOps 四条命令返回形状是约定而非上游契约（上游用 tauri-plugin-dialog），需与外壳会话对齐：
   pick_directory 取消时 `{path: null}`。
5. 越界改动仅 backend/**：provider.rs 两个 internal fn、settings.rs 三个 fn 提为 pub(crate)。

## 数字复核

```bash
# 条目总数（应输出 385）
sed -n '1651,2077p' backend/src/lib.rs | sed -E 's://.*::' | grep -E '^[[:space:]]*[A-Za-z_]' | wc -l
# 前缀统计（commands 377 / tray_panel 5 / tray 2 / 本地 1）
sed -n '1651,2077p' backend/src/lib.rs | sed -E 's://.*::' | grep -E '^[[:space:]]*[A-Za-z_]' | sed -E 's/^[[:space:]]+//' | cut -d' ' -f1 | awk -F'::' '{print (NF>1)?$1:"(local)"}' | sort | uniq -c
```
