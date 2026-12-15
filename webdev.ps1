<#
.SYNOPSIS
    启动 LiveWriteMD 的浏览器调试环境，并自动打开调试页。

.DESCRIPTION
    复用 scripts/dev-browser.mjs：
      - 启动时选择要调试的 Markdown，并记住上次选择；
      - 仓库外文稿通过 .vscode/webdev-doc 临时链接接入，相对图片可用；
      - esbuild 监听 src/ 与 test/repro/browser.ts，保存后自动重编；
      - 在 127.0.0.1 提供静态服务器，浏览器刷新即可看到最新代码；
      - 用独立 profile 启动 Chrome / Edge，并自动打开 DevTools。

.PARAMETER Doc
    可选。要加载的 Markdown 文件，可以是绝对路径，也可以是相对仓库根目录
    的路径。例如：
    -Doc C:\Users\pc\Desktop\code\work\20-edu\研究进展汇报.md
    省略时会弹出文件选择框，并记住上次选择的文件。

.PARAMETER NoPick
    不弹出文件选择框。省略 -Doc 时直接使用上次选择或默认文档，
    适合脚本、任务和自动化调用。

.PARAMETER Theme
    调试页主题，dark 或 light，默认 dark。

.PARAMETER Port
    调试服务器端口，默认 8740。

.PARAMETER NoOpen
    只启动服务器，不打开浏览器。适合脚本回归或手动选择浏览器。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\webdev.ps1
    启动后先选择要调试的 Markdown 文件，再打开浏览器。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\webdev.ps1 -Doc C:\Users\pc\Desktop\code\work\20-edu\研究进展汇报.md -Theme light
    跳过选择，直接打开指定文件。
#>

[CmdletBinding()]
param(
    [string]$Doc = '',
    [ValidateSet('dark', 'light')]
    [string]$Theme = 'dark',
    [int]$Port = 8740,
    [switch]$NoOpen,
    [switch]$NoPick
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    # 输出被重定向时部分宿主不支持设置 Console，不影响调试服务。
}

$repoRoot = $PSScriptRoot
$packageJson = Join-Path $repoRoot 'package.json'
$serverScript = Join-Path $repoRoot 'scripts\dev-browser.mjs'
$profileDir = Join-Path $repoRoot '.vscode\.chrome-dev-profile'
$probeUrl = "http://127.0.0.1:$Port/test/repro/browser.html"
$lastDocFile = Join-Path $repoRoot '.vscode\webdev-last-doc.txt'
$docLink = Join-Path $repoRoot '.vscode\webdev-doc'
$defaultDebugFolder = 'C:\Users\pc\Desktop\code\work'
$defaultDoc = Join-Path $repoRoot 'test\全能测试.md'

if (-not (Test-Path -LiteralPath $packageJson)) {
    throw "没找到 package.json，请把 webdev.ps1 放在仓库根目录：$repoRoot"
}
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules'))) {
    throw "还没安装依赖。先在仓库根目录执行：npm install"
}
if (-not (Test-Path -LiteralPath $serverScript)) {
    throw "没找到浏览器调试服务器：$serverScript"
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "没找到 Node.js，请先安装 Node 并加入 PATH。"
}

# =============================================================================
# 调试文档选择
# =============================================================================

