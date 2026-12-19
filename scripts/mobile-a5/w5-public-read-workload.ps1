# Dot-source only inside the verified W5 Android owner's session. This file never enables
# networking. The owner may enable the synthetic guest only after explicitly granting ONE
# selected sample, and must return it offline before sealed binary evidence is collected.
if($null -eq (Get-Variable -Name A5PublicOwnedClients -Scope Script -ErrorAction SilentlyContinue)){
 $script:A5PublicOwnedClients=[Collections.Generic.Dictionary[string,Diagnostics.Process]]::new()
}

function Get-A5PublicDigest([byte[]]$Bytes) {
 $h=[Security.Cryptography.SHA256]::Create()
 try { return [BitConverter]::ToString($h.ComputeHash($Bytes)).Replace('-','').ToLowerInvariant() }
 finally { $h.Dispose() }
}

function Test-A5PublicWholeNumber($Value) {
 return ($Value -is [int] -or $Value -is [long])
}

function Assert-A5PublicLease($Session) {
 if($Session.Probe -cnotin @('bbc-sport','hn-thread','bbc-technology-rss') -or
    $Session.Nonce -cnotmatch '\A[a-f0-9]{32}\z' -or $Session.Commit -cnotmatch '\A[a-f0-9]{40}\z' -or
    $Session.AppSha -cnotmatch '\A[a-f0-9]{64}\z' -or $Session.TestSha -cnotmatch '\A[a-f0-9]{64}\z' -or
    $Session.Serial -cnotmatch '\Aemulator-([0-9]{4,5})\z') { throw 'Invalid fixed public-read scope' }
 $console=[int]$Session.Serial.Substring(9)
 if($Session.Port -lt 1024 -or $Session.Port -gt 65535 -or
    $Session.Port -in @(5037,$console,($console+1)) -or $Session.Serial -cne $serial -or
    $Session.Port -ne [int]$adbPort -or $Session.OwnerPid -le 0 -or
    $Session.OwnerPid -ne [int]$record.ownedLauncherPid -or $Session.Commit -cne $BuildCommit -or
    $Session.AppSha -ine $apkRows[0].sha256 -or $Session.TestSha -ine $apkRows[1].sha256 -or
    $Session.Run -cne $run -or $Shape -cne 'phone' -or $record.api -cne '37' -or
    $record.freshGuestNoGlassNews -ne $true -or $record.installed -ne $true -or
    $package -cne 'com.glassnews.app.mobile' -or $testPackage -cne ($package+'.test') -or
    ($Session.GuestPath -and $Session.GuestPath -cne ('files/a5-public/{0}/{1}' -f $Session.Nonce,$Session.Probe)) -or
    ($Session.Evidence -and $Session.Evidence -cne (Join-Path $Session.Run ('public-{0}-{1}' -f $Session.Probe,$Session.Nonce))) -or
    !(Test-W5Owned)) {
  throw 'The verified private Android fixture no longer owns this public-read lease'
 }
}

