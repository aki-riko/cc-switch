// V1.3 K2 批冒烟：apps 页 CLI 安装面板完整版——版本号／更新提示／--version 报错与
// Node 版本不够、升级确认（needs_confirmation 触发＋plan 原样回传）、卸载候选选择、
// 两条联网命令的加载态与失败降级。
// 跑法：node tests/smoke/cli-k2.mjs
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

function loadJs(file) {
    const src = readFileSync(ROOT + file, "utf8").replace(/^\.pragma library\s*$/m, "");
    const ctx = { console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return ctx;
}
function loadMock() {
    const src = readFileSync(ROOT + "qml/pages/apps/mock.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = { Api: { registerMock: (n, f) => { regs[n] = f; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ctx.ensureRegistered(ctx.Api);
    const hooks = ["setToolVersions", "setToolUpdates", "setUninstallCandidates",
                   "lifecyclePlans", "resetK2Fixtures", "resetInstallations",
                   "setListInstallError", "lastLifecycleAction",
                   // K2 返工新增
                   "setToolReports", "makeReport", "reportsSnapshot",
                   // K2 返工②新增（probe 现取）
                   "probeCalls", "setProbeError"];
    const expr = "({" + hooks.map((n) => n + ": typeof " + n + " === 'function' ? " + n
        + " : null").join(", ") + "})";
    return { regs, ctx, exposed: vm.runInContext(expr, ctx) };
}

const ci = loadJs("qml/pages/apps/cliInstall.js");
// needsConfirmationOf 也在这个文件里，同上装载
const m = loadMock();
const qml = readFileSync(ROOT + "qml/pages/apps/CliInstallSection.qml", "utf8");
const dict = JSON.parse(readFileSync(ROOT + "shared/locales/prismqml/zh_CN.json", "utf8"));

// ==================== 场景一：有新版本 ====================
{
    const updates = [{
        installation: { path: "C:\\npm\\claude.cmd", source: "npm", is_path_default: true },
        real_path: "C:\\npm\\claude.cmd",
        package_version: "1.0.0", latest_version: "2.0.0",
        update_blocked_by_node: null,
        plan: { tool: "claude", path: "C:\\npm\\claude.cmd", real_path: "C:\\npm\\claude.cmd" },
    }];
    const model = ci.buildUpdateModel(updates);
    check(model.updates.length === 1, "K2-1 有新版本 → 进可升级列表");
    // K2 返工：buildUpdateModel 不再自行推断是否确认——那个判断在 needsConfirmationOf
    // 里由 report.needs_confirmation 决定。此处只断言 plan 被如实带出。
    check(model.updates[0].plan !== null
              && typeof model.updates[0].plan === "object",
          "K2-2 带 plan 的处把该 plan 如实带出（是否弹确认另由报告决定，见场景四／五）");
    check(model.updates[0].packageVersion === "1.0.0"
              && model.updates[0].latestVersion === "2.0.0",
          "K2-3 版本对（旧→新）");
    check(JSON.stringify(ci.upgradeDetailLines(model))
              === JSON.stringify(["C:\\npm\\claude.cmd：1.0.0 → 2.0.0"]),
          "K2-4 确认弹窗正文列出路径与版本变化");
    // mock 侧同样能出这个结果
    m.exposed.resetK2Fixtures();
    m.ctx.setToolUpdates("claude", updates);
    const got = m.regs.get_tool_installation_updates({ tool: "claude", include_latest: true });
    check(got.length === 1 && got[0].latest_version === "2.0.0",
          "K2-5 mock 的 get_tool_installation_updates 回该形状");
    m.exposed.resetK2Fixtures();
}

// ==================== 场景二：已最新 ====================
{
    const updates = [{
        installation: { path: "/usr/local/bin/claude", source: "curl", is_path_default: true },
        real_path: "/usr/local/bin/claude",
        package_version: "2.0.0", latest_version: "2.0.0",
        update_blocked_by_node: null, plan: { tool: "claude" },
    }];
    const model = ci.buildUpdateModel(updates);
    check(model.updates.length === 0,
          "K2-6 版本号相等 ⇒ 不进列表（即使有 plan——没更新就没什么可升级）");
    check(model.updates.length === 0, "K2-7 已最新时候选为空（自然也就没有可升的东西）");
    check(ci.hasUpdate("2.0.0", "2.0.0") === false
              && ci.hasUpdate("", "2.0.0") === false
              && ci.hasUpdate(null, "2.0.0") === false
              && ci.hasUpdate("1.0", "") === false,
          "K2-8 hasUpdate 的四个边界：相等／本地未知／远端未知都不算有更新");
}

// ==================== 场景三：探测失败 ====================
{
    m.exposed.resetK2Fixtures();
    m.ctx.setToolVersions("claude", null);      // null ⇒ 命令抛错
    let threw = null;
    try { m.regs.get_tool_versions({ tools: ["claude"] }); } catch (e) { threw = e.message; }
    check(threw !== null, "K2-9 get_tool_versions 失败态抛错（页面据此显示一行提示）");
    m.ctx.setToolUpdates("claude", null);
    threw = null;
    try { m.regs.get_tool_installation_updates({ tool: "claude" }); }
    catch (e) { threw = e.message; }
    check(threw !== null, "K2-10 get_tool_installation_updates 失败态抛错");
    m.ctx.setUninstallCandidates("claude", null);
    threw = null;
    try { m.regs.prepare_tool_uninstall({ tool: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null, "K2-11 prepare_tool_uninstall 失败态抛错");
    m.exposed.resetK2Fixtures();
    // 三条命令都注册了
    for (const cmd of ["get_tool_versions", "get_tool_installation_updates",
                       "prepare_tool_uninstall"])
        check(typeof m.regs[cmd] === "function", "K2-12 mock 注册 " + cmd);
}

// ==================== 场景四／五：确认与否由 report.needs_confirmation 决定 =====
// **与有没有 plan 无关**——这是 2026-12-25 返工的核心。上游
// useToolManagement.ts:2102-2104 needsConfirmation 取自 eligibleReports 的
// needs_confirmation；plan 在 :2109-2120 只是收集起来待会儿带过去；
// :2122-2131 在 !needsConfirmation 分支里直接 executeRun 并把这些 plan 传下去。
{
    // buildUpdateModel 现在只输出 updates，不再自行推断是否确认
    const withPlan = ci.buildUpdateModel([{
        installation: { path: "/a", source: "npm", is_path_default: true },
        package_version: "1.0", latest_version: "2.0",
        plan: { tool: "claude", path: "/a" },
    }]);
    check(withPlan.updates.length === 1 && withPlan.updates[0].plan !== null,
          "K2-13a 有 plan 的处进可升级列表且带上该 plan");
    check(!("needsConfirmation" in withPlan),
          "K2-13b buildUpdateModel **不再自行推断** needsConfirmation（返工点：改由报告决定）");

    // needsConfirmationOf：完全由报告的 needs_confirmation 字段决定
    const repTrue = m.ctx.makeReport("claude", { needs_confirmation: true });
    const repFalse = m.ctx.makeReport("claude", { needs_confirmation: false });
    check(ci.needsConfirmationOf([repTrue], "claude").needsConfirmation === true,
          "K2-14 报告 needs_confirmation=true ⇒ 弹确认框");
    check(ci.needsConfirmationOf([repFalse], "claude").needsConfirmation === false,
          "K2-15 报告 needs_confirmation=false ⇒ **不弹框**（即使该处有 plan）");

    // unmanaged 过滤（上游 :2097-2101 的 eligibleReports）
    const repUnmanaged = m.ctx.makeReport("claude",
        { needs_confirmation: true, unmanaged: true });
    const um = ci.needsConfirmationOf([repUnmanaged], "claude");
    check(um.unmanaged === true && um.needsConfirmation === false,
          "K2-16 unmanaged 的报告：既标记 unmanaged（不给升级入口）又不弹确认"
          + "——即便它 needs_confirmation=true（上游 runnableTools 先把它滤掉）");

    // 找不到该工具的报告 ⇒ 保守不弹
    const none = ci.needsConfirmationOf([repTrue], "codex");
    check(none.report === null && none.needsConfirmation === false,
          "K2-17 报告集里没有这个工具 ⇒ 无报告、不弹确认");
    check(ci.needsConfirmationOf(null, "claude").needsConfirmation === false
              && ci.needsConfirmationOf([], "claude").unmanaged === false,
          "K2-18 reports 为 null／空数组都不炸");

    // 混合：报告说需要确认 ＋ 两处更新 ⇒ 弹框，plan 取第一处
    const mixed = ci.buildUpdateModel([
        { installation: { path: "/a", source: "npm" }, package_version: "1",
          latest_version: "2", plan: { tool: "claude", path: "/a" } },
        { installation: { path: "/b", source: "curl", is_path_default: true },
          package_version: "1", latest_version: "3", plan: { tool: "claude", path: "/b" } },
    ]);
    check(mixed.updates.length === 2, "K2-19 混合场景两处都在列表里");
    const first = mixed.updates.filter((u) => u.plan !== null)[0];
    check(first && first.path === "/a", "K2-20 首处带 plan 的是 /a（确认后回传它）");

    // ========== 返工新增场景：有 plan 但 needs_confirmation=false ==========
    m.exposed.resetK2Fixtures();
    m.ctx.setToolUpdates("claude", [{
        installation: { path: "/a/claude.cmd", source: "npm", is_path_default: true },
        real_path: "/a/claude.cmd", package_version: "1.0.0", latest_version: "2.0.0",
        update_blocked_by_node: null,
        plan: { tool: "claude", path: "/a/claude.cmd", command: "npm i -g x" },
    }]);
    m.ctx.setToolReports("claude", [m.ctx.makeReport("claude",
        { needs_confirmation: false })]);       // ← 关键：不要求确认
    const upd = m.regs.get_tool_installation_updates({ tool: "claude" });
    const rep = m.regs.get_tool_installation_reports({ tools: ["claude"] });
    const model = ci.buildUpdateModel(upd);
    const decision = ci.needsConfirmationOf(rep, "claude");
    check(model.updates.length === 1 && decision.needsConfirmation === false,
          "K2-21 **有 plan 且 needs_confirmation=false**：进可升级列表但不弹确认框"
          + "（上游 !needsConfirmation 直接 executeRun，:2122-2131）");
    // 此时应直接 runUpdate(plan)，带上那份 plan
    m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "update",
                                       update_plan: model.updates[0].plan });
    const rec = m.exposed.lifecyclePlans().slice(-1)[0];
    check(rec && rec.action === "update"
              && JSON.stringify(rec.update_plan)
                 === JSON.stringify(model.updates[0].plan),
          "K2-22 不弹框直接执行时 **plan 照样带上**（与是否确认解耦，上游同款）");

    // 反过来：needs_confirmation=true 且有 plan ⇒ 弹框，确认后同样带 plan
    m.ctx.setToolReports("claude", [m.ctx.makeReport("claude",
        { needs_confirmation: true })]);
    const d2 = ci.needsConfirmationOf(
        m.regs.get_tool_installation_reports({ tools: ["claude"] }), "claude");
    check(d2.needsConfirmation === true, "K2-23 报告要求确认 ⇒ 弹框");
    m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "update",
                                       update_plan: model.updates[0].plan });
    const rec2 = m.exposed.lifecyclePlans().slice(-1)[0];
    check(JSON.stringify(rec2.update_plan) === JSON.stringify(model.updates[0].plan),
          "K2-24 弹框路径下 plan 同样原样到达");
    m.exposed.resetK2Fixtures();

    // 探测失败态也覆盖第三条命令
    m.ctx.setToolReports("claude", null);
    let threw = null;
    try { m.regs.get_tool_installation_reports({ tools: ["claude"] }); }
    catch (e) { threw = e.message; }
    check(threw !== null, "K2-25 get_tool_installation_reports 失败态抛错");
    check(typeof m.regs.get_tool_installation_reports === "function",
          "K2-26 mock 注册 get_tool_installation_reports");
}

