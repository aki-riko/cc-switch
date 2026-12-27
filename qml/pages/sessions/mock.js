.pragma library

// Sessions 页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// 命令与入参逐字核对自上游 src/lib/api/sessions.ts sessionsApi：
//   list_sessions         （无参数）           → SessionMeta[]
//   get_session_messages  { providerId, sourcePath } → SessionMessage[]
// SessionMeta（src/types.ts:676）：
//   { providerId, sessionId, title?, summary?, projectDir?, createdAt?,
//     lastActiveAt?, sourcePath?, resumeCommand? }
// SessionMessage（src/types.ts:856）：
//   { role, content?, ts?, id?, turnId?, injected?, blocks?: SessionBlock[], meta? }
// 本轮只渲染 text / tool_call / tool_result / thinking 块（结构照上游 types.ts）。
// 注意：真实 backend（backend/src/host/mod.rs）当前未注册这组命令 →
// invoke reject("未注册的命令: …")，页面显示可读错误并可重试。

var _mockReady = false;
var _seq = 0;

// resumeCommand（types.ts:685，SessionMeta.resumeCommand?: string）：后端各
// provider 的扫描器产出（claude.rs:323 "claude --resume <id>"、codex.rs:2148
// "codex resume <id>"、gemini.rs:546 "gemini --resume <id>"）。给前三条会话造上，
// gemini s-4 故意留空——验证「无恢复命令的会话不显示恢复按钮」（上游
// SessionItem.tsx:121 hasCommand / :301 launchTerminal && hasCommand）。
function _session(providerId, sessionId, title, projectDir, lastActiveAt, sourcePath,
                  resumeCommand) {
    var s = {
        providerId: providerId,
        sessionId: sessionId,
        title: title,
        projectDir: projectDir,
        createdAt: lastActiveAt - 3600000,
        lastActiveAt: lastActiveAt,
        sourcePath: sourcePath
    };
    if (resumeCommand !== undefined) s.resumeCommand = resumeCommand;
    return s;
}

var _sessions = [
    _session("claude", "s-1", "重构登录模块", "Z:\\proj\\webapp", 1735484400000,
             "~/.claude/projects/webapp/s-1.jsonl", "claude --resume s-1"),
    _session("claude", "s-2", "修复构建脚本", "Z:\\proj\\tools", 1735398000000,
             "~/.claude/projects/tools/s-2.jsonl", "claude --resume s-2"),
    _session("codex", "s-3", "Codex 联调会话", "Z:\\proj\\api", 1735311600000,
             "~/.codex/sessions/2026/s-3.jsonl", "codex resume s-3"),
    _session("gemini", "s-4", undefined, null, 1735225200000,
             "~/.gemini/tmp/webapp/chats/s-4.json"),
    // V1.3 E 批 fixtures：验证删除门槛与提示语分支——
    // s-5 copilot：有 sourcePath 但命中 NATIVE_DELETE_HINT_KEYS（utils.ts:74）→ 不可删，
    //   提示 sessionManager.copilotDeleteHint；
    // s-6 agy 非 antigravity-cli 路径 → agyDeleteBlocked（utils.ts:84-85）不可删。
    _session("copilot", "s-5", "Copilot 原生会话", "Z:\\proj\\copilot", 1735138800000,
             "~/.copilot/sessions/s-5.jsonl"),
    _session("agy", "s-6", "Antigravity 桌面端会话", "Z:\\proj\\agy", 1735052400000,
             "~/.gemini/antigravity/brain/s-6")
];

// 删除命令的可注入失败态（V1.3 E 批测试钩子，见文末）
var _deleteError = "";        // delete_session 单删失败文案
var _batchDeleteError = "";   // delete_sessions 整批请求失败文案
var _batchFailIds = {};       // sessionId → 错误文案（部分失败注入）

function _messagesFor(meta) {
    var base = meta.lastActiveAt || 0;
    if (meta.providerId === "claude" && meta.sessionId === "s-1") {
        return [
            { role: "user", ts: base - 120000,
              blocks: [{ type: "text", text: "把登录模块重构成异步的。" }] },
            { role: "assistant", ts: base - 60000, blocks: [
                { type: "thinking", text: "先看一下现有实现……", durationMs: 2100 },
                { type: "tool_call", id: "c1", rawName: "Read", kind: "read",
                  title: "读取 auth.ts", inputPreview: "{ path: \"src/auth.ts\" }",
                  inputTotalLen: 22 },
                { type: "tool_result", callId: "c1", status: "success",
                  preview: "export function login() { … }", totalLen: 512,
                  lineCount: 14, truncated: true }
            ] },
            { role: "assistant", ts: base, blocks: [
                { type: "text", text: "已完成重构，共修改 3 个文件。" }
            ] }
        ];
    }
    if (meta.providerId === "codex") {
        return [
            { role: "user", ts: base, blocks: [{ type: "text", text: "跑一遍集成测试。" }] }
        ];
    }
    // gemini 示例（旧格式：无 blocks，只有 content）
    return [{ role: "user", content: "解释一下这个项目的目录结构。", ts: base }];
}

