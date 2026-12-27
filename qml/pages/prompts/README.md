# Prompts 页（qml/pages/prompts）

提示词管理页（Phase 3B），mock 驱动，结构对齐上游 `cc-switch/src/components/prompts/`。
契约见 `docs/CONTRACT.md` §3；命令与字段逐字核对自上游 `src/lib/api/prompts.ts`。

## 文件职责

| 文件 | 职责 |
|---|---|
| `PromptsPage.qml` | 页面入口：应用下拉（17 个支持 prompts 的应用）、搜索、提示词列表（名称/说明/已启用徽标）、选中查看内容（只读多行）、启用切换、删除确认、目标文件位置两项（打开文件夹/复制路径）、错误态+刷新重试 |
| `promptApps.js` | 静态内嵌的支持 prompts 的应用清单（17 条 key/text）＋ `displayName()`／`indexOfApp()` 纯函数（V1.3 P4；来源 shared/catalog/appSpecs.json 的 APP_IDS_WITH.prompts） |
| `PromptFormDialog.qml` | 新增/编辑对话框：name（必填）、description（可选）、content 多行文本；保存走 `upsert_prompt` |
| `mock.js` | fixtures + `Api.registerMock`（仅无 backend 上下文时生效）；`.pragma library`；含 P2 两条命令与 17 应用 fixture |
| `qmldir` | `module PagesPrompts`，导出 `PromptsPage`（供外壳 `import PagesPrompts` 挂载；也可直接按文件路径加载） |
| `README.md` | 本文件 |

## 数据契约（上游 prompts.ts 原文核对）

- `get_prompts { app }` → `Record<string, Prompt>`（对象 map，键=id）
- `upsert_prompt { app, id, prompt }` → void
- `delete_prompt { app, id }` → void
- `enable_prompt { app, id }` → void（切换启用态）
- `Prompt = { id, name, content, description?, enabled, createdAt?, updatedAt? }`

真实 backend（`backend/src/host/mod.rs`）**当前未注册这组命令** → 真实环境 invoke reject
"未注册的命令: get_prompts"，页面在错误区显示该可读信息并提供「重试」。后端会话注册后
本页无需改动即可工作（形状已对齐）。

## mock 覆盖

命令：上述 4 个全部覆盖。fixtures：claude 2 条（一启用一带 description、一带时间戳）、
codex 1 条、gemini 空 map。变更类命令真实改写内存 fixtures（增删改/启停后刷新可见）。
`upsert_prompt` 校验 name 非空、content 为字符串，错误文案模拟后端风格。

## 与上游对照（取舍）

| 上游 | 本项目 |
|---|---|
| `PromptLibrary.tsx` + `PromptListItem.tsx` | 左列 Rectangle 委托列表（名称/说明/徽标/选中高亮） |
| `PromptPageFrame.tsx` / `PromptPanel.tsx` | 右侧只读 `Fluent.TextEdit` 查看正文 |
| `PromptFormPanel.tsx` | `PromptFormDialog`（name/description/content；上游按应用的差异化面板、hermes/pi 特例、字节数提示未做） |
| `promptUtils.tsx` 文件名推断、复制对话框、`PromptCopyDialog` | 未做 |
| Pi/Hermes 专属命令（`*_pi_prompt_*`） | 未做（本页三 tab 不含 pi/hermes） |
| `import_prompt_from_file` / `get_prompt_file_location` / `open_prompt_folder` / `get_current_prompt_file_content` | 未做（导入文件与文件位置展示留待下轮） |

应用 tab 值对齐上游 `AppId`：`"claude"`/`"codex"`/`"gemini"`。

## 挂载方式

外壳统一挂路由（本会话不改 AppShell）。两种方式均可：

```qml
// 方式一：qmldir 模块（若外壳 import path 含 qml/pages）
import PagesPrompts
PromptsPage { anchors.fill: parent }
// 方式二：文件路径
Loader { source: Qt.resolvedUrl("../pages/prompts/PromptsPage.qml") }
```

