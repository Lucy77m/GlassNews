import * as fs from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const { values: opts } = parseArgs({ options: {
  apply: {type:'boolean'}, plan:{type:'boolean'}, claude:{type:'boolean'}, root:{type:'string'}, external:{type:'string'}
}})
if (opts.apply && opts.plan) throw Error('Choose --plan or --apply')
const root = resolve(opts.root ?? join(here,'../..'))
function checkPath(p) {
  if (dirname(p)!==p) checkPath(dirname(p))
  if (fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Refusing link: '+p)
}
function tree(base, rel='') {
  checkPath(join(base,rel))
  return fs.readdirSync(join(base,rel)).sort().flatMap(name=>{
    const file=join(rel,name), stat=fs.lstatSync(join(base,file))
    if (stat.isDirectory()) return tree(base,file)
    if (!stat.isFile()) throw Error('Unexpected file: '+file)
    return [file]
  })
}
function digest(dir) {
  const hash=createHash('sha256')
  for (const file of tree(dir)) {
    const bytes=fs.readFileSync(join(dir,file))
    const content=/\.(md|js|ts|py|sh|json|yml|yaml|txt|mjs|tsx|css|html|svg)$/i.test(file)
      ? new TextDecoder('utf-8',{fatal:true}).decode(bytes).replaceAll('\r\n','\n') : bytes
    hash.update(JSON.stringify([file.replaceAll('\\','/'),createHash('sha256').update(content).digest('hex')]))
  }
  return hash.digest('hex')
}
const manifest=JSON.parse(fs.readFileSync(join(here,'manifest.json'),'utf8'))
const names=new Set()
const pending=[]
const processed=[]
for(const {name,sha256,source} of manifest){
  if(!/^[a-z][a-z0-9-]*$/.test(name)||names.has(name)) throw Error('Invalid or duplicate name')
  names.add(name)
  if(source!=='project' && !opts.external){console.log('EXTERNAL',name);continue}
  const src=join(source==='project'?join(here,'../agent-skills'):resolve(opts.external),name)
  const dest=join(root,'.agents/skills',name)
  checkPath(dest)
  if(digest(src)!==sha256 || !fs.readFileSync(join(src,'SKILL.md'),'utf8').split(/\r?\n/).some(line=>line==='name: '+name || line==='name: '+JSON.stringify(name))) throw Error('Invalid source '+name)
  processed.push({name,dest})
  if(fs.existsSync(dest)){
    if(digest(dest)!==sha256) throw Error('Conflict: '+name+' (preserved)')
    console.log('OK',name)
  }else pending.push({name,src,dest,sha256})
}
for(const {name,src,dest,sha256} of pending){
  if(!opts.apply){console.log('ADD',name);continue}
  fs.mkdirSync(dirname(dest),{recursive:true})
  const stage=fs.mkdtempSync(join(dirname(dest),'.stage-'))
  for(const f of tree(src)){
    fs.mkdirSync(dirname(join(stage,f)),{recursive:true})
    fs.copyFileSync(join(src,f),join(stage,f),fs.constants.COPYFILE_EXCL)
  }
  if(digest(stage)!==sha256 || fs.existsSync(dest)) throw Error('Changed during restore')
  fs.renameSync(stage,dest)
  console.log('CREATED',name,sha256)
}
if(opts.claude){
  const claudeDir=join(root,'.claude/skills')
  const norm=p=>process.platform==='win32'?resolve(p).toLowerCase():resolve(p)
  for(const {name,dest} of processed){
    const linkPath=join(claudeDir,name)
    const st=fs.lstatSync(linkPath,{throwIfNoEntry:false})
    if(st){
      if(!st.isSymbolicLink() || norm(resolve(dirname(linkPath),fs.readlinkSync(linkPath)))!==norm(dest)){
        throw Error('Link conflict: '+name+' (preserved)')
      }
      console.log('LINK_OK',name)
      continue
    }
    if(!opts.apply){console.log('LINK_ADD',name);continue}
    fs.mkdirSync(claudeDir,{recursive:true})
    fs.symlinkSync(dest,linkPath,process.platform==='win32'?'junction':'dir')
    console.log('LINKED',name)
  }
}
