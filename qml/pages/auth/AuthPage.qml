import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock
import PrismQML as Fluent

// 授权中心页（Phase 3D）。对照上游 src/components/settings/AuthCenterPanel.tsx +
// auth/ManagedAccountsGroup.tsx 的最小可运行子集。
//
// 数据契约（逐字核对上游 src/lib/api/auth.ts）：
//   auth_get_status          { authProvider }                → ManagedAuthStatus
//   auth_set_default_account { authProvider, accountId }     → void
//   auth_remove_account      { authProvider, accountId }     → void
//   auth_logout              { authProvider }                → void
// 注意键名是 authProvider/accountId（camelCase，原文如此），不是 provider/id。
// ManagedAuthAccount：{id, provider, login, avatar_url, authenticated_at,
//   is_default, github_domain, requires_reauth, plan?, ...}（auth.ts:30）。
//
// 未做：登录流程（auth_start_login/poll/cancel + device code UI）、WorkBuddy/agy
// 专属操作（收录当前账号等）、kimi_oauth/dsh_account/qoder_oauth target、配额页脚。
Item {
    id: page

    property string currentProvider: "codex_oauth"
    property var accounts: []            // ManagedAuthAccount[]
    property bool authenticated: false
    property string loadError: ""
    property bool loading: false

    // AuthCenterTarget 的子集（本轮有 UI 的四个 ManagedAuthProvider；
    // 值域对齐 auth.ts ManagedAuthProvider union）
    // agy_oauth / workbuddy_account / codebuddy_oauth 三项为 V1.3 D 批新增：
    // 上游 AuthCenterPanel.tsx:82-90 的同一组 target（agy_oauth→AgyOAuthSection、
    // workbuddy_account→WorkBuddyAccountSection、codebuddy_oauth→CodebuddyAccountSection），
    // 后端 auth_get_status 亦已认这三个键（host/mod.rs:2884/2900/2922）。
    readonly property var providers: [
        { key: "codex_oauth",       text: "Codex" },
        { key: "claude_official",   text: "Claude" },
        { key: "github_copilot",    text: "Copilot" },
        { key: "xai_oauth",         text: "xAI" },
        { key: "agy_oauth",         text: "Antigravity" },
        { key: "workbuddy_account", text: "WorkBuddy" },
        { key: "codebuddy_oauth",   text: "CodeBuddy" }
    ]

    // 当前平台是否有「打开客户端」按钮：只有 WorkBuddy tab 有（上游
    // WorkBuddyAccountSection.tsx:143-146 的 openApp，edition 省略即当前版本）。
    readonly property bool _canOpenWorkBuddy: currentProvider === "workbuddy_account"

    // ---- Claude 登录切换状态（get_claude_login_switch，V1.2）----
    // 上游 lib/api/auth.ts:371-383 ClaudeLoginSwitchStatus：
    //   { active: bool, blocked: "wsl"|"overrideDir"|null, live: string|null }
    // 消费语义（ClaudeOfficialSection.tsx:44-48、shared/OfficialAccountManaged.tsx:30-42）：
    //   active===false 且 blocked==="wsl" → 账号功能整体不可用；
    //   blocked==="overrideDir" → 只能从卡片「打开终端」用选中账号；
    //   live = Claude Code 当前登录的账号 key。无参数命令。
    property var claudeLoginSwitch: null

    // ---- V1.3 D 批：三条「打开外部程序」命令（README「V1.3 D 批」节）----
    // workbuddy_account_open_app {edition}（auth.ts:239-244 → WorkBuddyAccountSection.tsx:143-146）
    // agy_account_open_desktop（auth.ts:154-156 → AgyOAuthSection.tsx:341-345，
    //   条件 deviceResponse.login_surface === "desktop"，即未检测到 agy CLI 时的桌面端登录）
    // codebuddy_account_open_login_terminal（auth.ts:318-321 → CodebuddyLogin.tsx:157-161，
    //   登录等待中「重新打开终端」，不重置这次登录）
    // 三条都无成功提示（上游只 catch 后 toast.error），失败含「宿主不支持」一律 toast。
    readonly property var _notify: Components.Toast {}

    function _errText(e) {
        return String(e && e.message ? e.message : e);
    }

    function openWorkBuddyApp() {
        // edition 省略即传 null → backend 用当前选中版本（host/mod.rs:1420-1429）
        Api.invoke("workbuddy_account_open_app", { edition: null })
            .catch(function (e) {
                _notify.show("workbuddy_account_open_app", _errText(e), "error");
            });
    }

    function openAgyDesktop() {
        Api.invoke("agy_account_open_desktop")
            .catch(function (e) {
                _notify.show("agy_account_open_desktop", _errText(e), "error");
            });
    }

    function openCodebuddyLoginTerminal() {
        Api.invoke("codebuddy_account_open_login_terminal")
            .catch(function (e) {
                _notify.show("codebuddy_account_open_login_terminal", _errText(e), "error");
            });
    }

    function loadClaudeLoginSwitch() {
        Api.invoke("get_claude_login_switch").then(function (status) {
            claudeLoginSwitch = (status && typeof status === "object") ? status : null
        }).catch(function () {
            claudeLoginSwitch = null   // 读不到就不提示，不打挂账号列表
        })
    }

    readonly property string claudeLoginNotice: {
        if (claudeLoginSwitch === null) return ""
        if (claudeLoginSwitch.active !== false) return ""
        if (claudeLoginSwitch.blocked === "wsl")
            return "配置目录在 WSL 里，Claude 账号功能不可用（登录与终端都在 Windows 侧）。"
        if (claudeLoginSwitch.blocked === "overrideDir")
            return "已设置别的 Claude 配置目录：切卡不会改登录，只能用卡片「打开终端」选账号。"
        return ""
    }

    Component.onCompleted: {
        Mock.ensureRegistered(Api);
        refresh();
        loadClaudeLoginSwitch();
    }

    onCurrentProviderChanged: refresh()

    function refresh() {
        loading = true;
        loadError = "";
        var provider = currentProvider;
        Api.invoke("auth_get_status", { authProvider: provider }).then(function (status) {
            if (page.currentProvider !== provider) return;
            page.accounts = (status && status.accounts) || [];
            page.authenticated = !!(status && status.authenticated);
            page.loading = false;
        }).catch(function (e) {
            page.loading = false;
            page.loadError = e && e.message ? e.message : String(e);
        });
    }

    function setDefault(accountId) {
        return Api.invoke("auth_set_default_account",
                          { authProvider: page.currentProvider, accountId: accountId });
    }

    function removeAccount(accountId) {
        return Api.invoke("auth_remove_account",
                          { authProvider: page.currentProvider, accountId: accountId });
    }

    function logoutAll() {
        return Api.invoke("auth_logout", { authProvider: page.currentProvider });
    }

    // ==================== UI ====================
    ColumnLayout {
        anchors.fill: parent
        Layout.topMargin: Theme.Constants.contentPadding
        spacing: Fluent.Enums.spacing.xl
        // 【D-MARGIN 口径统一】左右留白 24px（Theme.Constants.contentPadding，
        // 上游各页 px-6＝24px 同款；本仓 McpPage/SkillsPage 的 toolRow、
        // ProvidersPage D-MARGIN 均此口径）。为什么加在顶层子项而不是根容器：
        // ColumnLayout 派生自 Item、**没有 padding 属性**（route-smoke 实测六页
        // 全报 "Cannot assign to non-existent property rightPadding"）；能承载
        // padding 的是 Flow/Control 系子项自身，布局子项则用 Layout.* 附件。

        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.l

            Fluent.SegmentedControl {
                items: page.providers
                currentIndex: {
                    for (var i = 0; i < page.providers.length; ++i)
                        if (page.providers[i].key === page.currentProvider) return i;
                    return 0;
                }
                onItemClicked: function (index) {
                    if (index >= 0 && index < page.providers.length)
                        page.currentProvider = page.providers[index].key;
                }
            }

            Item { Layout.fillWidth: true }

            // V1.3 D 批：WorkBuddy「打开 WorkBuddy」（上游 WorkBuddyAccountSection.tsx:143-146）
            Fluent.Button {
                visible: page._canOpenWorkBuddy
                text: Theme.I18n.tr("authCenter.workbuddy.openApp", "")
                onClicked: page.openWorkBuddyApp()
            }

            Fluent.Button {
                text: "添加账号"    // zh.json authCenter.addAccount
                enabled: !page.loading && page.loadError === ""
                onClicked: loginDialog.openFor(page.currentProvider)
            }

            Fluent.Button {
                text: "刷新"
                onClicked: { page.refresh(); page.loadClaudeLoginSwitch(); }
            }

            Fluent.Button {
                text: "全部登出"
                visible: page.accounts.length > 0
                enabled: !page.loading && page.loadError === ""
                onClicked: {
                    logoutConfirm.message = "登出后该平台的账号列表清空，需要重新登录。确定？";
                    logoutConfirm.open();
                }
            }
        }

        // Claude 登录切换受阻提示（上游 useClaudeLoginBlocked 两条文案语义）
        // 真机告警修复（rust-host 门禁/ui-verify：TypeError Cannot read property
        // 'live' of null）：claudeLoginSwitch 初值与失败路径都是 null（:60/:101），
        // 而 QML 绑定先于 visible 判定求值——visible=false 不阻止 text 绑定执行。
        // 先判 null 再读成员；visible 语义不变（notice 非空已蕴含 switch 非 null，
        // 见 :106-110 的前置判断）。
        Fluent.Label {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.claudeLoginNotice !== ""
            text: page.claudeLoginNotice
                  + ((page.claudeLoginSwitch !== null
                      && page.claudeLoginSwitch.live !== undefined
                      && page.claudeLoginSwitch.live !== null)
                     ? "　当前登录：" + page.claudeLoginSwitch.live : "")
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.statusLevel
                .getColorByLevel(Fluent.Enums.statusLevel.attention)
        }

        // 错误态（P0-A 共用件；重试接回原 page.refresh()）
        // 审计①：loadError 源自 catch(e).message（:134）⇒ 机器原文，拆 detail。
        Components.AppErrorNotice {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.loadError !== ""
            Layout.fillWidth: true
            message: "加载授权状态失败"
            detail: page.loadError
            retryText: "重试"
            onRetryRequested: page.refresh()
        }

        // 空态（文案对齐 zh.json authCenter.empty："还没有登录 {{service}} 账号。"）
        // 形态统一 2026-12-28 独立审查 #3：旧「fillHeight 块＋单行 Label＋尾部垫」
        // 令文案偏上、下方全空 → 改与 MCP/Skills 同款 Components.EmptyState
        // 居中成组。可见条件、svcName 推导与文案逐字未动。
        Item {
            id: emptyArea
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: !page.loading && page.loadError === "" && page.accounts.length === 0

            readonly property string svcName: {
                for (var i = 0; i < page.providers.length; ++i)
                    if (page.providers[i].key === page.currentProvider)
                        return page.providers[i].text;
                return page.currentProvider;
            }
            Components.EmptyState {
                anchors.centerIn: parent
                // 登录流程已由 LoginDialog（顶部「添加账号」）提供；旧文案「本轮未实现」会误导用户。
                title: "还没有登录 " + emptyArea.svcName + " 账号。"
                subtitle: "点「添加账号」完成登录后，账号会自动收录到这里。"
                icon: "Shield"
            }
        }

        // 账号列表
        ColumnLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.loadError === "" && page.accounts.length > 0
            spacing: Fluent.Enums.spacing.m
            Layout.fillWidth: true
            Layout.fillHeight: true

            Fluent.ScrollArea {
                Layout.fillWidth: true
                Layout.fillHeight: true

                ColumnLayout {
                    width: parent ? parent.width : 0
                    spacing: Fluent.Enums.spacing.m

                    Repeater {
                        model: page.accounts

                        delegate: Components.AppCard {
                            id: row
                            required property int index
                            required property var modelData

                            readonly property var account: page.accounts[index]

                            Layout.fillWidth: true
                            // PKG-auth：手拼三件套 → AppCard；该行原本无点击区 ⇒ 不带
                            // clickEnabled。默认账号高亮改走 cardType（hover 型）。
                            // layout-fill-exempt（AppCard delegate 手算高度，ColumnLayout 遵守显式 height）
                            height: col.implicitHeight + Fluent.Enums.spacing.l * 2
                            cardType: row.account.is_default ? Fluent.Enums.card.type_hover
                                                             : Fluent.Enums.card.type_default

                            ColumnLayout {
                                id: col
                                // Card contentLoader 自带 contentPadding 边距 ⇒ 不加 margins。
                                // 🔴 R1b 修复（同 AppsPage R1 根因）：Card 的内容容器
                                // contentLoader 是 **Item 不是 Layout**（Card.qml:252），
                                // Layout.fillWidth 对它无效 ⇒ 内层拿不到宽度上限。
                                // 改用 anchors.fill: parent（contentLoader 非 autoHeight
                                // 形态按 anchors 撑满，Card.qml:256-263）。
                                anchors.fill: parent
                                spacing: Fluent.Enums.spacing.xs

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Fluent.Enums.spacing.s

                                    Fluent.Label {
                                        Layout.fillWidth: true
                                        elide: Text.ElideRight
                                        text: row.account.login || "(未知账号)"
                                        font.pixelSize: Fluent.Enums.typography.body
                                        font.bold: row.account.is_default === true
                                    }

                                    Rectangle {
                                        visible: row.account.is_default === true
                                        // card-exempt: pill 药丸徽标——Tag/Badge 无 pill 形态（同 ProviderCard 先例）。
                                        radius: Fluent.Enums.radius.pill
                                        color: Fluent.Enums.stateColor.track
                                        implicitWidth: defText.implicitWidth + Fluent.Enums.spacing.l
                                        implicitHeight: defText.implicitHeight + Fluent.Enums.spacing.xs
                                        Fluent.Label {
                                            id: defText
                                            anchors.centerIn: parent
                                            text: "默认"   // zh.json authCenter.default
                                            font.pixelSize: Fluent.Enums.typography.captionCompact
                                            customTextColor: Fluent.Enums.secondaryForeground
                                        }
                                    }

                                    Rectangle {
                                        visible: row.account.requires_reauth === true
                                        // card-exempt: pill 药丸徽标——Tag/Badge 无 pill 形态（同 ProviderCard 先例）。
                                        radius: Fluent.Enums.radius.pill
                                        color: Fluent.Enums.stateColor.track
                                        implicitWidth: reauthText.implicitWidth + Fluent.Enums.spacing.l
                                        implicitHeight: reauthText.implicitHeight + Fluent.Enums.spacing.xs
                                        Fluent.Label {
                                            id: reauthText
                                            anchors.centerIn: parent
                                            text: "需要重新登录"  // zh.json authCenter.needsReauth
                                            font.pixelSize: Fluent.Enums.typography.captionCompact
                                            customTextColor: Fluent.Enums.statusLevel
                                                .getColorByLevel(Fluent.Enums.statusLevel.warning)
                                        }
                                    }
                                }

                                RowLayout {
                                    spacing: Fluent.Enums.spacing.s
                                    Fluent.Label {
                                        text: {
                                            var parts = [];
                                            if (row.account.authenticated_at)
                                                parts.push(Qt.formatDateTime(new Date(row.account.authenticated_at), "yyyy-MM-dd") + "登录");
                                            if (row.account.plan) parts.push(String(row.account.plan));
                                            return parts.join(" · ");
                                        }
                                        font.pixelSize: Fluent.Enums.typography.captionCompact
                                        customTextColor: Fluent.Enums.secondaryForeground
                                    }
                                    Item { Layout.fillWidth: true }

                                    Fluent.Button {
                                        text: "设为默认"
                                        visible: row.account.is_default !== true
                                        enabled: !page.loading
                                        onClicked: page.setDefault(row.account.id)
                                            .then(function () { page.refresh(); })
                                            .catch(function (e) {
                                                page.loadError = e && e.message ? e.message : String(e);
                                            });
                                    }
                                    Fluent.Button {
                                        text: "删除账号"    // zh.json authCenter.removeAccount
                                        enabled: !page.loading
                                        onClicked: {
                                            page._pendingRemoveId = row.account.id;
                                            removeConfirm.targetLogin = row.account.login || row.account.id;
                                            removeConfirm.message = "确定删除「" + removeConfirm.targetLogin + "」？";
                                            removeConfirm.open();
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // ==================== 对话框 ====================
    property string _pendingRemoveId: ""

    LoginDialog {
        id: loginDialog
        onLoggedIn: page.refresh()   // 授权成功后刷新 auth_get_status 并关弹窗（对话框自关）
    }

    Fluent.ConfirmDialog {
        id: removeConfirm
        level: Fluent.Enums.statusLevel.error
        title: "删除账号"
        confirmText: "删除账号"
        property string targetLogin: ""
        onConfirmed: page.removeAccount(page._pendingRemoveId)
            .then(function () { page.refresh(); })
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); });
    }

    Fluent.ConfirmDialog {
        id: logoutConfirm
        level: Fluent.Enums.statusLevel.warning
        title: "全部登出"
        confirmText: "登出"
        onConfirmed: page.logoutAll()
            .then(function () { page.refresh(); })
            .catch(function (e) { page.loadError = e && e.message ? e.message : String(e); });
    }
}