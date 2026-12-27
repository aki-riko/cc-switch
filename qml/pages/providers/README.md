# Providers 页（qml/pages/providers）

Provider 管理页的 QML 实现，mock 驱动，结构对齐上游 `cc-switch/src/components/providers/`。
契约见 `docs/CONTRACT.md` §3 / §5-S5。

## 文件职责

| 文件 | 职责 |
|---|---|
| `ProvidersPage.qml` | 页面入口：应用 tab、Provider 列表、切换/删除/排序、添加与导入入口、错误与空态、刷新逻辑 |
| `AppTabBar.qml` | `Fluent.SegmentedControl` 薄封装，claude/codex/gemini 三 tab，发 `appChanged(key)` |
| `ProviderCard.qml` | 单个供应商卡片（名称、使用中徽标、base URL 摘要、切换/编辑/删除/上下移按钮） |
| `ProviderFormDialog.qml` | 增/编辑对话框（名称、分类下拉、网站链接、settingsConfig JSON 文本、预设填充下拉），校验+异步保存 |
| `presets.js` | 预设目录静态子集（claude 151 / codex 149 / gemini 54 条），供表单「从预设填充」；`.pragma library`；来源与生成方式见文件头注释 |
| `mock.js` | fixtures + `Api.registerMock` 注册（无 backend 上下文时生效）；`.pragma library` |
| `BACKEND_ALIGN.md` | 第三轮产出：9 个 P0 命令与 backend/host 真实入参/响应形状逐条对照表、保存路径校验对齐、backend 侧事项 |
| `README.md` | 本文件 |

## 与上游组件对照（取舍）

| 上游 | 本项目 | 取舍 |
|---|---|---|
| `ProviderList.tsx` + 拖拽排序 | `ProvidersPage.qml` Repeater + 上移/下移按钮 | 拖拽（dnd-kit）未做，改按钮排序，命令相同 `update_providers_sort_order` |
| `ProviderCard.tsx`（约千行） | `ProviderCard.qml` | 只保留名称/激活/切换/编辑/删除/排序；额度页脚、连通检测、故障转移队列、图标解析、账号行全未做 |
| `AddProviderDialog.tsx` + `forms/*` | `ProviderFormDialog.qml` | 表单字段只有 name/category/websiteUrl/settingsConfig(JSON)+预设名下拉填充；按应用差异化字段面板（Claude/Codex/Gemini forms）、notes/icon/meta、editorSave 三方合并、endpointCandidates/modelCatalog 展示未做 |
| `EditProviderDialog.tsx` | 同 `ProviderFormDialog`（编辑模式） | 同上 |
| `ProviderEmptyState.tsx` | 页面内置简化空态文案 | — |
| `common/UnreadableEntriesNotice.tsx`（Phase 7 补） | ProvidersPage 内嵌 danger 色条目行：名称+错误原因+删除（复用同一 ConfirmDialog，确认文案取 zh.json `unreadableEntry.confirmMessage`）；refresh 并行取 get_unreadable_providers，失败静默空数组 |
| 删除保护（上游 `presentation.ts` `deleteDisabledReason` + 后端 `is_referenced`） | 当前激活卡删除按钮禁用+原因文案（zh.json `providerCard.reason.inUseCannotDelete`）；mock `delete_provider` 对当前激活 id 抛"无法删除当前正在使用的供应商"（对齐 `services/provider/mod.rs`） | 路由/聚合模式的 routeId/directId 区分未做（本页无模式概念，等价于只按 currentId）；官方账号托管卡的 ensure_card_deletable 未做 |

命令入参键名核对自上游 `src/lib/api/providers.ts`（**不是** `appType` 而是 `app`，契约 §3 要求与上游一致）：

- `get_providers { app }` → `Record<string, Provider>`
- `get_current_provider { app }` → `string`（provider id）
- `add_provider { provider, app }` → `{ clientConfigChanged }`
- `update_provider { provider, app, originalId }` → `{ clientConfigChanged }`
- `delete_provider { id, app }` → `{ clientConfigChanged }`
- `switch_provider { id, app }` → `SwitchResult { warnings }`
- `update_providers_sort_order { updates: [{id, sortIndex}], app }` → `boolean`
- `import_default_config { app }` → `boolean`

`Provider` 字段形状对齐上游 `src/types.ts`（id/name/settingsConfig/websiteUrl/category/sortIndex/createdAt/notes/icon...）。

## mock 覆盖的命令与数据

`mock.js` 在页面 `Component.onCompleted` 时 `Api.registerMock`（幂等；真实 backend 存在时 api.js 优先走 bridge，注册的 handler 闲置无害——已核对 `qml/lib/api.js` 的 `invoke`/`registerMock` 实现）。

fixtures：claude 3 个（官方/Kimi/本地 Ollama）、codex 2 个、gemini 2 个，各含当前激活 id；settingsConfig 键名取自上游 `claudeProviderPresets.ts` / `codexProviderPresets.ts` / `geminiProviderPresets.ts`。

覆盖命令：`get_providers`、`get_current_provider`、`add_provider`、`update_provider`、`delete_provider`、`switch_provider`、`update_providers_sort_order`、`import_default_config`、`get_unreadable_providers`（返回 `[]`）。
变更类命令真的改写内存 fixtures（切 tab 后可见状态），刷新逻辑用同一条代码路径。

P0 清单中未覆盖：`get_config_status`、`add/remove_provider_from_live_config`（UI 不触及）。
`get_provider_editor_view` 已于 Phase 7b 以只读预览接入（见下）。

## 事件订阅（B4）

`Component.onCompleted` 订阅两个事件、`Component.onDestruction` 取消（api.js `onEvent`
返回取消函数）：

- `provider-switched` → payload `{appType, proxyEnabled, autoFailoverEnabled, providerId}`
  （backend host/mod.rs:112 switched_payload，camelCase）；`appType` 等于当前 tab 时
  `refresh()`。对齐上游 App.tsx:561-590 的 `invalidateQueries(["providers", appType])`
  （外加托盘/额度缓存失效，那些查询本页没有）。
