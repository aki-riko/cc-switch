# MCP 页（Phase 3B，2026-12-23）

## 文件

```
qml/pages/mcp/
├── McpPage.qml         # 列表 + app tab + 启停 + 全部启停 + 删除确认 + 新增/编辑入口
│                      #   + 「按这里的开关重写各应用配置」（V1.3 F 批 resync）
│                      #   + 搜索/不可读提示条（V1.3 M 批 G1-G3）+ 文档链接（G6）+ 错误 Toast
├── McpFormDialog.qml   # 新增/编辑表单（MaskedDialog）
├── McpDiscoveryDialog.qml # 未纳管导入勾选对话框（Phase 6）
├── mock.js             # 无 backend 时的最小 mock（幂等 ensureRegistered(Api)）
├── presets.js          # MCP 预设静态目录（id/docs/homepage 五条）＋ docsUrlOf/hasDocs
│                      #   纯函数（V1.3 G6；来源 shared/catalog/mcpPresets.json）
└── qmldir              # module PagesMCP（AppShell import "../pages/mcp" as PagesMCP）
```

挂载：`shell/AppShell.qml` 中 `currentKey === "mcp"` 时 Loader 实例化
`PagesMCP.McpPage`（与 settings 页同款模式）；StackedWidget 的 mcp 槽位仍生成但
`visible=false`。prompts/usage 等其余路由未挂（后续统一）。

## 命令映射（照抄上游 src/lib/api/mcp.ts v3.7.0，未猜）

| UI 动作 | 命令 | 入参 | 返回 |
|---|---|---|---|
| 加载列表 | `get_mcp_servers` | 无 | `McpServersMap` = `{id: McpServer}` |
| 新增/编辑保存 | `upsert_mcp_server` | `{ server }`（完整 McpServer） | void |
| 删除 | `delete_mcp_server` | `{ id }` | boolean |
| 单行启停开关 / 全部启停 | `toggle_mcp_app` | `{ serverId, app, enabled }` | void |
| （mock 已备、UI 未接） | `import_mcp_from_apps` | `ids ? { ids } : undefined` | number |
| （mock 已备、UI 未接） | `get_unreadable_mcp_servers` | 无 | `UnreadableEntry[]` |

**未接的上游能力**（原因注明）：
- `scan_unmanaged_mcp_servers`（发现导入）与 `start/cancel_mcp_connectivity_checks`
  走 Tauri `Channel` 回调，契约 §2 注明 Phase 2 才支持；本轮不做。
- `resync_mcp_to_apps`（重同步到各应用）P3 后续批次。
- 上游 AppMatrix 是「每服务器 × 全应用」矩阵；本页简化为 claude/codex/gemini
  三个主应用 tab（`SegmentedControl`），开关即对当前 tab 应用调 toggle_mcp_app——
  数据层不失真（写回仍按 apps[app] 布尔），只是 UI 不展示其余十几个应用列。

## 字段映射（对照 src/types.ts:896-955）

- `McpServer`：取 `id/name/description/server/apps` 渲染；`tags/homepage/docs`
  表单未做（可选字段，P3 后续补）。`enabled?/source?` 为 v3.6 兼容字段，忽略。
- `McpServerSpec`：stdio → `command/args[]/env{}`；http/sse → `url/headers{}`。
  表单按 type 分段显示；env 以「一行一个 KEY=VALUE」编辑（对齐词典
  mcp.env 文案），args 以空格分隔。
- `McpApps`：必填键 claude/codex/gemini/opencode/openclaw/hermes；新建服务器时
  McpFormDialog 填六键全 false，之后由行内开关逐个打开。
- 表单校验消息用词典 key：mcp.error.idRequired / mcp.error.commandRequired /
  mcp.wizard.urlRequired（均已核实存在于 shared/locales/prismqml/zh_CN.json）。
- 删除确认文案 mcp.confirm.deleteMessage（{{id}} 插值走 Theme.I18n.fmt）。

## 未纳管发现（Phase 6，2026-12-23）

命令 `scan_unmanaged_mcp_servers`（**无参**；backend host/mod.rs:428 `reg!` + commands/mcp.rs:61）。

真实契约（backend/src/services/mcp.rs:24-37，两结构体均 `#[serde(rename_all="camelCase")]`
→ JSON 键为 camelCase）：

```jsonc
{ "servers": [ { "id": "<名字>", "apps": ["claude", ...] } ],  // UnmanagedMcpServer
  "failedApps": ["opencode"] }                                  // McpDiscoveryResult.failed_apps
```

连接定义与凭据不出后端——条目只有名字与「在哪些应用里发现」。

