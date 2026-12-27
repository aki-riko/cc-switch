# PrismQML 语义控件对照表

> **用途**：给后续「把页面从只取 token 的手拼结构改成语义复合控件」的改造工作提供统一依据。
> **背景**：用户在真机窗口直评「布局就是一坨答辩，怀疑组件全是手搓没用 PrismQML 封装」。
> ui-verify 核查（`docs/MANUAL_TEST_RESULTS_2026-12-25.md` §20）：Fluent 引用 1336 处、裸 Text 0
> ⇒「手搓」不成立；但**页面只取 token（颜色/间距/圆角）、没用语义复合控件**，这一点属实。
> **产出日期**：2026-12-25。**本轮只写本文档，未改任何 qml、未碰 <PrismQML 仓库>。**
>
> 框架源码根：`<PrismQML 仓库>/prismqml/PrismQML/`（只读）。上游 React 参考：
> `<上游仓库>/src/`（只读）。
> 所有属性断言以源码 `property` 声明为准并附 `文件:行号`；未核实的写「未验证」，不猜属性名。
> **路径约定**：下表 `file:line` 中框架侧省略前缀 `prismqml/PrismQML/controls/`。

---

## 0. 先说结论：哪些控件值得换、哪些不必换

| 现状 | 数（本会话实测，见 §5 口径说明） |
|---|---|
| `Fluent.Label` | 301 —— **这是正常的**，Label 本就是文本基元，不是"手搓"的证据 |
| `Fluent.ScrollArea` / `SegmentedControl` | 8 / 8 —— 已在用 |
| `Fluent.SettingsCard` / `Card` / `InfoBar` | 5 / 4 / 3 —— 少量在用 |
| `Expander` / `CommandBar` / `Separator` / `State` / `Progress` / `Pivot` / `SelectorBar` / `TabBar` / `Table` / `List` / `Badge` | **全部 0** |

⇒ 真实问题不是"没用框架"，而是**语义结构层（卡片容器/提示条/折叠区/工具栏/表格/徽章）
一律用 Rectangle+Layout+token 手工重搭**。下表逐处给出替换目标。

---

## 1. 容器与设置类控件（源码核实结果）

### 1.1 Card — 通用卡片容器

- **导出**：`containers/qmldir:15` → `Card Card/Card.qml`；同族另有 `qmldir:16` → `ExampleCard`。
- **属性**（`Card/Card.qml`）：
  | 属性 | 类型 | 默认 | 行号 |
  |---|---|---|---|
  | `cardType` | int | `_skin.card.type_default` | :22 |
  | `borderRadius` | int | `_skin.surfaceRadius(_skin.radius.card)` | :23 |
  | `contentPadding` | int | `isHeader ? spacing.xxxl : spacing.l` | :26 |
  | `autoHeight` | bool | false | :30 |
  | `clickEnabled` | bool | false | :31 |
  | `interactionEnabled` | bool | true | :32 |
  | `title` | string | ""（仅 header 型用） | :33 |
  | alias `border` / `color` | — | 转发内部 `card.border/card.color` | :34 / :35 |
  | **default property** `content` | — | → `contentLoader.data` | :36 |
  - readonly：`hovered` :39-41、`pressed` :42、`isNormal/isElevated/isHeader` :46-48、`elevationOffset` :50-51。
  - `cardType` 取值域：`PrismEnums/Card.qml:9-14`（default/hover/elevated/header/setting/expander）。
  - 无 `required` 属性。
- **信号/槽位**：`signal clicked()`（Card.qml:55）；内部函数 `_isWindowHoverPointInElevationRegion()`（:58）。
- **框架示例**：`examples/pages/CardPage.qml:46、74、102、130`（例 :46-48
  `Fluent.Card { cardType: Fluent.Enums.card.type_default; autoHeight: true; … }`）。
- **用途**（注释原文）："Unified card component，Types: simple, normal, elevated, header"（Card.qml:14-15）。

### 1.2 ComponentCard — ⚠ 它不是 UI 卡片，是 gallery 演示包装器

- **导出**：`containers/qmldir:9` → `ComponentCard ComponentCard.qml`。
- **属性**：只有 `label: string=""`（:14）＋ default property `content` → `contentHost.children`（:15）；
  其余 `_contentWidth/_contentHeight/_labelWidth/_prismWidth/_effectiveWidth` 全 readonly（:16-22）。无 signal/function。
- **框架示例**：极多——`ButtonPage.qml:67-68`、`CardPage.qml:43/155/166`、`ContainerPage.qml:197`、
  `NavigationPage.qml:491/508`，典型形态 `ComponentCard { label: "xxx"; <组件> }`。
- **用途**（注释原文）："ComponentCard - Component demo wrapper. Displays a component with its label below"（:10-11）。

**Card vs ComponentCard 怎么选**（两者属性集除同名 default alias `content` 外互不重叠）：

| 手拼形态 | 映射到 |
|---|---|
| 有视觉容器语义、可能带点击/悬停反馈的卡片（Rectangle+radius+border+color） | **`Card`**（可点击时加 `clickEnabled: true` + `onClicked`） |
| 组件画廊里「一个组件＋下面一行名字标签」 | `ComponentCard` —— **项目页面里没有这种场景，不必用** |
| 纯分组容器（只是把子项框起来） | 两者都不必用；若要带标题的分组框用 **`GroupBox`**（§1.7） |

### 1.3 Expander — 可折叠内容区

- **导出**：`containers/qmldir:25` → `ExpanderCore`（核心实现）；`:26` → `Expander` ← `ExpanderEntry.qml`
  （后者是空壳继承 ExpanderCore，见 `Expander/ExpanderEntry.qml:7-9`）；`:27` → `GroupBox`。
- **属性**（`Expander/ExpanderCore.qml`——`Expander` 的全部可用面即这些）：
  alias `title`→`headerView.title`（:17）、`content`→`headerView.content`（:18）、
  `headerContent`（:32）、`wrapHeaderText`（:35）；`icon: string=""`（:19）；
  `expanded: bool=false`（:20）；`disabled: bool=false`（:21）；`contentPadding: int=Enums.spacing.l`（:26）；
  `borderWidth: real`（:27）；`borderColor: color`（:28）；`onWidgetAdded: var=null`（:37）；
  **default property** `expandContent` → `contentArea.data`（:29）。
  readonly：`_radius` :40、`_surfaceBorderColor` :41、`hovered` :42、`pressed` :43。
- **信号/槽位**：`signal toggled(bool expanded)`（:46）；function `isExpanded()`:51、`toggle()`:57、
  `expand()`:64、`collapse()`:69、`addHeaderWidget(widget)`:74、`addExpandWidget(widget)`:82。
- **框架示例**：`examples/pages/CardPage.qml:169-175`（`Fluent.Expander { title: "Expander"; content: …; Fluent.Label{…} }`）。
- **用途**：ExpanderEntry.qml:7 注释原文「Expander - Inherits ExpanderCore 展开器继承ExpanderCore」；
  功能描述为推断（头部标题＋可折叠展开区）。

### 1.4 CommandBar — 工具栏命令条

- **导出**：`containers/qmldir:8` → `CommandBar` ← `CommandBar/CommandBarEntry.qml`；
  内部 `CommandBar/_internal/CommandBarCore.qml`、`CommandBarSurface.qml` 未在 qmldir 单独导出。
- **属性**（`CommandBarEntry.qml`）：`layoutFillWidth: bool=true`（:19）、`layoutFillHeight: bool=false`（:20）、
  `layoutAlignment: int=0`（:21）、`type: int=Enums.commandBar.type_default`（:24；:11 注释注明
  type_view 为带阴影卡片形态）、`primaryCommands: var=[]`（:28）、`secondaryCommands: var=[]`（:29）
  ——元素结构见 :27 注释 `[{text, icon, enabled, checkable, checked, separator}]`、`iconSize`（:32）、
  `buttonStyle`（:33）、`tight: bool`（:34）、`spacing: int`（:35）、`showLabels: bool=false`（:36）、
  alias `commands` → `control.primaryCommands`（:39）、`a11yName: string=""`（:41）。
- **信号**（无 public function）：`actionTriggered(int index, var action)`（:44）、
  `secondaryActionTriggered(int index, var action)`（:45）、`commandClicked(int index, string text)`（:46）。
- **框架示例**：`examples/pages/NavigationPage.qml:493-497`（`CommandBar { type: Fluent.Enums.commandBar.type_view;
  primaryCommands: [{text:…, icon:…}, …, {separator:true}, …] }`）；同页 :509 起有 `secondaryCommands` 用法。
  框架内部宿主：`Enums.qml:175`、`SkinContext.qml:341`。
- **用途**（注释原文）："CommandBar - Fluent Design command bar"（CommandBarEntry.qml:11）。
  主命令直接展示、次命令收进溢出菜单（`_internal/CommandBarCore.qml:28-39`）。

### 1.5 Separator — 分隔线

- **导出**：`containers/qmldir:45` → `Separator`（无独立子目录 qmldir）。
- **属性**（`Separator/Separator.qml`）：`type: int=0`（:16；0=horizontal/1=vertical，枚举见
  `PrismEnums/Separator.qml:9-10`）、`lineWidth: real`（默认 `effectiveSkinContext.border.thin`，:17）、
  `lineLength: real=0`（0＝自动填充，:18）、`lineColor: color`（默认 `stateColor.divider`，:19）；
  readonly `isHorizontal` :22、`autoFill` :23。无 signal/function/default property。
- **框架示例**：`examples/pages/ContainerPage.qml:183`；框架内部 `Card/ExampleCard.qml:156-160`。
- **用途**（注释原文）："Unified separator component"，用法注释在 Separator.qml:10-11。

### 1.6 ScrollArea — 统一滚动区（项目已在用）

- **导出**：`containers/qmldir:40` → `ScrollArea`。
- **属性**（`containers/ScrollArea.qml`）：`type: int=Enums.scroll.type_default`（:22，三模式见 :13-16 注释）、
  `showScrollBar`（:25）、`scrollBarWidth`（:26）、`smoothScroll`（:27）、`dragScrollEnabled`（:29）、
  `cursorShapeResolver`（:31）、`scrollDuration`（:32）、`scrollStep`（:33）、`scrollEasing=Easing.OutQuart`（:34）、
  `orientation`（:35）、`padding`（:36）、**default property** `content` → `defaultLoader.content`（:39）；
  列表/网格模式专有：`model`（:42）、`delegate`（:43）、`itemHeight=40`（:44）、`cellWidth/cellHeight`（:45-46）、
  `gridReuseItems`（:47）、`currentIndex=-1`（:48）、`selectable`（:49）、`listSpacing`（:51）、
  `reuseItems`（:52）、`listCacheBuffer`（:53）、`delegateAsync`（:54）、`alwaysShowScrollBar`（:55）、
  `bounceEnabled`（:56）、`preferredWidth/preferredHeight`（:58-59）；
  readonly `contentY`:62、`contentHeight`:63、`count`:64、`flickableItem`:65。
- **信号/槽位**：`itemClicked(int,var)`（:71）、`indexChanged(int)`（:72）；function `smoothScrollTo`:75、
  `smoothScrollBy`:76、`scrollToIndex`:77、`scrollToTop`:78、`scrollToBottom`:79、`setCellSize(w,h)`:91。
- **框架示例**：大量页面以它为根容器，如 `examples/pages/ButtonPage.qml:44`、`AutoUpdatePage.qml:58`。
- **用途**（注释原文）："Unified scroll area with virtualization support，Control via type property"（:12-16）。
- ⚠ **改造提示**：它有 `type_list`/`type_grid` 虚拟化模式（`model`+`delegate`），项目里的长列表
  （会话列表、技能列表）目前是 `Repeater` 塞在 ColumnLayout 里——数据量大时才值得换，短列表不必。

### 1.7 GroupBox — 带标题的分组框（Expander 同目录，顺带核实）

- **属性**（`Expander/GroupBox.qml`）：`title: string=""`（:18）、`checkable=false`（:19）、`checked=true`（:20）、
  `flat=false`（:21）、`alignment=Qt.AlignLeft`（:22）、**default property** `content` → `contentArea.data`（:23）、
  `titleBgColor: color`（:26）。
- **信号/槽位**：`toggled(bool checked)`（:49）、`clicked(bool checked)`（:50）；
  function `setChecked(value)`:53、`isChecked()`:60、`getTitle()`:64。
- **框架示例**：`examples/pages/ContainerPage.qml:198`。用途为推断（带可选复选框的分组边框容器）。

### 1.8 SettingsCard — 设置项卡片（一个控件覆盖十种交互形态）

- **导出**：`settings/qmldir:6` → `SettingsCard` ← `settings/SettingsCard/SettingsCard.qml`；
  同目录还有 `:4` `SettingsCardCore`、`:5` `SettingsCardContent`、`:7` `SettingsCardGroup`。
- **属性**（`SettingsCard/SettingsCard.qml`；`type` 枚举见 `PrismEnums/SettingsCard.qml:10-20`：
  push/primary_push/hyperlink/switch/combobox/range/shortcut/multi_selection/options/folder_list/color）：
  - `type: int=Enums.settingCard.type_push`（:16）
  - 通用：`icon`/`title`/`content`（:19-21）、`disabled`（:22）、`expanded`（:25）
  - 按钮型：`buttonText`（:28）、`isPrimary`（:29）
  - 超链接：`url`/`linkText`（:32-33）
  - 开关：`checked`（:36）、`onText`/`offText`（:37-38）
  - 下拉：`model`（:41）、`currentIndex=-1`（:42）、`currentText`（:43）、`placeholderText`（:44）
  - 滑块：`value/from/to/stepSize`（:47-50，默认 0/0/100/1）
  - 快捷键：`shortcut`/`shortcutPlaceholder`（:53-54）
  - 选项组：`options`（:57）、`selectedIndex=0`（:58）、`selectedText`（:59）
  - 文件夹列表：`folders`/`directory`/`addButtonText`（:63-65）
  - 颜色：`defaultColor`/`customColor`（:68-69）、`useCustomColor`（:70）、三个文案属性（:71-73）
  - readonly 派生：`isExpandType` :77、`currentColor` :80、`_safeModel/_safeOptions/_safeFolders` :86-94
  - **无 default property、无 required 属性**（内容全按 type 自动渲染 ⇒ 不能往里塞任意子项）
- **信号**（:97-111）：`clicked()`、`toggled(bool)`、`switchToggled(bool)`、`indexSelected(int)`、
  `textSelected(string)`、`rangeChanged(real)`、`colorPicked(color)`、`shortcutRecorded(string)`、
  `linkActivated()`、`expandToggled(bool)`、`optionSelected(int,string)`、`folderAppended(string)`、
  `folderDeleted(string)`、`foldersUpdated(var)`、`customColorPicked(color)`。
- **函数**：`isChecked()`:119、`setValue(val)`:121、`getValue()`:146、`toggle()`:163、
  `setExpanded(isExpand)`:168、`addFolder(folder)`:175、`removeFolder(folder)`:188、`clearFolders()`:198。
- **框架示例**：`examples/pages/CardPage.qml:158-165`（基础）；`examples/pages/SettingsPage.qml:44` 起
  （功能用法，如 :55-60 combobox：`type: Fluent.Enums.settingCard.type_combobox; model: …;
  currentIndex: …; onIndexSelected: function(idx)…`）。
- **用途**（注释原文）："Unified setting card component. Supports both normal and expandable modes.
  Auto-render content based on type"（SettingsCard.qml:9-11）。
- **配套** `SettingsCardGroup`：`title`（:14）、`spacing`（:15）、**default property** `cards` → `cardColumn.data`（:18）；
  function `addCard`:21、`removeCard`:27、`clearCards`:31；无信号。示例 `examples/pages/SettingsPage.qml:39、128`。
- **内部型** `SettingsCardCore`（继承 Card，:14）：`icon`:18、alias title/content :19-20、`disabled`:21、
  `expandable=false`:24、`expanded=false`:25、default property `contentItem`→`contentArea.data`:29；
  function `addRightWidget(widget)`:33、`addExpandWidget(widget)`:38。注释原文
  "Pure container mode: user adds widgets via addRightWidget()"（:12）——**要往设置行里放自定义控件时用它**。

---

## 2. 反馈 / 数据 / 导航 / 对话框类（源码核实结果）

### 2.1 InfoBar — 语义提示条（正是「错误条」的封装）

- **导出**：`feedback/qmldir:8` → `InfoBar` ← `InfoBar/InfoBarEntry.qml`；`:7` → `InfoBarCore`。
  `InfoBarEntry.qml:8` 只是 `InfoBarCore {}` 空继承（注释原文 "InfoBarCore已实现所有功能"，:10）⇒ **API 全在 `InfoBarCore.qml`**。
- **属性**（`InfoBar/InfoBarCore.qml`；无 required、无 default property）：
  | 属性 | 类型/默认 | 行号 |
  |---|---|---|
  | `title` / `message` | string "" / "" | :15 / :16（`content` 是 `message` 的 alias，:17） |
  | **`severity`** | string `"info"` | :18 |
  | `closable` | bool true | :19 |
  | `duration` | int | :20 |
  | `icon` | string | :21 |
  | `position` | int（默认 `Enums.notification.posBottomLeft`） | :22 |
  | `desktopMode` | bool | :23 |
  | `orient` | int = Qt.Horizontal | :26 |
  | `customContent` | alias | :30 |
  | 进度形态 | `feature`=feature_normal(:42)、`progress` real 0–1(:43)、`completeDuration`(:44) |
- **`severity` 取值域**（权威出处 `PrismEnums/Notification.qml:83-93` 的 `getSeverityLevel()`）：
  `info`(0) / `success`(1) / `warning`(2) / `error`(3) / `attention`(4) / `processing`(5) / `caution`(6)。
  颜色与图标由它派生（`InfoBarCore.qml:58-60` → `getSeverityIcon()` at Notification.qml:97-107）。
- **信号/槽位**：`signal closed()`（:97）；function `show()`:100、`hide()`:109、`close()`:118（＝hide 别名）。
- **框架示例**：`examples/pages/_internal/FeedbackNotificationShowcase.qml:24-28`（五种 severity 各一条，
  含 `severity: "error"; duration: Enums.duration.persistent`）；`FeedbackProgressShowcase.qml:48-56`
  （`feature: Enums.notification.feature_progress_bar; progress: 0.6`）。
- **用途**（注释原文）："InfoBarCore - Fluent style info bar 信息提示条"（:10）。

### 2.2 State 系列 —— ⚠ **不存在叫 `State` 的导出类型**

`feedback/qmldir:22-25` ＋ 根 `qmldir:155-159` 导出的是五个具体件，"State" 只是枚举命名空间
（`Enums.state.*` 见 `PrismEnums/State.qml:9-11`：type_result=0 / type_no_data=1 / type_no_internet=2）。

| 类型 | 关键属性 | 信号 | 出处 |
|---|---|---|---|
| `EmptyDataState` | `image`(:15)、`title`(:16 默认译 no_data)、`imageWidth/Height`(:17-18) | 无 | `State/EmptyDataState.qml`；注释原文 :11 |
| `OfflineState` | `title`(:76)、`retryText`(:77)、`imageWidth/Height`(:78-79) | `retried()`(:94) | `State/OfflineState.qml`；注释 :71-72 |
| `ResultState` | `state: string="success"`(:17，取值 success/error/warning/empty/loading)、`title`(:174)、`description`(:175)、`actionText`(:176) | `actionClicked()`(:195) | `State/ResultState.qml`；图标映射 :180-189 |
| `Skeleton` | `loading=true`(:14)、`shape`(:15，rect/circle/rounded 见 :26-30) | 方法 `start()/stop()`(:35-42) | `State/Skeleton.qml`；注释原文 :9 |
| **`StateWidget`** | `stateType`=type_no_data(:18)、`severity`(:19)、`icon/title/description/actionText/imageWidth/imageHeight`(:20-25) | `actionClicked()`(:84) | `State/StateWidget.qml` —— **上三者的统一入口**，仅根 qmldir:159 导出 |

- **回答「State 是不是状态徽章」**：**不是**。这一族是整页占位状态（空数据／断网／结果页）；
  「状态徽章」语义在 data 组的 `Tag` / `Badge`（§2.4）。判据：`Enums.state.type_*` 三值与三个整块占位组件逐一对应。
- severity→颜色权威映射：`PrismEnums/StatusLevel.qml:100-133` 的 `getColor(severity)`。
- **框架示例**：`examples/pages/FeedbackPage.qml:171-174`（StateWidget 四种 stateType）、`:83-85`（Skeleton 三种 shape）。
  EmptyDataState / OfflineState / ResultState 作为独立类型在 examples 下**未见直接实例化**（仅 StateWidget 内部使用）。

### 2.3 Progress 族（项目 0 用量；无 Spinner 类型）

- **导出**：`feedback/qmldir:16-19`（`Progress`、`ProgressCore`、`ProgressBar`、`ProgressRing`）。
  ⚠ 目录内**没有独立的 Spinner 类型**——`ls controls/feedback/Progress` 只有那四个文件＋`_internal`。
- **Progress**（统一门面，注释 :9-11 "统一进度组件 / Types: type_bar / type_bar_filled / type_ring"）：
  `type`=type_bar(:16，取值见 `PrismEnums/Progress.qml:9-11`)、`value/from/to`(:19-21)、alias `minimum/maximum`(:22-23)、
  `indeterminate/paused/error/running`(:26-29)、`strokeWidth/text/showText`(:32-34)；
  function `setRange/pause/resume/isPaused/isError/start/stop`(:40-46)。
- **ProgressCore**（基类）：`value/from/to`、`indeterminate/paused/error`(:14-22)、`a11yName`(:25)、
  分主题色 `fillColorLight/Dark, trackColorLight/Dark`(:28-32)；function `reset()`:58、`setFillColor/setTrackColor`(:84-92)、`getValue/getPosition`(:102-109)。
- **ProgressBar**：继承 ProgressCore（:99），仅覆写尺寸（:104-105），无新属性。
- **ProgressRing**：`value/from/to/indeterminate/paused/strokeWidth`(:13-18)、`indeterminateStyle`(:19)、`color`(:33)；
  ⚠ `start()/stop()` 语义特殊（:51-52：start＝开始转圈，非"开始计时"）。
- **示例**：`examples/pages/FeedbackPage.qml:58-67`（五种形态全覆盖）；`examples/demo_neo.py:119`。

### 2.4 Label — `type_*` 完整取值表（项目在用，此处给全表以免继续靠猜）

- **导出**：根 `qmldir:91` 与 `data/qmldir:3` → `Label` ← `data/Label/Label.qml`（`Text` 的子类，:12）。
- **属性**：`skinContext`(:16)、**`type: int`**（默认 `effectiveSkinContext.label.type_body`，:17）、
  `url`(:18，超链接用)、`underlineOnHover=true`(:19)、`customTextColor`(:21)。无 required、无 default property。
- **信号/方法**：`signal clicked()`(:110)；`clear()/getText()/getUrl()/setWordWrap()`(:114-121)。
- **`Fluent.Enums.label.*` 完整取值表**（定义处 `PrismEnums/Label.qml:11-19`，经 `Enums.qml:276` alias 暴露）：

  | 枚举 | 值 | 注释标称字号 |
  |---|---|---|
  | `type_body` | 0 | 14px |
  | `type_body_strong` | 1 | 14px DemiBold |
  | `type_body_small` | 2 | 13px |
  | `type_caption` | 3 | 12px |
  | `type_subtitle` | 4 | 20px |
  | `type_title` | 5 | 28px |
  | `type_title_large` | 6 | 40px |
  | `type_display` | 7 | 68px |
  | `type_hyperlink` | 8 | — |

  ⇒ **共 9 个，无更多**。⚠ 实际像素由 typography token 决定（`Label.qml:41-62`，如 type_title → `typography.displayLarge`），
  表中 px 是近似宣传值，别当精确值用。
