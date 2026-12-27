# Sessions 页（qml/pages/sessions）

会话记录页（Phase 3C），mock 驱动，结构对齐上游 `cc-switch/src/components/sessions/`。
命令与字段逐字核对自上游 `src/lib/api/sessions.ts` 与 `src/types.ts`。

## 文件职责

| 文件 | 职责 |
|---|---|
| `SessionsPage.qml` | 页面入口：应用筛选（全部/Claude/Codex/Gemini）、本地搜索框（标题/目录/sessionId）、会话列表（标题、来源应用、项目目录名、最后活跃时间，按 lastActiveAt 降序）、点击加载消息详情（含错误+重试）、空态/加载/错误可重试 |
| `MessageBubble.qml` | 单条消息气泡：角色行+时间；渲染 text/thinking/tool_call/tool_result 四类块；旧格式（无 blocks 只有 content）纯文本兜底（对齐上游 `reader/turns.ts messageText` 语义） |
| `contentSearch.js` | V1.3 I 批纯函数：命中合并、高亮区间处理、StyledText 渲染（可被 node 直接测试）；`.pragma library` |
| `mock.js` | fixtures + `Api.registerMock`（仅无 backend 上下文生效）；`.pragma library` |
| `qmldir` | `module PagesSessions`，导出 `SessionsPage` |
| `README.md` | 本文件 |

## 数据契约（上游原文核对）

- `list_sessions` **无参数** → `SessionMeta[]`
  （`{providerId, sessionId, title?, summary?, projectDir?, createdAt?, lastActiveAt?, sourcePath?, resumeCommand?}`，types.ts:676）
- `get_session_messages { providerId, sourcePath }` → `SessionMessage[]`
  （`{role, content?, ts?, id?, turnId?, injected?, blocks?: SessionBlock[], meta?}`，types.ts:856）
- SessionBlock 本轮渲染的四类（字段名照 types.ts:764-806）：
  - `text {text, full?}`
  - `thinking {text, durationMs?}`
  - `tool_call {id, rawName, kind, title, inputPreview, ...}`
  - `tool_result {callId, status, preview, totalLen, lineCount, truncated}`

真实 backend（`backend/src/host/mod.rs`）**当前未注册这组命令** → invoke reject
"未注册的命令: list_sessions"，页面错误区可读显示并提供「重试」。后端注册后本页无需改动。

## mock 覆盖

`list_sessions`（4 条：claude×2/codex/gemini，一条无 title/projectDir 测兜底）、
`get_session_messages`（claude s-1 含 thinking+tool_call+tool_result 完整链；codex 单条；
gemini 为旧格式 content-only；未命中抛错）。仅这两个命令——其余 sessionsApi 命令见下。

## 与上游对照（未做清单，明说）

| 上游能力 | 状态 |
|---|---|
| `search_session_content {query, providerIds, requestId}` 正文索引搜索 | **已做（V1.3 I 批）**，见下文「V1.3 I 批实施记录」。注意它**不是 Channel**：普通 invoke 拿完整结果，取消靠 fire-and-forget 发 cancel |
| `stream_session_messages`（Channel 分块流） | 已做（V1.1，见下文） |
| `get_session_block_content` 分页全文 / `get_session_image` | 部分做（image 已接 V1.1；分页全文未做，tool_result 只显示 preview+截断标记） |
| `delete_session(s)` / `export_session_markdown` / `launch_session_terminal` | 已做（删除＝V1.3 E 批见下；导出/恢复＝V1.3 A/D 批见上） |
| `sync_session_index` / `clear_session_index` | `clear_session_index` **已做（V1.3 I 批）**——按裁决 A 随正文搜索开关一并接（关闭且保存成功时调用），不单造独立按钮；`cancel_session_content_search` 同批已接。**`sync_session_index` QML 侧已接但 backend host reg! 未落**（commands/session_manager.rs:24-33 有实现、lib.rs:1948 Tauri 挂了）→ 真实后端下 reject，页面 catch 静默（上游同款），功能其余部分照常 |
| 应用筛选值域 | 上游 SESSION_APP_IDS 有 18 个应用（utils.ts），本轮只放 all/claude/codex/gemini 四个（值均为真实 AppId 字符串） |
| 上游 reader 的回合分组/TurnIndex/高亮/归档 | 未做 |
| `usage/UsageDashboard.tsx:507` 扫描时间文案（Phase 8b 接） | 工具行右侧显示相对时间（zh.json `usage.syncStatus.justNow` / `minutesAgo`）；`get_session_usage_last_sync`（无参数）→ number\|null（backend host/mod.rs:513 reg_sync!，服务 session_usage.rs:69 未扫过时 None）；null/失败不显示。上游是 30s 轮询 + 手动同步按钮，此处只在加载与点「刷新」时取 |
| `reader/SessionReaderHeader.tsx` SessionUsageSummary（Phase 8 接） | 详情标题行右侧显示 `realTotalTokens` + 费用；`get_session_usage_summary { appType, sessionId }` → UsageSummary（camelCase，backend usage_stats.rs:24），`totalRequests===0` 或失败时不渲染（对齐上游 `return null`）。索引进度/磁盘占用未接 |

## V1.1 Channel→事件通道（流式消息 + 会话图片）

backend 把 Tauri Channel 改为事件通道：**命令返回 `{ requestId }`**，之后推
`<command>:chunk` / `<command>:done` / `<command>:error`，payload = `{ requestId, ...上游原字段 }`。

### 上游出处表（字段名一律照此，未自造）

| 内容 | 上游文件:行 | 要点 |
|---|---|---|
| TranscriptChunk 四型 | `src/types.ts:884-895` | `header{total,turns,cached,parseMs}` / `messages{start,messages}` / `done{payloadBytes}` / `error{message}` |
| chunk 合并语义 | `src/lib/query/sessions.ts:67-85 applyTranscriptChunk` | header 覆盖；messages **按 start 定位插入**（slice(0,start) + push）；done 置位；error 抛错 |
| 流式回退分支 | `src/lib/query/sessions.ts:133-136` | 「一个 chunk 都没收到就失败时回退 get_session_messages」→ `loadTranscriptOnce`(:92-105) |
| Done 宽限 | `src/lib/query/sessions.ts:88` | `TRANSCRIPT_DONE_GRACE_MS = 3000`（QML 侧不实现宽限定时器，靠 :done 事件收敛） |
| 图片块 | `src/types.ts:813-816 ImageBlock{type:"image", image: ImageRef}` | ImageRef `src/types.ts:742-748`：`{source:{kind:"inline"\|"local_file",path?,content?}, mediaType, size, alt?}` |
| 图片取图与缓存 | `src/lib/query/sessions.ts:308-330 loadImageUrl` | Blob URL + 代际失效缓存 → QML 用 data URL + `imageCache.js` 同键复用 |
| local_file 渲染降级 | `src/components/sessions/reader/SessionImage.tsx:71-77` | 出错且 source.kind==="local_file" 时显示 PathChip（路径），QML 同义显示路径文本 |

### 本页实现要点

- `openSession()`：先 `stream_session_messages { providerId, sourcePath }`；成功且有 requestId
  → 订阅三个事件（按 `payload.requestId === _streamingRequestId` 过滤，切会话/关窗后旧 id 的
  迟到事件被丢弃）；命令 reject 或无 requestId → `_streamFallback()` 走原 `get_session_messages`
  （后备路径完整保留，backend 未注册时行为与 V1 相同）。
- `_applyChunk()` 逐支复刻 applyTranscriptChunk；每个 chunk 只做一次数组赋值（不在回调里排序/格式化）。
- `closeSession()` / `Component.onDestruction` 调 `_streamTeardown()` 退订全部事件。
- 加载中提示在已有 header 时显示 `已收 N / total`（`streamHeader.total`）。
- 图片：MessageBubble 新增 image 块分支；`get_session_image { providerId, sourcePath, image }`
  → **约定返回 `{ data: base64, mediaType }`**（上游是 tauri Response 字节流，JSON bridge 无法传
  ArrayBuffer，故与 backend 会话约定的 base64 形状）；结果按 `mediaType|size|alt` 键缓存进
  `imageCache.js`；`local_file` 型不读盘、显示路径占位。

### 契约对齐修正（2026-12-24，按 docs/backend/INVENTORY.md「B 类 Channel 替代契约」）

- `get_session_image` 返回形状统一为 **`{ mediaType, base64 }`**（INVENTORY §2）。
  MessageBubble 去掉原先的 `payload.data` / 字符串 payload 兜底分支——契约里只有这两个键，
  上游也没有"data"这个键（上游是 tauri Response 字节流，sessions.ts:125-133 转 Blob）。