- `proxy-flags-changed` → 同形 payload，同样只刷新。上游该事件的消费方是
  proxy/AutoFailoverConfigPanel（本页不显示代理/故障转移标志），故不加视觉元素。
- `official-account-cards-updated` → payload 只有 `{appType}`（backend
  host/mod.rs:108 emit_official_cards_updated；auth_provider→appType 映射见
  services/provider/official_account_cards.rs:37 OFFICIAL_CARD_APPS）。上游唯一监听者
  App.tsx:596 就是 `invalidateQueries(["providers", appType])` → 此处同样只在
  appType 匹配当前 tab 时 refresh。（Auth 页不接：其时效性靠 managedAuth.ts 的
  staleTime/轮询，详见 auth/README。）

**mock 环境说明**：api.js 的 `_dispatchEvent` 由 App.qml 的 Connections 调用，
mock.js 没有发事件通道 → 纯 mock 下这两个订阅空挂（无害），真实 backend 下生效。

## live 配置成员标记（Phase 8c）

上游依据 `ProviderList.tsx:225-249 isInConfig`，逐支照抄、**不新增任何上游没有的命令名**：

- 有上游 live ids 命令的四支：`get_hermes_live_provider_ids` / `get_openclaw_live_provider_ids`
  / `get_opencode_live_provider_ids` / `get_zcode_live_provider_ids`（backend host/mod.rs:601/655/
  672/623 均已 `reg_sync!` 注册，无参数 → `Vec<String>`）→ `ids.includes(provider.id)`；
  读不到（null）返回 false。
- 其余支（含本页的 **kimi**）：`provider.meta.liveConfigManaged === true`——字段来自
  backend `provider.rs:757 ProviderMeta.live_config_managed`（camelCase rename，
  `None`=旧数据/未知与 `Some(false)` 都不算已加入）。**不发任何命令。**
- 无对应判定依据的 app（claude/codex/gemini）不发查询、不显示徽标。
- 失败一律降级：`isInLiveConfig` 返回 false，「已加入配置」徽标不出现，页面不报错。

`isInLiveConfig(provider)` 的结果驱动 ProviderCard 的 `inLiveConfig` → 「已加入配置」pill 徽标
（与既有「使用中」「需要重新登录」同款样式）。

## additive 应用的 live 配置分支（Phase 7c）

上游语义核对自 `App.tsx:491`（handleAddNativeProvider，注释明示 kimi/copilot/qoder）与
`App.tsx:1176`（action==="remove" 只对 `appHas(activeApp,"additive")` 提供 onRemoveFromConfig，
只出 live 名单、不删库记录）。`additive` 值域取自 `shared/catalog/appSpecs.json`
APP_SPECS.*.additive（13 个应用）；本页 tab 子集内只有 **kimi**。

实现：ProvidersPage 加 kimi tab 与 `isAdditiveApp` 判定 →
- 主按钮文案「切换」→「启用」，命令改走 `add_provider_to_live_config { id, app }`
  （键名照 backend IdArgs；返回 bool）；
- 卡片多一个「移出配置」按钮 → `remove_provider_from_live_config { id, app }` → bool。
claude/codex/gemini 路径零改动（仍走 switch_provider）。mock 用 `entry.inLive` 数组近似
live 成员状态；kimi fixtures 2 条。copilot/qoder/piFamily 等其余 additive 应用未开 tab
（上游同款：它们另有 setAsDefaultModel/pi 家族分支，超出本轮范围）。

## 编辑器生效配置预览（Phase 7b）

ProviderFormDialog 内「预览生效配置」按钮 → `get_provider_editor_view`，入参键名逐字对齐
backend args.rs EditorViewArgs（camelCase）：`{ app, settingsConfig, category?, providerId?, meta? }`
（可选键有值才传，同上游 providers.ts:155）。响应 `{ settings, inactive: [{path[], value}] }`
（claude_editor.rs:41/49）。展示为只读 TextEdit + inactive 字段列表；**最小版本取舍**：不做
上游三方合并/差异高亮（base/draft/live 比较在 PrismQML 成本高），只做 effective JSON 回显；
保存路径与字段编辑行为零改动。mock 最小实现：settings 原样回显，claude 环境含
API_TIMEOUT_MS 时模拟一条 inactive。

## i18n 假设

文案内置中文（取自 `shared/locales/zh.json` 的 `provider` / `providerCard` / `common` 键值语义），不接外部翻译函数。外壳会话若提供全局 Translator/i18n 注入，需要另行接线。

## 挂载方式（需外壳确认）

```qml
// qml/App.qml 内（示意）
ProvidersPage { anchors.fill: parent }   // import "../pages/providers" 后直接实例化
```

页面自带标题/工具行（tab + 添加 + 导入），不依赖外壳页头；根为 `Item`，尺寸由挂载方决定。

## 验证状态

`qmllint`（Qt 6.11.1，`-I <PrismQML 仓库>/prismqml -I <Qt>/qml`）第二轮复验：7 个文件（4 QML + mock.js/presets.js/api.js）共 26 条 Warning、0 Error；其中 24 条是 PrismQML 无 `.qmltypes` 元数据导致的 `Member "..." not found on type "QObject"`（token 名已逐个对照 `PrismEnums/*.qml` 源码核实存在），2 条是 TextEdit `text` 属性缺声明式类型信息（missing-type/unresolved-type）。js 三文件 lint 通过。未在真实窗口渲染验证（等 rust-host / App.qml 联调）。

## 未实现清单（明说）

拖拽排序、按应用的差异化表单字段面板、notes/icon/iconColor/meta、连通检测、用量/额度页脚、故障转移队列、多语言切换、预设的 apiKeyUrl/modelCatalog/endpointCandidates 展示、路由/聚合模式的删除保护区分（只按 currentId）。预设填充为第二轮新增（静态子集 presets.js）。

---

## V1 发布资源审计（四页共通）

- **无外部二进制资源**：四个目录内没有任何图片/字体/音频文件；QML 里也不出现文件路径、URL、
  `Qt.resolvedUrl`、`Loader.source`、盘符或 staging 路径（逐项 grep 验证）。
