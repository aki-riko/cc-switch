# Skills 页（Phase 3C，2026-12-23）

## 文件

```
qml/pages/skills/
├── SkillsPage.qml         # 左列表 + 右详情双栏；app tab、刷新、卸载确认、打开目录、安装入口
├── SkillInstallDialog.qml # 安装表单（组装 DiscoverableSkill；见「安装入口」节的阻塞点说明）
├── SkillRepoDialog.qml    # V1.3 F 批「仓库管理」对话框：添加表单 + 仓库列表 + 访问令牌区
│                          #   （上游 RepoManagerPanel.tsx / RepoTokenSection.tsx 的对话框形态）
├── SkillImportDialog.qml  # V1.3 G 批「导入本机已有的 Skill」对话框（扫描结果勾选
│                          #   + 应用启用选择 + 提交 import_skills_from_apps）
├── mock.js                # 无 backend 时的最小 mock（幂等 ensureRegistered(Api)）
├── qmldir           # module PagesSkills（AppShell import "../pages/skills" as PagesSkills）
└── README.md
```

挂载：`shell/AppShell.qml` 在 `currentKey === "skills"` 时 Loader 实例化
`PagesSkills.SkillsPage`（与 settings/mcp/prompts 同款 sourceComponent 模式）。

## 命令映射（照抄上游 src/lib/api/skills.ts v3.10.0+，未猜）

| UI 动作 | 命令 | 入参 | 返回 |
|---|---|---|---|
| 加载列表 | `get_installed_skills` | 无 | `InstalledSkill[]`（skills.ts:212 注解） |
| 行内启停开关（当前 tab 应用） | `toggle_skill_app` | `{ id, app, enabled }` | void |
| 卸载（确认对话框后） | `uninstall_skill_unified` | `{ id }` | `SkillUninstallResult`（字段全可选） |
| 刷新按钮 | `refresh_local_skill_metadata` | 无 | number（更新数量） |
| 详情「查看」按钮 | `open_skill_dir` | `{ directory }` | void（打开资源管理器） |

V1.3 F 批新增消费（2026-12-25，详见下文「V1.3 F 批」节）：

| UI 动作 | 命令 | 入参 | 返回 | 注册状态 |
|---|---|---|---|---|
| 「仓库管理」→ 打开对话框 | `get_skill_repos` | 无 | `SkillRepo[]` | ✅ host/mod.rs:713 |
| 添加仓库 / 勾选停用写回 | `add_skill_repo` | `{ repo: SkillRepo }` | bool | ❌ 未注册 reg!（commands/skill.rs:289 有） |
| 删除仓库（确认后） | `remove_skill_repo` | `{ owner, name }` | bool | ✅ :716-719 |
| 仓库行「在浏览器打开」 | `open_external` | `{ url }` | bool | ✅ reg_sync :1616-1625 |
| 令牌区列表 / 保存 / 删除 | `get_skill_repo_tokens` · `set_skill_repo_token` · `delete_skill_repo_token` | 无 · `{host,token}` · `{host}` | RepoTokenList · string · string | ✅ :1060 · ❌❌ 未注册 |
| 「导入已有」（扫未纳管） | `scan_unmanaged_skills` | 无 | `UnmanagedSkill[]` | ✅ :710 |

**未接的上游能力**（原因注明）：存储迁移（migrate_skill_storage）、更新检查
（check_skill_updates/update_skill）、重同步（resync_skills_to_apps）。
（V1.3 G 批更新：discover_available_skills/discover_repo_skills 与
import_skills_from_apps 已在 QML 侧按上游契约接好——三条命令 backend 均未注册
reg!，落地即真跑，见下文「V1.3 G 批」节。）

## 字段映射（对照 skills.ts:24-71）

- `InstalledSkill`：列表行显示 `name`（回退 `id`）+ `description`；右列详情显示
  `description/id/directory/repoHost+repoOwner+repoName/apps 启用摘要/installedAt`。
- `SkillApps` 必填键 claude/codex/gemini/opencode/openclaw/hermes/pi；tab 简化为
  claude/codex/gemini 三主应用（与 McpPage 同款取舍），写回仍按 apps[app] 布尔。
- 「查看内容」是上游语义的目录打开（open_skill_dir），非页面内渲染 SKILL.md；
  页面内 MarkdownView 渲染留待后续（PrismQML 有 MarkdownView 控件可复用）。

## 安装入口（Phase 7，2026-12-23）与阻塞点

命令 `install_skill_unified`（backend host/mod.rs:431）。契约逐字读自源码：

```rust
// backend/src/host/args.rs:286-292
pub struct InstallSkillUnifiedArgs {
    pub skill: crate::services::skill::DiscoverableSkill,
    #[serde(rename = "currentApp")]
    pub current_app: String,
}
```

→ QML 侧调用形状 `Api.invoke("install_skill_unified", { skill, currentApp })`，
返回 `InstalledSkill`（host/mod.rs:2264 `skill_install` → services/skill.rs:990
`install(&db, &skill, &app_ty)`）。

`DiscoverableSkill`（services/skill.rs:89-113）字段与序列化：

| 字段 | serde | 必填性 |
|---|---|---|
| name / description / directory / repoOwner / repoName / repoBranch | 原名 | **必填 String**（缺任一反序列化即失败） |
| readmeUrl | 原名 | `Option<String>`（可 null/省略） |
| repoHost | 原名 | 有 `default_repo_host` = `github.com` |
| key | 原名 | 注释标 "owner/name:directory"，但**不是**必填约束项（无 default/Option，实际由调用方给） |

### 阻塞点（重要，需指挥官转派 backend）

上游这些 `DiscoverableSkill` 对象来自**发现列表**：
`skills.ts:272 discoverAvailable(forceRefresh)` → `invoke("discover_available_skills")`
→ `SkillDiscoveryResult{ skills: DiscoverableSkill[], failures }`
（backend commands/skill.rs:158 已实现、services/skill/discovery.rs:23 `discover_available`
产出该类型），随后用户在发现行上点「安装」（SkillsPage.tsx:474-500 `handleInstall`）。

**但 backend host/mod.rs 没有注册 `discover_available_skills`**（实测 `reg!` 清单里 skill 系
只有 get_installed_skills / refresh_local_skill_metadata / uninstall_skill_unified /
toggle_skill_app / scan_unmanaged_skills / get_skill_repos / remove_skill_repo /
open_skill_dir / install_skill_unified）。所以真实进程里 QML 拿不到任何现成的
`DiscoverableSkill` 行——`install_skill_unified` 虽已注册却**无法从发现列表驱动**。

### 最小可行方案（本轮已落地的部分）

