# 发布前人工验收清单（RELEASE_CHECKLIST）

> 汇总各页 README 的人工验收步骤，共 **190 条**。本文件只做汇总对照，不替代各页
> README 的技术细节；条目内容与各页 README 原文一致，出处列指回来源。
> 汇总建于 2026-12-24，同日合并各会话新增条目后为 190 条（四批合计 86 条，见文末统计节）。
> 编号冲突处理：sessions 与 settings 的 README 原编号都用 `S`，故汇总表一律加页前缀
> （见下表），**各页 README 原编号不动**，「原编号」列给出对照。

## 编号对照表

| 页 | 新编号段 | 原编号 | 条数 | 来源 README |
|---|---|---|---|---|
| Providers | PROV-* | P1–P16 + 无编号 configImported 节 | 17 | [qml/pages/providers/README.md](../qml/pages/providers/README.md)（「Providers 页人工验收步骤」节） |
| Sessions | SES-* | S1–S24 | 24 | [qml/pages/sessions/README.md](../qml/pages/sessions/README.md) |
| Apps | APP-* | A1–A6 | 6 | [qml/pages/apps/README.md](../qml/pages/apps/README.md) |
| Auth | AUTH-* | U1–U16 | 16 | [qml/pages/auth/README.md](../qml/pages/auth/README.md) |
| MCP | MCP-* | M1–M16 | 16 | [qml/pages/mcp/README.md](../qml/pages/mcp/README.md) |
| Skills | SKILL-* | K1–K32（编号有跳号） | 26 | [qml/pages/skills/README.md](../qml/pages/skills/README.md) |
| Prompts | PRMPT-* | R1–R8 | 8 | [qml/pages/prompts/README.md](../qml/pages/prompts/README.md) |
| Plugins | PLUG-* | L1–L8 | 8 | [qml/pages/plugins/README.md](../qml/pages/plugins/README.md) |
| Usage | USAG-* | G1–G17 | 17 | [qml/pages/usage/README.md](../qml/pages/usage/README.md) |
| Settings | SET-* | S1–S39 | 39 | [qml/pages/settings/README.md](../qml/pages/settings/README.md) |
| Tray | TRAY-* | T1–T5 | 5 | [qml/tray/README.md](../qml/tray/README.md) |
| 外壳（导航/主题） | SHELL-* | H1–H8 | 8 | [qml/README.md](../qml/README.md)（「外壳导航/主题人工验收步骤」节） |

合计 17+24+6+16+16+26+8+8+17+39+5+8 = **190**。

## 标记图例

- 🌐 **需要真实账号/网络或本机装了目标 CLI**：默认离线环境跑不了，须在具备条件的机器上
  单独验。共 7 条：AUTH-7、AUTH-8（OAuth 浏览器授权流）、PLUG-3、PLUG-6（依赖本机
  plugin CLI 与市场数据）、PROV-15（端点测速要真发 HTTP）、PROV-16（拉模型列表）、
  SKILL-12（skills.sh 搜索）。
- 🖥 **系统层副作用**：动作落到 OS 层（注册表/启动项/文件管理器/打开目录/**文件与保存
  对话框**/起终端/重启应用），mock 下不可观测，须真实进程验证。共 **23** 条：
  SES-12、SES-13、**SES-15、SES-16、SES-17、SES-18**、SKILL-9、SKILL-14、SKILL-17、
  **SKILL-24**、SET-3、SET-14、SET-15、SET-16、SET-20、SET-21、SET-24、
  **SET-25、SET-26、SET-27、SET-29、SET-31**。加粗为本轮新增（会话恢复/复制/起终端、
  浏览器打开、配置目录与重启链）。
- ⚠ **依赖未注册命令 / 无 UI 入口 / 运行期待联调确认**：条目已实现但真实进程里走不通或
  未证明命中。原判 **11** 条；**2026-12-25 逐条 grep 重核后，其中 10 条的缺失命令已全部
  落盘注册，⚠ 摘除**（判定方法与当时一致：
  `grep -cE "reg(_sync)?!\(\s*\"<cmd>\"" backend/src/host/mod.rs`，非 0 即已注册）：

  | 条目 | 命令 | 复核结果（2026-12-25） |
  |---|---|---|
  | ~~USAG-14 / USAG-15~~ | `get_request_detail` | ✅ 已注册 mod.rs:1665 → ⚠ 摘除，转常规可验 |
  | ~~AUTH-15~~ | `agy_account_open_login_terminal` | ✅ 已注册 mod.rs:1610 |
  | ~~SKILL-20 / SKILL-21 / SKILL-22~~ | `add_skill_repo` | ✅ 已注册 mod.rs:1629 |
  | ~~SKILL-25~~ | `set_skill_repo_token`、`delete_skill_repo_token` | ✅ 均已注册 mod.rs:1633 / 1637（读侧 `get_skill_repo_tokens` 本就已注册） |
  | ~~SET-38 / SET-39~~ | `get_global_proxy_url` | ✅ 已注册 mod.rs:1669 |
  | ~~SET-13~~ | `get_proxy_stack` | ✅ 已注册 mod.rs:887，且 ProvidersPage.qml:170 已接线消费、CodexStaleNotice.qml 提示条就位 → 可见入口成立，⚠ 摘除 |

  **仍带 ⚠ 的只有 PROV-17**（命令齐、缺的是运行期证据）：`configImported` 的
  `_findAppRoot()` 沿 parent 链找 `objectName==="ccSwitchAppRoot"`，最小窗口复现时未能
  加载 ⇒ 运行期是否命中未证，须宿主联调时确认。故 ⚠ 计数由 11 降至 **1**。

  > 这些条目曾**不是缺陷**，是 backend 尚未接的命令面；验收时按「错误提示可读、页面
  > 不崩」判合格并在结果列注明「N/A（命令未注册）」。**现已全部解除该限制**——上表
  > 十行可按正常预期值验收，不再记 N/A。仅 PROV-17 仍需运行期确认。
- 无标记者：纯 UI + 本地后端命令，隔离环境即可验收。

## 验收前置

1. **启动方式**：用包内 `run.cmd <参数>` 启动（不要双击 exe——exe 经
   `CARGO_MANIFEST_DIR` 编译期路径找 QML，换机会失败；见 docs/PACKAGE.md §7.3）。
   交互验收直接 `run.cmd`（无参数）启动主窗口即可。
2. **数据隔离**：设 `CC_SWITCH_TEST_HOME=<临时目录>`（如
   `%TEMP%\cc-switch-verify-home`）后再启动，使验收写入不落在真实
   `%USERPROFILE%\.cc-switch`；验收后核对真实数据目录指纹不变
   （tools/verify-package.ps1 的隔离断言②同款做法）。
3. **验收顺序建议**：先跑无依赖的只读项（各页打开/列表渲染），再跑写操作
   （增删改切换），最后跑 🌐/🖥 标注项。删除类条目在隔离 HOME 下做。
4. 每页「backend 未就绪」类条目（SES-8、MCP-11、SKILL-10、PLUG-8、
   TRAY-5、SHELL-8）在当前发布包命令已注册的背景下预期**不触发**——按
   「确认错误路径存在且页面不崩」的方式可临时断开对应命令验证，或记录 N/A。

---