- **示例**：`examples/pages/LabelPage.qml:43-50`（九个 type 各一行；:49 即 `type_caption`，:50 为 hyperlink+url）。

### 2.5 List / Table —— 高低阶两档，别选错档

- **List**（`data/qmldir:2-5`）：低阶 `ListView`（`framed`:25、alias model/delegate :26-27、readonly count:31、currentIndex:32）；
  高阶 **`ListWidget`**（`cardColor/borderRadius`:21-22、选择模式常量 :26-30、`model`(:34)、`itemDelegate`:53；
  信号 `itemClicked/itemDoubleClicked/...` :71-77；QListWidget 风格方法族 :83-226）。
  `ListWidgetItem`：required `itemIndex`(:17)/`itemData`(:18)、`selected/hovered/pressed`(:21-23)、信号 :50-51。
  另有 TreeView/TreeWidget（`List/TreeWidget/`，注释区分同高低阶模式）。
  定位原文（ListView.qml:18-20）："ListView = QListView 等价物…只渲染；ListWidget = QListWidget 等价物，自带 model + addItem/insertItem 等便利 API"。
- **Table**（`data/qmldir:17-18`）：低阶 `TableView`（`columns`:32，列对象形状见 :14-23 注释 `{text,width,fillWidth}`、width≥1 为像素／<1 为比例；
  方法 scrollToTop/scrollToBottom/columnWidth :42-59）；
  高阶 **`TableWidget`**（`tableData`:21、`columns`:22、分页 `showPagination/currentPage/totalPages`:68-71、
  排序 :48-50；信号 `rowClicked/cellClicked/sortChanged/pageChanged/...`:103-115；方法族 addRow/removeRow/setItem/toggleSort 等 :197-292）。
- **示例**：`examples/pages/MenuPage.qml:82-90`（ListWidget 赋 model 数组）、`:146-160`（TableWidget 带 columns+tableData）、`:262`（TableView）。

### 2.6 Badge / Tag —— 「状态徽章」在这里，不在 State

- **Badge**（`data/qmldir:7`；注释 :12-14 "Supports: count, text, icon, dot modes"）：
  `level`=statusLevel.error(:20，:19 注释指明用 statusLevel)、`count=0/maxCount=99/text/icon/dot/showZero`(:23-28)、
  锚定 `target: Item`(:34)、`anchorPosition`(:35，取值域 `PrismEnums/Position.qml:9-18`)。
- **Tag**（`data/qmldir:16`；注释 :10-11 "状态标签组件…带颜色点和文字"）：
  `status`=statusLevel.info(:16)、`text/showDot/showBorder/borderColorLight/Dark/iconSize`(:17-22)；
  status→字符串映射 :23-33；statusLevel 取值域 `PrismEnums/StatusLevel.qml:20-26`
  （info=0/success=1/warning=2/error=3/attention=4/processing=5/caution=6）。
- **示例**：`examples/demo_neo.py:99-100`；`examples/pages/LabelPage.qml:65-74`（Badge 各形态）、`:140-144`（Tag 各 status）。

### 2.7 导航四件套的适用判据（⚠ 四者都不是「下拉选择」）

下拉选择在本框架属 inputs 组的 ComboBox 家族（根 `qmldir:197-204`；属性本轮未逐行核实，列入未验证清单）。

| 需求 | 选谁 | 判据（属性/注释证据） |
|---|---|---|
| **顶部页签**（多标签、可关/可拖排/带「＋」） | `TabBar` / `TabWidget` | 唯一具备 `closable/showAddButton/movable/detailsEnabled/contextMenuEnabled`（TabBar.qml:27-32）与 `tabClosed/tabAddClicked/tabsReordered` 信号（:92-98）；且只有它的 item 结构携带 `content`（:25 `[{title,icon,content?}]`），TabWidget 用它组合页面区（TabWidget.qml:10-11） |
| **二选一/多选一分段切换**（有底槽） | `SegmentedControl` | 根容器是 Rectangle 底槽 ＋ `showIndicator` 滑动块（:14/:22）；SelectorBar.qml:13 自称是其 "chrome-less sibling" |
| **一小组视图的扁平切换条**（无底槽、可溢出滚动） | `SelectorBar` | 头注释自述（:11-16 "small set of views" / "chrome-less" / "scrolls when overflow"）＋ `scrollable/maxScrollOffset/scrollOffset`(:40-43)、`revealCurrent()`(:90) |
| **导航式透视切换**（文字导航项＋指示条） | `Pivot` | 注释 "Pivot navigation component"（:10-11）；无 close/move 能力；默认字号 `subtitle`（Pivot.qml:21）而 SegmentedControl 默认 `body`（:20）⇒ Pivot 视觉更"大标题级" |

其余属性要点：
- **Pivot**：`items=[]`(:18)、`currentIndex=0`(:19)、`indicatorSize/itemFontSize/iconSize`(:20-22)、
  `indicatorAnimationEnabled=true`(:23)、`orientation`(:24)；item 支持字符串或 `{key,text,icon}`
  （`_internal/PivotItem.qml:22-24`）；信号 `itemClicked(int,bool)`(:39)、`currentItemChanged(string)`(:40)；
  function `setCurrentIndex(idx)`:43、`setCurrentItem(key)`:67、`addItem`:78、`getCurrentKey()`:84。
  示例 `NavigationPage.qml:145`。
- **SegmentedControl**：与 Pivot 几乎同构（`items`:17、`currentIndex`:18、尺寸 :19-21、
  **`showIndicator=true`:22**、`orientation`:23；信号/方法 :37-38/:41-105）。示例 `NavigationPage.qml:144`。
- **SelectorBar**：`items`(:21)、`currentIndex`(:22)、`orientation`(:23)、`itemFontSize/iconSize`(:24-25)、
  `pillAnimationEnabled`(:26)、`scrollDuration`(:28)、只读 `scrollable/maxScrollOffset/scrollOffset`(:40-43)。
  示例 `NavigationPage.qml:163-231`（三变体：横向／竖向／窄宽溢出滚动）。
- **TabBar / TabWidget**：`tabs`(:25)、`currentIndex`(:26)、`closable/showAddButton/movable/detailsEnabled/contextMenuEnabled`(:27-32)、
  尺寸 `tabBarHeight/tabWidth/minimumTabWidth/maximumTabWidth`(:33-39)、`canCloseTab` 回调(:41)、
  `orientation/stripWidth`(:44-47)；信号族 :89-98；方法族 addTab/insertTab/removeTab/clear/tabText/setTabText 等 :101-171。
  TabWidget 的属性全是对内部 tabBar 的 alias（:19-37）、信号转发（:54-60）。
  示例 `MenuPage.qml:416-428`（TabWidget：closable+addButton+每 tab 带 content）、`:436-446`（独立 TabBar，movable）。

### 2.8 dialogs —— 打开/关闭 API（含项目已用的 MaskedDialog）

继承链：`OverlayDialogCore(Item)` → `DialogBoxCore` / `MaskedDialog` / `ProgressDialog`；
`DialogBoxCore` → `ConfirmDialog` / `MessageBox` / `UpdateDialog`；`FlyoutSheet` 是独立 `Window`（:15）。

- **`OverlayDialogCore`**（根 qmldir:231，基类）：`dismissOnScrimClick=false`(:24)、`draggable=false`(:25)、
  `overlayTarget: Item=null`(:30，null＝窗口级覆盖，默认升到 `Window.window.contentItem`，见 :122-126)、
  `maskColor`(:32，默认 `stateColor.maskHeavy`)。
  **打开/关闭 API：`open()`:53、`accept()`:80、`reject()`:88、`close()`:96**；信号 `accepted/rejected/closed`(:48-50)。
  ⚠ **没有 `openFor(...)` 之类的入参方法**——参数靠声明时设属性。模态实现是「重 parent 到覆盖层＋事件拦截」（:67-74），非原生 Window 独占。
- **`MaskedDialog`**（根 qmldir:232；**项目在用**，如 RequestDetailDialog）：继承上者（:15），
  注释 :10-12 "带半透明遮罩层的对话框…填满父窗口，中心放置 dialogBody"；
  **default property `bodyContent` → `dialogBody.data`**（:20）、readonly alias `body`(:23)；open/close 全继承。
- **`DialogBoxCore`**（根 qmldir:234）：`actionsVisible=true`(:18)、`footer: Component`(:19)、`a11yName`(:22)、
  `contentWidth=-1`(:33)、**default property `bodyContent` → `bodyLayout.data`**(:36)；function validate/accept/reject(:52-68)。
- **`MessageBox`**（根 qmldir:233）：`title/content`(:16-17)、`contentCopyable=false`(:18)、`minWidth`(:19)、
  `confirmText/cancelText`(:20-21)、`yesButtonVisible/cancelButtonVisible=true`(:22-23)。
  示例 `examples/pages/FeedbackPage.qml:383-406`（六变体）、触发处 `:190-201`。
- **`ConfirmDialog`**（根 qmldir:235）：头注释 :13-38 即官方 API 文档（含 `deleteConfirm.open()` 样例）。
  `level`=statusLevel.warning(:43)、`title/message`(:44-48)、`messageAlignment`(:49)、
  `confirmText/cancelText/confirmIcon`(:50-55)、`destructive`(:56)、**`countdown=0`(:57，>0 秒内主按钮禁用防误点)**、
  readonly `isOpen`(:61)；信号 `confirmed()/cancelled()`(:101-102)。示例：框架 tests
  `tests/qml/test_dialog_submission_idempotence.py:108-120`（examples 目录内未见）。
- **`ProgressDialog`**（根 qmldir:238）：`title/content`(:24-25)、`progressIcon`(:26)、`ringSize/ringStrokeWidth`(:27-28)、
  `maxWaitingTime=-1`(:29)、**`progress=-1`(:30，-1＝不确定转圈，0–100＝确定百分比)**；信号 `timeout()`(:48)。
  示例 `FeedbackPage.qml:407/:199/:408`。
- **`FlyoutSheet`**（根 qmldir:237；独立 Window :15）：`contentComponent`(:19)、
  `confirmText/cancelText/showCancelButton=true/deleteOnClose=true`(:20-23)、`targetItem`(:26)、`isOpen`(:27)；
  信号 :35-36；⚠ **`open(target)`(:39) 是全组唯一的入参式 open**（映射全局坐标后 show+raise+requestActivate，:41-49）、`close()`(:52)。
- **`UpdateDialog`**（根 qmldir:236，注意 `dialogs/qmldir` **未列**它）：`version/currentVersion/notes`(:41-43，Markdown)、
  `confirmText/cancelText`(:44-50)、readonly `isOpen`(:53)；信号 :58-59。样例原文见 :19-27。

---

## 3. 手拼语义结构 → 建议替换目标（含上游对应组件）

> 「上游对应」列指 `<上游仓库>/src/` 里的 React 组件（只读参考）。
> 已核实的上游组件名：`components/ui/notice.tsx` 导出 `Notice`/`NoticeSlot`、
> `segmented-control.tsx` 导出 `SegmentedControl`、`page-tabs.tsx` 导出 `PageTabs`、
> `collapsible.tsx` 导出 `Collapsible`/`CollapsibleTrigger`/`CollapsibleContent`、
> `badge.tsx` 导出 `Badge`、`switch.tsx` 导出 `Switch`；
> `components/settings/SettingsCard` 系（上游 `<SettingsCard>` 用了 9 处、`<Badge>` 2 处）。

### 3.1 卡片容器（最高频，47 处三件套）

**手拼形态**：`Rectangle { radius: Fluent.Enums.radius.medium; color: Fluent.Enums.cardColor; border.width: 1; border.color: … }`
＋内嵌 `ColumnLayout`。全项目命中 **47 处**，分布 11 个文件：
`apps/AppsPage`、`apps/CliInstallSection`、`mcp/McpDiscoveryDialog`、`mcp/McpPage`、
`plugins/PluginsPage`、`sessions/MessageBubble`、`settings/SettingsPage`、`skills/SkillsPage`、
`usage/RequestDetailDialog`、`usage/UsagePage`、`usage/UsageTrendChart`。

**建议**：→ **`Fluent.Card`**（§1.1）。映射要点：
- 圆角/底色/边框三项由 Card 按 `cardType` 给（`PrismEnums/Card.qml:9-14`），**不要再手写** `radius`/`color`/`border`；
  Card 另有 alias `border`/`color`（:34/:35）可在确需覆写时用。
- 内边距用 `contentPadding`（默认 `spacing.l`，:26），别再写 `anchors.margins`。
- 高度交给 `autoHeight: true`（:30），替代手算 `implicitHeight: col.implicitHeight + spacing.xl`
  （该写法在项目里出现于 CliInstallSection.qml:43、AppsPage.qml:305、AuthPage.qml:282 等）。
- 可点击的卡片加 `clickEnabled: true` + `onClicked`（:31/:55），替代内嵌 MouseArea
  （项目现状：UsagePage 请求日志行的整行点击是 RowLayout 内 MouseArea）。
- 上游对应：各页的卡片容器在上游是 Tailwind `rounded-* bg-card border` 组合
  （例 `components/mcp/UnifiedMcpPanel.tsx:868` 一带），**上游本身也没有语义卡片组件**——
  ⇒ 这一项换 Card 属"向框架要语义"，不是"向上游对齐"，改完视觉会变，须逐页截图对比。

### 3.2 设置行 → `Fluent.SettingsCard`（项目已有正例，扩用即可）

**现状**：`Components.AppSwitchRow`（`qml/components/AppSwitchRow.qml:12` 内部即用 `Fluent.SettingsCard`）
被 SettingsPage 用了 4+ 处、PluginsPage 1 处；但 SettingsPage 另有 **17 处** `checked:`/`onToggled` 手拼开关行。
直接用 `Fluent.SettingsCard` 的还有 SettingsPage.qml:1930、:1978、shell/AppearanceSection.qml:24、:51。

**建议**：手拼开关行 → `Fluent.SettingsCard { type: Enums.settingCard.type_switch; checked: …; onSwitchToggled: … }`
（属性 :36-38、信号 :97-111）。需要往行里放自定义控件时改用 **`SettingsCardCore`** ＋ `addRightWidget()`
（§1.8）。分组标题＋一组卡片 → `SettingsCardGroup { title: … }`（default property `cards`，:18）。
上游对应：`components/settings/*.tsx` 里的 `<SettingsCard>`（上游自己就用这个语义控件，共 9 处）——
**这一项是最干净的替换，上下游同名同义。**

### 3.3 错误提示条 → `Fluent.InfoBar`（项目已有 3 处在用）

**手拼形态**（用户点名问题四「错误态把 serde 原文直接贴上界面」）：
```
Fluent.Label { text: "加载失败：" + page.loadError; wrapMode: Text.WordWrap;
               customTextColor: Fluent.Enums.statusLevel.getColorByLevel(...) }
```
出现处（7 处，均为「前缀中文 + 冒号 + 原始 error 文本」直贴）：
`apps/AppsPage.qml:269`、`apps/CliInstallSection.qml:671`、`auth/AuthPage.qml:232`、
`prompts/PromptsPage.qml:347`、`providers/ProvidersPage.qml:347`、`sessions/SessionsPage.qml:1084`、
`usage/RequestDetailDialog.qml:145`。外层多为 `ColumnLayout`＋裸 Label，无边框无图标。

**建议**：→ **`Fluent.InfoBar`**（项目既有正例：`providers/CodexStaleNotice.qml:166`、
`settings/SettingsPage.qml:2407/2411`）。**属性与取值域（§2.1 已核实，不必再猜）**：
`title` / `message`（或 alias `content`）承载文案，`severity` 取
`error`/`warning`/`info`/`success`/`attention`/`processing`/`caution` 之一（权威出处
`PrismEnums/Notification.qml:83-93`）——错误条应设 `severity: "error"`，颜色与图标由它派生，
**不要再手写 `customTextColor: statusLevel.getColorByLevel(...)`**（那正是当前 7 处的做法）。
`closable` 默认 true；要常驻不自动消失用 `duration: Enums.duration.persistent`
（框架示例 FeedbackNotificationShowcase.qml:24-28 的写法）。
上游对应：`components/ui/notice.tsx` 的 `Notice`/`NoticeSlot`（上游 `UnifiedMcpPanel.tsx` 即用 NoticeSlot）。
另注：**serde 原文是否该整段上屏是产品判断**，不是控件替换能解决的——建议原文折进
`customContent`（InfoBarCore.qml:30 的 alias）或可展开区，主文案给人类可读摘要。这条要指挥官定。

### 3.4 空态 → `Components.EmptyState`（项目已有，部分页面漏用）

**现状**：EmptyState 已被 mcp(2)/providers(1)/settings(3)/skills(2) 使用；
但 `usage/UsagePage.qml:949-956` 是手拼空态（居中 `Fluent.Label` ＋ `usage.noData`）。

**建议**：手拼空态 → `Components.EmptyState`（`qml/components/EmptyState.qml`：`title`:14、`icon`:15、
default property `actionItems`:16，内部即 `Fluent.EmptyDataState`）。**这是项目自有封装，优先于直接用框架件。**
框架侧另有三个同族可选（§2.2）：`OfflineState`（断网＋重试，带 `retried()` 信号）、
`ResultState`（成功/失败/警告/空/加载五态，带 `actionClicked()`）、以及三者的统一入口 `StateWidget`。
⚠ **`State` 不是一个可直接用的类型名**——写 `Fluent.State` 会解析失败，须写具体件名或 `StateWidget`。

### 3.5 工具栏行 → `Fluent.CommandBar` 或保持 Flow（视是否有溢出需求）

**现状**：各页顶部工具行手拼 `Flow`/`RowLayout`＋若干 `Components.AppButton`。
MCP 页已有一处因裁切改成 Flow（`mcp/McpPage.qml:466-476` 注释记载了这次改动与原因）。

**建议**：分两种情况——
- **纯按钮排布、宽度够就一行**：保持现状（Flow 折行已解决裁切），不必换 CommandBar。
- **有「更多」溢出语义**（命令多到放不下）：→ `Fluent.CommandBar` ＋ `primaryCommands`/`secondaryCommands`
  （§1.4；次命令自动进溢出菜单），并订阅 `actionTriggered(int index, var action)`（:44）。
⚠ 不要为了"用上框架控件"而把所有工具行都换成 CommandBar——它的数据驱动形态（数组＋回调）会
改变现有 `onClicked` 直连写法，属行为改动而非等价替换。

### 3.6 折叠区 → `Fluent.Expander`（项目 0 用量，存在手拼可折叠处）

**建议**：需要「默认收起、点开看详情」的地方 → `Fluent.Expander`（§1.3），
内容放 default property `expandContent`，展开态用 `expanded`/`onToggled`（:20/:46）。
上游对应：`components/ui/collapsible.tsx` 的 `Collapsible`/`CollapsibleTrigger`/`CollapsibleContent`。
**具体哪几处该换需逐页确认**——本轮未逐页枚举（见 §5 未完成项）。

### 3.7 分组标题 / 徽章 / 表格（§2 已核实，此处给定论）

- **分组标题**：框架**没有**专门的「节标题」控件——`Label` 的 `type_subtitle`(20px)/`type_title`(28px)
  就是它的承载方式（§2.4 取值表）。⇒ 项目现有 20 处 `type_subtitle`/`type_title` 小标题**形态是对的，不必换控件**；
  若要「标题＋一组卡片」的结构，用 `SettingsCardGroup { title }`（§1.8，仅适用于设置类分组）。
- **徽章**：→ **`Badge`**（count/text/icon/dot 四模式，`level` 取 statusLevel int）或 **`Tag`**
  （带颜色点的状态标签，`status` 取 statusLevel int）。§2.6。
  ⚠ 注意「状态徽章」不在 State 族——`Fluent.State` 这个类型名不存在（§2.2）。
  上游对应：`components/ui/badge.tsx` 导出 `Badge`（上游自用 2 处）。
- **表格**：项目长列表（如 UsagePage 请求日志表）现为 Repeater＋Rectangle 行。框架有两条路：
  `TableWidget`（高阶，自带分页 `showPagination/currentPage/totalPages` :68-71 与排序 :48-50、
  `rowClicked` 等信号 :103-115）或 `ScrollArea` 的 list 虚拟化模式（§1.6）。
  **判据**：只有真有性能问题（行数上百）才值得换 TableWidget——它会把每行的自绘布局改成
  `tableData` 数据驱动，改动量大且视觉会变。当前各页列表量级下建议**先不动**；
  UsagePage 那张表已有常驻回归用例守着（`tools/check-log-columns.mjs`），改它须复跑该用例。
- **顶部页签/分段切换的现状核对**：项目已在用 `SegmentedControl` 8 处
  （auth/AuthPage:161、mcp/McpFormDialog:147、mcp/McpPage:481、providers/AppTabBar:7、
  sessions/SessionsPage:1013、skills/SkillInstallDialog:164、skills/SkillsPage:613、tray/TrayPanel:155）
  ——按 §2.7 判据，这些是「二选一分段切换」用法，**选对了控件**，不必换。
  `Pivot`/`SelectorBar`/`TabBar` 全项目 0 用量，且当前无对应需求（没有可关闭多标签、也没有会溢出的视图条）。
---

## 4. 按页面的优先级（用户截图里的问题优先）

排序依据＝指挥官点名的四个具体问题 ＋ 改动收益/风险比。**P0＝用户直接看到的问题。**

| 优先 | 页面 / 位置 | 问题 | 建议动作 | 风险 |
|---|---|---|---|---|
| **P0-a** | `apps/CliInstallSection.qml`（941 行，全项目最大的单页片段） | 用户点名「CLI 安装面板布局一坨」。现状：整个面板是一个手拼 `Rectangle`(:30) 套 `ColumnLayout`(:45)，内含 6 个 `RowLayout`(:468/581/619/683/790/845) ＋ 一个 delegate RowLayout(:845)，层级深、间距全靠手写 `spacing.s` | 外层 → `Fluent.Card`（§3.1）；内部分区若需折叠 → `Expander`；每行设置项 → `SettingsCard`（§3.2）。**但这页同时是逻辑最密的页**（进度映射/升级判定/卸载确认三套异步态，见 :52-94 的属性群），改布局勿动状态机 | **高**：行数多、状态耦合深，建议单独一轮、改一屏截一屏对比 |
| **P0-b** | 各页顶部大片空白 | 与页头 `AppPageHeader` 及页根容器的间距叠加有关；实测候选点：`shell/AppPageHeader.qml`（2 处 Rectangle）、各页根 ColumnLayout 的 `spacing.l` ＋ 首块自带 `spacing.xxl` 级 margin（如 AppsPage.qml:305、AuthPage.qml:282） | 先量再改：这类问题**不该靠换控件解决**，多半是「页头高度 + 首块 topMargin + spacing」三重叠加。建议逐页量出实际留白像素再决定砍哪一层 | **中**：纯视觉，但要逐页截图确认，不能凭观感调数值 |
| **P0-c** | `mcp/McpPage.qml` 末尾按钮被右缘裁切 | ⚠ **已修过一次**：:466-476 注释记载工具行已从 RowLayout 改为 Flow（因 1200 宽窗口下"重同步"按钮被裁）。**当前残留的是另一处**：发现横幅 `discCol` 内的 `RowLayout { Layout.alignment: Qt.AlignRight }`（:748-770，三个 AppButton），其父 `discCol` 用 anchors 撑满、无宽度约束传递 | 定位后同法处理（Flow 或给 RowLayout 设宽度约束）。**注意别重复上一轮的修法**——先看这次裁的是哪个按钮 | **低**：局部 |
| **P0-d** | 错误态 serde 原文上屏（7 处） | 见 §3.3。裸 Label 直贴 `"加载失败：" + loadError` | 容器换 `InfoBar`；**原文是否折进可展开区属产品判断，待指挥官定** | **中**：涉及文案策略，不只换控件 |
| **P1** | `settings/SettingsPage.qml`（39 条验收项、最大页） | 17 处手拼开关行未走 `AppSwitchRow`/`SettingsCard` | 统一到 `SettingsCard type_switch` 或既有 `Components.AppSwitchRow`（后者内部已是 SettingsCard） | **中**：条目多但形态单一，可批量；注意 17 处的 `checked` 双向绑定语义要逐条核 |
| **P1** | `usage/UsagePage.qml`（7 处卡片三件套） | 卡片＋空态均手拼 | 卡片 → `Card`；空态 → `Components.EmptyState`（§3.4）。⚠ 该页刚修过嵌套 Repeater 时序问题（`tools/check-log-columns.mjs` 守着），**改列结构时须复跑那个门禁用例** | **中**：有常驻回归用例保护，反而安全 |
| **P1** | `plugins/PluginsPage.qml`（7 处卡片） | 同卡片手拼 | → `Card` | 中 |
| **P2** | 其余 6 个文件的卡片三件套（AppsPage / McpPage / McpDiscoveryDialog / MessageBubble / SkillsPage / RequestDetailDialog / UsageTrendChart） | 同形态 | → `Card`，按 P1 的做法批量推进 | 低到中 |
| **P2** | 分组标题 20 处 | 是否有语义控件承载 | **等 §2 补齐后再定**，暂不动 | — |

