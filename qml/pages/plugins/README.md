# Plugins 页（Phase 3C）

插件管理页：应用筛选、**已安装 / 发现双视图**、启用/停用、卸载（带确认）、**安装（发现 → install_plugin）**、刷新市场、错误态/空态。只含 `qml/pages/plugins/**`。

## 文件

| 文件 | 作用 |
|---|---|
| `PluginsPage.qml` | 页面入口（module `PagesPlugins`，挂载名 `PagesPlugins.PluginsPage`）。三视图：已安装／发现／市场（V1.3 L 批加），另有搜索过滤（L4）、市场增删（L1）、七应用功能位门控（L3）、信任确认（L6）、restartNote（L7）、CLI 未安装整页空态、更新插件（L2）与六个错误码分流（L5） |
| `mock.js` | 无 backend 时的 fixtures + 可变状态（跨调用保持 toggle/uninstall 效果）；九条命令（含市场增删两条，见下节说明）；七个应用的 fixture ＋ CLI 未安装注入钩子 |
| `pluginApps.js` | V1.3 L 批第二批新增：支持插件的七个应用清单（照 shared/catalog/appSpecs.json 的 APP_IDS_WITH.plugins）＋五位功能位矩阵＋CLI 名/登录命令表，及 featuresOf/supports/cliName/loginCommand/restartNoteKey 等纯函数 |
| `qmldir` | module PagesPlugins |

## 命令与参数映射（逐字对照上游 `src/lib/api/plugins.ts`）

| QML 调用 | 上游命令（行号） | 参数键 | 响应类型 |
|---|---|---|---|
| `list_installed_plugins` | :151 | `{ app }` | `PluginEntry[]` |
| `list_plugin_marketplaces` | :155 | `{ app }` | `PluginMarketplace[]` |
| `set_plugin_enabled` | :163 | `{ app, id, enabled }` | `PluginActionOutcome` |
| `uninstall_plugin` | :161 | `{ app, id }` | `PluginActionOutcome` |
| `refresh_plugin_marketplaces` | :175 | `{ app }` | `PluginActionOutcome` |
| `list_plugin_catalog` | :162-163 | `{ app }` | `PluginEntry[]`（**含已安装条目**） |
| `install_plugin` | :167 | `{ app, id }` | `PluginActionOutcome` |

- `app` 取值：上游 `PluginApp = AppIdWith<"plugins">`（PLUGIN_APP_FEATURES 键集 :23-73 = claude/codex/grokbuild/mcode/openclaw/pi/agy）；本页筛选用 **claude/codex** 子集（两者 features 全开）。
- 未采用的真实命令：`update_plugin`/`add|remove_plugin_marketplace`（更新按钮与市场增删视图未做）；`install_plugin`/`list_plugin_catalog` 已于 Phase 5 接入（见下节）。**三条的现状与出处见下方「剩余缺口（2026-12-25 盘点）」节——该节的命令层核对表取代本行的粗描述。**
- 错误码常量（后端返回，前端仅透传 message）：`PLUGIN_CLI_NOT_INSTALLED` 等 6 个（plugins.ts:75-97）。

## 发现视图（Phase 5，2026-12-23）

同页切换（`property string view: "installed" | "discover"`），不新增路由。

| 行为 | 上游依据 | 本页实现 |
|---|---|---|
| 视图切换项与计数文案 | PluginsPage.tsx:556-571（SegmentedControl items installed/discover） | 两个 Button + `viewInstalledCount`/`viewDiscoverCount`（各带 `{{count}}`） |
| 目录加载时机 | :234-237 `enabled: installedVerified`（CLI 缺失时不双报错） | `loadCatalog()` 在 `Component.onCompleted` 与每次 `reload()` 后调用 |
| 可新装集合 | :157-168 `availableFromCatalog` + `usePlugins.ts:161 installedIdOf` | `_availableFromCatalog()`：目录 − 已安装，去重键为 `installedId \|\| id`，同时把已安装的 `catalogId` 计入占用集 |
| 目录读取失败 | `catalogLoadFailed` + message + 重试 | 红卡（statusLevel error token）+ `loadCatalog()` |
| 目录加载态 | `loadingCatalog`（`{{app}}`） | Label |
| 发现空态 | `emptyDiscoverTitle/Body` | 两行文案 + 「刷新目录」按钮 |
| 条目行字段 | PluginEntry :109-133 | 名称（displayName→name→id）、`version`、`description`、`marketplace`（空串不显示）、`id`（monospace 位，供核对交给 CLI 的标识） |
| 安装按钮门控 | :1294-1310 `entry.installable ? Button : notInstallable` | `installable === false` → 显示 `notInstallable` 文本；否则「安装」/进行中显 `installing` |
| 安装前确认 | :322 `if (features.confirmInstall) setInstallTarget(entry)` | claude/codex 的 `confirmInstall=false`（plugins.ts:26/33）→ 直接装；`_installDlg`（confirmInstallTitle/Body）已就位，扩到 grokbuild/openclaw/pi 时改一行即可 |
| 安装成功提示 | :340-346 `toast.installed` + `needsConfiguration ? installedNeedsConfig : restartNote` | `Components.Toast.show(title, desc, "success")`；`restartNote` 走 `Theme.I18n.tr(...).replace("{{app}}", appType)` |
| 安装成功后 | :333-338 `onSuccess` 打补丁 + `reconcile:["installed"]` | `reload()`（两列表 + 目录一起重读） |

