import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { exportMobileBackupV4, importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { exportMobileGnxferPackage, importMobileGnxferPackage } from '@/mobile/engine/lan-transfer-client-service'
import { toggleBookmark, toggleTopicTracking } from '@/mobile/engine/library-service'

describe('S15 stale backups have no manual add intent',()=>{
  for (const shape of ['v4','gnxfer'] as const) it('does not bring locally deleted saved items back through '+shape,async()=>{
    const repo=new InMemoryMobileRepository();await repo.init()
    const item={itemKey:'desktop-opaque-id',url:'https://example.org/kept-deleted',title:'Fixture',platform:'rss'}
    await toggleBookmark(repo,item);await toggleTopicTracking(repo,'topic-1','Fixture')
    const pass='test-fixture-migration',old=shape==='v4'?JSON.stringify(await exportMobileBackupV4(repo)):(await exportMobileGnxferPackage(repo,{passphrase:pass})).packageText!
    await toggleBookmark(repo,item);await toggleTopicTracking(repo,'topic-1','Fixture')
    const summary=shape==='v4'?await importMobileBackupV4(repo,old):await importMobileGnxferPackage(repo,old,pass)
    expect(summary).toMatchObject({ok:true,importedBookmarks:0})
    expect(await repo.listBookmarks()).toEqual([]);expect(await repo.listTopicTrackings()).toEqual([])
    expect(await repo.listTombstones()).toHaveLength(2)
    if(shape==='v4')expect(summary).toMatchObject({skippedDeletedRecords:2,skippedInvalidRecords:0})
  })
})
