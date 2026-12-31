// coding: utf-8
//! cc-switch-prismqml Rust 宿主：Bridge QObject（CONTRACT §2）+ 真实后端分发。
//!
//! 协议（docs/CONTRACT.md §2，冻结）：
//! - 上下文属性名 `backend`，经 `App::register_object("backend", …)` 注册；
//! - `call(requestId, command, argsJson)` 立即返回（QML 主线程不等待）；
//! - 响应经信号 `response(requestId, ok, payloadJson)`；事件经 `event(name, payloadJson)`。
//!
//! Phase 2：worker 闭包内进入宿主自建的 tokio runtime 上下文后调用
//! `cc_switch_lib::host::dispatch(command, argsJson)`（同步 fn，内部
//! `Handle::try_current()` + `rt.block_on`，必须在有 runtime 的工作线程调用；
//! run_in_pool 的池线程满足该约定）。成功 → `Ok(value.to_string())`；
//! 失败保持 CONTRACT §2 `ok=false + {"message":…}`。

use std::pin::Pin;
use std::sync::{Arc, Mutex, OnceLock};

use cxx_qt_lib::QString;

// cxx-qt-macro 把整个 bridge 模块按 ItemMod 解析后重新生成；模块内普通
// `//` 注释在宏展开时会破坏 foreign item 位置（实测报 "non-foreign item
// macro in foreign item position: include"）。bridge 块内一律用文档注释
// （prism-host 各 bridge 文件同款做法），说明性注释放在块外。
#[cxx_qt::bridge]
pub mod bridge_ffi {
    unsafe extern "C++" {
        include!("cxx-qt-lib/qstring.h");
        type QString = cxx_qt_lib::QString;

        include!("backend_factory.h");
        fn bridge_backend_new() -> usize;

        /// V1.3 A 批 spike：取主窗原生 HWND（0＝取不到，调用方按无 owner 降级）。
        /// 实现在 src/host_window.cpp，只依赖 Qt Core/Gui，不引新 crate。
        include!("host_window.h");
        fn host_main_window_hwnd() -> u64;

        /// --snap 模式三件套（实现在 src/host_window.cpp，理由见该头文件注释）：
        /// prism 自带的 grab_save 只认 prism::App::windows() 里的窗口，而本项目的
        /// 根经 App::load_root 加载、不进那个列表 ⇒ 恒返 false，故自行实现。
        fn host_window_grab_save(path: &str) -> bool;
        fn host_window_resize(width: i32, height: i32) -> bool;
        fn host_window_width() -> i32;
        fn host_window_height() -> i32;

        /// 主窗口几何持久化（实现在 src/host_window.cpp；prism 0.11.1 无
        /// save/restore geometry API，宿主自补，口径注释见 host_window.h）。
        fn host_window_restore_geometry(x: i32, y: i32, width: i32, height: i32) -> bool;
        fn host_window_geometry_x() -> i32;
        fn host_window_geometry_y() -> i32;
        fn host_window_geometry_width() -> i32;
        fn host_window_geometry_height() -> i32;

        /// DeferredDelete 冲刷（实现在 src/host_window.cpp；为什么非自检构建必须
        /// 自带一份，见 host_window.h 该函数的注释）。
        fn host_flush_deferred_delete();
    }

    extern "RustQt" {
        #[qobject]
        type BridgeBackend = super::BridgeBackendRust;

        #[qinvokable]
        fn call(self: Pin<&mut BridgeBackend>, requestId: &QString, command: &QString, argsJson: &QString);

        #[qsignal]
        fn response(self: Pin<&mut BridgeBackend>, requestId: &QString, ok: bool, payloadJson: &QString);

        #[qsignal]
        fn event(self: Pin<&mut BridgeBackend>, name: &QString, payloadJson: &QString);

        #[qinvokable]
        fn observeResponse(self: Pin<&mut BridgeBackend>, requestId: &QString, ok: bool, payloadJson: &QString);

        #[qinvokable]
        fn quitSmoke(self: Pin<&mut BridgeBackend>, code: i32);

        /// 托盘面板双信号转发入口（Phase 4）：TrayPanel.qml 无 per-object
        /// signal→Rust 通道，面板壳把 openMainRequested/quitRequested 转成
        /// kind="show_main"/"quit" 调此函数；GUI 线程内立即分发给 tray 模块。
        #[qinvokable]
        fn trayRequest(self: Pin<&mut BridgeBackend>, kind: &QString);

    }

    impl cxx_qt::Constructor<()> for BridgeBackend {}

    impl cxx_qt::Threading for BridgeBackend {}
}

