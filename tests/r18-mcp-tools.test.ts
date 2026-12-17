import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { runCli } from '../cli/index'
import { migrateDatabase } from '../electron/backend/database'
import { computeAndStoreTopicProvenanceAndRumor } from '../electron/backend/rumor-engine'
import { GlassNewsCoreService } from '../electron/mcp/core-service'
import { MCP_RESOURCE_DEFINITIONS, MCP_TOOL_DEFINITIONS, getMcpToolDefinition } from '../electron/mcp/tools-registry'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

class CaptureWriter {
  text = ''
  write(chunk: string | Uint8Array): boolean {
    this.text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    return true
  }
}

function createV17Fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r18-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  const now = new Date('2026-12-17T12:00:00.000Z')
  const nowIso = now.toISOString()
  const tBefore = new Date(now.getTime() - 3 * 3_600_000).toISOString()
  const tAfter = new Date(now.getTime() - 1 * 3_600_000).toISOString()
  try {
    migrateDatabase(db)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES ('topic-r18', '芯片新品发布传闻获官方确认', '多源对照', '[]', 'tech', 88, 0, '', '[]', ?)
    `).run(nowIso)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-1', ?, 'weibo', 'cn', '网传某芯片厂商将于下周发布新品', '消息人士称新品已量产', ?, ?, 'h1', '{}', 'neutral', 'source-published', '微博')
    `).run(makeUrl('weibo.com', 'r18-1'), tBefore, tBefore)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-2', ?, 'reuters', 'global', '芯片厂商官方确认下周召开新品发布会', '据路透社报道，公司已正式宣布发布会日程', ?, ?, 'h2', '{}', 'neutral', 'source-published', 'Reuters')
    `).run(makeUrl('reuters.com', 'r18-2'), tAfter, tAfter)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-r18', 'src-1')
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-r18', 'src-2')
    computeAndStoreTopicProvenanceAndRumor(db, 'topic-r18', nowIso)
  } finally {
    db.close()
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ sources: { networkMode: 'cn-direct' } }), 'utf8')
  return {
    dir,
    nowMs: now.getTime(),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

describe('R18 MCP / CLI · 38 tools registry and 3 R18 read-only tools', () => {
  it('registers 46 tools (33 read / 10 write / 1 webhook / 2 ai) and 8 resources', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(46)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'read')).toHaveLength(33)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(8)
    for (const name of ['list_rumors', 'get_topic_provenance', 'get_source_quality']) {
      const def = getMcpToolDefinition(name)
      expect(def, name).toBeDefined()
      expect(def?.access).toBe('read')
      expect(def?.inputSchema.additionalProperties).toBe(false)
    }
  })

  it('serves list_rumors, get_topic_provenance and get_source_quality via CoreService and CLI offline', async () => {
    const fixture = createV17Fixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir, now: () => fixture.nowMs })

      const rumors = await core.callTool('list_rumors', { domain: 'tech-ai', status: 'confirmed', hours: 72 })
      expect(rumors.ok).toBe(true)
      if (rumors.ok) {
        const data = rumors.data as { total: number; disclaimer: string; items: Array<{ topicId: string }> }
        expect(data.total).toBe(1)
        expect(data.items[0].topicId).toBe('topic-r18')
        expect(data.disclaimer).toContain('未经本应用独立核实')
      }

      const prov = await core.callTool('get_topic_provenance', { topicId: 'topic-r18' })
      expect(prov.ok).toBe(true)
      if (prov.ok) {
        const data = prov.data as {
          primaryAndTimeline: { totalSourceCount: number }
          verifiableQuotesAndContrast: unknown
          rumorVerification: { effectiveState: string }
          coverageMeta: { disclaimer: string }
        }
        expect(data.primaryAndTimeline.totalSourceCount).toBe(2)
        expect(data.verifiableQuotesAndContrast).toBeDefined()
        expect(data.rumorVerification.effectiveState).toBe('confirmed')
        expect(data.coverageMeta.disclaimer).toContain('未经本应用独立核实')
      }

      const missing = await core.callTool('get_topic_provenance', { topicId: 'non-existent' })
      expect(missing.ok).toBe(false)
      if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND')

      const quality = await core.callTool('get_source_quality', { days: 30 })
      expect(quality.ok).toBe(true)
      if (quality.ok) {
        const data = quality.data as { windowDays: number; sources: Array<{ platform: string }> }
        expect(data.windowDays).toBe(30)
        expect(data.sources.length).toBeGreaterThanOrEqual(2)
      }

      // CLI contract check
      const stdout = new CaptureWriter()
      const stderr = new CaptureWriter()
      const code = await runCli(['provenance', 'topic-r18', '--data-dir', fixture.dir, '--format', 'json'], { stdout, stderr })
      expect(code).toBe(0)
      const parsed = JSON.parse(stdout.text) as { ok: boolean; data: { topicId: string } }
      expect(parsed.ok).toBe(true)
      expect(parsed.data.topicId).toBe('topic-r18')
    } finally {
      fixture.cleanup()
    }
  })
})
