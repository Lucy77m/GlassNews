# Loaded only by the W5 verified, exclusively-owned AVD session.
function Invoke-W5Instrument([string]$label,[string]$class,[string]$method,[string]$id,[string[]]$extra,[string]$path){
  if($id -cnotmatch '^[a-f0-9]{32}$' -or $class -cnotin @('GlassNewsMobileLifecycleTest','GlassNewsMobileVisualMatrixTest','GlassNewsMobileStartupDiagnosticTest')){throw 'Invalid W5 instrumentation selection'}
  Confirm-W5LiveOffline
  $lines=@(& $adb -P $adbPort -s $serial shell am instrument -w -r -e a5RunId $id -e class "$package.$class#$method" @extra "$testPackage/androidx.test.runner.AndroidJUnitRunner" 2>&1 | ForEach-Object {"$_"})
  $ex=$LASTEXITCODE
  $lines|Set-Content -LiteralPath $path -Encoding utf8
  $all=$lines -join [Environment]::NewLine
  $passed=$ex -eq 0 -and $all -match '(?m)^INSTRUMENTATION_CODE: -1\s*$' -and $all -match 'OK \(1 test\)' -and
    @($lines | Where-Object {$_ -cmatch '^INSTRUMENTATION_STATUS_CODE: 1\s*$'}).Count -eq 1 -and
    @($lines | Where-Object {$_ -cmatch '^INSTRUMENTATION_STATUS_CODE: 0\s*$'}).Count -eq 1 -and
    @($lines|Where-Object {$_ -ceq "INSTRUMENTATION_STATUS: class=$package.$class"}).Count -ge 1 -and
    @($lines|Where-Object {$_ -ceq "INSTRUMENTATION_STATUS: test=$method"}).Count -ge 1 -and
    $all -notmatch '(?m)^INSTRUMENTATION_(?:FAILED|ABORTED)|^FAILURES!!!|^INSTRUMENTATION_STATUS_CODE: -'
  if(!$passed){throw "Isolated actual device $label did not produce a passing non-skipped instrumentation event; see log"}
  return ,$lines
}
function Invoke-W5Lifecycle([string]$phase,[string]$id,[string]$prior='',[switch]$RecoveredSystemRetry){
  $methods=@{'notification-deny'='deniesNotificationsThroughSystemPrompt';seed='seedRecoveryFixture';verify='verifyRecoveryFixture';'rotate-phone'='rotatesPhoneWithoutLosingSettingsView'}
  if(!$methods.ContainsKey($phase)){throw 'Unknown lifecycle phase'}
  $extra=@('-e','a5Fixture','owned-avd','-e','a5LifecyclePhase',$phase)
  if($phase -ceq 'verify'){
    if($prior -cnotmatch '^[1-9][0-9]{0,8}$'){throw 'Missing specific stopped package process'}
    $extra+=@('-e','a5PreviousPid',$prior)
  }
  if($RecoveredSystemRetry -and $phase -cne 'verify'){throw 'Only read-only verification can be retried after an independently witnessed guest system restart'}
  $logTag=if($RecoveredSystemRetry){'verify-after-system-restart'}else{$phase}
  $lines=Invoke-W5Instrument $phase 'GlassNewsMobileLifecycleTest' $methods[$phase] $id $extra (Join-Path $run "$logTag.instrumentation.log")
  $prefix="INSTRUMENTATION_STATUS: a5Lifecycle=A5_LIFECYCLE:" + $phase + ':' + $id + ':'
  $marks=@($lines|Where-Object {$_.StartsWith($prefix,[StringComparison]::Ordinal)})
  if($marks.Count -ne 1 -or $marks[0].Substring($prefix.Length) -cnotmatch '^[1-9][0-9]{0,8}$'){throw "Lifecycle $phase no valid guest receipt"}
  $steps["lifecycle-$logTag"]=@{runId=$id;result='PASS';guestPid=$marks[0].Substring($prefix.Length)}
}
function Invoke-W5Recovery{
  $id=[Guid]::NewGuid().ToString('N')
  Invoke-W5Lifecycle 'seed' $id
  $seedDbBytes=Measure-W5SyntheticSqlite 'after-seed'
  Wait-W5StableServices 3
  [void](Invoke-W5Adb @('shell','am','start','-W','-n',"$package/.MainActivity") 'recovery-start-before.log')
  $prior=(Invoke-W5Adb @('shell','pidof',$package) 'recovery-pid-before.log').Trim()
  if($prior -cnotmatch '^[1-9][0-9]{0,8}$'){throw 'Remote process before test was not unique to the synthetic installed app'}
  $systemBeforeStop=$record.lastStableBinderProof.systemServerPid
  [void](Invoke-W5Adb @('shell','am','force-stop',$package) 'recovery-force-stop.log')
  Confirm-W5LiveOffline
  $after=@(& $adb -P $adbPort -s $serial shell pidof $package 2>$null)
  $exit=$LASTEXITCODE
  if($exit -ne 1 -or ($after -join '').Trim()){throw 'Package force-stop not witnessed by absence of PID'}
  $proofOfStop=@{previousProcess=$prior;processAbsentAfterForceStop=$true;syntheticNonce=$id
     ownedNativeSqliteBytesAfterSeed=$seedDbBytes;systemServerPidBeforeStop=$systemBeforeStop;originalVerification='NOT_RUN'}
  $steps['recovery-process-proof']=$proofOfStop
  Wait-W5StableServices 6
  $beforeVerify=$record.lastStableBinderProof.systemServerPid
  $proofOfStop.systemServerPidBeforeVerify=$beforeVerify
  $verifiedKey='lifecycle-verify'
  try {
   Invoke-W5Lifecycle 'verify' $id $prior
   $proofOfStop.originalVerification='PASS'
  }catch{
   $original=$_.Exception.Message
   $proofOfStop.originalVerification='FAIL'
   $proofOfStop.originalReason=$original
   Save-W5SystemFailure 'recovery-verify-original'
   Wait-W5StableServices 6
   $newSystem=$record.lastStableBinderProof.systemServerPid
   if($newSystem -ceq $beforeVerify){throw "Original recovery verification failed without a proved Android system restart: $original"}
   $proofOfStop.systemServerPidAfterFailedVerify=$newSystem
   $proofOfStop.sameOwnedGuestAfterSystemRestart=$true
   $proofOfStop.retryVerification='NOT_RUN'
   $script:failed=$true # Keep the original failed gate even when same-nonce recovery is demonstrated.
   $verifiedKey='lifecycle-verify-after-system-restart'
   try{
    Invoke-W5Lifecycle 'verify' $id $prior -RecoveredSystemRetry
    $proofOfStop.retryVerification='PASS'
   }catch{
    $proofOfStop.retryVerification='FAIL'
    throw
   }
  }
  if($steps[$verifiedKey].guestPid -ceq $prior){throw 'Restore must be in a demonstrably new process'}
  $proofOfStop.newProcess=$steps[$verifiedKey].guestPid
  $proofOfStop.ownedNativeSqliteBytesAfterReopen=Measure-W5SyntheticSqlite 'after-reopen'
  $proofOfStop.guestSystemRestartObserved=($systemBeforeStop -cne $beforeVerify -or [bool]$proofOfStop.sameOwnedGuestAfterSystemRestart)

}
function Read-W5Asset([string]$id,[string]$name,[string]$directory){
  if($id -cnotmatch '^[a-f0-9]{32}$' -or $name -cnotmatch '^(?:receipt\.json|[a-zA-Z0-9-]{4,110}\.png)$'){throw 'Unexpected guest proof path'}
  Confirm-W5LiveOffline
  $local=Join-Path $directory $name
  if(Test-Path -LiteralPath $local){throw 'Never overwrite local guest evidence'}
  $serverAtStart=$record.lastStableBinderProof.systemServerPid
  try{Get-W5AdbRaw @('run-as',$package,'cat',("files/a5/$id/$name")) $local}
  catch{
   $transferFailure=$_.Exception.Message
   Wait-W5StableServices 6
   $serverRestored=$record.lastStableBinderProof.systemServerPid
   if($serverAtStart -ceq $serverRestored -or (Test-Path -LiteralPath $local)){throw "Original guest asset transfer failed: $transferFailure"}
   $steps["visual-copy-resumed-$id"]=@{result='RESUMED_AFTER_GUEST_SYSTEM_RESTART';before=$serverAtStart;after=$serverRestored}
   Get-W5AdbRaw @('run-as',$package,'cat',("files/a5/$id/$name")) $local
  }
}
function Get-W5AdbRaw([string[]]$remote,[string]$local) {
  Confirm-W5LiveOffline
  if(Test-Path -LiteralPath $local){throw 'Never overwrite local guest evidence'}
  $si=[Diagnostics.ProcessStartInfo]::new()
  $si.FileName=$adb;$si.UseShellExecute=$false;$si.CreateNoWindow=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
  foreach($p in (@('-P',$adbPort,'-s',$serial,'exec-out')+$remote)){$si.ArgumentList.Add($p)}
  $proc=[Diagnostics.Process]::Start($si)
  try{
    $err=$proc.StandardError.ReadToEndAsync()
    $saved=Join-Path $run ('transfer-'+[Guid]::NewGuid().ToString('N')+'.part')
    $dst=[IO.File]::Open($saved,[IO.FileMode]::CreateNew)
    try{
      $cp=$proc.StandardOutput.BaseStream.CopyToAsync($dst)
      if(!$cp.Wait(22000)){ $proc.Kill($true); throw 'Guest evidence transfer exceeded allowed window'}
    }finally{$dst.Dispose()}
    if(!$proc.WaitForExit(4000)){ $proc.Kill($true);throw 'Guest evidence ADB process did not finish'}
    if($proc.ExitCode -or !$err.Result.Trim().Equals('') -or (Get-Item -LiteralPath $saved).Length -le 0){throw 'Raw guest asset pull did not succeed; any partial output stays separate'}
    Confirm-W5LiveOffline
    [IO.File]::Move($saved,$local)
  }finally{$proc.Dispose()}
}
function Invoke-W5Visual([string]$mode,[string]$posture='', [string]$observed=''){
  if($mode -cnotin @('matrix','rotate','posture')){throw 'Unexpected W5 visual mode'}
  if($mode -ceq 'posture' -and ($posture -cnotin @('folded','unfolded') -or !$observed)){throw 'No actual emulator hinge state'}
  $id=[Guid]::NewGuid().ToString('N')
  $folder=Join-Path (Join-Path $root 'artifacts/mobile-a5/screens') "$Shape-$mode-$id"
  if(Test-Path -LiteralPath $folder){throw 'Duplicate visual run evidence directory'}
  [void][IO.Directory]::CreateDirectory($folder)
  $extra=@('-e','a5SourceCommit',$BuildCommit,'-e','a5Shape',$Shape,'-e','a5VisualMode',$mode)
  if($mode -ceq 'posture'){$extra+=@('-e','a5Posture',$posture)}
  if($TabletPaperProbe){$extra+=@('-e','a5TabletPaperProbe','1')}
  $device=[ordered]@{runId=$id;sourceCommit=$BuildCommit;shape=$Shape;mode=$mode;avdName=$f.name;serial=$serial;adbServerPort=[int]$adbPort;api=37;ownedEmulator=$true;privateProfile=$true;guestOffline=$true;appApkSha256=$apkRows[0].sha256;testApkSha256=$apkRows[1].sha256}
  if($mode -ceq 'posture'){$device.posture=$posture;$device.observedAndroidDeviceState=$observed}
  if($VisualCaptureMode -ceq 'operator-png'){$device.captureMode='operator-png'}
  $device|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $folder 'device.json') -Encoding utf8NoBOM
  if($VisualCaptureMode -ceq 'operator-png'){
    $lines=Invoke-W5VisualOperatorInstrumentation $id $mode $posture $folder
  }else{
    $lines=Invoke-W5Instrument "$Shape-$mode-$posture" 'GlassNewsMobileVisualMatrixTest' 'capturesActualAndroidScreensFromSettings' $id $extra (Join-Path $folder 'instrumentation.log')
  }
  $k=@{matrix=40;rotate=3;posture=2}[$mode]
  $prefix="INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_PASS:" + $id + ':' + $k + ':'
  $marks=@($lines | Where-Object {$_.StartsWith($prefix,[StringComparison]::Ordinal)})
  if($marks.Count -ne 1){throw 'Visual runner did not emit its finalized evidence identity'}
  # After JUnit has finalized the nonce-hashed files, Android's task-preview worker may
  # restart system_server. Keep this same read-only AVD and profile; never reinstall/reseed.
  $startPid=$record.lastStableBinderProof.systemServerPid
  Wait-W5StableServices 6
  $steps["visual-transport-$id"]=@{
    source=$BuildCommit;fixtureRetained=$true;guestOfflineRechecked=$true;pidBeforeInstrument=$startPid
    pidAtTransport=$record.lastStableBinderProof.systemServerPid;verifiedGuestHashStatus=$marks[0]
  }
  Read-W5Asset $id 'receipt.json' $folder
  $receipt=Join-Path $folder 'receipt.json'
  if((Get-FileHash -LiteralPath $receipt).Hash -ine $marks[0].Substring($prefix.Length)){throw 'Guest receipt bytes differ from actual instrumentation marker'}
  $j=Get-Content -LiteralPath $receipt -Raw|ConvertFrom-Json
  if($j.runId -cne $id -or $j.sourceCommit -cne $BuildCommit -or $j.shape -cne $Shape -or $j.mode -cne $mode -or $j.outcome -cne 'PASS' -or @($j.screenshots).Count -ne $k){throw 'Unexpected guest visual configuration'}
  foreach($entry in $j.screenshots){
    if($entry.bytes -lt 1 -or $entry.bytes -gt 20000000 -or $entry.sha256 -cnotmatch '^[a-f0-9]{64}$'){throw 'Invalid owned guest PNG descriptor'}
    if($VisualCaptureMode -cne 'operator-png'){Read-W5Asset $id $entry.file $folder}
    elseif($entry.file -cnotmatch '^[a-zA-Z0-9-]{4,110}.png$'){throw 'Unexpected host console visual frame leaf'}
    $local=Join-Path $folder $entry.file
    if((Get-Item -LiteralPath $local).Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $local).Hash -ine $entry.sha256){throw 'Guest screenshot differs from raw bytes receipt'}
  }
  $steps["visual-$mode-$posture"]=@{result='COLLECTED';screenshots=$k;directory=$folder;source=$BuildCommit;captureMode=$VisualCaptureMode}
}
function Invoke-W5Monkey {
 Confirm-W5LiveOffline
 $priorUi=@($steps.Keys |Where-Object {$_ -match '^visual-(?:matrix|rotate|posture)-' -and $steps[$_].result -ceq 'COLLECTED'})
 $uiWitness=if($priorUi.Count){'real visual work in this guest'}elseif(
    ($steps.Contains('lifecycle-notification-deny') -and $steps['lifecycle-notification-deny'].result -ceq 'PASS') -or
    ($steps.Contains('lifecycle-seed') -and $steps['lifecycle-seed'].result -ceq 'PASS')
 ){ 'real Settings work in this guest' }else{''}
 if(!$uiWitness){
   # Keep standalone stress independent of the separate rotation gate. The seed
   # goes through onboarding and verifies a committed synthetic Settings value.
   if($Shape -ceq 'phone'){
    Invoke-W5Lifecycle 'seed' ([Guid]::NewGuid().ToString('N'))
    Wait-W5StableServices 6
   }
   Invoke-W5StartupObservation
   if($steps['startup-observation'].appShellWithMainAndNoOnboarding){
    $uiWitness='same-guest Android WebView main route and native SQLite'
   }
 }
 if(!$uiWitness){
   $steps.monkey=@{result='NOT_RUN';reason='same owned guest did not prove an unobstructed product view'}
   throw 'No actual foreground product view was available for meaningful Monkey events'
 }
 Wait-W5StableServices 6
 $beforeSystem=$record.lastStableBinderProof.systemServerPid
 [void](Invoke-W5Adb @('shell','am','start','-W','-n',"$package/.MainActivity") 'monkey-main-view-launch.log')
 $beforeApp=(Invoke-W5Adb @('shell','pidof',$package) 'monkey-target-pid-before.log').Trim()
 if($beforeApp -cnotmatch '^[1-9][0-9]{0,8}$'){throw 'No unique target App PID before Monkey'}
 # Android 17 reports mCurrentFocus in the display dump. A cold launch can
 # finish before the window transition has given MainActivity input focus.
 $focusPattern='^\s*mCurrentFocus=Window\{[^}]*\s'+[regex]::Escape($package)+'/\S*MainActivity\}'
 $focusWait=[Diagnostics.Stopwatch]::StartNew()
 do{
   Confirm-W5LiveOffline
   $focused=@(& $adb -P $adbPort -s $serial shell dumpsys window displays |
     Where-Object {$_ -cmatch '^\s*mCurrentFocus='})
   if($LASTEXITCODE){throw 'Cannot read guest display focus'}
   if($focused.Count -eq 1 -and $focused[0] -cmatch $focusPattern){break}
   Start-Sleep -Milliseconds 400
 }while($focusWait.Elapsed.TotalSeconds -lt 10)
 $focused | Set-Content -LiteralPath (Join-Path $run 'monkey-focus.log')
 if($focused.Count -ne 1 -or $focused[0] -cnotmatch $focusPattern){throw 'No observed real foreground App window before Monkey'}
 $started=(Invoke-W5Adb @('shell',"date '+%m-%d %H:%M:%S.000'") 'monkey-guest-log-window-start.log').Trim()
 if($started -cnotmatch '^\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$'){throw 'Guest clock did not produce a trustworthy log-window bound'}
 $monkeyExit=$null
 # This phone has no hardware keyboard lid. Flip events attempted a protected
 # input device, and the non-verbose run omitted the terminal completion line.
 $logs=Invoke-W5Adb @('shell','monkey','-v','-p',$package,'-s','20261219','--throttle','90','--pct-syskeys','0','--pct-appswitch','0','--pct-flip','0','120') 'monkey.log' -PermitNonzero -ObservedExitCode ([ref]$monkeyExit)
 $injected=[regex]::Match($logs,'(?m)^Events injected: (?<n>\d+)\s*$')
 Wait-W5StableServices 3
 $afterSystem=$record.lastStableBinderProof.systemServerPid
 $afterApp=(Invoke-W5Adb @('shell','pidof',$package) 'monkey-target-pid-after.log' -PermitNonzero).Trim()
 $crash=Invoke-W5Adb @('logcat','-b','crash','-d','-T',$started,'-v','brief') 'monkey-guest-crash-window.log'
 $bounded=Invoke-W5Adb @('logcat','-d','-T',$started,'-v','threadtime','ActivityManager:I','AndroidRuntime:E','StrictMode:I','*:S') 'monkey-guest-anr-strictmode-window.log'
 $badApp=$logs -match ('(?im)(?:CRASH|ANR).{0,30}'+[regex]::Escape($package)) -or
   $crash -match ('Process: '+[regex]::Escape($package)+'(?:,|\s)') -or $bounded -match ('ANR in '+[regex]::Escape($package)+'\b')
 $badSystem=$beforeSystem -cne $afterSystem -or $crash -match '(?i)(?:>>> system_server <<<|Crash.*system_server|Process: system_server|FATAL EXCEPTION IN SYSTEM PROCESS)'
 $strict=@($bounded -split '[\r\n]+'|Where-Object {$_ -match 'StrictMode.*(?:violation|policy)'})
 $appIdReg=if($afterApp -cmatch '^[1-9][0-9]{0,8}$'){"(?:$beforeApp|$afterApp)"}else{$beforeApp}
 $strictApp=@($strict|Where-Object {$_ -match ('^\S+\s+\S+\s+'+$appIdReg+'\s+')}).Count
 $done=$monkeyExit -eq 0 -and $injected.Success -and $injected.Groups['n'].Value -ceq '120' -and $logs -match 'Monkey finished' -and $logs -notmatch '(?im)Monkey aborted|Injection Failed|Permission denied'
 $steps.monkey=@{result=if($done -and !$badApp -and !$badSystem){'PASS'}else{'FAIL'};seed=20261219;requestedEvents=120
  injectedEvents=$injected.Groups['n'].Value;terminalExitCode=$monkeyExit;complete=$done;foregroundProof=$uiWitness
  appCrashOrAnr=$badApp;guestSystemFault=$badSystem;appObservedStrictModeLines=$strictApp;allGuestStrictModeLines=$strict.Count
  fromGuestClock=$started;appTarget=$package;systemPidBefore=$beforeSystem;systemPidAfter=$afterSystem}
 if(!$done -or $badApp -or $badSystem){throw 'Monkey did not complete with exact event count, process exit 0, and no app/system fault.'}
}

