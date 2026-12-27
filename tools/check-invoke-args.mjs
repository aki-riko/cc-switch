#!/usr/bin/env node
// QML↔backend 参数键静态核对（零依赖）。
// 扫 qml/** 的 Api.invoke("cmd", {…}) 字面量对象键，对照 backend host Args 结构体
// 按 serde 规则推出的实际 JSON 键集合，报三类问题：
//   [unknown-key] QML 传了 backend 不认的键
//   [missing-required] backend 必填（非 Option 且无 #[serde(default)]）但 QML 没传
//   [unregistered] 命令未注册
// 动态构造的参数对象（invoke(cmd, obj)、跨行拼接等）标为 skipped，不当错误。
// 无参/不解析参数的命令只核对「QML 是否传了多余键」（能推出参数集合时）。
// 用法：node tools/check-invoke-args.mjs
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const qmlDir = path.join(root, "qml");
const hostMod = path.join(root, "backend", "src", "host", "mod.rs");
const argsRs = path.join(root, "backend", "src", "host", "args.rs");

// ---------- ① backend 侧：注册 → Args 结构体 → serde 键集合 ----------
const hostSrc = readFileSync(hostMod, "utf8");
const argsSrc = readFileSync(argsRs, "utf8");

// 把 mod.rs 按注册块切开：name → body（到下一个 reg! 为止）
function splitRegistrations(src) {
    const out = new Map();
    const re = /\n\s*reg(?:_sync)?!\(\s*"([a-zA-Z0-9_]+)"/g;
    let m;
    const marks = [];
    while ((m = re.exec(src)) !== null) marks.push({ name: m[1], at: m.index, end: re.lastIndex });
    for (let i = 0; i < marks.length; i++) {
        const start = marks[i].end;
        const stop = i + 1 < marks.length ? marks[i + 1].at : src.length;
        out.set(marks[i].name, src.slice(start, Math.min(stop, start + 4000)));
    }
    return out;
}
const regs = splitRegistrations(hostSrc);

// 解析 args.rs 的全部结构体：字段名、Option?、default?、结构体级 rename_all / 字段级 rename
function parseArgsStructs(src) {
    const structs = new Map();
    // 结构体块：从 #[derive…] 注释区之后找 pub struct Name { … }（配平大括号）
    const re = /pub struct ([A-Za-z0-9_]+)\s*\{/g;
    let m;
    while ((m = re.exec(src)) !== null) {
        const name = m[1];
        let depth = 1;
        let i = re.lastIndex;
        while (i < src.length && depth > 0) {
            const c = src[i];
            if (c === "{") depth++;
            else if (c === "}") depth--;
            i++;
        }
        const body = src.slice(re.lastIndex, i - 1);
        // 结构体级属性（取该 struct 声明前最近的 #[serde(...)] 区块）
        const before = src.slice(Math.max(0, m.index - 600), m.index);
        const attrs = [...before.matchAll(/#\[serde\(([^)]*)\)\]/g)].map((x) => x[1]);
        const structRename = (attrs.find((a) => /rename_all/.test(a)) || "").match(/rename_all\s*=\s*"([^"]+)"/);
        const fields = [];
        // 逐行状态机：累积 #[serde(...)] 属性直到遇到 pub 字段声明。
        let pendingAttrs = "";
        for (const raw of body.split("\n")) {
            const line = raw.trim();
            const attrAll = line.match(/^#\[(.*)\]$/) || line.match(/^#\[(.*)$/);
            if (line.startsWith("#[")) { pendingAttrs += line; continue; }
            const fm = line.match(/^pub\s+([A-Za-z0-9_]+)\s*:/);
            if (fm) {
                // Option 判定跨行：向后看最多 2 行找 Option<
                const idx = body.indexOf(line);
                const lookahead = body.slice(idx, idx + 260);
                const optional = /:\s*Option\s*</.test(lookahead) || /Option\s*</.test(lookahead.split("\n").slice(0, 3).join(" "));
                const hasDefault = /default/.test(pendingAttrs);
                const fieldRename = (pendingAttrs.match(/rename\s*=\s*"([^"]+)"/) || [])[1];
                fields.push({ rust: fm[1], optional, hasDefault, fieldRename });
                pendingAttrs = "";
                continue;
            }
            if (line !== "" && !line.startsWith("//")) pendingAttrs = "";
        }
        structs.set(name, { renameAll: structRename ? structRename[1] : null, fields });
    }
    return structs;
}
const structs = parseArgsStructs(argsSrc);

function camel(s, mode) {
    if (mode === "camelCase") {
        return s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
    }
    if (mode === "kebab-case") return s.replace(/_/g, "-");
    if (mode === "PascalCase") return s[0].toUpperCase() + s.slice(1);
    return s; // snake_case / 无 rename
}

// 由结构体名推 JSON 键集合（含 serde 规则）
function jsonKeysOf(structName) {
    const st = structs.get(structName);
    if (!st) return null;
    const keys = new Set();
    for (const f of st.fields) {
        let k = f.fieldRename || (st.renameAll ? camel(f.rust, st.renameAll) : f.rust);
        keys.add(k);
    }
    return { all: keys, required: [...keys].filter((k) => {
        const f = st.fields.find((x) => (x.fieldRename || (st.renameAll ? camel(x.rust, st.renameAll) : x.rust)) === k);
        return f && !f.optional && !f.hasDefault;
    }) };
}

// ---------- ② QML 侧扫描 ----------
function walk(dir, out = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== "node_modules") walk(p, out); }
        else if (/\.(qml|js)$/.test(e.name)) out.push(p);
    }
    return out;
}

// 提取 invoke("cmd", {...}) —— 只接受**单行且花括号配平**的字面量对象；
// 其余形态（变量命令名、动态对象、跨行）标 skipped。
function scanInvoke(file) {
    const src = readFileSync(file, "utf8");
    const lines = src.split("\n");
    const findings = [];
    const skips = [];
    lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
        const re = /(?:Api\.)?invoke\(\s*(?:"([a-zA-Z0-9_]+)"|([A-Za-z_][A-Za-z0-9_.()]*))\s*(?:,\s*(\{[^}]*\}|[A-Za-z_][A-Za-z0-9_.]*))?/g;
        let m;
        while ((m = re.exec(line)) !== null) {
            const cmd = m[1];
            const argText = m[3];
            const rel = path.relative(root, file).split(path.sep).join("/");
            if (!cmd) {
                skips.push(`${rel}:${idx + 1} 动态命令名 ${m[2]}`);
                continue;
            }
            if (argText === undefined) { findings.push({ cmd, keys: null, literal: true, at: `${rel}:${idx + 1}` }); continue; }
            if (/^[A-Za-z_]/.test(argText) && !argText.includes(":")) {
                skips.push(`${rel}:${idx + 1} ${cmd} 参数为变量 ${argText}`);
                continue;
            }
            // 只取**对象字面量首层**的键：顶层逗号切段，每段取首个 `ident:`。
            // （不能逐字符找 `ident:`——三元里的 `null :` 会被误当键。）
            const keys = [];
            {
                let depth = 0, inStr = null, segStart = 1; // argText[0] === "{"
                for (let ci = 1; ci < argText.length; ci++) {
                    const ch = argText[ci];
                    if (inStr) { if (ch === inStr && argText[ci - 1] !== "\\") inStr = null; continue; }
                    if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
                    if (ch === "{") { depth++; continue; }
                    if (ch === "}") { depth--; continue; }
                    if (depth === 0 && ch === ",") {
                        const km = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(argText.slice(segStart));
                        if (km) keys.push(km[1]);
                        segStart = ci + 1;
                    }
                }
                const km = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/.exec(argText.slice(segStart));
                if (km) keys.push(km[1]);
            }
            findings.push({ cmd, keys: [...new Set(keys)], literal: true, at: `${rel}:${idx + 1}` });
        }
    });
    return { findings, skips };
}