## Providers（17 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| PROV-1 | P1 | — | 打开 Providers 页 | Claude tab 显示供应商列表；每项有名称/base URL/操作按钮；当前激活项有「使用中」徽标且删除禁用并给出原因 | get_providers / get_current_provider | providers README | |
| PROV-2 | P2 | — | 切 Codex / Gemini / Kimi tab | 各自独立加载；Kimi 主按钮文案为「启用」（additive），其余为「切换」 | get_providers {app} | providers README | |
| PROV-3 | P3 | — | 点「切换」（Kimi 为「启用」） | 该项变为使用中、旧项取消徽标；失败时顶部红字错误+「重试」可点 | switch_provider / add_provider_to_live_config | providers README | |
| PROV-4 | P4 | — | 「添加」→ 名称留空保存 | 表单内红字「名称必填」，对话框不关 | （前端校验） | providers README | |
| PROV-5 | P5 | — | 填合法值（settingsConfig 用默认种子）保存 | 成功、对话框关闭、列表出现新项 | add_provider {provider, app} | providers README | |
| PROV-6 | P6 | — | 「预览生效配置」 | 展开只读区显示 settings JSON；有 inactive 字段时列出「路径 = 值」；JSON 非法时提示无法预览 | get_provider_editor_view | providers README | |
| PROV-7 | P7 | — | 「从预设填充」选一个预设 | 名称/网站链接/分类/settingsConfig 被预填（Codex 预填 auth+config 形状） | （presets.js 静态子集） | providers README | |
| PROV-8 | P8 | — | 「编辑」改名称后保存 | 名称更新；创建时间/排序等未编辑字段不丢 | update_provider {provider, app, originalId} | providers README | |
| PROV-9 | P9 | — | 上移/下移 | 顺序立即变化并持久；首/尾项对应按钮禁用 | update_providers_sort_order {updates, app} | providers README | |
| PROV-10 | P10 | — | 非使用中项「删除」→ 确认 | 确认后消失；取消不动 | delete_provider {id, app} | providers README | |
| PROV-11 | P11 | — | 「导入默认配置」 | 提示结果并刷新列表 | import_default_config {app} | providers README | |
| PROV-12 | P12 | 库里存在读不出来的行 | 打开页面 | 出现红框条目（名称+错误+「删除」），删除后消失 | get_unreadable_providers | providers README | |
| PROV-13 | P13 | — | 别处切换供应商 / 官方卡变化（事件） | 当前 tab 自动刷新，无需手动 | 事件 provider-switched / proxy-flags-changed / official-account-cards-updated | providers README | |
| PROV-14 | P14 | hermes/openclaw/opencode/zcode/kimi 任一 | 查看 live 配置成员 | hermes 等用 ids 命令、kimi 用 meta.liveConfigManaged → 卡片显示「已加入配置」徽标；读不到数据时不显示且不报错 | get_hermes/openclaw/opencode/zcode_live_provider_ids | providers README | |
| PROV-15 🌐 | P15 | 编辑任一供应商 | 点「端点测速」 | 按钮变"测速中…"并禁用，完成后逐行显示 url·延迟·HTTP·错误；无地址时提示"没有可测地址"不发请求；codex/grokbuild 超时 12s、其余 8s | test_api_endpoints{urls,timeoutSecs?}（ProviderFormDialog） | providers README | |
| PROV-16 🌐 | P16 | 打开 agy 或 opencode 应用的表单 | 点「获取模型列表」 | agy 列出 id；opencode 每条显示 providerId/modelId（不以 : 开头）；其他应用该按钮不可见 | get_agy_models{apiKey,baseUrl} / get_opencode_models | providers README | |
| PROV-17 ⚠ | P17（无编号，README「configImported 跨页刷新」节） | 在设置页完成一次 SQL 导入 | 回到 Providers 页观察列表 | 设置页导入成功 → SettingsPage→AppShell→App.qml 根级 `signal configImported(reason)`；Providers 页**可见**时直接重拉列表，**不可见**时置脏标记、下次可见才刷。**README 明载未验证**：`_findAppRoot()` 沿 parent 链找 `objectName==="ccSwitchAppRoot"`，最小窗口复现时未能加载 ⇒ 运行期是否命中待宿主联调；未命中时需壳侧暴露根对象或加下发信号 | signal configImported → get_providers{app}（ProvidersPage.qml refresh） | providers README | |

## Sessions（24 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| SES-1 | S1 | — | 打开 Sessions 页 | 列表按最后活跃时间降序；工具行右侧可能有「N 分钟前同步」（无数据不显示） | list_sessions、get_session_usage_last_sync | sessions README | |
| SES-2 | S2 | — | 应用筛选切 Claude/Codex/Gemini/全部 | 列表随之过滤 | （前端过滤） | sessions README | |
| SES-3 | S3 | — | 搜索框输入标题片段 | 实时过滤（标题/目录/会话 ID）；无结果显示"没有匹配的会话" | （本地搜索） | sessions README | |
| SES-4 | S4 | — | 点一条会话 | 右侧显示标题+[来源]、用量摘要（Token 数，费用>0 带 $）、消息列表 | stream_session_messages / get_session_messages、get_session_usage_summary | sessions README | |
| SES-5 | S5 | — | 检查消息渲染 | 用户/助手角色区分；text 正常换行；thinking/tool_call/tool_result 各有独立样式；旧格式（只有 content）也显示 | （流式事件 :chunk/:done/:error） | sessions README | |
| SES-6 | S6 | — | 长会话滚动 | 可滚动、气泡宽度自适应 | — | sessions README | |
| SES-7 | S7 | — | 「关闭」 | 回到仅列表状态 | get_session_image（图片块按需取图） | sessions README | |
| SES-8 | S8 | backend 命令未注册（见前置 4） | 打开页面 | 显示"加载会话列表失败：<原文>"+"重试"，点击可重试 | catch 路径 | sessions README | |
| SES-9 | S9 | 有一条本地会话记录 | 点开会话，观察流式路径 | 先出"加载中"再逐步出现消息（按 chunk 合并）；done 后 loading 结束、总条数为 0 时显示空态而非残留骨架 | stream_session_messages 事件 :chunk/:done | sessions README | |
| SES-10 | S10 | 命令未注册或首 chunk 前失败 | 同上场景断言后备 | 自动回退 get_session_messages 一次性读取，消息照常显示、不白屏不重复报错 | get_session_messages（_streamFallback） | sessions README | |
| SES-11 | S11 | 会话消息含图片块（image） | 打开该会话 | 图片首次可见即取一次并渲染（get_session_image → {mediaType,base64} → data URL），同键二次打开走缓存不再请求 | get_session_image{providerId,sourcePath,image} + imageCache | sessions README | |
| SES-12 🖥 | S12 | 会话有 projectDir；宿主支持 reveal | 详情头部路径行点「在文件夹中显示」 | 文件管理器定位到 projectDir；无 projectDir 显示"未知目录"且按钮禁用；失败只 toast 错误原文 | reveal_session_path（session_manager.rs 语义） | sessions README | |
| SES-13 🖥 | S13 | 选中一条有消息的会话；宿主支持保存对话框 | 点「导出为 Markdown 文件」 | 宿主弹保存对话框（默认文件名＝标题清洗后 + `.md`）；确认后 toast「已导出到 <路径>」；取消无任何提示 | save_file_dialog → export_session_markdown | sessions README | |
| SES-14 | S14 | 同上 | 观察导出内容 | 与上游同 messages 的输出逐字一致（对拍已证）；无消息时按钮禁用 | exportMarkdown.js（对拍脚本 `_scratch/parity/parity.mjs`）；按钮 enabled 绑定 | sessions README | |
| SES-15 🖥 | S15 | 列表里有带恢复命令的会话（后端产出 `resumeCommand`） | 观察列表行 | macOS 上显示两个按钮「在 <终端> 中恢复」+「复制恢复命令」；非 macOS 只显示「复制恢复命令」；无 `resumeCommand` 的行两个都不显示 | 双按钮块 SessionsPage.qml:527-550（`_hasCommand` 与平台门槛各自独立） | sessions README | |
| SES-16 🖥 | S16 | 同上，宿主支持起终端 | 点「在 <终端> 中恢复」 | 终端窗口打开并跑恢复命令；toast「已在 <终端> 中运行恢复命令」。入参 `{command, cwd: projectDir}`；终端显示名取 `get_settings().preferredTerminal` 经词典映射（macOS only），取不到用原值 | launch_session_terminal{command,cwd}（SessionsPage.qml:284 `launchResume()`） | sessions README | |
| SES-17 🖥 | S17 | 终端打不开（宿主不支持/终端缺失） | 点「在 <终端> 中恢复」 | 恢复命令被复制进剪贴板，toast「无法打开 <终端>：<错误>。恢复命令已复制，可以粘贴到任意终端运行。」（复制自身失败也不掩盖错误） | 同上行 catch 分支；mock `setLaunchError` 可复现 | sessions README | |
| SES-18 🖥 | S18 | 任意平台的会话列表里有带恢复命令的行 | 点该行的「复制恢复命令」 | 剪贴板得到恢复命令；macOS 提示「已复制恢复命令」，非 macOS 提示「…这个平台暂不支持一键恢复，请在项目目录下粘贴到终端运行」；无 resumeCommand 的行不显示该按钮 | Qt.application.clipboard.setText（SessionsPage.qml `copyResume()` :313-326；**不走** copy_text_to_clipboard 命令） | sessions README | |
| SES-19 | S19 | 列表有可删会话 | 点行内「删除」 | 确认框标题「删除会话「<标题>」？」＋正文含删除后果说明；取消无副作用 | delete_session（行内按钮 :913-925、确认框 :1112-1136） | sessions README | |
| SES-20 | S20 | 确认框打开 | 点「删除会话」 | toast「已删除会话「<标题>」」；该行消失；正在查看该会话则详情关闭；若来自底栏则退出多选。失败时 toast「删除会话失败: <原文>」且列表不变 | delete_session{id}（confirmDelete 单删分支 :497-547） | sessions README | |
| SES-21 | S21 | 点工具行「选择多个…」 | 观察列表 | 进入多选：统计栏「共/匹配 N 个会话 · 全选匹配结果 · 清空 · 退出选择」；行首出现勾选框；恢复/复制按钮隐藏；底栏「还没有选择会话」＋禁用「删除会话」 | （前端多选态）:694-701/:743-785/:840-845/:938-968 | sessions README | |
| SES-22 | S22 | 多选态勾 2 条 → 底栏「删除 2 个会话…」→ 确认 | 观察结果 | 标题「删除 2 个会话？」、正文按应用分组列后果；确认后成功项消失、toast「已删除 2 个会话」并退出多选。部分失败：失败项留下且仍在选中集、toast「N 个会话删除失败」附首个错误原文 | delete_sessions{ids}（批删分支、底栏文案分流 :950-960） | sessions README | |
| SES-23 | S23 | 列表含 copilot/agy 会话（mock fixture s-5/s-6） | 多选态观察这些行 | 勾选框禁用、点行不响应，副行右端显示各自提示语（copilot「请在 GitHub Copilot CLI 中删除此会话…」/agy「请在 Antigravity 中删除会话…」）；「全选匹配结果」跳过它们；行内「删除」按钮禁用 | canDelete/_nativeDeleteHintKey :358-385、:871-881 | sessions README | |
| SES-24 | S24 | — | 跑静态检查与 node 冒烟 | qmllint 0 Error（33 条全为既有 [missing-property] 类）；`node tests/smoke/smoke-v13-abatch.mjs` 全过（117 ok / exit 0），含删除命令四态与 QML 接线断言 | tests/smoke/smoke-v13-abatch.mjs V1.3 E 区块 | sessions README | |