根为 `Item`，自带工具行（tab/刷新/添加），不依赖外壳页头。i18n 假设：内置中文文案
（语义取自 `shared/locales/zh.json` prompts.*），不接外部翻译函数。

## 验证状态

- qmllint（Qt 6.11.1，`-I <PrismQML 仓库>/prismqml -I <Qt>/qml`）：**0 Error / 27 Warning**。
  其中 25 条 PrismQML 缺 `.qmltypes` 的 `Member "..." not found on type "QObject"`（token 已对照
  `PrismEnums/*.qml` 源码核实存在），2 条 TextEdit `text` 属性类型元数据告警（与 providers 页同款，非语法错）。
- node 冒烟（加载 mock.js 按 api.js 契约跑全链路）：get/upsert（含 name 必填拒绝）/enable 切换/delete/gemini 空 map 全部通过。
- **未验证**：真实窗口渲染；真实 backend 注册后的端到端（backend 尚未实现这组命令）。

---
## Prompts 页人工验收步骤（R1–R8）

| # | 前置条件 | 操作 | 预期结果 | 命令（文件:行） |
|---|---|---|---|---|
| R1 | 有提示词 | 打开 Prompts 页 | 列表按名称排序显示（名称/说明/已启用徽标） | `get_prompts {app}` PromptsPage.qml:52 |
| R2 | 三个 tab | 切 Claude/Codex/Gemini | 各自独立加载 | 同上 |
| R3 | 列表非空 | 点某条 | 右侧只读显示正文 | 本地状态 |
| R4 | — | 「添加提示词」→ 名称留空保存 | 「名称必填」红字，对话框不关 | PromptFormDialog `_save` 校验 |
| R5 | 同上 | 填 name/description/content 保存 | 成功、关闭、列表出现 | `upsert_prompt {app,id,prompt}` :298 |
| R6 | 编辑已有条目 | 「编辑」改内容保存 | 更新成功；原 id/createdAt/enabled 保留 | `upsert_prompt`（同 id）:298 |
| R7 | 某条未启用 | 行内「启用/禁用」 | 徽标切换并持久 | `enable_prompt {app,id}` :303 |
| R8 | 某条存在 | 行内「删除」→ 确认 | 确认后消失 | `delete_prompt {app,id}` :322 |

#### 资源
随包：`PromptsPage.qml` / `PromptFormDialog.qml` / `mock.js` / `qmldir`。
---

## 剩余缺口（2026-12-25 盘点，只读未动工）

指挥官派单：盘 Prompts 页相对上游 `PromptPanel` 还缺什么，套用 MCP 那次的盘点格式。
**结论先给**：命令层有缺口——上游 `lib/api/prompts.ts` 共 **14 条**命令，backend 注册了
**13 条**（唯一漏注册的是 `import_prompt_from_file`），我方 QML 只消费了 **4 条**。所以
prompts 与 MCP 不同：MCP 是「命令全通、只差 UI」，prompts 是「九条命令已注册但无人调用，
其中一条还得先让后端补注册」。

### 命令层逐条核对

| 命令 | 上游出处 | backend 注册 | 我方 QML 消费 |
|---|---|---|---|
| get_prompts | prompts.ts:33-35 | reg! mod.rs:638 | ✓ `refresh()` PromptsPage.qml:52 |
| upsert_prompt | prompts.ts:37-39 | reg! mod.rs:642 | ✓ `_upsert()` :298 |
| delete_prompt | prompts.ts:41-43 | reg! mod.rs:646 | ✓ `_deleteConfirmed()` :322 |
| enable_prompt | prompts.ts:45-47 | reg! mod.rs:650 | ✓ `_toggleEnabled()` :303 |
| **import_prompt_from_file** | prompts.ts:49-51 | **✗ 未注册**（backend/src/commands/prompt.rs:57-64 有实现、lib.rs:1766 挂了 Tauri command，但 host/mod.rs 无 `reg!`） | ✗ |
| get_current_prompt_file_content | prompts.ts:53-55 | reg! mod.rs:654 | ✗ |
| get_prompt_file_location | prompts.ts:57-59 | reg! mod.rs:658 | ✗ |
| open_prompt_folder | prompts.ts:61-63 | reg_sync! mod.rs:687 | ✗ |
| get_pi_prompt_file | prompts.ts:65-67 | reg! mod.rs:1053 | ✗ |
| replace_pi_prompt_file | prompts.ts:69-75 | reg_sync! mod.rs:1229 | ✗ |
| delete_pi_prompt_file | prompts.ts:77-80 | reg_sync! mod.rs:1240 | ✗ |
| list_pi_prompt_templates | prompts.ts:82-84 | reg! mod.rs:1050 | ✗ |
| upsert_pi_prompt_template | prompts.ts:86-95 | reg_sync! mod.rs:1250 | ✗ |
| delete_pi_prompt_template | prompts.ts:97-104 | reg_sync! mod.rs:1262 | ✗ |

