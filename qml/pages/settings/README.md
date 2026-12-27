# Settings 页（Phase 3 首批迁移，2026-12-23）

## 文件

```
qml/pages/settings/
├── SettingsPage.qml   # 设置页：分组卡片 + 保存按钮 + 状态提示
├── mock.js            # 无 backend 时的最小 mock（get_settings/save_settings）
└── qmldir             # module PagesSettings（AppShell import "../pages/settings" as PagesSettings）
```

## 数据契约（按上游原文核对，未猜）

- `src/lib/api/settings.ts`：`get()` = `invoke("get_settings")`（无参）；
  `save(settings)` = `invoke("save_settings", { settings })` → boolean。
- 字段名对照 `src/types.ts` 的 `Settings` 与
  `src/components/settings/sections/GeneralSection.tsx` 的实际用法。

### 受管字段映射（UI ↔ AppSettings）

| UI 项（分组） | AppSettings 字段 | 类型/取值 | 默认（缺失时） | i18n key（已核实存在） |
|---|---|---|---|---|
| 关闭时最小化到托盘（窗口与托盘） | `minimizeToTrayOnClose` | bool | true（上游 `settings.minimizeToTrayOnClose` 读取无 ?? 但真实后端总带该键；缺省取 true 与上游 UI 一致） | settings.minimizeToTray / settings.general.minimizeToTrayHelp |
| 开机自启 | `launchOnStartup` | bool | false | settings.launchOnStartup(+Description) |
| 静默启动 | `silentStartup` | bool | false | settings.silentStartup(+Description) |
| 自动下载更新（更新） | `autoUpdateEnabled` | bool | false | autoUpdate.toggle(+toggleHelp) |
| 启动时检查各应用的新版本 | `checkToolUpdatesOnStartup` | bool | false | settings.general.checkToolUpdates(+Help) |
| 本地路由（路由） | `enableLocalProxy` | bool | false | （词典无专用条目，用「本地路由」，对齐 nav.mode.route 语义） |
| 同步到各应用的方式（Skills） | `skillSyncMethod` | "auto"/"symlink"/"copy" | "auto" | skills.storageSheet.syncTitle/syncAuto/syncSymlink/syncCopy |
| 明暗 + 设计皮肤（外观） | 不经 save_settings | — | — | AppearanceSection（ConfigManager.setTheme/setSkin 直连） |

### 取舍说明

1. **「原样保留」**：`load()` 把后端完整对象存入 `_fullSettings`；`save()` 以其为底
   `JSON.parse(JSON.stringify(...))` 深拷贝、只覆盖上表受管字段后整体回传。
   上游 Settings 有 80+ 可选字段（webdavSync/s3Sync/appOrder/currentProvider*…），
   本页面不认识的字段一个不丢。**注意**：并发编辑窗口（两处同时改同一文件）仍可能
   后写覆盖先写——与上游行为一致（上游也是整对象保存）。
2. **showInTray 未做开关**：真实后端返回该字段但词典无对应文案条目且上游
   GeneralSection 未见直接开关（macOS 菜单栏语义，Windows 无意义），本轮不做，
   字段原样保留不受影响。
3. **外观分组复用 `shell/AppearanceSection.qml`**（第二轮交付物），经 ConfigManager
   直连持久化，不进 save_settings 载荷——两条持久化路径互不干扰。
4. **状态提示**：加载失败/保存失败 → `components/Toast`（severity error，消息含
   后端错误文本）；加载中 → 页头行内 `LoadingIndicator`；保存中 → 保存按钮
   `loading` 态 + enabled=false。不使用 InfoBar 内嵌条（其自动关闭计时与
   页内常驻语义不合，官方示例均为瞬时通知）。
5. **mock**：`mock.js` 仅在无 backend 上下文时被 `ensureRegistered` 挂上
   （api.js 现有机制，未改 api.js）；fixture 含 9 个字段（含 showInTray/language
   等非受管字段，用于验证「原样保留」往返）。真实 backend 存在时 mock 闲置。

## 验证

- qmllint（原命令，全量含新页）：**0 Error / 51 Warning**。新文件贡献的告警全部为
  既有盲区类：`Components.Toast {}`/`Components.AppButton {}`/inline component 的
  `property QtObject`/弱类型成员（missing-property ×6）、`groupTitle` unqualified ×1、
  Enums token 成员 ×若干。**未做真实窗口渲染验证**（本会话无 cargo/宿主）；
  宿主复跑命令同 rust-host README（`cc-switch-host.exe` 或 `CC_SWITCH_HOST_QML`）。


---

## 日志配置接入（2026-12-23，backend A-1 P0 批次）

### SettingsPage 盘点（对照 backend host/mod.rs:437-490 新批 16 条 + 上游 settings API）

| 命令 | 上游 UI 语义 | 本页状态 |
|---|---|---|
| `get_log_config` / `set_log_config { config }` | LogConfigPanel：开关 + 级别下拉，改即存、失败回滚 | **本轮接入**（见下） |
| `get_init_error` | 启动期初始化错误提示条 | 未接（需宿主要在设置页外呈现或做告警条） |
| `is_portable_mode` | 便携版模式只读标记（影响更新文案） | 未接 |
| `get_migration_result` / `get_skills_migration_result` | 迁移结果报告（一次性弹窗语义） | 未接 |
| `get_session_usage_last_sync` | 会话用量最后同步时间（Usage 页语义更贴合） | 未接（建议归 Usage 页） |
| `take_startup_attach_failures` | 挂载失败清单（排障用，取走即清） | 未接 |
| `codex_forces_multi_agent_v2` | Codex config.toml 特性检测（提示语义） | 未接 |
| `get_codex_session_compression` / `set_codex_session_compression { enabled }` | CodexAuthSettings：独立开关，以 config.toml 为准，改即存、用返回值回填 | **已接入**（2026-12-24，见下节） |
| `get_auto_update_status` | 自动更新状态（版本/进度） | 部分相关：现有 autoUpdateEnabled 开关走 save_settings，状态查询未接 |
| `get_app_mode { appType }` | 各应用路由/聚合模式 | 未接（Provider/App 页语义更强） |
| `get/set_app_config_dir_override { path }` | 各应用配置目录覆盖 + 目录选择器 | 未接（写路径依赖 pick_directory 对话框） |
| `set_auto_launch { enabled }` | useSettings.ts:466-481：仅当 launchOnStartup 值实际变化时在 save 之后补调（系统 API 副作用伴随），失败 toast autoLaunchFailed | **已接入**（2026-12-24，见下节）：save() 成功后按"值实际变化才调用"补调，失败只 toast 不回滚 |

选 `get/set_log_config` 的理由：契约自包含（两字段结构体）、上游有独立面板可逐行对照、
写操作是整对象回传（无需增量合并语义）、失败回滚有明确先例。

### 真实契约字段（读源码，未猜）

```rust
// backend/src/proxy/types.rs:317-336
#[serde(rename_all = "camelCase")]
pub struct LogConfig {
    #[serde(default = "default_true")]   pub enabled: bool,      // 默认 true
    #[serde(default = "default_log_level")] pub level: String,   // "info"
}
// host/args.rs:318-322   set_log_config { config: LogConfig } → bool（host/mod.rs:476）
// get_log_config 无参 → LogConfig（host/mod.rs:473）
```

level 合法取值 `error|warn|info|debug|trace`（proxy/types.rs:324 注释）。

### UI 实现（对照 components/settings/LogConfigPanel.tsx:17-104）

- 分组标题 `settings.advanced.logConfig.title`；开关 `…enabled(+enabledDescription)`；
  级别下拉项文案 `level + " — " + levelDesc.<level>`（上游 HelpTip 里的同款拼装）。
- **改即存**：`setLogConfig(updates)` 以当前值为底合并成完整 LogConfig 整体回传
  （后端是整对象写，不做增量合并），先乐观更新再等确认，失败回滚到旧值 + 错误 Toast
  —— 与上游 handleChange 一致。
- 级别下拉在开关关闭时 `enabled: false`（上游 :79 `disabled={!config.enabled}`）。
- 该分组**不走** `save_settings`：log_config 存在 settings 表的 log_config JSON 字段里
  但有独立命令，两条路径不互相覆盖。

### mock 覆盖

`get_log_config`（返回 `{enabled:true, level:"info"}`，同 LogConfig::default）+
`set_log_config`（校验 config 存在、enabled 为布尔、level 在白名单内，否则抛错）。

### 验证

- qmllint `pages/settings/*.qml`：**0 Error / 8 Warning**（missing-property×7 +
  unqualified×1；其中新增的 2 条为 `Toast.show` 弱类型与 SettingsCard 分组内
  `parent.width` 引用，均属既有类别，无新类别）；全量 0 Error / 338 Warning。
- node mock 冒烟通过：注册 4 命令；初值正确；改级别/关开关生效且保留彼此；
  三个校验分支各自抛错；既有 get/save_settings 往返未受影响。
- **真实窗口渲染未验证**（无 cargo/宿主）；`Fluent.SettingsCard` type_combobox 的
  `onIndexSelected(idx)` 签名按 PrismQML SettingsCard.qml:100 核对，未在真实进程跑过。


---

## Codex 会话压缩接入（2026-12-24）

### 选点理由（排除法，读源码核实，未猜）

- `set_auto_launch`：上游 `useSettings.ts:445-490` 显示它只在 `launchOnStartup`
  值实际变化时于 save 后补调，属系统 API 副作用伴随命令，**不是独立 UI 缺口**。
- `get/set_app_config_dir_override`：上游挂在目录页保存流（useSettings.ts:463 →
  useDirectorySettings.ts:81），写路径依赖 pick_directory 对话框，非独立开关。
- `get_auto_update_status`：上游更新 UI 的兄弟命令（download_app_update /
  check_for_updates / install_update_and_restart / restart_app）多数未注册，
  单接查询无呈现面。
- **选定** `get/set_codex_session_compression`：状态存 codex config.toml，
  与 AppSettings 字段零重叠（不落 settings 表）→ 不会与现有 save_settings
  UI 重复；上游有逐行可对照的独立开关（CodexAuthSettings.tsx:30-80）；
  双向契约均为 bool，最小风险。

### 真实契约字段（读源码，未猜）

```rust
// backend/src/services/codex_session_compression.rs
is_enabled()  -> Result<bool>   // :28  读 config.toml feature 键（缺省 false）
set_enabled(db, enabled) -> Result<bool>
                                 // :37-50 幂等写（已是目标态不写文件），
                                 //        **返回写入后的实际状态**
// host/args.rs:306-310  SetCodexCompressionArgs { enabled: bool }
// host/mod.rs:460-462   reg!(get_codex_session_compression) / reg!(set_…)
```

### UI 实现（对照 CodexAuthSettings.tsx:30-80）

- 新增「Codex」分组 + `Components.AppSwitchRow` 单开关；文案
  `settings.codexSessionCompression(+Description)`（已核实存在于 zh_CN.json）。
- **改即存 + 返回值权威**：onSwitchToggled → `set_codex_session_compression{enabled}`，
  成功用**后端返回的实际状态**覆盖本地 `_codexCompression`（而非直接采信请求值，
  对齐上游 `setSessionCompression(await …)`）；失败 toast 错误后
  `loadCodexCompression()` 重取权威值回滚。
- 读失败静默降级 false（上游 :42 `.catch(() => false)` 同语义，不打扰）。
- 不走 `save_settings`：状态在 config.toml，与设置表单互相独立。

### mock 覆盖

`get_codex_session_compression`（fixture false）+
`set_codex_session_compression`（校验 enabled 为布尔，否则抛错；幂等写并
返回写入后状态，镜像 service 返回值语义）。

### 验证

- qmllint `pages/settings/SettingsPage.qml`：**0 Error / 9 Warning**
  （新增 1 条为既有 `Toast.show` missing-property 类别，无新类别）；
  全量 37 个 QML 文件 0 Error。
- node mock 冒烟通过：初值 false → set true 返回 true → get 反映 →
  幂等重设 → set false → 两个校验分支各自抛错；log config / settings
  既有 mock 未受影响（回归 ok）。
- **真实窗口渲染未验证**（无 cargo/宿主）；set 失败回滚走 loadCodexCompression()
  重取而非本地旧值（比乐观回滚更贴后端真相），未在真实进程跑过。


---

