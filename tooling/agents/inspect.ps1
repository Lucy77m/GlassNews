# Requires pnpm build:cli and setup.ps1 -Apply.
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$d=Join-Path $root 'artifacts/agent-tooling'
$node=Join-Path $d 'node-runtime/node_modules/node-win-x64/bin/node.exe'
$cli=Join-Path $d 'tools/node_modules/@modelcontextprotocol/inspector/clients/launcher/build/index.js'
$blank=Join-Path $d ([guid]::NewGuid().ToString('N'))
$dir=New-Item -ItemType Directory -Path "$blank-results"
foreach($method in 'tools','resources','prompts'){
  & $node $cli --cli $node (Join-Path $root 'out/cli/glassnews.mjs') mcp --data-dir $blank --method "$method/list" > (Join-Path $dir "$method.json")
  if($LASTEXITCODE){throw "Inspector $method failed"}
}
& $node (Join-Path $PSScriptRoot 'check.mjs') --mcp --inspector $dir.FullName
if($LASTEXITCODE){throw 'Registry comparison failed'}
Write-Output $dir.FullName