（注册形态区分 `reg!`／`reg_sync!` 是按 mod.rs 实际写法记的，行号为 2026-12-25 当场读取。
⚠ 总注册数两个口径不一致，如实记下不合并：探针按 `reg(_sync)!("名字"` 正则数得 **227**，
`tools/check-ui-coverage.mjs` 同轮实跑得 **228**（差 1 条，未查是哪条——可能是宏跨行写法
或注释里的样例被某一侧算进去）。本表只关心单条命令在不在册，不受这个 ±1 影响。）

### UI 功能缺口（按性价比排序）

上游面板结构：`App.tsx:1925-1937` 挂 `PromptPanel`，其内部组合
`usePromptPageCommon`（目标文件位置＋更多菜单）、`PromptLibrary`（列表＋搜索）、
`PromptCopyDialog`（复制到别的应用）、`PromptFormPanel`（新增/编辑表单）。另有 Pi 专用
面板 `PiPromptPanel` ＋ `PiNativePromptResources`（原生提示词资源，走 pi_* 六条命令）。

| # | 缺口 | 上游出处 | 需要新面板？ | 估工作量 |
|---|---|---|---|---|
| **P1** | **「导入现有内容」**：把应用现有的提示词文件读进库（不是选文件对话框——后端直接读既定路径的文件）；成功后 toast 带「撤销」（撤销＝删掉刚导入那条）。另有**导入前置判定**三态文案：文件不存在／文件为空／内容与库里某条重复 | `PromptPanel.tsx:357-378 handleImport`、`:456-478 importReason/fileMeta`、入口 `:496-500 moreItems`、hook `usePromptActions.ts:289-304`（成功后 reload＋toast，失败 `prompts.importFailed`） | 否——一个菜单项＋一条 toast；判定文案若要做需一小块提示 | **低-中**：裸接约 30 行；含三态判定约 60 行。**阻塞在 backend**：`import_prompt_from_file` 未注册（见上表），需后端会话补 `reg!`。注意它**不需要文件选择器**——`services/prompt.rs:227-250` 直接 `read_to_string(prompt_file_path)`，所以宿主能力不构成障碍 |
| **P2** | **「更多」菜单两项**：①打开所在文件夹 ②复制文件路径。取 `get_prompt_file_location` 的 `path`/`displayPath`（displayPath 把主目录缩写成 `~`）。⚠ 盘点初稿写成「三项」有误：`prompts.copyFolderPath`（复制文件夹路径）这个键虽在词典里，但主面板不用它——唯一消费者是 Pi 面板 `PiPromptPanel.tsx:421`，属 P8 范围，不在本批 | `usePromptPageCommon.ts:26-52`（moreItems＝open-folder ＋ copy-path 两项）、`:39-50`（copyText＋copiedPath/copyFailed 文案）、`lib/api/prompts.ts:57-63` | 否——两个菜单项 | **低**：约 30 行。两条命令已注册（mod.rs:665、:694）；`PromptFileLocation` 为 camelCase `{path, displayPath}`（commands/prompt.rs:73-78 `rename_all="camelCase"`，已核）；复制走 `copy_text_to_clipboard {text}`（mod.rs:1099，入参结构 `ClipboardTextArgs{ text }`） |
| **P3** | **搜索框＋命中计数**：按 id/name/description/content 过滤，trim＋toLocaleLowerCase；命中数走 `prompts.searchFound`；空结果文案 `prompts.noSearchResults{query}`；带清除按钮 | `PromptLibrary.tsx:31-42 filterPromptEntries`、`:61-71`（过滤与清除按钮）、`PromptPageFrame.tsx:192-217 PromptSearch` | 否——一个 LineEdit＋纯函数 | **低**：约 45 行。**i18n 键全已在仓**（`prompts.searchPlaceholder`=「搜索名称、说明或正文」、`.searchAriaLabel`、`.noSearchResults`、`.clearSearch`、`.searchFound` 五条均已核在 zh_CN.json） |
| **P4** | **应用 tab 只有 3 个，上游 17 个**：我方 `appItems` 硬编码 claude/codex/gemini（PromptsPage.qml:31-35）；上游按 `APP_IDS_WITH.prompts` 过滤可见应用（`App.tsx:1928-1934`），catalog 里该集合是 **17 个**（claude/codex/gemini/grokbuild/opencode/hermes/pi/mcode/kimi/dsh/agy/omp/copilot/workbuddy/codebuddy/zcode/qoder） | `config/appSpecs.ts:372-377 APP_IDS_WITH`（本仓已有导出：`shared/catalog/appSpecs.json` 的 `APP_IDS_WITH.prompts`，17 条已核）、`App.tsx:1925-1937`（含 claude-desktop 连带可见与 promptsApp 兜底两条特例） | 否——换数据源即可，但 tab 条数从 3 变 17 会挤爆一行 | **中**：约 40 行＋**必须配 P3 的换行处理**（MCP 工具行裁切同款问题，可用 Flow，先例 AppsPage.qml:260）。数据已在 catalog，无需新提取 |
| **P5** | **复制到其它应用**：勾选多个目标应用后逐应用 upsert 一份副本（各自独立、不联动），部分失败要列出失败应用名 | `PromptCopyDialog.tsx`（189 行整件）、`PromptPanel.tsx:401-452 handleCopyToApps`（逐目标 upsert → delete 回滚失败项 → `prompts.copyDialog.failed{apps}`） | **是**——需一个勾选对话框（可照本仓 `McpDiscoveryDialog.qml` 形态做） | **中-高**：约 120-150 行。仅当 P4 把应用数提到 >1 时才有意义（3 个 tab 时价值有限） |
| **P6** | **删除/停用带撤销 toast**：删除不弹确认框，删完给「撤销」（写回原 id/原位置/原更新时间）；停用给「撤销」＝重新启用。还有「启用前文件里有库里没有的内容→后端会存成一条 `backup-` 原始提示词」的说明文案 | `PromptPanel.tsx:210-241 performDelete`（无确认框＋onUndo 回写）、`:243-313 handleToggle`（previousActive 回启＋backup- 检测）、`:275-290`、`showPromptToast`（promptUtils） | 否，但要一个通用 undo toast（本仓 Toast 组件是否支持行动按钮待核） | **中**：约 80-100 行。与 UI_COVERAGE 挂起的 G5 撤销 toast 属同一件事，建议一并做 |
| **P7** | **外部改动自动重载**：窗口获焦／`profile-applied`／`prompt-imported` 三条触发路径重读列表，且与写锁互让（在途写入时排队、写完补跑） | `PromptPanel.tsx:104-148 runExternalReload/beginWrite/endWrite`、`:150-156`（focus）、`:158-167`（prompt-imported）、`:182`（profile-applied） | 否 | **中**：约 60-80 行。**已核实阻塞点**：壳级总线 `Theme.AppEvents` 存在（theme/AppEvents.qml），但当前只发三个事件——`config-imported`／`tray-refresh-requested`／`skills-migration`（App.qml:163-172），**无窗口焦点通道**；三条上游触发源里 focus 这条要外壳会话先补桥接，另两条本端暂无对应来源 |
| **P8** | **Pi 原生提示词资源面板**：Pi 专用的 system_override/system_append 两文件读写＋模板增删改（六条 pi_* 命令），含 revision 乐观并发（expectedRevision） | `PiPromptPanel.tsx`、`PiNativePromptResources.tsx`（UI_COVERAGE.md:217 已把它归为 prompts 页 B 类） | **是**——需一整块面板 | **高**：150+ 行，且六条命令全未消费。**建议最后做或单独立批**（只对 pi 一个应用有意义） |