## set_auto_launch 补调接入（2026-12-24）

### 语义（对照 useSettings.ts:466-481，读源码未猜）

- 上游只在 `payload.launchOnStartup !== data?.launchOnStartup`（值实际变化）时，
  于 save 成功之后补调 `set_auto_launch { enabled }`；命令本身是 OS 层自启动
  副作用（backend commands/settings.rs:589-596，成功恒返 true）。
- 失败仅 toast `settings.autoLaunchFailed`（key 已在 zh_CN.json 核实存在），
  **不回滚已存设置、不改开关视觉状态**。

### 实现

`save()` 内在深拷贝 payload 前捕获 `prevLaunchOnStartup`；save 成功回调里
`payload.launchOnStartup !== prevLaunchOnStartup` 时补调
`Api.invoke("set_auto_launch", { enabled })`，catch 中 toast。与 save_settings
不冲突：两者写不同介质（settings 表 vs OS 注册表/启动项），顺序固定为先后。
其余保存逻辑/分组/视觉零改动。

### mock 覆盖

`set_auto_launch`：校验 enabled 为布尔否则抛错；记录最后入参 `_lastAutoLaunch`
供冒烟断言；恒返 true（同后端）。

### 验证

- qmllint `pages/settings/*.qml`：**0 Error / 10 Warning**（较上轮 +1 条，为新增
  调用点的同款 `Toast.show` missing-property 弱类型既有类别，无新类别）。
- node mock 冒烟 11 项断言全过：mock 校验两分支抛错；"仅值变化才调用"判定在
  false→false / undefined→false（归一化后相等）不调用、false→true / true→false
  各带正确入参；settings/codex/log config 既有 mock 回归 ok。
- **真实窗口渲染未验证**（无 cargo/宿主）；OS 层副作用（注册表/启动项）在 mock
  下不可观测，真实行为待 rust-host/宿主验证。

---
## Settings 页人工验收步骤（S1–S60）

| # | 前置条件 | 操作 | 预期结果 | 命令（SettingsPage.qml:行） |
|---|---|---|---|---|
| S1 | — | 打开设置页 | 各组开关反映当前设置（原样保留策略：未受管字段不丢） | `get_settings` :73 |
| S2 | — | 改任一受管开关后「保存」 | 保存成功；重进页面状态保持 | `save()` :546 → `save_settings` :562 |
| S3 | — | 拨动「开机自启」并保存 | 系统层自启状态跟随变化（**仅值真变时**才发；不变则不发，勿以"没反应"判失败） | 捕获旧值 :555 → save 成功回调内比对（:566）并补调 `set_auto_launch`（:567-573）（上游 useSettings.ts:468-481 语义）；失败 toast `settings.autoLaunchFailed` 且**不回滚**已存设置 |
| S4 | — | 「关闭时最小化到托盘」「静默启动」「自动下载更新」「启动时检查新版本」「本地路由」「同步方式」各控件 | 各自随「保存」生效 | payload 组装 :549-560 → `save_settings` :562 |
| S5 | — | 「启用应用诊断日志」开→关 | 关掉后「日志级别」卡片禁用 | `setLogConfig` :96（开关 id :730、onSwitchToggled :739；级别卡 enabled 绑定 logEnabledSwitch.checked :750） |
| S6 | 日志已启用 | 在「日志级别」下拉选 trace | 级别持久化 | `setLogConfig` :96（:757 onIndexSelected） |
| S7 | — | 「压缩 Codex 历史会话」开关 | 压缩状态切换；加载期间禁用防重复 | `loadCodexCompression` :112 → `setCodexCompression` :125（开关 :965） |
| S8 | 外观分组可见 | 切主题（明/暗/跟随系统）与设计皮肤 | 界面即时换肤，重启后保持 | ConfigManager.setTheme/setSkin（shell/AppearanceSection.qml:46/78，无后端命令） |
| S9 | Codex 分组可见 | 点「把迁入的官方会话还原回官方组」→ 确认框点「关闭」 | 成功 → toast「已按备份还原…（N 个会话文件、M 条索引记录）」；无账本 → info「当前 Codex 目录没有可恢复的迁移备份」；开关被重开 → info「…已跳过还原」；失败 → error toast 带错误串且**不改任何状态**（按钮可重试，命令幂等） | 按钮 :983 → 确认框 :1021 → `restoreUnifiedHistory()` :159（四分支 :164-184）；契约 backend commands/settings.rs:328-336 |
| S10 | 同 S9 | 确认框点「取消」 | 对话框关闭，**不发命令**、无任何状态变化 | 基类 rejected 路径（components/ConfirmDialog.qml 未接 dismissed） |
| S11 | — | 还原进行中连点按钮 | 按钮禁用防重复（`_restoreBusy`） | 声明 :157、入口早退与置位 :160-161、成功/失败复位 :163/:178、按钮 enabled :984、忙态文案 :988 |
| S12 | — | 设置页首次打开 | 日志配置与 Codex 压缩状态从后端载入；两命令各自失败只出对应 toast，不影响其余分组渲染 | `loadLogConfig()` :84、`loadCodexCompression()` :112，由 Component.onCompleted :1075-1076 调用 |
| S13 | **需 get_proxy_stack 注册后可见入口** | （当前无 UI 入口）在持有 staleClients 的页面关掉「Codex 可能还在用旧的」提示 | **仅当 `staleClients.unverified` 为真**才发 `acknowledge_codex_stale_clients`；daemon/others 两类不发；成功后发 `codexStaleAcknowledged` 信号供调用方移除提示；失败 toast 且提示仍在可重试 | App.qml `acknowledgeStaleClients()` :211-224（判定 :212 照抄上游 CodexStaleClientsNotice.tsx:57-60 dismiss）、信号 :226。**当前数据源 `get_proxy_stack` 未注册（docs/backend/INVENTORY.md:221 标 P2）⇒ 真实进程无可见入口，仅代码就绪**——验收需等该命令注册 + providers 页接通 |

#### 资源
随包：`SettingsPage.qml` / `mock.js` / `qmldir`；外观走 shell/AppearanceSection + PrismQML ConfigManager。

---

## V1.2 · restore_codex_unified_history 接入（2026-12-24）

### 上游触发时机（读源码，未猜）

`components/settings/CodexAuthSettings.tsx:100-132 handleDisableConfirm`：该命令
**不是独立按钮**，而是「关闭统一 Codex 会话历史」确认弹窗里的勾选项
（`:193-208` ConfirmDialog `checkboxLabel = confirm.unifyCodexHistoryOff.restoreBackup`，
默认勾上）。流程：确认后先 `onChange({unifyCodexSessionHistory:false, …})`——
**保存失败则绝不还原**（:105-107 注释：否则开关仍开着而会话已被翻回，历史被拆成两半）；
保存成功且勾选保留才调 `restoreCodexUnifiedHistory()`。四分支文案（:112-132）：
skippedReason==="unify_toggle_on" → info SkippedToggleOn；其他 skippedReason →
info RestoreNothing；无 skippedReason → success RestoreCompleted(files/rows)；
reject → error RestoreFailed。

### 本页实现差异（如实说明）

本页**没有** unifyCodexSessionHistory 开关 UI（该字段由 `_fullSettings` 原样保留经
save_settings 回传），故无法照搬「关闭确认框带勾选」形态。改做**独立入口**：
Codex 分组内 AppButton + Components.ConfirmDialog（title/message/confirmText 三 key
照抄上游 `confirm.unifyCodexHistoryOff.*`，level=info）。按钮文案复用既有 key
`confirm.unifyCodexHistoryOff.restoreBackup`（词典无独立按钮 key，不新造）。
`_restoreBusy` 忙态禁用按钮；失败只 toast、不改任何状态（命令幂等可重试）。
**不触碰 _fullSettings**——该命令只写 codex 会话目录，不落 settings 表。

### 契约（backend，读源码）

```rust
// host/mod.rs:988-990   reg!("restore_codex_unified_history") → commands::…().await
// commands/settings.rs:328-336  #[serde(rename_all="camelCase")]
//   pub struct CodexUnifyHistoryRestoreResult {
//     restored_jsonl_files: usize, restored_state_rows: usize,
//     #[serde(skip_serializing_if="Option::is_none")] skipped_reason: Option<String>,
//   }
// :385 注释「幂等，可安全重试」
```

### 验证

- qmllint App.qml + SettingsPage.qml：0 Error（新增告警均为既有 `_notify.show`
  missing-property 类别，无新类别）；全量 QML 0 Error。
- node mock 冒烟 14 项断言过（另 2 项 FAIL 是我测试脚本误把 skills mock 的
  get_skill_backups/get_skills_migration_result 当成 settings 注册的——非代码缺陷；
  settings mock 实注册 9 条已逐条核对）：restore 四场景形状 + 页面 toast 四分流
  （含插值正确性）+ ack「只有 unverified 才发」判定 + 既有 7 条回归。
- **真实窗口渲染未验证**；`get_proxy_stack` 未注册（INVENTORY:221 标 P2）⇒
  acknowledge 的数据源在真实进程暂不可得（见 App.qml 注释）。


---

## V1.3 · 「打开位置」按钮接入（2026-12-24，能力 B reveal_path）

### 上游出处（读源码，未猜）

| 命令 | 上游 UI 位置与文案 |
|---|---|
| `reveal_app_log_file` | SettingsPage.tsx:455-466 `handleRevealLogFile`；按钮渲染在 **:671-681**——「应用诊断日志」分组标题行的 **actions 槽**，`variant="neutral"` + FolderOpen 图标 + `settings.advanced.logConfig.openLog`「打开日志」。失败 toast `openLogFailed`（{{error}} 插值），成功静默 |
| `reveal_backup_location { id }` | BackupStorageSection.tsx:47-54 `handleReveal` + **:141-149** 每行 FolderOpen 小按钮，aria-label = `settings.backupStorage.reveal`「在文件管理器中显示」。失败 toast（extractErrorMessage ‖ `revealFailed`），成功静默。列表默认折叠（:39 注释），数据源 `list_backup_locations` |

契约：INVENTORY「V1.3 HostOps 能力扩展契约」:1717-1721（能力 B `reveal_path`，
`Option` 字段；**宿主未注入 ⇒ 命令返回「宿主不支持：<能力>」错误串，不 panic**）。
`BackupLocation` 结构 services/backup_storage.rs:20-33 serde camelCase
`{id, path, sizeBytes, itemCount, lastModified?, deletable}`；`list_backup_locations`
已注册（host/mod.rs:730-732），两条 reveal 命令 backend 本批接线中。

### 实现

- `SettingsGroup` 组件新增可选 **`groupAction`** 默认属性别名（对齐上游 SettingsBlock
  的 `actions` prop）——为空时 RowLayout 不显示额外控件，**既有各分组视觉不变**。
- 日志分组标题行挂「打开日志」按钮（FolderOpen 图标，文案 key 照抄上游）。
- 新增「其他备份」分组：Repeater 列出行（类别名走
  `settings.backupStorage.items.<id>.name`、缺条目回退 id 本身——上游 itemText
  :41-42 的 defaultValue 语义）+ 路径 + 「大小 · N 项」（1024 进制阶梯，
  与上游 formatBytes 同义）；右侧 FolderOpen 小按钮带 reveal tooltip。
  **删除按钮不在本轮范围**（delete_backup_location 未在指令内），只放显示按钮。
- `_revealBusy` 两路共用防连点；**失败一律只 toast、不改任何状态**（含"宿主不支持"
  与"未注册的命令"两种真实错误串）。

### 验证

- qmllint SettingsPage：0 Error，告警类别仍只有 missing-property/unqualified/index
  （新增 18 条均为 delegate index 与 Enums token 弱类型的既有形态）；全量 QML 0 Error。
- node mock 冒烟 **24 项断言全过**：list 形状/camelCase/返回副本；reveal 三条路径
  （已知 id 返 true、缺参抛错、未知 id 抛错）+ 入参记录；log reveal 计数；
  backupMeta 三例（1.5 MB 阶梯 / 512 B 保持字节 / 空对象安全）；backupName
  词典命中与回退 id；两路失败 toast 语义（"宿主不支持：reveal_path" 只出现在
  message）；9 条既有 mock 回归。
- **真实窗口渲染未验证**；两条 reveal 命令在 host 侧注册完成前，点击将得到
  「未注册的命令」或「宿主不支持」toast（预期行为，非缺陷）。

