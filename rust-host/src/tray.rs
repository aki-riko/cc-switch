// coding: utf-8
//! 系统托盘集成（Phase 4）。API 事实全部按 prism-host 0.11.1 源码核对，未猜：
//! - `App::create_system_tray_icon(icon, tooltip, menu_on_left_click)` →
//!   `SystemTray<'a>`（app.rs:201-213；句柄借用 App，!Send/!Sync；图标对象由
//!   App 拥有，Rust 句柄 drop 后 C++ 侧存活到 App 销毁——system_tray.rs 模块注释）。
//! - `add_action(text, TrayActionOptions{action_id,…}, callback)`（system_tray.rs:187）
//!   回调 `'static`，经 `run_guarded`（system_tray.rs:400-402）在 Qt 线程触发。
//! - `on_activated(Fn(i32))`（system_tray.rs:344）、`show()`（:320）。
//! - 小窗：`load_root` 每次返回**最新**根句柄（rootqml.rs:305-316 取
//!   `prism_app_root_handle`＝最后加载的根）；`window_control` 每次调用重新遍历
//!   子树定位 QQuickWindow ⇒ 「load_root(面板壳) → window_control(resize+activate)」
//!   弹独立小窗，主窗口仍在子树内、可再次激活。
//!
//! ## 已知能力缺口（照源码能做什么写什么）
//! 1. **QML 根信号 → Rust 回调无公开通道**：prism-host 没有 per-object signal
//!    connect API（grep rootqml.rs/lib.rs 无 `connect`/`on_signal` 导出），因此
//!    `TrayPanel.qml` 的 `openMainRequested()`/`quitRequested()` 无法直接被 Rust
//!    订阅。接线方式改为：面板壳 QML 的信号处理器调用已注册的 `backend` 上新增
//!    的 `trayRequest(kind)`（bridge.rs），由 Rust 在同一 GUI 线程立即执行——
//!    不轮询、不排队。
//! 2. **回调内取 App**：`SystemTray` 借用 `&mut App`，而 `add_action` 要求 `'static`
//!    闭包，故用全局槽存 App/主根句柄裸指针。安全性依据：托盘与 QML 信号回调都
//!    由 Qt 事件循环在同一线程触发（本宿主的主线程＝GUI 线程），无跨线程访问。
#![allow(clippy::missing_safety_doc)]

use std::sync::{Mutex, OnceLock};

use prismqml::{App, QmlObject, SystemTray, TrayActionOptions};

/// 面板壳 QML 相对清单目录的路径（main.rs 拼绝对路径）。
pub const PANEL_SHELL_RELPATH: &str = "qml/tray_panel_shell.qml";

type Slot<T> = &'static Mutex<Option<T>>;

/// `*mut App` 的 Send 包装：App/SystemTray 本身 !Send（借用 GUI 线程），但本宿主
/// 只在单线程（Qt/GUI）访问这些槽——见模块头注释第 2 条。Safety 由该不变量承担。
struct AppPtr(*mut App);
unsafe impl Send for AppPtr {}

fn app_slot() -> Slot<AppPtr> {
    static SLOT: OnceLock<Mutex<Option<AppPtr>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}
fn main_root_slot() -> Slot<QmlObject> {
    static SLOT: OnceLock<Mutex<Option<QmlObject>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}
fn panel_shell_slot() -> Slot<String> {
    static SLOT: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}
