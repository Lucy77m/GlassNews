param([ValidatePattern('^[a-z0-9][a-z0-9-]{2,63}$')][string]$RunId = ('host-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fff')))

$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$protected='D:\GlassNews'
if($root -ieq $protected -or $root.StartsWith($protected + '\',[StringComparison]::OrdinalIgnoreCase)){
  throw 'Run only in the mobile checkout or its own isolated source snapshot, not the desktop worktree.'
}
$branch=(& git -C $root symbolic-ref -q --short HEAD 2>$null) -join ''
$headType='mobile'
if(!$branch){
  & git -C $root merge-base --is-ancestor e102d7a78e91b1c0eaf9463a6af427bf2569ab7d HEAD
  if($LASTEXITCODE -ne 0){throw 'Detached snapshots must include the approved mobile W5 baseline.'}
  $headType='isolated detached mobile snapshot'
}elseif($branch -cne 'mobile'){
  throw 'This host fixture must not run in main or a non-mobile branch.'
}

$fixture='tests/fixtures/mobile-a5/w5-webdav-loopback.ts'
$config='tests/fixtures/mobile-a5/vitest.webdav.config.mts'
$guard='tests/fixtures/mobile-a5/w5-loopback-guard.cjs'
$vitest='node_modules/vitest/vitest.mjs'
$receiptDir='artifacts/mobile-a5/w5/webdav-'+$RunId
$out=Join-Path $root $receiptDir
if(Test-Path -LiteralPath $out){throw 'Choose a fresh RunId to keep earlier evidence unchanged.'}
& git -C $root check-ignore -q -- $receiptDir
if($LASTEXITCODE -ne 0){throw 'The dedicated receipt location must be an ignored directory.'}
foreach($path in @($fixture,$config,$guard,$vitest)){
  if(!(Test-Path -LiteralPath (Join-Path $root $path) -PathType Leaf)){throw 'Use a mobile snapshot with repository fixtures and already installed local dependencies.'}
}
$head=(& git -C $root rev-parse HEAD).Trim()
if($LASTEXITCODE -ne 0 -or $head -notmatch '^[a-f0-9]{40}$'){throw 'Cannot verify the source commit.'}
$preinstalled=@('C:/Program Files/Git/usr/bin/openssl.exe','C:/Program Files/OpenSSL-Win64/bin/openssl.exe')
$openssl=@($preinstalled|Where-Object {Test-Path -LiteralPath $_ -PathType Leaf})|Select-Object -First 1
if(!$openssl){throw 'This fixture needs an existing OpenSSL installation at one of the named locations. No install or insecure fallback was attempted.'}

New-Item -ItemType Directory -Path $out|Out-Null
$privateTmp=Join-Path $out 'tmp'
New-Item -ItemType Directory -Path $privateTmp|Out-Null
$env:CI='1';$env:NO_COLOR='1';$env:FORCE_COLOR=$null;$env:NODE_DISABLE_COMPILE_CACHE='1'
$env:TEMP=$privateTmp;$env:TMP=$privateTmp
foreach($name in (Get-ChildItem Env: -Name)){
  if($name -match 'TOKEN|API_KEY|PASSWORD|GPG|SIGNING|KEYSTORE|(?:^|_)PROXY$'){
    Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue
  }
}
$env:NPM_CONFIG_OFFLINE='true'
$env:NPM_CONFIG_USERCONFIG=Join-Path $privateTmp 'npmrc.empty'
$env:NPM_CONFIG_GLOBALCONFIG=Join-Path $privateTmp 'npmrc.global.empty'
[IO.File]::WriteAllText($env:NPM_CONFIG_USERCONFIG,'')
[IO.File]::WriteAllText($env:NPM_CONFIG_GLOBALCONFIG,'')
$env:GLASSNEWS_W5_TEST_OPENSSL=$openssl
$env:GLASSNEWS_W5_WEBDAV_GUARDED='loopback-only'
$env:A5_NETWORK_GUARD_LOG=Join-Path $out 'blocked-network.log'
$env:NODE_OPTIONS='--require "'+(Join-Path $root $guard).Replace([char]92,[char]47)+'"'
$runLog=Join-Path $out 'vitest.log'
Push-Location $root
try {
  & node $vitest run --maxWorkers=1 --config $config *> $runLog
  $rc=$LASTEXITCODE
} finally { Pop-Location }

$hashed=[ordered]@{}
foreach($path in @($fixture,$guard,$config,'scripts/verify-mobile-a5-w5-webdav.ps1')){
  $hashed[$path]=(Get-FileHash -LiteralPath (Join-Path $root $path) -Algorithm SHA256).Hash.ToLowerInvariant()
}
$markers=[ordered]@{}
foreach($name in @('roundtrip','rejection')){
  $marker=Join-Path $privateTmp ('w5-webdav-'+$name+'.json')
  if(Test-Path -LiteralPath $marker -PathType Leaf){$markers[$name]=Get-Content -LiteralPath $marker -Raw -Encoding UTF8|ConvertFrom-Json}
}
$blocked=Test-Path -LiteralPath $env:A5_NETWORK_GUARD_LOG
$keyRemainder=@(Get-ChildItem -LiteralPath $privateTmp -Recurse -File -Filter 'fixture.key').Count
$ready=($rc -eq 0 -and !$blocked -and $markers.Count -eq 2 -and $keyRemainder -eq 0)
$receipt=[ordered]@{commit=$head;scope='host only; explicit synthetic TLS loopback transport; Android NOT_RUN';sha256=$hashed;exitCode=$rc;
  checkout=$headType;readProjectEnvFiles=$false;remainingOneTimeFixtureKeys=$keyRemainder;officialKeysUsed=$false;
  blockedUnexpectedNetwork=$blocked;loopback=$markers;verified=$ready}
$receipt|ConvertTo-Json -Depth 7|Set-Content -LiteralPath (Join-Path $out 'receipt.json') -Encoding UTF8
Get-Content -LiteralPath $runLog -Tail 32
Write-Output ('Host-only receipt: '+(Join-Path $out 'receipt.json'))
if(!$ready){exit 1}