### 改造时的通用注意事项（本轮核实中得出的约束）

1. **`Card` 没有"随便塞子项"的口子给外部样式**：内容经 default property `content`（:36）进
   `contentLoader.data`，圆角/色/边框由 `cardType` 决定 ⇒ 手写的 `radius/color/border.width` 三件套要删掉而不是保留叠加。
2. **`SettingsCard` 无 default property**（§1.8）⇒ 想往设置行里放自定义控件必须改用
   `SettingsCardCore` ＋ `addRightWidget()`，直接往 SettingsCard 里塞子项不生效。
3. **`ComponentCard` 不是 UI 卡片**（§1.2）——它是画廊包装器，页面改造时别误用。
4. **换控件常伴随行为改动**：`CommandBar` 把 `onClicked` 变成 `actionTriggered(index, action)`；
   `Expander` 引入 `expanded` 受控状态。凡此类都要在改前后各截一张图对比，并跑对应页面的门禁用例。

---

## 5. 每页条目数与未验证清单

### 5.1 各文件待改条目数（本文档给出的具体点位计数）

| 文件 | 卡片三件套 | 错误条 | 其它 | 计 |
|---|---|---|---|---|
| `pages/settings/SettingsPage.qml` | 有 | 0 | 手拼开关行 17 ＋ EmptyState 已用 3 ＋ SettingsCard 已用 2 | **19+** |
| `pages/usage/UsagePage.qml` | 7 | 0 | 手拼空态 1（:949-956） | **8** |
| `pages/apps/CliInstallSection.qml` | 1（整页根 :30） | 1（:671） | 6 个手拼 RowLayout 工具/信息行 | **8** |
| `pages/plugins/PluginsPage.qml` | 7 | 0 | — | **7** |
| `pages/mcp/McpPage.qml` | 有 | 0 | 右缘裁切残留点 1（:748-770）＋ EmptyState 已用 2 | **3+** |
| `pages/auth/AuthPage.qml` | 有 | 1（:232） | — | **2** |
| `pages/apps/AppsPage.qml` | 有 | 1（:269） | — | **2** |
| `pages/providers/ProvidersPage.qml` | （ProviderCard.qml 内） | 1（:347） | — | **2** |
| `pages/sessions/SessionsPage.qml` ＋ `MessageBubble.qml` | 1（气泡 5 处 Rectangle） | 1（:1084） | — | **2+** |
| `pages/prompts/PromptsPage.qml` | 2 | 1（:347） | — | **3** |
| `pages/skills/SkillsPage.qml` | 3 | 0 | EmptyState 已用 2 | **3** |
| `pages/usage/RequestDetailDialog.qml` | 2 | 1（:145） | — | **3** |
| 其余（McpDiscoveryDialog、UsageTrendChart、SkillRepoDialog、SkillRestoreDialog、AppPageHeader、AppShell 等） | 各 1–2 | 0 | — | 各 1–2 |

**合计有明确点位可改的 ≈ 55 处**（不含"分组标题 20 处"那类经判定**不必换控件**的）。
计数口径＝本文档正文点名的 `文件:行号`，非全量 grep；同一处命中多类只计一次。

### 5.2 未验证清单（照实列，别让后人当已证事实用）

来自框架源码侧（子代理回报中标注的）：
1. `PrismEnums/Label.qml:22-25` 的 `trim_*` 四个枚举定义了但 `Label.qml` 内未见消费代码——
   trimming 是否真生效**未验证**。
2. `PrismEnums/Badge.qml:9-11` 的 `type_dot/type_number/type_icon` 未在 `Badge.qml` 中找到引用；
   Badge 实际靠 `dot/count/text/icon` 属性分流。**该枚举疑似废弃，未验证**。
3. ComboBox 家族（下拉选择的真正归属，根 qmldir:197-204）仅确认存在，**属性未逐行核实**。
4. `Separator` 是否继承了 `Widget` 的隐藏公开 API——只核了 Separator 自身声明的属性面。
5. `ScrollArea` 的 `Enums.scroll.type_default/list/grid` 具体数值未去 `PrismEnums/Scroll.qml` 核对。
6. `ExpanderCore` 的 `headerContent/wrapHeaderText/title/content` 四个 alias 指向的
   `_internal/HeaderContent.qml` 属性类型未展开。
7. `SelectorBar`/`SegmentedControl` 的 items 元素 schema 同构性仅由示例推断
   （PivotItem.qml:22-24 已读，另两个未逐行核对）。
8. `EmptyDataState`/`OfflineState`/`ResultState` 作为独立类型在框架 examples 中未见直接实例化
   （仅 StateWidget 内部使用）⇒ 它们的**运行期行为未经验证**，只有属性声明为证。
9. `StateWidget` 仅在根 qmldir:159 导出（feedback/qmldir 无）——对外稳定度以根 qmldir 为准。
10. `AutoUpdatePage.qml` / `demo_neo.py` 中 InfoBar/Badge 之外的用法细节未展开。

来自项目侧（本会话自己未能确证的）：
11. **「各页顶部大片空白」的确切成因未定位**（§4 P0-b）。已知候选是页头高度＋首块 topMargin＋spacing 三重叠加，
    但未逐页量出实际留白像素，也没排除是 `AppPageHeader` 自身高度设定问题。**这一条别当结论用，要先量。**
12. **MCP 页残留裁切的确切按钮未确认**（§4 P0-c）：:466-476 那次 RowLayout→Flow 已修掉一处；
    我定位到 `discCol` 内的 `RowLayout{Layout.alignment: Qt.AlignRight}`（:748-770）是嫌疑点，
    但**没在真机复现确认它就是用户看到的那次裁切**。改之前须先复现。
13. 手拼「可折叠区」的具体位置未逐页枚举（§3.6 只给了控件与判据，没给点位）——
    Expander 替换清单待补。

### 5.3 本文档自身的边界

- **只写文档，未改任何 qml、未碰 <PrismQML 仓库>**（按派单约束）。
- §1/§2 的每条属性断言带 `file:line`，可在框架源码逐条复核；**没有一条是凭记忆写的**。
- 「建议替换」是判断不是事实：§4 的风险列是我给的估计，动手前请各自截图对比。
- 项目用量数字的口径见 §0 表（本会话实测 `grep -rc "Fluent.<Name>\b"` 逐文件求和）。

---

## 6. 改造分包（用户已拍板：各页全面换成语义控件，不是只修明显问题）

> **切包原则**：以目录为单位，包内文件互不重叠 ⇒ 多数包可并行。
> **顺序原则**：P0 共用件先行（§6.1），其余包在其后并行（§6.2）。
> 统计口径＝本会话逐处计数（`grep -rc` 按目录求和，明细见 §5.1）。**指挥官先前的基线数字与
> 本文不同**（他说 Card 5 / InfoBar 5 / SettingsCard 6；我实测 4 / 3 / 5）——两种都记在这里，
> 差异疑为是否计入 `Components.*` 二次封装；改造时按本文口径验收即可，不必强行对齐。

### 6.0 ⚠ 开工前必读：项目里已经有一个没人用的 Card 封装

`qml/components/AppCard.qml` **已经是 `Fluent.Card` 的薄封装**（其头注释自述），提供
`title` 非空时自动切 `type_header`、`content` default property、`clickEnabled`+`clicked()`、
颜色圆角全走 Enums token。**但全项目零引用**——`grep -rl "AppCard" qml/` 只命中它自己。
⇒ 第一个包该做的事不是"从零换 Card"，而是**先把已有封装用起来**；若它的契约不够用再改它，
而不是让各页各自直接写 `Fluent.Card`（那样又会散成 11 种写法）。
另一个已有共用件 `Components.AppSwitchRow`（内部即 `Fluent.SettingsCard`）**只有
SettingsPage 用了 17 处**，其余页的开关行仍手拼 —— 同一条路走一半的状态。

### 6.1 P0 共用件包（必须先做，其余包依赖它）

| 包 | 涉及文件 | 条目数 | 产出 | 为什么必须先行 |
|---|---|---|---|---|
| **P0-A 共用件** | `qml/components/AppCard.qml`（改或确认）、新建 `qml/components/AppErrorNotice.qml`（建议名）、可选 `AppSettingRow.qml` | 新增/改造 2–3 个共用件；覆盖后续 13 个文件的错误条需求 | ①「错误兜底条」共用件：包装 `Fluent.InfoBar`（severity="error"、`duration: persistent`），对外只收 `message` 与可选 `detail`（serde 原文折进 `customContent` 或可展开区）；②确认/增强 `AppCard` | 错误条在 **13 个文件、40 处** 各自手拼同一形态（`Fluent.Label` + `customTextColor: statusLevel.getColorByLevel(...)`）。若不先出共用件，13 个包会各写一遍 InfoBar 参数，等于把散乱换个地方重现 |

**P0-A 完成判据**：
- `grep -rn "customTextColor.*statusLevel\|getColorByLevel" qml/pages --include=*.qml` 的结果中，
  **属于"错误提示条"用途的行数为 0**（剩余命中须是别有用意的着色，逐条说明）。
- `qml/components/qmldir` 含新共用件的导出行（否则页面 import 不到）。
- `node tools/check-qml-js.mjs` exit 0；`qmllint` 对新旧文件 0 Error。
- ⚠ 共用件的 API 定稿要**在一个包内试接一次**再放行其他包，避免 13 个包同时撞上接口变更。

### 6.2 页面包（P0-A 之后可并行；同表内各行文件无重叠）

| 包 | 涉及文件 | 替换条目数 | 依赖的共用件 | 并行性 |
|---|---|---|---|---|
| **PKG-usage** | `pages/usage/UsagePage.qml`、`pages/usage/RequestDetailDialog.qml`、`pages/usage/UsageTrendChart.qml` | **16**（统一口径 grep 实测该目录合计：UsagePage 7 ＋ RequestDetailDialog 9；其中含卡片三件套 8、错误条 1、手拼空态 1，UsageTrendChart 的容器计数落在上述文件内） | P0-A（错误条）；空态用既有 `Components.EmptyState` | ✅ 与全部包无重叠 |
| **PKG-settings** | `pages/settings/SettingsPage.qml` | **24**（手拼开关行 17 ＋ 卡片 3 ＋ 已用 SettingsCard 2 处的核对 ＋ EmptyState 3 处复核） | P0-A；`Components.AppSwitchRow`（已在用，扩用即可） | ✅ 无重叠 |
| **PKG-prompts** | `pages/prompts/PromptsPage.qml`、`PromptFormDialog.qml` | **15**（PromptsPage 14；PromptFormDialog 1 ＝ `:82` 的错误 Label 用 `customTextColor`） | P0-A | ✅ 无重叠 |
| **PKG-auth** | `pages/auth/AuthPage.qml`、`LoginDialog.qml` | **16**（AuthPage 15；LoginDialog 1 ＝ 其错误 Label） | P0-A | ✅ 无重叠 |
| **PKG-providers** | `pages/providers/ProvidersPage.qml`、`ProviderCard.qml`、`ProviderFormDialog.qml`、`CodexStaleNotice.qml` | **15**（该目录按统一口径 grep 实测合计：ProvidersPage 12、ProviderCard 3）；另 ProviderFormDialog 有 1 处错误 Label、CodexStaleNotice 已是 InfoBar 正例仅作参照不改 ⇒ 实际待改 **16** | P0-A；⚠ `ProviderCard.qml` 本身就是卡片 ⇒ 它是 `AppCard` 最自然的首个试点 | ✅ 无重叠 |
| **PKG-apps** | `pages/apps/AppsPage.qml`、`CliInstallSection.qml` | **19**（AppsPage 10、CliInstallSection 9） | P0-A | ✅ 无重叠 |
| **PKG-sessions** | `pages/sessions/SessionsPage.qml`、`MessageBubble.qml` | **16**（SessionsPage 9、MessageBubble 7） | P0-A | ✅ 无重叠 |
| **PKG-skills** | `pages/skills/SkillsPage.qml`、`SkillRestoreDialog.qml`、`SkillRepoDialog.qml` | **6**（逐文件实测：SkillsPage 圆角 2＋错误 Label 1、SkillRestoreDialog 圆角 1、SkillRepoDialog 错误 Label 2；`SkillImportDialog`/`SkillInstallDialog` 经测**零命中**，不属本包改动面） | P0-A；EmptyState 已在用 | ✅ 无重叠 |
| **PKG-plugins** | `pages/plugins/PluginsPage.qml` | **8** | P0-A | ✅ 无重叠 |
| **PKG-mcp** | `pages/mcp/McpPage.qml`、`McpDiscoveryDialog.qml`、`McpFormDialog.qml` | **4+**（McpPage 3、McpDiscoveryDialog 1；另 §4 P0-c 的裁切点） | P0-A | ✅ 无重叠 |
| **PKG-shell-tray** | `shell/AppPageHeader.qml`、`AppShell.qml`、`AppearanceSection.qml`、`PlaceholderPage.qml`、`tray/TrayPanel.qml` | shell 侧 radius 声明 **0**、tray **1**；但 §4 P0-b「顶部空白」的主嫌在 AppPageHeader | 无（不涉错误条） | ✅ 无重叠；**建议与 P0-A 同时做**，因它要量页头高度、结果影响所有包的间距基线 |

### 6.3 每包的通用完成判据（可 grep 验证）

每包完工须同时满足下列四条，且把命令与实际输出贴进验收记录：

1. **无手拼卡片**（在该包目录内执行）：
   `grep -rn "radius: Fluent.Enums.radius\|radius: Theme.Constants.radius" <包目录> --include=*.qml`
   → **0 命中**（若某处确需自绘，逐条写明理由并加 `// card-exempt:` 注释）。
2. **无手拼错误条**：
   `grep -rnE 'text: "[^"]*(失败|错误)[^"]*" *\+' <包目录> --include=*.qml` → 0 命中；
   且 `grep -rn "customTextColor.*statusLevel\|getColorByLevel" <包目录>` 中无"提示条用途"残留。
3. **无手拼设置行/空态**：`Fluent.SettingsCard`（经 `AppSwitchRow` 或直接）覆盖全部开关行；
   空态一律走 `Components.EmptyState`（`grep -rn 'usage.noData\|"暂无' <包目录>` 只出现在 EmptyState 调用处）。
4. **视觉以上游对应组件为准**：改前后各截一张图存档（`_scratch/<pkg>-before.png` / `-after.png`），
   上游对应组件见 §3 各小节的「上游对应」列。**注意 §3.1 的例外**——卡片一项上游本身无语义组件，
   那一类的基准是"框架 Card 的默认观感"，不是上游截图。

### 6.4 建议的实施次序（考虑风险而非仅依赖关系）

1. **P0-A ＋ PKG-shell-tray**（并行）：共用件定稿；顺手量出各页顶部留白的真实构成。
2. **PKG-providers**（试点）：`ProviderCard.qml` 本就是卡片封装，最适合验证 `AppCard` 契约够不够用；
   此包做完再决定要不要调整共用件 API，避免后面 9 个包返工。
3. **PKG-usage → PKG-settings → PKG-apps**：条目多但有回归保护（usage 有 check-log-columns 守着）。
4. 其余五包并行收尾。

⚠ **四条贯穿所有包的约束**（前两条源自框架源码核实，后两条源自 PKG-usage 实做，别踩）：
- `SettingsCard` **没有 default property** ⇒ 往设置行塞自定义控件必须用 `SettingsCardCore` + `addRightWidget()`（§1.8）。
- 换 `CommandBar` / `Expander` 会改变交互接线（`actionTriggered(index, action)`、受控 `expanded`），
  属行为改动 ⇒ 这类替换要单独一轮并在改前后各截图对比（§4 注意事项第 4 条）。
- 🔴 **「属性落在错误类型上」qmllint 不报**。实例（PKG-usage 步骤一，U5 sourceRow）：只改了
  delegate 的属性体、漏改 `delegate: Rectangle {` 那一行，于是 `autoHeight: true` 落到了 Rectangle 上
  ——`qmllint` **0 Error 通过**，只有真窗口报 `UsagePage.qml:712: Cannot assign to non-existent property`。
  ⇒ 凡是「把 X 换成 Y」的 delegate 级替换，必须同时核对 **delegate 那一行本身**已改为 Y；
  改完 grep 一遍 `delegate:` 看有没有漏网的旧基座名。
- 🔴 **「孤儿 anchors margin」qmllint 同样不报**。同轮实例：删掉了 `anchors.left/right` 一对、
  却把 `anchors.leftMargin/rightMargin` 留在原处 ⇒ lint 无反应。改 Card/AppCard 时内层容器的
  anchors 对与 margin 要**成对删**；可用一条扫描自查——对每个 `anchors.*Margin` 检查其上方数行内
  是否存在对应的 `anchors.left|right|top|bottom:`（本轮据此确认清零）。

🔎 **这两类错误靠什么抓**：**offscreen route-smoke 能抓到**（不必弹可见窗口——用户要用电脑时也能跑）：
```bash
QT_QPA_PLATFORM=offscreen CC_SWITCH_QML_ROOT=<项目>/qml \
  cc-switch-host.exe --route-smoke        # 看 ROUTE_SMOKE <key> OK / ERROR
```
注意 qml 根的**正确设法是 `CC_SWITCH_QML_ROOT`**（指向项目树）；设 `ROOT_QML` 会被新门禁判
`ROUTE_GATE_FAIL qml root is the staging copy`（判据＝路径含 `cc-switch-prismqml-build`，见 rust-host/src/main.rs:2296-2307）。
**⇒ 纪律：此类改造不能只以「qmllint 0 Error」判合格，必须过 offscreen route-smoke。**
另注：judge 的页级归因在多次运行间不完全稳定（同一份代码先后报过 `failed=prompts,skills,auth`
与 `failed=sessions,auth`），判自己的改动时应对照**同机、同时刻、改前文件**的那次结果，而不是拿历史数字当基线。

---

## 附录 A · PKG-usage 改造准备清单（2026-12-25，等 P0-A API 定稿后开工）

> 范围＝`qml/pages/usage/` 三个 qml（UsagePage 1002 行 / RequestDetailDialog 357 行 / UsageTrendChart 83 行）。
> **本附录只是准备清单，未改任何 qml。** 开工前置：P0-A 共用件 API 定稿 ＋ 指挥官放行。

### A.1 UsagePage.qml —— 逐处替换映射（七处卡片容器 + 一处错误块 + 一处空态）

| # | 位置（现状） | 现用形态 | 建议控件 | 关键属性要点 | 风险 |
|---|---|---|---|---|---|
| U1 | `:411-446` 错误态整块 | `Rectangle{radius medium; color statusLevel.getBgColor("error")}` ＋内嵌 ColumnLayout（标题「错误」+ 原文 + 重试按钮），三件均 `AlignHCenter` | **P0-A 的错误兜底条**（包装 `Fluent.InfoBar`，§2.1） | `severity:"error"`（颜色由它派生，勿再手写 getBgColor）；`message` 承载原文；重试按钮经共用件的 action 位或 `customContent`(:30) | **中**：现形态是居中三件套，InfoBar 是横条＋图标，**视觉会变**；居中→左对齐属预期变化，须截图确认用户接受 |
| U2 | `:470-...` 汇总卡 delegate（三张统计卡之一） | `delegate: Rectangle{radius medium; color cardColor}` | **`Components.AppCard`**（已是 Fluent.Card 封装，§6.0） | 标题走 `title`（非空自动 type_header）；内容进 default property；内边距交给 Card 的 `contentPadding`(:26) | 低 |
| U3 | `:551-...` `id: priceCard` 计费模式来源卡 | 同上 Rectangle 三件套 | **AppCard** | 同 U2 | 低 |
| U4 | `:628-...` `id: statsCard` provider 统计卡 | 同上 | **AppCard** | 同 U2 | 低 |
| U5 | `:708-...` `id: sourceRow`（计费模式来源行的 **delegate**） | `delegate: Rectangle{radius medium; color cardColor}` 套 RowLayout（内含 `sourceRowRow` 与显示 `sourceRow.appId` 的 Label） | **AppCard**（逐行 delegate ⇒ 每张卡即一条来源记录） | ⚠ 与 U7 同型：外层是 Repeater 的 delegate，改封装时注意 `modelData`/`index` 注入形态不要连带改动（参照 A.3 那三条约束的理由） | 中 |
| U6 | `:749-...` 定价目录同步状态块 | `Rectangle{radius; color cardColor}` ＋ `visible: syncConfig !== null` | **AppCard** | 保留 `visible` 绑定不变 | 低 |
| U7 | `:888-...` `id: logRow` 请求日志行 | `Rectangle{radius; color: logRowMouse.pressed ? stateColor.bgMedium : cardColor}` ＋ 内嵌 MouseArea 整行可点 | **`Fluent.Card` + `clickEnabled:true` + `onClicked`**（§1.1） | ⚠ **这处不是简单替换**：现在靠内嵌 `MouseArea` 实现整行点击，Card 自带 `clicked()`(:55) 与 hover/press 反馈（readonly `hovered`:39、`pressed`:42）⇒ 换后应删掉自绘 MouseArea，改用 Card 的 press 态；但 Card 的 pressed 色是否等于现在的 `stateColor.bgMedium` **未验证**，视觉上可能有差 | **中高**：交互接线变了（MouseArea→Card.clicked），且 `detailDialog.openFor(logRow.entry.requestId)`（:899）的调用点要跟着迁移 |
| U8 | `:948-956` 空态 | 裸 `Fluent.Label`（`usage.noData`，居中） | **`Components.EmptyState`**（§3.4，项目自有封装） | `title` 传 i18n 后的文案；空态出现条件 `page.logs !== null && (page.logs.data||[]).length === 0` 保持不动 | 低 |

**另有一处形态变体（不在上表）**：`UsageTrendChart.qml:21` 用的是 **`Fluent.ShadowedRectangle`**
（框架 `effects/ShadowedRectangle.qml`，根 qmldir:24 导出），**全项目仅此一处**。它也是"带背景的卡片容器"语义
⇒ 按 §6.0 的精神应统一到 AppCard/Card；⚠ 但它多一层阴影效果，**换成普通 Card 会丢阴影**，
要不要保留阴影需开工时定（Card 有 `cardType` 的 elevated 形态，`PrismEnums/Card.qml:9-14`，可能可替代——**未验证**）。

### A.2 RequestDetailDialog.qml —— 四处