function Get-W5RealScreen([string]$stem) {
  if($stem -cnotin @('bare-screen','cold-screen')){throw 'Unexpected synthetic display diagnostic'}
  $raw=Join-Path $run "$stem-raw.bin"
  Get-W5AdbRaw @('screencap','-p') $raw
  $fh=[IO.File]::OpenRead($raw)
  try {
    $h=[byte[]]::new(24)
    if($fh.Read($h,0,24) -ne 24 -or [Convert]::ToHexString($h,0,8) -cne '89504E470D0A1A0A' -or
        [Text.Encoding]::ASCII.GetString($h,12,4) -cne 'IHDR'){throw 'Android screencap did not return a valid PNG header; see preserved *-raw.bin'}
    $width=([int64]$h[16] -shl 24) + ([int64]$h[17] -shl 16) + ([int64]$h[18] -shl 8) + [int64]$h[19]
    $height=([int64]$h[20] -shl 24) + ([int64]$h[21] -shl 16) + ([int64]$h[22] -shl 8) + [int64]$h[23]
    if($width -lt 240 -or $height -lt 240){throw 'Android screencap did not return actual display size'}
  }finally{$fh.Dispose()}
  $output=Join-Path $run "$stem-synthetic-guest.png"
  [IO.File]::Move($raw,$output)
  return @{result='COLLECTED_DIAGNOSTIC_ONLY';width=$width;height=$height;bytes=(Get-Item -LiteralPath $output).Length;sha256=(Get-FileHash -LiteralPath $output).Hash.ToLowerInvariant()}
}
function Invoke-W5ColdScreenDiagnostics {
  [void](Invoke-W5Adb @('shell','am','start','-W','-n',"$package/.MainActivity") 'cold-screen-start.log')
  Start-Sleep -Seconds 10
  $appPid=(Invoke-W5Adb @('shell','pidof',$package) 'cold-screen-pid.log').Trim()
  if($appPid -cnotmatch '^[1-9][0-9]{0,8}$'){throw 'The normal launcher did not produce exactly one target process'}
  $provider=Invoke-W5Adb @('shell','dumpsys','webviewupdate') 'cold-screen-webview.log'
  $providerLine=@($provider -split '[\r\n]+' |Where-Object {$_ -match 'Current WebView package'})|Select-Object -First 1
  Confirm-W5LiveOffline
  $appLog=@(& $adb -P $adbPort -s $serial logcat -b main -d -t 1000 --pid $appPid -v threadtime 'Capacitor/Console:I' 'Capacitor:V' 'Capacitor/Plugin:V' 'chromium:W' 'SQLiteLog:V' 'AndroidRuntime:E' 'com.getcapacitor.community.database.sqlite.RetHandler:V' 'com.getcapacitor.community.database.sqlite.CapacitorSQLitePlugin:V' '*:S' 2>&1|ForEach-Object {"$_"})
  $appLogExit=$LASTEXITCODE
  # Keep only an ordered category trace (no raw SQL, database rows, full URLs or native arguments).
  $events=foreach($line in $appLog){
   if($line -match '(?i)(?:pluginId:|pluginId=)\s*CapacitorSQLite\b.*?(?:methodName:|methodName=)\s*(?<phase>checkConnectionsConsistency|isConnection|createConnection|retrieveConnection|open|execute|query|run|executeSet|closeConnection)\b'){
     "SQLITE_METHOD $($Matches.phase)"
   }
   if($line -match '(?i)PRAGMA journal_mode\s*=\s*WAL'){ 'SQLITE_REQUEST journal-mode-set' }
   elseif($line -match '(?i)PRAGMA foreign_keys\s*=\s*ON'){ 'SQLITE_REQUEST foreign-keys-on' }
   elseif($line -match '(?i)PRAGMA journal_mode(?!\s*=)'){ 'SQLITE_REQUEST journal-mode-read' }
   elseif($line -match '(?i)PRAGMA foreign_keys(?!\s*=)'){ 'SQLITE_REQUEST foreign-keys-read' }
   if($line -match '(?i)queries can be performed.*(?:query|rawQuery)|execute.*queries.*rawQuery'){ 'SQLITE_ERROR statement-returned-rows-in-exec' }
   elseif($line -match '(?i)SQLITE_CANTOPEN|cannot open database|unable to open database|SQLiteCantOpenDatabaseException'){ 'SQLITE_ERROR cannot-open' }
   elseif($line -match '(?i)UnsatisfiedLinkError|dlopen failed'){ 'SQLITE_ERROR native-load' }
   elseif($line -match '(?i)SQLITE_BUSY|database is locked'){ 'SQLITE_ERROR database-busy' }
   elseif($line -match '(?i)SQLITE_ERROR|SQLiteException|near .{1,35}:.*syntax error|no such table'){ 'SQLITE_ERROR generic-sql' }
   elseif($line -match '(?i)RetHandler.+\*\*\* ERROR|Sending plugin error'){ 'SQLITE_ERROR unclassified-native-message' }
  }
  $events|Set-Content -LiteralPath (Join-Path $run 'cold-screen-storage-categories.log') -Encoding utf8NoBOM
  $steps['cold-screen']=@{
    result='COLLECTED_DIAGNOSTIC_ONLY';normalMainActivity=$true;targetAppPid=$appPid;webViewProvider=$providerLine.Trim()
    filteredNativeLogExit=$appLogExit;storageCategoryTrace=@($events)
  }
  Get-W5ScreenDiagnostics 'cold-screen'
}

