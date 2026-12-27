.pragma library

// Apps 页 CLI 安装面板的纯函数部分（V1.3 K 批）。可被 node 冒烟直接 import 测试，
// 不依赖 QML 运行时。语法约束：只准用 ES5（var / function / 字符串拼接）——qmllint
// 不检查被 import 的 .js，展开运算符、??、||= 之类会到运行期才炸（2026-12-25 shell
// 在 exportMarkdown.js 修过同类问题）。
//
// 数据来源与出处（逐条核对上游，非猜测）：
//   list_tool_installations → ToolInstallationOverview[]，字段 snake_case
//     （backend commands/misc.rs:2824-2832 ToolInstallationOverview、
//      tool_discovery.rs:2982-2988 ToolInstallLocation，两个 struct 都**没有**
//      rename_all ⇒ 序列化键就是 Rust 字段名原样：tool / installs / path /
//      source / is_path_default / is_wsl / desktop_installed）。
//     上游同名同形：src/lib/api/settings.ts:562-574。
//   get/set_preferred_tool_installation → PreferredToolInstallation，同样 snake_case
//     （commands/misc.rs:2902-2912；selection 枚举自带 rename_all="snake_case"，
//      :2889-2900 ⇒ 值为 automatic/explicit/bundled/unavailable/disabled/ambiguous/unknown）。
//     上游同名同形：settings.ts:507-524 CliInstallationPolicy。
//   行内容与动作 ← src/components/apps/AppsPage.tsx:1927-2085（安装行渲染）。
//   首选下拉条件 ← AppsPage.tsx:1302-1320、:1545-1607。
//   进度文案 ← AppsPage.tsx:1686-1700 ＋ useToolManagement.ts:265-276。

/** 安装来源 → 显示标签（上游 components/settings/ToolInstallRow.tsx:5-27 逐条对应） */
var INSTALL_SOURCE_LABELS = {
    official: "Official",
    homebrew: "Homebrew",
    npm: "npm",
    curl: "curl",
    powershell: "PowerShell",
    nix: "Nix",
    nvm: "nvm",
    volta: "Volta",
    fnm: "fnm",
    mise: "mise",
    bun: "Bun",
    pnpm: "pnpm",
    yarn: "Yarn",
    vite: "Vite+",
    scoop: "Scoop",
    winget: "WinGet",
    choco: "Chocolatey",
    macports: "MacPorts",
    msi: "MSI",
    pip: "pip",
    wsl: "WSL"
};

/** 未知来源的兜底文案（上游 ToolInstallRow.tsx:64 的 installSourceUnknown） */
var SOURCE_UNKNOWN = "来源未知";

/** Desktop / 官方自带的两处来源在上游另有专属文案（AppsPage.tsx:1290-1298） */
function sourceLabel(source, tool) {
    var key = String(source === undefined || source === null ? "" : source);
    if (key === "desktop") return (tool === "opencode" || tool === "dsh")
                                 ? toolDisplayName(tool) + " Desktop"
                                 : "桌面应用";
    if (Object.prototype.hasOwnProperty.call(INSTALL_SOURCE_LABELS, key))
        return INSTALL_SOURCE_LABELS[key];
    return SOURCE_UNKNOWN;
}

/**
 * Desktop / 官方自带的那两处不给升级与卸载，也不出现在「使用版本」里。
 * 上游用 `managedDesktop`（AppsPage.tsx:1319-1325、:1962-1965）判这件事，其中
 * `isDesktopManagedTool` 还要看 get_settings 的 opencode/dsh 配置；本批只按来源判
 * ——**偏离已记入 README**。
 */
function isManagedSource(source) {
    var key = String(source === undefined || source === null ? "" : source);
    return key === "official" || key === "desktop";
}

/** CLI 偏好白名单（backend commands/misc.rs:2865-2878 tool_uses_cli_preference） */
var PREFERENCE_TOOLS = ["claude", "codex", "grok", "opencode", "openclaw",
                        "pi", "mcode", "agy", "qoder", "qodercn"];

function supportsPreference(tool) {
    return PREFERENCE_TOOLS.indexOf(String(tool)) !== -1;
}

