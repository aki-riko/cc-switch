#!/usr/bin/env node
// UI 覆盖对照扫描（一次性复核脚本，零依赖）。
// 输出三块：①每页 Api.invoke/registerMock 命令（含参数键）；②backend host 注册集合；
// ③三方对齐差异（QML=注册=上游）。用法：node tools/check-ui-coverage.mjs
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const qmlPagesDir = path.join(root, "qml", "pages");
const shellDir = path.join(root, "qml", "shell");
const trayDir = path.join(root, "qml", "tray"); // Phase 5 起纳入统计口径（托盘面板）
const hostMod = path.join(root, "backend", "src", "host", "mod.rs");
const upstreamApiDir = path.join(root, "..", "cc-switch", "src", "lib", "api");
const upstreamSrcDir = path.join(root, "..", "cc-switch", "src"); // ③ 全树扫描根（见下）

// ---------- ① QML 页面命令扫描 ----------
function scanDir(dir, label) {
    const out = {};
    if (!existsSync(dir)) return out;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { Object.assign(out, scanDir(p, label + "/" + e.name)); continue; }
        if (!/\.(qml|js)$/.test(e.name)) continue;
        const src = readFileSync(p, "utf8");
        // invoke("cmd", {...}) —— 抓命令名与其后第一层参数键
        const re = /(?:Api\.)?invoke\(\s*"([a-z_0-9]+)"\s*(?:,\s*\{([^}]*)\})?/g;
        let m;
        while ((m = re.exec(src)) !== null) {
            const cmd = m[1];
            const argsRaw = m[2] || "";
            const keys = [...argsRaw.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((x) => x[1]);
            const rel = path.relative(root, p).split(path.sep).join("/");
            (out[rel] ||= new Set()).add(cmd + (keys.length ? " {" + [...new Set(keys)].sort().join(",") + "}" : ""));
        }
        // registerMock("cmd", ...)
        const rmRe = /registerMock\(\s*"([a-z_0-9]+)"/g;
        while ((m = rmRe.exec(src)) !== null) {
            const rel = path.relative(root, p).split(path.sep).join("/");
            (out["MOCK:" + rel] ||= new Set()).add(m[1]);
        }
    }
    return out;
}

const pageCmds = { ...scanDir(qmlPagesDir, "pages"), ...scanDir(shellDir, "shell"), ...scanDir(trayDir, "tray") };

// ---------- ② backend 注册集合 ----------
const hostSrc = readFileSync(hostMod, "utf8");
const registered = new Set();
// reg!(\n  "cmd"  与 reg!("cmd" 两种形态；reg_sync! 同
const regRe = /reg(?:_sync)?!\(\s*"([a-z_0-9]+)"/g;
let rm;
while ((rm = regRe.exec(hostSrc)) !== null) registered.add(rm[1]);

// ---------- ③ 上游命令名（src/** 全树的 invoke("...")）----------
// 只扫 src/lib/api/*.ts 会漏两类真实上游命令（实测）：
//   · App.tsx:914 直接 invoke("get_skills_migration_result")——不经 lib/api 封装；
//   · src/tray-panel/api.ts:153/158 的 tray_panel_state/action（在 lib/api 之外）。
// 故改为递归扫 src/ 下全部 .ts/.tsx（排除 .test.），先扫 lib/api 再扫其余，
// 使同名命令的来源记录优先落在 lib/api（更贴近「API 层定义」语义）。
const upstreamCmds = new Map(); // cmd -> file
const INVOKE_RE = /invoke(?:<[^>\n]*>)?\(\s*["']([a-zA-Z_0-9]+)["']/g;

function scanUpstreamFile(absPath, relFile) {
    try {
        const src = readFileSync(absPath, "utf8");
        let m;
        INVOKE_RE.lastIndex = 0;
        while ((m = INVOKE_RE.exec(src)) !== null) {
            // 「不存在才写」保优先级：先扫 lib/api、后扫其余，来源记录落在 API 层
            if (!upstreamCmds.has(m[1])) upstreamCmds.set(m[1], relFile);
        }
    } catch { /* skip */ }
}

// dir = 绝对扫描根；prefix = 该根相对上游仓库根的路径前缀（用于 _meta/输出显示）
function walkUpstream(dir, prefix) {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { walkUpstream(p, prefix + e.name + "/"); continue; }
        if (!/\.(ts|tsx)$/.test(e.name) || e.name.includes(".test.")) continue;
        scanUpstreamFile(p, prefix + e.name);
    }
}

walkUpstream(upstreamApiDir, "src/lib/api/");   // 第一遍：lib/api 优先占位
walkUpstream(upstreamSrcDir, "src/");           // 第二遍：其余 src/**（补齐直接 invoke）

// ---------- 汇总输出 ----------
const allQmlCmds = new Set();
console.log("== ① 每页命令 ==");
for (const [file, set] of Object.entries(pageCmds)) {
    const arr = [...set].sort();
    console.log(`\n${file} (${arr.length}):`);
    for (const c of arr) console.log("  " + c);
    for (const c of arr) allQmlCmds.add(c.replace(/\s*\{.*\}$/, ""));
}

console.log("\n== ② backend 注册（" + registered.size + "）==");
console.log([...registered].sort().join("\n"));

console.log("\n== ③ 三方对齐 ==");
const gaps = [];
for (const cmd of [...allQmlCmds].sort()) {
    const inBackend = registered.has(cmd);
    const upFile = upstreamCmds.get(cmd);
    const tag = inBackend && upFile ? "OK " : !inBackend ? "MOCK-ONLY" : "NOT-IN-UPSTREAM";
    if (tag !== "OK ") gaps.push({ cmd, tag, upFile });
    console.log(`${tag.padEnd(15)} ${cmd}${upFile ? "  <- " + upFile : ""}`);
}
console.log("\n未三对齐项：" + (gaps.length ? JSON.stringify(gaps) : "无"));

// ---------- ④ 最宽消费口径（2026-12-26 指挥官令；与 docs/UI_COVERAGE.md「三分类」节同口径）----------
// ①的正则只抓 invoke("字面量")，看不到动态派发——ProvidersPage liveIdsCommand(:58-64)、
// AppsPage(:211-213)、SettingsPage savePanelConfig(:176-190) 都以字符串字面量传参，
// ①因此把这类已接通的命令误计为"未使用"。宽口径 =
//   A) 全 qml/** 的字面量 invoke("cmd")（含 mock.js 内的）
//   ∪ B) **非 mock.js 文件中出现的任意已注册命令名字符串**（覆盖动态派发；mock 的
//      registerMock 只是测试替身注册、不算真实消费）。
// 两者都与 backend 注册集取交集后计数——即"注册了且被 QML 以任何形态引用"的命令数。
const wideUsed = new Set();
{
    const qmlRoot = path.join(root, "qml");
    const stack = [qmlRoot];
    while (stack.length) {
        const d = stack.pop();
        if (!existsSync(d)) continue;
        for (const e of readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) { stack.push(p); continue; }
            if (!/\.(qml|js)$/.test(e.name)) continue;
            const src = readFileSync(p, "utf8");
            for (const m of src.matchAll(/(?:Api\.)?invoke\(\s*"([a-z][a-z0-9_]+)"/g)) {
                if (registered.has(m[1])) wideUsed.add(m[1]);   // A：字面量 invoke（含 mock）
            }
            if (!/(^|[\\/])mock\.js$/.test(p)) {             // B：非 mock 字符串引用
                for (const m of src.matchAll(/"([a-z][a-z0-9_]{3,})"/g)) {
                    if (registered.has(m[1])) wideUsed.add(m[1]);
                }
            }
        }
    }
}
const unusedWide = [...registered].filter((c) => !wideUsed.has(c)).sort();
console.log("\n== ④ 宽口径（字面量 invoke ∪ 非 mock 文件命令名字符串；与注册集取交）==");
console.log(`QML 消费（宽）${wideUsed.size}；未使用（宽）${unusedWide.length}`);
console.log(unusedWide.join("\n"));

console.log(`统计：页面文件数 ${Object.keys(pageCmds).length}，QML 调用命令去重 ${allQmlCmds.size}，backend 注册 ${registered.size}，上游 api 命令 ${upstreamCmds.size}`);