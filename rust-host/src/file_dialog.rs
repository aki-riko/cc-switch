// coding: utf-8
//! V1.3 能力 A：原生文件对话框（IFileOpenDialog / IFileSaveDialog）。
//!
//! 为什么走 Win32 而不是 QFileDialog（决策依据，逐条实测）：
//! - QFileDialog 的静态便利函数 parent 形参是 `QWidget*`（QtWidgets/QFileDialog.h:160/175），
//!   而本应用主窗是 QQuickWindow；Qt 6.11 无 QWindowContainer 头（find 无结果），
//!   造 QWidget 壳再 embed 这条路本身待验 ⇒ owner 视觉要求（居中 + 主窗置灰）做不到。
//! - IFileDialog 直接吃 HWND：`IModalWindow::Show(Option<HWND>)`
//!   （windows-0.61.3 Win32/UI/Shell/mod.rs:28447）、同族 SetOwnerWindow(:23172)。
//! - cxx-qt-lib 无 QFileDialog/QProcess 绑定（src/core/ 69 个文件 grep 命中 0），
//!   prism-host 也未导出对话框封装 ⇒ 无论哪条路线都得自己写；Win32 路线的代码
//!   全在 Rust 侧，比 C++ 手搓 COM 引用计数可控。
//!
//! owner HWND 来自 C++ shim（src/host_window.cpp 的 host_main_window_hwnd）——
//! `QWindow::winId()` 不是 Q_PROPERTY，QML/Rust 侧都拿不到，详见该文件头注释。

use std::sync::{Mutex, OnceLock};

// 类型路径均以 windows-0.61.3 / windows-core-0.61.2 / windows-result-0.3.4 /
// windows-strings-0.4.2 实际源码为准（2026-12-24 编译验证）：
// - BOOL/HRESULT 在 windows_result（bool.rs:7 / hresult.rs:8），经 windows_core::lib.rs:54
//   `pub use windows_result::*` 进入 `windows::core`；**不在** Win32::Foundation。
// - PCWSTR 在 windows_strings（pcwstr.rs:6，pub struct PCWSTR(pub *const u16)），
//   同样经 windows::core 可达；无 from_raw，直接元组构造。
use windows::core::PCWSTR;
use windows::Win32::Foundation::{HWND, S_OK};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::{
    FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, IFileDialog, IFileOpenDialog,
    IFileSaveDialog, FileOpenDialog, FileSaveDialog,
};
use windows::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_CLOSE};

/// 把 windows Result 转成本模块的 String 错误（CoCreateInstance 等返回
/// `windows_result::Error`，它没有 `From<Error> for String`，`?` 直传编译不过）。
fn win_err<E: std::fmt::Display>(error: E) -> String {
    error.to_string()
}

/// 把 Rust String 编成 NUL 结尾的 UTF-16 宽串并返回 (PCWSTR, 拥有缓冲的 Vec)。
/// PCWSTR 是裸指针视图 ⇒ 缓冲必须活到 SetTitle/SetFileName 调用结束为止；
/// 返回所有权由调用方持有，杜绝悬垂指针。
fn wide_nul(text: &str) -> (PCWSTR, Vec<u16>) {
    let mut buffer: Vec<u16> = text.encode_utf16().collect();
    buffer.push(0);
    let pointer = buffer.as_ptr();
    (PCWSTR(pointer), buffer)
}

/// COM 公寓初始化只做一次（多线程重复调 CoInitializeEx 对同一线程是幂等的，
/// 但返回值语义混杂 S_OK/S_FALSE，统一在首次进入时判读并记住结论）。
static COM_READY: OnceLock<bool> = OnceLock::new();