/** 工具显示名（上游 appSpecs / TOOL_NAMES 的展示名，backend misc.rs:275-312 同源） */
var TOOL_DISPLAY_NAMES = {
    claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", grok: "Grok Build",
    opencode: "OpenCode", openclaw: "OpenClaw", hermes: "Hermes", pi: "Pi",
    mcode: "MiniMax Code", kimi: "Kimi Code", dsh: "DeepSeek Harness",
    agy: "Antigravity CLI", omp: "Oh My Pi", copilot: "GitHub Copilot CLI",
    codebuddy: "CodeBuddy CLI", qoder: "Qoder CLI", qodercn: "Qoder CLI CN"
};

function toolDisplayName(tool) {
    var name = TOOL_DISPLAY_NAMES[String(tool)];
    return name === undefined ? String(tool) : name;
}

/**
 * 这一处安装是否被禁用（上游 isCliDisabled，AppsPage.tsx:1302-1308）。
 * **偏离**：上游还比对 `real_path`（软链真身），而 list_tool_installations 只回
 * path/source/is_path_default，没有 real_path（tool_discovery.rs:2983-2988）⇒ 本端
 * 只能按 path 比对 disabled_paths，用真身禁用的情形检测不到。
 */
function isCliDisabled(install, policy) {
    if (!install || !policy) return false;
    var disabled = Array.isArray(policy.disabled_paths) ? policy.disabled_paths : [];
    return disabled.indexOf(String(install.path)) !== -1;
}

/**
 * 可以出现在「使用版本」下拉里的副本（上游 eligibleCopies，AppsPage.tsx:1309-1311）：
 * 排除 official/desktop 两处来源，再排除未启用与跑不起来的。
 * **偏离**：上游过滤条件是 `install.runnable`，那是 probe 族才有的字段；
 * list_tool_installations 没有 runnable ⇒ 本端拿不到，无法据此剔除跑不起来的那处，
 * 故只按 source 与禁用态过滤。差异已记入 README「已知偏离」。
 */
function eligibleCopies(overview, policy) {
    var installs = (overview && Array.isArray(overview.installs)) ? overview.installs : [];
    var out = [];
    for (var i = 0; i < installs.length; ++i) {
        var install = installs[i];
        if (!install) continue;
        if (install.source === "official" || install.source === "desktop") continue;
        if (isCliDisabled(install, policy)) continue;
        out.push(install);
    }
    return out;
}

/**
 * 「使用版本」下拉的选项表。顺序照上游 AppsPage.tsx:1565-1600：
 *   ① 「自动」（value 为 null ⇒ 回传 path: null 取消显式首选）
 *   ② bundled_available 且有合格副本时，一项 Official（value "bundled"，后端
 *      BUNDLED_CLI_PREFERENCE，commands/tool_process.rs:244）。**偏离**：上游条件是
 *      `bundledAvailable && cliCopies.length > 0`（:1546-1548），其中 bundledAvailable
 *      还要 desktop 存在（:1312）；本端没有桌面版探测（那要 get_*_desktop_status），
 *      故只按后半个条件画——只在确实有 CLI 副本需要选择时给这个选项。
 *   ③ 已存的显式首选若不在合格列表里，追加一项禁用态的「默认渠道不可用」
 *      （上游 :1578-1585）
 *   ④ 各合格副本。副标的条件逐条对应上游 :1586-1591：来源认不出，或本渠道与
 *      **另一处不同路径**的副本重名（不是「任意重名」——三处里两处同名 npm 加一处
 *      curl 时，那处 npm 仍不显示副标）。
 * @returns [{ value, text, subtitle, enabled }]
 */
