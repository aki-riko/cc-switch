# qml/ — CC Switch (PrismQML) 外壳与通用层

本目录归属「QML 外壳与通用层」会话（CONTRACT §5-S4）。`qml/pages/**` 归 Providers 会话。

## 结构

```
qml/
├── App.qml                 # Rust 宿主 load_root 的应用根（QtObject，对照 AppRootProbe 形态）
│                           #   - 内嵌 shell/AppShellWindow（FramelessWindowCore 包装的无边框主窗口）
│                           #   - _ApiBridge：Connections 把 backend.response/event 分发进 lib/api.js
├── lib/api.js              # Bridge 桥接客户端（.pragma library），契约见下
├── theme/                  # 模块名 Theme（qmldir singleton Constants / I18n）
│   ├── Constants.qml       # 尺寸/间距令牌：全部转发 PrismQML Enums token + 上游 52px 页头等换算
│   └── I18n.qml            # 文案入口：真实读取 shared/locales/prismqml/<lang>.json + {{var}} 插值 + 内置兜底
├── components/             # 模块名 Components；PrismQML 控件薄封装（文件头有属性/信号契约）
│   ├── AppButton.qml       # Fluent.Button 封装：primary 布尔 → style_primary
│   ├── AppTextField.qml    # Fluent.LineEdit 封装：label/placeholder/password/readOnly + accepted/editingFinished
│   ├── AppCard.qml         # Fluent.Card 封装：title 非空自动 type_header
│   ├── ConfirmDialog.qml   # Fluent.ConfirmDialog 封装：默认取消文案；confirmed/dismissed 信号
│   ├── Toast.qml           # NotificationManager.toast.* 封装：show(title, message, severity)
│   ├── EmptyState.qml      # Fluent.EmptyDataState 封装：title/icon + default 内容槽（操作区 Row）
│   └── LoadingIndicator.qml# Fluent.ProgressRing(indeterminate) + 「加载中...」
└── shell/
    ├── AppShell.qml        # 主壳：NavigationView 侧栏 + AppPageHeader + StackedWidget 路由
    ├── AppShellWindow.qml  # FramelessWindowCore 包装 AppShell 的 QtObject（供 App.qml/预览用）
    ├── AppPageHeader.qml   # 页头（对照上游 AppPageHeader.tsx：高 52、左图标+标题+灰字副标题、右操作）
    └── PlaceholderPage.qml # 未迁移页面占位（icon/title/hint，经 StackedWidget pageProperties 注入）
```

import 方式：QML 文件统一 `import PrismQML as Fluent`；theme 用目录 import
（`import "../theme" as Theme` 等），组件用 `import "../components" as Components`
或按相对路径直接实例化文件。**不依赖** `import Components` 模块名解析（qmllint
对目录 import 的类型解析已验证可过，模块名解析同样注册在 qmldir，但运行时以宿主
addImportPath(qml/) 为准——未做真实窗口验证）。

## api.js 契约（CONTRACT §3）

```js
Api.invoke(command, args?)   // Promise：成功 resolve(payloadJson)，失败 reject(Error(message))
Api.onEvent(name, handler)   // 返回取消函数
Api.registerMock(command, handler) // 仅无 backend 上下文时生效；handler(args) 同步返回或抛错
```

- 传输：`backend.call(requestId, command, JSON.stringify(args))`，requestId 自增字符串
  `"r1","r2",…`；应答经 `response(requestId, ok, payloadJson)` 配对（App.qml 的
  Connections → `Api._dispatchResponse`）。事件经 `event(name, payloadJson)`。
- **backend 探测**：QML JS（V4 引擎）里上下文属性是根作用域全局属性，未注册时裸引用
  `backend` 抛 ReferenceError，所以一律用 `typeof backend !== "undefined"`。该行为
  对 Qt6 QML 引擎成立，但**未经本项目真实窗口实测**；宿主联调若异常改 api.js `_hasBackend`。
- 无 backend 且命令未注册 mock → reject（并打一次 console.log 提示）。
- 解析失败：payload JSON.parse 抛错时错误消息带 command 名。
- 注意：`.pragma library` js 里不能声明 QML 对象，故信号接线放在 App.qml
  （`apiBridge.apiBridge` 下的 Connections），库只提供 `_dispatchResponse/_dispatchEvent`。

## 导航映射（对照上游）

上游：`src/lib/navigation.ts`（View = AppPage | GlobalPage | settings）、
`shell/Sidebar.tsx`（apps 分组 → globals → 底部 apps/settings）、
`shell/AppPageHeader.tsx`（高 52）。

| 本壳 key | 上游对应 | 侧栏位置 | 图标（PrismQML Icons 注册名） | 内容 |
|---|---|---|---|---|
| `app:claude` / `app:codex` / `app:gemini` | AppPage "providers"（每应用一行） | 「应用」分组（NavigationTree parent 约定） | AppGeneric | `qml/pages/providers/ProvidersPage.qml`（并行会话交付；文件名如不同由指挥官协调） |
| `mcp` | GlobalPage mcp | 全局区第 1 | Server | 占位 |
| `skills` | GlobalPage skills | 第 2 | Code | 占位 |
| `plugins` | GlobalPage plugins | 第 3 | AppsAddIn | 占位 |
| `prompts` | GlobalPage prompts | 第 4 | Book | 占位 |
| `sessions` | GlobalPage sessions | 第 5 | History | 占位 |
| `auth` | GlobalPage auth | 第 6 | Shield | 占位 |
| `usage` | GlobalPage usage | 第 7 | DataUsage | 占位 |
| `apps` | View "apps" | 底部固定 | Apps | 占位 |
| `settings` | View "settings" | 底部固定 | Settings | 占位 |

- 折叠/展开：NavigationView `pane_left` 语义在外框裁剪模式下由 `isExpanded` 直控；
  本壳用 `pane_unspecified + isExpanded: true`，面板自带菜单按钮 toggle()，外框宽度
  跟随 `nav.isExpanded` 做 medium 动画（照抄 NavigationPanelShowcase 的壳模式）。
- 选中态：面板自身不改选中（单向绑定约定）——`onItemClicked/onBottomItemClicked`
  回灌 `stack.currentIndex` 与 `currentKey`。
- 页头 variant：应用页 title=应用名、subtitle=「供应商」（对齐上游 variant="app"）；
  全局页 title=页面名。右侧 actions 槽为 default property，页面接入时填充。
- 头部模式切换（上游 nav.mode route/stack）：**未实现**，P3 随设置页补。
- 皮肤/明暗切换入口：**已落地**（第二轮），见下文「皮肤/明暗切换入口」节与
  `shell/AppearanceSection.qml`；只读查询仍可用 `Enums.skin`/`Enums.isDark` 与
  `App.currentSkin()`，无需新主题系统。

## qmllint 验证（2026-12-23 第二轮复跑）

命令（全量一次跑，等价于逐文件）：

```
<Qt 目录>/bin/qmllint.exe -I <PrismQML 仓库>/prismqml -I qml \
  App.qml shell/*.qml components/*.qml theme/*.qml
```

结果：**15 个 QML 文件 0 Error / 58 Warning**。逐条分类后全部为 lint 静态分析盲区或
已声明的设计取舍，无真实语法/语义错误：

1. `missing-property`（32 条）——两类：①PrismQML singleton `Enums` 内部 QtObject
   token 成员（duration/spacing/textColor/iconSize/border/settingCard 及
   NotificationManager.toast.* 等，约 27 条），最小对照用例
   `property int d: Fluent.Enums.duration.medium` 同样报，运行时正常（源码可查证：
   Enums.qml→Metrics/Theme/NotificationManager 各定义处）；②上下文属性/弱类型
   `QtObject` 声明成员（backend、ConfigManager、shellHost.activate/window、
   window.raise/requestActivate、Toast 的 Qt.application.windows，约 5 条）——
   lint 无宿主上下文属性表且 `property QtObject x` 只暴露 QObject 基类型成员。
2. `unqualified`（13 条）——`typeof backend`、`target:`、`ConfigManager` 的裸引用；
   运行时由宿主 register_object / Registry.cpp:49 注入。
3. `unresolved-type`（8 条）——`Theme.Constants.spacing` 这类跨 singleton 属性链的
   类型推断为空；运行时无碍。
4. `unresolved-alias`（4 条，theme/Constants.qml）——`property alias duration:
   Fluent.Enums.duration` 指向 QtObject 动态属性，lint 不解析别名目标类型。
5. `Quick.layout-positioning`（1 条）——曾按建议改为 `Layout.preferredWidth` 后告警
   仍指向同一行（NavigationPanelShowcase 原样写法在 RowLayout 内同样触发）；两种
   写法各试一次均报，判定为 lint 对 RowLayout+Rectangle 外框的固有误报，保持
   showcase 同构写法不再折腾。

第二轮真实修复的问题：AppCard title/cardType 属性遮蔽、EmptyState 未声明的
title/icon 属性、ConfirmDialog dismissed 信号缺失、AppShell pageSources 重复声明、
侧栏 pane_unspecified 展开态、AppearanceSection model 数组内 JS 块语法错、
AppShellWindow/AppPageHeader 无用 import、Toast parentItem 默认取窗口 contentItem。

api.js 不进 qmllint（JS 库无类型检查面；node 侧等价逻辑另测，见 i18n 节）。

## 未验证清单（诚实标注）

- **全部未做真实窗口渲染验证**：未跑 cargo 构建（宿主会话独占），未起真实窗口；
  FramelessWindowCore 作主窗口基类（选型依据 PrismQML AGENTS.md：常规应用窗口用
  WindowsCore，FramelessWindowCore 是轻量启动窗——这里因需要自定义内容区选了后者，
  是否需要换 WindowsCore 由指挥官/宿主会话定夺）。
- ProvidersPage.qml 路径已由并行会话核实存在（`qml/pages/providers/ProvidersPage.qml`）；
  若其改名需同步改 `AppShell.pageSourceFor()`。
- api.js 的 typeof 探测、Connections 接线未经真实 backend 冒烟。
- Theme.I18n 已接真实 locale：运行时同步 XHR 读 `shared/locales/prismqml/zh_CN.json`
  （data 会话产物，5165 key），失败回退内置精简表；`fmt(key, vars)` 做 `{{var}}`
  插值。**未做真实窗口验证**（XHR 机制照抄 PrismQML Translator 已验证路径）。