- `:done` / `:error` 事件 payload 补上 `type` 字段，与 INVENTORY 表格逐字一致
  （`{requestId, type:"done", payloadBytes}` / `{requestId, type:"error", message}`）。
- `stream_session_messages` 入参 `{ providerId, sourcePath }` 与 INVENTORY §1 一致（未改）。

### TRANSCRIPT_DONE_GRACE_MS：不需要实现（原因）

上游 `lib/query/sessions.ts:87` 定义 3000ms 宽限，用在 `:143-152` 的 `Promise.race`：
命令 `streamMessages()` 的返回值先于 Channel 尾包到达时，靠这个计时器兜住"再等 3 秒等
Done"，避免 resolve 早于最后一批消息。这是 **Tauri Channel 特有的竞态**——Channel 回调
与命令返回值不保证先后。本项目下：`:done` 是显式事件、且 INVENTORY §1 注明
「host 端 future 已先返回 requestId，错误只在 `:error` 一处可见」，即事件流本身有序且
终态明确（必到 `:done` 或 `:error`），不存在"命令返回了但尾包还在路上"的窗口；
QML 侧也不存在"命令 promise resolve 即视为完成"的语义（`detailLoading` 由 `:done`/`:error`
事件清除）。⇒ **不加宽限定时器**。若日后发现 `:done` 早于尾包，再照上游补一个 3s Timer。

### mock 覆盖

`stream_session_messages`（4 拍：header→messages×2→done，payload 带 type 字段）、
`get_session_image`（`{mediaType, base64}`；local_file 给最小 PNG，缺 mediaType 抛错）。
非流式 `get_session_messages` 保留，用于后备路径冒烟。

### 状态与剩余验证项（2026-12-24 更新）

**已闭环**：backend 185 版已编译并过 host selftest——stream header→messages*→done 顺序、
image `{mediaType, base64}` 形状均已实测（INVENTORY「B 类」§1/§2；`get_session_image`
返回键与 QML 读取键一致，本轮无需再改）。QML 侧静态核对 total==0 场景：
只收 header 即收到 `:done` 时，`:done` handler（SessionsPage.qml:456-460）先
`_streamTeardown()`（清 `_streamingRequestId`）再 `detailLoading=false` ⇒
空态守卫（:1553-1561，要求 messages 为空 **且** requestId 为空 **且** 无错误）成立 →
显示「该会话没有可显示的消息。」而非一直加载。**不需要改代码。**

**仍需真实窗口验证**：长会话流式滚动的分批渲染性能；图片块在真实 data URL 下的
尺寸/换行；切会话瞬间迟到 chunk 的实际丢弃行为（静态上 requestId 过滤已保证）。

## 挂载方式

外壳统一挂路由（本会话不改 AppShell）：`import PagesSessions` 后
`SessionsPage { anchors.fill: parent }`，或 `Qt.resolvedUrl("../pages/sessions/SessionsPage.qml")`。
根为 Item，自带工具行。i18n：内置中文（语义取自 zh.json `sessionManager.*`），不接外部翻译函数。

## 验证状态

- qmllint（Qt 6.11.1，`-I <PrismQML 仓库>/prismqml -I <Qt>/qml`）：**0 Error / 42 Warning**。
  42 条全部是 PrismQML 缺 `.qmltypes` 的 `[missing-property]` 成员告警（token 已对照 `PrismEnums/*.qml` 源码核实存在：
  `radius.medium/small`、`stateColor.selected/bgMedium/track/borderLight/borderStrong/pressedStrong`、
  `typography.body/caption/captionCompact/subtitle`、`fontMonospace`、`input.type_search`）。
  中途修掉的真实问题：MessageBubble 漏
  `import QtQuick.Layouts`（Layout/Row/Column not found）、嵌套 delegate 需 `pragma ComponentBehavior: Bound` + delegate id 限定访问。
- node 冒烟：list 4 条 ✓、claude 消息链（3 条消息、thinking/tool_call/tool_result 块）✓、
  gemini 旧格式 content-only ✓、未命中 sourcePath 抛错 ✓。
- **未验证**：真实窗口渲染；真实 backend 端到端（命令未注册）。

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

### Sessions 页人工验收步骤

| # | 操作 | 预期 |
|---|---|---|
| S1 | 打开 Sessions 页 | 列表按最后活跃时间降序；工具行右侧可能有「N 分钟前同步」（无数据不显示） |
| S2 | 应用筛选切 Claude/Codex/Gemini/全部 | 列表随之过滤 |
| S3 | 搜索框输入标题片段 | 实时过滤（标题/目录/会话 ID）；无结果显示"没有匹配的会话" |
| S4 | 点一条会话 | 右侧显示标题+[来源]、用量摘要（Token 数，费用>0 带 $）、消息列表 |
| S5 | 检查消息渲染 | 用户/助手角色区分；text 正常换行；thinking/tool_call/tool_result 各有独立样式；旧格式（只有 content）也显示 |
| S6 | 长会话滚动 | 可滚动、气泡宽度自适应 |
| S7 | 「关闭」 | 回到仅列表状态 |
| S8 | backend 命令未注册时 | 显示"加载会话列表失败：<原文>"+"重试"，点击可重试 |

### V1.1/V1.2 增补验收（S9–S11，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 命令/代码（文件:行） |
|---|---|---|---|---|
| S9 | 有一条本地会话记录 | 点开会话，观察流式路径 | 先出"加载中"再逐步出现消息（`stream_session_messages` 按 chunk 合并）；流式 done 后 loading 结束、总条数为 0 时显示空态而非残留骨架 | SessionsPage.qml:443 `_streamStart`、:505 `_applyChunk`（messages 按 start 拼接）、:456-460 done 收尾、:529 `_streamTeardown`、:67 onDestruction 退订（2026-12-25 行号刷新） |
| S10 | 命令未注册或首 chunk 前失败 | 同上场景断言后备 | 自动回退 `get_session_messages` 一次性读取，消息照常显示、不白屏不重复报错 | SessionsPage.qml:480 `_streamFallback`（触发点 :449-451 rid 为 null、:461-468 error/catch 路径） |
| S11 | 会话消息含图片块（image） | 打开该会话 | 图片首次可见即取一次并渲染（`get_session_image → {mediaType, base64}` → data URL），同键二次打开走缓存不再请求 | MessageBubble.qml:109-133 占位与触发、:160-186 取图与缓存键（mediaType|size|alt；2026-12-25 行号刷新） |

### V1.3 增补验收（S12，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 命令/代码（文件:行） |
|---|---|---|---|---|
| S12 | 选中一条有 projectDir 的会话；宿主支持 reveal | 详情头部路径行点「在文件夹中显示」 | 文件管理器定位到 projectDir；无 projectDir 时显示"未知目录"且按钮禁用；命令失败只 toast 错误原文（mock：绝对路径成功、相对路径报"无法在文件管理器中显示该路径"） | SessionsPage.qml:550 `revealSessionPath`、:1473-1497 路径芯片行（2026-12-25 行号刷新）（对齐上游 SessionReaderHeader.tsx:579-588 + PathChip.tsx:95-105）；mock.js reveal_session_path（session_manager.rs:173-182 语义） |

#### 资源

随包：`SessionsPage.qml` / `MessageBubble.qml` / `mock.js` / `qmldir`。无其他资源。

---

## V1.3 A 批：会话导出 Markdown（2026-12-24 已实施；上文为当时的方案稿）

**实施结果（2026-12-24）**

