# 人工验收执行脚本（约 85 分钟）

> 面向**用户亲自上手**的一轮人工验收。全部条目取自 [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md)
> （共 186 条），本文只做挑选、排序与计时，**不新造条目**——每条的完整前置/操作/预期
> 以清单原文为准，本文给的是「按什么顺序做、每段看什么」。
>
> 本轮覆盖 **143 条**（§1–§5 主动验 127 条、§6 条件性 7 条、§7 条件受限 9 条），其余
> **43 条**列为「不在本轮」（文末附录，多为数据前提依赖或与其它条目语义重复）。
> 划分经脚本核对：143 + 43 = 186，无遗漏、无重复计入。最后更新 2026-12-25
> （第三批合并：会话恢复/删除多选、仓库管理、SQL 备份与配置目录链、请求日志与计费来源）。
>
> **适用对象**：含 V1.3 A 批（文件对话框/reveal）的发布包。**若用的是不含 A 批的旧包
> （如 199 版）**，第 4 段里依赖 `open_file_dialog`/`save_file_dialog` 的条目会因命令未
> 注册而失败——那些记 **N/A（能力未随包）**，不算缺陷。
> 另有 9 条依赖 backend 尚未注册的命令，见第 7 段的逐条说明。

---

## 0. 准备（约 5 分钟，只需做一次）

### 0.1 起一个干净实例

**不要双击 exe**（exe 内嵌构建机的 `CARGO_MANIFEST_DIR`，换机找不到 QML）。一律走包内
`run.cmd`，并在启动前把数据目录指到临时位置，使这轮点击不污染你的真实数据：

```powershell
$pkg = "<项目根>\dist\cc-switch-prismqml-v0.1.0"
$home_ = Join-Path $env:TEMP ("ccs-manual-" + (Get-Date -Format 'yyyyMMdd-HHmm'))
New-Item -ItemType Directory -Path $home_ -Force | Out-Null
$env:CC_SWITCH_TEST_HOME = $home_
& "$pkg\run.cmd"
```

要点：
- `$home_` 每轮换新名字最稳（避免读到上一轮的库）。想复现干净初态就换一个名字重开。
- 想事后清理：删掉 `$home_` 即可；包内 `<pkg>\data\` 也可整删重建。
- 真实数据目录是 `%USERPROFILE%\.cc-switch`。**验收过程中它不应被写**——若你发现它在变，
  说明隔离没生效，停下来告诉我。

### 0.2 每段要特别看的视觉点（贯穿全程）

看什么 | 合格标准 |
|---|---|
对话框位置与遮挡 | 弹出在**屏幕中央**、盖住主窗；主窗应变暗/失活（模态），关掉后恢复 |
提示条（Toast） | 出现在窗口内不遮挡关键控件、数秒自动消失、文案含具体名称/路径而非空白或 `{{var}}` 未替换 |
空态 | 列表为空时显示友好文案（不是空白页、不是「undefined」），且有明确下一步动作 |
错误态 | 红/黄卡片带**后端原文**与「重试」按钮，点重试真的重试；页面不白屏不崩 |
布局 | 无控件重叠/截断/错位；中英文混排不换行炸版；图标不缺字（□ 形） |
卡顿感 | 点击后 1 秒内有反馈；列表滚动不掉帧；切页不闪黑 |

发现任何一条不合格：**截图 + 记下编号**填进文末回填表。

---

## 1. 启动与外壳（7 条 · 约 6 分钟）

条目：**SHELL-1 … SHELL-7**（SHELL-8 见 §6 条件性清单）。

顺序就按 SHELL-1→7 走：逐个点侧栏每一项（应用分组三项 + 七个全局项 + apps/settings），
确认每次切页正确、页头图标与标题跟着变；再点页头明暗切换、去设置页外观分区分试三种主题
与各设计皮肤；最后重启一次程序看初始选中是否落在第一项。

**本段重点看**：切页有无闪黑/残影；主题切换后**所有页面**（不只当前页）配色是否同步，
尤其自定义卡片背景、图表线条、Toast 底色；侧栏选中高亮是否唯一。

---

## 2. 只读浏览与筛选（44 条 · 约 18 分钟）

只打开、只看、只筛选，不改任何数据。目标是把十类页面各过一遍，确认渲染与筛选正常。

页面 | 条目 |
|---|---|
Providers | PROV-1、PROV-2 |
Sessions | SES-1、SES-2、SES-3 |
Apps | APP-1、APP-2、APP-6 |
Auth | AUTH-1、AUTH-2 |
MCP | MCP-1、MCP-2、MCP-10 |
Skills | SKILL-1、SKILL-2、SKILL-11、SKILL-15 |
Prompts | PRMPT-1、PRMPT-2、PRMPT-3 |
Plugins | PLUG-1、PLUG-2、PLUG-7 |
Usage | USAG-1、USAG-2、USAG-3、USAG-4、USAG-5、**USAG-7、USAG-8、USAG-10、USAG-12、USAG-13** |
Settings | SET-1、SET-12、SET-17、SET-20、**SET-25、SET-26、SET-28、SET-32、SET-33** |
Tray | TRAY-1、TRAY-2 |

**本段新增的只读观察点（2026-12-25 第三批）**：

- **请求日志表**（USAG-7/8/10/12）：十列与表头对齐、金额带 `$`、时间为 MM-dd HH:mm；
  超过 20 条时出现分页条并显示「共 N 条记录」与页码；首页/末页对应按钮禁用；
  providerName 缺失的行显示 providerId 而非空白。
- **计费模式来源 + 定价目录同步块**（USAG-13）：每应用一行「请求模型 / 返回模型」；
  同步块显示目录来源、自动同步开关、上次同步日期。
- **存储位置分组与 db 备份**（SET-25/26/28/33）：打开设置页时「存储位置」显示当前配置
  目录且**没有**「保存」按钮；手改路径后才出现「保存」；「恢复默认目录」清空输入框；
  「数据库备份」分组显示现有备份行或空态「暂无备份」。
- **非目录类改动不弹重启提示**（SET-32）：改一个普通开关保存，**不应**弹「需要重启应用」。

**本段重点看**：
- **Usage 图表**：趋势图有曲线且坐标轴可读；长区间数据经过降采样（点数不多于 240），
  缩放/悬停 tooltip 正常；切时间预设（今日/7 天/30 天）后曲线确实变化。
- **列表排序与徽标**：Providers「使用中」徽标唯一、删除按钮对当前项禁用并给原因；
  Sessions 按最后活跃时间倒序。
- **筛选即时性**：搜索框输入即过滤，清空即恢复；无结果显示「没有匹配的会话」而非空白。
- **空态**：Auth 各平台若无账号应显示空态文案；Plugins「发现」视图计数与实际条目一致。
- **定价/统计区块**：模型定价表与 provider 统计表在无数据时有占位或错误态，不是空白表格。

> SET-20 在本段只看「SQL 导入导出」分组的渲染（说明行 + 两枚按钮、无状态卡片）；
> 它的实际点击动作在第 4 段（SET-21 / SET-24）。

---

## 3. 低风险写操作（50 条 · 约 28–32 分钟）

**全部在 §0 的隔离 HOME 下做**——增删改都落在那里，删错也不心疼。建议按下表分组连着做，
每组做完确认一次结果再继续。

组 | 条目 | 做什么 |
|---|---|---|
Providers | PROV-3、PROV-4、PROV-5、PROV-8、PROV-9、PROV-10、PROV-11 | 切换供应商 → 添加（先试名称留空看校验，再填合法值保存）→ 编辑改名 → 上移下移 → 删除非使用中项 → 导入默认配置 |
Apps | APP-3、APP-4 | 切「侧栏中/已隐藏」开关；逐个隐藏到只剩一个，确认最后一个不能再隐藏 |
MCP | MCP-3、MCP-4、MCP-5、MCP-6、**MCP-15、MCP-16** | 单行启停 → 新增一条 → 删除 → 「全部启用/停用」批量 → **「按这里的开关重写各应用配置」**（成功计数 toast；部分失败时 warning 列出应用名，整批失败时 error 带原文） |
Prompts | PRMPT-4、PRMPT-5、PRMPT-7、PRMPT-8 | 名称留空校验 → 正常新增 → 启用/禁用切换 → 删除 |
Skills | SKILL-3、SKILL-7、SKILL-8、**SKILL-19、SKILL-20、SKILL-21、SKILL-22、SKILL-23、SKILL-25、SKILL-26** | 切应用 tab 后拨动启用 → 卸载（带确认）→ 刷新元数据 → **仓库管理：打开对话框看列表 → URL 校验（`http://…` 应红字提示走 https、乱码给格式错）→ 填 `owner/name` 添加 → 取消勾选某仓库看副行改「已停用，不参与发现」再勾回 → 删除一条（确认框）→ 访问令牌区读写 → 「导入已有」扫描**。⚠ SKILL-20/21/22/25 依赖未注册命令，见第 7 段说明 |
Plugins | PLUG-4、PLUG-5 | 启停开关 → 卸载（带确认） |
Settings | SET-2、SET-4、SET-5、SET-6、SET-7、**SET-29、SET-34、SET-35、SET-36、SET-37、SET-38** | 改任一开关后保存 → 五个普通开关各拨一次 → 关诊断日志看级别卡禁用 → 选日志级别 trace → Codex 会话压缩开关 → **改配置目录并保存（弹重启提示，点「稍后重启」）→ db 备份：立即备份 / 重命名（空名不应发命令）/ 删除（确认后消失）→ 全局代理地址改后保存、再清空点「清除」** |
Usage | USAG-6、**USAG-9** | 人为让某区块加载失败点「重试」确认恢复 → **切应用筛选后汇总卡/趋势图/请求日志三者同时刷新且日志回到第 0 页** |
Sessions | SES-7、**SES-19、SES-20、SES-21、SES-22、SES-23** | 打开会话详情后点「关闭」回到纯列表 → **行内删除（确认框取消无副作用 / 确认后消失）→ 进多选态（统计栏与勾选框出现、恢复按钮隐藏）→ 勾 2 条批量删除 → 观察 copilot/agy 行的禁用勾选框与各自提示语** |

**本段重点看**：
- **确认对话框**：删除类必弹确认，标题/正文含具体名称；点「取消」真的什么都不发生。
- **乐观更新与回滚**：保存失败时状态应退回原值而不是停在"以为成功"的样子。
- **持久化**：每类改动**重启程序后再看一遍**是否还在（Settings 的开关尤其要看）。
- **顺序按钮边界**：列表首项的「上移」、末项的「下移」应禁用。
- **忙态**：连点同一按钮不应重复提交（按钮变禁用或有 loading）。

---

## 4. 系统层副作用（22 条 · 约 20 分钟）🖥

这一段会真的动你的系统：文件管理器弹出、注册表/启动项、文件与保存对话框、**起终端**、
**重启应用**、剪贴板。
**仍在隔离 HOME 下跑**，但这些动作本身会落到系统层，无法用环境变量完全隔离——
SET-3（开机自启）会真改系统自启状态，SET-31 会真的重启整个应用，
**这两条放在本段最后做**（重启会带走前面所有 UI 状态）。

条目 | 动作落在哪 |
|---|---|
SES-12 | 文件管理器定位到会话项目目录（reveal） |
SES-13 | 保存对话框 → 导出 Markdown |
**SES-15** | 观察会话行的双按钮（macOS 才有「在 <终端> 中恢复」；Windows 上只应有「复制恢复命令」） |
**SES-16** | **起终端**：点「在 <终端> 中恢复」→ 终端窗口打开并跑恢复命令 |
**SES-17** | 终端打不开时的回落：命令进剪贴板 + 报错 toast（可用 mock `setLaunchError` 复现） |
**SES-18** | **剪贴板**：点「复制恢复命令」后粘到记事本核对内容 |
SKILL-9 | 文件管理器打开 skill 目录 |
SKILL-14 | 文件管理器打开 CC Switch 配置下的 skills 目录 |
SKILL-17 | 打开文件对话框选 zip → 从 ZIP 安装 |
**SKILL-24** | **浏览器**：仓库行点 Globe 图标，用默认浏览器打开仓库主页 |
SET-3 | 系统自启（注册表/启动项）——**验完拨回** |
SET-14 | 文件管理器定位日志文件 |
SET-15 / SET-16 | 打开备份类别目录；连点两个不同按钮看互斥禁用 |
SET-21 | 打开文件对话框选 .sql |
SET-24 | 保存对话框导出 SQL 备份 |
**SET-25 / SET-26 / SET-28** | 「存储位置」分组：读当前配置目录、手改路径出「保存」、恢复默认清空 |
**SET-27** | **「浏览目录」走目录选择器**（受 A 批 comdlg32 已知问题影响，见下） |
**SET-29 / SET-31** | 改目录保存后弹重启提示；点「立即重启」**真的重启应用** |

