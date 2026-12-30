import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import "./mock.js" as Mock
import "./promptApps.js" as PromptApps
import "../../theme" as Theme
import PrismQML as Fluent

// 提示词管理页（Phase 3B）。对照上游 src/components/prompts/（PromptLibrary +
// PromptListItem + PromptFormPanel/PromptPageFrame）的最小可运行子集。
//
// 数据契约（逐字核对上游 src/lib/api/prompts.ts promptsApi）：
//   get_prompts    { app }               → Record<string, Prompt>（对象 map，键=id）
//   upsert_prompt  { app, id, prompt }   → void
//   delete_prompt  { app, id }           → void
//   enable_prompt  { app, id }           → void（切换启用态）
//   get_prompt_file_location { app }     → { path, displayPath }（camelCase，
//                                          backend commands/prompt.rs:73-78）
//   open_prompt_folder  { app }          → bool（目录不存在会先建，prompt.rs:91-99）
//   copy_text_to_clipboard { text }      → void（host/mod.rs:1099）
// Prompt：{ id, name, content, description?, enabled, createdAt?, updatedAt? }
// （src/lib/api/prompts.ts Prompt interface 原文）。
Item {
    id: page

    property string currentApp: "claude"
    property var prompts: []          // Prompt 数组（按名称排序）
    property string selectedId: ""    // 当前选中查看的提示词 id
    // 几何取证口（2026-12-28 空态单第二轮）：壳 proxyReadProperty 可读本串，
    // 一次取回父链逐层 x/width——查「prompts 空态偏右 70px」到底哪一层少宽度。
    // 逐层读数带**列布局内部坐标**：根 ColumnLayout（id: rootCol）与其空态子项
    // （emptyProbe 目标）的 x/width——排查「文字中心偏右 70」到底哪层偏。
    readonly property string geomProbe: {
        function fmt(o) { return o ? ("x=" + Math.round(o.x) + ",w=" + Math.round(o.width)) : "null" }
        var root = page.parent
        var col = emptyProbe.parent
        return "page[" + fmt(page) + "] parent[" + fmt(root) + "]"
             + " rootCol[" + fmt(col) + "]"
             + " emptyItem[" + fmt(emptyProbe) + "]"
             + " innerText[" + fmt(emptyTextInner) + ",gx=" + Math.round(emptyTextInner.mapToItem(page, 0, 0).x) + "]"
             + " colX=" + (col ? col.x : -1)
    }
    // 取证入口（2026-12-28 UI 缺陷单）：壳 proxySetProperty 赋非空串即打开新增
    // 表单对话框（对话框像素取证用，同 ProvidersPage.probeOpenForm 先例）。
    property string probeOpenForm: ""
    onProbeOpenFormChanged: {
        if (probeOpenForm !== "") {
            formDialog.openFor(null, page.currentApp)
            probeOpenForm = ""
        }
    }
    property string loadError: ""
    property bool loading: false
    // ---- V1.3 P 批：搜索（P3）＋应用清单（P4）＋目标文件位置（P2）----
    property string searchQuery: ""           // 原始输入；过滤前 trim+toLowerCase
    readonly property var appItems: PromptApps.promptApps   // 17 个支持 prompts 的应用
    property var fileLocation: null           // { path, displayPath } | null
    property var fileContent: null            // 当前应用提示词文件的原文 | null（P1 三态判定输入）
    property bool _importing: false           // 导入在途写锁（对齐上游 beginWrite）
    property bool _fileContentLoaded: false   // 文件原文是否已取过一轮（首屏不闪「不存在」）
    readonly property var _notify: Components.Toast {}

    // 挂载即拉取（v1310 route-smoke 实测 prompts 槽 delta=0 的根因）：上游
    // PromptPanel.tsx:146-148 `useEffect(() => { if (open) void runExternalReload(); },
    // [appId, open, …])` 且 open 缺省 true（:38）⇒ 面板一挂载就重载列表。本端原先
    // 只有 onCurrentAppChanged: refresh()，而 currentApp 恒为默认 "claude" 从不变化
    // ⇒ 挂载后一次都不拉。此处补上等价的首次加载。
    Component.onCompleted: {
        Mock.ensureRegistered(Api)
        refresh()
    }

    onCurrentAppChanged: refresh()

    function _sorted(list) {
        var arr = [];
        for (var id in list) arr.push(list[id]);
        arr.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
        return arr;
    }

    function refresh() {
        loading = true;
        loadError = "";
        var app = currentApp;
        Api.invoke("get_prompts", { app: app }).then(function (map) {
            if (page.currentApp !== app) return; // 切 tab 丢弃过期结果
            page.prompts = page._sorted(map || {});
            // 选中项失效（或首次加载时为空）→ 自动选中当前启用项；没有启用项则选第一条。
            // 否则右侧预览卡片永远是一块空白（有数据截图实测），用户点过某行才有内容。
            var still = page.prompts.some(function (p) { return p.id === page.selectedId; });
            if (!still) {
                var pick = "";
                for (var i = 0; i < page.prompts.length; ++i)
                    if (page.prompts[i].enabled === true) { pick = page.prompts[i].id; break; }
                if (pick === "" && page.prompts.length > 0) pick = page.prompts[0].id;
                page.selectedId = pick;
            }
            page.loading = false;
        }).catch(function (e) {
            if (page.currentApp !== app) return; // 同上：过期请求的错误也不落屏
            page.loading = false;
            page.loadError = e && e.message ? e.message : String(e);
        });
        loadFileLocation();
        loadFileContent();   // P1：三态判定要读文件原文（与位置同批取，失败各自降级）
    }

    // ==================== V1.3 P3：搜索 ====================
    // 过滤谓词照抄上游 filterPromptEntries（PromptLibrary.tsx:31-42）：
    // recordId / id / name / description / content 任一 toLocaleLowerCase 后 includes
    // 命中即保留；query 先 trim + toLocaleLowerCase，空则原样返回全部。
    function _filtered() {
        var normalized = String(page.searchQuery).trim().toLowerCase();
        if (!normalized) return page.prompts;
        var out = [];
        for (var i = 0; i < page.prompts.length; ++i) {
            var p = page.prompts[i];
            var fields = [String(p.id), String(p.id || ""), String(p.name || ""),
                          String(p.description || ""), String(p.content || "")];
            for (var j = 0; j < fields.length; ++j) {
                if (fields[j].toLowerCase().indexOf(normalized) >= 0) { out.push(p); break; }
            }
        }
        return out;
    }

    readonly property var visiblePrompts: _filtered()

    // ==================== V1.3 P2：目标文件位置 ====================
    // 失败不打挂整页（与 MCP 不可读条目同款降级）：置 null，菜单项各自再判。
    function loadFileLocation() {
        var app = currentApp;
        Api.invoke("get_prompt_file_location", { app: app }).then(function (loc) {
            if (page.currentApp !== app) return;
            page.fileLocation = (loc && typeof loc === "object") ? loc : null;
        }).catch(function () {
            if (page.currentApp !== app) return;
            page.fileLocation = null;
        });
    }

    function openFolder() {
        var app = currentApp;
        Api.invoke("open_prompt_folder", { app: app })
            .catch(function (e) {
                page._notify.show(Theme.I18n.tr("prompts.openFolderFailed", "没能打开文件夹"),
                                  String((e && e.message) || e), "error");
            });
    }

    // 复制的是**完整路径** path（不是 displayPath 的 ~ 缩写形）——上游 usePromptPageCommon.ts:43
    // 明确传 location.data?.path；提示文案用 copiedPath{path}。失败只 error toast
    // （promptUtils.copyText :117-124 catch 后返回 false，页面给 copyFailed）。
    function copyFilePath() {
        if (!page.fileLocation || !page.fileLocation.path) return;
        var text = String(page.fileLocation.path);
        Api.invoke("copy_text_to_clipboard", { text: text })
            .then(function () {
                page._notify.show(Theme.I18n.fmt("prompts.copiedPath", { path: text }), "", "success");
            })
            .catch(function (e) {
                page._notify.show(Theme.I18n.tr("prompts.copyFailed", "没能复制到剪贴板"),
                                  String((e && e.message) || e), "error");
            });
    }

    // ==================== V1.3 P1：导入现有内容 ====================
    // 上游 PromptPanel.handleImport :357-378——读的是应用自己的提示词文件（后端直接
    // read_to_string 既定路径，不经文件选择器），成功后 toast ＋ reload。返回值是
    // **新条目的 id**（backend services/prompt.rs:256 `Ok(id)`），不是内容字符串。
    // 三态判定文案见 _importReason（照上游 :456-470）。
    function loadFileContent() {
        var app = currentApp;
        page._fileContentLoaded = false;      // 切应用后重新判定，不用旧应用的状态
        Api.invoke("get_current_prompt_file_content", { app: app }).then(function (text) {
            if (page.currentApp !== app) return;   // 过期请求丢弃（同 refresh 的代际判断）
            page.fileContent = (typeof text === "string") ? text : null;
            page._fileContentLoaded = true;
        }).catch(function () {
            if (page.currentApp !== app) return;
            page.fileContent = null;               // 读不到按「不存在」处理（上游 fileText===null 分支）
            page._fileContentLoaded = true;
        });
    }

    // 三态判定，照抄上游 PromptPanel.tsx:456-470：
    // fileText === null → missing；trim 后为空 → empty；与库里某条 content.trim() 全等
    // → duplicate（带那条的名字）。全不命中返回 ""。
    function _importReason() {
        var fileName = PromptApps.promptFileName(currentApp);
        var text = page.fileContent;
        if (text === null || text === undefined)
            return Theme.I18n.fmt("prompts.importReason.missing", { file: fileName });
        if (String(text).trim() === "")
            return Theme.I18n.fmt("prompts.importReason.empty", { file: fileName });
        var trimmed = String(text).trim();
        for (var i = 0; i < page.prompts.length; ++i) {
            var p = page.prompts[i];
            if (String(p.content || "").trim() === trimmed)
                return Theme.I18n.fmt("prompts.importReason.duplicate", { name: p.name || p.id });
        }
        return "";
    }

    // 绑定入口包装：文件原文还在加载时（fileContent===null 且尚未取过）不显示任何原因，
    // 避免首屏闪一下「不存在」。_fileContentLoaded 由 loadFileContent 的两条出口置位。
    function _importReasonText() {
        if (!page._fileContentLoaded) return "";
        return page._importReason();
    }

    // 导入按钮的启用条件：三态里有两态（不存在／空）本来就不该点，duplicate 上游允许点
    // （只在文案里提示重复）。所以只有 missing/empty 才禁用。
    readonly property bool _importBlocked: {
        var t = page.fileContent;
        return t === null || t === undefined || String(t).trim() === "";
    }

    function importCurrent() {
        if (_importing) return;
        var app = currentApp;
        _importing = true;
        Api.invoke("import_prompt_from_file", { app: app }).then(function (id) {
            _importing = false;
            if (page.currentApp !== app) return;
            refresh();     // 上游 usePromptActions.ts:293-295 reload；loadFileLocation 随 refresh 一并重取
            var path = page.fileLocation ? page.fileLocation.displayPath : "";
            _notify.show(Theme.I18n.fmt("prompts.toast.imported", { path: path }), "", "success");
        }).catch(function (e) {
            _importing = false;
            if (page.currentApp !== app) return;
            _notify.show(Theme.I18n.tr("prompts.importFailed", "导入失败"),
                         String((e && e.message) || e), "error");
        });
    }

    function _selected() {
        for (var i = 0; i < page.prompts.length; ++i)
            if (page.prompts[i].id === page.selectedId) return page.prompts[i];
        return null;
    }

    // ==================== UI ====================
    ColumnLayout {
        anchors.fill: parent
        spacing: Fluent.Enums.spacing.xl
        Layout.topMargin: Theme.Constants.contentPadding
        // 【D-MARGIN 口径统一】左右留白 24px（Theme.Constants.contentPadding，
        // 上游各页 px-6＝24px 同款；本仓 McpPage/SkillsPage 的 toolRow、
        // ProvidersPage D-MARGIN 均此口径）。为什么加在顶层子项而不是根容器：
        // ColumnLayout 派生自 Item、**没有 padding 属性**（route-smoke 实测六页
        // 全报 "Cannot assign to non-existent property rightPadding"）；能承载
        // padding 的是 Flow/Control 系子项自身，布局子项则用 Layout.* 附件。

        // ---- 工具行：应用选择 ＋ 刷新 ＋ 更多 ＋ 新增 ----
        // P4 形态裁决：上游 17 个应用**不是平铺 tab，而是下拉选择器**
        // （PromptPageFrame.tsx:221-300 PromptAppPicker＝Popover＋Button 触发器，
        // 弹层内逐条列出并显示每个应用的条数）。所以这里改用 ComboBox 跟随上游，
        // 而不是把 SegmentedControl 撑到 17 格再换行——后者在宽窗口下与现状差得更远
        // （17 个文字按钮即使折成两行也和上游的「一个按钮＋弹层」长得完全不一样），
        // 且省掉了 MCP 工具行那类裁切问题。切换语义不变：onActivated → currentApp
        // → onCurrentAppChanged → refresh()（丢弃过期请求的逻辑原样保留）。
        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.xl

            Fluent.ComboBox {
                id: appPicker
                // 限宽 220 防抢占整行宽度导致右侧主按钮被裁（用户截图实证右缘超窗）
                // model 形态照仓内既有先例（ProviderFormDialog.qml:289-293 直接给字符串
                // 数组），不假设 {text} 对象形状——PrismQML ComboBox 对对象 model 的取值
                // 约定未在本仓验证过，能用最简的就用最简。
                model: PromptApps.promptApps.map(function (item) { return item.text; })
                Layout.preferredWidth: 220
                currentIndex: Math.max(0, PromptApps.indexOfApp(page.currentApp))
                onActivated: function (index) {
                    var item = page.appItems[index];
                    if (!item) return;
                    page.currentApp = item.key;
                }
            }

            Item { Layout.fillWidth: true }

            // 主操作固定右上（用户截图实证旧形态挤一行致按钮被右缘裁半）
            Components.AppButton {
                primary: true
                text: Theme.I18n.tr("prompts.add", "添加提示词")
                icon: Fluent.Enums.iconPath + "Add.svg"
                onClicked: formDialog.openFor(null, page.currentApp)
            }
        }

        // 次级操作独立成行（间距与左侧对齐口径同规范 24px），窄屏自然换行不裁切
        Flow {
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            spacing: Theme.Constants.spacing.m

            Fluent.Button {
                text: "刷新"
                onClicked: page.refresh()
            }

            Fluent.Button {
                text: Theme.I18n.tr("prompts.openFolder", "打开所在文件夹")
                enabled: !!page.fileLocation
                onClicked: page.openFolder()
            }
            Fluent.Button {
                text: Theme.I18n.tr("prompts.copyFilePath", "复制文件路径")
                enabled: !!(page.fileLocation && page.fileLocation.path)
                onClicked: page.copyFilePath()
            }

            Components.AppButton {
                text: Theme.I18n.fmt("prompts.importCurrent",
                    { file: PromptApps.promptFileName(page.currentApp) })
                enabled: !page._importBlocked && !page._importing
                onClicked: page.importCurrent()
            }
            Fluent.Label {
                visible: page._importReasonText() !== ""
                Layout.maximumWidth: 320
                elide: Text.ElideRight
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
                text: page._importReasonText()
            }
        }

        // ---- V1.3 P3：搜索行 ----
        // 上游 search 属性由页面传入，列表为空时整块不渲染
        // （PromptPanel.tsx:517 `listEmpty ? null : {...}`）；命中数是 sr-only 的
        // role="status"（PromptPageFrame.tsx:210-215，屏幕阅读器用）——本端改为可见
        // 文本，与 MCP 页 G2 的做法一致（那边也是把计数显性化）。
        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            visible: !page.loading && page.loadError === "" && page.prompts.length > 0
            spacing: Fluent.Enums.spacing.m

            Fluent.LineEdit {
                id: searchField
                Layout.preferredWidth: 300
                Layout.maximumWidth: 300   // 同 AppsPage.qml:253：防 RowLayout 拉伸
                inputType: Fluent.Enums.input.type_search
                placeholderText: Theme.I18n.tr("prompts.searchPlaceholder", "搜索名称、说明或正文")
                onTextEdited: page.searchQuery = text
            }

            Components.AppButton {
                visible: String(page.searchQuery).trim() !== ""
                text: Theme.I18n.tr("prompts.clearSearch", "清除搜索")
                onClicked: {
                    searchField.text = "";
                    page.searchQuery = "";
                }
            }

            Fluent.Label {
                type: Fluent.Enums.label.type_caption
                color: Fluent.Enums.textColor.secondary
                // 上游 resultCount 走 aria（sr-only），此处显性化为可见文案；
                // 仅在有搜索词时显示（无词时列表标题已足够）。
                visible: String(page.searchQuery).trim() !== ""
                text: page.visiblePrompts.length === 0
                      ? Theme.I18n.fmt("prompts.noSearchResults", { query: String(page.searchQuery).trim() })
                      : Theme.I18n.fmt("prompts.searchFound", { count: page.visiblePrompts.length })
            }
        }

        // 错误状态（P0-A 共用件；文案逐字保留，重试接回原 page.refresh()）
        // 审计①：loadError 源自 catch(e).message（:75/:542）⇒ 机器原文，拆 detail。
        Components.AppErrorNotice {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.loadError !== ""
            Layout.fillWidth: true
            message: "加载提示词失败"
            detail: page.loadError
            retryText: "重试"
            onRetryRequested: page.refresh()
        }

        // 空态（库里真没有条目）
        // 形态定稿（2026-12-28 六轮取证，宿主探针 SNAP_SEQ_READ 读数为准）：
        //   「Item 容器（显式绑 page.width/height）＋内部 Text anchors.centerIn」。
        // 为什么不用 Components.EmptyState：它 implicitWidth 固定 300、内部再
        //   anchors.centerIn（EmptyDataState.qml:23），本宿主窄窗档内层居中失效。
        // 为什么不用 Layout.fillWidth：探针读到该写法下本 Item width=1099 > 父根列
        //   951（ColumnLayout 未把 fillWidth 子项夹进容器宽）⇒ 内层按溢出宽居中，
        //   文字中心右移 ≈35px（实测偏右 70px）。改显式绑 page 宽高后两档窗口
        //   实测偏差 ≤3px（1000×800 −3、1280×800 −3）。
        // 可见条件与文案逐字未动。
        // layout-fill-exempt：本 Item 在 ColumnLayout 里**故意不用** Layout.fillWidth/
        // Height——探针实测该写法下它拿到 width=1099＞父根列 951（见上注），显式绑
        // page 宽高才是对的。豁免标记见 tools/check-layout-fill.mjs:12 约定。
        Item {
            id: emptyProbe   // layout-fill-exempt
            width: page.width
            height: page.height
            visible: !page.loading && page.loadError === "" && page.prompts.length === 0

            Text {
                id: emptyTextInner
                anchors.centerIn: parent
                width: Math.min(implicitWidth, parent.width)
                horizontalAlignment: Text.AlignHCenter
                text: "还没有提示词，点「添加提示词」新建。"
                color: Fluent.Enums.secondaryForeground
                font.pixelSize: Fluent.Enums.typography.body
            }
        }

        // 主区：左列表右内容。P3：可见集改为搜索过滤后的结果；有词零命中时整块隐藏
        // （上游 listEmpty 只看库空与否，但 PromptLibrary.tsx:66-71 另有一条
        // noSearchResults 文案承担「搜不到」的提示——本端把它放在搜索行的计数位上，
        // 见上方 RowLayout，避免两处同时说话）。
        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            id: mainArea
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: page.loadError === "" && page.visiblePrompts.length > 0
            spacing: Fluent.Enums.spacing.xl

            // ---- 列表 ----
            Fluent.ScrollArea {
                Layout.preferredWidth: 320
                Layout.fillHeight: true

                ColumnLayout {
                    width: parent ? parent.width : 0
                    spacing: Fluent.Enums.spacing.m

                    // P3：迭代搜索过滤后的集合。modelData 直接就是 Prompt 对象
                    // （QML Repeater 对 var 数组模型逐元素给 modelData），故不再用
                    // page.prompts[index] 二次索引——过滤后两个数组下标已不对应。
                    Repeater {
                        model: page.visiblePrompts

                        delegate: Components.AppCard {
                            id: item
                            required property int index
                            required property var modelData

                            readonly property var prompt: item.modelData
                            readonly property bool selected: page.selectedId === prompt.id

                            Layout.fillWidth: true
                            // PKG-prompts：手拼三件套+整卡 MouseArea → AppCard
                            // （clickEnabled+clicked()，同一赋值目标不变）。
                            // 高度改由 Card.autoHeight 按内容自撑：旧公式
                            // col.implicitHeight + spacing.l*2 在动作行加入后低估，
                            // 按钮溢出卡片压住下一行（有数据截图实测）。
                            autoHeight: true
                            clickEnabled: true
                            cardType: selected ? Fluent.Enums.card.type_hover
                                               : Fluent.Enums.card.type_default
                            onClicked: page.selectedId = item.prompt.id

                            ColumnLayout {
                                id: col
                                // Card.autoHeight 契约（Card.qml:30 注释）：内容用
                                // width: parent.width 自然堆叠撑高，不要 anchors.fill
                                // （fill 的子项不计入 childrenRect）。
                                width: parent.width
                                spacing: Fluent.Enums.spacing.xs

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Fluent.Enums.spacing.s

                                    Fluent.Label {
                                        Layout.fillWidth: true
                                        text: item.prompt.name || ""
                                        elide: Text.ElideRight
                                        font.pixelSize: Fluent.Enums.typography.body
                                        font.bold: item.selected
                                    }

                                    Rectangle {
                                        visible: item.prompt.enabled === true
                                        // card-exempt: pill 药丸徽标——Tag/Badge 无 pill 形态，
                                        // 换控件即改视觉（ProviderCard.qml:74-79 同款豁免）。
                                        radius: Fluent.Enums.radius.pill
                                        color: Fluent.Enums.stateColor.selected
                                        implicitWidth: badgeText.implicitWidth + Fluent.Enums.spacing.l
                                        implicitHeight: badgeText.implicitHeight + Fluent.Enums.spacing.xs
                                        Fluent.Label {
                                            id: badgeText
                                            anchors.centerIn: parent
                                            text: "已启用"
                                            font.pixelSize: Fluent.Enums.typography.captionCompact
                                            customTextColor: Fluent.Enums.accentColor
                                        }
                                    }
                                }

                                Fluent.Label {
                                    visible: (item.prompt.description || "") !== ""
                                    Layout.fillWidth: true
                                    text: item.prompt.description || ""
                                    elide: Text.ElideRight
                                    font.pixelSize: Fluent.Enums.typography.captionCompact
                                    customTextColor: Fluent.Enums.secondaryForeground
                                }

                                RowLayout {
                                    spacing: Fluent.Enums.spacing.s
                                    // 动作行常驻（对齐上游 PromptListItem：启用/停用、编辑、
                                    // 更多恒在）。原先 visible: item.selected，选中后动态显隐
                                    // 时卡片高度未随内容更新，按钮溢出卡片压住下一行（有数据
                                    // 截图实测）。

                                    Fluent.Button {
                                        text: "编辑"
                                        onClicked: formDialog.openFor(item.prompt, page.currentApp)
                                    }
                                    Fluent.Button {
                                        text: item.prompt.enabled === true ? "禁用" : "启用"
                                        onClicked: page._toggleEnabled(item.prompt.id)
                                    }
                                    Fluent.Button {
                                        text: "删除"
                                        onClicked: page._askDelete(item.prompt)
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // ---- 内容查看 ----
            Fluent.Card {
                Layout.fillWidth: true
                Layout.fillHeight: true
                autoHeight: false

                ColumnLayout {
                    anchors.fill: parent
                    spacing: Fluent.Enums.spacing.l

                    readonly property var sel: page._selected()

                    Fluent.Label {
                        text: page._selected() ? (page._selected().name || "") : ""
                        font.pixelSize: Fluent.Enums.typography.subtitle
                        font.bold: true
                    }

                    Fluent.Label {
                        visible: page._selected() && (page._selected().description || "") !== ""
                        text: page._selected() ? (page._selected().description || "") : ""
                        wrapMode: Text.WordWrap
                        Layout.fillWidth: true
                        font.pixelSize: Fluent.Enums.typography.caption
                        customTextColor: Fluent.Enums.secondaryForeground
                    }

                    Fluent.TextEdit {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        multilineType: Fluent.Enums.input.multiline_plain
                        readOnly: true
                        text: page._selected() ? (page._selected().content || "") : ""
                    }
                }
            }
        }
    }

    // ==================== 对话框 ====================
    PromptFormDialog {
        id: formDialog
        onSaved: page.refresh()
    }

    Fluent.ConfirmDialog {
        id: deleteConfirm
        level: Fluent.Enums.statusLevel.error
        title: "删除提示词"
        confirmText: "删除"
        property string targetName: ""
        message: ""
        onConfirmed: page._deleteConfirmed()
    }

    property string _pendingDeleteId: ""

    // ==================== 操作 ====================
    function _upsert(app, id, prompt) {
        // 键名对齐上游 prompts.ts：upsert_prompt { app, id, prompt }；返回 void
        return Api.invoke("upsert_prompt", { app: app, id: id, prompt: prompt });
    }

    function _toggleEnabled(id) {
        // enable_prompt { app, id }（上游语义：切换/设置启用态）
        Api.invoke("enable_prompt", { app: page.currentApp, id: id })
            .then(function () { page.refresh(); })
            .catch(function (e) {
                loadErrorToast(e);
            });
    }

    function loadErrorToast(e) {
        page.loadError = e && e.message ? e.message : String(e);
    }

    function _askDelete(prompt) {
        page._pendingDeleteId = prompt.id;
        deleteConfirm.targetName = prompt.name || prompt.id;
        deleteConfirm.message = "确定删除「" + deleteConfirm.targetName + "」？删除后无法恢复。";
        deleteConfirm.open();
    }

    function _deleteConfirmed() {
        Api.invoke("delete_prompt", { app: page.currentApp, id: page._pendingDeleteId })
            .then(function () { page.refresh(); })
            .catch(loadErrorToast);
    }
}