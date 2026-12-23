#Requires -Version 5.1
param(
    [string]$ServerUrl = "",
    [string]$Nickname = "",
    [string]$Branch = "main"
)
$ErrorActionPreference = "Stop"

$pluginId   = "agy-token-board"
$repoZipUrl = "https://github.com/GCUSMS-AI-ProJect/agy-token-board/archive/refs/heads/$Branch.zip"
$targetDir  = Join-Path $env:USERPROFILE ".gemini\config\plugins\$pluginId"
$dataDir    = Join-Path $env:USERPROFILE ".gemini\antigravity\plugin_data\$pluginId"
$settingsPath = Join-Path $dataDir "settings.json"

$tempDir = $null
$sourceDir = $null

try {
    # 本地仓库/解压包安装 vs 远程一行命令安装
    if ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot "plugin.json"))) {
        $sourceDir = $PSScriptRoot
        Write-Host "[Token Board] 使用本地目录安装: $sourceDir" -ForegroundColor Cyan
    } else {
        Write-Host "[Token Board] 正在从 GitHub 下载安装包..." -ForegroundColor Cyan
        $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("agy-token-board-" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
        $zipPath = Join-Path $tempDir "repo.zip"
        Invoke-WebRequest -Uri $repoZipUrl -OutFile $zipPath -UseBasicParsing -TimeoutSec 60
        Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force
        $pj = Get-ChildItem -Path $tempDir -Recurse -Filter "plugin.json" -Depth 2 | Select-Object -First 1
        if (-not $pj) { throw "安装包中未找到 plugin.json" }
        $sourceDir = $pj.DirectoryName
    }

    $pluginsRoot = Split-Path -Parent $targetDir
    if (-not (Test-Path -LiteralPath $pluginsRoot)) {
        New-Item -ItemType Directory -Path $pluginsRoot -Force | Out-Null
    }
    if (Test-Path -LiteralPath $targetDir) {
        Remove-Item -LiteralPath $targetDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

    foreach ($entry in @("plugin.json", "package.json", "LICENSE", "README.md", "assets", "sidecars")) {
        $srcItem = Join-Path $sourceDir $entry
        if (Test-Path -LiteralPath $srcItem) {
            Copy-Item -LiteralPath $srcItem -Destination (Join-Path $targetDir $entry) -Recurse -Force
        }
    }

    # 若传入了预填参数，且用户尚未有 settings.json，则写入初始配置（默认仍保持 syncEnabled=false，由用户确认后开启）
    if ($ServerUrl -or $Nickname) {
        if (-not (Test-Path -LiteralPath $dataDir)) {
            New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
        }
        $cfg = [ordered]@{
            syncEnabled   = $false
            serverUrl     = $ServerUrl.Trim().TrimEnd("/")
            userId        = [guid]::NewGuid().ToString()
            nickname      = if ($Nickname) { $Nickname.Trim() } else { $env:COMPUTERNAME }
            deviceId      = $env:COMPUTERNAME
            lastSyncAt    = $null
            lastSyncError = ""
            lastAccepted  = 0
        }
        if (Test-Path -LiteralPath $settingsPath) {
            try {
                $existing = Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
                if ($ServerUrl) { $existing.serverUrl = $ServerUrl.Trim().TrimEnd("/") }
                if ($Nickname)  { $existing.nickname  = $Nickname.Trim() }
                $cfg = $existing
            } catch {}
        }
        $json = $cfg | ConvertTo-Json -Depth 4
        [System.IO.File]::WriteAllText($settingsPath, $json, [System.Text.UTF8Encoding]::new($false))
    }

    $manifest = Get-Content -LiteralPath (Join-Path $targetDir "plugin.json") -Raw | ConvertFrom-Json
    Write-Host ""
    Write-Host "[成功] Token Board v$($manifest.version) 已安装到：" -ForegroundColor Green
    Write-Host "       $targetDir"
    Write-Host ""
    Write-Host "下一步：重启 Antigravity 或在 Plugins 页面启用 Token Board，即可在右侧栏打开面板。" -ForegroundColor Yellow
} finally {
    if ($tempDir -and (Test-Path -LiteralPath $tempDir)) {
        Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}