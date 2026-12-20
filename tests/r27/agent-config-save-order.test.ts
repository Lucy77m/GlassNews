import { setImmediate } from 'node:timers/promises'
import { beforeEach, expect, it, vi } from 'vitest'
import type { AgentApiStatus } from '../../src/contracts/agent'
import type { MainIpcContext } from '../../electron/ipc/types'

type Reply = { ok: boolean; status: AgentApiStatus; error?: string }
type Handler = (event: unknown, input: unknown) => Promise<Reply>
const mock = vi.hoisted(() => ({
  handlers: new Map<string, Handler>(),
  stored: {} as Record<string, unknown>,
  write: vi.fn<(value: unknown) => Promise<void>>(),
}))
vi.mock('electron', () => ({
  app: { getPath: () => '', once: vi.fn() },
  ipcMain: { handle: (name: string, fn: Handler) => mock.handlers.set(name, fn) },
}))
vi.mock('../../electron/settings-service', () => ({
  readStoredSettings: () => mock.stored,
  writeStoredSettings: (value: unknown) => mock.write(value),
  readDecryptedCredential: () => null, saveCredential: vi.fn(),
}))
vi.mock('../../electron/mcp/core-service', () => ({ GlassNewsCoreService: class {} }))
vi.mock('../../electron/mcp/loopback-server', () => ({ startLoopbackAgentServer: vi.fn() }))
vi.mock('../../electron/ipc/agent-actions', () => ({ createDesktopActions: vi.fn() }))
vi.mock('../../electron/shutdown', () => ({ registerShutdownTask: vi.fn() }))

const { registerMcpIpc } = await import('../../electron/ipc/mcp-ipc')

beforeEach(async () => {
  mock.handlers.clear()
  mock.write.mockReset()
  mock.stored = { agentApi: { enabled: false, port: 18421 }, unrelated: 'keep' }
  registerMcpIpc({} as MainIpcContext)
  await setImmediate() // let startup observe the initial (disabled) setting
})

it('waits for the atomic write before applying and returning the new port', async () => {
  let release!: () => void
  const writing = new Promise<void>(resolve => { release = resolve })
  mock.write.mockImplementation(async value => {
    await writing
    mock.stored = value as Record<string, unknown>
  })
  let replied = false
  const result = mock.handlers.get('mcp:set-config')!(null, { port: 19001 })
    .then(reply => { replied = true; return reply })
  await setImmediate()
  const premature = replied
  release()
  const reply = await result
  expect(premature).toBe(false)
  expect(reply).toMatchObject({ ok: true, status: { enabled: false, running: false, port: 19001 } })
  expect(mock.stored).toMatchObject({ unrelated: 'keep' })
})

it('does not report success or a new port if the settings write fails', async () => {
  mock.write.mockRejectedValueOnce(new Error('synthetic write failure'))
  const reply = await mock.handlers.get('mcp:set-config')!(null, { port: 19002 })
  expect(reply).toMatchObject({ ok: false, error: 'synthetic write failure', status: { port: 18421 } })
})