| UI | 上游依据 | 实现 |
|---|---|---|
| 何时扫 | useMcp.ts:18-26（仅 MCP 页挂载时拉、staleTime 30s、retry:false）+ UnifiedMcpPanel.tsx:200（列表就绪后才查） | `load()` 成功后自动 `scanUnmanaged()`；工具行「重新检查」按钮 = 手动重扫 |
| 横幅 | UnifiedMcpPanel.tsx:768-800 NoticeSlot/Notice + `showDiscovery` 判定（:202-206 排除已忽略集合） | Rectangle（statusLevel attention/error 背景 token）+ `discovery.available`(count) / `.partial`(apps) / `.failed` + 「查看并导入」「忽略」 |
| 勾选导入对话框 | McpDiscoveryImportDialog.tsx：初始全选（:35-37）、搜索过滤（:39-44 按 id 与 app 标签）、全选/全不选、每行 id + `discovery.foundIn`(apps)、主按钮 `discovery.submit`(count) 且 count=0 禁用、宽 560 | `McpDiscoveryDialog.qml`（MaskedDialog）逐项对应；`onImported(ids)` → `importSelected(ids)` |
| 导入调用 | mcp.ts:86-89 `invoke("import_mcp_from_apps", ids ? {ids} : undefined)` | `Api.invoke("import_mcp_from_apps", { ids })`（只导勾选的名字），成功 Toast `mcp.unifiedPanel.importSuccess`(count) 后 load+rescan |

文案 key（均已核实存在于 zh_CN.json）：`mcpPage.discovery.{available,review,ignore,failed,partial,readOnly,retry,dialogTitle,dialogLead,foundIn,selectAll,selectNone,submit,searchPlaceholder}` + `mcpPage.listSeparator`。

**已知偏差**：①扫描不做 30s staleTime 缓存（每次 load/rescan 都实发请求，频率远低于阈值，无感差异）；②「忽略」只在本次会话内存中生效，不落盘（上游 dismissedDiscovery 同为组件状态）；③连通性检查（start/cancel_mcp_connectivity_checks，Tauri Channel 类）仍未接。

## 错误态

任何命令 reject（含真实 backend「未注册的命令: xxx」）→ 错误 Toast 标题为命令名、
正文为后端错误文本；页面不崩、保留已有列表。全部启停的部分失败逐条 Toast +
汇总 `common.bulkToggleFailed`（{{count}} 插值）。

## mock 覆盖（仅无 backend 上下文生效）

- fixture：2 台服务器（`mcp-server-time` stdio、`mcp-fetch-http` http），apps
  布尔若干，字段形状与 types.ts 一致。
- 6 个 registerMock 覆盖上表全部命令；`toggle_mcp_app`/`delete_mcp_server`/
  `upsert_mcp_server` 直接改内存 map，重载可见效果。
- node 等价性测试：**未做**（mock 逻辑简单直读，留待宿主冒烟覆盖）。

## V1.1 连通性检查（Channel→事件通道）

| 内容 | 上游出处 | 要点 |
|---|---|---|
| 命令与入参 | `src/lib/api/mcp.ts:26-37` | `start_mcp_connectivity_checks { serverIds }` → batchId；上游经 Tauri Channel 回结果，本项目改为返回 `{ requestId }` + 事件 `<cmd>:chunk/:done/:error` |
| 单条结果字段 | `src/lib/api/mcp.ts:16-20 McpConnectivityResult` | `{ serverId, status }`，status 值域 `"connected" \|"authRequired" \|"failed"` |
| UI 语义 | `src/hooks/useMcpConnectivity.ts:28-90` | 页面本地、仅用户触发、无轮询/重试/持久化；发出前目标置 checking；`"failed"` → `"disconnected"`（:79-81）；五态 unchecked/checking/connected/authRequired/disconnected（:5-11） |
| 按钮文案 | `zh.json mcpPage.checkConnectivity` | 「检查连通性」 |

实现：工具行新增「检查连通性」按钮 → 只检查当前 tab 启用的服务器（`_enabledFor`），
先把它们置 `checking`，订阅三个事件按 `payload.requestId === _batchId` 过滤，逐条落定到
`_connectStates[serverId]`，`:done`/`:error` 时 `_teardownConnectivity()`；
`Component.onDestruction` 同样退订。列表每行下方显示状态文本（已连通/需要授权/连接失败/检查中…），
颜色走 `statusLevel.getColorByLevel`（StateColor 无 success/warning 成员）。
**后备**：命令 reject（backend 未注册）时以 Toast 显示后端消息，既有列表与交互不变。

### cancel 接入（照上游，附出处）

上游三处调 cancel，全部照接：

| 时机 | 上游出处 | 本页对应 |
|---|---|---|
| 发起新批次前先取消在跑的旧批 | `useMcpConnectivity.ts:104-107`（checkAll → cancelAll）+ `:84-92`（cancel 闭包：未落定的 id 置回 `"unchecked"`，再 `batch.then(id => cancelConnectivityChecks(id))`，`.catch(()=>{})` 吞错） | `checkConnectivity()` 开头调 `_cancelRunningChecks()` |
| 组件卸载 | `useMcpConnectivity.ts:42`（`useEffect(() => cancelAll, [cancelAll])`） | `Component.onDestruction: _cancelRunningChecks()` |
| 取消命令本身 | `lib/api/mcp.ts:38-42 cancelConnectivityChecks(batchId)` → `invoke("cancel_mcp_connectivity_checks", { batchId })`，返回 void | `_cancelRunningChecks()` 内同名调用，键 `batchId`（INVENTORY B 类 §3 确认：参数 `{batchId}`、返回 null、无事件） |

