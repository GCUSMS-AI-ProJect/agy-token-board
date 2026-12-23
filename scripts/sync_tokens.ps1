param(
    [string]$Endpoint = "http://192.168.1.100:8080/api/report",
    [string]$UserId = "local-owner",
    [string]$Nickname = $env:COMPUTERNAME,
    [string]$DeviceId = $env:COMPUTERNAME,
    [string]$BrainRoot = "C:\Users\Administrator\.gemini\antigravity\brain"
)

$seen = @{}
$agg = @{}

$convDirs = Get-ChildItem -LiteralPath $BrainRoot -Directory -ErrorAction SilentlyContinue
foreach ($dir in $convDirs) {
    $logsDir = Join-Path $dir.FullName ".system_generated\logs"
    $fullLog = Join-Path $logsDir "transcript_full.jsonl"
    $compactLog = Join-Path $logsDir "transcript.jsonl"
    $logFile = if (Test-Path -LiteralPath $fullLog) { $fullLog } elseif (Test-Path -LiteralPath $compactLog) { $compactLog } else { continue }

    $convId = $dir.Name
    $sr = New-Object System.IO.StreamReader($logFile, [System.Text.Encoding]::UTF8)
    try {
        while (($line = $sr.ReadLine()) -ne $null) {
            if ($line.IndexOf('"input_tokens"') -lt 0 -and $line.IndexOf('"cache_read_tokens"') -lt 0 -and $line.IndexOf('"output_tokens"') -lt 0) {
                continue
            }
            try {
                $obj = $line | ConvertFrom-Json
            } catch {
                continue
            }
            $inp = [int64]($obj.input_tokens)
            $cache = [int64]($obj.cache_read_tokens)
            $out = [int64]($obj.output_tokens)
            if (($inp + $cache + $out) -le 0) { continue }

            $stepKey = "$convId|$($obj.step_index)"
            if ($seen.ContainsKey($stepKey)) { continue }
            $seen[$stepKey] = $true

            $day = if ($obj.created_at -and ([string]$obj.created_at).Length -ge 10) { ([string]$obj.created_at).Substring(0, 10) } else { (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd") }
            $model = if ($obj.model) { [string]$obj.model } else { "unknown" }

            $key = "$day|$model"
            if (-not $agg.ContainsKey($key)) {
                $agg[$key] = [ordered]@{
                    userId = $UserId
                    nickname = $Nickname
                    deviceId = $DeviceId
                    day = $day
                    model = $model
                    inputTokens = [int64]0
                    cacheReadTokens = [int64]0
                    outputTokens = [int64]0
                    turns = [int64]0
                }
            }
            $agg[$key].inputTokens += $inp
            $agg[$key].cacheReadTokens += $cache
            $agg[$key].outputTokens += $out
            $agg[$key].turns += 1
        }
    } finally {
        $sr.Close()
    }
}

$items = @($agg.Values)
Write-Output ("Parsed {0} unique model steps across {1} (day, model) buckets." -f $seen.Count, $items.Count)

if ($items.Count -eq 0) {
    Write-Output "No token entries found."
    exit 0
}

$payload = @{ items = $items } | ConvertTo-Json -Depth 4 -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
$resp = Invoke-RestMethod -Method Post -Uri $Endpoint -ContentType "application/json; charset=utf-8" -Body $bytes -TimeoutSec 15
Write-Output ("Upload result: ok={0}, accepted={1}" -f $resp.ok, $resp.accepted)