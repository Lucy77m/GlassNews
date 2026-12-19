param(
  [Parameter(Mandatory)][ValidateSet('seed','preflight','serve')][string]$Mode,
  [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{2,50}$')][string]$RunId
)

$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
. (Join-Path $PSScriptRoot 'mobile-a5-w5-private-artifacts.ps1')
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$protected='D:\GlassNews'
if($root -ieq $protected -or $root.StartsWith($protected + '\',[StringComparison]::OrdinalIgnoreCase)){
  throw 'Never run the device fixture inside the desktop checkout.'
}
$branch=(& git -C $root symbolic-ref -q --short HEAD 2>$null) -join ''
if(!$branch){
  & git -C $root merge-base --is-ancestor e102d7a78e91b1c0eaf9463a6af427bf2569ab7d HEAD
  if($LASTEXITCODE -ne 0){throw 'Use an isolated snapshot of the approved mobile branch.'}
}elseif($branch -cne 'mobile'){
  throw 'The fixture must not run on main or another branch.'
}
$rel="artifacts/mobile-a5/w5/avd-lan-$RunId"
& git -C $root check-ignore -q -- $rel
if($LASTEXITCODE -ne 0){throw 'The fixture output must be inside ignored artifacts.'}
$work=Join-Path $root $rel
if(Test-Path -LiteralPath $work){throw 'Select a fresh RunId; existing public receipts and fixture input are not overwritten.'}
$vitest='node_modules/vitest/vitest.mjs'
$config='tests/fixtures/mobile-a5/vitest.avd-lan.config.mts'
$guard='tests/fixtures/mobile-a5/w5-loopback-guard.cjs'
$fixture='tests/fixtures/mobile-a5/w5-avd-lan-host.ts'
foreach($path in @($vitest,$config,$guard,$fixture)){
  if(!(Test-Path -LiteralPath (Join-Path $root $path) -PathType Leaf)){throw 'Use a mobile fixture snapshot with dependencies already present.'}
}
$commit=(& git -C $root rev-parse HEAD).Trim()
New-W5PrivateArtifactDirectory -Path $work
$temp=Join-Path $work 'tmp'
New-Item -ItemType Directory -Path $temp|Out-Null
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
$env:A5_NETWORK_GUARD_LOG=Join-Path $work 'blocked-network.log'
$env:GLASSNEWS_W5_AVD_LAN_GUARDED='host-only'
$env:GLASSNEWS_W5_AVD_LAN_MODE=$Mode
$env:GLASSNEWS_W5_AVD_LAN_OUT=$work
$log=Join-Path $work 'vitest.log'
$uri=Join-Path $work 'pairing.once'
Write-Output ('Fixture working directory: '+$work)
Push-Location $root
try{
  & node $vitest run --maxWorkers=1 --config $config *> $log
  $rc=$LASTEXITCODE
}finally{
  Pop-Location
  # The fixture and the authorized operator normally remove this first.
  if(Test-Path -LiteralPath $uri -PathType Leaf){Remove-Item -LiteralPath $uri}
}
$block=Test-Path -LiteralPath $env:A5_NETWORK_GUARD_LOG
$shape=switch($Mode){'serve'{'accepted.json'};'preflight'{'preflight.json'};default{'mobile-seed-v4.json'}}
$verified=$rc -eq 0 -and !$block -and (Test-Path -LiteralPath (Join-Path $work $shape) -PathType Leaf)
$receipt=[ordered]@{commit=$commit;mode=$Mode;verified=$verified;exitCode=$rc;blockedUnexpectedNetwork=$block;
  hostPermitsOutgoingNetwork=$false;privateArtifactsAclVerified=$true;temporaryPairingUriRetained=(Test-Path -LiteralPath $uri);projectEnvFilesUsed=$false}
$receipt|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $work 'receipt.json') -Encoding utf8
Get-Content -LiteralPath $log -Tail 28
if(!$verified){exit 1}