- 图标只用五个 PrismQML fluent 名：`Add` / `Edit` / `Delete` / `ArrowUp` / `ArrowDown`
  （由 PrismQML 自带 `controls/icons/fluent/*.svg` 提供，随控件库走，不需单独打包）。
- import 只有 `QtQuick` / `QtQuick.Layouts` / `QtQuick.Window` / `PrismQML as Fluent` +
  本目录相对 js（`./mock.js`，providers 另有 `./presets.js`）+ `../../lib/api.js`。
  ⇒ **必须随包**：各页组件 qml + mock.js + presets.js（仅 providers）+ qmldir，以及
  `qml/lib/api.js` 与 PrismQML 模块本体。
- **风险（宿主侧）**：`rust-host/src/main.rs:428` 用 `env!("CARGO_MANIFEST_DIR")` 取**编译期
  绝对路径**再拼 `../qml/App.qml`。换机运行发布包时该路径可能不存在 ⇒ 需设
  `CC_SWITCH_HOST_QML=<安装目录>/qml/App.qml`，或宿主改为 exe 同级相对定位。请宿主会话确认。

### Providers 页人工验收步骤

| # | 操作 | 预期 |
|---|---|---|
| P1 | 打开 Providers 页 | Claude tab 显示供应商列表；每项有名称/base URL/操作按钮；当前激活项有「使用中」徽标且删除禁用并给出原因 |
| P2 | 切 Codex / Gemini / Kimi tab | 各自独立加载；Kimi 主按钮文案为「启用」（additive），其余为「切换」 |
| P3 | 点「切换」（Kimi 为「启用」） | 该项变为使用中、旧项取消徽标；失败时顶部红字错误+「重试」可点 |
| P4 | 「添加」→ 名称留空保存 | 表单内红字「名称必填」，对话框不关 |
| P5 | 填合法值（settingsConfig 用默认种子）保存 | 成功、对话框关闭、列表出现新项 |
| P6 | 「预览生效配置」 | 展开只读区显示 settings JSON；有 inactive 字段时列出「路径 = 值」；JSON 非法时提示无法预览 |
| P7 | 「从预设填充」选一个预设 | 名称/网站链接/分类/settingsConfig 被预填（Codex 预填 auth+config 形状） |
| P8 | 「编辑」改名称后保存 | 名称更新；创建时间/排序等未编辑字段不丢 |
| P9 | 上移/下移 | 顺序立即变化并持久；首/尾项对应按钮禁用 |
| P10 | 非使用中项「删除」→ 确认 | 确认后消失；取消不动 |
| P11 | 「导入默认配置」 | 提示结果并刷新列表 |
| P12 | 库里存在读不出来的行时 | 出现红框条目（名称+错误+「删除」），删除后消失 |
| P13 | 别处切换供应商 / 官方卡变化（事件） | 当前 tab 自动刷新，无需手动 |
| P14 | 已加入 live 配置的项（hermes/openclaw/opencode/zcode 用 ids；kimi 用 meta.liveConfigManaged） | 卡片显示「已加入配置」徽标；读不到数据时不显示且不报错 |

#### 资源

随包：`ProvidersPage.qml` / `ProviderCard.qml` / `ProviderFormDialog.qml` / `AppTabBar.qml` /
`mock.js` / **`presets.js`（约 117 KB，缺失则「从预设填充」为空）** / `qmldir`。
`presets.js` 是 `shared/catalog/presets.*.json` 的静态子集快照（生成方式见其头注释）——
catalog 重新生成后需按同法重抽。文档（README/BACKEND_ALIGN）非运行期依赖，可不进 dist。

---

## V1.2：端点测速与模型列表（ProviderFormDialog）

| 命令 | 上游出处 | 契约 |
|---|---|---|
| `test_api_endpoints { urls, timeoutSecs? }` | `src/lib/api/vscode.ts:17-25`；超时表 `forms/EndpointSpeedTest.tsx:12-18 ENDPOINT_TIMEOUT_SECS`（codex/grokbuild 12，其余 8）；渲染 `:343-370`（按 url 匹配、latency 取整、error 直显、无结果项文案） | `EndpointLatencyResult[]{url, latency:number\|null, status?, error?}`（vscode.ts:5-10） |
| `get_agy_models { apiKey, baseUrl }` | `src/lib/api/model-fetch.ts:117-125`；消费 `forms/GeminiFormFields.tsx:101`（agy 分支） | `FetchedModel[]{id, ownedBy, billing?, isCopilotAuto?}`（model-fetch.ts:11-17） |
| `get_opencode_models`（无参数） | `model-fetch.ts:134-136`；消费 `forms/hooks/useOmoModelSource.ts:74` | `OpenCodeModelRef[]{providerId, modelId}`（model-fetch.ts:127-130） |

实现：表单内新增「端点测速」按钮（任何应用可见；base url 从当前 settingsConfig 草稿提取——
claude/gemini 读 env 下对应键、codex 读顶层 base_url 或从 config TOML 文本正则抓
`base_url = "…"`；取不到给"没有可测地址"提示），结果逐行显示 `url · 延迟 ms · HTTP 状态 · 错误`；
「获取模型列表」按钮**仅 agy / opencode 两个 tab 可见**（其余应用没有对应命令，点了也不发）。
网络类都有加载态（按钮文案"测速中…/获取中…"+禁用），失败显示后端消息。

mock：`test_api_endpoints` 按 URL 造三种典型（正常 240ms/200、localhost 超时、其他 401）；
`get_agy_models` 两条 Gemini 模型；`get_opencode_models` 三条含 providerId/modelId。


**契约核对（INVENTORY #4/#5/#6）**：
- `get_agy_models`：入参 `{apiKey?, baseUrl?}`——backend GetAgyModelsArgs 带
  `rename_all="camelCase"` + 两键 `#[serde(default)]`（host/args.rs:784-791），QML 传
  `{apiKey: …|null, baseUrl: …|null}` ✓；返回 `[FetchedModel{id, ownedBy?}]`
  （services/model_fetch.rs:14-19 camelCase）——QML 只读 `id`，`ownedBy` 不读（与上游
  FetchedModel 多出的 billing/isCopilotAuto 无关，backend 本就不发）✓。
