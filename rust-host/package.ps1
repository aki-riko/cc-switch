# package.ps1 — V1 便携发布包打包（只读复制，不改全局配置；无 Nuitka/安装器）。
#
# 产出：<ProjectRoot>\dist\cc-switch-prismqml-<Version>\
#   cc-switch.exe            ← 当前 release exe（改名便于分发）
#   run.cmd                  ← 双击/命令行入口：设相对路径环境变量后跑 exe
#   plugins\                 ← Qt 运行所需插件（platforms/styles/quick3d/imageformats 等按需）
#   qml\                     ← 项目 qml 树 + PrismQML 组件树 + Qt QML 模块
#   qmlhost\qml\             ← rust-host 自有壳文件（smoke.qml、tray_panel_shell.qml），
#                              与 qml\ 保持兄弟布局（tray_panel_shell 的 ../../qml/tray 靠它解析）
#   shared\locales\prismqml\ ← I18n.qml 经 Qt.resolvedUrl("../../shared/…") 定位，
#                              故必须保持 <pkg>\qml\theme\I18n.qml → ..\..\shared 的相对关系
#   data\                    ← PRISM_ARTIFACT_ROOT（隔离运行数据，可随时删）
#
# 用法：pwsh -NoProfile -ExecutionPolicy Bypass -File <本脚本> [参数]
#   全部参数均有推导默认（见 param 块注释），单条命令即可完成构建产物→dist。
#
# 输入来源（除参数外全部可推导，脚本内不写死任何盘符字面量）：
#   - ProjectRoot 由本脚本位置推导（rust-host/ 的上一级）。
#   - ExeDir 缺省 = CARGO_TARGET_DIR\release（若存在且含 exe），否则 <ProjectRoot>\target\release。
#     （构建约定：cargo 经 subst ASCII 盘符把 target 指到 %LOCALAPPDATA%\ccsw-t，
#     CARGO_TARGET_DIR 在打包时的 shell 里应仍指向该处。）
#   - QtDir 缺省 = $env:QT_HOST_PATH；PrismQmlDir 缺省从 Cargo.toml 的 prism-host path
#     依赖反推其上级 prismqml\PrismQML 目录。
#   - 宿主壳取自项目树 <ProjectRoot>\rust-host\qml\（只取 *.qml 两文件进 qmlhost\qml\；
#     历史版本从构建暂存树取整棵 rust-host\qml\，曾把 12-23 的陈旧 components/pages/
#     shell/theme 副本带进包——2026-12-24 指挥官核实为死重后改源）。

param(
    # 仓库根。由脚本位置推导：本脚本固定位于 <repo>\rust-host\，故**一层** -Parent
    # 即得仓库根。历史 bug：此处曾写两层 Split-Path（`(Split-Path (Split-Path …))`），
    # 多上溯一级得到 <repo> 的父目录 ⇒ 报「ProjectRoot 无效（应为仓库根，内含 rust-host\）」。
    # （2026-12-25 指挥官定位并裁决；非 UNC 特有问题，任何路径下都错。）
    [string]$ProjectRoot = (Split-Path $PSScriptRoot -Parent),
    # release exe 所在目录。缺省 = CARGO_TARGET_DIR\release（存在且含 exe 时），
    # 否则 <ProjectRoot>\target\release。
    [string]$ExeDir,
    # Qt MSVC SDK 根。缺省沿用 build.ps1 同名环境变量约定。
    [string]$QtDir = $env:QT_HOST_PATH,
    # PrismQML 组件树源码目录。缺省从 rust-host\Cargo.toml 的
    # prism-host path 依赖（…\rust\prism-host）反推上级下的 prismqml\PrismQML。
    [string]$PrismQmlDir,
    [string]$Version = 'v0.1.0',
    # objdump（PE 导入表闭包解析需要）。缺省 PATH 查找。
    [string]$ObjdumpPath,
    # 构建暂存树（仅用于读取 Cargo.toml 推导 PrismQmlDir；不参与包内容）。
    # 缺省 = $env:LOCALAPPDATA\cc-switch-prismqml-build，再回退 <ProjectRoot>\.staging。
    [string]$StagingTree
)

$ErrorActionPreference = 'Stop'

# ---- 输入解析与校验（一次性报全部缺失项；所有路径不写死盘符） ----
if (-not $ProjectRoot -or -not (Test-Path (Join-Path $ProjectRoot 'rust-host'))) {
    throw "ProjectRoot 无效（应为仓库根，内含 rust-host\）: [$ProjectRoot]"
}
if (-not $QtDir) {
    $QtDir = "$env:QT_HOST_PATH"
    if (-not $QtDir) { throw 'QtDir 未提供：请传 -QtDir 或设环境变量 QT_HOST_PATH（同 build.ps1 约定）' }
}
if (-not (Test-Path (Join-Path $QtDir 'bin\windeployqt.exe'))) {
    throw "QtDir 下无 bin\windeployqt.exe: $QtDir"
}
$scanner = Join-Path $QtDir 'bin\qmlimportscanner.exe'
if (-not (Test-Path $scanner)) { throw "qmlimportscanner 不存在: $scanner" }
$sdkQml = Join-Path $QtDir 'qml'
$sdkBin = Join-Path $QtDir 'bin'

