import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { addDossierItem, buildDossierPacket, createDossier, listDossiers } from '../electron/backend/dossier-store'
import { buildFrontPageOverview, getReportDifferenceById } from '../electron/backend/front-page'
import { getTrendSeries, progressScope } from '../electron/backend/progress'
import { buildTopicProvenancePacket } from '../electron/backend/provenance'
import { listRumorTopics } from '../electron/backend/rumor-engine'
import { buildCitationExport } from '../src/lib/citation-export'
import { buildCreatorBrief, buildResearchBrief } from '../src/lib/creator-briefs'
import { runDossierSelfCheck } from '../src/lib/dossier-self-check'
import { buildXhsCardSpecs } from '../src/lib/export-xhs-cards'

const makeHttps = (host: string, path: string) => ['https:', '', host, path].join('/')

function measurePercentiles(work: () => unknown, warm = 5, runs = 25): { p50Ms: number; p95Ms: number } {
  for (let i = 0; i < warm; i += 1) work()
  const samples = Array.from({ length: runs }, () => {
    const start = performance.now()
    work()
    return performance.now() - start
  }).sort((a, b) => a - b)
  const p50 = samples[Math.max(0, Math.ceil(samples.length * 0.5) - 1)]
  const p95 = samples[Math.max(0, Math.ceil(samples.length * 0.95) - 1)]
  return {
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
  }
}

