import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { queryContextRecall } from '../../electron/backend/context-recall'
import { actOnHighlightReview, listDailyHighlightReview } from '../../electron/backend/highlight-review'

const NOW = '2026-12-21T08:00:00.000Z'
const urlOf = (host: string, path: string) => ['https:', '', host, path].join('/')

function createRecallFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)

  // Highlight on another article about DeepSeek + Blackwell
  db.prepare(`
    INSERT INTO article_highlights(
      id, article_url, normalized_url, article_title, platform, source_label,
      block_index, start_offset, end_offset, quote_text, note, color, category, created_at, updated_at
    ) VALUES
      ('hl-related', ?, ?, 'DeepSeek 架构深读', 'rss', '深度观察', 2, 0, 20, 'DeepSeek 推理成本大幅下降 60%', '重点追踪推理芯片成本', 'amber', 'insight', '2026-12-15T10:00:00.000Z', '2026-12-15T10:00:00.000Z'),
      ('hl-current-article', ?, ?, '当前正在读的文章', 'rss', '测试源', 1, 0, 10, 'DeepSeek 当前文章里的摘录应被排除', '当前页自排除', 'amber', 'fact', '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:00.000Z'),
      ('hl-unrelated', ?, ?, '欧洲足球战术复盘', 'rss', '体育周刊', 1, 0, 12, '高位逼抢与中场换位细节', '纯体育笔记', 'pine', 'fact', '2026-12-16T10:00:00.000Z', '2026-12-16T10:00:00.000Z')
  `).run(
    urlOf('blog.example.com', 'deepseek-arch'),
    urlOf('blog.example.com', 'deepseek-arch'),
    urlOf('news.example.com', 'current-deepseek'),
    urlOf('news.example.com', 'current-deepseek'),
    urlOf('sports.example.com', 'football'),
    urlOf('sports.example.com', 'football'),
  )

  // Dossier matching DeepSeek
  db.prepare(`
    INSERT INTO topic_dossiers(id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
    VALUES
      ('dos-ai', 'DeepSeek 开源模型与推理算力专题', '对比英伟达与国产芯片部署成本', 'research', 'researching', '["DeepSeek","推理"]', '', '2026-12-14T10:00:00.000Z', '2026-12-19T10:00:00.000Z'),
      ('dos-self', '仅包含当前话题自身', '用来测试排除当前话题自身', 'research', 'inbox', '[]', '', '2026-12-20T09:00:00.000Z', '2026-12-20T09:00:00.000Z')
  `).run()

  db.prepare(`
    INSERT INTO dossier_items(id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at)
    VALUES
      ('di-1', 'dos-ai', 'topic', 'topic-other', 'DeepSeek 开源权重更新', ?, '开源推理优化实测', '值得写入报告', 0, '2026-12-18T10:00:00.000Z'),
      ('di-self', 'dos-self', 'topic', 'topic-current', 'DeepSeek 新版本发布', ?, '当前话题自身', '', 0, '2026-12-20T09:00:00.000Z')
  `).run(urlOf('news.example.com', 'other-ds'), urlOf('news.example.com', 'current-deepseek'))

  // Local imported PDF doc matching DeepSeek
  db.prepare(`
    INSERT INTO local_imported_docs(id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, author, page_count, source_meta_json, created_at, updated_at)
    VALUES ('doc-pdf-1', 'local-doc://doc-pdf-1', 'deepseek-r2.pdf', 'pdf', 'DeepSeek R2 技术白皮书.pdf', '[]', '本文分析 DeepSeek 稀疏注意力架构与英伟达集群实测吞吐。', 4096, 'Research Lab', 12, '{}', '2026-12-17T10:00:00.000Z', '2026-12-17T10:00:00.000Z')
  `).run()

  return db
}

function createReviewFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  const insert = db.prepare(`
    INSERT INTO article_highlights(
      id, article_url, normalized_url, article_title, platform, source_label,
      block_index, start_offset, end_offset, quote_text, note, color, category,
      created_at, updated_at, review_count, last_reviewed_at, next_review_at, review_muted
    ) VALUES (?, ?, ?, ?, 'rss', '测试源', 1, 0, 20, ?, ?, 'amber', ?, ?, ?, ?, ?, ?, ?)
  `)
  // 1: insight + note on article A (highest priority)
  insert.run('hl-a1', urlOf('a.com', '1'), urlOf('a.com', '1'), '文章 A', '核心洞察 A1', '重要个人批注', 'insight', '2026-12-10T08:00:00.000Z', '2026-12-10T08:00:00.000Z', 0, null, null, 0)
  // 2: insight + note on SAME article A (should yield to distinct articles in top 3)
  insert.run('hl-a2', urlOf('a.com', '1'), urlOf('a.com', '1'), '文章 A', '核心洞察 A2', '另一条同文批注', 'insight', '2026-12-11T08:00:00.000Z', '2026-12-11T08:00:00.000Z', 0, null, null, 0)
  // 3: fact + note on article B (due now)
  insert.run('hl-b1', urlOf('b.com', '2'), urlOf('b.com', '2'), '文章 B', '关键事实 B1', '核对数据', 'fact', '2026-12-12T08:00:00.000Z', '2026-12-12T08:00:00.000Z', 1, '2026-12-15T08:00:00.000Z', '2026-12-20T08:00:00.000Z', 0)
  // 4: quote no note on article C (due)
  insert.run('hl-c1', urlOf('c.com', '3'), urlOf('c.com', '3'), '文章 C', '原句摘录 C1', '', 'quote', '2026-12-13T08:00:00.000Z', '2026-12-13T08:00:00.000Z', 0, null, null, 0)
  // 5: future scheduled (NOT due yet)
  insert.run('hl-future', urlOf('d.com', '4'), urlOf('d.com', '4'), '文章 D', '未来待复习', '已安排下周', 'insight', '2026-12-14T08:00:00.000Z', '2026-12-14T08:00:00.000Z', 2, '2026-12-20T08:00:00.000Z', '2026-12-27T08:00:00.000Z', 0)
  // 6: muted highlight
  insert.run('hl-muted', urlOf('e.com', '5'), urlOf('e.com', '5'), '文章 E', '已静音摘录', '不再提醒', 'insight', '2026-12-15T08:00:00.000Z', '2026-12-15T08:00:00.000Z', 0, null, null, 1)
  return db
}

