param(
 [Parameter(Mandatory)][ValidateSet('phone','tablet','fold')][string]$Shape,
 [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$BuildCommit,
 [ValidateSet('all','baseline','bare-screen','bare-rotate','fold-state','inspect','startup','matrix','monkey','phone-ui','phone-notice','phone-recovery','phone-rotate','file-interop','lan-interop','public-probe','dns-only','hinge-continuity')][string]$Plan='all',
 [ValidateSet('swiftshader','swangle','lavapipe','host')][string]$Gpu='swiftshader',
 [ValidateSet('uiautomation','operator-png')][string]$VisualCaptureMode='uiautomation',
 [ValidatePattern('^[0-9a-f]{32}$')][string]$ReadyStartupRunId,
 [ValidatePattern('^[0-9a-f]{64}$')][string]$FileInteropFixtureIndexSha256,
 [ValidatePattern('^[0-9a-f]{32}$')][string]$FileFixtureRunId,
 [switch]$TabletPaperProbe,
 [ValidateSet('bbc-sport','hn-thread','bbc-technology-rss')][string]$PublicProbe
)
$ErrorActionPreference='Stop';$PSNativeCommandUseErrorActionPreference=$false
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
if($Plan.StartsWith('phone-',[StringComparison]::Ordinal) -and $Shape -cne 'phone'){throw 'A partial recovery plan may only run on the approved phone AVD'}
if($VisualCaptureMode -ceq 'operator-png' -and $Plan -cnotin @('all','matrix','phone-ui','phone-rotate')){
 throw 'The explicit operator screenshot flow is only for the real Android visual gate.'
}
$special=$Plan -cin @('file-interop','lan-interop','public-probe','dns-only')
if($Plan -ceq 'bare-rotate' -and $Shape -cne 'phone'){throw 'Phone control only'}
if(($special -and (!$ReadyStartupRunId -or $Shape -cne 'phone')) -or
 (!$special -and $ReadyStartupRunId) -or
 (($Plan -ceq 'file-interop') -ne [bool]$FileInteropFixtureIndexSha256) -or
 (($Plan -ceq 'file-interop') -ne [bool]$FileFixtureRunId) -or
 (($Plan -ceq 'public-probe') -ne [bool]$PublicProbe)){
 throw 'The scoped workload requires its exact opt-in parameters and full earlier startup evidence; unrelated arguments are rejected'
}
if($TabletPaperProbe -and ($Shape -cne 'tablet' -or $Plan -cne 'matrix' -or $VisualCaptureMode -cne 'uiautomation')){
 throw 'Trusted touch diagnostics are only for this actual tablet matrix and default Android PNGs.'
}
if($Plan -cin @('fold-state','hinge-continuity') -and $Shape -cne 'fold'){throw 'Hinge only on the owned official foldable profile'}
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'android-w5-scope.ps1')
Assert-W5MobileWorkspace $root
$provided=Join-Path $root 'artifacts/mobile-a5/w5/android-sdk-e102d7a'
$build=Join-Path $root ('artifacts/mobile-a5/w5/native-debug-'+$BuildCommit.Substring(0,8))
$proof=Get-Content -LiteralPath (Join-Path $build 'debug-pair-receipt.json') -Raw|ConvertFrom-Json
if($proof.base -cne $BuildCommit -or !$proof.clean -or !$proof.GradleOffline -or $proof.releaseSigningAccessed -or
  (& git -C $build rev-parse HEAD) -cne $BuildCommit -or @(& git --no-optional-locks -C $build status --porcelain=v1 -uno).Count){throw 'Frozen owned-guest build provenance mismatch'}