## Apps（6 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| APP-1 | A1 | — | 打开 Apps 页 | 19 个应用卡片网格，每张显示名称、AppId、能力位摘要、「侧栏中/已隐藏」标记 | （内嵌 catalog + get_settings） | apps README | |
| APP-2 | A2 | — | 搜索框输入 | 按名称/AppId 过滤 | — | apps README | |
| APP-3 | A3 | — | 点卡上「侧栏中/已隐藏」标记 | 标记翻转并保存；重进页面仍保持 | get_settings / save_settings | apps README | |
| APP-4 | A4 | — | 逐个隐藏到只剩一个 | 最后一个不可再隐藏 | save_settings | apps README | |
| APP-5 | A5 | — | 点卡片本体 | 发出 appRequested(appId)；外壳应切到该应用供应商页 | signal appRequested（shell 路由配合） | apps README | |
| APP-6 | A6 | — | 「刷新」 | 重取设置，开关状态与磁盘一致 | get_settings | apps README | |

## Auth（16 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| AUTH-1 | U1 | — | 打开 Auth 页 | 平台 tab（Codex/Claude/Copilot/xAI）+ 账号列表；默认账号有「默认」徽标；失效账号有「需要重新登录」 | auth_get_status {authProvider} | auth README | |
| AUTH-2 | U2 | — | 切平台 tab | 各自加载；无账号显示空态文案 | auth_get_status | auth README | |
| AUTH-3 | U3 | 有非默认账号 | 「设为默认」 | 徽标转移并刷新 | auth_set_default_account {authProvider, accountId} | auth README | |
| AUTH-4 | U4 | — | 「删除账号」→ 确认 | 移除；删默认账号时自动顺延一个为默认 | auth_remove_account | auth README | |
| AUTH-5 | U5 | — | 「全部登出」→ 确认 | 账号清空、显示空态 | auth_logout {authProvider} | auth README | |
| AUTH-6 | U6 | — | 「添加账号」 | 打开登录对话框，初始为说明+「开始登录」 | — | auth README | |
| AUTH-7 🌐 | U7 | 真实账号+网络 | 「开始登录」 | 调 auth_start_login 后显示验证码（大字号+复制）与授权链接（可复制链接），并按间隔自动检查 | auth_start_login / auth_poll_for_account | auth README | |
| AUTH-8 🌐 | U8 | 浏览器可完成授权 | 浏览器完成授权 | 轮询取到账号 → 对话框自动关闭、列表出现新账号（mock 下约 6 秒） | auth_poll_for_account | auth README | |
| AUTH-9 | U9 | — | 「取消登录」/直接关窗 | 调 auth_cancel_login、停止轮询、无残留 | auth_cancel_login {authProvider, deviceCode} | auth README | |
| AUTH-10 | U10 | — | 登录过期或后端报错 | 显示"登录失败：<后端原文>"+"重试"/"关闭" | catch 路径 | auth README | |
| AUTH-11 | U11 | — | 官方账号卡变化（事件） | 受影响平台的列表自动刷新 | 事件 official-account-cards-updated | auth README | |
| AUTH-12 | U12 | Claude 平台、后端可用 | 打开 Auth 页（或点「刷新」） | get_claude_login_switch 返回 active:false 且 blocked:"wsl" → 页顶 WSL 受阻提示+当前登录；blocked:"overrideDir" → "只能用卡片「打开终端」选账号"文案；命令失败或未返回该键 → 不显示提示、不影响账号列表 | get_claude_login_switch（AuthPage.qml:49） | auth README | |
| AUTH-13 🖥 | U13 | 切到 WorkBuddy tab | 点工具栏「打开 WorkBuddy」 | 打开当前选中版本的客户端；失败只 toast 后端原文（无成功提示——上游也只 catch 后报错）。入参 `{edition: null}`＝当前版本 | workbuddy_account_open_app（AuthPage.qml:75；:51 `_canOpenWorkBuddy`） | auth README | |
| AUTH-14 | U14 | Antigravity tab，登录等待中，backend 回 `login_surface === "desktop"` | 观察等待区 | 显示「未检测到 agy CLI，已改用桌面端登录…」说明 + 按钮「打开 Antigravity」，点击调 agy_account_open_desktop | agy_account_open_desktop（LoginDialog.qml:73-90 `reopenLoginUi()`、:334-351 UI） | auth README | |
| AUTH-15 | U15 | Antigravity tab，登录等待中，`login_surface` 非 desktop | 同上 | 显示「已在终端打开 agy…」说明 + 按钮「重新打开终端」，点击调该命令（不重置这次登录）；ACP 流不给按钮。（2026-12-25 ⚠ 摘除：`agy_account_open_login_terminal` 已注册 mod.rs:1610，真实后端可验） | agy_account_open_login_terminal（LoginDialog.qml，ACP 判定 :60-62） | auth README | |
| AUTH-16 | U16 | CodeBuddy tab，登录轮询进行中 | 观察等待区 | 显示「已在终端打开 codebuddy…」说明 + 按钮「重新打开终端」，点击调该命令；登录完成或出错后按钮消失 | codebuddy_account_open_login_terminal（LoginDialog.qml:66-67 `_canReopenCodebuddy`、:334-351） | auth README | |