- `get_opencode_models`：无参数，返回 `[{providerId, modelId}]`
  （commands/model_fetch.rs:9-14 camelCase）——~~QML 读 `m.modelId`、`m.id` 兜底
  （`id` 分支恒不触发，无害）~~ **2026-12-24 修正**：原混拼表达式在 opencode 条目上渲染成
  `:xxx`（前缀空）——"无害"结论有误。现两分支分开写：agy 读 `m.id`；opencode 按上游展示格式
  `${providerId} / ${modelId}`（useOmoModelSource.ts:254-258）。
- `test_api_endpoints`：入参 `{urls: string[], timeoutSecs?}`（TestApiEndpointsArgs
  camelCase + default，host/args.rs:795-801）✓；返回 `[{url, latency?, status?, error?}]`
  （services/speedtest.rs:12-19，三键均 Option ⇒ 键可缺省）——QML 对 latency/status/error
  全部做了 undefined/null 判断后才拼串 ✓。**与上游差异**：上游 EndpointLatencyResult.latency
  是 `number|null`，backend 是 `Option<u128>` 且**可整键省略**；QML 已按"可缺省"处理，无需改。
⇒ 三条契约核对结论不变；模型名拼接为显示层修正，见上。

#### V1.1/V1.2 增补验收（P15–P16，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| P15 | 编辑任一供应商 | 点「端点测速」 | 按钮变"测速中…"并禁用，完成后逐行显示 `url · 延迟 · HTTP · 错误`；无地址时提示"没有可测地址"不发请求；codex/grokbuild 超时 12s、其余 8s | ProviderFormDialog.qml:154 `_speedTest`、:128 `_baseUrlFromDraft`、:150 `_timeoutSecsFor`、:374-378 按钮（2026-12-25 复核未漂移） |
| P16 | 打开 agy 或 opencode 应用的表单 | 点「获取模型列表」 | agy 列出 `id`；opencode 每条显示 `providerId / modelId`（对齐上游格式，**不以 `:` 开头**）；其他应用该按钮不可见 | ProviderFormDialog.qml:188 `_fetchModels`（agy 分支 :197、opencode 分支 :203、拼名 :214-225）、:381-386 按钮（visible 限 agy/opencode，2026-12-25 复核） |
---

## V1.3 A 批：configImported 跨页刷新（2026-12-24 接入；2026-12-25 改用壳级事件总线）

设置页 SQL 导入成功后，settings 会话经 SettingsPage → AppShell（:132/:213）→
App.qml:166 `Theme.AppEvents.emit("config-imported", reason)`。上游等价物是
App.tsx:1443-1462 handleImportSuccess 的 invalidate(["providers"])；本端无全局查询缓存，
故本页收到事件后重拉列表。

**订阅方式（现行）**：壳级事件总线单例 `Theme.AppEvents`（qml/theme/AppEvents.qml，
契约见 qml/README「壳级事件总线」节）。它走 QML 模块解析，不依赖对象树、不依赖宿主
上下文属性，对 Loader / StackedWidget 两种装载方式都成立。

实现（ProvidersPage.qml）：
- `import "../../theme" as Theme`（:5）。
- `Component.onCompleted` 里 `_offCfgImport = Theme.AppEvents.on("config-imported", …)`
  （:89-93），handler 为「页面可见 → `refresh()`；不可见 → 置 `_configImportDirty`」。
- `Component.onDestruction` 调用退订函数并置 null（:113-118）。
- `onVisibleChanged` 消费脏标记（:136-142）。

**历史（已被替换）**：最初因信号只向上走、appRoot 又不是 context property
（rust-host 只注册 `"backend"`，main.rs:793），曾用「沿 parent 链找
`objectName === "ccSwitchAppRoot"`」的反查写法。该写法在 Loader/StackedWidget 下
不稳定（页面的 parent 链要经过 Repeater/StackLayout 内部项，且 `sourceComponent=null`
会销毁实例），已于 2026-12-25 按指挥官指示整体删除，改为总线订阅。

**验收条目（P17）**

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| P17 | 设置页完成一次 SQL 配置导入 | 停在 Providers 页观察 | 列表自动重拉（无需手动刷新）；若此刻不在 Providers 页，切回时刷新一次而非后台反复请求 | ProvidersPage.qml:108-111 订阅、:131-136 退订、:197-204 脏标记消费（2026-12-25 刷新，V1.3 插入代码致漂移）；事件源 qml/App.qml:166 |

qmllint：ProvidersPage.qml 0 Error、警告仍只有既有 `[missing-property]` 一类（无新类别）。
运行期事件派发未验证（本会话无 cargo/宿主），待宿主联调确认。

---

## V1.3 H 批：OpenCode 顶层默认模型（get/set_opencode_default_model，2026-12-25 已实施）

决策层 data 规划 A 类 providers 落点的唯一一条（docs/UI_COVERAGE.md:167
「providers（1）：get_claude_desktop_default_routes」＋证据表 read_live_provider_settings/
get_opencode_default_model 两行——见下「取舍说明」为何接的是后者）。

### 命令注册状态（grep backend/src/host/mod.rs 核实）

| 命令 | 注册 | 位置 | 处置 |
|---|---|---|---|
| get_opencode_default_model | ✅ reg_sync | :947-949 → commands/provider.rs opencode_default_model() → string\|null | **已接** |
| set_opencode_default_model | ✅ reg_sync | :1503 → provider.rs:1169-1171 `{model}` → void | **已接** |
| get_claude_desktop_default_routes | ✅ reg_sync | :1071-1073 → ClaudeDesktopDefaultRoute{routeId,envKey,supports1m}（claude_desktop_config.rs:52-59 camelCase） | **未接**——上游消费点是 ClaudeDesktopProviderForm 的 proxy 模式路由表回填（:416-427 defaultRouteRows），本端 ProviderFormDialog 没有 claude-desktop 的 direct/proxy 模式切换与四档路由编辑区（预设走 presets.js），接了没有落点；见「取舍说明」 |
| read_live_provider_settings | ✅ reg_sync | :953-957 → serde_json::Value | **未接**——上游唯一消费者 EditProviderDialog.tsx:262-275 的前置是「该 app 无 editorView 能力且非代理接管」，而本端表单已有 get_provider_editor_view 预览链（V1.2），live 读回属同一信息位的另一来源；接它需要先在表单里做"以 live 为初值"的分支，超出「只差接线」范围 |