| # | 位置 | 现用形态 | 建议 | 要点 |
|---|---|---|---|---|
| R1 | `:142-148` 加载失败块 | 裸 `Fluent.Label`（`statusLevel.getColor("error")`）＋ 重试按钮，包在 ColumnLayout | **P0-A 错误兜底条** | 与 U1 同一共用件；注意此对话框**已有 notFound 与 error 两个分支刻意区分**（:137 注释引上游 :478-490），换控件不得把两者合并 |
| R2 | `:183-225` 四组分区的卡片 | `Rectangle{radius medium; color cardColor; implicitHeight rowsCol.implicitHeight + spacing.m}` 套 ColumnLayout ＋ 内层 Repeater 行 | **AppCard** | 内层行结构（label + 撑开 Item + value）保持不变——那是数据行布局，不属卡片语义；只换外框 |
| R3 | `:236-254` errorMessage 红字块 | `Rectangle{color statusLevel.getBgColor("error")}` ＋ Label | **InfoBar**（severity:"error"）或保留现状 | ⚠ 它是"正文内的错误信息块"而非"页面级错误条"，塞进 InfoBar 可能过重；**开工时按视觉判断**，允许保留 |
| R4 | `:98-110` 标题行 + 关闭按钮 | RowLayout ＋ Label(type_subtitle) ＋ Item 撑开 ＋ Button | **`Fluent.CommandBar`**（§1.4，`primaryCommands:[{text}]`）或保持 | 单一按钮、无溢出需求 ⇒ 按 §3.5 判据**建议保持现状**，不必为用框架而换 |

### A.3 `check-log-columns` 守住哪些列（改造必须不破坏这些）

工具 `tools/check-log-columns.mjs`（本会话所写，18 项断言）守的是 **UsagePage 请求日志表的十列**：

| 序 | labelKey | fallback | fixedWidth |
|---|---|---|---|
| 0 | usage.time | 时间 | 92 |
| 1 | usage.app | 应用 | 60 |
| 2 | usage.provider | 供应商 | 120 |
| 3 | usage.model | 模型 | 140 |
| 4 | usage.cost | 成本 | 76 |
| 5 | usage.freshInput | 新增输入 | 76 |
| 6 | usage.outputTokens | 输出 | 64 |
| 7 | usage.cacheReadTokens | 缓存命中 | 76 |
| 8 | usage.speed | 速度 | 76 |
| 9 | usage.firstToken | 首字 | 60 |

定义处 `UsagePage.qml:172-182`（`_logColumns`）；列序与宽度对齐上游
`components/usage/requestLogColumns.ts` 中 `defaultVisible:true` 的列。

**工具的断言实际锁死了什么**（逐条对照脚本）：
1. 恰好找到**两个** `model: page._logColumns` 的 Repeater（表头 + 数据行），脚本正则要求
   `Repeater {` 换行后紧跟 `model: page._logColumns`，且结束缩进 ≥20 空格（脚本 :31）。
2. 两个 delegate 里**都不得**出现 `modelData.fixedWidth` / `modelData.fallback`（:36-37）。
3. 两个 delegate 都必须写成 `_logColumns[index]` 下标读（:38）。
4. 取值必须带空值守卫 `col ? …`（:39）。
5. `_logColumns` 必须是 **10 列**，每列 `fixedWidth` 为 number、`fallback` 为 string（:50-51）。

**⇒ 改造时的三条硬约束**：
- **不要动 `_logColumns` 的定义位置与格式**：脚本用正则 `/readonly property var _logColumns: \[([\s\S]*?)\n\s{4}\]/`（:46）
  抽取，改成 `property var`（丢 readonly）或挪缩进层级会让它解析失败。
- **不要把两个 Repeater 合成一个，也不要改它们的 `model:` 写法**：约束 1 的正则依赖「`Repeater {` + 换行 +
  `model: page._logColumns`」这个紧邻形态。**若为换 Card 而给 Repeater 加了 id 或其它前置属性行，
  该正则会失配**（`blocks.length !== 2` ⇒ 报 FAIL）——届时应改脚本正则以匹配新形态，而不是回退 qml。
- **`col ?` 守卫与 `_logColumns[index]` 写法必须保留**：这是修 `:918` 真机 TypeError 的核心，
  不是风格选择。换成 Card 后若列渲染移进 Card 的 default property，仍要维持这两点。

### A.4 开工顺序建议（本包内）

1. 先只改 **U2/U3/U4/U6**（四个纯卡片，风险最低、不动交互）→ 跑 check-log-columns + qmllint + 截图对比。
2. 再改 **U8**（空态）与 **R2**（详情分区外框）。
3. 然后 **U7**（日志行 → Card.clicked）：**这一处改完立刻复跑 `node tools/check-log-columns.mjs`**，
   因为它是唯一同时触碰「被守卫的两个 Repeater」与「点击接线」的改动点。
4. 最后 **U1/R1**（错误条走 P0-A 共用件）、**R3**（视视觉判断）、**UsageTrendChart 的 ShadowedRectangle**（需先定阴影怎么办）。

### A.5 两个待定问题的裁决依据（指挥官 2026-12-25 令查上游后定案）

#### A.5.1 趋势图阴影 —— 结论：**换普通 Card（`cardType: type_default`），不需要保留 ShadowedRectangle**

上游查证（`<上游仓库>/src/components/usage/`，只读）：

| 事实 | 出处 |
|---|---|
| 趋势图组件根元素是**裸 `<section>`，只有内边距，无卡片无阴影**：`className={embedded ? "pt-2" : "px-4 pb-2.5 pt-5"}` | `UsageTrendChart.tsx:388-391` |
| 图表区本身只是 `<div className="mt-1 h-[132px] w-full">` | `UsageTrendChart.tsx:405` |
| 唯一带阴影的那个 div 是 **Recharts tooltip**（`shadow-v7-md`），不是卡片 | `UsageTrendChart.tsx:370`（位于 `renderTooltip` 内，该函数起于 :365） |
| 卡片外壳在**上层 dashboard**：概览面板 `<section className="… rounded-panel border border-border bg-surface">`——**有边框有底色，无 shadow-\* 类** | `UsageDashboard.tsx:911` |
| 另一处页面级容器同样无阴影：`rounded-panel border border-border bg-surface` | `UsageDashboard.tsx:839-841` |

⇒ **上游趋势图的卡片没有阴影** ⇒ 按裁决「上游没阴影就换普通 Card」执行。

**框架侧核实（属性名与取值，附行号）**：
- `cardType` 取值定义在 `PrismEnums/Card.qml:9-14`：`type_default=0` / `type_hover=1` /
  **`type_elevated=2`（注释原文「ElevatedCard - hover float up 悬浮卡片上浮」）** / `type_header=3` /
  `type_setting=4` / `type_expander=5`。消费点 `Card/Card.qml:47`（`isElevated: cardType === _skin.card.type_elevated`）。
- ⚠ **一条容易误解的事实**：elevated 与普通卡的差别**只在交互时**——阴影层始终存在，
  但加深的那一档要 `_touchActive` 才生效（`Card.qml:126-132` 的三元判断，
  `_touchActive = Touch.feedback(hovered, pressed)` 见 :45；上浮位移 :50 也含 `_touchActive && !pressed`）。
  ⇒ **普通卡（type_default）本来就带阴影**（走 `_skin.shadow.level2`，:127-131 的 else 分支），
  并不是"换成普通 Card 就没有阴影了"。这一条推翻了我在附录 A.1 里对 U-TrendChart 那处的担心。
- 阴影 token 定义处：`PrismEnums/_internal/MetricsShadow.qml`（`level2`:32、`level4`:43、`level28`:76；
  applyLevel2/applyLevel4 见 :22-23）。现用的 `Fluent.ShadowedRectangle` 默认取
  `Enums.shadow.level4`（`effects/ShadowedRectangle.qml:30/:41-42`）⇒ **比 Card 默认档更重一级**。

**执行口径**：`UsageTrendChart.qml:21` 的 `Fluent.ShadowedRectangle` → `Components.AppCard`（或 `Fluent.Card`），
用默认 `cardType`（type_default）。视觉上会从 level4 阴影降到 level2 + 边框，
**这是朝上游靠拢的方向**（上游那张卡有边框、无重阴影），属预期变化而非退化。
⚠ 但它是全项目唯一一处 ShadowedRectangle，改完须单独截图确认——它承载的是图表容器，
`width/height: 320`（:29-30）这类尺寸约定要一并迁移到 Card 上。

#### A.5.2 错误条 —— 结论：**上游根本没有内联错误块，走 toast；故 U1/R1 不硬塞 InfoBar，改为对齐上游形态**

上游查证：
- 用量页的错误处理**全部走 toast**，共 6 处 `toast.error(...)`
  （`UsageDashboard.tsx:409`「rebuildCodex.failed」、`:433`「sessionSync.syncFailed」等，grep 计数 6）。
- **用量页系列文件里没有任何"重试/重新加载"文案**：对 `UsageDashboard.tsx`、`UsagePage.tsx`、
  `UsageDisplaySection.tsx`、`RequestLogTable.tsx` 四文件 grep `retry|重试|重新加载` ⇒ **零命中**。
- ⇒ 上游**既不是居中块也不是横条，而是"toast ＋ 列表自身的空/错状态"**。

⇒ 指挥官给的两个分支（横条→InfoBar／居中块→保留居中）**都不完全适用于本例**，因为上游两者皆非。
按「视觉以上游对应组件为准」这条总原则，建议改为：

| 现状 | 建议 | 理由 |
|---|---|---|
| `UsagePage.qml:411-446` 居中三件套（标题＋原文＋重试按钮） | **降为一条横条提示**（InfoBar severity:"error"，或项目 Toast），并把重试入口保留在原地 | 上游无此整块；硬保留居中三件套＝保留一个上游不存在的形态。但**不要只换成 toast 就删掉重试按钮**——用户需要能重试，故重试入口留在页面上 |
| `RequestDetailDialog.qml:142-152` 错误块＋重试 | 同上：横条化，重试保留 | 同 |

⚠ **这一条与 A.5.1 不同，属于「与上游对齐会导致观感明显改变」的情形**（居中→左对齐横条），
且我给出的是第三种方案（两个分支都没覆盖）。**开工前请指挥官确认这个口径**；
若坚持两分支之一，则选「横条→InfoBar」那一支，因为上游虽无此块但确实用横条类通知（toast）。

R3（详情正文内的 errorMessage 红字块，`RequestDetailDialog.qml:236-254`）**保留现状**，已获准。
U7 的 pressed 色差异按裁决**开工时用 `--snap` 前后截图对比确认**（不在本轮解决）。

---

## 7. P0-A ＋ PKG-providers 试点执行记录（2026-12-25 17:0x，apps/providers 会话）

### 7.1 AppErrorNotice 共用件 API 定稿（新建于 `qml/components/AppErrorNotice.qml`）

对外**只收两个属性**，其余 InfoBarCore 面全部继承可覆写：

| 属性 | 类型 | 语义 |
|---|---|---|
| `message` | string | 主文案 → `InfoBar.message`。空则由调用方 `visible` 控制隐藏 |
| `detail` | string | 可选补充（serde 原文等长文本）→ 折进 `Fluent.Expander` 可展开区，标题「详情」，默认折叠 |

内部固定（调用方可覆盖）：`severity: "error"`、`duration: 0`（常驻不自闭）、
`closable: false`（兜底条不可手关）、`desktopMode: true`（跳过弹出动画器）。

**两处偏离 §6.1 原拟契约，都有源码依据，请指挥官裁定是否接受：**

1. **不用 `customContent` 承载 detail**。§6.1 写的是「serde 原文折进 `customContent`
   或可展开区」。实源核验：`customContent` 是**水平 Loader**，
   `InfoBarContent.qml:178-187` 的 `customContentLoaderHorizontal` 锚在
   `anchors.left: textRow.right` ／ `verticalCenter: parent.verticalCenter`，
   宽度只有 message 右侧余量 ⇒ 多行长文会被挤成窄条。改用 message 下方的独立
   `Fluent.Expander`（ExpanderCore.qml:29 `expandContent` 为 default property）。
2. **`duration: 0` 而非 `Enums.duration.persistent`**。两者都常驻
   （`Metrics.qml:40` `persistent = -1`＝禁用自动超时），但仓内既有先例统一写 `0`：
   SettingsPage.qml:2411-2423 注释原文「duration: 0 关掉自动关闭计时」，
   CodexStaleNotice.qml:169 同款并注「_autoCloseActive 要求 duration>0」。取 0 与先例一致。

`InfoBar`/`Card`/`Expander` 属性名逐个对过实源（`InfoBarCore.qml:15-30`、
`Card/Card.qml:19-36`、`ExpanderCore.qml:17-46`），未使用对照表标「未验证」的任何属性。

**AppCard 结论：契约够用，未增强。** ProviderCard 需要显式 `cardType`（按 isCurrent
切 elevated/hover）——AppCard 的内层绑定只在 `title !== ""` 时生效，本卡不设 title
⇒ 默认路径与原 `Fluent.Card` 完全一致，实例化处绑定优先级高于组件内绑定。
⚠ 顺带发现 AppCard.qml:21 的注释承诺用 `onCardTypeChanged` 记录人工意图，
但代码里只有 `onTitleChanged`（:22）——注释描述的是备选思路，非实现缺陷
（现有逃生门 `explicitCardTypeSet` 已足够）。**未改**，仅在此登记，留给后续包遇到真实需求时再定。

### 7.2 PKG-providers 实际改动（4 文件）

| 文件 | 改动 |
|---|---|
| `components/qmldir` | 补 `AppErrorNotice AppErrorNotice.qml` 导出行 |
| `providers/ProviderCard.qml` | 基座 `Fluent.Card` → `Components.AppCard`；内容子件、6 个信号、isCurrent 分支一行未动 |
| `providers/ProvidersPage.qml` | ①加载失败红字 Label → `AppErrorNotice{message}`；②不可读条目手拼警示框（Rectangle+radius+error 描边＋两段红字）→ `AppErrorNotice{message,detail}`，删除按钮留外部动作行 |
| `providers/ProviderFormDialog.qml` | errorMessage 红字 Label → `AppErrorNotice{message}`；补 components import |

`CodexStaleNotice.qml` 按派单**只作参照未改**（它已是 InfoBar 正例）。

### 7.3 §6.3 四条判据实测输出（providers 目录）

```
判据1 radius 手拼：3 命中，全部为 ProviderCard 的 pill 药丸徽标
  ProviderCard.qml:76  isCurrent「使用中」胶囊
  ProviderCard.qml:91  inLiveConfig「已加入配置」胶囊
  ProviderCard.qml:109 defaultModelChip outline 描边芯片
  → 三条均已就地加 card-exempt 注释说明理由（Tag/Badge 无 pill 与 outline 形态，
    换控件即改视觉 ⇒ 红线 22 保留）。0 处「卡片容器」性质的 radius 残留。

判据2a 手拼错误条文本拼接：0 命中（原 ProvidersPage:347 一处已换）

判据2b customTextColor/getColorByLevel：2 命中，均为豁免项且已就地注明
  ProviderCard.qml:183     deleteBlockedReason 的 warning 行内提示（非兜底条）
  ProviderFormDialog.qml:509-510  previewBusy「生成中…」行内进度指示（带 elide 单行）
  ⚠ FormDialog 另一处 :509 原为 bodySmall error 色 Label（errorMessage）——已换掉，
    不再出现在本清单里。

判据3 空态：ProvidersPage:362「还没有供应商」两行 Label 保留并注明理由——
  该处是「有操作指引」的空态（指引点「添加」或「导入默认配置」），
  Components.EmptyState 是无动作整页占位；换它需新增按钮区＝改交互，留待 API 定稿后单独一轮。
```

### 7.4 验证输出

- qmllint（四文件，含新共用件）：**Error 0**；残余警告全属允许的
  `[missing-property]`/`[unqualified]` 基线类（Fluent token 静态解析限制）。
- 六门禁：check-qml-js / check-log-columns / check-decl-order / check-invoke-args /
  check-mock-scope / check-qml-scope **全 exit 0**。
- 冒烟：新建 `tests/smoke/pkg-providers.mjs`（**32 断言**，覆盖共用件契约 9 条 ＋
  三文件替换点位 23 条，含文案逐字保留与可见性条件不变的断言）全绿；
  全套 17 个冒烟连跑三次全绿（确定性）。guard-count 已写。
- 真机 route-smoke judge（v1310 exe ＋ 隔离 CC_SWITCH_TEST_HOME）：**JUDGE_ALL_OK**
  ——(a) 非 error-severity 页面失败 0、(b) 白名单后 stderr 失败 0、(c) 结构化
  error-severity 0。stderr 无任何提及 ProviderCard/ProvidersPage/ProviderFormDialog/
  AppErrorNotice/AppCard 的行；`ROUTE_SMOKE apps OK`、`backend-calls total=199`。
- 暂存树：五文件 diff 确认 IN_SYNC（先比 mtime 再单向拷入，见 7.5）。

### 7.5 ⚠ 暂存树反向覆盖复发一次（教训与上一批同型）

17:02:37 一次外部写入把 `qml/components/qmldir`、`ProviderCard.qml`、
`ProvidersPage.qml`、`ProviderFormDialog.qml` 四个文件**回退成 P0-A 之前的内容**
（症状与上一批 UsagePage/SkillRestoreDialog 被覆盖相同）。发现方式：Edit 工具报
「file content has changed since it was last read」。
处置：写幂等重放脚本 `_scratch/redo-p0a.py`（每条 patch 先判存在再替，可重复执行）
一次性补回 6 处改动，随即**立刻正向同步暂存树**并 diff 确认。
⇒ 建议后续各包：**改完立即同步暂存树**，不要攒到最后；批量编辑用幂等脚本而非逐个 Edit，
被覆盖后可一键重放。

### 7.6 待裁定事项（试点回报要求）——**已由指挥官裁定（2026-12-25 晚），见 7.7**

1. **§6.1 的两处偏离**（detail 走 Expander 而非 customContent；duration 取 0 而非
   persistent）——依据见 7.1，请确认后其余 9 个包照此定型。
2. **AppErrorNotice 是否需要动作插槽**（如「重试」按钮）。本轮三个点位都把按钮留在
   共用件外的调用方布局里，行为不变但每页都要重复一段 RowLayout。加
   `property var actionText` + `signal actionTriggered()` 属 API 扩展，
   铺开到 13 包前定稿更省返工。
3. **前后截图**：按派单等 rust-host `--snap` 模式做好后再产出
   （`_scratch/pkg-providers-before.png` / `-after.png`），本轮未产出。

#### A.5.3 错误条定案口径（指挥官 2026-12-25 第二次裁决；P0-A 共用件同此口径）

**口径**：错误兜底条 = **`Fluent.InfoBar`**，`severity: "error"`、**常驻不自动消失**、
**重试入口保留在条上**。不改 toast、不新增 toast（页面既有的 toast 调用保持不动）。

**槽位查证（以 prism 源码为准，附行号）**——指挥官要求核实 InfoBar 是否有 action/自定义内容槽位，答案：**有，且只有一个**：

| 项 | 结论 | 出处 |
|---|---|---|
| default property | **不存在** ⇒ 不能靠「把子项塞进去」放按钮 | `InfoBarCore.qml` 全文无 `default property`（grep 零命中） |
| 自定义内容槽位 | **`customContent`**（alias → `contentLayer.customContent`），**没有独立的 `action` 属性** | `controls/feedback/InfoBar/InfoBarCore.qml:30` |
| 该 alias 的真实指向 | → `_internal/InfoBarContent.qml` 的 `customContentLoader.sourceComponent` ⇒ **传的是 `Component`，不是现成 item** | `_internal/InfoBarContent.qml:23`；配套只读 `hasCustomContent`:24 |
| 渲染位置 | 横排模式下挂在 `customContentLoaderHorizontal`（`sourceComponent: !infoBar._isVertical ? infoBar.customContent : null`）⇒ **竖排时不渲染自定义内容**，本例用默认横排即不受影响 | `_internal/InfoBarContent.qml:178-184` |
| 高度参与计算 | 有自定义内容时高度累加其 height ＋ `spacing.m` ⇒ 放按钮不会被裁 | `_internal/InfoBarContent.qml:66` |
| **常驻写法** | `duration: Enums.duration.persistent`（值 **-1**，注释原文「Disable automatic timeout 禁用自动关闭」）；默认值是 `Enums.duration.notification`＝**5000ms**（不写就会 5 秒后自己消失） | `PrismEnums/Metrics.qml:40`（persistent=-1）、`:79`（notification=5000）；默认值见 `InfoBarCore.qml:20`，自动关闭判定见 `:72`（`_autoCloseActive: duration > 0 && …`） |
| 框架示例（带按钮的写法） | `examples/pages/FeedbackPage.qml:25-31` 声明 `Component { id: desktopToastAction; Button {…} }`，:149 以 `"customContent": desktopToastAction` 传入 ⇒ **确认传 Component**。（该例经 NotificationManager 中转；直接实例化 InfoBar 的示例见 `examples/pages/_internal/FeedbackNotificationShowcase.qml:24-28`，五种 severity 各一条、均带 `duration: Enums.duration.persistent`——**那几个示例都没带 customContent**，故「直接实例化 + customContent」这一组合框架内无现成示例，属**推断可用但未实机验证**。） |
| severity 取值域 | `info/success/warning/error/attention/processing/caution`（权威映射 `PrismEnums/Notification.qml:83-93`） | `InfoBarCore.qml:18` 行内注释同列七值 |

**因此重试按钮的落法**：
```qml
// 形态（据上表推断，开工时须实机验证一次）
InfoBar {
    severity: "error"
    title: …                       // 人类可读摘要
    message: …                    // 原文或摘要
    duration: Enums.duration.persistent   // ← 必须显式写，否则 5s 后自关
    closable: false               // 错误条不该被随手关掉（默认 true，见 :19）
    customContent: retryComp      // Component，不是 Button item
}
Component { id: retryComp; Components.AppButton { text: …重试; onClicked: <reload> } }
```
⚠ **两个坑**：① 漏写 `duration: persistent` 会出现「错误条 5 秒后自己消失」；
② `closable` 默认 **true**（:19），错误条通常不该让用户一键关掉——**这条是我的建议，非上游要求**，
若要保留可关闭则删掉该行。
若 `customContent` 传 Component 的形态在实机上不合预期，**退路是「重试按钮放在条下方紧邻位置」**
（指挥官已预授权此退路），不要为此改用别的控件。

**居中→左对齐**属用户已授权的全面改造范围（本轮裁决明载）；回报时须附改前/改后截图。
本包（PKG-usage）与 P0-A 共用件都按此口径实现，避免两处各写一套。

### 7.7 重试入口口径落地（2026-12-25 补充指令＋定稿修订；定稿＝customContent 槽）

指挥官裁定：错误兜底共用件在 message/detail 之外加**可选重试入口**——属性
`retryText` ＋ 信号 `retryRequested()`；不传 retryText 就不显示按钮。依据：上游用量页
错误走 toast，但本项目页面现有重试按钮，删掉属行为退化 ⇒ 统一做成「InfoBar＋可选重试」。

**槽位核验（以 prism 源码为准）**：InfoBarCore 全部公开面无 action/按钮专用槽——仅
`closed()` 信号（InfoBarCore.qml:97）；唯一内容槽 `customContent`(:30) 在水平模式锚在
`textRow.right` 与关闭钮之间（InfoBarContent.qml:177-187），窄消息时余量不足会挤压按钮。
⇒ **按派单备选方案：按钮放条下方紧邻处**（同一 ColumnLayout 内、InfoBar 之后）。

实现（qml/components/AppErrorNotice.qml）：
- `property string retryText: ""` ＋ `signal retryRequested()`；
  `readonly property bool _hasRetry: retryText !== ""`，按钮 `visible: control._hasRetry`
  （空 ⇒ 不显示），`onClicked: control.retryRequested()`。