## MCP（16 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| MCP-1 | M1 | 有至少一个 MCP 服务器 | 打开 MCP 页 | 列表按当前 tab 应用过滤显示；每行有启停开关/名称/描述/编辑/删除 | get_mcp_servers | mcp README | |
| MCP-2 | M2 | 同上 | 切 Claude/Codex/Gemini tab | 开关列反映该应用的启用状态 | （复用 M1 数据） | mcp README | |
| MCP-3 | M3 | 列表非空 | 拨动某行开关 | 启停持久化，Toast 提示已启用/已禁用 | toggle_mcp_app {serverId,app,enabled} | mcp README | |
| MCP-4 | M4 | — | 「新增 MCP」→ 填表单保存 | 新条目出现；校验失败显示错误 Toast | upsert_mcp_server {server} | mcp README | |
| MCP-5 | M5 | 有可删条目 | 行内删除 → 确认框 | 确认后消失 | delete_mcp_server {id} | mcp README | |
| MCP-6 | M6 | — | 点「全部启用/停用」 | 当前 tab 所有条目批量启停（在途计数与失败计数准确） | toggle_mcp_app ×N | mcp README | |
| MCP-7 | M7 | 本机有未纳管 MCP | 等页面自动扫描出横幅；点「查看并导入」勾选导入；或「忽略」 | 横幅"N 个尚未纳入"；导入成功刷新列表；忽略后横幅消失 | scan_unmanaged_mcp_servers / import_mcp_from_apps {ids} | mcp README | |
| MCP-8 | M8 | 列表非空且有启用项 | 点「检查连通性」 | 各条目标记"检查中…"，随后逐个变为 已连通/需要授权/连接失败 | start_mcp_connectivity_checks {serverIds} + 事件 :chunk{requestId,serverId,status} | mcp README | |
| MCP-9 | M9 | 检查进行中 | 再点一次或离开页面 | 旧批被取消（checking 复位）、新批开始；离页时退订+取消 | cancel_mcp_connectivity_checks {batchId} | mcp README | |
| MCP-10 | M10 | 全部未启用 | 点「检查连通性」 | 无请求发出（只检查当前 tab 启用项） | （_enabledFor 过滤） | mcp README | |
| MCP-11 | M11 | backend 未注册连通性命令（见前置 4） | 点「检查连通性」 | Toast 显示后端错误文本，列表不崩 | catch 路径 | mcp README | |
| MCP-12 | M12 | 库里有读不出的 MCP 行 | 打开页面 | 不可读条目可见且只能删除 | get_unreadable_mcp_servers | mcp README | |
| MCP-13 | M13 | 检查进行中且部分条目已回结果 | 观察仍在"检查中…"的条目直到 done | :done 的 received < 已提交 ids 时，剩余 checking 条目复位为 unchecked（不留假"检查中…"）；随后按钮恢复可用 | start_mcp_connectivity_checks 事件 :done{received} | mcp README | |
| MCP-14 | M14 | 一批检查未结束时再操作 | 再次点「检查连通性」或离开页面 | 先 cancel_mcp_connectivity_checks{batchId} 取消旧批（checking 复位）、新批开始；离页同样取消+退订；取消失败不影响界面 | cancel_mcp_connectivity_checks{batchId} + onDestruction | mcp README | |
| MCP-15 | M15 | 已有 MCP 服务器入库 | 点工具行「按这里的开关重写各应用配置」 | 成功后 toast「已按这里的开关重新写入 N 个应用的配置」（N＝结果条数）；列表随后刷新。入参 `{apps: null}`（缺省＝全部受管应用，排除 openclaw/claude-desktop） | resync_mcp_to_apps{apps}（McpPage.qml:259-281 `resyncToApps()`、按钮 :400-407） | mcp README | |
| MCP-16 | M16 | mock 注入部分失败 / 整批失败 | 同上 | 部分失败 → warning「N 个应用写入失败：<应用显示名、以「、」连接>」；整批 reject → error「错误」＋后端原文。两种情况下按钮在途期间禁用（`_resyncing`），完成后恢复 | 同上行分流 McpPage.qml:265-280；mock 钩子 setResyncFailApps/setResyncError | mcp README | |

