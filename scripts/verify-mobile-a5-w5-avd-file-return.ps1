# Desktop verification of one explicitly proven synthetic Android Settings export.
# This test-only closure never creates guest evidence or interacts with a device.
param(
 [Parameter(Mandatory)][string]$BuildCommit,
 [Parameter(Mandatory)][string]$FileFixtureRunId,
 [Parameter(Mandatory)][string]$OwnerSessionRunId,
 [Parameter(Mandatory)][string]$ExportSha256,
 [Parameter(Mandatory)][string]$AndroidReceiptSha256,
 [Parameter(Mandatory)][string]$FixtureIndexSha256,
 [Parameter(Mandatory)][string]$AppApkSha256,
 [Parameter(Mandatory)][string]$TestApkSha256
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$PlatformRoot='D:\GlassNews-mobile'
$commit=$BuildCommit;$fixtureRunId=$FileFixtureRunId;$ownerRunId=$OwnerSessionRunId
$exportSha=$ExportSha256;$androidReceiptDigest=$AndroidReceiptSha256;$indexSha=$FixtureIndexSha256
if($commit -cnotmatch '\A[0-9a-f]{40}\z' -or $AppApkSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or
  $TestApkSha256 -cnotmatch '\A[0-9a-f]{64}\z' -or $fixtureRunId -cnotmatch '\A[0-9a-f]{32}\z' -or $ownerRunId -cnotmatch '\A[0-9a-f]{32}\z' -or
  $fixtureRunId -ceq $ownerRunId -or $exportSha -cnotmatch '\A[0-9a-f]{64}\z' -or
  $androidReceiptDigest -cnotmatch '\A[0-9a-f]{64}\z' -or $indexSha -cnotmatch '\A[0-9a-f]{64}\z'){throw 'Explicit dedicated file handoff IDs and hashes required.'}
if ([IO.Path]::GetFullPath($PSScriptRoot) -ine (Join-Path $PlatformRoot 'scripts')) {
  throw 'Run the closed file verification only from the approved local mobile checkout.'
}
& git -C $PlatformRoot merge-base --is-ancestor $commit refs/heads/mobile
if($LASTEXITCODE -ne 0){throw 'Expected an exact approved local mobile commit'}
$snapshot=Join-Path $PlatformRoot "artifacts/mobile-a5/w5/avd-files-build-$commit"
$snapshotRoot=(& git -C $snapshot rev-parse --show-toplevel 2>$null) -join ''
if($LASTEXITCODE -ne 0 -or !$snapshotRoot -or [IO.Path]::GetFullPath($snapshotRoot) -ine $snapshot -or
   ((& git -C $snapshot rev-parse --verify HEAD 2>$null) -join '') -cne $commit){throw 'Incorrect exact desktop fixture source'}
$null=& git -C $snapshot symbolic-ref -q HEAD 2>$null
if($LASTEXITCODE -ne 1){throw 'Desktop fixture source is not detached'}
& git -C $snapshot diff --quiet HEAD --
if($LASTEXITCODE -ne 0){throw 'Tracked desktop fixture drifted'}
$fixtureFolder=Join-Path $snapshot "artifacts/mobile-a5/w5/avd-files-$fixtureRunId"
$ownerRoom=Join-Path $PlatformRoot "artifacts/mobile-a5/w5/device-phone-$ownerRunId"
foreach($d in @($ownerRoom,$fixtureFolder)){
  $walk=$d
  while ($true) {
    $dir=Get-Item -LiteralPath $walk -Force
    if(!$dir.PSIsContainer -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Wrong verified fixture handoff directories'}
    if($walk -ieq $PlatformRoot){break}
    $walk=Split-Path -Path $walk -Parent
  }
}
. (Join-Path $snapshot 'scripts/mobile-a5-w5-private-artifacts.ps1')
Assert-W5PrivateArtifactDirectory -Path $fixtureFolder
function Write-W5FileReturnProofJson([string]$Path,[System.Collections.IDictionary]$Proof){
  $encoder=[Text.UTF8Encoding]::new($false,$true)
  $bytes=$encoder.GetBytes((ConvertTo-Json -InputObject $Proof -Depth 5)+[Environment]::NewLine)
  $fs=[IO.File]::Open($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try {
    $fs.Write($bytes,0,$bytes.Length)
    $fs.Flush($true)
  } finally {$fs.Dispose()}
  $readback=[IO.File]::ReadAllBytes($Path)
  if([Convert]::ToBase64String($readback) -cne [Convert]::ToBase64String($bytes)){
    throw 'Written W5 proof did not preserve its bytes'
  }
  $parsed=ConvertFrom-Json -InputObject ($encoder.GetString($readback)) -AsHashtable -ErrorAction Stop
  if($parsed.get_Count() -ne $Proof.get_Count()){throw 'Written W5 proof has unexpected fields'}
  foreach($field in $Proof.get_Keys()){
    if(!$parsed.Contains($field) -or $parsed[$field] -cne $Proof[$field]){
      throw 'Written W5 proof did not round-trip its fields'
    }
  }
}

function Read-SmallReceipt([string]$leaf,[int]$limit){
  $item=Get-Item -LiteralPath $leaf -Force
  if($item.PSIsContainer -or $item.Length -lt 2 -or $item.Length -gt $limit -or
     ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected receipt metadata'}
  return (Get-Content -LiteralPath $leaf -Raw|ConvertFrom-Json)
}
function Test-FixedLeafSha([string]$leaf,[int]$limit,[string]$sha){
  $item=Get-Item -LiteralPath $leaf -Force
  if($item.PSIsContainer -or $item.Length -lt 2 -or $item.Length -gt $limit -or
     ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected known synthetic evidence leaf'}
  $digest=(Get-FileHash -LiteralPath $leaf -Algorithm SHA256).Hash.ToLowerInvariant()
  if($digest -cne $sha){throw 'Checked evidence does not match its pinned SHA-256.'}
  return $digest
}
$export=Join-Path $fixtureFolder 'mobile-backup.json'
$index=Join-Path $fixtureFolder 'desktop-fixtures.json'
$claim=Read-SmallReceipt (Join-Path $fixtureFolder 'device-file-claimed.json') 4096
$handoffPath=Join-Path $ownerRoom 'file-interop-handoff.json'
$handoff=Read-SmallReceipt $handoffPath 8192
if($handoff.schema -ne 1 -or $handoff.result -cne 'ANDROID_PASS_DESKTOP_RETURN_NOT_RUN' -or
  $handoff.androidResult -cne 'PASS' -or $handoff.desktopReturn -cne 'NOT_RUN' -or $handoff.androidApi -ne 37 -or $handoff.guestOffline -ne $true -or
  $handoff.postJunitStableOwnedOffline -ne $true -or $handoff.ownerSessionRunId -cne $ownerRunId -or
  $handoff.sourceCommit -cne $commit -or $handoff.desktopFixtureCommit -cne $commit -or $handoff.fixtureRunId -cne $fixtureRunId -or
  $handoff.fixtureIndexSha256 -cne $indexSha -or $handoff.androidReceiptSha256 -cne $androidReceiptDigest -or
  $handoff.mobileBackupSha256InGuest -cne $exportSha -or $handoff.mobileBackupSha256OnHost -cne $exportSha -or
  $handoff.androidRunId -cnotmatch '\A[0-9a-f]{32}\z' -or
  $handoff.appApkSha256 -cne $AppApkSha256 -or $handoff.testApkSha256 -cne $TestApkSha256 -or
  $handoff.hostOneShotLeaf -cne 'REMOVED' -or $handoff.guestOneShotLeaf -cne 'REMOVED' -or
  $claim.schema -ne 1 -or $claim.sourceCommit -cne $commit -or $claim.fixtureRunId -cne $fixtureRunId -or
  $claim.androidRunId -cne $handoff.androidRunId -or (Test-Path -LiteralPath (Join-Path $fixtureFolder 'desktop-mobile-passphrase.txt'))){
   throw 'Exact current guest provenance/one-shot cleanup not proven; do not read the mobile output.'
}
$null=Test-FixedLeafSha $index 8192 $indexSha
$androidReceiptPath=Join-Path $ownerRoom 'file-interop-android-receipt.json'
$null=Test-FixedLeafSha $androidReceiptPath 16384 $androidReceiptDigest
$android=Read-SmallReceipt $androidReceiptPath 16384
if($android.outcome -cne 'PASS' -or $android.runId -cne $handoff.androidRunId -or $android.sourceCommit -cne $commit -or
  $android.fixtureRunId -cne $fixtureRunId -or $android.fixtureIndexSha256 -cne $indexSha -or $android.driver -cne 'capacitor-sqlite' -or
  $android.androidApi -ne 37 -or $android.exportedSha256 -cne $exportSha -or $handoff.mobileBackupBytes -ne $android.exportedBytes){
   throw 'Exact Android receipt does not prove the expected native capture.'
}
$null=Test-FixedLeafSha $export (512*1024) $exportSha
$combinedPath=Join-Path $fixtureFolder 'verified-exact-w5-roundtrip.json'
if(Test-Path -LiteralPath $combinedPath){throw 'Refusing to overwrite a roundtrip receipt'}
# The exact frozen desktop fixture picker names this leaf. Keep a Windows read-only,
# read-share handle open throughout its import so the leaf cannot be rewritten or replaced.
$held=[IO.File]::Open($export,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
try {
  if($held.Length -ne $android.exportedBytes -or $held.Length -lt 2 -or $held.Length -gt (512*1024)){
    throw 'Unexpected exporter byte count'
  }
  $before=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($held)).ToLowerInvariant()
  if($before -cne $exportSha){throw 'Held native bytes do not match the proven Android receipt'}
  Push-Location $snapshot
  try {
    & pwsh.exe -NoProfile -File scripts/verify-mobile-a5-w5-avd-files.ps1 -Mode verify-return -RunId $fixtureRunId
    $rc=$LASTEXITCODE
  } finally {Pop-Location}
  if($rc -ne 0){throw 'Approved desktop v23 import did not verify'}
  $held.Position=0
  $after=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($held)).ToLowerInvariant()
  if($after -cne $before -or (Test-FixedLeafSha $export (512*1024) $after) -cne $before){
    throw 'Held export changed during its desktop import'
  }
} finally {$held.Dispose()}
$reportPath=Join-Path $fixtureFolder 'desktop-receipt.json'
$report=Read-SmallReceipt $reportPath 8192
$result=Read-SmallReceipt (Join-Path $fixtureFolder 'verify-return-runner.json') 8192
if($result.commit -cne $commit -or $result.mode -cne 'verify-return' -or $result.verified -ne $true -or $result.exitCode -ne 0 -or
  $result.unexpectedNetworkBlocked -ne $false -or $result.projectEnvFilesUsed -ne $false -or $result.privateArtifactsAclVerified -ne $true -or
  $result.oneTimeSyntheticPhrasePending -ne $false -or $report.mobileRows -ne 3 -or $report.replayedNewRows -ne 0 -or
  $report.preservedSyntheticReceiver -ne $true -or $report.cancelledDidNotWrite -ne $true -or $report.verifiedDatabaseVersion -ne 23 -or
  $report.databaseIntegrity -cne 'ok'){throw 'Desktop acceptance receipt lacks valid application and data proofs'}
$combo=[ordered]@{schema=1;result='PASS';sourceCommit=$commit;fixtureRunId=$fixtureRunId;ownerSessionRunId=$ownerRunId;
  androidRunId=$handoff.androidRunId;indexSha256=$indexSha;appApkSha256=$handoff.appApkSha256;testApkSha256=$handoff.testApkSha256;
  androidReceiptSha256=$androidReceiptDigest;androidHandoffSha256=(Get-FileHash -LiteralPath $handoffPath).Hash.ToLowerInvariant();
  mobileExportSha256BeforeImport=$before;mobileExportSha256AfterImport=$after;mobileExportBytes=$android.exportedBytes;
  readOnlyHandleHeldDuringDesktopImport=$true;
  desktopReceiptSha256=(Get-FileHash -LiteralPath $reportPath).Hash.ToLowerInvariant();desktopDatabaseVersion=23;
  insertedMobileRows=$report.mobileRows;replayNewRows=$report.replayedNewRows;cancelWithoutWrite=$report.cancelledDidNotWrite;
  oldRecordRetained=$report.preservedSyntheticReceiver;desktopIntegrity=$report.databaseIntegrity;productionProfilesUsed=$false;wanUsed=$false}
Write-W5FileReturnProofJson $combinedPath $combo
[pscustomobject]@{proof=$combinedPath;sha256=(Get-FileHash -LiteralPath $combinedPath).Hash.ToLowerInvariant();desktop=$report}|ConvertTo-Json -Depth 4