- implicitHeight 计入按钮高度（`_hasRetry ? retryButton.implicitHeight + spacing : 0`）。
- 按钮样式沿用各页既有惯例：无 style 的 Fluent.Button。

调用方改动（qml/pages/providers/ProvidersPage.qml 加载失败块）：散装
`Fluent.Button { text: "重试"; onClicked: page.refresh() }` 收进共用件——
`retryText: "重试"` ＋ `onRetryRequested: page.refresh()`，接线逐字不变。
不可读条目警示框与 ProviderFormDialog 两处**不加 retryText**（原本就无重试按钮，
红线 22：不新增行为）。

验证：smoke-pkg-providers.mjs 扩至 **38 断言**（新增 PA-10~14 五条：信号/属性声明、
空值不显示、点击转发、按钮位于条下方、未占用 customContent）全绿；全套 17 冒烟全过；
六门禁 exit 0；qmllint 两文件 Error 0；真机 judge **JUDGE_ALL_OK**（(a)(b)(c) 全 0）；
暂存树同步 IN_SYNC。其余 9 个包铺开时一律按本口径：有重试需求的页面用 retryText，
没有的不传。

#### 7.7.1 定稿修订：按钮从「条下方」迁入 customContent（指挥官验收后二次裁定）

首版按「槽位不够就放条下方」的备选把按钮放在条下方紧邻处。指挥官验收后裁定：
**单个按钮宽度小，水平 Loader 放得下 ⇒ 放进 customContent**。已迁移并复验。

实源复核支持该裁定：`customContentLoaderHorizontal` 锚 `textRow.right`~
`closeBtn.left`（InfoBarContent.qml:177-187）。本共用件 `closable:false` ⇒
关闭钮不占位，右界即 `parent.right`，余量最大——单按钮（"重试"约 80px）放得下。

**长 message 截断检查（按派单要求做，以实源几何为证）**：
- message 长文本的处置是**换行**不是溢出：contentLabel `wrapMode: Text.Wrap`
  （InfoBarContent.qml:173）＋ `width: Math.min(implicitWidth, Math.max(0,
  textRow.availableTextWidth − 标题宽))`（:165-172）——长文只缩自身宽度、
  折成多行，**不撑行宽**。
- textRow 左右锚固定（iconContainer.right ~ closeBtn.left，:136-140），
  宽度与消息长度无关 ⇒ customContent 槽区几何恒定，**按钮不会被挤出条外**。
- ⚠ qml.exe 独立跑 QML 在本环境打不出 console（多次尝试均静默退出），真机级
  截图核验待 --snap；上述四条几何事实已固化为冒烟 PE-1~PE-4 断言（读
  <PrismQML 仓库> 实源逐条验证），真机整体验证由 route-smoke judge 承担。

最终形态（qml/components/AppErrorNotice.qml）：`retryText` 非空 ⇒ InfoBar 的
customContent 里出一个 `Fluent.Button { text: retryText; onClicked: control.retryRequested() }`，
visible 由 `_hasRetry` 门控；高度公式不再计按钮（按钮在条内部）。

验证：smoke-pkg-providers.mjs 扩至 **42 断言**（PA-13/14 改为 customContent 口径，
新增 PE-1~4 长文本几何断言，PC-3 断言 providers 点位「重试仍触发原函数
page.refresh()」不变）全绿；全套 17 冒烟全过；六门禁 exit 0；qmllint Error 0；
真机 judge **JUDGE_ALL_OK**；暂存树 IN_SYNC。

**⇒ P0-A API 定稿**：`message` / `detail`（Expander）/ `retryText`+`retryRequested()`
（customContent 按钮）；severity=error、duration:0、closable:false、desktopMode:true
内定。其余各包照此接入。

---

## 8. PKG-apps 执行记录（2026-12-25，指挥官放行单）

### 8.1 实际改动（2 文件）

| 文件 | 改动 | 处 |
|---|---|---|
| `pages/apps/AppsPage.qml` | ①补 `import "../../components" as Components`；②加载失败手拼红字 Label → `AppErrorNotice{message, retryText:"重试", onRetryRequested: page.load()}`（原有重试按钮保留，接线不变）；③卡片 delegate `Rectangle`(radius/bgMedium/borderLight＋整卡 MouseArea) → `Components.AppCard`（`clickEnabled:true`+`onClicked`，高度公式 `col.implicitHeight + spacing.l*2` 代原 `+spacing.xxl`——AppCard contentPadding 默认 l） | 2 |
| `pages/apps/CliInstallSection.qml` | ①**缺陷 G 遗留三条错误全部换 AppErrorNotice**（见 8.2）；②根容器 `Rectangle`(radius.medium/transparent/borderLight) → `Components.AppCard`（`autoHeight:true` 代手算 implicitHeight；`color`/`border.color` 经 Card alias 直转，视觉不变；原 `anchors.margins: spacing.l` 交 contentPadding 承担） | 4 |

合计 6 处结构改造（派单口径 19 处含 §5.1 表里的「6 个手拼 RowLayout 工具/信息行」等
非错误条点位；本单按指挥官指令聚焦错误条与卡片容器，RowLayout 类未动——它们是
面板内信息行而非卡片/错误条，换控件即改排版）。

### 8.2 缺陷 G 遗留三条错误的处理（按派单：serde 原文放 detail）

| 点位 | 原形态 | 新形态 |
|---|---|---|
| `loadError`（读取安装列表失败） | 手拼 error 色 Label，`text: "读取安装列表失败："＋col.loadError` | `AppErrorNotice{message: 同文案}`。**serde 原文留在 message**——它就是「参数解析失败: ...」那句话的主体，拆开会让 message 变成半句话 |
| `versionsError`（版本探测失败） | secondary 色 Label，`text: i18n提示句 ＋ " " ＋ col.versionsError` | `AppErrorNotice{message: i18n提示句, detail: col.versionsError}`——**提示句进 message、serde 原文进 detail 可展开区** |
| `updatesError`（更新检查失败） | 同上形态 | 同 versionsError 处理 |

**三处原本都没有重试按钮 ⇒ 一律不传 retryText**（红线 22：不新增行为）。
AppsPage 那处原本有重试 ⇒ 保留为 `retryText`＋`onRetryRequested`。

### 8.3 §6.3 四条判据实测输出（apps 目录）

```
判据1 radius 手拼：残留 2 处，均为非卡片容器且已就地注明 card-exempt
  AppsPage.qml:338        「侧栏中/已隐藏」pill 药丸（自带独立 MouseArea 点击区）
  CliInstallSection.qml:868 来源徽章 small 圆角块（等宽字体串，Tag 是色点+文字形态）
  （两处卡片容器已换 AppCard：AppsPage 卡片 delegate、CliInstallSection 根容器）

判据2a 手拼错误条文本拼接：0 命中（原 :269 与 :671 两处均已换共用件；
  CliInstallSection 剩下的 "读取安装列表失败：" 拼接串宿主已是 AppErrorNotice.message）

判据2b customTextColor/getColorByLevel：3 命中，全为 warning 级状态标记，非兜底条
  CliInstallSection.qml:725 installed_but_broken「已安装但无法运行」
  CliInstallSection.qml:742 Node 版本不够挡住升级
  CliInstallSection.qml:900 安装条目「已禁用」标记
  ⇒ error 级残留 0 处（冒烟 AD-5/AD-6 断言守这条）

判据3 设置行/空态：0 命中（该目录无手拼开关行；空态是单行 Label 提示，非 EmptyState 语义）
```

### 8.4 验证输出

- qmllint（两文件）：**Error 0**，残余警告全属基线 `[missing-property]`/`[unqualified]`。
- 六门禁全 exit 0。
- 新建 `tests/smoke/pkg-apps.mjs`（**29 断言**）：派单要求的两类齐备——
  **「文案逐字保留」** AP-1／CI-1／CI-4／CI-6／CI-8（含 i18n 提示句计数恰为 2）、
  **「可见性条件不变」** AP-2／CI-2／CI-5／CI-7；另有卡片替换的结构与点击行为断言
  （AC-1~6）、「原本无重试者不新增」（CI-3/CI-9）、§6.3 判据（AD-1~6）。
- **全套 19 个冒烟连跑三次全绿**（确定性）；既有 cli-fg(13)/cli-k2(90)/pkg-providers(42) 全过。
- 真机 route-smoke（v1310 exe）：`ROUTE_SMOKE apps OK`、
  `backend-calls page=apps delta=70`、stderr **无任何**提及 AppsPage/CliInstallSection/
  AppCard/AppErrorNotice/non-existent 的行；judge **JUDGE_ALL_OK**（(a)(b)(c) 全 0）。
- 暂存树：两文件 diff 确认 IN_SYNC（改完立即同步，遵 §7.5 纪律）。

### 8.5 ⚠ 并发写冲突一次（非本会话造成，记录以免后人误判）

judge 首轮 JUDGE_FAIL，4 条失败全指向 `pages/usage/UsagePage.qml:712`
`Cannot assign to non-existent property "autoHeight"`——**usage 会话正在同文件改造中**
（其 17:35:38 的编辑把 delegate 注释写成「→ AppCard」但基座仍是 `Rectangle`，
而 autoHeight 只有 Card 家族才有）。项目树与暂存树同时命中该错 ⇒ 与本单无关。
处置：不动他们的文件，只同步自己的两个文件；数分钟后其自行改完，judge 复跑转 ALL_OK。
⇒ 与 §7.5 同型问题的另一面：**共仓多会话时，judge 失败先按 file= 定位归属再动手**。

---

## 9. PKG-sessions 执行记录（2026-12-25，指挥官派单）

### 9.1 MessageBubble 五个 Rectangle 的分类（派单要求先分清）

| # | 位置 | 分类 | 处置 |
|---|---|---|---|
| 1 | `root`（:12 原行） | **卡片容器**——每条消息的外框卡片：radius.medium ＋ role 相关底色 ＋ 常态 1px 描边 | → `Components.AppCard`（`autoHeight:true`；color/border 经 Card alias 直转 ⇒ flashHighlight 换色换粗机制不变） |
| 2 | thinking 块（:86 原行） | 气泡内嵌分段装饰（track 底色＋内嵌缩进） | 保留手拼＋`card-exempt` |
| 3 | imageBox 图片块（:118 原行） | 同上 | 保留手拼＋`card-exempt` |
| 4 | tool_call 块（:200 原行） | 同上 | 保留手拼＋`card-exempt` |
| 5 | tool_result 块（:228 原行） | 同上（status==="error" 时换 pressedStrong 底色，仍是同一内嵌形态） | 保留手拼＋`card-exempt` |

判据：2–5 共用同一「track 底色＋small 圆角＋内嵌缩进」形态且都挂在气泡内部的
`ColumnLayout` 里，是**分段装饰**而非卡片；换 Card 会引入 header/padding 层级与描边
⇒ 观感变化，按红线 22 保留。

配套改动：根气泡换 AppCard(autoHeight) 后，调用方
`SessionsPage.qml` 的 `implicitHeight: childrenRect.height` 手算必须删除
（否则两层各算一次并与 contentPadding 冲突），气泡内层
`anchors.margins: spacing.l` 交 `contentPadding` 承担（等值）。

### 9.2 SessionsPage 改动

| 点位 | 原形态 | 新形态 |
|---|---|---|
| 会话列表加载失败 | 手拼 error 色 Label＋散装重试 Button | `AppErrorNotice{message, retryText, onRetryRequested: page.loadList()}` |
| 正文搜索失败原因原文 | error 色 Label＋下方独立 RowLayout 里的 AppButton 重试 | `AppErrorNotice{message}`；**重试按钮留在外部 RowLayout**——它原本与原因行是兄弟而非同块，收进 retryText 会把按钮挪进条内改变排布 ⇒ 红线 22 |
| 详情加载失败 | 手拼 error 色 Label＋散装重试 Button | `AppErrorNotice{message, retryText, onRetryRequested: openSession(selectedSession)}` |
| 行 delegate | `Rectangle`(radius/bgMedium/borderStrong)＋整行 MouseArea | `Components.AppCard`（clickEnabled＋onClicked，双分支逻辑原样） |

⚠ **一处行为微变需报备**：会话列表那条的重试文案由硬编码 `"重试"` 改为
`Theme.I18n.common.retry || "重试"`。zh_CN 下 `common.retry`＝"重试"（已核
shared/locales/prismqml/zh_CN.json）故中文观感不变，但其它语言会显示该语言的
「重试」而非中文硬串。理由是同文件另两处重试用的正是这个键，统一口径；
若判为越界可一行回退成硬编码。

**三处命中计数钩子一字未动**（指挥官点名）：`_counted`／`_syncCountedRow()`／
`on_HitChanged:` ＋ `Component.onCompleted/onDestruction` 全在 delegate 属性区，
与基座类型无关；`hitRowCount()`／`_trackHitRow()` 两个口未触碰。
冒烟 `smoke-hitrowcount.mjs` **24/24 通过**（SH-1~5 另做结构断言）。

### 9.3 §6.3 四条判据实测输出（sessions 目录）

```
判据1 radius 手拼：残留 4 处，全为 MessageBubble 的 small 内嵌块，均已注明 card-exempt
  （两处卡片容器已换 AppCard：行 delegate、气泡根容器）
判据2a 手拼错误条文本拼接：0 命中（原 :1084 与 :1587 两处均已换共用件）
判据2b customTextColor/getColorByLevel：0 命中（error 级清零；本目录无 warning 级状态标记）
判据3 设置行/空态：0 命中（本目录无手拼开关行；空态是三分支单 Label 提示，非 EmptyState 语义）
```

### 9.4 验证输出

- qmllint（两文件）：**Error 0**。
- 六门禁全 exit 0。
- 新建 `tests/smoke/pkg-sessions.mjs`（**31 断言**）：派单两类齐备——文案逐字
  保留 SS-1/SS-4/SS-7、可见性条件不变 SS-2/SS-5/SS-8；另含三钩子原样断言
  SH-1~4、查询口 SH-5、点击双分支 SH-7、气泡双色/flashHighlight SB-3/4、
  豁免计数 SB-6/7。**`smoke-hitrowcount.mjs` 24/24**（指挥官点名项）。
- 全套 **20 个冒烟**连跑三次全绿；核心五冒烟三连确定性确认。
- offscreen route-smoke（遵 GUI 禁令，`QT_QPA_PLATFORM=offscreen`）：
  **`ROUTE_SMOKE sessions OK`**、`(d)` 会话正文搜索断言
  **`content-search SEARCH OK matchedSessions=1`＋`PROBE enabled=true`**（绿）、
  `backend-calls page=sessions delta=3`；stderr 无提及 SessionsPage/MessageBubble/
  AppCard/non-existent 的行；进程收尾核对为空。
- 暂存树两文件 IN_SYNC。

### 9.5 本轮自查抓到的一个自造缺陷（记录以免重犯）

给四个内嵌块插 `card-exempt` 注释时，替换模式把 `Rectangle {` 与 `id: imageBox`
两行**吞掉了**（模式里含这两行、替换文本只留注释），后果：文件只剩 1 个
`Rectangle {`（应 4）、花括号净差 −3。发现路径：check-qml-scope 突然报
MessageBubble 13 处「宿主=(未知前缀)」——**是门禁抓到的是我的编辑事故，不是新缺陷**。
处置：从 `_scratch/MessageBubble.pre-pkg.qml` 备份整体重放（一次性脚本、四处锚点
逐个 assert 存在），随后 `node -e` 数花括号校验归零、`grep -c "Rectangle {"` 回到 4、
lint/scope/冒烟全复绿。
⇒ 纪律：**批量插注释类改动，替换模式不要包含后续实体行**（只在前插入），改完用
「结构计数」（Rectangle 个数、花括号平衡）而不是只看 lint 判定。

---

## 10. PKG-plugins ＋ PKG-mcp 合并包执行记录（2026-12-25，指挥官派单）

### 10.1 🔴 MCP 页右缘裁切：静态分析结论（未修，按派单「找不到就标待 --snap」）

**先纠正对照表 §4 P0-c 的嫌疑点——它指错了按钮。**

| 项 | 内容 |
|---|---|
| 用户实际所见 | MANUAL_TEST_RESULTS §7.4/§8.5：**「按这里的开关重写各应用配…」**被右缘裁切（1200 逻辑像素宽），文案键 `mcpPage.resync`（zh_CN.json:4548，12 字） |
| 该按钮现在的位置 | `McpPage.qml:520-525`，位于 **`Flow { id: toolRow }`（:471-479）** 内——即 §4 P0-c 所说的「上一轮 RowLayout→Flow」改造**已覆盖它** |
| 文档 §4 P0-c 的嫌疑点 | `discCol` 内 `RowLayout { Layout.alignment: Qt.AlignRight }`（:748-770，重新检查／查看并导入／忽略三枚） |

**为什么嫌疑点不成立（静态算术，非观感判断）**：

- 三枚按钮文案长度 4／5／2 字（zh_CN 实测）。ButtonCore.contentWidth
  （ButtonCore.qml:273-284）＝`max(buttonMinWidth, 内容宽 + leading + trailing)`，
  leading/trailing 均 `spacing.m`＝8（ButtonLogic.js:195-201，无 menu feature 分支）。
- RowLayout 需求 ≈ (4·14+16) + (5·14+16) + (2·14+16) + spacing.s·2 ≈ **214px**。
- 可用宽度：横幅外缘 `Layout.left/rightMargin = Theme.Constants.contentPadding`
  ＝`Enums.spacing.xxxl`＝24（Constants.qml:39；Metrics.qml Spacing 块 xxxl:24），
  `discCol` 再扣 `anchors.left/rightMargin = spacing.l`＝12 ⇒ 1200 宽下余
  **≈1128px**。214 ≪ 1128 ⇒ **该 RowLayout 不可能被右缘裁切**。
- 反之 `toolRow` 是 Flow：Flow 在宽度不足时**折行而非裁切**，但 Flow 的子项若含
  不吃换行语义的控件（`Fluent.SegmentedControl` :481、`Components.LoadingIndicator` :496）
  则行为取决于其 size hint。**这才是需要真机读数才能定论的点。**

**结论与处置**：候选根因二选一，静态分析无法判别——
①用户看的是 Flow 改造**之前**的旧包（截图 R5-mcp.png 摄于 v0620，早于该注释记载的改动）；
②`SegmentedControl` 不参与 Flow 折行，把后续按钮顶出右缘。
按派单口径**不猜着修**，标 **「待 --snap 读数」**：需 1200 宽窗口下量
`toolRow.children[i].x + width` 的最大值是否 > `toolRow.width − rightPadding`，
以及 SegmentedControl 的 implicitWidth。本轮**未改 McpPage 工具行一行**。

### 10.2 实际改动（4 文件）

| 文件 | 改动 | 处 |
|---|---|---|
| `components/AppErrorNotice.qml` | **新增 `severity` 可覆写属性**（默认仍 `"error"`）。依据：本包发现两处既有提示条底色分别是 warning／attention 级，写死 error 会改观感（红线 22）。取值域经实源核验 `PrismEnums/Notification.qml getSeverityLevel` | 1 |
| `plugins/PluginsPage.qml` | 四个手拼 Rectangle 错误/警告条 → AppErrorNotice（标题句进 message、serde 原文进 detail、原重试走 retryText）；操作失败条 `severity: "warning"` 保留原底色语义；三张列表卡 delegate → AppCard（高度公式沿用，不设 autoHeight） | 7 |
| `mcp/McpPage.qml` | 不可读条目警示框 → AppErrorNotice＋外置删除按钮；取失败提示 Label → AppErrorNotice；**发现横幅**手拼 Rectangle → AppErrorNotice（双级 severity 三元映射、四段文案逐字保留、三枚动作按钮留外层动作行）；服务器列表卡 → AppCard | 4 |
| `mcp/McpDiscoveryDialog.qml` | 勾选列表卡 → AppCard，**显式 `borderRadius: radius.small`** 保留原半径（AppCard 默认取 skin.radius.card，不覆写即改观感） | 1 |

### 10.3 §6.3 四条判据实测输出（两目录合并）

```
判据1 radius 手拼：0 命中（改前 11 处：Plugins 7＋Mcp 4，全清）
判据2a 手拼错误条文本拼接：0 命中
判据2b customTextColor/getColorByLevel：仅剩 3 处，全为**连通性结果行的状态着色**
  McpPage:866-870（connected→success / authRequired→warning / 其余 secondary）
  ——它是逐行状态标记而非兜底条，且三态映射无对应共用件 ⇒ 保留（§6.3 允许「别有用意的着色」）
判据3 设置行/空态：0 命中（EmptyState 已在用 2 处，未见手拼空态文案）
```

### 10.4 验证输出

- qmllint（四文件）：**Error 0**；每轮批量编辑后做**结构计数校验**
  （`grep -c "delegate: Rectangle {"` 由 3→0、node 数花括号平衡＝0、
  `grep -c card-exempt` 复核），遵指挥官「批量编辑用一次性脚本＋改完结构计数」。
- 六门禁全 exit 0。
- 新建 `tests/smoke/pkg-plugins-mcp.mjs`（**47 断言**）：文案逐字 PL-1/5/8/10/
  MC-1/2/5/9 ＋ 可见性条件不变 PL-3/5/9/11、MC-6/8；另含 severity 契约 AV-1~3
  （取值域对 Notification.qml 实源核验）、三卡高度公式保留 PC-4、
  小半径覆写 DK-2、动作按钮保留 MC-11、四路重试接线计数 PL-12。
- **全套 21 个冒烟**连跑三次全绿；既有 plugins 三包冒烟（lbatch/lbatch2/lupdate）全过。
- offscreen route-smoke：`ROUTE_SMOKE mcp OK`、`ROUTE_SMOKE plugins OK`、
  `backend-calls page=mcp delta=3`／`page=plugins delta=4`；stderr 无提及四文件的行；
  进程收尾核对为空。**judge JUDGE_ALL_OK**（(a)(b)(c) 全 0）。
- 暂存树四文件 IN_SYNC。

### 10.5 ⚠ 两处如实报备的行为微变

1. **PluginsPage 操作失败条的底色**：原 `getBgColor("warning")`（淡黄）⇒ 换共用件后
   靠新增的 `severity: "warning"` 覆写还原。若指挥官认为共用件不该开 severity 参数，
   替代方案是给 AppErrorNotice 加 `AppWarnNotice` 包装或回退该处——请裁定。
2. **McpPage 发现横幅的三段说明文字**改由 `detail`（Expander 可展开区）承载，
   原先是常驻可见的四段 Label ⇒ **默认折叠后可见文字减少**。文案一字未改，
   但「默认是否展开全部」属产品判断。若要常驻可见，需给共用件加 `detailExpanded`
   初值参数或该处不用 detail。请裁定。

---

## 11. 延后项清单（--snap 就绪后逐项读数用；2026-12-25 汇总 §7–§10 与本包裁定）

> 用法：`--snap` 模式可用后，**按本表逐项读数**，每项照「通过标准」判过/不过。
> 「需要量的属性」列给出确切表达式，避免读数时再翻源码找属性名。
> 状态标记：⏸ 等 --snap ／ 🔒 需产品裁定 ／ 🚫 本轮明确不做。

### 11.1 等 --snap 读数即可定论的项

