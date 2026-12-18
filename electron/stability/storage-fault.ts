import type { IpcMain, IpcMainInvokeEvent } from 'electron'

const codes: Record<number,string> = {5:'SQLITE_BUSY',6:'SQLITE_LOCKED',8:'SQLITE_READONLY',13:'SQLITE_FULL'}
export function classifyFault(error: unknown) {
  const e = error as {errcode?:number; code?:string; message?:string}
  return codes[Number(e?.errcode)&255] ?? /\b(ENOSPC|EACCES|EROFS|SQLITE_BUSY|SQLITE_LOCKED|SQLITE_FULL|SQLITE_READONLY)\b/.exec(e?.code+' '+e?.message)?.[1]
}

export const storage = {fault:'', notify:()=>{}}
export function reportFault(error: unknown) {
  const fault = classifyFault(error)
  if (fault && storage.fault !== fault) {
    storage.fault = fault
    storage.notify()
  }
  return fault
}

export async function assetWrite<T>(write:()=>T) {
  try { return await write() } catch (error) {
    if (!reportFault(error)) throw error
    await new Promise(resolve=>setTimeout(resolve,150))
    try { return await write() } catch (retry) {
      reportFault(retry)
      storage.notify()
      throw retry
    }
  }
}

export function handleAsset<T extends unknown[]>(ipc: IpcMain,channel: string,handler:(event:IpcMainInvokeEvent,...args:T)=>unknown) {
  ipc.handle(channel,(event,...args)=>assetWrite(()=>handler(event,...args as T)))
}
