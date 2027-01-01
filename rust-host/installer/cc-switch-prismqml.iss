; cc-switch-prismqml 的 Inno Setup 6 安装脚本。
; 用法与产物说明见同目录 README.md；先跑 rust-host/package.ps1 生成 dist 发布目录，再用 ISCC 编译本文件。
;
; 版本号三处同步（详见同目录 README「前置」节）：package.ps1 -Version（带 v）、
; 这里的 #define AppVersion（不带 v）、以及下方默认 SourceDir 目录名里的 -v<版本>。
; 可用 ISCC 命令行 /DAppVersion=x.y.z 覆盖（目录名不会跟着变，见 README）。
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

; 源目录：默认从本 iss 所在目录推导到仓库的 dist/cc-switch-prismqml-v0.1.0（便携发布包）。
; 可用 ISCC 命令行 /DSourceDir=<绝对路径> 覆盖。
#ifndef SourceDir
  #define SourceDir AddBackslash(SourcePath) + "..\..\dist\cc-switch-prismqml-v0.1.0"
#endif

; 输出目录：默认 iss 同目录下 out\；可用 /DOutputDir=<绝对路径> 覆盖。
#ifndef OutputDir
  #define OutputDir AddBackslash(SourcePath) + "out"
#endif

; 源目录必须已由 package.ps1 打好，缺 run.cmd 直接报错而不是打出空壳安装包。
#define SourceProbe FindFirst(AddBackslash(SourceDir) + "run.cmd", 0)
#if SourceProbe == 0
  #error "SourceDir 里没有 run.cmd：先运行 rust-host/package.ps1 生成发布目录，或用 /DSourceDir= 指定正确路径"
#endif
#expr FindClose(SourceProbe)

[Setup]
; AppId 固定 GUID：升级覆盖与卸载都靠它识别同一个安装。一经发布不可再改，否则会变成并存的两份安装。
AppId={{3EDD506E-2763-430A-B71E-4D76E217AE72}
AppName=CC Switch PrismQML
AppVersion={#AppVersion}
AppVerName=CC Switch PrismQML {#AppVersion}
AppPublisher=cc-switch-prismqml
VersionInfoVersion={#AppVersion}
; 安装目录名用 cc-switch-prismqml，不要改成 cc-switch：
; 后者是上游 Tauri 版 cc-switch 的安装目录，撞目录会互相覆盖/卸载误删。
DefaultDirName={autopf}\cc-switch-prismqml
; 按当前用户安装，不弹 UAC；此模式下 {autopf} 解析为 {localappdata}\Programs（用户级 Programs 目录）。
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=cc-switch-prismqml-setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; 应用常驻托盘，安装/卸载时借 Restart Manager 关闭正在占用安装目录文件的进程（升级覆盖不会因文件占用失败）；
; 不自动重启，装完由用户自己从开始菜单启动。
CloseApplications=yes
RestartApplications=no
UninstallDisplayName=CC Switch PrismQML
UninstallDisplayIcon={app}\cc-switch.exe

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; 整包拷贝便携发布目录；只排除发布包根下的 data\：它是运行时可再生产物（run.cmd 把 PRISM_ARTIFACT_ROOT 指向 {app}\data），
; 不随安装包分发，免得把打包机上的运行数据带出去；首次运行时由应用自行创建。
; Excludes 开头的反斜杠是锚定根目录用的，不能省：写成 "data" 会把 qml\PrismQML\controls\data 也一起排掉。
Source: "{#SourceDir}\*"; DestDir: "{app}"; Excludes: "\data,\data\*"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
; 快捷方式一律指向 run.cmd：它先设置 PATH/QT_PLUGIN_PATH/PRISMQML_QML_DIR/CC_SWITCH_QML_ROOT 等环境变量再启动 cc-switch.exe。
; 不要直接链 cc-switch.exe：缺 QML 根会起不来。
Name: "{autoprograms}\CC Switch PrismQML"; Filename: "{app}\run.cmd"; WorkingDir: "{app}"
Name: "{autodesktop}\CC Switch PrismQML"; Filename: "{app}\run.cmd"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
; 安装完成后页面的“启动”勾选：静默安装（/VERYSILENT）时跳过，不自动拉起应用。
Filename: "{app}\run.cmd"; Description: "{cm:LaunchProgram,CC Switch PrismQML}"; Flags: nowait postinstall skipifsilent

[Code]
function InitializeUninstall(): Boolean;
begin
  Result := True;
  // 托盘常驻应用关窗口不等于退出，卸载前提醒用户先从托盘退出（静默卸载不弹窗）。
  if not UninstallSilent then
    Result := MsgBox('CC Switch PrismQML 退出前请先在系统托盘图标上右键退出应用（关闭窗口不会退出）。' + #13#10 +
      '确定继续卸载吗？', mbConfirmation, MB_YESNO) = IDYES;
end;
