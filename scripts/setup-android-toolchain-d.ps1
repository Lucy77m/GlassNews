param(
  [switch]$CheckOnly,
  [switch]$Apply,
  [string]$JdkDir = 'D:\tools\jdk-21',
  [string]$AndroidRoot = 'D:\Android'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$sdkDir = Join-Path $AndroidRoot 'Sdk'
$androidUserHome = Join-Path $AndroidRoot '.android'
$gradleUserHome = Join-Path $AndroidRoot '.gradle'
$envHelperPath = Join-Path $AndroidRoot 'use-android-env.ps1'

function Get-ProjectCompileSdkVersion {
  $varsPath = Join-Path $PSScriptRoot '..\android\variables.gradle'
  if (Test-Path $varsPath) {
    $raw = Get-Content -Path $varsPath -Raw -ErrorAction SilentlyContinue
    if ($raw -and ($raw -match 'compileSdkVersion\s*=\s*(\d+)')) {
      return [int]$Matches[1]
    }
  }
  return 37
}

$compileSdk = Get-ProjectCompileSdkVersion
# API 37 is published with an explicit minor version in sdkmanager --list.
$platformVersion = if ($compileSdk -eq 37) { '37.0' } else { "$compileSdk" }
$targetPlatformPkg = "platforms;android-$platformVersion"
$targetBuildToolsPkg = "build-tools;$compileSdk.0.0"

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

function Find-DDriveJdk {
  param([string]$PreferredDir)
  $candidates = New-Object System.Collections.Generic.List[string]
  if ($PreferredDir) { [void]$candidates.Add($PreferredDir) }
  [void]$candidates.Add('D:\tools\jdk-21')
  [void]$candidates.Add('D:\tools\jdk-17')
  if (Test-Path 'D:\tools') {
    Get-ChildItem -Path 'D:\tools' -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      if ($_.Name -match '^jdk-(17|21)') {
        [void]$candidates.Add($_.FullName)
      }
    }
  }

  $seen = @{}
  foreach ($dir in $candidates) {
    if (-not $dir -or $seen.ContainsKey($dir)) { continue }
    $seen[$dir] = $true
    $javaExe = Join-Path $dir 'bin\java.exe'
    $probe = Test-CompatibleJavaExe -JavaExe $javaExe
    if ($probe.Ok) {
      return @{ Found = $true; Path = $dir; Version = $probe.Version }
    }
  }
  return @{ Found = $false; Path = ''; Version = '' }
}

$effectiveCheckOnly = $true
if ($Apply -and -not $CheckOnly) {
  $effectiveCheckOnly = $false
}

Write-Host '[GlassNews Mobile] D-drive Android toolchain probe (zero C-drive / zero global registry edits)...' -ForegroundColor Cyan

$jdkProbe = Find-DDriveJdk -PreferredDir $JdkDir
$sdkManagerBat = Join-Path $sdkDir 'cmdline-tools\latest\bin\sdkmanager.bat'
$sdkPlatformTools = Join-Path $sdkDir 'platform-tools\adb.exe'
$platformJar = Join-Path $sdkDir "platforms\android-$platformVersion\android.jar"
$buildTool = Join-Path $sdkDir "build-tools\$compileSdk.0.0\aapt2.exe"
# AGP 9.4.1 also selects Build Tools 36.0.0 for the current project.
$agpBuildTool = Join-Path $sdkDir 'build-tools\36.0.0\aapt2.exe'
$sdkExists = (Test-Path $agpBuildTool) -and (Test-Path $sdkManagerBat) -and (Test-Path $sdkPlatformTools) -and
  (Test-Path $platformJar) -and (Test-Path $buildTool)

$currentJavaHome = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { '<unset>' }
$currentAndroidHome = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { '<unset>' }

