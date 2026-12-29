import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
const args = process.argv.slice(2)
if (args.length && (args.length !== 2 || args[0] !== '--portable' || !args[1])) {
  throw new Error('Usage: node scripts/archive/verify-r24-manual.mjs [--portable <path>]')
}
const portable = args[1] || 'release/GlassNews-Portable-0.1.2-x64.exe'
const checks=['verify-desktop-acceptance','verify-r7-desktop','verify-r9-desktop','verify-r10-desktop']
for(const check of checks){
  const {status}=spawnSync(process.execPath,['scripts/'+check+'.mjs'],{stdio:'inherit'})
  console.log(check,status===0?'PASS':'FAIL')
  if(status!==0) process.exitCode=1
}
if(existsSync(portable)){
  const {status}=spawnSync('pwsh.exe',['-NoProfile','-File','scripts/archive/verify-r11-portable.ps1','-Package',portable],{stdio:'inherit'})
  if(status!==0) process.exitCode=1
} else {
  console.log('R24 Portable NOT_RUN')
  process.exitCode=1
}
