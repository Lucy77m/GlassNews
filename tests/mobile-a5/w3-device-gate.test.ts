import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const gate = readFileSync('scripts/verify-android-device.ps1', 'utf8')
const envSafe = { ...process.env, POWERSHELL_TELEMETRY_OPTOUT: '1' }
function fixture(body: string) {
  const code = "$ErrorActionPreference='Stop'; . ./scripts/android-device-gate.ps1; " + body
  return spawnSync('pwsh', ['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')], {encoding:'utf8',env:envSafe,timeout:20000})
}
const id = 'd'.repeat(32)
function stream(names = ['one','two','three'], receipt = id) {
  const rows = names.flatMap((name) => [1,0].flatMap(status => [
    'INSTRUMENTATION_STATUS: class=com.glassnews.app.mobile.GlassNewsMobileSmokeTest',
    'INSTRUMENTATION_STATUS: test=' + name,
    'INSTRUMENTATION_STATUS_CODE: ' + status,
  ]))
  rows.splice(3,0,'INSTRUMENTATION_STATUS: a5RunId=A5_DEVICE_RECEIPT:' + receipt,'INSTRUMENTATION_STATUS_CODE: 2')
  return [...rows,'INSTRUMENTATION_CODE: -1']
}
function checkResults(groups: string[][]) {
  const encoded=Buffer.from(JSON.stringify(groups)).toString('base64')
  const result=fixture("$cases=([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('"+encoded+"'))|ConvertFrom-Json -NoEnumerate); foreach($lines in $cases){ Test-A5SmokeStream $lines @('one','two','three') '"+id+"' }")
  expect(result.status,result.stderr).toBe(0)
  return result.stdout.trim().split(/\r?\n/)
}
describe('device gate uses a named owned emulator and current instrumentation only', () => {
  it('refuses to choose any detected device, broad Gradle connected task or shared adb server', () => {
    expect(gate).not.toMatch(/\$devices\[0\]|\$emulators\[0\]|gradlew\.bat connectedDebugAndroidTest|emu kill/)
    expect(gate).toMatch(/-P \$AdbServerPort -s \$targetSerial shell am instrument/)
    expect(gate).toMatch(/:app:assembleDebugAndroidTest/)
    expect(gate).not.toContain('TEST-*.xml')
    expect(gate).toMatch(/Test-A5SmokeStream \$lines \$expected \$runId/)
  })
  it('accepts only the named emulator on its requested even console port with boot proof', () => {
    const out=fixture("Test-A5TargetSpec 'A5_phone' 5588 'emulator-5588'; Test-A5TargetSpec 'A5_phone' 5588 'emulator-5560'; Test-A5TargetSpec 'A5_phone' 5589 ''; Test-A5TargetSpec '../name' 5588 ''; Test-A5AvdIdentity @('A5_phone','OK') 'A5_phone' '1'; Test-A5AvdIdentity @('my_phone','OK') 'A5_phone' '1'; Test-A5AvdIdentity @('A5_phone','OK') 'A5_phone' '0'")
    expect(out.status,out.stderr).toBe(0)
    expect(out.stdout.trim().split(/\r?\n/)).toEqual(['True','False','False','False','True','False','False'])
  })
  it('accepts all three exact cases and rejects duplicated, skipped, stale or incomplete instrumentation', () => {
    const ok=stream()
    const skipped=[...ok]; skipped[skipped.lastIndexOf('INSTRUMENTATION_STATUS_CODE: 0')]='INSTRUMENTATION_STATUS_CODE: -3'
    expect(checkResults([ok,stream(['one','one','three']),stream(['one','two']),stream(undefined,'b'.repeat(32)),ok.slice(0,-1),skipped])).toEqual(['True','False','False','False','False','False'])
  })
})
