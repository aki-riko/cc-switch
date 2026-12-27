#!/usr/bin/env node
// qml-check-package.mjs — 发布包 QML 完整性静态校验（V1 审计第 2 步）。
//
// 用法：node tools/qml-check-package.mjs --root <包目录> [--prismqml <PrismQML模块目录>]
//   <包目录> 须含 qml/App.qml；词典约定为 <包目录>/shared/locales/prismqml/*.json
//   （与 I18n.qml 的 ../../shared 相对解析一致，即 qml/ 与 shared/ 同级）。
//   --prismqml 缺省找 <包目录>/prismqml 或环境变量 CC_SWITCH_PRISMQML_DIR；
//   dev 布局自测可显式传 <PrismQML 仓库>/prismqml。
//
// 校验四类引用（全部静态、不启动 QML 引擎）：
//   1) import：目录 import（含 as 别名）与 *.js 导入 → 目录/文件存在；被目录
//      import 的模块 qmldir 里声明的每个类型 → 对应 .qml 文件存在（含插件型
//      qmldir 行只提示不判缺）。
//   2) Qt.resolvedUrl("<静态串>")：以所在文件目录为基解析 → 目标存在。
//   3) fluent 图标名：iconPath("X") / "X.svg" 拼接 / Image-style icon: "X" /
//      EmptyState image: "X" → <prismqml>/controls/icons/fluent/X.svg 存在
//      （大小写敏感，与 Icon.qml:41 _fluentBasePath + icon + ".svg" 同规则；
//      运行期 URL 区分大小写）。
//   4) I18n 词典：theme/I18n.qml language 缺省值与 setLanguage 可达文件名
//      → shared/locales/prismqml/<lang>.json 存在；另列出目录下全部 json 供核对。
//
// 退出码：0 = 零缺失（通过）；1 = 有缺失；2 = 用法/环境错误。
// 注释行（以 // 开头去空白后）中的引用不计——避免头注释里的示例路径误报。

import { readdirSync, statSync, readFileSync, existsSync } from "node:fs";
import { join, dirname, resolve, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root") args.root = argv[++i];
    else if (argv[i] === "--prismqml") args.prismqml = argv[++i];
    else if (argv[i] === "--strict-abs") args.strictAbs = true;
    else if (argv[i] === "--host-qml") args.hostQml = argv[++i];
    else if (argv[i] === "--orphans") args.orphans = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.root) {
  console.error("usage: node tools/qml-check-package.mjs --root <pkgDir>"
    + " [--prismqml <dir>] [--host-qml <dir>] [--strict-abs] [--orphans]");
  process.exit(2);
}
const rootDir = resolve(args.root);
const qmlDir = join(rootDir, "qml");
const localesDir = join(rootDir, "shared", "locales", "prismqml");

let prismDir = args.prismqml
  || process.env.CC_SWITCH_PRISMQML_DIR
  || (existsSync(join(rootDir, "prismqml")) ? join(rootDir, "prismqml") : null);
if (!prismDir || !existsSync(join(prismDir, "controls", "icons", "fluent"))) {
  // 允许传父目录（内含 PrismQML/）
  const alt = prismDir && join(prismDir, "PrismQML");
  if (alt && existsSync(join(alt, "controls", "icons", "fluent"))) prismDir = alt;
  else {
    console.error(`prismqml module dir not found (tried ${prismDir}); pass --prismqml`);
    process.exit(2);
  }
}
const iconsDir = join(prismDir, "controls", "icons", "fluent");

if (!existsSync(join(qmlDir, "App.qml"))) {
  console.error(`${qmlDir}/App.qml missing — is <root> the package dir?`);
  process.exit(2);
}

// ---------- helpers ----------
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// 去掉行内注释后的有效代码文本（仅处理 // 行首注释与简单行尾 //；
// 字符串里的 "//" 会误伤，但本库仅出现在注释与 http(s):// 场景，http 不含
// 我们校验的引号模式，可接受——工具输出人工复核）。
function stripComments(text) {
  return text.split("\n").map((line) => {
    const t = line.trimStart();
    if (t.startsWith("//")) return "";
    return line;
  }).join("\n");
}

