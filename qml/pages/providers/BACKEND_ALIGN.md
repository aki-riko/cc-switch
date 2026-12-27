# BACKEND_ALIGN — Providers 页 ↔ backend/host 真实形状对照（第三轮）

依据（只读）：`backend/src/host/mod.rs`（dispatch/注册/业务体）、`backend/src/host/args.rs`、
`backend/src/provider.rs`（Provider serde）、`backend/src/services/provider/mod.rs`
（ProviderMutationResult/SwitchResult/validate/add/update/delete）、
`backend/src/database/dao/providers.rs`（save_provider SQL）、`backend/src/database/dao/mod.rs`
（UnreadableEntry）、`backend/src/gemini_config.rs`、`backend/src/error.rs`。

错误通道：所有 handler 的 `Err` 都是 `String`（`AppError::to_string()`，即可读中文消息，
如"无法删除当前正在使用的供应商"、"参数解析失败: missing field \`id\`"），经 Bridge
`response(requestId, false, "{\"message\": ...}")` 回 QML → `api.js` reject(Error(message))。
QML 侧 `.catch(e => e.message)` 直接可显示，无需结构化错误码。

## 命令对照表

| 命令 | 入参（args.rs 结构体） | 响应 JSON（serde 实际形状） | QML 消费点 / mock 行为 | 对齐结论 |
|---|---|---|---|---|
| `get_providers` | `{ app }`（GetProvidersArgs） | `IndexMap<String, Provider>` → **对象 map**，键=provider id；Provider 字段 camelCase：`id/name/settingsConfig/websiteUrl?/category?/createdAt?/sortIndex?/notes?/meta?/icon?/iconColor?/inFailoverQueue(bool, 恒有)` | `ProvidersPage.refresh()` `for (var id in map)` 收集并按 sortIndex 排序 ✓；mock 同形状 | ✅ 一致 |
| `get_current_provider` | `{ app }` | **纯字符串** provider id（`ProviderService::current`，可能为空串） | `results[1] \|\| ""` ✓；mock 返回字符串 | ✅ |
| `get_unreadable_providers` | `{ app }` | `Vec<UnreadableEntry>`，`{id,name,error}`（camelCase rename_all，三者同名） | QML 本轮未消费；mock 返回 `[]` | ✅（消费点是后续需求） |
| `add_provider` | `{ provider, app, addToLive?, editorSave? }`；`provider` 反序列化为完整 `Provider`：**id/name/settingsConfig 必填（无 serde default）**，其余 Option | `ProviderMutationResult` = `{"clientConfigChanged": bool}`（camelCase） | `_buildProvider()` 生成 `id`（上游同款前端出 id，DB 按 id upsert）、总带 `inFailoverQueue`、可选字段以 null 显式回传 ✓；mock 缺 id/name/settingsConfig 抛"参数解析失败: missing field …"对齐 | ✅ 本轮修正（原先不加 id） |
| `update_provider` | `{ provider, app, originalId?, editorSave? }`（UpdateProviderArgs，rename_all camelCase） | 同上 `{clientConfigChanged}` | `{ provider, app, originalId }` 与上游 providers.ts:136 逐字一致 ✓；编辑保存整行回传 createdAt/sortIndex/notes/icon/iconColor/meta/category/websiteUrl——**后端 save_provider 是整行 UPDATE 不做合并**（dao/providers.rs:460-490），前端必须回读值否则抹 NULL | ✅ 本轮加固 |
| `delete_provider` | `{ id, app }`（IdArgs） | `{clientConfigChanged}`；当前被引用（is_referenced）时报错字符串"无法删除当前正在使用的供应商" | 前端拦截（激活卡按钮禁用）+ mock 同样抛该原文 ✓ | ✅ |
| `switch_provider` | `{ id, app }`（IdArgs） | `SwitchResult` = `{"warnings": string[], "route"?: …, "codexHistorySplit"?: …}`（camelCase，后两键 skip if none） | QML 只看成功/失败并 refresh ✓；mock 返回 `{warnings: []}` | ✅ |
| `update_providers_sort_order` | `{ updates: [{id, sortIndex}], app }`（SortOrderArgs；ProviderSortUpdate `sortIndex` rename，`usize`） | **bool**（changed） | QML `{updates,app}` ✓、忽略返回值只 refresh ✓；mock 改写 fixtures 返回 true | ✅ |
| `import_default_config` | `{ app }`（GetProvidersArgs） | **bool** | QML 按 truthy 提示 ✓；mock 返回 true | ✅ |

