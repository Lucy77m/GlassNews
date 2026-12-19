# PowerShell 7. Installs into a new project-local directory only.
param([switch]$Apply)
$ErrorActionPreference='Stop'
$target=Join-Path $PSScriptRoot '../../artifacts/agent-tooling'
$sets=@{'node-runtime'=@('node-win-x64@24.24.0');'tools'=@('@modelcontextprotocol/inspector@2.20.0','@microsoft/winappcli@0.8.0','react-doctor@0.9.23')}
foreach($name in $sets.Keys) {
  $dir=Join-Path $target $name
  if(Test-Path -LiteralPath $dir){Write-Output "Preserve $dir (verify installed versions separately)";continue}
  $packages=$sets[$name]
  Write-Output "Install $packages in $dir"
  if(!$Apply){continue}
  New-Item -ItemType Directory -Path $dir | Out-Null
  '{}' | Set-Content -LiteralPath (Join-Path $dir 'package.json')
  npm install --prefix $dir --no-audit --no-fund --ignore-scripts --save-exact @packages
  if($LASTEXITCODE){throw "Install failed in $dir. Inspect before retry."}
}