不臆造参数、不硬写假路径的前提下，把安装做成**表单**：
`SkillInstallDialog.qml` 让用户填 name/description/directory/repoOwner/repoName/
repoBranch/readmeUrl 七项 + 选 currentApp（claude/codex/gemini 三选），六项必填齐备才可提交，
组装成 DiscoverableSkill 交回 `doInstall()` 调 `install_skill_unified`。
另拉 `get_skill_repos`（已注册，返回 SkillRepo[] `{host,owner,name,branch,enabled}`）
作为来源信息展示基础。**完整方案仍需 backend 补注册 `discover_available_skills`**，
届时把表单替换为发现列表 + 逐行「安装」按钮即可（对话框已支持 `openFor(existingSkill)`
预填，切换成本很低）。

### 已修缺陷：信号名与基类冲突（2026-12-23 route-smoke）

首版把安装确认信号命名为 `signal accepted(var skill, string currentApp)`，与基类
`OverlayDialogCore.qml:48` 自带的 `signal accepted()` 重名 → 引擎报
`Duplicate signal name: invalid override of property change signal or superclass signal`
→ `Type SkillInstallDialog unavailable` → 级联 `SkillsPage unavailable` →
`AppShell unavailable` → `load_root` EXITCODE=2。**注意 qmllint 不报此错**（静态检查
不算引擎级的信号覆写判定），只有真实加载才暴露。

修法：改为 `signal installRequested(var skill, string currentApp)`（避开基类
accepted/rejected/closed 三个），SkillsPage 处理器同步改 `onInstallRequested`。

通用教训：**封装 PrismQML 对话框时自定义信号不得复用基类信号名**；已核对本页其余
组件无同类冲突（components/ConfirmDialog 的 dismissed、AppTextField 的 accepted 均
与其各自基类不冲突——后者是 Column 包装非控件继承）。

### 与上游的差异

- 上游 `useSkillInstallTargets.installTo`：多选应用时先装到第一个、再逐个
  `toggle_skill_app` 启用其余（非原子，useSkillInstallTargets.ts:53-77）。本页
  `currentApp` 只有单个目标（无多应用勾选 UI），故等价于单次调用；多目标逻辑未实现。
- 上游安装成功提示 `skillsPage.toast.installed`（`{{name}}`/`{{apps}}`）经
  `Theme.I18n.fmt` 插值，走 components/Toast。

## 错误态

任何命令 reject（含真实 backend「未注册的命令: xxx」——本轮命令大多尚未在后端
注册，属预期）→ 错误 Toast（标题=命令名，正文=后端消息）；列表/详情保留，刷新
按钮即重试入口。卸载部分走 ConfirmDialog（level error）。

## mock 覆盖（仅无 backend 上下文生效）

- fixture：2 条 InstalledSkill（claude/gemini 启用各一、codex 一条），字段形状
  对齐 types 定义（含 installedAt/updatedAt 毫秒时间戳）。
- registerMock 共 **6** 个：get_installed_skills / toggle_skill_app /
  uninstall_skill_unified / refresh_local_skill_metadata（原 4）+
  **install_skill_unified** / **get_skill_repos**（Phase 7 新增）。写操作直接改内存
  数组，重载可见效果。
- install_skill_unified mock 语义：按 DiscoverableSkill 造 InstalledSkill，
  `currentApp` 置真其余置假；同 directory 已存在抛「目录已被占用」；缺 directory 抛错
  （对应后端反序列化失败）。fixture `_discoverable` 两条仅作手动构造样本用。
- node 冒烟（临时脚本，跑完即删）**已通过**：注册齐全、正常安装 currentApp 独占启用、
  重复目录抛错、缺 directory 抛错、装到 gemini 时只 gemini 为真、get_skill_repos
  返回 2 条且字段为 `{host,owner,name,branch,enabled}`（对齐 services/skill.rs:117-133）。

## 验证状态

- qmllint Phase 7 终态：`pages/skills/*.qml` **0 Error / 24 Warning**
  （SkillsPage 22 + SkillInstallDialog 2；类别只有 missing-property×16 +
  unqualified×9，无新增类别）；全量 **0 Error / 336 Warning**（增量的 6 条来自其他
  会话同期改动的页面文件）。
- 信号改名后 mock 冒烟复跑通过（6 命令注册齐全、currentApp 独占启用、重复目录抛错）。
- route-smoke 由 rust-host 复验：rs8 12 键绿。
- **真实窗口渲染未验证**（本会话无 cargo/宿主）。

---

## 备份恢复入口接入（2026-12-24，get_skill_backups 只读）

### 选点（对照 docs/UI_COVERAGE.md 未使用清单 85 条）

排除过程：`get_preferred_tool_installation` 上游消费方在 AppsPage.tsx（pages/apps，
他人归属）；`get_auto_update_status` 上游更新 UI 的兄弟命令多数未注册、单接查询无
呈现面（第 21 轮已盘点）；`scan_unmanaged_skills`/`get_skills_migration_result`
分别属发现横幅与 App 级弹窗语义。**选定 `get_skill_backups`**：上游有完整对话框
UI（SkillRestoreDialog.tsx + UnifiedSkillsPanel.tsx:833-844 入口），契约自包含
（无参 → SkillBackupEntry[]）。

### 阻塞点与最小化决定（读源码，未猜）

上游对话框每行有 restore/delete 两按钮，但配套命令 `restore_skill_backup` /
`delete_skill_backup` 在 backend host/mod.rs **均未注册**（实现存在于
commands/skill.rs:63/:102，grep 全文件无 reg!）——真实进程调用会落「未注册的命令」。
故本接入为**只读列表对话框**：工具栏新增「从备份中恢复」按钮（文案 key
skills.restoreFromBackup.button 已核实）→ 打开前拉 get_skill_backups（失败 toast
且不开对话框，对齐上游 :836-841 refetch 抛错语义）→ 列表展示名称+目录/描述/
备份时间/备份路径（行内容对齐上游 SkillRestoreDialog.tsx:82-95；时间格式化
对齐 formatSkillBackupDate :8-13 的 Unix 秒 → 本地化串）。恢复/删除按钮留待
配套命令注册后补。

### 真实契约字段（读源码，未猜）

```rust
// backend/src/services/skill.rs:372-379（#[serde(rename_all = "camelCase")]）
pub struct SkillBackupEntry {
    pub backup_id: String,       // → backupId
    pub backup_path: String,     // → backupPath
    pub created_at: i64,         // → createdAt（Unix 秒，上游 ×1000 转 Date）
    pub skill: InstalledSkill,   // app_config.rs:145-…（id/name/directory/description…）
}
// host/mod.rs:560 reg_sync!("get_skill_backups") → commands::skill_backups()
//   → SkillService::list_backups()
```

### 改动文件

- SkillsPage.qml：头注释契约清单 +1 条；工具栏 +1 按钮；`_backupsLoading` 状态与
  `requestRestore()`；restoreDialog 实例挂载（overlayTarget 模式照抄安装对话框）。
