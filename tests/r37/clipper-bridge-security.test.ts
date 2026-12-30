import { createServer, request as httpRequestFn } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electronStub = vi.hoisted(() => ({
  root: '',
  available: true,
  encrypt: vi.fn((value: string) => Buffer.from(value, 'utf8')),
  decrypt: vi.fn((data: Buffer) => data.toString('utf8')),
}))
vi.mock('electron', () => ({
  app: {
    getPath: () => electronStub.root,
    getVersion: () => '0.2.0',
    getLocale: () => 'zh-CN',
  },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  ipcMain: { handle: vi.fn() },
  shell: { openPath: vi.fn(async () => '') },
  clipboard: { writeText: vi.fn() },
  nativeTheme: { shouldUseDarkColors: false },
  safeStorage: {
    isEncryptionAvailable: () => electronStub.available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: electronStub.encrypt,
    decryptString: electronStub.decrypt,
  },
}))

import {
  CLIPPER_BRIDGE_DEFAULT_PORT,
  CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES,
  CLIPPER_BRIDGE_TOKEN_KEY,
  CLIPPER_BRIDGE_TOKEN_HEADER,
} from '../../src/contracts/r37'
import {
  ClipperBridgeServer,
  isAllowedClipperExtensionOrigin,
  parseClipperBridgeClipPayload,
  sanitizeClipperBridgePort,
  timingSafeClipperTokenEqual,
} from '../../electron/clipper-bridge'
import { migrateDatabase } from '../../electron/backend/database'
import { buildFullWorkspaceBackup } from '../../electron/backup-export'
import { stripSecretsDeep } from '../../electron/backup-sanitize'
import { redactSensitivePayload, redactSensitiveText } from '../../electron/mcp/redaction'
import {
  clearAllCredentialsVault,
  ensureClipperBridgeToken,
  isProtectedVaultKey,
  listCredentialSummaries,
  readClipperBridgeToken,
  rotateClipperBridgeToken,
} from '../../electron/settings-service'
import { sanitizeSettings } from '../../src/settings/sanitize-settings'
import { resolveClipperBridgeSettings } from '../../src/settings/defaults'

const ROOT = resolve(__dirname, '../..')
const TOKEN = 'gnc_test-fixture-token-0123456789abcdef'
const cleanupDirs: string[] = []

interface HttpResult {
  status: number
  headers: IncomingHttpHeaders
  body: string
}