## Skills（26 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| SKILL-1 | K1 | 有已安装 skill | 打开 Skills 页 | 左侧列表显示 name；右侧详情（名称/描述/标识/仓库/目录/启用应用） | get_installed_skills | skills README | |
| SKILL-2 | K2 | 同上 | 点列表项 | 右侧详情随选中变化 | （本地选择） | skills README | |
| SKILL-3 | K3 | 同上 | 切应用 tab 后拨动启用 | 该 skill 对应用的启用状态变化 | toggle_skill_app {id,app,enabled} | skills README | |
| SKILL-4 | K4 | — | 「添加 Skill」→ 填 name/description/directory/repoOwner/repoName → 提交 | 安装成功出现在列表 | install_skill_unified {skill,currentApp} | skills README | |
| SKILL-5 | K5 | — | 「从备份中恢复」→ 选一条备份恢复 | 恢复后列表出现该 skill | get_skill_backups → restore_skill_backup {backupId,currentApp} | skills README | |
| SKILL-6 | K6 | 有备份条目 | 备份管理里删除一条 | 确认后消失 | delete_skill_backup {backupId} | skills README | |
| SKILL-7 | K7 | 有 skill | 行内卸载 → 确认框 | 确认后消失 | uninstall_skill_unified {id} | skills README | |
| SKILL-8 | K8 | — | 「刷新」类按钮/重进页面 | 本地元数据重扫，列表更新 | refresh_local_skill_metadata | skills README | |
| SKILL-9 🖥 | K9 | 详情面板可见 | 点「查看」（目录） | 文件管理器打开 skill 目录 | open_skill_dir {directory} | skills README | |
| SKILL-10 | K10 | backend 未就绪（见前置 4） | 打开页面 | 错误 Toast + 重试入口，页面不崩 | catch 路径 | skills README | |
| SKILL-11 | K11 | — | 「搜索 skills.sh」输入 <2 字符后回车/点「搜索」 | 不发请求，显示"至少输入两个字符" | （前端短查询守卫） | skills README | |
| SKILL-12 🌐 | K12 | 网络可用 | 搜索常见词，再重复点「搜索」/翻页 | 首次搜索清空重查；每次 search_skills_sh{query,limit:20,offset:已累积数}，结果按 key 去重后追加、计数标签实时更新 | search_skills_sh{query,limit,offset} | skills README | |
| SKILL-13 | K13 | 搜索结果有条目 | 点一条搜索结果 | 打开安装对话框并预填（name/directory/repoOwner/repoName/repoBranch），确认后走安装 | install_skill_unified{skill,currentApp} | skills README | |
| SKILL-14 🖥 | K14 | 宿主支持打开目录 | 工具栏「打开 Skills 目录」 | 文件管理器打开配置目录下 skills（不存在先建）；失败只 toast；目录文本经 tooltip 可见 | open_cc_switch_skills_dir（SkillsPage.qml:274） | skills README | |
| SKILL-15 | K15 | — | 页面加载 | get_cc_switch_skills_dir 静默预取目录字符串供按钮 tooltip；失败不提示不打挂页面 | get_cc_switch_skills_dir | skills README | |
| SKILL-16 | K16 | 在别处删除过 skills 备份位置后回到本页 | 回到 Skills 页再点「从备份中恢复」 | 页面可见即预拉备份列表（失败静默），对话框列表为最新 | get_skill_backups（onVisibleChanged 预拉） | skills README | |
| SKILL-17 🖥 | K17 | 宿主支持文件对话框 | 点「从 ZIP 安装」→ 选一个含 SKILL.md 的 zip | 安装成功 toast；列表刷新出现新 skill；取消对话框则无任何提示 | open_zip_file_dialog → install_skills_from_zip{filePath,currentApp} | skills README | |
| SKILL-18 | K18 | zip 内有条目与已装同名 | 同上 | 同名条目被跳过并 warning 列出「directory（已被 X 使用）」；ZIP 无技能时 info 提示；失败时 error toast 且列表仍刷新 | install_skills_from_zip（四态分支） | skills README | |
| SKILL-19 | K25 | — | 点工具行「仓库管理」 | 标题「管理技能仓库」；「添加技能仓库」表单（占位文案取自词典）；「已添加的仓库」列出 mock 两条（anthropics/skills、obra/superpowers）；打开即拉一次仓库列表 | get_skill_repos（SkillsPage.qml:262-283 `openRepoManager`、SkillRepoDialog.qml:76-86 `openFor`） | skills README | |
| SKILL-20 | K26 | 同上 | 仓库 URL 填 `http://gitlab.example.com/group/x` 点添加 | 表单内红字「GitLab / Gitea 仓库只支持 https 地址」（不上 Toast）；填乱码则「无效的仓库 URL 格式」。（2026-12-25 ⚠ 摘除：`add_skill_repo` 已注册 mod.rs:1629，提交路径可验） | add_skill_repo（SkillRepoDialog.qml:217-236 `addRepo`、:202-207 `_isInsecureRepoUrl`） | skills README | |
| SKILL-21 | K27 | 同上 | URL 填 `owner/name` 或 `https://github.com/o/n.git`＋分支留空 | 新增成功、输入框清空、toast「仓库 o/n 已添加，识别到 0 个技能」；同 owner/name 再添加为覆盖不追加。（2026-12-25 ⚠ 摘除：同 K20，`add_skill_repo` 已注册） | add_skill_repo（SkillsPage.qml:285-301 `addRepo`；mock INSERT OR REPLACE 语义） | skills README | |
| SKILL-22 | K28 | 列表有仓库 | 取消勾选某仓库 | 该仓库停用语义写回（enabled=false），副行改显示「已停用，不参与发现」；重新勾上恢复。（2026-12-25 ⚠ 摘除：原「`add_skill_repo` 未注册故 toast 错误」阻塞已解除 mod.rs:1629） | add_skill_repo（SkillRepoDialog.qml:336-339 勾选框、repoSubLine :464-475；SkillsPage.qml:319-327） | skills README | |
| SKILL-23 | K29 | 列表有仓库 | 点删除图标→确认 | 确认框正文「删除仓库 owner/name」；确认后 toast「仓库 owner/name 已删除」且条目消失；取消无副作用 | remove_skill_repo{id}（SkillRepoDialog.qml:478-486、SkillsPage.qml:303-317） | skills README | |
| SKILL-24 🖥 | K30 | 同上 | 点「在浏览器打开」（Globe 图标） | 调 open_external{url}（`https://<host>/<owner>/<name>`）；宿主不支持时 warning Toast | open_external（SkillsPage.qml:342-346、SkillRepoDialog.qml:209-211） | skills README | |
| SKILL-25 | K31 | 对话框下部「访问令牌」区 | 观察并保存令牌 | 列出已设令牌的主机（或「还没有设置访问令牌」）；说明文案按 secureStorage 二选一；站点/令牌任一为空 → 红字「请填写站点和令牌」；保存成功清输入并刷新列表。（2026-12-25 ⚠ 摘除：写/删两命令均已注册 mod.rs:1633 / 1637，保存与删除均可验） | get_skill_repo_tokens（读）+ set/delete_skill_repo_token（三命令均已注册）（SkillRepoDialog.qml:88-150、UI :386-462） | skills README | |
| SKILL-26 | K32 | — | 点工具行「导入已有」 | 有未纳管条目 → info Toast「本机有 N 个 Skill 不在 CC Switch 管理中」＋逐条列目录与来源应用（最多 8 条）；无条目 → success「未发现需要导入的技能…」；命令失败 → error Toast | scan_unmanaged_skills（SkillsPage.qml:349-375 `scanUnmanaged`） | skills README | |

## Prompts（8 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| PRMPT-1 | R1 | 有提示词 | 打开 Prompts 页 | 列表按名称排序显示（名称/说明/已启用徽标） | get_prompts {app} | prompts README | |
| PRMPT-2 | R2 | 三个 tab | 切 Claude/Codex/Gemini | 各自独立加载 | get_prompts | prompts README | |
| PRMPT-3 | R3 | 列表非空 | 点某条 | 右侧只读显示正文 | （本地状态） | prompts README | |
| PRMPT-4 | R4 | — | 「添加提示词」→ 名称留空保存 | 「名称必填」红字，对话框不关 | （前端校验） | prompts README | |
| PRMPT-5 | R5 | — | 填 name/description/content 保存 | 成功、关闭、列表出现 | upsert_prompt {app,id,prompt} | prompts README | |
| PRMPT-6 | R6 | 编辑已有条目 | 「编辑」改内容保存 | 更新成功；原 id/createdAt/enabled 保留 | upsert_prompt（同 id） | prompts README | |
| PRMPT-7 | R7 | 某条未启用 | 行内「启用/禁用」 | 徽标切换并持久 | enable_prompt {app,id} | prompts README | |
| PRMPT-8 | R8 | 某条存在 | 行内「删除」→ 确认 | 确认后消失 | delete_prompt {app,id} | prompts README | |

## Plugins（8 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| PLUG-1 | L1 | — | 打开 Plugins 页 | 「已安装 N / 发现 N」两个视图按钮带计数；默认视图加载市场列表与已安装列表 | list_plugin_marketplaces {app}、list_installed_plugins {app} | plugins README | |
| PLUG-2 | L2 | — | 切「已安装/发现」视图 | 两视图切换、计数正确 | （switchView） | plugins README | |
| PLUG-3 🌐 | L3 | 发现视图有条目 | 点条目「安装」 | 安装成功；需配置的条目提示"安装后需要配置" | install_plugin {app,id} | plugins README | |
| PLUG-4 | L4 | 有已安装插件 | 拨动启停开关 | 启用/停用持久化；提示"改动在新的会话中生效" | set_plugin_enabled {app,id,enabled} | plugins README | |
| PLUG-5 | L5 | 有已安装插件 | 「卸载」 | 确认后移除 | uninstall_plugin {app,id} | plugins README | |
| PLUG-6 🌐 | L6 | — | 「刷新市场」类按钮 | 市场列表重新拉取 | refresh_plugin_marketplaces {app} | plugins README | |
| PLUG-7 | L7 | 有目录筛选标签 | 点筛选标签 | 目录按标签过滤 | （本地过滤） | plugins README | |
| PLUG-8 | L8 | backend 未就绪（见前置 4） | 打开页面 | "加载失败"卡片显示后端消息 + 「重试」 | catch 路径 | plugins README | |