### 已核实**不是**缺口的（别再当缺口接一遍）

- 列表加载/排序、新增、编辑、启用停用、删除（四条命令 + 空态 + 错误重试）：均已接
  （PromptsPage.qml:48-63 / :296-330，验收 R1-R8 在册）。
- 新增/编辑表单对话框 `PromptFormDialog.qml` ↔ 上游 `PromptFormPanel.tsx`：名称必填校验、
  编辑回填、保存回 upsert 都在。
- 应用 tab 切换即重拉（`onCurrentAppChanged: refresh()` :39，含快速切 tab 丢弃过期结果的
  代际判断 :53）。
- 左列表右详情双栏布局本身。

### 建议批次划分（状态列为 2026-12-25 实施后更新）

| 批 | 内容 | 状态 |
|---|---|---|
| P 批（一～三批合并） | **P3＋P4＋P2**（指挥官批准三项同批：P3 是 P4 前置、P2 成本低、三项都在同一文件） | ✅ **已实施**，验收见下方「V1.3 P 批增补验收」 |
| P1 批 | **P1 导入现有内容**（含三态判定文案） | ✅ **已实施**（2026-12-25，命令已注册于 mod.rs:661；QML+mock 完成，真机验证等 cargo 编译） |
| 挂起 | **P6 撤销 toast**（与 MCP G5 同一件事，宜合并）、**P7 外部重载**（需外壳会话先补窗口焦点通道，指挥官已转 shell 评估）、**P5 复制到其它应用**（等 P4 落地后再评估价值）、**P8 Pi 面板**（单独立批） | 维持挂起 |