差异说明：上游 cancel 后不退订 Channel（靠 `disposed` 标志丢弃结果）；本项目退订三个
事件并把 `_checking` 复位——语义等价且更干净，因为 B 类契约下事件是全局订阅制。

### mock 覆盖

`start_mcp_connectivity_checks`：按 serverIds 顺序推 chunk（第 1-2 个 connected、第 3 个
authRequired、其余 failed）后 `:done`（payload `{requestId, received}`，对齐 INVENTORY §3），
requestId 自增；`cancel_mcp_connectivity_checks`：记录 batchId 并返回 null。

### 状态与剩余验证项（2026-12-24 更新）

**已闭环**：backend 185 版已编译并过 host selftest——`:done{received}` 契约落地
（host/mod.rs:2118-2127 total==0 立即发 `{requestId,received:0}`、:2140-2146 收齐即发），
selftest 覆盖零结果/未知 id/取消路径（INVENTORY「B 类」⑤ 修复记录）。QML 侧静态核对：
- received=0 时 `:done` → `_teardownConnectivity()`（McpPage.qml:139-145）置 `_checking=false`，
  按钮恢复可用——已解除"停在检查中"的旧缺口；本轮再加一层：received < ids.length 时把仍停在
  checking 的条目复位 unchecked（:95-102），避免部分结果缺失时长挂"检查中…"。
- `:error` 事件本端 backend 不发射（INVENTORY 注明，失败落 status:"failed"），
  McpPage 的订阅是无害防御分支，保留。

**仍需真实窗口验证**：连真机 MCP server 的 connected/authRequired/failed 三态显示；
连点两次按钮的取消-重开时序；大列表（数十台）逐条出结果的渲染流畅度；
`get_session_image`/图片块（属 sessions 页）同窗口顺带看。

## 验证状态

- qmllint（全量含本目录）：见本轮回报（0 Error；Warning 分类如实报）。
- **真实窗口渲染未验证**（本会话无 cargo/宿主）；MaskedDialog 尺寸用
  implicitWidth/Height 给定，运行时表现待宿主确认。- 2026-12-24 小修：`mcpPage.discovery.partial` 的 `text` 绑定改为访问安全写法
  `((control._discovered && control._discovered.failedApps) || [])` —— QML 求值器
  先算 text 再判 visible，`_discovered === null` 时旧写法 `(control._discovered.failedApps
  || [])` 每次加载报 `TypeError: Cannot read property 'failedApps' of null`
  （rust-host 114 命令版 route-smoke 日志实测 :302）。逻辑/视觉不变；
  qmllint 0 Error、node 冒烟复现新旧写法行为通过。

---
## MCP 页人工验收步骤（M1–M12）

| # | 前置条件 | 操作 | 预期结果 | 命令/事件（文件:行） |
|---|---|---|---|---|
| M1 | 有至少一个 MCP 服务器 | 打开 MCP 页 | 列表按当前 tab 应用过滤显示；每行有启停开关/名称/描述/编辑/删除 | `get_mcp_servers` McpPage.qml:136 |
| M2 | 同上 | 切 Claude/Codex/Gemini tab | 开关列反映该应用的启用状态 | `_appFilter` 切换 → 复用 M1 数据 |
| M3 | 列表非空 | 拨动某行开关 | 启停持久化，Toast 提示已启用/已禁用 | `toggle_mcp_app {serverId,app,enabled}` :153 |
| M4 | — | 「新增 MCP」→ 填表单保存 | 新条目出现；校验失败显示错误 Toast | `upsert_mcp_server {server}` :169 |
| M5 | 有可删条目 | 行内删除 → 确认框 | 确认后消失 | `delete_mcp_server {id}` :162 |
| M6 | 「全部启用/停用」 | 点击 | 当前 tab 所有条目批量启停（在途计数与失败计数准确） | `toggle_mcp_app` ×N :202 |
| M7 | 本机有未纳管 MCP | 页面自动扫描出横幅"本机有 N 个…尚未纳入" | 查看并导入 → 勾选 → 导入成功刷新列表；忽略 → 横幅消失 | `scan_unmanaged_mcp_servers` :235、`import_mcp_from_apps {ids}` :273、「重新检查」:235 |
| M8 | 列表非空且有启用项 | 点「检查连通性」 | 各条目标记"检查中…"，随后逐个变为 已连通/需要授权/连接失败 | `start_mcp_connectivity_checks {serverIds}` :78；事件 `:chunk{requestId,serverId,status}` |
| M9 | 检查进行中 | 再点一次或离开页面 | 旧批被取消（checking 复位）、新批开始；离页时退订+取消 | `cancel_mcp_connectivity_checks {batchId}` :118；onDestruction :584 |
| M10 | 全部未启用 | 点「检查连通性」 | 无请求发出（只检查当前 tab 启用项） | :68 `_enabledFor` 过滤 |
| M11 | backend 未注册连通性命令 | 点「检查连通性」 | Toast 显示后端错误文本，列表不崩 | :96-99 catch |
| M12 | 库里有读不出的 MCP 行 | 打开页面 | 不可读条目可见且只能删除 | `get_unreadable_mcp_servers`（mock.js 注册，页面 load 链路） |

