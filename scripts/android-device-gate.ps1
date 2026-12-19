# Selection and result contracts shared by the live runner and offline fixture tests.
function Get-A5IsolatedAndroidHomes {
  param([Parameter(Mandatory)][string]$RunRoot)
  if (![IO.Path]::IsPathFullyQualified($RunRoot)) { throw 'Android run root must be absolute.' }
  $sdkHome=[IO.Path]::GetFullPath($RunRoot)
  # Legacy SDK_HOME is the parent; AGP compares its .android to modern USER_HOME.
  return @{ SdkHome=$sdkHome; UserHome=[IO.Path]::Combine($sdkHome, '.android') }
}
function Test-A5TargetSpec {
  param([string]$Name,[int]$Port,[string]$Serial)
  return ($Name -cmatch '^[A-Za-z0-9_-]{1,80}$' -and $Port -ge 5554 -and $Port -le 5682 -and ($Port % 2 -eq 0) -and (-not $Serial -or $Serial -ceq "emulator-$Port"))
}
function Test-A5AvdIdentity {
  param([string[]]$Actual,[string]$Name,[string]$Booted)
  $lines = @($Actual | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  return ($lines.Count -eq 2 -and $lines[0] -ceq $Name -and $lines[1] -ceq 'OK' -and $Booted.Trim() -ceq '1')
}
function Test-A5SmokeStream {
  param([string[]]$Lines,[string[]]$Expected,[string]$RunId)
  # Require a same-run on-device receipt (written by the test) plus one start and successful
  # completion for each exact method. Replayed logs, skipped/crashed/duplicate/short suites fail.
  $klass='com.glassnews.app.mobile.GlassNewsMobileSmokeTest'
  $current=@{}; $started=@{}; $finished=@{}; $ended=0; $receipts=0
  $receipt="A5_DEVICE_RECEIPT:$RunId"
  if ($RunId -cnotmatch '^[a-f0-9]{32}$' -or $Expected.Count -lt 3) { return $false }
  foreach ($line in $Lines) {
    if ($line -cmatch '^INSTRUMENTATION_STATUS: (class|test|a5RunId)=(.*)$') { $current[$Matches[1]]=$Matches[2].Trim(); continue }
    if ($line -cmatch '^INSTRUMENTATION_STATUS_CODE: (-?\d+)\s*$') {
      $status=[int]$Matches[1]
      if ($status -eq 2 -and $current.a5RunId -ceq $receipt) { $receipts++; $current=@{}; continue }
      if ($status -notin @(0,1) -or $current.class -cne $klass -or $Expected -cnotcontains $current.test) { return $false }
      if ($status -eq 1) { if ($started.ContainsKey($current.test)) { return $false }; $started[$current.test]=$true }
      else { if (-not $started.ContainsKey($current.test) -or $finished.ContainsKey($current.test)) { return $false }; $finished[$current.test]=$true }
      $current=@{}; continue
    }
    if ($line -cmatch '^INSTRUMENTATION_CODE: (-?\d+)\s*$') { if ($Matches[1] -cne '-1') { return $false }; $ended++ }
    if ($line -match '^INSTRUMENTATION_(?:FAILED|ABORTED)|^FAILURES!!!|^INSTRUMENTATION_RESULT: (?:shortMsg|longMsg)=') { return $false }
  }
  return ($ended -eq 1 -and $receipts -eq 1 -and $Expected.Count -eq $finished.Count)
}
