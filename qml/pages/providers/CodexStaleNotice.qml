import QtQuick
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../theme" as Theme
import "../../components" as Components
import PrismQML as Fluent

// Codex 旧客户端提示条——对照上游 components/providers/CodexStaleClientsNotice.tsx
// （消费点 SwitchModePanel.tsx:537-552）。数据由 ProvidersPage 经 get_proxy_stack
// 取来（顶层 camelCase：staleClients {daemon,others,auth?,unverified?} ＋
// staleRevision 换代标记），本组件只做展示与确认框：
//   - 标题优先级照上游 :135-141：unverified > auth > 默认 title；
//   - 正文行照上游 :143-157：daemon / others / unverifiedHint 三条独立显示；
//   - X 关闭照上游 dismiss（:57-60）：先调 App 根 acknowledgeStaleClients(stale)
//     （App.qml 里只有 unverified 才真发命令），再 dismissed()；
//   - 「重启守护进程」按钮（staleClients.daemon 时显示，上游 :99-108）走
//     restart_codex_app_server_daemon 确认框（confirmTitle/confirmMessage/confirm）。
//   - 「重启桌面版」按钮（上游 :47-51：(others||unverified) && supported &&
//     installed 时显示）：点击**重取一次** status（:74-93），不再 supported/
//     installed 就失效查询后返回；running 且未勾「不再询问」时弹确认框
//     （confirmRestartTitle/Message{name}/confirmRestart/dontAskAgain，键在
//     zh_CN.json:4096-4099），否则直接执行。executeDesktopAppRestart 等价链
//     （desktopRestartToast.ts:103-133）：invoke restart_desktop_app {app:"codex"}
//     → 成功 toast restarted{name} ＋失效 status 与 providers（codex）；失败
//     toast restartFailed{name,error}。「不再询问」上游存 localStorage，本端
//     存宿主页文件级 QtObject（进程内有效——差异记 providers README）。
//
// Toast 惯例同本页（ProvidersPage.qml:31 `readonly property var _notify`），
// 由宿主页注入 notify，不新造单例。appRoot/宿主页 page 由 QML 作用域链解析。
pragma ComponentBehavior: Bound
Item {
    id: root

    // get_proxy_stack 返回的 staleClients（可能为 null——由调用方保证可见性）
    property var staleClients: null
    // 关掉的是哪一代：onDismissed 携带，调用方记录以比对 staleRevision
    signal dismissed(string revision)
    // 宿主注入的 Components.Toast {}（照 ProvidersPage 惯例）
    property var notify: null
    // 宿主注入的 Codex 桌面版状态 {supported,installed,running,displayName?}
    // （ProvidersPage 经 get_desktop_app_status 拉取并持有；null＝未知）。
    property var desktopStatus: null
    // 宿主注入的失效回调：status 重取后不再 supported/installed ⇒ 上游
    // invalidateQueries(["desktop-app-status","codex"]) 的落点（:80-85）。
    property var invalidateDesktopStatus: null

    readonly property var _stale: staleClients !== null && staleClients !== undefined
                                ? staleClients : ({})

    // 上游 :47-51：(others||unverified) && supported && installed
    readonly property bool showDesktopRestart:
        (_stale.others === true || _stale.unverified === true)
        && desktopStatus !== null && desktopStatus !== undefined
        && desktopStatus.supported === true
        && desktopStatus.installed === true
    // 上游 :52-53：displayName 缺省回退 "Codex"（APP_DISPLAY_NAME.codex）
    readonly property string desktopDisplayName:
        (desktopStatus !== null && desktopStatus !== undefined
         && typeof desktopStatus.displayName === "string"
         && desktopStatus.displayName !== "")
            ? desktopStatus.displayName : "Codex"
    // 「不再询问」：上游 localStorage（desktopRestartToast.ts:80-87），本端存
    // 宿主页页面文件级变量（进程内有效；差异记 README）。
    property bool skipDesktopConfirm: false
    // 重启进行中（防连点，上游 restartingApps 集合 :114-117 的单工具等价）
    property bool desktopRestarting: false

    // 上游 :135-141 的三元链
    readonly property string _title:
        _stale.unverified ? Theme.I18n.tr("proxy.stackMode.codexStale.unverifiedTitle")
        : (_stale.auth ? Theme.I18n.tr("proxy.stackMode.codexStale.authTitle")
                       : Theme.I18n.tr("proxy.stackMode.codexStale.title"))

    // 上游 :143-157：三条各自独立、按 daemon/others/unverifiedHint 顺序拼行
    function bodyLines() {
        var lines = [];
        if (_stale.daemon)
            lines.push(Theme.I18n.tr("proxy.stackMode.codexStale.daemon"));
        if (_stale.others)
            lines.push(Theme.I18n.tr("proxy.stackMode.codexStale.others"));
        if (_stale.unverified)
            lines.push(Theme.I18n.tr("proxy.stackMode.codexStale.unverifiedHint"));
        return lines.join("\n");
    }

    function restartDaemon() {
        Api.invoke("restart_codex_app_server_daemon").then(function (outcome) {
            // 上游 query/proxy.ts:287-296：notRunning 报 info，其余报 success；
            // 两种结果都不动本地状态（daemon 是否仍 stale 以下次拉取为准）。
            if (root.notify === null || root.notify === undefined) return;
            if (outcome === "notRunning")
                root.notify.show("restart_codex_app_server_daemon",
                    Theme.I18n.tr("proxy.stackMode.codexStale.notRunning"), "info");
            else
                root.notify.show("restart_codex_app_server_daemon",
                    Theme.I18n.tr("proxy.stackMode.codexStale.restarted"), "success");
        }).catch(function (error) {
            if (root.notify === null || root.notify === undefined) return;
            root.notify.show("restart_codex_app_server_daemon",
                String(error && error.message ? error.message : error), "error");
        });
    }

    // ==================== 重启桌面版（上游 :62-93 ＋ desktopRestartToast.ts:103-133） ====================
    // executeDesktopAppRestart 等价链：invoke → toast restarted{name} →
    // invalidate ["desktop-app-status","codex"] ＋（codex）["providers","codex"]；
    // 失败 toast restartFailed{name,error}。两处 invalidate 由宿主的
    // invalidateDesktopStatus 回调落地（它同时刷新 status 与本页数据）。
    function runDesktopRestart() {
        if (root.desktopRestarting) return;      // 上游 :114-116 防重入
        root.desktopRestarting = true;
        const name = root.desktopDisplayName;
        Api.invoke("restart_desktop_app", { app: "codex" })
            .then(function () {
                root.desktopRestarting = false;
                if (root.notify !== null && root.notify !== undefined)
                    root.notify.show("restart_desktop_app",
                        Theme.I18n.fmt("appPage.desktopApp.restarted", { name: name }),
                        "success");
                if (root.invalidateDesktopStatus !== null)
                    root.invalidateDesktopStatus();
            })
            .catch(function (error) {
                root.desktopRestarting = false;
                if (root.notify === null || root.notify === undefined) return;
                root.notify.show("restart_desktop_app",
                    Theme.I18n.fmt("appPage.desktopApp.restartFailed", {
                        name: name,
                        error: String(error && error.message ? error.message : error),
                    }), "error");
            });
    }

    // 上游 handleDesktopRestartClick（:74-93）：先**重取一次** status；
    // 不再 supported/installed ⇒ invalidate 后返回（重取失败回退用缓存值——
    // 上游 catch 分支同款注释 "Fall back to cached running status"）。
    function handleDesktopRestartClick() {
        if (root.desktopRestarting) return;
        const cachedRunning = !!(root.desktopStatus && root.desktopStatus.running);
        Api.invoke("get_desktop_app_status", { app: "codex", forceRefresh: false })
            .then(function (latest) {
                if (!latest || latest.supported !== true || latest.installed !== true) {
                    if (root.invalidateDesktopStatus !== null)
                        root.invalidateDesktopStatus();
                    return;
                }
                const running = latest.running === true;
                if (running && !root.skipDesktopConfirm) {
                    confirmDesktop.open();       // 上游 :87-90：弹确认框
                    return;
                }
                root.runDesktopRestart();
            })
            .catch(function () {
                // 重取失败：按缓存的 running 决定（上游同款降级）
                if (cachedRunning && !root.skipDesktopConfirm) {
                    confirmDesktop.open();
                    return;
                }
                root.runDesktopRestart();
            });
    }

    implicitHeight: bar.implicitHeight

    Fluent.InfoBar {
        id: bar
        anchors.left: parent.left
        anchors.right: parent.right
        width: parent.width
        desktopMode: true              // 常驻内嵌条：跳过弹出动画器（settings 页同款顾虑的另一种解法）
        duration: 0                    // 不自闭（_autoCloseActive 要求 duration>0）
        closable: true
        severity: "warning"
        title: root._title
        message: root.bodyLines()
        onClosed: {
            // 上游 dismiss()（CodexStaleClientsNotice.tsx:57-60）：
            // unverified 时先让后端记账，再由调用方记录本代已关。
            appRoot.acknowledgeStaleClients(root.staleClients);
            root.dismissed(page._staleRevision);
        }

        // 操作区：上游 actions（:96-128）＝重启守护进程（daemon）＋重启桌面版
        // （showDesktopRestart）两个按钮并排。
        customContent: Component {
            RowLayout {
                spacing: Fluent.Enums.spacing.s
                visible: root._stale.daemon === true || root.showDesktopRestart

                Fluent.Button {
                    text: Theme.I18n.tr("proxy.stackMode.codexStale.restart")
                    // 上游 variant="neutral" 在本库无对应 style；取最接近中性的 filled。
                    style: Fluent.Enums.button.style_filled
                    visible: root._stale.daemon === true
                    onClicked: confirmDaemon.open();
                }

                Fluent.Button {
                    // 上游 :105-124：desktopRestarting 期间禁用（图标旋转的等价物
                    // 是禁用本身）。
                    enabled: !root.desktopRestarting
                    text: Theme.I18n.tr("proxy.stackMode.codexStale.restartDesktop")
                    visible: root.showDesktopRestart
                    onClicked: root.handleDesktopRestartClick();
                }
            }
        }
    }

    Components.ConfirmDialog {
        id: confirmDaemon
        title: Theme.I18n.tr("proxy.stackMode.codexStale.confirmTitle")
        message: Theme.I18n.tr("proxy.stackMode.codexStale.confirmMessage")
        confirmText: Theme.I18n.tr("proxy.stackMode.codexStale.confirm")
        level: Fluent.Enums.statusLevel.info
        onConfirmed: root.restartDaemon()
    }

    // 桌面版重启确认框（上游 :184-198：确认／取消两按钮＋checkboxLabel 勾选框）。
    // 本端 Components.ConfirmDialog 无 checkbox 属性，但基类 DialogBoxCore 有
    // `default property alias bodyContent`（DialogBoxCore.qml:37）——体内子项进
    // bodyLayout（CliInstallSection 卸载候选条同款先例 :454-468），故把
    // Fluent.CheckBox 放进对话框体，语义与上游一致：勾选只在**确认**时附带生效。
    // 取消＝纯取消，不重启（上一版把「不再询问」压在取消上，用户没有不重启的
    // 选项——返工原因）。
    Components.ConfirmDialog {
        id: confirmDesktop
        property bool skipChecked: false
        title: Theme.I18n.fmt("appPage.desktopApp.confirmRestartTitle",
                              { name: root.desktopDisplayName })
        message: Theme.I18n.fmt("appPage.desktopApp.confirmRestartMessage",
                                { name: root.desktopDisplayName })
        confirmText: Theme.I18n.tr("appPage.desktopApp.confirmRestart")
        // cancelText 不设 ⇒ Components.ConfirmDialog.qml:21 默认 common.cancel「取消」。
        level: Fluent.Enums.statusLevel.info
        onConfirmed: {
            if (confirmDesktop.skipChecked) root.skipDesktopConfirm = true;
            root.runDesktopRestart();
        }
        // 取消：什么都不做（对话框自关，不重启）。

        // 勾选框（上游 checkboxLabel dontAskAgain，zh_CN.json:4099「不再提示」）。
        // CheckBox 的 checked 是可写属性、toggled 是信号（SessionsPage.qml:1231-1236
        // 同款用法）。打开对话框时复位为当前持久值。
        onIsOpenChanged: {
            if (isOpen) confirmDesktop.skipChecked = root.skipDesktopConfirm;
        }

        RowLayout {
            spacing: Fluent.Enums.spacing.s

            Fluent.CheckBox {
                id: desktopSkipCheck
                checked: confirmDesktop.skipChecked
                onToggled: confirmDesktop.skipChecked = desktopSkipCheck.checked
            }

            Fluent.Label {
                text: Theme.I18n.tr("appPage.desktopApp.dontAskAgain", "")
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.textColor.secondary
            }
        }
    }
}