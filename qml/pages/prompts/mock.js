.pragma library

// Prompts 页 mock：仅当无 backend 上下文时由 api.js 使用（CONTRACT §3）。
// 命令与入参逐字核对自上游 src/lib/api/prompts.ts：
//   get_prompts    { app }                  → Record<string, Prompt>（对象 map，键=id）
//   upsert_prompt  { app, id, prompt }     → void（成功即 undefined）
//   delete_prompt  { app, id }             → void
//   enable_prompt  { app, id }             → void
// V1.3 P2 批新增两条（均已注册于 backend host/mod.rs:665、:694）：
//   get_prompt_file_location { app }       → { path, displayPath }
//     （backend commands/prompt.rs:73-78 #[serde(rename_all="camelCase")]——键是
//      displayPath 而非 display_path；displayPath 把主目录缩写成 ~ 开头）
//   open_prompt_folder { app }             → bool（目录不存在先建，prompt.rs:91-99）
//   copy_text_to_clipboard { text }        → void（host/mod.rs:1099）
// Prompt 形状（src/lib/api/prompts.ts Prompt interface）：
//   { id, name, content, description?, enabled, createdAt?, updatedAt? }
//
// V1.3 P4 批：应用清单扩到 17 个支持 prompts 的应用（catalog APP_IDS_WITH.prompts）。
// _data 只为 claude/codex/gemini/pi 预置条目，其余 13 个给空 map——真实后端对每个
// 受支持应用都回一个 map（可能为空），所以空 map 才是多数应用的常态，不为凑数造假数据。

var _mockReady = false;

// 17 个支持 prompts 的应用（与 promptApps.js 同一份顺序；mock 侧独立声明以便
// installMock 不依赖 import——.pragma library 里跨文件 import 在冒烟 vm 中不可靠）。
var _promptApps = ["claude", "codex", "gemini", "grokbuild", "opencode", "hermes",
                   "pi", "mcode", "kimi", "dsh", "agy", "omp", "copilot",
                   "workbuddy", "codebuddy", "zcode", "qoder"];

var _data = {
    claude: {
        "p-team-style": {
            id: "p-team-style", name: "团队编码规范",
            description: "示例：仓库统一的编码约定",
            content: "# 团队编码规范\n\n- 注释只写 why\n- 提交信息「类型: 描述」\n",
            enabled: true, createdAt: 1733025600000, updatedAt: 1733112000000
        },
        "p-review": {
            id: "p-review", name: "评审清单",
            content: "# 评审清单\n\n- [ ] 边界条件\n- [ ] 错误处理\n",
            enabled: false, createdAt: 1733112000000, updatedAt: 1733198400000
        }
    },
    codex: {
        "p-codex-default": {
            id: "p-codex-default", name: "Codex 默认提示词",
            description: "导入自当前配置文件",
            content: "对 Codex 的长期说明……\n",
            enabled: true, createdAt: 1733025600000, updatedAt: 1733025600000
        }
    },
    // pi 走后端特殊分支（services/prompt.rs:59-61 get_pi_prompts）；此处按普通 map
    // 供搜索/空结果用例取用。
    pi: {},
    gemini: {}
};

// 其余 13 个应用一律空 map（真实后端的常态）。
for (var _i = 0; _i < _promptApps.length; ++_i) {
    if (!_data[_promptApps[_i]]) _data[_promptApps[_i]] = {};
}

// get_prompt_file_location 的返回（P2）。主目录占位用 Windows 用户目录形态。
// strict-abs-exempt: mock fixture —— C:/Users/test 是模拟用户目录的样例值，
// 非运行期路径依赖；豁免由 tools/qml-check-package.mjs 的行内标记机制识别。
var _fileLocation = {
    path: "C:/Users/test/.claude/prompt.md",   // strict-abs-exempt: mock fixture
    displayPath: "~/.claude/prompt.md"
};
var _openFolderCalls = [];
var _copyTextCalls = [];
var _setFileLocationError = "";

// ---- V1.3 P1：文件原文与导入 ----
// get_current_prompt_file_content → string|null（backend services/prompt.rs:259-270：
// 文件不存在回 None，JSON 里即 null）。缺省 null＝「文件不存在」态，便于验三态判定。
// setFileContent(text|null) 注入三态；_importResult 固定为新条目 id。
var _fileContent = null;
var _currentFileExists = false;   // false → 命令回 null（不存在态）
var _setFileContentError = "";
var _importCalls = [];
var _importedSeq = 900;

// 让当前应用的提示词文件「存在且内容为 content」——三态用例的入口。
function setFileContent(text, exists) {
    _fileContent = (text === undefined) ? null : text;
    _currentFileExists = (exists === undefined) ? (text !== null) : !!exists;
}
function setFileContentError(msg) { _setFileContentError = msg || ""; }
function importCalls() { return _importCalls.slice(); }

var _counter = 100;