| 项 | 落点 |
|---|---|
| 组稿移植件 | `qml/pages/sessions/exportMarkdown.js`（新增，QML `.pragma library`）。上游最小子集逐字移植：`buildTurns`/`buildTurn`/`groupMessages`/`locateFinal`/`effectiveBlocks`（turns.ts）、`mergeSteps`/`formatStepTitle`/`formatStepMeta`/`formatDuration`/`formatTokens`/`shortenPath`（toolSummary.ts）、`describeEvent`/`prNumber`（SessionEventRow.tsx）、`metaText`…`transcriptToMarkdown`（exportMarkdown.ts 全量）、`formatMessageTime`（utils.ts）、generic 风格表与 i18n 默认值表。**只带 generic 一家风格**（本端无阅读页风格切换），其余五家不移植。 |
| 行数 | 全文 1143 行，其中非空非注释 **1026 行**——超出原定「约 300 行」阈值；指挥官 2026-12-24 已裁决**接受现状**（不再砍功能），理由见下。 |
| 为什么超阈值 | 「最小子集」不是我能自由裁量的：markdown 输出由 `buildTurn`（turns.ts:331-611，281 行）决定分组/提问/步骤/最终回复/章节/事件的全部结构，`describeEvent`（75 行）与 `formatStepTitle`/`formatStepMeta`（约 150 行）决定每一行的文字。要压到 300 行只能砍功能（例如丢掉 steps 元信息或事件行），那就不是「与上游一致」了。 |
| 页面接线 | SessionsPage.qml：`import "./exportMarkdown.js" as ExportMd`（:9）；`_mdFileName()` :255（照 toFileName，SessionReader.tsx:99-103）；`exportMarkdown()` :262（组稿→`export_session_markdown {defaultName, content}`→null 静默/成功 toast/失败 toast）；工具行「导出为 Markdown 文件」按钮 :478-487，禁用条件对齐上游 `canCopyMarkdown = !failed && rows.length > 0`（SessionReader.tsx:466）。 |
| mock | `mock.js` 注册 `export_session_markdown`（成功返回路径字符串 / 取消 null / 失败抛错 / 缺参报错），三态切换函数在文末「V1.3 A 批测试钩子」区。 |
| 对拍 | `_scratch/parity/parity.mjs`：同一组 messages 分别喂上游真身（node 原生去 TS 类型直接 import cc-switch 源码，UI-only 依赖用桩件顶替）与移植件，4 组 fixtures × 3 种 filter/includeThinking 变体 = **15 项全部逐字相同**。fixtures 覆盖：claude 全块型、codex merged+event+chapter+cost、gemini 旧 content 格式、多轮无 turnId + injected + 孤儿 result + 失败步骤。 |

**验收条目（S13–S14）**

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| S13 | 选中一条有消息的会话 | 点「导出为 Markdown 文件」 | 宿主弹保存对话框（默认文件名＝标题清洗后 +`.md`）；确认后 toast「已导出到 <路径>」；取消无任何提示 | SessionsPage.qml:927 `exportMarkdown()`、:920 `_mdFileName()`、:1457-1466 按钮（2026-12-25 行号刷新）；mock.js `export_session_markdown` |
| S14 | 同上 | 观察导出内容 | 与上游同 messages 的输出逐字一致（对拍已证）；无消息时按钮禁用 | exportMarkdown.js（对拍脚本 `_scratch/parity/parity.mjs`）；按钮 enabled 绑定 |

### V1.3 D 批增补验收（S15–S18，2026-12-25；S18 为同日补齐的「复制恢复命令」入口）

| # | 前置条件 | 操作 | 预期结果 | 命令/代码（文件:行） |
|---|---|---|---|---|
| S15 | 列表里有带恢复命令的会话（后端 provider 产出 `resumeCommand`） | 观察列表行 | macOS 上显示两个按钮「在 <终端> 中恢复」+「复制恢复命令」；非 macOS 只显示「复制恢复命令」（一键恢复按钮的平台门槛在 `_terminalDisplayName()`）；无 `resumeCommand` 的行两个都不显示 | SessionsPage.qml:1334-1362 双按钮块（2026-12-25 行号刷新）（`_hasCommand` 与平台门槛各自独立）；上游 SessionItem.tsx:121/:301/:322 |
| S16 | 同上，宿主支持起终端 | 点「在 <终端> 中恢复」 | 终端窗口打开并跑恢复命令；toast「已在 <终端> 中运行恢复命令」。入参 `{command, cwd: projectDir}`（不带 customConfig，对齐上游 SessionManagerPage.tsx:489-492）。终端显示名取 `get_settings().preferredTerminal` 经 `settings.terminal.options.macos.<值>` 映射（macOS only），取不到用原值 | SessionsPage.qml `launchResume()` / `_terminalDisplayName()` / `loadPreferredTerminal()` |
| S17 | 终端打不开（宿主不支持/终端缺失） | 同上 | 恢复命令被复制进剪贴板，toast「无法打开 <终端>：<错误>。恢复命令已复制，可以粘贴到任意终端运行。」（上游 SessionManagerPage.tsx:503-511：先 copyToClipboard 再报错，复制自身失败也不掩盖错误） | SessionsPage.qml `launchResume()` catch 分支；mock `setLaunchError` 可复现 |
| S18 | 任意平台的会话列表里有带恢复命令的行 | 点该行的「复制恢复命令」 | 剪贴板得到恢复命令；macOS 上提示「已复制恢复命令」，非 macOS 提示「已复制恢复命令。这个平台暂不支持一键恢复，请在项目目录下粘贴到终端运行」；无 resumeCommand 的行不显示该按钮 | SessionsPage.qml `copyResume()`（:313）、按钮块 :546-550；上游 SessionItem.tsx:322-338 + SessionManagerPage.tsx:813-826 |

**平台门槛（2026-12-25 按上游收回）**：
上游 `terminalName` 只在 macOS 返回非 null（SessionManagerPage.tsx:449 `if (!isMac()) return null;`），因此 Windows/Linux 上「在终端中恢复」按钮**根本不渲染**（SessionItem.tsx:301 `launchTerminal && hasCommand`）；该平台下用户的替代路径是行内「复制恢复命令」（见下方补齐说明）。
本端初版曾自行放宽为「Windows 也显示、按平台选 options 段」，属上游没有的新行为，指挥官 2026-12-25 收回：`_terminalDisplayName()` 首行 `if (Qt.platform.os !== "osx") return null;`，非 macOS 一律隐藏按钮；options 段固定 macos（对齐 :451）。

**用户裁决（2026-12-25）**：按上游，仅 macOS 显示「在终端中恢复」按钮，Windows/Linux 不显示；backend 的默认终端值不改。Windows 用户恢复会话的唯一入口是行内「复制恢复命令」（下方）。
若将来要开启 Windows：只改 `_terminalDisplayName()` 一处——去掉 osx 早退、把 `settings.terminal.options.macos.` 换成 `.windows.`（词典已有 `settings.terminal.options.windows.{cmd,powershell,wt}` 三条）；并需 backend 侧给 `get_preferred_terminal()` 的默认值加 Windows fallback（当前默认 "terminal" 是 macOS Terminal.app 的值）。

**「复制恢复命令」入口（2026-12-25 补齐）**：上游本就有这个按钮，此前本端缺失，现已补上——
列表行在有 `resumeCommand` 时显示「复制恢复命令」（**与平台无关**，正是非 macOS 用户的一键恢复替代路径），
提示文案按平台分流：有终端名 → `sessionManager.resumeCommandCopied`「已复制恢复命令」；
无（非 macOS）→ `sessionManager.resumeCopiedNoLaunch`「已复制恢复命令。这个平台暂不支持一键恢复，
请在项目目录下粘贴到终端运行」。复制失败走 `common.error` toast。
代码：SessionsPage.qml `copyResume()`（:313）、列表行双按钮块（:527-550，两按钮可见条件各自独立：
一键恢复带平台门槛、复制只要求 hasCommand）。上游出处：SessionItem.tsx:322-338（Copy 图标按钮，
条件 `hasCommand`）+ SessionManagerPage.tsx:813-826（onCopyResume 文案分流）+ :455-468（copyText 成功/失败 toast）。
剪贴板写法照本项目既有先例 `Qt.application.clipboard.setText`（auth/LoginDialog.qml:307/328）。

---

## V1.3 E 批：删除会话（单删 + 多选批量删，2026-12-25 已实施）

命令契约（backend 三条注册均已核实，grep host/mod.rs）：
`delete_session {providerId,sessionId,sourcePath}` → bool（host/mod.rs:741）、
`delete_sessions {items:[DeleteSessionRequest]}` → `DeleteSessionOutcome[]`
（host/mod.rs:745；成功项无 error 键——session_manager/mod.rs:61 skip_serializing_if None）、
`clear_session_index`（host/mod.rs:734，**本批不接**，裁决见上表）。

### 上游语义出处（逐字核对）