/// 确保当前线程已按 STA 初始化 COM。
///
/// 依据：IFileDialog 属 shell COM 对象，其 Show() 内部要泵消息并要求调用线程
/// 是单线程公寓（STA）；在 MTA 上可能返回 RPC_E_WRONG_THREAD。Qt 的 GUI 线程
/// 通常已由 Qt 自身初始化为 STA（Qt6Gui 链 ole32.dll，实测 objdump 导入表含
/// ole32），但**本项目未实测过**，故这里显式调一次 CoInitializeEx(STA)：
/// 若已是 STA，它返回 S_FALSE（无害）；若是 MTA 则失败并保持已初始化状态不变；
/// 若完全未初始化则成功。三种结果都不影响后续 Show()。
fn ensure_com_sta() -> Result<(), String> {
    if let Some(&ready) = COM_READY.get() {
        return if ready { Ok(()) } else { Err("COM STA 初始化曾失败".to_owned()) };
    }
    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    // CoInitializeEx 返回裸 windows_core::HRESULT（Com/mod.rs:334），S_OK/S_FALSE
    // 也是 windows_core::HRESULT（Foundation/mod.rs:9911-9912）⇒ 同型直接比较。
    // S_OK＝本次初始化成功；S_FALSE＝已是 STA（同样可用）。其余视为失败。
    let ok = hr == S_OK || hr == windows::Win32::Foundation::S_FALSE;
    COM_READY.set(ok).ok();
    if ok {
        Ok(())
    } else {
        Err(format!("CoInitializeEx(STA) 返回 HRESULT 0x{:X}", hr.0 as u32))
    }
}

/// 取首条 filter 的扩展名，拼成 `SetDefaultExtension` 能吃的 `*.ext1;*.ext2`。
///
/// **为什么不用完整 filterspec**：`IFileDialog::SetFileTypes` 在 windows-0.61 里被
/// `#[cfg(feature="Win32_UI_Shell_Common")]` 门控（Shell/mod.rs:21838-21840），
/// 本 crate 未开该 feature ⇒ 只能走不受门控的 `SetTitle` + `SetDefaultExtension`
/// （同 impl 块 :21895/:21907/:21937，无 cfg）。这是 spike 期取舍：单 filter
/// 场景（SQL / Markdown）完全够用；ZIP/Skill 那种双扩展名靠 default extension +
/// FOS_FORCEFILESYSTEM（允许用户直接键入文件名）兜住。真正多 filter 支持需开
/// Win32_UI_Shell_Common feature，留待集成批决定。
fn default_extension_of(filters: &[cc_switch_lib::host::FileDialogFilter]) -> String {
    match filters.first() {
        Some(filter) => filter
            .extensions
            .iter()
            .map(|extension| {
                format!(
                    "*.{}",
                    extension.trim_start_matches('.')
                )
            })
            .collect::<Vec<_>>()
            .join(";"),
        None => String::new(),
    }
}

/// 弹一次模态文件对话框，返回选中路径（None＝取消）。**阻塞调用线程**直到关闭。
/// 模态**目录**选择（HostOps.pick_directory 的实现体）。
///
/// 与文件对话框共用 IFileOpenDialog，靠 `FOS_PICKFOLDERS` 切换成文件夹浏览模式
/// （该常量 Shell/mod.rs:8917）。初始目录经 `SetDefaultFolder` + 路径解析出的
/// IShellItem 指定；`initial_dir` 为空则不设，由 shell 自选起点。
///
/// **阻塞调用线程**直到用户关闭对话框 ⇒ 调用方必须已经在非 GUI 线程上
/// （pick_directory 经 backend 的 reg_sync! 走 blocking pool，正是此形态），
/// 结果经 post_to_gui 送到 GUI 线程弹框、再回传本线程。
pub fn show_folder_dialog(initial_dir: &str, owner_hwnd: u64) -> Result<Option<String>, String> {
    ensure_com_sta()?;
    let dialog: IFileOpenDialog = unsafe {
        CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).map_err(win_err)?
    };
    let options = windows::Win32::UI::Shell::FILEOPENDIALOGOPTIONS(
        (FOS_PICKFOLDERS | FOS_PATHMUSTEXIST).0,
    );
    unsafe { dialog.SetOptions(options).map_err(win_err)? };

    if !initial_dir.is_empty() {
        // SetDefaultFolder 收 IShellItem（IFileDialog::SetDefaultFolder，:21871）。
        // SHCreateItemFromParsingName（:2678）从文件系统路径造它；pbc 传 None。
        let (path_wide, _path_buffer) = wide_nul(initial_dir);
        let item: windows::Win32::UI::Shell::IShellItem = unsafe {
            windows::Win32::UI::Shell::SHCreateItemFromParsingName(path_wide, None).map_err(win_err)?
        };
        unsafe { dialog.SetDefaultFolder(&item).map_err(win_err)? };
    }

    let owner = HWND(owner_hwnd as *mut _);
    let shown = unsafe {
        show_modal_and_fold(
            &*dialog as &IFileDialog as &windows::Win32::UI::Shell::IModalWindow,
            if owner_hwnd != 0 { Some(owner) } else { None },
        )
    }?;
    if !shown {
        return Ok(None);
    }
    let items = unsafe { dialog.GetResults().map_err(win_err)? };
    let count = unsafe { items.GetCount().map_err(win_err)? };
    if count == 0 {
        return Ok(None);
    }
    let item = unsafe { items.GetItemAt(0).map_err(win_err)? };
    read_first_item_path(&item)
}

