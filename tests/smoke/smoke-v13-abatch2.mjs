// V1.3 追加批冒烟：①read_live_provider_settings（编辑当前生效供应商读回 live）
// ②get_agy/dsh_desktop_status（卡片已安装标记＋失败按未安装）
// ③get_claude_desktop_default_routes（新建 claude-desktop 预填四档 env 键）
// 真跑：从 QML 源抠函数体在 vm 执行；mock 形状经 registerMock 真调。
// 跑法：node tests/smoke/v13-abatch2.mjs
import { readFileSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
import vm from "node:vm";

// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。用 import.meta.url 而非
// process.cwd()：迁到 tests/smoke 后从任何目录运行都得同一路径（2026-12-27 迁移单）。
import { fileURLToPath as __fut } from "node:url";
const ROOT = __fut(new URL("../../", import.meta.url)).replace(/\\/g, "/");
let failures = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { failures++; console.error("FAIL:", msg); }
    else console.log("ok:", msg);
};
const settle = () => new Promise((r) => setTimeout(r, 5));

function extractBlock(src, marker) {
    const i = src.indexOf(marker);
    if (i < 0) throw new Error("找不到标记: " + marker);
    let j = src.indexOf("{", i);
    let depth = 0;
    for (; j < src.length; j++) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") { depth--; if (depth === 0) break; }
    }
    return src.slice(i, j + 1);
}
function loadMockJs(file, extraCtx) {
    const src = readFileSync(ROOT + file, "utf8").replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = Object.assign({ console, Api: { registerMock: (n, f) => { regs[n] = f; } } }, extraCtx || {});
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    vm.runInContext("ensureRegistered(Api)", ctx);   // 注册发生在 installMock 内
    return { regs, ctx };
}

