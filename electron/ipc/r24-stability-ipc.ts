import { app, dialog, ipcMain } from 'electron'
import { closeDatabase, getDatabase, getDatabasePath } from '../backend/database'
import { getHealthSummary, recordEvent } from '../backend/health-snapshot'
import { previewRetention, retentionDays } from '../backend/retention-preview'
import { pruneExpiredData } from '../backend/storage-maintenance'
import { listSnapshots, restoreSnapshot } from '../db-snapshot'
import { runtime } from '../stability/runtime'
import { flushWindow } from '../flush-window'
import { storage, reportFault } from '../stability/storage-fault'
import { confirmRestore, messages, markRecovery } from '../stability/recovery'
import type { MainIpcContext } from './types'

export function registerStability(ctx:MainIpcContext) {
  ipcMain.on('stability:state',event=>{
    event.returnValue={safe:runtime.safe,unclean:runtime.unclean,suspended:runtime.suspended,fault:storage.fault}
  })
  const sample=()=>getHealthSummary(getDatabase(),getDatabasePath(),runtime.startupMs,runtime.lastSyncMs)
  const timer=setInterval(()=>{
    if (!runtime.safe && !ctx.isQuitting && !storage.fault) {
      try {sample()} catch (error) {reportFault(error)}
    }
  },900000)
  app.once('will-quit',()=>clearInterval(timer))
  ipcMain.handle('stability:get-health',sample)
  ipcMain.handle('stability:preview-retention',(_,days)=>previewRetention(days))
  ipcMain.handle('stability:run-retention',(event,days)=>{
    if (event.sender!==ctx.mainWindow?.webContents || runtime.safe || ctx.backupRestoreInFlight) return false
    const t=messages()
    const {rows}=previewRetention(days)
    const detail=Object.entries(rows).filter(([,n])=>n).map(([label,n])=>t[`r24.${label}` as keyof typeof t]+' '+n).join('\n')
    if (!detail || dialog.showMessageBoxSync({message:t['r24.clean'],detail,
      buttons:[t['r24.cancel'],t['r24.clean']],defaultId:0,cancelId:0})!==1) return false
    pruneExpiredData(retentionDays(days))
    recordEvent(getDatabase(),'retention-run')
    return true
  })
  ipcMain.handle('stability:list-snapshots',()=>listSnapshots(getDatabasePath()))
  ipcMain.handle('stability:restore-snapshot',async (event,name)=>{
    const file=getDatabasePath()
    if (event.sender!==ctx.mainWindow?.webContents || ctx.backgroundSyncInFlight || ctx.backupRestoreInFlight ||
      !listSnapshots(file).includes(name) || !confirmRestore(name)) return false
    ctx.backupRestoreInFlight=true
    try {
      await flushWindow(ctx.mainWindow)
      closeDatabase()
      restoreSnapshot(file,name)
      markRecovery(file,'snapshot-restored')
      app.relaunch()
      app.exit(0)
      return true
    } finally { ctx.backupRestoreInFlight=false }
  })
  ipcMain.handle('stability:enter-normal-mode',event=>{
    if (event.sender===ctx.mainWindow?.webContents && !ctx.backupRestoreInFlight) {
      app.relaunch()
      app.quit()
    }
  })
}
