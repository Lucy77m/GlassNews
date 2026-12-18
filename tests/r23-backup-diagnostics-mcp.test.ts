import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '', getVersion: () => '0.1.1' }, safeStorage: { isEncryptionAvailable: () => false } }))

import { autoBackupFileName, decideAutoBackup, listAutoBackupFiles, normalizeKeepCount, pruneAutoBackupFiles, runAutoBackup, selectAutoBackupsToPrune } from '../electron/auto-backup-service'
import { migrateDatabase } from '../electron/backend/database'
import { buildDiagnosticBundle, sanitizeUserPaths } from '../electron/diagnostic-bundle'
import { GlassNewsCoreService } from '../electron/mcp/core-service'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import {
  MCP_PROMPT_DEFINITIONS,
  MCP_RESOURCE_DEFINITIONS,
  MCP_TOOL_DEFINITIONS,
} from '../electron/mcp/tools-registry'
import { mapCliCommand, parseCliArgs } from '../cli/index'

function createFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r23-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  try {
    migrateDatabase(db)
  } finally {
    db.close()
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: false } }), 'utf8')
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('R23 W7 · MCP 51 tools / 9 resources / 7 prompts + backup & diagnostics', () => {
  it('declares 51 tools (37 read / 11 write / 1 webhook / 2 ai), 9 resources and 7 prompts', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(51)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'read')).toHaveLength(37)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'write')).toHaveLength(11)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((tool) => tool.access === 'ai')).toHaveLength(2)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(9)
    expect(MCP_PROMPT_DEFINITIONS).toHaveLength(7)
    const names = MCP_TOOL_DEFINITIONS.map((tool) => tool.name)
    for (const expected of ['get_entity_profile', 'list_reading_history', 'list_saved_searches', 'get_diagnostic_summary', 'curate_topic_cluster']) {
      expect(names).toContain(expected)
    }
    expect(MCP_RESOURCE_DEFINITIONS.map((r) => r.uri)).toContain('glassnews://entities')
    expect(MCP_PROMPT_DEFINITIONS.map((p) => p.name)).toContain('entity_30d_brief')
  })

  it('maps the new CLI subcommands to the right MCP tools', () => {
    expect(mapCliCommand(parseCliArgs(['entity-profile', 'OpenAI', '--days', '7']))).toMatchObject({
      tool: 'get_entity_profile',
      args: { entity: 'OpenAI', days: 7 },
    })
    expect(mapCliCommand(parseCliArgs(['reading-history', '--limit', '10']))).toMatchObject({
      tool: 'list_reading_history',
      args: { limit: 10 },
    })
    expect(mapCliCommand(parseCliArgs(['saved-searches']))).toMatchObject({ tool: 'list_saved_searches' })
    expect(mapCliCommand(parseCliArgs(['diagnostics']))).toMatchObject({ tool: 'get_diagnostic_summary' })
    expect(mapCliCommand(parseCliArgs(['curate', '--action', 'revert', '--override', 'o-1']))).toMatchObject({
      tool: 'curate_topic_cluster',
      args: { action: 'revert', overrideId: 'o-1' },
    })
  })

  it('serves R23 read tools and gates the curate write tool', async () => {
    const fixture = createFixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir })
      const diag = await core.callTool('get_diagnostic_summary', {})
      expect(diag.ok).toBe(true)
      if (diag.ok) {
        const data = diag.data as Record<string, unknown>
        expect((data.r23 as Record<string, unknown>).readingHistory).toBe(0)
        expect((data.r23 as Record<string, unknown>).savedSearches).toBe(0)
        expect(data.integrity).toBe('ok')
      }
      const searches = await core.callTool('list_saved_searches', {})
      expect(searches.ok).toBe(true)
      const history = await core.callTool('list_reading_history', {})
      expect(history.ok).toBe(true)
      const profile = await core.callTool('get_entity_profile', { entity: 'OpenAI', days: 7 })
      expect(profile.ok).toBe(true)
      if (profile.ok) expect((profile.data as Record<string, unknown>).entity).toBe('OpenAI')

      const blocked = await core.callTool('curate_topic_cluster', { action: 'revert', overrideId: 'x' })
      expect(blocked.ok).toBe(false)
      if (!blocked.ok) expect(blocked.error.code).toBe('WRITE_DISABLED')

      const resource = await core.readResource('glassnews://entities')
      expect(resource.ok).toBe(true)
      if (resource.ok) {
        const data = resource.data as Record<string, unknown>
        expect(Array.isArray(data.entities)).toBe(true)
        expect(Number(data.count)).toBeGreaterThan(0)
      }
    } finally {
      fixture.cleanup()
    }
  })

  it('allows curate when allowWrites is enabled and reports invalid overrides', async () => {
    const fixture = createFixture()
    try {
      writeFileSync(join(fixture.dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: true } }), 'utf8')
      const core = new GlassNewsCoreService({ dataDir: fixture.dir })
      const result = await core.callTool('curate_topic_cluster', { action: 'revert', overrideId: 'missing-override' })
      expect(result.ok).toBe(true)
      if (result.ok) expect((result.data as Record<string, unknown>).ok).toBe(false)
      const invalid = await core.callTool('curate_topic_cluster', { action: 'bogus' })
      expect(invalid.ok).toBe(false)
    } finally {
      fixture.cleanup()
    }
  })

  it('serves the entity_30d_brief prompt through the MCP protocol', async () => {
    const fixture = createFixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir })
      const handler = createMcpProtocolHandler({ core })
      const response = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'entity_30d_brief', arguments: { entity: 'OpenAI', days: 30 } } })
      expect(response && 'result' in response).toBe(true)
      const result = response?.result as { messages: Array<{ content: { text: string } }> }
      expect(result.messages[0]!.content.text).toContain('OpenAI')
    } finally {
      fixture.cleanup()
    }
  })
})

