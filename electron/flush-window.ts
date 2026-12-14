import { ipcMain, type BrowserWindow, type IpcMainEvent } from 'electron'
import { randomUUID } from 'node:crypto'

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
      else reject(Error('保存失败，请重试后再退出或恢复'))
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
      dialog.showErrorBox('无法保存工作台', '请检查存储空间，重试保存后再退出。')
    })
  })
}