| 内容 | 上游文件:行 |
|---|---|
| 可删性门槛 `canDeleteSession` | components/sessions/utils.ts:106-107（有 sourcePath 且无原生提示） |
| `nativeDeleteHintKey` 全逻辑（含 agy/openclaw 特例） | utils.ts:70-104；agy 路径判断 :84-85；openclaw `openclaw-sqlite:` 前缀 :99-100 |
| 不可删提示文案分支 | SessionItem.tsx:142-146（fallback 上游 defaultValue「请在 MiniMax Code 中删除」） |
| 行内「删除…」入口 | SessionItem.tsx:377-391（更多菜单 destructive 项，disabled=!deletable） |
| 多选进入/勾选/退出 | SessionManagerPage.tsx:550-573 enterSelection/exitSelection/toggleSelected；行首 Checkbox SessionItem.tsx:156-179 |
| 统计栏（全选/清空/退出） | SessionManagerPage.tsx:1586-1638 |
| 底栏（已选 N/取消/删除 N…/删除中…） | SessionManagerPage.tsx:1682-1730 |
| 确认框全部文案 | SessionDialogs.tsx:30-185（deleteOneTitle/deleteManyTitle/deleteLead/consequence*/deleteAppCount/deleteConfirmAction/deleteManyAction） |
| 单删后处理 | mutations.ts:586-631（乐观移除→invalidate→toast sessionDeletedNamed/sessionDeleted；失败 deleteFailed{error}）+ SessionManagerPage.tsx:621-631（清选中、bar 来源无条件退选择、命中查看中会话则关详情） |
| 批删后处理 | SessionManagerPage.tsx:634-720（结果分流 success/failure、错误缺省 common.unknown :650-652、先 batchDeleteSuccess 再 batchDeleteFailed{description=首个错误}、全成且 bar 来源才退选择、整批请求失败 batchDeleteRequestFailed :706-711） |

### 本端实现与偏离说明

- SessionsPage.qml：状态与函数 :343-563（selectionMode/selectedKeys/deleteTargets/
  `_deleteSource`/`_deleting`；sessionKey/_nativeDeleteHintKey/canDelete/deleteHintText/
  _displayTitle/enterSelection/exitSelection/toggleSelected/selectedSessions/openDelete/
  closeDeleteConfirm/deleteConfirmMessage/confirmDelete）；工具行「选择多个…」:694-701；
  统计栏 :743-785；行改造（勾选框+点行等价勾选+不可删提示+行内「删除…」）:787-936；
  底栏 :938-968；确认框 :1112-1136（Components.ConfirmDialog，level error 自动 destructive）。
- **偏离 1（入口形态）**：上游行内删除在 hover 菜单里、多选入口在页面级 MoreHorizontal
  菜单里；本端无下拉菜单，按既有工具行惯例平铺为文字按钮（「选择多个…」「删除」）。
- **偏离 2（点行手势）**：上游非多选态 hover 有隐形勾选框「点行即进入选择」；本端点行
  ＝打开详情（既有行为），多选只能经「选择多个…」进入。多选态下整行点击＝切换勾选
  （对齐上游 :171-178 语义）。
- **偏离 3（确认框形态）**：上游 SessionDeleteDialog 是自定义富对话框（应用图标+列表）；
  本端用 Components.ConfirmDialog，标题/正文/按钮文案逐字取上游 i18n 键，
  「按应用后果列表」拼进 message（多行文本，messageAlignment 左对齐）。
- **偏离 4（归档筛选段）**：上游统计栏 hiddenSelected 与确认框 archiveSelection 段依赖
  归档筛选状态，本端无 ⇒ 不渲染（无信息损失）。
- i18n：所需键**全部已在** zh_CN.json（含指挥官点名的 mcode/copilot/codebuddy/zcode/
  agy/openclaw/workbuddy/dsh/qoder 九条 hint 键，逐一验证 :1165/:1450-1454/:1660/:5075/:5124），
  无自造文案；key 全部照上游原名。

### mock（mock.js）

`delete_session`（成功从 fixtures 移除返 true；原生专属 provider 拒绝表抛错——
语义对齐 backend session_manager/mod.rs:245-290；缺参报错）、`delete_sessions`
（逐条 outcome：注入部分失败 setBatchFailIds、整批失败 setBatchDeleteError、成功项
不带 error 键）；fixtures 增 s-5 copilot / s-6 agy 两条不可删会话验证门槛分支；
resetDeleteFixtures 复位。测试钩子：setDeleteError/setBatchDeleteError/
setBatchFailIds/resetDeleteFixtures。

### 验收条目（S19–S24，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| S19 | 列表有可删会话 | 点行内「删除」 | 确认框标题「删除会话「<标题>」？」＋正文含删除后果说明；取消无副作用 | SessionsPage.qml:1366-1377 行内按钮、:1573-1592 确认框（2026-12-25 行号刷新）；SessionDialogs.tsx 文案 |
| S20 | 确认框打开 | 点「删除会话」 | toast「已删除会话「<标题>」」；该行消失；若正在查看该会话则详情关闭；若来自底栏则退出多选。失败（mock 注入）toast「删除会话失败: <原文>」且列表不变 | SessionsPage.qml confirmDelete 单删分支 :497-547；mock delete_session |
| S21 | 点工具行「选择多个…」 | 观察列表 | 进入多选：统计栏「共/匹配 N 个会话 · 全选匹配结果 · 清空 · 退出选择」；行首出现勾选框；恢复/复制按钮隐藏；底栏「还没有选择会话」＋禁用「删除会话」 | SessionsPage.qml:1004-1011 入口、:1134-1166 统计栏、:1228-1235 勾选框、:1383-1417 底栏（2026-12-25 行号刷新） |
| S22 | 多选态 | 勾 2 条 → 底栏「删除 2 个会话…」→ 确认 | 标题「删除 2 个会话？」、正文按应用分组列后果；确认后成功项消失、toast「已删除 2 个会话」并退出多选。部分失败（mock setBatchFailIds）：失败项留下且仍在选中集、toast「N 个会话删除失败」附首个错误原文 | SessionsPage.qml confirmDelete 批删分支、底栏文案分流 :950-960；SessionManagerPage.tsx:634-720 |
| S23 | 列表含 copilot/agy 会话（mock fixture s-5/s-6） | 多选态观察这些行 | 勾选框禁用、点行不响应，副行右端显示各自提示语（copilot「请在 GitHub Copilot CLI 中删除此会话…」/agy「请在 Antigravity 中删除会话…」）；「全选匹配结果」跳过它们；行内「删除」按钮禁用 | SessionsPage.qml canDelete/_nativeDeleteHintKey :358-385、:871-881 提示标签 |
| S24 | 任意 | qmllint + node 冒烟 | qmllint 0 Error（33 条全为既有 [missing-property] 类）；`node tests/smoke/smoke-v13-abatch.mjs` 全过（117 ok / exit 0），含删除命令四态与 QML 接线断言 | tests/smoke/smoke-v13-abatch.mjs V1.3 E 区块 |

**验证状态**：qmllint 0 Error ✓；node 冒烟 117/117 ✓；未验证＝真实窗口渲染与真实
backend 端到端（与其他批次同）。

---

### 附：V1.3 A 批方案稿（实施前的调研记录，保留备查）

上游完整流程（按钮→选文件→命令→结果展示）：

1. **入口**：阅读页头部「导出为 Markdown 文件」按钮（SessionReaderHeader.tsx:658-661，
   文案 zh.json `sessionManager.reader.exportMarkdown`）。
2. **组稿**（纯前端）：SessionReader.tsx:476-487 `exportMarkdownFile`——
   - 默认文件名 `toFileName(title) || sessionId` 加 `.md` 后缀；`toFileName` = 去掉
     `\/:*?"<>|` 与控制符、压空白、截 60 字符（SessionReader.tsx:99-103）。
   - 内容 = `transcriptToMarkdown(title, turns, options)`（exportMarkdown.ts:185-195）：
     `# 标题` + 空行 + 各轮以 `\n\n---\n\n` join + 尾换行；每轮由 `turnToMarkdown`（:136+）
     拼装 question/chapters/final/事件行。**前置依赖 `buildTurns(messages)`（turns.ts，
     1208 行）**——我们页面目前只有扁平 `messages[]`，没有 turn 分组。
3. **对话框+写盘一体**：`sessionsApi.exportMarkdown(defaultName, content)` →
   `export_session_markdown {defaultName, content}`（sessions.ts:139-144；后端
   session_manager.rs:320-345：save 对话框 filter Markdown/md + set_file_name(defaultName)，
   用户选定后**后端直接写盘**，返回保存路径字符串；取消返回 null）。
4. **取消处理**：path 为 null → 什么都不做（不 toast）。成功 → toast
   「已导出到 {{path}}」（zh.json `sessionManager.reader.exported`）。失败 → toast
   「导出失败：{{error}}」。
