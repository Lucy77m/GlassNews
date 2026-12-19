import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { saveMobileBackgroundSyncConfig } from '@/mobile/engine/automation-rules-service'
import { createMobileBgSyncBridge } from '@/mobile/native/bg-sync-bridge'

describe('Android schedule rejection is not a saved schedule', () => {
  it('distinguishes native rejection from a preview-only local save', async () => {
    const repo=new InMemoryMobileRepository()
    await repo.init()
    const bridge=createMobileBgSyncBridge({isNative:true,plugin:{
      saveConfig:async()=>{throw Error('synthetic scheduler refusal')},
      consumeInbox:async()=>({itemsJson:''}),ensureNotificationPermission:async()=>({granted:false}),
    }})
    expect(await saveMobileBackgroundSyncConfig(repo,{bridge})).toMatchObject({ok:false,uploaded:false})
    expect(await saveMobileBackgroundSyncConfig(repo,{bridge:createMobileBgSyncBridge({isNative:false})})).toMatchObject({ok:true,uploaded:false})
    expect(readFileSync('src/mobile/views/MobileBackgroundSyncCard.tsx','utf8')).toMatch(/!res\.ok \? t\('mobile\.a4\.settings\.bgScheduleRejected'\)/)
  })
  it('connects scheduler result, cancellation, deadline and both side effects to the native lifecycle policy', () => {
    const base='android/app/src/main/java/com/glassnews/app/mobile/'
    const plugin=readFileSync(base+'GlassNewsBgSyncPlugin.java','utf8')
    const service=readFileSync(base+'GlassNewsBgSyncJobService.java','utf8')
    expect(plugin).toMatch(/if \(!GlassNewsBgSyncJobService\.scheduleOrCancel\(context, config\)\)/)
    expect(plugin).toMatch(/file\.failWrite\(out\)/)
    expect(service).toMatch(/scheduler\.schedule\(builder\.build\(\)\) == android\.app\.job\.JobScheduler\.RESULT_SUCCESS/)
    expect(service).toMatch(/onStopJob\(JobParameters params\) \{ stopActive\(\)/)
    expect(service).toMatch(/run\.effect\(\(\) -> new GlassNewsBackgroundInbox/)
    expect(service).toMatch(/run\.effect\(\(\) -> maybeNotify/)
    expect(service).toMatch(/run\.timeout\(READ_TIMEOUT_MS\)/)
  })
})
