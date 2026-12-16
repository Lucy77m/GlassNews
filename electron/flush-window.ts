import { ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { mainT } from './i18n-main'
import { readStoredSettings } from './settings-service'

export function flushWindow(win: BrowserWindow | null) {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve()
  const sender = win.webContents
  const id = randomUUID()
  return new Promise<void>((resolve,reject) => {
    const timer = setTimeout(() => finish(false), 8000)
    function finish(ok: boolean) {
      clearTimeout(timer)
      ipcMain.removeListener('storage:flushed', listener)
      if (ok) resolve()
      else reject(Error(mainT('flush.saveFailed', readStoredSettings())))
    }
    function listener(event: IpcMainEvent, key: string, ok: boolean) {
      if (key === id && event.sender === sender) finish(ok)
    }
    ipcMain.on('storage:flushed', listener)
    sender.send('storage:flush', id)
  })
}

export function closeAfterFlush(win: BrowserWindow) {
  let flushed = false
  let saving = false
  win.on('close', event => {
    if (event.defaultPrevented || flushed || win.webContents.isLoadingMainFrame()) return
    event.preventDefault()
    if (saving) return
    saving = true
    void flushWindow(win).then(() => {
      flushed = true
      if (!win.isDestroyed()) win.close()
    }).catch(async () => {
      saving = false
      const { dialog } = await import('electron')
      const current = readStoredSettings()
      dialog.showErrorBox(mainT('flush.dialogTitle', current), mainT('flush.dialogBody', current))
    })
  })
}