## 第三轮修复（2026-12-23，宿主真实 load_root 失败）

宿主 `load_root(qml/App.qml)` 失败的根因在本会话交付的 Constants.qml（级联击穿整棵
组件树），RCA 与最小探针见共享笔记 `app-qml-load-failure-rca.md`：

- **致命形态**：`pragma Singleton` 文件内 `readonly property alias X: Fluent.Enums.Y`
  ——引擎解析 alias 时找不到 id "Fluent"（`Invalid alias reference`）。
- **修法**：`theme/Constants.qml` 四条 alias（spacing/radius/typography/duration）
  → `readonly property var`，对外属性名不变、调用方零改动。全量扫描其余单例：
  `I18n.qml` 引用全为限定访问（无跨模块 alias），安全；`components/qmldir`、
  `theme/qmldir` 为注册表非单例实现，不涉及。
- **次要修复**：`App.qml` apiBridge 内嵌裸 `Connections {}` 改为显式具名属性
  `property Connections apiConn: Connections { ... }`（QtObject 无 default property；
  target/信号语义不变）。
- **复验**：原 qmllint 命令 **0 Error / 45 Warning**（此前 58：修掉 unresolved-alias×4、
  missing-property×7、unresolved-type×2、layout-positioning×1——全部随 alias→var 与
  QtObject 写法自然消失）；剩余 45 条仍为 token 成员/上下文属性盲区类。
  **真实 load_root 复验由宿主会话执行**（本会话未跑 cargo）。

## i18n（2026-12-23 第二轮接线）

- **数据来源**：`shared/locales/prismqml/<code>.json`（8 语言，扁平点路径 key；
  zh→zh_CN、zh-TW→zh_TW 已按 PrismQML Translator 命名改名）。
- **装载方式**：`Theme.I18n` 单例内同步 XHR（与 `PrismQML/Translator.qml`
  `_loadTranslation()` 完全同机制：`Qt.resolvedUrl` 相对路径 + 同步 GET + JSON.parse +
  缓存）。加载在 `Component.onCompleted` 执行、`nav/common/header` section 视图绑定
  只读 `_dict/_loadAttempted`（装载完成后自动重算）——首版把 `_ensureLoaded()` 放进
  `tr()` 由绑定调用造成写属性触发 Binding loop，宿主实测后已挪出；求值路径零写入。
  失败回退内置 `_fallback` 表再缺省返回 key。
  不复用 PrismQML Translator 取词的原因：它的词典目录是其模块内 `i18n/`
  （`<PrismQML 仓库>` 只读，无法注入我们的词典），且其 `tr()` 无 `{{var}}` 插值。
- **fmt(key, vars)**：对取回的字符串做 `split("{{name}}").join(value)` 替换，覆盖
  词典中 875 个含插值 key 的使用场景。node 侧已对真实 zh_CN.json 等价验证
  （取词、插值、缺失回退全部通过）。
- **切语言**：`Theme.I18n.setLanguage("en")` 等（文件名即 code）；当前 UI 无切换入口，
  P3 设置页补。
- **宿主配合项**：要求运行时保持仓库内相对布局（`load_root` 以文件路径加载本单例即
  满足）。若未来把 qml/ 拷到别处部署，需宿主提供 LocaleService 传 locale 目录路径
  ——接口未实现，改动点在 `theme/I18n.qml::_ensureLoaded` 的 URL 拼装一行。
- 上游词典没有「迁移中」类占位条目，`Theme.I18n.pages.*Placeholder` 为外壳自有文案，
  保持内置中文（不进词典）。

## 皮肤/明暗切换入口（2026-12-23 第二轮落地）

- **真实入口已交付**：`shell/AppearanceSection.qml`（SettingsCard combobox ×2），
  经 `AppShell` 在选中「设置」时以 Loader 挂进内容区（P3 设置页整体迁移时移交该页）。
- **API 依据（按源码核实）**：
  - `cpp/src/Registry.cpp:49` 将 `ThemeManager`/`ConfigManager` 注册为上下文属性；
    `examples/pages/SettingsPage.qml:84-224` 官方用法 = `ConfigManager.theme/
    themeOptions/skin/skinOptions/setTheme/setSkin`，本实现从之（带持久化语义）。
  - `ThemeManager.setThemeFromQml/setSkinFromQml`（public slots，
    `cpp/include/prism/ThemeManager.h`）也存在，作备选路径。
  - 明暗取值 light/dark/auto（`cpp/src/Theme.cpp themeFromString`）；皮肤取值
    fluent/neobrutalism/vintage_ticket/neumorphism（`skinToString`）。
  - 皮肤名称文案走 PrismQML Translator 既有 key（skin_fluent_design 等，官方
    SettingsPage 同款）；明暗卡片文案用我们词典的 settings.theme* key。
- **未验证**：ConfigManager 上下文属性在本项目 rust-host 中是否同样注入（PrismQML
  Registry 注入是库行为，预期可用；以宿主冒烟为准）。无 ConfigManager 时下拉为空列表、
  选择静默无操作，不会崩。

## mock 预览入口（纯 QML，未验证渲染）

独立预览可在宿主外手动创建（qmllint 之外无运行手段，此入口本身**未实际运行过**）：

```qml
// preview_main.qml（放 qml/ 下，用 qml.exe 或任意 QML 加载器加载）
import QtQuick
import PrismQML as Fluent
import "lib/api.js" as Api

Fluent.NavigationWindowCore { /* 或 FramelessWindowCore */ }
Component { id: _preview }
Item {
    Component.onCompleted: {
        Api.registerMock("get_providers", function () { return [] })
    }
}
```

更实际的预览路径：宿主会话的 rust-host 冒烟入口把根指到 `qml/App.qml`
（load_root），mock 分发器注册 get_providers 等 P0 命令即可看到真实界面。
---

## Phase 3B：MCP 页挂载（2026-12-23）

- `qml/pages/mcp/**`（McpPage/McpFormDialog/mock.js/qmldir/README.md）由外壳会话
  交付：`AppShell.qml` 在 `currentKey === "mcp"` 时 Loader 实例化
  `PagesMCP.McpPage`（与 settings 同款模式）；StackedWidget 的 mcp 槽位仍生成但
  visible=false。prompts/usage 路由未挂（后续统一）。
- 命令/字段映射、mock 覆盖、错误态与未接能力清单见 `qml/pages/mcp/README.md`。
- qmllint 全量复验结果以该轮回报为准（0 Error 目标）。

---

## Phase 3C：Skills 页挂载（2026-12-23）

- `qml/pages/skills/**`（SkillsPage/mock.js/qmldir/README.md）由外壳会话交付：
  `AppShell.qml` 在 `currentKey === "skills"` 时 Loader 实例化 `PagesSkills.SkillsPage`；
  stack.visible 已排除该键。settings/mcp/prompts/usage 路由与 providers 槽位逐字未动。
- 命令/字段映射、mock 覆盖与未接能力清单见 `qml/pages/skills/README.md`。

---

## 路由统一收尾（2026-12-23）

`AppShell.qml` 现挂真实页路由（全部同款 `Loader{sourceComponent}` + 模块 import）：
settings、mcp、prompts、usage（文件 URL 已改回 `import "../pages/usage" as PagesUsage`
模块形态）、skills、plugins、sessions；providers 仍走 StackedWidget pageSources。
占位仅剩 auth/apps 及 app:* 未覆盖应用。`stack.visible` 排除以上全部真实键。

---

## Apps 页挂载（2026-12-23）

`AppShell.qml`：`import "../pages/apps" as PagesApps`；apps 路由 Loader 挂
`PagesApps.AppsPage {}`，`stack.visible` 排除键追加 "apps"。
**appRequested 接线**：卡片点击 `appRequested(appId)` → `control.selectKey("app:"+appId)`
——即切到侧栏「应用」分组对应行（栈槽位ProvidersPage，其 `currentApp` 由该页
自带 AppTabBar 管理，外壳不注入）。未改 providers 页任何文件。
占位仅剩 auth。全量 qmllint 0 Error / 256 Warning（新增 21 条全部来自新挂的
AppsPage.qml 自身与 1 条 AppShell unqualified 弱类型，见回报）。

---

## Auth 页挂载与路由表定稿（2026-12-23）

`AppShell.qml`：`import "../pages/auth" as PagesAuth`；auth 路由 Loader 挂
`PagesAuth.AuthPage {}`。至此**全部侧栏可点项均对应真实页，PlaceholderPage 不再
被任何路由引用**（文件保留供未来新增页使用）；stack.visible 收敛为单一条件
`currentKey.indexOf("app:") !== 0`——非 app:* 键全部走独立 Loader，app:* 键走
StackedWidget 槽位（ProvidersPage）。

### 当前路由表（key → 实现）

| key | 实现 | 挂载方式 |
|---|---|---|
| `app:claude/codex/gemini` | ProvidersPage（stack 槽位） | StackedWidget pageSources |
| mcp / prompts / skills / plugins / sessions / usage / apps / auth / settings | McpPage/PromptsPage/SkillsPage/PluginsPage/SessionsPage/UsagePage/AppsPage/AuthPage/SettingsPage | 各自 Loader + 模块 import |

qmllint 全量 0 Error / 278 Warning（+22 为新挂的 pages/auth/AuthPage.qml 自身，
与其 README 报告的 0E/22W 一致）。

---

## GUI 路由冒烟入口（2026-12-23，宿主 --route-smoke 稳定契约）

`App.qml` 根（objectName `ccSwitchAppRoot`）新增两个元对象可调用函数：

```js
function navigatePage(key)   // 切页，走侧栏同等路径（selectKey）
function currentPageKey()    // 回读当前 key（宿主断言用）
```

- **实现链**：`App.qml → shellHost.shellItem（AppShellWindow 新增的只读 alias，
  直指 AppShell 实例）→ selectKey(key)`。selectKey 是侧栏点击调用的同一函数
  （写 currentKey + stack.currentIndex），因此各 Loader 的 sourceComponent 条件、
  stack.visible、页头标题全部经既有绑定实时更新；用户点击行为零改变。
