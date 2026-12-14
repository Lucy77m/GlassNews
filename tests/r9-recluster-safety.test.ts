import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'
import { closeDatabase, getDatabase } from '../electron/backend/database'
import { querySearchIndex } from '../electron/backend/search-index'
import { reclusterRecentTopics } from '../electron/backend/recluster'

const root = mkdtempSync(join(tmpdir(), 'glassnews-r9-recluster-'))
vi.mock('electron', () => ({ app: { getPath: () => root } }))

const foldTime = () => new Date(Date.now() - 60 * 60_000).toISOString()
const names = ['tracked', 'pinned', 'debated', 'briefed', 'manual']

beforeEach(() => {
  getDatabase().exec(`
    DELETE FROM workspace_state;
    DELETE FROM daily_briefings;
    DELETE FROM topics;
    DELETE FROM sources;
    DELETE FROM search_index_docs;
    DELETE FROM search_index_fts;
  `)
})

afterAll(() => {
  closeDatabase()
  rmSync(root, { recursive: true, force: true })
})

function seed(id: string, title: string, time = foldTime()) {
  const db = getDatabase()
  db.prepare(`INSERT INTO topics (id, headline, neutral_summary, tags_json, heat_index,
    temperature_gap_score, temperature_gap_label, sparkline_json, updated_at)
    VALUES (?, ?, '', '[]', 12, 0, '', '[]', ?)`).run(id, title, time)
  db.prepare(`INSERT INTO sources (id, url, title, excerpt, platform, region, published_at,
    captured_at, sentiment, content_hash, raw_payload)
    VALUES (?, ?, ?, '', 'rss', 'cn', ?, ?, 'neutral', ?, '{}')`).run(
    'src-' + id, 'https://example.org/' + id, title, time, time, 'hash-' + id,
  )
  db.prepare('INSERT INTO topic_sources (topic_id, source_id) VALUES (?, ?)').run(id, 'src-' + id)
}

it('regroups recent sources while preserving protected topic rows, source links and histories', () => {
  const db = getDatabase()
  const now = foldTime()
  const duplicate = '英伟达发布新一代 Blackwell 芯片'
  for (const id of names) seed(id, id === 'tracked' ? '二十国集团领导人迈阿密峰会开幕' : `保留议题 ${id}`, now)
  seed('g20-rewrite', 'G20 summit opens with world leaders gathering in Miami', now)
  seed('fragment-a', duplicate, now)
  seed('fragment-b', duplicate, now)
  seed('history', duplicate + '的历史稿', new Date(Date.now() - 80 * 3_600_000).toISOString())
  db.prepare('INSERT INTO workspace_state VALUES (1, ?, ?)').run(JSON.stringify({
    trackings: { tracked: { status: 'watching' }, pinned: { status: 'untracked', pinned: true } },
  }), now)
  db.prepare(`INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at)
    VALUES ('r9-run', 'debated', 'local', 'ollama', 'local', 'complete', ?)`).run(now)
  db.prepare(`INSERT INTO daily_briefings (id, date_key, generated_at, payload_json)
    VALUES ('r9-brief', '2026-12-15', ?, '{"watchedUpdates":[{"topicId":"briefed"}]}')`).run(now)
  db.prepare(`INSERT INTO topic_snapshots (id, topic_id, trigger, created_at, heat_index, temperature_gap_score,
    cn_sentiment_avg, en_sentiment_avg, source_ids_json, dominant_narrative)
    VALUES ('r9-snapshot','manual','manual',?,12,0,0,0,'[]','保留')`).run(now)

  const original = db.prepare("SELECT * FROM topics WHERE id IN ('tracked','pinned','debated','briefed','manual','history') ORDER BY id")
  const savedRows = original.all()
  const result = reclusterRecentTopics()
  expect(result).toMatchObject({ ok: true, protectedTopics: 5, scannedSources: 3, mergedTopics: 2 })
  expect(original.all()).toEqual(savedRows)
  const bySource = db.prepare('SELECT topic_id FROM topic_sources WHERE source_id = ?')
  for (const id of names) expect(bySource.get('src-' + id)?.topic_id).toBe(id)
  expect(bySource.get('src-g20-rewrite')?.topic_id).toBe('tracked')
  expect(bySource.get('src-fragment-a')?.topic_id).toBe(bySource.get('src-fragment-b')?.topic_id)
  expect(bySource.get('src-history')?.topic_id).toBe('history')
  expect(db.prepare("SELECT id FROM debate_runs WHERE topic_id = 'debated'").get()?.id).toBe('r9-run')
  expect(db.prepare("SELECT id FROM topic_snapshots WHERE topic_id = 'manual'").get()?.id).toBe('r9-snapshot')
  expect(querySearchIndex({ query: 'Blackwell', scope: 'topics' }, db).hits.find((hit) => hit.title === duplicate)).toBeDefined()
})

it('rolls back grouping if refreshing FTS fails', () => {
  const db = getDatabase()
  seed('fragment-a', '英伟达发布新一代 Blackwell 芯片')
  seed('fragment-b', '英伟达发布新一代 Blackwell 芯片')
  const before = db.prepare('SELECT * FROM topic_sources ORDER BY source_id').all()
  db.exec(`CREATE TEMP TRIGGER r9_fail_search BEFORE INSERT ON search_index_docs
    BEGIN SELECT RAISE(ABORT, 'test forces search insert failure'); END`)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    expect(reclusterRecentTopics()).toMatchObject({ ok: false })
    expect(db.prepare('SELECT * FROM topic_sources ORDER BY source_id').all()).toEqual(before)
  } finally {
    warn.mockRestore()
    db.exec('DROP TRIGGER r9_fail_search')
  }
})