### 验收条目 S14–S16

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S14 | 设置页「应用诊断日志」分组标题行 → 点「打开日志」 | 文件管理器定位到日志文件；命令不可用时 error toast「打开日志所在位置失败：…」 | `revealAppLogFile()` :234（按钮 :721 groupAction 槽，文案 settings.advanced.logConfig.openLog）；上游 SettingsPage.tsx:671-681 |
| S15 | 「其他备份」分组展开后任一行 → 点右侧文件夹图标 | 文件管理器打开该类别目录；tooltip「在文件管理器中显示」 | `revealBackupLocation(id)` :218（按钮在 Repeater delegate :828 内；上游 BackupStorageSection.tsx:141-149）；数据源 `loadBackupLocations()` :205 |
| S16 | 上述任一按钮在**进行中**再点另一按钮 | 两路共用 `_revealBusy`，第二处在飞行期间禁用；失败后按钮恢复可重试 | 声明与置位/复位 :213-241 段内；上游各自 pending 语义的合并实现 |


---

## V1.3 补 · 删除备份按钮（delete_backup_location，2026-12-24）

### 上游出处与语义（读源码，未猜）

| 环节 | 上游位置 |
|---|---|
| 入口显示条件 | BackupStorageSection.tsx**:152** `{location.deletable && (…)}` —— **只有 deletable 为真的行**给删除按钮（deletable=false 的整目录类别由上方列表逐个管理）；图标 Trash2、ghost 变体、`disabled={isDeleting}` :156 |
| 前置确认 | **:172-215** Dialog：标题 `deleteConfirmTitle {{name}}`；正文两段——`items.<id>.hint`（:188）+ `deleteConfirmMessage {{path}} {{size}}`（:191-196）；确认键文案 isDeleting 时转 `deleting`，两按钮均 `disabled={isDeleting}`（:196/:205） |
| 成功后 | useBackupManager.ts**:79-87** invalidate 备份列表；**且 `id === "skills"` 时另 invalidate ["skills","backups"]**（注释「Skills 页的备份列表与这里删的是同一个目录」） |
| 结果提示 | 成功 `deleteSuccess {{size}}`（formatBytes）；失败 `deleteFailed` |

命令契约：`delete_backup_location { id } → u64`（释放字节数），实现
commands/import_export.rs:230-236（spawn_blocking → backup_storage::delete_location）。

### 实现与两处有意差异

1. 行内删除按钮仅在 `loc.deletable !== false` 时可见（`visible` 绑定，不重排布局）；
   `_deletingBusy` 期间禁用（对齐上游 isDeleting）。
2. `deleteBackupConfirm` 挂在 Codex 分组同层（与 restoreHistoryConfirm 并列），
   三段文案全部走绑定派生属性 `_pendingDeleteName/_pendingDeleteSize/_pendingDeleteHint`。
3. **差异 A（记录在案）**：上游 hint 缺词典条目时 `t()` 返回点分 key 本身；本页取
   **空串**——不把 `settings.backupStorage.items.x.hint` 这种键名暴露给用户。
4. **差异 B（受架构所限）**：上游 `id==="skills"` 时会连带刷 Skills 页备份列表；
   本外壳无跨页查询缓存，故本页只重拉自身列表。SkillsPage 侧的同步刷新需该页
   自行监听（本轮未动他人页面）——已记入交接笔记待办。
5. 成功后 `loadBackupLocations()` 重拉（等价上游 invalidate）；失败只 toast，
   **不清 `_pendingDelete`**（用户可改重试或取消）。图标用项目既有 `Delete.svg`
   （fluent 目录无 Trash.svg；SkillsPage/McpPage 删除动作同款）。

### 验证

- qmllint SettingsPage：0 Error，类别仍只有 missing-property/unqualified/index
  （无新类别）；全量 QML 0 Error。
- node mock 冒烟 **24 项断言全过**：删除返回**释放字节数而非 bool**、列表少一项、
  入参记录、缺参/未知 id 抛错；deletable 形态存在性；成功 toast 带格式化释放量
  （524288→"512.0 KB"）、失败 toast 保留原错误串；确认框标题插值 + 正文两段拼接
  （hint\nmessage，含 path 与 size）；未知 id 标题回退 id；13 条 mock 回归。
- **真实窗口渲染未验证**。

### 验收条目 S17–S19

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S17 | 「其他备份」中 `deletable` 为假的行（如 database） | **不显示删除按钮**，只有文件夹图标 | 行内 `visible: loc.deletable !== false`；上游 BackupStorageSection.tsx:152 |
| S18 | 点某可删行的删除图标 | 弹确认框：标题「删除「<类别名>」？」，正文=类别 hint + 「将永久删除 <路径> 中的 <大小> 备份…」；取消则不发命令 | `requestDeleteBackup(index)` :285 → `deleteBackupConfirm` :1002（文案派生 :315-330） |
| S19 | 确认框点「删除」 | 确认后按钮文案转「删除中...」；成功 → toast「已删除，释放 <size>」且该行从列表消失；失败 → toast「删除失败」+ 原错误串，**行仍在、可重试** | `doDeleteBackup()` :294（成功重拉 :303、失败分支 :306-312） |


---

## V1.3 A 批接入方案 · 导入/导出配置（2026-12-24，**只写方案不改码**）

> 范围：`open_file_dialog`（导入选文件）与 `save_file_dialog` + `export_config_to_file`
> / `import_config_from_file`（能力 A）。本轮只产出方案，QML 改动待批准后做。

### 一、上游完整流程（逐环节读源码，附行号）

**UI 形态**：`components/settings/ImportExportSection.tsx` —— 一个「SQL 导入导出」
区块（标题 :46 `settings.importExport` + 说明 :48 `importExportHint`），内含**两枚
并排大按钮**（grid-cols-2，:57-113）：

| 按钮 | 行为 | 文案（三态切换，:75-84） |
|---|---|---|
| 左（导入） | **同一个按钮承担两步**：未选文件时点击 → `onSelectFile`（开对话框）；已选文件后点击 → `onImport` | 未选：`settings.selectConfigFile`「选择 SQL 文件」（FolderOpen 图标）；已选：`settings.import`「导入」（CheckCircle2 图标）+ 下方小字显示所选文件名（:86-90，取路径末段）；进行中：`settings.importing`「导入中...」（Loader 旋转） |
| 右（导出） | 直接 `onExport` | `settings.exportConfig`「导出 SQL 备份」（Save 图标），无状态切换 |

选中文件后左按钮右上角出现 XCircle 清除小按钮（:92-103，aria-label
`common.clear`「清除」）→ `clearSelection()`。

**导出流程**（hooks/useImportExport.ts:139-172）：
1. 生成默认文件名 `cc-switch-export-<YYYYMMDD_HHMMSS>.sql`（:141-144，本地时间戳）
2. `saveFileDialog(defaultName)` → 用户取消（返回 null）则**静默 return**（:150-152，不 toast）
3. `exportConfigToFile(destination)` → success：toast「配置已导出到：」+ 换行 + 路径
   （取 `result.filePath ?? destination`，:157-162）；success=false：toast
   `exportFailed` +（有 message 才拼）`: message`；catch：toast `exportFailedError {{message}}`

**导入流程**（useImportExport.ts:50-137）——**两步分离，且第二步前无额外确认框**：
1. `selectImportFile()`：`openFileDialog()`；返回 null（取消）**静默**；成功则记下
   selectedFile 并把 status 重置 idle；失败 toast `selectFileFailed`
2. `importConfig()`：无 selectedFile → toast `selectFileFailed`；isImporting 中直接
   return（防重入）；然后 `importConfigFromFile(selectedFile)`：
   - `result.success === false` → status=error，消息取 `result.message ‖ configCorrupted`
     （「SQL 文件可能已损坏或格式不正确」），toast error
   - 成功 → 记 backupId；**立即触发 `onImportSuccess?.()`**（:100-103 注释：与后置
     同步警告解耦，避免部分失败时 UI 不刷新，且不依赖 setTimeout）
   - `result.warning` 非空 → status=partial-success + toast **warning**
     「配置已导入，但同步到当前供应商失败。请手动重新选择一次供应商。」+ 换行 + warning
   - warning 空 → status=success + toast `importSuccess`「导入成功！」
   - catch → toast `importFailedError {{message}}`
3. **状态卡片区**（ImportExportSection.tsx:126-208）在按钮下方常驻显示当前状态：
   importing/success/partial-success/error 四态各一块彩色提示；success 块额外显示
   `settings.backupId`（若有）与 `settings.autoReload`「数据已刷新」；
   partial-success 块显示 errorMessage 全文 + `importPartialHint`。
   （status===idle 时不渲染，:132-134。）

### 二、导入后是否重启？——**否**（关键结论）

上游 `App.tsx:1443-1462 handleImportSuccess`（即 useImportExport 的 onImportSuccess）
只做两件**无需重启**的事：
1. `queryClient.invalidateQueries(["providers"], {refetchType:"all"})` + `refetchQueries`
   （:1445-1452）——重取 providers 列表；
2. `providersApi.updateTrayMenu()`（:1457-1461，try/catch 只 console.error）——刷托盘菜单。
失败时回落到自身 `refetch()`。**全程不调 `restart_app`**；backend 侧
`import_config_from_file`（import_export.rs:51-77）也不发任何重启动作——它持
database-restore 锁做 `db.import_sql`，随后跑 `run_post_import_sync` 把结果同步进
live 配置，warning 就是这个同步的告警文本。UI 文案「数据已刷新」
（`settings.autoReload`）正是这个语义。

⇒ **能力 E（restart_app）在本批不是前置条件**。E 未做的处理办法：什么都不用做——
上游本来就不重启。若将来发现某平台需要重启，正确位置是照上游在**别的**动作里加
（如统一会话历史开关那条链），不是给导入加。

### 三、QML 需要的调用形状（按 INVENTORY V1.3 契约 :1690-1713 / :1745）

```
// 能力 A（异步回调对；INVENTORY:1745 明确 backend worker 侧只入队不 wait）
host → backend:  pick_file(requestId, FileDialogRequest{ title, filters, default_name })
backend → host:  post_dialog_result(requestId, Option<String>)   // None = 用户取消
```

本批要发的两个请求（照上游 add_filter 原文，import_export.rs:98-123）：

| 用途 | title | filters | default_name |
|---|---|---|---|
| 导入选文件（`open_file_dialog`） | null（用命令自带默认文案） | `[("SQL", ["sql"])]` | 无（open 语义） |
| 导出存文件（`save_file_dialog`） | null | `[("SQL", ["sql"])]` | `cc-switch-export-<stamp>.sql`（stamp 由 QML 侧生成，格式见上） |

**QML 侧不需要知道 pick_file/post_dialog_result 的细节**——那是 rust-host ⇄ backend
之间的事；QML 只调三个已注册命令并等 Promise：

```qml
Api.invoke("open_file_dialog")                          // → string | null（null=取消）
Api.invoke("save_file_dialog", { defaultName: name })   // → string | null
Api.invoke("export_config_to_file", { filePath: p })    // → ConfigTransferResult
Api.invoke("import_config_from_file", { filePath: p })  // → ConfigTransferResult
```

`ConfigTransferResult`（上游 types settings.ts:13-19；backend 侧为 json! 内联对象，
键名 camelCase，见 import_export.rs:38-42 的 success/message/filePath 与
success_payload_with_warning 追加的 backupId/warning）：

```
{ success: bool, message: string, filePath?: string, backupId?: string, warning?: string }
```

**注意**：这四个键都是**可选**语义，QML 侧一律 `|| ""`/`!== false` 防御性读取；
`success=false` 是**正常返回**（不是 reject），必须显式判 `result.success`——
上游把它与 catch 分成两条文案路径。

### 四、建议的落地方案（待批准后实施）

1. **新增「SQL 导入导出」分组**（SettingsGroup），含说明行
   `settings.importExportHint` + 两枚按钮 + 状态卡片。
2. **按钮采用上游同款双态左按钮**：未选文件→开对话框；已选→导入；进行中禁用并转
   「导入中...」。PrismQML 无现成"大按钮+副标题小字"组件 → 用 AppButton 主态 +
   下方 Fluent.Label 显示文件名（有意差异：不做 XCircle 浮标清除按钮，改为文件名下
   放一个「清除」文本按钮——PrismQML 无绝对定位徽标惯例，硬造会引入新视觉）。
