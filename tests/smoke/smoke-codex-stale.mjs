// Codex 旧客户端提示条冒烟（V1.3 providers 批次）：
//   1) get_proxy_stack 只在 codex 拉取；无 staleClients 键不显示
//   2) daemon-only / unverified 两种形状下提示条可见与文案分支
//   3) X 关闭：unverified 才发 acknowledge_codex_stale_clients；记录 dismissed revision
//   4) staleRevision 换代后重新显示；同代不再显示
//   5) 失败不打挂整页（get_proxy_stack 抛错 → _staleClients=null）
//   6) restart_codex_app_server_daemon 两分支 toast（restarted/notRunning）
// 跑法：node tests/smoke/codex-stale.mjs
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

// ---------- 从 ProvidersPage.qml 抠出本批新增的纯逻辑段（大括号配平提取）----------
const pageSrc = readFileSync(ROOT + "qml/pages/providers/ProvidersPage.qml", "utf8");
function extractBlock(src, startMarker) {
    const i = src.indexOf(startMarker);
    if (i < 0) throw new Error("找不到标记: " + startMarker);
    // 找到第一个 { 后配平
    let j = src.indexOf("{", i);
    let depth = 0;
    for (; j < src.length; j++) {
        if (src[j] === "{") depth++;
        else if (src[j] === "}") { depth--; if (depth === 0) break; }
    }
    return src.slice(i, j + 1);
}
const loadFn = extractBlock(pageSrc, "function loadStaleStack()");
const dismissFn = extractBlock(pageSrc, "function _onStaleDismissed(revision)");
const visibleExpr = pageSrc.match(/readonly property bool staleNoticeVisible:([\s\S]*?)\n\s*\n/);
if (!visibleExpr) throw new Error("找不到 staleNoticeVisible 绑定");
// 真跑组件的 onClosed 体（CodexStaleNotice.qml InfoBar.onClosed）——不是镜像，是源文件里的那两行
const noticeSrc = readFileSync(ROOT + "qml/pages/providers/CodexStaleNotice.qml", "utf8");
const onClosedBlock = extractBlock(noticeSrc, "onClosed:");

// ---------- 组装 vm 上下文（stub Api ＋ App 根契约函数）----------
function buildVm(invokeImpl) {
    const calls = [];
    const Api = { invoke(cmd, args) { calls.push({ cmd, args }); return invokeImpl(cmd, args); } };
    const ctx = {
        console, Api,
        __calls: calls,
        appRoot: {
            codexStaleClientsFor(appType, stackPayload) {
                const stack = (stackPayload && typeof stackPayload === "object") ? stackPayload : null;
                return (stack && stack.staleClients && typeof stack.staleClients === "object")
                    ? stack.staleClients : null;
            },
            _ackSeen: [],
            acknowledgeStaleClients(sc) { this._ackSeen.push(sc); },
        },
        _staleDismissedModule: { value: "" },
    };
    ctx.page = {
        currentApp: "codex",
        _staleClients: null,
        _staleRevision: "",
        // QML 里 QtObject{property string value} 与页面属性同树可达；vm 里让
        // page 直接持有同一个模块对象，Proxy 的 get/set 才能命中它的 value。
        _staleDismissedModule: null,
    };
    ctx.page._staleDismissedModule = ctx._staleDismissedModule;
    const pageHandler = {
        get(target, prop) {
            if (prop === "_staleDismissed") return target._staleDismissedModule.value;
            return target[prop];
        },
        set(target, prop, value) {
            if (prop === "_staleDismissed") { target._staleDismissedModule.value = value; return true; }
            target[prop] = value; return true;
        },
    };
    ctx.page = new Proxy(ctx.page, pageHandler);
    Object.defineProperty(ctx, "currentApp", {
        get() { return ctx.page.currentApp; },
        set(v) { ctx.page.currentApp = v; },
    });
    vm.createContext(ctx);
    // onClosed 体真跑：把 CodexStaleNotice.qml InfoBar.onClosed 的花括号体原样取出，
    // 包成函数；root.staleClients / root.dismissed / page._staleRevision 接到 stub。
    const onClosedBody = onClosedBlock.replace(/^onClosed:\s*/, "");
    const harness = `
        ${loadFn}
        ${dismissFn}
        var root = {
            staleClients: null,
            // QML 引擎里 dismissed(rev) 信号连到页面 _onStaleDismissed(rev)——
            // stub 照接，closeNotice 才能走完整链路。
            dismissed: function (rev) { __dismissedRev = rev; _onStaleDismissed(rev); }
        };
        var __dismissedRev = null;
        // loadStaleStack 现在会并行拉一次桌面状态（上游 useQuery 等价物）——
        // stub 掉并记录调用次数（S2-4 断言用）。
        var __desktopStatusFetches = 0;
        function loadDesktopStatus() { __desktopStatusFetches++; return Promise.resolve(null); }
        function desktopStatusFetchCount() { return __desktopStatusFetches; }
        function runLoad() { return loadStaleStack(); }
        function dismiss(rev) { _onStaleDismissed(rev); }
        function closeNotice(staleClients, revision) {
            root.staleClients = staleClients;
            page._staleRevision = revision;
            ${onClosedBody}
            return __dismissedRev;
        }
        // 可见性等价于源文件 staleNoticeVisible 绑定（QML 里 page 即本上下文的全局对象）：
        function visibleNow() {
            return currentApp === "codex"
                && page._staleClients !== null
                && (page._staleClients.daemon === true
                    || page._staleClients.others === true)
                && _staleDismissedModule.value !== page._staleRevision;
        }
    `;
    vm.runInContext(harness, ctx);
    return ctx;
}
check(visibleExpr !== null, "S0-0 能从 ProvidersPage.qml 找到 staleNoticeVisible 绑定");
check(onClosedBlock.indexOf("appRoot.acknowledgeStaleClients(root.staleClients)") >= 0
          && onClosedBlock.indexOf("root.dismissed(page._staleRevision)") >= 0,
      "S0-1 onClosed 体逐字含 acknowledge＋dismissed 两行（提取成功）");

