# pwsh -NoProfile -File scripts/verify-r44-portable.ps1
# 便携版冷启动两轮：临时资料目录，联网取公开源，核对 SQLite 版本、完整性、上轮数据仍在、正常退出。
param([string]$Package = "release/GlassNews-Portable-$((Get-Content -Raw package.json | ConvertFrom-Json).version)-x64.exe")
$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath $Package).Path
$dir = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('gn-portable-'+[guid]::NewGuid()))).FullName
$database = Join-Path $dir 'glassnews.db'
$env:GLASSNEWS_DISABLE_TRAY = '1'
$env:GLASSNEWS_DISABLE_SHELL_SHORTCUT = '1'
$env:GLASSNEWS_DISABLE_UPDATE_CHANNEL = '1'
$check = @'
const {DatabaseSync}=require('node:sqlite')
const db=new DatabaseSync(process.argv[2],{readOnly:true})
const version=db.prepare("SELECT value FROM schema_meta WHERE key='version'").get().value
const count=db.prepare("SELECT count(*) n FROM sources WHERE platform!='manual'").get().n
const integrity=db.prepare('PRAGMA integrity_check').get().integrity_check
const item=db.prepare('SELECT id FROM sources ORDER BY rowid LIMIT 1').get()?.id
const retained=!process.argv[3]||!!db.prepare('SELECT id FROM sources WHERE id=?').get(process.argv[3])
db.close()
if(version!=='25'||!count||!retained||integrity!=='ok')process.exit(1)
console.log(JSON.stringify({version,count,integrity,item,retained}))
'@
$checkFile = Join-Path $dir 'portable-check.cjs'
Set-Content -LiteralPath $checkFile -Value $check -Encoding UTF8
$sample=''
$report=@()
foreach($round in 1,2){
  $wrapper=Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList ('"--user-data-dir='+$dir+'"') -PassThru
  $deadline=(Get-Date).AddSeconds(85)
  $window=$null
  $result=$null
  do{
    Start-Sleep -Milliseconds 750
    if($wrapper.HasExited){throw "Portable exited early: $($wrapper.ExitCode)"}
    if(!$window){
      $child=Get-CimInstance Win32_Process -Filter "ParentProcessId=$($wrapper.Id) AND Name='GlassNews.exe'" | Select-Object -First 1
      if($child -and $child.CommandLine.Contains($dir)){
        $process=Get-Process -Id $child.ProcessId
        if($process.MainWindowHandle -ne 0){$window=$process}
      }
    }
    if($window -and (Test-Path -LiteralPath $database)){
      $prevErrorAction=$ErrorActionPreference
      $ErrorActionPreference='Continue'
      try{
        $json = & node --disable-warning=ExperimentalWarning $checkFile $database $sample 2>$null
        $nodeExit=$LASTEXITCODE
      } finally { $ErrorActionPreference=$prevErrorAction }
      if($nodeExit -eq 0 -and $json){$result=$json|ConvertFrom-Json;break}
    }
  }while((Get-Date) -lt $deadline)
  if(!$window){throw 'No isolated portable window identified'}
  if(!$window.CloseMainWindow()){throw 'Window rejected normal close'}
  if(!$wrapper.WaitForExit(30000) -or $wrapper.ExitCode -ne 0){throw 'Portable exit failed'}
  if(!$result){throw 'No real news or database integrity failed'}
  $sample=$result.item
  $report+=@{round=$round; version=$result.version; liveSources=$result.count; integrity=$result.integrity; retained=$result.retained; exit=$wrapper.ExitCode}
  Write-Output "PASS Portable round $round, SQLite $($result.version), sources $($result.count), exit $($wrapper.ExitCode)"
}
New-Item -ItemType Directory -Path 'artifacts/r44/w7' -Force | Out-Null
$report|ConvertTo-Json|Set-Content -Encoding utf8 artifacts/r44/w7/portable.json
if(([IO.Path]::GetDirectoryName($dir) -eq [IO.Path]::GetTempPath().TrimEnd('\')) -and ([IO.Path]::GetFileName($dir) -match '^gn-portable-[a-f0-9-]{36}$')){
  Remove-Item -LiteralPath $dir -Recurse -Force
}
