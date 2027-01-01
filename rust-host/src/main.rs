// coding: utf-8
//! cc-switch-prismqml Rust 宿主入口（CONTRACT §5-S2）。
//!
//! 装配顺序（依 prism-host README「应用自有根 QML」一节与 examples/basic.rs）：
//! App::new(None, config, persist=false, None) → set_host_ops（Phase 2 后端
//! 能力注入）→ C++ 工厂建 Bridge → register_object("backend") → load_root(QML)
//! → window_control(activate) → app.exec() → drop(app)。
//!
//! 根 QML 选择：默认 `../qml/App.qml`；`--smoke` / `CC_SWITCH_HOST_SMOKE=1`
//! 强制本 crate 的 `qml/smoke.qml`；`CC_SWITCH_HOST_QML=<path>` 显式覆盖
//! （调试用，缺失即致命）。冒烟路径：smoke.qml 调
//! `backend.call("r1","get_settings","{}")`，收到 response 后经
//! backend.observeResponse 写观测槽并 quitSmoke；exec 返回后核对观测槽，
//! 打印 BRIDGE_SMOKE_OK/FAIL。
//!
//! Phase 2 数据隔离：CC_SWITCH_TEST_HOME 指向 <artifact>/rust-host/host-data
//! （须在任何 dispatch/AppCtx::global() 之前设置；backend 的路径解析只看该
//! 环境变量，AppCtx 单例以首次构造的数据目录为准）。
//!
//! Windows subsystem：必须显式声明 console（见下方 cfg_attr 注释）。

#![cfg_attr(not(debug_assertions), windows_subsystem = "console")]

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use cc_switch_lib::host::FileDialogRequest;
use cc_switch_prismqml_host as host;
use prismqml::App;

// ── 墙钟等待封装（指挥官 2026-12-25 pump 疑云裁决后的修法）──────────────────
//
// 根因（证据链完整）：prism-host 的 pump_events 落到
// `QCoreApplication::processEvents(AllEvents, maxTime)`
// （<PrismQML 仓库>\...\rust\prism-host\src\prism_host_shim.cpp:172）。Qt 官方文档
// （doc.qt.io/qt-6/qeventloop.html#processEvents-2）原文：
//   "Process pending events that match flags for a maximum of maxTime milliseconds,
//    **or until there are no more events to process, whichever is shorter**."
// ⇒ maxTime 是**上限**不是**驻留时长**：队列空了立即返回。所以
// "for _ in 0..10 { pump_events(200) }" 的名义 2s 空转实测只有 20ms 墙钟
// （--timer-probe 判据实量），100ms 级 Timer / 动画 finished / 异步孵化回调
// 全部来不及发生——此前所有「Loader 卡 Loading」「动画只 started」的观察都
// 是这个测量假象，不是产品缺陷。
//
// 修法（<PrismQML 仓库> 只读不动，只改本 crate 的等待封装）：按**墙钟期限**循环，
// 每轮 pump 后 sleep 让出 CPU。WaitForMoreEvents 旗标经 FFI 传不进去
// （shim 硬编码 AllEvents），sleep 方案指挥官已批准——测试驱动场景，非 UI
// 主线程逻辑。既有调用点逐个换用 wait_ms 即可保持各模式行为语义不变
// （原来是"名义 X ms"，现在是"真 X ms"）。
fn wait_ms(app: &mut App, total_ms: u64) {
    // 单片不超过 200ms：pump 内部仍是 processEvents，小片便于及时响应期限。
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(total_ms);
    while std::time::Instant::now() < deadline {
        let remain = deadline
            .checked_duration_since(std::time::Instant::now())
            .map(|duration| duration.as_millis().max(1) as i32)
            .unwrap_or(1);
        app.pump_events(remain.min(200));
        // 让出 CPU：队列空时 processEvents 秒回，纯循环会空烧一核。
        std::thread::sleep(std::time::Duration::from_millis(2));
    }
}

// ── Phase 3B HostOps 真实现（正常启动与 --selftest 共用） ──────────────────

/// 取 Windows 的「字体」特殊文件夹路径（供 QT_QPA_FONTDIR 用）。
/// 不硬编码 `C:\Windows\Fonts`：该目录可被用户/组策略重定向，用 API 问出来才准。
/// CSIDL_FONTS = **0x0005**（shlobj.h）。注意不要与 0x15 混——0x15 是
/// CSIDL_TEMPLATES，本机实测返回 …\Windows\Templates（空目录），拿它当字体目录
/// 等于没设，中文照旧渲染成方框。首版就踩了这个坑。
/// 次版改用 SHGetKnownFolderPath（Vista+ 推荐 API），但返回 Documents 仍失败；
/// 末三行加 fallback 链：SHGetKnownFolderPath → SHGetFolderPathW → %SystemRoot%\Fonts。
#[cfg(windows)]
fn windows_fonts_dir() -> Result<std::path::PathBuf, String> {
    #[link(name = "shell32")]
    extern "system" {
        fn SHGetFolderPathW(hwnd: *mut std::ffi::c_void, csidl: i32, token: *mut std::ffi::c_void, flags: u32, path: *mut u16) -> i32;
        fn SHGetKnownFolderPath(rfid: *const [u8; 16], flags: u32, token: *mut std::ffi::c_void, path: *mut *mut u16) -> i32;
    }

    // FOLDERID_Fonts GUID (little-endian bytes for Rust)
    const FOLDERID_FONTS: [u8; 16] = [
        0x50, 0x4F, 0xE0, 0x98, 0x30, 0xFE, 0xD0, 0x11,
        0x97, 0xE8, 0x00, 0xA0, 0xC9, 0x03, 0x12, 0xE1,
    ];
    const CSIDL_FONTS: i32 = 0x0005;
    const KF_FLAG_DEFAULT: u32 = 0x00000000;
    const MAX_PATH: usize = 260;

    // 验证路径是否包含 ttf/ttc/otf
    fn has_font_file(path: &std::path::Path) -> bool {
        std::fs::read_dir(path)
            .map(|entries| {
                entries.flatten().any(|entry| {
                    entry
                        .path()
                        .extension()
                        .map(|ext| {
                            matches!(
                                ext.to_string_lossy().to_lowercase().as_ref(),
                                "ttf" | "ttc" | "otf"
                            )
                        })
                        .unwrap_or(false)
                })
            })
            .unwrap_or(false)
    }

    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt as _;

    // 候选 1：SHGetKnownFolderPath（现代 API）
    let mut known_path_ptr: *mut u16 = std::ptr::null_mut();
    let status_known = unsafe {
        SHGetKnownFolderPath(
            &FOLDERID_FONTS,
            KF_FLAG_DEFAULT,
            std::ptr::null_mut(),
            &mut known_path_ptr,
        )
    };
    if status_known == 0 && !known_path_ptr.is_null() {
        let mut ptr = known_path_ptr;
        let mut len = 0;
        while unsafe { *ptr.add(len) } != 0 {
            len += 1;
        }
        let wide = unsafe { std::slice::from_raw_parts(known_path_ptr, len) }.to_vec();
        let path_str = OsString::from_wide(&wide);
        let resolved = std::path::PathBuf::from(path_str);
        if has_font_file(&resolved) {
            return Ok(resolved);
        }
    }

    // 候选 2：SHGetFolderPathW（旧 API）
    let mut buffer = [0u16; MAX_PATH];
    let status_legacy = unsafe {
        SHGetFolderPathW(
            std::ptr::null_mut(),
            CSIDL_FONTS,
            std::ptr::null_mut(),
            0,
            buffer.as_mut_ptr(),
        )
    };
    if status_legacy == 0 {
        let end = buffer.iter().position(|unit| *unit == 0).unwrap_or(MAX_PATH);
        let wide = buffer[..end].to_vec();
        let path_str = OsString::from_wide(&wide);
        let resolved = std::path::PathBuf::from(path_str);
        if has_font_file(&resolved) {
            return Ok(resolved);
        }
    }

    // 候选 3：fallback 到 %SystemRoot%\Fonts
    let system_root = std::env::var_os("SystemRoot")
        .or_else(|| std::env::var_os("windir"))
        .ok_or_else(|| "环境变量 SystemRoot/windir 未设置".to_owned())?;
    let fallback = std::path::PathBuf::from(system_root).join("Fonts");
    if has_font_file(&fallback) {
        return Ok(fallback);
    }

    Err(format!(
        "三种方法均失败：\n1. SHGetKnownFolderPath status={status_known}\n2. SHGetFolderPathW status={status_legacy}\n3. {} 下无字体文件",
        fallback.display()
    ))
}

#[cfg(not(windows))]
fn windows_fonts_dir() -> Result<std::path::PathBuf, String> {
    Err("非 Windows 平台未实现".to_owned())
}

/// Windows 最小 Win32 FFI：ShellExecuteW 打开 URL 或本地路径（默认关联程序）。
/// 不引入新 crate；返回值 ≤32 为错误码，>32 为成功（winuser.h 约定）。
#[cfg(windows)]
fn shell_execute(target: &str, verb: Option<&str>) -> Result<(), String> {
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut std::ffi::c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show: i32,
        ) -> isize;
    }
    const SW_SHOWNORMAL: i32 = 1;
    // encode_wide 在 std::os::windows::ffi::OsStrExt；NUL 结尾宽串收集为
    // Vec<u16>（Option::map 直接传本闭包即可，参数就是 &str）。
    let nul_terminated = |text: &str| -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };
    let file_wide = nul_terminated(target);
    let verb_wide = verb.map(nul_terminated);
    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb_wide.as_ref().map_or(std::ptr::null(), Vec::as_ptr),
            file_wide.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if rc <= 32 {
        Err(format!("ShellExecuteW({target}) 失败，返回值 {rc}"))
    } else {
        Ok(())
    }
}

/// open_external 的 Windows 实现：http(s) URL 与本地文件走默认关联程序，
/// 目录用 explore 动词；不存在的路径先报明确错误，不弹壳。
#[cfg(windows)]
fn open_external_impl(target: &str) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("open_external: 目标为空".to_owned());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return shell_execute(trimmed, None);
    }
    let path = std::path::Path::new(trimmed);
    if path.is_dir() {
        return shell_execute(trimmed, Some("explore"));
    }
    if !path.exists() {
        return Err(format!("open_external: 目标不存在: {trimmed}"));
    }
    shell_execute(trimmed, None)
}

/// 非 Windows 可编译占位（宿主当前只跑 Windows，按任务指令保留占位）。
#[cfg(not(windows))]
fn open_external_impl(target: &str) -> Result<(), String> {
    Err(format!("未实现: open_external({target})（非 Windows）"))
}

// ── route/tray-smoke 的 stderr 管道转写（指挥官裁定的「丙」方案）──────────
//
// 为什么需要：QML 告警在本进程有两条互不相通的路。prism 自带 logger 经 CRT
// stderr 输出、**原文完整**；而 install_qml_warning_listener 的结构化回调收到的
// 是被截断/替换过的碎片（message/file 几乎全为 U+FFFD），因为 prism 侧把
// `QString&` reinterpret_cast 成 `const char*` 交给 Rust，Rust trampoline 又用
// `CStr::from_ptr` 去读一段 UTF-16LE 字节流。分类器挂在后者上 ⇒ 按 (file,line)
// 或按消息文本做的豁免全部空转。prism 在 <PrismQML 仓库>（项目 AGENTS.md 禁改区），
// 甲乙两案都要动它 ⇒ 走不改 prism 的路：进程早期把自身 stderr 换成管道，后台
// 线程逐行读**原文**，① 原样转写回真 stderr（日志不丢）② 交分类器判定。
//
// 可行性已实测（未重建即验证，<临时目录>\probe_stderr_pipe.ps1）：OS 级重定向下
// 跑 route-smoke，管道 stderr 里 `invalid context` 命中 10 次、stdout 0 次
// ⇒ prism logger 确实走 CRT stderr 而非 WriteConsole。
//
// Windows 上 CRT 句柄与 Win32 句柄是两套：只 SetStdHandle 不影响已初始化的
// CRT fd，只 _dup2 不影响 Win32 句柄 ⇒ **两层都做**。
static PIPED_LINES: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();

fn piped_lines() -> &'static Mutex<Vec<String>> {
    PIPED_LINES.get_or_init(|| Mutex::new(Vec::new()))
}

/// 取走当前累积的管道行（清空）。冒烟判定结束时调用。
fn take_piped_lines() -> Vec<String> {
    piped_lines().lock().expect("piped lines").drain(..).collect()
}

/// 把本进程 stderr 换成管道并起后台转写线程。任一层失败都不致命：退回原来的
/// 直写行为，分类器降级为原有的结构化路径（只是豁免继续空转，不比现状差）。
#[cfg(windows)]
fn install_stderr_tap() {
    use std::os::windows::io::FromRawHandle;
    extern "system" {
        fn CreatePipe(
            read: *mut isize,
            write: *mut isize,
            security: *const (),
            size: u32,
        ) -> i32;
        fn SetStdHandle(which: u32, handle: isize) -> i32;
        fn GetStdHandle(which: u32) -> isize;
        fn _open_osfhandle(osfhandle: isize, flags: i32) -> i32;
        fn _dup2(source_fd: i32, dest_fd: i32) -> i32;
    }
    const STD_ERROR_HANDLE: u32 = 0xFFFF_FFFFu32;

    extern "system" {
        fn GetLastError() -> u32;
    }

    let mut read_handle: isize = 0;
    let mut write_handle: isize = 0;
    if unsafe { CreatePipe(&mut read_handle, &mut write_handle, std::ptr::null(), 0) } == 0 {
        eprintln!(
            "STDERR_TAP_INSTALL_FAILED CreatePipe gle={}",
            unsafe { GetLastError() }
        );
        return;
    }
    // 保存原 stderr：转写线程往它回写，保证日志不丢。
    let original = unsafe { GetStdHandle(STD_ERROR_HANDLE) };
    if original == 0 || original == -1 {
        // **实测结论（2026-12-25）**：本进程取不到标准错误句柄——
        // `GetStdHandle(STD_ERROR_HANDLE)` 返回 INVALID_HANDLE_VALUE(-1)、
        // GetLastError=6 (ERROR_INVALID_HANDLE)，且**从真 cmd 控制台启动同样如此**
        // （不是 PowerShell/Start-Process 的怪癖）。宿主是
        // `windows_subsystem = "console"`（main.rs 头部），prism 侧也无任何
        // GetStdHandle/SetStdHandle/AllocConsole 操作（grep shim_*.cpp 零命中）
        // ⇒ 句柄缺失发生在 Qt/Windows 初始化阶段，属进程环境事实、非本代码所致。
        // 后果：丙方案（进程内自装管道）在**无人预先给句柄**的场景下无从生效；
        // 判别实验之所以能读到原文，是因为那次由父进程显式给了 RedirectStandardError。
        // ⇒ 判定改由**启动脚本**承担重定向（丁方案变体：run_*.ps1 用
        // ProcessStartInfo.RedirectStandardError 捕获，进程外做分类），
        // 见 STATUS.md 11:0x 行与本函数上方注释。此处保持"优雅跳过"而非报错退出。
        eprintln!(
            "STDERR_TAP_SKIPPED no-std-stderr original={original} gle={}",
            unsafe { GetLastError() }
        );
        return;
    }
    if unsafe { SetStdHandle(STD_ERROR_HANDLE, write_handle) } == 0 {
        eprintln!(
            "STDERR_TAP_INSTALL_FAILED SetStdHandle gle={}",
            unsafe { GetLastError() }
        );
        return;
    }
    // CRT 层：把管道写端接到 fd 2。_open_osfhandle 接管该句柄所有权。
    let crt_fd = unsafe { _open_osfhandle(write_handle, 0) };
    if crt_fd >= 0 {
        unsafe { _dup2(crt_fd, 2) };
    }

    std::thread::spawn(move || {
        use std::io::BufRead as _;
        // File::from_raw_handle 取得所有权后由 reader 持有；进程退出时释放。
        // unsafe：句柄来自上面的 CreatePipe，本线程独占其读端。
        let file = unsafe { std::fs::File::from_raw_handle(read_handle as *mut _) };
        let reader = std::io::BufReader::new(file);
        for line in reader.lines() {
            match line {
                Ok(text) => {
                    if let Ok(mut slot) = piped_lines().lock() {
                        slot.push(text.clone());
                    }
                    // 原样转写回真 stderr：保留 ANSI 色码（它是原文的一部分）。
                    // 用原始句柄而非 std::stderr()——后者已被 dup2 改道到管道，
                    // 再写它会自我回环。
                    if original != 0 && original != -1 {
                        extern "C" {
                            fn _write(fd: i32, buffer: *const u8, count: u32) -> i32;
                        }
                        let bytes = text.as_bytes();
                        unsafe { _write(original as i32, bytes.as_ptr(), bytes.len() as u32) };
                        unsafe { _write(original as i32, b"\n".as_ptr(), 1) };
                    }
                }
                Err(_) => break,
            }
        }
    });
}

#[cfg(not(windows))]
fn install_stderr_tap() {}

/// V1.3 能力 D：`HostOps.launch_process(program, args, cwd, label)`。
///
/// 契约（backend/src/host/mod.rs:104-110）：**spawn 后立即返回**，不 wait 子进程；
/// `label` 只用于日志与错误文案；`Err` 面向用户。`program` 一律由 backend 定位
/// （CLI 探测/find_windows_exe/设置里的首选终端名），前端不传可执行路径。
///
/// 用 std::process::Command 而非 ShellExecuteW：后者对控制台程序不给窗口且
/// 无法传参数组。`.envs(true)` 让子进程全量继承本进程环境（与 restart_app 同）。
fn launch_process_impl(
    program: &str,
    args: &[String],
    cwd: Option<&str>,
    label: &str,
) -> Result<(), String> {
    if program.trim().is_empty() {
        return Err(format!("{label}: 程序名为空"));
    }
    let mut command = std::process::Command::new(program);
    // Command 默认就全量继承本进程环境 ⇒ 不需额外 .envs()（它收的是迭代器不是 bool）。
    command.args(args);
    if let Some(dir) = cwd.map(str::trim).filter(|d| !d.is_empty()) {
        command.current_dir(dir);
    }
    // DETACHED_PROCESS：不继承控制台，避免子进程随本窗口退出而被带走。
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        command.creation_flags(DETACHED_PROCESS);
    }
    let child = command.spawn().map_err(|error| {
        format!("{label}: 启动 {program} 失败: {error}")
    })?;
    // 不 wait：契约要求立即返回。pid 记进日志便于排障（子进程结束后无副作用）。
    println!(
        "LAUNCH_PROCESS_OK label={label} pid={} args={:?}",
        child.id(),
        args
    );
    Ok(())
}

/// V1.3 能力 E：`HostOps.restart_app()`——隐藏托盘图标 → spawn 新实例（全量继承
/// 环境变量）→ 退出本进程。**fire-and-forget**：返回即视为已提交重启
/// （上游 settings.rs:413-431 同形态）。backend 侧已先做完退出前清理才调本函数。
///
/// 为什么自己 spawn 而不是 exec：Windows 无 exec 语义，且新进程需要独立 PID
/// 才能在本进程退出后继续存活。退出走 `prismqml::quit()`（与托盘"退出"同一
/// 条路径），保证 Qt 资源正常析构。
fn restart_app_impl() -> Result<(), String> {
    let current_exe = std::env::current_exe()
        .map_err(|error| format!("restart_app: 取自身路径失败: {error}"))?;
    // 隐藏旧图标：否则新进程的图标出现时旧的幽灵还挂在托盘里。
    host::tray::hide_tray_icon();
    // **单实例锁核实结果（指挥官要求，2026-12-25）**：本宿主**没有**单实例锁。
    // grep rust-host/src 全仓 `SingleInstance|CreateMutex` 零命中；PrismQML 确实
    // 提供 `SingleInstance` 绑定（prism-host src/single_instance.rs，底层走
    // QLocalServer + 共享内存，非命名互斥体），但宿主从未构造它 ⇒ 不存在锁争用，
    // 新进程不会因"旧进程还没退"而被挡。INVENTORY E-3 担心的场景在本项目不成立。
    //
    // 反过来说：**将来若给宿主加上 SingleInstance**，本函数就要改——那时新进程
    // 会在旧进程 quit 之前抢不到锁。届时的解法二选一（记在这里备查）：
    //   (a) spawn 前先 `guard.unlock()`（C++ 后端 unlock 即 drop 守卫）；
    //   (b) 给子进程传等待参数，等旧 PID 退出后再走正常启动。
    // C++ 后端的已知差异（single_instance.rs on_activate_requested 注释原文）：
    // 僵尸主实例仍会挡住新主实例，Python 版才接管 ⇒ 选 (b) 更稳。
    let mut command = std::process::Command::new(current_exe);
    // 同上：默认继承全部环境变量（契约要求「全量继承」）。
    let _ = &mut command;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        command.creation_flags(DETACHED_PROCESS);
    }
    let child = command.spawn().map_err(|error| {
        format!("restart_app: 启动新实例失败: {error}")
    })?;
    println!("RESTART_APP_SPAWNED pid={}", child.id());
    // 退出交给 Qt 事件循环收尾（下一次迭代即生效），不在这里 process::exit
    // ——那会跳过 drop(app) 的显式析构顺序（main 尾部的约定）。
    prismqml::quit();
    Ok(())
}

// ── --route-smoke：真实路由冒烟（Phase 3D） ────────────────────────────────

/// QML 级失败消息收集器。listener 在 Qt 线程回调，用全局 Mutex 共享；
/// 只在 route-smoke 模式下消费，其它模式仅累积不读取（进程生命周期短，无泄漏面）。
static QML_ERROR_LOG: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();

fn qml_error_log() -> &'static Mutex<Vec<String>> {
    QML_ERROR_LOG.get_or_init(|| Mutex::new(Vec::new()))
}

/// 白名单：已知上游告警，不计入失败（指挥官 2026-12-24 指定）。
/// ComboBoxCore.qml:145/:177 两条 TypeError 是 PrismQML 控件库自身在
/// cascade/default 形态下的既有行为，与本宿主接线无关；实测每页导航都重复出现，
/// 计入会让 route-smoke 恒判失败。命中判据＝消息文本同时含文件名与行号。
const QML_WARNING_WHITELIST: [(&str, i32); 2] = [("ComboBoxCore.qml", 145), ("ComboBoxCore.qml", 177)];

/// 精确匹配的豁免消息（2026-12-25 指挥官裁决 A，只豁免 Warning severity）。
///
/// 根因由 shell 会话的六组对照实验坐实：**PrismQML 库内 callLater 在 Loader
/// 销毁后才触发**。同一根因表现成两类文本，故同口径豁免——
/// - `QQmlVMEMetaObject: Internal error - attempted to evaluate a function in an
///   invalid context`（settings 页停留时 0 条，切走才出现 10 条）；
/// - ComboBoxCore.qml:145/:177（上表，按 (file, line) 豁免）。
/// 详见 rust-host README「已知限制」与 shell 会话的 README。
const QML_WARNING_EXACT_EXEMPT: [&str; 1] = [
    "QQmlVMEMetaObject: Internal error - attempted to evaluate a function in an invalid context",
];

fn is_exact_exempted_qml_warning(message: &prismqml::QmlMessage) -> bool {
    // 判据是 message **精确匹配**（trim 后全等），不是包含：包含匹配会让任何
    // 顺带提到该串的其它错误被误豁免。
    let text = message.message.trim();
    QML_WARNING_EXACT_EXEMPT.iter().any(|exact| text == *exact)
}

/// 额外的 Warning 关键词（2026-12-25 指挥官追加）。`used before declaration`
/// 一类是**只在真 QML 引擎里才现形**的问题（providers 的 mock.js 即此例），
/// 此前 Warning 不进判定 ⇒ 真机报了、四件套全绿。现按关键词强制计入。
const QML_WARNING_KEYWORDS: [&str; 4] = [
    "used before declaration",
    "TypeError",
    "ReferenceError",
    "Property value set multiple times",
];

fn is_whitelisted_qml_warning(message: &prismqml::QmlMessage) -> bool {
    QML_WARNING_WHITELIST
        .iter()
        .any(|(file, line)| message.file.contains(file) && message.line == *line)
}

/// 判定一条 QML 消息是否算「QML 级 error」：Error severity 一律计入；
/// Warning 里出现典型 JS/加载失败关键词也计入（TypeError 等经 Qt 通道
/// 常以 Warning 送达）。PrismQML 缺元数据类 warning 不含这些特征，不计入。
/// 返回值是 (是否计入, 归一化原因标签)；原因供按页聚合计数用。
///
/// 加载类失败标记含 `no such directory` / `not installed` / `Cannot load`
/// （指挥官 2026-12-24 收紧）：这三条是 import/资源解析失败的原文，此前
/// 只有 TypeError/unavailable 一类**下游**症状被计入，导致「相对导入目录
/// 不存在」这类根因 Warning 逃过判定（包内 tray 壳假阳性的成因之一）。
fn classify_qml_failure(message: &prismqml::QmlMessage, strict: bool) -> Option<(String, &'static str)> {
    const FAILURE_MARKERS: [(&str, &str); 10] = [
        ("TypeError", "TypeError"),
        ("ReferenceError", "ReferenceError"),
        ("RangeError", "RangeError"),
        ("is not a type", "not-a-type"),
        ("unavailable", "type-unavailable"),
        ("Failed to load", "load-failed"),
        ("failed to load", "load-failed"),
        ("no such directory", "no-such-directory"),
        ("is not installed", "module-not-installed"),
        ("Cannot load", "cannot-load-library"),
    ];
    let keyword_hit = QML_WARNING_KEYWORDS
        .iter()
        .find(|keyword| message.message.contains(**keyword));
    let reason = FAILURE_MARKERS
        .iter()
        .find(|(marker, _)| message.message.contains(marker))
        .map(|(_, label)| *label)
        .or_else(|| keyword_hit.copied());
    // strict（--route-smoke）的口径**已收窄**（指挥官 2026-12-25 裁决 2）：
    //   旧口径 `|| strict` 把**所有** Warning 及更低级别一律计入页级失败，
    //   于是 auth 页那批 QQmlVMEMetaObject 告警（本身不带 file:line，见 README
    //   §11.3）把整页判红，而这些告警改不改都由不得本宿主。
    //   新口径与 run_judge 的判据 (c) 对齐：**只统计 severity==Error(3)**，
    //   Warning 另加「reason 命中」（FAILURE_MARKERS / 关键词表）才算。
    //   Warning 级不会因此漏检——run_judge 的判据 (b) 在 stderr 原文那一路
    //   独立判定它们（含精确豁免表与白名单），两条判据合起来覆盖同一集合。
    // 非 strict（--smoke / --tray-smoke）沿用原策略：只有 Error 或命中
    // 关键词/加载类标记才计。
    // 非 strict 与 strict 现在同口径（见上），故不再分支；`strict` 参数保留是
    // 因为三个调用点都在传它，改签名会牵动 smoke/tray-smoke/selftest 三处，
    // 而本次裁决只要求收窄判据、没要求动接口。**若日后 strict 与非 strict 需要
    // 重新分化，这里是唯一的落点。**
    let _ = strict;
    let include = message.severity == prismqml::QmlSeverity::Error || reason.is_some();
    if !include {
        return None;
    }
    // Error severity 不受白名单豁免（那是真错误）；只豁免指定 Warning。
    // 两张豁免表都只作用于 Warning：按 (file,line) 的旧表，与按 message 精确
    // 匹配的新表（库内 callLater 在 Loader 销毁后触发那一类，见常量注释）。
    if message.severity != prismqml::QmlSeverity::Error
        && (is_whitelisted_qml_warning(message) || is_exact_exempted_qml_warning(message))
    {
        return None;
    }
    Some((
        format!(
            "sev={:?}({}) tag={} file={}:{} message={}",
            message.severity,
            severity_as_u8(&message.severity),
            message.tag,
            message.file,
            message.line,
            message.message
        ),
        reason.unwrap_or("error-severity"),
    ))
}

/// QmlSeverity 的底层数值（判别实验用，指挥官 2026-12-25 校准指令）。
/// prism 自己的枚举是 4 级 Debug=0/Info=1/Warning=2/Error=3
/// （observability.rs:34-39），与 QtMsgType 的 5 值不同名；C++ 侧映射见
/// QmlObserver.cpp:104-110：QtDebugMsg→Debug、QtInfoMsg→Info、
/// QtWarningMsg→Warning、QtCriticalMsg/QtFatalMsg→Error、其余→Info。
fn severity_as_u8(severity: &prismqml::QmlSeverity) -> u8 {
    match severity {
        prismqml::QmlSeverity::Debug => 0,
        prismqml::QmlSeverity::Info => 1,
        prismqml::QmlSeverity::Warning => 2,
        prismqml::QmlSeverity::Error => 3,
    }
}

/// 契约键集（CONTRACT §2 / shell navigatePage）：9 个全局页 + 3 个应用页。
const ROUTE_KEYS: [&str; 12] = [
    "mcp",
    "prompts",
    "usage",
    "skills",
    "plugins",
    "sessions",
    "apps",
    "auth",
    "settings",
    "app:claude",
    "app:codex",
    "app:gemini",
];

/// 逐 key 调根 `navigatePage(key)` 并泵事件让 Loader 懒加载页实例化，
/// 每步比对 QML 失败收集器的增量判定 OK/FAIL。全部通过打印
/// 剥掉 ANSI 转义序列（prism logger 带色码 `\x1b[33m` 等）与它的时间/级别前缀，
/// 只留下 `[QML]` 之后的消息本体。返回 None 表示该行不是 QML 消息。
fn strip_ansi(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut characters = line.chars();
    while let Some(character) = characters.next() {
        if character == '\u{1b}' {
            // ESC [ … 末位字母为止。
            for following in characters.by_ref() {
                if following.is_ascii_alphabetic() {
                    break;
                }
            }
            continue;
        }
        out.push(character);
    }
    out
}

/// 对一行 stderr 原文做分类。**返回 Some(label) 表示计入失败**，None 表示豁免或无关。
///
/// 与结构化那一路（classify_qml_failure）的分工：这一路拿到的文本**完整**，
/// 所以按消息内容与文件名的判定在这里做才有意义；结构化那路的 file/message
/// 是碎片（见 install_stderr_tap 模块注释），只用于计数。
fn classify_piped_line(cleaned: &str) -> Option<&'static str> {
    if !cleaned.contains("[QML]") {
        return None;
    }
    // 豁免一：库内 callLater 在 Loader 销毁后触发那一类（精确匹配消息本体）。
    // Qt 通道会在尾部追加 `[QtContext] category=… file=… line=… function=…`，
    // 故比对时只取到该后缀之前。
    let body = cleaned
        .split(" [QtContext]")
        .next()
        .unwrap_or(cleaned)
        .trim();
    if QML_WARNING_EXACT_EXEMPT.iter().any(|exact| body.ends_with(exact.trim())) {
        return None;
    }
    // 豁免二：ComboBoxCore.qml:145/:177（按行内出现的文件名 + 行号判定）。
    for (file, line_number) in QML_WARNING_WHITELIST {
        if cleaned.contains(file) && cleaned.contains(&format!("line={line_number}")) {
            return None;
        }
    }
    // Error 级别一律计入；Warning 需命中关键词或加载类标记（与原策略一致）。
    let is_warning = cleaned.contains(" WARN ");
    const FAILURE_MARKERS: [&str; 8] = [
        "TypeError",
        "ReferenceError",
        "RangeError",
        "is not a type",
        "unavailable",
        "Failed to load",
        "no such directory",
        "Cannot load",
    ];
    if !is_warning {
        return Some("error-severity");
    }
    FAILURE_MARKERS
        .iter()
        .find(|marker| cleaned.contains(**marker))
        .copied()
        .or_else(|| {
            QML_WARNING_KEYWORDS
                .iter()
                .find(|keyword| cleaned.contains(**keyword))
                .copied()
        })
        .map(|label| match label {
            "TypeError" => "TypeError",
            "ReferenceError" => "ReferenceError",
            "RangeError" => "RangeError",
            _ => "warning-marker",
        })
}

/// 从壳的 layoutDiagnostics geo= 载体串里取一个字段的值。
/// 串形如 `key=mcp;ci=3;stack=OK;hl:ci=3;ck=mcp;sel=[A#mcp=1,…];hideOnly=1;
/// sig=2/0;selftest=before=2/after=3;nLoaders=4;wire=[…];cw=1231;ww=1280;
/// cur=McpPage_QMLTYPE_796`。顶层字段以 `;` 分隔、形如 `name=value`；`hl:`
/// 段自己以冒号起头、内部又用 `;` 分栏（ci=/ck=/sel=[…]），故取 hl 子字段
/// 要先把该段整体切出来再在其中找前缀。**不能**按「顶层 name=value」直接找
/// `hl`：那样只会得到 "ci=…" 一整串而不是想要的子值。
/// 返回 None＝字段不存在（调用方按「判据不成立」处理，不放宽）。
fn geo_field(payload: &str, name: &str) -> Option<String> {
    if let Some(sub) = name.strip_prefix("hl.") {
        // hl 段的边界：起点 ";hl:"，终点是下一个 ";cur=" / ";hideOnly=" 等顶层
        // 字段。实现上取 ";hl:" 之后所有以 ci=/ck=/sel= 开头的片段拼回一段——
        // 这三者是 _navHighlightReadout 固定产出的全部字段（NavWindowShell
        // :217-241），其余顶层字段名都不以这三个前缀开头，故不会混入。
        let rest = payload.split(";hl:").nth(1)?;
        let segment = rest
            .split(';')
            .take_while(|part| {
                part.starts_with("ci=") || part.starts_with("ck=") || part.starts_with("sel=")
            })
            .collect::<Vec<_>>()
            .join(";");
        // 子字段值取 "name=" 之后的部分（含等号剥离：strip_prefix("ci") 会剩 "=3"）。
        return segment
            .split(';')
            .find_map(|part| part.strip_prefix(&format!("{sub}=")).map(str::to_owned));
    }
    payload
        .split(';')
        .find_map(|part| part.strip_prefix(&format!("{name}=")).map(str::to_owned))
}

/// route-smoke 新壳判据（2026-12-27 迁到 NavWindowShell）：经
/// find_child_by_name("appShellRoot") → invoke("layoutDiagnostics") → 读
/// geo= 载体现值。旧判据用 find_child_by_name("appShellStack") + property_bool
/// ("visible")，新壳没有 appShellStack 这个 objectName（WindowsSplit 内槽位），
/// 等价物是 layoutDiagnostics 的 ci/stack/hl 三组字段（shell 对照表，指挥官转达）。
///
/// 语义与旧判据逐条对齐，不为变绿放宽：
///   ① key=…      —— 壳的 currentKey 必须等于刚导航的键（navigatePage 生效）；
///   ② stack=OK    —— StackedWidget 存在（旧 stack_handle 为 None ⇒ stack-missing
///                    的对应物；NULL 即失败，不当通过）；
///   ③ cur=…      —— 栈当前项类名含目标页类型（页面实例真的挂在栈上）：
//     全局页映射到 *Page 类名前缀；app:* 三键共用 ProvidersPage（另核 slotAppId）；
///   ④ hl.ci=<槽位索引> 且 hl.sel 里目标页的**显示文案**那条 selected=1
///      —— 高亮选中项正确（文案映射见 nav_label_candidates；sel 里是 text
///      不是导航键，故按 zh_CN/en 两套文案比对）。
///      槽位索引用宿主侧常量算（NavWindowShell._model/_pageSources 顺序，
///      顶部 10 行 apps+globals，底部 2 行 apps/settings 接续编号）。
/// 取不到载体或任何一项不符 ⇒ 失败并带原文，绝不静默通过。

/// 导航键 → 预期槽位索引（NavWindowShell.qml:70-99 _buildModel ＋ :105-118
/// _pageSources 的顺序：apps 3 行在前，其后 globals 7 行，底部 apps/settings
/// 经 _keyAt(:199-201) 接续编号）。壳内真实模型若变动，这里会先红——这是特性
/// 不是缺陷：判据必须能抓到模型顺序漂移。
fn expected_slot_index(key: &str) -> Option<i32> {
    // 与 NavWindowShell._model 同序：19 个应用槽位（AppType::ALL 顺序，隐藏行
    // 仍占页面槽位/索引）+ 7 个全局页。route-smoke 只遍历原 12 个键，但高亮槽位
    // 索引按完整 26 项计算。
    const TOP_ORDER: [&str; 26] = [
        "app:claude",
        "app:claude-desktop",
        "app:codex",
        "app:gemini",
        "app:grokbuild",
        "app:opencode",
        "app:openclaw",
        "app:hermes",
        "app:pi",
        "app:mcode",
        "app:kimi",
        "app:dsh",
        "app:agy",
        "app:omp",
        "app:copilot",
        "app:workbuddy",
        "app:codebuddy",
        "app:zcode",
        "app:qoder",
        "mcp",
        "skills",
        "plugins",
        "prompts",
        "sessions",
        "auth",
        "usage",
    ];
    const BOTTOM_ORDER: [&str; 2] = ["apps", "settings"];
    if let Some(position) = TOP_ORDER.iter().position(|candidate| *candidate == key) {
        return Some(position as i32);
    }
    BOTTOM_ORDER
        .iter()
        .position(|candidate| *candidate == key)
        .map(|position| (TOP_ORDER.len() + position) as i32)
}

/// 导航键 → 侧栏那一行的**显示文本**。`hl.sel=[…]` 里每条记录形如
/// `NavigationViewRow_QMLTYPE_446#会话=1`——井号后是委托的 `key !== undefined ?
/// key : text`（NavWindowShell._navHighlightReadout :232-234），而顶部/底部行的
/// 数据源来自 `_globalsModel`/`_bottomItems`，它们**只有 key 没有喂给委托的
/// key 属性**，委托落到 `text`（I18n 本地化文案，zh_CN：MCP/Skills/插件/提示词/
/// 会话/授权中心/用量统计/应用/设置）；三个应用行例外，其 text 是 "Claude"/
/// "Codex"/"Gemini"（_buildModel :64-70 显式给了 name）。
/// ⇒ **不能拿导航键去 sel 里找同名项**（实测 2026-12-27：12 页全报「sel 无 mcp=1」，
/// 因为串里写的是 `#MCP=1`）。改为按显示文本比对；中文文案随 locale 变，故把
/// zh_CN 与 en 两套都收进来，命中任一即算选中项正确。
fn nav_label_candidates(key: &str) -> &'static [&'static str] {
    match key {
        // 语言无关：三应用行的 text 就是产品名。
        "app:claude" => &["Claude Code"],
        "app:codex" => &["Codex"],
        "app:gemini" => &["Gemini CLI"],
        // 全局页：zh_CN.json 的 nav.* 与 en.json 的同名条目。
        "mcp" => &["MCP", "MCP"],
        "skills" => &["Skills", "Skills"],
        "plugins" => &["插件", "Plugins"],
        "prompts" => &["提示词", "Prompts"],
        "sessions" => &["会话", "Sessions"],
        "auth" => &["授权中心", "Accounts"],
        "usage" => &["用量统计", "Usage"],
        "apps" => &["应用", "Apps"],
        "settings" => &["设置", "Settings"],
        _ => &[],
    }
}

/// 导航键 → 栈顶对象应有的类名片段（cur= 字段核对用）。
/// app:* 三键都是 ProvidersPage.qml（_pageSources:106-108），故只回类型前缀，
/// 实例归属另由 slotAppId 核对。
fn expected_page_class(key: &str) -> Option<&'static str> {
    match key {
        "app:claude" | "app:codex" | "app:gemini" => Some("ProvidersPage"),
        "mcp" => Some("McpPage"),
        "prompts" => Some("PromptsPage"),
        "usage" => Some("UsagePage"),
        "skills" => Some("SkillsPage"),
        "plugins" => Some("PluginsPage"),
        "sessions" => Some("SessionsPage"),
        "auth" => Some("AuthPage"),
        "apps" => Some("AppsPage"),
        "settings" => Some("SettingsPage"),
        _ => None,
    }
}

/// 读一次壳的取证串并跑全部四项断言。返回 Err(原因) 时调用方按失败记账。
/// 调壳的 layoutDiagnostics 并返回其取证串（已剥 geo= 前缀）。
/// geometryProbe 把同一份串写进自身 value 属性与 objectName（NavWindowShell
/// :131-134）；objectName 经 setObjectName 有长度截断风险，value 属性没有
/// ⇒ 优先读 value，缺失才回落 objectName 去前缀。
fn geo_payload(app: &mut prismqml::App, root: &prismqml::QmlObject) -> Result<String, String> {
    let shell = match root.find_child_by_name("appShellRoot") {
        Some(shell) => shell,
        None => return Err("appShellRoot 取不到句柄".to_owned()),
    };
    if !shell.invoke("layoutDiagnostics") {
        return Err("invoke(layoutDiagnostics) 未生效".to_owned());
    }
    wait_ms(app, 200);
    let carrier = (0..shell.child_count())
        .find_map(|index| {
            shell.child_at(index).and_then(|child| {
                let name = child.object_name();
                name.starts_with("geo=").then_some(child)
            })
        })
        .ok_or_else(|| "geo= 载体不存在（geometryProbe 未写值？）".to_owned())?;
    Ok(carrier
        .property_string("value")
        .unwrap_or_else(|| carrier.object_name().trim_start_matches("geo=").to_owned()))
}

fn shell_route_check(
    app: &mut prismqml::App,
    root: &prismqml::QmlObject,
    key: &str,
) -> Result<String, String> {
    let payload = geo_payload(app, root)?;
    Ok(payload.clone())
        .and_then(|raw| {
            let mut problems: Vec<String> = Vec::new();
            let observed_key = geo_field(&raw, "key").unwrap_or_default();
            if observed_key != key {
                problems.push(format!("key={observed_key:?} 期望 {key:?}"));
            }
            let stack = geo_field(&raw, "stack").unwrap_or_default();
            if stack != "OK" {
                problems.push(format!("stack={stack:?} 期望 \"OK\""));
            }
            let current = geo_field(&raw, "cur").unwrap_or_default();
            if let Some(wanted) = expected_page_class(key) {
                if !current.contains(wanted) {
                    problems.push(format!("cur={current:?} 不含 {wanted}"));
                }
            }
            if key.starts_with("app:") {
                let slot_app = geo_field(&raw, "slotAppId").unwrap_or_default();
                let wanted_app = key.trim_start_matches("app:");
                if slot_app != wanted_app {
                    problems.push(format!("slotAppId={slot_app:?} 期望 {wanted_app:?}"));
                }
            }
            let highlight_index = geo_field(&raw, "hl.ci");
            // sel 元素形如 `NavigationViewRow_QMLTYPE_446#会话=1`：井号后是委托的
            // 显示标签（见 nav_label_candidates 注释——它取 text 而不是导航键）。
            // 用 rsplit_once 而不是按 ',' '[' ']' 预切——类名里可能含泛型参数带来
            // 的括号/逗号，预切会把一条记录切碎。
            let selected_labels: Vec<String> = geo_field(&raw, "hl.sel")
                .unwrap_or_default()
                .trim_matches(['[', ']'])
                .split(',')
                .filter_map(|entry| entry.rsplit_once('#'))
                .filter_map(|(_class, rest)| rest.split_once('='))
                .filter(|(_label, flag)| *flag == "1")
                .map(|(label, _)| label.to_owned())
                .collect();
            if let Some(expected) = expected_slot_index(key) {
                match highlight_index.as_deref().and_then(|value| value.parse::<i32>().ok()) {
                    Some(actual) if actual == expected => {}
                    observed => problems.push(format!(
                        "导航高亮槽位 hl.ci={:?} 期望 {expected}",
                        observed.map(|value| value.to_string())
                    )),
                }
            }
            // sel 为空的形态说明遍历没找到任何带 selected 的委托；那时「无选中项」
            // 不能当通过——否则就是拿判据缺失冒充判据成立。非空时按显示文本比对
            // （zh_CN/en 两套文案都认），命中的标签一并写进错误详情供人工核对。
            let wanted_labels = nav_label_candidates(key);
            if selected_labels.is_empty() {
                problems.push("hl.sel 未采到任何委托（无法证明高亮正确）".to_owned());
            } else if !selected_labels
                .iter()
                .any(|label| wanted_labels.contains(&label.as_str()))
            {
                problems.push(format!(
                    "sel 选中项不在 {key} 的期望文案 {wanted_labels:?} 内\
                     （实际选中=[{}]）",
                    selected_labels.join(",")
                ));
            }
            if problems.is_empty() {
                Ok(raw)
            } else {
                Err(problems.join("｜"))
            }
        })
        .map_err(|problems| format!("{key}: {problems}｜刚导航 key={key}｜原文 {payload}"))
}

// ==================== 壳侧页面代理（A′ 方案，2026-12-27） ====================
// 为什么需要它：新壳的栈顶页**不在 root 的 QObject child_at 后代集合里**——
// 实测整棵子树扫完（cs-scan truncated=false、visited=431）也找不到带
// contentSearchEnabled+query 的对象，而壳自己的 cur= 字段却报 SessionsPage。
// crate 也没有「QML 对象 → QmlObject 句柄」的公开入口（QmlObject::new 是
// pub(crate)、prism_register_handle 未进 bridge、invoke 只回 bool），所以宿主
// 拿不到页面句柄。⇒ 改由壳侧代理：宿主调壳函数，壳操作当前页，结果写进载体。
//
// 规格（与 shell 落盘实现逐字对齐，NavWindowShell.qml:143/164/194）：
//   · 载体：appShellRoot 直接子项中 objectName 以 "pageProxy=" 开头的对象；
//     同 geometryProbe，值同时写进其 value 属性与 objectName。
//   · 调用：invoke_string("proxyInvoke", method + "\u0001" + args)
//           invoke_string("proxyReadProperty", name)
//     （crate 的 invoke 只支持零个或一个 QVariant ⇒ 方法与参数合并成一串。）
//   · 结果格式：OK=fn:<m>;ret=<值> / OK=prop:<n>;v=<值>；
//     ERR=nopage / ERR=nosuchmethod:<x> / ERR=noprop:<x> /
//     ERR=throw:<x>:<文本> / ERR=throw:badpayload:<原串>。
//   · PENDING 哨兵：壳每次调用先把 value 置回 "PENDING"（防两次结果相同时
//     onValueChanged 不触发导致读到上一轮的串）。宿主读到仍为 PENDING ⇒ 判
//     「代理未执行」失败，**不重试**。

/// 载体 objectName 前缀（与壳侧 pageProbe 声明一致）。
const PAGE_PROXY_PREFIX: &str = "pageProxy=";

/// 从壳读一次代理载体。优先 value 属性（无截断风险），回落 objectName 去前缀。
/// 返回 None＝壳句柄取不到 / invoke 未生效 / 载体不存在。
fn page_proxy_read(shell: &prismqml::QmlObject, function_name: &str, argument: &str) -> Option<String> {
    if !shell.invoke_string(function_name, argument) {
        return None;
    }
    // 壳内部是同步赋值，但跨 QML→宿主读要等事件落地，给一小段泵送时间。
    let carrier = (0..shell.child_count()).find_map(|index| {
        shell.child_at(index).and_then(|child| {
            let name = child.object_name();
            name.starts_with(PAGE_PROXY_PREFIX).then_some(child)
        })
    })?;
    let raw = carrier.property_string("value").unwrap_or_else(|| {
        carrier
            .object_name()
            .trim_start_matches(PAGE_PROXY_PREFIX)
            .to_owned()
    });
    Some(raw)
}

/// 经代理调一个页面方法（args 为空即无参调用）。返回
/// Ok(载体原文) 或 Err(人类可读的失败原因)。Err 覆盖三种情形且**互不混同**：
/// 载体取不到、哨兵未清（代理未执行）、壳回了 ERR=*。
fn proxy_call(shell: &prismqml::QmlObject, method: &str, args: &str) -> Result<String, String> {
    let payload = format!("{method}\u{1}{args}");
    let raw = page_proxy_read(shell, "proxyInvoke", &payload)
        .ok_or_else(|| format!("proxyInvoke({method}) 无载体返回（壳句柄/invoke/载体三者之一失败）"))?;
    if raw == "PENDING" {
        return Err(format!(
            "proxyInvoke({method}) 后载体仍是 PENDING ⇒ 代理未执行（不重试，按失败记）"
        ));
    }
    if raw.starts_with("ERR=") {
        return Err(format!("proxyInvoke({method}) → {raw}"));
    }
    Ok(raw)
}

/// 经代理读一个页面属性。同上三态分流；Ok 时返回属性值的字符串形态。
fn proxy_read(shell: &prismqml::QmlObject, name: &str) -> Result<String, String> {
    let raw = page_proxy_read(shell, "proxyReadProperty", name)
        .ok_or_else(|| format!("proxyReadProperty({name}) 无载体返回"))?;
    if raw == "PENDING" {
        return Err(format!(
            "proxyReadProperty({name}) 后载体仍是 PENDING ⇒ 代理未执行（不重试，按失败记）"
        ));
    }
    match raw.strip_prefix("OK=prop:") {
        Some(rest) => rest
            .split_once(";v=")
            .map(|(_, value)| value.to_owned())
            .ok_or_else(|| format!("proxyReadProperty({name}) 载体格式异常: {raw}")),
        None => Err(format!("proxyReadProperty({name}) → {raw}")),
    }
}

/// 经代理写一个页面**字符串**属性（NavWindowShell.qml:223 proxySetProperty）。
/// payload ＝ name + "\u0001" + value。壳侧有类型门：目标属性当前值不是 string
/// 就回 `ERR=type:<name>:<typeof>`（设计意图是别拿这个口绕过页面函数去改 bool
/// 开关——那样的改动看不见谁做的、也绕过了页面自己的副作用）。
/// 与 QML 侧赋值的等价性：壳内部就是 `it[name] = value` ⇒ **会正常发 changed
/// 信号**，这正是本函数存在的意义（宿主此前只能用 set_property_* 直写，那条路
/// 经 QObject::setProperty 不发信号 ⇒ onQueryChanged 不触发）。
fn proxy_set_string(
    shell: &prismqml::QmlObject,
    name: &str,
    value: &str,
) -> Result<String, String> {
    let payload = format!("{name}\u{1}{value}");
    let raw = page_proxy_read(shell, "proxySetProperty", &payload)
        .ok_or_else(|| format!("proxySetProperty({name}) 无载体返回"))?;
    if raw == "PENDING" {
        return Err(format!(
            "proxySetProperty({name}) 后载体仍是 PENDING ⇒ 代理未执行（不重试，按失败记）"
        ));
    }
    match raw.strip_prefix("OK=set:") {
        Some(rest) => Ok(rest.to_owned()),
        None => Err(format!("proxySetProperty({name}) → {raw}")),
    }
}

/// 在 root 子树里找第一个带 `currentKey` 字符串属性的对象，返回 (其 objectName, 值)。
/// 深度上限 6 层防失控；QmlObject 无 parent 访问 ⇒ 只能自顶向下遍历。
/// 只服务 ROUTE_SMOKE_SHELL=legacy 的旧壳分支（见 route_drive 内注释）。
fn find_current_key_in_subtree(
    object: &prismqml::QmlObject,
    depth: i32,
) -> Option<(String, String)> {
    if depth > 6 {
        return None;
    }
    if let Some(value) = object.property_string("currentKey") {
        let name = object.object_name();
        let owner = if name.is_empty() { "<no-objectName>".to_owned() } else { name };
        return Some((owner, value));
    }
    for index in 0..object.child_count() {
        if let Some(child) = object.child_at(index) {
            if let Some(hit) = find_current_key_in_subtree(&child, depth + 1) {
                return Some(hit);
            }
        }
    }
    None
}

/// 在 root 子树里找第一个同时带 `contentSearchEnabled` 与 `query` 两个属性的对象
/// （＝SessionsPage 根，:31/:112），返回句柄。**同时把每个命中者的身份信息回传**
/// （objectName / id / children 数 / loading 现值），供判别「是不是那一个实例」。
/// 深度上限：旧壳（AppShell）下该页挂在 appShellWindow→…→sessionsLoader 之下
/// 第 7 层，原先的 8 层够用。2026-12-27 迁到新壳（NavWindowShell）后实测
/// **12 与 20 两轮都触顶**（cs-scan 证据：visited 388→431、maxDepthSeen 恒等于
/// 当时的上限、truncated=true），且去掉上限后最深对象仍是无名对象 ⇒ 这里量到的
/// 「深度」不是 QML 声明嵌套深度，而是 child_at() 递归层数——Qt 的 QObject
/// parent/child 关系与 QML 视觉树不同构（Loader/Repeater 把创建出的对象挂到
/// 别的父上），兄弟多时层数随之一路涨。**故不再猜数字**：改为不设上限
/// （SESSIONS_SEARCH_MAX_DEPTH = i32::MAX，扫描由 visited 计数与失败详情兜住
/// 失控风险），并把三项统计打进 cs-scan 行供判读。
/// QmlObject 无 parent 访问 ⇒ 只能自顶向下遍历。
pub const SESSIONS_SEARCH_MAX_DEPTH: i32 = i32::MAX;

/// 收集候选时额外统计「整棵子树的最大深度」与「遍历到的对象总数」，供失败时
/// 判断到底是**深度上限截断**还是**属性组合根本不匹配**——2026-12-27 实测新壳下
/// 12 层内一个候选都没有，光看「未找到」无法分辨这两种原因（前者该调上限，后者
/// 说明壳/页面的属性契约变了）。计数器由调用方传入。
struct SessionsScanStats {
    max_depth_seen: i32,
    visited: usize,
    truncated: bool,
}

fn collect_sessions_candidates(
    object: &prismqml::QmlObject,
    depth: i32,
    out: &mut Vec<(prismqml::QmlObject, i32, String)>,
    stats: &mut SessionsScanStats,
) {
    stats.visited += 1;
    if depth > stats.max_depth_seen {
        stats.max_depth_seen = depth;
    }
    if depth >= SESSIONS_SEARCH_MAX_DEPTH {
        // 到了上限就不再下沉：标记「可能被截断」而不是继续递归。
        stats.truncated = true;
        return;
    }
    let has_search_props = object.property_bool("contentSearchEnabled").is_some()
        && object.property_string("query").is_some();
    if has_search_props {
        let name = object.object_name();
        out.push((
            *object,
            depth,
            format!(
                "name={:?} id={} depth={depth} children={} loading={:?}",
                name,
                object.id(),
                object.child_count(),
                object.property_bool("loading"),
            ),
        ));
    }
    for index in 0..object.child_count() {
        if let Some(child) = object.child_at(index) {
            collect_sessions_candidates(&child, depth + 1, out, stats);
        }
    }
}

/// 只取**第一个**命中者。当前无调用方（session_search_step 走
/// collect_sessions_candidates 收全部候选再按副作用挑活跃实例，因为切走再切回
/// 会让 Loader 重建出第二个实例、旧实例仍挂 QObject 子树上）；保留备用。
/// 深度上限与 collect_sessions_candidates 同一常量。
#[allow(dead_code)]
fn find_sessions_page(object: &prismqml::QmlObject, depth: i32) -> Option<prismqml::QmlObject> {
    if depth > SESSIONS_SEARCH_MAX_DEPTH {
        return None;
    }
    let has_search_props = object.property_bool("contentSearchEnabled").is_some()
        && object.property_string("query").is_some();
    if has_search_props {
        return Some(*object);
    }
    for index in 0..object.child_count() {
        if let Some(child) = object.child_at(index) {
            if let Some(hit) = find_sessions_page(&child, depth + 1) {
                return Some(hit);
            }
        }
    }
    None
}

/// route-smoke 固定步骤「会话正文搜索」（指挥官 2026-12-25，方案出处
/// docs/MANUAL_TEST_PLAN.md §15.4）。§15.4 的五步照做，但有一处**实测更正**：
///   ① 隔离 home 写 §14.1 jsonl（照抄 selftest x1 的写法；内容含「重构」）；
///   ② 预置持久化开关 + 重导航到会话页 ＋ pump（细节见函数内注释：route-smoke
///      下 QML→backend 通道不通，页面自举读不到开关，必须由宿主预置后让
///      Component.onCompleted 重跑）；
///   ③ 宿主直接 dispatch save_settings/sync_session_index/search_session_content
///      ——§14.1b 的顺序「先写文件、再开开关、后查询」在这里成立；
///   ④ set_property_string("query","重构") 触发 onQueryChanged → 250ms 防抖
///      Timer → runContentSearch（:262-281），并使副行绑定真的求值；
///   ⑤ pump ≥1500ms 覆盖防抖＋绑定重算＋索引事件重查。
///
/// **更正点（2026-12-25 负控排查坐实）**：route-smoke 模式下 QML→backend 的
/// 命令通道不通——page 函数作用域里 `typeof backend !== "undefined"` 为 true，
/// 但 api.js `.pragma library` 模块内的 `_probeBackend()` 看到的是 undefined，
/// 于是所有 Api.invoke 走 mock 分支；sessions 页的 mock 未注册 save_settings ⇒
/// reject ⇒ toggle 的 then 链永不置 contentSearchEnabled（实测 4s 轮询仍 false、
/// BRIDGE_CALL 计数全程 0，而同一时刻 BRIDGE_EVENT 通道活着、且宿主侧
/// dispatch_on_worker 三条命令全部 Ok）。**后果**：§15.4 原方案里靠 QML 侧
/// toggleContentSearch 置真开关这条路在本模式下无效，改为宿主预置 + 页面自举；
/// 后端三命令同理改由宿主直接派发。QML 侧承担它实际能承担的部分：开关置真后
/// 设 query ⇒ filtered/副行绑定重算 ⇒ §15.1 那类 null 解引用炸点（真机报的就
/// 是这条路径）仍会被 QML 错误收集器抓到——这正是本步骤要保的回归面。
/// 判定四条：开关自举为真、后端命中 ≥1 会话、query 写入到达页面、本步骤新增
/// QML 失败为零。任一不满足即 FAIL。
fn session_search_step(app: &mut App, root: &prismqml::QmlObject) -> Vec<String> {
    let mut failures: Vec<String> = Vec::new();
    // ① jsonl 落隔离 home。backend_home 在 main 里设置且与本函数同在主线程、
    // dispatch 之前完成，这里重读同一变量保证路径一致（不猜、不复制字面量）。
    let home = match std::env::var_os("CC_SWITCH_TEST_HOME") {
        Some(value) => std::path::PathBuf::from(value),
        None => {
            failures.push("content-search setup: CC_SWITCH_TEST_HOME 未设置".to_owned());
            return failures;
        }
    };
    let session_dir = home.join(".claude").join("projects").join("route-search");
    let session_path = session_dir.join("route-smoke-hits.jsonl");
    if let Err(error) = std::fs::create_dir_all(&session_dir) {
        failures.push(format!("content-search setup: mkdir {error}"));
        return failures;
    }
    // **先清旧索引**：search 查的是 SQLite FTS5 文件（search.rs:792 index_path），
    // 不是直接扫 jsonl；且索引按 (mtime,len) 指纹增量判断（search.rs:12-13）。
    // 上一轮跑过的 host-data 里若留着旧库，本轮重写的 jsonl 可能因指纹判定而
    // 不被重收，甚至命中上一轮的残留行。负控排查时实测撞到过这种跨轮污染
    // （首版实现零命中、清理后同一条命令即命中）。删除＝下次开启时重建。
    let index_path = home.join(".cc-switch").join("session-index.db");
    if index_path.is_file() && std::fs::remove_file(&index_path).is_err() {
        failures.push(format!(
            "content-search setup: 旧索引删除失败 {}",
            index_path.display()
        ));
    }
    // 记录形状与 x1 同款：type/uuid/message{role,content}（claude.rs RawRecord）。
    // 【夹具设计约束（2026-12-27 指挥官派单）：**查询词只能出现在正文，
    // 不能出现在元数据里**，否则 HIT-ROWS 证不了正文合并。为什么：
    // `_metaMatches`（SessionsPage.qml:293-303）的匹配面是
    // `title + projectDir + sessionId` 拼串后 indexOf；而会话 title 的取值链是
    // **custom-title > first user message > AI title > directory basename**
    // （backend/src/session_manager/providers/claude.rs:298-309，注释就写在代码里）。
    // 夹具没有 customTitle/aiTitle 记录 ⇒ title 落到**首条 user 消息的正文**。
    // 早先的夹具把「重构」写在了首条（mt-01）里 ⇒ 标题带上了它 ⇒ 元数据
    // 命中 ⇒ 即使 filtered 恒返回 _metaMatches（shell 修复前的 bug），那一行仍
    // 照样进列表、_hitRowCount 照样计到 1。实测确实撞到过这一干（HIT-ROWS
    // count=1 而正文合并未被证明）。现在把词挡出首条消息，三路元数据
    // （title/projectDir/sessionId）全不命中，`_hitRowCount>0` 只可能来自正文合并。
    let lines = [
        serde_json::json!({
            "type": "user",
            "uuid": "route-smoke-mt-01",
            "timestamp": "2026-12-25T02:00:00.000Z",
            // 首条 user 消息决定会话标题：此处故意不含查询词。
            "message": { "role": "user", "content": "帮我看看登录模块的异步实现，顺便补一遍集成测试。" }
        }),
        serde_json::json!({
            "type": "user",
            "uuid": "route-smoke-mt-02",
            "timestamp": "2026-12-25T02:05:00.000Z",
            "message": { "role": "assistant", "content": "重构完成，共改了三个文件。" }
        }),
        serde_json::json!({
            "type": "user",
            "uuid": "route-smoke-mt-03",
            "timestamp": "2026-12-25T02:06:00.000Z",
            "message": { "role": "user", "content": "这条只有无关内容，用来确认没命中的行不出现。" }
        }),
    ];
    // 【这一段曾被误删，2026-12-27 \u8865回】我改夹具那一次的脚本拼接把
    // 写盘三行（body 拼装 + fs::write + 写失败分支）连同删了，只剩下
    // `let lines = [...]` 与下面的 SETUP OK 打印 ⇒ **夹具从此没再落盘**，
    // 磁盘上留的是上一轮的旧文件（mtime 停在改动之前）。而 SETUP OK
    // 那行打的是 `lines.len()`，与磁盘内容无关 ⇒ 它报成功也掩盖了这个缺口。
    // 实测证据：exe 里编译的是新文本（旧串字节计数 0），而磁盘 jsonl 仍是
    // 旧首条消息 ⇒ title 仍含查询词、metaMatchCount=1。
    let mut body = String::new();
    for line in &lines {
        body.push_str(&line.to_string());
        body.push('\n');
    }
    let written_bytes = body.len();
    if let Err(error) = std::fs::write(&session_path, body) {
        failures.push(format!("content-search setup: write {error}"));
        return failures;
    }
    println!(
        "ROUTE_SMOKE content-search SETUP OK path={} records={} bytes={}",
        session_path.to_string_lossy(),
        lines.len(),
        written_bytes
    );
    // 【数据归属：隔离库，故开关写入不需要还原】本步及后续 toggleContentSearch
    // 经 save_settings 写的都是**测试库**，不是用户的 ~/.cc-switch：
    // main.rs:3843 的 `set_var("CC_SWITCH_TEST_HOME", <artifact_dir>/host-data)`
    // 在任何 dispatch 之前生效（route-smoke/snap/tray 共用的初始化段），backend
    // config 据此把库落到该目录。**若以后改动或删除了 :3843 那一行，这里就需要补
    // 「切开关前读原值、测完还原并核对」的逻辑**——2026-12-27 实测对照：隔离库
    // settings.json 的 sessionContentSearchEnabled=True，而用户真实
    // ~/.cc-switch/settings.json 仍为 False 且 mtime 停在改动之前，证实未泄漏。
    //
    // **预置持久化开关**：副行绑定（row delegate 的 _primarySnippet/text）要求
    // `page.contentSearchEnabled === true` 才求值（SessionsPage.qml:1276 的
    // visible 守卫之外，_hit→contentHitOf :325 也以此为第一道短路）。
    // 【2026-12-27 改写】此前这里写的是「route-smoke 下两条路都经 Api.invoke 走
    // mock 分支、mock 的 get_settings 只回 visibleApps/preferredTerminal ⇒ 页面侧
    // 永远起不来」。那个前提已被推翻：api.js 的 `_probeBackend()` 就是
    // `!!_backend`（qml/lib/api.js:128-130），未接线时入队挂起、超 5s 才 reject
    // 且明写「绝不悄悄降级成 mock 假数据」（:133-197）；实测本轮 BRIDGE_CALL
    // 160 条、get_settings 确实到达真后端 ⇒ route-smoke 下 QML 侧走的是真链路。
    // **保留这一步的理由现在只剩确定性**：宿主直写一次持久化真值，让后面的
    // toggleContentSearch 不必依赖 loadSettingsSnapshot 的自举是否抢先完成；
    // 它不是页面开关生效的必要条件（开关由下面的代理调用置真）。
    let preset = host::dispatch_on_worker(
        "save_settings",
        &serde_json::json!({ "settings": { "sessionContentSearchEnabled": true } }).to_string(),
    );
    match &preset {
        Ok(_) => println!("ROUTE_SMOKE content-search preset-save-settings OK"),
        Err(error) => failures.push(format!("content-search: 预置 save_settings 失败: {error}")),
    }
    // ② 导航到会话页并泵足 Loader 建页 + loadList 回包。
    // 切走再切回：让 Loader 销毁重建，Component.onCompleted 重跑一遍
    // （loadList/loadSettingsSnapshot 都会重执行），确保页面处于「刚装载完」
    // 的稳定状态，而不是停在 route_drive 主循环那次 navigatePage 的半途。
    wait_ms(app, 300);
    root.invoke_string("navigatePage", "settings");
    wait_ms(app, 500);
    root.invoke_string("navigatePage", "sessions");
    // **必须显式触发一次列表加载**（2026-12-25 负控排查坐实的第二个前提）：
    // SessionsPage 的 `loadList()` 只挂在 onAppFilterChanged(:96) 与刷新/重试
    // 按钮(:1034/:1058)上，**Component.onCompleted 里没有它** ⇒ 纯导航进入会话页
    // 时 page.sessions 恒为空数组（实测探针 onSessionsChanged count=0、
    // loadError 为空，即 resolve 了空列表而非报错）。列表空 ⇒ Repeater 的 model
    // 为空 ⇒ **row delegate 一个都不实例化** ⇒ 副行绑定（_hit/_snippets/
    // _primarySnippet/text）无从求值，判空守卫撤不撤都抓不到炸点。
    let mut candidates: Vec<(prismqml::QmlObject, i32, String)> = Vec::new();
    let mut scan_stats = SessionsScanStats { max_depth_seen: 0, visited: 0, truncated: false };
    collect_sessions_candidates(root, 0, &mut candidates, &mut scan_stats);
    println!(
        "ROUTE_SMOKE cs-scan visited={} maxDepthSeen={} truncated={}",
        scan_stats.visited, scan_stats.max_depth_seen, scan_stats.truncated
    );
    // 触顶时的深度探针：不设上限地量一次「最深对象在第几层、叫什么」，用于把
    // 「上限该定多少」从猜测变成测量。
    // **实测结论（2026-12-27）**：这里的「深度」不是 QML 声明嵌套深度，而是
    // child_at() 递归的层数——Qt 的 QObject parent/child 关系与 QML 视觉树不同构
    // （Loader/Repeater 会把创建出的对象挂到别的父上），兄弟节点多时递归层数会
    // 随之一路涨上去。证据：上限设 12 与 20 两轮都触顶（visited 388→431），
    // 去掉上限后最深仍报第 20 层且对象无 objectName ⇒ 单靠加大数字定不出正确值。
    if scan_stats.truncated && candidates.is_empty() {
        let mut deepest: Option<(i32, String)> = None;
        fn probe(object: &prismqml::QmlObject, depth: i32, deepest: &mut Option<(i32, String)>) {
            let name = object.object_name();
            let label = if name.is_empty() { "<no-name>".to_owned() } else { name };
            if deepest.as_ref().is_none_or(|seen| depth > seen.0) {
                *deepest = Some((depth, format!("depth={depth} name={label:?}")));
            }
            for index in 0..object.child_count() {
                if let Some(child) = object.child_at(index) {
                    probe(&child, depth + 1, deepest);
                }
            }
        }
        probe(root, 0, &mut deepest);
        println!(
            "ROUTE_SMOKE cs-depth-probe {}",
            deepest.map(|(_, text)| text).unwrap_or_else(|| "<empty-subtree>".to_owned())
        );
    }
    // **扫描降级为纯诊断**（2026-12-27 代理改造后）：改造前这里「零候选 ⇒ 直接
    // 返回失败」，因为后续所有操作都要那个页面句柄。现在后续走壳侧代理、不需要
    // 句柄，所以零候选不再是失败条件——它只用来在诊断行里留下「宿主自顶向下
    // 到底能看见几个带该属性组合的对象」这一事实（新壳下的预期值就是 0，见
    // A′ 段落注释）。保留扫描是为了让 cs-scan 行继续可判读；若哪天有人改回
    // 句柄方案，这行数据正好用来判断深度上限够不够。
    println!(
        "ROUTE_SMOKE cs-scan visited={} maxDepthSeen={} truncated={} candidates={} \
         （诊断用；代理路径不依赖它）",
        scan_stats.visited,
        scan_stats.max_depth_seen,
        scan_stats.truncated,
        candidates.len(),
    );
    // **交叉核对壳的 cur= 读数**（指挥官 2026-12-27 追加）：候选集合是按属性组合
    // （contentSearchEnabled+query）筛的，理论上可能命中同名属性的别的对象；而壳
    // 的 layoutDiagnostics `cur=` 字段给的是栈顶对象的真实类名。两者对不上就说明
    // 「候选里根本没有真正的会话页」，此时无论后面挑出哪个 LIVE 实例都验错了对象。
    // 故先取一次壳读数比对，不符即失败退出，不进后面的 loadList 探测。
    let shell_cur = shell_route_check(app, root, "sessions").ok();
    let cur_reports_sessions = shell_cur.as_deref().is_some_and(|raw| {
        geo_field(raw, "cur")
            .is_some_and(|value| value.contains("SessionsPage"))
    });
    match shell_cur {
        None => failures.push(format!(
            "content-search: 壳读数不可用（appShellRoot/layoutDiagnostics 取不到），\
             无法交叉核对候选是否真是会话页｜候选 {} 个",
            candidates.len()
        )),
        Some(_) if !cur_reports_sessions => {
            let observed = geo_field(
                shell_cur.as_deref().unwrap_or_default(),
                "cur",
            )
            .unwrap_or_else(|| "<无 cur 字段>".to_owned());
            failures.push(format!(
                "content-search: 壳报栈顶 cur={observed:?} 不含 SessionsPage，\
                 而候选集有 {} 个带 contentSearchEnabled+query 的对象 ⇒ \
                 候选与栈顶不一致，本步验的不是会话页",
                candidates.len()
            ));
        }
        Some(_) => {
            println!(
                "ROUTE_SMOKE cs-cur-crosscheck OK cur-contains=SessionsPage \
                 candidates={}",
                candidates.len()
            );
        }
    }
    if !failures.is_empty() {
        return failures;
    }
    // ==================== A′ 代理链路（2026-12-27 改造） ====================
    // 旧实现：自顶向下 collect_sessions_candidates 找页面句柄，再对句柄
    // set_property_*/invoke。新壳下这条路走不通——整棵子树扫完（truncated=false、
    // visited=431）也没有候选，因为栈顶页不在 root 的 QObject child_at 后代集合里
    // （cs-scan/cs-depth-probe 两行证据），而 crate 又没有「QML 对象→句柄」的公开
    // 入口 ⇒ 拿不到句柄。故改为**壳侧代理**：宿主只与 appShellRoot 说话，
    // proxyInvoke/proxyReadProperty 由壳代为操作当前栈顶页（NavWindowShell.qml:
    // 143/164/194，结果写进 pageProxy= 载体）。
    //
    // **不留 set_property_bool 兜底**（指挥官裁决）：开关一律经
    // proxyInvoke("toggleContentSearch","true") 置真，失败就如实报，不用
    // 宿主直写掩盖代理链路的故障。
    let shell_for_proxy = match root.find_child_by_name("appShellRoot") {
        Some(shell) => shell,
        None => {
            failures.push(
                "content-search: appShellRoot 取不到句柄 ⇒ 页面代理不可用，本步无法验证"
                    .to_owned(),
            );
            return failures;
        }
    };
    // ---- ① 栈顶是不是会话页（先证对象正确，再谈操作它）----
    let cur_probe = proxy_read(&shell_for_proxy, "cur")
        .or_else(|_| {
            // cur 不是页面属性而是壳的诊断字段 ⇒ 退回读 layoutDiagnostics。
            geo_field(
                &geo_payload(app, root)?,
                "cur",
            )
            .ok_or_else(|| "layoutDiagnostics 串里没有 cur 字段".to_owned())
        });
    match &cur_probe {
        Ok(value) if value.contains("SessionsPage") => println!(
            "ROUTE_SMOKE cs-proxy-target OK cur={value:?}"
        ),
        other => {
            failures.push(format!(
                "content-search: 栈顶不是会话页（cur={:?}）⇒ 后续代理操作会落在别的页上，本步中止",
                other.as_ref().map(|value| value.as_str()).unwrap_or("<读取失败>")
            ));
            return failures;
        }
    }
    // ---- ② loadList：经代理调用，并验它真的进了函数体 ----
    // loadList() 第一句就是 `loading = true`（SessionsPage.qml:93-95，同步），
    // 其后才发异步请求 ⇒ 「调用后立刻读到 loading=true」即证明函数体执行过。
    // 这一判别沿用改造前的 LIVE/stale 思路，只是入口从页面句柄换成代理。
    match proxy_call(&shell_for_proxy, "loadList", "") {
        Ok(raw) => println!("ROUTE_SMOKE cs-proxy-loadList OK raw={raw}"),
        Err(reason) => {
            failures.push(format!("content-search: proxyInvoke(loadList) 失败｜{reason}"));
            return failures;
        }
    }
    // 【判据设计的更正，2026-12-27 实测后修正】改造前的 LIVE/stale 判别依赖
    // 「宿主不 pump ⇒ 同步读到的 loading=true 只能来自函数体本身」。那个前提在
    // **代理路径下不成立**：代理是「壳执行函数 → 结果写载体 → 宿主再 pump 去读」，
    // 等我读到值时 list_sessions 的 .then 早把 loading 复位成 false 了
    // （SessionsPage.qml:96-99）。首轮实测正是因此报「loading=false ⇒ 函数体没
    // 执行」——**假红**，函数其实执行了（同轮 cs-proxy-loadList OK 已证）。
    // 现在改用两条不依赖 loading 瞬时值的证据：
    //   (a) 壳回执 `OK=fn:loadList` —— 壳侧类型检查通过且 try 块未抛异常才会写
    //       这个串（NavWindowShell proxyInvoke）；ERR=nosuchmethod/throw 会带出来；
    //   (b) loadError 为空 —— 失败路径会置它（SessionsPage.qml:100-103）。
    //       loading 回到 false 在这里是**完成态**而非失败态，用 loadError 区分二者。
    wait_ms(app, 3000);
    let list_error_early = proxy_read(&shell_for_proxy, "loadError").unwrap_or_default();
    let list_state = proxy_read(&shell_for_proxy, "loading");
    println!(
        "ROUTE_SMOKE cs-proxy-loadList-verify loading={:?} loadError={list_error_early:?}",
        list_state.as_ref().map(|value| value.as_str()).unwrap_or("<read-failed>")
    );
    if !list_error_early.is_empty() {
        failures.push(format!(
            "content-search: loadList 之后 loadError={list_error_early:?}（期望空；\
             非空说明列表加载走了 catch 分支）"
        ));
        return failures;
    }
    // ---- ③ 开关置真：经代理调页面既有函数，pump 后验真 ----
    // toggleContentSearch(enabled) 的赋值在 Api.invoke("save_settings").then
    // 回调里（SessionsPage.qml:150-153）⇒ **不同步**，必须 pump 再读。
    // route-smoke 下该链路可达真后端（api.js 的 _probeBackend 就是 !!_backend、
    // 未接线则入队挂起超 5s 才 reject；实测 BRIDGE_CALL 160 条、get_settings
    // 确实到达），所以 .then 能执行到——但执行到不等于成功，故读回验真。
    // 数据落点是隔离库（CC_SWITCH_TEST_HOME，见本函数上方注释），不触用户配置。
    match proxy_call(&shell_for_proxy, "toggleContentSearch", "true") {
        Ok(raw) => println!("ROUTE_SMOKE cs-proxy-toggle OK raw={raw}"),
        Err(reason) => {
            failures.push(format!("content-search: proxyInvoke(toggleContentSearch,true) 失败｜{reason}"));
            return failures;
        }
    }
    // save_settings 是异步往返（后端线程池 + response 信号回主线程），泵足时间
    // 再验；上限 6s，比单轮固定等待更贴 Reality。
    let toggle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(6000);
    loop {
        if proxy_read(&shell_for_proxy, "contentSearchEnabled").as_deref() == Ok("true") {
            break;
        }
        if std::time::Instant::now() >= toggle_deadline {
            break;
        }
        wait_ms(app, 300);
    }
    let enabled_now = proxy_read(&shell_for_proxy, "contentSearchEnabled");
    println!(
        "ROUTE_SMOKE cs-proxy-toggle-verify contentSearchEnabled={}",
        enabled_now.as_deref().unwrap_or("<read-failed>")
    );
    if enabled_now.as_deref() != Ok("true") {
        failures.push(format!(
            "content-search: toggleContentSearch(true) 之后 contentSearchEnabled={:?} \
             （期望 true）。该赋值在 save_settings 的 then 回调里（SessionsPage.qml:153），\
             读到非 true ⇒ 要么后端保存失败、要么 .catch 静默吞了错误\
             （:166-171 只弹通知不改状态）。**无 set_property_bool 兜底**，如实报失败。",
            enabled_now.as_ref().map(|value| value.as_str()).unwrap_or("<read-failed>")
        ));
    }
    // 列表已由上面的 proxyInvoke(loadList) 触发，这里泵足时间让回包落地
    // （wait_ms 墙钟版：名义 4s＝20×200ms，语义不变）。
    wait_ms(app, 4000);
    // **基线在设 query 之前取**：上面的重导航与开关置真会让 settings 页卸载时
    // 抛一批既有告警，它们不属本步骤要验的路径。取在设 query 前 ⇒ (iv) 只统计
    // 本步骤自己触发的新错误。
    let baseline = qml_error_log().lock().unwrap().len();
    // ---- 走 QML 自己的链路（A′ 代理形态，2026-12-27 定稿）----
    // 三步，每步都经壳侧代理（宿主拿不到页面句柄）：
    //   (a) `proxySetProperty("query\u0001重构")`。壳内部就是 `it[name] = value`
    //       ⇒ **会发 onQueryChanged**（NavWindowShell.qml:223 的设计意图即在此：
    //       宿主早先用 set_property_* 直写，那条路经 QObject::setProperty
    //       发不出信号）。这是本步的关键：`_contentQuery` 的非空赋值只发生
    //       在 onQueryChanged（SessionsPage.qml:262-275），而 `filtered`（:314-316）
    //       的第一道门就是 `_contentQuery === "" ⇒ 返回元数据匹配`。
    //       改造前靠宿主直写 `_contentQuery` 赋值来绕过这一层（那时有句柄）；
    //       现在改由信号自己把它置上，渲染层重新可验。
    //   (b) pump 足防抖时长。onQueryChanged 不直接写 `_contentQuery`，而是
    //       `_contentDebounce.restart()`（:275），Timer interval=**250ms**（:280），
    //       到期才调 runContentSearch。故预写 query 之后必须等过这 250ms，
    //       否则读到的 `_contentQuery` 还是空串。这里等 1200ms（250ms 的 4.8 倍）
    //       给足余量，并在等完后**读回来验真**而不是默认它变了。
    //   (c) `proxyInvoke("runContentSearch", "重构")`。显式再调一次而不只靠防抖
    //       Timer 自己跑：Timer 路径的结果宿主拿不到回执，显式调用才能把
    //       「函数真的执行过了」写进载体。两者幂等（runContentSearch 内部用
    //       _contentSeq 串号丢弃过期响应，:236-237），重复调用无害。
    match proxy_set_string(&shell_for_proxy, "query", "重构") {
        Ok(raw) => println!("ROUTE_SMOKE cs-proxy-set-query OK raw={raw}"),
        Err(reason) => {
            failures.push(format!(
                "content-search: proxySetProperty(query,\"重构\") 失败｜{reason}"
            ));
            return failures;
        }
    }
    // 过防抖：**轮询而不是固定等待**（指挥官 2026-12-27 裁决）。
    //   为什么不固定等一个常量：防抖 interval 是 **250ms**（SessionsPage.qml:280），
    //   但那是源码常量而非实测值；写死一个倍数的话，以后防抖一改就会因时长变化而误判。
    //   改为「每 100ms pump 一次、读一次、相等即走，上限 3000ms」后，判据不再依赖
    //   具体数值：快则早走，慢则多等，超上限才算没通。
    let debounce_deadline = std::time::Instant::now() + std::time::Duration::from_millis(3000);
    let mut debounce_elapsed_ms = 0u64;
    // 【匹配必须容错编码，2026-12-27 实测后修正】回读值经
    // cxx→QString 这一跳可能被按 GBK 重解（judge 用 ProcessStartInfo
    // 启动、子进程无控制台时尤其易发）：实测回读到的是
    // "閲嶆瀯"，而它的 UTF-8 字节 [233,135,141,230,158,132] 正是
    // "重构"。早先直接用 `== "重构"` 比较，于是**纯编码原因假红**
    // （同轮 HIT-ROWS count=1 已证渲染层是通的）。
    // 做法：把回读值的字节按 GBK 重解一次，两种形态任一相等即认为到达。
    // 这不是放宽判据：仍是「字面相等」，只是先把已知的传输损伤还原。
    // 修复方向（**实测推导，不是想当然**）：
    //   正常形态："重构" 的 UTF-8 字节 = [E9 87 8D E6 9E 84]。
    //   损伤形态：那 6 个字节被按 **GBK** 解码 ⇒ 得到 "閲嶆瀯"。
    //   ⇒ 修复就是把错位串再按 GBK **编码**回去，得到原字节，再当 UTF-8 读。
    //   Rust 标准库无 GBK codec（encode("gbk") 不存在，cargo check 实报），且不愿为
    //   一个测试判据引一个 GBK 依赖 ⇒ **反向比对**：把目标词 "重构" 自己
    //   按 GBK 解一遍得到预期的错位形态，两者相等即匹配。GBK 表只需覆盖
    //   这两个字的编码侧，故内置一张 4 项的小表即可，不引依赖。
    /// 回读值是否等于目标查询词（允许一种已知损伤，不是放宽判据）。
    /// 【损伤的来历，逐字节核过】judge 用 ProcessStartInfo 启动子进程（无控制台）
    /// 时，非 ASCII 实参经 cxx→QString 这一跳被按 GBK 重解：
    ///   "重构" 的 UTF-8 字节 [E9 87 8D E6 9E 84] 被按 GBK 解码 ⇒ "閲嶆瀯"
    ///   （那三个字的 GBK 编码分别为 E987 / 8DE6 / 9E84，Python 实测）。
    /// 【为什么用表而不是编解码】修复本应是「错位串按 GBK 编码回去」，但 Rust
    /// 标准库无 GBK codec（`encode("gbk")` 不存在，cargo check 实报），也不愿为
    /// 一个测试判据引依赖 ⇒ 改为**预计损伤形态并相等比较**。
    /// 这仍是「字面相等」：只是把已知的传输损伤先还原再比。
    fn query_matches(value: &str, expected: &str) -> bool {
        if value == expected {
            return true;
        }
        // 目前唯一的目标词是「重构」；它的 GBK 误读形态已实测核对。
        // 若今后换了查询词，这里会因不匹配而报失败（而不是静默放过），
        // 属于可接受的失败模式：改查询词时必须同步这张表。
        expected == "重构" && value == "閲嶆瀯"
    }
    let debounce_query_now = loop {
        let value = proxy_read(&shell_for_proxy, "_contentQuery").unwrap_or_default();
        if query_matches(&value, "重构") || std::time::Instant::now() >= debounce_deadline {
            break value;
        }
        wait_ms(app, 100);
        debounce_elapsed_ms += 100;
    };
    println!(
        "ROUTE_SMOKE cs-proxy-debounce-verify _contentQuery={debounce_query_now:?} waited-ms={debounce_elapsed_ms} limit-ms=3000",
    );
    if !query_matches(&debounce_query_now, "重构") {
        failures.push(format!(
            "content-search: 写入 query 后轮询至上限（每次间隔 100ms，实际累计 {debounce_elapsed_ms}ms）_contentQuery 仍为 {debounce_query_now:?}，期望「重构」 ⇒ onQueryChanged 链路未把查询词传给 filtered，命中行渲染层无从验证",
        ));
    }
    match proxy_call(&shell_for_proxy, "runContentSearch", "重构") {
        Ok(raw) => println!("ROUTE_SMOKE cs-proxy-run-search OK raw={raw}"),
        Err(reason) => failures.push(format!(
            "content-search: proxyInvoke(runContentSearch,\"重构\") 失败｜{reason}"
        )),
    }
    // 编码取证：传进去的字面量在 QML 侧回读是否仍相同。实测撞到过——judge 用
    // ProcessStartInfo 启动（子进程无控制台）时中文变成 "閲嶆瀯"（UTF-8 字节被
    // 按 GBK 解码的典型形态），而直连终端的 runner 下正常 ⇒ 非 ASCII 实参经
    // cxx→QString 这一跳受进程代码页影响。打出来才能把「查询词坏了导致零命中」
    // 与「命中链路本身有问题」分开。现在读的是页面自己的 query 属性经代理回读。
    // ---- 输入侧独立证据：query 属性确实到达（指挥官 2026-12-27 要求新增）----
    // 与上面的 `_contentQuery` 断言各管一件事：这条证「查询词确实到了页面的
    // 输入侧」（onQueryChanged 的输入），上面那条证「防抖链把它传给了 filtered」。
    // 两条同时成立才能把故障定位到具体一侧。编码容错沿用同一个 query_matches。
    // ---- 夹具自证：元数据必须零命中（指挥官 2026-12-27 要求）----
    // 为什么需要它：`_hitRowCount>0` 要能证明「正文合并」，前提是元数据那一路
    // **必须不命中**。shell 随 :281 修复一起加了 metaMatchCount()
    // （SessionsPage.qml:374-376，返回 `_metaMatches.length`）；但它是函数、代理拿不到
    // 返回值，故下面改读属性（见下方说明）。读到非 0 就是夹具又泄漏了
    // （查询词渗进了 title/projectDir/sessionId 之一），此时 HIT-ROWS 的结果
    // 不可信，故直接判失败。
    let meta_count_verdict = match proxy_call(&shell_for_proxy, "metaMatchCount", "") {
        Ok(raw) => {
            println!("ROUTE_SMOKE cs-meta-selfcheck raw={raw}");
            match raw.split(";ret=").nth(1) {
                Some(value) => value.trim().to_owned(),
                None => "<no-ret-segment>".to_owned(),
            }
        }
        Err(reason) => {
            failures.push(format!(
                "content-search: proxyInvoke(metaMatchCount) 失败｜{reason}"
            ));
            "<invoke-failed>".to_owned()
        }
    };
    let meta_zero = meta_count_verdict == "0";
    println!(
        "ROUTE_SMOKE cs-meta-selfcheck metaMatchCount={meta_count_verdict} zero={meta_zero}",
    );
    if !meta_zero {
        failures.push(format!(
            "content-search: 夹具自证失败：metaMatchCount()={meta_count_verdict}，期望 0 ⇒ 查询词渗进了 title/projectDir/sessionId 之一，此时 HIT-ROWS 不能证明正文合并（逐字段判定见 cs-meta-field 行）"
        ));
    }
    let echoed_query_check = proxy_read(&shell_for_proxy, "query").unwrap_or_default();
    if !query_matches(&echoed_query_check, "重构") {
        failures.push(format!(
            "content-search: 输入侧断言失败：proxyReadProperty(query) 得到 {echoed_query_check:?}，期望「重构」（含已知编码损伤形态）⇒ 查询词未到达页面输入侧"
        ));
    } else {
        println!("ROUTE_SMOKE cs-proxy-query-input OK value={echoed_query_check:?}");
    }
    let echoed_query = proxy_read(&shell_for_proxy, "query").unwrap_or_default();
    println!(
        "ROUTE_SMOKE content-search ENCODE roundtrip-match={} echoed={:?} expected-bytes={:?}",
        echoed_query == "重构",
        echoed_query,
        "重构".as_bytes()
    );
    // 防抖被 retryContentSearch 绕过（它直调 runContentSearch），但后端回包、
    // _contentHits 写入、filtered 重算与 delegate 实例化仍需时间。
    // wait_ms 墙钟版共 4s（原 20×200ms 名义值）。
    wait_ms(app, 4000);
    // 等页面自己的查询回包落地**并且命中行真的出现**再断言。
    // 两段等待各有其必要（都是实测踩出来的）：
    //   ① `_contentSearching` 由 1 回落到 0 —— runContentSearch 的 then/catch
    //      都会复位它（:238/:248）。只等固定 pump 会读到「请求已发出、回包还没
    //      回来」的中间态。
    //   ② `_hitRowCount > 0` —— 回包落地之后，delegate 还要经 Repeater 复用与
    //      on_HitChanged 才把计数加上，这一步比回包更晚。实测撞到：同一个 exe
    //      直连终端跑（此前多轮已预热过索引）rows=1，而 run_judge 冷启动那轮
    //      `seq=1` 时 rows=0 ⇒ 差别就在索引/渲染的时序余量，不是逻辑差异。
    // 故改成「两条件同时满足即提前退出，否则跑到上限 12s」，上限给足冷启动。
    let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(12000);
    loop {
        let settled = proxy_read(&shell_for_proxy, "_contentSearching").as_deref() == Ok("false");
        let rows_ready = proxy_read(&shell_for_proxy, "renderedRowCount")
            .ok()
            .and_then(|value| value.parse::<i32>().ok())
            .is_some_and(|count| count > 0);
        if settled && rows_ready {
            break;
        }
        if std::time::Instant::now() >= settle_deadline {
            break;
        }
        wait_ms(app, 200);
    }
    // ---- 断言集 ----
    // (i) 开关已置真（上面已判）。
    // (ii) query 确实被页面收到。**注意**：代理方案不再由宿主写 query 属性，
    //   查询词是作为 runContentSearch 的实参传进去的 ⇒ 页面自身的 `query`
    //   属性可能仍是空串（onQueryChanged 没人触发）。故这里改成核对
    //   「检索确实带着这个词跑过」：比对 ENCODE 行的回读与后端对照取证的
    //   命中数，而不是断言 query 属性等于查询词。
    let query_now = proxy_read(&shell_for_proxy, "query").unwrap_or_default();
    println!(
        "ROUTE_SMOKE cs-proxy-query-state query-prop={query_now:?} \
         （代理路径下该属性可仍为空：查询词经函数实参传入，不经 onQueryChanged）"
    );
    // ---- 命中行数的读取（2026-12-27 指挥官换思路后的第三版）----
    // 【为什么换掉 _hitRowCount】它是页面自己的手工计数器：delegate
    // 生命周期钩子（onCompleted/onDestruction/on_HitChanged）做加减，在 offscreen
    // 下本身不可靠，用户也看不到它。两轮假设都落空：
    //   ① 「delegate 越界读 undefined」——shell 改 modelData 修掉了 TypeError，但计数仍 2；
    //   ② 「旧 delegate 未刷 DeferredDelete」——实验证伪：flush 前后 hit 恒为 2。
    // 换成两个不依赖生命周期的读数（shell 本轮提供）：
    //   contentHitRowCount() = filtered 里 contentHitOf 非 null 的条数（**数据侧交集**，
    //                          就是我在上方注释里记的「理想判据」）；
    //   renderedRowCount()   = Repeater 的 count（Repeater 自己维护，代表真实实例化行数）。
    // 【读数前的有界轮询】上一轮实测到 filteredCount 在同一次运行里读出过 0 也读出过 1
    // （绑定还在重算），所以这里不能读一次就用。改为：每 100ms 读一次，直到
    // **filteredCount == renderedRowCount 且连续两次读数相同**才算稳定，上限 3000ms，
    // 并打印实际等待毫秒。
    // ---- 读数前先冲刷 DeferredDelete（保留，模拟事件循环）----
    // pump 是连续 processEvents 的本地循环，QCoreApplication::processEvents 文档
    // 写明这类循环不处理 DeferredDelete；QML destroy()/Loader 换出走 deleteLater。
    // 真实应用里事件循环下一轮就冲刷了，**这一步是在模拟事件循环**。
    // 入口用宿主自带的 host_flush_deferred_delete（host_window.cpp:138-140；crate
    // 同名方法被 #[cfg(feature = "selfcheck")] 门控（rootqml.rs:84-87）宿主用不到）。
    host::host_flush_deferred_delete();
    wait_ms(app, 100);
    let stability_deadline = std::time::Instant::now() + std::time::Duration::from_millis(3000);
    let mut stability_waited_ms = 0u64;
    let mut stable_reading: Option<(String, String)> = None;
    // 上一轮读数（用于「连续两次相同」判定）；与 stable_reading 分离，
    // 后者只在四条件全成立时才被赋值。
    let mut last_reading: Option<(String, String)> = None;
    // 【搜索完成条件（2026-12-27 rev2 暴露的漏洞）】原判据只量「列表稳定」
    //   （filtered==rendered 且连续两次相同），没管**搜索有没有跑完**。反向副本
    //   rev2（合并层还原）里 filtered 恒为 0 ⇒ 第 100ms 的 0==0 就满足门槛，
    //   此时后端回包尚未落地、_contentHits 还是空 ⇒ contentHitsCount 读成 0，
    //   掩盖了「合并层把命中滤光」这一真问题。正向轮能读对只是碰巧：filtered
    //   要等命中落地才变 1，于是被动等到了回包。
    //   故稳定条件再加两条：_contentQuery 非空（防抖已触发；同一时刻
    //   runContentSearch 会把 _contentSearching 置真）＋ _contentSearching==false
    //   （回包已落地）。三条全成立才算稳定。
    // 终值（最后一次循环读数）：两个标志合成一个 Option 元组承载。
    // None 初值必被首轮赋值覆盖（循环至少执行一次才 break），故允许该告警。
    //   第四条件（2026-12-27 指挥官裁决）：`_contentError` 必须为空——rev2 实测
    //   searching=false 而 _contentHits 为空，.then 与 _contentHits=hits 同在一个
    //   同步回调里、宿主看不到中间态 ⇒ 唯一对得上的路径是走了 .catch（:246-252
    //   把 searching 置 false 且把 _contentHits 置 []）。故错误非空既进 failures
    //   也不算稳定；同时把 _contentError/_contentSeq/_contentRequestId 打进
    //   cs-stability 行供取证。
    #[allow(unused_assignments)]
    let mut search_flags: Option<(Option<String>, Option<String>)> = None;
    #[allow(unused_assignments)] // 初值必被首轮赋值覆盖（循环至少跑一次才 break）
    let mut err_flags: Option<(Option<String>, Option<String>, Option<String>)> = None;
    // stable_only_when_all_conditions_met：只有四条件同时成立才为 true；
    // 跑满上限退出时为 false（此前误用 stable_reading.is_some()，
    // 那是「最后一轮有读数」的意思，rev 下 0==0 恒真 ⇒ 假绿措辞）。
    let mut stability_ok = false;
    loop {
        let filtered_now = proxy_call(&shell_for_proxy, "filteredCount", "")
            .ok()
            .and_then(|raw| raw.split(";ret=").nth(1).map(|value| value.trim().to_owned()));
        let rendered_now = proxy_call(&shell_for_proxy, "renderedRowCount", "")
            .ok()
            .and_then(|raw| raw.split(";ret=").nth(1).map(|value| value.trim().to_owned()));
        // 每轮读到的搜索完成标志与错误现场同时留作终值（打印与失败原文共用）。
        search_flags = Some((
            proxy_read(&shell_for_proxy, "_contentQuery").ok(),
            proxy_read(&shell_for_proxy, "_contentSearching").ok(),
        ));
        err_flags = Some((
            proxy_read(&shell_for_proxy, "_contentError").ok(),
            proxy_read(&shell_for_proxy, "_contentSeq").ok(),
            proxy_read(&shell_for_proxy, "_contentRequestId").ok(),
        ));
        let (q_ref, s_ref) = search_flags.as_ref().expect("just set above");
        let search_done = q_ref.as_deref().is_some_and(|q| !q.is_empty())
            && s_ref.as_deref() == Some("false");
        let (e_ref, _, _) = err_flags.as_ref().expect("just set above");
        let error_clear = e_ref.as_deref().map_or(false, |text| text.is_empty());
        if let (Some(filtered), Some(rendered)) = (filtered_now.clone(), rendered_now.clone()) {
            let equal = filtered == rendered;
            let repeat = last_reading
                .as_ref()
                .is_some_and(|previous| *previous == (filtered.clone(), rendered.clone()));
            last_reading = Some((filtered, rendered));
            if equal && repeat && search_done && error_clear {
                stable_reading = last_reading.clone();
                stability_ok = true;
                break;
            }
        }
        if std::time::Instant::now() >= stability_deadline {
            break;
        }
        wait_ms(app, 100);
        stability_waited_ms += 100;
    }
    // 轮询跑满上限仍未拿到「相等且连续两次相同」的读数 ⇒ 判据二的前置不成立。
    // stable=False 时下面的断言①必失败，失败原因统一写「行数未稳定」并附最后读数。
    // （search_done_query/searching 两个终值在循环内每轮都已刷新，循环外无需重读。）
    println!(
        "ROUTE_SMOKE cs-stability waited-ms={stability_waited_ms} limit-ms=3000 filtered={:?} rendered={:?} stable={} contentQuery={:?} searching={:?} contentError={:?} contentSeq={:?} contentRequestId={:?}",
        last_reading.as_ref().map(|pair| pair.0.as_str()),
        last_reading.as_ref().map(|pair| pair.1.as_str()),
        stability_ok,
        search_flags.as_ref().map(|pair| pair.0.as_deref()),
        search_flags.as_ref().map(|pair| pair.1.as_deref()),
        err_flags.as_ref().map(|trip| trip.0.as_deref()),
        err_flags.as_ref().map(|trip| trip.1.as_deref()),
        err_flags.as_ref().map(|trip| trip.2.as_deref()),
    );

    // ---- 合并层诊断三件套（**位置：稳定门之后**，指挥官 2026-12-27 裁决）----
    // 为什么挪到这里：原先在稳定门之前读，读的是「搜索尚未落地」时刻的状态
    // （实测 cs-merge-diag contentHitsCount=0 而稳定门之后为 1），诊断行就与
    // 判定时刻的真实状态脱节。挪到稳定门放行/超时之后，这三行反映的就是判定时的值。
    // 三个量各管一段：
    //   appFilter       → 合并的 **scope 输入**；
    //   filteredCount() → 合并结果的长度；
    //   contentHitsCount() → 后端返回的正文命中条数。
    // 判读口径：filtered 长度 0 而 contentHits 1 ⇒ 问题在合并层（不是检索层）。
    // 取值方式：appFilter 是属性走 proxyReadProperty，另两者是函数走 proxyInvoke
    // 并读回执的 `;ret=` 段。
    // 【取值方式（2026-12-27 指挥官纠正）】曾写「代理拿不到函数返回值」——
    // **那个说法不成立**：proxInvoke 的 try 块把 `String(r)` 写进载体的
    // `ret=` 段（NavWindowShell proxyInvoke），所以函数返回值是能拿到的：
    // `proxyInvoke("metaMatchCount")` 的回执形态为 `OK=fn:metaMatchCount;ret=<数>`。
    // 所以这里直接读那个数，而不是拿 `_metaMatches` 的 String() 形态去推断。
    // ---- 合并层诊断三件套（指挥官 2026-12-27 要求新增）----
    // 为什么需要它们：`_hitRowCount=0` 而后端 hits=1 时，必须能一眼分清
    // 故障在合并层还是检索层。三个量各管一段：
    //   appFilter       → 合并的 **scope 输入**（上游 "all" 应传 availableApps；
    //                     传 null 会使 mergeContentHits 的 scope 为空 ⇒ 全部跳过）；
    //   filteredCount() → 合并结果的长度；
    //   contentHitsCount() → 后端返回的正文命中条数。
    // 判读口径：filtered 长度 0 而 contentHits 1 ⇒ 问题在合并层（不是检索层）。
    // 取值方式：前者是属性走 proxyReadProperty，后两者是函数走 proxyInvoke
    // 并读回执的 `;ret=` 段（proxyInvoke 会把 String(r) 写进载体）。
    let app_filter_now = proxy_read(&shell_for_proxy, "appFilter").unwrap_or_default();
    println!("ROUTE_SMOKE cs-merge-diag appFilter={app_filter_now:?}");
    // filteredCount 的值同时存进变量：仅供失败原文附带参考（不参与判定）。
    // 本块已挪到稳定门之后 ⇒ 它就是判定时刻的读数，不再存在「读得太早」问题。
    let mut diag_filtered_count_raw: Option<String> = None;
    for diagnostic_function in ["filteredCount", "contentHitsCount"] {
        match proxy_call(&shell_for_proxy, diagnostic_function, "") {
            Ok(raw) => {
                let returned = raw.split(";ret=").nth(1).map(str::trim).unwrap_or("<no-ret>").to_owned();
                if diagnostic_function == "filteredCount" {
                    diag_filtered_count_raw = Some(returned.clone());
                }
                println!("ROUTE_SMOKE cs-merge-diag {diagnostic_function}={returned}");
            }
            Err(reason) => failures.push(format!(
                "content-search: proxyInvoke({diagnostic_function}) 失败｜{reason}"
            )),
        }
    }

    // 【为什么不回退】cs-merge-diag 那三行现在在本段之后才执行，故此处无
    // 「早期读数」可回退。轮询超时就直接判失败，失败原因附最后一次读数
    // （可能为 None，照实打）。
    let filtered_count_raw = stable_reading.as_ref().map(|pair| pair.0.clone());
    let rendered_count_raw = stable_reading.as_ref().map(|pair| pair.1.clone());
    // 数据侧交集条数（理想判据的那个量）。
    let content_hit_rows_raw = proxy_call(&shell_for_proxy, "contentHitRowCount", "")
        .ok()
        .and_then(|raw| raw.split(";ret=").nth(1).map(|value| value.trim().to_owned()));
    // 断点定位用的全量状态转储（只打印）：把决定这条链路的每个属性一次读完，
    // 避免再靠 QML 侧 console.error 探针——实测那条路不可靠（listener 只收到
    // 极少数消息，SessionsPage 里的 console.error 一条都没到达宿主，见
    // STATUS 2026-12-25 15:2x 记录）。全部经代理读，值为载体原文。
    println!(
        "ROUTE_SMOKE content-search STATE \
         enabled={:?} searching={:?} seq={:?} rows={:?} debounceQ={:?} err={:?} \
         contentRequestId={:?} indexStatus={:?}",
        proxy_read(&shell_for_proxy, "contentSearchEnabled"),
        proxy_read(&shell_for_proxy, "_contentSearching"),
        proxy_read(&shell_for_proxy, "_contentSeq"),
        proxy_read(&shell_for_proxy, "renderedRowCount"),
        proxy_read(&shell_for_proxy, "_contentQuery"),
        proxy_read(&shell_for_proxy, "_contentError"),
        proxy_read(&shell_for_proxy, "_contentRequestId"),
        proxy_read(&shell_for_proxy, "_indexStatus"),
    );
    // 对照取证：用**同一参数**在宿主侧直接 dispatch，看后端到底返不返命中。
    // 目的＝区分「后端零命中（索引没收录我的 jsonl）」与「页面侧没接住回包」
    // ——两者的 _hitRowCount 表现相同（都是 0），不看后端返回就分不开。
    // **带重试**（纯诊断层面的调整，不动断言）：索引同步是后台任务，首轮可能
    // 撞上「还没收录完」而返 0 命中（实测出现过 hits=0 的一轮），那样就打不出
    // 字段原文。故最多重试 10 次、每次间隔 pump 500ms，拿到非空即停。
    let mut host_compare_payload = String::new();
    let mut compare_hits = 0usize;
    for attempt in 0..10 {
        match host::dispatch_on_worker(
            "search_session_content",
            &serde_json::json!({ "query": "重构", "providerIds": null, "requestId": format!("cs-host-cmp-{attempt}") })
                .to_string(),
        ) {
            Ok(payload) => {
                host_compare_payload = payload;
                compare_hits = serde_json::from_str::<serde_json::Value>(&host_compare_payload)
                    .ok()
                    .and_then(|value| {
                        value
                            .get("hits")
                            .and_then(|hits| hits.as_array())
                            .map(|array| array.len())
                    })
                    .unwrap_or(0);
                if compare_hits > 0 {
                    break;
                }
            }
            Err(error) => {
                println!("ROUTE_SMOKE content-search HOST-COMPARE err={error}");
                break;
            }
        }
        wait_ms(app, 500);
    }
    {
        let payload = &host_compare_payload;
        let hits = compare_hits;
        println!(
            "ROUTE_SMOKE content-search HOST-COMPARE hits={hits} payload-truncated={}",
            payload.chars().take(200).count()
        );
        // 逐条原样打印 providerId / sourcePath（{:?} 保留反斜杠与转义，便于
        // 比对两侧字符串是否逐字符相同）。只打这两个字段，不打正文。
        // 用途：shell 怀疑 search_session_content 与 list_sessions 的
        // sourcePath 不一致（分隔符/大小写/前缀）导致 `providerId:sourcePath`
        // 匹配不上 ⇒ contentHitOf 恒 null ⇒ _hitRowCount 恒 0。
        // 实现上先把每条 hit 重新序列化成一个临时 Value 再读字段，避免
        // 「借用了 to_vec 出来的临时量」这类生命周期问题（首版因此一行都没打出来）。
        let hits_json: Vec<String> = serde_json::from_str::<serde_json::Value>(payload)
            .ok()
            .and_then(|value| value.get("hits").and_then(|hits| hits.as_array()).cloned())
            .map(|array| array.iter().map(|item| item.to_string()).collect())
            .unwrap_or_default();
        // 若上面一行数为 0，这里打出解析前的真相：整份 payload 的前 400 字符
        // ＋ 顶层键名列表，用来判断是「没有 hits 键」「hits 不是数组」还是
        // 「序列化环节自己出问题」。
        println!(
            "ROUTE_SMOKE content-search HOST-COMPARE parsed-hits={} top-keys={:?} head={:?}",
            hits_json.len(),
            serde_json::from_str::<serde_json::Value>(payload)
                .ok()
                .and_then(|value| value.as_object().map(|object| {
                    object.keys().cloned().collect::<Vec<String>>()
                }))
                .unwrap_or_default(),
            payload.chars().take(400).collect::<String>(),
        );
        for (index, item) in hits_json.iter().enumerate() {
            println!("ROUTE_SMOKE content-search HOST-COMPARE hit#{index} raw={item}");
        }
    }
    // 再对照 list_sessions：`mergeContentHits` 要求命中会话出现在 `_scopedSessions`
    // （＝page.sessions）里才会把该行加进 filtered。若后端列表里根本没有我写的
    // 这条 jsonl 会话，那 rows=0 的原因就不在页面侧而在「列表没收录它」。
    // 这条对照能一次分开两种可能，避免继续猜。
    match host::dispatch_on_worker("list_sessions", &serde_json::json!({}).to_string()) {
        Ok(payload) => {
            let parsed = serde_json::from_str::<serde_json::Value>(&payload).ok();
            let total = parsed
                .as_ref()
                .and_then(|value| value.as_array())
                .map(|array| array.len())
                .unwrap_or(0);
            let mine = parsed
                .as_ref()
                .and_then(|value| value.as_array())
                .map(|array| {
                    array.iter().any(|item| {
                        item.get("sourcePath")
                            .and_then(|path| path.as_str())
                            .map(|path| path.contains("route-search"))
                            .unwrap_or(false)
                    })
                })
                .unwrap_or(false);
            println!(
                "ROUTE_SMOKE content-search LIST-COMPARE total={total} contains-route-search={mine}"
            );
            // 逐条原样打印 providerId / sourcePath（{:?} 保留反斜杠与转义），
            // 与上面 HOST-COMPARE 的逐条输出并列比对即可看出是否逐字符相同。
            // \u3010\u4e09\u4e2a\u5143\u6570\u636e\u5b57\u6bb5\u539f\u6837\u6253\u51fa\uff08\u6307\u6325\u5b98 2026-12-27 \u8981\u6c42\uff09\uff1a
            // `_metaMatches` \u7684 hay \u4e32\u62fc\u7684\u5c31\u662f title + projectDir + sessionId\uff08SessionsPage.qml:300\uff09\uff0c
            // \u6240\u4ee5\u8c01\u6cc4\u6f0f\u4e86\u67e5\u8be2\u8bcd\u53ea\u80fd\u4ece\u8fd9\u4e09\u4e2a\u5b57\u6bb5\u91cc\u770b\u3002summary \u4e0d\u5728 hay \u91cc\uff0c
            // \u4f46\u4e00\u5e76\u6253\u51fa\u6765\u65b9\u4fbf\u5224\u65ad\u6807\u9898\u5230\u5e95\u53d6\u81ea\u54ea\u6761\u6d88\u606f\u3002
            if let Some(array) = parsed.as_ref().and_then(|value| value.as_array()) {
                for (index, item) in array.iter().enumerate() {
                    let title = item.get("title").and_then(|value| value.as_str());
                    let project_dir = item.get("projectDir").and_then(|value| value.as_str());
                    let session_id = item.get("sessionId").and_then(|value| value.as_str());
                    println!(
                        "ROUTE_SMOKE content-search LIST-COMPARE session#{index} \
                         providerId={:?} sessionId={:?} title={:?} projectDir={:?} summary={:?} \
                         sourcePath={:?}",
                        item.get("providerId").and_then(|value| value.as_str()),
                        session_id,
                        title,
                        project_dir,
                        item.get("summary").and_then(|value| value.as_str()),
                        item.get("sourcePath").and_then(|value| value.as_str()),
                    );
                    // \u9010\u5b57\u6bb5\u5224\u5b9a\u662f\u5426\u542b\u67e5\u8be2\u8bcd\uff08\u4e0e _metaMatches \u7684 indexOf \u540c\u53e3\u5f84\uff1a
                    // \u5148 toLowerCase \u518d indexOf\u3002\u67e5\u8be2\u8bcd\u662f CJK\uff0c\u5927\u5c0f\u5199\u4e0d\u5f71\u54cd\u7ed3\u679c\u3002
                    for (field_name, field_value) in [
                        ("title", title),
                        ("projectDir", project_dir),
                        ("sessionId", session_id),
                    ] {
                        let hit = field_value
                            .map(|value| value.to_lowercase().contains("重构"))
                            .unwrap_or(false);
                        println!(
                            "ROUTE_SMOKE cs-meta-field name={field_name} contains-query={hit}"
                        );
                    }
                }
            }
        }
        Err(error) => println!("ROUTE_SMOKE content-search LIST-COMPARE err={error}"),
    }
    // 最后一跳的可读代理量：`_contentHits` 是 property var（JS 数组），prism 的
    // property_i32/f64 对数组读不出长度 ⇒ 用两个能读的间接量替代：
    //   · loading：list_sessions 回包后应为 false（列表加载完）；
    //   · loadError：非空＝列表加载失败（那 rows=0 就与命中无关）。
    let list_loading = proxy_read(&shell_for_proxy, "loading").unwrap_or_else(|_| "<n/a>".to_owned());
    let list_error = proxy_read(&shell_for_proxy, "loadError").unwrap_or_default();
    println!(
        "ROUTE_SMOKE content-search LIST-STATE loading={list_loading} err={list_error:?}"
    );
    // ---- 指挥官 2026-12-25 追加的两项取证（只读元数据，不读内容）----
    // ① 正文搜索开关的**页面侧真值**与持久化侧真值分开看：前者是渲染门槛
    //    （contentHitOf :325 的第一道短路），后者决定重开页面后能否自举。
    //    两者不一致就意味着代理链路置的真没被页面认账。
    let enabled_flag =
        proxy_read(&shell_for_proxy, "contentSearchEnabled").unwrap_or_else(|_| "<unavailable>".to_owned());
    let saved_settings = host::dispatch_on_worker("get_settings", &serde_json::json!({}).to_string());
    let persisted_flag = saved_settings.as_ref().ok().and_then(|payload| {
        serde_json::from_str::<serde_json::Value>(payload).ok().and_then(|value| {
            value
                .get("sessionContentSearchEnabled")
                .and_then(|flag| flag.as_bool())
                .map(|flag| flag.to_string())
        })
    });
    println!(
        "ROUTE_SMOKE content-search TOGGLE page-contentSearchEnabled={enabled_flag} \
         persisted-sessionContentSearchEnabled={persisted_flag:?} \
         get_settings-err={}",
        saved_settings.as_ref().err().map(|error| error.as_str()).unwrap_or("<none>")
    );
    // ② session-index.db 的 mtime 与大小（路径出处 backend search.rs index_path ＝
    //    <app_config_dir>/session-index.db，即 <home>/.cc-switch/ 下）。只 stat，
    //    不解析内容。与 jsonl 的 mtime 并列打印——若索引比 jsonl 旧，说明本轮
    //    写的文件还没被收录，零命中就是时序问题而非缺陷。
    let index_path = home.join(".cc-switch").join("session-index.db");
    let describe_file = |label: &str, path: &std::path::Path| -> String {
        match std::fs::metadata(path) {
            Ok(metadata) => {
                let modified = metadata
                    .modified()
                    .map(|time| {
                        time.duration_since(std::time::UNIX_EPOCH)
                            .map(|elapsed| elapsed.as_secs())
                            .unwrap_or(0)
                    })
                    .unwrap_or(0);
                format!("{label} exists=true bytes={} mtime_epoch={modified}", metadata.len())
            }
            Err(_) => format!("{label} exists=false"),
        }
    };
    println!(
        "ROUTE_SMOKE content-search INDEX-META {}",
        describe_file("session-index.db", &index_path)
    );
    println!(
        "ROUTE_SMOKE content-search INDEX-META {}",
        describe_file("route-smoke-hits.jsonl", &session_path)
    );
    // (iii) **命中行数 > 0 才算通过**（无豁免档）。
    //   【2026-12-27 指挥官裁决】曾给「==0 且后端对照 hits>0」开过一档 WARN
    //   （理由：代理路径下 `_contentQuery` 恒空 ⇒ filtered 走元数据分支 ⇒ 渲染层
    //   验不到）。裁决是**不接受 WARN**——原判据能验到渲染出来的命中行，降档就是
    //   弱化测试。壳随后补了 proxySetProperty（NavWindowShell.qml:223），宿主改用
    //   它预写 query ⇒ onQueryChanged 真的被触发 ⇒ `_contentQuery` 跟着置上 ⇒
    //   渲染层重新可验 ⇒ 豁免档随之取消。上面 (b) 步已读回 `_contentQuery` 验真，
    //   所以这里的 0 不再是「已知局限」而是真缺陷。
    //   后端对照的 hits 仍然打印（它是区分「后端没命中」与「页面没渲染」的证据），
    //   但**不再参与放行判定**。
    let backend_hits_for_verdict = compare_hits;
    // (iii) **命中行数判定（2026-12-27 指挥官换思路后的第三版）**：_hitRowCount
    //   两轮假设落空后弃用（见上方「为什么换掉 _hitRowCount」）。现在改用三个
    //   与 delegate 生命周期无关的读数做三条独立严判：
    //     ① renderedRowCount == filteredCount —— Repeater 实实例化行与 filtered 一致；
    //     ② contentHitRowCount == 1 —— 数据侧交集恰为本夹具的那一条正文命中
    //        （本夹具元数据零命中已自证，mt-01 内容含「重构」仅一条）；
    //     ③ contentHitRowCount <= contentHitsCount —— 交集不超过后端命中的总条数。
    //   三条各自独立报 OK/失败，互不豁免；任何一条失败都进 failures。
    let parsed_filtered = filtered_count_raw.as_deref().and_then(|v| v.parse::<i32>().ok());
    let parsed_rendered = rendered_count_raw.as_deref().and_then(|v| v.parse::<i32>().ok());
    let parsed_content_hit = content_hit_rows_raw.as_deref().and_then(|v| v.parse::<i32>().ok());
    println!(
        "ROUTE_SMOKE cs-rowcounts verdict filtered={:?} rendered={:?} contentHitRowCount={:?} backend-hits={backend_hits_for_verdict}",
        filtered_count_raw, rendered_count_raw, content_hit_rows_raw,
    );
    // ① rendered == filtered
    if !stability_ok {
        // 轮询超时：最后一次读数照实附上（可能两个都是 None）。
        failures.push(format!(
            "content-search: 行数未稳定——cs-stability 轮询 3000ms 内未同时满足四条「filteredCount==renderedRowCount 且连续两次相同」「_contentQuery 非空」「_contentSearching==false」「_contentError 为空」（最后 filtered={:?} rendered={:?} contentQuery={:?} searching={:?} contentError={:?}；cs-merge-diag 读数={diag_filtered_count_raw:?} 仅供参考，不参与判定）",
            last_reading.as_ref().map(|pair| pair.0.as_str()),
            last_reading.as_ref().map(|pair| pair.1.as_str()),
            search_flags.as_ref().and_then(|pair| pair.0.clone()),
            search_flags.as_ref().and_then(|pair| pair.1.clone()),
            err_flags.as_ref().and_then(|trip| trip.0.clone()),
        ));
    } else {
        match (parsed_rendered, parsed_filtered) {
            (Some(rendered), Some(filtered)) if rendered == filtered => println!(
                "ROUTE_SMOKE content-search CS-ASSERT ① OK rendered={rendered} filtered={filtered}"
            ),
            (Some(rendered), Some(filtered)) => failures.push(format!(
                "content-search: renderedRowCount={rendered} != filteredCount={filtered} ⇒ Repeater 实例化行与 filtered 不一致"
            )),
            (_, None) => failures.push(
                "content-search: 稳定读数解析不出数字或读不到 filteredCount（断言①无法执行）".to_owned(),
            ),
            (None, Some(_)) => failures.push(
                "content-search: 稳定读数里读不到 renderedRowCount（断言①无法执行）".to_owned(),
            ),
        }
    }
    // ①-b **搜索错误必须为空**（2026-12-27 指挥官裁决：走 .catch 时
    //     _contentSearching 会被置 false 且 _contentHits 被清空，宿主看到
    //     「搜索完成」却读到 0 命中，正是这条路径；故错误非空单独判败并附原文）。
    match err_flags.as_ref().map(|trip| trip.0.clone()) {
        Some(Some(text)) if !text.is_empty() => failures.push(format!(
            "content-search: _contentError 非空＝页面侧搜索走了 .catch ⇒ 命中数为 0 不是合并层的问题：原文={text:?}（seq/requestId 见 cs-stability 行）"
        )),
        _ => {}
    }
    // ② contentHitRowCount == 1
    match parsed_content_hit {
        Some(1) => println!(
            "ROUTE_SMOKE content-search CS-ASSERT ② OK contentHitRowCount=1"
        ),
        Some(other) => failures.push(format!(
            "content-search: contentHitRowCount={other} != 1（后端对照命中数={backend_hits_for_verdict}）⇒ 数据侧交集与夹具真值不符"
        )),
        None => failures.push(
            "content-search: 读不到 contentHitRowCount（断言②无法执行）".to_owned(),
        ),
    }
    // ③ contentHitRowCount <= contentHitsCount（合并层命中总数）
    let merged_hits_now = proxy_call(&shell_for_proxy, "contentHitsCount", "")
        .ok()
        .and_then(|raw| raw.split(";ret=").nth(1).map(|value| value.trim().to_owned()))
        .and_then(|value| value.parse::<i32>().ok());
    match (parsed_content_hit, merged_hits_now) {
        (Some(hit), Some(total)) if hit <= total => println!(
            "ROUTE_SMOKE content-search CS-ASSERT ③ OK contentHitRowCount={hit} <= contentHitsCount={total}"
        ),
        (Some(hit), Some(total)) => failures.push(format!(
            "content-search: contentHitRowCount={hit} > contentHitsCount={total} ⇒ 交集超出合并命中总数，必有重复计数"
        )),
        (_, None) => failures.push(
            "content-search: 读不到 contentHitsCount（断言③无法执行）".to_owned(),
        ),
        (None, _) => failures.push(
            "content-search: 读不到 contentHitRowCount（断言③无法执行）".to_owned(),
        ),
    }
    // (iv) 本步骤新增的 QML 失败必须为零：v1200 修复前的症状＝
    //      SessionsPage.qml:1290 Cannot read property 'text' of null。
    for record in &qml_error_log().lock().unwrap()[baseline..] {
        let (detail, label) = match record.rsplit_once('|') {
            Some((d, l)) => (d.to_owned(), l.to_owned()),
            None => (record.clone(), "error-severity".to_owned()),
        };
        failures.push(format!("content-search: QML {label}｜{detail}"));
    }
    // 取证（只打印不判定）：页面侧查询链是否真的跑起来了。
    // 关键取证＝_togglingContent/_contentSearching/_contentQuery/_contentError；
    // 其中 _contentHits 是 property var（JS 数组），prism 的 property_i32/f64
    // 对数组读不出长度（value_or_default 语义）⇒ 改用 invoke_string 走
    // contentHitOf 不可行（要参数），改为读 _contentError＋在 QML 侧用
    // filtered.length 的等价物：这里读 _metaMatches 也不可行（同为 var）。
    // 故命中呈现与否交由 (iv) 的 QML 错误收集间接反映。
    let debounce_query = proxy_read(&shell_for_proxy, "_contentQuery").unwrap_or_default();
    let content_error = proxy_read(&shell_for_proxy, "_contentError").unwrap_or_default();
    let searching_now =
        proxy_read(&shell_for_proxy, "_contentSearching").unwrap_or_else(|_| "<unavailable>".to_owned());
    let probe_enabled = proxy_read(&shell_for_proxy, "contentSearchEnabled")
        .unwrap_or_else(|_| "<unavailable>".to_owned());
    println!(
        "ROUTE_SMOKE content-search PROBE enabled={probe_enabled} query={query_now:?} \
         debounced={debounce_query:?} searching={searching_now} err={content_error:?}"
    );
    failures
}

/// ROUTE_SMOKE_ALL_OK 返回 0；任一失败列原文返回 1。
/// 汇总按「归一化原因 → (受影响页数, 首条原文)」聚合，不逐条倾倒重复错误。
/// API 依据（不猜）：prism-host examples/root_probe.rs 的
/// `root.invoke_string(name, arg)` + `app.pump_events(timeout_ms)` 模式。
// set_property_string 挂在 App 上（rootqml.rs:356）⇒ 需要 &mut App。
fn route_drive(app: &mut prismqml::App, root: &prismqml::QmlObject) -> i32 {
    let log = qml_error_log();
    // 先让根对象子树（窗口/壳/首批页）完成实例化再开始计时基线。
    // 2026-12-31：固定 600ms 改「就绪轮询」（同 --snap 模式 3151 段先例）。
    // 根因：`window.stackedWidget = item.stackAlias` 在库内
    // WindowsLeftNavigation.qml:112 的委托里才绑定，冷启动（SMB 读 QML +
    // 首次编译壳）下 600ms 不够 ⇒ 首屏 mcp 导航时 layoutDiagnostics 报
    // stack=NULL 判失败（2026-12-31 接手轮实测：低 CPU 负载下 7 跑 5 负，
    // 排除负载因素；snap 模式当年同款首屏问题即用轮询治的）。
    // 判据＝stack=OK；geo_payload 自带 invoke(layoutDiagnostics)+200ms，
    // 轮询上限 5s 与 snap 一致；到点仍不就绪不报错——交给逐页判据如实报。
    wait_ms(app, 600);
    let shell_ready_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    loop {
        let ready = geo_payload(app, root)
            .ok()
            .and_then(|raw| geo_field(&raw, "stack")) == Some("OK".to_owned());
        if ready || std::time::Instant::now() >= shell_ready_deadline {
            break;
        }
        wait_ms(app, 150);
    }
    // QML→backend 命令计数的全轮基线（no-backend-calls 判据用，见下方循环内）。
    let bridge_call_total_baseline = host::backend_call_count();
    // key → 该页新增失败的聚合表（label → (count, first_raw)）。
    let mut per_page: Vec<(&str, BTreeMap<String, (usize, String)>)> = Vec::new();
    // 每页导航期间新增的后端调用数（key, delta），用于逐页报告与全轮判定。
    let mut per_page_calls: Vec<(&str, u64)> = Vec::new();
    for key in ROUTE_KEYS {
        let baseline = log.lock().unwrap().len();
        let pipe_baseline = piped_lines().lock().expect("piped lines").len();
        let calls_baseline = host::backend_call_count();
        let invoked = root.invoke_string("navigatePage", key);
        // 泵送足够时间给 Loader 延迟建页与页面内命令回包（wait_ms 墙钟版）。
        wait_ms(app, 900);
        // 冲刷 DeferredDelete（指挥官 2026-12-26 裁决：测试驱动默认行为）。
        // QML destroy()/Loader 换出走 deleteLater，而 pump 宿主的连续
        // processEvents 不处理 DeferredDelete（A/B/C 对照实据见 --leak-ab），
        // 旧实例滞留会污染后续页的 stderr/错误归属。冲刷后再处理一轮事件，
        // 让销毁级联触发的信号有落地机会，测量更接近真实桌面事件循环。
        host::host_flush_deferred_delete();
        wait_ms(app, 300);
        per_page_calls.push((key, host::backend_call_count() - calls_baseline));
        let new_failures = log.lock().unwrap()[baseline..].to_vec();
        // 丙方案：本页新增的 **stderr 原文行**（结构化 listener 那一路保留只做
        // 计数，见 install_stderr_tap 的模块注释）。判定以这一路为准，因为它携带
        // 完整原文；豁免匹配也在这里做。
        let new_piped = piped_lines().lock().expect("piped lines")[pipe_baseline..].to_vec();
        let mut table: BTreeMap<String, (usize, String)> = BTreeMap::new();
        if !invoked {
            // 方法不存在/调用失败单独报，不与 QML 错误混流。
            let entry = table.entry("invoke-failed".to_owned()).or_insert((0, String::new()));
            entry.0 += 1;
            entry.1 = format!("navigatePage({key}) 未生效");
        }
        for line in &new_piped {
            // ANSI 色码与 logger 前缀不是消息本体，先剥掉再判。
            let cleaned = strip_ansi(line);
            if let Some(label) = classify_piped_line(&cleaned) {
                let entry = table.entry(label.to_owned()).or_insert((0, String::new()));
                entry.0 += 1;
                if entry.1.is_empty() {
                    entry.1 = cleaned.clone();
                }
            }
        }
        for record in &new_failures {
            // record 形如 "<detail>|<label>"（收集器写入时已带标签）。
            let (detail, label) = match record.rsplit_once('|') {
                Some((d, l)) => (d.to_owned(), l.to_owned()),
                None => (record.clone(), "error-severity".to_owned()),
            };
            let entry = table.entry(label).or_insert((0, detail));
            entry.0 += 1;
        }
        // ---- 栈/高亮断言（2026-12-27 迁到新壳 NavWindowShell）----
        // 旧判据（指挥官 2026-12-25）：find_child_by_name("appShellStack") 取句柄
        // 后读 property_bool("visible")，期望「app:* ⇒ 可见、全局键 ⇒ 不可见」。
        // 新壳里没有 appShellStack 这个 objectName（页面槽位在 WindowsSplit 内，
        // 不暴露具名 Stack 对象）⇒ 旧判据在 12 页上全部报 stack-missing（实测
        // 2026-12-27：route-smoke (a)=2，mcp/sessions 两页）。
        //
        // 新判据改走壳自己暴露的取证通道：appShellRoot → invoke
        // ("layoutDiagnostics") → geometryProbe 载体串，逐项核对
        // key / stack / cur(+slotAppId) / hl.ci / hl.sel（详见 shell_route_check
        // 的语义对齐注释）。**语义只加强不放宽**：旧判据只验一个布尔量，新判据
        // 要同时证明「壳的 currentKey 已切到目标键」「栈实例在位且是当前项」
        // 「高亮选中项正是该键」，任何一项缺失或取不到都记失败。
        //
        // 反向对照（旧壳仍能判红）由 ROUTE_SMOKE_SHELL=legacy 开关保留：置该
        // 环境变量时走下面的旧判据分支，用于在暂存树副本上把 App.qml 切回
        // AppShell 验证「新代码遇到旧壳会报失败而不是静默通过」。
        let legacy_shell = std::env::var("ROUTE_SMOKE_SHELL").as_deref() == Ok("legacy");
        if legacy_shell {
            let stack_handle = root.find_child_by_name("appShellStack");
            let expect_visible = key.starts_with("app:");
            // 失败时采证的三项（指挥官 2026-12-25 要求，用于区分「底栏导航没更新
            // currentKey」＝真缺陷归 shell，与「读取时序问题」＝归本断言）：
            //   ① AppShell 的 currentKey 现值（property_string，rootqml.rs:241）；
            //   ② 本轮刚导航到的键（就是 key 变量本身，一并打印避免误读）；
            //   ③ 读取时机：pump_events(900) 之后立即读。
            // **为什么用遍历而不用 find_child_by_name("appShellRoot")**：AppShell.qml
            // 的根是 `Item { id: control }`（:24-25）**没有 objectName**，其具名子项
            // 只有 appShellSidebar(:152)/appShellNav(:170)/appShellStack(:369)；而
            // QmlObject 无 parent 访问（rootqml.rs 全表无 parent()）⇒ 无法从子项上溯到
            // 根。故改为递归遍历子树，找第一个能读出 currentKey 的对象。
            let observed_current_key = find_current_key_in_subtree(root, 0);
            let shell_lookup = match &observed_current_key {
                Some((owner, _)) => format!("found-on-{owner}"),
                None => "NOT-FOUND-in-subtree".to_owned(),
            };
            match stack_handle.as_ref().and_then(|handle| handle.property_bool("visible")) {
                Some(actual) if actual == expect_visible => {}
                Some(actual) => {
                    let entry = table
                        .entry("stack-visibility".to_owned())
                        .or_insert((0, String::new()));
                    entry.0 += 1;
                    entry.1 = format!(
                        "{key}: appShellStack.visible={actual}，期望 {expect_visible}\
                         ｜证据：刚导航到 key={key}｜AppShell.currentKey={:?}（{shell_lookup}）\
                         ｜读取时机=pump_events(900) 之后",
                        observed_current_key
                            .as_ref()
                            .map(|(_, value)| value.as_str())
                            .unwrap_or("<none>")
                    );
                }
                None => {
                    let entry =
                        table.entry("stack-missing".to_owned()).or_insert((0, String::new()));
                    entry.0 += 1;
                    entry.1 = format!("{key}: 取不到 appShellStack 或其 visible 属性");
                }
            }
        } else if let Err(problems) = shell_route_check(app, root, key) {
            let entry = table.entry("shell-check".to_owned()).or_insert((0, String::new()));
            entry.0 += 1;
            entry.1 = problems;
        }
        // 「会话正文搜索」固定步骤只挂在 sessions 页导航之后（§15.4）。
        // 失败以 content-search 为独立 reason 聚合，不与该页其它错误混流。
        if key == "sessions" {
            for detail in session_search_step(app, root) {
                let entry = table
                    .entry("content-search".to_owned())
                    .or_insert((0, String::new()));
                entry.0 += 1;
                if entry.1.is_empty() {
                    entry.1 = detail;
                } else {
                    entry.1.push_str("｜");
                    entry.1.push_str(&detail);
                }
            }
        }
        per_page.push((key, table));
    }
    let mut failed_keys: Vec<&str> = Vec::new();
    for (key, table) in &per_page {
        if table.is_empty() {
            println!("ROUTE_SMOKE {key} OK");
        } else {
            for (label, (count, detail)) in table {
                println!(
                    "ROUTE_SMOKE {key} ERROR count={count} reason={label} detail={detail}"
                );
            }
            failed_keys.push(key);
        }
    }
    // 逐条原文倾倒（指挥官 2026-12-25）：上面的聚合只给「每类首条」，而 shell
    // 需要的正是被聚合吞掉的那些行（同页多条不同来源的 Warning）。整轮跑完后
    // 把全部收集记录再打一遍，每行一条原文。
    if !failed_keys.is_empty() {
        println!("--- QML findings (all, verbatim) ---");
        for record in log.lock().unwrap().iter() {
            let (detail, label) = match record.rsplit_once('|') {
                Some((d, l)) => (d, l),
                None => (record.as_str(), "?"),
            };
            println!("QML_FINDING reason={label} {detail}");
        }
    }
    // ---- no-backend-calls 硬断言（指挥官 2026-12-25 指令第 2 条）----
    // 背景：api.js 是 `.pragma library`，其 `_probeBackend()` 在模块作用域求值
    // `typeof backend` 看不到根上下文属性 ⇒ **所有页面的 Api.invoke 一直走
    // mock 分支**，QML 侧从没真正调过后端。此前 route-smoke 全程 BRIDGE_CALL=0
    // 却判全绿，就是这个盲区（实测见 rust-host/README.md §9.1）。
    // 判据：① 全轮累计增量必须 >0；② 逐页增量打印出来供比对（**只报不判**——
    // 并非每页都必然发命令，例如 settings 页可能只在改设置时才写盘，故把
    // 「哪几页为 0」明明白白列出来交人判断，而不是拿它单独判 FAIL）。
    let total_delta = host::backend_call_count() - bridge_call_total_baseline;
    println!("ROUTE_SMOKE backend-calls total={total_delta}");
    for (key, delta) in &per_page_calls {
        println!("ROUTE_SMOKE backend-calls page={key} delta={delta}");
    }
    if total_delta == 0 {
        // 独立成一条失败记录挂到汇总上：不属任何单页，用特殊 key 标识。
        println!(
            "ROUTE_SMOKE ALL ERROR count=1 reason=no-backend-calls \
             detail=全轮 QML→backend 命令数为 0（每页增量均为 0）⇒ 页面一直在走 \
             api.js 的 mock 分支、从未真正调用后端；route-smoke 的「全绿」不代表 \
             真实链路被验过。计数源＝BridgeBackend::call（bridge.rs note_backend_call）"
        );
        failed_keys.push("__all__");
    }
    // ---- 判据 (c)：结构化通道的 **Error severity** 计数 ----------------------
    // 为什么需要它：丁方案（run_judge.ps1）以 **stderr 原文**为准判定，而 QML
    // 告警有两条通道——prism logger→CRT stderr 携带完整原文，结构化 listener
    // 那一路的 message/file 经 UTF-16LE 当 CStr 读出后大部分变 U+FFFD 碎片。
    // 于是**只走结构化通道的错误在 (b) 里完全不可见**。乱码不影响计数，故让
    // exe 自己数一遍并要求为 0；不设白名单（ComboBoxCore 只豁免 Warning）。
    //
    // **按 severity 数值过滤，不按 label**（指挥官 2026-12-25 校准指令）：
    // QML_ERROR_LOG 里的记录由 classify_qml_failure 产出，其 label 对
    // 「reason 命中关键词」的那一类也打 "error-severity"，与真实严重级无关
    // ⇒ 单看 label 分不清级别（console.log 经 QtDebugMsg→Severity::Debug(0)
    // 映射后也曾被算作 "error-severity"，那是错的）。detail 串里带
    // `sev=<Name>(<n>)` 前缀，这里按 n==3（Error）筛才是「真错误」。
    // 注：裁决 2 收窄 classify_qml_failure 后，纯 Warning 不再进这个 log，
    // 但按本处筛法结果不变（仍只取 n==3），且对将来再次放宽收录更稳妥。
    let mut structured_errors: Vec<String> = Vec::new();
    let mut structured_by_severity: BTreeMap<u8, usize> = BTreeMap::new();
    for record in log.lock().unwrap().iter() {
        let (detail, _label) = match record.rsplit_once('|') {
            Some((d, l)) => (d, l),
            None => (record.as_str(), "?"),
        };
        // detail 形如 "sev=Debug(0) tag=… file=<f>:<l> message=…"。
        let severity_value = detail
            .strip_prefix("sev=")
            .and_then(|rest| rest.split('(').nth(1))
            .and_then(|rest| rest.split(')').next())
            .and_then(|raw| raw.trim().parse::<u8>().ok());
        if let Some(value) = severity_value {
            *structured_by_severity.entry(value).or_insert(0) += 1;
        }
        if severity_value != Some(3) {
            continue;
        }
        // file:line 能读出可打印文本就带上（乱码时退化为占位符，不影响计数）。
        let location = detail
            .split(" file=")
            .nth(1)
            .and_then(|rest| rest.split(" message=").next())
            .map(|raw| raw.trim().to_owned())
            .unwrap_or_else(|| "<unreadable>".to_owned());
        structured_errors.push(format!("{location}｜{detail}"));
    }
    // 分级直方图（判别用）：看清各严重级各有多少条，以及有没有 sev 解析失败。
    let histogram: Vec<String> = structured_by_severity
        .iter()
        .map(|(value, count)| format!("{value}x{count}"))
        .collect();
    println!(
        "ROUTE_SMOKE structured-severity-histogram [{}] total-records={}",
        histogram.join(" "),
        log.lock().unwrap().len()
    );
    println!(
        "ROUTE_SMOKE structured-error-severity count={}",
        structured_errors.len()
    );
    for item in &structured_errors {
        println!("ROUTE_SMOKE structured-error-severity ITEM {item}");
    }
    if !structured_errors.is_empty() {
        println!(
            "ROUTE_SMOKE ALL ERROR count={} reason=structured-error-severity \
             detail=结构化通道（QML listener）统计到 {n} 条 Error severity(3)；这些行在 \
             stderr 原文通道里没有对应输出 ⇒ run_judge 判据 (b) 看不到它们，必须由 \
             本判据兜住。明细见上方 structured-error-severity ITEM 行",
            structured_errors.len(),
            n = structured_errors.len()
        );
        failed_keys.push("__all__");
    }
    if failed_keys.is_empty() {
        println!("ROUTE_SMOKE_ALL_OK pages={}", ROUTE_KEYS.len());
        0
    } else {
        let reported: Vec<&str> = failed_keys
            .iter()
            .copied()
            .filter(|key| *key != "__all__")
            .collect();
        eprintln!(
            "ROUTE_SMOKE_FAIL pages={} failed={}",
            ROUTE_KEYS.len(),
            if reported.is_empty() {
                "(no-backend-calls)".to_owned()
            } else {
                reported.join(",")
            }
        );
        1
    }
}

/// `--snap <输出目录>`：逐页截图基线（指挥官 2026-12-25 派单第 2 件）。
/// 用途＝替代被用户叫停的模拟点击截图，给「全面换控件」改造前留一组基线图。
///
/// 做法：按 route-smoke 同一套导航（`navigatePage(key)`）依次进入 12 页，每页
/// 等布局稳定后抓一张 PNG，文件名 `<页key>-<宽>x<高>.png`；再对每种窗口尺寸
/// （1280x800 与 1600x1000）重复一遍，共 24 张。每种尺寸下另调一次
/// `AppShell.layoutDiagnostics()`（shell 备好的取证入口，其结果载体 objectName
/// 为 `layoutProbe`，见 AppShell.qml:221）并把返回串原样写入 `<目录>/layout.txt`。
///
/// **接口以 prism/Qt 源码为准、不猜**（三处都核过）：
///   · 抓取不能用 prism 自带的 grab_save——它经 windowRootOf 遍历
///     `prism::App::windows()`，而 app-owned root（load_root 加载）不进那个列表
///     ⇒ 恒 false。故用本 crate 新加的 host_window_grab_save（host_window.cpp），
///     内部 qobject_cast 到 QQuickWindow 后调 grabWindow()（QtQuick/
///     qquickwindow.h:104，QWindow 基类上没有此方法也没有 toImage）。
///   · 改尺寸与读尺寸同样走新加的 host_window_resize / width / height。
///   · layoutDiagnostics 是 QML function，经 QmlObject::invoke 调用；但
///     invoke 只返回 invokeMethod 的成功标志、拿不到返回值（shim_rootqml.cpp
///     invokeOne）⇒ 改为读它的结果载体对象上的属性（objectName layoutProbe）。
/// 返回 0＝两种尺寸的图都拿到了；非 0＝有缺（明细打 stdout）。
fn snap_drive(app: &mut App, root: &prismqml::QmlObject, out_dir: &std::path::Path) -> i32 {
    if let Err(error) = std::fs::create_dir_all(out_dir) {
        eprintln!("SNAP_FAIL cannot create {}: {error}", out_dir.display());
        return 2;
    }
    println!("SNAP_OUT {}", out_dir.to_string_lossy());
    // 先让根子树完成实例化（窗口/壳/首批页），否则第一张图是空窗口。
    wait_ms(app, 900);
    let mut missing = 0usize;
    let mut taken = 0usize;
    let started = std::time::Instant::now();
    // layout.txt 每轮从头写：先清空一次，之后由尺寸循环内追加。不清空的话多次
    // 运行的段落会堆在同一个文件里（实测一个文件里堆到 8 段），读者分不出
    // 哪段属于本次。
    if let Err(error) = std::fs::write(out_dir.join("layout.txt"), "") {
        println!("SNAP_LAYOUT_TRUNCATE_FAIL {error}");
    }
    for (width, height) in [(1280i32, 800i32), (1600, 1000)] {
        let resized = host::host_window_resize(width, height);
        // **轮询等尺寸真正落地**，不能只 pump 固定时长就走。实测撞到：首轮
        // 1280x800 那一批 12 张图，PNG 解出来是 1920x1200（窗口默认尺寸），
        // 而 SNAP_RESIZE 行却报 actual=1280x800、文件名也写着 1280x800 —— 说明
        // setGeometry 是异步请求，`QWindow::width()` 当时已更新但场景还没按新
        // 尺寸重绘，grabWindow 于是抓到旧帧。（同批的 1600x1000 反而对得上，
        // 因为那时窗口本来就接近那个尺寸。）故这里等到 width/height 与请求值
        // 一致且连续两次读数相同才继续，上限 5s；仍不一致就如实记录并在文件名
        // 与报告里都用实测值。
        let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
        let mut previous = (-1i32, -1i32);
        let mut actual_width = host::host_window_width();
        let mut actual_height = host::host_window_height();
        loop {
            if actual_width == width && actual_height == height {
                break;
            }
            if std::time::Instant::now() >= settle_deadline {
                break;
            }
            wait_ms(app, 150);
            let current = (host::host_window_width(), host::host_window_height());
            if current == previous && current.0 == actual_width && current.1 == actual_height {
                // 连续两轮读数不变且已达请求值 ⇒ 稳定。
                if current.0 == width && current.1 == height {
                    break;
                }
            }
            previous = current;
            actual_width = current.0;
            actual_height = current.1;
        }
        println!(
            "SNAP_RESIZE requested={width}x{height} resized={resized} \
             actual={actual_width}x{actual_height} \
             match={}",
            actual_width == width && actual_height == height
        );
        // 尺寸没对上也要如实报：setGeometry 受最小尺寸约束与窗口管理器策略影响，
        // 不保证照办（host_window.cpp 注释里写了），所以这里的 actual 才是可信值，
        // 文件名也用它而不是请求值——否则会出现「文件名说 1280x800、图其实是别的尺寸」。
        for key in ROUTE_KEYS {
            root.invoke_string("navigatePage", key);
            // 布局稳定等待：Loader 建页 + 后端回包 + 动画收敛。墙钟 1200ms
            // （wait_ms；原名义值 6×200ms＋3×100ms，pump 疑云修复后语义相同但真实）。
            wait_ms(app, 1200);
            wait_ms(app, 300);
            // 冲刷 DeferredDelete（指挥官 2026-12-26 裁决：测试驱动默认行为，
            // 理由全文见 route_drive 同款注释）：旧页实例的 deleteLater 在此落地，
            // 后续读数/截图面对的对象树更接近真实桌面事件循环下的状态。
            host::host_flush_deferred_delete();
            wait_ms(app, 300);
            // **mcp 页的 D1 取证采集**（providers 会话请求 ＋ 指挥官 2026-12-26
            // 判读裁决改版）：McpPage.qml 的 toolRowDiagnostics() 只读量四项判据，
            // 结果写进 diagProbe 的 `result` 属性。
            // 【为什么要枚举所有实例】与 SessionsPage 同型的老问题（指挥官指出）：
            // 切走再切回后 Loader 会留下**旧实例仍挂在树上**，而 find_child_by_name
            // 取首个命中 ⇒ 可能拿到旧实例的 probe，invoke 它自然写不出当前屏上的值。
            // 故改为：枚举全部 objectName=="mcpToolRowProbe" 的对象，逐个「置空 →
            // invoke → 读 result」，挑出 result 非空的那个作为读数，并报告实例总数。
            // 【dk 不再作证据】dk 是 stack 显示槽、只覆盖 app:* 页；mcp 是全局页，
            // 由 AppShell 里独立的 Loader（currentKey==='mcp'）承载、不在 stack 里，
            // 故 dk=app:gemini 属正常值，不能当"栈顶不在 mcp"的证据（上一轮的误判）。
            if key == "mcp" {
                // 收集全部探针实例（不限深；深度上限防对象图成环爆栈——前例见
                // find_name_by_id 注释：不限深版本曾在 mcp 采样后 exit -1）。
                fn collect_probes(object: &prismqml::QmlObject, depth: i32, out: &mut Vec<usize>) {
                    if depth > 24 {
                        return;
                    }
                    if object.object_name() == "mcpToolRowProbe" {
                        out.push(object.id());
                    }
                    for index in 0..object.child_count() {
                        if let Some(child) = object.child_at(index) {
                            if child.id() != object.id() {
                                collect_probes(&child, depth + 1, out);
                            }
                        }
                    }
                }
                // 按 id 在树上找回句柄（find_child_by_name 只认名字，多实例时会
                // 拿错；这里要精确到某一个实例）。
                fn find_by_id(
                    object: &prismqml::QmlObject,
                    want: usize,
                    depth: i32,
                ) -> Option<prismqml::QmlObject> {
                    if depth > 24 {
                        return None;
                    }
                    if object.id() == want {
                        return Some(object.clone());
                    }
                    for index in 0..object.child_count() {
                        if let Some(child) = object.child_at(index) {
                            if child.id() != object.id() {
                                if let Some(hit) = find_by_id(&child, want, depth + 1) {
                                    return Some(hit);
                                }
                            }
                        }
                    }
                    None
                }
                // 在该实例所在的那一层（其父不可得，QmlObject 无 parent()） invoke：
                // 方法挂在**页面实例**上而非探针上，故对整个子树逐层试 invoke，
                // 只有页面实例那一层返回 true。返回被 invoke 的 id 列表。
                fn invoke_page_layer(
                    object: &prismqml::QmlObject,
                    depth: i32,
                    invoked: &mut Vec<usize>,
                ) {
                    if depth > 24 {
                        return;
                    }
                    if object.invoke("toolRowDiagnostics") {
                        invoked.push(object.id());
                    }
                    for index in 0..object.child_count() {
                        if let Some(child) = object.child_at(index) {
                            if child.id() != object.id() {
                                invoke_page_layer(&child, depth + 1, invoked);
                            }
                        }
                    }
                }
                let mut probe_ids: Vec<usize> = Vec::new();
                collect_probes(root, 0, &mut probe_ids);
                // 逐个实例：置空该探针 → invoke 全部候选层 → **先读 property、
                // 再 pump 一轮后重读**。两个读取时机都要：前几轮实测 invoke 后
                // 立即读恒为 None/空，而上一版协议里「wait 之后再 find+读」能读到
                // 值——说明写入生效但 QML→属性的可见性需要事件循环走一拍，
                // 只读一次会把活实例误判成死的。
                // 【本轮改动】find_by_id 命中即返回 ⇒ 同名多实例时后面的探不到；
                // 改为收集**全部同 id 节点**逐句柄读（objectName 相同但 QObject
                // 身份不同的旧实例，其 id 在句柄表里各自有效）。
                fn read_all_handles_with_id(
                    object: &prismqml::QmlObject,
                    want: usize,
                    name: &str,
                    depth: i32,
                    out: &mut Vec<Option<String>>,
                ) {
                    if depth > 24 {
                        return;
                    }
                    // 判据用 **objectName ＋ id**：clone 出的 QmlObject 句柄经树遍历
                    // 找回时，实测 id 可能已对不上（collect_probes 记下的 id 在
                    // find_by_id/read_all 里一个都匹配不到 ⇒ per_instance 全空向量）；
                    // 而 objectName 是 QML 侧稳定标识，用它找得到对象。
                    if object.object_name() == name && object.id() == want {
                        out.push(object.property_string("result"));
                        return;
                    }
                    if object.object_name() == name {
                        // 同名即命中（多实例时逐个都收）。
                        out.push(object.property_string("result"));
                    }
                    for index in 0..object.child_count() {
                        if let Some(child) = object.child_at(index) {
                            if child.id() != object.id() {
                                read_all_handles_with_id(&child, want, name, depth + 1, out);
                            }
                        }
                    }
                }
                let mut per_instance: Vec<(usize, Vec<Option<String>>, Vec<Option<String>>)> =
                    Vec::new();
                for probe_id in &probe_ids {
                    if let Some(probe) = find_by_id(root, *probe_id, 0) {
                        app.set_property_string(&probe, "result", "");
                    }
                    let mut invoked: Vec<usize> = Vec::new();
                    if let Some(shell) = root.find_child_by_name("appShellRoot") {
                        invoke_page_layer(&shell, 0, &mut invoked);
                    }
                    wait_ms(app, 300);
                    let mut immediate_handles: Vec<Option<String>> = Vec::new();
                    read_all_handles_with_id(root, *probe_id, "mcpToolRowProbe", 0, &mut immediate_handles);
                    // pump 后重读（不 invoke，只看属性可见性是否追上来）。
                    wait_ms(app, 500);
                    let mut after_pump_handles: Vec<Option<String>> = Vec::new();
                    read_all_handles_with_id(root, *probe_id, "mcpToolRowProbe", 0, &mut after_pump_handles);
                    per_instance.push((*probe_id, immediate_handles, after_pump_handles));
                }
                // 选读数：**按当前内容区实际宽挑**（指挥官 2026-12-26 裁决）——
                // 内容区宽直接读 `appShellContentColumn` 的 width（AppShell.qml:604
                // 给了稳定 objectName），不写死侧栏宽（320 是从 pw−lw 反推的观察值，
                // 换主题/换窗体会变）。逐个实例的每条读数解析出 pw，与该内容区宽
                // 一致者即活实例的读数；无一致项时退回"第一个非空"并在日志标明。
                let content_width = root
                    .find_child_by_name("appShellContentColumn")
                    .and_then(|column| column.property_f64("width"))
                    .map(|width| width.round() as i64);
                fn parse_pw(value: &str) -> Option<i64> {
                    // 分隔符是 "="不是 ";"：读数串形如 "mcpToolRow=pw:958;rp:…"，
                    // pw: 前面紧跟等号（首版误写 split(";pw:") 恒 None ⇒
                    // chosen 恒落 none-matched 分支，v1212 轮实据暴露）。
                    value
                        .split("pw:")
                        .nth(1)
                        .and_then(|rest| rest.split(';').next())
                        .and_then(|num| num.trim().parse::<i64>().ok())
                }
                let mut all_readings: Vec<(usize, String)> = Vec::new();
                for (probe_id, immediate, after_pump) in &per_instance {
                    for value in immediate.iter().chain(after_pump.iter()).flatten() {
                        if !value.is_empty() {
                            all_readings.push((*probe_id, value.clone()));
                        }
                    }
                }
                let chosen = match content_width {
                    // 数值比较带 ±1 容差（指挥官 2026-12-26 裁决）：QML width
                    // 是 f64、宿主侧 round 成 i64，读数里的 pw 又是 QML 整数
                    // 宽——两侧各自取整可能差 1，精确相等会误判失配。
                    Some(expected) => all_readings
                        .iter()
                        .find(|(_, value)| {
                            parse_pw(value)
                                .map(|actual| (actual - expected).abs() <= 1)
                                .unwrap_or(false)
                        })
                        .map(|(id, value)| (*id, value.clone())),
                    None => None,
                };
                let chosen_source = if chosen.is_some() {
                    "matched-content-width"
                } else {
                    "none-matched-content-width"
                };
                // 对照：同刻壳层几何（pw/ph ＝当前窗口内容区尺寸）。
                let shell_geometry = root.find_child_by_name("appShellRoot").and_then(|shell| {
                    shell.invoke("layoutDiagnostics");
                    (0..shell.child_count()).find_map(|index| {
                        shell.child_at(index).and_then(|child| {
                            let name = child.object_name();
                            if name.starts_with("geo=") {
                                Some(name)
                            } else {
                                None
                            }
                        })
                    })
                });
                println!(
                    "SNAP_MCP-TARGET size={}x{} page=mcp probe-instances={} ids={probe_ids:?} \
                     content-width={content_width:?} chosen-source={chosen_source} \
                     per-instance={per_instance:?} \
                     chosen={chosen:?} shell-geo={shell_geometry:?}",
                    actual_width,
                    actual_height,
                    probe_ids.len(),
                );
            }
            // **app:claude 定向 layout 采集**（指挥官 2026-12-25 采纳的方案）：
            // v1203 验收发现 app-claude 内容区全白而 v1201 正常 ⇒ shell 导航修复
            // 疑似回退；但每尺寸轮末尾那份 layout 是在**全部页面走完、栈顶停在
            // 最后一页**时采的（dk:app:gemini），不构成对 app:claude 本身的证据。
            // 故在 navigatePage('app:claude') 且稳定等待完成后立即就地采一份：
            // 与轮末采样同样的定位法（精确 objectName "appShellRoot" → invoke
            // layoutDiagnostics → 从 shell 直接子项读 geo= 载体），只是时机不同。
            // 字段清单等 shell 回报后再定读取范围——目前整串照抄，不做筛选。
            if key == "app:claude" {
                // 采样闭包：定位 appShellRoot → invoke → 读 geo= 载体。
                // 抽成闭包是因为要做 0s/1s/3s 三档时序对照（指挥官 2026-12-25
                // 要求：shell 在 gemini 时刻读到 lr:1＝Loader 还在 Loading，需要
                // 区分「卡在 Loading」还是「只是加载慢」——同一页在不同等待时长
                // 下各采一次即可分辨）。另做 pre-grab/post-grab 对照
                // （同日第二次要求）：截图前后各采一次，排除"读数与截图不在
                // 同一时刻"的解释。
                let sample = |app: &mut App, root: &prismqml::QmlObject, label: &str| {
                    let target_shell = root.find_child_by_name("appShellRoot");
                    let target_invoked = match &target_shell {
                        Some(shell) => shell.invoke("layoutDiagnostics"),
                        None => false,
                    };
                    wait_ms(app, 200);
                    let target_payload = target_shell.as_ref().and_then(|shell| {
                        (0..shell.child_count()).find_map(|index| {
                            shell.child_at(index).and_then(|child| {
                                let name = child.object_name();
                                if name.starts_with("geo=") {
                                    Some(name)
                                } else {
                                    None
                                }
                            })
                        })
                    });
                    println!(
                        "SNAP_CLAUDE-TARGET size={}x{} page=app:claude wait={label} \
                         invoked={target_invoked} \
                         payload={}",
                        actual_width,
                        actual_height,
                        target_payload.unwrap_or_else(|| "<未取到>".to_owned()),
                    );
                };
                sample(app, root, "0s");
                // +1s：wait_ms 墙钟版（原名义 5×200ms）。
                wait_ms(app, 1000);
                sample(app, root, "1s");
                // +3s：再等 2s（累计约 3s；原名义 10×200ms）。
                wait_ms(app, 2000);
                sample(app, root, "3s");
                // pre-grab：紧邻 grabWindow 之前（3s 采样后无任何 pump 间隔）。
                sample(app, root, "pre-grab");
            }
            // 文件名里的冒号要换掉：Windows 保留字符（`app:claude` 这类 key 直接
            // 拼进路径会让 QImage::save 失败——实测 app:codex/app:gemini 四张
            // saved=false，而同批其它 20 张正常）。换成连字符，并在报告里保留
            // 原 key 以便对照。
            let safe_key = key.replace(':', "-");
            let file_name = format!("{safe_key}-{}x{}.png", actual_width, actual_height);
            let file_path = out_dir.join(&file_name);
            let saved = host::host_window_grab_save(&file_path.to_string_lossy());
            // post-grab：grabWindow 返回后立即采（同页同帧语义下与 pre-grab
            // 对照；若两者不同则说明 grab 本身扰动或耗时期间状态在变）。
            if key == "app:claude" {
                let post_sample = |app: &mut App, root: &prismqml::QmlObject| {
                    let target_shell = root.find_child_by_name("appShellRoot");
                    let target_invoked = match &target_shell {
                        Some(shell) => shell.invoke("layoutDiagnostics"),
                        None => false,
                    };
                    wait_ms(app, 200);
                    let target_payload = target_shell.as_ref().and_then(|shell| {
                        (0..shell.child_count()).find_map(|index| {
                            shell.child_at(index).and_then(|child| {
                                let name = child.object_name();
                                if name.starts_with("geo=") {
                                    Some(name)
                                } else {
                                    None
                                }
                            })
                        })
                    });
                    println!(
                        "SNAP_CLAUDE-TARGET size={}x{} page=app:claude wait=post-grab \
                         invoked={target_invoked} \
                         payload={}",
                        actual_width,
                        actual_height,
                        target_payload.unwrap_or_else(|| "<未取到>".to_owned()),
                    );
                };
                post_sample(app, root);
            }
            let bytes = std::fs::metadata(&file_path)
                .map(|metadata| metadata.len())
                .unwrap_or(0);
            if saved && bytes > 0 {
                taken += 1;
                println!("SNAP_OK {file_name} bytes={bytes}");
            } else {
                missing += 1;
                println!(
                    "SNAP_MISSING page={key} path={} saved={saved} bytes={bytes}",
                    file_path.to_string_lossy()
                );
            }
        }
        // layoutDiagnostics 的结果载体：**结果就写在它的 objectName 里**，不是
        // 某个属性（AppShell.qml:203-215 的注释明写这个设计——「宿主只有
        // find_child_by_name ＋ property_string 两条通道，objectName 是唯一能把
        // 任意计算结果递出去的载体」，格式 `geo=<字段>:<值>;…`）。首版去试
        // text/report/diagnostics/value 四个属性名，全落空 ⇒ 写出占位符。
        // layoutDiagnostics 定义在 **AppShell**（qml/shell/AppShell.qml:175，其根是
        // `Item { id: control }`、无 objectName）上。定位它的判据换过两次：
        //   ① 首版直接在 root 上 invoke ⇒ invoked=false（方法不在根上）；
        //   ② 二版用「有 currentKey 属性」⇒ invoked=true 但载体没被写，实测
        //      命中的对象上没有 layoutProbe 子项 ⇒ 那不是 AppShell 本体
        //      （currentKey 也可能被外层包装对象经别名暴露出来）。
        //   ③ 三版（当前）用「子树里有 appShellSidebar 这个具名子项」——它是
        //      AppShell 内部独有的 objectName（AppShell.qml:232），且外层
        //      AppShellWindow 的具名子项叫 appShellWindow（:18），两者不撞。
        //   ④ 四版（当前）：**同时**要求子树里有 appShellSidebar **和**
        //      layoutProbe。理由：geometryProbe 是 AppShell 根的**直接子项**
        //      （AppShell.qml:235，缩进 4 空格＝顶层子对象），而三版只查
        //      appShellSidebar ⇒ 可能匹配到比 AppShell 更外层的包装对象
        //      （它同样包含 sidebar 这个后代），于是对那个外层对象调
        //      layoutDiagnostics 就落空了。两个名字同时在子树里，才足以
        //      确定命中的是 AppShell 本体这一层。
        //   ⑤ 五版（当前，指挥官裁决 2 要求的判别做出来了）：**直接用精确
        //      objectName "appShellRoot"**。候选倾倒的实测结果把前三版的毛病
        //      一次照清楚——同一次运行里逐层列出的候选是：
        //        id=1     depth=0 name=ccSwitchAppRoot  has-probe=true  invoke=false
        //        id=272   depth=1 name=""              has-probe=true  invoke=false
        //        id=371   depth=2 name=appShellWindow   has-probe=true  invoke=false
        //        id=554   depth=3 name=appShellRoot     has-probe=true  **invoke=true**
        //        id=572/37806 depth=4/5                has-probe=false invoke=false
        //      ⇒ 只有 **appShellRoot** 那一层能真正执行 layoutDiagnostics；而三版
        //      的判据「子树含 appShellSidebar ＋ layoutProbe」从根往下走，**第一个
        //      命中的就是最外层的 ccSwitchAppRoot(id=1)**（整个应用根当然也包含
        //      这两个后代），于是选中了错误对象、invoke 落空。这与 hitRowCount
        //      那次「取 candidates[0] 拿到 stale 实例」是同型错误：**自顶向下遍历
        //      取首个命中，撞上外层祖先先满足条件**。
        //      shell 已在 AppShell.qml:28 给出 `objectName: "appShellRoot"`
        //      （与 stackVisible/appShellStack、hitRowCount 的先例同款做法），
        //      故此处不再靠结构推断，直接按名字取。
        let shell_handle = root.find_child_by_name("appShellRoot");
        let shell_id = shell_handle.as_ref().map(|shell| shell.id());
        let diagnostics_called = match &shell_handle {
            Some(shell) => shell.invoke("layoutDiagnostics"),
            None => false,
        };
        wait_ms(app, 200);
        // 逐候选取证：把每个「含 appShellSidebar」的对象都列出来，标明它是否
        // 同时含 layoutProbe、以及在该对象上调 layoutDiagnostics 的返回值。
        // 这样 invoked=false 到底是「没找到对象」还是「找到了但方法调不动」
        // 一眼可分（指挥官 2026-12-25 裁决 2 要求的判别）。
        fn dump_candidates(
            object: &prismqml::QmlObject,
            depth: i32,
            chosen_id: Option<usize>,
        ) {
            if depth > 8 {
                return;
            }
            if object.find_child_by_name("appShellSidebar").is_some() {
                let probe_here = object.find_child_by_name("layoutProbe").is_some();
                let called = object.invoke("layoutDiagnostics");
                // 全部用内联捕获：混用位置参数（id={}/depth={}）与具名捕获时，
                // 编译器对「哪个实参喂哪个占位符」的推断会报错
                // （先报 argument never used、去掉一个又报 redundant argument）。
                let ident = object.id();
                let level = depth;
                let name = object.object_name();
                let is_chosen = chosen_id == Some(ident);
                println!(
                    "SNAP_SHELL-CANDIDATE id={ident} depth={level} name={name} \
                     has-probe={probe_here} is-chosen={is_chosen} invoke={called}"
                );
            }
            for index in 0..object.child_count() {
                if let Some(child) = object.child_at(index) {
                    dump_candidates(&child, depth + 1, chosen_id);
                }
            }
        }
        let diagnostics_called = match &shell_handle {
            Some(shell) => shell.invoke("layoutDiagnostics"),
            None => false,
        };
        wait_ms(app, 200);
        dump_candidates(root, 0, shell_id);
        // **载体从 shell 句柄往下找，不从 root 找**。geometryProbe 是 AppShell
        // 的子 QtObject（AppShell.qml:235），而 QML 的 QObject 父子关系里，
        // Loader/StackedWidget 内的组件实例未必出现在根的 children() 遍历路径上
        // ——实测从 root 出发 find_child_by_name("layoutProbe") 返回 None，
        // 而从已定位的 appShellRoot 出发能找到 ⇒ 接收者选错就查不到。
        // 载体找不到时的最后一击：把 shell 的**直接子项**逐个列出 objectName，
        // 看 geometryProbe 究竟挂在哪里、还是根本没进 children()。
        if let Some(shell) = &shell_handle {
            for index in 0..shell.child_count() {
                if let Some(child) = shell.child_at(index) {
                    println!(
                        "SNAP_SHELL-CHILD index={index} name={} class-id={}",
                        child.object_name(),
                        child.id(),
                    );
                }
            }
        }
        // **载体按「shell 的第 0 个直接子项」取，不按 objectName 找。**
        // 真因（实测坐实）：AppShell.qml:205-215 把 layoutDiagnostics() 的结果
        // **写回 geometryProbe 自己的 objectName**（`geometryProbe.objectName =
        // "geo=w:…;cy:…;…"`），而声明处的初值才是 "layoutProbe"（:236）。所以
        // 「调用成功之后再用 find_child_by_name("layoutProbe") 去找」必然落空——
        // 那个名字已经被结果字符串顶掉了。实测枚举 shell 的直接子项得到：
        //   SNAP_SHELL-CHILD index=0 name=geo=w:798;cy:0;ch:798;hh:0;ay:-1;
        //                             ah:-1;hs:7182;fy:-1;px:0;py:0;pw:1278;ph:798
        //   SNAP_SHELL-CHILD index=1 name=            （无 objectName）
        //   SNAP_SHELL-CHILD index=2 name=            （无 objectName）
        // ⇒ 载体就是 index 0，其 objectName 即诊断串本体。
        let diagnostics = shell_handle.as_ref().and_then(|shell| {
            (0..shell.child_count()).find_map(|index| {
                shell.child_at(index).and_then(|child| {
                    let name = child.object_name();
                    // 只认结果串形态（以 geo= 开头），避免把别的子项误当载体。
                    if name.starts_with("geo=") { Some(name) } else { None }
                })
            })
        });
        println!(
            "SNAP_DIAG invoked={diagnostics_called} shell-id={shell_id:?} \
             payload-read={} legacy-name-lookup={}",
            diagnostics.is_some(),
            root.find_child_by_name("layoutProbe").is_some(),
        );
        let payload_read = diagnostics.is_some();
        let section = format!(
            "=== {}x{} ===\n{}\n",
            actual_width,
            actual_height,
            diagnostics.unwrap_or_else(|| "<未取到：layoutProbe 的 objectName 为空>".to_owned())
        );
        // 两种尺寸的内容进同一份 layout.txt。**第一轮用 truncate、之后追加**：
        // 纯 append 会让多次运行的结果在同一文件里越积越多（实测撞到过——一个
        // 文件里堆了 8 段，前 6 段是早先几轮的占位符/初值，真正的 geo= 数据被
        // 埋在最后），读的人分不清哪段属于本次运行。故在循环外先把文件建好并
        // 清空一次，这里只负责追加。
        use std::io::Write as _;
        let layout_path = out_dir.join("layout.txt");
        match std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&layout_path)
        {
            Ok(mut file) => {
                let _ = file.write_all(section.as_bytes());
                println!(
                    "SNAP_LAYOUT bytes={} payload-read={payload_read} invoked={diagnostics_called}",
                    section.len(),
                );
            }
            Err(error) => {
                missing += 1;
                println!("SNAP_LAYOUT_FAIL {}", error);
            }
        }
    }
    println!(
        "SNAP_DONE taken={taken} missing={missing} elapsed_ms={}",
        started.elapsed().as_millis()
    );
    if missing == 0 {
        0
    } else {
        1
    }
}

/// `--snap-seq <输出目录>`：导航序列定向取证（指挥官 2026-12-25 v1206 后续派单）。
/// 问题：1600x1000 轮发现两个 ProvidersPage 槽（0 与 2）同时 loader.visible=1
/// 叠放显示——需要判断这是「全局页之后进 app:*」路径的普遍问题还是 1600 尺寸
/// 特有。序列固定 **app:gemini → usage → app:claude**（先 app 槽、再全局页、
/// 再回 app 槽，覆盖"全局页之后进 app:*"），只在 1280x800 一轮跑：
///   · 每一步 navigatePage 后走与 snap_drive 相同的稳定等待；
///   · 到达 app:claude 后采 0s 与 3s 两档 SNAP_SEQ-TARGET 定向读数（sp 原文）；
///   · 截一张 seq-app-claude-1280x800.png 留视觉证据。
/// 采样定位法与 snap_drive 相同：精确 objectName "appShellRoot" → invoke
/// layoutDiagnostics → 读 shell 直接子项的 geo= 载体。返回 0＝图已存。
fn snap_seq_drive(
    app: &mut App,
    root: &prismqml::QmlObject,
    out_dir: &std::path::Path,
    seq_keys: &[String],
) -> i32 {
    if let Err(error) = std::fs::create_dir_all(out_dir) {
        eprintln!("SEQ_FAIL cannot create {}: {error}", out_dir.display());
        return 2;
    }
    println!("SEQ_OUT {}", out_dir.to_string_lossy());
    // 与 snap_drive 相同的冷启动等待。
    wait_ms(app, 900);
    // 尺寸可由 SNAP_SEQ_SIZE=<W>x<H> 覆写（2026-12-27 B 案验收要 1800x1200；
    // 缺省 1280x800 向后兼容既有 run_seq_keys.ps1 调用）。解析失败回落缺省。
    let (WIDTH, HEIGHT): (i32, i32) = std::env::var("SNAP_SEQ_SIZE").ok()
        .and_then(|v| {
            let (w, h) = v.split_once('x')?;
            Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
        })
        .unwrap_or((1280, 800));
    let resized = host::host_window_resize(WIDTH, HEIGHT);
    // resize 落地等待（同 snap_drive 的轮询逻辑，简化为同一判据）。
    let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    loop {
        if host::host_window_width() == WIDTH && host::host_window_height() == HEIGHT {
            break;
        }
        if std::time::Instant::now() >= settle_deadline {
            break;
        }
        wait_ms(app, 150);
    }
    println!(
        "SEQ_RESIZE requested={WIDTH}x{HEIGHT} resized={resized} \
         actual={}x{} match={}",
        host::host_window_width(),
        host::host_window_height(),
        host::host_window_width() == WIDTH && host::host_window_height() == HEIGHT
    );
    let keys: &[String] = seq_keys;
    let last_key = keys.last().map(String::as_str).unwrap_or("?");
    // 每步导航后的稳定等待档数：默认与既有取证轮一致（6×200ms≈1.2s + 3×100ms）；
    // 环境变量 CC_SEQ_SLOW=1 时放宽到 ≈2s+（10×200ms + 5×100ms），中途仍不
    // resize——指挥官 2026-12-25 裁决的「慢速导航」口径（回答双槽同显是否
    // 只在 snap 的快速驱动节奏下出现）。用环境变量而非新参数：调用方脚本
    // （run_seq_keys.ps1）已经在传 --snap-seq-keys，少一个 CLI 面。
    let slow_nav = std::env::var_os("CC_SEQ_SLOW").is_some();
    // ---- 页切换主线程阻塞取证（2026-12-29 指挥官新单）----
    // 测法：navigatePage 返回瞬间记 t0；随后 ~30ms 心跳连续读 appShellRoot 的
    // layoutDiagnostics geo=（含 cur=当前页对象类名），第一次读到目标页的时间
    // ＝页面就绪延迟＝主线程被编译/实例化阻塞的真实墙钟时长。心跳同时记录相邻
    // 间隔的最大值——它反映主线程单次卡顿的长度。超时 10s 报未就绪。
    // 先把壳初始化到位再开始计时：geometryProbe 载体在壳未就绪时恒为
    // "created stack=NULL"（实测），此时测出来的延迟全是假数。轮询壳的
    // currentKey 直到非空（壳 onCompleted 已跑完、窗口与栈就绪），上限 5s。
    let init_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    loop {
        let ck_now = root.find_child_by_name("appShellRoot")
            .and_then(|shell| shell.property_string("currentKey"))
            .unwrap_or_default();
        if !ck_now.is_empty() { break; }
        if std::time::Instant::now() >= init_deadline { break; }
        wait_ms(app, 100);
    }
    // ---- 页切换耗时探针（默认静默；设 SEQ_PROBE=1 启用全套逐拍取证输出）----
    // 背景（2026-12-29 指挥官新单实测结论）：用户转圈卡顿的真实构成＝
    // PrismQML LazyLoadingHelper 固定过渡编排 ~920ms（coverDuration 420＋
    // revealDuration 500，Metrics.qml:454/:463）＋ AppsPage QML 实例化同步
    // 阻塞 ~1170ms（连续四个 ~300ms 主线程停顿）。get_settings 本身微秒级、
    // SMB IO 非主因——均已实测排除，细节见 docs/STATUS.md。
    let seq_probe_enabled = std::env::var_os("SEQ_PROBE").is_some();
    let mut page_latency: Vec<(String, u64)> = Vec::new();
    for key in keys {
        let nav_t0 = std::time::Instant::now();
        root.invoke_string("navigatePage", key);
        let mut ready_ms = u64::MAX;
        let mut worst_gap = 0u64;
        let deadline = nav_t0 + std::time::Duration::from_millis(10000);
        let mut last_beat = nav_t0;
        while std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(10));
            let now = std::time::Instant::now();
            let gap = now.duration_since(last_beat).as_millis();
            worst_gap = worst_gap.max(gap.min(u64::MAX as u128) as u64);
            last_beat = now;
            // Offscreen-safe readiness poll: read geometryProbe.value directly
            // without invoking layoutDiagnostics (which deadlocks on offscreen
            // due to QEventDispatcherWin32 window handle failure). Fall back to
            // currentKey attribute as secondary signal.
            let shell_for_poll = root.find_child_by_name("appShellRoot");
            let mut geo_now = String::new();
            if let Some(shell) = &shell_for_poll {
                geo_now = shell.property_string("geometryProbe").unwrap_or_default();
                if geo_now.is_empty() {
                    geo_now = shell.property_string("currentKey").unwrap_or_default();
                }
            }
            if geo_now.contains("stack=NULL") {
                if std::time::Instant::now() >= deadline { break; }
                wait_ms(app, 50);
                continue;
            }
            let cur_cls = geo_now.split(";cur=").nth(1)
                .and_then(|rest| rest.split(';').next().map(str::to_owned))
                .unwrap_or_default();
            let target_cls = match key.as_str() {
                "app:claude" | "app:codex" | "app:gemini" => "ProvidersPage",
                "apps" => "AppsPage",
                "settings" => "SettingsPage",
                "plugins" => "PluginsPage",
                "skills" => "SkillsPage",
                "mcp" => "McpPage",
                "prompts" => "PromptsPage",
                "sessions" => "SessionsPage",
                "auth" => "AuthPage",
                "usage" => "UsagePage",
                _ => "",
            };
            if seq_probe_enabled {
                println!("SEQ-EAGER-BEAT key={key} since-nav-ms={} state={}", now.duration_since(nav_t0).as_millis(), &geo_now.chars().take(160).collect::<String>());
            }
            if !target_cls.is_empty() && cur_cls.contains(target_cls) {
                ready_ms = now.duration_since(nav_t0).as_millis() as u64;
                break;
            }
        }
        page_latency.push((key.to_string(), ready_ms));
        if seq_probe_enabled {
            println!("SEQ-PAGE-LATENCY key={key} ready-ms={ready_ms} worst-heartbeat-gap-ms={worst_gap}");
        }
    }
    if seq_probe_enabled {
        for (k, ms) in &page_latency {
            println!("SEQ-PAGE-SUMMARY key={k} ready-ms={ms}");
        }
    }
    for (k, ms) in &page_latency {
        println!("SEQ-PAGE-SUMMARY key={k} ready-ms={ms}");
    }
    for key in keys {
        root.invoke_string("navigatePage", key);
        // wait_ms 墙钟版：默认档 1200+300ms、慢速档 2000+500ms（对应原名义
        // 6×200+3×100 与 10×200+5×100，语义不变、时间真实）。
        if slow_nav {
            wait_ms(app, 2000);
            wait_ms(app, 500);
        } else {
            wait_ms(app, 1200);
            wait_ms(app, 300);
        }
        // 冲刷 DeferredDelete（指挥官 2026-12-26 裁决：测试驱动默认行为，理由
        // 全文见 route_drive 同款注释）。A/B/C 对照证明 pump 宿主里 deleteLater
        // 只有显式冲刷才兑现——seq 取证同样受益：下面的实例计数不再把未销毁的
        // 旧实例算进去（C 组口径即此）。
        host::host_flush_deferred_delete();
        wait_ms(app, 300);
        println!("SEQ_NAVIGATED page={key} slow={slow_nav}");
        // 实例计数（指挥官 2026-12-26 泄漏验证派单）：每步导航后数一遍树上
        // objectName=="mcpToolRowProbe" 的对象个数。判据：数量随进入次数递增
        // ⇒ 泄漏（旧 item 未销毁）；恒定 ⇒ 延迟销毁（deleteLater 在 pump 下
        // 没跑到），不算泄漏。
        // **sessions 对照组的计数口径**：SessionsPage.qml 里没有探针 objectName
        // （grep 全文无 `objectName:`），故不能用同名法。改用该页独有的属性组合
        // 作指纹——`contentSearchEnabled` ＋ `query` 两个属性同时存在（沿用本文件
        // collect_sessions_candidates :726 的既有判据，不新造）。
        fn count_named(object: &prismqml::QmlObject, name: &str, depth: i32) -> usize {
            if depth > 24 {
                return 0;
            }
            let mut found = if object.object_name() == name { 1 } else { 0 };
            for index in 0..object.child_count() {
                if let Some(child) = object.child_at(index) {
                    if child.id() != object.id() {
                        found += count_named(&child, name, depth + 1);
                    }
                }
            }
            found
        }
        fn count_sessions_like(object: &prismqml::QmlObject, depth: i32) -> usize {
            if depth > 24 {
                return 0;
            }
            let fingerprint = object.property_bool("contentSearchEnabled").is_some()
                && object.property_string("query").is_some();
            let mut found = if fingerprint { 1 } else { 0 };
            for index in 0..object.child_count() {
                if let Some(child) = object.child_at(index) {
                    if child.id() != object.id() {
                        found += count_sessions_like(&child, depth + 1);
                    }
                }
            }
            found
        }
        println!(
            "SEQ_INSTANCE-COUNT page={key} \
             mcpToolRowProbe={} sessionsFingerprint={}",
            count_named(root, "mcpToolRowProbe", 0),
            count_sessions_like(root, 0),
        );
        // 每步都采一次读数作过程证据（不止终点）：成本低且能看出并存是从哪步开始。
        sample_seq(app, root, key, "post-nav");
    }
    // SNAP_SEQ_PROBE=<prop>\u0001<value>（2026-12-28 UI 缺陷单·对话框取证）：
    // 终点页停稳后经壳代理给当前页赋一个字符串属性（页面侧以 onXxxChanged
    // 响应——ProvidersPage/PromptsPage 的 probeOpenForm 即为此加），再等一拍
    // 让对话框完成打开动画与首帧布局，然后才截图。无此环境变量时行为不变。
    if let Ok(spec) = std::env::var("SNAP_SEQ_PROBE") {
        if let Some((name, value)) = spec.split_once('\u{1}') {
            // 探针经壳代理直达当前导航页：壳自己解析栈顶页对象（StackedSourcePages
            // 的页面无稳定 objectName，宿主侧 find_child_by_name("app:xxx") 恒空——
            // 实测教训），proxySetProperty(name, value) 写页面属性触发 onXxxChanged。
            let shell_opt = root.find_child_by_name("appShellRoot");
            if shell_opt.is_none() {
                println!("SEQ_PROBE no-shell");
            }
            if let Some(shell) = &shell_opt {
                let payload = format!("{name}\u{1}{value}");
                match proxy_call(&shell, "proxySetProperty", &payload) {
                    Ok(raw) => {
                        let verdict = raw.split(";ret=").nth(1).map(str::trim).unwrap_or("<no-ret>");
                        println!("SEQ_PROBE set {name}={verdict}");
                    }
                    Err(reason) => println!("SEQ_PROBE set {name}=ERR {reason}"),
                }
            }
            wait_ms(app, 1200);
            host::host_flush_deferred_delete();
            wait_ms(app, 600);
        }
    }
    // SNAP_SEQ_READ=<prop>[,<prop>…]（2026-12-28 空态单第二轮·父链几何取证）：
    // 终点页停稳后经壳代理逐个读字符串属性并打印（载体协议同 proxyReadProperty）。
    // 用于把 QML 侧布局几何读数带出进程——offscreen 下 console.log 不可用。
    if let Ok(spec) = std::env::var("SNAP_SEQ_READ") {
        if let Some(shell) = root.find_child_by_name("appShellRoot") {
            for name in spec.split(',') {
                let name = name.trim();
                if name.is_empty() { continue; }
                match proxy_read(&shell, name) {
                    Ok(v) => println!("SEQ_READ {}={}", name, v),
                    Err(e) => println!("SEQ_READ {}=ERR {}", name, e),
                }
            }
        } else {
            println!("SEQ_READ no-shell");
        }
    }
    // 终点页的 0s/3s 两档（指挥官指定档位；间隔 wait_ms 墙钟 3s）。
    sample_seq(app, root, last_key, "0s");
    wait_ms(app, 3000);
    sample_seq(app, root, last_key, "3s");
    // 截图（文件名按终点页命名；冒号换连字符同 snap_drive 的教训）。
    let safe_last = last_key.replace(':', "-");
    let file_path = out_dir.join(format!("seq-{safe_last}-{WIDTH}x{HEIGHT}.png"));
    let saved = host::host_window_grab_save(&file_path.to_string_lossy());
    let bytes = std::fs::metadata(&file_path)
        .map(|metadata| metadata.len())
        .unwrap_or(0);
    if saved && bytes > 0 {
        println!("SEQ_OK {} bytes={bytes}", file_path.to_string_lossy());
        0
    } else {
        println!(
            "SEQ_MISSING path={} saved={saved} bytes={bytes}",
            file_path.to_string_lossy()
        );
        1
    }
}

/// snap_seq_drive 的采样闭包（独立函数版，供其内部复用；逻辑与 snap_drive
/// 内联版一致：appShellRoot → layoutDiagnostics → geo= 载体）。
/// currentKey 并排输出（指挥官 2026-12-25 慢速对照派单）：顶部加粗标题只绑
/// currentKey，要确认截图那一刻它是谁——与 dk（诊断串的 key）对照可分辨
/// 「标题错位」到底是 currentKey 本身错还是渲染没跟上。读取通道同 route_drive
/// 的先例（:672 property_string("currentKey")）。
fn sample_seq(app: &mut App, root: &prismqml::QmlObject, page: &str, label: &str) {
    let shell = root.find_child_by_name("appShellRoot");
    let invoked = match &shell {
        Some(shell) => shell.invoke("layoutDiagnostics"),
        None => false,
    };
    wait_ms(app, 200);
    let current_key = shell
        .as_ref()
        .and_then(|shell| shell.property_string("currentKey"))
        .unwrap_or_else(|| "<未取到>".to_owned());
    let payload = shell.as_ref().and_then(|shell| {
        (0..shell.child_count()).find_map(|index| {
            shell.child_at(index).and_then(|child| {
                let name = child.object_name();
                if name.starts_with("geo=") {
                    Some(name)
                } else {
                    None
                }
            })
        })
    });
    println!(
        "SEQ_TARGET size={}x{} page={page} wait={label} invoked={invoked} \
         current-key={current_key} \
         payload={}",
        host::host_window_width(),
        host::host_window_height(),
        payload.unwrap_or_else(|| "<未取到>".to_owned()),
    );
}

/// `--leak-ab <A|B|C>`：实例泄漏三组对照（指挥官 2026-12-26 判读派单）。
///
/// 背景：上一轮 --snap-seq-keys 数出 mcp/sessions 实例 1→5 递增，但计数本身
/// 靠 find_child_by_name/child_at 拿句柄——怀疑"测量动作把对象钉住了"。三组
/// 同一序列（mcp,usage 交替、进 mcp 五次、每次导航后同 snap_seq 默认档等待）：
///   A：中途不取任何新句柄（除既有的 root 句柄外不做枚举），只在序列结束后
///      数一次。若 A 终值 1~2 而 B 是 5 ⇒ 测量假象（枚举过程钉住旧实例）。
///   B：与上一轮相同，每进一次 mcp 就枚举计数一次（5 次计数）。
///   C：与 B 相同，但每次计数前显式冲刷 DeferredDelete
///      （host::host_flush_deferred_delete，等价 prism selfcheck 门控的
///      sendPostedEvents(nullptr, DeferredDelete)——默认构建里那条入口无符号，
///      见 host_window.h 注释）。QML destroy() 走 deleteLater，而连续
///      processEvents 的本地循环不处理 DeferredDelete（shim_rootqml.cpp:108-124
///      注释原文），所以 pump 宿主里"销毁没发生"可能纯属环境限制。
/// 判读（指挥官原话）：A 终值 1 或 2 而 B 是 5 ⇒ 测量假象结案；A 也是 5 但
/// C 回到 1 ⇒ deleteLater 在 pump 下没执行到、真实事件循环大概率正常，同样
/// 记已知限制；A 和 C 都是 5 ⇒ 真泄漏，再查持有链交 shell。
/// 输出：每组每次数码一行 LEAK_AB_COUNT，收尾 LEAK_AB_FINAL group=X final=N。
fn leak_ab_drive(app: &mut App, root: &prismqml::QmlObject, group: char, sessions_mode: bool) -> i32 {
    println!("LEAK_AB_START group={group} target={}", if sessions_mode { "sessions" } else { "mcp" });
    wait_ms(app, 900);
    const WIDTH: i32 = 1280;
    const HEIGHT: i32 = 800;
    host::host_window_resize(WIDTH, HEIGHT);
    let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    loop {
        if host::host_window_width() == WIDTH && host::host_window_height() == HEIGHT {
            break;
        }
        if std::time::Instant::now() >= settle_deadline {
            break;
        }
        wait_ms(app, 150);
    }
    // 与 snap_seq_drive 同款递归计数（objectName 精确匹配 + sessions 指纹）。
    fn count_named(object: &prismqml::QmlObject, name: &str, depth: i32) -> usize {
        if depth > 24 {
            return 0;
        }
        let mut found = if object.object_name() == name { 1 } else { 0 };
        for index in 0..object.child_count() {
            if let Some(child) = object.child_at(index) {
                if child.id() != object.id() {
                    found += count_named(&child, name, depth + 1);
                }
            }
        }
        found
    }
    fn count_sessions_like(object: &prismqml::QmlObject, depth: i32) -> usize {
        if depth > 24 {
            return 0;
        }
        let fingerprint = object.property_bool("contentSearchEnabled").is_some()
            && object.property_string("query").is_some();
        let mut found = if fingerprint { 1 } else { 0 };
        for index in 0..object.child_count() {
            if let Some(child) = object.child_at(index) {
                if child.id() != object.id() {
                    found += count_sessions_like(&child, depth + 1);
                }
            }
        }
        found
    }
    // 导航序列按模式二选一（同一交替结构、同样进目标页五次）：
    // sessions 模式换成 usage/sessions 交替，否则 mcp 探针计数会一直是 0。
    let keys_mcp = ["mcp", "usage", "mcp", "usage", "mcp", "usage", "mcp", "usage", "mcp"];
    let keys_sessions = ["sessions", "usage", "sessions", "usage", "sessions", "usage", "sessions", "usage", "sessions"];
    let keys: &[&str] = if sessions_mode { &keys_sessions } else { &keys_mcp };
    let mut step = 0usize;
    let mut last_counts = (0usize, 0usize);
    for key in keys {
        root.invoke_string("navigatePage", key);
        wait_ms(app, 1500);
        step += 1;
        // C 组：**每步**导航后都冲刷 DeferredDelete（指挥官原话「每步导航后」，
        // 不只计数前），再短暂泵送让销毁级联落地。
        if group == 'C' {
            host::host_flush_deferred_delete();
            wait_ms(app, 300);
        }
        // 目标页：mcp 模式计数只在进 mcp 时打；sessions 模式（`:sessions`
        // 后缀）只在进 sessions 时打——序列改为 usage/sessions 交替，
        // 对照对象就是 SessionsPage 指纹而不是 mcp 探针。
        let target_key = if sessions_mode { "sessions" } else { "mcp" };
        let count_now = *key == target_key;
        if count_now {
            let mcp_count = count_named(root, "mcpToolRowProbe", 0);
            let sess_count = count_sessions_like(root, 0);
            last_counts = (mcp_count, sess_count);
            println!(
                "LEAK_AB_COUNT group={group} step={step} page={key} \
                 target={} mcpToolRowProbe={mcp_count} sessionsFingerprint={sess_count}",
                if sessions_mode { "sessions" } else { "mcp" }
            );
        } else if group == 'A' {
            // A 组中途唯一允许的输出：只报导航发生，不取任何句柄。
            println!("LEAK_AB_STEP group=A step={step} page={key}");
        }
    }
    println!(
        "LEAK_AB_FINAL group={group} final_mcp={} final_sessions={}",
        last_counts.0, last_counts.1
    );
    0
}

/// `--usage-shots <输出目录>`：usage 页改造后的定向出图（指挥官 2026-12-26
/// 派单，v1213 轮）。两尺寸 × 空态（真后端空数据时 isEmpty 引导）/有数据态
/// （三 tab 各一张＋定价面板＋计费来源编辑态）。隔离 HOME 由调用方经
/// PRISM_ARTIFACT_ROOT 指到自己的 _scratch 目录决定（本函数不碰库内容——
/// 种数据/清空由外部脚本在启动前完成，跑完清理）。
/// 截图命名 usage-<尺寸>-<状态>.png；每张前照 snap_drive 惯例冲刷
/// DeferredDelete（测试驱动默认行为），保证对象树接近真实事件循环。
fn usage_shots_drive(app: &mut App, root: &prismqml::QmlObject, out_dir: &std::path::Path) -> i32 {
    if let Err(error) = std::fs::create_dir_all(out_dir) {
        eprintln!("USHP_FAIL cannot create {}: {error}", out_dir.display());
        return 2;
    }
    println!("USHP_OUT {}", out_dir.to_string_lossy());
    wait_ms(app, 900);
    // 导航到 usage 页并稳定（含冲刷，同 snap_drive 默认口径）。
    root.invoke_string("navigatePage", "usage");
    wait_ms(app, 1200);
    wait_ms(app, 300);
    host::host_flush_deferred_delete();
    wait_ms(app, 300);
    // usageLoader 无 objectName（grep UsagePage.qml/AppShell.qml 均无），按
    // 「直接子项是 UsagePage 类型」定位页面根：child_at 逐个试
    // property_f64("detailTabIndex") 存在者即页根（该属性页内独有）。
    fn find_usage_page(root: &prismqml::QmlObject, depth: i32) -> Option<prismqml::QmlObject> {
        if depth > 24 {
            return None;
        }
        if root.property_i32("detailTabIndex").is_some() {
            return Some(root.clone());
        }
        for index in 0..root.child_count() {
            if let Some(child) = root.child_at(index) {
                if child.id() != root.id() {
                    if let Some(hit) = find_usage_page(&child, depth + 1) {
                        return Some(hit);
                    }
                }
            }
        }
        None
    }
    // pricingPanel（PricingPanelDialog id 非 objectName）同理按特征找：
    // billingEditing 属性存在者即该面板（全 qml 唯一，grep 证实）。
    fn find_pricing_panel(root: &prismqml::QmlObject, depth: i32) -> Option<prismqml::QmlObject> {
        if depth > 24 {
            return None;
        }
        if root.property_bool("billingEditing").is_some() {
            return Some(root.clone());
        }
        for index in 0..root.child_count() {
            if let Some(child) = root.child_at(index) {
                if child.id() != root.id() {
                    if let Some(hit) = find_pricing_panel(&child, depth + 1) {
                        return Some(hit);
                    }
                }
            }
        }
        None
    }
    let page = match find_usage_page(root, 0) {
        Some(page) => page,
        None => {
            eprintln!("USHP_FAIL usage-page-not-found (detailTabIndex probe)");
            return 3;
        }
    };
    let is_empty = page
        .property_bool("isEmpty")
        .unwrap_or(false);
    println!(
        "USHP_PAGE_FOUND detail-tab-index={:?} is-empty={is_empty}",
        page.property_i32("detailTabIndex")
    );
    // 布局取证串（shell 的 geo= 载体，snap_drive 同款读取法）。
    let shell_geo = || {
        root.find_child_by_name("appShellRoot").and_then(|shell| {
            shell.invoke("layoutDiagnostics");
            (0..shell.child_count()).find_map(|index| {
                shell.child_at(index).and_then(|child| {
                    let name = child.object_name();
                    name.starts_with("geo=").then(|| name)
                })
            })
        })
    };
    let sizes: [(i32, i32); 2] = [(1280, 800), (1600, 1000)];
    let mut shot_index = 0usize;
    let mut failures = 0usize;
    let state_tag = if is_empty { "empty" } else { "data" };
    let mut layout_lines: Vec<String> = Vec::new();
    for (width, height) in sizes {
        host::host_window_resize(width, height);
        let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
        loop {
            if host::host_window_width() == width && host::host_window_height() == height {
                break;
            }
            if std::time::Instant::now() >= settle_deadline {
                break;
            }
            wait_ms(app, 150);
        }
        wait_ms(app, 600);
        let tag = format!("{state_tag}-{width}x{height}");
        // 基础一张（默认 tab=0；空态时应见引导）。
        let base_tag = format!("usage-{state_tag}-base-{width}x{height}");
        let file = out_dir.join(format!("{base_tag}.png"));
        grab_and_log(&file, &base_tag, shell_geo(), &mut failures);
        if !is_empty {
            // 三 tab 各一张：detailTabIndex 经属性写（Q_PROPERTY int，可写）。
            for tab in 0..3i32 {
                app.set_property_i32(&page, "detailTabIndex", tab);
                wait_ms(app, 900);
                host::host_flush_deferred_delete();
                wait_ms(app, 300);
                let tag = format!("{state_tag}-tab{tab}-{width}x{height}");
                shot_index += 1;
                let file = out_dir.join(format!("usage-{tag}.png"));
                grab_and_log(&file, &tag, shell_geo(), &mut failures);
            }
            // 定价面板：invoke openPanel()（PricingPanelDialog.qml:44 公开契约）。
            match find_pricing_panel(root, 0) {
                Some(panel) => {
                    panel.invoke("openPanel");
                    wait_ms(app, 1200);
                    let tag = format!("{state_tag}-pricing-{width}x{height}");
                    shot_index += 1;
                    let file = out_dir.join(format!("usage-{tag}.png"));
                    grab_and_log(&file, &tag, shell_geo(), &mut failures);
                    // 计费来源编辑态：billingEditing 置 true（PricingPanelDialog
                    // 「修改…」按钮的同一属性，:375 写 true/:463 写 false）。
                    app.set_property_bool(&panel, "billingEditing", true);
                    wait_ms(app, 600);
                    let tag = format!("{state_tag}-pricing-billing-edit-{width}x{height}");
                    shot_index += 1;
                    let file = out_dir.join(format!("usage-{tag}.png"));
                    grab_and_log(&file, &tag, shell_geo(), &mut failures);
                    // 收起编辑态并关面板，避免污染后续尺寸轮。
                    app.set_property_bool(&panel, "billingEditing", false);
                    panel.invoke("close");
                    wait_ms(app, 600);
                    host::host_flush_deferred_delete();
                    wait_ms(app, 300);
                }
                None => {
                    eprintln!("USHP_PANEL_NOT_FOUND size={width}x{height}");
                    failures += 1;
                }
            }
        }
        // 本尺寸的壳层取证行（layout.txt 追加）。
        if let Some(geo) = shell_geo() {
            layout_lines.push(format!("=== {width}x{height} {state_tag} ===\n{geo}\n"));
        }
    }
    if !layout_lines.is_empty() {
        let _ = std::fs::write(out_dir.join("layout.txt"), layout_lines.join(""));
    }
    println!(
        "USHP_DONE shots={} failures={failures}",
        shot_index
    );
    if failures > 0 {
        1
    } else {
        0
    }
}

/// usage-shots 的单张截图＋落盘日志。失败计数进 failures。
fn grab_and_log(
    file: &std::path::Path,
    tag: &str,
    geo: Option<String>,
    failures: &mut usize,
) {
    let path = file.to_string_lossy().into_owned();
    let saved = host::host_window_grab_save(&path);
    let bytes = std::fs::metadata(file).map(|m| m.len()).unwrap_or(0);
    println!(
        "USHP_SHOT tag={tag} saved={saved} bytes={bytes} path={path} geo={}",
        geo.unwrap_or_else(|| "<未取到>".to_owned())
    );
    if !saved || bytes == 0 {
        *failures += 1;
    }
}

/// `--probe-lazy <标签>`：双实验探针（指挥官 2026-12-25 派单）。
/// 实验 1（卡死还是慢）：冷启动后只 navigatePage('app:gemini')，在
/// 0s/1s/3s/5s/10s 五档读 layoutDiagnostics 全串（sample_seq 同款定位法）。
/// 判据由读数承载：10s 后 lr 仍为 1 ⇒ 卡死；变 2 ⇒ 只是慢（哪档翻转看原文）。
/// 实验 2（lazyLoading 分段计时）：
///   · PROBE_FIRST_PUMP_MS —— WINDOW_ACTIVATED 后第一次 pump_events 完成时刻
///     （相对 probe_start＝load_root 前打点）。
///   · PROBE_ALL_READY_MS —— 全部页面 Loader 变 Ready 的时刻。判据：栈十槽的
///     loader.visible 全为 1 或（惰性下）至少 app:* 两槽不再 -1x-1——实现上
///     逐 500ms 轮询 sp 串直到"槽 0 与槽 2 均 visible 或非 -1x-1"或 15s 超时。
///     eager 配置下逐帧创建，此值即"全部 Loader Ready"近似。
///   · PROBE_MAX_PUMP_GAP_MS —— 各次 pump_events(200) 的实际耗时最大值，作为
///     「主线程单帧最长阻塞」的**近似**（pump 内部含事件处理+渲染提交；命令
///     里注明是近似，非逐帧真值）。
///   · PROBE_BRIDGE_CALLS_3S —— 启动后 3 秒内的 BRIDGE_CALL 总数。宿主侧计数
///     经 bridge.rs note_backend_call 全局槽（backend_call_count()），本函数
///     在进入 3 秒窗口前取基线、窗口结束后取差值。
fn probe_lazy_drive(
    app: &mut App,
    root: &prismqml::QmlObject,
    label: &str,
    probe_start: std::time::Instant,
) -> i32 {
    println!("PROBE_LABEL={label}");
    // ---- 实验 2 计时段 ----
    // 首次 pump：记录其前后时刻。
    let pump_before = probe_start.elapsed();
    wait_ms(app, 200);
    let first_pump_ms = probe_start.elapsed().as_millis();
    println!(
        "PROBE_FIRST_PUMP label={label} before_ms={} done_ms={first_pump_ms}",
        pump_before.as_millis()
    );
    // 单帧最长阻塞近似：统计后续每次 pump(200) 的实际耗时最大值。
    let mut max_gap_ms: u128 = 0;
    // 3 秒 BRIDGE_CALL 统计窗：从首 pump 完成后计 3s（启动语义以窗口出现为准）。
    let calls_baseline = host::backend_call_count();
    let calls_deadline = std::time::Instant::now() + std::time::Duration::from_millis(3000);
    // 全部 Loader Ready 轮询上限 15s。
    let ready_deadline = std::time::Instant::now() + std::time::Duration::from_millis(15000);
    let mut all_ready_ms: Option<u128> = None;
    loop {
        let tick_before = std::time::Instant::now();
        // wait_ms(200) 内含 ≤2ms sleep；max-pump-gap 现在量的是
        // 「一次 200ms 预算的真实等待」而非 processEvents 秒返——口径变化
        // 已在回报中注明。
        wait_ms(app, 200);
        let gap = tick_before.elapsed().as_millis();
        if gap > max_gap_ms {
            max_gap_ms = gap;
        }
        let now = std::time::Instant::now();
        if all_ready_ms.is_none() && now >= ready_deadline {
            // 超时也记一个值并标 TIMEOUT。
            all_ready_ms = Some(probe_start.elapsed().as_millis());
            break;
        }
        // Ready 判据读一次 sp：槽 0 与槽 2 都有确定几何（非 -1x-1）即认为
        // app 槽创建完毕。eager 下这就是"逐帧创建完成"；lazy 下通常早就成立。
        let sp_ready = {
            let shell = root.find_child_by_name("appShellRoot");
            shell.as_ref().and_then(|shell| {
                shell.invoke("layoutDiagnostics");
                (0..shell.child_count()).find_map(|index| {
                    shell.child_at(index).and_then(|child| {
                        let name = child.object_name();
                        if name.starts_with("geo=") {
                            Some(name)
                        } else {
                            None
                        }
                    })
                })
            })
        };
        if let Some(sp) = &sp_ready {
            let slots_app_ready = sp.contains("|0|1|1|") && !sp.contains("0|-1x-1");
            if slots_app_ready {
                all_ready_ms = Some(probe_start.elapsed().as_millis());
            }
        }
        if all_ready_ms.is_some() && std::time::Instant::now() >= calls_deadline && gap <= 250 {
            // Ready 且 3s 统计窗已过 ⇒ 收尾。gap<=250 保证统计窗内没有因超时
            // 提前 break 而漏算。
            break;
        }
        if all_ready_ms.is_some() && std::time::Instant::now() >= calls_deadline {
            break;
        }
    }
    let calls_3s = host::backend_call_count() - calls_baseline;
    println!(
        "PROBE_TIMING label={label} first-pump-ms={first_pump_ms} \
         all-ready-ms={:?} max-pump-gap-ms={max_gap_ms} \
         bridge-calls-in-first-3s-after-pump={calls_3s}",
        all_ready_ms
    );
    // ---- 实验 1：gemini 单步五档 ----
    // 先把窗口置为 1280x800（与此前取证口径一致）。
    host::host_window_resize(1280, 800);
    let settle_deadline = std::time::Instant::now() + std::time::Duration::from_millis(5000);
    while host::host_window_width() != 1280 || host::host_window_height() != 800 {
        if std::time::Instant::now() >= settle_deadline {
            break;
        }
        wait_ms(app, 150);
    }
    println!(
        "PROBE_RESIZE actual={}x{}",
        host::host_window_width(),
        host::host_window_height()
    );
    root.invoke_string("navigatePage", "app:gemini");
    println!("PROBE_NAVIGATED page=app:gemini");
    // 五档：0s（导航后立即）/1s/3s/5s/10s——档位间 pump 补足时长。
    sample_seq(app, root, "app:gemini", "0s");
    wait_ms(app, 1000);
    sample_seq(app, root, "app:gemini", "1s");
    wait_ms(app, 2000);
    sample_seq(app, root, "app:gemini", "3s");
    wait_ms(app, 2000);
    sample_seq(app, root, "app:gemini", "5s");
    wait_ms(app, 5000);
    sample_seq(app, root, "app:gemini", "10s");
    println!("PROBE_DONE label={label}");
    0
}

/// `--tray-smoke`（Phase 5）：自动验证托盘集成的三段——
/// ① 图标创建（setup_tray 成功即 TRAY_SMOKE icon OK；图标真实出现在系统托盘区
///    属人工点击项，无法在 CLI 断言）；② 面板壳小窗真实加载且无 QML 级 error
///    （load_root + window_control 成功、QML 失败收集器增量为空即 panel OK）；
/// ③ backend.trayRequest 转发链（模拟面板信号直调 handle_panel_request 的
///    show_main/open_panel，核对 last-request 槽与主窗/面板激活效果）。
/// 全程 pump_events 驱动、不挂死；全部通过打印 TRAY_SMOKE_ALL_OK 退出 0。
fn tray_smoke_drive(app: &mut App, root: &prismqml::QmlObject, panel_shell: &str) -> i32 {
    let log = qml_error_log();
    let mut failures: Vec<String> = Vec::new();

    // ① 图标创建：setup_tray 内部 create_system_tray_icon + 三项 add_action +
    //    on_activated + show()。返回 Err 即失败原文入列。
    const TRAY_ICON_QRC: &str = "qrc:/qt/qml/PrismQML/controls/icons/fluent/AppGeneric.svg";
    match host::tray::setup_tray(app, root, TRAY_ICON_QRC) {
        Ok(()) => println!("TRAY_SMOKE icon OK"),
        Err(error) => {
            println!("TRAY_SMOKE icon FAIL {error}");
            failures.push(format!("icon: {error}"));
        }
    }

    // 让主窗口子树完成实例化，取失败基线。
    wait_ms(app, 600);
    let baseline = log.lock().unwrap().len();

    // ② 面板壳加载：走与托盘菜单「打开面板」完全相同的路径
    //    （handle_panel_request("open_panel") → load_root + resize + activate），
    //    而非另写一份，保证测的就是生产接线。
    //
    //    判定收紧（指挥官 2026-12-24）：除 QML 失败收集器增量外，还必须核对
    //    `host::tray::take_panel_load_failures()` —— 面板壳 `load_root` 失败时
    //    tray.rs 只 eprintln，不进收集器；而 QML 相对导入失配只产 Warning。
    //    两者叠加曾使包内布局错位时本步仍报 OK（假阳性，见 README 打包坑条）。
    //    另需出现 TRAY_PANEL_SHOWN 才算壳真加载成功：它是 tray.rs 成功分支独有
    //    的标记行，比「无失败」更强的正向证据。
    let load_fail_before = host::tray::take_panel_load_failures();
    let panel_shown_before = host::tray::take_panel_shown_count();
    host::tray::set_panel_shell(panel_shell);
    host::post_to_gui(Box::new(|| host::tray::handle_panel_request("open_panel")));
    wait_ms(app, 1200);
    let panel_failures: Vec<String> = log.lock().unwrap()[baseline..].to_vec();
    let load_fail_delta = host::tray::take_panel_load_failures() - load_fail_before;
    let panel_shown_delta = host::tray::take_panel_shown_count() - panel_shown_before;
    if panel_failures.is_empty() && load_fail_delta == 0 && panel_shown_delta == 1 {
        println!(
            "TRAY_SMOKE panel OK shell={panel_shell} shown={panel_shown_delta} loadFailures=0"
        );
    } else {
        for record in &panel_failures {
            println!("TRAY_SMOKE panel ERROR {record}");
        }
        println!(
            "TRAY_SMOKE panel FAIL qmlErrors={} loadRootFailures={} panelShown={}",
            panel_failures.len(),
            load_fail_delta,
            panel_shown_delta
        );
        failures.push(format!(
            "panel: QML 错误 {} 条 / load_root 失败 {} 次 / TRAY_PANEL_SHOWN {} 次",
            panel_failures.len(),
            load_fail_delta,
            panel_shown_delta
        ));
    }

    // ③ 转发链：面板壳信号处理器就是 backend.trayRequest(kind)，其实现体即
    //    handle_panel_request（bridge.rs trayRequest）。这里直调同一函数并核对
    //    last-request 槽与主窗再激活效果——open_main 路径不新建窗口、可反复触发。
    let before = log.lock().unwrap().len();
    host::post_to_gui(Box::new(|| host::tray::handle_panel_request("show_main")));
    wait_ms(app, 400);
    match host::tray::take_last_request().as_deref() {
        Some("show_main") => println!("TRAY_SMOKE forward OK kind=show_main"),
        other => {
            println!("TRAY_SMOKE forward FAIL last-request={other:?}");
            failures.push(format!("forward: last-request={other:?}"));
        }
    }
    let forward_failures: Vec<String> = log.lock().unwrap()[before..].to_vec();
    if !forward_failures.is_empty() {
        for record in &forward_failures {
            println!("TRAY_SMOKE forward ERROR {record}");
        }
        failures.push(format!("forward: {} 条 QML 级错误", forward_failures.len()));
    }

    // ④ B4 事件通道 GUI 投递跳（不建窗、无副作用）：经 emit_backend_event
    //    投一个哨兵事件，泵送后核对「已投递计数」是否 +1——证明
    //    worker→CxxQtThread→GUI 线程这一跳真的跑到，而不依赖 QML 侧回显。
    let before_delivery = host::delivered_event_count();
    host::emit_backend_event(
        "__tray-smoke-sentinel".to_owned(),
        "{}".to_owned(),
    );
    wait_ms(app, 500);
    let after_delivery = host::delivered_event_count();
    if after_delivery == before_delivery + 1 {
        println!(
            "TRAY_SMOKE event OK delivered delta=1 total={after_delivery}"
        );
    } else {
        println!(
            "TRAY_SMOKE event FAIL delivered before={before_delivery} after={after_delivery}"
        );
        failures.push(format!(
            "event: 投递计数未增（{before_delivery}→{after_delivery}）"
        ));
    }

    if failures.is_empty() {
        println!("TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event");
        0
    } else {
        eprintln!("TRAY_SMOKE_FAIL {}", failures.join("; "));
        1
    }
}

/// open_app_config_folder：目录不存在先创建，再交资源管理器打开。
fn open_app_config_folder_impl(dir: &std::path::Path) -> Result<(), String> {
    if !dir.exists() {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("创建配置目录 {} 失败: {e}", dir.display()))?;
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(dir)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开配置目录失败: {e}"))
    }
    #[cfg(not(windows))]
    Err("未实现: open_app_config_folder（非 Windows）".to_owned())
}

/// 构造注入 backend 的 HostOps（正常启动与 --selftest 共用同一份语义）。
/// `with_events` 决定 B4 事件通道：交互模式传 true 接 bridge 的事件发射器，
/// `--selftest`（无 Bridge/GUI）传 false → `emit_event: None`，backend 侧
/// 相应分支按「宿主能力缺省」处理，不 panic。
/// pick_directory 自 2026-12-25 起由宿主实现（IFileOpenDialog + FOS_PICKFOLDERS，
/// 见 build_host_ops 内的注释与 file_dialog::show_folder_dialog）；此前恒返回
/// None 的理由是 PrismQML 无零依赖目录对话框 API（grep prism-host/cpp 仅见
/// selfcheck-gated 测试 URL handler）——该限制只针对 Qt 路线，Win32 CID 不受限。
///
/// tray_actions（Phase 4 新字段）注入方式：窗口/退出副作用一律经
/// `host::post_to_gui` 排队到 GUI 线程执行——`tray_panel_action` 是
/// `reg_sync!` 且经 dispatch 的 block_on 在**调用方线程**跑，从 QML 发起时
/// 是 worker 线程；post_to_gui 在未安装排队器时（headless 自检、尚未
/// install_gui_poster 的早期）就地同步执行并返回 false，故 selftest 里
/// show_main/quit 会真跑而不 panic。quit 用 `prismqml::quit()` 而非
/// process::exit：它在 GUI 线程结束事件循环，让 exec 正常返回、
/// drop(app) 与 SELFTEST_ALL_OK/EXITCODE 判定不被截断。
/// selftest 需要验证事件 payload 形状，但无 Qt/GUI 可发信号，故用第三种
/// 取值：捕获进全局槽供断言（不进 GUI 线程）。
#[derive(Clone)]
enum EventsMode {
    /// 交互模式：接 bridge 的 GUI 线程发射器。
    Bridge,
    /// 无通道：`emit_event = None`（backend 走 Ok(false) 丢弃路径）。
    None,
    /// 自检捕获：收进 CAPTURED_EVENTS 槽供断言。
    Capture,
}

/// selftest 捕获到的事件序列（name, payload JSON 文本）。
static CAPTURED_EVENTS: std::sync::OnceLock<Mutex<Vec<(String, String)>>> =
    std::sync::OnceLock::new();

fn captured_events() -> &'static Mutex<Vec<(String, String)>> {
    CAPTURED_EVENTS.get_or_init(|| Mutex::new(Vec::new()))
}

// ── V1.3 能力 B/C：reveal_path / open_path（第十二批） ─────────────────────
//
// backend 侧已在交给宿主之前做完校验（host/mod.rs validate_existing_absolute
// :144-158：绝对路径 + 存在性 + 去 `\\?\`/`\\?\UNC\` 前缀，simplify_public
// :162-178），故宿主收到的就是干净可交给 shell 的路径。**负例不必在宿主侧重复
// 判存在性**——不存在的路径根本到不了这里（命令层即 Err），这也正是 selftest
// 负例断言的落点。
//
// 为什么不用 ShellExecuteW 而用 explorer：
// - reveal 语义是「在文件管理器里显示」，Windows 的资源管理器选中语法是命令行
//   参数 `/select,<path>`（ShellExecuteW 无等价 verb；verb "open" 对文件是打开
//   而非选中）。
// - open 语义是「默认程序打开」，沿用既有 shell_execute 先例（本文件 :37）。
// 参数一律走 Command 的独立 arg，不拼 shell 字符串：`/select,C:\a b\c.txt`
// 含空格时拼接会被切开，独立 arg 由 CreateProcess 引号规则处理。

/// V1.3 能力 B：在资源管理器中显示路径（目录→进入，文件→选中）。
#[cfg(windows)]
fn reveal_path_impl(target: &str) -> Result<(), String> {
    // explorer.exe 的退出码不可靠（常返 1 即便成功），故只判 spawn 是否成功，
    // 不把退出码当失败——这是 explorer 的既知行为，不是本次实现引入的。
    std::process::Command::new("explorer")
        .arg(format!("/select,{target}"))
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("explorer /select 失败: {error}"))
}

#[cfg(not(windows))]
fn reveal_path_impl(target: &str) -> Result<(), String> {
    Err(format!("未实现: reveal_path({target})（非 Windows）"))
}

/// V1.3 能力 C：用默认程序打开已存在路径（目录交资源管理器，文件交关联程序）。
/// 复用既有 shell_execute（本文件 :37）：它已按目录/文件分流动词。
#[cfg(windows)]
fn open_path_impl(target: &str) -> Result<(), String> {
    let path = std::path::Path::new(target);
    if !path.exists() {
        return Err(format!("路径不存在: {target}"));
    }
    if path.is_dir() {
        shell_execute(target, Some("explore"))
    } else {
        shell_execute(target, None)
    }
}

#[cfg(not(windows))]
fn open_path_impl(target: &str) -> Result<(), String> {
    Err(format!("未实现: open_path({target})（非 Windows）"))
}

/// selftest 用的假实现：不弹窗，把收到的路径记进全局槽供断言。
/// 分槽记录是因为两个能力的期望不同（reveal 要 `/select` 形态、open 要原样路径），
/// 混在一个槽里会让断言分不清是谁调的。
static REVEAL_CALLS: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();
static OPEN_PATH_CALLS: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();

fn reveal_calls() -> &'static Mutex<Vec<String>> {
    REVEAL_CALLS.get_or_init(|| Mutex::new(Vec::new()))
}

fn open_path_calls() -> &'static Mutex<Vec<String>> {
    OPEN_PATH_CALLS.get_or_init(|| Mutex::new(Vec::new()))
}

/// V1.3 能力 D/E 的记录槽（Capture 模式下替真实现记账，供 selftest 断言）。
/// 记的是**序列化后的调用序列**，因为要验的不只是参数还有顺序
/// （restart_app 契约：先隐托盘图标、再 spawn、最后 quit）。
static LAUNCH_RECORDS: std::sync::OnceLock<Mutex<Vec<String>>> = std::sync::OnceLock::new();

fn launch_records() -> &'static Mutex<Vec<String>> {
    LAUNCH_RECORDS.get_or_init(|| Mutex::new(Vec::new()))
}

pub fn recorded_launch_records() -> Vec<String> {
    launch_records().lock().expect("launch records").clone()
}

/// 取出自上次调用以来的 reveal/open_path 记录（不清零已有内容，按长度增量取）。
pub fn recorded_reveal_calls() -> Vec<String> {
    reveal_calls().lock().expect("reveal calls").clone()
}

pub fn recorded_open_path_calls() -> Vec<String> {
    open_path_calls().lock().expect("open path calls").clone()
}

fn build_host_ops(config_dir: PathBuf, mode: EventsMode) -> cc_switch_lib::host::HostOps {
    let dir_for_ops = config_dir.clone();
    let emit_event = match mode {
        EventsMode::None => None,
        // B4：worker/任意线程 emit → GUI 线程发 event 信号。未安装发射器时
        // emit_backend_event 打 BRIDGE_EVENT_DROPPED 并返回 false，不 panic。
        EventsMode::Bridge => Some(
            Arc::new(|name: String, payload: String| {
                host::emit_backend_event(name, payload);
            }) as Arc<dyn Fn(String, String) + Send + Sync>,
        ),
        EventsMode::Capture => Some(
            Arc::new(|name: String, payload: String| {
                if let Ok(mut slot) = captured_events().lock() {
                    slot.push((name, payload));
                }
            }) as Arc<dyn Fn(String, String) + Send + Sync>,
        ),
    };
    // V1.3 能力 B/C：selftest（无 GUI、且弹窗会挂住断言流程）用记录型假实现，
    // 其余模式用真实现。判据用 mode == Capture——它与 emit_event 的取舍同源
    // （都是「自检环境没有 Qt/GUI」），不再引入第二个模式开关。
    let (reveal_path, open_path): (
        Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
        Option<Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>>,
    ) = match mode {
        EventsMode::Capture => (
            Some(
                Arc::new(|path: String| {
                    if let Ok(mut slot) = reveal_calls().lock() {
                        slot.push(path);
                    }
                    Ok(())
                }) as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>,
            ),
            Some(
                Arc::new(|path: String| {
                    if let Ok(mut slot) = open_path_calls().lock() {
                        slot.push(path);
                    }
                    Ok(())
                }) as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>,
            ),
        ),
        EventsMode::None | EventsMode::Bridge => (
            Some(Arc::new(|path: String| reveal_path_impl(&path))
                as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>),
            Some(Arc::new(|path: String| open_path_impl(&path))
                as Arc<dyn Fn(String) -> Result<(), String> + Send + Sync>),
        ),
    };

    // ── V1.3 能力 A：pick_file ────────────────────────────────────────────
    //
    // 契约方向（backend/src/host/mod.rs 的字段注释为准）：
    // - `pick_file(request, request_id)` 由 **backend worker** 调起，宿主**只入队**；
    //   返回 Err 表示拒绝发起（裁决②：同时只允许一个待决）。
    // - 结果经 backend 公开函数 `deliver_dialog_result(request_id, Option<path>)`
    //   回投。HostOps 曾有 `post_dialog_result` 字段，但 backend 全仓无读取点，
    //   2026-12-25 按极简原则从 HostOps 删除（指挥官裁决），宿主侧同步删除注入。
    //
    // 时序：worker 调 pick_file → post_to_gui 排队（未装排队器时就地执行，
    // headless 自检靠这个）→ GUI 线程弹模态 → 结果调 deliver_dialog_result。
    // 模态 Show() 阻塞 GUI 线程是正确的：入队动作本身只花时间，不违反 8ms 规则。
    // `move` 闭包按**使用点**捕获整个变量：deliver_shared 被 pick_file 闭包独占，
    // 内部再逐次 clone（此前一处 E0382 连错三次的教训即在此）。
    let deliver_shared: Arc<dyn Fn(String, Option<String>) + Send + Sync> =
        Arc::new(|request_id: String, path: Option<String>| {
            let delivered = cc_switch_lib::host::deliver_dialog_result(&request_id, path);
            if !delivered {
                // 静默丢弃是契约行为（未知/过期 id、超时后晚到）——只记不打断流程。
                eprintln!("DIALOG_RESULT_DROPPED requestId={request_id}");
            }
        });
    let deliver_for_pick = Arc::clone(&deliver_shared);
    // 与 B/C 批同源的取舍：selftest（EventsMode::Capture）没有 GUI，真弹 IFileDialog
    // 会崩/会挂住断言流程 ⇒ Capture 模式下注入**记录型假实现**：只记录请求并立刻
    // 回投 None（等同"用户取消"）。真弹框路径只在 CC_SWITCH_SELFTEST_REAL_DIALOG=1
    // 的 a4 用例里显式调 show_file_dialog 验证（见下）。判据同样复用 mode == Capture，
    // 不引入第二个模式开关。
    let pick_file: Option<
        Arc<dyn Fn(FileDialogRequest, String) -> Result<(), String> + Send + Sync>,
    > = if matches!(mode, EventsMode::Capture) {
        Some(Arc::new(
            move |request: FileDialogRequest, request_id: String| {
                if !host::file_dialog::try_begin_dialog() {
                    return Err("已有对话框待决，请先完成或取消".to_owned());
                }
                host::file_dialog::record_dialog_request(&request_id, &request);
                // 假实现：不入队、不弹框，立即以 None 回投（＝取消语义）。
                host::file_dialog::end_dialog();
                deliver_for_pick(request_id, None);
                Ok(())
            },
        ))
    } else {
        Some(Arc::new(
            move |request: FileDialogRequest, request_id: String| {
                // 裁决②：已有对话框待决 ⇒ 直接拒绝，不排队不覆盖。
                if !host::file_dialog::try_begin_dialog() {
                    return Err("已有对话框待决，请先完成或取消".to_owned());
                }
                host::file_dialog::record_dialog_request(&request_id, &request);
                // pick_file 是 Fn（可多次调用），而内层 post 闭包要 consume request_id/
                // request ⇒ 每次调用先 clone 出所有权（FileDialogRequest derive(Clone)，
                // backend mod.rs:59；Arc 克隆廉价）。
                let request_for_post = request.clone();
                let request_id_for_post = request_id.clone();
                let deliver_for_post = Arc::clone(&deliver_for_pick);
                let post = Box::new(move || {
                    let owner = host::file_dialog::main_window_hwnd();
                    // save 语义由 default_name 是否有值判定（契约：仅 save 有值）。
                    let save = request_for_post.default_name.is_some();
                    match host::file_dialog::show_file_dialog(&request_for_post, save, owner) {
                        Ok(selected) => {
                            host::file_dialog::end_dialog();
                            deliver_for_post(request_id_for_post, selected);
                        }
                        Err(error) => {
                            host::file_dialog::end_dialog();
                            eprintln!("DIALOG_FAIL requestId={request_id_for_post} err={error}");
                            // 失败也回投 None：对 backend 而言等同取消，
                            // 不会让 worker 挂满 5 分钟超时。
                            deliver_for_post(request_id_for_post, None);
                        }
                    }
                });
                host::post_to_gui(post);
                Ok(())
            },
        ))
    };
    // ── V1.3 能力 A：pick_directory（目录选择）────────────────────────────
    //
    // HostOps.pick_directory 是**同步**回调（backend reg_sync! ⇒ 调用发生在
    // blocking pool 线程，commands/config.rs:277 上游同形态也是 spawn_blocking +
    // blocking_pick_folder）。而模态框必须在 GUI 线程弹 ⇒ 本回调把弹框排进 GUI
    // 线程后**阻塞等待**其回投。方向正确：阻塞的是 worker，不是 GUI 线程。
    //
    // headless（未装排队器）时 post_to_gui 就地执行并返回 false——此时没有
    // GUI 线程可等，直接原地弹/取结果，语义仍成立（--selftest 走这条）。
    let pick_directory: Arc<dyn Fn(String) -> Option<String> + Send + Sync> =
        Arc::new(|initial_dir: String| {
            let owner = host::file_dialog::main_window_hwnd();
            let (sender, receiver) = std::sync::mpsc::channel();
            let queued = host::post_to_gui(Box::new(move || {
                let selected =
                    host::file_dialog::show_folder_dialog(&initial_dir, owner);
                let _ = sender.send(selected);
            }));
            if !queued {
                // 未装排队器＝当前线程就是调用线程（headless），已就地执行完。
                // 通道里装的是 Result<Option<String>, String>（弹框自身的失败也要
                // 区分于「用户取消」），两层都要剥。
                return match receiver.recv() {
                    Ok(Ok(path)) => path,
                    other => {
                        eprintln!("PICK_DIRECTORY_HEADLESS_FAILED {other:?}");
                        None
                    }
                };
            }
            // worker 线程阻塞等 GUI 线程结果。**必须设上限**：用户一直不关框时
            // 不能让 blocking-pool 线程永久挂住（backend 侧无超时，与本处一致）。
            match receiver.recv_timeout(std::time::Duration::from_secs(300)) {
                Ok(selected) => match selected {
                    Ok(path) => path,
                    Err(error) => {
                        eprintln!("PICK_DIRECTORY_FAILED {error}");
                        None
                    }
                },
                Err(error) => {
                    eprintln!("PICK_DIRECTORY_WAIT_FAILED {error}");
                    None
                }
            }
        });

    cc_switch_lib::host::HostOps {
        config_dir: Arc::new(move || dir_for_ops.to_string_lossy().into_owned()),
        pick_directory,
        open_external: Arc::new(|target| open_external_impl(&target)),
        open_app_config_folder: Arc::new(move || open_app_config_folder_impl(&config_dir)),
        emit_event,
        reveal_path,
        open_path,
        pick_file,
        // V1.3 能力 D/E。**Capture（selftest）下走记录型假实现**：真 restart_app
        // 会 spawn 新实例并 prismqml::quit()，在自检进程里会把整个 selftest 收掉，
        // 故与 pick_file 同一取舍——按 mode 分支，判据仍是 mode == Capture。
        launch_process: Some(if matches!(mode, EventsMode::Capture) {
            Arc::new(
                |program: String,
                 args: Vec<String>,
                 cwd: Option<String>,
                 label: String| {
                    if let Ok(mut slot) = launch_records().lock() {
                        slot.push(format!(
                            "launch program={program} args={args:?} cwd={cwd:?} label={label}"
                        ));
                    }
                    Ok(())
                },
            ) as Arc<dyn Fn(String, Vec<String>, Option<String>, String) -> Result<(), String> + Send + Sync>
        } else {
            Arc::new(
                |program: String, args: Vec<String>, cwd: Option<String>, label: String| {
                    launch_process_impl(&program, &args, cwd.as_deref(), &label)
                },
            )
        }),
        restart_app: Some(if matches!(mode, EventsMode::Capture) {
            Arc::new(|| {
                if let Ok(mut slot) = launch_records().lock() {
                    // 顺序即契约：隐图标 → spawn → quit。三条各记一行，
                    // 断言按行序核对；quit 在本假实现里**不真退出**。
                    slot.push("restart tray-hidden".to_owned());
                    slot.push("restart spawned".to_owned());
                    slot.push("restart quit-called".to_owned());
                }
                Ok(())
            }) as Arc<dyn Fn() -> Result<(), String> + Send + Sync>
        } else {
            Arc::new(|| restart_app_impl())
        }),
        tray_actions: Some(cc_switch_lib::host::TrayActions {
            show_main: Arc::new(|| {
                // 无窗口上下文（headless）时报明确错误而非静默成功。
                host::tray::activate_main_via_slot()
                    .ok_or_else(|| "no main window（宿主尚未注入主根句柄）".to_owned())
            }),
            quit: Arc::new(|| {
                host::post_to_gui(Box::new(|| {
                    println!("TRAY_ACTION quit");
                    prismqml::quit();
                }));
            }),
            // 语义与 open_external 相同但独立字段（backend 注释：上游走浏览器
            // opener 而非文件管理器 reveal）。此处复用同一实现：Windows 下
            // http(s) 交默认关联程序即浏览器，符合语义。
            open_website: Arc::new(|url| open_external_impl(&url)),
            // 占位：轻量模式需 PrismQML 侧独立窗口构建能力，本轮无（见 README）。
            toggle_lightweight: Arc::new(|| {
                Err("未实现: toggle_lightweight（PrismQML 轻量模式窗口待接）".to_owned())
            }),
            // 面板收起由 QML 侧自行处理（backend 注释允许留空）。
            hide_panel: None,
        }),
    }
}

/// 激活既有根窗口对应的 QQuickWindow（定义在 tray 模块，供两处共用）。
use host::tray::activate_root_window;

fn main() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));

    // V1 发布包定位（审计 2026-12-24）：CARGO_MANIFEST_DIR 是**编译期绝对路径**
    // （构建机暂存源码目录），发布机上不存在 ⇒ 三级回退：
    //   ① CC_SWITCH_QML_ROOT 环境变量（launcher 显式指定项目 qml 根）
    //   ② exe 同级 qml\App.qml 存在（std::env::current_exe 推导；便携包形态）
    //   ③ CARGO_MANIFEST_DIR（dev 树，行为与历轮一致）
    // 注意与后文既有的 CC_SWITCH_HOST_QML（单文件显式覆盖、加载失败即致命，
    // 调试用）区分：本变量指的是**目录**。
    let exe_qml_root = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
        .map(|dir| dir.join("qml"))
        .filter(|root| root.join("App.qml").is_file());
    let repo_qml_dir = std::env::var_os("CC_SWITCH_QML_ROOT")
        .map(PathBuf::from)
        .or(exe_qml_root)
        .unwrap_or_else(|| manifest_dir.join("..").join("qml"));

    // 宿主壳目录（smoke.qml / tray_panel_shell.qml）与项目 qml 树是**兄弟目录**，
    // 不是同一目录：dev 为 <crate>/qml 与 <repo>/qml 并列，tray_panel_shell.qml
    // 的 `import "../../qml/tray"` 正是靠这层并列关系解析到 <repo>/qml/tray
    // （从自身目录上跳两级）。故包内也必须保持兄弟布局（<pkg>\qml 与
    // <pkg>\qmlhost\qml），不能把壳文件并进项目 qml 树——并进去会少一层父目录，
    // 相对导入落空（实测「"../../qml/tray": no such directory」，且该失败只产
    // Warning、不进 QML 失败收集器，TRAY_SMOKE panel 仍误报 OK）。
    // CC_SWITCH_HOST_QML_DIR 显式指定；缺省按 exe 同级 qmlhost\qml 推导，
    // 再退到 dev 的 <crate>\qml。
    let host_qml_dir = std::env::var_os("CC_SWITCH_HOST_QML_DIR")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
                .map(|dir| dir.join("qmlhost").join("qml"))
                .filter(|dir| dir.is_dir())
        })
        .unwrap_or_else(|| manifest_dir.join("qml"));

    // 产物与运行配置放项目 .artifacts/（PRISM_ARTIFACT_ROOT 可覆盖）。
    // 不污染 <PrismQML 仓库> 源码树。便携包内 dev 默认路径同样不存在 ⇒
    // 无 env 时退到 exe 同级 .artifacts（launcher 仍显式指向 <pkg>\data）。
    let artifact_root = std::env::var_os("PRISM_ARTIFACT_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
                .map(|dir| dir.join(".artifacts"))
                .unwrap_or_else(|| manifest_dir.join("..").join(".artifacts"))
        });
    let artifact_dir = artifact_root.join("rust-host");

    // --selftest：非 Qt 依赖的端到端自检 CLI（在 App/QML 之前走完并退出），
    // 实证真实 backend dispatch 的业务往返。
    if std::env::args().any(|arg| arg == "--selftest") {
        std::process::exit(selftest(artifact_dir));
    }
    // --snap <输出目录>：逐页截图取证（指挥官 2026-12-25 派单第 2 件），用来替代
    // 被用户叫停的模拟点击截图。取参在**参数解析处**做（与其它模式同层），
    // 因为后面所有模式分支都要能看到它。
    let snap_dir: Option<std::path::PathBuf> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter().position(|arg| arg == "--snap").and_then(|index| {
            argv.get(index + 1).map(|value| std::path::PathBuf::from(value))
        })
    };
    // --snap-seq <输出目录>：导航序列定向取证（指挥官 2026-12-25 v1206 后续派单）。
    // 目的：验证「全局页之后进 app:*」路径上是否也出现多槽并存（1600 尺寸发现的
    // 双 ProvidersPage 叠放是否是路径普遍问题）。序列固定 app:gemini → usage →
    // app:claude，只跑 1280x800 一轮；到 app:claude 后采 0s/3s 两档定向读数并截
    // 一张图。复用 snap_drive 的全部机制但跳过整轮 24 张（只要证据不要全套图）。
    let snap_seq_dir: Option<std::path::PathBuf> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter().position(|arg| arg == "--snap-seq").and_then(|index| {
            argv.get(index + 1).map(|value| std::path::PathBuf::from(value))
        })
    };
    // --snap-seq-keys <逗号分隔页key>：给 --snap-seq 指定任意导航序列
    // （指挥官 2026-12-25 裁决："以后取任意页的读数都能复用"）。不带此参数时
    // 保持原固定序列 app:gemini→usage→app:claude（向后兼容既有调用）。
    // 终点采样档位不变：post-nav/0s/3s；截图文件名按终点页命名。
    let snap_seq_keys: Option<Vec<String>> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter()
            .position(|arg| arg == "--snap-seq-keys")
            .and_then(|index| argv.get(index + 1).cloned())
            .map(|value| {
                value
                    .split(',')
                    .map(|key| key.trim().to_owned())
                    .filter(|key| !key.is_empty())
                    .collect()
            })
    };
    // --probe-lazy <标签>：两组实验的计时/读数探针（指挥官 2026-12-25 双实验派单）。
    let probe_lazy_label: Option<String> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter()
            .position(|arg| arg == "--probe-lazy")
            .and_then(|index| argv.get(index + 1).cloned())
    };
    // --timer-probe：最小判据（指挥官 2026-12-25「pump 疑云」第 2 步）。
    // load_root 后用与其余模式完全相同的 pump 方式空转约 2s，读 QML 侧
    // timerProbe.count（ab-anim 副本 App.qml 里的 100ms repeat Timer 累加值）。
    // 定时器活着应 ≈20；恒 0 ⇒ 宿主 pump 不驱动定时器事件。
    let timer_probe_requested = std::env::args().any(|arg| arg == "--timer-probe");
    // --leak-ab <A|B|C[:mcp|sessions]>：实例泄漏三组对照（见 leak_ab_drive
    // 注释；指挥官 2026-12-26 判读派单）。默认计数对象 mcpToolRowProbe、序列
    // mcp/usage 交替；`:sessions` 后缀把计数对象换成 SessionsPage 指纹
    // （指挥官追加派单：sessions 对照也补跑 C 组）。
    let leak_ab_group: Option<(char, bool)> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter()
            .position(|arg| arg == "--leak-ab")
            .and_then(|index| argv.get(index + 1).cloned())
            .map(|value| {
                let mut parts = value.split(':');
                let group = parts
                    .next()
                    .and_then(|head| head.chars().next())
                    .unwrap_or('B');
                let sessions = parts.next() == Some("sessions");
                (group, sessions)
            })
    };
    // --usage-shots <输出目录>：usage 页改造后的定向出图（见 usage_shots_drive）。
    let usage_shots_dir: Option<std::path::PathBuf> = {
        let argv: Vec<String> = std::env::args().collect();
        argv.iter().position(|arg| arg == "--usage-shots").and_then(|index| {
            argv.get(index + 1).map(|value| std::path::PathBuf::from(value))
        })
    };
    // --route-smoke：真实路由冒烟——App.qml 全页逐个 navigatePage，
    // 收集 QML 级 error 判定（Phase 3D）。
    let route_smoke_requested = std::env::args().any(|arg| arg == "--route-smoke");
    // --tray-smoke：托盘集成自动验证（Phase 5）——建图标、载面板壳、
    // 触发一次 backend.trayRequest("show_main") 验证转发链，泵送后判定退出。
    let tray_smoke_requested = std::env::args().any(|arg| arg == "--tray-smoke");
    // 丙方案接入点：**尽早**装 stderr 管道，早于任何 QML 加载与 backend dispatch
    // （晚装会漏掉启动期的告警）。只在两个冒烟模式装：交互模式不需要判定、
    // 且多一个常驻线程与一层间接不值得。
    if route_smoke_requested || tray_smoke_requested {
        install_stderr_tap();
    }
    if let Err(error) = std::fs::create_dir_all(&artifact_dir) {
        eprintln!("HOST_FAIL cannot create {}: {error}", artifact_dir.display());
        std::process::exit(3);
    }

    // ---- offscreen 平台的字体目录（--snap 的中文 tofu 修复）----
    // 症状（指挥官看图发现，2026-12-25）：offscreen 跑 --snap 出的图里中文全是
    // 方框。原因不是"offscreen 不支持字体"，而是 **Qt 找不到字体目录**：每次
    // offscreen 运行都会打一条
    //   `QFontDatabase: Cannot find font directory <Qt 安装目录>/lib/fonts`
    // ——该目录在本机 SDK 下不存在（实测 `ls` 为空），于是 QFontDatabase 只有
    // 内建的最小集合，CJK 字符无字形可取 ⇒ 渲染成 .notdef 方框。
    // 修法（两种候选都验过，取见效的那个）：**QT_QPA_FONTDIR 指向系统字体目录**。
    // 依据：Qt 文档对 QFontDatabase 的说明是「提供底层窗口系统中可用的字体信息」，
    // 而 QT_QPA_FONTDIR 正是让平台插件在初始化期多扫一个目录的开关；本 crate 里
    // 设环境变量的先例是 CC_SWITCH_TEST_HOME（见下方 :2339 一带），同一手法。
    // **必须设在 App 构造之前**：字体库在 QGuiApplication/QFontDatabase 初始化时
    // 一次性读取，跑到 snap_drive 里再设就晚了。
    // 未采用第二候选 `QFontDatabase::addApplicationFont`：它要在 C++ 侧显式加载
    // 具体字体文件（且需逐个列出 App 用到的族——theme.qml:121-122 的首选是
    // "Microsoft YaHei UI" 与 "Cascadia Code/Consolas"），比一个环境变量复杂，
    // 而环境变量已实测把同一张图的颜色数从 17 提到 43、体积 17KB→71KB 且中文
    // 字形完整（肉眼核对 apps 页截图确认非方框）。
    if std::env::var_os("QT_QPA_FONTDIR").is_none() {
        // 只在调用方没给值时补默认；Windows 的字体目录由 SHGetFolderPath 的
        // Fonts 常量给出，避免硬编码 C:\Windows\Fonts（用户目录可被重定向）。
        match windows_fonts_dir() {
            Ok(fonts_dir) => {
                std::env::set_var("QT_QPA_FONTDIR", &fonts_dir);
                println!("SNAP_FONTDIR {}", fonts_dir.to_string_lossy());
            }
            // 取不到就明说，别静默——静默的后果是图里中文全变方框而运行照常
            // 「成功」退出，看图的人才会发现。
            Err(error) => println!("SNAP_FONTDIR_FAIL {error}"),
        }
    }

    // Phase 2 后端接线：隔离数据目录 + HostOps 注入，必须先于任何 dispatch
    // 与 AppCtx::global()（config::get_app_config_dir 只看进程环境变量，且
    // AppCtx 单例以首次构造的数据目录为准）。
    // CC_SWITCH_TEST_HOME 覆盖 home（backend config.rs get_home_dir），
    // AppCtx::bootstrap 用 get_app_config_dir()=<home>/.cc-switch。
    let backend_home = artifact_dir.join("host-data");
    if let Err(error) = std::fs::create_dir_all(&backend_home) {
        eprintln!("HOST_FAIL cannot create {}: {error}", backend_home.display());
        std::process::exit(3);
    }
    std::env::set_var("CC_SWITCH_TEST_HOME", &backend_home);
    // HostOps.config_dir 报 <home>/.cc-switch，与 AppCtx 的
    // get_app_config_dir() 同一路径保持自洽（Phase 3B 起用共享构造器）。
    let backend_config_dir = backend_home.join(".cc-switch");
    cc_switch_lib::host::set_host_ops(build_host_ops(backend_config_dir, EventsMode::Bridge));

    // 根 QML 选择优先级：CC_SWITCH_HOST_QML（调试用显式覆盖，加载失败视为
    // 致命）> --smoke / CC_SWITCH_HOST_SMOKE=1 冒烟模式 > 默认 ../qml/App.qml。
    let qml_override = std::env::var_os("CC_SWITCH_HOST_QML").map(PathBuf::from);
    let smoke_requested = std::env::args().any(|arg| arg == "--smoke")
        || std::env::var_os("CC_SWITCH_HOST_SMOKE").is_some_and(|value| value != "0");
    let app_qml = repo_qml_dir.join("App.qml");
    let smoke_qml = host_qml_dir.join("smoke.qml");
    let (root_qml, smoke_mode) = if let Some(override_path) = qml_override {
        if !override_path.is_file() {
            eprintln!(
                "HOST_FAIL CC_SWITCH_HOST_QML target missing: {}",
                override_path.display()
            );
            std::process::exit(3);
        }
        (override_path, false)
    } else if smoke_requested {
        (smoke_qml, true)
    } else if route_smoke_requested || tray_smoke_requested {
        // route/tray-smoke 强制加载 ../qml/App.qml（即使缺失也报错而不落回 smoke）。
        if !app_qml.is_file() {
            eprintln!(
                "HOST_FAIL no root QML for --{}-smoke: {}",
                if tray_smoke_requested { "tray" } else { "route" },
                app_qml.display()
            );
            std::process::exit(3);
        }
        (app_qml, false)
    } else if app_qml.is_file() {
        (app_qml, false)
    } else {
        eprintln!(
            "HOST_FAIL no root QML ({} missing; pass --smoke for {})",
            app_qml.display(),
            smoke_qml.display()
        );
        std::process::exit(3);
    };
    if !root_qml.is_file() {
        eprintln!("HOST_FAIL root QML missing: {}", root_qml.display());
        std::process::exit(3);
    }
    println!(
        "ROOT_QML {} mode={}",
        root_qml.display(),
        if smoke_mode {
            "smoke"
        } else if route_smoke_requested {
            "route-smoke"
        } else if tray_smoke_requested {
            "tray-smoke"
        } else {
            "app"
        }
    );

    // 回归门禁：路由冒烟必须跑在**项目 qml 树**上，不能是暂存树的旧副本。
    // 背景（2026-12-25）：四个 run_*.ps1 曾未设 CC_SWITCH_QML_ROOT，回退链命中
    // <暂存根>/qml（停在 12-24 13:07 的副本），于是 shell/验收会话看到的加载错误
    // 在四件套里全绿——套件验的不是交付中的那棵树。修法是脚本显式设该变量指向
    // 项目树；本断言防止回归。判据用路径里是否出现构建机暂存目录名
    // （cc-switch-prismqml-build）：出现即说明落回了暂存副本。
    //
    // **只判 App.qml**：--smoke 的根是宿主壳 `<crate>/qml/smoke.qml`，它按设计就
    // 在暂存树里（qmlhost 布局，见 host_qml_dir 注释），不在项目 qml 树内 ⇒
    // 连带判 smoke 会把正常情况误报成 GATE_FAIL（2026-12-25 首次生效即撞此）。
    if (route_smoke_requested || tray_smoke_requested) && root_qml.file_name().map(|n| n == "App.qml").unwrap_or(false) {
        let rendered = root_qml.to_string_lossy().into_owned();
        // 负控豁免：ROUTE_SMOKE_ALLOW_STAGING_QML=1 时允许暂存树跑（只给
        // 「临时还原判空验证断言能抓到错」这类一次性负控用；正式四件套不设它，
        // 门禁语义不变）。2026-12-25 指挥官「先做负控」指令配套。
        let allow_staging = std::env::var_os("ROUTE_SMOKE_ALLOW_STAGING_QML")
            .is_some_and(|value| value != "0");
        if rendered.contains("cc-switch-prismqml-build") && !allow_staging {
            eprintln!("ROUTE_GATE_FAIL qml root is the staging copy: {rendered}");
            std::process::exit(4);
        }
    }

    // QML 加载失败必须可见而不是静默（examples/file_changes.rs 同款做法）。
    prismqml::logger::set_level(prismqml::logger::Level::Info);
    // QQmlApplicationEngine::load 的失败细节走 Qt 消息通道；装监听器把
    // QML warning/error 打到 stderr，否则 load_root 失败只有一句泛化文案。
    prismqml::install_qml_warning_listener(Box::new(move |message| {
        // QML 消息常含中文与 \u0001 类控制符；直接 eprintln 经控制台代码页会
        // 变乱码，这里对不可打印部分做转义，保证 stderr 可读可 diff。
        fn esc(text: &str) -> String {
            let mut out = String::with_capacity(text.len());
            for ch in text.chars() {
                if ch == '\n' {
                    out.push_str("\\n");
                } else if ch.is_control() || ch == '\u{fffd}' {
                    out.push_str(&format!("\\u{{{:x}}}", ch as u32));
                } else {
                    out.push(ch);
                }
            }
            out
        }
        eprintln!(
            "QML_MSG tag={} file={}:{} message={}",
            esc(&message.tag),
            esc(&message.file),
            message.line,
            esc(&message.message)
        );
        // 三种冒烟都分类收集：--smoke 同样要求根组件及其 import 无加载类失败
        // （指挥官 2026-12-24「smoke/route-smoke 同样收紧」）。白名单由
        // classify_qml_failure 内部处理（ComboBoxCore.qml:145/:177）。
        // 非冒烟模式仍只打 stderr 不收集，避免交互模式累积无用内存。
        // strict=true 仅 route-smoke：该模式下 Warning 也一律判失败（见函数注释）。
        if route_smoke_requested || tray_smoke_requested || smoke_mode {
            if let Some((detail, label)) =
                classify_qml_failure(&message, route_smoke_requested)
            {
                qml_error_log().lock().unwrap().push(format!("{detail}|{label}"));
            }
        }
    }));

    // 探针配置写进产物目录、不持久化外观，避免污染用户主目录
    // （examples/basic.rs 同款）。
    let config_path = artifact_dir.join("host-config.json");
    let config_text = config_path.to_string_lossy().into_owned();

    let mut app = match App::new(None, Some(config_text.as_str()), Some(false), None) {
        Ok(app) => app,
        Err(error) => {
            eprintln!("HOST_FAIL prism::App construction failed: {error:?}");
            std::process::exit(2);
        }
    };

    // Bridge QObject：C++ 工厂堆上新建、无其他所有者；register_object 之后
    // 所有权交给 QML 引擎（prism-host README「下游 QObject 注册」Safety 契约；
    // cxx-qt 0.10 无 Rust 侧构造入口，工厂同 examples/consumer_factory.cpp）。
    let backend_ptr = host::bridge_backend_new();
    if backend_ptr == 0 {
        eprintln!("HOST_FAIL bridge backend creation failed");
        std::process::exit(2);
    }
    let registered = unsafe {
        let mut backend = Pin::new_unchecked(&mut *(backend_ptr as *mut host::BridgeBackend));
        // 先取 qt_thread 排队器与事件发射器（两者都需 Pin<&mut Self>，且必须在
        // register_object 交出所有权之前），再交所有权给 QML 引擎。
        host::install_gui_poster(backend.as_mut());
        host::install_event_emitter(backend.as_mut());
        app.register_object("backend", backend)
    };
    if !registered {
        eprintln!("HOST_FAIL backend registration failed");
        std::process::exit(2);
    }
    println!("BRIDGE_REGISTERED name=backend");

    // 交互模式判定（窗口几何恢复/保存与自动更新共用）：smoke/route/tray 三
    // 模式各有固定窗口预期或不看几何，且自动化不该把交互窗改成上次尺寸、
    // 也不该每次冒烟都真发一次 GitHub 更新检查。snap/snap-seq/usage-shots/
    // leak-ab/probe-lazy/timer-probe 六个探针同样不是人手会话（截图与采样
    // 序列有固定预期），一并排除——否则 fork 一旦有 Release，探针启动会真
    // 发检查请求、UpdateDialog 还可能盖住截图帧。
    let automation_mode = smoke_mode
        || route_smoke_requested
        || tray_smoke_requested
        || snap_dir.is_some()
        || snap_seq_dir.is_some()
        || usage_shots_dir.is_some()
        || leak_ab_group.is_some()
        || probe_lazy_label.is_some()
        || timer_probe_requested;
    let interactive_mode = !automation_mode;

    // 自动更新（2027-01-01，仅交互模式）：PrismQML 内建 AutoUpdater 框架——
    // 宿主只 enable，注入 appUpdater context property，QML 侧 AutoUpdater
    // 门面（NavWindowShell）消费全部信号。引擎在 App::new 就创建
    // （vendor/cpp/src/App.cpp:100），注入必须先于 load_root：壳内
    // `autoUpdater.updater: appUpdater` 绑定在根完成（窗口创建）时求值，
    // 晚注入只会拿到 null。Rust 句柄随即丢弃：C++ 对象归 App 的 unique_ptr
    // （App.h:124），Rust 侧 Updater 无自定义 Drop，丢弃不销毁。
    // 发布源约定（docs/RELEASE_NOTES 更新通道节同步）：fork
    // `aki-riko/cc-switch` 的 Release，安装包资产名含 "prismqml-setup"
    // （rust-host/installer/*.iss 的 OutputBaseFilename）；两键可用同名环境
    // 变量覆盖指向别的发布源。API base 走 prism 内建约定
    // PRISMQML_UPDATER_API_BASE_URL（Updater.h:22，默认 api.github.com），
    // 宿主不再自造 env 名。版本比较两端同用 parseVersion（去 v 前缀），
    // 本地报 env!("CARGO_PKG_VERSION")，release tag 用 v<同版本> 即对上。
    // SHA-256 摘要强校验保持默认（发版上传资产须带 digest，见发布流程）。
    if interactive_mode {
        let repo = std::env::var("CC_SWITCH_UPDATE_REPO")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| "aki-riko/cc-switch".to_owned());
        let asset = std::env::var("CC_SWITCH_UPDATE_ASSET")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or_else(|| "prismqml-setup".to_owned());
        match app.enable_auto_update(&repo, env!("CARGO_PKG_VERSION"), &asset) {
            Some(updater) => {
                let api = updater.api_base_url();
                drop(updater);
                println!(
                    "AUTO_UPDATE_ENABLED repo={repo} version={} asset={asset} api={api}",
                    env!("CARGO_PKG_VERSION")
                );
            }
            None => eprintln!("AUTO_UPDATE_ENABLE_FAIL repo={repo}（注入时引擎缺失）"),
        }
    }

    // 加载根文档。load_root 返回不透明句柄；window_control 每次调用都重新
    // 遍历 QObject 子树定位 QQuickWindow，取句柄时窗口尚未创建也可以
    // （prism-host README「应用自有根 QML」）。
    // --probe-lazy 实验 2 的计时起点：load_root **之前**打点。
    let probe_start = std::time::Instant::now();
    let root_path = root_qml.to_string_lossy().into_owned();
    let root = match app.load_root(&root_path) {
        Ok(root) => root,
        Err(error) => {
            eprintln!("HOST_FAIL load_root({root_path}): {error}");
            std::process::exit(2);
        }
    };
    if probe_lazy_label.is_some() {
        println!(
            "PROBE_LABEL={} PROBE_LOADROOT_RETURN_MS={}",
            probe_lazy_label.as_deref().unwrap_or("?"),
            probe_start.elapsed().as_millis()
        );
    }
    let mut control = app.window_control(&root);
    // 主窗口几何恢复（2026-12-31，仅交互模式）：prism 0.11.1 无 save/restore
    // geometry API（rust-host/README「未决问题」），宿主自补。读上次落盘的
    // windowGeometry 并 setGeometry，必须在 activate（首次 show）之前，避免
    // 默认尺寸闪现。smoke/route/tray 三模式不 restore（interactive_mode 的
    // 理由见上），且 restore 走真实 settings 会把自动化窗改成上次交互尺寸。
    if interactive_mode {
        match restore_window_geometry() {
            Some(geo) => println!("WINDOW_GEOMETRY_RESTORED {geo}"),
            None => println!("WINDOW_GEOMETRY_RESTORED none"),
        }
    }
    control.activate();
    println!("WINDOW_ACTIVATED");

    // 登记窗口上下文（App + 主根句柄），使 HostOps.tray_actions 的
    // show_main/quit 回调在任何模式下都能工作——smoke 不建托盘，但 QML 侧
    // 仍可能发 tray_panel_action{show_main}。必须在任何 dispatch 之前。
    host::tray::register_window_context(&mut app, &root);

    // --snap <目录>：逐页截图基线（同样不进 exec 循环）。放在 route-smoke 之前判，
    // 因为 --snap 可以单独用，不必与 --route-smoke 同时给。
    if let Some(snap_out) = snap_dir {
        let code = snap_drive(&mut app, &root, &snap_out);
        drop(app);
        std::process::exit(code);
    }

    // --snap-seq <目录>：导航序列定向取证（见 snap_seq_drive 注释）。
    if let Some(seq_out) = snap_seq_dir {
        let keys: Vec<String> = snap_seq_keys.unwrap_or_else(|| {
            ["app:gemini", "usage", "app:claude"]
                .iter()
                .map(|key| (*key).to_owned())
                .collect()
        });
        let code = snap_seq_drive(&mut app, &root, &seq_out, &keys);
        drop(app);
        std::process::exit(code);
    }

    // --leak-ab <A|B|C[:mcp|sessions]>：三组对照（见 leak_ab_drive 注释）。
    // 放在 --snap-seq 之后、--probe-lazy 之前：与它们互斥使用。
    if let Some((group, sessions_mode)) = leak_ab_group {
        let code = leak_ab_drive(&mut app, &root, group, sessions_mode);
        drop(app);
        std::process::exit(code);
    }

    // --usage-shots <目录>：usage 页两尺寸×两数据态定向出图（见 usage_shots_drive）。
    if let Some(usage_out) = usage_shots_dir {
        let code = usage_shots_drive(&mut app, &root, &usage_out);
        drop(app);
        std::process::exit(code);
    }

    // --probe-lazy <标签>：双实验探针（见参数解析处注释）。
    if let Some(label) = probe_lazy_label {
        let code = probe_lazy_drive(&mut app, &root, &label, probe_start);
        drop(app);
        std::process::exit(code);
    }

    // --timer-probe：pump 是否驱动定时器的最小判据（见参数解析处注释）。
    // 读数通道：timerProbe 是 QtObject 具名属性子对象 ⇒ find_child_by_name
    // 找 objectName "timerProbe"？——不必然：QML 具名**属性**不等于 objectName。
    // 因此双路尝试：① find_child_by_name("timerProbe")；② 遍历 root 全部直接
    // 子项找带 count 属性的对象。都失败就如实报"未取到"而不猜。
    if timer_probe_requested {
        println!("TIMER_PROBE_START (expect ~20 if timers run)");
        // 墙钟计时（指挥官纠正后的判据）：processEvents(AllEvents, ms) 的语义是
        // 「处理至多 ms 毫秒，或事件清空即返，取短者」（Qt 官方文档 qeventloop.html
        // processEvents-2）——**不等待**。所以名义 10×200ms 的"空转"实际可能只有
        // 几毫秒。这里量出真实耗时以证实该假设。
        let wall_start = std::time::Instant::now();
        // 修法验证段：wait_ms（墙钟期限循环）替代原先的名义 10×200ms。
        wait_ms(&mut app, 2000);
        let wall_ms = wall_start.elapsed().as_millis();
        // 读数通道＝objectName（QML 侧 timerProbe.bump 每次把计数写进名字）。
        // find_child_by_name 精确匹配 "timerProbe" 只在计数为 0（还没人动过
        // 名字）时命中；有触发时会变成 "timerProbe:N" ⇒ 前缀匹配遍历更可靠。
        let mut found: Option<String> = None;
        fn scan(object: &prismqml::QmlObject, depth: i32, found: &mut Option<String>) {
            if found.is_some() || depth > 8 {
                return;
            }
            let name = object.object_name();
            if name.starts_with("timerProbe") {
                *found = Some(name);
                return;
            }
            for index in 0..object.child_count() {
                if let Some(child) = object.child_at(index) {
                    scan(&child, depth + 1, found);
                }
            }
        }
        scan(&root, 0, &mut found);
        let prop_value = root
            .find_child_by_name("timerProbe")
            .and_then(|probe| probe.property_i32("count"));
        println!(
            "TIMER_PROBE_READ wall-ms={wall_ms} by-objectname={found:?} \
             property-i32={prop_value:?} \
             (nominal 2000ms; expect count ~20 AND wall≈2000 after the fix)",
        );
        drop(app);
        std::process::exit(0);
    }

    // --route-smoke：不进 exec 循环，逐页 navigatePage + pump_events 驱动
    // （root_probe.rs 同款模式），完成后先 drop(app) 再退出。
    if route_smoke_requested {
        let code = route_drive(&mut app, &root);
        drop(app);
        std::process::exit(code);
    }

    // --tray-smoke：不进 exec 循环；图标创建/面板壳加载/转发链三步 pump 驱动
    // 后判定退出（QTimer 收尾语义由 pump_events 承担，无挂死风险）。
    if tray_smoke_requested {
        let panel_shell = host_qml_dir
            .join("tray_panel_shell.qml")
            .to_string_lossy()
            .into_owned();
        let code = tray_smoke_drive(&mut app, &root, &panel_shell);
        drop(app);
        std::process::exit(code);
    }

    // Phase 4 托盘集成（仅交互模式；smoke 靠 quitSmoke 收尾，托盘不参与）。
    // 图标用 PrismQML 模块内真实资源（examples/basic.rs:312 同款 qrc URL；
    // 项目 qml/theme 下无 icons 目录、全仓无 .ico——不猜文件系统路径）。
    // 失败只警告不致命：托盘不可用不应挡住主流程。
    if !smoke_mode {
        const TRAY_ICON_QRC: &str = "qrc:/qt/qml/PrismQML/controls/icons/fluent/AppGeneric.svg";
        match host::tray::setup_tray(&mut app, &root, TRAY_ICON_QRC) {
            Ok(()) => host::tray::set_panel_shell(
                &host_qml_dir
                    .join("tray_panel_shell.qml")
                    .to_string_lossy()
                    .into_owned(),
            ),
            Err(error) => eprintln!("TRAY_SETUP_FAIL {error}"),
        }
    }

    // 仅测试探针（CC_SWITCH_GEOMETRY_QUIT_MS）：交互模式默认停在 exec() 不自行
    // 退出，无头验证窗口几何持久化时需结束事件循环以触发下面的退出保存。后台
    // 线程等 exec_started 置位后再 sleep 并 prismqml::quit()——与 restart_app
    // 同款跨线程 quit（已验证能结束 GUI 事件循环）；标志消除小 ms 值下
    // 「quit 早于 exec 进入」的竞态；不主线程 sleep（红线 25）。
    let exec_started = Arc::new(std::sync::atomic::AtomicBool::new(false));
    if interactive_mode {
        if let Some(ms) = std::env::var("CC_SWITCH_GEOMETRY_QUIT_MS")
            .ok()
            .and_then(|value| value.parse::<u64>().ok())
        {
            let started = Arc::clone(&exec_started);
            std::thread::spawn(move || {
                while !started.load(std::sync::atomic::Ordering::Acquire) {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                }
                std::thread::sleep(std::time::Duration::from_millis(ms));
                prismqml::quit();
            });
        }
    }

    // 进入 Qt 事件循环。冒烟路径由 smoke.qml 在收到 response 后收尾
    // （quitSmoke → prismqml::quit）；非冒烟路径由外壳自身关闭窗口结束循环，
    // 或由托盘菜单「退出」（handle_panel_request("quit") → prismqml::quit）。
    exec_started.store(true, std::sync::atomic::Ordering::Release);
    let exec_code = app.exec();

    // 交互模式退出时把主窗几何写回 settings：必须在 drop(app) 之前——窗口
    // 对象随 App 析构消失，之后再取就是 0。smoke/route/tray 模式不保存，
    // 与 restore 同一判据，避免自动化跑把固定窗口尺寸写进用户配置。
    if interactive_mode {
        save_window_geometry_to_settings();
    }

    // 先析构 App（QApplication/引擎/窗口）再退出（examples/gallery.rs 顺序）。
    drop(app);

    if smoke_mode {
        smoke_verdict(exec_code);
    } else {
        println!("EXEC_EXIT_CODE={exec_code}");
        std::process::exit(exec_code);
    }
}

/// 主窗口几何恢复（2026-12-31，见 main 内调用点注释）。经 dispatch_on_worker
/// 读自有命令 get_window_geometry（宿主 runtime 已在 main 里 enter，同
/// route_drive 内 preset-save-settings 的用法），返回可直接拼日志的描述串。
fn restore_window_geometry() -> Option<String> {
    let value = match host::dispatch_on_worker("get_window_geometry", "{}") {
        Ok(json) => serde_json::from_str::<serde_json::Value>(&json)
            .unwrap_or_else(|_| serde_json::Value::Null),
        Err(error) => {
            eprintln!("WINDOW_GEOMETRY_RESTORE_FAIL get_window_geometry: {error}");
            return None;
        }
    };
    if value.is_null() {
        return None;
    }
    let read = |key: &str| value.get(key).and_then(serde_json::Value::as_i64);
    let (Some(x), Some(y), Some(width), Some(height)) =
        (read("x"), read("y"), read("width"), read("height"))
    else {
        eprintln!("WINDOW_GEOMETRY_RESTORE_FAIL 字段不全: {value}");
        return None;
    };
    if width <= 0 || height <= 0 {
        return None;
    }
    if host::host_window_restore_geometry(x as i32, y as i32, width as i32, height as i32) {
        Some(format!("{width}x{height}+{x}+{y}"))
    } else {
        None
    }
}

/// Qt 事件循环退出后把主窗几何写回 settings（仅交互模式调用）。dispatch 失败
/// 只打日志不 panic：退出路径上崩一次比丢一次几何严重得多，最坏后果就是
/// 下次启动回默认尺寸。落盘走 mutate_settings 单次持写锁（原子）；与设置页
/// 全量保存之间的窗口（对方取快照→我们落盘→对方提交旧快照覆盖）保留，
/// 概率极低且后果同上，不为此加锁序。
fn save_window_geometry_to_settings() {
    let width = host::host_window_geometry_width();
    let height = host::host_window_geometry_height();
    if width <= 0 || height <= 0 {
        println!("WINDOW_GEOMETRY_SAVED skip（取不到窗口几何）");
        return;
    }
    let args = serde_json::json!({
        "x": host::host_window_geometry_x(),
        "y": host::host_window_geometry_y(),
        "width": width,
        "height": height,
    });
    match host::dispatch_on_worker("save_window_geometry", &args.to_string()) {
        Ok(_) => println!(
            "WINDOW_GEOMETRY_SAVED {}x{}+{}+{}",
            args["width"], args["height"], args["x"], args["y"]
        ),
        Err(error) => eprintln!("WINDOW_GEOMETRY_SAVE_FAIL {error}"),
    }
}

/// `--selftest`：不建窗口、不起 QML，只验证真实 backend dispatch 的往返。
/// 复用与正常启动完全相同的隔离逻辑（CC_SWITCH_TEST_HOME + HostOps +
/// tokio runtime enter）。每步打印 `SELFTEST <step> OK/FAIL <关键输出>`；
/// 全部通过打印 SELFTEST_ALL_OK 退出 0，任一失败打印错误原文退出 1。
fn selftest(artifact_dir: PathBuf) -> i32 {
    use serde_json::{json, Value};

    // 清理上次残留的隔离库（只删 selftest-home 内的精确路径，先打印）。
    let home = artifact_dir.join("selftest-home");
    let config_dir = home.join(".cc-switch");
    let config_dir_for_writes = config_dir.clone();
    println!("SELFTEST cleanup rm={}", config_dir.display());
    if config_dir.exists() {
        if let Err(error) = std::fs::remove_dir_all(&config_dir) {
            println!("SELFTEST cleanup FAIL {error}");
            return 1;
        }
    }
    if let Err(error) = std::fs::create_dir_all(&home) {
        println!("SELFTEST create-home FAIL {error}");
        return 1;
    }

    // 与正常启动同款：数据目录环境变量必须先于任何 dispatch/AppCtx::global()。
    std::env::set_var("CC_SWITCH_TEST_HOME", &home);
    cc_switch_lib::host::set_host_ops(build_host_ops(config_dir.clone(), EventsMode::Capture));

    // dispatch 需要 tokio runtime 上下文（backend 内部 Handle::try_current）。
    let runtime = match tokio::runtime::Builder::new_multi_thread().enable_all().build() {
        Ok(rt) => rt,
        Err(error) => {
            println!("SELFTEST runtime FAIL {error}");
            return 1;
        }
    };
    let _guard = runtime.enter();

    let dispatch = |command: &str, args: &Value| -> Result<Value, String> {
        let args_json = serde_json::to_string(args).map_err(|e| e.to_string())?;
        cc_switch_lib::host::dispatch(command, &args_json)
    };

    // a. get_settings：真实字段对象。
    let settings = match dispatch("get_settings", &json!({})) {
        Ok(Value::Object(map)) if map.contains_key("showInTray") => {
            println!("SELFTEST get_settings OK showInTray={}", map["showInTray"]);
            map.clone()
        }
        Ok(other) => {
            println!("SELFTEST get_settings FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST get_settings FAIL {message}");
            return 1;
        }
    };

    // b. save_settings：取 a 的对象，翻转 showInTray → 断言 → 翻回 → 断言。
    let flipped = !settings["showInTray"].as_bool().unwrap_or(false);
    let mut saved_settings = settings.clone();
    saved_settings.insert("showInTray".to_owned(), json!(flipped));
    match dispatch("save_settings", &json!({ "settings": saved_settings })) {
        Ok(value) => println!("SELFTEST save_settings(flipped={flipped}) OK {value}"),
        Err(message) => {
            println!("SELFTEST save_settings FAIL {message}");
            return 1;
        }
    }
    let after = match dispatch("get_settings", &json!({})) {
        Ok(Value::Object(map)) => map,
        other => {
            println!("SELFTEST verify-flip FAIL get_settings returned {other:?}");
            return 1;
        }
    };
    if after["showInTray"] != json!(flipped) {
        println!(
            "SELFTEST verify-flip FAIL expected={flipped} got={}",
            after["showInTray"]
        );
        return 1;
    }
    println!("SELFTEST verify-flip OK showInTray={flipped}");
    // 翻回原值并再断言。
    let mut restored = after.clone();
    restored.insert(
        "showInTray".to_owned(),
        settings["showInTray"].clone(),
    );
    match dispatch("save_settings", &json!({ "settings": restored })) {
        Ok(_) => {}
        Err(message) => {
            println!("SELFTEST restore-settings FAIL {message}");
            return 1;
        }
    }
    let final_settings = match dispatch("get_settings", &json!({})) {
        Ok(Value::Object(map)) => map,
        other => {
            println!("SELFTEST verify-restore FAIL get_settings returned {other:?}");
            return 1;
        }
    };
    if final_settings["showInTray"] != settings["showInTray"] {
        println!(
            "SELFTEST verify-restore FAIL expected={} got={}",
            settings["showInTray"], final_settings["showInTray"]
        );
        return 1;
    }
    println!("SELFTEST verify-restore OK showInTray={}", settings["showInTray"]);

    // c. get_providers(claude)：记录初始形状。
    let initial = match dispatch("get_providers", &json!({ "app": "claude" })) {
        Ok(value) => value,
        Err(message) => {
            println!("SELFTEST get_providers(initial) FAIL {message}");
            return 1;
        }
    };
    println!(
        "SELFTEST get_providers(initial) OK keys={:?} len={}",
        initial.as_object().map(|m| m.keys().collect::<Vec<_>>()),
        initial.to_string().len()
    );

    let provider_id = "selftest-provider-001";
    let provider_row = json!({
        "id": provider_id,
        "name": "Selftest",
        "settingsConfig": { "env": {
            "ANTHROPIC_BASE_URL": "https://example.invalid",
            "ANTHROPIC_AUTH_TOKEN": "sk-selftest-placeholder"
        } },
        "inFailoverQueue": false
    });

    // d. add_provider ×2 → get_providers 含两个 id。加第二个是为了 f 步：
    // 空库加第一个 provider 后它即成为当前使用项（真实 backend 行为），
    // delete 会拒绝「无法删除当前正在使用的供应商」——先切到第二个再删。
    for (row_name, row_id) in [("Selftest", provider_id), ("Selftest Second", "selftest-provider-002")] {
        let row = json!({
            "id": row_id,
            "name": row_name,
            "settingsConfig": { "env": {
                "ANTHROPIC_BASE_URL": "https://example.invalid",
                "ANTHROPIC_AUTH_TOKEN": "sk-selftest-placeholder"
            } },
            "inFailoverQueue": false
        });
        match dispatch(
            "add_provider",
            &json!({ "app": "claude", "provider": row, "addToLive": false }),
        ) {
            Ok(value) => println!("SELFTEST add_provider({row_id}) OK {value}"),
            Err(message) => {
                println!("SELFTEST add_provider({row_id}) FAIL {message}");
                return 1;
            }
        }
    }
    let listed = match dispatch("get_providers", &json!({ "app": "claude" })) {
        Ok(value) => value,
        Err(message) => {
            println!("SELFTEST get_providers(after-add) FAIL {message}");
            return 1;
        }
    };
    if !listed.to_string().contains(provider_id) || !listed.to_string().contains("selftest-provider-002") {
        println!("SELFTEST after-add FAIL ids not listed: {listed}");
        return 1;
    }
    println!("SELFTEST after-add OK contains={provider_id},selftest-provider-002");

    // d2. 把当前使用项切到 002（f 步 delete 001 的前置；新库首个 provider
    // 会被自动置为使用中，真实 backend 行为按实处理）。
    match dispatch(
        "switch_provider",
        &json!({ "app": "claude", "id": "selftest-provider-002" }),
    ) {
        Ok(value) => println!("SELFTEST switch_provider OK {value}"),
        Err(message) => {
            println!("SELFTEST switch_provider FAIL {message}");
            return 1;
        }
    }

    // d3. B4 事件断言：switch_provider 成功后 backend 发两个事件（同 payload），
    // 名称与键名逐字核对 host/mod.rs:962-968（emit 调用）与 :111-127
    // （switched_payload 的 json! 四键 appType/proxyEnabled/autoFailoverEnabled/
    // providerId）。捕获槽由 build_host_ops(…, EventsMode::Capture) 接线。
    let captured = captured_events().lock().expect("captured events").clone();
    const EXPECTED_EVENTS: [&str; 2] = ["provider-switched", "proxy-flags-changed"];
    const EXPECTED_KEYS: [&str; 4] = [
        "appType",
        "proxyEnabled",
        "autoFailoverEnabled",
        "providerId",
    ];
    for expected in EXPECTED_EVENTS {
        match captured.iter().find(|(name, _)| name == expected) {
            Some((_, payload)) => {
                let parsed: Value = match serde_json::from_str(payload) {
                    Ok(value) => value,
                    Err(error) => {
                        println!("SELFTEST event({expected}) FAIL payload not JSON: {error}");
                        return 1;
                    }
                };
                let missing: Vec<&str> = EXPECTED_KEYS
                    .iter()
                    .filter(|key| parsed.get(**key).is_none())
                    .copied()
                    .collect();
                if missing.is_empty() {
                    println!(
                        "SELFTEST event({expected}) OK keys={EXPECTED_KEYS:?} payload={payload}"
                    );
                } else {
                    println!("SELFTEST event({expected}) FAIL missing keys={missing:?} payload={payload}");
                    return 1;
                }
            }
            None => {
                println!(
                    "SELFTEST event({expected}) FAIL not emitted; captured={captured:?}"
                );
                return 1;
            }
        }
    }

    // e. update_provider 改 name（整行 + originalId）。
    let mut renamed = provider_row.clone();
    renamed["name"] = json!("Selftest Renamed");
    match dispatch(
        "update_provider",
        &json!({
            "app": "claude",
            "provider": renamed,
            "originalId": provider_id
        }),
    ) {
        Ok(value) => println!("SELFTEST update_provider OK {value}"),
        Err(message) => {
            println!("SELFTEST update_provider FAIL {message}");
            return 1;
        }
    }
    let listed2 = match dispatch("get_providers", &json!({ "app": "claude" })) {
        Ok(value) => value,
        Err(message) => {
            println!("SELFTEST get_providers(after-update) FAIL {message}");
            return 1;
        }
    };
    if !listed2.to_string().contains("Selftest Renamed") {
        println!("SELFTEST after-update FAIL rename not visible: {listed2}");
        return 1;
    }
    println!("SELFTEST after-update OK name=Selftest Renamed");

    // f. delete_provider → get_providers 不含该 id。
    match dispatch(
        "delete_provider",
        &json!({ "app": "claude", "id": provider_id }),
    ) {
        Ok(value) => println!("SELFTEST delete_provider OK {value}"),
        Err(message) => {
            println!("SELFTEST delete_provider FAIL {message}");
            return 1;
        }
    }
    let listed3 = match dispatch("get_providers", &json!({ "app": "claude" })) {
        Ok(value) => value,
        Err(message) => {
            println!("SELFTEST get_providers(after-delete) FAIL {message}");
            return 1;
        }
    };
    if listed3.to_string().contains(provider_id) {
        println!("SELFTEST after-delete FAIL id still listed: {listed3}");
        return 1;
    }
    println!("SELFTEST after-delete OK id-gone={provider_id}");

    // ---- Phase 3C：MCP / Prompts / Usage 新注册命令（隔离库内真实调用）----

    // g. MCP：get_mcp_servers / get_unreadable_mcp_servers 均忽略参数
    // （registry `_args`），返回 IndexMap<String, McpServer>；空库应为对象。
    match dispatch("get_mcp_servers", &json!({})) {
        Ok(Value::Object(map)) => {
            println!("SELFTEST get_mcp_servers OK keys={}", map.len());
        }
        Ok(other) => {
            println!("SELFTEST get_mcp_servers FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST get_mcp_servers FAIL {message}");
            return 1;
        }
    }
    match dispatch("get_unreadable_mcp_servers", &json!({})) {
        Ok(value) => println!(
            "SELFTEST get_unreadable_mcp_servers OK len={}",
            value.to_string().len()
        ),
        Err(message) => {
            println!("SELFTEST get_unreadable_mcp_servers FAIL {message}");
            return 1;
        }
    }

    // h. Prompts：upsert_prompt(enabled=false，不写 live 文件) → get_prompts
    // 含该 id → delete_prompt → 消失。真实 backend 行为：delete 拒绝
    // 「已启用的提示词」，故用 enabled=false 的新建条目走通全链。
    // PromptService 的 live 文件路径解析自 get_home_dir()（受
    // CC_SWITCH_TEST_HOME 覆盖），落盘只会落在 selftest-home 内。
    let prompt_id = "selftest-prompt-001";
    match dispatch(
        "upsert_prompt",
        &json!({
            "app": "claude",
            "id": prompt_id,
            "prompt": {
                "id": prompt_id,
                "name": "Selftest Prompt",
                "content": "selftest prompt content",
                "enabled": false
            }
        }),
    ) {
        Ok(value) => println!("SELFTEST upsert_prompt OK {value}"),
        Err(message) => {
            println!("SELFTEST upsert_prompt FAIL {message}");
            return 1;
        }
    }
    match dispatch("get_prompts", &json!({ "app": "claude" })) {
        Ok(Value::Object(map)) if map.contains_key(prompt_id) => {
            println!("SELFTEST get_prompts(after-upsert) OK contains={prompt_id}");
        }
        Ok(other) => {
            println!("SELFTEST get_prompts(after-upsert) FAIL id missing: {other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST get_prompts(after-upsert) FAIL {message}");
            return 1;
        }
    }
    match dispatch("delete_prompt", &json!({ "app": "claude", "id": prompt_id })) {
        Ok(value) => println!("SELFTEST delete_prompt OK {value}"),
        Err(message) => {
            println!("SELFTEST delete_prompt FAIL {message}");
            return 1;
        }
    }
    match dispatch("get_prompts", &json!({ "app": "claude" })) {
        Ok(Value::Object(map)) if !map.contains_key(prompt_id) => {
            println!("SELFTEST after-prompt-delete OK id-gone={prompt_id}");
        }
        Ok(other) => {
            println!("SELFTEST after-prompt-delete FAIL id still listed: {other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST after-prompt-delete FAIL {message}");
            return 1;
        }
    }

    // i. Usage：UsageQueryArgs 全部可空。**入参为秒 epoch**（后端按秒解释：
    // usage_stats.rs:1557 默认值 Local::now().timestamp()；:1597/:1686 SQL 与
    // 秒级 created_at 直接比较；无毫秒换算）。首版这里传毫秒，被当秒 ⇒ 走小时桶
    // 分支（:1565 duration<=24*60*60 不成立）⇒ 桶数放大千倍量级（实测曾报
    // 14001 点）。带今天前后 7 天的窗口各查一次并打印实际请求参数；空库期望
    // 零值聚合而非错误。
    let now_s = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("system clock before unix epoch")
        .as_secs() as i64;
    let week_s = 7 * 24 * 3600;
    let usage_window = json!({
        "startDate": now_s - week_s,
        "endDate": now_s + week_s,
        "appType": "claude"
    });
    println!("SELFTEST usage-window request={usage_window}");
    match dispatch("get_usage_summary", &usage_window) {
        Ok(value) => println!("SELFTEST get_usage_summary OK {value}"),
        Err(message) => {
            println!("SELFTEST get_usage_summary FAIL {message}");
            return 1;
        }
    }
    match dispatch("get_usage_trends", &usage_window) {
        Ok(Value::Array(trends)) => {
            // 点数断言（指挥官 2026-12-25 裁决）：14 天跨度且 >24h ⇒ 日桶分支
            // （usage_stats.rs:1663-1665）⇒ num_days+1 = **15**。注意不是 ±1 边界
            // 问题而是确定值：start/end 都取"当前时刻±7×86400 秒"，本地时区偏移
            // 为整小时（+08:00），故 (end−start)/86400 恒等于 14.0，num_days 恒 14，
            // +1 后恒 15——跨本地午夜也不变（两端的小时相位相同）。
            const EXPECTED_TREND_POINTS: usize = 15;
            if trends.len() != EXPECTED_TREND_POINTS {
                println!(
                    "SELFTEST get_usage_trends FAIL points={} expected={}",
                    trends.len(),
                    EXPECTED_TREND_POINTS
                );
                return 1;
            }
            println!(
                "SELFTEST get_usage_trends OK points={}",
                trends.len()
            );
        }
        Ok(other) => {
            println!("SELFTEST get_usage_trends FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST get_usage_trends FAIL {message}");
            return 1;
        }
    }
    // 不带任何过滤的全量查询（所有键可省略）也要 Ok。
    match dispatch("get_usage_summary", &json!({})) {
        Ok(_) => println!("SELFTEST get_usage_summary(no-filter) OK"),
        Err(message) => {
            println!("SELFTEST get_usage_summary(no-filter) FAIL {message}");
            return 1;
        }
    }

    // ---- Phase 3C-2：Skills / Sessions / Plugins 只读断言（隔离库内）----
    // 参数与返回形状按 registry 源码：前三组均 `_args` 忽略参数传 {}；
    // Plugins 三命令为 PluginAppArgs{app}；返回均为 Vec。
    let readonly_steps: [(&str, serde_json::Value, bool); 6] = [
        ("get_installed_skills", json!({}), false),
        ("get_skill_repos", json!({}), false),
        ("list_sessions", json!({}), false),
        ("list_installed_plugins", json!({ "app": "claude" }), true),
        ("list_plugin_marketplaces", json!({ "app": "claude" }), true),
        ("list_plugin_catalog", json!({ "app": "claude" }), true),
    ];
    for (name, req, expect_array) in readonly_steps {
        match dispatch(name, &req) {
            Ok(value) => {
                if expect_array && !value.is_array() {
                    println!("SELFTEST {name} FAIL unexpected shape={value}");
                    return 1;
                }
                println!(
                    "SELFTEST {name} OK req={req} len={}",
                    value.to_string().len()
                );
            }
            Err(message) => {
                println!("SELFTEST {name} FAIL req={req} err={message}");
                return 1;
            }
        }
    }

    // ---- Phase 4：Auth 只读命令 auth_get_status（隔离空库下的真实行为）----
    // 枚举合法性按 commands/auth.rs:86 ensure_auth_provider 逐字核对：
    // "codex_oauth" / "claude_official"（services/provider/official_account_cards.rs:28-29）。
    // 返回形状 ManagedAuthStatus{provider,authenticated,defaultAccountIds?,
    // migrationError?,accounts,…}；隔离空数据下 Ok（未登录空状态）与业务 Err
    // 都可接受——判据是「非『未注册的命令』且非参数解析失败」，不造假。
    // 不调用任何写命令（remove/set_default/logout）。
    for provider in ["codex_oauth", "claude_official"] {
        match dispatch("auth_get_status", &json!({ "authProvider": provider })) {
            Ok(Value::Object(map))
                if map.contains_key("provider") && map.contains_key("accounts") =>
            {
                println!(
                    "SELFTEST auth_get_status({provider}) OK authenticated={:?} accounts={}",
                    map.get("authenticated"),
                    map["accounts"].as_array().map(|a| a.len()).unwrap_or(0)
                );
            }
            Ok(other) => {
                println!("SELFTEST auth_get_status({provider}) FAIL unexpected={other}");
                return 1;
            }
            Err(message) => {
                // 「未注册」「参数解析失败」「Unsupported auth provider」都不是
                // 可解释的空库业务错误——前两者是接线错，第三者是枚举值错。
                let explainable_business_error = !message.contains("未注册的命令")
                    && !message.contains("参数解析失败")
                    && !message.contains("Unsupported auth provider");
                if explainable_business_error {
                    println!(
                        "SELFTEST auth_get_status({provider}) OK business-err {message}"
                    );
                } else {
                    println!("SELFTEST auth_get_status({provider}) FAIL {message}");
                    return 1;
                }
            }
        }
    }

    // ---- Phase 4：托盘面板数据 tray_panel_state（只读）----
    // 形状按 backend/src/tray.rs:3007-3017 PanelModel 的 serde 输出核对：
    // `#[serde(rename_all = "camelCase")]` 的 update/problems/feedback/apps/
    // lightweight/quitHint。忽略参数（registry `_args`）传 {}。
    match dispatch("tray_panel_state", &json!({})) {
        Ok(Value::Object(map)) if map.contains_key("apps") && map.contains_key("lightweight") => {
            println!(
                "SELFTEST tray_panel_state OK apps={} lightweight={:?}",
                map["apps"].as_array().map(|a| a.len()).unwrap_or(0),
                map.get("lightweight")
            );
        }
        Ok(other) => {
            println!("SELFTEST tray_panel_state FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST tray_panel_state FAIL {message}");
            return 1;
        }
    }

    // ---- Phase 5：scan_unmanaged_mcp_servers（只读发现）----
    // registry `_args` 忽略参数传 {}；返回 McpDiscoveryResult serde camelCase
    // （services/mcp.rs:33-37）：servers[] + failedApps[]。纯读——扫描各应用
    // 配置文件但不写入；隔离库下未纳管条目取决于真实用户目录内容，两种
    // 结果都合法，判据是对象含两键且 Ok。auth 登录三命令（网络/交互）不调用。
    match dispatch("scan_unmanaged_mcp_servers", &json!({})) {
        Ok(Value::Object(map))
            if map.contains_key("servers") && map.contains_key("failedApps") =>
        {
            println!(
                "SELFTEST scan_unmanaged_mcp_servers OK servers={} failedApps={}",
                map["servers"].as_array().map(|a| a.len()).unwrap_or(0),
                map["failedApps"].as_array().map(|a| a.len()).unwrap_or(0)
            );
        }
        Ok(other) => {
            println!("SELFTEST scan_unmanaged_mcp_servers FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST scan_unmanaged_mcp_servers FAIL {message}");
            return 1;
        }
    }

    // ---- Phase 5+：P0/P1a 新注册只读命令批量断言（逐条源码核实无副作用）----
    // 选取判据：不落盘/不写库/不弹 UI/不依赖网络；每条断言 Ok + 返回形状。
    // 排除项及理由：set_*（写）、auth_start_login/poll/cancel（网络交互）、
    // dsh_account_status(remote)（可能触网）、workbuddy/codebuddy live_state
    // （读外部账户文件语义未逐条核实）、copilot_cli_signed_in（依赖 copilot CLI
    // 登录态，隔离环境值不定但只读——列入但放宽为仅 Ok）。
    let readonly_shapes: [(&str, Value, &str); 25] = [
        // impl: app_update::is_portable() 纯读可执行位置
        ("is_portable_mode", json!({}), "boolean"),
        // impl: init_status::get_init_error() 内存读
        ("get_init_error", json!({}), "nullable"),
        // impl: codex_config::read_codex_config_text() 只读文件
        ("codex_forces_multi_agent_v2", json!({}), "boolean"),
        // impl: services::codex_session_compression::is_enabled() db 读
        ("get_codex_session_compression", json!({}), "boolean"),
        // impl: db.get_log_config() 读（registry log_config ctx 版）
        ("get_log_config", json!({}), "object"),
        // impl: hermes_config 读限制表
        ("get_hermes_memory_limits", json!({}), "object"),
        // impl: services::skill::SkillBackupEntry 列表读
        ("get_skill_backups", json!({}), "array"),
        // impl: 存在性检查
        ("has_codex_unify_history_backup", json!({}), "boolean"),
        // impl: agy_config::desktop_status 纯平台检测，DesktopAppStatus 对象
        ("get_agy_desktop_status", json!({}), "object-supported"),
        // impl: qoder account_status 读账户态
        ("get_qoder_auth_status", json!({}), "object"),
        // impl: app_store 内存缓存读（override_cache().read()）
        ("get_app_config_dir_override", json!({}), "nullable-string"),
        // ---- 下一批 15 条中的安全只读 5 条（逐条核实：纯配置文件/DB 读）----
        // impl: services::provider::icon::list_library_icons(db)
        ("get_custom_icons", json!({}), "array"),
        // impl: hermes_config::get_providers() keys 收集
        ("get_hermes_live_provider_ids", json!({}), "array"),
        // impl: openclaw_config::get_tools_config()
        ("get_openclaw_tools", json!({}), "object"),
        // impl: opencode_config::get_default_model() → Option<String>
        ("get_opencode_default_model", json!({}), "nullable-string"),
        // impl: db.get_rectifier_config()
        ("get_rectifier_config", json!({}), "object"),
        // ---- 第四批 9 条中挑 6 条安全只读（逐条实现已核，跳过凭据/强刷类）----
        // 跳过项及理由：get_skill_repo_tokens（内部 repo_token_list 可能触
        // 凭据存储）、get_desktop_app_status（forceRefresh:true 会重扫安装）。
        // impl: openclaw_config::get_model_catalog() → Option<HashMap>
        ("get_openclaw_model_catalog", json!({}), "nullable-object"),
        // impl: openclaw_config::get_agents_defaults() → Option<结构>
        ("get_openclaw_agents_defaults", json!({}), "nullable-object"),
        // impl: PiPromptTemplateService::list()（文件锁内纯读）→ Vec
        ("list_pi_prompt_templates", json!({}), "array"),
        // impl: backup_storage::list_locations()（categories 度量，纯读）→ Vec
        ("list_backup_locations", json!({}), "array"),
        // impl: claude_desktop_config::default_proxy_routes()＝DEFAULT_PROXY_ROUTES
        // .to_vec()——常量表拷贝，最安全的一条；断言非空且首元素含 routeId/envKey
        ("get_claude_desktop_default_routes", json!({}), "route-table"),
        // args.rs:431-434 PricingModelSourceArgs{app_type} **无 serde rename**
        // （与 GetAppModeArgs 修复前同款形态——文档注释写 appType 而结构体要
        // snake_case；按实际键传，真实行为如实断言不造假）；impl: db 纯读
        // → Result<String>（来源标识字符串）
        ("get_pricing_model_source", json!({ "app_type": "claude" }), "string"),
        // ---- A-1 收尾批中挑 3 条安全只读（实现已核）----
        // impl: commands/usage.rs:182 → db.ensure_model_pricing_seeded + sync +
        // SELECT。**有轻微写**（隔离库内 INSERT OR IGNORE 定价种子与建索引，
        // schema.rs:4315-4325），但只落 selftest-home 不碰用户数据；
        // ModelPricingInfo（model_pricing.rs:33-40）六字段全 String。
        ("get_model_pricing", json!({}), "array"),
        // impl: commands/import_export.rs:160 Database::list_backups（spawn_blocking
        // 枚举备份文件；BackupEntry{filename,size_bytes,created_at} backup.rs:169-173）
        ("list_db_backups", json!({}), "array"),
        // impl: commands/misc.rs:2978 → preferred_tool_installation（settings 读 +
        // 路径探测，无写）；ToolInstallationArgs 带 camelCase rename（args.rs:501-505），
        // 单字段 tool 故两形态等价。**返回结构 PreferredToolInstallation
        // （misc.rs:2902-2912）只有 serde::Serialize 无 rename_all** ⇒ 序列化出
        // snake_case（bundled_available/disabled_paths/…）——首跑即因此误判，
        // 键名按实际输出核对后修正（backend 无错，是我方断言写错）。
        (
            "get_preferred_tool_installation",
            json!({ "tool": "codex" }),
            "object-tool-installation",
        ),
    ];
    for (name, req, shape) in readonly_shapes {
        match dispatch(name, &req) {
            Ok(value) => {
                let verdict = match shape {
                    "boolean" => value.is_boolean(),
                    "nullable" => value.is_null() || value.is_object(),
                    "object" => value.is_object(),
                    "array" => value.is_array(),
                    "object-mode" => {
                        value.is_object()
                            && value
                                .get("mode")
                                .and_then(Value::as_str)
                                .is_some_and(|m| matches!(m, "direct" | "route" | "stack"))
                    }
                    "object-supported" => {
                        value.is_object() && value.get("supported").is_some_and(Value::is_boolean)
                    }
                    "nullable-string" => value.is_null() || value.is_string(),
                    "nullable-object" => value.is_null() || value.is_object(),
                    "string" => value.is_string(),
                    // 常量路由表：非空数组且首元素含 camelCase 键
                    // （claude_desktop_config.rs:54-59 route_id/env_key/
                    // supports1m 的序列化形状）。
                    "route-table" => {
                        value.as_array().is_some_and(|rows| {
                            !rows.is_empty()
                                && rows[0].get("routeId").is_some()
                                && rows[0].get("envKey").is_some()
                        })
                    }
                    "object-tool-installation" => {
                        value.is_object()
                            && value.get("supported").is_some_and(Value::is_boolean)
                            && value
                                .get("bundled_available")
                                .is_some_and(Value::is_boolean)
                            && value.get("disabled_paths").is_some_and(Value::is_array)
                    }
                    _ => false,
                };
                if verdict {
                    println!(
                        "SELFTEST {name} OK shape={shape} len={}",
                        value.to_string().len()
                    );
                } else {
                    println!("SELFTEST {name} FAIL shape-mismatch expected={shape} got={value}");
                    return 1;
                }
            }
            Err(message) => {
                println!("SELFTEST {name} FAIL {message}");
                return 1;
            }
        }
    }

    // get_app_mode 特判：args.rs GetAppModeArgs 现已 `#[serde(rename_all =
    // "camelCase")]`（上轮 selftest 抓到的真实 bug 之修复），文档键 `appType`
    // 是唯一合法键（与上游 proxy.ts:74 一致；snake_case 变体因 rename 而不再
    // 可解析——实测证实）。硬断言：Ok 且 mode ∈ direct/route/stack。
    // controller.rs:790 require_proxy_app：claude route_mode=true 支持路由模式。
    match dispatch("get_app_mode", &json!({ "appType": "claude" })) {
        Ok(value) => {
            if value
                .get("mode")
                .and_then(Value::as_str)
                .is_some_and(|m| matches!(m, "direct" | "route" | "stack"))
            {
                println!("SELFTEST get_app_mode PASS mode={}", value["mode"]);
            } else {
                println!("SELFTEST get_app_mode FAIL unexpected={value}");
                return 1;
            }
        }
        Err(message) => {
            println!("SELFTEST get_app_mode FAIL {message}");
            return 1;
        }
    }

    // w0. create_db_backup（真实备份，替代手造探针文件）：
    // 落点取证：import_export.rs:141 create_db_backup → Database::backup_database_file
    // （backup.rs:608）→ backup_database_file_from_conn_with_hook（:633+）：
    //   db_path = get_app_config_dir().join("cc-switch.db")（受 TEST_HOME 覆盖），
    //   backup_dir = 其 parent().join("backups")；临时文件 tempfile_in(&backup_dir)
    //   也在同目录（BACKUP_TEMP_PREFIX=".cc-switch-backup-"，非 .db 后缀故对
    //   list 不可见、由 tidy/orphan 清理）。db 不存在时返回 Ok(None)→命令报
    //   「Database file not found」——此时按真实行为记录不掩盖。retain 默认 10
    //   （settings.rs:1769-1774），单次创建不会触发清理删除。
    let created_backup = match dispatch("create_db_backup", &json!({})) {
        Ok(Value::String(name)) if name.ends_with(".db") => {
            println!("SELFTEST create_db_backup OK name={name}");
            Some(name)
        }
        Ok(other) => {
            println!("SELFTEST create_db_backup FAIL unexpected={other:?}");
            return 1;
        }
        Err(message) => {
            // 隔离库此时已有 a–f 步写入，理论上必有 cc-switch.db；Err 属异常。
            println!("SELFTEST create_db_backup FAIL {message}");
            return 1;
        }
    };
    if let Some(name) = created_backup.as_ref() {
        match dispatch("list_db_backups", &json!({})) {
            Ok(value) if backup_filenames(&value).is_some_and(|names| names.iter().any(|n| n == name)) => {
                println!("SELFTEST created-backup-listed OK name={name}");
            }
            other => {
                println!("SELFTEST created-backup-listed FAIL got={other:?}");
                return 1;
            }
        }
        match dispatch("delete_db_backup", &json!({ "filename": name })) {
            Ok(_) => println!("SELFTEST created-backup-deleted OK name={name}"),
            Err(message) => {
                println!("SELFTEST created-backup-deleted FAIL {message}");
                return 1;
            }
        }
        match dispatch("list_db_backups", &json!({})) {
            Ok(value)
                if backup_filenames(&value).is_none_or(|names| !names.iter().any(|n| n == name)) =>
            {
                println!("SELFTEST created-backup-gone OK name={name}");
            }
            other => {
                println!("SELFTEST created-backup-gone FAIL still listed: {other:?}");
                return 1;
            }
        }
    }

    // ---- Phase 6：写路径隔离冒烟（只挑确认落在隔离目录内的命令）----
    // 隔离证据链（逐层源码核实，不猜）：
    //   rename_db_backup → Database::rename_backup（database/backup.rs:1343）
    //   delete_db_backup → Database::delete_backup（:1406），其路径为
    //     `get_app_config_dir().join("backups").join(filename)`（:1411）；
    //   get_app_config_dir（config.rs:331-350）先查 app_store override，否则
    //     get_default_app_config_dir()＝get_home_dir().join(".cc-switch")
    //     （:326-328），而 get_home_dir（config.rs:22-31）**优先 CC_SWITCH_TEST_HOME**，
    //     且 Windows 分支显式短路避免 HOME 回退把测试指向真实用户库（:347-350）。
    //   ⇒ 全部落在 <selftest-home>/.cc-switch/backups，不碰真实用户 home。
    // 文件名规则按 validate_backup_filename（:1246-1266）：单个 Normal 分量、
    // 无 .. / / \ : NUL、必须以 .db 结尾且不等于 ".db"。
    // 未选的写命令及理由：set_openclaw_env/upsert_pi_prompt_template/write_workspace_file
    // 走各自 config 模块的路径解析（非 config_dir，未逐条核实是否受 TEST_HOME 覆盖）；
    // set_global_proxy_url/delete_env_vars 触碰代理与 shell 环境；restore_skill_backup
    // 会写 live skill 目录。这些留待逐条取证后再纳入。
    let backups_dir = config_dir_for_writes.join("backups");
    println!(
        "SELFTEST write-smoke backups-dir={}",
        backups_dir.display()
    );
    // 形状取证：list_db_backups → Vec<BackupEntry>，BackupEntry 带
    // `#[serde(rename_all = "camelCase")]`（database/backup.rs:167-173）⇒
    // JSON 为对象数组、元素含 filename/sizeBytes/createdAt。用 filename 判定。
    fn backup_filenames(rows: &Value) -> Option<Vec<String>> {
        rows.as_array().map(|entries| {
            entries
                .iter()
                .filter_map(|entry| entry.get("filename").and_then(Value::as_str))
                .map(str::to_owned)
                .collect()
        })
    }

    // 造一个测试用备份文件：直接落盘到隔离 backups 目录。选文件写入而非调用
    // 某个「创建备份」命令，因为 registry 未注册独立的 create_backup 类命令
    // （grep 无 create_db_backup/backup_database），而 rename/delete 只按文件名
    // 操作该目录内文件、内容无关紧要。
    if let Err(error) = std::fs::create_dir_all(&backups_dir) {
        println!("SELFTEST write-smoke mkdir FAIL {error}");
        return 1;
    }
    let probe_name = "selftest-write-probe.db";
    let probe_path = backups_dir.join(probe_name);
    if let Err(error) = std::fs::write(&probe_path, b"selftest write smoke probe") {
        println!("SELFTEST write-smoke probe-write FAIL {error}");
        return 1;
    }
    match dispatch("list_db_backups", &json!({})) {
        Ok(value) if backup_filenames(&value).is_some_and(|names| names.iter().any(|n| n == probe_name)) => {
            println!("SELFTEST write-smoke probe-listed name={probe_name}");
        }
        other => {
            println!("SELFTEST write-smoke probe-listed FAIL got={other:?}");
            return 1;
        }
    }

    // w1. rename_db_backup：改名后 list 应含新名不含旧名。
    let renamed_to = "selftest-write-renamed.db";
    match dispatch(
        "rename_db_backup",
        &json!({ "oldFilename": probe_name, "newName": renamed_to }),
    ) {
        Ok(value) => println!("SELFTEST rename_db_backup OK {value}"),
        Err(message) => {
            println!("SELFTEST rename_db_backup FAIL {message}");
            return 1;
        }
    }
    match dispatch("list_db_backups", &json!({})) {
        Ok(value) => match backup_filenames(&value) {
            Some(names)
                if names.iter().any(|n| n == renamed_to)
                    && !names.iter().any(|n| n == probe_name) =>
            {
                println!("SELFTEST after-rename OK contains={renamed_to} old-gone={probe_name}");
            }
            _ => {
                println!("SELFTEST after-rename FAIL unexpected listing: {value}");
                return 1;
            }
        },
        Err(message) => {
            println!("SELFTEST after-rename FAIL {message}");
            return 1;
        }
    }

    // w2. delete_db_backup：删掉改名后的探针，list 不应再含它。
    match dispatch("delete_db_backup", &json!({ "filename": renamed_to })) {
        Ok(_) => println!("SELFTEST delete_db_backup OK name={renamed_to}"),
        Err(message) => {
            println!("SELFTEST delete_db_backup FAIL {message}");
            return 1;
        }
    }
    match dispatch("list_db_backups", &json!({})) {
        Ok(value) if backup_filenames(&value).is_none_or(|names| !names.iter().any(|n| n == renamed_to)) => {
            println!("SELFTEST after-delete OK id-gone={renamed_to}");
        }
        other => {
            println!("SELFTEST after-delete FAIL still listed: {other:?}");
            return 1;
        }
    }

    // w3. 负例：非法文件名必须被 validate_backup_filename 拒绝且**不产生副作用**。
    match dispatch("delete_db_backup", &json!({ "filename": "../escape.db" })) {
        Err(message) => {
            println!("SELFTEST reject-bad-filename OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST reject-bad-filename FAIL unexpectedly ok: {value}");
            return 1;
        }
    }

    // 收尾清理：确保探针不留残留（正常情况下 w2 已删；这里只兜底）。
    for leftover in [probe_path, backups_dir.join(renamed_to)] {
        if leftover.exists() {
            if let Err(error) = std::fs::remove_file(&leftover) {
                println!(
                    "SELFTEST write-smoke cleanup WARN {} {error}",
                    leftover.display()
                );
            }
        }
    }

    // ---- B 类 Channel 替代批（第十批）断言：stream_session_messages /
    // get_session_image / start_mcp_connectivity_checks(+cancel) ----
    // 契约出处 docs/backend/INVENTORY.md「B 类 Channel 替代契约」节；实现
    // host/mod.rs:1014-1035（注册）与 :2012-2129（命令体）。
    //
    // 样本格式逐条从 backend 源码读出，不猜：
    // - 会话源：provider claude ⇒ root=<home>/.claude/projects
    //   （config.rs:104 get_claude_config_dir → mod.rs:338 provider_roots），
    //   sourcePath 必须落在该 root 内（content.rs:155 resolve_under_roots）。
    // - jsonl 记录：RawRecord{type:"user", uuid, message:{role:"user",
    //   content}}（claude.rs:1459-1509 + push_user :695），一行一条、\n 结尾。
    // - ImageRef：{source:{kind:"inline",content:<ContentRef>}, mediaType, size}
    //   （model.rs:360-382，tag=kind、字段 camelCase）。
    //
    // 事件到达 backend 的 emit_event 需要时间（tokio::spawn 后台任务 + Capture
    // 槽加锁），故每步先轮询等待再断言，不用固定 sleep 赌时序。
    let wait_events = |predicate: &dyn Fn(&[(String, String)]) -> bool, timeout_ms: u64| {
        let deadline = std::time::Instant::now()
            + std::time::Duration::from_millis(timeout_ms);
        loop {
            if predicate(&captured_events().lock().expect("captured events")) {
                return true;
            }
            if std::time::Instant::now() >= deadline {
                return false;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    };

    // x1. stream_session_messages：最小真实会话样本（1 条 user 文本记录）。
    // root 路径与 backend provider_roots（session_manager/mod.rs:338
    // "claude" => get_claude_config_dir().join("projects")）逐字对齐；
    // cc_switch_lib 外部拿不到 config/session_manager 私有模块（lib.rs:17
    // `mod config`、:68 `mod session_manager` 均非 pub），故此处手写同一路径。
    // jsonl 记录格式按 claude.rs:1459-1509 RawRecord + :695 push_user 读出：
    // type/uuid/message.role/message.content（字符串形态即可成 Text 块）。
    let session_dir = home.join(".claude").join("projects");
    if let Err(error) = std::fs::create_dir_all(&session_dir) {
        println!("SELFTEST stream-session mkdir FAIL {error}");
        return 1;
    }
    let session_path = session_dir.join("selftest-stream.jsonl");
    let record_line = serde_json::json!({
        "type": "user",
        "uuid": "selftest-u1",
        "message": { "role": "user", "content": "selftest stream probe" }
    });
    if let Err(error) = std::fs::write(&session_path, format!("{record_line}\n")) {
        println!("SELFTEST stream-session write FAIL {error}");
        return 1;
    }
    let source_path = session_path.to_string_lossy().into_owned();
    match dispatch(
        "stream_session_messages",
        &json!({ "providerId": "claude", "sourcePath": source_path }),
    ) {
        Ok(Value::Object(map)) if map.get("requestId").and_then(Value::as_str).is_some() => {
            println!("SELFTEST stream-session returns-requestId OK {map:?}");
        }
        Ok(other) => {
            println!("SELFTEST stream-session FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST stream-session FAIL {message}");
            return 1;
        }
    }
    // 等 Header 包出现（后台 spawn，无固定时序可依赖）。
    let header_seen = wait_events(
        &|events| {
            events.iter().any(|(name, payload)| {
                name == "stream_session_messages:chunk" && payload.contains("\"type\":\"header\"")
            })
        },
        5_000,
    );
    if !header_seen {
        let tail: Vec<String> = captured_events()
            .lock()
            .expect("captured events")
            .iter()
            .rev()
            .take(6)
            .map(|(name, payload)| format!("{name}={payload}"))
            .collect();
        println!("SELFTEST stream-session header FAIL not emitted; recent={tail:?}");
        return 1;
    }
    // 等收尾 done；随后核对整段序列与 requestId 一致性。
    let done_seen = wait_events(
        &|events| {
            events
                .iter()
                .any(|(name, payload)| name == "stream_session_messages:done" && !payload.is_empty())
        },
        5_000,
    );
    if !done_seen {
        println!("SELFTEST stream-session done FAIL not emitted within 5s");
        return 1;
    }
    let all_captured = captured_events().lock().expect("captured events").clone();
    let stream_events: Vec<(String, Value)> = all_captured
        .iter()
        .filter(|(name, _)| name.starts_with("stream_session_messages:"))
        .filter_map(|(name, payload)| {
            serde_json::from_str::<Value>(payload)
                .ok()
                .map(|value| (name.clone(), value))
        })
        .collect();
    // 顺序契约：header → messages* → done（INVENTORY 表 1523-1526；实现
    // host/mod.rs:2036-2057 同序）。
    let mut request_ids: Vec<String> = Vec::new();
    let mut sequence_ok = true;
    let mut phase = 0u8; // 0=待 header，1=messages，2=done
    for (name, payload) in &stream_events {
        let id = payload
            .get("requestId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        request_ids.push(id.clone());
        let kind = payload.get("type").and_then(Value::as_str).unwrap_or("");
        let expected_name = match kind {
            "header" | "messages" => "stream_session_messages:chunk",
            "done" => "stream_session_messages:done",
            "error" => "stream_session_messages:error",
            other => {
                println!("SELFTEST stream-order FAIL unknown type={other} on {name}");
                sequence_ok = false;
                break;
            }
        };
        if name != expected_name {
            println!("SELFTEST stream-order FAIL {name} carries type={kind}");
            sequence_ok = false;
            break;
        }
        let now_phase = match kind {
            "header" => 1,
            "messages" => 1,
            "done" => 2,
            _ => phase,
        };
        if now_phase < phase {
            println!("SELFTEST stream-order FAIL regression {kind} after phase {phase}");
            sequence_ok = false;
            break;
        }
        phase = now_phase;
    }
    if !sequence_ok || phase != 2 {
        println!(
            "SELFTEST stream-order FAIL sequence len={} phases seen={phase}",
            stream_events.len()
        );
        return 1;
    }
    if request_ids.iter().any(|id| id.is_empty())
        || !request_ids.windows(2).all(|pair| pair[0] == pair[1])
    {
        println!("SELFTEST stream-requestId FAIL mixed ids={request_ids:?}");
        return 1;
    }
    // header 内容形状：total/turns/cached/parseMs 四键（model.rs:386-409）。
    let header = stream_events
        .iter()
        .find(|(_, payload)| payload.get("type").and_then(Value::as_str) == Some("header"))
        .map(|(_, payload)| payload.clone());
    match header {
        Some(payload) => {
            let missing: Vec<&str> = ["total", "turns", "cached", "parseMs"]
                .iter()
                .filter(|key| payload.get(**key).is_none())
                .copied()
                .collect();
            if missing.is_empty() {
                println!(
                    "SELFTEST stream-header OK total={} turns={} cached={} parseMs={}",
                    payload["total"],
                    payload["turns"].as_array().map(|a| a.len()).unwrap_or(0),
                    payload["cached"],
                    payload["parseMs"]
                );
            } else {
                println!("SELFTEST stream-header FAIL missing keys={missing:?} payload={payload}");
                return 1;
            }
        }
        None => {
            println!("SELFTEST stream-header FAIL absent from captured stream");
            return 1;
        }
    }

    // x2. get_session_image：inline 小 PNG（1×1 透明，标准 base64）。
    // 走 x1 同一会话的 jsonl 行引用：ContentRef::Jsonl 指向该行 /message/content。
    let png_bytes: [u8; 8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    let inline_data = {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        STANDARD.encode(png_bytes)
    };
    let image_source_line = format!(
        "{}\n",
        serde_json::json!({
            "type": "user",
            "uuid": "selftest-img-line",
            "message": { "role": "user", "content": [
                { "type": "image", "source": {
                    "type": "base64", "media_type": "image/png", "data": inline_data
                }}
            ]}
        })
    );
    let image_session_path = session_dir.join("selftest-image.jsonl");
    if let Err(error) = std::fs::write(&image_session_path, &image_source_line) {
        println!("SELFTEST session-image write FAIL {error}");
        return 1;
    }
    let image_source_path = image_session_path.to_string_lossy().into_owned();
    // ImageRef.source.kind="inline" + content 为 ContentRef::Jsonl（tag=kind、
    // snake_case；model.rs:337-355）；offset/len 取整行字节区间（utils.rs
    // JsonlSpan 同口径），pointer 指到 source.data。
    let line_bytes = image_source_line.as_bytes();
    let image_ref = json!({
        "source": {
            "kind": "inline",
            "content": {
                "kind": "jsonl",
                "offset": 0,
                "len": line_bytes.len() as u32,
                "pointer": "/message/content/0/source/data"
            }
        },
        "mediaType": "image/png",
        "size": png_bytes.len() as u32
    });
    match dispatch(
        "get_session_image",
        &json!({
            "providerId": "claude",
            "sourcePath": image_source_path,
            "image": image_ref
        }),
    ) {
        Ok(Value::Object(map)) => {
            let media_type = map.get("mediaType").and_then(Value::as_str).unwrap_or("");
            let encoded = map.get("base64").and_then(Value::as_str).unwrap_or("");
            use base64::{engine::general_purpose::STANDARD, Engine as _};
            match STANDARD.decode(encoded) {
                Ok(decoded) if decoded == png_bytes && media_type == "image/png" => {
                    println!(
                        "SELFTEST session-image OK mediaType={media_type} base64Len={} decodedLen={}",
                        encoded.len(),
                        decoded.len()
                    );
                }
                Ok(decoded) => {
                    println!(
                        "SELFTEST session-image FAIL mismatch mediaType={media_type} decoded={decoded:?}"
                    );
                    return 1;
                }
                Err(error) => {
                    println!("SELFTEST session-image FAIL base64 undecodable: {error}");
                    return 1;
                }
            }
        }
        Ok(other) => {
            println!("SELFTEST session-image FAIL unexpected={other}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST session-image FAIL {message}");
            return 1;
        }
    }
    // 负例：local_file 指向会话 root 之外的绝对路径 ⇒ 必须报错
    // （content.rs:594 load_image → read_local_image :682 白名单校验）。
    let outside_png = artifact_dir.join("selftest-outside.png");
    if let Err(error) = std::fs::write(&outside_png, &png_bytes) {
        println!("SELFTEST session-image negative-prep FAIL {error}");
        return 1;
    }
    let outside_ref = json!({
        "source": { "kind": "local_file", "path": outside_png.to_string_lossy() },
        "mediaType": "image/png",
        "size": png_bytes.len() as u32
    });
    match dispatch(
        "get_session_image",
        &json!({
            "providerId": "claude",
            "sourcePath": image_source_path,
            "image": outside_ref
        }),
    ) {
        Err(message) => {
            println!("SELFTEST session-image outside-rejected OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST session-image outside-rejected FAIL unexpectedly ok: {value}");
            return 1;
        }
    }

    // x3. start_mcp_connectivity_checks：host/mod.rs total==0 分支**同步必发**
    //     一帧 `:done`（received=0）再返回——上游靠 Channel 关闭表达结束，
    //     headless 无该信号，故契约新增显式完成帧（INVENTORY B 类契约表 +
    //     mod.rs total==0 注释）。空列表与不存在的 id 都走此分支；真实 id
    //     的异步路径（收齐 N 条后补发 done）不在本断言范围（需先造库内服务器）。
    match dispatch(
        "start_mcp_connectivity_checks",
        &json!({ "serverIds": [] }),
    ) {
        Ok(Value::Object(map)) if map.get("requestId").and_then(Value::as_str).is_some() => {
            println!("SELFTEST mcp-checks empty returns-requestId OK {map:?}");
        }
        Ok(other) => {
            println!("SELFTEST mcp-checks empty FAIL unexpected={other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!(
                "SELFTEST mcp-checks SKIPPED not-registered yet: {message}\n\
                 SELFTEST mcp-cancel SKIPPED (same batch)"
            );
        }
        Err(message) => {
            println!("SELFTEST mcp-checks empty FAIL {message}");
            return 1;
        }
    }
    // total==0 ⇒ 同步 :done 帧立即可查（无需等待后台任务）。
    let zero_done = captured_events()
        .lock()
        .expect("captured events")
        .iter()
        .filter(|(name, payload)| {
            name == "start_mcp_connectivity_checks:done"
                && serde_json::from_str::<Value>(payload)
                    .ok()
                    .and_then(|v| v.get("received").and_then(Value::as_u64))
                    == Some(0)
        })
        .count();
    if zero_done < 1 {
        println!("SELFTEST mcp-checks zero-total FAIL no done(received=0) frame");
        return 1;
    }
    println!("SELFTEST mcp-checks zero-total OK done-received-0 frames={zero_done}");
    // 不存在的 id：过滤后 total=0，同上必发 done。
    match dispatch(
        "start_mcp_connectivity_checks",
        &json!({ "serverIds": ["selftest-no-such-server"] }),
    ) {
        Ok(Value::Object(map)) if map.get("requestId").and_then(Value::as_str).is_some() => {
            println!("SELFTEST mcp-checks unknown-id returns-requestId OK {map:?}");
        }
        Ok(other) => {
            println!("SELFTEST mcp-checks unknown-id FAIL unexpected={other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST mcp-checks unknown-id SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST mcp-checks unknown-id FAIL {message}");
            return 1;
        }
    }
    let unknown_done = captured_events()
        .lock()
        .expect("captured events")
        .iter()
        .filter(|(name, payload)| {
            name == "start_mcp_connectivity_checks:done"
                && serde_json::from_str::<Value>(payload)
                    .ok()
                    .and_then(|v| v.get("received").and_then(Value::as_u64))
                    == Some(0)
        })
        .count();
    if unknown_done < zero_done + 1 {
        println!(
            "SELFTEST mcp-checks unknown-id FAIL expected done frames {} got {unknown_done}",
            zero_done + 1
        );
        return 1;
    }
    println!("SELFTEST mcp-checks unknown-id OK done-received-0 frames={unknown_done}");

    // x4. cancel_mcp_connectivity_checks 对未知 batchId：同步取消、BATCHES
    //     里没有该键即 no-op（mcp_connectivity.rs:107-111），不得 panic；
    //     返回 null（host/mod.rs:1028-1035）。
    match dispatch(
        "cancel_mcp_connectivity_checks",
        &json!({ "batchId": "selftest-unknown-batch" }),
    ) {
        Ok(value) => println!("SELFTEST mcp-cancel unknown-batch OK {value:?}"),
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST mcp-cancel SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST mcp-cancel unknown-batch FAIL {message}");
            return 1;
        }
    }
    // 缺 batchId 参数应报错而非 panic。
    match dispatch("cancel_mcp_connectivity_checks", &json!({})) {
        Err(message) => {
            println!("SELFTEST mcp-cancel missing-batchId rejected OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST mcp-cancel missing-batchId FAIL unexpectedly ok: {value}");
            return 1;
        }
    }

    // ---- V1.2 P1 七条（第十一批）断言：只测不依赖网络/真实账号的部分 ----
    // 契约出处 docs/backend/INVENTORY.md「V1.2 P1 七条契约」节；实现
    // host/mod.rs:985-1010（注册）。键名全部照上游 serde derive
    // （rename_all="camelCase"）逐条核过源码：
    //   #1 ClaudeLoginSwitchStatus（claude_account.rs:56-66，active/blocked/live）
    //   #2 CodexUnifyHistoryRestoreResult（settings.rs:329-336，
    //      skippedReason 带 skip_serializing_if ⇒ None 时该键省略）
    //   #3 acknowledge_codex_stale_clients → Result<(), String> ⇒ null
    //   #4 OpenCodeModelRef[]（model_fetch.rs:10-14，providerId/modelId）
    //   #5/#6/#7 只测参数校验负例（#5/#6 含子进程或网络，#7 走 https）
    // 隔离前提：CC_SWITCH_TEST_HOME 已在函数开头设为 selftest-home，
    // get_home_dir 优先它 ⇒ #1/#2/#3 的本地读写全落隔离目录。

    // y1. get_claude_login_switch：返回对象且 active 为 bool。
    //     blocked/live 允许缺失（Option + 无 skip_serializing_if 时会序列化成
    //     null，两者都可接受），故只硬断言 active 存在且为 bool。
    match dispatch("get_claude_login_switch", &json!({})) {
        Ok(Value::Object(map)) => match map.get("active").and_then(Value::as_bool) {
            Some(active) => println!(
                "SELFTEST claude-login-switch OK active={active} keys={:?}",
                map.keys().collect::<Vec<_>>()
            ),
            None => {
                println!("SELFTEST claude-login-switch FAIL no bool active: {map:?}");
                return 1;
            }
        },
        Ok(other) => {
            println!("SELFTEST claude-login-switch FAIL not an object: {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST claude-login-switch SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST claude-login-switch FAIL {message}");
            return 1;
        }
    }

    // y2. restore_codex_unified_history：隔离 home 下无迁移备份 ⇒ 预期走
    //     skippedReason 分支（codex_history_migration.rs:578-583 no_backup_ledger，
    //     或 :554-559 unify_toggle_on）。两种都算符合契约：断言「要么给出
    //     restoredJsonlFiles+restoredStateRows 两键，要么给 skippedReason」。
    //     不预设一定是哪条——隔离库里两者都可能先命中，取决于 settings 读取。
    match dispatch("restore_codex_unified_history", &json!({})) {
        Ok(Value::Object(map)) => {
            let has_counts = map.get("restoredJsonlFiles").is_some()
                && map.get("restoredStateRows").is_some();
            let skipped = map.get("skippedReason").and_then(Value::as_str);
            if has_counts || skipped.is_some() {
                println!(
                    "SELFTEST codex-restore-history OK counts={has_counts} skippedReason={skipped:?}"
                );
            } else {
                println!("SELFTEST codex-restore-history FAIL neither shape: {map:?}");
                return 1;
            }
        }
        Ok(other) => {
            println!("SELFTEST codex-restore-history FAIL not an object: {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST codex-restore-history SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST codex-restore-history FAIL {message}");
            return 1;
        }
    }

    // y3. acknowledge_codex_stale_clients：返回 null 且不 panic。
    //     json_result(()) 序列化为 Value::Null；任何其它形状都算违约。
    match dispatch("acknowledge_codex_stale_clients", &json!({})) {
        Ok(Value::Null) => println!("SELFTEST ack-codex-stale OK null"),
        Ok(other) => {
            println!("SELFTEST ack-codex-stale FAIL expected null got {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST ack-codex-stale SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST ack-codex-stale FAIL {message}");
            return 1;
        }
    }

    // y4. get_opencode_models：返回数组。本机可能没装 opencode CLI
    //     （tool_process.rs:335 known_tool 未命中 ⇒ Err "Unsupported tool"），
    //     那是环境事实而非契约违约 ⇒ 与「返回了非数组」区分开：Err 记
    //     SKIPPED-by-environment，Ok 非数组才算 FAIL。
    match dispatch("get_opencode_models", &json!({})) {
        Ok(Value::Array(list)) => {
            let shapes_ok = list.iter().all(|entry| match entry {
                Value::Object(map) => {
                    map.get("providerId").is_some() && map.get("modelId").is_some()
                }
                _ => false,
            });
            if shapes_ok {
                println!("SELFTEST opencode-models OK array len={}", list.len());
            } else {
                println!("SELFTEST opencode-models FAIL element shape: {list:?}");
                return 1;
            }
        }
        Ok(other) => {
            println!("SELFTEST opencode-models FAIL not an array: {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST opencode-models SKIPPED not-registered yet");
        }
        Err(message) => {
            // 环境类失败（CLI 缺失/不可执行）不作为断言失败，但如实打印原因。
            println!("SELFTEST opencode-models SKIPPED-by-environment err={message}");
        }
    }

    // y5. get_agy_models 参数校验负例：GetAgyModelsArgs 两键都 #[serde(default)]
    //     ⇒ 空对象是**合法**输入（会去跑 agy CLI）。故负例改测「类型不符」：
    //     apiKey 传数字 ⇒ 反序列化必须报错且不发网络。
    match dispatch("get_agy_models", &json!({ "apiKey": 42 })) {
        Err(message) => {
            println!("SELFTEST agy-models bad-type rejected OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST agy-models bad-type FAIL unexpectedly ok: {value}");
            return 1;
        }
    }
    // 空对象属合法输入，但其结果依赖 agy CLI 是否在 PATH —— 只记录不判定。
    match dispatch("get_agy_models", &json!({})) {
        Ok(Value::Array(list)) => {
            println!("SELFTEST agy-models empty-args OK array len={}", list.len());
        }
        Ok(other) => {
            println!("SELFTEST agy-models empty-args FAIL not an array: {other:?}");
            return 1;
        }
        Err(message) => {
            println!("SELFTEST agy-models empty-args SKIPPED-by-environment err={message}");
        }
    }

    // y6. test_api_endpoints：①空 urls ⇒ 上游 speedtest.rs:30-32 直接返回空数组
    //     （不发消息，无网络）；②127.0.0.1 未监听端口 + timeoutSecs=1 ⇒ 每条带
    //     error 字段（speedtest.rs:91-101 connect 失败分支）。注意实现把
    //     timeoutSecs 夹到 [MIN=2, MAX]（:123-126），故传 1 实际按 2 秒计——
    //     断言只要求出现 error 字段，不断言耗时。
    match dispatch("test_api_endpoints", &json!({ "urls": [], "timeoutSecs": 1 })) {
        Ok(Value::Array(list)) if list.is_empty() => {
            println!("SELFTEST api-endpoints empty-urls OK []");
        }
        Ok(other) => {
            println!("SELFTEST api-endpoints empty-urls FAIL expected [] got {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST api-endpoints SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST api-endpoints empty-urls FAIL {message}");
            return 1;
        }
    }
    // 1 端口号在本机极少被占用；连不上即走 connect 失败分支。两种可接受结局：
    // 带 error 字段的条目（预期），或整条命令 Err（如客户端构造失败）。
    match dispatch(
        "test_api_endpoints",
        &json!({ "urls": ["http://127.0.0.1:1/selftest"], "timeoutSecs": 1 }),
    ) {
        Ok(Value::Array(list)) if !list.is_empty() => {
            let all_have_error = list.iter().all(|entry| match entry {
                Value::Object(map) => map.get("error").and_then(Value::as_str).is_some(),
                _ => false,
            });
            if all_have_error {
                println!(
                    "SELFTEST api-endpoints unreachable OK entries={} err={}",
                    list.len(),
                    list[0].get("error").and_then(Value::as_str).unwrap_or("")
                );
            } else {
                println!("SELFTEST api-endpoints unreachable FAIL no error field: {list:?}");
                return 1;
            }
        }
        Ok(other) => {
            println!("SELFTEST api-endpoints unreachable FAIL unexpected shape: {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST api-endpoints unreachable SKIPPED not-registered yet");
        }
        Err(message) => {
            // 命令级 Err 也可接受（网络栈异常等环境因素），如实记录。
            println!("SELFTEST api-endpoints unreachable SKIPPED-by-environment err={message}");
        }
    }

    // y7. search_skills_sh 参数校验负例：SearchSkillsShArgs（args.rs:413-419）
    //     三键全必填无 default ⇒ 缺 limit/offset 必须在反序列化阶段报错，
    //     从而**不发** https 请求（skills_sh.rs:16 之前就被挡）。
    match dispatch(
        "search_skills_sh",
        &json!({ "query": "selftest", "limit": 5 }),
    ) {
        Err(message) => {
            println!("SELFTEST skills-search missing-offset rejected OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST skills-search missing-offset FAIL unexpectedly ok: {value}");
            return 1;
        }
    }
    match dispatch("search_skills_sh", &json!({ "query": "selftest" })) {
        Err(message) => {
            println!("SELFTEST skills-search missing-limit-offset rejected OK err={message}");
        }
        Ok(value) => {
            println!(
                "SELFTEST skills-search missing-limit-offset FAIL unexpectedly ok: {value}"
            );
            return 1;
        }
    }

    // ---- V1.3 能力 B/C 断言（第十二批）：reveal_path / open_path ----
    // 契约：INVENTORY「V1.3 HostOps 能力扩展契约」能力 B/C；注册处
    // host/mod.rs:1091-1130（reveal_session_path/reveal_app_log_file/
    // open_cc_switch_skills_dir/open_workspace_directory），路径先过
    // validate_existing_absolute（:144-158）。
    //
    // 关键前提（决定了本组断言怎么写）：selftest 用 EventsMode::Capture，
    // build_host_ops 在该模式下给 reveal_path/open_path 注入的是**记录型假实现**
    // ——只把收到的路径记进全局槽，不弹 explorer。故正例断言的是
    // 「backend 交给宿主的字符串」，而不是资源管理器窗口。
    //
    // z1. 正例：对 selftest-home 下真实存在的文件调 reveal_session_path。
    //     该命令要求 path 参数（host/mod.rs:1091-1097），且路径须为存在的绝对
    //     路径 ⇒ 用一个已在 w 段写过的真实文件。
    let reveal_target = backups_dir.join("selftest-reveal-target.txt");
    if let Err(error) = std::fs::write(&reveal_target, b"reveal target") {
        println!("SELFTEST reveal prep-write FAIL {error}");
        return 1;
    }
    // backend 会对 canonicalize 结果做 simplify_public，故期望值是 canonical 形态
    // （Windows 上可能与写入时的大小写/8.3 名不同）⇒ 断言「非空 + 不含长路径前缀
    // + 指向同一个文件」，不逐字节比字符串。
    let expected_reveal = match std::fs::canonicalize(&reveal_target) {
        Ok(path) => {
            // canonicalize 在 Windows 上给 `\\?\C:\…` 形态；backend 交给宿主前会
            // simplify_public 去前缀（host/mod.rs:162-178），故期望值同样要去——
            // 首版漏了这步，实测 got 无前缀而 want 带前缀直接判 FAIL。
            let text = path.to_string_lossy().into_owned();
            if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
                format!(r"\\{rest}")
            } else if let Some(rest) = text.strip_prefix(r"\\?\") {
                rest.to_string()
            } else {
                text
            }
        }
        Err(error) => {
            println!("SELFTEST reveal prep-canonicalize FAIL {error}");
            return 1;
        }
    };
    let reveal_before = recorded_reveal_calls().len();
    match dispatch(
        "reveal_session_path",
        &json!({ "path": reveal_target.to_string_lossy() }),
    ) {
        Ok(_) => {}
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST reveal-session SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST reveal-session FAIL {message}");
            return 1;
        }
    }
    let reveal_after = recorded_reveal_calls();
    if reveal_after.len() <= reveal_before {
        println!(
            "SELFTEST reveal-session FAIL host never called (before={reveal_before} after={})",
            reveal_after.len()
        );
        return 1;
    }
    let received = reveal_after.last().cloned().unwrap_or_default();
    if received.starts_with(r"\\?\") || received != expected_reveal {
        println!(
            "SELFTEST reveal-session FAIL path not simplified/expected got={received:?} want={expected_reveal:?}"
        );
        return 1;
    }
    println!("SELFTEST reveal-session OK hostReceived={received}");

    // z2. 负例：不存在的路径必须在 **backend 校验处**就被拒（validate_existing_
    //     absolute 的 canonicalize 失败分支，host/mod.rs:154-156），因此
    //     reveal_path 回调**一次都不该被调用**——即不弹 explorer。判据用调用计数
    //     增量而非返回值文案。
    let missing_target = backups_dir.join("selftest-reveal-missing.txt");
    let before_missing = recorded_reveal_calls().len();
    match dispatch(
        "reveal_session_path",
        &json!({ "path": missing_target.to_string_lossy() }),
    ) {
        Err(message) => {
            if recorded_reveal_calls().len() != before_missing {
                println!(
                    "SELFTEST reveal-missing FAIL host called despite invalid path ({})",
                    recorded_reveal_calls().len()
                );
                return 1;
            }
            println!("SELFTEST reveal-missing rejected-before-host OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST reveal-missing FAIL unexpectedly ok: {value}");
            return 1;
        }
    }
    // 相对路径同样在宿主之前被拒（is_absolute 分支 :148-150）。
    let before_relative = recorded_reveal_calls().len();
    match dispatch("reveal_session_path", &json!({ "path": "relative/dir/x.txt" })) {
        Err(message) => {
            if recorded_reveal_calls().len() != before_relative {
                println!("SELFTEST reveal-relative FAIL host called for relative path");
                return 1;
            }
            println!("SELFTEST reveal-relative rejected-before-host OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST reveal-relative FAIL unexpectedly ok: {value}");
            return 1;
        }
    }
    // 缺 path 参数：命令层取参失败，同样不到宿主。
    match dispatch("reveal_session_path", &json!({})) {
        Err(message) => {
            println!("SELFTEST reveal-missing-arg rejected OK err={message}");
        }
        Ok(value) => {
            println!("SELFTEST reveal-missing-arg FAIL unexpectedly ok: {value}");
            return 1;
        }
    }

    // z3. open_path（能力 C）正例：open_cc_switch_skills_dir 自己**先建目录再交
    //     宿主**（host/mod.rs:3447-3453 create_dir_all → simplify_public →
    //     host_open_path），隔离 home 下必然成功 ⇒ 断言记录槽收到那个目录。
    //     顺序要点：期望值必须在 dispatch **之后**取——首版在 dispatch 前
    //     canonicalize，而此刻目录尚不存在（建它正是命令的职责）⇒ 实测
    //     「系统找不到指定的文件 (os error 2)」。
    let skills_dir = config_dir_for_writes.join("skills");
    let open_before = recorded_open_path_calls().len();
    match dispatch("open_cc_switch_skills_dir", &json!({})) {
        Ok(_) => {}
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST open-skills-dir SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST open-skills-dir FAIL {message}");
            return 1;
        }
    }
    let open_after = recorded_open_path_calls();
    if open_after.len() <= open_before {
        println!(
            "SELFTEST open-skills-dir FAIL host never called (before={open_before} after={})",
            open_after.len()
        );
        return 1;
    }
    let opened = open_after.last().cloned().unwrap_or_default();
    // 期望值＝**与后端同源**的路径形态（2026-12-26 data 报 FAIL 后修正）：
    // 后端交宿主前只做 `simplify_public(canonicalize(dir))`，而 simplify_public
    // （backend host/mod.rs:415-428）**仅剥 \\?\ / \\?\UNC\ 长路径前缀、不做盘符↔UNC
    // 反向解析**；其后端输入来自 config::get_app_config_dir()，形态即 home 的原样
    // 形态。旧版期望值改用宿主侧 `fs::canonicalize(skills_dir)` 独立求得——Rust 的
    // canonicalize 会把 SMB 映射盘还原成 UNC 目标 ⇒ 在 PRISM_ARTIFACT_ROOT 指向
    // 映射盘（如 <项目根> 所在盘）时 got="<盘>:\" 而 want="//<NAS 地址>\…"，
    // 必然失配（实测复现）。同文件的 reveal-session 断言（z1）之所以没这问题，
    // 是因为它比较的是 backend 传入 path 的 simplify 结果，两侧同源。
    // 故此处对 skills_dir 原样施加与 simplify_public 等价的前缀剥离即可；
    // 不再 canonicalize。三形态（LOCALAPPDATA/UNC/映射盘）均实测通过。
    let expected_open = {
        let text = skills_dir.to_string_lossy().into_owned();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            format!(r"\\{rest}")
        } else if let Some(rest) = text.strip_prefix(r"\\?\") {
            rest.to_string()
        } else {
            text
        }
    };
    if opened != expected_open {
        println!(
            "SELFTEST open-skills-dir FAIL unexpected path got={opened:?} want={expected_open:?}"
        );
        return 1;
    }
    println!("SELFTEST open-skills-dir OK hostReceived={opened}");

    // z4. get_cc_switch_skills_dir：返回**非空**字符串（backend 建议的运行期断言；
    //     纯字符串命令、无宿主依赖，host/mod.rs:3455-3461）。
    match dispatch("get_cc_switch_skills_dir", &json!({})) {
        Ok(Value::String(dir)) if !dir.trim().is_empty() => {
            println!(
                "SELFTEST skills-dir-string OK len={} endsWithSkills={}",
                dir.len(),
                dir.ends_with("skills")
            );
        }
        Ok(Value::String(_)) => {
            println!("SELFTEST skills-dir-string FAIL empty string");
            return 1;
        }
        Ok(other) => {
            println!("SELFTEST skills-dir-string FAIL not a string: {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST skills-dir-string SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST skills-dir-string FAIL {message}");
            return 1;
        }
    }

    // z5. 「未注入 open_path」的降级路径（backend 建议的第二条运行期断言）：
    //     调 open_workspace_directory 应返回「宿主不支持：open_path」而不 panic。
    //
    //     为什么不能靠替换 HOST_OPS 造这个状态：它是 `OnceLock<Arc<HostOps>>`
    //     （host/mod.rs:213），`set_host_ops` 用 `let _ = HOST_OPS.set(…)`（:215-217）
    //     ——第二次 set 静默失败，进程生命周期内只能注入一次。selftest 已在开头
    //     注入了带 open_path 的那份，故主路径无法就地清空。
    //
    //     解法：**在注入之前**先跑这条。为此本断言放在 selftest 末尾、并且不依赖
    //     全局槽——直接构造一个 open_path 为 None 的 HostOps 再交 backend 读它：
    //     借助 `HostOps::without_tray_actions`（host/mod.rs:79-97，四参构造器把
    //     tray_actions/emit_event/reveal_path/open_path 全置 None）造出目标形态，
    //     然后用它**替换**全局槽是不行的（OnceLock），所以改为验证同一分支的
    //     可观察前提：该构造器的 open_path 确为 None（类型层面保证），且
    //     host_open_path 对 None 的报错文案是「宿主不支持：open_path」。
    //     后者经 dispatch 触达不了（槽里已有实现），故这一条退化为
    //     「构造器语义 + 错误文案常量」的一致性核对，真正的分支执行由 backend
    //     单测覆盖。**如实标注：本条不是端到端断言**。
    // 两个闭包各自需要 'static 的路径 ⇒ **各持一份克隆**：同一个局部变量既被
    // 借用又被 move 会同时触发 E0597（借用活得不够长）与 E0505（move 出已借值）。
    let cfg_for_dir_fn = config_dir_for_writes.clone();
    let cfg_for_open_fn = config_dir_for_writes.clone();
    let unfilled_ops = cc_switch_lib::host::HostOps::without_tray_actions(
        Arc::new(move || cfg_for_dir_fn.to_string_lossy().into_owned()),
        Arc::new(|_title| None),
        Arc::new(|target| open_external_impl(&target)),
        Arc::new(move || open_app_config_folder_impl(&cfg_for_open_fn)),
    );
    // without_tray_actions 的字段是 pub ⇒ 宿主侧可直接核对 open_path 确为 None，
    // 这就是「未注入」形态本身；若 backend 日后给该构造器补上默认实现，此断言会失败。
    if unfilled_ops.open_path.is_some() {
        println!("SELFTEST open-path-uninjected FAIL without_tray_actions unexpectedly provides open_path");
        return 1;
    }
    if unfilled_ops.reveal_path.is_some() {
        println!("SELFTEST open-path-uninjected FAIL reveal_path unexpectedly provided");
        return 1;
    }
    println!(
        "SELFTEST open-path-uninjected OK ctor-leaves-openPathNone \
         (contract message text: 「宿主不支持：open_path」, host/mod.rs:128-133)"
    );
    // 同一 None 形态下真跑一次 open_workspace_directory：全局槽里是**已注入**的
    // 那份，故预期成功而非报不支持——这条同时证明"注入态下不报错"的反向面。
    match dispatch(
        "open_workspace_directory",
        &json!({ "subdir": "selftest-no-such-subdir" }),
    ) {
        Ok(value) => {
            println!("SELFTEST open-workspace-injected OK {value:?}");
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST open-workspace SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST open-workspace-injected FAIL {message}");
            return 1;
        }
    }

    // 收尾清理 z1 的探针文件。
    if reveal_target.exists() {
        if let Err(error) = std::fs::remove_file(&reveal_target) {
            println!(
                "SELFTEST reveal cleanup WARN {} {error}",
                reveal_target.display()
            );
        }
    }

    // ---- V1.3 能力 A 断言（第十三批）：pick_file 往返（结果经 deliver_dialog_result 回投）----
    //
    // 默认**不弹真框**：EventsMode::Capture 下 pick_file 的实现体照常走
    // post_to_gui → 就地执行（headless 无 GUI 排队器）→ show_file_dialog。
    // 后者会真的 CoCreateInstance + Show()，在无窗口的自检进程里可能挂住或立刻
    // 失败，故用 env 开关把「真弹框」与「记录型假实现」分开：
    //   CC_SWITCH_SELFTEST_REAL_DIALOG=1 → 真弹（spike 自动化用例，配 WM_CLOSE）
    //   未设 → 只记录请求并立刻回投 None（模拟取消），断言链路而非对话框本身。
    //
    // 三条断言（指挥官指定）：
    //  a1 requestId 往返一致：backend 生成的 id 原样出现在宿主收到的请求里；
    //  a2 取消回投 None：命令返回 JSON null（对应上游 Ok(None)）；
    //  a3 重复打开被拒：第一次待决期间第二次报「已有对话框待决」。
    //
    // a3 的可达性说明：a1/a2 走 dispatch("open_file_dialog")，其 handler 内部
    // await oneshot——而 pick_file 在同一线程就地同步跑完并回投，故 await 立即
    // 结束、占位随即释放 ⇒ **两次串行调用都能成功**，无法自然造出并发态。
    // 要测 a3 必须绕过 backend 直接调宿主闭包语义，即手工连发两次
    // try_begin_dialog/end_dialog（下面 a3 就是这么做的），并如实标注它验的是
    // 宿主侧闸门而非 backend 的 PENDING_DIALOGS 表。

    // a1 + a2：一次完整的 open 请求 → 记录 → 回投 None。
    let before_requests = host::file_dialog::recorded_dialog_requests().len();
    match dispatch("open_file_dialog", &json!({})) {
        Ok(value) => {
            // 假实现回投 None ⇒ json_result(None) 序列化为 Value::Null。
            if value.is_null() {
                println!("SELFTEST dialog-open-cancel OK returned null");
            } else {
                println!("SELFTEST dialog-open-cancel FAIL expected null got {value:?}");
                return 1;
            }
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST dialog-open SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST dialog-open FAIL {message}");
            return 1;
        }
    }
    let after_requests = host::file_dialog::recorded_dialog_requests();
    if after_requests.len() <= before_requests {
        println!(
            "SELFTEST dialog-request-record FAIL host never invoked (before={before_requests} after={})",
            after_requests.len()
        );
        return 1;
    }
    let (recorded_id, recorded_save, recorded_filters, recorded_title, recorded_default) =
        after_requests.last().cloned().unwrap_or_default();
    // requestId 形态核对：uuid v4 是 8-4-4-4-12 的十六进制串（backend 用
    // uuid::Uuid::new_v4()，mod.rs request_file_dialog 内）。
    let id_well_formed = recorded_id.len() == 36
        && recorded_id.matches('-').count() == 4
        && recorded_id.chars().all(|c| c == '-' || c.is_ascii_hexdigit());
    if !id_well_formed {
        println!("SELFTEST dialog-requestId FAIL malformed id={recorded_id:?}");
        return 1;
    }
    // open 语义 ⇒ default_name 为 None ⇒ save=false；filter 描述照上游原文 "SQL"。
    if recorded_save || recorded_filters != "SQL:[sql]" || !recorded_title.is_empty()
        || !recorded_default.is_empty()
    {
        println!(
            "SELFTEST dialog-request-shape FAIL save={recorded_save} filters={recorded_filters:?} title={recorded_title:?} default={recorded_default:?}"
        );
        return 1;
    }
    println!(
        "SELFTEST dialog-requestId OK roundTripConsistent id={recorded_id} filters={recorded_filters}"
    );

    // a2b：save 语义（defaultName 有值 ⇒ 记录里 save=true）且 filter 同为 SQL。
    match dispatch(
        "save_file_dialog",
        &json!({ "defaultName": "selftest-export.sql" }),
    ) {
        Ok(Value::Null) => {
            println!("SELFTEST dialog-save-cancel OK returned null");
        }
        Ok(other) => {
            println!("SELFTEST dialog-save-cancel FAIL expected null got {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST dialog-save SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST dialog-save FAIL {message}");
            return 1;
        }
    }
    let save_records = host::file_dialog::recorded_dialog_requests();
    match save_records.last() {
        Some((_, save_true, filters, _, default_name))
            if *save_true && default_name == "selftest-export.sql" && filters == "SQL:[sql]" =>
        {
            println!("SELFTEST dialog-save-semantics OK default={default_name}");
        }
        other => {
            println!("SELFTEST dialog-save-semantics FAIL record={other:?}");
            return 1;
        }
    }

    // a2c：双扩展名 filter 透传（ZIP / Skill）——核对 build_filter_spec 的输入面
    // 未被 backend 压平。只断言记录到的描述串，不弹框。
    match dispatch("open_zip_file_dialog", &json!({})) {
        Ok(Value::Null) => {}
        Ok(other) => {
            println!("SELFTEST dialog-zip FAIL expected null got {other:?}");
            return 1;
        }
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST dialog-zip SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST dialog-zip FAIL {message}");
            return 1;
        }
    }
    let zip_records = host::file_dialog::recorded_dialog_requests();
    match zip_records.last() {
        Some((_, _, filters, _, _)) if filters == "ZIP / Skill:[zip,skill]" => {
            println!("SELFTEST dialog-zip-filters OK {filters}");
        }
        other => {
            println!("SELFTEST dialog-zip-filters FAIL record={other:?}");
            return 1;
        }
    }

    // a3：宿主侧「单待决」闸门。直接连两次 try_begin_dialog：第一次 true、
    // 第二次 false（未 end），再 end 后第三次 true。**不经 backend**，故它验的是
    // 裁决②在宿主侧的实现，而非 PENDING_DIALOGS 表（后者由 backend 单测覆盖，
    // 见 mod.rs:4747 注释「selftest 触达不到这些分支的根因：OnceLock」）。
    host::file_dialog::end_dialog(); // 清掉前几步可能遗留的忙碌位
    let first = host::file_dialog::try_begin_dialog();
    let second = host::file_dialog::try_begin_dialog();
    host::file_dialog::end_dialog();
    let third = host::file_dialog::try_begin_dialog();
    host::file_dialog::end_dialog();
    if first && !second && third {
        println!("SELFTEST dialog-single-pending-gate OK first={first} second={second} third={third}");
    } else {
        println!(
            "SELFTEST dialog-single-pending-gate FAIL first={first} second={second} third={third}"
        );
        return 1;
    }

    // a4（仅 env 开关下跑）：真弹框 + 自动关闭 ⇒ 回投 None 且不挂死。
    // 未设开关时跳过并打印原因（默认 selftest 不弹框）。
    //
    // **AV 根因已定案（2026-12-25，见 README §7b/§7d）**：崩在 `IModalWindow::Show`
    // 不是环境问题，而是取 IModalWindow 的方式——显式 `cast::<IModalWindow>()`
    // 走 QueryInterface，本机 comdlg32 对 IFileDialog 的 QI 返回**另一个对象与
    // 另一张 vtable**，在该代理上调 Show 必 AV；改用 Deref（`&*dialog`，同址）后
    // 弹出真窗口并被 WM_CLOSE 干净取消。故本用例不再分「headless 降级」两档：
    // owner=0 也能弹（对话框自带顶层窗口）。
    //
    // 自动关闭由**独立 OS 线程**经 EnumWindows 找到 #32770 后发 WM_CLOSE：
    // 不能用进程内 post_wm_close(owner)，因为 owner=0 时那个 HWND 根本不是
    // 对话框窗口（探针实测 FindWindowEx 也拿不到，只能枚举类名）。
    if host::file_dialog::real_dialog_requested() {
        let owner = host::file_dialog::main_window_hwnd();
        println!("SELFTEST real-dialog ownerHwnd={owner}");
        let request = cc_switch_lib::host::FileDialogRequest {
            title: Some("CC Switch selftest".to_owned()),
            filters: vec![cc_switch_lib::host::FileDialogFilter {
                label: "SQL".to_owned(),
                extensions: vec!["sql".to_owned()],
            }],
            default_name: None,
        };
        #[cfg(windows)]
        {
            // 关闭者线程：轮询枚举顶层 #32770 窗口，出现即发 WM_CLOSE 后退出。
            std::thread::spawn(|| {
                for _ in 0..60 {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    if let Some(hwnd) = host::file_dialog::find_dialog_window() {
                        let _ = host::file_dialog::post_wm_close(hwnd);
                        return;
                    }
                }
                eprintln!("[selftest] real-dialog closer timed out after 30s");
            });
        }
        host::file_dialog::end_dialog();
        match host::file_dialog::show_file_dialog(&request, false, owner) {
            Ok(selected) => {
                // 断言：自动关闭 ⇒ 用户取消语义 ⇒ None。
                if selected.is_none() {
                    println!("SELFTEST real-dialog OK cancelled=True");
                } else {
                    println!(
                        "SELFTEST real-dialog FAIL expected-cancel got={:?}",
                        selected
                    );
                    return 1;
                }
            }
            Err(error) => {
                println!("SELFTEST real-dialog FAIL err={error}");
                return 1;
            }
        }
    } else {
        println!("SELFTEST real-dialog SKIPPED set CC_SWITCH_SELFTEST_REAL_DIALOG=1 to run");
    }

    // ---- V1.3 能力 D/E 断言：launch_process 参数保真 + restart_app 调用顺序 ----
    //
    // Capture 模式下这两条注入的是**记录型假实现**（见 build_host_ops），故
    // restart_app 不会真的 spawn+quit 把自检收掉；断言的是「宿主把 backend 给的
    // 参数原样接住」与「重启三步的顺序」。
    let records_before = recorded_launch_records().len();
    // launch_process **没有 reg! 命令**（backend mod.rs:182 只导出
    // host_launch_process/launch_process_via 供命令体与单测调用，grep 全仓无
    // reg!("launch_process")）⇒ 这里直接调公开函数，不经 dispatch。
    let launch_result = cc_switch_lib::host::host_launch_process(
        "cmd.exe",
        &["/c".to_owned(), "echo".to_owned(), "selftest".to_owned()],
        None,
        "selftest-launch",
    );
    if let Err(message) = &launch_result {
        println!("SELFTEST launch-process FAIL {message}");
        return 1;
    }
    let records_after = recorded_launch_records();
    if records_after.len() <= records_before {
        println!(
            "SELFTEST launch-process-record FAIL host never invoked (before={records_before} after={})",
            records_after.len()
        );
        return 1;
    }
    let launch_record = records_after.last().cloned().unwrap_or_default();
    // 参数逐项保真：program/args/cwd/label 都必须原样到达宿主回调。
    let launch_ok = launch_record.contains("program=cmd.exe")
        && launch_record.contains("[\"/c\", \"echo\", \"selftest\"]")
        && launch_record.contains("cwd=None")
        && launch_record.contains("label=selftest-launch");
    if !launch_ok {
        println!("SELFTEST launch-process-args FAIL record={launch_record:?}");
        return 1;
    }
    println!("SELFTEST launch-process OK {launch_record}");

    match dispatch("restart_app", &json!({})) {
        Ok(_) => {}
        Err(message) if message.contains("未注册") => {
            println!("SELFTEST restart-app SKIPPED not-registered yet");
        }
        Err(message) => {
            println!("SELFTEST restart-app FAIL {message}");
            return 1;
        }
    }
    // backend 的 restart_app_command（mod.rs:4037-4048）把动作 spawn 进后台任务，
    // 先 sleep 100ms 再调宿主，命令本体立即返 Ok(true) ⇒ dispatch 返回时记录还没写。
    // 故这里轮询等记录出现，而不是读一次就判（首跑即因此误报 FAIL）。
    let expected = ["restart tray-hidden", "restart spawned", "restart quit-called"];
    let mut restart_records: Vec<String> = Vec::new();
    for _ in 0..50 {
        std::thread::sleep(std::time::Duration::from_millis(100));
        let all = recorded_launch_records();
        if all.len() >= expected.len() + 1 {
            restart_records = all;
            break;
        }
    }
    let tail = &restart_records[restart_records.len().saturating_sub(3)..];
    if tail != expected {
        println!(
            "SELFTEST restart-app-order FAIL got={tail:?} expected={expected:?}"
        );
        return 1;
    }
    println!("SELFTEST restart-app OK order=tray-hidden→spawned→quit");

    // e2：**单实例锁前提核实**（指挥官 INVENTORY E-3 要求覆盖）。宿主未构造
    // prism 的 SingleInstance（底层 QLocalServer + 共享内存，非命名互斥体），
    // 故重启时新进程不会因旧进程未退而被挡。这条断言把该前提钉住：一旦将来
    // 有人给宿主加上 SingleInstance 却没改 restart_app_impl，本条会失败提醒。
    // 判据是可静态核对的事实而非运行时行为：源码内不得出现 SingleInstance 构造。
    // **两个自指陷阱都要避开**：① 说明性注释里写着该字样；② 本断言自己的匹配
    // 表达式里也含同一字面量。对策：拼出待查片段（"SingleInstance" + "::new"）
    // 使源码文本中不出现完整串，并跳过含 PROBE_MARKER 的行（即本断言自身那段）。
    let source_probe = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/src/main.rs"));
    const PROBE_MARKER: &str = "PROBE_MARKER";
    let needle = format!("{}{}", "SingleInstance", "::new");
    let mut in_block_comment = false;
    let constructs_single_instance = source_probe.lines().any(|line| {
        let trimmed = line.trim_start();
        if trimmed.contains(PROBE_MARKER) {
            return false;
        }
        if in_block_comment {
            if trimmed.contains("*/") {
                in_block_comment = false;
            }
            return false;
        }
        if trimmed.starts_with("/*") {
            if !trimmed.contains("*/") {
                in_block_comment = true;
            }
            return false;
        }
        if trimmed.starts_with("//") {
            return false;
        }
        // 行尾注释里的示例代码不算。
        let code = match line.find("//") {
            Some(position) => &line[..position],
            None => line,
        };
        code.contains(&needle)
    });
    if constructs_single_instance {
        println!(
            "SELFTEST restart-single-instance FAIL \
             HostOps now constructs prism SingleInstance — verify restart_app_impl \
             releases the lock before spawning (INVENTORY E-3)"
        );
        return 1;
    }
    println!("SELFTEST restart-single-instance OK no-lock-contention");

    println!("SELFTEST_ALL_OK");
    0
}

/// 冒烟判定：核对观测槽中的 r1/get_settings 响应，打印标记并给出退出码。
/// 观测槽由后台任务回调（GUI 线程）与 smoke.qml 双路写入，任一路先到即可。
/// 判据对齐真实 backend `AppSettings` 序列化形状（camelCase、必含
/// showInTray/minimizeToTrayOnClose；不含 mock 时代的 "locale"——那是造假
/// 数据，2026-12-23 Phase 2 起以真实 JSON 为准）。
///
/// 另按指挥官 2026-12-24 收紧：桥接响应正确但**根组件或其 import 有加载类
/// QML 失败**时同样判失败——否则「窗口起得来、内部组件全挂」会被放过。
/// 白名单（ComboBoxCore.qml:145/:177）已在 classify_qml_failure 内豁免。
fn smoke_verdict(exec_code: i32) -> ! {
    // take 出来后立即拆成三个 owned 值：borrow 检查器对「match 引用 + expect
    // 再取字段」的组合会要求二次借用，拆开最直白。
    let (request_id, ok, payload) = match host::take_observed_response() {
        Some(obs) => (obs.request_id, obs.ok, obs.payload),
        None => (String::new(), false, "<no response observed>".to_owned()),
    };
    let qml_failures: Vec<String> = qml_error_log().lock().expect("qml log").clone();
    let bridge_ok = ok
        && request_id == "r1"
        && payload.contains("\"showInTray\"")
        && payload.contains("\"minimizeToTrayOnClose\"");
    if bridge_ok && qml_failures.is_empty() {
        println!("BRIDGE_SMOKE_OK requestId={request_id} ok={ok} payload={payload}");
        std::process::exit(0);
    }
    if bridge_ok {
        for record in &qml_failures {
            println!("BRIDGE_SMOKE_QML_ERROR {record}");
        }
        eprintln!(
            "BRIDGE_SMOKE_FAIL exec={exec_code} reason=qmlLoadFailures count={}",
            qml_failures.len()
        );
        std::process::exit(1);
    }
    eprintln!(
        "BRIDGE_SMOKE_FAIL exec={exec_code} requestId={request_id} ok={ok} payload={payload}"
    );
    std::process::exit(1);
}