- **合法 key**（与侧栏可点集合完全一致）：`mcp` / `prompts` / `usage` / `skills` /
  `plugins` / `sessions` / `apps` / `auth` / `settings` / `app:claude` /
  `app:codex` / `app:gemini`。
- **非法 key**：不抛错——selectKey 的 indexForKey 兜底落第一个 app 槽位
  （与用户误点同语义）；宿主应经 `currentPageKey()` 回读断言而非信任入参。
- 宿主调用形态：`load_root` 得根句柄后 `invoke_string("navigatePage", key)` +
  `property_string("currentPageKey")` 不可行时改经根元对象函数（rootqml.rs
  invoke_string 已支持）；无需 find_child_by_name。
- qmllint 全量：0 Error / 280 Warning（+2：App.qml `shellItem` 经
  `property QtObject` 弱类型的成员告警 ×2，与既有 activate/window 同类盲区）。

---

## route-smoke 告警修复与已知库层告警（2026-12-23）

route-smoke 真实运行抓到的 QML 级告警，按归属修复如下（根因→修法对照见当轮回报）：

| 告警 | 位置 | 修法 |
|---|---|---|
| `TypeError: Cannot read property 'length' of undefined` | components/Toast.qml:15-18 | parentItem 默认值改为 `_defaultParentItem()` 逐级判空（windows 空数组/末窗无 contentItem 均安全回退 null），正常路径行为不变 |
| `Unable to assign [undefined] to QString` | pages/skills/SkillsPage.qml（原 184/285 行） | `Theme.I18n.common.refresh/view` 绑定加 `|| ""`；ConfirmDialog.confirmText 同防 |
| `Detected anchors on an item managed by a layout` | pages/skills/SkillsPage.qml delegate MouseArea | MouseArea 移出 ColumnLayout、铺满整个 delegate Rectangle（Card.qml z-below-content 同款模式），整行命中行为不变 |

**AppShell Loader 孵化竞争分析（未硬改）**：`Loader: Cannot create delegate` /
`Object or context destroyed during incubation` 出现在首切 mcp 与 SettingsPage 之间
的一次性切换。排查结论：各页 Loader 的 sourceComponent 条件互斥且 Component 均为
静态内联（非每键重建）；页面自身（McpPage/SettingsPage）内含嵌套 Loader/ListView
delegate，首帧孵化期内 currentKey 连续变化时旧 Component 实例被销毁是其固有竞态。
最小修复候选是给九个页 Loader 统一加 `asynchronous: false` 已是现状、或改单 Loader+
active 守卫；两者都改变现网行为面较大，本轮按「不确定不硬改」原则记录，留宿主复跑
确认是否仍现（若每次首切必现再修）。

**已知 PrismQML 库层告警（不改 <PrismQML 仓库>）**：`ComboBoxCore.qml:145/:177` 在
SkillsPage/AppsPage 等使用 ComboBox/SettingsCard combobox 时出现——属库内部实现
告警，上游库文件只读，保持原样。

qmllint 全量（含全部 pages）：**0 Error / 269 Warning**。

---

## Phase 4 小修（2026-12-23）

- **MCP「从应用导入」入口**：McpPage 工具行新增「导入」按钮 →
  `Api.invoke("import_mcp_from_apps", {})`（后端 `ImportMcpFromAppsArgs.ids` 为
  `Option<Vec<String>>`，缺省即全部，与上游 `UnifiedMcpPanel.handleImport()` 无勾选
  路径同语义；返回 `Result<usize>` = 导入条数）。成功后刷新列表并按
  `mcp.unifiedPanel.importSuccess`（{{count}} 插值）提示；reject 时错误 Toast +
  仍刷新（后端 best-effort，部分应用可能已入库）。`scan_unmanaged_mcp_servers`
  未在后端注册（grep host/mod.rs 无果），故不做发现对话框，只做直接导入。
- **SkillsPage 头注释更正**：open_skill_dir 已注册（backend/src/host/mod.rs:349
  reg_sync!），删去「未注册」表述。
- mock.js 的 import_mcp_from_apps 既有实现已覆盖 `{}` 入参形状（返回全量计数占位），
  本轮零改动。

---

## Tray 面板 MVP（2026-12-23，Phase 4）

`qml/tray/**`（TrayPanel/mock.js/qmldir module Tray/README.md）由外壳会话交付：
独立小窗口组件（非 AppShell 子页），`tray_panel_state` / `tray_panel_action
{id:show_main|quit}` / `get_usage_summary{}` 三命令照抄上游 tray-panel/api.ts 与
UsageTab 原文；`openMainRequested()/quitRequested()` 信号供宿主托盘接线。
命令依据、MVP 取舍与 mock 覆盖详见 `qml/tray/README.md`。AppShell/rust-host
零改动；qmllint 对 qml/tray 0 Error / 19 Warning（盲区类）。

---

## Plugins 发现视图（2026-12-23，Phase 5）

`qml/pages/plugins/**` 补「发现」入口：PluginsPage 增加 `view` 状态（installed/discover
同页切换，无新路由）、`loadCatalog()`（`list_plugin_catalog { app }`，目录含已安装条目，
可新装集合按 upstream `availableFromCatalog` + `installedIdOf` 语义算出）、安装按钮
（`install_plugin { app, id }`，成功 Toast 走 toast.installed + restartNote /
installedNeedsConfig 分支）与目录错误/加载/空态。mock 增两命令共 7 个（node 冒烟过）。
对照表与已知偏差见 `qml/pages/plugins/README.md`。

---

## MCP 未纳管发现（2026-12-23，Phase 6）

`qml/pages/mcp/**` 接入 `scan_unmanaged_mcp_servers`（无参；返回
`{servers:[{id,apps[]}], failedApps[]}`，camelCase 由 backend serde rename 决定）：
列表加载后自动扫、横幅提示可忽略/重扫、「查看并导入」勾选框走
`import_mcp_from_apps { ids }`。新增 `McpDiscoveryDialog.qml`（已注册进 qmldir）。
对照表与偏差见 `qml/pages/mcp/README.md`。mock 增至 8 命令（node 冒烟过）。

---

## Skills 安装入口（2026-12-23，Phase 7）

`qml/pages/skills/**` 接入 `install_skill_unified { skill, currentApp }`（契约读自
backend host/args.rs:286-292 与 services/skill.rs:89-113）。**阻塞点**：DiscoverableSkill
的来源命令 `discover_available_skills` 在 backend host/mod.rs 未注册（commands/skill.rs:158
有实现），故新增 `SkillInstallDialog.qml` 以表单方式收集七个字段；待 backend 补注册后
可换回发现列表驱动（对话框已支持预填）。mock 增至 6 命令、node 冒烟过。
详见 `qml/pages/skills/README.md`「安装入口」节。

---

## Settings 日志配置接入（2026-12-23）

`qml/pages/settings/**` 接入 `get_log_config` / `set_log_config { config }`
（LogConfig = `{enabled: bool, level: "error"|"warn"|"info"|"debug"|"trace"}`，
backend proxy/types.rs:317-336）：新增「高级 · 应用诊断日志」分组（开关 + 级别下拉，
改即存 + 失败回滚，对齐上游 LogConfigPanel）。同轮盘点其余 14 条新批命令的接入建议
见 `qml/pages/settings/README.md`。mock 4 命令、node 冒烟过。


## B4 事件消费 · 外壳侧核对与接入（2026-12-24）

### 上游核对结论（只读，src/App.tsx + lib/api/providers.ts）

`provider-switched` **存在外壳级监听**：`App.tsx:554-620` useEffect 内
`providersApi.onSwitched(...)`（providers.ts:225-232 `listen("provider-switched")`），
消费全部是 react-query invalidateQueries——`["providers", appType]` 前缀失效、
additive live state 刷新、claude/agy/grokbuild 登录缓存失效、codex_oauth quota
失败项重查。同段还有 `official-account-cards-updated` 监听（另一事件，非本轮范围）。

`proxy-flags-changed`：上游 src 内 **grep 无字符串监听者**（只有 backend
tray.rs:4130 / failover 发射）；语义上属 proxy/failover 面板（上游
AutoFailoverConfigPanel 经 mutation+invalidate 更新，不靠该事件）。

### 本项目的对应关系

- providers 页已自行订阅两事件并按 `appType === currentApp` 过滤后 refresh
  （pages/providers/ProvidersPage.qml:58-63，其他会话文件，未动）——覆盖上游
  `["providers", appType]` 失效的等价面。
- 外壳缺口：providers 页之外的消费面（托盘状态同步）无人订阅。已在 App.qml
  补外壳级订阅：两事件 → `shellEvent(name, payload)` signal →
  `notifyTrayRefresh(name)` signal（宿主托盘接线可连它调 TrayPanel.load()；
  当前无消费者时空发无副作用）。订阅建于 Component.onCompleted、退订于
  Component.onDestruction（api.onEvent 返回退订函数）。