**已知偏差**：①计数文案在未加载完成时显示 0（上游此时显示无计数标签）——加载后自动纠正；②`update_plugin` 与安装后 `installPath/updatedAt` 的对账（`withCatalogDetails`，:138-153）未做，已安装行缺描述时不会用目录条目补全；③分页（上游 DEFAULT_PLUGIN_PAGE_SIZE）未做，目录整列渲染。

## 列表行字段（`PluginEntry`，plugins.ts:109-133）

名称（`displayName` 回落 `name`/`id`）· 版本 `version` · 描述 `description` · 来源市场 `marketplace`（空串不显示）· scope（`{{scope}} 范围`文案）。
行为门控：`manageable=false` → 开关禁用（上游 :131 注释：Claude Code 只管 user 范围）；`removable=false`（旧缓存按 manageable）→ 隐藏卸载按钮。

## 状态呈现

- **读取失败**（含真实 backend「未注册的命令」reject）：红色卡片显示 `pluginsPage.loadFailed` + 原始 message + 重试按钮。
- **操作失败**：黄色卡片（statusLevel warning token）+ message + 重试（重读列表）。
- **空态**：`pluginsPage.emptyInstalledTitle/Body`（含 `{{app}}` 插值）。
- **加载态**：`pluginsPage.loading`。
- 文案 key 全部存在于 `shared/locales/prismqml/zh_CN.json`（pluginsPage.* 共 82 键，已核值）；`{{var}}` 经 `Theme.I18n.fmt`。

## 控件属性依据（未猜）

- `ToggleSwitch`：PrismQML qmldir:186；`checked`/`signal toggled(bool)` 在 Toggle.qml:24/69。
- `ConfirmDialog.title/message/open()`：controls/dialogs/ConfirmDialog.qml:44/48；项目封装 `components/ConfirmDialog.qml`（信号 confirmed/dismissed，cancelText 已注入）。
- 错误/警告色：`Enums.statusLevel.getBgColor/getColor("error"|"warning")`（StatusLevel.qml:100/135）——StateColor 无 dangerBackground 键（usage 页同结论）。
- 按钮选中态 `Enums.button.style_primary/style_transparent`（ButtonCore.qml:74 flat 为只读派生）。
- 滚动条：~~QtQuick.Controls.Basic attached ScrollBar~~ —— 与 usage 页同根因（Non-existent attached object）已回退为纯 Flickable。

## mock

`Component.onCompleted` → `Mock.registerWith(Api)` 注册 **7** 个命令（原 5 + `list_plugin_catalog` + `install_plugin`）；fixtures 为模块级可变副本，初始数据含 manageable=false、removable=false、installable=false 与 `installedId ≠ id` 的边界样本。**仅无 backend 上下文时生效**（api.js §3）。

发现相关 mock 语义：
- `_catalog[app]` 含该应用全部条目（已安装的也在内，与真实 `list_plugin_catalog` 一致）；claude 6 条 / codex 2 条。
- `install_plugin` 按上游 `installedFromCatalog`（usePlugins.ts:169-189）转换后压入 `_installed[app]`，并把目录条目标记 `installed=true`；`installable===false` 或 id 不存在 → `{changed:false}`。outcome 携带 `needsConfiguration`（fixture 无该字段时为 false，与后端 PluginActionOutcome 默认一致）。
- `uninstall_plugin` 追加 `markCatalogUninstalled()`，卸载后该条重新出现在发现列表。

## 挂载（外壳会话负责）

```qml
import PagesPlugins
PagesPlugins.PluginsPage { anchors.fill: parent }
```

## 验证状态

- qmllint：`plugins/*.qml` **0 Error / 52 Warning**（全为 missing-property×23 + unqualified×29 盲区类；其中 `Components.Toast {}` 的 `show` 成员一条属 QtObject 弱类型，全量跑时因 import 上下文不同不计入）。
- mock node 冒烟（临时脚本，已删）通过：7 命令注册齐全；可新装集合计算正确（claude 3 条可用）；普通安装 changed=true 且已安装列表 +1、目录标记同步；不可安装/未知 id → changed=false；卸载后条目回到发现列表；claude/codex fixture 互不干扰。
- 页面用到的 30 个 i18n key 全部存在于 `shared/locales/prismqml/zh_CN.json`，插值变量逐键核对一致。
- 未在真实窗口渲染验证（等宿主联调）。

---
## Plugins 页人工验收步骤（L1–L8）

| # | 前置条件 | 操作 | 预期结果 | 命令（PluginsPage.qml:行） |
|---|---|---|---|---|
| L1 | — | 打开 Plugins 页 | 「已安装 N / 发现 N」两个视图按钮带计数；默认视图加载市场列表与已安装列表 | `list_plugin_marketplaces {app}` :118、`list_installed_plugins {app}` :117 |
| L2 | — | 切「已安装/发现」视图 | 两视图切换、计数正确 | switchView :102、按钮 :253/:261 |
| L3 | 发现视图有条目 | 点条目「安装」 | 安装成功；需配置的条目提示"安装后需要配置" | `install_plugin {app,id}` :147 |
| L4 | 有已安装插件 | 拨动启停开关 | 启用/停用持久化；提示"改动在新的会话中生效" | `set_plugin_enabled {app,id,enabled}` :176 |
| L5 | 有已安装插件 | 「卸载」 | 确认后移除 | `uninstall_plugin {app,id}` :194 |
| L6 | — | 「刷新市场」类按钮 | 市场列表重新拉取 | `refresh_plugin_marketplaces {app}` :211 |
| L7 | 有目录筛选标签 | 点筛选标签 | 目录按标签过滤 | :274-280 |
| L8 | backend 未就绪 | 打开页面 | "加载失败"卡片显示后端消息 + 「重试」 | :329-335、reload :90 |

