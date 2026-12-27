# Apps 页（qml/pages/apps）

应用页（Phase 3D），mock 驱动，结构对齐上游 `cc-switch/src/components/apps/AppsPage.tsx` 的可运行子集。

## 文件职责

| 文件 | 职责 |
|---|---|
| `AppsPage.qml` | 页面入口：搜索框、应用卡片网格（Flow 换行；名称、AppId、能力位摘要、「侧栏中/已隐藏」开关）；点击卡片发 `signal appRequested(appId)` 供外壳切到 `app:<appId>` 供应商页槽位；空/错误/加载态与重试 |
| `mock.js` | fixtures + `Api.registerMock`（仅无 backend 上下文生效）；`.pragma library` |
| `qmldir` | `module PagesApps`，导出 `AppsPage` |
| `README.md` | 本文件 |

## 数据来源与命令（核对上游源码，非猜测）

**应用清单与能力位是前端静态数据**——上游 AppsPage 不从后端取应用列表：
- 清单/顺序：`src/config/appSpecs.ts` 的 `APP_IDS = Object.keys(APP_SPECS)`（19 个 AppId），
  `shared/catalog/appSpecs.json` 同源导出；本页把 19 个 `{id, name, prompts/mcp/skills/desktopApp}`
  内嵌进 QML（显示名取自 `zh.json apps.*`；能力位值经脚本逐条对照 catalog JSON 修正过，
  非手写臆造——初稿曾有 openclaw/dsh 两行与真值不符，已改）。
- 「在侧栏显示」读写 settings：`get_settings` → `settings.visibleApps`（`Record<AppId,bool>`，
  `src/types.ts:341 VisibleApps`；默认全 true，`appConfig.tsx DEFAULT_VISIBLE_APPS`）；
  修改后 `save_settings { settings }` 回传，至少留一个可见（对齐上游 AppsPage.tsx:470-472）。

命令覆盖仅两个：`get_settings` / `save_settings`（backend **已注册**，真实环境可用）。

## 未做清单（明说）

| 上游能力 | 状态 |
|---|---|
| `list_tool_installations { tools }` 安装路径/来源概览 | **V1.3 K 已消费**（CLI 安装面板列出每处安装的路径/来源/默认）；backend 第十九批已注册（mod.rs:1105-1108） |
| `get_preferred_tool_installation` / `set_preferred_tool_installation` | **V1.3 K 已消费**（「使用版本」下拉＋「启用 CLI」）；两条均已注册（mod.rs:1096-1099、:1109-1114） |
| `run_tool_lifecycle_action` | **V1.3 K＋K2 已消费三支**：uninstall（K 无 plan → K2 带候选 plan）、update（K2，带 update_plan）；已注册为 headless 版（mod.rs:1115-1128 → misc.rs:1518）。**install 一支仍未做**（需 InstallMethod 选择，属 InstallCommandsDialog 范畴） |
| `get_tool_versions` / `get_tool_installation_updates` / `prepare_tool_uninstall` | **V1.3 K2 已消费**（版本号、升级按钮＋确认、卸载候选预览、Node 冲突提示全部接上） |
| `get_tool_installation_reports` | **K2 返工已消费**——它是 `needs_confirmation`／`unmanaged` 的唯一来源，升级确认的触发条件只能从这里取（原先误以为 updates＋prepare 足够，见下方返工节） |
| `probe_tool_installations` | **仍未消费**——留作将来做「冲突标记／锚定升级命令」时用 |
| `get_claude_desktop_status` / `get_agy_desktop_status` / `get_dsh_desktop_status` / `restart_desktop_app` | 未做 |
| `InstallCommandsDialog`（安装方式选择）、`ManualUninstallDialog`（无法自动卸载时的手工指引） | 未做 |
| `checkUpdates` 更新检查 | **V1.3 K2 已消费**（工具行「检查更新」按钮同时重取 versions 与 updates 两条）。`lastChecked` 时间戳未做（本端不落盘检查时间） |
| `settings.appOrder` 拖拽排序、`orderAppIds` | 未做（按 catalog 固定顺序） |
| 简介字段 | 上游 zh.json `apps.*` 只有显示名没有简介，故卡片用能力位摘要代替，不造假 |

`setVisible` 的 save_settings 只回传 `{visibleApps}`：**已核实安全**——backend
`AppSettings` 各字段带 `#[serde(default…)]`（settings.rs:530 起，`visible_apps` 为
`Option + default`），且 host `save_settings` 走 `merge_settings_for_save(settings, &existing)`
（host/mod.rs:727 附近）与现存设置合并，部分更新不抹其他键。

## 挂载方式

外壳挂路由：`import PagesApps` 后 `AppsPage { anchors.fill: parent; onAppRequested: … }`，
或 `Qt.resolvedUrl("../pages/apps/AppsPage.qml")`。`onAppRequested` 建议接
AppShell.pageSourceFor 已有的 `app:<appId>` 约定。根为 Item，自带工具行。
i18n：内置中文，不接外部翻译函数。

## 验证状态

- qmllint（Qt 6.11.1，同款参数）：**0 Error / 19 Warning**，全部 `[missing-property]`
  （PrismQML 缺 `.qmltypes`；token 已对照 `PrismEnums/*.qml` 核实存在）。
- node 冒烟：get_settings 19 项全 true ✓、save 后 codex=false 且他项保留 ✓、
  坏参数拒绝 ✓、内嵌 19 id 与 catalog APP_IDS 逐一相等且同序 ✓。
- **未验证**：真实窗口渲染；真实 backend 端到端点击开关后 get_settings 回读。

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

### Apps 页人工验收步骤

| # | 操作 | 预期 |
|---|---|---|
| A1 | 打开 Apps 页 | 19 个应用卡片网格，每张显示名称、AppId、能力位摘要、「侧栏中/已隐藏」标记 |
| A2 | 搜索框输入 | 按名称/AppId 过滤 |
| A3 | 点卡上「侧栏中/已隐藏」标记 | 标记翻转并保存；重进页面仍保持（get_settings/save_settings） |
| A4 | 逐个隐藏到只剩一个 | 最后一个不可再隐藏 |
| A5 | 点卡片本体 | 发出 appRequested(appId)；外壳应切到该应用供应商页（需 shell 路由配合） |
| A6 | 「刷新」 | 重取设置，开关状态与磁盘一致 |

#### 资源

随包：`AppsPage.qml` / `mock.js` / `qmldir`。应用目录（19 项含能力位）已内嵌在 QML 中，
不读 `shared/catalog/appSpecs.json` ⇒ 发布包不需要 shared/ 目录。

---

## V1.3 H 批：桌面版接入状态（2026-12-25 已实施；CLI 首选同日按极简原则收回）

决策层 data 规划 A 类 apps 落点的两条（docs/UI_COVERAGE.md:158
「apps（2）：get_preferred_tool_installation、is_desktop_app_installed」）。

### 命令注册状态（grep backend/src/host/mod.rs 核实）

| 命令 | 注册 | 位置 | 处置 |
|---|---|---|---|
| is_desktop_app_installed {app, workbuddyEdition?} → bool | ✅ reg! | :902-905 → args.rs:341-344 camelCase；commands/config.rs:171-186（只接受 workbuddy/zcode） | **已接** |
| get_config_status {app, workbuddyEdition?} → {exists,path} | ✅ reg! | :559-562 → config.rs:1413-1418 | **已接**（connected 判定的另一半，上游 getDesktopAppStatus 同两条并发） |
| get_preferred_tool_installation {tool} → PreferredToolInstallation | ✅ reg! | :1096-1099 → commands/misc.rs:2903-2912 | **本批不接**（2026-12-25 指挥官收回，见下「极简收回」） |
| set_preferred_tool_installation {tool, path, enabled?} | ❌ 未注册 reg! | settings.ts:456-462；commands 层有实现 | **本批不接**；也**不加进 backend 注册清单**（指挥官 2026-12-25 决定） |
| list_tool_installations / run_tool_lifecycle_action | ❌ 未注册 | lib.rs 挂载在、host reg! 缺失 | 未接（安装/升级列表整块属 B 类面板） |

