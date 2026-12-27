# Rust 宿主（PrismQML）

`cc-switch-prismqml-host` 是 CC Switch 桌面应用的 PrismQML Rust 宿主：cxx-qt 0.10
桥接 `prismqml`（crates.io 依赖 `prismqml = "0.11.1"`，2026-12-27 前为路径依赖
`<PrismQML 仓库>/rust/prism-host`），把
`backend` cxx-qt QObject 注册进 QML 上下文，加载 `../qml/App.qml`（或 `--smoke`
强制 `qml/smoke.qml`），处理 QML 侧 `backend.call()` 请求并回 `response` 信号。

Phase 2 起分发走真实后端：worker 线程内进入宿主自建 tokio runtime 上下文后调用
`cc_switch_lib::host::dispatch(command, argsJson)`（同步 fn，内部
`Handle::try_current() + block_on`，必须在有 runtime 的工作线程调用）。

## 构建前提（本机已验证）

- Windows + MSVC：`C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`
- Qt 6.11.1 MSVC：`<Qt 目录>`（`QT_HOST_PATH`、`QMAKE`）
- Rust 1.96（cargo 1.96），本地 Cargo 缓存已有 cxx-qt 0.10 / serde_json /
  embed-resource 3.0.12 等
- PrismQML 本地源码：`<PrismQML 仓库>/rust/prism-host`（Cargo.toml 路径依赖）
- 业务后端：项目 `backend/`（包名 `cc-switch`、lib 名 `cc_switch_lib`），
  Cargo.toml 以 `cc-switch = { path = "../backend", features = ["rusthost-no-autofill"] }`
  链接。**feature 必要性**：统一图里 tauri/tao 链把 `windows`/`windows-core`
  解析到 0.62，而 webview2-com 0.38 的类型实现 0.61 那份 `Interface` trait，
  backend `lib.rs` 的 WebView2 autofill 段 `cast` 不可见（E0599）；该段是
  Tauri Webview 专属逻辑（PrismQML 宿主不走 WebView），`rusthost-no-autofill`
  整段跳过。正式修法是 backend 侧对齐 windows 生态版本，由 backend 会话决定。

## 重要：不要从 NAS / 含中文路径直接构建

`prismqml` 依赖的 `cxx-qt-build` 在含中文的 UNC 路径（`...\桌面\...`）下会报
`Could not deep copy files for include_prefix cxx-qt-lib: NotFound`，导致依赖
构建失败，与源码无关。因此：**源码留在项目 `rust-host/`（本目录），
构建时复制到本地纯 ASCII 暂存目录执行**（backend 也要一起复制，因为
`cc-switch` 是 `../backend` 相对路径依赖）：

```powershell
$x = '<构建暂存树>'
robocopy 'Z:\home\Aquila\NAS\桌面\cc-switch-prismqml\rust-host' "$x\rust-host" /E /XD target
robocopy 'Z:\home\Aquila\NAS\桌面\cc-switch-prismqml\qml' "$x\qml" /E
robocopy 'Z:\home\Aquila\NAS\桌面\cc-switch-prismqml\backend' "$x\backend" /E /XD target
```

（`robocopy` 退出码 0–7 均表示成功。）

## Common-Controls v6 激活清单（运行必需，勿删）

backend/wry 链路引用 `comctl32.dll!TaskDialogIndirect`；`System32` 的 v5
comctl32 没有该导出。exe 若缺 Common-Controls v6 激活清单，进程在 CRT 早期即
以 `STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139)` 终止——**零输出、连 main 第一条
语句都不执行**，且 WER 不留记录，极易误判为「程序没跑起来」。

上游 Tauri 由 `tauri-build` 嵌入 `backend/common-controls.manifest`；rust-host
不走 tauri-build，`build.rs` 用 `embed-resource`（钉 `=3.0.12`，本地缓存版本）
嵌同一份 `common-controls.manifest`。两个必须知道的坑：

1. `embed_resource::compile()` 编译的是 **RC 资源脚本**，直接喂 `.manifest`
   会把 XML 行当 include 解析（`RC2135: file not found: encoding`）。因此
   build.rs 生成一个最小 `.rc` 引用它。
2. `.rc` 里必须写**数值类型 24**，不能写符号 `RT_MANIFEST`：不 `#include
   <winuser.h>` 时 rc.exe 把未定义符号当字符串资源类型存进资源区，Windows
   loader 不认字符串类型，清单等于没嵌（仍 0xC0000139）。
   验证方式：`mt.exe -nologo "-inputresource:<exe>;#1" -out:<tmp.xml>` 能提取
   出 assemblyIdentity 即正确。

另外 manifest 路径含中文时 RC.EXE 解析不稳（`桌面` 的 UTF-8 字节被吞成
`\xe6\xa1` 之类 → RC2135），故 build.rs 先把它逐字节复制进纯 ASCII 的
`OUT_DIR` 再引用相对文件名。

## Windows subsystem 必须是 console

`backend/src/main.rs` 带 `#![cfg_attr(not(debug_assertions), windows_subsystem
= "windows")]`（Tauri 惯例）。本 crate 同时链 backend 与该属性影响链接产物，
因此 `src/main.rs` 显式声明 `windows_subsystem = "console"`，否则 stdout/stderr
重定向时看不到任何输出。

## 构建与冒烟（源码在本地暂存目录，target 在项目内）

> target 在项目内 `<项目根>\target`。**2026-12-27 起中文 UNC 路径直接编译
> 通过（cargo+cmake 全链路实测），`subst T:` 映射已退役**——历史上曾因
> cl/nasm 不接受中文路径而临时映射 ASCII 盘符 `T:\`，现已不需要；
> 一律直接用物理路径 `<项目根>\target`。

`build.ps1` 的参数：`-VcVars`（vcvars64.bat）、`-QtHostPath`、`-Jobs`。也可直接：

```cmd
set CARGO_TARGET_DIR=<项目根>\target
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
set QT_HOST_PATH=<Qt 目录>
set QMAKE=%QT_HOST_PATH%\bin\qmake.exe
set CMAKE_BUILD_PARALLEL_LEVEL=4
set PRISM_ARTIFACT_ROOT=<构建暂存树>\.artifacts
cargo build --release -j 4 --manifest-path <构建暂存树>\rust-host\Cargo.toml
```

运行（真实窗口）：

```cmd
set PATH=<Qt 目录>\bin;%PATH%
set QT_PLUGIN_PATH=<Qt 目录>\plugins
set PRISM_ARTIFACT_ROOT=<构建暂存树>\.artifacts
<项目根>\target\release\cc-switch-host.exe --smoke
```

非 Qt 依赖的端到端自检（不建窗口、不起 QML，验证真实 backend dispatch
业务往返：get/save_settings 翻转回写、add/switch/update/delete_provider
全链；Phase 3C 起追加 MCP `get_mcp_servers`/`get_unreadable_mcp_servers`、
Prompts upsert→list→delete 全链（用 enabled=false 条目避开「无法删除已启用
的提示词」保护，live 文件路径解析受 CC_SWITCH_TEST_HOME 覆盖不碰用户目录）、
Usage `get_usage_summary`/`get_usage_trends`（±7 天毫秒窗口 + 无过滤各一次）；
Phase 3C-2 追加只读断言：Skills `get_installed_skills`/`get_skill_repos`、
Sessions `list_sessions`、Plugins `list_installed_plugins`/
`list_plugin_marketplaces`/`list_plugin_catalog`——均按 registry 实际入参
（前三组忽略参数，Plugins 为 `{app}`），Plugins 三命令断言返回数组形状；
Phase 4 追加 Auth 只读 `auth_get_status`（`{"authProvider":"codex_oauth"}` /
`"claude_official"`，枚举按 ensure_auth_provider 逐字核对）：隔离空库下真实
返回 Ok 的 `ManagedAuthStatus` 空状态（authenticated=false、accounts=[]），
断言对象含 provider/accounts 字段；不调用任何写命令；
Phase 5+ 追加 P0/P1a 只读批量断言 16 条（is_portable_mode/get_init_error/
codex_forces_multi_agent_v2/get_codex_session_compression/get_log_config/
get_hermes_memory_limits/get_skill_backups/has_codex_unify_history_backup/
get_agy_desktop_status/get_qoder_auth_status/get_app_config_dir_override +
下一批的 get_custom_icons/get_hermes_live_provider_ids/get_openclaw_tools/
get_opencode_default_model/get_rectifier_config，逐条源码核实无副作用，
断言 Ok+形状；第四批再追加 6 条（get_openclaw_model_catalog/
get_openclaw_agents_defaults/list_pi_prompt_templates/list_backup_locations/
get_claude_desktop_default_routes/get_pricing_model_source——跳过
get_skill_repo_tokens（凭据存储风险）与 get_desktop_app_status（forceRefresh
重扫）；get_pricing_model_source 的 args 无 serde rename、按实际键 app_type
传）；A-1 收尾批再加 3 条（get_model_pricing/list_db_backups/
get_preferred_tool_installation——前两条实现内含隔离库内的定价种子写与目录
枚举，不碰用户数据；第三条的返回结构 PreferredToolInstallation 只有
Serialize 无 rename_all ⇒ 输出为 snake_case `bundled_available`/`disabled_paths`，
首跑据此误判过一次并修正，backend 无错）与 get_app_mode 硬断言（**唯一合法键 `appType`**——backend
args.rs 已补 `#[serde(rename_all = "camelCase")]` 修复上轮抓到的键名 bug，
修复后 snake_case 变体反而不再可解析；断言 mode ∈ direct/route/stack；
set_* 写命令一律不调用）：

```cmd
<项目根>\target\release\cc-switch-host.exe --selftest
```

每步打印 `SELFTEST <step> OK/FAIL <关键输出>`，全部通过打印
`SELFTEST_ALL_OK` 退出 0。每次运行先删除 `<PRISM_ARTIFACT_ROOT>/rust-host/
selftest-home/.cc-switch` 再建全新隔离库（打印删除路径），不碰正常启动用的
`host-data`。实测（2026-12-23）注意一个真实 backend 行为：空库添加第一个
provider 后它即成为当前使用项，`delete_provider` 会拒绝「无法删除当前正在
使用的供应商」——selftest 因此加两个 provider 并先 `switch_provider` 切走
再删（模式与 UI 一致）。

`--smoke` 实测输出（2026-12-23，退出码 0；payload 是真实 backend
`AppSettings` 序列化，camelCase）：

```
ROOT_QML …\rust-host\qml\smoke.qml mode=smoke
BRIDGE_REGISTERED name=backend
BRIDGE_CALL requestId=r1 command=get_settings argsJson={}
WINDOW_ACTIVATED
BRIDGE_SMOKE_OK requestId=r1 ok=true payload={"showInTray":true,"minimizeToTrayOnClose":true,…}
EXEC=0
```

不带参数则加载 `../qml/App.qml`（2026-12-23 实测 `WINDOW_ACTIVATED`，外壳
渲染正常）。数据隔离目录 `<PRISM_ARTIFACT_ROOT>/rust-host/host-data/.cc-switch/`
下生成 `cc-switch.db`(+`-shm`/`-wal`) 与 `model-pricing.json`。

### --route-smoke：真实路由冒烟（Phase 3D）

```cmd
<项目根>\target\release\cc-switch-host.exe --route-smoke
```

与 app 模式相同启动（隔离 `CC_SWITCH_TEST_HOME`、HostOps、Bridge、加载
`../qml/App.qml`、activate），但**不进 exec 循环**：对契约键集
`mcp/prompts/usage/skills/plugins/sessions/apps/auth/settings/app:claude/
app:codex/app:gemini` 逐个经根元对象 `invokeString("navigatePage", key)`
切换，每步 `pump_events(900ms)` 让 Loader 懒加载页实例化并等页面命令回包
（root_probe.rs 同款驱动模式，无主线程死等 hack）。

判定：QML 监听器同步收集「QML 级 error」——Error severity 一律计入；
Warning 含 TypeError/ReferenceError/RangeError/is not a type/unavailable/
failed to load 关键词计入（PrismQML 缺元数据类 warning 不含这些特征，不计）。
正式判定脚本 run_judge.ps1 的失败标记同口径，另含两条后补标记（指挥官 2026-12-25
复核，负例 CliInstallSection.qml:99 验证）：以 `Error:` 开头的行、以及含
`Cannot assign to non-existent property` 的行均判失败，不得落到未分类。
每页打印 `ROUTE_SMOKE <key> OK` 或按原因聚合的 ERROR 行；全部通过打印
`ROUTE_SMOKE_ALL_OK pages=12` 退出 0，任一失败列 `ROUTE_SMOKE_FAIL
pages=… failed=…` 退出 1。

依赖与限制：
- 契约入口为根 QML `App.qml` 的 `navigatePage(key)`（内部经
  `shellHost.shellItem` alias → `AppShell.selectKey`，与侧栏点击同路径），
  宿主直接对 `load_root` 根句柄 `invokeString("navigatePage", key)`；
  无需深入内部对象树（AppShell 无 objectName 也不影响）。
- 各页在真实 backend 下会发命令；页面内错误态（后端 ok=false）不算 QML
  error，不计入失败——只有 QML 引擎级消息才计入。
- 构建前须确保暂存 `backend/`、`qml/` 已同步到项目最新（否则跑的是旧壳）。
- 每页 900 ms 泵送 × 12 页 ≈ 11 s，总时长约 12–15 s（含启动）。

### Phase 4：系统托盘集成