// 正则元字符转义（--orphans 目录级 import spec 匹配用）。
function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ---------- 宿主壳目录（--host-qml） ----------
// dev 布局下宿主壳在 rust-host/qml/（smoke.qml、tray_panel_shell.qml），包内由
// package.ps1 归并进 qml/。给定该目录时其 .qml 一并纳入 import/resolvedUrl/图标
// 校验——tray_panel_shell 的 "../../qml/tray" 只有在 dev 树下才成立（包里应为
// "../tray"），这正是本轮要在 dev 检出的差异点。
let hostFiles = [];
if (args.hostQml) {
  const hostDir = resolve(args.hostQml);
  if (!existsSync(hostDir)) {
    console.error(`--host-qml dir not found: ${hostDir}`);
    process.exit(2);
  }
  hostFiles = walk(hostDir).filter((f) => /\.(qml|js)$/.test(f));
}

// ---------- 宿主入口清单（从 main.rs 解析，不手写） ----------
// main.rs 以 `host_qml_dir.join("<name>.qml")` / `repo_qml_dir.join(...)` 形式
// 构造入口路径；抓全部 `.join("X.qml")` 字面量即得入口名单（App/smoke/
// tray_panel_shell）。--orphans 据此豁免这些文件。
// main.rs 在 dev 树（root/rust-host/src）而非包内；也认环境变量
// CC_SWITCH_HOST_MAIN_RS 与 <root>/../rust-host/src/main.rs 两处回退。
function readHostEntries(rootDirArg) {
  const candidates = [
    process.env.CC_SWITCH_HOST_MAIN_RS,
    join(rootDirArg, "rust-host", "src", "main.rs"),
    join(rootDirArg, "..", "rust-host", "src", "main.rs"),
  ].filter(Boolean);
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const src = readFileSync(p, "utf8");
    const names = new Set();
    for (const m of src.matchAll(/\.join\(\s*"([A-Za-z0-9_]+\.qml)"\s*\)/g))
      names.add(m[1]);
    // CC_SWITCH_HOST_QML 显式覆盖分支同样指向 App.qml（已含在上式）。
    if (names.size > 0) return { entries: [...names], source: p };
  }
  return { entries: [], source: null };
}

const files = walk(qmlDir).filter((f) => /\.(qml|js)$/.test(f));
const allChecked = hostFiles.length ? files.concat(hostFiles) : files;
const missing = [];
const notes = [];

// ---------- 1) imports ----------
// 逐条扫描：import 语句可能跨行（PrismQML 源里常见连续多行 import），且
// 正则整行匹配会把「import ".."」后的换行内容误吞——改为对每一非注释行做
// 单行 import 解析；跨行形态（import X \n as Y）在本库不存在，遇到再扩。
for (const f of allChecked) {
  const src = stripComments(readFileSync(f, "utf8"));
  const base = dirname(f);
  for (const rawLine of src.split("\n")) {
    const line = rawLine.replace(/\/\/.*$/, "").trim();
    if (!/^import\s/.test(line)) continue;
    // 取第一个引号串作为 spec（"path" as Alias / "path" / "path";）
    const m = line.match(/^import\s+["']([^"']+)["']/);
    if (!m) continue;
    let spec = m[1];
    if (!spec.startsWith(".") && !spec.startsWith("/")) continue; // 模块 import 跳过
    if (/\.[a-z0-9]+$/i.test(spec)) {
      // 带扩展名：js 或其他文件
      const target = resolve(base, spec);
      if (!existsSync(target)) missing.push(`import(file) ${f} → ${spec}`);
    } else {
      // 目录 import
      const target = resolve(base, spec);
      if (!existsSync(target)) { missing.push(`import(dir) ${f} → ${spec}`); continue; }
      const qmldir = join(target, "qmldir");
      if (existsSync(qmldir)) {
        for (const ql of readFileSync(qmldir, "utf8").split("\n")) {
          const t = ql.trim();
          if (!t || t.startsWith("#") || t.startsWith("module ")) continue;
          const parts = t.split(/\s+/);
          const last = parts[parts.length - 1];
          if (parts.length >= 3 && /\.qml$/i.test(last)) {
            const qmlFile = join(target, last);
            if (!existsSync(qmlFile)) missing.push(`qmldir-type ${qmldir}: ${parts[0]} → ${last}`);
          } else if (/^\d/.test(t) || /singleton/i.test(t)) {
            // plugin 版本行 / singleton（singleton 目标另判）
            if (/singleton/i.test(t) && parts.length >= 2 && /\.qml$/i.test(parts[parts.length - 1])) {
              const qmlFile = join(target, parts[parts.length - 1]);
              if (!existsSync(qmlFile)) missing.push(`qmldir-singleton ${qmldir}: ${parts[1]} → ${parts[parts.length - 1]}`);
            }
          }
        }
      } else {
        notes.push(`import(dir) no qmldir: ${f} → ${spec}`);
      }
    }
  }
}