### 上游语义出处

| 内容 | 上游文件:行 |
|---|---|
| getDesktopAppStatus（connected=config.exists、installed=connected\|\|appFound、appFound=本体在） | hooks/useAppDisplayOrder.ts:26-48 |
| ZCode 行渲染（connected→「已接入」否则 notConnectedLabel；安装按钮仅 !installed 时） | components/apps/AppsPage.tsx:643-664、:635-640 |
| CLI 首选取数门槛（!usesWsl && (expanded \|\| isToolPresent)；staleTime 30s、retry false） | AppsPage.tsx:1198-1206 |
| selectPreferred（set{path,enabled:true}；onSuccess setQueryData；onError cliPreferenceFailed＋原文） | AppsPage.tsx:1207-1224、:2053-2067 |
| tool_uses_cli_preference 白名单（claude/codex/grok/opencode/openclaw/pi/mcode/agy/qoder/qodercn） | src-tauri/src/commands/misc.rs:2866-2878 |
| TOOL_NAMES 全集（18 项，含 qodercn） | components/apps/useToolManagement.ts:73-93 |

### 本端实现与偏离说明

- AppsPage.qml 新增：`desktopStatus`/`cliPreference` 两张表、`loadDesktopStatuses()`
  （对 workbuddy/zcode 并发 get_config_status＋is_desktop_app_installed，两条都失败
  则不画状态行——与上游 isPending 期一致）、`loadCliPreferences()`（对白名单十个 tool
  逐条查询，`supported!==true` 或报错静默跳过＝上游 query enabled/retry:false 的等价）、
  `enableCliFor(tool,path)`；卡片上 WorkBuddy/ZCode 两卡显示「已接入/未接入」。
  onCompleted 与 onVisibleChanged 各拉一次（对齐上游挂载即查＋切回重取）。
- **偏离 1**：上游 installed/appFound 三态里，「应用本体没装但配置文件在」会显示
  「未检测到」（notDetected 分支只在 section==="notInstalled" 时用）；本端卡片无
  安装区块，只有 connected 与否两种可见状态 → 用 desktopConnected/
  desktopNotConnected 二态，notDetected 键未使用。
- **极简收回（2026-12-25 指挥官裁决）**：CLI 首选整块（`loadCliPreferences` /
  `enableCliFor` / `cliPreference` 表 / Toast 实例 / mock 两条与三个钩子 / 相应断言）
  已删除——上游它的落点是每个安装行的「启用 CLI」按钮，本端没有安装行
  （list_tool_installations 未注册），留着函数没有触发点，属"以后可能用"的代码。
  **待安装列表面板（B 类）时一并接**，届时读＋写两条一起上。
- i18n：appsPage.desktopConnected/desktopNotConnected/cliPreferenceFailed/notDetected
  四键均已在词典核验存在，无自造文案。

### mock（mock.js）

fixture：workbuddy 配置文件在但本体未装、zcode 两者都在（覆盖 installed 的两种组合）。
新增两条命令注册（get_config_status / is_desktop_app_installed）与四个钩子
（setConfigStatusError/setDesktopInstalledError/setDesktopInstalled/setConfigExists）。

### 验收条目（A7–A10，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| A7 | mock fixture 默认状态 | 打开 Apps 页观察 WorkBuddy / ZCode 卡片 | WorkBuddy 显示「未接入」（配置在但本体没探测到也仍显示未接入——本端二态，见偏离 1）；ZCode 显示「已接入」；其余卡片无状态行 | AppsPage.qml loadDesktopStatuses／卡片状态 Label |
| A8 | 任一状态命令失败（setConfigStatusError＋setDesktopInstalledError 同时置错） | 重进页面 | 该卡不显示状态行（未知态），页面其余功能正常 | loadDesktopStatuses 的双 null 早退分支 |
| A9 | CLI 首选相关代码已收回 | 检查页面/mock/冒烟 | AppsPage.qml 无 enableCliFor/cliPreference/get_preferred_tool_installation；mock.js 无这两条注册；冒烟断言其确已移除 | 冒烟 H 区块「CLI 首选两条 mock 已随 enableCliFor 一并移除」 |
| A10 | 任意 | qmllint＋node 冒烟 | AppsPage/ProvidersPage/ProviderCard 0 Error（AppsPage 且 0 警告）；冒烟 217 ok / 0 fail | tests/smoke/smoke-v13-abatch.mjs V1.3 H 区块 |

### 验证状态

qmllint AppsPage.qml **0 Error 且 0 警告**；providers 两文件 0 Error（类别仅既有
[missing-property]）。node 冒烟 **217 ok / 0 fail / exit 0**（CLI 首选收回后由 224
降至 217，减的是那七条相关断言）。
未验证＝真实窗口渲染与真实 backend 端到端。

---

## CLI 安装面板方案（2026-12-25 提案，待批）

对应上游「应用」页每个工具行下方的安装列表面板：一处安装一行，显示来源／路径／
版本／是否默认／是否被禁用，并可就地升级或卸载；多处安装时用下拉框选 CLI 首选。
本节只做方案，未写代码。

### 一、上游面板语义（逐条对源码）

**面板结构**（`components/apps/AppsPage.tsx:1164` 起的 `ToolRow`，安装列表段在
`:1927-2085`）：

| 区块 | 上游位置 | 显示什么 |
|---|---|---|
| 工具行副行 | :1688-1700 | 忙时把副行换成进度：`queued` → 「排队中，等前一个应用完成」；`running` → 已用时间＋命令最新一行输出 |
| CLI 版本选择器 | :1543-1607、:1908-1913 | 仅当 `policy.supported` 且（已有显式首选 或 合格副本 >1 或 有官方捆绑版）才出现；选项 = 「自动」＋（可选）「Official」＋失效的旧首选＋各合格副本（同渠道重名时副标显示路径） |
| 选择说明 | :1502-1526 | 一句 `role="status"` 文案，按 `policy.selection` 分七态：automatic / explicit / bundled / unavailable / disabled / ambiguous / unknown |
| 安装行 | :1930-2075 | 每行：来源徽章（ToolInstallRow）＋版本；Desktop 托管行加「随桌面版更新」；**首选行**加「默认」胶囊（:1991-1995，条件 `explicitSelection && 命中 selectedCopy/官方`）；被禁用的行加「已禁用」Pill（:1996）；下一行等宽字体显示完整路径；再下是「有新版本 x.y.z」、`--version` 报错、Node 版本不满足升级三类提示 |
| 行内动作 | :2018-2068 | Desktop/official 来源的行无动作；其余行：有升级计划→「升级」；只有新版本但无计划→「手动更新」；该行被禁用且 policy 支持→「启用 CLI」（`set{path, enabled:true}`）；最后始终有「卸载」 |

**生命周期动作只有三种**：`install` / `update` / `uninstall`
（`lib/api/settings.ts:376-395` 的 `runToolLifecycleAction(tools, action, …)`）。
「手动更新」（`appsPage.manualUpdateGuide`）不走命令，只打开 `ManualUninstallDialog`
式的命令提示窗。「修复安装」（:2124-2132）也是 update 的一种入口。

**动作确实跑子进程**：`run_tool_lifecycle_action` 在 `commands/misc.rs:1463` 起，
经全局串行锁 `TOOL_LIFECYCLE`（:539）排队，然后 `run_with_progress`
（`commands/tool_lifecycle_progress.rs:108-152`）spawn 真子进程，逐行读 stdout/stderr、
清洗终端控制序列、150 ms 节流上报（`OUTPUT_THROTTLE`，:20），单行截断 200 字符
（`MAX_LINE_CHARS`，:17），命令结束前补发最后一行。

**进度与输出展示**：事件名 `tool-lifecycle-progress`
（`commands/tool_lifecycle_progress.rs:15`），payload
`{ tools: string[], stage: "queued"|"running"|"output", line?: string }`
——Rust 侧 `#[serde(rename_all = "camelCase")]`（:34-40）故键名为 camelCase，
而 `tools`/`stage`/`line` 本身单词无变化。上游消费点
`useToolManagement.ts:342-376`（`applyToolProgressEvent`＋`listen`），
`stage:"output"` 只覆盖 `line` 不改阶段。