function Get-W5FoldProof([string]$posture){
  if($Shape -cne 'fold' -or $posture -cnotin @('folded','unfolded')){throw 'Hinge not an approved selection'}
  Confirm-W5LiveOffline
  $command=if($posture -ceq 'folded'){'fold'}else{'unfold'}
  $changed=Invoke-W5Adb @('emu',$command) ("hinge-$command.log") -PermitNonzero
  $via="emu $command"
  if($changed -match '(?mi)^KO:\s*Device is not foldable\s*$'){
    # Generic 7.6-inch multi-posture SDK profile has a hinge sensor, but not
    # a paired cover display. Use the official sensor-posture command on this profile.
    $menu=Invoke-W5Adb @('emu','posture') ("posture-menu-$posture.log") -PermitNonzero
    $rule=if($posture -ceq 'folded'){'(?i)(?:^|\s)(?<id>\d{1,4})\s*:\s*closed(?:\s|$)'}else{'(?i)(?:^|\s)(?<id>\d{1,4})\s*:\s*opened(?:\s|$)'}
    $ids=[regex]::Matches($menu,$rule)
    if($ids.Count -ne 1){throw 'This SDK console did not advertise a unique official hinge posture for the device'}
    $selector=$ids[0].Groups['id'].Value
    $changed=Invoke-W5Adb @('emu','posture',$selector) ("posture-$posture.log") -PermitNonzero
    $via="emu posture $selector"
  }
  if($changed -notmatch '(?m)^OK\s*$' -or $changed -match '(?m)^KO:'){throw 'Emulator rejected its official hinge command'}
  $exact=if($posture -ceq 'folded'){'(?i)\b(?:FOLDED|CLOSED|DEVICE_STATE_CLOSED|DEVICE_STATE_FOLDED)\b'}else{'(?i)\b(?:UNFOLDED|OPEN|OPENED|DEVICE_STATE_OPEN|DEVICE_STATE_UNFOLDED)\b'}
  $until=[DateTime]::UtcNow.AddSeconds(18)
  for($i=0;[DateTime]::UtcNow -lt $until;$i++){
   $snap=(Invoke-W5Adb @('shell','cmd','device_state','state') ("device-state-$posture-$i.log")).Trim()
   $current=[regex]::Match($snap,'(?m)^Committed state:\s*(?<line>.+)$')
   if($current.Success -and $current.Groups['line'].Value -match $exact -and
      $snap -notmatch '(?m)^Override state:'){
     $numeric=(Invoke-W5Adb @('shell','cmd','device_state','print-state') ("device-id-$posture.log")).Trim()
     if($numeric -cnotmatch '^\d{1,4}$'){throw 'Android did not report a numeric hinge-state ID'}
     if($current.Groups['line'].Value -notmatch ('identifier='+[regex]::Escape($numeric)+'(?:[,\s}]|$)')){throw 'Android state ID and name changed during observation'}
     return @{result='OBSERVED_ANDROID_STATE';stateId=$numeric;observed=$current.Groups['line'].Value.Trim();requested=$posture;officialCommand=$via}
   }
   Start-Sleep -Milliseconds 700
  }
  throw "Requested $posture never independently appeared without a device-state override"
}

