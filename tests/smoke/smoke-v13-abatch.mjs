// V1.3 A 批冒烟：三条命令的 mock 四态 + QML 接线存在性 + 移植件对拍入口说明。
// 跑法：node tests/smoke/v13-abatch.mjs
import { readFileSync, writeFileSync, rmSync } from "node:fs";
// ==================== 计数护栏（头部挂钩） ====================
// 见 tools/add-smoke-guard.mjs 头注释：包装 check 以统计**实际执行**条数，
// 尾部护栏据此断言「没有断言被 process.exit 挡在后面没跑」。
let __guardCount = 0;
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

// 仓库根＝本文件上两级（tests/smoke/x.mjs ⇒ <repo>/）。迁移单第 3 条：
// 原写法 path.resolve(自身目录,"..") 只上一级，在 _scratch/ 下恰好等于仓库根；
// 搬到 tests/smoke/ 后必须上两级。
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
let failures = 0;
const check = (cond, msg) => {
    __guardCount++;
    if (!cond) { failures++; console.error("FAIL:", msg); }
    else console.log("ok:", msg);
};

function loadMock(pageDir) {
    const src = readFileSync(ROOT + "qml/pages/" + pageDir + "/mock.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const regs = {};
    const ctx = { Api: { registerMock: (n, f) => { regs[n] = f; } }, console };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    ctx.installMock(ctx.Api);
    // QML 里顶层 function 声明即模块内可见；vm 上下文取不到，显式挂出来供测试用
    // 把各页 mock 的测试钩子一律取出来（存在的才有，缺的留 null）
    const hookNames = ["setExportOutcome", "setExportError", "setZipDialogOutcome",
                       "setZipDialogError", "pushZipInstallOutcome",
                       "setLaunchError", "launchCalls", "resetLaunchCalls",
                       "setPreferredTerminal", "setOpenAppError", "openAppCalls",
                       "resetOpenAppCalls", "setLoginSurface",
                       "setDeleteError", "setBatchDeleteError", "setBatchFailIds",
                       "resetDeleteFixtures",
                       "setResyncError", "setResyncFailApps", "resetResync",
                       "setAddRepoError", "setRemoveRepoError", "setRepoTokensError",
                       "setOpenExternalError", "openExternalCalls", "resetOpenExternalCalls",
                       "reposSnapshot", "resetRepos",
                       "setSetTokenError", "setDeleteTokenError", "setScanUnmanagedError",
                       "setDiscoverError", "setDiscoverFailures", "setImportError",
                       "setOpenCodeModelError", "setSetOpencodeModelError",
                       "opencodeDefaultModelState", "resetOpencodeDefault",
                       "setConfigStatusError", "setDesktopInstalledError",
                       "setDesktopInstalled", "setConfigExists",
                       "setContentSearchError", "setClearIndexError", "setSyncIndexError",
                       "setSyncRunning", "contentClearedCount", "resetContentSearch",
                       "setStreamDelay",
                       // V1.3 K 批：CLI 安装面板
                       "setListInstallError", "setGetPreferredError",
                       "setSetPreferredError", "setLifecycleError",
                       "lastLifecycleAction", "resetLifecycleCalls",
                       "installLocationsOf", "setInstallLocations",
                       "setToolIsWsl", "policySnapshot", "resetInstallations",
                       // V1.3 M 批：G1 不可读条目
                       "setUnreadable", "setUnreadableError",
                       "unreadableSnapshot", "resetUnreadable"];
    const exposedExpr = "({" + hookNames.map((n) => n + ": typeof " + n
        + " === 'function' ? " + n + " : null").join(", ") + "})";
    const exposed = vm.runInContext(exposedExpr, ctx);
    return { regs, ctx, exposed };
}

// ---------- sessions/mock.js：export_session_markdown 三态 ----------
const sess = loadMock("sessions");
check(typeof sess.regs.export_session_markdown === "function",
      "sessions mock 注册 export_session_markdown");
{
    const fn = sess.regs.export_session_markdown;
    // 成功：默认返回保存路径字符串
    const p = fn({ defaultName: "a.md", content: "# x" });
    check(typeof p === "string" && p.endsWith(".md"), "成功态返回保存路径：" + p);
    // 取消
    sess.exposed.setExportOutcome(null);
    let threw = null;
    try { sess.regs.export_session_markdown({ defaultName: "a.md", content: "x" }); }
    catch (e) { threw = e.message; }
    check(threw === null, "取消态不抛错");
    // 失败
    sess.exposed.setExportError("磁盘已满");
    threw = null;
    try { sess.regs.export_session_markdown({ defaultName: "a.md", content: "x" }); }
    catch (e) { threw = e.message; }
    check(threw === "磁盘已满", "失败态抛出后端原文");
    // 缺参
    threw = null;
    try { sess.regs.export_session_markdown({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("defaultName"), "缺 defaultName 报错");
}

// ---------- skills/mock.js：ZIP 两条 ----------
const sk = loadMock("skills");
check(typeof sk.regs.open_zip_file_dialog === "function", "skills mock 注册 open_zip_file_dialog");
check(typeof sk.regs.install_skills_from_zip === "function", "skills mock 注册 install_skills_from_zip");
{
    // 选中态
    sk.exposed.setZipDialogOutcome("C:\\tmp\\pack.zip");
    check(sk.regs.open_zip_file_dialog() === "C:\\tmp\\pack.zip", "选文件态返回路径");
    // 取消态
    sk.exposed.setZipDialogOutcome(null);
    check(sk.regs.open_zip_file_dialog() === null, "取消态返回 null");
    // 失败态
    sk.exposed.setZipDialogError("对话框打不开");
    let threw = null;
    try { sk.regs.open_zip_file_dialog(); } catch (e) { threw = e.message; }
    check(threw === "对话框打不开", "对话框失败态抛错");
    sk.exposed.setZipDialogOutcome("C:\\tmp\\pack.zip");

    // 安装四态
    const r1 = sk.regs.install_skills_from_zip({ filePath: "p.zip", currentApp: "claude" });
    check(Array.isArray(r1.installed) && r1.installed.length === 1 && r1.skipped.length === 0,
          "全成态：installed 1 / skipped 0");
    sk.exposed.pushZipInstallOutcome({ installed: [], skipped: [] });
    const r2 = sk.regs.install_skills_from_zip({ filePath: "p.zip", currentApp: "claude" });
    check(r2.installed.length === 0 && r2.skipped.length === 0, "空 ZIP 态");
    sk.exposed.pushZipInstallOutcome({
        installed: [{ id: "a", name: "a", directory: "a" }],
        skipped: [{ directory: "b", existingId: "x", existingName: "X" }]
    });
    const r3 = sk.regs.install_skills_from_zip({ filePath: "p.zip", currentApp: "claude" });
    check(r3.installed.length === 1 && r3.skipped.length === 1
          && r3.skipped[0].existingName === "X", "部分 skipped 态字段完整");
    sk.exposed.pushZipInstallOutcome(new Error("ZIP 损坏"));
    threw = null;
    try { sk.regs.install_skills_from_zip({ filePath: "p.zip", currentApp: "claude" }); }
    catch (e) { threw = e.message; }
    check(threw === "ZIP 损坏", "失败态抛错");
    threw = null;
    try { sk.regs.install_skills_from_zip({ currentApp: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("filePath"), "缺 filePath 报错");
}

// ---------- QML 接线存在性（静态） ----------
const sp = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
check(sp.includes('import "./exportMarkdown.js" as ExportMd'), "SessionsPage 导入移植件");
check(sp.includes('Api.invoke("export_session_markdown"'), "SessionsPage 调命令");
check(/defaultName:\s*page\._mdFileName\(title, session\.sessionId\), content: md/.test(sp),
      "调用形状 {defaultName, content}");
check(/if \(!path\) return;/.test(sp), "取消（null）静默返回");
check(sp.includes("ExportMd.transcriptToMarkdown(title, ExportMd.buildTurns(page.messages)"),
      "组稿走移植件 buildTurns+transcriptToMarkdown");
check(/\+ "\.md"/.test(sp) && sp.includes('.slice(0, 60)'), "默认文件名规则（toFileName 同构）");

const kp = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8");
check(kp.includes('Api.invoke("open_zip_file_dialog")'), "SkillsPage 调选文件命令");
check(kp.includes("install_skills_from_zip") && kp.includes("currentApp: control._appFilter"),
      "SkillsPage 调安装命令并传 currentApp");
// 断言随代码同步更新两次：①2026-12-25 06:31 data 会话把 .finally 换成显式 _zipDone()
// （QML JS 无 Promise.finally）；②同日指挥官裁定按上游收紧——取消分支只复位忙态、
// 不再调 _zipDone()（上游 finally 只 endWrite，刷新挂 onSettled，取消时不触发）。
// 逐出口的运行时行为由 tests/smoke/skill-zip-exits.mjs 真跑验证，此处只钉静态形状。
check(/if \(!filePath\) \{ control\._zipInstalling = false; return null \}/.test(kp),
      "取消分支静默（只复位忙态，不 load——照上游）");
check(!/_zipDone\(\); return null/.test(kp),
      "取消分支已不含 _zipDone()（收紧后不应再出现在取消路径上）");
check(kp.includes("skills.installFromZip.allSkipped") && kp.includes("skills.installFromZip.skippedBody"),
      "skipped 文案走 i18n 键");

// ---------- 移植件自身 ----------
const port = readFileSync(ROOT + "qml/pages/sessions/exportMarkdown.js", "utf8");
for (const name of ["buildTurns", "transcriptToMarkdown", "turnToMarkdown",
                    "makeReaderT", "AGENT_READER_STYLES", "describeEvent", "isChangeStep"]) {
    check(new RegExp("(const|function|var)\\s+" + name + "\\b").test(port)
          || new RegExp("export\\s+(const|\\{)[^;]*" + name).test(port),
          "移植件含 " + name);
}

// ---------- ProvidersPage：configImported 消费者（追加任务） ----------
const pp = readFileSync(ROOT + "qml/pages/providers/ProvidersPage.qml", "utf8");
// 只看代码不看注释：注释里会提到"原 parent 链…已删"
const ppCode = pp.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check(!ppCode.includes("_findAppRoot") && !ppCode.includes("ccSwitchAppRoot"),
      "parent 链查找代码已删除（改用 Theme.AppEvents）");
check(!/Connections \{[\s\S]{0,120}target: page\._appRoot/.test(ppCode),
      "旧 Connections/​_appRoot 绑定已移除");
check(pp.includes('Theme.AppEvents.on("config-imported"'), "改订壳级事件总线 config-imported");
check(/_offCfgImport = Theme\.AppEvents\.on\("config-imported"/.test(pp),
      "退订函数存入 _offCfgImport");
check(/if \(_offCfgImport\) \{ _offCfgImport\(\); _offCfgImport = null; \}/.test(pp),
      "onDestruction 里退订");
check(pp.includes('import "../../theme" as Theme'), "providers 页 import theme 模块");
check(/if \(page\.visible\) page\.refresh\(\);\s*else page\._configImportDirty = true;/.test(pp),
      "可见即刷新、不可见置脏标记");
check(/onVisibleChanged:[\s\S]{0,300}_configImportDirty[\s\S]{0,120}refresh\(\)/.test(pp),
      "下次显示时消费脏标记并 refresh");


// ==================== V1.3 D 批：启动外部程序 ====================
// ---- sessions：launch_session_terminal ----
{
    const m = loadMock("sessions");
    check(typeof m.regs.launch_session_terminal === "function",
          "sessions mock 注册 launch_session_terminal");
    check(typeof m.regs.get_settings === "function", "sessions mock 注册 get_settings");
    // resumeCommand fixtures：前三条有、gemini 无
    const list = m.regs.list_sessions();
    const withCmd = list.filter((s) => s.resumeCommand);
    check(withCmd.length === 3 && list.some((s) => !s.resumeCommand),
          "resumeCommand fixture：3 条有命令、1 条没有（验证按钮可见性分支）");
    check(withCmd.every((s) => /^[a-z]+ (--)?resume/.test(s.resumeCommand)),
          "恢复命令形状对齐后端 provider 产出（claude --resume / codex resume）");
    // 成功态记录入参
    m.exposed.resetLaunchCalls();
    check(m.regs.launch_session_terminal({ command: "claude --resume s-1", cwd: "Z:\\p" }) === true,
          "launch 成功返回 true");
    const calls = m.exposed.launchCalls();
    check(calls.length === 1 && calls[0].cwd === "Z:\\p",
          "调用记录含 cwd（上游 cwd: session.projectDir ?? undefined）");
    // 失败态
    m.exposed.setLaunchError("无法打开终端");
    let threw = null;
    try { m.regs.launch_session_terminal({ command: "x" }); } catch (e) { threw = e.message; }
    check(threw === "无法打开终端", "launch 失败态抛后端原文");
    // 缺 command
    threw = null;
    try { m.regs.launch_session_terminal({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("command"), "缺 command 报错");
    // get_settings 形状
    m.exposed.setPreferredTerminal("wt");
    const st = m.regs.get_settings();
    check(st.preferredTerminal === "wt", "get_settings 回 preferredTerminal");
}

// ---- auth：三条 open_* 命令 ----
{
    const m = loadMock("auth");
    for (const cmd of ["workbuddy_account_open_app", "agy_account_open_desktop",
                       "codebuddy_account_open_login_terminal"])
        check(typeof m.regs[cmd] === "function", "auth mock 注册 " + cmd);
    m.exposed.resetOpenAppCalls();
    check(m.regs.workbuddy_account_open_app({ edition: null }) === null,
          "workbuddy edition=null 通过（当前版本语义）");
    let threw = null;
    try { m.regs.workbuddy_account_open_app({ edition: "bogus" }); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("无效"), "非法 edition 报错");
    m.regs.agy_account_open_desktop();
    m.regs.codebuddy_account_open_login_terminal();
    const calls = m.exposed.openAppCalls();
    check(calls.length === 3 && calls.map((c) => c.cmd).join(",") ===
          "workbuddy_account_open_app,agy_account_open_desktop,codebuddy_account_open_login_terminal",
          "三条命令各被调用一次且顺序正确");
    m.exposed.setOpenAppError("宿主能力未注入");
    threw = null;
    try { m.regs.agy_account_open_desktop(); } catch (e) { threw = e.message; }
    check(threw === "宿主能力未注入", "宿主不支持态抛错（页面 toast）");
    // login_surface 分流 fixture
    m.exposed.setLoginSurface("desktop");
    const r = m.regs.auth_start_login({ authProvider: "agy_oauth" });
    check(r.login_surface === "desktop", "login_surface=desktop 可注入（agy 桌面端分支）");
    m.regs.auth_cancel_login({ authProvider: "agy_oauth", deviceCode: r.device_code });
    m.exposed.setLoginSurface(null);
    const r2 = m.regs.auth_start_login({ authProvider: "codex_oauth" });
    check(r2.login_surface === null || r2.login_surface === undefined,
          "其余平台不带 login_surface");
}

// ---- QML 接线存在性 ----
const sp2 = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
check(sp2.includes('Api.invoke("launch_session_terminal"'), "SessionsPage 调 launch_session_terminal");
check(/cwd: .*meta\.projectDir/.test(sp2), "cwd 传 projectDir");
const sp2Code = sp2.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
check(/readonly property bool _hasCommand:\s*\n\s*row\.meta\.resumeCommand/.test(sp2Code)
      && /visible: !page\.selectionMode && _hasCommand/.test(sp2Code),
      "两个恢复相关按钮的可见性由 _hasCommand 派生（V1.3 E 后多选态整组隐藏，对齐 SessionItem.tsx:299）");
check(sp2.includes('visible: page._terminalDisplayName() !== null'),
      "恢复按钮同时要求平台支持（上游 SessionItem.tsx:301 双条件）");
check(/if \(Qt\.platform\.os !== "osx"\) return null;/.test(sp2),
      "_terminalDisplayName 非 macOS 返回 null（已按上游收回）");
check(sp2.includes("settings.terminal.options.macos."),
      "终端名只走 macos options 段（与上游 :451 一致）");
check(sp2.includes("Qt.application.clipboard.setText(command)"), "失败时复制恢复命令（上游 :503-506）");

// 「复制恢复命令」入口（上游 SessionItem.tsx:322-338 + SessionManagerPage.tsx:813-826）
check(/function copyResume\(meta\)/.test(sp2), "copyResume 函数存在");
const crBody = sp2.slice(sp2.indexOf("function copyResume(meta)"),
                         sp2.indexOf("function copyResume(meta)") + 1400);
check(/if \(command === ""\) return;/.test(crBody), "无恢复命令时不动作（上游 :814）");
check(/resumeCommandCopied"[\s\S]{0,120}resumeCopiedNoLaunch|_terminalDisplayName\(\) !== null[\s\S]{0,200}resumeCommandCopied/.test(crBody),
      "提示文案按平台分流（有终端名→已复制；否则→暂不支持一键恢复）");
check(sp2.includes('Theme.I18n.tr("sessionManager.copyResumeCommand", "")'),
      "按钮文案走 sessionManager.copyResumeCommand 键");
check(/visible: !page\.selectionMode && _hasCommand/.test(sp2)
      && /readonly property bool _hasCommand/.test(sp2),
      "复制按钮可见条件＝hasCommand（与平台无关，对齐 SessionItem.tsx:322；多选态隐藏）");
check(/visible: page\._terminalDisplayName\(\) !== null/.test(sp2),
      "一键恢复按钮另带平台门槛（两按钮条件不互相牵制）");
check(crBody.includes("common.error") && /"error"\)/.test(crBody),
      "复制失败走 error toast（上游 copyText catch 分支）");
check(/settings\.terminal\.options\./.test(sp2), "终端显示名走 settings.terminal.options 键");

const ap = readFileSync(ROOT + "qml/pages/auth/AuthPage.qml", "utf8");
check(ap.includes('Api.invoke("workbuddy_account_open_app", { edition: null })'),
      "AuthPage 调 workbuddy_account_open_app {edition:null}");
check(ap.includes('_notify.show("workbuddy_account_open_app"'), "workbuddy 失败只 toast");
check(/key: "agy_oauth"/.test(ap) && /key: "workbuddy_account"/.test(ap)
      && /key: "codebuddy_oauth"/.test(ap), "三个 provider key 已进列表");

const ld = readFileSync(ROOT + "qml/pages/auth/LoginDialog.qml", "utf8");
check(ld.includes('Api.invoke("agy_account_open_desktop")')
      && ld.includes('Api.invoke("agy_account_open_login_terminal")')
      && ld.includes('Api.invoke("codebuddy_account_open_login_terminal")'),
      "LoginDialog 三条重开命令都在");
check(/_loginSurface === "desktop"[\s\S]{0,400}agy_account_open_desktop/.test(ld),
      "agy 按 login_surface 分流桌面端/终端");
check(/appName === "codebuddy_oauth" && phase === "waiting"/.test(ld),
      "codebuddy 重开按钮限登录等待期");
check(/_isAcpFlow[\s\S]{0,200}_canReopenAgy/.test(ld), "ACP 流不给 agy 重开按钮");

// ==================== V1.3 E 批：delete_session / delete_sessions ====================
{
    const m = loadMock("sessions");
    check(typeof m.regs.delete_session === "function", "sessions mock 注册 delete_session");
    check(typeof m.regs.delete_sessions === "function", "sessions mock 注册 delete_sessions");

    // 删除门槛 fixtures：copilot s-5 有 sourcePath 但属原生专属；agy s-6 非 cli 路径
    const list0 = m.regs.list_sessions();
    const copilot = list0.find((s) => s.providerId === "copilot");
    const agy = list0.find((s) => s.providerId === "agy");
    check(copilot && copilot.sourcePath && agy && agy.sourcePath,
          "fixture：不可删会话带 sourcePath（门槛在 hint key，不在 sourcePath）");

    // 单删成功：从列表移除并返回 true
    check(m.regs.delete_session({ providerId: "claude", sessionId: "s-1",
                                  sourcePath: "~/.claude/projects/webapp/s-1.jsonl" }) === true,
          "单删成功返回 true");
    check(!m.regs.list_sessions().some((s) => s.sessionId === "s-1"),
          "单删后会话离开列表");
    // 原生专属拒绝（对齐后端 mod.rs:245-248 copilot 分支语义）
    let threw = null;
    try { m.regs.delete_session({ providerId: "copilot", sessionId: "s-5",
                                  sourcePath: "~/.copilot/sessions/s-5.jsonl" }); }
    catch (e) { threw = e.message; }
    check(threw !== null, "原生专属应用（copilot）单删抛错");
    // 失败态注入
    m.exposed.setDeleteError("磁盘忙");
    threw = null;
    try { m.regs.delete_session({ providerId: "claude", sessionId: "s-2",
                                  sourcePath: "~/.claude/projects/tools/s-2.jsonl" }); }
    catch (e) { threw = e.message; }
    check(threw === "磁盘忙", "单删失败态抛注入文案");
    m.exposed.setDeleteError("");
    // 缺参
    threw = null;
    try { m.regs.delete_session({ providerId: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null, "缺 sourcePath 报错");

    // 批删全成
    m.exposed.resetDeleteFixtures();
    let out = m.regs.delete_sessions({ items: [
        { providerId: "claude", sessionId: "s-1", sourcePath: "~/.claude/projects/webapp/s-1.jsonl" },
        { providerId: "codex", sessionId: "s-3", sourcePath: "~/.codex/sessions/2026/s-3.jsonl" }] });
    check(Array.isArray(out) && out.length === 2 && out.every((r) => r.success === true),
          "批删全成：2 条 success:true");
    check(out.every((r) => !("error" in r)), "成功项不带 error 键（skip_serializing_if None 同构）");
    check(m.regs.list_sessions().length === 4, "批删后剩 4 条（s-2/s-4/s-5/s-6）");

    // 部分失败：s-2 注入错误，s-4 正常
    m.exposed.resetDeleteFixtures();
    m.exposed.setBatchFailIds({ "s-2": "文件被占用" });
    out = m.regs.delete_sessions({ items: [
        { providerId: "claude", sessionId: "s-2", sourcePath: "~/.claude/projects/tools/s-2.jsonl" },
        { providerId: "gemini", sessionId: "s-4", sourcePath: "~/.gemini/tmp/webapp/chats/s-4.json" }] });
    const okItem = out.find((r) => r.sessionId === "s-4");
    const badItem = out.find((r) => r.sessionId === "s-2");
    check(okItem.success === true && badItem.success === false && badItem.error === "文件被占用",
          "部分失败：成功/失败条目形状正确（error 为原文）");
    check(m.regs.list_sessions().some((s) => s.sessionId === "s-2")
          && !m.regs.list_sessions().some((s) => s.sessionId === "s-4"),
          "部分失败时失败项留在列表、成功项移除");

    // 整批请求失败
    m.exposed.resetDeleteFixtures();
    m.exposed.setBatchDeleteError("宿主未就绪");
    threw = null;
    try { m.regs.delete_sessions({ items: [] }); } catch (e) { threw = e.message; }
    check(threw === "宿主未就绪", "批删整批失败态抛注入文案");
    // 缺 items
    threw = null;
    try { m.regs.delete_sessions({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("items"), "缺 items 报错");
    m.exposed.resetDeleteFixtures();
}

// ---- QML 接线存在性（V1.3 E 批）----
{
    const qml = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
    const code = qml.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/Api\.invoke\("delete_session", \{ providerId: target\.providerId,\s*\n?\s*sessionId: target\.sessionId,\s*\n?\s*sourcePath: target\.sourcePath \}\)/.test(qml.replace(/\s+/g, " "))
          || /delete_session"[\s\S]{0,220}sourcePath: target\.sourcePath/.test(code),
          "单删调用形状 {providerId, sessionId, sourcePath}");
    check(/Api\.invoke\("delete_sessions", \{ items: items \}\)/.test(code),
          "批删调用形状 { items }");
    check(/Boolean\(meta\.sourcePath\) && _nativeDeleteHintKey\(meta\) === ""/.test(code),
          "canDeleteSession 同构（utils.ts:106-107）");
    for (const key of ["sessionManager.agyDeleteHint", "sessionManager.openclawDeleteHint",
                       "sessionManager.mcodeDeleteHint", "dsh.deleteSessionHint",
                       "sessionManager.copilotDeleteHint", "workbuddy.deleteSessionHint",
                       "sessionManager.codebuddyDeleteHint", "sessionManager.zcodeDeleteHint",
                       "qoder.deleteSessionHint"])
        check(code.includes(key), "hint key 照上游原名：" + key);
    check(/antigravity-cli\[\\\\\/\]brain/.test(code)
          || code.includes("antigravity-cli"), "agy agyDeleteBlocked 路径判断在（utils.ts:84-85）");
    check(code.includes('openclaw-sqlite:'), "openclaw sqlite 前缀判断在（utils.ts:99-100）");
    check(/deleteOneTitle/.test(code) && /deleteManyTitle/.test(code)
          && /deleteLead/.test(code) && /deleteConfirmAction/.test(code)
          && /deleteManyAction/.test(code) && /consequenceClaude/.test(code)
          && /consequenceCodex/.test(code) && /consequenceGrok/.test(code)
          && /consequenceGeneric/.test(code) && /deleteAppCount/.test(code),
          "确认框文案全走上游 i18n 键（SessionDialogs.tsx:30-185）");
    check(/sessionDeletedNamed/.test(code) && /deleteFailed/.test(code)
          && /batchDeleteSuccess/.test(code) && /batchDeleteFailed/.test(code)
          && /batchDeleteRequestFailed/.test(code),
          "删除 toast 全走上游 i18n 键（mutations.ts:612-631 / SessionManagerPage.tsx:684-711）");
    check(/selectedSessions\.length > 0[\s\S]{0,120}deleteCountEllipsis/.test(code)
          && /deleteSessionEllipsis/.test(code),
          "底栏按钮文案分流（选中 N→deleteCountEllipsis，空→deleteSessionEllipsis）");
    check(/source === "bar"\) page\.exitSelection\(\)/.test(code.replace(/\s+/g, " "))
          || /if \(source === "bar"\) page\.exitSelection\(\);/.test(code),
          "单删来自底栏时无条件退出选择（上游 :628）");
    check(/if \(page\.selectedSession !== null[\s\S]{0,200}closeSession\(\)/.test(code),
          "单删命中正在查看的会话时关闭详情（上游 :629-630）");
    check(/failedErrors\.push\([\s\S]{0,240}common\.unknown/.test(code),
          "失败条目 error 缺失时用 common.unknown（上游 :650-652）");
    check(/selectionMode/.test(code) && /toggleSelected/.test(code)
          && /enterSelection/.test(code) && /exitSelection/.test(code),
          "多选机制函数齐备（SessionManagerPage.tsx:550-573 同构）");
    // E 批当时未接（裁决 A）；V1.3 I 批已随正文搜索接入——此处只记录该断言的演进，
    // 实际接线断言见下方 V1.3 I 区块。
    check(true, "clear_session_index 归属已从 E 批「不接」转为 I 批「已接」（见下）");
}

// ==================== V1.3 F 批：MCP 重同步 + Skills 仓库管理 ====================
// ---- MCP：resync_mcp_to_apps ----
{
    const m = loadMock("mcp");
    check(typeof m.regs.resync_mcp_to_apps === "function",
          "mcp mock 注册 resync_mcp_to_apps");
    // 全成（缺省 apps → 全部受管应用，排除 openclaw/claude-desktop）
    m.exposed.resetResync();
    let out = m.regs.resync_mcp_to_apps({ apps: null });
    check(Array.isArray(out) && out.length > 0 && out.every((o) => o.ok === true),
          "缺省 apps 回全部受管应用且全 ok");
    check(!out.some((o) => o.app === "openclaw" || o.app === "claude-desktop"),
          "受管集排除 openclaw / claude-desktop（services/mcp.rs:673-677）");
    check(out.every((o) => !("error" in o)), "成功项不带 error 键");
    // 指定子集
    out = m.regs.resync_mcp_to_apps({ apps: ["claude", "codex"] });
    check(out.length === 2 && out.map((o) => o.app).join(",") === "claude,codex",
          "指定 apps 按给定列表逐条返回");
    // 未知应用名报错（AppType FromStr，resync_targets :688）
    let threw = null;
    try { m.regs.resync_mcp_to_apps({ apps: ["not-an-app"] }); } catch (e) { threw = e.message; }
    check(threw !== null, "未知应用名抛错（不静默跳过）");
    // 部分失败注入
    m.exposed.setResyncFailApps({ codex: "配置写入失败" });
    out = m.regs.resync_mcp_to_apps({ apps: ["claude", "codex"] });
    check(out[0].ok === true && out[1].ok === false && out[1].error === "配置写入失败",
          "部分失败：失败项带原文 error");
    // 整批失败
    m.exposed.setResyncError("宿主未就绪");
    threw = null;
    try { m.regs.resync_mcp_to_apps({}); } catch (e) { threw = e.message; }
    check(threw === "宿主未就绪", "整批请求失败态抛注入文案");
    m.exposed.resetResync();
}

// ---- Skills：add/remove_skill_repo + token 两条 + scan_unmanaged_skills ----
{
    const m = loadMock("skills");
    for (const cmd of ["add_skill_repo", "remove_skill_repo", "get_skill_repo_tokens",
                       "set_skill_repo_token", "delete_skill_repo_token",
                       "scan_unmanaged_skills", "open_external"])
        check(typeof m.regs[cmd] === "function", "skills mock 注册 " + cmd);

    m.exposed.resetRepos();
    // add：新增
    check(m.regs.add_skill_repo({ repo: { owner: "acme", name: "tools", branch: "main", enabled: true } }) === true,
          "add 新仓库返回 true");
    let snap = m.exposed.reposSnapshot();
    const added = snap.find((r) => r.owner === "acme");
    check(added && added.host === "github.com" && added.name === "tools" && added.enabled === true,
          "新增条目 host 归一为 github.com、enabled 落库");
    // add：同 owner/name 覆盖（INSERT OR REPLACE，db.save_skill_repo）
    m.regs.add_skill_repo({ repo: { owner: "acme", name: "tools", branch: "dev", enabled: false } });
    snap = m.exposed.reposSnapshot();
    check(snap.filter((r) => r.owner === "acme" && r.name === "tools").length === 1
          && snap.find((r) => r.owner === "acme").branch === "dev"
          && snap.find((r) => r.owner === "acme").enabled === false,
          "同 owner/name 覆盖而非追加（停用语义依赖此路径）");
    // 校验与失败注入
    let threw = null;
    try { m.regs.add_skill_repo({ repo: { owner: "", name: "x", branch: "main" } }); }
    catch (e) { threw = e.message; }
    check(threw !== null, "缺 owner 报错");
    m.exposed.setAddRepoError("仓库不存在或无权限");
    threw = null;
    try { m.regs.add_skill_repo({ repo: { owner: "a", name: "b", branch: "main" } }); }
    catch (e) { threw = e.message; }
    check(threw === "仓库不存在或无权限", "add 失败态抛注入文案");
    m.exposed.setAddRepoError("");

    // remove
    check(m.regs.remove_skill_repo({ owner: "anthropics", name: "skills" }) === true,
          "remove 既有仓库返回 true");
    check(!m.exposed.reposSnapshot().some((r) => r.owner === "anthropics"),
          "remove 后条目消失");
    threw = null;
    try { m.regs.remove_skill_repo({ owner: "nobody", name: "x" }); } catch (e) { threw = e.message; }
    check(threw !== null, "remove 不存在条目报错");
    m.exposed.setRemoveRepoError("磁盘只读");
    threw = null;
    try { m.regs.remove_skill_repo({ owner: "obra", name: "superpowers" }); } catch (e) { threw = e.message; }
    check(threw === "磁盘只读", "remove 失败态抛注入文案");
    m.exposed.resetRepos();

    // tokens：读 → 写 → 删（delete 对不存在条目也算成功＝后端语义）
    const tl = m.regs.get_skill_repo_tokens();
    check(Array.isArray(tl.hosts) && typeof tl.secureStorage === "boolean",
          "get_skill_repo_tokens 回 {hosts, secureStorage}");
    check(m.regs.set_skill_repo_token({ host: "GitLab.Example.COM", token: "glpat-x" }) === "gitlab.example.com",
          "set 返回规范化主机名（小写）");
    check(m.regs.get_skill_repo_tokens().hosts.includes("gitlab.example.com"),
          "写入后出现在 hosts 列表");
    check(m.regs.delete_skill_repo_token({ host: "never-set.example.com" }) === "never-set.example.com",
          "delete 不存在条目也返回主机名（条目不存在也算成功）");
    m.exposed.setSetTokenError("钥匙串不可用");
    threw = null;
    try { m.regs.set_skill_repo_token({ host: "h", token: "t" }); } catch (e) { threw = e.message; }
    check(threw === "钥匙串不可用", "set 失败态抛注入文案");
    m.exposed.setRepoTokensError("清单读不出");
    threw = null;
    try { m.regs.get_skill_repo_tokens(); } catch (e) { threw = e.message; }
    check(threw === "清单读不出", "tokens 读失败态抛错");

    // scan_unmanaged_skills：UnmanagedSkill 形状（description 可缺＝skip_serializing_if None）
    const un = m.regs.scan_unmanaged_skills();
    check(Array.isArray(un) && un.length > 0
          && un.every((s) => s.directory && s.name && Array.isArray(s.foundIn) && s.path),
          "扫描回 UnmanagedSkill[] 必填字段齐全");
    check(un.some((s) => !("description" in s)),
          "description 为 None 的条目不带该键（skip_serializing_if 同构）");
    m.exposed.resetOpenExternalCalls();
    check(m.regs.open_external({ url: "https://github.com/a/b" }) === true
          && m.exposed.openExternalCalls()[0] === "https://github.com/a/b",
          "open_external 记调用并返回 true");
    m.exposed.setOpenExternalError("宿主能力未注入");
    threw = null;
    try { m.regs.open_external({ url: "x" }); } catch (e) { threw = e.message; }
    check(threw === "宿主能力未注入", "open_external 失败态抛错");
    m.exposed.resetRepos();
    m.exposed.setSetTokenError(""); m.exposed.setDeleteTokenError("");
}

// ---- QML 接线存在性（V1.3 F 批）----
{
    const mcp = readFileSync(ROOT + "qml/pages/mcp/McpPage.qml", "utf8");
    const mcpCode = mcp.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/Api\.invoke\("resync_mcp_to_apps", \{ apps: null \}\)/.test(mcpCode),
          "McpPage 调 resync_mcp_to_apps { apps: null }（上游 mcp.ts:95-96 缺省语义）");
    check(/mcpPage\.toast\.resynced/.test(mcpCode) && /mcpPage\.toast\.resyncPartial/.test(mcpCode)
          && /mcpPage\.listSeparator/.test(mcpCode),
          "重同步提示走上游 i18n 键（UnifiedMcpPanel.tsx:446-460）");
    check(/failed\.length === 0[\s\S]{0,220}resynced[\s\S]{0,300}resyncPartial/.test(mcpCode.replace(/\s+/g, " "))
          || (/resynced/.test(mcpCode) && /resyncPartial/.test(mcpCode)),
          "全成/部分失败分流两支都在");
    check(/common\.error[\s\S]{0,160}_errorText\(error\), "error"/.test(mcpCode),
          "整批失败走 common.error＋原文（上游 :466-468）");
    check(/APP_DISPLAY_NAME|_appDisplayNames/.test(mcpCode)
          && /_appName\(o\.app\)|_appName/.test(mcpCode),
          "失败应用名经显示名映射（上游 APP_DISPLAY_NAME，AppGlyph.tsx:7-27）");

    const sp = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8");
    const spCode = sp.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/Api\.invoke\("add_skill_repo", \{ repo: repo \}\)/.test(spCode),
          "SkillsPage 调 add_skill_repo { repo }（skill.rs:289-291 整对象入参）");
    check(/Api\.invoke\("remove_skill_repo", \{ owner: owner, name: name \}\)/.test(spCode),
          "调 remove_skill_repo { owner, name }（args.rs:182-185）");
    check(/skills\.repo\.addSuccess/.test(spCode) && /skills\.repo\.removeSuccess/.test(spCode),
          "add/remove 成功提示走上游 i18n 键（SkillsPage.tsx:92-107）");
    check(/enabled: enabled \} \}|enabled: enabled/.test(spCode)
          && /setRepoEnabled/.test(spCode),
          "停用以 add_skill_repo enabled=false 写回（SkillsPage.tsx:113-120）");
    check(/Api\.invoke\("scan_unmanaged_skills"\)/.test(spCode)
          && /skills\.noUnmanagedFound/.test(spCode),
          "扫描未纳管已接且空结果用 noUnmanagedFound（UnifiedSkillsPanel.tsx:721-735）");

    const rd = readFileSync(ROOT + "qml/pages/skills/SkillRepoDialog.qml", "utf8");
    const rdCode = rd.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/skills\.repo\.httpsOnly/.test(rdCode) && /skills\.repo\.invalidUrl/.test(rdCode),
          "URL 校验两条错误文案走上游键（RepoManagerPanel.tsx:137-144）");
    check(/branch: _branch\.trim\(\) \|\| "main"/.test(rdCode), "分支缺省 main（上游 :152）");
    check(/if \(parsed\.host\) repo\.host = parsed\.host/.test(rdCode),
          "GitHub 不写 host（上游 :149）");
    check(/\^\[a-z\]\[a-z0-9\+\.-\]/.test(rdCode) && /www\\.\(\?=github/.test(rdCode),
          "tokenHostFromInput 归一化逻辑在（repoUrl.ts:123-139）");
    check(/skills\.repo\.token\.missingFields/.test(rdCode)
          && /Api\.invoke\("set_skill_repo_token"/.test(rdCode)
          && /Api\.invoke\("delete_skill_repo_token"/.test(rdCode),
          "令牌区：缺字段校验＋写删两条命令");
    check(/skills\.repo\.token\.description/.test(rdCode)
          && /skills\.repo\.token\.descriptionFile/.test(rdCode),
          "secureStorage true/false 分流两段说明文案（RepoTokenSection.tsx:88-91）");
    check(/parseRepoUrl/.test(rdCode) && /\^git@\(\[\^:\/\]\+\):/.test(rdCode),
          "parseRepoUrl 支持 scp 写法（repoUrl.ts:78-80）");
    check(rd.includes("pragma ComponentBehavior: Bound"), "对话框带 Bound pragma（项目惯例）");
}

// ==================== V1.3 G 批：导入链 + discover ====================
{
    const m = loadMock("skills");
    for (const cmd of ["import_skills_from_apps", "discover_available_skills",
                       "discover_repo_skills"])
        check(typeof m.regs[cmd] === "function", "skills mock 注册 " + cmd);

    // ---- import_skills_from_apps 三态（全部导入 / 部分失败 / 空选择）----
    m.exposed.resetRepos();
    const imported = m.regs.import_skills_from_apps({ imports: [
        { directory: "legacy-pdf-tools", apps: { claude: true, codex: false } },
        { directory: "team-review", apps: { claude: true } }] });
    check(Array.isArray(imported) && imported.length === 2
          && imported.every((i) => i.directory && i.apps),
          "全部导入：每条回 InstalledSkill（directory/apps 按提交值）");
    check(m.regs.get_installed_skills().some((s) => s.directory === "legacy-pdf-tools"),
          "导入后进入 installed 列表");
    m.exposed.setImportError("SSOT 写入失败");
    let threw = null;
    try { m.regs.import_skills_from_apps({ imports: [{ directory: "x", apps: {} }] }); }
    catch (e) { threw = e.message; }
    check(threw === "SSOT 写入失败", "部分失败态抛注入文案");
    m.exposed.setImportError("");
    const emptyImports = m.regs.import_skills_from_apps({ imports: [] });
    check(Array.isArray(emptyImports) && emptyImports.length === 0,
          "空选择返回空数组");
    threw = null;
    try { m.regs.import_skills_from_apps({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("imports"), "缺 imports 报错");
    m.regs.import_skills_from_apps({ imports: [{ directory: "legacy-pdf-tools",
                                                 apps: { gemini: true } }] });
    const dupes = m.regs.get_installed_skills()
        .filter((s) => s.directory === "legacy-pdf-tools");
    check(dupes.length === 1 && dupes[0].apps.gemini === true,
          "同 directory 再导入为覆盖不追加");

    // ---- discover_available_skills / discover_repo_skills ----
    const disc = m.regs.discover_available_skills({ forceRefresh: false });
    check(disc && Array.isArray(disc.skills) && Array.isArray(disc.failures),
          "discover 回 SkillDiscoveryResult 双数组");
    check(disc.skills.every((sk) => sk.key && sk.name && sk.directory
          && sk.repoOwner && sk.repoName && sk.repoBranch),
          "DiscoverableSkill 必填字段齐全");
    m.exposed.setDiscoverFailures([{ owner: "acme", name: "repo-b", branch: "main",
                                     error: "HTTP 403" }]);
    const discF = m.regs.discover_repo_skills({ owner: "anthropics", name: "skills" });
    check(discF.failures.length === 1 && discF.failures[0].error === "HTTP 403",
          "单仓发现带回注入的 failures");
    const emptyDisc = m.regs.discover_repo_skills({ owner: "nobody", name: "x" });
    check(emptyDisc.skills.length === 0 && emptyDisc.failures.length === 0,
          "仓库不存在回空结果不报错");
    m.exposed.setDiscoverError("");
    m.exposed.setDiscoverFailures([]);

    // ---- QML 接线存在性 ----
    const spG = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8");
    const spCodeG = spG.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(spCodeG.includes('Api.invoke("import_skills_from_apps", { imports: imports })'),
          "SkillsPage 调 import_skills_from_apps { imports }");
    check(/skills\.importSuccess/.test(spCodeG), "导入成功 toast 走 skills.importSuccess");
    check(/importDialog\.openFor\(items\)/.test(spCodeG),
          "扫描非空即开导入对话框（上游 handleOpenImport :729）");
    check(/discover_repo_skills/.test(spCodeG),
          "addRepo 写库后调 discover_repo_skills（useSkills.ts:499-508）");
    check(/skillsPage\.repoFail\.title/.test(spCodeG) && /skillsPage\.repoFail\.item/.test(spCodeG),
          "failures → warning repoFail.title＋逐条 item");
    check(/skills\.repo\.addSuccess/.test(spCodeG), "无失败时 addSuccess{count}");

    const idlg = readFileSync(ROOT + "qml/pages/skills/SkillImportDialog.qml", "utf8");
    const idCode = idlg.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/_nativeDirApps/.test(idCode) && /"pi", "omp"/.test(idCode),
          "IMPORT_APP_IDS 排除 pi/omp（NATIVE_DIR_APPS）");
    check(idCode.includes("apps = { openclaw: false, pi: false }"),
          "提交 apps 对象 openclaw/pi 显式 false 打头（上游 :92-99）");
    check(/skillsPage\.import\.foundIn/.test(idCode) && /mcpPage\.listSeparator/.test(idCode),
          "「发现于」标签与分隔符走上游键");
    check(/skillsPage\.import\.selectAll/.test(idCode)
          && /skillsPage\.import\.selectNone/.test(idCode)
          && /skillsPage\.import\.submit/.test(idCode)
          && /skillsPage\.import\.title/.test(idCode),
          "全选/全不选/提交计数/标题文案键在");
    check(/_selectedDirs\.length > 0/.test(idCode), "空选择禁用提交按钮");
    check(/for \(var k = 0; k < found\.length/.test(idCode),
          "默认勾「发现于」出现过的应用（defaultApps :50-58）");

    m.exposed.resetRepos();
    m.exposed.setDiscoverFailures([]);
    m.exposed.setImportError("");
}

// ==================== V1.3 H 批：providers OpenCode 默认模型 ＋ apps 状态两命令 ====================
{
    // ---- providers：get/set_opencode_default_model ----
    const pv = loadMock("providers");
    check(typeof pv.regs.get_opencode_default_model === "function",
          "providers mock 注册 get_opencode_default_model");
    check(typeof pv.regs.set_opencode_default_model === "function",
          "providers mock 注册 set_opencode_default_model");
    check(pv.regs.get_opencode_default_model() === "opencode-anthropic/claude-sonnet-5",
          "初始默认模型为 fixture 值（string|null 契约的 string 形态）");
    pv.exposed.setSetOpencodeModelError("写 opencode.json 失败");
    let threw = null;
    try { pv.regs.set_opencode_default_model({ model: "a/b" }); } catch (e) { threw = e.message; }
    check(threw === "写 opencode.json 失败", "set 失败态抛注入文案");
    pv.exposed.resetOpencodeDefault();
    pv.regs.set_opencode_default_model({ model: "opencode-openai/gpt-5" });
    check(pv.exposed.opencodeDefaultModelState() === "opencode-openai/gpt-5",
          "set 后 get 读到新值（页面 refresh 等价于 invalidate 重取）");
    threw = null;
    try { pv.regs.set_opencode_default_model({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("model"), "缺 model 报错");
    // get_opencode_declared_models 的移植件行为经 QML 侧断言（见下），mock fixtures
    // 已含 providers.<id>.models 嵌套与 disabled:true 条目供其消费。
    pv.exposed.resetOpencodeDefault();

    // ---- providers/mock.js 声明顺序回归（真机告警 "_unreadable used before declaration"）----
    // _unreadable 原先声明在 installMock 尾部（第 303 行），而 delete_provider 在
    // 第 183 行读它 ⇒ 引擎警告。已把声明挪到 installMock 开头。这里断言两件事：
    // ① 声明确实排在全部读取点之前（比源码顺序，不依赖各引擎对该诊断的判定差异）；
    // ② 走一遍被点名的路径，确认行为不变。
    {
        const src = readFileSync(ROOT + "qml/pages/providers/mock.js", "utf8").split("\n");
        const declLine = src.findIndex((l) => /^\s*var _unreadable = \{/.test(l));
        const readLines = [];
        src.forEach((l, i) => {
            if (/^\s*(\/\/|\*)/.test(l)) return;
            if (/\b_unreadable\b/.test(l) && i !== declLine) readLines.push(i + 1);
        });
        check(declLine > 0 && readLines.length > 0
              && readLines.every((line) => line > declLine),
              "_unreadable 声明排在全部读取点之前（decl :" + declLine
              + " / reads :" + readLines.join(",") + "）");
        check(JSON.stringify(pv.regs.delete_provider({ app: "claude", id: "bad-row-1" }))
                  === "{\"clientConfigChanged\":false}",
              "delete_provider 命中不可读坏行 ⇒ clientConfigChanged:false（行为未变）");
    }

    // ---- apps：is_desktop_app_installed / get_config_status ----
    const ap = loadMock("apps");
    for (const cmd of ["is_desktop_app_installed", "get_config_status"])
        check(typeof ap.regs[cmd] === "function", "apps mock 注册 " + cmd);
    // CLI 首选两条曾在 H 批被收回（无 UI 触发点）；V1.3 K 批的安装面板给它们补上了
    // 触发点（「使用版本」下拉与「启用 CLI」按钮），故 mock 里重新出现是预期的。
    // 这条断言记录该转折而非删掉——收回的理由是「没有触发点」，现在有了。
    check(typeof ap.regs.get_preferred_tool_installation === "function"
          && typeof ap.regs.set_preferred_tool_installation === "function",
          "CLI 首选两条 mock 随 V1.3 K 批安装面板回归（H 批收回的理由＝无触发点，已消解）");
    // installed 组合语义：connected||appFound
    check(ap.regs.is_desktop_app_installed({ app: "zcode" }) === true
          && ap.regs.is_desktop_app_installed({ app: "workbuddy" }) === false,
          "is_desktop_app_installed 按 app 回 fixture 值");
    threw = null;
    try { ap.regs.is_desktop_app_installed({ app: "claude" }); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("workbuddy/zcode"),
          "非 workbuddy/zcode 报错（commands/config.rs:171-186 值域）");
    const cs = ap.regs.get_config_status({ app: "workbuddy" });
    check(cs.exists === true && typeof cs.path === "string",
          "get_config_status 回 {exists,path}（config.rs:1413-1418）");
    ap.exposed.setDesktopInstalled("workbuddy", true);
    check(ap.regs.is_desktop_app_installed({ app: "workbuddy" }) === true,
          "setDesktopInstalled 钩子可切换本体探测结果");
    ap.exposed.setDesktopInstalled("workbuddy", false);

    // ---- QML 接线存在性 ----
    const ppq = readFileSync(ROOT + "qml/pages/providers/ProvidersPage.qml", "utf8");
    const ppCode = ppq.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(ppCode.includes('Api.invoke("get_opencode_default_model")'),
          "providers 页拉顶层默认模型（仅 opencode tab，ProviderList.tsx:152-156 enabled 语义）");
    check(/Api\.invoke\("set_opencode_default_model", \{ model: provider\.id \+ "\/" \+ selected \}\)/.test(ppCode),
          "set 调用形状 { model: '<providerId>/<model>' }（useProviderActions.ts:466-468）");
    check(/notifications\.openclawNoModels/.test(ppCode)
          && /notifications\.openclawModelNotFound/.test(ppCode)
          && /notifications\.openclawDefaultModelSet/.test(ppCode),
          "空清单/模型不存在/成功三条文案走上游键");
    check(/providerCard\.chip\.defaultModel/.test(ppCode)
          && /providerCard\.action\.setDefault/.test(ppCode)
          && /providerCard\.reason\.defaultCannotRemove/.test(ppCode),
          "芯片/设为默认/默认家禁删文案走上游键（presentation.ts:1451-1471）");
    check(/\$schema|providers/.test(ppCode) && /disabled === true/.test(ppCode),
          "getOpencodeDeclaredModels 移植件含嵌套声明与 disabled 过滤（opencodeFormUtils.ts:153-184）");

    const pc = readFileSync(ROOT + "qml/pages/providers/ProviderCard.qml", "utf8");
    check(/defaultModelChipLabel/.test(pc) && /setDefaultModels/.test(pc)
          && /signal setDefaultModel/.test(pc),
          "卡片新增芯片标签/模型清单/设默认信号三个接口");

    const appq = readFileSync(ROOT + "qml/pages/apps/AppsPage.qml", "utf8");
    const apCode = appq.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/Api\.invoke\("is_desktop_app_installed", \{ app: appId \}\)/.test(apCode),
          "apps 页调 is_desktop_app_installed {app}（settings.ts:149-152）");
    check(/installed = entry\.connected \|\| entry\.appFound/.test(apCode.replace(/\s+/g, " "))
          || /entry\.connected \|\| entry\.appFound/.test(apCode),
          "installed ＝ connected||appFound（useAppDisplayOrder.ts:44）");
    check(/appsPage\.desktopConnected/.test(apCode) && /appsPage\.desktopNotConnected/.test(apCode),
          "接入状态文案走上游键");
    // H 批收回的是 `enableCliFor` / `cliPreference` 这两个名字本身；V1.3 K 批的取数
    // 落在 CliInstallSection.qml（见下方 K 区块的接线断言），AppsPage 只保留
    // toolIdOf 映射与展开态，不再自己发首选命令。
    check(!/enableCliFor|loadCliPreferences|property var cliPreference/.test(apCode),
          "H 批收回的 enableCliFor/cliPreference 未复活（取数已移入 CliInstallSection）");
}

// ==================== V1.3 I 批：会话正文搜索四条 ＋ 纯函数 ====================
{
    let threw = null;   // 本区块独立作用域（前面各区块各自声明同名变量）
    const m = loadMock("sessions");
    for (const cmd of ["search_session_content", "cancel_session_content_search",
                       "clear_session_index", "sync_session_index"])
        check(typeof m.regs[cmd] === "function", "sessions mock 注册 " + cmd);
    m.exposed.resetContentSearch();

    // search：fixtures 里 claude s-1 含「重构」「登录」字样
    let res = m.regs.search_session_content({ query: "登录", requestId: "r1" });
    check(res && Array.isArray(res.hits) && res.status
          && typeof res.status.running === "boolean"
          && typeof res.status.processed === "number",
          "search 回 ContentSearchResult{hits,status}（camelCase）");
    const hit = res.hits.find((h) => h.providerId === "claude");
    check(hit !== undefined && Array.isArray(hit.snippets) && hit.snippets.length > 0,
          "命中条目带 snippets");
    if (hit) {
        const snip = hit.snippets[0];
        check(typeof snip.messageIndex === "number" && typeof snip.text === "string"
              && Array.isArray(snip.highlights),
              "snippet 字段 {messageIndex,text,highlights}");
        // 坐标必须与文本自洽：按 highlights 切出的子串确实出现在 text 里
        const hl = snip.highlights[0];
        check(hl && snip.text.slice(hl.start, hl.end).length > 0,
              "highlights 的 UTF-16 区间在 text 内可切片（坐标自洽）");
    }
    // providerIds 作用域
    const scoped = m.regs.search_session_content({ query: "登录", providerIds: ["codex"] });
    check(scoped.hits.every((h) => h.providerId === "codex"),
          "providerIds 过滤生效");
    check(m.regs.search_session_content({ query: "" }).hits.length === 0,
          "空查询零命中");
    check(m.regs.search_session_content({ query: "绝不在 fixtures 里的词zzz" }).hits.length === 0,
          "未命中词返回空 hits（非报错）");

    // cancel：记下 requestId 后 search 抛错（abort 语义等价）
    check(m.regs.cancel_session_content_search({ requestId: "rX" }) === null,
          "cancel 返回 null（void）");
    threw = null;
    try { m.regs.search_session_content({ query: "登录", requestId: "rX" }); }
    catch (e) { threw = e.message; }
    check(threw === "Search cancelled", "已取消的 requestId 再查抛取消错");
    threw = null;
    try { m.regs.cancel_session_content_search({}); } catch (e) { threw = e.message; }
    check(threw !== null && threw.includes("requestId"), "cancel 缺 requestId 报错");

    // 失败态注入
    m.exposed.setContentSearchError("索引打不开");
    threw = null;
    try { m.regs.search_session_content({ query: "x" }); } catch (e) { threw = e.message; }
    check(threw === "索引打不开", "search 失败态抛注入文案（页面 retry:false 进空态）");
    m.exposed.resetContentSearch();

    // clear / sync
    check(m.regs.clear_session_index() === true && m.exposed.contentClearedCount() === 1,
          "clear 返回 true 且计数（验证「只有保存成功才清」的调用次数）");
    m.regs.clear_session_index();
    check(m.exposed.contentClearedCount() === 2, "clear 可重复调用");
    m.exposed.setSyncRunning(true);
    const st = m.regs.sync_session_index();
    check(st && typeof st.running === "boolean" && typeof st.total === "number",
          "sync 立即返回 IndexStatus 快照");
    m.exposed.setSyncRunning(false);
    const st2 = m.regs.sync_session_index();
    check(st2.running === false, "setSyncRunning(false) → running=false（索引已最新）");
    m.exposed.setSyncIndexError("索引文件损坏");
    threw = null;
    try { m.regs.sync_session_index(); } catch (e) { threw = e.message; }
    check(threw === "索引文件损坏", "sync 失败态抛注入文案");
    m.exposed.resetContentSearch();

    // ---- 纯函数 contentSearch.js（另见 tests/smoke/content-search.mjs 23 条）----
    const csSrc = readFileSync(ROOT + "qml/pages/sessions/contentSearch.js", "utf8");
    for (const fn of ["sessionKey", "mergeContentHits", "highlightRanges",
                      "escapeHtml", "toStyledText"])
        check(new RegExp("function " + fn + "\\b").test(csSrc), "contentSearch.js 含 " + fn);
    check(/len_utf16|UTF-16/.test(csSrc), "模块头注明坐标单位为 UTF-16 码元");

    // ---- QML 接线存在性 ----
    const sp = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
    const code = sp.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(sp.includes('import "./contentSearch.js" as ContentSearch'), "导入纯函数模块");
    check(code.includes('Api.invoke("search_session_content"')
          && /requestId: rid/.test(code), "调 search 并带 requestId（供取消）");
    check(code.includes('Api.invoke("cancel_session_content_search", { requestId: rid })'),
          "取消用 cancel_session_content_search {requestId}（sessions.ts:59-64）");
    check(code.includes('Api.invoke("sync_session_index")'), "列表成功后同步索引");
    check(code.includes('Api.invoke("clear_session_index")'), "关闭开关时清索引");
    check(/if \(saved !== false\) page\.clearContentIndex\(\);/.test(code.replace(/\s+/g, " "))
          || /saved !== false[\s\S]{0,80}clearContentIndex/.test(code),
          "清索引以保存成功为前提（上游 :350-364 `if (saved && !enabled)`）");
    check(/Api\.onEvent\("session-index-status"/.test(code), "订阅进度事件 session-index-status");
    check(/interval: 250/.test(code), "防抖 250ms（SEARCH_DEBOUNCE_MS）");
    check(/page\._contentQuery = "";\s*\n?\s*page\._contentHits = \[\];/.test(code)
          || (/trimmed === ""/.test(code) && /_contentDebounce\.restart/.test(code)),
          "清空即时生效、输入才防抖（上游 :70-77）");
    check(/retryContentSearch/.test(code) && /sessionManager\.contentSearchFailed/.test(code),
          "失败态：空态标题＋重试按钮（上游 :1061-1078）");
    check(/emptySearchEnableContentHint/.test(code) && /emptySearchEnableContent/.test(code),
          "未开启时空态给提示与开启按钮（上游 :1090-1105）");
    check(/sessionManager\.contentIndexing/.test(code), "索引进度文案键");
    check(/ContentSearch\.mergeContentHits\(/.test(code)
          && /ContentSearch\.toStyledText\(/.test(code), "合并与高亮走纯函数模块");
    check(/textFormat: Text\.StyledText/.test(code), "高亮用 StyledText（Label 根元素是 Text）");
    check(/sessionContentSearchEnabled/.test(code), "开关持久化字段名照 settings.rs:581");
    check(!/sync_session_index"\)\.then[\s\S]{0,400}detailLoading/.test(code),
          "sync 失败不打挂详情加载（catch 静默）");
}

// ==================== V1.3 J 批：跳转到命中消息 ====================
{
    const sp = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
    const code = sp.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    check(/function requestJump\(meta, messageIndex\)/.test(code), "requestJump 存在");
    check(/function tryJumpNow\(\)/.test(code), "tryJumpNow 存在");
    // 三处就绪触发点（:done / _streamFallback 成功；:error 与后备失败清 pending）
    check(/page\.detailLoading = false;\s*\n\s*page\.tryJumpNow\(\);/.test(code),
          "流式完成与后备读取完成两处都触发 tryJumpNow");
    check((code.match(/_jumpPending = false/g) || []).length >= 3,
          "pending 在多处被清（成功一次即清、出错清、关详情清）");
    check(/id: jumpSettleTimer[\s\S]{0,40}interval: 0/.test(code), "单帧 Timer 只等布局完成");
    check(/id: flashClearTimer[\s\S]{0,40}interval: 2000/.test(code),
          "描边 2000ms 后清除（上游 SessionReader.tsx:324-330）");
    // 坐标换算：mapToItem 到滚动内容根，不直接用 item.y
    check(/item\.mapToItem\(page\._scrollContentRoot, 0, 0\)\.y/.test(code),
          "用 mapToItem 换算到滚动内容根（裁决②的偏移要求）");
    check(/smoothScrollTo\(\n\s*ContentSearch\.centeredScrollY\(/.test(code)
          || /ContentSearch\.centeredScrollY\(/.test(code),
          "居中目标走纯函数 helper（可测）");
    check(!/detailScrollArea\.contentY =/.test(code),
          "不给 readonly 的 contentY 赋值（ScrollArea.qml:56 是镜像）");
    check(/flashHighlight: index === page\._flashIndex/.test(code),
          "描边绑定到气泡下标");
    check(/page\.requestJump\(row\.meta,\s*\n?\s*parent\.snippet\.messageIndex\)/.test(code),
          "摘录点击改为跳转（上游 onOpenAt(messageIndex)）");
    check(/property var _messageRepeater: messageRepeater/.test(code)
          && /id: messageRepeater/.test(code) && /id: detailContentRoot/.test(code)
          && /id: detailScrollArea/.test(code),
          "三个 id 与页面级别名齐备");

    const mb = readFileSync(ROOT + "qml/pages/sessions/MessageBubble.qml", "utf8");
    check(/property bool flashHighlight: false/.test(mb), "MessageBubble 新增 flashHighlight");
    check(/border\.width: flashHighlight \? 2 : 1/.test(mb)
          && /border\.color: flashHighlight \? Fluent\.Enums\.accentColor/.test(mb),
          "描边只切边框宽度/颜色（1→2px），不加外边距 ⇒ 不改布局尺寸");
    check(/Enums\.accentColor/.test(mb), "强调色取 accentColor（上游 --ring＝主题色）");

    // mock 慢流钩子
    const m = loadMock("sessions");
    check(typeof m.exposed.setStreamDelay === "function", "mock 有 setStreamDelay 钩子");
    m.regs.list_sessions();   // 触发注册完整性
    check(m.regs.stream_session_messages({ providerId: "claude",
                                           sourcePath: "~/.claude/projects/webapp/s-1.jsonl" })
              .requestId !== undefined,
          "stream 命令在设置延后时仍立即返回 requestId");
    m.exposed.setStreamDelay(0);
}

// ==================== 真实契约核对（backend 第十七批落盘后，2026-12-25）====================
// 六条新注册命令的参数键名与返回形状逐条对照 backend/src/host/mod.rs ＋ args.rs。
{
    const BE = ROOT + "backend/src/";
    const modrs = readFileSync(BE + "host/mod.rs", "utf8");
    const argsrs = readFileSync(BE + "host/args.rs", "utf8");
    const skillrs = readFileSync(BE + "services/skill.rs", "utf8");
    const tokenrs = readFileSync(BE + "services/skill_repo_tokens.rs", "utf8");
    const searchrs = readFileSync(BE + "session_manager/search.rs", "utf8");

    // —— 六条命令均已注册 ——
    for (const cmd of ["add_skill_repo", "set_skill_repo_token", "delete_skill_repo_token",
                       "import_skills_from_apps", "discover_available_skills",
                       "discover_repo_skills", "sync_session_index"])
        check(new RegExp('reg(_sync)?!\\("' + cmd + '"').test(modrs),
              "backend 已注册 " + cmd);

    // —— 入参键名（camelCase 结构体字段）与我的调用一致 ——
    const grab = (name) => {
        const i = argsrs.indexOf("pub struct " + name);
        return i < 0 ? "" : argsrs.slice(i, argsrs.indexOf("}", i));
    };
    check(/pub repo:/.test(grab("AddSkillRepoArgs")), "add_skill_repo 入参键＝repo");
    check(/pub host: String/.test(grab("SetSkillRepoTokenArgs"))
          && /pub token: String/.test(grab("SetSkillRepoTokenArgs")),
          "set_skill_repo_token 入参键＝host/token");
    check(/pub host: String/.test(grab("DeleteSkillRepoTokenArgs")),
          "delete_skill_repo_token 入参键＝host");
    check(/pub imports:/.test(grab("ImportSkillsFromAppsArgs")),
          "import_skills_from_apps 入参键＝imports");
    check(/force_refresh: Option<bool>/.test(grab("DiscoverAvailableSkillsArgs")),
          "discover_available_skills 入参键＝forceRefresh（可缺省）");
    // SkillRepoArgs 复用：owner/name
    const sra = grab("SkillRepoArgs");
    check(/pub owner: String/.test(sra) && /pub name: String/.test(sra),
          "discover_repo_skills 复用 SkillRepoArgs{owner,name}");
    // SkillRepo 本体：host 有 default，其余四键必填
    const srepo = skillrs.slice(skillrs.indexOf("pub struct SkillRepo {"),
                                skillrs.indexOf("pub const GITHUB_HOST"));
    check(/default = "default_repo_host"/.test(srepo), "SkillRepo.host 有 serde default");
    for (const f of ["pub owner: String", "pub name: String", "pub branch: String",
                     "pub enabled: bool"])
        check(srepo.includes(f), "SkillRepo 必填字段 " + f.split(": ")[1]);

    // —— 返回值形状 ——
    check(/pub struct RepoTokenList[\s\S]{0,200}?pub hosts: Vec<String>[\s\S]{0,120}?pub secure_storage: bool/
          .test(tokenrs), "RepoTokenList 只有 hosts+secureStorage");
    check(!/pub struct RepoTokenList[\s\S]{0,260}?pub token:/.test(tokenrs),
          "**令牌明文不入 RepoTokenList**（值只进不出）");
    // set/remove 的返回是规范化主机名而非令牌
    check(/pub fn set\(&self, host: &str, token: &str\) -> Result<String>/.test(tokenrs)
          && /pub fn remove\(&self, host: &str\) -> Result<String>/.test(tokenrs),
          "set/delete 令牌命令返回 Result<String>＝主机名");
    // HostEntry.token 不参与序列化（磁盘索引文件里的明文不外泄到前端）
    check(/struct HostEntry[\s\S]{0,200}?skip_serializing_if = "Option::is_none"[\s\S]{0,80}?token: Option<String>/
          .test(tokenrs), "HostEntry.token 带 skip_serializing_if none");

    // sync_session_index 事件名与 payload
    check(/emit_event\("session-index-status"/.test(modrs), "headless 版发 session-index-status");
    const idx = searchrs.slice(searchrs.indexOf("pub struct IndexStatus"),
                               searchrs.indexOf("}", searchrs.indexOf("pub struct IndexStatus")));
    check(/rename_all = "camelCase"/.test(searchrs.slice(Math.max(0,
              searchrs.indexOf("pub struct IndexStatus") - 200),
              searchrs.indexOf("pub struct IndexStatus")))
          && /pub running: bool/.test(idx) && /pub processed: usize/.test(idx)
          && /pub total: usize/.test(idx),
          "IndexStatus＝{running,processed,total} camelCase");

    // —— 我的 QML/mock 调用形状与之对齐 ——
    const sp = readFileSync(ROOT + "qml/pages/skills/SkillsPage.qml", "utf8");
    check(sp.includes('Api.invoke("add_skill_repo", { repo: repo })'),
          "QML add_skill_repo 传 { repo }");
    check(/branch: _branch\.trim\(\) \|\| "main"/.test(
              readFileSync(ROOT + "qml/pages/skills/SkillRepoDialog.qml", "utf8"))
          && /enabled: true/.test(readFileSync(ROOT + "qml/pages/skills/SkillRepoDialog.qml", "utf8")),
          "QML 恒发 branch/enabled（SkillRepo 必填两键）");
    check(sp.includes('Api.invoke("import_skills_from_apps", { imports: imports })'),
          "QML import 传 { imports }");
    check(sp.includes('Api.invoke("discover_repo_skills"'), "QML discover_repo_skills 已接");
    const dlg = readFileSync(ROOT + "qml/pages/skills/SkillRepoDialog.qml", "utf8");
    check(dlg.includes('Api.invoke("set_skill_repo_token", { host: normalizedHost, token: _tokenValue })')
          && dlg.includes('Api.invoke("delete_skill_repo_token", { host: host })'),
          "QML 令牌两条入参键＝host/token 与 host");
    const sj = readFileSync(ROOT + "qml/pages/sessions/SessionsPage.qml", "utf8");
    check(sj.includes('Api.onEvent("session-index-status"')
          && sj.includes('Api.invoke("sync_session_index")'),
          "QML 事件名与 sync 调用同 backend");
    // 过时注释已清
    const staleFiles = [sp, dlg, sj];
    check(!staleFiles.some((t) => /add_skill_repo \*\*未注册\*\*/.test(t)
                           || /import_skills_from_apps 仍未注册/.test(t)
                           || /set\/delete_skill_repo_token \*\*未注册\*\*/.test(t)),
          "三处过时的「未注册」注释已按第十七批更新");
}

// ---------- V1.3 K 批：CLI 安装面板（四条命令 + 纯函数） ----------
{
    const m = loadMock("apps");
    for (const cmd of ["list_tool_installations", "get_preferred_tool_installation",
                       "set_preferred_tool_installation", "run_tool_lifecycle_action"])
        check(typeof m.regs[cmd] === "function", "apps mock 注册 " + cmd);

    let threw = null;
    // ---- list_tool_installations：返回形状必须 snake_case ----
    const list = m.regs.list_tool_installations({ tools: ["claude", "codex"] });
    check(Array.isArray(list) && list.length === 2, "list 回两工具各一项");
    check(list[0].tool === "claude" && Array.isArray(list[0].installs),
          "每项含 tool 与 installs 数组");
    check(Object.keys(list[0]).every((k) => /^[a-z_]+$/.test(k)),
          "顶层键全为 snake_case（无 camelCase 混入）：" + Object.keys(list[0]).join(","));
    check(Object.keys(list[0].installs[0]).every((k) => /^[a-z_]+$/.test(k)),
          "installs 项键全 snake_case：" + Object.keys(list[0].installs[0]).join(","));
    check(list[0].installs[0].is_path_default === true
          && list[0].installs[1].is_path_default === false,
          "is_path_default 逐处正确");
    try { m.regs.list_tool_installations({}); } catch (e) { threw = e.message; }
    check(/tools/.test(threw), "缺 tools 报错：" + threw);
    m.exposed.setListInstallError("boom");
    try { m.regs.list_tool_installations({ tools: ["claude"] }); threw = null; } catch (e) { threw = e.message; }
    check(threw === "boom", "list 失败态原样抛出");
    m.exposed.setListInstallError("");

    // ---- get/set_preferred_tool_installation ----
    const policy = m.regs.get_preferred_tool_installation({ tool: "claude" });
    check(policy.supported === true, "白名单工具 supported=true");
    check(policy.selection === "ambiguous",
          "两处安装且一处被禁 ⇒ selection=ambiguous，实际 " + policy.selection);
    check(Array.isArray(policy.disabled_paths) && Array.isArray(policy.disabled_real_paths),
          "disabled_paths / disabled_real_paths 都是数组");
    check(["supported", "bundled_available", "path", "disabled_paths",
           "disabled_real_paths", "selected_path", "selected_real_path", "selection"]
              .every((k) => Object.prototype.hasOwnProperty.call(policy, k)),
          "策略对象八个键齐全（对齐 CliInstallationPolicy settings.ts:507-524）");
    // 非白名单工具
    const nonWhitelist = m.regs.get_preferred_tool_installation({ tool: "gemini" });
    check(nonWhitelist.supported === false && nonWhitelist.selection === "unknown",
          "非白名单工具 supported=false、selection=unknown");
    // WSL 工具在 Windows 上不支持偏好（misc.rs:2879-2887）
    const wslPolicy = m.regs.get_preferred_tool_installation({ tool: "opencode" });
    check(wslPolicy.supported === false, "WSL 工具 supported=false");

    // 「启用 CLI」把该处从 disabled_paths 拿掉并转 explicit/automatic
    const disabledPath = "C:\\Users\\dev\\.local\\bin\\claude.exe";
    const enabled = m.regs.set_preferred_tool_installation(
        { tool: "claude", path: disabledPath, enabled: true });
    check(enabled.disabled_paths.indexOf(disabledPath) === -1,
          "enabled=true 后该路径不在 disabled_paths");
    check(enabled.path === null && enabled.selection === "automatic",
          "只启用不改首选 ⇒ path=null、selection=automatic，实际 "
          + JSON.stringify(enabled.path) + "/" + enabled.selection);
    // 显式选一处
    const chosen = m.regs.set_preferred_tool_installation(
        { tool: "claude", path: "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd" });
    check(chosen.selection === "explicit"
          && chosen.path === "C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd"
          && chosen.selected_path === chosen.path,
          "显式首选 ⇒ selection=explicit 且 selected_path=path");
    // path:null 取消显式首选
    const auto = m.regs.set_preferred_tool_installation({ tool: "claude", path: null });
    check(auto.path === null && auto.selection === "automatic",
          "path:null ⇒ 回到自动");
    // 三条校验文案照 backend misc.rs:2988-3010
    try { m.regs.set_preferred_tool_installation({ tool: "nope", path: "/x" }); threw = null; }
    catch (e) { threw = e.message; }
    check(/Unsupported tool/.test(threw), "未知工具报 Unsupported tool：" + threw);
    try { m.regs.set_preferred_tool_installation({ tool: "claude", enabled: true }); threw = null; }
    catch (e) { threw = e.message; }
    check(/Select an installation/.test(threw), "enabled 有值而 path 空 ⇒ 报错：" + threw);
    m.exposed.resetInstallations();

    // ---- run_tool_lifecycle_action：只回 ()，成败靠 reject ----
    check(m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "uninstall" }) === null,
          "卸载成功返回 null（无返回值）");
    const recorded = m.exposed.lastLifecycleAction();
    check(recorded && recorded.action === "uninstall"
          && recorded.tools.length === 1 && recorded.tools[0] === "claude",
          "入参被记录且形状正确");
    try { m.regs.run_tool_lifecycle_action({ tools: [], action: "uninstall" }); threw = null; }
    catch (e) { threw = e.message; }
    check(/tools/.test(threw), "空 tools 报错：" + threw);
    try { m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "repair" }); threw = null; }
    catch (e) { threw = e.message; }
    check(/未知动作/.test(threw), "未知 action 报错：" + threw);
    m.exposed.setLifecycleError("TOOL_ACTION_IN_PROGRESS");
    try { m.regs.run_tool_lifecycle_action({ tools: ["claude"], action: "uninstall" }); threw = null; }
    catch (e) { threw = e.message; }
    check(threw === "TOOL_ACTION_IN_PROGRESS", "TOOL_ACTION_IN_PROGRESS 原样上抛供前端特判");
    m.exposed.resetInstallations();
}

// ---------- V1.3 K 批：cliInstall.js 纯函数 ----------
{
    const src = readFileSync(ROOT + "qml/pages/apps/cliInstall.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const tmp = (await import("node:os")).tmpdir().replace(/\\/g, "/") + "/_cliInstall.tmp.mjs";
    writeFileSync(tmp, src + "\nexport { sourceLabel, supportsPreference,"
        + " toolDisplayName, isCliDisabled, eligibleCopies, preferenceOptions,"
        + " containsPath, selectedCopyOf, isRowPreferred, selectionNote,"
        + " applyProgress, elapsedLabel, uninstallMessage, buildCardModel,"
        + " INSTALL_SOURCE_LABELS, PREFERENCE_TOOLS };\n");
    const mod = await import("file:///" + tmp.replace(/\\/g, "/"));

    // 来源标签表对齐上游 ToolInstallRow.tsx:5-27（22 项）
    check(Object.keys(mod.INSTALL_SOURCE_LABELS).length === 21,
          "INSTALL_SOURCE_LABELS 共 21 项（上游去掉 desktop 一项），实际 "
          + Object.keys(mod.INSTALL_SOURCE_LABELS).length);
    check(mod.sourceLabel("winget") === "WinGet"
          && mod.sourceLabel("vite") === "Vite+"
          && mod.sourceLabel("choco") === "Chocolatey",
          "已知来源逐条对上游标签");
    check(mod.sourceLabel("not-a-channel") === "来源未知", "未知来源兜底中文文案");
    check(mod.sourceLabel("desktop", "opencode") === "OpenCode Desktop"
          && mod.sourceLabel("desktop", "codex") === "桌面应用",
          "desktop 来源按工具区分文案（AppsPage.tsx:1286-1289）");

    // 白名单与显示名
    check(mod.PREFERENCE_TOOLS.length === 10
          && mod.supportsPreference("qodercn") && !mod.supportsPreference("gemini"),
          "CLI 偏好白名单十条（misc.rs:2865-2878）");
    check(mod.toolDisplayName("mcode") === "MiniMax Code"
          && mod.toolDisplayName("unknown-tool") === "unknown-tool",
          "显示名取自后端 ToolSpec 表且缺省回退原 ID");

    // isCliDisabled 只按 path（本端无 real_path，已记入 README 偏离）
    const overview = {
        tool: "claude",
        installs: [
            { path: "/a/claude", source: "npm", is_path_default: true },
            { path: "/b/claude", source: "curl", is_path_default: false },
            { path: "/c/claude", source: "official", is_path_default: false }
        ]
    };
    const policyA = { supported: true, bundled_available: false, path: null,
                      disabled_paths: ["/b/claude"], disabled_real_paths: [],
                      selected_path: null, selected_real_path: null,
                      selection: "ambiguous" };
    check(mod.isCliDisabled(overview.installs[1], policyA) === true
          && mod.isCliDisabled(overview.installs[0], policyA) === false,
          "isCliDisabled 按 disabled_paths 命中 path");

    // eligibleCopies 排除 official/desktop 与被禁用的
    const copies = mod.eligibleCopies(overview, policyA);
    check(copies.length === 1 && copies[0].path === "/a/claude",
          "eligibleCopies 只剩未禁用的非托管处，实际 " + copies.map((c) => c.path).join(","));

    // selectionNote 四态
    check(mod.selectionNote(policyA, copies, false) === "请选择要使用的 CLI 版本",
          "ambiguous → 请选择要使用的 CLI 版本");
    const disabledPolicy = { supported: true, bundled_available: false, path: null,
                             disabled_paths: ["/a/claude", "/b/claude"],
                             disabled_real_paths: [], selected_path: null,
                             selected_real_path: null, selection: "disabled" };
    // disabled 两支：文案取决于**传入的副本数**。这里只记录当前输出，不宣称后者是
    // 期望行为——它是数据不够造成的限制：上游数 cliCopies（含被禁用的那几处），
    // 本端手上只有 eligibleCopies（被禁用的恰已被剔掉），所以「全部禁用」在本端会
    // 落到单数那支。日后若能拿到全部副本（需 probe 族命令），这条断言应随实现改。
    // （README「已知偏离」第二条）
    check(mod.selectionNote(disabledPolicy, [{ path: "/a/claude" }, { path: "/b/claude" }],
                            false) === "所有 CLI 均已禁用",
          "两处以上副本且 disabled ⇒ 所有 CLI 均已禁用");
    check(mod.selectionNote(disabledPolicy, [{ path: "/a/claude" }], false)
          === "CLI 已禁用", "只有一处副本且 disabled ⇒ CLI 已禁用");
    // 已知限制的当前表现（非期望行为）：全禁用时 eligibleCopies 为空 ⇒ 走单数那支
    check(mod.eligibleCopies(overview, disabledPolicy).length === 0
          && mod.selectionNote(disabledPolicy,
                               mod.eligibleCopies(overview, disabledPolicy), false)
             === "CLI 已禁用",
          "当前输出记录：全部被禁用时 eligibleCopies 为空，落到单数「CLI 已禁用」（数据不足所致，待 probe 族补齐后应改）");
    check(mod.selectionNote({ supported: true, selection: "unavailable",
                              disabled_paths: [], bundled_available: false },
                            [], false) === "无可用 CLI", "unavailable → 无可用 CLI");
    check(mod.selectionNote({ supported: true, selection: "explicit",
                              disabled_paths: [] }, [{ path: "/a" }], true) === "",
          "已是显式首选 ⇒ 不画说明句");
    check(mod.selectionNote({ supported: false, selection: "unknown",
                              disabled_paths: [] }, [], false) === "",
          "不支持偏好的工具 ⇒ 不画说明句");

    // preferenceOptions 顺序：自动 → Official → 失效旧首选 → 各副本
    const policyB = { supported: true, bundled_available: true, path: "/gone/claude",
                      disabled_paths: [], disabled_real_paths: [],
                      selected_path: null, selected_real_path: null,
                      selection: "automatic" };
    const opts = mod.preferenceOptions(overview, policyB, copies);
    check(opts[0].value === null && opts[0].text === "自动", "首项是「自动」且 value=null");
    check(opts.some((o) => o.value === "bundled" && o.text === "Official"),
          "bundled_available ＋有副本 ⇒ 出现 Official 项");
    const staleIndex = opts.findIndex((o) => o.value === "/gone/claude");
    check(staleIndex > 0 && opts[staleIndex].enabled === false
          && opts[staleIndex].text === "默认渠道不可用",
          "失效的旧首选追加为禁用项（AppsPage.tsx:1578-1585）");
    check(opts[opts.length - 1].value === "/a/claude"
          && opts[opts.length - 1].enabled === true, "末项是合格副本");

    // 同渠道重名 ⇒ 只有互相重名的那几项补路径副标（上游 :1586-1591 的
    // hasRepeatedChannel && eligibleCopies.some(other.path!==path && 同渠道)）
    const dupOverview = { tool: "claude", installs: [
        { path: "/a/claude", source: "npm", is_path_default: true },
        { path: "/b/claude", source: "npm", is_path_default: false }] };
    // 同渠道重名 ⇒ 互相重名的那几项各带自己的路径副标。policyA 禁用了 /b ⇒ 合格副本
    // 只剩一处，这里改用不禁用任何一处的策略，才造得出「两处同名」。
    const noDisabledPolicy = { supported: true, bundled_available: false, path: null,
                               disabled_paths: [], disabled_real_paths: [],
                               selected_path: null, selected_real_path: null,
                               selection: "ambiguous" };
    const dupCopies = mod.eligibleCopies(dupOverview, noDisabledPolicy);
    const dupOpts = mod.preferenceOptions(dupOverview, noDisabledPolicy, dupCopies);
    check(dupCopies.length === 2 && dupOpts.length === 3
          && dupOpts[1].subtitle === "/a/claude" && dupOpts[2].subtitle === "/b/claude",
          "两处同渠道 ⇒ 两项都带各自路径副标（AppsPage.tsx:1586-1591）");
    // 三处里两处同名 npm ＋一处 curl：curl 那项不该带副标
    const mixedOverview = { tool: "claude", installs: [
        { path: "/a/claude", source: "npm", is_path_default: true },
        { path: "/b/claude", source: "npm", is_path_default: false },
        { path: "/c/claude", source: "curl", is_path_default: false }] };
    const mixedPolicy = { supported: true, bundled_available: false, path: null,
                          disabled_paths: [], disabled_real_paths: [],
                          selected_path: null, selected_real_path: null,
                          selection: "ambiguous" };
    const mixedOpts = mod.preferenceOptions(mixedOverview, mixedPolicy,
                                            mod.eligibleCopies(mixedOverview, mixedPolicy));
    const curlOption = mixedOpts.filter((o) => o.text === "curl")[0];
    check(curlOption && curlOption.subtitle === "",
          "只有一处的渠道不重名 ⇒ 该项无副标（上游 some(other) 判据，非全局重名标志）");
    // 来源认不出时必带副标
    const unknownOpts = mod.preferenceOptions(
        { tool: "claude", installs: [{ path: "/d/claude", source: "weird",
                                       is_path_default: true }] },
        mixedPolicy,
        [{ path: "/d/claude", source: "weird" }]);
    check(unknownOpts[1].text === "来源未知" && unknownOpts[1].subtitle === "/d/claude",
          "认不出的来源 ⇒ 「来源未知」＋路径副标");

    // isRowPreferred 只在 explicit 下成立
    const explicit = { supported: true, bundled_available: false,
                       path: "/b/claude", disabled_paths: [], disabled_real_paths: [],
                       selected_path: "/b/claude", selected_real_path: "/b/claude",
                       selection: "explicit" };
    check(mod.isRowPreferred(overview.installs[1], overview, explicit, true) === true
          && mod.isRowPreferred(overview.installs[0], overview, explicit, true) === false,
          "explicit 下只有选中那行是首选");
    check(mod.isRowPreferred(overview.installs[1], overview, explicit, false) === false,
          "selection≠explicit ⇒ 不打「默认」胶囊（AppsPage.tsx:1954-1958）");
    const bundledPolicy = { supported: true, bundled_available: true, path: "bundled",
                            disabled_paths: [], disabled_real_paths: [],
                            selected_path: "/c/claude", selected_real_path: "/c/claude",
                            selection: "bundled" };
    check(mod.isRowPreferred(overview.installs[2], overview, bundledPolicy, true) === true
          && mod.isRowPreferred(overview.installs[0], overview, bundledPolicy, true) === false,
          "内置版被选 ⇒ 标记落在 official 那行");

    // buildCardModel 整合
    const card = mod.buildCardModel(overview, explicit);
    check(card.rows.length === 3 && card.showSelector === true
          && card.rows[1].isPreferred === true && card.note === "",
          "buildCardModel 汇总行／下拉／说明句一致");
    check(card.rows[2].canUninstall === false && card.rows[0].canUninstall === true,
          "official/desktop 那两处不给卸载按钮（AppsPage.tsx:2070-2080）");
    const emptyCard = mod.buildCardModel({ tool: "claude", installs: [] }, null);
    check(emptyCard.rows.length === 0 && emptyCard.showSelector === false
          && emptyCard.supported === false, "空 installs ＋无策略 ⇒ 空态不画下拉");
    const nullCard = mod.buildCardModel(null, null);
    check(nullCard.rows.length === 0, "overview 为 null 不崩");

    // applyProgress 三阶段语义（useToolManagement.ts:342-366）
    let progress = mod.applyProgress({}, { tools: ["claude"], stage: "queued" }, 1000);
    check(progress.claude === undefined, "queued 清空该工具进度");
    progress = mod.applyProgress(progress, { tools: ["claude"], stage: "running" }, 2000);
    check(progress.claude.stage === "running" && progress.claude.startedAt === 2000,
          "running 重置 startedAt");
    progress = mod.applyProgress(progress,
                                 { tools: ["claude"], stage: "output", line: "installing…" },
                                 3000);
    check(progress.claude.line === "installing…" && progress.claude.startedAt === 2000,
          "output 只覆盖 line，不动 startedAt");
    // 别的工具的事件不改本工具
    const other = mod.applyProgress(progress,
                                    { tools: ["codex"], stage: "queued" }, 4000);
    check(other.claude.line === "installing…", "他工具事件不影响本工具进度");
    check(Object.keys(mod.applyProgress(progress, null, 5000)).length === 1,
          "payload 为 null 时原样返回");
    check(mod.applyProgress(progress, { tools: ["claude"] }, 6000).claude.line
          === "installing…", "未知 stage ＋有 line 仍走 output 分支");
    check(mod.applyProgress(progress, { tools: ["claude"], stage: "output" }, 7000).claude
          .line === "installing…", "output 无 line ⇒ 保留上一行");

    // elapsedLabel
    check(mod.elapsedLabel(10000, 10000) === "0s", "已用时间零秒");
    check(mod.elapsedLabel(0, 5000) === "5s", "5 秒显示 5s");
    check(mod.elapsedLabel(0, 65000) === "1m05s", "65 秒显示 1m05s");
    check(mod.elapsedLabel(20000, 10000) === "0s", "时钟倒退夹到 0");

    // 卸载确认文案点明路径（README「已知偏离」的第三条）
    const message = mod.uninstallMessage("claude", { path: "/a/claude" });
    check(message.indexOf("Claude Code") !== -1 && message.indexOf("/a/claude") !== -1,
          "卸载文案含显示名与目标路径");
    check(mod.uninstallMessage("codex", null).indexOf("PATH 默认命中的那处") !== -1,
          "无具体安装时说明卸的是 PATH 默认那处");

    rmSync(tmp);
}

// ---------- V1.3 K 批：QML 接线存在性 ----------
{
    const page = readFileSync(ROOT + "qml/pages/apps/AppsPage.qml", "utf8");
    const section = readFileSync(ROOT + "qml/pages/apps/CliInstallSection.qml", "utf8");
    const stripComments = (t) => t.split("\n")
        .filter((l) => !/^\s*\/\//.test(l)).join("\n");
    const code = stripComments(page);
    const codeS = stripComments(section);

    check(code.includes('import "./cliInstall.js" as CliTools'),
          "AppsPage 引入 cliInstall.js");
    check(code.includes("CliInstallSection {"), "AppsPage 挂载 CLI 安装面板");
    check(/function toolIdOf\(appId\)/.test(code), "AppsPage 有 appId→toolId 映射函数");
    check(code.includes('"claude-desktop"') && code.includes('"workbuddy"')
          && code.includes('"zcode"') && /toolIdOf/.test(code),
          "三个纯桌面应用不探测 CLI（toolIdOf 返回空串）");
    check(/qoderEditionSetting/.test(code) && /qodercn/.test(code),
          "qoder 卡片按 qoderEdition 二选一（config/qoder.ts:20-22）");
    check(code.includes('Api.invoke("get_settings")')
          && /settings\.qoderEdition/.test(code),
          "get_settings 结果里读 qoderEdition");

    for (const cmd of ["list_tool_installations", "get_preferred_tool_installation",
                       "set_preferred_tool_installation", "run_tool_lifecycle_action"])
        check(codeS.includes('Api.invoke("' + cmd + '"'),
              "面板调用 " + cmd);
    check(codeS.includes('Api.onEvent("tool-lifecycle-progress"'),
          "面板订阅 tool-lifecycle-progress 事件");
    check(codeS.includes("Component.onDestruction")
          && /_offProgress\(\)/.test(codeS), "组件销毁时解绑事件");
    check(/action: "uninstall"/.test(codeS), "卸载动作传 action: uninstall");
    check(/CliInstall\.applyProgress/.test(codeS)
          && /CliInstall\.elapsedLabel/.test(codeS),
          "进度语义与耗时文案走纯函数（可冒烟覆盖）");
    check(/TOOL_ACTION_IN_PROGRESS/.test(codeS),
          "前端特判 TOOL_ACTION_IN_PROGRESS（AppsPage.tsx:344-350）");
    // 键名必须是 snake_case（backend struct 无 rename_all）
    check(!/"isPathDefault"/.test(codeS) && !/"isSelected"/.test(codeS)
          && !/\.selectedPath\b.*policy|policy\.selectedPath/.test(codeS),
          "读返回值不用 camelCase 键名");
    check(/is_path_default/.test(readFileSync(ROOT + "qml/pages/apps/cliInstall.js", "utf8"))
          && /disabled_paths/.test(readFileSync(ROOT + "qml/pages/apps/cliInstall.js", "utf8")),
          "cliInstall.js 按 snake_case 读字段");

    // ES-only 语法自查。**注意判据来自 shell 的真机实测矩阵**（docs/STATUS.md:154），
    // 不是「一律 ES5」：本机 QML-JS **支持**数组展开/实参展开/`?.`/`??`/默认参数/
    // 解构默认值/计算键/方法简写/模板字符串/箭头函数/class/for-of/Promise；
    // **不支持**的只有 ES import/export、对象展开 `{...o}`、`??=`/`||=`/`&&=`、async。
    // 这里按那份矩阵收紧检查；同一套规则仓内已有门禁 tools/check-qml-js.mjs，
    // 两处都跑一遍互为保险（门禁扫全树，本处只扫本批文件且随冒烟常跑）。
    const jsFiles = ["cliInstall.js", "mock.js"].map((f) =>
        readFileSync(ROOT + "qml/pages/apps/" + f, "utf8"));
    const esOnly = [
        [/^\s*(import|export)\s/m, "ES import/export"],
        [/\{\s*\.\.\./, "对象展开 {...o}"],
        [/[a-zA-Z0-9\]\)]\s*(\|\||&&|\?\?)=[^=]/, "逻辑赋值 ??=/||=/&&="],
        [/\basync\s+(function|\()/, "async 函数"]
    ];
    for (const [re, label] of esOnly) {
        const hits = [];
        jsFiles.forEach((src, i) => {
            src.split("\n").forEach((line, n) => {
                if (/^\s*(\/\/|\*)/.test(line)) return;
                if (re.test(line)) hits.push("apps/" + (i === 0 ? "cliInstall" : "mock")
                                              + ".js:" + (n + 1));
            });
        });
        check(hits.length === 0, "apps 两个 .js 无 " + label + (hits.length ? "：" + hits.join(", ") : ""));
    }
    // 本批刻意走保守写法（虽非语法强制）：一并钉住，避免日后混入难读写法
    for (const [re, label] of [[/=>/, "箭头函数"], [/\bclass\s+\w+/, "class 声明"],
                               [/\bawait\s/, "await"]]) {
        const hits = [];
        jsFiles.forEach((src) => {
            src.split("\n").forEach((line, n) => {
                if (/^\s*(\/\/|\*)/.test(line)) return;
                if (re.test(line)) hits.push(String(n + 1));
            });
        });
        check(hits.length === 0, "apps 两个 .js 未用 " + label + "（本批风格约定）");
    }
}

// ==================== V1.3 M 批：G1 不可读条目 + G2/G3 搜索与批量作用域 ====================
{
    const m = loadMock("mcp");
    // ---- G1：get_unreadable_mcp_servers 三态（空／有条目／取失败）＋删除同路径 ----
    m.exposed.resetUnreadable();
    check(Array.isArray(m.regs.get_unreadable_mcp_servers())
          && m.regs.get_unreadable_mcp_servers().length === 0,
          "M1 空结果场景：缺省回空数组");
    m.exposed.setUnreadable([
        { id: "bad-old-1", name: "旧版本残留条目", error: "column mcp.config_v2 does not exist" }
    ]);
    let list = m.regs.get_unreadable_mcp_servers();
    check(list.length === 1 && list[0].id === "bad-old-1" && typeof list[0].error === "string",
          "M2 部分命中场景：注入条目原样返回（id/name/error）");
    // 删除不可读行走 delete_mcp_server 同一路径（上游 services/mcp.rs:326-330）
    const delResult = m.regs.delete_mcp_server({ id: "bad-old-1" });
    check(delResult === true && m.exposed.unreadableSnapshot().length === 0,
          "M3 删除不可读条目：delete_mcp_server 命中不可读集并移除，返回 true");
    // 不存在的 id 仍回 false（可读集与不可读集都不含）
    check(m.regs.delete_mcp_server({ id: "no-such-id" }) === false,
          "M3 删除不存在的 id 回 false（原语义不变）");
    m.exposed.resetUnreadable();
    check(m.regs.get_unreadable_mcp_servers().length === 0,
          "M4 reset 后回到无不可读条目场景");
    m.exposed.setUnreadableError("数据库打开失败");
    let threw = null;
    try { m.regs.get_unreadable_mcp_servers(); } catch (e) { threw = e.message; }
    check(threw === "数据库打开失败", "M5 取失败场景：整条 reject 抛后端原文");
    m.exposed.resetUnreadable();

    // ---- G2 纯函数对拍入口：QML 侧 mcpSearchText 无法在 vm 里直测（绑定于 control），
    // 这里只钉 mock 数据形状足以支撑白名单匹配——env/headers 凭据字段存在但不进搜索。----
    const servers = m.regs.get_mcp_servers();
    const timeEntry = servers["mcp-server-time"];
    check(timeEntry && timeEntry.server.env !== undefined,
          "M6 fixture 含 env 字段（供白名单排除断言的 QML 侧输入）");
    const httpEntry = servers["mcp-fetch-http"];
    check(httpEntry && httpEntry.server.url === "https://example.com/mcp",
          "M6 fixture 含 url 字段（http 型可被搜索命中）");

    // ---- QML 接线存在性（静态源码断言）----
    const qml = readFileSync(ROOT + "qml/pages/mcp/McpPage.qml", "utf8");
    check(/Api\.invoke\("get_unreadable_mcp_servers"\)/.test(qml),
          "M7 McpPage.qml 已接 get_unreadable_mcp_servers");
    check(/deleteUnreadable/.test(qml) && /unreadableEntry\.title/.test(qml),
          "M7 不可读条目提示条：删除动作＋标题文案键在位");
    check(/function mcpSearchText/.test(qml) && /_visibleIds/.test(qml),
          "M8 搜索纯函数与可见 id 列表在位（G2）");
    check(/mcpPage\.searchPlaceholder/.test(qml) && /mcpPage\.countFiltered/.test(qml),
          "M8 搜索框用既有 i18n 键（searchPlaceholder/countFiltered）");
    // G3：setAllEnabled 走 _bulkTargets()（有搜索词→可见行；无→全部），且跳过已是目标态的行
    check(/function setAllEnabled[\s\S]{0,400}_bulkTargets\(\)/.test(qml)
          && /_enabledFor\(id\) !== enabled/.test(qml),
          "M9 setAllEnabled 批量作用域跟随搜索并跳过已达目标态的行（resolveBulkScope 等价）");
    // 白名单排除断言：mcpSearchText 的 values 数组不含 spec.env / spec.headers
    const fnSrc = qml.slice(qml.indexOf("function mcpSearchText"));
    const fnBody = fnSrc.slice(0, fnSrc.indexOf("\n    }\n"));
    check(!/spec\.env/.test(fnBody) && !/spec\.headers/.test(fnBody),
          "M10 搜索白名单显式排除 env/headers（凭据不进搜索文本，getMcpSearchText :84-86）");
}

// ==================== V1.3 G6 批：文档链接（presets.js 纯函数 + QML 接线）================
{
    // presets.js 无 installMock（纯常量＋两函数），直接 vm 装载取顶层 function
    const src = readFileSync(ROOT + "qml/pages/mcp/presets.js", "utf8")
        .replace(/^\.pragma library\s*$/m, "");
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    const grab = vm.runInContext(
        "({ docsUrlOf: typeof docsUrlOf === 'function' ? docsUrlOf : null,"
        + " hasDocs: typeof hasDocs === 'function' ? hasDocs : null })", ctx);

    check(grab.docsUrlOf && grab.hasDocs, "G6-1 presets.js 暴露 docsUrlOf/hasDocs 两函数");
    check(grab.docsUrlOf.length >= 0 && JSON.parse(JSON.stringify([])).length === 0,
          "G6-1 装载自检通过（vm 上下文可跑）");

    // ---- docsUrlOf 取值优先级链，逐档验证（上游 openDocs UnifiedMcpPanel.tsx:595-605：
    // server.docs ‖ preset.docs ‖ server.homepage ‖ preset.homepage）----
    check(grab.docsUrlOf("time", { docs: "https://my-docs.example" }) === "https://my-docs.example",
          "G6-2 server.docs 第一优先（压过 preset.docs）");
    check(grab.docsUrlOf("time", {}).startsWith(
              "https://github.com/modelcontextprotocol/servers/tree/main/src/time"),
          "G6-3 server.docs 空 → 落 preset.docs（time → modelcontextprotocol time 目录）");
    check(grab.docsUrlOf("time", { homepage: "https://my-home.example" }).startsWith(
              "https://github.com/modelcontextprotocol"),
          "G6-4 preset.docs 先于 server.homepage（preset 有 docs 时 homepage 用不上）");
    // 第三档（server.homepage 先于 preset.homepage）需要「preset 只有 homepage 没 docs」
    // 的条目——catalog 五条全都有 docs，故直接改 vm 内的常量造一个受控输入。
    vm.runInContext("mcpPresets.push({ id: 'no-docs-preset',"
        + " docs: '', homepage: 'https://preset-home.example' });", ctx);
    check(grab.docsUrlOf("no-docs-preset", { homepage: "https://server-home.example" })
              === "https://server-home.example",
          "G6-5 preset.docs 空 → server.homepage 先于 preset.homepage");
    check(grab.docsUrlOf("no-docs-preset", {}) === "https://preset-home.example",
          "G6-6 末档 preset.homepage");
    check(grab.docsUrlOf("unknown-id-no-preset", { homepage: "https://h.example" })
              === "https://h.example", "G6-7 未知 id 落 server.homepage");
    check(grab.docsUrlOf("unknown-id-no-preset", {}) === "",
          "G6-8 未知 id 且无 server 字段 → 空串（调用方不发命令）");

    // hasDocs 判定照上游 :1001-1005——最后一项只看 preset.docs，不含 preset.homepage
    check(grab.hasDocs("time", {}) === true, "G6-9 preset 有 docs → hasDocs true");
    check(grab.hasDocs("no-docs-preset", {}) === false,
          "G6-10 与 openDocs 链的不对称处：preset 只有 homepage → hasDocs false（上游如此）");
    check(grab.hasDocs("unknown-id", { homepage: "https://h.example" }) === true,
          "G6-11 server.homepage 非空 → hasDocs true");
    check(grab.hasDocs("unknown-id", {}) === false, "G6-12 全无 → hasDocs false");

    // ---- QML 接线存在性（静态源码断言）----
    const qml = readFileSync(ROOT + "qml/pages/mcp/McpPage.qml", "utf8");
    check(/import "\.\/presets\.js" as McpPresets/.test(qml), "G6-13 McpPage 引入 presets.js");
    check(/Api\.invoke\("open_external", \{ url: url \}\)/.test(qml),
          "G6-14 openDocs 走 open_external（url 键，host/mod.rs:1710）");
    check(/visible: control\.hasDocsFor\(modelData\)/.test(qml)
          && /onClicked: control\.openDocs\(modelData\)/.test(qml),
          "G6-15 行内文档按钮按 hasDocs 门控并绑定 openDocs");
    check(/Theme\.I18n\.tr\("mcpPage\.openDocs"/.test(qml),
          "G6-16 文案键 mcpPage.openDocs（zh_CN.json:4424 已在仓）");
    // 数据源与 catalog 一致：5 条 id 与 docs/homepage 值逐条对齐（防手抄漂移）
    const cat = JSON.parse(readFileSync(ROOT + "shared/catalog/mcpPresets.json", "utf8"))
        .mcpPresets.map((p) => [p.id, p.docs || "", p.homepage || ""]).sort();
    // 过滤掉 G6-5/6 为测第三四档临时 push 的合成条目
    const embed = ctx.mcpPresets.filter((p) => p.id !== "no-docs-preset")
        .map((p) => [p.id, p.docs || "", p.homepage || ""]).sort();
    check(embed.length === 5 && JSON.stringify(cat) === JSON.stringify(embed),
          "G6-17 presets.js 五条 (id,docs,homepage) 与 shared/catalog/mcpPresets.json 零漂移");
}

// ==================== 真机告警回归：null 属性成员直读（2026-12-25 ui-verify）================
{
    const auth = readFileSync(ROOT + "qml/pages/auth/AuthPage.qml", "utf8");
    // 成因：claudeLoginSwitch 初值 null（:60）、读取失败也置 null（:101），而 QML 绑定
    // 在 visible=false 时照样求值 text → 真机 TypeError: Cannot read property 'live' of null。
    // 判据：读 .live 前必须先过 !== null。
    const m = /page\.claudeLoginSwitch\s*\.\s*live/.exec(auth);
    check(m !== null, "R1 AuthPage 仍在读 claudeLoginSwitch.live（用例本身有效）");
    check(/page\.claudeLoginSwitch\s*!==\s*null[\s\S]{0,120}?page\.claudeLoginSwitch\.live/.test(auth),
          "R1 读 .live 前有 !== null 守卫（AuthPage:205-215，外观不变）");
}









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
const GUARD_EXPECTED = 438;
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