// ==================== 场景六：卸载多候选 ====================
{
    const cands = [
        { tool: "claude", path: "C:\\npm\\claude.cmd", source: "npm",
          is_path_default: true, plan: { tool: "claude", path: "C:\\npm\\claude.cmd" },
          unavailable_reason: null, reinstalled_by_updater: false },
        { tool: "claude", path: "C:\\local\\claude.exe", source: "curl",
          is_path_default: false, plan: { tool: "claude", path: "C:\\local\\claude.exe" },
          unavailable_reason: null, reinstalled_by_updater: true },
        { tool: "claude", path: "C:\\official\\claude", source: "official",
          is_path_default: false, plan: null, unavailable_reason: "桌面应用托管",
          reinstalled_by_updater: false },
    ];
    const built = ci.buildUninstallCandidates(cands);
    check(built.selectable.length === 2 && built.manualOnly.length === 1,
          "K2-18 三候选分流为「可选两处／需手动一处」");
    check(built.selectable.every((c) => c.plan !== null),
          "K2-19 可选的那些都带 plan（供原样回传）");
    check(built.manualOnly[0].unavailableReason === "桌面应用托管",
          "K2-20 需手动的带上后端给的原因");
    check(built.selectable[1].reinstalledByUpdater === true,
          "K2-21 reinstalled_by_updater 透传（Grok npm 模式那类的提示依据）");
    // **flatten 语义**：候选对象顶层直接就是 ToolInstallation 的字段，没有 install 包裹层
    check(built.selectable[0].path !== undefined && built.selectable[0].source !== undefined,
          "K2-22 flatten 生效：字段在候选顶层而非 install 子对象里");
    m.ctx.setUninstallCandidates("claude", cands);
    const fromMock = m.regs.prepare_tool_uninstall({ tool: "claude" });
    const fromBuilt = ci.buildUninstallCandidates(fromMock);
    check(fromBuilt.selectable.length === 2,
          "K2-23 mock→整理链路通（mock 回的候选经 buildUninstallCandidates 同样分流）");
    m.exposed.resetK2Fixtures();
}

