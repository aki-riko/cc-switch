# Usage 页（Phase 3B）

用量统计页：应用/时间筛选、汇总卡片、趋势折线图。只含 `qml/pages/usage/**`。

## 文件

| 文件 | 作用 |
|---|---|
| `UsagePage.qml` | 页面入口（module `PagesUsage`，挂载名 `PagesUsage.UsagePage`） |
| `UsageTrendChart.qml` | PrismQML ChartView 折线图最薄封装 |
| `mock.js` | 无 backend 时的 fixtures（经 `Api.registerMock`） |
| `qmldir` | module PagesUsage，导出 UsagePage / UsageTrendChart |

## 命令与参数映射（逐字对照上游 `src/lib/api/usage.ts`）

| QML 调用 | 上游命令 | 参数键（原样 camelCase） | 响应类型 |
|---|---|---|---|
| `Api.invoke("get_usage_summary", args)` | `get_usage_summary` | `startDate`,`endDate`,`appType?`,`providerName?`,`model?` | `UsageSummary` |
| `Api.invoke("get_model_pricing", {})` | `get_model_pricing` | 无参（host/mod.rs:762 `_args` 忽略入参；上游 usage.ts:166 同） | `ModelPricingInfo[]` |
| `Api.invoke("get_provider_stats", args)` | `get_provider_stats` | **与 summary/trends 完全同型五键**（host/args.rs:483-489 ProviderStatsArgs，均 Option；复用页面 `_args()`） | `ProviderStats[]`（16 字段） |
| `Api.invoke("get_usage_trends", args)` | `get_usage_trends` | 同上 | `DailyStats[]` |

- 时间窗：`today` = 本地当日 0 点起；`7d`/`30d` = 今日起往前 6/29 天的 0 点；`endDate` = now（毫秒时间戳，与上游一致）。
- `appType`：`""`（全部，省略该键）/ `"claude"` / `"codex"`——上游 `AppTypeFilter` union 的子集（types/usage.ts:233-250）。时间枚举取 `UsageRangePreset`（:196-203）子集 today/7d/30d。
- mock 还注册了 `get_usage_summary_by_app`（上游同文件 :82-92），页面当前未消费，供后续按应用对比用。

## Provider 统计四列只读表（`get_provider_stats`）

选它的理由：参数与既有 `_args()` **完全同型**（无需新参数构造），上游消费方 `ProviderStatsTable.tsx` 的表头恰为四列（`t("usage.provider"|requests|cost|tokens)`），契约最清晰。

响应 `ProviderStats`（backend/src/services/usage_stats.rs:120-150，serde camelCase）**共 16 字段**，本轮只展示其中 4 个：`providerName`（空则回落 `providerId`）、`requestCount`、`totalCost`(string)、`totalTokens`。其余 12 个速度/首字类字段（speedOutputTokens/speedGenerationMs/est* 两组分子分母、cacheableInputTokens、avgLatencyMs、successRate、两个可空 *FirstTokenMedianMs）**语义已核但未上屏**——mock 仍按结构给全（含 null），保证形状与真实 backend 一致。

## 模型定价表（只读，`get_model_pricing`）

字段逐条对照 `backend/src/services/model_pricing.rs:32-40`（`#[serde(rename_all="camelCase")]`）：`modelId` / `displayName`（可 null → 回落 modelId）/ `inputCostPerMillion` / `outputCostPerMillion` / `cacheReadCostPerMillion` / `cacheCreationCostPerMillion`——金额均为 **string**，页面原样显示不做数值换算。文案键 `usage.modelPricing` / `usage.perMillion` / `usage.loadPricingError` 及列头复用 `usage.inputTokens`/`outputTokens`/`cacheReadTokens`/`cacheCreationTokens`（zh_CN 实测值：输入/输出/缓存命中/缓存创建）。失败进独立错误态 + 重试按钮，不连累汇总卡片与趋势图。

## 汇总卡片字段（`src/types/usage.ts` UsageSummary，金额上游为 string）

总请求数 `totalRequests` · 总成本 `totalCost`(string, 前缀 $) · 输入 `totalInputTokens` · 输出 `totalOutputTokens` · 缓存命中率 `cacheHitRate`(0–1→%) · 真实消耗 `realTotalTokens`。
趋势图序列 `DailyStats`：`date`(YYYY-MM-DD)、`requestCount`、`totalCost`、`totalTokens` 等 8 字段（mock 全形状给出）。

