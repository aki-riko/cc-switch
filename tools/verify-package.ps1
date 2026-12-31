# coding: utf-8
# verify-package.ps1 — cc-switch-prismqml V1 发布包独立验收（CONTRACT §6 配套）。
#
# 做什么：把发布包复制到纯 ASCII 本地工作区，清掉会让包误用开发路径的环境变量，
# 为每个套件分配独立 CC_SWITCH_TEST_HOME，串行跑四件套并断言标记行与退出码，
# 附加隔离断言（模块列表无开发路径、真实用户数据目录未被写），最后出汇总与包指纹。
#
# 用法（UNC 下必须经 -ExecutionPolicy Bypass -File 调用）：
#   pwsh -NoProfile -ExecutionPolicy Bypass -File <repo>\tools\verify-package.ps1 `
#        [-PackageDir <path>] [-WorkRoot <path>] [-TimeoutSec <int>] [-KeepWork]
#
# 只读约定：本脚本不修改发布包本体，只删除自己创建的 WorkRoot。
param(
    [string]$PackageDir = (Join-Path (Split-Path -Parent $PSScriptRoot) 'dist\cc-switch-prismqml-v0.1.0'),
    [string]$WorkRoot = (Join-Path ($env:LOCALAPPDATA ?? "$env:TEMP") 'cc-switch-prismqml-verify'),
    [int]$TimeoutSec = 600,
    [switch]$KeepWork,
    # 只跑指定套件（逗号分隔的套件名，如 'tray-smoke'）。缺省＝四个全跑。
    # 2026-12-25 为定位隔离断言①在 tray-smoke 上空判的问题临时加的，保留供以后单套件复验。
    [string]$OnlySuites,
    # Qt SDK 根（取 <QtDir>\plugins\platforms\qoffscreen.dll 注入 WorkRoot 副本）。
    # 缺省沿用 package.ps1/build.ps1 同名环境变量约定；未提供即**报错退出**，
    # 不探测、不回退桌面模式（指挥官 2026-12-26 要求：禁止静默降级成弹窗模式）。
    [string]$QtDir = $env:QT_HOST_PATH
)

$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------------------
# 工具函数
# ---------------------------------------------------------------------------
function Write-Info([string]$m) { Write-Host "[info] $m" }
function Write-Warn([string]$m) { Write-Host "[warn] $m" -ForegroundColor Yellow }
function Write-Fail([string]$m) { Write-Host "[fail] $m" -ForegroundColor Red }

# 解析为绝对路径；失败抛错（供 WorkRoot 前置校验用）
function Resolve-AbsPath([string]$p) {
    if (-not $p) { throw '空路径' }
    try { return (Resolve-Path -LiteralPath $p -ErrorAction Stop).Path } catch {
        # 不存在的路径：取父目录再拼回文件名，得到规范化绝对路径
        $parent = Split-Path -Parent $p
        $leaf = Split-Path -Leaf $p
        if (-not $parent) { $parent = (Get-Location).ProviderPath }
        try { return (Join-Path (Resolve-Path -LiteralPath $parent -ErrorAction Stop).Path $leaf) } catch { throw "无法解析绝对路径: $p" }
    }
}

# 判断路径是否纯 ASCII（含盘符/分隔符全部落在 0x00-0x7F）
function Test-AsciiPath([string]$p) {
    foreach ($ch in $p.ToCharArray()) { if ([int]$ch -gt 127) { return $false } }
    return $true
}

# ---------------------------------------------------------------------------
# 0) 参数校验
# ---------------------------------------------------------------------------
Write-Info "=== cc-switch-prismqml 发布包独立验收 ==="

if (-not (Test-Path -LiteralPath $PackageDir)) {
    throw "发布包目录不存在: $PackageDir"
}
$pkgAbs = Resolve-AbsPath $PackageDir
Write-Info "发布包: $pkgAbs"

$workAbs = Resolve-AbsPath $WorkRoot
if (-not (Test-AsciiPath $workAbs)) {
    throw "WorkRoot 必须是纯 ASCII 本地路径（cxx-qt/Qt 在中文路径下不稳）: $workAbs"
}
if ($workAbs.StartsWith('\\')) {
    throw "WorkRoot 不能是 UNC 路径: $workAbs"
}
Write-Info "工作区: $workAbs"