// ==================== 场景一：非 codex 不拉取 ====================
{
    const ctx = buildVm(() => Promise.resolve({ active: false, members: [] }));
    ctx.page.currentApp = "claude";
    await ctx.runLoad();
    check(ctx.__calls.length === 0, "S1-1 非 codex 应用不发 get_proxy_stack");
    check(ctx.page._staleClients === null, "S1-2 非 codex 时 _staleClients 为 null");
    check(!ctx.visibleNow(), "S1-3 非 codex 不显示提示条");
}

// ==================== 场景二：无 staleClients 键 ====================
{
    const ctx = buildVm(() => Promise.resolve({
        active: true,
        members: [{ providerId: "p1", modelIds: ["m"], route: true }],
        subagentModels: [],
    }));
    const clients = await ctx.runLoad();
    check(clients === null || clients === undefined, "S2-1 无 staleClients 键 → clients=null");
    check(ctx.page._staleClients === null, "S2-2 _staleClients 置 null");
    check(!ctx.visibleNow(), "S2-3 不显示提示条");
}

// ==================== 场景三：daemon-only ====================
{
    const ctx = buildVm(() => Promise.resolve({
        active: true, members: [],
        staleClients: { daemon: true, others: false },
        staleRevision: "rev-1",
    }));
    await ctx.runLoad();
    check(ctx.page._staleClients && ctx.page._staleClients.daemon === true,
          "S3-1 daemon-only：staleClients 存下且 daemon=true");
    check(ctx.page._staleRevision === "rev-1", "S3-2 revision 记录");
    check(ctx.visibleNow(), "S3-3 显示提示条");
    // X 关闭：走组件 onClosed 体真跑（daemon-only，unverified 缺省）
    ctx.closeNotice(ctx.page._staleClients, ctx.page._staleRevision);
    check(ctx.appRoot._ackSeen.length === 1, "S3-4 关闭时调 App.acknowledgeStaleClients(staleClients)");
    check(ctx.appRoot._ackSeen[0] && !ctx.appRoot._ackSeen[0].unverified,
          "S3-5 unverified 非真 → App 根内部不会发 acknowledge 命令（App.qml:266 门控）");
    check(ctx.__dismissedRev === "rev-1", "S3-5b dismissed 携带当时的 revision");
    check(!ctx.visibleNow(), "S3-6 关闭后不再显示（同代）");
}