# 读取上次成功打开的文件。文件被移动或删除时返回空串，避免拿旧路径报错。
function Get-LastDebugDocument {
    if (-not (Test-Path -LiteralPath $lastDocFile -PathType Leaf)) { return '' }
    # 兼容 Windows PowerShell 5.1：默认按 ANSI 读取会把中文路径读成乱码，
    # 后面 Test-Path 就会误判文件不存在，于是退回默认文档。
    $saved = (Get-Content -LiteralPath $lastDocFile -Raw -Encoding UTF8 `
        -ErrorAction SilentlyContinue).Trim()
    if ($saved -and (Test-Path -LiteralPath $saved -PathType Leaf)) { return $saved }
    return ''
}

# 保存本次选择，下一次启动时作为选择框的初始位置。
function Save-LastDebugDocument {
    param([Parameter(Mandatory)][string]$Path)
    $parent = Split-Path -Parent $lastDocFile
    if (-not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    [System.IO.File]::WriteAllText(
        $lastDocFile,
        $Path,
        (New-Object System.Text.UTF8Encoding($false))
    )
}

# 把用户输入或对话框选择统一转成绝对路径，并给出可读的失败提示。
function Resolve-DebugDocument {
    param([Parameter(Mandatory)][string]$Path)
    $value = $Path.Trim().Trim('"').Trim("'")
    $value = [Environment]::ExpandEnvironmentVariables($value)
    if (-not [System.IO.Path]::IsPathRooted($value)) {
        $value = Join-Path $repoRoot $value
    }
    if (-not (Test-Path -LiteralPath $value -PathType Leaf)) {
        throw "要调试的文档不存在：$value"
    }
    return (Resolve-Path -LiteralPath $value).Path
}

# 文件对话框不可用时的兜底：列出最近修改的 Markdown，允许输入编号或路径。
function Read-DebugDocumentFromConsole {
    param([string]$InitialPath)

    if ([Console]::IsInputRedirected) { return $null }

    $seen = @{}
    $candidates = New-Object System.Collections.Generic.List[string]
    $addCandidate = {
        param([string]$Path)
        if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
        $full = (Resolve-Path -LiteralPath $Path).Path
        $key = $full.ToLowerInvariant()
        if (-not $seen.ContainsKey($key)) {
            $seen[$key] = $true
            $candidates.Add($full)
        }
    }

    if ($InitialPath) { & $addCandidate $InitialPath }
    if (Test-Path -LiteralPath $defaultDebugFolder) {
        Get-ChildItem -LiteralPath $defaultDebugFolder -Filter '*.md' -File -Recurse -Depth 2 `
            -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            Select-Object -First 24 |
            ForEach-Object { & $addCandidate $_.FullName }
    }
    Get-ChildItem -LiteralPath (Join-Path $repoRoot 'test') -Filter '*.md' -File `
        -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 8 |
        ForEach-Object { & $addCandidate $_.FullName }

    Write-Host ""
    Write-Host "选择要调试的 Markdown 文件" -ForegroundColor Cyan
    for ($i = 0; $i -lt $candidates.Count; $i += 1) {
        Write-Host ("  {0,2}. {1}" -f ($i + 1), $candidates[$i])
    }
    Write-Host "   0. 手动输入完整路径"

    while ($true) {
        $answer = (Read-Host "输入编号或路径（直接回车使用上次文件）").Trim()
        if (-not $answer) {
            if ($InitialPath) { return $InitialPath }
            return $null
        }
        if ($answer -eq '0') {
            $manual = (Read-Host "Markdown 文件完整路径").Trim()
            if ($manual) { return (Resolve-DebugDocument -Path $manual) }
            continue
        }
        $number = 0
        if ([int]::TryParse($answer, [ref]$number) -and
            $number -ge 1 -and $number -le $candidates.Count) {
            return $candidates[$number - 1]
        }
        try {
            return (Resolve-DebugDocument -Path $answer)
        } catch {
            Write-Host $_.Exception.Message -ForegroundColor Yellow
        }
    }
}

# 默认弹出 Windows 文件选择框；PowerShell 宿主不支持 WinForms 时退回命令行菜单。
function Select-DebugDocument {
    param([string]$InitialPath)

    $initialDir = $repoRoot
    if ($InitialPath -and (Test-Path -LiteralPath (Split-Path -Parent $InitialPath))) {
        $initialDir = Split-Path -Parent $InitialPath
    } elseif (Test-Path -LiteralPath $defaultDebugFolder) {
        $initialDir = $defaultDebugFolder
    }

    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
        $dialog = New-Object System.Windows.Forms.OpenFileDialog
        $dialog.Title = '选择要调试的 Markdown 文件'
        $dialog.Filter = 'Markdown (*.md;*.markdown)|*.md;*.markdown|所有文件 (*.*)|*.*'
        $dialog.FilterIndex = 1
        $dialog.InitialDirectory = $initialDir
        $dialog.CheckFileExists = $true
        $dialog.Multiselect = $false
        $dialog.RestoreDirectory = $true
        if ($InitialPath) { $dialog.FileName = $InitialPath }
        $result = $dialog.ShowDialog()
        if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
            return $dialog.FileName
        }
        # 明确点了取消：不再弹命令行菜单。
        return ''
    } catch {
        Write-Host "文件选择框不可用，改用命令行选择：$($_.Exception.Message)" -ForegroundColor Yellow
        return (Read-DebugDocumentFromConsole -InitialPath $InitialPath)
    }
}

# 仓库外的文档通过 .vscode\webdev-doc 链接接入静态服务器，
# 相对图片、附件和同目录文档因此仍能按原路径加载。
function Set-DebugDocumentLink {
    param([Parameter(Mandatory)][string]$TargetDirectory)

    if (Test-Path -LiteralPath $docLink) {
        $item = Get-Item -LiteralPath $docLink -Force
        if (-not ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
            throw "临时链接路径已被普通文件夹占用，请先移走：$docLink"
        }
        # PowerShell 5.1 的 Remove-Item 对 Junction 会抛 NullReferenceException，
        # 用 .NET API 只删除重解析点本身。
        [System.IO.Directory]::Delete($docLink, $false)
    }
    New-Item -ItemType Junction -Path $docLink -Target $TargetDirectory | Out-Null
}

# 切回仓库内文档时清掉上次的外部目录链接，避免留下失效路径。
function Clear-DebugDocumentLink {
    if (-not (Test-Path -LiteralPath $docLink)) { return }
    $item = Get-Item -LiteralPath $docLink -Force
    if ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
        [System.IO.Directory]::Delete($docLink, $false)
    }
}

# 未指定 -Doc 时先把文件选好，再启动服务器和浏览器。
if (-not $Doc -and -not $NoPick) {
    $lastDoc = Get-LastDebugDocument
    $picked = Select-DebugDocument -InitialPath $lastDoc
    if ($picked -eq '') {
        Write-Host "已取消选择，未启动调试环境。" -ForegroundColor Yellow
        exit 0
    }
    if ($picked) { $Doc = $picked }
}

# -NoPick 用于脚本和任务：沿用上次选择，没有记录时退回仓库内示例文档。
if (-not $Doc -and $NoPick) {
    $Doc = Get-LastDebugDocument
    if (-not $Doc) { $Doc = $defaultDoc }
}

if ($Doc) {
    $Doc = Resolve-DebugDocument -Path $Doc
    Save-LastDebugDocument -Path $Doc
}

# 快速判断服务是否已经可用。端口被旧实例占用时直接复用它的 watch 服务。
$serverReady = $false
try {
    $response = Invoke-WebRequest -Uri $probeUrl -UseBasicParsing -TimeoutSec 1
    $serverReady = $response.StatusCode -eq 200
} catch {
    $serverReady = $false
}

$serverProcess = $null
$outLog = Join-Path $env:TEMP 'livewritemd-webdev.out.log'
$errLog = Join-Path $env:TEMP 'livewritemd-webdev.err.log'

if (-not $serverReady) {
    Write-Host "==> 启动浏览器调试服务器（node scripts/dev-browser.mjs）" -ForegroundColor Cyan
    $node = (Get-Command node).Source
    $serverProcess = Start-Process `
        -FilePath $node `
        -ArgumentList @($serverScript) `
        -WorkingDirectory $repoRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $outLog `
        -RedirectStandardError $errLog `
        -PassThru

    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline) {
        if ($serverProcess.HasExited) {
            $details = @()
            if (Test-Path -LiteralPath $errLog) {
                $details += (Get-Content -LiteralPath $errLog -Raw -ErrorAction SilentlyContinue)
            }
            if (Test-Path -LiteralPath $outLog) {
                $details += (Get-Content -LiteralPath $outLog -Raw -ErrorAction SilentlyContinue)
            }
            throw ("调试服务器提前退出。`n" + (($details | Where-Object { $_ }) -join "`n"))
        }
        try {
            $response = Invoke-WebRequest -Uri $probeUrl -UseBasicParsing -TimeoutSec 1
            if ($response.StatusCode -eq 200) {
                $serverReady = $true
                break
            }
        } catch {
            # 构建和监听尚未完成，继续轮询。
        }
        Start-Sleep -Milliseconds 300
    }
}