3. **状态卡片**：四态映射到现有 Fluent 提示件（success→绿色、partial→橙、error→红、
   importing→LoadingIndicator）。**需先确认 PrismQML 是否有 InfoBar/NoticeSlot 可用**
   ——项目内先例为零（本轮开头 grep 过：InfoBar 自动关闭计时与本需求冲突，README
   早已记明"不使用 InfoBar 内嵌条"）。若无合适件，退化为 Toast + 一行常驻 Label。
4. **onImportSuccess 等价物**：本外壳无跨页查询缓存 ⇒ 成功回调里做
   a) 重拉本页与 providers 相关数据（经 App.qml 已有的 signal 机制通知 providers 页
      刷新，与 B4 事件消费同款模式）；b) tray 刷新一步**先不做**：上游调
      `updateTrayMenu()`，该命令在 backend 存在（lib.rs:394 定义、:1845
      generate_handler 注册，INVENTORY:346 标 P2 归「A-3 需托盘通道后再接」批）但
      **尚未出现在 host/mod.rs 的 reg! 列表** ⇒ 现在调它会落「未注册的命令」。
      托盘菜单本身由宿主 rust-host 侧维护（main.rs setup_tray），故此处**如实记为
      差异**，不假装等价。
5. **失败与部分成功分三条 toast**，文案 key 全部已在 zh_CN.json 核实存在（见下表），
   不改任何设置状态；导入失败/部分成功时 selectedFile **保留**（上游不清，让用户
   看到是哪个文件失败）。
6. 验收条目续编 S20–S2x（含"取消对话框静默""部分成功文案""导出路径回显"三例）。

### 五、i18n key 核对结果（全部已在 zh_CN.json 存在，未猜）

| key | 实值 |
|---|---|
| settings.importExport / importExportHint | SQL 导入导出 / 导入/导出数据库 SQL 备份… |
| settings.selectConfigFile / import / importing | 选择 SQL 文件 / 导入 / 导入中... |
| settings.exportConfig | 导出 SQL 备份 |
| settings.importSuccess / importPartialSuccess / importPartialHint | 导入成功！/ 配置已导入，但同步到当前供应商失败。/ 请手动重新选择一次供应商以刷新对应配置。 |
| settings.importFailed / importFailedError / configCorrupted | 导入失败 / 导入配置失败：{{message}} / SQL 文件可能已损坏或格式不正确 |
| settings.configExported / exportFailed / exportFailedError | 配置已导出到： / 导出失败 / 导出配置失败: |
| settings.selectFileFailed / autoReload / backupId / common.clear | 请选择有效的 SQL 备份文件 / 数据已刷新 / 备份ID / 清除 |

**与上游 defaultValue 的措辞差异（照词典为准）**：`importSuccess` 上游兜底是
「配置导入成功」而词典是「导入成功！」；`selectFileFailed` 上游两处 defaultValue
分别是「选择文件失败」（对话框失败）与「请选择有效的 SQL 备份文件」（未选文件），
**词典只有一条**⇒ 两处共用同一文案，属有意合并，需在实施时注明。

### 六、阻塞与风险

- **能力 A 尚未落地**：`pick_file`/`post_dialog_result` 仍在 INVENTORY 契约阶段
  （:1708/:1713），`open_file_dialog`/`save_file_dialog` 在 host/mod.rs **未注册**
  （INVENTORY:200/:205 标 P0*/P2）⇒ 现在接线只能得到「未注册的命令」toast。
  **建议顺序**：等 backend 把四条命令（两对话框 + 两传输）接完再动 QML，避免返工。
- rust-host 侧 pick_file 需 Qt 主线程弹模态 + requestId↔对话框映射（契约 :1745 已述），
  不在本会话范围。


---

## V1.3 A 批实施 · SQL 导入导出（2026-12-24，mock 驱动）

### 改动文件与出处

| 文件 | 改动 |
|---|---|
| SettingsPage.qml | 新增「SQL 导入导出」分组（说明行 + 双态左按钮 + 清除 + 导出按钮 + 四态状态卡片）；`_ieSelectedPath/_ieStatus/_ieMessage/_ieBackupId/_ieBusy` 五状态；`ieSelectFile()/ieImport()/ieExport()/clearIeSelection()/_ieDefaultName()/_ieFileName()/_onImportSuccess()` 与卡片文案 `_ieCardTitle()/_ieCardBody()`；页面级 `signal configImported(string reason)` |
| shell/AppShell.qml | 加同名 `signal configImported(string reason)` 并在 settingsPageComponent 内转发（子页→壳→根的中转跳板） |
| App.qml | 加根级 `signal configImported(string reason)` + 具名 `Connections configImportConn`（target = shellHost.shellItem）承接壳信号 |
| mock.js | 注册 `open_file_dialog` / `save_file_dialog{defaultName}` / `import_config_from_file{filePath}` / `export_config_to_file{filePath}` / `update_tray_menu`，含 `_ieDialogMode`（pick/cancel/reject）与 `_ieTransferMode`（success/partial/false/reject）两组场景开关 |

### 三处按指令做的决策（附理由）

1. **InfoBar 顾虑解除，未走退化路径**：先前记录「InfoBar 自动关闭计时与本需求冲突」
   ——复核 InfoBarCore.qml 后确认 `duration` 是可调属性（:20 默认
   `Enums.duration.notification`），而 `:72` 的自动关闭条件是
   `duration > 0 && visible && …` ⇒ **`duration: 0` 即常驻**。故直接用
   `Fluent.InfoBar`（severity 映射 success/warning/error/info），不改 PrismQML、
   不退化为「Toast + 一行 Label」。`closable` 在 importing 态置 false（该态无结束动作）。
2. **跨页刷新的最小等价做法**：上游 handleImportSuccess 靠 react-query invalidate
   providers。本外壳无查询缓存，取**壳级信号** `configImported("config-imported")`，
   经 SettingsPage → AppShell → App.qml 两跳中转（三者同属外壳会话归属）。
   **为何用信号而非直接调 providers 页方法**：① 两页在 AppShell 里是并列 Loader/槽位，
   互不可见、无 id 通路；② 不触碰他人页面即可被消费——ProvidersPage 已有
   `onCurrentAppChanged → refresh()`（:117）现成入口，将来接一行 Connections 即可
   （属该页归属方的改动）；③ 无消费者时空发无害，与本项目 notifyTrayRefresh /
   skillsMigrationApplied 同款模式，行为一致。**当前无消费者**，故"providers 下次显示时
   重拉"要等 providers 页会话接线才真正生效——如实记为未完成项。
3. **update_tray_menu 失败静默**：`.catch` 内只 `console.warn`，不 toast（指令要求）。
   该命令现已在 mock 注册；真实 backend 未注册期得到「未注册的命令」也只进 console。

### 与上游的两处有意差异（视觉/交互）

- **「已选文件」态图标**：上游 CheckCircle2；fluent 目录无裸 Checkmark/Check.svg →
  取语义最接近的既有件 `BoxCheckmark.svg`。
- **清除按钮**：上游是按钮右上角 XCircle 浮标（绝对定位）；PrismQML 无该定位惯例 →
  改为文件名同行的 `Dismiss.svg` + 「清除」文本按钮（key `common.clear` 已核实）。
- **importing 态无旋转图标**：PrismQML 按钮无内置 loading 旋转位 → 用文案「导入中...」
  表达（另有 LoadingIndicator 可后续替换，本轮不扩范围）。

### 验证

- qmllint（SettingsPage / AppShell / App.qml 及全量 QML）：**0 Error**，告警类别仍只有
  missing-property/unqualified/index，无新类别。
- node mock 冒烟 **45 项断言全过**，覆盖你点名的五态：
  ① 取消（open/save 均返回 null，页面静默分支）；② 成功（backupId 上卡片、success toast）；
  ③ partial-success（warning trim 后进卡片与 warning toast）；④ **success=false 不 reject**
  且空 message 回落 configCorrupted、有 message 时用之，**且不触发 onImportSuccess**；
  ⑤ reject（对话框与传输各自抛错→error 卡片带原文）。
  另测：导出取消静默 / 成功回显 filePath / success=false 拼 message / reject 文案；
  默认文件名 `cc-switch-export-YYYYMMDD_HHMMSS.sql` 格式；三命令必填参数校验；
  update_tray_menu 计数；18 条 mock 注册回归。
- **真实窗口渲染未验证**（无 cargo/宿主）。四条真实命令 host 侧未注册前，点击将得
  「未注册的命令」错误 toast（预期，非缺陷）。

### 验收条目 S20–S24

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S20 | 「SQL 导入导出」分组首见 | 说明行 + 「选择 SQL 文件」「导出 SQL 备份」两枚按钮；无状态卡片 | 分组 UI（说明 key settings.importExportHint）；上游 ImportExportSection.tsx:46-113 |
| S21 | 点「选择 SQL 文件」→ 对话框选 .sql | 按钮变「导入」+ 下方显示文件名 + 「清除」按钮出现 | `ieSelectFile()` :399（取消则静默不变）；上游 :50-66 |
| S22 | 点「清除」 | 回到未选态，状态归 idle | `clearIeSelection()` :391（上游 clearSelection :44-49） |
| S23 | 点「导入」 | importing 卡片→结果卡片：成功=绿（含备份ID、「数据已刷新」）；带 warning=橙（含 warning 原文 + importPartialHint）；失败=红（message 或 configCorrupted）；`success=false` 也走红色正常分支 | `ieImport()` :412；卡片文案 `_ieCardTitle()` :515 / `_ieCardBody()` :524 |
| S24 | 点「导出 SQL 备份」 | 保存对话框默认名 `cc-switch-export-<时间戳>.sql`；取消静默；成功 green toast「配置已导出到：\n<路径>」 | `ieExport()` :475、`_ieDefaultName()` :375（上游 useImportExport.ts:139-172） |


---

## 修正：SettingsGroup 双槽回归（2026-12-24，199 版 smoke exit=2）

### 根因（比"改名漏同步"更深一层，已核实）

V1.3 B/C 批给 SettingsGroup 加标题行动作槽时，把**唯一的** `default property alias`
从 `groupContent`（指向 `groupColumn.children`）**直接改名**为 `groupAction`
（指向 `actionSlot.children`），于是：

1. 外观分组既有的 `groupContent:` 用法失去目标 → `Cannot assign to non-existent
   property "groupContent"`（SettingsPage.qml:623）→ 整个 SettingsPage 类型
   unavailable → AppShell/App 连带不可用 → load_root 失败、route/tray-smoke
   exit=2（data 会话验收日志实测）。
2. **更隐蔽的第二后果**：其余 8 个分组的正文都是**不带属性名**的子项，靠 default
   槽落入正文。default 被改指 actionSlot 后，这些内容全部涌进标题行右侧的
   `RowLayout`（右对齐、单行）——即除报错那一处外，**其他分组在 199 版里也是坏的**，
   只是没报错所以未被发现。逐组统计（本轮复核）：只有外观分组与日志分组用了具名槽，
   窗口与终端/更新/路由/Skills 同步/备份/导入导出等 7 组全是裸子项。

### 上游语义判定（读 SettingsLayout.tsx:9-39，未猜）

上游 `SettingsBlock` **同时有两个独立入口**，不是二选一：
- `actions` prop → 标题行内、容器带 `ms-auto`（右对齐），:30-34；
- `children`（React 默认槽）→ 标题行**下方**整块，:37 `{children}`。

⇒ 正确修法是**保留两个槽**，而不是把 :623 改成 `groupAction:`（那样外观区会跑到
标题行右侧，与上游布局不符）。data 会话给的选项① 据此否决，取选项②。

### 改动（SettingsPage.qml:1039-1052，仅组件定义）

```qml
default property alias groupContent: groupColumn.children   // 正文槽（归还 default）
property alias groupAction: actionSlot.children             // 标题行动作槽
```

裸子项落正文（与上游 children 一致）、`groupAction:` 显式进标题行——两组各自回到
上游位置。**页面结构与视觉均恢复 V1.3 之前形态**：外观区在标题下、各分组正文正常，
「打开日志」按钮仍在标题行右侧（它的 `groupAction:` 写法不变）。

### 验证

