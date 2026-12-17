import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { askLocalLibrary, getTopicCoverage } from '../electron/backend/library-qa'
import { askGroundedCopilot, askLocalCopilot } from '../electron/backend/copilot-runner'
import { listCopilotMessages, listCopilotSessions } from '../electron/backend/copilot-store'
import { computeCoverageLens, classifyCoverageDimension } from '../src/lib/coverage-lens'
import { buildSpotlightSpans, collectSpotlightKeywords, SPOTLIGHT_MAX_PER_TEXT } from '../src/lib/spotlight-match'
import { buildAnnotatedSegments } from '../src/lib/highlight-anchor'
import { updateCopilotMessage } from '../electron/backend/copilot-store'

const nowIso = '2026-12-17T12:00:00.000Z'
const urlOf = (host: string, path: string) => ['https:', '', host, path].join('/')

function createFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-chip', '先进制程良率最新进展', '多源实测良率达到 72%，官方尚未发布季度财报', '["芯片"]', 'tech', 90, 0, '', '[]', ?)
  `).run(nowIso)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label, source_updated_at)
    VALUES ('src-primary', ?, 'official', 'global', 'Official fab yield statement', '官方披露产线良率 72%', ?, ?, 'h-primary', '{}', 'neutral', 'source-published', '官方公告', ?)
  `).run(urlOf('sec.gov', 'filing/fab-yield'), nowIso, nowIso, nowIso)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-weibo', ?, 'weibo', 'cn', '网传芯片良率大幅提升', '网传良率已突破 90%，尚无官方证实', ?, ?, 'h-weibo', '{}', 'neutral', 'unknown', '微博热搜')
  `).run(urlOf('weibo.com', 'q-chip'), nowIso, nowIso)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-reprint', ?, 'rss', 'cn', '转载：官方披露产线良率 72%', '全文搬运通稿', ?, ?, 'h-reprint', '{}', 'neutral', 'unknown', '转载源')
  `).run(urlOf('reprint.example.com', 'fab'), nowIso, nowIso)
  for (const sid of ['src-primary', 'src-weibo', 'src-reprint']) {
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-chip', sid)
  }
  db.prepare(`
    INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
    VALUES
      ('src-primary', 'sig-1', 'rg-chip', 0, 'primary_clue', 'none', ?),
      ('src-weibo', 'sig-2', 'rg-weibo', 0, 'earliest_observed', 'rumor', ?),
      ('src-reprint', 'sig-1', 'rg-chip', 1, 'syndicated_reprint', 'none', ?)
  `).run(nowIso, nowIso, nowIso)
  db.prepare(`
    INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, updated_at)
    VALUES ('topic-chip', 'tech-ai', 'unverified', ?)
  `).run(nowIso)
  db.prepare(`
    INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
    VALUES
      ('topic-chip', 'src-primary', 'feed:1', 1, ?, 'Official fab yield statement', '官方披露产线良率 70%', ?, ?, 'source-published', 'k1', ?),
      ('topic-chip', 'src-primary', 'feed:1', 2, ?, 'Official fab yield statement (updated)', '官方披露产线良率 72%', ?, ?, 'source-published', 'k2', ?)
  `).run(nowIso, urlOf('sec.gov', 'filing/fab-yield'), nowIso, nowIso, '2026-12-17T13:00:00.000Z', urlOf('sec.gov', 'filing/fab-yield'), nowIso, '2026-12-17T13:00:00.000Z')
  db.prepare(`
    INSERT INTO article_highlights(id, article_url, normalized_url, article_title, platform, source_label, block_index, start_offset, end_offset, quote_text, note, created_at, updated_at)
    VALUES ('hl-1', ?, ?, '芯片良率深度报道', 'rss', '深度媒体', 1, 0, 12, '良率数据需要核对官方财报', '待核对', ?, ?)
  `).run(urlOf('news.example.com', 'chip-yield'), urlOf('news.example.com', 'chip-yield'), nowIso, nowIso)
  return db
}