不带 `--smoke`/`--route-smoke`/`--selftest` 的交互启动会创建系统托盘图标与三项
最小菜单：**显示主窗口 / 打开托盘面板 / 退出**（`src/tray.rs`）。

接线事实（全部按 prism-host 0.11.1 源码核对，未猜）：

| 能力 | API | 出处 |
|---|---|---|
| 建托盘 | `App::create_system_tray_icon(icon, tooltip, menu_on_left_click)` | app.rs:201-213 |
| 菜单项+回调 | `SystemTray::add_action(text, TrayActionOptions{action_id,…}, cb)` | system_tray.rs:187 |
| 托盘点击 | `on_activated(Fn(i32))`（左键因 `menu_on_left_click=true` 直接弹菜单） | system_tray.rs:344 |
| 弹小窗 | `load_root(panel_shell_qml)` → `window_control(&new_root).resize(400,520).activate()`；`load_root` 每次返回最新根、`window_control` 每次重扫子树 | rootqml.rs:305-316、window.rs:358-360 |

**两个能力缺口（照源码如实列，不猜）**：

1. **QML 根信号无 per-object → Rust 通道**。prism-host 未导出 signal connect API
   （grep rootqml.rs/lib.rs 无 `connect`/`on_signal`），故 `TrayPanel.qml` 的
   `openMainRequested()`/`quitRequested()` 不能被 Rust 直接订阅。解决方式：新增
   `qml/tray_panel_shell.qml`（宿主自有文件）作为小窗根，其信号处理器转调新增的
   Bridge qinvokable **`backend.trayRequest(kind)`**（bridge.rs），与托盘菜单项共用
   Rust 入口 `tray::handle_panel_request`——即 README「二选一接线」里选的是
   **signal→backend 转发**这一路，`tray_panel_action` 命令由 TrayPanel.qml 自己发
   （上游链路保持），宿主不再重复响应，避免双份副作用。
2. **无「把任意 QML 装进新窗口」的公开 API**。`WindowType` 只有 Split/Bar/
   LeftNavigation（window.rs:23-27），`Window::add_overlay` 挂在既有窗口
   contentContainer 之下而非新窗口。因此小窗复用主窗同款形态：
   `FramelessWindowCore` 包一个 `Tray.TrayPanel`，尺寸 400×520（TrayPanel.qml
   `panelWidth`=400，取 400 避免裁切；任务书建议值 380 亦在此范围）。

其它限制：
- **`HostOps.tray_actions` 注入方式**（backend 新增字段，`Option<TrayActions>`）：
  `show_main` → 经全局槽取主根句柄后 `window_control().activate()`；句柄缺失时返回
  `Err("no main window…")` 而非静默成功。`quit` → `host::post_to_gui` 排队到 GUI
  线程调 `prismqml::quit()`（**不用 process::exit**：让 exec 正常返回、drop(app)、
  退出码判定不被截断）。`open_website` → 复用 `open_external_impl`（Windows 下
  http(s) 交默认关联程序即浏览器）。`toggle_lightweight` → 明确 Err 占位
  （轻量模式需 PrismQML 侧独立窗口构建能力，本轮无）。`hide_panel` → `None`
  （backend 注释允许留空，面板收起由 QML 自行处理）。
- **线程模型**：`tray_panel_action` 是 backend 的 `reg_sync!` 且经 dispatch 的
  `block_on` 在**调用方线程**执行——从 QML 发起时那是 worker 线程而非 GUI 线程。
  因此 bridge.rs 提供 `install_gui_poster(Pin<&mut BridgeBackend>)` 把
  `CxxQtThread` 存为类型擦除的全局排队器，`post_to_gui(cb)` 在已安装时排队到 GUI
  线程、未安装（headless 自检/早期）时就地同步执行并返回 false。托盘菜单回调
  本身已由 Qt 在 GUI 线程触发，无需再排队。
- 托盘只在交互模式创建（smoke/route-smoke 各自收尾函数退出，托盘不参与回归）。
  但窗口上下文（App + 主根句柄）经 `tray::register_window_context` 在**所有**
  模式下登记，故 smoke 里 QML 发 `tray_panel_action{show_main}` 也能正确激活主窗。
- `add_action` 回调是 `'static` 而 `SystemTray` 借用 `&mut App`，故 tray.rs 用
  `unsafe impl Send` 的 `AppPtr` 包装存全局槽；安全性依据是这些槽只被 Qt/GUI
  线程访问（单线程不变量）。
- 托盘图标用 PrismQML 模块内真实资源 `qrc:/qt/qml/PrismQML/controls/icons/fluent/
  AppGeneric.svg`（examples/basic.rs:312 同款 qrc URL）——项目 `qml/theme/` 下
  无 icons 目录、全仓无 `.ico`，故不用文件系统路径。**图标实际显示效果未实弹验证**。
- 关闭面板小窗只隐藏该窗口，进程继续运行（托盘仍在）——预期行为，非缺陷。

回归命令不变：`--smoke` / `--selftest` / `--route-smoke`（三者都不建托盘）。
交互验证（手工）：不带参数启动 → 系统托盘出现图标 → 左键弹菜单 → 「打开托盘面板」
弹出 400×520 小窗并加载 `qml/tray/TrayPanel.qml`、「显示主窗口」重新激活主窗、
「退出」结束进程。

### --tray-smoke：托盘集成自动验证（Phase 5）

```cmd
<项目根>\target\release\cc-switch-host.exe --tray-smoke
```

与 app 模式相同初始化（隔离 host-data、HostOps、Bridge、主窗口 `../qml/App.qml`），
不进 exec 循环，改由 `pump_events` 驱动三段验证后判定退出：

1. **icon**：调生产函数 `tray::setup_tray`（`create_system_tray_icon` + 三项
   `add_action` + `on_activated` + `show()`），返回 Ok 即 `TRAY_SMOKE icon OK`。
2. **panel**：经 `post_to_gui(handle_panel_request("open_panel"))` 走与托盘菜单
   「打开面板」**完全相同**的生产路径加载面板壳（不另写一份接线），泵送 1200 ms
   后比对 QML 失败收集器增量——为空即 `TRAY_SMOKE panel OK`。分类口径与
   route-smoke 一致（TypeError/ReferenceError/unavailable/failed to load 计 FAIL，
   纯 Warning 不计）。
3. **forward**：`handle_panel_request("show_main")` 后核对 last-request 槽与
   `TRAY_MAIN_ACTIVATED`——验证 `backend.trayRequest` 的同一实现体（bridge.rs 的
   trayRequest 就是直调它）。
4. **event**：投一个哨兵事件经 B4 通道，用 `host::delivered_event_count()` 断言
   排队闭包真的在 GUI 线程执行（计数 +1）。

全部通过打印 `TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event` 退出 0；任一失败列
`TRAY_SMOKE_FAIL <原因>` 退出 1。收尾靠 pump_events 超时返回而非定时器，无挂死风险。

**未覆盖项**：图标是否真的出现在系统托盘区、鼠标实际点击菜单项——两者需人工
验证（CLI 无法断言系统托盘 UI）。「打开面板」小窗的真实渲染外观同理。

## 文件

- `src/bridge.rs`：`#[cxx_qt::bridge] mod bridge_ffi`，`BridgeBackend` QObject
  （`call/response/event/observeResponse/quitSmoke`），`impl cxx_qt::Threading`
  + `CxxQtThread::queue` 把 worker 结果排队回 GUI 线程发信号；
  `dispatch_on_worker()` 进入宿主 tokio runtime 后调
  `cc_switch_lib::host::dispatch`，成功负载为 `Value` 的 JSON 文本，失败按
  CONTRACT §2 组装 `{"message":…}` + `ok=false`。
  **注意**：bridge 块内只能用文档注释（`///`），普通 `//` 会让宏展开报
  `non-foreign item macro in foreign item position: include`。
- `src/main.rs`：`App::new(None, Some(config), Some(false), None)` →
  `set_host_ops(HostOps{…})` → C++ 工厂建 Bridge → `register_object("backend")`
  → `load_root(plain path)` → `window_control` → `app.exec()` → 冒烟判定
  `BRIDGE_SMOKE_OK/FAIL`。开关：`--smoke` / `CC_SWITCH_HOST_SMOKE=1` 强制冒烟；
  `CC_SWITCH_HOST_QML=<path>` 显式覆盖根 QML（调试定位用，缺失即致命）。
  启动即安装 `install_qml_warning_listener`，QML 告警以 `QML_MSG tag=… file=…
  message=…` 打到 stderr（不可打印字符转义）——`QQmlApplicationEngine::load`
  的失败细节只走这条通道。
  `CC_SWITCH_TEST_HOME` 在任何 dispatch 之前指向 `<artifact>/host-data`
  （backend 路径解析只看该环境变量，`AppCtx` 单例以首次构造的目录为准）。
  `HostOps`（Phase 3B 起正常启动与 `--selftest` 共用同一 `build_host_ops`
  构造器）：`config_dir` 返回该隔离目录；`open_external` 经最小 Win32
  `ShellExecuteW` FFI（`#[link(name = "shell32")]`，零新 crate）实现——
  http(s) URL 走默认关联程序、目录用 `explore` 动词、不存在的路径先报明确
  错误不弹壳，非 Windows 为可编译占位；`open_app_config_folder` 目录缺失时
  先 `create_dir_all` 再用 explorer 打开；`pick_directory` 恒返回 `None`
  （见「已知限制」）。
- `src/lib.rs` / `src/backend_factory.cpp/.h`：lib 入口 re-export bridge；
  C++ 工厂 `new BridgeBackend`（cxx-qt 0.10 无 Rust 侧构造入口），include
  生成的 `cc-switch-prismqml-host/src/bridge.cxxqt.h`。
- `common-controls.manifest`：与 `backend/common-controls.manifest` 逐字节相同
  （md5 `201c94225ff45972fa89f4e51eee60ab`），勿单独改。
- `qml/smoke.qml`：`QtObject` 根 + `property QtObject appWindow: Fluent.Windows {}`，
  `Component.onCompleted` 调 `backend.call("r1","get_settings","{}")`；Timer
  必须是 `property Timer`（QtObject 无默认属性）。
- `build.rs`：登记 `src/bridge.rs` 与 `backend_factory.cpp`；嵌 Common-Controls
  v6 清单（见上节两个坑）。`Cargo.toml` 必须直接声明 `cxx = "1.0"` 依赖
  （否则 `cxx_qt::bridge` 宏展开报 `non-foreign item macro …`）。

## V1 便携发布包（package.ps1）