**确认框**：两处，都不是命令自带的。
① 升级：`ToolUpgradeConfirmDialog`（AppsPage.tsx:1064-1069；组件
`settings/ToolUpgradeConfirmDialog.tsx`）——由 `probe_tool_installations` 的
`needs_confirmation`／`confirmation_token` 触发（useToolManagement.ts:2102-2131），
确认后把预览里的 `confirmation_token` 作为 `confirmedUpdate` 回传。
② 卸载：`ToolUninstallConfirmDialog`——先调 `prepare_tool_uninstall(tool)`
取候选（`ToolUninstallCandidate[]`，带 `plan` 或 `unavailable_reason`），
选一处后把该 `plan` 作为 `uninstallPlan` 回传（AppsPage.tsx:1037-1049）。
另有「手动卸载」出口 `ManualUninstallDialog`（无 plan 时的兜底，:1028-1036）。

**失败处理**：
- 命令级错误：`toast.error(settings.toolActionFailed)` ＋原文；
  `"TOOL_ACTION_IN_PROGRESS"` 特判为 info（AppsPage.tsx:344-350）。
- 「命令成功但结果要人管」降级为 warning：版本未变 / 装了跑不起来 / 校验不完整 /
  卸载待核实（useToolManagement.ts:1868-1886）。
- 部分成功：warning ＋ 成败计数与失败明细（:1888-1905）。
- 忙时重复点击：前端 `busyTools` 直接吞掉（:1931-1933），不发第二次请求。
- 首选取值/设值失败：`toast.error(appsPage.cliPreferenceFailed)` ＋原文
  （AppsPage.tsx:1219-1222）。

### 二、四条命令的上游参数与返回形状

后端契约一律以 `backend/src` 为准（已 grep 核对，非猜测）。

**2026-12-25 第十九批后更新**：三条命令已全部注册（下表「注册状态」列已刷新），
逐字段核对结果见文末「V1.3 L 批」节。下表保留方案期原文以备追溯。

| 命令 | 注册状态 | 参数（JSON 键） | 返回 | 长任务？ |
|---|---|---|---|---|
| `list_tool_installations` | ❌ host/mod.rs **无 reg!**（实现在 commands/misc.rs:2838，lib.rs 已挂 Tauri） | `{ tools: string[] }` | `ToolInstallationOverview[]`：`{ tool, installs: [{path, source, is_path_default}], is_wsl, desktop_installed?（仅 macOS） }`。**无 rename_all ⇒ 全 snake_case**（misc.rs:2824-2832、tool_discovery.rs:2983-2988；上游 settings.ts:562-574 同名同形） | 每工具一个 `spawn_blocking`（开登录 shell / `where`），并发但**不跑 `--version`**（:2836 注释明说），典型 <1 s |
| `get_preferred_tool_installation` | ✅ mod.rs:1096 | `{ tool }` | `PreferredToolInstallation`：`{ supported, bundled_available, path, disabled_paths, disabled_real_paths, selected_path, selected_real_path, selection }`，字段名 snake_case（struct 无 rename_all，misc.rs:2902-2912；`selection` 枚举自带 `rename_all="snake_case"`，:2890-2899） | 纯配置读＋一次 `spawn_blocking`，快 |
| `set_preferred_tool_installation` | ❌ **无 reg!**（misc.rs:2987） | `{ tool, path: string\|null, enabled?: bool }` | 同上 `PreferredToolInstallation`。校验三条：未知 tool → `Unsupported tool`；`enabled` 有值而 `path` 为空 → `Select an installation…`；改路径时要求该环境支持 CLI 偏好且该路径可执行（:2988-3010） | 写设置＋一次枚举校验，快 |
| `run_tool_lifecycle_action` | ❌ **无 reg!**（misc.rs:1463） | `{ tools: string[], action: "install"\|"update"\|"uninstall", wslShellByTool?, uninstallPlan?, updatePlan?, confirmedUpdate?, installMethod? }`——顶层 camelCase，嵌套 `WslShellPreferenceInput`/`ToolUninstallPlan`/`ToolUpdatePlan` 各自 camelCase（:406-413、:541-550、:581-591），`installMethod` 值为 kebab-case 枚举串（curl/homebrew/powershell/cmd/npm/npm-legacy/npm-modern/pnpm/pnpm-build/yarn/bun，:761-774） | `Result<(), String>`，**无返回值**，成败只由 reject 表达 | **是**。全局串行锁＋真子进程，数十秒到数分钟；进度靠 `tool-lifecycle-progress` 事件 |

`install_method` 的额外约束（:1471-1478）：给了它就**只能单工具、且不得同时给
confirmedUpdate/updatePlan/uninstallPlan**；Windows ARM64 上 qoder/qodercn 直接报错；
终端类安装方式还要与用户偏好的终端匹配（:1495-1500）。

### 三、需要哪些事件机制

- **`tool-lifecycle-progress`**：这是唯一的流式通道，也是本面板必需的——没有它，
  用户在数十秒里只看到一个转圈。上游走 Tauri `listen`；本端 QML 侧应走
  `Api.onEvent("tool-lifecycle-progress", …)`（`qml/lib/api.js:145-156` 已有），
  与 sessions 页 `session-index-status` 同一套写法（SessionsPage.qml:177-189 的
  订阅／解绑模式可直接照搬）。
- **但它当前发不出来**：Rust 侧用 `ToolLifecycleProgress::from_app(app, …)`
  经 `app.emit(...)` 推送（tool_lifecycle_progress.rs:49-72），需要 `tauri::AppHandle`；
  headless 的 `AppCtx` 里没有 AppHandle（host/ctx.rs:19-33，注释 :5 明说
  「不调 set_app_handle」），所以命令签名 `run_tool_lifecycle_action(app: AppHandle, …)`
  （misc.rs:1463-1471）在 host 层**目前无法直接调用**。两条可行路：
  ① 后端把 sink 换成 `host::emit_event("tool-lifecycle-progress", payload)`
     ——与 `sync_session_index` 完全同构（mod.rs:1528-1533 的先例），
     未注入 emit_event 时 `Ok(false)` 静默丢弃、命令照常执行；
  ② 保留 `with_sink`（tool_lifecycle_progress.rs:145）注入自定义回调。
  两者都是**后端会话的活**，QML 侧只需按事件名订阅并容忍「收不到」。
- **不需要 Channel**：本面板无二进制/大流量数据，与 V1.3 I 批正文搜索同理，
  单个字符串事件足够。

### 四、阻塞点（须后端先做，否则只能全 mock）

> **2026-12-25 第十九批后：第 1 条已解除。** 三条命令均已注册，
> `tool-lifecycle-progress` 也已改走 B4 `emit_event`（详见文末「V1.3 L 批」节）。
> 第 2 条仍然成立。

1. ~~`list_tool_installations` / `set_preferred_tool_installation` /
   `run_tool_lifecycle_action` 三条 host reg! 全缺~~ —— **已注册**
   （mod.rs:1105-1108 / :1109-1114 / :1115-1128）；第三条的 AppHandle→emit_event
   改造也已落地（`ProgressFactory::Headless` sink，misc.rs:1484-1512）。
2. 若要真实版本与升级/卸载计划，还需要 `get_tool_versions`、
   `get_tool_installation_updates`（或 `probe_tool_installations`）、
   `prepare_tool_uninstall` 三条，目前仍全部未注册
   （docs/backend/INVENTORY.md:95-114「杂项(工具发现/更新/窗口等)」表）。
   **只做四条命令的话，面板能列出「装在哪几处、来源是什么、默认哪处」，
   但拿不到版本号、升级计划与卸载预览**。

### 五、建议范围与改动量估算

按指挥官给的四条命令为边界，提议分两级，请挑一级批准：

**最小版（推荐，只用已点名四条）**——一个 `CliInstallList.qml` 组件＋mock：
- 每工具一个可展开区块：`list_tool_installations` 列出的每处安装一行，
  显示来源徽章（`INSTALL_SOURCE_LABELS` 映射，上游 ToolInstallRow.tsx:5-27，
  22 个 source → 中文名，本端 zh.json 有对应键）、完整路径、「默认」标记。