5. **我们的通道差异**：backend headless 化后 save 对话框走能力 A
   （INVENTORY:1690-1757 `pick_file(requestId, FileDialogRequest)` 回调 +
   `post_dialog_result(requestId, path|null)` 回投，QFileDialog 在 Qt 主线程弹）。
   QML 调用形状不变：`Api.invoke("export_session_markdown", {defaultName, content})`
   → Promise<string|null>；对话框期间命令 pending，QML 侧按钮需 loading 态防重复点击。

QML 侧需要的调用形状（按 INVENTORY V1.3 A 契约）：

```js
// 1) 组稿（纯 QML JS，无后端）：默认名（照 toFileName，SessionReader.tsx:99-103）
function _mdFileName(title, sessionId) {
    var t = String(title || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
                               .replace(/\s+/g, " ").trim().slice(0, 60);
    return (t || String(sessionId || "")) + ".md";
}
// 2) 调命令；null=取消静默，string=成功 toast，reject=失败 toast
var name = _mdFileName(page.selectedSession.title, page.selectedSession.sessionId);
Api.invoke("export_session_markdown", { defaultName: name, content: md })
   .then(function (path) { if (path) notify("已导出到 " + path) })   // 取消 → path=null 静默
   .catch(function (e) { notify("导出失败：" + msg(e)) });
```

**待决事项（实施前须指挥官裁决）**：
- `content` 组稿深度。最小版：扁平 messages 直拼（role/块类型→markdown，无 turn 分组、
  无 chapters/事件行），偏离上游格式但零移植成本；完整版：移植 turns.ts buildTurns（1208 行）
  + exportMarkdown.ts（195 行）为 QML JS 模块，格式与上游一致但工作量大。建议最小版起步、
  格式差异记入本文档。
- `exportOptions`（filter all/conversation、youLabel/appName）上游来自阅读页设置；
  我们无该设置面板，最小版固定 filter="all"。
- backend 的 export_session_markdown 尚未注册进 host/mod.rs（commands 层原实现仍是
  AppHandle 版），A 批落地时按能力 A 改造；QML 侧调用形状不受影响。
- mock 需同步补：`export_session_markdown` 返回 string（模拟保存成功）与 null（取消）两形态，
  供按钮三态（成功/取消/失败）冒烟。

---

## 正文搜索方案（search/cancel/clear_session_index ＋ sync_session_index）

**状态：方案稿，待指挥官批准后动工（2026-12-25）。本批不写代码。**

### 一、注册状态核查（前提，逐条 grep backend/src/host/mod.rs）

| 命令 | 注册 | 位置 | 备注 |
|---|---|---|---|
| `search_session_content` | ✅ reg! | :730-733 → args.rs:190-198 `{query, providerIds?, limit?, requestId?}` camelCase → mod.rs:2530-2541 `session_search` | 已备 |
| `cancel_session_content_search` | ✅ reg! | :725-729 → args.rs:200-205 `{requestId}` | 已备 |
| `clear_session_index` | ✅ reg! | :734-736 | 已备 |
| **`sync_session_index`** | ❌ **未注册** | commands/session_manager.rs:24-33 有实现、Tauri lib.rs:1948 挂了、host reg! 缺失 | **关键缺口**：没有它就没有索引同步触发点与进度事件（见下「backend 需做什么」） |

### 二、上游语义（逐字核对，全部有 file:line）

| 内容 | 上游出处 | 要点 |
|---|---|---|
| 开关本体 | settings.sessionContentSearchEnabled（types.ts:472；backend settings.rs:581-582，**默认 false**） | 持久化在 settings，不是页面态 |
| 开关两处入口 | SessionManagerPage.tsx:1110（空态 primaryAction「搜索消息正文」）、:1240（MoreHorizontal 勾选项） | 第二处是菜单项，本端无下拉 |
| 开关流程 | :349-370 contentSearchToggle mutation | `updateSettings` 乐观写 → `autoSaveSettings` → **仅当 saved && !enabled 才 clearContentIndex()**；注释说明为何要合并成一步（settings 先于 autoSave 刷新时，中途 enabled 会让旧 disable 清掉新建索引）；共享 mutationKey 使重挂载期间锁定 |
| 防抖 | useSessionContentSearch.ts:8-9、67-77 | SEARCH_DEBOUNCE_MS=250；**清空即时、输入防抖** |
| 查询门槛 | :118-127 | `currentQuery!=="" && debounced===currentQuery.trim() && providerIds.length>0`；staleTime 0、**retry:false**（索引打不开是确定性失败，重试交给界面按钮） |
| providerIds 作用域 | SessionManagerPage.tsx:295-298 | appFilter==="all" → availableApps，否则 [appFilter] |
| 索引同步触发 | useSessionContentSearch.ts:107-115 | `enabled && listIsSuccess && listUpdatedAt!==0` 时调 `sync_session_index()`；**空列表也要同步**（清理外部已删会话）；失败只 console.warn |
| 进度通道 | :80-100 | 监听 Tauri 事件 `session-index-status`（payload＝IndexStatus），每次到达 invalidate 查询重查——"边建边能搜到" |
| 取消时机 | lib/api/sessions.ts:51-76 | **不是 Channel**：普通 invoke + AbortSignal；abort 时 fire-and-forget 发 `cancel_session_content_search {requestId}`（失败只 warn），返回后若已 abort 抛 AbortError |
| 结果合并 | SessionManagerPage.tsx:312-341 | 元数据命中（前端子串）＋正文命中（后端）按 session key 去重合并，正文独有的追加在后，再统一按时间排序 |
| 行内呈现 | SessionItem.tsx:115/245-260/:405-430 | 第一摘录进副行「正文：<摘录>（N 条消息命中）」并按 highlights 高亮；第 2、3 条列在行下方，点击 → `openReader(session, messageIndex)` 跳读到那条消息；多选态不显示额外摘录（extraSnippetsOf :40-43） |
| 高亮实现 | utils.ts:386-430 highlightTextRanges | 过滤非法区间（整数、0≤start<end≤text.length、不切开代理对）→ 排序 → 合并重叠 → `<mark>` 包裹；小写扩展产生的重叠区间必须合并否则重复显示原文 |
| 索引进度提示 | SessionManagerPage.tsx:1521-1533 | `trimmedQuery && indexStatus.running` 时显示「正在建立正文索引（processed/total），正文结果可能还不全」 |
| 失败呈现 | :1061-1078 | 空态改标题「正文搜索失败，暂时只能按标题、目录和首末消息查找」＋hint=错误原文＋重试按钮（retry 同时重查与重新 sync——注释 :168-176 解释为何必须重新 sync：后端会删坏索引重建出空索引） |
| 未开启时的空态 | :1084-1105 | 文案换 emptySearch ＋ hint「开启后会在本地为消息正文建立索引」＋ primaryAction 开启按钮 |

### 三、后端契约（我方实际形状，非照抄上游类型名）

命令均已在 host 注册，serde 形状逐字读自 backend 源码：

```
search_session_content { query, providerIds?, limit?, requestId? }
  → ContentSearchResult { hits: ContentHit[], status: IndexStatus }   // camelCase
ContentHit      { providerId, sourcePath, snippets: ContentSnippet[], matchCount }
ContentSnippet  { messageIndex, text, highlights: ContentHighlight[] }
ContentHighlight{ start, end }        // UTF-16 半开区间（search.rs:60-73）
IndexStatus     { running, processed, total }                        // search.rs:87-93
```

**注意**：上游 TS 叫 `SessionTextRange`，我方 Rust 叫 `ContentHighlight`，序列化键都是 `{start,end}` — QML 侧按 JSON 键读写即可，无需关心类型名。

`sync_session_index`（待注册）→ 立即返回 `IndexStatus`，之后进度经事件推送。

### 四、事件契约设计（替代 Tauri Channel 的既有约定）

沿用本项目 B 类事件的既有形态（`host::emit_event(name, payload_json)` → Bridge GUI 线程信号 → `Api.onEvent`）：

```
事件名：session-index-status          （照上游事件名，不改名以免与 INVENTORY §事件表冲突）
payload：{ "running": bool, "processed": number, "total": number }
方向：backend worker → QML；QML 侧 Api.onEvent("session-index-status", h) → unsubscribe
```

**不需要新的 `:chunk/:done/:error` 三段式**——与流式读取不同，这里的搜索是"一次请求一次完整结果"
（上游就是普通 invoke 拿完整 `SessionContentSearchResult`），只有**进度**是推送型。
故本批只需一个单向进度事件，命令本体走 request/response。

### 五、UI 落点（本端）

