// coding: utf-8
//! cc-switch-prismqml Rust 宿主库入口：bridge 模块独立成文件（cxx-qt-build 要求
//! bridge 文件不是 crate 根，否则 cxx_qt::bridge 宏展开报错）。
mod bridge;
pub use bridge::*;
pub mod tray;
/// V1.3 能力 A：原生文件对话框（IFileOpenDialog/IFileSaveDialog + owner HWND）。
pub mod file_dialog;