### 取舍说明（为何接 opencode 默认模型而不是规划表点名的 claude desktop routes）

规划表把 get_claude_desktop_default_routes 记作 providers 的唯一 A 类项，但其上游消费点
（ClaudeDesktopProviderForm.tsx:400-427 的 proxy 路由 seed/normalize）依赖本端表单尚不存在
的 mode/apiFormat/路由表结构——属 B 类「先建面板」。而 get/set_opencode_default_model
在证据表里同样标着 providers 落点（「缺默认模型设置入口」），且本端卡片链完备
（ProviderCard ＋ refresh），只差这两个命令的读取与写回——是真·只差接线。故本批接后者，
前者连同 read_live_provider_settings 一起记为待建面板项。

### 上游语义出处

| 内容 | 上游文件:行 |
|---|---|
| 查询启用条件（appId==="opencode" 才发） | components/providers/ProviderList.tsx:152-156 |
| 默认模型串按第一个 "/" 切分成 {providerId, model}；slash<=0 不显示 | ProviderList.tsx:419-427 |
| 芯片「默认模型 {{model}}」＋默认那家禁删＋其余家给「设为默认」 | presentation.ts:1450-1471 |
| setDefaultMenuItem（单模型直接设；多模型 submenu 逐项） | presentation.ts:944-969 |
| setOpenCodeDefaultModel（清单空→openclawNoModels；不在清单→openclawModelNotFound；成功 openclawDefaultModelSet＋invalidate） | hooks/useProviderActions.ts:441-481 |
| getOpencodeDeclaredModels（settingsConfig.providers[id]/provider[id].models；过滤空 id 与 disabled:true） | components/providers/forms/helpers/opencodeFormUtils.ts:153-184 |

### 本端实现

- ProvidersPage.qml：refresh 增一路 `get_opencode_default_model`（仅 opencode tab，
  失败降级空串不打挂整页）→ `opencodeDefaultModel`/`opencodeDefaultLoaded`/
  `opencodeDefaultCard`；卡片 delegate 接 `defaultModelChipLabel`/`setDefaultModels`/
  `setDefaultLabels`/`onSetDefaultModel`；`_opencodeModelIds()`（移植子集）＋
  `setOpenCodeDefaultModel()`；默认那家的删除原因改用
  `providerCard.reason.defaultCannotRemove`。新增 Components.Toast 实例（本页此前无）。
- ProviderCard.qml：新增三个属性接口与一个信号（芯片标签、模型清单、按钮文案数组、
  setDefaultModel 信号）；「设为默认」以上游 submenu 的等价物平铺成按钮
  （多模型时文案附模型名）。
- **偏离说明**：①上游「设为默认」在卡片「更多」下拉菜单里，本端无下拉组件 →
  平铺按钮（与前几批同惯例）；②上游 submenu 有分组标题
  `openclaw.selectDefaultModel`，本端平铺后该项无落点，未使用；
  ③上游 defaultModelOptions 来自 react-query 缓存，本端每次 refresh 重算，语义等价。

### mock（mock.js）

opencode fixture（两家供应商，第一家用 `providers.<id>.models` 嵌套声明、第二家含
`disabled: true` 条目）＋ `_opencodeDefaultModel` 状态；两条命令注册；钩子
setOpenCodeModelError/setSetOpencodeModelError/opencodeDefaultModelState/resetOpencodeDefault。

### 验收条目（P18–P21，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| P18 | 切到 OpenCode tab | 观察卡片 | 默认模型所属家显示描边芯片「默认模型 <model>」且其删除按钮禁用（原因「默认那家不能移除…」）；其余有模型声明的家显示「设为默认」 | ProvidersPage.qml:97 opencodeDefaultCard、:420-423 deleteBlockedReason、ProviderCard.qml 芯片块（2026-12-25 刷新） |
| P19 | 某家有多个模型声明 | 点「设为默认 <model>」 | toast「已设为默认模型」、列表刷新、芯片移到该家、原芯片消失；该家随后不再显示设默认按钮 | ProvidersPage.qml:535 setOpenCodeDefaultModel、:543 _opencodeModelIds（2026-12-25 刷新） |
| P20 | 供应商无模型声明 / 所选模型不在清单 | 同上 | toast「该供应商没有配置模型」或「所选模型已不存在，请刷新后重试」，不发写命令 | setOpenCodeDefaultModel 两个前置分支 |
| P21 | 任意 | qmllint＋node 冒烟 | ProvidersPage/ProviderCard/AppsPage 0 Error（类别仅既有 [missing-property]）；冒烟 224 ok / 0 fail | tests/smoke/smoke-v13-abatch.mjs V1.3 H 区块 |

### 验证状态

qmllint 三文件 0 Error；node 冒烟 **224 ok / 0 fail / exit 0**（G 批 194 条全保留）。
未验证＝真实窗口渲染与真实 backend 端到端。

## V1.3 Codex 旧客户端提示条（get_proxy_stack.staleClients，2026-12-25 已实施）

上游消费点 `components/providers/mode/SwitchModePanel.tsx:537-552` →
`components/providers/CodexStaleClientsNotice.tsx`。数据源 `get_proxy_stack {appType}`
（backend 已注册 host/mod.rs:887；返回顶层 camelCase StackView，
mode/stack.rs:1078 `rename_all="camelCase"`——`staleClients`/`staleRevision` 为
Option＋skip_serializing_if，未设时整键缺席）。

### 本端实现