| 项 | 落点 | 偏离说明 |
|---|---|---|
| 开关入口 | 工具行加一个勾选框/切换按钮「搜索消息正文」（键 contentSearchToggle） | 上游两处入口（空态按钮＋MoreHorizontal 菜单），本端无下拉 → 平铺一个；空态的 primaryAction 分支一并做 |
| 开关持久化 | `save_settings { settings: { sessionContentSearchEnabled } }`（字段已在 AppSettings serde 面内，settings.rs:581） | 本端 save_settings 是整对象合并语义（见 AppsPage 同款注释）→ 需先 get_settings 存底再合并回写，或确认 backend 是 merge 而非 replace |
| 搜索框 | 复用现有 LineEdit（本端已有前端本地过滤） | 开启正文搜索后同一输入框同时驱动两路查询，结果合并——照上游"两个搜索共用一个 query"语义 |
| 命中呈现 | 行副行「正文：…（N 条消息命中）」＋行下额外摘录各一个小按钮，点击打开该会话详情 | 跳转那一步**已核实不可直接照搬**：本端会话列表是 ScrollArea>ColumnLayout>Repeater（不是 ListView），详情区同构——没有 positionViewAtIndex 可用。跳到指定消息需先把详情区换成 ListView/Flickable 或用 ScrollBar.position 手算，属结构性改动。**建议首版只做「打开该会话」**，跳转另批 |
| 高亮 | 移植 highlightTextRanges（utils.ts:386-430）为纯 JS 函数（区间过滤/排序/合并可 node 直测），渲染分两段：命中间隙普通 Label ＋ 命中片段用底色 Label 拼接 | **已核实**：全仓 qml/ 无任何 RichText/text.FormatRichText 用法先例，PrismQML Label 的内联富文本能力未知 → 不赌它，改用「多段 Label 横排」实现（确定可行但换行表现与上游 `<mark>` 内联流不同）。若接受度低则降级为只列摘录不高亮 |
| 进度提示 | 列表上方一行「正在建立正文索引（N/M），正文结果可能还不全」（contentIndexing 键） | 无偏离 |
| 失败提示 | 空态换 contentSearchFailed 标题＋hint＋重试 | 无偏离 |

### 六、状态机（本端设计）

```
idle ──(开关开 + save_settings 成功)──> enabled
enabled ──(列表加载成功 listUpdatedAt!=0)──> syncIndex(sync_session_index → IndexStatus)
enabled ──(输入非空，250ms 防抖后 debounced===query)──> searching(search_session_content)
searching ──resolve──> hits 渲染 ＋ status 刷新；reject ──> error（空态提示＋重试）
searching ──(用户改词/清空/离开页面)──> cancel_session_content_search {requestId}（fire-and-forget）
任意态 ──(进度事件 session-index-status)──> setStatus ＋ 若在 searching 中则重查一次
enabled ──(开关关 + save 成功 && saved)──> clear_session_index() → idle
```

关键约束（照上游）：①防抖只在输入时生效，清空即时；②`retry:false` 语义＝失败不自动重试；
③取消是 fire-and-forget，失败不打扰用户；④关闭开关时**只有保存成功才清索引**。

### 七、backend 需要做什么（本方案唯一的外部依赖）

1. **注册 `sync_session_index`**：commands/session_manager.rs:24-33 已有实现，但它依赖
   `AppHandle::emit("session-index-status")`——去 Tauri 化后需改走 `host::emit_event`
   （参照本仓其它 emit 点的改法，如 provider-switched）。注册形状：无参数。
2. 无需新命令：三条已注册且形状与本方案一致。
3. 建议同时确认 `search::start_sync` 在 headless（无 GUI）下的行为——`emit_event: None`
   时走 Ok(false) 丢弃路径（host/mod.rs:149-160），即**无进度事件但功能可用**，QML 侧
   必须容忍"没有进度事件"（不能因此卡住 UI）。

### 八、预计改动量

| 文件 | 估行数 | 内容 |
|---|---|---|
| SessionsPage.qml | +180~220 | 开关状态与持久化、防抖 Timer、查询与取消、结果合并、命中呈现、进度提示、失败/未开启空态 |
| sessions/contentSearch.js（新增 `.pragma library`） | +60~90 | highlightTextRanges 移植子集 ＋ 命中合并纯函数（可被 node 冒烟直接测） |
| mock.js | +70~90 | search/cancel/clear/sync 四条 ＋ 进度事件模拟（`Api.__emitLater` 已有机制） ＋ 钩子（失败态/空命中/部分命中/进度推送） |
| README | +30 | 验收条目续号（S25+） |
| tests/smoke/smoke-v13-abatch.mjs | +40~60 | 四条命令多态 ＋ 合并逻辑对拍 ＋ QML 接线断言 |

合计约 **380~490 行**，比前几批大（对应文档判定的"量级大"）。两个结构性风险已在调研中查实、非猜测：
① 本仓无任何内联富文本先例 → 高亮走多段 Label 横排（表现与上游有差，见上表）或降级为不高亮；
② 列表与详情都不是 ListView → 「跳到那条消息」需要结构改动，建议拆出去单独一批。
若这两项按建议降级，工作量可压到约 300~380 行。

### 九、建议的动工顺序（批准后执行）

1. 先确认可行性两项（Label 富文本／列表定位），据结果定高亮与跳转的实现档位；
2. contentSearch.js ＋ node 对拍（高亮区间过滤/排序/合并的正确性可纯测）；
3. mock 四条 ＋ 冒烟；
4. SessionsPage 接线（开关→同步→查询→呈现→取消）；
5. qmllint ＋ 冒烟 ＋ README S25+。

**待裁决三项**：
① 是否批准按此方案动工（含 backend 补注册 sync_session_index 的排期）；
② 高亮：接受「多段 Label 横排」的上游近似实现，还是降级为「只列摘录不高亮」？
③ 跳转：接受首版只做「打开该会话」、把「跳到那条消息」拆成后续一批吗？

---

## V1.3 I 批实施记录：会话正文搜索（2026-12-25，方案已获批后动工）

三项裁决按批复执行：①批准动工、`sync_session_index` 由 backend 另批注册（落盘前用 mock，
headless 无进度事件时功能照常）；②高亮用 `textFormat: Text.StyledText` ＋ `<b>`；
③跳转拆后续一批，首版只做「打开该会话」。

### 三前提的核实结果（动工前逐条查实，非假设）

| 前提 | 结论 | 证据 |
|---|---|---|
| Label 能否设 textFormat | **能**。PrismQML Label 根元素就是 `Text {`，且全文只绑 wrapMode/elide，**没有绑死 textFormat** | PrismQML `controls/data/Label/Label.qml:11` 与 :112-122 |
| highlights 坐标单位 | **UTF-16 码元**（非字节、非标量字符）。backend 的 append 闭包用 `utf16_at + c.len_utf16()` 累加 ⇒ 汉字每字 1、emoji 代理对 2，与 JS `string.length`/`substring` 同构，无需换算 | backend/src/session_manager/search.rs:198-211；上游 types.ts:640 注释同源 |
| save_settings 合并语义 | **合并，不覆盖其它字段**。host/mod.rs:2030-2035 → commands/settings.rs:23-41 `merge_settings_for_save(incoming, existing)`；AppSettings 有 44 处 `#[serde(default)]` 且无 deny_unknown_fields ⇒ 只回传单字段安全。本页仍保守地先 get_settings 存底再改单字段回传 | 同左 |

### 实现落点

| 文件 | 内容 |
|---|---|
| `contentSearch.js`（新增 `.pragma library`，118 行） | 纯函数五件：`sessionKey`（utils.ts:124-125）、`mergeContentHits`（SessionManagerPage.tsx:322-341 元数据命中＋正文独下去重合并再排序）、`highlightRanges`（utils.ts:391-414 区间过滤→排序→合并重叠，含**代理对保护**：照上游用 `codePointAt` 判跨界，lone surrogate 不误杀）、`escapeHtml`（& < > " 四字符）、`toStyledText`（先转义再插 `<b>`） |
| `SessionsPage.qml` | 开关状态与持久化（`contentSearchEnabled`/`_settingsSnapshot`/`loadSettingsSnapshot`/`toggleContentSearch`）、250ms 防抖 Timer（清空即时、输入防抖）、查询与取消（requestId ＋ `_contentSeq` 丢弃过期响应）、`_subscribeIndexStatus`/`syncContentIndex`/`clearContentIndex`、`retryContentSearch`、列表改走 `_metaMatches`＋`mergeContentHits`、行内摘录呈现（StyledText 高亮＋额外摘录按钮）、索引进度提示、空态三分支 |
| `mock.js` | 四条命令（search/cancel/clear/sync）＋ fixtures 辅助 `_plainText`/`_snippetFor`（摘录与高亮坐标现算，保证自洽）＋ 进度事件模拟（`Api.__emitLater` 两拍）＋ 五个钩子 |
| `tests/smoke/smoke-content-search.mjs`（新增） | contentSearch.js 纯函数 **23 条断言**：sessionKey、合并去重与作用域、区间过滤/排序/合并、**代理对三种切法**、**中文坐标对齐**、HTML 转义不穿透 |
| `tests/smoke/smoke-v13-abatch.mjs` | I 区块新增 30 条：四条命令多态（命中/providerIds 作用域/空查询/未命中词/取消后抛错/各失败态）、纯函数模块存在性、QML 接线 15 项断言 |

