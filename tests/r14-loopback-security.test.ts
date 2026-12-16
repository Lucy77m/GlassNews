import { createServer } from 'node:net'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { GlassNewsCoreService } from '../electron/mcp/core-service'
import { assertLoopbackBindHost, LOOPBACK_AGENT_HOST, startLoopbackAgentServer, timingSafeTokenEqual } from '../electron/mcp/loopback-server'
import { redactSensitivePayload, redactSensitiveText } from '../electron/mcp/redaction'
import { stripSecretsDeep } from '../electron/backup-service'
import { createR14Fixture } from './helpers/r14-fixture'

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => (port >= 1024 ? resolve(port) : resolve(20260)))
    })
  })
}

async function jsonFetch(url: string, init?: RequestInit) {
  const response = await fetch(url, init)
  const text = await response.text()
  let body: unknown = null
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  return { status: response.status, headers: response.headers, text, body }
}

describe('R14 loopback · binding, auth and CORS guards', () => {
  it('refuses non-loopback bind hosts and compares tokens in constant time', () => {
    expect(() => assertLoopbackBindHost('0.0.0.0')).toThrow('127.0.0.1')
    expect(() => assertLoopbackBindHost('localhost')).toThrow('127.0.0.1')
    expect(() => assertLoopbackBindHost('::')).toThrow('127.0.0.1')
    expect(() => assertLoopbackBindHost(undefined)).not.toThrow()
    expect(() => assertLoopbackBindHost(LOOPBACK_AGENT_HOST)).not.toThrow()
    expect(timingSafeTokenEqual('abc', 'abc')).toBe(true)
    expect(timingSafeTokenEqual('abc', 'abd')).toBe(false)
    expect(timingSafeTokenEqual('abc', 'abcdef')).toBe(false)
    expect(timingSafeTokenEqual('', '')).toBe(false)
  })

  it('enforces bearer auth, rejects Origin headers, rotates tokens and serves MCP over HTTP', async () => {
    const token = 'a'.repeat(64)
    const fixture = createR14Fixture({ agentApi: { enabled: true, allowWrites: true, allowAiExecution: false } })
    const core = new GlassNewsCoreService({
      dataDir: fixture.dir,
      desktopActions: {
        set_read_state: async (args) => ({
          ok: true,
          data: { updated: args.keys, apiKey: 'sk-live-secret-1234567890abcdef', authorization: 'Bearer abcdefghijklmnopqrstuvwxyz0123456789' },
        }),
      },
    })
    const port = await freePort()
    let activeToken = token
    const handle = await startLoopbackAgentServer({ port, core, getToken: () => activeToken })
    expect(handle.ok).toBe(true)
    expect(handle.host).toBe('127.0.0.1')
    expect(handle.port).toBe(port)
    try {
      const health = await jsonFetch(`${handle.url}/api/v1/health`)
      expect(health.status).toBe(200)
      expect(health.body).toMatchObject({ ok: true, service: 'glassnews', version: '0.1.1' })
      expect(health.headers.get('access-control-allow-origin')).toBeNull()

      const originHealth = await jsonFetch(`${handle.url}/api/v1/health`, { headers: { Origin: 'https://evil.example' } })
      expect(originHealth.status).toBe(403)
      expect(originHealth.body).toMatchObject({ ok: false, error: { code: 'ORIGIN_FORBIDDEN' } })

      const noAuth = await jsonFetch(`${handle.url}/api/v1/status`)
      expect(noAuth.status).toBe(401)
      expect((noAuth.body as { error: { code: string } }).error.code).toBe('UNAUTHORIZED')

      const wrongAuth = await jsonFetch(`${handle.url}/api/v1/status`, { headers: { Authorization: `Bearer ${'b'.repeat(64)}` } })
      expect(wrongAuth.status).toBe(401)

      const okAuth = await jsonFetch(`${handle.url}/api/v1/status`, { headers: { Authorization: `Bearer ${token}` } })
      expect(okAuth.status).toBe(200)
      expect((okAuth.body as { ok: boolean }).ok).toBe(true)

      const preflight = await jsonFetch(`${handle.url}/api/v1/status`, {
        method: 'OPTIONS', headers: { Authorization: `Bearer ${token}`, Origin: 'https://evil.example' },
      })
      expect(preflight.status).toBe(403)

      const mcpHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      const mcpOrigin = await jsonFetch(`${handle.url}/mcp`, {
        method: 'POST', headers: { ...mcpHeaders, Origin: 'https://evil.example' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      })
      expect(mcpOrigin.status).toBe(403)

      const init = await jsonFetch(`${handle.url}/mcp`, {
        method: 'POST', headers: mcpHeaders, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
      })
      expect(init.status).toBe(200)
      expect((init.body as { result: { serverInfo: { name: string } } }).result.serverInfo.name).toBe('glassnews')

      const toolsCall = await jsonFetch(`${handle.url}/mcp`, {
        method: 'POST', headers: mcpHeaders,
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_trending_topics', arguments: { limit: 1 } } }),
      })
      const callBody = toolsCall.body as { result: { structuredContent: { ok: boolean; data: { topics: Array<{ id: string }> } } } }
      expect(callBody.result.structuredContent.ok).toBe(true)
      expect(callBody.result.structuredContent.data.topics[0].id).toBe('topic-1')

      const notification = await jsonFetch(`${handle.url}/mcp`, {
        method: 'POST', headers: mcpHeaders, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      })
      expect(notification.status).toBe(202)

      const write = await jsonFetch(`${handle.url}/api/v1/set_read_state`, {
        method: 'POST', headers: mcpHeaders, body: JSON.stringify({ keys: ['topic-1'], read: true }),
      })
      expect(write.status).toBe(200)
      const writeText = JSON.stringify(write.body)
      expect(writeText).toContain('topic-1')
      expect(writeText).not.toContain('sk-live-secret')
      expect(writeText).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789')
      expect(writeText).toContain('••••')

      // Rotation: old token immediately invalid, new token accepted.
      const rotated = 'c'.repeat(64)
      activeToken = rotated
      const oldAfterRotate = await jsonFetch(`${handle.url}/api/v1/status`, { headers: { Authorization: `Bearer ${token}` } })
      expect(oldAfterRotate.status).toBe(401)
      const newAfterRotate = await jsonFetch(`${handle.url}/api/v1/status`, { headers: { Authorization: `Bearer ${rotated}` } })
      expect(newAfterRotate.status).toBe(200)
    } finally {
      await handle.close()
      fixture.cleanup()
    }
  })

  it('blocks write tools via HTTP when allowWrites is off and reports port conflicts clearly', async () => {
    const fixture = createR14Fixture()
    const core = new GlassNewsCoreService({ dataDir: fixture.dir })
    const port = await freePort()
    const handle = await startLoopbackAgentServer({ port, core, getToken: () => 'd'.repeat(64) })
    expect(handle.ok).toBe(true)
    try {
      const blocked = await jsonFetch(`${handle.url}/api/v1/trigger_sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${'d'.repeat(64)}`, 'Content-Type': 'application/json' },
        body: '{}',
      })
      expect(blocked.status).toBe(200)
      expect(blocked.body).toMatchObject({ ok: false, error: { code: 'WRITE_DISABLED' } })

      const conflict = await startLoopbackAgentServer({ port, core, getToken: () => 'd'.repeat(64) })
      expect(conflict.ok).toBe(false)
      expect(conflict.error).toContain('占用')
      await conflict.close()
    } finally {
      await handle.close()
      fixture.cleanup()
    }
  })

  it('redacts API keys, bearer tokens, github PATs, cookies and credentials files from every payload', () => {
    const payload = {
      apiKey: 'sk-live-1234567890abcdef',
      authorization: 'Bearer abcdefghijklmnopqrstuvwxyz0123456789',
      note: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789 sk-test-abcdef123456 credentials.enc github-pat persist:reader-web Cookie: sid=abc',
      nested: [{ githubToken: 'x'.repeat(64) }, { tokenBudget: 4000, tokensUsed: 120 }],
    }
    const clean = redactSensitivePayload(payload) as unknown as Record<string, unknown>
    const serialized = JSON.stringify(clean)
    for (const secret of ['sk-live-1234', 'abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_abcdef', 'sk-test-abcdef', 'sid=abc']) {
      expect(serialized).not.toContain(secret)
    }
    expect(clean.apiKey).toBe('••••')
    expect(clean.authorization).toBe('••••')
    expect(redactSensitiveText('persist:reader-web credentials.enc github-pat')).not.toMatch(/reader-web|credentials\.enc|github-pat/)
    const nested = clean.nested as Array<Record<string, unknown>>
    expect(nested[0].githubToken).toBe('••••')
    expect(nested[1].tokenBudget).toBe(4000)

    // Backup v4 secret stripping never exports agent tokens or API keys.
    const stripped = stripSecretsDeep({
      agentApi: { enabled: true, port: 18421, allowWrites: false, allowAiExecution: false },
      localAgentToken: 'e'.repeat(64),
      apiKey: 'sk-backup-secret-123456',
      reading: { theme: 'studio-white' },
    }) as unknown as Record<string, unknown>
    expect(stripped.localAgentToken).toBeUndefined()
    expect(stripped.apiKey).toBeUndefined()
    expect(stripped.agentApi).toMatchObject({ enabled: true, port: 18421 })
  })

  it('never persists the bearer token in settings.json and keeps status resource free of secrets', async () => {
    const fixture = createR14Fixture()
    try {
      const settingsRaw = readFileSync(join(fixture.dir, 'settings.json'), 'utf8')
      expect(settingsRaw).not.toMatch(/[a-f0-9]{64}/)
      // Even if settings.json is manually polluted with a token-like key, status/permissions never read it.
      const parsed = JSON.parse(settingsRaw) as Record<string, unknown>
      parsed.localAgentToken = 'f'.repeat(64)
      writeFileSync(join(fixture.dir, 'settings.json'), JSON.stringify(parsed))
      const db = new DatabaseSync(fixture.dbPath)
      db.prepare('UPDATE feeds SET last_error = ? WHERE id = ?').run('upstream returned Bearer secret-token-123456 and sk-leak-123456789', 'feed-1')
      db.close()
      const core = new GlassNewsCoreService({ dataDir: fixture.dir })
      const status = await core.readResource('glassnews://status')
      expect(JSON.stringify(status)).not.toContain('f'.repeat(64))
      expect(JSON.stringify(status)).not.toContain('sk-super-secret')
      const feeds = await core.callTool('list_feeds', {})
      expect(JSON.stringify(feeds)).not.toContain('secret-token-123456')
      expect(JSON.stringify(feeds)).not.toContain('sk-leak')
    } finally {
      fixture.cleanup()
    }
  })
})
