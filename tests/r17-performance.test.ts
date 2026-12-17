import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { cpus } from 'node:os'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { getTrendSeries, listCatchUp, progressScope } from '../electron/backend/progress'
import { buildFrontPageOverview, getReportDifferenceById } from '../electron/backend/front-page'

it.skipIf(process.env.GLASSNEWS_R17_BENCHMARK !== '1')('measures R17 front page and difference queries on 100k sources and 1M observations', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    const now = new Date('2026-12-17T12:00:00.000Z')
    const nowIso = now.toISOString()
    const windowStart = new Date(now.getTime() - 24 * 3_600_000).toISOString()
    db.exec(`
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 10000)
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      SELECT 't'||i, 'Public report '||i, '', '[]', CASE WHEN i%3=0 THEN 'finance' WHEN i%3=1 THEN 'tech' ELSE 'hot' END, (i%100), 0, '', '[]', '${nowIso}' FROM ids;
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 100000)
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment, time_basis, source_label)
      SELECT 's'||i, 'https://example.com/'||i, 'weibo', 'cn', 'Article '||i, 'Excerpt '||i,
        '${windowStart}', '${nowIso}', 'h'||i, '{}', 'neutral', 'source-published', 'fixture'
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
    `)
    // 5k in-window topics get two revisions (one before the window, one inside) that form a numeric change.
    db.exec(`
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
      INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
      SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${new Date(now.getTime() - 30 * 3_600_000).toISOString()}',
        'Order volume $'||(120+i%7), 'Quarterly data', 'https://example.com/a', '${windowStart}', 'source-published', 'k-old-'||i, '${new Date(now.getTime() - 30 * 3_600_000).toISOString()}'
      FROM ids;
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 5000)
      INSERT INTO report_revisions(topic_id, source_id, board, observed_seq, observed_at, title, excerpt, url, published_at, time_basis, content_key, recorded_at)
      SELECT 't'||i, 's'||(i*10 - 9), 'board-1', 0, '${new Date(now.getTime() - 3_600_000).toISOString()}',
        'Order volume $'||(150+i%7), 'Quarterly data', 'https://example.com/a', '${windowStart}', 'source-published', 'k-new-'||i, '${new Date(now.getTime() - 3_600_000).toISOString()}'
      FROM ids;
      INSERT INTO observation_runs(board, observed_at, status, tier) VALUES ('history', '2026-12-01T00:00:00.000Z', 'success', 'cn-direct');
    `)
    const changeRow = db.prepare("SELECT id, topic_id FROM report_revisions ORDER BY id ASC LIMIT 1").get() as { id: number; topic_id: string }
    const changeAfter = db.prepare("SELECT id, topic_id FROM report_revisions WHERE topic_id = ? ORDER BY id DESC LIMIT 1").get(changeRow.topic_id) as { id: number; topic_id: string }
    const differenceId = `${changeAfter.topic_id}|number|qty:USD|${changeRow.id}|${changeAfter.id}`
    const scope = progressScope({})
    const p95 = (work: () => unknown, warm = 10, runs = 20) => {
      for (let i = 0; i < warm; i += 1) work()
      const times = Array.from({ length: runs }, () => {
        const start = performance.now()
        work()
        return performance.now() - start
      }).sort((a, b) => a - b)
      return Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2))
    }
    const overview = () => buildFrontPageOverview(db, {}, {}, now)
    const first = overview()
    expect(first.headlines.length + first.changes.length).toBeLessThanOrEqual(5)
    expect(getReportDifferenceById(db, changeAfter.topic_id, differenceId)).not.toBeNull()
    // Cold measurement before any repeated query.
    const coldStart = performance.now()
    const coldOverview = overview()
    const coldOverviewMs = Number((performance.now() - coldStart).toFixed(2))
    const coldTrendsStart = performance.now()
    getTrendSeries(db, scope, 30, false, now)
    const coldTrendsMs = Number((performance.now() - coldTrendsStart).toFixed(2))

    const result = {
      cpu: cpus()[0]?.model.trim(),
      coldOverviewMs, coldTrendsMs,
      overviewP95: p95(overview, 3, 30),
      differenceP95: p95(() => getReportDifferenceById(db, changeAfter.topic_id, differenceId), 5, 20),
      catchUpP95: p95(() => listCatchUp(db, scope), 2, 10),
      trendsP95: p95(() => getTrendSeries(db, scope, 30, false, now), 1, 10),
      firstEntries: first.headlines.length + first.changes.length,
      coldOverviewEntries: coldOverview.headlines.length + coldOverview.changes.length,
    }
    process.stdout.write('R17 SQLite ' + JSON.stringify(result) + '\n')
    expect(result.overviewP95).toBeLessThanOrEqual(150)
    expect(result.differenceP95).toBeLessThanOrEqual(100)
    expect(result.catchUpP95).toBeLessThanOrEqual(150)
    expect(result.trendsP95).toBeLessThanOrEqual(300)
  } finally { db.close() }
}, 300_000)