- SkillRestoreDialog.qml（新增）：MaskedDialog 只读列表；openFor(backups) 归一
  非数组为 []；空态文案 skills.restoreFromBackup.empty；qmldir +1 行。
- mock.js：`_skillBackups` fixture（createdAt 为 Unix 秒）+ registerMock
  （返回深拷贝副本）。

### 验证

- qmllint 两文件：0 Error；Warning 类别 = missing-property/unqualified/index，
  三者全部为项目既有类别（index 类是 delegate 注入 index 的已知盲点，与
  SkillsPage 既有 delegate 同款；`--suppress-warnings index` 复计新文件独立
  告警 0 条新增非 index 类别）。全量 QML 0 Error。
- node mock 冒烟 8 项断言全过：数组形状/camelCase 键/createdAt 秒级/嵌套 skill
  字段/返回副本防污染；成功路径开对话框带数组、失败路径 toast 不开框、非数组
  归一为 []。临时脚本已清理。
- **真实窗口渲染未验证**（无 cargo/宿主）；restore/delete 按钮待
  restore_skill_backup/delete_skill_backup 注册后补（建议转 backend 会话）。


---

## 恢复/删除备份按钮接线（2026-12-24，backend 补注册后）

### 契约（读 host/mod.rs + args.rs，未猜）

```rust
// host/mod.rs:837-840  reg_sync!("delete_skill_backup") → commands::delete_skill_backup(backup_id) → bool
// host/mod.rs:841-844  reg!("restore_skill_backup") → skill_restore_backup(ctx, backup_id, current_app) → InstalledSkill
// args.rs:581-585  SkillBackupDeleteArgs   { backup_id }              camelCase → { backupId }
// args.rs:588-593  RestoreSkillBackupArgs  { backup_id, current_app } camelCase → { backupId, currentApp }
```

### 交互语义（逐条对齐上游 UnifiedSkillsPanel.tsx）

- **恢复**（handleRestoreFromBackup :844-866）：成功 → 关对话框 + toast success
  （name 取**返回值 installed.name**）+ 页面刷新列表；失败 → toast failed(描述=错误)。
  恢复目标应用 = 页面 `_appFilter`（上游 installTo 首个 target 的单应用简化，与本页
  app tab 过滤同款）。
- **删除**（confirmDeleteBackup :868-911）：确认弹窗（deleteConfirmTitle/Message，
  {{name}} 插值，嵌套 ConfirmDialog 为上游同款模式）→ 删除调用与重拉**各自独立 try**：
  无论成败都显式重拉 get_skill_backups（上游 :878-881 注释：remove_dir_all 可能部分
  完成，仅 invalidate 不够）；重拉失败不得把已完成的删除误报为失败（:884-889 只 log）；
  删除失败但重拉显示条目已不在 → 也关确认（:894-900）；原错误照报不吞。
- pending（restoring||deleting）时两行按钮同禁（上游 :112/:121 disabled={pending}）；
  忙态文案用 restoring/deleting key（已核实存在）。

### 改动文件

- SkillRestoreDialog.qml：三信号 restoreRequested/deleteConfirmed/refreshCompleted
  （命名避开基类 accepted/rejected/closed）、_restoring/_deleting/_pending、嵌套
  deleteConfirm + requestDelete/dismissDeleteConfirm、delegate 改上游同款两栏布局
  （信息列 + 恢复/删除按钮列）。
- SkillsPage.qml：doRestoreBackup/doDeleteBackup（链路复刻上游判定矩阵）、busy 属性
  接线到对话框、restoreDialog 实例接三信号；头注释契约清单 +2 命令。
- mock.js：delete_skill_backup（删内存条目、缺 id/未知 id 抛错、恒真返回）+
  restore_skill_backup（返回恢复后 InstalledSkill、currentApp 置真其余不动、
  双参数校验）。qmldir 无新类型未动。

### 验证

- qmllint 两文件：**0 Error / 59 Warning**——类别仍只有 missing-property×27 +
  unqualified×45 + index×5，全部既有类别（新增告警均为同款弱类型成员/Enums token/
  delegate 注入引用）；`--suppress-warnings index` 下复计无其他新类别。全量 QML
  **0 Error**。
- node mock 冒烟 **21 项断言全过**：restore 返回形状/currentApp 独占启用/双参数校验/
  未知 id 抛错；delete 删除生效/缺参/未知 id；删除判定矩阵 4 场景（成功关框、失败但
  gone 关确认+报原错、失败且条目仍在保留确认、成功+重拉失败仍关框）；9 命令注册齐全
  回归。临时脚本已清理。
- **真实窗口渲染未验证**（无 cargo/宿主）；确认弹窗嵌套 MaskedDialog 的层叠行为待
  真实进程验证。

---
## Skills 页人工验收步骤（K1–K10）

| # | 前置条件 | 操作 | 预期结果 | 命令（SkillsPage.qml:行） |
|---|---|---|---|---|
| K1 | 有已安装 skill | 打开 Skills 页 | 左侧列表显示 name；右侧详情（名称/描述/标识/仓库/目录/启用应用） | `get_installed_skills` :56 |
| K2 | 同上 | 点列表项 | 右侧详情随选中变化 | :328 `_selectedIndex` |
| K3 | 同上 | 切应用 tab 后拨动启用 | 该 skill 对应用的启用状态变化 | `toggle_skill_app {id,app,enabled}` :79 |
| K4 | — | 「添加 Skill」→ 填 name/description/directory/repoOwner/repoName → 提交 | 安装成功出现在列表 | `install_skill_unified` :109（对话框 SkillInstallDialog.qml） |
| K5 | — | 「从备份中恢复」→ 选一条备份恢复 | 恢复后列表出现该 skill | `get_skill_backups` :133 → `restore_skill_backup` :147（SkillRestoreDialog.qml） |
| K6 | 有备份条目 | 备份管理里删除一条 | 确认后消失 | `delete_skill_backup` :168 |
| K7 | 有 skill | 行内卸载 → 确认框 | 确认后消失 | `uninstall_skill_unified` :88 |
| K8 | — | 「刷新」类按钮/重进页面 | 本地元数据重扫，列表更新 | `refresh_local_skill_metadata` :67 |
| K9 | 详情面板可见 | 点「查看」（目录） | 文件管理器打开 skill 目录 | `open_skill_dir {directory}` :214 |
| K10 | backend 未就绪 | 打开页面 | 错误 Toast + 重试入口，页面不崩 | :56-67 catch |

