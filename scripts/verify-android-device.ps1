param(
  [switch]$TryHeadlessAvd,
  [string]$Serial = '',
  [string]$AvdName = '',
  [ValidateRange(5554,5682)][int]$ConsolePort = 5588,
  [ValidateRange(1025,65535)][int]$AdbServerPort = 55225,
  [ValidateRange(15,900)][int]$BootTimeoutSeconds = 180,
  [ValidateSet('phone','tablet','fold')][string]$W5Shape,
  [ValidatePattern('^[0-9a-f]{40}$')][string]$W5BuildCommit,
  [ValidateSet('all','baseline','bare-screen','bare-rotate','fold-state','inspect','startup','matrix','monkey','phone-ui','phone-notice','phone-recovery','phone-rotate','file-interop','lan-interop','public-probe','dns-only','hinge-continuity')][string]$W5Plan = 'all',
  [ValidateSet('swiftshader','swangle','lavapipe','host')][string]$W5Gpu='swiftshader',
  [ValidateSet('uiautomation','operator-png')][string]$W5VisualCaptureMode='uiautomation',
  [ValidatePattern('^[0-9a-f]{32}$')][string]$W5ReadyStartupRunId,
  [ValidatePattern('^[0-9a-f]{64}$')][string]$W5FileInteropFixtureIndexSha256,
  [ValidatePattern('^[0-9a-f]{32}$')][string]$W5FileFixtureRunId,
  [switch]$W5TabletPaperProbe,
  [ValidateSet('bbc-sport','hn-thread','bbc-technology-rss')][string]$W5PublicProbe
)
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidDir = Join-Path $repoRoot 'android'
. (Join-Path $PSScriptRoot 'android-device-gate.ps1')
function Exit-NotRun([string]$why) { Write-Host "[GlassNews Mobile] NOT_RUN: $why"; exit 2 }
if ($W5Shape -or $W5BuildCommit) {
  if (!$TryHeadlessAvd -or !$W5Shape -or !$W5BuildCommit -or $AvdName -or $Serial) {
    Exit-NotRun 'W5 accepts only its three prevalidated AVD presets and exact compiled debug source revision.'
  }
  $bounded = @{Shape=$W5Shape;BuildCommit=$W5BuildCommit;Plan=$W5Plan;Gpu=$W5Gpu;VisualCaptureMode=$W5VisualCaptureMode}
  if($W5ReadyStartupRunId){$bounded.ReadyStartupRunId=$W5ReadyStartupRunId}
  if($W5FileInteropFixtureIndexSha256){$bounded.FileInteropFixtureIndexSha256=$W5FileInteropFixtureIndexSha256}
  if($W5PublicProbe){$bounded.PublicProbe=$W5PublicProbe}
  if($W5FileFixtureRunId){$bounded.FileFixtureRunId=$W5FileFixtureRunId}
  if($W5TabletPaperProbe){$bounded.TabletPaperProbe=$true}
  & (Join-Path $PSScriptRoot 'verify-android-w5-session.ps1') @bounded
  exit $LASTEXITCODE
}
if (!$TryHeadlessAvd -or !(Test-A5TargetSpec $AvdName $ConsolePort $Serial)) {
  Exit-NotRun 'No isolated AVD requested. Supply -TryHeadlessAvd -AvdName NAME -ConsolePort EVEN_PORT; existing/physical devices are never selected.'
}
$targetSerial = "emulator-$ConsolePort"
if ($AdbServerPort -in @($ConsolePort,($ConsolePort+1),5037)) { Exit-NotRun 'Specify a private ADB server port, separate from the emulator and default server.' }
# Require an explicit D-drive AVD root and a known name; never use the default ~/.android.
$avdHome=$env:ANDROID_AVD_HOME
if (!$avdHome -or ![IO.Path]::IsPathRooted($avdHome) -or !(Test-Path -LiteralPath $avdHome -PathType Container)) { Exit-NotRun 'Set ANDROID_AVD_HOME to the dedicated D-drive test AVD directory.' }
$avdHome=(Resolve-Path -LiteralPath $avdHome).Path
if ([IO.Path]::GetPathRoot($avdHome) -ine 'D:\') { Exit-NotRun 'AVD storage must be on D:.' }
$ini=Join-Path $avdHome ($AvdName+'.ini')
if (!(Test-Path -LiteralPath $ini -PathType Leaf)) { Exit-NotRun 'Named isolated AVD descriptor is absent; nothing installed or changed.' }
$pathLine=@(Get-Content -LiteralPath $ini | Where-Object { $_ -cmatch '^path=' })
if ($pathLine.Count -ne 1) { Exit-NotRun 'AVD descriptor does not identify exactly one data directory.' }
$avdData=$pathLine[0].Substring(5)
$expectedAvd=Join-Path $avdHome ($AvdName+'.avd')
if (![IO.Path]::IsPathRooted($avdData) -or [IO.Path]::GetFullPath($avdData) -ine $expectedAvd -or !(Test-Path -LiteralPath $expectedAvd -PathType Container)) { Exit-NotRun 'AVD descriptor points outside the dedicated named fixture.' }
foreach ($path in @($avdHome,$ini,$expectedAvd)) { if ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint) { Exit-NotRun 'Linked AVD descriptors/data are not accepted.' } }
$sdk=if($env:ANDROID_HOME){$env:ANDROID_HOME}else{'D:\Android\Sdk'}
$emulator=Join-Path $sdk 'emulator\emulator.exe'
$adb=Join-Path $sdk 'platform-tools\adb.exe'
$java=if($env:JAVA_HOME){$env:JAVA_HOME}else{'D:\tools\jdk-21'}
foreach ($exe in @($adb,$emulator,(Join-Path $java 'bin\java.exe'),(Join-Path $androidDir 'gradlew.bat'))) {
  if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { Exit-NotRun 'An offline Android prerequisite is absent; this gate does not auto-install it.' }
}
$ports=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort)
if ($ports -contains $ConsolePort -or $ports -contains ($ConsolePort+1) -or $ports -contains $AdbServerPort) { Exit-NotRun 'Requested console/ADB port already in use; existing process untouched.' }
$runId=[guid]::NewGuid().ToString('N')
$run=Join-Path $repoRoot "artifacts\mobile-a5\device-gate\$runId"
New-Item -ItemType Directory -Path $run | Out-Null
$env:JAVA_HOME=$java; $env:ANDROID_HOME=$sdk; $env:ANDROID_SDK_ROOT=$sdk
$homes=Get-A5IsolatedAndroidHomes $run
$env:ANDROID_USER_HOME=$homes.UserHome; $env:ANDROID_SDK_HOME=$homes.SdkHome
$env:ANDROID_EMULATOR_HOME=$env:ANDROID_USER_HOME
$env:ANDROID_AVD_HOME=$avdHome; $env:ANDROID_ADB_SERVER_PORT="$AdbServerPort"
$env:ANDROID_SERIAL=$targetSerial; $env:ADB_MDNS_AUTO_CONNECT='0'
$env:ANDROID_EMULATOR_ENABLE_METRICS='0'; $env:GRADLE_OPTS='-Dorg.gradle.project.android.builder.sdkDownload=false'
if (!$env:GRADLE_USER_HOME -or ![IO.Path]::IsPathRooted($env:GRADLE_USER_HOME) -or [IO.Path]::GetPathRoot($env:GRADLE_USER_HOME) -ine 'D:\') { Exit-NotRun 'Supply an isolated, prepopulated D-drive GRADLE_USER_HOME.' }
New-Item -ItemType Directory -Path $env:ANDROID_USER_HOME | Out-Null
foreach ($name in @('ADB_SERVER_SOCKET','ADB_VENDOR_KEYS','GLASSNEWS_KEYSTORE_PATH','GLASSNEWS_KEYSTORE_PASSWORD','GLASSNEWS_KEY_ALIAS','GLASSNEWS_KEY_PASSWORD','ELECTRON_RUN_AS_NODE')) { Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue }
$smokeFile=Join-Path $androidDir 'app\src\androidTest\java\com\glassnews\app\mobile\GlassNewsMobileSmokeTest.java'
$expected=@([regex]::Matches([IO.File]::ReadAllText($smokeFile),'@Test\s+public\s+void\s+(\w+)\s*\(') | ForEach-Object {$_.Groups[1].Value})
if ($expected.Count -lt 3 -or @($expected|Sort-Object -Unique).Count -ne $expected.Count) { throw 'Expected unambiguous named instrumentation cases in current source.' }
$owned=$null; $serverOwned=$false
function Test-OwnedTarget {
  if (!$owned -or $owned.HasExited) { return $false }
  $name=@(& $adb -P $AdbServerPort -s $targetSerial emu avd name 2>$null); if ($LASTEXITCODE -ne 0) {return $false}
  $boot=(& $adb -P $AdbServerPort -s $targetSerial shell getprop sys.boot_completed 2>$null | Select-Object -First 1) -as [string]
  return ($LASTEXITCODE -eq 0 -and $null -ne $boot -and (Test-A5AvdIdentity $name $AvdName $boot))
}
try {
  & $adb -P $AdbServerPort --one-device A5_ISOLATED_EMULATOR_ONLY start-server *> (Join-Path $run 'adb-start.log')
  if ($LASTEXITCODE -ne 0) { throw 'Isolated ADB server could not start.' }; $serverOwned=$true
  # -read-only leaves the named AVD unchanged. Only this Process object is ever stopped.
  $owned=Start-Process -FilePath $emulator -ArgumentList @('-avd',$AvdName,'-port',"$ConsolePort",'-read-only','-no-window','-no-snapshot','-no-audio','-no-boot-anim','-gpu','swiftshader_indirect') -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $run 'emulator-out.log') -RedirectStandardError (Join-Path $run 'emulator-err.log')
  $clock=[Diagnostics.Stopwatch]::StartNew()
  while ($clock.Elapsed.TotalSeconds -lt $BootTimeoutSeconds -and !$owned.HasExited -and !(Test-OwnedTarget)) { Start-Sleep -Seconds 2 }
  if (!(Test-OwnedTarget)) { Exit-NotRun 'The launched emulator never proved its expected identity and boot state.' }
  $env:PATH="$java\bin;$env:PATH"
  $buildStart=(Get-Date).ToUniversalTime()
  Push-Location -LiteralPath $androidDir
  try { & .\gradlew.bat --offline --no-daemon --rerun-tasks -PglassnewsUnsignedOnly=true :app:assembleDebug :app:assembleDebugAndroidTest *> (Join-Path $run 'assemble.log'); $buildExit=$LASTEXITCODE } finally { Pop-Location }
  if ($buildExit -ne 0) { throw 'Offline test APK build failed (see assemble.log).' }
  foreach ($path in @('app\build\outputs\apk\debug\app-debug.apk','app\build\outputs\apk\androidTest\debug\app-debug-androidTest.apk')) {
    $apk=Get-Item -LiteralPath (Join-Path $androidDir $path)
    if ($apk.Length -le 0 -or $apk.LastWriteTimeUtc -lt $buildStart) { throw 'This run did not freshly produce both APKs.' }
    if (!(Test-OwnedTarget)) { throw 'AVD identity changed before installation.' }
    & $adb -P $AdbServerPort -s $targetSerial install -r -t $apk.FullName *> (Join-Path $run ($apk.Name+'.install.log'))
    if ($LASTEXITCODE -ne 0) { throw 'Target-scoped APK installation failed.' }
  }
  if (!(Test-OwnedTarget)) { throw 'AVD identity changed before instrumentation.' }
  $lines=@(& $adb -P $AdbServerPort -s $targetSerial shell am instrument -w -r -e a5RunId $runId -e class com.glassnews.app.mobile.GlassNewsMobileSmokeTest com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner 2>&1 | ForEach-Object { "$_" })
  $code=$LASTEXITCODE; $lines | Set-Content -LiteralPath (Join-Path $run 'instrumentation.log') -Encoding UTF8
  if ($code -ne 0 -or !(Test-OwnedTarget) -or !(Test-A5SmokeStream $lines $expected $runId)) { throw 'No complete passing instrumentation stream from this run and AVD.' }
  Write-Host "[GlassNews Mobile] PASS: $($expected.Count) exact test methods on $AvdName ($targetSerial); run $runId."
} finally {
  if ($owned -and !$owned.HasExited) { $owned.Kill(); [void]$owned.WaitForExit(10000) }
  if ($serverOwned) { & $adb -P $AdbServerPort kill-server *> (Join-Path $run 'adb-stop.log') }
}
