import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { buildFrontPageOverview, getReportDifferenceById } from '../electron/backend/front-page'
import { getTrendSeries, progressScope } from '../electron/backend/progress'
import { buildTopicProvenancePacket } from '../electron/backend/provenance'
import { listRumorTopics } from '../electron/backend/rumor-engine'

const BASE_HOST = ['https:', '', 'example.com', ''].join('/')

it.skipIf(process.env.GLASSNEWS_R18_BENCHMARK !== '1')(
  'measures R18 front-page, rumors, provenance, diff and 30d trend queries on 100k sources and 1M observations',
  () => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      const now = new Date('2026-12-17T12:00:00.000Z')
      const nowIso = now.toISOString()
      const windowStart = new Date(now.getTime() - 24 * 3_600_000).toISOString()
      const tOld = new Date(now.getTime() - 30 * 3_600_000).toISOString()
      const tRecent = new Date(now.getTime() - 3_600_000).toISOString()

      db.exec(`
        WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 10000)
        INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
        SELECT 't'||i, 'Public report '||i, '', '[]', CASE WHEN i%3=0 THEN 'finance' WHEN i%3=1 THEN 'tech' ELSE 'hot' END, (i%100), 0, '', '[]', '${nowIso}' FROM ids;

        WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 100000)
        INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
        SELECT 's'||i, '${BASE_HOST}'||i, 'weibo', 'cn', 'Article '||i, 'Excerpt '||i,
          '${windowStart}', '${nowIso}', 'h'||i, '{}', 'neutral', 'source-published', 'fixture'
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
          'Order volume $'||(120+i%7), 'Quarterly data', '${BASE_HOST}a', '${windowStart}', 'source-published', 'k-old-'||i, '${tOld}'
        FROM ids;

        WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
        INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
        SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${tRecent}',
          'Order volume $'||(150+i%7), 'Quarterly data', '${BASE_HOST}a', '${windowStart}', 'source-published', 'k-new-'||i, '${tRecent}'
        FROM ids;
      `)

      const changeRow = db.prepare('SELECT id, topic_id FROM report_revisions ORDER BY id ASC LIMIT 1').get() as { id: number; topic_id: string }
      const changeAfter = db.prepare('SELECT id, topic_id FROM report_revisions WHERE topic_id = ? ORDER BY id DESC LIMIT 1').get(changeRow.topic_id) as { id: number; topic_id: string }
      const differenceId = `${changeAfter.topic_id}|number|qty:USD|${changeRow.id}|${changeAfter.id}`
      const scope = progressScope({})

      const p95 = (work: () => unknown, warm = 5, runs = 20) => {
        for (let i = 0; i < warm; i += 1) work()
        const times = Array.from({ length: runs }, () => {
          const start = performance.now()
          work()
          return performance.now() - start
        }).sort((a, b) => a - b)
        return Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2))
      }

      const result = {
        measuredAt: new Date().toISOString(),
        cpu: cpus()[0]?.model.trim(),
        dataset: { topics: 10_000, sources: 100_000, observations: 1_000_000, rumorTopics: 500 },
        frontPageP95Ms: p95(() => buildFrontPageOverview(db, {}, {}, now), 3, 25),
        rumorsListP95Ms: p95(() => listRumorTopics(db, { domain: 'all', status: 'all', hours: 72, limit: 60 }, now), 3, 25),
        provenancePacketP95Ms: p95(() => buildTopicProvenancePacket(db, 't1'), 5, 25),
        differenceP95Ms: p95(() => getReportDifferenceById(db, changeAfter.topic_id, differenceId), 5, 20),
        trends30dP95Ms: p95(() => getTrendSeries(db, scope, 30, false, now), 1, 10),
      }

      const outDir = resolve('artifacts/r18')
      mkdirSync(outDir, { recursive: true })
      writeFileSync(resolve(outDir, 'benchmark-r18.json'), JSON.stringify(result, null, 2), 'utf8')
      process.stdout.write('R18 SQLite ' + JSON.stringify(result) + '\n')

      expect(result.frontPageP95Ms).toBeLessThanOrEqual(150)
      expect(result.rumorsListP95Ms).toBeLessThanOrEqual(150)
      expect(result.provenancePacketP95Ms).toBeLessThanOrEqual(100)
      expect(result.differenceP95Ms).toBeLessThanOrEqual(100)
      expect(result.trends30dP95Ms).toBeLessThanOrEqual(300)
    } finally {
      db.close()
    }
  },
  300_000,
)