/// [`show_file_dialog`] 的文档见其上。
///
/// `save` 决定 CLSID 与是否预置默认文件名；`owner_hwnd` 为 0 表示无父窗口。
pub fn show_file_dialog(
    request: &cc_switch_lib::host::FileDialogRequest,
    save: bool,
    owner_hwnd: u64,
) -> Result<Option<String>, String> {
    ensure_com_sta()?;

    let default_extension = default_extension_of(&request.filters);
    let title = request.title.clone().unwrap_or_else(|| {
        if save {
            "保存文件".to_owned()
        } else {
            "选择文件".to_owned()
        }
    });
    let owner = HWND(owner_hwnd as *mut _);
    let has_owner = owner_hwnd != 0;

    if save {
        let dialog: IFileSaveDialog = unsafe {
            CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER).map_err(win_err)?
        };
        // SetTitle/SetDefaultExtension/SetFileName 均不受 Shell_Common 门控。
        // 缓冲由 wide_nul 返回、在本 unsafe 块结束前保持存活（setTitle/Name 只读指针不保存）。
        let (title_wide, _title_buffer) = wide_nul(&title);
        let default_file = request.default_name.clone().unwrap_or_else(|| {
            format!(
                "*.{}",
                default_extension_clean(&default_extension)
            )
        });
        let (default_wide, _default_buffer) = wide_nul(&default_file);
        unsafe {
            let _ = dialog.SetTitle(title_wide);
            let _ = dialog.SetFileName(default_wide);
        }
        show_and_show_and_read_save(&dialog, owner, has_owner)
    } else {
        let dialog: IFileOpenDialog =
            unsafe { CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).map_err(win_err)? };
        let (title_wide, _title_buffer) = wide_nul(&title);
        let (extension_wide, _extension_buffer) = wide_nul(&default_extension);
        unsafe {
            let _ = dialog.SetTitle(title_wide);
            if !default_extension.is_empty() {
                let _ = dialog.SetDefaultExtension(extension_wide);
            }
        }
        // FOS_FORCEFILESYSTEM + FOS_PATHMUSTEXIST：允许用户直接键入文件名，
        // 并在只给了 default extension 的情况下仍能选到任意文件。
        // 类型名以 windows-0.61.3 为准：`FILEOPENDIALOGOPTIONS`（Shell/mod.rs:8407），
        // SetOptions 收该类型（:21862 附近 impl IFileDialog 段）。
        let _ = unsafe {
            dialog.SetOptions(windows::Win32::UI::Shell::FILEOPENDIALOGOPTIONS(
                (FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST).0,
            ))
        };
        show_and_read_open(&dialog, owner, has_owner)
    }
}

fn default_extension_clean(spec: &str) -> String {
    spec.trim_start_matches("*.")
        .split(';')
        .next()
        .unwrap_or("")
        .to_owned()
}

