.pragma library

// Skills 页 mock：仅当无 backend 上下文时由 api.js 使用（见 docs/CONTRACT.md §3）。
// 命令名/入参照抄上游 src/lib/api/skills.ts（v3.10.0+ 统一结构 API）：
//   get_installed_skills     → invoke("get_installed_skills")                 → InstalledSkill[]
//   toggle_skill_app         → invoke("toggle_skill_app", { id, app, enabled })
//   uninstall_skill_unified  → invoke("uninstall_skill_unified", { id })     → SkillUninstallResult
//   refresh_local_skill_metadata → invoke("refresh_local_skill_metadata")
//   install_skill_unified        → invoke("install_skill_unified", { skill, currentApp })
//                                  → InstalledSkill（backend host/args.rs:286-292
//                                    InstallSkillUnifiedArgs { skill: DiscoverableSkill,
//                                    #[serde(rename="currentApp")] current_app }）
//   get_skill_repos              → invoke("get_skill_repos")                 → SkillRepo[]
//   get_skill_backups            → invoke("get_skill_backups")               → SkillBackupEntry[]
//   get_skills_migration_result  → invoke("get_skills_migration_result")     → {count,error?} | null
//     （host/mod.rs:510-512 reg_sync!；一次性取走语义 init_status.rs:96-103 take——
//      第二次调用返回 null。App 级消费：App.qml checkSkillsMigration 三分支 toast。）
//   restore_skill_backup         → invoke(..., { backupId, currentApp })     → InstalledSkill
//     （host/mod.rs:841-844 → args.rs:588-593 camelCase；语义：从备份恢复文件并把
//      currentApp 启用位写回 → 返回恢复后的 InstalledSkill）
//   delete_skill_backup          → invoke(..., { backupId })                 → bool
//     （host/mod.rs:837-840 → args.rs:581-585；语义：删备份目录，成功 true）
//     （backend host/mod.rs:560 reg_sync!；entry 形状 services/skill.rs:372-379
//      serde camelCase：{backupId, backupPath, createdAt(Unix 秒), skill: InstalledSkill}。
//      配套 restore/delete 两命令未注册，页面对话框为只读列表。）
// DiscoverableSkill 字段对照 backend/src/services/skill.rs:89-113：
//   name/description/directory/repoOwner/repoName/repoBranch 为必填 String，
//   readmeUrl 是 Option，repoHost 有 serde default（github.com）。
// InstalledSkill/SkillApps 字段对照 skills.ts:24-71（必填键 claude/codex/gemini/
// opencode/openclaw/hermes/pi；其余可选）。
// 真实 backend 未注册这些命令时报「未注册的命令: xxx」属预期——页面走错误 Toast。

var _mockReady = false;

var _skills = [
    {
        id: "anthropics_skills_webapp-testing",
        name: "webapp-testing",
        description: "用 Playwright 对本地 web 应用做交互测试",
        directory: "webapp-testing",
        repoHost: "",
        repoOwner: "anthropics",
        repoName: "skills",
        apps: { claude: true, codex: false, gemini: true, opencode: false, openclaw: false, hermes: false, pi: false },
        installedAt: 1733025600000,
        updatedAt: 1733025600000
    },
    {
        id: "obra_superpowers_brainstorming",
        name: "brainstorming",
        description: "",
        directory: "brainstorming",
        repoOwner: "obra",
        repoName: "superpowers",
        apps: { claude: false, codex: true, gemini: false, opencode: false, openclaw: false, hermes: false, pi: false },
        installedAt: 1733112000000,
        updatedAt: 1733112000000
    },
    // 第 3 条（2026-12-27 矩阵对位验证）：**无目录**行——「查看目录」按钮走
    // enabled:false＋opacity:0 恒占位路径，验证行尾区定宽后矩阵起点不随
    // directory 有无漂移（指挥官 2026-12-27 要求三行形态齐测）。
    {
        id: "test_no_directory_skill",
        name: "no-directory-skill",
        description: "",
        directory: "",
        repoHost: "",
        repoOwner: "test-owner",
        repoName: "test-repo",
        apps: { claude: true, codex: true, gemini: false, opencode: true, openclaw: false, hermes: false, pi: false },
        installedAt: 1733198400000,
        updatedAt: 1733198400000
    }
];

