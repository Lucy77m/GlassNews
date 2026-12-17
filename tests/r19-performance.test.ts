import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { addDossierItem, buildDossierPacket, createDossier } from '../electron/backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../src/lib/creator-briefs'
import { buildCitationExport } from '../src/lib/citation-export'
import { runDossierSelfCheck } from '../src/lib/dossier-self-check'
import { buildXhsCardSpecs } from '../src/lib/export-xhs-cards'

const makeHttps = (host: string, path: string) => ['https:', '', host, path].join('/')

describe('R19 Performance Benchmark · Dossier Packet, Briefs, Citations & Self-Check', () => {
  it('completes packet build, 3-platform briefs, 5 citations, cards & self-check well under budget', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r19-bench-'))
    const db = new DatabaseSync(join(dir, 'glassnews.db'))
    try {
      migrateDatabase(db)
      const nowIso = '2026-12-17T12:00:00.000Z'
      const dossier = createDossier(db, {
        title: 'R19 性能基准选题单（10 议题 · 60 信源）',
        angleNote: '全链路零 AI 性能验证',
        targetPlatform: 'wechat',
        status: 'drafting',
        tags: ['性能', 'AI', '半导体'],
      })

      for (let t = 0; t < 10; t += 1) {
        const tid = `bench-topic-${t}`
        db.prepare(`
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          VALUES (?, ?, '基准摘要', '[]', 'tech', 80, 0, '', '[]', ?)
        `).run(tid, `性能基准议题 #${t + 1}`, nowIso)
        for (let s = 0; s < 6; s += 1) {
          const sid = `bench-src-${t}-${s}`
          db.prepare(`
            INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
            VALUES (?, ?, ?, 'global', ?, ?, ?, ?, ?, '{}', 'neutral', 'source-published', ?)
          `).run(
            sid,
            makeHttps('bench.news', `t${t}/s${s}`),
            s % 2 === 0 ? 'reuters' : 'cls',
            `报道标题 ${t}-${s}：研发投入增长 ${10 + s}%`,
            `报道正文摘录：2026 年 Q4 营收达到 ${100 + t * 10 + s} 亿元。`,
            nowIso,
            nowIso,
            `h-${t}-${s}`,
            s % 2 === 0 ? 'Reuters' : '财联社',
          )
          db.prepare('INSERT INTO topic_sources(topic_id, source_id) VALUES (?, ?)').run(tid, sid)
        }
        addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: tid, title: `性能基准议题 #${t + 1}` })
      }

      const t0 = performance.now()
      const packet = buildDossierPacket(db, dossier.id)!
      const packetBuildMs = Number((performance.now() - t0).toFixed(2))
      expect(packet.sources.length).toBe(60)

      const t1 = performance.now()
      const wx = buildCreatorBrief(packet, 'wechat', 'wechat-html')
      const bili = buildCreatorBrief(packet, 'bilibili', 'markdown')
      const xhs = buildCreatorBrief(packet, 'xiaohongshu', 'markdown')
      const research = buildResearchBrief(packet)
      const briefsMs = Number((performance.now() - t1).toFixed(2))

      const t2 = performance.now()
      for (const fmt of ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7'] as const) {
        buildCitationExport(packet, fmt)
      }
      const citationsMs = Number((performance.now() - t2).toFixed(2))

      const t3 = performance.now()
      const cards = buildXhsCardSpecs(packet)
      const check = runDossierSelfCheck(wx.content, packet)
      const checkAndCardsMs = Number((performance.now() - t3).toFixed(2))

      expect(wx.safeHtml?.length ?? 0).toBeGreaterThan(200)
      expect(bili.content.length).toBeGreaterThan(200)
      expect(xhs.content.length).toBeGreaterThan(100)
      expect(research.length).toBeGreaterThan(200)
      expect(cards.length).toBeGreaterThanOrEqual(3)
      expect(check).toBeDefined()

      expect(packetBuildMs).toBeLessThan(1500)
      expect(briefsMs).toBeLessThan(500)
      expect(citationsMs).toBeLessThan(500)
      expect(checkAndCardsMs).toBeLessThan(500)

      if (process.env.GLASSNEWS_R19_BENCHMARK === '1') {
        const outDir = resolve(process.cwd(), 'artifacts', 'r19')
        mkdirSync(outDir, { recursive: true })
        writeFileSync(
          join(outDir, 'benchmark-r19.json'),
          JSON.stringify(
            {
              generatedAt: new Date().toISOString(),
              corpus: { topics: 10, sources: packet.sources.length },
              metricsMs: {
                packetBuildMs,
                threePlatformAndResearchBriefsMs: briefsMs,
                fiveFormatCitationsMs: citationsMs,
                cardsAndSelfCheckMs: checkAndCardsMs,
              },
              budgetsMs: {
                packetBuildMs: 1500,
                threePlatformAndResearchBriefsMs: 500,
                fiveFormatCitationsMs: 500,
                cardsAndSelfCheckMs: 500,
              },
              passed: true,
            },
            null,
            2,
          ),
          'utf8',
        )
      }
    } finally {
      db.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
