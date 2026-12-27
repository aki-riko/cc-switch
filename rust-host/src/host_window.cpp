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

// DeferredDelete 冲刷（--leak-ab-ctrl C 组用，声明见 host_window.h）。
// 等价实现即 prism 自检门控那条入口的函数体本体
// （prism-host/src/shim_rootqml.cpp:122-124），一字不改地搬过来：非自检构建下
// 那个符号不存在，而 QML destroy()/deleteLater 的兑现只能靠它。
void host_flush_deferred_delete() {
    QCoreApplication::sendPostedEvents(nullptr, QEvent::DeferredDelete);
}