### V1.2 增补验收（K11–K13，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 代码（SkillsPage.qml 行） |
|---|---|---|---|---|
| K11 | — | 在「搜索 skills.sh」输入 <2 字符后回车/点「搜索」 | 不发请求，显示"至少输入两个字符" | :109-114 短查询守卫（:112 文案）、:311-323 工具栏输入框+搜索按钮 |
| K12 | 网络可用 | 搜索一个常见词，再重复点「搜索」/翻页 | 首次搜索清空重查（resetOffset=true）；每次 `search_skills_sh {query, limit:20, offset:已累积数}`，结果按 key 去重后**追加**（同 key 不重复出现），计数标签实时更新 | :117-130 offset 计算与去重合并（:125-126 seen 表）、:366-367 计数标签 |
| K13 | 搜索结果有条目 | 点一条搜索结果 | 打开安装对话框并预填该 skill（name/directory/repoOwner/repoName/repoBranch），确认后走 install_skill_unified | :144-147 `requestInstall`、结果行 delegate → requestInstall 接线（:373+ Repeater） |

### V1.3 增补验收（K14–K16，2026-12-24）

| # | 前置条件 | 操作 | 预期结果 | 代码（SkillsPage.qml 行） |
|---|---|---|---|---|
| K14 | 宿主支持打开目录 | 工具栏「打开 Skills 目录」 | 文件管理器打开 CC Switch 配置目录下 skills（不存在先建）；失败只 toast；目录文本经 tooltip 可见（上游 SkillsStorageSheet.tsx:185-203 语义，本页以按钮承载——无迁移对话框） | :274-279 `openCcSwitchSkillsDir`、:385-390 按钮；skill.rs:249-258 |
| K15 | — | 页面加载 | `get_cc_switch_skills_dir` 静默预取目录字符串供按钮 tooltip；失败不提示不打挂页面 | :268-272 `loadCcSwitchSkillsDir`、:668 onCompleted 调用；skill.rs:243-245 |
| K16 | 在设置/别处删除过 skills 备份位置后回到本页 | 回到 Skills 页再点「从备份中恢复」 | 页面可见即预拉 get_skill_backups（失败静默），对话框列表为最新；上游连带刷新语义（useBackupManager.ts:79-87 invalidate ["skills","backups"]）在无全局缓存下由「Loader 切走销毁重进重建 + 本页 onVisibleChanged 预拉」覆盖 | :283-295 onVisibleChanged/_preloadBackups、:173-181 requestRestore 即时拉取 |

**已知限制（指挥官 2026-12-24 验收时接受）**：若用户停留在本页不动、别处（设置页备份管理）删除了 skills 备份位置，已打开的恢复对话框内容不会实时变化——重新打开对话框必为新数据。完全等价上游需全局事件通道，本批明确不做。

#### 资源
随包：`SkillsPage.qml` / `SkillInstallDialog.qml` / `SkillRestoreDialog.qml` / `mock.js` / `qmldir`。

---

## V1.2：skills.sh 公共目录搜索（search_skills_sh）

上游出处：命令 `src/lib/api/skills.ts:321-329 searchSkillsSh(query, limit, offset)`；
结果类型 `skills.ts:186-190 SkillsShSearchResult{skills, totalCount, query}`，条目
`skills.ts:174-183 SkillsShDiscoverableSkill{key, name, directory, repoOwner, repoName,
repoBranch, installs, readmeUrl?}`；交互 `hooks/useSkills.ts:692-703`（query ≥2 字符才发、
staleTime 5min）+ `components/skills/SkillsPage.tsx:68 SKILLSSH_PAGE_SIZE=20`、`:255-283`
（按 offset 分页、按 key 去重累积）。

实现（SkillsPage.qml）：工具行加搜索框 + 「搜索」按钮；`searchSkillsSh(resetOffset)` 在
query trim 后 <2 字符时提示"至少输入两个字符"不发请求；首页 reset 累积数组、翻页按
`_sshResults.length` 作 offset；结果按 `key` 去重追加（上游 accumulated useMemo 同语义）；
每条显示 name / installs / owner-repo / directory，点击条目走既有 `requestInstall()`
→ 安装对话框 → `install_skill_unified`（未新增安装路径）。加载中按钮文案"搜索中…"并禁用；
失败显示后端消息。

mock：`search_skills_sh` 返回两条固定结果（offset>0 返回空页模拟翻页到底）；短 query 抛错。


**契约核对（INVENTORY #7）**：入参 `{query, limit, offset}`——backend SearchSkillsShArgs
**无 rename_all**（host/args.rs:413-419），三键本就是小写单词，QML 传的正是这三个 ✓；
`limit/offset` 为 `usize`，QML 传整数 ✓。返回 `{skills, totalCount, query}`
（ServicesShSearchResult camelCase，services/skill.rs:350-356），条目字段 camelCase
（:359-370：key/name/directory/repoOwner/repoName/repoBranch/installs/readmeUrl?）——
QML 读 key/name/directory/repoOwner/repoName/repoBranch/installs，readmeUrl 不读 ✓。
⇒ 无需改动。

---

## V1.3 A 批：从 ZIP 安装 Skill（2026-12-24 已实施；下文为当时的方案稿）

**实施结果（2026-12-24）**

| 项 | 落点 |
|---|---|
| 入口 | 工具栏并列新增「从 ZIP 安装」按钮（裁决：不改现有布局），SkillsPage.qml:451-458。文案走 i18n 键 `skills.installFromZip.button` / `.installing`（prismqml 词典已有），忙态禁用并与 `_installing` 互斥。 |
| 流程 | SkillsPage.qml:289 `installFromZip()`：`open_zip_file_dialog` → 取消（null）**静默返回**（上游 :768-769 同语义）→ `install_skills_from_zip {filePath, currentApp: _appFilter}` → 四态提示 → 收尾 `load()` 重拉（对齐上游 onSettled）。~~`finally`~~ 已改为显式收尾＋
按上游收紧：**取消只复位忙态不重拉**（2026-12-25，见文末复核节）。 |
| 四态文案 | 全部走 Theme.I18n 既有键：skipped>0 → `allSkipped`/`skippedTitle` + `skippedItem` 逐条 + `skippedBody`；installed 空且 skipped 空 → `noSkillsFound`；1 个 → `skillsPage.toast.installed`；多个 → `installedMany`；异常 → `skills.installFailed` + 后端原文。 |
| mock | `mock.js` 注册 `open_zip_file_dialog`（选文件/取消 null/对话框失败三态）与 `install_skills_from_zip`（全成/部分 skipped/空 ZIP/抛错四态，预置结果队列 `pushZipInstallOutcome`）。切换函数在文末「V1.3 A 批测试钩子」区。跨 realm 用 `Object.prototype.toString` 判 Error（vm 上下文里 `instanceof` 不可靠）。 |