describe('R20 Wave W2 · coverage lens, spotlight layer and dual-layer local copilot', () => {
  it('classifies sources deterministically into five neutral coverage dimensions', () => {
    expect(classifyCoverageDimension({ platform: 'sec', url: urlOf('sec.gov', 'filing') })).toBe('primary')
    expect(classifyCoverageDimension({ platform: 'weibo', region: 'cn' })).toBe('cn_social')
    expect(classifyCoverageDimension({ platform: 'cls', region: 'cn' })).toBe('cn_mainstream')
    expect(classifyCoverageDimension({ platform: 'github', url: urlOf('github.com', 'org/repo') })).toBe('tech_dev')
    expect(classifyCoverageDimension({ platform: 'reuters', region: 'en', url: urlOf('reuters.com', 'a') })).toBe('global_media')

    const result = computeCoverageLens({
      topicId: 't-1',
      sources: [
        { id: 'a', platform: 'sec', sourceLabel: 'SEC' },
        { id: 'b', platform: 'weibo', sourceLabel: '微博' },
        { id: 'c', platform: 'reprint', isReprint: true },
      ],
      generatedAt: nowIso,
    })
    expect(result.independentSourceCount).toBe(2)
    expect(result.collapsedReprintCount).toBe(1)
    expect(result.coveredDimensions).toEqual(['primary', 'cn_social'])
    expect(result.missingDimensions).toEqual(['cn_mainstream', 'tech_dev', 'global_media'])
    expect(result.blindspots).toHaveLength(3)
    expect(result.neutralityNote).toContain('不评价任何立场')
    expect(JSON.stringify(result)).not.toMatch(/左派|右派|保守派|自由派|亲中|反华/)
  })

  it('derives blindspot coverage from the topic source pool excluding reprints', () => {
    const db = createFixtureDb()
    try {
      const coverage = getTopicCoverage(db, 'topic-chip')
      expect(coverage).not.toBeNull()
      expect(coverage!.independentSourceCount).toBe(2)
      expect(coverage!.collapsedReprintCount).toBe(1)
      expect(coverage!.coveredDimensions).toContain('primary')
      expect(coverage!.coveredDimensions).toContain('cn_social')
      expect(getTopicCoverage(db, 'missing')).toBeNull()
    } finally {
      db.close()
    }
  })

  it('adds a pure visual spotlight layer without breaking highlight offsets', () => {
    expect(buildSpotlightSpans('AI 与 ai 芯片及人工智能', ['a', 'AI', '芯片', '人工智能'])).toEqual([
      { start: 0, end: 2 },
      { start: 5, end: 7 },
      { start: 8, end: 10 },
      { start: 11, end: 15 },
    ])
    const longText = '芯片 '.repeat(30)
    expect(buildSpotlightSpans(longText, ['芯片']).length).toBeLessThanOrEqual(SPOTLIGHT_MAX_PER_TEXT)
    expect(collectSpotlightKeywords([' AI ', 'x', '芯片'], [{ keywords: ['芯片', '算力'] }])).toEqual(['AI', '芯片', '算力'])

    const text = '官方披露产线良率 72%，芯片良率提升。'
    const hl = {
      id: 'h1', articleUrl: 'u', normalizedUrl: 'u', articleTitle: 't', platform: 'rss', blockIndex: 0,
      startOffset: 14, endOffset: 18, quoteText: '芯片良率', prefixText: '', suffixText: '', color: 'amber' as const,
      note: '', createdAt: nowIso, updatedAt: nowIso,
    }
    const spans = buildSpotlightSpans(text, ['芯片', '72%'])
    const segments = buildAnnotatedSegments(text, [hl], [], spans)
    const spotlightText = segments.filter((s) => s.spotlight).map((s) => s.text).join('')
    expect(spotlightText).toContain('芯片')
    expect(spotlightText).toContain('72%')
    const highlighted = segments.filter((s) => s.highlight)
    expect(highlighted.map((s) => s.text).join('')).toBe('芯片良率')
    expect(text.slice(highlighted[0].start, highlighted[highlighted.length - 1].end)).toBe('芯片良率')
    // Segments must reconstruct the original text exactly
    expect(segments.map((s) => s.text).join('')).toBe(text)
  })

  it('synthesizes a Zero-AI local evidence pack with citations, timeline and honest caveats', () => {
    const db = createFixtureDb()
    try {
      const result = askLocalLibrary(db, {
        query: '芯片 良率',
        scopeKind: 'topic',
        scopeEntityId: 'topic-chip',
      }, nowIso)
      expect(result.citations.length).toBeGreaterThan(0)
      expect(result.citations[0].id).toBe('S1')
      expect(result.citations.map((c) => c.id)).toEqual(result.citations.map((_, i) => `S${i + 1}`))
      expect(result.answer).toContain('[S1]')
      expect(result.citations.some((c) => c.kind === 'revision')).toBe(true)
      expect(result.timeline.length).toBeGreaterThan(0)
      expect(result.hasRumorRisk).toBe(true)
      expect(result.hasUnknownTime).toBe(true)
      expect(result.caveats.join(' ')).toMatch(/待证传闻|发布|来源/)
      expect(result.caveats.join(' ')).toContain('不调用任何生成式模型')

      // Unknown-time source must not expose a fabricated publishedAt
      for (const citation of result.citations) {
        if (citation.timeBasis === 'unknown' || !citation.timeBasis) {
          expect(citation.publishedAt).toBeUndefined()
        }
      }
    } finally {
      db.close()
    }
  })

  it('persists local copilot sessions/messages and grounds optional BYOK answers with citation whitelist', async () => {
    const db = createFixtureDb()
    try {
      const local = askLocalCopilot(db, { query: '芯片 良率', scopeKind: 'topic', scopeEntityId: 'topic-chip' }, { now: nowIso })
      expect(local.ok).toBe(true)
      expect(local.message.citations.length).toBeGreaterThan(0)
      const sessions = listCopilotSessions(db)
      expect(sessions).toHaveLength(1)
      expect(listCopilotMessages(db, local.session.id)).toHaveLength(2)

      let capturedPrompt = ''
      let capturedOptions: { maxOutputTokens?: number } | undefined
      const grounded = await askGroundedCopilot(
        db,
        { query: '芯片 良率', sessionId: local.session.id, scopeKind: 'topic', scopeEntityId: 'topic-chip' },
        {
          now: '2026-12-17T13:00:00.000Z',
          provider: {
            providerId: 'openai-fixture',
            kind: 'openai-compatible',
            baseUrl: 'https://example.invalid',
            model: 'fixture-model',
            secret: 'fixture-secret',
            tokenBudget: 6000,
          },
          callProvider: async (_input, prompt, _secret, options) => {
            capturedPrompt = prompt
            capturedOptions = options
            return {
              ok: true,
              text: `良率来自官方 [S1]，另有一条不存在的引用 [S99]。`,
              usage: { promptTokens: 500, completionTokens: 40, totalTokens: 540, estimated: false },
            }
          },
        },
      )
      expect(grounded.ok).toBe(true)
      expect(capturedPrompt).toContain('[S1]')
      expect(capturedOptions?.maxOutputTokens).toBeGreaterThan(0)
      expect(grounded.assistantMessage?.status).toBe('completed')
      expect(grounded.assistantMessage?.content).toContain('[S1]')
      expect(grounded.assistantMessage?.content).toContain('[未收录引用]')
      expect(grounded.assistantMessage?.content).not.toContain('[S99]')
      expect(grounded.assistantMessage?.citations.map((c) => c.id)).toEqual(['S1'])
      expect(grounded.assistantMessage?.tokensUsed).toBe(540)
      expect(grounded.assistantMessage?.usageEstimated).toBe(false)
      expect(grounded.assistantMessage?.tokenBudget).toBe(6000)
      // Rumor risk must carry an explicit notice
      expect(grounded.assistantMessage?.content).toMatch(/传闻|辟谣/)

      // Missing provider configuration is reported honestly, not silently falling back
      const noProvider = await askGroundedCopilot(db, { query: '芯片', sessionId: local.session.id }, { now: nowIso })
      expect(noProvider.ok).toBe(false)
      expect(noProvider.errorCode).toBe('no_provider')

      // Provider failure terminates as failed
      const failed = await askGroundedCopilot(
        db,
        { query: '芯片 良率', sessionId: local.session.id },
        {
          now: nowIso,
          provider: {
            providerId: 'p', kind: 'openai-compatible', baseUrl: 'https://example.invalid',
            model: 'm', secret: 's', tokenBudget: 2000,
          },
          callProvider: async () => ({ ok: false, errorCode: 'provider_request', error: 'boom sk-secret123456', aborted: false }),
        },
      )
      expect(failed.ok).toBe(false)
      expect(failed.assistantMessage?.status).toBe('failed')
      expect(failed.assistantMessage?.errorCode).toBe('provider_request')
      expect(failed.assistantMessage?.errorMessage).not.toContain('sk-secret123456')

      // Abort terminates as aborted
      const aborted = await askGroundedCopilot(
        db,
        { query: '芯片 良率', sessionId: local.session.id },
        {
          now: nowIso,
          provider: {
            providerId: 'p', kind: 'openai-compatible', baseUrl: 'https://example.invalid',
            model: 'm', secret: 's', tokenBudget: 2000,
          },
          callProvider: async (_input, _prompt, _secret, options) => {
            return { ok: false, errorCode: 'provider_timeout', error: '已中止', aborted: true, ...(options?.signal?.aborted ? {} : {}) }
          },
        },
      )
      expect(aborted.ok).toBe(false)
      expect(aborted.assistantMessage?.status).toBe('aborted')
      expect(aborted.assistantMessage?.errorCode).toBe('aborted')
    } finally {
      db.close()
    }
  })

  it('honors copilotTokenBudget hard cap when trimming the grounded prompt', async () => {
    const db = createFixtureDb()
    try {
      let promptLength = 0
      await askGroundedCopilot(
        db,
        { query: '芯片 良率', scopeKind: 'topic', scopeEntityId: 'topic-chip' },
        {
          provider: {
            providerId: 'p', kind: 'openai-compatible', baseUrl: 'https://example.invalid',
            model: 'm', secret: 's', tokenBudget: 1000,
          },
          callProvider: async (_input, prompt) => {
            promptLength = prompt.length
            return { ok: true, text: '仅引用证据 [S1]。', usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15, estimated: true } }
          },
        },
      )
      expect(promptLength).toBeLessThan(12000)
      // updateCopilotMessage is exported for store maintenance
      const sessions = listCopilotSessions(db)
      expect(sessions.length).toBeGreaterThan(0)
      const messages = listCopilotMessages(db, sessions[0].id)
      expect(messages.some((m) => m.status === 'completed')).toBe(true)
      if (messages[0]) {
        const updated = updateCopilotMessage(db, messages[0].id, { content: '保留原文' })
        expect(updated?.content).toBe('保留原文')
      }
    } finally {
      db.close()
    }
  })
})
