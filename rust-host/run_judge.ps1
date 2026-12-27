param([string]$Mode = '--route-smoke', [string]$QtDir = $env:QT_HOST_PATH,
      # judge 用的宿主 exe。取值顺序：-Exe 参数 → $env:JUDGE_EXE →
      # 下方候选列表（含 <项目根>\target\release）。原为写死的本机绝对
      # 路径＋候选列表两级，第一级含用户名故入库前移除（见 HANDOVER §0）。
      [string]$Exe = $env:JUDGE_EXE)
$ErrorActionPreference = 'Continue'
# ============================================================================
# route/tray-smoke 的**正式判定**入口（指挥官 2026-12-25「丁转正」）。
#
# 为什么判定在脚本而不在 exe 内：
#   exe 进程取不到标准错误句柄——GetStdHandle(STD_ERROR_HANDLE) 返回 -1、
#   GetLastError=6 (ERROR_INVALID_HANDLE)，从真 cmd 控制台启动同样如此 ⇒
#   丙方案（进程内自装 stderr 管道）无从生效，详见 rust-host/src/main.rs 的
#   install_stderr_tap 注释。于是改由本脚本用 ProcessStartInfo 捕获 stderr，
#   对**完整原文**套白名单后判定。
#
# 判定口径（三条都须为 0 才算通过，另加一条独立断言）：
#   (a) exe 输出里 reason ≠ error-severity 的 ERROR 行必须为 0
#       ——即 stack-visibility、加载失败、invoke-failed 这类**非乱码来源**的失败；
#   (b) 按 stderr 原文套白名单后的剩余失败必须为 0；
#   (c) exe 自己统计的结构化通道 Error severity(3) 条数必须为 0（见下）。
#   另有 (d) no-backend-calls 独立断言（全轮 QML→backend 命令数为 0 即失败）。
#   **本脚本的退出码就是判定结果。**
#
# 为什么必须有 (c)：结构化通道的 message/file 字段是**已确证**的编码损失，
# 不是"疑似乱码"（指挥官 2026-12-25 裁决采纳）。证据链（<PrismQML 仓库> 只读，未改）：
#   · C++ 侧 shim_observability.cpp:105-107 声明回调签名为
#     void(*)(int, const QString&, const QString&, const QString&,
#             const QString&, int, const QString&)，:110-116 dispatchObsMessage
#     逐个传 **QString 引用**；
#   · Rust 侧 observability.rs:349-357 把同一批参数声明为 *const c_char，
#     :365-371 用 CStr::from_ptr(...).to_string_lossy() 读取。
#   QString 底层缓冲是 UTF-16LE，ASCII 字符高位字节为 0x00 ⇒ CStr 在第一个
#   0x00 处截断 ⇒ 非 ASCII 部分丢失或成 U+FFFD/锟斤拷碎片。消息结构体定义见
#   cpp/include/prism/QmlObserver.h:21-29。
#   **信息在 trampoline 那一刻就丢了**，宿主拿到的 String 不可逆 ⇒ 「在宿主侧
#   按实际编码解码」这条路走不通（解码器看不到被截断的部分），可行的修法只有改
#   trampoline 本身，而它在 <PrismQML 仓库> 内（只读约束）。
#   ⇒ 裁决方案 3：**结构化通道只用来计数，定位一律走 stderr**。乱码不影响计数，
#   故让 exe 自己数一遍即可兜住「只走结构化通道、不经 prism logger 落 stderr」
#   的那部分错误——这类错误在 (b) 里完全不可见。
#
# 另注（影响对 file:line 缺失的理解）：本轮实测 auth 页 57 条 Warning 在两条
# 通道里分别报 file=:0 与 file=<unknown> line=0 ⇒ **这些告警自身就不带源位置**
# （Qt 的 QQmlVMEMetaObject 在这条路径上不填 QMessageLogContext）。所以即便解码
# 修好，它们也给不出 file:line；要定位到具体 QML 行需换手段。
#
# 编码：本文件必须是 UTF-8 **带 BOM**（项目 AGENTS.md §8.2）。Windows PowerShell 5.1
# 读无 BOM 文件时按 CP936 解码，会把反引号转义与中文注释里的引号吃掉——本轮实测踩中三次。
# 因此统一用 pwsh 7 运行（<临时目录>\run_judge.ps1 是对本脚本的 pwsh7 包装）。
#
# 计数只有一个来源：逐条判定的结果累加进 $verdicts，不再维护第二套聚合计数。
# ============================================================================