产物：`<项目>\dist\cc-switch-prismqml-v0.1.0\`（约 294 MB / 5081 文件，2026-12-24 实测）。
用法：`pwsh -NoProfile -ExecutionPolicy Bypass -File rust-host\package.ps1 [-ExeDir <path>]`
（默认从 `target\release` 取 exe；脚本随包分发一份作可复现证据）。不改全局配置、无安装器、无 Nuitka。

包结构与定位机制：

- `cc-switch.exe` + Qt DLL（包根）+ `plugins\<类型>\`（windeployqt 产出，插件类型目录建在 exe 同级而非 plugins\，脚本统一收编）。
- `run.cmd`：launcher，全 `%~dp0` 相对路径、**纯 ASCII + CRLF**（此前中文 rem 行在 GBK 码页下被 cmd 按字节错位切分，尾部 fragment 当命令执行 ⇒ stderr 冒 `'smQML' 不是内部或外部命令`；注释改英文后消除）。设 `QT_PLUGIN_PATH`、`QT_QPA_PLATFORM_PLUGIN_PATH`、`PRISM_ARTIFACT_ROOT=<pkg>\data`、`PRISMQML_QML_DIR=<pkg>\qml`（prism C++ 侧 `resolveImportPath` 优先读它，否则回退编译期注入的 <PrismQML 仓库> 源路径，Registry.cpp:84-105——发布机必须显式指定）、`CC_SWITCH_QML_ROOT=<pkg>\qml`、`CC_SWITCH_HOST_QML_DIR=<pkg>\qmlhost\qml` 后跑 exe。
- `main.rs` 配套改动：**两个** QML 根各自三级回退。项目 qml 树：①`CC_SWITCH_QML_ROOT` ②exe 同级 `qml\App.qml` 存在 ③`CARGO_MANIFEST_DIR/../qml`。宿主壳：①`CC_SWITCH_HOST_QML_DIR` ②exe 同级 `qmlhost\qml` ③`CARGO_MANIFEST_DIR/qml`。`PRISM_ARTIFACT_ROOT` 缺省加 exe 同级 `.artifacts` 回退。与既有调试变量 `CC_SWITCH_HOST_QML`（单文件覆盖、失败即致命）刻意区分命名。
- **两个根必须是兄弟目录，不能合并**（2026-12-24 shell 会话扫包发现的真缺陷）：`tray_panel_shell.qml` 的 `import "../../qml/tray"` 从自身目录上跳**两级**——dev 树 `<crate>\qml` → `<repo>\qml\tray` ✓；把壳文件并进 `<pkg>\qml\` 后同样的 `../../` 落到 `<pkg>` 之外 ⇒「no such directory」。更隐蔽的是该失败只产 Warning、不进 QML 失败收集器，`TRAY_SMOKE panel` 仍误报 OK（只有 tray.rs:177 的 `TRAY_PANEL_FAIL` 暴露真相）。故包内保持 `<pkg>\qml\` 与 `<pkg>\qmlhost\qml\` 并列，**不改写文件内容**。
- `qml\`：项目 qml 树 + PrismQML 组件整树（`<PrismQML 仓库>\...\prismqml\PrismQML` 只读复制；上游按目录原样安装，见其 cpp/CMakeLists.txt:591-607）+ windeployqt/qmlimportscanner 补拷的 Qt QML 模块。
- `qmlhost\qml\`：宿主壳 smoke.qml / tray_panel_shell.qml（`theme-probe.qml` 按指令排除：全仓零引用的陈旧探针，import `../theme` 是它旧位置残留；**源文件保留在 rust-host\qml\**，建议后续由壳会话裁决删除）。
- `shared\locales\prismqml\`：I18n.qml 经 `Qt.resolvedUrl("../../shared/…")` 相对定位，必须保持 `<pkg>\qml\theme → ..\..\shared` 关系。
- `data\`：隔离运行数据（`PRISM_ARTIFACT_ROOT`），可随时删。
- `MANIFEST.txt`：组件来源清单（VC 运行库取自 `%SystemRoot%\System32`，即 VC++ 2015-2022 redist 安装位置）。

打包脚本踩过的坑（均已修复，重跑幂等）：

1. windeployqt 遇中文 UNC 目标截断 ⇒ 一律在 ASCII 临时目录运行再拷入。
2. `--qmldir` 必须指向项目 qml 树，否则 qml 模块目录为空 ⇒「module "QtQuick.Window" is not installed」。
3. `--qmldir` 只扫项目树的 import；PrismQML 树另需 QtQuick.Effects 等 ⇒ 对 PrismQML 树再跑 `qmlimportscanner`（脚本内函数在 WinPS 5.1 有 `$args`/纯数组 JSON 两个坑，用 param() + 先展开后判空绕开）。
4. windeployqt 只部署「被 import 到」的模块 DLL；补拷模块的 plugin dll 依赖链是**传递**的（实测漏 Qt6QuickDialogs2Utils.dll ⇒「Cannot load library …qtquickdialogsplugin.dll」）⇒ 从包根全部 dll 起做导入表迭代闭包（objdump 读 PE 导入表），凡缺且 SDK bin 有的 Qt6* 一律补进包根。
5. robocopy 对中文 UNC 目标偶发 rc=16 空拷贝 ⇒ locales 改用 Copy-Item 逐文件。
6. prism C++ 侧 import path 独立于 Rust 侧 QML 根：不设 `PRISMQML_QML_DIR` 时回退编译期 <PrismQML 仓库> ⇒ 干净路径下 route-smoke 仍读到源树文件。

验证（2026-12-24，兄弟目录布局修正后复测；185 版 exe）：

- **dev 路径**（staging + T: 映射）：四回归全 EXIT=0，且 `TRAY_PANEL_SHOWN …rust-host\qml\tray_panel_shell.qml size=400x520` 证明壳真加载成功。
- **干净路径验收**（包整体复制到 `D:\ccswclean`，W: subst 指向它，清空 data 后跑）：四回归全 EXIT=0；`TRAY_PANEL_SHOWN W:\qmlhost\qml\tray_panel_shell.qml` 为包内壳真实加载的证据行；四个输出中 `no such directory` / `not installed` / `Cannot load` 计 **0**，`<PrismQML 仓库>` 与暂存目录引用 **0** 处；数据全部落在 `<pkg>\data\rust-host\{host-data,selftest-home,selftest-outside.png}`。
- **进程模块清单核验**（185 版之前那轮）：`$proc.Modules` 采样 112 个已加载模块，来自 `<Qt 目录>`/`<PrismQML 仓库>*` 的 0 个，非包内非系统目录 0 个。
- 必带资源核对：`qml\lib\api.js` ✓；pages mock/presets js 11 个（与项目源同数）✓；`shared\locales\prismqml` 8 json ✓；PrismQML 整树含 icons/fluent SVG 2497 个（与源逐一相等）、i18n/*.json、shaders、_internal、各级 qmldir ✓。

打包脚本另两处踩坑（本轮新增，均已修）：

7. **相对导入少一层父目录**（见上「两个根必须是兄弟目录」条）：曾尝试在包内造 `<pkg>\qml\qml\tray\` 镜像层去凑 `../../`——错的，`../../` 是从 `<pkg>\qml` 再上跳两级到 `<pkg>`，镜像层落在错误一侧。正解是壳文件留在 `<pkg>\qmlhost\qml\`。
8. `Copy-Item <src>\*.qml <dst>\qml`（目标目录不存在时）不建目录，而是生成一个名为 `qml` 的**普通文件**（内容是第一个匹配文件），真正的 `qmlhost\qml\` 反而没建 ⇒ 必须先 `New-Item -ItemType Directory`，并在拷后校验容器属性。

已知缺口（如实）：console 子系统保持上游行为未改（改＝行为变化，按审计决策列为已知限制）；默认数据目录仍为上游行为（真实 `%USERPROFILE%\.cc-switch`），包内验收用宿主自建的隔离 home；debug 后缀 dll 变体与非 Qt 系统库（OCI/ODBC32/WINHTTP 等）不在闭包内（SDK bin 无对应可拷，实际加载链未用到）；「与 D: 完全无关」的结论基于本机 Modules 采样，未在真无 `<Qt 目录>`／`<PrismQML 仓库>` 的机器上实测。

## 已知限制

### route-smoke 分类器豁免的两类 QML Warning（2026-12-25，指挥官裁决 A）

**根因**：PrismQML 库内 `callLater` 在 Loader 销毁后才触发。由 shell 会话的
六组对照实验坐实——只开 settings 页停留时 0 条，切走才出现。同一根因表现成
两类文本，故同口径豁免：

| 表现 | 位置 | 豁免方式 |
|---|---|---|
| `QQmlVMEMetaObject: Internal error - attempted to evaluate a function in an invalid context` | settings 页切换时 10 条 | `QML_WARNING_EXACT_EXEMPT`（main.rs），**message 精确匹配** |
| `Property 'sync' … is not a function` / `Property '_getItemText' … is not a function` | `ComboBoxCore.qml:145` / `:177` | `QML_WARNING_WHITELIST`，按 (file, line) |

两张表都**只豁免 Warning severity**；Error 一律计入（真错误不豁免）。精确匹配
用 trim 后全等而非包含——包含匹配会让任何顺带提到该串的其它错误被误豁免。
详细对照实验见 shell 会话的 README（`qml/` 侧）。

### Phase 6：写路径隔离冒烟（--selftest 末段）

首次把**写命令**纳入 selftest。选取判据是「能逐层证实落点在隔离目录内」，
证据链写进代码注释：`rename_db_backup`/`delete_db_backup` →
`Database::rename_backup`/`delete_backup`（database/backup.rs:1343/:1406），
其路径为 `get_app_config_dir().join("backups").join(filename)`（:1411）；
`get_app_config_dir`（config.rs:331-350）先查 app_store override，否则取
`get_home_dir().join(".cc-switch")`（:326-328），而 `get_home_dir`
（config.rs:22-31）优先 `CC_SWITCH_TEST_HOME` 且 Windows 分支显式短路、
不让 HOME 回退把测试指向真实用户库 ⇒ 全部落在 `<selftest-home>/.cc-switch/backups`。

三步断言：`create_db_backup`（真实备份全链：创建→list 可见→delete 消失；落点同经
`get_app_config_dir()` 解析——backup.rs:643+ db_path.parent().join("backups")，
临时文件也在该目录且非 .db 后缀对 list 不可见）→ 造探针文件 → list 可见 →
rename 后旧名消失新名出现 → delete 后消失；
外加一条负例（`../escape.db` 必须被 `validate_backup_filename`
（backup.rs:1246-1266）拒绝且不产生副作用）。`list_db_backups` 的判定按真实
形状：`Vec<BackupEntry>` 且 BackupEntry 带 `rename_all="camelCase"`
（backup.rs:167-173）⇒ 对象数组含 `filename`。探针文件名遵守同一套校验规则
（单分量、无 `..`/`/`/`\`/`:`、以 `.db` 结尾）。收尾兜底清理探针。

**刻意未纳入的写命令**（未逐条取证路径解析，宁缺毋滥）：
set_openclaw_env / upsert_pi_prompt_template / write_workspace_file / read_workspace_file
走各自 config 模块的路径解析而非 `config_dir`；set_global_proxy_url 与
delete_env_vars 触碰代理设置与 shell 环境；restore_skill_backup /
delete_skill_backup 会动 live skill 目录；restore_db_backup 会替换主库。
这些留待逐条确认隔离性后再扩。

### B4 事件发射通道（HostOps.emit_event，宿主侧）

线程链路：backend 在 worker/任意线程调 `emit_event(name, payload_json)` →
`host::emit_backend_event` → 全局槽里的 `EventEmitter` → `CxxQtThread::queue`
→ GUI 线程发 `event(name, payloadJson)` 信号 → `App.qml` 既有 Connections
`onEvent` → `lib/api.js`。**主线程零阻塞、worker 线程零等待**；未安装发射器时
打 `BRIDGE_EVENT_DROPPED name=…` 并丢弃（不 panic——事件是通知性副作用）。

安装点在 `register_object` **之前**（此时仍持有 `Pin<&mut BridgeBackend>`，
`qt_thread()` 可用）：`install_event_emitter` 取出绑定实例的 CxxQtThread 存入
全局槽。与 `install_gui_poster` 分开两个槽是因为用途不同——前者专职发 event
信号，后者供 tray_actions 跑任意闭包。

模式差异（`build_host_ops(config_dir, EventsMode)`）：交互模式 `EventsMode::Bridge`
接真实发射器；`--selftest` 用 `EventsMode::Capture`——把事件收进
`CAPTURED_EVENTS` 全局槽供断言（不经 GUI，因自检无 Qt），验证的是 backend
emit→payload 形状这一段；另有一个 `EventsMode::None` 分支保留给「确证无通道
时不 panic」的场景。

已落地的验证（2026-12-24）：
- **payload 形状**（--selftest d3 步）：`switch_provider` 后断言捕获到
  `provider-switched` 与 `proxy-flags-changed` 两事件、各含 4 个 camelCase 键
  （appType/proxyEnabled/autoFailoverEnabled/providerId，逐字对照 backend
  host/mod.rs:962-968 的 emit 调用与 :111-127 的 switched_payload）。
- **GUI 投递跳**（--tray-smoke 第④步 `event`）：投一个哨兵事件后经
  `host::delivered_event_count()` 核对「排队闭包真的在 GUI 线程执行」（计数 +1）。
  这条证明 worker→CxxQtThread→GUI 的最后一跳可达，且不依赖 QML 侧回显、无副作用。

**覆盖缺口（如实）**：信号到达 QML 之后那一段仍未自动验证——`delivered_event_count`
只计到「闭包开始执行」，而 `App.qml` 的 `onEvent → lib/api.js` 是否真正消费该事件、
UI 是否响应，需要建窗+人工或新增 QML 侧回执才能断言（本轮未做）。

### B 类 Channel 替代批断言（--selftest 末段 x1–x4）

契约出处 `docs/backend/INVENTORY.md`「B 类 Channel 替代契约」节；样本格式逐条从
backend 源码读出（不猜）：会话根 `<home>/.claude/projects`
（`session_manager/mod.rs:338` provider_roots 的 claude 分支）、jsonl 记录形状
（`providers/claude.rs:1459-1509` RawRecord + `:695` push_user）、ImageRef
（`model.rs:360-382`，tag=kind、字段 camelCase）、ContentRef Jsonl 的 offset/len
口径（`providers/utils.rs` LineSpans::next_line 含行尾 `\n`）。

| 步骤 | 断言 | 关键判据来源 |
|---|---|---|
| x1 stream_session_messages | 立即返回 `{requestId}`；随后事件序列严格 header→messages*→done，全部带同一 requestId；header 含 total/turns/cached/parseMs 四键 | host/mod.rs:2012-2057；model.rs:386-409 |
| x2 get_session_image | inline 小 PNG 返回 `{mediaType,base64}` 且 base64 解码逐字节等于原字节；local_file 指向会话 root 外 ⇒ 必须报错 | host/mod.rs:2063-2085；content.rs:594 load_image → :682 read_local_image 白名单 |
| x3 start_mcp_connectivity_checks | 空 serverIds 与不存在 id 各返回 `{requestId}`，且各收到一帧 `:done`（received=0）——total==0 分支同步必发（契约新增帧，否则 QML 永远停在 checking） | host/mod.rs total==0 分支 + mcp_connectivity.rs:84-105 空集合语义 |
| x4 cancel_mcp_connectivity_checks | 未知 batchId 不 panic、返回 null；缺 batchId 报错 | mcp_connectivity.rs:107-111 no-op；host/mod.rs reg_sync 分支 |

事件到达走 `EventsMode::Capture` 槽，故每步用轮询等待（上限 5 s）而非固定 sleep；
x3/x4 另需 backend 已注册这两条命令——未注册时报 `SKIPPED not-registered yet`
而不是 FAIL（环境前置）。

**实测通过（2026-12-24，backend 四处编译错误修复后统一构建）**：

```
SELFTEST stream-session returns-requestId OK {"requestId":"3bcf958e-…"}
SELFTEST stream-header OK total=1 turns=1 cached=false parseMs=7
SELFTEST session-image OK mediaType=image/png base64Len=12 decodedLen=8
SELFTEST session-image outside-rejected OK err=图片不在会话项目或工具目录内，无法预览
SELFTEST mcp-checks zero-total OK done-received-0 frames=1
SELFTEST mcp-checks unknown-id OK done-received-0 frames=2
SELFTEST mcp-cancel unknown-batch OK Null
SELFTEST mcp-cancel missing-batchId rejected OK err=缺少参数 batchId
SELFTEST_ALL_OK
```

四回归同轮全 EXIT=0（smoke BRIDGE_SMOKE_OK / selftest SELFTEST_ALL_OK /
route-smoke ROUTE_SMOKE_ALL_OK pages=12 / tray-smoke steps=icon,panel,forward,event）。

本批修掉的 backend 侧编译错误（`backend/src/host/mod.rs`，宿主会话代改，指令授权）：
- `:1993` E0599 `serde_json::Map::drain` 在解析到的 serde_json 1.0.157 中不存在
  （drain 是 indexmap 的 API）⇒ 改 `keys()` 收集 + 逐键 `remove` 搬值，保留原顺序。
- `:2057` E0382 `request_id` 移进 `tokio::spawn` 后又被返回体借用 ⇒ 先
  `let return_id = request_id.clone()`，返回体改用 `return_id`。
- `:2082` E0521 借用的 `image: &ImageRef` 逃逸出 `spawn_blocking` ⇒ 进闭包前
  `image.clone()`（ImageRef 只含 String/ContentRef，克隆成本低）。
- `:1028` E0282 `reg_sync!` 闭包参数无类型可推断 ⇒ 显式标注 `|_args: &Value|`。

契约文档一处与实现不符（已在断言侧按实现修正并记档）：INVENTORY 表写
`start_mcp_connectivity_checks:done`「收齐 serverIds 条数」，但实现对 total==0
（空列表或 id 全不存在）走**同步必发**一帧 `received:0` 的分支——否则 headless
无 Channel 关闭信号时 QML 永远停在 checking。

### V1.2 P1 七条断言（--selftest 末段 y1–y7，第十一批）

契约出处 `docs/backend/INVENTORY.md`「V1.2 P1 七条契约」节。**只测不依赖网络与
真实账号的部分**；键名逐条核过上游 serde derive（`rename_all="camelCase"`）。

| 步 | 命令 | 断言 | 判据来源 |
|---|---|---|---|
| y1 | get_claude_login_switch | 返回对象且 `active` 为 bool（blocked/live 允许 null） | claude_account.rs:56-76 |
| y2 | restore_codex_unified_history | `{restoredJsonlFiles,restoredStateRows}` 两键齐全 **或** 带 `skippedReason`（隔离 home 无备份 ⇒ 实测走 no_backup_ledger 分支） | settings.rs:329-336 + codex_history_migration.rs:554-583 |
| y3 | acknowledge_codex_stale_clients | 返回 `null` 不 panic | proxy.rs:168-176（Result<(),String>） |
| y4 | get_opencode_models | Ok ⇒ 必须是数组且元素含 providerId/modelId；Err ⇒ 记 SKIPPED-by-environment（本机无 opencode CLI） | model_fetch.rs:10-14 |
| y5 | get_agy_models | 负例：`apiKey` 传整数 ⇒ 反序列化报错（两键皆 `#[serde(default)]`，空对象是合法输入，故负例只能测类型不符）；空对象结果按环境记录 | args.rs:786-791 |
| y6 | test_api_endpoints | ①空 urls ⇒ `[]`（speedtest.rs:30-32 直返，不发请求）；②`http://127.0.0.1:1/…` + timeoutSecs=1 ⇒ 每条带 `error` 字段。**注意** 实现把 timeoutSecs 夹到 [2,…]（:123-126），传 1 实际按 2 秒计，故不断言耗时 | speedtest.rs:26-126 |
| y7 | search_skills_sh | 负例：缺 offset、缺 limit+offset 各必须在反序列化阶段报错 ⇒ 不发 https | args.rs:413-419（三键全必填） |