pub use bridge_ffi::BridgeBackend;
// main.rs 经 crate 顶层取工厂与观测槽；把 bridge 生成的工厂函数一并导出。
pub use bridge_ffi::bridge_backend_new;
// V1.3 A 批：主窗 HWND getter（file_dialog.rs 经此取用，避免跨模块直连 ffi 模块）。
pub use bridge_ffi::host_main_window_hwnd;
// --snap 模式的抓图与尺寸接口（实现在 src/host_window.cpp）。
pub use bridge_ffi::{host_window_grab_save, host_window_height, host_window_resize, host_window_width};
// 主窗口几何持久化（同文件实现）。
pub use bridge_ffi::{
    host_window_geometry_height, host_window_geometry_width, host_window_geometry_x,
    host_window_geometry_y, host_window_restore_geometry,
};
// DeferredDelete 冲刷（--leak-ab-ctrl C 组用；同文件实现）。
pub use bridge_ffi::host_flush_deferred_delete;

/// 一次被观测到的响应。冒烟验收的落盘数据。
#[derive(Clone, Debug)]
pub struct ObservedResponse {
    pub request_id: String,
    pub ok: bool,
    pub payload: String,
}

/// 全局观测槽。Bridge 的 Rust 后备结构体经堆上 Box 成员持有且本 crate 未声明
/// qproperty，生成代码不提供字段访问器（store_qml.rs 同款限制），因此冒烟
/// 观测走进程级槽而不是实例字段。生产路径不写它。
fn observed_slot() -> &'static Arc<Mutex<Option<ObservedResponse>>> {
    static SLOT: OnceLock<Arc<Mutex<Option<ObservedResponse>>>> = OnceLock::new();
    SLOT.get_or_init(|| Arc::new(Mutex::new(None)))
}

/// QML 侧 quitSmoke(code) 传入的期望退出码；Rust 在 exec 返回后读取判定。
fn smoke_exit_code_slot() -> &'static Arc<Mutex<i32>> {
    static SLOT: OnceLock<Arc<Mutex<i32>>> = OnceLock::new();
    SLOT.get_or_init(|| Arc::new(Mutex::new(0)))
}

/// 取走当前观测结果（Rust 在 app.exec() 返回后调用）。
pub fn take_observed_response() -> Option<ObservedResponse> {
    observed_slot().lock().expect("observed slot").take()
}

/// 取走冒烟期望退出码（默认 0）。
pub fn take_smoke_exit_code() -> i32 {
    *smoke_exit_code_slot().lock().expect("exit code slot")
}

// ── QML→backend 命令计数（route-smoke 的 no-backend-calls 判据用） ─────────
//
// 为什么需要它（2026-12-25 指挥官指令）：api.js 是 `.pragma library`，其
// `_probeBackend()` 在模块作用域求值 `typeof backend` 看不到根上下文属性 ⇒
// **所有页面的 Api.invoke 一直走 mock 分支**，QML 侧从没真正调过后端。此前
// route-smoke 全程 BRIDGE_CALL=0 却判全绿，就是这个盲区。BRIDGE_CALL 那行
// println 只能靠外部抓 stdout 数，宿主自己判不了；这里记一个进程级计数，
// 使 route_drive 能在跑完后直接断言「本轮真的发生过后端调用」。
fn backend_call_count_slot() -> &'static Arc<Mutex<u64>> {
    static SLOT: OnceLock<Arc<Mutex<u64>>> = OnceLock::new();
    SLOT.get_or_init(|| Arc::new(Mutex::new(0)))
}

/// QML 侧每次经 BridgeBackend::call 发起命令时 +1。
pub(crate) fn note_backend_call() {
    if let Ok(mut count) = backend_call_count_slot().lock() {
        *count += 1;
    }
}

/// 读当前累计值（不清零——route_drive 在每页导航前后各读一次做差）。
pub fn backend_call_count() -> u64 {
    *backend_call_count_slot().lock().expect("backend call count")
}

// ── GUI 线程排队通道（HostOps.tray_actions 用） ────────────────────────────
//
// 为什么需要：`tray_panel_action` 是 `reg_sync!`，经 dispatch 的 block_on 在
// **调用方线程**执行；从 QML 侧发起时那是 Qt worker/池线程而非 GUI 线程，
// 直接在那里碰 App/QML 不安全。因此把「排队到 GUI 线程」的能力在 bridge 内
// （具体类型可见处）做成类型擦除的全局槽，tray.rs/main.rs 只调 post_to_gui。
// CxxQtThread 的 Send 性由既有 call() 路径证明（它被 move 进 run_in_pool 回调）。

type GuiPoster = Arc<dyn Fn(Box<dyn FnOnce() + Send>) + Send + Sync>;

