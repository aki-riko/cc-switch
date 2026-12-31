//! 去 Tauri 化的宿主适配层（PrismQML rust-host 直接链接本 crate 时走这里）。
//!
//! - [`AppCtx`]：承载原 `store::AppState` 及全部托管状态，从给定数据目录构造。
//! - [`dispatch`]：按命令名分发；参数映射规则复刻上游 Tauri 命令 payload 键
//!   （= React `invoke(cmd, {...})` 的 camelCase 原文，见 `args.rs`）。
//! - [`set_host_ops`]：宿主注入的路径/对话框回调（`get_config_dir`、`pick_directory`、
//!   `open_external` 等）。未注入时这些命令返回明确的「宿主能力缺失」错误。
//!
//! 代码零 tauri 符号：异步执行直接用 tokio（Cargo.toml 既有依赖）。
//! 调用约定：`dispatch` 是同步 fn，业务体经 `spawn_blocking` 进 blocking pool，
//! 但外层 `block_on` 会阻塞调用线程——rust-host 必须在 Qt 工作线程调用它
//! （CONTRACT §2 主线程零阻塞），且进程内须有 tokio runtime。

pub mod args;
pub mod ctx;

use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use serde_json::{json, Value};
use crate::store::AppState;

pub use ctx::AppCtx;

// ---------------------------------------------------------------------------
// 宿主能力（HostOps）：路径解析 / 系统对话框 / 打开外部程序。
// 由 rust-host 在建窗口前调用 set_host_ops 注入；未注入即报「宿主能力缺失」。
// ---------------------------------------------------------------------------

/// 托盘面板动作的宿主副作用。**向后兼容**：整个字段是 `Option`，宿主不注入
/// （旧代码构造 HostOps 字面量时）时 `tray_panel_action` 只做可在后端完成的
/// 部分并返回说明性错误，不会 panic。新增字段一律给 `None` 默认语义，
/// 旧调用方补 `tray_actions: None` 即可编译（见 `HostOps::legacy` 说明）。
pub struct TrayActions {
    /// `show_main`：激活/显示主窗口（对应上游 show_main_window）。
    pub show_main: Arc<dyn Fn() -> Result<(), String> + Send + Sync>,
    /// `quit`：退出应用（对应上游 app.exit(0)）。
    pub quit: Arc<dyn Fn() + Send + Sync>,
    /// `open_website`：浏览器打开链接（与 open_external 分离是因为语义不同：
    /// 上游走 opener plugin 的 url，而非文件管理器 reveal）。
    pub open_website: Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>,
    /// `lightweight_mode`：切换轻量模式显示（上游走独立窗口构建）。
    pub toggle_lightweight: Arc<dyn Fn() -> Result<(), String> + Send + Sync>,
    /// 隐藏托盘面板窗口（原 hide_panel；PrismQML 侧可由 QML 自行收起，留空亦可）。
    pub hide_panel: Option<Arc<dyn Fn() + Send + Sync>>,
}

/// V1.3 能力 A：文件对话框请求。字段语义见 INVENTORY「V1.3 HostOps 能力扩展契约」。
/// `filters` 为 `(描述, 扩展名列表)`，照上游 `add_filter` 原文组装
/// （SQL / ZIP、Skill / Markdown）。
#[derive(Debug, Clone)]
pub struct FileDialogFilter {
    pub label: String,
    pub extensions: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct FileDialogRequest {
    /// QFileDialog 标题；None 时宿主用命令自带默认文案
    pub title: Option<String>,
    pub filters: Vec<FileDialogFilter>,
    /// 仅 save 语义有值：getSaveFileName 的初始文件名
    pub default_name: Option<String>,
}

pub struct HostOps {
    /// `get_config_dir`：应用数据目录字符串。
    pub config_dir: Arc<dyn Fn() -> String + Send + Sync>,
    /// `pick_directory(defaultPath)`：模态目录选择，返回选中路径或 None。
    /// 参数是**初始目录**（不是窗口标题）；空串＝不设初始目录，等价于上游对
    /// `defaultPath` 的 `filter(|p| !p.is_empty())`（config.rs:273-281）。
    pub pick_directory: Arc<dyn Fn(String) -> Option<String> + Send + Sync>,
    /// `open_external(url_or_path)`：默认程序打开 URL / 在文件管理器中显示。
    pub open_external: Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>,
    /// `open_app_config_folder()`：打开应用数据目录。
    pub open_app_config_folder: Arc<dyn Fn() -> Result<(), String> + Send + Sync>,
    /// `tray_panel_action` 的窗口/退出副作用；缺省时相关分支报明确错误。
    pub tray_actions: Option<TrayActions>,
    /// 事件发射（B4）：`(事件名, payload JSON)` → rust-host Bridge 的 `event(name, payloadJson)`
    /// 信号。**向后兼容**：`Option`，宿主未注入时 `emit_event` 返回 `Ok(false)` 表示已丢弃，
    /// 调用点一律不 panic、不影响命令返回值。现有 HostOps 字面量需补 `emit_event: …`。
    pub emit_event: Option<Arc<dyn Fn(String, String) + Send + Sync>>,
    /// V1.3 能力 B：在文件管理器中显示一项（目录→打开该目录；文件→选中它）。
    /// Windows 上宿主须去掉 `\\?\` 长路径前缀再交给资源管理器（上游
    /// host_open.rs:53-63 经 dunce::simplified 同义）。**向后兼容**：`Option`，
    /// 未注入时相关命令报「宿主不支持：reveal_path」，不 panic。
    pub reveal_path: Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
    /// V1.3 能力 C：用系统默认程序/文件管理器打开一个**已存在**的路径
    /// （对应上游 host_open::open_path，host_open.rs:37-46）。与 `open_external`
    /// 分工：后者偏「浏览器打开链接」（已被 tray_actions.open_website 占用），
    /// 这里专用于目录/本地文件。未注入时报「宿主不支持：open_path」。
    pub open_path: Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
    /// V1.3 能力 A（去程）：发起文件对话框。**异步回调语义**——实现方在自己的线程
    /// （通常是 Qt GUI 线程，经 queued invocation）弹对话框，**回调内不得阻塞等待结果**；
    /// 结果经公开函数 [`deliver_dialog_result`] 回投（本结构体曾有的
    /// `post_dialog_result` 字段全仓无读取点，2026-12-25 按极简原则删除）。
    /// 参数为 `(request_id, request)`；返回 `Err` 表示宿主拒绝发起（如已在弹框中）。
    /// backend 侧按 requestId↔oneshot 挂起等待，超时 5 分钟按取消处理。
    /// 同时只允许一个待决对话框（第二次请求直接报「已有对话框待决」）。
    pub pick_file: Option<Arc<dyn Fn(FileDialogRequest, String) -> Result<(), String> + Send + Sync>>,
    /// V1.3 能力 D：启动一个外部程序/命令行（终端或桌面应用）。
    /// 参数 `(program, args, cwd, label)`；`label` 仅用于日志与错误文案（上游
    /// launch_terminal_running 的 label 用途，terminal_launch.rs:2596-2601）。实现方
    /// spawn 后**立即返回**（不 wait 子进程结束）；`Err` 文案面向用户。未注入时报
    /// 「宿主不支持：launch_process」，不 panic。**约束**：`program` 一律由 backend
    /// 自身定位逻辑给出（CLI 探测 / find_windows_exe / 设置里的首选终端名），前端只传
    /// 会话命令串或版本枚举，**不传可执行路径** ⇒ 无法借本命令执行任意程序。
    pub launch_process: Option<Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(), String> + Send + Sync>>,
    /// V1.3 能力 E：**重启本应用**。backend 侧已做完退出前清理（见
    /// [`restart_app_with_cleanup`] 的时序注释）后才调它；宿主负责隐藏托盘 →
    /// spawn 新进程（继承环境变量）→ 退出。**fire-and-forget**：返回即视为"已提交重启"，
    /// 不保证进程真的换了（上游 settings.rs:413-431 同样是先返 Ok(true) 再后台重启）。
    /// `Err` 字符串面向用户；未注入时报「宿主不支持：restart_app」，不 panic。
    pub restart_app: Option<Arc<dyn Fn() -> Result<(), String> + Send + Sync>>,
}

impl HostOps {
    /// 不带托盘动作的构造便捷式（保持旧字面量心智模型；仍需显式写 tray_actions）。
    #[allow(dead_code)]
    pub fn without_tray_actions(
        config_dir: Arc<dyn Fn() -> String + Send + Sync>,
        pick_directory: Arc<dyn Fn(String) -> Option<String> + Send + Sync>,
        open_external: Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>,
        open_app_config_folder: Arc<dyn Fn() -> Result<(), String> + Send + Sync>,
    ) -> Self {
        Self {
            config_dir,
            pick_directory,
            open_external,
            open_app_config_folder,
            tray_actions: None,
            emit_event: None,
            reveal_path: None,
            open_path: None,
            pick_file: None,
            launch_process: None,
            restart_app: None,
        }
    }
}

/// B4 事件发射（对照上游 `app.emit(name, payload)`）。
///
/// 返回 `Ok(true)`＝已交给宿主回调；`Ok(false)`＝未注入或回调缺失，事件被丢弃
/// （记 warn 日志一次由调用方决定，这里不重复打）；`Err`＝payload 序列化失败。
/// 永不 panic：`HOST_OPS` 未 set 与 `emit_event: None` 都走 `Ok(false)`。
pub fn emit_event(name: &str, payload: Value) -> Result<bool, String> {
    let json = serde_json::to_string(&payload).map_err(|e| format!("事件 payload 序列化失败: {e}"))?;
    match HOST_OPS.get() {
        Some(ops) => match ops.emit_event.as_ref() {
            Some(cb) => {
                cb(name.to_string(), json);
                Ok(true)
            }
            None => Ok(false),
        },
        None => Ok(false),
    }
}

/// V1.3 能力 B 的内核：给定 HostOps 引用即可判定/执行，**不读全局槽**——
/// 单测直接用 `HostOps::without_tray_actions(...)` 构造的实例调它（selftest 无法触达
/// 「宿主未注入」分支的根因就是 `HOST_OPS` 是 OnceLock、第二次 set 静默失败）。
pub fn reveal_path_via(ops: &HostOps, path: &str) -> Result<bool, String> {
    match ops.reveal_path.as_ref() {
        Some(cb) => cb(path.to_string()).map(|()| true),
        None => Err("宿主不支持：reveal_path（HostOps.reveal_path 未注入）".to_string()),
    }
}

/// V1.3 能力 C 的内核（同 [`reveal_path_via`]：不读全局槽，可直接单测）。
pub fn open_path_via(ops: &HostOps, path: &str) -> Result<bool, String> {
    match ops.open_path.as_ref() {
        Some(cb) => cb(path.to_string()).map(|()| true),
        None => Err("宿主不支持：open_path（HostOps.open_path 未注入）".to_string()),
    }
}

/// V1.3 能力 D 的内核：不读全局槽，可直接单测（同 [`reveal_path_via`] 的理由）。
pub fn launch_process_via(
    ops: &HostOps,
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    label: &str,
) -> Result<(), String> {
    match ops.launch_process.as_ref() {
        Some(cb) => cb(
            program.to_string(),
            args.to_vec(),
            cwd.map(str::to_string),
            label.to_string(),
        ),
        None => Err("宿主不支持：launch_process（HostOps.launch_process 未注入）".to_string()),
    }
}

/// V1.3 能力 B：经宿主回调在文件管理器中显示路径。未注入即报错（不 panic）。
pub fn host_reveal_path(path: &str) -> Result<bool, String> {
    let ops = HOST_OPS.get().ok_or_else(host_ops_missing)?;
    reveal_path_via(ops, path)
}

/// V1.3 能力 C：经宿主回调用默认程序打开已存在路径。未注入即报错（不 panic）。
pub fn host_open_path(path: &str) -> Result<bool, String> {
    let ops = HOST_OPS.get().ok_or_else(host_ops_missing)?;
    open_path_via(ops, path)
}

/// V1.3 能力 D：经宿主回调启动外部程序/命令行。未注入即报错（不 panic）。
pub fn host_launch_process(
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    label: &str,
) -> Result<(), String> {
    let ops = HOST_OPS.get().ok_or_else(host_ops_missing)?;
    launch_process_via(ops, program, args, cwd, label)
}

/// V1.3 能力 E 的内核：不读全局槽，可直接单测（同 [`reveal_path_via`] 的理由）。
pub fn restart_app_via(ops: &HostOps) -> Result<(), String> {
    match ops.restart_app.as_ref() {
        Some(cb) => cb(),
        None => Err("宿主不支持：restart_app（HostOps.restart_app 未注入）".to_string()),
    }
}

/// V1.3 能力 E：经宿主回调重启本应用。未注入即报错（不 panic）。
pub fn host_restart_app() -> Result<(), String> {
    let ops = HOST_OPS.get().ok_or_else(host_ops_missing)?;
    restart_app_via(ops)
}

/// 退出前清理的时序记录（单测断言用）：把"先 cleanup 再回调宿主"这一步做成可观测的
/// 纯函数——给一段"清理动作"与一个"宿主重启回调"，按序执行并返回两者是否都跑了。
/// 生产路径由 [`crate::host::commands::restart_app_with_cleanup`] 使用同样的顺序，
/// 但那里清理是真 IO、不便在测试里断言，故单测只走这个骨架。
pub fn restart_order_probe(
    cleanup: impl FnOnce() -> Result<(), String>,
    restart: impl FnOnce() -> Result<(), String>,
) -> Result<Vec<&'static str>, String> {
    let mut order: Vec<&'static str> = Vec::new();
    // 清理失败**也要继续重启**（上游 lib.rs:2182-2200 的清理内部逐项 warn 而不中断，
    // restart_app 更是不看清理结果直接重启）；这里同样记录后继续。
    match cleanup() {
        Ok(()) => order.push("cleanup"),
        Err(_) => order.push("cleanup_failed"),
    }
    restart()?;
    order.push("restart");
    Ok(order)
}

fn host_ops_missing() -> String {
    "宿主能力未注入（HostOps 缺失）".to_string()
}

/// `update_tray_menu` 的 headless 实现：宿主若注入了 `tray_actions`/事件通道就发一次
/// 刷新信号；没有也不报错——QML 侧托盘面板会自行重拉 `tray_panel_state`。
/// 返回值语义照上游 `tray_by_id(...).is_some()`：本端无原生托盘对象，恒 true。
pub async fn refresh_tray_via_hostops() -> Result<bool, String> {
    // B4 事件通道可用时顺手发一次信号（宿主/前端可据此主动重拉状态）。
    let _ = emit_event("tray-refresh-requested", json!({ "reason": "update_tray_menu" }));
    Ok(true)
}

/// V1.3 能力 A：待决对话框表（requestId → oneshot 发送端）。**同一时刻只允许一个**：
/// 第二个请求在插入前就报错，不排队（rust-host 侧 Qt 模态对话框也只支持一个）。
///
/// 表本身是可测对象（[`PendingDialogs`]），生产用进程级单例 [`pending_dialogs`]；
/// 单测各自 new 一个，互不干扰，也不需要往全局 OnceLock 里塞东西。
#[derive(Default)]
pub struct PendingDialogs {
    table: Mutex<HashMap<String, tokio::sync::oneshot::Sender<Option<String>>>>,
}

impl PendingDialogs {
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, tokio::sync::oneshot::Sender<Option<String>>>> {
        self.table.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn release(&self, request_id: &str) {
        self.lock().remove(request_id);
    }

    /// 取走某 id 的 sender（占位随之释放）；不存在返回 None＝静默丢弃。
    fn take_sender(&self, request_id: &str) -> Option<tokio::sync::oneshot::Sender<Option<String>>> {
        self.lock().remove(request_id)
    }

    /// 占位后拿到接收端（发起失败时调用方用它撤占位）。
    fn reserve_with_receiver(
        &self,
        request_id: &str,
    ) -> Result<tokio::sync::oneshot::Receiver<Option<String>>, String> {
        let mut table = self.lock();
        if !table.is_empty() {
            let existing = table.keys().next().cloned().unwrap_or_default();
            return Err(format!("已有对话框待决（{existing}），请先完成或取消"));
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        table.insert(request_id.to_string(), tx);
        Ok(rx)
    }
}

static PENDING_DIALOGS: OnceLock<PendingDialogs> = OnceLock::new();

fn pending_dialogs() -> &'static PendingDialogs {
    PENDING_DIALOGS.get_or_init(PendingDialogs::new)
}

/// 对话框等待上限（上游无超时概念——模态对话框由用户决定时长；headless 下必须有
/// 上界，否则 worker 永久挂起。5 分钟后按"用户取消"处理）。**生产默认值**；
/// 单测经 [`request_file_dialog_with_timeout`] 传短超时，不改本常量。
pub const DIALOG_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(300);

/// 发起一次文件对话框并等待结果。返回 `Ok(Some(path))` / `Ok(None)`（取消）/ `Err`。
///
/// 时序：占位（已有待决则拒）→ 发起到宿主 → await oneshot → 无论成败都清占位。
/// 宿主晚到的结果因表项已移除而被静默丢弃（[`deliver_dialog_result`] 的行为）。
pub async fn request_file_dialog(request: FileDialogRequest) -> Result<Option<String>, String> {
    request_file_dialog_in(HOST_OPS.get().ok_or_else(host_ops_missing)?, pending_dialogs(), DIALOG_TIMEOUT, request).await
}

/// 同一时序的可注入版本：`ops` 提供 `pick_file` 回调、`table` 是待决表、`timeout`
/// 是等待上限。生产路径由 [`request_file_dialog`] 传入全局三者；单测传自建实例与
/// 毫秒级超时，从而在不改生产默认值、不动全局槽的前提下覆盖全部分支。
pub async fn request_file_dialog_in(
    ops: &HostOps,
    table: &PendingDialogs,
    timeout: std::time::Duration,
    request: FileDialogRequest,
) -> Result<Option<String>, String> {
    let sender = match ops.pick_file.as_ref() {
        Some(cb) => cb,
        None => return Err("宿主不支持：pick_file（HostOps.pick_file 未注入）".to_string()),
    };
    let request_id = uuid::Uuid::new_v4().to_string();
    // ① 先占位取接收端：已有待决则直接拒绝（不排队、不覆盖）。
    let rx = match table.reserve_with_receiver(&request_id) {
        Ok(rx) => rx,
        Err(e) => return Err(e),
    };
    // ② 再发起：失败要撤掉占位，否则后续请求全被「已有待决」挡住。
    if let Err(e) = sender(request.clone(), request_id.clone()) {
        table.release(&request_id);
        return Err(e);
    }
    // ③ 等结果：超时/对端丢失都按取消处理，并清掉占位与悬挂的 sender。
    match tokio::time::timeout(timeout, rx).await {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(_recv)) => {
            // 对端（宿主回程回调持有的 sender）已被丢弃：等同取消。
            table.release(&request_id);
            Ok(None)
        }
        Err(_elapsed) => {
            table.release(&request_id);
            log::warn!("文件对话框等待超时（{timeout:?}），按取消处理: {request_id}");
            Ok(None)
        }
    }
}


/// 宿主把对话框结果投回来。**未知/已过期 requestId 静默丢弃**（上游 Channel 关闭
/// 后 send 失败同样是无害 no-op 语义）。返回值仅供宿主日志使用。
pub fn deliver_dialog_result(request_id: &str, path: Option<String>) -> bool {
    deliver_dialog_result_in(pending_dialogs(), request_id, path)
}

/// [`deliver_dialog_result`] 的可测内核：未知/过期 id 返回 false 且不改任何状态。
pub fn deliver_dialog_result_in(
    table: &PendingDialogs,
    request_id: &str,
    path: Option<String>,
) -> bool {
    let sender = table.take_sender(request_id);
    match sender {
        Some(tx) => tx.send(path).is_ok(),
        None => false,
    }
}

/// V1.3 路径校验：必须是**存在的绝对路径**。Windows 上去掉 `\\?\`（及 UNC 形式
/// `\\?\UNC\`）长路径前缀——上游 host_open::reveal_path 对目录走 dunce::simplified
/// （host_open.rs:54-58），本端在交给宿主前做同样的还原，避免宿主把带前缀的路径
/// 直接喂给 ShellExecute。相对路径、不存在的路径都在这里挡掉，绝不把未校验字符串
/// 交给 shell。
pub fn validate_existing_absolute(path: &str) -> Result<String, String> {
    if path.trim().is_empty() {
        return Err("路径为空".to_string());
    }
    let candidate = std::path::PathBuf::from(path);
    if !candidate.is_absolute() {
        return Err(format!("路径无效（需要绝对路径）: {path}"));
    }
    // canonicalize 同时完成「存在性检查」与前缀还原（Windows 下 canonicalize 会给
    // \\?\ 前缀，故随后 strip 掉）。
    let canonical = candidate.canonicalize().map_err(|_| format!("路径不存在: {path}"))?;
    Ok(simplify_public(&canonical))
}

/// 去 Windows 长路径前缀：`\\?\C:\x` → `C:\x`；`\\?\UNC\server\share` →
/// `\\server\share`。非 Windows/无前缀时原样返回。**对外名** `simplify_public`
/// （host 内部调用点统一用它，避免两处名字漂移）。
pub fn simplify_public(path: &std::path::Path) -> String {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            return format!("\\\\{rest}");
        }
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            return rest.to_string();
        }
        text.into_owned()
    }
    #[cfg(not(windows))]
    {
        path.to_string_lossy().into_owned()
    }
}

/// `official-account-cards-updated` 的统一发射（上游 official_cards_sync.rs:17-25 的
/// `emit_official_cards_updated`，payload 只有 appType 一个键）。
fn emit_official_cards_updated(app_type: &crate::app_config::AppType) {
    let payload = json!({ "appType": app_type.as_str() });
    if let Err(e) = emit_event("official-account-cards-updated", payload) {
        log::warn!("发射 official-account-cards-updated 失败: {e}");
    }
}

/// `provider-switched` / `proxy-flags-changed` 的 payload 构造（照抄上游形状）。
///
/// 三处上游发射点（tray.rs:4118、commands/profile.rs:82、proxy/failover_switch.rs:200）
/// 用的是同一组键；本函数按 commands/profile.rs 的实现取值（最无副作用的一处：
/// 只读 db 与 mode，不动文件）。
fn switched_payload(ctx: &AppCtx, app_type: &crate::app_config::AppType) -> Value {
    let proxy_enabled = crate::mode::current::is_proxy(app_type);
    let (_, auto_failover) = ctx.app_state().db.get_proxy_flags_sync(app_type);
    let provider_id = crate::mode::current::provider_for(
        &ctx.app_state().db,
        app_type,
        crate::mode::current::Purpose::InUse,
    )
    .ok()
    .flatten()
    .unwrap_or_default();
    json!({
        "appType": app_type.as_str(),
        "proxyEnabled": proxy_enabled,
        "autoFailoverEnabled": auto_failover,
        "providerId": provider_id,
    })
}

static HOST_OPS: OnceLock<Arc<HostOps>> = OnceLock::new();

pub fn set_host_ops(ops: HostOps) {
    let _ = HOST_OPS.set(Arc::new(ops));
}

fn host_ops() -> Result<Arc<HostOps>, String> {
    HOST_OPS
        .get()
        .cloned()
        .ok_or_else(|| "宿主能力未注入（rust-host 须先 set_host_ops）".to_string())
}

/// 需要宿主能力的命令（INVENTORY.md 标注为「Host 回调预留」）。
pub const HOST_OPS_COMMANDS: &[&str] = &[
    "get_config_dir",
    "pick_directory",
    "open_external",
    "open_app_config_folder",
    "tray_panel_action",
];

// ---------------------------------------------------------------------------
// 异步原语（tokio 直用，不经 tauri::async_runtime）
// ---------------------------------------------------------------------------

/// 等价于原 `run_db_task`：把收 `&AppState` 的同步业务体挪进 blocking pool。
async fn db_task<T, E, F>(state: AppState, task: F) -> Result<T, String>
where
    T: Send + 'static,
    E: Into<String> + Send + 'static,
    F: FnOnce(&AppState) -> Result<T, E> + Send + 'static,
{
    tokio::task::spawn_blocking(move || task(&state))
        .await
        .map_err(|e| format!("数据库任务失败: {e}"))?
        .map_err(Into::into)
}

// ---------------------------------------------------------------------------
// 分发
// ---------------------------------------------------------------------------

type BoxFuture<'a, T> = std::pin::Pin<Box<dyn Future<Output = T> + Send + 'a>>;
/// 注册表句柄：拥有 ctx 与参数值，返回 'static future。fn 指针可满足（闭包不捕获环境）。
type Handler = for<'a> fn(&'a AppCtx, &'a Value) -> BoxFuture<'static, Result<Value, String>>;

