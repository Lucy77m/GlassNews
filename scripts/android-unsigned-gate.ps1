# Pure result checks. Fail closed on corrupt archives, unrecognised verifier errors and stale files.
function Assert-A5UnsignedDiagnostics {
  param([int]$ApkExit,[string[]]$ApkLines,[int]$AabExit,[string[]]$AabLines,[string[]]$Badging)
  $apk=@($ApkLines | ForEach-Object {$_.Trim()} | Where-Object {$_})
  if ($ApkExit -ne 1 -or $apk.Count -ne 2 -or $apk[0] -cne 'DOES NOT VERIFY' -or $apk[1] -cne 'ERROR: Missing META-INF/MANIFEST.MF') {
    throw 'The release APK was not verified as an unsigned, well-formed Android Gradle artifact.'
  }
  $aab=@($AabLines | ForEach-Object {$_.Trim()} | Where-Object {$_})
  if ($AabExit -ne 0 -or ($aab -join '|') -cnotin @('no manifest.|jar is unsigned.','jar is unsigned.')) { throw 'The Android App Bundle is signed, unreadable or unverifiable.' }
  if (!($Badging -match "^package: name='com\.glassnews\.app\.mobile' ") -or $Badging -match '^application-debuggable(?:\s|$)') { throw 'Wrong application identity or debuggable release APK.' }
}
function Assert-A5FreshArtifacts {
  param([string[]]$Paths,[datetime]$StartedUtc)
  foreach($path in $Paths) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Expected unsigned output is missing; refusing stale alternatives.' }
    $f=Get-Item -LiteralPath $path
    if ($f.Length -le 0 -or $f.LastWriteTimeUtc -lt $StartedUtc) { throw 'Output was not freshly produced by this run.' }
  }
}