describe('R19 Performance Benchmark · Dossier P95 & Zero-Regression', () => {
  it('meets R19 P95 budgets on standard creator workload (listDossiers <= 100ms, buildDossierPacket <= 120ms, briefs+citations <= 50ms)', () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const nowIso = '2026-12-17T12:00:00.000Z'

      let targetDossierId = ''
      for (let d = 0; d < 20; d += 1) {
        const dossier = createDossier(db, {
          title: `R19 选题单 #${d + 1}`,
          angleNote: '全链路零 AI 性能验证',
          targetPlatform: d % 4 === 0 ? 'wechat' : d % 4 === 1 ? 'bilibili' : d % 4 === 2 ? 'xiaohongshu' : 'research',
          status: d % 2 === 0 ? 'drafting' : 'researching',
          tags: ['性能', 'AI', '半导体'],
        })
        if (d === 0) targetDossierId = dossier.id
      }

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
        addDossierItem(db, targetDossierId, { itemKind: 'topic', entityId: tid, title: `性能基准议题 #${t + 1}` })
      }

      const listStats = measurePercentiles(() => listDossiers(db, { status: 'all', targetPlatform: 'all' }), 5, 25)
      const packetStats = measurePercentiles(() => buildDossierPacket(db, targetDossierId), 5, 25)
      const packet = buildDossierPacket(db, targetDossierId)!
      expect(packet.sources.length).toBe(60)

      const briefAndCitationsStats = measurePercentiles(() => {
        const wx = buildCreatorBrief(packet, 'wechat', 'wechat-html')
        buildCreatorBrief(packet, 'bilibili', 'markdown')
        buildCreatorBrief(packet, 'xiaohongshu', 'markdown')
        buildResearchBrief(packet)
        for (const fmt of ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7'] as const) {
          buildCitationExport(packet, fmt)
        }
        return wx
      }, 5, 25)

      const wx = buildCreatorBrief(packet, 'wechat', 'wechat-html')
      const cards = buildXhsCardSpecs(packet)
      const check = runDossierSelfCheck(wx.content, packet)
      expect(wx.safeHtml?.length ?? 0).toBeGreaterThan(200)
      expect(cards.length).toBeGreaterThanOrEqual(3)
      expect(check).toBeDefined()

      expect(listStats.p95Ms).toBeLessThanOrEqual(100)
      expect(packetStats.p95Ms).toBeLessThanOrEqual(120)
      expect(briefAndCitationsStats.p95Ms).toBeLessThanOrEqual(50)
    } finally {
      db.close()
    }
  }, 30_000)

  it.skipIf(process.env.GLASSNEWS_R19_BENCHMARK !== '1')(
    'measures R19 P95 benchmarks and R18 zero-regression on 10k topics / 100k sources / 1M observations / 50 dossiers',
    () => {
      const db = new DatabaseSync(':memory:')
      try {
        migrateDatabase(db)
        const now = new Date('2026-12-17T12:00:00.000Z')
        const nowIso = now.toISOString()
        const windowStart = new Date(now.getTime() - 24 * 3_600_000).toISOString()
        const tOld = new Date(now.getTime() - 30 * 3_600_000).toISOString()
        const tRecent = new Date(now.getTime() - 3_600_000).toISOString()
        const baseHost = makeHttps('example.com', '')

        db.exec(`
          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 10000)
          INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
          SELECT 't'||i, 'Public report '||i, 'Neutral summary '||i, '[]', CASE WHEN i%3=0 THEN 'finance' WHEN i%3=1 THEN 'tech' ELSE 'hot' END, (i%100), 0, '', '[]', '${nowIso}' FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 100000)
          INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
          SELECT 's'||i, '${baseHost}'||i, CASE WHEN i%2=0 THEN 'reuters' ELSE 'weibo' END, CASE WHEN i%2=0 THEN 'global' ELSE 'cn' END,
            'Article '||i||' revenue +'||(10 + i%20)||'%', 'Excerpt '||i||' Q4 volume '||(100 + i%500),
            '${windowStart}', '${nowIso}', 'h'||i, '{}', 'neutral', 'source-published', CASE WHEN i%2=0 THEN 'Reuters' ELSE 'Weibo' END
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 2000)
          INSERT INTO topic_sources(topic_id, source_id)
          SELECT 't'||((i-1)%500 + 1), 's'||i FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 2000)
          INSERT INTO source_provenance(source_id, shingle_sig, reprint_group_key, is_reprint, provenance_kind, rumor_signal, computed_at)
          SELECT 's'||i, '0000000000000001', 'rg-'||((i-1)%500 + 1), CASE WHEN i%2=0 THEN 1 ELSE 0 END,
            CASE WHEN i%2=0 THEN 'syndicated_reprint' ELSE 'earliest_observed' END, 'rumor', '${nowIso}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 500)
          INSERT INTO topic_rumor_state(topic_id, rumor_domain, auto_state, before_source_id, before_snippet, after_source_id, after_snippet, transitioned_at, updated_at)
          SELECT 't'||i,
            CASE WHEN i%5=0 THEN 'tech-ai' WHEN i%5=1 THEN 'finance-biz' WHEN i%5=2 THEN 'society' WHEN i%5=3 THEN 'ent-gossip' ELSE 'sports' END,
            CASE WHEN i%4=0 THEN 'confirmed' WHEN i%4=1 THEN 'debunked' WHEN i%4=2 THEN 'disputed' ELSE 'unverified' END,
            's'||i, 'Initial rumor snippet '||i, 's'||(i+500), 'Official update snippet '||i, '${tRecent}', '${nowIso}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM ids WHERE i < 99)
          INSERT INTO topic_observations(topic_id, source_id, board, tier, observed_at, kind, title, excerpt, time_basis, rank, eligible)
          SELECT 't'||(((CAST(substr(s.id,2) AS INTEGER)-1)%10000)+1),
            s.id, 'board-'||(CAST(substr(s.id,2) AS INTEGER)%56), 'cn-direct',
            strftime('%Y-%m-%dT%H:%M:%fZ', '${nowIso}', '-'||(ids.i*7 + CAST(substr(s.id,2) AS INTEGER)%5)||' hours'),
            'sample', s.title, s.excerpt, 'source-published', 10 + (CAST(substr(s.id,2) AS INTEGER)%40), 0
          FROM ids
          CROSS JOIN (SELECT id, title, excerpt FROM sources WHERE CAST(substr(id,2) AS INTEGER) % 10 = 0) s;

          INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('board-1', '${nowIso}', 'success', 'cn-direct');
          INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('history', '2026-12-01T00:00:00.000Z', 'success', 'cn-direct');

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
          INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
          SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${tOld}',
            'Order volume $'||(120+i%7), 'Quarterly data', '${baseHost}a', '${windowStart}', 'source-published', 'k-old-'||i, '${tOld}'
          FROM ids;

          WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
          INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
          SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${tRecent}',
            'Order volume $'||(150+i%7), 'Quarterly data', '${baseHost}a', '${windowStart}', 'source-published', 'k-new-'||i, '${tRecent}'
          FROM ids;
        `)

        let targetDossierId = ''
        for (let d = 0; d < 50; d += 1) {
          const dossier = createDossier(db, {
            title: `Bench Dossier #${d + 1}`,
            angleNote: 'Scale verification dossier',
            targetPlatform: d % 4 === 0 ? 'wechat' : d % 4 === 1 ? 'bilibili' : d % 4 === 2 ? 'xiaohongshu' : 'research',
            status: d % 2 === 0 ? 'drafting' : 'researching',
            tags: ['benchmark', 'r19'],
          })
          if (d === 0) {
            targetDossierId = dossier.id
            for (let t = 1; t <= 10; t += 1) {
              addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: `t${t}`, title: `Public report ${t}` })
            }
          } else {
            addDossierItem(db, dossier.id, { itemKind: 'topic', entityId: `t${(d % 50) + 1}`, title: `Public report ${(d % 50) + 1}` })
          }
        }

        const listStats = measurePercentiles(() => listDossiers(db, { status: 'all', targetPlatform: 'all' }), 5, 25)
        const packetStats = measurePercentiles(() => buildDossierPacket(db, targetDossierId), 5, 25)
        const packet = buildDossierPacket(db, targetDossierId)!
        const briefAndCitationsStats = measurePercentiles(() => {
          buildCreatorBrief(packet, 'wechat', 'wechat-html')
          buildCreatorBrief(packet, 'bilibili', 'markdown')
          buildCreatorBrief(packet, 'xiaohongshu', 'markdown')
          buildResearchBrief(packet)
          for (const fmt of ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7'] as const) {
            buildCitationExport(packet, fmt)
          }
        }, 5, 25)
        const wxSample = buildCreatorBrief(packet, 'wechat', 'wechat-html')
        const cardsAndCheckStats = measurePercentiles(() => {
          buildXhsCardSpecs(packet)
          runDossierSelfCheck(wxSample.content, packet)
        }, 5, 25)

        const changeRow = db.prepare('SELECT id, topic_id FROM report_revisions ORDER BY id ASC LIMIT 1').get() as { id: number; topic_id: string }
        const changeAfter = db.prepare('SELECT id, topic_id FROM report_revisions WHERE topic_id = ? ORDER BY id DESC LIMIT 1').get(changeRow.topic_id) as { id: number; topic_id: string }
        const differenceId = `${changeAfter.topic_id}|number|qty:USD|${changeRow.id}|${changeAfter.id}`
        const scope = progressScope({})

        const frontPageStats = measurePercentiles(() => buildFrontPageOverview(db, {}, {}, now), 3, 25)
        const rumorsListStats = measurePercentiles(() => listRumorTopics(db, { domain: 'all', status: 'all', hours: 72, limit: 60 }, now), 3, 25)
        const provenanceStats = measurePercentiles(() => buildTopicProvenancePacket(db, 't1'), 5, 25)
        const differenceStats = measurePercentiles(() => getReportDifferenceById(db, changeAfter.topic_id, differenceId), 5, 20)
        const trends30dStats = measurePercentiles(() => getTrendSeries(db, scope, 30, false, now), 1, 10)

        const result = {
          generatedAt: new Date().toISOString(),
          cpu: cpus()[0]?.model.trim(),
          corpus: {
            topics: 10_000,
            sources: 100_000,
            observations: 1_000_000,
            rumorTopics: 500,
            dossiers: 50,
            targetDossierSources: packet.sources.length,
          },
          r19MetricsMs: {
            listDossiersP50Ms: listStats.p50Ms,
            listDossiersP95Ms: listStats.p95Ms,
            buildDossierPacketP50Ms: packetStats.p50Ms,
            buildDossierPacketP95Ms: packetStats.p95Ms,
            buildCreatorBriefAndCitationsP50Ms: briefAndCitationsStats.p50Ms,
            buildCreatorBriefAndCitationsP95Ms: briefAndCitationsStats.p95Ms,
            cardsAndSelfCheckP50Ms: cardsAndCheckStats.p50Ms,
            cardsAndSelfCheckP95Ms: cardsAndCheckStats.p95Ms,
          },
          r19BudgetsMs: {
            listDossiersP95Ms: 100,
            buildDossierPacketP95Ms: 120,
            buildCreatorBriefAndCitationsP95Ms: 50,
            cardsAndSelfCheckP95Ms: 50,
          },
          zeroRegressionP95Ms: {
            frontPageP95Ms: frontPageStats.p95Ms,
            rumorsListP95Ms: rumorsListStats.p95Ms,
            provenancePacketP95Ms: provenanceStats.p95Ms,
            differenceP95Ms: differenceStats.p95Ms,
            trends30dP95Ms: trends30dStats.p95Ms,
          },
          zeroRegressionBudgetsMs: {
            frontPageP95Ms: 150,
            rumorsListP95Ms: 150,
            provenancePacketP95Ms: 100,
            differenceP95Ms: 100,
            trends30dP95Ms: 300,
          },
          passed:
            listStats.p95Ms <= 100 &&
            packetStats.p95Ms <= 120 &&
            briefAndCitationsStats.p95Ms <= 50 &&
            cardsAndCheckStats.p95Ms <= 50 &&
            frontPageStats.p95Ms <= 150 &&
            rumorsListStats.p95Ms <= 150 &&
            provenanceStats.p95Ms <= 100 &&
            differenceStats.p95Ms <= 100 &&
            trends30dStats.p95Ms <= 300,
        }

        const outDir = resolve(process.cwd(), 'artifacts', 'r19')
        mkdirSync(outDir, { recursive: true })
        writeFileSync(join(outDir, 'benchmark-r19.json'), JSON.stringify(result, null, 2), 'utf8')
        process.stdout.write('R19 Benchmark ' + JSON.stringify(result) + '\n')

        expect(result.r19MetricsMs.listDossiersP95Ms).toBeLessThanOrEqual(100)
        expect(result.r19MetricsMs.buildDossierPacketP95Ms).toBeLessThanOrEqual(120)
        expect(result.r19MetricsMs.buildCreatorBriefAndCitationsP95Ms).toBeLessThanOrEqual(50)
        expect(result.r19MetricsMs.cardsAndSelfCheckP95Ms).toBeLessThanOrEqual(50)
        expect(result.zeroRegressionP95Ms.frontPageP95Ms).toBeLessThanOrEqual(150)
        expect(result.zeroRegressionP95Ms.rumorsListP95Ms).toBeLessThanOrEqual(150)
        expect(result.zeroRegressionP95Ms.provenancePacketP95Ms).toBeLessThanOrEqual(100)
        expect(result.zeroRegressionP95Ms.differenceP95Ms).toBeLessThanOrEqual(100)
        expect(result.zeroRegressionP95Ms.trends30dP95Ms).toBeLessThanOrEqual(300)
      } finally {
        db.close()
      }
    },
    300_000,
  )
})