#### 资源
随包：`PluginsPage.qml` / `mock.js` / `qmldir`。
---

## 剩余缺口（2026-12-25 盘点，只读未动工）

指挥官派单：盘 Plugins 页相对上游 `PluginsPage.tsx`（1314 行，单文件）还缺什么，格式同
MCP／Prompts 两次。**结论先给**：命令层有缺口——上游 `lib/api/plugins.ts` 共 **10 条**
命令，backend 注册了 **7 条**、我方 QML 消费了同样的 **7 条**。三条漏注册的都在 backend
有完整实现、只是没挂 `reg!`。UI 侧的缺口比 Prompts 更集中在一处：**市场管理视图整块没做**
（上游三个视图是 installed / discover / marketplaces，本端只有前两个）。

### 命令层逐条核对

| 命令 | 上游出处 | backend 注册 | 入参（照 backend commands/plugin_manager.rs） | 我方 QML 消费 |
|---|---|---|---|---|
| list_installed_plugins | plugins.ts:160 | reg! mod.rs:758 | `{app}` | ✓ reload() |
| list_plugin_catalog | plugins.ts:163 | reg! mod.rs:762 | `{app}` | ✓ loadCatalog() |
| list_plugin_marketplaces | plugins.ts:165 | reg! mod.rs:766 | `{app}` | ✓ reload() |
| install_plugin | plugins.ts:167 | reg! mod.rs:770 | `{app, id}` | ✓ doInstall() |
| set_plugin_enabled | plugins.ts:171 | reg! mod.rs:774 | `{app, id, enabled}` | ✓ doToggle() |
| uninstall_plugin | plugins.ts:169 | reg! mod.rs:778 | `{app, id}` | ✓ doUninstall() |
| refresh_plugin_marketplaces | plugins.ts:179 | reg! mod.rs:794 | `{app}` | ✓ doRefreshMarkets() |
| ~~update_plugin~~ | plugins.ts:173 | **✓ reg! mod.rs:802**（第二十批已落） | `{app, id}`（args.rs PluginIdArgs:367-370） | ✓ `doUpdate()` |
| ~~add_plugin_marketplace~~ | plugins.ts:175 | **✓ reg! mod.rs:806**（第二十批已落） | `{app, source}`（args.rs:382-385） | ✓ `addMarketplace()` |
| ~~remove_plugin_marketplace~~ | plugins.ts:177 | **✓ reg! mod.rs:810**（第二十批已落） | `{app, name}`（args.rs:389-392） | ✓ `removeMarketplace()` |

**2026-12-25 更新**：上述三条已由 backend 第二十批补齐注册（双轮编译通过，总注册数
239），故命令层现已 **十条全通**。盘点当时的状况是：三条在 `commands/plugin_manager.rs:61-85`
都有完整实现、`lib.rs:1732-1734` 也挂了 Tauri command，只差 host/mod.rs 的 `reg!`——与
MCP 页那次 `import_prompt_from_file` 同情形，纯后端补注册即可，无需宿主新能力。返回类型
都是 `PluginActionOutcome{changed, message?, needsConfiguration?}`。

### UI 功能缺口（按性价比排序）

上游面板结构：`App.tsx` 挂 `<PluginsPage apps={...}>`；页面内三个视图
（`view === "marketplaces"` → `renderMarketplaces()`，:663）、七应用的 per-app 功能位表
驱动入口显隐、以及一圈错误码到文案的映射。本端只做了 claude/codex 两应用 ＋ 两个视图。

