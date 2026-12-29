// SkillRepoDialog — 「仓库管理」对话框（上游 RepoManagerPanel.tsx 抽屉的对话框形态）。
//
// 契约（命令注册状态已逐条 grep backend/src/host/mod.rs）：
//   get_skill_repos（无参）            → SkillRepo[]（host/mod.rs:713；
//     SkillRepo { host, owner, name, branch, enabled }——backend services/skill.rs:117-131，
//     字段单词小写与上游 skills.ts:193-203 同形）
//   add_skill_repo { repo }            → bool（**已注册** host/mod.rs:1499 →
//     args.rs:888-892 AddSkillRepoArgs{repo} camelCase；repo＝完整 SkillRepo——
//     host 有 serde default，owner/name/branch/enabled 四键必填。本端恒发全四键。）
//     mock 保持等价语义（INSERT OR REPLACE＋validate）
//   remove_skill_repo { owner, name }  → bool（host/mod.rs:716-719 → args.rs:182-185）
//   open_external { url }              → true（reg_sync host/mod.rs:1616-1625；
//     上游 handleOpenRepo＝settingsApi.openExternal(repoWebUrl(repo))，
//     repoUrl.ts:12-18 `https://<host||github.com>/<owner>/<name>`）
//
// 交互语义对齐上游 RepoManagerPanel.tsx：
//   - handleAdd :135-162：isInsecureRepoUrl → 表单错误 skills.repo.httpsOnly；
//     parseRepoUrl 失败 → skills.repo.invalidUrl；成功 → onAdd({host?,owner,name,
//     branch||"main",enabled:true})（GitHub 不写 host :149），清空输入框；
//     错误显示在表单内（FieldError），不上 toast。add 后的 discover/toast 由页面侧做
//     （SkillsPage.tsx:78-100 addRepo）——本对话框只发 addRequested(repo) 信号。
//   - parseRepoUrl/isInsecureRepoUrl（repoUrl.ts:71-116）移植子集：owner/name、
//     http(s)://…（含端口、GitLab /-/ 截断、嵌套分组合并）、git@host:path、ssh://；
//     www.github.com 去 www；GitHub 恰好两段，其余主机末段为 name。
//   - 勾选框＝停用开关（onToggle，:272-285；勾掉不删除，SkillsPage.tsx:113-120
//     setRepoEnabled 用 add_skill_repo enabled=false 写回；失败 toast common.error）。
//   - 副行（:290-309）：非 github.com 前缀「host · 」＋分支＋「· 」＋
//     停用→skillsPage.repos.disabled / 否则 skills.repo.skillCount{count}。
//     count 本端无 discover 来源 → 页面注入 _skillCounts（owner/name→数量），缺省 0。
//   - 删除按钮 → 确认（本端 ConfirmDialog；文案复用 skillsPage.repos.removeAria
//     「删除仓库 {{repo}}」——上游删除按钮没有独立确认文案，aria 即全部语义）。
import QtQuick
import QtQuick.Layouts
import PrismQML as Fluent
import "../../lib/api.js" as Api
import "../../components" as Components
import "../../theme" as Theme

pragma ComponentBehavior: Bound

