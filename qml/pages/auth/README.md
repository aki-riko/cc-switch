# Auth 页（qml/pages/auth）— 授权中心

授权账户管理页（Phase 3D），mock 驱动，结构对齐上游
`cc-switch/src/components/settings/AuthCenterPanel.tsx` + `auth/ManagedAccountsGroup.tsx`。
命令与字段逐字核对自上游 `src/lib/api/auth.ts`。

## 文件职责

| 文件 | 职责 |
|---|---|
| `AuthPage.qml` | 页面入口：平台 tab（codex_oauth/claude_official/github_copilot/xai_oauth）、账号列表（登录名、默认徽标、需要重新登录徽标、登录日期、Claude plan）、设为默认、删除账号（ConfirmDialog）、全部登出（ConfirmDialog warning 级）、「添加账号」（打开 LoginDialog）、刷新、空态/错误可重试 |
| `LoginDialog.qml` | Phase 5 登录对话框：auth_start_login → 展示 user_code（可复制）/verification_uri（可复制链接）→ Timer 轮询 auth_poll_for_account（间隔照上游公式；过期即停+cancel）→ 成功收账号并让页面刷新；支持取消（auth_cancel_login）；pending/slow_down 错误按上游约定继续轮询 |
| `mock.js` | fixtures + `Api.registerMock`（仅无 backend 上下文生效）；`.pragma library` |
| `qmldir` | `module PagesAuth`，导出 `AuthPage` |
| `README.md` | 本文件 |

## 数据契约（上游 auth.ts 原文核对，键名禁猜项已核实）

**键名是 camelCase 的 `authProvider` / `accountId`**（不是 provider/id）：

- `auth_get_status { authProvider }` → `ManagedAuthStatus`
  `{provider, authenticated, default_account_id, migration_error?, accounts[], uncollected_login?}`
- `auth_set_default_account { authProvider, accountId }` → void
- `auth_remove_account { authProvider, accountId }` → void
- `auth_logout { authProvider }` → void
- `ManagedAuthAccount`（auth.ts:30）：`{id, provider, login, avatar_url,
  authenticated_at, is_default, github_domain, requires_reauth, reauth_required?,
  account_kind?, login_expires_at?, plan?, rate_limit_tier?}`
- 平台值域 = `ManagedAuthProvider` union：`github_copilot/codex_oauth/xai_oauth/
  agy_oauth/workbuddy_account/codebuddy_oauth/claude_official`（另有 AuthCenterTarget
  扩展 `kimi_oauth/dsh_account/qoder_oauth`，本轮 UI 未含）。

文案取 `zh.json authCenter.*`：默认/需要重新登录/删除账号/添加账号/还没有登录 X 账号。

## mock 覆盖

四个命令全覆盖。fixtures：codex_oauth 2 账号（一默一 requires_reauth）、
claude_official 1 账号（带 plan/rate_limit_tier）、github_copilot 空、
其余 provider 抛"未支持的授权平台"（页面错误态可见）。变更真实改写 fixtures。

## 登录流程（Phase 5）命令与字段依据

三命令入参/返回逐字核对自上游 `src/lib/api/auth.ts:81-118` 与
`useManagedAuth.ts:215-330`（原文键名，非猜测）：

- `auth_start_login { authProvider, githubDomain, targetAccountId, loginMethod? }`
  → `{provider, device_code, user_code, verification_uri, expires_in, interval,
  browser_opened?, login_surface?}`。QML 侧总传 `githubDomain/targetAccountId: null`
  （上游同款：无值时传 null）。**取舍**：`loginMethod`（browser/device_code/copy_link）
  不暴露选择 UI——不传即用各服务默认方式（上游语义），copy_link 仅 Claude 官方且依赖
  授权中心设置，本轮跳过。
- `auth_poll_for_account { authProvider, deviceCode, githubDomain }` → account|null。
  轮询间隔照上游公式：device code 流 `max((interval||5)+3, 8)*1000` ms，浏览器流
  （无 user_code）1500 ms；错误消息含 `pending`/`slow_down` 继续轮询，其他终止（上游
  useManagedAuth.ts:296-301 原文约定）。过期停止由"下一拍判断 expiresAt"实现，等效于
  上游 setTimeout 精确超时（省一个定时器，行为差异仅在最后一拍）。
- `auth_cancel_login { authProvider, deviceCode }` → boolean；关窗/取消/过期/失败都会调。
- 成功（account 非 null）→ 停止轮询 → `onLoggedIn` → AuthPage.refresh()（重取
  auth_get_status）→ 对话框自动关闭。

mock 同步注册这三命令：start 返回固定形状 device code；poll 启动 6 秒后返回新账号
（其间 null）；重复 start 拒绝；cancel 使后续 poll 返回 null。**backend 仍未注册这组
命令**——真实环境点「添加账号」会显示后端错误消息（设计行为）。

## 未做清单（明说）