function preferenceOptions(overview, policy, copies) {
    var options = [{ value: null, text: "自动", subtitle: "", enabled: true }];
    var tool = overview ? String(overview.tool) : "";
    var policyPath = (policy && policy.path) ? String(policy.path) : "";
    if (policy && policy.bundled_available === true && copies.length > 0)
        options.push({ value: "bundled", text: "Official", subtitle: "", enabled: true });

    // ③ 失效的旧首选
    if (policyPath !== "" && policyPath !== "bundled" && !containsPath(copies, policyPath))
        options.push({ value: policyPath, text: "默认渠道不可用", subtitle: policyPath,
                       enabled: false });

    for (var k = 0; k < copies.length; ++k) {
        var copy = copies[k];
        var channel = sourceLabel(copy.source, tool);
        var repeatedWithOther = false;
        for (var o = 0; o < copies.length; ++o)
            if (o !== k && String(copies[o].path) !== String(copy.path)
                && sourceLabel(copies[o].source, tool) === channel) {
                repeatedWithOther = true;
                break;
            }
        var showSubtitle = (channel === SOURCE_UNKNOWN) || repeatedWithOther;
        options.push({ value: String(copy.path), text: channel,
                       subtitle: showSubtitle ? String(copy.path) : "", enabled: true });
    }
    return options;
}

function containsPath(list, wanted) {
    for (var i = 0; i < list.length; ++i)
        if (String(list[i].path) === String(wanted)) return true;
    return false;
}

/**
 * 当前生效的那处安装（用于给行打「默认」标记）。
 * 上游 selectedCopy ＝ 先按 selected_path 命中，再退到 selected_real_path
 * （AppsPage.tsx:1281-1289）；本端 overview 无 real_path ⇒ 第二段匹配不到，只走第一段。
 */
function selectedCopyOf(overview, policy) {
    if (!policy || !policy.selected_path) return null;
    var installs = (overview && Array.isArray(overview.installs)) ? overview.installs : [];
    for (var i = 0; i < installs.length; ++i)
        if (installs[i] && String(installs[i].path) === String(policy.selected_path))
            return installs[i];
    return null;
}

/**
 * 是否给某一行打「默认」胶囊（上游 isPreferred，AppsPage.tsx:1954-1958）：
 * 必须 selection==="explicit"，且要么选中处是官方自带、要么就是这一行。
 */
function isRowPreferred(install, overview, policy, explicitSelection) {
    if (!explicitSelection) return false;
    if (!install) return false;
    var usingBundled = (policy && policy.selection === "bundled")
                    || (explicitSelection && policy && String(policy.path) === "bundled");
    if (usingBundled) return install.source === "official";
    var selected = selectedCopyOf(overview, policy);
    return Boolean(selected) && String(selected.path) === String(install.path);
}

/**
 * 下拉框下面那句说明（上游 selectionMessage，AppsPage.tsx:1501-1526）。
 * 两道门先过：policy.supported、且不是已是显式首选；再按 selection 分支。
 * **已知限制（数据不足所致，非期望行为）**：上游 disabled 那支数的是 `cliCopies`
 * （全部非托管副本），本端只有 eligibleCopies（被禁用的那几处恰恰被剔掉）⇒ 单处
 * 安装全禁用时只显示「CLI 已禁用」而非「所有 CLI 均已禁用」。补齐需要能拿到全部副本
 * （probe 族命令），届时应改这里。详见 README「已知偏离」第 2 条。
 * 上游 automatic 那支要算「渠道名」（要版本探测），本端不给文案——显式首选用行上的
 * 「默认」胶囊表达，自动命中由 selectedPath 体现。
 * @returns string（空串＝不画）
 */
function selectionNote(policy, copies, explicitSelection) {
    if (!policy || policy.supported !== true || explicitSelection) return "";
    switch (String(policy.selection)) {
        case "disabled":
            return copies.length > 1 ? "所有 CLI 均已禁用" : "CLI 已禁用";
        case "ambiguous":   return "请选择要使用的 CLI 版本";
        case "unavailable": return "无可用 CLI";
        case "automatic":
        case "bundled":
        case "explicit":    return "";
        default:            return "无法确定使用的 CLI";
    }
}

/**
 * 把 tool-lifecycle-progress 事件的 payload 折进每个工具的进度表。
 * 语义照上游 applyToolProgressEvent（useToolManagement.ts:342-366）：
 *   stage "queued"  → 清空该工具进度并置 {stage:"queued"}（前面还有别的写入在跑）
 *   stage "running" → 重置为 {stage:"running", startedAt: now}（丢掉上一行的输出）
 *   stage "output"  → 已在 running 时只覆盖 line；不在 running 则忽略
 * @param prev {tool -> progress} 现有进度表
 * @param payload {tools: string[], stage: string, line?: string}
 * @param nowMs number 由调用方传入，便于测试确定性
 */