- `CodexStaleNotice.qml`（新文件）：Fluent.InfoBar（severity warning、duration 0
  常驻、desktopMode 跳过弹出动画）＋重启守护进程确认框。标题优先级照上游
  :135-141（unverified＞auth＞title），正文行照 :143-157（daemon/others/
  unverifiedHint 三条独立）。X 关闭照上游 dismiss :57-60：先调
  `appRoot.acknowledgeStaleClients(staleClients)`（App.qml:265-277——只有
  unverified 为真才真发 `acknowledge_codex_stale_clients`），再
  `dismissed(revision)`。
- `ProvidersPage.qml`：仅 codex tab 拉取（`loadStaleStack()`，挂
  `onCurrentAppChanged`；失败 catch→null 不打挂整页，同 unreadable 惯例；
  快速切 tab 丢弃过期结果）。可见性 `staleNoticeVisible` ＝ codex ∧ 有
  staleClients ∧ 未关掉当前代。`_staleDismissedModule`（页面文件内 QtObject）
  承载「关过哪一代」——上游存组件外模块变量 codexStaleDismiss.ts:8（面板按应用
  卸载所以记外面），QML 侧同语义。
- mock.js：注册 get_proxy_stack／acknowledge_codex_stale_clients／
  restart_codex_app_server_daemon；fixtures 默认无 staleClients/staleRevision
  两键（对齐 Option 缺席语义）。钩子 setStackFixture/stackFixtureState/
  ackCalls/restartCalls/resetStaleFixtures。
- backend/src/host/mod.rs 新增注册 `restart_codex_app_server_daemon`
  （commands/proxy.rs:156，此前 INVENTORY P2 未注册——提示条按钮需要它）。

### 与上游差异（有意）

1. ~~**显示门控**~~ **已收紧对齐上游（2026-12-25 验收后）**：初版按简报
   「有 staleClients 就显示」少了 `daemon||others` 门；现照上游 SwitchModePanel
   :538-541 四条全真才显示（auth/unverified 只影响文案分支，不独立触发）。
   冒烟 S3b/S3c/S3d 覆盖三种组合。
2. ~~「重启桌面版」按钮未接~~ **已实施（2026-12-25，见下方专节）**：暂缓期间
   backend 补注册了 restart_desktop_app（host/mod.rs:1117），QML 侧照上游
   :44-93 ＋ desktopRestartToast.ts:103-133 完成。
3. **重启守护进程的 toast 分流**照上游 query/proxy.ts:287-296：
   notRunning→info、restarted→success、异常→error；成功后不本地改状态
   （下次拉取决定提示是否消失，上游同）。

### mock 四场景（smoke S1–S6 覆盖）

无 staleClients 键 / daemon-only / unverified / 关闭后同代不再显示＋换代
（staleRevision 变化）重新显示；另有非 codex 不拉取、失败降级、过期结果丢弃。

### 验收条目（P22–P26，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| P22 | codex tab，mock 回 daemon-only fixture | 观察页面 | warning 提示条出现在列表上方，正文含 daemon 行与「重启 Codex 守护进程」按钮；点按钮出确认框（confirmTitle/Message），确认后 toast | CodexStaleNotice.qml bodyLines/customContent、ProvidersPage.qml loadStaleStack |
| P23 | unverified fixture | 点 X | acknowledge 命令发出（App.qml 门控放行）、提示条消失；同代刷新/切回不再显示 | CodexStaleNotice onClosed、_onStaleDismissed |
| P24 | daemon-only fixture | 点 X 后后端换 staleRevision 再拉取 | 提示条重新出现 | staleNoticeVisible 绑定比对 revision |
| P25 | 非 codex tab / get_proxy_stack 失败 | 切 tab / mock error | 不发命令或不显示，整页其余功能正常 | loadStaleStack 门控＋catch |
| P26 | qmllint＋node 冒烟 | 跑门禁 | 两文件 0 Error（类别仅既有三类）；冒烟 ALL PASS；四静态门禁干净、ui-coverage 未三对齐项清零（243 注册） | tests/smoke/smoke-codex-stale.mjs |

### 验证状态

qmllint CodexStaleNotice/ProvidersPage 0 Error（Warning 均为既有类别
[missing-property]/[unqualified]）；node 冒烟 `tests/smoke/smoke-codex-stale.mjs`
ALL PASS（S0–S8＋S3b/S3c/S3d 共 41 断言；2026-12-25 验收后显示门控收紧对齐
上游 daemon||others，新增三条组合断言）。未验证＝真实窗口渲染与真实 backend
端到端（InfoBar 常驻形态、desktopMode 行为需 ui-verify 会话实机确认）。

## V1.3 Codex 提示条·重启桌面版按钮（get_desktop_app_status / restart_desktop_app，2026-12-25 已实施）

前批暂缓项解锁（指挥官放行 QML、backend 第二十四批同步注册 restart_desktop_app
——已核实落盘 host/mod.rs:1117）。上游对照：CodexStaleClientsNotice.tsx:44-93 ＋
utils/desktopRestartToast.ts:103-133。

### 实现

- `CodexStaleNotice.qml`：新增「重启 Codex 桌面版」按钮，门控照上游 :47-51
  `(others||unverified) && supported && installed`；点击**先重取一次** status
  （:74-93，参数 `{app:"codex",forceRefresh:false}`），不再 supported/installed ⇒
  invalidate 后返回；重取失败按缓存 running 决定（上游 catch 降级同款）；
  running 且未勾「不再询问」⇒ 确认框（confirmRestartTitle/Message{name}/
  confirmRestart，键 zh_CN.json:4096-4098），否则直接执行。
  executeDesktopAppRestart 等价链：invoke `restart_desktop_app {app:"codex"}` →
  成功 toast `restarted{name}`＋invalidate（status+providers+stack）；失败 toast
  `restartFailed{name,error}`。desktopRestarting 防重入（上游 :114-116）。
- `ProvidersPage.qml`：进 codex tab 时与 stack 并行拉 `get_desktop_app_status`
  （上游 useQuery staleTime 10s 的等价物＝每次进 tab 重取）；
  `_invalidateCodexDesktop()`＝loadDesktopStatus+refresh+loadStaleStack
  （上游两处 invalidateQueries 的落点）。