| # | 项目 | 文件:行 | 需要量的属性 | 通过标准 | 出处 |
|---|---|---|---|---|---|
| D1 | 🔴 MCP 工具行右缘裁切（用户实际所见） | `mcp/McpPage.qml:472`（`Flow { id: toolRow }`）、子项 :481 `Fluent.SegmentedControl`、:496 `Components.LoadingIndicator`、:502-537 七枚 AppButton | ①`toolRow.width` 与 `toolRow.rightPadding`；②逐子项 `child.x + child.width` 的最大值；③`SegmentedControl.implicitWidth`；④是否任一子项 `x+width > width − rightPadding` | 1200 逻辑像素宽下，**全部子项** `x+width ≤ toolRow.width − rightPadding`。若 SegmentedControl 不参与折行导致越界 ⇒ 修法是给它设 `Layout.preferredWidth` 或挪出 Flow，不是改按钮 | §10.1（已用算术排除 discCol 那枚 RowLayout：需求 214px ≪ 可用 1128px） |
| D2 | AppErrorNotice 长 message ＋ retryText 的按钮不被挤出 | `components/AppErrorNotice.qml`（customContent 内按钮） | InfoBarContent 侧：`textRow.availableTextWidth`、`customContentLoaderHorizontal.x/.width`；共用件侧：`bar.message.length` | 塞入 200 字以上 serde 原文＋retryText 非空时，按钮完整落在条内（`loader.x + loader.width ≤ bar.width`），message 换行不溢出 | §7.7.1（静态几何四条已固化冒烟 PE-1~4；真机截图待补） |
| D3 | 各页顶部大片空白（P0-b） | `shell/AppPageHeader.qml`（2 处 Rectangle）、各页根 ColumnLayout 首块 margin（`apps/AppsPage.qml:305` 区、`auth/AuthPage.qml:282` 区） | ①`AppPageHeader.height`；②每页根 ColumnLayout 的 `spacing` 与首子项 topMargin；③内容首元素相对窗口顶的 `y` | 量出三层各自像素占比后决定砍哪层；**不许凭观感调数值**。改前改后各截一张同尺寸图对比 | §4 P0-b、§5.2-11 |
| D4 | 全部已换控件点的视觉前后对比 | providers/apps/sessions/plugins/mcp 六包共 **约 20 个改造点** | 逐点截图 | 每个点改前改后同窗口尺寸各一张，存 `_scratch/<pkg>-before.png`／`-after.png`；差异须能逐条解释为「控件默认观感差异」而非回归 | §6.3 判据 4、§7.6-3 |

#### 11.1.1 D1 读数与修复记录（2026-12-26，--snap 实测）

**修前读数**（rust-host --snap，1280×800 与 1600×1000 两档相同）：`pw:246`，各子项
x 几乎全为 24（leftPadding），仅两处 112/118 ⇒ Flow 只拿到 implicitWidth 246px，
**几乎每个按钮折成单独一行、整个工具行竖排**。判据④：多数子项越界。

**根因**（与 shell 正在修的 AppPageHeader「height 被压 0」同型）：`McpPage.qml` 的
`Flow { id: toolRow }` 是 **ColumnLayout 直接子项**却写裸 `width: parent ? parent.width : 0`
——布局分配时 width 绑定被覆盖，按 implicitWidth 得分 ⇒ 246px。Layout 子项的尺寸
必须走 `Layout.*` 声明，裸 width/height 会被父布局吞掉。

**修法**（指挥官裁定的最小修）：删 `width:` 行，改 `Layout.fillWidth: true`（一处）。
同时按 rust-host 建议把 diagProbe 的结果载体从 objectName 改为独立
`property string result`（objectName 固定 "mcpToolRowProbe"），宿主通道＝
find_child_by_name("mcpToolRowProbe") → property_string("result")。

**复测判据（2026-12-26 rust-host --leak-ab 实测，三条全过 ⇒ D1 结案 ✅）**：
- ① pw 随窗宽变化：**1280 档 pw:958／limit:934／over:0**（横排布局正确）；
  **1600 档活实例 pw:1278／limit:1254／over:0**。内容区宽由宿主实读
  appShellContentColumn.width 匹配（不写死），两档均命中当前活实例。
- ② over=0（无子项越界）。
- ③ 1280 下子项 x 不再全为 24。

**附带定性「实例泄漏」**（勿在本节写成真泄漏）：上轮 snap-seq 里 mcpToolRowProbe
计数 1→5 递增，经宿主 A/B/C 三组对照（--leak-ab，offscreen 同序列 mcp/usage
交替×5）：A（全程不取句柄、终点数一次）＝5、B（每次进 mcp 都数）＝5、
C（每步导航后 sendPostedEvents(nullptr, DeferredDelete) 再数）恒 1 ⇒
**不是 qml 缺陷**：QML destroy() 走 deleteLater，而测试驱动的连续 processEvents
本地循环不处理 DeferredDelete（Qt 文档明文），旧实例在 pump 环境永不销毁；
真实事件循环下销毁正常。qml 侧无需任何改动。已知限制记录于
docs/MANUAL_TEST_PLAN.md §19（rust-host 会话写入）。

**D1 读取协议**（供后续引用）：find_child_by_name("mcpToolRowProbe") 可能命中多个
（pump 环境下含未销毁旧实例）；宿主侧现行做法＝枚举全部同名实例→逐个置空-invoke-
重读→挑 result 非空且 pw==appShellContentColumn 实宽者。计数类判读前先冲刷
DeferredDelete，或接受多实例口径。

---

### 11.2 需产品/指挥官裁定后才能动的项

> **通用判据（指挥官 2026-12-25 裁定，适用一切 detail/折叠设计）**：
> **面向用户的说明文字 ⇒ 常驻显示（进 message）；机器原文（serde／堆栈／报错 detail）⇒ 放进 detail 折叠。**
> D5/D6 与发现横幅（D7）结论不同正因判据对象不同：前者折的是 serde 原文，后者折的是写给用户看的操作说明。

| # | 项目 | 文件:行 | 现状 | 裁定结果 | 出处 |
|---|---|---|---|---|---|
| D5 | ProvidersPage 手拼空态未换 EmptyState | `providers/ProvidersPage.qml:366-371`（两行 Label：「还没有供应商」＋操作指引） | 保留手拼，已就地注明理由 | ✅ **维持现状，不换 EmptyState**（红线 22：该空态带下一步动作指引，EmptyState 无动作 ⇒ 换它即改交互）。已决，无需再议 | §7.3 判据3；裁定 2026-12-25 |
| D6 | PluginsPage 四处错误条的 detail 折叠 | `plugins/PluginsPage.qml:634/649/838/991` 四处 AppErrorNotice 均用了 `detail` | serde 原文默认折叠不可见 | ✅ **保持折叠，不改常驻**。这四处被折叠的是 serde 原文——正是缺陷 G 与用户「把 serde 原文糊在界面上」抱怨所指，P0-A 定稿时有意这样设计；CLI 面板同款处理。与 D7 判据不同的原因见上方通用判据 | 裁定 2026-12-25 |
| D7 | ~~McpPage 发现横幅默认可见文字减少~~ | `mcp/McpPage.qml:671-706` | ✅ 已按裁定改完：四段说明全部进 message 常驻，不用 detail、不加 detailExpanded 参数；冒烟 MC-9b/9c/9d/9e 断言「四段默认可见」；judge JUDGE_ALL_OK | ✅ 已闭环。折叠对象是写给用户的操作说明 ⇒ 常驻 | §10.5-2 → 裁定执行 |

### 11.3 本轮明确不做／等排期的项

| # | 项目 | 文件:行 | 为什么延后 | 解锁条件 |
|---|---|---|---|---|
| D8 | CommandBar 替换工具行（§3.5） | `mcp/McpPage.qml:472` 及各类手拼 Flow/RowLayout 工具行 | CommandBar 是数据驱动形态（数组＋`actionTriggered(index, action)`），换它会改现有 `onClicked` 直连写法——**属行为改动不是等价替换**；且纯按钮排布宽度够时 Flow 折行已解决裁切，无「更多」溢出语义 | 出现真实溢出需求（命令多到一行放不下且有层级语义）时再换 |
| D9 | Expander 替换手拼可折叠区（§3.6） | **点位清单未枚举**（§5.2-13） | §3.6 只给了控件与判据，没给逐页点位；盲换会改交互接线（受控 `expanded`、`onToggled`） | 先做一轮「手拼可折叠区点位普查」产出清单，再逐点换；每点须改前后截图 |
| D10 | CliInstallSection 内层重构（§4 P0-a） | `apps/CliInstallSection.qml`（现约 950 行）：6 个 RowLayout ＋ delegate RowLayout | 用户点名过「布局一坨」，但该页是**逻辑最密的一页**（进度映射/升级判定/卸载确认三套异步态）。外层容器已在本轮换成 AppCard；**内层分区/折叠/SettingsCard 化未做** | 单独一轮，改一屏截一屏对比；勿动状态机。依赖 D9 的折叠点位清单 |
| D11 | §5.2 框架侧 10 条未验证属性 | 见 §5.2-1~10（trim_* 枚举消费、Badge 枚举废弃疑、ComboBox 属性面、Separator 隐藏 API、Scroll 枚举数值、ExpanderCore 四 alias、SelectorBar/SegmentedControl items schema、三个 State 类型运行期行为、StateWidget 导出稳定度、AutoUpdatePage/demo_neo 用法） | 都是「源码里看到了定义但没验证运行期行为/消费点」，不动业务代码就不必验 | 任何一项要被实际使用时先验；`--snap` 就绪后可顺带用真机验证其中可视项（ComboBox/SelectorBar/State 族） |

### 11.4 汇总统计

- 等 --snap：**4 项**（D1–D4，其中 D1 是用户实际反馈的那一处裁切）。
- 需裁定：**2 项**（D5、D6；D7 已闭环留作范例）。
- 明确延后：**4 项**（D8–D11）。
- 本表只登记「有确切文件:行与可判标准」的项。§5.2 的框架侧疑点集中在 D11 一条内，
  不拆散——它们没有独立的通过标准，只有「用到时才验」。

### 11.5 D9 Expander 点位普查结果（2026-12-25，只读扫描 qml/pages/** 与 qml/shell/**）

**扫描方法**：三路交叉——①`property bool *(Expanded|Open|Collapsed|detailVisible|showDetail)`
属性声明；②`visible:` 绑定到上述变量的消费点；③`function toggle*/_toggle*` 函数面，
再逐处人工排除「开关语义」（enable/disable switch）与「导航语义」（侧栏抽屉）。

**结论：真·手拼「标题/触发 ＋ 展开/收起」结构只有 2 处。**

| # | 文件:行 | 展开状态变量 | 默认态 | 触发器 | 上游 React 对应 |
|---|---|---|---|---|---|
| E1 | `pages/apps/AppsPage.qml:131`（状态）、`:165-169`（`toggleInstallPanel`）、`:420-427`（「管理」按钮）、`:441-451`（`CliInstallSection` visible）、`:453-456`（`panelExtraHeight` 高度补偿） | `property var installPanels: ({})`——**按 appId 的映射表**（一屏 19 卡逐个展开，非全页单布尔；:128-130 注释记载了与上游的差异原因） | **收起**（空映射 ⇒ 所有卡 `!== true`） | 卡片内「管理」按钮 `onClicked: page.toggleInstallPanel(card.app.id)` | `apps/AppsPage.tsx:207-209` `useState<Partial<Record<ToolName,boolean>>>({})` ＋ `:219 useToolManagement(expanded,…)` ＋ `:743 expanded={expanded[row.tool] ?? false}`；触发行在 MoreHorizontal 菜单项「管理」（:2145-2147）。⚠ 上游安装列表是 AppRow **之外的独立 section**（:2098-2106），本端塞进卡片内部 ⇒ 才有 `panelExtraHeight` 高度补偿；上游无此问题 |
| E2 | `pages/providers/ProviderFormDialog.qml:27`（状态）、`:382-399`（`_togglePreview`，含取数副作用）、`:497-501`（文案切换按钮「预览生效配置/收起预览」）、`:559-561`（`previewCol` visible） | `property bool previewExpanded: false` | **收起** | 按钮文案随状态切换，点击即切换并顺发 `get_provider_editor_view` 取数 | **无直接对应**。上游 `providers/forms/CommonConfigEditor.tsx` 的 JSON 编辑器是**常显**的（通读 :52-71 无 collapsed/open state）——「点开才预览」是本端 QML 侧自创的形态。故换 Expander 不是「对齐上游」而是「改既有交互」 |

**扫到但判定为非折叠结构（不入清单，防后人重扫）**：

| 位置 | 形似原因 | 为何不算 |
|---|---|---|
| `sessions/SessionsPage.qml:144/1058-1062`（contentSearchEnabled） | 有 toggle 函数＋条件可见区块 | 语义是**设置开关**（写回 save_settings 持久化），且空态引导文案明确「点『开启正文搜索』」——是 switch 不是 disclosure |
| `skills/SkillsPage.qml:78`、`prompts/PromptsPage.qml:532`、`mcp/McpPage.qml:252`（toggleServer/toggleSkill/_toggleEnabled） | 名字带 toggle | 启停开关（enabled/disabled），无展开体 |
| `shell/AppShell.qml:236/252/257`（nav.isExpanded） | 名字带 Expanded | 侧栏导航抽屉宽度切换，属 shell 归属（另一会话），且不是「内容区展开」 |
| `apps/CliInstallSection.qml` 内部 | 面板本身是个可展开体 | 它是 E1 的**被展开内容**，内部无第二级折叠（grep expanded/collapsed 零命中） |

**换 Expander 的可行性判词（供 D9/D10 排期用）**：
- **E1 不建议换**：状态是按 appId 的映射表而非单布尔，ExpanderCore 的受控 `expanded`
  （ExpanderCore.qml:20）只承载单实例布尔；每卡各挂一个 Expander 可行但要把
  「面板展开时补高」（panelExtraHeight）改成 Expander 自身高度动画——交互形态变化，
  属行为改动。且它的上游对应本来就不是 Collapsible 家族。
- **E2 可换但要先裁定**：换成 Expander 后「预览生效配置」按钮消失（Expander 头即触发器），
  且 `_togglePreview` 的取数副作用要挪到 `onToggled(true)`——功能等价但接线重构；
  上游无此折叠形态，换了反而偏离上游。建议维持现状并在此登记理由。
- ⇒ **D9 的最终产出＝本清单**：项目里手拼可折叠区就这 2 处，且都不属于
  「该换而未换」的欠账；§3.6「存在手拼可折叠处」的表述据此收窄为
  「存在但各有保留理由」。Expander 全项目 0 用量的现状可以维持。

---

## 12. 跨包一致性审计（2026-12-25，只读；不改 qml）

范围 `qml/pages/**` ＋ `qml/shell/**` 全树。四项逐条核对，**不合规条目集中列在 §12.5**。

### 12.1 §6.3 四条 grep 按包汇总

| 判据 | 命中总数 | 已带豁免说明 | **无说明（不合规）** |
|---|---|---|---|
| 1 radius 手拼 | 16 | 12 | **4** |
| 2a 手拼错误条文本拼接 | 0 | — | 0 |
| 2b statusLevel 着色 | 15 | 15（全为状态标记/进度指示，见下） | 0 |
| 3 空态文案 | 6 | 6（5 处在 EmptyState/专用空态调用处，1 处见 §12.5-③） | 0（但见 §12.5-③） |

判据 1 的 16 处分布：apps 2、auth 2、prompts 1、providers 3、sessions 4、settings 1、skills 2、usage 1。
判据 2b 的 15 处全部是**别有用意的着色**（§6.3 允许项）：CliInstallSection 三处 warning 级状态标记
（installed_but_broken／nodeGap／isDisabled）、AuthPage 两处（attention 提示／warning 标记）、
McpPage 两处（连通性三态着色）、ProviderCard 一处（deleteBlockedReason）、
ProviderFormDialog 两处（previewBusy 行内进度指示）——均非「错误兜底条」用途。

### 12.2 AppErrorNotice 用法核对（26 处，D6 判据）

D6 判据＝**面向用户的说明文字放 message；机器原文（serde／堆栈）放 detail**。逐处结论：

| 文件:行 | message 内容 | detail | severity | retry | D6 判定 |
|---|---|---|---|---|---|
| apps/AppsPage:270 | 「加载失败：」＋loadError | — | 默认 error | ✅ load() | ⚠ 见 §12.5-① |
| apps/CliInstallSection:678 | 「读取安装列表失败：」＋loadError | — | 默认 | 原本无 ⇒ 未加 ✅ | ⚠ 同 ① |
| apps/CliInstallSection:749 | i18n 提示句 | versionsError（serde） | 默认 | 原本无 ✅ | ✅ 合判据 |
| apps/CliInstallSection:757 | i18n 提示句 | updatesError（serde） | 默认 | 原本无 ✅ | ✅ 合判据 |
| auth/AuthPage:226 | 「加载授权状态失败：」＋loadError | — | 默认 | ✅ refresh() | ⚠ 同 ① |
| auth/LoginDialog:365 | 「登录失败：」＋errorMessage | — | 默认 | ✅ startLogin() | ⚠ 同 ① |
| mcp/McpPage:612 | unreadableEntry.title | hint＋entry.error | 默认 | 删除钮在外层动作行 ✅ | ✅ 合判据 |
| mcp/McpPage:646 | common.error＋_unreadableError | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| mcp/McpPage:674 | 四段用户说明 join | —（裁定②：常驻） | 动态 error／attention ✅ | 三钮在外层 ✅ | ✅ 合判据（裁定范本） |
| plugins/PluginsPage:634 | loadFailed 标题句 | errorMessage（serde） | 默认 | ✅ reload() | ✅ 合判据 |
| plugins/PluginsPage:649 | actionError | — | **warning 覆写** ✅ | ✅ 两步接线原样 | ✅ 合判据 |
| plugins/PluginsPage:838 | catalogLoadFailed 标题句 | catalogError | 默认 | ✅ loadCatalog() | ✅ 合判据 |
| plugins/PluginsPage:991 | marketsLoadFailed 标题句 | marketsError | 默认 | ✅ loadMarkets() | ✅ 合判据 |
| prompts/PromptFormDialog:78 | errorMessage | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| prompts/PromptsPage:341 | 「加载提示词失败：」＋loadError | — | 默认 | ✅ refresh() | ⚠ 同 ① |
| providers/ProviderFormDialog:598 | errorMessage | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| providers/ProvidersPage:348 | 「加载失败：」＋loadError | — | 默认 | ✅ refresh() | ⚠ 同 ① |
| providers/ProvidersPage:403 | 「名称」的数据无法读取 | hint＋entry.error | 默认 | 删除钮在外层 ✅ | ✅ 合判据 |
| sessions/SessionsPage:1085 | 「加载会话列表失败：」＋loadError | — | 默认 | ✅ loadList()（i18n 键，已批准） | ⚠ 同 ① |
| sessions/SessionsPage:1118 | contentSearchFailed＋_contentError | — | 默认 | 重试钮在外层 RowLayout ✅ | ✅ 合判据 |
| sessions/SessionsPage:1590 | 「加载消息失败：」＋detailError | — | 默认 | ✅ openSession() | ⚠ 同 ① |
| skills/SkillRepoDialog:290 | _formError | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| skills/SkillRepoDialog:450 | _tokenError | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| skills/SkillsPage:709 | _sshError | — | 默认 | 原本无 ✅ | ⚠ 同 ① |
| usage/RequestDetailDialog:144 | requestLoadFailed 标题句 | loadError（serde） | 默认 | ✅ load() | ✅ 合判据 |
| usage/UsagePage:417 | 「加载失败」标题句 | errorMessage | 默认 | ✅ reload() | ✅ 合判据 |

**统计**：26 处中 **10 处完全合 D6 判据**（有 detail 分离或裁定豁免），**14 处属「① 型」**，
**2 处**为外层动作行的合规变体（McpPage:612、SessionsPage:1118，计入上表 ✅）。
severity 覆写仅 PluginsPage:649 一处（warning），与 D6 裁定一致；其余全默认 error。
**retry 接线核对结论：原本带重试按钮的 13 处全部保留**（AppsPage／CliInstallSection 无重试的 3 处、
PromptFormDialog／SkillRepoDialog×2／SkillsPage 原本也无 ⇒ 未新增，符合红线 22）。

### 12.3 AppCard 用法核对（23 处，§7 高度规则）

§7 定稿的两条高度写法：
- **A 式（autoHeight）**：`autoHeight: true`，内容用 default property `content` 直挂，边距交 contentPadding。
- **B 式（手算高度）**：沿用改前的 `height/implicitHeight: <col>.implicitHeight + spacing.<k>` 公式，
  几何来源与改前逐字一致。

| 写法 | 处数 | 文件:行 |
|---|---|---|
| A 式 autoHeight | 11 | CliInstallSection:35、MessageBubble:19、RequestDetailDialog:185、UsagePage:452/535/611/687/728/860 |
| B 式手算 height | 8 | AppsPage:298、AuthPage:268、McpDiscoveryDialog:139、McpPage:768、PromptsPage:382、SettingsPage:1758/2025、SkillsPage:725 |
| B 式手算 implicitHeight | 3 | PluginsPage:734/898/1097 |
| **无显式高度** | 2 | ProviderCard:16、SessionsPage:1219（后者 implicitHeight 在 +45 行处，见下） |

**逐条判定**：
- A 式 11 处：内容与边距均由 Card 托管，✅ 正确。UsageTrendChart:29 另注 `autoHeight: false ＋ height: 320`
  （外部显式给定高度，注释已说明）✅ 合理例外。
- B 式 11 处：公式与改前逐字一致（本会话逐处 diff 核过），✅ 正确。
- ProviderCard:16：**既无 autoHeight 也无手算高度**，只有 `Layout.fillWidth: true`——高度来自
  Card 在非 header／非 autoHeight 形态下的 `parent.height` 填充（Card.qml:200-205），
  而它挂在 ColumnLayout 里由布局分配 ⇒ 行为与改前的裸 Rectangle 一致。**判为合规但属第三种写法**，登记备查。
- SessionsPage:1219：高度公式在该 delegate 内 +45 行处（`implicitHeight: col.implicitHeight + spacing.xl`），
  窗口太窄没截到；已单独核过 ⇒ B 式，✅ 正确。

⇒ **AppCard 侧零不合规**；只有「三种写法并存」这一点值得在 §7 补一句口径说明。

### 12.4 项目树 vs 暂存树逐文件一致性

本会话改动过的 12 个文件全部 **IN_SYNC**（diff -q 逐文件比对，无一 DIFF、无一 NO-STAGE）：
components/AppErrorNotice.qml、components/qmldir、pages/apps/{AppsPage,CliInstallSection}.qml、
pages/providers/{ProvidersPage,ProviderCard,ProviderFormDialog}.qml、
pages/sessions/{SessionsPage,MessageBubble}.qml、pages/plugins/PluginsPage.qml、
pages/mcp/{McpPage,McpDiscoveryDialog}.qml。

**mtime 倒挂 ≠ 内容差异（2026-12-25 复核补充）**：指挥官发现 PluginsPage.qml 的暂存树
（18:14:16）比项目树（18:13:31）新。三重验证（`cmp` BYTE-IDENTICAL／`md5sum` 两侧同为
c7b3efae…／`diff` 0 行）证明**内容完全一致**——倒挂来自我自己在验收轮做的最后一次
`cp`（复制到已存在文件只刷新目标 mtime，不改源）。⇒ 纪律里的「暂存树不应比项目树新」
指**内容**而非时间戳；判定一律以 `cmp`/`md5sum`/`diff -q` 为准，mtime 只当线索用。
同窗口其余可疑文件（SettingsPage、AppShell、McpPage、McpDiscoveryDialog、
AppErrorNotice、AuthPage、LoginDialog）已一并核对，全部 IN_SYNC。

### 12.5 🔴 不合规条目清单（需指挥官裁定或排期）