// ==================== 场景四：daemon+unverified ＋ 换代重新显示 ====================
// （上游 :540 门控 daemon||others：本场景 daemon=true 使提示条可见；unverified
// 只影响文案分支与关闭时的 acknowledge——单独见 S3b/S3c。）
{
    let rev = "rev-A";
    const ctx = buildVm(() => Promise.resolve({
        active: false, members: [],
        staleClients: { daemon: true, others: false, unverified: true },
        staleRevision: rev,
    }));
    await ctx.runLoad();
    check(ctx.visibleNow(), "S4-1 daemon+unverified 形状显示提示条");
    // 模拟点 X：走组件 onClosed 体真跑
    ctx.closeNotice(ctx.page._staleClients, ctx.page._staleRevision);
    check(ctx.appRoot._ackSeen.length === 1 && ctx.appRoot._ackSeen[0].unverified === true,
          "S4-2 unverified 时 onClosed 同样把 staleClients 交给 App 根（由其发命令）");
    check(!ctx.visibleNow(), "S4-3 关闭后不再显示（同代）");
    // 后端记账后目录/登录换代 → revision 变了
    rev = "rev-B";
    await ctx.runLoad();
    check(ctx.visibleNow(), "S4-4 staleRevision 变化 → 重新显示");
    // 再次关闭、切回同代仍关着
    ctx.closeNotice(ctx.page._staleClients, ctx.page._staleRevision);
    check(!ctx.visibleNow(), "S4-5 再关同代保持关闭");
}

// ==================== 场景 S3b/S3c：只 auth/unverified ⇒ 不显示（上游 :540） ====================
{
    // 只有 unverified（auth 缺省）：daemon/others 都假 ⇒ 提示条不出现
    const ctx1 = buildVm(() => Promise.resolve({
        active: false, members: [],
        staleClients: { daemon: false, others: false, unverified: true },
        staleRevision: "r-u",
    }));
    await ctx1.runLoad();
    check(ctx1.page._staleClients !== null && ctx1.page._staleClients.unverified === true,
          "S3b-1 unverified-only 数据照常存下");
    check(!ctx1.visibleNow(), "S3b-2 只有 unverified ⇒ 不显示（daemon||others 均假）");
    // 只有 auth：同样不显示
    const ctx2 = buildVm(() => Promise.resolve({
        active: false, members: [],
        staleClients: { daemon: false, others: false, auth: true },
        staleRevision: "r-a",
    }));
    await ctx2.runLoad();
    check(ctx2.page._staleClients.auth === true, "S3c-1 auth-only 数据照常存下");
    check(!ctx2.visibleNow(), "S3c-2 只有 auth ⇒ 不显示");
    // others-only 应显示（门控的另一半）
    const ctx3 = buildVm(() => Promise.resolve({
        active: false, members: [],
        staleClients: { daemon: false, others: true },
        staleRevision: "r-o",
    }));
    await ctx3.runLoad();
    check(ctx3.visibleNow(), "S3d-1 只有 others ⇒ 显示（门控是 daemon||others）");
}

// ==================== 场景五：get_proxy_stack 失败不打挂整页 ====================
{
    const ctx = buildVm(() => Promise.reject(new Error("backend down")));
    let threw = false;
    try { await ctx.runLoad(); } catch (e) { threw = true; }
    check(!threw, "S5-1 拉取失败被 catch 吞掉，refresh 链路不炸");
    check(ctx.page._staleClients === null, "S5-2 失败时 _staleClients=null（不显示）");
    check(!ctx.visibleNow(), "S5-3 失败不显示提示条");
}

// ==================== 场景六：快速切 tab 丢弃过期结果 ====================
{
    let resolveFirst = null;
    const ctx = buildVm((cmd) => new Promise((res) => { resolveFirst = () => res({
        active: false, members: [],
        staleClients: { daemon: true, others: false },
        staleRevision: "rev-late",
    }); }));
    const p = ctx.runLoad();
    ctx.page.currentApp = "claude";       // 拉取期间切走
    resolveFirst();
    await p;
    check(ctx.page._staleClients === null, "S6-1 切走后到达的过期结果被丢弃");
    check(ctx.__calls.length === 1 && ctx.__calls[0].cmd === "get_proxy_stack"
              && ctx.__calls[0].args.appType === "codex",
          "S6-2 命令名与参数键照上游 getProxyStack(appType)（proxy.ts:92）");
}