- qmllint SettingsPage：**0 Error**、无 `non-existent property` 告警；全量 QML
  **0 Error**。`groupContent:` 用点仅 :623 一处（有目标）、`groupAction:` 仅 :721
  一处（有目标），两槽均有定义。
- **真实 route-smoke/tray-smoke 待 data 会话重打包后复跑**——本会话无 cargo/宿主，
  只能静态保证类型可用性与槽位存在性；exit=2 是否消除以其复跑为准。


---

## V1.3 E 批接入方案 · restart_app（2026-12-25，**只写方案不改码**）

### 一、上游哪些设置变更会重启（逐点读源码，附行号）

**结论先说**：上游 `restart_app` 在 settings 侧**只有一个触发条件**——
**CC Switch 自身配置目录（app config dir）发生变化**。其余设置项改动一律不重启。

判据链（三跳，均可复核）：
1. `hooks/useSettings.ts:630-631`：
   ```ts
   const appDirChanged = sanitizedAppDir !== (previousAppDir ?? undefined);
   setRequiresRestart(appDirChanged);
   ```
   ——**只有** appDir 变化会把 `requiresRestart` 置真；其余分支（providers/skills/
   sessions/qoder 等 dirChanged）只做 react-query invalidate，不置位。
2. `components/settings/SettingsPage.tsx:418-430 handleSave`：保存成功后
   `if (result.requiresRestart) { setShowRestartPrompt(true); return; }`——**先 return**，
   即弹提示期间不走 afterSave。
3. 同文件 `:744-773` 提示对话框：标题 `settings.restartRequired`、正文
   `settings.restartRequiredMessage`、两按钮「稍后重启」(`restartLater` →
   `handleRestartLater :433-436`：关提示 + afterSave)与「立即重启」(`restartNow` →
   `handleRestartNow :438-452`)。

另有**两处非 settings 页的重启入口**（不在本批范围，列出以免遗漏认知）：
- `AutoUpdatePrompt.tsx:62` 与 `AboutSection.tsx:185`：调
  `installUpdateAndRestart()`（另一个命令，INVENTORY:1797）；
- `contexts/UpdateContext.tsx:91`：`downloadAppUpdate()`。
它们与 `restart_app` 是**不同命令**，E 批只覆盖 `restart_app`。

### 二、重启前保存什么（上游三步，backend/src/commands/settings.rs:413-429）

```rust
pub async fn restart_app(app: AppHandle) -> Result<bool, String> {
    crate::save_window_state_before_exit(&app);        // ① 同步：落盘窗口状态
    spawn(async move {
        sleep(100ms).await;                            //   让命令先返回响应
        crate::cleanup_before_exit(&app).await;        // ② Live 配置恢复（关键）
        crate::restart_process(&app);                  // ③ checkpoint→移除托盘图标
    });                                                //   →销毁单实例锁→重启
    Ok(true)                                           //   （lib.rs:2603-2611）
}
```

- **①（lib.rs:2547-2560）**：`window_state_unreliable()` 判主窗口隐藏/最小化时
  **跳过保存**（macOS 会读到 1×1），否则存 SIZE 等 flags。**这正是你已知限制的来源**：
  我们 headless 下窗口状态由宿主 PrismQML 管、不经 window-state 插件，故"重启后窗口
  尺寸不保存"——本期裁决不做，见第四节。
- **②（lib.rs:2200 cleanup_before_exit）**：**必须在旧实例事件循环仍存活时做**——
  新实例切到新数据库后拿不到旧库里的 Live 备份，无法恢复被接管的 Live 配置
  （settings.rs:419-422 注释原文）。这一步是**语义必需**，不是可选优化。
- **③（lib.rs:2603-2611 restart_process）**：checkpoint → 移除托盘图标 → 销毁单实例锁
  → `tauri::process::restart`（macOS 走 LaunchServices 保前台）。

### 三、QML 调用形状（按 INVENTORY「V1.3 HostOps 能力扩展契约」:1732-1737）

```
契约（E 批字段）：pub restart_app: Option<Arc<dyn Fn() + Send + Sync>>
  · 未注入 ⇒ 命令返回「宿主不支持：restart_app」错误串，不 panic、不改返回值形状
  · **fire-and-forget**：Ok(()) 只表示"已提交重启"，不保证进程真的换了
    （上游同样先返 Ok(true) 再后台重启，settings.rs:428）
  · 同步签名即可（宿主内部自己异步收尾；契约表 :1751 行「同步返回即可」）
```

QML 侧只需一条命令，**无参数**：

```qml
Api.invoke("restart_app")     // → bool（Ok(true) 恒真，语义是"已提交"而非"已完成"）
```

**完整交互流程（照上游三段式）**：

| 阶段 | 动作 | 依据 |
|---|---|---|
| 前置 | 保存设置成功 **且** app config dir 实际变化 → 才弹提示 | useSettings.ts:630-631 |
| 提示 | ConfirmDialog：title `settings.restartRequired`、message `settings.restartRequiredMessage`、确认「立即重启」/ 取消「稍后重启」 | SettingsPage.tsx:744-773 |
| 稍后 | 关闭提示、走正常 afterSave（**不调命令**） | :433-436 |
| 立即 | `Api.invoke("restart_app")`；成功 → 提示已提交（进程可能立刻消失，UI 不必再更新）；失败 → toast `settings.restartFailed`；两种情况都走 afterSave | :438-452 |

i18n key 全部已在 zh_CN.json 核实存在：`settings.restartRequired`「需要重启应用」、
`settings.restartRequiredMessage`「修改 CC Switch 配置目录后需要重启应用才能生效，
是否立即重启？」、`settings.restartNow`「立即重启」、`settings.restartLater`「稍后重启」、
`settings.restartFailed`「应用重启失败，请手动关闭后重新打开。」
（另有 `settings.devModeRestartHint` 属开发模式分支，我们无 DEV 概念，不用。）

### 四、我们的前置条件缺口（**本批最大风险**）

上游的触发源是"改配置目录"，而**我们的设置页目前没有配置目录 UI**——
`get/set_app_config_dir_override` 在 INVENTORY:68/:88 标 P0 但 QML 未接，
`pick_directory` 依赖 HostOps 回调（:751）。因此：

1. **若无配置目录 UI，E 批在本页没有触发点**：`requiresRestart` 永远为假、提示框永不出现。
2. 建议顺序：**先接配置目录 UI（含 pick_directory）→ 再接 E 批提示**。反过来做会做出一个
   永不可见的对话框。
3. 若你要求先落 E 批骨架，可行形态是：把「保存后比对 appDir」的判定与提示框一并写好，
   但在无配置目录 UI 期间由**其他未来的 dir 变更入口**触发（例如将来接目录页时复用）。

### 五、已知限制（照你的裁决注明）

**重启后窗口尺寸不保存**：上游靠 window-state 插件在退出前落盘
（save_window_state_before_exit，lib.rs:2547-2560），我们的窗口尺寸/位置由宿主 PrismQML
管理、不经该插件 ⇒ 重启后回到默认尺寸。**本期裁决不做**，实施时应在方案/文档里保留此说明，
不假装等价。

另一处需宿主配合的点（非本会话可解）：步骤②的 `cleanup_before_exit` 在新实例读不到旧库
Live 备份时会有语义损失——headless 下这三步全在宿主侧（契约 :1734-1736 已述），
rust-host 实现 `restart_app` 时必须**在旧进程退出前**完成 Live 恢复，否则切换配置目录后
被接管的 Live 配置回不来。

### 六、验收条目建议（待实施后续编 S25+）

| # | 操作 | 预期 |
|---|---|---|
| S25 | 改配置目录后保存 | 弹「需要重启应用」提示；**取消**则不重启、设置已存 |
| S26 | 同上点「立即重启」 | toast 或直接进入重启；失败时 toast `restartFailed` 且不阻塞 afterSave |
| S27 | 改**非目录类**设置后保存 | **不弹**提示（对照上游 appDirChanged 唯一判据） |
| S28 | 重启后观察窗口 | 回到默认尺寸（已知限制，非缺陷） |


---

## V1.3 E 批前置实施 · 配置目录 UI + 重启提示（2026-12-25，mock 驱动）

按指挥官裁决的顺序做：**先接配置目录 UI（本节的 S25–S29），E 批的重启提示同批落地
（S30–S32）**——因为 E 批的触发点就是"改配置目录后保存"，两者拆开任一半都不可见。

### 一、命令注册状态（grep backend/src/host/mod.rs 核实，逐条列出）

| 命令 | 注册 | 位置 | 返回形状 |
|---|---|---|---|
| `get_app_config_dir_override` | ✅ 已注册 | host/mod.rs:809-811 `reg_sync!` | `string \| null`（null=未覆盖） |
| `set_app_config_dir_override { path }` | ✅ 已注册 | host/mod.rs:834-837；args.rs:329-331 `path: Option<String>` | `bool`；**null = 恢复默认，不是报错** |
| `pick_directory { title }` | ✅ 已注册 | host/mod.rs:1549-1557 `reg_sync!` | `{ path: string \| null }`（null=取消） |
| `save_settings` | ✅ 已注册 | — | bool |
| **`restart_app`** | ❌ **未注册** | grep `"restart_app"` 在 host/mod.rs **零命中** | 契约 INVENTORY:1732-1737（能力 E，未注入报「宿主不支持」） |

**两处上游与本后端的不同名/不同形（照本后端为准）**：
- `pick_directory` 参数键名是 **`title`**（host/mod.rs:1550-1553 读 `args["title"]`），
  而上游 `selectConfigDirectory` 传的是 `{ defaultPath }`（settings.ts:172-174）——
  照抄上游会传错键、后端拿到空标题。本页传 `title`。
- `pick_directory` 返回**包一层的对象** `{ path }`，上游 `invoke<string|null>` 直接拿字符串
  ——本页取 `.path` 并判 null。

### 二、UI 与交互（照上游，附行号）

上游区块：SettingsPage.tsx:565-603「存储位置」+ DirectorySettings.tsx:19-77 DirectoryInput。

| 元素 | 上游依据 | 本页实现 |
|---|---|---|
| 分组标题 | `settings.data.location`「存储位置」（:567） | SettingsGroup groupTitle |
| 「保存」按钮**仅脏时出现** | :568-580 `appConfigDirty ? <Button> : null` | `groupAction:` 槽 + `visible: control.appConfigDirty` |
| 文本输入 + placeholder | DirectoryInput :48-53、placeholder `browsePlaceholderApp` | AppTextField（`text` 双向 + onTextChanged 写回编辑值） |
| 说明文字 | SettingsRow help = `appConfigDirDescription` | 输入框下方 caption Label |
| 浏览按钮 | :54-63（FolderSearch 图标，aria browseDirectory） | AppButton + `FolderSearch.svg` |
| 重置按钮 | :65-74（Undo2 图标，aria resetDefault） | AppButton + **`ArrowUndo.svg`**（fluent 无裸 Undo.svg，取同义件） |
| 脏判定 | `appConfigDirty`（SettingsPage.tsx:506-508，trim 后比对初值） | `appConfigDirty` 属性同款 trim 比对 |
| 校验 | **只有一条**：`sanitizeDir` = trim 后非空否则 undefined（config/directoryApps.ts:199-203）——不做存在性检查 | `_sanitizeDir()` 等价 |
| 显示值回落 | DirectoryInput :30-33 `value ?? resolvedValue ?? ""` | 本页无 resolvedDirs 数据源 ⇒ 直接用覆盖值，空即空（差异记录） |
| 重置语义 | useDirectorySettings.ts:518-528 置 undefined，**不立即调命令** | `resetAppConfigDir()` 只清编辑值，等保存 |

**浏览按钮的容错**（你的指令）：`pick_directory` 失败（comdlg32 崩溃期「宿主不支持」或未注册）
只 toast、不影响手输路径；取消（`{path:null}`）**静默**。

### 三、重启提示（E 批本体）

`set_app_config_dir_override` 成功后比对基线：**变化才弹** ConfirmDialog
（title/message/两按钮文案五 key 全在上游核对过且存在于 zh_CN.json）。
「稍后」= 关提示（设置已存，无动作）；「立即」= `Api.invoke("restart_app")`，
失败 toast `settings.restartFailed` + 错误串。**fire-and-forget**：成功只表示"已提交"，
故成功后不做任何后续 UI 更新（对齐上游 handleRestartNow :438-452 的 finally afterSave）。