// SkillBackupEntry fixture（createdAt 为 Unix 秒，对齐 service list_backups 语义）
var _skillBackups = [
    {
        backupId: "bk_20261101_001",
        backupPath: "~/.cc-switch/backups/webapp-testing/bk_20261101_001",
        createdAt: 1761984000,
        skill: {
            id: "anthropics_skills_webapp-testing",
            name: "webapp-testing",
            description: "用 Playwright 对本地 web 应用做交互测试",
            directory: "webapp-testing",
            repoOwner: "anthropics",
            repoName: "skills",
            apps: { claude: true, codex: false, gemini: true, opencode: false, openclaw: false, hermes: false, pi: false },
            installedAt: 1733025600000,
            updatedAt: 1733025600000
        }
    }
];

// Skills SSOT 迁移结果 fixture（take 一次后归 null，镜像后端一次性语义）
var _skillsMigrationResult = { count: 3 };
var _skillsMigrationTaken = false;

function installMock(Api) {
    Api.registerMock("get_installed_skills", function () {
        return JSON.parse(JSON.stringify(_skills));
    });
    Api.registerMock("toggle_skill_app", function (args) {
        for (var i = 0; i < _skills.length; ++i) {
            if (_skills[i].id === (args && args.id)) {
                if (!_skills[i].apps) _skills[i].apps = {};
                _skills[i].apps[args.app] = !!args.enabled;
                return null;
            }
        }
        throw new Error("toggle_skill_app：未知 id " + (args && args.id));
    });
    Api.registerMock("uninstall_skill_unified", function (args) {
        var id = args && args.id;
        for (var i = 0; i < _skills.length; ++i) {
            if (_skills[i].id === id) {
                _skills.splice(i, 1);
                // SkillUninstallResult（skills.ts:72-76）：字段全部可选。
                return {};
            }
        }
        return {};
    });
    Api.registerMock("install_skill_unified", installUnified);
    Api.registerMock("get_skill_repos", listRepos);
    Api.registerMock("get_skills_migration_result", function () {
        if (_skillsMigrationTaken) return null;
        _skillsMigrationTaken = true;
        return JSON.parse(JSON.stringify(_skillsMigrationResult));
    });
    Api.registerMock("get_skill_backups", function () {
        return JSON.parse(JSON.stringify(_skillBackups));
    });
    Api.registerMock("delete_skill_backup", function (args) {
        var id = args && args.backupId;
        if (typeof id !== "string" || id === "")
            throw new Error("delete_skill_backup 缺少 backupId");
        var idx = -1;
        for (var i = 0; i < _skillBackups.length; ++i)
            if (_skillBackups[i].backupId === id) { idx = i; break; }
        if (idx < 0) throw new Error("delete_skill_backup：备份不存在 " + id);
        _skillBackups.splice(idx, 1);
        return true;
    });
    Api.registerMock("restore_skill_backup", function (args) {
        var id = args && args.backupId;
        var app = args && args.currentApp;
        if (typeof id !== "string" || id === "")
            throw new Error("restore_skill_backup 缺少 backupId");
        if (typeof app !== "string" || app === "")
            throw new Error("restore_skill_backup 缺少 currentApp");
        var entry = null;
        for (var i = 0; i < _skillBackups.length; ++i)
            if (_skillBackups[i].backupId === id) { entry = _skillBackups[i]; break; }
        if (!entry) throw new Error("restore_skill_backup：备份不存在 " + id);
        // 镜像 service 语义：恢复后该 skill 在 currentApp 启用（其余应用不动）。
        var restored = JSON.parse(JSON.stringify(entry.skill));
        if (!restored.apps) restored.apps = {};
        restored.apps[app] = true;
        return restored;
    });
    Api.registerMock("refresh_local_skill_metadata", function () {
        return null;
    });

    // V1.3 能力 B/C（INVENTORY「V1.3 HostOps 能力扩展契约」）：
    // get_cc_switch_skills_dir → 纯字符串（skill.rs:243-245，host/mod.rs:1124）；
    // open_cc_switch_skills_dir → bool，失败报"创建目录失败"/宿主错误
    // （skill.rs:249-258，host/mod.rs:1121-1123）。
    Api.registerMock("get_cc_switch_skills_dir", function () {
        return "~/.cc-switch/skills";
    });
    Api.registerMock("open_cc_switch_skills_dir", function () {
        return true;
    });

    // ---- V1.3 A 批：从 ZIP 安装（README「V1.3 A 批接入方案」）----
    // open_zip_file_dialog → string|null（import_export.rs:126-136：filter zip/skill，
    // 取消返回 null）。install_skills_from_zip → ZipInstallResult
    // （services/skill.rs:276-290 camelCase：{installed, skipped[{directory,existingId,existingName}]}）。
    // 状态变量与切换函数在文件末尾「V1.3 A 批测试钩子」区（模块级，供冒烟脚本取用）。
    Api.registerMock("open_zip_file_dialog", function () {
        if (_zipDialogError !== "") throw new Error(_zipDialogError);
        return _zipDialogOutcome;   // null = 用户取消
    });
    Api.registerMock("install_skills_from_zip", function (args) {
        var filePath = args && args.filePath;
        var currentApp = args && args.currentApp;
        if (typeof filePath !== "string" || filePath === "")
            throw new Error("install_skills_from_zip 缺少 filePath");
        if (typeof currentApp !== "string" || currentApp === "")
            throw new Error("install_skills_from_zip 缺少 currentApp");
        if (_zipInstallQueue.length > 0) {
            var next = _zipInstallQueue.shift();
            if (next instanceof Error || Object.prototype.toString.call(next) === "[object Error]")
                throw next;
            return JSON.parse(JSON.stringify(next));
        }
        return _defaultZipResult();
    });

    // search_skills_sh { query, limit, offset } → SkillsShSearchResult
    // （上游 lib/api/skills.ts:186-190；条目字段 skills.ts:174-183）。
    // mock 给两条固定结果（offset 非 0 时返回空页，模拟翻页到底）。
    Api.registerMock("search_skills_sh", function (args) {
        var q = (args && args.query) || "";
        var offset = (args && args.offset) || 0;
        if (q.length < 2) throw new Error("query 至少两个字符");
        if (offset > 0) return { skills: [], totalCount: 2, query: q };
        return {
            query: q,
            totalCount: 2,
            skills: [
                { key: "acme/repo-a/dir-a", name: "Repo A Skill", directory: "dir-a",
                  repoOwner: "acme", repoName: "repo-a", repoBranch: "main", installs: 128 },
                { key: "acme/repo-b/dir-b", name: "Repo B Skill", directory: "dir-b",
                  repoOwner: "acme", repoName: "repo-b", repoBranch: "main", installs: 7 }
            ]
        };
    });

    // ---- V1.3 F 批：仓库管理三条 ＋ open_external ----
    // add_skill_repo { repo }：**真实 backend 未注册**（commands/skill.rs:289-302 有
    // 实现、Tauri lib.rs:1872 挂了、host/mod.rs reg! 缺失）——mock 按后端语义模拟：
    // normalize host（trim+lowercase）→ validate（owner/name 非空、branch 非空）→
    // INSERT OR REPLACE（同 owner+name 覆盖，service db.save_skill_repo）。失败态由
    // setAddRepoError 注入。
    Api.registerMock("add_skill_repo", function (args) {
        var repo = args && args.repo;
        if (!repo || typeof repo !== "object")
            throw new Error("add_skill_repo 缺少 repo");
        var owner = String(repo.owner || "").trim();
        var name = String(repo.name || "").trim();
        var branch = String(repo.branch || "").trim();
        if (owner === "" || name === "")
            throw new Error("仓库缺少 owner/name");
        if (branch === "")
            throw new Error("仓库缺少 branch");
        if (_addRepoError !== "") throw new Error(_addRepoError);
        var host = (repo.host ? String(repo.host) : "github.com").trim().toLowerCase();
        for (var i = 0; i < _repos.length; ++i) {
            if (_repos[i].owner === owner && _repos[i].name === name) {
                _repos[i] = { host: host, owner: owner, name: name,
                              branch: branch, enabled: repo.enabled !== false };
                return true;
            }
        }
        _repos.push({ host: host, owner: owner, name: name,
                      branch: branch, enabled: repo.enabled !== false });
        return true;
    });

    // remove_skill_repo { owner, name } → bool（host/mod.rs:716-719；不存在时
    // db.delete_skill_repo 的语义按真后端返回 false 或报错——此处对齐 commands 层：
    // 删掉即 true，找不到抛错。失败态由 setRemoveRepoError 注入。）
    Api.registerMock("remove_skill_repo", function (args) {
        var owner = args && args.owner;
        var name = args && args.name;
        if (typeof owner !== "string" || owner === "" || typeof name !== "string" || name === "")
            throw new Error("remove_skill_repo 缺参（owner/name）");
        if (_removeRepoError !== "") throw new Error(_removeRepoError);
        for (var i = 0; i < _repos.length; ++i) {
            if (_repos[i].owner === owner && _repos[i].name === name) {
                _repos.splice(i, 1);
                return true;
            }
        }
        throw new Error("仓库不存在: " + owner + "/" + name);
    });

    // get_skill_repo_tokens（无参）→ RepoTokenList{ hosts, secureStorage }
    // （backend services/skill_repo_tokens.rs:52-57 camelCase）。失败态注入。
    Api.registerMock("get_skill_repo_tokens", function () {
        if (_repoTokensError !== "") throw new Error(_repoTokensError);
        return JSON.parse(JSON.stringify(_repoTokens));
    });

    // set_skill_repo_token { host, token } → string（规范化后的主机名）
    // （commands/skill.rs:337-347 / 上游 skills.ts:356；**真实 backend 未注册**
    // reg!，mock 按语义模拟：normalize＋写清单）。delete_skill_repo_token { host }
    // → string（skill.rs:351-360 同）。条目不存在时 delete 也成功（后端语义：
    // SecretBackend.delete「条目不存在也算成功」，skill_repo_tokens.rs:47）。
    Api.registerMock("set_skill_repo_token", function (args) {
        var host = args && args.host;
        var token = args && args.token;
        if (typeof host !== "string" || host === "" || typeof token !== "string" || token === "")
            throw new Error("set_skill_repo_token 缺参（host/token）");
        if (_setTokenError !== "") throw new Error(_setTokenError);
        var normalized = String(host).toLowerCase().trim();
        if (_repoTokens.hosts.indexOf(normalized) < 0) _repoTokens.hosts.push(normalized);
        return normalized;
    });
    Api.registerMock("delete_skill_repo_token", function (args) {
        var host = args && args.host;
        if (typeof host !== "string" || host === "")
            throw new Error("delete_skill_repo_token 缺参 host");
        if (_deleteTokenError !== "") throw new Error(_deleteTokenError);
        var normalized = String(host).toLowerCase().trim();
        var at = _repoTokens.hosts.indexOf(normalized);
        if (at >= 0) _repoTokens.hosts.splice(at, 1);
        return normalized;
    });

    // scan_unmanaged_skills（无参）→ UnmanagedSkill[]
    // （backend app_config.rs:183-197 camelCase：{directory,name,description?,foundIn,path}，
    // description skip_serializing_if None）。上游消费点 handleOpenImport
    // （UnifiedSkillsPanel.tsx:721-735）：空结果 toast noUnmanagedFound，否则开导入
    // 对话框——本端 import_skills_from_apps **未注册**（lib.rs:1859 挂了、reg! 缺失），
    // 故只接扫描+计数提示，导入链待注册后补（README「未接项」）。
    // discover_available_skills { forceRefresh? } → SkillDiscoveryResult{skills,failures}
    // （commands/skill.rs:157-168；SkillDiscoveryResult camelCase
    // services/skill.rs:258-263——skills: DiscoverableSkill[]、failures:
    // SkillRepoFailure{owner,name,branch,error}。**真实 backend host/mod.rs 未注册
    // reg!**（本批核实时仍未落），mock 按语义模拟：按当前 _repos 生成发现条目＋
    // 注入失败记录（setDiscoverFailures）供 addRepo 的 failure toast 分支冒烟。
    Api.registerMock("discover_available_skills", function (args) {
        if (_discoverError !== "") throw new Error(_discoverError);
        var skills = [];
        for (var i = 0; i < _repos.length; ++i) {
            var r = _repos[i];
            if (r.enabled === false) continue;
            skills.push({
                key: r.owner + "/" + r.name + ":demo",
                name: r.name + "-demo-skill",
                description: "仓库 " + r.owner + "/" + r.name + " 的示例技能",
                directory: "demo-" + r.name,
                repoHost: r.host, repoOwner: r.owner, repoName: r.name,
                repoBranch: r.branch || "main"
            });
        }
        return { skills: skills, failures: JSON.parse(JSON.stringify(_discoverFailures)) };
    });

    // import_skills_from_apps { imports: [{directory, apps}] } → InstalledSkill[]
    // （commands/skill.rs:142-151；ImportSkillSelection camelCase services/skill.rs:446-452，
    // apps serde default。**真实 backend host/mod.rs 未注册 reg!**）。mock 语义：
    // 对每个 directory 造一条 InstalledSkill（directory/apps 按提交值），已存在的同
    // directory 条目覆盖（mergeImportedSkills 的 id 覆盖语义等价）；空数组返回 []。
    // 失败态 setImportError 注入。
    Api.registerMock("import_skills_from_apps", function (args) {
        var imports = args && args.imports;
        if (!Array.isArray(imports))
            throw new Error("import_skills_from_apps 缺参 imports");
        if (_importError !== "") throw new Error(_importError);
        var now = Date.now();
        var out = [];
        for (var i = 0; i < imports.length; ++i) {
            var it = imports[i];
            var directory = String(it.directory || "");
            if (directory === "") throw new Error("import 条目缺 directory");
            var installed = {
                id: "imported_" + directory,
                name: directory,
                description: "",
                directory: directory,
                repoHost: "", repoOwner: "", repoName: "", repoBranch: "",
                apps: (it.apps && typeof it.apps === "object") ? it.apps : {},
                installedAt: now, updatedAt: now
            };
            for (var j = 0; j < _skills.length; ++j) {
                if (_skills[j].directory === directory) { _skills[j] = installed; break; }
            }
            // 无同目录条目则追加（真后端 import_from_apps 对未管理目录是复制入库）
            if (!_skills.some(function (s) { return s.directory === directory; }))
                _skills.push(installed);
            out.push(installed);
        }
        return JSON.parse(JSON.stringify(out));
    });

    // discover_repo_skills { owner, name } → SkillDiscoveryResult（单仓版；
    // commands/skill.rs:173-187——仓库不存在或停用返回空结果不报错）。
    // addRepo 写库后的单仓发现走这条（useSkills.ts:499-508）。
    Api.registerMock("discover_repo_skills", function (args) {
        if (_discoverError !== "") throw new Error(_discoverError);
        var owner = args && args.owner;
        var name = args && args.name;
        for (var i = 0; i < _repos.length; ++i) {
            var r = _repos[i];
            if (r.owner === owner && r.name === name) {
                if (r.enabled === false)
                    return { skills: [], failures: [] };   // 停用仓库＝空结果
                return {
                    skills: [{
                        key: owner + "/" + name + ":demo",
                        name: name + "-demo-skill",
                        description: "仓库 " + owner + "/" + name + " 的示例技能",
                        directory: "demo-" + name,
                        repoHost: r.host, repoOwner: owner, repoName: name,
                        repoBranch: r.branch || "main"
                    }],
                    failures: JSON.parse(JSON.stringify(_discoverFailures))
                };
            }
        }
        return { skills: [], failures: [] };   // 仓库不存在（上游 :183-185）
    });

    Api.registerMock("scan_unmanaged_skills", function () {
        if (_scanUnmanagedError !== "") throw new Error(_scanUnmanagedError);
        return JSON.parse(JSON.stringify(_unmanagedSkills));
    });

    // open_external { url|path } → true（reg_sync host/mod.rs:1616-1625）。
    // mock：记入调用表供断言；_openExternalError 注入失败。
    Api.registerMock("open_external", function (args) {
        var url = (args && (args.url !== undefined ? args.url : args.path)) || "";
        if (url === "") throw new Error("缺少参数 url/path");
        if (_openExternalError !== "") throw new Error(_openExternalError);
        _openExternalCalls.push(String(url));
        return true;
    });
}