if (-not $ExeDir) {
    $ctd = $env:CARGO_TARGET_DIR
    $candA = if ($ctd) { Join-Path $ctd 'release' } else { $null }
    $candB = Join-Path $ProjectRoot 'target\release'
    foreach ($c in @($candA, $candB)) {
        if ($c -and (Test-Path (Join-Path $c 'cc-switch-host.exe'))) { $ExeDir = $c; break }
    }
    if (-not $ExeDir) { throw "找不到 cc-switch-host.exe（已试 CARGO_TARGET_DIR=$ctd 与 $candB）；请传 -ExeDir" }
}
$exeSrc = Join-Path $ExeDir 'cc-switch-host.exe'
if (-not (Test-Path $exeSrc)) { throw "exe 不存在: $exeSrc" }

if (-not $PrismQmlDir) {
    # 经 cargo metadata 解析 prismqml 包的实际位置（不假设 registry 哈希目录名）：
    # crate manifest_path 所在目录下找 vendor/prismqml/PrismQML（发布包布局，
    # build.rs 同款优先规则）；manifest 目录本身含 qmldir 则是仓库检出布局，
    # 直接用之。前提：该项目已构建过一次（cargo 已把 crate 解到本地）。
    $cargoCmd = Get-Command cargo -ErrorAction SilentlyContinue
    if (-not $cargoCmd) {
        throw "PrismQmlDir 无法推导：PATH 里找不到 cargo。请传 -PrismQmlDir 或设 PRISM_QML_DIR（PrismQML 组件树源码目录）"
    }
    Push-Location $PSScriptRoot
    try {
        # 注意不能加 --no-deps：那只列工作区成员，prismqml 在依赖里不会出现在输出中。
        $metaRaw = & $cargoCmd.Source metadata --format-version 1 2>$null
    } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0 -or -not $metaRaw) {
        throw "cargo metadata 失败（退出码 $LASTEXITCODE，于 $PSScriptRoot）：需先成功构建一次让 crate 解到本地。也可传 -PrismQmlDir 或设 PRISM_QML_DIR"
    }
    $meta = $metaRaw | ConvertFrom-Json
    $pkgEntry = $meta.packages | Where-Object { $_.name -eq 'prismqml' } | Select-Object -First 1
    if (-not $pkgEntry) {
        throw "cargo metadata 输出里没有名为 prismqml 的包——检查 rust-host/Cargo.toml 依赖声明与 Cargo.lock 是否为 0.11.1"
    }
    $pkgRoot = Split-Path $pkgEntry.manifest_path -Parent
    $vendorGuess = Join-Path $pkgRoot 'vendor\prismqml\PrismQML'
    if ((Test-Path (Join-Path $vendorGuess 'qmldir')) -or
        (Test-Path (Join-Path $pkgRoot 'qmldir'))) {
        $PrismQmlDir = if (Test-Path (Join-Path $vendorGuess 'qmldir')) { $vendorGuess } else { $pkgRoot }
    }
    if (-not $PrismQmlDir -and $env:PRISM_QML_DIR -and (Test-Path (Join-Path $env:PRISM_QML_DIR 'qmldir'))) {
        $PrismQmlDir = $env:PRISM_QML_DIR
    }
    if (-not $PrismQmlDir) {
        throw "PrismQmlDir 无法推导：prismqml 包在 ``$($pkgEntry.manifest_path)``，其下既无 vendor\prismqml\PrismQML\qmldir 也无 qmldir；请传 -PrismQmlDir 或设 PRISM_QML_DIR"
    }
}
if (-not (Test-Path (Join-Path $PrismQmlDir 'qmldir'))) {
    throw "PrismQmlDir 无效（缺 qmldir）: $PrismQmlDir"
}

if (-not $ObjdumpPath) { $objdumpCmd = Get-Command objdump -ErrorAction SilentlyContinue }
else {
    if (-not (Test-Path $ObjdumpPath)) { throw "ObjdumpPath 不存在: $ObjdumpPath" }
    $objdumpCmd = [pscustomobject]@{ Source = $ObjdumpPath }
}
if (-not $objdumpCmd) {
    throw "objdump 不存在（PE 闭包解析需要）：传 -ObjdumpPath <objdump.exe 全路径>，或把 Qt/MSVC binutils 加入 PATH。PATH 当前查找结果：$(Get-Command objdump -ErrorAction SilentlyContinue)"
}

# ---- 派生路径 ----
$proj      = $ProjectRoot
$pkg       = Join-Path $proj "dist\cc-switch-prismqml-$Version"
$qmlHostSrc = Join-Path $proj 'rust-host\qml'          # 宿主壳源（项目树，2 个 .qml）
$shellFiles = @('smoke.qml', 'tray_panel_shell.qml')
foreach ($f in $shellFiles) {
    if (-not (Test-Path (Join-Path $qmlHostSrc $f))) { throw "宿主壳缺失: $qmlHostSrc\$f" }
}
$hostQmlDirPkg = Join-Path $pkg 'qmlhost\qml'