function applyProgress(prev, payload, nowMs) {
    var next = {};
    for (var key in prev) if (Object.prototype.hasOwnProperty.call(prev, key))
        next[key] = prev[key];
    if (!payload || !Array.isArray(payload.tools)) return next;
    var stage = String(payload.stage || "");
    var line = (payload.line === undefined || payload.line === null) ? "" : String(payload.line);
    for (var t = 0; t < payload.tools.length; ++t) {
        var tool = String(payload.tools[t]);
        var current = next[tool];
        if (stage === "queued") {
            delete next[tool];
        } else if (stage === "running") {
            next[tool] = { stage: "running", startedAt: Number(nowMs) || 0 };
        } else if (line !== "") {
            if (current && current.stage === "running")
                next[tool] = { stage: "running", startedAt: current.startedAt, line: line };
        }
    }
    return next;
}

/** 「已用时间」文案（上游 ElapsedTime，AppsPage.tsx:1694；秒级，不足一分钟只显示秒） */
function elapsedLabel(startedAtMs, nowMs) {
    var seconds = Math.floor((Number(nowMs) - Number(startedAtMs)) / 1000);
    if (!(seconds >= 0)) seconds = 0;
    var minutes = Math.floor(seconds / 60);
    var rest = seconds % 60;
    if (minutes <= 0) return rest + "s";
    return minutes + "m" + (rest < 10 ? "0" : "") + rest + "s";
}

/**
 * 卸载确认框的正文（上游 ToolUninstallConfirmDialog.tsx:118-123 的标题＋提示合成一句：
 * 本端 Components.ConfirmDialog 只有单条 message）。
 * **偏离**：上游会先调 prepare_tool_uninstall 逐处给候选与预览；本批不做（需那条
 * 未注册命令），故直接卸 PATH 默认命中的那一处，并在文案里点明——见 README。
 */
function uninstallMessage(tool, install) {
    var name = toolDisplayName(tool);
    var where = (install && install.path) ? String(install.path) : "PATH 默认命中的那处";
    return "卸载 " + name + "：" + where + "\n配置与会话数据会保留，其他安装不受影响。";
}

/**
 * 组装一个工具卡片的视图数据（纯函数，冒烟可直接断言）。
 * @param overview ToolInstallationOverview（list_tool_installations 的一项）
 * @param policy   PreferredToolInstallation（get_preferred_tool_installation 的返回）
 * @returns { rows: [...], options: [...], note: string, busyEnabled: bool }
 *          rows[i] = { path, source, sourceLabel, isDefault, isPreferred, isDisabled,
 *                      canUninstall }
 */
function buildCardModel(overview, policy) {
    var installs = (overview && Array.isArray(overview.installs)) ? overview.installs : [];
    var supported = Boolean(policy && policy.supported === true);
    var copies = eligibleCopies(overview, policy);
    var explicit = Boolean(policy && policy.selection === "explicit");
    var selected = selectedCopyOf(overview, policy);

    var rows = [];
    for (var i = 0; i < installs.length; ++i) {
        var install = installs[i];
        if (!install) continue;
        rows.push({
            path: String(install.path),
            source: String(install.source === undefined || install.source === null
                              ? "" : install.source),
            sourceLabel: sourceLabel(install.source, overview ? overview.tool : ""),
            isDefault: install.is_path_default === true,
            isPreferred: isRowPreferred(install, overview, policy, explicit),
            isDisabled: isCliDisabled(install, policy),
            // 桌面/官方自带的两处不给卸载（上游 managedDesktop，AppsPage.tsx:1962-1965、
            // :2070-2080 的动作区整块跳过）
            canUninstall: install.source !== "official" && install.source !== "desktop"
        });
    }

    // 下拉框的显示条件（上游 versionSelector，AppsPage.tsx:1545-1551）
    var showSelector = supported && policy
                    && (String(policy.path || "") !== "" || copies.length > 1
                        || (policy.bundled_available === true && copies.length > 0));

    return {
        rows: rows,
        options: showSelector ? preferenceOptions(overview, policy, copies) : [],
        showSelector: showSelector,
        note: selectionNote(policy, copies, explicit),
        selectedPath: selected ? String(selected.path) : "",
        supported: supported
    };
}
// ==================== V1.3 K2 批：版本探测与升级／卸载确认（纯函数）====================
// 新增三条命令的返回结构键名全部 snake_case（backend 三个 struct 均无 rename_all，
// 已逐条核对；出处见 README「第二十批」节引用的 INVENTORY 说明）：
//   get_tool_versions → ToolVersion[]（misc.rs:152-171）
//     { name, version, latest_version, error, installed_but_broken,
//       desktop_installation?, desktop_managed, env_type, wsl_distro,
//       update_blocked_by_node?:{required,current}, manual_update_only }
//   get_tool_installation_updates → ToolInstallationUpdate[]（misc.rs:593-601）
//     { installation, real_path, package_version, latest_version,
//       update_blocked_by_node?, plan? }
//   prepare_tool_uninstall → ToolUninstallCandidate[]（misc.rs:553-561）
//     **#[serde(flatten)] install** ⇒ 序列化后摊平，QML 拿不到 install 包裹层，
//     ToolInstallation 的字段直接出现在候选对象顶层；外加 plan? / unavailable_reason? /
//     reinstalled_by_updater。