实测（2026-12-24，192 版 backend + 收紧后的判定规则）：

```
SELFTEST claude-login-switch OK active=true keys=["active","blocked","live"]
SELFTEST codex-restore-history OK counts=true skippedReason=Some("no_backup_ledger")
SELFTEST ack-codex-stale OK null
SELFTEST opencode-models SKIPPED-by-environment err=opencode is not installed
SELFTEST agy-models bad-type rejected OK err=参数解析失败: invalid type: integer `42`, expected a string
SELFTEST agy-models empty-args SKIPPED-by-environment err=Antigravity CLI is unavailable or disabled; check Apps settings
SELFTEST api-endpoints empty-urls OK []
SELFTEST api-endpoints unreachable OK entries=1 err=请求超时
SELFTEST skills-search missing-offset rejected OK err=参数解析失败: missing field `offset`
SELFTEST skills-search missing-limit-offset rejected OK err=参数解析失败: missing field `limit`
SELFTEST_ALL_OK
```

y4/y5 两条落在 SKIPPED-by-environment 是**如实结果不是失败**：本机没装 opencode
CLI、agy CLI 也未启用；断言区分「返回形状违约」（FAIL）与「环境不具备」（SKIPPED）。

### 判定收紧（指挥官 2026-12-24）

- **tray-smoke panel 步**：除 QML 失败收集器增量外，另核 `host::tray::take_panel_load_failures()==0`
  **且** `take_panel_shown_count()==1`。前者堵「load_root 失败只 eprintln、不进收集器」
  的漏判（tray.rs 原 :177），后者给正向证据（弱判据「无失败」在 load_root 根本没被
  调用时也会通过）。成功标记行随之变为
  `TRAY_SMOKE panel OK shell=… shown=1 loadFailures=0`。
- **smoke**：`smoke_verdict` 增加 QML 失败判定——桥接响应正确但根组件或其 import
  有加载类失败时判 FAIL（`BRIDGE_SMOKE_QML_ERROR` 逐条打印）。收集条件从
  「route/tray-smoke」扩到也包含 smoke。
- **classify_qml_failure 标记表 7→10**：新增 `no such directory` / `is not installed` /
  `Cannot load`。此前只有 TypeError/unavailable 一类**下游**症状计入，导致
  「相对导入目录不存在」这类**根因** Warning 逃过判定——包内 tray 壳假阳性的成因之一。
- **白名单**：`ComboBoxCore.qml:145/:177` 两条 TypeError 豁免（仅 Warning；Error
  severity 不豁免）。这是 PrismQML 控件库自身行为，每页导航都重复出现，计入会让
  route-smoke 恒判失败。判据＝消息 file 含该文件名且 line 相等。

## V1.3 宿主能力可行性（Qt/cxx-qt 侧评估，只读调研）

契约出处 `docs/backend/INVENTORY.md`「V1.3 HostOps 能力扩展契约」（2026-12-24，
五个新字段全 `Option<Arc<dyn Fn…>>`）。本节逐条给 Qt API、线程约束、结果回传方式
与风险。**签名以 INVENTORY 为准，落码前再对一次**（backend 契约可能微调）。

### 前置事实（逐条核过源码，非推测）

| 事实 | 证据 |
|---|---|
| prism **已公开链接 Qt6::Widgets** | prism-host build.rs:31-43 `PRISM_QT_MODULES` 含 `"Widgets"`；cpp/CMakeLists.txt:12,110 同列 |
| 本 crate exe 已链 Qt6Widgets.dll | `objdump -p target/release/cc-switch-host.exe` 的 DLL Name 列表含 `Qt6Widgets.dll` |
| cxx-qt-lib **不含** QFileDialog/QProcess/QFile 绑定 | `cxx-qt-lib-0.10*/src/core/` 共 69 个文件，grep `qprocess\|qfile\b\|qdir` 命中 0 |
| 可用 feature 只有 qt_gui/qt_qml/qt_quickcontrols | cxx-qt-lib-0.10 Cargo.toml:63-65（无 widgets 特性） |
| C++ 侧有现成挂钩点 | build.rs:60-66 已把 `src/backend_factory.cpp` 编进 cxx-qt builder，且 `cc.include("src")` ⇒ 加一个 .cpp/.h 即可扩 foreign 函数 |
| GUI 线程排队器已存在 | bridge.rs:118-142 `install_gui_poster` + `post_to_gui`（CxxQtThread::queue，类型擦除全局槽） |
| 事件发射器同款机制 | bridge.rs:172+ `install_event_emitter`（B4 那套），可照抄给对话框回程 |

⇒ **结论先行**：凡需要 Qt Widgets 的能力（A 对话框），必须自己写 C++ shim
（prism-host 没导出 QFileDialog 封装，cxx-qt-lib 也没绑定）；凡能用 Win32/std
解决的能力（B/C/D/E）**不必碰 Qt**，直接沿用既有 ShellExecuteW/explorer/spawn 先例。

### 逐能力可行性表