**验收条目（K17–K18）**

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| K17 | 宿主支持文件对话框 | 点「从 ZIP 安装」→ 选一个含 SKILL.md 的 zip | 安装成功 toast；列表刷新出现新 skill；取消对话框则无任何提示 | SkillsPage.qml:289 `installFromZip()`、:390-397 按钮；mock.js `open_zip_file_dialog` |
| K18 | zip 内有条目与已装同名 | 同上 | 同名条目被跳过并 warning 列出「directory（已被 X 使用）」；ZIP 无技能时 info 提示；失败时 error toast 且列表仍刷新 | SkillsPage.qml:289-341（四态分支）；文案键见上表 |

---

### 附：V1.3 A 批方案稿（实施前的调研记录，保留备查）

上游完整流程（按钮→选文件→命令→结果展示）：

1. **入口**：「添加 Skill」下拉菜单第二项「从 ZIP 安装」（UnifiedSkillsPanel.tsx:1069-1071，
   文案 zh.json `skillsPage.addMenu.zip`＝「从 ZIP 安装」；同菜单还有 发现/导入 两项）。
   点击前经 `beginWrite()` 写锁（:766，防并发写）。
2. **选文件**：`skillsApi.openZipFileDialog()` → `open_zip_file_dialog`（skills.ts:366-368；
   后端 import_export.rs:126-136：open 对话框 filter "ZIP / Skill" = ["zip","skill"]，
   无默认文件名）。**取消返回 null → 直接 return，无任何 toast**（UnifiedSkillsPanel.tsx:768-769）。
3. **安装**：`install_skills_from_zip {filePath, currentApp}`（skills.ts:370-377；后端
   skill.rs:364-377 `file_path/current_app` snake_case→serde camelCase；
   返回 `ZipInstallResult{installed: InstalledSkill[], skipped: ZipSkippedSkill[]}`，
   skipped 条目 `{directory, existingId, existingName}`，skills.ts:144-155）。
4. **结果展示**（UnifiedSkillsPanel.tsx:779-822 + useSkills.ts:614-635）：
   - skipped>0 → warning toast：全被跳过用 allSkipped 文案、部分用 skippedTitle+正文逐条列
     「directory（已被 name 使用）」（zh.json `skills.installFromZip.*`）。
   - installed 为空且 skipped 为空 → info toast「ZIP 文件中未找到技能（需包含 SKILL.md 文件）」。
   - installed 1 个 → success toast「已安装 name」；多个 → 「已安装 N 个」。
   - mutation onSettled 无论成败都 invalidate ["skills","installed"]/["unmanaged"]
     （ZIP 可能装了一半才失败）→ 我们侧对应成功后无条件 `load()` 重拉列表。
   - 异常 → error toast「安装失败：<原文>」。
5. **我们的通道差异**：headless 后 open 对话框走能力 A
   （INVENTORY:1690-1757 `pick_file(requestId, FileDialogRequest)` +
   `post_dialog_result(requestId, path|null)`，Qt 主线程弹 QFileDialog，超时 5min 按取消）。
   QML 调用形状不变，两条命令串行调用即可。

QML 侧需要的调用形状（按 INVENTORY V1.3 A 契约）：

```js
// 1) 选文件（filter 由 backend/宿主按 ("ZIP / Skill", ["zip","skill"]) 呈现；
//    QML 只传命令名——对话框参数在 host 侧组装，QML 不重复声明 filter）
function installFromZip() {
    _zipInstalling = true;                       // 按钮"安装中…"+禁用（对齐 beginWrite 写锁）
    Api.invoke("open_zip_file_dialog")           // → string|null；null=取消
        .then(function (filePath) {
            if (!filePath) { _zipInstalling = false; return; }   // 取消：静默，无 toast
            return Api.invoke("install_skills_from_zip",
                              { filePath: filePath, currentApp: control._appFilter });
        })
        .then(function (result, ok) {            // 第二步的结果（取消分支跳过）
            if (!ok || result === undefined) return;
            // result = {installed: [...], skipped: [{directory, existingId, existingName}]}
            // 分四态 toast（见上游 779-822），最后无条件 load() 重拉列表
        })
        .catch(function (e) { _notify.show("install_skills_from_zip", msg(e), "error"); })
        // Qt QML JS 引擎无 Promise.prototype.finally —— 收尾在 then/catch（及取消分支）各自置位
        //   success: _zipDone()
        //   error:   _zipDone()
        //   取消(!filePath): _zipDone(); return null
}
```

要点与待决：
- `currentApp` 用本页 `_appFilter`（当前 tab 应用），与上游 firstApp 语义一致
  （UnifiedSkillsPanel.tsx:772-775：多应用场景先装第一个再逐个 toggle，我们无多勾选 UI，
  等价单次调用——同 :144-147 requestInstall 的既有取舍）。
- 四态文案键（zh.json 已核）：`skills.installFromZip.noSkillsFound / allSkipped /
  skippedTitle / skippedBody / skippedItem(directory,name) / button / installing`、
  `skills.installFailed`。
- backend 的 open_zip_file_dialog / install_skills_from_zip 尚未注册进 host/mod.rs
  （commands 层原实现存在），A 批落地时改造；QML 形状不受影响。
- mock 需补两条：`open_zip_file_dialog` 返回假路径字符串（另留一条"取消"形态供冒烟）；
  `install_skills_from_zip` 返回 `{installed:[…], skipped:[…]}` 三形态
  （全成/部分跳过/空 ZIP）。
- 入口位置待裁决：上游在「添加」下拉菜单里；我们工具栏是平铺按钮（SkillsPage.qml:374-382），
  最小改法是并列加一个「从 ZIP 安装」按钮，或引入下拉。建议前者（不动现有布局）。
---

## V1.3 F 批：仓库管理＋令牌区＋未纳管扫描（2026-12-25 已实施）

决策层 data 未使用命令前 10 条第 10 项：`scan_unmanaged_skills · get_skill_repo_tokens ·
remove_skill_repo`（三条打包）。**注册状态逐条 grep 核实**（backend/src/host/mod.rs）：