### V1.1 增补验收（M13–M14，2026-12-24；细化 M8–M11 的实现锚点）

| # | 前置条件 | 操作 | 预期结果 | 代码（McpPage.qml 行） |
|---|---|---|---|---|
| M13 | 检查进行中且部分条目已回结果 | 观察仍在"检查中…"的条目直到 done | `:done{received}` 的 received < 已提交 ids 时，剩余 checking 条目复位为 unchecked（不留假"检查中…"）；随后 `_checking=false` 按钮恢复可用 | :90-103 done 处理（received 判定 :95-96）、:134-139 `_teardownConnectivity` |
| M14 | 一批检查未结束时再次点「检查连通性」或离开页面 | 观察状态与请求 | 先 `cancel_mcp_connectivity_checks {batchId}` 取消旧批（其 checking 复位），新批开始；离页 onDestruction 同样取消+退订；取消命令失败不影响界面 | :68 checkConnectivity 开头取消、:121-132 `_cancelRunningChecks`、:595 onDestruction |

#### 资源
随包：`McpPage.qml` / `McpFormDialog.qml` / `McpDiscoveryDialog.qml` / `mock.js` / `qmldir`。无外部资源。
### V1.3 M 批增补验收（M17–M19，2026-12-25）

G1＋G2＋G3 三项实施（指挥官批准第一批与第二批合并）。上游出处与实施细节见下方
「剩余缺口」表的 G1/G2/G3 行（行号均 2026-12-25 当场核对）。

**实施要点（附代码锚点）**：

1. **G1 不可读条目提示条**：`load()` 与主列表并行取 `get_unreadable_mcp_servers`
   （失败降级为空集＋错误行，不打挂整页——ProvidersPage 同款，McpPage.qml:158-172）；
   条目形状 `{id, name, error}`（backend dao/mod.rs:51-55 camelCase）。UI 为 danger
   色提示条 Repeater（:565-627），标题 `unreadableEntry.title`、正文
   `unreadableEntry.hint`＋error 原文。删除走与可读行**同一条** `delete_mcp_server`
   （上游 services/mcp.rs:326-330 delete_server 先查不可读行，命中即删库行返回 true）；
   `deleteUnreadable()`（:188-193）成功后只重取不可读集合（`loadUnreadable()` :196-206，
   等价上游 deletion onSuccess invalidate ["mcp","unreadable"]）。
2. **G2 搜索框＋计数**：`Fluent.LineEdit`（type_search，工具行下方独立一行——上游放
   工具行，本端工具行已满，:519-560）。搜索文本白名单 `mcpSearchText()`（:213-227）
   照抄上游 getMcpSearchText（UnifiedMcpPanel.tsx:67-90）：id/name/description/tags/
   type/command/args/cwd/url/homepage/docs/source，**显式排除 env 与 headers**（凭据
   不进搜索文本）。过滤 `includes` 子串匹配、trim+toLowerCase（:230-243，对齐
   :272-279）。计数：有词→`mcpPage.countFiltered{shown,count}`，无词→`mcpPage.count`
   （键 zh_CN.json:4402-4404 全部已在仓）。零命中显示空态 `mcpPage.noMatch{query}`。
   文案键与上游一致：`mcpPage.searchPlaceholder`（"搜索名称、命令或地址"）。
3. **G3 批量作用域跟随搜索**：`setAllEnabled` 目标集改走 `_bulkTargets()`（:247-249，
   resolveBulkScope AppMatrix.tsx:33-42 等价：有搜索词→可见行、无→全部），并跳过已
   是目标态的行（`_enabledFor(id) !== enabled`，对齐上游 handleBulk :477-480 的
   filter）——空集直接不发命令。**偏离**：上游 kind:"search"/"filter" 三态用于
   toast 文案区分；本端 bulk 失败文案只有 common.bulkToggleFailed 一个键（无 scope
   变体），故 kind 只决定目标集不进文案。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| M17 | mock 注入不可读条目（setUnreadable([{id,name,error}])） | 打开 MCP 页 | 列表上方出现 danger 色提示条：标题「「name」的数据无法读取」、正文 hint＋error 原文、右侧「删除」按钮；点删除→确认后该条消失、列表其余不动。空集时不占位；取失败→错误行进提示区不打挂整页 | McpPage.qml:158-172（并行取数）、:565-627（提示条）、:188-206（删除＋重取）；mock.js setUnreadable/setUnreadableError/unreadableSnapshot/resetUnreadable 四钩子；冒烟 M1-M5 五断言 |
