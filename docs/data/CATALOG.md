# 上游 `src/config/` 文件清点与静态化分类

> 数据会话（S3）交付物。上游只读参考：`<上游仓库>`（v4.0.60，commit 53b32e783）。
> 提取脚本：`tools/extract-catalog.mjs`（仅 Node 内置能力，本机 node v24.18.0）。
> 重跑命令见文末「验证」。统计生成于 2026-12-23。

## 总览

| 项 | 数 |
|---|---|
| 上游 `src/config/*.ts` 总数 | 54 |
| 其中 `.test.ts`（测试，不导出） | 13 |
| 非测试文件 | 41（40 个 .ts + 1 个 appInstallers.json） |
| 成功导出为 `shared/catalog/*.json` | **40**（39 个 .ts 提取 + appInstallers.json 原样复制） |
| 未导出 | 2 个非测试（presetModelMetadata.ts、codexTemplates.ts）+ 13 个测试 = 15 |
| catalog JSON 合计大小 | 1,892,796 B（脚本口径，紧凑序列化；磁盘上带缩进约 2.7 MB） |
| JSON.parse 校验 | 40/40 通过 |

注：40 个导出 JSON 中每个都含 `_meta`（来源路径、提取时间、提取器、条目计数、被剔除字段清单），复核时以 `_meta` 为准。

## 逐文件分类（41 个非测试文件）

分类口径：**静态数据** = 顶层导出的运行时值全部可由纯字面量构成；**预设映射** = 静态数据的子集（provider/model 预设表）；**动态逻辑** = 导出含函数且函数参与构造导出数据；**类型** = 只有 `interface`/`type` 导出（无运行时值，无需导出）。

### 已导出（40 项，来源 → 输出）