- AppShell.qml/shell/** 无需改动：其数据面（apps 静态目录 + selectKey 导航）
  不消费这两个事件；TrayPanel 实例化归宿主托盘接线，未在根里新建可见容器。

### 验证

- qmllint App.qml：0 Error / 6 Warning（全为既有 shellItem/backendOrNull
  missing-property 与 unqualified 类别，无新增——新代码零告警）。
- node 冒烟 5 项断言全过：双事件各达一次且 payload 解析正确；onDestruction
  退订后再 dispatch 不再到达；单 handler 抛异常隔离不影响其他订阅者
  （api.js 既有语义）；与 ProvidersPage 式按 appType 过滤的消费者并存互不干扰。
- **真实窗口/route-smoke 未验证**（本会话无 cargo/宿主）；signal→宿主托盘的
  实际连线待 rust-host 侧确认后生效。


## codex-unify-migration-finished · App 级 toast 消费接入（2026-12-24）

### 上游核对结论（只读）

事件常量与消费函数在 `src/utils/codexHistorySplitHint.ts`（事件名 :8-9，payload
类型 :11-15 `{migratedStateRows, migratedJsonlFiles, error?}`）；**监听位置是外壳级**
`App.tsx:634-637`：`useTauriEvent(...)` → `showCodexUnifyMigrationFinished(payload, t)`
（同文件 :18-42）。语义：error 非空 → toast.error 整句含 {{error}}；否则
count = migratedStateRows || migratedJsonlFiles，count<=0 静默；count>0 →
可重启提示 toast（duration/closeButton sonner 选项无 PrismQML 等价物，不加视觉）。
SettingsPage 无此事件的消费者。

backend 发射点：host/mod.rs:1274-1292（save_settings 开 unify-codex-enable 后的
后台迁入任务结束/失败时发；成功 error=null，失败 rows/files=0、error=消息串），
payload camelCase 与 settings.rs:15-21 的 serde 结构一致。i18n key
notifications.codexHistorySplit.migrationFailed/migrationFinished 已在 zh_CN.json
核实存在（均含插值占位）。

### 实现（仅 App.qml，我的归属文件）

`Component.onCompleted` 增第三路 `Api.onEvent("codex-unify-migration-finished")`
→ `_notifyCodexMigration(payload)`：逐条复刻上述三分支；toast 经
`Components.Toast`（具名弱类型属性 `_notify`，与 SettingsPage 同款声明）。
`Component.onDestruction` 同步清理第三路退订函数。shell/** 与其他页面未动。

### 验证

- qmllint App.qml：0 Error / 8 Warning（+2 为新增 `_notify.show` 的既有
  Toast missing-property 类别，无新类别）。
- node 冒烟 7 项断言全过：error 路径 toast（含插值、message=""）；成功优先
  state rows；只剩 jsonl 计数的回退；count<=0 静默；非对象 payload 静默；
  双订阅者各自退订后再 dispatch 无 toast。（首轮一项 FAIL 为测试脚本未退订
  主订阅的自身缺陷，修正复跑通过。）
- **真实窗口渲染未验证**（无 cargo/宿主）；toast 实际弹出形态待宿主验证。


## get_skills_migration_result · App 级迁移结果提示接入（2026-12-24）

### 选点与上游核对（只读，未猜）

对照 UI_COVERAGE 未使用清单，本会话三页面（Skills/Settings/MCP）范围内筛「已注册
且上游有明确 UI 消费」的只读命令，`get_skills_migration_result` 是唯一干净候选：
上游消费在 **App 级** `App.tsx:910-935` useEffect（挂载时查一次并 toast），三分支：
`error` → toast `migration.skillsFailed`(+Description)；`count>0` → toast
`migration.skillsSuccess`(count 插值) + invalidate ["skills"]；否则静默。catch 只
console.error 不打扰。三个 i18n key 均已在 zh_CN.json 核实存在。
契约：backend `init_status.rs:68-73 SkillsMigrationPayload { count: usize,
error: Option<String>(skip_if_none) }`，`take_skills_migration_result()` :96-103
一次性取走（第二次调用返回 None）；注册于 host/mod.rs:510-512 reg_sync!。
其余候选不选原因：get_init_error/is_portable_mode/get_migration_result 上游属启动
期或安装器语义、无设置/技能/MCP 页内呈现面；get_session_usage_last_sync 归 Usage 页。

### 实现（仅 App.qml——上游消费者即在外壳层）

`Component.onCompleted` 末尾调 `checkSkillsMigration()`（等价上游"挂载时查一次"时机）：
三分支复刻；成功路径额外发 `signal skillsMigrationApplied(int count)` 留痕——Skills 页
若已挂载可连它触发 load()（与 notifyTrayRefresh 同款 signal-only 模式，无消费者时
静默）。catch 静默（对齐上游 console.error only，含「未注册的命令」情形）。
mock 落在 pages/skills/mock.js（数据源属 Skills，且 take 语义可被 node 验证）：
`_skillsMigrationResult = {count:3}` + `_skillsMigrationTaken` 标志镜像后端一次性行为。

### 验证

- qmllint App.qml：**0 Error / 10 Warning**——较上轮 +2 条均为新增两处
  `_notify.show` 的同款 Toast missing-property 既有类别，无新类别。
- node mock 冒烟 **16 项断言全过**：首次返回 payload/二次返回 null（take 语义）；
  三分支（error→失败 toast 带 Description、null/0 静默、count>0→成功 toast+信号）；
  reject 静默不抛；10 个既有 mock 命令注册回归。临时脚本已清理。
- **真实窗口渲染未验证**（无 cargo/宿主）；toast 实际弹出待宿主验证。


---

## 发布包资源审计（V1 · 只读，2026-12-24）

> 目标形态：`dist/cc-switch-prismqml-v0.1.0/` 可独立运行 Windows 包。以下为 QML 侧
> 运行期依赖审计结论（grep 全树 + 读 PrismQML/宿主源码核实，未猜）。**本节不改任何
> 页面行为。**

### 一、必须随包携带的资源清单

| # | 资源 | 来源（开发树位置） | 依据（运行期读取点） |
|---|------|--------------------|----------------------|
| 1 | `qml/` **整树**（含全部 qmldir/mock.js/README 可选） | `qml/**` | 宿主默认加载 `<exe目录>/../qml/App.qml`（rust-host/src/main.rs:474 `manifest_dir/../qml/App.qml`）；App.qml→shell/**→pages/** 全部按目录相对路径 import |
| 2 | `shared/locales/prismqml/*.json`（**8 个语言文件全带**） | `shared/locales/prismqml/` | theme/I18n.qml:128 `Qt.resolvedUrl("../../shared/locales/prismqml/" + language + ".json")` —— 从 `qml/theme/` 出发解析 ⇒ 包内布局必须是 **`qml/` 与 `shared/` 同级**（即 App.qml 在 `<root>/qml/App.qml`、词典在 `<root>/shared/locales/prismqml/`）。language 缺省 "zh_CN" 但 setLanguage 可切任何已带文件；当前无 UI 调用 setLanguage，但 8 语言共 3.7 MB，全带最安全 |
| 3 | **PrismQML QML 模块整树**（含 `controls/icons/fluent/` 2498 个 SVG、`i18n/*.json`、shaders/_internal 等） | `<PrismQML 仓库>/prismqml/PrismQML/**`（约 17 MB，其中 fluent 图标 9.5 MB） | 所有 QML `import PrismQML as Fluent`；Enums.qml:383 `iconPath = Qt.resolvedUrl("controls/icons/fluent/")` —— 图标是**运行期按 URL 取 SVG**，不是编译进二进制的常量表；Translator.qml:67/:163-165 同样运行期 XHR 读 `i18n/`（我们的外壳虽不自用 Translator，但 PrismQML 组件内部若触发取词也会走它——整树带上免逐文件甄别） |
| 4 | `qml/App.qml` 作为**根入口的可达路径** | — | 见风险 #1 |

### 二、禁止遗漏项（漏了必炸/必瞎）

- **`qml/` 与 `shared/` 的同级布局**（I18n 的 `../../` 相对解析硬约束，见上表 #2）。
- **PrismQML 的 `controls/icons/fluent/` 目录**——漏了不报错但所有导航/开关/按钮图标空白。
- **各页面模块的 `qmldir`**（components/apps/auth/mcp/plugins/prompts/sessions/settings/skills/usage/tray/shell/theme 共 13+ 个）——目录 import 全靠它们导出类型。
- **`lib/api.js`、各 `mock.js`**——`.pragma library` js 经目录相对 import 加载；mock 仅在无 backend 上下文时生效，但真实包里应同在（qmllint/预览路径仍用）。
- PrismQML 根 `qmldir`（module PrismQML）与其 `controls/`、`_internal/` 子 qmldir。

### 三、grep 结果：绝对路径/staging 引用核查

- `<PrismQML 仓库>`、`C:/`、`X:/`、`file:///` 在 qml 树中出现处**全部为注释**（UsageTrendChart/I18n/AppearanceSection 等头注），无运行期硬编码。
- 运行期路径解析仅两处，均为 `Qt.resolvedUrl` 相对式：I18n.qml:128（词典）、AppShell.qml:108（providers 槽位 `../pages/providers/ProvidersPage.qml`）。⇒ 只要保持 §一.2 的目录关系，包放任何盘符/目录都可运行。
- `shared/locales/` 顶层还有 `zh.json/zh-TW.json/en.json/de.json/ja.json/ko.json/ru.json/tr.json`（上游 React 版词典）——**运行期无人读取**（grep 证实只有注释提及），可不进包；进包也无害（多 ~1 MB 量级）。
- 字体：只有 family 名引用（Microsoft YaHei UI / Cascadia Code 等系统字体栈，Enums.qml:121-122），**无随包 ttf/otf**。目标机缺这些字体时回落 sans-serif，不致命。
- 图片：QML 树内零 .png/.jpg/.ttf 资源；图标全部来自 PrismQML fluent SVG（§一.3）。

### 四、潜在路径风险（给 rust-host/打包会话）

1. **宿主默认路径是编译期常量而非运行期 exe 目录**（已核实 main.rs:428 `let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))`，:474 拼 `../qml/App.qml`；全 crate grep 无 current_exe 回退）。⇒ 在别的机器/目录跑发布包时该默认路径**必然失效**，启动即 HOST_FAIL（:489-495 route/tray-smoke 分支同）。发布包必须二选一：a) 启动器/快捷方式设 `CC_SWITCH_HOST_QML=<包内>/qml/App.qml`（:476 显式覆盖，缺失即 exit 3）；b) rust-host 增加运行期回退（如 current_exe 同级找 qml/，归 rust-host 会话决策）。这是打包布局的**第一决策点**。
2. PrismQML import 路径：宿主需把随包 PrismQML 目录加进 QML import path（开发树是 <PrismQML 仓库>/…，包内应为相对路径注入）；本审计未核宿主现有注入代码是否支持可配置路径（rust-host 归属，转对应会话确认）。
3. I18n 同步 XHR 读 file:// URL——PySide/Qt6 对本地 file URL 的 XHR 已由 PrismQML Translator 同机制验证过（I18n 头注 :11），但**打包后首启行为未在真实窗口验证**。
4. mock.js 内含中文 fixture 与命令名，无凭据/密钥；README.md 若嫌大可不进包（非运行期依赖）。

### 五、配套校验工具与主线程阻塞审计（2026-12-24 追加）

- 工具：`tools/qml-check-package.mjs --root <包目录> [--prismqml <dir>]
  [--host-qml <dir>] [--strict-abs] [--orphans]`。选项语义：
  * `--prismqml` PrismQML 模块目录（默认找包内 prismqml/ 或 CC_SWITCH_PRISMQML_DIR）
  * `--host-qml <dir>` 把宿主壳目录（dev=rust-host/qml；包内布局由 rust-host
    决定）纳入 import/resolvedUrl/图标校验——tray_panel_shell 的
    `../../qml/tray` 只在 dev 树下成立，包内应为 `../tray`（已报 rust-host）
  * `--strict-abs` 扫描 D:/ X:/ C:\Users / cc-switch-prismqml-build / file:///
    的非注释出现
  * `--orphans` 列出无引用且非宿主入口的文件（入口名单从 rust-host/src/main.rs
    的 `.join("X.qml")` 字面量解析，不手写；main.rs 不在包内时认
    CC_SWITCH_HOST_MAIN_RS 或 <root>/../rust-host/src/main.rs）。引用判定三条：
    ①去扩展名 stem 在其他文件**剥注释后**的文本出现（覆盖 qmldir 带扩展名行与
    QML 组件名两种形态）；②所在目录被真实目录 import 覆盖（Qt 隐式类型注册，
    components/theme/shell/pages/* 等 12 个目录属此类，其下文件按设计免检）；
    ③非 qmlDir 子树内的 qmldir 类型（PrismQML 库内部件经模块 import 使用）。
    dev 实测 0 orphan；阳性对照（在未目录导入的 pages/providers 放无引用探针）
    正确检出 1。只报不删、不影响退出码。
  dev 布局实测：`--root . --host-qml rust-host/qml` PASS 0 missing（宿主壳 2 文件
  纳入后 tray 导入成立；反证模拟包内错位布局可检出）。dist 首扫 2 missing 均
  真实（tray_panel_shell 路径失真、theme-probe 陈旧孤儿），已转 rust-host。
  详见共享交接笔记各轮节。

### 六、已知限制（指挥官裁决 2026-12-24：I18n 同步装载本轮不改）

首启同步装载 zh_CN 词典约 388 KB（I18n._ensureLoaded 同步 XHR + JSON.parse），
一次性、非交互路径（Component.onCompleted 单例装载；实测 node parse ~36 ms，
SMB/UNC 上 file:// GET 另加数十至两百毫秒级）。**未来接语言切换 UI 前须改为
异步 XHR + WorkerScript 解析**（setLanguage 现全树无调用方，属潜伏路径）。
裁决理由：Timer/callLater 只改时机不改线程不算整改（全局规则 25）；首帧改用
22 键兜底表有可见差异（规则 22）；当前无交互触发方。

---

## 外壳导航/主题人工验收步骤（H1–H8）

> 归属说明：本节验收对象是 `qml/shell/**` 与 `qml/App.qml`（外壳会话交付物），
> 按指挥官要求集中列在此处供发布验收汇总；若外壳会话另建 shell/README.md，以那份为准。

侧栏路由共 **12 个键**（逐条核实行号，2026-12-24）：
- app:claude / app:codex / app:gemini —— 「应用」分组**动态生成**于 `_buildModel()`
  （AppShell.qml:60-70，遍历 `apps` 属性 :31-35 拼 `key: "app:" + appId`、
  `parent: "appsGroup"`），非静态字面量列表；
- mcp/skills/plugins/prompts/sessions/auth/usage —— `_globalsModel` :38-46；
- apps/settings —— `_bottomItems` :48-51；合并结果存 `_model` :52。
- 各路由 `sourceComponent` 挂接见 :201-315（9 个 Loader：settings/mcp/prompts/
  usage/skills/plugins/sessions/apps/auth 各一处）。
- app:* 三个槽位**不走 Loader**，而是 StackedWidget 的 pageSources 数组：经
  `pageSourceFor` :106-110 解析（app: 前缀 → ../pages/providers/ProvidersPage.qml，
  其余 → PlaceholderPage.qml）；:322 以 `currentKey.indexOf("app:") !== 0` 控制
  stack 可见性，:342 收集 sources。

| # | 前置条件 | 操作 | 预期结果 | 出处（文件:行） |
|---|---|---|---|---|
| H1 | 应用启动完成 | 依次点击侧栏全部条目 | 每次切换到对应页面；页头图标/标题随 currentKey 变化 | selectKey AppShell.qml:134-137（写 currentKey + stack.currentIndex）、headerFor 调用点 :196-198（定义在 :80） |
| H2 | 在任一全局页 | 点「应用」分组下某应用项 | 切到该应用的 Providers 页 | pageSourceFor :106-110 |
| H3 | 在应用页 | 再点全局条目 | 正常切回；槽位复用不重建卡死 | indexForKey :75-81 + selectKey 的 `idx >= 0` 判断 :136-145 |
| H3b | 在应用页（非首槽位）或任一全局页 | 点底栏「应用」或「设置」 | currentKey 停在 apps/settings，**不被改回 app:***；对应页由各自的 Loader 显示、stack 隐藏 | indexForKey 对 `_bottomItems` 返回 -1（`_model` 只含 app 行 +`_globalsModel`，不含 `_bottomItems`）→ selectKey 跳过 stack 赋值；onCurrentIndexChanged 因此不触发。**复现条件**：旧实现下只有栈索引原非 0 时才弹回（索引已是 0 ⇒ 同值不发通知），故须在 app:* 槽位上验证 |
| H4 | — | 点页头右侧明暗切换图标 | 主题明/暗切换，提示文案随之变化 | AppPageHeader.qml:91 `_themeManager.toggleTheme()` |
| H5 | 设置页外观分组 | 主题三选（明/暗/跟随系统） | ConfigManager.setTheme 生效，界面即时变化 | AppearanceSection.qml:46 |
| H6 | 同上 | 设计皮肤下拉选择 | ConfigManager.setSkin 生效 | AppearanceSection.qml:78 |
| H7 | 首次进入 | 观察初始选中 | currentKey 为空时自动选第一项 | 两处协同：`Component.onCompleted` :356-359（根加载即置 `_model[0].key`）与 pageSources 构建内 :348-350（空则同样落 `_model[0].key`）——首帧即有选中，H7 观察窗口在启动瞬间 |
| H8 | backend 未就绪 | 进入任一页 | 各页自带错误态+重试，外壳不崩 | 各页 catch 路径（见各页清单） |

#### 资源
随包：`App.qml` + `shell/**` + `tray/**` + `components/**` + `theme/**` + `lib/api.js` + PrismQML 模块本体。

### 七、新包（185 版）三连扫描结果（2026-12-24）

命令（宿主壳在 `qmlhost\qml\`，与 `qml\` 兄弟布局）：

```
node tools/qml-check-package.mjs --root dist/cc-switch-prismqml-v0.1.0   --prismqml dist/cc-switch-prismqml-v0.1.0/qml/PrismQML   --host-qml  dist/cc-switch-prismqml-v0.1.0/qmlhost/qml   [--strict-abs|--orphans]
```

| 扫描 | 结果 |
|---|---|
| 完整性 | **PASS — 0 missing**（1302 qml 文件 + qmlhost/qml 2 文件；26 个图标名齐；8 语言词典齐）。**tray_panel_shell 的 `../../qml/tray` 在 qmlhost\qml 兄弟布局下成立**——上一包的失真已修复 |
| --strict-abs | **0 hit(s)** |
| --orphans | 61 candidates，全部为库文件：12 个 `qml/PrismQML/**` 内部件 + 49 个 `qml/QtQuick/**`（Basic/designer 等 Qt 自带控件）。**项目自有文件零孤儿**（含 qmlhost 陈旧副本——其 `../theme`、`../../lib/api.js` 相对导入在包内自洽命中）。`qmlhost\` 根下 26 个陈旧副本属已知、待 data 下一版移除 |

note（非缺失）：目录 import 无 qmldir 者多为 PrismQML/Qt 库内部（`import ".."`、
`../data/Label` 等），Qt 引擎按文件名回退可加载；项目侧仍只有既知的
`pages/settings → ../../shell` 一条。

### 八、dev 布局复跑确认（2026-12-24，V1.1/V1.2 新增文件后）

```
node tools/qml-check-package.mjs --root . --host-qml rust-host/qml   --prismqml <PrismQML 仓库>/prismqml [--orphans]
```

结果：`qml files : 52` + host qml 2，**PASS — 0 missing**；`--orphans` **0**。
本轮新增/改动的 QML 与 js 均无导入缺失——重点核过 `pages/sessions/imageCache.js`
（被 MessageBubble.qml:4 `import "./imageCache.js" as ImageCache` 引用、目录内
qmldir 齐备）与 V1.2 新增的 SettingsPage restore 入口/确认框。图标引用数由 24
升至 25（restore 按钮新增 ArchiveArrowBack.svg，已存在于 PrismQML fluent 目录）。

### 九、192 版包三连扫描（2026-12-24 晚，qmlhost 仅剩两壳后）

命令同第八节，`--host-qml` 指包内 `qmlhost\qml`。结果：

| 扫描 | 结果 |
|---|---|
| 完整性 | **PASS — 0 missing**（1302 qml + qmlhost/qml 2；图标引用 27 名齐；8 词典齐） |
| --strict-abs | **0 hits** |
| --orphans | 61 条，全部为库文件：12 个 `qml/PrismQML/**` + 49 个 `qml/QtQuick/**`；**项目自有与 qmlhost 均 0 孤儿**（上一版的 26 个 qmlhost 陈旧副本已随 192 版移除，不再出现在候选里） |

settings 侧验收条目 S 表复核：S1–S19 **连续无跳号**（逐条列出核对），无需整理。

### 十、22:12 版包三连（2026-12-24 夜，含 tray 事件订阅与 A 批实施后）

同第九节命令。结果与上一版一致且更干净：

| 扫描 | 结果 |
|---|---|
| 完整性 | **PASS — 0 missing**（1303 qml + qmlhost/qml 2；图标引用升至 **30** 名——V1.3 A/B/C 批新增的 BoxCheckmark/Save/Delete/FolderOpen 等全部在包内 fluent 目录中命中；8 词典齐） |
| --strict-abs | **0 hits** |
| --orphans | 61 条，全为库文件（12 PrismQML + 49 QtQuick）；**项目自有与 qmlhost 均 0 孤儿** |

已核实包内含本轮最新改动（`qml/tray/TrayPanel.qml` 的 tray-refresh-requested 订阅、
`qml/App.qml` 的 configImported 信号各 3 处命中），即该包确为 22:12 重打版本。


---

## 壳级事件总线 `Theme.AppEvents`（2026-12-25，给 pages/** 各页的稳定订阅入口）

### 为什么不用「沿 parent 链找 ccSwitchAppRoot」

页面实例由两条路径创建：真实页走 AppShell 的 `Loader.sourceComponent`、app:* 槽走
StackedWidget 的 `pageSources`。两条路径下页面的 parent 链都要经过 Loader/Repeater/
StackLayout 的内部项，且 `sourceComponent=null` 会**销毁**页面实例——parent 链既不稳定
也不保证存在。原先 providers 页靠 `objectName === "ccSwitchAppRoot"` 逐级上找属"碰巧能通"。

也不用宿主上下文属性：rust-host 只 `register_object("backend")`（main.rs:793），
prism-host **没有** set_context_property 公开 API（grep prism-host/src 无命中）。

⇒ 用 **QML 模块单例**：`qml/theme/AppEvents.qml`（`pragma Singleton`，qmldir 已注册）。
theme 模块本就被 AppShell 与全部 components import，任何页面加一行 import 即可用，
不依赖对象树、不依赖装载方式。

### 契约（qml/theme/AppEvents.qml 头注同源）

```qml
import "../theme" as Theme          // 或相对你自己的层级调整

// 订阅（返回退订函数，务必在 onDestruction 调用）
property var _offCfgImport: null
Component.onCompleted: _offCfgImport = Theme.AppEvents.on("config-imported", function (reason) {
    if (visible) refresh(); else _dirty = true
})
Component.onDestruction: { if (_offCfgImport) { _offCfgImport(); _offCfgImport = null } }

// 发送（壳侧/任意页面）
Theme.AppEvents.emit("config-imported", "config-imported")
```

`on(name, handler)` → 退订函数；`emit(name, payload)`（payload 省略归一为 null）。
多订阅者并存、单个 handler 抛错被隔离（try/catch + console.warn），与 lib/api.js 的
`_dispatchEvent` 同语义。

### 事件名对照表（订阅方用左列字符串）

| 事件名 | payload | 来源 |
|---|---|---|
| `provider-switched` | `{appType, proxyEnabled, autoFailoverEnabled, providerId}` | backend B4 事件（经 App.qml shellEvent 桥入） |
| `proxy-flags-changed` | 同上形状 | 同上 |
| `config-imported` | `"config-imported"`（字符串 reason） | SettingsPage SQL 导入成功 |
| `tray-refresh-requested` | 来源名字符串 | App.notifyTrayRefresh |
| `skills-migration` | count（number） | App.checkSkillsMigration |
| `codex-stale-acknowledged` | `null` | App.acknowledgeStaleClients 成功 |

### 兼容性

App.qml 上的原信号（`shellEvent`/`configImported`/`notifyTrayRefresh`/
`skillsMigrationApplied`/`codexStaleAcknowledged`）**全部保留**，总线是新增的平行出口
（`eventBusBridge` Connections 统一转发），已连旧信号的代码不受影响。**providers 页
可以整体换成总线订阅**，也可继续用 parent 链——两者并存不冲突。

### 单例编写约束（本项目实测坑）

`pragma Singleton` 文件内**不得**写 `property alias X: <别的单例>.Y`——别名解析在单例
初始化期找不到目标 id（Constants.qml:11-13 同款教训，已在 AppEvents.qml 头注明）。
需要转发时写函数或直接持 `var`。

### 验证

- qmllint App.qml + theme/AppEvents.qml + 全量 QML：**0 Error**，无新告警类别。
- node 冒烟 **9 项断言全过**：订阅收 payload；退订即停发；事件名互不串扰；无订阅者
  emit 不抛；单 handler 抛错隔离；undefined payload 归一 null；重复退订幂等；
  源码级静态检查（单例内无 `property alias`、`signal raised` 声明存在）。
- **真实引擎加载未在本会话验证**：本机 qml.exe 在 offscreen/minimal 平台下都起不来
  （`Did not load any objects` / minimal 挂起），与此前几轮同一环境限制 ⇒ 单例能否被
  引擎正确解析需 rust-host route-smoke 确认。qmldir 已注册、语法与既有两个单例同构。

---

## QML-JS 语法门禁（tools/check-qml-js.mjs，2026-12-25）

### 为什么需要它

被 QML `import "./x.js" as Namespace` 加载的 .js 由 **Qt 的 QML JS 引擎**解析，不是
V8/Node。该引擎拒收若干 ES 语法，而现有两道检查都看不见：

- `qmllint` 是 QML lint，**不进被 import 的 .js 内部**；
- `node --check` 反而**通过**（Node 认这些语法）。

后果是整壳 `load_root` 返 Err、**一帧都不画**。2026-12-25 的 exportMarkdown.js 事故
（ES export ×24 + 对象展开 ×9 + `??=` ×1）就是这样漏过四件套的。

```bash
node tools/check-qml-js.mjs            # 退出码 0=干净，1=有违规
node tools/check-qml-js.mjs --verbose  # 附带列出 17 个被引入 .js 及其引入方
node tools/check-qml-js.mjs --root <dir>
```

只扫「被 QML import 的 .js」（当前 17 个）；构建期脚本不在范围内。注释行不计违规。

### 作用范围（两类文件的规则集不同——这是本脚本的核心口径）

- `.js`（被 QML `import "./x.js" as N` 引入的那些，当前 18 个）：跑**全部 6 条**规则。
- `.qml`（含其内联 JS，当前 43 个）：**只跑 `promise-finally` 一条**。其余五条在纯
  QML 语法里会大量误报——例如属性绑定行 `text: { … }` 会被对象展开规则当成违规。
  两处 `.finally` 事故都在 `.qml` 内联 JS 里，故 `.qml` 侧必须有覆盖，不能只扫 .js。

### 规则表（判定来源＝本机真机逐特性实测，非文档推断）

测法：一特性一个 probe.js，经 `CC_SWITCH_HOST_QML` 指定根文档跑打包 exe，看
`load_root` 是否 `HOST_FAIL`。（本机 `qml.exe` 加载不出任何对象——offscreen/minimal/
windows 三种平台插件都是 `Did not load any objects`——所以只能走宿主 exe。）

| 类别 | 判定 | 说明 |
|---|---|---|
| ES `export` 语句 | ❌ **不支持** | 顶层与函数内**皆拒**（`export const` / `export function` / `export {…}` 三种形态分别实测） |
| ES `import` 语句 | ❌ 不支持 | QML 侧已用 `import "x.js" as N` 完成引入 |
| **对象展开 `{...o}`** | ❌ **不支持** | `{...a}` / `{...{x:1}}` / `{a:1,...b}` / `const`/`let`/`var` 四种写法分别实测 |
| 逻辑赋值 `??=` `\|\|=` `&&=` | ❌ 不支持 | 三种各自实测 |
| `async` 函数 | ❌ 不支持 | |
| 数组展开 `[...xs]` | ✅ 支持 | **与对象展开结论相反** |
| 实参展开 `f(...xs)` / `push(...xs)` | ✅ 支持 | |
| `?.` 与 `?.()`、`??` | ✅ 支持 | |
| 默认参数、解构默认值 | ✅ 支持 | |
| getter/setter、计算键、方法简写、属性简写 | ✅ 支持 | |
| 模板字符串、箭头函数、class、generator | ✅ 支持 | |
| for-of、Promise.then/catch、正则命名捕获组 | ✅ 支持 | |
| `Promise.prototype.finally` | ❌ **运行期不支持** | then/catch 之后不得再链 `.finally(`；**唯一同时作用于 .qml 与 .js 的规则**（真机 UsagePage/SkillsPage 均报 not a function） |

⚠️ **对象展开与数组展开的差别是实测出来的**，别凭直觉把两者合并成一条规则。

### 三向验证（写门禁时的自证）

1. **正对照** fixture：8 类违规全被抓出，注释里的 `// export …` / `// { ...o }` 不误报；
2. **负对照** fixture：15 种支持语法全部不报（含 `for (const v of …)`、generator、
   正则命名组等易误判项）；
3. **回归对照**：把上批修掉的三类缺陷注回 exportMarkdown.js → 抓出 4 项；还原后
   `diff` 全等且 parity 对拍仍 15/15。
4. **`.qml` 侧正/负对照**（2026-12-25 promise-finally 规则加入后补做）：正例＝内联
   `Promise.resolve(1).then(…).finally(…)` 命中一次；负例三件全不命中——注释里的
   `.finally(`、双引号/单引号/反引号字符串里的 `.finally(`、以及数组展开 +
   `[...arr]` + `Math.max(...arr)` 等受支持语法。另做「六条规则全量跑 .qml」对照：
   当前树 43 个 .qml 在宽口径下**仍为 0 命中**，即现状不会因窄口径而漏报，但
   **新写的 QML 内联 JS 会**——这正是保留窄口径的理由。

### 已知边界

- 逐行正则，**不做完整词法分析**。匹配前会先剥掉同行引号内容（双/单/反引号三种，
  换等长空格保列号），故 `"… .finally( …"` 这类字符串不再误报——已用三引号形态的
  负例对照验证。仍有两处Known局限：**跨行写法**（`{` 与 `...o` 分处两行）抓不到、
  **模板字符串跨行**不处理。
- 只覆盖上表五类。**运行期**差异（如某 API 在 QML 引擎里不存在）不在本门禁范围，
  仍需真机验收。
- 门禁通过 ≠ 能起窗：它只管「这段 JS 能不能被引擎解析」。

---

## AppShell 内容区两处显示缺陷修复（2026-12-25，ui-verify 第三轮报出）

### 缺陷与判据

ui-verify 会话在真机点击后发现两件事（docs/MANUAL_TEST_RESULTS_2026-12-25.md §6.2）：
全局页真实内容下方**同时**叠着「XX 管理页迁移中」占位块；应用页与设置页内容区近乎全空。

**指挥官的两条初判我都核实了，结论如下——第一条成立、第二条方向对但机制描述需修正。**

1. **`visible` 方向反了（:367，成立）**。`pageSourceFor()` 对 `app:*` 返回
   ProvidersPage、其余返回 PlaceholderPage（:106-110），所以 stack 里的槽位**只有
   app:* 是真实页**。原写法 `visible: currentKey.indexOf("app:") !== 0` 恰好相反 ⇒
   应用页时整块 stack 隐藏（内容全空）、全局页时反而露出占位块。已改为 `=== 0`。
2. **九个 Loader 平分高度（成立，但机制不是"Loader 仍 visible"）**。真机探针实测：
   `sourceComponent === null` 的 Loader **本身仍占布局份额**，Qt 的
   `Layout.fillHeight` 对 `visible:false` 的项**不豁免**——这一点单独测过
   （纯 Item + ColumnLayout 三个 fillHeight 兄弟项，两个设 visible:false：
   可见项拿到 4/5 列高、隐藏项高度为 0，即 Qt **确实**把隐藏项摘出了分配）。
   差别在于 **Loader 即便 source 为 null 也保持 visible=true**，所以它没被摘掉。
   ⇒ 修法就是给每个 Loader 加 `visible: sourceComponent !== null`，
   让空槽真正退出分配。九个 Loader（settings/mcp/prompts/usage/skills/plugins/
   sessions/apps/auth）全部加上。

### 改动

- [AppShell.qml](shell/AppShell.qml) 九个 Loader 各加一行 `visible: sourceComponent !== null`
  + 三行注释说明为什么；
- :367 stack 的 `visible` 条件由 `!== 0` 改为 `=== 0`。

**只此两处**，未动其它视觉（规则 22：修 Bug 不改原有行为与视觉）。

### 验证与一处如实的局限

- qmllint 全量 43 个 qml：**0 Error**；AppShell 单文件告警类别不变
  （layout-positioning 1 / missing-property 1 / unqualified 2，均为既有项）。
- `--route-smoke`：**ROUTE_SMOKE_ALL_OK pages=12** EXIT=0（12 键逐个 OK）。
- `--tray-smoke`：**TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event** EXIT=0，
  panel loadFailures=0。
- `node tools/check-qml-js.mjs`：干净（本轮未引入新 .js）。
- **结构探针（真机跑 AppShell 实例）**：切到 mcp / app:codex 各测一次，
  「右列可见子项数 × 最高项占列高比例档」**修前修后都是 visible=10 / digit=0**。
  ⚠️ 这条判据在本探针下**分辨不出差异**：探针用 `rightColumn()` 启发式找列，
  取到的可能是外层容器而非真正的内容列，故两种形态读出同一组数。
  **不能拿它当修复生效的证明**——真正的证明来自 ui-verify 的截图与像素占比复跑
  （该会话工具链已就位，重跑即可对比）。这点如实记 here，不当成已通过。

### 顺带一条工具侧发现（给后续做真机验收的人）

本机 150% 缩放下 `SetProcessDpiAwarenessContext(-4)` 是点击命中的前提；
不设它则 SetCursorPos 走逻辑坐标而窗口在物理系，点会落在行之间
（ui-verify 会话 §6.1 已记录同款结论，此处补一句：我的截图脚本同样栽在这上面）。
另 BitBlt 抓帧在部分内容区会留黑边，统计非空像素前要先剔掉纯黑区域，否则分母被污染。

---

## 方案评估：`window-focused` 事件桥接（Providers Prompts P7，2026-12-25，只读评估未改码）

**结论：可行，不需要动宿主 Rust。** 三条判据逐条给证据。

### 一、根窗口的 `active` 属性能拿到吗？——能，实测确认

`AppShellWindow.qml:16` 的 `window` 是 `Fluent.FramelessWindowCore`，而
[FramelessWindowCore.qml:37](<PrismQML 仓库>/prismqml/PrismQML/FramelessWindowCore.qml)
的根就是 **`Window { id: root }`** ⇒ `active` / `activeChanged` 是 Qt Quick `Window`
的**内建**成员，包装层没有 shadow 它（grep 该文件对 `active` 的唯一命中是 :186
`active: root.resizable`，那是 MouseArea 的另一个属性，同名不同物）。

真机探针（`_scratch/actprobe/main.qml` + `_scratch/active-probe.py`）实测退出码 **3**：

| 位 | 判据 | 结果 |
|---|---|---|
| bit0 | `typeof w.active !== "undefined"` | ✅ 可达 |
| bit1 | 取到的是布尔值 | ✅ |
| bit2 | `Connections.onActiveChanged` 收到过信号 | ✅ |

**踩到的坑（写进来省后人一步）**：第一版探针在 `QtObject` 根里直接内嵌裸
`Connections {}`，报 `Cannot assign to non-existent default property`——这是
[App.qml:60](App.qml) 头注里记过的同款教训（QtObject 无 default property），
必须写成具名属性 `property Connections conn: Connections { … }`。

### 二、去抖必要吗？——上游没有节流，但它有**三道互斥闸**，比节流更有效

上游 [PromptPanel.tsx:104-121](../cc-switch/src/components/prompts/PromptPanel.tsx)
的 `runExternalReload` **没有任何时间节流**，focus 事件每次都直接触发。它靠三个
状态位防重入与防撕裂：

1. `writeLockRef` / `overlayOpenRef` —— 正在写或弹层开着时**不跑**，改为置
   `externalReloadQueuedRef = true` **排队**；写入结束（`endWrite` :131-138）或弹层
   关闭后再补跑一次。⇒ 这是「延迟合并」而非「丢弃」，语义比 debounce 好。
2. `reloadRunGenerationRef` —— 每次运行 `++generation`，finally 里只有
   `generation === 本轮` 才清锁 ⇒ **旧一轮的收尾不会覆盖新一轮**（防竞态乱序）。
3. `reloadLockRef` —— 同一时刻只允许一轮在跑。

**建议**：照搬第 1、3 条（排队 + 单飞），**不必加时间节流**。理由：focus 事件的频率
天然受限于用户切窗，不是高频流；而 debounce 会把「用户刚改完外部文件立刻切回来
应看到新内容」这条体验拖慢一个窗口期。若 providers 页的 reload 本身已是幂等且便宜，
连排队都可以省——**这取决于 `reloadRef` 的实际成本，属 providers 会话的判断**。

**另一处上游细节值得注意**：`useEffect` 依赖 `[open, runExternalReload]`
（:148-153）⇒ 监听器只在**面板打开期间**挂载。等价到我们的总线模型＝
`window-focused` 广播出去，由**订阅方自己决定要不要响应**（页面卸载即自动退订），
这与 AppEvents 的 `on()` 返回退订函数的契约天然吻合。

### 三、桥接方案（不改 Rust）

在 [App.qml](App.qml) 加一个具名 Connections 挂在 shellHost 的 window 上，转发到总线：

```qml
// App.qml —— 与既有 apiBridge / configImportConn 同构（QtObject 无 default property，
// 必须具名声明；三处 Connections 写法保持一致）
property QtObject focusBridge: QtObject {
    readonly property var winOrNull: <AppShellWindow 暴露的 window 引用>
}
property Connections activeConn: Connections {
    target: <win>
    ignoreUnknownSignals: true
    function onActiveChanged() {
        if (!<win>.active) return                 // 只关心「获得焦点」，失焦不发
        Theme.AppEvents.emit("window-focused", null)
    }
}
```

**两处需要先解决的前置问题（都不在原派单描述里，如实报）**：

1. **AppShellWindow 目前只暴露 `shellItem`，没暴露 `window`**。
   [AppShellWindow.qml:13](shell/AppShellWindow.qml) 只有 `property alias shellItem: shell`，
   `window` 是它的内部属性 ⇒ App.qml 拿不到那个 Window 实例来挂 Connections。
   两个选项：① 加一行 `property alias windowRef: window`（改动最小，归外壳会话＝我）；
   ② 在 AppShell 内部挂 Connections 并发总线信号（不经 App.qml）。
   **我倾向 ①**：与既有 `shellItem` 别名同构，且让「壳级事件源」集中在根，符合
   AppEvents 现有分工（apiBridge/configImportConn 都在 App.qml）。
2. **`active` 在窗口未创建/未激活瞬间可能为 undefined**。上面探针已证它可达且为布尔，
   但 `Component.onCompleted` 早于窗口真正激活 ⇒ 建议桥接侧只用 `onActiveChanged`
   **不读初值**（不要 `if (win.active) emit(...)` 这种初始判定），避免启动期误发一次。

### 四、工作量与风险

| 项 | 评估 |
|---|---|
| 实施难度 | **低**（0.5h 内）：AppShellWindow 加一行别名 + App.qml 加一个具名 Connections + 总线 emit；providers 侧订阅照既有 `Theme.AppEvents.on` 用法 |
| 风险 | 低。**唯一需留意**：`ignoreUnknownSignals: true` 必须带（本仓库既有写法），否则 FramelessWindowCore 若将来改名信号会炸类型解析——这正是 SkillImportDialog toolTipText 那类「一处错属性=整壳零窗口」的防线 |
| 不做什么 | 不动宿主 Rust、不加时间节流、不在壳里判「该不该刷新」（那是订阅方的事） |

**未验证项**：本评估**没有实跑桥接**（只读评估，按派单不改代码）。「bit2 收到
activeChanged」是在探针窗口上验的，不是真 AppShell 窗口；真实主窗启动/托盘唤起时
`active` 的翻转序列未在真机确认。落地时应在真机打一条日志核对「点任务栏回来 ⇒ 恰好
发一次」。

### ComboBox `is not a function`：查因结论（2026-12-25，指挥官令继续追）

**先否掉两个假设，再给成立的那条。**

**假设 A「跨文件 .js 导入成员时引擎解析出问题」——不成立。** 我的门禁扫整棵
PrismQML 树（`--root` 指向 `prismqml/`，经符号链接；不改库）：**626 个 .qml、
61 个被 import 的 .js、0 项违规**。即库内没有任何一个 .js 踩中我实测的五类语法。
另做直接对照：同一份 helper 分别带 `.pragma library` 与不带，在 QtObject 根下
`typeof N.f` 与 `N.V` **都可达**（两次退出码同为 3）⇒ 指令有无不影响成员可达性。

**假设 B「全仓都用纯字符串数组 model、没有动态增删」——与本错无关。**
报错发生在 `Qt.callLater` 延迟求值里（日志原文带 "during delayed function
evaluation"），与 model 内容无关；空数组、对象数组、字符串数组三种形态实测行为一致。

**成立的那条：成员确实存在，但调用发生在「延迟求值」上下文里，方法查找落到了
包装器上。** 证据链：

| 事实 | 出处 |
|---|---|
| `Fluent.ComboBox` 的实体是 **ComboBoxEntry**（Item 包装器），Loader 加载真正的 ComboBoxDefault→Core | qmldir:197 + ComboBoxEntry.qml |
| Entry 的 `Loader.onLoaded` **只向内层绑定公开属性**，自身无 `_syncCascadeMenu`/`_getItemText` | grep ComboBoxEntry.qml 零命中 |
| Core 的两处调用都在 `Qt.callLater` 里 | ComboBoxCore.qml:214-215 |
| 直连 `Fluent.ComboBoxDefault`（绕过 Entry）时两成员**同实例可达且可调用** | 真机探针退出码 110 |
| 套上 Entry 后，内层 Core 上两成员仍可达，**外层 Entry 上都不可达** | 真机探针退出码 15（bit0+1+2+4+8） |

⇒ 差集解释了「接收者为何不对」。

### 修正（同日稍后，指挥官的生命周期假设坐实）

上面那条解释的是**接收者**，但**主因是销毁时序**。四组对照实验
（同一棵树同一 exe，探针复刻宿主 route_drive 时序 pump600→selectKey→pump1200）：

| 场景 | :177 | :145 | invalidCtx |
|---|---|---|---|
| 只开 settings **并停留** | **0** | **0** | **0** |
| 只开 mcp 停留（对照组，页内无 combobox 型卡片） | 0 | 0 | 1 |
| settings → 切走 mcp | **4** | **4** | **10** |
| mcp → 切走 settings（反序） | **4** | **4** | **10** |
| settings→skills→plugins（三键序列） | 5 | 5 | 11 |
| settings → settings（同键重入） | **0** | **0** | **0** |

⇒ **停留时一条不报，切走那一刻才爆**，且只在离开有 combobox 的那一页时爆。
即 Loader 把 sourceComponent 置 null 销毁上下文后，排队的 `Qt.callLater` 仍在执行，
取到的方法已失效。**停留状态下同一份代码不报错 ⇒ 不是静态成员缺失**，以本条为准。

**对我们这侧的含义**：错误发生在库 Core 内部的 callLater 里，页面侧拦不住单次调用；
「销毁前断开 / 加 onDestruction 守卫」在结构上**无处着力**——除非把 SettingsPage
那两个 combobox 型 SettingsCard（syncMethodCard :1859 / logLevelCard :1907）换成
非 combobox 形态，那是**视觉改动**、需批准。否则仍是白名单或请库侧修。

**顺带记一条库内不一致（不是本错的原因，但值得报给 PrismQML 会话）**：
`controls/inputs/ComboBox/_internal/ComboBoxMethods.js:5` 把 `.pragma library`
写成了**注释**（`// pragma library`）。全库 62 个 .js 里 58 个是真指令、只有它和
另外三个（TreeWidgetApi/TreeWidgetCore/DateTimeHelpers）没有。实测该指令有无
**不影响**成员可达性，所以它不是本错成因——但它是全库唯一的异类，像是漏改。

**处置建议不变**：加白名单（匹配 `ComboBoxCore.qml:(145|177)` + `is not a function`），
或请 PrismQML 会话在 Entry 的 `Loader.onLoaded` 里补转发这两个内部成员。

### 已知限制：route-smoke strict 口径下的 settings 18 条噪音（ComboBox 生命周期）

**现象**：v0700 exe 跑 `--route-smoke`（strict：所有 Warning 除白名单外一律计入），
12 页里只有 settings 判红，`ERROR count=18`，构成为
10 × `QQmlVMEMetaObject: Internal error - attempted to evaluate a function in an
invalid context` + 4 × `ComboBoxCore.qml:177 _getItemText is not a function`
+ 4 × `ComboBoxCore.qml:145 sync is not a function`，后两组都带
`(exception occurred during delayed function evaluation)`。

**根因（已用六组对照实验坐实，非推测）**：库内 `ComboBoxCore.qml:214-215` 的两个
`Qt.callLater` 在 **Loader 把 sourceComponent 置 null 销毁页面上下文之后**仍在执行，
此时取到的方法已失效 ⇒ 「停留不报、切走那一刻才爆」：

| 场景 | :177 | :145 | invalidCtx |
|---|---|---|---|
| 只开 settings 并停留 | 0 | 0 | 0 |
| 只开 mcp 停留（对照组） | 0 | 0 | 1 |
| settings → 切走 mcp | 4 | 4 | 10 |
| mcp → 切走 settings（反序） | 4 | 4 | 10 |
| settings→skills→plugins | 5 | 5 | 11 |
| settings → settings（同键重入） | 0 | 0 | 0 |

涉及的控件是 SettingsPage 的两个 combobox 型 `SettingsCard`
（`syncMethodCard` / `logLevelCard`，type_combobox），由库内
`SettingsCardContent.qml:133` 的 ComboBox 实例承载。

**处置（指挥官 2026-12-25 裁决选 A）**：**加白名单**，归 rust-host `main.rs` 的
route-smoke 分类器（本会话只写这段文档）。豁免口径与 ComboBoxCore:145/:177 一致；
若能做时序判定则「仅在页面销毁之后发生」时豁免，做不到就按「settings 页切走时出现」豁免。

**两条根治路径待用户裁决（当前都不做）**：

| 选项 | 做法 | 为何暂缓 |
|---|---|---|
| B | 修 PrismQML 库侧：Core 的 callLater 加存活检查，或让 Entry 补转发内部成员 | 要动 `<PrismQML 仓库>`，项目规则禁止 |
| C | 换掉那两个 combobox 型 SettingsCard 的形态（如按钮组） | 属**视觉改动**，需用户批准（规则 22）；用户在休息 |

**我们这侧为什么不能自己修**：错误发生在库 Core 内部的 callLater 里，页面代码不持有
那个句柄、拦不住单次调用；「销毁前断开 / 加 `Component.onDestruction` 守卫」在结构上
无处着力。**别试着在我们这侧加守卫**——试过了，着力点不存在。

---

## 底栏导航弹回缺陷与修复（2026-12-25，外壳会话）

**现象**（rust-host route-smoke 报出，指挥官确认为真缺陷）：导航到 `apps` / `settings`
后回读 `currentKey` 得到 `app:claude`——从任何非首个槽位点底栏「应用」「设置」都会跳回
Claude 供应商页，且 stack 随之变可见。

**根因链**：`_model` ＝ app 行 + `_globalsModel`，**不含** `_bottomItems`（侧栏分组依赖
该构成）⇒ `indexForKey` 对其兜底返回 0 ⇒ `selectKey` 无条件写 `stack.currentIndex = 0`
⇒ `onCurrentIndexChanged` 用 `_model[0].key`（"app:claude"）把刚写入的 currentKey 改回去。

**修法**：`indexForKey` 找不到返回 **-1**；`selectKey` 仅在 `idx >= 0` 时写
`stack.currentIndex`。`onCurrentIndexChanged`、`_model` 构成、各 Loader 一律未动。

**验证**：qmllint 全树 0 Error；node 冒烟 `tests/smoke/smoke-bottom-nav.mjs`
（片段从 AppShell.qml **源码抽取**、含**旧实现对照组**证明测试抓得到该缺陷、
7 全局页 × 2 底栏键＝14 组合遍历）；真机探针 `_scratch/probe-bottomnav.py` exit=7；
`rust-host/run_judge.ps1 --route-smoke` 的 (a)=0。

> ⚠️ 本节的四处代码改动曾在 2026-12-25 14:17 被一次「暂存树→项目树」的反向 cp
> 覆盖掉（rust-host-2 自述见 docs/STATUS.md 同日 14:2x 行），当日已按 mtime 判定
> 方向重做。**跨树同步先比 mtime/MD5 定方向再 cp，别用双向循环一把梭。**

---

## api.js 的 backend 显式注入（2026-12-25，外壳会话）

**缺陷**：`qml/lib/api.js` 是 `.pragma library`，而 Qt 共享 JS 库**看不到导入方 QML 的
上下文属性** ⇒ 旧实现在库内做 `typeof backend` 恒为 `"undefined"`，于是每次 invoke 都
静默走 mock 分支。真机后果：rust-host route-smoke 全程 `BRIDGE_CALL` 计数为 0，
save_settings 被 reject（「无 backend 且未注册 mock」），**所有页面在真机里一直显示
mock fixture 的假数据**。

**修法**（三处协同）：
1. `api.js` 新增 `setBackend(obj)` 与模块变量 `_backend`；`_probeBackend()` 改为判
   `!!_backend`。库内不再有 `typeof backend` 裸探测。
2. `invoke()` 三分支：① 已注入 ⇒ 直发 `backend.call`；② **尚未 setBackend ⇒ 入队挂起**
   （超过 `_queueMaxAgeMs`=5000ms 仍未接线则明确 reject，绝不拿假数据冒充）；
   ③ `setBackend(null)`（明确无 backend：qmllint／独立预览）⇒ 才走 registerMock。
   `setBackend` 幂等；传非对象非 null 的值被拒并保留既有引用。
3. 两个 QML 根各自接线（它们都看得见上下文属性 `backend`）：
   `App.qml` 的 `Component.onCompleted` 首段；`TrayPanel.qml` 同块首句（托盘面板是
   **另一个 load_root 根**，可能在主窗之前打开，不能指望主窗那次注入）。

**为何 onCompleted 足够早**：宿主 `register_object("backend")`（main.rs）早于
`load_root`；十个页面的首次 invoke 全部不早于各自的 `Component.onCompleted`，而其所在
子树挂在 AppShell 之下、晚于根创建 ⇒ 接线必在其前。即便如此仍不赌时序：② 的排队机制
保证接线迟到只会延迟、不会拿到假数据。

**验证**：node 冒烟 `tests/smoke/smoke-api-backend-inject.mjs` 27/27 —— 覆盖
「未接线挂起不入队」「setBackend 后重放并 resolve 真实载荷」「setBackend(null) 走 mock」
「超时明确 reject」「setBackend 非法值不破坏既有引用」「ok=false ⇒ reject 后端 message」
「静态核对两个根的接线点存在且在 load() 之前」。