function Invoke-W5StartupObservation{
  $nonce=[Guid]::NewGuid().ToString('N')
  $argsForTest=@('-e','a5Fixture','owned-avd','-e','a5StartupDiagnostic','observe')
  $observed=Invoke-W5Instrument 'startup-obs' 'GlassNewsMobileStartupDiagnosticTest' 'observesStartupWithoutChangingBootOrAcceptance' $nonce $argsForTest (Join-Path $run 'startup-diagnostic.instrumentation.log')
  $marks=@($observed|Where-Object {$_ -match ('A5_STARTUP_SUMMARY:'+ $nonce + ':')})
  if($marks.Count -ne 1){throw 'Startup observation has no unique nonce-bound category'}
  $samples=@($observed|Where-Object {$_ -cmatch ('A5_STARTUP_SAMPLE:'+ $nonce + ':')})
  $lastMain=$samples.Count -gt 0 -and $samples[-1] -match 'root=app_shell,storage=no_indicator,settings=1,settingsVisible=1,nav=1,main=1,onboarding=0'
  $steps['startup-observation']=@{result='DIAGNOSTIC_ONLY';runId=$nonce;summary=$marks[0];appShellWithMainAndNoOnboarding=$lastMain}
  if($marks[0] -cmatch ':selector_visible_in_budget$'){
   $steps['startup-observation'].ownedNativeSqliteBytes=Measure-W5SyntheticSqlite 'startup'
  }
}