登录方式选择（loginMethod）、agy login_surface 分支提示、duplicate-account 特判文案
（CODEX_OAUTH_DUPLICATE_ACCOUNT_ERROR）、WorkBuddy/agy/kimi/dsh/qoder 专属
操作（收录当前登录、重开终端等）；配额页脚组件（上游 AccountQuota 系列）；
头像渲染（avatar_url 有字段不显示）。backend `host/mod.rs` 当前未注册这组命令
（grep 无命中）→ 真实环境显示"加载授权状态失败：未注册的命令 …"+重试（设计行为）。

## 挂载方式

外壳挂路由：`import PagesAuth` 后 `AuthPage { anchors.fill: parent }`，或
`Qt.resolvedUrl("../pages/auth/AuthPage.qml")`。根为 Item，自带工具行。
i18n：内置中文，不接外部翻译函数。

## 验证状态

- qmllint（Qt 6.11.1，同款参数，含 Phase 5 新增 LoginDialog.qml）：**0 Error / 37
  Warning**，`uniq -c` 分类后 **37 条全部 `[missing-property]`**（PrismQML 缺
  `.qmltypes`；token 对照 `PrismEnums/*.qml` 核实存在。其中 2 条是
  `Qt.application.clipboard`——lint 无对应 qmltypes，运行时合法）。
- node 冒烟（Phase 5 后复跑，11 项全过）：set-default 互斥切换 ✓、删默认顺延 ✓、
  logout 清空 ✓、未知 provider 状态拒绝但可发起登录 ✓、plan 字段回读 ✓、
  start 返回形状逐字段 ✓、重复 start 拒绝 ✓、poll pending=null ✓、6 秒后
  poll 出新账号（is_default 首账号=true）✓、cancel=true 且后续 poll=null ✓。
- **未验证**：真实窗口渲染；backend 注册后的端到端（命令未注册）。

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

### Auth 页人工验收步骤

| # | 操作 | 预期 |
|---|---|---|
| U1 | 打开 Auth 页 | 平台 tab（Codex/Claude/Copilot/xAI）+ 账号列表；默认账号有「默认」徽标；失效账号有「需要重新登录」 |
| U2 | 切平台 tab | 各自加载；无账号显示空态文案 |
| U3 | 非默认账号「设为默认」 | 徽标转移并刷新 |
| U4 | 「删除账号」→ 确认 | 移除；删默认账号时自动顺延一个为默认 |
| U5 | 「全部登出」→ 确认 | 账号清空、显示空态 |
| U6 | 「添加账号」 | 打开登录对话框，初始为说明+「开始登录」 |
| U7 | 「开始登录」 | 调 auth_start_login 后显示验证码（大字号+复制）与授权链接（可复制链接），并按间隔自动检查 |
| U8 | 浏览器完成授权 | 轮询取到账号 → 对话框自动关闭、列表出现新账号（mock 下约 6 秒） |
| U9 | 「取消登录」/直接关窗 | 调 auth_cancel_login、停止轮询、无残留 |
| U10 | 登录过期或后端报错 | 显示"登录失败：<后端原文>"+"重试"/"关闭" |
| U11 | 官方账号卡变化事件 | 受影响平台的列表自动刷新（对齐 App.tsx:596 语义） |

#### V1.1/V1.2 增补（U12，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 命令/代码（文件:行） |
|---|---|---|---|---|
| U12 | Claude 平台、后端可用 | 打开 Auth 页（或点「刷新」） | 若 `get_claude_login_switch` 返回 `active:false` 且 `blocked:"wsl"` → 页顶显示 WSL 受阻提示并附"当前登录：<live>"；`blocked:"overrideDir"` → 显示"只能用卡片「打开终端」选账号"文案；命令失败或未返回该键 → 不显示提示、不影响账号列表 | AuthPage.qml:97 `loadClaudeLoginSwitch`（onCompleted :118 与刷新按钮 :191 各触发一次）、:105-114 `claudeLoginNotice` 文案分支、:211-217 提示 Label（visible 绑定；2026-12-25 行号刷新） |

### V1.3 D 批增补验收（U13–U16，2026-12-25）

三条「启动外部程序」命令接入。**上游出现条件各不相同**，本端逐条照搬：