| M18 | 列表有多条 MCP | 在搜索框输入名称/命令/地址子串（大小写混合、前后空格） | 列表只剩命中行；右上显示「找到 N 个」与「已显示 N／共 M 个 MCP」；清空（或点「清除」）恢复全量。env/headers 里的凭据**不参与**匹配（搜 env 值搜不到）；零命中显示「没有名称、命令或地址匹配"<词>"的 MCP」空态 | McpPage.qml:213-243（mcpSearchText/_visibleIds/_filterBySearch）、:519-560（搜索行）、:742-750（noMatch 空态）；冒烟 M6/M8/M10 断言（含白名单排除 env/headers 的源码钉死） |
| M19 | 有搜索词命中部分行 | 点「全部启用」或「全部停用」 | 只 toggle 可见行中尚未达目标态的服务器（隐藏行不动）；无搜索词时作用于全部；目标集全为空集时不发任何命令、无 toast | McpPage.qml:297-315（setAllEnabled→_bulkTargets＋状态过滤）；上游出处 UnifiedMcpPanel.tsx:474-483、AppMatrix.tsx:33-42；冒烟 M9 静态接线断言 |

**验证状态（M 批）**：qmllint 0 Error（新告警均属 `[missing-property]`/`[unqualified]`
既存类别，无新类别）；node 冒烟 M1-M10 十组断言全过（`tests/smoke/smoke-v13-abatch.mjs`
V1.3 M 区块，总 417 ok）；check-qml-js / check-decl-order / check-i18n 三门禁干净；
ui-coverage 口径不变（34 页/156 命令——三条命令原本就在册）。未验证＝真实窗口渲染与
真实 backend 端到端（ui-verify 排期）。

---

### V1.3 G6 批增补验收（M20，2026-12-25）

条目行「文档」链接（缺口表 G6）。

**上游出处核实结论（先答指挥官两问）**：
1. **展示位置只有一处**——条目卡片的 MoreHorizontal 菜单项（`hasDocs` 门控的
   DropdownMenuItem，`UnifiedMcpPanel.tsx:1001-1005` ＋ `:1185-1193`，文案
   `mcpPage.openDocs`）。预设选择器（`McpFormModal.tsx:670` 的 mcpPresets.map）**不**
   显示文档链接——它只用 preset 填表单字段（`:213-226 pickTemplate` 把 docs/homepage
   写进 meta）。故本页只需在条目行做。
2. **取值优先级**（`openDocs` :595-605）：`server.docs ‖ preset.docs ‖
   server.homepage ‖ preset.homepage`，全空则不发命令。**注意两处判定不对称**：
   `hasDocs`（:1001-1005）最后一项只看 `preset?.docs`，**不含 preset.homepage**——即
   「preset 只有 homepage」时按钮不显示，但 `openDocs` 真跑起来是能开出 URL 的。上游
   如此，本端照抄不改（已在冒烟 G6-10 钉住这一行为）。

**实施**：新增 `qml/pages/mcp/presets.js`（静态目录＋两纯函数 `docsUrlOf`/`hasDocs`，
出处逐行注在其头注释）；`McpPage.qml` 加 `import "./presets.js" as McpPresets`、
`hasDocsFor()`/`openDocs()`（:385-399）与行内 Globe 图标按钮（:841-859，hasDocs 门控）。
`open_external { url }`（reg_sync host/mod.rs:1710），失败按页面惯例 warning toast
（上游只 console.error）。

**数据加载方式裁决：内嵌静态常量**（而非异步读 JSON 或同步 XHR）。理由：①上游同款——
`config/mcpPresets.ts` 是纯静态 import（`UnifiedMcpPanel.tsx:31`、`McpFormModal.tsx:18`），
既无命令也无异步；②本仓已有先例 `providers/presets.js`（同 `extract-catalog.mjs` 工具链
导出的静态子集，页面 import 即查）；③I18n 用同步 XHR 是因词典 5165 键必须整体装载且
有内置兜底表，此处仅 **5 条 × 3 字段**，异步化只会把「有没有文档可点」变成首屏后的时序
问题（按钮可能先隐藏再出现），同步 XHR 又要为 15 个字符串付一次阻塞首屏。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| M20 | 库里有一条 id 命中预设目录（如 `time`/`fetch`/`context7`），或该条目自身写了 docs/homepage | 看该行右侧按钮组 | 出现 Globe 图标按钮（tooltip「打开文档」）；点击后默认程序打开解析出的 URL；`open_external` 失败 → warning toast。全无 docs/homepage 的条目**不显示**该按钮 | presets.js `docsUrlOf`/`hasDocs`；McpPage.qml:385-399（函数）、:841-859（按钮）；冒烟 G6-1…G6-17（含取值链四档逐档验证、hasDocs 不对称处、与 catalog 零漂移对拍） |

**验证状态（G6 批）**：qmllint 0 Error（告警类别仍只有既存 `[missing-property]`/
`[unqualified]`/`[index]`，无新类别）；node 冒烟总 **435 ok**（新增 G6-1…G6-17）；
check-qml-js（已确认覆盖新文件 `qml/pages/mcp/presets.js`）/ check-decl-order /
check-i18n 三门禁干净；ui-coverage 口径不变。未验证＝真实窗口渲染与真实 backend
端到端（`open_external` 走宿主实现，须 ui-verify 实测能否唤起浏览器）。

