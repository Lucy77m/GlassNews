import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CandidateIndex } from '@/core/clustering/candidate-index'
import { migrateDatabase } from '../../electron/backend/database'
import { reclusterRecentTopics } from '../../electron/backend/recluster'
import { rebuildSearchIndex, refreshSearchAfterRecluster } from '../../electron/backend/search-rebuild'
import { reconcileEmbeddingReranks, TOPIC_WRITE_BATCH_SIZE, updateMetrics, updateTopicMetricsBatch } from '../../electron/backend/topic-store'

const fixture = vi.hoisted(() => ({ getDb: vi.fn<() => DatabaseSync>(), embed: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: () => '' } }))
vi.mock('../../electron/backend/database', async (original) => ({
  ...await original<typeof import('../../electron/backend/database')>(), getDatabase: fixture.getDb,
}))
vi.mock('../../electron/backend/embedding-reranker', () => ({ computeEmbeddingRerank: fixture.embed }))
vi.mock('../../electron/translation-service', () => ({
  loadLocalTranslationIndex: () => new Map(), loadTranslationsByTextMap: () => new Map(),
}))
// Only the DB-backed fixture workspace is used; no file-backed profile is read.
vi.mock('../../electron/backend/storage-maintenance', () => ({
  collectProtectedEntities: () => ({ topicIds: new Set(['protected']) }),
}))

const now = '2026-12-21T14:00:00.000Z'
const recent = '2026-12-21T13:00:00.000Z'
const old = '2026-12-12T12:00:00.000Z'
let db: DatabaseSync

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
  db = new DatabaseSync(':memory:')
  migrateDatabase(db)
  fixture.getDb.mockReturnValue(db)
  fixture.embed.mockReset()
})
afterEach(() => {
  vi.restoreAllMocks()
  fixture.getDb.mockReset()
  db.close()
  vi.useRealTimers()
})

function topic(id: string, headline = id, timestamp = recent) {
  db.prepare(`INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,
    temperature_gap_label,sparkline_json,updated_at,category) VALUES(?,?,'','[]',12,0,'','[12]',?,'tech')`)
    .run(id, headline, timestamp)
}
function source(id: string, attached: string, region = 'en', time = recent, title = 'Satellite telemetry calibration window') {
  db.prepare(`INSERT INTO sources(id,url,title,excerpt,platform,region,published_at,captured_at,sentiment,content_hash,raw_payload)
    VALUES(?,?,?,'','rss',?,?,?,'neutral',?,'{}')`).run(id, 'https://synthetic.example.test/' + id, title, region, time, time, id)
  db.prepare('INSERT INTO topic_sources(topic_id,source_id) VALUES(?,?)').run(attached, id)
}
function searchId(docId: string) {
  return db.prepare('SELECT doc_id,fts_rowid,title FROM search_index_docs WHERE doc_id=?').get(docId)
}