### 偏离说明（四处）

1. **高亮视觉**：上游 `<mark>` 带底色 class；本端 StyledText 只有 Qt 内置子集 → 用 `<b>`
   （按裁决②）。语义等价（加粗＝命中），视觉不同。
2. **跳转**：首版额外摘录点击只做 `openSession(row.meta)`，不跳那条消息（裁决③）。
3. **开关入口**：上游两处（空态 primaryAction ＋ MoreHorizontal 勾选项）；本端工具行一个
   开关按钮 ＋ 空态引导按钮，共两处但形态不同（无下拉组件）。
4. **进度提示位置**：上游在列表上方独立 `<p role="status">`；本端放工具行下方一行 Label。

### 验收条目（S25–S30，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码/测试 |
|---|---|---|---|---|
| S25 | 点「搜索消息正文 ●」开启 | 观察提示与索引 | toast 无报错；随后 sync_session_index 被调用（mock 下推两拍进度）；工具行标签变为带 ● 的开启态；设置在下次进页后保持 | SessionsPage `toggleContentSearch`/`syncContentIndex`；mock sync |
| S26 | 已开启，搜索框输入「登录」 | 等待 250ms | 列表出现正文命中的会话（元数据命中的排在前、正文独有的在后备），副行显示「正文：<摘录>（N 条消息命中）」且命中词加粗 | `filtered` 走 mergeContentHits；行内 `_primarySnippet` Label；contentSearch.js 对拍 |
| S27 | 同上但清空搜索框 | 立即观察 | 命中提示与额外摘录消失、列表回到本地过滤结果——**清空即时生效不防抖**（输入才防抖） | onQueryChanged 的 trimmed==="" 分支 |
| S28 | 注入 search 失败（setContentSearchError） | 搜索 | 空态标题换 contentSearchFailed ＋错误原文红字＋「重试」按钮；点重试同时重查与重新同步索引 | `retryContentSearch`；空态第三分支 |
| S29 | 关闭开关 | 观察 | save_settings 成功后才调 clear_session_index（mock 计数 +1）；保存失败时**不清**并弹 contentSearchToggleFailed | `if (saved !== false) page.clearContentIndex()`；冒烟断言 |
| S30 | 任意 | qmllint ＋ 两套冒烟 | SessionsPage 0 Error；`smoke-content-search.mjs` 23/0；`smoke-v13-abatch.mjs` **259 ok / 0 fail / exit 0** | _scratch 两脚本 |

### 验证状态

- qmllint：SessionsPage.qml **0 Error**（警告类别仅既有 `[missing-property]`/`[index]`/
  `[unqualified]`，无新类别）。
- node 冒烟：`smoke-content-search.mjs` **23/0**、`smoke-v13-abatch.mjs` **259 ok / 0 fail**。
- **未验证**：真实窗口渲染（含 StyledText 的 `<b>` 实际视觉效果——PrismQML Label 能否
  吃 StyledText 已由源码确认根元素是 Text，但真机渲染待验）；真实 backend 端到端
  （`sync_session_index` 待 backend 补 reg!；其余三条已注册）。
- **headless 行为**：宿主未注入 emit_event 时 `session-index-status` 事件被丢弃
  （host/mod.rs:149-160 返回 Ok(false)），页面不依赖该事件也能完成查询——已在
  `syncContentIndex` 的 catch 与事件订阅分离的结构上保证。

---

## 跳转方案：从摘录跳到命中消息（V1.3 J 批，方案稿待批）

**状态：方案稿，等指挥官批准后动工。本批不写代码。**

### 一、上游怎么做的（逐字核对，四步）

| 步骤 | 上游出处 | 要点 |
|---|---|---|
| ① 点摘录 → 记下目标 | SessionItem.tsx:420-428 onOpenAt(messageIndex)；SessionManagerPage.tsx:528-533 openReader | setReaderJump({key,messageIndex}) ＋ setReaderKey(key)：「跳哪儿」和「打开哪个会话」是同一动作携带的参数 |
| ② 传进阅读页 | SessionManagerPage.tsx:420-429 readerInitialFind | 有正文命中时带 query＋messageIndex；messageIndex 取 readerJump 的，否则退回 snippets[0].messageIndex |
| ③ 定位到那一条 | SessionReader.tsx:304-322 | **等就绪才跳**：transcriptReady＝!isLoading && !isStreaming && messages.length===transcript.messages.length，且 pendingMessageRef 只做一次；然后 setFindIndex(findMatchPositionForMessage(...)) |
| ④ 视觉反馈 | SessionReader.tsx:323-337 flash ＋ :321-323 effect ＋ :759-772 | scrollToIndex(activeRowIndex,{align:"center"}) ＋ flashKey 设上、**2000ms 后清**；渲染时 active 为真则外层加 ring-2 ring-ring。**不是闪烁动画，是一次性描边 2 秒** |

关键结论：上游靠**虚拟列表**（@tanstack/react-virtual）才能按 index 跳；本端没有虚拟列表，
所以不能照抄 scrollToIndex——这正是本方案要解决的差异点。

### 二、PrismQML ScrollArea 暴露的滚动属性（已查源码，非猜测）

controls/containers/ScrollArea.qml 公开 API：

| 名称 | 类型 | 说明 |
|---|---|---|
| contentY | readonly real（:56） | 只读镜像＝内部 loader.item.contentY，**不能直接赋值** |
| smoothScrollTo(targetY) | function（:69） | 转调 helper；helper.scrollTo 把目标 clamp 到 [originY, originY+contentHeight-height] 并起动画（PopupSmoothScroll.qml:37-42）⇒ **可用且自带边界钳制** |
| scrollToTop() / scrollToBottom() | function（:72-73） | 现成 |
| flickableItem | readonly var（:59-61） | default 型返回内部 flickable ⇒ 可读写它的 contentY |
| contentHeight | readonly real（:57） | 内容总高 |

而 default 实现 ScrollBar/ScrollAreaDefault.qml:28 有 `property alias contentY: flickable.contentY`
（别名可写），但经外层 ScrollArea 暴露的是 readonly 镜像（:56）。故：

**采用方案：detailScrollArea.smoothScrollTo(y)**，y 由 Repeater.itemAt(i) 的 y 坐标算出。
理由：走公开 API、自带钳制与平滑动画，不碰私有 Flickable id。
备选（次优）：经 flickableItem 拿内部 flickable 直接赋 contentY，需自己钳制。

坐标换算依据（已确认的结构事实）：详情区是 Fluent.ScrollArea > ColumnLayout > Repeater(MessageBubble)
（SessionsPage.qml:359 `_messageRepeater.itemAt` 的宿主 Repeater，V1.3 后行号随文件增长漂移），ColumnLayout 是 ScrollArea 的内容项，MessageBubble 根元素是
Rectangle（MessageBubble.qml:13）⇒ itemAt(i).y 即该气泡在内容坐标系里的偏移。
目标 y ＝ itemAt(i).y − height*0.3（留 30% 上边距，近似上游 align:"center" 观感），
再 clamp 到 [0, max(0, contentHeight−height)]。

### 三、流式分批加载导致目标尚未加载 —— 怎么处理

本端详情走 stream_session_messages 分批推 chunk，点击摘录那一刻 page.messages 可能还没长到
目标下标。上游解法是 transcriptReady 门槛（:306-308）＋一次性 pending ref。**本端等价做法**：

    property int _jumpTargetIndex: -1
    property bool _jumpPending: false
    property var _jumpTarget: null

    requestJump(meta, messageIndex):
        记 target/index/pending → 若当前看的不是该会话则先 openSession(meta) → tryJumpNow()

    tryJumpNow():
        pending 为假 → 返回
        detailLoading 为真 → 返回（等下一次就绪回调）
        item = msgRepeater.itemAt(_jumpTargetIndex)；取不到 → 返回（继续等）
        jumpTimer(interval:0).restart()   // 单帧后取 y，布局未完成时 y 可能是 0