// 页面加载时调用一次（幂等）。真实 backend 存在时注册的 handler 闲置不影响真调用。
function ensureRegistered(Api) {
    if (_mockReady) return;
    _mockReady = true;
    try { installMock(Api); } catch (e) { /* api.js 未提供 registerMock 时静默 */ }
}


// ==================== 安装（Phase 7） ====================
// DiscoverableSkill fixture：上游这些行来自「发现」列表（discover_available_skills
// → SkillDiscoveryResult.skills），但后端 host/mod.rs **没有注册**该命令
// （commands/skill.rs:158 有实现、host 无 reg!），真实进程里页面拿不到这些行。
// 此处用固定样本让安装链路可在无 backend 下自测。
var _discoverable = [
    {
        name: "pdf",
        description: "读写与拆分 PDF",
        directory: "pdf",
        readmeUrl: "https://github.com/anthropics/skills/tree/main/pdf",
        repoHost: "github.com",
        repoOwner: "anthropics",
        repoName: "skills",
        repoBranch: "main"
    },
    {
        name: "tdd",
        description: "测试驱动开发工作流",
        directory: "tdd",
        readmeUrl: null,
        repoHost: "github.com",
        repoOwner: "obra",
        repoName: "superpowers",
        repoBranch: "main"
    }
];

