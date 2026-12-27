# coding: utf-8
# cc-switch-prismqml rust-host 构建脚本（对齐 prism-host/build.ps1 模式）。
#
# 用法（UNC 路径下必须经 pwsh -ExecutionPolicy Bypass -File 调用）：
#   $env:PRISM_VCVARS64 = "<VS 安装目录>\VC\Auxiliary\Build\vcvars64.bat"
#   $env:QT_HOST_PATH   = "<Qt 目录>"          # 例：<盘>:\Qt\6.x\msvc2022_64
#   pwsh -NoProfile -ExecutionPolicy Bypass -File "<本目录>\build.ps1" [-Run]

param(
    [string]$VcVars = $env:PRISM_VCVARS64,
    [string]$QtHostPath = $env:QT_HOST_PATH,
    [int]$Jobs = 4,
    [switch]$Run
)

$ErrorActionPreference = 'Stop'

if (-not $VcVars) { throw 'PRISM_VCVARS64 is required (path to vcvars64.bat)' }
if (-not $QtHostPath) { throw 'QT_HOST_PATH is required (Qt MSVC SDK root)' }

$env:QMAKE = Join-Path $QtHostPath 'bin\qmake.exe'
$env:QT_HOST_PATH = $QtHostPath
# 限制内层 CMake 构建与 cargo 的并行度（内存闸门）。
$env:CMAKE_BUILD_PARALLEL_LEVEL = "$Jobs"

# 产物根固定在项目 .artifacts/，不污染 <PrismQML 仓库> 源码树。
$projectRoot = Split-Path -Parent $PSScriptRoot
$env:PRISM_ARTIFACT_ROOT = Join-Path $projectRoot '.artifacts'

$manifest = Join-Path $PSScriptRoot 'Cargo.toml'

# Release 与 prism 链接的 Qt 发布版库所用 /MD CRT 一致。
cmd.exe /d /c "call `"$VcVars`" >nul 2>&1 && cargo build --release -j $Jobs --manifest-path `"$manifest`""
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Run) {
    # 运行需要 Qt bin（DLL 搜索路径）与插件目录。
    $env:PATH = (Join-Path $QtHostPath 'bin') + ';' + $env:PATH
    $env:QT_PLUGIN_PATH = Join-Path $QtHostPath 'plugins'
    $exe = Join-Path $env:PRISM_ARTIFACT_ROOT 'rust-host\release\cc-switch-host.exe'
    Write-Host "== run $exe =="
    & $exe
    $code = $LASTEXITCODE
    Write-Host "== exit code $code =="
    exit $code
}
exit 0