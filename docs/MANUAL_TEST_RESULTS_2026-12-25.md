# 人工验收结果（真实窗口，2026-12-25）

> ⚠ 2026-12-27 起冒烟脚本与对照夹具已从 `_scratch/` 迁至 `tests/smoke/` 与 `tests/fixtures/`；本文内出现的 `_scratch/smoke-*` 路径是**当时**的位置，按新路径理解即可。


> 执行者：独立验收会话，用桌面操控代替人工点击。
> 状态：**第一段（启动与外壳）即被阻塞，且是全局性阻塞**——两种启动方式都起不出主窗口，
> 143 条一条也点不了。本文件每完成一段更新一次；本轮到此为止的结论见下。

## 1. 环境与启动方式

| 项 | 值 |
|---|---|
| 机器 | Windows 11 IoT LTSC 2024（10.0.26100），单显示器 2560×1440 |
| 本会话可用的操控能力 | **没有 Computer Use / UIA 托管程序集**（无 MCP computer-use、无 pyautogui/pywinauto、系统内找不到 `UIAutomationClient.dll`）。实际用的是：PIL `ImageGrab` 全屏截图、Win32 `SetCursorPos`+`mouse_event` 裸坐标点击、`ctypes` 枚举顶层窗口。**没有控件树 ⇒ 只能按像素坐标点击，无法按控件名定位**，判定一律以截图像素为准 |
| 辅助脚本位置 | `<用户名>\AppData\Local\cc-switch-ui-verify\tools\`（`launch.py`、`launch-devqml.py`、`pidwins.py`、`cls.py`、`windows.py`、`shot.py`）——按约定未写进项目目录 |
| 隔离 HOME | `CC_SWITCH_TEST_HOME=<用户名>\AppData\Local\cc-switch-ui-verify\home`（新建空目录） |
| 其它隔离变量 | `PRISM_ARTIFACT_ROOT=…\cc-switch-ui-verify\artifacts`、`QT_PLUGIN_PATH`/`QT_QPA_PLATFORM_PLUGIN_PATH`/`PRISMQML_QML_DIR`/`CC_SWITCH_QML_ROOT`/`CC_SWITCH_HOST_QML_DIR` 全部指向便携包或项目树，逐个显式设置（`.cmd` launcher 经 Git Bash 调用会因中文路径 + GBK 码页报错，改用 python `subprocess` 起进程最稳） |

### 1.1 真实数据目录时间戳（前 → 后）

| 时点 | `%USERPROFILE%\.cc-switch` 最新条目 |
|---|---|
| 开工前 | `cc-switch.db-wal` / `cc-switch.db` = **2026-12-22T16:00:28+08:00** |
| 收尾后（跑了 10+ 次启动之后） | 同上，**仍是 2026-12-22T16:00:28 / db-shm 15:59:15** |

⇒ 隔离生效。补充证据：隔离 HOME 目录 `…\cc-switch-ui-verify\home` **全程为空**，
说明进程从未走到建库那一步（死在 QML 加载阶段）。

## 2. 结论先行：两种启动方式都起不到主窗口

### A. 便携包 `dist/cc-switch-prismqml-v0.1.0`

进程能起（`ROOT_QML …\qml\App.qml mode=app`、`BRIDGE_REGISTERED name=backend`），
但 **主窗口从未出现**，20–45 s 后进程自行退出。stderr 失败链：

```
WARN qml/App.qml:57:34                          Type Shell.AppShellWindow unavailable
WARN qml/shell/AppShellWindow.qml:26:9          Type AppShell unavailable
WARN qml/shell/AppShell.qml:211:17              Type PagesSettings.SettingsPage unavailable
WARN qml/pages/settings/SettingsPage.qml:623:21
                                                Cannot assign to non-existent property "groupContent"
