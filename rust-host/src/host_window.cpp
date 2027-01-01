// coding: utf-8
// V1.3 A 批 spike：主窗 HWND getter（唯一一块新 C++ 代码面）。
//
// 设计依据（全部实测过，非推测）：
// - QQuickWindow 的窗口对象可以从 QCoreApplication::allWindows() 里挑：prism 的
//   App 建窗后不保留 Window<'a> 句柄给宿主（rust-host/src/tray.rs 只用 window_control
//   取 QuickWindowControl），所以宿主侧唯一可靠的"当前顶层窗口"来源是枚举。
// - 判据「顶层 + 可见」而非「第一个」：多窗口场景下（主窗 + 托盘面板小窗）后者
//   会拿到面板。可见性过滤顺带排除尚未 create 的隐藏窗口。
// - winIdFromObject 的语义照抄 prism/ NativeWindow.cpp:208-215：先 qobject_cast
//   到 QWindow 取 winId()，否则退回读 "winId" 属性。这里遍历枚举结果时对每项做
//   同样处理（qobject_cast 成功即取，失败退属性），保证与 prism 内部口径一致。
#include "host_window.h"


#include <QCoreApplication>
#include <QEvent>
#include <QGuiApplication>
#include <QList>
#include <QObject>
#include <QRect>
#include <QScreen>
#include <QVariant>
#include <QWindow>
#include <QImage>
#include <QString>
#include <QQuickWindow>

unsigned long long host_main_window_hwnd() {
    // allWindows/topLevelWindows 是 **QGuiApplication** 的静态成员
    // （QtGui/qguiapplication.h:66-67），不是 QCoreApplication 的——首版误用后者，
    // 实测报 C2039「allWindows 不是 QCoreApplication 的成员」。
    if (!QGuiApplication::instance()) {
        return 0;
    }
    const QWindowList windows = QGuiApplication::allWindows();
    for (QWindow *window : windows) {
        if (!window || !window->isVisible()) {
            continue;
        }
        // 照 NativeWindow::winIdFromObject 的两段式取值（qobject_cast 优先）。
        unsigned long long handle = static_cast<unsigned long long>(window->winId());
        if (handle == 0) {
            const QVariant property_value = window->property("winId");
            if (property_value.isValid()) {
                handle = property_value.toULongLong();
            }
        }
        if (handle != 0) {
            return handle;
        }
    }
    return 0;
}
// ==================== --snap 模式的抓图与尺寸接口 ====================
// 设计要点写在 host_window.h 的同名注释块里，这里只补实现细节。

namespace {

// 选出「主窗」：顶层可见窗口中面积最大者。
// 为什么用面积而不是「第一个」或「可见即取」：本项目同时存在主窗与托盘面板小窗
// （面板实测 400x520，见 tray-smoke 的 TRAY_PANEL_SHOWN 行），单看可见性会拿到
// 面板；取面积最大者能把主窗稳定挑出来。全部候选面积为 0 时退回第一个可见窗口。
QWindow *primaryWindow() {
    if (!QGuiApplication::instance()) {
        return nullptr;
    }
    QWindow *firstVisible = nullptr;
    QWindow *largest = nullptr;
    qint64 largestArea = 0;
    const QWindowList windows = QGuiApplication::allWindows();
    for (QWindow *window : windows) {
        if (!window || !window->isVisible()) {
            continue;
        }
        if (firstVisible == nullptr) {
            firstVisible = window;
        }
        const qint64 area = static_cast<qint64>(window->width()) * window->height();
        if (area > largestArea) {
            largestArea = area;
            largest = window;
        }
    }
    return largest ? largest : firstVisible;
}

} // namespace

bool host_window_grab_save(rust::Str path) {
    QWindow *window = primaryWindow();
    if (!window) {
        return false;
    }
    // grabWindow() 是 **QQuickWindow** 的成员（QtQuick/qquickwindow.h:104），
    // 不在基类 QWindow 上 ⇒ 先转型（首版直接对 QWindow 调它，MSVC 报 C2039
    // 「不是 QWindow 的成员」）。基类也没有等价的位图接口——QWindow 上没有
    // toImage()（QtGui/qwindow.h 全表无此名），能光栅化的只有场景图那一路 ⇒
    // 取不到 QQuickWindow 就如实返回 false，不用别的东西假装成功。
    auto *quickWindow = qobject_cast<QQuickWindow *>(window);
    if (!quickWindow) {
        return false;
    }
    const QImage image = quickWindow->grabWindow();
    if (image.isNull()) {
        return false;
    }
    return image.save(QString::fromUtf8(path.data(), static_cast<qsizetype>(path.size())));
}

