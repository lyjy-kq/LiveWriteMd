<#
.SYNOPSIS
    启动 LiveWriteMD 的浏览器调试环境，并自动打开调试页。

.DESCRIPTION
    复用 scripts/dev-browser.mjs：
      - esbuild 监听 src/ 与 test/repro/browser.ts，保存后自动重编；
      - 在 127.0.0.1 提供静态服务器，浏览器刷新即可看到最新代码；
      - 用独立 profile 启动 Chrome / Edge，并自动打开 DevTools。

.PARAMETER Doc
    可选。要加载的 Markdown 文件，相对仓库根目录，例如：
    -Doc work/20-edu/研究进展汇报.md
    省略时使用调试页默认文档。

.PARAMETER Theme
    调试页主题，dark 或 light，默认 dark。

.PARAMETER Port
    调试服务器端口，默认 8740。

.PARAMETER NoOpen
    只启动服务器，不打开浏览器。适合脚本回归或手动选择浏览器。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\webdev.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\webdev.ps1 -Doc work/20-edu/研究进展汇报.md -Theme light
#>

[CmdletBinding()]
param(
    [string]$Doc = '',
    [ValidateSet('dark', 'light')]
    [string]$Theme = 'dark',
    [int]$Port = 8740,
    [switch]$NoOpen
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
    $docPath = $Doc
    if (-not [System.IO.Path]::IsPathRooted($docPath)) {
        $docPath = Join-Path $repoRoot $docPath
    }
    if (-not (Test-Path -LiteralPath $docPath -PathType Leaf)) {
        throw "要调试的文档不存在：$docPath"
    }
    $resolvedDoc = (Resolve-Path -LiteralPath $docPath).Path
    $rootWithTail = $repoRoot.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    if (-not $resolvedDoc.StartsWith($rootWithTail, [StringComparison]::OrdinalIgnoreCase) -and
        $resolvedDoc -ne $repoRoot) {
        throw "调试文档必须位于仓库内，浏览器服务器才能读取：$resolvedDoc"
    }
    $rootUri = New-Object System.Uri (($repoRoot.TrimEnd('\', '/') + '\'))
    $docUri = New-Object System.Uri $resolvedDoc
    $relativeDoc = [System.Uri]::UnescapeDataString(
        $rootUri.MakeRelativeUri($docUri).ToString()
    ).Replace('\', '/')
    $query += "doc=$([uri]::EscapeDataString($relativeDoc))"
}

$url = "${probeUrl}?$($query -join '&')"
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
Write-Host "  更换文档：重新运行并传 -Doc <仓库内路径>"
Write-Host "  关闭服务器：在任务管理器结束监听端口 $Port 的 node 进程。"
