import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
const checks=['verify-desktop-acceptance','verify-r7-desktop','verify-r9-desktop','verify-r10-desktop']
for(const check of checks){
  const {status}=spawnSync(process.execPath,['scripts/'+check+'.mjs'],{stdio:'inherit'})
  console.log(check,status===0?'PASS':'FAIL')
  if(status!==0) process.exitCode=1
}
if(existsSync('release/r24/GlassNews-Portable-0.1.1-x64.exe')){
  const {status}=spawnSync('pwsh.exe',['-NoProfile','-File','scripts/verify-r11-portable.ps1'],{stdio:'inherit'})
  if(status!==0) process.exitCode=1
} else {
  console.log('R24 Portable NOT_RUN')
  process.exitCode=1
}