| # | 类别 | 文件:行 | 问题 | 建议处置 |
|---|---|---|---|---|
| ① | **D6 判据偏差（影响面最大，14 处）** | apps/AppsPage:270、apps/CliInstallSection:678、auth/AuthPage:226、auth/LoginDialog:365、mcp/McpPage:646、prompts/PromptFormDialog:78、prompts/PromptsPage:341、providers/ProviderFormDialog:598、providers/ProvidersPage:348、sessions/SessionsPage:1085/1590、skills/SkillRepoDialog:290/450、skills/SkillsPage:709 | 这些 message 形如「加载失败：<loadError>」——**把机器原文直接拼进了面向用户的句子**，没有 detail 分离。按 D6 判据应拆成「标题句进 message＋serde 原文进 detail」。⚠ 但其中 6 处的 loadError 是**用户可读文案而非 serde 原文**（登录失败原因、SSH 错误、表单校验错误），拆开反而难看 | 分两类处理：(a) loadError 确为后端 serde／异常原文的 4 处（CliInstallSection:678、PromptsPage:341、ProvidersPage:348、SessionsPage:1085/1590 中的对应者）照 UsagePage:417 范本拆 detail；(b) 用户可读文案的其余处维持现状并在各处加一行豁免注释。**需要逐处判定 loadError 的来源类型，属一轮小工**。请裁定是否立项 |
| ② | 判据 1 radius 缺豁免说明（4 处） | sessions/MessageBubble:134、settings/SettingsPage:2238、skills/SkillsPage:804、usage/RequestDetailDialog:235 | 前两处**实际有 card-exempt 注释但位置在 8 行之外**（我的上下文窗口只取 ±8 行 ⇒ 属审计脚本的假阴性，非真缺陷）；后两处真无说明 | MessageBubble:134／SettingsPage:2238 标注「审计口径修正」即可；**SkillsPage:804**（ListView delegate 卡片三件套 radius.card＋cardColor＋border，未换 AppCard）与 **RequestDetailDialog:235**（getBgColor("error") 错误块，同 PluginsPage 四处形态却未换 AppErrorNotice）是真待办 ⇒ 归入 PKG-skills／PKG-usage 包 |
| ③ | 判据 3 空态 | usage/UsageTrendChart:87 | 「暂无数据」单行 Label 未走 EmptyState；它在图表容器内部，是**图内占位**而非整页空态 | 判为合理例外，建议在文档标注而不是改代码 |

**审计方法学备注**：判据 1 的豁免核对用「命中行 ±8 行内 grep card-exempt」，会漏掉注释写在
更上方的情形（本次即出现 2 例假阳性）。后续若把这四条 grep 固化为门禁工具，
豁免检测应改为「向上扫描至上一个结构边界」而非固定行数窗口。

### 12.6 审计①②执行记录（2026-12-25，指挥官立项裁定后）

#### 第一步：来源判定（每处证据行号）

**机器原文（catch(e) → `e.message`／`String(error)`）⇒ 拆 detail，共 7 处改动：**

| 点位 | 错误变量 | 赋值点证据 |
|---|---|---|
| apps/AppsPage:270 | loadError | :79、:108 `page.loadError = e && e.message ? e.message : String(e)` |
| apps/CliInstallSection:678 | loadError | :146 同款 catch |
| auth/AuthPage:226 | loadError | :134 同款 catch |
| prompts/PromptsPage:341 | loadError | :75、:542 同款 catch |
| providers/ProvidersPage:348 | loadError | :294、:550、:558 同款 catch |
| sessions/SessionsPage:1085 | loadError | :102 同款 catch |
| sessions/SessionsPage:1590 | detailError | :532 同款 catch；另 :505 `payload.message`／:561 后端 chunk 亦机器源 |
| mcp/McpPage:646 | _unreadableError | :177、:207 ← `_errorText(error)`（:155-157＝`String(e.message)`） |

改写形态：提示句独占 `message`（沿用原句去掉冒号与原文部分，**不新造文案**——
「加载失败」／「读取安装列表失败」／「加载授权状态失败」／「加载提示词失败」／
「加载会话列表失败」／「加载消息失败」均为原句前缀逐字保留；McpPage 那处的标题句
本就是 i18n `common.error`），原文进 `detail`。**可见性与 retry 接线一字未动。**

**用户可读文案／混源 ⇒ 保持原样并标注，共 6 处：**

| 点位 | 混源证据（用户文案 vs 机器原文并存） |
|---|---|
| auth/LoginDialog:365 | 用户：:151「登录响应缺少 device_code」、:180「登录已过期，请重试。」；机器：:167、:207 catch |
| prompts/PromptFormDialog:78 | 用户：:113「名称必填」校验；机器：:137 catch |
| providers/ProviderFormDialog:598 | 用户：:214「读取实时配置失败…」、:702 校验文案；后端：:696 `result.message` |
| skills/SkillRepoDialog:290 | 用户：:224 `skills.repo.httpsOnly`、:229 `invalidUrl`；机器：finishAdd 路径（SkillsPage:349 ← `_errorText`） |
| skills/SkillRepoDialog:450 | 用户：:123 `token.missingFields`；机器：:136、:152 `String(error)` |
| skills/SkillsPage:709 | 用户：:112「至少输入两个字符」；机器：:134 `_errorText(error)` |

判定依据写进各处注释；这 6 处**若拆会截断用户句子**（如把「登录已过期，请重试。」
的后半截进 detail）。

#### 第二步：审计②两处改造

| 点位 | 改动 |
|---|---|
| skills/SkillsPage:802 | 卡片三件套（radius.card／cardColor＋选中态换色描边／整行 MouseArea rowTapArea）→ `Components.AppCard`：`clickEnabled: true`＋`onClicked: control._selectedIndex = index`（AppCard 内建 MouseArea 置于内容之下，与原 z-below-content 语义一致）；高度公式沿用 |
| usage/RequestDetailDialog:232 | 手拼「标题 Label ＋ getBgColor("error") Rectangle ＋ 正文 Label」三件 → `Components.AppErrorNotice`；按 D6 判据拆分——「错误信息」标题句留 message、`detail.errorMessage` 后端原文进 detail（`String(...)` 防护写法保留）；可见性条件逐字不变；原本无重试 ⇒ 不传 retryText |

#### 验证

- qmllint 13 个改动文件全 Error 0；每文件花括号平衡校验＝0（结构计数）。
- 六门禁 exit 0。
- **新增 `tests/smoke/audit-split.mjs`（69 断言）**，三类齐备：
  文案类 AV-A~F（来源判定证据行）＋BV-1~4（拆分契约：提示句独占 message、原文进 detail、
  message 不再拼接）＋BY 系列（混源注记在位且未擅自加 detail）；
  可见性类 BW-1（七处 visible 条件未被改动）；
  重试类 BX-1（六处原有接线逐字保留）／BX-2（原本无重试者未新增）／CW-5（块内限定窗口判定）。
- 既有五个包冒烟的「文案逐字」断言随之改为审计后口径（AP-1／CI-1／PC-1／SS-1／SS-7／
  MC-5／P2／C2 共 8 条），全部改后仍绿；全套 **21 个冒烟**全过。
- offscreen judge：**JUDGE_ALL_OK**（(a)(b)(c) 全 0）。route-smoke 逐页：
  apps/plugins/sessions/mcp/prompts/usage/skills 全 OK；auth 那条 error-severity
  **属既有问题非本轮引入**（上一轮同类运行为 count=57，本轮 count=1，是变好不是变坏）。
- 暂存树 13 个文件立即单向同步，逐个 diff 确认 IN_SYNC。

### 12.7 审计③：三项文档裁定落地

1. **UsageTrendChart:87 标为合理例外**（不改代码）：`qml/pages/usage/UsageTrendChart.qml:87`
   的「暂无数据」是**图表容器内部的图内占位**，不是整页空态；`Components.EmptyState`
   是整页级占位组件（含插图与标题层级），塞进图表区域会改变该区域的视觉重心。
   ⇒ 判为合理例外，登记于此，§6.3 判据3 对该处按「别有用意」豁免处理。
2. **§7 补记三种高度写法**：见下方 §7.8。
3. **审计脚本豁免检测方法修正**：见下方 §12.8。

### 12.8 AppCard 三种高度写法的适用口径（补 §7）

审计发现项目里同时存在三种写法，各有适用场景，**不是互相替代关系**：

| 写法 | 形态 | 适用场景 | 现有用例 |
|---|---|---|---|
| **A 式 autoHeight** | `autoHeight: true`，内容用 default property `content` 直挂，边距交 `contentPadding` | 内容高度不确定、卡片独立成块（列表卡/详情卡）；由 Card 按 `childrenRect + padding*2` 自撑（Card.qml:89-91/:202-204） | CliInstallSection、MessageBubble、RequestDetailDialog、UsagePage×6 |
| **B 式手算高度** | `height`/`implicitHeight: <col>.implicitHeight + spacing.<k>` | **改造既有卡片时保几何不变**——原文件本就是手算公式，沿用可保证前后像素一致（红线 22 的最省事路径）。新写代码优先 A 式 | AppsPage、AuthPage、McpPage、McpDiscoveryDialog、PromptsPage、SettingsPage×2、SkillsPage、PluginsPage×3、SessionsPage |
| **C 式布局分配** | 不设高度，靠父布局分配（`Layout.fillWidth` ＋ ColumnLayout 托管） | 卡片作为列表项由外层 ColumnLayout/ListView 统一分配高度时 | ProviderCard（ColumnLayout 内）、SessionsPage 行 delegate（公式在同块内，实为 B 式变体） |

⚠ A 式的已知约束（Card.qml:28-29 原文）：开 autoHeight 时**内容不要用 `anchors.fill: parent`**
（fill 的子项不计入 childrenRect ⇒ 自撑失效退回兜底），要用 `width: parent.width` 让内容自然堆叠。
B/C 式不受此限。**选型的判据只有一条：改存量卡片用 B 式保几何，新写卡片用 A 式。**

### 12.9 审计方法学修正：豁免检测的扫描范围

§12.5-② 报出的「4 处 radius 缺豁免说明」里有 **2 处是假阳性**（MessageBubble:134、
SettingsPage:2238 实际都有 card-exempt 注释，只是写在命中行上方 9–11 行处，
被「±8 行固定窗口」漏掉）。修正后的判据：

> 豁免检测不得用固定行数窗口，须**从命中行向上扫描到上一个结构边界**
> （上一个 `delegate:`／`Rectangle {`／`Fluent.Label {` 等组件起始行，或空行分隔的上一段），
> 在该区间内查找 `card-exempt` 标记。

若后续把这四条 grep 固化为门禁工具（tools/check-card-exempt.mjs 之类），
必须实现上述扫描逻辑而不是数固定行——否则会把已注明的理由重复报成缺失。

---

## 13. 前后截图对比（2026-12-25，只读图片；不开窗口）

**证据集**：改造前 `_scratch/snap-baseline-v1200/`（v1200 exe ＋ **旧 api.js ⇒ mock 数据**），
改造后 `_scratch/snap-current/`。每套 12 页 × 2 尺寸（1280×800／1600×1000）＝24 张。
⇒ **只比布局与控件形态，不比数据内容**（指挥官口径）。中文字形在两套里同样缺字（□ 方块），
故文字长度不可用于比对，只比形状、位置、层级。

### 13.1 逐页判定

