# 并行会话契约（v0，Phase 1）

本文件是各并行会话之间的唯一接口约定。越界或需要改契约 → 在最终回报里提出，不要自行改本文件。

## 1. 总体架构

```
QML (PrismQML 控件)
   │  import "../../lib/api.js" as Api  →  Api.invoke(command, args) : Promise
   ▼
qml/lib/api.js  ──→  context property `backend`（cxx-qt QObject，由 rust-host 注册）
   │    call(requestId, command, argsJson)
   │    ◄── signal response(requestId, ok, payloadJson)
   │    ◄── signal event(name, payloadJson)
   ▼
rust-host::Bridge  ──→  backend::host::dispatch(command, argsJson)  （Rust 后端，去掉 Tauri 运行时）
```

QML 主线程绝不等待：`call()` 立即返回，结果经 `response` 信号按 `requestId` 匹配。

## 2. Bridge 协议（冻结）

- 上下文属性名：`backend`（由 `App::register_object("backend", Pin<&mut Q>)` 注入）。
- 可调用方法：`call(requestId: string, command: string, argsJson: string)`，无返回值。
- 信号：
  - `response(requestId: string, ok: bool, payloadJson: string)`
  - `event(name: string, payloadJson: string)`
- `command`：与上游 Tauri 命令名完全一致（snake_case），例如 `get_providers`。
- `argsJson`：JSON 对象；键名与上游 React API 层调用 `invoke(cmd, {...})` 的键一致（camelCase 原样传，由 Rust 侧做参数映射）。
- `payloadJson`：
  - 成功：上游命令 `Ok(T)` 序列化后的 JSON。
  - 失败：`{"message":"<错误字符串>"}`，`ok=false`。
- `event`：事件名与上游 `emit`/`emit_to` 事件名一致；payload 原样 JSON。Phase 1 仅支持请求/响应与事件；Tauri `Channel` 回调类命令留到 Phase 2。
- 所有阻塞/网络/磁盘工作必须在工作线程执行，禁止占用 Qt 主线程。

## 3. QML 侧 `qml/lib/api.js`（外壳会话交付，其他人按此调用）

`.pragma library` 风格；导出三个函数：

```js
function invoke(command, args)        // 返回 Promise；成功 resolve(data)，失败 reject(Error(message))
function onEvent(name, handler)       // handler(payload)；返回取消函数
function registerMock(command, handler) // 仅无 backend 上下文时生效；handler(args) 返回数据或抛错
```

- 无 `backend` 上下文（如 `qmllint` 或独立预览）时，`invoke` 走已注册 mock；未注册 mock 则 reject。
- import 方式（页面按自身位置换算相对路径）：
  `import "../../lib/api.js" as Api`（`qml/pages/providers/` 下）或 `import "lib/api.js" as Api`（`qml/` 根）。
- `args` 缺省为 `{}`；参数键名**以上游 `src/lib/api/*.ts` 的 `invoke(cmd, { ... })` 原文为准**（已核对：providers 系列用 `app`，不是 `appType`），例如 `Api.invoke("get_providers", { app: "claude" })`。

## 4. 命令优先级（P0 = 外壳 + Providers 页 + 基础设置）

- Providers：`get_providers`、`get_unreadable_providers`、`get_current_provider`、`get_provider_editor_view`、`add_provider`、`update_provider`、`delete_provider`、`switch_provider`、`update_providers_sort_order`、`add_provider_to_live_config`、`remove_provider_from_live_config`、`import_default_config`、`get_config_status`（`providers.ts` 其余按 inventory 定级）。
- 设置：`get_settings`、`save_settings`、`get_config_dir`、`get_app_config_dir_override`、`get_init_error`、`get_migration_result`、`pick_directory`、`open_external`、`open_app_config_folder`。
- 其余 378 个已注册命令按模块分批（P1 功能页、P2 运维/更新/同步），由后端会话在 `docs/backend/INVENTORY.md` 给出完整清单与依赖。

## 5. 各会话交付物与验收

### S1 后端（`backend/**`、`docs/backend/INVENTORY.md`）
- 交付：`docs/backend/INVENTORY.md`（378 命令逐条：模块、优先级、Tauri 依赖类型）；`backend/src/host/` 的 `AppCtx`/分发骨架；P0 命令去 Tauri 化（或给出精确分批与已完成比例）；不得保留 `#[tauri::command]` 运行依赖在 P0 路径上。
- 第一轮不跑全量 `cargo build`（避免与宿主构建争内存）；只做静态改造 + `cargo check -p` 级别验证需先确认。回报写清“未编译验证”。
- 验收：文件存在、`grep` 证据、P0 命令逐个映射到分发分支；无越界改动。