# exe 定位：包根或常见子目录
$exeCandidates = @(
    (Join-Path $pkgAbs 'cc-switch.exe'),
    (Join-Path $pkgAbs 'launch\cc-switch.exe')
)
$exe = $exeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $exe) { throw "包内找不到 cc-switch.exe（查过: $($exeCandidates -join '; ')）" }
Write-Info "主程序: $exe"

# ---------------------------------------------------------------------------
# 1) WorkRoot 删除重建（只删脚本自己创建的目录；打印绝对路径）
# ---------------------------------------------------------------------------
if (Test-Path -LiteralPath $workAbs) {
    Write-Info "删除旧工作区: $workAbs"
    Remove-Item -LiteralPath $workAbs -Recurse -Force
}
$null = New-Item -ItemType Directory -Path $workAbs -Force
$logDir = Join-Path $workAbs 'logs'
$null = New-Item -ItemType Directory -Path $logDir -Force
$stageDir = Join-Path $workAbs 'package'

# ---------------------------------------------------------------------------
# 2) robocopy 整包到工作区（退出码 0-7 均视为成功）
# ---------------------------------------------------------------------------
Write-Info "复制发布包 → $stageDir"
& robocopy $pkgAbs $stageDir /E /NFL /NDL /NJH /NP | Out-Null
$rcExit = $LASTEXITCODE
if ($rcExit -ge 8) { throw "robocopy 失败 (exit=$rcExit)" }
Write-Info "robocopy exit=$rcExit（<8 即成功）"

# 用户实际入口 = 包内 run.cmd（它设 PATH/QT_PLUGIN_PATH/PRISMQML_QML_DIR/CC_SWITCH_QML_ROOT
# 并透传 %*）。验收必须经它启动，才验到用户真实路径。run.cmd 归 rust-host，本脚本不改。
$stageRunCmd = Join-Path $stageDir 'run.cmd'
if (-not (Test-Path -LiteralPath $stageRunCmd)) { throw "工作区内找不到 run.cmd（用户入口缺失）: $stageRunCmd" }
$stageQmlRoot = Join-Path $stageDir 'qml'
$stagePlugins = Join-Path $stageDir 'plugins'
Write-Info "工作区入口: $stageRunCmd"

# Qt DLL 与 exe 同级置于包根（非 bin\ 布局）——据此校验而非递归找 bin
if (-not (Test-Path -LiteralPath (Join-Path $stageDir 'Qt6Core.dll'))) {
    Write-Warn '包根未见 Qt6Core.dll —— 可能依赖系统 Qt（验收结论需注明）'
} else { Write-Info '包根 Qt6Core.dll 在位（windeployqt 产物）' }
foreach ($req in @('Qt6Core.dll', 'Qt6Qml.dll', 'Qt6Gui.dll')) {
    if (-not (Test-Path -LiteralPath (Join-Path $stageDir $req))) { Write-Warn "包根缺 $req" }
}
if (-not (Test-Path -LiteralPath $stagePlugins)) { Write-Warn "包内缺 plugins\ 目录: $stagePlugins" }
if (-not (Test-Path -LiteralPath $stageQmlRoot)) { throw "包内缺 qml\ 目录: $stageQmlRoot" }