bool host_window_resize(int width, int height) {
    if (width <= 0 || height <= 0) {
        return false;
    }
    QWindow *window = primaryWindow();
    if (!window) {
        return false;
    }
    // setGeometry 走窗口系统请求新尺寸；Qt 可能因最小尺寸约束或窗口管理器策略
    // 而不完全照办 ⇒ 调用方应在设完之后回读尺寸核对，不能假定一定生效。
    window->setGeometry(window->geometry().x(), window->geometry().y(), width, height);
    window->requestActivate();
    return true;
}

int host_window_width() {
    QWindow *window = primaryWindow();
    return window ? window->width() : 0;
}

int host_window_height() {
    QWindow *window = primaryWindow();
    return window ? window->height() : 0;
}

namespace {

/// 几何持久化专用选窗（2026-12-31）：与 primaryWindow() 同为「面积最大者」
/// 口径，但**不要求可见**。两头都要它：
///   · 恢复侧在 control.activate() 之前调用，窗口尚未 show，按可见性过滤会
///     恒取不到；
///   · 保存侧在 Qt 事件循环退出后调用，本项目关窗=hide 到托盘，主窗此刻
///     通常已不可见。
/// 安全性：两个时点进程内都不存在托盘面板小窗（托盘在 activate 之后才建，
/// 面板只在被请求时加载），不会误选。
QWindow *primaryWindowIgnoringVisibility() {
    if (!QGuiApplication::instance()) {
        return nullptr;
    }
    QWindow *first = nullptr;
    QWindow *largest = nullptr;
    qint64 largestArea = 0;
    const QWindowList windows = QGuiApplication::allWindows();
    for (QWindow *window : windows) {
        if (!window) {
            continue;
        }
        if (first == nullptr) {
            first = window;
        }
        const qint64 area = static_cast<qint64>(window->width()) * window->height();
        if (area > largestArea) {
            largestArea = area;
            largest = window;
        }
    }
    return largest ? largest : first;
}

} // namespace

bool host_window_restore_geometry(int x, int y, int width, int height) {
    if (width <= 0 || height <= 0) {
        return false;
    }
    QWindow *window = primaryWindowIgnoringVisibility();
    if (!window) {
        return false;
    }
    // 屏幕校验（拔屏兜底）：上次窗位所在显示器可能已断开。目标矩形与所有
    // 可见屏的交集面积为零 ⇒ 夹回主屏左上角按原尺寸放；有交集则原样恢复
    // （正常多屏行为不变）。屏幕列表在 restore 时已就绪（QGuiApplication
    // 已建，与 host_window_resize 同时机）。
    const QList<QScreen *> screens = QGuiApplication::screens();
    bool hasIntersection = false;
    for (QScreen *screen : screens) {
        if (!screen) {
            continue;
        }
        const QRect avail = screen->geometry();
        if (QRect(x, y, width, height).intersects(avail)) {
            hasIntersection = true;
            break;
        }
    }
    if (!hasIntersection && !screens.isEmpty()) {
        const QRect primary = screens.first()->geometry();
        x = primary.left();
        y = primary.top();
    }
    // 与 host_window_resize 同款：setGeometry 是向窗口系统「请求」，WM/最小
    // 尺寸约束可能不完全照办，调用方不据返回值保证落位。
    window->setGeometry(x, y, width, height);
    return true;
}

int host_window_geometry_x() {
    QWindow *window = primaryWindowIgnoringVisibility();
    return window ? window->geometry().x() : 0;
}

int host_window_geometry_y() {
    QWindow *window = primaryWindowIgnoringVisibility();
    return window ? window->geometry().y() : 0;
}

int host_window_geometry_width() {
    QWindow *window = primaryWindowIgnoringVisibility();
    return window ? window->geometry().width() : 0;
}

int host_window_geometry_height() {
    QWindow *window = primaryWindowIgnoringVisibility();
    return window ? window->geometry().height() : 0;
}

// DeferredDelete 冲刷（--leak-ab-ctrl C 组用，声明见 host_window.h）。
// 等价实现即 prism 自检门控那条入口的函数体本体
// （prism-host/src/shim_rootqml.cpp:122-124），一字不改地搬过来：非自检构建下
// 那个符号不存在，而 QML destroy()/deleteLater 的兑现只能靠它。
void host_flush_deferred_delete() {
    QCoreApplication::sendPostedEvents(nullptr, QEvent::DeferredDelete);
}
