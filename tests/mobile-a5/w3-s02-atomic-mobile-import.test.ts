import { describe, it, expect } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { SQLiteDBConnection } from '@capacitor-community/sqlite'
import { CapacitorSqliteMobileRepository, IndexedDbMobileRepository, InMemoryMobileRepository, MOBILE_SCHEMA_V1_STATEMENTS } from '@/mobile/storage'
import { importMobileBackupV4 } from '@/mobile/engine/interop-service'

const at='2026-04-02T11:00:00.000Z'
const backup=JSON.stringify({ format: 'glassnews-backup', schemaVersion: 4, data: {
  settings: { locale: 'en-US' }, feeds: [{ id: 'new', title: 'New', url: 'https://example.org/feed' }],
  bookmarks: [{ id: 'b', url: 'https://example.org/one', title: 'One', created_at: at }],
} })

describe('A5 S02 all selected mobile backup writes commit together', () => {
  it('does not leave new settings or feeds behind when a later write is rejected', async () => {
    class Rejected extends InMemoryMobileRepository { async upsertBookmark(): Promise<void> { throw new Error('fixture rejection') } }
    const r = new Rejected(); await r.init(); await r.saveSettings({ locale: 'ja-JP' })
    await r.upsertFeed({ id:'old',title:'old',url:'https://example.org/old',category:'rss',enabled:1,last_error:null,last_synced_at:null,created_at:at })
    expect(await importMobileBackupV4(r, backup)).toMatchObject({ ok:false, importedFeeds:0 })
    expect((await r.getSettings()).locale).toBe('ja-JP')
    expect((await r.listFeeds()).map(f=>f.id)).toEqual(['old'])
  })

  it('sends a single transactional native batch; an actual SQLite constraint failure rolls back earlier rows', async () => {
    const db = new DatabaseSync(':memory:')
    const batches: boolean[]=[]
    type Stmt={statement:string;values?: (string|number|null)[]}
    try {
      for(const sql of MOBILE_SCHEMA_V1_STATEMENTS) db.exec(sql)
      db.exec("CREATE TRIGGER fail_one BEFORE INSERT ON bookmarks BEGIN SELECT RAISE(ABORT,'fixture rejection'); END;")
      const adapter={
        query:async(s:string,v:(string|number|null)[]=[])=>({values:db.prepare(s).all(...v)}),
        run:async(s:string,v:(string|number|null)[]=[])=>db.prepare(s).run(...v),
        executeSet:async(set:Stmt[],transaction:boolean)=>{
          batches.push(transaction); if (!transaction) throw Error('expected a transaction')
          db.exec('BEGIN');try {for(const s of set) db.prepare(s.statement).run(...s.values??[]);db.exec('COMMIT')} catch(e) {db.exec('ROLLBACK');throw e}
        },
      } as unknown as SQLiteDBConnection
      const r=new CapacitorSqliteMobileRepository(adapter)
      await r.saveSettings({locale:'ja-JP'})
      // The fixture's own edit atomically persists its settings and private version;
      // measure exactly the independent restore transaction from this point.
      expect(batches).toEqual([true])
      expect((await r.getSettings()).locale).toBe('ja-JP')
      expect(JSON.parse(await r.getKv('mobile_sync_settings_revision') ?? '{}').updatedAt).toMatch(/^\d{4}-/)
      batches.length=0
      expect(await importMobileBackupV4(r,backup)).toMatchObject({ok:false,importedFeeds:0})
      expect(batches).toEqual([true]);expect((await r.getSettings()).locale).toBe('ja-JP');expect(await r.listFeeds()).toHaveLength(0)
      db.exec('DROP TRIGGER fail_one')
      expect(await importMobileBackupV4(r,backup)).toMatchObject({ok:true,importedFeeds:1,importedBookmarks:1})
      expect(batches).toEqual([true,true]);expect((await r.getSettings()).locale).toBe('en-US');expect(await r.listBookmarks()).toHaveLength(1)
    }finally{db.close()}
  })

  it('requests one IndexedDB write transaction spanning both stores, and aborts that same transaction if enqueueing fails', async () => {
    const rows = new Map<string, unknown[]>(); const txRequests: string[][]=[]; const aborted: string[][]=[]
    let reject=true
    const idb = { transaction(stores: string|string[], mode: string) {
      const names=Array.isArray(stores)?stores:[stores], pending: Array<[string,unknown]>=[]
      let stopped=false
      const tx={oncomplete:()=>{},onabort:()=>{},onerror:()=>{}, abort(){stopped=true;aborted.push(names);queueMicrotask(()=>tx.onabort())},
        objectStore(name:string){return {put(v:unknown){if(name==='bookmarks'&&reject) throw Error('fixture put');pending.push([name,v])},
          get(k:string){const req={result:(rows.get(name)??[]).find(r=>(r as {key?:string}).key===k),onsuccess:()=>{}};queueMicrotask(()=>req.onsuccess());return req},
          getAll(){const req={result: [] as unknown[],onsuccess:()=>{}};queueMicrotask(()=>req.onsuccess());return req} }} }
      if(mode==='readwrite') {txRequests.push(names);queueMicrotask(()=>{if(stopped)return;for(const [k,v] of pending)rows.set(k,[...rows.get(k)??[],v]);tx.oncomplete()})}
      return tx
    } }
    const r=Object.assign(new IndexedDbMobileRepository(),{db:idb}) as unknown as IndexedDbMobileRepository
    const raw=JSON.parse(backup); delete raw.data.settings
    expect(await importMobileBackupV4(r,JSON.stringify(raw))).toMatchObject({ok:false})
    expect(txRequests).toEqual([['feeds','bookmarks']]);expect(aborted).toEqual([['feeds','bookmarks']]);expect(rows.size).toBe(0)
    reject=false
    expect(await importMobileBackupV4(r,JSON.stringify(raw))).toMatchObject({ok:true,importedFeeds:1,importedBookmarks:1})
    expect(rows.get('feeds')).toHaveLength(1);expect(rows.get('bookmarks')).toHaveLength(1)
  })
})