function Assert-A5PublicBuild($Session) {
 $w5=Join-Path $root 'artifacts/mobile-a5/w5'
 $expectedRun=Join-Path $w5 ('device-phone-'+$runId)
 if($runId -cnotmatch '\A[a-f0-9]{32}\z' -or [IO.Path]::GetFullPath($run) -ine $expectedRun -or
    $build -ine (Join-Path $w5 ('native-debug-'+$Session.Commit.Substring(0,8)))) {
  throw 'Public-read paths are not from the selected immutable mobile build and phone run'
 }
 foreach($item in @($root,(Join-Path $root 'artifacts'),(Join-Path $root 'artifacts/mobile-a5'),$w5,$run,$build)){
  if((Get-Item -LiteralPath $item -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint) {
   throw 'Linked build/evidence roots are excluded'
  }
 }
 if($proof.base -cne $Session.Commit -or $proof.clean -ne $true -or $proof.GradleOffline -ne $true -or
    $proof.releaseSigningAccessed -ne $false -or @($apkRows).Count -ne 2){throw 'Missing exact debug build proof'}
 $class='android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobilePublicReadTest.java'
 $asset='android/app/src/androidTest/assets/a5-public-read-gate.js'
 if($proof.classes.GlassNewsMobilePublicReadTest.path -cne $class -or
    (Get-FileHash -LiteralPath (Join-Path $build $class)).Hash -ine $proof.classes.GlassNewsMobilePublicReadTest.sha256) {
  throw 'Debug test proof does not bind the public-read class'
 }
 $relative=@('android/app/build/outputs/apk/debug/app-debug.apk','android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk')
 for($i=0;$i -lt 2;$i++){
  if($apkRows[$i].path -cne $relative[$i] -or
     (Get-FileHash -LiteralPath (Join-Path $build $relative[$i])).Hash -ine @($Session.AppSha,$Session.TestSha)[$i]){
   throw 'Debug APK bytes no longer match the owner proof'
  }
 }
 # Check the test asset in the actual instrumentation APK, not merely on disk.
 $expected=(Get-FileHash -LiteralPath (Join-Path $build $asset)).Hash
 $archive=[IO.Compression.ZipFile]::OpenRead((Join-Path $build $relative[1]))
 try{
  $entries=@($archive.Entries | Where-Object FullName -CEQ 'assets/a5-public-read-gate.js')
  if($entries.Count -ne 1 -or $entries[0].Length -lt 1 -or $entries[0].Length -gt 16384){throw 'Missing scoped test-only asset'}
  $zipStream=$entries[0].Open();$scratch=[IO.MemoryStream]::new()
  try { $zipStream.CopyTo($scratch); if((Get-A5PublicDigest ($scratch.ToArray())) -ine $expected) {throw 'Packaged read-gate asset differs'} }
  finally { $zipStream.Dispose();$scratch.Dispose() }
 } finally { $archive.Dispose() }
}

function Start-A5PublicReadTransport($Session) {
 if($script:A5PublicOwnedClients.ContainsKey($Session.Nonce)){throw 'Public-read client for nonce already exists'}
 $info=[Diagnostics.ProcessStartInfo]::new($adb)
 $info.UseShellExecute=$false;$info.CreateNoWindow=$true
 # Only the operator prompt may consume console input during the READY window.
 $info.RedirectStandardInput=$true
 $info.RedirectStandardOutput=$true;$info.RedirectStandardError=$true
 $argv=@('-P',[string]$Session.Port,'-s',$Session.Serial,'shell','am','instrument','-w','-r',
    '-e','a5Fixture','owned-avd','-e','a5RunId',$Session.Nonce,'-e','a5PublicCommit',$Session.Commit,
    '-e','a5PublicApkSha256',$Session.AppSha,'-e','a5PublicGrant','one-scoped-public-get','-e','a5PublicProbe',$Session.Probe,
    '-e','class',($package+'.GlassNewsMobilePublicReadTest#readsOnlyOneExplicitlyAuthorizedPublicItem'),
    ($testPackage+'/androidx.test.runner.AndroidJUnitRunner'))
 foreach($arg in $argv){$info.ArgumentList.Add($arg)}
 $Session.Process=[Diagnostics.Process]::Start($info)
 if(!$Session.Process) {throw 'Scoped instrumentation client could not start'}
 $script:A5PublicOwnedClients.Add($Session.Nonce,$Session.Process)
 $Session.Process.StandardInput.Close()
 # Drain stderr without keeping it. Do not store adb/instrumentation dumps or app stdout.
 $Session.Drain=$Session.Process.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
 $Session.Line=$Session.Process.StandardOutput.ReadLineAsync()
}

function New-A5PublicReadTrace {
 return @{pending=@{};started=0;finished=0;ready=0;result=0;junitOk=0;finalCode=0;normalCode=$false;
  sourceEnded=$false;bad=$false;readySha256=$null;resultSha256=$null}
}

function Read-A5PublicTransportStep($Session,[int]$Milliseconds) {
 # One asynchronous reader for the entire lifetime. Never reopen a log or retain raw lines.
 try{
  if(!$Session.Line){return @{kind='EOF'}}
  if(!$Session.Line.Wait($Milliseconds)){return @{kind='WAIT'}}
  $line=$Session.Line.GetAwaiter().GetResult()
  if($null -eq $line){$Session.Line=$null;return @{kind='EOF'}}
  $Session.Line=$Session.Process.StandardOutput.ReadLineAsync()
  return @{kind='LINE';line=$line}
 }catch{return @{kind='BROKEN'}}
}

function Add-A5PublicReadLine($Session,[string]$Line) {
 $t=$Session.Trace
 $m=[regex]::Match($Line,'\AINSTRUMENTATION_STATUS: (class|test|current|numtests)=(.*)\z')
 if($m.Success){
  $key=$m.Groups[1].Value
  $expected=switch -CaseSensitive ($key) {
   'class' { 'com.glassnews.app.mobile.GlassNewsMobilePublicReadTest' }
   'test' { 'readsOnlyOneExplicitlyAuthorizedPublicItem' }
   default { '1' }
  }
  if($t.pending.ContainsKey($key) -or $t.finalCode -gt 0){$t.bad=$true}
  $t.pending[$key]=($m.Groups[2].Value -ceq $expected)
  return
 }
 $m=[regex]::Match($Line,'\AINSTRUMENTATION_STATUS_CODE: ?(-?[0-9]+)\z')
 if($m.Success){
  $code=$m.Groups[1].Value
  if($t.finalCode -gt 0){$t.bad=$true}
  if($code -cin @('1','0')){
   if($t.pending.Count -ne 4 -or !$t.pending.class -or !$t.pending.test -or !$t.pending.current -or !$t.pending.numtests){$t.bad=$true}
   if($code -ceq '1'){
    $t.started++
    if($t.started -ne 1 -or $t.finished -ne 0 -or $t.ready -ne 0){$t.bad=$true}
   }else{
    $t.finished++
    if($t.finished -ne 1 -or $t.started -ne 1 -or $t.result -ne 1 -or $t.ready -ne 1){$t.bad=$true}
   }
  }elseif($code -cne '2' -or $t.pending.Count -gt 0){$t.bad=$true}
  $t.pending.Clear()
  return
 }
 if($Line -ceq 'OK (1 test)'){
  $t.junitOk++
  if($t.junitOk -ne 1 -or $t.finished -ne 1 -or $t.finalCode -ne 0){$t.bad=$true}
  return
 }
 if($Line.StartsWith('INSTRUMENTATION_CODE:',[StringComparison]::Ordinal)){
  $t.finalCode++
  $t.normalCode=$Line -cmatch '\AINSTRUMENTATION_CODE: ?-1\z'
  if($t.finalCode -ne 1 -or !$t.normalCode -or $t.junitOk -ne 1 -or $t.pending.Count -ne 0){$t.bad=$true}
  return
 }
 if($Line -cmatch '\A(?:INSTRUMENTATION_(?:FAILED|ABORTED)|INSTRUMENTATION_RESULT: (?:shortMsg|longMsg)=|FAILURES!!!|Test run failed to complete|OK \()'){
  $t.bad=$true
  return
 }
 $prefix='INSTRUMENTATION_STATUS: a5PublicRead='
 if(!$Line.StartsWith($prefix,[StringComparison]::Ordinal)){return}
 $mark=$Line.Substring($prefix.Length)
 if($mark -cnotmatch '\AA5_PUBLIC_(?:READY|RESULT|NOT_RUN|INCOMPLETE):[a-zA-Z0-9_:-]{1,185}\z'){
  $t.bad=$true
  return
 }
 $parts=$mark.Split(':')
 if($parts[0] -cin @('A5_PUBLIC_READY','A5_PUBLIC_RESULT')){
  $isReady=$parts[0] -ceq 'A5_PUBLIC_READY'
  $fieldCount=if($isReady){4}else{5}
  if($parts.Length -ne $fieldCount -or $parts[1] -cne $Session.Nonce -or $parts[2] -cne $Session.Probe -or
     $parts[-1] -cnotmatch '\A[a-f0-9]{64}\z' -or $t.started -ne 1 -or $t.finished -ne 0 -or $t.finalCode -ne 0){$t.bad=$true}
  if($isReady){
   $t.ready++
   if($t.ready -ne 1 -or $t.result -ne 0 -or $Session.Phase -cne 'PREPARING'){$t.bad=$true}
   $t.readySha256=$parts[-1]
  }else{
   $t.result++
   if($t.result -ne 1 -or $t.ready -ne 1 -or $Session.Phase -cne 'OBSERVATION_PENDING'){$t.bad=$true}
   $t.resultSha256=$parts[-1]
  }
 }else{$t.bad=$true}
 return $mark
}

function Wait-A5PublicStatus($Session,[int]$Seconds) {
 $timer=[Diagnostics.Stopwatch]::StartNew()
 while($timer.Elapsed.TotalSeconds -lt $Seconds){
  $step=Read-A5PublicTransportStep $Session 125
  if($step.kind -ceq 'WAIT'){continue}
  if($step.kind -ceq 'EOF'){$Session.Trace.sourceEnded=$true;return $null}
  if($step.kind -cne 'LINE'){$Session.Trace.bad=$true;return $null}
  $mark=Add-A5PublicReadLine $Session $step.line
  if($mark){return $mark}
 }
 return $null
}

function Confirm-A5PublicReadHostExit($Session,[int]$Milliseconds) {
 if(!$Session.Process -or !$script:A5PublicOwnedClients.ContainsKey($Session.Nonce) -or
    ![object]::ReferenceEquals($script:A5PublicOwnedClients[$Session.Nonce],$Session.Process)){return 'HOST_NOT_VERIFIED'}
 $clock=[Diagnostics.Stopwatch]::StartNew()
 try{
  if(!$Session.Process.WaitForExit($Milliseconds)){return 'HOST_STILL_RUNNING'}
  if(!$Session.Process.HasExited -or $Session.Process.ExitCode -ne 0){return 'HOST_NONZERO'}
  if(!$Session.Drain -or !$Session.Drain.Wait([int][Math]::Max(0,($Milliseconds-$clock.ElapsedMilliseconds)))){return 'HOST_DRAIN_INCOMPLETE'}
  return 'HOST_EXIT_ZERO'
 }catch{return 'HOST_NOT_VERIFIED'}
}

function Complete-A5PublicReadTrace($Session) {
 $t=$Session.Trace
 $clock=[Diagnostics.Stopwatch]::StartNew()
 while(!$t.sourceEnded -and $clock.ElapsedMilliseconds -lt 12000){
  $step=Read-A5PublicTransportStep $Session 125
  if($step.kind -ceq 'WAIT'){continue}
  if($step.kind -ceq 'EOF'){$t.sourceEnded=$true;break}
  if($step.kind -cne 'LINE'){$t.bad=$true;break}
  [void](Add-A5PublicReadLine $Session $step.line)
 }
 $hostStatus=Confirm-A5PublicReadHostExit $Session ([int][Math]::Max(0,(12000-$clock.ElapsedMilliseconds)))
 $status=if($t.bad){'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'}
  elseif(!$t.sourceEnded){'GUEST_STREAM_NOT_ENDED'}
  elseif($t.started -ne 1 -or $t.finished -ne 1 -or $t.ready -ne 1 -or $t.result -ne 1 -or
         $t.junitOk -ne 1 -or $t.finalCode -ne 1 -or !$t.normalCode -or
         $t.readySha256 -cne $Session.Prepared.readySha256 -or $t.resultSha256 -cne $Session.Observed.sha256){'GUEST_COMPLETION_UNPROVEN'}
  elseif($hostStatus -cne 'HOST_EXIT_ZERO'){$hostStatus}
  else{'COMPLETE'}
 return [ordered]@{status=$status;ownedHost=$hostStatus;guestStdoutEnded=$t.sourceEnded;
  caseStarts=$t.started;caseNormalFinishes=$t.finished;readyMarkers=$t.ready;resultMarkers=$t.result;
  exactJUnitOk=$t.junitOk;normalInstrumentationCode=($t.finalCode -eq 1 -and $t.normalCode)}
}

function Get-A5PublicReadReceipt($Session,[string]$Leaf,[string]$Digest) {
 if($Leaf -cnotin @('prepared.json','receipt.json','failure.json') -or $Digest -cnotmatch '\A[a-f0-9]{64}\z'){throw 'Invalid app-private receipt slot'}
 $local=Join-Path $Session.Evidence $Leaf
 [void](Get-W5AdbRaw @('run-as',$package,'cat',($Session.GuestPath+'/'+$Leaf)) $local)
 $size=(Get-Item -LiteralPath $local).Length
 if($size -lt 1 -or $size -gt 8192){throw 'Public-read receipt length is outside the fixed schema'}
 $bytes=[IO.File]::ReadAllBytes($local)
 if((Get-A5PublicDigest $bytes) -cne $Digest){throw 'Public-read receipt bytes do not match instrumentation marker'}
 try{$data=ConvertFrom-Json -AsHashtable -InputObject ([Text.UTF8Encoding]::new($false,$true).GetString($bytes)) -Depth 4 -ErrorAction Stop}
 catch{throw 'Public-read receipt is not valid typed JSON'}
 if($data -isnot [Collections.IDictionary] -or !(Test-A5PublicWholeNumber $data.schema) -or $data.schema -ne 1 -or $data.testNonce -cne $Session.Nonce -or
    $data.probe -cne $Session.Probe -or $data.commit -cne $Session.Commit -or $data.apkSHA256 -cne $Session.AppSha -or
    !(Test-A5PublicWholeNumber $data.androidApi) -or $data.androidApi -ne 37 -or $data.device -cne 'isolated x86_64 AVD fixture'){throw 'Public-read receipt does not match this Android, source, APK, or sample'}
 return $data
}

function Start-A5PublicReadPreparation {
 [CmdletBinding()]
 param(
  [Parameter(Mandatory)][string]$Probe,
  [Parameter(Mandatory)][string]$Nonce
 )
 $s=[pscustomobject]@{Probe=$Probe;Nonce=$Nonce;Commit=$BuildCommit;AppSha=([string]$apkRows[0].sha256).ToLowerInvariant();
  TestSha=([string]$apkRows[1].sha256).ToLowerInvariant();Run=$run;OwnerPid=[int]$record.ownedLauncherPid;
  Serial=$serial;Port=[int]$adbPort;GuestPath=$null;Evidence=$null;Process=$null;Line=$null;Drain=$null;
  Phase='PREPARING';ReadiedAt=$null;Prepared=$null;Observed=$null;Trace=(New-A5PublicReadTrace)}
 Assert-A5PublicLease $s
 Confirm-W5LiveOffline
 Assert-A5PublicBuild $s
 $s.GuestPath="files/a5-public/$Nonce/$Probe"
 $s.Evidence=Join-Path $s.Run ("public-$Probe-$Nonce")
 if(Test-Path -LiteralPath $s.Evidence){throw 'Never reuse a public sample nonce'}
 [void](New-Item -Path $s.Evidence -ItemType Directory -ErrorAction Stop)
 try{
  Start-A5PublicReadTransport $s
  $status=Wait-A5PublicStatus $s 150
  $parts=([string]$status).Split(':')
  if($parts.Length -ne 4 -or $parts[0] -cne 'A5_PUBLIC_READY' -or
     $parts[1] -cne $Nonce -or $parts[2] -cne $Probe -or $parts[3] -cnotmatch '\A[a-f0-9]{64}\z' -or
     $s.Trace.bad -or $s.Trace.started -ne 1 -or $s.Trace.ready -ne 1){
   $reason='no_verified_offline_ready'
   if($parts.Length -eq 4 -and $parts[0] -ceq 'A5_PUBLIC_INCOMPLETE' -and
      $parts[1] -ceq $Nonce -and $parts[2] -ceq $Probe -and $parts[3] -cmatch '\A[a-f0-9]{64}\z'){
    Assert-A5PublicLease $s
    Confirm-W5LiveOffline
    $j=Get-A5PublicReadReceipt $s 'failure.json' $parts[3]
    if($j.result -ceq 'NOT_RUN' -and $j.actuallyClicked -is [bool] -and !$j.actuallyClicked -and
       $j.httpStatus -ceq 'UNKNOWN' -and $j.reason -cmatch '\A[a-z0-9_]{3,80}\z'){$reason=$j.reason}
   }
   Stop-A5PublicReadPreparation -Session $s
   $s.Phase='NOT_RUN'
   $s.Prepared=[ordered]@{outcome='NOT_RUN';probe=$Probe;httpStatus='UNKNOWN';reason=$reason}
   return $s
  }
  $s.ReadiedAt=[Diagnostics.Stopwatch]::StartNew()
  Assert-A5PublicLease $s
  Confirm-W5LiveOffline
  $j=Get-A5PublicReadReceipt $s 'prepared.json' $parts[3]
  if($j.result -cne 'PREPARED_NOT_RUN' -or $j.wifiLaunchRefreshOff -isnot [bool] -or !$j.wifiLaunchRefreshOff -or
     $j.backgroundJobsAbsent -isnot [bool] -or !$j.backgroundJobsAbsent -or
     $j.browserNetworkLoadsBlocked -isnot [bool] -or !$j.browserNetworkLoadsBlocked -or
     $j.actuallyClicked -isnot [bool] -or $j.actuallyClicked -or !(Test-A5PublicWholeNumber $j.nativeGetCount) -or
     $j.nativeGetCount -ne 0 -or !(Test-A5PublicWholeNumber $j.visibleBaselineCount) -or $j.visibleBaselineCount -ne 0 -or $j.httpStatus -cne 'UNKNOWN'){
   throw 'The offline receipt did not prove all of the no-traffic preconditions'
  }
  $s.Prepared=[ordered]@{outcome='PREPARED_NOT_RUN';probe=$Probe;nonce=$Nonce;readySha256=$parts[3];httpStatus='UNKNOWN'}
  $s.Phase='READY'
  return $s
 }catch{Stop-A5PublicReadPreparation -Session $s;throw}
}

function Grant-A5PublicReadOnce {
 [CmdletBinding()]
 param([Parameter(Mandatory)]$Session,[Parameter(Mandatory)][string]$ProbeGrant)
 Assert-A5PublicLease $Session
 if($Session.Phase -cne 'READY' -or !$Session.ReadiedAt -or $Session.ReadiedAt.Elapsed.TotalSeconds -gt 80 -or
    ($Session.Process -and $Session.Process.HasExited) -or
    $Session.Prepared.readySha256 -cnotmatch '\A[a-f0-9]{64}\z' -or
    $ProbeGrant -cne ('A5-ONE-PUBLIC-GET:{0}:{1}:{2}' -f $Session.Probe,$Session.Nonce,$Session.Prepared.readySha256)){
  throw 'An unexpired READY and the explicit matching single-sample grant are required'
 }
 Confirm-W5LiveOffline
 $prepared=Join-Path $Session.Evidence 'prepared.json'
 if((Get-FileHash -LiteralPath $prepared -ErrorAction Stop).Hash -ine $Session.Prepared.readySha256){throw 'Retained offline evidence changed'}
 # Reserve before writing. An ambiguous write consumes the sample for that day; no automatic retry.
 $reserve=Join-Path (Split-Path -Parent $Session.Run) 'public-read-admissions'
 [void][IO.Directory]::CreateDirectory($reserve)
 if((Get-Item -LiteralPath $reserve).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked admission storage is excluded'}
 $day=[DateTime]::UtcNow.AddHours(8).ToString('yyyy-MM-dd',[Globalization.CultureInfo]::InvariantCulture)
 $file=Join-Path $reserve ($day+'-'+$Session.Probe+'.json')
 $fs=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
 try{
  $bytes=[Text.Encoding]::UTF8.GetBytes((@{dayBeijing=$day;probe=$Session.Probe;nonce=$Session.Nonce;commit=$Session.Commit;
    apkSHA256=$Session.AppSha;readySha256=$Session.Prepared.readySha256}|ConvertTo-Json -Compress))
  $fs.Write($bytes,0,$bytes.Length);$fs.Flush($true)
 } finally {$fs.Dispose()}
 $Session.Phase='GRANT_UNCERTAIN'
 $dir=$Session.GuestPath
 if($dir -cne ('files/a5-public/{0}/{1}' -f $Session.Nonce,$Session.Probe)){throw 'Unexpected private marker path'}
 $parent='files/a5-public/'+$Session.Nonce
 $dest=$dir+'/allow-online.txt'
 $tmp=$dir+'/allow-online.pending'
 $writer=$dir+'/allow-online.writer'
 $payload='ALLOW:{0}:{1}' -f $Session.Nonce,$Session.Probe
 $sha=Get-A5PublicDigest ([Text.Encoding]::ASCII.GetBytes($payload+[char]10))
 $ack='A5_PUBLIC_MARKER_VERIFIED:{0}:{1}:{2}' -f $Session.Nonce,$Session.Probe,$sha
 # The same provisioned owner, host one-shot ticket and private create-only writer
 # directory exclude competing writers. The exact Java test only reads the marker.
 # Toybox mv -n is not a general racing no-replace primitive. Keep both leaves in
 # the same real directory: publish by rename and require device/inode continuity.
 # An existing target, skipped mv, any ambiguity or lost offline lease keeps GO closed.
 $checks=@(
  ('test -d files && test ! -L files && test -d files/a5-public && test ! -L files/a5-public')
  ('test -d {0} && test ! -L {0} && test -d {1} && test ! -L {1}' -f $parent,$dir)
  ('toybox mkdir -- {0}' -f $writer)
  ('test ! -e {0} && test ! -L {0} && test ! -e {1} && test ! -L {1}' -f $tmp,$dest)
  ('printf "%s\n" {0} > {1}' -f $payload,$tmp)
  ('test -f {0} && test ! -L {0}' -f $tmp)
  ('printf "%s\n" {0} | toybox cmp -s {1} -' -f $payload,$tmp)
  ('identity=$(toybox stat -c %d:%i {0}) && test -n "$identity"' -f $tmp)
  ('test ! -e {0} && test ! -L {0} && toybox mv -n -T -- {1} {0}' -f $dest,$tmp)
  ('test ! -e {0} && test ! -L {0} && test -f {1} && test ! -L {1}' -f $tmp,$dest)
  ('post=$(toybox stat -c %d:%i {0}) && test "$identity" = "$post"' -f $dest)
  ('printf "%s\n" {0} | toybox cmp -s {1} -' -f $payload,$dest)
  ('digest_pair=$(toybox sha256sum {0}) && set -- $digest_pair && test "$#" -eq 2 && test "$1" = {1} && test "$2" = {0}' -f $dest,$sha)
  ('printf "%s\n" {0}' -f $ack)
 )
 $transaction='umask 077 && set -C && '+($checks -join ' && ')
 $reply=Invoke-W5Adb @('shell',"run-as com.glassnews.app.mobile sh -c '$transaction'") ('public-marker-'+$Session.Nonce+'.log')
 if($reply -isnot [string] -or $reply -cne $ack){throw 'The private guest did not return exact marker proof; keep it offline'}
 Assert-A5PublicLease $Session
 Confirm-W5LiveOffline
 if($Session.ReadiedAt.Elapsed.TotalSeconds -gt 80 -or ($Session.Process -and $Session.Process.HasExited)){
  throw 'The READY instrument was lost or expired before the marker could be acknowledged'
 }
 $Session.Phase='GRANTED'
}

function Wait-A5PublicReadObservation {
 [CmdletBinding()]
 param([Parameter(Mandatory)]$Session)
 Assert-A5PublicLease $Session
 if($Session.Phase -cne 'GRANTED'){throw 'No instrument observation is allowed before the one-sample grant'}
 $Session.Phase='OBSERVATION_PENDING'
 $marker=Wait-A5PublicStatus $Session 125
 $parts=([string]$marker).Split(':')
 if($parts.Length -in 4,5 -and $parts[1] -ceq $Session.Nonce -and $parts[2] -ceq $Session.Probe -and
    $parts[-1] -cmatch '\A[a-f0-9]{64}\z' -and
    (($parts.Length -eq 5 -and $parts[0] -ceq 'A5_PUBLIC_RESULT') -or
     ($parts.Length -eq 4 -and $parts[0] -ceq 'A5_PUBLIC_INCOMPLETE'))){
  $Session.Observed=[ordered]@{marker=$parts[0];sha256=$parts[-1];outcome=if($parts.Length -eq 5){$parts[3]}else{'NOT_RUN_OR_INCOMPLETE'}}
 }
 $Session.Phase='COLLECTABLE_OFFLINE_ONLY'
 return @{probe=$Session.Probe;receiptMarkerSeen=($null -ne $Session.Observed);rawReceiptCollected=$false}
}

function Receive-A5PublicReadEvidence {
 [CmdletBinding()]
 param([Parameter(Mandatory)]$Session)
 Assert-A5PublicLease $Session
 if($Session.Phase -cne 'COLLECTABLE_OFFLINE_ONLY'){throw 'Complete the scoped observation before offline collection'}
 $obs=$Session.Observed
 $out=[ordered]@{probe=$Session.Probe;nonce=$Session.Nonce;commit=$Session.Commit;apkSHA256=$Session.AppSha;
  testAPKVersionSHA256=$Session.TestSha;httpStatus='UNKNOWN';uiResultCount=$null;nativeGetCount=$null;
  scope='Single fixed candidate public GET: no redirect/fallback credit';outcome='NO_VERIFIED_RECEIPT';sampleOutcome=$null;
  instrumentationVerified=$false}
 try{Confirm-W5LiveOffline}catch{
  if(!$obs){throw}
  $out.outcome='PARTIAL'
  $out['finalization']=[ordered]@{status='GUEST_OFFLINE_UNVERIFIED';sealedReceipt=$false}
  return $out
 }
 $Session.Phase='COLLECTED'
 if(!$obs){return $out}
 $out['receiptSha256']=$obs.sha256
 if($obs.marker -ceq 'A5_PUBLIC_INCOMPLETE'){
  $j=Get-A5PublicReadReceipt $Session 'failure.json' $obs.sha256
  if($j.result -cnotin @('NOT_RUN','OBSERVATION_INCOMPLETE') -or $j.httpStatus -cne 'UNKNOWN'){throw 'Invalid incomplete-read schema'}
  $out.outcome=$j.result
  $out.sampleOutcome=$j.result
  $out['finalization']=Complete-A5PublicReadTrace $Session
  return $out
 }
 $j=Get-A5PublicReadReceipt $Session 'receipt.json' $obs.sha256
 if($j.result -cne $obs.outcome -or $j.result -cnotin @('NO_NATIVE_REQUEST_OBSERVED','CACHE_ONLY',
    'REDIRECT_NOT_FOLLOWED_BY_SCOPE','RATE_LIMITED','ACCESS_RESTRICTED','HTTP_ERROR','TIMEOUT',
    'ADDITIONAL_REQUEST_NOT_FOLLOWED_BY_SCOPE','OBSERVATION_DEADLINE','SUCCESS_WITH_ITEMS','EMPTY_OR_ERROR_UNKNOWN') -or
    !(Test-A5PublicWholeNumber $j.nativeGetCount) -or $j.nativeGetCount -notin @(0,1) -or
    !(Test-A5PublicWholeNumber $j.visibleBaselineCount) -or $j.visibleBaselineCount -ne 0 -or
    !(Test-A5PublicWholeNumber $j.visibleResultCount) -or $j.visibleResultCount -lt 0 -or
    !(Test-A5PublicWholeNumber $j.nonApprovedAppBridgeRequestsBlocked) -or $j.nonApprovedAppBridgeRequestsBlocked -lt 0 -or
    $j.actuallyClicked -isnot [bool] -or !$j.actuallyClicked -or
    $j.uiSettled -isnot [bool] -or $j.nativeReplyCompleted -isnot [bool] -or
    ($j.httpStatus -cne 'UNKNOWN' -and (!(Test-A5PublicWholeNumber $j.httpStatus) -or $j.httpStatus -lt 100 -or $j.httpStatus -gt 599))) {
  throw 'Invalid public-read result schema'
 }
 if($j.result -ceq 'SUCCESS_WITH_ITEMS' -and ($j.nativeGetCount -ne 1 -or $j.httpStatus -eq 'UNKNOWN' -or
    $j.httpStatus -lt 200 -or $j.httpStatus -ge 300 -or !$j.nativeReplyCompleted -or !$j.uiSettled -or
    $j.visibleResultCount -lt 1 -or $j.nonApprovedAppBridgeRequestsBlocked -ne 0)){throw 'UI and observed HTTP do not prove a fresh success'}
 $out.sampleOutcome=$j.result
 $out.httpStatus=$j.httpStatus
 $out.uiResultCount=$j.visibleResultCount
 $out.nativeGetCount=$j.nativeGetCount
 $out['finalization']=Complete-A5PublicReadTrace $Session
 # No credit while guest cleanup is incomplete. Check again after the same client has
 # finished rather than relying only on the earlier offline collection precondition.
 $out.finalization['guestCleanupOffline']=$false
 try{Confirm-W5LiveOffline;$out.finalization.guestCleanupOffline=$true}catch{
  if($out.finalization.status -ceq 'COMPLETE'){$out.finalization.status='GUEST_CLEANUP_UNVERIFIED'}
 }
 $out.instrumentationVerified=$out.finalization.status -ceq 'COMPLETE'
 $out.outcome=if($out.instrumentationVerified){$j.result}else{'PARTIAL'}
 return $out
}

function Stop-A5PublicReadPreparation {
 [CmdletBinding()]
 param([Parameter(Mandatory)]$Session)
 # Only the Process instance launched for this lease, not guest services or adb server.
 if($Session.Process -and $script:A5PublicOwnedClients.ContainsKey($Session.Nonce) -and
    [object]::ReferenceEquals($script:A5PublicOwnedClients[$Session.Nonce],$Session.Process)){
  try{if(!$Session.Process.HasExited){$Session.Process.Kill();[void]$Session.Process.WaitForExit(3000)}}
  finally{$Session.Process.Dispose();$Session.Process=$null;[void]$script:A5PublicOwnedClients.Remove($Session.Nonce)}
 }
 $Session.Phase='CLOSED'
}