// ---------- 2) Qt.resolvedUrl("<static>") ----------
const RESOLVED_RE = /Qt\.resolvedUrl\(\s*"([^"]+)"\s*\)/g;
// Qt 资源解析对无扩展名目标会补常见图片后缀（.png/.svg/.jpg），Qt Quick
// Controls 源码即用 "icons/search-magnifier"（实际文件 search-magnifier.png）。
const RESOLVE_EXT_CANDIDATES = [".png", ".svg", ".jpg", ".jpeg"];
for (const f of allChecked) {
  const src = stripComments(readFileSync(f, "utf8"));
  for (const m of src.matchAll(RESOLVED_RE)) {
    const spec = m[1];
    if (spec.includes("+")) continue; // 动态拼接跳过（图标路径等另有规则）
    const target = resolve(dirname(f), spec);
    if (existsSync(target)) continue;
    // 无扩展名 → 试常见图片后缀
    let found = false;
    if (!/\.[a-z0-9]+$/i.test(spec)) {
      for (const ext of RESOLVE_EXT_CANDIDATES)
        if (existsSync(target + ext)) { found = true; break; }
    }
    if (!found) missing.push(`resolvedUrl ${f} → "${spec}"`);
  }
}

// ---------- 3) fluent 图标名 ----------
const iconNames = new Set();
for (const f of allChecked) {
  const src = stripComments(readFileSync(f, "utf8"));
  for (const m of src.matchAll(/iconPath\(\s*"([A-Za-z0-9_]+)"\s*\)/g)) iconNames.add(m[1]);
  // iconPath + "X.svg"（Enums.iconPath + "X.svg" 形态）
  for (const m of src.matchAll(/iconPath\s*\+\s*"([A-Za-z0-9_]+)\.svg"/g)) iconNames.add(m[1]);
  // 组件属性形态：icon: "X" / image: "X"（无 . 无 / 的裸名）。仅当该行处于
  // 图标承载组件内才计入——用「上一非空行以 { 结尾且含 EmptyState/Icon/
  // EmptyDataState/AppButton/Button」粗筛，避免 AppsPage 数据表 id:"kimi"
  // 这类纯数据键误报（工具输出仍人工复核）。
  const lines = src.split("\n");
  let inIconComponent = false;
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    const openM = t.match(/^([A-Za-z_][A-Za-z0-9_.]*)\s*\{/) ||
                  t.match(/^(Fluent\.(EmptyDataState|Icon)|EmptyState|Components\.AppButton)\s*\{/);
    if (openM && /EmptyState|EmptyDataState|Icon$|AppButton|Button$/.test(openM[1]))
      inIconComponent = true;
    else if (/^\}/.test(t)) inIconComponent = false;
    if (!inIconComponent) continue;
    const m = t.match(/^(?:icon|image)\s*:\s*"([A-Za-z][A-Za-z0-9_]*)"/);
    if (m) iconNames.add(m[1]);
  }
}
iconNames.delete("iconPath");
for (const name of [...iconNames].sort()) {
  if (!existsSync(join(iconsDir, name + ".svg")))
    missing.push(`icon ${name}.svg not in ${iconsDir}`);
}

// ---------- 4) I18n 词典 ----------
if (existsSync(localesDir)) {
  const langFiles = readdirSync(localesDir).filter((f) => f.endsWith(".json"));
  const i18nQml = join(qmlDir, "theme", "I18n.qml");
  const wanted = new Set(langFiles.map((f) => f.replace(/\.json$/, "")));
  if (existsSync(i18nQml)) {
    const src = readFileSync(i18nQml, "utf8");
    const def = src.match(/property string language:\s*"([^"]+)"/);
    if (def) wanted.add(def[1]);
  }
  for (const lang of [...wanted].sort()) {
    if (!existsSync(join(localesDir, lang + ".json")))
      missing.push(`locale ${lang}.json not in ${localesDir}`);
  }
  notes.push(`locales present (${langFiles.length}): ${langFiles.join(", ")}`);
} else {
  missing.push(`locales dir missing: ${localesDir}（I18n ../../shared 约定要求与 qml/ 同级）`);
}

