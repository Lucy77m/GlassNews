# No side effects: shared scope gates for the exact A5 W5 Windows fixture.
function Assert-W5RealDPath([string]$path) {
 if(![IO.Path]::IsPathFullyQualified($path)){throw 'A5 requires an absolute dedicated D: path'}
 $p=[IO.Path]::GetFullPath($path).TrimEnd([char]92)
 if([IO.Path]::GetPathRoot($p+'\') -ine 'D:\' -or $p -ieq 'D:' -or
    $p -ieq 'D:\GlassNews' -or $p.StartsWith('D:\GlassNews\',[StringComparison]::OrdinalIgnoreCase)){
    throw 'The desktop main tree and the root drive are outside A5 W5'
 }
 foreach($privateHome in @($env:HOME,$env:USERPROFILE,$env:APPDATA,$env:LOCALAPPDATA,$env:OneDrive)){
  if($privateHome -and [IO.Path]::IsPathFullyQualified($privateHome)){
   $h=[IO.Path]::GetFullPath($privateHome).TrimEnd([char]92)
   if($p -ieq $h -or $p.StartsWith(($h+'\'),[StringComparison]::OrdinalIgnoreCase)){throw 'User profile and app data are not W5 fixture locations'}
  }
 }
 for($dir=$p;$dir -ne 'D:';$dir=[IO.Path]::GetDirectoryName($dir).TrimEnd([char]92)){
  if((Test-Path -LiteralPath $dir) -and ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Linked cache/workspace/ancestor excluded from W5'}
 }
}
function Assert-W5MobileWorkspace([string]$path){
 Assert-W5RealDPath $path
 $top=& git --no-optional-locks -C $path rev-parse --show-toplevel
 if($LASTEXITCODE -or !$top -or [IO.Path]::GetFullPath($top.Trim()) -ine $path){throw 'W5 needs the approved mobile checkout root'}
 $branch=& git --no-optional-locks -C $path symbolic-ref --short -q HEAD
 $branchCode=$LASTEXITCODE
 if($branchCode -eq 0 -and $branch -ceq 'mobile'){
   & git --no-optional-locks -C $path merge-base --is-ancestor e102d7a HEAD
   if($LASTEXITCODE){throw 'Current mobile history is not the approved W5 line'}
   return
 }
 if($branchCode -ne 1 -or $path -notmatch '(?i)^[d]:\\GlassNews-mobile\\artifacts\\mobile-a5\\w5\\native-debug-[a-f0-9]{8}$'){
  throw 'W5 only writes to the local mobile checkout or its exact A5 candidate'
 }
 $head=& git --no-optional-locks -C $path rev-parse HEAD
 if($LASTEXITCODE -or $head -cnotmatch '^[a-f0-9]{40}$' -or !(Split-Path -Leaf $path).EndsWith($head.Substring(0,8),[StringComparison]::Ordinal)){
  throw 'Detached W5 source revision name did not match the exact commit'
 }
 & git --no-optional-locks -C $path merge-base --is-ancestor e102d7a $head
 if($LASTEXITCODE){throw 'Detached candidate is outside approved W5 history'}
}