## 图表控件属性依据（未猜）

- `<PrismQML 仓库>/prismqml/PrismQML/controls/data/Chart/ChartView.qml:19-52`：chartType/series/chartData/title/boundaryGap/showAreaGradient/yAxisSuffix/showAverage/showTooltip/animated。
- `PrismEnums/Chart.qml:10-18`：type_line=1。官方示例 `examples/pages/ChartPage.qml:91-107`（baselines/action-tooltip-show-060e1a7b）：折线 = chartData `[{label}]` + series `[{name, values:[...], color: Enums.chartColors.palette[i]}]`。
- 颜色 token：`Enums.cardColor`（Theme.qml:36）、错误态 `Enums.statusLevel.getBgColor("error")/getColor("error")`（StatusLevel.qml:100/135，Enums.qml:235 alias）、按钮选中态 `Enums.button.style_primary/style_transparent`（ButtonCore.qml:74 证明 flat 是只读派生，不可赋值）。
- 滚动条：~~QtQuick.Controls.Basic attached ScrollBar~~ —— route-smoke 实测真实进程解析为 Non-existent attached object（级联整树不可用），已回退为纯 Flickable、不带 attached 滚动条；超长数据由 downsampleDailyStats 限 ≤240 点，单屏可容纳。

## i18n

文案经 `Theme.I18n.tr(key, fallback)`，key 取自 `shared/locales/prismqml/zh_CN.json` 实际存在的 usage.* / common.retry / common.loading / common.error（已逐键核对值）。

## mock

`Component.onCompleted` 里 `Mock.registerWith(Api)` 注册五个命令（get_usage_summary / get_usage_trends / get_usage_summary_by_app / get_model_pricing / get_provider_stats）；summary/trends/provider_stats 为确定性伪随机（同一筛选出同一数据，provider_stats 随 appType 变化且含 null 边界样本），model_pricing 为固定三条示例行。**仅当无 backend 上下文时生效**（api.js §3 约定）。真实 backend 未注册命令时 invoke reject → 页面显示错误卡片 + 重试按钮。

## 挂载（外壳会话负责）

```qml
import PagesUsage
PagesUsage.UsagePage { anchors.fill: parent }
```
或相对路径实例化 `pages/usage/UsagePage.qml`（不依赖模块名解析，与 providers/settings 页同法）。

## 真实运行注意（降采样）

宿主 `--selftest` 实测真实 `get_usage_trends` 在 14 天窗口返回 **14001 个数据点**（远大于 mock 的 6 条）。`UsagePage.qml` 在把 trends 交给 `UsageTrendChart` 前经 `downsampleDailyStats(stats, 240)` 降采样：

- **策略：分桶聚合求和**（非等间隔抽样）。请求数/token 是可加量，分桶求和保持 total 不歪；均值会低估、抽样只保形状不保总量。
- 上限 240 点（任务简报区间 180–300 的中值；ChartView 自带 LTTB 阈值 `Enums.chart.lttb_threshold`=600，240 远低于它，双保险）。
- 首桶含第一个点、末桶含最后一个点（时间序不变、首尾保留）；桶代表 `date` 取桶内首点日期。
- node 单测（抽函数体跑 14001 点）：输出 ≤240、requestCount/totalTokens/totalCost 总和与原始全等、≤上限直通、null 直通、单点原样——全部通过。

## 验证状态

- qmllint：`pages/usage/*.qml` 0 Error / 24 Warning（10 missing-property + 13 unqualified + 1 unresolved-type，均为既知类别）；2026-12-23 复跑。
- 降采样：node 冒烟通过（见上节）。
- 未在真实窗口渲染验证（等 rust-host / AppShell 联调）。

---
## Usage 页人工验收步骤（G1–G6）

| # | 前置条件 | 操作 | 预期结果 | 命令（UsagePage.qml:行） |
|---|---|---|---|---|
| G1 | 有用量数据 | 打开 Usage 页 | 标题/副标题、汇总卡与趋势图渲染；大数据自动降采样 | `get_usage_summary`+`get_usage_trends`（同参数）:95-96 |
| G2 | — | 点应用筛选按钮（如 Codex） | 汇总与趋势按 appType 重取 | `page.appType` → reload :200（args 含 appType :86） |
| G3 | — | 点时间范围预设按钮 | 汇总与趋势按 start/end 重取 | :213（rangePreset → `_startMs()` :85） |
| G4 | — | 查看定价相关区块 | 模型定价表可用（缺数据时有占位/错误态） | `get_model_pricing` :67 |
| G5 | — | 查看统计区块 | provider 维度统计展示 | `get_provider_stats` :121 |
| G6 | 任一加载失败 | 「重试」按钮 | 重新拉取，错误卡片消失 | :218-220、:271-272 |