### 验证状态

本节为纯盘点，**未写任何代码**。所引行号均于 2026-12-25 当场读取核对
（上游 `cc-switch/src` 与本项目 `backend/src/host/mod.rs`、`qml/pages/prompts`、
`shared/catalog/` 四处），非凭记忆。探针脚本 `_scratch/probe-prompts-reg.mjs` 可复跑
（输出上表命令层部分的原始结果）。

---

## V1.3 P 批增补验收（R9–R14，2026-12-25）

P3＋P4＋P2 三项实施（指挥官批准三项同批）。

### 形态裁决：P4 用下拉选择器而非平铺 tab

盘点时写的是「扩到 17 个 tab ＋ Flow 换行」。实施前重读上游发现**上游本身就不是平铺
tab**：`PromptPageFrame.tsx:221-300` 的 `PromptAppPicker` 是一个 Popover——触发器是单个
按钮（应用图标＋显示名＋该应用条数＋ChevronDown），弹层里才逐条列出全部应用并各自带
条数。所以本端改用 **ComboBox** 跟随上游形态，而不是把 SegmentedControl 撑到 17 格再换行：

1. 后者在宽窗口下与现状差得更远——17 个文字按钮即使折成两行，也和上游「一个按钮＋弹层」
   长得不一样；前者只改一处控件形态。
2. 省掉裁切问题：MCP 工具行那次要处理 Flow 适配（`Layout.margins` 失效、撑开器无效、
   子项高度自理三处连带），这里根本不需要。
3. 切换语义完全不变：`onActivated → page.currentApp = item.key → onCurrentAppChanged
   → refresh()`，**丢弃过期请求的逻辑原样保留**（PromptsPage.qml `refresh()` 内的
   `if (page.currentApp !== app) return` 判断，成功与失败两条路径都判——本轮顺手给 catch
   分支也补上了同样的代际判断，此前只有 then 有）。