---

### 真机告警修复与工具行裁切（2026-12-25，rust-host 门禁＋ui-verify 报出）

| # | 问题 | 处置 | 代码（文件:行） |
|---|---|---|---|
| R1 | `AuthPage.qml:209 TypeError: Cannot read property 'live' of null`——`claudeLoginSwitch` 初值为 null（AuthPage.qml:60）、读取失败路径也置 null（:101），而 **QML 绑定引擎在 `visible=false` 时照样求值 `text`**，故 `visible` 判空并不保护 text 表达式 | text 表达式加 `page.claudeLoginSwitch !== null &&` 前缀。外观不变：`claudeLoginNotice` 非空已蕴含 switch 非 null（见 :106-110 的前置判断），故守卫为真时行为与原来逐字相同 | AuthPage.qml:205-217；回归断言 R1×2（钉住「读 .live 前必过 !== null」） |
| R2 | ui-verify：1200 宽窗口下工具行最后一个按钮（「按这里的开关重写各应用配置」）被右缘裁切 | 工具行 `RowLayout` → **`Flow`**（仓内先例 AppsPage.qml:260、SettingsPage.qml:1592）。**选换行而非把按钮挪到搜索行**的理由：①挪动会改按钮的视觉位置与分组语义（它属工具动作、不属搜索），Flow 在宽度够时与单行完全一致、只在不够时折行；②Flow 不吞子项，按钮自身无需改动。**连带三处必要适配**：`Layout.margins/fillWidth` 只对 Layout 子项生效 → 改普通边距 `leftPadding/rightPadding/topPadding`＋`width: parent.width`；撑开器 `Item { Layout.fillWidth: true }` 在 Flow 里无效（Flow 不做 fillWidth 分配）→ 删掉，按钮左起紧凑排列；子项高度不再由 Layout 分配 → 按 SettingsPage 先例交给子项自身 implicitHeight | McpPage.qml:466-497（Flow 工具行）、:488-495（删撑开器的注释说明） |

**同类写法全扫（指挥官要求）**：写了 `_scratch/scan-null-binding.mjs` 扫归属六页
（sessions/skills/providers/auth/mcp/apps）中「null 可达属性的成员直读」。方法：收集
`property var X: null` 声明与被赋 null 的属性名，再列所有 `X.member` 直读点，只保留
**声明式绑定行**（真机 TypeError 的发生地），并逐条人工核。**结论：除 R1 外无第二例**。
其余 20 余处命中全是同一绑定表达式内的短路保护（如 `X !== null && X.y`、
`X ? X.y : ""`、`if (X === null || …) return ""` 后紧接的读取），JS 短路在成员访问之前
求值，不会触发该 TypeError。典型例证：SessionsPage.qml:411-414（`_indexStatus` 先判
null 再读 processed/total）、SkillsPage.qml:784/792/798（`_skills` 同款）、
CliInstallSection.qml:237-254（`progress` 同款）、ProviderFormDialog.qml:524（三元守卫）。
扫描脚本留在 `_scratch/`，可复跑。

**验证状态（本轮）**：两个受影响文件 qmllint 均 0 Error（McpPage 告警类别仍为既存
`[missing-property]`/`[unqualified]`/`[index]`；AuthPage 仅 `[missing-property]`，无新
类别）；node 冒烟总 **437 ok**（新增 R1×2）；check-qml-js / check-decl-order /
check-i18n 三门禁干净；三个冒烟套件（v13-abatch / content-search / settings-abatch）
全 exit 0。未验证＝真实窗口渲染（R2 的 Flow 折行观感与 R1 的实际不再报错，均须
rust-host/ui-verify 复测确认）。

### V1.3 F 批增补验收（M15–M16，2026-12-25）

`resync_mcp_to_apps`（决策层 data 未使用命令前 10 条第 9 项）。后端已注册：
host/mod.rs:632-635 → args.rs:116-120 `ResyncMcpToAppsArgs{apps: Option<Vec<String>>}`
→ services/mcp.rs:2227-2239 `mcp_resync`（逐应用拿切换锁再写）；返回
`McpAppSyncOutcome[]`（services/mcp.rs:14-21 camelCase `{app, ok, error?}`，成功项无
error 键——skip_serializing_if None）。