# ---- 并发安全临时区（每次运行独立子目录，不再用固定文件名互踩） ----
$runTag   = "pkg_$($Version -replace '[^A-Za-z0-9._-]', '_')_$([guid]::NewGuid().ToString('N').Substring(0,8))"
$tmp      = Join-Path $env:TEMP "ccswin\$runTag"
$scanOut  = Join-Path $tmp 'modules.json'
$scanErr  = Join-Path $tmp 'scan_err.txt'
$wdLog    = Join-Path $tmp 'wd.txt'
$stgQml   = Join-Path $tmp 'qmldir-scan'   # windeployqt --qmldir 的分析目标
New-Item -ItemType Directory -Path $stgQml -Force | Out-Null

Write-Output "== package.ps1 inputs"
Write-Output "  ProjectRoot =$proj"
Write-Output "  ExeDir      =$ExeDir"
Write-Output "  QtDir       =$QtDir"
Write-Output "  PrismQmlDir =$PrismQmlDir"
Write-Output "  HostQmlSrc  =$qmlHostSrc"
Write-Output "  Temp        =$tmp"

# 用 qmlimportscanner 扫描某 QML 目录树的 import 依赖，输出模块名列表
# （如 QtQuick.Effects）。JSON 形如 {"modules":[{"name":"..."}]}，逐条取 name。
# 注意：该 exe 直接进 PowerShell 管道会报 CantActivateDocumentInPipeline
# （实测），必须先落到文本再解析。
# 注意：PowerShell 5.1 里 function 内用 $args[0]/$args[1] 接参不可靠（实测为空），
# 必须用 param() 显式声明。JSON 形如 {"modules":[{"name":"..."}]}。
function ScanQmlModules {
    param([string]$Scanner, [string]$RootPath, [string]$OutFile, [string]$ErrFile)
    cmd /c "`"$Scanner`" -rootPath `"$RootPath`" > `"$OutFile`" 2>`"$ErrFile`""
    if ($LASTEXITCODE -ne 0) {
        throw "qmlimportscanner 失败 rc=$LASTEXITCODE rootPath=[$RootPath] stderr=$(Get-Content $ErrFile -Raw)"
    }
    $json = Get-Content -Raw $OutFile | ConvertFrom-Json
    # Windows PowerShell 5.1 实测两坑：①文件是纯数组时 $json 直接就是条目数组，
    # 没有 .modules 属性；②`$entries = if (...) {...} else {...}` 当分支内只有
    # 赋值语句（无输出）时，外层拿到 $null——probe 实测 entries 变成 265 个 null
    # 元素、哈希表塌缩成 1 个空键。改用「先统一展开、再按需解包」的直白写法
    # （独立 probe D/E 段验证通过，模块清单含 QtQuick.Effects）。
    $entries = @($json)
    if ($entries.Count -eq 1 -and $entries[0].modules) { $entries = @($entries[0].modules) }
    # 返回 name→type 哈希表：扫描器还列出 directory/javascript 条目
    # （如 "./_internal"），调用方只应处理 type=module 的项。
    $map = @{}
    foreach ($m in $entries) { $map[[string]$m.name] = [string]$m.type }
    return $map
}

# ---------------------------------------------------------------------------
# 调试版 DLL 清理与断言（指挥官 2026-12-27 批准；用户原话「去掉并重打」）
#
# 为什么需要：v0.1.0 实测包内有 76 个 *d.dll、合计 161.3 MB，占 dll 体积的 68.5%。
# 而 cc-switch.exe 的 PE 导入表 41 条**全是无 d 后缀**（Qt6Core/Gui/Qml/Quick/…），
# 反向扫全包：引用 d.dll 的 29 个文件全部是 d.dll 自己彼此互引 ⇒ 这些是纯死重。
# 来源不是 windeployqt 参数（:194 那条没有 --debug），而是 :207 起「整目录无条件
# 拷贝」＋ SDK bin 本身同时装着 release 与 debug 两套（实测 Qt6*d.dll 71 个）。
#
# 🔴 判据是「同目录存在同名 release 版才排除」，不是 `d\.dll$` 正则：后者会误伤
#   本身以 d 结尾的 release 库。例：Qt6Cored.dll 对 Qt6Core.dll ⇒ 排除；
#   qwindowsd.dll 对 qwindows.dll ⇒ 排除；若某库真名就叫 foot.dll ⇒ 保留。
# ---------------------------------------------------------------------------
function RemoveDebugDlls {
    param([string]$Root)
    $removed = 0
    $kept = @()
    Get-ChildItem -LiteralPath $Root -Filter *.dll -Recurse -File | ForEach-Object {
        # 只处理以 d.dll 结尾者；再要求"去掉尾部 d 后的名字在同目录真实存在"。
        if ($_.Name -notmatch '^(?<base>.+)d\.dll$') { return }
        $releaseName = $Matches['base'] + '.dll'
        $sibling = Join-Path $_.DirectoryName $releaseName
        if (-not (Test-Path -LiteralPath $sibling)) {
            $script:KeptDebugNoRelease += ($_.FullName.Substring($Root.Length + 1))
            return
        }
        Remove-Item -LiteralPath $_.FullName -Force
        $removed++
    }
    return $removed
}
$script:KeptDebugNoRelease = @()

# 依赖豁免表：键＝"<依赖方 dll 名(不含扩展名)>|<被依赖 dll 名>"，值＝豁免理由。
# ⚠ 必须是**一对**而非单个名字（指挥官明确："不要只按依赖名放行"）——同名库被
#   别的插件引用时仍应报缺失。当前四条全部是 Qt SQL 驱动插件对数据库厂商客户端库
#   的依赖，实测取证见 docs/PACKAGE.md §11.6（SDK 原件导入表首条即这些库，且
#   System32 均无 ⇒ 属既有缺口，非本轮去调试 DLL 所致）。
$script:DepExemptions = @{
    'qsqlibase|fbclient' = 'Firebird/InterBase 客户端库，由用户环境提供；本应用只用 SQLite'
    'qsqlpsql|libpq'     = 'PostgreSQL 客户端库，由用户环境提供；本应用只用 SQLite'
    'qsqlmimer|mimapi64' = 'Miracle IME 接口库，由用户环境提供；本应用只用 SQLite'
    'qsqloci|oci'        = 'Oracle 客户端库，由用户环境提供；本应用只用 SQLite'
}
$script:Exempted = New-Object System.Collections.Generic.HashSet[string]

# 导入闭包完整性（指挥官 2026-12-27 收紧版）：从包内每个 exe/dll 的 PE 导入表出发
# 做传递闭包。一个依赖算「缺失」的判据是三条**同时**成立：
#   ① 包内没有；② C:\Windows\System32 也没有；③ 不是 api-ms-win-* / ext-ms-*。
# 后两条是 Windows API Set 前缀——它们在 System32 下以目录形式存在、按文件名查不到，
# 属设计如此而非缺件，故显式豁免。
# 🔴 不再只追究 Qt6*：tls 插件依赖的 OpenSSL（libssl/libcrypto/…）等**非 Qt 第三方库**
#   也要能覆盖到——只筛 Qt6 会漏掉整类问题。
# VCRUNTIME*/MSVCP*/CONCRT* 若在 System32 找得到即放行，同时记进
# $script:VcRedistNeeded 清单（本机有所以不判失败，但干净机器需装 VCRedist）。
function TestImportClosure {
    param([string]$Root, [object]$Objdump)
    $script:VcRedistNeeded = New-Object System.Collections.Generic.HashSet[string]
    $present = @{}
    Get-ChildItem -LiteralPath $Root -Recurse -File | ForEach-Object {
        $present[$_.Name.ToLowerInvariant()] = $true
    }
    $sys32 = Join-Path $env:SystemRoot 'System32'
    $queue = New-Object System.Collections.Generic.Queue[string]
    Get-ChildItem -LiteralPath $Root -Recurse -File |
        Where-Object { $_.Extension -in '.dll', '.exe' } |
        ForEach-Object { $queue.Enqueue($_.FullName) }
    $seen = @{}
    $missing = New-Object System.Collections.Generic.HashSet[string]
    $guard = 0
    while ($queue.Count -gt 0 -and $guard -lt 3000) {
        $guard++
        $f = $queue.Dequeue()
        if ($seen.ContainsKey($f)) { continue }
        $seen[$f] = $true
        $imports = & $Objdump.Source -p $f 2>$null |
            Where-Object { $_ -match 'DLL Name:' } |
            ForEach-Object { ($_ -replace '.*DLL Name:\s*', '').Trim() }
        $owner = [System.IO.Path]::GetFileNameWithoutExtension($f).ToLowerInvariant()
        foreach ($imp in $imports) {
            if (-not $imp) { continue }
            $key = $imp.ToLowerInvariant()
            if ($present.ContainsKey($key)) { continue }                          # ①
            if ($key -like 'api-ms-win-*' -or $key -like 'ext-ms-*') { continue } # ③
            if (Test-Path -LiteralPath (Join-Path $sys32 $imp)) {                 # ②
                if ($key -like 'vcruntime*' -or $key -like 'msvcp*' -or
                    $key -like 'concrt*') {
                    [void]$script:VcRedistNeeded.Add($imp)
                }
                continue
            }
            # ---- 显式豁免（指挥官 2026-12-27 裁决，选项 b）----
            # 粒度是**一对**（依赖方插件 → 被依赖的库），不是只按依赖名放行：
            # 同一个 OCI.dll 若被别的、非数据库插件引用，仍须报缺失。
            # 理由统一：数据库厂商的客户端库，由用户环境自行安装提供；本应用只用
            # SQLite（包内 qsqlite.dll 自足，不依赖这四个驱动）。
            # ⚠ $key 带 .dll 后缀而表键不带 ⇒ 必须先剥掉扩展名再拼。首版就栽在这里：
            #   "qsqloci|oci.dll" 查不到表里的 "qsqloci|oci" ⇒ 四条豁免全部空转、
            #   EXEMPT_DEP=0 而 missing 仍是 4。用探针脚本 _scratch/probe-exempt.ps1
            #   复现确认后改的（不是猜）。
            $depBase = [System.IO.Path]::GetFileNameWithoutExtension($key)
            $exKey = "$owner|$depBase"
            if ($script:DepExemptions.ContainsKey($exKey)) {
                [void]$script:Exempted.Add($exKey + "  (" + $script:DepExemptions[$exKey] + ")")
                continue
            }
            [void]$missing.Add($imp)
        }
    }
    return @{ Missing = @($missing); Scanned = $seen.Count; Exempt = @($script:Exempted) }
}

Write-Output "== 清理并重建包目录 $pkg"
if (Test-Path $pkg) { Remove-Item $pkg -Recurse -Force }
New-Item -ItemType Directory -Path $pkg -Force | Out-Null
foreach ($sub in @('plugins','qml','qmlhost','data','shared\locales')) {
    New-Item -ItemType Directory -Path (Join-Path $pkg $sub) -Force | Out-Null
}

# 1) exe
Copy-Item $exeSrc (Join-Path $pkg 'cc-switch.exe')

# 2) Qt 运行库与插件。中文 UNC 路径会让 windeployqt 的拷贝/遍历中途截断
#    （实测目标显示为『<NAS 共享> 的上级盘符目录』即停），故一律在纯 ASCII 临时目录里
#    运行它，产出再整体拷进包。不用 --qmldir 之外还要补 PrismQML 树（见下）。
$workExe = Join-Path $tmp 'cc-switch.exe'
Copy-Item $exeSrc $workExe -Force
# --qmldir 必填：staging 跑通靠的是 PATH 上 Qt SDK DLL 的内建前缀指向 SDK qml；
# 包内自带 DLL 后前缀指向包自身，必须让 windeployqt 按 --qmldir 分析出的依赖
# 把所需 Qt 模块（QtQuick/Window、Controls 等）拷进 <exe>\qml\。不带它时 qml\
# 为空目录 ⇒ load_root 报「module "QtQuick.Window" is not installed」。
$stgQml = Join-Path $env:TEMP "ccswin_qmldir_$runTag"
New-Item -ItemType Directory -Path $stgQml -Force | Out-Null
Write-Output "== windeployqt → $tmp"
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
cmd /c "`"$sdkBin\windeployqt.exe`" --no-translations --no-opengl-sw --qmldir `"$stgQml`" `"$workExe`" > `"$wdLog`" 2>&1"
Get-Content $wdLog | Select-Object -Last 6 | ForEach-Object { Write-Output $_ }
$ErrorActionPreference = $prevEap

# windeployqt 把插件类型目录建在 **exe 同级**（platforms\styles\tls\…），不是
# plugins\ 下；这里把它们统一收进包内 plugins\<类型>\。
$pluginTypes = @('platforms','styles','imageformats','iconengines','tls','sqldrivers',
                 'generic','networkinformation','qmltooling','multimedia','positioners')
if (-not (Test-Path (Join-Path $tmp 'platforms\qwindows.dll'))) {
    throw "windeployqt 未产出 platforms 插件；见 $wdLog"
}

# DLL 上移到包根
Get-ChildItem $tmp -Filter *.dll -File | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $pkg $_.Name) -Force
}
foreach ($type in $pluginTypes) {
    $src = Join-Path $tmp $type
    if (Test-Path $src) {
        robocopy $src (Join-Path $pkg "plugins\$type") /E /NFL /NDL /NJH /NJS | Out-Null
    }
}
# windeployqt 还会在 exe 旁生成 qml\<Qt 模块>\（QtQuick/Controls/Layouts…的
# qmldir+插件）。staging 里这些由 PATH 上的 Qt SDK 提供，包里必须自带——
# 否则 load_root 报「module "QtQuick.Window" is not installed」。并入包内 qml\。
if (Test-Path (Join-Path $tmp 'qml')) {
    robocopy (Join-Path $tmp 'qml') (Join-Path $pkg 'qml') /E /NFL /NDL /NJH /NJS | Out-Null
    Write-Output ("ROBOCOPY qml-modules rc=$LASTEXITCODE dirs=" + ((Get-ChildItem (Join-Path $pkg 'qml') -Directory).Name -join ','))
} else {
    throw "windeployqt 未产出 qml 模块目录；见 $wdLog"
}
# windeployqt --qmldir 只扫指定 qml 树的 import；PrismQML 组件树自己还 import
# QtQuick.Effects 等模块（实测包内失败链最深一条即「module "QtQuick.Effects" is
# not installed」）。对 PrismQML 树再跑一次 qmlimportscanner，取其清单里尚未随
# windeployqt 拷入的 Qt 模块目录，从 SDK qml\ 补齐进包内 qml\。
$modulesType = ScanQmlModules -Scanner $scanner -RootPath $PrismQmlDir -OutFile $scanOut -ErrFile $scanErr
foreach ($mod in @($modulesType.Keys | Sort-Object)) {
    if ($modulesType[$mod] -ne 'module') { continue }
    # 不能因目标目录已存在就跳过：windeployqt 的拷贝会在包内留下**空壳**目录
    # （实测 qml\QtQuick\Effects 存在但为空 ⇒ 「module QtQuick.Effects is not
    # installed」照旧）。robocopy /E 本身幂等，无条件补齐。
    $dstType = Join-Path $pkg "qml\$($mod -replace '\.', '\')"
    $srcType = Join-Path $sdkQml ($mod -replace '\.', '\')
    if (Test-Path $srcType) {
        robocopy $srcType $dstType /E /NFL /NDL /NJH /NJS | Out-Null
        Write-Output "ROBOCOPY extra-module $mod rc=$LASTEXITCODE files=$((Get-ChildItem $dstType -Recurse -File).Count)"
    } else {
        Write-Output "MISSING_MODULE $mod (SDK 无此目录)"
    }
}
# windeployqt 只部署「被 import 到」的模块 DLL；扫描器补拷的模块（QtQuick.Controls/
# Dialogs/Effects/Layouts/Shapes…）其 plugin dll 依赖的同名 Qt6*.dll 不在包内
# （实测报「Cannot load library W:\qml\QtQuick\Effects\effectsplugin.dll:
# 找不到指定的模块」，缺 Qt6QuickEffects.dll）。对包内每个 qml plugin dll 解析
# PE 导入表，凡指向 SDK bin 的 Qt6/VCRUNTIME/MSVCP 依赖一律补进包根。
# （PE 解析用 ASCII 粗匹配即可满足本用途：只需找出 DLL 名是否存在于 SDK bin。）
# PE 导入表是**传递**的：A→B→C 时只扫包内现有 dll 的第一层会漏掉 C
# （实测 Qt6QuickDialogs2QuickImpl.dll → Qt6QuickDialogs2Utils.dll 一层不在
# 首层扫描范围 ⇒ qtquickdialogsplugin.dll 加载失败）。从包根全部 dll 出发做
# 迭代闭包：每解析出一个「缺且 SDK bin 有」的 dll 就拷进包根并继续解析它的导入。
# 只跟 Qt6* 依赖：VCRUNTIME/MSVCP/api-ms-win-* 属系统或 VC 运行库（干净机器
# 未必自带，见报告缺口），SDK bin 里也没有对应 Qt 版可拷。
$copiedBin = 0
$pending = New-Object System.Collections.Generic.Queue[string]
Get-ChildItem $pkg -Filter *.dll -Recurse | ForEach-Object { $pending.Enqueue($_.FullName) }
$guard = 0
while ($pending.Count -gt 0 -and $guard -lt 500) {
    $guard++
    $file = $pending.Dequeue()
    if (-not (Test-Path $file)) { continue }
    $imports = & $objdumpCmd.Source -p $file 2>$null |
        Where-Object { $_ -match 'DLL Name:' } |
        ForEach-Object { ($_ -replace '.*DLL Name:\s*', '').Trim() } |
        Where-Object { $_ -match '^Qt6' }
    foreach ($imp in $imports) {
        $dst = Join-Path $pkg $imp
        if (Test-Path $dst) { continue }                     # 已在包根
        $src = Join-Path $sdkBin $imp
        if (-not (Test-Path $src)) { continue }              # SDK 也没有（系统/VCRT）
        Copy-Item $src $dst -Force
        $copiedBin++
        Write-Output "BIN_DLL $imp"
        $pending.Enqueue($dst)                               # 继续解析新拷入 dll 的导入
    }
}
Write-Output "BIN_DLLS_COPIED=$copiedBin iterations=$guard"
# PrismQML 组件树：上游按 CMake install 规则把 prismqml/PrismQML **整目录**装进
# import 路径（cpp/CMakeLists.txt:591-607：249 个组件用相对 import 互引，故按
# 目录原样、不做 qt_add_qml_module 重构）。staging 靠 PATH 上 Qt SDK 的内建
# 前缀解析它；包内自带 DLL 后前缀指向包自身 ⇒ 必须把整棵树放进 <pkg>\qml\
# （即 CC_SWITCH_QML_ROOT 所在的 import 根）。$PrismQmlDir 在开头统一解析校验过。
robocopy $PrismQmlDir (Join-Path $pkg 'qml\PrismQML') /E `
    /XD __pycache__ /XF *.pyc /NFL /NDL /NJH /NJS | Out-Null
Write-Output ("ROBOCOPY PrismQML rc=$LASTEXITCODE files=" + (Get-ChildItem (Join-Path $pkg 'qml\PrismQML') -Recurse -File).Count)
Write-Output ("PLUGIN_DIRS=" + ((Get-ChildItem (Join-Path $pkg 'plugins') -Directory).Name -join ','))

# 3) QML 资源：项目 qml 树 + 宿主壳（仅 2 个 .qml，源=项目树 rust-host\qml\）
#    + locales（三者共同满足 I18n 的 ../../shared 相对解析与 exe 的
#    CC_SWITCH_QML_ROOT 约定）。
robocopy (Join-Path $proj 'qml') (Join-Path $pkg 'qml') /E /XD _scratch /NFL /NDL /NJH /NJS | Out-Null
Write-Output "ROBOCOPY qml rc=$LASTEXITCODE"
# theme-probe.qml：全仓零引用的陈旧探针，已从打包源排除——现在源本身就是
# 只含两个壳文件的项目树 rust-host\qml\（不再取暂存树，故无需 /XF 排除；
# 暂存树里那份 12-23 的 components/pages/shell/theme 陈旧副本随之不再进包）。
# exe 的运行期约定：项目 qml 树（App.qml…）与宿主壳（smoke/tray_panel_shell）
# 是**兄弟目录**（dev：<repo>\qml 与 <crate>\qml）。tray_panel_shell.qml 的
# `import "../../qml/tray"` 靠这层并列关系解析到 <pkg>\qml\tray——从自身目录
# 上跳两级。故包内保持同构兄弟布局：
#   <pkg>\qml\          ← 项目 qml 树（含 tray\）
#   <pkg>\qmlhost\qml\  ← 宿主壳（main.rs 经 CC_SWITCH_HOST_QML_DIR / exe 同级
#                          qmlhost\qml 推导定位；其 ../../qml/tray 落到
#                          <pkg>\qml\tray ✓，与 dev 完全一致）
# 不把壳文件并进项目 qml 树：那样少一层父目录，相对导入落空（实测
# 「"../../qml/tray": no such directory」）。不改写任何文件内容。
New-Item -ItemType Directory -Path $hostQmlDirPkg -Force | Out-Null
foreach ($f in $shellFiles) {
    Copy-Item (Join-Path $qmlHostSrc $f) (Join-Path $hostQmlDirPkg $f) -Force
}
Write-Output "== 宿主壳已就位于 qmlhost\qml\: $((Get-ChildItem $hostQmlDirPkg -Filter '*.qml' -File).Name -join ', ')"
$shellRelTarget = Join-Path $pkg 'qml\tray'
if (-not (Test-Path (Join-Path $shellRelTarget 'TrayPanel.qml'))) {
    throw "包内 tray 目录缺 TrayPanel.qml：$shellRelTarget"
}
# locales：robocopy 对本项目的中文 UNC 目标不稳定（实测 rc=16 空目标），
# 用 Copy-Item 逐文件拷（8 个 json，量小无性能顾虑）。
$locSrc = Join-Path $proj 'shared\locales\prismqml'
$locDst = Join-Path $pkg 'shared\locales\prismqml'
New-Item -ItemType Directory -Path $locDst -Force | Out-Null
Copy-Item (Join-Path $locSrc '*.json') $locDst -Force
Write-Output ("LOCALES=" + (Get-ChildItem $locDst -File).Count)
# 打包脚本自身随包分发（可复现性证据）
Copy-Item (Join-Path $PSScriptRoot 'package.ps1') (Join-Path $pkg 'package.ps1') -Force

# 4) VC 运行库随包（审计决策 2026-12-24）：dumpbin/objdump 已确认 exe 与各 Qt DLL
#    依赖 vcruntime140/vcruntime140_1/msvcp140(_1)。来源＝本机 Windows System32
#    （VC++ 2015-2022 redist 安装位置；VS BuildTools 的 VC\Redist\MSVC\<ver>\
#    \x64\Microsoft.VC143.CRT 为同源候选）。清单 MANIFEST.txt 注明。
$vcNames = @('vcruntime140.dll','vcruntime140_1.dll','msvcp140.dll')
foreach ($n in $vcNames) {
    $sysSrc = Join-Path $env:SystemRoot "System32\$n"
    if (-not (Test-Path $sysSrc)) { throw "系统缺 $n（应有 VC++ redist）: $sysSrc" }
    Copy-Item $sysSrc (Join-Path $pkg $n) -Force
}
Write-Output ("VC_RUNTIME=" + ($vcNames -join ','))

# 5) launcher：全部用 %~dp0 相对路径；数据落包内 data。
#    注释一律纯 ASCII（全局规则 8.2：.cmd = CRLF + ASCII）。此前用中文 rem
#    行时，cmd 在 GBK 码页下按字节错位切分，把注释尾部的 "…smQML" 当成命令执行
#    ⇒ stderr 冒出「'smQML' 不是内部或外部命令」。ASCII 注释彻底消除该错位。
$launcherLines = @(
    '@echo off',
    'setlocal',
    'set "PKG=%~dp0"',
    'set "PKG=%PKG:~0,-1%"',
    'set PATH=%PKG%;%PATH%',
    'set QT_PLUGIN_PATH=%PKG%\plugins',
    'set QT_QPA_PLATFORM_PLUGIN_PATH=%PKG%\plugins\platforms',
    'set PRISM_ARTIFACT_ROOT=%PKG%\data',
    'rem prism C++ resolveImportPath prefers PRISMQML_QML_DIR over the',
    'rem compile-time <PrismQML 仓库> path baked into the exe (Registry.cpp:84),',
    'rem so a released machine must be told the in-package qml root.',
    'set PRISMQML_QML_DIR=%PKG%\qml',
    'rem QML roots (see main.rs): project qml tree via CC_SWITCH_QML_ROOT,',
    'rem host shells (smoke/tray_panel_shell) via CC_SWITCH_HOST_QML_DIR.',
    'rem They stay sibling dirs so the shell relative import of ../../qml/tray',
    'rem resolves exactly as it does in the dev tree.',
    'rem CARGO_MANIFEST_DIR points at the build machine staging dir, which',
    'rem does not exist in the package, so set both explicitly here.',
    'set CC_SWITCH_QML_ROOT=%PKG%\qml',
    'set CC_SWITCH_HOST_QML_DIR=%PKG%\qmlhost\qml',
    '"%PKG%\cc-switch.exe" %*',
    'exit /b %ERRORLEVEL%'
)
[System.IO.File]::WriteAllLines((Join-Path $pkg 'run.cmd'), $launcherLines)

# 6) 资源清单（审计要求：VC 运行库注明来源；记录 exe/QML 源哈希供溯源）。
#    来源路径写实际参数值而非固定盘符字面量（换构建机不说谎）。
$exeSha = (Get-FileHash (Join-Path $pkg 'cc-switch.exe') -Algorithm SHA256).Hash
$manifest = @"
CC Switch PrismQML portable package $Version
Generated: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') by rust-host/package.ps1
Inputs: ExeDir=$ExeDir  QtDir=$QtDir  PrismQmlDir=$PrismQmlDir

Components:
  cc-switch.exe            MD5=$( (Get-FileHash (Join-Path $pkg 'cc-switch.exe') -Algorithm MD5).Hash )
                           SHA256=$exeSha
  qml\                     project qml tree + PrismQML component tree (from $PrismQmlDir read-only copy)
                            + Qt QML modules (windeployqt/qmlimportscanner fill from $QtDir SDK)
  qmlhost\qml\             host shells (smoke.qml, tray_panel_shell.qml), copied from
                            <ProjectRoot>\rust-host\qml\. Kept as a SIBLING of qml\ on purpose:
                            tray_panel_shell.qml imports "../../qml/tray", which resolves two
                            levels above its own directory, matching the dev tree layout
                            (<crate>\qml vs <repo>\qml). Do NOT merge these two files into
                            qml\ -- that loses one parent level and the relative import fails.
  plugins\, root *.dll     windeployqt ($QtDir) + transitive PE-import closure
  vcruntime140.dll         source: %SystemRoot%\System32 (VC++ 2015-2022 redistributable install)
  vcruntime140_1.dll       source: %SystemRoot%\System32 (same)
  msvcp140.dll             source: %SystemRoot%\System32 (same)
  shared\locales\prismqml  8 json files (I18n.qml resolves ../../shared relative to qml\theme)

Excluded on purpose:
  qml/theme-probe.qml      stale orphan probe, zero references repo-wide (source kept in
                            rust-host/qml; excluded from the package only)

NOT bundled (known gaps):
  - console subsystem kept as-is (interactive build; change = behavior change)
  - default data dir is upstream behavior (%USERPROFILE%\.cc-switch); use
    CC_SWITCH_TEST_HOME or PRISM_ARTIFACT_ROOT for isolated runs
"@
[System.IO.File]::WriteAllText((Join-Path $pkg 'MANIFEST.txt'), $manifest.Replace("`n","`r`n"))

# ---- 调试版 DLL 清理（三处都过滤：包根、plugins\、qml\ —— 本函数按 -Recurse
#      作用于整个包目录，一次覆盖三处；选"事后统一过滤"而不是改每条 robocopy，
#      理由见上方函数注释：robocopy /E 有 4 处、各自源目录构成不同，逐条加 /XF
#      要写四份且容易漏，而单点过滤只需一条判据、可独立验证。）----
Write-Output "== 清理调试版 DLL"
$dbgRemoved = RemoveDebugDlls -Root $pkg
Write-Output ("DEBUG_DLLS_REMOVED={0}" -f $dbgRemoved)
if ($script:KeptDebugNoRelease.Count -gt 0) {
    Write-Output ("DEBUG_KEPT_NO_RELEASE={0}" -f $script:KeptDebugNoRelease.Count)
    $script:KeptDebugNoRelease | ForEach-Object { Write-Output ("  kept: " + $_) }
}

# 断言①：包内 *d.dll 中「有同名 release 版」的个数必须为 0。
$orphanDebug = @(Get-ChildItem -LiteralPath $pkg -Filter *.dll -Recurse -File |
    Where-Object {
        $_.Name -match '^(?<b>.+)d\.dll$' -and
        (Test-Path -LiteralPath (Join-Path $_.DirectoryName ($Matches['b'] + '.dll')))
    })
Write-Output ("ASSERT_DEBUG_WITH_RELEASE={0}" -f $orphanDebug.Count)
if ($orphanDebug.Count -gt 0) {
    throw "断言①失败：仍有 {0} 个调试版 DLL 存在同名 release 版（应已被清理）" -f $orphanDebug.Count
}

# 断言②：导入闭包不得缺件——防"误删"的关键（删掉某个仍被引用的 d.dll 会在此暴露）。
$closure = TestImportClosure -Root $pkg -Objdump $objdumpCmd
Write-Output ("ASSERT_IMPORT_CLOSURE missing={0} scanned={1}" -f $closure.Missing.Count, $closure.Scanned)
# 豁免命中单列计数，不并进 missing（指挥官要求）。
Write-Output ("EXEMPT_DEP={0}" -f $closure.Exempt.Count)
foreach ($e in ($closure.Exempt | Sort-Object)) { Write-Output ("  exempt: " + $e) }
$vcList = @($script:VcRedistNeeded | Sort-Object)
Write-Output ("VC_REDIST_NEEDED={0}" -f $vcList.Count)
if ($vcList.Count -gt 0) {
    # 包对 VCRedist 的隐性依赖：本机 System32 有故放行；干净机器须先装 VCRedist。
    $vcList | ForEach-Object { Write-Output ("  vc-redist: " + $_) }
}
if ($closure.Missing.Count -gt 0) {
    $closure.Missing | Sort-Object | ForEach-Object { Write-Output ("  MISSING_DEP " + $_) }
    throw ("断言②失败：导入闭包缺 {0} 个依赖（判据见 TestImportClosure 注释）" -f $closure.Missing.Count)
}

Write-Output "== 包结构统计"
$files = Get-ChildItem $pkg -Recurse -File
Write-Output ("FILES={0}" -f $files.Count)
$size = ($files | Measure-Object Length -Sum).Sum
Write-Output ("SIZE_MB={0:N1}" -f ($size / 1MB))
Write-Output ("EXE_MD5={0}" -f (Get-FileHash (Join-Path $pkg 'cc-switch.exe') -Algorithm MD5).Hash)
Write-Output "PKG=$pkg"