**当前已知风险**：A 批文件对话框曾在调用时于 `comdlg32.dll` 崩溃（进程直接退出）。
若你在这段的**对话框类**条目（SES-13、SKILL-17、SET-21、SET-24、**SET-27**）遇到程序消失，
记为「阻塞（已知 comdlg32 崩溃）」而非新缺陷，并把崩溃时机告诉我。

**本段重点看**：对话框居中且主窗变暗；导出的文件真的出现在你选的位置且能用对应程序打开；
文件名符合预期（Markdown 用会话标题清洗名、SQL 用 `cc-switch-export-<时间戳>.sql`）；
取消对话框后界面**毫无变化**、不留半选中状态。
新增关注：**SES-18 复制的内容必须与列表显示的恢复命令一致**（可粘贴核对）；
**SET-27 取消目录选择器后输入框保持原值**；**SET-31 重启后设置仍在**（配置目录改动已落盘）。

---

## 5. 需网络或真实账号（7 条 · 约 8 分钟，可选）🌐

离线环境可整段跳过，在回填表里整段标「未验（离线）」。

条目 | 需要什么 |
|---|---|
AUTH-7、AUTH-8 | Codex/Claude 等平台的浏览器授权流（要能完成一次登录） |
PLUG-3、PLUG-6 | 本机装了 plugin CLI，且市场可访问（安装/刷新市场） |
PROV-15 | 端点测速——会真发 HTTP 请求 |
PROV-16 | 拉取模型列表（agy/opencode） |
SKILL-12 | skills.sh 搜索（分页去重要联网多翻一页才看得出） |

**本段重点看**：登录对话框里的验证码大字号清晰可复制、授权链接可点可复制；轮询期间
取消后不再残留请求；网络失败时给的是可读错误而不是空白或英文堆栈。

---

## 6. 条件性条目（7 条 · 通常记 N/A）

这六条验证的是「后端命令未注册时的错误路径」。在正式包里这些命令**都已注册**，所以
默认不会触发。处理方式二选一：① 直接记 **N/A（命令已注册，路径不可达）**；② 若想实际
看到错误路径，临时把对应命令名在后端注释掉重编再验（成本高，本轮不建议）。

条目：**SES-8、MCP-11、SKILL-10、PLUG-8、TRAY-5、SHELL-8、PROV-13**。

其中 **PROV-13** 需说明：它验证的是「别处切换供应商 / 官方卡变化时当前 tab 自动刷新」，
在单实例人工验收里本可手动触发，但它同时也覆盖跨窗口/托盘侧的刷新路径——与清单原文
「无需手动」的判据不完全等价，故按条件性条目处理：能自然触发就验、不能就记 N/A，
**不作为通过/失败判据**（与 §7 同口径）。

---

## 7. ⚠ 条件受限条目（原 9 条 → 现 1 条 · 2026-12-25 逐条重核后）

**状态变更（指挥官裁决「已注册的去 ⚠」）**：下表九条中，**八条的缺失命令已全部落盘注册**，
其 ⚠ 标记与「记 N/A」的豁免**均已解除**——这些条目改按正常预期值验收，见各行的
「现在怎么验」列。仍带 ⚠ 的只剩 **PROV-17**（命令齐，缺的是运行期证据）。

判定方法不变：`grep -cE "reg(_sync)?!\(\s*\"<cmd>\"" backend/src/host/mod.rs`，非 0 即已注册。

条目 | 原缺哪条命令 | 现状（2026-12-25 实测） | 现在怎么验 |
|---|---|---|---|
**SET-13** | `get_proxy_stack` | ✅ 已注册 mod.rs:887；且 ProvidersPage.qml:170 已接线消费、CodexStaleNotice.qml 提示条就位 | **转为常规可验**：进 Providers 页 Codex 应用，提示条可见时点关闭（unverified 类才发命令）。见 §10.1 的 P22–P26 |
**PROV-17** | （命令齐，待联调） | ⚠ 仍未解除：configImported 跨页刷新依赖 `_findAppRoot()` 沿 parent 链命中根对象，README 明载运行期是否命中待宿主联调 | 可以试（设置页做一次 SQL 导入后回 Providers 页看列表是否刷新），但**结果不作通过/失败判据** |
**AUTH-15** | `agy_account_open_login_terminal` | ✅ 已注册 mod.rs:1610 | 常规可验：Antigravity 终端形态登录的重开按钮点下去应真的起终端，不再报「未注册的命令」 |
**SKILL-20** | `add_skill_repo` | ✅ 已注册 mod.rs:1629 | 表单侧 URL 校验照旧可验；**提交路径现在也能验到底**（成功添加而非错误 toast） |
**SKILL-21** | `add_skill_repo` | ✅ 同上 | 常规可验：添加成功/同 owner/name 覆盖不追加，都能真验 |
**SKILL-22** | `add_skill_repo` | ✅ 同上 | 常规可验：取消勾选 → 副行改「已停用」，不再 toast 错误 |
**SKILL-25** | `set_skill_repo_token`、`delete_skill_repo_token` | ✅ 均已注册 mod.rs:1633 / :1637（读侧本就已注册） | 常规可验：写与删都不再报「错误」 |
**SET-38** | `get_global_proxy_url` | ✅ 已注册 mod.rs:1669 | 「清除」行为照旧验；首屏读取现在也正常 |
**SET-39** | `get_global_proxy_url` | ✅ 同上 | **预期已改**：不再是「空输入框 + warning toast」，而是反映已存的全局代理值（无值时为空） |

> 另：**USAG-14 / USAG-15** 原也带 ⚠（`get_request_detail`，已注册 mod.rs:1665），
> 但其说明写在 §9 而非本节，已在 §9.2 就地摘除 ⚠。清单侧 ⚠ 计数同步 11 → **1**。

---

## 8. 结果回填表

逐条填：**通过 / 失败 / 阻塞 / N/A**；失败与阻塞必须写问题描述并留截图路径。

| 编号 | 结果 | 问题描述 | 截图路径 |
|---|---|---|---|
| SHELL-1 |  |  |  |
| SHELL-2 |  |  |  |
| SHELL-3 |  |  |  |
| SHELL-4 |  |  |  |
| SHELL-5 |  |  |  |
| SHELL-6 |  |  |  |
| SHELL-7 |  |  |  |
| PROV-1 |  |  |  |
| PROV-2 |  |  |  |
| SES-1 |  |  |  |
| SES-2 |  |  |  |
| SES-3 |  |  |  |
| APP-1 |  |  |  |
| APP-2 |  |  |  |
| APP-6 |  |  |  |
| AUTH-1 |  |  |  |
| AUTH-2 |  |  |  |
| MCP-1 |  |  |  |
| MCP-2 |  |  |  |
| MCP-10 |  |  |  |
| SKILL-1 |  |  |  |
| SKILL-2 |  |  |  |
| SKILL-11 |  |  |  |
| SKILL-15 |  |  |  |
| PRMPT-1 |  |  |  |
| PRMPT-2 |  |  |  |
| PRMPT-3 |  |  |  |
| PLUG-1 |  |  |  |
| PLUG-2 |  |  |  |
| PLUG-7 |  |  |  |
| USAG-1 |  |  |  |
| USAG-2 |  |  |  |
| USAG-3 |  |  |  |
| USAG-4 |  |  |  |
| USAG-5 |  |  |  |
| SET-1 |  |  |  |
| SET-12 |  |  |  |
| SET-17 |  |  |  |
| SET-20 |  |  |  |
| TRAY-1 |  |  |  |
| TRAY-2 |  |  |  |
| PROV-3 |  |  |  |
| PROV-4 |  |  |  |
| PROV-5 |  |  |  |
| PROV-8 |  |  |  |
| PROV-9 |  |  |  |
| PROV-10 |  |  |  |
| PROV-11 |  |  |  |
| APP-3 |  |  |  |
| APP-4 |  |  |  |
| MCP-3 |  |  |  |
| MCP-4 |  |  |  |
| MCP-5 |  |  |  |
| MCP-6 |  |  |  |
| PRMPT-4 |  |  |  |
| PRMPT-5 |  |  |  |
| PRMPT-7 |  |  |  |
| PRMPT-8 |  |  |  |
| SKILL-3 |  |  |  |
| SKILL-7 |  |  |  |
| SKILL-8 |  |  |  |
| PLUG-4 |  |  |  |
| PLUG-5 |  |  |  |
| SET-2 |  |  |  |
| SET-4 |  |  |  |
| SET-5 |  |  |  |
| SET-6 |  |  |  |
| SET-7 |  |  |  |
| USAG-6 |  |  |  |
| USAG-7 |  |  |  |
| USAG-8 |  |  |  |
| USAG-9 |  |  |  |
| USAG-10 |  |  |  |
| USAG-11 |  |  |  |
| USAG-12 |  |  |  |
| USAG-13 |  |  |  |
| SES-7 |  |  |  |
| SES-12 |  |  |  |
| SES-13 |  |  |  |
| SES-15 🖥 |  |  |  |
| SES-16 🖥 |  |  |  |
| SES-17 🖥 |  |  |  |
| SES-18 🖥 |  |  |  |
| SES-19 |  |  |  |
| SES-20 |  |  |  |
| SES-21 |  |  |  |
| SES-22 |  |  |  |
| SES-23 |  |  |  |
| SES-24 |  |  |  |
| SKILL-9 |  |  |  |
| SKILL-14 |  |  |  |
| SKILL-17 |  |  |  |
| SKILL-19 |  |  |  |
| SKILL-20 |  |  |  |
| SKILL-21 |  |  |  |
| SKILL-22 |  |  |  |
| SKILL-23 |  |  |  |
| SKILL-24 🖥 |  |  |  |
| SKILL-25 |  |  |  |
| SKILL-26 |  |  |  |
| AUTH-13 🖥 |  |  |  |
| AUTH-14 |  |  |  |
| AUTH-15 |  |  |  |
| AUTH-16 |  |  |  |
| MCP-15 |  |  |  |
| MCP-16 |  |  |  |
| SET-3 |  |  |  |
| SET-14 |  |  |  |
| SET-15 |  |  |  |
| SET-16 |  |  |  |
| SET-21 |  |  |  |
| SET-24 |  |  |  |
| SET-25 🖥 |  |  |  |
| SET-26 🖥 |  |  |  |
| SET-27 🖥 |  |  |  |
| SET-28 |  |  |  |
| SET-29 🖥 |  |  |  |
| SET-30 |  |  |  |
| SET-31 🖥 |  |  |  |
| SET-32 |  |  |  |
| SET-33 |  |  |  |
| SET-34 |  |  |  |
| SET-35 |  |  |  |
| SET-36 |  |  |  |
| SET-37 |  |  |  |
| SET-38 |  |  |  |
| SET-39 |  |  |  |
| AUTH-7 |  |  |  |
| AUTH-8 |  |  |  |
| PLUG-3 |  |  |  |
| PLUG-6 |  |  |  |
| PROV-15 |  |  |  |
| PROV-16 |  |  |  |
| SKILL-12 |  |  |  |
| SES-8 |  |  |  |
| MCP-11 |  |  |  |
| SKILL-10 |  |  |  |
| PLUG-8 |  |  |  |
| TRAY-5 |  |  |  |
| SHELL-8 |  |  |  |
| PROV-13 |  |  |  |
| SET-13 |  |  |  |
| PROV-17 ⚠ |  |  |  |

### 分段统计

| 段 | 内容 | 条数 | 预计耗时 |
|---|---|---|---|
| 1 | 启动与外壳 | 7 | ~6 min |
| 2 | 只读浏览与筛选 | 44 | ~18 min |
| 3 | 低风险写操作（隔离 HOME） | 50 | ~28–32 min |
| 4 | 系统层副作用 🖥 | 22 | ~20 min |
| 5 | 需网络/账号 🌐（可选） | 7 | ~8 min |
| 6 | 条件性（通常 N/A） | 7 | — |
| 7 | ⚠ 条件受限（命令未注册 / 待联调） | 9 | — |
| **合计覆盖** | | **143** | §1–§5 实做 127 条 ≈ 84 min（跳过第 5 段则 ≈76 min）；§6+§7 共 16 条只记 N/A、不计时 |
| 附录 | 不在本轮 | 43 | — |
| | **清单总数** | | **186** |