var _repos = [
    { host: "github.com", owner: "anthropics", name: "skills", branch: "main", enabled: true },
    { host: "github.com", owner: "obra", name: "superpowers", branch: "main", enabled: true }
];

function listDiscoverable() {
    return JSON.parse(JSON.stringify(_discoverable));
}

function listRepos(_args) {
    return JSON.parse(JSON.stringify(_repos));
}

// service.install(db, skill, current_app) 的等价语义：按 DiscoverableSkill 造一条
// InstalledSkill，currentApp 置真其余置假；同 directory 已存在视为失败（目录占用）。
// id 取 "owner/name:directory"（DiscoverableSkill.key 的同款构成规则，skill.rs:90）。
function installUnified(args) {
    var a = args || {};
    var skill = a.skill;
    var currentApp = a.currentApp;
    if (!skill || !skill.directory)
        throw new Error("install_skill_unified 缺少 skill.directory");
    for (var i = 0; i < _skills.length; ++i) {
        if (_skills[i].directory === skill.directory)
            throw new Error("目录已被占用：" + skill.directory);
    }
    var apps = { claude: false, codex: false, gemini: false, opencode: false,
                 openclaw: false, hermes: false, pi: false };
    if (currentApp) apps[currentApp] = true;
    var now = Date.now();
    var installed = {
        id: (skill.repoOwner || "") + "_" + (skill.repoName || "") + "_" + skill.directory,
        name: skill.name,
        description: skill.description || "",
        directory: skill.directory,
        repoHost: skill.repoHost || "",
        repoOwner: skill.repoOwner || "",
        repoName: skill.repoName || "",
        repoBranch: skill.repoBranch || "",
        apps: apps,
        installedAt: now,
        updatedAt: now
    };
    _skills.push(installed);
    return JSON.parse(JSON.stringify(installed));
}