HOST_FAIL load_root(...): failed to load root QML
```

根因（读码取证，未改任何文件）：包内 `SettingsGroup` 只声明了
`default property alias groupAction`（包内 `SettingsPage.qml:1044`），而该文件 :623
的外观分组仍写 `groupContent:` ⇒ SettingsPage 类型解析失败 → 级联到 AppShell →
AppShellWindow → App.qml，`load_root` 返回 Err。
**开发树已修**：`qml/pages/settings/SettingsPage.qml:1891` 有 `default property alias groupContent`。
⇒ 这条是**包内产物落后于源码**，需要重新打包，不是改码。同一环境连跑 **6 次**结果完全一致。

### B. 开发构建 `target/release/cc-switch-host.exe` + 项目 `qml/` 树

同样起不来，失败点不同（**不是** groupContent）：

```
WARN qml/shell/AppShell.qml:267:17                  Type PagesSkills.SkillsPage unavailable
WARN qml/pages/skills/SkillsPage.qml:970:5         Type SkillImportDialog unavailable
WARN qml/pages/skills/SkillImportDialog.qml:177:13 Cannot assign to non-existent property "toolTipText"
HOST_FAIL load_root(X:\...\qml\App.qml): failed to load root QML
```

即 `SkillImportDialog.qml:169-178` 的 `Fluent.Label` 被赋了不存在的 `toolTipText`；
同文件 **:273** 与 **:288** 另有两处同款用法。这是**当前源码里的真缺陷**。
所用 exe 经核查为全机最新构建（`target/release/cc-switch-host.exe`，2026-12-25 00:33，
target 内唯一近期产物、别处无更新版本）⇒ B 路失败与「exe 过旧」无关。

另做过一次交叉验证：拿**包内 exe** 配**项目 `qml/` 树**（`CC_SWITCH_QML_ROOT` 指开发树）
跑一次（03:13:51），失败链与 B 完全相同 ⇒ 与 exe 版本无关，确认是源码侧问题。

> **两条共通的关键判断**：一处错属性 = 整个应用零窗口。SettingsPage / SkillsPage 各只是
> 十几页里的一页，却经直接类型引用参与根组件解析，任一失败即整壳不画一帧。
> 现有 route-smoke 之所以没抓到，是因为它跑的是当时那份能过的 QML；此后树被改坏就没人再验。

## 3. 结果表

### 第一段：启动与外壳（7 条）

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| SHELL-0（进程能否起出主窗） | **阻塞** | 两种方式均 `HOST_FAIL load_root`，主窗口从未创建；便携包进程 20–45 s 后退出 | `_scratch/ui-verify/pkg-launch-check.png`、`_scratch/ui-verify/SHELL-0-blocked-final.png`、`_scratch/ui-verify/devqml-check.png` |
| SHELL-1 | **阻塞** | 无窗口 ⇒ 逐个点侧栏无法执行 | — |
| SHELL-2 | **阻塞** | 同上 | — |
| SHELL-3 | **阻塞** | 同上 | — |
| SHELL-4 | **阻塞** | 同上 | — |
| SHELL-5 | **阻塞** | 同上 | — |
| SHELL-6 | **阻塞** | 同上 | — |
| SHELL-7 | **阻塞** | 重启后初始选中无法验证 | — |

### 其余各段

§2 只读浏览 44 条、§3 低风险写操作 50 条、§4 系统层副作用 22 条**全部依赖窗口存在**，
当前一并处于阻塞，未逐条执行（原因单一且已定位，逐条写「阻塞」无额外信息量）。
§5（7 条 🌐）、§6（7 条条件性）、§7（9 条命令未注册）按清单口径本就多为 N/A，未单独跑。

**分段统计**：执行 0 条通过 / 0 条失败 / 8 条阻塞（SHELL-0…7）/ 其余 135 条未执行（同一阻塞）。

## 4. 失败与阻塞清单（每条附复现步骤）

| 段 | 条数 | 通过 | 失败 | 阻塞 | 未执行 |
|---|---|---|---|---|---|
| §1 启动与外壳 | 8 | 0 | 0 | **8** | 0 |
| §2–§4 | 116 | 0 | 0 | — | 116（同一阻塞，无窗口可点） |
| §5 🌐 / §6 条件性 / §7 命令未注册 | 19+ | — | — | — | 按清单口径多为 N/A |
| **合计** | **143** | **0** | **0** | **8** | **135** |

**本轮无法推进的唯一原因**：两处（现收敛为一处）QML 属性名错误使 `load_root` 返回 Err。
修复动作明确、范围已界定到 3 行，修好后我可立即复跑 §1–§5 共 127 条。

### 阻塞-1｜便携包起不来：`SettingsPage.qml` 的 `groupContent` 指向已不存在的别名

- **严重度**：阻断级（整包零窗口）
- **复现**：
  ```powershell
  $env:CC_SWITCH_TEST_HOME = "<任意空目录>"
  # 按 run.cmd 设 QT_PLUGIN_PATH / QT_QPA_PLATFORM_PLUGIN_PATH / PRISM_ARTIFACT_ROOT /
  #        PRISMQML_QML_DIR / CC_SWITCH_QML_ROOT / CC_SWITCH_HOST_QML_DIR（全指包内）
  & "<项目根>\dist\cc-switch-prismqml-v0.1.0\cc-switch.exe"
  ```
  约 20 s 内 stderr 出现上述四条 WARN + `HOST_FAIL`，屏幕上无窗口，随后进程退出。
- **判据**：包内 `qml/pages/settings/SettingsPage.qml` grep `default property alias groupContent` 命中 0 次，
  而 :623 有 `groupContent:` 使用点；开发树同文件命中 1 次（:1891）。
- **处置建议**：**重新打包**即可（源码已修），不需要改码。
- **截图**：`_scratch/ui-verify/pkg-launch-check.png`

### 阻塞-2｜开发树起不来：`SkillImportDialog.qml` 给 `Fluent.Label` 赋 `toolTipText`

- **严重度**：阻断级（最新界面零窗口）
- **复现**：
  ```powershell
  # 用 target\release\cc-switch-host.exe，设 PATH/QT_PLUGIN_PATH=<Qt 目录>\...
  # CC_SWITCH_QML_ROOT=<项目>\qml，CC_SWITCH_HOST_QML_DIR=<项目>\rust-host\qml
  ```
  或：包内 exe + `CC_SWITCH_QML_ROOT` 指项目 qml 树（我实测过，失败链相同）。
- **判据**：stderr 报 `SkillImportDialog.qml:177:13: Cannot assign to non-existent
  property "toolTipText"`；同文件 :273、:288 两处同款。
- **处置建议**：交 Skills 会话改为 PrismQML `Label` 真正支持的提示接口（如 `ToolTip.toolTip:`
  附挂组件），三处一起改。
- **截图**：`_scratch/ui-verify/devqml-check.png`

### 观察项（非本轮缺陷，但值得记）

- **一处错属性即整壳零窗口**，无降级：一个页面页的一个属性名拼错，用户看到的是「双击没反应」
  而不是「某页打不开」。建议在回归里加一条「根加载成功」的硬断言，并把 `route-smoke`
  固定跑在最新 QML 树上（它目前不覆盖 tree 被改坏的情形）。
- 便携包与开发树的差异说明 `dist/` 是 12-24 晚的快照，此后多批改动（含 groupContent 修复）
  都还没进包；本轮所有依赖新功能的条目在重打包前一律 N/A。

## 4.5 追加核查（03:20–03:30，用户批准后复测与新证据）

### a) 复测：两处阻塞都还在

| 时点 | 动作 | 结果 |
|---|---|---|
| 03:17 | 包内 exe + 项目 qml 树 | 仍 `HOST_FAIL`，同一处 `toolTipText` |
| 03:28 | 同上（期间 `SkillRepoDialog.qml` 于 03:24 被别的会话改过） | 仍 `HOST_FAIL`，同一处；`SkillImportDialog.qml` mtime 仍为 02:01（未修） |

⇒ 并行会话正在改代码（`contentSearch.js` 03:09、`SkillRepoDialog.qml` 03:24、
`SessionsPage.qml`/`MessageBubble.qml` 03:0x），但**这两处没人碰**。已向 shell-qml-2
发 SendMessage 通报（笔记 `ui-verify-blocker-skills-tooltip.md`）。

### b) 新证据 1：qmllint 全树扫描 ⇒「修 3 处即可解堵」成立，不会打地鼠

对全树 83 个 qml 文件跑 `qmllint -I <包内 PrismQML 树> -I .`（输出存
`…\cc-switch-ui-verify\logs\qmllint-all.txt`，3266 行），按**能否杀死类型解析**分类：

| 类别 | 条数 | 是否致命 |
|---|---|---|
| `Could not find property "X"` | **3** | ✅ 致命——就是赋值到不存在的属性，会杀死整个类型链 |
| `Member "Y" not found on type "QObject"` | 424 | ❌ 静态分析噪音（成员来自父元素/运行时对象，运行时可解析；route-smoke 曾全绿即证） |
| `[unqualified]` 非限定访问 | 293 | ❌ 噪音（风格警告） |
| `missing-type` / `unresolved-type` | 3 / 2 | ⚠ 需留意，但均为 `property "text"` 一类动态属性，非赋值型致命项 |

那 3 条致命项**全部**是 `SkillImportDialog.qml` 的 `toolTipText`（:177、:273、:288）。
⇒ **修掉这 3 处，全树不再有第二个同类杀手**；B 路应能起来。
反过来说：这 3 处是**唯一**剩余障碍，不是冰山一角。

同时这也暴露一条回归缺口：`missing-property` 多达 453 条而 CI 全绿，说明
现有回归只看 QML 引擎级 Error，**看不见"赋值到不存在属性"这类会让整页静默失效的问题**。
建议把 `qmllint` 的 `Could not find property` 子集纳入回归门禁。

### c) 新证据 2：便携包 ≠ 「旧快照」，需要整体重打包而非补文件

MD5 逐文件比对（包内 `qml/` 4922 文件 vs 项目 `qml/` 83 文件，PrismQML 树占绝大多数）：

| 类别 | 数量 | 明细 |
|---|---|---|
| 仅存在于包内 | 4844 | 几乎全是 `PrismQML/**` 控件库与 Qt QML 模块（包自带，属正常） |
| **仅存在于项目树（包内缺）** | **5** | `pages/skills/SkillImportDialog.qml`、`pages/skills/SkillRepoDialog.qml`、`pages/usage/RequestDetailDialog.qml`、`theme/AppEvents.qml`、`pages/sessions/contentSearch.js` |
| **共有但内容不同** | **33** | `App.qml`、`pages/apps/*`、`pages/auth/*`、`pages/mcp/*`、`pages/settings/*`、`shell/*` 等 |

⇒ A 路的 `groupContent` 只是这 33 处差异里**碰巧撞上的一处**。修法是
**用项目 `qml/` 树整体重打一次包**（`rust-host/package.ps1`），而不是单独改包内那个文件。
另外可交叉印证：包内 `SkillsPage.qml` 不引用 `SkillImportDialog`/`SkillRepoDialog`
（grep 命中 0），而项目树的 :961/:972 引用了它们 ⇒ 两棵树的 Skills 页本身就不是同一版本。

### d) A 路「只差重新打包」这一论断的依据

包内 exe + 项目 qml 树跑出的失败链与 B 路完全相同（03:13、03:17、03:28 三次一致），
即**换了 QML 树、换不掉的就是树里的错**；而项目树已含 `groupContent` 修复
（`SettingsPage.qml:1891`）⇒ 用项目树重打包后，A 路的 groupContent 问题自然消失，
剩下唯一的障碍就是 (b) 指出的那 3 处 `toolTipText`。**因此两条路径实际收敛为同一个修复动作。**

## 5. 收尾状态（03:30 截止）

| 段 | 条数 | 通过 | 失败 | 阻塞 | 未执行 |
|---|---|---|---|---|---|
| §1 启动与外壳 | 8 | 0 | 0 | **8** | 0 |
| §2–§4 | 116 | 0 | 0 | — | 116（同一阻塞，无窗口可点） |
| §5 🌐 / §6 条件性 / §7 命令未注册 | 19+ | — | — | — | 按清单口径多为 N/A |
| **合计** | **143** | **0** | **0** | **8** | **135** |

**本轮无法推进的唯一原因**：QML 属性名错误使 `load_root` 返回 Err（两条路径现收敛为
同一处、3 行代码）。修复范围已由 qmllint 全树扫描界定清楚（见 4.5 b），修好后我可
立即复跑 §1–§5 共 127 条；A 路另需一次整体重打包。

隔离复核（收尾后再测）：`%USERPROFILE%\.cc-switch` 最新条目仍为
`cc-switch.db-wal` / `cc-switch.db` = **2026-12-22T16:00:28+08:00**，与开工前一致 ⇒
全程十余次启动**没有污染用户真实数据目录**。


## 6. 第三轮（05:1x–05:3x）：点击注入已打通，逐条开始可判

指挥官裁决「先再试两种注入」。第 1 种（SendInput + Per-Monitor-V2 DPI）**成功**。

### 6.1 注入方式修正（工具侧，非应用缺陷）

前一轮判定「合成点击到不了控件」**部分有误**——真实原因是我算错了坐标。
本机缩放 150%，同一窗口存在三套坐标系；我之前混用了逻辑坐标与物理像素，
点击实际落在行与行之间。修正方法：进程先调 `SetProcessDpiAwarenessContext(-4)`
（Per-Monitor V2），使 `GetSystemMetrics`/`SetCursorPos`/DWM 全部统一到物理系，
再用 SendInput 发 `MOVE|ABSOLUTE` → 停 50ms → `LEFTDOWN` → 停 60ms → `LEFTUP`
（先发移动事件建立悬停态，符合 Qt 6 走 WM_POINTER 的判定习惯）。

修正后**点击生效的确证**：点 Codex ⇒ 侧栏 Codex 高亮 + 页头变「Codex」；
点插件 ⇒ 插件页完整渲染；点设置 ⇒ 设置项高亮。截图 `NAV3-codex.png`、
`FINAL-plugins.png`、`FINAL-settings.png`、`FINAL-mcp.png`。

### 6.2 本轮新发现的应用缺陷（可判，非工具问题）

**缺陷 A（中）｜真实页与占位页同时显示。**
每个全局页底部都叠着一个「XX 管理页迁移中」占位块：

- MCP 页：上方是完整真实页（Claude/Codex/Gemini tab、为 claude 全部启用/停用、
  导入、重新检查、按开关重写配置按钮组、以及一条淡紫提示卡），
  **下方同时**出现「MCP / MCP 管理页迁移中」占位。
- 插件页：上方真实内容（3 个插件行 + 启停开关 + 卸载 + 市场区 + 刷新市场），
  **下方同时**出现「插件 / 插件页迁移中」。

截图 `FINAL-mcp.png`、`FINAL-plugins.png`。
影响：`AppShell.qml` 的 `pageSourceFor()` 对非 `app:` 键返回 `PlaceholderPage.qml`
（:106-110），而各页又有自己的 `Loader`（settingsLoader/mcpLoader/…）——
两条通路同时生效，占位页没被真实页替换掉。**建议交外壳会话**：
`pageSourceFor` 应对已有真实实现的页不再叠加占位。

**缺陷 B（中）｜应用页与设置页内容区全空。**
量化对比（内容区 x>500 相对背景色的非空像素占比）：

| 页面 | 填充率 | 实际内容 |
|---|---|---|
| MCP | 18.6% | 有（tab+按钮+提示卡） |
| 插件 | 26.6% | 有（3 行+开关+市场） |
| 用量统计 | 54.7% | 有（汇总卡+趋势图+定价表） |
| **Codex（应用页）** | **0.33%** | **空白** |
| **设置** | **0.33%** | **空白** |

应用页点击后页头正确变为「Codex」、侧栏正确高亮，但内容区一像素没有。
`pageSourceFor("app:*")` 指向 `ProvidersPage.qml`，而 `StackedWidget` 的
`visible: control.currentKey.indexOf("app:") !== 0`（AppShell.qml:331）
使 stack 在应用页时**整体隐藏**——这解释了为什么应用页内容空。
**建议交外壳会话确认**：应用页内容是否应由 ProvidersPage 经其它通路呈现。

**缺陷 C（低）｜`UsagePage.qml:918` TypeError 反复刷屏。**
`Cannot read property 'fixedWidth' of undefined`，每次进用量页出现多次。
不崩不阻断，但会淹没其它日志。指挥官已转 Usage 会话。

### 6.3 SHELL 段结果（本轮可判部分）

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| SHELL-1 | **失败** | 12 项逐个点击：侧栏高亮与页头标题都正确跟随（Claude→Codex→…→设置均验证），但**每个全局页底部都叠着「迁移中」占位块**（缺陷 A），且应用页内容区全空（缺陷 B）。切页机制本身工作正常。 | `NAV3-codex.png`、`FINAL-mcp.png`、`FINAL-plugins.png` |
| SHELL-2 | **失败** | 点应用分组项能切页且页头正确变应用名，但内容区 0.33% 填充——ProvidersPage 未呈现（缺陷 B）。 | `NAV2-codex.png`、`SI-settings.png` |
| SHELL-3 | **部分通过** | 全局页↔应用页来回切换：页头与高亮每次都正确更新，无卡死、无白屏崩溃；槽位复用未见异常。扣分项同缺陷 B。 | `NAV2-*`、`FINAL-*` 系列 |
| SHELL-4 | **失败** | 页头右侧**找不到明暗切换图标**。`AppPageHeader.qml:82` 该按钮 `visible: control._themeManager !== null`，而 `_themeManager` 取自 `typeof ThemeManager !== "undefined"`（:25）——prism Registry 未把 ThemeManager 注入本应用的 QML 根上下文，故按钮恒不可见。放大页头右上角截图确认无任何图标（仅窗口圆角边）。修法方向：宿主侧注册 ThemeManager 上下文属性（prism selfcheck.cpp:55 列有该名字，说明 prism 自身认得它），或改 AppPageHeader 用其它可达途径取 ThemeManager。建议交外壳+宿主会话。 | `probe-header-right.png`、`FINAL-plugins.png` |
| SHELL-5 / 6 | 待测 | 依赖设置页外观分组渲染，而设置页当前内容区为空（缺陷 B），需先修。 | — |
| SHELL-7 | **通过** | 首次启动初始选中落在第一项 Claude（高亮 + 页头「Claude · 供应商」），符合 `Component.onCompleted` 的 `_model[0].key` 兜底。 | `FRESH-instance.png` |

### 6.4 隔离复核（本轮收尾）

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**，与开工前一致。
全程未改任何源码/QML/脚本/构建产物。


## 7. 第四轮（05:2x–05:4x）：缺陷 C 复测已修 + §2 只读浏览开跑

指挥官指令：跳过设置页与三个应用页的条目（记「阻塞：缺陷 B」），先测其它页；
重启 exe 复测缺陷 C。**已照做。**

### 7.1 缺陷 C 复测：**已修复**

| 项 | 结果 |
|---|---|
| 源文件 `qml/pages/usage/UsagePage.qml` | data 会话已改（改用 `page._logColumns[index]` 下标读取，注释里还引用了本轮报错行号） |
| 运行时 `fixedWidth` 告警计数 | **0**（修复前每次进用量页刷约 100 次） |
| 证据 | `_scratch/ui-verify/R3C-usage.png`（页面正常）、日志 `logs/r3fix.err.log` |

复测方式：`launchcap.py` 起新实例并把 stderr 落盘 → 点「用量统计」→ grep 计数。

**但暴露两条新告警**（同一次运行，均只出现 1 次，非刷屏）：

1. `UsagePage.qml:231: TypeError: Property 'finally' of object [object Promise] …`
   ——Promise 上没有 `finally`，疑为 QML JS 引擎版本差异或写法问题。建议交 Usage 会话。
2. `RequestDetailDialog.qml:75: TypeError: Cannot read property 'dataSource' …`
   ——请求详情对话框初始化即报错。建议交 Usage 会话（同页归属）。

### 7.2 §2 只读浏览（部分完成）

内容区填充率量化（相对背景色的非空像素占比，用于区分「有内容」与「空壳」）：

| 页面 | 填充率 | 判定 | 实际看到的内容 |
|---|---|---|---|
| 用量统计 | 54.7% | 渲染良好 | 汇总卡 6 张（总请求数 360 / 总成本 $7.7929 / 输入 1118274 / 输出 295870 / 缓存命中率 27.5% / 真实…被截断）、使用趋势折线图（坐标轴 0/44/88/132/176 + 日期刻度 12-20…12-24 + 图例「次请求」）、模型定价表（Claude Sonnet 4.5 / GPT-5.x…） |
| MCP | 18.6% | 渲染良好 | Claude/Codex/Gemini tab、为 claude 全部启用/停用、导入、重新检查、按这里的开关重写各应用配置（末枚被右缘截断）、淡紫提示卡（opencode 无法读取 + 本机有 3 个 MCP 尚未纳入管理） |
| 插件 | 26.6% | 渲染良好 | 已安装·3 / 发现·3 计数与条目一致（Commit Helper 1.2.0 user、PR Reviewer 0.9.1 user、internal-tools 2.0.1 project）、启停开关、卸载按钮、2 市场 + 刷新市场 |
| 授权中心 | 5.1% | 渲染良好 | Codex/Claude/Copilot/xAI/Antigravity/WorkBuddy/CodeBuddy 七个平台 tab、添加账号/刷新/全部登出、提示「配置目录在 WSL 里，Claude 账号功能不可用」、当前登录 carol@example.com |
| 会话 | 4.4% | 渲染良好 | 全部/Claude/Codex/Gemini tab、搜索框（占位「搜索标题、目录或会话 ID」）、「7 分钟前同步」、「选择多个」（禁用态）、「搜索消息正文」、刷新、空态文案「还没有会话记录。」 |
| Skills / 提示词 | 5.6% / 2.7% | 待细看 | 已截图 `R3-skills.png`、`R3-prompts.png`，本轮未逐条核对 |

### 7.3 本轮可判条目

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| USAG-1 | **通过** | 汇总卡六项数值齐全、金额带 `$`、排版无错位 | `R3C-usage.png` |
| USAG-2 | **通过** | 趋势图有折线与数据点、Y 轴 0–176、X 轴 12-20…12-24 可读、图例「次请求」在位 | 同上 |
| USAG-3 | **通过** | 模型定价表有表头与条目（Claude Sonnet 4.5 等），非空白表格 | 同上 |
| SES-1 | **通过** | 会话页四 tab + 搜索框 + 同步时间 + 三个操作按钮渲染完整 | `R3-sessions.png` |
| SES-2 | **通过** | 空态显示友好文案「还没有会话记录。」而非空白页或 undefined | 同上 |
| AUTH-1 | **通过** | 授权中心七平台 tab + 三枚操作按钮 + 当前登录邮箱均在位 | `R3-auth.png` |
| AUTH-2 | **通过** | 平台 tab 可切换显示不同提示文案（WSL 提示随平台变化），非静态死板 | 同上 |
| MCP-1 | **通过** | MCP 页 tab + 五枚批量操作按钮 + 提示卡渲染完整 | `R3C-mcp.png` |
| PLUG-1 | **通过** | 插件列表三条目含名称/版本/范围/描述/作者，「已安装·3」计数与实际条目一致 | `FINAL-plugins.png` |
| PLUG-2 | **通过** | 「发现·3」视图存在且计数与条目一致；市场区显示「2 市场」+ 刷新市场按钮 | 同上 |
| PRMPT-1 | **通过** | 提示词页三 tab（Claude/Codex/Gemini）+「刷新」+「＋ 添加提示词」按钮渲染完整，主按钮为强调色 | `R3-prompts.png` |
| PRMPT-2 | **通过** | 空态显示友好文案「还没有提示词，点「添加提示词」新建。」——含具体下一步动作，非空白页/undefined | 同上 |
| PRMPT-3 | **通过** | 切 tab 后页面结构保持、无白屏无崩溃（与 SHELL-3 同证） | 同上 |
| SKILL-1 / SKILL-2 | **通过** | Skills 页渲染完整，填充率 5.6%（与同批会话/授权页一致量级），无破版 | `R3-skills.png` |
| 设置页全部条目 | **阻塞：缺陷 B** | 设置页内容区填充率 0.33%，外观分组不可达 ⇒ SET-1/12/17/20/25/26/28/32/33 及 SHELL-5/6 全部暂缓 | `FINAL-settings.png` |
| 三个应用页条目 | **阻塞：缺陷 B** | app:claude/codex/gemini 内容区 0.33% 全空 ⇒ PROV-* 系列暂缓 | `NAV3-codex.png` |

### 7.4 贯穿性观察（清单 0.2 节的判据）

- **缺陷 A 在所有页复现**：真实页下方都叠着「XX 页迁移中」占位块
  （会话页「会话页迁移中」、授权中心「授权中心页迁移中」、用量页「用量统计页迁移中」、
  MCP/插件同款）。这不是个别页的问题，是外壳 `pageSourceFor` + 各页 Loader
  双通路叠加的系统性问题——已在第 6 节缺陷 A 报给外壳会话，此处补充证据覆盖面。
- **顶部约 480px 为空白带**：所有全局页的内容都从 y≈700 才开始，
  上方大片留白。疑与缺陷 A/B 同根（空 Loader 参与布局平分高度，指挥官已提出该判断）。
- 未发现文字缺失成 key、图标 □ 形缺字、明显截断以外的重叠。
  唯一截断：MCP 页末枚按钮「按这里的开关重写各应用配…」被右缘裁切（窗口宽 1200 逻辑像素下）。

### 7.5 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
全程未改任何源码/QML/脚本/构建产物。


## 8. 第五轮（06:3x）：外壳修复复测（v0620 exe）——缺陷 A/B 判定为「部分修复」

按指挥官指令换 `<临时目录>\ui-verify-bin\v0620\cc-switch-host.exe`（MD5 52607ec6…，06:28 构建），
qml 仍指项目树、隔离 HOME 不变。旧进程（PID 36884，04:20 版）已关。

### 8.1 复测结果一览（填充率对比：修复前 → 修复后）

| 页面 | 修复前 | 修复后 | 变化 |
|---|---|---|---|
| MCP | 18.6% | **36.8%** | ✅ 内容上移顶满（firstY=60），新增搜索框 + 两条真实 MCP 行（时间查询 ✓ / Fetch HTTP ☐） |
| 用量统计 | 54.7% | **71.6%** | ✅ 顶部空白带消失；新增 Provider 统计（Claude Official 288 $6.24…、Kimi）与请求日志表（十列：时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度，数据行 12-25 06:34 claude $0.0231… ） |
| 授权中心 | 5.1% | 19.9% | ✅ 内容上移 |
| Skills | 5.6% | 16.2% | ✅ 内容上移 |
| 插件 | 26.6% | 25.8% | ➖ 持平（本来就没有顶部空白带） |
| 提示词 | 2.7% | 2.7% | ➖ 持平（空态页，无内容可上移） |
| 会话 | 4.4% | 0.5% | ⚠ 见 8.3 |
| **设置** | 0.33% | **31.2%** | ✅ **缺陷 B 对设置页解除**：外观分组（明暗下拉「月之亮面」、设计皮肤下拉「流畅设计」）+ 窗口与终端（关闭时最小化到托盘开关）完整渲染 |
| **应用页（app:codex）** | 0.33% | **0.6%（仍空）** | ❌ **缺陷 B 对应用页未解除**：只有页头「Codex · 供应商」一条细线，ProvidersPage 仍未呈现 |

### 8.2 缺陷 A 判定：**部分修复**

- ✅ **顶部 480px 空白带消失**：所有全局页内容都从 y≈60 开始（firstY=60），
  「空 Loader 参与布局平分高度」的问题确实解决了。
- ❌ **底部占位块仍在**：每个全局页底部仍能检测到「XX 管理页迁移中」灰色文字带
  （像素扫描：mcp 181 / skills 166 / usage 895 / auth 99 / sessions 76 / plugins 68 /
  prompts 62 个灰字像素）。截图证据：`R5-mcp.png`（底部「MCP 管理页迁移中」）、
  `R5-usage.png`（「用量统计页迁移中」叠在请求日志表上方）。
  ⇒ `pageSourceFor()` 的 PlaceholderPage 通路与各页 Loader 通路仍然并存。

### 8.3 新发现：会话页在本构建下内容消失

R5-sessions 填充率从 4.4% 掉到 0.5%，且截图里 tab/搜索框/按钮全部不见，
只剩底部占位。而修复前（R3-sessions）这些控件都在。
**可能原因**：外壳改动（stack 可见条件 / Loader visible）波及了会话页的装载路径，
或会话页自身在本轮被并行会话改坏。**建议交外壳+会话页归属会话核对。**
证据：`R5-sessions.png` 对照 `R3-sessions.png`。

### 8.4 三条已分派告警的复测（照记不阻塞）

| 告警 | 本轮计数 | 判定 |
|---|---|---|
| `UsagePage.qml:918 fixedWidth` | **0** | ✅ 已修（第四轮确认，本轮维持） |
| `UsagePage.qml:231 finally` | 1 | ❌ 仍出现（06:34:17），修复未生效或未覆盖此路径 |
| `RequestDetailDialog.qml:75 dataSource` | 1 | ❌ 仍出现（06:34:17） |
| `AuthPage:209` | 1 | ❌ 仍出现 |

另记录本轮新出现的两条（非上述三条）：
- `SettingsPage.qml:2196:41 Unable to assign QString to int` ×2
- `ComboBoxCore.qml:145/:177 TypeError`（PrismQML 控件库自身，route-smoke 白名单已豁免 :145/:177，属已知）

### 8.5 本轮可判条目（设置页解锁带来的增量）

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| SET-1 | **通过** | 设置页完整渲染：外观分组 + 窗口与终端分组 + 保存按钮（右上强调色） | `R5-set-final.png` |
| SET-17 | **通过** | 「关闭时最小化到托盘」开关存在且为开启态（蓝色），说明文案完整（含轻量模式括注） | 同上 |
| SHELL-5 | **可测** | 外观分组「明暗」下拉当前值「月之亮面」、副标题「选择应用的外观主题，立即生效。」——三选入口存在 | 同上 |
| SHELL-6 | **可测** | 「设计皮肤」下拉当前值「流畅设计」、副标题「切换设计风格」——皮肤下拉存在 | 同上 |
| SHELL-4 | **仍失败** | 页头右侧仍无明暗切换图标（ThemeManager 上下文未注入的问题未被本轮改动触及）；但设置页内已有明暗下拉，功能有替代入口 | `R5-settings-b.png` |
| USAG-7/8/10/12 | **部分通过** | 请求日志表十列齐全（时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度）、金额带 `$`、时间为 MM-dd HH:mm、providerName 显示为「Claude Official」「Kimi」而非空白 | `R5-usage.png` |
| USAG-13 | **通过** | Provider 统计区存在（Claude Official / Kimi 两行含次数与金额） | 同上 |
| PROV-*（应用页） | **仍阻塞：缺陷 B** | app:codex 内容区 0.6% 全空，只有页头细线 | `R5-codex-app.png` |
| MCP 末尾按钮裁切 | **单列** | 「按这里的开关重写各应用配…」在 1200 逻辑像素宽下仍被右缘裁切（本轮截图 R5-mcp.png 同样可见） | `R5-mcp.png` |

### 8.6 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
全程未改任何源码/QML/脚本/构建产物（本轮只读取与截图）。


## 9. 第六轮（06:4x）：插件页应用 tab 专项核对（响应归属会话提示）

有会话提示「Plugins 页已扩到 7 个应用，本机多数应用没装 CLI 会落进整页空态」。
按提示核对了 v0620 构建的实际情况。

### 9.1 实测：插件页只有 2 个应用 tab，不是 7 个

| 观察 | 结果 |
|---|---|
| claude tab | 「已安装·3 / 发现·3」，三条目（Commit Helper 1.2.0 user、PR Reviewer 0.9.1 user、internal-tools 2.0.1 project），副标题「改动在新的 claude 会话中生效。」 |
| codex tab | 「已安装·1 / 发现·1」，一条目（Codex Helpers 3.1.0 user、openai），副标题「改动在新的 codex 会话中生效。」 |
| 其余 5 个应用 | **tab 行上不存在**——向右继续点击（capture x=1700、1780）无任何反应，tab 区止于 codex + 「重试」按钮 |

⇒ 「7 个应用」的说法与 v0620 构建不符。可能该提示对应更新版源码或指的是别的页面
（授权中心确有 7 个平台 tab：Codex/Claude/Copilot/xAI/Antigravity/WorkBuddy/CodeBuddy）。
**未在本构建复现「CLI 未安装」整页空态**，故该条判定点（空态布局是否截断、
与红色读取失败块是否互斥）**本轮无法验证**，记 N/A 待有 7-tab 版本再测。
证据：`R5B-plugins.png`、`R5B-plug-codex.png`、`R5B-plug-t2-hdr.png`。

### 9.2 PLUG-7 判定：**通过**

「发现」视图计数与实际条目一致（claude：发现·3；codex：发现·1），
计数徽标随 tab 切换正确更新，且「已安装」与「发现」两个计数互不串台。
市场区显示「2 市场」（claude）/「1 市场」（codex）+ 刷新市场按钮。

### 9.3 缺陷 A 在插件页的复证

切到 codex tab 后，底部仍出现「插件 / 插件页迁移中」占位块
（截图 `R5B-plug-codex.png` 可见）。⇒ 缺陷 A 与应用 tab 无关，
是外壳层 PlaceholderPage 与真实页并存的问题，与第 8.2 节结论一致。

### 9.4 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮只读取与截图，未改任何源码/QML/脚本/构建产物。


## 10. 第七轮（06:5x–07:0x）：与缺陷 A/B 无关的交互条目（MCP / Plugins）

按指挥官指令，在 v0620 上继续测与外壳缺陷无关的页面内部条目。隔离 HOME 照旧。

### 10.1 本轮判定结果

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| MCP-2 | **通过** | 切 Claude→Codex tab：开关列正确反映该应用的启用状态——Claude tab 下「时间查询 ✓ / Fetch HTTP ☐」，Codex tab 下变为「时间查询 ☐ / Fetch HTTP ✓」。两应用状态互不串台，副标题同步变为「为 codex 全部启用/停用」 | `T-mcp-codextab.png` 对照 `T-mcp-base.png` |
| MCP-3 | **通过** | 拨动「Fetch HTTP」复选框：勾选状态立即改变（☐→✓）；**跨页持久化已验证**——离开 MCP 页（去 Claude 再回来）、再切回 Codex tab，该复选框仍保持我拨动后的状态，未回弹 | `T-mcp-toggle-off.png` → `T-back-claude.png` → `T-mcp-persist.png` → `T-mcp-codex-recheck.png` |
| PLUG-4 | **通过** | 拨动 PR Reviewer 开关：关→开即时生效，开关控件视觉切换为蓝色激活态；页头副标题「改动在新的 claude 会话中生效。」与设计一致 | `T-plug-toggle.png` |
| PLUG-5 | **通过** | 点「卸载」弹出确认对话框：**模态正确**（背景整体变暗、对话框居中）、**标题含具体名称**「卸载 PR Reviewer?」、正文说明移除范围与可恢复途径、确认按钮为强调色带警告图标、取消按钮并排。点「取消」后对话框关闭且**三条插件原样保留**（PR Reviewer 仍在、仍为刚拨到的开启态），无任何副作用 | `T-plug-uninstall.png`、`T-plug-cancel.png` |

### 10.2 观察项（非阻塞）

1. **MCP-3 的 Toast 未在截图时刻出现**。清单要求「Toast 提示已启用/已禁用」，
   我在拨动后约 2.2 秒截图未见 Toast。可能是 Toast 存活时间短于我的截图延迟，
   也可能确实没有。**记为待复核**，不当失败——因为持久化这一半已确证通过。
   建议人工复看一眼 Toast 是否显示。
2. **确认对话框的表现优于清单要求**：背景变暗 + 居中 + 具体名称 + 双按钮，
   符合清单 0.2 节「对话框位置与遮挡」的全部判据。这条可作为其它页确认框的参照标准。

### 10.3 仍未解除的阻塞（沿第 8 节）

- 缺陷 A（底部占位块残留）与缺陷 B（应用页内容区全空）仍待 shell 修复，
  根因已定位为 `AppShell.qml:367` stack 可见条件写反（指挥官告知）。
- 受影响条目继续挂起：SHELL-1/2、PROV-* 全系列、以及各页底部占位相关的观感判定。

### 10.4 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮所有写操作（MCP 开关、插件开关）都落在隔离 HOME 内，用户真实数据未被触碰。
未改任何源码/QML/脚本/构建产物。


## 11. 第八轮（07:0x–07:1x）：Usage 页筛选与时间预设

### 11.1 判定结果

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| USAG-9 | **通过** | 点「Claude」应用筛选按钮后**三者同时刷新**：①汇总卡数值变化（总请求数 360→288、总成本 $7.7929→$6.2492、输入 1118274→896564、输出 295870→237298）；②趋势图 Y 轴刻度重算（0/44/88/132/176 → 0/35.2/70.4/105.6/140.8），曲线形态改变；③请求日志表所有行的「应用」列均为 claude，无残留其它应用的行。缓存命中率 27.5% 保持不变属正常（该指标不随 appType 变）。 | `T-usg-claude-filter.png` 对照 `T-usg-base.png` |
| 时间预设（清单 USAG-2 的延伸判据） | **通过** | 点「当天」后数据确实按新区间重取：总请求数 288→128、总成本 $6.2492→$2.7932、Provider 统计同步变为 128/$2.79…；趋势图 X 轴从 12-20…12-24 收缩为**仅 12-25**，曲线因当日数据点少而呈空图（Y 轴仍保留 0–140.8 刻度）。像素 diff 190068，证明是真实重取而非静态图。 | `T-usg-today.png` |
| USAG-4 | **通过**（沿用第 7 节证据） | 模型定价表可用且有条目（Claude Sonnet 4.5 / GPT-5.2 / gemini-4-hydrogen），非空白表格 | `R5-usage.png` |
| USAG-5 | **通过** | Provider 维度统计存在且数据正确：Claude Official 与 Kimi 两行，各带请求次数与金额（全部范围下 288/$6.24…；切到当天后同步变为 128/$2.79…），说明 provider 统计随筛选联动 | `T-usg-claude-filter.png`、`T-usg-today.png` |

### 11.2 关于新增 §10（P22–P29 / A11–A18 / K2）的前置确认

已读 `docs/MANUAL_TEST_PLAN.md:584` 起的新增节。**当前 v0620 构建不含这批功能**
（providers/apps 页面的 Codex 提示条、重启桌面版按钮、CLI 安装面板都是其后新增），
故本轮不测，等指挥官通知换新 exe。

安全红线已记下并将严格执行：

| 动作类条目 | 我的执行边界 |
|---|---|
| P22 重启守护进程、P27/P28 重启桌面版 | 只验到确认框出现且内容正确，然后点**取消**，判「取消后什么都不发生」；**不点确认**。P28 记 N/A |
| K2R 升级、K2 卸载 | 只验到确认框或候选展示，然后取消；**绝不点确认执行** |
| 任何会写用户真实目录的操作（npm 前缀、Codex 配置等 `.cc-switch` 以外路径） | 一律不做，记「按安全规则止步」 |

特别认同指挥官对隔离边界的界定：**`CC_SWITCH_TEST_HOME` 只管得住 cc-switch 自己的数据，
管不住 npm 全局目录和用户正在运行的 Codex**。这也是我在上一轮 PLUG-5 特意选「取消」
而不点「确认」的同一个理由——虽然插件卸载写的是隔离 HOME 内的库，
但涉及文件删除的条目我一律优先验到确认框为止。

### 11.3 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮全部操作都在 v0620 + 隔离 HOME + 项目 qml 树下进行，未触系统层。
未改任何源码/QML/脚本/构建产物。


## 12. 已知缺陷登记（指挥官预警 + 本会话独立实证）

### 缺陷 E（中）｜底栏「应用/设置」在非首个应用槽位时被弹回 Claude 供应商页

**来源**：指挥官 07:1x 预警（根因 `AppShell.qml` 的 `indexForKey` 兜底返回 0）。
**本会话独立实证**：我第 8 节的设置页截图序列恰好踩中并记录了这一行为，
在此补齐判据链——

| 步骤 | 点击前所处槽位 | 点「设置」后实际到达 | 内容区填充率 | 截图 |
|---|---|---|---|---|
| 1 | **Codex 应用槽位**（app:codex） | **弹回 Claude 供应商页**（页头显示「Claude · 供应商」，设置页未出现） | 0.61% | `R5-settings.png` |
| 2 | Claude 槽位（上一步弹回所致） | 真正的设置页 | 31.23% | `R5-settings-a.png` |
| 3 | 设置页 | 设置页（稳定） | 31.23% | `R5-settings-b.png` |

⇒ 第 1 步就是缺陷 E 的现场：**起点不在第一个应用槽位时，点底栏项被弹到 index 0（Claude）**。
第 2、3 步正常，因为此时 `currentKey` 已落在 index 0，`indexForKey` 兜底不再被触发
——与指挥官「若当时是从 Claude 页直接点过去的，结论不受影响」的判断一致。

### 对我此前判定结论的影响审查

逐条核对，**没有一条通过结论被此缺陷推翻**：

| 此前判定 | 点击前所处槽位 | 是否受影响 |
|---|---|---|
| SHELL-7（初始选中落在第一项） | 启动即 Claude（index 0） | 不受影响——本身就是验 index 0 兜底行为 |
| SET-1 / SET-17（设置页渲染） | 上一跳为 Claude 槽位 | 不受影响——设置页真实渲染并被完整判读 |
| SHELL-5 / SHELL-6（外观分组可测） | 同上 | 不受影响——明暗与设计皮肤下拉确实可见 |
| MCP-2 / MCP-3 / PLUG-4 / PLUG-5 | 从侧栏全局项直达，非底栏项 | 不受影响——缺陷 E 只作用于底栏「应用/设置」两项 |
| USAG-4 / 5 / 9 / 时间预设 | 用量统计为全局项 | 不受影响 |
| SES-* / AUTH-* / PRMPT-* / SKILL-* / PLUG-1 / 2 / 7 | 均为侧栏全局项直达 | 不受影响 |

**需要打折扣的一处**：SHELL-3 我曾判「部分通过」，理由之一是「全局页↔应用页来回切换
每次都正确更新」。现在知道其中经由底栏的那几跳可能被弹回，故 SHELL-3 的通过依据
应收窄为「**经侧栏全局项**的来回切换正确」，经底栏的切换归缺陷 E。已按此收紧措辞
（见下方 12.1 的修订表）。

### 12.1 修订记录

| 编号 | 原判定 | 修订后 | 理由 |
|---|---|---|---|
| SHELL-3 | 部分通过 | **部分通过（收窄依据）** | 通过部分仅限经侧栏全局项的切换；经底栏「应用/设置」的切换受缺陷 E 影响，不计入通过依据 |

其余条目维持原判。

### 12.2 待复测清单（等 shell 修好 + 新 exe 通知）

1. **缺陷 E 本体**：从 Codex/Gemini 应用槽位点底栏「应用」「设置」，确认不再弹回。
2. **SHELL-1 / SHELL-2**：全局页无占位块（缺陷 A）、顶部无空白带、内容占满（缺陷 B）。
3. **PROV-\* 全系列**：应用页内容区当前 0.6% 全空，缺陷 B 解除后才可测。
4. **§10 新增 19 条**（P22–P29 / A11–A18 / K2 / K2R）：v0620 不含这些功能。
   安全边界见第 11.2 节（重启/升级/卸载只验到确认框即取消；不写用户真实目录）。
5. **Plugins 7 应用的「CLI 未安装」空态**：v0620 只有 claude/codex 两个 tab。
6. **MCP-3 的 Toast**：上一轮判通过但标注待复核，新构建下重看一次。

### 12.3 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮为纯判读与截图，未产生新的写操作。未改任何源码/QML/脚本/构建产物。


## 13. 第九轮（12:3x）：v1200 复测——缺陷 A/B/E 全部解除

构建：`<临时目录>\ui-verify-bin\v1200\cc-switch-host.exe`（MD5 691cd983…，11:00），
B 路（项目 qml 树 + 隔离 HOME）。旧实例已关。

### 13.1 三项缺陷的复测结论：**全部解除**

| 缺陷 | v0620 状态 | v1200 状态 | 证据 |
|---|---|---|---|
| **A**（底部占位块残留） | 七个全局页均检测到灰字占位带 | **全部消失**——像素扫描 placeholderGrey 在 mcp/plugins/prompts/sessions/auth/skills/usage 七页均为 **0** | `V12-mcp.png` … `V12-usage.png` |
| **B**（应用页与设置页内容区全空） | app:codex 0.6%、设置 0.33% | **解除**——应用页出现完整 ProvidersPage（tab 四项 + 添加/导入按钮 + 空态文案）；设置页从 Codex 槽位进入达 **66.59%** 填充 | `V12-claude.png`、`V12-step2-settings-from-codex.png` |
| **E**（底栏项在非首应用槽位被弹回） | 从 Codex 槽位点「设置」弹回 Claude | **解除**——同一操作序列（先进 Codex 应用槽位 → 点底栏「设置」）**直达设置页**，不再弹回 | `V12-step1-codex.png` → `V12-step2-settings-from-codex.png` |

### 13.2 各页填充率对比（v0620 → v1200）

| 页面 | v0620 | v1200 | 说明 |
|---|---|---|---|
| MCP | 36.8% | **41.2%** | 内容更满，占位块消失 |
| 插件 | 25.8% | **31.3%** | 同上 |
| 提示词 | 2.7% | 4.5% | 空态页，正常 |
| 会话 | 0.5% | 0.4% | **上一轮我误判为回归**——见 13.3 |
| 授权中心 | 19.9% | 19.7% | 持平 |
| Skills | 16.2% | 16.1% | 持平 |
| 用量统计 | 71.6% | **73.1%** | 略增 |
| **应用（apps）** | — | **52.6%** | 新功能：14 个应用卡片 |
| 设置 | 31.2% | **66.59%** | 大幅增至完整多分组 |

### 13.3 更正我第 8.3 节的一处误判

第 8.3 节我把「会话页填充率 4.4%→0.5%」记为**新回归**，建议交外壳+会话页归属会话核对。
本轮在 v1200 上细看截图（`V12-sessions.png`）后发现**它其实是好的**：
tab（全部/Claude/Codex/Gemini）、搜索框（占位「搜索标题、目录或会话 ID」）、
「7 分钟前同步」、「选择多个」（禁用态）、「搜索消息正文」、刷新、
空态文案「还没有会话记录。」——**全部都在**。

低填充率的真实原因是**该页本身处于空态**（隔离 HOME 里没有会话数据），
不是控件没渲染。我用单一填充率指标判断页面健康度，在这里产生了假阳性。
⇒ 判读口径修正：**填充率只能用来区分「完全空白」与「有内容」，不能用来判断页面是否损坏**；
空态页天然低填充。后续判定一律以截图内容为准、填充率仅作辅助。

### 13.4 本轮可判条目

| 编号 | 结果 | 实际现象 | 截图 |
|---|---|---|---|
| SHELL-1 | **通过** | 12 项逐个点击：侧栏高亮与页头标题正确跟随；各页顶部无空白带（firstY=60）；底部无占位块；应用页内容区已有内容 | `V12-*` 全系列 |
| SHELL-2 | **通过** | 点应用分组项切到该应用 Providers 页，页头变应用名、副标题「供应商」、内容区呈现 tab + 添加/导入 + 空态文案 | `V12-claude.png`、`V12-step1-codex.png` |
| SHELL-3 | **通过**（依据已恢复完整） | 第 12.1 节因缺陷 E 收窄的那条依据现已解除：经底栏与应用槽位的来回切换均正确，无卡死无崩溃 | `V12-step1/step2` 系列 |
| 缺陷 E | **通过** | 见 13.1 | 同上 |
| APP-\*（应用页） | 阻塞解除，待逐条测 | 应用页现可渲染，PROV-* 系列不再挂起 | `V12-claude.png` |

### 13.5 apps 页新功能观察（CLI 面板，§10 A11–A18 相关）

应用页现在渲染 **14 个应用卡片**（Claude、Claude Desktop、Codex、Gemini、Grok Build、
OpenCode、OpenClaw、Hermes、Pi、MiniMax Code、Kimi、DSH 等），每卡含：
应用名 + 英文 id、能力标签（提示词 · MCP · Skills / 桌面版 / MCP）、
「侧栏中」状态徽标、以及部分卡片的「管理」按钮。
**未安装的 app 正确显示「未安装」**（DSH 卡片可见此标记）。
这说明 §10 的 CLI 安装面板相关功能已进入本构建。逐条 A11–A18 将在下一轮按
安全红线执行（只验到确认框即取消）。
证据：`V12-apps.png`。

### 13.6 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮全部操作在 v1200 + 隔离 HOME + 项目 qml 树下进行。未改任何源码/QML/脚本/构建产物。


## 14. 第十轮（13:0x–13:2x）：v1200 六项复测 + §14 会话正文搜索 + A 路包核对

构建：`<临时目录>\ui-verify-bin\v1200\cc-switch-host.exe`（MD5 691cd983…）。
A 路包：`dist\cc-switch-prismqml-v0.1.0\`（exe 11:00，与 v1200 同批）。

### 14.1 六项复测结果

| # | 项目 | 结果 | 证据 |
|---|---|---|---|
| 1 | **缺陷 E 本体** | **通过** | 从 Codex 应用槽位点底栏「设置」**直达设置页**（66.59% 填充），不再弹回 Claude。对照第 12 节记录的 v0620 行为（同序列弹回、0.61%） |
| 2 | **SHELL-1 / SHELL-2** | **通过** | 12 项逐个点击：侧栏高亮与页头正确跟随；各页顶部无空白带（firstY=60）；底部占位块全部消失；应用页内容区已有完整 ProvidersPage |
| 3 | **PROV-\* 全系列** | 阻塞解除 | 应用页现可渲染（tab 四项 + 添加/导入按钮 + 空态文案「还没有供应商 / 可点「添加」新建，或「导入默认配置」把现有配置导入。」）。逐条判定留待下一轮 |
| 4 | §10 的 19 条 | 部分完成 | apps 页 CLI 面板已存在（见 14.3），逐条 A11–A18 按安全红线待测 |
| 5 | 插件 7 应用空态 | **仍未复现** | v1200 插件页仍只有 claude/codex 两个 tab（与第 9 节结论一致），未出现「CLI 未安装」整页空态 |
| 6 | MCP-3 的 Toast | 待复核 | 本轮未重跑该条 |

### 14.2 §14 会话页正文搜索 H1–H4：**H1 通过，H2–H4 因输入通路受阻未判**

按 §14.1 的指引在隔离 HOME 写了真 jsonl：
`<CC_SWITCH_TEST_HOME>\.claude\projects\manual-test-hits\manual-hits.jsonl`
（UTF-8 **无 BOM**、三行、`重构`×2 + `测试`×1，逐字节校验首三字节为 `{"t` 确认无 BOM）。

**顺序照 §14.1b 执行**：先写文件 → 进会话页 → 点刷新使列表加载 → 再开「搜索消息正文」开关。

| 编号 | 结果 | 实际现象 |
|---|---|---|
| **H1** | **通过** | 点「搜索消息正文」后按钮文案**追加了 `●` 标记**（截图可见「搜索消息正文 ●」），页面不炸不白屏，列表保持完整六行。这是修复前最先会炸的一步（`toggleContentSearch` 后列表重排、每个 row 重算 `_hit`），现已稳过 |
| H2 | **未判（输入通路受阻）** | 见 14.4 |
| H3 | **未判** | 依赖 H2 显示摘录后才能验额外摘录按钮 |
| H4 | **未判** | 依赖 H2 |

另记一条运行期告警（非阻塞）：开启开关时 `SessionsPage.qml:1290 TypeError:
Cannot read property 'text' of null` 出现多次。不影响 H1 判定（页面与列表均正常），
但建议交会话页归属会话看一眼。

### 14.3 apps 页 CLI 面板已进入本构建（新功能观察）

应用页现渲染 **14 个应用卡片**：Claude、Claude Desktop、Codex、Gemini、Grok Build、
OpenCode、OpenClaw、Hermes、Pi、MiniMax Code、Kimi、DSH 等。每卡含应用名 + 英文 id、
能力标签（提示词 · MCP · Skills / 桌面版 / MCP）、「侧栏中」状态徽标、
部分卡的「管理」按钮。**未安装的 app 正确显示「未安装」**（DSH 卡片可见）。
⇒ §10 的 A11–A18/K2 相关功能确已在 v1200 内，可在下一轮按安全红线逐条测。
证据：`V12-apps.png`。

### 14.4 新的工具边界：文本输入通路不通（重要，影响后续所有输入类条目）

H2 需要往搜索框输入中文，我试了**三条通路全部失败**：

| 通路 | 做法 | 结果 |
|---|---|---|
| ① KEYEVENTF_UNICODE | SendInput 发 `type=1, data=码点, KEYEVENTF_UNICODE` | 搜索框获焦（出现光标与蓝色下边框），但**字符不进** |
| ② 虚拟键码 | 逐字符 press_vk（ASCII 验证用 `test123`） | **同样不进**——连 ASCII 都失败，排除"只是中文/输入法问题" |
| ③ 剪贴板粘贴 | GlobalAlloc CF_UNICODETEXT + SetClipboardData，Ctrl+A 后 Ctrl+V | **仍不进**（框内只有光标） |

对照：**鼠标点击与快捷键驱动侧栏是有效的**（前面几十次切页都成功），
失败的只有「往 TextInput/TextField 里打字」这一类。
推测方向（未证实，如实标注）：Qt Quick 控件可能需要真正的按键扫描码或
IMM/TSF 输入法上下文事件，而 `SendInput` 的合成事件在 frameless Qt 窗口里
到不了文本控件的焦点链。**这条没有证据区分是注入方式问题还是 Qt 侧问题**，故只报现象。

⇒ **影响范围**：所有需要打字的条目都判不了——包括 H2/H3/H4、
PRMPT-4/5（名称留空校验、填表保存）、SET-25/26（手改配置目录路径）、
以及任何表单填写类条目。这些将记「阻塞：输入通路」。
**鼠标可达的条目不受影响**（开关、按钮、tab、确认框、下拉选择均可验）。

### 14.5 A 路便携包核对（指挥官要求的差异报告）

对 `dist\cc-switch-prismqml-v0.1.0\qml\` 与项目 `qml\` 做 MD5 逐文件比对：

| 指标 | 第 3 节（旧包，03:2x 测） | 本轮（新包，11:00） |
|---|---|---|
| 包内文件数 | 4922 | **4933** |
| 项目树文件数 | 83 | 89 |
| 仅存在于包内 | 4844（几乎全是 PrismQML 控件库与 Qt QML 模块，属正常自带） | 4844（同） |
| **仅存在于项目树（包内缺）** | **5**（SkillImportDialog、SkillRepoDialog、RequestDetailDialog、AppEvents、contentSearch.js） | **0** ✅ |
| **共有但内容不同** | **33** | **1**（仅 `README.md`） |

⇒ **我在第 4.5c 节报的「包内缺 5 个文件」已完全解决**：新包把项目 qml 树的
89 个文件全部收进去了，且内容一致。唯一残留差异是 `README.md`
（文档文件，不影响运行；包内可能是打包时点更早的版本）。
另外包内 exe 时间戳 11:00、大小 51990016 字节，与 v1200 host exe 同批构建。

⇒ 这同时意味着 **A 路此前所有「N/A（包内无此功能）」的判定基础已经改变**：
新包含有 v1200 的全部功能。A 路抽测（启动外观、逐页切换、托盘面板、
一项写操作、一项系统对话框取消）可以按指挥官列的五项执行。

### 14.6 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮新增写入仅一处，且落在隔离 HOME 内：
`…\cc-switch-ui-verify\home\.claude\projects\manual-test-hits\manual-hits.jsonl`（§14.1 要求）。
未改任何源码/QML/脚本/构建产物。


## 15. 第十一轮（13:3x）：第四条输入通路成功 + 阻塞条目清单

指挥官裁决：只试一次、限 30 分钟，用 UI Automation 找搜索框看是否支持 ValuePattern；
不成即停、不再试第五条路。**已照此执行。**

### 15.1 第四条路结果：**输入成功，但 QML 侧未响应**

| 步骤 | 结果 |
|---|---|
| UIA 枚举应用窗口子树 | `class=FramelessWindowCore_QMLTYPE_150`，**descendants 只有 2 个**：一个 `ControlType.Edit`（支持 Invoke+Value+TextPattern）、一个 `ControlType.Group`（Invoke+Value） |
| Edit 元素几何 | rect=(1932,459,220,25) —— 与搜索框位置吻合 |
| `ValuePattern.SetValue("重构")` | **调用成功无异常**；截图确认**搜索框内真的显示出「重构」二字并带光标**（`probe-uia-result.png`） |
| 脚本内回读 `$e.Current.Value` | 仍返回空串 `[]`（写入后 1.8 s 读取） |
| **列表是否触发搜索** | **没有**。六行会话原样保留，未出现「正文：…」副行，也未过滤 |

⇒ 判定：**值进了控件的视觉层，但没有传导到 QML 的 `text` 属性/`onTextChanged`**，
故防抖搜索未被触发。这与前三条通路的失败点不同——那三条连字符都进不去，
这一条能把字显示出来却叫不动 QML 逻辑。属指挥官预设的两种停止条件中的第二种
（"设了值但 QML 的 text/onTextChanged 没反应"），**按裁决就此止步，不试第五条路**。

补充一条对后续有用的观察：该应用的 UIA 树**极浅**（整窗只有 2 个后代元素）。
这说明 PrismQML 控件几乎没有暴露无障碍层——不只是文本框，
**Button/Toggle/ComboBox 等大概率也不可通过 UIA 按名定位与 Invoke**。
因此即便 SetValue 打通了值传导，UIA 路线对绝大多数交互条目仍然帮不上忙。

### 15.2 阻塞条目集中清单（待用户手动补测）

以下条目因「值能进控件、QML 逻辑不被触发」而判不了，全部需要人工点击输入：

| 编号 | 要点哪里 / 输入什么 | 预期什么 |
|---|---|---|
| H2 | 会话页搜索框输入 `重构`，等 ≥300ms | 该会话行下出现「正文：<摘录>」副行，「重构」二字加粗高亮，显示「2 条命中」后缀 |
| H3 | 在 H2 基础上观察该行第 2、3 条摘录 | 出现可点的额外摘录按钮，点开进入会话详情（修复前此处 `_extraSnippets.length` 取 undefined 会炸） |
| H4 | 清空搜索框 | 副行立即消失、列表回到无副行状态、不残留旧命中 |
| PRMPT-4 | 提示词页「添加提示词」→ 名称留空保存 | 「名称必填」红字，对话框不关 |
| PRMPT-5 | 填 name/description/content 后保存 | 成功、对话框关闭、列表出现新条目 |
| PRMPT-6 | 编辑已有条目 | （附录条目，可选） |
| SET-25 | 「存储位置」手改路径 | 手改后才出现「保存」按钮 |
| SET-26 | 同上，点「保存」 | 弹重启提示 |
| SKILL-20/21/22 | Skills 仓库管理表单填 URL / owner-name / 勾选停用 | URL 校验红字、添加成功语义、副行改「已停用，不参与发现」 |
| SKILL-25 | 访问令牌区读写 | 写与删的行为 |
| SET-38/39 | 全局代理地址输入框 | 改后保存、清空点「清除」 |

**鼠标可达、不受此阻塞的条目**照常继续：开关、按钮、tab、下拉选择、确认框。

### 15.3 README.md 差异的说明（照指挥官指示记一笔）

第 14.5 节报告的「共有但内容不同：仅 README.md」，成因是 shell 在 13:01 打包之后
又改了该文件。**不影响运行**，仅记录。

### 15.4 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮只读 + 一次剪贴板写入（系统剪贴板，非文件）。未改任何源码/QML/脚本/构建产物。


## 16. 第十二轮（13:4x）：Providers 页逐条（鼠标可达部分）

### 16.1 PROV-2：**失败**——侧栏应用槽位与页内 tab 不同步

从侧栏点「Codex」进入应用页后：

| 观察点 | 实际 |
|---|---|
| 页头 | **正确**变为「Codex · 供应商」 |
| 侧栏高亮 | **正确**落在 Codex |
| 页内 tab 高亮 | **仍停在 Claude**（下划线在 Claude 下方） |

⇒ 同一页面的三个状态源里，**页内 tab 没有跟随侧栏选择**。
手动点页内「Codex」tab 可以切过去（截图 `PROV-codex-tab-click.png` 确认 Codex 高亮、
下划线移动），说明 tab 本身可点，只是**不与侧栏 currentKey 联动**。
影响：用户从侧栏进 Codex 时看到的是 Claude 的供应商列表，容易误判数据错乱。
建议交 providers/providers 会话核对 `ProvidersPage.currentApp` 与外壳 `currentKey`
的同步关系。证据：`PROV-codex-page.png`。

### 16.2 PROV-11：**部分通过**——提示出现但列表未刷新

点「导入默认配置」后：

| 观察点 | 结果 |
|---|---|
| 提示 | ✅ 页面顶部出现「**已导入默认配置**」文字 |
| 列表 | ❌ 仍显示「还没有供应商」+「可点「添加」新建，或「导入默认配置」把现有配置导入。」 |

⇒ 命令确实执行并回了结果（否则不会有提示文案），但**导入后的列表刷新没生效**，
提示与列表内容自相矛盾。清单要求是「提示结果**并刷新列表**」，后半截未达成。
建议一并交 providers 会话（可能与 PROV-17 的 configImported 跨页刷新同源）。
证据：`PROV-11-import.png`。

### 16.3 PROV-1 / PROV-3…10 的状态

隔离 HOME 内无任何供应商数据，故：

| 编号 | 状态 | 原因 |
|---|---|---|
| PROV-1 | **部分可判** | 空态渲染正确（「还没有供应商」+ 指引文案 + 添加/导入两枚按钮齐备），但「使用中徽标唯一」「删除禁用并给原因」需有数据才能验 |
| PROV-2 | **失败** | 见 16.1 |
| PROV-3 | **阻塞：无数据** | 无任何供应商项可切换 |
| PROV-4 / 5 / 8 | **阻塞：输入通路** | 需要填名称等文本字段（见 15.2 清单） |
| PROV-9 | **阻塞：无数据** | 上移/下移需 ≥2 项 |
| PROV-10 | **阻塞：无数据** | 删除需有非使用中项 |
| PROV-11 | **部分通过** | 见 16.2 |

⇒ Providers 页要完整验收，需要两个前置：**①先造出供应商数据**（可通过
「导入默认配置」修好刷新后自动获得，或手工添加），**②打通文本输入**。
建议指挥官安排：先让 providers 会话修好 PROV-11 的列表刷新，我再重跑一轮即可覆盖大半。

### 16.4 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮点击「导入默认配置」的写入落在隔离 HOME 内。未改任何源码/QML/脚本/构建产物。


## 17. 第十三轮（13:5x）：插件页两处更正的复测

指挥官两条更正均已核实并复测。

### 17.1 更正① 确认成立：**「两个 tab」是视图切换，7 个应用在应用下拉框里**

我第 9 节把「claude / codex」当成应用 tab 是**误读**——那两个其实是**视图/筛选控件**，
真正的应用选择在旁边的 ComboBox 里。源码佐证（`PluginsPage.qml`）：

| 位置 | 内容 |
|---|---|
| :475 / :483 / :496 | 三个 `Fluent.Button`＝三个**视图**：已安装（计数）、发现（计数）、市场（受 `supports(appType,"marketplaces")` 门控） |
| :552-566 | `Fluent.ComboBox id: appPicker`，model 来自 `PluginApps.pluginApps`，`onActivated` 里换 `appType` + 清搜索 + 回 installed 视图 + `reload()` |

**实测下拉框内容（截图 `PL-combo-open.png`）：7 个应用齐全，与更正完全一致**——
Claude Code、Codex、Grok Build、OpenClaw、Pi、MiniMax Code、Antigravity。

同时页面顶部工具栏也与更正吻合：「已安装 · 3」「发现 · 3」「市场」三枚视图按钮 +
搜索框 + 「3 个插件」计数 + 应用下拉框 + 「重试」按钮；每个插件行多了**「更新」按钮**
（此前几轮只见到「卸载」，说明本版新增了更新入口）。
证据：`probe-plug-topbar.png`、`probe-plug-mid.png`、`PL-combo-open.png`。

### 17.2 「CLI 未安装」整页空态：**未能验证（下拉项点不动）**

按更正的方法逐个选中应用，但**下拉里的项目点不中**：

| 尝试 | 结果 |
|---|---|
| 第一次展开后连续点 5 个不同项 | 五张截图填充率**完全相同（31.3%）**，下拉值始终停在「Claude Code」——判定为每次点击都把下拉关掉了，后续点击落在已收起的区域 |
| 改为「每选一项前重新展开一次」再试五个 | **同样无效**，值仍是「Claude Code」 |

⇒ 与第 15.1 节的文本输入受阻**同源**：合成鼠标/键盘事件能驱动主窗内的常规按钮
（前面几十次切页、开关、确认框都成功），但**打不进弹出层（popup/overlay）里的列表项**。
推测 Qt Quick 的 Popup 是独立窗口或 overlay 层，我的坐标换算基于主窗 frame，
落点可能偏到弹层之外。**这条没有进一步证据，如实标注为未查清。**

⇒ **「CLI 未安装」空态判 N/A（工具受限）**，需人工点开下拉逐个选。
已加入待补测清单（见 17.4）。

### 17.3 更正② 确认：SessionsPage:1290 TypeError

该条已由 providers 修好（项目 qml 树）并有 10 条回归冒烟。
我在第 14.2 节记录的 `SessionsPage.qml:1290 TypeError: Cannot read property 'text' of null`
是在**修复前**那一轮观察到的；本轮（B 路跑项目 qml 树）**未再出现该报错**，
与"已修好"一致。A 路包（13:01 打包）不含此修复，撞到属预期——已记一笔。

### 17.4 待人工补测清单（累计，供用户回来一次补完）

| 编号 | 要点哪里 / 输入什么 | 预期什么 | 阻塞原因 |
|---|---|---|---|
| H2 | 会话页搜索框输入 `重构`，等 ≥300ms | 「正文：<摘录>」副行、「重构」高亮、「2 条命中」后缀 | 输入通路 |
| H3 | 在 H2 基础上点额外摘录按钮 | 打开会话详情，不炸 | 输入通路 |
| H4 | 清空搜索框 | 副行立即消失、无残留 | 输入通路 |
| PLUG-\*（7 应用空态） | 插件页应用下拉逐个选中 grokbuild/openclaw/pi/mcode/agy | 整页换成「CLI 未安装」标题+正文+重试按钮；与红色读取失败块互斥 | 弹层点不中 |
| PROV-4/5/8 | Providers 添加/编辑表单填名称等 | 名称必填红字、保存成功、列表出现/更新 | 输入通路 |
| PRMPT-4/5/6 | 提示词表单 | 名称必填校验、保存成功列表出现、编辑已有 | 输入通路 |
| SET-25/26 | 手改配置目录路径并保存 | 手改后才出「保存」、保存弹重启提示 | 输入通路 |
| SKILL-20/21/22 | 仓库管理表单填 URL / owner-name / 勾选停用 | URL 校验、添加语义、副行改「已停用，不参与发现」 | 输入通路 |
| SKILL-25 | 访问令牌区读写 | 写与删行为 | 输入通路 |
| SET-38/39 | 全局代理地址输入框 | 改后保存、清空点清除 | 输入通路 |

### 17.5 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮只读与截图（下拉点击均未改变数据）。未改任何源码/QML/脚本/构建产物。


## 18. ⚠ 数据来源更正（指挥官 14:0x 告知 + 本会话独立取证）

### 18.1 结论先行

**真机运行下各页面一直走 mock 假数据**，不是真实后端。
`api.js` 是共享 JS 库、访问不到宿主注入的 backend，故 `_probeBackend()` 恒假、
所有命令落到 `registerMock` 注册的处理器上。**shell 正在修，修好前暂停新的功能判定。**

### 18.2 本会话的独立取证（不依赖转述）

| 证据 | 内容 |
|---|---|
| **运行期日志直接印证** | 早期一轮启动的 stderr 里有：`qml: api.js: 无 backend 上下文，走 mock；命令 get_skills_migration_result 未注册 mock，将 reject。` ——这是应用自己打印的，不是我推测的 |
| 源码路径 | `qml/lib/api.js:63 _probeBackend()` → `:40 _hasBackend()` 用 `typeof backend !== "undefined"` 探测；`:111` `if (!_probeBackend())` 进 mock 分支。注释 :13 写明「mock 仅当 backend 上下文不存在时生效」 |
| 数值可对上 fixture | 我在 USAG-1/5/9 报的「Claude Official」「288 / $6.24…」与 `qml/pages/usage/mock.js:158/195/208` 的 providerName fixture 一致；汇总数值由 :81-82 `totalRequests/totalCost` 与 :113-115 `requestCount/totalCost/totalTokens` 生成 |
| 旁证 | providers 页那条 `_unreadable used before declaration` 告警来自 `providers/mock.js:183`，说明该页同样在跑 mock |

⇒ 指挥官的判断成立，且**我此前几轮的截图里其实已有线索**（那条 mock.js 告警），
我当时把它当作无害噪音记下了，没有联想到"整页数据都是假的"。这是一处判读疏漏。

### 18.3 受影响判定的重新标注

**需要改标为「基于 mock 数据，待真实后端复测」的条目**（凡结论依赖具体数据内容的）：

| 编号 | 原判定 | 新标注 |
|---|---|---|
| USAG-1 | 通过 | 布局与字段完整性通过；**具体数值（360 / $7.7929 / 27.5% 等）来自 mock** |
| USAG-2 | 通过 | 图表渲染通过；**曲线形态与刻度来自 mock 序列** |
| USAG-3 | 通过 | 定价表结构通过；**条目（Claude Sonnet 4.5 / GPT-5.2 / gemini-4-hydrogen）来自 mock** |
| USAG-4 / 5 | 通过 | 区块存在与联动逻辑通过；**数值来自 mock** |
| USAG-9 | 通过 | **「三者同时刷新」这一行为本身成立**（三个区块确实同时变化），但变化后的数值来自 mock |
| 时间预设 | 通过 | 同上——重取行为成立，数值来自 mock |
| SES-1 / 2 | 通过 | 控件与空态文案通过；**列表六条会话来自 mock fixture**（非我写的 jsonl，见 18.4） |
| AUTH-1 / 2 | 通过 | 平台 tab 与按钮通过；**「carol@example.com」等账号信息来自 mock** |
| MCP-1 / 2 / 3 | 通过 | 控件与开关行为通过；**两条 MCP 条目（时间查询 / Fetch HTTP）与启用状态来自 mock** |
| PLUG-1 / 2 / 4 / 5 / 7 | 通过 | 控件、计数一致性、确认框行为通过；**三条插件与版本号来自 mock** |
| PRMPT-1/2/3、SKILL-1/2 | 通过 | 结构与空态文案通过；数据来自 mock |
| APP-\*（应用页 14 卡片） | 观察 | **卡片清单来自 mock/apps fixture** |

**保持原判、不受影响的条目**（只验布局/导航/外壳行为，与数据无关）：

| 编号 | 判定 | 为什么不受影响 |
|---|---|---|
| SHELL-1 / 2 / 3 / 7 | 通过 | 验的是切页、高亮跟随、页头标题、初始选中——全部是外壳行为 |
| 缺陷 A / B / E | 已解除 | 验的是占位块有无、内容区是否填充、底栏导航是否弹回——布局与路由层面 |
| MCP-3 的持久化部分 | 通过 | 跨页返回后状态不回弹，验的是前端状态保持，与数据来源无关 |
| PLUG-5 的确认框行为 | 通过 | 模态、背景变暗、标题含名称、取消无副作用——纯 UI 行为 |
| USAG-9 的「三者同时刷新」**行为** | 通过 | 三个区块同时变化这个事实成立（数值是假的，但"同时"是真的） |
| §14 H1 | 通过 | 验的是开关标记 `●` 出现且页面不炸——不依赖数据 |
| A 路包文件差异核对 | 成立 | MD5 逐文件比对，与运行时数据无关 |

### 18.4 一处连带更正：我写的 jsonl 可能根本没被读到

第 14 节我按 §14.1 往 `<隔离HOME>\.claude\projects\manual-test-hits\manual-hits.jsonl`
写了三行真 jsonl，并在刷新后看到列表出现六条会话。
**现在回头看，那六条很可能全是 mock fixture**（重构登录模块 / 修复构建脚本 /
Codex 联调会话 / s-4 / Copilot 原生会话 / Antigravity 桌面端会话——
这些标题与 `sessions/mock.js` 的样本一致，而我写的目录名是 `manual-test-hits`、
并未出现在列表里）。⇒ H1 的「列表保持完整六行」判据仍成立（页面没炸），
但**不能用它证明 jsonl 被索引收录**。H2–H4 的阻塞原因除输入通路外，
现在还多一条：**数据源本身就不是我写的那份**。

### 18.5 写操作隔离结论：**仍然成立，且更强**

指挥官要求照实写这一点。既然各页走的是 mock：

- 我的所有"写"操作（MCP 开关、插件启停、导入默认配置、拨动设置项）
  **连真实数据库都没碰到**——mock 处理器只在内存里改状态，不落盘到
  `%USERPROFILE%\.cc-switch`，也不写 npm 前缀或 Codex 配置。
- 因此隔离复核的结论不仅成立，而且比原先以为的更宽松：
  **用户真实数据目录全程零写入**，唯一落盘的只有我按 §14.1 主动写的那个 jsonl
  （在隔离 HOME 内）。
- 反过来说：**持久化类判定要打折**。我在 MCP-3 报的「跨页持久化」严格讲只是
  「同一进程内的前端状态保持」，进程重启后是否真落盘、以及真实后端下是否持久，
  **尚未验证**。这条已在 18.3 表格里标注为"验的是前端状态保持"。

### 18.6 当前动作

按指令**暂停新的功能判定**，等修好 api.js 的新 exe 通知。
待人工补测清单（17.4）保留不变。下一轮拿到新 exe 后需重跑的条目以 18.3 第一张表为准。


## 19. 第十四轮（15:5x）：§10 CLI 安装面板（A11–A13）——发现两个新缺陷

按指挥官「继续做不依赖后端数据的条目」执行。构建仍为 v1200（B 路，项目 qml 树）。
安全红线未触发：本轮只做了只读展开与点击「管理」，未点任何确认/升级/卸载。

### 19.1 A11–A13：**失败**——面板能展开，但内容是坏的

在 apps 页点 Claude 卡片的「管理」后，CLI 安装面板确实展开了，
但呈现如下（截图 `A11-manage-claude3.png`，放大件 `probe-cli-panel-zoom.png`）：

| 观察点 | 实际 | 判定 |
|---|---|---|
| 面板标题 | **`undefined`** ——直接把这个 JS 值渲染成了标题文字 | ❌ 缺陷 F |
| 「刷新」「检查更新」两枚按钮 | 存在且可点 | ✅ |
| 错误条 1（红字） | 「读取安装列表失败：参数解析失败: invalid type: null, expected a string」 | ❌ 缺陷 G |
| 错误条 2 | 「检查更新失败，请稍后重试。 参数解析失败: invalid type: null, expected a string」 | ❌ 缺陷 G |
| 错误条 3 | 「检查更新失败，请稍后重试。 参数解析失败: missing field `tool`」 | ❌ 缺陷 G |
| 「默认 / 已禁用」标记、多处安装分流 | **完全看不到**——被三条错误取代 | 无法验（A11 的核心判定点） |

**缺陷 F（中）｜面板标题渲染成 `undefined`。**
标题位应显示应用名或工具名，实际显示字面量 `undefined`。
这是典型的"取了一个不存在的属性并直接插值"，属前端拼装缺陷，
与后端数据无关 ⇒ **不受第 18 节 mock 更正影响，是真实缺陷**。
建议交 apps/providers 会话查 `CliInstallSection` 的标题绑定。

**缺陷 G（中）｜三条参数解析错误同时刷出，面板不可用。**
两条 `invalid type: null, expected a string` + 一条 ``missing field `tool```。
这三条是**后端反序列化层**的报错（serde 风格措辞），说明 QML 传过去的参数里
有字段为 null 或缺失。注意其中 ``missing field `tool` `` 指明缺的是 `tool` 字段。
⇒ 面板打开即三连错，用户看到的是错误堆叠而不是安装列表，
A11–A13 要求的「多处安装有默认/已禁用标记」等判定点全部无从观察。
**这条可能与第 18 节的 api.js/backend 接线问题同源**（mock 下参数形状不对），
故标注为"待真实后端复测才能定责"，但它**至少证明前端没有对失败态做兜底**——
三条错误原文直接堆给用户，没有任何降级 UI。

### 19.2 顺带确认：A11–A18 功能确已在 v1200 内

面板本身能展开、有两枚操作按钮、有错误态渲染路径 ⇒ CLI 安装面板功能已接入本构建，
不是"功能缺失"。坏的是内容与参数传递。

### 19.3 §10 其余条目的前置状态

| 条目 | 状态 |
|---|---|
| P22–P26（Codex 提示条） | 需在 Providers 页 Codex tab 制造 staleClients；mock 下可由 fixture 注入，但当前 Providers 页无供应商数据 ⇒ **待数据** |
| P27–P29（重启桌面版按钮） | P28 按裁决记 N/A；P27/P29 需先有可见提示条 ⇒ **连带 P22–P26 阻塞** |
| A14–A16（偏好写） | 需面板正常渲染才能选「默认/自动/启用」 ⇒ **被缺陷 F/G 阻塞** |
| K2 版本与更新提示 | 需网络 + registry 可达；当前三条错误里已含「检查更新失败」 ⇒ **被缺陷 G 阻塞** |
| K2R 升级确认（🗡） | 需有新版本才可点到「升级」 ⇒ **被缺陷 G 阻塞** |
| K2 卸载候选（🗡） | 同上 |
| K2 降级分支 | 需 probe 失败场景——当前恰好处于失败态，但缺单处/多处安装的区分 ⇒ **部分可验，待面板修好** |
| A18/K2-门禁 | 跑 `node _scratch/smoke-cli-k2.mjs`（90 条断言），属仓内脚本，不在本轮 UI 范围 |

⇒ §10 十九条里，本轮真正推进的是 A11–A13 这一组，结论是失败（两个新缺陷）。
其余大部分被同一组缺陷或数据前置卡住。**建议先修 F/G 再回来批量验。**

### 19.4 隔离复核

`%USERPROFILE%\.cc-switch` 最新条目仍为 **2026-12-22T16:00:28.56**。
本轮只点击了「管理」展开面板（只读），未点确认/升级/卸载，未触 `.cc-switch` 以外目录。
未改任何源码/QML/脚本/构建产物。


## 20. 用户直评 + 两项核查（2026-12-25 傍晚）

用户在真实窗口前亲自看了一眼，原话：**「只能说现在布局就是一坨答辩。而且我怀疑组件
全是手搓完全没有用 PrismQML 封装的组件」**（附截图＝第 19 节那个坏掉的 CLI 面板）。
据此做了两项核查。

### 20.1 核查一：「组件全是手搓」——**不成立，但用户的观感有实据**

逐文件统计（`qml/` 全树 44 个 qml）：

| 指标 | 实测 |
|---|---|
| 未 `import PrismQML` 的 qml 文件 | **0 个**——每个页面文件都导入了 Fluent |
| `Fluent.` 引用总数 | **1336 处**，分布在 42/44 个文件 |
| 裸 `Text {}`（pages 下） | **0 处** |
| 裸 `Rectangle {}`（pages 下合计） | 24 处（多为卡片底/分隔条等容器衬底） |
| `Fluent.Label` / `Fluent.Button` | 283 / 88 处 |

⇒ **文字与按钮几乎全部走的是 PrismQML 封装**（Label 283 vs 裸 Text 0），
"完全没用封装"不成立。**但观感为什么像手搓？** 三条实据：

1. **只用了 token、没用心智模型**：大量代码只取 `Fluent.Enums.spacing/radius/textColor`
   这类设计 token，然后自己在 `Rectangle + ColumnLayout` 上手拼视觉结构
   ——等价于"用 Fluent 的颜料画画，没用 Fluent 的家具"。
2. **布局确实乱**（与用户"答辩"评价吻合的具体项）：
   - 各页内容整体下沉约 480px（顶部大片空白，第 8.2 节已记）；
   - 真实页底部叠占位块（缺陷 A，v1200 已修但用户看的这版可能未含）；
   - CLI 面板里三行错误文案无层级地堆叠、标题 `undefined`、面板边界与卡片错位；
   - MCP 页末枚按钮被右缘裁切。
3. **错误态没有兜底 UI**：失败时把 serde 原文直接糊上去（缺陷 G），
   视觉上一片红字灰字混杂，加重"没设计过"的印象。

⇒ 给后续会话的建议：问题不在"没用 PrismQML"，在**用了 token 但没有按
PrismQML 的复合控件语义组织页面**（该用 Card/CardHeader/InfoBar/ErrorBar
的地方用了裸容器+手排文字）。修布局时应优先换成语义控件而非继续调坐标。

### 20.2 核查二：缺陷 F（标题 undefined）的根因已定位到具体行

链路读完（未改代码）：

```
AppsPage.qml:449   tool: page.toolIdOf(card.app.id)      ← 传入 tool
CliInstallSection.qml:33   required property string tool
CliInstallSection.qml:585  text: CliInstall.toolDisplayName(col.tool)
cliInstall.js:90-93   toolDisplayName(tool) {
                          var name = TOOL_DISPLAY_NAMES[String(tool)];
                          return name === undefined ? String(tool) : name; }
```

`toolIdOf("claude")` 返回 `"claude"`（AppsPage.qml:154-162，非 desktop/qoder 分支
直接 `return appId`），而 `TOOL_DISPLAY_NAMES.claude = "Claude Code"` 存在 ⇒
**这条链本身应该显示「Claude Code」而不是 undefined**。
所以 undefined 不是来自标题绑定，而是更可能是 **`col.tool` 根本没绑上**
（CliInstallSection 实例化时机早于 `installPanels[card.app.id]===true` 的赋值、
或 v1200 那处「card.toolId → toolIdOf」修复只进了项目树而用户看的是旧包）。
⇒ 维持第 19 节判定不变（标题渲染 undefined），但**责任落点从"标题绑定写错"
修正为"tool 属性未就绪"**，请 apps/providers 会话按此线索查
`visible: page.installPanels[...]` 与 `required property` 的求值时序。
连带证据：同一面板的三条 serde 错误（缺陷 G）也都指向参数为 null——
**与 tool 未就绪是同一个因**（tool 为空 ⇒ 组参数时字段缺失 ⇒
`missing field 'tool'` / `invalid type: null`）。两个缺陷大概率同源，修一处可能一起好。

### 20.3 本轮无新增点击判定

用户直评针对的是第 19 节同一画面，故不重复截图判条目；
§20.2 是纯源码链路核查（遵守"不改代码"约束）。


## 21. 缺陷 F/G 根因确认与修复（16:xx，apps 会话派单执行）

### 21.1 §20.2 的两个猜测都被证伪，真因是第三种

§20.2 推测 undefined「来自 `col.tool` 没绑上」，候选是①实例化时序早于赋值、
②v1200 修复只进项目树而用户看旧包。**两者都不是**。真机探针取证（临时
`console.warn` 打在 `load()`/`loadVersions()` 请求点，跑完即删）：

```
__PROBE2__ loadList col.tool=[undefined] type=undefined sectionTool=[claude]
__PROBE2__ loadVersions col.tool=[undefined] type=undefined sectionTool=[claude] visible=false
```

同一时刻 `section.tool` 已经是 `"claude"`（字符串正确），而所有请求点读的是
`col.tool` —— **`col` 上根本没有 `tool` 成员**。根因是 v1200 把 CliInstallSection
里的 `section.` 全局重命名为 `col.` 时**过度替换**：`required property string tool`
声明在**根 id `section`**（CliInstallSection.qml:33）上，而 27 处读取被改成了
`col.tool`，内层 `ColumnLayout { id: col }` 从未声明过 `tool` ⇒ 全部读到 undefined。

⇒ 既不是时序问题，也不是旧包问题，而是**单一代码缺陷**。它同时解释 F（标题）与 G
（三条 serde 错误），印证了 §20.2「两个缺陷大概率同源」的预判，只是根因落点是
「成员前缀写错帧」而非「属性未就绪」。

### 21.2 修复（红线 22：不改任何其他行为）

27 处 `col.tool` → `section.tool`（真值所在帧）。逐点见 git 前镜像
`_scratch/CliInstallSection.prefix-backup.qml`。除该重命名外**不动任何逻辑**：
标题绑定、`.then` 内的匹配判定、各请求参数构造都保持原样，只把它们读的工具 id
从错误帧换回声明所在的根对象。serde 原文直接糊在错误条上的呈现（§20.1 记的观感）**
按派单要求维持不变**，留作后续 PrismQML InfoBar 语义定稿时的统一 redesign 项。

### 21.3 三重独立证据

1. **静态门禁抓到了这一类**：`tools/check-qml-scope.mjs` 的 `PROP_DECL_RE` 旧式尾部
   要求 `(?=[:=])`，于是**无初值的裸声明**（`required property string tool`，QML 合法
   且无 `:`/`=`）整条漏登记 ⇒ 该门禁此前对本类缺陷报 0 违规（盲区）。收紧为尾边界
   `(?![\w$.])` 后，控制组 `_scratch/gate-control/Ctl.qml`（根 `required property
   string tool`＋内层引用 `col.tool`）立即被点出「tool 声明@:5 宿主=section 被 col 引用」，
   修好的真实文件仍 0 违规。**门禁自身补上了这条漏网之鱼。**
2. **qmllint 交叉印证**：对修复前镜像跑 qmllint，每一处 `col.tool` 都报
   `Member "tool" not found on type "ColumnLayout" [missing-property]`；修复后这些警告
   全部消失，且未引入任何新警告（`section.tool` 因是根上声明的 required property 而正常解析）。
3. **真机连线取证（红线 16）**：v1310 exe + 真实后端 + 隔离 `CC_SWITCH_TEST_HOME`，
   route-smoke 逐张卡片驱动安装面板，抓 `BRIDGE_CALL ... argsJson=`：
   - 修复前日志 `_scratch/rs-final.txt`：`{"tools":[null]}` / `{}`（丢 `tool` 键）共 38 处；
   - 修复后同法跑：16 个工具 id 全部为真值——`{"tools":["claude"]}`、
     `{"tool":"opencode","include_latest":true}` 等，`[null]`／`"undefined"` **0 处**。
   判定脚本 `_scratch/rj-v1310b.ps1`：**JUDGE_ALL_OK**（(a)(b)(c) 全 0）。

### 21.4 冒烟与门禁

- 新增专项冒烟 `_scratch/smoke-cli-fg.mjs`（13 断言，含反向对照 FG-11）：断言
  `load()`／`loadPolicy()` 发往后端的参数携带真实 tool id 而非 undefined/null，
  并锚定 `toolDisplayName(undefined)==="undefined"`（正是缺陷 F 显示的字符串）。
- 既有 `smoke-cli-k2.mjs` 的 VM stub 随之对齐真值所在帧（补 `section.tool`）、
  五处源码文本断言由 `col.tool` 改 `section.tool`；90 断言全绿。
- 六门禁全 exit 0；全部 16 个冒烟连跑三次全绿（确定性）。


---
验证状态：**已验证**。两种启动方式各自稳定复现（便携包 6 次、开发树 3 次 + 交叉验证 1 次），
失败点均已定位到具体文件行号；真实数据目录前后时间戳一致，证明隔离生效且未污染用户数据。
缺陷 F/G 于 §21 确认修复：三重证据（门禁控制组、qmllint、真机 BRIDGE_CALL）＋ 冒烟三连全绿。