- CLI 首选下拉：读 `get_preferred_tool_installation`、写
  `set_preferred_tool_installation`；`supported=false` 或 WSL 工具不显示（对齐上游
  `preferredEnabled` 判据 AppsPage.tsx:1198-1199）。选项文案取
  `appsPage.cliVersionChoice`／`common.auto` 等既有键（已在
  shared/locales/prismqml/zh_CN.json 核实存在，无自造文案）。
- 卸载按钮 → 仓库内 `Components.ConfirmDialog`（`qml/components/qmldir:7` 导出，
  接口 level/title/message/onConfirmed/onDismissed，SessionsPage.qml:1573-1590 已有
  同款用法）→ `run_tool_lifecycle_action(tools:[tool], action:"uninstall")`。
  **无 plan 版**：不做候选预览（那要 `prepare_tool_uninstall`），失败原文 toast。
  注：`Fluent.ConfirmDialog`（PrismQML qmldir:235）也可用，但仓内既有用法与
  `Theme.I18n` 插值都绑在 `Components.ConfirmDialog` 上，沿用后者省一层适配。
- 进度：订阅 `tool-lifecycle-progress`，行内显示「排队中」／最新一行；
  事件收不到时退化为无进度的忙态（不阻塞功能）。

估算：新增 `CliInstallList.qml` ≈220-280 行、`AppsPage.qml` 挂载改动 ≈30 行、
`mock.js` 新增 4 条注册＋约 6 个钩子 ≈90 行、冒烟新增断言 ≈30 条、README 验收条目
A11-A16。**合计约 400 行代码级改动**，单批可完成；实施难度 4-6 h，风险中
（三条命令未注册 ⇒ 上线即 mock 驱动，真实端到端仍未验证）。

**完整版（再加探测族三条）**——额外给出版本号、升级/卸载确认框、Node 版本冲突提示：
再加 `get_tool_versions` + `get_tool_installation_updates` + `prepare_tool_uninstall`
三条消费、两个确认对话框、`confirmedUpdate`/`uninstallPlan` 回传与
「命令成功但需人管」的降级提示。估算再 +450 行、+6-8 h，且依赖后端多注册三条
重探测命令（每条都跑子进程）。建议**另立一批**，不与前一级混做。

### 六、已知偏离预案（实施时照此声明）

- 上游安装行的「随桌面版更新」「有新版本」「Node 冲突」三类提示，最小版没有数据来源
  （需探测族），故不画，不以假数据充数。
- 上游「升级」按钮依赖 `update_plan`；最小版只有「卸载」与「启用 CLI」两个动作，
  升级留到完整版。
- 上游按 `ToolUninstallCandidate.plan` 做候选选择；最小版直接卸默认那一处，
  并在确认框文案里点明「卸的是 PATH 默认命中的那处」，避免用户误以为可选。
- 进度事件在 emit_event 未改造前必然收不到，行内只显示忙态转圈；这是已知的
  「先接后通」状态，与 sessions 页 sync_session_index 落地铁律相同。

---

## V1.3 K 批：CLI 安装面板最小版实施记录（2026-12-25 已实施）

指挥官批准最小版（列出安装／选首选／启用 CLI／卸载＋进度事件），并告知
AppsPage.qml 的两个 `Component.onCompleted` 已由指挥官合并为一个（:121-125，保留带
`loadDesktopStatuses` 的那个）——动工前已读当前文件确认，本批未再动那一段。

### 新增与改动文件

| 文件 | 性质 | 内容 |
|---|---|---|
| `cliInstall.js` | **新增**（`.pragma library`） | 面板的全部纯函数：来源标签表、白名单、显示名、禁用判定、合格副本、下拉选项表、说明句、进度折叠、耗时文案、卸载文案、卡片模型汇总。ES5-only |
| `CliInstallSection.qml` | **新增** | 一个工具的安装面板：取数、行渲染、首选下拉、启用/卸载按钮、进度行、确认框 |
| `AppsPage.qml` | 改 | 加 `import "./cliInstall.js" as CliTools`、`installPanels` 展开态、`qoderEditionSetting`/`languageSetting` 与 `toolIdOf(appId)`、`toggleInstallPanel()`；每张卡加「管理」按钮与展开后的面板实例；卡片高度加上面板高度 |
| `mock.js` | 改 | 四条命令的 mock ＋ fixture ＋ 八个钩子（见下） |

### 实现要点与出处

- **键名全按 snake_case 读**：三个返回 struct 在 backend 都没有 `rename_all`
  （misc.rs:2824-2832 / tool_discovery.rs:2982-2988 / misc.rs:2902-2912），序列化键就是
  Rust 字段名原样。`is_path_default`、`disabled_paths`、`selected_path`、`selection`
  等一律按下划线读，QML 侧不存在 camelCase 变体。冒烟有专门断言钉住这点
  （「顶层键全为 snake_case」「installs 项键全 snake_case」「读返回值不用 camelCase 键名」）。
- **appId → toolId**：只有 qoder 一名的多工具。`toolIdOf()` 照上游
  `config/qoder.ts:7-22`：设置里 `qoderEdition`（取值 lowercase `"global"`/`"cn"`，
  backend settings.rs:30-35）优先；缺省时中文界面走 qodercn、其余走 qoder。
  claude-desktop / workbuddy / zcode 三个纯桌面应用返回空串 ⇒ 不发探测、不给「管理」按钮
  （它们的 `get_preferred_tool_installation` 恒回 `supported:false`，画出来只有一句
  「无可用 CLI」）。
- **展开态按卡片逐个记**（`installPanels[appId]`），与上游 `expanded[tool]`
  （useToolManagement.ts:689-691 是 `Partial<Record<ToolName, boolean>>`）同构。
- **面板入口用卡片上的「管理」按钮**：上游把它放在 more 菜单里
  （AppsPage.tsx:2140-2152），本端卡片网格没有那个菜单容器，故直接做成卡上按钮。
- **进度**：订阅 `tool-lifecycle-progress`，`Component.onDestruction` 解绑
  （照搬 SessionsPage.qml:177-189 的写法）。阶段语义逐条对应上游
  useToolManagement.ts:342-366——queued 清空整条进度、running 重置 startedAt、
  output 只覆盖 line。事件收不到时退化为 `ProgressRing` 转圈（无事件＝无文案）。
- **`TOOL_ACTION_IN_PROGRESS` 特判为 info**（AppsPage.tsx:344-350），其余错误
  error toast ＋原文。

### 已知偏离（相对方案第六节，实施中新增两条）

1. **`real_path` 不参与禁用判定**。上游 `isCliDisabled` 还比对 `real_path`
   （AppsPage.tsx:1302-1308），但 `list_tool_installations` 只回
   path/source/is_path_default（tool_discovery.rs:2982-2988），拿不到真身 ⇒ 用软链真身
   禁用的情形检测不到。
2. **「所有 CLI 均已禁用」在本端会落到单数文案——这是数据不足的限制，不是期望行为**。
   上游那支数的是 `cliCopies`（全部非托管副本，含被禁用的），本端手上只有
   `eligibleCopies`（被禁用的恰恰已被剔掉）⇒ 单处安装全禁用时只显示「CLI 已禁用」。
   要还原上游文案需要能拿到全部副本，即依赖 probe 族的命令；补齐后应改这里，
   冒烟那条断言记录的是当前输出而非目标行为。
3. **`runnable` 无法用于过滤合格副本**。上游 `eligibleCopies` 还要求 `install.runnable`
   （AppsPage.tsx:1309-1311），那是 probe 族才有的字段 ⇒ 跑不起来的那处仍会出现在下拉里。
4. **`bundledAvailable` 少了 desktop 前半个条件**。上游是
   `desktop && policy.bundled_available`（AppsPage.tsx:1312），本端没有桌面版探测 ⇒
   只按 `bundled_available && 有合格副本` 画 Official 选项。
5. **升级按钮与版本/Node 提示不画**（方案第六节原有），卸载无候选预览（同上）。

### mock（mock.js）