### S2 宿主（`rust-host/**`）
- 交付：可编译运行的 crate，依赖 `prismqml = "0.11.1"`（crates.io；2026-12-27 前为路径依赖 `<PrismQML 仓库>/rust/prism-host`）；创建 PrismQML App + 主窗口，注册 `backend` Bridge QObject，加载 `../qml/App.qml`；Bridge 提供 `call`/`response`/`event`，并用临时 mock 分发器跑通一次真实窗口冒烟（打印并退出，返回码 0）。
- 构建脚本/说明写入 `rust-host/README.md`（环境变量、命令、产物路径）。
- 验收：实际 build 输出 + 运行输出（窗口出现/冒烟标记）；若 Qt 环境阻塞，报告确切报错与已尝试项。
- 需要 `qml/App.qml` 可先用 `qml/shell/App.qml` 不存在时的最小占位（放 `rust-host/qml/smoke.qml` 或临时根），不要写进 `qml/`。

### S3 数据（`shared/**`、`tools/**`、`docs/data/`）
- 交付：`docs/data/CATALOG.md`（上游 `src/config/*.ts` 逐文件分类：纯静态数据/逻辑/类型）；脚本把纯静态预设与目录导出为 `shared/catalog/*.json`（含 `appSpecs`、provider presets、模型目录等可静态化项），并注明未导出的动态文件及原因；i18n 8 语言完整性与 key 统计。
- 验收：脚本可重复运行（node，无新增依赖）；JSON 可被 `JSON.parse`；统计数字可核对。

### S4 外壳（`qml/App.qml`、`qml/shell/**`、`qml/components/**`、`qml/theme/**`、`qml/lib/**`）
- 交付：自定义根壳 `qml/App.qml`（可被 Rust 宿主 `load_root` 加载）：侧栏（Providers/Usage/Sessions/MCP/Skills/Plugins/Prompts/Settings 及 Apps 分组，参考上游 `Sidebar.tsx` 的导航结构）、页头、内容区 stack/router、主题皮肤切换入口（PrismQML `setSkin`/`Theme`/`Enums`）；`qml/lib/api.js` 按第 3 节实现（含 mock 支持）；通用组件第一批（按钮/输入/卡片/对话框/Toast/确认框/空态）；中文界面，文案通过 i18n 表（可先内置精简表，结构对齐 `shared/locales/zh.json`）。
- 禁止：手写死颜色（用 PrismQML token/Enums）、阻塞操作、修改 `qml/pages/providers/**`。
- 验收：`qmllint` 对 `qml/lib` 与组件可过或仅剩 PrismQML 模块解析类告警（需列出）；文件清单与关键截图/冒烟输出；说明尚未与 Rust 宿主联调。

### S5 Providers 页（`qml/pages/providers/**`）
- 交付：Provider 管理页 QML（mock 驱动、结构对齐上游 `src/components/providers/`）：应用类型切换（至少 claude/codex/gemini 三个 tab，数据结构按上游 `AppId`）、Provider 列表（当前激活标识、切换、排序按钮、编辑、删除确认）、Provider 表单（名称、base URL、API key 等字段按上游 `Provider` 类型/`ProviderMeta`，预设选择先做静态列表占位）、导入默认配置入口；所有数据通过 `Api.invoke`（mock fixtures 放页面目录内并在页面加载时 `registerMock`）。
- 禁止：修改 `qml/lib/api.js`、`qml/shell/**`；硬编码颜色；引入外部库。
- 验收：`qmllint` 输出（列出未解析模块类告警即可）；页面文件结构与上游组件对照表；说明 mock 覆盖的命令与字段。

## 6. 回报格式（所有子会话最终消息必须包含）

1. 结论：完成 / 部分完成 / 阻塞（首行）
2. 改动文件清单（相对项目根路径，全部）
3. 验证：实际执行的命令 + 关键输出（无输出=未验证，明确写“未验证”）
4. 未完成/风险/需要指挥官协调的点
5. 建议下一步（≤5 条）

禁止：只说“已实现/应该可用”而无命令输出；越界修改；读取 `.env*` 或回显凭据；安装依赖；提交 git。
