import { app, net, powerMonitor, type BrowserWindow } from 'electron'
import { getDatabase } from '../backend/database'
import { paused, runtime } from './runtime'
import { logEvent } from './crash-guard'
import { readStoredSettings } from '../settings-service'

export function stale(last:number,now:number) { return now-last>900000 }

export function notifyStabilityChanged(getWindow: () => BrowserWindow | null): void {
  const win = getWindow()
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('stability:changed')
}

export function monitorPower(window:()=>BrowserWindow|null,refresh:()=>Promise<void>) {
  let timer:ReturnType<typeof setTimeout>|undefined
  const schedule=(network:boolean)=>{
    if (timer || paused()) return
    timer=setTimeout(()=>{
      timer=undefined
      const config=readStoredSettings() as {sources?:{refreshIntervalMin?:number}}|null
      if (paused() || config?.sources?.refreshIntervalMin===0) return
      if (network || stale(runtime.lastSync,Date.now())) {
        logEvent('resume-catchup','info')
        void refresh()
      }
    },1500+Math.random()*7000)
  }
  powerMonitor.on('suspend',()=>{
    runtime.suspended=true
    clearTimeout(timer)
    timer=undefined
    notifyStabilityChanged(window)
  })
  powerMonitor.on('resume',()=>{
    runtime.suspended=false
    notifyStabilityChanged(window)
    schedule(false)
  })
  const row = getDatabase().prepare(`SELECT MAX(last_success_at) AS last FROM (
    SELECT last_success_at FROM source_adapters_state UNION ALL SELECT last_success_at FROM feeds
  )`).get()
  runtime.lastSync = Date.parse(String(row?.last)) || 0
  runtime.offline=!net.isOnline()
  const poll=setInterval(()=>{
    const offline=!net.isOnline()
    if (offline===runtime.offline) return
    runtime.offline=offline
    if (!offline) schedule(true)
  },5000)
  app.once('will-quit',()=>{clearInterval(poll);clearTimeout(timer)})
}
