import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../../electron/backend/database'
import { buildTopicFramingLens } from '../../electron/backend/framing-lens'
import { generateFramingBrief } from '../../electron/backend/framing-ai'

const urlOf = (host: string, path: string) => ['https:', '', host, path].join('/')

function createDomesticFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-ev', '新一代固态电池量产时间表公布', '多方围绕量产年份、成本降幅与续航指标展开讨论', '["新能源"]', 'tech', 94, 0, '', '[]', '2026-12-20T12:00:00.000Z')
  `).run()

  // primary (earliest trusted: 08:00Z)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-gov', ?, 'official', 'cn', '工信部发布 2027-06-01 固态电池行业规范', '官方明确能量密度门槛 400 Wh/kg，宁德时代参与起草', '2026-12-20T08:00:00.000Z', '2026-12-20T08:10:00.000Z', 'h-gov', '{}', 'neutral', 'source-published', '工信部公告')
  `).run(urlOf('gov.cn', 'battery-2027'))

  // cn_mainstream (+90 min: 09:30Z)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-cls', ?, 'cls', 'cn', '财联社：固态电池上游设备订单暴增 35%，比亚迪扩大试产线', '宁德时代与比亚迪均加快 2027 年小批量装车，投资额达 120 亿元', '2026-12-20T09:30:00.000Z', '2026-12-20T09:35:00.000Z', 'h-cls', '{}', 'neutral', 'source-published', '财联社')
  `).run(urlOf('cls.cn', 'detail/ev-1'))

  // reprint of src-cls
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-cls-reprint', ?, 'rss', 'cn', '转载：固态电池上游设备订单暴增 35%，比亚迪扩大试产线', '宁德时代与比亚迪均加快 2027 年小批量装车', '2026-12-20T09:50:00.000Z', '2026-12-20T09:55:00.000Z', 'h-cls-r', '{}', 'neutral', 'unknown', '聚合转载站')
  `).run(urlOf('reprint.example.com', 'ev-1'))

  // cn_social (unknown publish time!)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-weibo', ?, 'weibo', 'cn', '车主热议固态电池续航破 1200 km，小米汽车何时跟进', '网友关注 8 分钟快充与冬季衰减问题', '2026-12-20T07:00:00.000Z', '2026-12-20T10:15:00.000Z', 'h-wb', '{}', 'neutral', 'unknown', '微博热搜')
  `).run(urlOf('weibo.com', 'hot/ev'))

  // tech_dev (+150 min: 10:30Z)
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES ('src-gh', ?, 'github', 'global', 'Open-source BMS firmware adds solid-state thermal curve simulation', 'GitHub maintainers benchmark 2500 cycles on Linux simulator', '2026-12-20T10:30:00.000Z', '2026-12-20T10:32:00.000Z', 'h-gh', '{}', 'neutral', 'source-published', 'GitHub')
  `).run(urlOf('github.com', 'open-bms/sim'))

  for (const sid of ['src-gov', 'src-cls', 'src-cls-reprint', 'src-weibo', 'src-gh']) {
    db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-ev', sid)
  }

  db.prepare(`
    INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
    VALUES
      ('src-gov', 's1', 'rg-gov', 0, 'primary_clue', 'none', '2026-12-20T12:00:00.000Z'),
      ('src-cls', 's2', 'rg-cls', 0, 'earliest_observed', 'none', '2026-12-20T12:00:00.000Z'),
      ('src-cls-reprint', 's2', 'rg-cls', 1, 'syndicated_reprint', 'none', '2026-12-20T12:00:00.000Z'),
      ('src-weibo', 's3', 'rg-wb', 0, 'unknown', 'none', '2026-12-20T12:00:00.000Z'),
      ('src-gh', 's4', 'rg-gh', 0, 'earliest_observed', 'none', '2026-12-20T12:00:00.000Z')
  `).run()

  return db
}

function createBilingualFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-ai-chip', 'AI 芯片出口与供应链新动态', '中外媒体从不同产业链环节切入', '["AI","芯片"]', 'ai', 96, 48, '关注焦点分化', '[]', '2026-12-20T12:00:00.000Z')
  `).run()

  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES
      ('src-cn', ?, 'caixin', 'cn', '财新：国产替代提速，华为昇腾集群交付周期缩短 20%', '英伟达供应链波动下，本土云厂增加华为与寒武纪采购', '2026-12-20T09:00:00.000Z', '2026-12-20T09:05:00.000Z', 'h-cn', '{}', 'neutral', 'source-published', '财新'),
      ('src-en', ?, 'reuters', 'en', 'Reuters: Nvidia Blackwell shipments face $4 billion quarterly shift at TSMC', 'Nvidia and TSMC adjust CoWoS packaging capacity in 2026-12-25 guidance', '2026-12-20T07:30:00.000Z', '2026-12-20T07:40:00.000Z', 'h-en', '{}', 'neutral', 'source-published', 'Reuters')
  `).run(urlOf('caixin.com', 'chip-1'), urlOf('reuters.com', 'tech/nvidia-blackwell'))

  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-ai-chip', 'src-cn')
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-ai-chip', 'src-en')
  return db
}