| # | 缺口 | 上游出处 | 需要新面板？ | 估工作量 |
|---|---|---|---|---|
| **L1** | **市场管理视图整块**：第三个视图（添加市场对话框＋市场列表＋逐条移除＋空态）；本端 `_appOptions` 只有 claude/codex，两者 `features.marketplaces=true`，即功能位已具备却没有 UI | `PluginsPage.tsx:803-910 renderMarketplaces`（含加载/失败/空态三态与重试）、添加市场对话框 :990-1035（标题 `addMarketplaceTitle` 在 :999、来源输入 placeholder「owner/repo」在 :1011、「正在下载市场仓库…」等待提示；入口按钮 :536／:846）、移除市场确认 :965-975（`confirmRemoveMarketTitle/Body` 在 :967-970）、安装信任确认对话框 :943-963（`open={installTarget !== null}` 在 :943）、`addMarketplace` :452-472／`removeMarketplace` :474-489 | **是**——一个完整视图（可复用本视图切换机制，照 `switchView` 加第三项） | **中-高**：约 150-200 行。**✅ 只读部分＋增删接线已实施（L 批第一批）**；两条命令现也已注册（mod.rs:806／:810），故增删可真机走通，待 ui-verify |
| **L2** | **更新已装插件**：`update_plugin` 一条命令＋按钮＋三种结果文案（成功 updated／已是最新 upToDate／需重装 updateNeedsReinstall／来源不支持 updateUnsupportedSource——四种文案键仓内全有） | `PluginsPage.tsx:384-435 update`（task＋reconcile ＋ describeError 分流 PLUGIN_UPDATE_NEEDS_REINSTALL / PLUGIN_UPDATE_UNSUPPORTED_SOURCE，两分支在 :404-407）、命令 plugins.ts:172-173 | 否——已装列表行加一个按钮 | **低-中**：约 50 行。**✅ 已实施（L 批第三批）**：`doUpdate()` ＋ 行内更新按钮（features.update 门控）＋四种结果文案分流。命令已注册（mod.rs:802），六个文案键均在仓核过 |
| **L3** | **应用只有 2 个，上游 7 个**：本端 `_appOptions: ["claude","codex"]`（PluginsPage.qml:46）；上游按 `APP_SPECS.plugins` 派生 7 个应用，且**每个应用的功能位不同**，入口要按位显隐 | `lib/api/plugins.ts:21-73 PLUGIN_APP_FEATURES`（七应用五位矩阵，已核出：claude/codex 全开；grokbuild confirmInstall=true；mcode marketplaces/refresh/update 全 false；openclaw/pi 无市场但可刷新更新、confirmInstall=true、restartNote=gateway；agy 无市场但可刷新更新、confirmInstall=false）、`appSpecs.ts` 同源于本仓 `shared/catalog/appSpecs.json` 的 `APP_IDS_WITH.plugins` | 否——但要引入**功能位表**并按位显隐入口（本端目前假设所有入口都可用，因为 claude/codex 恰好全开） | **中**：约 80-100 行。风险不在代码量而在**七个应用的真实 CLI 环境各异**——mock 能造，真机未必都有；建议扩到 7 个时把「该应用 CLI 未安装」（PLUGIN_CLI_NOT_INSTALLED）当作常态路径处理 |
| **L4** | **搜索框＋过滤**：按 id/name/displayName/description/category/marketplace/projectPath 任一子串命中（trim＋toLowerCase） | `PluginsPage.tsx:98-114 filterPlugins`（导出为具名函数，便于测试）、`:737` 输入框（placeholder `pluginsPage.searchPlaceholder`＝「搜索插件」，键已在仓） | 否——一个 LineEdit＋纯函数 | **低**：约 40 行。与 Prompts/MCP 两页的搜索同款做法可直接复用（三页的谓词都是「白名单字段＋trim＋toLowerCase＋some 命中」） |
| **L5** | **错误码到文案的六个分支**：上游把后端返回的错误码字符串映射成专用文案——PLUGIN_AUTH_REQUIRED→authRequired{app,command}（command 取 PLUGIN_LOGIN_COMMAND，仅 mcode 有）、PLUGIN_IN_USE→pluginInUse{app,cli}（cli 取 PLUGIN_CLI_NAME）、PLUGIN_NEEDS_TERMINAL_CONFIRM→installNeedsTerminal{command:"claude plugin install <id>"}、PLUGIN_UPDATE_NEEDS_REINSTALL／PLUGIN_UPDATE_UNSUPPORTED_SOURCE→各自文案、PLUGIN_CLI_NOT_INSTALLED→**整页 CenteredState**（不是 toast） | `PluginsPage.tsx:303-313`（run 内的通用分流）、`:349-353`（install 的 describeError 专用分流）、`:404-407`（update 专用）、`:495+637-646`（cliMissing 整页态）、常量表 plugins.ts:75-97、名称表 :98-111 | 否 | **中**：约 60-80 行。i18n 键六个全已在仓（authRequired/pluginInUse/installNeedsTerminal/installedNeedsConfig/cliMissingTitle/cliMissingBody 已逐一核过）。**依赖 L2/L3 的部分**：authRequired 与 installNeedsTerminal 只在多应用场景下才有意义 |
| **L6** | **安装前的信任确认对话框**：`features.confirmInstall=true` 的应用先弹确认再装；本端 `requestInstall()` 存在但因只有 claude/codex（两者 confirmInstall=false）实际走直装路径——**代码在但等于没接** | `PluginsPage.tsx:321-324 requestInstall`（`if (features.confirmInstall) setInstallTarget(entry); else void install(entry)`）、确认对话框文案 `confirmInstallTitle/confirmInstallBody`（键已在仓：「安装 {{name}}？」「插件以你的权限运行…」）、功能位 plugins.ts:26/33/40/61/68 | 否——对话框与文案键都在，只差按功能位打开它 | **低**：约 20 行，但**必须与 L3 同批**（单独做没有触发场景，因为只有 confirmInstall=false 的两个应用） |
| **L7** | **成功提示的 restartNote 后缀**：每次写操作成功的 toast 描述行都要带「改动何时生效」——session（重启会话）或 gateway（重启网关），按应用功能位取值 | `PluginsPage.tsx:215-219 restartNote`、`:293-296`（成功描述默认取它）、键 `pluginsPage.restartNote` / `.restartNoteGateway` | 否 | **低**：约 20 行。依赖 L3（两应用都是 session，单独做看不出差别） |

### 已核实**不是**缺口的（别再当缺口接一遍）

