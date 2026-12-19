import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const hostPath = 'scripts/mobile-a5/w5-file-interop-workload.ps1'
const returnPath = 'scripts/verify-mobile-a5-w5-avd-file-return.ps1'
const leaves = ['contract-claim.json', 'contract-stage.json', 'contract-handoff.json', 'contract-return.json']

describe('W5 exact Android file proof custody (no device)', () => {
  it('binds the handoff and the actual immutable file consumed by the v23 run', () => {
    const source = readFileSync(returnPath, 'utf8')
    expect(source).toContain('$handoff.androidReceiptSha256 -cne $androidReceiptDigest')
    expect(source).toContain('$handoff.appApkSha256 -cne $AppApkSha256')
    expect(source).toContain('$handoff.testApkSha256 -cne $TestApkSha256')
    expect(source).toContain('$claim.androidRunId -cne $handoff.androidRunId')
    expect(source).toContain('[IO.FileAccess]::Read,[IO.FileShare]::Read')
    expect(source).toContain('mobileExportSha256BeforeImport=$before;mobileExportSha256AfterImport=$after')
    expect(source).toContain('Write-W5FileReturnProofJson $combinedPath $combo')
  })

  it.runIf(process.platform === 'win32')('writes four parseable receipts with the production statements, without a guest or PASS', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'w5-json-custody-'))
    // Invoke only the production serialization functions/statements, never the operator entry
    // points. The strictly local objects below are not paired or Android acceptance receipts.
    const ps = [
      "$ErrorActionPreference='Stop'",
      '$tokens=$null;$errors=$null',
      "function Parse-Writer([string]$file){",
      '  $resolved=(Resolve-Path -LiteralPath $file).Path',
      '  $tree=[Management.Automation.Language.Parser]::ParseFile($resolved,[ref]$tokens,[ref]$errors)',
      "  if(@($errors).Count){throw 'Writer PowerShell parser error'}",
      '  return $tree',
      '}',
      "$hostTree=Parse-Writer 'scripts/mobile-a5/w5-file-interop-workload.ps1'",
      "$returnTree=Parse-Writer 'scripts/verify-mobile-a5-w5-avd-file-return.ps1'",
      'function Find-Function($tree,[string]$name) {',
      '  $def=$tree.Find({param($x) $x -is [Management.Automation.Language.FunctionDefinitionAst] -and $x.Name -ceq $name},$true)',
      '  if($def){return [scriptblock]::Create($def.Extent.Text)}',
      '}',
      "$writer=Find-Function $hostTree 'Write-W5FileBytes'",
      "$codec=Find-Function $hostTree 'ConvertTo-W5FileInteropJsonBytes'",
      '. $writer',
      'if($codec){. $codec}',
      "$root=$env:W5_PROOF_CONTRACT_TEMP",
      "$claim=Join-Path $root 'contract-claim.json';$runLog=Join-Path $root 'contract-stage.json'",
      "$hostReceiptPath=Join-Path $root 'contract-handoff.json';$combinedPath=Join-Path $root 'contract-return.json'",
      "$claimed=[ordered]@{ kind='TEST_ONLY_NO_ANDROID_RESULT';leaf='claim';count=0;flag=$false }",
      "$safeTrace=[ordered]@{ kind='TEST_ONLY_NO_ANDROID_RESULT';leaf='stage';count=0;flag=$false }",
      "$handoff=[ordered]@{ kind='TEST_ONLY_NO_ANDROID_RESULT';leaf='handoff';count=0;flag=$false }",
      "$combo=[ordered]@{ kind='TEST_ONLY_NO_ANDROID_RESULT';leaf='return';count=0;flag=$false }",
      "foreach($leaf in @('$claim','$runLog','$hostReceiptPath')){",
      "  $commands=@($hostTree.FindAll({param($x) $x -is [Management.Automation.Language.CommandAst] -and",
      "    $x.GetCommandName() -ceq 'Write-W5FileBytes' -and $x.CommandElements.Count -eq 3 -and",
      '    $x.CommandElements[1].Extent.Text -ceq $leaf},$true))',
      "  if($commands.Count -ne 1){throw 'Expected unique production serialization call'}",
      '  . ([scriptblock]::Create($commands[0].Extent.Text))',
      '}',
      "$closeWriter=Find-Function $returnTree 'Write-W5FileReturnProofJson'",
      'if($closeWriter){',
      '  . $closeWriter',
      '  Write-W5FileReturnProofJson $combinedPath $combo',
      '}else{',
      '  $statements=@($returnTree.EndBlock.Statements)',
      "  $open=@($statements | Where-Object {$_.Extent.Text.StartsWith('$fs=[IO.File]::Open($combinedPath,')})",
      "  if($open.Count -ne 1){throw 'Expected old Go/NoGo proof writer open'}",
      '  $i=[Array]::IndexOf($statements,$open[0])',
      "  if($statements[$i+1] -isnot [Management.Automation.Language.TryStatementAst]){throw 'Expected old write/flush block'}",
      '  . ([scriptblock]::Create(($statements[$i..($i+1)].Extent.Text -join [Environment]::NewLine)))',
      '}',
    ].join('\n')
    try {
      const run = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
        Buffer.from(ps, 'utf16le').toString('base64')], {
        env: { ...process.env, W5_PROOF_CONTRACT_TEMP: scratch }, encoding: 'utf8', timeout: 15_000,
      })
      expect(run.error).toBeUndefined()
      expect(run.status, run.stderr).toBe(0)
      const actual = leaves.map(leaf => readFileSync(join(scratch, leaf), 'utf8'))
      // JSON.parse refuses a literal backslash+n suffix; report every invalid writer independently.
      const invalid = actual.flatMap((bytes, i) => {
        try { JSON.parse(bytes); return [] } catch { return [leaves[i]] }
      })
      expect(invalid).toEqual([])
      expect(actual.map(bytes => JSON.parse(bytes))).toEqual(['claim', 'stage', 'handoff', 'return']
        .map(leaf => ({ kind: 'TEST_ONLY_NO_ANDROID_RESULT', leaf, count: 0, flag: false })))
      expect(actual.every(bytes => bytes.endsWith('\n'))).toBe(true)
    } finally {
      for (const leaf of leaves) rmSync(join(scratch, leaf), { force: true })
      rmdirSync(scratch)
    }
  })
})