#### 资源
随包：`UsagePage.qml` / `UsageTrendChart.qml` / `mock.js` / `qmldir`。
---

## V1.3 第 6/7 项接入（2026-12-25）：请求日志分页表 + 计费来源/目录同步只读区

### 命令与契约（逐字读 backend，未猜）

| 命令 | 注册处 | 入参 | 返回 |
|---|---|---|---|
| `get_request_logs` | host/mod.rs:1034 `reg!` | `RequestLogsArgs{filters: LogFilters, page, pageSize}`（host/args.rs:468-478，整体 camelCase derive；LogFilters 六键均 Option——appType/providerName/model/statusCode/startDate/endDate，services/usage_stats.rs:344-351） | `PaginatedLogs{data: RequestLogDetail[], total, page, pageSize}`（usage_stats.rs:356-361） |
| `get_pricing_model_source` | host/mod.rs:1020 `reg!` | `PricingModelSourceArgs{appType: String}`（args.rs:432-434，**必填单键**） | **String**；上游 proxy.ts:167-169 同签名，值域经 PricingConfigPanel.tsx:124-127 归一为 `"request"` \| 其余一律视作 `"response"` |
| `get_models_dev_sync_config` | host/mod.rs（A-1 第二批邻近批次） | 无参 | `ModelsDevSyncState{config: ModelsDevSyncConfig, configPath}`（model_pricing.rs:121-123）；config 七键见 :64-78（serde camelCase） |

### 分页语义（关键取舍）

**后端已分页** ⇒ 本页不缓存全量、每页只发一次请求：`loadLogs()` 每次带当前
`page`/`pageSize` 调 `get_request_logs`，`pageSize` 固定 20（对齐上游
lib/api/usage.ts:152 `getRequestLogs(filters, page = 0, pageSize = 20)` 的默认值）。
翻页即重新请求（`logsPrevPage`/`logsNextPage` :234-235），越界时按上游
RequestLogTable.tsx:237-244 的做法收回末页。**没有**"拉全量再前端切片"的实现。

### 列选择（照上游默认，不自造）

取上游 components/usage/requestLogColumns.ts 中 `defaultVisible:true` 的列并按该文件顺序：
时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度/首字共 10 列；上游默认关闭的
`cacheWrite`/`hitRate`/`duration`/`statusCode` 本轮不上屏。列定义集中在页面级
`_logColumns`（:164），表头与数据行共用同一 `fixedWidth` 约定避免错位；单元格取值统一走
`logCellText(e, index)`（:182）。单位处理照上游：`createdAt` 是 Unix **秒**（×1000 进
Date）；速度 = output/(duration||latency) 换算 tok/s；首字 ms→秒保留一位
（RequestLogTable.tsx:411-420 同源思路）。金额上游即 string，原样显示。

### 只读范围声明

- `get_models_dev_sync_config` 只展示 source / autoSyncEnabled / lastSyncAt / lastSyncError
  四项。`selectedModelKeys`（长列表）与 `excludedCommonModelKeys` **不上屏**——上游在
  ModelsDevAutoSyncPanel 里用多选面板承载，本轮不做面板。`save_models_dev_sync_config`
  亦未接（纯只读）。
- `get_pricing_model_source` 只读展示，无切换 UI（上游有 `set_pricing_model_source`，
  未接）。全部 appType 为空时按 claude/codex 各查一次合并成两行；**单个 app 查询失败只
  标记该行、不吞掉其它行**。

### 验证状态

- qmllint（Qt 6.11.1）：`pages/usage/*.qml` **0 Error**；Warning 类别仍只有既有的
  `[missing-property]` / `[unqualified]`（无新类别）。全量 QML 复跑 **0 Error**。
