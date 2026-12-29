import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import {
  addDossierItem,
  buildDossierPacket,
  createDossier,
  getDossier,
  listDossierDrafts,
  listDossiers,
  reorderDossierItems,
} from '../electron/backend/dossier-store'
import { healInterruptedDossierDrafts, migrateDossiers } from '../electron/backend/migrations/r19-schema'
import { collectProtectedEntities } from '../electron/backend/storage-maintenance'
import { BACKUP_SCHEMA_VERSION, stripSecretsDeep } from '../electron/backup-service'

const makeUrl = (host: string, path: string) => ['https:', '', host, path].join('/')

describe('R19 Wave W1 · SQLite v18 migration, self-heal, retention protection & Backup v4', () => {
  it('migrates cleanly to schema v18 idempotently and self-heals running drafts to aborted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-v18-'))
    const dbPath = join(dir, 'glassnews.db')
    const db = new DatabaseSync(dbPath)
    try {
      migrateDatabase(db)
      const vRow = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get() as { value: string }
      expect(vRow.value).toBe('25')

      // Idempotent second call
      migrateDatabase(db)
      migrateDossiers(db)

      const dossier = createDossier(db, {
        title: 'AI 芯片出口管制专题',
        angleNote: '聚焦供应链一手信源',
        targetPlatform: 'wechat',
        status: 'researching',
        tags: ['AI', '芯片'],
      })
      expect(dossier.id).toBeTruthy()
      expect(getDossier(db, dossier.id)?.title).toBe('AI 芯片出口管制专题')

      // Insert a stale running draft and verify startup self-heal marks it aborted
      const nowIso = new Date().toISOString()
      db.prepare(`
        INSERT INTO dossier_drafts(id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status, tokens_used, usage_estimated, started_at)
        VALUES ('draft-stale', ?, 'ai_outline', 'wechat', 'openai', 'openai-compatible', 'gpt-4o-mini', 'running', 0, 0, ?)
      `).run(dossier.id, nowIso)

      healInterruptedDossierDrafts(db)
      const drafts = listDossierDrafts(db, dossier.id)
      expect(drafts).toHaveLength(1)
      expect(drafts[0].status).toBe('aborted')
      expect(drafts[0].errorCode).toBe('aborted')
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('protects dossier-referenced topics from storage retention pruning and builds ordered packets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-protect-'))
    const dbPath = join(dir, 'glassnews.db')
    const db = new DatabaseSync(dbPath)
    try {
      migrateDatabase(db)
      const oldIso = '2025-01-01T00:00:00.000Z'
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('topic-protected', '受保护的历史选题议题', '摘要', '[]', 'tech', 75, 0, '', '[]', ?)
      `).run(oldIso)
      db.prepare(`
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        VALUES ('topic-prunable', '可清理的历史议题', '摘要', '[]', 'tech', 40, 0, '', '[]', ?)
      `).run(oldIso)
      db.prepare(`
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        VALUES ('src-p1', ?, 'reuters', 'global', '一手报道标题', '关键数据 42% 增长', ?, ?, 'hp1', '{}', 'neutral', 'source-published', 'Reuters')
      `).run(makeUrl('reuters.com', 'p1'), oldIso, oldIso)
      db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-protected', 'src-p1')

      const dossier = createDossier(db, { title: '长期研究档案', targetPlatform: 'research' })
      const itemA = addDossierItem(db, dossier.id, {
        itemKind: 'topic',
        entityId: 'topic-protected',
        title: '受保护的历史选题议题',
      })
      const itemB = addDossierItem(db, dossier.id, {
        itemKind: 'note',
        entityId: 'note-1',
        title: '编辑备注',
        userNote: '需核对财报原文',
      })
      reorderDossierItems(db, dossier.id, [itemB.id, itemA.id])

      const protectedSet = collectProtectedEntities(db)
      expect(protectedSet.topicIds.has('topic-protected')).toBe(true)
      expect(protectedSet.topicIds.has('topic-prunable')).toBe(false)

      const packet = buildDossierPacket(db, dossier.id)
      expect(packet).not.toBeNull()
      expect(packet!.items[0].id).toBe(itemB.id)
      expect(packet!.sources).toHaveLength(1)
      expect(packet!.notes).toHaveLength(1)
      expect(listDossiers(db)).toHaveLength(1)
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps BACKUP_SCHEMA_VERSION = 4 and strips SiYuan token fields on backup export', () => {
    expect(BACKUP_SCHEMA_VERSION).toBe(4)
    const sanitized = stripSecretsDeep({
      vault: {
        directory: 'D:/Notes',
        siyuan: {
          enabled: true,
          baseUrl: ['http:', '', '127.0.0.1:6806'].join('/'),
          notebookId: 'nb-1',
          basePath: '/GlassNews/Dossiers',
          apiToken: 'secret-should-be-stripped',
        },
      },
    }) as { vault?: { siyuan?: Record<string, unknown> } }
    expect(sanitized.vault?.siyuan?.apiToken).toBeUndefined()
  })
})
