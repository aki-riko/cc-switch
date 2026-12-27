#!/usr/bin/env node
// 从上游 cc-switch/src/config 提取可静态化的预设/目录数据 → shared/catalog/*.json
// 仅用 Node 内置能力（v24 原生 TS 类型剥离 + module.registerHooks）。
// 用法：node tools/extract-catalog.mjs [--upstream <path>] [--out <dir>]
// 默认 upstream = <repo>/../cc-switch，out = <repo>/shared/catalog。
// 重跑即全量覆盖；每个 JSON 内含 _meta（来源路径、提取计数、导出清单、跳过项）。

import { registerHooks } from "node:module";
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, cpSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
let upIdx = process.argv.indexOf("--upstream");
let outIdx = process.argv.indexOf("--out");
const upstreamRoot = upIdx > 0 ? path.resolve(process.argv[upIdx + 1]) : path.resolve(repoRoot, "../cc-switch");
const outDir = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(repoRoot, "shared", "catalog");
const srcDir = path.join(upstreamRoot, "src");
const configDir = path.join(srcDir, "config");

if (!existsSync(path.join(configDir, "appSpecs.ts"))) {
  console.error(`上游 config 目录不存在: ${configDir}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 预编译：node 的原生 TS 类型剥离在 ESM 下不会给相对导入补 .ts 后缀、也不解析
// 目录导入（实测 v24.18.0），且 registerHooks 收不到这些导入的 resolve 调用。
// 因此先把上游 src/ 拷进临时目录，做两件事：
//   1) 所有相对导入补 ".ts" 后缀或改写成 index.ts（仅改说明符字符串）；
//   2) "@/..." 别名重写成指向 src 根的相对路径。
// 然后在临时树上用 node 原生类型剥离 import，无需第三方打包器。
// ---------------------------------------------------------------------------
const workDir = path.join(os.tmpdir(), `ccsw-extract-${process.pid}`);
cpSync(srcDir, workDir, { recursive: true, filter: (s) => !/\\(node_modules|\.git)(\\|$)/.test(s + "\\") });

const STUB_SRC = `
const CHAIN = new Proxy(function(){}, { get(t,p){ if(p==="__esModule")return false; if(!(p in t)){t[p]=CHAIN;} return t[p]; }, apply(){ return CHAIN; }, construct(){ return CHAIN; } });
export function deepClone(v){ return structuredClone(v); }
export function isWindows(){ return true; }
// 与上游 src/types.ts:89-101 逐字一致（DEFAULT_USAGE_SCRIPT + createUsageScript）；
// config/* 调用点只传 enabled/templateType/codingPlanProvider，stub 产物即真实字段值。
const DEFAULT_USAGE_SCRIPT = { enabled: false, language: "javascript", code: "", timeout: 10, autoQueryInterval: 5 };
export function createUsageScript(overrides){ return { ...DEFAULT_USAGE_SCRIPT, ...(overrides||{}) }; }
export const parse = CHAIN; export const stringify = CHAIN;
export const z = CHAIN;
// src/types.ts 的 interface/type 被上游以「值导入」形态引用（import { ProviderCategory }），
// node 类型剥离后无运行时导出；这里显式补齐 config/* 实际引用到的名字。
export const ProviderCategory = CHAIN;
export const CodexApiFormat = CHAIN;
export const McpServer = CHAIN;
export const McpServerSpec = CHAIN;
export const ZCodeProviderConfig = CHAIN;
export const OpenCodeProviderConfig = CHAIN;
`;
// node v24 原生 TS 剥离的 ESM loader 对「仅类型导出」的文件会丢 named exports
// （实测：import("../types.ts") 报 ProviderCategory/McpServer 不存在，即使原文件有
// export interface）。因此在改写阶段把 src/types.ts 的内容替换成链式 stub。
const STUBBED_FILES = new Set(["types.ts"]); // 相对 workDir(=src) 的路径
const STUB_URL = "data:text/javascript," + encodeURIComponent(STUB_SRC);

// 第一遍：把被 stub 文件的内容就地替换（必须在任何导入改写之前，且只按 basename 匹配）
(function stubPass(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) stubPass(p);
    else if (/\.(ts|tsx)$/.test(e.name) && STUBBED_FILES.has(e.name)) {
      writeFileSync(p, STUB_SRC, "utf8");
    }
  }
})(workDir);

function fixFile(absPath) {
  const code = readFileSync(absPath, "utf8");
  const dir = path.dirname(absPath);
  const fixed = code.replace(/(from\s*|import\s*\(\s*)(["'])(\.{1,2}\/[^"']+|@\/[^"']+)\2/g, (_m, pre, q, spec) => {
    let target;
    if (spec.startsWith("@/")) target = path.join(workDir, spec.slice(2));
    else target = path.resolve(dir, spec);
    let rel;
    if (existsSync(target + ".ts")) rel = path.relative(dir, target + ".ts").split(path.sep).join("/");
    else if (existsSync(path.join(target, "index.ts"))) rel = path.relative(dir, path.join(target, "index.ts")).split(path.sep).join("/");
    else if (target.endsWith(".json")) rel = path.relative(dir, target).split(path.sep).join("/");
    else rel = null; // 已是带扩展名的文件或无法定位——保持原样
    if (!rel) return _m;
    if (!rel.startsWith(".")) rel = "./" + rel;
    return pre + q + rel + q;
  });
  if (fixed !== code) writeFileSync(absPath, fixed, "utf8");
}

(function walkFix(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walkFix(p);
    else if (/\.(ts|tsx)$/.test(e.name)) fixFile(p);
  }
})(workDir);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "vitest" || specifier === "zod" || specifier === "smol-toml") {
      return { url: STUB_URL, format: "module", shortCircuit: true };
    }
    return next(specifier, context);
  },
});

// ---------------------------------------------------------------------------
// 工具
// ---------------------------------------------------------------------------
const files = readdirSync(configDir).filter((f) => f.endsWith(".ts"));
const nonTestFiles = files.filter((f) => !f.endsWith(".test.ts"));

function encodeRegExpsDeep(value) {
  // JSON.stringify 的 replacer 收不到原始 RegExp（先被序列化成 {}），必须预遍历：
  // RegExp → {__regexp: source, flags}，供 postProcessPatterns 还原。
  if (value instanceof RegExp) return { __regexp: value.source, flags: value.flags };
  if (Array.isArray(value)) return value.map(encodeRegExpsDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encodeRegExpsDeep(v)]));
  }
  return value;
}

function plain(value) {
  // JSON 安全的深拷贝；symbol 跳过、函数替换为占位并计数（上层记录）；
  // RegExp 先经 encodeRegExpsDeep 编码，避免静默变 {}。
  const pre = encodeRegExpsDeep(value);
  return JSON.parse(JSON.stringify(pre, (_k, v) => {
    if (typeof v === "symbol") return undefined; // JSON 会丢 symbol 键，无害
    if (typeof v === "function") return "__fn__";
    return v;
  }));
}

function canSerialize(value) {
  try { JSON.stringify(value, (_k, v) => (typeof v === "function" ? "__fn__" : typeof v === "symbol" ? undefined : v)); return true; }
  catch { return false; }
}

function jsonSafeCount(v) {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Object.keys(v).length;
  return 0;
}

function stripFns(obj, count) {
  // 递归把 "__fn__" 占位剔除；count 统计被剔除的函数字段数
  let n = 0;
  const walk = (o) => {
    if (typeof o !== "object" || o === null) return;
    for (const [k, v] of Object.entries(o)) {
      if (v === "__fn__") { delete o[k]; n++; }
      else walk(v);
    }
  };
  walk(obj);
  return n;
}

async function importExports(relFile) {
  const url = pathToFileURL(path.join(workDir, "config", relFile)).href;
  return await import(url);
}

const results = [];
const failures = [];

async function extract(relFile, outName, pick) {
  try {
    const mod = await importExports(relFile);
    const data = {};
    const skipped = [];
    for (const [name, val] of Object.entries(mod)) {
      if (pick && !pick(name, val)) continue;
      // 顶层 symbol（如 PI_MODEL_CATALOG_REFERENCE）JSON 无法表达，跳过并记录
      if (typeof val === "symbol") { skipped.push(`${name}(symbol)`); continue; }
      let v = plain(val);
      if (v === undefined) { skipped.push(`${name}(undefined)`); continue; }
      let strippedN = 0;
      if (typeof v === "object" && v !== null) {
        strippedN = stripFns(v);
        if (strippedN > 0) skipped.push(`${name}(${strippedN}个函数字段)`);
      }
      data[name] = v;
    }
    const exportNames = Object.keys(mod).filter((n) => n !== "default");
    const doc = {
      _meta: {
        source: `cc-switch/src/config/${relFile}`,
        extractedAt: new Date().toISOString(),
        extractor: "tools/extract-catalog.mjs",
        exportedValues: exportNames.length,
        entries: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, jsonSafeCount(v)])),
        valuesWithFunctionsStripped: skipped,
      },
      ...data,
    };
    mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, outName);
    writeFileSync(outPath, JSON.stringify(doc, null, 1) + "\n", "utf8");
    results.push({ file: relFile, out: outName, exports: exportNames, entries: doc._meta.entries, stripped: skipped, bytes: Buffer.byteLength(JSON.stringify(doc)) });
  } catch (e) {
    failures.push({ file: relFile, error: e.message.split("\n")[0] });
  }
}

// ---------------------------------------------------------------------------
// 导出定义：每个条目 = 上游文件 → 输出 JSON。
// pick：决定哪些导出进 JSON（值必须是运行时可求值的常量）。
// ---------------------------------------------------------------------------
const EXTRACTS = [
  ["appSpecs.ts", "appSpecs.json"],
  ["constants.ts", "constants.json"],
  ["presetFamilies.ts", "presetFamilies.json"],
  ["presetSearchAliases.ts", "presetSearchAliases.json"],
  ["presetSortOrder.ts", "presetSortOrder.json"],
  ["userAgentPresets.ts", "userAgentPresets.json"],
  ["claudeProviderPresets.ts", "presets.claude.json", (n) => n !== "default"],
  ["claudeDesktopProviderPresets.ts", "presets.claudeDesktop.json", (n) => n !== "default"],
  ["codexProviderPresets.ts", "presets.codex.json", (n) => n !== "default"],
  ["geminiProviderPresets.ts", "presets.gemini.json", (n) => n !== "default"],
  ["copilotProviderPresets.ts", "presets.copilot.json", (n) => n !== "default"],
  ["dshProviderPresets.ts", "presets.dsh.json", (n) => n !== "default"],
  ["hermesProviderPresets.ts", "presets.hermes.json", (n) => n !== "default"],
  ["hermesBuiltinProviderIds.ts", "hermesBuiltinProviderIds.json"],
  ["kimiProviderPresets.ts", "presets.kimi.json", (n) => n !== "default"],
  ["mcodeProviderPresets.ts", "presets.mcode.json", (n) => n !== "default"],
  ["ompProviderPresets.ts", "presets.omp.json", (n) => n !== "default"],
  ["openclawProviderPresets.ts", "presets.openclaw.json", (n) => n !== "default"],
  ["opencodeProviderPresets.ts", "presets.opencode.json", (n) => n !== "default"],
  ["piProviderPresets.ts", "presets.pi.json", (n) => n !== "default"],
  ["grokBuildProviderPresets.ts", "presets.grokBuild.json", (n) => n !== "default"],
  ["zcodeProviderPresets.ts", "presets.zcode.json", (n) => n !== "default"],
  ["codebuddyProviderPresets.ts", "presets.codebuddy.json", (n) => n !== "default"],
  ["qoderProviderPresets.ts", "presets.qoder.json", (n) => n !== "default"],
  ["workbuddyProviderPresets.ts", "presets.workbuddy.json", (n) => n !== "default"],
  ["workbuddyChatPresets.ts", "presets.workbuddyChat.json", (n) => n !== "default"],
  ["codingPlanProviders.ts", "codingPlanProviders.json", (n) => n !== "default"],
  ["balanceProviders.ts", "balanceProviders.json", (n) => n !== "default"],
  ["universalProviderPresets.ts", "presets.universal.json", (n) => n !== "default"],
  ["directoryApps.ts", "directoryApps.json"],
  ["agyPresetModels.ts", "agyPresetModels.json", (n, v) => typeof v !== "function"],
  ["hermesProviderMeta.ts", "hermesProviderMeta.json", (n, v) => typeof v !== "function"],
  ["piModelCatalog.ts", "piModelCatalog.json"],
  ["piThinkingProfiles.ts", "piThinkingProfiles.json", (n, v) => typeof v !== "function"],
  ["mcpPresets.ts", "mcpPresets.json", (n, v) => typeof v !== "function"],
  ["copilotConfig.ts", "copilotConfig.json", (n, v) => typeof v !== "function"],
  ["qoder.ts", "qoderEdition.json"],
  ["workbuddy.ts", "workbuddyEdition.json"],
  ["workbuddyOfficialMeta.ts", "workbuddyOfficialMeta.json"],
];

for (const [relFile, outName, pick] of EXTRACTS) {
  await extract(relFile, outName, pick);
}

// appInstallers.json：本身已是 JSON，直接复制并附 _meta
try {
  const raw = readFileSync(path.join(configDir, "appInstallers.json"), "utf8");
  const parsed = JSON.parse(raw);
  const doc = {
    _meta: {
      source: "cc-switch/src/config/appInstallers.json",
      extractedAt: new Date().toISOString(),
      extractor: "tools/extract-catalog.mjs (verbatim copy)",
      entries: { top: jsonSafeCount(parsed) },
      valuesWithFunctionsStripped: [],
    },
    ...parsed,
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "appInstallers.json"), JSON.stringify(doc, null, 1) + "\n", "utf8");
  results.push({ file: "appInstallers.json", out: "appInstallers.json", exports: Object.keys(parsed).length, entries: { top: jsonSafeCount(parsed) }, stripped: [], bytes: Buffer.byteLength(JSON.stringify(doc)) });
} catch (e) {
  failures.push({ file: "appInstallers.json", error: e.message.split("\n")[0] });
}

// ---------------------------------------------------------------------------
// agyPresetModels.json 补全：AGY_GEMINI_4_MODELS 是非 export const，import 拿不到。
// 用受控文本解析抽静态字面量块（该文件为纯字面量对象，无函数/变量插值）。
// ---------------------------------------------------------------------------
try {
  const src = readFileSync(path.join(configDir, "agyPresetModels.ts"), "utf8");
  const m = src.match(/const AGY_GEMINI_4_MODELS = (\{[\s\S]*?\}) as const;/);
  if (!m) throw new Error("未匹配到 AGY_GEMINI_4_MODELS 字面量块");
  // 该块为纯字面量（字符串键、数字、布尔、字符串数组、尾逗号）——用 Function 求值，
  // 不做 JSON 兼容改写（避免尾逗号/引号差异）。输入先断言不含变量引用。
  const body = m[1];
  if (/[A-Za-z_$][\w$]*\s*\(|\.\.\./.test(body.replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/\b(true|false|null)\b/g, ""))) {
    throw new Error("字面量块中含疑似函数调用/展开，超出受控解析范围");
  }
  // eslint-disable-next-line no-new-func —— 受控输入：正则定位的静态字面量块
  const models = new Function(`return (${body});`)();
  // 自检：条目数与上游注释声称的 Gemini 4 型号一致，且每条结构完整
  const ids = Object.keys(models);
  const EXPECTED_IDS = ["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", "gemini-4-argon"];
  for (const id of EXPECTED_IDS) {
    if (!(id in models)) throw new Error(`缺少期望条目 ${id}`);
    const e = models[id];
    if (typeof e.maxTokens !== "number" || typeof e.maxOutputTokens !== "number" || !Array.isArray(e.effortVariants) || typeof e.supportsImages !== "boolean") {
      throw new Error(`${id} 字段结构不完整`);
    }
  }
  if (ids.length !== EXPECTED_IDS.length) throw new Error(`条目数 ${ids.length} ≠ 期望 ${EXPECTED_IDS.length}`);
  // 行号：记录来源块在原文件中的起止行，便于复核
  const lineOf = src.slice(0, m.index).split("\n").length;
  const outPath2 = path.join(outDir, "agyPresetModels.json");
  const prev = existsSync(outPath2) ? JSON.parse(readFileSync(outPath2, "utf8")) : {};
  // 保留 extract() 写的旧 _meta 中除 entries 外的说明字段，其余以新 _meta 为准；
  // 数据键以本块求值结果优先（覆盖旧值），旧文件中其他数据键保留。
  const prevMeta = prev._meta ?? {};
  const doc2 = {
    ...prev,
    _meta: {
      source: "cc-switch/src/config/agyPresetModels.ts",
      extractedAt: new Date().toISOString(),
      extractor: "tools/extract-catalog.mjs (controlled text parse of non-exported const)",
      note: "AGY_GEMINI_4_MODELS 为非 export const，经正则定位字面量块 + Function 求值抽取；自检通过（4 条目、字段结构完整）。",
      exportedValues: prevMeta.exportedValues ?? 2,
      valuesWithFunctionsStripped: prevMeta.valuesWithFunctionsStripped ?? [],
      sourceLines: `${lineOf}-${lineOf + m[1].split("\n").length}`,
      entries: { ...(prevMeta.entries ?? {}), AGY_GEMINI_4_MODELS: ids.length },
      selfCheck: { expectedIds: EXPECTED_IDS, found: ids.length, structureOk: true },
    },
    AGY_GEMINI_4_MODELS: models,
  };
  writeFileSync(outPath2, JSON.stringify(doc2, null, 1) + "\n", "utf8");
  console.log(`\nagyPresetModels.json 已补全: AGY_GEMINI_4_MODELS ${ids.length} 条（自检通过: ${ids.join(",")}）`);
} catch (e) {
  failures.push({ file: "agyPresetModels.ts(const parse)", error: e.message.split("\n")[0] });
}

// ---------------------------------------------------------------------------
// RegExp 结构化导出：JSON.stringify(RegExp) 得 {}，pattern 会静默丢失。
// extract() 的 plain() 先把 RegExp 编码为 {__regexp: source, flags}；随后对
// codingPlan/balance 两表做模板剥离——上游 utils/urlHostPattern.ts:7-13 的
// 前后缀是固定模板，中段就是 host（及可选 path）的正则片段原样，可无损还原：
//   pattern = new RegExp(prefix + host + `\\.?(?::\\d+)?` + (path || `(?=[/?#]|\\s*$)`), "i")
// 其中 prefix = ^\s*(?:[a-z][a-z\d+.-]*://)?(?:[^/?#@]*@)?(?:[\w-]+\.)*
//       结尾 = \.?(?::\d+)? 再接 (?=[/?#]|\s*$)（path 直接拼在 (?::\d+)? 之后）。
// ---------------------------------------------------------------------------
const HOST_PREFIX = String.raw`^\s*(?:[a-z][a-z\d+.-]*://)?(?:[^/?#@]*@)?(?:[\w-]+\.)*`;
const HOST_TAIL = String.raw`\.?(?::\d+)?`;
const PATH_END = String.raw`(?=[/?#]|\s*$)`;

function decodeUrlHostPattern(regexpSource) {
  // RegExp.source 中只有「协议段的 //」被转义为 \/，字符类 [^/?#@] 内的 / 不转义
  // （V8 行为）。因此不能对整个模板做全局 / → \/ 替换；改为逐段构造期望前缀：
  const encPrefix =
    String.raw`^\s*(?:[a-z][a-z\d+.-]*:` + String.raw`\/` + String.raw`\/)?` +
    String.raw`(?:[^/?#@]*@)?(?:[\w-]+\.)*`;
  if (!regexpSource.startsWith(encPrefix)) return null;
  const rest = regexpSource.slice(encPrefix.length);
  // 锚点 `\.?(?::\d+)?`；取最后一个出现位置为 host/path 切分点
  const anchorStr = HOST_TAIL;
  let idx = -1, pos = rest.indexOf(anchorStr);
  while (pos !== -1) { idx = pos; pos = rest.indexOf(anchorStr, pos + 1); }
  if (idx < 0) return null;
  const host = rest.slice(0, idx);
  const tail = rest.slice(idx + anchorStr.length);
  if (tail === PATH_END) return { host };
  return { host, path: tail };
}

function postProcessPatterns() {
  const specs = [
    ["codingPlanProviders.json", "CODING_PLAN_PROVIDERS"],
    ["balanceProviders.json", "BALANCE_PROVIDERS"],
  ];
  for (const [outName, key] of specs) {
    const p = path.join(outDir, outName);
    if (!existsSync(p)) continue;
    const doc = JSON.parse(readFileSync(p, "utf8"));
    const arr = doc[key];
    if (!Array.isArray(arr)) continue;
    let ok = 0, fail = 0;
    for (const entry of arr) {
      const pat = entry?.pattern;
      if (!pat || typeof pat !== "object" || typeof pat.__regexp !== "string") { continue; } // null pattern（手动选择项）跳过
      const decoded = decodeUrlHostPattern(pat.__regexp);
      const rawSource = pat.__regexp;
      if (decoded) {
        // 往返自检：用解码结果按 urlHostPattern 模板重建 RegExp，source 必须与原 source 一致
        const rebuilt = new RegExp(
          String.raw`^\s*(?:[a-z][a-z\d+.-]*:\/\/)?(?:[^/?#@]*@)?(?:[\w-]+\.)*` + decoded.host +
            String.raw`\.?(?::\d+)?` + (decoded.path ?? String.raw`(?=[/?#]|\s*$)`), "i",
        ).source;
        if (rebuilt !== rawSource) throw new Error(`${outName}:${entry.id} 往返自检失败\n  rebuilt: ${rebuilt}\n  original: ${rawSource}`);
        delete pat.__regexp; delete pat.flags;
        entry.pattern = { urlHostPattern: decoded.host, ...(decoded.path ? { path: decoded.path } : {}) };
        ok++;
      } else {
        delete pat.__regexp; delete pat.flags;
        entry.pattern = { rawSource, note: "非 urlHostPattern 模板，保留原始 source" };
        fail++;
      }
    }
    doc._meta.note = "pattern 由上游 urlHostPattern(host[,path]) 生成（utils/urlHostPattern.ts:7-13）；此处还原为 {urlHostPattern: host正则片段, path?: 路径前缀}，消费端用同一模板重建 RegExp。";
    doc._meta.entries[key + ".patternDecoded"] = ok;
    doc._meta.entries[key + ".patternUndecodable"] = fail;
    writeFileSync(p, JSON.stringify(doc, null, 1) + "\n", "utf8");
    console.log(`${outName}: pattern 解码 ${ok} 条${fail ? `，无法解码 ${fail} 条` : ""}`);
  }
}
postProcessPatterns();

// ---------------------------------------------------------------------------
// kimi zod schema 结构化描述：kimiConfigSchema（kimiProviderPresets.ts:30-63）
// 经链式 stub 后在 JSON 里只是空壳。schema 是纯声明式调用链（z.object/z.string/
// z.enum/z.record/.optional/.passthrough/.int/.positive），可静态转述为结构描述。
// 从上游源码受控提取每个字段的 zod 调用形态，输出等价的 JSON-Schema 风格描述。
// ---------------------------------------------------------------------------
function describeKimiSchema() {
  const p = path.join(outDir, "presets.kimi.json");
  if (!existsSync(p)) return;
  const doc = JSON.parse(readFileSync(p, "utf8"));
  const src = readFileSync(path.join(configDir, "kimiProviderPresets.ts"), "utf8");
  const m = src.match(/export const kimiConfigSchema = z\n\s*\.object\(\{([\s\S]*?)\n\s*\}\)\n\s*\.passthrough\(\);/);
  if (!m) { failures.push({ file: "presets.kimi.json(schema)", error: "未匹配到 kimiConfigSchema 定义块" }); return; }
  const block = m[1];

  // 括号深度感知的字段解析：只在深度 0 处认「字段名:」，字段值 = 到同深度逗号/块尾为止。
  function splitTopLevelFields(text) {
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "(" || c === "{" || c === "[") depth++;
      else if (c === ")" || c === "}" || c === "]") depth--;
      else if (c === "," && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
    }
    out.push(text.slice(start));
    return out.map((s) => s.trim()).filter(Boolean);
  }
  function fieldOf(fragment) {
    const mm = fragment.match(/^(\w+):\s*/);
    if (!mm) return null;
    return { name: mm[1], valueSrc: fragment.slice(mm[0].length) };
  }
  // 抽取一段 zod 调用链：根调用（z.object/z.string/z.enum/z.record/z.array/z.number）+ 链式方法
  function chainOf(valueSrc) {
    const chain = [];
    // 根调用：z.object({...}) / z.record(k, v) / z.array(...) / z.string() 等。
    // object/record/array 的第一个参数若是内联对象字面量或需递归的描述，展开为 fields/valueSchema。
    const rootM = valueSrc.match(/^\s*z\s*\.\s*(\w+)\s*\(/);
    if (!rootM) return chain;
    const rootCall = rootM[1];
    const rootEntry = { call: rootCall };
    // 取根调用的完整参数区间（括号平衡）
    let d = 1, j = rootM[0].length;
    while (j < valueSrc.length && d > 0) {
      const cc = valueSrc[j];
      if (cc === "(") d++;
      else if (cc === ")") d--;
      if (d === 0) break;
      j++;
    }
    const rootArgs = valueSrc.slice(rootM[0].length, j).trim();
    if (rootCall === "object") {
      const innerObj = rootArgs.match(/^\{([\s\S]*)\}$/);
      if (innerObj) rootEntry.fields = expandObjectFields(innerObj[1]);
      else rootEntry.arg = rootArgs;
    } else if (rootCall === "record" || rootCall === "array") {
      // record(keySchema, valueSchema) / array(valueSchema)：每个参数都是 schema 表达式
      const parts = splitTopLevelFields(rootArgs);
      if (rootCall === "record" && parts.length >= 2) {
        rootEntry.keySchema = chainExpr(parts[0]);
        rootEntry.valueSchema = chainExpr(parts[1]);
      } else if (parts.length >= 1) {
        rootEntry.valueSchema = chainExpr(parts[0]);
      }
    } else {
      if (rootArgs) rootEntry.arg = rootArgs;
    }
    chain.push(rootEntry);
    // 根调用闭合后的链式方法（.optional()/.passthrough()/.int()/.positive()...）
    let k = j + 1;
    while (k < valueSrc.length) {
      const rest = valueSrc.slice(k);
      const mm = rest.match(/^\s*\.\s*([A-Za-z]\w*)\s*(\()?/);
      if (!mm) break;
      const entry = { method: mm[1] };
      if (mm[2]) {
        // 带参链式调用：平衡扫描参数
        let d2 = 0, jj = k + mm[0].length;
        while (jj < valueSrc.length) {
          const cc = valueSrc[jj];
          if (cc === "(") d2++;
          else if (cc === ")") { d2--; if (d2 === 0) break; }
          jj++;
        }
        const argSrc = valueSrc.slice(k + mm[0].length, jj + 1).trim().replace(/^\(|\)$/g, "").trim();
        if (argSrc) entry.arg = argSrc;
        k = jj + 1;
      } else k += mm[0].length;
      chain.push(entry);
    }
    return chain;
  }
  // 任意 schema 表达式（非字段语境）：z.xxx(...) 链
  function chainExpr(exprSrc) {
    const s = exprSrc.trim();
    if (/^z\s*\./.test(s)) return chainOf(s);
    return { raw: s };
  }
  function expandObjectFields(objText) {
    const out = {};
    for (const frag of splitTopLevelFields(objText)) {
      const f = fieldOf(frag);
      if (!f) continue;
      out[f.name] = chainOf(f.valueSrc);
    }
    return out;
  }

  const fields = {};
  for (const frag of splitTopLevelFields(block)) {
    const f = fieldOf(frag);
    if (!f) continue;
    fields[f.name] = chainOf(f.valueSrc);
  }
  doc.kimiConfigSchemaShape = {
    _note: "由 tools/extract-catalog.mjs 从 kimiProviderPresets.ts 的 kimiConfigSchema（约 30-63 行）受控转述：每个字段记录 zod 调用链（call/method/arg/嵌套 fields）。zod 运行时校验行为不在 JSON 内，QML/Rust 端按此形状做等价校验。",
    passthrough: true,
    fields,
  };
  doc._meta.entries.kimiConfigSchemaShape = Object.keys(fields).length;
  doc._meta.note = [doc._meta.note, "kimiConfigSchemaShape 为 zod schema 的静态转述。"].filter(Boolean).join(" ");
  writeFileSync(p, JSON.stringify(doc, null, 1) + "\n", "utf8");
  console.log(`presets.kimi.json: kimiConfigSchemaShape 已生成（${Object.keys(fields).length} 个顶层字段：${Object.keys(fields).join(",")}）`);
}
describeKimiSchema();
console.log(`upstream=${upstreamRoot}`);
console.log(`out=${outDir}`);
console.log(`上游 config 文件总数: ${files.length}（其中 .test.ts ${files.length - nonTestFiles.length} 个）`);
console.log(`\n成功提取 ${results.length} 项:`);
let totalBytes = 0;
for (const r of results) {
  totalBytes += r.bytes;
  console.log(`  ${r.out.padEnd(32)} ${String(r.bytes).padStart(8)} B  entries=${JSON.stringify(r.entries)}${r.stripped.length ? `  剔除了函数字段: ${r.stripped.join(",")}` : ""}`);
}
console.log(`合计 ${totalBytes} B`);
if (failures.length) {
  console.log(`\n失败/跳过 ${failures.length} 项:`);
  for (const f of failures) console.log(`  ${f.file}: ${f.error}`);
}
console.log("\n未尝试导出的文件（分类见 docs/data/CATALOG.md）:");
for (const f of files) {
  if (!EXTRACTS.some(([r]) => r === f) && f !== "appInstallers.json") console.log(`  ${f}`);
}
rmSync(workDir, { recursive: true, force: true });