## Usage（17 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| USAG-1 | G1 | 有用量数据 | 打开 Usage 页 | 标题/副标题、汇总卡与趋势图渲染；大数据自动降采样（≤240 点） | get_usage_summary + get_usage_trends（同参数） | usage README | |
| USAG-2 | G2 | — | 点应用筛选按钮（如 Codex） | 汇总与趋势按 appType 重取 | get_usage_* {appType} | usage README | |
| USAG-3 | G3 | — | 点时间范围预设按钮 | 汇总与趋势按 start/end 重取 | get_usage_* {startDate,endDate} | usage README | |
| USAG-4 | G4 | — | 查看定价相关区块 | 模型定价表可用（缺数据时有占位/错误态） | get_model_pricing {} | usage README | |
| USAG-5 | G5 | — | 查看统计区块 | provider 维度统计展示 | get_provider_stats（五键参数） | usage README | |
| USAG-6 | G6 | 任一加载失败 | 「重试」按钮 | 重新拉取，错误卡片消失 | 重试路径 | usage README | |
| USAG-7 | G7 | 有请求日志数据 | 查看「请求日志」区 | 表头十列（时间/应用/供应商/模型/成本/新增输入/输出/缓存命中/速度/首字）与数据列对齐；金额为 `$` 前缀字符串；时间为 MM-dd HH:mm | get_request_logs{filters,page,pageSize}（UsagePage.qml:213-231；列 `_logColumns` :164、取值 `logCellText` :182） | usage README | |
| USAG-8 | G8 | 日志多于 20 条 | 点「下一页」/「上一页」 | 分页条显示「共 N 条记录」与「页码 / 总页数」；首页时「上一页」禁用、末页时「下一页」禁用；每翻一页重新发请求（不是本地切片） | logsPrevPage/logsNextPage :234-235；分页条 :938-958 | usage README | |
| USAG-9 | G9 | — | 切应用筛选按钮 | 汇总卡、趋势图、请求日志**三者同时**按新 appType 重取，且日志回到第 0 页（不残留旧应用的页码） | 筛选 onClicked → reload + loadLogs(true) + loadPricingSources :305-312 | usage README | |
| USAG-10 | G10 | 日志为 0 条 | 查看该区 | 显示「暂无数据」占满一行，分页条不出现；页头「重试」按钮可见可点 | 空态 :920-929；分页条 visible 条件 :935 | usage README | |
| USAG-11 | G11 | backend 未就绪或命令失败 | 查看错误态并点「重试」 | 该区显示后端原文（黄字）+「重试」按钮；**其它区块不受影响**（汇总卡/趋势/定价/统计照常） | logsError 分支 :226-228、错误标签 :840-847 | usage README | |
| USAG-12 | G12 | 某应用 providerName 缺失 | 查看该行「供应商」列 | 回落显示 providerId，不显示空白或 undefined | logCellText case 2 :191 | usage README | |
| USAG-13 | G13 | — | 查看「计费模式」区与定价目录同步块 | 每应用一行显示「请求模型」或「返回模型」（查询失败的那行显示「错误」黄字）；下方同步块显示目录来源、自动同步开/关、上次同步日期；lastSyncError 非空时红字显示 | get_pricing_model_source :246-259、get_models_dev_sync_config :270-277；UI :670-793 | usage README | |
| USAG-14 | G14 | 有请求日志数据 | 点日志表任意一行 | 弹出「请求详情」对话框，含四个分区（基本信息/Token 用量/成本/性能）；点「关闭」或遮罩关闭。（2026-12-25 ⚠ 摘除：`get_request_detail` 已注册，host/mod.rs:1665，真实后端可验） | get_request_detail{requestId}（RequestDetailDialog.qml `openFor()`；行点击为日志 delegate 内 MouseArea） | usage README | |
| USAG-15 | G15 | 详情命令返回 null 或出错时 | 点错误卡片上的「重试」 | 重新发一次请求、呈现同样结果（仍未找到则仍为「未找到」）；不重复叠加对话框、不卡死。（2026-12-25 ⚠ 摘除：命令已注册，不再限定 mock 期） | RequestDetailDialog `load()` catch 分支 | usage README | |
| USAG-16 | G16 | **mock 环境**（无 backend 上下文，或 backend 无该命令时的错误分支之外） | 依次点四条不同样本的行 | ①proxy 样本：性能区出 tok/s 与首字/耗时；②会话导入样本：无「供应商 ID」「来源」行、性能区走「估算」文案；③未定价样本：成本区合计显示「未定价」且有红字错误信息块；④加价样本：成本区出现长上下文/快速模式/倍率行、基本信息含「请求模型」行 | 同上；四形态定义见 mock.js `requestDetail()` 的样本注释 | usage README | |
| USAG-17 | G17 | mock 环境 | 观察「合计」行与金额格式 | 已定价样本合计加粗显示 `$…`；未定价样本显示「未定价」且弱化；所有金额均为字符串直显（不做数值换算） | UsagePage `_sections()` 成本分区；对照上游 RequestDetailPanel.tsx:281-300 | usage README | |

