import { describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { LocalSyncEnvelope } from '@/contracts/r21'
import { InMemoryMobileRepository, type MobileRepository, type MobileSourceRow, type MobileTopicRow } from '@/mobile/storage'
import {
  addMobileDossierItem,
  buildMobileDossierCardSpecs,
  buildMobileDossierPacket,
  createMobileDossier,
  deleteMobileDossier,
  exportMobileDossierCitations,
  listMobileDossiers,
  runMobileDossierSelfCheck,
  rumorRiskLabel,
  updateMobileDossier,
} from '@/mobile/engine/dossier-service'
import {
  applyMobileSyncEnvelope,
  buildMobileSyncEnvelope,
} from '@/mobile/engine/webdav-sync-service'
import {
  applyLocalSyncEnvelope,
  buildLocalSyncEnvelope,
} from '../electron/backend/local-sync-merge'
import { hasHonestPublicationDate } from '@/lib/citation-export'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(overrides: Partial<MobileSourceRow> & { id: string; title: string; excerpt: string }): MobileSourceRow {
  return {
    id: overrides.id,
    url: overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    normalized_url: overrides.normalized_url ?? overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    platform: overrides.platform ?? 'cls',
    region: overrides.region ?? 'cn',
    detected_lang: 'zh-CN',
    title: overrides.title,
    excerpt: overrides.excerpt,
    author_handle: '',
    published_at: overrides.published_at ?? null,
    source_updated_at: null,
    captured_at: overrides.captured_at ?? '2026-06-20T00:00:00.000Z',
    time_basis: overrides.time_basis ?? 'unknown',
    category: overrides.category ?? 'finance',
    source_rank: overrides.source_rank ?? 1,
    heat_raw: '100',
    network_tier: 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: overrides.source_label ?? 'CLS',
    content_hash: overrides.content_hash ?? overrides.id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '摘要',
    category: 'tech',
    tags_json: '[]',
    heat_index: 80,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: '2026-06-20T00:00:00.000Z',
  }
}

function createDesktopDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE sync_tombstones (entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at TEXT NOT NULL, device_id TEXT NOT NULL, PRIMARY KEY(entity_kind, entity_id));
    CREATE TABLE topic_dossiers (id TEXT PRIMARY KEY, title TEXT, angle TEXT, status TEXT, target_platform TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE dossier_items (id TEXT PRIMARY KEY, dossier_id TEXT, item_kind TEXT, entity_id TEXT, url TEXT, title TEXT, excerpt TEXT, user_note TEXT, sort_order INTEGER, added_at TEXT);
    CREATE TABLE dossier_drafts (id TEXT PRIMARY KEY, dossier_id TEXT, mode TEXT, target_platform TEXT, provider_id TEXT, provider_kind TEXT, model TEXT, status TEXT, token_budget INTEGER, tokens_used INTEGER, usage_estimated INTEGER, payload_json TEXT, error_code TEXT, error_message TEXT, started_at TEXT, completed_at TEXT, duration_ms INTEGER);
  `)
  return db
}

describe('Mobile Stage A3 W6 — R19 cross-device dossiers, academic citations & 3:4 cards', () => {
  it('exchanges dossier / dossier_item natively in both directions and keeps dossier_draft as passthrough', async () => {
    // ---- Desktop -> Mobile ----
    const db = createDesktopDb()
    db.prepare(`INSERT INTO topic_dossiers (id, title, angle, status, target_platform, created_at, updated_at) VALUES (?,?,?,?,?,?,?)`).run(
      'dos-1', 'AI 芯片供应链', '产业观察', 'drafting', 'wechat', '2026-06-01T00:00:00.000Z', '2026-06-02T00:00:00.000Z',
    )
    db.prepare(`INSERT INTO dossier_items (id, dossier_id, item_kind, entity_id, url, title, excerpt, user_note, sort_order, added_at) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      'di-1', 'dos-1', 'saved', 'saved-1', mkUrl('example.com', '/story'), 'TSMC Q3', '产能', 'note-x', 0, '2026-06-02T00:00:00.000Z',
    )
    db.prepare(`INSERT INTO dossier_drafts (id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status, token_budget, tokens_used, usage_estimated, payload_json, error_code, error_message, started_at, completed_at, duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'dd-1', 'dos-1', 'ai_outline', 'wechat', '', '', '', 'completed', 0, 0, 0, '{"outline":"x"}', null, null, '2026-06-02T00:00:00.000Z', '2026-06-02T00:01:00.000Z', 60000,
    )
    const desktopEnv = buildLocalSyncEnvelope(db, { deviceId: 'desktop-1' })
    expect(desktopEnv.entities.some((e) => e.kind === 'dossier' && e.id === 'dos-1')).toBe(true)
    expect(desktopEnv.entities.some((e) => e.kind === 'dossier_item' && e.id === 'di-1')).toBe(true)
    expect(desktopEnv.entities.some((e) => e.kind === 'dossier_draft' && e.id === 'dd-1')).toBe(true)

    const mobileRepo = new InMemoryMobileRepository()
    await mobileRepo.init()
    await applyMobileSyncEnvelope(mobileRepo, desktopEnv)
    expect((await mobileRepo.getTopicDossier('dos-1'))?.title).toBe('AI 芯片供应链')
    expect((await mobileRepo.listDossierItems('dos-1')).some((i) => i.id === 'di-1')).toBe(true)
    // dossier_draft is preserved as a lossless passthrough, never a first-class table
    const passthrough = await mobileRepo.listSyncPassthroughEntities()
    expect(passthrough.map((p) => p.entity_kind)).toEqual(['dossier_draft'])

    // ---- Mobile -> Desktop back ----
    await mobileRepo.upsertTopicDossier({ id: 'dos-2', title: '手机端选题', angle: '快评', status: 'researching', target_platform: 'xiaohongshu', created_at: '2026-06-03T00:00:00.000Z', updated_at: '2026-06-04T00:00:00.000Z' })
    await mobileRepo.upsertDossierItem({ id: 'di-2', dossier_id: 'dos-2', item_kind: 'topic', entity_id: 'topic-x', url: null, title: '手机素材', excerpt: '要点', user_note: '', sort_order: 0, added_at: '2026-06-04T00:00:00.000Z' })
    await mobileRepo.upsertSyncPassthroughEntity({ entity_kind: 'dossier_draft', entity_id: 'dd-2', updated_at: '2026-06-04T00:00:00.000Z', device_id: 'phone-1', payload_json: JSON.stringify({ dossierId: 'dos-2', mode: 'ai_outline', targetPlatform: 'xiaohongshu', status: 'completed', payloadJson: '{}', startedAt: '2026-06-04T00:00:00.000Z' }) })

    const mobileEnv = await buildMobileSyncEnvelope(mobileRepo, { deviceId: 'phone-1' })
    expect(mobileEnv.entities.some((e) => e.kind === 'dossier' && e.id === 'dos-2')).toBe(true)
    expect(mobileEnv.entities.some((e) => e.kind === 'dossier_item' && e.id === 'di-2')).toBe(true)
    expect(mobileEnv.entities.some((e) => e.kind === 'dossier_draft' && e.id === 'dd-2')).toBe(true)

    const db2 = createDesktopDb()
    applyLocalSyncEnvelope(db2, mobileEnv)
    const dossierRow = db2.prepare('SELECT title, angle, status, target_platform FROM topic_dossiers WHERE id = ?').get('dos-2') as Record<string, unknown>
    expect(dossierRow.title).toBe('手机端选题')
    expect(dossierRow.angle).toBe('快评')
    expect(dossierRow.status).toBe('researching')
    expect(dossierRow.target_platform).toBe('xiaohongshu')
    const itemRow = db2.prepare('SELECT title, item_kind FROM dossier_items WHERE id = ?').get('di-2') as Record<string, unknown>
    expect(itemRow.title).toBe('手机素材')
    expect(itemRow.item_kind).toBe('topic')
    const draftRow = db2.prepare('SELECT mode, target_platform FROM dossier_drafts WHERE id = ?').get('dd-2') as Record<string, unknown>
    expect(draftRow.mode).toBe('ai_outline')
    expect(draftRow.target_platform).toBe('xiaohongshu')

    db.close()
    db2.close()
  })

  it('builds a dossier packet with rumor risk flags, honest citations and a risk-bannered 3:4 card', async () => {
    const repo: MobileRepository = new InMemoryMobileRepository()
    await repo.init()
    // One source with trusted publish time, one with unknown time
    await repo.upsertSources([
      makeSource({ id: 'src-known', title: '芯片出货量', excerpt: '芯片出货量为100万片。', time_basis: 'published', published_at: '2026-05-01T00:00:00.000Z' }),
      makeSource({ id: 'src-unknown', title: '网传某公司将裁员', excerpt: '网传某科技公司将裁员。', time_basis: 'unknown' }),
    ])
    await repo.replaceTopicsAndLinks(
      [makeTopic('topic-1', 'AI 芯片与裁员传闻')],
      [
        { topic_id: 'topic-1', source_id: 'src-known' },
        { topic_id: 'topic-1', source_id: 'src-unknown' },
      ],
    )
    await repo.upsertTopicRumorState({
      topic_id: 'topic-1',
      auto_state: 'unverified',
      effective_state: 'unverified',
      user_override_state: null,
      user_override_note: '',
      user_override_at: null,
      rumor_domain: 'tech-ai',
      before_source_id: 'src-unknown',
      before_snippet: '网传某科技公司将裁员',
      after_source_id: null,
      after_snippet: null,
      transitioned_at: null,
      updated_at: '2026-06-20T00:00:00.000Z',
    })

    const dossier = await createMobileDossier(repo, { title: 'AI 芯片选题', angleNote: '产业观察' })
    const updated = await updateMobileDossier(repo, dossier.id, { status: 'researching' })
    expect(updated?.status).toBe('researching')
    await addMobileDossierItem(repo, dossier.id, { itemKind: 'topic', entityId: 'topic-1', title: 'AI 芯片与裁员传闻', excerpt: '摘要' })

    const summaries = await listMobileDossiers(repo)
    expect(summaries[0]?.topicCount).toBe(1)

    const packet = await buildMobileDossierPacket(repo, dossier.id)
    expect(packet).not.toBeNull()
    expect(packet!.sources.length).toBe(2)
    expect(packet!.hasUnverifiedOrDebunked).toBe(true)
    expect(packet!.rumorAlerts.length).toBeGreaterThanOrEqual(1)

    // Citation honesty: the unknown-time source must NOT carry a fabricated publication date
    const unknownSource = packet!.sources.find((s) => s.sourceId === 'src-unknown')!
    const knownSource = packet!.sources.find((s) => s.sourceId === 'src-known')!
    expect(hasHonestPublicationDate(unknownSource)).toBe(false)
    expect(hasHonestPublicationDate(knownSource)).toBe(true)
    const gbt = await exportMobileDossierCitations(repo, dossier.id, 'gbt7714')
    expect(gbt).not.toBeNull()
    expect(gbt!.content).toContain('发布时间未知')
    // The unknown-time source must not fabricate a publication-date segment like (2026-05-01)[...]
    const unknownLine = gbt!.content.split('\n').find((line) => line.includes('网传某公司将裁员'))
    expect(unknownLine).toBeTruthy()
    expect(unknownLine).not.toMatch(/\(\d{4}-\d{2}-\d{2}\)\[/)

    // 3:4 card specs must carry a rumor/debunk banner when hasUnverifiedOrDebunked
    const specs = await buildMobileDossierCardSpecs(repo, dossier.id)
    expect(specs.length).toBeGreaterThan(0)
    expect(specs[0]?.rumorBanner).toBeTruthy()

    const selfCheck = await runMobileDossierSelfCheck(repo, dossier.id, '# 草稿\n根据 [1] 芯片出货量为100万片。')
    expect(selfCheck).not.toBeNull()

    expect(rumorRiskLabel('unverified')).toBe('传闻待证')
    expect(rumorRiskLabel('debunked')).toBe('已辟谣')
    expect(rumorRiskLabel('none')).toBe('')

    await deleteMobileDossier(repo, dossier.id)
    expect(await repo.getTopicDossier(dossier.id)).toBeNull()
    expect((await repo.listTombstones()).some((t) => t.entity_kind === 'dossier' && t.entity_id === dossier.id)).toBe(true)
  })
})