fixture 造出三种真实情形覆盖全部分支：claude 两处安装且其中一处被禁用（同时出现
「默认」胶囊、「已禁用」Pill、「启用 CLI」按钮）、codex 单处安装且 selection=automatic
（只画行不画下拉）、opencode 为 WSL 工具（`get_preferred_tool_installation` 根本不发）。
四条命令注册 ＋ 八个钩子：`setListInstallError` / `setGetPreferredError` /
`setSetPreferredError` / `setLifecycleError` / `lastLifecycleAction` /
`resetLifecycleCalls` / `installLocationsOf` / `setInstallLocations` /
`setToolIsWsl` / `policySnapshot` / `resetInstallations`。
`_policyFor` 按 backend `preferred_tool_installation`（misc.rs:2914-2976）的判定顺序拼
selection，`_applyPolicy` 复刻三条校验文案（Unsupported tool / Select an installation…）。

### 验收条目（A11–A18，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码/测试位置 |
|---|---|---|---|---|
| A11 | mock fixture 默认状态 | 点 Claude 卡的「管理」 | 列出两处安装，npm 那处标「默认」，curl 那处标「已禁用」并带「启用 CLI」按钮；两处都有「卸载」 | CliInstallSection 行渲染；冒烟「buildCardModel 汇总行」 |
| A12 | 同上 | 点 Codex 卡的「管理」 | 只列一行 homebrew 安装，**不出现**「使用版本」下拉（单处且无显式首选） | `showSelector` 条件；冒烟「空 installs ＋无策略 ⇒ 空态不画下拉」 |
| A13 | 点 OpenCode 卡的「管理」 | — | 不发 `get_preferred_tool_installation`（is_wsl 跳过） | `loadPolicy` 的 is_wsl 早退；冒烟「WSL 工具 supported=false」 |
| A14 | Claude 卡展开 | 在下拉里选一处 | 调 `set_preferred_tool_installation {tool, path}`，成功后该行打「默认」胶囊 | `selectPreferred`；冒烟「显式首选 ⇒ selection=explicit」 |
| A15 | 选「自动」 | — | 传 `{tool, path: null}`，回到自动命中 | 同上；冒烟「path:null ⇒ 回到自动」 |
| A16 | 任一被禁用的安装行 | 点「启用 CLI」 | 调 `{tool, path, enabled:true}`，该行的「已禁用」消失 | `selectPreferred(path,true)`；冒烟「enabled=true 后该路径不在 disabled_paths」 |
| A17 | 点某行「卸载」→确认 | — | 弹确认框（正文点名工具与目标路径），确认后调 `run_tool_lifecycle_action {tools:[tool], action:"uninstall"}`；失败原文 toast，`TOOL_ACTION_IN_PROGRESS` 走 info | `requestUninstall`/`runUninstall`；冒烟「卸载动作传 action: uninstall」「TOOL_ACTION_IN_PROGRESS 原样上抛」 |
| A18 | 任意 | qmllint＋node 冒烟＋JS 门禁 | AppsPage/CliInstallSection **0 Error**（类别仅既有 `[missing-property]`，21 / 65 条）；冒烟 **403 ok / 0 fail / exit 0**；`node tools/check-qml-js.mjs` 0 违规 | `tests/smoke/smoke-v13-abatch.mjs` V1.3 K 三个区块 |
| A19 | providers mock 的 `_unreadable` 已上移 | 检查 providers/mock.js 源码顺序＋调一次 delete_provider | `_unreadable` 的声明行号排在全部读取点之前；`delete_provider({app:"claude",id:"bad-row-1"})` 仍回 `{clientConfigChanged:false}` | 冒烟 V1.3 H 区块「_unreadable 声明排在全部读取点之前」「delete_provider 命中不可读坏行 ⇒ clientConfigChanged:false（行为未变）」 |

### ES 语法自查（指挥官交代的教训）

`.pragma library` 的 .js 由 QML 引擎按 QML-JS 子集求值，而 qmllint 不检查它——shell
刚在 exportMarkdown.js 修过同类问题（`docs/STATUS.md:151`：ES export ×24、对象/数组展开
×9、逻辑赋值 `??=` ×1）。**仓内已有现成门禁 `tools/check-qml-js.mjs`**（shell 同批新增），
它扫「被 QML import 的 .js」并按实测矩阵报违规——其判定是逐特性真机跑出来的，与直觉不同：
**不支持** ES import/export、对象展开 `{...o}`、`??=`/`||=`/`&&=`、async 函数；
**支持** 数组展开 `[...xs]`、实参展开、`?.`、`??`、默认参数、解构默认值、getter/setter、
计算键、方法简写、模板字符串、箭头函数、class、for-of、Promise。

本批新增的两个 .js 全部只用 `var` / `function` / 字符串拼接，未碰上述任何一项；已跑门禁：

```powershell
node tools/check-qml-js.mjs --verbose
```

输出「被 QML import 的 .js：17 个 / 干净：0 项违规」，`--verbose` 清单里能看到
`qml/pages/apps/cliInstall.js ← AppsPage.qml, CliInstallSection.qml` 确实被扫到。
另在冒烟里加了八条正则断言逐类扫这两个文件（ES import/export、箭头函数、展开运算符、
逻辑赋值、空值合并、class、async/await、模板字符串），门禁与本会话各有一道保险。

### 验证状态

qmllint：AppsPage.qml 与 CliInstallSection.qml **0 Error**，警告类别只有既有
`[missing-property]`（AppsPage 21 条、CliInstallSection 65 条，全是 PrismQML 缺
`.qmltypes` 导致的 token 查找失败，与仓内基线同类）。
node 冒烟：**403 ok / 0 fail / exit 0**；`node tools/check-qml-js.mjs`：**0 项违规**。
未验证＝真实窗口渲染与真实 backend 端到端。（三条命令已于第十九批注册，见文末
「V1.3 L 批」；端到端仍需真机跑一轮，本会话无 cargo 授权。）

### 追加小修（2026-12-25 指挥官转达的真机告警）

ui-verify 真实窗口报 `pages/providers/mock.js:183 _unreadable used before declaration`。
`_unreadable` 声明在 `installMock` 尾部（原第 303 行），而 `delete_provider`（:183）
与 `get_unreadable_providers`（:326/:327）都读它。已把声明挪到 `installMock` 开头
（现 :138），行为不变——挪后 `delete_provider({app:"claude",id:"bad-row-1"})` 仍回
`{clientConfigChanged:false}`。

**判据差异记一笔**：`var` 的「声明前使用」在 V8 里只是 hoist 成 `undefined`、不报错，
所以 node 冒烟与 `_scratch/probe-decl-order.mjs` 三形态探针都复现不出这条告警；
真 QML-JS 引擎会警告。⇒ **这类问题只能靠真机或源码顺序断言发现**，冒烟里因此加的是
「声明行号排在全部读取点之前」的顺序断言（A19），不是行为断言。

同类扫描（本会话归属的全部 `.js`，含 apps/auth/mcp/prompts/providers/sessions/settings/skills/tray）：
`installMock` 直接子级的 `var` 共 4 个——providers 的 `_unreadable`（已修）、
sessions 的 `_usage@141`／`_streams@171`／`_nativeOnlyProviders@376`，后三者声明都在各自
读取点之前，无同类问题。各 mock 模块级 `var`（如 apps 的 `_configExists`、skills 的
`_repos`）虽然行号排在 `installMock` 之后，但读取全部发生在闭包被调用时，而调用晚于
整个模块求值完成 ⇒ 不构成同类问题。

---

## V1.3 L 批：三条命令的真实契约核对（2026-12-25 backend 第十九批落盘后）

指挥官通知第十九批已写入 `backend/src`（`list_tool_installations` /
`set_preferred_tool_installation` / `run_tool_lifecycle_action` 三条注册，
外加 `get_config_dir` 改按 app 返回裸 string）。本节是逐字段核对结果。
**结论：QML 与 mock 零改动**——四条命令的入参键名、返回字段名、事件 payload
三方（backend Rust ↔ 我的 QML/mock ↔ 上游 TS）完全一致。

### 核对表