function Get-W5HostDisplay([string]$stem) {
  if($stem -cnotin @('bare-screen','cold-screen')){throw 'Unexpected emulator display diagnostic'}
  Confirm-W5LiveOffline
  $help=Invoke-W5Adb @('emu','help','screenrecord') "$stem-emulator-screenrecord-help.log" -PermitNonzero
  if($help -notmatch '(?im)\bscreenshot\b'){throw 'Installed emulator console does not advertise screenshots'}
  $dest=Join-Path $run "$stem-console-display"
  if(Test-Path -LiteralPath $dest){throw 'Console frame directory must be fresh'}
  [void][IO.Directory]::CreateDirectory($dest)
  $status=Invoke-W5Adb @('emu','screenrecord','screenshot',$dest) "$stem-emulator-screenrecord-result.log" -PermitNonzero
  if($status -notmatch '(?m)^OK\s*$' -or $status -match '(?mi)^KO:'){throw 'The owned host emulator console refused display capture'}
  $pn=@(Get-ChildItem -LiteralPath $dest -Filter '*.png' -File)
  if($pn.Count -ne 1 -or (($pn[0].Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0)){throw 'Host emulator did not write exactly one ordinary synthetic display PNG'}
  $bytes=[IO.File]::ReadAllBytes($pn[0].FullName)
  if($bytes.Length -lt 36 -or [Convert]::ToHexString($bytes,0,8) -cne '89504E470D0A1A0A' -or
     [Text.Encoding]::ASCII.GetString($bytes,12,4) -cne 'IHDR' -or
     [Convert]::ToHexString($bytes,$bytes.Length-12,12) -cne '0000000049454E44AE426082'){
     throw 'Host emulator produced no complete PNG; raw evidence retained'
  }
  $width=([int64]$bytes[16] -shl 24)+([int64]$bytes[17] -shl 16)+([int64]$bytes[18] -shl 8)+[int64]$bytes[19]
  $height=([int64]$bytes[20] -shl 24)+([int64]$bytes[21] -shl 16)+([int64]$bytes[22] -shl 8)+[int64]$bytes[23]
  if($width -lt 240 -or $height -lt 240 -or $width -gt 4096 -or $height -gt 4096){throw 'Host emulator PNG has no credible display dimensions'}
  return @{
   result='COLLECTED_DIAGNOSTIC_ONLY';source='Android emulator host console screenrecord screenshot';width=$width;height=$height;bytes=$bytes.Length
   sha256=(Get-FileHash -LiteralPath $pn[0].FullName).Hash.ToLowerInvariant();relativePath="$stem-console-display/"+$pn[0].Name
  }
}
function Get-W5ScreenDiagnostics([string]$stem) {
  $outputs=@{}
  try{$outputs.guest=Get-W5RealScreen $stem}catch{$outputs.guest=@{result='FAIL';reason=$_.Exception.Message}}
  try{$outputs.hostConsole=Get-W5HostDisplay $stem}catch{$outputs.hostConsole=@{result='FAIL';reason=$_.Exception.Message}}
  $steps[$stem+'-screens']=$outputs
  if($outputs.guest.result -ceq 'FAIL' -and $outputs.hostConsole.result -ceq 'FAIL'){throw 'Neither official capture interface supplied a complete android display PNG'}
}

function Invoke-W5OwnedLanSession {
  Confirm-W5LiveOffline
  $seed=Invoke-W5LanInterop -Phase seed
  if($seed.status -cne 'PASS'){throw 'No successful Android v4 synthetic LAN seed'}
  # The guest may restart system_server as instrumentation leaves the task.
  # Require stable connectivity services again before reading either route table.
  Wait-W5StableServices 6
  $steps['lan-before-route-system-pid']=$record.lastStableBinderProof.systemServerPid
  # Read the existing route to the emulator's official host alias. Do not change it
  # or enable any WAN route for this paired, explicitly authorized fixture.
  $defaultChecks=[ordered]@{}
  foreach($family in @('-4','-6')){
   Confirm-W5LiveOffline
   $candidate=@(& $adb -P $adbPort -s $serial shell ip $family route show table all default 2>&1 |
     ForEach-Object {"$_"})
   if($LASTEXITCODE -or @($candidate|Where-Object {$_ -match '(?i)Operation not permitted|Network is unreachable|Permission denied|RTNETLINK'}).Count){
     $defaultChecks[$family]='UNKNOWN'
   }elseif(@($candidate |Where-Object {$_ -cmatch '^\s*default(?:\s|$)'}).Count){
     $defaultChecks[$family]='DEFAULT_ROUTE_PRESENT'
   }else{$defaultChecks[$family]='NO_DEFAULT_ROUTE_IN_VISIBLE_TABLES'}
  }
  $steps['lan-guest-default-routes']=$defaultChecks
  if($defaultChecks['-4'] -cne 'NO_DEFAULT_ROUTE_IN_VISIBLE_TABLES' -or $defaultChecks['-6'] -cne 'NO_DEFAULT_ROUTE_IN_VISIBLE_TABLES'){
    # Read the kernel's routing decision only. This sends no packets and
    # cannot grant admission, even when a route to the alias exists.
    Confirm-W5LiveOffline
    $lookup=(& $adb -P $adbPort -s $serial shell ip -4 route get 10.0.2.2 2>&1 | Out-String)
    $steps['lan-alias-check']=if($lookup -match '(?i)network is unreachable|network is down|unreachable|prohibit|blackhole'){
      'UNREACHABLE'
    }elseif(!$LASTEXITCODE -and $lookup -cmatch '^10\.0\.2\.2\s'){
      'ROUTE_PRESENT_NOT_AUTHORIZED'
    }else{'UNKNOWN'}
    $steps['lan-route']=@{result='NOT_RUN';reason='eligible IPv4/IPv6 default-route-free test fixture not proven'}
    throw 'Cannot verify the narrowly bound guest route before any LAN host session.'
  }
  $via=Invoke-W5Adb @('shell','ip','route','get','10.0.2.2') 'lan-alias-route.log' -PermitNonzero
  if($via -notmatch '(?m)^10\.0\.2\.2(?:\s|$)' -or $via -match '(?i)unreachable|network is down|prohibit|blackhole'){
    $steps['lan-route']=@{result='NOT_RUN';reason='no default-route-free connection to the required AVD host alias'}
    throw 'The approved local alias is unreachable while WAN remains off; not changing guest/host routing.'
  }
  foreach($phase in @('sync-first','sync-repeat')){
    Confirm-W5LiveOffline
    $round=Invoke-W5LanInterop -Phase $phase -ConfirmForegroundReady
    if($round.status -cne 'PASS'){throw "No scoped successful $phase Android and desktop evidence"}
  }
}
function Invoke-W5DnsDiagnostic {
 Confirm-W5LiveOffline
 $class="$package.GlassNewsMobileDnsDiagnosticTest"
 $method='classifyOnlyTwoPublicHosts'
 $prefix="INSTRUMENTATION_STATUS: a5Dns=$runId" + ':'
 $kinds='(BENCHMARK_REFUSED|OTHER_REFUSED|ACCEPTED|DNS_ERROR|PROXY_REFUSED)'
 $ready=0
 $results=@()
 $summary=@()
 try{
  & $adb -P $adbPort -s $serial shell am instrument -w -r -e a5RunId $runId -e a5Fixture owned-avd-dns-only -e class "$class#$method" "$testPackage/androidx.test.runner.AndroidJUnitRunner" 2>&1 |
   ForEach-Object {
    $line="$_"
    if($line -ceq ($prefix+'READY')){
     $ready++
     if($ready -ne 1){throw 'Duplicate diagnostic marker'}
     Confirm-W5LiveOffline
     Write-Host "DNS-only READY $runId. Owner may enable isolated Wi-Fi for two system lookups only."
    }elseif($line.StartsWith($prefix,[StringComparison]::Ordinal)){
     if($ready -ne 1 -or $line.Substring($prefix.Length) -cnotmatch "^BBC_${kinds}:HN_${kinds}$"){
      throw 'Unexpected DNS observation'
     }
     $results+=@{bbc=$Matches[1];hn=$Matches[2]}
    }elseif($line -cmatch '^(INSTRUMENTATION_STATUS_CODE: -?\d+|INSTRUMENTATION_CODE: -?\d+|OK \(1 test\))$' -or
      $line -ceq "INSTRUMENTATION_STATUS: class=$class" -or $line -ceq "INSTRUMENTATION_STATUS: test=$method"){
     $summary+=$line
    }
   }
  $code=$LASTEXITCODE
 }finally{
  [void](Invoke-W5Adb @('shell','svc','wifi','disable') 'dns-wifi-off.log')
  Wait-W5StableServices 3
  Confirm-W5LiveOffline
 }
 if($code -or $ready -ne 1 -or $results.Count -ne 1 -or
    $summary -cnotcontains "INSTRUMENTATION_STATUS: class=$class" -or
    $summary -cnotcontains "INSTRUMENTATION_STATUS: test=$method" -or
    $summary -cnotcontains 'OK (1 test)' -or $summary -cnotcontains 'INSTRUMENTATION_CODE: -1' -or
    (($summary -cmatch '^INSTRUMENTATION_STATUS_CODE: (?!2$)') -join ',') -cne 'INSTRUMENTATION_STATUS_CODE: 1,INSTRUMENTATION_STATUS_CODE: 0'){
  throw 'Missing exact non-skipped DNS diagnostic evidence'
 }
 $steps.dnsClassification=$results[0]
 $steps.dnsInstrumentation=$summary
}
function Invoke-W5OwnedPublicSession {
  Confirm-W5LiveOffline
  $w=$null
  try{
   $w=Start-A5PublicReadPreparation -Probe $PublicProbe -Nonce ([Guid]::NewGuid().ToString('N'))
   if($w.Phase -cne 'READY'){
    $steps['public-probe']=@{result='NOT_RUN';prepared=$w.Prepared}
    throw 'The exact public sample did not prove an offline ready state.'
   }
   Write-Host "READY-only public sample: $($w.Probe); nonce $($w.Nonce); receipt $($w.Prepared.readySha256)"
   Write-Host 'This runner never enables guest networking. The operator must verify that a separately authorized connection is tightly scoped before admitting this one sample.'
   Write-Host 'Enter the explicit matching public probe grant within 65 seconds, or leave blank to stop:'
   $operatorInput=[Console]::In.ReadLineAsync()
   $operatorGrant=if($operatorInput.Wait(65000)){$operatorInput.Result}else{''}
   if(!$operatorGrant){
    $steps['public-probe']=@{result='NOT_RUN';reason='no explicit single-probe operator grant';prepared=$w.Prepared}
    throw 'Offline staging only; no public request was attempted.'
   }
   $record.publicAppProbeAttempted=$null # the explicit one-shot marker does not prove a request
   $record.publicAppProbeObserved=$null
   Grant-A5PublicReadOnce -Session $w -ProbeGrant $operatorGrant
   $record.guestOffline=$null
   Write-Host 'Public one-shot marker staged. No network setting was enabled by this wrapper; the scoped operator may perform the already approved manual run.'
   try{
    [void](Wait-A5PublicReadObservation -Session $w)
   }finally{
    # Safe restoration to this fresh fixture's isolated state. No device/host network is enabled here.
    [void](Invoke-W5Adb @('shell','cmd','connectivity','airplane-mode','enable') 'public-after-airplane.log')
    [void](Invoke-W5Adb @('shell','svc','wifi','disable') 'public-after-wifi.log')
    [void](Invoke-W5Adb @('shell','svc','data','disable') 'public-after-data.log')
    Confirm-W5LiveOffline
   }
   $answer=Receive-A5PublicReadEvidence -Session $w
   $steps['public-probe']=$answer
   if($null -ne $answer.nativeGetCount){
    $record.publicAppProbeAttempted=($answer.nativeGetCount -gt 0)
    $record.publicAppProbeObserved=($answer.nativeGetCount -gt 0 -and $answer.httpStatus -is [ValueType])
   }
   if($answer.probe -cne $w.Probe -or $answer.nonce -cne $w.Nonce -or $answer.commit -cne $BuildCommit -or
      $answer.outcome -cne 'SUCCESS_WITH_ITEMS' -or $answer.nativeGetCount -ne 1 -or $answer.uiResultCount -lt 1 -or
      $answer.httpStatus -isnot [ValueType] -or [int]$answer.httpStatus -lt 200 -or [int]$answer.httpStatus -ge 300 -or
      $answer.instrumentationVerified -isnot [bool] -or !$answer.instrumentationVerified){
     $steps['public-completion']=@{result='PARTIAL_OR_NOT_RUN';reason='No complete nonce-bound HTTP/UI and exact JUnit success exit proof'}
     throw 'The scoped sample did not complete with matching real HTTP, UI and instrumentation proofs.'
   }
   $steps['public-completion']=@{result='PASS';nativeGetCount=1;httpStatus=$answer.httpStatus;observedUiCount=$answer.uiResultCount}
  }finally{if($w){Stop-A5PublicReadPreparation -Session $w}}
}

function Measure-W5SyntheticSqlite([string]$phase) {
 if($phase -cnotin @('startup','after-seed','after-reopen')){throw 'Unexpected native DB observation phase'}
 Confirm-W5LiveOffline
 # Stat only this application's fixed generated file in the owned blank Debug guest.
 # No database bytes, filesystem profile inventory, or row data are pulled.
 $size=(Invoke-W5Adb @('shell','run-as',$package,'stat','-c','%s','databases/glassnews_mobileSQLite.db') ("synthetic-native-db-$phase-size.log")).Trim()
 if($size -cnotmatch '^[1-9][0-9]{3,11}$'){throw 'The approved native SQLite file was not proven non-empty'}
 return [long]$size
}
