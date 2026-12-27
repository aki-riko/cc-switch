#!/usr/bin/env node
// 校验 shared/locales/*.json：可解析性、key 数量、相对 en.json 的缺失/多余 key。
// key 以「点路径」展开（嵌套对象逐层展开），空字符串值视为缺失。
// 用法：node tools/check-i18n.mjs [--locales <dir>]，默认 <repo>/shared/locales
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let lIdx = process.argv.indexOf("--locales");
const localesDir = lIdx > 0 ? path.resolve(process.argv[lIdx + 1]) : path.join(__dirname, "..", "shared", "locales");

function flatten(obj, prefix = "", out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out.set(key, v);
  }
  return out;
}

const files = readdirSync(localesDir).filter((f) => f.endsWith(".json")).sort();
const dicts = {};
for (const f of files) {
  const lang = f.replace(/\.json$/, "");
  try {
    dicts[lang] = flatten(JSON.parse(readFileSync(path.join(localesDir, f), "utf8")));
  } catch (e) {
    console.log(`${lang}: JSON 解析失败 — ${e.message.split("\n")[0]}`);
    dicts[lang] = null;
  }
}

const base = dicts["en"];
if (!base) {
  console.error("en.json 不可用，无法做差异对比");
  process.exit(1);
}

console.log(`locales 目录: ${localesDir}`);
console.log(`语言数: ${files.length}\n`);
console.log("语言   可解析  叶子key数  相对en缺失  相对en多余  空值");
for (const lang of Object.keys(dicts)) {
  const d = dicts[lang];
  if (!d) { console.log(`${lang.padEnd(6)} 否`); continue; }
  let missing = 0, extra = 0, empty = 0;
  for (const [k, v] of base) if (!d.has(k)) missing++;
  for (const k of d.keys()) if (!base.has(k)) extra++;
  for (const [, v] of d) if (v === "" || v == null) empty++;
  console.log(`${lang.padEnd(6)} 是     ${String(d.size).padStart(6)}    ${String(missing).padStart(8)}    ${String(extra).padStart(8)}   ${empty}`);
}

// 缺失明细（最多列 20 条/语言），便于核对是否影响 UI
for (const lang of Object.keys(dicts)) {
  const d = dicts[lang];
  if (!d || lang === "en") continue;
  const miss = [...base.keys()].filter((k) => !d.has(k));
  const ext = [...d.keys()].filter((k) => !base.has(k));
  if (miss.length || ext.length) {
    console.log(`\n[${lang}] 缺失 ${miss.length} 个:`);
    for (const k of miss.slice(0, 20)) console.log(`  - ${k}`);
    if (ext.length) {
      console.log(`[${lang}] 多余 ${ext.length} 个:`);
      for (const k of ext.slice(0, 20)) console.log(`  + ${k}`);
    }
  }
}