$package='com.glassnews.app.mobile';$testPackage=$package+'.test'
$apkRows=@($proof.packages.'0',$proof.packages.'1')
$apkRel=@('android/app/build/outputs/apk/debug/app-debug.apk','android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk')
for($i=0;$i -lt $apkRows.Count;$i++){
 $rec=$apkRows[$i];$p=Join-Path $build $apkRel[$i]
 if($rec.path -cne $apkRel[$i] -or $rec.id -cne @($package,$testPackage)[$i] -or
   (Get-Item -LiteralPath $p).Length -ne $rec.length -or (Get-FileHash -LiteralPath $p).Hash -ine $rec.sha256){throw 'Unexpected debug APK bytes'}
}
$names=@('GlassNewsMobileSmokeTest','GlassNewsMobileLifecycleTest','GlassNewsMobileVisualMatrixTest')
if($Plan -cin @('startup','monkey','all','phone-ui') -or $special){$names+=@('GlassNewsMobileStartupDiagnosticTest')}
switch -CaseSensitive ($Plan){
 'file-interop' {$names+=@('GlassNewsMobileFileInteropTest')}
 'lan-interop' {$names+=@('GlassNewsMobileLanInteropTest')}
 'public-probe' {$names+=@('GlassNewsMobilePublicReadTest')}
 'dns-only' {$names+=@('GlassNewsMobileDnsDiagnosticTest')}
 'hinge-continuity' {$names+=@('GlassNewsMobileHingeContinuityTest')}
}
if($TabletPaperProbe){$names+=@('GlassNewsMobileTabletPaperProbe')}
foreach($n in $names){
 $entry=$proof.classes.$n;$expectedPath="android/app/src/androidTest/java/com/glassnews/app/mobile/$n.java"
 if($entry.path -cne $expectedPath -or (Get-FileHash -LiteralPath (Join-Path $build $expectedPath)).Hash -ine $entry.sha256){throw 'Test source did not match the immutable APK fixture'}
}
if($special){
 $earlier=Join-Path $root "artifacts/mobile-a5/w5/device-phone-$ReadyStartupRunId"
 Assert-W5RealDPath $earlier
 $prior=Get-Content -LiteralPath (Join-Path $earlier 'w5-device-receipt.json') -Raw|ConvertFrom-Json
 if($prior.runId -cne $ReadyStartupRunId -or $prior.source -cne $BuildCommit -or $prior.plan -cne 'startup' -or
  !$prior.guestOffline -or !$prior.ownedClosed -or !$prior.freshGuestNoGlassNews -or
  $prior.steps.'startup-observation'.summary -cnotmatch 'A5_STARTUP_SUMMARY:[0-9a-f]{32}:selector_visible_in_budget$' -or
  [long]$prior.steps.'startup-observation'.ownedNativeSqliteBytes -lt 1024 -or
  $prior.paksha[0].sha256 -cne $apkRows[0].sha256 -or $prior.paksha[1].sha256 -cne $apkRows[1].sha256){
  throw 'Same exact installed app/test pair has not proved fresh local UI startup'
 }
}
$f=@((Get-Content -LiteralPath (Join-Path $provided 'created-avds.json') -Raw|ConvertFrom-Json).onlyCreated|Where-Object shape -CEQ $Shape)
if($f.Count -ne 1){throw 'No official created isolated AVD for this shape'}
$f=$f[0];$sdk='D:\Android\Sdk';$avdHome=(Resolve-Path (Join-Path $provided 'avds')).Path
$ini=Join-Path $avdHome ($f.name+'.ini');$avdDir=Join-Path $avdHome ($f.name+'.avd');$cfg=Join-Path $avdDir 'config.ini'
if($f.name -cne ('A5W5_'+$Shape) -or (Get-FileHash -LiteralPath $ini).Hash -ine $f.descriptorSHA -or
  (Get-FileHash -LiteralPath $cfg).Hash -ine $f.configSHA -or $f.dataPath -ine $avdDir){throw 'Synthetic AVD descriptor drift'}
