[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$BuildCommit,
 [Parameter(Mandatory)][string]$OfflinePnpmStore,
 [Parameter(Mandatory)][string]$OfflineGradleHome,
 [switch]$CheckOnly
)
$ErrorActionPreference='Stop';$PSNativeCommandUseErrorActionPreference=$false
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'android-w5-scope.ps1')
Assert-W5MobileWorkspace $root
if([IO.Path]::GetPathRoot($root) -ine 'D:\'){throw 'Use a dedicated D-drive A5 mobile workspace'}
function Get-W5OfflineCache([string]$path){
 if(![IO.Path]::IsPathRooted($path) -or !(Test-Path -LiteralPath $path -PathType Container)){throw 'Prepopulated offline dependency cache missing'}
 $r=(Resolve-Path -LiteralPath $path).Path
 Assert-W5RealDPath $r
 if([IO.Path]::GetPathRoot($r) -ine 'D:\' -or $r -ieq 'D:\' -or ((Get-Item -LiteralPath $r).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Supply a dedicated real D-drive dependency cache, never a home, drive root or linked directory'}
 return $r
}
$pnStore=Get-W5OfflineCache $OfflinePnpmStore
$gradleHome=Get-W5OfflineCache $OfflineGradleHome
$wd=Join-Path $gradleHome 'wrapper/dists/gradle-9.8.2-all'
$dist=@(Get-ChildItem -LiteralPath $wd -Directory|Where-Object {
 (Test-Path -LiteralPath (Join-Path $_.FullName 'gradle-9.8.2-all.zip.ok') -PathType Leaf) -and
 (Test-Path -LiteralPath (Join-Path $_.FullName 'gradle-9.8.2/bin/gradle.bat') -PathType Leaf)
})
if($dist.Count -ne 1){throw 'Prevalidated exact Gradle wrapper distribution missing; no wrapper download is allowed'}
$gradle=Join-Path $dist[0].FullName 'gradle-9.8.2/bin/gradle.bat'
if((Test-Path -LiteralPath (Join-Path $gradleHome 'init.gradle')) -or
 (Test-Path -LiteralPath (Join-Path $gradleHome 'init.gradle.kts')) -or
 (Test-Path -LiteralPath (Join-Path $gradleHome 'init.d')) -or
 (Test-Path -LiteralPath (Join-Path $gradleHome 'gradle.properties'))){throw 'Use a cache without user Gradle initialization scripts or user properties'}
$sdk='D:\Android\Sdk';$jdk='D:\tools\jdk-21'
$aapt=Join-Path $sdk 'build-tools/37.0.0/aapt2.exe'
$signer=Join-Path $sdk 'build-tools/37.0.0/apksigner.bat'
$node=(Get-Command node.exe -CommandType Application|Select-Object -First 1).Source
$nativePn=Get-Command pnpm -CommandType ExternalScript,Application -ErrorAction Stop|Select-Object -First 1
$pn=$nativePn.Source
$env:COREPACK_ENABLE_NETWORK='0';$env:COREPACK_ENABLE_AUTO_PIN='0'
$pnVersion=(& $pn --version).Trim()
if($LASTEXITCODE -or $pnVersion -cne '11.2.2'){throw 'Recorded W5 closed-build tool is pnpm 11.2.2; not installed or wrong version.'}
foreach($p in @($node,$pn,$aapt,$signer,(Join-Path $jdk 'bin/java.exe'))){if(!$p -or !(Test-Path -LiteralPath $p -PathType Leaf)){throw 'Offline node/pnpm/JDK/Android package tools missing'}}
& git -C $root merge-base --is-ancestor e102d7a $BuildCommit
if($LASTEXITCODE){throw 'Expected a local commit of the approved A5 W5 product line'}
& git -C $root merge-base --is-ancestor $BuildCommit mobile
if($LASTEXITCODE){throw 'Expected a candidate already committed on local mobile'}
$w3='2cc47664473095dcad02db630eb4423bfc279811'
foreach($f in @('pnpm-lock.yaml','pnpm-workspace.yaml','android/app/src/main/AndroidManifest.xml','android/variables.gradle','android/gradle/wrapper/gradle-wrapper.properties')){
 $old=& git -C $root rev-parse ($w3+':'+$f);$new=& git -C $root rev-parse ($BuildCommit+':'+$f)
 if($LASTEXITCODE -or $old -cne $new){throw "Unaudited input drift: $f"}
}
$tracked=@(& git -C $root ls-tree -r --name-only $BuildCommit)
if($LASTEXITCODE -or @($tracked|Where-Object {$_ -match '(?i)(?:^|/)(?:\.env(?:\..*)?|keystore\.properties|google-services\.json|credentials\.enc|\.lfsconfig)$|\.(?:jks|keystore|pfx|p12|pem|key)$'}).Count){throw 'Excluded credential file in candidate; not read or copied'}
$src=Join-Path $root ('artifacts/mobile-a5/w5/native-debug-'+$BuildCommit.Substring(0,8))
if($CheckOnly){Write-Output "Offline inputs found; prepare exact source in $src. Dependency closure is verified during build, not by this precheck.";exit 0}
if(Test-Path -LiteralPath $src){throw 'Existing evidence is immutable; use a new clean project on D: to repeat this exact commit'}
foreach($parent in @($root,(Join-Path $root 'artifacts'),(Join-Path $root 'artifacts/mobile-a5'),(Split-Path -Parent $src))){
 if((Test-Path -LiteralPath $parent) -and ((Get-Item -LiteralPath $parent).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Linked build parents excluded'}
}
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $src))
& git -c core.autocrlf=false clone --local --shared --no-checkout --no-tags --branch mobile $root $src
if($LASTEXITCODE){throw 'Local candidate clone failed'}
& git -C $src -c core.autocrlf=false -c core.eol=lf checkout --detach $BuildCommit
if($LASTEXITCODE){throw 'Cannot check out the exact source'}
function Assert-W5Clean([string]$label){
 if((& git -C $src rev-parse HEAD) -cne $BuildCommit -or @(& git --no-optional-locks -C $src status --porcelain=v1 -uno).Count){throw "Source drift at $label"}
 foreach($p in @('LICENSE','THIRD_PARTY_NOTICES.md','android/app/build.gradle')){
  if((& git -C $src hash-object --no-filters (Join-Path $src $p)) -cne (& git -C $src rev-parse ($BuildCommit+':'+$p))){throw "Raw Git blob drift at $label / $p"}
 }
}
Assert-W5Clean 'checkout'
$env:HOME=$src;$env:USERPROFILE=$src;$env:HOMEDRIVE='D:';$env:HOMEPATH=$src.Substring(2)
$env:ANDROID_HOME=$sdk;$env:ANDROID_SDK_ROOT=$sdk;$env:ANDROID_SDK_HOME=$src
$env:ANDROID_USER_HOME=Join-Path $src '.android';$env:ANDROID_AVD_HOME=Join-Path $env:ANDROID_USER_HOME 'avd'
$env:GRADLE_USER_HOME=$gradleHome;$env:GRADLE_OPTS='-Dorg.gradle.daemon=false -Dorg.gradle.project.android.builder.sdkDownload=false'
$env:JAVA_HOME=$jdk;$env:PATH=(Join-Path $jdk 'bin')+';'+$env:PATH
$env:TEMP=Join-Path $src 'w5-local-temp';$env:TMP=$env:TEMP
$env:APPDATA=Join-Path $env:TEMP 'AppData/Roaming';$env:LOCALAPPDATA=Join-Path $env:TEMP 'AppData/Local'
foreach($path in @($env:TEMP,$env:APPDATA,$env:LOCALAPPDATA,$env:ANDROID_USER_HOME,(Join-Path $src 'android/keystore.properties'))){[void][IO.Directory]::CreateDirectory($path)}
foreach($n in @('GOOGLE_APPLICATION_CREDENTIALS','GH_TOKEN','GITHUB_TOKEN','OPENAI_API_KEY','ANTHROPIC_API_KEY','GOOGLE_API_KEY','DEEPSEEK_API_KEY','NPM_TOKEN','NODE_AUTH_TOKEN','SENTRY_DSN','GLASSNEWS_KEYSTORE_PATH','GLASSNEWS_KEYSTORE_PASSWORD','GLASSNEWS_KEY_ALIAS','GLASSNEWS_KEY_PASSWORD','ADB_VENDOR_KEYS','ELECTRON_RUN_AS_NODE','JAVA_TOOL_OPTIONS','_JAVA_OPTIONS','JDK_JAVA_OPTIONS','NODE_OPTIONS')){
 Remove-Item -LiteralPath ('Env:'+$n) -ErrorAction SilentlyContinue
}
$guard=Join-Path $src 'w5-local-temp/deny-node-network.cjs'
@'
'use strict';
const {appendFileSync}=require('node:fs')
function deny(){
 appendFileSync(process.env.GLASSNEWS_W5_NETWORK_RECEIPT,'Blocked Node network attempt (target omitted).\n')
 throw new Error('W5 Android offline build: attempted network.')
}
require('node:net').Socket.prototype.connect=deny
require('node:tls').connect=deny
require('node:dgram').createSocket=deny
const dns=require('node:dns')
dns.lookup=dns.resolve=deny
dns.promises.lookup=dns.promises.resolve=deny
globalThis.fetch=async()=>deny()
'@ |Set-Content -LiteralPath $guard -Encoding utf8NoBOM
$env:GLASSNEWS_W5_NETWORK_RECEIPT=Join-Path $src 'w5-network-attempt.log'
$env:NODE_OPTIONS='--require="'+$guard.Replace([char]92,[char]47)+'"'
$env:NPM_CONFIG_OFFLINE='true';$env:CI='1';$env:COREPACK_ENABLE_AUTO_PIN='0';$env:COREPACK_ENABLE_NETWORK='0'
$env:NPM_CONFIG_USERCONFIG=Join-Path $env:TEMP 'npmrc.empty';$env:NPM_CONFIG_GLOBALCONFIG=Join-Path $env:TEMP 'npmrc.global.empty'
[IO.File]::WriteAllText($env:NPM_CONFIG_USERCONFIG,'');[IO.File]::WriteAllText($env:NPM_CONFIG_GLOBALCONFIG,'')
Push-Location -LiteralPath $src
try{
 & $pn install --offline --frozen-lockfile --ignore-scripts --store-dir $pnStore *> (Join-Path $src 'w5-offline-pnpm.log')
 if($LASTEXITCODE -or (Test-Path -LiteralPath $env:GLASSNEWS_W5_NETWORK_RECEIPT)){throw 'Verified offline pnpm material incomplete; no online retry'}
 & $node node_modules/vite/bin/vite.js build --config vite.mobile.config.ts *> (Join-Path $src 'w5-web-build.log')
 if($LASTEXITCODE){throw 'Vite offline build failed'}
 & $node node_modules/@capacitor/cli/bin/capacitor sync android *> (Join-Path $src 'w5-cap-sync.log')
 if($LASTEXITCODE -or (Test-Path -LiteralPath $env:GLASSNEWS_W5_NETWORK_RECEIPT)){throw 'Capacitor offline sync failed'}
 Assert-W5Clean 'Web build and Capacitor sync'
 foreach($name in @('LICENSE','THIRD_PARTY_NOTICES.md')){
  if((Get-FileHash -LiteralPath (Join-Path $src ("dist-mobile/licenses/"+$name))).Hash -cne (Get-FileHash -LiteralPath (Join-Path $src $name)).Hash){throw "Web legal asset mismatch: $name"}
 }
 $started=[DateTime]::UtcNow
 Push-Location -LiteralPath (Join-Path $src 'android')
 try {
  & $gradle --offline --no-daemon --max-workers=4 -PglassnewsUnsignedOnly=true :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest *> (Join-Path $src 'w5-debug-gradle.log')
  if($LASTEXITCODE){throw 'APK pair build failed with offline Gradle; do not retry online or get an unrelated new dependency'}
 }finally{Pop-Location}
 Assert-W5Clean 'native debug and instrumentation builds'
 $id='com.glassnews.app.mobile';$packages=[ordered]@{};$testDigests=@()
 foreach($i in 0,1){
  $path=@('android/app/build/outputs/apk/debug/app-debug.apk','android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk')[$i]
  $apk=Get-Item -LiteralPath (Join-Path $src $path);$package=@($id,($id+'.test'))[$i]
  $o=@(& $aapt dump badging $apk.FullName)
  if($LASTEXITCODE -or @($o|Where-Object {$_.StartsWith("package: name='$package' ")}).Count -ne 1 -or $apk.Length -le 0 -or $apk.LastWriteTimeUtc -lt $started){throw "Fresh APK proof failure: $package"}
  $certificate=@(& $signer verify --print-certs $apk.FullName)
  if($LASTEXITCODE -or @($certificate|Where-Object {$_ -match '^Signer #1 certificate DN: CN=Android Debug[, ]'}).Count -ne 1){throw 'Synthetic debug identity not verified'}
  $digest=@($certificate|Where-Object {$_ -match '^Signer #1 certificate SHA-256 digest: [0-9a-f]{64}$'})
  if($digest.Count -ne 1){throw 'APK debug identity digest not verified'}
  $testDigests+=$digest[0].Split(' ')[-1]
  $packages["$i"]=@{path=$path;id=$package;length=$apk.Length;sha256=(Get-FileHash -LiteralPath $apk.FullName).Hash.ToLowerInvariant()}
 }
 if($testDigests[0] -cne $testDigests[1] -or !(Test-Path -LiteralPath (Join-Path $env:ANDROID_USER_HOME 'debug.keystore') -PathType Leaf)){throw 'New isolated synthetic signer did not sign both'}
 $sourceDir='android/app/src/androidTest/java/com/glassnews/app/mobile'
 $sourceHashes=@{}
 foreach($n in @('GlassNewsMobileSmokeTest','GlassNewsMobileLifecycleTest','GlassNewsMobileVisualMatrixTest','GlassNewsMobileStartupDiagnosticTest','GlassNewsMobileLanInteropTest','GlassNewsMobilePublicReadTest','GlassNewsMobileFileInteropTest','GlassNewsMobileHingeContinuityTest','GlassNewsMobileTabletPaperProbe','GlassNewsMobileDnsDiagnosticTest')){
  $p="$sourceDir/$n.java";$s=Join-Path $src $p
  if(!(Test-Path -LiteralPath $s -PathType Leaf)){
   if($n -cin @('GlassNewsMobileSmokeTest','GlassNewsMobileLifecycleTest','GlassNewsMobileVisualMatrixTest')){throw "Required source missing: $p"}
   continue
  }
  $sourceHashes[$n]=@{path=$p;sha256=(Get-FileHash -LiteralPath $s).Hash.ToLowerInvariant()}
 }
 $junit=0
 foreach($f in Get-ChildItem -LiteralPath (Join-Path $src 'android/app/build/test-results/testDebugUnitTest') -Filter 'TEST-*.xml' -File){
  $summary=[xml](Get-Content -LiteralPath $f.FullName -Raw)
  if($summary.testsuite.failures -ne '0' -or $summary.testsuite.errors -ne '0' -or $summary.testsuite.skipped -ne '0'){throw 'Incomplete native JVM test coverage'}
  $junit+=[int]$summary.testsuite.tests
 }
 if($junit -lt 59){throw 'Expected at least the full tested W4 JVM suite'}
 $receipt=Join-Path $src 'debug-pair-receipt.json'
 [ordered]@{base=$BuildCommit;clean=$true;packages=$packages;classes=$sourceHashes;JUnitTotal=$junit;GradleOffline=$true;signedDebugWithSyntheticIdentity=$true;releaseSigningAccessed=$false;gradleStartedUtc=$started;installed=$false;instrumentation='NOT_RUN'}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath $receipt -Encoding utf8NoBOM
 Write-Output $receipt
}finally{Pop-Location}
