[CmdletBinding()]
param(
    [switch]$SkipPortable,
    [string]$Package = 'release/GlassNews-Portable-0.1.2-x64.exe'
)

$ErrorActionPreference = 'Continue'
$env:ELECTRON_RUN_AS_NODE = $null
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$results = [System.Collections.Generic.List[object]]::new()

function Invoke-ManualCheck {
    param(
        [string]$Name,
        [string]$FilePath,
        [string[]]$Arguments = @()
    )
    Write-Output "=== $Name ==="
    & $FilePath @Arguments
    $code = $LASTEXITCODE
    $status = if ($code -eq 0) { 'PASS' } else { 'FAIL' }
    $results.Add([pscustomobject]@{ name = $Name; status = $status; exitCode = $code })
    Write-Output "$Name : $status (exit $code)"
}

Push-Location $root
try {
    Invoke-ManualCheck -Name 'desktop' -FilePath 'node' -Arguments @('scripts/verify-desktop-acceptance.mjs')
    Invoke-ManualCheck -Name 'r7' -FilePath 'node' -Arguments @('scripts/verify-r7-desktop.mjs')
    Invoke-ManualCheck -Name 'r9' -FilePath 'node' -Arguments @('scripts/verify-r9-desktop.mjs')
    Invoke-ManualCheck -Name 'r10' -FilePath 'node' -Arguments @('scripts/verify-r10-desktop.mjs')

    if ($SkipPortable) {
        $results.Add([pscustomobject]@{ name = 'r11-portable'; status = 'NOT_RUN'; exitCode = $null })
        Write-Output 'r11-portable : NOT_RUN (requested by -SkipPortable)'
    } elseif (Test-Path -LiteralPath $Package) {
        Write-Output '=== r11-portable ==='
        & pwsh.exe -NoProfile -File 'scripts/archive/verify-r11-portable.ps1' -Package $Package
        $code = $LASTEXITCODE
        $status = if ($code -eq 0) { 'PASS' } else { 'FAIL' }
        $results.Add([pscustomobject]@{ name = 'r11-portable'; status = $status; exitCode = $code })
        Write-Output "r11-portable : $status (exit $code)"
    } else {
        $results.Add([pscustomobject]@{ name = 'r11-portable'; status = 'NOT_RUN'; exitCode = $null })
        Write-Output "r11-portable : NOT_RUN (missing $Package)"
    }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Path 'artifacts/reports' -Force | Out-Null
$results | ConvertTo-Json | Set-Content -Encoding utf8 'artifacts/reports/r24-manual-report.json'
$failed = @($results | Where-Object { $_.status -eq 'FAIL' })
Write-Output ('R24 manual summary: ' + (($results | ForEach-Object { $_.name + '=' + $_.status }) -join ', '))
if ($failed.Count -gt 0) { exit 1 }