/// 最近一次 `handle_panel_request` 的 kind（--tray-smoke 断言用）。
fn last_request_slot() -> Slot<String> {
    static SLOT: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// `*mut SystemTray` 的 Send 包装（同 AppPtr 的理由：单线程访问，借用 GUI 线程）。
struct TrayPtr(*mut SystemTray<'static>);
unsafe impl Send for TrayPtr {}

/// 托盘图标句柄槽。**重启应用前要先隐藏图标**（V1.3 能力 E）：新进程会建自己的
/// 托盘图标，旧图标若留在托盘里就是个指向已死进程的幽灵。`setup_tray` 建完图标
/// 即登记本槽；`hide_tray_icon` 经它调 `SystemTray::hide`（system_tray.rs:326）。
/// Safety: 只在 Qt/GUI 线程读写（模块头注释第 2 条同一不变量）。
fn tray_icon_slot() -> Slot<TrayPtr> {
    static SLOT: OnceLock<Mutex<Option<TrayPtr>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// 隐藏托盘图标（幂等：槽空即无事发生）。重启流程调用。
pub fn hide_tray_icon() {
    unsafe {
        if let Ok(guard) = tray_icon_slot().lock() {
            if let Some(holder) = guard.as_ref() {
                unsafe { (*holder.0).hide() };
            }
        }
    }
}

/// Safety: 只在 Qt/GUI 线程读写（见模块头注释第 2 条）。crate 内可见供 main.rs
/// 复用（安装主根句柄时同样只在此线程）。
pub(crate) unsafe fn with_app<R>(f: impl FnOnce(&mut App) -> R) -> Option<R> {
    let guard = app_slot().lock().expect("app slot");
    let holder = guard.as_ref()?;
    Some(f(unsafe { &mut *holder.0 }))
}
fn with_main_root<R>(f: impl FnOnce(&QmlObject) -> R) -> Option<R> {
    let root = main_root_slot().lock().expect("main root slot").clone()?;
    Some(f(&root))
}

/// 激活既有根窗口对应的 QQuickWindow。window_control 每次调用重扫子树，
/// 因此主窗口与托盘面板小窗可并存、分别激活（见模块头注释）。
pub fn activate_root_window(app: &mut App, root: &QmlObject) {
    let mut control = app.window_control(root);
    control.activate();
}

/// 建托盘图标 + 三项最小菜单并显示。**必须在 `app.exec()` 之前调用**。
pub fn setup_tray(app: &mut App, main_root: &QmlObject, tray_icon_path: &str) -> Result<(), String> {
    register_window_context(app, main_root);

    let mut tray = app.create_system_tray_icon(tray_icon_path, "CC Switch", true);
    tray.add_action(
        "显示主窗口",
        TrayActionOptions { action_id: "show-main".to_owned(), ..Default::default() },
        || handle_panel_request("show_main"),
    );
    tray.add_action(
        "打开托盘面板",
        TrayActionOptions { action_id: "open-panel".to_owned(), ..Default::default() },
        || handle_panel_request("open_panel"),
    );
    tray.add_action(
        "退出",
        TrayActionOptions { action_id: "quit".to_owned(), ..Default::default() },
        || handle_panel_request("quit"),
    );
    if !tray.on_activated(|reason| println!("TRAY_ACTIVATED reason={reason}")) {
        return Err("托盘 activated 监听注册失败".to_owned());
    }
    // 登记图标句柄供 restart_app 前隐藏（见 tray_icon_slot 注释）。SystemTray
    // 借 &mut App 且 !Send ⇒ 存裸指针，与 app_slot 的 AppPtr 同一套 Safety 依据。
    if let Ok(mut slot) = tray_icon_slot().lock() {
        *slot = Some(TrayPtr(unsafe { std::mem::transmute::<&mut SystemTray<'_>, &mut SystemTray<'static>>(&mut tray) }));
    }
    tray.show();
    println!("TRAY_READY menu=show-main/open-panel/quit");
    Ok(())
}

/// 登记 App 与主根句柄到全局槽，供 `'static` 的 HostOps.tray_actions 回调使用。
/// 与 setup_tray 分离：smoke 模式不建托盘，但 QML 侧仍可能经 backend 发
/// `tray_panel_action{show_main}`，故交互/冒烟 alike 都要能激活主窗。
/// Safety: 只在 Qt/GUI 线程调用（见模块头注释第 2 条）。
pub fn register_window_context(app: &mut App, main_root: &QmlObject) {
    if let Ok(mut slot) = app_slot().lock() {
        *slot = Some(AppPtr(app as *mut App));
    }
    if let Ok(mut slot) = main_root_slot().lock() {
        *slot = Some(main_root.clone());
    }
}

/// 记录面板壳 QML 绝对路径（setup 后由 main.rs 提供）。
pub fn set_panel_shell(path: &str) {
    if let Ok(mut slot) = panel_shell_slot().lock() {
        *slot = Some(path.to_owned());
    }
}

/// 面板壳 `load_root` 失败计数（--tray-smoke 判定用）。
///
/// 为什么必须有这个槽：`open_panel` 分支的失败只走 eprintln(`TRAY_PANEL_FAIL`)，
/// **不进 QML 失败收集器**——而 QML 侧的相对 import 失配（如
/// `import "../../qml/tray"` 找不到目录）恰好只产 Warning，也不进收集器。
/// 两者叠加使包内布局错位时 `TRAY_SMOKE panel OK` 仍是假阳性（2026-12-24
/// 实测：壳根本没加载成功，判定却通过）。故把失败次数显式暴露给冒烟驱动。
static PANEL_LOAD_FAILURES: OnceLock<std::sync::atomic::AtomicUsize> = OnceLock::new();

fn panel_load_failures() -> &'static std::sync::atomic::AtomicUsize {
    PANEL_LOAD_FAILURES.get_or_init(std::sync::atomic::AtomicUsize::default)
}

/// 读取并清零面板壳加载失败计数（冒烟步骤间取增量用）。
pub fn take_panel_load_failures() -> usize {
    panel_load_failures().swap(0, std::sync::atomic::Ordering::Relaxed)
}

static PANEL_SHOWN_COUNT: OnceLock<std::sync::atomic::AtomicUsize> = OnceLock::new();

fn panel_shown_count() -> &'static std::sync::atomic::AtomicUsize {
    PANEL_SHOWN_COUNT.get_or_init(std::sync::atomic::AtomicUsize::default)
}

/// 读取并清零「面板壳成功显示」计数。
///
/// 存在的意义：给冒烟一个**正向**证据。「无失败」是弱判据（load_root 可能
/// 根本没被调用、路径槽为空等都会静默通过），而 TRAY_PANEL_SHOWN 只在成功
/// 分支打印，故把同一事件也计进数供断言 `shown == 1`。
pub fn take_panel_shown_count() -> usize {
    panel_shown_count().swap(0, std::sync::atomic::Ordering::Relaxed)
}

/// 激活主窗口（`HostOps.tray_actions.show_main` 的实现体）。
/// 主根句柄缺失（headless 自检等）时返回 None 让调用方报明确错误。
/// Safety/线程：与 setup_tray 同一约束——只在 Qt/GUI 线程调用。
pub fn activate_main_via_slot() -> Option<()> {
    unsafe {
        with_app(|app| with_main_root(|root| activate_root_window(app, root))).map(|_| ())
    }
}

/// 最近一次 handle_panel_request 的 kind（--tray-smoke 断言转发链用）。
pub fn take_last_request() -> Option<String> {
    last_request_slot().lock().expect("last request slot").take()
}

/// 统一处理入口：托盘菜单项与 `backend.trayRequest()`（面板信号转发）共用。
/// kind ∈ show_main | open_panel | quit。在 GUI 线程执行。
pub fn handle_panel_request(kind: &str) {
    if let Ok(mut slot) = last_request_slot().lock() {
        *slot = Some(kind.to_owned());
    }
    match kind {
        "quit" => {
            println!("TRAY_ACTION quit");
            prismqml::quit();
        }
        "show_main" => {
            println!("TRAY_ACTION show_main");
            let _ = unsafe {
                with_app(|app| {
                    with_main_root(|root| {
                        activate_root_window(app, root);
                        println!("TRAY_MAIN_ACTIVATED");
                    })
                })
            };
        }
        "open_panel" => {
            println!("TRAY_ACTION open_panel");
            let shell = panel_shell_slot().lock().expect("panel shell slot").clone();
            match shell {
                Some(path) => {
                    let _ = unsafe {
                        with_app(|app| match app.load_root(&path) {
                            Ok(panel_root) => {
                                let mut control = app.window_control(&panel_root);
                                control.resize(PANEL_WIDTH, PANEL_HEIGHT);
                                control.activate();
                                panel_shown_count().fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                                println!(
                                    "TRAY_PANEL_SHOWN {} size={PANEL_WIDTH}x{PANEL_HEIGHT}",
                                    path
                                );
                            }
                            Err(error) => {
                                panel_load_failures().fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                                eprintln!("TRAY_PANEL_FAIL load_root({path}): {error}");
                            }
                        })
                    };
                }
                None => {
                    panel_load_failures().fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    eprintln!("TRAY_PANEL_FAIL 面板壳路径未设置");
                }
            }
        }
        other => eprintln!("TRAY_ACTION_UNKNOWN kind={other}"),
    }
}

/// 面板尺寸（任务书约 380×520；TrayPanel.qml `panelWidth`=400，取 400 避免裁切）。
const PANEL_WIDTH: i32 = 400;
const PANEL_HEIGHT: i32 = 520;