Fluent.MaskedDialog {
    id: control

    // MaskedDialog body 宽高绑内容自适应（库默认尺寸+clip:true 会裁空白条）；上限 640 对齐原 implicitHeight 封顶意图。
    body.width: Math.min(implicitWidth, 640)
    body.height: Math.min(implicitHeight, 640)

    // 页面接线信号：
    //   addRequested(repo)      页面执行 add_skill_repo（成功/失败 toast 在页面）
    //   removeConfirmed(o,n)    确认后页面执行 remove_skill_repo
    //   toggleRequested(repo,en) 勾选变更 → 页面以 add_skill_repo {enabled} 写回
    //   openUrlRequested(url)   页面走 open_external（失败 toast 在页面）
    signal addRequested(var repo)
    signal removeConfirmed(string owner, string name)
    signal toggleRequested(var repo, bool enabled)
    signal openUrlRequested(string url)

    property var _repos: []            // SkillRepo[]
    property bool _adding: false
    property bool _removing: false
    property string _formError: ""
    property string _repoUrl: ""
    property string _branch: ""
    // 页面注入的计数表（owner/name → discover 到的技能数）；本端无 discover 命令，恒 {}
    property var _skillCounts: ({})

    // ---- 访问令牌区（上游 RepoTokenSection.tsx；get_skill_repo_tokens 已注册
    //      host/mod.rs:1060 → RepoTokenList{hosts, secureStorage}，
    //      services/skill_repo_tokens.rs:52-57 camelCase）。写入命令
    //      set/delete_skill_repo_token 也已注册（host/mod.rs:1503/:1507 → args.rs:894-907
    //      {host, token} / {host} camelCase）。两者的返回值是**规范化主机名**、不含令牌
    //      明文（skill_repo_tokens.rs:129/155 返回 host；RepoTokenList 只有 hosts＋
    //      secureStorage，HostEntry.token 带 skip_serializing_if none）。
    //      失败时表单内报错。----
    property var _tokenHosts: []
    property bool _secureStorage: true
    property string _tokenHost: ""
    property string _tokenValue: ""
    property string _tokenError: ""
    property bool _tokenSaving: false
    property bool _tokenRemoving: false

    function openFor(repos) {
        _repos = Array.isArray(repos) ? repos : []
        _repoUrl = ""
        _branch = ""
        _formError = ""
        _tokenHost = ""
        _tokenValue = ""
        _tokenError = ""
        control.open()
        loadTokens()
    }

    function loadTokens() {
        Api.invoke("get_skill_repo_tokens").then(function (list) {
            _tokenHosts = (list && Array.isArray(list.hosts)) ? list.hosts : []
            _secureStorage = (list && list.secureStorage !== false)
        }).catch(function () {
            // 打开即拉取失败：保持空列表（上游 useSkillRepoTokens 失败静默不弹）
            _tokenHosts = []
        })
    }

    // tokenHostFromInput（repoUrl.ts:123-139）：从整条地址/任意输入里取主机名。
    function _tokenHostFromInput(input) {
        var trimmed = String(input || "").trim()
        var host = trimmed.split("/")[0] || ""
        var scp = trimmed.match(/^git@([^:/]+):/)
        if (scp) host = scp[1]
        else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
            try {
                var u = new URL(trimmed)
                host = /^ssh:/i.test(trimmed) ? u.hostname : u.host
            } catch (e) { host = trimmed }
        }
        return host.toLowerCase().replace(/^www\.(?=github\.com$)/, "")
    }

    // handleSave（RepoTokenSection.tsx:47-66）：缺站点或令牌 → missingFields；
    // 成功清两个输入框；失败表单内报错（skillErrorReason 是错误解析器，本端直显原文）。
    function saveToken() {
        if (_tokenSaving) return
        _tokenError = ""
        var normalizedHost = _tokenHostFromInput(_tokenHost)
        if (!normalizedHost || _tokenValue.trim() === "") {
            _tokenError = Theme.I18n.tr("skills.repo.token.missingFields", "")
            return
        }
        _tokenSaving = true
        Api.invoke("set_skill_repo_token", { host: normalizedHost, token: _tokenValue })
            .then(function () {
                _tokenSaving = false
                _tokenHost = ""
                _tokenValue = ""
                loadTokens()
            })
            .catch(function (error) {
                _tokenSaving = false
                _tokenError = String(error && error.message ? error.message : error)
            })
    }

    // handleRemove（:68-75）：失败同样只进表单错误。
    function removeToken(host) {
        if (_tokenRemoving) return
        _tokenError = ""
        _tokenRemoving = true
        Api.invoke("delete_skill_repo_token", { host: host })
            .then(function () {
                _tokenRemoving = false
                loadTokens()
            })
            .catch(function (error) {
                _tokenRemoving = false
                _tokenError = String(error && error.message ? error.message : error)
            })
    }

    function refreshWith(repos) {
        _repos = Array.isArray(repos) ? repos : []
    }

    // ==================== repoUrl 解析（repoUrl.ts:71-116 移植）====================
    readonly property string _githubHost: "github.com"

    function _stripRepoSuffix(path) {
        return String(path).replace(/\/+$/, "").replace(/\.git$/, "")
    }

    function _fromHostAndPath(host, path) {
        var normalizedHost = String(host).toLowerCase().replace(/^www\.(?=github\.com$)/, "")
        var marker = path.indexOf("/-/")
        var stripped = _stripRepoSuffix(marker >= 0 ? path.slice(0, marker) : path)
        var parts = stripped.split("/").filter(function (p) { return p !== "" })
        if (normalizedHost === _githubHost)
            return parts.length === 2 ? { owner: parts[0], name: parts[1] } : null
        if (parts.length < 2) return null
        return { host: normalizedHost,
                 owner: parts.slice(0, -1).join("/"),
                 name: parts[parts.length - 1] }
    }

    function parseRepoUrl(url) {
        var trimmed = String(url || "").trim()
        if (trimmed === "") return null
        var scp = trimmed.match(/^git@([^:/]+):(.+)$/)
        if (scp) return _fromHostAndPath(scp[1], scp[2])
        if (/^ssh:\/\//i.test(trimmed)) {
            try {
                var u = new URL(trimmed)
                return _fromHostAndPath(u.hostname, u.pathname)
            } catch (e) { return null }
        }
        if (/^https?:\/\//i.test(trimmed)) {
            try {
                var u2 = new URL(trimmed)
                // `host` 带端口，`hostname` 不带：自建实例常用非默认端口（上游 :98）
                return _fromHostAndPath(u2.host, u2.pathname)
            } catch (e) { return null }
        }
        var parts = _stripRepoSuffix(trimmed).split("/")
        if (parts.length === 2 && parts[0] && parts[1])
            return { owner: parts[0], name: parts[1] }
        return null
    }

    // isInsecureRepoUrl（repoUrl.ts:112-116）：http:// 且解析得出 host
    function _isInsecureRepoUrl(url) {
        var trimmed = String(url || "").trim()
        if (!/^http:\/\//i.test(trimmed)) return false
        var parsed = control.parseRepoUrl(trimmed)
        return Boolean(parsed && parsed.host)
    }

    function repoWebUrl(repo) {
        return "https://" + (repo.host || control._githubHost) + "/" + repo.owner + "/" + repo.name
    }

    // ==================== 添加（handleAdd :135-162）====================
    // 校验错误留在表单内；通过校验后发 addRequested，忙态由页面驱动（addBusy）。
    property bool addBusy: false

    function addRepo() {
        if (_adding) return
        _formError = ""
        if (_isInsecureRepoUrl(_repoUrl)) {
            _formError = Theme.I18n.tr("skills.repo.httpsOnly", "")
            return
        }
        var parsed = parseRepoUrl(_repoUrl)
        if (!parsed) {
            _formError = Theme.I18n.tr("skills.repo.invalidUrl", "")
            return
        }
        var repo = {
            owner: parsed.owner,
            name: parsed.name,
            branch: _branch.trim() || "main",
            enabled: true
        }
        if (parsed.host) repo.host = parsed.host      // GitHub 不写 host（上游 :149）
        _adding = true
        control.addRequested(repo)
    }

    // 页面在 add_skill_repo settle 后调用（成功清输入并回填列表；失败保留输入＋表单错误）
    function finishAdd(errorText) {
        _adding = false
        if (errorText === "") {
            _repoUrl = ""
            _branch = ""
        } else {
            _formError = errorText
        }
    }

    implicitWidth: 460                   // 上游 SheetContent width={420}（:175）＋本端表单留白
    implicitHeight: Math.min(col.implicitHeight + Theme.Constants.spacing.xxxl * 2, 640)

    ColumnLayout {
        id: col
        anchors.centerIn: parent
        width: control.implicitWidth - Theme.Constants.spacing.xxxl * 2
        spacing: Theme.Constants.spacing.m

        Fluent.Label {
            type: Fluent.Enums.label.type_subtitle
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skills.repo.title", "")
        }

        // ---- 添加表单（上游 :183-242 section）----
        Fluent.Label {
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skills.addRepo", "")
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("skills.repo.url", "")
            placeholder: Theme.I18n.tr("skills.repo.urlPlaceholder", "")
            text: control._repoUrl
            onTextChanged: control._repoUrl = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("skills.repo.branch", "")
            placeholder: Theme.I18n.tr("skills.repo.branchPlaceholder", "")
            text: control._branch
            onTextChanged: control._branch = text
        }
        // P0-A：错误条走共用件；该处原本无重试按钮 ⇒ 不加 retryText。
        // 审计①判定：**合规（用户文案/混源）**，不拆。_formError 来源混合：
        // :224「只支持 https 地址」／:229「无效的仓库 URL 格式」为 i18n 用户文案，
        // finishAdd(errorText) 路径（SkillsPage:349 ← _errorText）才是机器原文。
        Components.AppErrorNotice {
            visible: control._formError !== ""
            Layout.fillWidth: true
            message: control._formError
        }
        Components.AppButton {
            text: Theme.I18n.tr("skills.repo.add", "")
            enabled: !control._adding && !control.addBusy
            onClicked: control.addRepo()
        }

        // ---- 仓库列表（上游 :244-343 section）----
        Fluent.Label {
            topPadding: Theme.Constants.spacing.l
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skills.repo.list", "")
        }
        Fluent.Label {
            visible: control._repos.length === 0
            type: Fluent.Enums.label.type_body
            color: Fluent.Enums.textColor.secondary
            text: Theme.I18n.tr("skills.repo.empty", "")
        }
        ListView {
            id: repoList
            visible: control._repos.length > 0
            Layout.fillWidth: true
            Layout.preferredHeight: Math.min(contentHeight, 240)
            clip: true
            model: control._repos.length

            delegate: Rectangle {
                required property int index
                readonly property var repo: control._repos[index]
                width: repoList.width
                height: repoRow.implicitHeight + Theme.Constants.spacing.s
                color: "transparent"
                border.width: index > 0 ? Fluent.Enums.border.thin : 0
                border.color: Fluent.Enums.dividerColor

                RowLayout {
                    id: repoRow
                    anchors.fill: parent
                    spacing: Theme.Constants.spacing.s

                    // 勾选框：勾掉＝停用（不删除；add_skill_repo enabled=false 写回）
                    Fluent.CheckBox {
                        checked: repo ? repo.enabled !== false : false
                        enabled: !control._removing
                        onToggled: control.toggleRequested(repo, checked)
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 2

                        Fluent.Label {
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.textColor.primary
                            text: repo ? (repo.owner + "/" + repo.name) : ""
                        }
                        Fluent.Label {
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.textColor.secondary
                            text: repo ? control.repoSubLine(repo) : ""
                        }
                    }

                    // 「在浏览器打开」（上游 ExternalLink 图标按钮 :312-324）
                    Components.AppButton {
                        icon: Fluent.Enums.iconPath + "Globe.svg"
                        toolTipText: Theme.I18n.common.view || ""
                        onClicked: control.openUrlRequested(control.repoWebUrl(repo))
                    }
                    // 「删除」（上游 Trash2 图标按钮 :325-338 → 确认弹窗）
                    Components.AppButton {
                        icon: Fluent.Enums.iconPath + "Delete.svg"
                        toolTipText: Theme.I18n.common.delete || ""
                        enabled: !control._removing
                        onClicked: {
                            removeConfirm._owner = repo.owner
                            removeConfirm._name = repo.name
                            removeConfirm.open()
                        }
                    }
                }
            }
        }

        // ---- 访问令牌区（上游 RepoTokenSection.tsx；tokens prop 恒传，
        //      UnifiedSkillsPanel.tsx:2262-2267——本端同样常显）----
        Fluent.Label {
            topPadding: Theme.Constants.spacing.l
            type: Fluent.Enums.label.type_body_strong
            color: Fluent.Enums.textColor.primary
            text: Theme.I18n.tr("skills.repo.token.title", "")
        }
        // secureStorage true/false → description / descriptionFile（:88-91）
        Fluent.Label {
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            type: Fluent.Enums.label.type_caption
            customTextColor: Fluent.Enums.textColor.secondary
            text: control._secureStorage
                  ? Theme.I18n.tr("skills.repo.token.description", "")
                  : Theme.I18n.tr("skills.repo.token.descriptionFile", "")
        }
        Fluent.Label {
            visible: control._tokenHosts.length === 0
            type: Fluent.Enums.label.type_caption
            customTextColor: Fluent.Enums.textColor.secondary
            text: Theme.I18n.tr("skills.repo.token.empty", "")
        }
        Repeater {
            model: control._tokenHosts

            delegate: RowLayout {
                required property int index
                required property var modelData
                readonly property string host: String(modelData)
                Layout.fillWidth: true
                spacing: Theme.Constants.spacing.s

                Fluent.Label {
                    Layout.fillWidth: true
                    elide: Text.ElideRight
                    font.pixelSize: Fluent.Enums.typography.captionCompact
                    customTextColor: Fluent.Enums.textColor.primary
                    text: parent.host
                }
                Components.AppButton {
                    icon: Fluent.Enums.iconPath + "Delete.svg"
                    toolTipText: Theme.I18n.fmt("skills.repo.token.removeAria", { host: parent.host })
                    enabled: !control._tokenRemoving
                    onClicked: control.removeToken(parent.host)
                }
            }
        }

        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("skills.repo.token.host", "")
            placeholder: Theme.I18n.tr("skills.repo.token.hostPlaceholder", "")
            text: control._tokenHost
            onTextChanged: control._tokenHost = text
        }
        Components.AppTextField {
            Layout.fillWidth: true
            label: Theme.I18n.tr("skills.repo.token.value", "")
            placeholder: Theme.I18n.tr("skills.repo.token.valuePlaceholder", "")
            password: true
            text: control._tokenValue
            onTextChanged: control._tokenValue = text
        }
        // P0-A：错误条走共用件；该处原本无重试按钮 ⇒ 不加 retryText。
        // 审计①判定：**合规（用户文案/混源）**，不拆。_tokenError 来源混合：
        // :123「请填写站点和令牌」为 i18n 用户文案，:136/:152 String(error) 为机器原文。
        Components.AppErrorNotice {
            visible: control._tokenError !== ""
            Layout.fillWidth: true
            message: control._tokenError
        }
        Components.AppButton {
            text: Theme.I18n.tr("skills.repo.token.save", "")
            enabled: !control._tokenSaving && !control._tokenRemoving
            onClicked: control.saveToken()
        }
    }

    // 副行文案（上游 :290-309）：非 github.com 前缀「host · 」＋分支＋「· 」＋状态。
    function repoSubLine(repo) {
        if (!repo) return ""
        var parts = []
        if (repo.host && repo.host !== control._githubHost) parts.push(repo.host)
        var branch = String(repo.branch || "").trim()
        parts.push((branch === "" || branch.toUpperCase() === "HEAD") ? "main" : branch)
        if (repo.enabled === false)
            parts.push(Theme.I18n.tr("skillsPage.repos.disabled", ""))
        else
            parts.push(Theme.I18n.fmt("skills.repo.skillCount",
                                      { count: (_skillCounts[repo.owner + "/" + repo.name] || 0) }))
        return parts.join(" · ")
    }

    Components.ConfirmDialog {
        id: removeConfirm
        property string _owner: ""
        property string _name: ""
        message: Theme.I18n.fmt("skillsPage.repos.removeAria", { repo: _owner + "/" + _name })
        confirmText: Theme.I18n.common.delete || ""
        level: Fluent.Enums.statusLevel.error
        onConfirmed: control.removeConfirmed(_owner, _name)
    }
}