Write-Host ("  Target JDK 21 dir : {0} (ready={1})" -f $JdkDir, $jdkProbe.Found)
if ($jdkProbe.Found) {
  Write-Host ("    Detected JDK    : {0} ({1})" -f $jdkProbe.Path, $jdkProbe.Version)
}
Write-Host ("  Target Android SDK: {0} (ready={1})" -f $sdkDir, $sdkExists)
Write-Host ("  Target SDK API    : android-{0} ({1})" -f $platformVersion, $targetBuildToolsPkg)
Write-Host ("  ANDROID_USER_HOME : {0} (exists={1})" -f $androidUserHome, (Test-Path $androidUserHome))
Write-Host ("  GRADLE_USER_HOME  : {0} (exists={1})" -f $gradleUserHome, (Test-Path $gradleUserHome))
Write-Host ("  Env helper script : {0} (exists={1})" -f $envHelperPath, (Test-Path $envHelperPath))
Write-Host ("  Host JAVA_HOME    : {0}" -f $currentJavaHome)
Write-Host ("  Host ANDROID_HOME : {0}" -f $currentAndroidHome)

if ($effectiveCheckOnly) {
  Write-Host ''
  if ($jdkProbe.Found -and $sdkExists) {
    Write-Host '[GlassNews Mobile] D-drive Android toolchain is ready (-CheckOnly).' -ForegroundColor Green
  } else {
    Write-Host '[GlassNews Mobile] D-drive Android toolchain is not installed (-CheckOnly, no changes made).' -ForegroundColor Yellow
    Write-Host '  To install strictly on D: drive without modifying system environment variables, run:' -ForegroundColor Yellow
    Write-Host '    pwsh.exe -NoProfile -File scripts/setup-android-toolchain-d.ps1 -Apply' -ForegroundColor Yellow
  }
  exit 0
}

