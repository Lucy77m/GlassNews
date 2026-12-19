import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const path = 'scripts/mobile-a5/w5-file-interop-workload.ps1'
const source = readFileSync(path, 'utf8')

describe('W5 Android file transport contract (no device)', () => {
  it('requires the owned offline file-only context and never changes system or app setup', () => {
    expect(source).toContain("if ($Plan -cne 'file-interop'")
    expect(source).toContain('$record.freshGuestNoGlassNews -ne $true')
    expect(source).toContain('$record.installed -ne $true')
    expect(source).toContain('Test-W5Owned')
    expect(source).toContain('Confirm-W5LiveOffline')
    expect(source).toContain('$guard.ScriptBlock.File -ine $ownerScript')
    expect(source).toContain('Get-W5FileInteropFixtureLayout $BuildCommit $FileFixtureRunId')
    expect(source).toContain('$snapshotCommit -cne $BuildCommit')
    expect(source).toContain("$ready.commit -cne $BuildCommit")
    expect(source).not.toContain('avd-files-w5-desktop-r3')
    expect(source).toContain('device-file-claimed.json')
    expect(source).toContain("'-e','a5FileFixtureRunId',$FileFixtureRunId")
    expect(source).toContain('$guestReceipt.fixtureRunId -cne $FileFixtureRunId')
    expect(source).toContain('Assert-W5PrivateArtifactDirectory -Path $fixtureFolder')
    expect(source).not.toMatch(/pm\s+(?:clear|grant|revoke|install)|adb\s+(?:connect|push|pull|pair)|(?:start|kill)-server|reboot/i)
  })

  it('uses only app-private known leaves and binary stdin for the synthetic one-shot value', () => {
    expect(source).toContain('$guestRoot="files/a5/$nonce"')
    expect(source).toContain('$proc.StandardInput.BaseStream')
    expect(source).toContain("'shell','-T','run-as',$package")
    expect(source).toContain("Invoke-W5FilePrivateMutation \"umask 077; set -C; cat > $guestRoot/$phraseName\" $ephemeral")
    expect(source).toContain("if ($Leaf -cnotin @('interop-receipt.json','mobile-backup.json'))")
    expect(source).toContain('Assert-W5FileOutputContainsNoPhrase $systemLog.bytes')
    expect(source).toContain('Assert-W5FileOutputContainsNoPhrase $systemLog.errors')
    expect(source).toContain('Remove-Item -LiteralPath $onlyLeaf')
    expect(source).toContain('[Array]::Clear($ephemeral')
    expect(source).not.toContain('Write-W5FileBytes $runLog $systemLog.bytes')
    expect(source).not.toMatch(/Set-Clipboard|Get-Clipboard|Invoke-Expression|Write-(?:Output|Host|Warning)\s+\$ephemeral/i)
    expect(source).not.toMatch(/Remove-Item[^\n]*-Recurse|\brm -r\b/i)
    expect(source).not.toMatch(/StandardInput\.WriteLine|ArgumentList\.Add\(\$ephemeral/i)
  })

  it('keeps the written handoff and workload result at Android-only, not an overall PASS', () => {
    expect(source).toContain("result='ANDROID_PASS_DESKTOP_RETURN_NOT_RUN';androidResult='PASS';desktopReturn='NOT_RUN'")
    expect(source).toContain('Complete-W5FileInteropAndroidPhase $state $mobileDigest $digest')
    expect(source).not.toMatch(/\$state\.result\s*=\s*['"]PASS['"]/i)
    expect(source.indexOf("if ($safeTrace.terminal -cne 'junit-completed'")).toBeLessThan(
      source.indexOf('        Wait-W5StableServices 3'))
    expect(source.indexOf('        Wait-W5StableServices 3')).toBeLessThan(
      source.indexOf("$guestReceiptBytes=Get-W5FileProof 'interop-receipt.json'"))
  })

  it.runIf(process.platform === 'win32')('parses without side effects and rejects incomplete simulated receipts', () => {
    // No ADB invocation, test fixture secrets, guest data, network, or Gradle.
    const replay = [
      "$ErrorActionPreference='Stop'",
      "$tokens=$null; $errors=$null",
      "$p=(Resolve-Path -LiteralPath 'scripts/mobile-a5/w5-file-interop-workload.ps1').Path",
      '$ast=[Management.Automation.Language.Parser]::ParseFile($p,[ref]$tokens,[ref]$errors)',
      "if($errors.Count -ne 0){throw 'File interop wrapper parser failed'}",
      "if(@($ast.EndBlock.Statements | Where-Object { $_ -isnot [Management.Automation.Language.FunctionDefinitionAst] }).Count){throw 'Dot-source would execute work'}",
      '. $p',
      "$steps=[ordered]@{}; $Plan='all'",
      "function Test-W5Owned { throw 'Wrong plan must not even call the owner probe' }",
      "function Confirm-W5LiveOffline { throw 'Wrong plan must not request guest state' }",
      'Invoke-W5FileInterop',
      "if($steps['file-interop'].result -cne 'NOT_RUN'){throw 'Unapproved plan attempted work'}",
      "$nonce=('a'*32); $other=('b'*32); $hash=('c'*64); $commit=('d'*40)",
      '$layout=Get-W5FileInteropFixtureLayout $commit $other',
      "if($layout.snapshot -cne ('artifacts/mobile-a5/w5/avd-files-build-'+$commit) -or $layout.fixture -cne ($layout.snapshot+'/artifacts/mobile-a5/w5/avd-files-'+$other)){throw 'Fresh exact layout mismatch'}",
      "if((Get-W5FileInteropFixtureLayout $commit '..\\escape') -or (Get-W5FileInteropFixtureLayout ('a'*39) $other) -or (Get-W5FileInteropFixtureLayout $commit ('B'*32))){throw 'Unchecked input entered the fixture path'}",
      "$names=@('preflight','fixture-validation','fresh-native-library','desktop-direct-first','desktop-direct-repeat','desktop-gnxfer-first','desktop-gnxfer-repeat','native-activity-reopen','foreground-native-export','native-export-file','receipt-seal')",
      "$stages=@($names | ForEach-Object { 'INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_STAGE:'+$nonce+':'+$_ })",
      '$trace=@(',
      "'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileFileInteropTest',",
      "'INSTRUMENTATION_STATUS: test=isolatedDesktopMobileBackupRoundTripThroughSettings',",
      "'INSTRUMENTATION_STATUS_CODE: 1',",
      "\"INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_START:$nonce\",",
      "'INSTRUMENTATION_STATUS_CODE: 2')+$stages+@(",
      "\"INSTRUMENTATION_STATUS: a5FileInterop=A5_FILE_INTEROP_PASS:$($nonce):$hash\",",
      "'INSTRUMENTATION_STATUS_CODE: 2',",
      "'INSTRUMENTATION_STATUS_CODE: 0',",
      "'OK (1 test)',",
      "'INSTRUMENTATION_CODE: -1')",
      'function Replay($frames,[int]$code=0,[string]$id=$nonce){ Get-W5FileInteropReceiptHash ($frames -join [Environment]::NewLine) $id $code }',
      "if((Replay $trace) -cne $hash){throw 'Valid synthetic trace did not prove exact receipt'}",
      "if(Replay $trace 0 $other){throw 'Wrong nonce was accepted'}",
      "if(Replay $trace 12){throw 'Nonzero client exit was accepted'}",
      "if(Replay ($trace -creplace '^INSTRUMENTATION_STATUS_CODE: 0$','INSTRUMENTATION_STATUS_CODE: -4')){throw 'Skipped case was accepted'}",
      "if(Replay ($trace | Where-Object {$_ -cne 'INSTRUMENTATION_CODE: -1'})){throw 'Missing runner terminal code was accepted'}",
      "if(Replay ($trace | Where-Object {$_ -cnotmatch 'A5_FILE_INTEROP_PASS:'})){throw 'Missing app proof was accepted'}",
      "$pass=($trace | Where-Object {$_ -cmatch 'A5_FILE_INTEROP_PASS:'})",
      'if(Replay ($trace + $pass)){throw "Duplicate app proof was accepted"}',
      'if(Replay ($trace + ($pass.Replace($nonce,$other)))){throw "Foreign app proof was accepted"}',
      "if(Replay ($trace | Where-Object {$_ -cne $stages[4]})){throw 'Missing phase incorrectly accepted'}",
      "if(Replay ($trace -creplace 'desktop-direct-repeat$','unexpected-raw-marker')){throw 'Unknown phase incorrectly accepted'}",
      "if(Replay ($trace + ($stages[0].Replace($nonce,$other)))){throw 'Foreign stage incorrectly accepted'}",
      "$partial=($trace[0..7] + 'SYNTHETIC_UNFILTERED_FRAME') -join [Environment]::NewLine",
      "$summary=Get-W5FileInteropSafeTrace $partial $nonce (-1) $true $true",
      "if(!$summary.androidTestEntered -or !$summary.phaseOrderVerified -or $summary.phasesObserved -ne 3 -or $summary.lastPhase -cne 'fresh-native-library' -or $summary.terminal -cne 'client-deadline' -or ($summary|ConvertTo-Json) -like '*SYNTHETIC_UNFILTERED_FRAME*'){throw 'Partial output did not stay a safe milestone-only report'}",
      "$full=Get-W5FileInteropSafeTrace ($trace -join [Environment]::NewLine) $nonce 0 $false $false",
      "if($full.terminal -cne 'junit-completed' -or $full.lastPhase -cne 'receipt-seal'){throw 'Complete final trace not recognized'}",
      "if(Replay ($trace + 'INSTRUMENTATION_ABORTED: System has crashed.')){throw 'System abort was accepted'}",
      "$androidEmpty=[ordered]@{result='FAIL';desktopReturn='NOT_RUN';hostOneShotLeaf='REMOVED';guestOneShotLeaf='REMOVED'}",
      '$backup=("d"*64); $receipt=("e"*64)',
      'Complete-W5FileInteropAndroidPhase $androidEmpty $backup $receipt',
      "if($androidEmpty.result -cne 'ANDROID_PASS_DESKTOP_RETURN_NOT_RUN' -or $androidEmpty.androidResult -cne 'PASS' -or $androidEmpty.desktopReturn -cne 'NOT_RUN' -or $androidEmpty.mobileBackupSha256 -cne $backup -or $androidEmpty.androidReceiptSha256 -cne $receipt){throw 'Unproven desktop return was labeled an overall pass'}",
      "$guess=[ordered]@{result='FAIL';desktopReturn='PASS';hostOneShotLeaf='REMOVED';guestOneShotLeaf='REMOVED'}",
      '$rejected=$false; try { Complete-W5FileInteropAndroidPhase $guess $backup $receipt } catch { $rejected=$true }',
      "if(!$rejected -or $guess.result -cne 'FAIL'){throw 'A prefilled desktop status bypassed the independent receipt'}",
      "'W5_FILE_WORKLOAD_CONTRACT_OK'",
    ].join('\n')
    const checked = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(replay, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 15_000 })
    expect(checked.error).toBeUndefined()
    expect(checked.status, checked.stderr).toBe(0)
    expect(checked.stdout.trim()).toBe('W5_FILE_WORKLOAD_CONTRACT_OK')
  })
})
