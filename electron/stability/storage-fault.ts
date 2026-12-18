import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { closeSync, fsyncSync, openSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

const codes: Record<number,string> = {5:'SQLITE_BUSY',6:'SQLITE_LOCKED',8:'SQLITE_READONLY',13:'SQLITE_FULL'}
export function classifyFault(error: unknown) {
  const e = error as {errcode?:number; code?:string; message?:string}
  return codes[Number(e?.errcode)&255] ?? /\b(ENOSPC|EACCES|EROFS|SQLITE_BUSY|SQLITE_LOCKED|SQLITE_FULL|SQLITE_READONLY)\b/.exec(e?.code+' '+e?.message)?.[1]
}

export const storage = {fault:'', notify:()=>{}}
let faultEpoch = 0

function notifyStorage(): void {
  try { storage.notify() } catch { /* The renderer may be closing. Keep the storage outcome authoritative. */ }
}

export function reportFault(error: unknown) {
  const fault = classifyFault(error)
  if (fault) {
    faultEpoch += 1
    if (storage.fault !== fault) {
      storage.fault = fault
      notifyStorage()
    }
  }
  return fault
}

export function clearFault(): void {
  if (!storage.fault) return
  storage.fault = ''
  faultEpoch += 1
  notifyStorage()
}

function probeDiskWrite(databasePath: string, pageSize: number): void {
  const probe = join(dirname(databasePath), '.glassnews-r25-probe-' + randomUUID() + '.tmp')
  const fd = openSync(probe, 'wx', 0o600)
  try {
    writeFileSync(fd, randomBytes(pageSize))
    fsyncSync(fd)
  } finally {
    try { closeSync(fd) } finally { unlinkSync(probe) }
  }
}

export function probeStorageWritable(db: DatabaseSync, databasePath?: string): boolean {
  if (!storage.fault) return true
  let began = false
  try {
    db.exec('BEGIN IMMEDIATE')
    began = true
    db.prepare('INSERT INTO schema_meta(key,value) VALUES (?,?)').run('r25-probe-' + randomUUID(), 'transient')
    // A rolled-back SQL write can stay in memory. Also prove one page can
    // reach disk on the same filesystem when checking the real file database.
    if (databasePath && databasePath !== ':memory:') {
      const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size ?? 4096)
      probeDiskWrite(databasePath, pageSize)
    }
    db.exec('ROLLBACK')
    began = false
  } catch (error) {
    if (began) {
      try { db.exec('ROLLBACK') } catch (rollbackError) { reportFault(rollbackError) }
    }
    reportFault(error)
    return false
  }
  clearFault()
  return true
}

async function attemptWrite<T>(write:()=>T): Promise<Awaited<T>> {
  const epochAtStart = faultEpoch
  const result = await write()
  // Validation/no-op failures and older in-flight writes must not hide a newer fault.
  const failed = result === false || result === null ||
    (typeof result === 'object' && 'ok' in result && result.ok === false)
  if (!failed && epochAtStart === faultEpoch) clearFault()
  return result
}

export async function assetWrite<T>(write:()=>T) {
  try { return await attemptWrite(write) } catch (error) {
    if (!reportFault(error)) throw error
    await new Promise(resolve=>setTimeout(resolve,150))
    try { return await attemptWrite(write) } catch (retry) {
      reportFault(retry)
      notifyStorage()
      throw retry
    }
  }
}

export function handleAsset<T extends unknown[]>(ipc: IpcMain,channel: string,handler:(event:IpcMainInvokeEvent,...args:T)=>unknown) {
  ipc.handle(channel,(event,...args)=>assetWrite(()=>handler(event,...args as T)))
}