// ---------- ③ 对照 ----------
const problems = [];
const skippedAll = [];
let checked = 0;
for (const file of walk(qmlDir)) {
    const { findings, skips } = scanInvoke(file);
    skippedAll.push(...skips);
    for (const f of findings) {
        if (!regs.has(f.cmd)) { problems.push(`[unregistered] ${f.at}: ${f.cmd}`); continue; }
        const body = regs.get(f.cmd);
        const pm = body.match(/parse::<args::([A-Za-z0-9_]+)>/);
        if (!pm) {
            // 同步段形态：收集**整条 get 链上的全部键**（如 open_external 的
            // get("url").or_else(get("path"))——先取 .get("x") 再 or_else 兜底是同一键集合），
            // 不再只看第一个。链上一个都没有才退回 manual-check。
            const gkeys = new Set([...body.matchAll(/\.get\("([^"]+)"\)/g)].map((x) => x[1]));
            if (gkeys.size) {
                checked++;
                if (f.keys && f.keys.length) {
                    const bad = f.keys.filter((k) => !gkeys.has(k));
                    if (bad.length) problems.push(`[unknown-key] ${f.at}: ${f.cmd} 传了同步段不读的键 ${bad.join(",")}（合法键：${[...gkeys].join(",")}）`);
                    // 同步段的 get 链**无必填语义**（or_else 链本就是"任传其一"），
                    // 不做 missing 判定；只有 unknown-key 是硬信息。

                }
            } else if (f.keys && f.keys.length) {
                problems.push(`[manual-check] ${f.at}: ${f.cmd} 注册体未见 parse::<args::…> 且无 .get 链，QML 传 {${f.keys.join(",")}}（人工复核）`);
            }
            continue;
        }
        const shape = jsonKeysOf(pm[1]);
        if (!shape) { problems.push(`[missing-struct] ${f.at}: ${f.cmd} → args::${pm[1]} 未在 args.rs 找到`); continue; }
        checked++;
        if (f.keys && f.keys.length) {
            const unknown = f.keys.filter((k) => !shape.all.has(k));
            if (unknown.length) problems.push(`[unknown-key] ${f.at}: ${f.cmd} 传了 backend 不认的键 ${unknown.join(",")}（${pm[1]} 合法键：${[...shape.all].join(",")}）`);
        }
        // 必填检查只对“完整字面量”做——若该行是 .then(function(result){...}) 之类拼接行会误报，
        // 这里按单调用点尽力而为，命中后人工复核。
        if (f.keys && shape.required.length) {
            const miss = shape.required.filter((k) => !f.keys.includes(k));
            if (miss.length) problems.push(`[missing-required?] ${f.at}: ${f.cmd} 未传必填 ${miss.join(",")}（复核该行是否完整对象字面量）`);
        }
    }
}

console.log(`QML↔backend 参数键核对：命令注册 ${regs.size}；Args 结构体 ${structs.size}；核对通过 ${checked} 处调用`);
if (problems.length) {
    console.log(`\n== 问题（${problems.length}）==`);
    for (const p of problems.sort()) console.log(p);
} else console.log("\n== 问题：无 ==");
if (skippedAll.length) {
    console.log(`\n== 跳过（动态构造，不计错，${skippedAll.length} 处）==`);
    for (const s of skippedAll.slice(0, 40)) console.log(s);
    if (skippedAll.length > 40) console.log(`… 其余 ${skippedAll.length - 40} 处省略`);
}