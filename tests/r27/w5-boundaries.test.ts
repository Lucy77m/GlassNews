import { request } from 'node:http'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import type { BrowserWindow, IpcMain, IpcMainEvent } from 'electron'
import { expect, test, vi } from 'vitest'
import { startLoopbackAgentServer, type LoopbackServerOptions } from '../../electron/mcp/loopback-server'
import { isTrustedSender, registerTrustedIpc } from '../../electron/ipc/trusted-sender'
import { ensureColumn } from '../../electron/backend/migrations/ensure-column'
import { readGitHubCache, writeGitHubCache } from '../../electron/backend/github-storage'

async function fixture() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  probe.close()
  await once(probe, 'close')
  if (!address || typeof address === 'string') throw new Error('Missing local port')
  const onInternalError = vi.fn()
  const core = { callTool: async () => { throw new Error('private detail') } } as unknown as LoopbackServerOptions['core']
  const server = await startLoopbackAgentServer({ port: address.port, core, getToken: () => 'fixture', onInternalError })
  expect(server.ok).toBe(true)
  function send(host: string, path = '/api/v1/health', token = '') {
    return new Promise<{ status: number | undefined; body: string; retry?: string }>((resolve, reject) => {
      request(server.url + path, {
        method: path.endsWith('health') ? 'GET' : 'POST',
        headers: { Host: host, Authorization: 'Bearer ' + token },
      }, response => {
        let body = ''
        response.on('data', chunk => { body += chunk })
        response.on('end', () => resolve({ status: response.statusCode, body, retry: response.headers['retry-after'] }))
      }).on('error', reject).end()
    })
  }
  return { server, send, onInternalError, host: 'localhost:' + server.port }
}

test('loopback checks the exact authority before health and keeps internal errors local', async () => {
  const { server, send, host, onInternalError } = await fixture()
  try {
    expect((await send(host)).status).toBe(200)
    for (const bad of ['localhost', 'localhost:1', 'example.org:' + server.port]) {
      expect((await send(bad)).status).toBe(403)
    }
    const failure = await send(host, '/api/v1/fixture', 'fixture')
    expect(failure.status).toBe(500)
    expect(failure.body).not.toContain('private detail')
    expect(onInternalError).toHaveBeenCalledWith(expect.objectContaining({ message: 'private detail' }))
  } finally { await server.close() }
})

test('failed auth shares a sliding window across aliases while health stays public', async () => {
  const { server, send, host } = await fixture()
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0)
  try {
    for (let i = 0; i < 10; i++) {
      clock.mockReturnValue(i * 1000)
      expect((await send(host, '/mcp')).status).toBe(401)
    }
    expect(await send('127.0.0.1:' + server.port, '/mcp')).toMatchObject({ status: 429, retry: '51' })
    expect((await send(host)).status).toBe(200)
    clock.mockReturnValue(60_001)
    expect((await send(host, '/mcp')).status).toBe(401)
    expect(await send(host, '/mcp')).toMatchObject({ status: 429, retry: '1' })
  } finally {
    clock.mockRestore()
    await server.close()
  }
})

const entry = 'file:///app/renderer/index.html'
function windowFixture(url: string) {
  const webContents = { mainFrame: { url }, isDestroyed: () => false }
  const win = { webContents, isDestroyed: () => false } as unknown as BrowserWindow
  const event = { sender: webContents, senderFrame: webContents.mainFrame } as unknown as IpcMainEvent
  return { win, event }
}

test('IPC requires the live top-level app document, including for sync messages', () => {
  const main = windowFixture(entry)
  const capture = windowFixture(entry + '#capture')
  const reader = windowFixture(entry)
  const windows = { mainWindow: main.win, captureWindow: capture.win }
  const handle = vi.fn()
  const on = vi.fn()
  const ipc = { handle, on } as unknown as IpcMain
  registerTrustedIpc(ipc, windows, entry, () => {
    ipc.handle('settings:get', (_event, arg) => arg)
    ipc.on('stability:state', event => { event.returnValue = { safe: false } })
  })
  expect(ipc.handle).toBe(handle)
  expect(ipc.on).toBe(on)
  const invoke = handle.mock.calls[0][1]
  const sync = on.mock.calls[0][1]
  expect(invoke(main.event, 42)).toBe(42)
  sync(capture.event)
  expect(capture.event.returnValue).toEqual({ safe: false })
  for (const invalid of [reader.event, { ...main.event, senderFrame: null }, { ...main.event, senderFrame: { url: entry } }]) {
    expect(() => invoke(invalid)).toThrow('Untrusted IPC sender')
    sync(invalid)
    expect(invalid.returnValue).toBeNull()
  }
  windows.mainWindow = reader.win
  expect(() => invoke(main.event)).toThrow()
  expect(invoke(reader.event, 7)).toBe(7)
})

test('IPC refuses navigation outside the packaged file or configured dev origin', () => {
  for (const url of ['file:///app/other.html', 'https://example.org/', 'about:blank', 'bad url']) {
    const { event, win } = windowFixture(url)
    expect(isTrustedSender(event, win, entry)).toBe(false)
  }
  const { event, win } = windowFixture('http://localhost:5173/#capture')
  expect(isTrustedSender(event, win, 'http://localhost:5173')).toBe(true)
  expect(isTrustedSender(event, win, 'http://localhost:5174')).toBe(false)
})

test('migration DDL and GitHub cache identifiers are checked before SQLite execution', () => {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec('CREATE TABLE sources(id TEXT)')
    ensureColumn(db, 'sources', 'category', 'TEXT')
    ensureColumn(db, 'sources', 'category', 'TEXT')
    expect(db.prepare('PRAGMA table_info(sources)').all()).toHaveLength(2)
    expect(() => ensureColumn(db, 'constructor', 'category', 'TEXT')).toThrow('Unknown migration')
    expect(() => ensureColumn(db, 'sources', 'pin_owner', 'TEXT')).toThrow('Unknown migration')
    expect(() => ensureColumn(db, 'sources', 'category', 'INTEGER')).toThrow('Unknown migration')
    expect(() => readGitHubCache(db, 'sources' as never, 'a')).toThrow('Unknown GitHub')
    expect(() => writeGitHubCache(db, 'sources' as never, 'a', {}, '', 0)).toThrow('Unknown GitHub')
  } finally { db.close() }
})
