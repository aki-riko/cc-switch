# cc-switch-prismqml

用 PrismQML（Rust 宿主 `crate prismqml` + QML 控件）重做 CC Switch 的桌面应用。
上游参考仓库：`<上游仓库>`（只读；v4.0.60，commit 53b32e783）。

## 技术栈

- UI：纯 QML，`PrismQML` 控件库（`import PrismQML as Fluent`），皮肤通过 `setSkin`/`Enums` 走 PrismQML token。
- 宿主：Rust + `prismqml` crate（cxx-qt 0.10 桥接 C++ prism），crates.io 版本依赖 `prismqml = "0.11.1"`（2026-12-27 起；crate 内含 vendor/cpp 与 vendor/prismqml/PrismQML，与本地 `<PrismQML 仓库>` 同版本内容一致）。
- 业务后端：`backend/`，从上游 `src-tauri/` 复制，逐步去掉 Tauri 运行时耦合（`AppHandle`/`State`/`Window`/插件）。
- 前端参考：上游 `cc-switch/src/`（React/TSX），只读，用于对照命令名、参数和数据结构。
- i18n：`shared/locales/*.json`（8 语言，来自上游）。

## 目录与归属（并行会话各改各的，禁止越界）

| 路径 | 归属 | 内容 |
|---|---|---|
| `backend/**` | 后端会话 | 去 Tauri 化、`host/` 适配层、命令分发 |
| `rust-host/**` | 宿主会话 | PrismQML Rust 宿主 crate、Bridge QObject、窗口装配 |
| `qml/App.qml`、`qml/shell/**`、`qml/components/**`、`qml/theme/**`、`qml/lib/**` | 外壳会话 | 自定义根壳、侧栏、页头、主题、`api.js`、通用组件 |
| `qml/pages/providers/**` | Providers 会话 | Provider 列表/编辑/切换页（mock 驱动） |
| `shared/**`、`tools/**` | 数据会话 | locale、静态目录提取、schema |
| `docs/**` | 指挥官 | 契约、状态、验收记录；`docs/backend/INVENTORY.md` 由后端会话写 |

## 构建环境（本机 Windows，Git Bash / PowerShell 均可用）

- Qt SDK：`<Qt 目录>`（首选）或 `<Qt 目录>`；要求 ≥ 6.9。
- `QT_HOST_PATH=<Qt 套件根>`，`QMAKE=$QT_HOST_PATH\bin\qmake.exe`，运行前 `PATH="$QT_HOST_PATH\bin;$PATH"`、`QT_PLUGIN_PATH=$QT_HOST_PATH\plugins`。
- MSVC：`C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`。
- `CMAKE_BUILD_PARALLEL_LEVEL=4`，cargo 加 `-j 4`；运行期数据产物放 `.artifacts/`（`PRISM_ARTIFACT_ROOT`）。
- cargo target 在项目内 `target/`（物理路径 `<项目根>\target`）；**2026-12-27 实测中文 UNC 路径直接编译通过（cargo+cmake 全链路，含 prism C++ 与宿主 lib/bin），`subst T:` 映射已退役**——构建一律直接用物理路径，不再建映射；cxx-qt-build 的 SMB 补丁在 `rust-host/vendor/cxx-qt-build`（`[patch.crates-io]`），细节见 `rust-host/README.md`。
- 内存闸门：同时只允许一个重负载构建；运行前确认可用物理内存与页面文件压力（全局规则）。
- 发版前静态门禁（详见 docs/PACKAGE.md §2.1 表；**九门禁 ＝ 八道静态门禁 ＋ check-i18n**，2026-12-27 统一口径，出处 UI_COVERAGE.md:513）：按序跑 `node tools/check-qml-js.mjs`、`node tools/check-log-columns.mjs`、`node tools/check-decl-order.mjs`、`node tools/check-invoke-args.mjs`、`node tools/check-mock-scope.mjs`、`node tools/check-qml-scope.mjs`、`node tools/check-appcard-child.mjs`、`node tools/check-layout-fill.mjs`、`node tools/check-i18n.mjs`，**全部 exit 0 才得打包**。第七个的来历：AppCard 的内容容器是 Item 不是 Layout（Card.qml:252），内层根容器写 `Layout.fillWidth` 无人消费 ⇒ 内容宽度不赋值 ⇒ 文本溢出卡外、弹簧失效；qmllint 与冒烟都抓不到（§13.7 R1 真缺陷）。判据例外：check-invoke-args 看「问题段为空 + exit 0」（其 `跳过（动态构造，不计错）` 段是设计上的不可判定点位，不算违规）。
- 验收前先同步 exe 的 qml 暂存副本：exe 默认从 `%LOCALAPPDATA%\cc-switch-prismqml-build\qml` 加载而非项目树，不同步就验＝验旧代码（假绿）。步骤见 docs/PACKAGE.md §2.2；跑真机时显式设 `ROOT_QML=<项目>/qml/App.qml`。

## 硬约束

- 中文汇报；不凭猜测接口，先读上游源码/PrismQML 源码。
- 不改全局配置、不装依赖、不 `git init`、不提交、不碰 `../cc-switch` 与 `<PrismQML 仓库>`。
- 主线程禁止阻塞：后端调用全部异步，结果经信号回 QML。
- 同一问题失败 2 次即停，汇总已试/已排除后回报。
- 详细契约见 `docs/CONTRACT.md`，进度见 `docs/STATUS.md`。

## ⚠ 跑 exe/QML 的禁令（用户 2026-12-25 原话："别跑GUI操作了，烦死了，我要用电脑的"）

1. **禁止在用户桌面弹可见窗口**：`qml.exe`／`qmlscene`／`cc-switch-host.exe` 都不得以
   可见窗口启动；不模拟点击/键盘输入、不截图、不抢焦点。
2. **确实要跑时一律前置 `QT_QPA_PLATFORM=offscreen`**（四件套、run_judge、
   verify-package、探针皆同）。已实测 offscreen 下 `--route-smoke` 全流程可跑通
   （2026-12-25：`ROUTE_SMOKE apps OK`）。跑不通（如托盘需真实桌面）就不跑，
   回报「需要桌面，暂缓」。
3. **进程收尾**：跑完确认自己起的进程全退出（`tasklist //FI "IMAGENAME eq qml.exe"`
   应为空），不留后台。教训：曾有 7 个 qml.exe 探针从昨晚挂到次日下午。
4. **临时 QML 探针放项目 `_scratch/`，不写 %TEMP%**；删 %TEMP% 里旧产物先打印绝对路径。
5. **本环境 `qml.exe` 独立跑 QML 打不出 console**（多次实测均静默退出/exit 1）⇒
   需要运行期取证的，改用 node 冒烟＋静态门禁，或读控件实源几何取证；
   别指望 `console.log` 回传。
