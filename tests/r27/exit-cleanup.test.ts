import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  app: null as null | { emit: (event: string, ...args: unknown[]) => boolean },
  quitCalls: 0,
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class FakeApp extends EventEmitter {
    quit() { state.quitCalls += 1 }
    getPath() { return '' }
  }
  const app = new FakeApp()
  state.app = app
  return {
    app,
    session: { fromPartition: () => ({}) },
    nativeTheme: { shouldUseDarkColors: false },
    safeStorage: { isEncryptionAvailable: () => false },
    Notification: class { static isSupported() { return false } },
  }
})

const { installGracefulQuit } = await import('../../electron/graceful-quit')
const { registerShutdownTask, resetShutdownTasksForTests, runShutdownTasks } = await import('../../electron/shutdown')
const { activeExportWindowCount, destroyActiveExportWindows, registerExportWindow } = await import('../../electron/backend/export-window-registry')

afterEach(() => {
  resetShutdownTasksForTests()
  state.quitCalls = 0
})

describe('R27 W2 · C-08 退出清理与离屏窗口取消', () => {
  it('before-quit 先等待异步清理任务完成再继续 app.quit()', async () => {
    let release!: () => void
    let cleanupFinished = false
    registerShutdownTask(async () => {
      await new Promise<void>((resolve) => { release = resolve })
      cleanupFinished = true
    })
    installGracefulQuit(() => {})
    const firstEvent = { prevented: false, preventDefault() { this.prevented = true } }
    state.app!.emit('before-quit', firstEvent)
    expect(firstEvent.prevented).toBe(true)
    expect(state.quitCalls).toBe(0)
    release()
    await vi.waitFor(() => expect(state.quitCalls).toBe(1))
    expect(cleanupFinished).toBe(true)
    const secondEvent = { prevented: false, preventDefault() { this.prevented = true } }
    state.app!.emit('before-quit', secondEvent)
    expect(secondEvent.prevented).toBe(false)
  })

  it('离屏导出窗口登记后在退出清理时统一销毁', () => {
    const destroyed: string[] = []
    registerExportWindow({ destroy: () => { destroyed.push('a') }, isDestroyed: () => false })
    registerExportWindow({ destroy: () => { destroyed.push('b') }, isDestroyed: () => false })
    registerExportWindow({ destroy: () => { destroyed.push('c') }, isDestroyed: () => true })
    expect(activeExportWindowCount()).toBe(3)
    destroyActiveExportWindows()
    expect(destroyed).toEqual(['a', 'b'])
    expect(activeExportWindowCount()).toBe(0)
  })

  it('清理任务重复执行不会重复调用已登记任务', async () => {
    const calls: number[] = []
    registerShutdownTask(() => { calls.push(1) })
    await runShutdownTasks()
    await runShutdownTasks()
    expect(calls).toEqual([1])
  })
})
