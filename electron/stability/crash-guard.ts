import { app, dialog, session, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { getDatabase } from '../backend/database'
import { recordEvent } from '../backend/health-snapshot'
import { readStoredSettings } from '../settings-service'
import { messages } from './recovery'
import { runtime } from './runtime'
import { storage, reportFault } from './storage-fault'

export function crashCounter() {
  let times:number[]=[]
  return (now:number)=>{
    times=times.filter(time=>now-time<=300000)
    times.push(now)
    return times.length>=3
  }
}

export function logEvent(kind:string,severity='warn') {
  try { recordEvent(getDatabase(),kind,severity) } catch (error) { reportFault(error) }
}

export function startSentinel(dir:string) {
  const path=join(dir,'.session-running')
  const unclean=existsSync(path)
  writeFileSync(path,String(Date.now()))
  return {unclean,close:()=>unlinkSync(path)}
}

export function installCrashGuard(window:()=>BrowserWindow|null,quitting:()=>boolean) {
  const loop=crashCounter()
  try {
    const sentinel=startSentinel(app.getPath('userData'))
    runtime.unclean=sentinel.unclean
    if (runtime.unclean) logEvent('unclean-exit')
    app.once('quit',()=>{ try {sentinel.close()} catch { /* preserve sentinel */ } })
  } catch(error) { reportFault(error) }
  app.on('child-process-gone',(_event,details)=>{
    if (!quitting() && details.reason!=='clean-exit') logEvent('child-gone')
  })
  app.on('render-process-gone',(_event,contents,details)=>{
    if (quitting() || details.reason==='clean-exit' || contents.isDestroyed()) return
    const win=window()
    if (!win || contents!==win.webContents) {
      if (contents.session===session.fromPartition('persist:reader-web')) logEvent('reader-view-crash')
      return
    }
    logEvent('renderer-gone','error')
    const settings=readStoredSettings() as {stability?:{crashRecovery?:boolean}}|null
    if (settings?.stability?.crashRecovery===false || runtime.safe) {
      const t=messages()
      const choice=dialog.showMessageBoxSync(win,{type:'warning',message:t['r24.failed'],
        buttons:[t['r24.cancel'],t['r24.retry'],t['r24.restart']],cancelId:0,defaultId:1})
      if (choice===1) contents.reload()
      if (choice===2) {app.relaunch();app.exit(0)}
      return
    }
    if (loop(Date.now())) {
      runtime.safe=true
      logEvent('crash-loop','error')
    }
    contents.reload()
  })
  storage.notify=()=>{
    const win=window()
    if (win && !win.isDestroyed()) win.webContents.send('stability:changed')
    logEvent('io-fault','error')
  }
}

export function observeWindow(win:BrowserWindow) {
  win.webContents.on('unresponsive',()=>logEvent('unresponsive'))
  win.webContents.on('responsive',()=>logEvent('unresponsive','info'))
  win.webContents.once('did-finish-load',()=>{runtime.startupMs ??=Math.round(process.uptime()*1000)})
}