# Qt 路径解析（指挥官 2026-12-26 新单第 1 件）：与 package.ps1:38/56-58 同一约定——
# 先用 -QtDir 参数，没有就用 $env:QT_HOST_PATH，都没有 throw（报错文字照抄
# package.ps1:58）。此前 :51 写死 '<Qt 安装目录>'，换机器/换版本即断。
if (-not $QtDir) {
    $QtDir = "$env:QT_HOST_PATH"
    if (-not $QtDir) { throw 'QtDir 未提供：请传 -QtDir 或设环境变量 QT_HOST_PATH（同 build.ps1 约定）' }
}
$qt = $QtDir
$env:PATH = (Join-Path $qt 'bin') + ';' + $env:PATH
$env:QT_PLUGIN_PATH = Join-Path $qt 'plugins'
# PRISM_ARTIFACT_ROOT（指挥官 2026-12-26 裁决第 2 件）：先读同名环境变量；未设时
# 默认 <LOCALAPPDATA>\cc-switch-prismqml-build\.artifacts——该默认值来源＝构建暂存树
# 根目录（package.ps1:44-45 的 StagingTree 缺省同款推导），原写死 <用户名 home>\...
# 是把当前用户名硬编码进了脚本。
if (-not $env:PRISM_ARTIFACT_ROOT) {
    $env:PRISM_ARTIFACT_ROOT = Join-Path $env:LOCALAPPDATA 'cc-switch-prismqml-build\.artifacts'
}
# 无头运行（指挥官 2026-12-25 全员禁令）：不在用户桌面弹任何窗口。
# offscreen 平台下本判定链的四件套均已实测可跑（含 --tray-smoke）。
$env:QT_QPA_PLATFORM = 'offscreen'
# projectRoot（同裁决第 2 件）：照 package.ps1:30 写法单层上溯——本脚本位于
# <repo>\rust-host\，父目录即仓库根；原写死 '<项目根>\...' 换机器即断。
$projectRoot = Split-Path $PSScriptRoot -Parent
$env:CC_SWITCH_QML_ROOT = Join-Path $projectRoot 'qml'

# exe 定位顺序（与 QtDir 同一约定：参数 → 环境变量 → 探测）：
#   ① -Exe 显式指定；② $env:JUDGE_EXE；③ 候选列表逐项 Test-Path。
# 原先列表首项是写死的本机绝对路径（含用户名），公开后在别人机器上必然落空 ⇒
# 移除该级，只保留可从 $projectRoot 推导的那一项；要用别处的 exe 请传 -Exe。
$exeCandidates = @(
    # 发布位置：项目 target\release（原写死 'T:\release'，2026-12-26 指挥官裁决
    # T: 映射不再恢复，一律用绝对路径；此处从 $projectRoot 推导同 package.ps1:30
    # 的约定——脚本位于 <repo>\rust-host\，单层上溯即仓库根）。
    (Join-Path $projectRoot 'target\release\cc-switch-host.exe')
)
if ($Exe) {
    if (-not (Test-Path -LiteralPath $Exe)) {
        throw ("exe 不存在（-Exe/JUDGE_EXE 给的路径无效）：" + $Exe)
    }
    $exeCandidates = @($Exe) + $exeCandidates
}
$exe = $exeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exe) { Write-Output 'JUDGE_FAIL no-exe-found'; exit 3 }
Write-Output ("JUDGE_EXE=" + $exe)

# --- 跑 exe，捕获两路输出 -----------------------------------------------------
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe
$psi.Arguments = $Mode
$psi.RedirectStandardError = $true
$psi.RedirectStandardOutput = $true
$psi.UseShellExecute = $false
$process = [System.Diagnostics.Process]::Start($psi)
$errTask = $process.StandardError.ReadToEndAsync()
$outTask = $process.StandardOutput.ReadToEndAsync()
$null = $process.WaitForExit(180000)
$stderrRaw = $errTask.Result
$stdoutRaw = $outTask.Result
$exeExitCode = $process.ExitCode