- mock.js：注册两条命令＋setDesktopStatus/setDesktopRestartError/
  desktopStatusCalls/desktopRestartCalls 钩子；get_desktop_app_status 默认抛错
  （未注入即按钮不显示）。

### 与上游差异（有意）

1. **「不再询问」勾选控件**（2026-12-25 返工后与上游同构）：初版把它压在副按钮
   （置位并同帧重启），用户没有不重启的选项——验收指出后改为：基类 DialogBoxCore
   `default property alias bodyContent`（:37，CliInstallSection 卸载候选条同款先例）
   把 Fluent.CheckBox＋dontAskAgain 文案放进对话框体内；**确认且勾选**时才置位
   skipDesktopConfirm；取消＝纯取消不重启（cancelText 回默认「取消」）。持久性差异
   保留：上游 localStorage 跨进程，本端组件属性**进程内有效**。
2. **displayName 缺省**照上游 APP_DISPLAY_NAME.codex="Codex" 硬编码回退
   （desktopApp.ts:5-10 同源常量）。

### 验收条目（P27–P29，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码 |
|---|---|---|---|---|
| P27 | others/unverified 为真＋桌面版 installed，mock desktopStatus.running=true | 点「重启桌面版」 | 弹确认框（重启 {{name}}？）；确认后 toast「已重启 Codex」＋提示条数据刷新 | CodexStaleNotice handleDesktopRestartClick/runDesktopRestart |
| P28 | 同上但 running=false 或已勾「不再提示」 | 同上 | 不弹框直接重启；失败 toast restartFailed 含错误原文 | 同上两函数分支 |
| P29 | qmllint＋node 冒烟 | 跑门禁 | 两文件 0 Error；smoke-codex-stale ALL PASS（S9 系列 19 断言：门控七组合/重取参数/弹框时机/直跑/不再询问/卸载返回/失败 toast/重取失败降级）；十套冒烟 exit 0 | tests/smoke/smoke-codex-stale.mjs S9 区块 |

### 验证状态

qmllint 两文件 0 Error（类别仍 [missing-property]/[unqualified]）；
smoke-codex-stale **64 断言全过 exit 0**（原 41＋S9 系列 19＋返工后 S9-9 四条：取消零调用/onDismissed 已删/勾选仅确认时置位/勾选框在体内）；十套冒烟全部
exit 0；四静态门禁干净，ui-coverage 消费命令 171→173（＋get_desktop_app_status/
restart_desktop_app），backend 注册 244。未验证＝真实窗口渲染与真机端到端。

## V1.3 追加批：live 配置读回 ＋ claude-desktop 默认路由预填（2026-12-25 已实施）

指挥官选派的三条之一、三条之三（另两条见 apps README「V1.3 追加批」节）。开工前后各跑
一次 `node tools/check-invoke-args.mjs`（均"问题：无"）。

### 实现

| 命令 | 落点 | 语义 |
|---|---|---|
| read_live_provider_settings {app} | ProviderFormDialog `_loadLiveSettings` | 只在**编辑**分支且该应用属 liveReadApps（codex/gemini）时：先 get_current_provider，命中当前生效供应商才读 live；失败/不是当前/名单外一律回退 SSOT 草稿不动（上游 EditProviderDialog.tsx:262-277；additive/editorView/openclaw 三类跳过照 :197-260 的分支表）。codex 形状走 auth/config 重建（同 openFor 的 codex 分支），其余整对象替换。`_liveSeq` 会话令牌作废在途回包（上游 formSessionToken＋cancelled 的等价物） |
| get_claude_desktop_default_routes（无参） | ProviderFormDialog `_seedClaudeDesktopDefaults` | 只在**新建** claude-desktop 时把四档 env 键（值留空）并进 settingsConfig 草稿；编辑已有供应商不进该函数（上游 didSeedDefaultProxyRoutes 语义 :752-763 的等价物——上游判据是 meta.claudeDesktopModelRoutes 非空即不回填）。取不到保持通用占位、不弹错 |

### 与上游差异（有意）

1. 上游第一档路由带 `ANTHROPIC_MODEL` 预填（取自 initialData 的现有模型）；本表单没有
   claude-desktop 专属模型输入框可承载，只落四个 env 键、值全留空。
2. supports1m/routeId 字段本端无消费点（上游用于 RouteRow 编辑器），只取 envKey。
3. 上游是整块 RouteRow 面板（模式切换/1M 勾选/标签覆盖）；本端是最小等价——env 键预填。

### mock 与冒烟

providers/mock.js 新增两条注册＋钩子 setLiveSettings/setLiveSettingsError/liveSettingsOf/
setDefaultRoutesFixture/resetLiveRouteFixtures。`tests/smoke/smoke-v13-abatch2.mjs` L 系列
11 条断言（与 apps 侧 A/R 系列同文件，共 37 条全过 exit 0）：调用顺序、参数键、codex 形状、
非当前不发、失败回退、名单外跳过、过期回包丢弃、mock 注入/抛错两态。函数体从 QML 源逐字
提取真跑（vm harness；踩过的坑记在该文件注释里：QML 属性赋值在 vm 里是裸标识符赋值，
须同名全局桥接）。

### 验收条目（P30–P31，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码 |
|---|---|---|---|---|
| P30 | codex/gemini/claude tab，任一供应商 | 点它「编辑」 | settingsConfig 草稿显示 **editor view 的实时内容**（切到这家之后配置文件会长成的样子，与库中存档可能不同）；读取失败时红字提示并显示存档值。**注意**：codex/gemini 属 editorView 档、不走通用 live 读取；通用读取只对 claude-desktop/hermes 可达而本页 tab 里没有它们 ⇒ 「读 live 文件」这条人工验不到，记 N/A | ProviderFormDialog _loadInitialSettings/_loadEditorView/_readLiveForCurrent |
| P31 | 「添加」→ 应用选 claude-desktop（若该应用不在本页 tab 内则记 N/A——本页 appItems 暂无 claude-desktop，见下） | 新建 | 草稿含 ANTHROPIC_DEFAULT_SONNET/OPUS/HAIKU_MODEL 三键、值为空；取消重开回到通用占位 | _seedClaudeDesktopDefaults |

