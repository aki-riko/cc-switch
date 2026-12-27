// _prismqml-dir.mjs — 冒烟脚本共用：解析 PrismQML 组件树（控件源码）的所在目录。
//
// 为什么需要它：三个冒烟脚本要 readFileSync PrismQML 的 .qml 实源做几何/属性断言
// （如 TabItem 的 compact 渲染路径、MaskedDialog 的 dialogBody 宽高写死）。这些路径
// 原先写死 `<PrismQML 仓库>/…` 这类本机绝对路径，换台机器即 ENOENT；
// 写成 `<PrismQML 仓库>` 占位符又不能直接被 readFileSync 解析 ⇒ 必须运行期求出真实目录。
//
// 取值口径（与 rust-host/package.ps1:87-112 同一条链，指挥官 2026-12-27 指定）：
//   ① $env:PRISM_QML_DIR / process.env.PRISM_QML_DIR（须含 qmldir）；
//   ② 否则在 rust-host/ 跑 `cargo metadata --format-version 1`，取 name=='prismqml'
//      那个包的 manifest_path，再取其同级 `vendor/prismqml/PrismQML`。
//      crates.io 依赖 prismqml 0.11.1 自带该 vendor 树 ⇒ **任何人 clone 后编译过一次
//      就有**，默认无需设环境变量。
//   ③ 两者都拿不到 ⇒ throw，报错写明两种解决办法。
//
// ⚠ 刻意**不做**「常见安装位置候选列表」探测：那本身就是一份硬编码路径，换机器照样
//   失效，等于把问题从 A 机器搬到 B 机器（指挥官 2026-12-27 明确否掉这条）。
//
// 文件名以 `_` 开头且不以 `smoke-` 起头 ⇒ tools/add-smoke-guard.mjs 的枚举规则
// （`startsWith("smoke-") && endsWith(".mjs")`）不会把它当冒烟脚本计数，
// 各冒烟脚本的循环也只跑 smoke-*.mjs ⇒ 本文件不会被误执行。
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const RUST_HOST = path.join(REPO_ROOT, "rust-host");

function fromEnv() {
    const d = process.env.PRISM_QML_DIR;
    if (!d) return null;
    // 必须真的是一棵 PrismQML 树：package.ps1:108 用的判据就是有 qmldir。
    if (fs.existsSync(path.join(d, "qmldir"))) return d;
    throw new Error("PRISM_QML_DIR 指向的目录下没有 qmldir，不像 PrismQML 组件树：" + d);
}

function fromCargoMetadata() {
    let out;
    try {
        out = execFileSync("cargo", ["metadata", "--format-version", "1"], {
            cwd: RUST_HOST, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
            maxBuffer: 64 * 1024 * 1024,
        });
    } catch (e) {
        // 没装 cargo／没构建过 ⇒ 不是错误终点，交给下面的总报错说明两种办法。
        return null;
    }
    let meta;
    try { meta = JSON.parse(out); } catch { return null; }
    const pkg = (meta.packages || []).find((p) => p.name === "prismqml");
    if (!pkg || !pkg.manifest_path) return null;
    const cand = path.join(path.dirname(pkg.manifest_path), "vendor", "prismqml", "PrismQML");
    if (fs.existsSync(path.join(cand, "qmldir"))) return cand;
    return null;
}

export function prismQmlDir() {
    const fromEnvResult = process.env.PRISM_QML_DIR ? fromEnv() : null;
    const dir = fromEnvResult || fromCargoMetadata();
    if (dir) return dir;
    throw new Error(
        "无法定位 PrismQML 组件树。两种解决办法：\n"
        + "  ① 设环境变量 PRISM_QML_DIR 指向 PrismQML 组件树根（该目录下须有 qmldir）；\n"
        + "  ② 或在 " + RUST_HOST + " 下成功跑一次 cargo build/metadata，让 cargo 解出\n"
        + "     crates.io 依赖 prismqml，本模块会自动取其 vendor/prismqml/PrismQML。\n"
        + "（口径同 rust-host/package.ps1 的 -PrismQmlDir → PRISM_QML_DIR → 报错链。）");
}

export default prismQmlDir;