- 已安装列表、发现视图（目录 − 已安装，按 installedIdOf 去重）、视图切换：均已接
  （PluginsPage.qml `switchView` / `_availableFromCatalog` / `_installedIds`）。
- 安装／启停／卸载／刷新市场四条命令：均已接，含 `needsConfiguration` 的
  `installedNeedsConfig` 文案分流（PluginsPage.qml:148-215）。
- `manageable=false` 的行禁用开关、`removable=false` 隐藏卸载、`scope` 徽标展示：均已接。
- 读取失败的整块错误态＋重试：已接（`errorMessage` ＋ 重载按钮）。
- 单条操作的失败可见化（`actionError`）：已接。

### 建议批次划分

| 批 | 内容 | 理由 |
|---|---|---|
| 第一批 | **L4 搜索 ＋ L1 只读部分**（指挥官批准两项同批） | ✅ **已实施（V1.3 L 批第一批，2026-12-25）**，验收见下方「V1.3 L 批增补验收」 |
| 第二批 | **L3 扩到 7 应用 ＋ L6 信任确认 ＋ L7 restartNote**（三项必须同批）＋ CLI 未安装整页空态 | ✅ **已实施（V1.3 L 批第二批，2026-12-25）**，验收见下方「V1.3 L 批第二批增补验收」 |
| 第三批 | **L2 更新插件 ＋ L5 剩余两个 UPDATE_* 分支** | ✅ **已实施（V1.3 L 批第三批，2026-12-25）**，验收见下方「V1.3 L 批第三批增补验收」 |
| （原第四批） | ~~L1 市场管理视图~~ | 已被第一批的「只读部分＋增删接线」覆盖，且两条命令已注册——**视为已完成**，不再单列一批 |
| ~~挂起~~ | **L5 错误码分支** | ✅ **六个码全部接完**：三个（AUTH_REQUIRED／IN_USE／NEEDS_TERMINAL_CONFIRM）随第二批、两个 UPDATE_* 随第三批；第六个 CLI_NOT_INSTALLED 走整页空态。原判「价值依赖 L2/L3」成立——L3 落地后这些分支才有真实触发场景 |

**给后端的话（已闭环）**：盘点时提的三条 `update_plugin {app,id}`、
`add_plugin_marketplace {app,source}`、`remove_plugin_marketplace {app,name}`
已于第二十批补齐 `reg!`（mod.rs:802／:806／:810），无需宿主新能力。**本条留档备查，
无待办。**

### 验证状态

本节为纯盘点，**未写任何代码**。所引行号均于 2026-12-25 当场读取核对（上游
`cc-switch/src/lib/api/plugins.ts` 与 `components/plugins/PluginsPage.tsx`、本项目
`backend/src/commands/plugin_manager.rs`＋`backend/src/host/mod.rs`、`qml/pages/plugins`、
`shared/locales/prismqml/zh_CN.json` 五处），非凭记忆。探针脚本
`_scratch/probe-plugins-reg.mjs` 可复跑（输出上表命令层部分的原始结果，并接受上游
plugins.ts 路径参数以自动比对是否有漏盘的命令）。

---

## V1.3 L 批第一批增补验收（L9–L12，2026-12-25）

L4 搜索 ＋ L1 市场管理只读部分（含增删接线）。

### 实施要点

| 项 | 落点 |
|---|---|
| L4 搜索 | 三个函数 `_projectPathOf`／`pluginSearchText`／`_filterEntries`，谓词照抄上游 `filterPlugins`（PluginsPage.tsx:98-114）七字段任一子串命中。**`projectPathOf` 语义照 usePlugins.ts:130-131**：`scope==="user"` 时不计项目路径，其余 trim 后计入。两个列表分别绑定 `installedVisible`／`discoverVisible`，发现视图的过滤**惰性求值**（非该视图时返回空数组，对齐上游 :259-263）。零命中走专用空态 `pluginsPage.noMatches{query}`＋清除按钮，与「库里真空」分开（后者加了 `_searchNorm === ""` 条件以免两者同时出现）。计数文案有词→`countFiltered{shown,count}`、无词→`count`，键均已在仓 |
| L1 只读列表 | 第三个视图按钮（复用 `pluginsPage.viewMarketplaces` 键——仓内没有 manageMarkets 这样的专用键，不新造）；`loadMarkets()` 三态齐全（加载／失败带重试／空态 `emptyMarketsTitle+Body`）；市场行显示 name/source/location，`removable===false` 的行不给移除按钮；移除前走 ConfirmDialog（`confirmRemoveMarketTitle/Body`，键已在仓） |
| L1 增删接线 | `addMarketplace()` 调 `add_plugin_marketplace {app, source}`、`removeMarketplace(market)` 调 `{app, name}`，形状照 backend commands/plugin_manager.rs:71-85。**成功才清空输入框，失败保留**（上游 addMarketplace :468-470 同款——让用户改了再试）。错误照实进 `marketActionError` 显示，不伪装成功 |

**本批已知限制（照实记，勿当 bug）**：`add_plugin_marketplace` 与 `remove_plugin_marketplace`
**2026-12-25 更新**：这两条命令已由 backend 第二十批注册（mod.rs:806／:810），
**已注册、待真机验证**——第一批实施时的「真机会 reject 未注册命令」这一限制已解除。
入参形状经复核与新注册的 args 结构体一致（`PluginMarketplaceSourceArgs{app,source}`
args.rs:382-385、`PluginMarketplaceNameArgs{app,name}` :389-392），无需改动页面代码。