上游语义出处：`lib/api/mcp.ts:93-105`（`apps ?? null`＝全部受管应用）、
`hooks/useMcp.ts:130-137`（onSettled invalidate ["mcp","all"]）、
`components/mcp/UnifiedMcpPanel.tsx:441-471 handleResyncAll`（全成 success /
部分失败 warning 列应用名 / 整批失败 common.error＋原文）、入口是 MoreHorizontal
菜单项 :710-717（文案 `mcpPage.resync`，disabled={controlsDisabled}）。
应用显示名走 `APP_DISPLAY_NAME`（AppGlyph.tsx:7-27，未知 id 原样）。

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| M15 | 已有 MCP 服务器入库 | 点工具行「按这里的开关重写各应用配置」 | 成功后 toast「已按这里的开关重新写入 N 个应用的配置」（N＝结果条数）；列表随后刷新。入参 `{apps: null}`（缺省＝全部受管应用，排除 openclaw/claude-desktop） | McpPage.qml:259-281 `resyncToApps()`、按钮 :400-407；mock.js `resync_mcp_to_apps` |
| M16 | mock 注入部分失败 / 整批失败 | 同上 | 部分失败 → warning「N 个应用写入失败：<应用显示名、以「、」连接>」；整批 reject → error「错误」＋后端原文。两种情况下按钮在途期间禁用（`_resyncing`），完成后恢复 | McpPage.qml:265-280 分流、:246-257 `_appDisplayNames`/`_appName`；mock 钩子 setResyncFailApps/setResyncError |

**偏离说明（三处，均已在代码注释标注）**：
1. 入口形态：上游在 MoreHorizontal 下拉菜单里，本端无下拉组件 → 平铺为工具行按钮
   （与本页既有惯例一致；文案仍取 `mcpPage.resync`）。
2. 上游 `applyResyncOutcomes`（:378-400）还维护页面级 `appFails/fails` 表（逐格写入的
   失败记录，供重试）——本页无逐格写失败表（写入只经 toggle_mcp_app 单发），故只接
   结果分流与提示，不建 fails 表。
3. 上游 `handleResyncAll` 受 `beginWrite()` 写锁保护；本端用 `_resyncing` 布尔达成同
   效果（在途禁点＋防重入）。

**验证状态**：qmllint 0 Error（8 条 `[missing-property]`＋31 条 `[unqualified]`，均为
本页既存类别，无新增）；node 冒烟含 resync 六态断言全过（见 `tests/smoke/smoke-v13-abatch.mjs`
V1.3 F 区块）。未验证＝真实窗口渲染与真实 backend 端到端。

---

## 剩余缺口（2026-12-25 盘点，只读未动工）

指挥官派单：盘 MCP 页相对上游 `UnifiedMcpPanel` 还缺什么。**结论先给**：
**命令层面零缺口**——上游 `lib/api/mcp.ts` 全部 10 条命令，backend 已注册 10 条、
我方 QML 已消费 10 条，一一对应无遗漏。剩下的全是 **UI 功能缺口**，不需要新命令。

### 命令层核对（十条全在册，故本节不列命令缺口）

| 命令 | backend 注册 | 我方 QML 消费点 |
|---|---|---|
| get_mcp_servers | mod.rs:610 | McpPage.qml `load()` |
| get_unreadable_mcp_servers | mod.rs:613 | mock.js:117 有注册，**QML 未调用** ← 见缺口 G1 |
| upsert_mcp_server | mod.rs:616 | `saveDraft()` |
| delete_mcp_server | mod.rs:620 | `deleteServer()` |
| toggle_mcp_app | mod.rs:624 | `toggleServer()` / `setAllEnabled()` |
| import_mcp_from_apps | mod.rs:628 | `importAll()` / `importSelected(ids)` |
| resync_mcp_to_apps | mod.rs:632 | `resyncToApps()` |
| scan_unmanaged_mcp_servers | mod.rs:818 | `scanUnmanaged()` |
| start_mcp_connectivity_checks | mod.rs:1627 | `checkConnectivity()` ＋三个事件通道 |
| cancel_mcp_connectivity_checks | mod.rs:1633（reg_sync!） | `_cancelRunningChecks()` |

`get_unreadable_mcp_servers` 是唯一「已注册＋已有 mock、但 QML 没调」的一条——它归到
G1，不是命令缺口。

### UI 功能缺口（按性价比排序）

