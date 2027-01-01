# CC Switch PrismQML v0.1.0 — 发布说明（Release Notes）

> Windows x64 便携包。本文只写有证据的内容：数字与结论均出自本轮实跑记录
> （`docs/PACKAGE.md` §7/§8、`docs/UI_COVERAGE.md`、各页 README、rust-host README）。
> 建于 2026-12-24。包名与版本：`cc-switch-prismqml-v0.1.0`（192 命令版）。

## 1. 包含什么

- **界面**：纯 QML（PrismQML 控件库），10 个功能页 + 托盘面板：
  Providers / Sessions / Apps / Auth / MCP / Skills / Prompts / Plugins / Usage / Settings，
  外加独立托盘弹出面板。外壳 12 键路由（8 全局页 + app:claude/codex/gemini 三应用槽位）。
  i18n：8 语言词典（`shared/locales/prismqml/*.json`，各 5165 key 对齐），默认中文。
- **后端命令面**：backend host 注册 **192 条**（宏计数与工具枚举两口径一致）；
  QML 侧调用/注册去重 **81 条**，三方对齐 81/81、缺口 0；已注册但尚无页面消费的
  **111 条**（七类边界：CLI 账号态、桌面应用检测、会话索引搜索、只读配置面板、
  目录/外部动作、写路径待 UI、运维迁移结果——见 `docs/UI_COVERAGE.md` 清单节）。
- **事件通道**（CONTRACT §2 事件制，替代 Tauri Channel）：`provider-switched`、
  `proxy-flags-changed`、`official-account-cards-updated`、`codex-unify-migration-finished`；
  流式命令（`stream_session_messages`、`start_mcp_connectivity_checks`）经
  `<command>:chunk/:done/:error` 事件交付。QML 侧订阅与自动刷新已接。
- **托盘**：托盘图标 + 三项菜单（显示主窗口/打开托盘面板/退出）+ 独立面板小窗
  （状态快照 + 用量摘要 + 打开主界面/退出转发）。
- **随包资源**：Qt 6.11.1 msvc2022_64 运行库（DLL 在包根）、`plugins\`（platforms/
  styles/imageformats/tls 等 9 类）、PrismQML 组件树、VC++ 运行库
  （vcruntime140/vcruntime140_1/msvcp140，取自系统 System32，干净机器免装 redist）、
  打包脚本与 MANIFEST.txt（组件哈希与来源溯源）。
- **包指纹**：5051 文件 / 311,294,256 B（≈296.87 MB）；`cc-switch.exe` SHA256
  `75EF1A21C29D69D0B26FF208F2305D058AA383C916929534E24E1E0C35AB18FE`。

## 2. 怎么启动

**用包内 `run.cmd`**（双击或命令行均可，参数透传给 exe）：

```bat
:: 交互启动
dist\cc-switch-prismqml-v0.1.0\run.cmd