/** 是否已有更新可用。上游 isUpdateAvailable(version, latest)：两者都有且不相等。
 *  照 AppsPage.tsx:1329 hasNewVersion 的用法（version 为 null＝没装成功，不算有更新）。 */
function hasUpdate(version, latestVersion) {
    if (typeof version !== "string" || version === "") return false;
    if (typeof latestVersion !== "string" || latestVersion === "") return false;
    return version !== latestVersion;
}

/** `--version` 报错或装了却跑不起来时的提示文案选择（上游 AppsPage.tsx:1339-1341 broken）。
 *  installed_but_broken=true ⇒ 「已安装但无法运行」；否则只是取版本失败，不打扰用户。 */
function versionStateMessage(record) {
    if (!record) return "";
    if (record.installed_but_broken === true)
        return { key: "settings.toolActionInstalledNotRunnable", vars: {} };
    // error 存在但 installed_but_broken=false：探测失败本身不是错误状态，静默
    return { key: "", vars: {} };
}

/** Node 版本不够时的提示（上游 appsPage.updateNeedsNode，AppsPage.tsx:2016-2022）。
 *  gap = { required, current }；latestVersion 是被挡的那个新版本号。 */
function nodeGapMessage(gap, latestVersion) {
    if (!gap) return { key: "", vars: {} };
    return {
        key: "appsPage.updateNeedsNode",
        vars: { version: String(latestVersion === undefined || latestVersion === null
                                     ? "" : latestVersion),
                required: String(gap.required === undefined || gap.required === null
                                 ? "" : gap.required),
                current: String(gap.current === undefined || gap.current === null
                                ? "" : gap.current) }
    };
}

/**
 * 把 get_tool_installation_updates 的返回整理成「可升级的那几处」。
 * 上游判据（AppsPage.tsx:1329-1337 ＋ useToolManagement.ts:2109-2120）：
 *   · latest_version 与 package_version 不同才算有更新；
 *   · update_blocked_by_node 非空 ⇒ 有更新但被 Node 挡住，不给升级按钮、只给提示。
 *
 * **plan 与「是否要确认」在本函数里是两件独立的事**（2026-12-25 返工修正）：
 * 上游 useToolManagement.ts:2109-2120 里 plan 只是「收集起来待会儿带过去」，
 * 而要不要弹确认框由 :2102-2104 的 needsConfirmation 决定，其来源是
 * **report.needs_confirmation**（get_tool_installation_reports 的字段，见
 * needsConfirmationOf），与本函数无关。故这里只输出 updates，不再自行推断
 * needsConfirmation——早先版本在这里用「有没有 plan」代替，导致「单处安装且已有
 * 升级计划」这种情况多弹一次确认框。
 *
 * @returns { updates: [{ path, source, packageVersion, latestVersion, plan,
 *                        blockedByNode }] }
 */