// ==================== ① 初始配置读回三分支（ProviderFormDialog，返工后）====================
// 上游 EditProviderDialog.tsx:183-285 的分支顺序：
//   ① editorView 族（claude/codex/gemini/grokbuild/agy）→ get_provider_editor_view，
//      view.settings 替换草稿；失败回退＋提示（:197-217）。
//   ② 代理接管 → 回退 SSOT 不读（:220-224；我方无该状态源，见 README 差异）。
//   ③ additive/openclaw 跳过（:226-260）后，通用 read_live_provider_settings 只对
//      claude-desktop/hermes 可达，且仅当前生效供应商（:262-277）。
{
    const formSrc = readFileSync(ROOT + "qml/pages/providers/ProviderFormDialog.qml", "utf8");
    const initFn = extractBlock(formSrc, "function _loadInitialSettings(provider, app)");
    const evFn = extractBlock(formSrc, "function _loadEditorView(provider, app, seq)");
    const liveFn = extractBlock(formSrc, "function _readLiveForCurrent(provider, app, seq)");
    const ocFn = extractBlock(formSrc, "function _loadOpenclawLive(provider, seq)");
    const takeFn = extractBlock(formSrc, "function loadTakeoverStatus()");
    const m = loadMockJs("qml/pages/providers/mock.js");
    const hooks = ["setLiveSettings", "setLiveSettingsError", "liveSettingsOf",
                   "setDefaultRoutesFixture", "resetLiveRouteFixtures",
                   "setTakeoverStatus", "takeoverCalls"];
    for (const h of hooks)
        check(typeof vm.runInContext("typeof " + h + " === 'function' ? " + h + " : null", m.ctx) === "function",
              "L-mock 钩子存在：" + h);

    function buildVm(invokeImpl) {
        const calls = [];
        const errs = [];
        const ctx = {
            console,
            Api: { invoke(cmd, args) {
                calls.push({ cmd, args });
                let r;
                try { r = invokeImpl(cmd, args); }
                catch (e) { return Promise.reject(e); }
                return Promise.resolve(r);
            } },
            __calls: calls, __errs: errs,
            __configDraft: "{}", __liveSeq: 0, __takeoverStatus: null,
        };
        vm.createContext(ctx);
        // QML 属性赋值（configDraft = x / errorMessage = x / takeoverStatus = x）
        // 在提取体里是裸标识符赋值——同名全局桥接到 harness 槽位。
        vm.runInContext(`
            var root = { get _liveSeq() { return __liveSeq; }, set _liveSeq(v) { __liveSeq = v; },
                         get configDraft() { return __configDraft; },
                         set configDraft(v) { __configDraft = v; },
                         get takeoverStatus() { return __takeoverStatus; },
                         set takeoverStatus(v) { __takeoverStatus = v; },
                         settingsTextEdit: { text: "" } };
            Object.defineProperty(globalThis, "configDraft", {
                get() { return __configDraft; }, set(v) { __configDraft = v; },
            });
            // QML id 引用在提取体里表现为裸标识符：以 vm 上下文变量形式提供桩对象
            // （globalThis 扩展属性在本沙箱不作为全局标识符解析）。
            var settingsTextEdit = { text: "" };
            Object.defineProperty(globalThis, "errorMessage", {
                get() { return __errMsg; }, set(v) { __errMsg = v; },
            });
            var editorViewApps = ["claude", "codex", "gemini", "grokbuild", "agy"];
            var liveReadApps = ["claude-desktop", "hermes"];
            var additiveSkipApps = ["opencode", "pi", "mcode", "kimi", "qoder", "dsh",
                                    "omp", "copilot", "workbuddy", "codebuddy", "zcode"];
            ${initFn}
            ${evFn}
            ${liveFn}
            ${ocFn}
            ${takeFn}
            function run(provider, app) { _loadInitialSettings(provider, app); }
        `, ctx);
        ctx.__errMsg = "";
        return ctx;
    }

    // L-1 ① editorView 族：codex 编辑 ⇒ 只发 get_provider_editor_view（带 meta），
    //     view.settings 替换草稿；**不发** get_current_provider/read。
    {
        const ctx = buildVm((cmd) => {
            if (cmd === "get_provider_editor_view")
                return { settings: { env: { ANTHROPIC_BASE_URL: "https://live" } }, inactive: [] };
            throw new Error("不该发的命令: " + cmd);
        });
        ctx.run({ id: "p1", settingsConfig: { env: { X: "ssot" } }, category: "official",
                  meta: { providerType: "codex" } }, "codex");
        await settle();
        check(ctx.__calls.length === 1 && ctx.__calls[0].cmd === "get_provider_editor_view",
              "L-1a editorView 族只发 get_provider_editor_view（上游 :197-217 先 return）");
        check(ctx.__calls[0].args.app === "codex"
                  && ctx.__calls[0].args.providerId === "p1"
                  && ctx.__calls[0].args.category === "official"
                  && ctx.__calls[0].args.meta !== undefined,
              "L-1b codex 额外带 meta、category/providerId 照传（上游 :199-205）");
        check(JSON.parse(ctx.__configDraft).env.ANTHROPIC_BASE_URL === "https://live",
              "L-1c view.settings **替换**草稿（上游 commitLiveState(true, view.settings)）");
        check(ctx.__errMsg === "", "L-1d 成功路径无错误提示");
    }

    // L-1e gemini/claude 同分支；非 codex 不带 meta
    {
        const ctx = buildVm(() => ({ settings: { k: 1 }, inactive: [] }));
        ctx.run({ id: "g1", settingsConfig: {} }, "gemini");
        await settle();
        check(ctx.__calls.length === 1
                  && ctx.__calls[0].args.meta === undefined,
              "L-1e gemini 走同分支且不带 meta（上游 :205 只给 codex）");
    }

    // L-2 ① 失败 ⇒ 回退 SSOT＋提示，不炸
    {
        const ctx = buildVm(() => { throw new Error("配置文件坏了"); });
        ctx.__configDraft = '{"keep":true}';
        ctx.run({ id: "p1", settingsConfig: {} }, "codex");
        await settle();
        check(ctx.__configDraft === '{"keep":true}',
              "L-2a editorView 失败回退：draft 保持存档值（上游 :208-211）");
        check(String(ctx.__errMsg).indexOf("配置文件坏了") >= 0,
              "L-2b 失败有提示（上游 toastEditorViewFailed 的等价物）");
    }

    // L-3 ③ claude-desktop/hermes：当前生效 ⇒ 先 current 再 read；草稿整对象替换
    {
        m.ctx.resetLiveRouteFixtures();
        m.ctx.setLiveSettings("hermes", { model: "h1", endpoint: "e2" });
        m.ctx.setTakeoverStatus({ hermes: false });     // 显式未接管
        const ctx = buildVm((cmd, args) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            if (cmd === "get_current_provider") return "p-current";
            return m.regs.read_live_provider_settings(args);
        });
        ctx.run({ id: "p-current", settingsConfig: { old: 1 } }, "hermes");
        await settle(); await settle(); await settle();
        const cmds = ctx.__calls.map((c) => c.cmd);
        check(cmds.indexOf("get_proxy_takeover_status") === 0
                  && cmds.indexOf("get_current_provider") > 0
                  && cmds.indexOf("read_live_provider_settings")
                     > cmds.indexOf("get_current_provider"),
              "L-3a 顺序＝takeover → current → read（②在④之前；上游 :220 早于 :262）");
        const readCall = ctx.__calls.filter((c) => c.cmd === "read_live_provider_settings")[0];
        check(readCall && JSON.stringify(readCall.args) === JSON.stringify({ app: "hermes" }),
              "L-3b read 参数＝{app}（键名 vscode.ts:14 用 app 不是 appType）");
        const draft = JSON.parse(ctx.__configDraft);
        check(draft.model === "h1" && draft.endpoint === "e2",
              "L-3c live 整对象替换草稿（非 codex 形状——auth/config 特例已随返工删除）");
        m.ctx.resetLiveRouteFixtures();
    }

    // L-4 ③ 非当前生效 ⇒ 只查 current 不发 read
    {
        m.ctx.setTakeoverStatus({ "claude-desktop": false });
        const ctx = buildVm((cmd) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            return cmd === "get_current_provider" ? "other-id" : {};
        });
        ctx.run({ id: "p-current" }, "claude-desktop");
        await settle(); await settle(); await settle();
        const cmds = ctx.__calls.map((c) => c.cmd);
        check(cmds.length === 2 && cmds[0] === "get_proxy_takeover_status"
                  && cmds[1] === "get_current_provider",
              "L-4 编辑非当前项 ⇒ takeover＋current 两条，不发 read（上游 :278-280）");
    }

    // L-5 ③ read 失败 ⇒ 静默回退（与 editorView 不同：这里不打提示）
    {
        m.ctx.setTakeoverStatus({ hermes: false });
        const ctx = buildVm((cmd) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            if (cmd === "get_current_provider") return "p-current";
            throw new Error("live 读不到");
        });
        ctx.__configDraft = '{"keep":true}';
        ctx.run({ id: "p-current" }, "hermes");
        await settle(); await settle(); await settle();
        check(ctx.__configDraft === '{"keep":true}' && ctx.__errMsg === "",
              "L-5 read 失败静默回退：draft 不动且无提示（上游 :273-276 空 catch）");
    }

    // L-6 ② additive/名单外 ⇒ 一条命令都不发
    {
        for (const app of ["kimi", "opencode", "zcode", "grokbuild-x"]) {
            const ctx = buildVm(() => ({}));
            ctx.run({ id: "p1" }, app);
            await settle();
            check(ctx.__calls.length === 0, "L-6 " + app + " 不触发任何读取");
        }
    }
    // L-6b openclaw 专属分支：上游 :247-260 调 get_openclaw_live_provider 并替换草稿
    {
        const ctx = buildVm((cmd) => {
            if (cmd === "get_openclaw_live_provider") return { live: { baseUrl: "https://oc.example" } };
            return {};
        });
        ctx.__configDraft = '{"ssot":true}';
        ctx.run({ id: "oc1" }, "openclaw");
        await settle();
        const call = ctx.__calls.find((c) => c.cmd === "get_openclaw_live_provider");
        check(call && call.args && call.args.providerId === "oc1"
                  && ctx.__configDraft.indexOf("oc.example") >= 0,
              "L-6b openclaw 调 get_openclaw_live_provider{providerId} 并替换配置草稿");
    }

    // L-7 会话令牌：editorView 在途回包在窗口重开后作废
    {
        let resolveLate = null;
        const ctx = buildVm((cmd) => new Promise((res) => { resolveLate = () => res({ settings: { late: 1 }, inactive: [] }); }));
        ctx.__configDraft = '{"ssot":true}';
        ctx.run({ id: "p1", settingsConfig: {} }, "codex");
        await settle();
        ctx.__liveSeq++;                     // openFor 再入 ⇒ 令牌前进
        resolveLate();
        await settle();
        check(ctx.__configDraft === '{"ssot":true}',
              "L-7 过期 editorView 回包被丢弃（_liveSeq 比对）");
    }

    // L-8 源接线断言：分支表与上游一致
    {
        check(/readonly property var editorViewApps: \["claude", "codex", "gemini", "grokbuild", "agy"\]/.test(formSrc),
              "L-8a editorViewApps＝上游 appSpecs editorView 族五项（侧栏已可达全部应用）");
        check(/readonly property var liveReadApps: \["claude-desktop", "hermes"\]/.test(formSrc),
              "L-8b liveReadApps＝上游通用读取档在本表单内可达的两项");
        check(/additiveSkipApps/.test(formSrc) && /_loadInitialSettings/.test(formSrc)
                  && formSrc.indexOf("_loadInitialSettings(provider, app)") > 0,
              "L-8c openFor 的编辑分支调 _loadInitialSettings（分流入口）");
        // 旧实现的痕迹不许残留
        check(!/_loadLiveSettings\(/.test(formSrc),
              "L-8d 旧函数名 _loadLiveSettings 已不存在（防止双份实现并存）");
    }

    // L-9 mock：未注入 ⇒ 抛错；注入后可读回
    {
        m.ctx.resetLiveRouteFixtures();
        let threw = false;
        try { m.regs.read_live_provider_settings({ app: "hermes" }); } catch (e) { threw = true; }
        check(threw, "L-9a mock 未注入时 read 抛错（回退分支可测）");
        m.ctx.setLiveSettings("hermes", { a: 1 });
        check(m.regs.read_live_provider_settings({ app: "hermes" }).a === 1,
              "L-9b 注入后可读回");
        m.ctx.resetLiveRouteFixtures();
    }

    // L-10 ② 接管为真 ⇒ ④通用读取零调用；①editorView 照常（指挥官点名的那例）
    {
        // ④侧：hermes 被接管 ⇒ takeover 之后一条都不发
        m.ctx.resetLiveRouteFixtures();
        m.ctx.setLiveSettings("hermes", { model: "h1" });
        m.ctx.setTakeoverStatus({ hermes: true });
        const c4 = buildVm((cmd, args) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            if (cmd === "get_current_provider") return "p-current";
            return m.regs.read_live_provider_settings(args);
        });
        c4.__configDraft = '{"ssot":true}';
        c4.run({ id: "p-current", settingsConfig: {} }, "hermes");
        await settle(); await settle(); await settle();
        const cmds4 = c4.__calls.map((c) => c.cmd);
        check(cmds4.length === 1 && cmds4[0] === "get_proxy_takeover_status",
              "L-10a 接管为真 ⇒ ④零调用（连 current 都不查，直接回退 SSOT）");
        check(c4.__configDraft === '{"ssot":true}',
              "L-10b 草稿保持存档值（上游 :222 commitLiveState(true,null,null)）");

        // ①侧：同一次接管状态下，codex 编辑照常走 editorView——takeover 不挡它
        m.ctx.setTakeoverStatus({ hermes: true, codex: true });
        const c1 = buildVm((cmd) => {
            if (cmd === "get_provider_editor_view")
                return { settings: { env: { K: "v" } }, inactive: [] };
            throw new Error("不该发的命令: " + cmd);
        });
        c1.run({ id: "p1", settingsConfig: {} }, "codex");
        await settle(); await settle();
        check(c1.__calls.length === 1 && c1.__calls[0].cmd === "get_provider_editor_view",
              "L-10c 接管为真也不挡①editorView（上游 :197 在 :220 之前）");
        check(JSON.parse(c1.__configDraft).env.K === "v",
              "L-10d ①的 view.settings 照样替换草稿");
        m.ctx.resetLiveRouteFixtures();
    }

    // L-11 接管命令失败 ⇒ 按未接管处理（④照读），不弹错
    {
        m.ctx.resetLiveRouteFixtures();
        m.ctx.setLiveSettings("hermes", { model: "h1" });
        m.ctx.setTakeoverStatus(null);                  // 命令抛错
        const ctx = buildVm((cmd, args) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            if (cmd === "get_current_provider") return "p-current";
            return m.regs.read_live_provider_settings(args);
        });
        ctx.run({ id: "p-current", settingsConfig: {} }, "hermes");
        await settle(); await settle(); await settle();
        const cmds = ctx.__calls.map((c) => c.cmd);
        check(cmds.indexOf("read_live_provider_settings") >= 0,
              "L-11a 接管查询失败 ⇒ 按未接管继续读 live");
        check(ctx.__errMsg === "", "L-11b 失败不弹提示");
        m.ctx.resetLiveRouteFixtures();
    }

    // L-12 每次打开都重拉（验收修正）：上游在代理模式 mutation 后 invalidate
    // takeoverStatus（useProxyStatus.ts:95/:146/:178），表单长驻 ⇒ 缓存会读到旧值。
    {
        m.ctx.resetLiveRouteFixtures();
        m.ctx.setLiveSettings("hermes", { model: "h1" });
        m.ctx.setTakeoverStatus({ hermes: false });
        const ctx = buildVm((cmd, args) => {
            if (cmd === "get_proxy_takeover_status") return m.regs.get_proxy_takeover_status();
            if (cmd === "get_current_provider") return "p-current";
            return m.regs.read_live_provider_settings(args);
        });
        ctx.run({ id: "p-current", settingsConfig: {} }, "hermes");
        await settle(); await settle(); await settle();
        const firstRound = ctx.__calls.filter((c) => c.cmd === "get_proxy_takeover_status").length;
        check(firstRound === 1, "L-12a 首次打开拉一次");
        // 别处把接管切到真，再打开同一表单 ⇒ 应重新拉并据此跳过 live 读取
        m.ctx.setTakeoverStatus({ hermes: true });
        ctx.run({ id: "p-current", settingsConfig: {} }, "hermes");
        await settle(); await settle(); await settle();
        const total = ctx.__calls.filter((c) => c.cmd === "get_proxy_takeover_status").length;
        check(total === 2, "L-12b 二次打开**会再发一次**（不缓存复用，对齐上游 invalidate）");
        const readCount = ctx.__calls.filter((c) => c.cmd === "read_live_provider_settings").length;
        check(readCount === 1,
              "L-12c 第二次因接管为真而跳过 read（新状态生效，不是沿用旧的 false）");
        m.ctx.resetLiveRouteFixtures();
    }

    // L-13 源接线断言：takeover 只挡④、位置在①之后
    {
        const initBlock = extractBlock(formSrc, "function _loadInitialSettings(provider, app)");
        const iEditor = initBlock.indexOf("_loadEditorView");
        const iTake = initBlock.indexOf("loadTakeoverStatus()");
        check(iEditor >= 0 && iTake > iEditor,
              "L-13a 源码里 editorView 分支在 takeover 判定之前返回（上游分支顺序）");
        check(/property var takeoverStatus: null/.test(formSrc),
              "L-13b takeoverStatus 属性存在且默认 null（＝未知按未接管）");
        check(!/get_proxy_takeover_status"\s*,\s*\{/.test(formSrc),
              "L-13c 调用不带参数（上游 api/proxy.ts:43-44 无参）");
    }
}