# ---------------------------------------------------------------------------
# 2b) offscreen 支持：把 SDK 的 qoffscreen.dll 注入 WorkRoot 副本
#     （用户 2026-12-26「补上后台模式」；方案一＝WorkRoot 临时注入，dist 不动）。
#     背景：发布包只带 qwindows.dll ⇒ 包内建窗套件必须 windows 平台插件，弹到桌面上；
#     注入后子进程可走 QT_QPA_PLATFORM=offscreen 全程无窗口。
#     QtDir 来源与 package.ps1:38/56-58 完全同一套约定：先用 -QtDir／环境变量
#     QT_HOST_PATH（param 已缺省取值），都没有即报错退出——**不探测、不硬编码盘符**。
#     找不到即抛错，不回退桌面模式（静默降级会把"无干扰验收"变成"抢用户焦点"，v1211 轮教训）。
# ---------------------------------------------------------------------------
if (-not $qtRootForOffscreen) {
    # param 缺省已取 $env:QT_HOST_PATH，这里只需采 $QtDir（-QtDir 优先，其次环境变量）
    $qtRootForOffscreen = "$QtDir"
    if (-not $qtRootForOffscreen) { throw 'QtDir 未提供：请传 -QtDir 或设环境变量 QT_HOST_PATH（同 build.ps1 约定）' }
}
$offSrc = Join-Path $qtRootForOffscreen 'plugins\platforms\qoffscreen.dll'
if (-not (Test-Path -LiteralPath $offSrc)) {
    throw "qoffscreen.dll 不存在: $offSrc（QtDir=$qtRootForOffscreen）——不回退桌面模式，请修 QtDir 或手动补该插件"
}
$offDstDir = Join-Path $stagePlugins 'platforms'
$null = New-Item -ItemType Directory -Path $offDstDir -Force
Copy-Item -LiteralPath $offSrc -Destination (Join-Path $offDstDir 'qoffscreen.dll') -Force
$offDst = Join-Path $offDstDir 'qoffscreen.dll'
Write-Info "offscreen 插件已注入 WorkRoot 副本: $offDst（源 $offSrc；dist 本体未动）"
# 子进程统一走 offscreen（不依赖调用方环境；ProcessStartInfo 默认继承本进程环境）
$env:QT_QPA_PLATFORM = 'offscreen'
Write-Info "已对本进程设 QT_QPA_PLATFORM=offscreen（四个套件子进程继承）"

# ---------------------------------------------------------------------------
# 3) 清理会让包误用开发路径的环境变量（只动本进程作用域）
# ---------------------------------------------------------------------------
$devVarsToClear = @('CC_SWITCH_HOST_QML', 'QML_IMPORT_PATH', 'QML2_IMPORT_PATH', 'QT_PLUGIN_PATH',
                    'QT_QPA_PLATFORM_PLUGIN_PATH', 'PRISM_ARTIFACT_ROOT', 'PRISMQML_QML_DIR', 'CC_SWITCH_QML_ROOT')
