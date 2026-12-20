import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const source = fileURLToPath(new URL('../../scripts/mobile-a5/w5-public-read-workload.ps1', import.meta.url))
const pwsh = process.platform === 'win32' ? 'pwsh.exe' : 'pwsh'
const installed = spawnSync(pwsh, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { timeout: 5_000 })
const psTest = process.platform !== 'win32' && installed.error && 'code' in installed.error &&
  installed.error.code === 'ENOENT' ? it.skip : it
const posixShell = process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
  : '/bin/bash'
const markerShellTest = existsSync(posixShell) ? psTest : it.skip
const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'"

// All transport, owner and offline checks are replaced with synthetic controls before invocation.
// The actual function on a live session is never called by this test file.
function synthesize(body: string, after?: (dir: string) => void) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gn-a5-public-mock-')))
  try {
    const command = [
      "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'",
      `. ${literal(source)}`,
      `$base=${literal(dir)}`,
      String.raw`
$run=Join-Path $base 'synthetic-owner'
[void][IO.Directory]::CreateDirectory($run)
$Shape='phone';$record=@{ownedLauncherPid=7123;api='37';freshGuestNoGlassNews=$true;installed=$true}
$serial='emulator-5574';$adbPort=27607;$BuildCommit='a'*40
$package='com.glassnews.app.mobile';$testPackage=$package+'.test'
$apkRows=@(@{sha256='b'*64},@{sha256='c'*64})
$script:owned=$true;$script:offline=$true;$script:markerWrites=0;$script:starts=0;$script:pulls=0
$script:fixtureBody=@{};$script:breakDigest=$false;$script:noReady=$false;$script:absentResult=$false
$script:wantOutcome='SUCCESS_WITH_ITEMS';$script:wantHttp=200;$script:wantItems=2
$script:tailMode='normal';$script:hostExit='HOST_EXIT_ZERO';$script:loseOfflineAtExit=$false
$script:markerScenario='healthy';$script:saveMarkerShell=$false
function Test-W5Owned { return $script:owned }
function Confirm-W5LiveOffline { if(!$script:offline){throw 'fixture requires offline'} }
function Assert-A5PublicBuild($Session) { if($Session.AppSha -cne ('b'*64)){throw 'mock build mismatch'} }
function FixtureStatus($Session,[bool]$Ready){
 $j=[ordered]@{schema=1;result='';testNonce=$Session.Nonce;probe=$Session.Probe;
   commit=$Session.Commit;apkSHA256=$Session.AppSha;androidApi=37;device='isolated x86_64 AVD fixture'}
 if($Ready){
  if($script:noReady){return 'A5_PUBLIC_NOT_RUN:fixture_no_ready'}
  $leaf='prepared.json';$kind='A5_PUBLIC_READY';$j.result='PREPARED_NOT_RUN'
  $j['wifiLaunchRefreshOff']=$true;$j['backgroundJobsAbsent']=$true;$j['browserNetworkLoadsBlocked']=$true
  $j['httpStatus']='UNKNOWN';$j['actuallyClicked']=$false;$j['nativeGetCount']=0;$j['visibleBaselineCount']=0
 }else{
  if($script:absentResult){return $null}
  $leaf='receipt.json';$kind='A5_PUBLIC_RESULT';$j.result=$script:wantOutcome
  $j['nativeGetCount']=1;$j['visibleBaselineCount']=0;$j['visibleResultCount']=$script:wantItems
  $j['actuallyClicked']=$true;$j['uiSettled']=$true;$j['nativeReplyCompleted']=$true
  $j['httpStatus']=$script:wantHttp;$j['nonApprovedAppBridgeRequestsBlocked']=0
 }
 $script:fixtureBody[$leaf]=[Text.Encoding]::UTF8.GetBytes(($j|ConvertTo-Json -Depth 5))
 $sig=Get-A5PublicDigest $script:fixtureBody[$leaf]
 if($kind -ceq 'A5_PUBLIC_READY'){return ('{0}:{1}:{2}:{3}' -f $kind,$Session.Nonce,$Session.Probe,$sig)}
 return ('{0}:{1}:{2}:{3}:{4}' -f $kind,$Session.Nonce,$Session.Probe,$j.result,$sig)
}
function FixtureQueueCase([int]$Code,[string]$Method='readsOnlyOneExplicitlyAuthorizedPublicItem'){
 $script:stream.Enqueue('INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobilePublicReadTest')
 $script:stream.Enqueue('INSTRUMENTATION_STATUS: current=1')
 $script:stream.Enqueue('INSTRUMENTATION_STATUS: numtests=1')
 $script:stream.Enqueue('INSTRUMENTATION_STATUS: test='+$Method)
 $script:stream.Enqueue('INSTRUMENTATION_STATUS_CODE: '+$Code)
}
function Start-A5PublicReadTransport($Session) {
 $script:markerSession=$Session
 $script:starts++
 $script:stream=[Collections.Generic.Queue[string]]::new()
 $script:resultQueued=$false
 FixtureQueueCase 1
 $script:stream.Enqueue('INSTRUMENTATION_STATUS: a5PublicRead='+(FixtureStatus $Session $true))
 $script:stream.Enqueue('INSTRUMENTATION_STATUS_CODE: 2')
}
function Read-A5PublicTransportStep($Session,[int]$Milliseconds){
 if($Session.Phase -ceq 'OBSERVATION_PENDING' -and !$script:resultQueued){
  $script:resultQueued=$true
  $mark=FixtureStatus $Session $false
  if($mark){
   if($script:tailMode -ceq 'wrong-nonce'){$mark=$mark.Replace($Session.Nonce,('e'*32))}
   $script:stream.Enqueue('INSTRUMENTATION_STATUS: a5PublicRead='+$mark)
   $script:stream.Enqueue('INSTRUMENTATION_STATUS_CODE: 2')
   switch -CaseSensitive ($script:tailMode){
    'aborted' { $script:stream.Enqueue('INSTRUMENTATION_ABORTED: synthetic completion failure') }
    'short' {}
    default {
     if($script:tailMode -ceq 'wrong-case'){FixtureQueueCase 0 'differentCase'}
     elseif($script:tailMode -ceq 'skipped'){FixtureQueueCase -3}
     else{FixtureQueueCase 0}
     if($script:tailMode -ceq 'two-finishes'){FixtureQueueCase 0}
     $script:stream.Enqueue('INSTRUMENTATION_RESULT: stream=')
     if($script:tailMode -ceq 'two-junit-tests'){$script:stream.Enqueue('OK (2 tests)')}
     else{$script:stream.Enqueue('OK (1 test)')}
     if($script:tailMode -ceq 'bad-code'){$script:stream.Enqueue('INSTRUMENTATION_CODE: -2')}
     else{$script:stream.Enqueue('INSTRUMENTATION_CODE: -1')}
    }
   }
  }
 }
 if($script:stream.Count){return @{kind='LINE';line=$script:stream.Dequeue()}}
 return @{kind='EOF'}
}
function Confirm-A5PublicReadHostExit($Session,[int]$Milliseconds){
 if($script:loseOfflineAtExit){$script:offline=$false}
 return $script:hostExit
}
function Get-W5AdbRaw([string[]]$Remote,[string]$Local){
 Confirm-W5LiveOffline
 if($Remote.Count -ne 4 -or ($Remote[0..2] -join ':') -cne 'run-as:com.glassnews.app.mobile:cat' -or
    $Remote[3] -cnotmatch '\Afiles/a5-public/[a-f0-9]{32}/(?:bbc-sport|hn-thread|bbc-technology-rss)/(prepared|receipt|failure)\.json\z'){
  throw 'mock transport scope broken'
 }
 $leaf=Split-Path -Leaf $Local
 if(Test-Path -LiteralPath $Local){throw 'cannot replace mock evidence'}
 $b=if($script:breakDigest){[Text.Encoding]::UTF8.GetBytes('wrong fixture bytes')}else{$script:fixtureBody[$leaf]}
 [IO.File]::WriteAllBytes($Local,$b)
 $script:pulls++
}
function Invoke-W5Adb([string[]]$Remote,[string]$Log){
 Confirm-W5LiveOffline
 $s=$script:markerSession
 $prefix="run-as com.glassnews.app.mobile sh -c '"
 if($Remote.Count -ne 2 -or $Remote[0] -cne 'shell' -or
    !$Remote[1].StartsWith($prefix,[StringComparison]::Ordinal) -or !$Remote[1].EndsWith("'") -or
    $Log -cne ('public-marker-'+$s.Nonce+'.log')){throw 'unexpected operation in mock ADB'}
 $transaction=$Remote[1].Substring($prefix.Length,$Remote[1].Length-$prefix.Length-1)
 $dir=('files/a5-public/{0}/{1}' -f $s.Nonce,$s.Probe)
 $tmp=$dir+'/allow-online.pending'
 $dest=$dir+'/allow-online.txt'
 $payload=('ALLOW:{0}:{1}' -f $s.Nonce,$s.Probe)
 $digest=Get-A5PublicDigest ([Text.Encoding]::ASCII.GetBytes($payload+[char]10))
 $ack=('A5_PUBLIC_MARKER_VERIFIED:{0}:{1}:{2}' -f $s.Nonce,$s.Probe,$digest)
 if(!$transaction.StartsWith('umask 077 && set -C && ') -or $transaction -cmatch '\b(?:ln|rm|curl|wget)\b' -or
    !$transaction.Contains('toybox mkdir -- '+$dir+'/allow-online.writer') -or
    !$transaction.Contains('toybox mv -n -T -- '+$tmp+' '+$dest) -or
    !$transaction.Contains($payload) -or !$transaction.Contains($ack)){throw 'mock marker scope broken'}
 $script:markerWrites++
 if($script:saveMarkerShell){
  $save=Join-Path $base 'marker-shell.txt'
  if(Test-Path -LiteralPath $save){throw 'refusing to replace synthetic shell fixture'}
  [IO.File]::WriteAllText($save,$transaction,[Text.UTF8Encoding]::new($false))
 }
 switch -CaseSensitive ($script:markerScenario) {
  'no-ack' { return }
  'wrong-ack' { return 'A5_PUBLIC_MARKER_VERIFIED:not-the-fixed-nonce' }
  'extra-output' { return ($ack+[char]10+'unexpected-extra-line') }
  'wrong-bytes' { return $ack.Replace($digest,('f'*64)) }
  'lose-owner' { $script:owned=$false }
  'lose-offline' { $script:offline=$false }
 }
 return $ack
}
function FixtureGrant($s){return ('A5-ONE-PUBLIC-GET:{0}:{1}:{2}' -f $s.Probe,$s.Nonce,$s.Prepared.readySha256)}
function Expect-Fail([scriptblock]$Action,[string]$Expected){
 $did=$false
 try{& $Action}catch{if($_.Exception.Message -cnotmatch $Expected){throw};$did=$true}
 if(!$did){throw ('Did not reject: '+$Expected)}
}
`,
      body,
      "Write-Output 'A5 synthetic wrapper evidence only'",
    ].join('\n')
    const result = spawnSync(pwsh, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(command, 'utf16le').toString('base64'),
    ], { encoding: 'utf8', timeout: 18_000 })
    expect(result.error).toBeUndefined()
    expect(result.status, (result.stderr || '').slice(-2600)).toBe(0)
    expect(result.stdout).toContain('A5 synthetic wrapper evidence only')
    after?.(dir)
  } finally {
    const actual = realpathSync(dir)
    if (actual === dir && dirname(actual) === realpathSync(tmpdir()) &&
        basename(actual).startsWith('gn-a5-public-mock-')) {
      rmSync(actual, { recursive: true, force: true })
    }
  }
}

