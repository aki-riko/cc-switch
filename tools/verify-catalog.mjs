#!/usr/bin/env node
// 一键验证 shared/catalog/*.json：文件数、JSON 可解析、每个文件含 _meta
// （source 来源路径 + entries 计数）。可选 --expect <n> 指定期望文件数。
// 用法：node tools/verify-catalog.mjs [--catalog <dir>] [--expect <n>]
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let cIdx = process.argv.indexOf("--catalog");
let eIdx = process.argv.indexOf("--expect");
const catalogDir = cIdx > 0 ? path.resolve(process.argv[cIdx + 1]) : path.join(__dirname, "..", "shared", "catalog");
const expectN = eIdx > 0 ? Number(process.argv[eIdx + 1]) : null;

const files = readdirSync(catalogDir).filter((f) => f.endsWith(".json")).sort();
let ok = 0, fail = 0;
const problems = [];

for (const f of files) {
  const p = path.join(catalogDir, f);
  let doc;
  try {
    doc = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    fail++; problems.push(`${f}: JSON 解析失败 — ${e.message.split("\n")[0]}`);
    continue;
  }
  const meta = doc._meta;
  if (!meta || typeof meta !== "object") { fail++; problems.push(`${f}: 缺 _meta`); continue; }
  if (typeof meta.source !== "string" || !meta.source) { fail++; problems.push(`${f}: _meta.source 缺失`); continue; }
  if (!meta.entries || typeof meta.entries !== "object") { fail++; problems.push(`${f}: _meta.entries 缺失`); continue; }
  // 数据键（除 _meta 外）应有 entries 计数；例外：kimiConfigSchemaShape（说明性结构）、
  // appInstallers（顶层键即应用 id，_meta.entries.top 已计总数）。
  const dataKeys = Object.keys(doc).filter((k) => k !== "_meta");
  const isAppInstallers = f === "appInstallers.json";
  const missingCounts = dataKeys.filter((k) => {
    if (k === "kimiConfigSchemaShape") return false;
    if (isAppInstallers) return false;
    return !(k in meta.entries);
  });
  if (missingCounts.length) { fail++; problems.push(`${f}: 数据键无 entries 计数 — ${missingCounts.join(",")}`); continue; }
  ok++;
}

console.log(`catalog 目录: ${catalogDir}`);
console.log(`文件数: ${files.length}${expectN !== null ? `（期望 ${expectN}）` : ""}`);
console.log(`通过: ${ok}，失败: ${fail}`);
for (const p of problems) console.log("  ✗ " + p);
if (expectN !== null && files.length !== expectN) { console.log(`✗ 文件数 ${files.length} ≠ 期望 ${expectN}`); fail++; }
console.log(fail === 0 ? "\n全部通过 ✓" : `\n${fail} 项问题 ✗`);
process.exit(fail === 0 ? 0 : 1);