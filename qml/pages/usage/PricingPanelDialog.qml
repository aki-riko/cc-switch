// PricingPanelDialog — 模型定价二级面板（上游 PricingConfigPanel.tsx 的本端等价物）。
//
// 形态与出处（指挥官 2026-12-26 批准）：
//   上游 UsageDashboard.tsx:1027-1033＝FullScreenPanel 二级页（「定价是二级页不是模态框」），
//   入口 UsageSettingsSheet.tsx:340-347「管理定价」。本端无设置抽屉 ⇒ 从 usage 页头按钮打开。
//   控件取 Fluent.MaskedDialog 全屏尺寸（PrismQML 无字面 FullScreenPanel；open()/overlayTarget
//   写法照同目录 RequestDetailDialog.qml:44-55 先例）。
//
// 承载内容（照上游 PricingConfigPanel.tsx 的结构）：
//   ① 顶部两块「设置」：计费来源分组摘要（BillingDefaultsRow :286 语义）＋自动同步开关行
//      （ModelsDevAutoSyncPanel :398 挂在本面板顶部）。**只读＋开关**：save_models_dev_sync_config
//      待 backend 会话补 reg! 后接线（见 _syncToggling 注释）。
//   ② 工具行：标题计数（tableTitle）＋单位说明＋搜索框（SearchField w-56＝224px）。
//   ③ 列表：前缀词边界搜索（filterPricingByPrefix/startsAtWordBoundary :76-107 逐字移植）
//      ＋客户端分页 20/页（TablePagination.tsx:143）＋空态两分支（:492-513）。
//   ④ 行内操作：编辑／删除（HoverTip aria 文案键 editAria/deleteAria）。删除必有确认框
//      （ConfirmDialog，文案键 deleteConfirmTitle/deleteConfirmDesc，confirmText 删除中 deleting）。
//
// ⚠ 命令注册状态（2026-12-26 核对 backend/src/host/mod.rs 全表）：
//   已注册：get_model_pricing / get_pricing_model_source / get_models_dev_sync_config /
//           open_app_config_folder（reg_sync!）。
//   **未注册（backend 会话补 reg! 中）**：update_model_pricing、delete_model_pricing、
//           set_pricing_model_source、save_models_dev_sync_config、sync_session_usage。
//   ⇒ 写路径调用会 reject「未注册的命令」——按项目先例（get_request_detail 的
//   「页面就绪等注册」交付式）照常接线上，reject 走 toast.error，不禁用按钮。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）；上限 800 对齐原 implicitHeight 封顶意图。
    body.width: Math.min(implicitWidth, 800)
    body.height: Math.min(implicitHeight, 720)

    // ==================== 公开契约 ====================
    signal closeRequested()
    signal dataChanged()          // 增删改成功后请宿主刷新 usage 页数据

    implicitWidth: _panelWidth
    implicitHeight: _panelHeight

    // ⚠ width/height **不得覆写**：OverlayDialogCore.qml:111-114 的 _fillOverlayHost()
    // 在每次 open() 时用普通绑定把 width/height 重设为父级（窗口 contentItem）尺寸，
    // 覆写会被静默冲掉；dialogBody 靠 anchors.centerIn 居中，不依赖外层尺寸。
    // 面板真实尺寸只由下面两个属性经 body 绑定表达。

    // 面板目标尺寸（v1214 出图缺陷 2 的修法，机制详见 rootCol 处注释）：
    // ① dialogBody 宽高是 MaskedDialog 内写死的绑定（MaskedDialog.qml:72-73，
    //    默认 320×200＝MetricsControlSize.js dialogDefault*），不读任何 implicit
    //    ⇒ 这里绑定驱动 control.body.width/height，打开后随内容高度自伸缩；
    // ② 本组件 implicitWidth/Height 仅作对外声明（宿主/冒烟读取的面板尺寸契约）。
    // 🔴 v1214-fix 第二轮（指挥官复验退回）：面板须「接近 overlay」——上游
    // FullScreenPanel.tsx:179-181 是 `inset-0 fixed` **铺满整个宿主**；本端 MaskedDialog
    // 的遮罩即宿主全屏 ⇒ 目标改为遮罩的 92%（宽/高两轴），不再取 min(内容高, …)。
    // 旧式「内容多高面板多高」有两处实测失败：①1280 档只露到「模型定价·257」行就截止
    // （rootCol.implicitHeight 在首帧尚未定型，且列表长高不回流面板）；②内容宽超出面板
    // 时整行被裁——1600 档「删除」按钮右半越界（列合计 678＋margins 超 752 可用宽）。
    readonly property real _panelMargin: Theme.Constants.spacing.l   // rootCol.anchors.margins 同源
    readonly property real _overlayFillRatio: 0.92                  // 冒烟断言口径＝遮罩的 90% 以上
    // ⚠ 基准取 **parent（＝遮罩宿主）的实际尺寸**，不取 Screen.desktopAvailable*：
    // 出图驱动用 host_window_resize 改窗口大小（host_window.cpp:109-121 走
    // QWindow::setGeometry），QScreen 的 desktopAvailableWidth/Height **不随窗口变**
    // ⇒ 1280 与 1600 两档实测面板都是 735×735（＝0.92×800，恒为开面板那一刻的屏值）。
    // parent 在 open() 时已被 _fillOverlayHost 绑成宿主尺寸，两档分别给出正确的覆盖范围。
    readonly property real _hostWidth: (parent && parent.width > 0) ? parent.width : 1280
    readonly property real _hostHeight: (parent && parent.height > 0) ? parent.height : 800
    readonly property real _panelWidth: _hostWidth * control._overlayFillRatio
    readonly property real _panelHeight: _hostHeight * control._overlayFillRatio
    // rootCol 的可用内宽（扣两侧 anchors.margins）＝表头与每一行共同的横向标尺。
    readonly property real _rootAvailWidth: Math.max(0, _panelWidth - _panelMargin * 2)

    // ==================== 表格几何（指挥官规则 33 后的重构）====================
    // 前两次修「表头与数据列错开」都在调 margin/fillWidth，两次都没修好 ⇒ 按指挥官
    // 第三轮指示换思路：**不再让两侧各自声明宽度**，改由一个函数一次算出全部列宽，
    // 表头和每一行都用同一个数组的 Repeater ＋显式 width ⇒ 结构上必然同源。
    //
    // 列宽分配（上游 PricingConfigPanel.tsx:490-506 六列；第 0 列是双行模型名列）：
    //   · 固定列：四个金额列＋操作列，各取 _columns[].fixedWidth；
    //   · 弹性列：第 0 列吃掉剩余宽度 ⇒ 面板变宽时只有它伸缩，其余列位置不动，
    //     表头与行因此永远逐列重合。
    // ⚠ 依赖声明顺序：_rootAvailWidth / _tableGapTotal 必须在本属性之前声明
    // （check-decl-order 门禁会拦倒序引用）。
    // 操作列所需宽度＝两枚 Button 的最小宽之和 ＋ 其间距（xs）＋ 右侧呼吸余量。
    // ⚠ 必须定义在 _columns **之前**：check-decl-order 门禁要求引用先于被引者声明。
    // 🔴 余量的来历（用户 2026-12-26 指示「放宽到 8px」）：只按两按钮实需算宽时，
    // 删除按钮的右描边距面板白区右缘只有 3px（v1217 实测 1224 vs 1227），观感贴边。
    // ⚠ 加宽列宽**并不会**把按钮往左推——实测 m(8)→xl(16) 两档按钮位置一动不动
    // （v1218 vs v1218b：右描边恒在 1224／1531）。机制：操作列的 RowLayout 没有
    // horizontalItemAlignment ⇒ 子项默认居中于该列，列变宽只是把这对按钮整体
    // **居中漂移**，右缘始终停在同一处。真正的余量由下面的 rightPadding 给出。
    readonly property int _actionColSlack: Theme.Constants.spacing.m
    readonly property int _actionColWidth: Fluent.Enums.controlSize.buttonMinWidth * 2
                                           + Theme.Constants.spacing.xs
                                           + _actionColSlack
    readonly property int _tableGapTotal: Theme.Constants.spacing.m * (_columns.length - 1)
    readonly property var _cols: {
        var cols = control._columns;
        var fixedSum = 0;
        for (var i = 1; i < cols.length; i++) fixedSum += cols[i].fixedWidth;
        var avail = control._rootAvailWidth - control._tableGapTotal;
        // 第 0 列吃剩余宽度（面板变宽只有它伸缩，其余列位置不动 ⇒ 表头与行恒同列）。
        var flex = Math.max(cols[0].fixedWidth, avail - fixedSum);
        var out = [{ w: flex, headAlign: Text.AlignLeft }];
        for (var j = 1; j < cols.length; j++)
            out.push({ w: cols[j].fixedWidth, headAlign: Text.AlignRight });
        return out;
    }

    // 行卡内可用宽＝面板可用宽（rootCol 内容宽）。行卡的 preferredWidth 另加两侧
    // contentPadding，使 contentLoader 的内缩（Card.qml:262-264）恰好抵掉。
    readonly property real _rowInnerWidth: control._rootAvailWidth

    // body 只覆写 width/height：anchors.centerIn 留在 MaskedDialog 自己的绑定上
    // （_prepareOpen :35-37 每次打开重挂），内容根 rootCol 再 anchors.fill: parent。
    // ⚠ 必须是**持续绑定**而不是一次性赋值：①只挂 onVisibleChanged 时首帧布局未定型
    // ⇒ body 停在 dialogDefault*（320×200），即第一轮出图的白块；②_fillOverlayHost
    // 会在 open() 里重挂本组件宽高，一次性赋值会被后续重排冲掉。Qt.binding 让 body
    // 宽高始终跟随上面两个属性 ⇒ 首帧竞态与窗口缩放都自纠正。
    function _applyBodySize() {
        if (!control.body) return;
        control.body.width = Qt.binding(function () { return control._panelWidth; });
        control.body.height = Qt.binding(function () { return control._panelHeight; });
    }
    onVisibleChanged: { if (visible) control._applyBodySize(); }
    onWidthChanged: control._applyBodySize()
    onHeightChanged: control._applyBodySize()

    function openPanel() {
        control.reloadAll();
        control.open();
    }

    // ==================== 状态 ====================
    property var pricingRows: []         // ModelPricing[]（get_model_pricing）
    property string pricingError: ""
    property string query: ""            // 搜索串
    property int page: 0                 // 0-based；query 变化归零（useClientPagination resetKey 同款）
    readonly property int pageSize: 20   // 上游 TablePagination.tsx:143 TABLE_PAGE_SIZE

    // 定价设置分区（原 usage 页自加区块迁入）
    property var billingSources: null    // { appId: "request"|"response" } | null
    property string billingSourceError: ""
    // ---- 计费来源编辑态（上游 BillingDefaultsDialog :163-194；可编辑应用集合＝
    // APP_IDS_WITH.localProxy，appSpecs.ts:56/:88 只有 claude/codex 为 true）----
    readonly property var _billingApps: ["claude", "codex"]
    property var billingDraft: null          // { appId: "request"|"response" }（上游 draft :165）
    property bool billingEditing: false      // 「修改…」展开态（上游 Dialog open 的等价）
    property bool billingSaving: false
    property string billingSaveError: ""
    // isDirty（上游 :174-176）：任一应用的草稿值≠当前值 ⇒ 保存键才可点
    readonly property bool billingDirty: {
        if (!control.billingDraft || !control.billingSources) return false;
        var apps = control._billingApps;
        for (var i = 0; i < apps.length; i++)
            if ((control.billingDraft[apps[i]] || "") !== (control.billingSources[apps[i]] || ""))
                return true;
        return false;
    }
    property var syncConfig: null        // ModelsDevSyncConfig | null
    property string syncConfigError: ""
    property string syncOpenFolderError: ""
    property bool syncToggling: false

    // 编辑表单状态（null=关；{modelId,displayName,inputCost,outputCost,cacheReadCost,cacheCreationCost}
    // =编辑既有；{modelId:"",…}=新增。字段名对齐上游 update_model_pricing 参数
    // （lib/api/usage.ts:170-184 modelId/displayName/inputCost/outputCost/cacheReadCost/cacheCreationCost））
    property var editing: null
    property string editError: ""
    property bool saving: false

    property var deleteTarget: null      // ConfirmDialog 暂存目标（ConfirmDialog 只回信号不带数据，ProvidersPage.qml:88 同款做法）
    property string rowActionError: ""
    property bool _isNewRow: false       // 编辑表单是「新增」还是「编辑既有」（决定标题与 modelId 可否改）
    property bool deleting: false        // 删除请求在途 ⇒ 确认按钮文案切 common.deleting

    readonly property var _notify: Components.Toast {}

    onQueryChanged: control.page = 0

    // ==================== 搜索过滤（逐字移植 PricingConfigPanel.tsx:76-107）====================
    // WORD_SEPARATOR = /[\s\-._/]/；命中条件＝整串开头**或任意词首**以 needle 开头。
    // ⚠ 判据必须用 **startsWith(needle, i)**（上游 :91 原文），不能写成
    //   `indexOf(needle, i) === 0`——后者从 i **向后搜**，在真正的词首位置会返回
    //   更靠后的下标而非 i ⇒ 恒不等于 0、循环永不命中（本会话初版即此错，
    //   表现为「sonnet 搜不到 claude-sonnet-4-5」）。startsWith(s, pos) 才是在 pos 处锚定比较。
    function _startsWithWordBoundary(text, needle) {
        var value = String(text || "").toLowerCase();
        for (var i = 0; i <= value.length - needle.length; i++) {
            if (i > 0 && !/[\s\-._\/]/.test(value.charAt(i - 1))) continue;
            if (value.startsWith(needle, i)) return true;
        }
        return false;
    }
    function _filteredRows() {
        var needle = String(control.query || "").trim().toLowerCase();
        if (!needle) return (control.pricingRows || []).slice();
        var matches = [];
        var rows = control.pricingRows || [];
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (control._startsWithWordBoundary(row.modelId, needle)
                    || control._startsWithWordBoundary(row.displayName || "", needle))
                matches.push(row);
        }
        // 完全等于某 modelId 的行提到最前（:103-106）
        for (var j = 0; j < matches.length; j++) {
            if (String(matches[j].modelId).toLowerCase() === needle && j > 0) {
                matches.unshift(matches.splice(j, 1)[0]);
                break;
            }
        }
        return matches;
    }
    readonly property var filteredRows: _filteredRows()
    readonly property int totalPages: Math.max(1, Math.ceil(filteredRows.length / control.pageSize))

    // formatUnitPrice（PricingConfigPanel.tsx:68-74）：四位小数去尾零再补到两位。
    function _unitPrice(value) {
        var n = Number(value);
        if (!isFinite(n) || String(value == null ? "" : value).trim() === "") return "$" + String(value ?? "");
        var fixed = n.toFixed(4).replace(/0+$/, "");
        var parts = fixed.split(".");
        var whole = parts[0], frac = parts[1] || "";
        while (frac.length < 2) frac += "0";
        return "$" + whole + "." + frac;
    }

    // 列定义（表头与数据行共用；操作列固定宽放两枚图标按钮位）。
    // labelKey/fallback 逐条对上游 thead（PricingConfigPanel.tsx:490-506）。
    readonly property var _columns: [
        { labelKey: "usage.model",              fallback: "模型",   fixedWidth: 220 },
        { labelKey: "usage.inputTokens",        fallback: "输入",   fixedWidth: 80 },
        { labelKey: "usage.outputTokens",       fallback: "输出",   fixedWidth: 80 },
        { labelKey: "usage.cacheReadTokens",    fallback: "缓存命中", fixedWidth: 90 },
        { labelKey: "usage.pricing.cacheWrite", fallback: "缓存写入", fixedWidth: 90 },
        // 🔴 第五轮（指挥官验收）：操作列宽**不再写死**——原先的 110 小于「编辑＋删除」
        // 两个 Button 的实际占位，v1216 出图两档都把「删除」裁在面板右缘外（1280 档实测
        // 按钮框右端 1227＝面板白区右缘，余量 0；两按钮实需 80×2＋xs(4)＝164 ⇒ 缺 54px）。
        // 这里按控件的真实取值公式算：ButtonCore.contentWidth ＝ max(controlSize.buttonMinWidth,
        // 内容宽 ＋ 左右内边距)，两枚按钮之间是 RowLayout.spacing ＝ spacing.xs
        // （PricingPanelDialog 行内那个 RowLayout 就写的这个值）。buttonMinWidth=80
        // （MetricsControlSize.js:92）、padding 各侧 spacing.m=8（ButtonLogic.js:195-201）
        // ⇒ 单枚按钮至少 80；两枚加间距至少 164。写成表达式而不写 164 字面量，是为了
        // 令牌变化时自动跟随（全局规则 11：禁止硬编码配置值）。
        { labelKey: "common.actions",           fallback: "操作",   fixedWidth: _actionColWidth }
    ]

    // ==================== 写路径（等 backend reg!；reject 走 toast，不禁用）====================
    function _saveEdit() {
        if (!control.editing) return;
        var e = control.editing;
        var modelId = String(e.modelId || "").trim();
        if (!modelId) {
            control.editError = Theme.I18n.tr("usage.modelIdRequired", "模型 ID 不能为空");
            return;
        }
        var nums = [e.inputCost, e.outputCost, e.cacheReadCost, e.cacheCreationCost];
        for (var i = 0; i < nums.length; i++) {
            var n = Number(String(nums[i] ?? "").trim());
            if (String(nums[i] ?? "").trim() === "" || !isFinite(n) || n < 0) {
                control.editError = Theme.I18n.tr("usage.invalidPrice", "价格必须为非负数");
                return;
            }
        }
        control.editError = "";
        control.saving = true;
        var isNew = !control._existingIds().has(modelId) || control._isNewRow;
        Api.invoke("update_model_pricing", {
            modelId: modelId,
            displayName: String(e.displayName || ""),
            inputCost: String(nums[0]),
            outputCost: String(nums[1]),
            cacheReadCost: String(nums[2]),
            cacheCreationCost: String(nums[3])
        }).then(function () {
            control.saving = false;
            control.editing = null;
            control._notify.show(isNew
                ? Theme.I18n.tr("usage.pricingAdded", "定价已添加")
                : Theme.I18n.tr("usage.pricingUpdated", "定价已更新"), "", "success");
            control.reloadAll();
            control.dataChanged();
        }).catch(function (err) {
            control.saving = false;
            control.editError = err && err.message ? err.message : String(err);
        });
    }

    function _existingIds() {
        var set = ({});
        var rows = control.pricingRows || [];
        for (var i = 0; i < rows.length; i++) set[String(rows[i].modelId)] = true;
        return set;
    }

    function _deleteConfirmed() {
        var target = control.deleteTarget;
        control.deleteTarget = null;
        if (!target) return;
        control.deleting = true;
        Api.invoke("delete_model_pricing", { modelId: String(target.modelId) })
            .then(function () {
                control.deleting = false;
                control.reloadAll();
                control.dataChanged();
            })
            .catch(function (err) {
                control.deleting = false;
                control.rowActionError = err && err.message ? err.message : String(err);
                control._notify.show(Theme.I18n.tr("common.error", "错误"),
                    err && err.message ? err.message : String(err), "error");
            });
    }

    // ==================== 数据装载 ====================
    function reloadAll() {
        control.pricingError = "";
        Api.invoke("get_model_pricing", {}).then(function (rows) {
            control.pricingRows = Array.isArray(rows) ? rows : [];
            control.pricingError = "";
        }).catch(function (err) {
            control.pricingRows = [];
            control.pricingError = err && err.message ? err.message : String(err);
        });
        loadBillingSources();
        loadSyncConfig();
    }

    // 计费来源（逐应用查询，与 usage 页原 loadPricingSources 同口径）。
    // 🔴 键名必须是 snake_case `app_type`：host/args.rs:470-474 PricingModelSourceArgs
    // **没有** #[serde(rename_all="camelCase")]（注释写 appType 而结构体要 snake_case；
    // rust-host main.rs:4429-4433 自检早已按实际键传并留了同款注释）。v1214 出图实测
    // 「参数解析失败: missing field 'app_type'」即 camelCase 键被拒的真实证据。
    // set_pricing_model_source 不受影响——SetPricingModelSourceArgs（args.rs:1111-1116）
    // 带 rename_all="camelCase"，`appType/value` 是它的合法键。
    function loadBillingSources() {
        var apps = control._billingApps;
        var next = {};
        Promise.all(apps.map(function (app) {
            return Api.invoke("get_pricing_model_source", { app_type: app })
                .then(function (src) { next[app] = (src === "request") ? "request" : "response"; })
                .catch(function (err) {
                    next[app] = null;
                    control.billingSourceError = Theme.I18n.fmt("settings.globalProxy.pricingLoadFailed",
                        { error: err && err.message ? err.message : String(err) });
                });
        })).then(function () {
            control.billingSources = next;
            // draft 与 initial 同步（上游 BillingDefaultsDialog :166-168 useEffect(open,initial)
            // ⇒ 每次打开/重载都把草稿重置为当前值）
            var draftNext = {};
            for (var i = 0; i < apps.length; i++) draftNext[apps[i]] = next[apps[i]] || "response";
            control.billingDraft = draftNext;
        });
    }

    // 保存草稿（上游 BillingDefaultsDialog.save :178-194：逐应用 setPricingModelSource、
    // 全部成功后 toast pricingSaved 并回填；失败 toast pricingSaveFailed）。
    // ⚠ 与上游的一处已知差异：上游 Promise.all **部分失败即整体 catch**，已成功的几个应用
    // 不会回滚（后端各自落库）。本端保持同语义——失败提示带原文，成功与否以回读为准
    // （save 结束后无论成败都 loadBillingSources() 重拉，与上游 onSaved→onClose 后
    // 面板重开的可见结果一致；差别只在失败时多显示一次错误）。
    function saveBillingDraft() {
        if (!control.billingDirty || control.billingSaving) return;
        control.billingSaving = true;
        control.billingSaveError = "";
        var apps = control._billingApps;
        var draft = control.billingDraft || {};
        Promise.all(apps.map(function (app) {
            return Api.invoke("set_pricing_model_source", { appType: app, value: draft[app] || "response" });
        })).then(function () {
            control.billingSaving = false;
            control._notify.show(Theme.I18n.tr("settings.globalProxy.pricingSaved", "计费配置已保存"), "", "success");
            control.loadBillingSources();
            control.dataChanged();
        }).catch(function (err) {
            control.billingSaving = false;
            control.billingSaveError = Theme.I18n.fmt("settings.globalProxy.pricingSaveFailed",
                { error: err && err.message ? err.message : String(err) });
            control.loadBillingSources();
        });
    }

    function loadSyncConfig() {
        Api.invoke("get_models_dev_sync_config", {}).then(function (state) {
            control.syncConfig = (state && state.config) ? state.config : state;
            control.syncConfigError = "";
        }).catch(function (err) {
            control.syncConfig = null;
            control.syncConfigError = err && err.message ? err.message : String(err);
        });
    }

    // 自动同步开关写路径：save_models_dev_sync_config 未注册期间 ⇒ reject 走 toast。
    // 成功后回读（record/save 语义以后端为准，这里只发 config 全量——上游
    // saveModelsDevSyncConfig(config) 亦为整对象提交，lib/api/usage.ts:190-196）。
    function toggleAutoSync(enabled) {
        if (!control.syncConfig) return;
        control.syncToggling = true;
        var cfg = {};
        for (var k in control.syncConfig) cfg[k] = control.syncConfig[k];
        cfg.autoSyncEnabled = enabled;
        Api.invoke("save_models_dev_sync_config", { config: cfg })
            .then(function () { control.loadSyncConfig(); })
            .catch(function (err) {
                control.syncToggling = false;
                control._notify.show(Theme.I18n.tr("common.error", "错误"),
                    err && err.message ? err.message : String(err), "error");
            });
    }

    // ==================== UI ====================
    // ⚠ 尺寸机制（v1214 出图缺陷 2 的修法，完整推导见顶部 _panelWidth/_panelHeight 注释）：
    // MaskedDialog 的 dialogBody 是写死 `width/height: dialogDefault*` 的 Rectangle
    // （MaskedDialog.qml:71-73＝320×200，注释「will be overridden by child」），
    // 不读 control.implicitWidth ⇒ 旧版只设 implicit 尺寸，面板永远停在 320×200 白块。
    // 现修法：control.width/height＋onVisibleChanged 绑定驱动 body 宽高；
    // 本内容根 anchors.fill 占满 body（margins 与 _panelMargin 同源）。
    ColumnLayout {
        id: rootCol
        anchors.fill: parent
        anchors.margins: control._panelMargin
        spacing: Theme.Constants.spacing.m

        // ---- 标题行 ----
        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m
            Fluent.Label {
                text: Theme.I18n.tr("usage.tabs.pricing", "定价")
                // 🔴 v1214-fix 第二轮（指挥官新问②）：原 type_title＝28px，比页内区块
                // 标题大得多。上游 PricingConfigPanel 的区块标题是 h3＋text-strong
                // （PricingConfigPanel.tsx:402），对应本端 body_strong 级（14px DemiBold，
                // Label.qml:12）——与 UsagePage 各区块标题同款 token。
                type: Fluent.Enums.label.type_body_strong
                color: Fluent.Enums.textColor.primary
            }
            Item { Layout.fillWidth: true }
            Fluent.Button {
                text: Theme.I18n.tr("common.close", "关闭")
                onClicked: control.closeRequested()
                Layout.alignment: Qt.AlignVCenter   // 与标题基线居中对齐（用户反馈顶部拥挤的微观修正）
            }
        }

        // ==================== 设置分区一：计费来源（可编辑，上游 BillingDefaultsRow+Dialog
        // 的合并形态：摘要行＋「修改…」进入行内下拉编辑，保存/取消就地生效）====================
        Components.AppCard {
            Layout.fillWidth: true
            autoHeight: true
            visible: control.billingSources !== null || control.billingSourceError !== ""

        ColumnLayout {
            // layout-fill-exempt: AppCard 内容容器是 Item（Card.qml contentLoader），
            // parent.width＝扣 contentPadding 后的卡内宽，正是本列想要的宽度；
            // 与 UsagePage statsCard/modelStatRow 的同款写法一致（gate 只认 Layout.*）。
            width: parent.width
            spacing: 2

            // ---- 标题行＋摘要＋「修改…」（上游 BillingDefaultsRow :312-330 的三件套）----
            RowLayout {
                Layout.fillWidth: true
                spacing: Theme.Constants.spacing.m
                Fluent.Label {
                    text: Theme.I18n.tr("settings.globalProxy.pricingDefaultsTitle", "计费默认配置")
                    type: Fluent.Enums.label.type_body_strong
                    color: Fluent.Enums.textColor.primary
                }
                Item { Layout.fillWidth: true }
                Fluent.Button {
                    visible: !control.billingEditing
                    enabled: control.billingSources !== null
                    text: Theme.I18n.tr("settings.globalProxy.pricingModelSourceLabel", "计费模式") + "…"
                    onClicked: {
                        // 打开时把草稿重置为当前值（上游 :166-168 同款）
                        var d = {};
                        var apps = control._billingApps;
                        for (var i = 0; i < apps.length; i++)
                            d[apps[i]] = (control.billingSources && control.billingSources[apps[i]]) || "response";
                        control.billingDraft = d;
                        control.billingSaveError = "";
                        control.billingEditing = true;
                    }
                }
            }
            // 只读摘要行（与改造前逐字同款；编辑态下隐藏，避免两份信息打架）
            Repeater {
                model: ["response", "request"]
                delegate: RowLayout {
                    required property string modelData
                    readonly property string srcKey: modelData
                    readonly property var groupApps: {
                        var out = [];
                        var bs = control.billingSources || {};
                        for (var k in bs) if (bs[k] === srcKey) out.push(k);
                        return out;
                    }
                    visible: !control.billingEditing && groupApps.length > 0
                    spacing: Theme.Constants.spacing.s
                    Fluent.Label {
                        text: srcKey === "response"
                                ? Theme.I18n.tr("settings.globalProxy.pricingModelSourceResponse", "返回模型")
                                : Theme.I18n.tr("settings.globalProxy.pricingModelSourceRequest", "请求模型")
                        type: Fluent.Enums.label.type_body_strong
                        color: Fluent.Enums.textColor.primary
                    }
                    Fluent.Label {
                        text: groupApps.join(", ")
                        elide: Text.ElideRight
                        type: Fluent.Enums.label.type_caption
                        color: Fluent.Enums.textColor.secondary
                    }
                }
            }
            // 说明行（上游 DialogDescription :203）
            Fluent.Label {
                visible: control.billingEditing
                wrapMode: Text.Wrap
                Layout.fillWidth: true
                text: Theme.I18n.tr("settings.globalProxy.pricingDefaultsDescription",
                                    "设置各应用按请求模型还是返回模型匹配定价，仅对经本地路由的请求生效。")
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }

            // ---- 编辑态：逐应用一行 ComboBox（上游 :217-253 的 Select 行）----
            Repeater {
                model: control._billingApps
                delegate: RowLayout {
                    id: billingRow
                    required property string modelData
                    required property int index
                    readonly property string appId: modelData
                    visible: control.billingEditing
                    spacing: Theme.Constants.spacing.m
                    Fluent.Label {
                        text: billingRow.appId
                        type: Fluent.Enums.label.type_body
                        color: Fluent.Enums.textColor.primary
                    }
                    Item { Layout.fillWidth: true }
                    Fluent.ComboBox {
                        // draft → 下拉当前项（response=0、request=1，与 model 顺序对应）
                        currentIndex: (control.billingDraft && control.billingDraft[billingRow.appId] === "request") ? 1 : 0
                        model: [
                            Theme.I18n.tr("settings.globalProxy.pricingModelSourceResponse", "返回模型"),
                            Theme.I18n.tr("settings.globalProxy.pricingModelSourceRequest", "请求模型")
                        ]
                        enabled: !control.billingSaving
                        Layout.preferredWidth: 160   // 上游 SelectTrigger w-36＝144px，加内边距余量
                        onActivated: function (index) {
                            // draft 写入（上游 :238-243 setDraft 同款；重赋对象触发脏检查绑定）
                            var d = {};
                            for (var k in control.billingDraft) d[k] = control.billingDraft[k];
                            d[billingRow.appId] = (index === 1) ? "request" : "response";
                            control.billingDraft = d;
                        }
                    }
                }
            }
            // 保存/取消行（上游 DialogFooter :260-279；保存键 disabled=isDirty 反向——
            // 上游 !isDirty 即禁点）
            RowLayout {
                visible: control.billingEditing
                Layout.alignment: Qt.AlignHCenter
                spacing: Theme.Constants.spacing.m
                Fluent.Button {
                    enabled: !control.billingSaving
                    text: Theme.I18n.tr("common.cancel", "取消")
                    onClicked: { control.billingEditing = false; control.billingSaveError = ""; }
                }
                Fluent.Button {
                    enabled: control.billingDirty && !control.billingSaving
                    text: control.billingSaving
                            ? Theme.I18n.tr("common.saving", "保存中...")
                            : Theme.I18n.tr("common.save", "保存")
                    onClicked: control.saveBillingDraft()
                }
            }
            Fluent.Label {
                visible: control.billingSaveError !== ""
                text: control.billingSaveError
                wrapMode: Text.Wrap
                Layout.fillWidth: true
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.statusLevel.getColor("error")
            }
            Fluent.Label {
                visible: control.billingSourceError !== ""
                text: control.billingSourceError
                wrapMode: Text.Wrap
                Layout.fillWidth: true
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.statusLevel.getColor("warning")
            }
        }
    }

        // ==================== 设置分区二：自动同步开关＋目录状态（原 usage 页区块迁入）====================
        Components.AppCard {
            Layout.fillWidth: true
            autoHeight: true
            visible: control.syncConfig !== null || control.syncConfigError !== ""

            ColumnLayout {
                width: parent.width
                spacing: 2

                RowLayout {
                    spacing: Theme.Constants.spacing.m
                    Fluent.Label {
                        text: Theme.I18n.tr("usage.modelsDevAutoSync.configureTitle", "定价目录来源") + "："
                              + String((control.syncConfig && control.syncConfig.source) || "models.dev")
                        type: Fluent.Enums.label.type_body
                        color: Fluent.Enums.textColor.primary
                    }
                    Item { Layout.fillWidth: true }
                    // 自动同步开关（AppSwitchRow＝SettingsCard type_switch 薄封装；信号名
                    // switchToggled(bool)——SettingsCard.qml:99，接线惯例见 SettingsPage.qml:1864）
                    Components.AppSwitchRow {
                        visible: control.syncConfig !== null
                        // 🔴 v1214-fix 第二轮（指挥官新问①）：原文案把两个状态键拼成
                        // 「已开启 / 已关闭」同时显示。上游 ModelsDevAutoSyncPanel.tsx:668-674
                        // 是三元二选一塞进 usage.pricing.modelsDevTitle 的 {{status}}
                        // 插位（zh.json：「{{source}} 同步 · {{status}}」），逐字取用。
                        label: Theme.I18n.fmt("usage.pricing.modelsDevTitle", {
                            source: String((control.syncConfig && control.syncConfig.source) || "models.dev"),
                            status: (control.syncConfig && control.syncConfig.autoSyncEnabled)
                                    ? Theme.I18n.tr("usage.modelsDevAutoSync.enabled", "已开启")
                                    : Theme.I18n.tr("usage.modelsDevAutoSync.disabled", "已关闭")
                        })
                        checked: !!(control.syncConfig && control.syncConfig.autoSyncEnabled)
                        enabled: !control.syncToggling
                        onSwitchToggled: function (isChecked) { control.toggleAutoSync(isChecked); }
                    }
                }
                // lastSyncAt 为 Unix **秒**（与 usage 页同款换算，×1000 进 Date）
                Fluent.Label {
                    readonly property int ts: (control.syncConfig && control.syncConfig.lastSyncAt != null)
                            ? control.syncConfig.lastSyncAt * 1000 : 0
                    visible: ts > 0
                    text: Theme.I18n.tr("usage.modelsDevAutoSync.lastSync", "上次同步") + "："
                          + Qt.formatDateTime(new Date(ts), "yyyy-MM-dd HH:mm")
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.textColor.secondary
                }
                Fluent.Label {
                    visible: control.syncConfig && control.syncConfig.lastSyncError != null
                             && control.syncConfig.lastSyncError !== ""
                    text: String(control.syncConfig ? control.syncConfig.lastSyncError : "")
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.statusLevel.getColor("error")
                }
                RowLayout {
                    visible: control.syncConfig !== null
                    spacing: Theme.Constants.spacing.m
                    Item { Layout.fillWidth: true }
                    // 打开配置目录（host mod.rs:1828 reg_sync! 已注册；无参调用）
                    Fluent.Button {
                        text: Theme.I18n.tr("usage.modelsDevAutoSync.openFolder", "打开目录")
                        onClicked: Api.invoke("open_app_config_folder", {}).catch(
                            function (err) {
                                control.syncOpenFolderError = err && err.message
                                    ? err.message : String(err);
                            })
                    }
                }
                Fluent.Label {
                    visible: control.syncOpenFolderError !== ""
                    text: Theme.I18n.fmt("usage.modelsDevAutoSync.openFolderFailed",
                                         { error: control.syncOpenFolderError })
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.statusLevel.getColor("error")
                }
                Fluent.Label {
                    visible: control.syncConfigError !== ""
                    text: control.syncConfigError
                    wrapMode: Text.Wrap
                    Layout.fillWidth: true
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.statusLevel.getColor("warning")
                }
            }
        }

        // ==================== 工具行：标题计数＋单位＋搜索 ＋ 新增按钮 ====================
        RowLayout {
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m
            Fluent.Label {
                text: Theme.I18n.fmt("usage.pricing.tableTitle", { count: (control.pricingRows || []).length })
                type: Fluent.Enums.label.type_body_strong
                color: Fluent.Enums.textColor.primary
            }
            Fluent.Label {
                text: Theme.I18n.tr("usage.pricing.unit", "USD / 每百万 Tokens")
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }
            Item { Layout.fillWidth: true }
            Components.AppTextField {
                Layout.preferredWidth: 224   // 上游 SearchField containerClassName="w-56"＝224px
                placeholder: Theme.I18n.tr("usage.pricing.searchPlaceholder", "搜索模型 ID 或名称")
                onTextChanged: control.query = text
            }
            Fluent.Button {
                text: Theme.I18n.tr("usage.addPricing", "新增定价")
                onClicked: {
                    // 新增预填当前查询串（上游 handleAddNew(trimmedQuery) :437 语义）
                    control.editing = {
                        modelId: String(control.query).trim(), displayName: "",
                        inputCost: "", outputCost: "", cacheReadCost: "", cacheCreationCost: ""
                    };
                    control._isNewRow = true;
                    control.editError = "";
                }
            }
        }

        // 错误态（上游 :487-491 Notice tone=danger → 本端行内 warning，同页惯例）
        Fluent.Label {
            visible: control.pricingError !== ""
            text: Theme.I18n.tr("usage.loadPricingError", "加载定价数据失败") + "：" + control.pricingError
            wrapMode: Text.Wrap
            Layout.fillWidth: true
            color: Fluent.Enums.statusLevel.getColor("warning")
        }
        Fluent.Label {
            visible: control.rowActionError !== ""
            text: control.rowActionError
            wrapMode: Text.Wrap
            Layout.fillWidth: true
            type: Fluent.Enums.label.type_caption
            color: Fluent.Enums.statusLevel.getColor("error")
        }

        // ---- 表头 ----
        // 🔴 第三轮重构（指挥官规则 33：连续两轮调 margin/fillWidth 都没修好 ⇒ 换思路）：
        // 表头与每一行都由 **control._cols** 这同一个数组驱动，逐项写显式 `width`。
        // 不再用 Layout.preferredWidth——那是给父布局 stretch 分配的「偏好」，会被分配
        // 结果改写（前两轮「常量明明相同却仍错位」的机制就在这一层）。列宽只在 _cols
        // 里算一次 ⇒ 两侧结构上不可能再错开。
        // Row（位置器）而非 RowLayout：RowLayout 按 stretch 改写子项宽度，会让显式
        // width 失效（第三轮实测定价表头被压到内容宽）。仓内先例 PromptFormDialog.qml:92。
        Row {
            id: pricingHeadRow
            // 🔴 两侧 margin 各＝**行卡的 contentPadding(xs)**，不是 _panelMargin(l)。
            // 依据：表头 Row 与行卡都从 rootCol 左缘起算；行卡内的文字被 contentLoader
            // 内缩一份 contentPadding（Card.qml:262-264）⇒ 表头补等量即重合。
            // 实测（1600 档逐列量像素）写 _panelMargin(12) 时表头比数据行恒右移 8px
            // ＝l−xs；改 xs 后归零。与 UsagePage 两张表头的 _tableRowInset 同一口径。
            Layout.leftMargin: Theme.Constants.spacing.xs
            Layout.rightMargin: Theme.Constants.spacing.xs
            width: control._rootAvailWidth - Theme.Constants.spacing.xs * 2
            spacing: Theme.Constants.spacing.m
            visible: control.pricingError === "" && (control.pricingRows || []).length > 0
            Repeater {
                model: control._cols
                delegate: Fluent.Label {
                    required property int index
                    readonly property var colDef: control._cols[index]
                    readonly property var colMeta: control._columns[index]
                    // layout-fill-exempt: 列宽由列定义数组显式给出（结构同源，见段首注释）
                    width: colDef ? colDef.w : 0
                    text: colMeta ? Theme.I18n.tr(colMeta.labelKey, colMeta.fallback) : ""
                    horizontalAlignment: colDef ? colDef.headAlign : Text.AlignLeft
                    elide: Text.ElideRight
                    type: Fluent.Enums.label.type_caption
                    color: Fluent.Enums.textColor.secondary
                }
            }
        }

        // ---- 数据行（当前页切片；分页照 useClientPagination resetKey＝trimmedQuery）----
        Repeater {
            model: {
                var rows = control.filteredRows;
                var tp = Math.max(1, Math.ceil(rows.length / control.pageSize));
                if (control.page >= tp) control.page = tp - 1;
                return rows.slice(control.page * control.pageSize,
                                  (control.page + 1) * control.pageSize);
            }
            delegate: Components.AppCard {
                id: priceRowCard
                required property var modelData
                readonly property var entry: modelData
                // ⚠ 卡宽＝表头行的同一个 _rootAvailWidth，且**不叠 Layout.fillWidth**
                // （第二轮实测两者并存时结果取决于求值顺序）。
                // ⚠ contentWidth 必须同值：AppCard 基座 contentWidth 默认
                // cardContentWidth=300（MetricsControlSize.js:71 → Widget.qml:114-118
                // 拿它当 width）。只设 preferredWidth 时那个 300 仍参与分配 ⇒ 实测行卡
                // 右端被裁在面板外（1600 档「删除」按钮溢出到 x≈1530-1560，面板右缘 1535）。
                // ⚠ 只加**一侧** margin：contentLoader 在**四边**都套 anchors.margins
                // ＝contentPadding（Card.qml:262-264）⇒ 卡内可用区＝卡宽 − 2×padding。
                // 写 ×2 会让卡比表头宽出一份 l(12px)，实测行侧每列恒右移约 8px。
                // 与 UsagePage 两张表的行卡同款口径。
                contentWidth: control._rowInnerWidth + control._panelMargin
                preferredWidth: control._rowInnerWidth + control._panelMargin
                // 行高＝内容高＋上下 padding（指挥官第二轮指示②），不吃 AppCard 默认值。
                preferredHeight: priceRowRow.implicitHeight + Theme.Constants.spacing.xs * 2
                contentPadding: Theme.Constants.spacing.xs

                // Row（位置器）：与表头同口径——子项显式 width 必须被尊重。
                // ⚠ Row 不是布局托管项 ⇒ **不能 anchors.fill**（四边锚会与子项的 x 排布
                // 抢定位）。改为「锚左＋垂直居中＋高度取内容高」，横向尺寸由列宽合计决定。
                Row {
                    id: priceRowRow
                    anchors.left: parent.left
                    anchors.verticalCenter: parent.verticalCenter
                    height: implicitHeight
                    spacing: Theme.Constants.spacing.m
                    // 🔴 右侧呼吸余量（用户指示 ≥8px）＝本 Row 的右内边距。
                    // 作用在**父 Row**上而非操作列的 RowLayout 上——RowLayout 没有
                    // padding/margin 属性（实跑报 non-existent property），且加宽列只会让
                    // 按钮对整体居中漂移、右端不动（v1218 系列四次实测）。
                    // ⚠ 实测（v1218j 与 v1217 逐像素同值）：本项当前**不产生位移**——
                    // Row 是位置器，子项按 x 顺排、总宽由子项决定，rightPadding 只扩大它自己的
                    // 隐含宽度而不移动任何子项。留着是为了表达意图并在机制变化时自动生效；
                    // 真正保证余量的判据是「删除按钮右描边 1218 vs 面板内容右界 1227 ＝ 9px」。
                    rightPadding: control._actionColSlack

                    // 第 0 列：displayName 主显＋modelId 次显（上游 :521-533 双 span 语义）
                    ColumnLayout {
                        // layout-fill-exempt: 列宽由 control._cols 显式给出（结构同源，见表头段注释）
                    width: control._cols.length > 0 ? control._cols[0].w : 0
                        spacing: 0
                        Fluent.Label {
                            visible: !!(priceRowCard.entry.displayName
                                        && priceRowCard.entry.displayName !== "")
                            text: String(priceRowCard.entry.displayName || "")
                            elide: Text.ElideRight
                            type: Fluent.Enums.label.type_body
                            color: Fluent.Enums.textColor.primary
                        }
                        Fluent.Label {
                            text: String(priceRowCard.entry.modelId || "")
                            elide: Text.ElideRight
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                    }
                    // 四个金额列：与表头同引 _cols[1..4]（同一数组、同样的显式 width）
                    Repeater {
                        model: 4
                        delegate: Fluent.Label {
                            required property int index
                            // layout-fill-exempt: 列宽由 control._cols 显式给出（结构同源，见表头段注释）
                            width: control._cols[index + 1] ? control._cols[index + 1].w : 0
                            // ⚠ 父级已改成 Row（位置器）⇒ Layout.alignment 无人消费，
                            // 垂直居中必须用 anchors.verticalCenter（指挥官指示②）。
                            anchors.verticalCenter: parent.verticalCenter
                            horizontalAlignment: Text.AlignRight
                            elide: Text.ElideRight
                            type: Fluent.Enums.label.type_caption
                            color: (index === 3) ? Fluent.Enums.textColor.secondary
                                                 : Fluent.Enums.textColor.primary
                            text: control._unitPrice(priceRowCard.entry[
                                ["inputCostPerMillion", "outputCostPerMillion",
                                 "cacheReadCostPerMillion", "cacheCreationCostPerMillion"][index]])
                        }
                    }
                    // 操作列：编辑／删除两枚按钮（上游 :548-575 的 icon-compact 对）
                    RowLayout {
                        // 🔴 宽度＝列宽 ＋ slack（**加**不是减）。为什么需要它（v1218 系列六次
                        // 出图逐像素比出来的结论）：本 RowLayout 是父 Row（位置器）的子项，
                        // 而两枚 Button 在**它内部居中** ⇒ 按钮组右缘并不随列宽线性移动。
                        // 实测：列宽 m(8)→xl(16)→±slack→尾部/首部占位，删除按钮右端恒为
                        // 1218／1525；只有把 RowLayout 自身宽度再加上 slack，按钮组才真正
                        // 左移出余量（v1218j：右端 1218、面板内容右界 1227 ⇒ 余量 9px）。
                        // ⚠ 已实跑否掉、别再试的四条：RowLayout.rightPadding / .leftMargin
                        //   （Qt 6.11 无此二属性，引擎报 non-existent property）；列内首/尾放
                        //   `Item{Layout.preferredWidth}` 占位（右端不动）；只加宽 _columns
                        //   的 fixedWidth（那是列定义宽，不改 RowLayout 实宽就无效）。
                        // layout-fill-exempt: 基准列宽由 control._cols 显式给出（见段首注释）
                        width: (control._cols[5] ? control._cols[5].w : 0) + control._actionColSlack
                        anchors.verticalCenter: parent.verticalCenter
                        spacing: Theme.Constants.spacing.xs
                        // 🔴 右侧呼吸余量（用户指示 ≥8px）。做法＝在列内**首枚按钮之前**放一个
                        // 宽为 slack 的空 Item，把两枚按钮整体右推 slack；列宽同步加 slack，
                        // 于是按钮组右缘距列右缘保持 slack。
                        // ⚠ 三条别的路都实测否掉了（别重试）：
                        //   · 只加宽列（_actionColSlack 由 m→xl）⇒ 按钮对整体居中漂移，
                        //     右描边恒为 1224／1531，纹丝不动（v1218 vs v1218b 逐像素同值）；
                        //   · `rightPadding` / `leftMargin` ⇒ **编译期就失败**：Qt 6.11 的
                        //     RowLayout 没有这两个属性（引擎报 non-existent property）；
                        //   · 列**尾**放 Item 占位 ⇒ 反而少检出一条竖描边、右缘仍 1224。
                        //   放**首**不同：占位在布局流的最前，把后续子项一起右移。
                        Fluent.Button {
                            text: Theme.I18n.tr("common.edit", "编辑")
                            onClicked: {
                                var e = priceRowCard.entry;
                                control.editing = {
                                    modelId: String(e.modelId || ""),
                                    displayName: String(e.displayName || ""),
                                    inputCost: String(e.inputCostPerMillion ?? ""),
                                    outputCost: String(e.outputCostPerMillion ?? ""),
                                    cacheReadCost: String(e.cacheReadCostPerMillion ?? ""),
                                    cacheCreationCost: String(e.cacheCreationCostPerMillion ?? "")
                                };
                                control._isNewRow = false;
                                control.editError = "";
                            }
                        }
                        Fluent.Button {
                            text: Theme.I18n.tr("common.delete", "删除")
                            onClicked: control.deleteTarget = priceRowCard.entry
                        }
                    }
                }
            }
        }

        // ---- 空态两分支（上游 :492-513：全空 vs 搜索无匹配，文案不同）----
        Components.EmptyState {
            visible: control.pricingError === "" && (control.pricingRows || []).length === 0
            Layout.fillWidth: true
            Layout.preferredHeight: implicitHeight
            title: Theme.I18n.tr("usage.noPricingData", "暂无定价数据")
        }
        RowLayout {
            visible: control.pricingError === "" && (control.pricingRows || []).length > 0
                     && control.filteredRows.length === 0
            Layout.alignment: Qt.AlignHCenter
            spacing: Theme.Constants.spacing.m
            Fluent.Label {
                text: Theme.I18n.fmt("usage.pricing.noSearchMatch", { query: String(control.query).trim() })
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }
            Fluent.Button {
                // 「新增 <query> 的定价」（上游 :505-511 addForQuery）
                text: Theme.I18n.fmt("usage.pricing.addForQuery", { query: String(control.query).trim() })
                onClicked: {
                    control.editing = {
                        modelId: String(control.query).trim(), displayName: "",
                        inputCost: "", outputCost: "", cacheReadCost: "", cacheCreationCost: ""
                    };
                    control._isNewRow = true;
                    control.editError = "";
                }
            }
        }

        // ---- 分页条（照上游 TablePagination；单页不画）----
        RowLayout {
            Layout.fillWidth: true
            visible: control.pricingError === "" && control.filteredRows.length > control.pageSize
            spacing: Theme.Constants.spacing.m
            Fluent.Label {
                text: Theme.I18n.fmt("usage.totalRecords", { total: control.filteredRows.length })
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }
            Item { Layout.fillWidth: true }
            Fluent.Button {
                enabled: control.page > 0
                text: Theme.I18n.tr("usage.prevPage", "上一页")
                onClicked: { if (control.page > 0) control.page--; }
            }
            Fluent.Label {
                text: (control.page + 1) + " / " + control.totalPages
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
            }
            Fluent.Button {
                enabled: control.page < control.totalPages - 1
                text: Theme.I18n.tr("usage.nextPage", "下一页")
                onClicked: control.page++
            }
        }

        Item { Layout.fillWidth: true; Layout.fillHeight: true }

        // ==================== 编辑表单（列内展开卡；字段与校验逐条照 PricingEditModal.tsx:53/:67）====================
        // ⚠ 放在 rootCol **内部**而不是外挂 parent：MaskedDialog 的 default 属性是
        // bodyContent 别名（MaskedDialog.qml:20 → dialogBody.data），根下直接写子项即进
        // 内容槽；但本组件的内容根就是 rootCol，第二个根级子项会与之争夺同一槽位 ⇒
        // 用显式 parent 赋 control.contentItem 虽能显示，却绕开了布局（无 Layout.* 生效）。
        // 收进 rootCol 后它随其它行一起排布，尺寸/显隐走正常 Layout 语义。
        Components.AppCard {
            id: editCard
            Layout.fillWidth: true
            autoHeight: true
            visible: control.editing !== null

            ColumnLayout {
                width: parent.width
                spacing: Theme.Constants.spacing.s

                Fluent.Label {
                    text: control._isNewRow
                            ? Theme.I18n.tr("usage.addPricing", "新增定价")
                            : Theme.I18n.tr("usage.editPricing", "编辑定价") + " — " + String(control.editing ? control.editing.modelId : "")
                    type: Fluent.Enums.label.type_body_strong
                    color: Fluent.Enums.textColor.primary
                }
            GridLayout {
                columns: 2
                Layout.fillWidth: true
                columnSpacing: Theme.Constants.spacing.m
                rowSpacing: Theme.Constants.spacing.xs

                Fluent.Label { text: "模型 ID"; type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary }
                Components.AppTextField {
                    Layout.fillWidth: true
                    text: control.editing ? String(control.editing.modelId || "") : ""
                    readOnly: !control._isNewRow      // 上游编辑态 modelId 不可改（新增才可填）
                    onTextChanged: { var e = control.editing; if (e) { e.modelId = text; control.editing = e; } }
                }
                Fluent.Label { text: "displayName"; type: Fluent.Enums.label.type_caption; color: Fluent.Enums.textColor.secondary }
                Components.AppTextField {
                    Layout.fillWidth: true
                    text: control.editing ? String(control.editing.displayName || "") : ""
                    onTextChanged: { var e = control.editing; if (e) { e.displayName = text; control.editing = e; } }
                }
                Repeater {
                    model: [
                        { key: "inputCost", label: "输入 / 1M" },
                        { key: "outputCost", label: "输出 / 1M" },
                        { key: "cacheReadCost", label: "缓存读取 / 1M" },
                        { key: "cacheCreationCost", label: "缓存写入 / 1M" }
                    ]
                    delegate: RowLayout {
                        required property var modelData
                        Layout.fillWidth: true
                        spacing: Theme.Constants.spacing.m
                        Fluent.Label {
                            text: modelData.label
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                        }
                        Components.AppTextField {
                            Layout.fillWidth: true
                            text: control.editing ? String(control.editing[modelData.key] ?? "") : ""
                            onTextChanged: {
                                var e = control.editing;
                                if (e) { e[modelData.key] = text; control.editing = e; }
                            }
                        }
                    }
                }
            }
            Fluent.Label {
                visible: control.editError !== ""
                text: control.editError
                wrapMode: Text.Wrap
                Layout.fillWidth: true
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.statusLevel.getColor("error")
            }
            RowLayout {
                Item { Layout.fillWidth: true }
                Fluent.Button {
                    text: Theme.I18n.tr("common.cancel", "取消")
                    onClicked: { control.editing = null; control.editError = ""; }
                }
                Fluent.Button {
                    enabled: !control.saving
                    text: control.saving
                            ? Theme.I18n.tr("common.saving", "保存中...")
                            : Theme.I18n.tr("common.save", "保存")
                    onClicked: control._saveEdit()
                }
            }
            }
        }
    }

    // ==================== 删除确认框（文案键逐条照上游 :620-627）====================
    Components.ConfirmDialog {
        id: deleteConfirm
        level: Fluent.Enums.statusLevel.error
        title: Theme.I18n.tr("usage.deleteConfirmTitle", "确认删除")
        message: Theme.I18n.tr("usage.deleteConfirmDesc", "确定要删除此模型定价配置吗？此操作无法撤销。")
        confirmText: control.deleting ? Theme.I18n.tr("common.deleting", "删除中...")
                                      : Theme.I18n.tr("common.delete", "删除")
        onConfirmed: control._deleteConfirmed()
    }
}