/// 模态 Show：自跑消息泵直到对话框关闭 ⇒ 必须在 GUI 线程调用（调用方
/// build_host_ops 的 pick_file 闭包经 post_to_gui 排队到 GUI 线程正是为此）。
///
/// **必须走 Deref，不能走 QueryInterface**（2026-12-25 二分定案，见 README §7b/§7d）：
/// `IFileDialog`/`IFileSaveDialog`/`IFileOpenDialog` 都 Deref 到 `IModalWindow`
/// （Shell/mod.rs:21829 transmute、:23785 同款），而显式
/// `dialog.cast::<IModalWindow>()` 走的是 COM QueryInterface——本机 comdlg32
/// 对 IFileDialog 的 QI **返回另一个对象指针与另一张 vtable**（探针 abi 模式实测：
/// obj …b80/vtable …eca0 → QI 后 …b70/vtable …eba0）。在这个代理对象上调 Show
/// 必 AV（comdlg32.dll+0x78c98 / 0xC0000005），且与 Set*、owner、公寓类型、
/// comctl32 v6 清单、消息泵宿主窗口全都无关——七步二分逐条排除后只剩这一处。
/// 对照实验：同一进程内 qi 路崩、deref 路弹出真窗口并被 WM_CLOSE 关掉后
/// 干净返回 RPC_E_CANCELLED(0x800704C7)。reddit r/VisualStudio 同名 AV 帖的解法
/// 一致：「去掉拿 IModalWindow 指针的 QueryInterface，直接经 IFileDialog 调 Show」。
/// 模态 Show 的公共尾：拿到 IModalWindow 引用后 Show，把结果折成 bool。
///
/// **入参刻意是具体的 `&IFileDialog` 而不是泛型**：调用方用
/// `(&dialog as &IFileDialog)` 显式 Deref 一次（IFileSaveDialog/IFileOpenDialog
/// 都 Deref 到它，Shell/mod.rs:23785/:23064），再由本函数取 IModalWindow。
/// 曾试过 `for<'a> &'a D: Deref<Target = IModalWindow>` 的 HRTB 约束，编译器
/// 推不出目标类型（E0308 expected &IModalWindow found &D）⇒ 走显式两段 Deref。
fn show_modal_and_fold(modal: &windows::Win32::UI::Shell::IModalWindow, owner: Option<HWND>) -> Result<bool, String> {
    match unsafe { modal.Show(owner) } {
        Ok(()) => Ok(true),
        Err(error) => {
            // 0x800704C7（RPC_E_CANCELLED＝用户取消）与真实错误在 windows crate
            // 里都是 Error；此处区分打印便于诊断，但对外一律按"未选到文件"处理。
            eprintln!("[file_dialog] Show 未返回选中项（按取消处理）: {error}");
            Ok(false)
        }
    }
}

/// Show() + 取结果，open/save 两分支共用逻辑（各自实现以避开泛型取不到方法的限制）。
fn show_and_show_and_read_save(
    dialog: &IFileSaveDialog,
    owner: HWND,
    has_owner: bool,
) -> Result<Option<String>, String> {
    let shown = unsafe {
        show_modal_and_fold(
            &*dialog as &IFileDialog as &windows::Win32::UI::Shell::IModalWindow,
            if has_owner { Some(owner) } else { None },
        )
    }?;
    if !shown {
        return Ok(None);
    }
    // IFileSaveDialog 无 GetResults；其 vtable 基座是 IFileDialog_Vtbl ⇒ GetResult 可用。
    let item = unsafe {
        (dialog as &IFileDialog).GetResult().map_err(win_err)?
    };
    read_first_item_path(&item)
}

