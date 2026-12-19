param(
  [switch]$CheckOnly,
  [switch]$UnsignedOnly,
  [string]$OutputDir = ''
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'android-unsigned-gate.ps1')
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$androidDir = Join-Path $repoRoot 'android'

$expectedPermissions = @(
  'android.permission.INTERNET'
  'android.permission.ACCESS_LOCAL_NETWORK'
  'android.permission.ACCESS_NETWORK_STATE'
  'android.permission.FOREGROUND_SERVICE'
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'
  'android.permission.POST_NOTIFICATIONS'
  'android.permission.RECEIVE_BOOT_COMPLETED'
)
$maxFirstScreenJsBytes = 800 * 1024
$maxApkBytes = 30 * 1024 * 1024
$maxAabBytes = 30 * 1024 * 1024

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

function Assert-PermissionSet {
  param([string[]]$Actual, [string]$Label)
  $sortedActual = @($Actual | Where-Object { $_ } | Sort-Object -Unique)
  $sortedExpected = @($expectedPermissions | Sort-Object -Unique)
  if ($sortedActual.Count -ne $sortedExpected.Count -or (Compare-Object $sortedExpected $sortedActual -CaseSensitive)) {
    throw "[$Label] Unexpected Android permissions: $($sortedActual -join ', ')"
  }
  Write-Host ("[GlassNews Mobile] Verified {0} permissions ({1}): {2}" -f $Label, $sortedActual.Count, ($sortedActual -join ', '))
}

function Find-Aapt2 {
  param([string]$SdkDir)
  $buildToolsRoot = Join-Path $SdkDir 'build-tools'
  if (-not (Test-Path $buildToolsRoot)) { throw "Android build-tools directory not found: $buildToolsRoot" }
  $candidates = @(Get-ChildItem -Path $buildToolsRoot -Directory -ErrorAction SilentlyContinue)
  foreach ($dir in ($candidates | Sort-Object { try { [version]$_.Name } catch { [version]'0.0.0' } } -Descending)) {
    $exe = Join-Path $dir.FullName 'aapt2.exe'
    if (Test-Path $exe) { return $exe }
  }
  throw "aapt2.exe not found under $buildToolsRoot"
}

function Get-ApkPermissions {
  param([string]$Aapt2, [string]$ApkPath)
  $out = & $Aapt2 dump permissions $ApkPath 2>&1
  if ($LASTEXITCODE -ne 0) { throw "aapt2 dump permissions failed: $($out -join ' ')" }
  $perms = @()
  foreach ($line in $out) {
    if ($line -match "uses-permission:\s*name='([^']+)'") {
      $perms += $Matches[1]
    }
  }
  return ,$perms
}

Write-Host '[GlassNews Mobile] Probing local Android release build prerequisites (D-drive aware, read-only)...' -ForegroundColor Cyan