### 四、已知限制（照裁决保留，勿假装等价）

1. **重启后窗口尺寸不保存**：上游靠 window-state 插件退出前落盘
   （lib.rs:2547-2560），我们窗口状态由宿主 PrismQML 管 ⇒ 回到默认尺寸。本期不做。
2. `cleanup_before_exit` 时序：headless 下三步收尾全在宿主侧，rust-host 实现
   `restart_app` 时须在旧进程退出前完成 Live 恢复，否则切换目录后被接管的 Live 配置回不来。
3. `restart_app` 当前未注册 ⇒ 点「立即重启」会得「未注册的命令」toast（预期）。
4. 无 resolvedDirs 数据源 ⇒ 未覆盖时输入框为空而非显示解析后的默认路径（上游会显示）。

### 五、验证

- qmllint SettingsPage：**0 Error**、无新告警类别（missing-property/unqualified/index
  三类既有形态）；**全量 QML 0 Error**。
- node mock 冒烟 **39 项断言全过**，覆盖你指定的五态：
  ① 未改目录 → 不发命令、不弹提示（含"仅空白差异视为未改"）；
  ② 改目录 → 先 set 成功再弹提示、入参正确、脏标志清除；
  ③ 稍后 → 零 restart 调用；④ 立即成功 → 无 toast、计数 +1；
  ⑤ 立即失败 → error toast 带「宿主不支持」原文。
  另测：清空输入传 **null**（恢复默认）、浏览取消静默/成功填值/失败只 toast 且不动编辑值、
  重置不立即调命令、set 失败不改基线不弹提示、三条参数校验（缺键抛错、非字符串非 null 抛错、
  显式 null 通过）、22 条 mock 注册回归。
- **真实窗口渲染未验证**（无 cargo/宿主）。`restart_app` 与 `pick_directory` 的真实行为
  （后者受 comdlg32 崩溃影响）待宿主就绪后验。

### 六、验收条目 S25–S32

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S25 | 打开设置页 | 「存储位置」分组显示当前配置目录（或空）+ 说明文字；**无**「保存」按钮（未脏） | `loadAppConfigDir()` :581；上游 SettingsPage.tsx:565-603 |
| S26 | 手工改路径（未保存） | 标题行右侧出现「保存」按钮 | `appConfigDirty` :620；上游 :568-580 |
| S27 | 点「浏览目录」→ 选目录 | 输入框填入所选路径；**仍无命令发出**（等保存）；取消则什么都不变 | `browseAppConfigDir()` :595（后端未就绪时只 toast） |
| S28 | 点「恢复默认目录」 | 输入框清空；「保存」按钮仍在（相对初值为脏）；不立即发命令 | `resetAppConfigDir()` :616；上游 useDirectorySettings.ts:518-528 |
| S29 | 点「保存」（路径有变） | toast「设置已保存」并**弹出「需要重启应用」**；清空后保存则传 null（恢复默认） | `saveAppConfigDir()` :624 |
| S30 | 提示框点「稍后重启」 | 关闭提示，**不调 restart_app**，设置保持已存 | `deferRestart()`；上游 :433-436 |
| S31 | 提示框点「立即重启」 | 调 `restart_app`；成功即进入重启（UI 不再更新）；宿主未就绪时 toast「应用重启失败…」+ 原因 | `restartNow()` :652；上游 :438-452 |
| S32 | 只改**非目录类**设置后保存 | **不弹**重启提示（对照上游 appDirChanged 唯一判据） | `save()` :665 与 `saveAppConfigDir()` :624 互不触发 |

**注**：原 E 批方案第六节的建议表（S25–S28 草案）已被本节取代，编号从 S25 起连续。


---

## db 备份族 + set_global_proxy_url 接入（2026-12-25，mock 驱动）

### 一、命令注册状态（grep backend/src/host/mod.rs 逐条核实）

| 命令 | 状态 | 位置 / 参数 |
|---|---|---|
| `list_db_backups` | ✅ | :1057，无参 → `BackupEntry[]` |
| `create_db_backup` | ✅ | :1261，无参 → string（新文件名） |
| `rename_db_backup` | ✅ | :1230；args.rs:704-707 `{ oldFilename, newName }` → string |
| `delete_db_backup` | ✅ | :1234；args.rs:712-714 `{ filename }` → void |
| **`restore_db_backup`** | ❌ **未注册** | 实现存在但只在 commands/import_export.rs:169 ⇒ **按指令不接恢复按钮** |
| `set_global_proxy_url` | ✅ | :1065-1068；args.rs:513-515 `{ url: String }` → bool |
| `get_global_proxy_url` | ❌ 未注册 | grep 零命中 ⇒ 首屏无法回填已存值 |
| `scan_local_proxies` / `test_proxy_connection` | ❌ 未注册 | ⇒ 上游的扫描/测试两按钮本轮不做 |

数据结构：`BackupEntry`（database/backup.rs:167-173 serde camelCase，与上游
settings.ts:629-633 同形）＝ `{ filename, sizeBytes, createdAt(ISO 8601 字符串) }`。
**空值语义关键差异**：`set_global_proxy_url` 的空值是**空串**表示直连，不是 null
（上游 lib/api/globalProxy.ts:38-41 注释原文「空字符串表示清除代理（直连）」）。

### 二、db 备份族实现（照上游 BackupListSection.tsx）

| 元素 | 上游依据 | 本页实现 |
|---|---|---|
| 分组标题 + 「立即备份」按钮 | :326-362（disabled=isCreating‖isRestoring） | SettingsGroup groupTitle + `groupAction:` 槽按钮（`_dbCreating ‖ _dbBusyId!==""` 时禁用，文案转 creating） |
| 说明文字 | `backupManager.description` | 输入区上方 caption |
| 空态 | :367-371 `backupManager.empty` | Components.EmptyState |
| 行内容 | :422-428：`getDisplayName(filename)` + formatBackupDate · formatBytes | 同款：`displayNameOf()` 复刻 :55-66 的正则解析（`db_backup_YYYYMMDD_HHMMSS[_N].db` → `YYYY-MM-DD HH:MM:SS`，否则去 `.db` 后缀）；日期用 ISO 字符串 new Date + Qt.formatDateTime（**不是** Unix 秒）；字节复用既有 `_formatBytes` |
| 重命名 | :126-136 行内编辑 + :157-174 handleConfirmRename（空值 trim 后 return 不发命令；成功 renameSuccess／失败 renameFailed） | `_renamingFile/_renameValue` + AppTextField 行内编辑（onAccepted 提交）+ `confirmRenameDbBackup()` 同款判定 |
| 删除 | deleteFilename 确认态；文案 deleteConfirmTitle/Message | `requestDeleteDbBackup()` → ConfirmDialog（error level）→ `doDeleteDbBackup()`；成功/失败 toast deleteSuccess/deleteFailed |
| 写操作后的刷新 | useBackupManager.ts:18-21 `refreshAll` = refetch 本列表 **+ invalidate BACKUP_LOCATIONS** | 两处都重拉：`loadDbBackups()` + `loadBackupLocations()`（上游注释原意即"数据库备份增删也改变『其他备份』总览里数据库那一行"） |
| **恢复** | :432-470 三按钮之一 | **不做**——`restore_db_backup` 未注册（照你指令报而不接） |

复用既有「其他备份」的行组件形态（Rectangle + 分隔线 + 透明底）与 ConfirmDialog，风格一致。

### 三、set_global_proxy_url 实现（照上游 GlobalProxySettings.tsx:152-215）

「路由」分组内新增：`settings.globalProxy.label` 标签的等宽 URL 输入框（placeholder 照上游
硬编码原文 `http://127.0.0.1:7890 / socks5://127.0.0.1:1080`，:159）+ hint 说明段
（`globalProxy.hint`「…留空表示直连。」）+ 「保存」（脏时可用）与「清除」两按钮。

- **校验**：上游无格式校验，只有 trim 后判空（mergeAuth :48）⇒ 同款 trim；**空串照发**
  ＝清除代理，不发 null。
- **保存**：成功 toast `globalProxy.saved`、清 dirty；失败 toast `globalProxy.saveFailed`
  （{{error}} 插值）——对齐 useGlobalProxy.ts:37-52。**不发确认框**（上游无）。
- **清除**：只清编辑值置脏，不立即发命令（handleClear :129-134 同款）。
- 上游另有用户名/密码/扫描/测试四项：**用户名密码**属 mergeAuth 拼装细节且本页未拆三框
  （单框直填完整 URL，含 user:pass@ 形式后端可解），**扫描/测试**两命令未注册 ⇒ 均不做。

### 四、两处已知差异（记档）

1. `get_global_proxy_url` 未注册 ⇒ 首屏读取必失败，输入框从空开始（页面走 warning toast
   容错不阻断）。上游有该查询故能回填。**backend 补注册后无需改 QML**。
2. 恢复按钮缺席（`restore_db_backup` 未注册）。注册后按上游 :432-470 补即可
   （返回 `{backupId, warning}`，warning 非空走 warning toast 而非 success）。

### 五、验证

- qmllint SettingsPage：**0 Error**，类别仍只有 missing-property/unqualified/index
  （修掉一处自己引入的 `layout-positioning`：ColumnLayout 托管项误用 width，改
  `Layout.fillWidth`）；**全量 QML 0 Error**。过程中另修一处 `duplicate id`
  （两个 Repeater delegate 各自声明 `id: rowCol`，QML id 作用域是组件级）→ 改名 dbRowCol。
- node mock 冒烟 **54 项断言全过**，覆盖：list 形状/ISO createdAt/返回副本；
  displayNameOf 四例（时间戳、_N 后缀变体、非匹配名、空值）；formatBytes 两例；
  create 返回新文件名且列表增一；rename 成功且改表 + 三条参数校验 + 页面侧空值不发命令；
  delete 移除条目 + 缺参抛错 + reject 路径；**代理空串＝直连语义**、trim、null 拒收、
  get 未注册形态；27 条 mock 注册回归。
- **真实窗口渲染未验证**（无 cargo/宿主）。

### 六、验收条目 S33–S39

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S33 | 打开设置页 | 「数据库备份」分组显示现有备份行（人类可读时间 · 大小）或空态「暂无备份」 | `loadDbBackups()` :689；上游 BackupListSection.tsx:326-371 |
| S34 | 点「立即备份」 | toast「备份创建成功」，新行出现，「其他备份」总览同步刷新 | `createDbBackup()` :701；useBackupManager.ts:18-27 |
| S35 | 点行尾铅笔图标 → 改成新名回车 | toast「备份重命名成功」；空名提交**不发命令** | `startRenameDbBackup()` :718 / `confirmRenameDbBackup()` :727；上游 :157-174 |
| S36 | 点行尾删除图标 | 弹「确认删除备份」；确认后行消失 + toast「备份已删除」；取消则不变 | `doDeleteDbBackup()` :751 |
| S37 | 「路由」分组改代理地址后保存 | toast「代理设置已保存」；**清空后保存 = 设为直连**（不是报错） | `saveGlobalProxyUrl()` :849；上游 globalProxy.ts:38-41 |
| S38 | 点「清除」 | 输入框清空且「保存」变为可用；**不立即发命令** | `clearGlobalProxyUrl()` :869；上游 :129-134 |
| S39 | 观察「全局代理」首屏 | 输入框为空并出 warning toast（`get_global_proxy_url` 未注册所致，非缺陷） | `loadGlobalProxyUrl()` :832 |

**注意**：本轮**没有**恢复按钮与代理扫描/测试按钮（对应命令未注册，见第一节）。


---

## pick_directory 契约同步 + 四命令接入（2026-12-25 第二批）

### 一、pick_directory 形状同步（指令第 1 项，已完成）

backend 已按上游改形（读 host/mod.rs 现码核实：入参读 `args["defaultPath"]`、
返回值直接 `json_result((ops.pick_directory)(default_path))` ⇒ **裸 string|null**）。
QML 侧同步两处：

- `browseAppConfigDir()`（SettingsPage.qml:593）改传 `{ defaultPath: <当前编辑值或空串> }`，
  返回值直接当字符串用，不再读 `r.path`；
- 头注契约描述同步。mock 的 pick_directory 本体同改（返回裸值/取消返 null）。

### 二、四命令接入（指令第 2 项）