// ==================== V1.3 I 批：正文搜索 fixtures 与状态 ====================
// 消息纯文本提取（与 backend message_rows 的角色一致：取 user/assistant 的文本）
function _plainText(message) {
    if (!message) return "";
    if (typeof message.content === "string") return message.content;
    var blocks = Array.isArray(message.blocks) ? message.blocks : [];
    var parts = [];
    for (var i = 0; i < blocks.length; ++i) {
        var b = blocks[i];
        if (b && typeof b.text === "string") parts.push(b.text);
    }
    return parts.join(" ");
}

// 摘录＋高亮坐标现算：query 首次出现的 UTF-16 区间（大小写不敏感），前后各留一段上下文。
// 坐标单位＝UTF-16 码元（backend search.rs:198-211 c.len_utf16() 累加）。
function _snippetFor(text, query) {
    var lower = text.toLowerCase();
    var at = lower.indexOf(String(query).toLowerCase());
    if (at < 0) return { messageIndex: 0, text: text.slice(0, 40), highlights: [] };
    var from = Math.max(0, at - 8);
    var to = Math.min(text.length, at + String(query).length + 8);
    return {
        messageIndex: 0,
        text: text.slice(from, to),
        highlights: [{ start: at - from, end: at - from + String(query).length }]
    };
}

var _indexStatus = { running: false, processed: 0, total: 0 };
// V1.3 J：流式推送整体延后毫秒数（0＝即时）。测试钩子见文末。
var _streamDelay = 0;
var _contentSearchError = "";
var _clearIndexError = "";
var _syncIndexError = "";
var _syncRunning = true;                 // sync 是否推「还在跑」的进度
var _contentCleared = 0;                 // clear_session_index 调用次数
var _cancelRequested = {};               // requestId -> true