| 命令 | 注册 | 位置 | 本批处置 |
|---|---|---|---|
| `get_skill_repos` | ✅ | :713 | 既有消费（安装对话框仓库来源），本批增加仓库管理面板消费 |
| `remove_skill_repo {owner,name}` | ✅ | :716-719 → args.rs:182-185 | **已接**（对话框内删除，带确认） |
| `get_skill_repo_tokens` | ✅ | :1060 → RepoTokenList{hosts, secureStorage}（services/skill_repo_tokens.rs:52-57 camelCase） | **已接**（对话框令牌区列表） |
| `scan_unmanaged_skills` | ✅ | :710 → UnmanagedSkill[]（app_config.rs:183-197 camelCase，description skip_serializing_if None） | **已接**（工具行「导入已有」按钮，空结果 toast / 非空列条目） |
| `open_external {url}` | ✅ reg_sync | :1616-1625（取 url/path 任一） | **已接**（仓库行「在浏览器打开」） |
| `add_skill_repo {repo}` | ❌ **未注册** | commands/skill.rs:289-302 有实现、Tauri lib.rs:1872 挂了、host/mod.rs reg! 缺失 | 已按上游契约接好（整对象入参 `{repo}`），真实后端会 reject；mock 实现等价语义供冒烟。**需后端补 reg!** |
| `set_skill_repo_token {host,token}` / `delete_skill_repo_token {host}` | ❌ **未注册** | commands/skill.rs:337/:351、lib.rs:1857-1858 | 同上：契约照上游接好（返回规范化主机名），待补 reg! |
| `import_skills_from_apps {imports}` | ❌ **未注册** | lib.rs:1859 | 未接（导入对话框整块依赖它；见下「未接项」） |
| `discover_available_skills {forceRefresh}` | ❌ **未注册** | commands/skill.rs:158 | 未接（既有安装链路的已知阻塞点，头注释已记） |

### 上游语义出处（逐字核对）

| 内容 | 上游文件:行 |
|---|---|
| 仓库面板整体（添加表单/列表/勾选停用/打开/删除） | components/skills/RepoManagerPanel.tsx:112-351 |
| URL 解析与 http 校验 | components/skills/repoUrl.ts:71-116（parseRepoUrl/isInsecureRepoUrl）、:123-139（tokenHostFromInput） |
| 添加/删除/停用的 toast 语义 | components/skills/SkillsPage.tsx:73-123 useSkillRepoActions |
| 令牌区（列表/保存/删除、secureStorage 文案分流） | components/skills/RepoTokenSection.tsx:31-200 |
| 未纳管扫描入口（空结果提示 vs 打开导入框） | components/skills/UnifiedSkillsPanel.tsx:721-735 handleOpenImport |
| 仓库管理入口菜单项 | UnifiedSkillsPanel.tsx:1098-1102（`skillsPage.moreMenu.repos`） |
| 挂载即拉仓库列表 | UnifiedSkillsPanel.tsx:2246-2270 RepoManagerContainer |

### 本端实现与偏离说明

- 新增 `SkillRepoDialog.qml`（MaskedDialog，`pragma ComponentBehavior: Bound`）承载
  上游 420 宽抽屉的三块内容：添加表单、仓库列表、访问令牌区。
  信号→页面函数接线（SkillRepoDialog.qml:48-51 addRequested/removeConfirmed/
  toggleRequested/openUrlRequested），toast 与刷新全在页面侧
  （SkillsPage.qml:262-364 openRepoManager/addRepo/removeRepo/setRepoEnabled/
  openRepoUrl/_reloadReposIntoDialog/scanUnmanaged）。
- **偏离 1（容器形态）**：上游是右侧抽屉（Sheet width=420），本端无抽屉组件 →
  用对话框（implicitWidth 460）。
- **偏离 2（入口形态）**：上游「仓库管理」在 MoreHorizontal 菜单里、未纳管扫描是
  挂载即扫＋横幅按钮；本端无下拉/横幅 → 平铺为工具行两个按钮「仓库管理」「导入已有」
  （SkillsPage.qml:585-600）。
- **偏离 3（识别计数）**：上游列表副行显示"识别到 N 个技能"来自
  `discover_available_skills`（未注册）→ 本端 count 恒 0（`_skillCounts` 注入点保留），
  README 头注释的同一阻塞点。
- **偏离 4（导入链）**：`scan_unmanaged_skills` 扫到条目后上游打开导入对话框
  （SkillImportDialog.tsx，走 `import_skills_from_apps`）。该命令未注册 → 本端只做
  「扫描＋把条目以 Toast 列出（目录＋发现于哪些应用，最多 8 条）」，不建导入对话框。
  空结果照上游 `skills.noUnmanagedFound`。
- **偏离 5（错误呈现位置）**：上游 add 失败写进表单内 FieldError（:157-158）、令牌
  失败同理（RepoTokenSection :60/:73）；本端照此——add 失败进 `_formError`，令牌失败进
  `_tokenError`，都不上 Toast。remove/toggle 失败才走 Toast（上游 :109/:118）。

### mock（mock.js）

新增六条：`add_skill_repo`（normalize host＋validate＋INSERT OR REPLACE 覆盖语义，
setAddRepoError 注入失败）、`remove_skill_repo`（删掉即 true、找不到抛错、
setRemoveRepoError）、`get_skill_repo_tokens` / `set_skill_repo_token` /
`delete_skill_repo_token`（host 小写归一化；delete 对不存在条目也算成功＝后端
SecretBackend 语义 skill_repo_tokens.rs:47；各自错误注入钩子）、
`scan_unmanaged_skills`（UnmanagedSkill[] fixture，含一条无 description 验证
skip_serializing_if 形状）、`open_external`（记调用表＋失败注入）。
fixtures 复位钩子 `resetRepos()`。

### 验收条目（K25–K32，2026-12-25；K17–K18 已被 V1.3 A 批 ZIP 条目占用，故从 K25 续号）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| K25 | 点工具行「仓库管理」 | 观察对话框 | 标题「管理技能仓库」；「添加技能仓库」表单（仓库 URL/分支占位文案取自词典）；「已添加的仓库」列出 mock 两条（anthropics/skills、obra/superpowers）；打开即拉一次 get_skill_repos | SkillsPage.qml:262-283 openRepoManager、SkillRepoDialog.qml:76-86 openFor |
| K26 | 同上 | 仓库 URL 填 `http://gitlab.example.com/group/x` 点添加 | 表单内红字「GitLab / Gitea 仓库只支持 https 地址」（不上 Toast）；填乱码则「无效的仓库 URL 格式」 | SkillRepoDialog.qml:217-236 addRepo、:202-207 _isInsecureRepoUrl |
| K27 | 同上 | URL 填 `owner/name` 或 `https://github.com/o/n.git`＋分支留空 | 新增成功、输入框清空、toast「仓库 o/n 已添加，识别到 0 个技能」；同 owner/name 再添加为覆盖不追加 | SkillsPage.qml:285-301 addRepo；mock add_skill_repo（INSERT OR REPLACE） |
| K28 | 列表有仓库 | 取消勾选某仓库 | 该仓库停用语义写回（enabled=false），副行改显示「已停用，不参与发现」；重新勾上恢复。**真实后端下因 add_skill_repo 未注册会 toast「错误」＋原文**（已知阻塞，见上表） | SkillRepoDialog.qml:336-339 勾选框、repoSubLine :464-475；SkillsPage.qml:319-327 |
| K29 | 列表有仓库 | 点删除图标→确认 | 确认框正文「删除仓库 owner/name」；确认后 toast「仓库 owner/name 已删除」且条目消失；取消无副作用 | SkillRepoDialog.qml:478-486 removeConfirm、SkillsPage.qml:303-317 |
| K30 | 同上 | 点「在浏览器打开」（Globe 图标） | 调 open_external {url: `https://<host>/<owner>/<name>`}；宿主不支持时 warning Toast | SkillsPage.qml:342-346；SkillRepoDialog.qml:209-211 repoWebUrl |
| K31 | 对话框下部「访问令牌」区 | 观察并保存令牌 | 列出已设令牌的主机（或「还没有设置访问令牌」）；说明文案按 secureStorage 二选一；站点/令牌任一为空 → 红字「请填写站点和令牌」；保存成功清输入并刷新列表。**写删两命令未注册 → 真实后端下报「错误」** | SkillRepoDialog.qml:88-150 令牌函数、UI :386-462 |
| K32 | 点工具行「导入已有」 | 观察 | 有未纳管条目 → info Toast「本机有 N 个 Skill 不在 CC Switch 管理中」＋逐条列目录与来源应用（最多 8 条）；无条目 → success「未发现需要导入的技能…」；命令失败 → error Toast | SkillsPage.qml:349-375 scanUnmanaged |