fn gui_poster_slot() -> &'static Mutex<Option<GuiPoster>> {
    static SLOT: OnceLock<Mutex<Option<GuiPoster>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// 由 Bridge 实例安装 GUI 线程排队器（register_object 之前调用一次即可）。
pub fn install_gui_poster(instance: Pin<&mut BridgeBackend>) {
    use cxx_qt::Threading;
    let thread = instance.qt_thread();
    let poster: GuiPoster = Arc::new(move |callback: Box<dyn FnOnce() + Send>| {
        let _ = thread.queue(move |_object| callback());
    });
    if let Ok(mut slot) = gui_poster_slot().lock() {
        *slot = Some(poster);
    }
}

/// 把闭包排队到 GUI 线程执行；未安装排队器时同步就地执行并返回 false
/// （供 headless 自检等无窗口场景使用，调用方据此判断语义差异）。
pub fn post_to_gui(callback: Box<dyn FnOnce() + Send>) -> bool {
    match gui_poster_slot().lock().expect("gui poster slot").clone() {
        Some(poster) => {
            poster(callback);
            true
        }
        None => {
            callback();
            false
        }
    }
}

// ── B4 事件发射通道（HostOps.emit_event 用） ───────────────────────────────
//
// 为什么不能直接复用 post_to_gui：发 `event` 信号需要 `Pin<&mut BridgeBackend>`，
// 而该所有权在 register_object 之后归 QML 引擎。故由 install_event_emitter 取出
// 绑定了实例的 CxxQtThread（Clone/Send），存进全局槽；backend 的 emit 回调从任意
// 线程调用它，信号即在 GUI 线程发出——主线程零阻塞、worker 线程零等待。
type EventEmitter = Arc<dyn Fn(String, String) + Send + Sync>;

fn event_emitter_slot() -> &'static Mutex<Option<EventEmitter>> {
    static SLOT: OnceLock<Mutex<Option<EventEmitter>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// 已投递到 GUI 线程的事件数（排队闭包实际执行次数）。--tray-smoke 用它验证
/// 「worker emit → CxxQtThread 排队 → GUI 线程真跑到」最后一跳，无需 QML 回显。
fn delivered_events_count() -> &'static std::sync::atomic::AtomicUsize {
    static COUNT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    &COUNT
}

/// 读取已投递事件数（只读不消费；供 --tray-smoke 断言）。
pub fn delivered_event_count() -> usize {
    delivered_events_count().load(std::sync::atomic::Ordering::Relaxed)
}

/// 安装事件发射器（register_object **之前**调用，此刻仍持有 Pin<&mut Self>）。
/// 与 install_gui_poster 分开而非合并，是因为两者生命周期与用途不同：
/// 前者给 tray_actions 跑任意闭包，后者专职发 event 信号。
pub fn install_event_emitter(instance: Pin<&mut BridgeBackend>) {
    use cxx_qt::Threading;
    let thread = instance.qt_thread();
    let emitter: EventEmitter = Arc::new(move |name: String, payload: String| {
        // 排队失败分支也要用事件名，故留一份在闭包外。
        let name_for_failure = name.clone();
        let name_for_signal = name;
        // 排队失败＝QObject 已销毁或队列拒收：明确报出而非静默吞掉。
        let queued = thread.queue(move |mut object| {
            delivered_events_count().fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            println!("BRIDGE_EVENT name={name_for_signal}");
            object
                .as_mut()
                .event(
                    &QString::from(name_for_signal.as_str()),
                    &QString::from(payload.as_str()),
                );
        });
        if queued.is_err() {
            eprintln!(
                "BRIDGE_EVENT_QUEUE_FAIL name={name_for_failure}: {queued:?}"
            );
        }
    });
    if let Ok(mut slot) = event_emitter_slot().lock() {
        *slot = Some(emitter);
    }
}

/// backend emit 回调的实现体。返回 true 表示已排队到 GUI 线程；false 表示
/// 未安装发射器（--selftest 等无 Bridge 场景），此时丢弃并告警——不 panic，
/// 因为事件是通知性副作用，丢掉不应打断业务往返。
pub fn emit_backend_event(name: String, payload: String) -> bool {
    match event_emitter_slot().lock().expect("event emitter slot").clone() {
        Some(emitter) => {
            emitter(name, payload);
            true
        }
        None => {
            eprintln!("BRIDGE_EVENT_DROPPED name={name} (无 GUI 线程事件通道)");
            false
        }
    }
}