**注册状态复核**：本轮开工时 `grep -c "\"<cmd>\"" backend/src/host/mod.rs` 对
restore_db_backup / get_global_proxy_url / scan_local_proxies / test_proxy_connection
**四条仍为 0**（backend 本批在接，尚未落盘）。故按"契约照上游实现 + mock 驱动"接线，
真实调用在注册完成前会得「未注册的命令」toast——预期行为。

| 功能 | QML 入口 | 契约（读 upstream/backend 源码） |
|---|---|---|
| **恢复备份**（覆盖性） | `requestRestoreDbBackup()` :786 → 确认框 `dbBackupRestoreConfirm` :1828 → `doRestoreDbBackup()` :791 | `{filename}` → `{backupId, warning}`（import_export.rs json!{"backupId","warning"}）。上游 handleRestore（BackupListSection.tsx:98-126）：**有 warning 走 warning 级而非 success**（:107-108），描述里带 `安全备份ID: xxx` 与 warning 原文；失败 toast restoreFailed。恢复成功后三处重拉（loadDbBackups + loadBackupLocations + load()——设置本体也被覆盖，对齐上游 useBackupManager:30-36 invalidate 全部） |
| **代理首屏回填** | `loadGlobalProxyUrl()` :886 | `get_global_proxy_url` → `string|null`（global_proxy.rs:27-…）。返回值可能含 `user:pass@` ⇒ 用 splitProxyUrl 拆三字段回填（上游 extractAuth :22-39 语义） |
| **扫描本地代理** | `scanLocalProxies()` :982 + 结果 Flow 列表（上游 :263-274 每项一枚可点按钮）→ `selectDetectedProxy()` :1007 | `DetectedProxy={url,proxyType,port}`（global_proxy.rs:203-210 camelCase）。扫到 0 个不报错（上游无此分支）；失败 toast `scanFailed {{error}}` |
| **测试连接** | `testProxyConnection()` :1026，按钮带进行中态（`_proxyTesting` → 文案转 common.loading + 禁用，上游 isPending :191-193 的等价表达） | `test_proxy_url {url}` → `{success,latencyMs,error?}`（ProxyTestResult global_proxy.rs:111-120）。**超时是 success=false 的结果而非 reject**（上游 useTestProxy:64-74 分两条文案路径）；命令名按 backend 实现的 `test_proxy_url`（global_proxy.rs:127）——若最终注册键名为 `test_proxy_connection` 只需改函数内一行 |

**三字段拆分补全**：上一轮只做了单框，本轮补用户名/密码两框（上游 :220-256）——因为
扫描结果的 handleSelect 要按三字段回填（:120-127），单框无法表达。新增
`splitProxyUrl`/`joinProxyUrl` 复刻上游 extractAuth/mergeAuth（:22-70）语义。
保存走合并后的完整 URL（`saveGlobalProxyFull()` :951），脏判定扩为三字段任一变化
（`proxyAuthDirty`）。

### 三、四处有意差异（记档，勿当缺陷）

1. **extractAuth/mergeAuth 用正则而非 URL 对象**：QML 无 JS `URL` API 的 setter 自动
   percent-encoding 行为 ⇒ mergeAuth 手动 `encodeURIComponent`（对应上游 catch 分支写法）；
   extractAuth **不做百分号解码**。后端收整串、上游也是把 mergeAuth 结果原样下发，故
   往返一致；仅"用户输入含 % 的字面字符"这一极端情形下表现不同。
2. **密码框无眼睛切换显隐**：上游有 showPassword state（:236-252），PrismQML 的
   password 模式无该开关 ⇒ 不做。
3. **按钮样式 `style_borderless`**：上游 variant="secondary"（浅底次要按钮）在本库
   `button.style_*` 合法集里**没有 secondary**（grep PrismEnums 得 borderless/default/
   filled/fixed/gradient/hyperlink/icon/orbit/pulse/ring/skeleton/text/transparent）⇒
   取最接近的 borderless。首轮误用不存在的 `style_secondary`，已改并在代码注明。
4. **测试命令名待确认**：`test_proxy_url`（照 backend 函数名）vs `test_proxy_connection`
   （指令提到的名字）。注册落盘后以实际 reg! 键名为准，改动是一行。

### 四、验证

- qmllint SettingsPage：**0 Error**，类别仍只有 missing-property/unqualified/index；
  **全量 QML 0 Error**。
- node mock 冒烟 **63 项断言全过**：pick_directory 新形状三态（返回裸串/取消返 null/
  reject 抛错）+ defaultPath 入参记录；restore 返回结构 + 缺参抛错 + reject；
  get 回填与失败容错；splitProxyUrl/joinProxyUrl 七例（含空基址=清除代理、无用户名原样
  返回、round-trip）；scan 数组形状与点选回填三字段、越界安全、失败抛错；
  test **三种结局各自分支**（成功带 latency、**超时是结果非 reject**、reject 走 onError）
  + 缺 url 抛错 + 空 URL 不发测试；set 空串仍=直连；31 条 mock 注册回归。
- **过程缺陷如实报**：首轮 5 项 FAIL 是我**测试脚本自身**的问题——多次 `new Function`
  各得一份模块变量副本，而 registerMock 把后建的 handler 覆盖进同一 registry，导致
  "开关"与"handler"分家；改为单闭包暴露全部开关后 63/63 过。**mock.js 与 QML 未因此改动。**
- **真实窗口渲染未验证**（无 cargo/宿主）。四条命令注册落盘前的点击将得预期 toast。

### 五、验收条目 S40–S46

| # | 操作 | 预期 | 出处 |
|---|---|---|---|
| S40 | 配置目录点「浏览」→ 选目录 | 输入框填入所选路径；**取消则静默不变**；后端不可用时只 toast | `browseAppConfigDir()` :593（新契约 `{defaultPath}`） |
| S41 | db 备份行点「恢复」 | 弹「确认恢复备份」（message 说明覆盖当前库+自动建安全备份）；确认后成功 toast 带安全备份 ID；有 warning 时呈**橙色**而非绿色 | `requestRestoreDbBackup()` :786 / 确认框 :1828 / `doRestoreDbBackup()` :791 |
| S42 | 恢复进行中再点其他行按钮 | `_dbBusyId` 期间行按钮禁用、恢复按钮文案转「恢复中...」 | `_dbRestoring` :684 + 按钮 enabled 绑定 |
| S43 | 「全局代理」首屏 | 三个输入框回填已存值（含 user:pass@ 拆分）；命令不可用时留空 + warning toast | `loadGlobalProxyUrl()` :886 |
| S44 | 点「扫描本地代理」 | 按钮转加载态；结果以下方可点按钮列表出现；点一项 → 三字段回填并清空列表；扫到 0 个不报错 | `scanLocalProxies()` :982 / `selectDetectedProxy()` :1007 |
| S45 | 填代理后点「测试连接」 | 按钮转加载态；成功 toast「连接成功！延迟 Nms」；**失败/超时**呈红色 toast 带原因 | `testProxyConnection()` :1026 |
| S46 | 改任一代理字段后保存 | 保存可用（三字段脏判定）；toast「代理设置已保存」；「清除」清三框但不发命令 | `saveGlobalProxyFull()` :951 / `proxyAuthDirty` / `clearGlobalProxyUrl()` |
## data 规划 A 类 settings 批：逐条核对与接线（2026-12-25 第三批）

### 一、口径说明

指挥官派单为「data 规划 A 类里 settings 共 **17 条**」。仓库内现存文档只有
docs/UI_COVERAGE.md:169 的 **settings（10）** 清单，未找到 17 条版本的落盘文件
（全项目 *.md 检索 "settings（1[0-9]）" 零命中）。处置：**以 10 条清单为核对主体**，
另把同属 settings 域、常被一并点名的 7 条（restore_codex_unified_history、
get/set_codex_session_compression、set_auto_launch、get_app_config_dir_override、
set_app_config_dir_override、pick_directory、restart_app）列入总表核对，凑足逐条盘点。
若指挥官手中另有 17 条清单文件，请指明路径，我按该表复核一遍。

### 二、逐条核对总表（注册状态 grep backend/src/host/mod.rs，2026-12-25 03:5x 实测）

| # | 命令 | 注册 | 此前是否已接 | 本批动作 |
|---|---|---|---|---|
| 1 | get_app_mode | ✅ mod.rs:858 | ❌ 未接 | **本批接**（路由分组「正在使用路由的应用」） |
| 2 | get_config_dir | ✅ :1655（另有别名 :481） | ❌ 未接 | **本批接**（存储位置分组逐应用目录展示行） |
| 3 | get_optimizer_config | ✅ :960 | ❌ 未接 | **本批接**（Bedrock 请求优化器面板） |
| 4 | set_optimizer_config | ✅ **mod.rs:1010**（第二十二批注册；实现在 commands/settings.rs:799） | ❌ | ✅ 已接：QML+mock 早按上游契约写好（`{ config: <完整对象> }`），注册即通、QML 一行未改 |
| 5 | get_rectifier_config | ✅ :957 | ❌ 未接 | **本批接**（整流器面板） |
| 6 | set_rectifier_config | ✅ **mod.rs:1003**（第二十二批注册；实现在 settings.rs:783） | ❌ | ✅ 已接：同上，注册即通 |
| 7 | get_privacy_filter_config | ✅ :963 | ❌ 未接 | **本批接**（隐私过滤面板，独立分组） |
| 8 | set_privacy_filter_config | ✅ **mod.rs:1017**（第二十二批注册；实现在 settings.rs:815） | ❌ | ✅ 已接：同上，注册即通 |
| 9 | get_codex_sessions_disk_usage | ✅ :893 | ❌ 未接 | **本批接**（压缩开关 description 占用行） |
| 10 | has_codex_unify_history_backup | ✅ :890 | ❌ 未接 | **本批接**（关闭统一历史确认框前置探测） |
| 11 | apply_claude_onboarding_skip | ✅ :1576 | ❌ 未接 | **本批接**（save 伴随，值变化才发） |
| 12 | clear_claude_onboarding_skip | ✅ :1581 | ❌ 未接 | **本批接**（同上） |
| 13 | apply_claude_plugin_config | ✅ :1565 | ❌ 未接 | **本批接**（save 伴随；开路径先查 current→all 判 category） |
| 14 | restore_codex_unified_history | ✅ | ✅ V1.2 已接（restoreUnifiedHistory :159 四分支） | 无改动 |
| 15 | get/set_codex_session_compression | ✅ :872/:876 | ✅ 2026-12-24 已接 | 无改动（仅加 description 占用行） |
| 16 | set_auto_launch | ✅ | ✅ 2026-12-24 已接（save 伴随） | 无改动 |
| 17 | get_app_config_dir_override · set_app_config_dir_override · pick_directory · restart_app | ✅ | ✅ V1.3 E 批前置已接 | 无改动 |

> **2026-12-25 更正**：上面三条 `set_*_config` 原记为「host/mod.rs 零命中」，那是
> **旧口径**。指挥官转达 backend 核实结果并复核确认：三者分别在**第二十二批**注册于
> `host/mod.rs:1003`（set_rectifier_config）/ `:1010`（set_optimizer_config）/
> `:1017`（set_privacy_filter_config）。实现在 commands/settings.rs:783/799/815
> （`config: RectifierConfig|OptimizerConfig|PrivacyFilterConfig` 整对象入参、返回 bool）。
> QML 侧 `savePanelConfig()` 早已按 `{ config: <完整对象> }` 形状调用 ⇒ **注册落地即通，
> QML 一行未改**，本行保留作为「契约先行」的记录。

**sync_current_providers_live（2026-12-25 接通）**：该命令注册于
`host/mod.rs:900` → `commands::sync_current_providers_live_headless`
（commands/import_export.rs），无参。此前 README 与 STATUS 记的「后端未注册」同为旧口径。

上游有**两个**调用点，本端逐条对齐（SettingsPage.qml）：
1. **插件开关路径** —— `useSettings.ts:194-224 syncClaudePluginIfChanged`：
   `apply_claude_plugin_config` 之后无条件 `await syncCurrentProvidersLiveSafe()`，
   失败则 console.warn ＋ toast(`notifications.syncClaudePluginFailed`)。
   本端＝`syncClaudePluginCompanion()` 在两条分支（开／关）的
   `apply_claude_plugin_config` 成功后各调一次 `syncLiveAfterChange(true)`，
   并返回「本次是否已做过同步」供下游去重（对应上游 `pluginSynced`）。