function installMock(Api) {
    if (_mockReady) return;
    _mockReady = true;

    Api.registerMock("list_sessions", function () {
        return JSON.parse(JSON.stringify(_sessions));
    });

    // get_session_usage_summary { appType, sessionId } → UsageSummary（camelCase）。
    // 只给 claude s-1 造非零数据（上游语义：未导入过/零请求时前端不显示）。
    var _usage = {
        "claude|s-1": {
            totalRequests: 12, totalCost: "0.0342",
            totalInputTokens: 48210, totalOutputTokens: 9130,
            totalCacheCreationTokens: 2048, totalCacheReadTokens: 120400,
            successRate: 0.9166, realTotalTokens: 179788, cacheHitRate: 0.6712
        }
    };

    Api.registerMock("get_session_usage_summary", function (args) {
        var key = args.appType + "|" + args.sessionId;
        if (_usage[key]) return JSON.parse(JSON.stringify(_usage[key]));
        // 零值形状（前端按 totalRequests===0 隐藏）
        return {
            totalRequests: 0, totalCost: "0",
            totalInputTokens: 0, totalOutputTokens: 0,
            totalCacheCreationTokens: 0, totalCacheReadTokens: 0,
            successRate: 0, realTotalTokens: 0, cacheHitRate: 0
        };
    });

    // get_session_usage_last_sync（无参数）→ number|null。backend reg_sync! 的
    // json_result(Option<i64>)：有值给毫秒时间戳，本次启动后还没扫过给 null。
    Api.registerMock("get_session_usage_last_sync", function () {
        return Date.now() - 7 * 60 * 1000; // 造一个「7 分钟前」供文案验证
    });

    // ---- V1.1 Channel→事件通道模拟 ----
    // backend 约定：命令返回 { requestId }，随后事件 "<command>:chunk|:done|:error"
    // payload = { requestId, ...上游消息原字段 }。这里用定时器模拟分批推送。
    var _streams = {};   // requestId -> {providerId, sourcePath}

    Api.registerMock("stream_session_messages", function (args) {
        for (var i = 0; i < _sessions.length; ++i) {
            var s = _sessions[i];
            if (s.providerId === args.providerId && s.sourcePath === args.sourcePath) {
                var rid = "st-" + (++_seq);
                var all = _messagesFor(s);
                _streams[rid] = all;
                // 分两批推 header→messages×2→done；用 setTimeout 让 QML 有时间挂订阅
                var listeners = [];
                if (Api.__emitLater) {
                    Api.__emitLater(0, rid + ":chunk", { requestId: rid, type: "header",
                        total: all.length, turns: [], cached: false, parseMs: 3 });
                    Api.__emitLater(10, rid + ":chunk", { requestId: rid, type: "messages",
                        start: 0, messages: all.slice(0, 1) });
                    Api.__emitLater(20, rid + ":chunk", { requestId: rid, type: "messages",
                        start: 1, messages: all.slice(1) });
                    Api.__emitLater(30, rid + ":done", { requestId: rid, type: "done", payloadBytes: 2048 });
                }
                if (_streamDelay > 0) {
                    // V1.3 J：整体推后 _streamDelay 毫秒——用于验证「跳转请求早于
                    // 消息到达」时页面进入等待而不是立即失败（真实流式即此情形）。
                    var shift = function (base, name, payload) {
                        Api.__emitLater(base + _streamDelay, name, payload);
                    };
                    shift(0, rid + ":chunk", { requestId: rid, type: "header",
                        total: all.length, turns: [], cached: false, parseMs: 3 });
                    shift(10, rid + ":chunk", { requestId: rid, type: "messages",
                        start: 0, messages: all.slice(0, 1) });
                    shift(20, rid + ":chunk", { requestId: rid, type: "messages",
                        start: 1, messages: all.slice(1) });
                    shift(30, rid + ":done", { requestId: rid, type: "done", payloadBytes: 2048 });
                    return { requestId: rid };
                }
                return { requestId: rid };
            }
        }
        throw new Error("找不到会话: " + args.providerId + " / " + args.sourcePath);
    });

    // get_session_image { providerId, sourcePath, image } → { mediaType, base64 }
    // （契约 docs/backend/INVENTORY.md B 类 §2；上游 commands/session_manager.rs:158
    //   是 tauri Response 字节流，headless 改 base64+mime）
    Api.registerMock("get_session_image", function (args) {
        var img = args && args.image;
        if (!img || !img.mediaType) throw new Error("image 引用缺少 mediaType");
        if (img.source && img.source.kind === "local_file") {
            // 1x1 PNG 的最小合法 base64
            return { mediaType: "image/png",
                 base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==" };
        }
        return { mediaType: img.mediaType, base64: "" };  // inline 型 fixtures 无字节
    });

    Api.registerMock("get_session_messages", function (args) {
        for (var i = 0; i < _sessions.length; ++i) {
            var s = _sessions[i];
            if (s.providerId === args.providerId && s.sourcePath === args.sourcePath)
                return _messagesFor(s);
        }
        throw new Error("找不到会话: " + args.providerId + " / " + args.sourcePath);
    });

    // V1.3 reveal_session_path（INVENTORY「V1.3 HostOps 能力扩展契约」；
    // session_manager.rs:173-182 → host/mod.rs:1090）。真实语义：存在的绝对路径
    // 才成功，否则报错"无法在文件管理器中显示该路径"/校验文案。mock 按同语义：
    // 含 "~" 或以 "/" 之外的相对形式给 → 抛错；Windows 盘符路径 → true。
    Api.registerMock("reveal_session_path", function (args) {
        var p = (args && typeof args.path === "string") ? args.path : "";
        if (p === "") throw new Error("缺少参数 path");
        if (/^[A-Za-z]:[\\/]/.test(p)) return true;          // C:\... 绝对路径
        throw new Error("无法在文件管理器中显示该路径");      // 相对路径（~ 开头等）
    });

    // ---- V1.3 I 批：会话正文搜索四条 ----
    // search_session_content { query, providerIds?, limit?, requestId? } →
    //   ContentSearchResult { hits: ContentHit[], status: IndexStatus }
    //   （backend args.rs:190-198 camelCase；host/mod.rs:730-733；结果结构
    //   session_manager/search.rs:76-100——ContentHit{providerId,sourcePath,
    //   snippets[{messageIndex,text,highlights[{start,end}]}],matchCount}，
    //   IndexStatus{running,processed,total}，highlights 是 **UTF-16 码元**区间）。
    //   mock 语义：按 query 在 fixtures 的消息文本里找子串，命中则造一条 hit
    //   （摘录＋高亮坐标由 _snippetFor 现算，保证坐标与文本自洽）。
    Api.registerMock("search_session_content", function (args) {
        var query = (args && typeof args.query === "string") ? args.query : "";
        var providerIds = (args && Array.isArray(args.providerIds)) ? args.providerIds : null;
        var limit = (args && typeof args.limit === "number") ? args.limit : 20;
        if (_contentSearchError !== "") throw new Error(_contentSearchError);
        if (_cancelRequested[args && args.requestId] === true)
            throw new Error("Search cancelled");       // abort 后后端返错（上游 AbortError 等价）
        var hits = [];
        if (query !== "") {
            var q = query.toLowerCase();
            for (var i = 0; i < _sessions.length; ++i) {
                var meta = _sessions[i];
                if (providerIds && providerIds.indexOf(meta.providerId) < 0) continue;
                var msgs = _messagesFor(meta);
                var matched = [];
                for (var j = 0; j < msgs.length; ++j) {
                    var text = _plainText(msgs[j]);
                    if (text.toLowerCase().indexOf(q) >= 0) matched.push({ index: j, text: text });
                }
                if (matched.length === 0) continue;
                hits.push({
                    providerId: meta.providerId,
                    sourcePath: meta.sourcePath,
                    matchCount: matched.length,
                    snippets: matched.slice(0, 3).map(function (m) { return _snippetFor(m.text, query); })
                });
                if (hits.length >= limit) break;
            }
        }
        // 同步一次索引进度（上游 syncContentIndex 的返回值形状同构）
        if (Api.__emitLater && _indexStatus.running) {
            _indexStatus.processed = _indexStatus.total;
            _indexStatus.running = false;
            Api.__emitLater(5, "session-index-status", JSON.parse(JSON.stringify(_indexStatus)));
        }
        return { hits: hits,
                 status: { running: _indexStatus.running,
                           processed: _indexStatus.processed,
                           total: _indexStatus.total } };
    });

    // cancel_session_content_search { requestId } → void（host/mod.rs:725-729）。
    // mock：记下该 requestId，使后续 search 抛"已取消"（上游 abort 语义等价）。
    Api.registerMock("cancel_session_content_search", function (args) {
        var rid = args && args.requestId;
        if (typeof rid !== "string" || rid === "")
            throw new Error("cancel_session_content_search 缺参 requestId");
        _cancelRequested[rid] = true;
        return null;
    });

    // clear_session_index（无参）→ bool（host/mod.rs:734-736）。关闭开关时调用。
    Api.registerMock("clear_session_index", function () {
        if (_clearIndexError !== "") throw new Error(_clearIndexError);
        _indexStatus = { running: false, processed: 0, total: 0 };
        _contentCleared += 1;
        return true;
    });

    // sync_session_index（无参）→ IndexStatus；进度经 session-index-status 事件推送。
    // **已注册**（host/mod.rs:1532-1534 → commands::sync_session_index，第十七批落盘）：
    // headless 版把 start_sync 的回调从 app.emit 换成 host::emit_event
    // （host/mod.rs:4179-4190），事件名与 payload 同上游。返回值＝IndexStatus 快照
    // （search.rs:87-93 {running,processed,total} camelCase）。
    // 未注入 emit_event 时照常同步、只是没人收到进度（emit_event 返回 Ok(false) 不报错），
    // 页面因此不能依赖事件才继续——本 mock 用 __emitLater 模拟有通道的情形。
    Api.registerMock("sync_session_index", function () {
        if (_syncIndexError !== "") throw new Error(_syncIndexError);
        _indexStatus = { running: _syncRunning, processed: _syncRunning ? 0 : 2, total: 6 };
        var snapshot = JSON.parse(JSON.stringify(_indexStatus));
        if (Api.__emitLater && _syncRunning) {
            // 两拍进度：先 2/6 再 6/6 收工（模拟「边建边能搜到」）
            var mid = { running: true, processed: 2, total: 6 };
            Api.__emitLater(5, "session-index-status", mid);
            Api.__emitLater(15, "session-index-status",
                            { running: false, processed: 6, total: 6 });
        }
        return snapshot;
    });

    // ---- V1.3 A 批：export_session_markdown（README「V1.3 A 批接入方案」）----
    // 上游 sessions.ts:139-144 / session_manager.rs:320-345：save 对话框 + 写盘一体，
    // 返回保存路径 string；取消返回 null。headless 化后对话框走能力 A（pick_file），
    // QML 侧调用形状不变。三态由模块级 setExportOutcome/setExportError 切换
    // （声明在文件末尾的测试钩子区，见 §V1.3 A 测试钩子）。
    // ---- V1.3 D 批：launch_session_terminal（README「V1.3 D 批」节）----
    // 上游 sessions.ts:160-170 → backend session_manager.rs:219-263：起终端跑恢复
    // 命令，返回 bool。失败态由 setLaunchError 切换（宿主不支持/终端打不开）。
    Api.registerMock("launch_session_terminal", function (args) {
        var command = args && args.command;
        if (typeof command !== "string" || command === "")
            throw new Error("launch_session_terminal 缺少 command");
        if (_launchError !== "") throw new Error(_launchError);
        _launchCalls.push({ command: command,
                            cwd: (args && args.cwd !== undefined) ? args.cwd : null });
        return true;
    });

    // get_settings 只需 preferredTerminal 一个字段（_terminalDisplayName 消费）；
    // setPreferredTerminal 切换以验证平台默认名回退分支。
    Api.registerMock("get_settings", function () {
        return { visibleApps: {}, preferredTerminal: _preferredTerminal };
    });

    Api.registerMock("export_session_markdown", function (args) {
        var name = args && args.defaultName;
        var content = args && args.content;
        if (typeof name !== "string" || name === "")
            throw new Error("export_session_markdown 缺少 defaultName");
        if (typeof content !== "string")
            throw new Error("export_session_markdown 缺少 content");
        if (_exportError !== "") throw new Error(_exportError);
        return _exportOutcome;   // null = 用户在 save 对话框点了取消
    });

    // ---- V1.3 E 批：delete_session / delete_sessions ----
    // 后端语义（backend/src/session_manager/mod.rs:225-297 delete_session_source）：
    // dsh/copilot/workbuddy/codebuddy/mcode/qoder/zcode、openclaw-sqlite: 前缀等
    // 直接报错（须在原软件里删）；opencode/hermes sqlite 走 sqlite 删除；其余按
    // 文件路径删。mock 只模拟其中两分支供页面接线冒烟：命中拒绝表→抛错，
    // 否则从 _sessions 移除并返回 true。
    var _nativeOnlyProviders = ["dsh", "copilot", "workbuddy", "codebuddy",
                                "mcode", "qoder", "zcode"];

    Api.registerMock("delete_session", function (args) {
        var providerId = args && args.providerId;
        var sessionId = args && args.sessionId;
        var sourcePath = args && args.sourcePath;
        if (!providerId || !sessionId || typeof sourcePath !== "string"
            || sourcePath === "")
            throw new Error("delete_session 缺参（providerId/sessionId/sourcePath）");
        if (_deleteError !== "") throw new Error(_deleteError);
        if (_nativeOnlyProviders.indexOf(providerId) >= 0)
            throw new Error("Delete this session in the native app");   // 原生专属拒绝
        for (var i = 0; i < _sessions.length; ++i) {
            var s = _sessions[i];
            if (s.providerId === providerId && s.sessionId === sessionId
                && s.sourcePath === sourcePath) {
                _sessions.splice(i, 1);
                return true;
            }
        }
        throw new Error("找不到会话: " + providerId + " / " + sessionId);
    });

    // delete_sessions { items:[{providerId,sessionId,sourcePath}] } →
    // DeleteSessionOutcome[]（backend session_manager/mod.rs delete_sessions：逐条
    // 成功/失败都进结果数组，成功项 {…,success:true}，失败项 {…,success:false,error}，
    // error 为 None 时 skip_serializing——即成功项没有 error 键）。
    Api.registerMock("delete_sessions", function (args) {
        var items = args && args.items;
        if (!Array.isArray(items))
            throw new Error("delete_sessions 缺参 items");
        if (_batchDeleteError !== "") throw new Error(_batchDeleteError);
        var out = [];
        for (var i = 0; i < items.length; ++i) {
            var it = items[i];
            var rec = { providerId: it.providerId, sessionId: it.sessionId,
                        sourcePath: it.sourcePath };
            var failMsg = _batchFailIds[it.sessionId] || "";
            if (failMsg !== "") {
                rec.success = false;
                rec.error = failMsg;
            } else if (_nativeOnlyProviders.indexOf(it.providerId) >= 0) {
                rec.success = false;
                rec.error = "Delete this session in the native app";
            } else {
                for (var j = 0; j < _sessions.length; ++j) {
                    var s = _sessions[j];
                    if (s.providerId === it.providerId && s.sessionId === it.sessionId
                        && s.sourcePath === it.sourcePath) {
                        _sessions.splice(j, 1);
                        break;
                    }
                }
                rec.success = true;
            }
            out.push(rec);
        }
        return out;
    });
}

function ensureRegistered(Api) {
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}

// ==================== V1.3 A 批测试钩子 ====================
// export_session_markdown 的三态切换。运行期页面只调命令、不碰这些函数；
// 冒烟脚本（_scratch）经 vm 上下文取用来验证取消/成功/失败三态。
var _exportOutcome = "C:\\Users\\test\\Documents\\导出.md";
var _exportError = "";

function setExportOutcome(value) { _exportOutcome = value; _exportError = ""; }
function setExportError(message) { _exportError = message || ""; }

// ==================== V1.3 D 批测试钩子 ====================
var _launchError = "";
var _launchCalls = [];
var _preferredTerminal = "";      // "" → 页面走平台默认名分支

function setLaunchError(message) { _launchError = message || ""; }
function launchCalls() { return _launchCalls.slice(); }
function resetLaunchCalls() { _launchCalls.length = 0; }
function setPreferredTerminal(value) { _preferredTerminal = value || ""; }

// ==================== V1.3 E 批测试钩子 ====================
// delete_session / delete_sessions 的失败态与部分失败注入。
// setBatchFailIds({ sessionId: "错误文案", ... }) → 指定条目返回 success:false。
function setDeleteError(message) { _deleteError = message || ""; }
function setBatchDeleteError(message) { _batchDeleteError = message || ""; }
function setBatchFailIds(map) { _batchFailIds = map || {}; }
function resetDeleteFixtures() {
    _deleteError = ""; _batchDeleteError = ""; _batchFailIds = {};
    _sessions = [
        _session("claude", "s-1", "重构登录模块", "Z:\\proj\\webapp", 1735484400000,
                 "~/.claude/projects/webapp/s-1.jsonl", "claude --resume s-1"),
        _session("claude", "s-2", "修复构建脚本", "Z:\\proj\\tools", 1735398000000,
                 "~/.claude/projects/tools/s-2.jsonl", "claude --resume s-2"),
        _session("codex", "s-3", "Codex 联调会话", "Z:\\proj\\api", 1735311600000,
                 "~/.codex/sessions/2026/s-3.jsonl", "codex resume s-3"),
        _session("gemini", "s-4", undefined, null, 1735225200000,
                 "~/.gemini/tmp/webapp/chats/s-4.json"),
        _session("copilot", "s-5", "Copilot 原生会话", "Z:\\proj\\copilot", 1735138800000,
                 "~/.copilot/sessions/s-5.jsonl"),
        _session("agy", "s-6", "Antigravity 桌面端会话", "Z:\\proj\\agy", 1735052400000,
                 "~/.gemini/antigravity/brain/s-6")
    ];
}

// ==================== V1.3 I 批测试钩子（正文搜索）====================
// setContentSearchError：查询失败态（上游 retry:false，错误进空态提示）。
// setClearIndexError / setSyncIndexError：另两条的失败态。
// setSyncRunning(bool)：控制 sync 是否推「running」进度（false＝索引已最新）。
// contentClearedCount()：验证"只有保存成功才清索引"的调用次数。
function setContentSearchError(message) { _contentSearchError = message || ""; }
function setClearIndexError(message) { _clearIndexError = message || ""; }
function setSyncIndexError(message) { _syncIndexError = message || ""; }
function setSyncRunning(value) { _syncRunning = value !== false; }
function contentClearedCount() { return _contentCleared; }
function resetContentSearch() {
    _contentSearchError = ""; _clearIndexError = ""; _syncIndexError = "";
    _syncRunning = true; _contentCleared = 0; _cancelRequested = {};
    _indexStatus = { running: false, processed: 0, total: 0 };
}


// ==================== V1.3 J 批测试钩子（跳转到命中消息）====================
// setStreamDelay(ms)：把所有流式 chunk/done 事件整体推后 ms 毫秒，用于复现
// 「用户点摘录时目标消息还没到」的等待分支（真实流式加载即此情形）。
function setStreamDelay(ms) { _streamDelay = Number(ms) || 0; }