describe('R23 W7 · auto backup service', () => {
  it('defaults disabled and skips portable/test builds', () => {
    expect(decideAutoBackup(undefined, Date.now(), false, false)).toEqual({ run: false, reason: 'disabled' })
    expect(decideAutoBackup({ enabled: false }, Date.now(), false, false)).toEqual({ run: false, reason: 'disabled' })
    const now = Date.now()
    expect(decideAutoBackup({ enabled: true, cadence: 'daily' }, now, true, false)).toEqual({ run: false, reason: 'portable' })
    expect(decideAutoBackup({ enabled: true, cadence: 'daily' }, now, false, true)).toEqual({ run: false, reason: 'test' })
    expect(decideAutoBackup({ enabled: true, cadence: 'daily', lastRunAt: new Date(now - 1000).toISOString() }, now, false, false)).toEqual({ run: false, reason: 'not_due' })
    expect(decideAutoBackup({ enabled: true, cadence: 'daily', lastRunAt: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString() }, now, false, false)).toEqual({ run: true, reason: 'due' })
  })

  it('clamps keepCount and prunes oldest snapshots keeping newest', () => {
    expect(normalizeKeepCount(undefined)).toBe(5)
    expect(normalizeKeepCount(1)).toBe(3)
    expect(normalizeKeepCount(99)).toBe(20)
    const names = ['glassnews-auto-2026-01-01T00-00-00-000Z.json', 'glassnews-auto-2026-01-02T00-00-00-000Z.json', 'glassnews-auto-2026-01-03T00-00-00-000Z.json', 'glassnews-auto-2026-01-04T00-00-00-000Z.json']
    expect(selectAutoBackupsToPrune(names, 3)).toEqual(['glassnews-auto-2026-01-01T00-00-00-000Z.json'])
  })

  it('writes a snapshot and prunes to keepCount when due', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r23-autobackup-'))
    try {
      const base = Date.parse('2026-06-01T00:00:00.000Z')
      for (let i = 0; i < 3; i += 1) {
        const path = join(dir, autoBackupFileName(base - (i + 1) * 86400000))
        mkdirSync(dir, { recursive: true })
        writeFileSync(path, '{}', 'utf8')
      }
      const result = await runAutoBackup({
        settings: { enabled: true, cadence: 'daily' },
        nowMs: base,
        isPortable: false,
        isTest: false,
        dir,
        buildBackup: () => ({ format: 'glassnews-backup', schemaVersion: 4 }),
        keepCount: 3,
      })
      expect(result.ran).toBe(true)
      expect(result.filePath).toBeDefined()
      const files = listAutoBackupFiles(dir)
      expect(files.length).toBe(3)
      expect(files).toContain(autoBackupFileName(base))
      expect(pruneAutoBackupFiles(dir, 3)).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('R23 W7 · redacted diagnostic bundle', () => {
  it('scrubs secrets and user paths from JSON and Markdown', () => {
    const home = homedir()
    const token = 'ghp_1234567890abcdef1234567890abcdef'
    const bundle = buildDiagnosticBundle({
      appVersion: '0.1.1',
      platform: 'win32',
      electronVersion: '45.0.0',
      chromeVersion: '130.0.0',
      safeStorageAvailable: true,
      storageBackend: 'electron-ipc',
      glassProbe: { ok: true, path: join(home, 'AppData', 'GlassNews') },
      settings: { networkMode: 'cn-direct' },
      dbReport: { schemaVersion: 22, integrity: 'ok', dbPath: join(home, 'GlassNews', 'glassnews.db') },
      logLines: [`token=${token}`, `home=${home}`],
      generatedAt: '2026-12-18T00:00:00.000Z',
    })
    for (const output of [bundle.json, bundle.markdown]) {
      expect(output).not.toContain(token)
      expect(output).not.toContain(home)
      expect(output.toLowerCase()).not.toContain('ghp_')
    }
    expect(bundle.markdown).toContain('# GlassNews 脱敏诊断包')
    expect(bundle.markdown).toContain('Schema 版本：22')
  })

  it('sanitizeUserPaths replaces Windows and POSIX home paths', () => {
    const home = homedir()
    expect(sanitizeUserPaths(join(home, 'secret.txt'))).toContain('<user>')
    expect(sanitizeUserPaths('C:\\Users\\alice\\AppData\\GlassNews')).toContain('<user>')
  })
})