| 上游文件 | 输出 JSON | 分类 | 主要条目（计数取自各 JSON `_meta.entries`） |
|---|---|---|---|
| appSpecs.ts | appSpecs.json | 静态数据 | APP_IDS 19、APP_SPECS 19、ROUTE_MODE_APP_IDS 6、APP_IDS_WITH 14 |
| constants.ts | constants.json | 静态数据 | TEMPLATE_TYPES 8、PROVIDER_TYPES 3、OAUTH_PROVIDER_TYPES 3 |
| presetFamilies.ts | presetFamilies.json | 静态数据 | PRESET_FAMILIES 19、PRESET_PLAN_KEYS 11、PRESET_REGION_KEYS 2 |
| presetSearchAliases.ts | presetSearchAliases.json | 静态数据 | PRESET_SEARCH_ALIASES 67 |
| presetSortOrder.ts | presetSortOrder.json | 静态数据 | PRESET_SORT_WEIGHTS 1 |
| userAgentPresets.ts | userAgentPresets.json | 静态数据 | USER_AGENT_PRESETS 5 |
| claudeProviderPresets.ts | presets.claude.json | 预设映射 | providerPresets 151 |
| claudeDesktopProviderPresets.ts | presets.claudeDesktop.json | 预设映射 | claudeDesktopProviderPresets 140、CLAUDE_DESKTOP_ROLE_ROUTE_IDS 4 |
| codexProviderPresets.ts | presets.codex.json | 预设映射 | codexProviderPresets 149（另有 2 个生成函数见下） |
| geminiProviderPresets.ts | presets.gemini.json | 预设映射 | geminiProviderPresets 54 |
| copilotProviderPresets.ts | presets.copilot.json | 预设映射+工具 | copilotProviderPresets 125、copilotOfficialPreset、COPILOT_* 常量 6 组 |
| dshProviderPresets.ts | presets.dsh.json | 预设映射 | dshProviderPresets 125、dshAccountPreset 7 |
| hermesProviderPresets.ts | presets.hermes.json | 预设映射 | hermesProviderPresets 131、hermesApiModes 4 |
| hermesBuiltinProviderIds.ts | hermesBuiltinProviderIds.json | 静态数据 | HERMES_BUILTIN_PROVIDER_IDS（数组，_meta 计 0 因字符串数组按对象键计）|
| kimiProviderPresets.ts | presets.kimi.json | 预设映射 | kimiProviderPresets 125、kimiAccountPreset 7、KIMI_CAPABILITIES 5；kimiConfigSchema 另附 `kimiConfigSchemaShape`（zod 声明的静态转述，见「限制」）|
| mcodeProviderPresets.ts | presets.mcode.json | 预设映射 | mcodeProviderPresets 126、mcodeOnlyPiPresets 1 |
| ompProviderPresets.ts | presets.omp.json | 预设映射（派生） | ompProviderPresets 126（由 piProviderPresets map 而来，导入即求值，导出的是求值结果）|
| openclawProviderPresets.ts | presets.openclaw.json | 预设映射 | openclawProviderPresets 132、openclawApiProtocols 5 |
| opencodeProviderPresets.ts | presets.opencode.json | 预设映射 | opencodeProviderPresets 119、OPENCODE_PRESET_MODEL_VARIANTS 5 |
| piProviderPresets.ts | presets.pi.json | 预设映射 | piProviderPresets 127（内部调用 piModel() 构造，导入时已执行，导出结果为静态）|
| grokBuildProviderPresets.ts | presets.grokBuild.json | 预设映射 | grokBuildProviderPresets 54、grokBuildOfficialPreset |
| zcodeProviderPresets.ts | presets.zcode.json | 预设映射 | zcodeProviderPresets 12、zcodeProviderKinds 3 |
| codebuddyProviderPresets.ts | presets.codebuddy.json | 预设映射 | codebuddyProviderPresets 7 |
| qoderProviderPresets.ts | presets.qoder.json | 预设映射（派生） | qoderProviderPresets 124 |
| workbuddyProviderPresets.ts | presets.workbuddy.json | 预设映射 | workbuddyProviderPresets 151、WORKBUDDY_DEFAULT_CONFIG 4 等 |
| workbuddyChatPresets.ts | presets.workbuddyChat.json | 预设映射（派生） | workbuddyChatPresets 74 |
| codingPlanProviders.ts | codingPlanProviders.json | 预设映射 | CODING_PLAN_PROVIDERS 11；pattern（RegExp）已结构化还原为 `{urlHostPattern, path?}`（10/11 条，zhipu_team 本身 pattern=null；往返自检通过）|
| balanceProviders.ts | balanceProviders.json | 预设映射 | BALANCE_PROVIDERS 7；pattern 同上（6/7 条解码，88api 为手拼 RegExp 保留 rawSource；往返自检通过）|
| universalProviderPresets.ts | presets.universal.json | 预设映射 | universalProviderPresets 2 |
| directoryApps.ts | directoryApps.json | 静态数据 | DIRECTORY_APPS 19、DIRECTORY_APP 19、ALL_DIRECTORY_FIELDS 21 |
| agyPresetModels.ts | agyPresetModels.json | 静态数据 | AGY_GEMINI_4_MODELS 4 条（非 export const，经脚本内受控文本解析抽取，`_meta.selfCheck` 记录自检结果；两个消费函数为纯逻辑剔除）|
| hermesProviderMeta.ts | hermesProviderMeta.json | 静态数据 | HERMES_PROVIDER_SOURCE_FIELD/_CUSTOM_LIST/_DICT 3 常量（isHermesReadOnlyProvider 函数剔除）|
| piModelCatalog.ts | piModelCatalog.json | 静态数据 | piModelCatalog 107 条目；PI_MODEL_CATALOG_REFERENCE 为 symbol 无法 JSON 化（记录在 `_meta.valuesWithFunctionsStripped`）；piModel/getPiModelCatalogReference 为函数（空对象占位）|
| piThinkingProfiles.ts | piThinkingProfiles.json | 静态数据 | PI_THINKING_LEVELS 7、piThinkingProfiles 18、piThinkingBindings 32（getPiThinkingProfile/resolvePiThinkingProfile 函数剔除）|
| mcpPresets.ts | mcpPresets.json | 静态数据 | mcpPresets 5（getMcpPresetWithDescription 函数剔除；其 isWindows() 分支在纯静态导出中无影响——函数体不在数据里）|
| copilotConfig.ts | copilotConfig.json | 静态数据 | COPILOT_API_FORMATS 5、COPILOT_LEGACY_ENV 13、COPILOT_REASONING_EFFORTS 7 等 6 组常量（工具函数剔除）|
| qoder.ts | qoderEdition.json | 静态数据 | qoderEdition、qoderToolId 2 常量 |
| workbuddy.ts | workbuddyEdition.json | 静态数据 | workbuddyAppName/workbuddyDataDirDisplay/workbuddyEdition 3 常量 |
| workbuddyOfficialMeta.ts | workbuddyOfficialMeta.json | 静态数据 | WORKBUDDY_ACCOUNT_AUTH_PROVIDER 1 常量 |
| appInstallers.json | appInstallers.json | 静态数据（原样复制） | 顶层 18 个应用键；逐字复制 + `_meta` |

