import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { cpus } from 'node:os'

vi.mock('electron', () => ({ app: { getPath: () => '' } }))

import { migrateDatabase } from '../electron/backend/database'
import { getTrendSeries, listCatchUp, progressScope } from '../electron/backend/progress'

it.skipIf(process.env.GLASSNEWS_R16_BENCHMARK !== '1')('measures 30 warmed queries on 100k sources and 1M observations', () => {
  const db = new DatabaseSync(':memory:')
  try {
    migrateDatabase(db)
    const now = new Date('2026-12-16T12:00:00.000Z')
    db.exec(`
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 10000)
      INSERT INTO topics(id, headline, neutral_summary, tags_json, category, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
      SELECT 't'||i, 'Public report '||i, '', '[]', 'tech', (i%100), 0, '', '[]', '2026-12-16T00:00:00.000Z' FROM ids;
      WITH RECURSIVE ids(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM ids WHERE i < 100000)
      INSERT INTO sources(id, url, platform, region, title, excerpt, published_at, captured_at, content_hash, raw_payload, sentiment)
      SELECT 's'||i, 'https://example.com/'||i, 'weibo', 'cn', 'Article '||i, '', '2026-12-16T00:00:00.000Z',
        '2026-12-16T00:00:00.000Z', 'h'||i, '{}', 'neutral' FROM ids;
      WITH RECURSIVE ids(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM ids WHERE i < 9)
      INSERT INTO topic_observations(topic_id, source_id, board, tier, observed_at, kind, title, rank, eligible)
      SELECT 't'||((CAST(substr(s.id,2) AS INTEGER)-1)%10000+1), s.id, 'board-'||(CAST(substr(s.id,2) AS INTEGER)%56),
        'cn-direct', strftime('%Y-%m-%dT%H:%M:%fZ', '2026-12-16T00:00:00Z', '-'||(i*3+(CAST(substr(s.id,2) AS INTEGER)%3))||' days'),
        CASE WHEN i = 0 AND CAST(substr(s.id,2) AS INTEGER)%10 = 0 THEN 'title' ELSE 'sample' END,
        s.title, 5, CASE WHEN i = 0 AND CAST(substr(s.id,2) AS INTEGER)%10 = 0 THEN 1 ELSE 0 END
      FROM ids CROSS JOIN sources s;
    `)
    const scope = progressScope({})
    const inbox = () => listCatchUp(db, scope)
    const trends = () => getTrendSeries(db, scope, 30, false, now)
    const p95 = (work: () => unknown) => {
      work()
      const times = Array.from({ length: 30 }, () => {
        const start = performance.now()
        work()
        return performance.now() - start
      }).sort((a, b) => a - b)
      return Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2))
    }
    const coldStart = performance.now()
    trends()
    const result = { cpu: cpus()[0]?.model.trim(), coldTrendsMs: Math.round(performance.now() - coldStart), inboxP95: p95(inbox), trendsP95: p95(trends) }
    process.stdout.write('R16 SQLite ' + JSON.stringify(result) + '\n')
    expect(result.inboxP95).toBeLessThanOrEqual(150)
    expect(result.trendsP95).toBeLessThanOrEqual(300)
  } finally { db.close() }
}, 180_000)