function installMock(Api) {
    if (_mockReady) return;
    _mockReady = true;

    function entry(args) {
        var app = (args && args.app) || "claude";
        if (!_data[app]) throw new Error("未知应用类型: " + app);
        return _data[app];
    }

    Api.registerMock("get_prompts", function (args) {
        var map = entry(args);
        var out = {};
        for (var id in map) out[id] = JSON.parse(JSON.stringify(map[id]));
        return out;
    });

    Api.registerMock("upsert_prompt", function (args) {
        var map = entry(args);
        var p = args.prompt;
        if (!p || !p.name) throw new Error("参数解析失败: prompt.name 必填");
        if (typeof p.content !== "string") throw new Error("参数解析失败: prompt.content 必须是字符串");
        var id = args.id || p.id || ("gen-" + (++_counter));
        var next = JSON.parse(JSON.stringify(p));
        next.id = id;
        if (next.description === "") delete next.description;
        if (map[id] === undefined && next.createdAt === undefined) next.createdAt = Date.now();
        next.updatedAt = Date.now();
        map[id] = next;
        // 上游返回 void；api.js resolve(undefined)
        return undefined;
    });

    Api.registerMock("delete_prompt", function (args) {
        var map = entry(args);
        delete map[args.id];
        return undefined;
    });

    Api.registerMock("enable_prompt", function (args) {
        var map = entry(args);
        if (!map[args.id]) throw new Error("找不到提示词: " + args.id);
        map[args.id].enabled = !map[args.id].enabled;
        map[args.id].updatedAt = Date.now();
        return undefined;
    });

    // ---- V1.3 P2 批三条 ----
    Api.registerMock("get_prompt_file_location", function (args) {
        var app = (args && args.app) || "";
        if (!_data[app]) throw new Error("未知应用类型: " + app);
        if (_setFileLocationError !== "") throw new Error(_setFileLocationError);
        // 逐应用给不同路径，便于断言「切应用后位置跟着变」
        var base = _fileLocation.path.replace(/\/[^/]+$/, "/" + app + "/prompt.md");
        return { path: base, displayPath: "~/" + app + "/prompt.md" };
    });

    Api.registerMock("open_prompt_folder", function (args) {
        var app = (args && args.app) || "";
        if (!_data[app]) throw new Error("未知应用类型: " + app);
        _openFolderCalls.push(app);
        return true;
    });

    Api.registerMock("copy_text_to_clipboard", function (args) {
        var text = (args && args.text);
        if (typeof text !== "string") throw new Error("参数解析失败: text 必填");
        _copyTextCalls.push(text);
        return undefined;
    });

    // ---- V1.3 P1 批两条 ----
    Api.registerMock("get_current_prompt_file_content", function (args) {
        var app = (args && args.app) || "";
        if (!_data[app]) throw new Error("未知应用类型: " + app);
        if (_setFileContentError !== "") throw new Error(_setFileContentError);
        // backend 语义：文件不存在 → Ok(None) → JSON null
        return _currentFileExists ? _fileContent : null;
    });

    Api.registerMock("import_prompt_from_file", function (args) {
        var app = (args && args.app) || "";
        if (!_data[app]) throw new Error("未知应用类型: " + app);
        // backend services/prompt.rs:227-257：先读文件（不存在/空则报错），再 upsert
        // 一条 { id: "imported-<ts>", name: "导入的提示词 <日期>", enabled:false } 并
        // **返回该 id**（不是内容字符串—— commanders/prompt.rs:57-64 的返回是 String）。
        if (!_currentFileExists || String(_fileContent).trim() === "")
            throw new Error("提示词文件不存在");
        var id = "imported-" + (++_importedSeq);
        var map = _data[app];
        map[id] = {
            id: id,
            name: "导入的提示词 " + new Date().toISOString().slice(0, 16).replace("T", " "),
            content: String(_fileContent),
            description: "从现有配置文件导入",
            enabled: false,
            createdAt: Date.now(),
            updatedAt: Date.now()
        };
        _importCalls.push(app);
        return id;
    });
}

function ensureRegistered(Api) {
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}

// ==================== V1.3 P2/P4 批测试钩子 ====================
// setFileLocationError(msg)：get_prompt_file_location 整条 reject（页面降级为 null）。
// openFolderCalls()/copyTextCalls()：已发出的调用记录（断言「复制的是完整路径而非 ~ 形」）。
// resetPromptsMock()：还原三个注入＋清空两个记录数组。
// promptAppsSnapshot()：当前 mock 认得的应用清单（17 条，供与 catalog 对拍）。
function setFileLocationError(msg) { _setFileLocationError = msg || ""; }
function openFolderCalls() { return _openFolderCalls.slice(); }
function copyTextCalls() { return _copyTextCalls.slice(); }
function promptAppsSnapshot() { return _promptApps.slice(); }
function resetPromptsMock() {
    _setFileLocationError = "";
    _setFileContentError = "";
    _openFolderCalls.length = 0;
    _copyTextCalls.length = 0;
    _importCalls.length = 0;
    _fileContent = null;
    _currentFileExists = false;
}