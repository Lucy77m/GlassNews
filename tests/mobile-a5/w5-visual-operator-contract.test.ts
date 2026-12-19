import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const ps = readFileSync('scripts/mobile-a5/w5-visual-operator-workload.ps1', 'utf8')
const java = readFileSync('android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileVisualMatrixTest.java', 'utf8')
const verifier = readFileSync('scripts/verify-android-visual-evidence.py', 'utf8')

describe('W5 visual operator transport contract (offline, no emulator)', () => {
  it('keeps the real Android assertions and API capture default, and scopes the explicit host transport', () => {
    expect(java).toContain('arguments.getString("a5CaptureMode", "uiautomation")')
    expect(java).toContain('Bitmap image = automation.takeScreenshot()')
    expect(java).toContain('baseline.equals(operatorSurfaceSignature(surface, expectedLayout))')
    expect(java).toContain('sameWindow(window, physical())')
    expect(java).toContain('colors >= 5')
    expect(java).toContain('css.getDouble("permissionNameMin") >= 12.0')
    expect(java).toContain('css.getInt("overflow") <= 1')
    expect(ps).toContain("$VisualCaptureMode -cne 'operator-png'")
    expect(ps).toContain("'emu','screenrecord','screenshot',$captureDir")
    expect(ps).toContain('Confirm-W5LiveOffline')
    expect(ps).toContain('Test-W5Owned')
    expect(ps).toContain('[IO.File]::Move($result[0].FullName,$destination)')
    expect(verifier).toContain('operator_capture_frames')
    expect(verifier).toContain('Operator capture did not sample the same non-blank')
    expect(ps).not.toMatch(/(?:start-server|kill-server|pm\s+clear|wm\s+size|screencap\s+-p|Get-Clipboard|Set-Clipboard|Invoke-WebRequest)/i)
    expect(java).not.toMatch(/web\.draw|drawBitmap\(/)
  })

  it('waits for the real setup toast to expire without removing, dismissing or drawing around it', () => {
    const capture = java.slice(java.indexOf('private void capture(String stem'), java.indexOf('private void captureThroughOperator'))
    expect(capture).toContain('await("synthetic setup toast to expire naturally", this::noTransientVisualNotice)')
    expect(capture).toContain('css.getBoolean("transientNoticeAbsent")')
    expect(capture.indexOf('css.getBoolean("transientNoticeAbsent")')).toBeLessThan(capture.indexOf('automation.takeScreenshot()'))
    const readOnly = java.slice(java.indexOf('private boolean noTransientVisualNotice'), java.indexOf('private void frameVisibleContent'))
    expect(readOnly).toContain('document.querySelector')
    expect(readOnly).toContain('.gn-mobile-toast')
    expect(readOnly).toContain('===null')
    expect(readOnly).not.toMatch(/\.remove\(|\.click\(|setTimeout\(|\.style\./)
  })

  it.runIf(process.platform === 'win32')('validates fresh READY geometry and unchanged PNG bytes in an in-memory fixture', () => {
    // Synthetic unit-test PNGs never reach a file, proof bundle, Android device, or product route.
    const check = [
      "$ErrorActionPreference='Stop'",
      "$p=(Resolve-Path -LiteralPath 'scripts/mobile-a5/w5-visual-operator-workload.ps1').Path",
      '$tokens=$null;$errors=$null',
      '$ast=[Management.Automation.Language.Parser]::ParseFile($p,[ref]$tokens,[ref]$errors)',
      "if($errors.Count -ne 0){throw 'Invalid operator workload syntax'}",
      "if(@($ast.EndBlock.Statements | Where-Object { $_ -isnot [Management.Automation.Language.FunctionDefinitionAst] }).Count){throw 'A dot-source would execute'}",
      '. $p',
      "if((Get-W5OperatorFrameStem 'phone' 'matrix' '' 1) -cne 'phone--zh-CN--studio-white--privacy'){throw 'Wrong first matrix case'}",
      "if((Get-W5OperatorFrameStem 'tablet' 'matrix' '' 40) -cne 'tablet--ko-KR--charcoal-ink--library'){throw 'Wrong last matrix case'}",
      "if((Get-W5OperatorFrameStem 'phone' 'rotate' '' 2) -cne 'phone--rotate--turned'){throw 'Wrong rotated case'}",
      "if((Get-W5OperatorFrameStem 'fold' 'posture' 'folded' 2) -cne 'fold--folded--en-US--charcoal-ink--library'){throw 'Wrong actual fold case'}",
      "$id=('a'*32);$nonce=('b'*32);$foreign=('c'*32);$stem='phone--zh-CN--studio-white--privacy'",
      '$ready="INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_READY:$($id):1:$($stem):128x128:4,6,116,110:$nonce"',
      '$f=Get-W5OperatorFrameReady $ready $id 1 $stem',
      "if($f.frameNonce -cne $nonce -or $f.webViewLeftPx -ne 4 -or $f.displayWidthPx -ne 128){throw 'Wrong in-bounds frame'}",
      'function Refused([scriptblock]$action){try{[void](& $action);return $false}catch{return $true}}',
      "if(!(Refused { Get-W5OperatorFrameReady $ready $foreign 1 $stem })){throw 'Foreign run matched'}",
      "if(!(Refused { Get-W5OperatorFrameReady $ready $id 2 $stem })){throw 'Stale frame ordinal matched'}",
      "if(!(Refused { Get-W5OperatorFrameReady ($ready.Replace('4,6,116,110','4,6,126,110')) $id 1 $stem })){throw 'Out-of-bounds view matched'}",
      'function Make-TestPng($withColors){',
      '  $bmp=[Drawing.Bitmap]::new(128,128);$gr=[Drawing.Graphics]::FromImage($bmp);$stream=[IO.MemoryStream]::new()',
      '  try {',
      '    $gr.Clear([Drawing.Color]::White)',
      '    if($withColors){',
      '      $palette=@([Drawing.Brushes]::Red,[Drawing.Brushes]::Blue,[Drawing.Brushes]::Black,[Drawing.Brushes]::Green,[Drawing.Brushes]::Fuchsia,[Drawing.Brushes]::Gray)',
      '      for($i=0;$i -lt $palette.Count;$i++){$gr.FillRectangle($palette[$i],$i*20,0,20,128)}',
      '    }',
      '    $bmp.Save($stream,[Drawing.Imaging.ImageFormat]::Png);return ,$stream.ToArray()',
      '  } finally { $stream.Dispose();$gr.Dispose();$bmp.Dispose() }',
      '}',
      '$png=Make-TestPng $true; $blank=Make-TestPng $false',
      '$known=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($png)).ToLowerInvariant()',
      '$proof=Get-W5OperatorPngProof $png $f',
      "if($proof.sha256 -cne $known -or $proof.bytes -ne $png.Length -or $proof.sampledColorsInApp -lt 5){throw 'Raw image proof changed its bytes or crop'}",
      "if(!(Refused { Get-W5OperatorPngProof $blank $f })){throw 'A blank crop passed'}",
      '$f.displayHeightPx=127',
      "if(!(Refused { Get-W5OperatorPngProof $png $f })){throw 'A resized or wrong display image passed'}",
      '$f.displayHeightPx=128',
      "$png[$png.Length-1]=0",
      "if(!(Refused { Get-W5OperatorPngProof $png $f })){throw 'A truncated/corrupt PNG passed'}",
      "'W5_VISUAL_OPERATOR_CONTRACT_OK'",
    ].join('\n')
    const shell = spawnSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(check, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 15_000 })
    expect(shell.error).toBeUndefined()
    expect(shell.status, shell.stderr).toBe(0)
    expect(shell.stdout.trim()).toBe('W5_VISUAL_OPERATOR_CONTRACT_OK')
  })
})