2. **目录覆盖变更路径** —— `useSettings.ts:534-551`：save 成功后，若插件同步
   **没做过**且任一 `syncsLive` 应用的目录字段发生变化，再同步一次；失败只
   console.warn、**不 toast**。本端＝`syncLiveAfterDirectoryChange(prevDirs, pluginSynced)`
   由 `save()` 在伴随命令段调用，`prevDirs` 是改值前捕获的目录字段快照
   （上游 `sanitizeDirectoryFields(data)` 的等价物）。

`syncsLive=true` 的应用集取自 `config/directoryApps.ts:11-…`，逐项核对为
claude / claude-desktop / codex / gemini / grokbuild / opencode / openclaw /
hermes / agy / zcode（共 10 个）；pi / mcode / kimi / dsh / omp / copilot /
workbuddy / codebuddy / qoder 为 false，不参与。落点为
`SettingsPage.qml` 的 `_liveSyncFields`。

共用函数 `syncLiveAfterChange(toastOnError)` 与上游
`syncCurrentProvidersLiveSafe`（postChangeSync.ts:7-19，吞异常返 `{ok,error}`）同构：
无参调用、成功静默、失败 warn，差别仅在是否附加 toast。
另记：`sync_current_providers_live`（plugin 开路径的尾随同步，上游 useSettings.ts:211）
亦未注册 ⇒ 本批跳过该步并在此记档。

### 三、UI 与交互（照上游，附行号）

- **Claude Code 分组**（上游 AppConfigSection.tsx:151-179 的 app==="claude" 块）：
  「应用到 Claude Code 插件」+「跳过 Claude Code 初次安装确认」两开关。
  图标取 AppsSettings.svg / BoxCheckmark.svg——fluent 目录 ls 核实**无 Plug.svg、无
  Checkbox.svg**，属有意替代（README 一贯做法）。
- **伴随命令时序**（上游 useSettings.ts:342-368 autoSave / :485-506 manualSave）：
  save 成功后才发；onboarding 变化 → apply/clear（失败 toast `notifications.skipClaudeOnboardingFailed`
  / `clearClaudeOnboardingSkipFailed`，**不回滚**已存设置）；plugin 变化 →
  syncClaudePluginIfChanged（:200-209）：开=先 `get_current_provider{app:"claude"}`
  取 id、再 `get_providers{app:"claude"}` 判 category、传 `{official:isOfficial}`；
  关=恒 `{official:true}`。**本页差异**：上游是逐开关即时 auto-save，本页无逐开关
  机制 ⇒ 两开关走全局「保存」按钮，语义等价但需点保存（记档）。
- **整流器 / 优化器面板**（RectifierConfigPanel.tsx:11-206）：总开关 + requestGroup
  四子开关 + 优化器三分开关；**改即存**（handleChange :39-50 乐观写本地、失败回滚
  +toast）；子开关 disabled 依赖链照抄——四子开关各依赖 enabled，mediaHeuristic
  额外依赖 requestMediaFallback（:120-140 双 disabled）。**有意差异**：上游 loading
  期整卡 `return null`（:62），本页用 `visible: _rectifier !== null` 逐控件隐藏。
- **隐私过滤面板**（PrivacyFilterConfigPanel.tsx:8-59）：同改即存；filterToolResults
  disabled={!enabled}。挂载点 SettingsPage.tsx:665 为独立 SettingsBlock ⇒ 本页做成
  独立分组。
- **正在使用路由的应用**（RoutingSection.tsx:124-149 usingApps + :390-410 usingApps 块）：
  六应用清单照 appSpecs.ts:380-383（localProxy 全部 ∪ routeMode-only）＝claude/
  codex/gemini/grokbuild/agy/claude-desktop；非 direct 者成行，行内
  `mode.names.<mode>` + routeDetail/stackDetail {{name}}，name 查不到显示 "—"
  （:143-148）。空态文案 routingSettings.noApps。行形态复用本页既有「浅底信息行」
  （cardColor + radius.small），与 db 备份分组一致。
- **Codex 统一历史开关**（CodexAuthSettings.tsx:142-160、确认框 :180-208）：开→
  confirm.unifyCodexHistory.*（勾选 migrateExisting 默认勾上）；关→先探测
  has_codex_unify_history_backup（:71-81，catch(()=>false)）再弹关闭确认框，
  showRestoreOption = hasBackup || 曾勾迁入（:96-98），确认后先 save(unify=false)
  **保存失败绝不还原**（:105-107 注释），成功且勾选保留才调 restore。
  **PrismQML ConfirmDialog 无 checkbox 属性**（实装文件核实仅 title/message/
  confirmText/cancelText/level/countdown）⇒ 勾选项用确认按钮表达，取舍记档于下节。
- **磁盘占用行**（CodexAuthSettings.tsx:43-51 + :166-170）：读失败 catch(()=>null)
  静默；非 null 时才把 `settings.codexSessionCompressionUsage` {{size}} 追加进
  description（formatBytes 复用本页 _formatBytes 1024 进制阶梯）。
- **逐应用配置目录展示行**：上游消费点是 DirectoryInput.resolvedValue
  （DirectorySettings.tsx:11-33 displayValue = value ?? resolvedValue）⇒ 本页做
  **只读**行：应用名 + 生效路径（覆盖值优先、否则默认目录），`directoryDisplay()`
  同语义。**形状差记档**：host 注册版 get_config_dir 是**无参回调返回 {path}**
  （mod.rs:1655-1658 HostOps.config_dir），上游是 `{app}` → 裸 string
  （settings.ts:126-131）⇒ QML 统一读 `r.path ?? r` 兼容两形，真实后端与 mock 都吃得住。

### 四、有意差异（勿当缺陷）

1. **两 Claude 开关随全局保存**而非上游的逐开关 auto-save（本页无 auto-save 机制）。
2. **统一历史两确认框无勾选框**：PrismQML ConfirmDialog 无 checkbox 属性。开启框
   主按钮＝带迁入（等价上游 checkboxDefaultChecked=true）；「开启但不迁入」没有
   第三出口——用户可事后在关闭框选还原达到同等效果。关闭框主按钮＝按
   showRestoreOption 决定是否连带还原，不还原走「取消」。
3. **面板 loading 期用 visible 隐藏**而非上游的整卡 return null。
4. **逐应用目录行为只读展示行**，不是 19 个可编辑输入框+浏览/重置（那是
   useDirectorySettings 全量形态，涉及 per-app 字段 claudeConfigDir 等的脏判定与
   批量保存，超出本批）。
5. **get_config_dir 入参在真实后端下被忽略**（host 版无参）：19 次调用都会得到同一
   HostOps.config_dir 路径；mock 侧按 app 给不同值以便验收。注册若改为上游形状
   （per-app），QML 无需改动。
6. **plugin 开路径缺 syncCurrentProvidersLiveSafe 尾步**（命令未注册），故切换
   provider 后 live 配置不会因该开关变化被同步一次——记档待 backend 注册。

### 五、验证

- qmllint 全量 QML：**0 Error**；SettingsPage 单文件 159 Warning，类别仍只有既有
  两类（missing-property / unqualified），**无新类别**。
- node 冒烟 `tests/smoke/smoke-settings-abatch.mjs`：**40/40 过**（单闭包模式，沿用
  上一轮教训）。覆盖：三面板 get 默认值对 types.rs、set 整对象写入、reject 态
  ⇒QML 回滚分支可达、get_app_mode 六态含未列应用回落与缺键抛错、get_config_dir
  host {path} 形状与覆盖值优先、claude-desktop 特例目录、onboarding on/off 序列、
  plugin 关路径恒 official:true / 开路径按 category 传参、缺 official 抛错、
  磁盘占用 number 与 reject、备份探测双态、save_settings 保留四个新键。
  首轮 1 FAIL（claude-desktop 子目录映射）系 **mock fixture 漏配**，已补
  `.config/Claude-3p/configLibrary`（照 directoryApps.ts:26-31）后全过。
- 回归：`node tests/smoke/smoke-content-search.mjs` EXIT=0；
  `node tools/check-ui-coverage.mjs` EXIT=0，统计 页面 33 / QML 去重 **152** /
  backend 注册 225 / 上游 382；未三对齐 4 项中新增 3 项即本节三条 set_*_config
  （tag MOCK-ONLY，预期——QML/mock 已接、backend 未注册）。

### 六、验收条目 S47–S60

| # | 前置条件 | 操作 | 预期结果 | 出处 |
|---|---|---|---|---|
| S47 | — | 打开设置页，看「Claude Code」分组 | 两开关存在且反映当前值；改后点全局「保存」才生效 | AppConfigSection.tsx:151-179；分组 :1497 起，开关 id :1503/:1511，载荷组装 save() :1393-1396 |
| S48 | 两开关其一被改动 | 点「保存」 | 保存成功后才发对应伴随命令：onboarding 开→apply、关→clear；失败只 toast 且已存设置**不回滚** | `syncClaudeOnboardingCompanion()` :204，由 save() 成功回调调用 |
| S49 | 「应用到 Claude Code 插件」由关变开 | 点「保存」 | 依次发 get_current_provider{app:"claude"} → get_providers{app:"claude"} → apply_claude_plugin_config{official:<当前供应商是否 official>}；当前供应商为 custom 时传 **false** | `syncClaudePluginCompanion()` :217（useSettings.ts:200-209 同构） |
| S50 | 路由分组可见 | 打开设置页 | 「正在使用路由的应用」列出所有非直连应用；全部直连时显示 noApps 空态；命令失败的应用静默缺席（不影响其余） | `loadAppModes()` :355 / `_usingRouteApps` :389（RoutingSection.tsx:124-149） |
| S51 | 整流器/优化器/隐私过滤首屏加载完成 | 拨动任一总开关 | 立即写盘无保存按钮；子开关随总开关联动禁用（mediaHeuristic 需 enabled **且** mediaFallback 为真） | `savePanelConfig()` :176、setRectifier/setOptimizer/setPrivacyFilter :191-193 / RectifierConfigPanel.tsx:120-140 |
| S52 | 同上 | set_* 失败（backend 未注册即如此） | 该行开关**回弹到原值** + error toast；不留下半写状态 | 上游 handleChange 回滚同语义 |
| S53 | 存储位置分组 | 打开设置页 | 逐应用目录行显示生效路径；有覆盖值的应用显示覆盖值而非默认目录 | `loadConfigDirs()` :442 / `directoryDisplay()` :460 |
| S54 | Codex 分组 | 打开设置页看「压缩 Codex 历史会话」说明 | 说明第二行为「会话目录当前占用 <大小>」；读取失败时该行**消失**（不留空占位） | `_codexCompressionUsageText` :254、消费点 :2381-2383 / CodexAuthSettings.tsx:166-170 |
| S55 | 统一历史开关处于开 | 拨到关 | 先探测有无迁移备份（失败当无），再弹关闭确认框；正文含还原说明 | `requestUnifyToggle()` :264（上游 :71-81/:96-98）；开关 id :2362 |
| S56 | 同 S55，确认框弹出 | 点确认 | 先 save(unify=false)；**保存失败则不发 restore**、历史不被拆半 | `confirmUnifyOff()` :293（CodexAuthSettings.tsx:105-107） |
| S57 | 统一历史开关处于关 | 拨到开 | 弹开启确认框（正文含"同时迁入现有官方会话历史"）；确认后 save(unify=true, migrateExisting=true) | `confirmUnifyOn()` :281（上游 :84-92） |
| S58 | 恢复进行中（S9 场景） | 再拨统一历史开关 | `_unifySaving` 期间开关禁用，不重复提交 | `requestUnifyToggle()` :264 早退 + 开关 enabled 绑定 :2368 |
| S59 | — | 设置页首次打开 | 四组新读取各自独立失败降级：面板组隐藏、目录行不显示、占用行消失、路由区空态——**互不牵连**，也不影响既有分组渲染 | Component.onCompleted :2590-2593 四调用 |
| S60 | backend 尚未注册三条 set_* | 拨动面板开关并重启应用 | 重启后回到旧值（写命令走"未注册的命令"错误路径 ⇒ 回滚），其余只读项正常 | 第二节未注册清单 |