---

## 附录：不在本轮的 43 条

这些不是被忽略，是本轮时间盒装不下或依赖特定数据前提。需要时按编号从清单单独验。

| 页面 | 未入选条目 | 主要原因 |
|---|---|---|
| Providers | PROV-6、PROV-7、PROV-12、PROV-14 | 预设填充/编辑器预览为辅助路径；P12 需库里存在读不出来的行；P14 需 live 配置成员数据。（PROV-13 已移入第 6 段，见该段说明） |
| Sessions | SES-4、SES-5、SES-6、SES-9、SES-10、SES-11、SES-14 | 需真实会话内容（流式加载、四类消息块渲染、长列表滚动、图片块、导出内容对拍）——数据前提强于点击本身 |
| Apps | APP-5 | 点卡片跳转供应商页（与 SHELL-2 语义重叠） |
| Auth | AUTH-3、AUTH-4、AUTH-5、AUTH-6、AUTH-9、AUTH-10、AUTH-11、AUTH-12 | 多数需已有多个授权账号；U12 需 Claude 平台返回登录开关状态 |
| MCP | MCP-7、MCP-8、MCP-9、MCP-12、MCP-13、MCP-14 | 需本机有未纳管 MCP、以及连通性检查的真实后端响应 |
| Skills | SKILL-4、SKILL-5、SKILL-6、SKILL-13、SKILL-16、SKILL-18 | 需备份条目/已装 skill 数据；K13 依赖搜索结果（联网） |
| Prompts | PRMPT-6 | 编辑已有条目（与 PRMPT-5 新增路径同源） |
| Settings | SET-8、SET-9、SET-10、SET-11、SET-18、SET-19、SET-22、SET-23 | 外观切换已在第 1 段覆盖；还原迁移历史需 Codex 账本；删除/导入需备份文件与 sql 文件在手 |
| Tray | TRAY-3、TRAY-4 | 「打开主窗口」「退出」会中断本轮流程，建议放最后单独做 |

> Plugins / Usage / Shell 三页**全部条目均已入选**（PLUG 8/8、USAG 6/6、SHELL 8/8）。
---

## 9. 追加批次：usage 请求详情（USAG-14…USAG-17，2026-12-25 补）

> **本节是文末追加节**，不改动上文任何编号与段落结构（指挥官要求：ui-verify 会话正按
> §1–§8 的结构跑，改结构会让它对不上号）。清单侧已把这四条并入 Usage 节
> （`RELEASE_CHECKLIST.md` 的 USAG-14…USAG-17，Usage 段计数 13→17）。
> 上文 §8 的分段统计与回填表**保持原样**——那四条的填写行在本节末尾另给。

### 9.1 放在哪一段做

**并进第 2 段「只读浏览与筛选」**，紧接在 USAG-7/8/10/12/13 之后做（同属"看请求日志区"
这件事，连续做完省一次页面切换）。约 +5 分钟。

### 9.2 四条怎么做

| 条目 | 操作 | 判合格的标准 |
|---|---|---|
| **USAG-14** | 在请求日志表里点任意一行 | 弹出「请求详情」对话框，含四个分区：基本信息／Token 用量／成本／性能。（2026-12-25 ⚠ 摘除：`get_request_detail` 已注册 mod.rs:1665 ⇒ 直接按四分区判合格，不再接受「未注册的命令」错误分支作通过） |
| **USAG-15** | 在详情命令返回 null 或出错时点「重试」 | 重新发一次请求、呈现同样结果；**不重复叠加对话框、不卡死**（2026-12-25 ⚠ 摘除：前置条件由「命令未注册期间」改为「命令返回 null 或出错时」） |
| **USAG-16** | 需要 **mock 环境**：依次点四条不同样本的行 | ①proxy 样本 → 性能区出 tok/s 与首字/耗时；②会话导入样本 → 无「供应商 ID」「来源」行、性能区走「估算」文案；③未定价样本 → 成本区合计显示「未定价」＋红字错误信息块；④加价样本 → 成本区出现长上下文/快速模式/倍率行、基本信息含「请求模型」行 |
| **USAG-17** | 同上 mock 环境，观察合计行与金额格式 | 已定价样本合计加粗显示 `$…`；未定价样本显示「未定价」且弱化；所有金额均为字符串直显（不做数值换算） |

**关于 USAG-16/17 的环境前提**（容易踩坑，写明）：这两条要看到四种形态的差异，必须在
**mock 生效**的环境下跑。真实包里若 `get_request_detail` 未注册，页面只会走错误分支，
永远看不到形态差异——此时这两条记 **N/A（需 mock 环境）**，**不是失败**。
backend 会话已于 2026-12-25 受派注册该命令；注册完成后它们在真实包里转为常规可验，
届时 USAG-14/15 也应重验一次正常路径。

### 9.3 本批次的填写行（接在 §8 回填表之后另附）

| 编号 | 结果 | 问题描述 | 截图路径 |
|---|---|---|---|
| USAG-14 |  |  |  |
| USAG-15 |  |  |  |
| USAG-16 |  |  |  |
| USAG-17 |  |  |  |

### 9.4 统计影响

- 清单总数 186 → **190**（Usage 段 13 → 17）；⚠ 类 9 → **11**（新增 USAG-14/15）。
- 本文 §8 的分段统计**未改**（那四条计入本节，不进 §8 的 143/43 划分）。若要把它们
  折进正式划分，等 ui-verify 会话跑完本轮后再统一调整——现在改会与它的执行进度错位。

### 追加：真机取证的两条工具坑（2026-12-25，shell-qml-2 实测后转述）

以下两条来自本轮 AppShell 显示缺陷修复过程中的实测，写在这里避免下一轮验收重复踩。
**只追加本节，不改上文任何既有内容。**

#### 坑一：150% 缩放下不设 DPI 感知，合成点击会落在行之间

本机缩放 150%，`SetCursorPos` 默认走**逻辑坐标**而窗口在**物理像素系** ⇒ 点击落到
行与行之间，表现为「点了没反应」，容易被误判成应用缺陷。

修法：进程启动后先声明 Per-Monitor V2 感知，再取坐标：

```python
import ctypes
ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
```

之后 `GetWindowRect` / `SetCursorPos` / DWM 全部统一到物理系，坐标即可直接相减。
（ui-verify 会话 §6.1 已给出同款结论；此处补充「截图脚本同样栽在这上面」。）

#### 坑二：BitBlt 抓帧会在部分内容区留黑边，统计前必须剔黑

用 `GetDC` + `CreateCompatibleBitmap` + `BitBlt` 截窗时，**部分内容区会是纯黑**
（未被刷新的区域）。若直接把整幅图拿去算「非空像素占比」，黑色既被算进分母、又被
算作"有内容"，数字随窗口尺寸漂移——本轮第一版口径就得出 11.9% / 36.7% / 87.3%
这种同一页面在不同配置下变来变去的读数。

正确做法（两件事都要做）：

1. **裁剪**：先按侧栏右边界裁出内容区矩形，别把侧栏算进来；
2. **剔黑**：遍历采样点时**跳过纯黑 (0,0,0) 像素**，它们既不入分母也不入分子。

参考实现见 `_scratch/shell-shots.py` 的 `fill_ratio()`（含中文注释说明为何这样算）。

#### 附带一条：别指望从宿主日志里取结构化结果

QML 的 `console.log` 经宿主 `QML_MSG` 通道转发时会**逐字符**转码，长 ASCII 串也会碎成
`\u{fffd}` 片段（本轮实测 `"MK_A400-B0-C0"` 变成 `\u{fffd}q\u{fffd}ف\u{1}`）。
想从探针拿回数据，可靠通道只有两条：**进程退出码**（`Qt.exit(code)`，把结论编成
个位数位）或**探针自己写文件**。不要用 console 输出当数据通道。

### 追加：ComboBox 两处 TypeError 的归属判定与最小复现（2026-12-25）

**结论：库自身缺陷，不是我们的用法。** 证据链见下；建议加白名单，不改 <PrismQML 仓库>。

#### 报错原文（来自 ui-verify 与本轮 route-smoke 日志，逐字）

```
ComboBoxCore.qml:145: TypeError: Property 'sync' of object
  ComboBoxCascade_QMLTYPE_887(...) is not a function
  (exception occurred during delayed function evaluation)
ComboBoxCore.qml:177: TypeError: Property '_getItemText' of object
  ComboBoxDefault_QMLTYPE_900(...) is not a function
  (exception occurred during delayed function evaluation)
```

两处都带 **"during delayed function evaluation"** ⇒ 触发点在 `Qt.callLater`，
即 [ComboBoxCore.qml:215](<PrismQML 仓库>) 的 `Qt.callLater(_syncCascadeMenu)`
与 :214 的 `Qt.callLater(_syncCurrentTextFromSelection)`（后者在 :177 调 `_getItemText`）。

#### 为什么是库的缺陷：`Fluent.ComboBox` 是包装器，不转发内部成员

`qmldir:197` 把 `ComboBox` 映射到 **ComboBoxEntry.qml**（一个 `Item` 包装器），
它用 Loader 加载真正的 `ComboBoxDefault`（→ `ComboBoxCore`）。关键事实：

| 事实 | 出处 |
|---|---|
| Entry 只向内层绑定**公开**属性（model/enabled/currentIndex/style/feature…） | ComboBoxEntry.qml `Loader.onLoaded` |
| Entry **没有** `_syncCascadeMenu` / `_getItemText` 这两个内部函数 | grep ComboBoxEntry.qml 零命中 |
| Core 的两处调用发生在 `Qt.callLater` 里 | ComboBoxCore.qml:214-215 |
| 报错对象类型分别是 `ComboBoxDefault_QMLTYPE` 与 `ComboBoxCascade_QMLTYPE` | 上述日志原文 |

⇒ `callLater` 延迟求值时方法查找落到**包装器**上，而包装器没有这些成员 ⇒
"is not a function"。**与我们传什么 model 无关**：字符串数组、对象数组、空数组
三种形态我都测过，行为一致。

#### 项目内三处 ComboBox 用法（都已核对，无一需要改）

| 位置 | model 形态 | 判定 |
|---|---|---|
| [ProviderFormDialog.qml:288](qml/pages/providers/ProviderFormDialog.qml:288) categoryCombo | 字符串数组 | 合法（`getItemText` 对字符串走 `item.toString()`） |
| [ProviderFormDialog.qml:307](qml/pages/providers/ProviderFormDialog.qml:307) presetCombo | 动态字符串数组，初值 `[]` | 合法 |
| [CliInstallSection.qml:295](qml/pages/apps/CliInstallSection.qml:295) preferenceCombo | 对象数组 `{text, enabled}` | 合法（`getItemText` 对对象取 `item.text`） |

三处**都没碰** cascade / tree / multi 变体，也没手动调内部方法 ⇒ cascade 与
default 两种变体没有用错。

#### 最小复现（可直接跑）

`_scratch/cbprobe/main.qml`（配套 `_scratch/combo-probe.py` 跑真机并抓 stderr）：

```qml
import QtQuick
import PrismQML as Fluent
Item {
    width: 600; height: 400
    Fluent.ComboBox { id: c1; model: ["a", "b", "c"] }   // 最普通的用法
    Component.onCompleted: {
        Qt.callLater(function () {
            // 内层 Core 上两个成员都在；外层 Entry 上都不在 ⇒ 差集就是缺陷面
            var inner = /* children 遍历找到 Core */
            console.log(typeof inner._syncCascadeMenu, typeof c1._syncCascadeMenu)
            Qt.exit(0)
        })
    }
}
```

实测退出码 `3`＝「内层 Core 上 `_syncCascadeMenu` 与 `_getItemText` **都可达**，
外层 Entry 上**都不可达**」。即成员确实存在，只是没被转发——库侧问题。

**另一条独立佐证**：直连 `Fluent.ComboBoxDefault`（绕过 Entry 包装器）时退出码
`110`＝两个成员在**同一实例**上都可达且可调用，不报 "is not a function"。

#### 影响面

不崩、不阻断：下拉仍能正常显示与选择（ui-verify §6.1 点击实测插件页/设置页均渲染成功）。
损失的是级联菜单同步与 currentText 回填这两条**内部**路径，表现为日志刷屏而非功能缺失。
route-smoke 日志里本轮出现 8 次（`sm-err-054656.log`），tray-smoke 0 次。