| 项 | backend 实况（文件:行） | 我的 QML/mock | 上游 TS | 判定 |
|---|---|---|---|---|
| `list_tool_installations` 入参 | `args::ToolListArgs{ tools }`，`rename_all="camelCase"`（args.rs:521-526）；单词 `tools` 两种命名同形 | `{ tools: [tool] }`（CliInstallSection.qml:95） | settings.ts:447 同 | ✅ 一致 |
| ↳ 返回 | `ToolInstallationOverview`（misc.rs:2897-2905）**无 rename_all ⇒ snake_case**；`ToolInstallLocation`（tool_discovery.rs:2983-2988）同 | 读 `entry.tool` / `installs[].path` / `.source` / `.is_path_default` / `overview.is_wsl`（cliInstall.js:308、CliInstallSection.qml:117） | settings.ts:562-574 同名同形 | ✅ 一致 |
| `get_preferred_tool_installation` 入参 | `args::ToolInstallationArgs{ tool }`（args.rs:502-507） | `{ tool }`（:115） | settings.ts:453 | ✅ 一致 |
| ↳ 返回 | `PreferredToolInstallation`（misc.rs:2975-2985）无 rename_all ⇒ snake_case；`selection` 枚举自带 `rename_all="snake_case"`（:2963-2973）⇒ 值为 `automatic`/`explicit`/`bundled`/`unavailable`/`disabled`/`ambiguous`/`unknown` | 读 `supported` / `bundled_available` / `path` / `disabled_paths` / `selected_path` / `selection`（cliInstall.js:103/146/183/198/218/294-320） | settings.ts:507-524 同名同形 | ✅ 一致 |
| `set_preferred_tool_installation` 入参 | `args::SetPreferredToolArgs{ tool, path?, enabled? }`（args.rs:528-538） | `{ tool, path }` ＋ 按需 `enabled:true`（:126-128）；`path:null` 表「回到自动」 | settings.ts:461 `{ tool, path, enabled }` | ✅ 一致 |
| ↳ 校验文案 | `Unsupported tool` / `Select an installation to change its status.` / `This environment does not support a CLI preference.`（misc.rs:3063-3073） | 不解析文案，只 toast 原文 | 同 | ✅ 一致 |
| `run_tool_lifecycle_action` 入参 | `args::RunToolLifecycleArgs`（args.rs:540-558）顶层 `rename_all="camelCase"`；嵌套 `WslShellPreferenceInput` camelCase（misc.rs:406-413）、`installMethod` kebab-case（:760-762） | 只发 `{ tools:[tool], action:"uninstall" }`（:148-151），其余五键全部省略（Args 侧均 `#[serde(default)]`） | settings.ts:386 同 | ✅ 一致 |
| ↳ 返回 | headless 入口 `Result<(),String>` → host 块 `.map(\|_\| Value::Null)`（mod.rs:1115-1128）⇒ QML 侧 resolve 到 `null` | `.then(function () {…})` 不读返回值（:152-156） | `Promise<void>` | ✅ 一致 |
| `tool-lifecycle-progress` payload | `ToolLifecycleProgressPayload`（tool_lifecycle_progress.rs:34-42）`rename_all="camelCase"`，但三字段本身单词无变化；`stage` 枚举值经 camelCase ⇒ `queued`/`running`/`output` | 读 `payload.tools` / `payload.stage` / `payload.line`，比对 `"queued"`/`"running"`（cliInstall.js:applyProgress、CliInstallSection.qml:81-88） | useToolManagement.ts:269-274 同名同值 | ✅ 一致 |
| 事件投递路径 | `ProgressFactory::Headless` sink → `crate::host::emit_event("tool-lifecycle-progress", …)`（misc.rs:1491-1506）；未注入 emit_event 时 `Ok(false)` 静默丢弃、命令照常执行 | `Api.onEvent("tool-lifecycle-progress", …)` ＋ `onDestruction` 解绑（:65-75） | Tauri `listen(...)` | ✅ 等价（B4 通道即我方 Channel 替代） |

### 本批核对中发现的一处文档与实现不符（报指挥官，未自行改 backend）

`docs/backend/INVENTORY.md` 第十九批「改动二」表格写：
「嵌套 `WslShellPreferenceInput`/`ToolUninstallPlan`/`ToolUpdatePlan` **各自 camelCase**」。
实测只有第一项是 camelCase：

- `WslShellPreferenceInput`（misc.rs:406-413）**有** `#[serde(rename_all = "camelCase")]`
  ⇒ 键为 `wslShell` / `wslShellFlag`。
- `ToolUninstallPlan`（misc.rs:541-550）**无** rename_all ⇒ 键为
  `real_path` / `wsl_distro`（snake_case）。
- `ToolUpdatePlan`（misc.rs:581-591）**无** rename_all ⇒ 键为
  `real_path` / `target_version`（snake_case）。

**这不是 bug，我方与上游都站在同一边**：上游 TS 的 `ToolUninstallPlan`
（settings.ts:534-541）与 `ToolUpdatePlan`（:497-505）本来就写
`real_path` / `wsl_distro` / `target_version`，即两侧同为 snake_case、彼此吻合。
错的只是 INVENTORY 那句话的描述。**本批不受影响**——我这条最小版只发
`{tools, action}`，两个 plan 键一个都不发；完整版做卸载预览与升级确认时才需要它们，
届时按 snake_case 读即可。

### 验证状态

- 四条命令的 mock 与 QML 调用点逐条比对上表，无需改动，故**未新增断言**。
- 全套门禁复跑：`check-decl-order` / `check-qml-js` / `check-i18n` 均 exit 0；
  冒烟 v13 **403 ok / 0 fail**、content-search、settings 均 exit 0。
- **仍未验证**＝真实窗口渲染与真实 backend 端到端。三条命令现已注册，可以真机跑了；
  但本会话没有 cargo 授权（AGENTS.md 硬约束：不跑 cargo、不打包），故端到端留给
  ui-verify / rust-host 侧执行。真机若报 QML TypeError 请指回本会话。

---

## V1.3 K2 批：CLI 安装面板完整版（2026-12-25）

把 K 批的最小版升到完整版。backend 第二十批已注册五条命令（mod.rs:1162／:1166／:1172／
:1176／:1181，注册总数 239）。**上一节「本批不做的」四项现在全部做完。**

### 数据契约（逐条核对 backend struct，非猜测）

三个返回结构的键名全部 snake_case——三个 struct 都**没有** `rename_all`，serde 默认就是
字段名原样（已逐个 Read 确认）：

| 命令 | 返回 | backend struct 出处 | 关键字段 |
|---|---|---|---|
| `get_tool_versions {tools?, wsl_shell_by_tool?}` | `ToolVersion[]` | misc.rs:152-171 | `name/version/latest_version/error/installed_but_broken/desktop_managed/env_type/wsl_distro/update_blocked_by_node{required,current}/manual_update_only` |
| `get_tool_installation_updates {tool, path?, include_latest?}` | `ToolInstallationUpdate[]` | misc.rs:593-601 | `installation/real_path/package_version/latest_version/update_blocked_by_node?/plan?` |
| `prepare_tool_uninstall {tool, wsl_shell_by_tool?}` | `ToolUninstallCandidate[]` | misc.rs:553-561 | **`#[serde(flatten)] install`** ⇒ 序列化后 ToolInstallation 的字段**摊平在候选顶层**，QML 拿不到 `install` 包裹层；外加 `plan?`/`unavailable_reason?`/`reinstalled_by_updater` |

上游同名同形：settings.ts:345-364（getToolVersions 内联返回类型）、:525-532
（ToolInstallationUpdate）、:583-588（ToolUninstallCandidate extends ToolInstallation）。

### 实施要点