// ==================== V1.3 A 批测试钩子 ====================
// 从 ZIP 安装的三态切换。运行期页面只调命令、不碰这些函数；冒烟脚本经 vm
// 上下文取用来验证 选文件/取消/对话框失败 与 全成/部分跳过/空 ZIP/抛错。
var _zipDialogOutcome = "C:\\Users\\test\\Downloads\\skills-pack.zip";
var _zipDialogError = "";
var _zipInstallQueue = [];

function _defaultZipResult() {
    return { installed: [{ id: "zip_demo_skill", name: "zip-demo", directory: "zip-demo",
                           description: "", apps: {}, installedAt: Date.now(), updatedAt: Date.now() }],
             skipped: [] };
}
function setZipDialogOutcome(value) { _zipDialogOutcome = value; _zipDialogError = ""; }
function setZipDialogError(message) { _zipDialogError = message || ""; }
function pushZipInstallOutcome(resultOrError) { _zipInstallQueue.push(resultOrError); }

// ==================== V1.3 F 批测试钩子（仓库管理三条＋open_external）====================
// setAddRepoError / setRemoveRepoError / setRepoTokensError / setOpenExternalError：
// 各命令失败态注入（""＝正常）。repos 复位用 resetRepos()。
var _addRepoError = "";
var _removeRepoError = "";
var _repoTokensError = "";
var _openExternalError = "";
var _openExternalCalls = [];
var _repoTokens = { hosts: ["gitlab.example.com"], secureStorage: true };