触发点四处：`:done` 事件、`:error` 处理、`_streamFallback` 完成处、点击时若已就绪。
成功跳转一次后置 pending=false（照上游「只做一次」）。会话切换或关闭时清 pending。

风险与兜底：Repeater 无 lazy 加载 ⇒ 已收消息都会实例化，itemAt(i) 只要 i < messages.length
就取得到；真正的限制只是「消息还没收到」，上述等待足够。某条消息高度在布局完成前为 0 时，
用 interval:0 的单帧 Timer 延后取值即可，不需二次测量。

### 四、视觉反馈（描边 2 秒）

MessageBubble 根元素已是 Rectangle（:13）→ 加可选属性：

    property bool flashHighlight: false
    border.width: flashHighlight ? 2 : 0
    border.color: flashHighlight ? Fluent.Enums.stateColor.borderStrong : "transparent"

页面侧：_flashIndex ＋ 2000ms Timer 清零（照上游 :324-330 setTimeout 语义）；
delegate 绑 flashHighlight: index === page._flashIndex。不加动画（上游 transition-shadow
只是渐隐，非必需）。

### 五、需要改的文件与估算

| 文件 | 估行数 | 内容 |
|---|---|---|
| SessionsPage.qml | +55~75 | 四个状态（_jumpTarget/_jumpTargetIndex/_jumpPending/_flashIndex）、requestJump/tryJumpNow、三处就绪触发接线、两个 Timer、详情 Repeater 加 id 与 flash 绑定、行内额外摘录按钮改调 requestJump |
| MessageBubble.qml | +6~10 | flashHighlight 属性＋描边绑定 |
| mock.js | +8~12 | 无需新命令；claude s-1 已有 3 条消息够验；可能加 _streamDelay 钩子模拟慢流以测「未加载时等待」分支 |
| README | +25 | 验收条目续号（S31+） |
| tests/smoke/smoke-v13-abatch.mjs | +18~25 | QML 接线断言（requestJump 存在、就绪触发点、pending 一次性、flash 超时清零）；纯函数无新增故不动 contentSearch 冒烟 |

合计约 **100~120 行**，属中小批（远小于 I 批的 380~490）。

### 六、明确不做的部分

- 阅读页内的查找/上一处/下一处导航条与 j/k 键盘导航（上游 findOpen/findQuery/findCurrent 那套）
  ——那是阅读页自身功能，本批只接「从列表摘录跳进来定位一次」。
- 闪烁动画——上游是一次性描边 2 秒，照做。
- 不动 docs/MANUAL_TEST_*（ui-verify 会话正在用）。

### 七、待裁决三项

① 批准按此方案动工？
② 目标位置用「留 30% 上边距」（近似上游 align:center 观感）可以吗，还是要精确居中？
③ 描边用 stateColor.borderStrong 2px、2000ms 后消失——接受吗？

### V1.3 J 批实施记录（2026-12-25，三项裁决获批后动工）

裁决执行：①批准；②**精确居中**＋mapToItem 换算偏移＋冒烟含有偏移用例；③描边 2px/2000ms，
颜色按上游 ring token 映射到强调色。

#### 描边颜色的映射依据（裁决③要求注明）

上游 `ring-2 ring-ring` 的 `--ring` 在 src/index.css:32-33 是 **HSL 24.6 95% 53.1%＝主题橙
#F97316**，注释写明「焦点环 ＝ 主题色（docs/design-system.html）」；暗色版 :63-64 降饱和为
`24 66% 54%`（约 #d8783a），并注明「亮橙描边在深底上太刺眼」。即上游语义＝**强调色**，
不是普通边框色。⇒ 本端取 `Fluent.Enums.accentColor`（仓内既有先例：
auth/LoginDialog.qml:302、mcp/McpPage.qml:479、prompts/PromptsPage.qml:201）。
未用 stateColor.borderStrong（普通边框色，与上游 token 语义不符）。

#### 实现落点

| 文件 | 改动 |
|---|---|
| MessageBubble.qml | 新增 `property bool flashHighlight: false`；`border.width` 在 1↔2 之间切换、`border.color` 在 borderLight↔accentColor 之间切换。**只切边框宽度不加外边距 ⇒ Rectangle 的 size hint 不变、布局尺寸不受影响**（Rectangle 的 border 画在自身边界内；上游用 ring-2 是 box-shadow 同样不参与布局，语义等价） |
| SessionsPage.qml | `_jumpTarget/_jumpTargetIndex/_jumpPending/_flashIndex` 四状态；`_detailScrollArea/_scrollContentRoot/_messageRepeater` 三个页面级别名；`requestJump(meta, messageIndex)`（记目标→必要时 openSession→tryJumpNow）；`tryJumpNow()`（pending 且非流式中且下标已存在才动，成功一次即清 pending）；`_jumpToIndex(index)`（`itemAt` 取值 → **`mapToItem(_scrollContentRoot,0,0).y` 换算偏移** → `ContentSearch.centeredScrollY` → `detailScrollArea.smoothScrollTo`）；两个 Timer（`jumpSettleTimer` interval 0 等布局、`flashClearTimer` interval 2000 清描边）；四处触发接线（`:done`、`_streamFallback` 成功 → tryJumpNow；`:error`、后备失败 → 清 pending）；closeSession 清 pending 与 flash；详情 Repeater 加 `id: messageRepeater`、ColumnLayout 加 `id: detailContentRoot`、ScrollArea 加 `id: detailScrollArea`；行内摘录按钮改调 requestJump |
| contentSearch.js | 新增纯函数 `centeredScrollY(itemY, itemHeight, viewportHeight)` ＝ `itemY + itemHeight/2 − viewportHeight/2`（不自己 clamp——钳制交给 smoothScrollTo 的 helper，PopupSmoothScroll.qml:37-42） |
| mock.js | `setStreamDelay(ms)` 钩子：把全部 chunk/done 事件整体推后，用于复现「点摘录时目标消息还没到」的等待分支 |
| 冒烟 | `tests/smoke/smoke-content-search.mjs` 新增 5 条居中公式断言（**含带偏移用例**：24px 外边距＋60px 标题块，验证偏移被完整计入中心计算）、负目标不 clamp、零值不出 NaN；`smoke-v13-abatch.mjs` 新增 16 条 J 区块断言 |

#### 单帧 Timer 的使用说明（指挥官已认可）

`jumpSettleTimer` interval=0 只为等一帧布局完成——`itemAt(i).y/height` 在布局前可能是 0。
这是时机问题不涉及线程，符合"单帧 Timer 可以"的裁决。

#### 验收条目（S31–S34，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码/测试 |
|---|---|---|---|---|
| S31 | 开启正文搜索并有≥2 条摘录的命中 | 点行下方第 2/3 条摘录按钮 | 打开该会话、定位到对应消息（精确居中，越界被钳制）、该气泡描边 2px 强调色约 2 秒后恢复常态；布局尺寸不因描边变化 | SessionsPage `requestJump`/`_jumpToIndex`；MessageBubble flashHighlight |
| S32 | setStreamDelay(300) 模拟慢流 | 会话尚未加载完时点摘录 | 页面进入等待（不报错、不误跳）；流式 `:done` 到达后自动完成跳转与描边 | `tryJumpNow` 的 detailLoading/下标门槛＋`:done` 触发点 |
| S33 | 跳转待决时点另一会话或关详情 | 观察 | pending 被清、不再跳旧目标（描边也随之清除） | closeSession/openSession 路径；冒烟断言 pending 多处清零 |
| S34 | 任意 | qmllint ＋ 两套冒烟 | SessionsPage/MessageBubble 0 Error（类别仅既有两类）；`smoke-content-search.mjs` **28 ok / 0 fail**（含带偏移的居中用例）；`smoke-v13-abatch.mjs` **276 ok / 0 fail / exit 0** | _scratch 两脚本 |

#### 验证状态

- qmllint：SessionsPage.qml 与 MessageBubble.qml 均 **0 Error**，警告类别仅既有
  `[missing-property]`/`[index]`，无新类别。
- node 冒烟：28/0 ＋ 276/0。
- **未验证**：真实窗口渲染（描边的实际视觉、居中观感、单帧延后是否足够）；真实 backend
  端到端（`sync_session_index` 仍待注册）。