describe('R34 W3 · Zero-AI Context Recall & Daily Spaced Highlight Review', () => {
  it('recalls related highlights, dossiers and local docs while strictly excluding current articleUrl and current topicId', () => {
    const db = createRecallFixtureDb()
    try {
      const result = queryContextRecall(db, {
        topicId: 'topic-current',
        articleUrl: urlOf('news.example.com', 'current-deepseek'),
        headline: 'DeepSeek 新版本推理性能评测',
        summary: '业内关注英伟达芯片与开源推理架构成本',
        limit: 6,
      })

      expect(result.items.length).toBeGreaterThanOrEqual(3)
      expect(result.items.length).toBeLessThanOrEqual(6)

      // Must include related highlight, related dossier, and related PDF doc
      const kinds = new Set(result.items.map((item) => item.kind))
      expect(kinds.has('highlight')).toBe(true)
      expect(kinds.has('dossier')).toBe(true)
      expect(kinds.has('local_doc')).toBe(true)

      // Must strictly exclude current articleUrl and dossier that only binds current topicId
      expect(result.items.some((item) => item.highlightId === 'hl-current-article')).toBe(false)
      expect(result.items.some((item) => item.dossierId === 'dos-self')).toBe(false)
      expect(result.items.some((item) => item.highlightId === 'hl-unrelated')).toBe(false)
    } finally {
      db.close()
    }
  })

  it('returns zero items for an unrelated topic so the recall strip renders nothing', () => {
    const db = createRecallFixtureDb()
    try {
      const result = queryContextRecall(db, {
        topicId: 'topic-space',
        headline: '南极冰盖气候科考站冬季补给完成',
        summary: '气象观测团队记录降雪量变化',
      })
      expect(result.items).toEqual([])
    } finally {
      db.close()
    }
  })

  it('picks 3 due highlights prioritized by notes/insight/fact and spread across distinct articles', () => {
    const db = createReviewFixtureDb()
    try {
      const queue = listDailyHighlightReview(db, { limit: 3, now: NOW })
      expect(queue.dueCount).toBe(4) // a1, a2, b1, c1
      expect(queue.mutedCount).toBe(1)
      expect(queue.items).toHaveLength(3)
      expect(queue.items[0]).toMatchObject({ normalizedUrl: urlOf('a.com', '1'), blockIndex: 1, endOffset: 20 })
      // Distinct articles first: hl-a1 (article A), hl-b1 (article B), hl-c1 (article C)
      expect(queue.items.map((i) => i.id)).toEqual(['hl-a1', 'hl-b1', 'hl-c1'])
    } finally {
      db.close()
    }
  })

  it('advances deterministic spaced intervals [1, 3, 7, 14, 30] on remembered and handles snooze_1d / mute / unmute', () => {
    const db = createReviewFixtureDb()
    try {
      // Ladder check on hl-a1 (initial review_count = 0)
      const r1 = actOnHighlightReview(db, { id: 'hl-a1', action: 'remembered' }, '2026-12-21T08:00:00.000Z')
      expect(r1.ok).toBe(true)
      expect(r1.reviewCount).toBe(1)
      expect(r1.nextReviewAt).toBe('2026-12-22T08:00:00.000Z') // +1d

      const r2 = actOnHighlightReview(db, { id: 'hl-a1', action: 'remembered' }, '2026-12-22T08:00:00.000Z')
      expect(r2.reviewCount).toBe(2)
      expect(r2.nextReviewAt).toBe('2026-12-25T08:00:00.000Z') // +3d

      const r3 = actOnHighlightReview(db, { id: 'hl-a1', action: 'remembered' }, '2026-12-25T08:00:00.000Z')
      expect(r3.reviewCount).toBe(3)
      expect(r3.nextReviewAt).toBe('2027-01-01T08:00:00.000Z') // +7d

      const r4 = actOnHighlightReview(db, { id: 'hl-a1', action: 'remembered' }, '2027-01-01T08:00:00.000Z')
      expect(r4.reviewCount).toBe(4)
      expect(r4.nextReviewAt).toBe('2027-01-15T08:00:00.000Z') // +14d

      const r5 = actOnHighlightReview(db, { id: 'hl-a1', action: 'remembered' }, '2027-01-15T08:00:00.000Z')
      expect(r5.reviewCount).toBe(5)
      expect(r5.nextReviewAt).toBe('2027-02-14T08:00:00.000Z') // +30d

      // Snooze_1d does NOT increment reviewCount
      const s1 = actOnHighlightReview(db, { id: 'hl-b1', action: 'snooze_1d' }, NOW)
      expect(s1.ok).toBe(true)
      expect(s1.reviewCount).toBe(1) // unchanged
      expect(s1.nextReviewAt).toBe('2026-12-22T08:00:00.000Z')

      // Mute hides from due queue, unmute restores it
      const m1 = actOnHighlightReview(db, { id: 'hl-c1', action: 'mute' }, NOW)
      expect(m1.ok).toBe(true)
      expect(m1.reviewMuted).toBe(true)
      const afterMute = listDailyHighlightReview(db, { limit: 10, now: NOW })
      expect(afterMute.items.some((i) => i.id === 'hl-c1')).toBe(false)
      expect(afterMute.mutedCount).toBe(2)

      const u1 = actOnHighlightReview(db, { id: 'hl-c1', action: 'unmute' }, NOW)
      expect(u1.ok).toBe(true)
      expect(u1.reviewMuted).toBe(false)
      const afterUnmute = listDailyHighlightReview(db, { limit: 10, now: NOW })
      expect(afterUnmute.items.some((i) => i.id === 'hl-c1')).toBe(true)
    } finally {
      db.close()
    }
  })
})
