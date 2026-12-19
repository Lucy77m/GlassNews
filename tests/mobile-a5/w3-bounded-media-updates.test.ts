import { afterEach, describe, expect, it, vi } from 'vitest'
import { MobileAudioController, type MobileAudioPlayerAdapter } from '@/mobile/engine/audio-controller'
import { type MobileMediaServiceBridge, type MobileMediaPlaybackState } from '@/mobile/native/media-service-bridge'
import type { MobileTtsBridge } from '@/mobile/native/tts-bridge'

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})
describe('podcast UI ticks do not flood native notifications or reinstall browser handlers',()=>{
  it('publishes every local position to UI, but rate-limits native service while making transport immediate',async()=>{
    vi.useFakeTimers();vi.setSystemTime(10_000)
    const handlers=new Map<string,()=>void>()
    const player:MobileAudioPlayerAdapter={src:'',duration:100,currentTime:0,playbackRate:1,play:async()=>{},pause(){},addEventListener:(x,f)=>{handlers.set(x,f)},removeEventListener:(x)=>{handlers.delete(x)}}
    const updateState=vi.fn(async(_state:MobileMediaPlaybackState)=>{}), stop=vi.fn(async()=>{})
    const native:MobileMediaServiceBridge={backend:'android-media',updateState,stop,subscribe:()=>()=>{}}
    const tts:MobileTtsBridge={backend:'unavailable',isAvailable:async()=>false,stop:async()=>{},speak:async()=>({utteranceId:'unused'}),subscribe:()=>()=>{}}
    const setActionHandler=vi.fn(),setPositionState=vi.fn(),meta=vi.fn()
    const ms={setActionHandler,setPositionState,playbackState:'none',metadata:null}
    vi.stubGlobal('navigator',{mediaSession:ms});vi.stubGlobal('MediaMetadata',class{constructor(){meta()}})
    const ctl=new MobileAudioController({mediaBridge:native,ttsBridge:tts,createAudioElement:()=>player})
    const ui=vi.fn();ctl.subscribe(ui)
    await ctl.startPodcast({title:'Synthetic episode',audioUrl:'https://example.com/show.mp3',audioMime:'audio/mpeg',audioDurationSec:100})
    const initHandlers=setActionHandler.mock.calls.length
    expect(initHandlers).toBeGreaterThan(0)
    for(let i=1;i<=19;i++){vi.setSystemTime(10_000+i*250);player.currentTime=i/4;handlers.get('timeupdate')!()}
    expect(ctl.getState().positionSec).toBe(4.75)
    expect(ui.mock.calls.length).toBeGreaterThanOrEqual(20)
    expect(updateState).toHaveBeenCalledTimes(1)
    vi.setSystemTime(15_000);player.currentTime=5;handlers.get('timeupdate')!()
    expect(updateState).toHaveBeenCalledTimes(2)
    await ctl.seekTo(40);expect(updateState.mock.lastCall![0]).toMatchObject({positionSec:40})
    await ctl.pause();expect(updateState.mock.lastCall![0].playing).toBe(false)
    await ctl.resume();expect(updateState.mock.lastCall![0].playing).toBe(true)
    await ctl.setRate(1.5);expect(updateState.mock.lastCall![0].rate).toBe(1.5)
    expect(setActionHandler).toHaveBeenCalledTimes(initHandlers);expect(meta).toHaveBeenCalledTimes(1)
    ctl.dispose()
  })
})