// ==================== ② agy/dsh 桌面状态（AppsPage）====================
{
    const pageSrc = readFileSync(ROOT + "qml/pages/apps/AppsPage.qml", "utf8");
    const loadFn = extractBlock(pageSrc, "function loadCompanionDesktopStatuses()");
    const m = loadMockJs("qml/pages/apps/mock.js");
    for (const h of ["setCompanionDesktopStatus", "companionStatusCalls", "resetCompanionFixtures"])
        check(typeof vm.runInContext("typeof " + h + " === 'function' ? " + h + " : null", m.ctx) === "function",
              "A-mock 钩子存在：" + h);

    function buildVm() {
        const calls = [];
        const status = {};
        const ctx = {
            console, status, __status: status, __calls: calls,
            // m.regs 在 installMock 之后才有内容；invoke 延迟取（闭包引用 regs 对象本身）
            Api: { invoke(cmd) {
                calls.push(cmd);
                try { return Promise.resolve(m.regs[cmd]()); }
                catch (e) { return Promise.reject(e); }
            } },
        };
        vm.createContext(ctx);
        vm.runInContext(`
            var page = { get desktopStatus() { return __status; },
                         set desktopStatus(v) { __status = v; } };
            // QML 属性同名全局转发（提取出的函数体引用裸标识符）
            var companionDesktopApps = ["agy", "dsh"];
            ${loadFn}
            function run() { loadCompanionDesktopStatuses(); }
        `, ctx);
        // 让 registerMock 的抛错经 Promise.reject 表达
        ctx.Api.invoke = (cmd) => {
            ctx.__calls.push(cmd);
            try { return Promise.resolve(m.regs[cmd]()); }
            catch (e) { return Promise.reject(e); }
        };
        return ctx;
    }

    // A-1 默认 fixture：agy installed=true / dsh installed=false，各拉一次
    {
        m.ctx.resetCompanionFixtures();
        const ctx = buildVm();
        ctx.run();
        await settle();
        const calls = ctx.__calls.slice().sort();
        check(calls.length === 2 && calls[0] === "get_agy_desktop_status"
                  && calls[1] === "get_dsh_desktop_status",
              "A-1a 两条命令各发一次、无参（上游 settings.ts:155-161）");
        // 页面函数体每次写入都是**全新对象**（QML property var 赋值语义），断言要读
        // __status 引用而不是建立时的 status 快照。
        check(ctx.__status.agy && ctx.__status.agy.installed === true,
              "A-1b agy installed 落进 desktopStatus");
        check(ctx.__status.dsh && ctx.__status.dsh.installed === false,
              "A-1c dsh installed=false 如实记录");
    }

    // A-2 失败按未安装处理、不弹错（页面侧＝条目 installed:false，无异常路径）
    {
        m.ctx.resetCompanionFixtures();
        m.ctx.setCompanionDesktopStatus("agy", null);       // 未设 ⇒ 抛错
        const ctx = buildVm();
        let threw = false;
        try { ctx.run(); } catch (e) { threw = true; }
        await settle();
        check(!threw, "A-2a 查询失败不在同步路径抛出");
        check(ctx.__status.agy && ctx.__status.agy.installed === false,
              "A-2b 失败 ⇒ 按未安装处理（installed:false），不弹错");
        check(ctx.__status.dsh !== undefined, "A-2c 另一条不受牵连");
    }

    // A-3 displayName 缺省时不放键也正常（Option skip 语义）
    {
        m.ctx.resetCompanionFixtures();
        m.ctx.setCompanionDesktopStatus("agy", { supported: true, installed: true });
        const ctx = buildVm();
        ctx.run();
        await settle();
        check(ctx.__status.agy.running === false && ctx.__status.agy.installed === true,
              "A-3 缺 running/displayName 键时归一为 false/absent，不炸");
        m.ctx.resetCompanionFixtures();
    }

    // A-4 源接线断言：卡片状态行区分 companion（已安装/未安装文案键在词典）
    {
        const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));
        check(typeof dict["appsPage.installAlreadyInstalled"] === "string"
                  && typeof dict["common.notInstalled"] === "string",
              "A-4 已安装/未安装文案键都在词典");
        check(/companion[\s\S]{0,300}installAlreadyInstalled/.test(pageSrc),
              "A-5 卡片状态行对 companion 应用走「已安装/未安装」分支");
    }
}