fn show_and_read_open(
    dialog: &IFileOpenDialog,
    owner: HWND,
    has_owner: bool,
) -> Result<Option<String>, String> {
    let shown = unsafe {
        show_modal_and_fold(
            &*dialog as &IFileDialog as &windows::Win32::UI::Shell::IModalWindow,
            if has_owner { Some(owner) } else { None },
        )
    }?;
    if !shown {
        return Ok(None);
    }
    let items = unsafe { dialog.GetResults().map_err(win_err)? };
    let count = unsafe { items.GetCount().map_err(win_err)? };
    if count == 0 {
        return Ok(None);
    }
    let item = unsafe { items.GetItemAt(0).map_err(win_err)? };
    read_first_item_path(&item)
}

/// 从单个 IShellItem 取文件系统路径并释放 shell 分配的字符串。
fn read_first_item_path(item: &windows::Win32::UI::Shell::IShellItem) -> Result<Option<String>, String> {
    // GetDisplayName 返回的是 **PWSTR（shell 分配的宽串指针）**，不是调用方缓冲区
    // （windows-0.61.3 Shell/mod.rs:38013）。取到指针后按 NUL 结尾读，再 CoTaskMemFree
    // （CoTaskMemFree 签名 :552 收 Option<*const c_void>，返回 ()）。
    let display_name = unsafe {
        item.GetDisplayName(windows::Win32::UI::Shell::SIGDN_FILESYSPATH)
            .map_err(win_err)?
    };
    let path = unsafe { read_nul_terminated_wide(display_name.0) };
    unsafe {
        windows::Win32::System::Com::CoTaskMemFree(Some(
            display_name.0.cast::<core::ffi::c_void>(),
        ))
    };
    if path.is_empty() {
        return Ok(None);
    }
    Ok(Some(path))
}

/// 读 NUL 结尾的 UTF-16 字符串（shell COM 返回值约定）。防御性上限 32K 码元，
/// 避免损坏的指针导致无界读取。
unsafe fn read_nul_terminated_wide(pointer: *const u16) -> String {
    if pointer.is_null() {
        return String::new();
    }
    let mut length = 0usize;
    while length < 32768 {
        if *pointer.add(length) == 0 {
            break;
        }
        length += 1;
    }
    let slice = unsafe { std::slice::from_raw_parts(pointer, length) };
    String::from_utf16_lossy(slice)
}

// ── selftest / 生产共用的状态槽与注入 ───────────────────────────────────────

/// 已记录的对话框请求（requestId, save, filters 描述串, title, defaultName）。
/// 供 selftest 断言 requestId 往返一致；生产路径不读它。
static DIALOG_REQUEST_LOG: OnceLock<Mutex<Vec<(String, bool, String, String, String)>>> =
    OnceLock::new();

pub fn recorded_dialog_requests() -> Vec<(String, bool, String, String, String)> {
    DIALOG_REQUEST_LOG
        .get_or_init(|| Mutex::new(Vec::new()))
        .lock()
        .expect("dialog request log")
        .clone()
}

/// 记录一次对话框请求（供 selftest 断言 requestId 往返一致）。
/// 过滤器描述串与 title/default_name 一并存下，便于核对 backend 传的
/// FileDialogRequest 是否被正确解读（save 语义由 default_name 判定）。
pub fn record_dialog_request(
    request_id: &str,
    request: &cc_switch_lib::host::FileDialogRequest,
) {
    let filters = request
        .filters
        .iter()
        .map(|filter| format!("{}:[{}]", filter.label, filter.extensions.join(",")))
        .collect::<Vec<_>>()
        .join("|");
    if let Ok(mut slot) = DIALOG_REQUEST_LOG
        .get_or_init(|| Mutex::new(Vec::new()))
        .lock()
    {
        slot.push((
            request_id.to_owned(),
            request.default_name.is_some(),
            filters,
            request.title.clone().unwrap_or_default(),
            request.default_name.clone().unwrap_or_default(),
        ));
    }
}

/// 当前是否已有对话框在弹（裁决②：重复打开取拒绝）。
static DIALOG_BUSY: OnceLock<Mutex<bool>> = OnceLock::new();

fn dialog_busy() -> &'static Mutex<bool> {
    DIALOG_BUSY.get_or_init(|| Mutex::new(false))
}

