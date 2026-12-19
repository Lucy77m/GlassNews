[CmdletBinding()]
param([switch]$DescribeOnly)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$false
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
. (Join-Path $PSScriptRoot 'android-w5-scope.ps1')
Assert-W5MobileWorkspace $root
if([IO.Path]::GetPathRoot($root) -ine 'D:\'){throw 'Run from the dedicated D-drive project; do not use the default Android user home.'}
$sdk='D:\Android\Sdk';$java='D:\tools\jdk-21'
$avdm=Join-Path $sdk 'cmdline-tools/latest/bin/avdmanager.bat'
$image='system-images;android-37.0;default;x86_64'
$imgProperties=Join-Path $sdk 'system-images/android-37.0/default/x86_64/source.properties'
$official=@(
  @{shape='phone'; id='medium_phone'; width=1080; height=2400; density=420; console=5588; adb=55225; hinge='no'},
  @{shape='tablet'; id='pixel_tablet'; width=2560; height=1600; density=320; console=5590; adb=55226; hinge='no'},
  @{shape='fold'; id='7.6in Foldable'; width=1768; height=2208; density=420; console=5592; adb=55227; hinge='yes'}
)
$provided=Join-Path $root 'artifacts/mobile-a5/w5/android-sdk-e102d7a'
$avdHome=Join-Path $provided 'avds'
$receipt=Join-Path $provided 'created-avds.json'
if($DescribeOnly){
  [ordered]@{sdk=$sdk;java=$java;image=$image;receipt=$receipt;officialProfiles=$official}|ConvertTo-Json -Depth 4
  exit 0
}
foreach($path in @($avdm,$imgProperties,(Join-Path $sdk 'platform-tools/adb.exe'),(Join-Path $sdk 'emulator/emulator.exe'),(Join-Path $java 'bin/java.exe'))){
  if(!(Test-Path -LiteralPath $path -PathType Leaf)){throw 'Approved offline SDK/JDK/image prerequisite absent. This script cannot install packages or accept licenses.'}
}
$properties=[IO.File]::ReadAllText($imgProperties)
foreach($line in @('AndroidVersion.ApiLevel=37.0','SystemImage.Abi=x86_64','SystemImage.TagId=default','Pkg.Revision=6')){
 if($properties -notmatch ('(?m)^'+[regex]::Escape($line)+'\r?$')){throw 'A different system image revision is not equivalent to the recorded W5 fixture.'}
}
foreach($path in @($root,(Join-Path $root 'artifacts'),(Join-Path $root 'artifacts/mobile-a5'),(Split-Path -Parent $provided),$provided)){
 if((Test-Path -LiteralPath $path) -and ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Linked evidence or fixture parent denied'}
}
if((Test-Path -LiteralPath $receipt) -or (Test-Path -LiteralPath $avdHome)){throw 'Fresh AVD directory and receipt required; existing fixtures, partial runs and all other devices are untouched.'}
[void][IO.Directory]::CreateDirectory($avdHome)
$creationHome=Join-Path $provided ('creation-home-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory((Join-Path $creationHome '.android'))
$env:HOME=$creationHome;$env:USERPROFILE=$creationHome;$env:HOMEDRIVE='D:';$env:HOMEPATH=$creationHome.Substring(2)
$env:ANDROID_HOME=$sdk;$env:ANDROID_SDK_ROOT=$sdk;$env:ANDROID_SDK_HOME=$creationHome
$env:ANDROID_USER_HOME=Join-Path $creationHome '.android';$env:ANDROID_AVD_HOME=$avdHome
$env:ANDROID_EMULATOR_HOME=$env:ANDROID_USER_HOME;$env:JAVA_HOME=$java;$env:ANDROID_EMULATOR_ENABLE_METRICS='0'
foreach($k in @('ADB_SERVER_SOCKET','ADB_VENDOR_KEYS','JAVA_TOOL_OPTIONS','_JAVA_OPTIONS','JDK_JAVA_OPTIONS')){Remove-Item -LiteralPath ('Env:'+$k) -ErrorAction SilentlyContinue}
$profiles=@(& $avdm list device -c 2>&1|ForEach-Object {"$_"})
$rc=$LASTEXITCODE
$profiles|Set-Content -LiteralPath (Join-Path $creationHome 'official-hardware-profiles.log') -Encoding utf8NoBOM
if($rc -or @($official|Where-Object {$_.id -cnotin @($profiles|ForEach-Object {$_.Trim()})}).Count){throw 'Published emulator hardware profile missing'}
$rows=foreach($f in $official){
 $name='A5W5_'+$f.shape;$target=Join-Path $avdHome ($name+'.avd')
 'no' | & $avdm create avd --name $name --package $image --device $f.id --path $target *> (Join-Path $creationHome ($name+'-create.log'))
 if($LASTEXITCODE){throw "Official AVD creation failed for $name; review the confined log; nothing started"}
 $ini=Join-Path $avdHome ($name+'.ini');$config=Join-Path $target 'config.ini'
 foreach($p in @($ini,$target,$config)){if((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected linked generated profile'}}
 $dc=@(Get-Content -LiteralPath $ini |Where-Object {$_ -cmatch '^path='})
 if($dc.Count -ne 1 -or $dc[0].Substring(5) -ine $target){throw 'Unexpected official descriptor target'}
 $hw=@(Get-Content -LiteralPath $config);$imageLine='image.sysdir.1=system-images\android-37.0\default\x86_64\'
 foreach($line in @('abi.type=x86_64',('hw.sensor.hinge='+$f.hinge),('hw.lcd.width='+$f.width),('hw.lcd.height='+$f.height),('hw.lcd.density='+$f.density),('hw.device.name='+$f.id),$imageLine)){
  if($line -cnotin $hw){throw "Generated profile did not match recorded A5 morphology: $($f.shape) / $line"}
 }
 [ordered]@{
  shape=$f.shape;name=$name;officialProfile=$f.id;consolePort=$f.console;serial=('emulator-'+$f.console);privateAdbPort=$f.adb
  dataPath=$target;descriptorSHA=(Get-FileHash -LiteralPath $ini).Hash.ToLowerInvariant();configSHA=(Get-FileHash -LiteralPath $config).Hash.ToLowerInvariant()
  config=@($hw|Where-Object {$_ -cmatch '^(?:abi\.type|hw\.(?:device\.name|lcd\.|ramSize|sensor\.hinge)|image\.sysdir\.1)'})
  started=$false
 }
}
[ordered]@{
  avdHome=$avdHome
  source='Installed official SDK Manager Android 17.0 default AOSP x86_64 image r6'
  sourcePropertiesSHA=(Get-FileHash -LiteralPath $imgProperties).Hash.ToLowerInvariant()
  onlyCreated=@($rows);guestStarted=$false;test='NOT_RUN'
}|ConvertTo-Json -Depth 7|Set-Content -LiteralPath $receipt -Encoding utf8NoBOM
Write-Output $receipt