- node mock 冒烟 **44 项断言全过**（临时脚本跑完已删）：八命令注册齐全；分页切片不重叠、
  末页余数、越界空数组、缺省 pageSize=20；四种筛选各自生效且 `filters` 非对象抛错；
  三类可选字段边界样本齐备（providerName 缺省 / durationMs null / firstTokenMs null）；
  定价来源两值与缺 appType 抛错；同步配置七键与秒级 lastSyncAt；`logCellText` 十列在
  两种边界样本下均可渲染，且速度分支用可判别构造证明分母确实取 duration（500 tok/s）
  vs latencyMs（250 tok/s）、除零守卫出「—」。
- **真实窗口渲染未验证**（本会话无 cargo/宿主）；等 rust-host 打包后随 route-smoke 复验。

## Usage 页人工验收步骤续（G7–G13）

| # | 前置条件 | 操作 | 预期结果 | 命令（UsagePage.qml:行） |
|---|---|---|---|---|
| G7 | 有请求日志数据 | 查看「请求日志」区 | 表头十列（时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度/首字）与数据列对齐；金额为 `$` 前缀字符串；时间为 MM-dd HH:mm | `get_request_logs {filters,page,pageSize}` :213-231；列 `_logColumns` :164、取值 `logCellText` :182 |
| G8 | 日志多于 20 条 | 点「下一页」/「上一页」 | 分页条显示「共 N 条记录」与「页码 / 总页数」；首页时「上一页」禁用、末页时「下一页」禁用；每翻一页重新发请求（不是本地切片） | logsPrevPage/logsNextPage :234-235；分页条 :938-958 |
| G9 | — | 切应用筛选按钮 | 汇总卡、趋势图、请求日志**三者同时**按新 appType 重取，且日志回到第 0 页（不残留旧应用的页码） | 筛选 onClicked → reload + loadLogs(true) + loadPricingSources :305-312 |
| G10 | 日志为 0 条 | 查看该区 | 显示「暂无数据」占满一行，分页条不出现；页头「重试」按钮可见可点 | 空态 :920-929；分页条 visible 条件 :935 |
| G11 | backend 未就绪或命令失败 | 查看错误态并点「重试」 | 该区显示后端原文（黄字）+「重试」按钮；**其它区块不受影响**（汇总卡/趋势/定价/统计照常） | logsError 分支 :226-228、错误标签 :840-847 |
| G12 | 某应用 providerName 缺失 | 查看该行「供应商」列 | 回落显示 providerId，不显示空白或 undefined | logCellText case 2 :191 |
| G13 | — | 查看「计费模式」区与定价目录同步块 | 每应用一行显示「请求模型」或「返回模型」（查询失败的那行显示「错误」黄字）；下方同步块显示目录来源、自动同步开/关、上次同步日期；lastSyncError 非空时红字显示 | `get_pricing_model_source` :246-259、`get_models_dev_sync_config` :270-277；UI :670-793 |

> ⚠ **本轮未做的三项**（避免误判为缺陷）：①请求日志**每页条数下拉**未做（固定 20，
> 见 logsPageSize 注释）；②同步配置的 `selectedModelKeys` 多选面板未做（上游有、本轮只读）；
> ③请求日志**详情弹窗**未做（上游 RequestLogTable 点行开详情走 `get_request_detail`，
> 该命令本轮未接）。

---

## V1.3 请求详情接入（2026-12-25）：点行开详情（get_request_detail）

### ⚠ 前置事实：命令尚未在后端注册

`get_request_detail` 在 **backend host/mod.rs 未注册**（`grep -cE 'reg(_sync)?!\(\s*"get_request_detail"'` = 0）。
本体与 Tauri 挂接都在——`backend/src/commands/usage.rs:174 get_request_detail(request_id)`、
`backend/src/lib.rs:1930` 已挂命令表——缺的只是 host 适配层的 `reg!`。
⇒ **真实后端下点行会得到「未注册的命令」错误卡片**（对话框内可读、可重试、不崩），
这是设计行为，不是缺陷。mock 下全链路可见可验。

### 契约（读上游源码，未猜）

