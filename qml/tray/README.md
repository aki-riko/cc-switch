# Tray 面板 MVP（Phase 4，2026-12-23）

## 文件

```
qml/tray/
├── TrayPanel.qml   # 托盘弹出面板（独立小窗口组件，非 AppShell 子页）
├── mock.js         # 无 backend 时的最小 mock（幂等 ensureRegistered(Api)）
├── qmldir          # module Tray（宿主/预览 import "../tray" as Tray）
└── README.md
```

宿主接线方式（未在本轮实现，留 rust-host/托盘会话）：实例化 `Tray.TrayPanel {}`
于独立 FramelessWindowCore 小窗（宽建议 `panelWidth`=400），或经
`QtObject { property QtObject panel: Tray.TrayPanel {} }` 挂载后接两个信号。

## 上游对照与命令依据（全部核实原文，未猜）

| UI | 上游依据 | 命令与入参 |
|---|---|---|
| 面板数据（各 app 当前 provider 摘要、rows、quota） | `tray-panel/api.ts:157` `state: () => invoke<TrayPanelState>("tray_panel_state")` | `Api.invoke("tray_panel_state")` → `TrayPanelState{problems[],feedback,apps:PanelApp[],lightweight,quitHint}`（api.ts:66-113 字段） |
| 底部「打开主界面」 | `TrayPanel.tsx:1583` FooterButton `onClick={() => action("show_main")}`（texts.openMain） | `Api.invoke("tray_panel_action", { id: "show_main" })` + `signal openMainRequested()` |
| 底部「退出」 | `TrayPanel.tsx:1590` `action("quit")`（texts.quit） | `Api.invoke("tray_panel_action", { id: "quit" })` + `signal quitRequested()` |
| 用量 tab 数据 | `UsageTab.tsx:91` `usageApi.getUsageSummary(startDate, endDate)`；`lib/api/usage.ts:59` `invoke("get_usage_summary", { startDate, endDate, appType, providerName, model })` | `Api.invoke("get_usage_summary", {})` → `UsageSummary{totalRequests,totalCost,totalInputTokens,totalOutputTokens,totalCacheCreationTokens,totalCacheReadTokens,successRate,realTotalTokens,cacheHitRate}`（types/usage.ts；空参=全量窗口） |

**MVP 取舍**（相对上游 2480 行的完整 TrayPanel）：
- 面板体只渲染 `apps[].name/current` + `rows[].text/checked`（禁用态 Toggle 示意）+
  `quota.lines[].text`（warn 行着色用 `Enums.statusLevel.getColor("warning")`）。
  搜索框、provider 切换（`tray_panel_action` 的 `prov:` id）、配置子卡
  （tray_panel_placement/layout/glass、PanelTexts 随方位下发）留后续批次。
- UsageTab 等价页为 summary 四数字卡片（请求数/费用/Tokens/成功率）；
  趋势图、范围选择器、按应用聚合留后续。
- `tray_panel_state` 在真实 backend 的注册状态未核实（backend grep 命中的是
  upstream 复制的 tray.rs/lightweight.rs，host/mod.rs 是否 reg! 待确认）——未注册时
  页面走错误 Toast + 空态重试，不崩。
- 词典无 tray 专用文案条目（zh_CN.json grep 仅 settings.general.tray* 三条）；
  面板自产文案（「配置」「用量」「打开主界面」「退出」等）为外壳自有内置中文。

## mock 覆盖（仅无 backend 上下文生效）

- `tray_panel_state`：1 个 app（claude，current=Kimi，2 条 provider 行，1 条 quota line）。
- `tray_panel_action`：show_main/quit 返回 null，未知 id 抛错。
- `get_usage_summary`：9 字段 UsageSummary fixture。
- node 等价冒烟已过（临时脚本）：三命令调用形状、取值路径、bogus id 抛错全部验证。

## 已修缺陷（2026-12-23，宿主 --tray-smoke 暴露）

| 症状 | 根因 | 修法 |
|---|---|---|
| `Cannot create delegate` + `Required property rowIndex/quotaIndex was not initialized`（两组 Repeater，列表与配额行渲染为空） | delegate 声明的 required 名 `rowIndex`/`quotaIndex` 不是 Repeater 注入的名字——Qt 只注入 `index`/`modelData`，故这两个属性永远未初始化，delegate 创建失败 | TrayPanel.qml:212/238 改为项目惯例 `required property int index`（同文件 ListView delegate :163 一直是对的），取值随之改为 `app.rows[index]` / `app.quota.lines[index]`；布局、可见性、行为一字未改 |

教训：Repeater/ListView 的 delegate 里声明 required 属性时**必须用注入名 `index`/`modelData`**，自造名字不会报错只会静默不渲染。mock 之前没暴露此问题，因为 mock 只验证 JS 侧数据形状、不实例化 QML delegate。

## 信号契约

