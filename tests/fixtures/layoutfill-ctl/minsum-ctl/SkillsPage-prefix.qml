// SkillsPage — 技能管理页（Phase 3C）。
//
// 数据契约（命令名/入参照抄上游 src/lib/api/skills.ts v3.10.0+ 统一结构 API）：
//   Api.invoke("get_installed_skills")                     → InstalledSkill[]
//   Api.invoke("toggle_skill_app", { id, app, enabled })   → void
//   Api.invoke("uninstall_skill_unified", { id })          → SkillUninstallResult
//   Api.invoke("refresh_local_skill_metadata")             → void（刷新按钮）
//   Api.invoke("install_skill_unified", { skill, currentApp })
//                                          → InstalledSkill（安装对话框）
//   Api.invoke("get_skill_repos")                         → SkillRepo[]
//   Api.invoke("get_skill_backups")                       → SkillBackupEntry[]
//   Api.invoke("restore_skill_backup", { backupId, currentApp }) → InstalledSkill
//   Api.invoke("delete_skill_backup", { backupId })       → bool
//     （三命令均已注册：host/mod.rs:560/:837-840/:841-844；对话框确认/刷新流程
//     对齐上游 UnifiedSkillsPanel.tsx:844-911，见 SkillRestoreDialog.qml 头注释）
//     backend host/args.rs:286-292 InstallSkillUnifiedArgs { skill: DiscoverableSkill,
//     #[serde(rename="currentApp")] current_app: String }。DiscoverableSkill 字段见
//     services/skill.rs:89-113。**阻塞点**：这些行上游来自 discover_available_skills
//     （SkillDiscoveryResult.skills），而该命令在 backend host/mod.rs 未注册——页面只能
//     让用户逐字段填写或由已配置仓库推导，详见 README「安装入口」节。
// InstalledSkill/SkillApps 字段对照 skills.ts:24-71；apps 为「每技能 × 每应用」
// 矩阵，本页以 claude/codex/gemini 三个主应用 tab 过滤（与 McpPage 同款简化，
// 数据层不失真）。选中行展示名称/描述/仓库来源/目录与启用应用摘要；「查看内容」
// 为 open_skill_dir（directory 键）——上游该命令打开资源管理器，非页面内渲染；
// 该命令已在真实 backend 注册（backend/src/host/mod.rs:349 reg_sync!），失败时
// 错误 Toast 呈现。
//
// 错误态：任何命令 reject（含真实 backend「未注册的命令: xxx」）→ 错误 Toast
// （标题=命令名，正文=后端消息），页面不崩、保留列表；刷新按钮可重试。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme
import "./mock.js" as Mock