describe('R30 B08/B09 bounded topic recomputation', () => {
  it('reuses the rerank reads and checks live protection after the legal model response', async () => {
    topic('target', 'Independent fixture target')
    topic('former-a')
    topic('former-b')
    source('src-a', 'former-a')
    source('src-b', 'former-b')
    source('s-target', 'target')
    const gray = { id: 'target', headline: 'Independent fixture target', neutralSummary: '', lexicalScore: 0.2 }
    const candidates = { match: () => null, findGrayZoneCandidates: () => [gray] } as unknown as CandidateIndex
    fixture.embed.mockImplementationOnce(async () => {
      db.prepare('INSERT INTO progress_receipts(topic_id,seq,confirmed_at) VALUES(?,?,?)').run('former-a', 1, now)
      return { applied: true, score: 0.75 }
    }).mockResolvedValue({ applied: true, score: 0.65 })
    const prepares = vi.spyOn(db, 'prepare')
    const result = await reconcileEmbeddingReranks(['src-b', 'src-a', 'src-b'], {
      settings: { enabled: true, provider: 'ollama', model: 'synthetic-no-network' }, candidates,
    })
    expect(result).toEqual({ enabled: true, checked: 2, applied: 2, moved: 2, fallbacks: 0, calls: 2 })
    const sql = prepares.mock.calls.map(([query]) => query)
    expect(sql.filter((query) => query.includes('WHERE s.id = ? LIMIT 1'))).toHaveLength(1)
    expect(sql.filter((query) => query.includes('COUNT(*) AS n FROM topic_sources'))).toHaveLength(1)
    expect(sql.filter((query) => query.includes('UPDATE topics\n  SET headline'))).toHaveLength(1)
    expect(fixture.embed).toHaveBeenCalledTimes(2)
    expect(db.prepare("SELECT id FROM topics WHERE id='former-a'").get()).toBeDefined()
    expect(db.prepare("SELECT id FROM topics WHERE id='former-b'").get()).toBeUndefined()
    expect(db.prepare("SELECT COUNT(*) AS n FROM topic_sources WHERE topic_id='target'").get()?.n).toBe(3)
  })

  it('produces byte-equivalent metric rows with the shared calculator and batches more than one ID window', () => {
    const ids = Array.from({ length: TOPIC_WRITE_BATCH_SIZE + 4 }, (_, index) => 'metric-' + index)
    for (const id of ids) {
      topic(id)
      source('en-' + id, id, 'en')
      source('cn-' + id, id, 'cn', recent, '卫星台架校准流程')
    }
    const columns = 'SELECT * FROM topics ORDER BY id'
    const prior = db.prepare(columns).all()
    db.exec('SAVEPOINT baseline')
    for (const id of ids) updateMetrics(id)
    const expected = db.prepare(columns).all()
    db.exec('ROLLBACK TO baseline; RELEASE baseline')
    expect(db.prepare(columns).all()).toEqual(prior)

    const sizeOfBatches: number[] = []
    const prepare = db.prepare.bind(db)
    vi.spyOn(db, 'prepare').mockImplementation((sql): StatementSync => {
      const statement = prepare(sql)
      if (sql.includes('metric_topic_id')) {
        const iterate = statement.iterate.bind(statement)
        vi.spyOn(statement, 'iterate').mockImplementation((value) => {
          sizeOfBatches.push((JSON.parse(String(value)) as string[]).length)
          return iterate(value)
        })
      }
      return statement
    })
    updateTopicMetricsBatch(db, ids)
    expect(sizeOfBatches).toEqual([TOPIC_WRITE_BATCH_SIZE, 4])
    expect(db.prepare(columns).all()).toEqual(expected)
  })

  it('preserves unrelated warm index rowids and removes an actually deleted topic’s derived rumor document', () => {
    topic('protected', 'Independent protected title', old)
    topic('outdated-topic', 'Old grouping title')
    source('keep', 'protected', 'cn', old, '独立保留历史')
    source('move', 'outdated-topic')
    db.prepare("INSERT INTO topic_rumor_state(topic_id,auto_state,updated_at) VALUES('outdated-topic','unverified',?)").run(recent)
    db.prepare(`INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,fetched_at)
      VALUES('local-article','https://synthetic.example.test/cached','Untouched article','[]','Local text','ok',?)`).run(recent)
    rebuildSearchIndex(db, { now: new Date(recent) })
    const original = searchId('article:local-article')
    const protectedDoc = searchId('topic:protected')
    expect(searchId('rumor:outdated-topic')).toBeDefined()
    const report = reclusterRecentTopics()
    expect(report).toMatchObject({ ok: true, scannedSources: 1 })
    expect(searchId('article:local-article')).toEqual(original)
    expect(searchId('topic:protected')).toEqual(protectedDoc)
    expect(searchId('rumor:outdated-topic')).toBeUndefined()
    expect(db.prepare("SELECT count(*) AS n FROM search_index_fts WHERE doc_id='rumor:outdated-topic'").get()?.n).toBe(0)
    const current = String(db.prepare("SELECT topic_id FROM topic_sources WHERE source_id='move'").get()?.topic_id)
    expect(searchId('topic:' + current)).toMatchObject({ title: 'Satellite telemetry calibration window' })
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='search_index_rebuilt_at'").get()?.value).toBe(recent)
    expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('updates debate titles derived from a changed topic without rebuilding unrelated debates', () => {
    const insertDebate = db.prepare(`INSERT INTO debate_runs
      (id,topic_id,provider_id,provider_kind,model,status,started_at,completed_at,output_json)
      VALUES(?,?,'local-fixture','local','synthetic','completed',?,?,'{"summary":"Fixture discussion"}')`)
    for (const id of ['changed', 'unrelated', 'deleted']) {
      topic(id, 'Prior ' + id)
      insertDebate.run(id, id, recent, recent)
    }
    rebuildSearchIndex(db)
    const unrelated = searchId('debate:unrelated')
    db.prepare('UPDATE topics SET headline = ? WHERE id = ?').run('Updated fixture headline', 'changed')
    db.prepare('DELETE FROM topics WHERE id = ?').run('deleted')
    refreshSearchAfterRecluster(db)

    expect(searchId('debate:changed')).toMatchObject({ title: 'Updated fixture headline' })
    expect(searchId('debate:unrelated')).toEqual(unrelated)
    expect(searchId('debate:deleted')).toBeUndefined()
  })

  it('rolls back changed memberships and the warm index together when a targeted search insert fails', () => {
    topic('old-cluster', 'Prior grouping')
    source('moving', 'old-cluster')
    rebuildSearchIndex(db)
    const before = db.prepare('SELECT * FROM topic_sources').all()
    const docs = db.prepare('SELECT * FROM search_index_docs ORDER BY doc_id').all()
    db.exec(`CREATE TEMP TRIGGER reject_new_topic_document BEFORE INSERT ON search_index_docs
      WHEN NEW.kind='topic' BEGIN SELECT RAISE(ABORT,'synthetic index write failure'); END`)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(reclusterRecentTopics().ok).toBe(false)
    expect(db.prepare('SELECT * FROM topic_sources').all()).toEqual(before)
    expect(db.prepare('SELECT * FROM search_index_docs ORDER BY doc_id').all()).toEqual(docs)
  })
})
