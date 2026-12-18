import { afterEach,beforeEach,expect,test,vi } from 'vitest'
import { mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync,mkdirSync,readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDatabase,getDatabase,getDatabasePath } from '../electron/backend/database'
import { prepareDatabase } from '../electron/stability/recovery'
import { listSnapshots } from '../electron/db-snapshot'
import { monitorPower } from '../electron/stability/power-network'
import { runtime } from '../electron/stability/runtime'
import { EventEmitter } from 'node:events'

const mocks=vi.hoisted(()=>({root:'',choice:vi.fn(),online:true}))
vi.mock('electron',async()=>{
  const {EventEmitter}=await import('node:events')
  return {
    app:Object.assign(new EventEmitter(),{getPath:()=>mocks.root,getLocale:()=> 'en-US'}),
    powerMonitor:new EventEmitter(),net:{isOnline:()=>mocks.online},
    dialog:{showMessageBoxSync:mocks.choice,showErrorBox:vi.fn(),showOpenDialogSync:()=>[mocks.root]},
    safeStorage:{isEncryptionAvailable:()=>false},
  }
})
import { app,powerMonitor } from 'electron'

beforeEach(()=>{
  mocks.root=mkdtempSync(join(tmpdir(),'gn-stability-'))
  mocks.choice.mockReset().mockReturnValue(0)
})
afterEach(()=>{
  closeDatabase()
  rmSync(mocks.root,{recursive:true,force:true})
  vi.useRealTimers()
})

test('a real v22 file is copied before startup migration and busy timeout is enabled',()=>{
  const db=getDatabase()
  db.exec("UPDATE schema_meta SET value='22' WHERE key='version'; DROP TABLE stability_events; DROP TABLE health_snapshots")
  closeDatabase()
  expect(prepareDatabase()).toBe(true)
  expect(listSnapshots(getDatabasePath())).toHaveLength(1)
  expect(getDatabase().prepare('PRAGMA busy_timeout').get()?.timeout).toBe(5000)
  expect(getDatabase().prepare('SELECT kind FROM stability_events').get()?.kind).toBe('snapshot-created')
})

test.each([0,1])('broken database, no automatic backup, read-only cancel or export %i',choice=>{
  writeFileSync(getDatabasePath(),'damaged-sample')
  mocks.choice.mockReturnValueOnce(choice)
  expect(prepareDatabase()).toBe(false)
  expect(mocks.choice.mock.calls[0]?.[0].buttons).toHaveLength(2)
  expect(readFileSync(getDatabasePath(),'utf8')).toBe('damaged-sample')
  expect(existsSync(join(mocks.root,'db-snapshots'))).toBe(false)
})

test('cancel the second confirmation without touching the original',()=>{
  writeFileSync(getDatabasePath(),'damaged-sample')
  const dir=join(mocks.root,'auto-backups')
  mkdirSync(dir)
  writeFileSync(join(dir,'glassnews-auto-2026.json'),'{}')
  mocks.choice.mockReturnValueOnce(2).mockReturnValueOnce(0)
  expect(prepareDatabase()).toBe(false)
  expect(mocks.choice).toHaveBeenCalledTimes(2)
  expect(readFileSync(getDatabasePath(),'utf8')).toBe('damaged-sample')
  expect(existsSync(join(mocks.root,'db-snapshots'))).toBe(false)
})

test('successful restore from a corrupt database continues startup and preserves the original bytes',async()=>{
  const { buildFullWorkspaceBackup } = await import('../electron/backup-export')
  const backup=buildFullWorkspaceBackup(getDatabase())
  closeDatabase()
  const dir=join(mocks.root,'auto-backups')
  mkdirSync(dir)
  writeFileSync(join(dir,'glassnews-auto-2026.json'),JSON.stringify(backup))
  writeFileSync(getDatabasePath(),'damaged-sample')
  mocks.choice.mockReturnValueOnce(2).mockReturnValueOnce(1)
  expect(prepareDatabase()).toBe(true)
  expect(mocks.choice).toHaveBeenCalledTimes(2)
  expect(getDatabase().prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('23')
  const copies=listSnapshots(getDatabasePath())
  expect(copies).toHaveLength(0)
  const preserved=readdirSync(join(mocks.root,'db-snapshots'))
  expect(preserved.some(name=>name.startsWith('before-restore-'))).toBe(true)
  const folder=preserved.find(name=>name.startsWith('before-restore-'))!
  expect(readFileSync(join(mocks.root,'db-snapshots',folder,'glassnews.db'),'utf8')).toBe('damaged-sample')
})

test('sleep pauses, stale resume coalesces and a network transition schedules only one retry',()=>{
  vi.useFakeTimers()
  const sync=vi.fn(async()=>{})
  const send=vi.fn()
  monitorPower(()=>({isDestroyed:()=>false, webContents:{send, isDestroyed:()=>false}} as unknown as Electron.BrowserWindow),sync)
  const power=powerMonitor as unknown as EventEmitter
  try {
    runtime.lastSync=Date.now()
    power.emit('suspend')
    expect(runtime.suspended).toBe(true)
    expect(send).toHaveBeenCalledWith('stability:changed')
    power.emit('resume')
    vi.advanceTimersByTime(10000)
    expect(sync).not.toHaveBeenCalled()
    power.emit('suspend')
    vi.advanceTimersByTime(901000)
    power.emit('resume')
    power.emit('resume')
    vi.advanceTimersByTime(10000)
    expect(sync).toHaveBeenCalledTimes(1)
    mocks.online=false
    vi.advanceTimersByTime(5000)
    expect(runtime.offline).toBe(true)
    mocks.online=true
    vi.advanceTimersByTime(30000)
    expect(sync).toHaveBeenCalledTimes(2)
  } finally {
    ;(app as unknown as EventEmitter).emit('will-quit')
    power.removeAllListeners()
  }
})