**P31 的可验性说明**：本页 appItems 只有 claude/codex/gemini/kimi 四项，没有
claude-desktop——该应用的表单入口在别页（apps）。功能与断言齐备，但 UI 上要等
claude-desktop 进入 providers tab 才能人工触发；ui-verify 此条记 N/A 是预期的。

### 验证状态

qmllint 两文件 0 Error（类别仍 [missing-property]/[unqualified]；ProviderFormDialog 的
2×[missing-type]＋1×[unresolved-type] 是既有 TextEdit 告警，与本批无关）；
smoke-v13-abatch2 **37 断言全过 exit 0**；十套既有冒烟全部 exit 0；五门禁干净
（check-ui-coverage 消费命令 173→177：＋read_live_provider_settings/
get_agy_desktop_status/get_dsh_desktop_status/get_claude_desktop_default_routes）。
未验证＝真实窗口渲染与真机端到端。

### 返工（2026-12-25 验收后）：分支判定对齐上游

**我错在哪**：把 `liveReadApps` 写成 `["codex","gemini"]`——恰好是上游**不会**走通用
读取的两个应用。逐行核对上游 appSpecs.ts 与 EditProviderDialog.tsx:183-285 后的正确
分支顺序：

| 上游档 | 判据 | 行为 | 本表单可达的应用 |
|---|---|---|---|
| ① editorView | appSpecs `editorView:true`＝claude/**codex/gemini**/grokbuild/agy（:197 命中即 :217 return） | `get_provider_editor_view` → `view.settings` **替换**初始值；失败回退 SSOT＋toast；codex 额外传 `provider.meta`（:205） | claude / codex / gemini |
| ② 代理接管 | `isProxyTakeoverRef.current`（:220-224） | 直接回退 SSOT，不读 live | —— 见下「缺口」 |
| ③ 跳过名单 | opencode/pi/mcode/kimi/qoder/dsh/omp/copilot/workbuddy/codebuddy/zcode（:231-243）＋openclaw（另一命令 :247-259） | 不读 | kimi/opencode/… |
| ④ 通用 live | 上面都不命中 | 先确认是当前生效供应商再 `read_live_provider_settings`（:262-277），失败静默回退 | **claude-desktop / hermes**（两者 editorView=false、非 additive） |

改法：`_loadInitialSettings(provider, app)` 按上表分流，`_loadEditorView`（①）与
`_readLiveForCurrent`（④）各自独立；旧 `_loadLiveSettings` 删除（含其 codex auth/config
特例——那是为 codex 写的，而 codex 根本不该走这一档）。`liveReadApps` 改为
`["claude-desktop","hermes"]`，`additiveSkipApps` 补齐上游原名单十一项。

**查证结论（回答指挥官的疑点）**：我方 `get_provider_editor_view` 的 backend 覆盖
**Claude/Codex/Gemini/GrokBuild/Agy 五支**（services/provider/mod.rs:6735-6754，五路
match 各有实现，不是只给 claude）；此前只有"预览"按钮显式调用它，编辑路径没用——
现按上游补上。

**② 代理接管前置（裁决后已接，2026-12-25）**：上游数据源 `get_proxy_takeover_status`
（App.tsx:431-433 ← useProxyStatus().takeoverStatus[appId]；api/proxy.ts:43-44 **无参**），
返回 `{claude,codex,gemini,grokbuild,"claude-desktop",agy}`（backend proxy/types.rs:78-87
同形）。当时我方未注册（INVENTORY:223 P2）⇒ 报给指挥官裁决，其派 backend 第二十五批
补注册（**已核实落盘 host/mod.rs:894，注册数 245**）。QML 侧实现：
`loadTakeoverStatus()` **每次打开编辑表单都重新拉、不缓存复用**（验收修正：上游
useProxyStatus.ts:95/:146/:178 在代理模式 mutation 后 invalidate takeoverStatus，
表单长驻时缓存会读到旧值）；判定放在 `_loadInitialSettings` 的④档内、
**takeover resolve 之后**——**只挡④通用 live 读取，不挡①editorView**（上游 :197 在
:220 之前，分支顺序即语义）；命令失败或不可用时 takeoverStatus=null ⇒ 按未接管继续读、
不弹错。

**④ 的实际可达性**：本页 appItems 只有 claude/codex/gemini/kimi 四项——claude-desktop
不在其中，hermes 也只能经别的入口进表单 ⇒ **④ 当前没有人工触发点**。命令与函数保留
（不硬造 UI），差异记此处。

### 冒烟（L 系列按新分支表重写＋接管前置扩写，共 22 条）

`tests/smoke/smoke-v13-abatch2.mjs` 全套 **63 断言全过 exit 0**（L 24／A 12／R 24；
含裁决后新增的 L-10..L-13 与缓存语义修正后的 L-12a/b/c）。
L 系列现覆盖：① codex 带 meta 且 view.settings 替换草稿／gemini 不带 meta／失败回退
＋提示；④ takeover→current→read 三跳顺序／参数键 {app}／整对象替换／非当前不发／
失败静默；② 五种跳过应用零调用；**L-10 接管为真时④零调用（连 current 都不查）而①照常
走 editorView 并替换草稿（指挥官点名的那例）**；L-11 接管查询失败按未接管继续读且不弹错；
L-12a/b/c **每次打开都重拉**（二次打开再发一次，且别处切换接管后新状态生效——第二次因接管为真跳过 read）；L-13 源接线断言（editorView 分支在 takeover 判定
之前返回／属性默认 null／调用无参）；令牌过期丢弃；"旧函数名不存在"防双份并存；
mock 两态。四个函数体均从 QML 源逐字提取真跑。

### 验证状态（返工后）

qmllint ProviderFormDialog 0 Error（类别不变）；smoke-v13-abatch2 **61/0**；十套既有
冒烟全部 exit 0；五门禁干净（check-invoke-args "问题：无"；ui-coverage 消费命令
177→**178**、backend 注册 **245**——两者都因本批新增 get_proxy_takeover_status）。
未验证＝真实窗口渲染与真机端到端。