# 1. Probe JDK 17/21 (prefer D:\tools\jdk-21 / jdk-17, then JAVA_HOME, then PATH)
$javaOk = $false
$resolvedJavaHome = ''
$javaVersionLine = ''
$jdkCandidates = New-Object System.Collections.Generic.List[string]
[void]$jdkCandidates.Add('D:\tools\jdk-21')
[void]$jdkCandidates.Add('D:\tools\jdk-17')
if (Test-Path 'D:\tools') {
  Get-ChildItem -Path 'D:\tools' -Directory -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Name -match '^jdk-(17|21)') { [void]$jdkCandidates.Add($_.FullName) }
  }
}
if ($env:JAVA_HOME) { [void]$jdkCandidates.Add($env:JAVA_HOME) }
$seenJdk = @{}
foreach ($dir in $jdkCandidates) {
  if (-not $dir -or $seenJdk.ContainsKey($dir)) { continue }
  $seenJdk[$dir] = $true
  $probe = Test-CompatibleJavaExe -JavaExe (Join-Path $dir 'bin\java.exe')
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

Write-Host ("  JAVA_HOME        : {0}" -f ($(if ($resolvedJavaHome) { $resolvedJavaHome } elseif ($env:JAVA_HOME) { $env:JAVA_HOME } else { '<unset>' })))
Write-Host ("  java             : {0}" -f ($(if ($javaVersionLine) { $javaVersionLine } else { '<not found>' })))
Write-Host ("  ANDROID_HOME     : {0}" -f ($(if ($sdkDir) { $sdkDir } else { '<unset>' })))
Write-Host ("  ANDROID_USER_HOME: {0}" -f ($(if ($androidUserHome) { $androidUserHome } else { '<default>' })))
Write-Host ("  GRADLE_USER_HOME : {0}" -f ($(if ($gradleUserHome) { $gradleUserHome } else { '<default>' })))

if (-not $javaOk -or -not $sdkOk) {
  Write-Host ''
  Write-Host '[GlassNews Mobile] Missing required Android build toolchain (zero auto-install policy):' -ForegroundColor Yellow
  if (-not $javaOk) { Write-Host '  - Install JDK 17 or JDK 21 into D:\tools\jdk-21 (do not use JDK 25).' -ForegroundColor Yellow }
  if (-not $sdkOk) { Write-Host '  - Install Android SDK into D:\Android\Sdk.' -ForegroundColor Yellow }
  Write-Host '  - Run explicitly to provision on D: drive: pwsh.exe -NoProfile -File scripts/setup-android-toolchain-d.ps1 -Apply' -ForegroundColor Yellow
  exit 1
}

if (-not (Test-Path (Join-Path $androidDir 'gradlew.bat'))) {
  Write-Error "Capacitor Android project not found at $androidDir. Run 'pnpm mobile:sync' first."
  exit 1
}

if ($CheckOnly) {
  Write-Host '[GlassNews Mobile] Release environment probe passed (-CheckOnly).' -ForegroundColor Green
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
  if ($LASTEXITCODE -ne 0) { throw "pnpm mobile:sync failed with exit code $LASTEXITCODE" }

  # ---- Web bundle budgets (first-screen main chunk <= 800 KB, zero redundant .woff) ----
  $distMobile = Join-Path $repoRoot 'dist-mobile'
  $indexHtmlPath = Join-Path $distMobile 'index.html'
  if (-not (Test-Path $indexHtmlPath)) { throw "dist-mobile/index.html not found at $indexHtmlPath" }
  $indexHtml = Get-Content -LiteralPath $indexHtmlPath -Raw
  $entryMatch = [regex]::Match($indexHtml, '<script[^>]*type="module"[^>]*src="([^"]+)"')
  if (-not $entryMatch.Success) {
    $entryMatch = [regex]::Match($indexHtml, '<script[^>]*src="([^"]*index-[^"]+\.js)"[^>]*type="module"')
  }
  if (-not $entryMatch.Success) { throw 'Unable to locate the mobile first-screen entry script in dist-mobile/index.html' }
  $entryRel = $entryMatch.Groups[1].Value -replace '^\./', ''
  $entryPath = Join-Path $distMobile ($entryRel -replace '/', '\')
  if (-not (Test-Path $entryPath)) { throw "Mobile entry chunk not found: $entryPath" }
  $entryBytes = (Get-Item -LiteralPath $entryPath).Length
  if ($entryBytes -gt $maxFirstScreenJsBytes) {
    throw ("First-screen main chunk exceeds 800 KB budget: {0} bytes > {1} bytes ({2})" -f $entryBytes, $maxFirstScreenJsBytes, $entryRel)
  }
  Write-Host ("[GlassNews Mobile] First-screen main chunk: {0:N0} bytes <= {1:N0} bytes ({2})" -f $entryBytes, $maxFirstScreenJsBytes, $entryRel)

  $allWebFiles = @(Get-ChildItem -Path $distMobile -Recurse -File -ErrorAction SilentlyContinue)
  $woffFiles = @($allWebFiles | Where-Object { $_.Extension -ieq '.woff' })
  if ($woffFiles.Count -gt 0) {
    throw ("Redundant .woff fonts found in dist-mobile: {0}" -f (($woffFiles | ForEach-Object { $_.Name }) -join ', '))
  }
  $woff2Files = @($allWebFiles | Where-Object { $_.Extension -ieq '.woff2' })
  Write-Host ("[GlassNews Mobile] Font subset check: 0 .woff / {0} latin .woff2 files" -f $woff2Files.Count)

  $releaseStartUtc=[datetime]::UtcNow
  $unsignedArgs=if ($UnsignedOnly) { @('--offline','--no-daemon','--rerun-tasks','-PglassnewsUnsignedOnly=true') } else { @() }
  # ---- Gradle release: R8 APK + .aab ----
  Push-Location $androidDir
  try {
    Write-Host '[GlassNews Mobile] Running Gradle assembleRelease...' -ForegroundColor Cyan
    & .\gradlew.bat @unsignedArgs assembleRelease
    if ($LASTEXITCODE -ne 0) { throw "gradlew assembleRelease failed with exit code $LASTEXITCODE" }

    Write-Host '[GlassNews Mobile] Running Gradle bundleRelease...' -ForegroundColor Cyan
    if ($UnsignedOnly) { & .\gradlew.bat @unsignedArgs :app:verifyA5UnsignedBundleManifest } else { & .\gradlew.bat bundleRelease }
    if ($LASTEXITCODE -ne 0) { throw "gradlew bundleRelease failed with exit code $LASTEXITCODE" }
  } finally {
    Pop-Location
  }

  $apkCandidates = @(
    (Join-Path $androidDir 'app\build\outputs\apk\release\app-release.apk'),
    (Join-Path $androidDir 'app\build\outputs\apk\release\app-release-unsigned.apk')
  )
  $availableApks = @($apkCandidates | Where-Object { Test-Path $_ })
  if ($availableApks.Count -eq 0) { throw 'Neither app-release.apk nor app-release-unsigned.apk was produced.' }
  $apkPath = ($availableApks | Sort-Object { (Get-Item -LiteralPath $_).LastWriteTimeUtc } -Descending | Select-Object -First 1)
  $aabPath = Join-Path $androidDir 'app\build\outputs\bundle\release\app-release.aab'
  $mappingPath = Join-Path $androidDir 'app\build\outputs\mapping\release\mapping.txt'
  if (-not (Test-Path $aabPath)) { throw "Expected release bundle was not produced at $aabPath" }
  if (-not (Test-Path $mappingPath)) { throw "Expected R8 mapping file was not produced at $mappingPath" }

  if ($UnsignedOnly) {
    $apkPath = Join-Path $androidDir 'app\build\outputs\apk\release\app-release-unsigned.apk'
    Assert-A5FreshArtifacts @($apkPath,$aabPath,$mappingPath) $releaseStartUtc
  }
  $apkBytes = (Get-Item -LiteralPath $apkPath).Length
  $aabBytes = (Get-Item -LiteralPath $aabPath).Length
  if ($apkBytes -gt $maxApkBytes) {
    throw ("Release APK exceeds size budget: {0} bytes > {1} bytes" -f $apkBytes, $maxApkBytes)
  }
  if ($aabBytes -gt $maxAabBytes) {
    throw ("Release .aab exceeds size budget: {0} bytes > {1} bytes" -f $aabBytes, $maxAabBytes)
  }
  Write-Host ("[GlassNews Mobile] Release APK: {0} ({1:N0} bytes, budget {2:N0})" -f (Split-Path $apkPath -Leaf), $apkBytes, $maxApkBytes)
  Write-Host ("[GlassNews Mobile] Release AAB: {0} ({1:N0} bytes, budget {2:N0})" -f (Split-Path $aabPath -Leaf), $aabBytes, $maxAabBytes)

  # ---- Merged manifest assertions: exact seven approved permissions + privacy flags ----
  $manifestCandidates = @(
    (Join-Path $androidDir 'app\build\intermediates\merged_manifests\release\processReleaseManifest\AndroidManifest.xml'),
    (Join-Path $androidDir 'app\build\intermediates\merged_manifests\release\AndroidManifest.xml')
  )
  $manifestPath = ($manifestCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1)
  if (-not $manifestPath) {
    $mergedRoot = Join-Path $androidDir 'app\build\intermediates\merged_manifests\release'
    if (Test-Path $mergedRoot) {
      $found = Get-ChildItem -Path $mergedRoot -Recurse -Filter 'AndroidManifest.xml' -File -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($found) { $manifestPath = $found.FullName }
    }
  }
  if (-not $manifestPath) { throw 'Merged release AndroidManifest.xml was not found.' }
  $manifest = [xml](Get-Content -LiteralPath $manifestPath -Raw)
  $toolsNs = 'http://schemas.android.com/tools'
  $androidNs = 'http://schemas.android.com/apk/res/android'
  $permissions = @($manifest.manifest.ChildNodes |
    Where-Object { $_.LocalName -like 'uses-permission*' } |
    Where-Object { $_.GetAttribute('node', $toolsNs) -ne 'remove' } |
    ForEach-Object { $_.GetAttribute('name', $androidNs) })
  Assert-PermissionSet -Actual $permissions -Label 'merged release manifest'

  $appNode = $manifest.manifest.application
  if ($appNode.GetAttribute('allowBackup', $androidNs) -ne 'false') { throw 'Merged manifest must keep android:allowBackup="false".' }
  if ($appNode.GetAttribute('usesCleartextTraffic', $androidNs) -ne 'false') { throw 'Merged manifest must keep android:usesCleartextTraffic="false".' }

  # ---- aapt2 exact permission assertion on the final APK ----
  $aapt2 = Find-Aapt2 -SdkDir $sdkDir
  $apkPermissions = Get-ApkPermissions -Aapt2 $aapt2 -ApkPath $apkPath
  Assert-PermissionSet -Actual $apkPermissions -Label 'release APK (aapt2)'

  if ($UnsignedOnly) {
    if ($appNode.HasAttribute('debuggable',$androidNs) -and $appNode.GetAttribute('debuggable',$androidNs) -cne 'false') { throw 'Release manifest is debuggable or ambiguous.' }
    $apkSigner=Join-Path (Split-Path -Parent $aapt2) 'apksigner.bat'
    $jarSigner=Join-Path $env:JAVA_HOME 'bin\jarsigner.exe'
    # Read-only SDK/JDK verification: no signing keys, no signing operations.
    $apkInfo=@(& $apkSigner verify --verbose $apkPath 2>&1 | ForEach-Object { "$_" }); $apkRc=$LASTEXITCODE
    $bundleInfo=@(& $jarSigner '-J-Duser.language=en' '-J-Duser.country=US' '-verify' $aabPath 2>&1 | ForEach-Object { "$_" }); $bundleRc=$LASTEXITCODE
    $badging=@(& $aapt2 dump badging $apkPath 2>&1 | ForEach-Object { "$_" })
    if ($LASTEXITCODE -ne 0) { throw 'Release APK could not be decoded.' }
    Assert-A5UnsignedDiagnostics $apkRc $apkInfo $bundleRc $bundleInfo $badging
  }
  # ---- Archive mapping + artifacts with SHA-256 digests ----
  & (Join-Path $PSScriptRoot 'verify-android-notices.ps1') -ApkPath $apkPath -AabPath $aabPath
  $resolvedOut = if ($OutputDir) {
    if ([System.IO.Path]::IsPathRooted($OutputDir)) { $OutputDir } else { Join-Path $repoRoot $OutputDir }
  } else {
    Join-Path $repoRoot 'artifacts\mobile-a4\release'
  }
  if (-not (Test-Path $resolvedOut)) { New-Item -ItemType Directory -Path $resolvedOut -Force | Out-Null }

  $copiedApk = Join-Path $resolvedOut (Split-Path $apkPath -Leaf)
  $copiedAab = Join-Path $resolvedOut (Split-Path $aabPath -Leaf)
  $copiedMapping = Join-Path $resolvedOut 'mapping.txt'
  Copy-Item -LiteralPath $apkPath -Destination $copiedApk -Force
  Copy-Item -LiteralPath $aabPath -Destination $copiedAab -Force
  Copy-Item -LiteralPath $mappingPath -Destination $copiedMapping -Force

  $apkHash = (Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash
  $aabHash = (Get-FileHash -LiteralPath $aabPath -Algorithm SHA256).Hash
  $mappingHash = (Get-FileHash -LiteralPath $mappingPath -Algorithm SHA256).Hash
  $sumsPath = Join-Path $resolvedOut 'SHA256SUMS.txt'
  $sumLines = @(
    "$($apkHash.ToLowerInvariant())  $(Split-Path $apkPath -Leaf)",
    "$($aabHash.ToLowerInvariant())  $(Split-Path $aabPath -Leaf)",
    "$($mappingHash.ToLowerInvariant())  mapping.txt"
  )
  Set-Content -LiteralPath $sumsPath -Value $sumLines -Encoding UTF8

  Write-Host ("[GlassNews Mobile] Release APK SHA-256 : {0}" -f $apkHash)
  Write-Host ("[GlassNews Mobile] Release AAB SHA-256 : {0}" -f $aabHash)
  Write-Host ("[GlassNews Mobile] mapping.txt SHA-256 : {0}" -f $mappingHash)
  Write-Host ("[GlassNews Mobile] Artifacts archived at : {0}" -f $resolvedOut)
  Write-Host '[GlassNews Mobile] Release build passed all budgets and permission assertions.' -ForegroundColor Green
} finally {
  Pop-Location
}
