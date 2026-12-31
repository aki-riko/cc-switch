// coding: utf-8
#pragma once

#include <cstddef>
#include "rust/cxx.h"

/// 投递挂起的 DeferredDelete 事件（等价 prism 自检门控的
/// prism_selfcheck_flush_deferred_delete）：
/// `QCoreApplication::sendPostedEvents(nullptr, QEvent::DeferredDelete)`。
/// 为什么必须自己带一份而不是开 selfcheck feature：QML `destroy()` 走
/// deleteLater，而宿主 pump 是连续 processEvents，文档写明该形态的本地循环
/// **不处理** DeferredDelete（见 main.rs --leak-ab-ctrl 注释里的判据链），
/// 所以「销毁到底发生没有」在默认构建里根本观测不到——非自检构建下
/// prism-selfcheck 那条入口连符号都不存在。
void host_flush_deferred_delete();

// V1.3 A 批 spike：取主窗的原生 HWND，供 Rust 侧 IFileDialog::SetOwner 使用。
//
// 为什么需要这层 shim：主窗口是 QQuickWindow，而 `QWindow::winId()` 在 Qt 6.11
// 不是 Q_PROPERTY（QtGui/qwindow.h:134 只有裸方法），故 QML 侧读不到；prism 虽然
// 把 NativeWindow 注册成 context property，但其 slots 只有 attach/
// finalizeAttach/requestMaximize/requestRestore/detach（NativeWindow.h:28-35），
// 没有 winId getter。Rust 侧同样拿不到裸指针：QmlObject 只暴露句柄表 id
// （rootqml.rs:67 `pub fn id(&self) -> usize`），真正的 `raw_qobject_for_probe`
// 被 `ios-probe` feature 门控（rootqml.rs:96-98）。
//
// 因此 HWND 只能在 C++ 侧取。本函数返回进程内「最像主窗」的顶层窗口 HWND，
// 取不到返回 0（调用方按无 owner 降级，对话框仍可用，只是不居中/不置灰）。
//
// 注意：不复用 prism::NativeWindow::winIdFromObject 而自带等价逻辑，理由有两条
// （均为实测）：①本 crate 的 cc 只 `cc.include("src")`（build.rs:60-66），
// prism 头文件目录不在编译搜索路径上；②该函数的入参是 QObject*，而宿主侧手里
// 只有 QmlObject 句柄 id、拿不到 QObject*。其实现语义（qobject_cast<QWindow*>
// 成功取 winId()、否则退回读属性）在此逐条复刻，见 host_window.cpp。
unsigned long long host_main_window_hwnd();
// ---- --snap 模式（指挥官 2026-12-25 派单第 2 件）----
// 替代被用户叫停的模拟点击截图：按页导航后把窗口渲染结果存 PNG。
//
// 为什么必须自己写而不用 prism 现成的：prism 的 `prism_window_grab_save`
// （prism_host_shim.cpp）内部经 `windowRootOf(app)` 取窗口，而那个函数遍历的是
// `prism::App::windows()`——**app-owned root（App::load_root 加载的根）不进那个
// 列表**（QQuickWindow 由 Fluent.Windows 实例在子树里创建，不经 Window 构造路径），
// 于是 grab_save 对本项目恒返 false。同理 QuickWindowControl 虽能定位窗口
// （window_control 的注释明写「walking QObject children」），但它只导出
// show/activate/raise/hide/close/maximize/minimize/is_visible/set_minimum_size/
// set_maximum_size/window_title（rootqml.rs:557-637），**没有 grab、没有 resize、
// 没有当前尺寸读**。故三项都在本文件补齐。
//
// 窗口选取口径沿用本文件既有做法：枚举 QGuiApplication 的顶层可见窗口，跳过
// 明确属于托盘面板的小窗（面板宽 400，见 TRAY_PANEL_SHOWN 实测 size=400x520），
// 取剩下的最大者为主窗。

/// 把主窗当前渲染结果存为 path 处的图片（格式随扩展名，通常 .png）。
/// 成功返回 true；找不到窗口或 save 失败返回 false。**不对 save 结果下断言**：
/// QImage::save 对空图片会报失败，prism 侧同样的取舍（见其 grab_save 注释）。
bool host_window_grab_save(rust::Str path);

/// 把主窗设为指定客户区尺寸（像素）。窗口尚未创建时返回 false。
bool host_window_resize(int width, int height);

/// 读主窗当前尺寸。窗口不存在或尺寸不可用时返回 0（调用方以 0 为哨兵）。
int host_window_width();
int host_window_height();

// ---- 主窗口几何持久化（2026-12-31）----
// prism 0.11.1 无 save/restore geometry API（rust-host/README「未决问题」），
// 宿主用 QWindow::setGeometry/geometry 自补一对。尺寸非正一律视为不可用；
// 坐标允许负值（副屏在主屏左侧时 Qt 报负坐标）。

/// 把主窗设为指定几何。窗口不存在或宽高非法返回 false。
bool host_window_restore_geometry(int x, int y, int width, int height);

/// 读主窗当前几何四分量（x/y/width/height）。与 host_window_width/height 的
/// 口径差别：**不要求窗口可见**——保存发生在 Qt 事件循环退出后，本项目
/// 关窗=hide 到托盘，主窗此刻通常已不可见，按可见性过滤会恒取不到。
/// 取不到可用窗口返回 0。
int host_window_geometry_x();
int host_window_geometry_y();
int host_window_geometry_width();
int host_window_geometry_height();
