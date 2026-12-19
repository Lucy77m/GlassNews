import { app, dialog, session, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync, unlinkSync, writeFileSync } from 'node:fs'
import { getDatabase } from '../backend/database'
import { recordEvent } from '../backend/health-snapshot'
import { readStoredSettings } from '../settings-service'
import { messages } from './recovery'
import { runtime } from './runtime'
import { storage, reportFault } from './storage-fault'
import { relaunchGlassNews, type RelaunchOptions } from '../relaunch'

export function crashCounter() {
  let times:number[]=[]
  return (now:number)=>{
    times=times.filter(time=>now-time<=300000)
    times.push(now)
    return times.length>=3
  }
}

let mainFaultLoop: ((now: number) => boolean) | undefined
let activeFaultWindow: (() => BrowserWindow | null) | undefined

/** L-01：主进程未捕获异常计入 5 分钟 ≥3 次安全模式断路器，并写入稳定性事件。 */
export function noteMainProcessUncaughtFault(): void {
  logEvent('uncaught-exception', 'error')
  if (!mainFaultLoop) mainFaultLoop = crashCounter()
  if (!mainFaultLoop(Date.now())) return
  const enteredSafeMode = !runtime.safe
  runtime.safe = true
  logEvent('crash-loop', 'error')
  if (enteredSafeMode) {
    try {
      const win = activeFaultWindow?.()
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('stability:changed')
    } catch {
      // A closing window must not turn the safety breaker into a crash.
    }
  }
}

export function logEvent(kind:string,severity='warn') {
  try { recordEvent(getDatabase(),kind,severity) } catch (error) { reportFault(error) }
}

export function startSentinel(dir:string) {
  const path=join(dir,'.session-running')
  const unclean=existsSync(path)
  writeFileSync(path,String(Date.now()))
  return { unclean, close: () => unlinkSync(path), reopen: () => writeFileSync(path, String(Date.now()), { flag: 'wx' }) }
}

let activeSentinel: ReturnType<typeof startSentinel> | undefined

export function clearActiveSentinel(): void | (() => void) {
  const sentinel = activeSentinel
  if (!sentinel) return
  try { sentinel.close() } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  return () => { if (sentinel === activeSentinel) sentinel.reopen() }
}

export function installCrashGuard(
  window: () => BrowserWindow | null,
  quitting: () => boolean,
  restartOptions: Pick<RelaunchOptions, 'flushWindowState' | 'onBeforeQuit' | 'onFailure'> = {},
) {
  const loop=crashCounter()
  mainFaultLoop = loop
  activeFaultWindow = window
  try {
    const sentinel=startSentinel(app.getPath('userData'))
    activeSentinel = sentinel
    runtime.unclean=sentinel.unclean
    if (runtime.unclean) logEvent('unclean-exit')
    app.once('quit', () => {
      try { sentinel.close() } catch { /* The relaunch helper may have cleared it already. */ }
      finally { if (activeSentinel === sentinel) activeSentinel = undefined }
    })
  } catch(error) { reportFault(error) }
  app.on('child-process-gone',(_event,details)=>{
    if (!quitting() && details.reason!=='clean-exit') logEvent('child-gone')
  })
  app.on('render-process-gone',(_event,contents,details)=>{
    if (quitting() || details.reason==='clean-exit' || contents.isDestroyed()) return
    const win=window()
    if (!win || win.isDestroyed() || contents!==win.webContents) {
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
      if (choice === 2 && !relaunchGlassNews({
        ...restartOptions, clearSentinel: clearActiveSentinel, useExitAfterRelaunch: true,
      })) dialog.showErrorBox(t['r24.restart'], t['r24.failed'])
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
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('stability:changed')
    if (storage.fault) {
      // Diagnostics cannot replace the original fault with one from a failed diagnostic write.
      try { recordEvent(getDatabase(), 'io-fault', 'error') } catch { /* Fault reporting remains available without a log. */ }
    }
  }
}

export function observeWindow(win:BrowserWindow) {
  win.webContents.on('unresponsive',()=>logEvent('unresponsive'))
  win.webContents.on('responsive',()=>logEvent('unresponsive','info'))
  win.webContents.once('did-finish-load',()=>{runtime.startupMs ??=Math.round(process.uptime()*1000)})
}
