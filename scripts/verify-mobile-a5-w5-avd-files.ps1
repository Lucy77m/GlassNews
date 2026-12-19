param(
  [Parameter(Mandatory)][ValidateSet('prepare','verify-return')][string]$Mode,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{2,50}$')][string]$RunId
)

$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
. (Join-Path $PSScriptRoot 'mobile-a5-w5-private-artifacts.ps1')
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$protected='D:\GlassNews'
if($root -ieq $protected -or $root.StartsWith($protected + '\',[StringComparison]::OrdinalIgnoreCase)){
  throw 'Never use this isolated fixture runner in the desktop checkout.'
}
$branch=(& git -C $root symbolic-ref -q --short HEAD 2>$null) -join ''
if(!$branch){
  & git -C $root merge-base --is-ancestor e102d7a78e91b1c0eaf9463a6af427bf2569ab7d HEAD
  if($LASTEXITCODE -ne 0){throw 'A detached snapshot must include the mobile W5 baseline.'}
}elseif($branch -cne 'mobile'){throw 'Use the mobile branch or its own verified isolated snapshot.'}
$path="artifacts/mobile-a5/w5/avd-files-$RunId"
& git -C $root check-ignore -q -- $path
if($LASTEXITCODE -ne 0){throw 'The fixture output must be inside ignored artifacts.'}
$work=Join-Path $root $path
$temp=Join-Path $work ('tmp-'+$Mode)
if(Test-Path -LiteralPath $temp){throw 'Do not overwrite fixture evidence. Use a fresh run directory.'}
$vitest='node_modules/vitest/vitest.mjs'
$config='tests/fixtures/mobile-a5/vitest.avd-files.config.mts'
$guard='tests/fixtures/mobile-a5/w5-loopback-guard.cjs'
$fixture='tests/fixtures/mobile-a5/w5-avd-file-assets.ts'
foreach($p in @($vitest,$config,$guard,$fixture)){
  if(!(Test-Path -LiteralPath (Join-Path $root $p) -PathType Leaf)){throw 'Required isolated fixture files or preinstalled dependencies are missing.'}
}
if($Mode -eq 'prepare'){
  if(Test-Path -LiteralPath $work){throw 'Choose a new preparation RunId.'}
  New-W5PrivateArtifactDirectory -Path $work
}else{
  Assert-W5PrivateArtifactDirectory -Path $work
  if(!(Test-Path -LiteralPath (Join-Path $work 'mobile-backup.json') -PathType Leaf) ||
    !(Test-Path -LiteralPath (Join-Path $work 'desktop-fixtures.json') -PathType Leaf)){
    throw 'Only the explicitly captured AVD mobile-backup.json for this dedicated run is accepted.'
  }
}
New-Item -ItemType Directory -Path $temp|Out-Null
$commit=(& git -C $root rev-parse HEAD).Trim()
foreach($name in (Get-ChildItem Env: -Name)){
  if($name -match 'TOKEN|API_KEY|PASSWORD|GPG|SIGNING|KEYSTORE|(?:^|_)PROXY$'){Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue}
}
$env:TEMP=$temp;$env:TMP=$temp;$env:CI='1';$env:NO_COLOR='1';$env:FORCE_COLOR=$null;$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:NPM_CONFIG_OFFLINE='true'
$env:NPM_CONFIG_USERCONFIG=Join-Path $temp 'npmrc.empty'
$env:NPM_CONFIG_GLOBALCONFIG=Join-Path $temp 'npmrc.global.empty'
[IO.File]::WriteAllText($env:NPM_CONFIG_USERCONFIG,'')
[IO.File]::WriteAllText($env:NPM_CONFIG_GLOBALCONFIG,'')
$env:NODE_OPTIONS='--require "'+(Join-Path $root $guard).Replace([char]92,[char]47)+'"'
$env:A5_NETWORK_GUARD_LOG=Join-Path $temp 'blocked-network.log'
$env:GLASSNEWS_W5_AVD_FILES_GUARDED='offline'
$env:GLASSNEWS_W5_AVD_FILES_MODE=$Mode
$env:GLASSNEWS_W5_AVD_FILES_OUT=$work
$log=Join-Path $work ($Mode+'-vitest.log')
Push-Location $root
try{
  & node $vitest run --maxWorkers=1 --config $config *> $log
  $rc=$LASTEXITCODE
}finally{Pop-Location}
$blocked=Test-Path -LiteralPath $env:A5_NETWORK_GUARD_LOG
$record=if($Mode -eq 'prepare'){'desktop-fixtures.json'}else{'desktop-receipt.json'}
$verified=$rc -eq 0 -and !$blocked -and (Test-Path -LiteralPath (Join-Path $work $record) -PathType Leaf)
$phrase=Join-Path $work 'desktop-mobile-passphrase.txt'
if((!$verified -or $Mode -eq 'verify-return') -and (Test-Path -LiteralPath $phrase -PathType Leaf)){
  Remove-Item -LiteralPath $phrase
}
$receipt=[ordered]@{commit=$commit;mode=$Mode;verified=$verified;exitCode=$rc;unexpectedNetworkBlocked=$blocked;
  projectEnvFilesUsed=$false;privateArtifactsAclVerified=$true;oneTimeSyntheticPhrasePending=(Test-Path -LiteralPath $phrase)}
$receipt|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $work ($Mode+'-runner.json')) -Encoding utf8
Get-Content -LiteralPath $log -Tail 24
Write-Output ('Fixture directory: '+$work)
if(!$verified){exit 1}
