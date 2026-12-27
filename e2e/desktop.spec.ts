import { _electron as electron, test, expect } from '@playwright/test'
import {copyFileSync,readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import { DESKTOP_SCHEMA_VERSION } from './helpers/schema-version'

test('desktop bridge, v20, capture, immediate search and relaunch',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'gn-r11-e2e-'))
  const executablePath=process.env.GLASSNEWS_TEST_EXE
  if(executablePath) copyFileSync('artifacts/e2e/fixture-v12.sqlite',join(dir,'glassnews.db'))
  let id=''
  try {
    for(const first of [true,false]) {
      const app=await electron.launch({executablePath,locale:'zh-CN',chromiumSandbox:process.platform === 'linux',
        args:[...(executablePath?[]:['.']),'--user-data-dir='+dir],
        env:{...process.env,GLASSNEWS_DISABLE_TRAY:'1'},timeout:45000})
      try{
        expect(await app.evaluate(({app})=>app.getPath('userData'))).toBe(dir)
        const page=await app.firstWindow()
        await expect(page.getByRole('navigation',{name:'核心视图'})).toBeVisible({timeout:20000})
        expect(await page.evaluate(async()=> (await window.glassNewsDesktop.storageGetStats()).schemaVersion)).toBe(DESKTOP_SCHEMA_VERSION)
        if(first && executablePath){
          const article = await page.evaluate(()=>window.glassNewsDesktop.backendReadArticle({url:'https://example.org/r11-fixture'}))
          expect(article.plainText).toBe('R11 离线正文')
          await expect.poll(()=>page.evaluate(async()=>(await window.glassNewsDesktop.backendListClusters()).some(c=>c.sources.some(s=>s.platform!=='manual'))),{timeout:60000}).toBe(true)
        }
        if(first){
          const result=await page.evaluate(()=>window.glassNewsDesktop.backendCapture({targetMode:'new',rawInput:'quartzR11sample'}))
          expect(result.ok).toBe(true)
          id=result.cluster.id
        }
        const hits=await page.evaluate(async()=> (await window.glassNewsDesktop.searchQuery({query:'quartzR11sample'})).hits)
        expect(hits.some(hit=>hit.entityId===id)).toBe(true)
        if(first && executablePath){
          const path=join(dir,'sample.json')
          await app.evaluate(({dialog},filePath)=>{
            dialog.showSaveDialog=async()=>({canceled:false,filePath})
            dialog.showOpenDialog=async()=>({canceled:false,filePaths:[filePath]})
            dialog.showMessageBox=async()=>({response:1,checkboxChecked:false})
          },path)
          await page.evaluate(async id=>{
            const api=window.glassNewsDesktop
            const now=new Date().toISOString()
            await api.saveWorkspace({version:1,updatedAt:now,trackings:{},snapshots:[],changes:[],capsules:[],customClusters:[],
              appendedSourcesByCluster:{},clusterOverrides:{},demoRefreshStepByCluster:{},
              savedArticles:[{id:'saved-sample',title:'quartzR11sample',url:'https://example.org/test',platform:'manual',excerpt:'sample',publishedAt:now,savedAt:now,clusterId:id}]})
          },id)
          expect(await page.evaluate(async()=> (await window.glassNewsDesktop.backupExportFile()).ok)).toBe(true)
          const backup=JSON.parse(readFileSync(path,'utf8'))
          expect(backup.schemaVersion).toBe(4)
          expect(backup.data.workspace.savedArticles[0].id).toBe('saved-sample')
          await page.evaluate(()=>window.glassNewsDesktop.resetWorkspace())
          await expect.poll(async()=>page.evaluate(async()=>{
            const api=window.glassNewsDesktop
            if((await api.getWorkspace())?.savedArticles?.length) return true
            return (await api.backupImportFile()).ok
          }).catch(()=>false),{timeout:35000,intervals:[1000]}).toBe(true)
          await expect.poll(()=>page.evaluate(async()=>(await window.glassNewsDesktop.getWorkspace())?.savedArticles?.[0]?.id).catch(()=>''),{timeout:10000}).toBe('saved-sample')
        }
        if(!first && executablePath) expect(await page.evaluate(async()=>(await window.glassNewsDesktop.getWorkspace())?.savedArticles?.[0]?.id)).toBe('saved-sample')
        expect(await page.evaluate(async()=>{await document.fonts.ready;return document.fonts.status})).toBe('loaded')
      }finally{await app.close()}
    }
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
})