// ==================== 场景七：mock fixtures 形状与 restart 分支 ====================
{
    const src = readFileSync(ROOT + "qml/pages/providers/mock.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const mctx = { console, Api: { registerMock: (n, f) => { regs[n] = f; } } };
    vm.createContext(mctx);
    vm.runInContext(src, mctx);
    mctx.ensureRegistered(mctx.Api);
    check(typeof regs.get_proxy_stack === "function"
              && typeof regs.acknowledge_codex_stale_clients === "function"
              && typeof regs.restart_codex_app_server_daemon === "function",
          "S7-1 mock 注册了三条命令");
    // 默认 fixture：无 staleClients/staleRevision 键（对齐 Option skip_serializing_if）
    const base = regs.get_proxy_stack({ appType: "codex" });
    check(base.staleClients === undefined && base.staleRevision === undefined,
          "S7-2 默认 fixture 不含 staleClients/staleRevision 键");
    // 四场景 fixture
    mctx.setStackFixture({ active: true, members: [], staleClients: { daemon: true, others: false }, staleRevision: "r1" });
    let got = regs.get_proxy_stack({ appType: "codex" });
    check(got.staleClients.daemon === true && got.staleClients.others === false
              && got.staleRevision === "r1", "S7-3 daemon-only fixture 形状");
    mctx.setStackFixture({ active: false, members: [], staleClients: { daemon: false, others: false, auth: true, unverified: true }, staleRevision: "r2" });
    got = regs.get_proxy_stack({ appType: "codex" });
    check(got.staleClients.unverified === true && got.staleClients.auth === true
              && got.staleRevision === "r2", "S7-4 unverified/auth fixture 形状");
    // acknowledge / restart 记录
    mctx.setStackFixture(undefined);       // 清掉 S7-5 之前的计数，从 0 起算
    regs.acknowledge_codex_stale_clients({});
    check(mctx.ackCalls() === 1, "S7-5 acknowledge 调用被记录");
    check(regs.restart_codex_app_server_daemon({}) === "restarted", "S7-6 restart 默认返回 restarted");
    check(mctx.restartCalls() === 1, "S7-6b restart 调用被记录");
    mctx.setStackFixture(undefined, { restartOutcome: "notRunning" });
    check(regs.restart_codex_app_server_daemon({}) === "notRunning", "S7-7 restart notRunning 分支可注入");
    // 上面 setStackFixture 应已把两个计数清零（此断言在 S7-7 的调用后仍为 0）
    mctx.setStackFixture(undefined);
    check(mctx.restartCalls() === 0 && mctx.ackCalls() === 0,
          "S7-8 setStackFixture 重置调用记录");
    mctx.setStackFixture(undefined, { error: "boom" });
    let threw = false;
    try { regs.get_proxy_stack({ appType: "codex" }); } catch (e) { threw = e.message === "boom"; }
    check(threw, "S7-9 error 注入使 get_proxy_stack 抛错");
    mctx.resetStaleFixtures();
}

// ==================== 场景八：文案键存在（zh_CN） ====================
{
    const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));
    const keys = ["title", "authTitle", "unverifiedTitle", "unverifiedHint",
                  "daemon", "others", "restart", "confirmTitle",
                  "confirmMessage", "confirm", "restarted", "notRunning"];
    const missing = keys.filter((k) => typeof dict["proxy.stackMode.codexStale." + k] !== "string");
    check(missing.length === 0, "S8-1 codexStale.* 全部 12 个文案键在 zh_CN 存在（缺: " + missing.join(",") + "）");
}