// ==================== ③ claude-desktop 默认路由预填（ProviderFormDialog）====================
{
    const formSrc = readFileSync(ROOT + "qml/pages/providers/ProviderFormDialog.qml", "utf8");
    const seedFn = extractBlock(formSrc, "function _seedClaudeDesktopDefaults(app)");
    const m = loadMockJs("qml/pages/providers/mock.js");

    function buildVm(seedDraft) {
        const calls = [];
        const ctx = {
            console, __draft: seedDraft, __liveSeq: 0,
            Api: { invoke(cmd, args) {
                calls.push({ cmd, args });
                // mock 的抛错要经 reject 表达（页面侧 .catch 才接得住）
                try { return Promise.resolve(m.regs[cmd](args)); }
                catch (e) { return Promise.reject(e); }
            } },
            __calls: calls,
        };
        vm.createContext(ctx);
        vm.runInContext(`
            var settingsTextEdit = { text: "" };   // QML id 裸标识符桩（拆环后直写链需要）
            var root = { get _liveSeq() { return __liveSeq; }, set _liveSeq(v) { __liveSeq = v; },
                         get configDraft() { return __draft; }, set configDraft(v) { __draft = v; } };
            // 同 L 块：提取体里的裸赋值 configDraft 桥到 __draft
            Object.defineProperty(globalThis, "configDraft", {
                get() { return __draft; },
                set(v) { __draft = v; },
            });
            ${seedFn}
            function run(app) { _seedClaudeDesktopDefaults(app); }
        `, ctx);
        return ctx;
    }

    // R-1 claude-desktop 新建 ⇒ 四档 env 键预进草稿（值留空）
    {
        m.ctx.resetLiveRouteFixtures();
        const ctx = buildVm('{"env":{"ANTHROPIC_BASE_URL":""}}');
        ctx.run("claude-desktop");
        await settle();
        check(ctx.__calls.length === 1 && ctx.__calls[0].cmd === "get_claude_desktop_default_routes"
                  && (ctx.__calls[0].args === undefined || ctx.__calls[0].args === null
                      || Object.keys(ctx.__calls[0].args).length === 0),
              "R-1a 无参调用 get_claude_desktop_default_routes");
        const cfg = JSON.parse(ctx.__draft);
        check(cfg.env.ANTHROPIC_DEFAULT_SONNET_MODEL === ""
                  && cfg.env.ANTHROPIC_DEFAULT_OPUS_MODEL === ""
                  && cfg.env.ANTHROPIC_DEFAULT_HAIKU_MODEL === "",
              "R-1b 三档 env 键预填且值为空（用户自填）");
        check(cfg.env.ANTHROPIC_BASE_URL === "",
              "R-1c 原有键保留不被清");
    }

    // R-2 非 claude-desktop 不发
    {
        const ctx = buildVm("{}");
        ctx.run("codex");
        await settle();
        check(ctx.__calls.length === 0, "R-2 其他应用不发该命令");
    }

    // R-3 取不到路由 ⇒ 草稿不动、不弹错
    {
        m.ctx.setDefaultRoutesFixture(null, "路由读取失败");
        const ctx = buildVm('{"keep":1}');
        ctx.run("claude-desktop");
        await settle();
        check(ctx.__draft === '{"keep":1}', "R-3 失败回退：草稿保持占位");
        m.ctx.resetLiveRouteFixtures();
    }

    // R-4 mock 形状：默认三条含 routeId/envKey/supports1m（camelCase＋supports1m rename）
    {
        const routes = m.regs.get_claude_desktop_default_routes({});
        check(Array.isArray(routes) && routes.length >= 3
                  && routes.every((r) => typeof r.routeId === "string"
                                          && typeof r.envKey === "string"
                                          && typeof r.supports1m === "boolean"),
              "R-4 默认 fixture 形状＝ClaudeDesktopDefaultRoute{routeId,envKey,supports1m}");
    }

    // R-5 源接线：只有 openFor 的新建分支调它（编辑分支不调）
    {
        const openFor = extractBlock(formSrc, "function openFor(provider, app)");
        const editBranch = openFor.slice(0, openFor.indexOf("} else {"));
        const addBranch = openFor.slice(openFor.indexOf("} else {"));
        check(addBranch.indexOf("_seedClaudeDesktopDefaults") >= 0
                  && editBranch.indexOf("_seedClaudeDesktopDefaults") < 0,
              "R-5 预填只在新建分支；编辑已有供应商不覆盖草稿（上游 didSeed 语义 :752-763）");
        check(editBranch.indexOf("_loadInitialSettings") >= 0,
              "R-5b 初始配置读回只在编辑分支（新建无可对的 current）");
    }
}