function buildUpdateModel(updates) {
    var list = Array.isArray(updates) ? updates : [];
    var out = [];
    for (var i = 0; i < list.length; ++i) {
        var item = list[i];
        if (!item) continue;
        var inst = item.installation || {};
        var pkg = (item.package_version === undefined || item.package_version === null)
                  ? "" : String(item.package_version);
        var latest = (item.latest_version === undefined || item.latest_version === null)
                     ? "" : String(item.latest_version);
        if (!hasUpdate(pkg, latest)) continue;             // 已最新
        out.push({
            path: String(inst.path === undefined || inst.path === null ? "" : inst.path),
            source: String(inst.source === undefined || inst.source === null
                           ? "" : inst.source),
            packageVersion: pkg,
            latestVersion: latest,
            plan: (item.plan && typeof item.plan === "object") ? item.plan : null,
            blockedByNode: (item.update_blocked_by_node
                            && typeof item.update_blocked_by_node === "object")
                           ? item.update_blocked_by_node : null
        });
    }
    return { updates: out };
}

/**
 * 「这次升级要不要弹确认框」——照上游 useToolManagement.ts:2102-2104：
 *   needsConfirmation = selectedPreviews.length > 0
 *                       || eligibleReports.some(({needs_confirmation}) => …)
 * 其中 eligibleReports 是 :2097-2101 过滤后的报告集：**排除 unmanaged**，且只保留
 * 本次要动的工具。本面板一工具一卡、selectedPreviews 等价于用户在确认框里的选择
 * （不点确认就不往下走），故第二项恒为 false，触发条件就是那一条报告的
 * needs_confirmation 本身。
 *
 * @param reports ToolInstallationReport[]（get_tool_installation_reports 的返回）
 * @param tool    本卡片对应的工具名
 * @returns { needsConfirmation: bool, report: object|null, unmanaged: bool }
 *          unmanaged=true 表示这个工具的默认安装认不出渠道 → 上游 runnableTools
 *          会把它滤掉（:2086-2092），即根本不该给它升级入口。
 */
function needsConfirmationOf(reports, tool) {
    var list = Array.isArray(reports) ? reports : [];
    var report = null;
    for (var i = 0; i < list.length; ++i) {
        if (list[i] && list[i].tool === tool) { report = list[i]; break; }
    }
    if (!report) return { needsConfirmation: false, report: null, unmanaged: false };
    if (report.unmanaged === true)
        return { needsConfirmation: false, report: report, unmanaged: true };
    return { needsConfirmation: report.needs_confirmation === true,
             report: report, unmanaged: false };
}

/**
 * prepare_tool_uninstall 的候选整理。flatten 后字段在顶层，故直接读候选自身。
 * 上游 ToolUninstallConfirmDialog 只列出**能自动卸载**的候选（plan 非空且
 * unavailable_reason 为空），其余显示为「需手动卸载」并禁用选择。
 * @returns { selectable: [...], manualOnly: [...] }
 */
function buildUninstallCandidates(candidates) {
    var list = Array.isArray(candidates) ? candidates : [];
    var selectable = [];
    var manualOnly = [];
    for (var i = 0; i < list.length; ++i) {
        var c = list[i];
        if (!c) continue;
        var row = {
            path: String(c.path === undefined || c.path === null ? "" : c.path),
            source: String(c.source === undefined || c.source === null ? "" : c.source),
            sourceLabel: sourceLabel(c.source, c.tool),
            isDefault: c.is_path_default === true,
            plan: (c.plan && typeof c.plan === "object") ? c.plan : null,
            unavailableReason: (typeof c.unavailable_reason === "string"
                                && c.unavailable_reason !== "")
                               ? c.unavailable_reason : "",
            reinstalledByUpdater: c.reinstalled_by_updater === true
        };
        if (row.plan !== null && row.unavailableReason === "") selectable.push(row);
        else manualOnly.push(row);
    }
    return { selectable: selectable, manualOnly: manualOnly };
}

/** 升级确认弹窗的正文明细（一行一处安装：路径 ＋ 从 x.y.z 到 a.b.c）。 */
function upgradeDetailLines(model) {
    var lines = [];
    var list = (model && Array.isArray(model.updates)) ? model.updates : [];
    for (var i = 0; i < list.length; ++i) {
        var u = list[i];
        lines.push(u.path + "：" + u.packageVersion + " → " + u.latestVersion);
    }
    return lines;
}