**建议**：加白名单（按 `ComboBoxCore.qml:(145|177)` + `is not a function` 匹配），
或请 PrismQML 会话在 Entry 的 `Loader.onLoaded` 里补转发这两个内部成员。

---

## 10. 追加批次：Codex 提示条／重启按钮 ＋ CLI 安装面板复测（2026-12-25 补）

> **本节是文末追加节**，不改上文任何编号与结构（沿用 §9 的先例）。编号沿用各 README：
> providers 的 **P22–P29**（`qml/pages/providers/README.md`「Codex 旧客户端提示条」「重启
> 桌面版按钮」两节）与 apps 的 **A11–A18 ＋ K2/K2R 行为项**（`qml/pages/apps/README.md`
> A11–A18 表、K2 批「实施要点」与两个返工节）。**共 19 条**。
>
> ⚠ **通用前提——mock 还是真机？** P22/P23/P24/P25 的触发条件（staleClients、
> desktopStatus fixture）**只在无 backend 的 mock 运行下可注入**：真实 exe 有 backend
> bridge 时 api.js 走 `_probeBackend()` 真链路（qml/lib/api.js:63-65/:111），mock 注册的
> handler 闲置。这些形状在真实机上要么造出来（见各条「怎么造」），要么记 N/A。
> 升级／卸载／重启三组动作**会真的动文件或杀进程**，全部只在本节开头的隔离环境下做。

### 10.0 准备

沿用 §0.1 的隔离 HOME（设 CC_SWITCH_TEST_HOME 后 run.cmd）。额外要求：

```powershell
# 升级/卸载试点用的一个 npm 全局包（真实安装落在 npm 前缀——隔离 HOME 管不住它，
# 见 10.3 的破坏性说明；不想动全局 npm 就跳过带 🗡 的条目记 N/A）
npm i -g cowsay --registry https://registry.npmjs.org   # 任选一个无害小包
```

- Codex 相关条目需要本机装过 **codex CLI ＋（桌面版条目）Codex 桌面应用**；没有就记 N/A。
- 「旧客户端」语义：`staleClients` 由后端比对**当前目录/登录代**与各 codex 客户端启动
  时刻得出。**造法**：先开着 codex（TUI 或桌面版）→ 在 CC Switch 里给 codex 切一次供应商
  或改模型目录 → 后端下次探测即标 stale。造不出的组合（如 unverified 需要 Windows 上
  看不到桌面版/插件进程的判定成立）直接记 N/A，不算失败。

### 10.1 提示条本体（P22–P26，约 6 分钟）

| 条目 | 前置与造法 | 操作 | 判合格 |
|---|---|---|---|
| **P22** daemon 分支 | 隔离 HOME＋codex tab。**需真实环境**：开着 codex TUI（daemon 在跑）时切换 codex 供应商制造 stale；mock 运行下可由 fixture 注入 daemon-only | 切到 Codex tab | warning 提示条出现在列表上方，正文含 daemon 行；「重启 Codex 守护进程」按钮在；点按钮出确认框（标题/正文/按钮三键齐全）；确认后 toast（restarted 或 notRunning 都算对分支）；**全程页面不崩** |
| **P23** X 关闭 | 同上，任一分支可见 | 点提示条 X | 提示条消失；**切走再切回仍不显示**（同代）；unverified 分支下后端 acknowledge 被调（真实机看不到的话以"消失且不再出现"为判据） |
| **P24** 换代重显 | 关掉后再切一次 codex 供应商（目录换代 ⇒ staleRevision 变） | 重新观察 Codex tab | 提示条**重新出现**。造不出换代就记 N/A |
| **P25** 门控与非 codex | — | 切到 Claude/Gemini/Kimi tab | 各 tab **不出现**提示条、不发 get_proxy_stack；只有 auth/unverified 为真而 daemon/others 均假的形状**也不显示**（真实机难单独造此形状，以代码路径为准记 N/A 可） |
| **P26** 静态门禁 | 仓内跑（非 exe） | `node tests/smoke/codex-stale.mjs` 等四门禁 | 64 断言 ALL PASS exit 0；qmllint 两文件 0 Error；check-* 四门禁干净 |

### 10.2 重启桌面版按钮（P27–P29，约 6 分钟）

| 条目 | 前置与造法 | 操作 | 判合格 |
|---|---|---|---|
| **P27** 运行中弹框 | 装了 Codex 桌面版且**正在运行**；others/unverified 形状的提示条可见 | 点「重启 Codex 桌面版」 | 先有一次状态重取（无感知）；running ⇒ 弹确认框（「重启 Codex？」＋正文＋体内勾选框＋取消按钮）；点确认 ⇒ toast「已重启 Codex」、提示条数据刷新；**点取消 ⇒ 什么都不发生**（不重启、无 toast、框关） |
| **P28** 未运行/不再询问直跑 | 桌面版未运行时同上前置；或 P27 弹框时勾选「不再提示」再确认 | 再触发一次 | 未运行 ⇒ 不弹框直接重启＋toast；勾过「不再提示」后 running 也不再弹框直接重启。**注意持久性差异**：勾选只在进程内有效，重启应用后会再问（有意差异，README 已记，不算缺陷） |
| **P29** 门控组合 | mock 运行（七组合断言已在冒烟）；真实机验一种即可：桌面版**未安装**时 others 形状 | 观察按钮 | 未安装/不支持 ⇒ 「重启桌面版」按钮**不出现**（只剩守护进程按钮或都没有）；桌面版在 ⇒ 出现 |

### 10.3 CLI 安装面板（A11–A18 ＋ K2 行为项，约 10 分钟）🗡

> 🗡＝**会真的动文件系统**。全部在隔离 HOME 下做；升级/卸载动作改的是 npm 全局前缀
> （隔离 HOME 管不住它）——不想动全局 npm 就整组记 N/A，或只验到**确认框为止**
> （打开确认框看完文案即取消，不发 run_tool_lifecycle_action）。

| 条目 | 前置与造法 | 操作 | 判合格 |
|---|---|---|---|
| **A11–A13** 面板只读 | Apps 页任意工具卡点「管理」（真实装有 claude/codex/opencode 之一即可） | 观察 | 多处安装有「默认」/「已禁用」标记；单处不出现下拉；WSL 工具不发偏好查询；错误态带后端原文＋重试 |
| **A14–A16** 偏好写 | 同上（写的是隔离 HOME 里的库） | 选一处/选自动/启用 CLI | 「默认」胶囊移动；自动回到命中；「已禁用」消失 |
| **K2 版本与更新提示** | 装有某 CLI 且 registry 可达（**需网络**） | 展开面板＋点「检查更新」 | 当前版本显示；有新版本时给升级入口；Node 不够时按钮文案点名版本；--version 坏了给 installed_but_broken 提示。首屏有加载态属预期（get_tool_versions 真起子进程） |
| **K2R 升级确认**（🗡 可止于确认框） | 某工具有新版本 | 点「升级」 | **现取 probe 后**才出确认框（有短暂探测期属正常）；正文列出路径＋版本变化；确认后执行并 toast、失败给原文；取消 ⇒ 什么都不发生。**验到确认框取消即停＝合格**；真执行则 npm 全局会升到新版 |
| **K2 卸载候选**（🗡 同上） | 某工具有多处安装（或至少一处） | 点该行「卸载」 | 先见「正在检查安装…」占位，随后候选分流成可选/需手动两组（原因可读）；单选时自动选中；确认后执行、失败原文 toast。同上：验到候选展示为止也算合格 |
| **K2 降级分支** | 断网或让 probe 失败（拔网/代理挡） | probe 失败时点升级 | 单处安装 ⇒ 无提示直接执行；多处 ⇒ 只警告「诊断失败」不自动执行（此条真实机造 probe 失败较难，可用断网试，不成记 N/A） |
| **A18/K2-门禁** | 仓内跑 | `node tests/smoke/cli-k2.mjs` | 90 条全过 exit 0；qmllint CliInstallSection 0 Error |

### 10.4 本批次的填写行（接在 §8 回填表之后另附）

| 编号 | 结果（PASS/FAIL/N-A） | 备注 |
|---|---|---|
| P22 | | |
| P23 | | |
| P24 | | |
| P25 | | |
| P26 | | |
| P27 | | |
| P28 | | |
| P29 | | |
| A11–A13 | | |
| A14–A16 | | |
| K2 版本与更新提示 | | |
| K2R 升级确认 | | |
| K2 卸载候选 | | |
| K2 降级分支 | | |
| A18/K2-门禁 | | |

---

## 11. v0955 真机两处缺陷修复记录（2026-12-25，providers/apps 会话）

非新验收项，是对 route-smoke 退 1 的两处修复与其**回归防线**，供 ui-verify 与后续批次参考。

| # | 缺陷 | 根因 | 修法 | 回归防线 |
|---|---|---|---|---|
| F1 | `apps/mock.js:340 ReferenceError: Api is not defined` | `.pragma library` 下模块作用域无全局 Api；四条 K2 批 `Api.registerMock` 写在 `installMock(Api)` **函数体外** ⇒ 加载即炸 | 四块各自收进 `_registerToolVersions/_registerToolUpdates/_registerUninstallCandidates/_registerToolReports(Api)` 子函数，由 `ensureRegistered(Api)` 依次传入真 Api 调用（保持源码顺序） | **新增门禁 `tools/check-mock-scope.mjs`**：扫全部 `*mock.js`，凡花括号深度 0（任何函数体之外）出现裸 `Api.` 即报违规、exit 1。已做负向验证（注入一处顶层调用被抓出）。同类缺陷在其余 10 个 mock.js 中为零 |
| F2 | `plugins/PluginsPage.qml:600 Unable to assign [undefined] to bool` | `readonly property bool _cliMissing` 声明在内部 ColumnLayout 里而非根 Item ⇒ `page._cliMissing` 取不到（undefined） | 挪到根 Item 属性区（与 errorMessage 同区），绑定改裸 `errorMessage` 引用 | smoke-plugins-lbatch2 新增 **L3c-8**：断言该属性声明位置在根 Item 的第一个子元素之前 |

**为什么冒烟抓不到这类**（本条最重要）：冒烟用 node:vm 把 Api 塞进上下文再调
ensureRegistered，**抹平了"模块加载期"与"函数运行期"的作用域差异**；QML 属性的
父级作用域同理——vm 里 `page.x` 就是普通对象取属性，看不出声明层级。二者只有
真实 QML 引擎会暴露。故本轮补了两样东西：F1 走静态判据（可自动抓）、F2 走源码
结构断言（位置而非行为）。**结论：涉及 mock.js 与 QML 属性作用域的改动，除冒烟外
必须跑一次 route-smoke 才算验过。**

**route-smoke 实跑记录**（`target/release/cc-switch-host.exe --route-smoke`，
Qt 6.11.1 offscreen）：修复后 `ROUTE_SMOKE_ALL_OK pages=12` exit 0，apps 与 plugins
两页 OK、无 Api/_cliMissing 相关消息。**注意暂存目录陷阱**：exe 加载的是
`%LOCALAPPDATA%\cc-switch-prismqml-build\qml`（ASCII 暂存副本）而不是项目 qml 树——
跑之前必须 robocopy 同步，否则测的是旧壳。本轮我第一次实跑因此假绿（`diff -rq`
为 0 才算同步）。残留 WARN 仅 ComboBoxCore.qml:145/:177 各 4 次，即既有已知库侧问题
（§ 附录「影响面」节），与本批无关。

## 12. UsagePage 宿主错位修复 + tools/check-qml-scope.mjs 落地（2026-12-25，pages 会话）

指挥官裁决：check-qml-scope 采纳，先「报告不阻断」落盘，UsagePage 那 1 处疑似自判
（合法跨层引用⇒加豁免注释；真错⇒修），处理完收紧成硬门禁。

### 12.1 UsagePage `_pricingColumns` 判定：**真错位，已修**

| 项 | 内容 |
|---|---|
| 形态 | `_pricingColumns` 声明在 `ColumnLayout { id: contentCol }`（:504 原位置），引用写 `page._pricingColumns`（:578） |
| 为何判真错 | 该声明**自带注释**写明「列定义提到页面级常量……用 page._pricingColumns」——意图就是页面级，声明却落在嵌套帧里；且 `contentCol` 在全文件再无其它引用，说明它不是有意的帧内私有成员 |
| 修法 | 声明整块（含注释）移回根 Item 属性区，紧跟 `providerStatsError` 之后、`loading` 之前（现 :40-47），与同区其它 `property` 对齐缩进；引用侧 :578 不动 |
| 为何不加豁免注释 | 豁免适用于「声明确实在内层帧、且经父 id 点取是有意设计」的形态；此处注释与代码自相矛盾，属声明位置错，修代码比豁免忠实 |