if (-not $serverReady) {
    throw "等待浏览器调试服务器超时：$probeUrl`n查看日志：$errLog"
}

Write-Host "==> 调试服务器就绪：http://127.0.0.1:$Port/" -ForegroundColor Green
if ($serverProcess -and -not $serverProcess.HasExited) {
    Write-Host "    服务进程 PID：$($serverProcess.Id)（关闭终端后仍会继续监听）" -ForegroundColor DarkGray
} else {
    Write-Host "    复用已有调试服务器" -ForegroundColor DarkGray
}

$query = @("theme=$Theme")
if ($Doc) {
    $resolvedDoc = $Doc
    $rootWithTail = $repoRoot.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    if ($resolvedDoc.StartsWith($rootWithTail, [StringComparison]::OrdinalIgnoreCase)) {
        # 仓库内文档直接按仓库相对路径加载。
        $rootUri = New-Object System.Uri (($repoRoot.TrimEnd('\', '/') + '\'))
        $docUri = New-Object System.Uri $resolvedDoc
        $relativeDoc = [System.Uri]::UnescapeDataString(
            $rootUri.MakeRelativeUri($docUri).ToString()
        ).Replace('\', '/')
        Clear-DebugDocumentLink
    } else {
        # 仓库外文档：把所在目录链接到静态服务器下，相对图片和附件随之可用。
        $docDirectory = Split-Path -Parent $resolvedDoc
        Set-DebugDocumentLink -TargetDirectory $docDirectory
        $relativeDoc = '.vscode/webdev-doc/' + (Split-Path -Leaf $resolvedDoc)
        Write-Host "==> 外部文档目录已接入调试服务器：$docDirectory" -ForegroundColor DarkGray
    }
    $encodedDoc = ($relativeDoc.Split('/') | ForEach-Object {
        [uri]::EscapeDataString($_)
    }) -join '/'
    $query += "doc=$encodedDoc"
}

$url = "${probeUrl}?$($query -join '&')"
if ($Doc) {
    Write-Host "==> 调试文档：$Doc" -ForegroundColor Cyan
}
Write-Host "==> 调试页：$url" -ForegroundColor Cyan

if ($NoOpen) {
    Write-Host "按 -NoOpen 跳过浏览器启动。" -ForegroundColor Yellow
    exit 0
}

function Find-DebugBrowser {
    if ($env:LIVEWRITEMD_BROWSER_PATH -and
        (Test-Path -LiteralPath $env:LIVEWRITEMD_BROWSER_PATH)) {
        return $env:LIVEWRITEMD_BROWSER_PATH
    }
    $candidates = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            return $candidate
        }
    }
    return $null
}

$browser = Find-DebugBrowser
if (-not $browser) {
    throw "没找到 Chrome、Edge 或 Chromium。可以通过 LIVEWRITEMD_BROWSER_PATH 指定浏览器路径。"
}

New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
Write-Host "==> 打开浏览器与 DevTools：$browser" -ForegroundColor Cyan

# 不设置 WindowStyle Hidden：这是用户要操作的可见调试窗口。
Start-Process `
    -FilePath $browser `
    -ArgumentList @(
        '--new-window',
        '--auto-open-devtools-for-tabs',
        '--window-size=1500,1000',
        '--no-first-run',
        '--no-default-browser-check',
        "--user-data-dir=$profileDir",
        $url
    ) | Out-Null

Write-Host ""
Write-Host "浏览器调试已启动。" -ForegroundColor Green
Write-Host "  修改源码后浏览器会自动重编，刷新页面即可看到结果。"
Write-Host "  更换文档：重新运行脚本，按提示选择；或用 -Doc 直接指定路径。"
Write-Host "  关闭服务器：在任务管理器结束监听端口 $Port 的 node 进程。"
