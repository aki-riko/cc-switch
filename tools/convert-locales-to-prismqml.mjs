#!/usr/bin/env node
// 把 shared/locales/*.json（i18next 嵌套格式）转成 PrismQML Translator 可用的扁平格式。
// PrismQML 约定（读自 <PrismQML 仓库>/prismqml/PrismQML/Translator.qml）：
//   - 每种语言一个 <langCode>.json，放在 Translator._i18nPath（Qt.resolvedUrl("i18n/")）下；
//   - 文件内容是「扁平 key → 字符串」字典，tr(key) 直接查表，无嵌套命名空间；
//   - 语言码必须是合法值：en / zh_CN / zh_TW / ja / ko / de / ...（见 supportedLanguages）。
// 本脚本做三件事：嵌套对象拍平成点路径 key、语言码映射（zh→zh_CN、zh-TW→zh_TW）、
// 输出到 shared/locales/prismqml/<code>.json。{{var}} 插值占位原样保留（PrismQML 无内置
// 插值，QML 侧需自行 fmt，见 docs/data/I18N.md）。
// 用法：node tools/convert-locales-to-prismqml.mjs [--in <localesDir>] [--out <outDir>]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let inIdx = process.argv.indexOf("--in");
let outIdx = process.argv.indexOf("--out");
const inDir = inIdx > 0 ? path.resolve(process.argv[inIdx + 1]) : path.join(__dirname, "..", "shared", "locales");
const outDir = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : path.join(inDir, "prismqml");

// 上游语言码 → PrismQML 语言码
const LANG_MAP = { zh: "zh_CN", "zh-TW": "zh_TW" };

function flatten(obj, prefix, out) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = typeof v === "string" ? v : String(v ?? "");
  }
}

mkdirSync(outDir, { recursive: true });
for (const f of ["de.json", "en.json", "ja.json", "ko.json", "ru.json", "tr.json", "zh-TW.json", "zh.json"]) {
  const lang = f.replace(/\.json$/, "");
  const code = LANG_MAP[lang] || lang;
  const flat = {};
  flatten(JSON.parse(readFileSync(path.join(inDir, f), "utf8")), "", flat);
  const outPath = path.join(outDir, code + ".json");
  writeFileSync(outPath, JSON.stringify(flat, null, 1) + "\n", "utf8");
  console.log(`${f} -> ${path.relative(inDir, outPath)} (${Object.keys(flat).length} keys)`);
}
console.log(`\n完成：${outDir}`);