| 能力 | 推荐 Qt/系统 API | 调用线程 | 结果回传 | 复杂度 | 关键风险 |
|---|---|---|---|---|---|
| **B `reveal_path`** | **不用 Qt**：`explorer.exe /select,<file>`（文件）或 `explorer <dir>`（目录）；或直接复用既有 `shell_execute`（main.rs:37 ShellExecuteW） | worker，**可同步阻塞**（秒级返回） | 同步 `Result<(),String>` 直返 | 低 | Windows `\\?\` 前缀须先去（上游 dunce::simplified，host_open.rs:57-59）；目录/文件语义不同（目录→进入，文件→选中），判错会得到"停在上一级"的老 bug（上游 #10290） |
| **C `open_path`** | 同 B：`explorer <path>` 或 ShellExecuteW "open" | worker，可同步阻塞 | 同步直返 | 低 | 与 B 共用实现，仅 verb 不同；路径不存在时先报明确错误（现有 `open_app_config_folder_impl` main.rs:368-383 是同型先例） |
| **D `launch_process`** | **不用 Qt**：`std::process::Command::spawn`（+ `.creation_flags(CREATE_NO_WINDOW)` 视 label 而定） | worker，spawn 即返**不等子进程** | 同步 `Result<(),String>`（spawn 句柄即弃） | 中 | ①Windows 终端形态分歧大（conhost/powershell/wt），三条解锁命令分属三页面语义不同；②子进程 stdio 继承会让父进程退出时被牵连——须显式 `Stdio::null()` 或 detach；③`args: Vec<String>` 需转 `OsString`（中文路径经 `to_string_lossy` 会丢编码） |
| **E `restart_app`** | `QProcess::startDetached(current_exe)` ＋ `prismqml::quit()`；**无需 Qt** 亦可：`std::process::Command::spawn(current_exe)` + detach | worker 触发 → **收尾必须在 GUI 线程** | fire-and-forget：`Ok(())`＝已提交 | **高** | 见下「E 的收尾顺序」——四条资源都有退出竞态 |
| **A `pick_file` + `post_dialog_result`** | **必须写 C++ shim**：`QFileDialog::getOpenFileName/getSaveFileName(parent, caption, dir, filter)`（QFileDialog.h:160/175 静态便利版内部即 exec） | **GUI 线程**弹框并跑模态循环 | 经 `post_dialog_result(requestId, Option<path>)` 回投（照抄 B4 EventEmitter 的 CxxQtThread 排队） | **最高** | 见下「A 的三条硬约束」 |

### A 的三条硬约束（唯一需要新 C++ 代码的能力）

1. **为什么必须两个字段**：命令 future 在 tokio worker 上，Qt 对话框要在 GUI 线程
   弹并跑自己的事件循环。单字段同步签名 ⇒ 实现在 worker 里 `block_on` GUI ⇒ 死锁。
   INVENTORY 已如此设计，宿主侧要维护 `requestId ↔ 对话框` 映射并在关闭后回投。
2. **`exec()` vs `open()`**：`QFileDialog::exec()`（静态便利函数内部用的就是它）
   在 GUI 线程内**自跑**嵌套事件循环，因此对主线程预算是"占用"而非"阻塞等待"
   —— 它不违反 8ms 规则的关键在于：**由 post_to_gui 排队触发、且排队动作本身
   只花入队时间**。若改用非阻塞 `open()` + `finished` 信号，则需要在 C++ shim 里
   自己接信号再回调 Rust，多一层生命周期管理（对话框 QObject 必须堆分配并防提前
   析构）。建议：**先用 `exec()` 版静态便利函数**（改动最小），确认体验后再评估
   `open()`。**风险**：`exec()` 期间 GUI 线程被对话框占据，此时若 backend 正等
   一个需要 GUI 线程处理的事件（如 emit_event 排队），该事件会延后到用户关掉
   对话框——不会死锁（模态循环仍在泵事件），但会有可感知的延迟。
3. **parent 窗口**：静态便利函数的 parent 形参是 `QWidget*`，而本应用根窗口是
   QQuickWindow（prism `App::create_window` 返回的是 QML Window 体系）。传 nullptr
   可编译通过，代价是对话框**不在主窗之上居中/不随主窗置灰**。PrismQML 有
   `winIdFromVariant/winIdFromObject`（MicaManager.h:42、NativeWindow.h:56）能拿
   HWND，但那是给 DWM/Mica 用的静态工具、导出面未在 rust 侧暴露 ⇒ 需要新 shim
   暴露一个"取当前活动窗口 HWND"的 foreign 函数，或接受 nullptr。**建议先 nullptr
   落地并记为已知视觉差异**（属"可感知效果变化"，按全局规则 22 需用户同意）。

### E 的收尾顺序（四条资源都有竞态，必须有序）

参照上游 `restart_process`（src-tauri/src/lib.rs:2585-2593）与
`cleanup_before_exit`（backend lib.rs:2200-2218），映射到本宿主：

| 序 | 动作 | 依据 | 竞态说明 |
|---|---|---|---|
| 1 | `tray.set_visible(false)` 移除托盘图标 | 上游 :2251-2264 | **必须先做**：托盘 `SystemTray` 借用 `&mut App`（tray.rs 模块头第 2 条），若在 quit 之后还碰它就是悬垂。tray.rs 目前**没有保存 SystemTray 句柄**（setup_tray 内局部变量，:81）⇒ 需新增全局槽存句柄或改为存"可隐藏"闭包 |
| 2 | 通知 backend 做退出清理（detach 代理、WAL checkpoint、删墓碑） | lib.rs:2200-2218 | 需要新的 HostOps 钩子或复用 emit_event；**清理最长 8 s**（SYSTEM_EXIT_CLEANUP_TIMEOUT，lib.rs:2227），故必须限时等待而非无限等 |
| 3 | spawn 新进程（`current_exe` + 原样 argv/env） | 上游 tauri::process::restart | 便携包场景须带上 launcher 设的环境变量（PRISMQML_QML_DIR/CC_SWITCH_QML_ROOT 等），否则新实例回落编译期路径 ⇒ 必须从 `std::env::vars()` 继承 |
| 4 | `prismqml::quit()`（app.rs:577 自由函数） | — | 必须在 spawn **之后**；quit 之前 drop App 会让 CxxQtThread 失效 |
| 5 | tokio runtime 处理 | 本宿主 main.rs:792 自建 multi-thread runtime | `Runtime` 在 `main` 栈上，进程 exit 时直接消失——**不要**调 `runtime.shutdown_timeout()`（它会等所有任务，含 backend 的 db_task），否则 8 s 清理会被拖成更久。建议 spawn 完新进程后直接 `std::process::exit(code)`，跳过优雅 shutdown |

**未决问题（需指挥官/backend 定）**：`restart_app` 的「保存窗口状态」一步（上游
settings.rs:414 `save_window_state_before_exit`）在本宿主没有对应物——prism-host
无窗口几何持久化 API（grep window.rs 无 save/restore geometry）。要么这一步留空
（重启后窗口尺寸回默认），要么另做。

### 建议落地顺序（与 INVENTORY 优先序一致，附宿主侧补充）

1. **B+C 一批**：纯 Win32，零 Qt 依赖，共用实现，风险最低 —— 宿主侧改动约 40 行。
2. **A 一批**：唯一要写 C++ shim 的（新增 `src/file_dialog.cpp/.h` + bridge 内
   foreign 函数），并需 requestId 映射表 + 超时（INVENTORY 建议 5 min）+ 打包侧
   确认 `plugins\styles\`（qmodernwindowsstyle.dll）已在包内 —— 已核实**在**。
3. **D 一批**：Windows 终端形态需实测三种 label 的真实行为。
4. **E 最后**：五条收尾步骤 + tray 句柄槽改造，且"保存窗口状态"待裁决。

### 风险汇总（按严重度）

| # | 风险 | 影响能力 | 缓解 |
|---|---|---|---|
| 🔴1 | A 的 C++ shim 是唯一新代码面，且 prism-host/cxx-qt-lib 都无现成绑定 | A | 先做最小 spike：只弹 `getOpenFileName(parent=nullptr)` 并把选中路径经 post_dialog_result 回投，验证死锁假设 |
| 🔴2 | E 的托盘句柄未保存 ⇒ 现状无法在 quit 前隐藏图标 | E | tray.rs 加全局槽；否则重启后系统托盘残留幽灵图标 |
| 🟡3 | `exec()` 模态期间 GUI 线程被占，backend 的 GUI 排队事件延后 | A | 可感知延迟，非死锁；若不可接受再换 `open()`+信号 |
| 🟡4 | parent 传 nullptr 导致对话框不居中/不置灰（视觉差异） | A | 按规则 22 需用户同意，或补 HWND shim |
| 🟡5 | D 的子进程 stdio 继承 + args 中文编码 | D | `Stdio::null()` + `OsString` 转换，勿用 `to_string_lossy` |
| 🟡6 | E 的 restart 须继承 launcher 环境变量，便携包才不会丢 QML 根 | E | `Command::envs()` 全量继承 |
| ⚪7 | 「保存窗口状态」无对应 API | E | 待裁决（留空 or 另做） |

签名核对状态：本节按 INVENTORY 1679-1800 行的 Rust 签名写；**backend 落码后须
再对一次**（尤其 `post_dialog_result` 的参数顺序与 `launch_process` 的四参语义）。

### B+C 已落地（第十二批，2026-12-24 写码 + 静态自检通过）

指挥官裁决三条已并入本批范围：tray 句柄槽留给 E 批、A 批要补 HWND shim 且动手前
先 spike、「保存窗口状态」本期不做列入已知限制。

注入实现（main.rs `build_host_ops`）：

| 能力 | 实现 | 为什么不用另一种 |
|---|---|---|
| `reveal_path` | `std::process::Command::new("explorer").arg(format!("/select,{target}"))` | ShellExecuteW 无「选中」verb；`/select,<path>` 含空格时**必须走独立 arg**（CreateProcess 引号规则处理），拼 shell 字符串会被切开 |
| `open_path` | 复用既有 `shell_execute`（目录 `"explore"` / 文件默认关联），前置存在性检查 | 与 open_external/open_app_config_folder 同型先例，不引新机制 |

两实现都是 worker 线程可同步阻塞（explorer/ShellExecute 秒级返回），符合契约表 B/C 行。
explorer.exe 退出码不可靠（常返 1 即便成功），故只判 spawn 成功、不把退出码当失败。

selftest 用**记录型假实现**（`EventsMode::Capture` 分支）：只把收到的路径记进
`REVEAL_CALLS`/`OPEN_PATH_CALLS` 两个全局槽，不弹 explorer——否则断言流程会被模态
窗口挂住。判据因此是「backend 交给宿主的字符串」而非资源管理器窗口。

z 系列断言实测（199 版 backend，四件套全 EXIT=0）：

```
SELFTEST reveal-session OK hostReceived=…\selftest-home\.cc-switch\backups\selftest-reveal-target.txt
SELFTEST reveal-missing rejected-before-host OK err=路径不存在: …
SELFTEST reveal-relative rejected-before-host OK err=路径无效（需要绝对路径）: relative/dir/x.txt
SELFTEST reveal-missing-arg rejected OK err=缺少参数 path
SELFTEST open-skills-dir OK hostReceived=…\selftest-home\.cc-switch\skills
SELFTEST skills-dir-string OK len=107
SELFTEST_ALL_OK
```

负例三条全部证明「**在 backend 校验处就被拒、宿主回调一次未被调用**」（判据是调用
计数增量，不是错误文案）——即不会弹窗。正例两条断言宿主收到的正是去
`\\?\` 前缀后的规范路径。

本批踩到的两个自造坑（已修，记此避免重犯）：
1. 期望值忘了同样去 `\\?\` 前缀 —— canonicalize 给的是带前缀形态而 backend 交宿主
   前做了 simplify_public，直接比字符串必 FAIL。
2. z3 在 dispatch **之前** canonicalize skills 目录，而"建目录"正是命令的职责 ⇒
   报 os error 2。凡「命令自己创建产物」的正例，期望值必须在 dispatch 之后取。

**backend 侧待修（未代改，按职责归属回报）**：`host/mod.rs:1090`
`reg_sync!("reveal_session_path", |args| {…})` 闭包参数缺类型标注 ⇒ E0282（与本批
之前修掉的 :1028 同类）。本轮只在暂存树加了 `|args: &Value|` 以完成宿主侧编译验证，
**项目树未改**。另 `config.rs:149` 有一条 `let mut candidate` 的 unused_mut 警告。

## V1.3 A 批 spike 计划（文件对话框，只读调研 + 设计）

目标：验证「GUI 线程弹原生文件对话框、结果经 `post_dialog_result` 回投」这条链路
在没有先例的情况下真能跑通，并定下 owner HWND 方案。**推荐路线：Win32 IFileDialog
（`windows` crate），不用 QFileDialog。**理由见下。

### 1. 最小 spike 范围

C++ shim（新增 `src/file_dialog.cpp` + `src/file_dialog.h`，仿 `backend_factory.cpp`
先例）只做一件事：给一个 owner HWND，弹模态 open/save 对话框，返回选中路径或空。

```cpp
// src/file_dialog.h —— spike 版只要两个自由函数，不做生命周期管理
#pragma once
#include <cstddef>   // std::size_t（qulonglong/HWND 的整数形态）

// owner 为 0 表示无父窗口（退化形态，spike 也允许，用于对照视觉差异）。
// 返回堆上 char*（UTF-8 路径），调用方用 free_file_dialog_string 释放；
// 用户取消返回 nullptr。**在调用线程阻塞**直到对话框关闭。
const char *file_dialog_show(
    std::size_t owner_hwnd, const char *title,
    const char *filter_desc, const char *filter_spec,
    const char *default_name, int save_mode);

void free_file_dialog_string(const char *text);
```

Rust 侧对应 foreign 声明进 `bridge.rs` 的既有 `unsafe extern "C++"` 块（照
`backend_factory.h` 的 include + fn 两行形态），build.rs **无需改动**——它已经把
`cc.include("src")` 与 `cc.file("src/backend_factory.cpp")` 接好（build.rs:60-66），
只需再加一行 `.cc.file("src/file_dialog.cpp")`：

```rust
// build.rs 现有块内追加一行（其余不动）
let builder = unsafe {
    cxx_qt_build::CxxQtBuilder::new()
        .file("src/bridge.rs")
        .cc_builder(|cc| {
            cc.include("src");
            cc.flag_if_supported("/utf-8");
            cc.file("src/backend_factory.cpp");
            cc.file("src/file_dialog.cpp");   // ← 新增
        })
};
```

owner HWND 的来源（**关键设计点**）：主窗口是 QQuickWindow，`winId()` 不是
Q_PROPERTY（Qt 6.11.1 `include/QtGui/qwindow.h:134` 只有 `WId winId() const;`，
无 Q_PROPERTY 包裹），故 **QML 侧拿不到 winId**（实测 strings 扫 Qt6Gui.dll/
Qt6Qml.dll 均无独立 `winId` 元对象符号）。因此 HWND 必须由 C++ 侧取：
shim 接受"当前活动主窗"的 QObject 指针或直接用 `NativeWindow::winIdFromObject`
（cpp/include/prism/NativeWindow.h:56，实现见 NativeWindow.cpp:208-215，它已经
处理了 qobject_cast 失败时退回读 `winId` 属性的情形）。prism 已把 NativeWindow
注册成 context property（Registry.cpp:53），但**没有** QML 可调的 winId slot
（其 slots 只有 attach/finalizeAttach/requestMaximize/requestRestore/detach，
NativeWindow.h:28-35）⇒ 走 C++ 内部取，不经 QML 往返。

### 2. 两条实现路线对比

| 维度 | 路线一：QFileDialog 静态函数 | 路线二：Win32 IFileOpenDialog/IFileSaveDialog |
|---|---|---|
| owner 视觉要求 | ❌ **做不到**：静态便利函数的 parent 形参是 `QWidget*`（QFileDialog.h:160/175），而主窗口是 QQuickWindow。要么造一个 QWidget 壳再 embed（Qt 6.11 无 QWindowContainer 头文件，实测 find 无结果），要么放弃 parent 传 nullptr | ✅ `IFileDialog::SetOwner(HWND)` / `IModalWindow::Show(Option<HWND>)` 直接吃 HWND（windows-0.61.3 Win32/UI/Shell/mod.rs:23172 有 SetOwnerWindow 同族方法，IFileDialog vtable 含 SetOwner；Show 签名 `Show(&self, hwndowner: Option<HWND>)` 见 :28447） |
| 代码量 | 少（~40 行 C++） | 中（~90 行 C++ + COM 初始化；或改走 `windows` crate 则在 Rust 侧写，~120 行） |
| 依赖 | Qt Widgets（prism 已链接，exe 已链 Qt6Widgets.dll 实测） | `windows`/`windows-sys` crate：backend 已在用 0.61（backend/Cargo.toml:120-133 且 features 含 `Win32_UI_Shell`、`Win32_Foundation`），宿主 crate 需自行加同一版本，避免双版本共存踩 cxx-qt-build 那类坑 |
| 模态语义 | `exec()` 自跑嵌套事件循环 | `Show()` 同样自跑模态循环（COM 内建消息泵） |
| 风险 | parent=nullptr 时不居中/主窗不置灰 ⇒ **不满足指挥官裁决 2**；Widget 壳方案需验证 embed 后焦点/键盘行为 | COM 公寓问题：GUI 线程须 STA（`CoInitializeEx(COINIT_APARTMENTTHREADED)`）；Windows 上 Qt GUI 线程通常已是 STA（Qt6Gui 链 ole32），但**未在本项目实测** ⇒ spike 必须验这一条 |
| feature 门控坑 | 无 | `IFileDialog::SetFileTypes` 在 windows-0.61 里被 `#[cfg(feature="Win32_UI_Shell_Common")]` 门控（mod.rs:21837-21840，全文件 364 处同类门控）⇒ filters 要么开该 feature，要么用不受门控的 `SetTitle`/`SetDefaultExtension` + 手工 filter 串 |

