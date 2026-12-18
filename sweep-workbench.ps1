[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$warnings = [System.Collections.Generic.List[string]]::new()
$root = $PSScriptRoot

function Invoke-Check {
    param(
        [string]$Name,
        [string]$FilePath,
        [string[]]$Arguments = @()
    )
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        $script:warnings.Add("$Name 未通过")
    }
}

Push-Location $root
try {
    Invoke-Check '红线覆盖校验' 'node' @('scripts/check-redline-coverage.mjs')
    Invoke-Check 'Markdown 相对链接校验' 'node' @('scripts/check-markdown-links.mjs')

    $planFiles = @(Get-ChildItem -LiteralPath (Join-Path $root 'plans') -File | ForEach-Object { $_.Name })
    $unexpectedPlans = @($planFiles | Where-Object { $_ -notin @('SPEC.md', 'CURRENT.md') })
    if ($planFiles.Count -ne 2 -or $unexpectedPlans.Count -gt 0) {
        $warnings.Add("plans/ 顶层文件必须为 SPEC.md 与 CURRENT.md，实际：$($planFiles -join ', ')")
    }

    & git diff --quiet -- src/mobile/ src/components/liquid-glass/
    if ($LASTEXITCODE -ne 0) {
        $warnings.Add('src/mobile/ 或 src/components/liquid-glass/ 存在未暂存改动')
    }
    & git diff --cached --quiet -- src/mobile/ src/components/liquid-glass/
    if ($LASTEXITCODE -ne 0) {
        $warnings.Add('src/mobile/ 或 src/components/liquid-glass/ 存在已暂存改动')
    }

    $trackedSocialPreview = @(& git ls-files -- docs/assets/social-preview.miora)
    if ($trackedSocialPreview.Count -gt 0) {
        $warnings.Add('docs/assets/social-preview.miora 不应被纳入版本控制')
    }
} catch {
    $warnings.Add($_.Exception.Message)
} finally {
    Pop-Location
}

if ($warnings.Count -gt 0) {
    foreach ($warning in $warnings) {
        Write-Warning $warning
    }
    Write-Error "sweep-workbench: FAIL（$($warnings.Count) 条告警）"
    exit 1
}

Write-Output 'sweep-workbench: PASS（0 告警）'