| 项 | 内容 | 出处 |
|---|---|---|
| 命令 | `get_request_detail { requestId }` → `RequestLog \| null` | 上游 lib/api/usage.ts:162-164 |
| 返回形状 | 上游 `RequestLog` 26 字段（camelCase）：requestId/providerId/providerName?/appType/model/requestModel?/reasoningEffort?/pricingTier?/pricingModel?/costMultiplier/inputTokens/freshInputTokens/outputTokens/cacheReadTokens/cacheCreationTokens/四项 *CostUsd(string)/totalCostUsd(string)/isStreaming/latencyMs/firstTokenMs?/durationMs?/statusCode/errorMessage?/createdAt(Unix **秒**)/dataSource? | types/usage.ts:3-35 |
| 触发方式 | 点表格一行即开（整行可点 + 按下反馈） | RequestLogTable.tsx:695-696 `rowInteractive` + `onOpenDetail?.(log.requestId)`；上游面板本身是 Sheet 抽屉（:441-500），本页用项目既有 `Fluent.MaskedDialog` 承载 |
| 查询 hook | `useRequestDetail`（queryKey 含 requestId） | lib/query/usage.ts:384-390 |

### 四组分区（照上游 useDetailSections，逐条对齐）

上游 RequestDetailPanel.tsx:123-404 把详情拆成四组，本轮逐组复刻：

| 分区 | 关键行与条件 | 上游出处 |
|---|---|---|
| **基本信息** | 时间（`createdAt × 1000` 本地化）／应用／供应商（providerName 空则回落 providerId）／供应商 ID（**仅 proxy 形态插入**，:175-182）／模型／思考强度（空显示「—」且弱化）／请求模型（`requestModel ≠ model` 才出）／计价模型（同理）／来源（proxy 形态出，带 statusCode）／请求 ID | :140-215 |
| **Token 用量** | 新增输入（`inputTokens ≠ freshInputTokens` 时附「原始输入: N」）、输出、缓存命中、缓存写入 | :217-245 |
| **成本** | 四项分项金额 + **条件行**：长上下文档位、计价时段（峰/谷）、快速模式 ×2、成本倍率（≠1 才出）、合计（未定价时显示「未定价」并弱化，否则加粗） | :247-301 |
| **性能** | **两条分支**：proxy 形态→速度（tok/s，输出 <100 或无首字时给对应说明文案）+ 首字 + 总耗时；会话导入形态→估算耗时 + 估算首字（`noTimingSession` 兜底） | :303-400 |
| 错误信息块 | `errorMessage` 非空时独立红字区（标题用 error 色、正文等宽换行） | :429-437 |

**三态照上游**（:472-499）：加载中占位 / 有数据正文 / 出错「加载失败＋重试」与
**「未找到该请求记录」分开呈现**——上游注释明写这个区分是有意的（前者能重试并要看到原因，
后者是数据不存在）。本轮 mock 对未知 id 返回 `null`，故两条路径都可复现。

### 与上游的两处刻意差异（记档）

1. **容器形态**：上游是右侧 Sheet 抽屉，本项目用 `Fluent.MaskedDialog`（项目内对话框统一形态，
   见 SkillRepoDialog/McpDiscoveryDialog 同款）；宽度 520、高度按屏高夹紧。
2. **速度阈值**：上游 `components/usage/format.ts:273 SPEED_MIN_OUTPUT_TOKENS = 100`、
   `:373 SPEED_ESTIMATE_MIN_OUTPUT_TOKENS = 200`（两值已读源码核实）。本实现用 **100**
   作下限，与上游同值；估算下限 200 只服务「会话导入形态的估算文案」分支，本实现该形态
   直接给估算耗时（照上游 :317-330），故未引用它。代码注释已标注这两个出处行号。

### 验证状态

- qmllint（Qt 6.11.1）：`pages/usage/*.qml` **0 Error**；Warning 类别仍只有既有
  `[missing-property]`/`[unqualified]`（嵌套 Component 的 unqualified 属项目既有形态）。
  全量 QML 复跑 **0 Error**。
- node mock 冒烟 **32 项断言全过**（临时脚本跑完已删）：九命令注册齐全；缺 requestId 抛错、
  未知 id 返回 null；四种边界形态各自命中预期分支（proxy 有首字/会话导入无 providerName/
  未定价带 errorMessage/fast+long_context 且倍率 1.5/requestModel≠model）；四形态的 19 个
  必备键齐备、createdAt 为秒级、金额为字符串；派生判定（isProxy/tiers/unpriced/缓存包含态）
  逐条复算；性能分区两分支与零输出不崩。
- **真实窗口渲染未验证**（本会话无 cargo/宿主）；且因命令未注册，真实后端下只能验错误路径。

## Usage 页人工验收步骤续（G14–G17）

