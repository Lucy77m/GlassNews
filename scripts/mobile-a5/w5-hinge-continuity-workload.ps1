# Sole W5 operator: one real and continuously running Android hinge scenario.
# Dot-sourcing only defines the helper.
# One owner/one Android reader per fresh nonce. Publish exact previously checked bytes by same-directory rename.
function New-W5HingeAckCommand([string]$Nonce) {
 if($Nonce -cnotmatch '^[0-9a-f]{32}$'){throw 'Invalid W5 hinge nonce'}
 $leaf="cache/a5-hinge-$Nonce.ack"
 $pending="cache/a5-hinge-$Nonce.pending"
 $text="A5_HINGE_ACK:${Nonce}:1"
 # Android may skip mv -n with exit zero on an existing destination; require that the source moved.
 # The Android test may consume the destination immediately, so it performs the final exact bytes read.
 return "run-as com.glassnews.app.mobile sh -c 'umask 077; set -C; [ ! -e $pending ] && [ ! -L $pending ] && [ ! -e $leaf ] && [ ! -L $leaf ] && printf %s $text > $pending && printf %s $text | cmp -s $pending - && mv -n -T -- $pending $leaf && [ ! -e $pending ] && [ ! -L $pending ]'"
}
function Invoke-W5HingeContinuity {
 if($Shape -cne 'fold' -or $Plan -cne 'hinge-continuity' -or !$record.freshGuestNoGlassNews -or !$record.installed){
  throw 'Expected the fresh, owned fold guest with two reviewed APKs.'
 }
 Confirm-W5LiveOffline
 $nonce=[Guid]::NewGuid().ToString('N')
 $folder=Join-Path $run ('hinge-continuity-'+$nonce)
 if(Test-Path -LiteralPath $folder){throw 'Hinge evidence directory is not fresh'}
 [void][IO.Directory]::CreateDirectory($folder)
 $startPose=Get-W5FoldProof 'unfolded'
 if($startPose.stateId -cne '3'){throw 'Expected official Android OPENED hinge state 3'}
 $beforeProcess=$record.lastStableBinderProof.systemServerPid
 $class='GlassNewsMobileHingeContinuityTest'
 $method='retainsActiveAppContentAcrossActualFold'
 $domain="files/a5-hinge/$nonce"
 $receivedReady=$false;$folded=$null;$digest=$null;$complete=$false;$failure=$null
 $started=[Diagnostics.Stopwatch]::StartNew()
 $lines=[Collections.Generic.List[string]]::new()
 $si=[Diagnostics.ProcessStartInfo]::new()
 $si.FileName=$adb;$si.UseShellExecute=$false;$si.CreateNoWindow=$true
 $si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
 foreach($word in @('-P',$adbPort,'-s',$serial,'shell','am','instrument','-w','-r',
    '-e','a5Fixture','owned-avd','-e','a5RunId',$nonce,'-e','a5SourceCommit',$BuildCommit,'-e','a5HingeMode','continuity',
    '-e','class',"$package.$class#$method","$testPackage/androidx.test.runner.AndroidJUnitRunner")){
  $si.ArgumentList.Add($word)
 }
 if(!(Test-W5Owned)){throw 'The exact fold AVD lease was lost before instrumentation'}
 $proc=[Diagnostics.Process]::Start($si)
 $stderr=$proc.StandardError.ReadToEndAsync()
 try{
  $next=$proc.StandardOutput.ReadLineAsync()
  $readToEnd=$false
  while($started.Elapsed.TotalSeconds -lt 155){
   if(!$next.Wait(250)){continue}
   $line=$next.Result
   if($null -eq $line){$readToEnd=$true;break}
   if($line.Length -gt 12000 -or $lines.Count -ge 2000){throw 'Unexpected hinge instrumentation stream bound'}
   $lines.Add($line)
   if($line -ceq "INSTRUMENTATION_STATUS: a5Hinge=A5_HINGE_READY:$nonce"){
    if($receivedReady){throw 'Duplicate fold-ready nonce'}
    $receivedReady=$true
    Confirm-W5LiveOffline
    $folded=Get-W5FoldProof 'folded'
    if($folded.stateId -cne '1' -or $folded.stateId -ceq $startPose.stateId -or $proc.HasExited){
     throw 'The same active app was not observed across an actual CLOSED state'
    }
    Confirm-W5LiveOffline
    $remote=New-W5HingeAckCommand $nonce
    [void](Invoke-W5Adb @('shell',$remote) 'hinge-app-ack.log')
    Confirm-W5LiveOffline
   }elseif($line -cmatch ('^INSTRUMENTATION_STATUS: a5Hinge=A5_HINGE_RESULT:'+$nonce+':(?<sha>[a-f0-9]{64})$')){
    if(!$folded -or $digest){throw 'Duplicate or out-of-phase hinge result'}
    $digest=$Matches.sha
   }
   $next=$proc.StandardOutput.ReadLineAsync()
  }
  if(!$readToEnd -or !$proc.WaitForExit(4000) -or $proc.ExitCode -ne 0){throw 'Hinge instrumentation did not finish normally in its measured window'}
  $joined=$lines -join [Environment]::NewLine
  if(!$digest -or !$folded -or
   @($lines|Where-Object {$_ -ceq 'INSTRUMENTATION_STATUS_CODE: 1'}).Count -ne 1 -or
   @($lines|Where-Object {$_ -ceq 'INSTRUMENTATION_STATUS_CODE: 0'}).Count -ne 1 -or
   @($lines|Where-Object {$_ -ceq "INSTRUMENTATION_STATUS: class=$package.$class"}).Count -lt 1 -or
   @($lines|Where-Object {$_ -ceq "INSTRUMENTATION_STATUS: test=$method"}).Count -lt 1 -or
   $joined -notmatch '(?m)^INSTRUMENTATION_CODE: -1\s*$' -or $joined -notmatch '(?m)^OK \(1 test\)\s*$' -or
   $joined -match '(?m)^INSTRUMENTATION_(?:ABORTED|FAILED)|^FAILURES!!!|^INSTRUMENTATION_STATUS_CODE: -'
  ){throw 'No complete exact Android hinge continuity success event'}
  $complete=$true
 }catch{
  $failure=$_.Exception.Message
 }finally{
  if(!$proc.HasExited){$proc.Kill($false);[void]$proc.WaitForExit(4000)}
  $stderrObserved=$stderr.IsCompletedSuccessfully -and !!$stderr.Result.Trim()
  $proc.Dispose()
  $lines|Set-Content -LiteralPath (Join-Path $folder 'instrumentation.log') -Encoding utf8NoBOM
  $steps['hinge-continuity']=@{result=if($complete){'INSTRUMENTATION_COMPLETE'}else{'INCOMPLETE'};runId=$nonce
    nativeBefore=$startPose;nativeAfter=$folded;systemPidBefore=$beforeProcess;stderrObserved=$stderrObserved
    report=if($complete){'actual same active test / owner-readback'}else{$failure}}
 }
 if(!$complete){throw $failure}
 Wait-W5StableServices 6
 $row=$steps['hinge-continuity']
 $row.systemPidDuringTransport=$record.lastStableBinderProof.systemServerPid
 $file=Join-Path $folder 'receipt.json'
 Get-W5AdbRaw @('run-as',$package,'cat',"$domain/receipt.json") $file
 if((Get-FileHash -LiteralPath $file).Hash -ine $digest){throw 'Guest hinge receipt changed after instrumentation'}
 $data=Get-Content -LiteralPath $file -Raw|ConvertFrom-Json
 if($data.runId -cne $nonce -or $data.sourceCommit -cne $BuildCommit -or $data.continuityResult -cne 'PASS' -or $data.sameProcess -isnot [bool] -or !$data.sameProcess -or $data.bookmarkCount -ne 3 -or $data.operatorFromState -ne 3 -or $data.operatorToState -ne 1){
  throw 'The actual Android receipt did not accept continuity of this exact UI and synthetic fixture'
 }
 $row.receiptSha256=$digest
 $row.result='ACTUAL_HINGE_UI_CONTINUITY_PASS_PNG_NOT_VERIFIED'
 $row.nativePngStatus=$data.nativePngStatus; $row.actualGeometryChanged=$data.geometryChanged; $row.sameActivity=$data.sameActivity; $row.bookmarks=3
 if($data.nativePngStatus -ceq 'CAPTURED'){
  $shots=@($data.before.png,$data.after.png)
  if($shots.Count -ne 2 -or $shots[0].file -cne 'before.png' -or $shots[1].file -cne 'after.png'){
   throw 'Hinge did not report exactly its two unedited Android frames'
  }
  foreach($shot in $shots){
   if($shot.sha256 -cnotmatch '^[a-f0-9]{64}$' -or $shot.bytes -lt 1 -or $shot.bytes -gt 20000000){throw 'Unexpected hinge frame descriptor'}
   $loc=Join-Path $folder $shot.file
   Get-W5AdbRaw @('run-as',$package,'cat',("$domain/"+$shot.file)) $loc
   if((Get-Item -LiteralPath $loc).Length -ne $shot.bytes -or (Get-FileHash -LiteralPath $loc).Hash -ine $shot.sha256){throw 'Original hinge PNG differs from its Android receipt'}
  }
  $row.result='PASS'
  $row.nativeFrames=2
 }elseif($data.nativePngStatus -cne 'UNAVAILABLE'){
  throw 'Unknown native hinge screenshot status'
 }
}