---

## V1.3 G 批：导入已有 Skill（import_skills_from_apps）＋discover 降级补齐（2026-12-25 已实施）

决策层下一批指令。开工核查：**上批报的四条未注册命令在本份拷贝里仍未落 reg!**
（import_skills_from_apps / discover_available_skills / add_skill_repo /
set+delete_skill_repo_token——只有 commands 实现与 Tauri lib.rs 挂载，host/mod.rs
reg! 缺失）。已向决策层报备后照上游契约先行接线，mock 实现等价语义；注册落地即真跑，
QML 侧无需再改。

### 上游语义出处（逐字核对）

| 内容 | 上游文件:行 |
|---|---|
| 导入对话框整体（打开全选/默认勾 foundIn/搜索过滤/提交 apps 组装） | components/skills/SkillImportDialog.tsx:31-263 |
| NATIVE_DIR_APPS＝pi/omp 不进候选 | SkillImportDialog.tsx:15-18 |
| IMPORT_APP_IDS＝APP_IDS_WITH.skills 去 pi/omp | config/appSpecs.ts APP_SPECS skills 能力位（claude-desktop/openclaw 为 false） |
| 提交 apps 组装（defaultApps 只给发现过它的应用；额外勾选给全部；openclaw/pi 显式 false 打头防漏字段） | SkillImportDialog.tsx:82-104 |
| handleOpenImport（空结果 toast noUnmanagedFound / 非空 setImportOpen(true)） | UnifiedSkillsPanel.tsx:721-735 |
| handleImport（成功关框＋importSuccess{count}；失败 common.error＋原文、框留着） | UnifiedSkillsPanel.tsx:737-748 |
| mutation onSuccess/onSettled（merge installed＋invalidate installed/unmanaged/repos/discoverable） | hooks/useSkills.ts:442-472、useSkills.helpers.ts:29-40 |
| useAddSkillRepo 的 discover_repo_skills 段（写库后单仓发现；catch→null；failures→repoFail.title warning；否则 addSuccess{count}） | hooks/useSkills.ts:491-521、SkillsPage.tsx:78-100 |
| describeRepoFailures（repoFail.item「{{repo}}（{{reason}}）」＋listSeparator 连接） | components/skills/repoFailures.ts:9-21 |
| skillErrorReason 兜底分支（非结构化错误→首行 trim，空→common.error） | lib/errors/skillErrorParser.ts:129-133 |

### 本端实现

- 新增 **SkillImportDialog.qml**（MaskedDialog，pragma Bound，宽 560 照上游）：
  打开即全选、应用默认勾「发现于」出现过的受管应用、搜索过滤（name/directory/foundIn
  标签）、全选/全不选、条目列表（勾选框＋name＋directory（与 name 不同才显示）＋
  「发现于：…」＋path tooltip）、应用两列选择区（FlowLayout columnCount:2）、
  取消/「导入 N 个」（空选择或导入中禁用）。提交组 ImportSkillSelection[]：
  `{ directory, apps: { openclaw:false, pi:false, ...IMPORT_APP_IDS 逐个布尔 } }`
  ——与上游 :92-99 逐字同构。文案键全部已在词典（skillsPage.import.* 全套核验存在）。
- SkillsPage.qml：scanUnmanaged 改为照上游开框（原来只弹计数 Toast，G 批升级为
  importDialog.openFor(items)）；新增 doImport(imports)（调
  import_skills_from_apps {imports} → 成功关框＋importSuccess{count}＋load()/loadRepos()/
  静默重扫（三 invalidate 等价）；失败 common.error＋原文、框留着；_importing 防重入
  ＝beginWrite 等价）；**addRepo 补齐 discover 降级**——写库成功后调
  discover_repo_skills {owner,name}：带 failures → warning repoFail.title＋逐条
  repoFail.item（describeRepoFailures 同构，reason 取 skillErrorReason 兜底分支：
  首行 trim，空→common.error）；无失败 → addSuccess{count=skills.length}；发现失败
  → count 按 0 报（上游 catch→null 同款分支）。
- **偏离说明**：①上游 HelpTip 悬浮提示（helpTitle/help、appsHelpTitle/appsHelp）本端
  无 HelpTip 组件 → 拼进相邻 Label 的 toolTipText；②上游导入成功后 merge 进缓存
  （onSuccess setQueryData）＋后台 invalidate 四键 → 本端以 load()/loadRepos()/静默
  重扫达成同等"重进即新数据"，不做增量 merge；③上游发现列表有本地缓存层
  （readLocalCache/generation）——本端页面级即拉即用，无缓存层（无对应需求）。

### mock（mock.js）

新增三条＋钩子：`import_skills_from_apps`（逐条造 InstalledSkill；同 directory
覆盖不追加；setImportError 注入失败；空数组合法回 []；缺 imports 报错）、
`discover_available_skills`（按当前 _repos 生成 DiscoverableSkill 条目，停用的跳过；
setDiscoverError/setDiscoverFailures 注入）、`discover_repo_skills`（单仓版；仓库
不存在/停用回空结果不报错——commands/skill.rs:183-185）。

### 验收条目（K33–K38，2026-12-25）