## validate_provider_settings（保存路径真实校验，QML `_validate()` 已对齐）

- claude：`settingsConfig` 必须是 JSON 对象。
- codex：`settingsConfig` 对象且**必须有 `auth`（JSON 对象，可为 {}）**；`config` 若存在必须是字符串（TOML 文本，另过 TOML 校验）。→ QML 表单按应用分支校验，预设填充走 `{auth, config}` 形状。
- gemini：基础校验仅要求 `env`（若有）为对象、`config`（若有）为对象或 null；strict 校验在切换时才要求密钥等。→ QML 只做基础校验，与 backend add/update 路径一致。

## AppId 字符串

`AppType::from_str` 接受 `"claude"/"codex"/"gemini"`（小写，另有连字符变体）；页面三个 tab 的值即上游 `src/lib/api/types.ts` 的 `AppId` 原值 ✓。

## 发现的 backend/宿主侧事项（不改 backend，报给指挥官）

1. **`get_providers` 响应含 `inFailoverQueue` 恒有值**（bool 非 Option），其余可选键 skip_serializing_if=none —— QML 已按"可选键可能缺失"处理（`!== undefined` 判断），无风险，仅记录。
2. **`add_provider` 的 `addToLive` 默认 true**（`a.add_to_live.unwrap_or(true)`，mod.rs:289）：QML 现在不传 → 新增即写 live 配置，与上游 AddProviderDialog 默认行为一致（上游也是可选传）。若产品上想"只入库不启用"需显式传 false。
3. **编辑保存抹字段风险已在 QML 侧堵死**（整行回传），但根因在后端 update 不做字段合并；若未来 backend 改为部分更新，QML 的 null 回传会覆盖新语义——两侧同改时注意。
4. **provider.id 由前端生成**（backend 不补 id；上游 AddProviderDialog 提交 Omit<Provider,"id"> 是因为 Tauri 命令签名收全量 Provider……实际上游 add 路径经 `add_from_editor_with_outcome` 亦要求 serde 完整 Provider）。QML 用 `"provider-"+Date.now().toString(36)+"-"+seq` 生成唯一 id；如后端将来加服务端 id 生成，此处可简化。**未验证项**：未在真实 DB 上跑过新增（等联调冒烟）。

## 验证

- qmllint（同前命令）：**0 Error / 26 Warning**（24 条 PrismQML 缺 qmltypes 成员告警 + 2 条 TextEdit text 类型元数据，均非本轮引入）。
- node 冒烟（临时脚本加载 mock.js 模拟 api.js 契约）：get_providers(3 keys map)/current/add(缺 id 拒绝·成功 {clientConfigChanged:false})/update/switch({warnings:[]})/del(当前激活拒绝·原文匹配 backend)/sort(true)/import(true)/unreadable([]) 全通过。
- **未验证**：真实 backend dispatch 端到端（需宿主加载）；codex/gemini 的真实 TOML/GEMINI 校验路径只在 QML 校验层面对齐。
## Phase 6 审计补记（2026-12-23）

对 host/mod.rs 当前注册表（71 命令）逐条复核四页实际 invoke 的命令：

- providers 9 条、sessions 2 条、prompts 4 条、apps get/save_settings、auth 7 条：
  命令名、入参结构体（args.rs）、serde 字段名全部一致，含 auth 三命令的
  `authProvider/deviceCode/githubDomain` camelCase rename 与 `Option default`（null 可传）。
- **修正 1**：providers gemini fixtures/表单种子/提示文案原把 GOOGLE_GEMINI_BASE_URL 等
  放 settingsConfig 顶层；backend `json_to_env`（gemini_config.rs:204）只读 `settings.env`
  对象 → mock.js fixture、ProviderFormDialog `_seedFor("gemini")` 与说明文字改为 env 嵌套
  （对齐上游 geminiProviderPresets.ts 同款形状）。
- **修正 2**：`_seedFor("codex")` 原为 `{base_url, wire_api}` 顶层散键——但 validate_provider_settings
  要求 codex settingsConfig 必须有 `auth` 对象（config 为字符串），空种子过不了校验；
  改为 `{auth: {}, config: ""}`。
- SessionMeta serde 确认 `rename_all = "camelCase"`（session_manager/mod.rs:27）→ QML 侧
  providerId/lastActiveAt/sourcePath 读法正确；Prompt（prompt.rs）与
  ManagedAuthDeviceCodeResponse（commands/auth.rs）字段名逐字核对一致。
- apps 页无需改：save_settings 部分更新安全（AppSettings 各字段 serde(default) +
  merge_settings_for_save）。
