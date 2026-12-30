import QtQuick
pragma ComponentBehavior: Bound
import QtQuick.Layouts
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock
import "./exportMarkdown.js" as ExportMd
import "./contentSearch.js" as ContentSearch
import PrismQML as Fluent

// 会话记录页（Phase 3C）。对照上游 src/components/sessions/（SessionManagerPage +
// SessionItem + reader/*）的最小可运行子集。
//
// 数据契约（逐字核对上游 src/lib/api/sessions.ts sessionsApi）：
//   list_sessions         （无参数）                    → SessionMeta[]
//   get_session_messages  { providerId, sourcePath }   → SessionMessage[]
// SessionMeta / SessionMessage 字段见 mock.js 头注释与 src/types.ts:676/856。
// 未做（后端亦未注册）：search_session_content 正文搜索、stream_session_messages
// 分块流、get_session_block_content 分页全文、delete_session(s)、export、launch。
// 本轮「搜索框」为前端本地过滤（标题/目录/sessionId，对齐 zh.json
// sessionManager.searchPlaceholder 语义的子集）。
//
// 挂载假设：外壳以 qmldir 模块（PagesSessions.SessionsPage）或文件路径加载；
// 根 Item，自带工具行。i18n：内置中文文案，不接外部翻译函数。
Item {
    id: page

    property var sessions: []          // SessionMeta[]
    property string appFilter: "all"   // "all" 或 providerId（对齐上游 SessionAppId 值域子集）
    property string query: ""
    property string loadError: ""
    property bool loading: false

    property var selectedSession: null     // SessionMeta
    property var messages: []              // SessionMessage[]
    property string detailError: ""
    property bool detailLoading: false
    readonly property var _notify: Components.Toast {}
    // 单会话用量汇总（get_session_usage_summary → UsageSummary camelCase；
    // totalRequests===0 或失败时不显示，对齐上游 SessionUsageSummary 的 return null）
    property var usageSummary: null    // 流式读取状态（V1.1）
    property var streamHeader: null        // TranscriptChunk header {total,turns,cached,parseMs}
    property int streamDoneBytes: 0        // done chunk 的 payloadBytes
    property string _streamingRequestId: ""
    property var _offChunk: null
    property var _offDone: null
    property var _offErr: null


    readonly property var appFilters: [
        { key: "all", text: "全部" },
        { key: "claude", text: "Claude" },
        { key: "codex", text: "Codex" },
        { key: "gemini", text: "Gemini" }
    ]

    property alias _contentDebounce: contentDebounceTimer

    Component.onCompleted: {
        Mock.ensureRegistered(Api);
        loadLastSync();
        loadPreferredTerminal();   // V1.3 D 批：终端显示名来源（见 _terminalDisplayName）
        loadSettingsSnapshot();    // V1.3 I 批：正文搜索开关的持久化状态
    }

    Component.onDestruction: {
        page._streamTeardown();
        page._unsubscribeIndexStatus();
        page.cancelContentSearch();
    }

    // 会话日志扫描最近一次完成时间（get_session_usage_last_sync → number|null；
    // backend host/mod.rs:513 reg_sync!，服务函数 session_usage.rs:69 未扫过时为 None）。
    // 上游消费点在 usage 页（UsageDashboard.tsx:507 相对时间文案），此处同语义显示在工具行。
    property var lastSyncAt: null

    function loadLastSync() {
        Api.invoke("get_session_usage_last_sync").then(function (ms) {
            page.lastSyncAt = (typeof ms === "number" && ms > 0) ? ms : null;
        }).catch(function () { page.lastSyncAt = null; });
    }

    readonly property string lastSyncLabel: {
        if (lastSyncAt === null) return "";
        // 对齐 zh.json usage.syncStatus：justNow / minutesAgo
        var minutes = Math.max(0, Math.floor((Date.now() - lastSyncAt) / 60000));
        return minutes < 1 ? "刚刚同步" : minutes + " 分钟前同步";
    }

    onAppFilterChanged: loadList()

    function loadList() {
        loading = true;
        loadError = "";
        Api.invoke("list_sessions").then(function (list) {
            page.sessions = Array.isArray(list) ? list : [];
            page.loading = false;
            page._contentOnLoadDone();      // V1.3 I：列表成功后同步正文索引
        }).catch(function (e) {
            page.loading = false;
            page.loadError = e && e.message ? e.message : String(e);
        });
    }

    // ==================== V1.3 I 批：会话正文搜索 ====================
    // 上游 hooks/useSessionContentSearch.ts ＋ SessionManagerPage.tsx:295-370/1061-1105/
    // 1521-1533；纯函数在 contentSearch.js（合并与高亮）。命令契约见 README
    // 「正文搜索方案」节第三节。**search_session_content 不是 Channel**：普通
    // invoke 拿完整结果，取消靠 fire-and-forget 发 cancel（sessions.ts:51-76）；
    // 只有进度是推送型（事件 session-index-status → IndexStatus{running,processed,total}）。
    property bool contentSearchEnabled: false
    property string _contentQuery: ""           // 防抖后的查询词（"" ＝ 不查）
    property var _contentHits: []               // ContentHit[]
    property var _indexStatus: null             // IndexStatus | null
    property string _contentError: ""
    property bool _contentSearching: false
    property string _contentRequestId: ""
    property var _offIndexStatus: null
    property bool _togglingContent: false
    property int _contentSeq: 0                 // 丢弃过期响应

    // settings 持久化字段（backend settings.rs:581-582，默认 false）。
    // save_settings 是**整对象替换语义还是合并语义已核实为合并**：
    // host/mod.rs:2030-2035 save_settings → commands/settings.rs:23-41
    // merge_settings_for_save(incoming, existing)，缺字段保留现有值——故只回传
    // 本字段不会抹掉其它设置。但 AppSettings 反序列化需要该键存在才有意义，
    // 因此仍按 get_settings 存底再改单字段回传（与既有页面同款保守做法）。
    property var _settingsSnapshot: null

    function loadSettingsSnapshot() {
        Api.invoke("get_settings").then(function (settings) {
            page._settingsSnapshot = (settings && typeof settings === "object")
                                     ? JSON.parse(JSON.stringify(settings)) : null;
            if (page._settingsSnapshot !== null
                && page._settingsSnapshot.sessionContentSearchEnabled === true
                && !page.contentSearchEnabled) {
                page.contentSearchEnabled = true;
                page._subscribeIndexStatus();
            }
        }).catch(function () { page._settingsSnapshot = null; });
    }

    function toggleContentSearch(enabled) {
        if (page._togglingContent) return;
        page._togglingContent = true;
        var next = (page._settingsSnapshot !== null)
                   ? JSON.parse(JSON.stringify(page._settingsSnapshot)) : {};
        next.sessionContentSearchEnabled = enabled;
        Api.invoke("save_settings", { settings: next }).then(function (saved) {
            page._togglingContent = false;
            page._settingsSnapshot = next;
            page.contentSearchEnabled = enabled;
            if (enabled) {
                page._subscribeIndexStatus();
                // 开启即触发一次索引同步（上游 effect 依赖 listUpdatedAt，
                // 开启后下一次列表加载会带上；这里补一次以立即可用）
                page.syncContentIndex();
            } else {
                page._unsubscribeIndexStatus();
                page._contentQuery = "";
                page._contentHits = [];
                page._indexStatus = null;
                // **只有保存成功才清索引**（上游 :350-364 `if (saved && !enabled)`）
                if (saved !== false) page.clearContentIndex();
            }
        }).catch(function (e) {
            page._togglingContent = false;
            page._notify.show(Theme.I18n.fmt("sessionManager.contentSearchToggleFailed",
                            { error: e && e.message ? e.message : String(e) }),
                              "", "error");
        });
    }

    function _subscribeIndexStatus() {
        if (page._offIndexStatus !== null) return;
        page._offIndexStatus = Api.onEvent("session-index-status", function (payload) {
            if (!payload) return;
            page._indexStatus = { running: payload.running === true,
                                  processed: Number(payload.processed) || 0,
                                  total: Number(payload.total) || 0 };
            // 进度到达即重查（上游 :88-93 invalidate ⇒ 重新执行查询）
            if (page._contentQuery !== "") page.runContentSearch(page._contentQuery);
        });
    }

    function _unsubscribeIndexStatus() {
        if (page._offIndexStatus !== null) { page._offIndexStatus(); page._offIndexStatus = null; }
    }

    // sync_session_index（无参）→ IndexStatus 快照；进度经 session-index-status 事件推送
    // （**已注册** host/mod.rs:1532-1534 → host/mod.rs:4179-4190 headless 版，事件名与
    // payload 同上游；未注入 emit_event 时照常同步、只是没人收到，emit_event 返 Ok(false)
    // 不报错）。故本页不能依赖事件才继续——查询本身独立工作。失败静默（上游同：
    // useSessionContentSearch.ts:113-115 失败只 console.warn）。
    function syncContentIndex() {
        if (!page.contentSearchEnabled) return;
        Api.invoke("sync_session_index").then(function (status) {
            if (status && typeof status === "object")
                page._indexStatus = { running: status.running === true,
                                      processed: Number(status.processed) || 0,
                                      total: Number(status.total) || 0 };
        }).catch(function () { /* 未注册/失败：不打扰用户 */ });
    }

    function clearContentIndex() {
        Api.invoke("clear_session_index").catch(function () { /* 失败只记日志级 */ });
    }

    // 列表每次加载成功后同步索引（上游 :107-115；空列表也要同步以清理外部已删会话）
    function _contentOnLoadDone() {
        page.syncContentIndex();
    }

    // 取消在途查询（sessions.ts:59-64 abort → cancel，fire-and-forget）
    function cancelContentSearch() {
        if (page._contentRequestId === "") return;
        var rid = page._contentRequestId;
        page._contentRequestId = "";
        Api.invoke("cancel_session_content_search", { requestId: rid })
            .catch(function () { /* 失败只 warn（上游 :61-62） */ });
    }

    function runContentSearch(query) {
        var trimmed = String(query || "").trim();
        if (trimmed === "" || !page.contentSearchEnabled) return;
        var seq = ++page._contentSeq;
        var rid = "cs-" + seq + "-" + Date.now();
        page._contentRequestId = rid;
        page._contentSearching = true;
        var providerIds = page.appFilter === "all" ? null : [page.appFilter];
        Api.invoke("search_session_content", { query: trimmed,
                                               providerIds: providerIds,
                                               requestId: rid })
            .then(function (result) {
                if (seq !== page._contentSeq) return;      // 过期响应丢弃
                page._contentSearching = false;
                var hits = (result && Array.isArray(result.hits)) ? result.hits : [];
                page._contentHits = hits;
                page._contentError = "";
                if (result && result.status && typeof result.status === "object")
                    page._indexStatus = { running: result.status.running === true,
                                          processed: Number(result.status.processed) || 0,
                                          total: Number(result.status.total) || 0 };
            })
            .catch(function (e) {
                if (seq !== page._contentSeq) return;
                page._contentSearching = false;
                // retry:false 语义：不自动重试，错误进空态提示（上游 :118-127/:1061-1078）
                page._contentError = (e && e.message) ? e.message : String(e);
                page._contentHits = [];
            });
    }

    // 重试（上游 :168-176：refetch ＋ 再 sync 一次——后端会删坏索引重建出空索引，
    // 只重查会一直零命中）
    function retryContentSearch() {
        page.runContentSearch(page.query);
        page.syncContentIndex();
    }

    onQueryChanged: {
        if (!page.contentSearchEnabled) return;
        var trimmed = page.query.trim();
        if (trimmed === "") {
            // 清空即时生效、不防抖（上游 :70-74）
            page._contentQuery = "";
            page._contentHits = [];
            page._contentError = "";
            page.cancelContentSearch();
            page._contentSeq += 1;
            page._contentSearching = false;
            return;
        }
        page._contentDebounce.restart();
    }

    Timer {
        id: contentDebounceTimer
        interval: 250          // SEARCH_DEBOUNCE_MS（useSessionContentSearch.ts:8-9）
        // 防抖到期＝上游的 setDebounced(next)（useSessionContentSearch.ts:68-78）：
        // 先把去空格后的查询词写进 _contentQuery（:113 声明处注明它就是"防抖后的
        // 查询词"），再用它发起检索。**这一行赋值原来缺失**，导致 filtered(:315)
        // 的 `_contentQuery === ""` 门恒真 ⇒ 只返回元数据命中、正文独有命中永不
        // 合并；:183 的"索引进度到达即重查"也永不触发。补齐即恢复上游行为。
        onTriggered: {
            page._contentQuery = page.query.trim();
            page.runContentSearch(page._contentQuery);
        }
    }

    // 元数据命中（前端本地过滤，保持既有实现）
    readonly property var _metaMatches: {
        var q = page.query.trim().toLowerCase();
        var out = [];
        for (var i = 0; i < page.sessions.length; ++i) {
            var s = page.sessions[i];
            if (page.appFilter !== "all" && s.providerId !== page.appFilter) continue;
            if (q !== "") {
                var hay = ((s.title || "") + " " + (s.projectDir || "") + " " + (s.sessionId || "")).toLowerCase();
                if (hay.indexOf(q) < 0) continue;
            }
            out.push(s);
        }
        out.sort(function (a, b) { return (b.lastActiveAt || 0) - (a.lastActiveAt || 0); });
        return out;
    }

    // 当前作用域内的全部会话（正文查询的 providerIds 与合并基准；上游 :295-298）
    readonly property var _scopedSessions: {
        var out = [];
        for (var i = 0; i < page.sessions.length; ++i) {
            var s = page.sessions[i];
            if (page.appFilter !== "all" && s.providerId !== page.appFilter) continue;
            out.push(s);
        }
        return out;
    }

    // 列表＝元数据命中 ＋ 正文独有命中（去重后统一按时间排序）。
    // 未开启正文搜索或无命中时等价于原来的本地过滤结果。
    readonly property var filtered: {
        if (!page.contentSearchEnabled || page._contentQuery === ""
            || page._contentHits.length === 0)
            return page._metaMatches;
        var providerIds = page.appFilter === "all" ? null : [page.appFilter];
        return ContentSearch.mergeContentHits(page._metaMatches, page._contentHits,
                                              page._scopedSessions, providerIds);
    }

    // 某会话的正文命中（getContentHitKey，useSessionContentSearch.ts:17-20）
    function contentHitOf(session) {
        if (!page.contentSearchEnabled || session === null || session === undefined)
            return null;
        var sp = (session.sourcePath !== undefined && session.sourcePath !== null)
                 ? String(session.sourcePath) : "";
        var key = String(session.providerId) + ":" + sp;
        for (var i = 0; i < page._contentHits.length; ++i) {
            var hit = page._contentHits[i];
            if (String(hit.providerId) + ":" + String(hit.sourcePath || "") === key)
                return hit;
        }
        return null;
    }

    // ==================== 宿主断言用查询口（2026-12-25 起，2026-12-27 改推导式） ====
    // 只读查询函数，供宿主经页面代理 invoke（proxyInvoke）。
    //   contentHitRowCount() —— 当前列表里「正文命中非空」的行数（**从数据推导**）
    //   filteredCount()     —— 当前列表（filtered）长度
    //   contentHitsCount()  —— 后端 search_session_content 回来的命中条数
    //   metaMatchCount()    —— 本地元数据过滤命中条数
    //   renderedRowCount()  —— 会话列表 Repeater 的实际条目数
    // 【为什么 2026-12-27 换掉手工计数】原实现由 delegate 在 onCompleted／
    // onDestruction／on_HitChanged 三处对 `_hitRowCount` 做加减。route-smoke 实测
    // **读数 2 而 filteredCount=1**（旧 delegate 在 filtered 变更的过渡期也被计进去，
    // flush DeferredDelete 之后仍未收敛），两轮假设（销毁乱序、重复计数）都没能解释
    // ⇒ 生命周期计数在本形态下不可靠。改为直接从 `page.filtered` 与 Repeater.count
    // 推导：不依赖 delegate 何时创建/销毁，读数与"真实存在的行"同源。
    // 【多口并读的意义不变】单看 contentHitRowCount 分不清三种「0」：列表本来就空／列表
    // 有行但无正文命中（键对不上或搜索未生效）／计数口径本身错。
    /// 当前列表中「正文命中非空」的行数（contentHitOf 非 null 即算）。
    /// 从数据推导，不依赖 delegate 生命周期。
    function contentHitRowCount() {
        var list = page.filtered;
        if (!list || typeof list.length !== "number") return 0;
        var n = 0;
        for (var i = 0; i < list.length; ++i) {
            if (list[i] !== null && list[i] !== undefined
                && page.contentHitOf(list[i]) !== null)
                ++n;
        }
        return n;
    }

    /// 会话列表 Repeater 的实际条目数（＝真正渲染出来的行数）。
    /// 与 hitRowCount/contentHitRowCount 并读可判「计数对不上是不是渲染层的锅」。
    function renderedRowCount() {
        return sessionRepeater ? sessionRepeater.count : -1;
    }

    /// 当前 filtered 列表长度（真实会渲染成行的数量）。
    function filteredCount() {
        return page.filtered.length
    }

    /// 后端正文搜索返回的命中条数（未与列表做 key 匹配前的原始量）。
    function contentHitsCount() {
        return page._contentHits.length
    }

    /// 本地元数据（标题/目录/id）过滤命中条数。
    function metaMatchCount() {
        return page._metaMatches.length
    }

    // ==================== V1.3 J 批：从摘录跳到命中消息 ====================
    // 上游四步（SessionItem.tsx:420-428 → SessionManagerPage.tsx:528-533/420-429 →
    // SessionReader.tsx:304-322 → :323-337/:759-772）。本端没有虚拟列表，改用
    // PrismQML ScrollArea 的公开 smoothScrollTo(y)（ScrollArea.qml:69；其 contentY
    // 是 readonly 镜像 :56，不能直接赋值），坐标经 mapToItem 换算到滚动内容坐标系。
    // 详情区滚动容器与消息 repeater 的引用（V1.3 J）。用 alias 而不是让函数直接引用
    // id，是为了让 requestJump 之类的页面级函数在 delegate 之外也能安全取用。
    property var _detailScrollArea: detailScrollArea
    property var _scrollContentRoot: detailContentRoot
    property var _messageRepeater: messageRepeater

    property var _jumpTarget: null          // 目标会话 SessionMeta
    property int _jumpTargetIndex: -1       // 目标消息下标
    property bool _jumpPending: false
    property int _flashIndex: -1            // 正在描边的气泡下标（-1＝无）

    // 精确居中（裁决②）：y ＝ 条目中心 − 视口高度/2，钳制交给 smoothScrollTo。
    // item.y 是相对其父项（ColumnLayout）的坐标，故先用 mapToItem 换到滚动内容根，
    // 免得 ColumnLayout 有外边距或前面还有别的块时算错（见 README「跳转方案」第二节）。
    function _jumpToIndex(index) {
        if (index < 0) return;
        var item = page._messageRepeater.itemAt(index);
        if (item === undefined || item === null) return;      // 尚未实例化：等下一次
        if (!detailScrollArea.flickableItem) return;
        var target;
        if (page._scrollContentRoot !== null && item.mapToItem)
            target = item.mapToItem(page._scrollContentRoot, 0, 0).y;
        else
            target = item.y;
        detailScrollArea.smoothScrollTo(
            ContentSearch.centeredScrollY(target, item.height, detailScrollArea.height));
    }

    // 单帧后取坐标（布局未完成时 y/height 可能是 0——时机问题，不涉及线程）
    Timer {
        id: jumpSettleTimer
        interval: 0
        onTriggered: page._jumpToIndex(page._jumpTargetIndex)
    }

    // 描边 2000ms 后清除（上游 SessionReader.tsx:324-330 setTimeout 语义）
    Timer {
        id: flashClearTimer
        interval: 2000
        onTriggered: page._flashIndex = -1
    }

    function tryJumpNow() {
        if (!page._jumpPending) return;
        if (page.detailLoading) return;               // 还在流式：等就绪回调
        if (page._jumpTargetIndex >= page.messages.length) return;   // 还没收到那条
        page._jumpPending = false;                    // 只做一次（上游 pendingMessageRef 同语义）
        page._flashIndex = page._jumpTargetIndex;
        flashClearTimer.restart();
        jumpSettleTimer.restart();
    }

    // 行内摘录点击：打开该会话并记下要跳的那条（上游 onOpenAt → openReader(s, idx)）
    function requestJump(meta, messageIndex) {
        var idx = Number(messageIndex);
        if (meta === null || meta === undefined || !(idx >= 0)) return;
        page._jumpTarget = meta;
        page._jumpTargetIndex = idx;
        page._jumpPending = true;
        var sameSession = page.selectedSession !== null
                          && page.sessionKey(page.selectedSession) === page.sessionKey(meta);
        if (sameSession && !page.detailLoading) page.tryJumpNow();
        else if (!sameSession) page.openSession(meta);   // openSession 内部会置 detailLoading
        // sameSession && detailLoading：正在流式，由就绪回调触发 tryJumpNow
    }

    // 索引进度提示文案（上游 :1521-1533 contentIndexing{processed,total}）    // 索引进度提示文案（上游 :1521-1533 contentIndexing{processed,total}）
    readonly property string _indexingLabel: {
        if (page._indexStatus === null || page._indexStatus.running !== true) return "";
        return Theme.I18n.fmt("sessionManager.contentIndexing",
                              { processed: page._indexStatus.processed,
                                total: page._indexStatus.total });
    }

    function openSession(meta) {
        page.selectedSession = meta;
        page.detailLoading = true;
        page.detailError = "";
        page.messages = [];
        page.usageSummary = null;
        page._streamingRequestId = "";
        // 用量与消息并行取；键名照上游 usage.ts:72 { appType, sessionId }；
        // 失败静默（无数据即不显示），不打挂消息读取
        Api.invoke("get_session_usage_summary", { appType: meta.providerId,
                                                  sessionId: meta.sessionId })
            .then(function (summary) {
                if (page.selectedSession !== null
                    && page.selectedSession.sessionId === meta.sessionId)
                    page.usageSummary = (summary && summary.totalRequests > 0)
                        ? summary : null;
            })
            .catch(function () { page.usageSummary = null; });
        // V1.1：优先走 stream_session_messages（Channel→事件通道）。
        // 命令返回 { requestId }，之后订阅 <cmd>:chunk / :done / :error（payload 含 requestId）。
        // backend 未注册/失败时按上游 loadTranscript 的回退语义
        // （lib/query/sessions.ts:133-136「一个 chunk 都没收到就失败时回退 get_session_messages」）
        // 落回一次性读取——现有非流式路径完整保留为后备。
        page._streamStart(meta);
    }

    function _streamStart(meta) {
        Api.invoke("stream_session_messages", { providerId: meta.providerId,
                                                sourcePath: meta.sourcePath })
            .then(function (resp) {
                if (page.selectedSession === null
                    || page.selectedSession.sessionId !== meta.sessionId) return;
                var rid = (resp && resp.requestId !== undefined) ? resp.requestId : null;
                if (rid === null) { page._streamFallback(meta); return; }
                page._streamingRequestId = rid;
                page._offChunk = Api.onEvent("stream_session_messages:chunk", function (payload) {
                    if (!payload || payload.requestId !== page._streamingRequestId) return;
                    page._applyChunk(payload);
                });
                page._offDone = Api.onEvent("stream_session_messages:done", function (payload) {
                    if (!payload || payload.requestId !== page._streamingRequestId) return;
                    page._streamTeardown();
                    page.detailLoading = false;
                    page.tryJumpNow();     // V1.3 J：流式收完即尝试跳转
                });
                page._offErr = Api.onEvent("stream_session_messages:error", function (payload) {
                    if (!payload || payload.requestId !== page._streamingRequestId) return;
                    var msg = payload.message !== undefined ? payload.message : "流式读取失败";
                    page._streamTeardown();
                    page.detailLoading = false;
                    page.detailError = msg;
                    page._jumpPending = false;   // 出错不再跳（目标可能根本不存在）
                });
            })
            .catch(function () {
                // 命令本身不可用（未注册/解析失败）→ 直接走后备
                if (page.selectedSession !== null
                    && page.selectedSession.sessionId === meta.sessionId)
                    page._streamFallback(meta);
            });
    }

    // 一个 chunk 都没收到就失败 → 回退（对齐上游 loadTranscriptOnce 分支）
    function _streamFallback(meta) {
        Api.invoke("get_session_messages", { providerId: meta.providerId,
                                             sourcePath: meta.sourcePath })
            .then(function (msgs) {
                if (page.selectedSession === null
                    || page.selectedSession.sessionId !== meta.sessionId) return;
                page.messages = Array.isArray(msgs) ? msgs : [];
                page.detailLoading = false;
                page.tryJumpNow();     // V1.3 J：后备路径读完也尝试跳转
            })
            .catch(function (e) {
                if (page.selectedSession === null
                    || page.selectedSession.sessionId !== meta.sessionId) return;
                page.detailLoading = false;
                page.detailError = e && e.message ? e.message : String(e);
                page._jumpPending = false;
            });
    }

    // chunk 合并语义逐字照上游 applyTranscriptChunk（lib/query/sessions.ts:67-85）：
    //   header   → 记下 total/turns/cached/parseMs
    //   messages → messages.splice(start, 0, ...messages)（按 start 定位插入）
    //   done     → done=true（payloadBytes 仅记录）
    //   error    → 抛错（此处转成 detailError）
    // 分批 append：每个 chunk 只做一次数组赋值，不在回调里做排序/格式化等重活。
    function _applyChunk(chunk) {
        var type = chunk.type;
        if (type === "header") {
            page.streamHeader = chunk;
            return;
        }
        if (type === "messages") {
            var next = page.messages.slice(0, chunk.start || 0);
            var incoming = Array.isArray(chunk.messages) ? chunk.messages : [];
            for (var i = 0; i < incoming.length; ++i) next.push(incoming[i]);
            page.messages = next;
            return;
        }
        if (type === "done") {
            page.streamDoneBytes = (chunk.payloadBytes !== undefined) ? chunk.payloadBytes : 0;
            return;
        }
        if (type === "error") {
            page.detailError = (chunk.message !== undefined) ? chunk.message : "流式读取失败";
            page._streamTeardown();
            page.detailLoading = false;
        }
    }

    function _streamTeardown() {
        page._streamingRequestId = "";
        if (page._offChunk) { page._offChunk(); page._offChunk = null; }
        if (page._offDone) { page._offDone(); page._offDone = null; }
        if (page._offErr) { page._offErr(); page._offErr = null; }
    }

    function closeSession() {
        page._jumpPending = false;      // V1.3 J：关详情即放弃待跳
        page._flashIndex = -1;
        page.selectedSession = null;
        page.messages = [];
        page.detailError = "";
        page.streamHeader = null;
        page.streamDoneBytes = 0;
        page._streamTeardown();   // 关页/切会话时丢弃旧 requestId 的迟到事件
    }

    // ---- V1.3 能力 B：reveal_session_path（PathChip.tsx:95-105 handleReveal）----
    // 上游 PathChip「在文件管理器中显示」按钮：失败 toast 原文案；本端无复制按钮
    // 需求（PathChip 的 copy 属能力外，未接），只接 reveal。失败只 toast 不打挂页面。
    function revealSessionPath(path) {
        if (!path) return;
        Api.invoke("reveal_session_path", { path: path })
            .catch(function (e) {
                page._notify.show("reveal_session_path",
                                  e && e.message ? e.message : String(e), "error");
            });
    }

    // ---- V1.3 D 批：一键恢复会话到终端（launch_session_terminal）----
    // 上游 SessionManagerPage.tsx:475-511 handleLaunch：resumeCommand 为空直接
    // 返回；成功 toast「已在 {{terminal}} 中运行恢复命令」；失败把恢复命令复制进
    // 剪贴板再 toast「无法打开 {{terminal}}：{{error}}。恢复命令已复制…」。
    // 终端名（上游 SessionManagerPage.tsx:448-454 terminalName）：**只在 macOS
    // 非 null**——`if (!isMac()) return null;` 然后取 settings.preferredTerminal
    // 经 settings.terminal.options.macos.<值> 映射显示名。返回 null 时上游按钮
    // 整体不渲染（SessionItem.tsx:301 `launchTerminal && hasCommand`）、点行内
    // 「复制」也只复制并提示"该平台暂不支持一键恢复"（:478-486）。本端照此收回：
    // 非 macOS 返回 null → 按钮隐藏。入参对齐 sessions.ts:160-170：
    // { command, cwd?, customConfig? }——cwd 传 projectDir，customConfig 不传。
    // ⚠️ 若将来决定在 Windows 上也开启一键恢复，只改这里：去掉下面的 isMac 早退、
    // 把 options 段换成 windows（词典已有 settings.terminal.options.windows.*）。
    function _terminalDisplayName() {
        if (Qt.platform.os !== "osx") return null;      // 上游 :449 同条件
        var value = "";
        try {
            var s = JSON.parse(page._settingsJson || "{}");
            if (s && typeof s.preferredTerminal === "string" && s.preferredTerminal !== "")
                value = s.preferredTerminal;
        } catch (e) { /* 设置读不到用默认名 */ }
        if (value === "") value = "terminal";
        var key = "settings.terminal.options.macos." + value;
        var label = Theme.I18n.tr(key, "");
        return (label === "" || label === key) ? value : label;
    }

    property string _settingsJson: ""

    function loadPreferredTerminal() {
        Api.invoke("get_settings").then(function (s) {
            page._settingsJson = (s && typeof s === "object") ? JSON.stringify(s) : "";
        }).catch(function () { page._settingsJson = ""; });
    }

    function launchResume(meta) {
        var command = (meta && meta.resumeCommand) ? String(meta.resumeCommand) : "";
        if (command === "") return;                 // 上游 :477-478 无命令直接返回
        var terminalName = page._terminalDisplayName();
        Api.invoke("launch_session_terminal", {
            command: command,
            cwd: (meta.projectDir !== undefined && meta.projectDir !== null)
                 ? String(meta.projectDir) : null
        }).then(function () {
            page._notify.show(Theme.I18n.fmt("sessionManager.launchedIn",
                                             { terminal: terminalName }), "", "success");
        }).catch(function (e) {
            // 上游 :503-506：失败先把恢复命令放进剪贴板（复制本身失败也不影响报错）
            try { Qt.application.clipboard.setText(command); } catch (e2) {}
            page._notify.show(Theme.I18n.fmt("sessionManager.launchFailed",
                            { terminal: terminalName,
                              error: e && e.message ? e.message : String(e) }), "", "error");
        });
    }

    // 「复制恢复命令」（上游 SessionItem.tsx:322-338 的 Copy 图标按钮 +
    // SessionManagerPage.tsx:813-826 onCopyResume）。可见条件与上游一致：
    // `hasCommand`（SessionItem.tsx:121/:322）——有 resumeCommand 就显示，
    // **与平台无关**（这正是非 macOS 用户的一键恢复替代路径）。提示文案按平台分流
    // （上游 :816-825）：有终端名用 resumeCommandCopied；否则用
    // resumeCopiedNoLaunch「…这个平台暂不支持一键恢复，请在项目目录下粘贴到终端运行」。
    // 复制成功 toast.success、失败 toast.error（上游 copyText :455-468）。
    // 剪贴板写法照本项目既有先例：Qt.application.clipboard.setText
    // （auth/LoginDialog.qml:307/328、本页 launchResume 失败分支）。
    function copyResume(meta) {
        var command = (meta && meta.resumeCommand) ? String(meta.resumeCommand) : "";
        if (command === "") return;                 // 上游 :814 无命令不动作
        var title = String((meta.title || meta.sessionId) || "");
        try {
            Qt.application.clipboard.setText(command);
        } catch (e) {
            page._notify.show(Theme.I18n.tr("common.error", "复制失败"), "", "error");
            return;
        }
        var key = page._terminalDisplayName() !== null
                  ? "sessionManager.resumeCommandCopied"
                  : "sessionManager.resumeCopiedNoLaunch";
        page._notify.show(Theme.I18n.tr(key, ""), "", "success");
        // aria 等价物（上游 copyResumeFor 带会话标题）留给 toolTip，不进 toast
        page._copyResumeTooltip = Theme.I18n.fmt("sessionManager.copyResumeFor",
                                                 { title: title });
    }

    property string _copyResumeTooltip: ""

    // ---- V1.3 E 批：删除会话（delete_session / delete_sessions）----
    // 上游入口：行内「删除…」（SessionItem.tsx:377-391 onDelete→openDelete([s],"row")）
    // 与多选底栏「删除 N 个会话…」（SessionManagerPage.tsx:1714 openDelete(selected,"bar")）。
    // 确认框 SessionDialogs.tsx:30-185；单删流 mutations.ts:577-632；批删流
    // SessionManagerPage.tsx:634-720 handleDeleteConfirm；可删性 utils.ts:70-107。
    // 命令契约（backend host/mod.rs:741/745 已注册）：
    //   delete_session {providerId,sessionId,sourcePath} → bool
    //   delete_sessions {items:[{providerId,sessionId,sourcePath}]} →
    //     [{providerId,sessionId,sourcePath,success,error?}]（camelCase，args.rs:216-233）
    property bool selectionMode: false
    // 选中集用 `${providerId}:${sessionId}:${sourcePath}` 键（getSessionKey，utils.ts:124）；
    // 本端约定以数组存（JSON 往返友好），元素同式
    property var selectedKeys: []
    property var deleteTargets: []      // 待确认删除的 SessionMeta[]（打开确认框即非空）
    property string _deleteSource: ""   // "row" | "bar"（对齐上游 DeleteSource，:707/:717/:727）
    property bool _deleting: false

    function sessionKey(s) {
        return s.providerId + ":" + s.sessionId + ":" + (s.sourcePath !== undefined
                                                         && s.sourcePath !== null
                                                         ? s.sourcePath : "");
    }

    // nativeDeleteHintKey（utils.ts:89-104）逐支照搬；key 全部用上游原名
    function _nativeDeleteHintKey(meta) {
        if (meta.providerId === "agy") {
            // agyDeleteBlocked（utils.ts:84-85）：只有 antigravity-cli/brain 路径能删
            return (!meta.sourcePath
                    || !/[\\/]antigravity-cli[\\/]brain[\\/]/.test(String(meta.sourcePath)))
                   ? "sessionManager.agyDeleteHint" : "";
        }
        if (meta.providerId === "openclaw") {
            // OpenClaw 数据库里的会话由它的 Gateway 管理；旧版 JSONL 仍可在这里删
            return (meta.sourcePath && String(meta.sourcePath).indexOf("openclaw-sqlite:") === 0)
                   ? "sessionManager.openclawDeleteHint" : "";
        }
        // NATIVE_DELETE_HINT_KEYS（utils.ts:70-78）
        var map = { mcode: "sessionManager.mcodeDeleteHint",
                    dsh: "dsh.deleteSessionHint",
                    copilot: "sessionManager.copilotDeleteHint",
                    workbuddy: "workbuddy.deleteSessionHint",
                    codebuddy: "sessionManager.codebuddyDeleteHint",
                    zcode: "sessionManager.zcodeDeleteHint",
                    qoder: "qoder.deleteSessionHint" };
        return map[meta.providerId] !== undefined ? map[meta.providerId] : "";
    }

    // canDeleteSession（utils.ts:106-107）：有 sourcePath 且无原生删除提示
    function canDelete(meta) {
        return Boolean(meta.sourcePath) && _nativeDeleteHintKey(meta) === "";
    }

    // 不能删时的提示语（SessionItem.tsx:142-146 deleteReason；fallback 为上游
    // defaultValue「请在 MiniMax Code 中删除」——mcode 是唯一无专属 hint key 的兜底场景）
    function deleteHintText(meta) {
        var key = _nativeDeleteHintKey(meta);
        if (key === "") return "";
        return Theme.I18n.tr(key, "请在 MiniMax Code 中删除");
    }

    // 标题（formatSessionTitle，utils.ts:209-215：title→目录名→sessionId 前 8 位）
    function _displayTitle(meta) {
        var t = String(meta.title || "").trim();
        if (t !== "") return t;
        var dir = String(meta.projectDir || "").trim().replace(/[\\/]+$/, "");
        if (dir !== "") {
            var parts = dir.split(/[\\/]/).filter(function (p) { return p !== ""; });
            if (parts.length > 0) return parts[parts.length - 1];
            return dir;
        }
        return String(meta.sessionId || "").slice(0, 8);
    }

    // APP_DISPLAY_NAME 子集（AppGlyph.tsx:7-27）；未知 providerId 原样显示
    readonly property var _appDisplayNames: ({
        claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI",
        grokbuild: "Grok Build", opencode: "OpenCode", openclaw: "OpenClaw",
        hermes: "Hermes", pi: "Pi", mcode: "MiniMax Code", kimi: "Kimi Code",
        dsh: "DeepSeek Harness", qoder: "Qoder CLI", agy: "Antigravity",
        omp: "Oh My Pi", copilot: "GitHub Copilot CLI",
        workbuddy: "WorkBuddy", codebuddy: "CodeBuddy CLI", zcode: "ZCode"
    })

    // 多选：enterSelection / exitSelection / toggleSelected（SessionManagerPage.tsx:550-573）
    function enterSelection(session) {
        page.selectionMode = true;
        page.selectedKeys = (session !== undefined && session !== null
                             && page.canDelete(session))
                            ? [page.sessionKey(session)] : [];
    }

    function exitSelection() {
        page.selectionMode = false;
        page.selectedKeys = [];
    }

    function toggleSelected(meta, checked) {
        if (!page.canDelete(meta)) return;      // 上游 :567 不可删的行不响应勾选
        var key = page.sessionKey(meta);
        var next = page.selectedKeys.slice();
        var at = next.indexOf(key);
        if (checked && at < 0) next.push(key);
        else if (!checked && at >= 0) next.splice(at, 1);
        page.selectedKeys = next;
    }

    // selectedSessions（:576-581）：选中键 ∩ 当前列表且可删
    readonly property var selectedSessions: {
        var out = [];
        for (var i = 0; i < page.filtered.length; ++i) {
            var s = page.filtered[i];
            if (page.selectedKeys.indexOf(page.sessionKey(s)) >= 0
                && page.canDelete(s))
                out.push(s);
        }
        return out;
    }

    function openDelete(targets) {
        var deletable = targets.filter(function (s) { return page.canDelete(s); });
        if (deletable.length === 0) return;     // 上游 :593-594
        page.deleteTargets = deletable;
        page._deleteDialog.open();
    }

    function closeDeleteConfirm() {
        page.deleteTargets = [];
        page._deleteSource = "";
    }

    // 确认框正文（SessionDialogs.tsx:88-185 的 message 等价物）：
    // 「按应用列后果」段拼进 message（本端 ConfirmDialog 只有单条 message）。
    // 文案逐字照 upstream defaultValue：lead + 每应用一行「名字：后果」。
    readonly property string deleteConfirmMessage: {
        if (page.deleteTargets.length === 0) return "";
        var lead = Theme.I18n.tr("sessionManager.deleteLead", "");
        var lines = [lead];
        var perApp = {};
        for (var i = 0; i < page.deleteTargets.length; ++i) {
            var app = String(page.deleteTargets[i].providerId || "");
            perApp[app] = (perApp[app] || 0) + 1;
        }
        for (var id in perApp) {
            var name = page._appDisplayNames[id] !== undefined ? page._appDisplayNames[id] : id;
            var consequence;
            if (id === "claude")
                consequence = Theme.I18n.tr("sessionManager.consequenceClaude", "");
            else if (id === "codex")
                consequence = Theme.I18n.tr("sessionManager.consequenceCodex", "");
            else if (id === "grokbuild")
                consequence = Theme.I18n.tr("sessionManager.consequenceGrok", "");
            else
                consequence = Theme.I18n.fmt("sessionManager.consequenceGeneric", { app: name });
            var appNameLabel = page.deleteTargets.length === 1
                               ? name
                               : Theme.I18n.fmt("sessionManager.deleteAppCount",
                                                { app: name, count: perApp[id] });
            lines.push(appNameLabel + "：" + consequence);
        }
        return lines.join("\n");
    }

    // handleDeleteConfirm（SessionManagerPage.tsx:604-720）
    function confirmDelete() {
        var targets = page.deleteTargets.filter(function (s) { return page.canDelete(s); });
        var source = page._deleteSource;
        page.closeDeleteConfirm();
        if (targets.length === 0 || page._deleting) return;

        if (targets.length === 1) {
            // ---- 单删（上游 :610-632；toast 在 mutation onSuccess/onError，
            //      mutations.ts:586-631——成功先取被删会话标题再 toast sessionDeletedNamed/
            //      sessionDeleted，失败 toast deleteFailed{error}）----
            var target = targets[0];
            page._deleting = true;
            var deletedTitle = String(target.title || target.summary || "").trim();
            Api.invoke("delete_session", { providerId: target.providerId,
                                           sessionId: target.sessionId,
                                           sourcePath: target.sourcePath })
                .then(function () {
                    // 乐观移除（mutations.ts:595-604 setQueryData filter）+ 退出选中
                    var next = page.sessions.filter(function (s) {
                        return page.sessionKey(s) !== page.sessionKey(target);
                    });
                    page.sessions = next;
                    var sel = page.selectedKeys.filter(function (k) {
                        return k !== page.sessionKey(target);
                    });
                    page.selectedKeys = sel;
                    if (source === "bar") page.exitSelection();   // 上游 :628 无条件退出选择
                    // 正在查看被删会话 → 关闭详情（上游 :629-630 readerKey 命中才关）
                    if (page.selectedSession !== null
                        && page.sessionKey(page.selectedSession) === page.sessionKey(target))
                        page.closeSession();
                    // invalidateQueries(["sessions"])（mutations.ts:609）等价：重新拉列表
                    page.loadList();
                    page.loadLastSync();
                    page._deleting = false;
                    page._notify.show(Theme.I18n.fmt("sessionManager.sessionDeletedNamed",
                                                     { title: deletedTitle }), "", "success");
                })
                .catch(function (e) {
                    page._deleting = false;
                    page._notify.show(Theme.I18n.fmt("sessionManager.deleteFailed",
                        { error: (e && e.message) ? e.message : String(e) }), "", "error");
                });
            return;
        }

        // ---- 批删（上游 :634-720）----
        page._deleting = true;
        var items = targets.map(function (s) {
            return { providerId: s.providerId, sessionId: s.sessionId,
                     sourcePath: s.sourcePath };
        });
        Api.invoke("delete_sessions", { items: items })
            .then(function (results) {
                var list = Array.isArray(results) ? results : [];
                var deletedKeys = [];
                var failedErrors = [];
                for (var i = 0; i < list.length; ++i) {
                    var r = list[i];
                    if (r.success) {
                        deletedKeys.push(r.providerId + ":" + r.sessionId + ":"
                                         + (r.sourcePath !== undefined && r.sourcePath !== null
                                            ? r.sourcePath : ""));
                    } else {
                        failedErrors.push((r.error !== undefined && r.error !== null && r.error !== "")
                                          ? String(r.error)
                                          : Theme.I18n.tr("common.unknown", ""));
                    }
                }
                // 成功项乐观移出列表（:653-660）并清出选中集（:677-681）
                if (deletedKeys.length > 0) {
                    var keySet = {};
                    deletedKeys.forEach(function (k) { keySet[k] = true; });
                    page.sessions = page.sessions.filter(function (s) {
                        return !(page.sessionKey(s) in keySet);
                    });
                    page.selectedKeys = page.selectedKeys.filter(function (k) {
                        return !(k in keySet);
                    });
                }
                // invalidateQueries(["sessions"])（:675）等价：重新拉列表
                page.loadList();
                page.loadLastSync();
                // toast 顺序照上游 :684-700：先成功计数、再失败计数（description＝首个错误）、
                // 无失败且来自底栏才退出选择（部分失败时留在选择模式，失败项仍在选中集）
                if (deletedKeys.length > 0)
                    page._notify.show(Theme.I18n.fmt("sessionManager.batchDeleteSuccess",
                                                     { count: deletedKeys.length }),
                                      "", "success");
                if (failedErrors.length > 0)
                    page._notify.show(Theme.I18n.fmt("sessionManager.batchDeleteFailed",
                                                     { failed: failedErrors.length }),
                                      failedErrors[0], "error");
                else if (source === "bar")
                    page.exitSelection();
                page._deleting = false;
            })
            .catch(function (e) {
                // 整批请求失败（上游 :706-711）：错误原文优先，缺失时用兜底文案
                page._notify.show(((e && e.message) ? e.message : "")
                                  || Theme.I18n.tr("sessionManager.batchDeleteRequestFailed", ""),
                                  "", "error");
                page._deleting = false;
            });
    }

    // ---- V1.3 A 批：导出 Markdown（README「V1.3 A 批接入方案」节）----
    // 上游 SessionReader.tsx:476-487 exportMarkdownFile + exportMarkdown.ts 组稿：
    // 默认文件名 toFileName(title)||sessionId + ".md"（SessionReader.tsx:99-103），
    // 内容 transcriptToMarkdown（移植件 exportMarkdown.js，对拍逐字相同）。
    // export_session_markdown {defaultName, content} → string|null（取消 null）。
    property bool _exporting: false

    function _mdFileName(title, sessionId) {
        var t = String(title || "")
                    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
                    .replace(/\s+/g, " ").trim().slice(0, 60);
        return (t || String(sessionId || "")) + ".md";
    }

    function exportMarkdown() {
        var session = page.selectedSession;
        if (session === null || page._exporting) return;
        page._exporting = true;
        var title = String(session.title || session.sessionId || "");
        var md;
        try {
            md = ExportMd.transcriptToMarkdown(title, ExportMd.buildTurns(page.messages), {
                style: ExportMd.AGENT_READER_STYLES.generic,
                appName: Theme.I18n.tr("apps." + String(session.providerId || ""), "")
                         || String(session.providerId || ""),
                youLabel: Theme.I18n.tr("sessionManager.you", "你"),
                projectDir: session.projectDir ? String(session.projectDir) : undefined,
                t: ExportMd.makeReaderT(),
                formatCost: function (usd) { return "$" + Number(usd).toFixed(2); },
                includeThinking: false,
                filter: "all"
            });
        } catch (e) {
            page._exporting = false;
            page._notify.show("export_session_markdown",
                              e && e.message ? e.message : String(e), "error");
            return;
        }
        Api.invoke("export_session_markdown", {
            defaultName: page._mdFileName(title, session.sessionId), content: md
        }).then(function (path) {
            page._exporting = false;
            if (!path) return;                       // 用户取消：静默（上游同语义）
            page._notify.show(Theme.I18n.fmt("sessionManager.reader.exported", { path: path }),
                              "", "success");
        }).catch(function (e) {
            page._exporting = false;
            page._notify.show(Theme.I18n.fmt("sessionManager.reader.exportFailed",
                                             { error: e && e.message ? e.message : String(e) }),
                              "", "error");
        });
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

        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            spacing: Fluent.Enums.spacing.l

            Fluent.SegmentedControl {
                items: page.appFilters
                currentIndex: {
                    for (var i = 0; i < page.appFilters.length; ++i)
                        if (page.appFilters[i].key === page.appFilter) return i;
                    return 0;
                }
                onItemClicked: function (index) {
                    if (index >= 0 && index < page.appFilters.length)
                        page.appFilter = page.appFilters[index].key;
                }
            }

            Fluent.LineEdit {
                Layout.preferredWidth: 280
                Layout.maximumWidth: 280   // 同 AppsPage.qml:253：防 RowLayout 拉伸
                inputType: Fluent.Enums.input.type_search
                placeholderText: "搜索标题、目录或会话 ID"
                onTextEdited: page.query = text
            }

            Item { Layout.fillWidth: true }

            Fluent.Label {
                visible: !page.selectionMode && page.lastSyncLabel !== ""
                text: page.lastSyncLabel
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.secondaryForeground
            }

            // 「选择多个…」（上游 MoreHorizontal 菜单项 SessionManagerPage.tsx:1213-1220；
            // 本端无下拉菜单，按既有工具行按钮惯例平铺）。进入多选并清掉已选项。
            Fluent.Button {
                visible: !page.selectionMode
                enabled: page.filtered.length > 0
                text: Theme.I18n.tr("sessionManager.selectMany", "")
                onClicked: page.enterSelection(null)
            }

            // 「搜索消息正文」开关（上游两处入口：空态 primaryAction :1103-1105 与
            // MoreHorizontal 勾选项 :1236-1250。本端无下拉菜单 → 平铺一个开关按钮，
            // 文案键 sessionManager.contentSearchToggle「搜索消息正文」）
            Components.AppButton {
                visible: !page.selectionMode
                text: (Theme.I18n.tr("sessionManager.contentSearchToggle", "")
                       + (page.contentSearchEnabled ? " ●" : ""))
                enabled: !page._togglingContent
                toolTipText: page.contentSearchEnabled
                             ? Theme.I18n.tr("sessionManager.emptySearchEnableContentHint", "")
                             : ""
                onClicked: page.toggleContentSearch(!page.contentSearchEnabled)
            }

            Fluent.Button { visible: !page.selectionMode; text: "刷新"; onClicked: { page.loadList(); page.loadLastSync(); } }
        }

        // 索引进度提示（上游 SessionManagerPage.tsx:1521-1533：有查询词且索引在跑时显示）
        Fluent.Label {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.query.trim() !== "" && page._indexingLabel !== ""
            text: page._indexingLabel
            font.pixelSize: Fluent.Enums.typography.captionCompact
            customTextColor: Fluent.Enums.secondaryForeground
            Layout.fillWidth: true
        }

        // 错误态（真实 backend 未注册命令时显示这里）
        ColumnLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: page.loadError !== ""
            spacing: Fluent.Enums.spacing.l
            Layout.fillWidth: true

            // PKG-sessions：手拼红字 Label → Components.AppErrorNotice。文案与
            // 可见性条件不变；原有重试按钮走共用件 retryText（接线 loadList() 不变）。
            // 审计①：loadError 源自 catch(e).message（:102）⇒ 机器原文，拆 detail。
            Components.AppErrorNotice {
                Layout.fillWidth: true
                message: "加载会话列表失败"
                detail: page.loadError
                retryText: Theme.I18n.common.retry || "重试"
                onRetryRequested: page.loadList()
            }
        }

        // 空态（上游 :1061-1105 三分支：正文搜索失败 / 已开启的零命中 / 未开启）
        ColumnLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            visible: !page.loading && page.loadError === "" && page.filtered.length === 0
                     && page.query.trim() !== ""
            spacing: Fluent.Enums.spacing.s
            Layout.fillWidth: true

            Fluent.Label {
                Layout.fillWidth: true
                wrapMode: Text.WordWrap
                font.pixelSize: Fluent.Enums.typography.body
                text: (page.contentSearchEnabled && page._contentError !== "")
                      ? Theme.I18n.fmt("sessionManager.emptySearchContent",
                                       { query: page.query.trim() })
                      : (page.contentSearchEnabled
                         ? Theme.I18n.fmt("sessionManager.emptySearchContent",
                                          { query: page.query.trim() })
                         : Theme.I18n.fmt("sessionManager.emptySearch",
                                          { query: page.query.trim() }))
                customTextColor: Fluent.Enums.secondaryForeground
            }
            // 失败时另起一行给原因原文＋重试（上游 :1064-1070 title/hint/primaryAction）
            // PKG-sessions：原因原文 Label → AppErrorNotice{message}；紧随其后的重试
            // AppButton **留在外面**——它原本在独立 RowLayout 里、与原因行是兄弟而非
            // 同块，收进 retryText 会把按钮挪到条内改变排布 ⇒ 红线 22 保持原状。
            Components.AppErrorNotice {
                visible: page.contentSearchEnabled && page._contentError !== ""
                Layout.fillWidth: true
                message: Theme.I18n.tr("sessionManager.contentSearchFailed", "") + "："
                         + page._contentError
            }
            RowLayout {
                visible: page.contentSearchEnabled && page._contentError !== ""
                spacing: Fluent.Enums.spacing.s
                Components.AppButton {
                    text: Theme.I18n.common.retry || ""
                    onClicked: page.retryContentSearch()
                }
            }
            // 未开启时的引导（上游 :1090-1092 hint ＋ :1096-1105 primaryAction）
            RowLayout {
                visible: !page.contentSearchEnabled
                spacing: Fluent.Enums.spacing.s
                Fluent.Label {
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.secondaryForeground
                    text: Theme.I18n.tr("sessionManager.emptySearchEnableContentHint", "")
                }
                Components.AppButton {
                    text: Theme.I18n.tr("sessionManager.emptySearchEnableContent", "")
                    enabled: !page._togglingContent
                    onClicked: page.toggleContentSearch(true)
                }
            }
        }

        // 无查询词时的空态（形态统一 2026-12-28 独立审查 #3：单 Label 孤悬左上角
        // → 与 MCP/Skills 同款 Components.EmptyState 居中成组。可见条件与文案
        // 逐字未动；容器 fillHeight＋首尾弹性垫＝A 案防坍缩形态，照抄本仓
        // ProvidersPage/AuthPage 的空态块结构。）
        // ⚠ 2026-12-28 二轮修正：上一版用 `Item{fillWidth+fillHeight} + EmptyState
        //   {anchors.centerIn}` 居中，真机/快照实测空态文字带落在 y≈192，而内容区
        //   垂直中心 ≈447 —— 偏上 255px。原因：根 ColumnLayout 里本项与下方主区
        //   RowLayout **同争 fillHeight**，父 Item 只拿到剩余高度的一小份且被排在
        //   上部；anchors.centerIn 居中的是那一小份，不是内容区。改用与本页
        //   错误态一致的做法：块自身不撑满，靠「前后弹性垫」把它顶到剩余空间中央
        //   （A 案形态），并给足 preferredHeight 让 EmptyState 完整落位。
        Item {
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: !page.loading && page.loadError === "" && page.filtered.length === 0
                     && page.query.trim() === ""

            Components.EmptyState {
                anchors.centerIn: parent
                title: "还没有会话记录。"
                icon: "History"
            }
        }

        // 主区：左列表右详情
        // ⚠ 2026-12-28：可见条件加「且无空态」——原先它在空态时仍占 fillHeight，
        //   与空态块同争高度、把空态挤到上部（实测空态文字落在 y≈233，内容区
        //   中心 ≈447）。空态分支下让主区退出高度分配，空态块独占剩余空间。
        RowLayout {
            // D-MARGIN（右缘裁切单·审查 B-1）
            Layout.leftMargin: Theme.Constants.contentPadding
            Layout.rightMargin: Theme.Constants.contentPadding
            Layout.fillWidth: true
            Layout.fillHeight: true
            visible: page.loadError === ""
                     && !(page.filtered.length === 0 && page.query.trim() === "")

            // ---- 会话列表 ----
            Fluent.ScrollArea {
                Layout.preferredWidth: 340
                Layout.fillHeight: true

                ColumnLayout {
                    width: parent ? parent.width : 0
                    spacing: Fluent.Enums.spacing.m

                    // 多选统计栏（上游 SessionManagerPage.tsx:1586-1638「共/匹配 N 个会话 ·
                    // 全选匹配结果 · 清空 · 退出选择」；本端无归档筛选，隐藏 selected 的
                    // 对应分支不渲染 hiddenSelected）
                    RowLayout {
                        visible: page.selectionMode && page.filtered.length > 0
                        spacing: Fluent.Enums.spacing.s
                        Layout.fillWidth: true

                        Fluent.Label {
                            Layout.fillWidth: true
                            text: page.query.trim() !== ""
                                  ? Theme.I18n.fmt("sessionManager.matchCount",
                                                   { count: page.filtered.length })
                                  : Theme.I18n.fmt("sessionManager.totalCount",
                                                   { count: page.filtered.length })
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.secondaryForeground
                        }
                        Fluent.Button {
                            style: Fluent.Enums.button.style_hyperlink
                            text: Theme.I18n.tr("sessionManager.selectAllMatches", "")
                            onClicked: {
                                var keys = page.selectedKeys.slice();
                                for (var i = 0; i < page.filtered.length; ++i) {
                                    var s = page.filtered[i];
                                    if (!page.canDelete(s)) continue;   // 上游 :1607 filter(canDeleteSession)
                                    var k = page.sessionKey(s);
                                    if (keys.indexOf(k) < 0) keys.push(k);
                                }
                                page.selectedKeys = keys;
                            }
                        }
                        Fluent.Button {
                            style: Fluent.Enums.button.style_hyperlink
                            text: Theme.I18n.tr("sessionManager.clearSelectionShort", "")
                            onClicked: page.selectedKeys = []
                        }
                        Fluent.Button {
                            style: Fluent.Enums.button.style_hyperlink
                            text: Theme.I18n.tr("sessionManager.exitSelection", "")
                            onClicked: page.exitSelection()
                        }
                    }

                    Repeater {
                        id: sessionRepeater   // renderedRowCount() 的数据源
                        model: page.filtered

                        delegate: Components.AppCard {
                            id: row
                            required property int index
                            required property var modelData

                            // ⚠ 取 modelData 而不是 filtered[index]（2026-12-27 修）：
                            // filtered 变化时（元数据命中→空→合并结果），本绑定会在
                            // Repeater 销毁/重建旧 delegate **之前**重算，旧 delegate 的
                            // index 已超出新数组 ⇒ meta 变 undefined ⇒ 下游 sourcePath/
                            // providerId/title/projectDir/resumeCommand 全部读 undefined
                            // （route-smoke 实测 6 条 TypeError，SessionsPage.qml
                            //  :708/:715/:739/:1331/:1345/:1445）。旁证：hitRowCount=2
                            // 而 filteredCount=1——过渡期旧 delegate 也被计进了行数。
                            // modelData 是 Repeater 为每个 delegate 绑定的元素，生命周期
                            // 与 delegate 一致，不会越界。
                            readonly property var meta: modelData
                            // 创建期 selectedSession 为 null：首行判空短路，后续 && 不会解引用 null
                            readonly property bool selected: !page.selectionMode
                                && page.selectedSession !== null
                                && page.selectedSession.sessionId === meta.sessionId
                                && page.selectedSession.providerId === meta.providerId
                            readonly property string key: page.sessionKey(meta)
                            readonly property bool deletable: page.canDelete(meta)
                            readonly property bool checked: page.selectedKeys.indexOf(key) >= 0

                            // ---- V1.3 I 批：正文命中呈现 ----
                            // 第一摘录进副行「正文：<高亮摘录>（N 条消息命中）」
                            // （上游 SessionItem.tsx:245-260 contentHitPrefix/contentHitMore；
                            // 多选态不显示——extraSnippetsOf :40-43 同款门槛）。
                            // 高亮＝contentSearch.toStyledText（<b> 包裹，Text.StyledText）。
                            readonly property var _hit: page.contentHitOf(row.meta)
                            readonly property var _snippets: (row._hit
                                                              && Array.isArray(row._hit.snippets))
                                                             ? row._hit.snippets : []
                            readonly property var _primarySnippet: (_snippets.length > 0)
                                                                   ? _snippets[0] : null
                            readonly property var _extraSnippets: _snippets.slice(1)

                            Layout.fillWidth: true
                            // PKG-sessions：手拼 Rectangle(radius/bgMedium/borderStrong)
                            // ＋整行 MouseArea → Components.AppCard。换基座时**曾**有
                            // 三处命中计数钩子（_counted/_syncCountedRow/on_HitChanged
                            // ＋onCompleted/onDestruction）寄居在此；2026-12-27 起计数改为
                            // 从数据推导（contentHitRowCount()/renderedRowCount()），那些
                            // 钩子随之删除，本注释同步。颜色/描边经 Card alias
                            // （Card.qml:34-35）直转内部 card.color/card.border ⇒ 视觉不变。
                            // 高度沿用原公式 col.implicitHeight＋spacing.xl（AppCard
                            // contentPadding 默认 l ⇒ +xl＝2*l 等值口径见 §8.1 AppsPage）。
                            implicitHeight: col.implicitHeight + Fluent.Enums.spacing.xl
                            color: selected ? Fluent.Enums.stateColor.selected
                                            : Fluent.Enums.stateColor.bgMedium
                            border.width: selected ? 1 : 0
                            border.color: Fluent.Enums.stateColor.borderStrong
                            clickEnabled: true
                            onClicked: {
                                if (page.selectionMode) {
                                    // 上游 :171-178：整行等价勾选框（不可删行不响应）
                                    if (row.deletable)
                                        page.toggleSelected(row.meta, !row.checked)
                                } else {
                                    page.openSession(row.meta)
                                }
                            }

                            RowLayout {
                                id: col
                                anchors.fill: parent
                                anchors.margins: Fluent.Enums.spacing.l
                                spacing: Fluent.Enums.spacing.xs

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Fluent.Enums.spacing.s

                                    // 多选态行首勾选框（上游 SessionItem.tsx:156-179：
                                    // 非多选态是 hover 才可见的隐形勾选框，仅用于「点行即进入
                                    // 选择」——该手势与本端「点行打开详情」冲突，未搬）。
                                    Fluent.CheckBox {
                                        visible: page.selectionMode
                                        checked: row.checked
                                        enabled: row.deletable
                                        onToggled: page.toggleSelected(row.meta, checked)
                                    }

                                    Fluent.Label {
                                        Layout.fillWidth: true
                                        elide: Text.ElideRight
                                        text: (row.meta.title || row.meta.sessionId || "(无标题)")
                                              + (row.meta.providerId ? "  [" + row.meta.providerId + "]" : "")
                                        font.pixelSize: Fluent.Enums.typography.body
                                        font.bold: row.selected
                                    }
                                }

                                Fluent.Label {
                                    Layout.fillWidth: true
                                    elide: Text.ElideRight
                                    font.pixelSize: Fluent.Enums.typography.captionCompact
                                    customTextColor: Fluent.Enums.secondaryForeground
                                    text: {
                                        var parts = [];
                                        if (row.meta.projectDir) parts.push(String(row.meta.projectDir).split(/[\\/]/).pop());
                                        if (row.meta.lastActiveAt)
                                            parts.push(Qt.formatDateTime(new Date(row.meta.lastActiveAt), "MM-dd HH:mm"));
                                        return parts.join(" · ");
                                    }
                                }


                                RowLayout {
                                    // RowLayout 的可见性守卫**不阻止子项 text 绑定求值**
                                    // （v1200 CliInstallSection 同款教训），故子项绑定内
                                    // 必须自带判空——真机 v1200＋§14 步骤实报
                                    // SessionsPage.qml:1290 Cannot read property 'text' of null：
                                    // 索引进度事件重查后 _primarySnippet 变 null，本行仍求值。
                                    visible: !page.selectionMode && row._primarySnippet !== null
                                    Layout.fillWidth: true
                                    spacing: Fluent.Enums.spacing.s

                                    Fluent.Label {
                                        Layout.fillWidth: true
                                        elide: Text.ElideRight
                                        textFormat: Text.StyledText
                                        wrapMode: Text.NoWrap
                                        font.pixelSize: Fluent.Enums.typography.captionCompact
                                        customTextColor: Fluent.Enums.secondaryForeground
                                        readonly property var _snippet: row._primarySnippet
                                        readonly property var _more: row._hit
                                        text: (_snippet === null || _snippet === undefined)
                                                ? ""
                                                : (Theme.I18n.tr("sessionManager.contentHitPrefix", "")
                                                   + ContentSearch.toStyledText(
                                                         String(_snippet.text || ""),
                                                         _snippet.highlights || [])
                                                   + ((_more !== null && _more !== undefined
                                                        && _more.matchCount > 1)
                                                      ? Theme.I18n.fmt("sessionManager.contentHitMore",
                                                                       { count: _more.matchCount })
                                                      : ""))
                                    }
                                }

                                // 第 2、3 条摘录：点击打开该会话（跳转那条消息拆后续一批，
                                // 见 README「正文搜索方案」第五节裁决③）
                                Repeater {
                                    model: !page.selectionMode ? row._extraSnippets.length : 0
                                    delegate: RowLayout {
                                        required property int index
                                        readonly property var snippet: row._extraSnippets[index]
                                        Layout.fillWidth: true
                                        spacing: Fluent.Enums.spacing.s

                                        // snippet 判空：_extraSnippets 由 _snippets.slice(1)
                                        // 得来，索引进度事件重查使数组缩短时，已实例化的
                                        // delegate 会拿到越界 undefined（v1200 真机同型教训：
                                        // visible 守卫不阻止子项绑定求值）。
                                        readonly property string _text:
                                            (snippet === null || snippet === undefined
                                             || typeof snippet.text !== "string")
                                            ? "" : snippet.text
                                        visible: _text !== ""

                                        Components.AppButton {
                                            text: parent._text.length > 48
                                                    ? parent._text.slice(0, 48) + "…"
                                                    : parent._text
                                            toolTipText: parent._text
                                            // V1.3 J：点摘录＝打开该会话并跳到那条消息
                                            // （上游 SessionItem.tsx:420-428 onOpenAt(messageIndex)）
                                            onClicked: page.requestJump(row.meta,
                                                                      parent.snippet.messageIndex)
                                        }
                                    }
                                }

                                // 多选态且不可删时，副行右端显示去原生应用删除的提示语
                                // （上游 SessionItem.tsx:274-278 blocked 分支 deleteReason）
                                Fluent.Label {
                                    visible: page.selectionMode && !row.deletable
                                    Layout.fillWidth: true
                                    elide: Text.ElideRight
                                    font.pixelSize: Fluent.Enums.typography.captionCompact
                                    customTextColor: Fluent.Enums.secondaryForeground
                                    horizontalAlignment: Text.AlignRight
                                    text: page.deleteHintText(row.meta)
                                }

                                // V1.3 D 批「在 <终端> 中恢复」（上游 SessionItem.tsx:301-320
                                // 的 Play 图标按钮，条件 launchTerminal && hasCommand；
                                // 本端用文字按钮与既有工具行一致）。仅当该会话有
                                // resumeCommand 时出现——后端各 provider 是否产出该字段
                                // 决定可见性（claude/codex/gemini 等均产出）。
                                // 多选态整组隐藏（上游 :299 `{!selectionMode && (...)}`）。
                                RowLayout {
                                    // 两个按钮的可见条件各自对齐上游：
                                    //  「在 <终端> 中恢复」＝ launchTerminal && hasCommand
                                    //    （SessionItem.tsx:301）——平台门槛在
                                    //    _terminalDisplayName() 里（非 macOS 返回 null）。
                                    //  「复制恢复命令」＝ hasCommand（SessionItem.tsx:322）
                                    //    ——与平台无关，非 macOS 的主路径。
                                    readonly property bool _hasCommand:
                                        row.meta.resumeCommand !== undefined
                                        && String(row.meta.resumeCommand) !== ""
                                    visible: !page.selectionMode && _hasCommand
                                    spacing: Fluent.Enums.spacing.s

                                    Fluent.Button {
                                        visible: page._terminalDisplayName() !== null
                                        text: Theme.I18n.fmt("sessionManager.resumeIn",
                                                             { terminal: page._terminalDisplayName() })
                                        onClicked: page.launchResume(row.meta)
                                    }
                                    Fluent.Button {
                                        text: Theme.I18n.tr("sessionManager.copyResumeCommand", "")
                                        toolTipText: page._copyResumeTooltip
                                        onClicked: page.copyResume(row.meta)
                                    }
                                }

                                // 行内「删除…」（上游 SessionItem.tsx:377-391 更多菜单里的
                                // destructive 项，disabled=!deletable；本端无下拉菜单，按
                                // 既有惯例平铺文字按钮）。非多选态才显示。
                                Fluent.Button {
                                    visible: !page.selectionMode
                                    enabled: row.deletable
                                    text: Theme.I18n.tr("sessionManager.deleteEllipsis", "")
                                    onClicked: {
                                        page._deleteSource = "row";
                                        page.openDelete([row.meta]);
                                    }
                                }
                            }
                        }
                    }

                    // 多选底栏（上游 SessionManagerPage.tsx:1682-1730：
                    // 「已选 N 个会话/还没有选择会话」+ 取消 + 「删除 N 个会话…/删除会话…」）
                    RowLayout {
                        visible: page.selectionMode
                        Layout.fillWidth: true
                        spacing: Fluent.Enums.spacing.m

                        Fluent.Label {
                            Layout.fillWidth: true
                            elide: Text.ElideRight
                            text: page.selectedSessions.length > 0
                                  ? Theme.I18n.fmt("sessionManager.selectedSessions",
                                                   { count: page.selectedSessions.length })
                                  : Theme.I18n.tr("sessionManager.noneSelected", "")
                            font.pixelSize: Fluent.Enums.typography.body
                        }
                        Fluent.Button {
                            enabled: !page._deleting
                            text: Theme.I18n.common.cancel
                            onClicked: page.exitSelection()
                        }
                        Fluent.Button {
                            enabled: !page._deleting && page.selectedSessions.length > 0
                            text: page._deleting
                                  ? Theme.I18n.tr("sessionManager.batchDeleting", "")
                                  : (page.selectedSessions.length > 0
                                     ? Theme.I18n.fmt("sessionManager.deleteCountEllipsis",
                                                      { count: page.selectedSessions.length })
                                     : Theme.I18n.tr("sessionManager.deleteSessionEllipsis", ""))
                            onClicked: {
                                page._deleteSource = "bar";
                                page.openDelete(page.selectedSessions);
                            }
                        }
                    }
                }
            }

            // ---- 消息详情 ----
            ColumnLayout {
                Layout.fillWidth: true
                Layout.fillHeight: true
                spacing: Fluent.Enums.spacing.l
                visible: page.selectedSession !== null

                RowLayout {
                    Layout.fillWidth: true
                    spacing: Fluent.Enums.spacing.l

                    Fluent.Label {
                        Layout.fillWidth: true
                        elide: Text.ElideRight
                        // 组件创建期 selectedSession 为 null，先判空再取成员（不改变界面行为：
                        // 该 Label 所在的 RowLayout 仅 selectedSession !== null 时可见）
                        text: page.selectedSession
                              ? ((page.selectedSession.title || page.selectedSession.sessionId)
                                 + "  [" + (page.selectedSession.providerId || "") + "]")
                              : ""
                        font.pixelSize: Fluent.Enums.typography.subtitle
                        font.bold: true
                    }
                    Fluent.Label {
                        // 对齐上游 SessionReaderHeader SessionUsageSummary：
                        // realTotalTokens + 费用；totalRequests===0 时整段不渲染
                        visible: page.usageSummary !== null
                        text: page.usageSummary !== null
                              ? ("Token " + String(page.usageSummary.realTotalTokens)
                                 + (page.usageSummary.totalCost !== undefined
                                    && Number(page.usageSummary.totalCost) > 0
                                    ? " · $" + Number(page.usageSummary.totalCost).toFixed(2)
                                    : ""))
                              : ""
                        font.pixelSize: Fluent.Enums.typography.captionCompact
                        customTextColor: Fluent.Enums.secondaryForeground
                    }
                    // V1.3 A 批「导出为 Markdown 文件」（上游 SessionReaderHeader.tsx:657-666
                    // 图标按钮，本端用文字按钮与既有工具行一致）。无消息时禁用——
                    // 对齐上游 canCopyMarkdown = !failed && rows.length > 0。
                    Fluent.Button {
                        enabled: !page.detailLoading && page.detailError === ""
                                 && page.messages.length > 0 && !page._exporting
                        text: page._exporting ? "导出中…"
                                              : Theme.I18n.tr("sessionManager.reader.exportMarkdown", "")
                        onClicked: page.exportMarkdown()
                    }
                    Fluent.Button { text: "关闭"; onClicked: page.closeSession() }
                }

                // V1.3：路径芯片（上游 SessionReaderHeader.tsx:579-588 用 PathChip 显示
                // projectDir，点击在文件管理器中显示 → reveal_session_path；PathChip.tsx:95-105）。
                // 无 projectDir 时显示「未知目录」（上游同语义）。失败只 toast。
                RowLayout {
                    id: pathRow
                    Layout.fillWidth: true
                    spacing: Fluent.Enums.spacing.s
                    visible: page.selectedSession !== null

                    property string dirPath: (page.selectedSession !== null
                                              && page.selectedSession.projectDir)
                                             ? String(page.selectedSession.projectDir) : ""

                    Fluent.Label {
                        Layout.fillWidth: true
                        elide: Text.ElideRight
                        text: pathRow.dirPath !== "" ? pathRow.dirPath : "未知目录"
                        font.pixelSize: Fluent.Enums.typography.captionCompact
                        customTextColor: Fluent.Enums.secondaryForeground
                    }
                    Fluent.Button {
                        enabled: pathRow.dirPath !== ""
                        text: "在文件夹中显示"
                        onClicked: page.revealSessionPath(pathRow.dirPath)
                    }
                }

                ColumnLayout {
                    visible: page.detailError !== ""
                    spacing: Fluent.Enums.spacing.s
                    Layout.fillWidth: true

                    // PKG-sessions：手拼红字 Label → AppErrorNotice；原有重试保留。
                    // 审计①：detailError 源自 catch(e).message（:532）／后端流式
                    // chunk.message（:505/:561）⇒ 机器原文，拆 detail。
                    Components.AppErrorNotice {
                        Layout.fillWidth: true
                        message: "加载消息失败"
                        detail: page.detailError
                        retryText: "重试"
                        onRetryRequested: page.openSession(page.selectedSession)
                    }
                }

                Fluent.Label {
                    visible: page.detailLoading
                    // 流式已收到 header 时给出进度（types.ts:885 header.total）；否则原文案
                    text: (page.streamHeader !== null && page.streamHeader.total !== undefined)
                          ? ("加载中… " + page.messages.length + " / " + page.streamHeader.total)
                          : "加载中..."
                    customTextColor: Fluent.Enums.secondaryForeground
                }

                Fluent.ScrollArea {
                    id: detailScrollArea
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    visible: !page.detailLoading && page.detailError === ""
                             && page.messages.length > 0

                    ColumnLayout {
                        id: detailContentRoot     // mapToItem 的目标（滚动内容根）
                        width: parent ? parent.width : 0
                        spacing: Fluent.Enums.spacing.l

                        Repeater {
                            id: messageRepeater
                            model: page.messages

                            delegate: MessageBubble {
                                required property int index
                                required property var modelData
                                Layout.fillWidth: true
                                // PKG-sessions：原 implicitHeight: childrenRect.height 是
                                // 「Rectangle 无自撑 ⇒ 由调用方量内容」的手算兜底。换
                                // AppCard(autoHeight) 后 Card 自身按 childrenRect+padding*2
                                // 算 implicitHeight（Card.qml:89-91/:202-204），故删去手算、
                                // 交控件自撑；否则两层各算一次会与 contentPadding 冲突。
                                // 取 modelData 而非 messages[index]：切换会话时 messages 整体
                                // 替换，旧 delegate 销毁前绑定先重算会越界（同会话行修法）。
                                message: modelData
                                sessionProviderId: page.selectedSession !== null
                                    ? (page.selectedSession.providerId || "") : ""
                                sessionSourcePath: page.selectedSession !== null
                                    ? (page.selectedSession.sourcePath || "") : ""
                                // V1.3 J：跳转到达时给这条气泡描边 2 秒（上游 ring-2）
                                flashHighlight: index === page._flashIndex
                            }
                        }
                    }
                }

                Fluent.Label {
                    visible: !page.detailLoading && page.detailError === ""
                             && page.messages.length === 0
                             && page._streamingRequestId === ""
                    text: "该会话没有可显示的消息。"
                    customTextColor: Fluent.Enums.secondaryForeground
                }
            }
        }
    }

    // ---- 删除确认框（上游 SessionDialogs.tsx:30-185 SessionDeleteDialog）----
    // 标题：单删「删除会话「title」？」deleteOneTitle{title} /
    //       批删「删除 N 个会话？」deleteManyTitle{count}；
    // 正文＝lead + 按应用后果列表（拼进 message，见 deleteConfirmMessage）；
    // 按钮：取消 / destructive「删除会话」或「删除 N 个会话」。
    // level error → Components.ConfirmDialog 自动 destructive 视觉。
    Components.ConfirmDialog {
        id: deleteConfirmDlg
        // 上游 :78-81：打开时目标已定、取消即关闭（无 pending 拦截——删除发生在确认之后）
        enabled: !page._deleting
        title: page.deleteTargets.length === 1
               ? Theme.I18n.fmt("sessionManager.deleteOneTitle",
                                { title: page.deleteTargets.length > 0
                                          ? page._displayTitle(page.deleteTargets[0]) : "" })
               : Theme.I18n.fmt("sessionManager.deleteManyTitle",
                                { count: page.deleteTargets.length })
        message: page.deleteConfirmMessage
        messageAlignment: Text.AlignLeft
        confirmText: page.deleteTargets.length === 1
                     ? Theme.I18n.tr("sessionManager.deleteConfirmAction", "")
                     : Theme.I18n.fmt("sessionManager.deleteManyAction",
                                      { count: page.deleteTargets.length })
        level: Fluent.Enums.statusLevel.error
        onDismissed: page.closeDeleteConfirm()
        onConfirmed: page.confirmDelete()
    }
}