import {createRequire} from 'node:module'
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
const require=createRequire(import.meta.url)
const asar=require('@electron/asar')
const root=process.argv[2]??'release'
const resources=join(root,'win-unpacked','resources')
const archive=join(resources,'app.asar')
const entries=asar.listPackage(archive).map(p=>p.replaceAll('\\','/').replace(/^\//,''))
const pkg=JSON.parse(readFileSync('package.json'))
const direct=Object.keys({...pkg.dependencies,...pkg.devDependencies}).map(key=>{
  const {name,version,license}=JSON.parse(readFileSync('node_modules/'+key+'/package.json'))
  return {name,version,license}
})
const packed=entries.filter(p=>p.startsWith('node_modules/')&&p.endsWith('/package.json')).map(path=>{
  const {name,version,license}=JSON.parse(asar.extractFile(archive,join(...path.split("/"))))
  return {name,version,license,path}
})
const files=['build/icon.ico','build/icon.png',...['THIRD_PARTY_NOTICES.md','ui-sdk-core.txt','ui-sdk-react.txt','inter.txt','newsreader.txt'].map(f=>'licenses/'+f)]
const sizes=Object.fromEntries(files.map(f=>[f,statSync(join(resources,f)).size]))
const fonts=entries.filter(p=>p.endsWith('.woff2')).length
const hashes=Object.fromEntries(['Setup','Portable'].map(kind=>{
  const path=join(root,'GlassNews-'+kind+'-0.1.0-x64.exe')
  return [kind,createHash('sha256').update(readFileSync(path)).digest('hex')]
}))
const metadata=packed.filter(p=>!p.name).map(p=>p.path)
const unknown=packed.filter(p=>p.name&&!p.license)
mkdirSync('artifacts/reports',{recursive:true})
writeFileSync('artifacts/reports/dependency-notices-report.json',JSON.stringify({direct,packed,metadata,unknown,fonts,sizes,hashes},null,2))
console.log({direct:direct.length,packed:packed.length-metadata.length,unknown,fonts,licenses:[...new Set(packed.filter(p=>p.name).map(p=>p.license))]})
if(!fonts||Object.values(sizes).some(size=>size<=0))process.exitCode=1
