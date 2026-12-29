import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import QtQuick.Window
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import PrismQML as Fluent

// 登录对话框（Phase 5）。对照上游 useManagedAuth.ts 的登录流程状态机
// （idle → start → polling → success/error/cancel）的最小可运行子集。
//
// 命令与字段逐字核对自上游 src/lib/api/auth.ts：
//   auth_start_login      { authProvider, githubDomain: null, targetAccountId: null }
//     → { provider, device_code, user_code, verification_uri, expires_in,
//         interval, browser_opened?, login_surface? }（ManagedAuthDeviceCodeResponse）
//   auth_poll_for_account { authProvider, deviceCode, githubDomain: null }
//     → ManagedAuthAccount | null（null=还在等；错误消息含 "pending"/"slow_down" 时继续轮询，
//       其他错误终止——useManagedAuth.ts:296-301 的原文约定）
//   auth_cancel_login     { authProvider, deviceCode } → boolean
// 轮询间隔照上游：device code 流 Math.max((interval||5)+3, 8)*1000 ms；
// 浏览器流（无 user_code）1500 ms。过期即停并 cancel（expires_in*1000 + buffer，
// 上游是 setTimeout 精确超时，这里用下次轮询时判断+停止，等效且更省定时器）。
Fluent.DialogBoxCore {
    id: root

    property string appName: ""
    // idle | starting | waiting | error
    property string phase: "idle"
    property string errorMessage: ""

    signal loggedIn()   // 授权成功（调用方刷新列表）

    a11yName: "登录账号"

    // 进行中的流程状态
    property var deviceResponse: null
    property string deviceCode: ""
    property int expiresAtMs: 0
    property int pollIntervalMs: 8000

    // ---- V1.3 D 批：登录等待中的「重新打开」按钮（README「V1.3 D 批」节）----
    // 上游两个出现点，条件各不相同：
    //  · AgyOAuthSection.tsx:332-350 —— 按 backend 返回的 login_surface 分流：
    //    "desktop" → agy_account_open_desktop（文案 authCenter.agy.openDesktop）；
    //    其余（terminal/acp 之外的可重开形态）→ agy_account_open_login_terminal
    //    （文案 authCenter.agy.reopenTerminal）。ACP 流不给重开按钮（上游 :325-330
    //    走 extra 粘贴框分支）。
    //  · CodebuddyLogin.tsx:157-161 + CodebuddyAccountSection.tsx:256-259 ——
    //    登录轮询期间给 codebuddy_account_open_login_terminal
    //    （文案 authCenter.codebuddy.reopenTerminal），不重置这次登录。
    // 三条命令上游都只 catch 后 toast.error，无成功提示。
    readonly property var _notify: Components.Toast {}

    readonly property string _loginSurface:
        (deviceResponse && typeof deviceResponse.login_surface === "string")
            ? deviceResponse.login_surface : ""

    readonly property bool _isAcpFlow:
        _loginSurface === "acp" || (deviceResponse !== null
            && (deviceResponse.verification_uri || "") !== "")

    // 「重新打开」按钮是否显示
    readonly property bool _canReopenAgy:
        appName === "agy_oauth" && phase === "waiting" && !_isAcpFlow
    readonly property bool _canReopenCodebuddy:
        appName === "codebuddy_oauth" && phase === "waiting"

    function _errText(e) {
        return String(e && e.message ? e.message : e);
    }

    function reopenLoginUi() {
        if (_canReopenAgy) {
            if (_loginSurface === "desktop") {
                Api.invoke("agy_account_open_desktop")
                    .catch(function (e) {
                        root._notify.show("agy_account_open_desktop", root._errText(e), "error");
                    });
            } else {
                Api.invoke("agy_account_open_login_terminal")
                    .catch(function (e) {
                        root._notify.show("agy_account_open_login_terminal",
                                          root._errText(e), "error");
                    });
            }
            return;
        }
        if (_canReopenCodebuddy) {
            Api.invoke("codebuddy_account_open_login_terminal")
                .catch(function (e) {
                    root._notify.show("codebuddy_account_open_login_terminal",
                                      root._errText(e), "error");
                });
        }
    }

    readonly property string _reopenLabel: {
        if (_canReopenCodebuddy)
            return Theme.I18n.tr("authCenter.codebuddy.reopenTerminal", "");
        if (_canReopenAgy && _loginSurface === "desktop")
            return Theme.I18n.tr("authCenter.agy.openDesktop", "");
        if (_canReopenAgy)
            return Theme.I18n.tr("authCenter.agy.reopenTerminal", "");
        return "";
    }

    // 等待期说明文案（上游 pendingNote 语义：告诉用户去哪登录、完成后自动收录）
    readonly property string _pendingNote: {
        if (_canReopenCodebuddy)
            return Theme.I18n.tr("authCenter.codebuddy.pendingNote", "");
        if (_canReopenAgy && _loginSurface === "desktop")
            return Theme.I18n.tr("authCenter.agy.pendingNoteDesktop", "");
        if (_canReopenAgy)
            return Theme.I18n.tr("authCenter.agy.pendingNote", "");
        return "";
    }

    onClosed: {
        stopPolling();
        if (phase !== "idle" && deviceCode !== "")
            Api.invoke("auth_cancel_login", { authProvider: appName, deviceCode: deviceCode })
                .catch(function () {});
        phase = "idle";
        deviceResponse = null;
        deviceCode = "";
        errorMessage = "";
    }

    function openFor(app) {
        appName = app;
        phase = "idle";
        errorMessage = "";
        deviceResponse = null;
        deviceCode = "";
        root.open();
    }

    // ==================== 流程 ====================
    function startLogin() {
        phase = "starting";
        errorMessage = "";
        // 键名对齐上游：{ authProvider, githubDomain, targetAccountId }
        // （上游总传 githubDomain/targetAccountId，空时为 null——原样传。）
        Api.invoke("auth_start_login", { authProvider: appName,
                                         githubDomain: null,
                                         targetAccountId: null })
            .then(function (resp) {
                if (!resp || !resp.device_code) {
                    phase = "error";
                    errorMessage = "登录响应缺少 device_code";
                    return;
                }
                root.deviceResponse = resp;
                root.deviceCode = resp.device_code;
                root.expiresAtMs = Date.now() + (resp.expires_in || 300) * 1000;
                // 上游间隔公式（useManagedAuth.ts:236-238）
                root.pollIntervalMs = (resp.user_code || "") === ""
                    ? 1500
                    : Math.max((resp.interval || 5) + 3, 8) * 1000;
                phase = "waiting";
                pollTimer.start();
                pollOnce();
            })
            .catch(function (e) {
                phase = "error";
                errorMessage = e && e.message ? e.message : String(e);
            });
    }

    function stopPolling() {
        pollTimer.stop();
    }

    function pollOnce() {
        if (phase !== "waiting") return;
        if (Date.now() > root.expiresAtMs) {
            stopPolling();
            phase = "error";
            errorMessage = "登录已过期，请重试。";
            cancelBackend();
            return;
        }
        // 键名对齐上游：{ authProvider, deviceCode, githubDomain }
        Api.invoke("auth_poll_for_account", { authProvider: root.appName,
                                              deviceCode: root.deviceCode,
                                              githubDomain: null })
            .then(function (account) {
                if (phase !== "waiting") return;
                if (account) {
                    stopPolling();
                    phase = "idle";
                    root.loggedIn();
                    root.close();
                    return;
                }
                // account === null：还在等待，下一拍再试
            })
            .catch(function (e) {
                if (phase !== "waiting") return;
                var msg = e && e.message ? e.message : String(e);
                // 上游约定：错误文案含 pending/slow_down 不算失败，继续轮询
                if (msg.indexOf("pending") >= 0 || msg.indexOf("slow_down") >= 0)
                    return;
                stopPolling();
                phase = "error";
                errorMessage = msg;
                cancelBackend();
            });
    }

    function cancelBackend() {
        Api.invoke("auth_cancel_login", { authProvider: root.appName,
                                          deviceCode: root.deviceCode })
            .catch(function () {});
        root.deviceCode = "";
    }

    function cancelFlow() {
        stopPolling();
        if (deviceCode !== "") cancelBackend();
        phase = "idle";
        errorMessage = "";
        root.close();
    }

    Timer {
        id: pollTimer
        interval: root.pollIntervalMs
        repeat: true
        onTriggered: root.pollOnce()
        onIntervalChanged: if (running) restart()
    }

    // ==================== UI ====================
    ColumnLayout {
        // ⚠ 不用 anchors.fill: parent，理由同 ProviderFormDialog（DialogBoxCore
        //   childrenRect↔fill 反馈环压扁弹窗）。
        spacing: Fluent.Enums.spacing.xl

        Fluent.Label {
            text: "登录账号 · " + root.appName
            font.pixelSize: Fluent.Enums.typography.subtitle
            font.bold: true
        }

        // idle：发起按钮说明
        ColumnLayout {
            visible: root.phase === "idle" || root.phase === "starting"
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true

            Fluent.Label {
                text: root.phase === "starting" ? "正在发起登录…"
                      : "点击「开始登录」后由浏览器完成授权；期间保持本窗口打开。"
                wrapMode: Text.WordWrap
                Layout.fillWidth: true
                customTextColor: Fluent.Enums.secondaryForeground
            }

            RowLayout {
                spacing: Fluent.Enums.spacing.l
                Fluent.Button {
                    text: "开始登录"
                    style: Fluent.Enums.button.style_primary
                    enabled: root.phase === "idle"
                    onClicked: root.startLogin()
                }
                Fluent.Button {
                    text: "取消"
                    onClicked: root.cancelFlow()
                }
            }
        }

        // waiting：显示验证码/链接并等待
        ColumnLayout {
            visible: root.phase === "waiting" && root.deviceResponse !== null
            readonly property var resp: root.deviceResponse
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true

            Fluent.Label {
                text: "等待授权完成…（每 " + Math.round(root.pollIntervalMs / 1000) + " 秒检查一次）"
                customTextColor: Fluent.Enums.secondaryForeground
            }

            // user_code：浏览器流没有验证码（上游 browserFlow 判定），有则展示并可复制
            RowLayout {
                // deviceResponse 初值为 null，先判空再取成员（同下方 verification_uri 块）
                visible: root.deviceResponse
                         ? (root.deviceResponse.user_code || "") !== "" : false
                spacing: Fluent.Enums.spacing.m
                Fluent.Label {
                    text: "验证码："
                    font.pixelSize: Fluent.Enums.typography.bodySmall
                }
                Fluent.Label {
                    text: root.deviceResponse ? (root.deviceResponse.user_code || "") : ""
                    font.pixelSize: Fluent.Enums.typography.title
                    font.family: Fluent.Enums.fontMonospace
                    font.bold: true
                    customTextColor: Fluent.Enums.accentColor
                }
                Fluent.Button {
                    text: "复制"
                    onClicked: {
                        if (root.deviceResponse) Qt.application.clipboard.setText(root.deviceResponse.user_code || "");
                    }
                }
            }

            RowLayout {
                visible: root.deviceResponse ? (root.deviceResponse.verification_uri || "") !== "" : false
                spacing: Fluent.Enums.spacing.m
                Layout.fillWidth: true
                Fluent.Label {
                    Layout.fillWidth: true
                    elide: Text.ElideMiddle
                    text: root.deviceResponse ? (root.deviceResponse.verification_uri || "") : ""
                    font.pixelSize: Fluent.Enums.typography.bodySmall
                    url: root.deviceResponse ? root.deviceResponse.verification_uri : ""
                    underlineOnHover: true
                }
                Fluent.Button {
                    text: "复制链接"
                    onClicked: {
                        if (root.deviceResponse)
                            Qt.application.clipboard.setText(root.deviceResponse.verification_uri || "");
                    }
                }
            }

            // V1.3 D 批：等待期的平台说明 + 「重新打开」按钮（agy/codebuddy，
            // 见文件上方 _canReopen* / _reopenLabel / _pendingNote 注释）
            Fluent.Label {
                visible: root._pendingNote !== ""
                text: root._pendingNote
                wrapMode: Text.WordWrap
                Layout.fillWidth: true
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }

            RowLayout {
                spacing: Fluent.Enums.spacing.l
                Fluent.Button {
                    visible: root._reopenLabel !== ""
                    text: root._reopenLabel
                    onClicked: root.reopenLoginUi()
                }
                Fluent.Button {
                    text: "取消登录"
                    onClicked: root.cancelFlow()
                }
            }
        }

        // error：后端消息 + 重试/关闭（P0-A：错误条走共用件；「重试」经 retryText 接回
        // 原 startLogin()，「关闭」保持共用件外原按钮——两个动作与文案逐字不变）
        ColumnLayout {
            visible: root.phase === "error"
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true

            // 审计①判定：**合规（用户文案/混源）**，不拆。errorMessage 的来源里
            // 两个是页面自写中文（:151「登录响应缺少 device_code」、:180「登录已过期，
            // 请重试。」），只有 :167/:207 的 catch 分支是机器原文。拆 detail 会把
            // 用户句子截成半句 ⇒ 保持拼接形态，按 D6 判据的「用户可读文案」支处理。
            Components.AppErrorNotice {
                Layout.fillWidth: true
                message: "登录失败：" + root.errorMessage
                retryText: "重试"
                onRetryRequested: root.startLogin()
            }
            RowLayout {
                spacing: Fluent.Enums.spacing.l
                Fluent.Button { text: "关闭"; onClicked: root.cancelFlow() }
            }
        }

    }
}