| # | 前置条件 | 操作 | 预期结果 | 代码（文件:行） |
|---|---|---|---|---|
| K33 | 本机有未纳管 Skill（mock fixture 两条） | 点工具行「导入已有」 | 扫描非空 → 打开「导入本机已有的 Skill」对话框，全部条目默认勾选，应用默认勾它们「发现于」里的应用；空结果则 toast「未发现需要导入的技能…」不进框 | SkillsPage.qml scanUnmanaged、SkillImportDialog.qml openFor |
| K34 | 对话框打开 | 搜索/name 过滤、点全选/全不选 | 过滤命中 name/directory/发现地标签任一；全 selectAll 作用于**全部**条目而非过滤结果；全不选后提交按钮禁用（「导入 0 个」灰） | SkillImportDialog.qml _visible/selectAll/submit enabled |
| K35 | 勾 2 条、调整应用勾选 | 点「导入 2 个」 | toast「成功导入 2 个技能」、对话框关闭、列表刷新出现两条；真实后端下因命令未注册报「错误」＋原文且框保留 | SkillsPage.qml doImport；mock import_skills_from_apps |
| K36 | 仓库管理对话框添加一个新仓库 URL | 确认添加 | 写库成功后自动单仓发现：发现带回 failures → warning「N 个仓库没有读到：owner/name（原因）」；否则 success「仓库 o/n 已添加，识别到 N 个技能」（N＝发现条数，不再恒 0）；发现本身失败 → 仍报添加成功、count 0 | SkillsPage.qml addRepo/_describeRepoFailures；useSkills.ts:491-521 同构 |
| K37 | 任意 | qmllint＋node 冒烟 | 两文件 0 Error（类别仅既有三类）；冒烟 194 ok / 0 fail / exit 0，G 区块断言导入三态（全部/部分失败/空选择）、覆盖语义、discover 双命令形状、addRepo 三分支接线、对话框六项行为断言 | tests/smoke/smoke-v13-abatch.mjs V1.3 G 区块 |
| K38 | backend 补 reg! 后 | 重跑真实链路 | QML/mock 无需改动即真跑：import 返回 InstalledSkill[] 进 toast 计数；discover_repo_skills 返回真实发现条数 | 本 README「开工核查」节 |

### 验证状态

- qmllint：SkillImportDialog.qml / SkillsPage.qml **0 Error**；警告类别仅既有的
  [missing-property]/[unqualified]（对照 SkillRestoreDialog/SkillRepoDialog 同款）。
- node 冒烟 `tests/smoke/smoke-v13-abatch.mjs`：**194 ok / 0 fail / exit 0**
  （F 批 169 条全保留，G 区块新增 25 条断言）。
- mock.js 语法通过（node new Function 校验）。
- **未验证**：真实窗口渲染；真实 backend 端到端（import/discover 两命令待补 reg!）。

### 验证状态

- qmllint（Qt 6.11.1）：`SkillRepoDialog.qml` / `SkillsPage.qml` / `McpPage.qml` 均
  **0 Error**；警告类别仅 `[missing-property]` / `[unqualified]` / `[index]`——三者都是
  本项目既有页面的既存类别（对照 SkillRestoreDialog.qml 11+26+3、PluginsPage 23+30），
  无新类别。
- node 冒烟 `tests/smoke/smoke-v13-abatch.mjs`：**169 ok / 0 fail / exit 0**，其中 V1.3 F
  区块断言 mcp resync 六态（缺省全量/排除项/指定子集/未知应用报错/部分失败/整批失败）
  与 skills 七条命令的形状、覆盖语义、失败注入，以及三处 QML 接线（调用形状、i18n 键、
  校验与归一化逻辑）。
- **未验证**：真实窗口渲染；真实 backend 端到端（add_skill_repo / set/delete_skill_repo_token
  / import_skills_from_apps 四条未注册，需后端会话补 reg! 后才能真跑）。

### 复核：data 会话对 ZIP 安装链的改动（2026-12-25）

data 扫 `Promise.finally` 时发现 Qt QML JS 引擎无 `Promise.prototype.finally`（真机报
`Property 'finally' ... is not a function`），而原 `.finally` 还兼管「取消选文件」分支的
收尾，故改为 `_zipDone()` 辅助函数、在三个出口各调一次。本会话复核结论：

**上游语义对照（UnifiedSkillsPanel.tsx:765-828 ＋ hooks/useSkills.ts:611-634）**

| 出口 | 上游行为 | 改后行为 | 一致？ |
|---|---|---|---|
| 取消（`if (!filePath) return`） | `finally { endWrite() }` 复位忙态；**不刷新列表**——刷新挂在 mutation 的 `onSettled` 上，而取消时 mutation 根本没被调用，故 onSettled 不触发 | ~~`_zipDone()` 复位 ＋ `load()` 重拉~~ → **已收紧**为只复位 | ✅（收紧后） |
| 成功 | endWrite 复位；onSettled invalidate 两个 query ⇒ 列表刷新 | 复位 ＋ 重拉 | ✅ |
| 失败（reject） | endWrite 复位；onSettled 注释明写「装了一半才失败也要刷新」（useSkills.ts:623-624）⇒ 刷新 | 复位 ＋ 重拉 | ✅ |
| 取消静默 | `:768-769` 直接 return，无 toast | 无 toast | ✅ |
| 重入保护 | `beginWrite()` 挡住重入 | `if (control._zipInstalling) return`（:501） | ✅ |

**唯一差异（已按裁决收紧）**：收紧前取消路径多做了一次列表重拉。改前 `.finally` 也会跑
`load()`，所以那不是 data 引入的新偏离，而是「把原来的隐式行为显式化」时一并保留了它。
**2026-12-25 指挥官裁决定案：照搬上游语义**——理由①项目口径是照搬上游；②这处多余重拉
是我们移植时带进来的，不是用户已习惯的行为；③改动一行、用户看不出差别，不属于「修 bug
改变原有行为」需征得用户同意的情形。

实施：取消分支两处出口都改为只复位忙态、不再调 `_zipDone()`——
`:519` `if (!filePath) { control._zipInstalling = false; return null }`，以及第二跳
`:527-531` `if (result === undefined || result === null) { control._zipInstalling = false; return }`。
`_zipDone()`（含 `load()`）现在只在成功与失败两条真跑到 mutation 的路径上使用，与上游
「endWrite 无条件 ＋ onSettled 只在 mutation 被调用后触发」的结构一一对应。

**验证方法（非读代码断言）**：脚本 `tests/smoke/smoke-skill-zip-exits.mjs`（**常驻回归**，
指挥官指定保留）把 `installFromZip` 函数体从 QML 源码里抠出来在 vm 里真跑，stub 掉
Api/Theme/_notify，数每个出口的忙态复位次数、`load()` 调用次数、toast 条数与发出的命令。
五组用例全过：S1 取消（复位恰好 1 次／不发安装命令／无 toast／**load 调用 0 次**）、
S2 成功（复位 1 次／恰一条 toast／重拉）、S3 失败（复位 1 次／仅一条 error toast／重拉）、
S4 空串路径同取消（含 load 0 次）、S5 进入即置忙（写锁生效）。