impl bridge_ffi::BridgeBackend {
    /// QML 主线程调用：立即派发到工作线程并返回。worker 闭包在池线程执行；
    /// 结果经 CxxQtThread 排队回 GUI 线程后发 response 信号。
    pub fn call(
        self: Pin<&mut Self>,
        request_id: &QString,
        command: &QString,
        args_json: &QString,
    ) {
        use cxx_qt::Threading;
        let request_id = request_id.to_string();
        let command = command.to_string();
        let args_json = args_json.to_string();
        note_backend_call();
        println!(
            "BRIDGE_CALL requestId={request_id} command={command} argsJson={args_json}"
        );
        let qt_thread = self.qt_thread();
        let observed = observed_slot().clone();
        prismqml::run_in_pool(
            move || dispatch_on_worker(&command, &args_json),
            move |outcome| {
                let (ok, payload) = match outcome {
                    prismqml::TaskOutcome::Succeeded(Ok(payload)) => (true, payload),
                    prismqml::TaskOutcome::Succeeded(Err(message)) => {
                        (false, error_payload(&message))
                    }
                    prismqml::TaskOutcome::Failed(failure) => {
                        (false, error_payload(&failure.message))
                    }
                    prismqml::TaskOutcome::Cancelled => (false, error_payload("cancelled")),
                };
                if let Ok(mut slot) = observed.lock() {
                    *slot = Some(ObservedResponse {
                        request_id: request_id.clone(),
                        ok,
                        payload: payload.clone(),
                    });
                }
                let payload_for_signal = payload.clone();
                let request_id_for_signal = request_id.clone();
                let _ = qt_thread.queue(move |mut object| {
                    let request_id_q = QString::from(request_id_for_signal.as_str());
                    let payload_q = QString::from(payload_for_signal.as_str());
                    object.as_mut().response(&request_id_q, ok, &payload_q);
                });
            },
        );
    }

    /// 冒烟探针写入口（smoke.qml 调用）；生产 QML 不使用。
    pub fn observeResponse(
        self: Pin<&mut Self>,
        request_id: &QString,
        ok: bool,
        payload_json: &QString,
    ) {
        if let Ok(mut slot) = observed_slot().lock() {
            *slot = Some(ObservedResponse {
                request_id: request_id.to_string(),
                ok,
                payload: payload_json.to_string(),
            });
        }
    }

    /// 冒烟收尾：记录期望退出码并结束 Qt 事件循环，使 app.exec() 返回。
    pub fn quitSmoke(self: Pin<&mut Self>, code: i32) {
        if let Ok(mut slot) = smoke_exit_code_slot().lock() {
            *slot = code;
        }
        prismqml::quit();
    }

    /// 托盘面板双信号转发（Phase 4）。QML GUI 线程内同步分发给 tray 模块；
    /// 与托盘菜单项走同一 `handle_panel_request` 入口。
    pub fn trayRequest(self: Pin<&mut Self>, kind: &QString) {
        let kind = kind.to_string();
        crate::tray::handle_panel_request(&kind);
    }
}

/// CONTRACT §2 失败负载形状：{"message":"<错误字符串>"}。
fn error_payload(message: &str) -> String {
    serde_json::to_string(&serde_json::json!({ "message": message }))
        .unwrap_or_else(|_| format!("{{\"message\":\"{message}\"}}"))
}

/// 进程级 tokio runtime：`dispatch` 要求调用线程处于 runtime 上下文
/// （backend host/mod.rs `Handle::try_current()` 分支）。run_in_pool 的
/// worker 闭包所在线程没有现成 runtime，这里进入自建 multi-thread
/// runtime 作为当前上下文后再调用；`enter()` 的 guard 随闭包结束释放。
fn host_runtime() -> &'static tokio::runtime::Runtime {
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("host tokio runtime construction failed")
    })
}

/// 真实后端分发（Phase 2）。在 run_in_pool worker 线程执行：进入宿主
/// runtime 上下文 → `cc_switch_lib::host::dispatch(command, argsJson)` →
/// 成功负载序列化为 JSON 字符串。argsJson 键名原样透传（camelCase，由
/// backend host/args.rs 做映射）；providers 参数键为 `app`。
pub fn dispatch_on_worker(command: &str, args_json: &str) -> Result<String, String> {
    let _guard = host_runtime().enter();
    let value = cc_switch_lib::host::dispatch(command, args_json)?;
    serde_json::to_string(&value).map_err(|e| format!("payload 序列化失败: {e}"))
}
/// Bridge QObject 的后备 Rust 状态（无属性，状态放进程级槽）。
#[derive(Default)]
pub struct BridgeBackendRust {}

impl cxx_qt::Initialize for bridge_ffi::BridgeBackend {
    #[allow(unused_variables)]
    fn initialize(self: Pin<&mut Self>) {}
}