**偏离说明（一处）**：上游「添加市场」是弹出对话框（`addOpen` 状态＋DialogTitle＋来源输入），
本端平铺为工具行的输入框＋按钮——与本文件既有惯例一致（本页无下拉/弹层组件的先例，
MCP/Prompts 两页的工具行动作也都是平铺）。等待提示 `addMarketplaceWaiting` 照上游显示。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| L9 | 已装有插件 | 在搜索框输入名称/描述/市场名的子串（大小写混合、前后带空格） | 列表只剩命中项；计数显示「N / M」；清除按钮复位；零命中显示「没有匹配「<词>」的插件」＋清除按钮，且不与「还没有安装插件」空态同时出现。搜 scope=user 条目的 projectPath 搜不到（该字段按上游语义不参与），scope=project/local 的可按路径搜到 | PluginsPage.qml `_projectPathOf`／`pluginSearchText`／`_filterEntries`／`installedVisible`／`discoverVisible`／搜索行 RowLayout；冒烟 L4-2…L4-11 逐档真跑（谓词从 QML 源码抠出在 vm 执行） |
| L10 | — | 点第三个视图按钮「市场」 | 显示市场列表（name/source/location）；`removable=false` 的行没有移除按钮；无市场时显示空态文案；读取失败显示错误＋重试 | PluginsPage.qml `loadMarkets()` 与市场视图各块；冒烟 L1-1/L1-2/L1-18 |
| L11 | 同上 | 在来源框填 `owner/repo` 点「添加市场」 | 成功后列表 +1、输入框清空、toast 成功；**失败时输入内容保留**并显示后端原文。（实施时命令尚未注册，故当时真机会显示「未注册的命令」；第二十批落地后应正常增删，待 ui-verify 复测） | PluginsPage.qml `addMarketplace()`；mock `add_plugin_marketplace`（含同名冲突 changed=false、空白 source 抛错、错误注入三例）；冒烟 L1-3…L1-7/L1-11/L1-21 |
| L12 | 列表里有可移除与不可移除两种市场 | 点某行「移除」→ 确认 | 弹出确认框（标题带市场名、正文说明后果）；确认后该行消失；`removable=false` 的行根本没有这个按钮 | PluginsPage.qml `removeMarketplace()` ＋ `_removeMarketDlg`；mock 含 removable=false 拒绝、按应用隔离两例；冒烟 L1-8/L1-9/L1-10 |

**验证状态（第一批）**：qmllint 0 Error（告警类别仍只有既存 `[missing-property]`／
`[unqualified]` 两类，实例数由 52 增至 67，全部来自新增代码，无新类别）；新冒烟套件
`tests/smoke/smoke-plugins-lbatch.mjs` **39 条全过**（L4 组 17 条、L1 组 22 条；搜索谓词是
从 QML 源码抠出来在 vm 里真跑的，不是读代码断言）；原有五套冒烟仍 exit 0；check-qml-js／
check-decl-order／check-i18n 三门禁干净。
**过程中的一处返工**：插入市场视图时少写一层闭合括号，导致 qmllint 报 syntax error 于其后
首个成员（:1120）。排查用了「逐块替换为占位看是否还报错」的二分法定位到是**搜索行那次编辑**
而非市场段（两处编辑各自都少一层，分别独立触发）。最终把页头 RowLayout 内的应用选择器与
重试按钮包回独立的 RowLayout 修正层级。**未验证**＝真实窗口渲染与真机端到端（尤其市场增删
要等 backend 注册落地后才能真机走通）。

---

## V1.3 L 批第二批增补验收（L13–L18，2026-12-25）

L3（七应用＋功能位门控）＋ L6（信任确认）＋ L7（restartNote）＋ CLI 未安装整页空态
＋ L5 的一部分（两个错误码分流）。

### 共表裁决与实现方式

指挥官裁定**不共用一张表**，理由已在前一轮讲清（字段集不同、来源集合不同）。实现：新增
`qml/pages/plugins/pluginApps.js`，静态内嵌三张表——应用清单（照
`shared/catalog/appSpecs.json` 的 `APP_IDS_WITH.plugins`，7 条）、五位功能位矩阵（照
上游 `lib/api/plugins.ts:21-73 PLUGIN_APP_FEATURES` 逐条抄录）、CLI 名与登录命令表
（`:98-111`）。共同真值源是 catalog，两侧各配一条对拍断言（冒烟 L3a-2 钉住 plugins 侧
逐位一致；prompts 侧的对拍断言此前已在）。

**一处刻意的照抄不改**：上游登录命令的回退是 ``PLUGIN_LOGIN_COMMAND[app] ?? app+" login"``
（`:305`），回退用的是 **app id 而非 CLI 名**——所以 grokbuild 的回退是
`grokbuild login` 而不是 `grok login`。看起来像笔误但照抄，冒烟 L5a-4 专门钉住它，
免得日后有人「顺手修正」。

### 实施要点