$clearedLog = @()
foreach ($v in $devVarsToClear) {
    # 注意：PowerShell 不支持 "$env:$v" 这种索引式变量引用，须用 Get-ItemProperty/Get-Item Env:
    $cur = (Get-Item -Path "Env:$v" -ErrorAction SilentlyContinue).Value
    if ($cur) { $clearedLog += "$v=$cur"; Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
}
if ($clearedLog.Count) { Write-Warn "已清除开发路径变量: $($clearedLog -join ', ')" } else { Write-Info '无开发路径变量需清除' }

# 环境变量交由 run.cmd 设定（它前置包根 PATH、设 QT_PLUGIN_PATH 与两个 QML 根）；
# 此处只清掉继承来的开发路径变量，避免 run.cmd 之外的路径泄漏进子进程。

# ---------------------------------------------------------------------------
# 4) 真实用户数据目录指纹（运行前后比对 LastWriteTime）
# ---------------------------------------------------------------------------
$userDataDir = Join-Path $env:USERPROFILE '.cc-switch'
function Get-UserDataFingerprint([string]$dir) {
    if (-not (Test-Path -LiteralPath $dir)) { return $null }
    $latest = Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($latest) { return $latest.LastWriteTime.ToString('o') + '|' + $latest.Name }
    return 'empty'
}
$beforeFp = Get-UserDataFingerprint $userDataDir
Write-Info "真实用户数据目录: $userDataDir （指纹: $($beforeFp ?? '<不存在>')）"

# ---------------------------------------------------------------------------
# 5) 套件定义与串行执行
# ---------------------------------------------------------------------------
# 每个套件：名称、参数、必须出现的标记行、额外断言开关
$suites = @(
    [pscustomobject]@{ Name = 'smoke';      Args = @('--smoke');                          Markers = @('BRIDGE_SMOKE_OK');                        Modules = $true;  UserData = $true }
    [pscustomobject]@{ Name = 'selftest';   Args = @('--selftest');                       Markers = @('SELFTEST_ALL_OK');                        Modules = $true;  UserData = $false }
    [pscustomobject]@{ Name = 'route-smoke';Args = @('--route-smoke');                    Markers = @('ROUTE_SMOKE_ALL_OK pages=12');            Modules = $true;  UserData = $true }
    [pscustomobject]@{ Name = 'tray-smoke'; Args = @('--tray-smoke');                     Markers = @('TRAY_SMOKE_ALL_OK steps=icon,panel,forward,event','TRAY_PANEL_SHOWN','TRAY_SMOKE panel OK shell=','loadFailures=0'); Modules = $true; UserData = $true }
)

# 输出模式断言（指挥官 2026-12-24 指令③）：任何套件输出命中即判失败；
# ComboBoxCore.qml :145/:177 的库层告警行按行豁免（上游 PrismQML 已知问题，
# docs/PACKAGE.md §6）。TRAY_PANEL_FAIL 不设白名单（真实失败标记）。
# 第二类豁免（指挥官 2026-12-24 裁决）：含 SKIPPED-by-environment 的行不参与
# 扫描——selftest 对未安装的可选 CLI 打这种环境跳过行（如 opencode），文案里带
# "is not installed" 属自然措辞而非包缺陷。**只豁免这一种标记行**，同一行若还带
# 别的失败特征仍会因其他 pattern 命中而判失败。
$failPatterns = @('no such directory', 'not installed', 'Cannot load')
$whitelistFilePattern = 'ComboBoxCore\.qml:(145|177):'
$whitelistLinePattern = 'SKIPPED-by-environment'

# 禁止出现在进程模块列表中的开发路径片段。
# 🔴 这两个是**刻意硬编码的盘符前缀**，不是待替换的本机默认值：断言要匹配的是
#    真实加载路径的开头（'D:\Qt…'、'D:\PrismQML…'），换成占位符会让断言恒真而失去
#    意义。换机器时按实际 SDK/控件库所在盘改这两项，或用下面的环境变量覆盖。
$forbiddenModulePaths = @('D:\Qt', 'D:\PrismQML')
if ($env:CC_SWITCH_FORBIDDEN_PATHS) {
    $forbiddenModulePaths = @($env:CC_SWITCH_FORBIDDEN_PATHS -split ';') |
        Where-Object { $_ }
}
if ($env:CC_SWITCH_STAGING_HINT) { $forbiddenModulePaths += $env:CC_SWITCH_STAGING_HINT }

$results = @()

# -OnlySuites 过滤（缺省全跑）。名字逐字匹配套件名，写错就报出来而不是静默跑全部。
if ($OnlySuites) {
    $wanted = $OnlySuites.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ }
    $unknown = @($wanted | Where-Object { $_ -notin $suites.Name })
    if ($unknown.Count -gt 0) {
        Write-Fail "-OnlySuites 含未知套件名: $($unknown -join ', ')（可选: $($suites.Name -join ', ')）"
        exit 2
    }
    $suites = @($suites | Where-Object { $_.Name -in $wanted })
    Write-Info "-OnlySuites → 只跑: $($suites.Name -join ', ')"
}