**推荐：路线二（IFileDialog）**，且优先在 **Rust 侧用 `windows` crate 实现**而非
C++ shim——因为 owner HWND 一旦能从 C++ 拿到（一次 foreign 调用返回 `u64`），
后续 Show/filters/results 全在 Rust 里做更可控，也避免 C++ 侧手搓 COM 引用计数。
此时 C++ shim 缩小为**只暴露一个函数**：

```cpp
// 只取 owner HWND；不做对话框。返回 0 表示取不到（调用方按无父窗口降级）。
unsigned long long host_main_window_hwnd();
```

这样 spike 的最小面从「弹对话框」缩到「取 HWND + Rust 侧弹一次」，C++ 改动约 15 行。

### 3. 回投路径（post_dialog_result）与三种边界

契约（INVENTORY V1.3）：`pick_file(requestId, FileDialogRequest)` 由 backend worker
调起，宿主**只入队**；结果经 `post_dialog_result(requestId, Option<path>)` 回投。

链路设计（复用 B4 那套 CxxQtThread 排队，不新造机制）：

1. backend worker 调 `pick_file(req, id)` → 宿主闭包内 **`post_to_gui(Box::new(…))`**
   （bridge.rs:131，未装排队器时就地执行并返回 false —— headless 自检正是靠这个）。
2. 排队闭包在 GUI 线程执行：记录 `requestId → 请求参数` 进全局映射表，然后同步弹
   IFileDialog（阻塞 GUI 线程直到用户关闭；这是模态对话框的正确形态，不违反 8ms
   规则——入队动作本身只花时间，见上一节 A 的硬约束 2）。
3. 拿到结果后调 `post_dialog_result(id, path_or_none)`；backend 侧 oneshot sender
   在 worker 线程 resolve。**注意**：post_dialog_result 由 GUI 线程调用，若它内部
   直接 `send` 到 oneshot 是安全的（tokio oneshot 非 Send-受限）；**不要**在它里面
   再 post_to_gui 回同一线程（会多绕一圈且可能死锁于模态循环之外）。

| 边界 | 处理 | 判据来源 |
|---|---|---|
| **取消** | IFileDialog::Show 返回 HRESULT≠S_OK 或 GetResults 空 ⇒ 回投 `None`（对应上游 `Ok(None)`，INVENTORY 契约明写 None=取消） | INVENTORY「能力 A 的回程」段 |
| **超时**（契约建议 5 min） | **不在宿主侧做**：模态 Show() 期间没有可插桩的定时器宿主循环（GUI 线程被占）。超时应由 backend 的 oneshot `tokio::time::timeout` 负责，超时后按取消处理；宿主若在之后才拿到结果，就晚投一次（backend 已 drop receiver ⇒ send 失败即静默丢弃，不 panic） | 契约「超时建议 5 min…超时按取消处理」 |
| **重复打开**（用户在超时前又点一次） | 两种选择：①拒绝第二次（同 requestId 未回投前再来即报「已有对话框待决」）②允许并发（映射表按 requestId 各存一份）。**建议 ①**：模态对话框本身独占 GUI 线程，第二次 pick_file 会排在队列里等第一次关闭，用户看到"点了没反应"⇒ 明确报错比静默排队好。映射表以 requestId 为键、天然支持并发记录，故实现上两者成本相同，选①只多一次存在性检查 | 设计决定，需指挥官确认 |

### 4. spike 验收判据

**可自动化**（能进 selftest 或独立 spike 二进制）：
- `host_main_window_hwnd()` 返回非 0，且与 `NativeWindow::winIdFromObject` 对同一
  QObject 的结果一致（两个来源互证）。
- 无人交互分支：把 filter/default_name 传进去后**立即** programmatically 关闭对话框
  （可用 Win32 `PostMessageW(hwnd, WM_CLOSE, …)` 从另一线程发），断言回投的是
  `None` 而非 panic/挂死。
- `post_dialog_result` 的回投次数与 pick_file 调用次数一一对应（复用 CAPTURED_EVENTS
  式的计数槽即可断言）。
- 构建面：`.cc.file("src/file_dialog.cpp")` 加进 build.rs 后 `cargo build` 通过、
  且不引入新的 cxx-qt-build SMB 目录缓存问题（既有补丁在 vendor/cxx-qt-build）。

**必须人工看**（CLI 断言不了的部分，正是本次 spike 的目的所在）：
- 对话框是否**在主窗之上居中**、主窗是否**变灰不可交互**（指挥官裁决 2 的核心诉求；
  parent=nullptr 对照组要一起看，才能证明 SetOwner 真起了作用）。
- 模态期间主窗内的动画/输入是否被正确抑制；关掉后焦点是否回到主窗。
- GUI 线程被占期间，backend 经 B4 发的事件是否只是延后而非丢失（关框后补达）。
- 中文路径/中文过滤器描述在原生对话框里的显示（`windows` crate 的 PCWSTR 转换）。
- **COM 公寓实测**：GUI 线程是否已是 STA。若否，需在 shim 里显式
  `CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)`，否则 IFileDialog 可能返回
  RPC_E_WRONG_THREAD。这一条是路线二最大的未知项。

### 5. spike 之前的前置确认（避免白做）

- `windows` crate 版本对齐：backend 用 0.61 且 features 已含 `Win32_UI_Shell` +
  `Win32_Foundation`（backend/Cargo.toml:120-133）。宿主 crate 若引别的版本，会重演
  cxx-qt-build 那种「双版本共存 cast trait 不可见」的坑（README「已知限制」有先例）。
  ⇒ spike 第一步就是在 Cargo.toml 钉 `windows = "0.61"` 并验证统一图。
- 打包影响：`plugins\styles\qmodernwindowsstyle.dll` 已在包内（实测包内存在）；
  IFileDialog 走 COM shell 而非 Qt styles ⇒ **不新增随包依赖**。

### 7. A 批实施记录（2026-12-24，写码完成 + 编译/自检通过）

裁决三条已落地：IFileDialog 路线 + C++ shim 只暴露 HWND getter + 对话框逻辑在
Rust 侧；重复打开取拒绝；先做可自动化那半。

**新增/改动文件**（均已同步项目树，MD5 一致）：

| 文件 | 内容 |
|---|---|
| `src/host_window.h` / `src/host_window.cpp` | C++ shim `host_main_window_hwnd()`：枚举 `QGuiApplication::allWindows()` 取首个可见窗口的 `winId()`。不复用 prism `winIdFromObject` 的理由写在头注释（prism 头不在 include 路径 + Rust 侧无 `QObject*`；`QWindow::winId()` 不是 Q_PROPERTY，qwindow.h:134）。注意首版误用 `QCoreApplication::allWindows()`，实为 **QGuiApplication** 静态成员（qguiapplication.h:66-67），cl.exe C2039 抓出后已改。 |
| `build.rs` | cc_builder 块内加一行 `cc.file("src/host_window.cpp")` + rerun-if-changed。 |
| `Cargo.toml` | `[target.'cfg(target_os="windows")'.dependencies]` 增 `windows = { version = "0.61", features = [Win32_Foundation, Win32_UI_Shell, Win32_UI_WindowsAndMessaging, Win32_System_Com] }`，与 backend 同版本（避免 cxx-qt-build 那种双版本 cast trait 不可见的先例）。 |
| `src/file_dialog.rs`（新） | STA 初始化、过滤器→默认扩展名组装、IFileOpenDialog/IFileSaveDialog 弹出与取值、记录槽与单待决闸门、env 开关、WM_CLOSE 发送器。 |
| `src/bridge.rs` / `src/lib.rs` | `include!("host_window.h")` + FFI 声明 + re-export；`pub mod file_dialog;`。 |
| `src/main.rs` | 注入 `pick_file` / `post_dialog_result`；selftest 追加 a1/a2/a2b/a2c/a3/a4。 |

**编译期实证纠正的六处签名假设**（红线14：全部以 windows-0.61.3 / core-0.61.2 /
result-0.3.4 / strings-0.4.2 源码行号为准，不再凭记忆）：

1. `BOOL`/`HRESULT` 不在 `Win32::Foundation`，在 windows-result（bool.rs:7 / hresult.rs:8）经 `windows_core::lib.rs:54` re-export ⇒ 用 `windows::core::*`。
2. `PostMessageW` 是 `(Option<HWND>, u32, WPARAM, LPARAM) -> Result<()>`（WindowsAndMessaging/mod.rs:1857），**不是**裸 BOOL 返回。
3. `Chain` 无 `as_slice()`；`PCWSTR(pub *const u16)`（strings pcwstr.rs:6）⇒ 改用自持 `Vec<u16>` 缓冲 + 元组构造，杜绝悬垂指针。
4. `GetResults` 只在 `impl IFileOpenDialog`（Shell/mod.rs:23071），`GetResult`（单数）在 `impl IFileDialog`（:21925）⇒ 泛型 `D: Interface` 一个都调不到，改为 open/save 两个具体函数；save 走 `GetResult`（其 vtable 基座是 IFileDialog_Vtbl，:23832）。
5. `IShellItemArray::GetCount()` 返回 `Result<u32>`（:38465），非裸 u32。
6. `SetFileTypes` 受 `Win32_UI_Shell_Common` 门控（:21838）而本 crate 未开 ⇒ filterspec 串无消费者，改为只取首条 filter 拼 `*.ext1;*.ext2` 交给不受门控的 `SetDefaultExtension`（:21937）。spike 取舍：多 filter 支持留待集成批开 feature。

另有 `format!` 内联表达式非法（需 `format!("{}", f(x))`）、`CoCreateInstance` 的
`windows_result::Error` 无 `From<_> for String`（加 `win_err` 适配）、`move` 闭包按
使用点捕获导致 E0382 连错三次（最终修法：构造任何闭包前先克隆两份 Arc，各归各处）。

**自检结果**（dev 路径 `run_selftest.cmd`，退出码 0）：

```
SELFTEST dialog-open-cancel OK returned null
SELFTEST dialog-requestId OK roundTripConsistent id=5e2ce4c1-… filters=SQL:[sql]
SELFTEST dialog-save-cancel OK returned null
SELFTEST dialog-save-semantics OK default=selftest-export.sql
SELFTEST dialog-zip-filters OK ZIP / Skill:[zip,skill]
SELFTEST dialog-single-pending-gate OK first=true second=false third=true
SELFTEST real-dialog SKIPPED set CC_SWITCH_SELFTEST_REAL_DIALOG=1 to run
SELFTEST_ALL_OK
```

默认 selftest **不弹框**：a1–a3 走记录型假实现。这里有一处设计修正值得记：
首版无条件注入真实现 pick_file，Capture 模式下 a1 一 dispatch 就真去 `CoCreateInstance`，
headless 进程 0xC0000005 崩溃（发生在 open-workspace-injected 之后、a 系列第一条之前）。
修法与 B/C 批同源——按 `EventsMode::Capture` 注入记录型假实现（记请求 + 立即回投 None＝
取消语义），真弹框只在 a4（env 开关）里显式验证。

**契约偏差与后端问题**（三项，均只改 staging、项目树 backend 未动）：

1. **`HostOps.post_dialog_result` 字段在 backend 里没有读取点**：真正摘 PENDING_DIALOGS
   表项并送 oneshot 的是 `deliver_dialog_result(request_id, path)`（mod.rs:308-322）。
   grep 全仓，该字段只出现在声明/置 None/文档。宿主侧仍按 INVENTORY「补两行字面量」填上，
   但内部转发到 `deliver_dialog_result` 才能让回投真到达 oneshot。**请后端会话确认是否保留该字段。**
2. `reg!("save_file_dialog", …)`（mod.rs:1333）原写法 `args: &Value` 注解的是外层借用参数，
   async move 捕获后生命周期链断（先 E0282，去掉注解又 E0282/E0271）。staging 修法：照邻近
   `parse::<T>` 惯例定义 `SaveFileDialogArgs { default_name }` 固定类型。**同一文件同处连错
   三次即停**后换的思路，已记入下方教训。
3. `reg!("update_tray_menu", …)`（mod.rs:1389）处理器返回 `Result<bool,String>` 而 reg! 期望
   `Result<Value,String>`（E0271）。staging 修法：`json_result(refresh_tray_via_hostops().await?)`。

**教训（写进 AGENTS 候选）**：Win32 binding 靠读签名"想象"出来的代码，第一轮编译几乎必错；
本轮 6 类错误全属此类。下次写新 Win32 调用前，先 grep 目标 crate 源码确认返回类型与
`#[cfg(feature)]` 门控，而不是照 MSVC 文档的记忆写。

### 7b. Show AV 二分定位（2026-12-25，指挥官放行后执行）

背景：a4 真弹框用例在 `IModalWindow::Show` 处 AV（0xC0000005），宿主与独立探针
（<临时目录>\windlgprobe，不含 Qt/项目代码）同址崩溃，系统事件日志指 comdlg32.dll+0x78c98。
指挥官裁决不改 MTA 策略，按怀疑点顺序二分。每步一行结论：