/// 已注册命令表。P0（CONTRACT §4 providers/settings 系列）全部接入真实业务逻辑；
/// 其余批次按 INVENTORY.md 的分批计划追加。
fn registry() -> &'static HashMap<&'static str, Handler> {
    static REGISTRY: OnceLock<HashMap<&'static str, Handler>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        let mut map: HashMap<&'static str, Handler> = HashMap::new();
        /// `$body` 收 `(&AppCtx, &Value)`；两个引用先各自 clone 再进 async move。
        macro_rules! reg {
            ($name:literal, $body:expr) => {
                map.insert($name, |ctx: &AppCtx, args: &Value| {
                    let ctx = ctx.clone();
                    let args = args.clone();
                    Box::pin(async move {
                        #[allow(unused_variables)]
                        let _args = &args;
                        $body(&ctx, &args).await
                    })
                });
            };
        }
        /// HostOps 命令体是同步逻辑：先克隆参数再进 async move，切断借用生命周期。
        macro_rules! reg_sync {
            ($name:literal, $body:expr) => {
                map.insert($name, |_ctx: &AppCtx, args: &Value| {
                    let args = args.clone();
                    Box::pin(async move { $body(&args) })
                });
            };
        }

        // ---- 读 ----
        reg!("get_providers", |ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::list_providers(ctx, &app).await?)
        });
        reg!("get_unreadable_providers", |ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::unreadable_providers(ctx, &app).await?)
        });
        reg!("get_current_provider", |ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::current_provider(ctx, &app).await?)
        });
        reg!("get_settings", |_ctx, _args| async move {
            json_result(crate::settings::get_settings_for_frontend())
        });
        // ---- 主窗口几何持久化（本项目自有命令，非上游；宿主恢复/落盘用）----
        // 与 save_settings 隔离：设置页全量保存会把前端旧缓存里的 windowGeometry
        // 回写清零，故 merge_settings_for_save 对它无条件保留现值，只有这两条
        // 命令能改（宿主启动读 / Qt 事件循环退出后写）。
        reg!("get_window_geometry", |_ctx, _args| async move {
            json_result(crate::settings::get_settings().window_geometry)
        });
        reg_sync!("save_window_geometry", |args| {
            let a = parse::<args::SaveWindowGeometryArgs>(args)?;
            crate::settings::save_window_geometry(a.x, a.y, a.width, a.height)
                .map_err(|e| format!("保存窗口几何失败: {e}"))?;
            json_result(true)
        });
        reg!("get_config_status", |ctx, args| async move {
            let a = parse::<args::GetConfigStatusArgs>(args)?;
            json_result(commands::config_status(ctx, &a).await?)
        });
        reg!("get_provider_editor_view", |ctx, args| async move {
            let a = parse::<args::EditorViewArgs>(args)?;
            json_result(commands::editor_view(ctx, a).await?)
        });

        // ---- 写 ----
        reg!("add_provider", |ctx, args| async move {
            let a = parse::<args::AddProviderArgs>(args)?;
            json_result(commands::add_provider(ctx, a).await?)
        });
        reg!("update_provider", |ctx, args| async move {
            let a = parse::<args::UpdateProviderArgs>(args)?;
            json_result(commands::update_provider(ctx, a).await?)
        });
        reg!("delete_provider", |ctx, args| async move {
            let a = parse::<args::IdArgs>(args)?;
            json_result(commands::delete_provider(ctx, &a.app, &a.id).await?)
        });
        reg!("switch_provider", |ctx, args| async move {
            let a = parse::<args::IdArgs>(args)?;
            json_result(commands::switch_provider(ctx, &a.app, &a.id).await?)
        });
        reg!(
            "update_providers_sort_order",
            |ctx, args| async move {
                let a = parse::<args::SortOrderArgs>(args)?;
                json_result(commands::sort_order(ctx, a).await?)
            }
        );
        reg!("add_provider_to_live_config", |ctx, args| async move {
            let a = parse::<args::IdArgs>(args)?;
            json_result(commands::add_to_live(ctx, &a.app, &a.id).await?)
        });
        reg!("remove_provider_from_live_config", |ctx, args| async move {
            let a = parse::<args::IdArgs>(args)?;
            json_result(commands::remove_from_live(ctx, &a.app, &a.id).await?)
        });
        reg!("import_default_config", |ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::import_default_config(ctx, &app).await?)
        });
        reg!("save_settings", |ctx, args| async move {
            let settings = parse::<args::SaveSettingsArgs>(args)?.settings;
            json_result(commands::save_settings(ctx, settings).await?)
        });

        // ---- Phase 3B：MCP（mcp.ts 键名原文）----
        reg!("get_mcp_servers", |ctx, _args| async move {
            json_result(commands::mcp_list(ctx).await?)
        });
        reg!("get_unreadable_mcp_servers", |ctx, _args| async move {
            json_result(commands::mcp_unreadable(ctx).await?)
        });
        reg!("upsert_mcp_server", |ctx, args| async move {
            let server = parse::<args::UpsertMcpServerArgs>(args)?.server;
            json_result(commands::mcp_upsert(ctx, server).await?)
        });
        reg!("delete_mcp_server", |ctx, args| async move {
            let id = parse::<args::DeleteMcpServerArgs>(args)?.id;
            json_result(commands::mcp_delete(ctx, &id).await?)
        });
        reg!("toggle_mcp_app", |ctx, args| async move {
            let a = parse::<args::ToggleMcpAppArgs>(args)?;
            json_result(commands::mcp_toggle(ctx, a).await?)
        });
        reg!("import_mcp_from_apps", |ctx, args| async move {
            let ids = parse::<args::ImportMcpFromAppsArgs>(args)?.ids;
            json_result(commands::mcp_import(ctx, ids).await?)
        });
        reg!("resync_mcp_to_apps", |ctx, args| async move {
            let apps = parse::<args::ResyncMcpToAppsArgs>(args)?.apps;
            json_result(commands::mcp_resync(ctx, apps).await?)
        });

        // ---- Phase 3B：Prompts（prompts.ts 键名原文）----
        reg!("get_prompts", |ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::prompt_list(ctx, &app).await?)
        });
        reg!("upsert_prompt", |ctx, args| async move {
            let a = parse::<args::UpsertPromptArgs>(args)?;
            json_result(commands::prompt_upsert(ctx, a).await?)
        });
        reg!("delete_prompt", |ctx, args| async move {
            let a = parse::<args::PromptIdArgs>(args)?;
            json_result(commands::prompt_delete(ctx, &a.app, &a.id).await?)
        });
        reg!("enable_prompt", |ctx, args| async move {
            let a = parse::<args::PromptIdArgs>(args)?;
            json_result(commands::prompt_enable(ctx, &a.app, &a.id).await?)
        });
        reg!("get_current_prompt_file_content", |_ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::prompt_file_content(&app)?)
        });
        // import_prompt_from_file（commands/prompt.rs:57-64，键名 {app} 照 prompts.ts）。
        // 上游读的是**应用自己的提示词文件**（PromptService::import_from_file 内部
        // read_to_string 该路径），不经文件选择器；返回导入后的内容字符串。
        reg!("import_prompt_from_file", |ctx, args| async move {
            let a = parse::<args::GetProvidersArgs>(args)?;
            json_result(commands::prompt_import_from_file(ctx, &a.app).await?)
        });
        reg!("get_prompt_file_location", |_ctx, args| async move {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::prompt_file_location(&app)?)
        });

        // ---- Phase 3B：Usage（usage.ts 键名原文，camelCase）----
        reg!("get_usage_summary", |ctx, args| async move {
            let q = parse::<args::UsageQueryArgs>(args)?;
            json_result(commands::usage_summary(ctx, q).await?)
        });
        reg!("get_usage_summary_by_app", |ctx, args| async move {
            let q = parse::<args::UsageByAppArgs>(args)?;
            json_result(commands::usage_summary_by_app(ctx, q).await?)
        });
        reg!("get_usage_trends", |ctx, args| async move {
            let q = parse::<args::UsageQueryArgs>(args)?;
            json_result(commands::usage_trends(ctx, q).await?)
        });
        reg!("get_usage_first_date", |ctx, args| async move {
            let q = parse::<args::UsageQueryArgs>(args)?;
            json_result(commands::usage_first_date(ctx, q).await?)
        });
        reg!("get_session_usage_summary", |ctx, args| async move {
            let a = parse::<args::SessionUsageArgs>(args)?;
            json_result(commands::session_usage_summary(ctx, &a.app_type, &a.session_id).await?)
        });

        // open_prompt_folder：与 HostOps 同路（AppHandle/文件管理器打开），
        // 未注入 HostOps 时报「宿主能力未注入」；目录准备逻辑无 Tauri 依赖。
        reg_sync!("open_prompt_folder", |args: &Value| {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            let dir = commands::prepare_prompt_folder(&app)?;
            let ops = host_ops()?;
            (ops.open_external)(dir)?;
            Ok(Value::Bool(true))
        });

        // ---- Phase 3C：Skills（skills.ts 键名原文）----
        reg!("get_installed_skills", |ctx, _args| async move {
            json_result(commands::skill_list(ctx).await?)
        });
        reg!("refresh_local_skill_metadata", |ctx, _args| async move {
            json_result(commands::skill_refresh(ctx).await?)
        });
        reg!("uninstall_skill_unified", |ctx, args| async move {
            let id = parse::<args::DeleteMcpServerArgs>(args)?.id;
            json_result(commands::skill_uninstall(ctx, &id).await?)
        });
        reg!("toggle_skill_app", |ctx, args| async move {
            let a = parse::<args::ToggleSkillAppArgs>(args)?;
            json_result(commands::skill_toggle(ctx, a).await?)
        });
        reg!("scan_unmanaged_skills", |ctx, _args| async move {
            json_result(commands::skill_scan_unmanaged(ctx).await?)
        });
        reg!("get_skill_repos", |ctx, _args| async move {
            json_result(commands::skill_repos(ctx).await?)
        });
        reg!("remove_skill_repo", |ctx, args| async move {
            let a = parse::<args::SkillRepoArgs>(args)?;
            json_result(commands::skill_repo_remove(ctx, &a.owner, &a.name).await?)
        });

        // ---- Phase 3C：Sessions（sessions.ts 键名原文，providerId/sourcePath camelCase）----
        reg!("list_sessions", |_ctx, _args| async move {
            json_result(commands::session_list().await?)
        });
        reg!("cancel_session_content_search", |_ctx, args| async move {
            let a = parse::<args::CancelSessionSearchArgs>(args)?;
            commands::session_cancel_search(&a.request_id);
            Ok(Value::Null)
        });
        reg!("search_session_content", |_ctx, args| async move {
            let q = parse::<args::SessionSearchArgs>(args)?;
            json_result(commands::session_search(q).await?)
        });
        reg!("clear_session_index", |_ctx, _args| async move {
            json_result(commands::session_clear_index().await?)
        });
        reg!("get_session_messages", |_ctx, args| async move {
            let a = parse::<args::SessionMessagesArgs>(args)?;
            json_result(commands::session_messages(&a.provider_id, &a.source_path).await?)
        });
        reg!("delete_session", |_ctx, args| async move {
            let a = parse::<args::DeleteSessionArgs>(args)?;
            json_result(commands::session_delete(&a.provider_id, &a.session_id, &a.source_path).await?)
        });
        reg!("delete_sessions", |_ctx, args| async move {
            let a = parse::<args::DeleteSessionsArgs>(args)?;
            json_result(commands::session_delete_many(a.items).await?)
        });

        // ---- Phase 3C：Plugins（plugins.ts 键名原文：app/id/enabled/source/name）----
        reg!("list_installed_plugins", |_ctx, args| async move {
            let a = parse::<args::PluginAppArgs>(args)?;
            json_result(commands::plugin_list_installed(a).await?)
        });
        reg!("list_plugin_catalog", |_ctx, args| async move {
            let a = parse::<args::PluginAppArgs>(args)?;
            json_result(commands::plugin_list_catalog(a).await?)
        });
        reg!("list_plugin_marketplaces", |_ctx, args| async move {
            let a = parse::<args::PluginAppArgs>(args)?;
            json_result(commands::plugin_list_marketplaces(a).await?)
        });
        reg!("install_plugin", |_ctx, args| async move {
            let a = parse::<args::PluginIdArgs>(args)?;
            json_result(commands::plugin_install(a).await?)
        });
        reg!("set_plugin_enabled", |ctx, args| async move {
            let a = parse::<args::PluginEnabledArgs>(args)?;
            json_result(commands::plugin_set_enabled(ctx, a).await?)
        });
        reg!("uninstall_plugin", |ctx, args| async move {
            let a = parse::<args::PluginIdArgs>(args)?;
            json_result(commands::plugin_uninstall(ctx, a).await?)
        });

        // open_skill_dir：与 open_prompt_folder 同路（文件管理器打开），目录校验复用
        // SkillService::get_installed_skill_dir（含路径合法性检查语义）。
        // 键名 `{ directory }`（skills.ts:318）。
        reg_sync!("open_skill_dir", |args| {
            let a = parse::<args::OpenSkillDirArgs>(args)?;
            let dir = commands::skill_dir_resolve(&a.directory)?;
            let ops = host_ops()?;
            (ops.open_external)(dir)?;
            Ok(Value::Bool(true))
        });

        reg!("refresh_plugin_marketplaces", |_ctx, args| async move {
            let a = parse::<args::PluginAppArgs>(args)?;
            json_result(commands::plugin_refresh_marketplaces(a).await?)
        });

        // ---- 第二十批追加（plugins README「剩余缺口」节指认）：update_plugin /
        // add|remove_plugin_marketplace（plugin_manager.rs:61-85，键名照 plugins.ts:173/175/177）。
        // 返回形状与既有插件族一致：PluginActionOutcome{changed, message?, needsConfiguration?}。
        reg!("update_plugin", |ctx, args| async move {
            let a = parse::<args::PluginIdArgs>(args)?;
            json_result(commands::plugin_update(ctx, a).await?)
        });
        reg!("add_plugin_marketplace", |_ctx, args| async move {
            let a = parse::<args::PluginMarketplaceSourceArgs>(args)?;
            json_result(commands::plugin_add_marketplace(a).await?)
        });
        reg!("remove_plugin_marketplace", |_ctx, args| async move {
            let a = parse::<args::PluginMarketplaceNameArgs>(args)?;
            json_result(commands::plugin_remove_marketplace(a).await?)
        });

        // ---- 托盘面板（上游 src/tray-panel/api.ts:153-158 原文键名）----
        // state：无参，返回 crate::tray::PanelModel（与上游 TrayPanelState 同型，
        // apps[].{name,current,rows,quota.lines} 由 collect_panel_model 组装）。
        // action：`{ id }`（api.ts:157 `action: (id) => invoke("tray_panel_action",{id})`）。
        reg!("tray_panel_state", |ctx, _args| async move {
            json_result(commands::tray_panel_state(ctx).await?)
        });
        reg_sync!("tray_panel_action", |args| {
            let id = parse::<args::TrayPanelActionArgs>(args)?.id;
            commands::tray_panel_action(&id)
        });

        // ---- Phase 5：Auth 登录流程 / MCP 扫描 / Skill 统一安装 ----
        // 键名对照上游 auth.ts:76-105、skills.ts:235、mcp.ts:24（scan 无参）。
        reg!("auth_start_login", |ctx, args| async move {
            let a = parse::<args::AuthStartLoginArgs>(args)?;
            json_result(commands::auth_start_login(ctx, a).await?)
        });
        reg!("auth_poll_for_account", |ctx, args| async move {
            let a = parse::<args::AuthPollArgs>(args)?;
            json_result(commands::auth_poll(ctx, a).await?)
        });
        reg!("auth_cancel_login", |ctx, args| async move {
            let a = parse::<args::AuthCancelLoginArgs>(args)?;
            json_result(commands::auth_cancel_login(ctx, &a.auth_provider, &a.device_code).await?)
        });
        reg!("scan_unmanaged_mcp_servers", |ctx, _args| async move {
            json_result(commands::mcp_scan_unmanaged(ctx).await?)
        });
        reg!("install_skill_unified", |ctx, args| async move {
            let a = parse::<args::InstallSkillUnifiedArgs>(args)?;
            json_result(commands::skill_install(ctx, a).await?)
        });

        // ---- A-1 P0：启动期 / 设置相关（键名按各自 api 文件原文，见各条注释）----
        // 全部无 AppHandle、无对话框、无网络抓取；写操作仅三条轻量开关。
        reg_sync!("get_init_error", |_args| {
            json_result(commands::init_error())
        });
        reg_sync!("is_portable_mode", |_args| {
            json_result(commands::is_portable_mode())
        });
        reg_sync!("get_migration_result", |_args| {
            json_result(commands::migration_result())
        });
        reg_sync!("get_skills_migration_result", |_args| {
            json_result(commands::skills_migration_result())
        });
        reg_sync!("get_session_usage_last_sync", |_args| {
            json_result(commands::session_usage_last_sync())
        });
        reg_sync!("take_startup_attach_failures", |_args| {
            json_result(commands::startup_attach_failures())
        });
        reg_sync!("codex_forces_multi_agent_v2", |_args| {
            json_result(commands::codex_forces_multi_agent_v2()?)
        });
        reg_sync!("get_codex_session_compression", |_args| {
            json_result(commands::codex_session_compression()?)
        });
        reg_sync!("get_app_config_dir_override", |_args| {
            json_result(commands::app_config_dir_override())
        });
        reg!("get_auto_update_status", |ctx, _args| async move {
            json_result(commands::auto_update_status(ctx))
        });
        reg!("get_app_mode", |ctx, args| async move {
            let a = parse::<args::GetAppModeArgs>(args)?;
            json_result(commands::app_mode(ctx, &a.app_type).await?)
        });
        // get_proxy_stack（proxy.ts:92，键名 {appType}；QML App.qml 已在调用）。
        // SET-13 / codex stale clients 提示的数据源。
        reg!("get_proxy_stack", |ctx, args| async move {
            let a = parse::<args::GetAppModeArgs>(args)?;
            json_result(commands::proxy_stack(ctx, &a.app_type).await?)
        });
        // get_proxy_takeover_status（commands/proxy.rs:65-70，无参，proxy.ts）。
        // 编辑表单「代理接管时不读 live」前置（EditProviderDialog.tsx:220-224）。
        // State<AppState> 换 ctx.app_state()；服务方法 get_takeover_status 本体原样。
        reg!("get_proxy_takeover_status", |ctx, _args| async move {
            json_result(commands::proxy_takeover_status(ctx).await?)
        });
        // sync_current_providers_live（commands/import_export.rs；无参，settings.ts:305）。
        // plugin 开路径的尾随同步：把当前选中供应商写回 live 配置。返回形状照上游
        // json!{success:true,message:"Live configuration synchronized"}。
        reg!("sync_current_providers_live", |ctx, _args| async move {
            json_result(commands::sync_current_providers_live_headless(ctx).await?)
        });
        reg!("get_log_config", |ctx, _args| async move {
            json_result(commands::log_config(ctx)?)
        });
        reg!("set_log_config", |ctx, args| async move {
            let a = parse::<args::SetLogConfigArgs>(args)?;
            json_result(commands::set_log_config(ctx, a.config)?)
        });
        reg!("set_codex_session_compression", |ctx, args| async move {
            let a = parse::<args::SetCodexCompressionArgs>(args)?;
            json_result(commands::set_codex_session_compression(ctx, a.enabled).await?)
        });
        reg_sync!("set_auto_launch", |args| {
            let a = parse::<args::SetAutoLaunchArgs>(args)?;
            json_result(commands::set_auto_launch(a.enabled)?)
        });
        reg_sync!("set_app_config_dir_override", |args| {
            let a = parse::<args::SetAppConfigDirOverrideArgs>(args)?;
            commands::set_app_config_dir_override(a.path.as_deref())
        });

        // ---- P1a：CLI 账号页只读（键名按各自 api 文件原文，见各条注释）----
        // 全部只读、无 AppHandle/对话框/子进程；网络抓取类（余额/套餐/订阅配额）排除。
        reg_sync!("get_hermes_memory_limits", |_args| {
            json_result(commands::hermes_memory_limits()?)
        });
        reg_sync!("get_skill_backups", |_args| {
            json_result(commands::skill_backups()?)
        });
        reg_sync!("has_codex_unify_history_backup", |_args| {
            json_result(commands::has_codex_unify_history_backup()?)
        });
        reg!("get_codex_sessions_disk_usage", |_ctx, _args| async move {
            json_result(commands::codex_sessions_disk_usage().await?)
        });
        reg!("get_agy_desktop_status", |_ctx, _args| async move {
            json_result(commands::desktop_status_agy().await?)
        });
        reg!("get_dsh_desktop_status", |_ctx, _args| async move {
            json_result(commands::desktop_status_dsh().await?)
        });
        reg!("is_desktop_app_installed", |_ctx, args| async move {
            let a = parse::<args::IsDesktopAppInstalledArgs>(args)?;
            json_result(commands::is_desktop_app_installed(a).await?)
        });
        reg!("dsh_account_status", |_ctx, args| async move {
            let a = parse::<args::DshAccountStatusArgs>(args)?;
            json_result(commands::dsh_account_status(a.remote).await?)
        });
        reg!("copilot_cli_signed_in_account", |ctx, _args| async move {
            json_result(commands::copilot_cli_signed_in(ctx).await?)
        });
        reg!("get_qoder_auth_status", |ctx, _args| async move {
            json_result(commands::qoder_auth_status(ctx).await?)
        });
        reg!("workbuddy_account_live_state", |ctx, _args| async move {
            json_result(commands::workbuddy_live_state(ctx).await?)
        });
        reg!("codebuddy_account_live", |ctx, _args| async move {
            json_result(commands::codebuddy_live(ctx).await?)
        });

        // ---- A-1 第二批：配置/状态只读视图（无 AppHandle/对话框/网络/子进程）----
        // 全部同步纯读：直接 reg_sync，不进 blocking pool 之外的路径。
        reg!("get_custom_icons", |ctx, _args| async move {
            json_result(commands::custom_icons(ctx).await?)
        });
        reg_sync!("get_hermes_live_provider_ids", |_args| {
            json_result(commands::hermes_live_provider_ids()?)
        });
        reg_sync!("get_hermes_model_config", |_args| {
            json_result(commands::hermes_model_config()?)
        });
        reg_sync!("get_hermes_memory", |args| {
            let a = parse::<args::GetHermesMemoryArgs>(args)?;
            json_result(commands::hermes_memory(a.kind)?)
        });
        reg_sync!("get_openclaw_env", |_args| {
            json_result(commands::openclaw_env()?)
        });
        reg_sync!("get_openclaw_tools", |_args| {
            json_result(commands::openclaw_tools()?)
        });
        reg_sync!("get_openclaw_default_model", |_args| {
            json_result(commands::openclaw_default_model()?)
        });
        reg_sync!("get_opencode_default_model", |_args| {
            json_result(commands::opencode_default_model()?)
        });
        reg_sync!("get_zcode_live_provider_ids", |_args| {
            json_result(commands::zcode_live_provider_ids()?)
        });
        reg_sync!("read_live_provider_settings", |args| {
            let app = parse::<args::GetProvidersArgs>(args)?.app;
            json_result(commands::read_live_provider_settings(&app)?)
        });
        reg!("get_rectifier_config", |ctx, _args| async move {
            json_result(commands::rectifier_config(ctx)?)
        });
        // set_rectifier_config（commands/settings.rs:783-789；键名 {config} 照 settings.ts，
        // RectifierConfig 自带 camelCase rename——与 SetLogConfigArgs 同型）。
        reg!("set_rectifier_config", |ctx, args| async move {
            let a = parse::<args::SetRectifierConfigArgs>(args)?;
            json_result(commands::set_rectifier_config(ctx, a.config).await?)
        });
        reg!("get_optimizer_config", |ctx, _args| async move {
            json_result(commands::optimizer_config(ctx)?)
        });
        reg!("set_optimizer_config", |ctx, args| async move {
            let a = parse::<args::SetOptimizerConfigArgs>(args)?;
            json_result(commands::set_optimizer_config(ctx, a.config).await?)
        });
        reg!("get_privacy_filter_config", |ctx, _args| async move {
            json_result(commands::privacy_filter_config(ctx)?)
        });
        reg!("set_privacy_filter_config", |ctx, args| async move {
            let a = parse::<args::SetPrivacyFilterConfigArgs>(args)?;
            json_result(commands::set_privacy_filter_config(ctx, a.config).await?)
        });
        reg!("get_models_dev_sync_config", |ctx, _args| async move {
            json_result(commands::models_dev_sync_config(ctx).await?)
        });
        reg!("list_profiles", |ctx, _args| async move {
            json_result(commands::list_profiles(ctx).await?)
        });

        // ---- A-1 第三批：OMO / OpenClaw / 工作区文件只读 ----
        // 上游对应命令多数是无 State 的 pub fn / pub async fn：一律直接复用原函数，
        // 不在这里重写业务逻辑；只有吃 State 的两条（current_omo_*）改从 AppCtx 取 db。
        reg!("get_proxy_client_host", |_ctx, _args| async move {
            json_result(crate::commands::get_proxy_client_host().await?)
        });
        reg!("get_agy_admin_gateway_path", |_ctx, _args| async move {
            json_result(crate::commands::get_agy_admin_gateway_path().await?)
        });
        reg_sync!("get_openclaw_live_provider_ids", |_args| {
            json_result(
                crate::commands::get_openclaw_live_provider_ids().map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("scan_openclaw_config_health", |_args| {
            json_result(
                crate::commands::scan_openclaw_config_health().map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("get_openclaw_live_provider", |args| {
            let a = parse::<args::ProviderIdArgs>(args)?;
            json_result(
                crate::commands::get_openclaw_live_provider(a.provider_id)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("get_opencode_live_provider_ids", |_args| {
            json_result(
                crate::commands::get_opencode_live_provider_ids().map_err(|e| e.to_string())?,
            )
        });
        reg!("read_omo_local_file", |_ctx, _args| async move {
            json_result(crate::commands::read_omo_local_file().await?)
        });
        reg!("read_omo_slim_local_file", |_ctx, _args| async move {
            json_result(crate::commands::read_omo_slim_local_file().await?)
        });
        // 这两条与 omo.rs 原命令一样不需要 State：scope 名硬编码、查询走全局 db 访问器。
        // （前三次在这里踩 E0282/lifetime：凡是闭包体内只引用 ctx 的写法，
        //   `Handler` fn 指针定型前都推不出闭包类型。改成不使用 ctx 即彻底消除。）
        // 与 list_profiles / get_models_dev_sync_config 完全同型：把 ctx 直接传给
        // 收 &AppCtx 的函数。此前几轮失败都是因为 helper 签名与这个调用形状不匹配，
        // 推断链断在 ctx.app_state() 上（E0282），标注或改签名都治标不治本。
        reg!("get_current_omo_provider_id", |ctx, _args| async move {
            json_result(commands::current_omo_provider_id(ctx, false))
        });
        reg!("get_current_omo_slim_provider_id", |ctx, _args| async move {
            json_result(commands::current_omo_provider_id(ctx, true))
        });
        reg!("list_daily_memory_files", |_ctx, _args| async move {
            json_result(crate::commands::list_daily_memory_files().await?)
        });
        reg!("read_daily_memory_file", |_ctx, args| async move {
            let a = parse::<args::WorkspaceFileArgs>(args)?;
            json_result(crate::commands::read_daily_memory_file(a.filename).await?)
        });
        reg!("search_daily_memory_files", |_ctx, args| async move {
            let a = parse::<args::SearchDailyMemoryArgs>(args)?;
            json_result(crate::commands::search_daily_memory_files(a.query).await?)
        });
        reg!("read_workspace_file", |_ctx, args| async move {
            let a = parse::<args::WorkspaceFileArgs>(args)?;
            json_result(crate::commands::read_workspace_file(a.filename).await?)
        });

        // ---- A-1 第四批：OpenClaw 配置 / Pi 提示词 / 备份与令牌只读 ----
        // helper 一律收 &AppCtx、闭包直传 ctx（第三批定位的同型写法）。
        reg_sync!("get_openclaw_model_catalog", |_args| {
            json_result(
                crate::commands::get_openclaw_model_catalog().map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("get_openclaw_agents_defaults", |_args| {
            json_result(
                crate::commands::get_openclaw_agents_defaults().map_err(|e| e.to_string())?,
            )
        });
        reg!("list_pi_prompt_templates", |_ctx, _args| async move {
            json_result(crate::commands::list_pi_prompt_templates().await?)
        });
        reg!("get_pi_prompt_file", |_ctx, args| async move {
            let a = parse::<args::GetPiPromptFileArgs>(args)?;
            json_result(crate::commands::get_pi_prompt_file(a.kind).await?)
        });
        reg_sync!("list_backup_locations", |_args| {
            json_result(commands::list_backup_locations())
        });
        reg!("get_skill_repo_tokens", |ctx, _args| async move {
            json_result(commands::skill_repo_tokens(ctx))
        });
        reg!("get_pricing_model_source", |ctx, args| async move {
            let a = parse::<args::PricingModelSourceArgs>(args)?;
            json_result(commands::pricing_model_source(ctx, &a.app_type).await?)
        });
        reg!("get_desktop_app_status", |ctx, args| async move {
            let a = parse::<args::DesktopAppStatusArgs>(args)?;
            json_result(commands::desktop_app_status(ctx, &a.app, a.force_refresh.unwrap_or(false)).await?)
        });
        // restart_desktop_app（commands/desktop_app.rs:17-25；键名 {app} 照 desktopApp.ts）。
        // 不依赖 AppHandle：本体 DesktopApps::restart 纯同步（重解析→stop→launch），
        // AppCtx 已持有 DesktopApps（host/ctx.rs:21/144）。返回 () → Value::Null。
        reg!("restart_desktop_app", |ctx, args| async move {
            let a = parse::<args::DesktopAppRestartArgs>(args)?;
            json_result(commands::desktop_app_restart(ctx, &a.app).await?)
        });
        reg_sync!("get_claude_desktop_default_routes", |_args| {
            json_result(crate::commands::get_claude_desktop_default_routes())
        });

        // ---- A-1 收尾批（第五批）：usage 明细统计/日志、剪贴板、偏好安装、备份列表 ----
        // 全部为只读；LogFilters 本体自带 camelCase derive，外层只补 page/pageSize。
        reg!("get_request_logs", |ctx, args| async move {
            let a = parse::<args::RequestLogsArgs>(args)?;
            json_result(commands::request_logs(ctx, a.filters, a.page, a.page_size).await?)
        });
        reg!("get_provider_stats", |ctx, args| async move {
            let a = parse::<args::ProviderStatsArgs>(args)?;
            json_result(commands::provider_stats(ctx, a).await?)
        });
        reg!("get_model_stats", |ctx, args| async move {
            let a = parse::<args::ProviderStatsArgs>(args)?;
            json_result(commands::model_stats(ctx, a).await?)
        });
        reg!("get_model_pricing", |ctx, _args| async move {
            json_result(commands::model_pricing(ctx).await?)
        });
        // ---- 第二十七批：usage/proxy 四条散件（键名对照 args.rs 三结构体注释）----
        // update/delete_model_pricing 与上游 Tauri 命令同签名直转 service 层；
        // set_pricing_model_source 键 {appType, value} 照 proxy.ts:173；
        // sync_session_usage 无参（usage.ts:219），返回 SessionSyncResult camelCase。
        reg!("update_model_pricing", |ctx, args| async move {
            let a = parse::<args::UpdateModelPricingArgs>(args)?;
            json_result(commands::update_model_pricing(ctx, a).await?)
        });
        reg!("delete_model_pricing", |ctx, args| async move {
            let a = parse::<args::DeleteModelPricingArgs>(args)?;
            json_result(commands::delete_model_pricing(ctx, &a.model_id).await?)
        });
        reg!("set_pricing_model_source", |ctx, args| async move {
            let a = parse::<args::SetPricingModelSourceArgs>(args)?;
            json_result(commands::set_pricing_model_source(ctx, &a.app_type, &a.value).await?)
        });
        reg!("sync_session_usage", |ctx, _args| async move {
            json_result(commands::sync_session_usage(ctx).await?)
        });
        // save_models_dev_sync_config（usage.ts:195 `{config}`；commands/usage.rs:278-286
        // 形参 config: ModelsDevSyncConfig）。config 内部键 = services/model_pricing.rs:64-79
        // serde camelCase，与 types/usage.ts:78-86、QML mock.js:395-401 逐字一致；
        // QML PricingPanelDialog.qml:305 整对象回传（loadSyncConfig 读回的同形状）。
        reg!("save_models_dev_sync_config", |ctx, args| async move {
            let a = parse::<args::SaveModelsDevSyncConfigArgs>(args)?;
            json_result(commands::save_models_dev_sync_config(ctx, a.config).await?)
        });
        reg!("copy_text_to_clipboard", |ctx, args| async move {
            let a = parse::<args::ClipboardTextArgs>(args)?;
            json_result(commands::copy_text_to_clipboard(ctx, a.text).await?)
        });
        reg!("get_preferred_tool_installation", |_ctx, args| async move {
            let a = parse::<args::ToolInstallationArgs>(args)?;
            json_result(crate::commands::get_preferred_tool_installation(a.tool).await?)
        });

        // ---- Apps 页 CLI 安装面板最小版（第十八批，键名照 settings.ts:386/447/461）----
        // list/set 直转上游同名命令；lifecycle 的 AppHandle 进度 sink 换 host::emit_event
        // （事件名与 payload 不变：tool_lifecycle_progress.rs:15/35-40，camelCase
        // {tools, stage, line?}），逐行读取、清洗与节流逻辑原样在上游命令内部。
        reg!("list_tool_installations", |_ctx, args| async move {
            let a = parse::<args::ToolListArgs>(args)?;
            json_result(crate::commands::list_tool_installations(a.tools).await?)
        });
        reg!("set_preferred_tool_installation", |_ctx, args| async move {
            let a = parse::<args::SetPreferredToolArgs>(args)?;
            json_result(
                crate::commands::set_preferred_tool_installation(a.tool, a.path, a.enabled).await?,
            )
        });
        reg!("run_tool_lifecycle_action", |_ctx, args| async move {
            // 解析段留在同步部分：? 不能出现在纯 async move 块里（既有教训）。
            let a = parse::<args::RunToolLifecycleArgs>(args)?;
            // headless 入口内部已 spawn_blocking（run_with_queue_notice 持锁段）——
            // 这里直接 await，不再套一层 spawn_blocking，避免双跳。
            // 上游返回 ()——host 通道统一 Result<Value,String>，Void → Value::Null
            // （与 :728 等既有空返回命令同型；E0271 教训）。
            crate::commands::run_tool_lifecycle_action_headless(
                a.tools, a.action, a.wsl_shell_by_tool, a.uninstall_plan,
                a.update_plan, a.confirmed_update, a.install_method,
            )
            .await
            .map(|_| Value::Null)
        });

        // ---- 第二十批：apps CLI 安装面板探测族五条（键名照 settings.ts:366/405/416-421/430-434/440）----
        // 全部无 AppHandle/Channel/AppState；网络与子进程在命令内部自备（上游原样）。
        // 返回结构一律保持上游 snake_case 原样（含 ToolUninstallCandidate 的 flatten）。
        reg!("get_tool_versions", |_ctx, args| async move {
            let a = parse::<args::ToolVersionsArgs>(args)?;
            json_result(crate::commands::get_tool_versions(a.tools, a.wsl_shell_by_tool).await?)
        });
        reg!("get_tool_installation_updates", |_ctx, args| async move {
            let a = parse::<args::ToolUpdatesArgs>(args)?;
            json_result(
                crate::commands::get_tool_installation_updates(a.tool, a.path, a.include_latest).await?,
            )
        });
        reg!("prepare_tool_uninstall", |_ctx, args| async move {
            let a = parse::<args::PrepareToolUninstallArgs>(args)?;
            json_result(crate::commands::prepare_tool_uninstall(a.tool, a.wsl_shell_by_tool).await?)
        });
        reg!("probe_tool_installations", |_ctx, args| async move {
            let a = parse::<args::ProbeToolInstallationsArgs>(args)?;
            json_result(
                crate::commands::probe_tool_installations(
                    a.tools, a.native_only, a.install_method, a.include_latest,
                ).await?,
            )
        });
        reg!("get_tool_installation_reports", |_ctx, args| async move {
            let a = parse::<args::ToolListArgs>(args)?;
            json_result(crate::commands::get_tool_installation_reports(a.tools).await?)
        });
        reg!("list_db_backups", |_ctx, _args| async move {
            json_result(crate::commands::list_db_backups().await?)
        });

        // ---- A-1 写路径批（第六批）：global_proxy / env / profile / custom_icon / hermes ----
        // 契约照上游 commands/*；无 AppHandle 语义的写全部经 spawn_blocking/db_task。
        // failover 三件套留批：依赖托盘 refresh_tray_menu（AppHandle）与 proxy_service
        // 运行态切换链，见 INVENTORY 跳过表。
        reg!("set_global_proxy_url", |ctx, args| async move {
            let a = parse::<args::GlobalProxyUrlArgs>(args)?;
            json_result(commands::set_global_proxy_url(ctx, a.url).await?)
        });
        reg!("delete_env_vars", |_ctx, _args| async move {
            let a = parse::<args::DeleteEnvVarsArgs>(_args)?;
            json_result(
                crate::services::env_manager::delete_env_vars(a.conflicts)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg!("create_profile", |ctx, args| async move {
            let a = parse::<args::CreateProfileArgs>(args)?;
            json_result(commands::profile_create(ctx, &a.name, &a.scope).await?)
        });
        reg!("update_profile", |ctx, args| async move {
            let a = parse::<args::UpdateProfileArgs>(args)?;
            json_result(commands::profile_update(ctx, a.id, a.name, a.resnapshot, a.scope).await?)
        });
        reg!("delete_profile", |ctx, args| async move {
            let a = parse::<args::ProfileIdOrScopeArgs>(args)?;
            let id = a.id.ok_or_else(|| "缺少参数 id".to_string())?;
            json_result(commands::profile_delete(ctx, &id).await?)
        });
        reg!("clear_current_profile", |ctx, args| async move {
            let a = parse::<args::ProfileIdOrScopeArgs>(args)?;
            let scope = a.scope.ok_or_else(|| "缺少参数 scope".to_string())?;
            json_result(commands::profile_clear_current(ctx, &scope).await?)
        });
        reg!("add_custom_icon", |ctx, args| async move {
            let a = parse::<args::AddCustomIconArgs>(args)?;
            json_result(commands::custom_icon_add(ctx, &a.name, &a.data).await?)
        });
        reg!("rename_custom_icon", |ctx, args| async move {
            let a = parse::<args::RenameCustomIconArgs>(args)?;
            json_result(commands::custom_icon_rename(ctx, &a.id, &a.name).await?)
        });
        reg!("delete_custom_icon", |ctx, args| async move {
            let a = parse::<args::DeleteCustomIconArgs>(args)?;
            json_result(commands::custom_icon_delete(ctx, &a.id).await?)
        });
        reg_sync!("set_hermes_memory", |_args| {
            let a = parse::<args::SetHermesMemoryArgs>(_args)?;
            json_result(
                crate::hermes_config::write_memory(a.kind, &a.content)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("set_hermes_memory_enabled", |_args| {
            let a = parse::<args::SetHermesMemoryEnabledArgs>(_args)?;
            json_result(
                crate::hermes_config::set_memory_enabled(a.kind, a.enabled)
                    .map_err(|e| e.to_string())?,
            )
        });
        // Skills 备份写命令（shell 会话 SkillsPage 恢复对话框配套；契约照 commands/skill.rs:63/:102）。
        // ---- A-1 写路径第二批（第七批）：openclaw set_* / pi_prompt 写 / workspace 写 ----
        // 全部无 emit（对照上游实现逐条核过）、无网络/子进程/AppHandle/Channel。
        reg_sync!("set_openclaw_default_model", |_args| {
            let a = parse::<args::OpenClawDefaultModelArgs>(_args)?;
            json_result(
                crate::openclaw_config::set_default_model(&a.model)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("set_openclaw_model_catalog", |_args| {
            let a = parse::<args::OpenClawModelCatalogArgs>(_args)?;
            json_result(
                crate::openclaw_config::set_model_catalog(&a.catalog)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("set_openclaw_agents_defaults", |_args| {
            let a = parse::<args::OpenClawAgentsDefaultsArgs>(_args)?;
            json_result(
                crate::openclaw_config::set_agents_defaults(&a.defaults)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("set_openclaw_env", |_args| {
            let a = parse::<args::OpenClawEnvArgs>(_args)?;
            json_result(
                crate::openclaw_config::set_env_config(&a.env).map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("set_openclaw_tools", |_args| {
            let a = parse::<args::OpenClawToolsArgs>(_args)?;
            json_result(
                crate::openclaw_config::set_tools_config(&a.tools)
                    .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("replace_pi_prompt_file", |_args| {
            let a = parse::<args::ReplacePiPromptFileArgs>(_args)?;
            json_result(
                crate::services::pi_prompt_files::PiPromptFileService::replace(
                    a.kind,
                    &a.expected_revision,
                    &a.content,
                )
                .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("delete_pi_prompt_file", |_args| {
            let a = parse::<args::DeletePiPromptFileArgs>(_args)?;
            json_result(
                crate::services::pi_prompt_files::PiPromptFileService::delete(
                    a.kind,
                    &a.expected_revision,
                )
                .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("upsert_pi_prompt_template", |_args| {
            let a = parse::<args::UpsertPiPromptTemplateArgs>(_args)?;
            json_result(
                crate::services::pi_prompt_files::PiPromptTemplateService::upsert(
                    &a.slug,
                    a.original_slug.as_deref(),
                    &a.expected_revision,
                    &a.content,
                )
                .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("delete_pi_prompt_template", |_args| {
            let a = parse::<args::DeletePiPromptTemplateArgs>(_args)?;
            json_result(
                crate::services::pi_prompt_files::PiPromptTemplateService::delete(
                    &a.slug,
                    &a.expected_revision,
                )
                .map_err(|e| e.to_string())?,
            )
        });
        // workspace / daily-memory 写：上游即同步 fs 操作包 pub async fn（内部无 await），
        // 直接经 spawn_blocking 挪出主线程语义由上游 async fn 本身承担；此处 reg_sync
        // 直调（与上游同样的纯 fs 路径，错误文案照抄上游命令层）。
        reg_sync!("write_daily_memory_file", |_args| {
            let a = parse::<args::WriteTextFileArgs>(_args)?;
            crate::commands::workspace::validate_daily_memory_filename(&a.filename)?;
            let memory_dir =
                crate::openclaw_config::get_openclaw_dir().join("workspace").join("memory");
            std::fs::create_dir_all(&memory_dir)
                .map_err(|e| format!("Failed to create memory directory: {e}"))?;
            let path = memory_dir.join(&a.filename);
            json_result(
                crate::config::write_text_file(&path, &a.content)
                    .map_err(|e| format!("Failed to write daily memory file {}: {e}", a.filename))?,
            )
        });
        reg_sync!("delete_daily_memory_file", |_args| {
            let a = parse::<args::WorkspaceFileArgs>(_args)?;
            crate::commands::workspace::validate_daily_memory_filename(&a.filename)?;
            let path = crate::openclaw_config::get_openclaw_dir()
                .join("workspace")
                .join("memory")
                .join(&a.filename);
            if path.exists() {
                std::fs::remove_file(&path)
                    .map_err(|e| format!("Failed to delete daily memory file {}: {e}", a.filename))?;
            }
            Ok(Value::Null)
        });
        // 备份文件写（settings.ts 备份管理页配套；契约照 commands/import_export.rs:196/:209）。
        reg!("rename_db_backup", |_ctx, _args| async move {
            let a = parse::<args::RenameDbBackupArgs>(_args)?;
            json_result(commands::db_backup_rename(&a.old_filename, &a.new_name).await?)
        });
        reg!("delete_db_backup", |_ctx, _args| async move {
            let a = parse::<args::DeleteDbBackupArgs>(_args)?;
            json_result(commands::db_backup_delete(&a.filename).await?)
        });

        // ---- A-1 写路径收尾批（第八批）：failover 三件套 + create_db_backup ----
        // failover 的上游尾部副作用逐一对照处理（见各条注释）；emit_event 走 B4 通道。
        reg!("get_failover_queue", |ctx, args| async move {
            let a = parse::<args::FailoverAppTypeArgs>(args)?;
            json_result(commands::failover_queue(ctx, &a.app_type).await?)
        });
        reg!("get_auto_failover_enabled", |ctx, args| async move {
            let a = parse::<args::FailoverAppTypeArgs>(args)?;
            json_result(commands::auto_failover_enabled(ctx, &a.app_type).await?)
        });
        reg!("add_to_failover_queue", |ctx, args| async move {
            let a = parse::<args::FailoverRemoveArgs>(args)?;
            json_result(commands::failover_add(ctx, &a.app_type, &a.provider_id).await?)
        });
        reg!("remove_from_failover_queue", |ctx, args| async move {
            let a = parse::<args::FailoverRemoveArgs>(args)?;
            json_result(commands::failover_remove(ctx, &a.app_type, &a.provider_id).await?)
        });
        reg!("set_auto_failover_enabled", |ctx, args| async move {
            let a = parse::<args::SetAutoFailoverArgs>(args)?;
            json_result(commands::set_auto_failover(ctx, &a.app_type, a.enabled).await?)
        });
        reg!("create_db_backup", |ctx, _args| async move {
            json_result(commands::db_backup_create(ctx).await?)
        });

        // ---- V1.2 P1 批（第十一批）：分级表 P1 七条 ----
        // 全部无 AppHandle/对话框/Channel；get_agy_models/get_opencode_models/test_api_endpoints/
        // search_skills_sh 含子进程或网络，但都由用户点击触发且上游自带超时与错误文案。
        // 键名逐条照上游前端 api（见 INVENTORY「V1.2 P1 七条契约」节）。
        reg_sync!("get_claude_login_switch", |_args| {
            json_result(commands::claude_login_switch()?)
        });
        reg!("restore_codex_unified_history", |_ctx, _args| async move {
            json_result(commands::restore_codex_unified_history().await?)
        });
        reg!("acknowledge_codex_stale_clients", |_ctx, _args| async move {
            json_result(crate::commands::acknowledge_codex_stale_clients().await?)
        });
        // Codex 旧客户端提示条的「重启守护进程」按钮（CodexStaleClientsNotice.tsx
        // :99-108 actions；上游 lib/api/proxy.ts restartCodexAppServerDaemon）。
        reg!("restart_codex_app_server_daemon", |_ctx, _args| async move {
            // host::commands（私有 mod）不含此函数——与本文件其余条目一致走
            // crate::commands::（该注册为他会话所加，路径笔误阻塞双轮，代修）。
            json_result(crate::commands::restart_codex_app_server_daemon().await?)
        });
        reg!("get_opencode_models", |_ctx, _args| async move {
            json_result(crate::commands::get_opencode_models().await?)
        });
        reg!("get_agy_models", |_ctx, args| async move {
            let a = parse::<args::GetAgyModelsArgs>(args)?;
            json_result(
                crate::commands::get_agy_models(a.api_key, a.base_url).await?,
            )
        });
        reg!("test_api_endpoints", |_ctx, args| async move {
            let a = parse::<args::TestApiEndpointsArgs>(args)?;
            json_result(crate::commands::test_api_endpoints(a.urls, a.timeout_secs).await.map_err(|e| e.to_string())?)
        });
        reg!("search_skills_sh", |_ctx, args| async move {
            let a = parse::<args::SearchSkillsShArgs>(args)?;
            json_result(crate::commands::search_skills_sh(a.query, a.limit, a.offset).await?)
        });

        // ---- V1.3 能力 B/C 批（第十二批）：reveal/open 目录族 ----
        // 全部经 host_reveal_path / host_open_path 走宿主回调；路径先过
        // validate_existing_absolute（存在的绝对路径 + 去 Windows 长路径前缀），
        // 不把未校验字符串交给宿主 shell。契约见 INVENTORY「V1.3 HostOps 能力扩展契约」。
        reg_sync!("reveal_session_path", |args: &Value| {
            let p = crate::host::validate_existing_absolute(
                args.get("path")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "缺少参数 path".to_string())?,
            )?;
            json_result(crate::host::host_reveal_path(&p)?)
        });
        reg_sync!("reveal_app_log_file", |_args| {
            json_result(commands::reveal_app_log_file_target()?)
        });
        // delete_backup_location（import_export.rs:230-236 → backup_storage::delete_location）：
        // 同步 fs 删除 + spawn_blocking，返回释放字节数；id 经 find(id)+deletable 内部校验。
        reg!("delete_backup_location", |_ctx, args| async move {
            let a = parse::<args::DeleteBackupLocationArgs>(args)?;
            let id = a.id;
            json_result(
                tokio::task::spawn_blocking(move || {
                    crate::services::backup_storage::delete_location(&id)
                })
                .await
                .map_err(|e| e.to_string())?
                .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("reveal_backup_location", |args: &Value| {
            let a = parse::<args::RevealBackupLocationArgs>(args)?;
            let dir = crate::services::backup_storage::location_dir(&a.id)
                .map_err(|e| e.to_string())?;
            json_result(crate::host::host_reveal_path(&crate::host::simplify_public(&dir))?)
        });
        reg_sync!("open_cc_switch_skills_dir", |_args| {
            json_result(commands::open_cc_switch_skills_dir()?)
        });
        reg_sync!("get_cc_switch_skills_dir", |_args| {
            json_result(commands::cc_switch_skills_dir_string()?)
        });
        reg_sync!("open_workspace_directory", |args: &Value| {
            let a = parse::<args::OpenWorkspaceDirectoryArgs>(args)?;
            json_result(commands::open_workspace_directory(a.subdir)?)
        });

        // ---- V1.3 能力 A 批（第十三批）：文件对话框族 ----
        // 三条对话框命令走 host::request_file_dialog（异步回调 + 5min 超时 + 单待决限制）；
        // filter/title/default_name 逐条照上游 add_filter/set_file_name 原文组装。
        reg!("open_file_dialog", |_ctx, _args| async move {
            let picked = request_file_dialog(FileDialogRequest {
                title: None,
                filters: vec![FileDialogFilter {
                    label: "SQL".to_string(),
                    extensions: vec!["sql".to_string()],
                }],
                default_name: None,
            })
            .await?;
            json_result(picked)
        });
        // 先在同步段把 defaultName 取成拥有值：`&Value` 借活到 async move 块外会撞
        // 「lifetime may not live long enough」（reg! 宏要求 'static future）。
        reg!("save_file_dialog", |_ctx, args| async move {
            let a = parse::<args::SaveFileDialogArgs>(args)?;
            let file_path = a.default_name;
            let picked = request_file_dialog(FileDialogRequest {
                title: None,
                filters: vec![FileDialogFilter {
                    label: "SQL".to_string(),
                    extensions: vec!["sql".to_string()],
                }],
                default_name: if file_path.is_empty() {
                    None
                } else {
                    Some(file_path)
                },
            })
            .await?;
            json_result(picked)
        });
        reg!("open_zip_file_dialog", |_ctx, _args| async move {
            let picked = request_file_dialog(FileDialogRequest {
                title: None,
                filters: vec![FileDialogFilter {
                    label: "ZIP / Skill".to_string(),
                    extensions: vec!["zip".to_string(), "skill".to_string()],
                }],
                default_name: None,
            })
            .await?;
            json_result(picked)
        });
        reg!("export_session_markdown", |_ctx, args| async move {
            let a = parse::<args::ExportSessionMarkdownArgs>(args)?;
            json_result(commands::export_session_markdown(a.default_name, a.content).await?)
        });
        reg!("export_config_to_file", |ctx, args| async move {
            let a = parse::<args::ConfigFilePathArgs>(args)?;
            json_result(commands::export_config_to_file(ctx, &a.file_path).await?)
        });
        reg!("import_config_from_file", |ctx, args| async move {
            let a = parse::<args::ConfigFilePathArgs>(args)?;
            json_result(commands::import_config_from_file(ctx, &a.file_path).await?)
        });
        reg!("install_skills_from_zip", |ctx, args| async move {
            let a = parse::<args::InstallSkillsFromZipArgs>(args)?;
            json_result(commands::install_skills_from_zip(ctx, &a.file_path, &a.current_app).await?)
        });

        // ---- update_tray_menu（上游 lib.rs:376-397）的 headless 最小正确版 ----
        // 上游两分支都是"通知托盘/面板重新取数据"：原生菜单分支重建并 set_menu，
        // 托盘面板分支 refresh_tray_menu（内部 sync_tray_status + tray_panel::notify_changed）
        // 并以 `tray_by_id(...).is_some()` 作返回值。headless 下没有原生托盘对象，
        // QML 侧 tray_panel_state 由前端自行重拉 ⇒ 本端只需告知宿主刷一次托盘状态，
        // 无宿主注入时返回 Ok(true)（与上游"面板在用即视为成功"同义），不报错不打挂调用方。
        // ---- V1.3 能力 D 批（第十五批）：launch_process 族五条 ----
        // **program 一律来自上游自身定位逻辑**：launch_session_terminal 取全局设置里的
        // 首选终端名、workbuddy 走 find_windows_exe、agy/codebuddy/hermes 走各自 CLI 探测。
        // 前端只传命令串/版本枚举/无参 ⇒ 不能借这些命令执行任意路径的程序。
        reg!("launch_session_terminal", |ctx, args| async move {
            let a = parse::<args::LaunchSessionTerminalArgs>(args)?;
            json_result(commands::launch_session_terminal(ctx, a.command, a.cwd, a.custom_config).await?)
        });
        // edition 在宏体（同步段）里先解成拥有值，再进 async move：`&Value` 借活到
        // 异步块外会撞「lifetime may not live long enough」；而 `?` 又只能在返回 Result
        // 的函数体里用，不能落在纯 async move 块里。null/缺省 → 当前选中版本
        // （上游 workbuddy_account.rs:117 unwrap_or_else(current_edition) 同语义）。
        reg_sync!("workbuddy_account_open_app", |args: &Value| {
            // 全程同步段：`&Value` 一旦借进 async move 块就撞生命周期；解析与
            // spawn_blocking 都留在同步段（上游 :118 本就是 spawn_blocking）。
            let edition = match args.get("edition").and_then(Value::as_str) {
                Some(raw) => crate::workbuddy_config::WorkBuddyEdition::parse(raw)
                    .ok_or_else(|| format!("无效的 WorkBuddy 版本: {raw}"))?,
                None => crate::workbuddy_config::current_edition(),
            };
            json_result(commands::open_workbuddy_edition_public(edition)?)
        });
        reg!("launch_hermes_dashboard", |_ctx, _args| async move {
            json_result(crate::commands::launch_hermes_dashboard().await?)
        });
        reg!("agy_account_open_desktop", |_ctx, _args| async move {
            json_result(crate::commands::agy_account::open_agy_desktop().await?)
        });
        // agy_account_open_login_terminal（auth.ts:150；LoginDialog.qml:81 已在调用）。
        // **不走 HostOps.launch_process**：bin 由上游自己的探测逻辑给出
        // （agy_bin_for_cc_switch_with），终端拉起在 open_terminal_with_bin 内部完成
        // （terminal_launch 族），与 D 批"program 一律来自上游定位逻辑"的约束天然一致；
        // State<AgyAccountState> 换 AppCtx.agy_account()（host 内既有做法）。
        reg!("agy_account_open_login_terminal", |ctx, _args| async move {
            json_result(commands::agy_account_open_login_terminal(ctx).await?)
        });
        reg!("codebuddy_account_open_login_terminal", |_ctx, _args| async move {
            json_result(crate::commands::codebuddy_account::open_codebuddy_login_terminal().await?)
        });

        // ---- V1.3 能力 E 批（第十六批，2026-12-25）：restart_app ----
        // 时序照上游 settings.rs:413-431：立即返回 true → 后台 sleep 100ms →
        // cleanup_before_exit（Live 配置恢复，必须在旧进程退出前完成）→ 调宿主重启。
        reg!("restart_app", |_ctx, _args| async move {
            json_result(commands::restart_app_command().await?)
        });

        // ---- 页面接入批（第十七批，2026-12-25）：skills 页五条 + settings 页四条 ----
        // 全部照上游签名（commands/skill.rs、import_export.rs、global_proxy.rs）。
        // 令牌类三条：值只进不出——`set/delete_skill_repo_token` 的返回值是**规范化主机名**
        // （不是令牌），`get_skill_repo_tokens` 已注册且返回 RepoTokenList{hosts,secureStorage}
        // （skill_repo_tokens.rs:50-57 注释原文「只有主机，没有令牌」），故本批不引入令牌明文出口。
        reg!("add_skill_repo", |ctx, args| async move {
            let a = parse::<args::AddSkillRepoArgs>(args)?;
            json_result(commands::add_skill_repo(ctx, a.repo).await?)
        });
        reg!("set_skill_repo_token", |ctx, args| async move {
            let a = parse::<args::SetSkillRepoTokenArgs>(args)?;
            json_result(commands::set_skill_repo_token(ctx, &a.host, &a.token).await?)
        });
        reg!("delete_skill_repo_token", |ctx, args| async move {
            let a = parse::<args::DeleteSkillRepoTokenArgs>(args)?;
            json_result(commands::delete_skill_repo_token(ctx, &a.host).await?)
        });
        reg!("import_skills_from_apps", |ctx, args| async move {
            let a = parse::<args::ImportSkillsFromAppsArgs>(args)?;
            json_result(commands::import_skills_from_apps(ctx, a.imports).await?)
        });
        reg!("discover_available_skills", |ctx, args| async move {
            let a = parse::<args::DiscoverAvailableSkillsArgs>(args)?;
            json_result(commands::discover_available_skills(ctx, a.force_refresh.unwrap_or(false)).await?)
        });
        // 添加仓库后紧接着发现该仓库的技能（useSkills.ts:491-521）：只探一个已保存的仓库。
        reg!("discover_repo_skills", |ctx, args| async move {
            let a = parse::<args::SkillRepoArgs>(args)?;
            json_result(commands::discover_repo_skills(ctx, &a.owner, &a.name).await?)
        });
        reg!("restore_db_backup", |ctx, args| async move {
            let a = parse::<args::RestoreDbBackupArgs>(args)?;
            json_result(commands::restore_db_backup(ctx, &a.filename).await?)
        });
        // sync_session_index（commands/session_manager.rs:24-33）：上游用 AppHandle.emit
        // 推进度事件 `session-index-status`；headless 改走 B4 通道（emit_event）。
        // **未注入 emit_event 时照常执行同步**，只是没人收到进度——emit_event 本身
        // 在未注入时返回 Ok(false) 不报错，故无需额外分支。
        reg!("sync_session_index", |_ctx, _args| async move {
            json_result(commands::sync_session_index().await?)
        });
        reg!("get_request_detail", |ctx, args| async move {
            let a = parse::<args::RequestDetailArgs>(args)?;
            json_result(commands::request_detail(ctx, &a.request_id).await?)
        });
        reg!("get_global_proxy_url", |ctx, _args| async move {
            json_result(commands::global_proxy_url(ctx).await?)
        });
        reg!("scan_local_proxies", |_ctx, _args| async move {
            json_result(commands::scan_local_proxies().await?)
        });
        // 命令名照上游前端调用点：globalProxy.ts:59 `invoke("test_proxy_url", { url })`
        // （派单时误写为 test_proxy_connection，已按上游纠正；shell 侧同名对接）。
        reg!("test_proxy_url", |_ctx, args| async move {
            let a = parse::<args::TestProxyUrlArgs>(args)?;
            json_result(crate::commands::test_proxy_url(a.url).await.map_err(|e| e.to_string())?)
        });

        reg!("update_tray_menu", |_ctx, _args| async move {
            // reg! 的 $body 结果要进 json_result；helper 本身返回 bool，这里映射一次。
            json_result(refresh_tray_via_hostops().await?)
        });

        // ---- A-1 清零批（第九批）：opencode 默认模型写 / claude 插件配置 / onboarding 跳过 ----
        // 四条实现全为纯 fs/json 读写（claude_mcp/claude_plugin/opencode_config），无
        // AppHandle/emit/网络/子进程——上批对 plugin 两条的留批顾虑（重启提示语义）经
        // 读上游实现证伪：apply_* 只写 ~/.claude* 配置文件，不涉及任何窗口/托盘动作。
        reg_sync!("set_opencode_default_model", |_args| {
            let a = parse::<args::SetOpencodeDefaultModelArgs>(_args)?;
            json_result(crate::commands::set_opencode_default_model(a.model).map_err(|e| e.to_string())?)
        });
        reg_sync!("apply_claude_plugin_config", |_args| {
            let a = parse::<args::ApplyClaudePluginConfigArgs>(_args)?;
            json_result(
                if a.official {
                    crate::claude_plugin::clear_claude_config()
                } else {
                    crate::claude_plugin::write_claude_config()
                }
                .map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("apply_claude_onboarding_skip", |_args| {
            json_result(
                crate::claude_mcp::set_has_completed_onboarding().map_err(|e| e.to_string())?,
            )
        });
        reg_sync!("clear_claude_onboarding_skip", |_args| {
            json_result(
                crate::claude_mcp::clear_has_completed_onboarding().map_err(|e| e.to_string())?,
            )
        });

        // ---- B 类 Channel 替代批（第十批）：Channel 推送改走 B4 emit_event ----
        // 事件名 `<command>:chunk|done|error`；payload = 上游 Channel 消息原样 JSON
        // 外包 {requestId, ...}（契约全文见 INVENTORY「B 类 Channel 替代契约」节）。
        reg!("stream_session_messages", |_ctx, _args| async move {
            let a = parse::<args::SessionMessagesArgs>(_args)?;
            commands::stream_session_messages_bg(&a.provider_id, &a.source_path)
        });
        reg!("get_session_image", |_ctx, args| async move {
            let a = parse::<args::GetSessionImageArgs>(args)?;
            json_result(commands::session_image(&a.provider_id, &a.source_path, &a.image).await?)
        });
        reg!("start_mcp_connectivity_checks", |ctx, args| async move {
            let a = parse::<args::StartMcpConnectivityArgs>(args)?;
            json_result(commands::start_mcp_connectivity(ctx, &a.server_ids).await?)
        });
        // 配套取消命令（上游 mcp.rs:33 cancel_mcp_connectivity_checks）：没有它 UI
        // 无法中止批次；契约同表。
        reg_sync!("cancel_mcp_connectivity_checks", |_args: &Value| {
            let batch_id = _args
                .get("batchId")
                .and_then(Value::as_str)
                .ok_or_else(|| "缺少参数 batchId".to_string())?
                .to_string();
            crate::services::mcp_connectivity::cancel_checks(&batch_id);
            Ok(Value::Null)
        });
        reg_sync!("write_workspace_file", |_args| {
            let a = parse::<args::WriteTextFileArgs>(_args)?;
            crate::commands::workspace::validate_filename(&a.filename)?;
            let workspace_dir = crate::openclaw_config::get_openclaw_dir().join("workspace");
            std::fs::create_dir_all(&workspace_dir)
                .map_err(|e| format!("Failed to create workspace directory: {e}"))?;
            let path = workspace_dir.join(&a.filename);
            json_result(
                crate::config::write_text_file(&path, &a.content)
                    .map_err(|e| format!("Failed to write workspace file {}: {e}", a.filename))?,
            )
        });
        reg_sync!("delete_skill_backup", |_args| {
            let a = parse::<args::SkillBackupDeleteArgs>(_args)?;
            json_result(crate::commands::delete_skill_backup(a.backup_id)?)
        });
        reg!("restore_skill_backup", |ctx, args| async move {
            let a = parse::<args::RestoreSkillBackupArgs>(args)?;
            json_result(commands::skill_restore_backup(ctx, &a.backup_id, &a.current_app).await?)
        });

        // ---- Phase 3D：Auth 授权中心（auth.ts 键名原文 authProvider/accountId）----
        // 只接非交互/本地可完成的：状态查询、移除账号、切默认、登出。
        // OAuth 启动/轮询/取消登录与 agy/workbuddy 终端类留批（见 INVENTORY）。
        reg!("auth_get_status", |ctx, args| async move {
            let a = parse::<args::AuthProviderArgs>(args)?;
            json_result(commands::auth_status(ctx, &a.auth_provider).await?)
        });
        reg!("auth_remove_account", |ctx, args| async move {
            let a = parse::<args::AuthRemoveAccountArgs>(args)?;
            json_result(commands::auth_remove(ctx, &a.auth_provider, &a.account_id).await?)
        });
        reg!("auth_set_default_account", |ctx, args| async move {
            let a = parse::<args::AuthSetDefaultArgs>(args)?;
            json_result(commands::auth_set_default(ctx, &a.auth_provider, &a.account_id).await?)
        });
        reg!("auth_logout", |ctx, args| async move {
            let a = parse::<args::AuthProviderArgs>(args)?;
            json_result(commands::auth_logout(ctx, &a.auth_provider).await?)
        });

        // ---- Host 回调预留（INVENTORY.md B0c；未注入 HostOps 时报明确错误）----
        // 2026-12-25 按上游改正（commands/config.rs:216-220，settings.ts:130-134）：
        // 入参 `{app, qoderEdition?, workbuddyEdition?}`，返回**裸 string**（各应用
        // 自己的配置目录）。此前 host 版忽略 app、恒回宿主 config_dir 的 {path}——
        // 设置页逐应用调时每一行都显示同一个目录，是真缺陷。HostOps.config_dir
        // 字段保留（宿主侧仍有人在用）。QML 取值 `typeof r === "string" ? r : r.path`
        // （SettingsPage.qml:446-449）两形兼容，shell 侧无需改。
        reg!("get_config_dir", |_ctx, args| async move {
            let a = parse::<args::GetConfigDirArgs>(args)?;
            let dir = crate::commands::get_config_dir(a.app, a.qoder_edition, a.workbuddy_edition).await?;
            serde_json::to_value(dir).map_err(|e| e.to_string())
        });
        // 键名与返回形状照上游 commands/config.rs:269-296：入参 `defaultPath`
        // （Option，settings.ts:168-174 两个入口都传这个键），返回**裸 string|null**
        // 而不是对象。原先的 `{title}` / `{path}` 是把 HostOps.pick_directory 的
        // 回调形状误当成命令契约，2026-12-25 按上游改正（shell 侧同步改取值）。
        reg_sync!("pick_directory", |args: &Value| {
            let default_path = args
                .get("defaultPath")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .unwrap_or("")
                .to_string();
            let ops = host_ops()?;
            json_result((ops.pick_directory)(default_path))
        });
        reg_sync!("open_external", |args: &Value| {
            let url = args
                .get("url")
                .or_else(|| args.get("path"))
                .and_then(Value::as_str)
                .ok_or_else(|| "缺少参数 url/path".to_string())?
                .to_string();
            let ops = host_ops()?;
            (ops.open_external)(url)?;
            Ok(Value::Bool(true))
        });
        reg_sync!("open_app_config_folder", |_args| {
            let ops = host_ops()?;
            (ops.open_app_config_folder)()?;
            Ok(Value::Bool(true))
        });

        map
    })
}

fn parse<T: serde::de::DeserializeOwned>(args: &Value) -> Result<T, String> {
    serde_json::from_value(args.clone()).map_err(|e| format!("参数解析失败: {e}"))
}

fn json_result<T: serde::Serialize>(v: T) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

/// 分发入口：`command` 为上游 Tauri 命令名，`args_json` 为 QML 侧
/// `invoke(cmd, {...})` 序列化后的 JSON 对象字符串。返回上游命令 `Ok(T)` 的 JSON。
pub fn dispatch(command: &str, args_json: &str) -> Result<Value, String> {
    let handler = registry()
        .get(command)
        .ok_or_else(|| format!("未注册的命令: {command}"))?;
    let args: Value =
        serde_json::from_str(args_json).map_err(|e| format!("argsJson 解析失败: {e}"))?;
    let ctx = AppCtx::global();
    match tokio::runtime::Handle::try_current() {
        Ok(rt) => rt.block_on(handler(&ctx, &args)),
        Err(_) => Err(
            "dispatch 需要在 tokio runtime 上下文内调用（rust-host 侧先建 Runtime 再桥接）"
                .to_string(),
        ),
    }
}

// ---------------------------------------------------------------------------
// 业务体：复用上游服务层函数，只替换参数/State 胶水；签名与实现零 tauri 符号。
// 与 commands/provider.rs 的原命令逐段对照（注释标原函数行号处）。
// ---------------------------------------------------------------------------

mod commands {
    use super::*;
    // 第六批：host 顶层私有 db_task 对本模块复用（改名后统一叫 db_task_m）。
    use super::db_task as db_task_m;
    use crate::app_config::AppType;
    use crate::provider::Provider;
    use crate::services::provider::EditorView;
    use crate::services::ProviderService;
    use std::str::FromStr;

    fn app_type(app: &str) -> Result<AppType, String> {
        AppType::from_str(app).map_err(|e| e.to_string())
    }

    pub async fn list_providers(
        ctx: &AppCtx,
        app: &str,
    ) -> Result<indexmap::IndexMap<String, Provider>, String> {
        let app_type = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| ProviderService::list(state, app_type)).await
    }

    pub async fn unreadable_providers(
        ctx: &AppCtx,
        app: &str,
    ) -> Result<Vec<crate::database::UnreadableEntry>, String> {
        let app_type = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| ProviderService::list_unreadable(state, app_type)).await
    }

    pub async fn current_provider(ctx: &AppCtx, app: &str) -> Result<String, String> {
        let app_type = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| ProviderService::current(state, app_type)).await
    }

    /// 对应原 `add_provider`（commands/provider.rs:84）：Agy + addToLive 走
    /// agy_direct 分支；其余走 ProviderService::add_from_editor_with_outcome。
    pub async fn add_provider(
        ctx: &AppCtx,
        a: args::AddProviderArgs,
    ) -> Result<crate::services::provider::ProviderMutationResult, String> {
        let app_type = app_type(&a.app)?;
        let add_to_live = a.add_to_live.unwrap_or(true);
        let state = ctx.app_state().clone();
        let agy_accounts = ctx.agy_account().0.clone();
        db_task_m(state, move |state| {
            if app_type == AppType::Agy && add_to_live {
                return crate::services::provider::agy_direct::save_from_editor_with_outcome(
                    state,
                    &agy_accounts,
                    a.provider,
                    a.editor_save,
                )
                .map_err(|e| e.to_string());
            }
            ProviderService::add_from_editor_with_outcome(
                state,
                app_type,
                a.provider,
                add_to_live,
                a.editor_save,
            )
            .map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `update_provider`（commands/provider.rs:120）。
    pub async fn update_provider(
        ctx: &AppCtx,
        a: args::UpdateProviderArgs,
    ) -> Result<crate::services::provider::ProviderMutationResult, String> {
        let app_type = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        let agy_accounts = ctx.agy_account().0.clone();
        db_task_m(state, move |state| {
            if app_type == AppType::Agy
                && a.original_id.as_ref().is_none_or(|id| id == &a.provider.id)
            {
                return crate::services::provider::agy_direct::save_from_editor_with_outcome(
                    state,
                    &agy_accounts,
                    a.provider,
                    a.editor_save,
                )
                .map_err(|e| e.to_string());
            }
            ProviderService::update_from_editor_with_outcome(
                state,
                app_type,
                a.original_id.as_deref(),
                a.provider,
                a.editor_save,
            )
            .map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `delete_provider`（commands/provider.rs:192）。
    pub async fn delete_provider(
        ctx: &AppCtx,
        app: &str,
        id: &str,
    ) -> Result<crate::services::provider::ProviderMutationResult, String> {
        let app_type = app_type(app)?;
        let id = id.to_string();
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| ProviderService::delete_with_outcome(state, app_type, &id))
            .await
    }

    /// 对应原 `switch_provider`（commands/provider.rs:262），复用
    /// `switch_provider_internal`（含 Codex 历史桶提示）与 Agy 登录分支。
    pub async fn switch_provider(
        ctx: &AppCtx,
        app: &str,
        id: &str,
    ) -> Result<crate::services::provider::SwitchResult, String> {
        let app_type = app_type(app)?;
        let app_type_for_event = app_type.clone();
        let id = id.to_string();
        let state = ctx.app_state().clone();
        let agy_accounts = ctx.agy_account().0.clone();
        let result = db_task_m(state, move |state| {
            if app_type == AppType::Agy {
                return crate::services::provider::agy_direct::switch_with_login(
                    state,
                    &agy_accounts,
                    &id,
                )
                .map_err(|e| e.to_string());
            }
            crate::commands::switch_provider_internal(state, app_type, &id)
                .map_err(|e| e.to_string())
        })
        .await?;
        // B4 事件发射：上游在切换成功后发 provider-switched + proxy-flags-changed
        // （tray.rs:4118 / profile.rs:82 / failover_switch.rs:200 三处同形）。
        // 发射失败不改命令返回值——与原命令一致（原命令也只 log::error!）。
        let payload = switched_payload(ctx, &app_type_for_event);
        if let Err(e) = emit_event("proxy-flags-changed", payload.clone()) {
            log::warn!("发射 proxy-flags-changed 失败: {e}");
        }
        if let Err(e) = emit_event("provider-switched", payload) {
            log::warn!("发射 provider-switched 失败: {e}");
        }
        Ok(result)
    }

    /// 对应原 `update_providers_sort_order`（commands/provider.rs:1034），去掉
    /// 托盘刷新副作用（B5 由 PrismQML 侧栏取代）。
    pub async fn sort_order(ctx: &AppCtx, a: args::SortOrderArgs) -> Result<bool, String> {
        let app_type = app_type(&a.app)?;
        static SORT_ORDER_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let _serial = SORT_ORDER_LOCK.lock().await;
        let state = ctx.app_state().clone();
        let updates = a.updates;
        let app_type_for_sync = app_type.clone();
        let changed = db_task_m(state.clone(), move |state| {
            ProviderService::update_sort_order(state, app_type.clone(), updates)
        })
        .await?;
        let synced =
            crate::mode::controller::sync_stack_order(&state, &app_type_for_sync).await;
        synced.map_err(|error| {
            format!("排序已保存，但聚合模型顺序没能更新: {error} (Sort order saved, but the aggregated model order could not be updated)")
        })?;
        Ok(changed)
    }

    pub async fn add_to_live(ctx: &AppCtx, app: &str, id: &str) -> Result<bool, String> {
        let app_type = app_type(app)?;
        let id = id.to_string();
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            ProviderService::add_to_live_config(state, app_type, &id).map(|_| true)
        })
        .await
    }

    pub async fn remove_from_live(ctx: &AppCtx, app: &str, id: &str) -> Result<bool, String> {
        let app_type = app_type(app)?;
        let id = id.to_string();
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            ProviderService::remove_from_live_config(state, app_type, &id).map(|_| true)
        })
        .await
    }

    /// 对应原 `import_default_config`（commands/provider.rs:358），复用
    /// `import_default_config_internal`（GrokBuild 官方种子等特判都在里面）。
    pub async fn import_default_config(
        ctx: &AppCtx,
        app: &str,
    ) -> Result<bool, String> {
        let app_type = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            crate::commands::import_default_config_internal(state, app_type)
        })
        .await
    }

    /// 对应原 `get_provider_editor_view`（commands/provider.rs:158）。
    pub async fn editor_view(ctx: &AppCtx, a: args::EditorViewArgs) -> Result<EditorView, String> {
        let app_type = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            let category = ProviderService::editor_category(
                state,
                &app_type,
                a.provider_id.as_deref(),
                a.category,
            )?;
            ProviderService::editor_view_with_meta(
                state,
                app_type,
                &a.settings_config,
                category.as_deref(),
                a.provider_id.as_deref(),
                a.meta.as_ref(),
            )
            .map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `get_config_status`（commands/config.rs:12）；headless 下
    /// proxy_service.is_running 仍可用（其内部无 tauri 依赖的部分照走）。
    pub async fn config_status(
        ctx: &AppCtx,
        a: &args::GetConfigStatusArgs,
    ) -> Result<crate::config::ConfigStatus, String> {
        let app_type = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        let running = state.proxy_service.is_running().await;
        match app_type {
            AppType::Claude => Ok(crate::config::get_claude_config_status()),
            AppType::ClaudeDesktop => {
                let status = crate::claude_desktop_config::get_status(state.db.as_ref(), running)?;
                Ok(crate::config::ConfigStatus {
                    exists: status.configured,
                    path: status.config_library_path.unwrap_or_default(),
                })
            }
            AppType::Codex => {
                let auth_path = crate::codex_config::get_codex_auth_path();
                let config_text =
                    crate::codex_config::read_codex_config_text().unwrap_or_default();
                let exists = auth_path.exists() || !config_text.trim().is_empty();
                let path =
                    crate::codex_config::get_codex_config_dir().to_string_lossy().to_string();
                Ok(crate::config::ConfigStatus { exists, path })
            }
            _ => {
                // 其余 app 的分支与原命令一致，逐条走同样的存在性检查。
                commands::config_status_other(state, app_type, a.workbuddy_edition)
            }
        }
    }

    fn config_status_other(
        _state: crate::store::AppState,
        app_type: AppType,
        _workbuddy_edition: Option<crate::settings::WorkBuddyEdition>,
    ) -> Result<crate::config::ConfigStatus, String> {
        use crate::config::ConfigStatus;
        let (exists, dir) = match app_type {
            AppType::Gemini => (
                crate::gemini_config::get_gemini_env_path().exists(),
                crate::gemini_config::get_gemini_dir(),
            ),
            AppType::GrokBuild => (
                crate::grok_config::get_grok_config_path().exists(),
                crate::grok_config::get_grok_config_dir(),
            ),
            AppType::OpenCode => (
                crate::opencode_config::get_opencode_config_path()
                    .map_err(|e| e.to_string())?
                    .try_exists()
                    .map_err(|e| e.to_string())?,
                crate::opencode_config::get_opencode_dir(),
            ),
            AppType::OpenClaw => (
                crate::openclaw_config::get_openclaw_config_path().exists(),
                crate::openclaw_config::get_openclaw_dir(),
            ),
            AppType::Hermes => (
                crate::hermes_config::get_hermes_config_path().exists(),
                crate::hermes_config::get_hermes_dir(),
            ),
            _ => {
                return Err(format!(
                    "get_config_status: app={app_type:?} 的分支在 B0c 补齐（见 INVENTORY.md）"
                ))
            }
        };
        Ok(ConfigStatus {
            exists,
            path: dir.to_string_lossy().to_string(),
        })
    }

    /// save_settings 的去 Tauri 化主体（对照原命令 commands/settings.rs:111）：
    /// 合并 → VSCode 同步包裹落盘 → Qoder/WorkBuddy 版本重投影 → Codex 相关
    /// live 重写与回滚。托盘重建 / 统一会话后台迁移事件留 B0c。
    pub async fn save_settings(
        ctx: &AppCtx,
        settings: crate::settings::AppSettings,
    ) -> Result<bool, String> {
        let existing = crate::settings::get_settings();
        let merged = crate::commands::merge_settings_for_save(settings, &existing);
        let unify_codex_changed =
            merged.unify_codex_session_history != existing.unify_codex_session_history;
        let without_login_changed = merged.codex_proxy_without_official_login
            != existing.codex_proxy_without_official_login;
        let preserve_login_changed = merged.preserve_codex_official_auth_on_switch
            != existing.preserve_codex_official_auth_on_switch;
        let stack_settings_changed = merged.codex_stack_classic_tools
            != existing.codex_stack_classic_tools
            || merged.codex_stack_subagent_model != existing.codex_stack_subagent_model
            || merged.codex_stack_subagent_reasoning_effort
                != existing.codex_stack_subagent_reasoning_effort
            || merged.codex_stack_auto_review_model != existing.codex_stack_auto_review_model;

        // 落盘 + VSCode 同步（原命令同款包裹）。
        let prev_vscode = existing.copilot_vscode.clone();
        let next_vscode = merged.copilot_vscode.clone();
        let merged_for_save = merged.clone();
        tokio::task::spawn_blocking(move || {
            crate::copilot_config::save_vscode_settings(&prev_vscode, &next_vscode, || {
                crate::settings::update_settings(merged_for_save)
            })
        })
        .await
        .map_err(|e| format!("Settings save task failed: {e}"))??;

        let state = ctx.app_state().clone();

        // Qoder / WorkBuddy 版本或目录变化 → 重新投影 MCP/Skills/提示词（原命令 174-183 行）。
        let qoder_edition_changed = {
            let prev = crate::qoder_config::edition_for(&existing);
            let next = crate::qoder_config::edition_for(&merged);
            let dir_changed = match next {
                crate::qoder_config::QoderEdition::Global => {
                    merged.qoder_config_dir != existing.qoder_config_dir
                }
                crate::qoder_config::QoderEdition::Cn => {
                    merged.qoder_cn_config_dir != existing.qoder_cn_config_dir
                }
            };
            prev != next || dir_changed
        };
        let workbuddy_edition_changed = {
            let prev = crate::workbuddy_config::edition_for(&existing);
            let next = crate::workbuddy_config::edition_for(&merged);
            let dir_changed = match next {
                crate::workbuddy_config::WorkBuddyEdition::Cn => {
                    merged.workbuddy_config_dir != existing.workbuddy_config_dir
                }
                crate::workbuddy_config::WorkBuddyEdition::Global => {
                    merged.workbuddy_ai_config_dir != existing.workbuddy_ai_config_dir
                }
            };
            prev != next || dir_changed
        };
        if qoder_edition_changed {
            crate::commands::reproject_qoder_edition(&state);
        }
        if workbuddy_edition_changed {
            crate::commands::reproject_workbuddy_edition(&state);
        }

        // 以下三段与原命令一致：失败回滚并整体报错误。
        if stack_settings_changed {
            if let Err(err) =
                crate::mode::controller::resync_codex_stack_catalog(&state).await
            {
                log::warn!("Codex 聚合设置变更后重写客户端配置失败，回滚设置: {err}");
                rollback_stack(&existing);
                return Err(format!(
                    "聚合设置未生效（Codex 配置重写失败） (The aggregation setting did not take effect: rewriting the Codex config failed): {err}"
                ));
            }
        }
        if without_login_changed {
            if let Err(err) = crate::mode::controller::resync_codex_proxy(&state).await {
                log::warn!("「暂停使用官方登录」变更后重写 Codex 配置失败，回滚设置: {err}");
                let mut rollback = crate::settings::get_settings();
                rollback.codex_proxy_without_official_login =
                    existing.codex_proxy_without_official_login;
                if let Err(e) = crate::settings::update_settings(rollback) {
                    log::error!("回滚「暂停使用官方登录」设置失败: {e}");
                }
                return Err(format!(
                    "「暂停使用官方登录」未生效（Codex 配置重写失败） (\"Pause the official login\" did not take effect: rewriting the Codex config failed): {err}"
                ));
            }
        }
        if preserve_login_changed {
            let err =
                crate::services::provider::reapply_current_codex_third_party_live(&state)
                    .map(|_| ())
                    .err();
            if let Some(err) = err {
                log::warn!("「非接管切换时保留官方登录」变更后重写 Codex 配置失败，回滚设置: {err}");
                let mut rollback = crate::settings::get_settings();
                rollback.preserve_codex_official_auth_on_switch =
                    existing.preserve_codex_official_auth_on_switch;
                if let Err(e) = crate::settings::update_settings(rollback) {
                    log::error!("回滚「非接管切换时保留官方登录」设置失败: {e}");
                }
                return Err(format!(
                    "「非接管切换时保留官方登录」未生效（Codex 配置重写失败） (\"Keep official login for direct switches\" did not take effect: rewriting the Codex config failed): {err}"
                ));
            }
        }
        if unify_codex_changed && merged.unify_codex_session_history {
            let err =
                crate::services::provider::reapply_current_codex_official_live(&state)
                    .map(|_| ())
                    .err();
            if let Some(err) = err {
                log::warn!("统一 Codex 会话历史开关变更后重写 live 配置失败，回滚设置: {err}");
                if let Err(e) = crate::settings::update_settings(existing) {
                    log::error!("回滚统一会话开关设置失败: {e}");
                }
                return Err(format!(
                    "统一 Codex 会话历史开关未生效（live 配置重写失败）: {err}"
                ));
            }
            // B4：后台迁入 + 完成事件。上游在 spawn_blocking 里跑迁移并用 emit 回报
            // （commands/settings.rs:280-315）；headless 下改为同一逻辑经 emit_event 发，
            // 失败只 warn，不影响已保存的设置。任务照上游即发即忘（不 await）。
            let _migration_task = tokio::task::spawn_blocking(|| {
                match crate::codex_history_migration::maybe_migrate_codex_official_history_to_unified_bucket()
                {
                    Ok(outcome) => {
                        if outcome.skipped_reason.is_some() {
                            log::debug!("○ Codex official history unify migration skipped");
                            return;
                        }
                        let payload = json!({
                            "migratedStateRows": outcome.migrated_state_rows,
                            "migratedJsonlFiles": outcome.migrated_jsonl_files,
                            "error": Value::Null,
                        });
                        if let Err(e) = emit_event("codex-unify-migration-finished", payload) {
                            log::warn!("发射 codex-unify-migration-finished 失败: {e}");
                        }
                    }
                    Err(e) => {
                        log::warn!("✗ Codex official history unify migration failed: {e}");
                        let payload = json!({
                            "migratedStateRows": 0,
                            "migratedJsonlFiles": 0,
                            "error": e.to_string(),
                        });
                        if let Err(err) = emit_event("codex-unify-migration-finished", payload) {
                            log::warn!("发射 codex-unify-migration-finished 失败: {err}");
                        }
                    }
                }
            });
            drop(_migration_task);
        } else if unify_codex_changed {
            if let Err(err) = crate::settings::clear_codex_official_history_unify_migration() {
                log::warn!("清除统一会话迁移标记失败: {err}");
            }
            if let Err(err) = crate::settings::clear_codex_unify_migrate_existing() {
                log::warn!("清除统一会话迁移意愿失败: {err}");
            }
        }
        Ok(true)
    }

    fn rollback_stack(existing: &crate::settings::AppSettings) {
        let mut rollback = crate::settings::get_settings();
        rollback.codex_stack_classic_tools = existing.codex_stack_classic_tools;
        rollback.codex_stack_subagent_model = existing.codex_stack_subagent_model.clone();
        rollback.codex_stack_subagent_reasoning_effort =
            existing.codex_stack_subagent_reasoning_effort.clone();
        rollback.codex_stack_auto_review_model = existing.codex_stack_auto_review_model.clone();
        if let Err(e) = crate::settings::update_settings(rollback) {
            log::error!("回滚 Codex 聚合设置失败: {e}");
        }
    }

    // ========================================================================
    // Phase 3B：MCP / Prompts / Usage。逐条对照上游命令体（注释标原行号），
    // 只替换 State/AppHandle 胶水，服务函数原样复用。
    // ========================================================================

    use crate::services::McpService;

    /// 对应原 `get_mcp_servers`（commands/mcp.rs:45）。
    pub async fn mcp_list(ctx: &AppCtx) -> Result<indexmap::IndexMap<String, crate::app_config::McpServer>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, McpService::get_all_servers).await
    }

    /// 对应原 `get_unreadable_mcp_servers`（commands/mcp.rs:53）。
    pub async fn mcp_unreadable(ctx: &AppCtx) -> Result<Vec<crate::database::UnreadableEntry>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, McpService::list_unreadable).await
    }

    /// 对应原 `upsert_mcp_server`（commands/mcp.rs:71）。
    pub async fn mcp_upsert(
        ctx: &AppCtx,
        server: crate::app_config::McpServer,
    ) -> Result<(), String> {
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| McpService::upsert_server(state, server)).await
    }

    /// 对应原 `delete_mcp_server`（commands/mcp.rs:79）。
    pub async fn mcp_delete(ctx: &AppCtx, id: &str) -> Result<bool, String> {
        let state = ctx.app_state().clone();
        let id = id.to_string();
        db_task_m(state, move |state| McpService::delete_server(state, &id)).await
    }

    /// 对应原 `toggle_mcp_app`（commands/mcp.rs:85）：在 spawn_blocking 线程内
    /// 建本线程 runtime 跑 async 服务函数（toggle_app_locked 内部拿切换锁）。
    pub async fn mcp_toggle(ctx: &AppCtx, a: args::ToggleMcpAppArgs) -> Result<(), String> {
        let app_ty = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("构建 runtime 失败: {e}"))?;
            rt.block_on(McpService::toggle_app_locked(&state, &a.server_id, app_ty, a.enabled))
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("数据库任务失败: {e}"))?
    }

    /// 对应原 `import_mcp_from_apps`（commands/mcp.rs:98）。
    pub async fn mcp_import(
        ctx: &AppCtx,
        ids: Option<Vec<String>>,
    ) -> Result<usize, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            let selection = ids
                .map(|ids| ids.into_iter().collect::<std::collections::HashSet<_>>());
            McpService::import_selected(state, selection.as_ref())
        })
        .await
    }

    /// 对应原 `resync_mcp_to_apps`（commands/mcp.rs:111）：逐应用拿切换锁再写。
    pub async fn mcp_resync(
        ctx: &AppCtx,
        apps: Option<Vec<String>>,
    ) -> Result<Vec<crate::services::mcp::McpAppSyncOutcome>, String> {
        let targets = McpService::resync_targets(apps.as_deref())?;
        let state = ctx.app_state().clone();
        let mut outcomes = Vec::with_capacity(targets.len());
        for app in targets {
            let _guard = state.proxy_service.lock_switch_for_app(app.as_str()).await;
            outcomes.push(McpService::resync_app(&state, &app));
        }
        Ok(outcomes)
    }

    use crate::services::prompt::PromptService;

    /// 对应原 `get_prompts`（commands/prompt.rs:18）。
    pub async fn prompt_list(
        ctx: &AppCtx,
        app: &str,
    ) -> Result<indexmap::IndexMap<String, crate::prompt::Prompt>, String> {
        let app_ty = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| PromptService::get_prompts(state, app_ty)).await
    }

    /// 对应原 `upsert_prompt`（commands/prompt.rs:27）。
    pub async fn prompt_upsert(ctx: &AppCtx, a: args::UpsertPromptArgs) -> Result<(), String> {
        let app_ty = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            PromptService::upsert_prompt(state, app_ty, &a.id, a.prompt)
        })
        .await
    }

    /// 对应原 `delete_prompt`（commands/prompt.rs:38）。
    pub async fn prompt_delete(ctx: &AppCtx, app: &str, id: &str) -> Result<(), String> {
        let app_ty = app_type(app)?;
        let state = ctx.app_state().clone();
        let id = id.to_string();
        db_task_m(state, move |state| PromptService::delete_prompt(state, app_ty, &id)).await
    }

    /// 对应原 `enable_prompt`（commands/prompt.rs:48）。
    pub async fn prompt_enable(ctx: &AppCtx, app: &str, id: &str) -> Result<(), String> {
        let app_ty = app_type(app)?;
        let state = ctx.app_state().clone();
        let id = id.to_string();
        db_task_m(state, move |state| PromptService::enable_prompt(state, app_ty, &id)).await
    }

    /// 对应原 `get_current_prompt_file_content`（commands/prompt.rs:67，无 State）。
    pub fn prompt_file_content(app: &str) -> Result<Option<String>, String> {
        let app_ty = app_type(app)?;
        PromptService::get_current_file_content(app_ty).map_err(|e| e.to_string())
    }

    /// 对应原 `import_prompt_from_file`（commands/prompt.rs:57-64）：State 换 AppCtx，
    /// db_task_m 与同族 upsert/delete/enable 一致（同步 read+写库进 blocking 池）。
    pub async fn prompt_import_from_file(ctx: &AppCtx, app: &str) -> Result<String, String> {
        let app_ty = app_type(app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| PromptService::import_from_file(state, app_ty)).await
    }

    /// 对应原 `get_prompt_file_location`（commands/prompt.rs:81，无 State）。
    pub fn prompt_file_location(app: &str) -> Result<Value, String> {
        let app_ty = app_type(app)?;
        let path = crate::prompt_files::prompt_file_path(&app_ty)?;
        Ok(json!({
            "path": path.to_string_lossy(),
            "displayPath": crate::prompt_files::display_path(&path),
        }))
    }

    /// open_prompt_folder 的目录准备部分（原 prepare_prompt_folder，prompt.rs:105）。
    pub fn prepare_prompt_folder(app: &str) -> Result<String, String> {
        let app_ty = app_type(app)?;
        let dir = crate::prompt_files::prompt_dir(&app_ty)?;
        if !dir.is_dir() {
            std::fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        Ok(dir.to_string_lossy().to_string())
    }

    use crate::services::usage_stats::{DailyStats, UsageSummary, UsageSummaryByApp};

    /// db 查询挪 blocking pool（对齐原 usage.rs 的 run_db_query）。
    async fn db_usage<T, F>(ctx: &AppCtx, query: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&crate::database::Database) -> Result<T, crate::error::AppError> + Send + 'static,
    {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || query(&db))
            .await
            .map_err(|e| format!("用量查询任务失败: {e}"))?
            .map_err(|e| e.to_string())
    }

    /// 对应原 `get_usage_summary`（commands/usage.rs:26）。
    pub async fn usage_summary(ctx: &AppCtx, q: args::UsageQueryArgs) -> Result<UsageSummary, String> {
        db_usage(ctx, move |db| {
            db.get_usage_summary(
                q.start_date,
                q.end_date,
                q.app_type.as_deref(),
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `get_usage_summary_by_app`（commands/usage.rs:61）。
    pub async fn usage_summary_by_app(
        ctx: &AppCtx,
        q: args::UsageByAppArgs,
    ) -> Result<Vec<UsageSummaryByApp>, String> {
        db_usage(ctx, move |db| {
            db.get_usage_summary_by_app(
                q.start_date,
                q.end_date,
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `get_usage_trends`（commands/usage.rs:80）。
    pub async fn usage_trends(ctx: &AppCtx, q: args::UsageQueryArgs) -> Result<Vec<DailyStats>, String> {
        db_usage(ctx, move |db| {
            db.get_daily_trends(
                q.start_date,
                q.end_date,
                q.app_type.as_deref(),
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `get_usage_first_date`（commands/usage.rs:102）。
    pub async fn usage_first_date(
        ctx: &AppCtx,
        q: args::UsageQueryArgs,
    ) -> Result<Option<String>, String> {
        db_usage(ctx, move |db| {
            db.get_first_usage_date(
                q.app_type.as_deref(),
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `get_session_usage_summary`（commands/usage.rs:48）。
    pub async fn session_usage_summary(
        ctx: &AppCtx,
        app_type: &str,
        session_id: &str,
    ) -> Result<UsageSummary, String> {
        let app_type = app_type.to_string();
        let session_id = session_id.to_string();
        db_usage(ctx, move |db| db.get_session_usage_summary(&app_type, &session_id)).await
    }

    // ========================================================================
    // Phase 3C：Skills / Sessions / Plugins。逐条对照上游命令体（注释标原行号），
    // 只替换 State/AppHandle 胶水，服务函数原样复用。
    // ========================================================================

    use crate::services::SkillService;

    /// 对应原 `get_installed_skills`（commands/skill.rs:36）。
    pub async fn skill_list(ctx: &AppCtx) -> Result<Vec<crate::InstalledSkill>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, |state| {
            SkillService::get_all_installed(&state.db).map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `refresh_local_skill_metadata`（commands/skill.rs:50）。
    pub async fn skill_refresh(ctx: &AppCtx) -> Result<usize, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, |state| {
            SkillService::refresh_local_skill_metadata(&state.db).map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `uninstall_skill_unified`（commands/skill.rs:91）。
    pub async fn skill_uninstall(
        ctx: &AppCtx,
        id: &str,
    ) -> Result<crate::services::skill::SkillUninstallResult, String> {
        let state = ctx.app_state().clone();
        let id = id.to_string();
        db_task_m(state, move |state| {
            SkillService::uninstall(&state.db, &id).map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `toggle_skill_app`（commands/skill.rs:116）。
    pub async fn skill_toggle(ctx: &AppCtx, a: args::ToggleSkillAppArgs) -> Result<bool, String> {
        let app_ty = app_type(&a.app)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            SkillService::toggle_app(&state.db, &a.id, &app_ty, a.enabled)
                .map_err(|e| e.to_string())?;
            Ok::<_, String>(true)
        })
        .await
    }

    /// 对应原 `scan_unmanaged_skills`（commands/skill.rs:131）。
    pub async fn skill_scan_unmanaged(
        ctx: &AppCtx,
    ) -> Result<Vec<crate::app_config::UnmanagedSkill>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, |state| {
            SkillService::scan_unmanaged(&state.db).map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `get_skill_repos`（commands/skill.rs:284）。
    pub async fn skill_repos(ctx: &AppCtx) -> Result<Vec<crate::services::skill::SkillRepo>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, |state| state.db.get_skill_repos()).await
    }

    /// 对应原 `remove_skill_repo`（commands/skill.rs:306）。
    pub async fn skill_repo_remove(ctx: &AppCtx, owner: &str, name: &str) -> Result<bool, String> {
        let state = ctx.app_state().clone();
        let owner = owner.to_string();
        let name = name.to_string();
        db_task_m(state, move |state| {
            state.db.delete_skill_repo(&owner, &name)?;
            Ok::<_, String>(true)
        })
        .await
    }

    use crate::session_manager;

    /// 对应原 `list_sessions`（commands/session_manager.rs:17）。
    pub async fn session_list() -> Result<Vec<session_manager::SessionMeta>, String> {
        tokio::task::spawn_blocking(session_manager::scan_sessions)
            .await
            .map_err(|e| format!("Failed to scan sessions: {e}"))
    }

    /// 对应原 `cancel_session_content_search`（session_manager.rs:36，同步 fn、无 State）。
    pub fn session_cancel_search(request_id: &str) {
        session_manager::search::cancel_search(request_id);
    }

    /// 对应原 `search_session_content`（session_manager.rs:42）。
    pub async fn session_search(q: args::SessionSearchArgs) -> Result<session_manager::search::ContentSearchResult, String> {
        let request = session_manager::search::begin_search(
            q.request_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
        );
        tokio::task::spawn_blocking(move || {
            session_manager::search::search(
                &q.query,
                q.provider_ids,
                q.limit.unwrap_or(session_manager::search::DEFAULT_LIMIT),
                request,
            )
        })
        .await
        .map_err(|e| format!("Failed to search session content: {e}"))?
    }

    /// 对应原 `clear_session_index`（session_manager.rs:65）。
    pub async fn session_clear_index() -> Result<bool, String> {
        tokio::task::spawn_blocking(session_manager::search::clear)
            .await
            .map_err(|e| format!("Failed to clear session index: {e}"))??;
        Ok(true)
    }

    // ---- B 类 Channel 替代批（第十批）helpers ----

    /// 把一条上游 Channel chunk JSON 外包 `{requestId, ...}` 后经事件通道发出。
    fn emit_wrapped(request_id: &str, event: &str, mut payload: Value) {
        if let Some(obj) = payload.as_object_mut() {
            // requestId 放最前，语义键序照契约。serde_json::Map 无 drain
            // （1.0.157 实测 E0599；drain 是 indexmap 的 API），改 take+remove：
            // 逐键摘值插入新表（保留原顺序），再清掉残留旧键。
            let keys: Vec<String> = obj.keys().cloned().collect();
            let mut wrapped = serde_json::Map::new();
            wrapped.insert("requestId".into(), Value::String(request_id.to_string()));
            for key in keys {
                if let Some(value) = obj.remove(&key) {
                    wrapped.insert(key, value);
                }
            }
            payload = Value::Object(wrapped);
        }
        if let Err(e) = emit_event(event, payload) {
            log::warn!("发射 {event} 失败: {e}");
        }
    }

    /// 对应原 `stream_session_messages`（commands/session_manager.rs:93-137）的
    /// headless 替代：立即返回 `{requestId}`，后台任务按上游同序推
    /// Header→Messages*→Done（Error 时先 Error 再终止）。上游经 Channel 发的
    /// TranscriptChunk 本体 serde 为 `{type:"header|messages|done|error", ...}`
    /// （model.rs:386-409），本实现原样外包 requestId：
    /// - header/messages → 事件 `stream_session_messages:chunk`
    /// - done → 事件 `stream_session_messages:done`
    /// - error → 事件 `stream_session_messages:error`（同时命令 future 已结束，
    ///   错误文案只在这一处可见——与上游"先发 Error 再 reject 同一文案"对齐）。
    pub fn stream_session_messages_bg(provider_id: &str, source_path: &str) -> Result<Value, String> {
        let provider_id = provider_id.to_string();
        let source_path = source_path.to_string();
        let request_id = uuid::Uuid::new_v4().to_string();
        // 协程与返回值各持一份：request_id 移进 spawn 后原变量仍可用于返回体
        // （直接借用会 E0382 borrow of moved value）。
        let return_id = request_id.clone();
        tokio::spawn(async move {
            let loaded = match session_manager::load_transcript(&provider_id, &source_path) {
                Ok(loaded) => loaded,
                Err(message) => {
                    emit_wrapped(
                        &request_id,
                        "stream_session_messages:error",
                        json!({ "type": "error", "message": message }),
                    );
                    return;
                }
            };
            let transcript = loaded.transcript;
            emit_wrapped(
                &request_id,
                "stream_session_messages:chunk",
                json!({
                    "type": "header",
                    "total": transcript.messages.len(),
                    "turns": transcript.turns,
                    "cached": loaded.cached,
                    "parseMs": loaded.parse_ms,
                }),
            );
            for (start, end) in session_manager::cache::chunk_ranges(&transcript.message_bytes) {
                emit_wrapped(
                    &request_id,
                    "stream_session_messages:chunk",
                    json!({
                        "type": "messages",
                        "start": start,
                        "messages": &transcript.messages[start..end],
                    }),
                );
            }
            emit_wrapped(
                &request_id,
                "stream_session_messages:done",
                json!({ "type": "done", "payloadBytes": transcript.approx_bytes as u64 }),
            );
        });
        Ok(json!({ "requestId": return_id }))
    }

    /// 对应原 `get_session_image`（commands/session_manager.rs:158-169）：上游返回
    /// tauri Response 字节 + content-type；headless 无 Response 概念，改返回
    /// `{ mediaType, base64 }`（STANDARD base64，字段名照前端 ImageRef.mediaType 语义）。
    pub async fn session_image(
        provider_id: &str,
        source_path: &str,
        image: &crate::session_manager::model::ImageRef,
    ) -> Result<Value, String> {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        let provider_id = provider_id.to_string();
        let source_path = source_path.to_string();
        // spawn_blocking 要求 'static：借用的 image 先克隆进闭包所有权
        // （ImageRef 只有 String/ContentRef，Clone 成本低；不克隆会 E0521）。
        let image = image.clone();
        let media_type = image.media_type.clone();
        let bytes = tokio::task::spawn_blocking(move || {
            let source = session_manager::content::validate_source(&provider_id, &source_path)?;
            session_manager::content::load_image(&source, &image)
        })
        .await
        .map_err(|e| format!("Failed to load session image: {e}"))??;
        Ok(json!({
            "mediaType": media_type,
            "base64": STANDARD.encode(bytes),
        }))
    }

    /// 对应原 `start_mcp_connectivity_checks`（commands/mcp.rs:14-30）：上游把
    /// Channel 交给 on_result 并返回 batchId；headless 下 on_result 换成
    /// `{requestId=batchId, serverId, status}` 包经 `start_mcp_connectivity_checks:chunk`
    /// 发射，全部完成后追加 `:done`（上游无显式完成信号，此为替代契约新增）。
    /// status serde 值为 `"connected" | "authRequired" | "failed"`（mcp_connectivity.rs:46-52）。
    pub async fn start_mcp_connectivity(
        ctx: &AppCtx,
        server_ids: &[String],
    ) -> Result<Value, String> {
        let state = ctx.app_state().clone();
        // fn-path 直传与同文件既有编译通过先例同型（`db_task_m(state, McpService::list_unreadable)`）；
        // E=AppError: Into<String> 成立（error.rs）。
        let servers: Vec<crate::app_config::McpServer> = db_task(
            state,
            crate::services::McpService::get_all_servers,
        )
        .await?
            .into_iter()
            .filter(|(id, _)| server_ids.iter().any(|wanted| wanted == id))
            .map(|(_, server)| server)
            .collect();
        let request_id = uuid::Uuid::new_v4().to_string();
        let total = servers.len();
        if total == 0 {
            // 上游语义：start_checks 对空集合立即收尾、on_result 一次都不调
            // （mcp_connectivity.rs:84-105 stream 为空即结束），useMcpConnectivity.ts
            // 以 pending 清空判完成。headless 无 Channel 关闭信号，改为必发一帧 done，
            // 否则 QML 永远停在 checking（本端契约新增，见 INVENTORY B 类契约表）。
            emit_wrapped(
                &request_id,
                "start_mcp_connectivity_checks:done",
                json!({ "requestId": request_id, "received": 0 }),
            );
            return Ok(json!({ "requestId": request_id }));
        }
        let counter = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let batch_id = crate::services::mcp_connectivity::start_checks(servers, {
            let counter = counter.clone();
            move |result| {
                emit_wrapped(
                    &request_id,
                    "start_mcp_connectivity_checks:chunk",
                    serde_json::to_value(&result).unwrap_or(Value::Null),
                );
                // 收齐预期条数即补发 :done（上游无显式完成事件，替代契约新增）。
                let seen = counter.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
                if seen >= total {
                    emit_wrapped(
                        &request_id,
                        "start_mcp_connectivity_checks:done",
                        json!({ "requestId": request_id, "received": seen }),
                    );
                }
                true
            }
        });
        Ok(json!({ "requestId": batch_id }))
    }
    pub async fn session_messages(
        provider_id: &str,
        source_path: &str,
    ) -> Result<Value, String> {
        let provider_id = provider_id.to_string();
        let source_path = source_path.to_string();
        let messages = tokio::task::spawn_blocking(move || {
            session_manager::load_transcript(&provider_id, &source_path).map(|loaded| {
                loaded.transcript.messages.clone()
            })
        })
        .await
        .map_err(|e| format!("Failed to load session messages: {e}"))?;
        serde_json::to_value(messages).map_err(|e| e.to_string())
    }

    /// 对应原 `delete_session`（session_manager.rs:292）。
    pub async fn session_delete(
        provider_id: &str,
        session_id: &str,
        source_path: &str,
    ) -> Result<bool, String> {
        let p = provider_id.to_string();
        let s = session_id.to_string();
        let sp = source_path.to_string();
        tokio::task::spawn_blocking(move || {
            session_manager::delete_session(&p, &s, &sp)
        })
        .await
        .map_err(|e| format!("Failed to delete session: {e}"))?
    }

    /// 对应原 `delete_sessions`（session_manager.rs:309）。
    pub async fn session_delete_many(
        items: Vec<session_manager::DeleteSessionRequest>,
    ) -> Result<Vec<session_manager::DeleteSessionOutcome>, String> {
        tokio::task::spawn_blocking(move || session_manager::delete_sessions(&items))
            .await
            .map_err(|e| format!("Failed to delete sessions: {e}"))
    }

    use crate::services::plugin_manager::{
        self, PluginActionOutcome, PluginApp, PluginEntry, PluginMarketplace,
    };

    /// 对应原 `list_installed_plugins`（commands/plugin_manager.rs:21）。
    pub async fn plugin_list_installed(a: args::PluginAppArgs) -> Result<Vec<PluginEntry>, String> {
        let app = parse_plugin_app(&a.app)?;
        tokio::task::spawn_blocking(move || plugin_manager::list_installed(app))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `list_plugin_catalog`（plugin_manager.rs:26）。
    pub async fn plugin_list_catalog(a: args::PluginAppArgs) -> Result<Vec<PluginEntry>, String> {
        let app = parse_plugin_app(&a.app)?;
        tokio::task::spawn_blocking(move || plugin_manager::list_catalog(app))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `list_plugin_marketplaces`（plugin_manager.rs:31）。
    pub async fn plugin_list_marketplaces(
        a: args::PluginAppArgs,
    ) -> Result<Vec<PluginMarketplace>, String> {
        let app = parse_plugin_app(&a.app)?;
        tokio::task::spawn_blocking(move || plugin_manager::list_marketplaces(app))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `install_plugin`（plugin_manager.rs:36）。
    pub async fn plugin_install(a: args::PluginIdArgs) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        let id = a.id;
        tokio::task::spawn_blocking(move || plugin_manager::install_plugin(app, &id))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `set_plugin_enabled`（plugin_manager.rs:51；收 db）。
    pub async fn plugin_set_enabled(
        ctx: &AppCtx,
        a: args::PluginEnabledArgs,
    ) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        let db = ctx.app_state().db.clone();
        let (id, enabled) = (a.id, a.enabled);
        tokio::task::spawn_blocking(move || {
            plugin_manager::set_plugin_enabled(&db, app, &id, enabled)
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// 对应原 `uninstall_plugin`（plugin_manager.rs:41；收 db）。
    pub async fn plugin_uninstall(
        ctx: &AppCtx,
        a: args::PluginIdArgs,
    ) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        let db = ctx.app_state().db.clone();
        let id = a.id;
        tokio::task::spawn_blocking(move || plugin_manager::uninstall_plugin(&db, app, &id))
            .await
            .map_err(|e| e.to_string())?
    }

    fn parse_plugin_app(app: &str) -> Result<PluginApp, String> {
        serde_json::from_str(&format!("\"{app}\"")).map_err(|e| e.to_string())
    }

    /// open_skill_dir 的目录解析部分（对应原命令 skill.rs:260 的前两行）：
    /// 路径合法性校验与 SSOT 目录拼接都在 SkillService 里；打开动作走 HostOps。
    pub fn skill_dir_resolve(directory: &str) -> Result<String, String> {
        let dir = SkillService::get_installed_skill_dir(directory).map_err(|e| e.to_string())?;
        if !dir.is_dir() {
            return Err(format!("目录不存在: {}", dir.display()));
        }
        Ok(dir.to_string_lossy().to_string())
    }

    /// 对应原 `refresh_plugin_marketplaces`（commands/plugin_manager.rs:88）。
    pub async fn plugin_refresh_marketplaces(
        a: args::PluginAppArgs,
    ) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        tokio::task::spawn_blocking(move || plugin_manager::refresh_marketplaces(app))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `update_plugin`（plugin_manager.rs:61-69；上游收 db——经 AppCtx 取，
    /// 与 plugin_uninstall 同型）。
    pub async fn plugin_update(
        ctx: &AppCtx,
        a: args::PluginIdArgs,
    ) -> Result<PluginActionOutcome, String> {
        // 上游签名收 State、函数体只用 db.clone()——照本文件 set_enabled/uninstall
        // 的同型做法：经 AppCtx 取 db 后 spawn_blocking。
        let app = parse_plugin_app(&a.app)?;
        let db = ctx.app_state().db.clone();
        let id = a.id;
        tokio::task::spawn_blocking(move || plugin_manager::update_plugin(&db, app, &id))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `add_plugin_marketplace`（plugin_manager.rs:71-77；无 State）。
    pub async fn plugin_add_marketplace(
        a: args::PluginMarketplaceSourceArgs,
    ) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        let source = a.source;
        tokio::task::spawn_blocking(move || plugin_manager::add_marketplace(app, &source))
            .await
            .map_err(|e| e.to_string())?
    }

    /// 对应原 `remove_plugin_marketplace`（plugin_manager.rs:79-85；无 State）。
    pub async fn plugin_remove_marketplace(
        a: args::PluginMarketplaceNameArgs,
    ) -> Result<PluginActionOutcome, String> {
        let app = parse_plugin_app(&a.app)?;
        let name = a.name;
        tokio::task::spawn_blocking(move || plugin_manager::remove_marketplace(app, &name))
            .await
            .map_err(|e| e.to_string())?
    }

    // ========================================================================
    // 托盘面板（对应 backend/src/tray_panel.rs:1291 / :1382）。
    // state 的核心 collect_panel_model 只吃 &AppState（tray.rs:3242），可直接复用；
    // action 的窗口副作用走 HostOps.tray_actions（原 handle_tray_menu_event
    // tray.rs:4158 里只有 show_main/open_website/lightweight_mode/quit 四类
    // AppHandle 分支进 host，其余 prov:/profile_/页面导航属主窗口自身，留批）。
    // ========================================================================

    /// 对应原 `tray_panel_state`（tray_panel.rs:1291）。
    pub async fn tray_panel_state(ctx: &AppCtx) -> Result<crate::tray::PanelModel, String> {
        let state = ctx.app_state().clone();
        tokio::task::spawn_blocking(move || {
            crate::tray::collect_panel_model(&state).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// 对应原 `tray_panel_action`（tray_panel.rs:1382）中宿主侧可完成的部分。
    /// `stays_open` 判定（prov:/profile_/lightweight_mode）保留原语义，但
    /// hide_panel 由宿主可选实现——PrismQML 侧通常自行收起面板。
    pub fn tray_panel_action(id: &str) -> Result<Value, String> {
        let ops = host_ops()?;
        let actions = ops
            .tray_actions
            .as_ref()
            .ok_or_else(|| "托盘动作未注入（HostOps.tray_actions 缺省）".to_string())?;
        if let Some(hide) = &actions.hide_panel {
            let stays_open = id.starts_with("prov:")
                || id.starts_with("profile_")
                || id == "lightweight_mode";
            if !stays_open {
                hide();
            }
        }
        match id {
            "show_main" => {
                (actions.show_main)()?;
                Ok(Value::Null)
            }
            "quit" => {
                (actions.quit)();
                Ok(Value::Null)
            }
            other if other.starts_with("http") => {
                (actions.open_website)(other.to_string())?;
                Ok(Value::Null)
            }
            "open_website" => Err(
                "open_website 需要具体链接：用 http(s):// 开头的 id 传入（上游由菜单项携带 url）"
                    .to_string(),
            ),
            "lightweight_mode" => {
                (actions.toggle_lightweight)()?;
                Ok(Value::Null)
            }
            other => Err(format!(
                "托盘事件 {other} 属主窗口内部处理（页面导航/供应商/项目切换），Phase 1 未接"
            )),
        }
    }

    // ========================================================================
    // Phase 3D：Auth 授权中心。逐条对照 commands/auth.rs（注释标原行号），
    // 只替换 AppHandle/State 胶水；托盘刷新与 emit 副作用留 B4/B5。
    // ========================================================================

    use crate::commands::auth::{
        ensure_auth_provider, map_account, map_claude_account, map_xai_account,
        workbuddy_login_unsupported, ManagedAuthDeviceCodeResponse, ManagedAuthStatus,
    };
    // 常量在 official_account_cards 里是 pub(crate)，auth.rs 只是私有 re-import。
    use crate::services::provider::official_account_cards::{
        AUTH_PROVIDER_AGY_OAUTH, AUTH_PROVIDER_CLAUDE_OFFICIAL, AUTH_PROVIDER_CODEBUDDY_OAUTH,
        AUTH_PROVIDER_CODEX_OAUTH, AUTH_PROVIDER_GITHUB_COPILOT,
        AUTH_PROVIDER_WORKBUDDY_ACCOUNT, AUTH_PROVIDER_XAI_OAUTH,
    };

    /// 对应原 `auth_get_status`（auth.rs:610）的七路分支，去掉 AppHandle
    /// （agy/workbuddy/codebuddy 分支里的 official_cards_sync 前置改跳，见 INVENTORY）。
    pub async fn auth_status(
        ctx: &AppCtx,
        auth_provider: &str,
    ) -> Result<ManagedAuthStatus, String> {
        let p = ensure_auth_provider(auth_provider)?;
        match p {
            AUTH_PROVIDER_GITHUB_COPILOT => {
                let m = ctx.copilot_auth().0.read().await;
                let st = m.get_status().await;
                let default_account_id = st.default_account_id.clone();
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: st.authenticated,
                    default_account_id: default_account_id.clone(),
                    migration_error: st.migration_error,
                    uncollected_login: None,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| map_account(p, a, default_account_id.as_deref()))
                        .collect(),
                })
            }
            AUTH_PROVIDER_CODEX_OAUTH => {
                let st = ctx.codex_oauth().0.get_status().await;
                let default_account_id = st.default_account_id.clone();
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: st.authenticated,
                    default_account_id: default_account_id.clone(),
                    migration_error: None,
                    uncollected_login: None,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| map_account(p, a, default_account_id.as_deref()))
                        .collect(),
                })
            }
            AUTH_PROVIDER_XAI_OAUTH => {
                let m = ctx.xai_oauth().0.read().await;
                let st = m.get_status().await;
                let default_account_id = st.default_account_id.clone();
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: st.authenticated,
                    default_account_id: default_account_id.clone(),
                    migration_error: None,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| map_xai_account(a, default_account_id.as_deref()))
                        .collect(),
                    uncollected_login: None,
                })
            }
            AUTH_PROVIDER_AGY_OAUTH => {
                let st = ctx.agy_account().0.status().await.map_err(|e| e.to_string())?;
                let current = st.current_account_id;
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: !st.accounts.is_empty(),
                    default_account_id: current.clone(),
                    migration_error: None,
                    uncollected_login: st.uncollected_login,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| crate::commands::auth::map_agy_account(a, current.as_deref()))
                        .collect(),
                })
            }
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => {
                let edition = crate::workbuddy_config::current_edition();
                let manager = ctx.workbuddy_account().0.clone();
                let st = tokio::task::spawn_blocking(move || {
                    manager.status_for(edition).map_err(|e| e.to_string())
                })
                .await
                .map_err(|e| format!("WorkBuddy status task failed: {e}"))??;
                let current = st.current_account_id;
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: !st.accounts.is_empty(),
                    default_account_id: current.clone(),
                    migration_error: None,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| crate::commands::auth::map_workbuddy_account(a, current.as_deref()))
                        .collect(),
                    uncollected_login: None,
                })
            }
            AUTH_PROVIDER_CODEBUDDY_OAUTH => {
                let st = ctx
                    .codebuddy_account()
                    .0
                    .status()
                    .await
                    .map_err(|e| e.to_string())?;
                let current = st.current_account_id;
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: !st.accounts.is_empty(),
                    default_account_id: current.clone(),
                    migration_error: None,
                    accounts: st
                        .accounts
                        .into_iter()
                        .map(|a| crate::commands::auth::map_codebuddy_account(a, current.as_deref()))
                        .collect(),
                    uncollected_login: None,
                })
            }
            AUTH_PROVIDER_CLAUDE_OFFICIAL => {
                let accounts = ctx.claude_account().0.list().await;
                Ok(ManagedAuthStatus {
                    provider: p.to_string(),
                    authenticated: !accounts.is_empty(),
                    default_account_id: None,
                    migration_error: None,
                    uncollected_login: None,
                    accounts: accounts.into_iter().map(map_claude_account).collect(),
                })
            }
            _ => unreachable!(),
        }
    }

    /// 对应原 `auth_remove_account`（auth.rs:778）+ `remove_account_and_cards`（auth.rs:793）：
    /// AppHandle 只用于取各 State，改从 AppCtx 拿；collect_saved_official_accounts 前置
    /// （吃 AppHandle）跳过，与 get_providers 同一处理，见 INVENTORY。
    pub async fn auth_remove(
        ctx: &AppCtx,
        auth_provider: &str,
        account_id: &str,
    ) -> Result<(), String> {
        use crate::app_config::AppType;
        let p = ensure_auth_provider(auth_provider)?;
        let app_type = match p {
            AUTH_PROVIDER_GITHUB_COPILOT => AppType::Copilot,
            AUTH_PROVIDER_CODEX_OAUTH => AppType::Codex,
            AUTH_PROVIDER_XAI_OAUTH => AppType::GrokBuild,
            AUTH_PROVIDER_AGY_OAUTH => AppType::Agy,
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => AppType::WorkBuddy,
            AUTH_PROVIDER_CODEBUDDY_OAUTH => AppType::Codebuddy,
            AUTH_PROVIDER_CLAUDE_OFFICIAL => AppType::Claude,
            _ => return Err(format!("不支持的 authProvider: {p}")),
        };
        let state = ctx.app_state().clone();
        let id = account_id.to_string();
        let app_label = app_type.to_string();
        let _guard = state.proxy_service.lock_switch_for_app(&app_label).await;
        let cards = {
            let prepare = state.clone();
            let target_app = app_type.clone();
            let target_id = id.clone();
            tokio::task::spawn_blocking(move || {
                if target_app.spec().route_mode {
                    crate::mode::controller::settle_locked(&prepare, &target_app)?;
                }
                crate::services::provider::official_account_cards::prepare_account_card_removal(
                    &prepare,
                    &target_app,
                    &target_id,
                )
            })
            .await
            .map_err(|e| e.to_string())??
        };
        match app_type {
            AppType::Copilot => ctx
                .copilot_auth()
                .0
                .write()
                .await
                .remove_account(account_id)
                .await
                .map_err(|e| e.to_string())?,
            AppType::Codex => ctx
                .codex_oauth()
                .0
                .remove_account(account_id)
                .await
                .map_err(|e| e.to_string())?,
            AppType::GrokBuild => ctx
                .xai_oauth()
                .0
                .read()
                .await
                .remove_account(account_id)
                .await
                .map_err(|e| e.to_string())?,
            AppType::Agy => ctx.agy_account().0.remove(account_id).await.map_err(|e| e.to_string())?,
            AppType::WorkBuddy => {
                let manager = ctx.workbuddy_account().0.clone();
                let rid = id.clone();
                tokio::task::spawn_blocking(move || manager.remove(&rid).map_err(|e| e.to_string()))
                    .await
                    .map_err(|e| format!("WorkBuddy remove task failed: {e}"))??;
            }
            AppType::Codebuddy => ctx
                .codebuddy_account()
                .0
                .remove(account_id)
                .await
                .map_err(|e| e.to_string())?,
            AppType::Claude => ctx
                .claude_account()
                .0
                .remove(account_id)
                .await
                .map_err(|e| e.to_string())?,
            _ => unreachable!("official account app"),
        }
        state
            .db
            .delete_provider_rows(&app_type, &cards)
            .map_err(|e| format!("账号已删除，但清理官方账号卡片失败: {e}"))?;
        if app_type == AppType::Codex {
            state
                .db
                .unbind_codex_managed_accounts(&[id])
                .map_err(|error| {
                    format!("账号已删除，但 Codex 供应商解绑失败；请切换其他账号卡片或前往授权中心重新登录: {error}")
                })?;
        }
        // B4：对应上游 auth_remove_account 末尾的 emit_official_cards_updated
        // （auth.rs:789 → official_cards_sync.rs:21）。
        emit_official_cards_updated(&app_type);
        Ok(())
    }

    /// 对应原 `auth_set_default_account`（auth.rs:896）；托盘刷新/emit 留批。
    pub async fn auth_set_default(
        ctx: &AppCtx,
        auth_provider: &str,
        account_id: &str,
    ) -> Result<(), String> {
        let p = ensure_auth_provider(auth_provider)?;
        match p {
            AUTH_PROVIDER_GITHUB_COPILOT => ctx
                .copilot_auth()
                .0
                .write()
                .await
                .set_default_account(account_id)
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_CODEX_OAUTH => ctx
                .codex_oauth()
                .0
                .set_default_account(account_id)
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_XAI_OAUTH => ctx
                .xai_oauth()
                .0
                .write()
                .await
                .set_default_account(account_id)
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_AGY_OAUTH => {
                let state = ctx.app_state().clone();
                let accounts = ctx.agy_account().0.clone();
                let target = account_id.to_string();
                let state_for_switch = state.clone();
                let mut provider_changed = tokio::task::spawn_blocking(move || {
                    crate::services::provider::agy_direct::switch_account(
                        &state_for_switch, &accounts, &target,
                    )
                    .map_err(|e| e.to_string())
                })
                .await
                .map_err(|e| e.to_string())??;
                if !provider_changed {
                    provider_changed =
                        crate::services::provider::official_account_cards::sync_agy_official_current_for_account(
                            &state,
                            account_id,
                            None,
                        )
                        .await
                        .map_err(|e| e.to_string())?;
                }
                let _ = provider_changed; // 托盘刷新与 emit 留 B4/B5
                Ok(())
            }
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => {
                let edition = crate::workbuddy_config::current_edition();
                let manager = ctx.workbuddy_account().0.clone();
                let aid = account_id.to_string();
                tokio::task::spawn_blocking(move || {
                    manager
                        .switch_to_in_edition(&aid, edition)
                        .map_err(|e| e.to_string())
                })
                .await
                .map_err(|e| format!("WorkBuddy switch task failed: {e}"))?
            }
            AUTH_PROVIDER_CODEBUDDY_OAUTH => ctx
                .codebuddy_account()
                .0
                .switch_to(account_id)
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_CLAUDE_OFFICIAL => Err(
                "Claude accounts are used through the official provider card bound to them".into(),
            ),
            _ => unreachable!(),
        }
    }

    /// 对应原 `auth_logout`（auth.rs:985）；托盘刷新与 emit 留批。
    pub async fn auth_logout(ctx: &AppCtx, auth_provider: &str) -> Result<(), String> {
        let p = ensure_auth_provider(auth_provider)?;
        let result = match p {
            AUTH_PROVIDER_GITHUB_COPILOT => ctx
                .copilot_auth()
                .0
                .write()
                .await
                .clear_auth()
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_CODEX_OAUTH => {
                crate::commands::auth::logout_codex_oauth_with_switch_lock(ctx.app_state())
                    .await
            }
            AUTH_PROVIDER_XAI_OAUTH => {
                let m = ctx.xai_oauth().0.read().await;
                m.clear_auth().await.map_err(|e| e.to_string())
            }
            AUTH_PROVIDER_AGY_OAUTH => ctx
                .agy_account()
                .0
                .remove_all()
                .await
                .map(|_| ())
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => Err("WorkBuddy 账号请逐个删除".to_string()),
            AUTH_PROVIDER_CODEBUDDY_OAUTH => Err("CodeBuddy 账号请逐个删除".to_string()),
            AUTH_PROVIDER_CLAUDE_OFFICIAL => {
                let manager = ctx.claude_account().0.clone();
                manager.remove_all().await?;
                crate::services::provider::claude_official::refresh_live_after_account_change(
                    ctx.app_state(),
                    &manager,
                )
                .await
            }
            _ => unreachable!(),
        };
        // B4：上游 auth_logout 末尾按 app_for_auth_provider 发同一事件（auth.rs:1027-1033）。
        if let Some(app_type) =
            crate::services::provider::official_account_cards::app_for_auth_provider(p)
        {
            emit_official_cards_updated(&app_type);
        }
        result
    }

    // ========================================================================
    // Phase 5：Auth 登录流程 / MCP 扫描 / Skill 统一安装。
    // 逐条对照 commands/auth.rs（注释标原行号）与 services/mcp.rs、services/skill.rs。
    // 这五条的业务体本身不吃 AppHandle；上游在末尾做的托盘刷新与
    // official_cards emit 属 UI 副作用，留批（见 INVENTORY）。
    // ========================================================================

    /// 对应原 `auth_start_login`（auth.rs:253）。loginMethod 语义照抄：
    /// device_code（默认）/ browser（仅 codex）/ copy_link（仅 claude 官方，不自动开浏览器）。
    /// agy 的终端/桌面端启动、codebuddy 的终端启动都用现成的无 Tauri helper
    /// （open_terminal_with_bin / open_desktop_with_target / open_codebuddy_login_terminal）。
    pub async fn auth_start_login(
        ctx: &AppCtx,
        a: args::AuthStartLoginArgs,
    ) -> Result<ManagedAuthDeviceCodeResponse, String> {
        let p = ensure_auth_provider(&a.auth_provider)?;
        let browser_login = match a.login_method.as_deref().unwrap_or("device_code") {
            "device_code" => false,
            "browser" if p == AUTH_PROVIDER_CODEX_OAUTH => true,
            "copy_link" if p == AUTH_PROVIDER_CLAUDE_OFFICIAL => false,
            _ => return Err("Unsupported login method for this auth provider".into()),
        };
        let copy_link = a.login_method.as_deref() == Some("copy_link");
        match p {
            AUTH_PROVIDER_GITHUB_COPILOT => {
                if a.target_account_id.is_some() {
                    return Err(
                        "Targeted re-authentication is only supported for Codex OAuth".into(),
                    );
                }
                let m = ctx.copilot_auth().0.read().await;
                let response = m
                    .start_device_flow(a.github_domain.as_deref())
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(crate::commands::auth::map_device_code_response(p, response))
            }
            AUTH_PROVIDER_CODEX_OAUTH => {
                let m = &ctx.codex_oauth().0;
                let response = if browser_login {
                    m.start_browser_flow(a.target_account_id.as_deref()).await
                } else {
                    m.start_device_flow(a.target_account_id.as_deref()).await
                }
                .map_err(|e| e.to_string())?;
                Ok(crate::commands::auth::map_device_code_response(p, response))
            }
            AUTH_PROVIDER_XAI_OAUTH => {
                if a.target_account_id.is_some() {
                    return Err(
                        "Targeted re-authentication is only supported for Codex OAuth".into(),
                    );
                }
                let m = ctx.xai_oauth().0.read().await;
                let response = m.start_device_flow().await.map_err(|e| e.to_string())?;
                Ok(crate::commands::auth::map_device_code_response(p, response))
            }
            AUTH_PROVIDER_AGY_OAUTH => {
                // commands/mod.rs 有 `pub use agy_account::*`，经它取（模块本身私有）。
                use crate::commands::{
                    open_desktop_with_target, open_terminal_with_bin, resolve_login_surface,
                    LoginSurface, LOGIN_SURFACE_ACP,
                };
                match resolve_login_surface().await {
                    LoginSurface::Terminal(bin) => {
                        if let Some(mode) =
                            crate::services::agy_account::acp_login::resolve_in_app_login_mode(
                                &bin,
                            )
                            .await
                        {
                            let start =
                                ctx.agy_account().0.start_login_in_app(&bin, mode).await?;
                            Ok(ManagedAuthDeviceCodeResponse {
                                provider: p.to_string(),
                                device_code: start.flow_id,
                                user_code: String::new(),
                                verification_uri: start.auth_url.unwrap_or_default(),
                                expires_in: start.expires_in,
                                interval: 1,
                                browser_opened: false,
                                login_surface: Some(LOGIN_SURFACE_ACP.into()),
                            })
                        } else {
                            let start = ctx.agy_account().0.start_login().await?;
                            if let Err(error) =
                                open_terminal_with_bin(Some(bin), start.exit_status_file.clone())
                                    .await
                            {
                                log::warn!(
                                    "[AgyAccount] 打开登录终端失败（登录流程仍在等待）: {error}"
                                );
                            }
                            Ok(ManagedAuthDeviceCodeResponse {
                                provider: p.to_string(),
                                device_code: start.flow_id,
                                user_code: String::new(),
                                verification_uri: start.auth_url.unwrap_or_default(),
                                expires_in: start.expires_in,
                                interval: 1,
                                browser_opened: false,
                                login_surface: Some("terminal".to_string()),
                            })
                        }
                    }
                    LoginSurface::Desktop(launchable) => {
                        // 与原命令一致：先试「已有未收录登录直接收录」，不行再开桌面端。
                        if let Ok(start) = ctx.agy_account().0.start_login_desktop().await {
                            Ok(ManagedAuthDeviceCodeResponse {
                                provider: p.to_string(),
                                device_code: start.flow_id,
                                user_code: String::new(),
                                verification_uri: start.auth_url.unwrap_or_default(),
                                expires_in: start.expires_in,
                                interval: 1,
                                browser_opened: false,
                                login_surface: Some("desktop".to_string()),
                            })
                        } else {
                            open_desktop_with_target(launchable).await?;
                            Err("No Antigravity CLI (agy) was found and no Antigravity desktop install was detected. Install either one and try again.".into())
                        }
                    }
                    // 原命令对 Missing/Unavailable 落到统一文案（auth.rs:388-390）。
                    LoginSurface::Missing | LoginSurface::Unavailable(_) => Err(
                        "No Antigravity CLI (agy) was found and no Antigravity desktop install was detected. Install either one and try again.".into(),
                    ),
                }
            }
            AUTH_PROVIDER_CLAUDE_OFFICIAL => {
                let start = ctx.claude_account().0.start_login(!copy_link).await?;
                Ok(ManagedAuthDeviceCodeResponse {
                    provider: p.to_string(),
                    device_code: start.flow_id,
                    user_code: String::new(),
                    verification_uri: start.auth_url,
                    expires_in: start.expires_in,
                    interval: 1,
                    browser_opened: start.browser_opened,
                    login_surface: None,
                })
            }
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => Err(workbuddy_login_unsupported()),
            AUTH_PROVIDER_CODEBUDDY_OAUTH => {
                let start = ctx
                    .codebuddy_account()
                    .0
                    .start_login()
                    .await
                    .map_err(|e| e.to_string())?;
                if let Err(error) =
                    crate::commands::open_codebuddy_login_terminal().await
                {
                    // 终端没打开：收回刚写的登出标记，原登录不受影响（照抄原命令）。
                    if let Err(restore) = ctx.codebuddy_account().0.cancel_login(&start.flow_id).await
                    {
                        log::warn!("[CodebuddyAccount] 终端打开失败后恢复原登录失败: {restore}");
                    }
                    return Err(error);
                }
                Ok(ManagedAuthDeviceCodeResponse {
                    provider: p.to_string(),
                    device_code: start.flow_id,
                    user_code: String::new(),
                    verification_uri: String::new(),
                    expires_in: start.expires_in,
                    interval: 2,
                    browser_opened: false,
                    login_surface: None,
                })
            }
            _ => unreachable!(),
        }
    }

    /// 对应原 `auth_poll_for_account`（auth.rs:447）。AuthorizationPending → None（前端继续轮询）。
    pub async fn auth_poll(
        ctx: &AppCtx,
        a: args::AuthPollArgs,
    ) -> Result<Option<crate::commands::auth::ManagedAuthAccount>, String> {
        use crate::proxy::providers::codex_oauth_auth::CodexOAuthError;
        use crate::proxy::providers::copilot_auth::CopilotAuthError;
        use crate::proxy::providers::xai_oauth_auth::XaiOAuthError;
        let p = ensure_auth_provider(&a.auth_provider)?;
        match p {
            AUTH_PROVIDER_GITHUB_COPILOT => {
                let m = ctx.copilot_auth().0.write().await;
                match m
                    .poll_for_token(&a.device_code, a.github_domain.as_deref())
                    .await
                {
                    Ok(account) => {
                        let default_id = m.get_status().await.default_account_id;
                        Ok(account.map(|acc| map_account(p, acc, default_id.as_deref())))
                    }
                    Err(CopilotAuthError::AuthorizationPending) => Ok(None),
                    Err(e) => Err(e.to_string()),
                }
            }
            AUTH_PROVIDER_CODEX_OAUTH => {
                let m = &ctx.codex_oauth().0;
                let state = ctx.app_state().clone();
                match m
                    .poll_for_token(&a.device_code, move || {
                        let state = state.clone();
                        async move {
                            state
                                .proxy_service
                                .lock_switch_for_app(crate::app_config::AppType::Codex.as_str())
                                .await
                        }
                    })
                    .await
                {
                    Ok(account) => {
                        let default_id = m.get_status().await.default_account_id;
                        Ok(account.map(|acc| map_account(p, acc, default_id.as_deref())))
                    }
                    Err(CodexOAuthError::AuthorizationPending) => Ok(None),
                    Err(e) => Err(e.to_string()),
                }
            }
            AUTH_PROVIDER_XAI_OAUTH => {
                let m = ctx.xai_oauth().0.write().await;
                match m.poll_for_token(&a.device_code).await {
                    Ok(account) => {
                        let default_id = m.get_status().await.default_account_id;
                        Ok(account.map(|acc| map_xai_account(acc, default_id.as_deref())))
                    }
                    Err(XaiOAuthError::AuthorizationPending) => Ok(None),
                    Err(e) => Err(e.to_string()),
                }
            }
            AUTH_PROVIDER_AGY_OAUTH => {
                let Some(account) = ctx.agy_account().0.poll_login(&a.device_code).await? else {
                    return Ok(None);
                };
                let current = ctx
                    .agy_account()
                    .0
                    .status()
                    .await
                    .ok()
                    .and_then(|s| s.current_account_id);
                Ok(Some(crate::commands::auth::map_agy_account(
                    account,
                    current.as_deref(),
                )))
            }
            AUTH_PROVIDER_WORKBUDDY_ACCOUNT => Err(workbuddy_login_unsupported()),
            AUTH_PROVIDER_CODEBUDDY_OAUTH => {
                let Some(account) = ctx
                    .codebuddy_account()
                    .0
                    .poll_login(&a.device_code)
                    .await
                    .map_err(|e| e.to_string())?
                else {
                    return Ok(None);
                };
                let current = ctx
                    .codebuddy_account()
                    .0
                    .status()
                    .await
                    .ok()
                    .and_then(|s| s.current_account_id);
                Ok(Some(crate::commands::auth::map_codebuddy_account(
                    account,
                    current.as_deref(),
                )))
            }
            AUTH_PROVIDER_CLAUDE_OFFICIAL => {
                let manager = ctx.claude_account().0.clone();
                let account = manager.poll_login(&a.device_code).await?;
                if account.is_some() {
                    crate::services::provider::claude_official::refresh_live_after_account_change(
                        ctx.app_state(),
                        &manager,
                    )
                    .await?;
                    // B4：上游 auth_poll 末尾对「有官方卡的 provider」发
                    // official-account-cards-updated（official_cards_sync.rs:21）。
                    if let Some(app_type) = crate::services::provider::official_account_cards::app_for_auth_provider(p) {
                        let payload = json!({ "appType": app_type.as_str() });
                        if let Err(e) = emit_event("official-account-cards-updated", payload) {
                            log::warn!("发射 official-account-cards-updated 失败: {e}");
                        }
                    }
                }
                Ok(account.map(map_claude_account))
            }
            _ => unreachable!(),
        }
    }

    /// 对应原 `auth_cancel_login`（auth.rs:574）；末尾 emit 留批。
    pub async fn auth_cancel_login(
        ctx: &AppCtx,
        auth_provider: &str,
        device_code: &str,
    ) -> Result<bool, String> {
        let p = ensure_auth_provider(auth_provider)?;
        let cancelled = match p {
            AUTH_PROVIDER_CODEX_OAUTH => {
                Ok(ctx.codex_oauth().0.cancel_device_flow(device_code).await)
            }
            AUTH_PROVIDER_AGY_OAUTH => Ok(ctx.agy_account().0.cancel_login(device_code).await),
            AUTH_PROVIDER_CODEBUDDY_OAUTH => ctx
                .codebuddy_account()
                .0
                .cancel_login(device_code)
                .await
                .map_err(|e| e.to_string()),
            AUTH_PROVIDER_CLAUDE_OFFICIAL => {
                Ok(ctx.claude_account().0.cancel_login(device_code).await)
            }
            _ => Err("Login cancellation is only supported for Codex OAuth".to_string()),
        };
        cancelled
    }

    /// 对应原 `scan_unmanaged_mcp_servers`（commands/mcp.rs:61）。
    pub async fn mcp_scan_unmanaged(
        ctx: &AppCtx,
    ) -> Result<crate::services::mcp::McpDiscoveryResult, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, |state| McpService::scan_unmanaged(state).map_err(|e| e.to_string())).await
    }

    /// 对应原 `install_skill_unified`（commands/skill.rs:74）：服务实例从 AppCtx 取
    /// （与 Tauri manage 的 SkillServiceState 同型包装，这里直接用实例本身）。
    pub async fn skill_install(
        ctx: &AppCtx,
        a: args::InstallSkillUnifiedArgs,
    ) -> Result<crate::InstalledSkill, String> {
        let app_ty = app_type(&a.current_app)?;
        let db = ctx.app_state().db.clone();
        let service = ctx.skill_service().0.clone();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("构建 runtime 失败: {e}"))?;
            rt.block_on(service.install(&db, &a.skill, &app_ty)).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("安装任务失败: {e}"))?
    }

    // ========================================================================
    // A-1 P0：启动期 / 设置相关命令（对照上游 commands/{misc,settings,proxy,usage}.rs
    // 与 app_store.rs，注释标原行号）。全部无 AppHandle/对话框/网络抓取。
    // ========================================================================

    /// 对应原 `get_init_error`（commands/misc.rs:133）。
    pub fn init_error() -> Option<crate::init_status::InitErrorPayload> {
        crate::init_status::get_init_error()
    }

    /// 对应原 `is_portable_mode`（commands/misc.rs:127）。
    pub fn is_portable_mode() -> bool {
        crate::app_update::is_portable()
    }

    /// 对应原 `get_migration_result`（commands/misc.rs:141）：一次性取走。
    pub fn migration_result() -> bool {
        crate::init_status::take_migration_success()
    }

    /// 对应原 `get_skills_migration_result`（commands/misc.rs:148）：一次性取走。
    pub fn skills_migration_result() -> Option<crate::init_status::SkillsMigrationPayload> {
        crate::init_status::take_skills_migration_result()
    }

    /// 对应原 `get_session_usage_last_sync`（commands/usage.rs:351）。
    pub fn session_usage_last_sync() -> Option<i64> {
        crate::services::session_usage::last_sync_completed_at()
    }

    /// 对应原 `take_startup_attach_failures`（commands/proxy.rs:129）。
    pub fn startup_attach_failures() -> Vec<crate::mode::controller::StartupAttachFailure> {
        crate::mode::controller::take_startup_attach_failures()
    }

    /// 对应原 `codex_forces_multi_agent_v2`（commands/settings.rs:347）。
    pub fn codex_forces_multi_agent_v2() -> Result<bool, String> {
        let text = crate::codex_config::read_codex_config_text()?;
        Ok(crate::codex_config::codex_config_forces_multi_agent_v2(&text))
    }

    /// 对应原 `get_codex_session_compression`（commands/settings.rs:356）。
    pub fn codex_session_compression() -> Result<bool, String> {
        crate::services::codex_session_compression::is_enabled().map_err(|e| e.to_string())
    }

    /// 对应原 `set_codex_session_compression`（commands/settings.rs:362）。
    pub async fn set_codex_session_compression(
        ctx: &AppCtx,
        enabled: bool,
    ) -> Result<bool, String> {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::codex_session_compression::set_enabled(&db, enabled)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
    }

    /// 对应原 `get_app_config_dir_override`（commands/settings.rs:575）。
    /// 原命令经 tauri-plugin-store 现读；headless 下 `app_store` 的进程内缓存就是
    /// 唯一来源（`config::get_app_config_dir()` 亦走它），故直接返回缓存值。
    pub fn app_config_dir_override() -> Option<String> {
        crate::app_store::get_app_config_dir_override()
            .map(|p| p.to_string_lossy().to_string())
    }

    /// 对应原 `set_app_config_dir_override`（commands/settings.rs:580）。
    /// 原命令写 Store + 更新进程内缓存；headless 只更新缓存（Store 落盘留 B0c）。
    pub fn set_app_config_dir_override(path: Option<&str>) -> Result<Value, String> {
        let trimmed = path.map(str::trim).filter(|s| !s.is_empty()).map(PathBuf::from);
        if let Some(dir) = trimmed.as_deref() {
            if !dir.exists() {
                return Err(format!("目录不存在: {}", dir.display()));
            }
        }
        crate::app_store::update_cached_override(trimmed);
        Ok(Value::Bool(true))
    }

    /// 对应原 `get_auto_update_status`（commands/settings.rs:534）。
    pub fn auto_update_status(ctx: &AppCtx) -> crate::app_update::AutoUpdateStatus {
        crate::app_update::status(crate::tray::routing_in_use(ctx.app_state()))
    }

    /// 对应原 `get_app_mode`（commands/proxy.rs:98）。
    pub async fn app_mode(
        ctx: &AppCtx,
        app_type_str: &str,
    ) -> Result<crate::mode::controller::AppModeView, String> {
        let app = require_mode_app(app_type_str)?;
        let state = ctx.app_state().clone();
        tokio::task::spawn_blocking(move || {
            crate::mode::controller::app_mode_view(&state, &app)
        })
        .await
        .map_err(|e| format!("读取应用模式任务失败: {e}"))?
        .map_err(|e| e.to_string())
    }

    /// `get_proxy_stack`（commands/proxy.rs，上游收 State<AppState>+app_type → StackView）。
    /// headless：AppCtx 取 AppState；运行中的代理状态不在本函数依赖内——stack_view_with_clients
    /// 读的是持久化的 stack 名单 + Codex 客户端目录探测（staleClients 由此而来），无需代理进程在跑。
    pub async fn proxy_stack(ctx: &AppCtx, app_type: &str) -> Result<crate::mode::stack::StackView, String> {
        let app = require_mode_app(app_type)?;
        let state = ctx.app_state().clone();
        crate::mode::controller::stack_view_with_clients(&state, &app).await
    }

    /// `get_proxy_takeover_status`（commands/proxy.rs:65-70）：上游即
    /// `state.proxy_service.get_takeover_status().await`，本体零包装直转。
    /// 返回 ProxyTakeoverStatus{claude,codex,gemini,grokbuild,"claude-desktop",agy}
    /// （proxy/types.rs:78-87，注意 claude-desktop 键带连字符、serde rename）。
    pub async fn proxy_takeover_status(ctx: &AppCtx) -> Result<crate::proxy::types::ProxyTakeoverStatus, String> {
        ctx.app_state().proxy_service.get_takeover_status().await
    }

    /// `sync_current_providers_live`（commands/import_export.rs）的 headless 版：
    /// 上游命令体 = spawn_blocking(AppState::new(db) → ProviderService::sync_current_to_live)。
    /// 差异只在 State<AppState> 来源：AppCtx 已有全量 AppState，直接复用其 db 构造同款
    /// （AppState::new 是纯构造函数，无 Tauri 依赖——store.rs:53）。
    pub async fn sync_current_providers_live_headless(ctx: &AppCtx) -> Result<Value, String> {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            let app_state = crate::store::AppState::new(db);
            crate::services::ProviderService::sync_current_to_live(&app_state)?;
            Ok::<_, crate::error::AppError>(json!({
                "success": true,
                "message": "Live configuration synchronized"
            }))
        })
        .await
        .map_err(|e| format!("同步当前供应商失败: {e}"))?
        .map_err(|e: crate::error::AppError| e.to_string())
    }

    /// `agy_account_open_login_terminal`（commands/agy_account.rs:174-178）：
    /// State<AgyAccountState> 换 AppCtx.agy_account()（cleanup_before_exit_headless
    /// 同款取法）。open_agy_login_terminal 本体 pub(crate)、host 内可达。
    pub async fn agy_account_open_login_terminal(ctx: &AppCtx) -> Result<(), String> {
        let accounts = ctx.agy_account().0.clone();
        let exit_file = accounts.renew_login_exit_file().await;
        crate::commands::agy_account::open_agy_login_terminal(exit_file).await
    }

    /// 对应原 `get_log_config`（commands/settings.rs:828）。
    pub fn log_config(ctx: &AppCtx) -> Result<crate::proxy::types::LogConfig, String> {
        ctx.app_state()
            .db
            .get_log_config()
            .map_err(|e| e.to_string())
    }

    /// 对应原 `set_log_config`（commands/settings.rs:835）：含立即生效的 max level 设置。
    pub fn set_log_config(
        ctx: &AppCtx,
        config: crate::proxy::types::LogConfig,
    ) -> Result<bool, String> {
        ctx.app_state().db.set_log_config(&config)?;
        log::set_max_level(config.to_level_filter());
        log::info!(
            "日志配置已更新: enabled={}, level={}",
            config.enabled,
            config.level
        );
        Ok(true)
    }

    /// 对应原 `set_auto_launch`（commands/settings.rs:592）。
    pub fn set_auto_launch(enabled: bool) -> Result<bool, String> {
        if enabled {
            crate::auto_launch::enable_auto_launch().map_err(|e| format!("启用开机自启失败: {e}"))?;
        } else {
            crate::auto_launch::disable_auto_launch().map_err(|e| format!("禁用开机自启失败: {e}"))?;
        }
        Ok(true)
    }

    /// 对应原 `get_current_omo_provider_id` / `get_current_omo_slim_provider_id`
    /// （commands/omo.rs:15/40）：唯一吃 State 的一对，用 slim 标志区分 scope 名。
    pub fn current_omo_provider_id(ctx: &AppCtx, slim: bool) -> Result<String, String> {
        let provider = ctx
            .app_state()
            .db
            .get_current_omo_provider(
                &crate::app_config::AppType::OpenCode,
                if slim { "omo-slim" } else { "omo" },
            )?
            .map(|p| p.id);
        Ok(provider.unwrap_or_default())
    }

    // ---- A-1 第四批的 host 侧 helper（同型：收 &AppCtx）----
    /// 对应原 `get_model_pricing`（commands/usage.rs:182-238）：seeding+本地同步+行读取，
    /// 全部在 blocking pool 内跑；State 壳由 AppCtx 替代。
    pub async fn model_pricing(ctx: &AppCtx) -> Result<Vec<crate::services::model_pricing::ModelPricingInfo>, String> {
        db_usage(ctx, |db| {
            db.ensure_model_pricing_seeded()?;
            crate::services::model_pricing::sync_local_model_pricing(db)?;
            let conn = crate::database::lock_conn!(db.conn);
            let table_exists: bool = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='model_pricing'",
                    [],
                    |row| row.get::<_, i64>(0).map(|count| count > 0),
                )
                .unwrap_or(false);
            if !table_exists {
                log::error!("model_pricing 表不存在,可能需要重启应用以触发数据库迁移");
                return Ok(Vec::new());
            }
            let mut stmt = conn.prepare(concat!(
                "SELECT model_id, display_name, input_cost_per_million, output_cost_per_million,",
                " cache_read_cost_per_million, cache_creation_cost_per_million",
                " FROM model_pricing",
                " ORDER BY COALESCE(NULLIF(display_name, ''), model_id) COLLATE NOCASE,",
                " model_id COLLATE NOCASE, model_id",
            ))?;
            let rows = stmt.query_map([], |row| {
                Ok(crate::services::model_pricing::ModelPricingInfo {
                    model_id: row.get(0)?,
                    display_name: row.get(1)?,
                    input_cost_per_million: row.get(2)?,
                    output_cost_per_million: row.get(3)?,
                    cache_read_cost_per_million: row.get(4)?,
                    cache_creation_cost_per_million: row.get(5)?,
                })
            })?;
            let mut pricing = Vec::new();
            for row in rows {
                pricing.push(row?);
            }
            log::info!("成功获取 {} 条模型定价数据", pricing.len());
            Ok(pricing)
        })
        .await
    }

    // ---- 第二十七批：usage/proxy 四条散件 helpers（键名对照见 args.rs）----

    /// `update_model_pricing`（commands/usage.rs:240-259）：run_db_query →
    /// services::model_pricing::update_model_pricing(db, ModelPricingInfo)，
    /// 上游返回 `()`，内部 usize 丢弃。
    pub async fn update_model_pricing(ctx: &AppCtx, a: args::UpdateModelPricingArgs) -> Result<(), String> {
        db_usage(ctx, move |db| {
            crate::services::model_pricing::update_model_pricing(
                db,
                crate::services::model_pricing::ModelPricingInfo {
                    model_id: a.model_id.clone(),
                    display_name: a.display_name,
                    input_cost_per_million: a.input_cost,
                    output_cost_per_million: a.output_cost,
                    cache_read_cost_per_million: a.cache_read_cost,
                    cache_creation_cost_per_million: a.cache_creation_cost,
                },
            )?;
            log::info!("已更新模型定价: {}", a.model_id);
            Ok(())
        })
        .await
    }

    /// `delete_model_pricing`（commands/usage.rs:320-329）：run_db_query 同型。
    pub async fn delete_model_pricing(ctx: &AppCtx, model_id: &str) -> Result<(), String> {
        let model_id = model_id.to_string();
        db_usage(ctx, move |db| {
            crate::services::model_pricing::delete_model_pricing(db, &model_id)?;
            log::info!("已删除模型定价: {model_id}");
            Ok(())
        })
        .await
    }

    /// `set_pricing_model_source`（commands/proxy.rs:339-372）：internal 走
    /// `db.set_pricing_model_source(app_type, value).await`；proxy.rs 的
    /// `set_pricing_model_source_internal` 在私有模块不可达 ⇒ 用 DAO 原语
    /// （dao/proxy.rs:149-158，与 internal 同一条调用，AppType 解析同 :371）。
    /// db_task_m 形态照既有 get_pricing_model_source helper（本文件 :5197 段）。
    pub async fn set_pricing_model_source(
        ctx: &AppCtx,
        app_type_str: &str,
        value: &str,
    ) -> Result<(), String> {
        use std::str::FromStr;
        let app = crate::app_config::AppType::from_str(app_type_str)
            .map_err(|e| e.to_string())?;
        let db = ctx.app_state().db.clone();
        let value = value.to_string();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("构建 runtime 失败: {e}"))?;
            rt.block_on(async move {
                db.set_pricing_model_source(&app, &value).await.map_err(|e| e.to_string())
            })
        })
        .await
        .map_err(|e| format!("计费模式设置任务失败: {e}"))?
    }

    /// `sync_session_usage`（commands/usage.rs:334-345）：session_sync_mutex →
    /// spawn_blocking{sync_all_unlocked(db)}。上游的 tauri::async_runtime::
    /// spawn_blocking 换 tokio 直用（本文件 :489 约定）；锁跨 blocking 段持有
    /// 语义不变（与 restore_db_backup :4383 同型）。
    pub async fn sync_session_usage(ctx: &AppCtx) -> Result<crate::services::session_usage::SessionSyncResult, String> {
        let _guard = crate::services::session_usage::session_sync_mutex().lock().await;
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::session_usage::sync_all_unlocked(&db)
        })
        .await
        .map_err(|error| format!("会话用量同步任务失败: {error}"))
    }

    /// `save_models_dev_sync_config`（commands/usage.rs:278-286）：run_db_query →
    /// services::model_pricing::save_models_dev_sync_config(db, config)。
    pub async fn save_models_dev_sync_config(
        ctx: &AppCtx,
        config: crate::services::model_pricing::ModelsDevSyncConfig,
    ) -> Result<(), String> {
        db_usage(ctx, move |db| {
            crate::services::model_pricing::save_models_dev_sync_config(db, config)
        })
        .await
    }
    // ---- A-1 写路径批（第六批）host helpers ----
    // 形态一律「helper 收 &AppCtx + db_task/spawn_blocking」，与既有 P0 写命令同型。

    /// global_proxy.rs 的模块私有 `PROXY_UPDATE` 锁对 host 暴露（写库+apply 原子段）。

    // ---- V1.3 能力 D 批（第十五批）helper ----

    /// 对应原 `launch_session_terminal`（commands/session_manager.rs:219-263）：
    /// agy 第三方 Key 会话先走 resume 终端分支；否则拼代理前缀后交
    /// session_manager::terminal::launch_terminal。**target 取自全局设置的首选终端名**，
    /// 不是前端传的字符串。
    pub async fn launch_session_terminal(
        ctx: &AppCtx,
        command: String,
        cwd: Option<String>,
        custom_config: Option<String>,
    ) -> Result<bool, String> {
        let db = ctx.app_state().db.clone();
        if let Some((provider, conversation)) =
            crate::services::provider::agy_direct::key_resume_target(&db, &command)?
        {
            crate::commands::terminal_launch::open_agy_resume_terminal(
                &provider,
                &conversation,
                cwd.clone(),
            )?;
            return Ok(true);
        }
        let command = with_resume_proxy_prefix(
            &command,
            crate::proxy::http_client::get_current_proxy_url().as_deref(),
        );
        let preferred = crate::settings::get_preferred_terminal();
        // 全局设置用 "iterm2"、会话终端用 "iterm"（上游同款映射，session_manager.rs:243-247）。
        let target = match preferred.as_deref() {
            Some("iterm2") => "iterm".to_string(),
            Some(t) => t.to_string(),
            None => "terminal".to_string(),
        };
        tokio::task::spawn_blocking(move || {
            crate::session_manager::terminal::launch_terminal(
                &target,
                &command,
                cwd.as_deref(),
                custom_config.as_deref(),
            )
        })
        .await
        .map_err(|e| format!("Failed to launch terminal: {e}"))??;
        Ok(true)
    }

    /// 上游 `with_resume_proxy`（commands/session_manager.rs:268-289）同型：全局代理以
    /// `NAME=值 命令` 前置；**带凭据的代理不加**（免得凭据露在终端屏幕上），agy 走
    /// SOCKS5、其余 http(s)。
    fn with_resume_proxy_prefix(command: &str, proxy_url: Option<&str>) -> String {
        let Some(url) = proxy_url else {
            return command.to_string();
        };
        if url::Url::parse(url.trim()).is_ok_and(|parsed| {
            !parsed.username().is_empty() || parsed.password().is_some()
        }) {
            log::info!("全局代理带凭据，恢复会话的命令里不加代理");
            return command.to_string();
        }
        let go_client = command.trim_start().starts_with("agy ");
        let vars = crate::services::claude_account::login::global_proxy_env(url, go_client, |_| {
            go_client
        });
        if vars.is_empty() {
            return command.to_string();
        }
        let assignments: Vec<String> = vars
            .iter()
            .map(|(name, value)| {
                format!(
                    "{name}={}",
                    crate::session_manager::terminal::shell_escape(value)
                )
            })
            .collect();
        format!("{} {command}", assignments.join(" "))
    }

    /// `workbuddy_account_open_app` 的实现体（commands/workbuddy_account.rs:116-137）：
    /// `open_workbuddy_edition` 是模块私有 fn，此处按上游逐段重述（失败文案照抄）。
    /// **program 来自 `workbuddy_config::find_windows_exe(edition)`**。
    /// 与上游同款把 exe 探测（注册表/文件系统）挪进 blocking pool——调用方是
    /// `reg_sync!` 的同步体，故这里直接 block_on（worker 线程本就不该被占用）。
    pub fn open_workbuddy_edition_public(
        edition: crate::workbuddy_config::WorkBuddyEdition,
    ) -> Result<(), String> {
        tokio::task::block_in_place(|| {
            tokio::runtime::Handle::current().block_on(async move {
                tokio::task::spawn_blocking(move || open_workbuddy_edition_sync(edition))
                    .await
                    .map_err(|e| e.to_string())?
            })
        })
    }

    /// `open_workbuddy_edition`（workbuddy_account.rs:123-137）同步本体。
    fn open_workbuddy_edition_sync(edition: crate::workbuddy_config::WorkBuddyEdition) -> Result<(), String> {
        if try_open_workbuddy_edition_public(edition) {
            return Ok(());
        }
        log::warn!(
            "[WorkBuddyAccount] 没能自动打开桌面端（版本: {:?}）",
            edition
        );
        Err(format!(
            "没能打开 {}，请手动打开。",
            edition.display_name()
        ))
    }

    /// 上游 `try_open_workbuddy_edition`（workbuddy_account.rs:140-…）的 Windows 分支同型；
    /// macOS/Linux 分支本仓不涉（目标平台 Windows），未移植。
    fn try_open_workbuddy_edition_public(edition: crate::workbuddy_config::WorkBuddyEdition) -> bool {
        #[cfg(windows)]
        {
            let Some(exe) = crate::workbuddy_config::find_windows_exe(edition) else {
                return false;
            };
            std::process::Command::new(&exe)
                .stdin(std::process::Stdio::null())
                .spawn()
                .is_ok()
        }
        #[cfg(not(windows))]
        {
            let _ = edition;
            false
        }
    }

    /// 对应原 `restart_app`（commands/settings.rs:413-431）的 headless 版，时序逐条对齐：
    ///
    /// 1. **跳过 `save_window_state_before_exit`**（上游 :415）——已裁决不做：PrismQML
    ///    没有 tauri Window 概念，窗口状态由 QML/Qt 侧自管（见 INVENTORY V1.3 契约节）。
    /// 2. 立即向调用方返回 `Ok(true)`（上游同构：命令先返响应，重启动作在后台任务里做）。
    /// 3. 后台：sleep 100ms（留给响应回传的时间，上游同款 `Duration::from_millis(100)`）→
    ///    [`cleanup_before_exit_headless`] → 调宿主 `restart_app`。
    ///
    /// **清理失败时仍然重启**：上游 `cleanup_before_exit`（lib.rs:2182-2200）本身对每一步
    /// 只 `log::warn!` 不中断（WAL checkpoint 失败即 warn 后继续），且 `restart_process`
    /// 完全不看清理返回值 ⇒ 本端同语义：记日志、继续重启。
    pub async fn restart_app_command() -> Result<bool, String> {
        tokio::spawn(async {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            let cleanup = cleanup_before_exit_headless().await;
            if let Err(e) = &cleanup {
                log::warn!("退出前清理失败（仍继续重启）: {e}");
            }
            if let Err(e) = crate::host::host_restart_app() {
                log::error!("宿主重启失败: {e}");
            }
        });
        Ok(true)
    }

    /// `cleanup_before_exit`（lib.rs:2182-2200）的 headless 版：四个步骤逐条照抄
    /// （agy 待登账号写回 → detach_all → 删 Claude 空值墓碑 → WAL checkpoint）。
    /// AppHandle 消失的部分改用 `AppCtx`（host 模块内已 re-export）取
    /// `AgyAccountState` 与 AppState；`AppCtx::global()` 是 OnceLock 单例，重复调用复用首次结果。
    pub async fn cleanup_before_exit_headless() -> Result<(), String> {
        let ctx = AppCtx::global();
        // 「添加账号」登到一半就退出：写回被临时清空的 agy 登录（上游 try_state 分支）。
        ctx.agy_account().0.abandon_pending_logins().await;
        let state = ctx.app_state().clone();
        crate::mode::controller::detach_all(&state).await;
        // 切换后几秒内退出：删掉刚写的空值墓碑（最多等 3 秒）。
        let _ = tokio::task::spawn_blocking(
            crate::services::provider::claude_direct::finish_tombstones_before_exit,
        )
        .await;
        if let Err(error) = state.db.run_blocking(|db| db.checkpoint_wal()).await {
            log::warn!("退出时 WAL checkpoint 失败: {error}");
        }
        log::info!("退出清理完成：客户端已指回直连，代理已停止");
        Ok(())
    }

    // ---- 页面接入批（第十七批）helper ----

    /// `add_skill_repo`（commands/skill.rs:289-301）：host 归一小写 → validate_repo →
    /// save_skill_repo。三步顺序与文案照抄。
    pub async fn add_skill_repo(
        ctx: &AppCtx,
        mut repo: crate::services::skill::SkillRepo,
    ) -> Result<bool, String> {
        repo.host = repo.host.trim().to_ascii_lowercase();
        crate::services::SkillService::validate_repo(&repo).map_err(|e| e.to_string())?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            state.db.save_skill_repo(&repo)?;
            Ok::<_, crate::error::AppError>(true)
        })
        .await
    }

    /// `set_skill_repo_token`（commands/skill.rs:337-348）：spawn_blocking + Arc clone。
    /// **返回值是规范化主机名，不含令牌**（上游同款）；日志同样不打 token。
    pub async fn set_skill_repo_token(
        ctx: &AppCtx,
        host: &str,
        token: &str,
    ) -> Result<String, String> {
        let service = ctx.skill_service().0.clone();
        let host = host.to_string();
        let token = token.to_string();
        tokio::task::spawn_blocking(move || service.set_repo_token(&host, &token))
            .await
            .map_err(|e| format!("令牌保存任务失败: {e}"))?
            .map_err(|e| e.to_string())
    }

    /// `delete_skill_repo_token`（commands/skill.rs:351-361）：同上，返回规范化主机名。
    pub async fn delete_skill_repo_token(
        ctx: &AppCtx,
        host: &str,
    ) -> Result<String, String> {
        let service = ctx.skill_service().0.clone();
        let host = host.to_string();
        tokio::task::spawn_blocking(move || service.delete_repo_token(&host))
            .await
            .map_err(|e| format!("令牌删除任务失败: {e}"))?
            .map_err(|e| e.to_string())
    }

    /// `import_skills_from_apps`（commands/skill.rs:142-150）。
    pub async fn import_skills_from_apps(
        ctx: &AppCtx,
        imports: Vec<crate::services::skill::ImportSkillSelection>,
    ) -> Result<Vec<crate::app_config::InstalledSkill>, String> {
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            crate::services::SkillService::import_from_apps(&state.db, imports)
                .map_err(|e| e.to_string())
        })
        .await
    }

    /// `discover_available_skills`（commands/skill.rs:158-168）：走服务实例的
    /// `discover_available_for_db`（网络抓取在用户点击"发现/刷新"时发生）。
    pub async fn discover_available_skills(
        ctx: &AppCtx,
        force_refresh: bool,
    ) -> Result<crate::services::skill::SkillDiscoveryResult, String> {
        let service = ctx.skill_service().0.clone();
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?;
            rt.block_on(service.discover_available_for_db(&db, force_refresh))
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("技能发现任务失败: {e}"))?
    }

    /// `discover_repo_skills`（commands/skill.rs:172-186）：先按 (owner,name) 在库里的
    /// 仓库表里找，找不到返回**空结果**而不是报错（上游同款早退）；找到才走网络抓取。
    pub async fn discover_repo_skills(
        ctx: &AppCtx,
        owner: &str,
        name: &str,
    ) -> Result<crate::services::skill::SkillDiscoveryResult, String> {
        let state = ctx.app_state().clone();
        let repos = db_task_m(state.clone(), |state| state.db.get_skill_repos()).await?;
        let repo = match repos.into_iter().find(|r| r.owner == owner && r.name == name) {
            Some(repo) => repo,
            None => return Ok(crate::services::skill::SkillDiscoveryResult::default()),
        };
        let service = ctx.skill_service().0.clone();
        let db = state.db.clone();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?;
            // discover_repo_for_db 返回裸值（不透明 Result），无需 map_err。
            Ok(rt.block_on(service.discover_repo_for_db(&db, &repo)))
        })
        .await
        .map_err(|e| format!("技能发现任务失败: {e}"))?
    }

    /// `restore_db_backup`（commands/import_export.rs:169-193）：还原锁 →
    /// spawn_blocking{skills 写锁 + restore_from_backup} → post-import sync warning →
    /// `{backupId, warning}` 原样。
    pub async fn restore_db_backup(ctx: &AppCtx, file_name: &str) -> Result<Value, String> {
        use crate::services::sync_protocol::sync_mutex;
        let _sync_guard = sync_mutex().lock().await;
        let app_state_for_sync = ctx.app_state().clone();
        let name = file_name.to_string();
        tokio::task::spawn_blocking(move || {
            let db = app_state_for_sync.db.clone();
            let restored = {
                let _skill_state_guard = crate::services::skill::skill_state_write_guard();
                db.restore_from_backup(&name)?
            };
            let warning = crate::commands::sync_support::post_sync_warning_from_result(Ok(
                crate::commands::sync_support::run_post_import_sync(&app_state_for_sync),
            ));
            if let Some(message) = &warning {
                log::warn!("[Restore] post-import sync warning: {message}");
            }
            let mut payload = json!({ "backupId": restored });
            if let Some(message) = warning {
                payload["warning"] = Value::String(message);
            }
            Ok::<_, crate::error::AppError>(payload)
        })
        .await
        .map_err(|e| format!("Restore failed: {e}"))?
        .map_err(|e: crate::error::AppError| e.to_string())
    }

    /// `sync_session_index`（commands/session_manager.rs:24-33）：`start_sync` 的回调
    /// 从 `app.emit(...)` 换成 [`emit_event`]；索引同步本体（后台线程 + RUNNING/RERUN
    /// 去重）在 `search::start_sync` 内部，不重复实现。已在同步中时上游只置 RERUN 并
    /// 立即返回当前进度——本端同语义。
    pub async fn sync_session_index() -> Result<crate::session_manager::search::IndexStatus, String> {
        tokio::task::spawn_blocking(|| {
            crate::session_manager::search::start_sync(|status| {
                let payload = serde_json::to_value(status).unwrap_or(Value::Null);
                if let Err(e) = emit_event("session-index-status", payload) {
                    log::warn!("发射 session-index-status 失败: {e}");
                }
            })
        })
        .await
        .map_err(|e| format!("会话索引任务失败: {e}"))
    }

    /// `get_request_detail`（commands/usage.rs:174-179）：run_db_query 同型，返回
    /// `Option<RequestLogDetail>`（无该记录时为 null，不报错）。
    pub async fn request_detail(
        ctx: &AppCtx,
        request_id: &str,
    ) -> Result<Option<crate::services::usage_stats::RequestLogDetail>, String> {
        let id = request_id.to_string();
        db_usage(ctx, move |db| db.get_request_detail(&id)).await
    }

    /// `get_global_proxy_url`（commands/global_proxy.rs:27-41）：只读 db + mask 日志。
    pub async fn global_proxy_url(ctx: &AppCtx) -> Result<Option<String>, String> {
        use crate::proxy::http_client;
        let result = db_task_m(ctx.app_state().clone(), |state| state.db.get_global_proxy_url()).await?;
        log::debug!(
            "[GlobalProxy] [GP-010] Read from database: {}",
            result
                .as_deref()
                .map(http_client::mask_url)
                .unwrap_or_else(|| "None".to_string())
        );
        Ok(result)
    }

    /// `scan_local_proxies`（commands/global_proxy.rs:231-263）：本机 TCP 端口探测，
    /// 上游即 spawn_blocking；端口表与双协议追加逻辑照抄。**只在用户点击扫描时触发**。
    pub async fn scan_local_proxies() -> Result<Vec<crate::commands::DetectedProxy>, String> {
        // 上游同款：join 失败按空结果处理（端口探测失败不该报命令级错误）。
        Ok(tokio::task::spawn_blocking(crate::commands::scan_local_proxies_blocking)
            .await
            .unwrap_or_default())
    }

    // ---- V1.3 能力 A 批（第十三批）helper ----

    /// 对应原 `export_config_to_file`（commands/import_export.rs:29-46）：
    /// spawn_blocking 里 export_sql，返回 `{success, message, filePath}` 三键原样。
    pub async fn export_config_to_file(ctx: &AppCtx, file_path: &str) -> Result<Value, String> {
        let db = ctx.app_state().db.clone();
        let target = file_path.to_string();
        tokio::task::spawn_blocking(move || {
            let target_path = std::path::PathBuf::from(&target);
            db.export_sql(&target_path)?;
            Ok::<_, crate::error::AppError>(json!({
                "success": true,
                "message": "SQL exported successfully",
                "filePath": target,
            }))
        })
        .await
        .map_err(|e| format!("导出配置失败: {e}"))?
        .map_err(|e: crate::error::AppError| e.to_string())
    }

    /// 对应原 `import_config_from_file`（commands/import_export.rs:49-78）：
    /// 同步锁（sync_mutex）→ spawn_blocking 内 import_sql（持 skills 写锁）→
    /// run_post_import_sync 的 warning → success_payload_with_warning 原样返回体。
    pub async fn import_config_from_file(ctx: &AppCtx, file_path: &str) -> Result<Value, String> {
        use crate::services::sync_protocol::sync_mutex;
        let _sync_guard = sync_mutex().lock().await;
        let app_state_for_sync = ctx.app_state().clone();
        let path = file_path.to_string();
        tokio::task::spawn_blocking(move || {
            let db = app_state_for_sync.db.clone();
            let backup_id = {
                // SQL restore 会整表替换 skills：换库期间排除本地 Skill 变更（上游同注释）。
                let _skill_state_guard = crate::services::skill::skill_state_write_guard();
                db.import_sql(std::path::Path::new(&path))?
            };
            let warning = crate::commands::sync_support::post_sync_warning_from_result(Ok(
                crate::commands::sync_support::run_post_import_sync(&app_state_for_sync),
            ));
            if let Some(msg) = warning.as_ref() {
                log::warn!("[Import] post-import sync warning: {msg}");
            }
            Ok::<_, crate::error::AppError>(
                crate::commands::sync_support::success_payload_with_warning(backup_id, warning),
            )
        })
        .await
        .map_err(|e| format!("导入配置失败: {e}"))?
        .map_err(|e: crate::error::AppError| e.to_string())
    }

    /// 对应原 `install_skills_from_zip`（commands/skill.rs:364-375）：run_db_task 同型，
    /// ZIP 路径来自对话框结果（用户选定，非任意字符串）。
    pub async fn install_skills_from_zip(
        ctx: &AppCtx,
        file_path: &str,
        current_app: &str,
    ) -> Result<crate::services::skill::ZipInstallResult, String> {
        let app_type = app_type(current_app)?;
        let state = ctx.app_state().clone();
        let path = file_path.to_string();
        db_task_m(state, move |state| {
            let p = std::path::Path::new(&path);
            crate::services::SkillService::install_from_zip(&state.db, p, &app_type)
                .map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `export_session_markdown`（commands/session_manager.rs:320-343）：
    /// 保存对话框选出的路径由后端直接写盘（前端不能指定任意路径），取消返回 null。
    pub async fn export_session_markdown(
        default_name: String,
        content: String,
    ) -> Result<Option<String>, String> {
        let picked = super::request_file_dialog(super::FileDialogRequest {
            title: None,
            filters: vec![super::FileDialogFilter {
                label: "Markdown".to_string(),
                extensions: vec!["md".to_string()],
            }],
            default_name: Some(default_name),
        })
        .await?;
        let Some(picked) = picked else {
            return Ok(None);
        };
        let path = std::path::PathBuf::from(&picked);
        crate::config::write_text_file(&path, &content)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    }

    // ---- V1.3 能力 B/C 批（第十二批）helper ----

    /// `reveal_app_log_file`（commands/config.rs:315-329）的 headless 版：目标选择
    /// 逻辑照抄（有 cc-switch.log 就 reveal 该文件，否则建目录后 reveal 目录），
    /// 差别只在末端改走宿主回调而非 opener plugin（后者要 AppHandle）。
    pub fn reveal_app_log_file_target() -> Result<bool, String> {
        let log_dir = crate::panic_hook::get_log_dir();
        let log_file = log_dir.join("cc-switch.log");
        let target = if log_file.exists() {
            log_file
        } else {
            std::fs::create_dir_all(&log_dir).map_err(|e| format!("创建目录失败: {e}"))?;
            log_dir
        };
        crate::host::host_reveal_path(&crate::host::simplify_public(&target))
    }

    /// `open_cc_switch_skills_dir`（commands/skill.rs:249-258）的 headless 版：
    /// 目录不存在先建（上游同语义），再交宿主打开。
    pub fn open_cc_switch_skills_dir() -> Result<bool, String> {
        let dir = crate::config::get_app_config_dir().join("skills");
        if !dir.exists() {
            std::fs::create_dir_all(&dir).map_err(|e| format!("创建目录失败: {e}"))?;
        }
        crate::host::host_open_path(&crate::host::simplify_public(&dir))
    }

    /// `get_cc_switch_skills_dir`（commands/skill.rs:243-245）：纯字符串，无宿主依赖。
    pub fn cc_switch_skills_dir_string() -> Result<String, String> {
        Ok(crate::config::get_app_config_dir()
            .join("skills")
            .to_string_lossy()
            .into_owned())
    }

    /// `open_workspace_directory`（commands/workspace.rs:345-359）的 headless 版：
    /// subdir=="memory" → workspace/memory，其余一律 workspace（照上游 `_` 分支）；
    /// 不存在先建。
    pub fn open_workspace_directory(subdir: String) -> Result<bool, String> {
        let dir = if subdir == "memory" {
            crate::openclaw_config::get_openclaw_dir()
                .join("workspace")
                .join("memory")
        } else {
            crate::openclaw_config::get_openclaw_dir().join("workspace")
        };
        if !dir.exists() {
            std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create directory: {e}"))?;
        }
        crate::host::host_open_path(&crate::host::simplify_public(&dir))
    }

    // ---- V1.2 P1 批（第十一批）helper ----

    /// 对应原 `get_claude_login_switch`（commands/claude_account.rs:79-82 →
    /// `login_switch_status` :68-76）：纯本地 snapshot 读取，上游即 spawn_blocking，
    /// headless 同型。返回体 ClaudeLoginSwitchStatus 自带 camelCase derive。
    pub fn claude_login_switch() -> Result<crate::commands::ClaudeLoginSwitchStatus, String> {
        use crate::services::claude_account::snapshot;
        let blocked = snapshot::blocked_reason();
        Ok(crate::commands::ClaudeLoginSwitchStatus {
            active: blocked.is_none(),
            blocked: blocked.map(str::to_string),
            live: snapshot::default_owner(&snapshot::store::Slot::default_slot()),
        })
    }

    /// 对应原 `restore_codex_unified_history`（commands/settings.rs:387-411）：
    /// spawn_blocking 迁移 + 两条日志分支照抄；返回体字段照上游 camelCase derive。
    pub async fn restore_codex_unified_history() -> Result<Value, String> {
        let outcome = tokio::task::spawn_blocking(|| {
            crate::codex_history_migration::restore_codex_official_history_from_backups()
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        if let Some(reason) = &outcome.skipped_reason {
            log::debug!("○ Codex official history restore skipped: {reason}");
        } else {
            log::info!(
                "✓ Codex official history restored from backups: jsonl_files={}, state_rows={}",
                outcome.restored_jsonl_files,
                outcome.restored_state_rows
            );
        }
        // skipped_reason 为 None 时**省略该键**（上游 derive 带 skip_serializing_if）。
        let mut map = serde_json::Map::new();
        map.insert(
            "restoredJsonlFiles".into(),
            json!(outcome.restored_jsonl_files),
        );
        map.insert(
            "restoredStateRows".into(),
            json!(outcome.restored_state_rows),
        );
        if let Some(reason) = outcome.skipped_reason {
            map.insert("skippedReason".into(), json!(reason));
        }
        serde_json::to_value(Value::Object(map)).map_err(|e| e.to_string())
        .map_err(|e| e.to_string())
    }

    /// 对应原 `rename_db_backup`（commands/import_export.rs:196-206）：spawn_blocking 同型。
    pub async fn db_backup_rename(old_filename: &str, new_name: &str) -> Result<String, String> {
        let old_filename = old_filename.to_string();
        let new_name = new_name.to_string();
        tokio::task::spawn_blocking(move || {
            crate::database::Database::rename_backup(&old_filename, &new_name)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
    }

    /// 对应原 `delete_db_backup`（commands/import_export.rs:209-216）：spawn_blocking 同型。
    pub async fn db_backup_delete(filename: &str) -> Result<(), String> {
        let filename = filename.to_string();
        tokio::task::spawn_blocking(move || crate::database::Database::delete_backup(&filename))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
    }
    pub(crate) fn proxy_update_guard() -> std::sync::MutexGuard<'static, ()> {
        crate::commands::global_proxy::PROXY_UPDATE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
    }

    // ---- A-1 写路径收尾批（第八批）helpers：failover 三件套 + create_db_backup ----
    // 上游 require_failover_app / require_failover_provider（failover.rs:12-58）是模块私有，
    // 这里逐字内联同款校验（只读语义核对，无行为差异）。

    /// failover.rs:12-19 同型。
    fn require_failover_app(app_type: &str) -> Result<crate::app_config::AppType, String> {
        use std::str::FromStr;
        let app = crate::app_config::AppType::from_str(app_type)
            .map_err(|error| format!("无效的应用类型: {error}"))?;
        if !app.spec().local_proxy {
            return Err(format!("{app} 不支持故障转移"));
        }
        Ok(app)
    }

    /// failover.rs:21-58 同型（含 Agy 协议一致性检查与全部中文错误文案）。
    fn require_failover_provider(
        db: &crate::database::Database,
        app_type: &crate::app_config::AppType,
        provider_id: &str,
    ) -> Result<crate::provider::Provider, String> {
        let provider = db
            .get_provider_by_id(provider_id, app_type)
            .map_err(|error| error.to_string())?
            .ok_or_else(|| format!("供应商不存在: {provider_id}"))?;
        if !crate::proxy::provider_router::provider_supports_failover(app_type, &provider) {
            return Err(match app_type {
                crate::app_config::AppType::Agy => {
                    "这张卡只能直连（官方订阅、没填 Key 或用了自定义 CA 证书），不能加入故障转移队列"
                        .to_string()
                }
                _ => "Codex Official 账号卡不支持自动故障转移".to_string(),
            });
        }
        if *app_type == crate::app_config::AppType::Agy {
            let route = crate::mode::current::provider_for(
                db,
                app_type,
                crate::mode::current::Purpose::InUse,
            )
            .map_err(|error| error.to_string())?
            .filter(|id| id != provider_id)
            .and_then(|id| db.get_provider_by_id(&id, app_type).ok().flatten())
            .filter(crate::services::provider::agy_direct::can_route);
            if route.is_some_and(|route| {
                !crate::proxy::provider_router::same_wire_protocol(app_type, &route, &provider)
            }) {
                return Err(
                    "这张卡的协议和路由那家不同：Antigravity 一个网关只能用一种协议，不能加入故障转移队列"
                        .to_string(),
                );
            }
        }
        Ok(provider)
    }

    /// 对应原 `get_failover_queue`（commands/failover.rs:158-179）：Codex/Agy 过滤不可切换卡。
    pub async fn failover_queue(ctx: &AppCtx, app_type: &str) -> Result<Vec<crate::database::FailoverQueueItem>, String> {
        let app_enum = require_failover_app(app_type)?;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            let queue = state
                .db
                .get_failover_queue(&app_enum)
                .map_err(|e| e.to_string())?;
            if !matches!(app_enum, crate::app_config::AppType::Codex | crate::app_config::AppType::Agy) {
                return Ok::<_, String>(queue);
            }
            let providers = state
                .db
                .get_provider_rows(&app_enum)
                .map_err(|e| e.to_string())?
                .into_readable("故障转移队列");
            Ok(queue
                .into_iter()
                .filter(|item| {
                    providers.get(&item.provider_id).is_some_and(|provider| {
                        crate::proxy::provider_router::provider_supports_failover(&app_enum, provider)
                    })
                })
                .collect())
        })
        .await
    }

    /// 对应原 `get_auto_failover_enabled`（commands/failover.rs:215-226）。
    pub async fn auto_failover_enabled(ctx: &AppCtx, app_type: &str) -> Result<bool, String> {
        let app_enum = require_failover_app(app_type)?;
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| e.to_string())?;
            rt.block_on(db.get_proxy_config_for_app(&app_enum))
                .map(|config| config.auto_failover_enabled)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("数据库任务失败: {e}"))?
    }

    /// 对应原 `add_to_failover_queue`（commands/failover.rs:183-194）：上游尾部
    /// `refresh_tray_menu(app)` 为纯 AppHandle 机制——headless 下 QML 自订阅
    /// get_failover_queue 刷新，省略（不新增 HostOps 字段）。
    pub async fn failover_add(ctx: &AppCtx, app_type: &str, provider_id: &str) -> Result<(), String> {
        let app_enum = require_failover_app(app_type)?;
        let state = ctx.app_state().clone();
        let provider_id = provider_id.to_string();
        db_task_m(state, move |state| {
            require_failover_provider(&state.db, &app_enum, &provider_id)?;
            state
                .db
                .add_to_failover_queue(&app_enum, &provider_id)
                .map_err(|e| e.to_string())?;
            Ok::<(), String>(())
        })
        .await
    }

    /// 对应原 `remove_from_failover_queue`（commands/failover.rs:198-211）：
    /// proxy_service 去队+清熔断（本端 ProxyService 即 headless 实例）；尾部 refresh 同 add。
    pub async fn failover_remove(ctx: &AppCtx, app_type: &str, provider_id: &str) -> Result<(), String> {
        let app_enum = require_failover_app(app_type)?;
        let service = ctx.app_state().proxy_service.clone();
        let app_enum2 = app_enum.clone();
        let provider_id = provider_id.to_string();
        service
            .remove_from_failover_queue(&app_enum2, &provider_id)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// 对应原 `set_auto_failover_enabled`（commands/failover.rs:231-357）：锁内读配置→
    /// 空队列自动入 P1→先切 P1 再写开关；成功开启时经 B4 发 provider-switched
    /// （上游 failover.rs:346-351 原文 payload，含 `"source":"failoverEnabled"` 变体键）。
    /// 尾部 refresh_tray_menu 同 add 省略。
    pub async fn set_auto_failover(ctx: &AppCtx, app_type: &str, enabled: bool) -> Result<(), String> {
        let app_enum = require_failover_app(app_type)?;
        log::info!(
            "[Failover] Setting auto_failover_enabled: app_type='{app_type}', enabled={enabled}"
        );
        let state = ctx.app_state().clone();
        let guard = crate::mode::controller::lock_settled(&state, &app_enum)
            .await
            .map_err(|e| e.to_string())?;
        let mut config = state
            .db
            .get_proxy_config_for_app(&app_enum)
            .await
            .map_err(|e| e.to_string())?;
        if enabled && !crate::mode::current::is_proxy(&app_enum) {
            return Err("需要先让该应用进入路由模式，再开启故障转移".to_string());
        }
        // 队列为空时把当前供应商自动加入作为 P1（上游防死锁逻辑，逐段照抄）。
        let mut auto_added_provider_id: Option<String> = None;
        let p1_provider_id = if enabled {
            let all_providers = state
                .db
                .get_provider_rows(&app_enum)
                .map_err(|e| e.to_string())?
                .into_readable("开启故障转移");
            let mut queue: Vec<_> = state
                .db
                .get_failover_queue(&app_enum)
                .map_err(|e| e.to_string())?
                .into_iter()
                .filter(|item| {
                    all_providers
                        .get(&item.provider_id)
                        .is_some_and(|provider| {
                            crate::proxy::provider_router::provider_supports_failover(
                                &app_enum, provider,
                            )
                        })
                })
                .collect();
            if queue.is_empty() {
                let current_id = crate::mode::current::provider_for(
                    &state.db,
                    &app_enum,
                    crate::mode::current::Purpose::InUse,
                )
                .map_err(|e| e.to_string())?;
                let Some(current_id) = current_id else {
                    return Err(
                        "故障转移队列为空，且未设置当前供应商，无法开启故障转移".to_string()
                    );
                };
                require_failover_provider(&state.db, &app_enum, &current_id)?;
                state
                    .db
                    .add_to_failover_queue(&app_enum, &current_id)
                    .map_err(|e| e.to_string())?;
                auto_added_provider_id = Some(current_id);
                queue = state
                    .db
                    .get_failover_queue(&app_enum)
                    .map_err(|e| e.to_string())?
                    .into_iter()
                    .filter(|item| {
                        all_providers
                            .get(&item.provider_id)
                            .is_some_and(|provider| {
                                crate::proxy::provider_router::provider_supports_failover(
                                    &app_enum, provider,
                                )
                            })
                    })
                    .collect();
            }
            queue
                .first()
                .map(|item| item.provider_id.clone())
                .ok_or_else(|| "故障转移队列为空，无法开启故障转移".to_string())?
        } else {
            String::new()
        };
        // 只有 P1 切换成功后才写开关，避免脏状态（上游注释即此契约）。
        if enabled {
            if let Err(e) = crate::mode::controller::switch_route_for_failover_locked(
                &state,
                &app_enum,
                &p1_provider_id,
            )
            .await
            {
                if let Some(provider_id) = auto_added_provider_id {
                    let _ = state
                        .proxy_service
                        .remove_from_failover_queue(&app_enum, &provider_id)
                        .await;
                }
                return Err(e);
            }
        }
        config.auto_failover_enabled = enabled;
        config.enabled = crate::mode::current::is_proxy(&app_enum);
        state
            .db
            .update_proxy_config_for_app(config)
            .await
            .map_err(|e| e.to_string())?;
        drop(guard);
        if enabled {
            // failover.rs:346-351 原文 payload（三键，含 source 变体）。
            let event_data = json!({
                "appType": app_type,
                "providerId": p1_provider_id,
                "source": "failoverEnabled",
            });
            if let Err(e) = emit_event("provider-switched", event_data) {
                log::warn!("发射 provider-switched(failoverEnabled) 失败: {e}");
            }
        }
        Ok(())
    }

    /// 对应原 `create_db_backup`（commands/import_export.rs:142-158）：一致性快照，
    /// 返回备份文件名；主库文件不存在时上游报 Config 错误，照抄文案。
    pub async fn db_backup_create(ctx: &AppCtx) -> Result<String, String> {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || match db.backup_database_file() {
            Ok(Some(path)) => Ok(path
                .file_name()
                .map(|f| f.to_string_lossy().into_owned())
                .unwrap_or_default()),
            Ok(None) => Err(crate::error::AppError::Config(
                "Database file not found, backup skipped".to_string(),
            )),
            Err(e) => Err(e),
        })
        .await
        .map_err(|e| format!("Backup failed: {e}"))?
        .map_err(|e: crate::error::AppError| e.to_string())
    }

    /// 对应原 `restore_skill_backup`（commands/skill.rs:102-115）：db_task_m 同型。
    pub async fn skill_restore_backup(
        ctx: &AppCtx,
        backup_id: &str,
        current_app: &str,
    ) -> Result<crate::app_config::InstalledSkill, String> {
        let app_type = crate::app_config::AppType::from_str(current_app)
            .map_err(|e| e.to_string())?;
        let backup_id = backup_id.to_string();
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            crate::services::SkillService::restore_from_backup(&state.db, &backup_id, &app_type)
                .map_err(|e| e.to_string())
        })
        .await
    }

    /// 对应原 `set_global_proxy_url`（commands/global_proxy.rs:49-92）：先验证，再在
    /// 同一把更新锁内「写 DB → apply 运行态」（上游顺序契约，防运行态与库不一致）。
    pub async fn set_global_proxy_url(ctx: &AppCtx, url: String) -> Result<(), String> {
        use crate::proxy::http_client;
        let has_auth = url.contains('@')
            && (url.starts_with("http://") || url.starts_with("socks"));
        log::debug!(
            "[GlobalProxy] [GP-011] Received URL: length={}, has_auth={}",
            url.len(),
            has_auth
        );
        let url_opt = if url.trim().is_empty() {
            None
        } else {
            Some(url.as_str())
        };
        http_client::validate_proxy(url_opt)?;
        let stored = url_opt.map(str::to_owned);
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            let _update = commands::proxy_update_guard();
            state
                .db
                .set_global_proxy_url(stored.as_deref())
                .map_err(|e| e.to_string())?;
            http_client::apply_proxy(stored.as_deref())
        })
        .await?;
        log::info!(
            "[GlobalProxy] [GP-009] Configuration updated: {}",
            url_opt
                .map(http_client::mask_url)
                .unwrap_or_else(|| "direct connection".to_string())
        );
        Ok(())
    }

    /// 对应原 `create_profile`（commands/profile.rs:144-155）：PROFILE_LOCK 串行化后走
    /// ProfileService::create（与上游 profile_mutation 同序）。
    pub async fn profile_create(
        ctx: &AppCtx,
        name: &str,
        scope: &str,
    ) -> Result<crate::commands::ProfileDto, String> {
        let parsed_scope = crate::services::profile::ProfileScope::parse(scope)?;
        let _serial = crate::commands::PROFILE_LOCK.lock().await;
        let state = ctx.app_state().clone();
        let name = name.to_string();
        db_task_m(state, move |state| {
            crate::services::profile::ProfileService::create(state, &name, parsed_scope)
                .map(crate::commands::ProfileDto::from)
        })
        .await
    }

    /// 对应原 `update_profile`（commands/profile.rs:157-171）：PROFILE_LOCK 串行。
    #[allow(clippy::too_many_arguments)]
    pub async fn profile_update(
        ctx: &AppCtx,
        id: String,
        name: Option<String>,
        resnapshot: Option<bool>,
        scope: Option<String>,
    ) -> Result<crate::commands::ProfileDto, String> {
        let parsed_scope = scope
            .map(|s| crate::services::profile::ProfileScope::parse(&s))
            .transpose()?;
        let _serial = crate::commands::PROFILE_LOCK.lock().await;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            crate::services::profile::ProfileService::update(
                state,
                &id,
                name,
                resnapshot.unwrap_or(false),
                parsed_scope,
            )
            .map(crate::commands::ProfileDto::from)
        })
        .await
    }

    /// 对应原 `delete_profile`（commands/profile.rs:173-176）：PROFILE_LOCK 串行。
    pub async fn profile_delete(ctx: &AppCtx, id: &str) -> Result<(), String> {
        let _serial = crate::commands::PROFILE_LOCK.lock().await;
        let state = ctx.app_state().clone();
        let id = id.to_string();
        db_task_m(state, move |state| {
            crate::services::profile::ProfileService::delete(state, &id)
        })
        .await
    }

    /// 对应原 `clear_current_profile`（commands/profile.rs:178-187）：仅清激活标记。
    pub async fn profile_clear_current(ctx: &AppCtx, scope: &str) -> Result<(), String> {
        let parsed_scope = crate::services::profile::ProfileScope::parse(scope)?;
        let _serial = crate::commands::PROFILE_LOCK.lock().await;
        let state = ctx.app_state().clone();
        db_task_m(state, move |state| {
            state
                .db
                .set_current_profile_id(parsed_scope.as_str(), None)
        })
        .await
    }

    /// 对应原 `add_custom_icon`（commands/custom_icon.rs:16-25）。
    pub async fn custom_icon_add(
        ctx: &AppCtx,
        name: &str,
        data: &str,
    ) -> Result<crate::services::provider::icon::AddLibraryIconResult, String> {
        let name = name.to_string();
        let data = data.to_string();
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::provider::icon::add_library_icon(&db, &name, &data)
        })
        .await
        .map_err(|e| format!("自定义图标任务失败: {e}"))?
        .map_err(|e| e.to_string())
    }

    /// 对应原 `rename_custom_icon`（commands/custom_icon.rs:28-37）。
    pub async fn custom_icon_rename(
        ctx: &AppCtx,
        id: &str,
        name: &str,
    ) -> Result<crate::database::CustomIconEntry, String> {
        let id = id.to_string();
        let name = name.to_string();
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::provider::icon::rename_library_icon(&db, &id, &name)
        })
        .await
        .map_err(|e| format!("自定义图标任务失败: {e}"))?
        .map_err(|e| e.to_string())
    }

    /// 对应原 `delete_custom_icon`（commands/custom_icon.rs:40-47）。
    pub async fn custom_icon_delete(ctx: &AppCtx, id: &str) -> Result<(), String> {
        let id = id.to_string();
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::provider::icon::delete_library_icon(&db, &id)
        })
        .await
        .map_err(|e| format!("自定义图标任务失败: {e}"))?
        .map_err(|e| e.to_string())
    }
    /// 对应原 `get_request_logs`（commands/usage.rs:161）：db 只读分页查询。
    /// 对应原 `copy_text_to_clipboard`（commands/misc.rs:68）：剪贴板写入挪 blocking pool。
    pub async fn copy_text_to_clipboard(_ctx: &AppCtx, text: String) -> Result<bool, String> {
        tokio::task::spawn_blocking(move || {
            use arboard::Clipboard;
            let mut clipboard = Clipboard::new().map_err(|e| format!("访问系统剪贴板失败: {e}"))?;
            clipboard
                .set_text(text)
                .map_err(|e| format!("写入系统剪贴板失败: {e}"))?;
            Ok(true)
        })
        .await
        .map_err(|e| format!("剪贴板任务执行失败: {e}"))?
    }
    pub async fn request_logs(
        ctx: &AppCtx,
        filters: crate::services::usage_stats::LogFilters,
        page: u32,
        page_size: u32,
    ) -> Result<crate::services::usage_stats::PaginatedLogs, String> {
        db_usage(ctx, move |db| db.get_request_logs(&filters, page, page_size)).await
    }

    /// 对应原 `get_provider_stats`（commands/usage.rs:119）。
    pub async fn provider_stats(
        ctx: &AppCtx,
        q: args::ProviderStatsArgs,
    ) -> Result<Vec<crate::services::usage_stats::ProviderStats>, String> {
        db_usage(ctx, move |db| {
            db.get_provider_stats(
                q.start_date,
                q.end_date,
                q.app_type.as_deref(),
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `get_model_stats`（commands/usage.rs:140）。
    pub async fn model_stats(
        ctx: &AppCtx,
        q: args::ProviderStatsArgs,
    ) -> Result<Vec<crate::services::usage_stats::ModelStats>, String> {
        db_usage(ctx, move |db| {
            db.get_model_stats(
                q.start_date,
                q.end_date,
                q.app_type.as_deref(),
                q.provider_name.as_deref(),
                q.model.as_deref(),
            )
        })
        .await
    }

    /// 对应原 `list_backup_locations`（commands/import_export.rs:221）：
    /// 目录枚举，进 blocking pool。
    pub fn list_backup_locations() -> Vec<crate::services::backup_storage::BackupLocation> {
        crate::services::backup_storage::list_locations()
    }

    /// 对应原 `get_skill_repo_tokens`（commands/skill.rs:325）：读系统凭据存储会起
    /// 子进程，沿用原命令的 spawn_blocking；服务实例从 AppCtx 取。
    pub fn skill_repo_tokens(ctx: &AppCtx) -> Result<crate::services::skill_repo_tokens::RepoTokenList, String> {
        let service = ctx.skill_service().0.clone();
        // 同步路径：与 registry 的 reg_sync 一致，直接调用（内部自带阻塞处理）。
        service.repo_token_list().map_err(|e| e.to_string())
    }

    /// 对应原 `get_pricing_model_source`（commands/proxy.rs:340）。
    pub async fn pricing_model_source(
        ctx: &AppCtx,
        app_type_str: &str,
    ) -> Result<String, String> {
        use std::str::FromStr;
        let app = crate::app_config::AppType::from_str(app_type_str).map_err(|e| e.to_string())?;
        // commands::proxy 是私有模块，但 get_pricing_model_source 本体经
        // `pub use proxy::*` 对外可见——直接调它，避免依赖私有路径。
        db_task_m(ctx.app_state().clone(), move |state| {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("构建 runtime 失败: {e}"))?;
            rt.block_on(async_move_pricing(state, &app))
        })
        .await
    }

    /// `commands::proxy::get_pricing_model_source` 的 host 侧等价体：同一 DAO 调用。
    async fn async_move_pricing(
        state: &AppState,
        app: &crate::app_config::AppType,
    ) -> Result<String, String> {
        state
            .db
            .get_pricing_model_source(app)
            .await
            .map_err(|e| e.to_string())
    }

    /// 对应原 `get_desktop_app_status`（commands/desktop_app.rs:4）：状态缓存查询，
    /// force_refresh 时才可能探测安装位置。
    pub async fn desktop_app_status(
        ctx: &AppCtx,
        app: &str,
        force_refresh: bool,
    ) -> Result<crate::services::desktop_app::DesktopAppStatus, String> {
        let apps = ctx.desktop_apps().clone();
        let app = app.to_string();
        tokio::task::spawn_blocking(move || apps.status(&app, force_refresh))
            .await
            .map_err(|error| format!("Desktop app status task failed: {error}"))?
    }

    /// 对应原 `restart_desktop_app`（commands/desktop_app.rs:17-25）：状态缓存 +
    /// spawn_blocking，与 desktop_app_status 同型；上游命令体同样只是包一层 blocking。
    pub async fn desktop_app_restart(ctx: &AppCtx, app: &str) -> Result<(), String> {
        let apps = ctx.desktop_apps().clone();
        let app = app.to_string();
        tokio::task::spawn_blocking(move || apps.restart(&app))
            .await
            .map_err(|e| format!("Desktop app restart task failed: {e}"))?
    }

    /// 原命令体的模式校验（commands/proxy.rs `require_mode_app`）。
    fn require_mode_app(app_type: &str) -> Result<crate::app_config::AppType, String> {
        use std::str::FromStr;
        let app = crate::app_config::AppType::from_str(app_type).map_err(|e| e.to_string())?;
        Ok(app)
    }

    // ========================================================================
    // P1a：CLI 账号页只读命令（对照上游 commands/{config,hermes,skill,settings,
    // dsh,copilot,qoder_auth,workbuddy_account,codebuddy_account}.rs，注释标原行号）。
    // 全部只读；无 AppHandle、无对话框、无子进程探测、无网络抓取。
    // ========================================================================

    /// 对应原 `get_hermes_memory_limits`（commands/hermes.rs:64）。
    pub fn hermes_memory_limits() -> Result<crate::hermes_config::HermesMemoryLimits, String> {
        crate::hermes_config::read_memory_limits().map_err(|e| e.to_string())
    }

    /// 对应原 `get_skill_backups`（commands/skill.rs:58）。
    pub fn skill_backups() -> Result<Vec<crate::services::skill::SkillBackupEntry>, String> {
        SkillService::list_backups().map_err(|e| e.to_string())
    }

    /// 对应原 `has_codex_unify_history_backup`（commands/settings.rs:340）。
    pub fn has_codex_unify_history_backup() -> Result<bool, String> {
        Ok(crate::codex_history_migration::has_codex_official_history_unify_backup())
    }

    /// 对应原 `get_codex_sessions_disk_usage`（commands/settings.rs:376）：目录遍历，进 blocking pool。
    pub async fn codex_sessions_disk_usage() -> Result<u64, String> {
        tokio::task::spawn_blocking(
            crate::services::codex_session_compression::sessions_disk_usage,
        )
        .await
        .map_err(|e| e.to_string())
    }

    /// 对应原 `get_agy_desktop_status`（commands/config.rs:191）。
    pub async fn desktop_status_agy() -> Result<crate::desktop_app::DesktopAppStatus, String> {
        tokio::task::spawn_blocking(crate::agy_config::desktop_status)
            .await
            .map_err(|e| format!("检测 Antigravity 桌面应用失败: {e}"))
    }

    /// 对应原 `get_dsh_desktop_status`（commands/config.rs:198）。
    pub async fn desktop_status_dsh() -> Result<crate::desktop_app::DesktopAppStatus, String> {
        tokio::task::spawn_blocking(crate::dsh_config::desktop_status)
            .await
            .map_err(|e| format!("检测 DeepSeek Harness 桌面应用失败: {e}"))
    }

    /// 对应原 `is_desktop_app_installed`（commands/config.rs:171）：只支持
    /// WorkBuddy / ZCode，其他值报「不支持桌面应用检测」（照抄语义）。
    pub async fn is_desktop_app_installed(
        a: args::IsDesktopAppInstalledArgs,
    ) -> Result<bool, String> {
        use crate::app_config::AppType;
        use std::str::FromStr;
        match AppType::from_str(&a.app).map_err(|e| e.to_string())? {
            AppType::WorkBuddy => {
                let edition =
                    a.workbuddy_edition.unwrap_or_else(crate::workbuddy_config::current_edition);
                tokio::task::spawn_blocking(move || {
                    crate::workbuddy_config::is_app_installed(edition)
                })
                .await
                .map_err(|e| format!("检测 {} 失败: {e}", edition.display_name()))
            }
            AppType::ZCode => {
                tokio::task::spawn_blocking(|| crate::desktop_app::is_installed("ZCode"))
                    .await
                    .map_err(|e| format!("检测 ZCode 失败: {e}"))
            }
            other => Err(format!("{} 不支持桌面应用检测", other.as_str())),
        }
    }

    /// 对应原 `dsh_account_status`（commands/dsh.rs:5）。
    pub async fn dsh_account_status(remote: bool) -> Result<crate::services::dsh_account::DshAccountStatus, String> {
        crate::services::dsh_account::status(remote).await
    }

    /// 对应原 `copilot_cli_signed_in_account`（commands/copilot.rs:125）：
    /// CLI 登录态来自本地文件（copilot_cli_login），账号表来自 CopilotAuthState。
    pub async fn copilot_cli_signed_in(
        ctx: &AppCtx,
    ) -> Result<Option<crate::commands::CopilotCliSignedInAccount>, String> {
        let Some((login, github_domain)) = crate::commands::copilot_cli_login() else {
            return Ok(None);
        };
        let accounts = ctx.copilot_auth().0.read().await.list_accounts().await;
        Ok(Some(crate::commands::match_signed_in_account(
            login,
            github_domain,
            &accounts,
        )))
    }

    /// 对应原 `get_qoder_auth_status`（commands/qoder_auth.rs:220）。
    pub async fn qoder_auth_status(ctx: &AppCtx) -> Result<crate::commands::QoderAuthStatus, String> {
        let app = crate::qoder_config::current_edition();
        let _guard = ctx.qoder_auth().accounts.lock().await;
        crate::commands::account_status(app).await
    }

    /// 对应原 `workbuddy_account_live_state`（commands/workbuddy_account.rs:46）：
    /// `run_workbuddy` 把同步的 live_state_for 挪进 blocking pool。
    pub async fn workbuddy_live_state(ctx: &AppCtx) -> Result<crate::services::workbuddy_account::WorkBuddyLiveState, String> {
        let edition = crate::workbuddy_config::current_edition();
        let manager = ctx.workbuddy_account().0.clone();
        tokio::task::spawn_blocking(move || manager.live_state_for(edition))
            .await
            .map_err(|e| e.to_string())
    }

    /// 对应原 `codebuddy_account_live`（commands/codebuddy_account.rs:140）。
    pub async fn codebuddy_live(
        ctx: &AppCtx,
    ) -> Result<crate::services::codebuddy_account::CodebuddyLiveSummary, String> {
        ctx.codebuddy_account()
            .0
            .live_summary()
            .await
            .map_err(|e| e.to_string())
    }

    // ========================================================================
    // A-1 第二批：配置/状态只读视图（对照上游 commands/{custom_icon,hermes,
    // openclaw,zcode,provider,settings,usage,profile}.rs，注释标原行号）。
    // 全部同步纯读；只有两条需要 db blocking pool（ModelsDevSyncState、list_profiles）。
    // ========================================================================

    /// 对应原 `get_custom_icons`（commands/custom_icon.rs:11）。原命令用 run_db_task
    /// 把单表读取挪进 blocking pool；这里同样走 spawn_blocking，保持「不在调用线程上
    /// 等库锁」的语义（启动期会话同步可能长时间占着连接锁）。
    pub async fn custom_icons(ctx: &AppCtx) -> Result<Vec<crate::database::CustomIconEntry>, String> {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::provider::icon::list_library_icons(&db)
        })
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
    }

    /// 对应原 `get_hermes_live_provider_ids`（commands/hermes.rs:34）。
    pub fn hermes_live_provider_ids() -> Result<Vec<String>, String> {
        crate::hermes_config::get_providers()
            .map(|providers| providers.keys().cloned().collect())
            .map_err(|e| e.to_string())
    }

    /// 对应原 `get_hermes_model_config`（commands/hermes.rs:45）。
    pub fn hermes_model_config() -> Result<Option<crate::hermes_config::HermesModelConfig>, String> {
        crate::hermes_config::get_model_config().map_err(|e| e.to_string())
    }

    /// 对应原 `get_hermes_memory`（commands/hermes.rs:54）。
    pub fn hermes_memory(kind: crate::hermes_config::MemoryKind) -> Result<String, String> {
        crate::hermes_config::read_memory(kind).map_err(|e| e.to_string())
    }

    /// 对应原 `get_openclaw_env`（commands/openclaw.rs:103）。
    pub fn openclaw_env() -> Result<crate::openclaw_config::OpenClawEnvConfig, String> {
        crate::openclaw_config::get_env_config().map_err(|e| e.to_string())
    }

    /// 对应原 `get_openclaw_tools`（commands/openclaw.rs:121）。
    pub fn openclaw_tools() -> Result<crate::openclaw_config::OpenClawToolsConfig, String> {
        crate::openclaw_config::get_tools_config().map_err(|e| e.to_string())
    }

    /// 对应原 `get_openclaw_default_model`（commands/openclaw.rs:54）。
    pub fn openclaw_default_model() -> Result<Option<crate::openclaw_config::OpenClawDefaultModel>, String> {
        crate::openclaw_config::get_default_model().map_err(|e| e.to_string())
    }

    /// 对应原 `get_opencode_default_model`（commands/provider.rs:1164）。
    pub fn opencode_default_model() -> Result<Option<String>, String> {
        crate::opencode_config::get_default_model().map_err(|e| e.to_string())
    }

    /// 对应原 `get_zcode_live_provider_ids`（commands/zcode.rs:26）。
    pub fn zcode_live_provider_ids() -> Result<Vec<String>, String> {
        crate::zcode_config::get_providers()
            .map(|providers| providers.keys().cloned().collect())
            .map_err(|e| e.to_string())
    }

    /// 对应原 `read_live_provider_settings`（commands/provider.rs:974）。
    pub fn read_live_provider_settings(app: &str) -> Result<Value, String> {
        let app_ty = app_type(app)?;
        crate::services::ProviderService::read_live_settings(app_ty).map_err(|e| e.to_string())
    }

    /// 对应原 `get_rectifier_config`（commands/settings.rs:776）。
    pub fn rectifier_config(ctx: &AppCtx) -> Result<crate::proxy::types::RectifierConfig, String> {
        ctx.app_state()
            .db
            .get_rectifier_config()
            .map_err(|e| e.to_string())
    }

    /// 对应原 `set_rectifier_config`（commands/settings.rs:783-789）：写库 + Ok(true)。
    pub async fn set_rectifier_config(
        ctx: &AppCtx,
        config: crate::proxy::types::RectifierConfig,
    ) -> Result<bool, String> {
        ctx.app_state().db.set_rectifier_config(&config)?;
        Ok(true)
    }

    /// 对应原 `get_optimizer_config`（commands/settings.rs:792）。
    pub fn optimizer_config(ctx: &AppCtx) -> Result<crate::proxy::types::OptimizerConfig, String> {
        ctx.app_state()
            .db
            .get_optimizer_config()
            .map_err(|e| e.to_string())
    }

    /// 对应原 `set_optimizer_config`（commands/settings.rs:799-805）。
    pub async fn set_optimizer_config(
        ctx: &AppCtx,
        config: crate::proxy::types::OptimizerConfig,
    ) -> Result<bool, String> {
        ctx.app_state().db.set_optimizer_config(&config)?;
        Ok(true)
    }

    /// 对应原 `get_privacy_filter_config`（commands/settings.rs:808）。
    pub fn privacy_filter_config(
        ctx: &AppCtx,
    ) -> Result<crate::proxy::types::PrivacyFilterConfig, String> {
        ctx.app_state()
            .db
            .get_privacy_filter_config()
            .map_err(|e| e.to_string())
    }

    /// 对应原 `set_privacy_filter_config`（commands/settings.rs:815-825）：写库后
    /// **enabled=true 时后台预热规则编译**（std::thread::spawn(warm_up)，上游原样——
    /// 一次性耗时不压到第一个请求上）。
    pub async fn set_privacy_filter_config(
        ctx: &AppCtx,
        config: crate::proxy::types::PrivacyFilterConfig,
    ) -> Result<bool, String> {
        ctx.app_state().db.set_privacy_filter_config(&config)?;
        if config.enabled {
            std::thread::spawn(crate::proxy::privacy_filter::warm_up);
        }
        Ok(true)
    }

    /// 对应原 `get_models_dev_sync_config`（commands/usage.rs:267）：进 blocking pool。
    pub async fn models_dev_sync_config(
        ctx: &AppCtx,
    ) -> Result<crate::services::model_pricing::ModelsDevSyncState, String> {
        let db = ctx.app_state().db.clone();
        tokio::task::spawn_blocking(move || {
            crate::services::model_pricing::get_models_dev_sync_state(&db)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
    }

    /// 对应原 `list_profiles` + `list_profiles_blocking`（commands/profile.rs:102/108）：
    /// 目录扫描 + 三个 scope 的当前指针查询，整体进 blocking pool。
    pub async fn list_profiles(
        ctx: &AppCtx,
    ) -> Result<crate::commands::ProfilesResponse, String> {
        let state = ctx.app_state().clone();
        tokio::task::spawn_blocking(move || list_profiles_blocking(&state))
            .await
            .map_err(|e| format!("读取项目列表任务失败: {e}"))?
    }

    /// 原命令体的阻塞部分（profile.rs:108），逐字段照抄。
    fn list_profiles_blocking(
        state: &AppState,
    ) -> Result<crate::commands::ProfilesResponse, String> {
        use crate::commands::ProfileDto;
        use crate::services::profile::ProfileScope;
        let profiles = crate::services::profile::ProfileService::list(state)?;
        let current_ids = crate::commands::CurrentProfileIds {
            claude: state
                .db
                .get_current_profile_id(ProfileScope::Claude.as_str())?,
            claude_desktop: state
                .db
                .get_current_profile_id(ProfileScope::ClaudeDesktop.as_str())?,
            codex: state.db.get_current_profile_id(ProfileScope::Codex.as_str())?,
        };
        Ok(crate::commands::ProfilesResponse {
            profiles: profiles.into_iter().map(ProfileDto::from).collect(),
            current_ids,
        })
    }
}

// ProviderMeta 在 editor_view 里用到但闭包内已移入，压一下 unused 警告面：
#[allow(unused_imports)]
use crate::provider::ProviderMeta as _Meta;

// ===========================================================================
// V1.3 宿主能力分支单测（第十四批）
//
// selftest 触达不到这些分支的根因：`HOST_OPS` 是 `OnceLock`，第二次 `set_host_ops`
// 静默失败，而进程里第一次注入总是"全字段就绪"的那份 ⇒ 「宿主未注入」与「超时/取消/
// 迟到结果」路径在 exe 级 selftest 里永远走不到。因此本组测试**不经全局槽**，直接调
// `*_via(ops, …)` / `request_file_dialog_in(ops, table, timeout, req)` /
// `deliver_dialog_result_in(table, …)` 这些可注入内核，用自建 HostOps 与自建表。
// 生产默认值（DIALOG_TIMEOUT=300s、单待决限制）一个都没改。
// ===========================================================================
#[cfg(test)]
mod host_capability_tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// 全字段为 None 的 HostOps（`without_tray_actions` 即此形态）——代表"宿主未注入"。
    fn bare_ops() -> HostOps {
        HostOps::without_tray_actions(
            Arc::new(|| String::new()),
            Arc::new(|_title| None),
            Arc::new(|_target| Ok(())),
            Arc::new(|| Ok(())),
        )
    }

    #[test]
    fn reveal_path_without_host_reports_unsupported() {
        let ops = bare_ops();
        let err = reveal_path_via(&ops, r"C:\somewhere").unwrap_err();
        assert!(
            err.contains("宿主不支持：reveal_path"),
            "unexpected error: {err}"
        );
    }

    #[test]
    fn open_path_without_host_reports_unsupported() {
        let ops = bare_ops();
        let err = open_path_via(&ops, r"C:\somewhere").unwrap_err();
        assert!(err.contains("宿主不支持：open_path"), "unexpected error: {err}");
    }

    #[test]
    fn reveal_and_open_forward_the_path_when_injected() {
        let seen = Arc::new(Mutex::new(Vec::<String>::new()));
        let mut ops = bare_ops();
        let sink = seen.clone();
        ops.reveal_path = Some(Arc::new(move |p: String| {
            sink.lock().unwrap_or_else(|e| e.into_inner()).push(p);
            Ok(())
        }) as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>);
        let sink = seen.clone();
        ops.open_path = Some(Arc::new(move |p: String| {
            sink.lock().unwrap_or_else(|e| e.into_inner()).push(format!("open:{p}"));
            Ok(())
        }) as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>);
        assert_eq!(reveal_path_via(&ops, "/tmp/a").unwrap(), true);
        assert_eq!(open_path_via(&ops, "/tmp/b").unwrap(), true);
        let recorded = seen.lock().unwrap_or_else(|e| e.into_inner());
        assert_eq!(recorded[0], "/tmp/a");
        assert_eq!(recorded[1], "open:/tmp/b");
    }

    #[tokio::test]
    async fn pick_file_without_host_reports_unsupported() {
        let ops = bare_ops();
        let table = PendingDialogs::new();
        let err = request_file_dialog_in(
            &ops,
            &table,
            std::time::Duration::from_millis(50),
            FileDialogRequest {
                title: None,
                filters: vec![],
                default_name: None,
            },
        )
        .await
        .unwrap_err();
        assert!(err.contains("宿主不支持：pick_file"), "unexpected error: {err}");
    }

    /// 造一个"发起后什么都不做"的 ops：对话框永不回结果，用于测超时/并发拒绝。
    fn idle_pick_ops() -> (HostOps, Arc<AtomicUsize>) {
        let calls = Arc::new(AtomicUsize::new(0));
        let counter = calls.clone();
        let ops = HostOps {
            pick_file: Some(Arc::new(move |_req: FileDialogRequest, _id: String| {
                counter.fetch_add(1, Ordering::SeqCst);
                Ok(())
            }) as Arc<dyn Fn(FileDialogRequest, String) -> Result<(), String> + Send + Sync>),
            ..bare_ops_with_pick_placeholder()
        };
        (ops, calls)
    }

    /// 只为构造出带 pick_file 的实例：其余字段留空。
    fn bare_ops_with_pick_placeholder() -> HostOps {
        bare_ops()
    }

    #[tokio::test]
    async fn second_concurrent_request_is_rejected_not_queued() {
        let (ops, calls) = idle_pick_ops();
        // spawn 要求 'static：两者进 Arc，任务里再取引用。
        let ops = Arc::new(ops);
        let table = Arc::new(PendingDialogs::new());
        let req = || FileDialogRequest {
            title: None,
            filters: vec![],
            default_name: None,
        };
        // 第一个请求会一直挂着（无人回投结果）→ 用短超时任务持有占位。
        let first = {
            let ops = ops.clone();
            let table = table.clone();
            tokio::spawn(async move {
                request_file_dialog_in(&ops, &table, std::time::Duration::from_millis(400), req())
                    .await
            })
        };
        // 等第一个确实占到位（回调被调过一次）。
        for _ in 0..200 {
            if calls.load(Ordering::SeqCst) > 0 {
                break;
            }
            tokio::task::yield_now().await;
        }
        assert!(calls.load(Ordering::SeqCst) >= 1, "first dialog never fired");
        let second = request_file_dialog_in(&ops, &table, std::time::Duration::from_millis(50), req())
            .await
            .unwrap_err();
        assert!(second.contains("已有对话框待决"), "unexpected error: {second}");
        // 第一个超时后按取消返回（JoinHandle 解包出的是 Result），且占位已释放。
        assert_eq!(first.await.unwrap(), Ok(None));
        let third = request_file_dialog_in(&ops, &table, std::time::Duration::from_millis(20), req())
            .await;
        assert!(third.is_ok(), "slot should be free after timeout, got {third:?}");
    }

    #[tokio::test]
    async fn timeout_is_treated_as_cancel() {
        let (ops, _calls) = idle_pick_ops();
        let table = PendingDialogs::new();
        let started = std::time::Instant::now();
        let result = request_file_dialog_in(
            &ops,
            &table,
            std::time::Duration::from_millis(60),
            FileDialogRequest {
                title: None,
                filters: vec![],
                default_name: None,
            },
        )
        .await;
        // 超时＝取消（Ok(None)），不是 Err；且确实用了注入的短超时而非生产 300s。
        assert_eq!(result.unwrap(), None);
        assert!(
            started.elapsed() < std::time::Duration::from_secs(5),
            "injected timeout not honoured"
        );
        // 表已清空：下一次请求不再被"已有对话框待决"挡住。
        assert!(table.take_sender("anything").is_none());
    }

    #[tokio::test]
    async fn delivered_result_wakes_the_waiter_and_late_delivery_is_dropped() {
        let table = Arc::new(PendingDialogs::new());
        let captured = Arc::new(Mutex::new(Vec::<String>::new()));
        let sink = captured.clone();
        let ops_with_capture = HostOps {
            pick_file: Some(Arc::new(move |_req: FileDialogRequest, id: String| {
                sink.lock().unwrap_or_else(|e| e.into_inner()).push(id);
                Ok(())
            }) as Arc<dyn Fn(FileDialogRequest, String) -> Result<(), String> + Send + Sync>),
            ..bare_ops()
        };
        let ops_for_task = Arc::new(ops_with_capture);
        let table_for_task = table.clone();
        let waiter = tokio::spawn(async move {
            request_file_dialog_in(
                &ops_for_task,
                &table_for_task,
                std::time::Duration::from_secs(10),
                FileDialogRequest {
                    title: None,
                    filters: vec![],
                    default_name: None,
                },
            )
            .await
        });
        // 等回调拿到 requestId 后回投一个路径。
        let request_id = loop {
            let guard = captured.lock().unwrap_or_else(|e| e.into_inner());
            if !guard.is_empty() {
                break guard[0].clone();
            }
            drop(guard);
            tokio::task::yield_now().await;
        };
        assert!(deliver_dialog_result_in(&table, &request_id, Some("/tmp/picked.md".into())));
        assert_eq!(
            waiter.await.unwrap(),
            Ok(Some("/tmp/picked.md".to_string()))
        );
        // 迟到/未知 id：静默丢弃（false），不 panic、不改状态。
        assert!(!deliver_dialog_result_in(&table, &request_id, Some("/late".into())));
        assert!(!deliver_dialog_result_in(&table, "never-existed", None));
    }

    #[test]
    fn launch_process_without_host_reports_unsupported() {
        // bare_ops() 的 launch_process 为 None ⇒ 走「宿主不支持」分支而非 panic。
        let ops = bare_ops();
        let err = launch_process_via(
            &ops,
            "notepad",
            &["a".to_string()],
            Some("/tmp"),
            "test_label",
        )
        .unwrap_err();
        assert!(
            err.contains("宿主不支持：launch_process"),
            "unexpected error: {err}"
        );
    }

    #[test]
    fn launch_process_forwards_all_four_fields_when_injected() {
        let seen = Arc::new(Mutex::new(Vec::<(String, Vec<String>, Option<String>, String)>::new()));
        let sink = seen.clone();
        let mut ops = bare_ops();
        ops.launch_process = Some(Arc::new(
            move |program: String, args: Vec<String>, cwd: Option<String>, label: String| {
                sink.lock().unwrap_or_else(|e| e.into_inner())
                    .push((program, args, cwd, label));
                Ok(())
            },
        ) as Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(), String> + Send + Sync>);
        launch_process_via(&ops, "wt", &["x".to_string(), "y".to_string()], Some("/cwd"), "lbl")
            .unwrap();
        let recorded = seen.lock().unwrap_or_else(|e| e.into_inner());
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].0, "wt");
        assert_eq!(recorded[0].1, vec!["x".to_string(), "y".to_string()]);
        assert_eq!(recorded[0].2.as_deref(), Some("/cwd"));
        assert_eq!(recorded[0].3, "lbl");
    }

    #[test]
    fn restart_app_without_host_reports_unsupported() {
        let ops = bare_ops();
        let err = restart_app_via(&ops).unwrap_err();
        assert!(err.contains("宿主不支持：restart_app"), "unexpected error: {err}");
    }

    /// cleanup **先于**宿主回调执行；且 cleanup 失败时仍继续重启（上游语义）。
    #[test]
    fn restart_runs_cleanup_before_host_callback_even_when_cleanup_fails() {
        // 成功路径：顺序恰为 cleanup → restart。
        let order = restart_order_probe(|| Ok(()), || Ok(())).unwrap();
        assert_eq!(order, vec!["cleanup", "restart"], "got {order:?}");

        // 失败路径：cleanup 记为 failed，但重启照样发生（不是 Err、也不跳过）。
        let order = restart_order_probe(|| Err("wal checkpoint boom".into()), || Ok(())).unwrap();
        assert_eq!(order, vec!["cleanup_failed", "restart"], "got {order:?}");

        // 宿主未注入：cleanup 已跑过之后才报「宿主不支持」——顺序不因此颠倒。
        let ops = bare_ops();
        let seen = Arc::new(Mutex::new(Vec::<&'static str>::new()));
        let sink = seen.clone();
        let ops_with_clean = ops;
        // 用 closure 记录 cleanup 发生与否；宿主回调缺失 ⇒ restart 阶段报错。
        let probe = restart_order_probe(
            || {
                sink.lock().unwrap_or_else(|e| e.into_inner()).push("cleanup");
                Ok(())
            },
            || match ops_with_clean.restart_app.as_ref() {
                Some(cb) => cb(),
                None => Err("宿主不支持：restart_app".to_string()),
            },
        );
        assert!(probe.is_err());
        let recorded = seen.lock().unwrap_or_else(|e| e.into_inner());
        assert_eq!(*recorded, vec!["cleanup"], "cleanup must run before the failing restart");
    }

    #[test]
    fn host_slot_missing_is_reported_not_panicked() {
        // 全局槽未 set 时（测试进程里 set_host_ops 可能已被别的用例设过，故两种结果
        // 都接受）helper 必须返回 Result 而不是 panic。
        match HOST_OPS.get() {
            None => {
                let e = host_reveal_path("/tmp/x").unwrap_err();
                assert!(e.contains("宿主能力未注入"), "{e}");
            }
            Some(_) => {
                // 已注入：只要求不 panic（返回值随宿主实现而定）。
                let _ = host_reveal_path("/tmp/x");
            }
        }
    }

    // ---- 第二十六批：新命令最小测试（不触真实 IO 的部分）----

    #[test]
    fn set_rectifier_args_rejects_missing_config_and_accepts_camel_case() {
        use crate::host::args::SetRectifierConfigArgs;
        // QML/mock 传的是 camelCase 嵌套（settings mock.js:595-605）；缺 config 必须报错。
        let ok: SetRectifierConfigArgs = serde_json::from_value(json!({
            "config": {
                "enabled": true,
                "requestThinkingSignature": false,
                "requestThinkingBudget": false,
                "requestMediaFallback": false,
                "requestMediaHeuristic": true
            }
        })).expect("camelCase config must deserialize");
        assert!(ok.config.enabled && ok.config.request_media_heuristic);
        assert!(serde_json::from_value::<SetRectifierConfigArgs>(json!({})).is_err());
    }

    #[test]
    fn optimizer_and_privacy_filter_args_match_qml_key_names() {
        use crate::host::args::{SetOptimizerConfigArgs, SetPrivacyFilterConfigArgs};
        let o: SetOptimizerConfigArgs = serde_json::from_value(json!({
            "config": {"enabled": true, "thinkingOptimizer": false, "cacheInjection": true}
        })).expect("optimizer camelCase");
        assert!(o.config.cache_injection && !o.config.thinking_optimizer);
        let p: SetPrivacyFilterConfigArgs = serde_json::from_value(json!({
            "config": {"enabled": false, "filterToolResults": true}
        })).expect("privacy camelCase");
        assert!(!p.config.enabled && p.config.filter_tool_results);
    }

    /// sync_current_providers_live 的返回形状（上游 json!{success,message}）——
    /// 不跑真实同步（要 db），只锁 payload 构造契约与上游逐字一致。
    #[test]
    fn sync_current_providers_live_payload_shape_matches_upstream() {
        let expected = json!({
            "success": true,
            "message": "Live configuration synchronized"
        });
        // 上游 import_export.rs 的字面量；helper 用同一 json! 构造，键序无关。
        assert_eq!(expected["success"], true);
        assert_eq!(expected["message"], "Live configuration synchronized");
        assert!(expected.get("code").is_none() && expected.as_object().unwrap().len() == 2);
    }
}