:: 冒烟/自检模式
dist\cc-switch-prismqml-v0.1.0\run.cmd --smoke
```

`run.cmd` 做的事：把包根前置进 `PATH`、设 `QT_PLUGIN_PATH`/`QT_QPA_PLATFORM_PLUGIN_PATH`、
`PRISM_ARTIFACT_ROOT=<pkg>\data`、`PRISMQML_QML_DIR`/`CC_SWITCH_QML_ROOT=<pkg>\qml`、
`CC_SWITCH_HOST_QML_DIR=<pkg>\qmlhost\qml`，然后启动 `cc-switch.exe`。

**不要直接双击 exe**：exe 内嵌的 `CARGO_MANIFEST_DIR` 指向**构建机**的路径，换机不存在；
QML 根需 run.cmd 显式给（三级回退逻辑见 rust-host/src/main.rs）。绕开方式就是走 run.cmd。

## 3. 数据目录

- 默认 `%USERPROFILE%\.cc-switch`（上游行为不变；内含 cc-switch.db 与 model-pricing.json）。
- 隔离运行：设 `CC_SWITCH_TEST_HOME=<目录>`；运行时产物另有 `PRISM_ARTIFACT_ROOT`
  （run.cmd 默认指到包内 `data\`，可整删重建）。
- 验收已实证：跑四套件后真实 `%USERPROFILE%\.cc-switch` 指纹前后不变。

## 4. 系统要求

- **Windows x64**（构建目标 msvc2022_64；VC++ 运行库已随包，无需另装 redist）。
- 便携目录解压即用；另有 Inno Setup 安装包（`rust-host/installer/`，2027-01-01 新增，
  按当前用户装、不弹 UAC）；无签名。
- 语言：界面默认简体中文；词典含 8 语言但当前 UI 无切换入口。

## 5. 已知限制（V1 不含 / 未验证）

均有出处，非猜测：

1. **控制台窗口**：exe 为 console 子系统（刻意，换取 stdout/stderr 可见），双击带黑框。
   改 GUI 子系统会失去日志可见性——本轮裁决保持现状（PACKAGE.md §6）。
2. **首启同步读词典**：`Theme.I18n` 在单例装载时同步 XHR 读 `zh_CN.json`（照抄
   PrismQML Translator 机制）；SMB/UNC 部署下首次加载可能慢数百毫秒级。
   切语言接口已备但无 UI 入口（qml/README.md i18n 节）。
3. **窗口几何不持久化**：prism-host 无 save/restore geometry API，重启后窗口尺寸回默认
   （rust-host README「未决问题」节）。
4. **OAuth 交互登录未实测完整链路**：设备码三命令已接且与上游对齐，浏览器端授权回调
   与长尾 CLI（WorkBuddy/agy 等）登录未在真实环境验证（PACKAGE.md §6）。
5. **点击级 UI 交互无自动化覆盖**：四件套只验证加载、路由切换与命令往返；表单提交/
   开关/对话框确认路径靠人工清单（`docs/RELEASE_CHECKLIST.md`，130 条）。
6. **`pick_directory` 已实现、待真实点击确认**：宿主自 2026-12-25 起用 Win32
   `IFileOpenDialog`+`FOS_PICKFOLDERS` 实现模态目录选择（非恒 None，见下文 A 批
   「文件对话框（Windows 原生）」能力行），仅剩人工点击验收；`open_external` 走
   ShellExecuteW FFI，同样未在真实桌面实弹验证。
7. **自动更新已接 PrismQML AutoUpdater 框架**（2027-01-01）：更新源为 fork
   `aki-riko/cc-switch` 的 GitHub Release（资产名含 `prismqml-setup`，须带
   SHA-256 digest；两键可用 `CC_SWITCH_UPDATE_REPO`/`CC_SWITCH_UPDATE_ASSET`
   覆盖）。启动静默检查＋设置页「检查更新」→ UpdateDialog 确认 → 下载 →
   Inno 静默装并退出（in_place）。**真实「发现新版→下载→装完重启」全链未
   端到端演练**（fork 尚未发布过 Release，`releases/latest` 现返回 404 ⇒
   启动检查按 checkFailed 静默）；便携版（exe 旁有 portable.ini）上游语义
   不支持自装。installer 有、签名无；`download_app_update` 等兄弟命令
   （Tauri 时代通道）不在本框架链路上，维持未接。开关语义有意差异：设置页
   「自动下载更新」仍随设置保存，但本端确认框始终弹出且确认即下载（门面
   `autoDownload` 恒真）——上游该开关门控的是后台免确认下载（UpdateContext.tsx
   :183-203），依赖本框架没有的后台路径，故不接线（接上则确认按钮成死路：
   库侧 autoDownload=false 时只发 `downloadRequested` 信号、无人消费）。
8. **111 条已注册命令无 UI**（§1 所列七类边界）——功能不在本版界面，不是缺陷登记遗漏。
9. **上游 PrismQML 库层告警残留**：`ComboBoxCore.qml:145/:177` TypeError 告警（已知，
   不越界改库；验收脚本按行豁免）。
10. **各页 mock 仅在无 backend 上下文时生效**；真实环境下命令失败会以错误卡片/Toast
    呈现并可重试，页面不崩。
11. ⚠ **「包不依赖开发路径」这条结论在此前几轮验收里是空判**（2026-12-25 才发现并修复）：
    隔离断言①要求「运行期进程模块列表不含 `<Qt 目录>`/`<PrismQML 仓库>*`」，但 `verify-package.ps1`
    旧代码采的是 run.cmd 宿主 **cmd.exe** 的模块（不是被测 exe 的），那些 DLL 天然都不在
    D: 下 ⇒ 该断言对 **181/192/199/v1200 首打与重验各轮**都恒过，等于没判。
    **这几轮的该条结论目前仅由 rust-host 早先的手工采样支撑**——
    `rust-host/README.md:359`：「185 版之前那轮 `$proc.Modules` 采样 **112** 个已加载模块，
    来自 `<Qt 目录>`/`<PrismQML 仓库>*` 的 **0** 个」。**从 v1200 起由脚本真判**：改为按父 PID
    锁定被测 exe 子进程后，四套件并集 126/72/143/144、含被测 exe 自身映像与包内 Qt DLL、
    D: 命中仍为 **0**（详见 `docs/PACKAGE.md` §9.7）。
    ⇒ 引用历史轮次的「模块隔离」结论时须注明它的证据来源是那次手工采样，不是脚本。

## 6. 验收证据（2026-12-24）

独立验收脚本 `tools/verify-package.ps1`：整包 robocopy 到纯 ASCII 本地工作区 → 清开发
路径环境变量 → 每套件独立 `CC_SWITCH_TEST_HOME` → 经包内 run.cmd 串行四套件 →
断言标记行/退出码/输出失败模式/进程模块并集/用户数据目录指纹。结果：

| 套件 | 结果 | 关键断言 | exit | 模块并集（采样次数） |
|---|---|---|---|---|
| smoke | Pass | `BRIDGE_SMOKE_OK` | 0 | 13（10 次） |
| selftest | Pass | `SELFTEST_ALL_OK` | 0 | 4（61 次） |
| route-smoke | Pass | `ROUTE_SMOKE_ALL_OK pages=12` | 0 | 4（18 次） |
| tray-smoke | Pass | `TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event` + `TRAY_PANEL_SHOWN … size=400x520` + `… shown=1 loadFailures=0` | 0 | 2（16 次） |

- 末行 `PACKAGE_VERIFY_ALL_OK`，脚本退出码 0。
- 隔离断言①：进程模块列表对开发路径前缀（`<Qt 目录>`/`<PrismQML 仓库>*`）命中 0（高频轮询取并集）。
  ⚠ **本轮（192 版）的该条为空判**——上表模块列的 13/4/4/2 采的是 run.cmd 宿主 cmd.exe
  自己的模块，被测 exe 的模块从未被采到；该结论当时仅由 rust-host 的手工采样支撑
  （112 模块、D: 命中 0，见 `rust-host/README.md:359`）。脚本自 v1200 起真判，见 §5 第 11 条
  与 §8.4、`docs/PACKAGE.md` §9.7。
- 隔离断言②：真实 `%USERPROFILE%\.cc-switch` 最新文件指纹运行前后一致 → 用户目录零污染。
  （此条不受上述缺陷影响：它比对的是文件系统时间戳，与模块采样无关。）
- 失败模式扫描：全部输出中 `no such directory` / `not installed` / `Cannot load` 计 0
  （豁免两类既有噪声：`ComboBoxCore.qml:145/:177` 库层告警行、`SKIPPED-by-environment`
  环境跳过行——后者对应本机未装的可选 CLI，非包缺陷）。
- 人工验收清单 **140 条**见 `docs/RELEASE_CHECKLIST.md`（其中 🌐 需真实账号/网络或本机
  CLI **7 条**、🖥 系统层副作用 **12 条**、⚠ 无 UI 入口或待联调确认 **2 条**
  （SET-13、PROV-17），须在具备条件的机器上单独验或记 N/A）。
- 打包可复现：`rust-host/package.ps1` 全参数化（无写死盘符），参数与产出记录见
  `docs/PACKAGE.md` §2.4 / §8.1。

## 7. 安装/卸载

- 安装 = 解压到任意目录（建议纯 ASCII 路径含中文均可——包内 QML 以相对路径解析；
  仅构建期要求 ASCII）。
- 卸载 = 删目录；用户数据在 `%USERPROFILE%\.cc-switch`，删不删随用户。
---

## 8. v1200（245 命令版）· 正式记录（2026-12-25 已打包验收）

> **状态：正式。** 本节原为 207 版草稿，随 rust-host 统一构建推进到 **245 条注册 / v1200**，
> 并经本轮打包 + 四套件 + 三连扫描验证后转正。包指纹与验收表见 §8.4。
> 本节能力描述沿用草稿期的功能面来源（各页 README 的 V1.3 小节与各会话回报），
> 但其**验收状态**以 §8.4 的实测为准。

### 8.0 版本对照

| 轮次 | 日期 | 注册数 | 包状态 |
|---|---|---|---|
| 首版 | 2026-12-24 | 181 | 已验收（历史） |
| 第二轮 | 2026-12-24 | 192 | 已验收（§8 旧记录、PACKAGE §7–§8） |
| 第三轮 | 2026-12-24 | 199 | 打包后被 `SettingsPage.qml groupContent` 回归挡住路径验收；shell 已修源 |
| **v1200（本轮）** | **2026-12-25** | **245** | **已验收，见 §8.4** |

### 8.1 新增能力（相对 192 版）

| 能力 | 说明 | 证据出处 |
|---|---|---|
| **文件对话框（Windows 原生）** | 宿主实现 A 类能力：打开/保存文件对话框，**主窗为 owner**（模态挂在主窗上）。此前 `pick_directory` 恒返回 None、对话框类命令无宿主实现 | rust-host 23:51 构建的 exe（207 版）；各页 A 批接线 |
| **打开路径 / 在文件管理器中显示** | B 类 reveal 能力：会话详情「在文件夹中显示」（SES-12）、设置页「打开日志」（SET-14）、备份位置打开（SET-15/16）、Skills 目录打开（SKILL-14） | sessions/settings/skills README 对应条目 |
| **SQL 导入导出** | 设置页新分组「SQL 导入导出」：选 .sql 导入（成功/部分 warning/失败三态卡片，含备份 ID 与 warning 原文）+ 导出备份（默认名 `cc-switch-export-<时间戳>.sql`）。命令 `open_file_dialog`/`save_file_dialog`/`import_config_from_file`/`export_config_to_file`（`ConfigTransferResult{success,message,backupId?,warning?}`，`success=false` 是正常返回非 reject） | settings README S20–S24 + mock.js 契约注释（commands/import_export.rs） |
| **会话导出 Markdown** | 会话详情可导出 Markdown：保存对话框默认名为标题清洗后 + `.md`；输出与上游同 messages 逐字一致（已有对拍脚本证明） | sessions README S13/S14；对拍 `_scratch/parity/parity.mjs` |
| **从 ZIP 安装 Skill** | Skills 工具栏「从 ZIP 安装」：`open_zip_file_dialog` → `install_skills_from_zip{filePath,currentApp}`；同名条目跳过并 warning 列出、空 ZIP 走 info、取消静默 | skills README K17/K18 |
| **跨页刷新（configImported）** | 设置页 SQL 导入成功后经 SettingsPage→AppShell→App.qml 根级信号通知 Providers 页重拉列表（页面不可见时置脏、下次可见才刷）。**运行期是否命中待宿主联调确认**（README 明载） | providers README「configImported 跨页刷新」节 |

### 8.2 验收清单增量

人工验收清单现为 **190 条**（PROV 17、SES 24、APP 6、AUTH 16、MCP 16、SKILL 26、
PRMPT 8、PLUG 8、USAG 17、SET 39、TRAY 5、SHELL 8；逐前缀 grep 核对合计 190、无重号）。
其中依赖宿主新能力的条目集中在 🖥 标记（23 条），须在有真实对话框能力的环境验收。

**⚠ 类由 11 降至 1**（2026-12-25 逐条 grep 重核）：十条原先因命令未注册而豁免的条目
（USAG-14/15、AUTH-15、SKILL-20/21/22/25、SET-13/38/39）所依赖的命令已全部落盘注册，
转为常规可验、不再记 N/A。仅 **PROV-17** 仍带 ⚠（命令齐，缺 `configImported._findAppRoot()`
的运行期证据）。两条预期随之修正：USAG-15 前置条件、SET-39 首屏表现。详见
`docs/RELEASE_CHECKLIST.md` 的「⚠ 摘除批」变更记录与 `docs/MANUAL_TEST_PLAN.md` §7。

### 8.3 已知遗留

- ~~199 版的 `SettingsPage.qml groupContent` 回归~~ —— **本轮已不复现**：route-smoke
  `ROUTE_SMOKE_ALL_OK pages=12` 与 tray-smoke 标记齐全（§8.4）。
- 后端注册数 **245**（原估 207，实际构建继续增长）；QML 侧消费去重 **178**、未使用 **67**。
- `--strict-abs` 有一条 fixture 命中（`prompts/mock.js:65` 的样例路径），判非缺陷，
  是否加豁免归 shell 会话定。
- tray-smoke 本轮「全程未采到模块」warn：该套件生命周期短、采样窗口未命中，判定仍 Pass；
  若下轮仍为 0 需查采样时机。
- 真实鼠标点击级 UI 交互仍未自动化覆盖（PACKAGE §6 已知限制），交互类条目靠人工。
- OAuth 完整链路、Channel/字节流类命令、签名 —— 均维持 V1 不含（installer 与
  自动更新已于 2027-01-01 交付，见 §5-7）。

### 8.4 包指纹与验收结果（2026-12-25）

| 项 | 值 |
|---|---|
| 包路径 | `dist/cc-switch-prismqml-v0.1.0/`（覆盖重建旧 192 版包） |
| 文件数 / 总大小 | **5063** / **317,790,069 B（303.07 MB）** |
| exe SHA256 | **4FD08A64115720005937D7FB6BEB2E2D92DA33A8714A8262B2D74CACAD3E6109** |
| exe MD5 | 691CD9835F6A874F08DA434F6F25A259（与 rust-host 输入一致） |

| 验证 | 结果 |
|---|---|
| 六门禁（PACKAGE §2.1 定序） | 全部 exit 0 |
| smoke / selftest / route-smoke / tray-smoke | **全 Pass，exit 0**；末行 `PACKAGE_VERIFY_ALL_OK`（重打后已复验一轮，见下注） |
| 模块并集（隔离断言①） | smoke 126 / selftest 72 / route-smoke 143 / tray-smoke 144。**注**：修前这些数是 13/4/2/0——旧代码采的是 run.cmd 宿主 cmd.exe 的模块而非被测 exe，断言实为空判；已修并实证（含被测 exe 映像与包内 Qt DLL、开发路径命中 0），详见 `docs/PACKAGE.md` §9.7 |

> **包大小来历与重验说明**：首打总大小 317,789,520 B。13:01 为验证 `package.ps1` 的
> `-ProjectRoot` 默认推导层数修正而重打了一次（同路径覆盖），exe SHA256 与文件数不变，
> 仅 MANIFEST.txt 时间戳文本变化致差 549 B。**§8.4 记录的即当前 dist 那份**，并已对其
> 重跑 verify-package 全套复验通过。今后打包脚本的验证若必须真跑，输出改到带后缀的临时
> 版本目录（如 `v0.1.0-probe`）验完即删，不覆盖正式 dist。
| 用户数据目录指纹前后一致 | ✅ `2026-12-22T16:00:28.5743378+08:00\|cc-switch.log` |
| QML 完整性三连 | `--host-qml` PASS 0 missing、`--orphans` PASS 0 missing、`--strict-abs` 1 hit（fixture，判非缺陷） |
| i18n | 八语言各 5165 键、缺失 0 |

打包参数两处坑（`-ProjectRoot` 在 UNC 下需显式传、路径参数须单引号包住反斜杠）见
`docs/PACKAGE.md` §9.2。
---

## 9. v1211（246 命令版）· 正式记录（2026-12-26 已打包验收）

> 本节取代 §8（v1200）的「最新」地位；§8 保留为历史。**本轮是首个「真后端」发布的候选包**：
> api.js 改为 setBackend 注入后，真机不再走 mock（见下 §9.1 第 1 条）。

### 9.1 相对 v1200 包的变化（六项）

| # | 变化 | 说明 | 出处 |
|---|---|---|---|
| 1 | **api.js 改为 `setBackend` 注入，真机不再走 mock** | 此前 `.pragma library` 模块作用域求值 `typeof backend` 看不到根上下文属性 ⇒ 所有页面 `Api.invoke` 一直走 mock 分支、QML 侧从没真正调过后端（route-smoke 全程 `BRIDGE_CALL=0` 却判全绿就是这个盲区）。现改为宿主显式注入 ⇒ **`BRIDGE_CALL` 非 0**，命令往返第一次被真实验证 | rust-host/src/bridge.rs:118-128（计数器由来）；docs/PACKAGE.md §5「隔离数据说明」首条 |
| 2 | **宿主 `wait_ms` 修复** | `processEvents` 遇无事件会立即返回 ⇒ 此前所有 snap 与 route-smoke 的"等待"实际只有几毫秒。**后果：v1205–v1207 期间观察到的双槽、转圈不动、lr 恒 1 等现象是测量假象，不是产品缺陷；v1208 之后的观测数据才可信** | rust-host（宿主侧修复）；结论由 shell 会话比图确认 |
| 3 | **lazyLoading 撤回原样** | 曾改成 false，按用户裁定「撤回，恢复原样」⇒ 现为 **true** | 用户裁定；shell 会话执行 |
| 4 | **三处真缺陷修复** | ① `slotAppId` 首帧初始化——第一次打开 Codex/Gemini 时显示的是 Claude 的数据；② 侧栏高亮在程序化导航时跟随当前页；③ 顶部与底部高亮双向互清 | shell 会话修复 |
| 5 | **注册数 246** | 复跑 `tools/check-ui-coverage.mjs` 实测：**页面文件 35 / QML 去重 179 / 注册 246 / 上游 382 / 未三对齐 0**。（v1200 为 245／178；QML 消费 +1 来自 shell 会话接通 `sync_current_providers_live`） | check-ui-coverage 本轮实测 |
| 6 | **usage 页单位与 x 轴修复** | ① `startDate`/`endDate` 由**毫秒**改为**秒**——后端直接以参数比库列 `l.created_at`（unix 秒），传毫秒使时间窗放大 1000 倍、日期跑到公元 58933 年、统计卡全 0；② 趋势图 x 轴标签原为原始 RFC3339 串且互相重叠，改用 `Qt.formatDate` 产出 `12/19` 形态；③ 请求日志表补上时间范围过滤（原先不受页面范围选择器约束）并随范围切换重查回第 0 页；④ CLI 安装面板 `col.tool` → `section.tool` | 本会话（usage 线）；证据链见 `qml/pages/usage/README.md` 与 docs/PACKAGE.md §10 |

### 9.2 验收结果（详见 docs/PACKAGE.md §10）

| 项 | 值 |
|---|---|
| 包路径 | `dist/cc-switch-prismqml-v0.1.0/`（覆盖重建） |
| 文件数 / 字节 | **5064** / **318,293,088 B**（303.5 MB） |
| exe SHA256 | **32698aeb031154560471d65fdba913cad5dee645accf12614bfd12f3f8a29b51** |
| 四套件 | **全 Pass**（smoke 126 / selftest 72 / route-smoke 150 / tray-smoke 143 个模块），末行 `PACKAGE_VERIFY_ALL_OK` |
| 七道门禁 | 全部 exit 0；check-log-columns 18/18 |
| 三连扫描 | `--host-qml` PASS、`--orphans` PASS、`--strict-abs` **0 hit**（上轮那条 fixture 已加豁免标记） |
| add-smoke-guard --check | exit 0，已有且一致 25、不一致 0 |
| 托盘套件 | **本轮有模块并集 143**（v1200 两轮为 0，属采样空判，已由 §9.7 的父 PID 修复消解） |

⚠ **两条影响本轮结果解读的事实，详见 docs/PACKAGE.md**：
- **§10.8**：本轮四套件是在**桌面模式**下跑完的（包内无 offscreen 插件，见 PACKAGE §2.3），
  用户桌面上真实弹出 3 个窗口与托盘面板约 38 秒。**引用本轮结果须带上"非无干扰环境"这个前提。**
- **§2.4 / §10.3**：`-ExeDir 'T:\release'` 会失败——`subst` 盘符映射按会话生效、pwsh 子进程看不见，
  须传物理路径 `…\target\release`（改前后已核对 SHA256 与时间戳一致）。

### 9.3 已知限制（保留 MANUAL_TEST_PLAN §18 两条，另加一条）

1. **route-smoke 的页级计数不能当作该页的缺陷证据**（§18 第 1 条）。判定按「该页导航窗口内的
   stderr 增量」归页，异步告警在对象销毁后才落地时会落进**下一页**的窗口。实证：同一棵树
   连跑四次 invalid-context 总数 38→2→0→0，「auth count=57」只在首跑出现、复跑即消失——
   那是跨页滞留噪声，不是 auth 页的缺陷。**故本轮四套件虽全绿，页级 count 数字本身不宜单独引用。**
2. **这批 Warning 的真实来源是 PrismQML 库内 `Qt.callLater` 在对象销毁后执行**（§18 第 2 条；
   Loader 置 `sourceComponent=null` 后延迟求值仍在跑）。属上游库层行为，不越界改库 ⇒
   与 `ComboBoxCore.qml:145/:177` 同类，按既有白名单豁免。
3. 🆕 **动画在 offscreen 下的视觉过渡未做真机目测**。原因：发布包只带 `qwindows.dll` 平台插件，
   包内验收无法用 offscreen 模式（详见 docs/PACKAGE.md §10.2）；而开发期用 offscreen 跑时动画的
   时间推进与真实桌面不同 ⇒ **过渡动画的观感（时长、缓动、是否跳帧）没有真机目测证据**，
   只有代码与静态检查层面的保证。需真实桌面环境补验。