**数据加载方式**：静态内嵌 `qml/pages/prompts/promptApps.js`（17 条 key/text），理由与
MCP presets.js、providers presets.js 相同——上游 `APP_IDS_WITH.prompts` 也是编译期常量
（appSpecs.ts:372-377），无命令无异步；仓内已有两处同款先例；此处仅 17 对字符串，异步化
只会让首屏「先空后现」。显示名照上游 `AppGlyph.tsx:7-27` 的品牌名（不翻译）。

### 实施要点

| 项 | 落点 |
|---|---|
| P3 搜索 | 谓词照抄上游 `filterPromptEntries`（PromptLibrary.tsx:31-42）：recordId/id/name/description/content 任一命中即保留，query 先 trim＋toLowerCase，空则返回全部。列表模型改为 `visiblePrompts`，delegate 改用 `item.modelData`（**过滤后两个数组下标不再对应**，继续用 `page.prompts[index]` 会张冠李戴）。零命中时主区整块隐藏，「搜不到」提示由搜索行的计数位承担（上游把它做成 sr-only 的 `role="status"`，本端显性化为可见文本，与 MCP G2 一致） |
| P4 应用清单 | `promptApps.js` 静态 17 条；`promptApps.displayName()`／`indexOfApp()` 两纯函数；ComboBox 的 model 用**字符串数组**（照 ProviderFormDialog.qml:289-293 先例），不假设 `{text}` 对象形状——PrismQML ComboBox 对对象 model 的取值约定本仓未验证过 |
| P2 更多两项 | `loadFileLocation()` 随 refresh 取 `get_prompt_file_location {app}`（失败降级 null，不打挂整页）；「打开所在文件夹」走 `open_prompt_folder {app}`；「复制文件路径」复制的是**完整 path**而非 displayPath 的 `~` 缩写形（上游 usePromptPageCommon.ts:43 明确传 `location.data?.path`），走 `copy_text_to_clipboard {text}`。位置未就绪时两项禁用 |

**偏离说明（两处，均已在代码注释标注）**：
1. 上游「更多」菜单里的第三项 `prompts.copyFolderPath`（复制文件夹路径）**主面板不用**
   ——唯一消费者是 Pi 面板 `PiPromptPanel.tsx:421`，属 P8 范围，故本批只做两项（盘点初稿
   写「三项」有误，已在上表更正）。另上游「更多」是 Popover，本端无下拉菜单组件 → 两个
   已就绪项平铺为工具行按钮（与 MCP 页 resync 按钮同一处理惯例）。
2. 上游搜索命中数是屏幕阅读器专用的 sr-only 文本；本端做成可见文本。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| R9 | 任意应用有提示词 | 在搜索框输入名称/说明/正文的子串（大小写混合、前后带空格） | 列表只剩命中项；计数显示「找到 N 个」；零命中显示「没有名称、说明或正文匹配"<词>"的提示词」且主区隐藏；点「清除搜索」复位全部 | PromptsPage.qml `_filtered()`／`visiblePrompts`／搜索行 RowLayout；文案键 prompts.searchPlaceholder/clearSearch/searchFound/noSearchResults 全部已在仓；冒烟 P3-2…P3-13 逐档验证（含中文、大小写、trim、单条只计一次） |
| R10 | — | 打开应用下拉 | 列出 **17** 个应用（Claude Code/Codex/Gemini CLI/Grok Build/OpenCode/Hermes/Pi/MiniMax Code/Kimi Code/DeepSeek Harness/Antigravity/Oh My Pi/GitHub Copilot CLI/WorkBuddy/CodeBuddy CLI/ZCode/Qoder CLI）；选任一应用后列表重载、搜索词保留 | promptApps.js（17 条，与 catalog APP_IDS_WITH.prompts 逐位一致）；PromptsPage.qml ComboBox；冒烟 P4-1…P4-10（含与 catalog 三方对拍、17 个 key 全部命中 backend `AppType::from_str` 字面量、逐个 get_prompts 不抛错） |
| R11 | 位置可读 | 点「打开所在文件夹」 | 文件管理器打开该应用提示词目录（目录不存在后端会先建，commands/prompt.rs:91-99）；失败 → error toast「没能打开文件夹」＋后端原文 | PromptsPage.qml `openFolder()`；mock open_prompt_folder |
| R12 | 同上 | 点「复制文件路径」 | 剪贴板得到**完整路径**（不是 `~/...` 缩写形）；toast「已复制 <完整路径>」；失败 → error toast | PromptsPage.qml `copyFilePath()`；冒烟 P2-6/P2-11 钉住「传的是 path 不是 displayPath」 |
| R13 | mock 注入 `setFileLocationError` | 切到任意应用 | 位置取失败时两个菜单项**禁用**（不是点了才报错）；页面其余功能不受影响 | PromptsPage.qml `loadFileLocation()` 的 catch 置 null ＋ 两按钮 `enabled:` 判空；冒烟 P2-8/P2-12 |
| R14 | 快速连续切两个应用 | 观察列表 | 只有最后一次应用的请求结果落屏；**失败也一样**——过期请求的错误不再覆盖当前应用的错误态 | PromptsPage.qml `refresh()` 的 then/catch 双分支代际判断（catch 分支为本轮补齐） |