## Settings（39 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| SET-1 | S1 | — | 打开设置页 | 各组开关反映当前设置（原样保留策略：未受管字段不丢） | get_settings | settings README | |
| SET-2 | S2 | — | 改任一受管开关后「保存」 | 保存成功；重进页面状态保持 | save_settings {settings} | settings README | |
| SET-3 🖥 | S3 | — | 拨动「开机自启」并保存 | 系统层自启状态跟随变化（仅状态真变时发） | save_settings + 伴随 set_auto_launch {enabled} | settings README | |
| SET-4 | S4 | — | 「关闭时最小化到托盘」「静默启动」「自动下载更新」「启动时检查新版本」「本地路由」各开关 | 各自保存生效 | save_settings | settings README | |
| SET-5 | S5 | — | 「启用应用诊断日志」开→关 | 关掉后「日志级别」卡片禁用 | set_log_config {config{enabled}} | settings README | |
| SET-6 | S6 | 日志已启用 | 在「日志级别」下拉选 trace | 级别持久化 | set_log_config {config{level}} | settings README | |
| SET-7 | S7 | — | 「压缩 Codex 历史会话」开关 | 压缩状态切换；加载期间禁用防重复 | get/set_codex_session_compression {enabled} | settings README | |
| SET-8 | S8 | 外观分组可见 | 切主题（明/暗/跟随系统）与设计皮肤 | 界面即时换肤，重启后保持 | ConfigManager.setTheme/setSkin（无后端命令） | settings README | |
| SET-9 | S9 | Codex 分组可见 | 点「把迁入的官方会话还原回官方组」→ 确认框点「关闭」 | 成功 → toast「已按备份还原…（N 个会话文件、M 条索引记录）」；无账本 → info「当前 Codex 目录没有可恢复的迁移备份」；开关被重开 → info「…已跳过还原」；失败 → error toast 带错误串且不改任何状态（可重试，命令幂等） | restore_codex_unified_history | settings README | |
| SET-10 | S10 | 同 SET-9 | 确认框点「取消」 | 对话框关闭，不发命令、无任何状态变化 | （ConfirmDialog rejected） | settings README | |
| SET-11 | S11 | — | 还原进行中连点按钮 | 按钮禁用防重复（busy 态） | restore_codex_unified_history（忙态守卫） | settings README | |
| SET-12 | S12 | — | 设置页首次打开 | 日志配置与 Codex 压缩状态从后端载入；两命令各自失败只出对应 toast，不影响其余分组渲染 | get_log_config / get_codex_session_compression | settings README | |
| SET-13 | S13 | 打开 Providers 页 Codex 应用（CodexStaleNotice 提示条可见时） | 在持有 staleClients 的页面关掉「Codex 可能还在用旧的」提示 | 仅当 staleClients.unverified 为真才发 acknowledge_codex_stale_clients；daemon/others 两类不发；成功后发 codexStaleAcknowledged 信号供 CodexStaleNotice 移除提示条；失败 toast 且提示仍在可重试。（2026-12-25 ⚠ 摘除：数据源 `get_proxy_stack` 已注册 mod.rs:887，ProvidersPage.qml:170 已接线消费、CodexStaleNotice.qml 就位 ⇒ 可见入口成立） | acknowledge_codex_stale_clients（数据源 get_proxy_stack） | settings README | |
| SET-14 🖥 | S14 | 设置页「应用诊断日志」分组 | 标题行点「打开日志」 | 文件管理器定位到日志文件；命令不可用时 error toast「打开日志所在位置失败：…」 | reveal_app_log_file（SettingsPage.qml:233） | settings README | |
| SET-15 🖥 | S15 | 「其他备份」分组展开后任一行 | 点右侧文件夹图标 | 文件管理器打开该类别目录；tooltip「在文件管理器中显示」 | list_backup_locations → reveal_backup_location{id} | settings README | |
| SET-16 🖥 | S16 | 上述任一按钮进行中 | 再点另一按钮 | 两路共用 busy 状态，第二处在飞行期间禁用；失败后按钮恢复可重试 | reveal_backup_location / reveal_app_log_file（共用 busy） | settings README | |
| SET-17 | S17 | 「其他备份」中 deletable 为假的行（如 database） | 观察该行 | 不显示删除按钮，只有文件夹图标 | list_backup_locations（visible: deletable !== false） | settings README | |
| SET-18 | S18 | — | 点某可删行的删除图标 | 弹确认框：标题「删除「<类别名>」？」，正文=类别 hint + 「将永久删除 <路径> 中的 <大小> 备份…」；取消则不发命令 | delete_backup_location 前置确认 | settings README | |
| SET-19 | S19 | — | 确认框点「删除」 | 按钮文案转「删除中...」；成功 → toast「已删除，释放 <size>」且该行消失；失败 → toast「删除失败」+ 原错误串，行仍在、可重试 | delete_backup_location{id} | settings README | |
| SET-20 🖥 | S20 | 「SQL 导入导出」分组首见 | 观察分组 | 说明行 + 「选择 SQL 文件」「导出 SQL 备份」两枚按钮；无状态卡片 | （分组 UI；上游 ImportExportSection） | settings README | |
| SET-21 🖥 | S21 | — | 点「选择 SQL 文件」→ 对话框选 .sql | 按钮变「导入」+ 下方显示文件名 + 「清除」按钮出现；取消则静默不变 | open_file_dialog（settings mock 契约 string|null） | settings README | |
| SET-22 | S22 | — | 点「清除」 | 回到未选态，状态归 idle | clearIeSelection()（前端） | settings README | |
| SET-23 | S23 | 已选中 sql 文件 | 点「导入」 | importing 卡片→结果卡片：成功=绿（含备份 ID、「数据已刷新」）；带 warning=橙（warning 原文 + importPartialHint）；失败=红（message 或 configCorrupted）；`success=false` 也走红色正常分支 | import_config_from_file{filePath} → ConfigTransferResult{success,message,backupId?,warning?}（success=false 是正常返回非 reject） | settings README | |
| SET-24 🖥 | S24 | — | 点「导出 SQL 备份」 | 保存对话框默认名 `cc-switch-export-<时间戳>.sql`；取消静默；成功 green toast「配置已导出到：\n<路径>」 | save_file_dialog{defaultName} → export_config_to_file{filePath} | settings README | |
| SET-25 🖥 | S25 | — | 打开设置页 | 「存储位置」分组显示当前配置目录（或空）+ 说明文字；**无**「保存」按钮（未脏） | get_app_config_dir_override（SettingsPage.qml:581 `loadAppConfigDir()`） | settings README | |
| SET-26 🖥 | S26 | — | 手工改路径（未保存） | 标题行右侧出现「保存」按钮 | appConfigDirty :620 | settings README | |
| SET-27 🖥 | S27 | — | 点「浏览目录」→ 选目录 | 输入框填入所选路径；**仍无命令发出**（等保存）；取消则什么都不变。⚠ 该路径经 `pick_directory`/文件对话框，受 A 批 comdlg32 已知问题影响 | pick_directory（browseAppConfigDir() :595；后端未就绪时只 toast） | settings README | |
| SET-28 | S28 | — | 点「恢复默认目录」 | 输入框清空；「保存」按钮仍在（相对初值为脏）；不立即发命令 | resetAppConfigDir() :616 | settings README | |
| SET-29 🖥 | S29 | — | 点「保存」（路径有变） | toast「设置已保存」并**弹出「需要重启应用」**；清空后保存则传 null（恢复默认） | set_app_config_dir_override{path}（saveAppConfigDir() :624） | settings README | |
| SET-30 | S30 | 重启提示框已弹 | 点「稍后重启」 | 关闭提示，**不调 restart_app**，设置保持已存 | deferRestart()（上游 SettingsPage.tsx:433-436 同语义） | settings README | |
| SET-31 🖥 | S31 | 重启提示框已弹 | 点「立即重启」 | 调 restart_app；成功即进入重启（UI 不再更新）；宿主未就绪时 toast「应用重启失败…」+ 原因 | restart_app（restartNow() :652） | settings README | |
| SET-32 | S32 | — | 只改**非目录类**设置后保存 | **不弹**重启提示（对照上游 appDirChanged 唯一判据） | save() :665 与 saveAppConfigDir() :624 互不触发 | settings README | |
| SET-33 | S33 | — | 打开设置页 | 「数据库备份」分组显示现有备份行（人类可读时间 · 大小）或空态「暂无备份」 | list_db_backups（loadDbBackups() :689） | settings README | |
| SET-34 | S34 | — | 点「立即备份」 | toast「备份创建成功」，新行出现，「其他备份」总览同步刷新 | create_db_backup（createDbBackup() :701） | settings README | |
| SET-35 | S35 | — | 点行尾铅笔图标 → 改成新名回车 | toast「备份重命名成功」；空名提交**不发命令** | rename_db_backup{id,newName}（startRenameDbBackup() :718 / confirmRenameDbBackup() :727） | settings README | |
| SET-36 | S36 | — | 点行尾删除图标 | 弹「确认删除备份」；确认后行消失 + toast「备份已删除」；取消则不变 | delete_db_backup{id}（doDeleteDbBackup() :751） | settings README | |
| SET-37 | S37 | — | 「路由」分组改代理地址后保存 | toast「代理设置已保存」；**清空后保存 = 设为直连**（不是报错） | set_global_proxy_url{url}（saveGlobalProxyUrl() :849） | settings README | |
| SET-38 | S38 | — | 点「清除」 | 输入框清空且「保存」变为可用；**不立即发命令**。（2026-12-25 ⚠ 摘除：读侧 `get_global_proxy_url` 已注册 mod.rs:1669，首屏读取正常） | set_global_proxy_url / clearGlobalProxyUrl() :869 | settings README | |
| SET-39 | S39 | — | 观察「全局代理」首屏 | 输入框反映已存的全局代理值，无值时为空（不再出 warning toast）。**预期已改**：原写「空 + warning toast」是 `get_global_proxy_url` 未注册所致（README 明载非缺陷）；该命令现已注册 mod.rs:1669 ⇒ 按本行新预期验 | get_global_proxy_url（loadGlobalProxyUrl() :832，已注册） | settings README | |

## Tray（5 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应命令/事件 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| TRAY-1 | T1 | 托盘图标存在 | 点开托盘面板 | 面板加载状态快照与用量摘要 | tray_panel_state、get_usage_summary {} | tray README | |
| TRAY-2 | T2 | 面板打开 | 查看用量数字 | 显示汇总（失败时显示回退值而非崩溃） | get_usage_summary catch → Toast | tray README | |
| TRAY-3 | T3 | — | 点「打开主窗口」类动作 | 发 action 并发 openMainRequested 信号给宿主 | tray_panel_action {id:"show_main"} | tray README | |
| TRAY-4 | T4 | — | 点「退出」 | 发 action + quitRequested，应用退出 | tray_panel_action {id:"quit"} | tray README | |
| TRAY-5 | T5 | backend 未就绪（见前置 4） | 打开面板 | Toast 显示后端错误，面板不崩 | catch 路径 | tray README | |

## 外壳 · 导航/主题（8 条）

