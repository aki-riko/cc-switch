import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../theme" as Theme
import "./cliInstall.js" as CliInstall
import "../../components" as Components
import PrismQML as Fluent

// CLI 安装面板（V1.3 K 批最小版 → V1.3 K2 批完整版）。对照上游「应用」页每个工具行下方
// 的安装列表（src/components/apps/AppsPage.tsx:1927-2085 ＋ useToolManagement.ts）。
//
// 数据来源（键名全部按 backend 实测的 snake_case，见 cliInstall.js 头部逐条出处）：
//   list_tool_installations { tools } → [{tool, installs:[{path, source, is_path_default}],
//                                        is_wsl, desktop_installed?}]
//   get_preferred_tool_installation { tool } → {supported, bundled_available, path, ...}
//   set_preferred_tool_installation { tool, path, enabled? } → 同上形状
//   run_tool_lifecycle_action { tools, action, uninstall_plan?, update_plan?,
//                              confirmed_update? } → ()（成败只由 reject 表达）
//   tool-lifecycle-progress 事件 {tools, stage:"queued"|"running"|"output", line?}
// V1.3 K2 批新增三条（第二十批已注册，mod.rs:1162／:1166／:1172）：
//   get_tool_versions { tools?, wsl_shell_by_tool? } → ToolVersion[]
//     （misc.rs:152-171；name/version/latest_version/error/installed_but_broken/
//       desktop_managed/env_type/wsl_distro/update_blocked_by_node/manual_update_only）
//   get_tool_installation_updates { tool, path?, include_latest? } → ToolInstallationUpdate[]
//     （misc.rs:593-601；installation/real_path/package_version/latest_version/
//       update_blocked_by_node?/plan?）
//   prepare_tool_uninstall { tool, wsl_shell_by_tool? } → ToolUninstallCandidate[]
//     （misc.rs:553-561；**#[serde(flatten)] install ⇒ 字段摊平在候选顶层**）
// PKG-apps：手拼 Rectangle(radius/bgTransparent/borderLight 描边) → Components.AppCard。
// color:"transparent" 与 border.color:borderColor 经 Card 的 alias（Card.qml:34-35）
// 直转内部 card.border/card.color ⇒ 视觉不变；autoHeight:true 让高度按内容自撑，
// 替代原 implicitHeight: col.implicitHeight＋spacing.xl 的手算公式（消费方
// AppsPage:454 读的正是 implicitHeight，语义等价）。
Components.AppCard {
    id: section

    required property string tool
    required property string appId

    readonly property color borderColor: Fluent.Enums.stateColor.borderLight

    autoHeight: true
    color: "transparent"
    border.width: 1
    border.color: borderColor
    Layout.fillWidth: true

    ColumnLayout {
        id: col
        anchors.fill: parent
        // 边距交由 AppCard 的 contentPadding（默认 spacing.l，Card.qml:26）承担；
        // 原手算 anchors.margins: spacing.l 与之等值 ⇒ 视觉不变。

        spacing: Fluent.Enums.spacing.s

        // ---------- 状态 ----------
        property var overview: null        // ToolInstallationOverview | null（null＝未知/失败）
        property var policy: null          // PreferredToolInstallation | null
        // ⚠ 形状是**按工具名的映射**：applyProgress(prev, payload, now) 返回
        // {<tool>: {stage, startedAt, line?}}（cliInstall.js:240-258；上游同形
        // useToolManagement.ts:279 的 toolProgress: Map<ToolName, ToolProgress>）。
        // v1200 真机修复前这里被当单个对象读 .stage/.startedAt ⇒ undefined。
        property var progress: null        // {<tool>: ToolProgress} | null
        property bool busy: false
        property bool loaded: false
        property string loadError: ""
        property int _loadSeq: 0

        // ---- V1.3 K2：版本探测与两条联网命令的独立加载态 ----
        // 指挥官要求「两条联网命令必须有加载态，失败不打挂整个面板」——故版本探测失败
        // 只清 versionError 并显示一行提示，overview/policy 照常渲染。
        property var versions: null              // ToolVersion[] | null
        property bool versionsLoading: false
        property string versionsError: ""
        property int _versionsSeq: 0

        property var updates: null               // ToolInstallationUpdate[] | null
        property bool updatesLoading: false
        property string updatesError: ""
        property int _updatesSeq: 0

        // V1.3 K2 返工②再对齐：升级判定用**点升级那一刻现取**的
        // probe_tool_installations（上游 settings.ts:408-409「诊断按钮、升级前确认、
        // 升级后补诊共用此命令」；useToolManagement.ts:1979-1984 传
        // (unplannedTools,false,undefined,true)）。面板加载时的
        // get_tool_installation_reports 曾于 K2 返工②整组删除（confirmDecision /
        // unmanaged 门控都只服务升级判定）。2026-12-26 指挥官验收派单曾要求按上游
        // mount/force 语义接回；查证上游三处消费在本端均有等价数据源（①installs→
        // overview.installs ②unmanaged→probe 报告 ③desktopCli 分支本端无该路径）
        // ⇒ 接回即重复拉取（只存不读的死数据），当日撤销并改判 UI_COVERAGE B 类，
        // 逐条对照见 docs/UI_COVERAGE.md settings/apps 条目。
        property var _upgradeProbe: null        // ToolInstallationReport[] | null（本次点击的探测结果）
        property bool probing: false
        property int _probeSeq: 0


        // 升级／卸载确认流程的中间态
        // （upgradeModel 是只读绑定，声明在下方 loadUpdates 之后）
        property bool upgrading: false
        property var uninstallCandidates: null   // CliInstall.buildUninstallCandidates 结果
        property string pendingUninstallPath: ""

        readonly property var cardModel:
            CliInstall.buildCardModel(col.overview, col.policy)

        // ---------- 进度事件订阅 ----------
        // 与 sessions 页 session-index-status 同一套写法（SessionsPage.qml:177-189）：
        // onCompleted 订阅、onDestruction 解绑。事件收不到时退化为纯忙态转圈——
        // headless 下 emit_event 改造完成前必然收不到（README「阻塞点」）。
        property var _offProgress: null

        Component.onCompleted: {
            col._offProgress = Api.onEvent("tool-lifecycle-progress",
                                               col._onProgressEvent);
            col.load();
            // V1.3 K2：版本与更新检查也是首屏取数（两条各自独立加载态）。
            col.checkUpdates();
        }

        Component.onDestruction: {
            if (col._offProgress) {
                col._offProgress();
                col._offProgress = null;
            }
        }

        // 事件只影响本工具（payload.tools 是本次操作涉及的工具列表）。三个分支都走
        // 同一个 applyProgress，差别在传进去的旧值：queued 丢掉整条进度（上游
        // useToolManagement.ts:349-350 delete），running/output 在既有进度上改。
        function _onProgressEvent(payload) {
            if (!payload || !Array.isArray(payload.tools)) return;
            if (payload.tools.indexOf(section.tool) === -1) return;
            var now = Date.now();
            col.busy = true;
            col.progress = (String(payload.stage) === "queued")
                ? CliInstall.applyProgress({}, payload, now)
                : CliInstall.applyProgress(col.progress, payload, now);
        }

        // ---------- 取数 ----------
        function load() {
            col.loaded = false;
            col.loadError = "";
            var seq = ++col._loadSeq;
            Api.invoke("list_tool_installations", { tools: [section.tool] })
                .then(function (list) {
                    if (seq !== col._loadSeq) return;   // 乱序回包丢弃
                    var entry = Array.isArray(list) ? list[0] : null;
                    col.overview = (entry && entry.tool === section.tool) ? entry : null;
                    col.loaded = true;
                    col.loadPolicy();
                })
                .catch(function (e) {
                    if (seq !== col._loadSeq) return;
                    col.loaded = true;
                    col.loadError = e && e.message ? e.message : String(e);
                });
        }

        function loadPolicy() {
            // 不支持 CLI 偏好的工具（非白名单 10 个）不必发问（上游 preferredEnabled，
            // AppsPage.tsx:1198-1199）；WSL 工具同样跳过。
            if (!CliInstall.supportsPreference(section.tool)) return;
            if (col.overview && col.overview.is_wsl === true) return;
            Api.invoke("get_preferred_tool_installation", { tool: section.tool })
                .then(function (policy) { col.policy = policy || null; })
                .catch(function () { col.policy = null; });
        }

        // ---------- 首选切换 / 启用禁用 ----------
        // 写 set_preferred_tool_installation。path=null ⇒ 取消显式首选（回到自动）；
        // enabled=true ⇒ 把该处从 disabled_paths 里拿掉。
        function selectPreferred(path, enabled) {
            var args = { tool: section.tool, path: path };
            if (enabled === true) args.enabled = true;
            Api.invoke("set_preferred_tool_installation", args)
                .then(function (policy) {
                    col.policy = policy || null;
                    col.load();
                })
                .catch(function (e) {
                    notify("error", "设置 CLI 首选失败",
                           e && e.message ? e.message : String(e));
                });
        }

        // ==================== V1.3 K2：版本探测与更新检查 ====================
        // 两条都是联网/子进程命令，各自独立加载态与错误——失败只清自己的数据并显示
        // 一行提示，不打挂整个面板（overview/policy 照常渲染）。乱序回包用各自的
        // seq 丢弃，与 load() 同款手法。
        function loadVersions() {
            col.versionsLoading = true;
            col.versionsError = "";
            var seq = ++col._versionsSeq;
            Api.invoke("get_tool_versions", { tools: [section.tool] })
                .then(function (list) {
                    if (seq !== col._versionsSeq) return;
                    col.versions = Array.isArray(list) ? list : [];
                    col.versionsLoading = false;
                })
                .catch(function (e) {
                    if (seq !== col._versionsSeq) return;
                    col.versions = null;
                    col.versionsError = e && e.message ? e.message : String(e);
                    col.versionsLoading = false;
                });
        }

        function loadUpdates() {
            col.updatesLoading = true;
            col.updatesError = "";
            var seq = ++col._updatesSeq;
            Api.invoke("get_tool_installation_updates",
                       { tool: section.tool, include_latest: true })
                .then(function (list) {
                    if (seq !== col._updatesSeq) return;
                    col.updates = Array.isArray(list) ? list : [];
                    col.updatesLoading = false;
                })
                .catch(function (e) {
                    if (seq !== col._updatesSeq) return;
                    col.updates = null;
                    col.updatesError = e && e.message ? e.message : String(e);
                    col.updatesLoading = false;
                });
        }

        // 「检查更新」按钮：两条一起重取（报告判定已移到点升级时现取 probe）。
        // get_tool_installation_reports 不在此列：2026-12-26 曾按上游 mount/force
        // 语义接回一版（loadReports），当日查证上游三处消费在本端均已有等价数据源
        // （overview.installs／probe 的 unmanaged／无 desktop-cli 探测路径），属重复
        // 拉取 ⇒ 撤销（UI_COVERAGE 改判 B 类，逐条对照见 docs/UI_COVERAGE.md）。
        function checkUpdates() {
            loadVersions();
            loadUpdates();
        }

        /** 本工具在 get_tool_versions 里的那条记录（没有则 null）。 */
        function versionRecord() {
            var list = col.versions || [];
            for (var i = 0; i < list.length; ++i) {
                if (list[i] && list[i].name === section.tool) return list[i];
            }
            return null;
        }

        // Node 挡升级用的 gap：优先取「默认那处安装」上报的（上游 copyNodeGap
        // AppsPage.tsx:1331-1333），取不到回退工具级的 update_blocked_by_node。
        function _nodeGap() {
            var list = col.updates || [];
            for (var i = 0; i < list.length; ++i) {
                var item = list[i];
                if (!item || !item.installation) continue;
                if (item.installation.is_path_default === true
                    && item.update_blocked_by_node)
                    return item.update_blocked_by_node;
            }
            var rec = versionRecord();
            if (rec && rec.update_blocked_by_node) return rec.update_blocked_by_node;
            return null;
        }

        /** 被 Node 挡住的那个新版本号（提示文案要点名它）。 */
        function _blockedLatest() {
            var list = col.updates || [];
            for (var i = 0; i < list.length; ++i) {
                if (list[i] && list[i].update_blocked_by_node
                    && list[i].latest_version)
                    return String(list[i].latest_version);
            }
            var rec = versionRecord();
            return rec ? rec.latest_version : null;
        }

        /** 升级模型（有更新的那几处；不含是否确认的判断——见下）。 */
        readonly property var upgradeModel: CliInstall.buildUpdateModel(col.updates)

        // ---------- 升级确认流程 ----------
        // 触发条件＝**点升级那一刻现取** probe_tool_installations 返回的
        // report.needs_confirmation（上游 useToolManagement.ts:1979-1984 现取＋
        // :2102-2104 判定；settings.ts:408-409 注释「诊断按钮、升级前确认、升级后
        // 补诊共用此命令」——升级判定依据的必须是最新状态，不能用面板加载时缓存）。
        // 参数照 settings.ts:416-421 的键名与省略规则：{tools:[tool], includeLatest:true}
        // （false/undefined 的键不传）。eligibleReports 先排除 unmanaged
        // （:2097-2101）——CliInstall.needsConfirmationOf 已含该过滤。
        // **plan 与是否确认解耦**：无论弹不弹框，探测到的 plan 都照原样带回
        // （上游 :2109-2120 收集后 :2122-2131 直跑分支同款）。plan 原样回传不重新
        // 构造：后端 confirmed_update/update_plan 是执行时在锁下重新校验的预览
        // （INVENTORY 第二十批节明写 Display-only）。
        readonly property var confirmDecision:
            CliInstall.needsConfirmationOf(col._upgradeProbe, section.tool)

        function requestUpgrade() {
            col.probing = true;
            col.upgrading = true;
            col.progress = null;
            var seq = ++col._probeSeq;
            Api.invoke("probe_tool_installations",
                       { tools: [section.tool], includeLatest: true })
                .then(function (list) {
                    if (seq !== col._probeSeq) return;   // 乱序回包丢弃
                    col.probing = false;
                    var reports = Array.isArray(list) ? list : [];
                    col._upgradeProbe = reports;
                    // unmanaged：上游 runnableTools 把这类工具滤掉（:2086-2092），
                    // 单工具卡等价于提示后不执行、不弹框。
                    var decision = CliInstall.needsConfirmationOf(reports, section.tool);
                    if (decision.unmanaged) {
                        toast.show("settings.toolUpgradeUnmanagedTitle",
                                   _unmanagedDetail(decision.report), "warning");
                        return;
                    }
                    if (decision.needsConfirmation)
                        upgradeDialog.open();      // 确认后 onConfirmed → runUpdate(plan)
                    else
                        runUpdate(col._firstUpgradePlan());  // 有 plan 也照带
                })
                .catch(function (error) {
                    if (seq !== col._probeSeq) return;
                    col.probing = false;
                    col.upgrading = false;
                    // 降级照上游单工具非批量那一支（useToolManagement.ts:2004-2020）：
                    // 多处安装 ⇒ 不敢猜，toast toolDiagnoseFailed 并止步；
                    // 单处或无 ⇒ **不弹任何提示**，直接不带 plan 执行 update
                    // （上游 hasMultipleCopies 为假的那一支没有 toast）。
                    if (_cachedCopiesCount() > 1) {
                        toast.show("settings.toolDiagnoseFailed",
                                   String(error && error.message ? error.message : error),
                                   "warning");
                        return;
                    }
                    runUpdate(null);
                });
        }

        // 降级分支的「多处安装」判据（上游 :2008-2010 installReports[tool].installs.length>1）：
        // 本端缓存已删，改用 updates 里的处数（get_tool_installation_updates 逐处一行，
        // 同一时刻的语义等价物）；拿不到按 1 处理。
        function _cachedCopiesCount() {
            var list = col.updates || [];
            return Array.isArray(list) ? list.length : 0;
        }

        function _unmanagedDetail(report) {
            var installs = (report && report.installs) || [];
            var fallback = installs.find
                ? installs.find(function (i) { return i && i.is_path_default === true; })
                : null;
            var def = fallback || (installs.length ? installs[0] : null);
            if (def && def.source === "desktop")
                return Theme.I18n.tr("settings.toolUpgradeDesktopManagedDetail", "");
            return Theme.I18n.fmt("settings.toolUpgradeUnmanagedDetail",
                { tool: section.tool, path: (def && def.path) || "" });
        }

        function runUpdate(plan) {
            var args = { tools: [section.tool], action: "update" };
            if (plan) args.update_plan = plan;
            Api.invoke("run_tool_lifecycle_action", args)
                .then(function () {
                    col.upgrading = false;
                    col.progress = null;
                    col.load();
                    col.checkUpdates();
                })
                .catch(function (e) {
                    col.upgrading = false;
                    col.progress = null;
                    col._lifecycleError("升级", e);
                });
        }

        // ---------- 卸载候选（prepare_tool_uninstall，K2 批）----------
        function requestUninstall(path) {
            col.pendingUninstallPath = path;
            col.uninstallCandidates = null;
            uninstallDialog.open();       // 先开对话框显示「正在检查安装…」占位
            Api.invoke("prepare_tool_uninstall", { tool: section.tool })
                .then(function (list) {
                    col.uninstallCandidates =
                        CliInstall.buildUninstallCandidates(list);
                    col._autoPickIfSingle();
                })
                .catch(function (e) {
                    // prepare 失败 ⇒ 退回 K 批行为：无候选可选，用户仍可确认卸载
                    // （不带 plan 的那条路径），错误以 warning 呈现不打挂流程。
                    col.uninstallCandidates = { selectable: [], manualOnly: [] };
                    notify("warning",
                           Theme.I18n.tr("settings.toolUninstallFailed", "卸载"),
                           e && e.message ? e.message : String(e));
                });
        }

        function runUninstall(plan) {
            col.busy = true;
            col.progress = null;
            var args = { tools: [section.tool], action: "uninstall" };
            if (plan) args.uninstall_plan = plan;   // 选定候选的 plan，原样回传
            Api.invoke("run_tool_lifecycle_action", args)
                .then(function () {
                    col.busy = false;
                    col.progress = null;
                    col.load();
                    col.checkUpdates();
                })
                .catch(function (e) {
                    col.busy = false;
                    col.progress = null;
                    col._lifecycleError("卸载", e);
                });
        }

        // 两条动作共用的失败分流（TOOL_ACTION_IN_PROGRESS → info；AppsPage.tsx:344-350）。
        function _lifecycleError(actionLabel, e) {
            var detail = e && e.message ? e.message : String(e);
            if (detail === "TOOL_ACTION_IN_PROGRESS")
                notify("info", "应用操作仍在进行中",
                       Theme.I18n.fmt("settings.toolActionInProgressDetail",
                                      { tool: CliInstall.toolDisplayName(section.tool) }));
            else
                notify("error", actionLabel + "命令执行失败", detail);
        }


        function notify(severity, title, message) {
            toast.show(title, message, severity);
        }

        Components.Toast { id: toast }

        // ==================== V1.3 K2：升级确认弹窗 ====================
        // 上游 ToolUpgradeConfirmDialog（键 settings.toolUpgradeConfirm*）。本端
        // Components.ConfirmDialog 只有单条 message，故把「逐处安装 ＋ 版本变化」
        // 拼进正文多行文本；plan 原样回传（不自行拼串）。
        Components.ConfirmDialog {
            id: upgradeDialog
            title: Theme.I18n.tr("settings.toolUpgradeConfirmTitle", "确认升级位置")
            message: (Theme.I18n.tr("settings.toolUpgradeConfirmHint", "") + "\n"
                      + CliInstall.upgradeDetailLines(col.upgradeModel).join("\n"))
            confirmText: Theme.I18n.tr("settings.toolUpgradeConfirmBtn", "确认升级")
            level: Fluent.Enums.statusLevel.info
            // 有多处可升级且都带 plan 时无法一次选一处 → 取第一处的 plan 回传
            // （上游批量升级本就是逐个工具调用，useToolManagement.ts:1307-1310
            // 「每个工具独立调用后端」；本面板一个工具一张卡，故最多一处待确认）。
            onConfirmed: col.runUpdate(col._firstUpgradePlan())
        }

        function _firstUpgradePlan() {
            var list = col.upgradeModel ? col.upgradeModel.updates : [];
            for (var i = 0; i < list.length; ++i) {
                if (list[i].plan !== null) return list[i].plan;
            }
            return null;
        }

        // ==================== V1.3 K2：卸载确认弹窗（含候选选择）====================
        // K 批只有一个「确认卸载」按钮；K2 批改为先列出 prepare_tool_uninstall 的候选
        // （能自动卸载的可选、需手动的禁用并给原因），选定后把那处的 plan 原样回传。
        // prepare 失败或无候选时退回 K 批行为（不带 plan 直接确认）。
        Components.ConfirmDialog {
            id: uninstallDialog
            title: Theme.I18n.fmt("settings.toolUninstallConfirmTitle",
                                  { tool: CliInstall.toolDisplayName(section.tool) })
            // ⚠ v1200 真机修复：对话框的内容/绑定作用域不是 section 根，函数与属性
            // 必须带 col. 限定——原先裸调 uninstallMessageText()/selectedCandidate()/
            // planOfSelected() 运行期报 not defined。
            message: col.uninstallMessageText()
            confirmText: Theme.I18n.tr("settings.toolUninstall", "卸载")
            level: Fluent.Enums.statusLevel.error
            // 只在「候选已知且选了一处」或「根本拿不到候选（退回 K 批路径）」时可确认。
            enabled: col.selectedCandidate() !== null
                     || col.uninstallCandidates === null
            onConfirmed: col.runUninstall(col.planOfSelected())

            // 候选选择条：每处可卸载的安装一个按钮，点中选中的那处。
            // 放进对话框体内——DialogBoxCore 有 `default property alias bodyContent`
            // （:36），子元素会进 bodyLayout 而非落在对话框外。
        // 为什么不用下拉：本组件只有单条 message 文本、没有内容插槽
        // （components/ConfirmDialog.qml 契约 :1-24 只有 message/confirmText/level），
        // 而上游 ToolUninstallConfirmDialog 是一整块可交互面板。用一排按钮承载是
        // 在既有约束下改动最小的做法——候选通常一到两处。
            RowLayout {
                    id: candidateRow
                    visible: col.uninstallCandidates !== null
                             && (col.uninstallCandidates.selectable || []).length > 0
                    spacing: Fluent.Enums.spacing.s
                    Layout.fillWidth: true

                    Fluent.Label {
                    text: Theme.I18n.tr("settings.toolUninstallChooseInstall", "要卸载的安装")
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.textColor.secondary
                }

                Repeater {
                    model: col.uninstallCandidates !== null
                           ? (col.uninstallCandidates.selectable || []) : []
                    delegate: Components.AppButton {
                        required property int index
                        required property var modelData

                        // 选中的那处加前缀标记；文本里带来源与路径以区分同工具的多处安装
                        text: (col._uninstallPick === index ? "▶ " : "")
                              + String(modelData.sourceLabel)
                              + " " + String(modelData.path).split(/[\\/]/).pop()
                        style: col._uninstallPick === index
                               ? Fluent.Enums.button.style_primary
                               : Fluent.Enums.button.style_transparent
                        onClicked: col.pickUninstall(index)
                    }
                }
            }
        }

        // 选中项（用户在对话框里点的第几个候选）；null＝未选或无候选可选
        property int _uninstallPick: -1

        function selectedCandidate() {
            var c = col.uninstallCandidates;
            if (!c || col._uninstallPick < 0) return null;
            var list = c.selectable || [];
            return col._uninstallPick < list.length ? list[col._uninstallPick] : null;
        }

        // 选中候选的 plan（原样回传给 run_tool_lifecycle_action.uninstall_plan）。
        function planOfSelected() {
            var c = col.selectedCandidate();
            return c ? c.plan : null;
        }

        // 正文：正在检查 → 候选清单（可选/需手动分组）→ 无候选时的兜底说明。
        function uninstallMessageText() {
            var c = col.uninstallCandidates;
            if (c === null)
                return Theme.I18n.tr("settings.toolUninstallPreparing", "正在检查安装…");
            var lines = [Theme.I18n.tr("settings.toolUninstallChooseInstall", "要卸载的安装")]
            var sel = c.selectable || []
            for (var i = 0; i < sel.length; ++i)
                lines.push((i === col._uninstallPick ? "▶ " : "　 ")
                           + sel[i].sourceLabel + "  " + sel[i].path
                           + (sel[i].isDefault ? "（默认）" : ""))
            var man = c.manualOnly || []
            for (var j = 0; j < man.length; ++j)
                lines.push("　 " + man[j].sourceLabel + "  " + man[j].path
                           + "  — " + (man[j].unavailableReason !== ""
                                       ? man[j].unavailableReason
                                       : Theme.I18n.tr("settings.toolUninstallManualRequired",
                                                       "需手动卸载")))
            if (sel.length === 0)
                lines.push(Theme.I18n.tr("settings.toolUninstallManualRequired",
                                         "无法自动卸载，请手动卸载此应用。"))
            // 重新安装的提示（Grok npm 模式那份删了还会被装回来）
            if (col.selectedCandidate() !== null
                && col.selectedCandidate().reinstalledByUpdater)
                lines.push(Theme.I18n.fmt("settings.toolUninstallReinstalledByUpdater",
                    { tool: CliInstall.toolDisplayName(section.tool) }))
            return lines.join("\n")
        }

        function pickUninstall(index) {
            col._uninstallPick = index;
            // 打开对话框时若恰好只有一处可卸载，直接替用户选好（省一次点击）；
            // 多处时留给用户点选——上游同样是让用户挑那一处。
        }

        // 对话框打开时自动选中：只有一处可选就替用户选好。由 requestUninstall 在
        // prepare 回来后调用（此处不绑 onOpened——ConfirmDialog 未暴露该信号）。
        /** 映射里是否有别的工具正在 running（本卡「排队中」的判据，见调用处注释）。 */
        function _someoneRunning() {
            var m = col.progress;
            if (!m || typeof m !== "object") return false;
            for (var k in m) {
                if (!Object.prototype.hasOwnProperty.call(m, k)) continue;
                if (m[k] && m[k].stage === "running") return true;
            }
            return false;
        }

        /** 本工具的进度对象（无则 null）。progress 是按工具名的映射，见其声明注释。 */
        function myProgress() {
            var m = col.progress;
            if (!m || typeof m !== "object") return null;
            var p = m[section.tool];
            return (p && typeof p === "object") ? p : null;
        }

        function _autoPickIfSingle() {
            var c = col.uninstallCandidates;
            if (!c) return;
            var list = c.selectable || [];
            col._uninstallPick = (list.length === 1) ? 0 : -1;
        }

        // ---------- 头部 ----------
        RowLayout {
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.s

            Fluent.Label {
                text: CliInstall.toolDisplayName(section.tool)
                font.pixelSize: Fluent.Enums.typography.subtitle
                font.bold: true
            }

            Item { Layout.fillWidth: true }

            Fluent.Button {
                text: Theme.I18n.common.refresh
                style: Fluent.Enums.button.style_transparent
                enabled: !col.busy
                onClicked: col.load()
            }

            // V1.3 K2：「检查更新」（上游 appsPage.checkUpdates）。两条联网命令
            // 一起重取；在途时禁用并显示加载态文案。
            Fluent.Button {
                text: Theme.I18n.tr("appsPage.checkUpdates", "检查更新")
                style: Fluent.Enums.button.style_transparent
                enabled: !col.busy && !col.versionsLoading && !col.updatesLoading
                onClicked: col.checkUpdates()
            }

            Fluent.ProgressRing {
                visible: col.versionsLoading || col.updatesLoading
                indeterminate: true
                Layout.preferredWidth: 14
                Layout.preferredHeight: 14
            }
        }

        // 进度行：排队中／已用时间＋最新一行输出（AppsPage.tsx:1686-1700）。
        // 事件收不到时只剩转圈＝退化忙态，与上游 isPending 期观感一致。
        RowLayout {
            id: progressRow
            visible: col.busy
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true

            Fluent.ProgressRing {
                visible: col.myProgress() === null
                indeterminate: true
                Layout.preferredWidth: 16
                Layout.preferredHeight: 16
            }

            Fluent.Label {
                // 上游 ToolProgress 有 {stage:"queued"} 一档，但本端 applyProgress 的
                // queued 分支是 **delete**（cliInstall.js:250-251）——表里根本没有该档，
                // 照抄 stage==="queued" 会让这条永不显示。改为等价判定：本工具无条目、
                // 而映射里存在正在 running 的别的工具 ⇒ 它在排队。
                visible: col.myProgress() === null && col._someoneRunning()
                text: Theme.I18n.tr("appsPage.toolQueued", "排队中，等前一个应用完成")
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }

            Fluent.Label {
                readonly property var prog: col.myProgress()
                visible: prog !== null && prog.stage === "running"
                // ⚠ visible 挡不住 text 绑定求值（同 AppsPage st 那处）——判空必须
                // 写在 text 内部，否则 prog 为 null 时读 .startedAt 抛 TypeError。
                text: (prog === null || prog.startedAt === undefined) ? ""
                      : CliInstall.elapsedLabel(prog.startedAt, Date.now())
                font.pixelSize: Fluent.Enums.typography.captionCompact
                font.family: Fluent.Enums.fontMonospace
                customTextColor: Fluent.Enums.secondaryForeground
            }

            Fluent.Label {
                readonly property var prog: col.myProgress()
                visible: prog !== null && prog.stage === "running"
                         && (prog.line !== undefined && prog.line !== "")
                text: (prog === null || prog.line === undefined) ? ""
                      : String(prog.line)
                elide: Text.ElideRight
                Layout.fillWidth: true
                font.pixelSize: Fluent.Enums.typography.captionCompact
                font.family: Fluent.Enums.fontMonospace
                customTextColor: Fluent.Enums.secondaryForeground
            }
        }

        // PKG-apps（缺陷 G 遗留项）：手拼红字 Label → Components.AppErrorNotice。
        // 文案与可见性条件逐字不变；serde 原文（col.loadError）留作 message 主体
        // （它就是「参数解析失败: ...」那句话本身），原本无重试按钮 ⇒ 不传 retryText。
        Components.AppErrorNotice {
            visible: col.loadError !== ""
            Layout.fillWidth: true
            // 审计①：loadError 源自 catch(e).message（:146）⇒ 机器原文，拆 detail。
            message: "读取安装列表失败"
            detail: col.loadError
        }

        // ==================== V1.3 K2：版本信息与三种提示 ====================
        // ① 当前版本／有新版本（appsPage.columnVersion ＋ .newVersion）
        // ② --version 报错或装了跑不起来（installed_but_broken →
        //    settings.toolActionInstalledNotRunnable）
        // ③ Node 版本不够挡住升级（appsPage.updateNeedsNode）——此时不给升级入口
        RowLayout {
            id: versionRow
            visible: col.versionRecord() !== null
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true

            Fluent.Label {
                readonly property var rec: col.versionRecord()
                visible: rec !== null && (rec.version || "") !== ""
                text: Theme.I18n.tr("appsPage.columnVersion", "版本") + " "
                      + (rec !== null ? String(rec.version) : "")
                font.pixelSize: Fluent.Enums.typography.captionCompact
                font.family: Fluent.Enums.fontMonospace
                customTextColor: Fluent.Enums.textColor.secondary
            }

            Fluent.Label {
                readonly property var rec: col.versionRecord()
                visible: rec !== null
                         && CliInstall.hasUpdate(rec.version, rec.latest_version)
                text: Theme.I18n.fmt("appsPage.newVersion",
                    { version: String(rec ? rec.latest_version : "") })
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.accentColor
            }
        }

        // ② 已安装但当前环境无法运行
        Fluent.Label {
            readonly property var rec: col.versionRecord()
            visible: rec !== null && rec.installed_but_broken === true
            text: Theme.I18n.tr("settings.toolActionInstalledNotRunnable",
                                "已安装，但当前环境无法运行，请检查")
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.statusLevel
                             .getColorByLevel(Fluent.Enums.statusLevel.warning)
        }

        // ③ Node 版本不够（优先用「默认那处安装」上报的 gap——上游 copyNodeGap
        //    AppsPage.tsx:1331-1333；取不到再用工具级的那份）
        Fluent.Label {
            readonly property var gap: col._nodeGap()
            visible: gap !== null
            text: {
                if (gap === null) return "";
                var msg = CliInstall.nodeGapMessage(gap, col._blockedLatest());
                return Theme.I18n.fmt(msg.key, msg.vars);
            }
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.statusLevel
                             .getColorByLevel(Fluent.Enums.statusLevel.warning)
        }

        // 两条联网命令各自的失败提示（不打挂面板：只有这一行变化）
        // PKG-apps（缺陷 G 遗留项②）：i18n 提示句进 message、serde 原文进 detail
        // 可展开区。可见性条件与两段文案逐字不变；原本无重试按钮 ⇒ 不传 retryText。
        Components.AppErrorNotice {
            visible: col.versionsError !== ""
            Layout.fillWidth: true
            message: Theme.I18n.tr("settings.checkUpdateFailed", "检查更新失败，请稍后重试。")
            detail: col.versionsError
        }
        // PKG-apps（缺陷 G 遗留项③）：同 versionsError——提示句进 message、
        // serde 原文进 detail。可见性与文案逐字不变；原本无重试 ⇒ 不加。
        Components.AppErrorNotice {
            visible: col.updatesError !== ""
            Layout.fillWidth: true
            message: Theme.I18n.tr("settings.checkUpdateFailed", "检查更新失败，请稍后重试。")
            detail: col.updatesError
        }

        // reportsError 行随 loadReports 一并删除（K2 返工②：面板加载不再取报告，
        // probe 失败走 toast＋降级，不留常驻错误行——上游该分支也只有 toast）。

        // 升级入口：有可自动升级的处才出现。被 Node 挡住的处在按钮文案里说明（下方）。
        Components.AppButton {
            // 三道门：①被 Node 挡住不给升；②最近一次 probe 说这处是 unmanaged
            // （默认安装认不出渠道）也不给——上游 runnableTools 会把这类工具滤掉
            // （:2086-2092），本面板一工具一卡故等价于隐藏按钮；③两条取数或在途
            // probe 任一未完成时先不显示。
            readonly property var blocked: col._nodeGap()
            visible: blocked === null && col.upgradeModel.updates.length > 0
                     && !col.confirmDecision.unmanaged
                     && !col.versionsLoading && !col.updatesLoading
                     && !col.probing
            text: Theme.I18n.tr("settings.toolUpdate", "升级")
            enabled: !col.busy && !col.upgrading
            onClicked: col.requestUpgrade()
        }

        // 未装（或探测尚未回来）时的空态。list_tool_installations 的语义是「只定位、
        // 不跑命令」（misc.rs:2834-2836），installs 为空即本机没有可命中的入口。
        Fluent.Label {
            visible: col.loaded && col.loadError === ""
                     && col.cardModel.rows.length === 0
            text: "未检测到命令行安装。"
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // 「使用版本」下拉（上游 versionSelector，AppsPage.tsx:1545-1607）
        RowLayout {
            id: selectorRow
            visible: col.cardModel.showSelector
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true

            Fluent.Label {
                text: Theme.I18n.tr("appsPage.cliVersionChoice", "使用版本")
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }

            Fluent.ComboBox {
                id: preferenceCombo
                readonly property var options: col.cardModel.options
                model: preferenceCombo.options.map(function (option) {
                    return { text: option.text, enabled: option.enabled };
                })
                Layout.preferredWidth: 160
                enabled: !col.busy
                currentIndex: preferenceCombo.indexOfValue(selectedOptionValue)
                onActivated: function (index) {
                    var option = preferenceCombo.options[index];
                    if (!option) return;
                    // 「自动」→ path: null；"bundled" → 内置版；其余为具体路径。
                    col.selectPreferred(option.value, false);
                }

                function indexOfValue(value) {
                    for (var i = 0; i < preferenceCombo.options.length; ++i)
                        if (preferenceCombo.options[i].value === value) return i;
                    return -1;
                }

                readonly property string selectedOptionValue: {
                    if (!col.policy) return null;
                    var value = col.policy.path;
                    return (value === undefined || value === null) ? null : String(value);
                }
            }
        }

        Fluent.Label {
            visible: col.cardModel.note !== ""
            text: col.cardModel.note
            wrapMode: Text.WordWrap
            Layout.fillWidth: true
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
        }

        // ---------- 安装行 ----------
        Repeater {
            model: col.cardModel.rows

            delegate: RowLayout {
                id: installRow
                required property int index
                required property var modelData

                readonly property var row: col.cardModel.rows[index]

                Layout.fillWidth: true
                spacing: Fluent.Enums.spacing.s

                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 2

                    RowLayout {
                        spacing: Fluent.Enums.spacing.s

                        // 来源徽章（上游 ToolInstallRow.tsx:52-63 的 rounded bg-surface 块）
                        // card-exempt: small 圆角小徽章，非卡片容器（Tag 的形态是色点＋文字，
                        // 此处是等宽字体的来源串块，换控件即改视觉 ⇒ 红线 22 保留）
                        Rectangle {
                            radius: Fluent.Enums.radius.small   // card-exempt: 见上
                            color: Fluent.Enums.stateColor.bgMedium
                            implicitWidth: sourceText.implicitWidth + Fluent.Enums.spacing.m
                            implicitHeight: sourceText.implicitHeight + 4
                            Fluent.Label {
                                id: sourceText
                                anchors.centerIn: parent
                                text: installRow.row.sourceLabel
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                font.family: Fluent.Enums.fontMonospace
                                customTextColor: Fluent.Enums.secondaryForeground
                            }
                        }

                        Fluent.Label {
                            visible: installRow.row.isDefault
                            text: "默认"
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.accentColor
                        }

                        Fluent.Label {
                            visible: installRow.row.isPreferred
                            text: Theme.I18n.tr("appsPage.cliPreferred", "默认")
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.accentColor
                        }

                        Fluent.Label {
                            visible: installRow.row.isDisabled
                            text: Theme.I18n.tr("appsPage.cliDisabled", "已禁用")
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.statusLevel
                                             .getColorByLevel(Fluent.Enums.statusLevel.warning)
                        }
                    }

                    // 完整路径（等宽，可换行——上游 break-all whitespace-normal，:1998-2000）
                    Fluent.Label {
                        text: installRow.row.path
                        wrapMode: Text.WrapAnywhere
                        Layout.fillWidth: true
                        font.pixelSize: Fluent.Enums.typography.captionCompact
                        font.family: Fluent.Enums.fontMonospace
                        customTextColor: Fluent.Enums.tertiaryForeground
                    }
                }

                // 被禁用的那处给「启用 CLI」（AppsPage.tsx:2054-2068）
                Fluent.Button {
                    visible: installRow.row.isDisabled && col.cardModel.supported
                    text: Theme.I18n.tr("appsPage.cliEnable", "启用 CLI")
                    style: Fluent.Enums.button.style_transparent
                    enabled: !col.busy
                    onClicked: col.selectPreferred(installRow.row.path, true)
                }

                // 桌面/官方自带那两处不给卸载（AppsPage.tsx:2070-2080）
                Fluent.Button {
                    visible: installRow.row.canUninstall
                    text: Theme.I18n.tr("settings.toolUninstall", "卸载")
                    style: Fluent.Enums.button.style_transparent
                    enabled: !col.busy
                    onClicked: col.requestUninstall(installRow.row.path)
                }
            }
        }

        Fluent.Label {
            visible: col.loaded && col.loadError === ""
                     && col.cardModel.rows.length > 0
                     && col.cardModel.rows.length === 1
                     && !col.cardModel.showSelector
            text: "只有一处安装，无需选择版本。"
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
        }
    }
}