**验证状态（P 批）**：qmllint 0 Error（告警类别仍只有既存 `[missing-property]` 与
TextEdit `text` 的 `[missing-type]`，README 早前已记后者为既有现象）；新冒烟套件
`tests/smoke/smoke-prompts-pbatch.mjs` **46 条全过**（P2/P3/P4 三组，其中 P3 的谓词是从 QML
源码抠出来在 vm 里真跑的，不靠读代码断言）；四个门禁 check-qml-js（已确认覆盖两个新/改
文件）／check-decl-order／check-i18n／check-ui-coverage 全过；原有四套冒烟仍 exit 0。
**未验证**＝真实窗口渲染与真实 backend 端到端（尤其 ComboBox 17 项的实际呈现、
`open_prompt_folder` 能否唤起文件管理器，须 ui-verify 实测）。

---

## V1.3 P1 批增补验收（R15–R17，2026-12-25）

「导入现有的内容」接线 ＋ 三态判定文案。命令 `import_prompt_from_file` 已由后端第二十批
注册（host/mod.rs:661），但**尚未 cargo 编译**，故本批只做 QML＋mock，真机验证待编译通过。

### 上游语义（逐条核过再写）

- 入口与流程：`PromptPanel.tsx:357-378 handleImport`——`beginWrite()` 写锁 → 调
  `importFromFile()` → toast → `endWrite()`；hook 在
  `usePromptActions.ts:289-304`（成功后 reload ＋ `prompts.importSuccess`，失败
  `prompts.importFailed`）。**不经文件选择器**：后端 `services/prompt.rs:227-257`
  直接 `read_to_string(prompt_file_path)` 读应用自己的既定路径文件。
- **返回值是新条目的 id，不是内容字符串**（prompt.rs:256 `Ok(id)`；id 形如
  `imported-<unix 时间戳>`，条目 `enabled:false`、`name:"导入的提示词 <日期>"`、
  `description:"从现有配置文件导入"`）。派单里说的「返回值是导入后的内容字符串」按后端
  实际实现取 id——已用冒烟 P1-13/P1-14 钉住（返回 id 且库里多一条、键就是该 id）。
- 三态判定：`PromptPanel.tsx:456-470`——`fileText === null` → `importReason.missing{file}`；
  `trim()` 后为空 → `importReason.empty{file}`；与库里某条 `content.trim()` **全等** →
  `importReason.duplicate{name}`。文件名走 `promptFileName(app)`
  （`promptUtils.tsx:14-34 PROMPT_FILE_NAME`，未列出的应用回退 `"AGENTS.md"`）。

### 实施要点

