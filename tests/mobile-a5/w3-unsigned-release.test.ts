import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function run(snippet:string) {
  const code="$ErrorActionPreference='Stop'; . ./scripts/android-unsigned-gate.ps1; "+snippet
  return spawnSync('pwsh',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{encoding:'utf8',timeout:10000,env:{...process.env,POWERSHELL_TELEMETRY_OPTOUT:'1'}})
}
describe('A5 unsigned-only release boundary',()=>{
  it('short-circuits signing inputs before inspecting them; requires fresh release identity on both sides',()=>{
    const gradle=readFileSync('android/app/build.gradle','utf8')
    const script=readFileSync('scripts/build-android-release.ps1','utf8')
    expect(gradle).toMatch(/if \(!unsignedOnly && !debugOnly\) \{\s*def keystorePropertiesFile/)
    expect(gradle).toMatch(/archive\.getEntry\('base\/manifest\/AndroidManifest\.xml'\)/)
    expect(gradle).toContain('Unexpected packaged bundle identity')
    expect(script).toContain('-PglassnewsUnsignedOnly=true')
    expect(script).toContain(':app:verifyA5UnsignedBundleManifest')
    expect(script).toMatch(/Assert-A5FreshArtifacts @\(\$apkPath,\$aabPath,\$mappingPath\)/)
  })
  it('passes the SDK/JDK unsigned diagnostics only, not a signed, broken, or debuggable fixture',()=>{
    const r=run("$good=@('DOES NOT VERIFY','ERROR: Missing META-INF/MANIFEST.MF'); $jar=@('no manifest.','jar is unsigned.'); $id=@(\"package: name='com.glassnews.app.mobile' versionCode='102'\"); function T($a,$b,$c,$d,$e){try {Assert-A5UnsignedDiagnostics $a $b $c $d $e; 'ok'} catch {'reject'}}; T 1 $good 0 $jar $id; T 0 @('Verifies') 0 $jar $id; T 1 @('DOES NOT VERIFY','unreadable') 0 $jar $id; T 1 $good 0 @('jar verified.') $id; T 1 $good 0 $jar ($id+@('application-debuggable')); T 1 $good 0 $jar @('unrelated')")
    expect(r.status,r.stderr).toBe(0);expect(r.stdout.trim().split(/\r?\n/)).toEqual(['ok','reject','reject','reject','reject','reject'])
  })
  it('does not certify an old file just because it has the expected name',()=>{
    const r=run("$p='scripts/android-unsigned-gate.ps1';$t=(Get-Item -LiteralPath $p).LastWriteTimeUtc;Assert-A5FreshArtifacts @($p) $t.AddSeconds(-2); try {Assert-A5FreshArtifacts @($p) $t.AddSeconds(2);'unexpected'} catch {'stale'}")
    expect(r.status,r.stderr).toBe(0);expect(r.stdout.trim()).toBe('stale')
  })
})