| # | 实验 | 结果 | 结论 |
|---|---|---|---|
| 0 | 只读审查两处 PCWSTR（wide_nul / chain([0])） | NUL 结尾✓、缓冲活过 Show✓ | 宽串越界假设**不成立**（静态层面） |
| 1 | noset：STA+CoCreateInstance+Show(None)，零 Set* | AV | 与所有 Set* 无关 |
| 2 | win：Show 前先建隐藏顶层窗口 | AV | 「无消息泵宿主窗口」假设**不成立** |
| 3 | settitle / setall / winset | 全 AV | 增量加 Set* 不引入也不消除崩溃 |
| 4 | 清单：探针经 mt.exe 嵌入宿主同款 common-controls.manifest（exe 内验证 MANIFEST_EMBEDDED=True，comctl32 v6 TaskDialogIndirect 可解析）后重跑全部模式 | 全 AV | comctl32 v6 激活差异假设**不成立** |
| 5 | ole：OleInitialize 替代 CoInitializeEx(STA) | AV | 初始化 API 选择假设**不成立** |
| 6 | twice：第一次 Show 后打印再第二次 | 只打印到 created#1 | AV 发生在**第一次 Show 内部**，非返回后清理 |
| 7 | dllcheck：GetModuleHandleW/LoadLibraryW/GetProcAddress 链路本身 | 正常 | 探针的 FFI 基建无恙，崩点特属于 Show |

**未排除的剩余假设**（按可疑度排序）：
- (a) comdlg32 10.0.26100.10248 在本机的缺陷/与 windows-rs 0.61 vtable 布局的某个
  未察觉分歧——rfd-0.17.2 手写 vtable（win_cid/file_dialog/dialog_ffi.rs:117
  `(v.base.Show)(d, parent)`）在上游 Tauri 生产可用，说明「正确写法存在」，但 rfd
  的 vtable 与 windows-rs 生成版是否逐槽一致未验；
- (b) 无可见 owner 的 console STA 线程上 DoModal 的某条内部路径在本机 shell 版本
  下必炸（owner=Some 的 win/winset 模式也崩，故 owner 本身不是充分条件——但
  win 模式的窗口是 1×1 像素 DefWindowProc 壳，与 Qt 主窗差距大）。

**下一步建议**（待指挥官择一）：① 在宿主 GUI 线程（post_to_gui 已就位）里以真实
Qt 主窗为 owner 跑一次真对话框（此前 realdialog.qml 路线因 a4 在 selftest 进程内
跑而从未真正执行过——它需要走正常启动路径）；② 照 rfd 的手写 vtable 方式复刻一个
探针变体验证 vtable 假设；③ 升级到 Windows 11 新版 comdlg32 或换 GetOpenFileNameW
经典路径兜底。探针用完删除（指挥官指令第 3 步），当前保留待用。

#### (b) 实验结果（2026-12-25 01:4x，指挥官放行后执行）：**不通过**

正常启动路径（无 --selftest、Bridge 模式真实现 pick_file、realdialog.qml 经
CC_SWITCH_HOST_QML 注入、Qt GUI 线程经 post_to_gui 弹框）实测：

```
ROOT_QML …\qml\realdialog.qml mode=app
BRIDGE_CALL requestId=rd1 command=open_file_dialog
[file_dialog] com-init hr=0x1 ok=true          ← 线程已是 STA（Qt 初始化过）
[file_dialog] step=cast-ok modal=… calling-Show
（此后无任何输出；应用事件日志：COMDLG32.dll 10.0.26100.10248
 偏移 0x78c98 异常 0xc0000005——与全部七步二分、独立探针完全同址）
```

⇒ 「console/selftest 语境」假设**排除**：真 Qt 主窗口、真 GUI 线程、真事件循环下
Show 仍在同一位置崩。外部 FindWindowW('#32770') 返回 0 佐证窗口从未弹出
（对话框死在创建/显示初期）。剩余假设收敛到 (a)：windows-rs 0.61 生成的调用约定/
vtable 与本机 comdlg32 的运行时分歧。按指挥官裁决进入 (a)：rfd 手写 vtable 变体 +
GetOpenFileNameW 经典 API 变体三路对比。

#### (c) 环境对照实验（2026-12-25 02:0x，等待 cargo 期间的只读/免编译项）

**c1 · WinForms OpenFileDialog 对照（免编译，系统自带程序走同一 Common Item Dialog）**

脚本 `<临时目录>\winform_show_only.ps1` + `run_winform3.ps1`（外部进程发 WM_CLOSE，
因模态循环只泵本线程消息，关闭者必须是另一进程）。实测：

```
RUNSPACE_APT=STA            ← -STA 必须，否则 Add-Type/窗体初始化异常
SHOW_BEGIN
DIALOG_HWND=525667318       ← EnumWindows 复核：class=#32770 title=probe-winform-dialog vis=True
WM_CLOSE_SENT=true
RESULT=Cancel               ← ShowDialog 干净返回
SHOW_END                    （子进程退出码 0，无异常）
```

⇒ **Common Item Dialog 在本机是好的**。系统自带 .NET WinForms 走同一个
comdlg32 shell 命名空间能正常弹出、取消、返回。这把嫌疑进一步推向**我们的调用方式**
（(a) 假设），而不是「本机 comdlg32 坏了」。

附带教训：首版对照脚本用 `System.Threading.Timer` 在模态循环内自关窗，**永不触发**
（Timer 回调要目标线程泵消息，而 ShowDialog 正占着该线程跑自己的模态循环），
表现成"卡死"而非崩溃——差点误判成第二个故障。窗口枚举证实对话框其实一直在。

**c2 · shell 扩展 / overlay 注入面（只读注册表+模块枚举）**

| 来源 | 结果 |
|---|---|
| `ShellIconOverlayIdentifiers`（HKLM） | 6 项：AccExtIco1/2/3、`@nilesoft.shell`、EnhancedStorageShell、Offline Files |
| `Desktop\NameSpace\DelegateFolders` | 2 项：FrequentPlacesFolder、Removable Drives（均系统自带） |
| `Shell Extensions\Approved` | 0 项 |
| explorer.exe 非 Windows 目录模块 | **NilesoftShell\shell.dll**、**RaiDrive.ShellExtension.x64(.comhost).dll**（带 .NET 10 hostfxr/coreclr 全家桶）、nvui.dll |

⇒ 存在两个第三方 shell 扩展会随文件列表加载（Nilesoft 右键菜单、RaiDrive 云盘挂载），
且 RaiDrive 那个把整个 .NET 运行时拉进宿主进程。**但 c1 已证明同样的 comdlg32 路径
在 WinForms 下不崩**，而 WinForms 同样会加载这些扩展 ⇒ 第三方扩展**不是**充分原因，
至多是叠加因素。此结论仅基于注册表与模块枚举，未做逐个扩展禁用对照。

**c3 · comdlg32 版本核实（解决 WER 报 10248 而 Get-Item 报 9949 的矛盾）**

```
C:\WINDOWS\System32\comdlg32.dll                 ver=10.0.26100.9949  mtime=2026-12-09 10:43  size=995328
WinSxS\…comdlg32_…_10.0.26100.10248_none_…      ver=10.0.26100.10248 mtime=2026-12-09 10:43  size=995328
WinSxS\…comdlg32_…_10.0.26100.9974_none_…       ver=10.0.26100.9974  mtime=2026-11-14 03:55  size=991232
CBS RebootPending = False
```

System32 与 10248 那份 **mtime 与字节数完全相同** ⇒ 同一文件的硬链接（组件存储
的正常形态）；WER 记录的 10248 才是运行时真实版本，`Get-Item .VersionInfo` 的
9949 是版本资源解析差异。**不存在"加载了旧副本"的可能**，也无需重启生效的挂起更新。

**联网查证状态**：本轮尚未执行（searxng MCP 工具本会话未连接，SearXNG 服务端不可达；
备用 WebSearch/WebFetch 亦在未连接列表）。按全局规则 41 需先查 SearXNG——待其可用后
补查「comdlg32 IFileDialog Show AV windows-rs」与 rfd/windows-rs issue 两条，结论追加本节。

**后续（同日 03:1x 补）**：SearXNG 恢复可用后已查，命中 reddit r/VisualStudio
《Access violation when using IFileOpenDialog …》，摘要即给出解法：**去掉取
IModalWindow 指针的那次 QueryInterface，直接经 IFileDialog 调 Show**。这与下面的
(d) 节独立得出的结论一致（两条证据来源不同、指向同一处）。原文正文未取到
（代理 URL fetch failed），故只作旁证引用，不作唯一依据。

#### (d) 根因定案与修复（2026-12-25 03:xx，三路探针 + 宿主修复）

**根因**：取 `IModalWindow` 的方式错了。`IFileDialog`/`IFileOpenDialog`/
`IFileSaveDialog` 都 Deref 到 `IModalWindow`（Shell/mod.rs:21829 / :23064 /
:23785，均为 `transmute`＝同址），而代码原先写的
`dialog.cast::<IModalWindow>()` 走的是 COM **QueryInterface**——本机 comdlg32
对 IFileDialog 的 QI 返回**另一个对象指针与另一张 vtable**，在那个代理上调
`Show` 必 AV。探针 abi 模式实测取证：

```
QI  before: obj=0x…66b80 vtable=0x…eca0 slot0=0x…e870
QI  after : obj=0x…66b70 vtable=0x…eba0 slot0=0x…e770   ← 对象换了、vtable 也换了
```

**三路对比**（探针 v3，<临时目录>\windlgprobe，同进程同参数只差取法）：

| 变体 | 取 IModalWindow 方式 | 结果 |
|---|---|---|
| `qi` | `cast::<IModalWindow>()`（原写法） | **AV** 0xC0000005（comdlg32+0x78c98，与前十轮同址） |
| `deref` | `&*dialog`（Deref，同址） | **通过**：弹出真窗口（枚举复核 class=#32770 title=打开 vis=True），WM_CLOSE 后 `Show returned isOk=false err=RPC_E_CANCELLED(0x800704C7)` |
| `classic` | GetOpenFileNameW 经典 API | 通过（弹框成功）——证明 comdlg32 本身健康 |

**修法**（file_dialog.rs）：删掉泛型 `show_modal<D: Interface>` 里的 cast，改为
调用方显式两段 Deref `&*dialog as &IFileDialog as &IModalWindow`，再由
`show_modal_and_fold(&IModalWindow, owner)` 统一收尾。曾试
`for<'a> &'a D: Deref<Target = IModalWindow>` 的 HRTB 约束，编译器推不出目标
类型（E0308）⇒ 走显式转换。所有临时打点（`[file_dialog] step=` / `com-init`）
已摘除，无用的 `probe_dialog_constructible` 已删。

**pick_directory 实现**（同批）：`IFileOpenDialog` + `FOS_PICKFOLDERS`
（Shell/mod.rs:8917），初始目录经 `SetDefaultFolder` + `SHCreateItemFromParsingName`
（:2678）。方向按要求：backend `reg_sync!` 使回调跑在 blocking pool ⇒ 宿主把弹框
排进 GUI 线程后**阻塞等**其回投（`recv_timeout` 300s 上限防永久挂住），不在 GUI
线程上阻塞等 worker。headless（未装排队器）时 post_to_gui 就地执行，语义同样成立。

**验收**（构建 6m26s，exe 49,241,600 字节，MD5 `6eceb1d1f18c0c9bfa515f50aab8edd1`）：

```
SELFTEST real-dialog ownerHwnd=0
SELFTEST real-dialog OK cancelled=True        ← a4 自动关闭生效，无人工干预
SELFTEST_ALL_OK                               EXITCODE=0
BRIDGE_SMOKE_OK                               EXITCODE=0
ROUTE_SMOKE_ALL_OK pages=12                   EXITCODE=0（non-existent property 命中 0）
TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event  EXITCODE=0
```

a4 同时改为单档：owner=0 也能弹（对话框自带顶层窗口），不再需要 headless 降级分档；
自动关闭改用 EnumWindows 找 #32770 后发 WM_CLOSE（进程内 FindWindowExW 单发不可靠，
探针实测拿不到句柄）。

**遗留**：backend E 批给 HostOps 新增了 `launch_process` / `restart_app` 两字段，
不属 A 批范围 ⇒ 本会话填 `None`（对应命令报「宿主不支持：…」而非编译失败），
待后续批次接手。

### 8. 待你确认的三个决定（原文保留，供追溯）

1. 路线二是否采纳，以及"C++ shim 缩到只暴露 HWND getter、对话框逻辑写在 Rust 侧"
   这个切分是否认可（另一种切法是全部写在 C++，代码更多但不引入 windows crate 版本风险）。
2. 「重复打开」取拒绝（建议）还是允许并发。
3. A 批是否需要在 spike 阶段就跑通**真实交互式**验收（需要你坐在机器前点几下），
   还是先只做上面「可自动化」那半、人工部分留到集成批。

- `pick_directory` 恒返回 `None`：PrismQML（prism-host 0.11.1）没有零依赖的
  目录选择对话框公开 API——grep 其 src/cpp 仅有 selfcheck feature 门控的测试
  URL handler 与 Updater 内部实现，无可复用的 `QFileDialog` 封装。引入新
  crate 或等上游 API 之前不强做（决策 2026-12-23）。
- `open_external` / `open_app_config_folder` 已按 Phase 3B 实现（见上
  「文件」节），但两者的**实弹验证状态以最近一次回报为准**：`ShellExecuteW`
  成功返回值 >32 即视为已交给 shell，进程级副作用（浏览器/explorer 窗口是否
  真的弹出）未在无干扰环境下逐一实测。
