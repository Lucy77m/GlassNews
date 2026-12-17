param(
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidDir = Join-Path $repoRoot 'android'

Write-Host '[GlassNews Mobile] Probing local Android build prerequisites (read-only)...' -ForegroundColor Cyan

# 1. Probe JDK 17/21
$javaCmd = Get-Command java -ErrorAction SilentlyContinue
$javaOk = $false
$javaVersionLine = ''
if ($javaCmd) {
  $javaOut = & cmd /c "java -version 2>&1"
  $javaVersionLine = ($javaOut | Select-Object -First 1) -as [string]
  if ($javaVersionLine -match '"(17|21)\.') {
    $javaOk = $true
  }
}

# 2. Probe ANDROID_HOME / ANDROID_SDK_ROOT
$sdkDir = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { '' }
$sdkOk = ($sdkDir -ne '') -and (Test-Path $sdkDir)

Write-Host ("  JAVA_HOME   : {0}" -f ($env:JAVA_HOME ?? '<unset>'))
Write-Host ("  java        : {0}" -f ($(if ($javaVersionLine) { $javaVersionLine } else { '<not found>' })))
Write-Host ("  ANDROID_HOME: {0}" -f ($(if ($sdkDir) { $sdkDir } else { '<unset>' })))

if (-not $javaOk -or -not $sdkOk) {
  Write-Host ''
  Write-Host '[GlassNews Mobile] Missing required Android build toolchain (zero auto-install policy):' -ForegroundColor Yellow
  if (-not $javaOk) {
    Write-Host '  - Install JDK 17 or JDK 21 (e.g. Eclipse Temurin 21) and set JAVA_HOME + PATH.' -ForegroundColor Yellow
  }
  if (-not $sdkOk) {
    Write-Host '  - Install Android SDK Command-Line Tools / Android Studio and set ANDROID_HOME.' -ForegroundColor Yellow
  }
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

Push-Location $repoRoot
try {
  Write-Host '[GlassNews Mobile] Building mobile bundle and syncing Capacitor Android...' -ForegroundColor Cyan
  & pnpm mobile:sync
  if ($LASTEXITCODE -ne 0) {
    throw "pnpm mobile:sync failed with exit code $LASTEXITCODE"
  }

  Push-Location $androidDir
  try {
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

  Write-Host "[GlassNews Mobile] Debug APK ready: $apkPath" -ForegroundColor Green
} finally {
  Pop-Location
}
