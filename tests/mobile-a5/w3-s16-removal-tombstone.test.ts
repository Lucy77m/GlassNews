import { describe,expect,it } from 'vitest'
import { toggleBookmark,toggleTopicTracking } from '@/mobile/engine/library-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

describe('A5 S16 deleting a bookmark or tracking and its sync tombstone are one write',()=>{
  for(const kind of ['bookmark','tracking'] as const) it(`keeps the ${kind} if recording its deletion fails`,async()=>{
    class Fails extends InMemoryMobileRepository { reject=true;override async recordTombstone(...args:Parameters<InMemoryMobileRepository['recordTombstone']>){
      if(this.reject)throw Error('fixture storage interruption');await super.recordTombstone(...args)
    } }
    const r=new Fails(); await r.init()
    const url='https://example.org/story';const toggle=()=>kind==='bookmark'?toggleBookmark(r,{itemKey:url,url,title:'One',platform:'rss'}):toggleTopicTracking(r,'t','One')
    const list=()=>kind==='bookmark'?r.listBookmarks():r.listTopicTrackings()
    await toggle(); await expect(toggle()).rejects.toThrow();expect(await list()).toHaveLength(1);expect(await r.listTombstones()).toHaveLength(0)
    r.reject=false;await toggle();expect(await list()).toHaveLength(0);expect(await r.listTombstones()).toHaveLength(1)
  })
})