- Tauri `Channel` 回调类命令仍属 Phase 2 之后；当前只有请求/响应与事件。
- 根 QML 必须用纯文件系统路径传给 `load_root`，不能传 `file:/` URL。
- 产物在项目内 `target/`（物理路径 `<项目根>\target`；2026-12-27 起中文 UNC 路径直接编译通过，`subst T:` 映射已退役，`CARGO_TARGET_DIR` 直接指向该物理路径）；源码仍在本地 ASCII 暂存构建。注意 target 内 build-script 缓存（CMakeCache/绝对路径/NASM）不可跨路径复用，迁移后已清掉旧 `release\build`/`debug\build` 并在 `T:\` 下重新生成。
- cxx-qt-build 本地补丁：`Cargo.toml` 的 `[patch.crates-io]` 指向 `vendor/cxx-qt-build`（0.10.0）。SMB 上 build script 先 `remove_dir_all` 再立即重建 `OUT_DIR/cxxqtbuild`，目录缓存会让 `try_exists` 对刚删除的旧文件误报 true，随后 `files_conflict` 的 open 报 NotFound（`Could not deep copy files for include_prefix …`）；`vendor/cxx-qt-build/src/dir.rs` 在 NotFound 时回退为直接 `fs::copy`。升级 cxx-qt-build 时须复核该补丁。
---

### 9. route-smoke 新增固定步骤「会话正文搜索」（2026-12-25，指挥官指令）

复现目标：ui-verify 真机在会话页开「搜索消息正文」时抓到的
`SessionsPage.qml:1290 TypeError: Cannot read property 'text' of null`
（修复记录见 docs/MANUAL_TEST_PLAN.md §15）。方案出处 §15.4，实现于
`main.rs` 的 `session_search_step`，挂在 `route_drive` 的 `key == "sessions"`
分支之后，失败以独立 reason `content-search` 聚合进该页 ERROR 行，由
run_judge.ps1 的判据 (a) 兜底判定。

#### 9.1 与 §15.4 原方案的一处必要更正（实测得出，非推测）

§15.4 设想靠 QML 侧 `toggleContentSearch(true)` ＋ `page.query = "重构"` 驱动。
实测在 **route-smoke 模式下 QML→backend 的命令通道不通**：

| 观测 | 证据 |
|---|---|
| `BRIDGE_CALL` 计数全程 0 | 整轮 stdout 无任何 `BRIDGE_CALL` 行（同期 `BRIDGE_EVENT` 正常出现，说明 GUI 线程排队通道活着） |
| 页面函数作用域看得到 backend | 临时 `console.error` 探针打出 `hasBackend=true` |
| api.js 模块内却走 mock 分支 | `save_settings` 被 reject，原文：`命令 save_settings 无 backend 且未注册 mock` |
| 宿主侧同三条命令全部成功 | `dispatch_on_worker("save_settings"/"sync_session_index"/"search_session_content")` 均 Ok，search 命中 matchCount=2 |

⇒ `api.js` 是 `.pragma library`，其 `_probeBackend()`（api.js:63-65）在模块作用域
求值 `typeof backend`，与页面函数作用域结果不同；api.js:34-38 的注释本就写着
「未经本项目真实窗口实测——宿主联调时若异常，在此处修」，此处即为该异常。

因此后端三命令改由**宿主直接 `dispatch_on_worker`** 执行，页面开关由宿主
`set_property_bool("contentSearchEnabled", true)` 置真，QML 侧只承担它能承担的
部分（属性写入 → 绑定重算 → 副行求值）。

#### 9.2 两个必须的前置条件（都是负控排查中坐实的）

1. **先清旧索引**：search 查 SQLite FTS5 文件而非直接扫 jsonl，且按
   `(mtime,len)` 指纹增量判断（backend search.rs:12-13, :792）。上一轮残留的
   `session-index.db` 会让本轮重写的 jsonl 不被重收。步骤开头删除该文件。
2. **必须显式触发列表加载**：`SessionsPage` 的 `loadList()` 只挂在
   `onAppFilterChanged`(:96) 与刷新/重试按钮(:1034/:1058)上，
   **Component.onCompleted 里没有它** ⇒ 纯导航进入会话页时 `page.sessions`
   恒为空数组（实测探针 `onSessionsChanged count=0`、`loadError` 为空）。
   列表空 ⇒ Repeater model 空 ⇒ **row delegate 一个都不实例化** ⇒ 副行绑定
   无从求值。步骤里补 `page.invoke("loadList")` ＋ 泵送 4s。

另：`find_sessions_page` 的深度上限从 6 提到 8——实测该页位于子树第 7 层。

#### 9.3 四条判据

1. `contentSearchEnabled` 置真成功（否则副行绑定不会求值，本步等于没验）；
2. 后端 `search_session_content` 命中 ≥1 个会话（期望含「重构」的那条）；
3. `query` 写入确实到达页面（`property_string("query")` 回读相等）；
4. 本步骤新增的 QML 失败为零——**baseline 取在设 query 之前**，避开重导航
   期间 settings 页卸载产生的既有 ComboBoxCore/invalid-context 告警
   （实测 18 条，不属本路径）。

#### 9.4 负控结论（如实记：本轮负控**未能**抓到炸点）

按要求把暂存副本的判空守卫临时还原成修复前形态（`:1290` 直书
`row._primarySnippet.text`），跑 route-smoke：**没有**出现
`Cannot read property 'text' of null`，sessions 页判 OK。

已排除的原因：暂存副本确被加载（同一份文件的 onCompleted 探针有输出）、
文件语法可编译（qmllint 无 Error）、开关已置真、后端搜索已命中、
`query` 已写入且回读一致。

未定论的部分：**副行 row delegate 是否真的实例化过**仍未证实。原因是
`page.sessions` 是 JS 数组，prism 的 `property_i32/f64` 读不出长度
（`value_or_default` 语义），无法从宿主侧断言「有几行」；而 QML 侧的
`console.error` 走的是**结构化通道**（进 `QML_FINDING` 并被乱码化），不落
stderr/stdout ⇒ ASCII 探针字符串在其中搜不到，这条取证路径也不可用。
因此本步骤目前能确证的是判据 1–4 全绿与「后端命中 matchCount=2」，
**不能确证它对 §15.1 那个具体炸点有回归防护力**。要补齐，需要给 SessionsPage
加一个可读的命中计数属性（归 qml 归属方），或让 host 侧能读 JS 数组长度。

---

### 10. 判定口径升级为三条＋一条独立断言（2026-12-25 指挥官裁决）

route-smoke 的通过条件从两条改为 **(a)(b)(c) 全为 0**，另加一条独立硬断言。
实现在 `rust-host/run_judge.ps1`（(a)(b)(c)(d) 的读取与判定）与
`main.rs::route_drive`（(c) 的统计与打印、no-backend-calls 的计数）。

| 判据 | 数据来源 | 含义 |
|---|---|---|
| (a) | exe stdout 逐页 `ROUTE_SMOKE <key> ERROR … reason=…` | reason ≠ error-severity 的页面级失败须为 0。**只统计逐页行**，排除 `PAGE=ALL` 的两条汇总行（否则同几条会被 (a) 与 (c) 重复计） |
| (b) | run_judge 捕获的 **stderr 原文** | 剥 ANSI、套精确豁免与白名单后剩余失败须为 0 |
| (c) | exe 自己统计的**结构化通道** error-severity 条数 | 须为 0，不设白名单（ComboBoxCore 那两条只豁免 Warning，本就不涉及 Error） |
| (d) | exe stdout `reason=no-backend-calls` | 全轮 QML→backend 命令数为 0 即触发；逐页增量只打印不判 |

#### 10.1 为什么必须有 (c)：丁方案的结构性盲区

QML 告警有两条通道。prism logger→CRT stderr 携带**完整原文**；结构化 listener
那一路的 message/file 经 UTF-16LE 被当 CStr 读出后大半变成 U+FFFD 碎片
（根因与实验见上文乱码章节）。后果是：**只走结构化通道的错误在 (b) 里完全
不可见**——stderr 捕获里没有对应行，(b)=0 而实际有错。

实测坐实：连续 5 轮 route-smoke，每轮都是 `(a)=0、(b)=0、(c)=4`。这 4 条
一直稳定存在，此前只是因为藏在 (b) 的盲区里无人看见；我一度把它们报成
「skills 页抖动」，那是误判——**抖动不存在，是判据缺失**。

乱码不影响计数，所以让 exe 自己数一遍即可兜住。(c) 的输出形如：

```
ROUTE_SMOKE structured-error-severity count=4
ROUTE_SMOKE structured-error-severity ITEM <loc>｜tag= file=<loc> message=…
```

`<loc>` 是从 detail 里切出 `file=` 到 `message=` 之间的片段。**实践中它几乎
总是乱码**（路径整体被截断成 U+FFFD 连串），只有行号可读；切不出来时退化为
`<unreadable>`，不影响计数判定。要真正定位归属，靠行号反查候选文件更快
（见 §10.2）。

#### 10.2 当前 4 条的定位线索（供转派）

5 轮一致的四条里，file 全为乱码、行号分别为 `:0`、`:122`、`:125`、`:0`。
按行号反查 `qml/pages/skills/SkillsPage.qml:120-126` 落在一段 JS 上
（`_sshSearching` / `_sshResults` 的去重合并逻辑：:122 在 for 循环内、
:125 在其后），与 error-severity 形态吻合 ⇒ 建议核对该段。这只是**按行号的
推断**，不是确证——file 字段乱码使得无法直接证明来源文件。

#### 10.3 no-backend-calls 的来历与现状

api.js 曾是 `.pragma library`，其 `_probeBackend()` 在模块作用域求值
`typeof backend` 看不到根上下文属性 ⇒ 所有页面的 `Api.invoke` 静默走 mock
分支，QML 侧从没真正调过后端，route-smoke 全程 `BRIDGE_CALL=0` 却判全绿。
shell 已落地 setBackend 显式注入机制（`qml/lib/api.js` 头注释 :13-20：未调
setBackend 的调用一律挂起排队、不静默走 mock），故本断言现在的实测值是
**total=181**（逐页 mcp=3 usage=8 skills=4 plugins=4 sessions=3 apps=70
auth=2 settings=42；prompts 与三个 app:* 页为 0——并非每页都必然发命令，
故逐页增量只打印不判）。该断言的意义是防回归：哪天接线又断了，它会立刻报错。

**注意**：§9.1 里「因为通道不通所以把后端三命令改由宿主直接派发」那套论证的
前提已随 setBackend 落地而失效；会话正文搜索步骤改回 QML invoke 链路的工作
待 shell 交付 `hitRowCount` 后一并做（届时重做负控）。

---

### 11. 结构化通道编码损失：已确证（不再是「疑似」）＋ 裁决方案 3

2026-12-25 指挥官裁决采纳方案 3。此前本文多处写作「疑似乱码」，现统一改为
**已确证**，依据如下（全部带行号，<PrismQML 仓库> 全程只读未改）。

#### 11.1 证据链

| 环节 | 出处 | 事实 |
|---|---|---|
| C++ 回调签名 | `shim_observability.cpp:105-107` | `void(*)(int, const QString&, const QString&, const QString&, const QString&, int, const QString&)` |
| C++ 派发 | `shim_observability.cpp:110-116 dispatchObsMessage` | 逐个传 **QString 引用** |
| Rust 侧接收 | `observability.rs:349-357 prism_rust_obs_trampoline` | 同一批参数声明为 `*const c_char` |
| Rust 侧读取 | `observability.rs:365-371 to_string` | `CStr::from_ptr(pointer).to_string_lossy()` |
| 消息结构体 | `cpp/include/prism/QmlObserver.h:21-29` | severity/tag/message/category/file/line/function 七字段，字符串字段全是 QString |

QString 底层缓冲是 UTF-16LE；ASCII 字符的高位字节为 `0x00` ⇒ `CStr` 在第一个
`0x00` 处终止 ⇒ 非 ASCII 部分丢失或呈 U+FFFD／锟斤拷碎片。

#### 11.2 为什么不能在宿主侧修

**信息在 trampoline 那一刻就丢了**：`CStr::from_ptr` 截掉的是指针之后的字节，
宿主拿到的 `String` 里那部分根本不存在，任何解码器都无从恢复。可行的修法只有
改 trampoline 本身（按 u16 切片 + `String::from_utf16_lossy`，约 6 行），而它
在 <PrismQML 仓库> 内 ⇒ 撞只读约束。**故裁决为方案 3：结构化通道只用来计数，
定位一律走 stderr。** 乱码不影响计数，所以判据 (c) 让 exe 自己数一遍即可
兜住「只走结构化通道、不经 prism logger 落 stderr」的那部分错误。

#### 11.3 一个容易误判的事实：file:line 缺失另有原因

本轮实测 auth 页 57 条 Warning 在两条通道里分别报 `file=:0`（结构化）与
`file=<unknown> line=0`（stderr）⇒ **这些告警自身就不带源位置**：Qt 的
`QQmlVMEMetaObject` 在这条路径上不填 `QMessageLogContext`。

所以「查不出源头」的主因**不是乱码**。即便把解码修好，这 57 条仍给不出
file:line，只能拿到 message 正文。要定位到具体 QML 行需换手段（例如在页面级
打点缩小范围，或用 qmlcachegen 的调试输出）。本文 §10.2 那种「按行号反查候选
文件」的做法因此只能是推断，不能当确证。

#### 11.4 数量差异也要知道

同轮实测 exe 侧 histogram `[0x1 1x1 2x58] total-records=60`（Warning 58 条），
而 stderr 捕获只有 38 条同类 ⇒ **差额 20 条只走结构化通道**。这正是判据 (c)
存在的理由：只看 (b) 会漏掉这一部分。