### 12.2 新门禁 `tools/check-qml-scope.mjs`

扫描 `qml/pages`、`qml/shell`、`qml/components` 下全部 .qml，判「成员引用前缀必须
等于声明所在对象的 id」。实现要点与踩坑（后续维护者必读）：

- **字符串内容置空格、保留列位**：否则 `{ id: "claude" }` 这类对象字面量键会被误认
  成 QML id 声明，把栈槽抢走导致整片宿主错位（首版因此报出 70+ 假阳）。
- **注释段从 code 截断**（comment 单独返回）：McpPage `// {id: McpServer}` 注释曾让
  `_serversMap` 的宿主被算成 `McpServer`。
- **正则字面量要识别**：SessionsPage `split(/[\\/]/)` 里的 `/` 若不吞掉，后续花括号
  计数全乱。
- **绑定赋值不算越帧引用**：`property string text: field.text`（AppTextField:20）是
  标准双向绑定写法，同行声明＋引用不应报。
- **同名多处声明 ⇒ 跳过**：页面根与其内嵌对话框各有 `_importing` 时无法静态定源，
  宁漏勿假阳。
- **祖先关系豁免**：QML id 全文件可见，「子帧成员经父 id 点取」（SessionsPage
  `row._hit`，声明在 `col`、引用 `row.`）真机成立，放行。
- **豁免注释**：违规行或上一行含 `qmscope-exempt` 即放行；本轮加了 4 处
  （SkillsPage:441/444/454 跨文件成员、AppTextField:21 LineEdit 内建成员）。

### 12.3 验证记录（全部实跑）

| 项 | 结果 |
|---|---|
| `node tools/check-qml-scope.mjs` | **0 处违规，exit 0**（硬门禁态） |
| 负控（注入缺陷） | `col.busy→section.busy`、`col._autoPickIfSingle()→section.…`、UsagePage 声明挪回 contentCol——三形态门禁**均不报**：它们落在祖先关系豁免内（见 §12.4 取舍） |
| qmllint（6 个改动文件） | **0 Error**；类别计数与改动前同数（UsagePage 29 mp + 26 unq + 2 idx 等，均为基线允许类别） |
| 冒烟 12 套 | 全过（bottom-nav 32 pass / settings-abatch 40 pass / cli-k2、v13-abatch、v13-abatch2、plugins×3、prompts、skill-zip、codex-stale、content-search 全通过） |
| 静态门禁 7 件 | check-qml-js / check-decl-order / check-i18n / check-invoke-args / check-ui-coverage / check-mock-scope / check-log-columns **全部 exit 0** |
| 真机 route-smoke | `rust-host/run_judge.ps1` → `JUDGE_ALL_OK`，(a)=0、(b)=0、EXE_EXITCODE=0（经暂存副本同步后实跑） |

### 12.4 如实记档：本门禁的实际覆盖面窄于标题

v1200 原型（声明在内层帧、用外层 id 引用）与 SessionsPage 合法形态（声明在子帧
`col`、用父 id `row` 点取）在**纯祖先关系上同构**——`section.busy`（host=col、
prefix=section）与 `row._hit`（host=col、prefix=row）都是「prefix 是 host 的祖先」。
静态判不了二者差别，故祖先豁免一律放行，代价是**连 v1200 原型也放行**。

结论：当前判据只抓「host 与 prefix 互不为祖先」的硬错位，而实测这类在本仓为
**0 处**；同构形态由 qmllint `[missing-property]`（对 SessionsPage:1268 有报）与
真机 route-smoke 兜底。**不要把它当成已能自动抓 v1200 全类**——这是取舍，不是遗漏。
若要收紧，需要引入「引用行是否处于声明宿主的父级上下文」这类运行期语义，超出
单遍静态扫描能力。


## 13. 严格判据返工（2026-12-25，指挥官裁决「不接受 §12.4」）

指挥官指出 §12.4 的前提有误：**QML 里 `someId.member` 只在 id 指向的那个对象自身上解析，不会向下找子对象里声明的 property**。所以「声明在子帧 col、用父 id row 点取」和 v1200 那种错法一样都是错的——qmllint 对 SessionsPage:1268 报 `[missing-property]` 正是这个信号；它没在 route-smoke 爆出来只是因为那条路径要点击/命中才求值。

### 13.1 SessionsPage `_hit` 簇：潜伏真缺陷，已修

| 项 | 内容 |
|---|---|
| 形态 | `_hit`/`_snippets`/`primarySnippet`/`_extraSnippets` 四个声明都在内层 `ColumnLayout { id: col }` 里，引用全写 `row.` （外层 delegate id） |
| 为何是错的 | `row._hit` 在 row 对象上找不到 `_hit`（它挂在子帧 col 上）⇒ 取到 undefined。`row._hit.snippets` 与 `row._primarySnippet.text` 这类**解引用**会抛 TypeError |
| 为何没在真机爆 | 触发路径是「有正文搜索命中时」——route-smoke 只 navigatePage 不输入查询词，`contentHitOf()` 恒返回 null，`&&` 短路吞掉了解引用。人工验收 G 批若搜到命中就会炸 |
| 修法 | 四个声明整体挪到 **row delegate 自身的属性区**（紧跟 `checked` 之后，现 SessionsPage.qml:1196-1207），引用侧 `row.*` 全部变同帧合法。缩进对齐同区其它属性 |
| 验证 | qmllint 对该文件的 `_hit/_snippets/_primarySnippet/_extraSnippets` 四条 `[missing-property]` **全部消失**（49→39 missing-property） |

### 13.2 同轮真机抓到的两处新缺陷

| # | 位置 | 缺陷 | 修法 |
|---|---|---|---|
| F1 | UsagePage.qml:581 | `entryCard.pricingEntry` —— `entryCard` 是从 PluginsPage 复制粘贴残留的错 id，本文件只有 `priceCard`。**真机实报** `ReferenceError: entryCard is not defined`（首次跑 judge 时 (b) 抓到 7 条） | 改为 `priceCard.pricingEntry` |
| F2 | SkillRestoreDialog.qml:63 | `deleteConfirm._entryId` —— `_entryId` 唯一声明在根 `control`（:77），deleteConfirm 上没有 | 改为 `control._entryId` |

F1 是**本轮真机判定的直接产出**：上一版（祖先豁免版）门禁与 judge 都放行了它，严格判据＋重跑才暴露。

### 13.3 门禁改严格判据

删掉两条祖先关系豁免（`dAncAll.includes(prefixHead)` 与 `refAncestors.includes(host)`）。保留的豁免只剩四类：①host===prefix；②引用链中含 host（`priceCard.entry` 类中间对象承载成员）；③绑定赋值行；④同名多处声明；⑤`qmscope-exempt` 注释。

另补一条**未知前缀**判据：前缀既不是本文件登记 id、也不是声明成员名／局部变量／函数形参／import 别名／内建名，且「像 id 的名字」（camelCase 或带下划线）⇒ 报。这条专抓 F1 那类复制粘贴残留错 id。实现踩坑三条已写进脚本注释：`declaredMembers` 必须取 `decls.keys()`（值对象里没有 member 字段，早期写 `d.member` 得到一整套 undefined ⇒ 该判据全废）；JSDoc 块注释续行（` * …`）要整行跳过；函数形参正则要覆盖 `function name(a, b)` 形态。

### 13.4 负控与全量验证（全部实跑）

| 项 | 结果 |
|---|---|
| 负控四形态注入 | `col.busy→section.busy`、`col._autoPickIfSingle()→section.…`、UsagePage `page._pricingColumns→contentCol.…`、SessionsPage `row._hit→col._hit` —— **四种全部 exit 1 且定位准确**（报出声明行号＋宿主＋错误前缀） |
| 还原后 | `node tools/check-qml-scope.mjs` → 0 违规 exit 0 |
| 冒烟 12 套 | 全过 exit 0 |
| 静态门禁 8 件 | check-qml-js / check-decl-order / check-i18n / check-invoke-args / check-ui-coverage / check-mock-scope / check-log-columns / **check-qml-scope** 全 exit 0 |
| qmllint | 三个改动文件 0 Error；SessionsPage missing-property 49→39 |
| 真机 route-smoke | `run_judge.ps1` → **JUDGE_ALL_OK**，(a)=0、(b)=0、EXE_EXITCODE=0 |

### 13.5 §12.4 作废

§12.4 所述「祖先关系同构、静态区分不了」**不再成立**，以本节为准。


## 14. 会话页「正文搜索命中」路径人工验收（2026-12-25，pages 会话）

对应 §13.1 修复的那组缺陷（SessionsPage `_hit`/`_snippets`/`_primarySnippet`/
`_extraSnippets` 声明从内层 col 挪到 row delegate 属性区）。**这条路径此前从未被
任何自动化覆盖**——route-smoke 只 navigatePage 不输入查询词，`contentHitOf()` 恒返
null、`&&` 短路吞掉了解引用，所以修复前后它都是绿的。本条是唯一能真机暴露它的入口。

### 14.1 造数据（⚠ 验收会话跑的是**带真实 backend 的 exe**，必须写真 jsonl）

**为什么不能用 mock 词表**：`api.js` 探测到 backend bridge 后走真实命令，
`qml/pages/sessions/mock.js` 的 handler 全部闲置。所以 mock fixtures 里那些
「重构／测试／目录结构」在真机上**搜不到任何东西**——H1–H5 会全落到零命中态，
等于没验。必须往真实 home 下写会话文件。

**落点与路径链**（逐段从源码核出，别猜）：

| 环节 | 出处 |
|---|---|
| home 被 `CC_SWITCH_TEST_HOME` 覆盖 | `backend/src/config.rs:22-31 get_home_dir()`——`test_home_override()` 优先于 `dirs::home_dir()` |
| claude 配置目录 | `config.rs:104-110 get_claude_config_dir()`＝`get_home_dir()/.claude`（除非 settings 里有 override dir） |
| 会话源根 | `session_manager/mod.rs:336-339 provider_roots()`——`"claude" => get_claude_config_dir()/projects` |
| sourcePath 必须落在 root 内 | `session_manager/content.rs:155 resolve_under_roots` |

⇒ 目标路径 **`<CC_SWITCH_TEST_HOME>\.claude\projects\<目录名>\<id>.jsonl`**。
selftest x1 就是这么写的（`rust-host/src/main.rs:2440-2450`：
`home.join(".claude").join("projects")` → `serde_json::json!({type,uuid,message:{role,content}})`
→ `format!("{record_line}\n")` 落盘），照抄它的取法即可。

**记录形状**（`backend/src/session_manager/providers/claude.rs:1459-1509 RawRecord`）：
一行一条 JSON、换行结尾，字段 `type` / `uuid` / `message{role, content}`；
`content` 为字符串即可成 Text 块。所有字段都是宽松类型（不符当缺省，不让整行失败）。
正文搜索只收 user/assistant 的 Text 块（`search.rs:8-11`：思考、工具参数与输出、
注入内容都不收），所以写 `role:"user"` ＋ 字符串 content 最稳。

**可直接粘贴的 PowerShell 片段**（UTF-8 无 BOM、按行写，`重构`×2 ＋ `测试`×1）：

```powershell
$home0 = "<构建暂存树>\host-data"
$dir   = Join-Path $home0 ".claude\projects\manual-test-hits"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$enc   = New-Object System.Text.UTF8Encoding($false)
$lines = @(
    '{"type":"user","uuid":"mt-01","timestamp":"2026-12-25T02:00:00.000Z","message":{"role":"user","content":"帮我把登录模块重构成异步的，顺便补一遍集成测试。"}}',
    '{"type":"user","uuid":"mt-02","timestamp":"2026-12-25T02:05:00.000Z","message":{"role":"assistant","content":"重构完成，共改了三个文件。"}}',
    '{"type":"user","uuid":"mt-03","timestamp":"2026-12-25T02:06:00.000Z","message":{"role":"user","content":"这条只有无关内容，用来确认没命中的行不出现。"}}'
)
$f = Join-Path $dir "manual-hits.jsonl"
[System.IO.File]::WriteAllLines($f, $lines, $enc)
Get-Content $f -Encoding UTF8 | Select-Object -First 2
```

