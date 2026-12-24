import { beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, input: unknown) => unknown
const { handlers, acknowledge } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, input: unknown) => unknown>(),
  acknowledge: vi.fn(),
}))
vi.mock('electron', () => ({ ipcMain: { handle: (name: string, handler: Handler) => handlers.set(name, handler) } }))
vi.mock('../../electron/backend/database', () => ({ getDatabase: () => 'db' }))
vi.mock('../../electron/settings-service', () => ({ readStoredSettings: () => ({}) }))
vi.mock('../../electron/backend/progress', () => ({
  acknowledgeProgress: acknowledge, getProgressEvidence: vi.fn(), getTrendSeries: vi.fn(), listCatchUp: vi.fn(),
  listExcludedTopics: vi.fn(), progressScope: vi.fn(), trackOverview: vi.fn(),
}))

const { registerProgressIpc } = await import('../../electron/ipc/progress-ipc')
const receipts = [{ topicId: 'topic', version: 3 }]

function register(state: { isQuitting: boolean; backupRestoreInFlight: boolean }) {
  handlers.clear()
  registerProgressIpc(state as unknown as Parameters<typeof registerProgressIpc>[0])
  return (name: string, input: unknown) => handlers.get(name)!({}, input)
}

describe('R31 W3 seen marks and quitting', () => {
  beforeEach(() => acknowledge.mockReset())

  it('stores a mark the window hands over while the app is quitting', () => {
    register({ isQuitting: true, backupRestoreInFlight: false })('backend:acknowledge-progress', receipts)
    expect(acknowledge).toHaveBeenCalledExactlyOnceWith('db', receipts)
  })

  it('still refuses every write during a backup restore, and reads while quitting', () => {
    const restoring = register({ isQuitting: true, backupRestoreInFlight: true })
    expect(() => restoring('backend:acknowledge-progress', receipts)).toThrow('unavailable')
    expect(acknowledge).not.toHaveBeenCalled()
    const quitting = register({ isQuitting: true, backupRestoreInFlight: false })
    expect(() => quitting('backend:list-catch-up', {})).toThrow('unavailable')
  })
})