| 项 | 落点 |
|---|---|
| 版本显示与三种提示 | ①当前版本＋有新版本（`appsPage.columnVersion`／`.newVersion`）；②`--version` 报错或装了跑不起来 → `installed_but_broken===true` 时给 `settings.toolActionInstalledNotRunnable`（**只在 installed_but_broken 为真时提示**，单纯取版本失败不打扰用户——上游 AppsPage.tsx:1339-1341 broken 的判据就是它）；③Node 版本不够 → `appsPage.updateNeedsNode{version,required,current}`，gap 优先取「默认那处安装」上报的（上游 copyNodeGap :1331-1333），取不到回退工具级那份 |
| 升级确认 | **触发条件＝report.needs_confirmation**（返工修正，见下节），与「有没有 plan」无关；plan 无论弹不弹框都照原样回传 `run_tool_lifecycle_action` 的 `update_plan` 键（后端是执行时在锁下重新校验的预览，INVENTORY 第二十批节明写 Display-only，QML 不得自行拼串）。被 Node 挡住或报告标记 unmanaged 的不给升级入口 |
| 卸载候选 | 先开对话框显示「正在检查安装…」，同时调 `prepare_tool_uninstall`；回来后按 `plan!==null && unavailable_reason===""` 分流成「可选」与「需手动」两组，可选的那些渲染成一排按钮供选择，选中后把该候选的 `plan` 原样回传 `uninstall_plan`。**只有一处可卸载时自动替用户选好**。prepare 失败则退回 K 批行为（不带 plan 直接确认），错误以 warning 呈现不打挂流程 |
| 两条联网命令的加载态 | `versionsLoading`/`versionsError` 与 `updatesLoading`/`updatesError` **各自独立**，各带一个乱序丢弃 seq；任一失败只显示自己那一行提示，面板其余部分（overview/policy 驱动的列表）照常渲染 |
| 「检查更新」按钮 | 两条一起重取；在途时禁用并显示转圈 |

**偏离说明（三处，均在代码注释标注）**：
1. **候选选择用一排按钮而非下拉**：`components/ConfirmDialog.qml` 只有 message/confirmText/
   level 三个内容属性、没有任意内容插槽，而上游 `ToolUninstallConfirmDialog` 是一整块可交互
   面板。放一排按钮是在既有约束下改动最小的做法（候选通常一到两处）。对话框基类有
   `default property alias bodyContent`（DialogBoxCore.qml:36），故这些子元素确实落在对话框
   体内而非外面——这点核实过，不是猜的。
2. **升级确认一次只回传一处的 plan**：上游批量升级本就逐工具调用
   （useToolManagement.ts:1307-1310「每个工具独立调用后端」），而本面板一个工具一张卡，
   故最多一处待确认；多处带 plan 时取第一处。
3. **K 批的 `_pendingInstallRow()` 删除**：它的用途是从 cardModel 里找用户点的那行来生成
   确认文案；现在候选来自 prepare_tool_uninstall、不再依赖 cardModel，故成为孤儿并清掉。

### 六个场景的覆盖方式（全部经 mock 注入 ＋ 纯函数真跑，不靠读代码断言）

| 场景 | 覆盖 |
|---|---|
| 有新版本 | K2-1…K2-5（buildUpdateModel 出列表、needs=true、版本对、正文行、mock 回同形状） |
| 已最新 | K2-6…K2-8（相等不进列表——**即使有 plan**；hasUpdate 四个边界：相等/本地未知/远端未知/两边都空） |
| 探测失败 | K2-9…K2-12（三条命令各自抛错态；三条都已注册） |
| 需确认 | K2-13／K2-16／K2-17（有 plan ⇒ true；混合场景由那处带 plan 的触发；首处判定） |
| 无需确认 | K2-14／K2-15（无 plan ⇒ false；被 Node 挡住虽带 plan 也 false） |
| 卸载多候选 | K2-18…K2-23（三候选分流 2＋1、可选项都带 plan、原因透传、reinstalled_by_updater 透传、**flatten 语义**、mock→整理链路通） |
| plan 原样回传 | K2-24…K2-26（含嵌套字段的深比对；不带 plan 时字段为 null） |

### 验证状态（K2 批）

qmllint **0 Error**（告警类别仍只有既存 `[missing-property]`／`[unqualified]` 两类）；
新冒烟套件 `tests/smoke/smoke-cli-k2.mjs` **54 条全过**；连同前几批共九套冒烟全部 exit 0；
check-qml-js / check-decl-order / check-i18n 三门禁干净；ui-coverage 口径 QML 消费命令
164 → **167**（新增三条）。

**过程中的一次返工**：把候选选择条从对话框外移进对话框体内时，缩进脚本按行统一加空格，
但花括号配平的闭合行没跟着调整，导致 qmllint 报「Expected token }」。逐行核对括号归属后
手工修正。**与 plugins 页那次「少一层括号」同源**：搬移代码块时改的是内容不是结构，
而结构错在不可见的地方——搬完必须立刻 lint，且要靠括号配平而不是肉眼缩进判断。

**未验证**＝真实窗口渲染与真实 backend 端到端。尤其：①`get_tool_versions` 是真起子进程跑
`--version` 的慢命令（INVENTORY 记「全量探测 ≈ 最慢单工具耗时」），真机上首屏会有一段
明显的加载态，这是预期；②升级／卸载两条动作会真的动文件系统，须 ui-verify 在隔离环境跑。

---

## V1.3 K2 返工：升级确认的触发条件（2026-12-25）

指挥官验收指出我把触发条件实现错了。**我错在哪**：派单写的是「以 needs_confirmation 为
触发字段」，我理解成了「看这处安装有没有升级计划」。两者在多数情况下表现相同，但有一类
情况会分岔——**单处安装且已有升级计划、而报告说无需确认**时，上游不弹框直接升级，我的
实现会多弹一次。

**上游真实语义**（useToolManagement.ts，逐行核对）：

```
needsConfirmation = selectedPreviews.length > 0                    // :2102
                    || eligibleReports.some(r => r.needs_confirmation)   // :2103-2104
```
其中 `eligibleReports` 是 :2097-2101 过滤后的报告集——**排除 unmanaged**、只留本次要动的
工具。随后 :2109-2120 把各处的 plan 收集进 `updatePlans`（**与是否确认无关**），
:2122-2131 在 `!needsConfirmation` 分支里直接 `executeRun(… updatePlans)`。

即：**plan 是「带什么去执行」，needs_confirmation 才是「问不问」**。我把前者当成了后者。

### 根因不止是实现偏差，还漏了一条命令

`needs_confirmation` 这个字段**不在** `get_tool_installation_updates` 的返回里，它在
`get_tool_installation_reports`（ToolInstallationReport，misc.rs:2709-2726）上。而我在 K2
批**根本没消费这条命令**——上一节的缺口盘点里我把它和 `probe_tool_installations` 一起
列为「仍未消费、留作将来用」，理由是「updates＋prepare 两条已达到同样效果」。那个判断
对「能不能升级」成立，对「要不要弹确认框」**不成立**：触发字段的唯一来源就是这条报告。
所以这次一并接上了。

### 改动

| 项 | 落点 |
|---|---|
| 新增第三条取数 | `loadReports()` 调 `get_tool_installation_reports {tools:[tool]}`，独立 loading/error/seq；「检查更新」按钮改为三条一起重取 |
| 触发条件 | 新增纯函数 `CliInstall.needsConfirmationOf(reports, tool)`：按 tool 找报告 → unmanaged 直接返回 `{unmanaged:true, needsConfirmation:false}`（对应上游 runnableTools 的过滤）→ 否则取该报告的 `needs_confirmation`。`buildUpdateModel` **不再自行推断** needsConfirmation（早先版本在那里用「有没有 plan」代替，是本次错误的源头） |
| 分流 | `requestUpgrade()` 先取 `_firstUpgradePlan()`，需确认才 `upgradeDialog.open()`，否则**带着同一份 plan** 直接 `runUpdate(plan)`——两条路径都带 plan，这是与旧实现最实质的差别 |
| 入口门控 | 升级按钮加 `!confirmDecision.unmanaged`（上游把这类工具从 runnableTools 滤掉，本面板一工具一卡故等价于隐藏按钮） |
| `_firstUpgradePlan` | 判据去掉 `blockedByNode === null` 的附加条件——plan 有无与是否确认解耦后，它只负责挑第一处带 plan 的 |

### 新增的冒烟场景（ commander 点名要的）