function createUnknownTimeFixtureDb() {
  const db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  db.prepare(`
    INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES ('topic-unknown', '无发布时间戳的热榜聚合', '仅抓取到观测时间', '[]', 'hot', 60, 0, '', '[]', '2026-12-20T12:00:00.000Z')
  `).run()
  db.prepare(`
    INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
    VALUES
      ('src-u1', ?, 'weibo', 'cn', '微博热搜第一条', '无发布时间字段', '2026-12-20T05:00:00.000Z', '2026-12-20T11:00:00.000Z', 'hu1', '{}', 'neutral', 'unknown', '微博'),
      ('src-u2', ?, 'zhihu', 'cn', '知乎热榜相关讨论', '仅本机观测时间', '2026-12-20T06:00:00.000Z', '2026-12-20T11:10:00.000Z', 'hu2', '{}', 'neutral', 'feed-observed', '知乎')
  `).run(urlOf('weibo.com', 'u1'), urlOf('zhihu.com', 'u2'))
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-unknown', 'src-u1')
  db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run('topic-unknown', 'src-u2')
  return db
}

describe('R34 W2 · Multi-Perspective Framing Lens & Optional AI Divergence Brief', () => {
  it('builds deterministic 5-dimension framing lens for domestic multi-source topics with reprint folding, unique focus and trusted lead/lag', () => {
    const db = createDomesticFixtureDb()
    try {
      const lens = buildTopicFramingLens(db, 'topic-ev')
      expect(lens).not.toBeNull()
      expect(lens!.independentSourceCount).toBe(4)
      expect(lens!.collapsedReprintCount).toBe(1)
      expect(lens!.coveredDimensions).toEqual(['primary', 'cn_mainstream', 'cn_social', 'tech_dev'])
      expect(lens!.blindspotDimensions).toEqual(['global_media'])

      // Strict neutrality — no political spectrum labels
      expect(JSON.stringify(lens)).not.toMatch(/左派|右派|自由派|保守派|亲中|反华|偏左|偏右/)

      // Earliest trusted publish time & lead/lag (weibo has time_basis='unknown', MUST NOT win earliest!)
      expect(lens!.hasTrustedTimeline).toBe(true)
      expect(lens!.earliestTrustedDimension).toBe('primary')
      expect(lens!.earliestTrustedPublishedAt).toBe('2026-12-20T08:00:00.000Z')

      const primary = lens!.camps.find((c) => c.dimension === 'primary')!
      const mainstream = lens!.camps.find((c) => c.dimension === 'cn_mainstream')!
      const social = lens!.camps.find((c) => c.dimension === 'cn_social')!
      const tech = lens!.camps.find((c) => c.dimension === 'tech_dev')!

      expect(primary.leadLagMinutes).toBe(0)
      expect(mainstream.leadLagMinutes).toBe(90)
      expect(tech.leadLagMinutes).toBe(150)
      expect(social.earliestPublishedAt).toBeUndefined()
      expect(social.leadLagMinutes).toBeUndefined()

      // Reprint count attached to representative headline
      expect(mainstream.collapsedReprintCount).toBe(1)
      expect(mainstream.headlines[0]?.reprintCount).toBe(1)

      // Camp-unique numbers/dates and entities
      expect(primary.uniqueNumbers.some((n) => n.includes('2027-06-01'))).toBe(true)
      expect(mainstream.uniqueNumbers.some((n) => n.includes('35') || n.includes('120'))).toBe(true)
      expect(mainstream.uniqueFocusTerms).toContain('比亚迪')
      expect(social.uniqueFocusTerms).toContain('小米')
      expect(tech.uniqueFocusTerms.some((t) => /GitHub|Linux/i.test(t))).toBe(true)
      // Shared entity (宁德时代 appears in both primary and cn_mainstream)
      expect(lens!.sharedFocusTerms).toContain('宁德时代')
    } finally {
      db.close()
    }
  })

  it('contrasts global bilingual coverage and separates cross-region metrics and entities', () => {
    const db = createBilingualFixtureDb()
    try {
      const lens = buildTopicFramingLens(db, 'topic-ai-chip')
      expect(lens).not.toBeNull()
      expect(lens!.coveredDimensions).toEqual(['cn_mainstream', 'global_media'])
      expect(lens!.blindspotDimensions).toEqual(['primary', 'cn_social', 'tech_dev'])
      expect(lens!.earliestTrustedDimension).toBe('global_media')

      const cn = lens!.camps.find((c) => c.dimension === 'cn_mainstream')!
      const global = lens!.camps.find((c) => c.dimension === 'global_media')!
      expect(cn.leadLagMinutes).toBe(90)
      expect(global.leadLagMinutes).toBe(0)
      expect(cn.uniqueFocusTerms).toContain('华为')
      expect(global.uniqueFocusTerms.some((t) => /Blackwell|台积电|TSMC/i.test(t))).toBe(true)
      expect(lens!.sharedFocusTerms).toContain('英伟达')
      expect(cn.uniqueNumbers.some((n) => n.includes('20'))).toBe(true)
      expect(global.uniqueNumbers.some((n) => /4|2026-12-25/.test(n))).toBe(true)
    } finally {
      db.close()
    }
  })

  it('never fabricates earliest publish time when all sources have unknown or feed-observed timeBasis', () => {
    const db = createUnknownTimeFixtureDb()
    try {
      const lens = buildTopicFramingLens(db, 'topic-unknown')
      expect(lens).not.toBeNull()
      expect(lens!.hasTrustedTimeline).toBe(false)
      expect(lens!.earliestTrustedPublishedAt).toBeUndefined()
      expect(lens!.earliestTrustedDimension).toBeUndefined()
      for (const camp of lens!.camps) {
        expect(camp.earliestPublishedAt).toBeUndefined()
        expect(camp.leadLagMinutes).toBeUndefined()
        for (const h of camp.headlines) {
          expect(h.publishedAt).toBeUndefined()
        }
      }
    } finally {
      db.close()
    }
  })

  it('blocks optional AI divergence brief honestly with credential_missing when reportModel key is absent', async () => {
    const db = createBilingualFixtureDb()
    const caller = vi.fn()
    try {
      const result = await generateFramingBrief(
        db,
        { topicId: 'topic-ai-chip' },
        {
          settings: {
            byok: {
              slots: { reportModel: { providerId: 'openai-main', model: 'gpt-4o-mini' } },
              providers: [
                { id: 'openai-main', kind: 'openai-compatible', enabled: true, baseUrl: 'https://api.example.com/v1' },
              ],
            },
          },
          secretLookup: () => null,
          callProvider: caller,
        },
      )
      expect(result.ok).toBe(false)
      expect(result.errorCode).toBe('credential_missing')
      expect(caller).not.toHaveBeenCalled()
    } finally {
      db.close()
    }
  })

  it('runs Ollama keyless without probing ports and strictly filters invalid or uncited [S#] sentences', async () => {
    const db = createBilingualFixtureDb()
    const caller = vi.fn(async () => ({
      ok: true as const,
      text: JSON.stringify({
        divergences: [
          '国内财经聚焦本土交付周期缩短 20% [S1]，而海外报道聚焦台积电封装产能调整 [S2]。',
          '这条句子完全没有引用，必须被后端过滤掉。',
          '这条引用了不存在的编号 [S99]，也必须被剔除。',
          '保留有效引用 [S1] 同时移除伪造编号 [S88]。',
        ],
        blindspots: [
          '当前缺少一手官方文件与开发者社区实测数据，仅覆盖主流与海外媒体 [S1][S2]。',
          '无编号盲区句应当丢弃。',
        ],
      }),
      usage: { promptTokens: 320, completionTokens: 110, totalTokens: 430, estimated: false },
    }))
    try {
      const result = await generateFramingBrief(
        db,
        { topicId: 'topic-ai-chip' },
        {
          settings: {
            byok: {
              slots: { reportModel: { providerId: 'local-ollama', model: 'qwen2.5:7b' } },
              providers: [
                { id: 'local-ollama', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434/v1' },
              ],
            },
          },
          secretLookup: () => {
            throw new Error('Ollama must never request a secret')
          },
          callProvider: caller,
        },
      )
      expect(result.ok).toBe(true)
      expect(caller).toHaveBeenCalledTimes(1)
      expect(result.divergences).toHaveLength(2)
      expect(result.divergences![0]!.citationIds).toEqual(['S1', 'S2'])
      expect(result.divergences![1]!.citationIds).toEqual(['S1'])
      expect(result.divergences![1]!.text).not.toContain('[S88]')
      expect(result.blindspots).toHaveLength(1)
      expect(result.blindspots![0]!.citationIds).toEqual(['S1', 'S2'])
      expect(result.strippedInvalidCitationCount).toBeGreaterThanOrEqual(2)
      expect(result.citations?.map((c) => c.id)).toEqual(['S1', 'S2'])
    } finally {
      db.close()
    }
  })

  it('respects AbortSignal immediately', async () => {
    const db = createBilingualFixtureDb()
    const controller = new AbortController()
    controller.abort()
    try {
      const result = await generateFramingBrief(
        db,
        { topicId: 'topic-ai-chip' },
        {
          settings: {
            byok: {
              slots: { reportModel: { providerId: 'local-ollama', model: 'qwen2.5:7b' } },
              providers: [
                { id: 'local-ollama', kind: 'ollama', enabled: true, baseUrl: 'http://127.0.0.1:11434/v1' },
              ],
            },
          },
          signal: controller.signal,
        },
      )
      expect(result.ok).toBe(false)
      expect(result.errorCode).toBe('aborted')
    } finally {
      db.close()
    }
  })
})
