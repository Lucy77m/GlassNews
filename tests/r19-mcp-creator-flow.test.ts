import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { mapCliCommand, parseCliArgs } from '../cli/index'
import { migrateDatabase } from '../electron/backend/database'
import { addDossierItem, createDossier } from '../electron/backend/dossier-store'
import { GlassNewsCoreService } from '../electron/mcp/core-service'
import { createMcpProtocolHandler } from '../electron/mcp/protocol'
import {
  getMcpPromptDefinition,
  getMcpToolDefinition,
  MCP_PROMPT_DEFINITIONS,
  MCP_RESOURCE_DEFINITIONS,
  MCP_TOOL_DEFINITIONS,
} from '../electron/mcp/tools-registry'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

function createR19McpFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'gn-r19-mcp-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  const nowIso = '2026-12-17T12:00:00.000Z'
  let dossierId = ''
  try {
    migrateDatabase(db)
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES ('topic-c1', '开源推理模型基准突破', '多源对照摘要', '[]', 'ai', 90, 0, '', '[]', ?)
    `).run(nowIso)
    db.prepare(`
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      VALUES ('src-c1', ?, 'github', 'global', 'Open inference benchmark report', '吞吐提升 2.4 倍', ?, ?, 'hc1', '{}', 'neutral', 'source-published', 'GitHub')
    `).run(makeUrl('github.com', 'org/repo'), nowIso, nowIso)
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-c1', 'src-c1')

    const d = createDossier(db, {
      title: '开源推理模型深度选题',
      angleNote: '对照基准测试复现性',
      targetPlatform: 'wechat',
      status: 'researching',
      tags: ['AI', '开源'],
    })
    dossierId = d.id
    addDossierItem(db, dossierId, { itemKind: 'topic', entityId: 'topic-c1', title: '开源推理模型基准突破' })
  } finally {
    db.close()
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: false } }), 'utf8')
  return {
    dir,
    dossierId,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

describe('R19 Wave W6 · MCP 46 tools / 8 resources / 6 prompts, write-gating & CLI', () => {
  it('declares 46 tools (33 read / 10 write / 1 webhook / 2 ai), 8 resources and 6 prompts', () => {
    expect(MCP_TOOL_DEFINITIONS).toHaveLength(46)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'read')).toHaveLength(33)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'write')).toHaveLength(10)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'webhook')).toHaveLength(1)
    expect(MCP_TOOL_DEFINITIONS.filter((t) => t.access === 'ai')).toHaveLength(2)
    expect(MCP_RESOURCE_DEFINITIONS).toHaveLength(8)
    expect(MCP_RESOURCE_DEFINITIONS.some((r) => r.uri === 'glassnews://dossiers')).toBe(true)
    expect(MCP_RESOURCE_DEFINITIONS.some((r) => r.uri === 'glassnews://watches')).toBe(true)
    expect(MCP_PROMPT_DEFINITIONS).toHaveLength(6)

    for (const p of ['wechat_article', 'bilibili_script', 'xiaohongshu_cards', 'fact_check_dossier', 'blindspot_analysis']) {
      expect(getMcpPromptDefinition(p), p).toBeDefined()
    }
    const expDef = getMcpToolDefinition('export_dossier_to_vault')
    expect(expDef?.access).toBe('write')
    expect(expDef?.inputSchema.additionalProperties).toBe(false)
    expect(Object.keys((expDef?.inputSchema.properties as Record<string, unknown>) ?? {})).not.toContain('path')
  })

  it('serves prompts/list, prompts/get, glassnews://dossiers, dossier read tools and gates writes', async () => {
    const fixture = createR19McpFixture()
    try {
      const core = new GlassNewsCoreService({ dataDir: fixture.dir })
      const handler = createMcpProtocolHandler({ core })

      const initRes = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
      expect((initRes?.result as { capabilities?: { prompts?: unknown } })?.capabilities?.prompts).toEqual({ listChanged: false })

      const listPrompts = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'prompts/list', params: {} })
      expect(((listPrompts?.result as { prompts: unknown[] })?.prompts)).toHaveLength(6)

      const gotPrompt = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'prompts/get',
        params: { name: 'wechat_article', arguments: { dossierId: fixture.dossierId } },
      })
      const messages = (gotPrompt?.result as { messages?: Array<{ content?: { text?: string } }> })?.messages ?? []
      expect(messages).toHaveLength(1)
      expect(messages[0].content?.text).toContain('开源推理模型深度选题')

      // fact_check_dossier must include saved draftMarkdown when present
      const dbUpdate = new DatabaseSync(join(fixture.dir, 'glassnews.db'))
      try {
        dbUpdate
          .prepare('UPDATE topic_dossiers SET draft_markdown = ? WHERE id = ?')
          .run('草稿声明：该开源模型吞吐提升了 2.4 倍 [1]。', fixture.dossierId)
      } finally {
        dbUpdate.close()
      }
      const fcPrompt = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'prompts/get',
        params: { name: 'fact_check_dossier', arguments: { dossierId: fixture.dossierId } },
      })
      const fcMessages = (fcPrompt?.result as { messages?: Array<{ content?: { text?: string } }> })?.messages ?? []
      expect(fcMessages).toHaveLength(1)
      expect(fcMessages[0].content?.text).toContain('### 待核查草稿')
      expect(fcMessages[0].content?.text).toContain('该开源模型吞吐提升了 2.4 倍 [1]')

      const resRead = await core.readResource('glassnews://dossiers')
      expect(resRead.ok).toBe(true)

      const listRes = await core.callTool('list_dossiers', { status: 'researching' })
      expect(listRes.ok).toBe(true)
      if (listRes.ok) {
        expect((listRes.data as { total: number }).total).toBe(1)
      }

      const packetRes = await core.callTool('get_dossier_packet', { dossierId: fixture.dossierId })
      expect(packetRes.ok).toBe(true)

      const briefRes = await core.callTool('build_creator_brief', {
        dossierId: fixture.dossierId,
        platform: 'wechat',
        format: 'wechat-html',
      })
      expect(briefRes.ok).toBe(true)
      if (briefRes.ok) {
        const d = briefRes.data as { safeHtml?: string }
        expect(d.safeHtml).toBeTruthy()
        expect(d.safeHtml).not.toMatch(/<a\b/i)
      }

      const bibRes = await core.callTool('build_creator_brief', {
        dossierId: fixture.dossierId,
        format: 'bibtex',
      })
      expect(bibRes.ok).toBe(true)

      // Write-gating check
      const saveBlocked = await core.callTool('save_dossier', { title: '未授权写入' })
      expect(saveBlocked.ok).toBe(false)
      if (!saveBlocked.ok) expect(saveBlocked.error.code).toBe('WRITE_DISABLED')

      const exportBlocked = await core.callTool('export_dossier_to_vault', { dossierId: fixture.dossierId })
      expect(exportBlocked.ok).toBe(false)
      if (!exportBlocked.ok) expect(exportBlocked.error.code).toBe('WRITE_DISABLED')
    } finally {
      fixture.cleanup()
    }
  })

  it('delegates topicId lookup to buildDossierPacketForTopic (filters reprints and preserves excerpts/authors/angleNote)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-mcp-topic-'))
    const dbPath = join(dir, 'glassnews.db')
    const db = new DatabaseSync(dbPath)
    const nowIso = '2026-12-17T12:00:00.000Z'
    try {
      migrateDatabase(db)
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('topic-t1', '芯片良率最新进展', '多源实测良率达到 72%，官方尚未发布季度财报', '[]', 'tech', 88, 0, '', '[]', ?)
      `).run(nowIso)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, author_handle)
        VALUES ('src-orig', ?, 'reuters', 'global', 'Primary fab yield report', '第一手产线良率实测摘要 72%', ?, ?, 'h-orig', '{}', 'neutral', 'source-published', 'Reuters', '@reuters_tech')
      `).run(makeUrl('reuters.com', 'tech/fab-yield'), nowIso, nowIso)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('src-reprint', ?, 'weibo', 'cn', '转发：芯片良率消息', '二手搬运内容', ?, ?, 'h-reprint', '{}', 'neutral', 'observed-only', '微博热搜')
      `).run(makeUrl('weibo.com', 'reprint/fab-yield'), nowIso, nowIso)
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-t1', 'src-orig')
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-t1', 'src-reprint')
      db.prepare(`
        INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
        VALUES
          ('src-orig', '0000000000000001', 'rg-fab', 0, 'earliest_observed', 'none', ?),
          ('src-reprint', '0000000000000001', 'rg-fab', 1, 'syndicated_reprint', 'none', ?)
      `).run(nowIso, nowIso)
      db.close()

      writeFileSync(join(dir, 'settings.json'), JSON.stringify({ agentApi: { allowWrites: false } }), 'utf8')
      const core = new GlassNewsCoreService({ dataDir: dir })

      const packetRes = await core.callTool('get_dossier_packet', { topicId: 'topic-t1' })
      expect(packetRes.ok).toBe(true)
      if (packetRes.ok) {
        const packet = packetRes.data as {
          dossier: { angleNote: string }
          sources: Array<{ sourceId: string; excerpt: string; authorHandle?: string; isReprint: boolean }>
          reprintCollapsedCount: number
        }
        expect(packet.dossier.angleNote).toBe('多源实测良率达到 72%，官方尚未发布季度财报')
        expect(packet.reprintCollapsedCount).toBe(1)
        expect(packet.sources.map((s) => s.sourceId)).toEqual(['src-orig'])
        expect(packet.sources[0].excerpt).toContain('72%')
        expect(packet.sources[0].authorHandle).toBe('@reuters_tech')
      }

      const briefRes = await core.callTool('build_creator_brief', {
        topicId: 'topic-t1',
        platform: 'wechat',
        format: 'markdown',
      })
      expect(briefRes.ok).toBe(true)
      if (briefRes.ok) {
        const brief = briefRes.data as { content: string }
        expect(brief.content).toContain('Primary fab yield report')
        expect(brief.content).not.toContain('转发：芯片良率消息')
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('maps R19 CLI commands cleanly', () => {
    expect(mapCliCommand(parseCliArgs(['dossiers', '--status', 'drafting']))?.tool).toBe('list_dossiers')
    expect(mapCliCommand(parseCliArgs(['dossier', 'dos-1']))?.tool).toBe('get_dossier_packet')
    expect(mapCliCommand(parseCliArgs(['brief', 'dos-1', '--platform', 'bilibili', '--brief-format', 'markdown']))?.tool).toBe('build_creator_brief')
    expect(mapCliCommand(parseCliArgs(['dossier-save', '--title', '新选题', '--topics', 't1,t2']))?.tool).toBe('save_dossier')
    expect(mapCliCommand(parseCliArgs(['dossier-export', 'dos-1', '--platform', 'research']))?.tool).toBe('export_dossier_to_vault')
  })
})