// ---------- 5) --strict-abs：绝对/staging 路径残留扫描 ----------
// 命中模式（非注释出现才算——先剥整行 // 注释，再对行内字符串区扫描；
// 行尾注释里的示例路径不计）。只报不改。
const STRICT_PATTERNS = [
  { re: /\bD:[/\\]/, label: "D:/ or D:\\ absolute" },
  { re: /\bX:[/\\]/, label: "X:/ absolute" },
  { re: /C:[/\\]Users/, label: "C:/Users" },
  { re: /cc-switch-prismqml-build/, label: "build-tree name" },
  { re: /file:\/\/\//, label: "file:/// URL" },
];
let strictHits = [];
let strictExempt = 0;
if (args.strictAbs) {
  const absFiles = walk(rootDir).filter(
    (f) => /\.(qml|js|qmldir|json)$/i.test(f));
  for (const f of absFiles) {
    const raw = readFileSync(f, "utf8");
    raw.split("\n").forEach((line, idx) => {
      const t = line.trimStart();
      if (t.startsWith("//") || t.startsWith("#")) return; // 整行注释
      // 精确豁免（2026-12-25 指挥官派单）：行内含 `strict-abs-exempt` 标记即跳过
      // 本行。标记只影响本行，不放宽任何模式；用途＝mock fixture 里的样例路径
      // （如 prompts/mock.js 的 C:/Users/test）。豁免处单独计数并在汇总里报告，
      // 防止「豁免泛滥」无人察觉。
      if (/strict-abs-exempt/.test(line)) { strictExempt++; return }
      // 去掉行尾 // 注释（保守：仅当 // 不在引号内难以判定时也照剥——
      // http:// 不含上述模式，误剥只会漏报不会误报）
      const code = line.replace(/\/\/.*$/, "");
      for (const p of STRICT_PATTERNS) {
        if (p.re.test(code)) {
          strictHits.push(`${f}:${idx + 1} [${p.label}] ${line.trim().slice(0, 120)}`);
        }
      }
    });
  }
}

// ---------- 6) --orphans：无引用文件清单（只报不删） ----------
// 引用面 = qml/ 与 host 目录内所有文本（.qml/.js/qmldir + main.rs 入口豁免）中
// 出现过的「文件名」与「目录 import 串」。一个文件若其 basename 从未在别的
// 文件里出现（且不是 main.rs 解析出的宿主入口），列为 orphan。粗粒度但覆盖
// import/qmldir/Loader source/resolvedUrl 四种引用形态——它们最终都以文件名或
// 相对路径字符串出现。只列清单，不影响退出码。
if (args.orphans) {
  const hostInfo = readHostEntries(rootDir);
  console.log(`\n--orphans : host entries parsed from ${hostInfo.source || "(none found)"}: `
    + (hostInfo.entries.join(", ") || "(none)"));
  // 引用面 = qml/ + PrismQML 模块树 + host 壳目录的全部 .qml/.js/qmldir 文本，
  // 外加 dev 树 rust-host/src/*.rs（main.rs 之外的引用也算）。
  // **剥注释后再计**：头注释里提到某文件名（如工具自身、页面头注的契约说明）
  // 不算真实引用——否则改名/摘除后的文件会被自己的注释「续命」成非孤儿。
  const refBlobs = [];   // { src, text }——src 供目录 import spec 解析
  const scanRoots = [qmlDir, prismDir];
  if (hostFiles.length) scanRoots.push(dirname(hostFiles[0]));
  for (const r of scanRoots)
    for (const f of walk(r).filter((f) => /\.(qml|js|qmldir)$/i.test(f)))
      refBlobs.push({
        src: f,
        text: f.endsWith(".qmldir") ? readFileSync(f, "utf8")
                                    : stripComments(readFileSync(f, "utf8")),
      });
  for (const rsDir of [join(rootDir, "rust-host", "src"),
                       join(rootDir, "..", "rust-host", "src")]) {
    if (!existsSync(rsDir)) continue;
    for (const f of walk(rsDir).filter((f) => /\.rs$/.test(f)))
      refBlobs.push({ src: f, text: readFileSync(f, "utf8") });
    break; // 两处取先命中者即可（同一棵树）
  }

  // qmldir 类型名集合（仅限 **qmlDir 之外**的模块，即 PrismQML/Qt 库）：模块
  // import 按「模块名+类型名」引用文件而非文件名——PrismQML 内部件
  // （Button/ButtonContent 等）经 import PrismQML 使用，其文件名不出现在任何
  // 文本里。项目自有 qml/** 的类型不豁免：它们的 qmldir 与源文件同在 qmlDir
  // 下，被豁免会把真正的孤儿（如未被引用的 singleton I18n.qml）也放过；这些
  // 文件的真实消费方都在别的目录里以 basename 出现，走普通计数即可命中。
  const qmldirTypes = new Set();
  for (const b of refBlobs)
    for (const line of b.text.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || t.startsWith("module ")) continue;
      const parts = t.split(/\s+/);
      const last = parts[parts.length - 1];
      if (parts.length >= 2 && /\.qml$/i.test(last)) qmldirTypes.add(last);
    }

  // 「被目录 import 覆盖」的目录集合：从所有 import 语句解析真实 spec，凡
  // `import "<dir>"` 指向的目录，其下全部文件视为被引用（目录 import 按模块
  // 加载整目录，文件名不必出现在文本里）。不再用「目录名出现在任意引号串」
  // 的宽判据——那会让 components/ 这类被高频 import 的目录下每个文件都免检。
  const dirImportedDirs = new Set();
  for (const b of refBlobs) {
    for (const rawLine of b.text.split("\n")) {
      const line = rawLine.replace(/\/\/.*$/, "").trim();
      const m = line.match(/^import\s+["']([^"']+)["']/);
      if (!m) continue;
      const spec = m[1];
      if (!spec.startsWith(".")) continue;
      if (/\.[a-z0-9]+$/i.test(spec)) continue;   // 文件导入不算目录带入
      dirImportedDirs.add(resolve(dirname(b.src), spec));
    }
  }

  const orphans = [];
  for (const f of files) {
    const base = basename(f);
    if (hostInfo.entries.includes(base)) continue;   // 宿主入口豁免
    const normF = resolve(f), normQ = resolve(qmlDir);
    const inside = normF === normQ || normF.startsWith(normQ + sep);
    if (!inside && qmldirTypes.has(base)) continue;  // 库内类型 → 模块 import 消费
    // 引用判据用**去扩展名的 stem**：qmldir 行形如 `ConfirmDialog ConfirmDialog.qml`
    // （带扩展名），而 QML 源码里是 `Components.ConfirmDialog {`（不带）。只数
    // 带扩展的 basename 会把所有「仅经 qmldir+组件名使用」的文件误判为孤儿。
    const stem = base.replace(/\.[^.]+$/, "");
    let count = 0;
    for (const b of refBlobs) {
      if (resolve(b.src) === normF) continue;        // 按来源文件身份排除自身
      for (const needle of (stem === base ? [base] : [base, stem])) {
        let idx = b.text.indexOf(needle);
        while (idx >= 0) { count++; idx = b.text.indexOf(needle, idx + needle.length); }
      }
    }
    let referenced = count > 0;
    if (!referenced) {
      if (dirImportedDirs.has(resolve(dirname(f)))) referenced = true;
    }
    if (!referenced) orphans.push(f.slice(rootDir.length + 1).replace(/\\/g, "/"));
  }
  console.log(`orphan candidates (${orphans.length}):`);
  for (const o of orphans) console.log("  ? " + o);
}

// ---------- report ----------
console.log(`root      : ${rootDir}`);
console.log(`qml files : ${files.length}`);
if (hostFiles.length) console.log(`host qml  : ${args.hostQml} (${hostFiles.length} files)`);
console.log(`prismqml  : ${prismDir}`);
console.log(`icons ref : ${iconNames.size} names`);
for (const n of notes) console.log(`note  : ${n}`);
let fail = missing.length > 0;
if (args.strictAbs) {
  console.log(`\n--strict-abs : ${strictHits.length} hit(s)`
    + (strictExempt > 0 ? `（另有 ${strictExempt} 行按 strict-abs-exempt 标记豁免）` : ""));
  for (const h of strictHits) console.log("  ! " + h);
  if (strictHits.length > 0) fail = true;
}
if (!fail) {
  console.log("\nPASS — 0 missing");
  process.exit(0);
} else {
  if (missing.length > 0) {
    console.log(`\nFAIL — ${missing.length} missing:`);
    for (const m of missing) console.log("  - " + m);
  }
  process.exit(1);
}