| # | 前置条件 | 操作 | 预期结果 | 命令（文件:行） |
|---|---|---|---|---|
| G14 ⚠ | 有请求日志数据 | 点日志表任意一行 | 弹出「请求详情」对话框，含四个分区（基本信息/Token 用量/成本/性能）；点「关闭」或遮罩关闭。**⚠ backend 未注册 `get_request_detail` ⇒ 真实后端下显示「加载请求详情失败：未注册的命令…」+「重试」按钮，页面不崩——按此判合格** | get_request_detail{requestId}（RequestDetailDialog.qml `openFor()`；行点击 UsagePage 日志 delegate MouseArea） |
| G15 ⚠ | 同上，命令未注册期间 | 点错误卡片上的「重试」 | 重新发一次请求、再次显示同样错误；不重复叠加对话框、不卡死 | RequestDetailDialog `load()` catch 分支 |
| G16 | mock 环境（无 backend 上下文） | 依次点四条不同样本的行 | ①proxy 样本：性能区出 tok/s 与首字/耗时；②会话导入样本：无「供应商 ID」「来源」行、性能区走「估算」文案；③未定价样本：成本区合计显示「未定价」且有红字错误信息块；④加价样本：模型行含 fast 标记语义、成本区出现长上下文/快速模式/倍率行、基本信息含「请求模型」行 | 同上；形态定义见 mock.js `requestDetail()` 的四条样本注释 |
| G17 | mock 环境 | 观察「合计」行与金额格式 | 已定价样本合计加粗显示 `$…`；未定价样本显示「未定价」且弱化；所有金额均为字符串直显（不做数值换算） | UsagePage `_sections()` 成本分区；对照上游 :281-300 |

> ⚠ 三条中 G14/G15 在真实后端下只能验到错误路径（命令未注册）；G16/G17 需要 mock 环境
> （即 `CC_SWITCH_QML_ROOT` 指向包内但 backend 无该命令时页面会走错误分支，**真正要看四形态
> 得在无 backend 上下文或 mock 生效的环境**）。这两点都写进条目，避免验收人误判为缺陷。

---

## 待验证项（凭现有证据不足以下结论的，逐条记录 · 2026-12-25）

> 依全局规则 35（证据门槛）：静态翻出来的疑似问题，先确认真实使用路径或最小复现，
> 否则**不报也不改**。下列各条均属此类，留档待有证据时处理。

| # | 位置 | 疑点 | 为什么现在不改 | 需要什么证据 |
|---|---|---|---|---|
| 1 | `UsagePage.qml:834`（「上次同步」那行的 `new Date(ts).toLocaleDateString()`，**无参调用**） | 可能与 x 轴标签那个已修的缺陷同类——QML 的 Date 非 V8 Date，`toLocale*` 系的行为与 JS 不同。若同样失效，该行会显示原始串或空 | **无证据**：v1204 截图中该行在首屏之外看不见；`qml.exe` 独立跑打不出 console（AGENTS.md 禁令第 5 条），探针当 App 根跑 route-smoke 也不行（judge 需真实 App shell）⇒ 三种取证途径当前都不可用。**且它与已修那处的写法不同**（无参 vs 带 options 对象），不能据此推断它也坏 | 让该行进入截图可见范围后看图；或在能输出 console 的宿主里实测无参 `toLocaleDateString()` 的返回值 |

### 已定案的两处日期格式化（留档备查，勿重复排查）

- **趋势图 x 轴**（`UsageTrendChart.qml` `_formatAxisLabel`）：原用
  `d.toLocaleDateString(Qt.locale(), {month:"2-digit",day:"2-digit"})` —— **第二参不被接受**
  （QML Date 收 Locale.FormatType 或格式串，不收 JS options 对象），且因外层有 try/catch，
  失败被吞成回落 ⇒ 标签保持原始 RFC3339 串、连告警都不留。
  现改 **`Qt.formatDate(d, _spansMultipleYears() ? "yy/MM/dd" : "MM/dd")`**。
  出处：Qt SDK `qml/builtins.qmltypes` —— `formatDate` 属 `Qt` 对象（:2749），
  QDateTime＋QString 格式串重载在 :4826-4832（枚举版三档在 :4840/:4846/:4852，档位不够用）。
  v1204 截图确认产出为 `12/19 … 12/25`。
- **「上次同步」行**（上表第 1 项）维持 `toLocaleDateString()` 无参写法，见上。