foreach($p in @($avdHome,$avdDir,$ini,$cfg)){if((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked AVD not allowed'}}
$ids=[int[]]@($f.consolePort,([int]$f.consolePort+1),$f.privateAdbPort)
$serial=$f.serial;$adbPort=[string]$f.privateAdbPort
. (Join-Path $PSScriptRoot 'android-device-gate.ps1')
if(!(Test-A5TargetSpec $f.name $f.consolePort $serial) -or $adbPort -in $ids[0..1] -or $adbPort -eq 5037){throw 'Device pin or server isolation invalid'}
$runId=[Guid]::NewGuid().ToString('N')
$run=Join-Path $root ('artifacts/mobile-a5/w5/device-'+$Shape+'-'+$runId)
[void][IO.Directory]::CreateDirectory($run)
$steps=[ordered]@{};$record=[ordered]@{source=$BuildCommit;shape=$Shape;plan=$Plan;gpu=$Gpu;visualCapture=$VisualCaptureMode;avd=$f.name;serial=$serial;adbServerPort=[int]$adbPort;runId=$runId;startedUtc=[DateTime]::UtcNow;paksha=$apkRows;steps=$steps;offlineBeforeApp=$false;offlineAfterLastOperation=$null;guestOffline=$null;publicAppProbeAttempted=$false;publicAppProbeObserved=$false;guestSystemEgressMeasured=$false;ownedClosed=$false}
$adb=Join-Path $sdk 'platform-tools/adb.exe';$emu=Join-Path $sdk 'emulator/emulator.exe'
$mutex=[Threading.Mutex]::new($false,'Local\GlassNewsA5W5IsolatedEmulator')
$owned=$null;$eventTrace=$null;$locked=$false;$adbStarted=$false;$failed=$false
function W5PortsVacant {
 return !@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()|Where-Object {$ids -contains $_.Port}).Count
}
function Test-W5Owned {
 if(!$owned -or $owned.HasExited){return $false}
 $ownedName=@(& $adb -P $adbPort -s $serial emu avd name 2>$null)
 if($LASTEXITCODE -or @($ownedName|Where-Object {$_.Trim() -ceq $f.name}).Count -ne 1){return $false}
 $booted=& $adb -P $adbPort -s $serial shell getprop sys.boot_completed 2>$null
 return !$LASTEXITCODE -and $booted -and (Test-A5AvdIdentity $ownedName $f.name $booted)
}
function Invoke-W5Adb([string[]]$AdbArgs,[string]$File,[switch]$PermitNonzero,[ref]$ObservedExitCode){
 if(!(Test-W5Owned)){throw 'Owned AVD identity lost'}
 $lines=@(& $adb -P $adbPort -s $serial @AdbArgs 2>&1|ForEach-Object {"$_"})
 $code=$LASTEXITCODE
 if($null -ne $ObservedExitCode){$ObservedExitCode.Value=$code}
 $lines|Set-Content -LiteralPath (Join-Path $run $File) -Encoding utf8NoBOM
 if($code -and !$PermitNonzero){throw "ADB command failed (only owned $Shape); $File"}
 return ($lines -join [Environment]::NewLine)
}
function Confirm-W5LiveOffline{
 if(!(Test-W5Owned)){throw 'Owned AVD identity lost before offline operation'}
 $status=@(& $adb -P $adbPort -s $serial shell dumpsys connectivity | Select-String -Pattern '^\s*Active default network:'|ForEach-Object {$_.Line.Trim()})
 if($LASTEXITCODE -or ($status -join ' ') -cnotmatch '^Active default network:\s*(?:none|null|-1)\s*$'){
   $record.guestOffline=$null
   throw 'The isolated guest has an active default network or no connectivity evidence'
 }
 $record.guestOffline=$true
}
function Wait-W5StableServices([int]$samples){
 $until=(Get-Date).AddSeconds(50)
 $sampled=0;$previous=$null
 while((Get-Date) -lt $until){
   if(!(Test-W5Owned)){throw 'Owned guest was lost while waiting for stable services'}
   $now=@(& $adb -P $adbPort -s $serial shell pidof system_server 2>$null)
   $up=$LASTEXITCODE -eq 0 -and ($now -join '').Trim() -cmatch '^[1-9][0-9]{0,8}$'
   foreach($name in @('activity','package','connectivity')){
      $reply=@(& $adb -P $adbPort -s $serial shell service check $name 2>$null)
      if($LASTEXITCODE -or ($reply -join ' ') -notmatch ('Service '+$name+': found')){$up=$false}
   }
   if($up -and (($now -join '') -ceq $previous)){$sampled++}else{$sampled=if($up){1}else{0}}
   $previous=$now -join ''
   if($sampled -ge $samples){
     if(!$record.Contains('firstStableBinderProof')){$record['firstStableBinderProof']=@{utc=[DateTime]::UtcNow;samples=$sampled;systemServerPid=$previous}}
     $record['lastStableBinderProof']=@{utc=[DateTime]::UtcNow;samples=$sampled;systemServerPid=$previous;services=@('activity','package','connectivity');intervalMilliseconds=2000}
     Confirm-W5LiveOffline
     return
   }
   Start-Sleep -Milliseconds 2000
 }
 throw 'Stable guest binder readiness not established'
}
 . (Join-Path $PSScriptRoot 'android-device-w5-workloads.ps1')
if($VisualCaptureMode -ceq 'operator-png'){. (Join-Path $PSScriptRoot 'mobile-a5/w5-visual-operator-workload.ps1')}
if($Plan -ceq 'file-interop'){. (Join-Path $PSScriptRoot 'mobile-a5/w5-file-interop-workload.ps1')}
if($Plan -ceq 'lan-interop'){. (Join-Path $PSScriptRoot 'mobile-a5/w5-lan-interop-workload.ps1')}
if($Plan -ceq 'public-probe'){. (Join-Path $PSScriptRoot 'mobile-a5/w5-public-read-workload.ps1')}
if($Plan -ceq 'hinge-continuity'){. (Join-Path $PSScriptRoot 'mobile-a5/w5-hinge-continuity-workload.ps1')}
function Save-W5SystemFailure([string]$label){
 if($special -or !$owned -or $owned.HasExited -or $label -cnotmatch '^[a-z0-9-]+$'){return}
 $raw=@(& $adb -P $adbPort -s $serial emu avd name 2>$null)
 $k=$LASTEXITCODE
 $name=@($raw|ForEach-Object {$_.Trim()}|Where-Object {$_})
 if(!$k -and $name.Count -eq 2 -and $name[0] -ceq $f.name -and $name[1] -ceq 'OK'){
  & $adb -P $adbPort -s $serial logcat -b crash -b system -d -t 900 -v threadtime *> (Join-Path $run ($label+'-guest-system-failure.log'))
 }
}
function Do-W5Case([string]$label,[scriptblock]$action){
 try{
  Wait-W5StableServices 3
  $steps[$label+'-binder-before']=@{utc=[DateTime]::UtcNow;systemServerPid=$record.lastStableBinderProof.systemServerPid}
  Write-Host "$Shape $label started"
  & $action
  Write-Host "$Shape $label completed"
 }catch{
  Save-W5SystemFailure $label
  $script:failed=$true
  $steps[$label+'-failure']=@{result='FAIL';reason=$_.Exception.Message}
  Write-Warning "$Shape $label : $($_.Exception.Message)"
  Wait-W5StableServices 3
  $steps[$label+'-binder-after-failure']=@{utc=[DateTime]::UtcNow;systemServerPid=$record.lastStableBinderProof.systemServerPid}
 }
}
try{
 $locked=$mutex.WaitOne(0)
 if(!$locked -or !(W5PortsVacant)){throw 'Another W5 session is working or private ports are occupied'}
 $homes=Get-A5IsolatedAndroidHomes $run
 [void][IO.Directory]::CreateDirectory($homes.UserHome)
 $env:HOME=$run;$env:USERPROFILE=$run;$env:HOMEDRIVE='D:';$env:HOMEPATH=$run.Substring(2)
 $env:TEMP=Join-Path $run 'temp';$env:TMP=$env:TEMP
 [void][IO.Directory]::CreateDirectory($env:TEMP)
 $env:ANDROID_HOME=$sdk;$env:ANDROID_SDK_ROOT=$sdk;$env:ANDROID_SDK_HOME=$homes.SdkHome;$env:ANDROID_USER_HOME=$homes.UserHome
 $env:ANDROID_AVD_HOME=$avdHome;$env:ANDROID_EMULATOR_HOME=$homes.UserHome;$env:ANDROID_EMULATOR_ENABLE_METRICS='0'
 $env:ANDROID_ADB_SERVER_PORT=$adbPort;$env:ADB_MDNS_AUTO_CONNECT='0';$env:ADB_LOCAL_TRANSPORT_MAX_PORT='5554';$env:ANDROID_SERIAL=$serial
 foreach($k in @('ADB_SERVER_SOCKET','ADB_VENDOR_KEYS','JAVA_TOOL_OPTIONS','_JAVA_OPTIONS','JDK_JAVA_OPTIONS')){Remove-Item -LiteralPath ('Env:'+$k) -ErrorAction SilentlyContinue}
 $key=Join-Path $homes.UserHome 'adbkey'
 & $adb keygen $key *> (Join-Path $run 'synthetic-adb-keygen.log')
 if($LASTEXITCODE -or !(Test-Path -LiteralPath $key -PathType Leaf)){throw 'Synthetic ADB key generation failed'}
 $env:ADB_VENDOR_KEYS=$key
 & $adb -P $adbPort --one-device A5W5_SYNTHETIC_NO_USB start-server *> (Join-Path $run 'adb-start.log')
 if($LASTEXITCODE){throw 'Did not start private ADB server'}
 $adbStarted=$true
 $owned=Start-Process -FilePath $emu -ArgumentList @('-avd',$f.name,'-port',([string]$f.consolePort),'-read-only','-no-window','-no-snapshot','-no-audio','-no-boot-anim','-gpu',$Gpu,'-memory','4096') -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $run 'emulator.stdout.log') -RedirectStandardError (Join-Path $run 'emulator.stderr.log')
 $until=(Get-Date).AddSeconds(195)
 while((Get-Date) -lt $until -and !$owned.HasExited -and !(Test-W5Owned)){Start-Sleep -Seconds 2}
 if(!(Test-W5Owned)){throw 'Expected dedicated guest did not prove boot and identity'}
 $engineListener=Get-NetTCPConnection -LocalPort $f.consolePort -State Listen -ErrorAction Stop|Select-Object -First 1
 $engine=Get-Process -Id $engineListener.OwningProcess
 if($engine.Path -ine (Join-Path $sdk 'emulator/qemu/windows-x86_64/qemu-system-x86_64-headless.exe')){throw 'Only the headless emulator engine may run the tests'}
  $ownerPid=$engine.Id
 for($n=0;$n -lt 5 -and $ownerPid -ne $owned.Id;$n++){
  $procInfo=Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId = '+[int]$ownerPid) -Property ProcessId,ParentProcessId
  if(!$procInfo -or !$procInfo.ParentProcessId -or $procInfo.ParentProcessId -eq $ownerPid){break}
  $ownerPid=[int]$procInfo.ParentProcessId
 }
 if($ownerPid -ne $owned.Id){throw 'The console listener is not a child of the exclusively launched emulator.'}
 $record.headless=$true
 $record.enginePid=$engine.Id
 $record.ownedLauncherPid=$owned.Id
 $record.actualGraphics=@(Get-Content -LiteralPath (Join-Path $run 'emulator.stdout.log')|Where-Object {$_ -match 'Graphics backend:|emuglConfig_init:'})
 $api=(Invoke-W5Adb @('shell','getprop','ro.build.version.sdk') 'guest-api.log').Trim()
 if($api -cne '37'){throw 'Not the verified Android 17 SDK guest'}
 $record.api=$api
 if($special){
   if(!(Test-W5Owned)){throw 'Guest identity missing before scoped network status'}
   $record.initialGuestNetwork=@(& $adb -P $adbPort -s $serial shell dumpsys connectivity 2>$null|
     Where-Object {$_ -match '^\s*Active default network:\s*(\d+|none|null|-1)\s*$'}|ForEach-Object {$_.Trim()})
 }else{
   $before=Invoke-W5Adb @('shell','dumpsys','connectivity') 'guest-connectivity-before-airplane.log'
   $record.initialGuestNetwork=@($before -split '[\r\n]+'|Where-Object {$_ -match '^\s*Active default network:'})
 }
 [void](Invoke-W5Adb @('shell','cmd','connectivity','airplane-mode','enable') 'guest-airplane.log')
 [void](Invoke-W5Adb @('shell','svc','wifi','disable') 'guest-wifi.log')
 [void](Invoke-W5Adb @('shell','svc','data','disable') 'guest-data.log')
 $until=(Get-Date).AddSeconds(20);$proved=$false
 do{try{Confirm-W5LiveOffline;$proved=$true;break}catch{Start-Sleep -Milliseconds 800}}while((Get-Date) -lt $until)
 if(!$proved){throw 'Cannot isolate synthetic guest networking'}
 $record.offlineBeforeApp=$true
 $record.systemLogPolicy=if($special){'sanitized_workload_receipts_only'}else{'bounded_fresh_synthetic_guest_diagnostics'}
 # Bounded to the ownership lifetime; a running window captures any system-server exit
 # before recycled buffers can overwrite its crash. This is a fresh owned guest, not a real device.
 if(!$special){
  $eventTrace=Start-Process -FilePath $adb -ArgumentList @('-P',$adbPort,'-s',$serial,'logcat','-b','system','-b','crash','-b','events','-v','threadtime','ActivityManager:I','AndroidRuntime:E','lmkd:I','Watchdog:I','am_crash:I','am_kill:I','am_proc_died:I','SystemServerTiming:I','*:S') -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $run 'guest-system-trace-window.log') -RedirectStandardError (Join-Path $run 'guest-system-trace-error.log')
 }
 Wait-W5StableServices 6
 if($Plan -ceq 'baseline'){
  $first=$record.lastStableBinderProof.systemServerPid
  $samples=[Collections.Generic.List[object]]::new()
  for($j=0;$j -lt 17;$j++){
   Confirm-W5LiveOffline
   $now=(Invoke-W5Adb @('shell','pidof','system_server') ('baseline-pid-'+$j+'.log') -PermitNonzero).Trim()
   $samples.Add([ordered]@{utc=[DateTime]::UtcNow;systemServerPid=$now})
   Start-Sleep -Seconds 2
  }
  $stable=@($samples|Where-Object systemServerPid -CNE $first).Count -eq 0
  $record.installed=$false
  $steps.guestControl=@{result=if($stable){'STABLE_NO_APK'}else{'SYSTEM_PID_CHANGED'};initialPid=$first;observations=$samples.ToArray();noAppInstalled=$true}
  if(!$stable){$failed=$true}
 }elseif($Plan -ceq 'bare-rotate'){
  $record.installed=$false
  Do-W5Case 'bare-rotate' {
   if((Invoke-W5Adb @('shell','pm','list','packages',$package) 'control-packages.log').Trim()){
    throw 'Control must be free of both packages'
   }
   $record.freshGuestNoGlassNews=$true
   $before=$record.lastStableBinderProof.systemServerPid
   # The launcher may stay portrait under a rotation lock. Use the stock
   # Settings activity as a rotatable foreground task without installing APKs.
   $open=Invoke-W5Adb @('shell','am','start','-W','-a','android.settings.SETTINGS','-p','com.android.settings') 'control-settings.log'
   if($open -cnotmatch '(?m)^Status: ok\s*$' -or $open -cnotmatch '(?m)^Activity: com\.android\.settings/'){
    throw 'Stock Settings did not open'
   }
   $steps.controlActivity='com.android.settings'
   Start-Sleep -Seconds 2
   $initial=(Invoke-W5Adb @('shell','wm','user-rotation') 'control-orientation.log').Trim()
   if($initial -cne 'free'){throw 'Control rotation is not initially free'}
   try{
    [void](Invoke-W5Adb @('shell','wm','user-rotation','lock','1') 'control-turn.log')
    Start-Sleep -Seconds 5
    $after=(Invoke-W5Adb @('shell','pidof','system_server') 'control-pid.log' -PermitNonzero).Trim()
    if($after -cne $before){
     Save-W5SystemFailure 'rotation-control'
     throw 'Guest system process changed without application installed'
    }
    $observed=(Invoke-W5Adb @('shell','wm','user-rotation') 'control-observed.log').Trim()
    if($observed -cne 'lock 1'){throw 'No rotation request confirmation'}
    $steps.controlRotation='LOCK_CONFIRMED_ONLY'
   }finally{
    if(Test-W5Owned){[void](Invoke-W5Adb @('shell','wm','user-rotation','free') 'control-free.log' -PermitNonzero)}
   }
  }
 }elseif($Plan -ceq 'bare-screen'){
  $record.installed=$false
  Do-W5Case 'bare-screen' {
   Get-W5ScreenDiagnostics 'bare-screen'
  }
 }elseif($Plan -ceq 'fold-state'){
  $record.installed=$false
  foreach($posture in @('unfolded','folded')){
   Do-W5Case ("hinge-$posture") {$steps["hinge-$posture"]=Get-W5FoldProof $posture}
  }
  if($steps['hinge-unfolded'] -and $steps['hinge-folded'] -and
     $steps['hinge-unfolded'].stateId -ceq $steps['hinge-folded'].stateId){throw 'Hinge states did not differ'}
 }else{
 $already=(Invoke-W5Adb @('shell','pm','list','packages',$package) 'fresh-owned-guest-package-check.log').Trim()
 if($already){throw 'App/test package already exists; do not clear an existing profile or run against it'}
 $record.freshGuestNoGlassNews=$true
 foreach($i in 0,1){
  $s=Invoke-W5Adb @('install','-t',(Join-Path $build $apkRel[$i])) ('install-'+$i+'.log')
  if($s -notmatch '(?m)^Success\s*$'){throw 'No successful installation response from the scoped AVD'}
 }
 $record.installed=$true
 if($Plan -ceq 'inspect'){
  Do-W5Case 'cold-screen' {Invoke-W5ColdScreenDiagnostics}
 }elseif($Plan -ceq 'startup'){
  Do-W5Case 'startup-observation' {Invoke-W5StartupObservation}
 }elseif($Plan -ceq 'file-interop'){
  Do-W5Case 'file-interop' {
   Invoke-W5FileInterop
   $fileResult=$steps['file-interop']
   if($fileResult.result -cnotin @('PASS','ANDROID_PASS_DESKTOP_RETURN_NOT_RUN') -or $fileResult.desktopReturn -cne 'NOT_RUN'){
    throw 'Android file interoperability has no passing scoped receipt (desktop return is separately verified)'
   }
   $fileResult.result='ANDROID_PASS_DESKTOP_RETURN_NOT_RUN'
  }
 }elseif($Plan -ceq 'lan-interop'){
  Do-W5Case 'lan-interop' {Invoke-W5OwnedLanSession}
 }elseif($Plan -ceq 'public-probe'){
  Do-W5Case 'public-probe' {Invoke-W5OwnedPublicSession}
 }elseif($Plan -ceq 'dns-only'){
  Do-W5Case 'dns-only' {Invoke-W5DnsDiagnostic}
 }elseif($Plan -ceq 'hinge-continuity'){
  Do-W5Case 'hinge-continuity' {Invoke-W5HingeContinuity}
 }else{
 if($Plan -cin @('all','phone-ui')){
 $testSource=Get-Content -LiteralPath (Join-Path $build $proof.classes.GlassNewsMobileSmokeTest.path) -Raw
 $expected=@([regex]::Matches($testSource,'@Test\s+public\s+void\s+(\w+)\s*\(')|ForEach-Object {$_.Groups[1].Value})
 if($expected.Count -lt 5 -or @($expected | Sort-Object -Unique).Count -ne $expected.Count){throw 'Expected five or more unambiguous smoke tests'}
 Confirm-W5LiveOffline
 $raw=@(& $adb -P $adbPort -s $serial shell am instrument -w -r -e a5RunId $runId -e class "$package.GlassNewsMobileSmokeTest" "$testPackage/androidx.test.runner.AndroidJUnitRunner" 2>&1 | ForEach-Object {"$_"})
 $ex=$LASTEXITCODE
 $raw|Set-Content -LiteralPath (Join-Path $run 'smoke.instrumentation.log') -Encoding utf8NoBOM
 if($ex -ne 0 -or !(Test-W5Owned) -or !(Test-A5SmokeStream $raw $expected $runId)){throw 'Device did not prove its full smoke case set and nonce: see original smoke instrumentation'}
 $steps.smoke=@{result='PASS';cases=$expected;runId=$runId}
 Write-Host "$Shape smoke passed $($expected.Count) cases"
 } else {
  $steps.smoke=@{result='NOT_RUN_BY_PLAN';reason='separate smoke run'}
 }
 if($Shape -ceq 'phone' -and $Plan -cin @('all','phone-notice')){
  Do-W5Case 'notification' {
   Invoke-W5Lifecycle 'notification-deny' ([Guid]::NewGuid().ToString('N'))
  }
 }else{$steps.notification=@{result='NOT_RUN_BY_PLAN'}}
 if($Shape -ceq 'phone' -and $Plan -cin @('all','phone-ui','phone-recovery')){
  Do-W5Case 'process-recovery' {Invoke-W5Recovery}
 }
 if($Shape -ceq 'phone' -and $Plan -cin @('all','phone-ui','phone-rotate')){
  Do-W5Case 'rotate-activity' {Invoke-W5Lifecycle 'rotate-phone' ([Guid]::NewGuid().ToString('N'))}
 }
 if($Plan -cin @('all','phone-ui','matrix','phone-rotate')){
 if($Shape -cin @('phone','tablet')){
  if($Plan -cne 'phone-rotate'){Do-W5Case 'visual-matrix' {Invoke-W5Visual 'matrix'}}
  if($Shape -ceq 'phone' -and $Plan -cne 'matrix'){Do-W5Case 'visual-rotate' {Invoke-W5Visual 'rotate'}}
 }else{
  foreach($posture in @('unfolded','folded')){
    Do-W5Case "visual-$posture" {
      $proofOfPosture=Get-W5FoldProof $posture
      $steps["hinge-$posture"]=$proofOfPosture
      Invoke-W5Visual 'posture' $posture $proofOfPosture.observed
    }
  }
 }
 }
 if($Plan -cin @('all','phone-ui','monkey')){Do-W5Case 'monkey' {Invoke-W5Monkey}}
 }
 }
}catch{
 $failed=$true;$record.failure=$_.Exception.Message
 Write-Warning "W5 device gate: $($_.Exception.Message)"
}finally{
 if($record.offlineBeforeApp -and $owned -and !$owned.HasExited){
  try{Confirm-W5LiveOffline;$record.offlineAfterLastOperation=$true}catch{$record.offlineAfterLastOperation=$null}
 }
 if($eventTrace){
   if(!$eventTrace.HasExited){$eventTrace.Kill($true);[void]$eventTrace.WaitForExit(5000)}
   $eventTrace.Dispose()
 }
 if($owned -and !$owned.HasExited){$owned.Kill($true);[void]$owned.WaitForExit(10000)}
 if($adbStarted){& $adb -P $adbPort kill-server *> (Join-Path $run 'adb-stop.log')}
 for($i=0;$i -lt 16;$i++){if(W5PortsVacant){$record.ownedClosed=$true;break};Start-Sleep -Milliseconds 400}
 if($locked){$mutex.ReleaseMutex()};$mutex.Dispose()
 $record.finishedUtc=[DateTime]::UtcNow
 $record.result=if($failed -or !$record.ownedClosed){
  'INCOMPLETE_OR_FAILED'
 }elseif($Plan -cin @('baseline','bare-screen','bare-rotate','fold-state','inspect','startup','dns-only')){
  'DIAGNOSTIC_COLLECTED_NOT_PRODUCT_ACCEPTANCE'
 }elseif($Plan -ceq 'file-interop'){
  'ANDROID_PASS_DESKTOP_RETURN_NOT_RUN'
 }elseif($Plan -ceq 'hinge-continuity' -and $steps.'hinge-continuity'.result -cne 'PASS'){
  'ACTUAL_HINGE_UI_CONTINUITY_PASS_PNG_NOT_VERIFIED'
 }elseif($Plan -ceq 'matrix'){
  'COLLECTED_PENDING_INDEPENDENT_VISUAL_VALIDATION'
 }elseif($Plan -ceq 'monkey' -and $steps.monkey.result -ne 'PASS'){
  'EVENTS_ONLY_NO_MAIN_VIEW_ACCEPTANCE'
 }else{'PASS'}
 $record|ConvertTo-Json -Depth 10|Set-Content -LiteralPath (Join-Path $run 'w5-device-receipt.json') -Encoding utf8NoBOM
 Get-Content -LiteralPath (Join-Path $run 'w5-device-receipt.json')
 Write-Output ('Evidence: '+$run)
}
if($failed -or !$record.ownedClosed){exit 2}