| # | 缺口 | 上游出处 | 需要新面板？ | 估工作量 |
|---|---|---|---|---|
| **G1** | **不可读条目提示条**：库里读不出来的 MCP 只能删、不该出现在列表里；上游用共享组件 `UnreadableEntriesNotice` 在列表上方逐条显示 danger 通知＋删除按钮 | `components/common/UnreadableEntriesNotice.tsx:28-70`（MCP 侧接入点 `UnifiedMcpPanel.tsx:858-864`） | 否——**本仓已有同款实现可照抄**：`providers/ProvidersPage.qml:169-195`（取数）＋`:280-295`（Repeater 渲染），文案键 `unreadableEntry.title` 亦同 | **低**：约 40 行 QML + mock fixture + 2 条断言。命令与 mock 都已就位 |
| **G2** | **搜索框＋命中计数**：按 id/name/description/tags/command/args/url/docs 过滤，且**显式排除 env 与 headers**（凭据不进搜索文本，上游注释明写）；计数显示「已显示 N／共 M」 | `UnifiedMcpPanel.tsx:67-92`（getMcpSearchText，白名单式排除 env/headers）、`:272-277`（过滤）、`:739-760`（MatrixSearch＋计数） | 否——一个 LineEdit＋纯函数过滤 | **低-中**：约 60 行（含 `cliInstall.js` 式的纯函数 `mcpSearchText()` 便于冒烟直测）。i18n 键已在仓（zh_CN.json:4402/4403/4404，另有 `mcp.unifiedPanel.searchAriaLabel`） |
| **G3** | **批量作用域跟随搜索**：上游 `resolveBulkScope` 在有搜索词时把「全选/全不选」「整行全开全关」的作用域收窄到可见行，并区分 all/search/filter 三态提示 | `AppMatrix.tsx:33-43`（resolveBulkScope）、`UnifiedMcpPanel.tsx:281-285`、`:474-483`（handleBulk） | 否——依赖 G2 | **低**：G2 之后约 20 行。**单独做无意义**，必须与 G2 同批 |
| **G4** | **复制为 JSON**：`copy_json` 形态的 `{mcpServers:{id:{...}}}` 两空格缩进写剪贴板，工具栏「复制全部」项（另 :1177 行内菜单也有同款入口） | `UnifiedMcpPanel.tsx:583-593`（copyJson）、`:718-729`（工具栏菜单项）、`:1177-1183`（行内菜单项） | 否——命令 `copy_text_to_clipboard` 已注册（mod.rs:1092） | **低**：约 25 行。**但它与 UI_COVERAGE B 类那条「通用复制入口」是同一件事**，建议在通用组件层做一次而非 MCP 页独做 |
| **G5** | **写锁与失败重试**：上游有 `writeLockRef`（写入期间禁所有交互）、逐格失败记录 `fails[id\0app]`、按应用重试 `retryApp`（WRITE_THEN_SAVE_APPS 应用逐行重写、其余走 resync 单应用）、撤销 toast | `UnifiedMcpPanel.tsx:191/252-264`（写锁 beginWrite/endWrite）、`:290`（recordResult 逐格失败记录）、`:405-430`（retryApp：WRITE_THEN_SAVE_APPS 应用逐行重写、其余走 resync 单应用）、`AppMatrix.tsx:469`（showUndoToast） | 否，但面积最大 | **中-高**：约 120-160 行。我方现在只有 resync 一个 `_resyncing` 布尔（README V1.3 F 节第 3 条已记此偏离），逐格失败态是全新数据结构 |
| **G6** | **文档链接**：行内「文档」按钮打开 `server.docs ‖ preset.docs ‖ server.homepage ‖ preset.homepage`，preset 取自 `config/mcpPresets`| `UnifiedMcpPanel.tsx:595-605`（openDocs）、`:1001-1005`（hasDocs 判定）、`:1185-1193`（文档按钮渲染） | 否 | **低**：约 25 行。命令 `open_external` 已注册（mod.rs:1710）；**数据已在** `shared/catalog/mcpPresets.json`（5 条，含 docs/homepage 字段），但我方尚无任何 QML 消费它 |
| **G7** | **矩阵视图**：上游是一张「服务器 × 应用」表格，每格可单独开关；我方是三个应用 tab + 每行一个开关（只切当前 tab 那个应用） | `AppMatrix.tsx`（MatrixCell/MatrixColumnHeader 等，全文件 484 行） | 是——需重排列表布局 | **高**：200+ 行，且与现有 tab 模型冲突（要么并存要么替换）。**建议暂不做**，先记为已知偏离 |

### 已核实**不是**缺口的（别再当缺口接一遍）

- 导入勾选对话框（`McpDiscoveryImportDialog` ↔ 我方 `McpDiscoveryDialog.qml`）：勾选、
  全选/全不选、「发现于 X」、按 ids 导入全都在（`importSelected(ids)` →
  `import_mcp_from_apps {ids}`，McpPage.qml:335-344）。
- 重同步（`handleResyncAll` ↔ `resyncToApps()`）：V1.3 F 批已接，含逐应用结果分类与
  warning 文案。
- 未纳管发现（`scan_unmanaged_mcp_servers`）：Phase 6 已接，含 failedApps 展示。
- 连通性检查：V1.1 已接，含 Channel→事件三段替代与取消。
- 增删改（upsert/delete/toggle）：均已接。

### 建议批次划分

| 批 | 内容 | 状态（2026-12-25） |
|---|---|---|
| 第一批＋第二批合并 | **G1＋G2＋G3** | ✅ **已实施（V1.3 M 批）**，验收见上方 M17–M19 |
| 第三批 | **G6**（文档链接） | ✅ **已实施（V1.3 G6 批）**，验收见上方 M20 |
| 挂起 | **G4**（复制 JSON）等通用复制入口、**G5**（写锁与失败重试）另立大批、**G7**（矩阵）暂记为已知偏离 | 维持挂起（指挥官批准） |

### 验证状态

本节为纯盘点，**未写任何代码**。所引行号均于 2026-12-25 当场读取核对
（上游 `cc-switch/src` 与本项目 `backend/src`、`qml/pages/mcp`、
`qml/pages/providers` 四处），非凭记忆。UI_COVERAGE 当前口径：
页面文件 34 / QML 去重 156 / backend 注册 228 / 上游 api 382。