// ==================== plan 原样回传（不自行拼串）====================
{
    m.exposed.resetK2Fixtures();
    const plan = { tool: "claude", path: "C:\\x", real_path: "C:\\y", nested: { a: 1 } };
    m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "uninstall",
                                       uninstall_plan: plan });
    let rec = m.exposed.lifecyclePlans().slice(-1)[0];
    check(rec && rec.action === "uninstall" && JSON.stringify(rec.uninstall_plan)
              === JSON.stringify(plan),
          "K2-24 uninstall_plan 原样到达命令层（含嵌套字段，未被改写）");
    const uplan = { tool: "claude", command: "npm i -g x", args: ["--flag"] };
    m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "update",
                                       update_plan: uplan });
    rec = m.exposed.lifecyclePlans().slice(-1)[0];
    check(JSON.stringify(rec.update_plan) === JSON.stringify(uplan),
          "K2-25 update_plan 同样原样到达");
    m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "update" });
    rec = m.exposed.lifecyclePlans().slice(-1)[0];
    check(rec.update_plan === null, "K2-26 不带 plan 时字段为 null（无需确认路径）");
    m.exposed.resetK2Fixtures();
}

// ==================== K2 返工②：点升级现取 probe ＋ 失败降级（真跑分支） ====================
{
    const vmMod = await import("node:vm");
    function buildUpgradeVm(invokeImpl) {
        const reqBody = (() => {
            const i = qml.indexOf("function requestUpgrade()");
            let j = qml.indexOf("{", i); let d = 0;
            for (; j < qml.length; j++) { if (qml[j] === "{") d++; else if (qml[j] === "}") { d--; if (!d) break; } }
            return qml.slice(i, j + 1);
        })();
        const copBody = (() => {
            const i = qml.indexOf("function _cachedCopiesCount()");
            let j = qml.indexOf("{", i); let d = 0;
            for (; j < qml.length; j++) { if (qml[j] === "{") d++; else if (qml[j] === "}") { d--; if (!d) break; } }
            return qml.slice(i, j + 1);
        })();
        const unmanagedBody = (() => {
            const i = qml.indexOf("function _unmanagedDetail(report)");
            let j = qml.indexOf("{", i); let d = 0;
            for (; j < qml.length; j++) { if (qml[j] === "{") d++; else if (qml[j] === "}") { d--; if (!d) break; } }
            return qml.slice(i, j + 1);
        })();
        const calls = [];
        const toasts = [];
        const ctx = {
            console,
            Api: { invoke(cmd, args) { calls.push({ cmd, args }); return invokeImpl(cmd, args); } },
            CliInstall: ci,
            Theme: { I18n: { tr: (k, f) => dict[k] !== undefined ? dict[k] : (f === undefined ? k : f),
                             fmt: (k, v) => String(dict[k] || k).replace(/\{\{(\w+)\}\}/g, (_, n) => String(v[n])) } },
            toast: { show: (t, m, s) => toasts.push({ t, m, s }) },
            __toasts: toasts, __calls: calls,
            // F/G 修复后：面板根属性 `required property string tool` 声明在根 id
            // `section` 上，函数体经 `section.tool` 读取。VM 抽出的函数体运行在此
            // stub 上下文里，故须镜像真实结构提供 section.tool（此前源码误读
            // col.tool ⇒ v1200 over-rename 缺陷 F/G；本 stub 随之对齐真值所在帧）。
            section: { tool: "claude" },
            col: {
                tool: "claude", probing: false, upgrading: false, progress: null,
                _probeSeq: 0, _upgradeProbe: null, updates: [],
                _firstUpgradePlan() {
                    const list = this.updates || [];
                    for (let i = 0; i < list.length; ++i)
                        if (list[i] && list[i].plan !== null) return list[i].plan;
                    return null;
                },
            },
        };
        ctx.col.runUpdate = (plan) => { ctx.__ranUpdateWith = plan === undefined ? null : plan; };
        ctx.col.upgradeDialogOpen = () => { ctx.__dialogOpened = true; };
        vmMod.createContext(ctx);
        vmMod.runInContext(reqBody + "\n" + copBody + "\n" + unmanagedBody, ctx);
        // requestUpgrade 里的裸 runUpdate(plan)/upgradeDialog.open() 在真实文件里
        // 解析到同组件的兄弟函数/控件；vm 里把这两个符号显式接到 stub 上。
        const patched = reqBody
            .replace(/upgradeDialog\.open\(\)/g, "__dialogOpen()")
            .replace(/\brunUpdate\(/g, "col.runUpdate(");
        vmMod.runInContext(`
            function __dialogOpen() { globalThis.__dialogOpened = true; }
        `, ctx);
        vmMod.runInContext(patched, ctx);
        return ctx;
    }

    // 场景 A：probe 成功且 needs_confirmation=true ⇒ 弹框；参数正确
    {
        const rep = { tool: "claude", installs: [], is_conflict: false,
                      needs_confirmation: true, command: "", anchored: false,
                      unmanaged: false, update_plan: { tool: "claude", path: "/a" } };
        const ctx = buildUpgradeVm(() => Promise.resolve([rep]));
        ctx.col.updates = [{ installation: { path: "/a", source: "npm" },
                                 package_version: "1", latest_version: "2",
                                 plan: { tool: "claude", path: "/a" } }];
        ctx.requestUpgrade();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__calls.length === 1 && ctx.__calls[0].cmd === "probe_tool_installations",
              "K2R-1 点升级现取 probe_tool_installations");
        check(JSON.stringify(ctx.__calls[0].args) === JSON.stringify({ tools: ["claude"], includeLatest: true }),
              "K2R-2 probe 参数＝{tools:[tool],includeLatest:true}（false/undefined 键不传）");
        check(ctx.__dialogOpened === true, "K2R-3 needs_confirmation=true ⇒ 弹确认框");
        check(ctx.__ranUpdateWith === undefined, "K2R-4 弹框路径下不直接执行");
    }

    // 场景 B：needs_confirmation=false ⇒ 不弹框、带 plan 直跑
    {
        const rep = { tool: "claude", installs: [], needs_confirmation: false,
                      unmanaged: false, update_plan: { tool: "claude", path: "/a" } };
        const ctx = buildUpgradeVm(() => Promise.resolve([rep]));
        ctx.col.updates = [{ installation: { path: "/a", source: "npm" },
                                 plan: { tool: "claude", path: "/a" } }];
        ctx.requestUpgrade();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__dialogOpened !== true, "K2R-5 needs_confirmation=false ⇒ 不弹框");
        check(ctx.__ranUpdateWith && ctx.__ranUpdateWith.path === "/a",
              "K2R-6 直跑路径带上探测所得 plan（与是否确认解耦不变）");
    }

    // 场景 C：unmanaged ⇒ toast＋不执行不弹框（上游 runnableTools 过滤等价）
    {
        const rep = { tool: "claude", unmanaged: true, needs_confirmation: true,
                      installs: [{ path: "/winget/claude", source: "winget", is_path_default: true }] };
        const ctx = buildUpgradeVm(() => Promise.resolve([rep]));
        ctx.requestUpgrade();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__toasts.length === 1 && ctx.__toasts[0].s === "warning",
              "K2R-7 unmanaged ⇒ warning toast");
        check(ctx.__dialogOpened !== true && ctx.__ranUpdateWith === undefined,
              "K2R-8 unmanaged 不弹框也不执行");
        check(String(ctx.__toasts[0].t).indexOf("toolUpgradeUnmanagedTitle") >= 0
              || String(ctx.__toasts[0].m).length > 0,
              "K2R-9 toast 文案非空");
    }

    // 场景 D：probe 失败＋单处安装 ⇒ 降级直跑（无 plan），且**不弹 toast**
    // （上游 :2015-2017 那一支只有 executeRun，没有 toast）
    {
        const ctx = buildUpgradeVm(() => Promise.reject(new Error("boom")));
        ctx.col.updates = [{ installation: { path: "/a", source: "npm" }, plan: null }];
        ctx.requestUpgrade();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__toasts.length === 0,
              "K2R-10b 单处分支 probe 失败也**不弹 toast**（上游该支无提示）");
        check(ctx.__ranUpdateWith === null && ctx.__dialogOpened !== true,
              "K2R-11 单处安装 ⇒ 降级为不带 plan 直接执行（上游 :2015-2017 那一支）");
    }

    // 场景 E：probe 失败＋多处安装 ⇒ 只警告止步（上游 hasMultipleCopies 分支）
    {
        const ctx = buildUpgradeVm(() => Promise.reject(new Error("boom2")));
        ctx.col.updates = [
            { installation: { path: "/a", source: "npm" }, plan: null },
            { installation: { path: "/b", source: "curl" }, plan: null },
        ];
        ctx.requestUpgrade();
        await new Promise((r) => setTimeout(r, 5));
        check(ctx.__toasts.length === 1, "K2R-12 多处安装失败也只一条警告");
        check(ctx.__ranUpdateWith === undefined,
              "K2R-13 多处安装不敢猜 ⇒ 不自动执行（上游 :2004-2013 那一支）");
    }

    // mock 侧：probe 记录参数、错误注入
    m.exposed.resetK2Fixtures();
    m.ctx.setToolReports("claude", [m.ctx.makeReport("claude", { needs_confirmation: true })]);
    const r1 = m.regs.probe_tool_installations({ tools: ["claude"], includeLatest: true });
    check(m.exposed.probeCalls().length === 1
              && JSON.stringify(m.exposed.probeCalls()[0])
                 === JSON.stringify({ tools: ["claude"], includeLatest: true }),
          "K2R-14 mock 记录 probe 调用参数原样");
    check(Array.isArray(r1) && r1.length === 1 && r1[0].needs_confirmation === true,
          "K2R-15 mock probe 返回报告形状（与 reports 同 fixture）");
    m.ctx.setProbeError("probe down");
    let threw = false;
    try { m.regs.probe_tool_installations({ tools: ["claude"] }); } catch (e) { threw = e.message === "probe down"; }
    check(threw, "K2R-16 setProbeError 注入使 probe 抛错");
    m.exposed.resetK2Fixtures();
    check(m.exposed.probeCalls().length === 0, "K2R-17 resetK2Fixtures 清 probe 记录");
}
{
    for (const cmd of ["get_tool_versions", "get_tool_installation_updates",
                       "prepare_tool_uninstall", "probe_tool_installations"])
        check(qml.indexOf('Api.invoke("' + cmd + '"') >= 0,
              "K2-27 QML 调用 " + cmd);
    // K2 返工②终态（2026-12-26 指挥官验收定案）：get_tool_installation_reports
    // 不进本面板——上游三处消费在本端均有等价数据源（installs→overview、
    // unmanaged→probe、desktopCli 分支本端无路径），接回即只存不读的死数据。
    // 判据＝代码面零 invoke＋无死状态残留（reports/_reports* 属性只剩注释引述）。
    const codeFace = qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    check(codeFace.indexOf('Api.invoke("get_tool_installation_reports"') < 0,
          "K2-27b 代码面无 get_tool_installation_reports invoke（仅注释引述）");
    check(!/property var reports:/.test(codeFace)
              && !/_reportsComplete|_reportsInflight|_reportsSeq/.test(codeFace),
          "K2-27c 无死状态残留（reports/_reports* 属性组不存在于代码面）");
    // ---- K2 返工②的接线断言 ----
    check(/readonly property var confirmDecision:/.test(qml)
              && /CliInstall\.needsConfirmationOf\(col\._upgradeProbe, section\.tool\)/.test(qml),
          "K2-39 触发条件取自 needsConfirmationOf(_upgradeProbe, tool)——现取的探测结果");
    check(/Api\.invoke\("probe_tool_installations",\s*\n?\s*\{ tools: \[section\.tool\], includeLatest: true \}\)/.test(qml),
          "K2-39b 点升级时现取 probe，键名照 settings.ts:416-421（false/undefined 键不传）");
    check(/decision\.needsConfirmation[\s\S]{0,400}upgradeDialog\.open\(\)[\s\S]{0,120}runUpdate\(col\._firstUpgradePlan\(\)\)/.test(qml),
          "K2-40 requestUpgrade 分流：需确认才开框，否则直接执行并带上 plan");
    check(/onConfirmed: col\.runUpdate\(col\._firstUpgradePlan\(\)\)/.test(qml),
          "K2-41 弹框路径确认后带的也是同一份探测所得 plan");
    check(/!col\.confirmDecision\.unmanaged/.test(qml),
          "K2-42 unmanaged 的工具不给升级入口（上游 runnableTools 过滤的等价物）");
    check(/property bool probing/.test(qml) && /property int _probeSeq: 0/.test(qml)
              && /if \(seq !== col\._probeSeq\) return;/.test(qml),
          "K2-43 probe 有在途标记与乱序 seq");
    // 终态回到两条（版本＋更新）；mount 亦只有 checkUpdates 一次入口。
    check(/loadVersions\(\);\s*\n\s*loadUpdates\(\);\s*\n\s*\}/.test(qml)
              && !/loadReports\(/.test(qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")),
          "K2-44 「检查更新」回到两条；loadReports 调用不存在于代码面");
    check(/Api\.invoke\("get_tool_versions", \{ tools: \[section\.tool\] \}\)/.test(qml),
          "K2-28 get_tool_versions 入参 {tools:[单元素]}");
    check(/Api\.invoke\("get_tool_installation_updates",\s*\n?\s*\{ tool: section\.tool, include_latest: true \}/.test(qml),
          "K2-29 get_tool_installation_updates 入参 {tool, include_latest:true}");
    check(/Api\.invoke\("prepare_tool_uninstall", \{ tool: section\.tool \}\)/.test(qml),
          "K2-30 prepare_tool_uninstall 入参 {tool}");
    // plan 原样回传：两个 invoke 都把 plan 变量直接塞进 args
    check(/if \(plan\) args\.uninstall_plan = plan;/.test(qml)
              && /if \(plan\) args\.update_plan = plan;/.test(qml),
          "K2-31 plan 直接赋值进 args（不重新构造、不拼字符串）");
    check(/args\.update_plan = plan/.test(qml) && /args\.uninstall_plan = plan/.test(qml),
          "K2-32 两处动作各自只带自己那个 plan 键");
    // 加载态与失败降级：两条命令各有独立 loading/error/seq
    check(/property bool versionsLoading/.test(qml) && /property string versionsError/.test(qml)
              && /property bool updatesLoading/.test(qml) && /property string updatesError/.test(qml),
          "K2-33 两条联网命令各有独立加载态与错误位");
    check((qml.match(/_versionsSeq/g) || []).length >= 2
              && (qml.match(/_updatesSeq/g) || []).length >= 2,
          "K2-34 各有独立的乱序丢弃 seq");
    check(/visible: col\.versionsError !== ""/.test(qml)
              && /visible: col\.updatesError !== ""/.test(qml),
          "K2-35 两条失败各自显示一行提示（不打挂面板）");
    // 三种提示的键都在仓
    for (const k of ["appsPage.columnVersion", "appsPage.newVersion",
                     "settings.toolActionInstalledNotRunnable", "appsPage.updateNeedsNode",
                     "settings.checkUpdateFailed", "settings.toolUpdate",
                     "settings.toolUpgradeConfirmTitle", "settings.toolUpgradeConfirmHint",
                     "settings.toolUpgradeConfirmBtn",
                     "settings.toolUninstallChooseInstall",
                     "settings.toolUninstallManualRequired",
                     "settings.toolUninstallReinstalledByUpdater",
                     "settings.toolUninstallPreparing"])
        check(typeof dict[k] === "string", "K2-36 文案键在仓：" + k);
    // Node 挡住时不给升级入口
    check(/readonly property var blocked: col\._nodeGap\(\)\s*\n\s*visible: blocked === null/.test(qml),
          "K2-37 被 Node 挡住时升级按钮不出现");
    // ComboBox 规矩：本批未新增 ComboBox，但既有的那个不许加延迟调用
    const codeOnly = qml.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    check(!/Qt\.callLater/.test(codeOnly) && !/\bTimer\s*\{/.test(codeOnly),
          "K2-38 未引入 Qt.callLater / Timer（沿用既有约束）");
}

console.log(failures === 0 ? "\n全部通过" : "\n失败 " + failures + " 项");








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
const GUARD_EXPECTED = 91;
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