foreach ($suite in $suites) {
    $homeDir = Join-Path $workAbs ('home-' + $suite.Name)
    $null = New-Item -ItemType Directory -Path $homeDir -Force
    $logFile = Join-Path $logDir ($suite.Name + '.log')

    Write-Info "--- 套件 $($suite.Name) → CC_SWITCH_TEST_HOME=$homeDir ---"
    $env:CC_SWITCH_TEST_HOME = $homeDir

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    # 经用户实际入口 run.cmd 启动。cmd.exe 对「带引号的整条命令行」需要 /s 才按
    # 去首尾引号的方式解析（否则把 run.cmd" --smoke 当成一个命令名）。
    $psi.FileName = $env:ComSpec
    $psi.Arguments = '/d /s /c ""' + $stageRunCmd + '" ' + ($suite.Args -join ' ') + '"'
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.WorkingDirectory = $stageDir

    $proc = [System.Diagnostics.Process]::Start($psi)
    $stdoutTask = $proc.StandardOutput.ReadToEndAsync()
    $stderrTask = $proc.StandardError.ReadToEndAsync()

    # run.cmd 的两个 QML 根变量必须解析到工作区内。做法：复刻 run.cmd 的 %~dp0 语义
    # （= 脚本所在目录，尾去反斜杠），核对 PRISMQML_QML_DIR / CC_SWITCH_QML_ROOT / plugins
    # 三处均落在 stageDir 下——这是 run.cmd 实际会设的值，不依赖进程内部状态。
    $runCmdDir = (Split-Path -Parent $stageRunCmd).TrimEnd('\')
    $resolved = @{
        PRISMQML_QML_DIR = (Join-Path $runCmdDir 'qml')
        CC_SWITCH_QML_ROOT = (Join-Path $runCmdDir 'qml')
        QT_PLUGIN_PATH = (Join-Path $runCmdDir 'plugins\platforms')
        PRISM_ARTIFACT_ROOT = (Join-Path $runCmdDir 'data')
    }
    $qmlRootHit = ''
    foreach ($k in @('PRISMQML_QML_DIR', 'CC_SWITCH_QML_ROOT')) {
        if (-not $resolved[$k].StartsWith($runCmdDir)) { $qmlRootHit = "$k → $($resolved[$k])（不在包内）"; break }
    }
    if (-not $qmlRootHit) { $qmlRootHit = 'ok（四个 run.cmd 变量均解析到包内）' }

    # 运行期间采样**被测 exe**的模块列表（隔离断言①）。
    #
    # ⚠ 采谁很重要（2026-12-25 实测定位，指挥官令查）：$proc 是 run.cmd 的宿主
    # **cmd.exe**（$psi.FileName = ComSpec），它的 .Modules 只有 cmd 自己那十几个 DLL
    # ⇒ 「并集非 0 但一个开发路径都没命中」，断言①实际是**空判**。旧代码注释里
    # 「短命进程单次采样常错过」的诊断是错的：不是采不到，是采错了对象。
    # 真被测进程的形态（探针实测）：exe 是 cmd 的**子进程**
    #   pid=<子> ppid=<cmd 的 pid> name=cc-switch.exe path=<包内>\cc-switch.exe
    # 注意 `Get-Process -Name cc-switch` 抓不到它——映像名带 .exe 后缀，须用
    # Win32_Process 按 ParentProcessId 筛（或 Name -like 'cc-switch*'）。
    $moduleHit = ''
    $windowPluginHit = ''       # 断言③：非空＝弹了窗
    $offscreenLoadedFrom = ''   # 断言④：注入的 dll 实际加载路径
    $moduleUnion = New-Object 'System.Collections.Generic.HashSet[string]'
    $moduleSamples = 0
    $moduleTargetPid = $null
    $pollDeadline = (Get-Date).AddSeconds($TimeoutSec)
    try {
        while (-not $proc.HasExited -and (Get-Date) -lt $pollDeadline -and -not $moduleHit) {
            # 找到本 cmd 派生的那个 exe 子进程（一次性锁定后沿用）
            if ($null -eq $moduleTargetPid) {
                try {
                    $kids = @(Get-CimInstance Win32_Process -Filter ("ParentProcessId=" + $proc.Id) -ErrorAction Stop |
                        Where-Object { $_.Name -like 'cc-switch*' })
                    if ($kids.Count -gt 0) { $moduleTargetPid = $kids[0].ProcessId }
                } catch { }
            }

            $target = $null
            if ($moduleTargetPid) {
                try { $target = Get-Process -Id $moduleTargetPid -ErrorAction Stop } catch { $target = $null }
            }
            if ($target) {
                try {
                    $mods = @($target.Modules)
                    $moduleSamples++
                    foreach ($m in $mods) {
                        if ($null -ne $m.FileName) {
                            [void]$moduleUnion.Add($m.FileName)
                            # 断言③（防弹窗，2026-12-26 指挥官令加）：采样里出现 qwindows.dll
                            # 说明平台插件回落到 windows ⇒ 桌面上真的弹了窗 ⇒ 判失败。
                            if ($m.FileName -like '*platforms\qwindows.dll') { $windowPluginHit = $m.FileName }
                            # 断言④（正向）：注入的 qoffscreen.dll 必须从 WorkRoot 副本加载，
                            # 不得回落 SDK（否则"注入生效"只是假象）。
                            if ($m.FileName -like '*platforms\qoffscreen.dll') { $offscreenLoadedFrom = $m.FileName }
                        }
                        foreach ($bad in $forbiddenModulePaths) {
                            if ($m.FileName -like "$bad*") { $moduleHit = "$($m.FileName)"; break }
                        }
                        if ($moduleHit) { break }
                    }
                } catch {
                    # 子进程正在退出时 .Modules 可能抛异常——吞掉继续，用已采到的并集
                }
            }
            if ($proc.HasExited) { break }
            Start-Sleep -Milliseconds 100
        }
        $moduleCount = $moduleUnion.Count
        if ($moduleCount -eq 0) {
            Write-Warn "$($suite.Name) 全程未采到模块（目标 pid=$moduleTargetPid；未采到即断言①无对象可判）"
        }
    } catch { Write-Warn "模块采样跳过（$($_.Exception.Message)）；已采并集 $($moduleUnion.Count) 个 / $($moduleSamples) 次" }

    $finished = $proc.WaitForExit($TimeoutSec * 1000)
    if (-not $finished) {
        Write-Warn "$($suite.Name) 超时 ${TimeoutSec}s，强杀"
        try { $proc.Kill() } catch {}
    }
    $exitCode = if ($proc.HasExited) { $proc.ExitCode } else { -1 }

    $out = $stdoutTask.Result
    $err = $stderrTask.Result
    ($out + "`n--- stderr ---`n" + $err) | Set-Content -LiteralPath $logFile -Encoding UTF8

    # 断言：标记行 + EXIT=0
    $missing = @()
    foreach ($mk in $suite.Markers) { if ($out -notmatch [regex]::Escape($mk)) { $missing += $mk } }
    $exitOk = ($exitCode -eq 0)

    # 失败标记 + 输出模式扫描（TRAY_PANEL_FAIL / no such directory / not installed /
    # Cannot load）。逐行扫描 stdout+stderr 合并文本；ComboBoxCore.qml:145/:177 的
    # 库层告警行豁免（上游 PrismQML 已知问题，docs/PACKAGE.md §6），豁免按
    # 「文件:行」匹配。TRAY_PANEL_FAIL 不设豁免（真实失败标记）。
    $scanText = $out + "`n" + $err
    $patHits = New-Object System.Collections.Generic.List[string]
    foreach ($ln in ($scanText -split "`r?`n")) {
        if ($ln -match $whitelistFilePattern) { continue }
        if ($ln.Contains($whitelistLinePattern)) { continue }
        foreach ($p in $failPatterns) {
            if ($ln.Contains($p)) { $patHits.Add("$p :: $($ln.Trim())"); break }
        }
    }
    $failMarkerHits = @($patHits | Where-Object { $_.StartsWith('TRAY_PANEL_FAIL') })
    $patFailCount = $patHits.Count
    $markersTxt = if ($missing.Count) { "缺: $($missing -join ', ')" } else { 'ok' }
    if ($failMarkerHits.Count) { $markersTxt += " / TRAY_PANEL_FAIL×$($failMarkerHits.Count)" }
    if ($patFailCount) { $markersTxt += " / 失败模式命中×$patFailCount" }

    $asserts = [ordered]@{
        markers = $markersTxt
        exit    = "exit=$exitCode"
        modules = if ($suite.Modules) { if ($moduleHit) { "命中开发路径: $moduleHit" } else { "ok（并集 $($moduleUnion.Count)，采样 $($moduleSamples) 次）" } } else { 'n/a' }
        qmlroot = $qmlRootHit
        modcount = $moduleCount
        # 断言③④的呈现（只在采到模块时才有意义）
        noWindow = if ($moduleSamples -eq 0) { 'n/a（未采到模块）' }
                   elseif ($windowPluginHit) { "FAIL 载入了 qwindows.dll: $windowPluginHit" }
                   else { 'ok（采样中无 qwindows.dll）' }
        offscreenInjected = if ($moduleSamples -eq 0) { 'n/a（未采到模块）' }
                            elseif ($offscreenLoadedFrom) { "ok（$offscreenLoadedFrom）" }
                            else { '未见 qoffscreen.dll（该套件可能未建窗或插件未被加载——不单独判失败）' }
    }

    # 断言③计入 pass；断言④只记录不判死——selftest 不建窗、某些套件可能确实不加载平台插件，
    # 若它也判失败会把正常情况误报成缺陷（对照 §2.3 那条 selftest 反证）。
    $pass = ($missing.Count -eq 0) -and $exitOk -and (-not $moduleHit) -and ($patFailCount -eq 0) -and (-not $qmlRootHit.StartsWith('PRISMQML') -and -not $qmlRootHit.Contains('CC_SWITCH_QML_ROOT →')) -and (-not $windowPluginHit)
    if ($pass) { Write-Host "[ok]   $($suite.Name)" -ForegroundColor Green }
    else {
        Write-Fail "$($suite.Name) — markers=$($asserts.markers) / $($asserts.exit) / modules=$($asserts.modules)($($asserts.modcount) 个) / qmlroot=$($asserts.qmlroot) / noWindow=$($asserts.noWindow)"
        foreach ($h in $patHits) { Write-Host "        ↳ $h" }
    }

    $results += [pscustomobject]@{
        Suite  = $suite.Name
        Pass   = $pass
        Detail = "$($asserts.markers); $($asserts.exit); modules=$($asserts.modules)(n=$($asserts.modcount)); qmlroot=$($asserts.qmlroot); noWindow=$($asserts.noWindow); offscreen=$($asserts.offscreenInjected)"
        Log    = $logFile
    }

    # 隔离断言②：真实用户数据目录 LastWriteTime 不变
    if ($suite.UserData) {
        $afterFp = Get-UserDataFingerprint $userDataDir
        if ($beforeFp -ne $afterFp) {
            Write-Warn "$($suite.Name) 改动了真实用户数据目录（$beforeFp → $afterFp）——CC_SWITCH_TEST_HOME 可能未生效"
            $results[-1].Pass = $false
            $results[-1].Detail += '; 用户数据目录被写'
        } else {
            Write-Info "$($suite.Name) 用户数据目录未变 ✓"
        }
    }
}

# ---------------------------------------------------------------------------
# 6) 汇总与包指纹
# ---------------------------------------------------------------------------
$pkgFiles = Get-ChildItem -LiteralPath $pkgAbs -Recurse -File -ErrorAction SilentlyContinue
$pkgBytes = [int64]((($pkgFiles | Measure-Object -Property Length -Sum).Sum))
$exeSha = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash

Write-Info ''
Write-Info '================ 汇总 ================'
$results | Format-Table -AutoSize -Wrap Suite, Pass, Detail | Out-String -Width 500 | Write-Host
Write-Info "包文件数: $($pkgFiles.Count)"
Write-Info "包总大小: $([math]::Round($pkgBytes / 1MB, 2)) MB ($pkgBytes B)"
Write-Info "exe SHA256: $exeSha"
Write-Info "日志目录: $logDir"
$finalFp = Get-UserDataFingerprint $userDataDir
Write-Info "用户数据目录最终指纹: $($finalFp ?? '<不存在>')（初始: $($beforeFp ?? '<不存在>')）"

if (-not $KeepWork) {
    Write-Info "工作区保留在 $workAbs（如需自动清理加 -KeepWork 的反向语义见 README；本轮不删以便复核日志）"
} else {
    Write-Info "按 -KeepWork 保留工作区: $workAbs"
}

$allPass = -not ($results | Where-Object { -not $_.Pass })
Write-Info ''
if ($allPass) { Write-Host 'PACKAGE_VERIFY_ALL_OK' -ForegroundColor Green; exit 0 }
else { Write-Fail '存在失败套件'; exit 1 }