param(
  [switch]$TryHeadlessAvd,
  [string]$Serial = '',
  [string]$AvdName = '',
  [int]$BootTimeoutSeconds = 180
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidDir = Join-Path $repoRoot 'android'

function Exit-NotRun {
  param([string]$Reason)
  Write-Host ''
  Write-Host ("[GlassNews Mobile] NOT_RUN: {0}" -f $Reason) -ForegroundColor Yellow
  Write-Host '[GlassNews Mobile] Device smoke gate was not executed. Record it as NOT_RUN; do not claim it passed.' -ForegroundColor Yellow
  exit 2
}

function Test-CompatibleJavaExe {
  param([string]$JavaExe)
  if (-not $JavaExe -or -not (Test-Path $JavaExe)) {
    return @{ Ok = $false; Version = '' }
  }
  $out = & cmd /c "`"$JavaExe`" -version 2>&1"
  $firstLine = ($out | Where-Object { $_ -match '^(openjdk|java) version "' } | Select-Object -First 1) -as [string]
  if ($firstLine -and ($firstLine -match '"(17|21)\.')) {
    return @{ Ok = $true; Version = $firstLine }
  }
  return @{ Ok = $false; Version = $firstLine }
}

function Get-AdbDevices {
  param([string]$AdbExe)
  $lines = & $AdbExe devices 2>$null
  $devices = @()
  foreach ($line in $lines) {
    if ($line -match '^(\S+)\s+device(\s|$)') {
      $devices += $Matches[1]
    }
  }
  return $devices
}

Write-Host '[GlassNews Mobile] Probing Android device / headless AVD prerequisites (D-drive aware, read-only)...' -ForegroundColor Cyan

# 1. Probe JDK 17/21 (same D-drive preference as build-android-debug.ps1)
$javaOk = $false
$resolvedJavaHome = ''
$jdkCandidates = New-Object System.Collections.Generic.List[string]
[void]$jdkCandidates.Add('D:\tools\jdk-21')
[void]$jdkCandidates.Add('D:\tools\jdk-17')
if (Test-Path 'D:\tools') {
  Get-ChildItem -Path 'D:\tools' -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name -match '^jdk-(17|21)') {
      [void]$jdkCandidates.Add($_.FullName)
    }
  }
}
if ($env:JAVA_HOME) {
  [void]$jdkCandidates.Add($env:JAVA_HOME)
}
$seenJdk = @{}
foreach ($dir in $jdkCandidates) {
  if (-not $dir -or $seenJdk.ContainsKey($dir)) { continue }
  $seenJdk[$dir] = $true
  $probe = Test-CompatibleJavaExe -JavaExe (Join-Path $dir 'bin\java.exe')
  if ($probe.Ok) {
    $javaOk = $true
    $resolvedJavaHome = $dir
    break
  }
}
if (-not $javaOk) {
  $javaCmd = Get-Command java -ErrorAction SilentlyContinue
  if ($javaCmd) {
    $probe = Test-CompatibleJavaExe -JavaExe $javaCmd.Source
    if ($probe.Ok) { $javaOk = $true }
  }
}

# 2. Probe Android SDK (prefer D:\Android\Sdk, then ANDROID_HOME / ANDROID_SDK_ROOT)
$sdkDir = ''
if (Test-Path 'D:\Android\Sdk') {
  $sdkDir = 'D:\Android\Sdk'
} elseif ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) {
  $sdkDir = $env:ANDROID_HOME
} elseif ($env:ANDROID_SDK_ROOT -and (Test-Path $env:ANDROID_SDK_ROOT)) {
  $sdkDir = $env:ANDROID_SDK_ROOT
}
$sdkOk = ($sdkDir -ne '') -and (Test-Path $sdkDir)

$androidUserHome = if ($env:ANDROID_USER_HOME) { $env:ANDROID_USER_HOME } elseif (Test-Path 'D:\') { 'D:\Android\.android' } else { '' }
$gradleUserHome = if ($env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME } elseif (Test-Path 'D:\') { 'D:\Android\.gradle' } else { '' }

$adbExe = ''
if ($sdkOk) {
  $candidateAdb = Join-Path $sdkDir 'platform-tools\adb.exe'
  if (Test-Path $candidateAdb) {
    $adbExe = $candidateAdb
  }
}
if (-not $adbExe) {
  $adbCmd = Get-Command adb -ErrorAction SilentlyContinue
  if ($adbCmd) { $adbExe = $adbCmd.Source }
}

$emulatorExe = ''
if ($sdkOk) {
  $candidateEmulator = Join-Path $sdkDir 'emulator\emulator.exe'
  if (Test-Path $candidateEmulator) { $emulatorExe = $candidateEmulator }
}
$avdHome = if ($env:ANDROID_AVD_HOME) { $env:ANDROID_AVD_HOME } elseif ($androidUserHome) { Join-Path $androidUserHome 'avd' } else { '' }
$avdNames = @()
if ($avdHome -and (Test-Path $avdHome)) {
  $avdNames = @(Get-ChildItem -Path $avdHome -Filter '*.ini' -File -ErrorAction SilentlyContinue |
    ForEach-Object { $_.BaseName })
}

Write-Host ("  JAVA_HOME        : {0}" -f $(if ($resolvedJavaHome) { $resolvedJavaHome } else { '<unset>' }))
Write-Host ("  ANDROID_HOME     : {0}" -f $(if ($sdkOk) { $sdkDir } else { '<unset>' }))
Write-Host ("  ANDROID_USER_HOME: {0}" -f $(if ($androidUserHome) { $androidUserHome } else { '<default>' }))
Write-Host ("  GRADLE_USER_HOME : {0}" -f $(if ($gradleUserHome) { $gradleUserHome } else { '<default>' }))
Write-Host ("  adb              : {0}" -f $(if ($adbExe) { $adbExe } else { '<not found>' }))
Write-Host ("  emulator         : {0}" -f $(if ($emulatorExe) { $emulatorExe } else { '<not found>' }))
Write-Host ("  AVDs             : {0}" -f $(if ($avdNames.Count -gt 0) { $avdNames -join ', ' } else { '<none>' }))

if (-not $javaOk) {
  Exit-NotRun 'JDK 17/21 not found (expected D:\tools\jdk-21; zero auto-install policy).'
}
if (-not $sdkOk) {
  Exit-NotRun 'Android SDK not found (expected D:\Android\Sdk; zero auto-install policy).'
}
if (-not $adbExe) {
  Exit-NotRun 'adb.exe not found under the Android SDK (expected D:\Android\Sdk\platform-tools\adb.exe).'
}
if (-not (Test-Path (Join-Path $androidDir 'gradlew.bat'))) {
  Exit-NotRun "Capacitor Android project not found at $androidDir. Run 'pnpm mobile:sync' first."
}

# 3. Locate a connected device (or boot a headless AVD when explicitly requested)
$targetSerial = ''
$devices = @(Get-AdbDevices -AdbExe $adbExe)
if ($Serial) {
  if ($devices -notcontains $Serial) {
    Exit-NotRun "Requested device '$Serial' is not in 'adb devices' state 'device' (found: $(if ($devices.Count -gt 0) { $devices -join ', ' } else { '<none>' }))."
  }
  $targetSerial = $Serial
} elseif ($devices.Count -gt 0) {
  $targetSerial = $devices[0]
}

$startedEmulator = $false
$emulatorProcess = $null

if (-not $targetSerial) {
  if (-not $TryHeadlessAvd) {
    Exit-NotRun "No Android device/emulator connected (adb devices is empty). Pass -TryHeadlessAvd to attempt a local D-drive AVD."
  }
  if (-not $emulatorExe) {
    Exit-NotRun "No connected device and Android emulator package is not installed (expected $sdkDir\emulator\emulator.exe)."
  }
  if ($avdNames.Count -eq 0) {
    Exit-NotRun "No connected device and no AVD found in $avdHome (install a system image and create an AVD on D: drive first)."
  }
  $chosenAvd = if ($AvdName) { $AvdName } else { $avdNames[0] }
  if ($avdNames -notcontains $chosenAvd) {
    Exit-NotRun "Requested AVD '$chosenAvd' was not found in $avdHome (available: $($avdNames -join ', '))."
  }

  if ($androidUserHome) {
    if (-not (Test-Path $androidUserHome)) { New-Item -ItemType Directory -Path $androidUserHome -Force | Out-Null }
    $env:ANDROID_USER_HOME = $androidUserHome
  }
  if ($avdHome) { $env:ANDROID_AVD_HOME = $avdHome }
  $env:ANDROID_HOME = $sdkDir
  $env:ANDROID_SDK_ROOT = $sdkDir

  Write-Host ("[GlassNews Mobile] Starting headless AVD '{0}' (-no-window)...") -f $chosenAvd -ForegroundColor Cyan
  $emulatorArgs = @(
    '-avd', $chosenAvd,
    '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot',
    '-gpu', 'swiftshader_indirect', '-netdelay', 'none', '-netspeed', 'full'
  )
  $emulatorProcess = Start-Process -FilePath $emulatorExe -ArgumentList $emulatorArgs -PassThru -WindowStyle Hidden
  $startedEmulator = $true

  $deadline = (Get-Date).AddSeconds($BootTimeoutSeconds)
  $booted = $false
  while ((Get-Date) -lt $deadline) {
    if ($emulatorProcess.HasExited) { break }
    $emulators = @(Get-AdbDevices -AdbExe $adbExe | Where-Object { $_ -like 'emulator-*' })
    if ($emulators.Count -gt 0) {
      $candidate = $emulators[0]
      $bootProp = (& $adbExe -s $candidate shell getprop sys.boot_completed 2>$null | Select-Object -First 1) -as [string]
      if ($bootProp -and $bootProp.Trim() -eq '1') {
        $targetSerial = $candidate
        $booted = $true
        break
      }
    }
    Start-Sleep -Seconds 2
  }

  if (-not $booted) {
    if ($startedEmulator -and $emulatorProcess -and -not $emulatorProcess.HasExited) {
      try { Stop-Process -Id $emulatorProcess.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
    $reason = if ($emulatorProcess -and $emulatorProcess.HasExited) {
      "Headless AVD '$chosenAvd' exited before boot completed (missing system image or acceleration?)."
    } else {
      "Headless AVD '$chosenAvd' did not finish booting within $BootTimeoutSeconds seconds."
    }
    Exit-NotRun $reason
  }
  Write-Host ("[GlassNews Mobile] Headless AVD booted as {0}." -f $targetSerial) -ForegroundColor Green
}

# 4. Run connectedDebugAndroidTest with process-scoped D-drive environment
if ($resolvedJavaHome) {
  $env:JAVA_HOME = $resolvedJavaHome
  $env:PATH = "$resolvedJavaHome\bin;$env:PATH"
}
$env:ANDROID_HOME = $sdkDir
$env:ANDROID_SDK_ROOT = $sdkDir
if ($androidUserHome) {
  if (-not (Test-Path $androidUserHome)) { New-Item -ItemType Directory -Path $androidUserHome -Force | Out-Null }
  $env:ANDROID_USER_HOME = $androidUserHome
}
if ($gradleUserHome) {
  if (-not (Test-Path $gradleUserHome)) { New-Item -ItemType Directory -Path $gradleUserHome -Force | Out-Null }
  $env:GRADLE_USER_HOME = $gradleUserHome
}
if ($env:ELECTRON_RUN_AS_NODE) {
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
}

$resultRoot = Join-Path $androidDir 'app\build\outputs\androidTest-results\connected'
$startedAt = Get-Date
$exitCode = 1
$passed = $false

try {
  Write-Host ("[GlassNews Mobile] Running connectedDebugAndroidTest on {0}..." -f $targetSerial) -ForegroundColor Cyan
  Push-Location $androidDir
  try {
    & .\gradlew.bat connectedDebugAndroidTest "-Pandroid.testInstrumentationRunnerArguments.class=com.glassnews.app.mobile.GlassNewsMobileSmokeTest"
    $exitCode = $LASTEXITCODE
  } finally {
    Pop-Location
  }

  if ($exitCode -ne 0) {
    Write-Host ("[GlassNews Mobile] FAIL: connectedDebugAndroidTest exited with code {0}." -f $exitCode) -ForegroundColor Red
  } else {
    $freshReports = @()
    if (Test-Path $resultRoot) {
      $freshReports = @(Get-ChildItem -Path $resultRoot -Recurse -Filter 'TEST-*.xml' -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -ge $startedAt.AddSeconds(-5) })
    }
    $smokeCases = 0
    $smokeFailures = 0
    $smokeErrors = 0
    $smokeSkipped = 0
    foreach ($report in $freshReports) {
      try {
        $xml = [xml](Get-Content -LiteralPath $report.FullName -Raw)
        $cases = @($xml.SelectNodes('//testcase'))
        foreach ($case in $cases) {
          if ($case.GetAttribute('classname') -eq 'com.glassnews.app.mobile.GlassNewsMobileSmokeTest') {
            $smokeCases += 1
            if ($case.SelectSingleNode('failure')) { $smokeFailures += 1 }
            if ($case.SelectSingleNode('error')) { $smokeErrors += 1 }
            if ($case.SelectSingleNode('skipped')) { $smokeSkipped += 1 }
          }
        }
      } catch {
        Write-Host ("  WARN: could not parse {0}: {1}" -f $report.FullName, $_.Exception.Message) -ForegroundColor Yellow
      }
    }
    if ($smokeCases -lt 3 -or $smokeFailures -gt 0 -or $smokeErrors -gt 0 -or $smokeSkipped -gt 0) {
      Write-Host ("[GlassNews Mobile] FAIL: GlassNewsMobileSmokeTest expected >=3 passing cases, got cases={0} failures={1} errors={2} skipped={3} (fresh reports: {4})." -f $smokeCases, $smokeFailures, $smokeErrors, $smokeSkipped, $freshReports.Count) -ForegroundColor Red
      $exitCode = 1
    } else {
      $passed = $true
      Write-Host ("[GlassNews Mobile] PASS: GlassNewsMobileSmokeTest ran {0} instrumented cases on {1} with 0 failures." -f $smokeCases, $targetSerial) -ForegroundColor Green
    }
  }
} finally {
  if ($startedEmulator) {
    try {
      & $adbExe -s $targetSerial emu kill 2>$null | Out-Null
    } catch { }
    if ($emulatorProcess -and -not $emulatorProcess.HasExited) {
      try { Stop-Process -Id $emulatorProcess.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
  }
}

if ($passed) {
  exit 0
}
exit 1