# --- 剥 ANSI（用字符码构造模式：避免反引号转义在旧 PS 下的坑）------------------
$esc = [string][char]27
$ansiPattern = "$esc\[[0-9;]*[A-Za-z]"
function Remove-Ansi([string]$text) { return ($text -replace $ansiPattern, '') }
$stderr = Remove-Ansi $stderrRaw
$stdout = Remove-Ansi $stdoutRaw
# exe 的完整 stdout 落盘（排障用）：本脚本只把分类结果打到屏幕，exe 侧那些
# ROUTE_SMOKE … detail=… 的诊断行看不到，出问题时无法定位是哪一步断的。
# 2026-12-25 实测撞到：judge 轮 (a)=1 而直跑同一 exe 两轮都过，没有原文可比。
# 落点固定为脚本同目录的 run_judge-last-exe-output.txt（每轮覆盖）。
try {
    Set-Content -LiteralPath (Join-Path $PSScriptRoot 'run_judge-last-exe-output.txt') `
        -Value $stdout -Encoding UTF8
} catch { Write-Output ('WARN cannot dump exe stdout: ' + $_.Exception.Message) }
$splitPattern = "\r?\n"
$errLines = [System.Text.RegularExpressions.Regex]::Split($stderr, $splitPattern)
$outLines = [System.Text.RegularExpressions.Regex]::Split($stdout, $splitPattern)

# --- 豁免规则（与 main.rs 的 QML_WARNING_EXACT_EXEMPT / QML_WARNING_WHITELIST 同口径，
#     手工保持同步；两处都写了「对方在哪」的注释）-------------------------------
$exactExempt = @(
    'QQmlVMEMetaObject: Internal error - attempted to evaluate a function in an invalid context'
)
$whitelistPairs = @(
    @('ComboBoxCore.qml', 'line=145'),
    @('ComboBoxCore.qml', 'line=177')
)
$failingMarkers = @(
    'TypeError', 'ReferenceError', 'RangeError', 'is not a type', 'unavailable',
    'Failed to load', 'no such directory', 'Cannot load',
    'used before declaration', 'Property value set multiple times',
    # 指挥官 2026-12-25 复核补充：这两类也必须判失败，不得落到 warn-unclassified。
    # 实测反例：CliInstallSection.qml:99 原文以 "Error:" 开头（Cannot assign to
    # non-existent property），WARN 级别却未被任何现有标记命中。
    'Cannot assign to non-existent property',
    'Error:'
)

# --- 唯一计数源：逐条判定累加 -------------------------------------------------
$verdicts = New-Object System.Collections.ArrayList
foreach ($line in $errLines) {
    if ($line -notmatch '\[QML\]') { continue }
    if ($line -match '(INFO|DEBUG)\s') {
        [void]$verdicts.Add([pscustomobject]@{ Verdict = 'skip-info'; Text = $line })
        continue
    }
    $body = ($line -split ' \[QtContext\]')[0].Trim()
    foreach ($exact in $exactExempt) {
        if ($body.EndsWith($exact.Trim())) {
            [void]$verdicts.Add([pscustomobject]@{ Verdict = 'exempt-exact'; Text = $line })
            break
        }
    }
    if ($verdicts.Count -gt 0 -and $verdicts[-1].Verdict -eq 'exempt-exact') { continue }
    $whitelisted = $false
    foreach ($pair in $whitelistPairs) {
        if ($line.Contains($pair[0]) -and $line.Contains($pair[1])) { $whitelisted = $true; break }
    }
    if ($whitelisted) {
        [void]$verdicts.Add([pscustomobject]@{ Verdict = 'exempt-whitelist'; Text = $line })
        continue
    }
    if ($line -notmatch 'WARN\s') {
        [void]$verdicts.Add([pscustomobject]@{ Verdict = 'fail-error-severity'; Text = $line })
        continue
    }
    $hit = $failingMarkers | Where-Object { $line.Contains($_) } | Select-Object -First 1
    if ($hit) {
        [void]$verdicts.Add([pscustomobject]@{ Verdict = "fail-$hit"; Text = $line })
    } else {
        [void]$verdicts.Add([pscustomobject]@{ Verdict = 'warn-unclassified'; Text = $line })
    }
}

# --- 判据 (a)：exe 输出里 reason ≠ error-severity 的 ERROR 行 -------------------
# **排除 `PAGE=ALL` 的两条汇总行**（no-backend-calls / structured-error-severity）：
# 它们由判据 itself 产出、分别归 (c) 与独立判定，若留在 (a) 里会被重复计数
# （实测首轮 (a)=4 与 (c)=4 指同 4 条）。(a) 只管**逐页**的 reason。
$pageFailures = @()
foreach ($line in $outLines) {
    if ($line -match '^ROUTE_SMOKE (\S+) ERROR count=(\d+) reason=(\S+)') {
        if ($Matches[1] -eq 'ALL') { continue }
        $pageFailures += [pscustomobject]@{
            Page = $Matches[1]; Count = [int]$Matches[2]; Reason = $Matches[3]
        }
    }
}
$nonErrorSeverity = $pageFailures | Where-Object { $_.Reason -ne 'error-severity' }

# --- 汇总行（PAGE=ALL）单独取：no-backend-calls 归这条独立判定 ---------------
$allReasons = @()
foreach ($line in $outLines) {
    if ($line -match '^ROUTE_SMOKE ALL ERROR count=\d+ reason=(\S+)') {
        $allReasons += $Matches[1]
    }
}
$noBackendCalls = $allReasons -contains 'no-backend-calls'

# --- 判据 (c)：exe 自己统计的结构化通道 error-severity 条数（指挥官裁决 1）------
# 为什么 (b) 不够：QML 告警有两条通道——prism logger→CRT stderr 带完整原文，
# 结构化 listener 那一路的 message/file 经 UTF-16LE 当 CStr 读出后大半变
# U+FFFD 碎片。**只走结构化通道的错误在 stderr 捕获里完全没有对应行**，(b)
# 于是看不见它（实测：skills 页 1 条 error-severity，stderr 无对应行、(b)=0）。
# 乱码不影响计数 ⇒ 让 exe 自己数，这里只做读取与判定。不设白名单：
# ComboBoxCore 那两条豁免只作用于 Warning，本就不涉及 Error severity。
$structuredItems = @()
foreach ($line in $outLines) {
    if ($line -match '^ROUTE_SMOKE structured-error-severity ITEM (.*)$') {
        $structuredItems += $Matches[1]
    }
}
$structuredCountLine = $outLines |
    Where-Object { $_ -match '^ROUTE_SMOKE structured-error-severity count=(\d+)' } |
    Select-Object -First 1
$structuredCount = 0
if ($structuredCountLine -match 'count=(\d+)') { $structuredCount = [int]$Matches[1] }
# 两个来源不一致时以明细行数为准并在报告里点出来（防 exe 侧统计与打印脱节而无人察觉）。
$structuredMismatch = ($structuredCount -ne $structuredItems.Count)

# --- 报告 ---------------------------------------------------------------------
Write-Output ''
Write-Output '=== (a) exe page verdicts with reason != error-severity ==='
if ($nonErrorSeverity.Count -eq 0) { Write-Output '  (none)' }
foreach ($item in $nonErrorSeverity) {
    Write-Output ("  " + $item.Page + " count=" + $item.Count + " reason=" + $item.Reason)
}

Write-Output ''
Write-Output '=== (b) stderr classification, one verdict per line (single source of truth) ==='
foreach ($item in $verdicts) {
    $text = $item.Text
    if ($text.Length -gt 150) { $text = $text.Substring(0, 150) }
    Write-Output ("  [" + $item.Verdict + "] " + $text)
}
$stderrFailures = $verdicts | Where-Object { $_.Verdict -like 'fail-*' }

Write-Output ''
Write-Output '=== (c) structured-channel error-severity (exe-counted; invisible to (b)) ==='
if ($structuredItems.Count -eq 0) { Write-Output '  (none)' }
foreach ($item in $structuredItems) {
    $text = $item
    if ($text.Length -gt 180) { $text = $text.Substring(0, 180) }
    Write-Output ('  ' + $text)
}
if ($structuredMismatch) {
    Write-Output ('  !! count-mismatch: header=' + $structuredCount + ' items=' + $structuredItems.Count)
}

Write-Output ''
Write-Output ('EXE_EXITCODE=' + $exeExitCode)
Write-Output ('(a) NON-ERROR-SEVERITY-PAGE-FAILURES=' + $nonErrorSeverity.Count)
Write-Output ('(b) STDERR-FAILURES-AFTER-EXEMPTION=' + $stderrFailures.Count)
Write-Output ('    exempt-exact=' + (@($verdicts | Where-Object { $_.Verdict -eq 'exempt-exact' }).Count) +
               ' exempt-whitelist=' + (@($verdicts | Where-Object { $_.Verdict -eq 'exempt-whitelist' }).Count) +
               ' skip-info=' + (@($verdicts | Where-Object { $_.Verdict -eq 'skip-info' }).Count))
Write-Output ('(c) STRUCTURED-ERROR-SEVERITY=' + $structuredCount)
if ($noBackendCalls) { Write-Output '(d) NO-BACKEND-CALLS=TRIPPED (全轮 QML→backend 命令数为 0)' }

# --- 退出码即判定：(a)(b)(c) 全 0 且未触发 no-backend-calls -------------------
if ($nonErrorSeverity.Count -eq 0 -and $stderrFailures.Count -eq 0 -and
    $structuredCount -eq 0 -and -not $noBackendCalls) {
    Write-Output 'JUDGE_ALL_OK'
    exit 0
}
Write-Output 'JUDGE_FAIL'
exit 1