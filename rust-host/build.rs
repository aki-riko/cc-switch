// coding: utf-8
//! build.rs：登记本 crate 的 cxx-qt bridge 与 C++ 工厂。
//!
//! prismqml 依赖自身的 build.rs 已编译 C++ `prism` 静态库，并经
//! `[package] links = "prism_host"` + `Interface::export()` 把初始化器、Qt
//! 模块清单与头文件前缀导出；cxx-qt-build 的 Dependency::find_all 自动发现
//! DEP_*_CXX_QT_MANIFEST_PATH 并把依赖初始化器编进本 crate 归档
//! （+whole-archive）。wasm demo crate（rust/prism-host/wasm/build.rs）是
//! 「下游只登记自己的文件」的同款范本——其 Cargo.toml 无 links 键也能工作，
//! 故本 crate 同样不设 links。
//!
//! 注意：prismqml 是 path 依赖（非发布包），依赖初始化器按导出目录绝对
//! 路径记录，产物只能在构建机本机运行。

use std::env;
use std::path::PathBuf;

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=src/lib.rs");
    println!("cargo:rerun-if-changed=src/bridge.rs");
    println!("cargo:rerun-if-changed=src/backend_factory.cpp");
    println!("cargo:rerun-if-changed=src/host_window.cpp");
    println!("cargo:rerun-if-changed={}", manifest_dir.join("../qml/App.qml").display());

    // Common Controls v6 激活清单：backend（wry/winapi 路径）引用
    // comctl32!TaskDialogIndirect，System32 的 v5 comctl32 没有该导出，
    // 缺清单时进程以 STATUS_ENTRYPOINT_NOT_FOUND(0xC0000139) 速死。
    // 上游 Tauri 由 tauri-build 嵌入同一份 backend/common-controls.manifest；
    // rust-host 不走 tauri-build，这里用 embed-resource 直接嵌
    // rust-host/common-controls.manifest（内容与上游逐字节相同）。
    // API 依 embed-resource 3.0.12 src/lib.rs：compile(rc_path, NONE) 编译的是
    // Windows **资源脚本**（RC.EXE）；直接喂 .manifest 会把 XML 行当 include
    // 解析（实测 RC2135 file not found: encoding）。因此生成一个最小 .rc，
    // 以 RT_MANIFEST(24) + DISCARDABLE 引用同名 manifest。
    // manifest_required：NotAttempted（缺 RC.EXE）也视为失败——本清单是运行
    // 必需的（缺它进程以 0xC0000139 速死）。
    #[cfg(target_os = "windows")]
    {
        let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
        // RC.EXE 对含非 ASCII 字节的路径解析不稳（实测「桌面」的 UTF-8 字节被
        // 当转义吞掉 → RC2135）。把 manifest 逐字节复制进纯 ASCII 的 OUT_DIR，
        // .rc 只引用相对文件名。
        let src_manifest = manifest_dir.join("common-controls.manifest");
        let dst_manifest = out_dir.join("common-controls.manifest");
        std::fs::copy(&src_manifest, &dst_manifest).expect("copy common-controls.manifest");
        let rc_path = out_dir.join("cc_switch_host.rc");
        // 数值 24 = RT_MANIFEST：rc.exe 不把未定义的 RT_MANIFEST 符号当资源类型名
        // （实测被存成 ASCII 字符串类型，loader 不认）。另含 #include 与否都规避。
        std::fs::write(&rc_path, "1 24 \"common-controls.manifest\"\n")
            .expect("write cc_switch_host.rc");
        println!("cargo:rerun-if-changed={}", src_manifest.display());
        embed_resource::compile(&rc_path, embed_resource::NONE)
            .manifest_required()
            .expect("embed common-controls.manifest failed");
    }

    let builder = unsafe {
        cxx_qt_build::CxxQtBuilder::new()
            .file("src/bridge.rs")
            .cc_builder(|cc| {
                cc.include("src");
                // UTF-8 中文注释在 MSVC 下需要 /utf-8（prism-host build.rs 同款）。
                cc.flag_if_supported("/utf-8");
                cc.file("src/backend_factory.cpp");
                // V1.3 A 批 spike：主窗 HWND getter（Qt Core/Gui 头与链接已由
                // prism-host 导出的模块清单提供，见其 build.rs PRISM_QT_MODULES）。
                cc.file("src/host_window.cpp");
            })
    };
    builder.build();
}