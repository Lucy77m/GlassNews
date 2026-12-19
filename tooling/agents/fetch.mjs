// Fetch only pinned public source trees into a new cache. Never execute upstream scripts.
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, mkdirSync, mkdtempSync, cpSync } from 'node:fs'

const here=dirname(fileURLToPath(import.meta.url))
const list=JSON.parse(readFileSync(join(here,'manifest.json'),'utf8'))
const parent=resolve(here,'../../artifacts/agent-tooling')
mkdirSync(parent,{recursive:true})
const root=mkdtempSync(join(parent,'fetch-'))
const cache=join(root,'external')
mkdirSync(cache)
console.log('Cache:',cache)
for(const {name,source,commit,path} of list){
  if(source==='project')continue
  if(!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(source)||
    !/^[a-f0-9]{40}$/.test(commit)||!/^([a-zA-Z0-9_-]+\/)+$/.test(path)||
    !/^[a-z][a-z0-9-]+$/.test(name))throw Error('Unexpected origin or name')
  const repo=join(root,name)
  mkdirSync(repo)
  const git=(...args)=>execFileSync('git',['-c','credential.interactive=false','-c','core.autocrlf=false',...args],{cwd:repo,stdio:'inherit',windowsHide:true})
  git('init','--quiet')
  git('remote','add','origin',source)
  git('config','remote.origin.promisor','true')
  git('config','remote.origin.partialclonefilter','blob:none')
  git('fetch','--depth=1','--filter=blob:none','origin',commit)
  git('sparse-checkout','set',path)
  git('checkout','--detach',commit)
  cpSync(join(repo,path),join(cache,name),{recursive:true,errorOnExist:true,force:false,
    // Original Vercel installation omits package metadata.
    filter:file=>name!=='vercel-react-best-practices'||file!==join(repo,path,'metadata.json')})
}
execFileSync(process.execPath,[join(here,'restore.mjs'),'--external',cache,'--root',join(root,'probe'),'--plan'],{stdio:'inherit'})