describe('W5 Android public workload host wrapper, mock only', () => {
  it('contains no automatic connectivity, proxy, app install, or device fallback commands', () => {
    const ps = readFileSync(source, 'utf8')
    expect(ps).not.toMatch(/\b(?:svc\s+(?:wifi|data)|airplane-mode|Set-NetFirewall|Disable-NetFirewall|http_proxy|adb\s+devices|kill-server)\b/i)
    expect(ps).toContain('GlassNewsMobilePublicReadTest#readsOnlyOneExplicitlyAuthorizedPublicItem')
    expect(ps).toContain('[IO.FileMode]::CreateNew')
  })

  psTest('requires sealed READY and explicit same-sample grant, observes first, and collects only after offline', () => {
    synthesize(String.raw`
$s=Start-A5PublicReadPreparation -Probe bbc-sport -Nonce ('d'*32)
if($s.Phase -cne 'READY' -or $s.Prepared.outcome -cne 'PREPARED_NOT_RUN' -or $script:markerWrites -ne 0){throw 'unexpected readiness'}
Expect-Fail {Grant-A5PublicReadOnce -Session $s -ProbeGrant 'one-scoped-public-get'} 'explicit matching'
Expect-Fail {Wait-A5PublicReadObservation -Session $s} 'before the one-sample grant'
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
Expect-Fail {Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)} 'explicit matching'
if($script:markerWrites -ne 1 -or !$script:offline){throw 'unexpected marker count or host connectivity mutation'}
$script:offline=$false
$pending=Wait-A5PublicReadObservation -Session $s
if(!$pending.receiptMarkerSeen -or $pending.rawReceiptCollected){throw 'observation pulled data early'}
$online=Receive-A5PublicReadEvidence -Session $s
if($online.outcome -cne 'PARTIAL' -or $online.finalization.status -cne 'GUEST_OFFLINE_UNVERIFIED' -or
   $online.instrumentationVerified -ne $false -or $online.httpStatus -cne 'UNKNOWN' -or $script:pulls -ne 1){
 throw 'online collection consumed evidence or reported success'
}
$script:offline=$true
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'SUCCESS_WITH_ITEMS' -or $r.httpStatus -ne 200 -or $r.uiResultCount -ne 2 -or
   $r.nativeGetCount -ne 1 -or $r.finalization.status -cne 'COMPLETE' -or !$r.finalization.normalInstrumentationCode -or
   $r.finalization.caseStarts -ne 1 -or $r.finalization.caseNormalFinishes -ne 1 -or
   $r.finalization.exactJUnitOk -ne 1 -or $r.finalization.ownedHost -cne 'HOST_EXIT_ZERO' -or
   !$r.finalization.guestStdoutEnded -or $r.instrumentationVerified -isnot [bool] -or !$r.instrumentationVerified -or
   !$r.finalization.guestCleanupOffline){throw 'observation or full mechanism was not validated'}
Stop-A5PublicReadPreparation -Session $s
$r2=Start-A5PublicReadPreparation -Probe bbc-sport -Nonce ('e'*32)
Expect-Fail {Grant-A5PublicReadOnce -Session $r2 -ProbeGrant (FixtureGrant $r2)} 'exist'
if($script:markerWrites -ne 1){throw 'repeat created another grant'}
`)
  })

  psTest('rejects wrong target, default ADB port, wrong owner, online start, and corrupt evidence', () => {
    synthesize(String.raw`
Expect-Fail {Start-A5PublicReadPreparation -Probe 'example.test' -Nonce ('d'*32)} 'fixed public-read scope'
$adbPort=5037
Expect-Fail {Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)} 'private Android fixture'
$adbPort=27607
$script:owned=$false
Expect-Fail {Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)} 'private Android fixture'
$script:owned=$true;$script:offline=$false
Expect-Fail {Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)} 'requires offline'
$script:offline=$true;$script:breakDigest=$true
Expect-Fail {Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)} 'do not match instrumentation'
$script:breakDigest=$false;$script:noReady=$true
$nr=Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('e'*32)
if($nr.Prepared.outcome -cne 'NOT_RUN' -or $nr.Prepared.httpStatus -cne 'UNKNOWN' -or $script:markerWrites -ne 0 -or
   $script:starts -ne 2){throw 'unexpected attempt despite no tuple or readiness'}
`)
  })

  psTest('keeps unknown HTTP and non-success distinct, and cannot credit a forged green marker', () => {
    synthesize(String.raw`
$script:wantOutcome='EMPTY_OR_ERROR_UNKNOWN';$script:wantHttp='UNKNOWN';$script:wantItems=0
$s=Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'EMPTY_OR_ERROR_UNKNOWN' -or $r.httpStatus -cne 'UNKNOWN' -or $r.uiResultCount -ne 0){throw 'UNKNOWN was promoted'}
$script:wantOutcome='SUCCESS_WITH_ITEMS';$script:wantHttp=200;$script:wantItems=0
$s=Start-A5PublicReadPreparation -Probe bbc-technology-rss -Nonce ('e'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
Expect-Fail {Receive-A5PublicReadEvidence -Session $s} 'do not prove a fresh success'
`)
  })

  psTest('does not pass on a sealed RESULT followed by an aborted mobile testcase', () => {
    synthesize(String.raw`
$script:tailMode='aborted'
$s=Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'PARTIAL' -or $r.finalization.status -cne 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER' -or
   $r.sampleOutcome -cne 'SUCCESS_WITH_ITEMS' -or
   $r.httpStatus -ne 200 -or $r.uiResultCount -ne 2){throw ('RESULT only was allowed to pass after abort: '+$r.outcome)}
`)
  })

  psTest('does not pass on a complete guest footer while the owned host process has not exited', () => {
    synthesize(String.raw`
$script:hostExit='HOST_STILL_RUNNING'
$s=Start-A5PublicReadPreparation -Probe bbc-technology-rss -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'PARTIAL' -or $r.finalization.status -cne 'HOST_STILL_RUNNING' -or
   $r.sampleOutcome -cne 'SUCCESS_WITH_ITEMS' -or
   $r.httpStatus -ne 200 -or $r.uiResultCount -ne 2){throw ('RESULT only was allowed to pass before host exit: '+$r.outcome)}
`)
  })

  psTest.each([
    ['short', 'HOST_EXIT_ZERO', 'GUEST_COMPLETION_UNPROVEN'],
    ['wrong-case', 'HOST_EXIT_ZERO', 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'],
    ['skipped', 'HOST_EXIT_ZERO', 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'],
    ['two-finishes', 'HOST_EXIT_ZERO', 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'],
    ['two-junit-tests', 'HOST_EXIT_ZERO', 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'],
    ['bad-code', 'HOST_EXIT_ZERO', 'GUEST_STREAM_FAILED_OR_OUT_OF_ORDER'],
    ['normal', 'HOST_NONZERO', 'HOST_NONZERO'],
    ['normal', 'HOST_DRAIN_INCOMPLETE', 'HOST_DRAIN_INCOMPLETE'],
  ] as const)('retains only PARTIAL for tail %s / owned process %s', (tail, host, reason) => {
    synthesize(
      '$script:tailMode=' + literal(tail) + '; $script:hostExit=' + literal(host) + '; $reason=' + literal(reason) +
      String.raw`
$s=Start-A5PublicReadPreparation -Probe bbc-technology-rss -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'PARTIAL' -or $r.instrumentationVerified -ne $false -or $r.finalization.status -cne $reason -or $r.httpStatus -ne 200 -or
   $r.sampleOutcome -cne 'SUCCESS_WITH_ITEMS' -or $r.uiResultCount -ne 2){
 throw ('invalid classification '+$r.outcome+' / '+$r.finalization.status)
}
`)
  })

  psTest('keeps a complete matching instrument result partial if guest cleanup is not proven after exit', () => {
    synthesize(String.raw`
$script:loseOfflineAtExit=$true
$s=Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
[void](Wait-A5PublicReadObservation -Session $s)
$r=Receive-A5PublicReadEvidence -Session $s
if($r.outcome -cne 'PARTIAL' -or $r.instrumentationVerified -ne $false -or
   $r.finalization.status -cne 'GUEST_CLEANUP_UNVERIFIED' -or $r.finalization.guestCleanupOffline -ne $false -or
   $r.httpStatus -ne 200 -or $r.sampleOutcome -cne 'SUCCESS_WITH_ITEMS'){
 throw 'guest cleanup lost after owned exit should not pass'
}
`)
  })

  psTest('does not attach a result with a different nonce to the selected sample', () => {
    synthesize(String.raw`
$script:tailMode='wrong-nonce'
$s=Start-A5PublicReadPreparation -Probe hn-thread -Nonce ('d'*32)
Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)
$seen=Wait-A5PublicReadObservation -Session $s
$r=Receive-A5PublicReadEvidence -Session $s
if($seen.receiptMarkerSeen -or $r.outcome -cne 'NO_VERIFIED_RECEIPT' -or $script:pulls -ne 1 -or
   $r.httpStatus -cne 'UNKNOWN'){throw 'different nonce was credited'}
`)
  })

  psTest.each([
    ['no-ack', 'exact marker proof'],
    ['wrong-ack', 'exact marker proof'],
    ['extra-output', 'exact marker proof'],
    ['wrong-bytes', 'exact marker proof'],
    ['lose-owner', 'private Android fixture'],
    ['lose-offline', 'requires offline'],
  ] as const)('does not allow the guest online when marker proof has %s', (scenario, reminder) => {
    synthesize(
      '$script:markerScenario=' + literal(scenario) + '; $why=' + literal(reminder) +
      String.raw`
$s=Start-A5PublicReadPreparation -Probe bbc-sport -Nonce ('d'*32)
Expect-Fail {Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)} $why
if($s.Phase -cne 'GRANT_UNCERTAIN'){throw 'ambiguous marker advanced to GO'}
$script:offline=$true;$script:owned=$true
Expect-Fail {Wait-A5PublicReadObservation -Session $s} 'before the one-sample grant'
$r=Start-A5PublicReadPreparation -Probe bbc-sport -Nonce ('e'*32)
Expect-Fail {Grant-A5PublicReadOnce -Session $r -ProbeGrant (FixtureGrant $r)} 'exist'
if($script:markerWrites -ne 1){throw 'ambiguity did not consume the one allowed publication'}
`)
  })

  markerShellTest('executes the generated publication in isolated local fixtures with no Android or network', () => {
    synthesize([
      '$script:saveMarkerShell=$true',
      "$s=Start-A5PublicReadPreparation -Probe bbc-sport -Nonce ('d'*32)",
      'Grant-A5PublicReadOnce -Session $s -ProbeGrant (FixtureGrant $s)',
      "if($s.Phase -cne 'GRANTED' -or !$script:offline){throw 'healthy marker did not gate before GO'}",
    ].join('\n'), (dir) => {
      const command = readFileSync(join(dir, 'marker-shell.txt'), 'utf8')
      // Execute only the generated shell body, not adb/run-as. Model the exact
      // Toybox argument shapes against real local files, independent of the host
      // coreutils dialect. This does not verify Toybox on a real Android device.
      writeFileSync(join(dir, 'toybox-fixture.cjs'), String.raw`
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const [verb, ...args] = process.argv.slice(2)
const matches = (prefix, count) => args.length === count && prefix.every((flag, i) => args[i] === flag)

try {
  if (verb === 'mkdir' && matches(['--'], 2)) {
    fs.mkdirSync(args[1])
  } else if (verb === 'cmp' && matches(['-s'], 3) && args[2] === '-') {
    process.exitCode = fs.readFileSync(args[1]).equals(fs.readFileSync(0)) ? 0 : 1
  } else if (verb === 'stat' && matches(['-c', '%d:%i'], 3)) {
    const { dev, ino } = fs.statSync(args[2], { bigint: true })
    process.stdout.write(dev + ':' + ino + '\n')
  } else if (verb === 'mv' && matches(['-n', '-T', '--'], 5)) {
    const [, , , from, to] = args
    // These fixtures are serial, with no concurrent writers in the host tree.
    if (process.env.MODE !== 'skipped-mv' && !fs.lstatSync(to, { throwIfNoEntry: false })) {
      if (process.env.MODE === 'copied-mv') {
        fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL)
        fs.renameSync(from, from + '.mock-preserved')
      } else {
        fs.renameSync(from, to)
      }
    }
  } else if (verb === 'sha256sum' && matches([], 1)) {
    const digest = process.env.MODE === 'wrong-digest'
      ? '0'.repeat(64)
      : createHash('sha256').update(fs.readFileSync(args[0])).digest('hex')
    process.stdout.write(digest + '  ' + args[0] + '\n')
  } else {
    process.exitCode = 98
  }
} catch {
  process.exitCode = 1
}
`, 'utf8')
      const toybox = [
        'toybox() { "$TOYBOX_FIXTURE_NODE" ../toybox-fixture.cjs "$@"; }',
        'printf() {',
        '  if [ "$MODE" = partial ] && [ -z "$TRUNCATED" ]; then TRUNCATED=1; builtin printf "%s" short; else builtin printf "$@"; fi',
        '}',
      ].join('\n')
      const nonce = 'd'.repeat(32)
      const payload = 'ALLOW:' + nonce + ':bbc-sport\n'
      const ack = 'A5_PUBLIC_MARKER_VERIFIED:' + nonce + ':bbc-sport:' +
        createHash('sha256').update(payload, 'ascii').digest('hex') + '\n'
      for (const mode of ['healthy', 'existing-target', 'existing-source', 'second-writer', 'partial',
        'skipped-mv', 'copied-mv', 'wrong-digest']) {
        const sandbox = join(dir, mode)
        const scope = join(sandbox, 'files', 'a5-public', nonce, 'bbc-sport')
        mkdirSync(scope, { recursive: true })
        const dest = join(scope, 'allow-online.txt')
        const pending = join(scope, 'allow-online.pending')
        const writer = join(scope, 'allow-online.writer')
        if (mode === 'existing-target') writeFileSync(dest, 'sentinel target\n', { flag: 'wx' })
        if (mode === 'existing-source') writeFileSync(pending, 'sentinel source\n', { flag: 'wx' })
        if (mode === 'second-writer') mkdirSync(writer)
        const result = spawnSync(posixShell, ['--noprofile', '--norc', '-c', toybox + '\n' + command], {
          cwd: sandbox, env: {
            ...process.env, MODE: mode, TRUNCATED: '', BASH_ENV: '', ENV: '',
            TOYBOX_FIXTURE_NODE: process.execPath.replaceAll('\\', '/'),
          },
          encoding: 'utf8', timeout: 4_000,
        })
        expect(result.error, mode).toBeUndefined()
        if (mode === 'healthy') {
          expect(result.status, result.stderr).toBe(0)
          expect(result.stdout).toBe(ack)
          expect(readFileSync(dest, 'ascii')).toBe(payload)
          expect(existsSync(pending)).toBe(false)
        } else {
          expect(result.status, mode).toBe(1)
          expect(result.stdout, mode).toBe('')
          if (mode === 'existing-target') expect(readFileSync(dest, 'ascii')).toBe('sentinel target\n')
          else if (mode === 'copied-mv' || mode === 'wrong-digest') expect(readFileSync(dest, 'ascii')).toBe(payload)
          else expect(existsSync(dest), mode).toBe(false)
          if (mode === 'existing-source') expect(readFileSync(pending, 'ascii')).toBe('sentinel source\n')
          if (mode === 'partial') expect(readFileSync(pending, 'ascii')).toBe('short')
          if (mode === 'skipped-mv') expect(readFileSync(pending, 'ascii')).toBe(payload)
        }
      }
    })
  })
})