console.log(failures === 0 ? "\n全部通过" : `\n失败 ${failures} 项`);








//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。

//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。





// ==================== 计数断言护栏（尾部断言） ====================
// 实际执行的 check 条数必须等于 GUARD_EXPECTED。若你往文件尾追加了断言块却落在
// 原 process.exit 之后，这里会因条数不符而红——本仓踩过两次（追加成死代码）。
const GUARD_EXPECTED = 63;
if (__guardCount !== GUARD_EXPECTED) {
    console.error("GUARD-FAIL: 已执行 " + __guardCount + " 条断言，期望 " + GUARD_EXPECTED
        + " 条。多出的部分很可能落在 process.exit 之后没被执行（把新块挪到护栏之前），"
        + "或你加了断言没同步 GUARD_EXPECTED。");
    process.exit(1);
}
console.log("guard: " + __guardCount + " 条断言全部执行");
// 护栏之后的任何可执行语句都是死代码（process.exit 已定去留）。这段自检把
// 「追加到文件最末尾」这种形态也抓住——纯计数断言抓不到它：新块的 check 在
// 护栏之后执行不了，__guardCount 不变，条数依旧相符。故显式扫描尾段。
{
    // 结构性收尾行判定：整行只由 } ) ] ; , 与空白构成 ⇒ 是收尾符号而非语句。
    // 逐字符判定而不用正则：反斜杠经「工具源码 → 模板串 → 生成文件」两层转写后
    // \s 会落成裸 s（实测），字符类因此静默失效。
    function isStructuralCloser(line) {
        var t = line.trim();
        if (t === "") return true;
        for (var q = 0; q < t.length; q++) {
            var c = t.charAt(q);
            // 允许集含左括号：IIFE 闭合形态是 })(); ——带一个 "("。漏了它就会把
            // async IIFE 包裹的脚本（skill-zip 冒烟）的正常收尾误判成死代码。
            if (c !== "}" && c !== ")" && c !== "(" && c !== "]" && c !== ";" && c !== ",") return false;
        }
        return true;
    }
    // ⚠ 运行时读**自身源文件**取尾段，不用工具插入时拍的快照：快照含护栏自身，
    // 自检会扫到自己刚写进去的 base64 负载并报假阳（实测 bottom-nav 误报一行，
    // 那行其实是护栏自己的字符串）。以 ANCHOR 注释为界取其后内容。
    const fs = await import("node:fs");
    // file:// URL → 本地路径：剥掉前导斜杠的 Windows 盘符形式，再解 percent-编码。
    let selfPath = decodeURIComponent(import.meta.url.replace(/^file:\/+/, ""));
    if (/^[A-Za-z]:/.test(selfPath) === false && selfPath.startsWith("/")) selfPath = selfPath.slice(1);
    const whole = fs.readFileSync(selfPath, "utf8");
    // lastIndexOf 而非 indexOf：自检代码里就有一处 "// __GUARD_ANCHOR__" 字符串
    // 字面量（本行上方），indexOf 会命中它而不是真正的锚点注释行。
    const anchorPos = whole.lastIndexOf("// __GUARD_ANCHOR__");
    const tailSrc = anchorPos >= 0 ? whole.slice(anchorPos) : "";
    const dead = tailSrc
        .split("\n")
        // 正则一律 new RegExp＋字符串：字面量里的反斜杠与右花括号会被外层模板串
        // 吃掉（两种都实测踩过）；本注释自身也在模板串内，不得含反引号。
        .map((l) => l.replace(new RegExp("//.*$"), "").trim())
        .filter((l) => l !== ""
                // 结构性收尾行不算死代码：单独的右括号/方括号/分号、IIFE 的
                // })(); 、以及 })(); 的各种空白变体（skill-zip 冒烟整体包在
                // (async () => {…})() 里，其闭合行曾被误判为死代码）。
                // 反斜杠在「工具源码 → 模板串 → 生成文件」两层转写里极易出错
                // （实测 \} 落地成 } ——字符串里的非法转义）。故这里不用正则，
                // 改用逐字符判定：去掉所有收尾符号后若只剩空白 ⇒ 属结构性收尾行。
                && !isStructuralCloser(l)
                // process.exit( 开头不算死代码：脚本主体常包在 async IIFE 里，其收尾
                // exit 位于护栏之后却仍会执行（实测 skill-zip 冒烟如此，误判过）。
                // 用 startsWith 而非正则：反斜杠经两层转写后 \( 会落成裸 ( ⇒ 非法。
                && !l.startsWith("process.exit(")
                && !(new RegExp("^process\\.exit")).test(l));
    if (dead.length > 0) {
        console.error("GUARD-FAIL(尾部死代码): 护栏之后还有 " + dead.length + " 行可执行代码，"
            + "它们不会被执行。把它们挪到本护栏之前，或删掉。首行示例：" + dead[0].slice(0, 70));
        process.exit(1);
    }
}
// __GUARD_ANCHOR__   ← 自检扫描的起点：此行**之后**的内容即「护栏后的尾段」。
//                      放在自检块之后而不是之前，否则会把护栏自身那十几行也算成
//                      死代码（实测报 18 行假阳）。
process.exit(failures ? 1 : 0);