| # | 前置条件 | 操作 | 预期结果 | 命令/代码（文件:行） |
|---|---|---|---|---|
| U13 | 切到 WorkBuddy tab | 点工具栏「打开 WorkBuddy」 | 打开当前选中版本的客户端；失败只 toast 后端原文（无成功提示——上游也只 catch 后报错）。入参 `{edition: null}`＝当前版本 | `workbuddy_account_open_app`（auth.ts:239-244 → WorkBuddyAccountSection.tsx:143-146）；AuthPage.qml:51 `_canOpenWorkBuddy`、:75 `openWorkBuddyApp()`、:177-181 按钮（2026-12-25 复核） |
| U14 | Antigravity tab，登录等待中，且 backend 回的 `login_surface === "desktop"`（未检测到 agy CLI 时的桌面端登录） | 观察等待区 | 显示「未检测到 agy CLI，已改用桌面端登录…」说明 + 按钮「打开 Antigravity」，点击调 `agy_account_open_desktop` | LoginDialog.qml:64-65 `_canReopenAgy`（含 `!_isAcpFlow`）、:101-103 标签分流、:73-90 `reopenLoginUi()`、:334-353 UI（_pendingNote :335-341＋RowLayout 按钮 :343-353；2026-12-25 复核）；上游 AgyOAuthSection.tsx:204 `desktopLogin` / :332-350 |
| U15 | Antigravity tab，登录等待中，`login_surface` 非 desktop（terminal 形态） | 同上 | 显示「已在终端打开 agy…」说明 + 按钮「重新打开终端」，点击调 `agy_account_open_login_terminal`（不重置这次登录）。**ACP 流不给按钮**（上游走粘贴框分支） | 同上行号；ACP 判定 LoginDialog.qml:59-61 `_isAcpFlow`（2026-12-25 复核）；文案键 `authCenter.agy.pendingNote` / `.reopenTerminal` |
| U16 | CodeBuddy tab，登录轮询进行中 | 观察等待区 | 显示「已在终端打开 codebuddy…」说明 + 按钮「重新打开终端」，点击调 `codebuddy_account_open_login_terminal`；登录完成或出错后按钮消失 | LoginDialog.qml:66-67 `_canReopenCodebuddy`、:334-353 UI（同上共用块；2026-12-25 复核）；上游 CodebuddyLogin.tsx:157-161 + CodebuddyAccountSection.tsx:256-259（条件 `replacing && isPolling`） |

同时为这三条把 provider key 补进页面列表（`agy_oauth` / `workbuddy_account` /
`codebuddy_oauth`，AuthPage.qml:44-46）——对齐上游 AuthCenterPanel.tsx:82-90 的同一组
target，后端 auth_get_status 亦认这三个键（host/mod.rs:2884/2900/2922）。

**已知限制**：U14/U15/U16 的三个按钮都挂在登录对话框的等待区，依赖
`auth_start_login` 回包里带 `login_surface`。真实 backend 在 agy 分支会带
（host/mod.rs:3273/3293/3308 三种取值 acp/terminal/desktop），其余平台不带该键
→ 按非 desktop 处理，与上游 AgyOAuthSection.tsx:204 的判定一致。

#### 资源

随包：`AuthPage.qml` / `LoginDialog.qml` / `mock.js` / `qmldir`。无其他资源。

---

## V1.2：Claude 登录切换状态（get_claude_login_switch）

上游出处：命令与类型 `src/lib/api/auth.ts:371-383`（`ClaudeLoginSwitchStatus{active, blocked, live}`，
无参数）；消费语义 `components/providers/forms/ClaudeOfficialSection.tsx:31-48`
（`useClaudeLoginSwitch` staleTime 30s + `useClaudeLoginBlocked`：`active===false` 且
`blocked==="wsl"` → 账号功能整体不可用；`blocked==="overrideDir"` → 只能从卡片「打开终端」选账号）
与 `forms/shared/OfficialAccountManaged.tsx:30-42`（同一缓存键 `["claude-login-switch"]`）。

本页实现（AuthPage.qml）：`loadClaudeLoginSwitch()` 在页面加载与「刷新」时调用，结果存
`claudeLoginSwitch`；工具行下方一条提示 Label 显示受阻原因 + 「当前登录：<live>」。
读失败静默置 null（不打挂账号列表）。

mock：返回 `{active:false, blocked:"wsl", live:"carol@example.com"}`（WSL 受阻形态，便于验收可见）。


**契约核对（INVENTORY「V1.2 P1 七条契约」#1）**：`{}` → `{active: bool, blocked?: string, live?: string}`，
backend serde 为 `rename_all="camelCase"`（commands/claude_account.rs:56-66，blocked/live 均 Option）。
QML 读取键 active/blocked/live 一致；blocked 取值 "wsl"/"overrideDir" 与文案分支一致 ⇒ **无需改动**。
### 真机告警修复（2026-12-25，rust-host 门禁＋ui-verify 报出）

`AuthPage.qml:209` 报 `TypeError: Cannot read property 'live' of null`。成因不是判漏了，
而是 **QML 绑定引擎在 `visible=false` 时照样求值 `text`**——原写法把判空放在 `visible`
上（`page.claudeLoginNotice !== ""`），指望它保护 `text`，但两者是各自独立的绑定。
而 `claudeLoginSwitch` 确有 null 可达路径：初值 null（:60）＋读取失败也置 null（:101，
即上面那句「读失败静默置 null」）。

处置：给 `text` 表达式加 `page.claudeLoginSwitch !== null &&` 前缀。**外观不变**——
`claudeLoginNotice` 非空已蕴含 switch 非 null（`_claudeLoginBlocked` 的前置判断
:106-110 先 `if (claudeLoginSwitch === null) return ""`），守卫为真时行为与原来逐字相同。

同类写法已全扫归属六页（见 mcp/README「真机告警修复」节的扫描方法与结论）：**除本处外
无第二例**，其余命中全是同一绑定表达式内的短路保护。回归断言 R1×2 钉住
「读 `.live` 前必过 `!== null`」。
