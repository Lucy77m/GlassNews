import { createHash, randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import type { SavedArticleItem } from '@/contracts/workspace'

const fixture=vi.hoisted(()=>({profile:'',file:'',confirmed:false}))
vi.mock('electron',()=>({
  app:{getPath:()=>fixture.profile,getVersion:()=>'0.1.1'},safeStorage:{isEncryptionAvailable:()=>false},
  dialog:{
    showOpenDialog:async()=>({canceled:false,filePaths:[fixture.file]}),
    showMessageBox:async()=>({response:fixture.confirmed?1:0}),
  },
}))

import { closeDatabase,getDatabase } from '../../../electron/backend/database'
import { buildFullWorkspaceBackup } from '../../../electron/backup-export'
import { importBackupWithDialog, validateBackupPayload } from '../../../electron/backup-service'
import { exportDesktopGnxferPackage } from '../../../electron/backend/lan-transfer-server'

const at='2026-12-19T09:30:00.000Z'
const titles={
  backup:'W5 desktop v23 direct backup',migration:'W5 desktop v23 encrypted migration',shared:'W5 shared desktop record',
  receiver:'W5 desktop receiver record',
}
const makeRow=(id: keyof typeof titles): SavedArticleItem=>({
  id:'w5-v23-'+id,url:'https://example.org/w5-v23-'+id,title:titles[id],excerpt:'Isolated A5 W5 fixture',
  platform:'rss',savedAt:at,publishedAt:at,
})
const expected=['backup','migration','shared'].map(id=>makeRow(id as keyof typeof titles).url).sort()

function expectedDir() {
  const raw=process.env.GLASSNEWS_W5_AVD_FILES_OUT
  if(!raw||dirname(resolve(raw))!==resolve('artifacts/mobile-a5/w5') || !/^avd-files-[a-z0-9-]+$/.test(resolve(raw).split(/[\\/]/).at(-1)??'')){
    throw Error('Use an isolated W5 test artifact directory.')
  }
  return resolve(raw)
}

function desktopProfile(ids:Array<keyof typeof titles>) {
  closeDatabase()
  fixture.profile=mkdtempSync(join(tmpdir(),'glassnews-w5-avd-file-desk-'))
  const db=getDatabase()
  expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify({
    version:1, updatedAt:at, savedArticles:ids.map(makeRow), trackings:{}, snapshots:[], changes:[],
    capsules:[], customClusters:[], appendedSourcesByCluster:{}, clusterOverrides:{}, demoRefreshStepByCluster:{},
    reminderLastNotifiedDate:'2026-12-19',
  }),at)
  db.prepare('INSERT INTO saved_searches(id,name,query,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run('w5-only-v23','Only v23 desktop','synthetic fixture',at,at)
  return db
}

if(process.env.GLASSNEWS_W5_AVD_FILES_MODE==='prepare'){
  it('exports real desktop v23 Backup v4 and credential-free .gnxfer files for the isolated AVD',async()=>{
    const dir=expectedDir()
    const v4=join(dir,'desktop-backup.json'), gn=join(dir,'desktop-mobile.gnxfer'), oneTime=join(dir,'desktop-mobile-passphrase.txt')
    try{
      const db=desktopProfile(['backup','shared'])
      const raw=buildFullWorkspaceBackup(db)
      expect(validateBackupPayload(raw).ok).toBe(true)
      expect(raw).toMatchObject({schemaVersion:4,data:{settings:null,feeds:[],r23:{savedSearches:[expect.objectContaining({id:'w5-only-v23'})]}}})
      writeFileSync(v4,JSON.stringify(raw),{encoding:'utf8',flag:'wx'})
      desktopProfile(['migration','shared'])
      const phrase=randomBytes(12).toString('hex')
      const packageFile=await exportDesktopGnxferPackage({passphrase:phrase,settings:{},includeCredentials:false,now:new Date(at)})
      expect(packageFile).toMatchObject({ok:true,includeCredentials:false})
      if(!packageFile.packageText)throw Error('No synthetic migration package returned.')
      writeFileSync(gn,packageFile.packageText,{encoding:'utf8',flag:'wx'})
      writeFileSync(oneTime,phrase,{encoding:'utf8',flag:'wx',mode:0o600})
      const digest=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex')
      expect(lstatSync(v4).size).toBeLessThanOrEqual(1024*1024)
      expect(lstatSync(gn).size).toBeLessThanOrEqual(1024*1024)
      writeFileSync(join(dir,'desktop-fixtures.json'),JSON.stringify({schema:1,desktopSchemaVersion:24,
        desktopBackupSha256:digest(v4),desktopGnxferSha256:digest(gn),
        credentialsIncluded:packageFile.includeCredentials}),{encoding:'utf8',flag:'wx'})
    }catch(e){
      if(existsSync(oneTime))unlinkSync(oneTime)
      throw e
    }finally{closeDatabase()}
  })
}else if(process.env.GLASSNEWS_W5_AVD_FILES_MODE==='verify-return'){
  it('uses the desktop V4 import dialog and real SQLite v23 with the captured AVD export',async()=>{
    const dir=expectedDir()
    fixture.file=join(dir,'mobile-backup.json')
    const st=lstatSync(fixture.file)
    if(!st.isFile()||st.isSymbolicLink()||st.size<5||st.size>512*1024)throw Error('Expected one bounded non-link fixture export.')
    const raw=JSON.parse(readFileSync(fixture.file,'utf8')) as {format?:unknown;schemaVersion?:unknown;data?:{bookmarks?:unknown}}
    const rows=raw.data?.bookmarks
    if(raw.format!=='glassnews-backup' || raw.schemaVersion!==4 || !Array.isArray(rows) || rows.length!==expected.length ||
      !rows.every(r=>r && typeof r==='object' && expected.includes(r.url)) ||
      new Set(rows.map(r=>r.url)).size!==expected.length){
      throw Error('Captured V4 does not contain exactly the authorized synthetic bookmark set.')
    }
    try{
      const db=desktopProfile(['receiver'])
      const read=()=>{
        const record=JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
        return {bookmarks:record.savedArticles.map((r:SavedArticleItem)=>r.url).sort(),reminder:record.reminderLastNotifiedDate,
          desktopOnly:db.prepare('SELECT id FROM saved_searches').get()?.id}
      }
      const before=read()
      fixture.confirmed=false
      expect(await importBackupWithDialog()).toMatchObject({ok:false,canceled:true})
      expect(read()).toEqual(before)
      fixture.confirmed=true
      expect(await importBackupWithDialog()).toMatchObject({ok:true,mobileSubsetRecords:3})
      expect(await importBackupWithDialog()).toMatchObject({ok:true,mobileSubsetRecords:0})
      expect(read()).toEqual({bookmarks:[...expected,makeRow('receiver').url].sort(),reminder:'2026-12-19',desktopOnly:'w5-only-v23'})
      expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
      writeFileSync(join(dir,'desktop-receipt.json'),JSON.stringify({mobileRows:3,replayedNewRows:0,preservedSyntheticReceiver:true,
        cancelledDidNotWrite:true,verifiedDatabaseVersion:24,databaseIntegrity:'ok'}),{encoding:'utf8',flag:'wx'})
    }finally{closeDatabase()}
  })
}else{throw Error('Use prepare or verify-return through the isolated fixture runner.')}