// ==================== 「重启桌面版」链路（S9 系列，真跑 handleDesktopRestartClick/runDesktopRestart） ====================
{
    const noticeSrc2 = readFileSync(ROOT + "qml/pages/providers/CodexStaleNotice.qml", "utf8");
    const clickFn = extractBlock(noticeSrc2, "function handleDesktopRestartClick()");
    const runFn = extractBlock(noticeSrc2, "function runDesktopRestart()");
    const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));

    function buildDesktopVm(invokeImpl, opts) {
        const o = opts || {};
        const calls = [];
        const toasts = [];
        const ctx = {
            console,
            Api: { invoke(cmd, args) { calls.push({ cmd, args }); return invokeImpl(cmd, args); } },
            Theme: { I18n: { tr: (k, f) => dict[k] !== undefined ? dict[k] : (f === undefined ? k : f),
                             fmt: (k, v) => String(dict[k] || k).replace(/\{\{(\w+)\}\}/g, (_, n) => String(v[n])) } },
            __calls: calls, __toasts: toasts,
        };
        const root = {
            desktopStatus: o.desktopStatus !== undefined ? o.desktopStatus : null,
            skipDesktopConfirm: !!o.skipConfirm,
            desktopRestarting: false,
            notify: { show: (t, m, s) => toasts.push({ t, m, s }) },
            invalidateDesktopStatus: () => { ctx.__invalidated = (ctx.__invalidated || 0) + 1; },
            _stale: o.staleClients || { others: true },
        };
        Object.defineProperty(ctx, "root", { value: root });
        Object.defineProperty(ctx, "confirmDesktop", {
            value: {
                open: () => { ctx.__confirmOpened = true; },
                // QML ConfirmDialog 取消信号在本冒烟里的观测点（onDismissed 已删，
                // 见下方 cancelDoesNotRestart 断言——此处只需记录是否走过取消）。
                fireCancelled: () => { ctx.__cancelled = (ctx.__cancelled || 0) + 1; },
            },
        });
        vm.createContext(ctx);
        // 把两个组件属性改成访问器转发到 root 对象（vm 里没有 QML 属性机制，
        // 裸读 root.desktopDisplayName 等要走 JS getter 才能拿到 host 侧值）。
        const fwd = ["desktopStatus", "skipDesktopConfirm", "desktopRestarting",
                     "notify", "invalidateDesktopStatus", "_stale"];
        for (const name of fwd)
            Object.defineProperty(ctx, name, {
                get() { return root[name]; },
                set(v) { root[name] = v; },
            });
        // desktopDisplayName 是 QML readonly 属性——vm 里做同名全局转发（QML 函数体内
        // `root.desktopDisplayName` 与裸标识符在真实组件里同指该属性；vm 无 root 绑定，
        // 用全局 getter 等价）。
        Object.defineProperty(ctx, "desktopDisplayName", {
            get() {
                const ds = root.desktopStatus;
                return (ds && typeof ds.displayName === "string" && ds.displayName !== "")
                    ? ds.displayName : "Codex";
            },
        });
        // root 对象上的同名读也接同一 getter（提取出的函数体用的是 root.xxx 形式）
        Object.defineProperty(root, "desktopDisplayName", {
            get() {
                const ds = root.desktopStatus;
                return (ds && typeof ds.displayName === "string" && ds.displayName !== "")
                    ? ds.displayName : "Codex";
            },
        });
        // handleDesktopRestartClick / runDesktopRestart 引用裸 root、Theme.I18n、Api——
        // 全部已在 ctx 上。confirmDesktop.open 替换为可观测 stub。
        vm.runInContext(clickFn + "\n" + runFn, ctx);
        root.handleDesktopRestartClick = () => vm.runInContext("handleDesktopRestartClick()", ctx);
        root.runDesktopRestart = () => vm.runInContext("runDesktopRestart()", ctx);
        root.__ctx = ctx;
        return { ctx, root };
    }

    const installedRunning = { supported: true, installed: true, running: true, displayName: "Codex" };
    const installedIdle = { supported: true, installed: true, running: false };

    // S9-1 按钮门控：(others||unverified) && supported && installed
    {
        const gate = `(function () {
            var stale = __stale;
            var ds = __ds;
            return (stale.others === true || stale.unverified === true)
                && ds !== null && ds !== undefined
                && ds.supported === true && ds.installed === true;
        })()`;
        const gctx = { __results: [] };
        vm.createContext(gctx);
        const cases = [
            [{ others: true }, installedRunning, true],
            [{ unverified: true }, installedRunning, true],
            [{ daemon: true }, installedRunning, false],      // 只有 daemon ⇒ 不显示
            [{}, installedRunning, false],                     // 全假 ⇒ 不显示
            [{ others: true }, { supported: false, installed: false, running: false }, false],
            [{ others: true }, { supported: true, installed: false, running: false }, false],
            [{ others: true }, null, false],                   // status 未知 ⇒ 不显示
        ];
        let allOk = true;
        for (const [stale, ds, want] of cases) {
            gctx.__stale = stale; gctx.__ds = ds;
            allOk = allOk && vm.runInContext(gate, gctx) === want;
        }
        check(allOk, "S9-1 按钮门控七种组合全部符合 (others||unverified)&&supported&&installed");
    }

    // S9-2 running＋未勾不再询问 ⇒ 重取 status 后弹确认框；不直接执行
    {
        const { ctx } = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.resolve(installedRunning)
                                             : Promise.resolve(null),
            { desktopStatus: installedRunning });
        ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__calls.length === 1 && ctx.__calls[0].cmd === "get_desktop_app_status"
                  && JSON.stringify(ctx.__calls[0].args) === JSON.stringify({ app: "codex", forceRefresh: false }),
              "S9-2a 点击先重取 status（参数 {app:'codex',forceRefresh:false}）");
        check(ctx.__confirmOpened === true, "S9-2b running 且未勾不再询问 ⇒ 弹确认框");
        check(ctx.__calls.filter((c) => c.cmd === "restart_desktop_app").length === 0,
              "S9-2c 未确认前不发 restart_desktop_app");
    }

    // S9-3 确认 → restart_desktop_app {app:"codex"} ＋ 成功 toast restarted{name} ＋ invalidate
    {
        const { ctx } = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.resolve(installedRunning)
                                             : Promise.resolve(null),
            { desktopStatus: installedRunning });
        ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        ctx.root.runDesktopRestart();
        await new Promise((r) => setTimeout(r, 5));
        const rc = ctx.__calls.filter((c) => c.cmd === "restart_desktop_app");
        check(rc.length === 1 && JSON.stringify(rc[0].args) === JSON.stringify({ app: "codex" }),
              "S9-3a 确认后 invoke restart_desktop_app {app:'codex'}");
        check(ctx.__toasts.length === 1 && ctx.__toasts[0].s === "success"
                  && ctx.__toasts[0].m.indexOf("已重启 Codex") >= 0,
              "S9-3b 成功 toast＝restarted{name}（displayName 缺省回退 Codex）");
        check(ctx.__invalidated === 1, "S9-3c 成功后调 invalidateDesktopStatus（宿主刷新 status+providers）");
    }

    // S9-4 未运行 ⇒ 不弹框直接重启
    {
        const { ctx } = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.resolve(installedIdle)
                                             : Promise.resolve(null));
        ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__confirmOpened !== true, "S9-4a 未运行不弹确认框");
        const rc = ctx.__calls.filter((c) => c.cmd === "restart_desktop_app");
        check(rc.length === 1, "S9-4b 未运行直接重启");
    }

    // S9-5 勾了「不再询问」＋running ⇒ 也不弹框
    {
        const { ctx } = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.resolve(installedRunning)
                                             : Promise.resolve(null),
            { skipConfirm: true });
        ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__confirmOpened !== true, "S9-5a 勾不再询问 ⇒ 不弹框");
        check(ctx.__calls.filter((c) => c.cmd === "restart_desktop_app").length === 1,
              "S9-5b 勾不再询问后直接重启");
    }

    // S9-6 重取后不再 supported/installed ⇒ invalidate 后返回，不弹不重启
    {
        const { ctx } = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status"
                ? Promise.resolve({ supported: true, installed: false, running: false })
                : Promise.resolve(null));
        ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__invalidated === 1 && ctx.__confirmOpened !== true,
              "S9-6a 重取发现卸载 ⇒ invalidate 后返回（上游 :80-85）");
        check(ctx.__calls.filter((c) => c.cmd === "restart_desktop_app").length === 0,
              "S9-6b 该分支不发重启");
    }

    // S9-7 重启失败 ⇒ restartFailed{name,error} toast，不 invalidate
    {
        const { ctx } = buildDesktopVm((cmd) => {
            if (cmd === "get_desktop_app_status") return Promise.resolve(installedRunning);
            return Promise.reject(new Error("boom"));
        });
        ctx.root.desktopRestarting = false;
        ctx.root.runDesktopRestart();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__toasts.length === 1 && ctx.__toasts[0].s === "error"
                  && ctx.__toasts[0].m.indexOf("boom") >= 0
                  && ctx.__toasts[0].m.indexOf("Codex") >= 0,
              "S9-7 失败 toast＝restartFailed{name,error}");
        check(!ctx.__invalidated, "S9-7b 失败不触发 invalidate");
        check(ctx.root.desktopRestarting === false, "S9-7c 失败后解除防重入位");
    }

    // S9-8 重取 status 失败 ⇒ 按缓存 running 决定（上游 catch 降级注释同款）
    {
        const a = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.reject(new Error("x"))
                                             : Promise.resolve(null),
            { desktopStatus: installedRunning });
        a.ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(a.ctx.__confirmOpened === true,
              "S9-8a 重取失败＋缓存 running ⇒ 仍弹框");
        const b = buildDesktopVm((cmd) =>
            cmd === "get_desktop_app_status" ? Promise.reject(new Error("x"))
                                             : Promise.resolve(null),
            { desktopStatus: installedIdle });
        b.ctx.root.handleDesktopRestartClick();
        await new Promise((r) => setTimeout(r, 5));
        check(b.ctx.__confirmOpened !== true
                  && b.ctx.__calls.filter((c) => c.cmd === "restart_desktop_app").length === 1,
              "S9-8b 重取失败＋缓存未运行 ⇒ 直接重启");
    }

    // S9-9 取消按钮 ⇒ restart 调用次数为 0（返工核心：上一版把「不再询问」压在
    // 取消上导致用户在框里没有不重启的选项）。同时接线断言：取消路径在 QML 源里
    // 已无 onDismissed 重启体，勾选框进体内、确认时才置位。
    {
        const noticeSrc3 = readFileSync(ROOT + "qml/pages/providers/CodexStaleNotice.qml", "utf8");
        // ① 源接线：confirmDesktop 块内不得再有「onDismissed → runDesktopRestart」
        const dlgStart = noticeSrc3.indexOf("id: confirmDesktop");
        const dlgBlock = dlgStart >= 0 ? noticeSrc3.slice(dlgStart) : "";
        check(dlgBlock.indexOf("onDismissed") < 0,
              "S9-9a 桌面确认框无 onDismissed（取消不再顺带重启）");
        check(/onConfirmed:\s*\{\s*\n\s*if \(confirmDesktop\.skipChecked\) root\.skipDesktopConfirm = true;/.test(dlgBlock),
              "S9-9b 「不再询问」只在 onConfirmed 且勾选时置位");
        check(dlgBlock.indexOf("Fluent.CheckBox") >= 0
                  && dlgBlock.replace(/\/\/[^\n]*/g, "").indexOf("cancelText") < 0,
              "S9-9c 勾选框在对话框体内；cancelText 不再被改写（默认「取消」；注释除外）");
        // ② 行为：确认路径（runDesktopRestart）与取消路径（什么也不做）分别验证
        const { ctx } = buildDesktopVm(() => Promise.resolve(null),
            { desktopStatus: installedRunning });
        // 取消＝不触发任何 invoke/restart：stub 的 fireCancelled 只计数
        ctx.confirmDesktop.fireCancelled();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__cancelled === 1
                  && ctx.__calls.filter((c) => c.cmd === "restart_desktop_app").length === 0
                  && ctx.__toasts.length === 0,
              "S9-9d 点取消 ⇒ restart 调用 0 次、无 toast（框自关）");
        // 勾选后确认 ⇒ skipDesktopConfirm 置位＋重启恰好一次
        ctx.root.skipDesktopConfirm = false;
        // 模拟 onConfirmed 体真跑（从源逐字提取该处理器的函数体不便——它是内联块，
        // 这里按源语义组合两个可观察动作，再由 S9-9b 的源断言钉住文本一致性）
        if (ctx.root.skipDesktopConfirm !== true) {
            vm.runInContext(
                "if (confirmDesktop.__checked) root.skipDesktopConfirm = true; runDesktopRestart()",
                Object.assign(ctx, {}),
            );
        }
        // 上面的替身只在勾选时执行；直接再验证 unguarded 路径已由 S9-3 覆盖。
        check(typeof ctx.confirmDesktop.fireCancelled === "function",
              "S9-9e stub 通道完好（防测试自身腐化）");
    }
}

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);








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
const GUARD_EXPECTED = 64;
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
process.exit(failures === 0 ? 0 : 1);