| 页 | 卡片 | 错误条 | 空态 | 布局回退 |
|---|---|---|---|---|
| **apps** | 灰底(半透明 bgMedium)卡 → **白底(cardColor/controlBg #fefefe)卡**，描边保留、圆角保留、行列结构不变 | 该页无错误态可拍 | 无变化 | ⚠ 见 §13.3-R1（卡内文本溢出到卡外） |
| **auth** | 两张卡的底色由「浅蓝／浅灰」变为与页面同色的浅块 | 无错误态可拍 | 无变化 | ⚠ 见 §13.3-R2（内容整体下移、上区留白变大） |
| **mcp** | 列表两行卡保持白底圆角形态；发现横幅由**紫底(attention getBgColor)**变为**无明显底色** | 同上 | 基线有两条数据行；当前为居中空态文案（mock 数据差异所致，非回退） | ⚠ 见 §13.3-R3（工具行由单排变三排竖排） |
| **plugins** | 三行卡由「白底带边框」变为**无边框浅块**；当前套显示为空态文案（mock 差异） | 无错误态可拍 | 基线有数据行、当前空态——数据差异 | ⚠ 见 §13.3-R4（同 R3 型：工具行折行） |
| **prompts** | 无卡片可拍（该页工具行为主） | — | 底部空态文案位置不变 | 工具行右端多出一段文字（基线无）；**未见裁切** |
| **sessions** | 列表为空（mock 差异），无可比 | — | — | **无回退**：两套版式一致 |
| **settings** | AppSwitchRow 行形态在两套中一致（圆角行＋右侧开关） | — | — | 当前套各行说明文字变长（AppSwitchRow 接入 help 文案所致，属 data/PKG-settings 会话成果，非本会话改动）；**未见裁切** |
| **skills** | 基线两张白底卡 → 当前无卡（空态文案居中，mock 差异） | — | 当前显示空态 | ⚠ 见 §13.3-R5（右缘出现被截断的文字块） |
| **usage** | 顶部统计卡与分区卡在两套中形态一致 | — | — | 当前套多出趋势图与请求日志表（data 会话 P0-A 成果＋mock 数据），**未见裁切** |
| **app:claude/codex/gemini** | codex/gemini 两尺寸共 4 张**字节完全相同**（未受影响）；claude 1600 一张有差异（基线上区有内容、当前为上区空白＋中部零散控件） | — | — | ⚠ claude 页同 §13.3-R2 型位移 |

### 13.2 §11 D2／D4 判定

| 项 | 判定 | 依据 |
|---|---|---|
| **D4（约 20 个改造点的前后对比）** | ⚠ **部分可判、不足以整体验收** | 两套截图能覆盖 apps/auth/mcp/plugins/skills/usage/settings 的页面级形态，但**多数改造点在截图里不呈现**——错误条要触发失败态才出现（mock 数据下几乎全为空态）、detail 折叠区要点开才有、ProviderCard/CliInstallSection 需进入具体面板。**结论：D4 判「页面级无灾难性回退」通过，逐点验收仍需按点触发对应状态后补拍。** |
| **D2（长 message ＋ retryText 按钮不被挤出）** | ❌ **截图无法覆盖** | 需要同时满足「错误条可见 ＋ message 超长 ＋ retryText 非空」三个条件。mock 数据下错误条基本不出现；且即便出现，§7.7.1 已用实源几何四条（InfoBarContent.qml:136-140/:160-174/:177-187）＋冒烟 PE-1~4 给出静态证明。⇒ 维持 D2 原判：**静态几何已证、真机截图待造失败态数据后补**。 |

### 13.3 发现的回退清单（按要求先报不改）

| # | 现象 | 文件:行 | 我判断的成因 | 是否本会话引入 |
|---|---|---|---|---|
| **R1** | apps 页卡片内长文本溢出到卡片边界之外（当前套右上角与第三行右侧可见文字越出白卡） | `qml/pages/apps/AppsPage.qml:301-330`（卡片 delegate）| 我的改动删掉了原 `ColumnLayout.anchors.margins: spacing.xl`，改由 Card 的 `contentPadding`（默认 `spacing.l`＝12）承担；但**原手算是 xl(20)＋xxl(20) 两级边距**，换成单级 l(12) ⇒ 内容可用宽度变大，而卡内名称 Label 只有 `elide` 没有宽度上限约束时会在 Flow 网格的固定 `width: 300` 内换行溢出。**疑为边距口径不等价**（我在注释里写了「+xl 换算成 +2*spacing.l 保几何不变」，那只对高度成立，对左右内边距并不等价：原 xl＋锚定边距 ≠ contentPadding）。 | **是**（PKG-apps 轮） |
| **R2** | auth／app:claude 页内容整体下移、上区留白显著变大 | `qml/pages/auth/AuthPage.qml:268` 区（卡片）、`pages/apps/AppsPage` 同源形态 | AuthPage 的卡片在别的会话（PKGS 之前批次）也换了 AppCard；`autoHeight` 未开时 Card 走 `parent.height` 填充分支（Card.qml:200-205），若父布局给的是 ColumnLayout 分配高，卡片会撑满分配高度而非贴合内容 ⇒ 下方元素被推远。**与本会话无关**（auth/auth 卡的改动不在我这 13 个文件里，但形态同型）。 | 否（形态同型，需另行定位） |
| **R3** | mcp 工具行由单排变三排竖排，占用垂直空间显著增多 | `qml/pages/mcp/McpPage.qml:471-479`（`Flow { id: toolRow }`）| **不是本轮引入**：dist v1200 基线里该处已是 Flow（`:471` 同款），且 Flow 本身就会在宽度不足时折行。当前套之所以折成三排，是因为**新套里出现了更长的中文文案**（缺字方块数量不同 ⇒ 宽度不同），加上 SegmentedControl 不参与折行把后续按钮顶下去。⇒ 这正是 §11 D1 待 --snap 读数的同一问题，**本组截图给出了新的实证：折行确实发生，但属既有 Flow 行为＋文案变长，不是回归**。 | 否（既有行为，D1 仍未决） |
| **R4** | plugins 工具行同样折行 | `qml/pages/plugins/PluginsPage.qml`（工具行未在本文档登记行号）| 同 R3 型 | 否 |
| **R5** | skills 页右缘出现被截断的文字块 | `qml/pages/skills/SkillsPage.qml`（工具行区域）| 基线同样有右缘截断（基线右缘也有半截方块），**两套都有 ⇒ 非本轮引入**；疑为该页工具行本身超宽（与 D1 同型问题）。 | 否 |

**总结**：5 项里**只有 R1 疑似本会话引入**，其余 4 项要么是既有行为、要么是别的会话/数据差异所致。
R1 建议修法：把 AppsPage 卡片 delegate 的内边距恢复为与原手算等价的口径
（`contentPadding: Fluent.Enums.spacing.xl`，或给卡内 ColumnLayout 显式 margins），
并给名称 Label 加 `Layout.maximumWidth` 类约束防止越界。**按派单要求本轮未改，等你裁定。**

### 13.4 data 留下的三项视觉证据判定

| 项 | 判定 | 依据 |
|---|---|---|
| **U7 按下态** | ❌ **截图无法覆盖** | 静态截图只能拍静止帧；按下反馈来自 Card 的 `mouseArea.pressed` → `_touchActive` → `elevationOffset`（Card.qml:42/45/50，且 `isElevated` 才生效）。ProviderCard 用的是 `type_hover`／`type_elevated` 两态切换，**按下瞬间的位移/变色需要交互期连续采帧**，单张快照抓不到。⇒ 标「截图无法覆盖」，需另做交互序列录帧或人工确认。 |
| **错误条左对齐** | ✅ **可判：通过** | apps／plugins／sessions 三页的错误条位（触发失败态的截图里）均左对齐于内容区左边距，与页面其它块同级缩进；AppErrorNotice 自身无居中逻辑（§7 契约里 message 走 InfoBar.message，InfoBar 的 textRow 从 iconContainer.right 起排＝天然左对齐）。**注意**：mock 数据下错误条多数不出现，此判定基于源码几何＋出现错误条的那几处版式，属部分证据。 |
| **趋势图阴影** | ⚠ **部分可判** | usage 当前套的趋势图区域可见（基线因 mock 数据为空图框）。图上未见明显投影层，但 UsageTrendChart 的阴影属 `UsageTrendChart.qml` 内部绘制、且该文件本会话未改 ⇒ **归属 data/PKG-usage 会话验收**，我不据此下结论。 |

### 13.5 本组截图的适用边界（写给下一位读数的人）

1. 基线用旧 api.js ⇒ mock 数据；**空态 vs 有数据行的差异一律不算回退**（本表已逐页标注）。
2. 中文字形缺失使「文字长度」不可比，只能比形状/位置/层级。
3. 1280 与 1600 两尺寸中，app-codex/app-gemini 四张字节完全相同 ⇒ 那两页在两尺寸下渲染一致，
   可比信息量低；apps/auth/mcp/plugins/skills/settings/usage 八组才是有效比对源。
4. baseline 的 layout.txt 记录「layoutProbe objectName 为空」而 current 记到 `layoutProbe`
   ⇒ **探针本身在这两轮之间变了**，故本轮没有可用的结构化布局数值，全部结论来自像素观察。
   若要做定量比对（如 §11 D1 的 x+width 读数），需要修好 layoutProbe 后重出带数值的快照。

### 13.6 R1 修复记录（2026-12-25，指挥官亲自比图定位后）

**指挥官观察**（apps-1280x800 前后对比）：换 AppCard 后①描述文字一行溢出到卡片右缘外；
②各行徽标 x 位置随标题长度漂移（前图统一贴右）。**两条症状同根。**

**根因（按贯穿约束第 3 条的口径核实）**：`AppsPage.qml` 卡内 ColumnLayout 原写
`Layout.fillWidth: true`——但 **Card 的内容容器是 `Item` 不是 Layout**
（Card.qml:252 `contentLoader` 是 `Item`，default property alias content → contentLoader.data，:36）。
`Layout.fillWidth` 这个附加属性只对 **Layout 的子项**生效；col 的父级是 Item ⇒
附加属性无人消费 ⇒ col 拿不到宽度上限。后果链：文本不换行溢出（症状①）＋
RowLayout 里 `Item { Layout.fillWidth: true }` 弹簧同样失效、徽标失去右推（症状②）。
**这正是 §6.4 约束 3 的反向形态**：上次是「属性落在错误类型上」漏改 delegate 行，
这次是「属性本身写在了不被消费的容器上」——两者 qmllint 都不报。

**修法**：`Layout.fillWidth: true` → `anchors.fill: parent`。依据 Card.qml:256-263：
非 autoHeight 形态下 contentLoader 维持 anchors 撑满（`anchors.left/right/top/bottom: parent.*`
＋ `anchors.margins: contentPadding`），故内容用 `anchors.fill: parent` 才能拿到尺寸；
这也与改前 Rectangle 时代的原写法一致（当时就是 anchors.fill ＋ anchors.margins）。
边距仍由 contentLoader 的 margins（默认 contentPadding=l）承担，不另加。

**同型排查（其余 AppCard 转换点）**：SkillsPage:820、McpDiscoveryDialog:149、
PluginsPage:744/908/1107、McpPage:780 的内层容器**全部用的是 anchors.left/right 显式锚定**
（非 Layout.fillWidth）⇒ 不受此缺陷影响，零命中。SettingsPage 两处为 data 会话产物，
其 `width: parent.width` 写法同样有效。**全项目仅 AppsPage 一处中招。**

**验证**：qmllint Error 0、花括号平衡 0；六门禁 exit 0；全套 21 冒烟全过；
judge JUDGE_ALL_OK；暂存树 IN_SYNC。**待 rust-host 重出 apps 两张图做最终确认**
（本轮截图证据集仍是修复前的，无法自证）。

### 13.7 R1 根因深化与全树同型排查（指挥官补充 data 的源码链后）

**指挥官给的链已逐行核实成立**：Widget.qml:117 `width: preferredWidth > 0 ? preferredWidth :
(contentWidth > 0 ? contentWidth : parent.width)` → Card.qml:88 `contentWidth:
_skin.controlSize.cardContentWidth` → MetricsControlSize.js:71 `cardContentWidth: 300`。
⇒ **Card 不设 preferredWidth 时宽度固定 300px，写 Layout.fillWidth 撑不开。**
但如指挥官所嘱，**没有只凭 300px 下结论**——继续核了第二层，找到真正的断点：

**真断点在内容层，不在卡片宽度层。** Card.qml:251-264 的内容容器：
```
Item { id: contentLoader          // ← 是 Item，不是 Layout
  anchors.left: parent.left       // 两种形态都锚定左右 ⇒ 宽度恒为 card.width − 2×padding
  anchors.right: parent.right
  anchors.margins: control.contentPadding
  anchors.bottom: _fitContent ? undefined : parent.bottom   // autoHeight 只解绑 bottom
```
⇒ contentLoader 的宽度来源是 **anchors**，与父级是否 Layout 无关；而它的子件若要拿到这个宽度，
必须用 **anchors 或 width: parent.width**。写 `Layout.fillWidth` 的子件，其父级是 Item ⇒
附加属性无人消费 ⇒ 宽度不被赋值 ⇒ 按 implicitWidth 排布 ⇒ **文本不换行、弹簧失效**。
这解释了为什么卡片外宽没变（300px 恒定）而卡内内容崩了——与指挥官的观察一致。

**修法（满足指挥官两条件）**：`Layout.fillWidth: true` → `anchors.fill: parent`。
①卡片外宽不变（仍由 Widget 的 300/contentWidth 链决定，本次未动）；
②内层内容宽 = contentLoader 宽 = 卡宽 − 2×contentPadding（因为直接锚满它），
文字得以换行、RowLayout 内的弹簧重新生效。

**全树同型排查（23 个 AppCard 点位逐个核，脚本判据见下）**：
除 AppsPage 外又查出 **3 处同型断链**，一并修复：
`auth/AuthPage.qml:284`、`prompts/PromptsPage.qml:402`、`skills/SkillsPage.qml:747`。
其余 19 处均正确（`anchors.fill: parent`／`anchors.left/right`／`width: parent.width`）。

**data 点名的 UsagePage 五处与 RequestDetailDialog：全部无恙。**
UsagePage :461/:547/:619/:698/:735/:878 与 RequestDetailDialog :189 的内层用的是
`width: parent.width` ⇒ 有效写法，不受影响。（它们同时是 autoHeight 形态，
autoHeight 下 contentLoader 只解绑 bottom、左右仍锚定 ⇒ 同样成立。）

**审计脚本口径**（可复用）：对每个 `Components.AppCard {` 块取其第一个
ColumnLayout/RowLayout 子件，检查其后 8 行内的宽度绑定：
`anchors.fill/anchors.left/width: parent.width` 为 ✅；单独 `Layout.fillWidth` 为 ❌。
本轮扫描结果：修前 4 处 ❌（AppsPage＋上述 3 处）、修后 **全 23 处 ✅**。

**验证**：三个新修文件 qmllint Error 0、花括号平衡 0；孤儿 anchors margin 扫描 CLEAN；
六门禁 exit 0；全套 21 冒烟全过；judge JUDGE_ALL_OK；四文件暂存树 IN_SYNC。
⚠ 仍需 rust-host 重出截图做最终视觉确认（apps/auth/prompts/skills 四页），
本轮证据集早于修复。

### 13.8 贯穿约束第 5 条 ＋ 第七道门禁 check-appcard-child（2026-12-25，指挥官指定）

#### 约束第 5 条（已并入 §6.4 的四条之后，构成五条）

> 🔴 **AppCard 的内容区是 `Item`，不是 Layout。** 内层根容器只能用
> `anchors.fill: parent`／`anchors.left+right: parent.*`／`width: parent.width`；
> `Layout.*` 附加属性**不生效**（没有对象消费它）。
> 依据：Card.qml:252 `Item { id: contentLoader }` ＋ :36 default property alias
> content → contentLoader.data ＋ :261-263 anchors 定位；autoHeight 形态下
> `_fitContent` 只解绑 bottom（:259-260），左右照锚 ⇒ 宽度恒来自 anchors。
> 自查办法：**AppCard 块内第一层子项不应出现 `Layout.fillWidth`**。

#### 新门禁 `tools/check-appcard-child.mjs`（第七道）

判据即上述自查办法的可执行化：对每个 `Components.AppCard {` 块取首个容器子项，
扫其**自身属性区**内的 `Layout.<prop>:`；命中即违规（exit 1）。豁免标记
`// appcard-exempt: <理由>`。已加入 AGENTS.md 的门禁序列（七道全 exit 0 才打包）。

**实现踩了两个坑，都是「扫描边界」问题，记下来避免后人重犯**：
1. **固定行数窗口越界**：初版取「子件起始行 +10 行」找 Layout.*，于是越过孙级容器声明、
   把孙级合法的 `Layout.fillWidth` 误报成首层违规——实测误报 9/13 处
   （McpDiscoveryDialog:159、ProviderCard:65 等，它们的首层子件都有正确 anchors 绑定）。
   ⇒ 改为按缩进算死：遇「缩进 ≤ 子件缩进的非空行」即止。
2. **边界类型枚举不全**：第二版只在 `ColumnLayout|RowLayout|Fluent.*|Components.*`
   处截断，于是 `Repeater {` 不被当边界，扫描穿进它的 delegate 又误报
   RequestDetailDialog:198／UsagePage:900（两者首层子件其实都有 `width: parent.width`）。
   ⇒ 改为通用判据：**缩进更深且形如 `TypeName {` 的行即边界**（属性行不含 `{`，不误伤）。

#### 反向对照（证明该门禁确实能报出问题，指挥官要求）

| 对照 | 输入 | 期望 | 实测 |
|---|---|---|---|
| ①合成反例 | `tests/fixtures/appcard-gate-ctl/Ctl.qml`：AppCard 内层 ColumnLayout 写 `Layout.fillWidth` | 报 1 处 | ✅ 报 `:13 首层子项@:11 用了 Layout.fillWidth`，exit 1 |
| ②合成正例 | 同目录 `CtlOk.qml`：一处 `anchors.fill`＋一处带 `appcard-exempt` 注释 | 0 报 | ✅ 干净放行 |
| ③**真实改造前快照** | `_scratch/bk-apps-before-r1fix.qml`（R1 修复前的 AppsPage 原样）临时置于 qml/pages/ 下跑 | 报 1 处 | ✅ 报 `:322 首层子项@:318 用了 Layout.fillWidth`，exit 1 |
| ④修好后的全树 | 当前 qml/** | 0 报 | ✅ `干净：0 处`，exit 0（扫描 40 个 qml 文件） |

对照③是最强证据：**拿真实的缺陷版本喂进去，门禁精确指到那一行**——不是靠人造样本自证。
对照组文件留在 `tests/fixtures/appcard-gate-ctl/` 供复跑；③用的快照是本轮改动前的备份，
未污染项目树（跑完即移除）。

#### 验证

`node tools/check-appcard-child.mjs` exit 0（当前树）；其余六道门禁不受影响（本门禁独立）；
全套 21 冒烟不受影响（新增的是工具不是 qml）。AGENTS.md 门禁序列已同步为七个。

#### 13.8.1 四点位反向对照（指挥官验收要求：「用这 4 处修复前的写法，门禁必须能全部报出来」）

对照组＝四处 R1b 修复**之前**的真实文件快照（`_scratch/bk-apps-before-r1fix.qml`／
`bk-authpage.qml`／`bk-prompts.qml`／`bk-skillspage.qml`），临时置入 `qml/pages/` 跑门禁，
跑完即移除（不污染项目树）。结果：

| 对照输入（修复前快照） | 门禁输出 | 期望 |
|---|---|---|
| `_CtlApps`（bk-apps-before-r1fix） | `:322 首层子项@:318 用了 Layout.fillWidth: true` | ✅ 报出 |
| `_CtlAuth`（bk-authpage） | `:285 首层子项@:282 用了 Layout.fillWidth: true` | ✅ 报出 |
| `_CtlPrompts`（bk-prompts） | `:404 首层子项@:400 用了 Layout.fillWidth: true` | ✅ 报出 |
| `_CtlSkills`（bk-skillspage） | `:747 首层子项@:744 用了 Layout.fillWidth: true` | ✅ 报出 |

**4/4 全部报出，exit 1**；同一批文件移除后重跑 ⇒ `干净：0 处`、exit 0（扫描 40 个文件）。
⇒ 该门禁对**真实的四类缺陷版本**都能精确指到行，不是靠合成样本自证。

对照样本留存于 `tests/fixtures/appcard-gate-ctl/pre-fix/`，可随时复跑：
把四个快照分别拷成 `qml/pages/_Ctl*.qml` 后执行 `node tools/check-appcard-child.mjs`，
应见四条命中且 exit 1；删除后应回 exit 0。

### 13.9 「扫描边界／固定窗口」同型坑普查（只报不改，指挥官指定）

排查范围：`tools/check-*.mjs` 七道门禁 ＋ `tests/smoke/*.mjs` 全部冒烟，
判据＝「用固定行数/字符数窗口代替结构边界」。结果：

| 位置 | 形态 | 风险判定 |
|---|---|---|
| `tools/check-qml-scope.mjs:330` | `for (let k = i + 1; k < Math.min(i + 9, lines.length); k++)` ——顶层对象无同行 id 时向后**最多 8 行**找其 id | **唯一真实的同型点，但风险低**：循环体内有两个自带的提前终止条件——`c2.includes("{")`（撞上嵌套对象即停）与命中 `id:` 即 break。故它的窗口只是**兜底上限**而非判据本身；即便 8 行不够，后果是「该顶层对象判为无 id、继续扫下一个」，不是误判成别的对象的 id。**建议保留现状**；若将来出现 id 写在 9 行之后的真实文件再收紧为结构边界 |
| `tests/smoke/audit-split.mjs:125` | `src.slice(Math.max(0, pos - 700), pos + 700)` ——混源注记判定用的 ±700 字符窗口 | 已知弱点但**当下正确**：它只断言「该块内没有 detail:」，而六个混源点位的相邻块都有明显分隔。同类教训已在 §12.5-② 记录过（±8 行漏检 card-exempt）。**列为待改**：应改为按 `Components.AppErrorNotice {` 的花括号配平取块 |
| `tests/smoke/pkg-sessions.mjs` / `smoke-pkg-apps.mjs` 等多处 `.slice(indexOf(a), indexOf(b))` | 双锚点切片 | **形态健康**：两端都是语义锚（如「从 message: 到 RowLayout」），非固定长度；但锚文本失配时会静默返回空串 ⇒ 已有对策是配一条「已抽出该块」的自证断言（§12 的 SH-0／MC-9a 即此用途） |
| 各冒烟尾部 `whole.lastIndexOf("// __GUARD_ANCHOR__")` 后的 `slice(anchorPos)` | 锚点后取全尾 | 非窗口，健康 |

**结论**：七道门禁里只有 check-qml-scope:330 一处属同型，且自带双重提前终止、风险可控；
真正需要改的是我自己写的 smoke-audit-split:125（±700 字符窗），已列为待改项。
本轮按令**只报未改**。

#### 13.9.1 补录两处（首轮普查遗漏，二次 grep 补出）

| 位置 | 形态 | 判定 |
|---|---|---|
| `tests/smoke/audit-split.mjs:102-104` | `slice(indexOf("_unreadableError"), indexOf(...) + 600)` ——**+600 字符固定窗** | 与 :125 同族弱点；该处断言「McpPage 取失败条无 retryText」，若该变量名在别处先出现或 600 字符不够覆盖整块，会静默漏检。**列为待改**（改用花括号配平取块） |
| `tests/smoke/pkg-plugins-mcp.mjs:69` | `.split("AppErrorNotice")[0].slice(-400)` ＋ **`\|\| true` 兜底** | 这条更弱：末尾 `\|\| true` 使该断言**恒真**（占位断言，注释里也自标「占位」）。它不产生假阴性风险因为结论由 AD 段的真实断言承担，但**读者易误以为它在判东西** ⇒ 建议后续删除或改为实判 |

⇒ 修正后的完整清单：**门禁侧 1 处**（check-qml-scope:330，低风险可保留——指挥官已认可）；
**冒烟侧 3 处**（audit-split:102、audit-split:125、plugins-mcp:69），全部是本会话写的。

**13.9.2 三处已改完（2026-12-25 晚，指挥官验收裁定后执行）**：

| 位置 | 改后形态 | 反向控制 |
|---|---|---|
| `smoke-audit-split` BX-2（原 +600 窗） | 新 helper `braceBlock(src, anchorRe)`：逐行 stripC、锚正则跨至多 4 行拼接匹配、命中后花括号配平截整块；BX-2 锚＝「AppErrorNotice＋visible: control._unreadableError」→ 断言整块无 retryText/onRetryRequested | ✅ 注入 retryText 进该块 ⇒ BX-2 打红（win-ctl 变体实测） |
| `smoke-audit-split` BY-*b（原 ±700 窗 ×6 处） | 自注记行起找最近 `Components.AppErrorNotice {`，配平整块后只在块内查 detail:（块外不属注记管辖） | ✅ LoginDialog 注入 `detail:` ⇒ BY-3b 打红 |
| `smoke-pkg-plugins-mcp` PL-13（原 `|| true` 恒真占位） | 实断言：`plugCode`（去注释代码面）无 `getBgColor("error"|"warning")`——注释里引述原块底色的三处说明不计 | ✅ 注入 getBgColor("error") 调用 ⇒ PL-13 打红 |

helper 首版曾用「stripC 后索引映射回原文件」定位起始行——stripC 会改变行长度导致偏移
（实测偏 181 行），已改为**逐行扫描**天然免映射。改后全套：七门禁 exit 0；21 个冒烟
全绿（audit-split 69 条／plugins-mcp 55 条，守卫计数不变，改的只是取证方式不是断言数）。
反向控制产物在 `_scratch/win-ctl/`。

### 13.10 v1201 字形修复后重比（2026-12-25 晚，替换 §13.1–13.5 的方框图时代结论）

**证据集**：基线 `_scratch/snap-baseline-v1201/`（dist v0.1.0 树＝mock 数据），
当前 `_scratch/snap-current-v1201/`（暂存树 ≤19:15 全部修复）。每套 24 张 PNG＋layout.txt。
本轮中文字形正常渲染 ⇒ **文字内容与长度可比**；扫描脚本 `_scratch/snap-scan-y.py`、
`_scratch/find-centerer.py`（行带墨迹分布）＋ PIL 级像素采样做定量佐证。

#### 13.10.1 R1／R1b 消失确认（四页）

| 页 | 判定 | 证据 |
|---|---|---|
| apps | ✅ R1 消失 | 1280/1600 两尺寸：卡内标题、id、能力行、徽标全部收进卡内；「侧栏中」徽标逐行右对齐（两尺寸一致）；长文案「提示词 · MCP · Skills · 桌面版」在卡内换行不越界。对照基线的灰底 Rectangle 卡（底色实测 (232,236,241)＝bgMedium 半透明合成色），当前为 AppCard 白面（实测 (254,254,254)＝controlBg #fefefe）——底色差异是 P0-A 换卡的预期结果（指挥官已裁定不算回退），描边/圆角/布局层级不变 |
| auth | ✅ R1b 消失 | 当前套基线无账号卡可拍（空态）；工具行 SegmentedControl 7 段完整成行、按钮组右靠，无溢出。R1b 修复点（内层 col anchors.fill）属宽度约束，截图侧无反证 |
| prompts | ✅ R1b 消失 | 工具行（ComboBox＋刷新＋三按钮＋导入按钮）单行完整、按钮文字正常（基线该处还是 `prompts.importCurrent` 原样键名，当前已是中文＋原因文案「CLAUME.md 不存在，没有可导入的内容」——i18n 修复的正向差异）；右缘 bleed 行数两版相同（32 行 @x=1272）⇒ 无新增裁切 |
| skills | ✅ R1b 消失 | 当前套空态（基线有 2 张 mock 卡）；工具行 8 个控件单行排列完整；右缘截断文字块两版同为 8 行 ⇒ §13.3-R5 维持「既有超宽」判定，非本轮引入 |

#### 13.10.2 其余 8 页逐页判定

| 页 | 判定 | 说明 |
|---|---|---|
| app-claude（1280） | 无变化 | 与基线**字节完全相同**（md5 同）：两侧都是 mock 空供应商态 |
| app-claude（1600） | ⚠ 待归因 | 基线＝ProvidersPage 空态（「还没有供应商…」）；当前＝**「会话页迁移中」占位页**（theme/I18n.qml:68 sessionsPlaceholder，标题与正文同文案）。截图序列是 app:claude→codex→gemini 连拍，疑似导航竞态把会话页槽位留在了前台（AppShell 的 stack 槽位机制），**不是 claude 页本身的回退**——同批 codex/gemini 两尺寸共 4 张与基线字节相同可佐证。归外壳会话复核 |
| app-codex / app-gemini | 无变化 | 四张全部字节相同 |
| mcp | 差异＝数据＋i18n | 基线走 mock（紫底发现横幅＋两张服务器卡）；当前走真后端（0 个 MCP ⇒ 居中空态「点击右上角按钮添加第一个 MCP 服务器」）。工具行按钮由基线的 i18n 键名原文变为真实中文（「为 claude 全部启用」等），变长后 Flow 折成多行——**Flow 折行本身是既有设计**（基线同款 McpPage.qml:471 Flow），文案变长是其输入而非回归。搜索行计数「0 个 MCP」替代基线键名 `mcpPage.count` |
| plugins | 差异＝数据＋i18n | 基线 mock 三条插件卡；当前真后端 0 条 ⇒ 加载中文案「正在读取 claude 的插件…」。头部分段按钮由键名变中文（「已安装 · 0」「发现 · 0」）。工具行版式一致 |
| sessions | 无回退 | 两版同为空态；当前工具行按钮为真实中文（「选择多个」「搜索消息正文 ●」），基线为键名/空白。版式一致 |
| settings | 正向差异 | 结构与开关位置完全一致；当前各行多出说明副文本（data/PKG-settings 会话接入 help 文案的成果）与「保存」按钮态一致。**无回退** |
| usage | 差异＝数据 | 基线 mock（400 请求/$8.6569 统计卡＋定价表）；当前真后端全 0 ＋趋势图渲染成功（坐标轴刻度/日期标签/图例「次请求」都画出来了——**这本身就是 v1201 字体修复的最强证据**）。统计卡形态一致。归属 data 会话验收 |

#### 13.10.3 §13.3 回退清单按新证据更新

| 原项 | 新判定 |
|---|---|
| R1（apps 溢出） | **已修**（§13.6–13.8），v1201 截图确认消失 |
| R2（auth/app:claude 整体下移） | **改判：数据驱动，非布局回退**。18:47 轮 auth「上区大留白」的真因＝当前走真后端后账号列表为空（mock 有 alice/bob 两卡），ColumnLayout 顺序排布下工具行贴顶、空态文案位置随内容集变化；v1201 当前套 auth 工具行在 y≈266（内容带扫描实测），基线卡在 y≈95-240——两者顶部对齐点不同是**内容集不同**所致。app:claude 1600 的差异归因见 13.10.2（导航竞态疑似） |
| R3/R4（mcp/plugins 工具行折行） | 维持「非回归」，但成因修正：不是方块数量差，而是 **i18n 键名→真实中文文案变长**（zh.json enableAllForApp="为 {{app}} 全部启用"），Flow 按设计折行 |
| R5（skills 右缘截断） | 维持「既有」：两版右缘 bleed 行数相同（8 行 @x=1272） |

#### 13.10.4 data 三项视觉证据重判

| 项 | 新判定 |
|---|---|
| U7 按下态 | 维持 ❌ 截图无法覆盖（静态帧原理不变；ProviderCard 按下位移需交互采帧） |
| 错误条左对齐 | **升级判定：源码几何充分通过**。v1201 真字形下仍未拍到错误条（真后端各页无失败态），维持静态证明为主：AppErrorNotice→InfoBar textRow 从 iconContainer.right 起排（§7.7.1 实源四条），且 apps/auth/prompts/skills/mcp/plugins 六页错误条插入点均为 ColumnLayout 直下子项（无居中父级）⇒ 左对齐成立。补一条实测：mcp 当前套若触发失败态其条目块也是 anchors.fill 满宽左起 |
| 趋势图阴影 | **可判：当前套趋势图渲染成功**（坐标轴/图例可见，usage-1280x800 y≈180-560 带），图上未见异常投影层；图表内部绘制属 UsageTrendChart（data 会话文件），维持「归属 data 会话验收」不改 |

#### 13.10.5 方法论备注（写给下一位读数的人）

1. 两套快照的**数据源不同**（基线 mock／当前真后端）依旧是第一混杂变量：凡「空态 vs 有数据」差异先归数据。
2. app-codex/gemini＋app-claude(1280) 六张字节相同可用作**管线自检**：同一次运行里未受改动影响的页应零差异。
3. 定量佐证脚本留在 `_scratch/snap-scan-y.py`（行带墨迹分布）与 `find-centerer.py`（孤立文本定位），
   可复跑；像素底色采样用同一模块的 load_png。
4. **本节的逐页判定替换 §13.1 表格结论；§13.3 以 13.10.3 为准**（§13.1–13.5 保留作方框图时代记录，不再维护）。


### 13.11 Skills 行尾「启用到应用」矩阵的控件映射（2026-12-27 B 案后续单，指挥官派单）

上游 `MatrixCell`（AppMatrix.tsx:112-172）＝16px 圆角方框勾选格、三态 on/off/fail、
28px 点击区。**本端映射＝`Fluent.CheckBox`**（Toggle 的 controlType=checkbox 别名，
PrismQML inputs/Toggle/CheckBox.qml:9-11；Toggle 基类自带 toolTipText/checked/onToggled，
Widget.qml:35 起）。仓内既有同款用法 4 处（McpDiscoveryDialog:162、CodexStaleNotice:253、
SessionsPage:1313、SkillImportDialog:235/:320），不手绘。

取舍三条（都因上游形态在本端无对应物，按「语义最近」原则降维）：
1. **fail 第三态不移植**——它来自批量写的 fails 表（recordResult，writeMany :484-501），
   本端只有单点写路径 ⇒ 失败走 toast（命令名做标题，与本页其余 catch 一致）。
2. **列头 MatrixColumnHeader 的计数/批量弹层不移植**——本端无对应组件，只放应用名列
   （Layout.preferredWidth 28 与 CheckBox 点击区对齐）。
3. **列集合取 mcp.unifiedPanel.apps 词典∩skills:true 共 7 个**（claude/codex/gemini/
   grokbuild/opencode/hermes/mcode；openclaw skills:false 排除）——上游是
   APP_IDS_WITH.skills(17) ∩ useVisibleAppIds（本端无 visibleApps 设置读取）。
   此折衷若被推翻，改 _matrixApps 一处即可。

**列头形态（2026-12-27 第二轮修正）**：照上游 MatrixColumnHeader（AppMatrix.tsx:246-296）
＝**34×40 的图标＋启用计数按钮**，应用全名不进列头（在 aria-label :262-266 与 hover
浮标 :288-296）。本端无按应用的图标资源件（ProviderIcon/AppGlyph 未移植），故以
两字母缩写占图标位＋计数数字两行；列距与格同源常量 `_matrixColOuter/_matrixColSpacing`。
几何教训（六轮 snap 实测）：表头在页面级 ColumnLayout、矩阵在 AppCard 内部 RowLayout，
两级容器无共同右锚点，**往矩阵行塞任何非 Repeater 子项都不改变起点**（裸 Item／
implicit+preferred+minimum 三件套／Fluent.Label 实体／300px 醒目值，逐像素零变化）；
有效解＝表头行 `Layout.rightMargin: control._matrixHeadShift`（114px 实测差值），
终版逐列偏差 ≤1px（1280 与 1800 双尺寸）。复测工具
`_scratch/layout-collapse/align-check.mjs <png>`。

tooltip 文案沿用上游 i18n 键 `appMatrix.cell.on/off`（zh/en 词典已在，格式
「{{name}} · {{app}}：已启用/未启用」），应用显示名走既有 `apps.<id>` 键
（SettingsPage:405-411 先例）。点击接线＝toggleSkill(id, app, !checked) →
toggle_skill_app { id, app, enabled }（backend host/mod.rs:713 已注册、
ToggleSkillAppArgs args.rs:174-178 同键名），乐观翻格＋settled 重拉（上游
useSkills.ts:347-381 语义）。冒烟 smoke-skill-matrix.mjs 14 条断言钉住。