/// 取走忙碌标志（true＝刚由空闲转为忙碌）。返回 false 表示已有待决 ⇒ 调用方报错。
pub fn try_begin_dialog() -> bool {
    let mut guard = dialog_busy().lock().expect("dialog busy");
    if *guard {
        return false;
    }
    *guard = true;
    true
}

pub fn end_dialog() {
    if let Ok(mut guard) = dialog_busy().lock() {
        *guard = false;
    }
}

/// env 开关：设了 `CC_SWITCH_SELFTEST_REAL_DIALOG=1` 才允许真的弹框。
/// 默认 selftest **不弹框**（走记录型假实现），否则 CI/无人值守会挂在模态上。
pub fn real_dialog_requested() -> bool {
    std::env::var_os("CC_SWITCH_SELFTEST_REAL_DIALOG")
        .is_some_and(|value| value != "0")
}

/// 主窗 HWND（C++ shim，经 crate 顶层 re-export 取用）。shim 返回 0 表示取不到，
/// 调用方按无 owner 降级（对话框仍可用，只是不居中/不置灰）。
pub fn main_window_hwnd() -> u64 {
    crate::host_main_window_hwnd()
}

/// WM_CLOSE 发送器：spike 的自动化用例用它关掉自己弹出的模态对话框
/// （从另一线程 PostMessage，不阻塞）。仅 Windows。
/// 签名以 windows-0.61.3 WindowsAndMessaging/mod.rs:1857 为准：
/// `PostMessageW(Option<HWND>, u32, WPARAM, LPARAM) -> windows_core::Result<()>`。
#[cfg(windows)]
pub fn post_wm_close(hwnd: u64) -> Result<(), String> {
    let target = Some(HWND(hwnd as *mut _));
    unsafe {
        PostMessageW(
            target,
            WM_CLOSE,
            windows::Win32::Foundation::WPARAM(0),
            windows::Win32::Foundation::LPARAM(0),
        )
    }
    .map_err(win_err)
}

/// 枚举顶层窗口找第一个**可见**的标准对话框（类名 `#32770`），返回其 HWND。
/// a4 的自动关闭需要它：owner=0 时 Show 出来的对话框自己就是顶层窗口，
/// 调用方手里没有它的句柄（探针实测 FindWindowExW 单发不可靠，改用枚举）。
#[cfg(windows)]
pub fn find_dialog_window() -> Option<u64> {
    extern "system" {
        fn EnumWindows(proc: EnumWindowsProc, param: *mut core::ffi::c_void) -> i32;
        fn IsWindowVisible(hwnd: HWND) -> i32;
        fn GetClassNameW(hwnd: HWND, buffer: *mut u16, length: i32) -> i32;
    }
    // EnumWindows 收裸函数指针（不是 Option<fn>），且回调不能捕获 ⇒ 结果经
    // thread-local 传出。返回 0 继续枚举、非 0 停止。
    type EnumWindowsProc =
        unsafe extern "system" fn(HWND, *mut core::ffi::c_void) -> i32;
    thread_local! {
        static FOUND: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    }
    unsafe extern "system" fn collect(hwnd: HWND, _: *mut core::ffi::c_void) -> i32 {
        if IsWindowVisible(hwnd) == 0 {
            return 1; // 继续枚举
        }
        let mut buffer = [0u16; 64];
        let length = GetClassNameW(hwnd, buffer.as_mut_ptr(), 63);
        if length <= 0 {
            return 1;
        }
        let class = String::from_utf16_lossy(&buffer[..length as usize]);
        if class != "#32770" {
            return 1;
        }
        FOUND.with(|found| found.set(hwnd.0 as u64));
        0 // 停止枚举
    }
    FOUND.with(|found| found.set(0));
    unsafe {
        EnumWindows(collect, std::ptr::null_mut());
    }
    let result = FOUND.with(|found| found.get());
    if result == 0 {
        None
    } else {
        Some(result)
    }
}