import { readFileSync, rmSync } from 'node:fs'
import { afterAll, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ root: '' }))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  state.root = mkdtempSync(join(tmpdir(), 'gn-r27-main-fault-'))
  class FakeApp extends EventEmitter {
    getPath() { return state.root }
  }
  return {
    app: new FakeApp(),
    session: { fromPartition: () => ({}) },
    dialog: { showMessageBoxSync: () => 0, showErrorBox: () => {} },
    Notification: class { static isSupported() { return false } },
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: { isEncryptionAvailable: () => false },
  }
})

const { handleMainProcessUncaughtException, initMainLogger } = await import('../../electron/logger')
const { installCrashGuard } = await import('../../electron/stability/crash-guard')
const { runtime } = await import('../../electron/stability/runtime')
const { closeDatabase, getDatabase } = await import('../../electron/backend/database')

afterAll(() => {
  closeDatabase()
  rmSync(state.root, { recursive: true, force: true })
})

describe('R27 W2 · L-01 未捕获异常纳入安全模式断路器', () => {
  it('3 次未捕获异常进入安全模式，写入 stability_events 并保留主进程日志', () => {
    runtime.safe = false
    installCrashGuard(() => null, () => false)
    const logger = initMainLogger()
    handleMainProcessUncaughtException(new Error('synthetic main fault 1'))
    handleMainProcessUncaughtException(new Error('synthetic main fault 2'))
    expect(runtime.safe).toBe(false)
    handleMainProcessUncaughtException(new Error('synthetic main fault 3'))
    expect(runtime.safe).toBe(true)
    const db = getDatabase()
    const uncaught = db.prepare("SELECT COUNT(*) AS n FROM stability_events WHERE kind = 'uncaught-exception'").get() as { n?: number }
    const loops = db.prepare("SELECT COUNT(*) AS n FROM stability_events WHERE kind = 'crash-loop'").get() as { n?: number }
    expect(Number(uncaught.n)).toBe(3)
    expect(Number(loops.n)).toBe(1)
    expect(readFileSync(logger.logFilePath, 'utf8')).toContain('uncaughtException')
  })
})