`$enc = New-Object System.Text.UTF8Encoding($false)` 即 **UTF-8 无 BOM**；
`WriteAllLines` 按行写并自带换行，jsonl 按行读没问题。（不要用 `Set-Content -Encoding utf8`：
Windows PowerShell 5.1 的 `utf8` 带 BOM，首行会多个 `\ufeff` 让 JSON 解析失败。）

> `$home0` 要换成验收会话实际用的隔离 home。若那轮用的是 selftest-home 就填它
> ——`main.rs:1286-1293` 把 `CC_SWITCH_TEST_HOME` 设成 `<artifact>/rust-host/host-data`，
> `:1547` 另有一处设为 selftest-home。**以验收会话自己那轮的取值为准，别照抄上面这行。**

**预期命中分布**（用于判 H2/H3 结果对不对；下面的计数是对上面三行 jsonl 实数过
`message.content` 得出的，不是估的——初稿曾把 mt-02 写成「测试也跑过了」导致 `测试`
实为 2 次、与「matchCount=1」自相矛盾，已改）：
- 搜 `重构` ⇒ 命中该会话，**matchCount=2**（mt-01、mt-02 各一次）⇒ 走
  `contentHitMore` 分支显示「N 条命中」，且 `_extraSnippets` 有 1 条额外摘录。
- 搜 `测试` ⇒ 命中同一会话，matchCount=1（只有 mt-01）⇒ **不走** more 分支、
  无额外摘录。这条专门验「1 条与多条两种形态都正确」。
- 搜 `无关` ⇒ 命中 mt-03，matchCount=1。

### 14.1b 造数据后的前置动作：让索引收录新文件

正文搜索查的是 SQLite FTS5 索引（独立文件 `get_app_config_dir()/session-index.db`，
出处 `search.rs:792-793 index_path()`），**不是直接扫 jsonl**。新写的文件必须先被
索引同步收进去才搜得到。触发途径只有两条，都在 UI 上：

1. **开启「搜索消息正文」开关时自动同步一次**——`SessionsPage.qml:143-159
   toggleContentSearch()`：`save_settings` 成功后调 `page.syncContentIndex()`
   （源码注释 :155-157 写明「开启即触发一次索引同步……这里补一次以立即可用」）。
2. **错误卡片上的「重试」按钮**——`SessionsPage.qml:1091` → `retryContentSearch()`
   （`:257-260`：重查＋再 sync 一次）。

⚠ **右上角「刷新」按钮不触发索引同步**——它只做 `loadList()` ＋ `loadLastSync()`
（`:1027`）。所以**先写文件、再开开关**这个顺序是必须的；反过来（先开开关后写文件）
会搜不到，除非点一次「重试」。

另外两点必须知道，否则会误判为缺陷：
- 索引是增量的，按 `(mtime, len)` 指纹判断（`search.rs:12-13` 注释）。改完 jsonl
  需要重新触发一次同步才会重收；指纹没变的会话不重新解析。
- 关掉开关会**删掉整个索引文件**（`:165 clearContentIndex()`，上游同款语义），
  下次开启重建。反复开关时首查可能偏慢或暂时零命中，属正常。

### 14.1c 仅无 backend 的 mock 运行时可用：mock 词表

下面这张表**只在没有 backend bridge 的运行下有效**（例如裸 qml 调试壳、或把
`api.js` 的 bridge 探测打断）。带 backend 的 exe 一律走 §14.1 的真 jsonl。

| 查询词 | 命中会话 | 说明 |
|---|---|---|
| `重构` | claude s-1「重构登录模块」 | mock.js:66「把登录模块重构成异步的。」＋ :80「已完成重构，共修改 3 个文件。」⇒ matchCount=2 |
| `登录` | claude s-1 | 同上第一条消息 |
| `测试` | codex s-3「Codex 联调会话」 | mock.js:86「跑一遍集成测试。」；跨 provider，可验 providerId 过滤 |
| `目录结构` | gemini 样本 | mock.js:90（旧格式消息只有 `content` 无 `blocks`）⇒ 验 `_plainText` 对两种消息形态都成立 |
| `不存在词xyz` | 无 | 验零命中态不炸 |

fixture 出处：`qml/pages/sessions/mock.js` 的 `_messagesFor()`（:63-91）。

### 14.2 操作步骤与预期结果

| # | 前置 | 操作 | 预期结果 |
|---|---|---|---|
| H1 | 已按 §14.1 写入 jsonl；会话页已加载且列表中能看到该会话 | 点工具栏「搜索消息正文」按钮 | 按钮文案追加 ` ●` 标记；首次开启触发一次 `sync_session_index`；**不炸、不白屏**（这是修复前最先会炸的一步——`toggleContentSearch` 后列表重排，每个 row 都要重算 `_hit`） |
| H2 | H1 已完成（开关开启时已自动 sync 索引） | 在搜索框（placeholder「搜索标题、目录或会话 ID」）输入 `重构`，停手等 ≥300ms（防抖 250ms，SessionsPage:280） | manual-test-hits 会话行下方出现副行「正文：<高亮摘录>」，**「重构」二字带 `<b>` 高亮**；显示「N 条命中」后缀（matchCount=2 ⇒ 走 `contentHitMore` 分支） |
| H3 | H2 已显示 | 观察 s-1 行的第 2、3 条摘录 | 出现可点的额外摘录按钮（`_extraSnippets` Repeater，model 长度 = matchCount-1 上限 2）；点它打开该会话详情。**修复前这里就是 `row._extraSnippets.length` 取 undefined 直接炸的位置** |
| H4 | H2 已显示 | 清空搜索框 | 副行立即消失（清空即时生效、不防抖，SessionsPage:262-276 的 `onQueryChanged` 空串分支）；列表回到无副行状态；**不残留旧命中** |
| H5 | H1 已完成 | 输入 `不存在词xyz` | 零命中：所有行都无副行，页面不报错、不进错误卡片 |
| H6 | H2 正显示命中 | 切到多选模式（长按/勾选进入），再退出 | 多选态下副行隐藏（`visible: !page.selectionMode && …`，SessionsPage:1277）；退出后恢复。**修复前后都该过，作回归对照** |
| H7 | 任意 | 开着正文搜索，点右上角刷新 | 列表重载后命中仍在或按新查询重算，不炸 |

### 14.2b 已知并修复的同路径缺陷（2026-12-25 补记，详见 §15）

按本节步骤操作时**可能**撞到 `SessionsPage.qml TypeError: Cannot read property
'text' of null`（v1200 真机实报）。根因是 RowLayout 的 visible 守卫不阻止子项绑定
求值，而索引进度事件到达后会用新结果重查、使某些行的 `_primarySnippet` 变 null。
**已修**（主摘录绑定内判空＋额外摘录 delegate 判空，见 §15.2）。若验收时仍出现该
报错，说明跑的是修复前的 exe——请先确认构建版本，不要当新缺陷重开。

### 14.3 判合格的标准

- H1–H5 全过，且**全程 stderr 无 `TypeError`／`Cannot read property` 字样**。
- 特别注意：若看到 `Cannot read property 'snippets' of undefined` 或
  `'text' of undefined`，就是 §13.1 那组缺陷复发了——声明又掉回内层帧了。
- H2 的高亮必须是真高亮（粗体/变色），不是纯文本拼接。

### 14.4 静态侧的等价保障

同一路径已有两道自动防线，人工验收是补它们的盲区：
- `node tools/check-qml-scope.mjs` —— 声明宿主与引用前缀错位即报（§13.3 严格判据）。
- `qmllint SessionsPage.qml` —— 该文件 `[missing-property]` 计数应为 **39**；若回升
  到 49，说明 `_hit` 簇四条警告回来了，即声明又掉了层级。

## 15. v1200＋§14 真机报出的 SessionsPage null 解引用修复（2026-12-25，pages 会话）

### 15.1 缺陷与根因

| 项 | 内容 |
|---|---|
| 原文 | `SessionsPage.qml:1290 TypeError: Cannot read property 'text' of null`（ui-verify 用 v1200 真机按 §14 开启「搜索消息正文」后多次出现） |
| 触发路径 | 开启开关 → 索引进度事件 `session-index-status` 到达 → `_subscribeIndexStatus` 回调（SessionsPage:180-183）用**新结果重查** → 某些行的 `_hit` 变 null ⇒ `_primarySnippet` 变 null ⇒ 副行绑定仍在求值 |
| 根因 | **RowLayout 的 `visible` 守卫不阻止子项 `text:` 绑定求值**——v1200 CliInstallSection 的同款教训第三次出现。旧写法 `row._primarySnippet.text` 直接解引用 null |
| 为何 route-smoke 抓不到 | route-smoke 只 navigatePage，不开这个开关、不输查询词，`_hit` 恒为 null 且 `&&` 短路吞掉解引用（§14 开头已记） |

### 15.2 修法

- 主摘录行（原 :1286-1295）：把 `row._primarySnippet` / `row._hit` 提为具名只读属性
  `_snippet` / `_more`，`text` 绑定内先判 null/undefined 再取 `.text`；`matchCount`
  侧同样判空。**无摘录时副行文本为空串**（语义照上游：无命中不显示副行）。
- 额外摘录 Repeater 的 delegate（原 :1311-1330）：新增 `_text` 只读属性做三段判空
  （null／undefined／非字符串），并加 `visible: _text !== ""`。理由：索引重查使
  `_extraSnippets` 缩短时，已实例化的 delegate 会读到越界 `undefined`——同型风险。
- `_snippets` 的计算式本身已有 `row._hit && Array.isArray(...)` 短路，无需改。

### 15.3 回归用例（smoke-content-search.mjs 追加 10 条）

先跑一条**对照断言**证明判空不是装饰：`String(null.text)` 确实抛。然后 9 条覆盖：
①`_hit` 为 null；②`_primarySnippet` 为 undefined；③`_snippets` 为空数组；
④单条命中不带「N 条命中」后缀；⑤多条命中带后缀；⑥`matchCount` 侧为 null 时主摘录
仍完整；⑦两条摘录产出一条额外摘录；⑧摘录数缩短后旧 delegate 越界读 undefined；
⑨snippet 为 null/undefined。全部 exit 0。

### 15.4 最小真机复现方案（给宿主会话，本会话不改 main.rs）

route-smoke 之外要自动复现，需要在 route_drive 之后补三步（`main.rs:553 route_drive`
的既有模式可套：`root.invoke_string(name, arg)` ＋ `app.pump_events(ms)`）：
1. `navigatePage("sessions")` ＋ pump；
2. `invoke_string` 调页面方法开启正文搜索并设查询词——等价于点开关＋输入
   （`toggleContentSearch(true)` 与 `page.query = "重构"`；后者经 `onQueryChanged`
   走 250ms 防抖）；
3. pump ≥1500ms 让防抖 Timer、`search_session_content` 回包、以及
   `session-index-status` 事件重查都跑完，再看 QML 错误收集器增量里有没有
   `Cannot read property ... of null`。
前提是 §14.1 的 jsonl 已写入隔离 home（否则零命中，走不到解引用分支）。
**本会话未改 main.rs**（归宿主会话），故这步只给出方案与行号锚点。

### 15.5 验证记录

- `node tests/smoke/content-search.mjs` → 全过（含新增 10 条）。
- 冒烟 12 套全过；八件静态门禁（qml-js／decl-order／i18n／invoke-args／
  ui-coverage／mock-scope／log-columns／**qml-scope**）全 exit 0。
- qmllint SessionsPage.qml → 0 Error。
- 真机 `run_judge.ps1` → JUDGE_ALL_OK，(a)=0、(b)=0、EXE_EXITCODE=0。

### 15.6 「未判空链式解引用」静态门禁评估结论（2026-12-25 裁决：不入门禁，工具已删）

指挥官要求评估给 check-qml-scope 增设一条「可空属性链式解引用」规则。实做了
tools/check-null-chain.mjs 并三轮迭代（同行守卫 45 处 → ±行窗口守卫 4 处 → 加中段
形态 `obj.NAME.member` 后 30 处），但**极端负控暴露关键失效面**：把本节 15.2 修掉的
原案还原成无守卫的 `row._primarySnippet.text`、连 visible 守卫整条删掉，工具仍不报
——守卫与解引用在不同行、同名又在附近反复出现，「同一表达式」在 QML 里没有可靠
行级边界，行级判定做不成。它恰好检不出自己要抓的那一类，留着只会给后人「已有静态
防护」的错觉 ⇒ 工具已删、不登记 PACKAGE.md。运行期防线改由 route-smoke 承担
（rust-host 会话正把会话页正文搜索步骤加进 route-smoke）。

### 15.7 评估中浮出的两处「真信号」核实结果（指挥官第 2 项）