function httpRequest(
  port: number,
  options: { method?: string; path?: string; headers?: Record<string, string>; body?: string | Buffer } = {},
): Promise<HttpResult> {
  return new Promise((resolvePromise, reject) => {
    const req = httpRequestFn(
      {
        hostname: '127.0.0.1',
        port,
        method: options.method ?? 'GET',
        path: options.path ?? '/',
        headers: options.headers ?? {},
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => {
          resolvePromise({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    req.on('error', reject)
    if (options.body !== undefined) req.write(options.body)
    req.end()
  })
}

async function startBridge(options: {
  token?: string | null
  now?: () => number
  onClip?: (clip: unknown) => void
} = {}): Promise<{ server: ClipperBridgeServer; port: number }> {
  let token: string | null = options.token === undefined ? TOKEN : options.token
  const server = new ClipperBridgeServer({
    getToken: () => token,
    ...(options.now ? { now: options.now } : {}),
    ...(options.onClip ? { onClip: options.onClip as never } : {}),
  })
  const started = await server.start(0)
  expect(started.ok, started.error).toBe(true)
  return { server, port: started.port }
}

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>((resolvePromise) => probe.listen(0, '127.0.0.1', () => resolvePromise()))
  const address = probe.address()
  const port = address && typeof address === 'object' ? address.port : 0
  await new Promise<void>((resolvePromise) => probe.close(() => resolvePromise()))
  return port
}

beforeEach(() => {
  electronStub.root = mkdtempSync(join(tmpdir(), 'gn-r37-bridge-'))
  cleanupDirs.push(electronStub.root)
  electronStub.available = true
  vi.clearAllMocks()
})

afterEach(() => {
  while (cleanupDirs.length > 0) {
    try {
      rmSync(cleanupDirs.pop()!, { recursive: true, force: true })
    } catch {
      // ignore cleanup race
    }
  }
})

describe('R37 W1 · loopback clipper bridge security boundaries', () => {
  it('requires the pairing token on every endpoint and rejects spoofed Host or web Origins', async () => {
    const clips: unknown[] = []
    const { server, port } = await startBridge({ onClip: (clip) => clips.push(clip) })
    try {
      const base = `http://127.0.0.1:${port}`
      const pingNoToken = await httpRequest(port, { path: '/v1/ping' })
      expect(pingNoToken.status).toBe(401)
      expect(pingNoToken.headers.connection).toBe('close')
      expect(pingNoToken.body).not.toContain(TOKEN)

      const wrongToken = await httpRequest(port, {
        path: '/v1/ping',
        headers: { [CLIPPER_BRIDGE_TOKEN_HEADER]: 'gnc_wrong-token-0000000000000000' },
      })
      expect(wrongToken.status).toBe(401)

      const ok = await httpRequest(port, {
        path: '/v1/ping',
        headers: { [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN },
      })
      expect(ok.status).toBe(200)
      expect(JSON.parse(ok.body)).toMatchObject({ ok: true, service: 'glassnews-clipper-bridge', pendingCount: 0 })
      expect(ok.body).not.toContain(TOKEN)

      // DNS 重绑定 / 伪造 Host：localhost、外部域名与后缀冒充都硬拒。
      for (const host of [`localhost:${port}`, `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, '127.0.0.1']) {
        const res = await httpRequest(port, {
          path: '/v1/ping',
          headers: { Host: host, [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN },
        })
        expect(res.status, host).toBe(403)
        expect(res.headers.connection).toBe('close')
      }

      // 网页 CSRF：http/https/null/file Origin 一律拒绝，即便携带正确 Token。
      for (const origin of ['https://evil.example', `http://127.0.0.1:${port}`, 'null', 'file://', 'chrome-extension://']) {
        const res = await httpRequest(port, {
          path: '/v1/ping',
          headers: { Origin: origin, [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN },
        })
        expect(res.status, origin).toBe(403)
      }

      // 合法扩展 Origin 回显 CORS 与 Vary: Origin；无 Origin 的本机脚本仍可用。
      const extensionOrigin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
      const withOrigin = await httpRequest(port, {
        path: '/v1/ping',
        headers: { Origin: extensionOrigin, [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN },
      })
      expect(withOrigin.status).toBe(200)
      expect(withOrigin.headers['access-control-allow-origin']).toBe(extensionOrigin)
      expect(String(withOrigin.headers.vary)).toContain('Origin')

      const preflight = await httpRequest(port, {
        method: 'OPTIONS',
        path: '/v1/clip',
        headers: {
          Origin: extensionOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': `content-type,${CLIPPER_BRIDGE_TOKEN_HEADER}`,
        },
      })
      expect(preflight.status).toBe(204)
      expect(String(preflight.headers['access-control-allow-headers'])).toContain(CLIPPER_BRIDGE_TOKEN_HEADER)

      const badPreflight = await httpRequest(port, {
        method: 'OPTIONS',
        path: '/v1/clip',
        headers: { Origin: 'https://evil.example' },
      })
      expect(badPreflight.status).toBe(403)
      expect(clips).toHaveLength(0)
      expect(base).toContain('127.0.0.1')
    } finally {
      await server.close()
    }
  }, 20_000)

  it('validates clip payloads, rejects oversized bodies and unsafe targets, and queues only after validation', async () => {
    const clips: Array<Record<string, unknown>> = []
    let nowMs = 1_700_000_000_000
    const { server, port } = await startBridge({ now: () => nowMs, onClip: (clip) => clips.push(clip as never) })
    try {
      const auth = { [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN }
      const post = (body: string | Buffer, extraHeaders: Record<string, string> = {}) =>
        httpRequest(port, {
          method: 'POST',
          path: '/v1/clip',
          headers: { ...auth, 'Content-Type': 'application/json', ...extraHeaders },
          body,
        })

      const wrongContentType = await post('{}', { 'Content-Type': 'text/plain' })
      expect(wrongContentType.status).toBe(415)
      expect((await post('not-json')).status).toBe(400)
      expect((await post(JSON.stringify({ url: 'http://127.0.0.1/private' }))).status).toBe(400)
      expect((await post(JSON.stringify({ url: 'https://example.com/a', feeds: ['http://10.0.0.1/rss'] }))).status).toBe(400)
      expect((await post(JSON.stringify({ url: 'https://example.com/a', quote: 'x'.repeat(1201) }))).status).toBe(400)
      expect((await post(JSON.stringify({ url: 'https://example.com/a', quote: 'line1\nline2' }))).status).toBe(400)
      expect((await post(JSON.stringify({ url: 'https://example.com/a', intent: 'archive' }))).status).toBe(400)
      expect(
        (await post(JSON.stringify({
          url: 'https://example.com/a',
          snapshotHtml: `<p>${'x'.repeat(CLIPPER_BRIDGE_MAX_SNAPSHOT_BYTES)}</p>`,
        }))).status,
      ).toBe(400)
      expect(clips).toHaveLength(0)
      expect(server.pendingCount()).toBe(0)

      const oversized = `<p>${'y'.repeat(2 * 1024 * 1024 + 128)}</p>`
      const tooLarge = await post(JSON.stringify({ url: 'https://example.com/a', snapshotHtml: oversized }))
      expect(tooLarge.status).toBe(413)
      expect(tooLarge.headers.connection).toBe('close')

      const valid = await post(JSON.stringify({
        url: 'https://example.com/post?utm=1',
        title: '  A title  ',
        quote: 'Selected sentence',
        intent: 'later',
        feeds: ['https://example.com/feed.xml', 'https://example.com/feed.xml'],
        snapshotHtml: '<article><h1>A title</h1><p>Clean snapshot body</p></article>',
      }))
      expect(valid.status).toBe(202)
      expect(clips).toHaveLength(1)
      expect(clips[0]).toMatchObject({
        source: 'bridge',
        url: 'https://example.com/post?utm=1',
        title: 'A title',
        quote: 'Selected sentence',
        intent: 'later',
        feeds: ['https://example.com/feed.xml'],
        snapshotHtml: '<article><h1>A title</h1><p>Clean snapshot body</p></article>',
        receivedAt: new Date(nowMs).toISOString(),
      })
      expect(server.pendingCount()).toBe(1)
      const pending = server.consumePending()
      expect(pending).toHaveLength(1)
      expect(pending[0]!.id.startsWith('clip-')).toBe(true)
      expect(server.pendingCount()).toBe(0)
    } finally {
      await server.close()
    }
  }, 20_000)

  it('rate limits POST /v1/clip to 15/min and caps the pending queue at 20', async () => {
    let nowMs = 1_700_000_000_000
    const { server, port } = await startBridge({ now: () => nowMs })
    try {
      const send = () =>
        httpRequest(port, {
          method: 'POST',
          path: '/v1/clip',
          headers: { [CLIPPER_BRIDGE_TOKEN_HEADER]: TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://example.com/a' }),
        })
      for (let i = 0; i < 15; i += 1) {
        expect((await send()).status).toBe(202)
      }
      expect(server.pendingCount()).toBe(15)
      const limited = await send()
      expect(limited.status).toBe(429)
      expect(JSON.parse(limited.body).error).toBe('rate_limited')
      expect(limited.headers['retry-after']).toBeDefined()
      expect(server.pendingCount()).toBe(15)

      nowMs += 61_000
      for (let i = 0; i < 5; i += 1) {
        expect((await send()).status).toBe(202)
      }
      expect(server.pendingCount()).toBe(20)
      const full = await send()
      expect(full.status).toBe(429)
      expect(JSON.parse(full.body).error).toBe('queue_full')
      expect(server.pendingCount()).toBe(20)
      expect(server.consumePending()).toHaveLength(20)
      expect((await send()).status).toBe(202)
    } finally {
      await server.close()
    }
  }, 30_000)

  it('revokes the old token immediately on rotation and enforces loopback-only binding', async () => {
    let token = 'gnc_old-token-0123456789abcdef'
    const server = new ClipperBridgeServer({ getToken: () => token })
    expect(() => new ClipperBridgeServer({ getToken: () => token, host: '0.0.0.0' })).toThrow(/127\.0\.0\.1/)
    const started = await server.start(await freePort())
    expect(started.ok).toBe(true)
    try {
      const auth = (value: string) => ({ [CLIPPER_BRIDGE_TOKEN_HEADER]: value })
      expect((await httpRequest(started.port, { path: '/v1/ping', headers: auth(token) })).status).toBe(200)
      token = 'gnc_new-token-0123456789abcdef'
      expect((await httpRequest(started.port, { path: '/v1/ping', headers: auth('gnc_old-token-0123456789abcdef') })).status).toBe(401)
      expect((await httpRequest(started.port, { path: '/v1/ping', headers: auth(token) })).status).toBe(200)
    } finally {
      await server.close()
    }
    expect(server.isRunning()).toBe(false)
    expect(sanitizeClipperBridgePort(80)).toBe(CLIPPER_BRIDGE_DEFAULT_PORT)
    expect(sanitizeClipperBridgePort(65536, 50000)).toBe(50000)
    expect(sanitizeClipperBridgePort('50000')).toBe(50000)
    expect(isAllowedClipperExtensionOrigin('moz-extension://11111111-2222-3333-4444-555555555555')).toBe(true)
    expect(isAllowedClipperExtensionOrigin('https://example.com')).toBe(false)
    expect(timingSafeClipperTokenEqual('a', 'a')).toBe(true)
    expect(timingSafeClipperTokenEqual('a', 'b')).toBe(false)
    expect(parseClipperBridgeClipPayload(null).ok).toBe(false)
  }, 20_000)
})

describe('R37 W1 · token vault isolation, backup v4 strip, MCP redaction and settings', () => {
  it('keeps the pairing token in protected safeStorage only and survives a full credential clear', () => {
    expect(isProtectedVaultKey(CLIPPER_BRIDGE_TOKEN_KEY)).toBe(true)
    const rotated = rotateClipperBridgeToken()
    expect(rotated.ok).toBe(true)
    const token = readClipperBridgeToken()
    expect(token).toMatch(/^gnc_[A-Za-z0-9_-]{20,}$/)
    expect(listCredentialSummaries()).toEqual({})
    expect(ensureClipperBridgeToken()).toEqual({ ok: true, token, generated: false })
    expect(clearAllCredentialsVault()).toEqual({ ok: true })
    expect(readClipperBridgeToken()).toBe(token)

    electronStub.available = false
    expect(rotateClipperBridgeToken().ok).toBe(false)
    expect(readClipperBridgeToken()).toBe(null)
    electronStub.available = true
  })

  it('strips bridge tokens and forces the bridge closed when exporting Backup v4', () => {
    const token = 'gnc_backup-secret-token-0123456789'
    writeFileSync(
      join(electronStub.root, 'settings.json'),
      JSON.stringify({
        version: 1,
        desktop: {
          closeBehavior: 'tray',
          clipperBridge: { enabled: true, port: 50000, token, hasTokenConfigured: true },
          clipperBridgeToken: token,
        },
      }),
      'utf8',
    )
    const db = new DatabaseSync(':memory:')
    db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
    migrateDatabase(db)
    try {
      const backup = buildFullWorkspaceBackup(db)
      const serialized = JSON.stringify(backup)
      expect(serialized).not.toContain(token)
      const bridge = (backup.data.settings as { desktop?: { clipperBridge?: Record<string, unknown> } }).desktop?.clipperBridge
      expect(bridge).toEqual({ enabled: false, port: 50000, hasTokenConfigured: false })
      expect(serialized).not.toContain('clipperBridgeToken')
    } finally {
      db.close()
    }

    const nested = stripSecretsDeep({
      desktop: { clipperBridge: { enabled: true, port: 1234, token, hasTokenConfigured: true } },
      clipperBridgeToken: token,
    }) as { desktop: { clipperBridge: Record<string, unknown> }; clipperBridgeToken?: string }
    expect(nested.desktop.clipperBridge).toEqual({ enabled: false, port: 1234, hasTokenConfigured: false })
    expect(nested.clipperBridgeToken).toBeUndefined()
  })

  it('redacts clipper tokens and headers from MCP text and payloads', () => {
    const raw = `token=${TOKEN} header=${CLIPPER_BRIDGE_TOKEN_HEADER}: ${TOKEN} key=clipper-bridge-token:default`
    const redacted = redactSensitiveText(raw)
    expect(redacted).not.toContain(TOKEN)
    expect(redacted).toContain('clipper-bridge-token:••••')
    expect(redacted).toContain('gnc_••••')
    const payload = redactSensitivePayload({ r37: { token: TOKEN, header: `${CLIPPER_BRIDGE_TOKEN_HEADER}: ${TOKEN}`, note: raw } }) as {
      r37: { token: string; header: string; note: string }
    }
    expect(JSON.stringify(payload)).not.toContain(TOKEN)
  })

  it('sanitizes optional desktop.clipperBridge without changing legacy settings shape', () => {
    expect(sanitizeSettings({ version: 1 }).desktop.clipperBridge).toBeUndefined()
    expect(resolveClipperBridgeSettings({})).toEqual({ enabled: false, port: CLIPPER_BRIDGE_DEFAULT_PORT })
    const custom = sanitizeSettings({
      version: 1,
      desktop: { clipperBridge: { enabled: true, port: 50000 } },
    })
    expect(custom.desktop.clipperBridge).toEqual({ enabled: true, port: 50000 })
    const clamped = sanitizeSettings({
      version: 1,
      desktop: { clipperBridge: { enabled: 'yes', port: 99999 } },
    })
    expect(clamped.desktop.clipperBridge).toEqual({ enabled: false, port: CLIPPER_BRIDGE_DEFAULT_PORT })
    expect(resolveClipperBridgeSettings(custom)).toEqual({ enabled: true, port: 50000 })
  })

  it('wires exactly two r37 IPC channels through the domain registry with zero main.ts growth', () => {
    const ipc = readFileSync(resolve(ROOT, 'electron/ipc/domains/r37-capture-ipc.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect(ipc).toContain("ipcMain.handle(\n    'r37:clipper-bridge'")
    expect(ipc).toContain("ipcMain.handle('r37:local-docs-query'")
    const index = readFileSync(resolve(ROOT, 'electron/ipc/index.ts'), 'utf8')
    expect(index).toContain("registerR37CaptureIpc(ctx)")
    const preload = readFileSync(resolve(ROOT, 'electron/preload.ts'), 'utf8')
    expect(preload).toContain("r37: {")
    expect(preload).toContain("ipcRenderer.invoke('r37:clipper-bridge'")
    expect(preload).toContain("ipcRenderer.invoke('r37:local-docs-query'")
    expect(preload).toContain("'r37:clip-incoming'")
    const mainLines = readFileSync(resolve(ROOT, 'electron/main.ts'), 'utf8')
      .replace(/\r?\n$/, '')
      .split(/\r?\n/).length
    expect(mainLines).toBe(314)
    const bridge = readFileSync(resolve(ROOT, 'electron/clipper-bridge.ts'), 'utf8')
    expect(bridge).not.toMatch(/\bfetch\s*\(/)
    expect(bridge).not.toMatch(/INSERT\s+INTO/i)
    expect(bridge).not.toMatch(/UPDATE\s+\w+\s+SET/i)
  })
})
