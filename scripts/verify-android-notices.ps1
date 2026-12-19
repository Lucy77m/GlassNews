# Fail closed on missing notices or changed packaged dependencies. Read-only, offline, no signing.
[CmdletBinding()]
param([Parameter(Mandatory)][string]$ApkPath, [Parameter(Mandatory)][string]$AabPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$helper = Join-Path $PSScriptRoot 'mobile-notices/archive-inputs.mjs'
$expected = & node $helper expected
if ($LASTEXITCODE -ne 0 -or !$expected) { throw 'Could not read canonical offline legal sources' }
$expected = $expected | ConvertFrom-Json -AsHashtable
function Read-SmallEntry($entry, [int]$limit = 2097152) {
  if (!$entry -or $entry.Length -gt $limit) { throw 'Missing/oversize archive metadata entry' }
  $s=$entry.Open(); $m=[IO.MemoryStream]::new()
  try { $s.CopyTo($m); return ,$m.ToArray() } finally { $s.Dispose(); $m.Dispose() }
}
function Digest($entry) {
  $s=$entry.Open()
  try { return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($s)).ToLowerInvariant() } finally { $s.Dispose() }
}
function Check-Metadata([string]$mode, [byte[]]$bytes) {
  $start = [Diagnostics.ProcessStartInfo]::new()
  $start.FileName = 'node'; $start.ArgumentList.Add($helper); $start.ArgumentList.Add($mode)
  $start.UseShellExecute=$false; $start.CreateNoWindow=$true; $start.RedirectStandardInput=$true
  $start.RedirectStandardOutput=$true
  $p=[Diagnostics.Process]::Start($start)
  try {
    $p.StandardInput.BaseStream.Write($bytes,0,$bytes.Length); $p.StandardInput.Close()
    $answer=$p.StandardOutput.ReadToEnd().Trim(); $p.WaitForExit()
    if ($p.ExitCode -ne 0 -or $answer -notmatch '^\d+$') { throw "$mode license metadata check failed" }
    return $answer
  } finally { $p.Dispose() }
}
$webHash=$null
foreach ($asset in @(@($ApkPath,''),@($AabPath,'base/'))) {
  $path=(Resolve-Path -LiteralPath $asset[0]).Path
  $prefix=$asset[1]; $web="$($prefix)assets/public/"
  $z=[IO.Compression.ZipFile]::OpenRead($path)
  try {
    $entries=[Collections.Generic.Dictionary[string,IO.Compression.ZipArchiveEntry]]::new([StringComparer]::Ordinal)
    foreach ($e in $z.Entries) {
      if (!$entries.TryAdd($e.FullName,$e)) { throw "Duplicate archive member: $($e.FullName)" }
    }
    foreach ($doc in $expected.docs.GetEnumerator()) {
      $name=$web+$doc.Key
      if (!$entries.ContainsKey($name)) { throw "Missing offline notice: $name" }
      if ((Digest $entries[$name]) -cne $doc.Value) { throw "Offline notice differs from source: $name" }
    }
    # Keep the sole authorized MPL data file intact in both real archives; a build that
    # omits the file, bundles a second copy or changes any byte does not pass.
    $pslPath=$prefix+$expected.psl.path
    $pslMembers=@($z.Entries|Where-Object { $_.FullName -match '(?:^|/)PublicSuffixDatabase\.list(?:\.gz)?$' })
    if ($pslMembers.Count -ne 1 -or $pslMembers[0].FullName -cne $pslPath -or
        $pslMembers[0].Length -ne $expected.psl.bytes -or (Digest $pslMembers[0]) -cne $expected.psl.sha256) {
      throw "Unmodified, singly-packaged Public Suffix List required: $pslPath"
    }
    # Check file bytes as well as their names; unknown binary libraries/fonts require review.
    $fonts=@($z.Entries | Where-Object { $_.FullName.StartsWith($web) -and $_.FullName -match '\.(?:woff2?|[ot]tf|ttc)$' })
    if ($fonts.Count -ne $expected.fonts.Count) { throw 'Packaged font inventory changed' }
    foreach ($font in $expected.fonts.GetEnumerator()) {
      $rx='^'+[Regex]::Escape($web+'assets/'+$font.Key)+'-[\w-]+\.woff2$'
      $found=@($fonts|Where-Object { $_.FullName -cmatch $rx })
      if ($found.Count -ne 1 -or (Digest $found[0]) -cne $font.Value) { throw "Bundled font differs: $($font.Key)" }
    }
    $native=@($z.Entries|Where-Object { $_.FullName.StartsWith($prefix+'lib/') -and $_.FullName.EndsWith('.so') })
    if ($native.Count -ne $expected.native.Count) { throw 'Native binary inventory changed' }
    foreach ($abi in $expected.native.GetEnumerator()) {
      $name=$prefix+'lib/'+$abi.Key+'/libsqlcipher.so'
      if (!$entries.ContainsKey($name) -or (Digest $entries[$name]) -cne $abi.Value) { throw "SQLCipher origin differs: $name" }
    }
    $catalog=$entries[$web+'licenses/web-bundle.json']
    if (!$catalog) { throw 'Missing renderer license inventory' }
    $webCount=Check-Metadata 'web' (Read-SmallEntry $catalog)
    $hash=Digest $catalog
    if ($webHash -and $webHash -cne $hash) { throw 'APK/AAB bundled web inventories differ' }
    $webHash=$hash
    if ($prefix) {
      $p='BUNDLE-METADATA/com.android.tools.build.libraries/dependencies.pb'
      $nativeCount=Check-Metadata 'native' (Read-SmallEntry $entries[$p])
      Write-Output "AAB external Maven coordinates/digests matched: $nativeCount"
    }
    Write-Output ("{0}: {1} canonical legal files + {2} JS package grants, {3} font members, {4} native ABI files and exact pinned PSL verified" -f [IO.Path]::GetFileName($path),$expected.docs.Count,$webCount,$fonts.Count,$native.Count)
  } finally { $z.Dispose() }
}