| 编号 | 原# | 前置条件 | 操作 | 预期 | 对应实现 | 出处 | 结果/备注 |
|---|---|---|---|---|---|---|---|
| SHELL-1 | H1 | 应用启动完成 | 依次点击侧栏全部条目（12 键） | 每次切换到对应页面；页头图标/标题随 currentKey 变化 | selectKey / headerFor（AppShell.qml） | qml/README.md | |
| SHELL-2 | H2 | 在任一全局页 | 点「应用」分组下某应用项 | 切到该应用的 Providers 页 | pageSourceFor（AppShell.qml:106-110） | qml/README.md | |
| SHELL-3 | H3 | 在应用页 | 再点全局条目 | 正常切回；槽位复用不重建卡死 | indexForKey | qml/README.md | |
| SHELL-4 | H4 | — | 点页头右侧明暗切换图标 | 主题明/暗切换，提示文案随之变化 | _themeManager.toggleTheme() | qml/README.md | |
| SHELL-5 | H5 | 设置页外观分组 | 主题三选（明/暗/跟随系统） | ConfigManager.setTheme 生效，界面即时变化 | AppearanceSection.qml | qml/README.md | |
| SHELL-6 | H6 | 同上 | 设计皮肤下拉选择 | ConfigManager.setSkin 生效 | AppearanceSection.qml | qml/README.md | |
| SHELL-7 | H7 | 首次进入 | 观察初始选中 | currentKey 为空时自动选第一项 | AppShell.qml:357 | qml/README.md | |
| SHELL-8 | H8 | backend 未就绪（见前置 4） | 进入任一页 | 各页自带错误态+重试，外壳不崩 | 各页 catch 路径 | qml/README.md | |

---

## 统计与填写说明

- 共 **190** 条：PROV 17、SES 24、APP 6、AUTH 16、MCP 16、SKILL 26、PRMPT 8、
  PLUG 8、USAG 17、SET 39、TRAY 5、SHELL 8。（逐前缀 `grep -c` 实测核对，合计 190；
  `uniq -d` 查无重号。）
- 🌐 需真实账号/网络或本机 CLI **7** 条（AUTH-7/8、PLUG-3/6、PROV-15/16、SKILL-12）；
  🖥 系统层副作用 **23** 条；⚠ 依赖未注册命令或无入口 **1** 条（2026-12-25 由 11 降至 1，
  仅余 PROV-17 待运行期证据；逐条摘除记录见「标记图例」的 ⚠ 表）；「backend 未就绪」
  类验证路径 **6** 条（SES-8、MCP-11、
  SKILL-10、PLUG-8、TRAY-5、SHELL-8；处理方式见「验收前置」第 4 条）。
- 第一批合并（2026-12-24，26 条，编号续接各页原编号）：
  SES-9…SES-12（流式消息/后备路径/图片块/在文件夹中显示）、AUTH-12
  （Claude 登录开关受阻提示）、MCP-13/MCP-14（连通性 done 收敛/取消旧批）、
  PROV-15/PROV-16（端点测速/拉模型列表）、SKILL-11…SKILL-16（skills.sh 搜索
  短查询守卫/分页去重/搜索结果预填安装/打开目录/目录预取/备份列表刷新）、
  SET-9…SET-19（还原迁移历史三分支+取消+忙态、首开载入、staleClients 确认、
  打开日志、备份位置 reveal×2+忙态、deletable 假值行、删除确认、删除执行）。
- 第二批合并（2026-12-25，V1.3 A 批相关 10 条）：**SES-13/SES-14**（导出 Markdown：
  保存对话框默认名 + 内容与上游对拍一致）、**SKILL-17/SKILL-18**（从 ZIP 安装：
  成功/取消静默 + 同名跳过 warning 与空 ZIP info 四态）、**SET-20…SET-24**（SQL
  导入导出分组首见、选文件、清除、导入三态卡片、导出备份默认名）、
  **PROV-17**（configImported 跨页刷新——providers README 该节**无表格编号**，按其
  「V1.3 A 批：configImported 跨页刷新」小节内容编为 P17 位并标 ⚠，README 原文照录）。
- 第三批合并（2026-12-25，V1.3 E/F 批与 usage 第 6/7 项，**46 条**）：
  - **SES-15…SES-24（10 条）**：会话恢复双按钮与平台门槛、起终端、终端打不开时回落
    复制、复制恢复命令（S18，指挥官点名项）、单删/批删与多选态、copilot/agy 原生删除
    提示、静态检查与冒烟。含复制恢复命令的实现说明修正：它走
    `Qt.application.clipboard.setText` 而**不是** `copy_text_to_clipboard` 命令。
  - **AUTH-13…AUTH-16（4 条）**：WorkBuddy 打开客户端、Antigravity 桌面/终端两种登录形态
    的重开、CodeBuddy 终端重开。
  - **MCP-15/MCP-16（2 条）**：按开关重写各应用配置的成功计数与部分失败分流。
  - **SKILL-19…SKILL-26（8 条，原编号 K25–K32）**：仓库管理表单、URL 校验、添加/覆盖、
    勾选停用、删除确认、浏览器打开、访问令牌读写、导入已有扫描。
  - **USAG-7…USAG-13（7 条）**：请求日志十列表格与分页、切筛选联动、空态、错误重试、
    providerName 回落、计费模式来源与定价目录同步块。
  - **SET-25…SET-39（15 条）**：存储位置分组全链（读/脏态/浏览/重置/保存/稍后重启/
    立即重启/非目录类不弹提示）+ db 备份族四条 + 全局代理地址三条。
  - ⚠ 新标注 **7 条**（AUTH-15、SKILL-20/21/22/25、SET-38/39），缺失命令已逐条写入
    「标记图例」的 ⚠ 表；命令名以本仓 `qml/**` 实际 invoke 为准回改过两处 README 笔误
    （launch_session_terminal、copyResume 的剪贴板写法）。
- 第四批合并（2026-12-25 补，usage 请求详情，**4 条**）：**USAG-14…USAG-17** ——
  点日志行开请求详情对话框（G14，⚠ 依赖 `get_request_detail`，backend 已派单注册中，
  真实后端下按「错误可读＋可重试＋页面不崩」判合格）、错误态重试（G15，同 ⚠）、
  mock 环境下的四种形态差异（G16：proxy 性能行／会话导入估算文案／未定价合计／
  加价档位与倍率行）、金额格式与合计强调（G17）。**G16/G17 需 mock 环境**——
  backend 未注册该命令时只能看到错误分支，故这两条在真实包里记 N/A 而非失败。
  ⚠ 计数由 9 增至 **11**（新增 USAG-14/15）。
- ⚠ 摘除批（2026-12-25，指挥官裁决「已注册的去 ⚠」，本会话执行）：按判定方法
  `grep -cE "reg(_sync)?!\(\s*\"<cmd>\"" backend/src/host/mod.rs` 对 ⚠ 表全部命令逐条重核，
  **十条的缺失命令已全部落盘注册**，对应 ⚠ 标记从各条目与本表移除——
  `get_request_detail`（mod.rs:1665，USAG-14/15）、`agy_account_open_login_terminal`
  （:1610，AUTH-15）、`add_skill_repo`（:1629，SKILL-20/21/22）、
  `set_skill_repo_token` + `delete_skill_repo_token`（:1633/:1637，SKILL-25）、
  `get_global_proxy_url`（:1669，SET-38/39）、`get_proxy_stack`（:887，SET-13——且
  ProvidersPage.qml:170 已接线消费、CodexStaleNotice.qml 提示条就位，可见入口成立）。
  这十条可按正常预期值验收，**不再记 N/A**。仅 **PROV-17** 仍带 ⚠（命令齐，缺的是
  `configImported._findAppRoot()` 的运行期证据）。**连带影响**：USAG-15 的前置条件由
  「命令未注册期间」改为「命令返回 null 或出错时」；SET-39 的预期由「空输入框 +
  warning toast」改为「反映已存值、无值时为空」（旧预期是未注册所致，README 明载非缺陷）。
  ⚠ 计数 11 → **1**。
- 验收人在最后两列（出处后的「结果/备注」）填写：通过 / 失败（附现象与日志路径）/
  N/A（附原因，如 backend 未注册或 ⚠ 条目暂无入口）。整体验收结论写本文件末尾
  追加的「验收记录」节。