#Requires -Version 5.1
param(
    [switch]$PurgeData
)
$ErrorActionPreference = "Stop"

$pluginId  = "agy-token-board"
$targetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\$pluginId"
$dataDir   = Join-Path $env:USERPROFILE ".gemini\antigravity\plugin_data\$pluginId"

if (Test-Path -LiteralPath $targetDir) {
    Remove-Item -LiteralPath $targetDir -Recurse -Force
    Write-Host "[已卸载] $targetDir" -ForegroundColor Green
} else {
    Write-Host "[提示] 未找到插件目录: $targetDir" -ForegroundColor Yellow
}

if ($PurgeData -and (Test-Path -LiteralPath $dataDir)) {
    Remove-Item -LiteralPath $dataDir -Recurse -Force
    Write-Host "[已清理数据] $dataDir" -ForegroundColor Green
} elseif (Test-Path -LiteralPath $dataDir) {
    Write-Host "[保留设置] $dataDir（如需一并删除请加 -PurgeData）"
}