**「有 plan 但 needs_confirmation=false」**（K2-21／K2-22）：注入一份带 plan 的更新 ＋
一份 `needs_confirmation:false` 的报告，断言①该处进可升级列表、②判定为不需确认、
③不带确认框直接执行时 **plan 照样到达命令层**。另加反向对照 K2-23／K2-24（报告要求确认
⇒ 弹框路径下 plan 同样原样到达）。另有 K2-13b 钉住「buildUpdateModel 不再输出
needsConfirmation 字段」防回归，K2-16 钉住 unmanaged 优先级，K2-17／K2-18 覆盖无报告与
null 输入。

### 验证状态（返工后）

qmllint 0 Error（告警类别仍只有既存两类）；`tests/smoke/smoke-cli-k2.mjs` **71 条全过**
（返工前 54 条，新增/改写 17 条）；九套冒烟全部 exit 0；check-qml-js / check-decl-order /
check-i18n 三门禁干净；ui-coverage QML 消费命令 167 → **168**（新增 reports 一条）。
mock 侧同步补 `get_tool_installation_reports`（含 makeReport 造数助手与
setToolReports/reportsSnapshot 钩子），现覆盖上游十条工具族命令。

**未验证**＝真实窗口渲染与真机端到端。**返工中的一次自身失误**：改 mock 的
`get_tool_installation_reports` 时把「整份报告数组」当成「单条报告」push 了一次，导致
注入进去的多条被塞进一个嵌套数组、断言读到 undefined。是冒烟先发现的而不是肉眼——
这类「容器层级搞错」的错误在 JSON 里很不起眼，值得记一笔。

## V1.3 K2 返工②：升级判定改为点升级时现取 probe（2026-12-25）

指挥官验收再对齐一处：上游升级前确认用的不是面板加载时缓存的
`get_tool_installation_reports`，而是**那一刻现取**的 `probe_tool_installations`
（useToolManagement.ts:1979-1984，参数 `(unplannedTools,false,undefined,true)`；
settings.ts:408-409 注释明说「诊断按钮、升级前确认、升级后补诊共用此命令」——
probe 重新探测并带 includeLatest，判定依据必须是最新状态）。reports 那条在上游
是另一用途（概览，:437 形态不带 includeLatest）。

### 改动

| 位置 | 内容 |
|---|---|
| CliInstallSection.qml | 删 `loadReports()` 与 reports/reportsLoading/reportsError/_reportsSeq 四个状态及常驻错误行（本面板对 reports **没有别的展示用途**——confirmDecision/unmanaged 门控都只服务升级判定，故整组删除而非保留）；`requestUpgrade()` 改为现取 `probe_tool_installations {tools:[tool], includeLatest:true}`（键名照 settings.ts:416-421 展开规则，false/undefined 键不传），回包经 `needsConfirmationOf(_upgradeProbe, tool)` 判定后再分流（弹框／带 plan 直跑／unmanaged toast） |
| 同上 | probe 失败降级照上游**单工具非批量**那一支（:2004-2020）：toast `settings.toolDiagnoseFailed` 带错误信息；该工具多处安装 ⇒ 止步不执行（不敢猜）；单处或无 ⇒ 不带 plan 直接 executeRun。本端「多处」判据用 updates 行数（缓存已删，同时刻语义等价物） |
| 按钮门控 | `!col.reportsLoading` → `!col.probing`；unmanaged 现在由点击后的 toast 表达（原先靠隐藏按钮，因为缓存到达早于渲染；现取方案下点击前无从知晓 unmanaged，上游同——它在点击后才过滤） |
| mock.js | 注册 `probe_tool_installations`（记录每次调用参数快照 `_probeCalls`；复用 _reports fixture；null/setProbeError ⇒ 抛错）；resetK2Fixtures 一并清；新钩子 probeCalls()/setProbeError() |

### 冒烟（smoke-cli-k2.mjs，真跑 requestUpgrade 分支体）

从 QML 源抠出 requestUpgrade/_cachedCopiesCount/_unmanagedDetail 三个函数体在 vm
里执行（upgradeDialog.open/runUpdate 替换为可观测 stub）：

- K2R-1/2 点升级现取 probe，参数逐键等于 `{tools:["claude"],includeLatest:true}`；
- K2R-3/4 needs_confirmation=true ⇒ 弹框且不直跑；K2R-5/6 false ⇒ 不弹框、plan 照带直跑；
- K2R-7/8/9 unmanaged ⇒ warning toast、不弹框不执行；
- K2R-10b/11 probe 失败＋单处 ⇒ **不弹 toast**、无 plan 直跑（验收后修正：初版把
  toast 写在两支之前，单处支也弹了；上游 :2015-2017 该支无提示，已移进多处女支）；
- K2R-12/13 probe 失败＋多处 ⇒ 只警告、不自动执行（hasMultipleCopies 支）；
- K2R-14..17 mock 参数记录／fixture 形状／错误注入／重置。
接线断言改写：K2-27（QML 不再调 get_tool_installation_reports）／K2-27b／
K2-39（_upgradeProbe）／K2-39b（probe 键名）／K2-40（新分流形）／K2-43（probing/_probeSeq）／
K2-44（检查更新回到两条、loadReports 已删）。

### 验证状态（返工②后）

`tests/smoke/smoke-cli-k2.mjs` **90 条全过 exit 0**（原 71＋K2R 17＋改写的接线断言计数差）；十套冒烟全部 exit 0；
四静态门禁干净（ui-coverage 消费命令 168→171：+probe、-reports、CodexStaleNotice 批次
的 +get_proxy_stack/+restart_codex_app_server_daemon；backend 注册 243）；qmllint 0 Error
（告警类别仍只有 [missing-property]/[unqualified]）。**未验证**＝真实窗口渲染与真机端到端。

## V1.3 追加批：agy / dsh 桌面版状态（get_agy/dsh_desktop_status，2026-12-25 已实施）

指挥官选派三条之二。上游 AppsPage.tsx:361-374 两个 useQuery（settings.ts:155-161，
**均无参**），消费点 :757-761（installed 分区过滤）与 :1010-1011（isAppInstalled 回落）。

### 实现

AppsPage `loadCompanionDesktopStatuses()`：进页与每次可见时对 agy/dsh 各发一次
（挂进既有 loadDesktopStatuses 尾部）；返回归一为 {supported,installed,running}
存进 desktopStatus 表（与 workbuddy/zcode 条目同表不同形状）；**查询失败按未安装
处理、不弹错**（指挥官要求；上游 isPending 期同样什么都不画）。卡片状态行对这两张卡
改走「已安装/未安装」文案（键用既有 appsPage.installAlreadyInstalled 与
common.notInstalled，不新增词典项）。

### 与上游差异

上游把这两个状态用于「已安装分区过滤」与「CLI 未装时的 installed 回落」——本端
卡片无分区概念也没有安装按钮（H 批既有说明），等价落点是卡片状态行文案。

### mock 与冒烟

apps/mock.js 新增两条注册＋钩子 setCompanionDesktopStatus/companionStatusCalls/
resetCompanionFixtures（默认 fixture：agy installed=true、dsh installed=false）。
`tests/smoke/smoke-v13-abatch2.mjs` A 系列 9 条断言：两条命令各发一次且无参、
installed 如实入表、失败⇒installed:false 不抛、缺 running/displayName 键归一不炸、
文案键在词典、源接线区分 companion 分支。函数体从 QML 源逐字提取真跑。

### 验收条目（A20–A21，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码 |
|---|---|---|---|---|
| A20 | 本机装有 Antigravity 桌面版（或 mock 注入 installed） | 打开 Apps 页 | Antigravity 卡显示「已安装」；DSH 未装时显示「未安装」 | AppsPage loadCompanionDesktopStatuses＋状态行 companion 分支 |
| A21 | 两者之一查询失败（如 mock 抛错） | 同上 | 该卡显示「未安装」、无错误弹窗、页面其余正常 | catch→null 分支 |

### 验证状态

qmllint AppsPage 0 Error；smoke-v13-abatch2 37 断言全过（含 A 系列 9 条）exit 0；
十套既有冒烟全部 exit 0；五门禁干净。未验证＝真实窗口渲染与真机端到端。
