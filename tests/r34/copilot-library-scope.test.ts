import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { askLocalLibrary } from '../../electron/backend/library-qa'
import { askLocalCopilot } from '../../electron/backend/copilot-runner'
import { upsertSearchDoc } from '../../electron/backend/search-documents'

const NOW = '2026-12-21T10:00:00.000Z'
const urlOf = (host: string, path: string) => ['https:', '', host, path].join('/')

function createLibraryScopeDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)

  // Flood with 25 noisy hot topics mentioning "量子计算" to ensure library scope is NOT diluted
  for (let i = 1; i <= 25; i += 1) {
    const tid = `topic-noise-${i}`
    const title = `热榜快讯 #${i}：量子计算概念股异动涨停`
    db.prepare(`
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      VALUES (?, ?, '市场热榜噪声消息', '["量子计算"]', 'finance', ?, 0, '', '[]', ?)
    `).run(tid, title, 100 - i, NOW)
    upsertSearchDoc({
      docId: `topic:${tid}`,
      kind: 'topic',
      entityId: tid,
      title,
      body: '市场热榜噪声消息 量子计算 炒作',
      updatedAt: NOW,
    }, db)
  }

  // Personal knowledge assets mentioning "量子计算"
  db.prepare(`
    INSERT INTO article_highlights(
      id, article_url, normalized_url, article_title, platform, source_label,
      block_index, start_offset, end_offset, quote_text, note, color, category, created_at, updated_at
    ) VALUES ('hl-quantum', ?, ?, '量子计算纠错里程碑', 'rss', 'Nature Digest', 1, 0, 24, '表面码逻辑错误率首次低于阈值', '关键物理门槛', 'amber', 'insight', ?, ?)
  `).run(urlOf('science.example.com', 'qec'), urlOf('science.example.com', 'qec'), NOW, NOW)

  db.prepare(`
    INSERT INTO local_imported_docs(id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, page_count, source_meta_json, created_at, updated_at)
    VALUES ('doc-quantum-pdf', 'local-doc://doc-quantum-pdf', 'qec.pdf', 'pdf', '量子计算容错架构白皮书.pdf', '[]', '量子计算容错架构在 105 物理量子比特芯片上实现指数级错误抑制。', 8192, 'Quantum Lab', 18, '{}', ?, ?)
  `).run(NOW, NOW)

  db.prepare(`
    INSERT INTO topic_dossiers(id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
    VALUES ('dos-quantum', '量子计算商业化路线选题单', '追踪逻辑比特数与退相干时间', 'research', 'researching', '["量子计算"]', '', ?, ?)
  `).run(NOW, NOW)

  db.prepare(`
    INSERT INTO dossier_items(id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at)
    VALUES
      ('di-q1', 'dos-quantum', 'highlight', 'hl-quantum', '量子计算纠错里程碑', ?, '表面码逻辑错误率首次低于阈值', '放在第一节', 0, ?),
      ('di-q2', 'dos-quantum', 'local_doc', 'doc-quantum-pdf', '量子计算容错架构白皮书.pdf', 'local-doc://doc-quantum-pdf', '105 物理量子比特错误抑制', '引用图 3 数据', 1, ?)
  `).run(urlOf('science.example.com', 'qec'), NOW, NOW)

  // Saved article in workspace_state
  db.prepare(`INSERT OR REPLACE INTO workspace_state(id, payload, updated_at) VALUES (1, ?, ?)`).run(
    JSON.stringify({
      savedArticles: [
        {
          url: urlOf('saved.example.com', 'quantum-cryo'),
          title: '量子计算低温测控系统拆解',
          excerpt: '稀释制冷机与低温 CMOS 线路的工程瓶颈',
          note: '供应链核心环节',
          sourceLabel: '收藏长文',
          savedAt: NOW,
        },
      ],
    }),
    NOW,
  )

  return db
}

describe('R34 W3 · Copilot 4-Scope Switch (library & dossier) and In-App Citation Metadata', () => {
  it('library scope searches exclusively personal highlights, local docs, dossiers and saved articles without trending noise', () => {
    const db = createLibraryScopeDb()
    try {
      const res = askLocalLibrary(db, {
        query: '量子计算',
        scopeKind: 'library',
      }, NOW)

      expect(res.citations.length).toBeGreaterThanOrEqual(4)
      // ZERO trending noise topics or hot sources allowed in library scope!
      expect(res.citations.every((c) => c.kind !== 'topic' && c.kind !== 'source')).toBe(true)
      expect(res.citations.some((c) => c.title.includes('热榜快讯'))).toBe(false)

      // Includes highlight, local_doc, dossier, and saved article with in-app jump metadata
      const hl = res.citations.find((c) => c.kind === 'highlight')
      const doc = res.citations.find((c) => c.kind === 'local_doc')
      const dos = res.citations.find((c) => c.kind === 'dossier')
      const saved = res.citations.find((c) => c.kind === 'article' && c.url?.includes('quantum-cryo'))
      expect(hl?.highlightId).toBe('hl-quantum')
      expect(doc?.localDocId).toBe('doc-quantum-pdf')
      expect(doc?.url).toBe('local-doc://doc-quantum-pdf')
      expect(dos?.dossierId).toBe('dos-quantum')
      expect(saved).toBeDefined()
    } finally {
      db.close()
    }
  })

  it('dossier scope loads all bound items and linked highlights/local docs for that specific dossier', () => {
    const db = createLibraryScopeDb()
    try {
      const res = askLocalLibrary(db, {
        query: '错误抑制与低温',
        scopeKind: 'dossier',
        scopeEntityId: 'dos-quantum',
      }, NOW)

      expect(res.citations.length).toBeGreaterThanOrEqual(2)
      expect(res.citations.some((c) => c.dossierId === 'dos-quantum')).toBe(true)
      expect(res.citations.some((c) => c.highlightId === 'hl-quantum')).toBe(true)
      expect(res.citations.some((c) => c.localDocId === 'doc-quantum-pdf')).toBe(true)
      expect(res.citations.some((c) => c.title.includes('热榜快讯'))).toBe(false)
    } finally {
      db.close()
    }
  })

  it('persists library and dossier scopes in copilot_sessions via askLocalCopilot', () => {
    const db = createLibraryScopeDb()
    try {
      const libRes = askLocalCopilot(db, { query: '量子计算', scopeKind: 'library' }, { now: NOW })
      expect(libRes.ok).toBe(true)
      expect(libRes.session.scopeKind).toBe('library')
      expect(libRes.result.citations.some((c) => c.localDocId === 'doc-quantum-pdf')).toBe(true)

      const dosRes = askLocalCopilot(db, {
        query: '纠错',
        scopeKind: 'dossier',
        scopeEntityId: 'dos-quantum',
      }, { now: NOW })
      expect(dosRes.ok).toBe(true)
      expect(dosRes.session.scopeKind).toBe('dossier')
      expect(dosRes.session.scopeEntityId).toBe('dos-quantum')
    } finally {
      db.close()
    }
  })
})