| 项 | 落点 |
|---|---|
| L3 应用清单 | `_appOptions` 从硬编码两元素改为 `PluginApps.pluginApps`（7 条）；应用选择器由 7 个按钮改为 **ComboBox**（与 Prompts 页同批同款；上游本身也是下拉选择器）。model 用字符串数组（ProviderFormDialog.qml:289-293 先例），**按指令不加 Qt.callLater / Timer**——shell 对 ComboBoxCore 报 `sync`/`_getItemText is not a function` 的查因尚未坐实（推测是页面销毁后延迟求值的生命周期问题），先排除「本端自己引入延迟」这个变量。冒烟 L3d-7 钉住代码里没有这两个词 |
| L3 功能位门控 | `supports(app, feature)` 包装；四处入口按位显隐：市场视图按钮（marketplaces）、市场视图内刷新按钮（refresh）、已安装视图底部摘要行的两个入口（refresh／marketplaces）。另给 `switchView` 加二次保险：无 marketplaces 能力时程序化调用也进不了该视图（上游 :226 同款回落）。未知应用按**最保守全关**处理，不让入口凭空出现 |
| L6 信任确认 | `requestInstall` 按 `confirmInstall` 分流——grokbuild/openclaw/pi 先设 `_installTarget` 再开对话框，其余四个直装。**确认框 `_installDlg` 与两条文案键本就存在**（此前因只有 confirmInstall=false 的两个应用而空转），现在真正接上 |
| L7 restartNote | 新增 `_restartNote()`：按 `restartNoteKey(app)` 在 `pluginsPage.restartNote`（会话类）与 `.restartNoteGateway`（网关类，仅 openclaw）之间选键，显示名用品牌名而非 app id。安装成功提示与页头说明两处都改用它 |
| CLI 未安装 | **整页空态而非 toast**（指挥官点名要求）：`_cliMissing` 用 indexOf 匹配裸错误码串（后端 services/plugin_manager/mod.rs:377/398 返回的就是裸串），命中则显示 `cliMissingTitle`＋`cliMissingBody`＋重试按钮，且**通用读取失败块让位**（两块互斥，不会同时出现）。冒烟 L3c-8 直接断言该块内不含 `_notify.show` |
| L5（部分） | `describeActionError(err, entry)` 分流三个码：AUTH_REQUIRED→authRequired{app,command}（command 走 loginCommand，含上述照抄的回退语义）、IN_USE→pluginInUse{app,cli}（cli 走 cliName）、NEEDS_TERMINAL_CONFIRM→installNeedsTerminal{command}（照上游 :350-352 的拼串）。**两个 UPDATE 开头的码本批未接**（属 L2），原样透传不假装已处理——冒烟 L5b-6 钉住 |

### 本批已知限制

- **七个应用的真机 CLI 环境各异**：mock 给全部七个都造了 fixture（mcode 刻意留空市场——
  其 features 三项全 false，是「装了插件但本页几乎无入口」的极端样例），但真机上
  grokbuild/openclaw/pi/mcode/agy 未必都装了 CLI。未装的应用会走新的整页空态路径，这
  是预期行为而非缺陷。
- **L2（更新插件）仍未接**：等 backend 第二十批注册落地后再做。
- **`_appOptions` 属性保留但已无消费者**（选择器改用 `PluginApps.pluginApps` 直接 map）；
  留着是因为 mock 与外部探针可能引用，删它属清理范畴、不在本批授权范围内。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| L13 | — | 打开应用下拉 | 列出 **7** 个应用（Claude Code/Codex/Grok Build/OpenClaw/Pi/MiniMax Code/Antigravity）；切换后列表重载、搜索词清空、回到已安装视图 | pluginApps.js；PluginsPage.qml ComboBox `onActivated`；冒烟 L3a-1…L3a-6（含与 catalog 逐位对拍、七应用逐个取数不抛错） |
| L14 | 切到 mcode（三位功能全 false） | 看工具行与市场入口 | 「市场」视图按钮**消失**；两处「刷新市场」按钮消失；已安装的插件行照常显示但无市场相关入口 | PluginsPage.qml 四处 `supports(...)` 门控 ＋ `switchView` 二次保险；冒烟 L3d-1…L3d-4、L3b-4 |
| L15 | 切到 pi／openclaw／grokbuild | 在发现视图点「安装」 | **先弹确认框**（标题「安装 X？」、正文说明会以你的权限运行并授予声明的能力），确认后才装；切回 claude/codex 则直接装不弹框 | PluginsPage.qml `requestInstall` 分流；冒烟 L6-1…L6-5 |
| L16 | 切到 openclaw 装成功 | 看成功提示 | 描述行是「改动在 OpenClaw **Gateway** 重启后生效。」；其余六个应用是「改动在新的 <品牌名> 会话中生效。」 | pluginApps.js `restartNoteKey`；PluginsPage.qml `_restartNote()`；冒烟 L7-1…L7-4 |
| L17 | mock `setCliMissing("pi")` | 切到该应用 | **整页**显示「未安装 <应用>」＋「插件通过 … 命令行管理。请先在「应用」页安装…」＋重试按钮；**不弹 toast**；通用的红色读取失败块不再同时出现 | PluginsPage.qml `_cliMissing` ＋ `cliMissingCol` 块（与通用块互斥）；mock setCliMissing；冒烟 L3c-1…L3c-8 |
| L18 | mock 注入对应错误码 | 触发安装失败 | AUTH_REQUIRED → 「<应用> 需要先登录账号。请在终端里运行 <登录命令> 登录…」；IN_USE → 「…正被其他 <应用> / <CLI> 进程占用…」；未知错误码原样透传原文 | PluginsPage.qml `describeActionError`；冒烟 L5b-2…L5b-6（含「两个 UPDATE 码未接仍原样透传」这条防自欺断言） |