function setAddRepoError(message) { _addRepoError = message || ""; }
function setRemoveRepoError(message) { _removeRepoError = message || ""; }
function setRepoTokensError(message) { _repoTokensError = message || ""; }
function setOpenExternalError(message) { _openExternalError = message || ""; }
function openExternalCalls() { return _openExternalCalls.slice(); }
function resetOpenExternalCalls() { _openExternalCalls.length = 0; }
function reposSnapshot() { return JSON.parse(JSON.stringify(_repos)); }
function resetRepos() {
    _addRepoError = ""; _removeRepoError = "";
    _openExternalCalls.length = 0;
    _repos = [
        { host: "github.com", owner: "anthropics", name: "skills", branch: "main", enabled: true },
        { host: "github.com", owner: "obra", name: "superpowers", branch: "main", enabled: true }
    ];
}

// ---- V1.3 F 批补充钩子（token 写入两条 + scan_unmanaged_skills）----
var _discoverError = "";
var _discoverFailures = [];   // SkillRepoFailure[] 注入（{owner,name,branch,error}）
var _importError = "";
function setDiscoverError(message) { _discoverError = message || ""; }
function setDiscoverFailures(list) { _discoverFailures = Array.isArray(list) ? list : []; }
function setImportError(message) { _importError = message || ""; }
var _setTokenError = "";
var _deleteTokenError = "";
var _scanUnmanagedError = "";
// UnmanagedSkill fixture（app_config.rs:183-197；description 为 None 的条目验证
// skip_serializing_if 形状——无该键）。
var _unmanagedSkills = [
    { directory: "legacy-pdf-tools", name: "Legacy PDF Tools",
      foundIn: ["claude"], path: "~/.claude/skills/legacy-pdf-tools" },
    { directory: "team-review", name: "Team Review", description: "评审工作流",
      foundIn: ["claude", "codex"], path: "~/.claude/skills/team-review" }
];
function setSetTokenError(message) { _setTokenError = message || ""; }
function setDeleteTokenError(message) { _deleteTokenError = message || ""; }
function setScanUnmanagedError(message) { _scanUnmanagedError = message || ""; }