Item {
    id: control

    // ==================== Internal State ====================
    property var _skills: null           // InstalledSkill[]；null=未加载
    property int _selectedIndex: -1
    property bool _loading: false
    property string _appFilter: "claude"
    readonly property var _appTabs: ["claude", "codex", "gemini"]
    readonly property var _notify: Components.Toast {}

    // ==================== Functions ====================
    function _errorText(error) {
        return String(error && error.message ? error.message : error)
    }

    function load() {
        _loading = true
        Api.invoke("get_installed_skills").then(function (result) {
            _skills = Array.isArray(result) ? result : []
            if (_selectedIndex >= _skills.length) _selectedIndex = _skills.length - 1
            _loading = false
        }).catch(function (error) {
            _loading = false
            _notify.show("get_installed_skills", _errorText(error), "error")
        })
    }

    function refresh() {
        Api.invoke("refresh_local_skill_metadata").then(function () { load() })
            .catch(function (error) {
                _notify.show("refresh_local_skill_metadata", _errorText(error), "warning")
                load()
            })
    }

    function _enabledFor(skill, app) {
        return !!(skill && skill.apps && skill.apps[app])
    }

    function toggleSkill(id, app, enabled) {
        Api.invoke("toggle_skill_app", { id: id, app: app, enabled: enabled })
            .then(function () { load() })
            .catch(function (error) {
                _notify.show("toggle_skill_app", _errorText(error), "error")
                load()
            })
    }

    function uninstall(id) {
        Api.invoke("uninstall_skill_unified", { id: id }).then(function () {
            _notify.show(Theme.I18n.tr("common.delete", "删除"), "", "info")
            load()
        }).catch(function (error) {
            _notify.show("uninstall_skill_unified", _errorText(error), "error")
        })
    }

    // ---- skills.sh 公共目录搜索（V1.2）----
    // 上游 lib/api/skills.ts:321-329 searchSkillsSh(query, limit, offset)
    //   → SkillsShSearchResult { skills: SkillsShDiscoverableSkill[], totalCount, query }
    //     （结果类型 skills.ts:186-190；条目 skills.ts:174-183：
    //       key/name/directory/repoOwner/repoName/repoBranch/installs/readmeUrl?）。
    // 交互照 hooks/useSkills.ts:692-703：query 长度 ≥2 才发、分页 SKILLSSH_PAGE_SIZE=20
    // （components/skills/SkillsPage.tsx:68）、按 key 去重累积多页（:258-283）。
    property string _sshQuery: ""
    property bool _sshSearching: false
    property string _sshError: ""
    property var _sshResults: []        // 累积去重后的条目
    readonly property int _sshPageSize: 20

    function searchSkillsSh(resetOffset) {
        var q = _sshQuery.trim()
        if (q.length < 2) {
            _sshError = q === "" ? "" : "至少输入两个字符"
            return
        }
        _sshSearching = true
        _sshError = ""
        var offset = resetOffset ? 0 : (_sshResults.length)
        Api.invoke("search_skills_sh", { query: q, limit: _sshPageSize, offset: offset })
            .then(function (result) {
                _sshSearching = false
                var items = (result && Array.isArray(result.skills)) ? result.skills : []
                if (resetOffset) _sshResults = []
                // 按 key 去重后追加（上游 accumulated useMemo 同语义）
                var seen = {}
                for (var i = 0; i < _sshResults.length; ++i) seen[_sshResults[i].key] = true
                var merged = _sshResults.slice()
                for (var j = 0; j < items.length; ++j) {
                    if (!seen[items[j].key]) { seen[items[j].key] = true; merged.push(items[j]) }
                }
                _sshResults = merged
            })
            .catch(function (error) {
                _sshSearching = false
                _sshError = _errorText(error)
            })
    }

    // ==================== 安装（Phase 7） ====================
    property var _installTarget: null       // 待安装的 DiscoverableSkill（打开对话框时填）
    property bool _installing: false

    // 上游 useSkillInstallTargets：后端只收一个应用 → 先装到第一个、再逐个 toggle 启用其余。
    // 本页 targets 只有当前 appFilter 一个（没有多应用勾选 UI），故等价于单次调用。
    function requestInstall(skill) {
        control._installTarget = skill
        installDialog.openFor(skill, control._appFilter)
    }

    function doInstall(skill, currentApp) {
        control._installing = true
        Api.invoke("install_skill_unified", { skill: skill, currentApp: currentApp })
            .then(function () {
                control._installing = false
                // fmt 做 {{var}} 替换（页面既有约定），不手拼 replace
                _notify.show(Theme.I18n.fmt("skillsPage.toast.installed", {
                                  name: skill.name || "", apps: currentApp }), "", "success")
                control.load()
            })
            .catch(function (error) {
                control._installing = false
                _notify.show("install_skill_unified", _errorText(error), "error")
            })
    }

    // ==================== 备份恢复（get_skill_backups，只读） ====================
    property bool _backupsLoading: false
    property bool _restoreBusy: false
    property bool _deleteBusy: false

    on_RestoreBusyChanged: if (restoreDialog) restoreDialog._restoring = _restoreBusy
    on_DeleteBusyChanged: if (restoreDialog) restoreDialog._deleting = _deleteBusy

    function requestRestore() {
        control._backupsLoading = true
        Api.invoke("get_skill_backups").then(function (result) {
            control._backupsLoading = false
            restoreDialog.openFor(Array.isArray(result) ? result : [])
        }).catch(function (error) {
            // 上游 :836-841：refetch 失败 → 不开对话框 + 错误 toast
            control._backupsLoading = false
            _notify.show("get_skill_backups", _errorText(error), "error")
        })
    }

    // 恢复：restore_skill_backup{backupId,currentApp}→InstalledSkill；成功关框+toast
    // （name 取返回值 installed.name，对齐上游 :850-856）；失败 toast(failed)。
    function doRestoreBackup(backupId) {
        control._restoreBusy = true
        Api.invoke("restore_skill_backup", {
            backupId: backupId, currentApp: control._appFilter
        }).then(function (installed) {
            control._restoreBusy = false
            restoreDialog.close()
            _notify.show(Theme.I18n.fmt("skills.restoreFromBackup.success",
                            { name: installed && installed.name ? installed.name : "" }),
                         "", "success")
            control.load()
        }).catch(function (error) {
            control._restoreBusy = false
            _notify.show(Theme.I18n.tr("skills.restoreFromBackup.failed", "从备份恢复失败"),
                         _errorText(error), "error")
        })
    }

    // 删除：对齐上游 confirmDeleteBackup :868-911 —— 删除调用与重拉各自独立 try：
    // 重拉失败不把已完成的删除误报为失败；删除失败但重拉显示条目已不在 → 也关确认。
    function doDeleteBackup(backupId, name) {
        control._deleteBusy = true
        var deleteError = null
        Api.invoke("delete_skill_backup", { backupId: backupId })
            .then(function () { return { ok: true } })
            .catch(function (error) { return { ok: false, error: error } })
            .then(function (outcome) {
                // 无论成败都显式重拉（上游 :878-881：remove_dir_all 可能部分完成）。
                return Api.invoke("get_skill_backups")
                    .then(function (list) { return { outcome: outcome, list: list } })
                    .catch(function () { return { outcome: outcome, list: null } })
            })
            .then(function (result) {
                control._deleteBusy = false
                var gone = result.list !== null
                    && !result.list.some(function (e) {
                        return e && e.backupId === backupId
                    })
                if (result.list !== null)
                    restoreDialog.refreshCompleted(result.list)
                if (result.outcome.ok) {
                    restoreDialog.close()
                    _notify.show(Theme.I18n.fmt("skills.restoreFromBackup.deleteSuccess",
                                    { name: name || "" }), "", "success")
                    control.load()
                } else {
                    // 删除失败但重拉显示条目已不在 → 关确认（上游 :894-900）；
                    // 原错误照报，不因重拉成功而吞掉（上游 :884-889 只 log 不覆盖）。
                    if (gone) restoreDialog.dismissDeleteConfirm()
                    _notify.show(Theme.I18n.tr("skills.restoreFromBackup.deleteFailed",
                                   "删除技能备份失败"),
                                 _errorText(result.outcome.error), "error")
                }
            })
    }

    // 仓库列表（已配置的来源）：作为安装对话框的仓库选项来源。
    function loadRepos() {
        Api.invoke("get_skill_repos").then(function (list) {
            control._repos = Array.isArray(list) ? list : []
        }).catch(function (error) {
            _notify.show("get_skill_repos", _errorText(error), "warning")
        })
    }

    property var _repos: []

    // ==================== V1.3 F 批：仓库管理（remove_skill_repo 等三条） ====================
    // 上游 RepoManagerPanel.tsx（抽屉，宽 420）＋ SkillsPage.tsx:73-123
    // useSkillRepoActions（add/remove/toggle 的 toast 语义）。本端以对话框承载
    // （SkillRepoDialog.qml），无抽屉组件——偏离说明见 README。
    // 命令注册状态（grep backend/src/host/mod.rs）：
    //   get_skill_repos :713 ✓ / remove_skill_repo :716 ✓ / open_external reg_sync :1616 ✓
    //   add_skill_repo :1499 ✓（第十七批落盘；args.rs:888-892 AddSkillRepoArgs{repo}
    //   camelCase，repo＝完整 SkillRepo：host 有 serde default，owner/name/branch/enabled
    //   四键必填——本端恒发全四键，见 SkillRepoDialog.addRepo）。
    function openRepoManager() {
        control._repoBusyAdd = false
        control._repoBusyRemove = false
        repoDialog.openFor(control._repos.length > 0
                           ? control._repos : [])
        // 打开即拉一次（上游 RepoManagerContainer 挂载即 useSkillRepos 拉取；
        // 本页 _repos 只在 onCompleted 拉过，可能陈旧）
        Api.invoke("get_skill_repos").then(function (list) {
            var repos = Array.isArray(list) ? list : []
            control._repos = repos
            repoDialog.refreshWith(repos)
        }).catch(function (error) {
            _notify.show("get_skill_repos", _errorText(error), "warning")
        })
    }

    property bool _repoBusyAdd: false
    property bool _repoBusyRemove: false

    // addRepo（SkillsPage.tsx:78-100）：成功后刷新列表＋toast；**V1.3 G 批起按上游
    // 补齐 discover 段**——useAddSkillRepo（useSkills.ts:491-521）写库后立即再调
    // discover_repo_skills {owner,name}（只发现这一个仓库，失败 catch 返回 null），
    // 然后：discovery 带 failures → warning skillsPage.repoFail.title{count,repos}
    // （describeRepoFailures 逐条「owner/name：原因」）；否则 success
    // skills.repo.addSuccess{owner,name,count=discovery.skills.length}；
    // discovery=null（发现失败）→ count 按 0 报（同上游 catch 分支语义）。
    // ⚠️ 两条命令（add_skill_repo / discover_repo_skills）在 backend host/mod.rs
    // **均未注册 reg!**（实现与 Tauri 挂载都在）→ 真实后端下第一步即 reject 进
    // finishAdd 错误路径；mock 已实现等价语义供冒烟。
    function _describeRepoFailures(failures) {
        // describeRepoFailures（repoFailures.ts:9-21）：逐条走
        // skillsPage.repoFail.item「{{repo}}（{{reason}}）」再按 listSeparator 连接。
        // reason 上游经 skillErrorReason 解析结构化 JSON 错误；本端未移植解析器，
        // 取其兜底分支语义（skillErrorParser.ts:131-133：非结构化→首行 trim，空→common.error）。
        var parts = []
        for (var i = 0; i < failures.length; ++i) {
            var f = failures[i]
            var reason = String(f.error || "").split("\n")[0].trim()
            if (reason === "") reason = Theme.I18n.tr("common.error", "错误")
            parts.push(Theme.I18n.fmt("skillsPage.repoFail.item",
                    { repo: String(f.owner || "") + "/" + String(f.name || ""),
                      reason: reason }))
        }
        return parts.join(Theme.I18n.tr("mcpPage.listSeparator", "、"))
    }

    function addRepo(repo) {
        if (control._repoBusyAdd) return
        control._repoBusyAdd = true
        Api.invoke("add_skill_repo", { repo: repo })
            .then(function () {
                // 写库成功后的单仓发现（discover_repo_skills，上游 useSkills.ts:499-508）
                return Api.invoke("discover_repo_skills",
                                  { owner: repo.owner, name: repo.name })
                    .then(function (discovery) {
                        control._repoBusyAdd = false
                        repoDialog.finishAdd("")
                        _reloadReposIntoDialog()
                        var failures = (discovery && Array.isArray(discovery.failures))
                                       ? discovery.failures : []
                        if (failures.length > 0) {
                            _notify.show(Theme.I18n.fmt("skillsPage.repoFail.title",
                                    { count: failures.length,
                                      repos: control._describeRepoFailures(failures) }),
                                         "", "warning")
                            return
                        }
                        var count = (discovery && Array.isArray(discovery.skills))
                                    ? discovery.skills.length : 0
                        _notify.show(Theme.I18n.fmt("skills.repo.addSuccess",
                                { owner: repo.owner, name: repo.name, count: count }),
                                     "", "success")
                    })
                    .catch(function () {
                        // 发现失败但仓库已入库（上游 :505-508 catch 返回 null）：
                        // count 以 0 报，不掩盖添加成功
                        control._repoBusyAdd = false
                        repoDialog.finishAdd("")
                        _reloadReposIntoDialog()
                        _notify.show(Theme.I18n.fmt("skills.repo.addSuccess",
                                { owner: repo.owner, name: repo.name, count: 0 }),
                                     "", "success")
                    })
            })
            .catch(function (error) {
                control._repoBusyAdd = false
                repoDialog.finishAdd(_errorText(error))
            })
    }

    // removeRepo（SkillsPage.tsx:102-111）：成功 toast removeSuccess{owner,name}；
    // 失败 toast common.error＋原文。删完重拉并回填对话框。
    function removeRepo(owner, name) {
        if (control._repoBusyRemove) return
        control._repoBusyRemove = true
        Api.invoke("remove_skill_repo", { owner: owner, name: name }).then(function () {
            control._repoBusyRemove = false
            _notify.show(Theme.I18n.fmt("skills.repo.removeSuccess",
                                        { owner: owner, name: name }), "", "success")
            _reloadReposIntoDialog()
        }).catch(function (error) {
            control._repoBusyRemove = false
            _notify.show(Theme.I18n.tr("common.error", "错误"), _errorText(error), "error")
        })
    }

    // setRepoEnabled（SkillsPage.tsx:113-120）：勾掉＝停用不删除——add_skill_repo
    // INSERT OR REPLACE 带 enabled=false 写回；失败 toast common.error＋原文。
    function setRepoEnabled(repo, enabled) {
        var payload = { host: repo.host || "github.com", owner: repo.owner,
                        name: repo.name, branch: repo.branch || "main", enabled: enabled }
        Api.invoke("add_skill_repo", { repo: payload }).then(function () {
            _reloadReposIntoDialog()
        }).catch(function (error) {
            _notify.show(Theme.I18n.tr("common.error", "错误"), _errorText(error), "error")
        })
    }

    function _reloadReposIntoDialog() {
        Api.invoke("get_skill_repos").then(function (list) {
            var repos = Array.isArray(list) ? list : []
            control._repos = repos
            repoDialog.refreshWith(repos)
        }).catch(function (error) {
            _notify.show("get_skill_repos", _errorText(error), "warning")
        })
    }

    // 「在浏览器打开」（上游 handleOpenRepo :164-170 settingsApi.openExternal；
    // 本端 open_external reg_sync host/mod.rs:1616-1625 取 url 键）。失败上游只
    // console.error，本端按页面惯例 toast（页面既有约定：命令失败必可见）。
    function openRepoUrl(url) {
        Api.invoke("open_external", { url: url }).catch(function (error) {
            _notify.show("open_external", _errorText(error), "warning")
        })
    }

    // 「扫描本机未纳管 Skill」（scan_unmanaged_skills，已注册 host/mod.rs:710 →
    // UnmanagedSkill[]，app_config.rs:183-197 camelCase）。上游消费点 handleOpenImport
    // （UnifiedSkillsPanel.tsx:721-735）：空结果 → toast success skills.noUnmanagedFound；
    // 非空 → setImportOpen(true) 打开导入对话框。
    // V1.3 G 批：导入对话框已建（SkillImportDialog.qml），本函数改为照上游开框；
    // import_skills_from_apps 已注册（host/mod.rs:1511；args.rs:920-924
    // ImportSkillsFromAppsArgs{imports} camelCase，imports＝ImportSkillSelection[]
    // {directory, apps?}）→ 真实链路可跑，失败仍走 doImport 的 catch 如实报错。
    property bool _scanningUnmanaged: false

    function scanUnmanaged() {
        if (control._scanningUnmanaged) return
        control._scanningUnmanaged = true
        Api.invoke("scan_unmanaged_skills").then(function (list) {
            control._scanningUnmanaged = false
            var items = Array.isArray(list) ? list : []
            if (items.length === 0) {
                _notify.show(Theme.I18n.tr("skills.noUnmanagedFound", ""), "", "success")
                return
            }
            importDialog.openFor(items)
        }).catch(function (error) {
            control._scanningUnmanaged = false
            _notify.show("scan_unmanaged_skills", _errorText(error), "error")
        })
    }

    // ---- V1.3 G 批：导入执行（import_skills_from_apps）----
    // 上游 handleImport（UnifiedSkillsPanel.tsx:737-748）：importMutation.mutateAsync
    // → 关框 + toast success skills.importSuccess{count=imported.length}；失败
    // common.error＋原文，框留着。mutation 的 onSuccess 把返回的 InstalledSkill[]
    // merge 进 installed 缓存（useSkills.helpers.ts:29-40 按 id 覆盖合并）、onSettled
    // invalidate installed/unmanaged/repos/discoverable（useSkills.ts:442-472）。
    // 本端等价：成功 → 关框 + toast ＋ load()/loadRepos()/重扫（installed 以服务端
    // 重拉为准，等价 invalidate+refetch；unmanaged 重扫等价 invalidate）；失败 →
    // error toast，框不关。beginWrite 写锁以 _importing 防重入等价。
    property bool _importing: false

    function doImport(imports) {
        if (control._importing) return
        control._importing = true
        importDialog._importing = true  // qmscope-exempt（_importing 另有一份声明在 SkillImportDialog.qml:44，跨文件成员静态不可判）
        Api.invoke("import_skills_from_apps", { imports: imports }).then(function (installedList) {
            control._importing = false
            importDialog._importing = false  // qmscope-exempt（_importing 另有一份声明在 SkillImportDialog.qml:44，跨文件成员静态不可判）
            importDialog.close()
            var imported = Array.isArray(installedList) ? installedList : []
            _notify.show(Theme.I18n.fmt("skills.importSuccess", { count: imported.length }),
                         "", "success")
            control.load()          // invalidate ["skills","installed"] 等价
            control.loadRepos()     // invalidate ["skills","repos"] 等价（lock 可能存了新仓库）
            control.scanUnmanagedSilently()   // invalidate ["skills","unmanaged"] 等价
        }).catch(function (error) {
            control._importing = false
            importDialog._importing = false  // qmscope-exempt（_importing 另有一份声明在 SkillImportDialog.qml:44，跨文件成员静态不可判）
            _notify.show(Theme.I18n.tr("common.error", "错误"), _errorText(error), "error")
        })
    }

    // 导入后静默重扫（失败不打扰——上游 invalidate 失败也不弹 toast）
    function scanUnmanagedSilently() {
        Api.invoke("scan_unmanaged_skills").then(function () { /* 刷新即达到目的 */ })
            .catch(function () { /* 静默 */ })
    }

    function openDirectory(directory) {
        if (!directory) return
        Api.invoke("open_skill_dir", { directory: directory })
            .catch(function (error) {
                _notify.show("open_skill_dir", _errorText(error), "warning")
            })
    }

    // ---- V1.3：CC Switch Skills 目录（上游 skills.ts:308/313；消费点
    // SkillsStorageSheet.tsx:185-203 路径文本+「打开文件夹」链接、useSkills.ts:739-746
    // useCcSwitchSkillsDir）。本页无存储迁移对话框，以工具栏按钮承载同一语义：
    // 显示目录文本（悬停看全路径）、点击在文件管理器中打开。失败只 toast。
    property string _ccSwitchSkillsDir: ""

    function loadCcSwitchSkillsDir() {
        Api.invoke("get_cc_switch_skills_dir").then(function (dir) {
            control._ccSwitchSkillsDir = String(dir || "")
        }).catch(function () { /* 静默：拿不到就不显示，不打扰 */ })
    }

    function openCcSwitchSkillsDir() {
        Api.invoke("open_cc_switch_skills_dir")
            .catch(function (error) {
                _notify.show("open_cc_switch_skills_dir", _errorText(error), "warning")
            })
    }

    // ---- V1.3 A 批：从 ZIP 安装（README「V1.3 A 批接入方案」节）----
    // 上游 UnifiedSkillsPanel.tsx:765-825 handleInstallFromZip + useSkills.ts:614-635：
    // open_zip_file_dialog（取消 null 静默）→ install_skills_from_zip
    // {filePath, currentApp} → 四态 toast → 无论成败 load() 重拉。
    // 本端以并列按钮承载（裁决 2026-12-24），写锁语义用 _zipInstalling 对齐 beginWrite。
    // 文案全部走 Theme.I18n（prismqml 词典已有 skills.installFromZip.* 全套键）。
    property bool _zipInstalling: false

    function installFromZip() {
        if (control._zipInstalling) return
        control._zipInstalling = true
        // ⚠ 不用 .finally()：Qt QML JS 引擎无 Promise.prototype.finally（真机同
        // UsagePage 报 `Property 'finally' ... is not a function`）。收尾在
        // then/catch 双路径各置一次。
        // 取消分支刻意只复位忙态、不调 _zipDone（即不 load）：上游 finally 只做
        // endWrite()，列表刷新挂在 mutation 的 onSettled 上，而取消时 mutation 根本
        // 没被调用 ⇒ onSettled 不触发 ⇒ 上游取消时不刷新
        // （UnifiedSkillsPanel.tsx:826-828 ＋ useSkills.ts:620-633）。2026-12-25
        // 指挥官裁决定案：照搬上游，不为移植便利保留多余重拉。
        function _zipDone() {
            control._zipInstalling = false
            control.load()   // 上游 onSettled：装了一半才失败也重拉
        }
        Api.invoke("open_zip_file_dialog")
            .then(function (filePath) {
                // 取消：null/空串 → 静默返回（上游 :768-769 无 toast、无刷新）
                if (!filePath) { control._zipInstalling = false; return null }
                return Api.invoke("install_skills_from_zip", {
                    filePath: filePath, currentApp: control._appFilter
                })
            })
            .then(function (result) {
                // 取消分支的第二跳（上一跳 return null 落到这里）：同样只复位、不重拉
                if (result === undefined || result === null) {
                    control._zipInstalling = false
                    return
                }
                var installed = (result && Array.isArray(result.installed)) ? result.installed : []
                var skipped = (result && Array.isArray(result.skipped)) ? result.skipped : []
                var I18n = Theme.I18n
                // skipped>0 → warning 逐条列占用（上游 :779-798）
                if (skipped.length > 0) {
                    var list = []
                    for (var i = 0; i < skipped.length; ++i)
                        list.push(I18n.fmt("skills.installFromZip.skippedItem", {
                            directory: skipped[i].directory || "",
                            name: skipped[i].existingName || ""
                        }))
                    _notify.show(installed.length === 0
                        ? I18n.fmt("skills.installFromZip.allSkipped", { count: skipped.length })
                        : I18n.fmt("skills.installFromZip.skippedTitle", { count: skipped.length }),
                        I18n.fmt("skills.installFromZip.skippedBody", { list: list.join("、") }),
                        "warning")
                }
                if (installed.length === 0) {
                    if (skipped.length === 0)
                        _notify.show(I18n.tr("skills.installFromZip.noSkillsFound", ""), "", "info")
                } else if (installed.length === 1) {
                    _notify.show(Theme.I18n.fmt("skillsPage.toast.installed", {
                        name: installed[0].name || "", apps: control._appFilter }), "", "success")
                } else {
                    _notify.show(I18n.fmt("skillsPage.toast.installedMany", {
                        count: installed.length, apps: control._appFilter }), "", "success")
                }
                _zipDone()
            })
            .catch(function (error) {
                _notify.show("install_skills_from_zip",
                             Theme.I18n.tr("skills.installFailed", "") + "：" + _errorText(error),
                             "error")
                _zipDone()
            })
    }

    // ---- V1.3：跨页备份列表刷新替代 ----
    // 上游删除 skills 备份位置后靠 react-query invalidate ["skills","backups"]
    // 连带刷新（useBackupManager.ts:79-87）。本端无全局查询缓存：备份列表在
    // requestRestore() 打开对话框时才拉取，而 Shell Loader 切走即销毁组件、
    // 切回重建（AppShell.qml sourceComponent=null），onCompleted 会重新走完整
    // 加载链——"重进页面即新数据"已成立。但为覆盖"停留期间别处删了备份目录"
    // 的场景，按指挥官要求在页面可见性变化时预拉一次（失败静默；真正展示仍由
    // requestRestore 即时拉取并负责报错）。
    onVisibleChanged: {
        if (visible) control._preloadBackups()
    }

    function _preloadBackups() {
        Api.invoke("get_skill_backups").then(function () { /* 预热即可 */ })
            .catch(function () { /* 静默：展示时 requestRestore 会再拉并报错 */ })
    }

    function repoLabel(skill) {
        if (!skill || !skill.repoName) return ""
        var host = skill.repoHost && skill.repoHost !== "" ? skill.repoHost : "github.com"
        return host + "/" + (skill.repoOwner || "") + "/" + skill.repoName
    }

    function enabledAppsSummary(skill) {
        if (!skill || !skill.apps) return ""
        var names = []
        for (var app in skill.apps)
            if (skill.apps[app]) names.push(app)
        return names.join(", ")
    }

    // ==================== Content 内容 ====================
    RowLayout {
        anchors.fill: parent
        spacing: 0

        // ---- 左列：工具行 + 技能列表 ----
        ColumnLayout {
            Layout.preferredWidth: 420
            Layout.fillHeight: true
            spacing: Theme.Constants.spacing.s

            RowLayout {
                Layout.fillWidth: true
                Layout.margins: Theme.Constants.spacing.m
                spacing: Theme.Constants.spacing.m

                Fluent.SegmentedControl {
                    items: [
                        Theme.I18n.tr("mcp.unifiedPanel.apps.claude", "Claude"),
                        Theme.I18n.tr("mcp.unifiedPanel.apps.codex", "Codex"),
                        Theme.I18n.tr("mcp.unifiedPanel.apps.gemini", "Gemini")
                    ]
                    currentIndex: Math.max(0, control._appTabs.indexOf(control._appFilter))
                    onItemClicked: function (index) {
                        control._appFilter = control._appTabs[index]
                    }
                }

                Item { Layout.fillWidth: true }

                Components.LoadingIndicator {
                    visible: control._loading
                    running: control._loading
                }

                // skills.sh 搜索（上游 SkillsPage.tsx:255 useSearchSkillsSh 入口）
                Components.AppTextField {
                    id: sshQueryField
                    Layout.preferredWidth: 200
                    placeholder: Theme.I18n.tr("skillsPage.searchSkillsSh", "搜索 skills.sh") || ""
                    onEditingFinished: control._sshQuery = text
                }
                Components.AppButton {
                    text: control._sshSearching ? "搜索中…" : "搜索"
                    enabled: !control._sshSearching
                    onClicked: {
                        control._sshQuery = sshQueryField.text
                        control.searchSkillsSh(true)
                    }
                }

                Components.AppButton {
                    icon: Fluent.Enums.iconPath + "ArrowClockwise.svg"
                    toolTipText: Theme.I18n.common.refresh || ""
                    onClicked: control.refresh()
                }
                // 「从仓库安装」：DiscoverableSkill 无发现命令可取（见头注释阻塞点），
                // 故入口打开安装对话框，由用户填仓库/目录字段后调 install_skill_unified。
                Components.AppButton {
                    text: Theme.I18n.tr("skillsPage.add", "添加 Skill") || ""
                    enabled: !control._installing
                    onClicked: control.requestInstall(null)
                }
                // 「从备份中恢复」（上游 UnifiedSkillsPanel.tsx:833-844
                // handleOpenRestoreFromBackup）：打开前拉取 get_skill_backups，
                // 失败 toast 且不打开对话框（上游同语义：refetch 抛错→setRestoreOpen(false)）。
                Components.AppButton {
                    text: Theme.I18n.tr("skills.restoreFromBackup.button", "从备份中恢复") || ""
                    enabled: !control._backupsLoading
                    onClicked: control.requestRestore()
                }
                // V1.3：CC Switch Skills 目录（上游 SkillsStorageSheet.tsx:185-203
                // 「路径文本+打开文件夹」；本页无迁移对话框，放工具栏）。
                Components.AppButton {
                    visible: control._ccSwitchSkillsDir !== ""
                    text: "打开 Skills 目录"
                    toolTipText: control._ccSwitchSkillsDir
                    onClicked: control.openCcSwitchSkillsDir()
                }
                // V1.3 A 批「从 ZIP 安装」（裁决：并列按钮，不改现有布局）。
                // 文案键 skills.installFromZip.button / installing 已在 prismqml 词典。
                Components.AppButton {
                    text: control._zipInstalling
                          ? Theme.I18n.tr("skills.installFromZip.installing", "")
                          : Theme.I18n.tr("skills.installFromZip.button", "")
                    enabled: !control._zipInstalling && !control._installing
                    onClicked: control.installFromZip()
                }
                // V1.3 F 批「仓库管理」（上游 MoreHorizontal 菜单项
                // skillsPage.moreMenu.repos，UnifiedSkillsPanel.tsx:1098-1102；
                // 本端无下拉菜单，按既有惯例平铺）
                Components.AppButton {
                    text: Theme.I18n.tr("skillsPage.moreMenu.repos", "")
                    onClicked: control.openRepoManager()
                }
                // V1.3 F 批「扫描未纳管」（scan_unmanaged_skills 已注册 host/mod.rs:710）。
                // 上游入口是页面挂载即扫＋横幅「查看并导入」（:1432/:1715-1740），
                // 本端无横幅组件与挂载即扫约定 → 以按钮承载同一语义（见 README 偏离说明）。
                Components.AppButton {
                    text: Theme.I18n.tr("skills.import", "")
                    enabled: !control._scanningUnmanaged
                    onClicked: control.scanUnmanaged()
                }
            }

            // ---- skills.sh 搜索结果（点条目 → 填进安装对话框，走上游 installMutation 链路）----
            ColumnLayout {
                visible: control._sshError !== "" || control._sshResults.length > 0
                spacing: Theme.Constants.spacing.s
                Layout.fillWidth: true

                // P0-A：错误条走共用件；该处原本无重试按钮 ⇒ 不加 retryText。
                Components.AppErrorNotice {
                    visible: control._sshError !== ""
                    Layout.fillWidth: true
                    message: control._sshError
                }

                Fluent.Label {
                    visible: control._sshResults.length > 0
                    text: "skills.sh 匹配 " + control._sshResults.length + " 条（点条目安装）"
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.secondaryForeground
                }

                Repeater {
                    model: control._sshResults

                    delegate: Components.AppCard {
                        id: sshDelegate
                        required property int index
                        readonly property var hit: control._sshResults[index]

                        Layout.fillWidth: true
                        // PKG-skills：手拼卡片+整卡 MouseArea → AppCard（clickEnabled+
                        // clicked()；同一目标函数与参数不变）。高度沿用原公式。
                        height: sshCol.implicitHeight + Theme.Constants.spacing.m * 2
                        clickEnabled: true
                        onClicked: control.requestInstall({
                            key: sshDelegate.hit.key,
                            name: sshDelegate.hit.name || "",
                            directory: sshDelegate.hit.directory || "",
                            repoOwner: sshDelegate.hit.repoOwner || "",
                            repoName: sshDelegate.hit.repoName || "",
                            repoBranch: sshDelegate.hit.repoBranch || ""
                        })

                        ColumnLayout {
                            id: sshCol
                            // Card contentLoader 自带 contentPadding 边距 ⇒ 不加 margins。
                            Layout.fillWidth: true
                            spacing: Theme.Constants.spacing.xs

                            RowLayout {
                                Layout.fillWidth: true
                                spacing: Theme.Constants.spacing.s

                                Fluent.Label {
                                    Layout.fillWidth: true
                                    elide: Text.ElideRight
                                    text: sshDelegate.hit.name || sshDelegate.hit.key || ""
                                    font.pixelSize: Fluent.Enums.typography.body
                                }
                                Fluent.Label {
                                    text: sshDelegate.hit.installs !== undefined
                                          ? String(sshDelegate.hit.installs) : ""
                                    font.pixelSize: Fluent.Enums.typography.captionCompact
                                    customTextColor: Fluent.Enums.secondaryForeground
                                }
                            }
                            Fluent.Label {
                                Layout.fillWidth: true
                                elide: Text.ElideRight
                                text: ((sshDelegate.hit.repoOwner || "") + "/"
                                       + (sshDelegate.hit.repoName || ""))
                                      + ((sshDelegate.hit.directory || "") !== ""
                                         ? " / " + sshDelegate.hit.directory : "")
                                font.pixelSize: Fluent.Enums.typography.captionCompact
                                customTextColor: Fluent.Enums.secondaryForeground
                            }
                        }
                    }
                }
            }

            Components.EmptyState {
                visible: !control._loading && (control._skills === null || control._skills.length === 0)
                Layout.alignment: Qt.AlignHCenter
                title: Theme.I18n.tr("skills.emptyDescription", "添加技能仓库以发现可用的技能")
                icon: "Code"
            }

            ListView {
                id: skillList
                visible: control._skills !== null && control._skills.length > 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                Layout.margins: Theme.Constants.spacing.m
                spacing: Theme.Constants.spacing.xs
                clip: true
                model: control._skills ? control._skills.length : 0

                delegate: Rectangle {
                    required property int index
                    readonly property var skill: control._skills ? control._skills[index] : null
                    width: ListView.view.width
                    height: rowColumn.implicitHeight + Theme.Constants.spacing.m * 2
                    radius: Fluent.Enums.radius.card
                    color: index === control._selectedIndex
                           ? Fluent.Enums.selectedColor : Fluent.Enums.cardColor
                    border.width: Fluent.Enums.border.thin
                    border.color: index === control._selectedIndex
                                  ? Fluent.Enums.accentColor : Fluent.Enums.borderColor

                    // 选中点击区：铺满整个 delegate 行、置于内容之下（Card.qml 同款
                    // z-below-content 模式）。放列布局之外即不再被 ColumnLayout 托管，
                    // 「Detected anchors on an item managed by a layout」告警消除；
                    // 普通 Label 不抢鼠标事件，整行命中行为与原先一致。
                    MouseArea {
                        id: rowTapArea
                        anchors.fill: parent
                        acceptedButtons: Qt.LeftButton
                        onClicked: control._selectedIndex = index
                    }

                    ColumnLayout {
                        id: rowColumn
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.verticalCenter: parent.verticalCenter
                        anchors.leftMargin: Theme.Constants.spacing.m
                        anchors.rightMargin: Theme.Constants.spacing.m
                        spacing: Theme.Constants.spacing.xs

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Theme.Constants.spacing.m

                            Fluent.Label {
                                type: Fluent.Enums.label.type_body_strong
                                color: Fluent.Enums.textColor.primary
                                elide: Text.ElideRight
                                Layout.maximumWidth: 300
                                text: skill ? (skill.name || skill.id) : ""
                            }
                            Item { Layout.fillWidth: true }
                            Components.ConfirmDialog {
                                id: uninstallConfirm
                                message: Theme.I18n.fmt("mcp.confirm.deleteMessage",
                                                        { id: skill ? skill.name : "" })
                                confirmText: Theme.I18n.common.delete || ""
                                level: Fluent.Enums.statusLevel.error
                                onConfirmed: if (skill) control.uninstall(skill.id)
                            }
                            Components.AppButton {
                                style: Fluent.Enums.button.style_transparent
                                icon: Fluent.Enums.iconPath + "Delete.svg"
                                onClicked: uninstallConfirm.open()
                            }
                        }

                        Fluent.Label {
                            visible: skill && (skill.description !== undefined && skill.description !== "")
                            type: Fluent.Enums.label.type_caption
                            color: Fluent.Enums.textColor.secondary
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                            text: skill ? (skill.description || "") : ""
                        }
                    }
                }
            }
        }

        // ---- 右列：选中详情 ----
        Rectangle {
            id: detailPane
            Layout.fillWidth: true
            Layout.fillHeight: true
            color: Fluent.Enums.surfaceColor
            border.width: Fluent.Enums.border.thin
            border.color: Fluent.Enums.dividerColor

            readonly property var skill: control._selectedIndex >= 0 && control._skills
                ? control._skills[control._selectedIndex] : null

            ColumnLayout {
                id: detailColumn
                visible: detailPane.skill !== null
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.margins: Theme.Constants.contentPadding
                spacing: Theme.Constants.spacing.m

                Fluent.Label {
                    type: Fluent.Enums.label.type_subtitle
                    color: Fluent.Enums.textColor.primary
                    text: detailPane.skill ? (detailPane.skill.name || "") : ""
                }

                GridLayout {
                    columns: 2
                    columnSpacing: Theme.Constants.spacing.l
                    rowSpacing: Theme.Constants.spacing.xs

                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.secondary; text: Theme.I18n.tr("mcp.form.description", "描述") }
                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.primary; wrapMode: Text.Wrap; Layout.fillWidth: true; text: detailPane.skill ? (detailPane.skill.description || "—") : "" }

                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.secondary; text: Theme.I18n.tr("mcp.id", "标识") }
                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.primary; elide: Text.ElideRight; text: detailPane.skill ? (detailPane.skill.id || "") : "" }

                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.secondary; text: "仓库" }
                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.primary; elide: Text.ElideRight; text: control.repoLabel(detailPane.skill) || "—" }

                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.secondary; text: "目录" }
                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.primary; elide: Text.ElideRight; text: detailPane.skill ? (detailPane.skill.directory || "") : "" }

                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.secondary; text: Theme.I18n.tr("mcp.form.enabledApps", "启用到应用") }
                    Fluent.Label { type: Fluent.Enums.label.type_body; color: Fluent.Enums.textColor.primary; elide: Text.ElideRight; text: control.enabledAppsSummary(detailPane.skill) || "—" }
                }

                RowLayout {
                    spacing: Theme.Constants.spacing.m

                    Item { Layout.fillWidth: true }

                    Components.AppButton {
                        visible: detailPane.skill && detailPane.skill.directory
                        text: Theme.I18n.common.view || ""
                        icon: Fluent.Enums.iconPath + "FolderOpen.svg"
                        onClicked: control.openDirectory(detailPane.skill.directory)
                    }
                }
            }

            Components.EmptyState {
                visible: parent.skill === null
                anchors.centerIn: parent
                title: Theme.I18n.tr("common.search", "查询") + " · " + Theme.I18n.tr("skills.empty", "暂无可用技能")
                icon: "Code"
            }
        }
    }

    // ---- 备份恢复对话框（只读列表；恢复/删除按钮待配套命令注册后补）----
    SkillRestoreDialog {
        id: restoreDialog
        overlayTarget: restoreDialog.Window.window
                       ? restoreDialog.Window.window.contentItem : null
        onRestoreRequested: function (backupId) { control.doRestoreBackup(backupId) }
        onDeleteConfirmed: function (backupId, name) {
            control.doDeleteBackup(backupId, name)
        }
        onRefreshCompleted: function (backups) {
            restoreDialog._backups = Array.isArray(backups) ? backups : []
        }
    }

    // ---- 安装对话框（Phase 7）----
    SkillInstallDialog {
        id: installDialog
        overlayTarget: installDialog.Window.window
                       ? installDialog.Window.window.contentItem : null
        onInstallRequested: function (skill, currentApp) { control.doInstall(skill, currentApp) }
    }

    // ---- V1.3 F 批：仓库管理对话框（SkillRepoDialog.qml；信号→页面函数接线，
    //      toast/刷新语义全在页面侧，对齐 SkillsPage.tsx:73-123 useSkillRepoActions）----
    SkillRepoDialog {
        id: repoDialog
        overlayTarget: repoDialog.Window.window
                       ? repoDialog.Window.window.contentItem : null
        onAddRequested: function (repo) { control.addRepo(repo) }
        onRemoveConfirmed: function (owner, name) { control.removeRepo(owner, name) }
        onToggleRequested: function (repo, enabled) { control.setRepoEnabled(repo, enabled) }
        onOpenUrlRequested: function (url) { control.openRepoUrl(url) }
    }

    // ---- V1.3 G 批：导入对话框（scan_unmanaged_skills → 勾选 → import_skills_from_apps）----
    SkillImportDialog {
        id: importDialog
        overlayTarget: importDialog.Window.window
                       ? importDialog.Window.window.contentItem : null
        onImportRequested: function (imports) { control.doImport(imports) }
    }

    Component.onCompleted: {
        Mock.ensureRegistered(Api)
        control.load()
        control.loadRepos()
        control.loadCcSwitchSkillsDir()
    }
}