### 未导出（15 个文件）

| 文件 | 分类 | 原因 |
|---|---|---|
| presetModelMetadata.ts | 动态逻辑 | 全部导出是 `lazy(() => ...)` thunk（codex/openclaw/hermes/opencode/mcode/pi/kimi/codebuddy 8 个 modelSources），且依赖 `extractCodexBaseUrl` 等运行时函数从预设 config 反推 base URL；静态化需在 QML 侧复刻或后端提供。其消费方是 Providers 页的「模型来源提示」，Phase 1 可不做。 |
| codexTemplates.ts | 类型+单函数 | 只有 `interface CodexTemplate` 与 `getCodexCustomTemplate()`（返回字面量模板）。模板值本身可以硬编码进 QML/Rust，但只有一个消费者，不值得进 catalog；需要时直接读上游源码。 |
| *.test.ts ×13 | 测试 | vitest 测试文件，无生产数据。其中 `codexProviderPresets.tokenPlanTextOnly.test.ts`、`jiekouProviderPresets.test.ts` 等含对预设的断言，可作为字段语义参考。 |

## 提取脚本说明（`tools/extract-catalog.mjs`）

机制（本机 node v24.18.0，零第三方依赖）：

1. **预编译**：把上游 `src/` 拷到系统临时目录，对每个 `.ts/.tsx` 做正则改写——相对导入补 `.ts` 后缀或解析到 `index.ts`，`@/` 别名改写成相对路径。原因：node 原生 TS 类型剥离在 ESM 下不给裸说明符补扩展名，`registerHooks` 也收不到这类导入的 resolve 调用（实测 v24.18.0）。
2. **stub**：上游没有 node_modules。`vitest`/`zod`/`smol-toml` 经 `registerHooks.resolve` 重定向到 data: URL 链式 stub；`src/types.ts` 整个替换为链式 stub——因为它的 `export interface ProviderCategory` 等被上游以**值导入**形态引用（`import { ProviderCategory } from "../types"`），类型剥离后无运行时导出，node 会抛 "does not provide an export named"。stub 显式补齐了 config/* 实际引用的名字。
3. **求值导出**：逐文件 `import()`，把每个命名导出做 JSON 安全序列化（symbol 跳过、函数替换为 `"__fn__"` 占位后剔除并计数，记入 `_meta.valuesWithFunctionsStripped`）。凡上游模块顶层就执行完的派生（如 omp/qoder/workbuddyChat 由 piProviderPresets map 而来），导出的即求值结果，无损。
4. **`_meta`**：每个输出 JSON 首键为 `_meta`，含 `source`（上游相对路径）、`extractedAt`、`entries`（各顶层值的条目数）、剔除清单。

### 已知限制（如实记录）

- **kimi zod schema**：`kimiConfigSchema` 运行时是 zod Proxy 空壳（JSON 化 `{}`）。已补 `kimiConfigSchemaShape`：由脚本从上游 `kimiProviderPresets.ts` 的 schema 声明（约 30-63 行）**受控文本解析**转述——括号深度感知地抽出每个字段的 zod 调用链（`call`/`method`/`arg`/嵌套 `fields`，如 provider.type=z.enum(KIMI_PROVIDER_TYPES)、models=z.record(z.string(), z.object({...})).passthrough()）。这是结构描述不是可执行校验；QML/Rust 端如需强校验按此形状自行实现。上游消费点：`src/components/providers/forms/KimiProviderForm.tsx:138,445`、`forms/helpers/kimiToml.ts:82`（均为表单 safeParse，不影响预设数据本身）。
- **createUsageScript**：核查结论——它**不在导出的静态数据里**。`CODING_PLAN_PROVIDERS`/`BALANCE_PROVIDERS` 条目只有 `{id,label,pattern}`；`usage_script` 是运行时由 `injectCodingPlanUsageScript`/`injectBalanceUsageScript`（`codingPlanProviders.ts:214`、`balanceProviders.ts:81`）注入到 provider.meta 的。其值 = `createUsageScript(overrides)` = `{...DEFAULT_USAGE_SCRIPT, ...overrides}`（`src/types.ts:89-101`，DEFAULT_USAGE_SCRIPT = `{enabled:false,language:"javascript",code:"",timeout:10,autoQueryInterval:5}`）。overrides 的三个输入全部可静态得出：`enabled=codingPlanEnabledByDefault(id)`（`id!=="volcengine"`，`codingPlanProviders.ts:142-148`）、`templateType="token_plan"|"balance"`（`constants.ts:31-32`）、`codingPlanProvider=id`。**Rust 端复刻只需这 5+3 个字段拼装，无 TOML/JS 模板逻辑**（早期文档说“含 TOML 拼接”有误——createUsageScript 本体就是浅合并；TOML 在别处的 usage 查询执行层）。脚本 stub 现已与上游逐字一致，注入路径若被走到也能得到真实值。
- **smol-toml stub**：grokBuild/codingPlan/balance 相关 util 的 toml parse/stringify 是恒等 stub，但这些函数只在运行时被 config 文件调用，不进导出数据，无影响。
- **agyPresetModels.json**：`AGY_GEMINI_4_MODELS` 为非 export const，脚本用「正则定位字面量块 + Function 求值」抽取（块内断言无变量引用/展开），带自检（4 个期望 id 齐全、每条 maxTokens/maxOutputTokens/effortVariants/supportsImages 结构完整），结果记入 `_meta.selfCheck` 与 `_meta.sourceLines`。
- **hermesBuiltinProviderIds 等字符串数组** `_meta.entries` 计 0：jsonSafeCount 按对象键计数，数组长度才是真实条目数，复核时以 JSON 内容为准。
- **pattern 解码边界**：`decodeUrlHostPattern` 只认 `urlHostPattern()` 固定模板（前后缀剥离 + 最后一个 `\.?(?::\d+)?` 锚点切分 host/path）；不匹配的手拼 RegExp（如 balance 表的 88api，前缀是 `https://` 而非 scheme 通配）保留 `{rawSource, note}`。每条解码结果都过「按模板重建 RegExp，source 必须与原 source 全等」的往返自检，不一致即抛错终止。

## 验证（可重跑）

```bash
# 提取（Git Bash，项目根执行）
cd "/x/Aquila/NAS/桌面/cc-switch-prismqml"
node tools/extract-catalog.mjs          # 期望：成功提取 40 项，失败 0；agy 自检通过；pattern 解码 10+6 条
# 一键验证（文件数 / JSON 可解析 / _meta.source+_meta.entries 齐全）
node tools/verify-catalog.mjs --expect 40   # 期望：全部通过 ✓，退出码 0
```

2026-12-23 实际运行输出（节选）：

```
上游 config 文件总数: 54（其中 .test.ts 13 个）
agyPresetModels.json 已补全: AGY_GEMINI_4_MODELS 4 条（自检通过: gemini-4-hydrogen,gemini-4-neon,gemini-4-carbon,gemini-4-argon）
codingPlanProviders.json: pattern 解码 10 条
balanceProviders.json: pattern 解码 6 条，无法解码 1 条
presets.kimi.json: kimiConfigSchemaShape 已生成（2 个顶层字段：provider,models）
成功提取 40 项: … 合计 1892796 B … 失败/跳过 0 项

$ node tools/verify-catalog.mjs --expect 40
catalog 目录: …/shared/catalog
文件数: 40（期望 40）
通过: 40，失败: 0
全部通过 ✓   （退出码 0）
```

## 给外壳/Providers 会话的使用提示

- Provider 预设 JSON 的通用形状：`{ id, name, category, websiteUrl?, settingsConfig, defaultModels?, ... }`（各 app 略有差异，以 `presets.<app>.json` 实际内容为准）。
- QML/Rust 读取时先剥掉 `_meta` 再遍历；`_meta.entries` 可做完整性断言（例如 claude 预设应为 151）。
- 应用列表与能力表用 `appSpecs.json`（APP_IDS 19 个，含 localProxy/routeMode/stack/additive/mcp/prompts/skills 布尔矩阵），与后端 `AppType::spec` 同源。
- codingPlan/balance 表的 `pattern` 是 `{urlHostPattern: host正则片段, path?: 路径前缀}`（RegExp 片段的 String.raw 原样形态）；重建方式见 `utils/urlHostPattern.ts:7-13` 模板（QML 里等价于 `new RegExp(prefix+host+"\\.?(?::\\d+)?"+(path ?? "(?=[/?#]|\\s*$)"), "i")`；Rust 端 regex crate 语法接近但需人工核对转义差异）。`pattern=null` 表示只能手动选择（如 zhipu_team）。