import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('same Android user home for both SDK environment conventions', () => {
  it('keeps AGP legacy and modern locations identical even in a fresh per-run directory', () => {
    // Pure paths only; this never creates a user profile or touches a device.
    const sample = [
      "$ErrorActionPreference='Stop'",
      '. ./scripts/android-device-gate.ps1',
      "$r=Join-Path (Get-Location) 'fixture with spaces'",
      '$p=Get-A5IsolatedAndroidHomes $r',
      '$p.SdkHome -ceq [IO.Path]::GetFullPath($r)',
      "$p.UserHome -ceq [IO.Path]::Combine($p.SdkHome,'.android')",
    ].join('; ')
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(sample, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 10000 })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim().split(/\r?\n/)).toEqual(['True', 'True'])
    const live = readFileSync('scripts/verify-android-device.ps1', 'utf8')
    expect(live).toMatch(/\$homes\s*=\s*Get-A5IsolatedAndroidHomes \$run\b/)
    // Also catch a later independent reassignment, even if the original wiring is retained.
    expect([...live.matchAll(/\$env:ANDROID_(USER|SDK)_HOME\s*=\s*([^;\r\n]+)/gi)]
      .map(m => [m[1], m[2].trim()])).toEqual([['USER', '$homes.UserHome'], ['SDK', '$homes.SdkHome']])
  })
})