| # | 位置 | 疑点 | 核实结论 |
|---|---|---|---|
| 1 | SkillsPage.qml:156 `skill.name` | `doInstall(skill, …)` 的形参在调用点可能为 null？ | **已核，不可达。** 全文件仅两个调用链：①`:658 requestInstall(null)`（「添加 Skill」按钮）→ `:146 installDialog.openFor(null, …)` → SkillInstallDialog `openFor` 里 `var s = existingSkill \|\| {}`（:40）兜住 null → 用户在对话框里填六项必填 → `:197 installRequested(skill, …)` 处**重新构造对象字面量**再发出 ⇒ 回传页面时恒为非空对象；②`:743 requestInstall({…})` 直接传对象字面量。故 `skill.name` 读到的永远是对象成员。**不修。** |
| 2 | AppPageHeader.qml:91 `_themeManager.toggleTheme()` | 宿主注入的上下文属性运行期能否为空？ | **能空但已守卫，无需修。** `_themeManager` 声明在 :25：`typeof ThemeManager !== "undefined" ? ThemeManager : null`（Registry.cpp:49 注入；独立预览/qmllint 下不存在 ⇒ null）。:82 按钮 `visible: control._themeManager !== null`，:85/:88 绑定内各自再判，**:91 的 onClicked 也自带 `if (control._themeManager)`**——点击回调是事件触发而非绑定求值，visible 挡不住的问题在这里不适用，且守卫已在。**不修**（文件归 shell 会话，本轮未动）。 |

两条都属「静态看着像、实际路径封闭」，正是 check-null-chain 那类报告命中的典型形态——
反过来佐证了指挥官「留着只会造成错觉」的判断：这批命中要逐条人工追调用链才能定性。

## 16. v1310 真后端接通后的逐页请求增量核对与两处修复（2026-12-25，pages 会话）

api.js 修好后真机开始把请求发到 backend（整轮 181 次）。route-smoke 的逐页增量里
`app:claude/codex/gemini` 与 `prompts` 四槽为 0。核实后确认是两处真缺陷，已修。

### 16.1 app:* 三槽不重拉供应商 —— 真缺陷，已修

| 项 | 内容 |
|---|---|
| 症状 | navigatePage("app:claude"/"app:codex"/"app:gemini") 后 backend 调用增量均为 **0** |
| 根因 | ProvidersPage 的 `currentApp` 只有默认值 `"claude"`，全文件**唯一写它的地方**是页内 AppTabBar 的 `onAppChanged`（要手点 tab 才触发）。壳持 `currentKey`、页持 `currentApp`，两个状态之间**没人桥接** |
| 上游语义 | `App.tsx:1022-1029 selectApp()` 同时 `setActiveApp(app)` ＋ `setCurrentView("providers")`——「选哪个应用」与「看哪个应用页」是同一个动作；本端拆开却没接上 |
| 修法 | ①`AppShell.selectKey` 与 `stack.onCurrentIndexChanged` 都调新增的 `_broadcastAppSlot(key)`，经 `Theme.AppEvents.emit("app-slot-changed", key.substring(4))` 广播**裸 appId**；②ProvidersPage 在既有 onCompleted 里订阅该事件，异值才赋给 currentApp（同值不赋值 ⇒ 不多拉一次），onDestruction 退订 |
| 修后实测 | app:codex delta=**5**、app:gemini delta=**3**（app:claude 仍为 0，因为首屏已加载过 claude，属正确行为）。且参数逐条核过：切 codex 发的是 `get_providers {"app":"codex"}`（日志行 202）、切 gemini 发 `{"app":"gemini"}`（行 207）⇒ **拉的是对应应用的列表，不会显示错误应用的供应商** |

**踩坑记档（供后人）**：第一版修法把 `appKey` 塞进 StackedWidget 的 pageProperties，
结果 apps 页判 ERROR——PlaceholderPage 只声明了 icon/title/hint 三个属性，多出来的键
触发 `Cannot assign to non-existent property`。**pageProperties 只能放目标页面已声明
的属性**；跨页通知一律走 Theme.AppEvents 总线。已做对照实验证实（去掉 appKey 注入后
apps 页恢复 OK）。

### 16.2 prompts 槽挂载不拉取 —— 真缺陷，已修

| 项 | 内容 |
|---|---|
| 症状 | prompts 槽 delta=0 |
| 上游依据 | `PromptPanel.tsx:146-148` `useEffect(() => { if (open) void runExternalReload(); }, [appId, open, …])`，且 `open` 缺省 true（:38）⇒ 面板一挂载就重载列表 |
| 本端原状 | 只有 `onCurrentAppChanged: refresh()`，而 currentApp 恒为默认 "claude" 从不变化 ⇒ **挂载后一次都不拉** |
| 修法 | `Component.onCompleted` 内在 `Mock.ensureRegistered(Api)` 之后补 `refresh()`（等价上游挂载即拉）；`onCurrentAppChanged` 保留不变 |
| 修后实测 | prompts delta=**3**（get_prompts ＋ get_prompt_file_location ＋ 文件原文读取） |

### 16.3 本轮附带发现：三个文件的既有修复被外部覆写回退

14:17 有一轮把 UsagePage/SkillRestoreDialog/SkillsPage 覆写回修复前形态（暂存树反向
拷回所致），check-qml-scope 当场报出 9 处。已重做：UsagePage `_pricingColumns` 移回
根属性区＋`entryCard`→`priceCard`、SkillRestoreDialog `deleteConfirm._entryId`→
`control._entryId`、SkillsPage 三处豁免注释、AppTextField 一处豁免。**教训：同步暂存
树时先比 mtime 定方向**（指挥官本轮已明示），否则旧文件会盖掉新修复。

### 16.4 验证记录（全部实跑，v1310 exe）

| 项 | 结果 |
|---|---|
| route-smoke 逐页增量 | prompts 0→**3**；app:codex 0→**5**；app:gemini 0→**3**；其余槽位不变；`ROUTE_SMOKE_ALL_OK pages=12` |
| run_judge（v1310） | JUDGE_ALL_OK：(a)=0、(b)=0、(c)=0 |
| 冒烟 | 12 套全过；smoke-bottom-nav 由 32 项增至 **36 项**（新增四条 app-slot-changed 断言：①切 app:codex 恰好一次且 payload 为裸 appId；②全局页键不广播；③settings 不广播；④壳侧不去重、去重责任在页面侧） |
| 静态门禁 | 八件全 exit 0（含 check-qml-scope） |
| qmllint | 六个改动文件 0 Error |

**smoke-bottom-nav 的桩改造记档**（下次改这个冒烟的人会用到）：该冒烟用
`new Function` 从 AppShell.qml 源码抽函数体，故新增的 `_broadcastAppSlot`／QML signal
／Theme.AppEvents 都要在桩里补齐——①`STUB_THEME` 加 AppEvents.emitted 桩；
②模板串内加同名空函数吃掉 `appSlotChanged(key)` 信号发射（**必须待在模板串内部**，
放模块顶层则 new Function 体内不可见）；③control 桩对象挂 `_broadcastAppSlot` 成员；
④回归断言经 `s._theme` 读 emitted（模块顶层拿不到 new Function 体内的 Theme 绑定）。
另有两个反复踩的低级坑：追加的断言块落在文件原有 `process.exit` 之后会变死代码
（本次同一陷阱第二次），以及模板字符串内部的注释不得含反引号。

## 17. 冒烟脚本「计数断言护栏」（2026-12-25，指挥官裁令）

### 17.1 起因

「往文件末尾追加断言块」这个动作在本仓踩过两次（smoke-content-search 与
smoke-bottom-nav），两次都表现为**全绿但新断言一条没跑**——新块落在原有
`process.exit(...)` 之后，成了死代码。指挥官要求加护栏：脚本末尾用计数断言
「已执行 N 条」，漏跑就失败。

### 17.2 实现（tools/add-smoke-guard.mjs，零依赖）

给 `tests/smoke/*.mjs` 统一注入两段：
- **头部挂钩**：`let __guardCount = 0` ＋ 在既有 `const check = (cond, msg) => {`
  内首行插 `__guardCount++`。选这个挂钩点是因为它是全部 14 个脚本唯一的统一形态。
- **尾部断言**：①条数断言——实际执行数必须等于 `GUARD_EXPECTED`；②**尾段死代码
  自检**——以 `// __GUARD_ANCHOR__` 注释为界，扫描其后的可执行行，非空即报。
  第二条是必需的：纯计数断言抓不到「追加在最末 exit 之后」的形态（新块的 check
  根本执行不了，计数不变，条数依旧相符）。

用法：`node tools/add-smoke-guard.mjs`（注入）／`--check`（只核对不改）。
期望值来源：同目录 `<脚本名>.guard-count` 里的运行时实测值优先，无则回落静态
`check(` 计数——**循环生成 check 的脚本只有实测值才准**（cli-k2 静态 73、实跑 90）。

### 17.3 当前状态

14 个脚本全部注入，实测条数：api-backend-inject 27、bottom-nav 36、cli-k2 90、
codex-stale 64、content-search 38、hitrowcount 19、plugins-lbatch 39、
plugins-lbatch2 53、plugins-lupdate 29、prompts-pbatch 68、settings-abatch 40、
skill-zip-exits 16、v13-abatch 438、v13-abatch2 63。**14/14 全过且护栏全部生效。**

顺带抓到一处真实既有缺陷：smoke-bottom-nav 有两个收尾 exit，第一个把后面的汇总
打印挡死了（`==== smoke-bottom-nav: pass=… ====` 从未输出过）。已删多余 exit。

### 17.4 负控验证

| 注入形态 | 结果 |
|---|---|
| 追加块到文件最末（原 exit 之后） | exit=1，报「尾部还有 2 行可执行代码」 |
| 追加块到最后一个真 exit 之后 | exit=1，同上——两种踩坑形态都抓住 |
| 还原后 | exit=0，`guard: N 条断言全部执行` |

### 17.5 实现踩坑记档（下次改这个工具的人必读）

护栏代码本身是一段**嵌在模板字符串里的 JS**，转写层数多，反复踩了五个坑：

1. **模板串内的反引号**会提前闭合模板——注释里写 `` `appSlotChanged(key)` `` 直接
   SyntaxError。规则：模板串内部一律不出现反引号。
2. **单反斜杠会被生成时解释**：`split("\n")` 落地成真换行、把语句劈成两半；
   `"\\}"` 落地成 `\}`（字符串里的非法转义）。规则：需要正则时用 `new RegExp`
   ＋字符串，或干脆逐字符判定。
3. **正则字面量里的右花括号**被模板串当插值定界符吃掉（生成出断裂形态）。同上解法。
4. **锚点位置与查找方式**：锚点必须在自检块**之后**（否则把护栏自身十几行算成死
   代码），且要用 `lastIndexOf` 找（自检代码里就有一处同名字符串字面量，
   `indexOf` 会命中它）。
5. **尾段必须运行时读自身源文件**，不能用工具插入时拍的快照——快照含护栏自身，
   会扫到自己刚写进去的内容并报假阳。

另有三处结构性误判已修：IIFE 收尾 `})();` 需放行（允许集含左括号）；
`process.exit(` 开头的行放行（async IIFE 包裹的脚本其收尾 exit 在护栏之后仍会执行）；
`--check` 模式必须与生成时同口径比对期望值（早期只比静态计数，导致循环生成的
脚本每次 --check 都误报 MISMATCH）。

## 18. 已知限制：route-smoke 页级归数与库内 callLater 告警（2026-12-25，backend 会话二分定位后 Commander 裁定归档）

两条已知限制，影响 route-smoke 结果的解读，不影响打包判定（rust-host 已把页级判定
收窄为只统计 Error，本条所列均为 Warning）：

1. **页级计数不能当作该页的缺陷证据**。route-smoke（rust-host/src/main.rs route_drive）
   按"该页导航窗口内的 stderr 增量"归页；异步告警在对象销毁后才落地时会落进**下一页**
   的窗口。实证：同一棵树连跑四次 invalid-context 总数 38→2→0→0，「auth count=57」
   只在首跑出现、复跑即消失——57 条是跨页滞留噪声，不是 auth 页的缺陷。