```qml
Tray.TrayPanel {
    onOpenMainRequested: { /* 宿主：显示主窗口 */ }
    onQuitRequested:     { /* 宿主：退出 */ }
}
```

信号与 `tray_panel_action` 双路并存：action 保持上游链路（真实 backend 若注册了
该命令则双保险），signal 供尚未接线 action 的宿主直接使用。

## 验证状态

- qmllint（qml/tray）：**0 Error / 19 Warning**（missing-property×12 + unqualified×7，
  全部为既有盲区类：Enums token 成员 card/thin/primary/secondary/label.type/
  statusLevel、delegate 内 `app`/`row` 弱类型访问）。
- **真实窗口渲染未验证**（本会话无 cargo/宿主；独立小窗装配留宿主接线）。

---
## 托盘面板人工验收步骤（T1–T5）

| # | 前置条件 | 操作 | 预期结果 | 命令（TrayPanel.qml:行） |
|---|---|---|---|---|
| T1 | 托盘图标存在 | 点开托盘面板 | 面板加载状态快照与用量摘要 | `tray_panel_state` :56、`get_usage_summary {}` :67 |
| T2 | 面板打开 | 查看用量数字 | 显示汇总（失败时显示回退值而非崩溃） | :67 catch → Toast |
| T3 | — | 点「打开主窗口」类动作 | 发 action 并发 openMainRequested 信号给宿主 | `tray_panel_action {id:"show_main"}` :78 |
| T4 | — | 点「退出」 | 发 action + quitRequested，应用退出 | `tray_panel_action {id:"quit"}` :86 |
| T5 | backend 未就绪 | 打开面板 | Toast 显示后端错误，面板不崩 | :56-62/:67-73 catch |

#### 资源
随包：`TrayPanel.qml` / `mock.js` / `qmldir`（宿主经 rust-host bridge.rs:53 双信号转发接入）。

---

## B4 事件订阅：tray-refresh-requested（2026-12-24）

backend 的 `update_tray_menu` 在 headless 下改为发 B4 事件 `tray-refresh-requested`
（payload 无或 `{}`，恒返 true）。面板侧订阅并重新拉 `tray_panel_state`。

### 「面板收得到」的依据（读 rust-host 源码核实，未猜）

1. `rust-host/src/main.rs:792-793`：`install_event_emitter(backend)` 之后才
   `app.register_object("backend", backend)`，且早于任何 `load_root`；
2. **面板小窗与主窗是同一个 QML 引擎**里的另一次 `load_root`——
   `rust-host/src/tray.rs:200` `with_app(|app| app.load_root(&path))`，不是新引擎，
   故上下文属性 `backend` 对面板同样可见；
3. 既有证据：面板壳 `rust-host/qml/tray_panel_shell.qml:41-47` 的 trayBridge 正用
   `typeof backend !== "undefined"` 探测并调 `backend.trayRequest(...)`，且该路径
   经 --tray-smoke 验证过。

⇒ 结论：**能收到**，按 App.qml apiBridge 同款接线实现。

### 实现（qml/tray/TrayPanel.qml）

- 新增具名 `property QtObject eventBridge`（内含 `Connections conn`，
  target = backend、`ignoreUnknownSignals: true`，`onEvent(name, payloadJson)` →
  `Api._dispatchEvent`）——QtObject 无 default property，必须具名声明（App.qml
  apiBridge 同款教训）。
- 订阅建于**既有** `Component.onCompleted`（在 `Mock.ensureRegistered` 与首次
  `load()` 之后，首屏不依赖订阅就绪）；退订建于新增的 `Component.onDestruction`
  （调 `_offTrayRefresh()` 后置 null）。
- handler 内只做 `control.load()`——事件不带 payload，权威状态一律重取；`load()`
  自带 loading 态与失败 toast，无需额外处理。
- **未改 Rust**（符合指令）。

### mock

`qml/tray/mock.js` 增手动触发入口 `emitTrayRefresh(payload)` / `onTrayRefresh(h)` /
计数 `_panelStateLoads`（`tray_panel_state` 每次返回自增）与 `__test_resetPanelLoadCount`；
`pages/settings/mock.js` 的 `update_tray_menu` 改为镜像 headless 新语义
（记 `_lastTrayMenuRequestedAt`、恒返 true）。

### 验证

- qmllint TrayPanel.qml：0 Error，类别仍只有 index/missing-property/unqualified，
  无新类别；全量 QML 0 Error。
- node 冒烟 **19 项断言全过**：事件前不拉取；`{}` 与空 payload 两种形态都送达并触发
  重拉；退订后不再触发；多订阅者并存互不影响；单 handler 抛错被 api.js 隔离不冒泡；
  `update_tray_menu` 两次均返 true；**端到端串联**（命令→事件→面板重拉计 1）；
  tray 3 条 + settings 12 条 mock 注册回归。
- **真实窗口未验证**（无 cargo/宿主）：事件实际投递依赖 backend 侧 update_tray_menu
  改版落地；本轮只保证 QML 侧订阅形状正确。