**验证状态（第二批）**：qmllint 0 Error（告警类别仍只有既存 `[missing-property]`／
`[unqualified]` 两类，实例 67→66，无新类别）；新冒烟套件
`tests/smoke/smoke-plugins-lbatch2.mjs` **52 条全过**（七应用与 catalog 逐位对拍、五位功能位
逐条对拍上游、`describeActionError` 与 `restartNoteKey` 从源码抠出来在 vm 真跑）；
连同第一批共 **91 条**，原有五套冒烟仍 exit 0；check-qml-js（已确认覆盖新文件
`pluginApps.js`）／check-decl-order／check-i18n 三门禁干净。
**未验证**＝真实窗口渲染与真机端到端；尤其七个应用中多数在本机未必装了 CLI，
真机大概率直接落进 L17 的空态路径——那不是缺陷，但 ui-verify 时要预先知道这一点。

---

## V1.3 L 批第三批增补验收（L19–L20，2026-12-25）

L2 更新插件 ＋ L5 剩余的两个 UPDATE_* 分支。至此上游 plugins.ts 的**十条命令全部在册且
全部被消费**（探针复跑确认：QML 消费列十条全 Y）。

### 实施要点

| 项 | 落点 |
|---|---|
| L2 更新按钮 | 已安装列表行内新增「更新」按钮，受 `features.update` 门控（上游 `canUpdate={features.update}` PluginsPage.tsx:788、菜单项 :1276-1279；本端无下拉组件 → 平铺为行内按钮，与本页既有惯例一致） |
| L2 四种结果分流 | `doUpdate()`：`outcome.changed` **二分**——true→`toast.updated{name}`、false→`toast.upToDate{name}`，**两者都是 success**（changed=false 不是失败，上游 :393-398）；失败→标题 `toast.updateFailed{name}` ＋ 按两个错误码追加专用描述行（`updateNeedsReinstall`／`updateUnsupportedSource`，上游 describeError :404-407）。后端这两个码是裸串（services/plugin_manager/mod.rs:57／61），故用 indexOf 匹配 |
| 错误展示的一处妥协 | 上游把「标题」与「描述行」分给 toast 的两个字段；本端 `actionError` 只有一条文本，故拼成「标题：描述」。另外后端原文若就是那个裸码本身，不再重复贴一遍给用户 |
| L5 收尾 | 六个错误码全部处理完毕：AUTH_REQUIRED／IN_USE／NEEDS_TERMINAL_CONFIRM 三个在第二批、两个 UPDATE_* 在本批、CLI_NOT_INSTALLED 走整页空态（第二批） |

**已知限制**：mock 的 `update_plugin` 缺省回 `changed:false`（已是最新）——这是真实后端对
无更新插件的行为；要测「有更新」路径须先 `setUpgradeOutcome(app, id, {changed:true})`。
两条注入路径都有断言覆盖。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| L19 | 当前应用 features.update=true（除 mcode 外的六个）且已装有插件 | 看已安装列表行 | 出现「更新」按钮；切到 mcode 则**消失**。点击后：有新版本→success「已更新 X」并刷新列表；无新版本→success「X 已是最新版本」（**不是失败提示**） | PluginsPage.qml `doUpdate()` ＋ 行内按钮；mock `update_plugin`；冒烟 L2-3／L2-4／L2-12…L2-14／L2-21／L2-24 |
| L20 | mock `setUpgradeOutcome(app,id,{throw:"PLUGIN_UPDATE_NEEDS_REINSTALL"})`（或 UNSUPPORTED_SOURCE） | 点「更新」 | 显示「更新 X 失败：<该插件装在旧版 Antigravity 用的目录里…／这个插件不是从 Antigravity 市场安装的…>」；未知错误码则原样附上后端原文 | PluginsPage.qml `doUpdate()` 的 catch 分流；冒烟 L2-17／L2-18／L2-19；四个文案键均在仓核过（L2-23 逐键断言） |

**验证状态（第三批）**：qmllint 0 Error（告警类别仍只有既存两类，无新类别）；新冒烟套件
`tests/smoke/smoke-plugins-lupdate.mjs` **29 条全过**（`doUpdate` 是从 QML 源码抠出来在 vm
真跑的四种结果路径，含「changed=false 走 success 而非 error」这条容易写反的分支）；
连同前两批共 **120 条**，八套冒烟全 exit 0；check-qml-js／check-decl-order／check-i18n
三门禁干净；ui-coverage 口径变化：QML 消费命令 161→**164**、backend 注册 **239**。
**未验证**＝真实窗口渲染与真机端到端。

**过程中修掉的两处测试脚手架问题**（不是产品代码的 bug，记下来免得下次重踩）：
① `reload()` 在 QML 里是无 id 限定符的根成员调用，vm 上下文必须平铺同名绑定，否则计数
永远为 0 而断言假失败；② Promise 两级 then/catch 链需要 `setTimeout(…,0)` 而非
`setImmediate` 才能等到落地。