2. **这批 Warning 的真实来源是 PrismQML 库内 `Qt.callLater` 在对象销毁后执行**
   （Loader 置 sourceComponent=null 后延迟求值仍在跑）。grep 实据
   （<PrismQML 仓库>/prismqml/PrismQML/controls/）：
   - buttons/Button/ButtonCore.qml:247（`Qt.callLater(control._runMenuPrewarmRetry)`）、:322（`_completeHoverExit`）
   - buttons/ButtonDropdown.qml:286（`_syncCascadeMenu`）
   - containers/BottomSheet/BottomSheet.qml:148/:152（`_focusTop`）
   - containers/Drawer/Drawer.qml:97（`_completeInsideOpen`）
   - containers/Drawer/_internal/DrawerOutsideLogic.js:51、DrawerOutsideWindow.qml:74
   项目自身 qml 仅 pages/plugins/PluginsPage.qml 一处提及（且为注释）。修法方向：
   库侧 callLater 回调加存活检查（PrismQML 为只读库，本轮不改）；或修测量口径
   （exact-exempt 已知告警排除出页归属）。二分过程全记录见
   docs/backend/INVENTORY.md「auth 页 Warning 源头二分定位」节。

## 19. 已知限制：pump 宿主下全局页实例计数的"泄漏"读数（2026-12-26，rust-host 会话 A/B/C 对照）

**结论：不是产品缺陷，是测量环境的限制。** 记为已知限制，不派单修 qml。

背景：--snap-seq-keys 序列里数 mcpToolRowProbe 实例得 1→2→3→4→5 递增
（sessions 指纹同形），初判"旧实例泄漏"。指挥官裁决做三组对照
（rust-host/src/main.rs `--leak-ab <A|B|C>`，2026-12-26 实测）：

| 组 | 做法 | 终值 |
|---|---|---|
| A | 全程不取句柄，只在序列末枚举一次 | **5** |
| B | 每次进 mcp 都枚举计数（上一轮同款） | 5（1→5 递增） |
| C | 每步导航后显式 `sendPostedEvents(nullptr, DeferredDelete)` 再计数 | **恒 1** |
| C（sessions 对照） | 同 C 口径，序列换 usage/sessions 交替、按 SessionsPage 指纹计数（`--leak-ab C:sessions`） | **恒 1** |

判读命中"A 也是 5 但 C 回到 1"分支：**真实事件循环下 deleteLater 会正常兑现，
旧实例照常被销毁；本宿主的连续 processEvents 本地循环不处理 DeferredDelete**
（Qt 文档原文即如此写明；prism 自检门控里的
`prism_selfcheck_flush_deferred_delete` 正是为此而设，默认构建无该符号，故
C 组改经宿主自带等价入口 host_window.cpp `host_flush_deferred_delete()`）。

对后续读数的含义：
1. offscreen/pump 取证模式下凡依赖 destroy()/deleteLater 的观察都会偏乐观
   （实例越数越多），**不能据此宣称真机泄漏**；反之真机上销毁正常。
2. 需要枚举实例计数时，计数前应先冲刷 DeferredDelete（C 组口径），
   否则读数含未销毁旧实例。
3. 该限制只影响宿主测试驱动；用户交互运行走真实事件循环，不受影响。

## 20. 已知限制：截图核验的五条口径教训（2026-12-26 / 12-27，rust-host 会话 usage v1216/v1217/v1219＋图标 v1220 轮）

五条都来自真实误判或实测踩坑，写下防止重犯。**核验截图时必须逐条套用**，且每项结论附坐标。

1. **出图前先核对暂存树 qml 是否比上一次出图新。**exe 默认从
   `%LOCALAPPDATA%\cc-switch-prismqml-build\qml` 加载而非项目树；并行会话改 qml
   与本地出图交错时会**静默渲旧代码**。实证：v1216 出图 22:51:15，data 最后一次
   同步暂存树 22:57:20 ⇒ 那批图渲的是"拼 ↑/↓ 箭头"的旧版表头，而当时双方都以为
   已是定稿版。判据：出图前比对 qml 文件 mtime/md5 与自己上一批图的生成时间；
   不同源就不算验收物。
2. **判定"元素可见"不等于"布局正确"。**必须分项核对边界越界、截断、列对齐，
   并且**每轮把上一轮已通过的项目也复查一遍**——回退可能发生在没改动的地方
   （本轮"编辑/删除按钮完整"就是第二轮通过、第三轮改列数组后回退的）。
3. **判定按钮完整＝「同一按钮的上边框横段 ∩ 下边框横段」的公共 x 区间**，取其
   右端为该按钮右缘；参照物取**面板内容右界**＝该按钮所在那几行上近白像素的
   最右 x。余量判据 ≥8px（用户 2026-12-26 批准值）。只出现单边的段直接丢弃。
   两条**已被实测否掉**的旧判据，别再用于本项：
   - 「有无暗像素越过面板边」——遮罩灰底≈(102,102,102) 会被阈值 180 误收；
     v1216/v1217 两轮各因此误判一次（一轮判成"裁了"、一轮判成"没裁"）。
   - 「把相邻两按钮的描边当作同一按钮的两条边」——pricing-1280 上 x=1190 与
     1195 实为「编辑」右／「删除」左两条**不同按钮**的边（1111/1190 才是编辑的
     一对，宽 79px），据此会得出"缺右描边"或"宽 5px"的错结论。
   另注：x≈1220/1224 那类浅线（灰度 223/224）是**行卡内边界**，不是按钮描边；
   按钮真描边灰度约 200 上下。近白阈值取 >248 而非 ==255（不同批次底色在
   254/255 间浮动）。也不要拿"字看着断边"当证据（字形紧贴描边的正常观感即可如此）。

   工具与两套量法都保留、互为校验。**权威判据表述以
   `tools/button-clearance.py` 的头注释（docstring）为准**，此处只记结论与用法：
   - `tools/button-clearance.py <png...> [--row-band Y0 Y1] [--json]`（data 交付，
     退出码可进 CI）。**2026-12-27 已修 billing-edit 假阳**：新增
     `PAIR_WIDTH_TOL=2`（同一行各段宽度差 >2px 即不成对），且**放在收候选行
     阶段而非配对阶段**——放配对阶段会漏进"A 控件上边＋B 控件下边"的跨行凑对
     （data 用合成图复现过：79 与 200 两枚被凑成一对）。搜索框那行是 220 vs 76、
     宽差 144，故被排除。另修一处：显式传 `--row-band` 时旧实现固定从 row_y−12
     起扫会截掉圈定区间上半段，现改为给了行带就以它为准扫全区间。
     ⇒ **无需再给 `--row-band`，默认即正确**（四张 v1219 定价图复验全 ✓ 9px、
     退出码 0）。单测 `tools/test-button-clearance.py`（PIL 造合成图，6/6 通过）
     钉住误判场景：T2＝搜索框行反例、T6＝按 v1216 真实比例造"删除被裁"图，
     确保新过滤器没把真问题滤掉。
     ⚠ 用法注意：对**不含按钮行的图**（tab0/tab1/tab2、base）该脚本返回
     "未找到…行对"且退出码 1——那是预期行为不是失败，别把它当红；只喂含
     操作列的图（pricing／billing-edit）。另 `--x-from` 默认取图宽 60%，会切掉
     靠左的控件，验"搜索框 vs 按钮行"这类靠左目标时须显式放宽（单测 T2 即如此）。
   - 独立复核量法（rust-host 侧，与上者互补）：全高竖描边扫描（灰度 150..245、
     连续行占比 ≥60%）＋逐行纯白最右 x 取众数。同一批图两法结果一致
     （1280：按钮 [1141..1220]、面板 1227；1600：[1448..1527]、面板 1534）。
     **已知差异与优先级**（已写进脚本末尾「已知差异」段）：本工具取"按钮所在
     行的近白最右 x"（单点取样），众数法取"逐行纯白最右 x 的众数"（更抗单行
     异常）；**两法不一致时以众数法为准，再回查本工具**。

4. **直接用发布包内的 exe 跑 offscreen，必须显式设平台插件路径。**
   ```powershell
   $env:QT_QPA_PLATFORM = 'offscreen'
   $env:QT_QPA_PLATFORM_PLUGIN_PATH = '<Qt SDK>\plugins\platforms'
   ```
   原因（§10.9 的设计，非缺陷）：发布包只带 `plugins\platforms\qwindows.dll`
   ——它是给桌面用户双击运行用的，平时用不到 offscreen，故不塞那 114 KB。
   验收链靠 `tools/verify-package.ps1` 的「2b) offscreen 支持」步骤把 SDK 的
   qoffscreen.dll 注入 **WorkRoot 副本**（dist 本体不动），所以那条链上的
   offscreen=ok 是真命中；但**绕过 verify-package 直接对原包跑无头**就会崩：
   实测 exit `-1073740791`＋"no Qt platform plugin could be initialized"。
   处置：像上面那样把插件路径指向 SDK（v1219 轮即此法），或改走 verify-package
   的注入路径。**不要**为此改 package.ps1 让原包自带 qoffscreen（指挥官 2026-12-26
   裁定不加）。

5. **offscreen 截图里图标缺失＝环境限制，根因未定案（2026-12-27 v1220 轮，
   已停止在 offscreen 内加探针）。**
   现象：包内 exe＋包内 qml、offscreen 下，按钮（「新增 MCP」等）与侧栏左上角
   40×40 块都看不到图标墨迹；但 `btn` 字段报 `icVis=1,icOp=1.00,icSize=16x16`。
   实验矩阵（全部 offscreen、同一包内 exe，产物 `_scratch\snap-pkg-icons-v1220\`）：

   | 轮次 | 变量 | mcp-1280 结果 |
   |---|---|---|
   | A | 现状＋QSG_INFO=1 | 基线；stderr 无任何 QSG/RHI 行 |
   | B | ＋QT_QUICK_BACKEND=software | 与 A **逐字节相同** |
   | C | ＋QSG_RHI_BACKEND=d3d11 / opengl | 两档均与 A **逐字节相同** |
   | 对照 | PRISMQML_QML_DIR 指暂存树 vs 包内 | app-claude 逐字节相同（24 张中 22 张同，仅 plugins 两档因异步时序异） |
   | keep | 副本原样 | 基线 |
   | tintoff | 副本内 `_tinted` 强制 false（绕开着色层走原图直绘） | 与 keep **逐字节相同**，图标仍缺 |

   **已坐实的事实**：
   - `GraphicsInfo.api = 1`（Software）：`isSoftware=true isOpenGL=false
     isD3D11=false isVulkan=false`。⇒ offscreen 确实回落到软件渲染后端。
   - 图标源解析**正常**：探针改读 `Icon._resolvedSource` 后得
     `src=qrc:/qt/qml/PrismQML/controls/icons/fluent/Add.svg,iconProp=Add,
     isImageIcon=1,isSvgIcon=1,isTextIcon=0`。旧探针读 `ic.source`（AppShell.qml
     的 `_btnProbe`）而 **Icon.qml 根本没有 `source` 属性**（其属性全集为
     icon/themeAware/_fluentBasePath/_isIconName/_isImagePath/_resolvedSource/
     iconSize/color/iconColor/isTextIcon/isImageIcon/isSvgIcon/isAvatarIcon），
     所以 `src=undefined` 是**探针读错属性的假线索**，不是"源未解析"的证据。
   - QML 侧取数通道：`console.log` **到不了**宿主 stderr 管道（连既有的
     "App.qml: root loaded" 都不见），必须用 `console.warn`（经 prism logger）；
     且 QtObject 根上第二个 `Component.onCompleted` 会报 "Property value set
     multiple times"，探针要合进既有块。
   **未定案的部分**：`_tinted=false` 走的是原图直绘（不经 ShaderEffect），图标
   仍不出现 ⇒ 不能归结为"software 后端不画 ShaderEffect"；更可能是 software
   后端下 SVG 图元本身没渲染。Image 层的加载状态探针（onStatusChanged／
   Component.onCompleted）**一行都没打出来**，那一层无证据、不下结论。
   ⇒ 结论只写到："**截图环境下图元没画出来，原因未定**"。"产品不用修"这句
   **尚未验证**——待用户在真实桌面打开包目视确认后才能定案（指挥官 2026-12-27
   裁决：不再在 offscreen 里加探针）。

附带口径（避免重复争论）：表格列对齐一律用**语义配对＋边缘差**——先按该列实际
对齐方式选定比左缘还是右缘，再把"一个逻辑列"的像素带聚齐（表头标签与其排序
指示符要合并成一个块）后再比。实证两种错法：按 band 序号硬配对会把表头/箭头
拆开导致整表看起来"系统性偏移"（tab2 曾读出 +24~+494，实为 ≤3）；只比中心会让
文本长度差伪装成错位（tab0 时间列左缘 -19 而右缘 +1）。