# Explicit -Apply path: install strictly to D: drive, never touch C: or system registry
if (-not (Test-Path 'D:\')) {
  Write-Error 'Drive D:\ is not available on this machine.'
  exit 1
}

foreach ($target in @($JdkDir, $AndroidRoot)) {
  if (-not [IO.Path]::IsPathFullyQualified($target) -or [IO.Path]::GetPathRoot($target) -ne 'D:\') {
    throw 'Only absolute D-drive toolchain paths are supported.'
  }
}
$downloadDir = Join-Path $AndroidRoot '_downloads'
foreach ($dir in @('D:\tools', $AndroidRoot, $sdkDir, $androidUserHome, $gradleUserHome, $downloadDir)) {
  if (-not (Test-Path $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
}

$env:TEMP = $downloadDir
$env:TMP = $downloadDir

# 1. Install Eclipse Temurin JDK 21 to D:\tools\jdk-21 if missing
if (-not $jdkProbe.Found) {
  Write-Host '[GlassNews Mobile] Downloading Eclipse Temurin JDK 21 (Windows x64 ZIP) to D:\...' -ForegroundColor Cyan
  $jdkZip = Join-Path $downloadDir 'temurin-jdk-21-win-x64.zip'
  $jdkUrl = 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse?project=jdk'
  & curl.exe -fL --retry 3 --retry-delay 2 -o $jdkZip $jdkUrl
  if ($LASTEXITCODE -ne 0) { throw "curl JDK download failed with exit code $LASTEXITCODE" }

  $jdkExtractTmp = Join-Path $downloadDir "jdk-extract-$([guid]::NewGuid())"
  Expand-Archive -Path $jdkZip -DestinationPath $jdkExtractTmp -Force

  $innerDir = Get-ChildItem -Path $jdkExtractTmp -Directory | Select-Object -First 1
  if (-not $innerDir) {
    throw 'Failed to locate extracted JDK directory.'
  }
  if (Test-Path $JdkDir) { throw "Refusing to overwrite an existing toolchain at $JdkDir" }
  Move-Item -Path $innerDir.FullName -Destination $JdkDir -Force
  Remove-Item -LiteralPath $jdkExtractTmp
  Write-Host "[GlassNews Mobile] Installed JDK 21 at $JdkDir" -ForegroundColor Green
  $jdkProbe = Find-DDriveJdk -PreferredDir $JdkDir
}

# 2. Install Android Command-Line Tools to D:\Android\Sdk\cmdline-tools\latest if missing
if (-not (Test-Path $sdkManagerBat)) {
  Write-Host '[GlassNews Mobile] Downloading Android Command-Line Tools (Windows ZIP) to D:\...' -ForegroundColor Cyan
  $cliZip = Join-Path $downloadDir 'android-commandlinetools-win.zip'
  $cliUrl = 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'
  & curl.exe -fL --retry 3 --retry-delay 2 -o $cliZip $cliUrl
  if ($LASTEXITCODE -ne 0) { throw "curl cmdline-tools download failed with exit code $LASTEXITCODE" }

  $cliExtractTmp = Join-Path $downloadDir "cmdline-extract-$([guid]::NewGuid())"
  Expand-Archive -Path $cliZip -DestinationPath $cliExtractTmp -Force

  $cmdlineParent = Join-Path $sdkDir 'cmdline-tools'
  $cmdlineLatest = Join-Path $cmdlineParent 'latest'
  if (-not (Test-Path $cmdlineParent)) { New-Item -ItemType Directory -Path $cmdlineParent -Force | Out-Null }
  if (Test-Path $cmdlineLatest) { throw "Refusing to overwrite an existing toolchain at $cmdlineLatest" }
  Move-Item -Path (Join-Path $cliExtractTmp 'cmdline-tools') -Destination $cmdlineLatest -Force
  Remove-Item -LiteralPath $cliExtractTmp
  Write-Host "[GlassNews Mobile] Installed Android cmdline-tools at $cmdlineLatest" -ForegroundColor Green
}

# 3. Process-scoped environment only (never writes registry)
$resolvedJdk = if ($jdkProbe.Found) { $jdkProbe.Path } else { $JdkDir }
$env:JAVA_HOME = $resolvedJdk
$env:ANDROID_HOME = $sdkDir
$env:ANDROID_SDK_ROOT = $sdkDir
$env:ANDROID_USER_HOME = $androidUserHome
$env:GRADLE_USER_HOME = $gradleUserHome
$env:PATH = "$resolvedJdk\bin;$sdkDir\cmdline-tools\latest\bin;$sdkDir\platform-tools;$env:PATH"

if (-not $sdkExists) {
  $packages = @('platform-tools', $targetPlatformPkg, $targetBuildToolsPkg, 'build-tools;36.0.0') | Select-Object -Unique
  Write-Host "[GlassNews Mobile] Installing $packages into $sdkDir..." -ForegroundColor Cyan
  # Accept only the terms prompted for the requested packages.
  $yesLines = (@('y') * 20) -join "`n"
  $yesLines | & $sdkManagerBat "--sdk_root=$sdkDir" @packages
  if ($LASTEXITCODE -ne 0) {
    throw "sdkmanager exited with code $LASTEXITCODE"
  }
}

foreach ($required in @($sdkPlatformTools, $platformJar, $buildTool, $agpBuildTool)) {
  if (-not (Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing SDK component: $required" }
}

# 4. Generate process-scoped environment helper script (zero registry modification)
$helperLines = @(
  '# Process-scoped Android toolchain environment for GlassNews Mobile (D-drive isolated)',
  '# Dot-source this file in your shell: . D:\Android\use-android-env.ps1',
  "`$env:JAVA_HOME = '$resolvedJdk'",
  "`$env:ANDROID_HOME = '$sdkDir'",
  "`$env:ANDROID_SDK_ROOT = '$sdkDir'",
  "`$env:ANDROID_USER_HOME = '$androidUserHome'",
  "`$env:GRADLE_USER_HOME = '$gradleUserHome'",
  "`$env:PATH = `"`$env:JAVA_HOME\bin;`$env:ANDROID_HOME\cmdline-tools\latest\bin;`$env:ANDROID_HOME\platform-tools;`$env:PATH`"",
  "Write-Host '[GlassNews Mobile] Loaded D-drive Android toolchain into current shell process.' -ForegroundColor Green"
)
Set-Content -Path $envHelperPath -Value ($helperLines -join "`r`n") -Encoding UTF8

Write-Host "[GlassNews Mobile] D-drive toolchain ready. Helper written to $envHelperPath (system registry untouched)." -ForegroundColor Green
exit 0