| 项 | 落点 |
|---|---|
| 文件原文取数 | `loadFileContent()` 随 refresh 与位置同批取 `get_current_prompt_file_content {app}`（回 string 或 null），带与 refresh 相同的代际判断丢弃过期请求 |
| 三态判定 | `_importReason()` 照抄上述三分支；两端 `trim()` 后比对；`duplicate` 的名字缺失时回退用 id |
| 首屏保护 | `_importReasonText()` 包装：`_fileContentLoaded` 未置位前一律返回空串——否则首屏会闪一下「CLAUDE.md 不存在」。切应用时该标志复位，不用旧应用的状态 |
| 按钮启用条件 | `_importBlocked`＝missing 或 empty 两种状态禁用。**偏离上游一处**：上游这两态不禁用按钮（点了才吃后端错误），本端改为预先禁用——因为这两态本地已知（文件原文已读到），让用户白点一次没意义。duplicate 态仍允许点（上游也只提示不拦） |
| 文案 | 全部走仓内既有键：`prompts.importCurrent{file}`、`.importReason.missing/.empty/.duplicate`、`.toast.imported{path}`、`.importFailed`，均已核在 zh_CN.json |
| 文件名表 | `promptApps.js` 新增 `PROMPT_FILE_NAMES` ＋ `promptFileName()`，照抄上游 `promptUtils.tsx:14-34`；表里**没有** dsh/agy/zcode/qoder 四项（上游 Partial<Record> 就没写），它们走回退值 AGENTS.md——照抄不自行推断 |

**偏离说明（一处）**：见上表「按钮启用条件」。另入口形态同 P2——上游在 Popover 菜单里，
本端平铺为工具行按钮，三态原因作为按钮右侧说明文字。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| R15 | 当前应用的提示词文件存在且有内容 | 看工具行 | 「导入当前的 CLAUDE.md」（文件名随应用变：gemini→GEMINI.md、hermes→SOUL.md、copilot→copilot-instructions.md…）；旁边**无**原因文案；点击后新条目出现在列表顶部附近、`enabled` 为关、toast「已导入 <路径> 的内容，文件没有改动」 | PromptsPage.qml `importCurrent()`／`_importBlocked`；promptApps.js `promptFileName()`；冒烟 P1-1/P1-2/P1-13…P1-16 |
| R16 | 文件不存在 / 内容为纯空白 / 内容与库里某条完全相同 | 分别切到这三种状态 | 按钮旁依次显示「<文件> 不存在，没有可导入的内容」「<文件> 是空的…」「文件内容已经在列表里：「<那条的名字>」」；前两种状态下按钮**禁用**，第三种仍可点 | PromptsPage.qml `_importReason()`；冒烟 P1-4…P1-9 逐档真跑验证（含 trim 比对、名字缺失回退 id、undefined 与 null 同判） |
| R17 | mock 注入 `setFileContentError` | 切到任意应用 | 读文件失败按「不存在」处理（按钮禁用＋原因文案），不打挂整页其余功能 | PromptsPage.qml `loadFileContent()` 的 catch 置 null；mock `setFileContentError`；冒烟 P1-17 |

**ComboBox 风险对照（指挥官转来的 shell 调查项）**：`ComboBoxCore.qml:145/177` 那组
`sync` / `_getItemText is not a function` 报错发生在**库内部**——`:145` 调
`cascadeController.sync()`（该方法确实存在于
`_internal/ComboBoxCascade.qml:32`），`:171` 的 `_getItemText` 转调
`_methods.getItemText`，而 `ComboBoxMethods.js:199` 确有 `getItemText(model, index)`。
即两处被调函数都在册，报错更像 QML-JS 引擎解析跨文件 `.js` 导入成员的问题，不是调用方
model 形态问题。我方用法已对齐仓内最不易出错的写法：**纯字符串数组 model**
（ProviderFormDialog.qml:289-293 同款），且全仓无人对 ComboBox 做过动态增删
（`addItem/removeItem/insertItem/clear` 零调用）。shell 结论出来后再决定是否调整。

**验证状态（P1 批）**：qmllint 0 Error（告警类别无新增）；冒烟套件累计 **68 条全过**
（P1 新增 22 条，其中三态判定谓词是从 QML 源码抠出来在 vm 里真跑的）；原有四套仍 exit 0；
四个门禁全过；ui-coverage 口径 QML 消费命令 159→161。
**未验证**＝真机端到端（`import_prompt_from_file` 所在第二十批尚未 cargo 编译，
真机验证等编译通过后再做）。
