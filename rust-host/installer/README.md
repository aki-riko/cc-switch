# cc-switch-prismqml Inno Setup 安装包

把 `dist/cc-switch-prismqml-v0.1.0/` 便携发布目录打成单个 Windows 安装包（Inno Setup 6）。
脚本：`rust-host/installer/cc-switch-prismqml.iss`。

## 前置

- Inno Setup 6（`ISCC.exe`，默认在 `%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe`）。
  没有时：`winget install JRSoftware.InnoSetup --accept-package-agreements --accept-source-agreements`
- 先用 `rust-host/package.ps1` 打出 `dist/cc-switch-prismqml-v0.1.0/` 发布目录。
  版本号三处同步：`package.ps1 -Version`（带 `v`）、iss 的 `#define AppVersion`
  （不带 `v`）、以及 iss 默认 `SourceDir` 里的目录名 `-v0.1.0`。用 `/DAppVersion=`
  覆盖版本时**目录名不会跟着变**：目录还在旧版本名就打进旧内容的包，不在则被
  `#error` 拦下；升版本时记得同时改这三处（或显式传 `/DSourceDir=`）。

## 打安装包

```powershell
# 默认：源 dist/cc-switch-prismqml-v0.1.0，产物写 rust-host/installer/out/
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" rust-host\installer\cc-switch-prismqml.iss

# 覆盖源目录 / 输出目录（Git Bash 下用单引号包 Windows 路径）
ISCC.exe '/DSourceDir=X:\...\dist\cc-switch-prismqml-v0.1.0' '/DOutputDir=X:\...\_scratch\installer-out' rust-host\installer\cc-switch-prismqml.iss
```

产物：`cc-switch-prismqml-setup-<版本>.exe`（当前 `cc-switch-prismqml-setup-0.1.0.exe`，约 36 MB）。
可选 `/DAppVersion=x.y.z` 覆盖版本号。`data/` 不进包（运行时产物，由应用首次运行自行创建）。

## 安装与启动

- 默认装到 `{autopf}\cc-switch-prismqml`：按当前用户安装（不弹 UAC），实际即
  `%LOCALAPPDATA%\Programs\cc-switch-prismqml`。目录名刻意不用 `cc-switch`，避免与上游 Tauri 版撞车。
- 安装时可选桌面图标；开始菜单/桌面快捷方式都指向 `run.cmd`。
- **启动请走开始菜单或 `run.cmd`，不要双击 `cc-switch.exe`**：QML 根/插件路径由 `run.cmd` 的环境变量给出。
- 静默安装：`setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART [/DIR=<目录>]`。
  Git Bash 直调 setup 必须前置 `MSYS_NO_PATHCONV=1`，否则 `/VERYSILENT` 被 MSYS 改写成
  `C:/Program Files/Git/VERYSILENT`，安装器会退化成交互式向导。

## 卸载

- 应用常驻系统托盘，**关窗口不等于退出**：卸载前先在托盘图标右键退出，否则文件被占用。
  交互式卸载会弹确认提示；静默卸载不弹。
- 入口：设置 → 应用 → CC Switch PrismQML，或运行安装目录下 `unins000.exe`；
  静默卸载：`unins000.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`。
- 卸载只删安装时写入的文件；运行时生成的 `data/` 不会自动清除（如需彻底清理请手动删除）。
