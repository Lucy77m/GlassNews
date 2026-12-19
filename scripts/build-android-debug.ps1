param(
  [switch]$CheckOnly,
  [switch]$RunTests
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidDir = Join-Path $repoRoot 'android'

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

Write-Host '[GlassNews Mobile] Probing local Android build prerequisites (D-drive aware, read-only)...' -ForegroundColor Cyan

# 1. Probe JDK 17/21 (prefer D:\tools\jdk-21 / jdk-17, then JAVA_HOME, then PATH)
$javaOk = $false
$resolvedJavaHome = ''
$javaVersionLine = ''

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
  $javaExe = Join-Path $dir 'bin\java.exe'
  $probe = Test-CompatibleJavaExe -JavaExe $javaExe
  if ($probe.Ok) {
    $javaOk = $true
    $resolvedJavaHome = $dir
    $javaVersionLine = $probe.Version
    break
  } elseif (-not $javaVersionLine -and $probe.Version) {
    $javaVersionLine = $probe.Version
  }
}

if (-not $javaOk) {
  $javaCmd = Get-Command java -ErrorAction SilentlyContinue
  if ($javaCmd) {
    $probe = Test-CompatibleJavaExe -JavaExe $javaCmd.Source
    if ($probe.Ok) {
      $javaOk = $true
      $javaVersionLine = $probe.Version
    } elseif (-not $javaVersionLine -and $probe.Version) {
      $javaVersionLine = $probe.Version
    }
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

# 3. Resolve process-scoped D-drive cache directories (never write registry or C-drive caches)
$androidUserHome = if ($env:ANDROID_USER_HOME) { $env:ANDROID_USER_HOME } elseif (Test-Path 'D:\') { 'D:\Android\.android' } else { '' }
$gradleUserHome = if ($env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME } elseif (Test-Path 'D:\') { 'D:\Android\.gradle' } else { '' }

$displayJavaHome = if ($resolvedJavaHome) { $resolvedJavaHome } elseif ($env:JAVA_HOME) { $env:JAVA_HOME } else { '<unset>' }
$displayJavaVer = if ($javaVersionLine) { $javaVersionLine } else { '<not found>' }
$displaySdk = if ($sdkDir) { $sdkDir } else { '<unset>' }
$displayAndroidUser = if ($androidUserHome) { $androidUserHome } else { '<default>' }
$displayGradleUser = if ($gradleUserHome) { $gradleUserHome } else { '<default>' }

Write-Host ("  JAVA_HOME        : {0}" -f $displayJavaHome)
Write-Host ("  java             : {0}" -f $displayJavaVer)
Write-Host ("  ANDROID_HOME     : {0}" -f $displaySdk)
Write-Host ("  ANDROID_USER_HOME: {0}" -f $displayAndroidUser)
Write-Host ("  GRADLE_USER_HOME : {0}" -f $displayGradleUser)
Write-Host ("  RunTests         : {0}" -f ([bool]$RunTests))

if (-not $javaOk -or -not $sdkOk) {
  Write-Host ''
  Write-Host '[GlassNews Mobile] Missing required Android build toolchain (zero auto-install policy):' -ForegroundColor Yellow
  if (-not $javaOk) {
    Write-Host '  - Install JDK 17 or JDK 21 into D:\tools\jdk-21 (do not use JDK 25).' -ForegroundColor Yellow
  }
  if (-not $sdkOk) {
    Write-Host '  - Install Android SDK into D:\Android\Sdk.' -ForegroundColor Yellow
  }
  Write-Host '  - Run explicitly to provision on D: drive: pwsh.exe -NoProfile -File scripts/setup-android-toolchain-d.ps1 -Apply' -ForegroundColor Yellow
  Write-Host '  - Or trigger the manual GitHub Actions workflow: .github/workflows/android-debug.yml' -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Path (Join-Path $androidDir 'gradlew.bat'))) {
  Write-Error "Capacitor Android project not found at $androidDir. Run 'pnpm mobile:sync' first."
  exit 1
}

if ($CheckOnly) {
  Write-Host '[GlassNews Mobile] Environment probe passed (-CheckOnly).' -ForegroundColor Green
  exit 0
}

# Process-scoped environment wiring (only for this build process)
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

Push-Location $repoRoot
try {
  Write-Host '[GlassNews Mobile] Building mobile bundle and syncing Capacitor Android...' -ForegroundColor Cyan
  & pnpm mobile:sync
  if ($LASTEXITCODE -ne 0) {
    throw "pnpm mobile:sync failed with exit code $LASTEXITCODE"
  }

  Push-Location $androidDir
  try {
    if ($RunTests) {
      Write-Host '[GlassNews Mobile] Running Gradle testDebugUnitTest...' -ForegroundColor Cyan
      & .\gradlew.bat testDebugUnitTest
      if ($LASTEXITCODE -ne 0) {
        throw "gradlew testDebugUnitTest failed with exit code $LASTEXITCODE"
      }
    }

    Write-Host '[GlassNews Mobile] Running Gradle assembleDebug...' -ForegroundColor Cyan
    & .\gradlew.bat assembleDebug
    if ($LASTEXITCODE -ne 0) {
      throw "gradlew assembleDebug failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }

  $apkPath = Join-Path $androidDir 'app\build\outputs\apk\debug\app-debug.apk'
  if (-not (Test-Path $apkPath)) {
    throw "Expected debug APK was not produced at $apkPath"
  }

  # Library manifests may request extra permissions even when the app manifest looks clean.
  $manifestPath = Join-Path $androidDir 'app\build\intermediates\merged_manifests\debug\processDebugManifest\AndroidManifest.xml'
  $manifest = [xml](Get-Content -LiteralPath $manifestPath -Raw)
  $expected = @(
    'android.permission.INTERNET'
    'android.permission.ACCESS_LOCAL_NETWORK'
    'android.permission.ACCESS_NETWORK_STATE'
    'android.permission.FOREGROUND_SERVICE'
    'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'
    'android.permission.POST_NOTIFICATIONS'
    'android.permission.RECEIVE_BOOT_COMPLETED'
  )
  $toolsNs = 'http://schemas.android.com/tools'
  $androidNs = 'http://schemas.android.com/apk/res/android'
  $permissions = @($manifest.manifest.ChildNodes |
    Where-Object { $_.LocalName -like 'uses-permission*' } |
    Where-Object { $_.GetAttribute('node', $toolsNs) -ne 'remove' } |
    ForEach-Object { $_.GetAttribute('name', $androidNs) })
  if ($permissions.Count -ne $expected.Count -or (Compare-Object $expected $permissions -CaseSensitive)) {
    throw "Unexpected merged Android permissions: $permissions"
  }
  $appNode = $manifest.manifest.application
  if ($appNode.GetAttribute('allowBackup', $androidNs) -ne 'false') {
    throw 'Merged manifest must keep android:allowBackup="false".'
  }
  if ($appNode.GetAttribute('usesCleartextTraffic', $androidNs) -ne 'false') {
    throw 'Merged manifest must keep android:usesCleartextTraffic="false".'
  }
  Write-Host "[GlassNews Mobile] Verified merged permissions: $permissions"

  # aapt2 exact permission assertion on the final APK (library manifests may add extras)
  $buildToolsRoot = Join-Path $sdkDir 'build-tools'
  $aapt2 = ''
  if (Test-Path $buildToolsRoot) {
    $buildToolDirs = @(Get-ChildItem -Path $buildToolsRoot -Directory -ErrorAction SilentlyContinue)
    foreach ($dir in ($buildToolDirs | Sort-Object { try { [version]$_.Name } catch { [version]'0.0.0' } } -Descending)) {
      $candidate = Join-Path $dir.FullName 'aapt2.exe'
      if (Test-Path $candidate) { $aapt2 = $candidate; break }
    }
  }
  if (-not $aapt2) {
    throw "aapt2.exe not found under $buildToolsRoot"
  }
  $aaptOut = & $aapt2 dump permissions $apkPath 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "aapt2 dump permissions failed: $($aaptOut -join ' ')"
  }
  $apkPermissions = @()
  foreach ($line in $aaptOut) {
    if ($line -match "uses-permission:\s*name='([^']+)'") {
      $apkPermissions += $Matches[1]
    }
  }
  if ($apkPermissions.Count -ne $expected.Count -or (Compare-Object ($expected | Sort-Object) ($apkPermissions | Sort-Object -Unique) -CaseSensitive)) {
    throw "Unexpected Debug APK permissions (aapt2): $($apkPermissions -join ', ')"
  }
  Write-Host "[GlassNews Mobile] Verified Debug APK permissions (aapt2): $($apkPermissions -join ', ')"
  Write-Host "[GlassNews Mobile] Debug APK ready: $apkPath" -ForegroundColor Green
} finally {
  Pop-Location
}
