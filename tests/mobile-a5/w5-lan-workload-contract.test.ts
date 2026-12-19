import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const path = 'scripts/mobile-a5/w5-lan-interop-workload.ps1'
const source = readFileSync(path, 'utf8')

describe('W5 LAN workload gate without an Android device', () => {
  it('is bound to the existing owned runner and contains no network or permission reconfiguration', () => {
    expect(source).toContain('function Invoke-W5LanInterop')
    expect(source).toContain('Test-W5Owned')
    expect(source).toContain('Confirm-W5LiveOffline')
    expect(source).toContain('ConfirmForegroundReady')
    expect(source).toContain('127.0.0.1')
    expect(source).toContain('10.0.2.2')
    expect(source).toContain('A5_LAN_WORKLOAD_READY:')
    expect(source).toContain('Test-W5LanPrivateHandoff')
    expect(source).toContain('CopyToAsync($child.StandardInput.BaseStream)')
    expect(source).toContain('cache/a5-lan-')
    expect(source).not.toMatch(/pm\s+grant|settings\s+(?:put|delete)|svc\s+(?:wifi|data)|netsh|Invoke-WebRequest|--no-verify/i)
    expect(source).not.toMatch(/\b(?:start-server|kill-server|force-stop|reboot)\b/)
  })

  it.runIf(process.platform === 'win32')('parses the script and accepts only complete matching simulated receipts', () => {
    // Dot-source function definitions only. Never run the device workload or its guest action.
    const fixture = String.raw`
$ErrorActionPreference='Stop'
$tokens=$null
$syntax=$null
$path=(Resolve-Path -LiteralPath 'scripts/mobile-a5/w5-lan-interop-workload.ps1').Path
$ast=[Management.Automation.Language.Parser]::ParseFile($path,[ref]$tokens,[ref]$syntax)
if($syntax.Count -ne 0){throw 'Wrapper parser reported a diagnostic'}
$top=@($ast.EndBlock.Statements | Where-Object { $_ -isnot [Management.Automation.Language.FunctionDefinitionAst] })
if($top.Count -ne 0){throw 'Dot-source would execute actions'}
. $path
$test='syncsThroughForegroundLan'
if((Get-W5LanMethod 'seed') -cne 'importsLanSeedThroughSettingsV4' -or
  (Get-W5LanMethod 'sync-first') -cne $test -or
  (Get-W5LanMethod 'sync-repeat') -cne 'repeatsLanSyncWithoutDuplicatingItems'){throw 'Unbound phase'}
$id=('1'*32); $other=('2'*32); $phase='sync-first'
$stream=@(
  'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileLanInteropTest',
  "INSTRUMENTATION_STATUS: test=$test", 'INSTRUMENTATION_STATUS_CODE: 1',
  "INSTRUMENTATION_STATUS: a5Lan=A5_LAN_WAIT_PERMISSION:$id",'INSTRUMENTATION_STATUS_CODE: 2',
  "INSTRUMENTATION_STATUS: a5Lan=A5_LAN:$($phase):$id",'INSTRUMENTATION_STATUS_CODE: 2',
  'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileLanInteropTest',
  "INSTRUMENTATION_STATUS: test=$test", 'INSTRUMENTATION_STATUS_CODE: 0',
  'OK (1 test)', 'INSTRUMENTATION_CODE: -1'
)
function Replay($lines){
  $state=New-W5LanTestStatus
  foreach($line in $lines){[void](Add-W5LanTestStatus $state $line $phase $id $test)}
  return $state
}
$ok=Replay $stream
if(!(Test-W5LanTestStatus $ok 0) -or $ok.permission -ne 1){throw 'Matching synthetic trace did not pass'}
$wrong=Replay ($stream -replace "A5_LAN:$($phase):$id","A5_LAN:$($phase):$other")
if(Test-W5LanTestStatus $wrong 0){throw 'Other run matched'}
$assumed=Replay ($stream -replace '^INSTRUMENTATION_STATUS_CODE: 0$','INSTRUMENTATION_STATUS_CODE: -4')
if(Test-W5LanTestStatus $assumed 0){throw 'Skipped test matched'}
$missing=Replay ($stream | Where-Object {$_ -cne 'INSTRUMENTATION_CODE: -1'})
if(Test-W5LanTestStatus $missing 0){throw 'Incomplete trace matched'}
if(Test-W5LanTestStatus $ok 17){throw 'Nonzero client exit matched'}
$accepted=@{completed=1;closed=$true;rejectedNonTarget=0;bothBookmarks=$true;trackingPreserved=$true;desktopContextPreserved=$true;dbIntegrity='ok'}
$commit=('a'*40)
$receipt=@{commit=$commit;mode='serve';verified=$true;exitCode=0;blockedUnexpectedNetwork=$false
  hostPermitsOutgoingNetwork=$false;temporaryPairingUriRetained=$false;projectEnvFilesUsed=$false;privateArtifactsAclVerified=$true}
if(!(Test-W5LanHostAccepted $accepted $receipt $commit)){throw 'Synthetic desktop outcome rejected'}
$accepted.completed=$true
if(Test-W5LanHostAccepted $accepted $receipt $commit){throw 'Boolean replaced a numeric shipment count'}
$accepted.completed=1
$receipt.temporaryPairingUriRetained=$true
if(Test-W5LanHostAccepted $accepted $receipt $commit){throw 'Retained temporary handoff accepted'}
$receipt.temporaryPairingUriRetained=$false
if(Test-W5LanHostAccepted $accepted $receipt ('b'*40)){throw 'Different frozen desktop source accepted'}
$receipt.privateArtifactsAclVerified=$false
if(Test-W5LanHostAccepted $accepted $receipt $commit){throw 'Desktop result without private ACL proof accepted'}
'LAN_WRAPPER_CONTRACT_OK'
`
    const result = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(fixture, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 15_000 })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe('LAN_WRAPPER_CONTRACT_OK')
  })
})
