import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDatabase, getDatabase } from '../electron/backend/database'
import { captureBackendSource, writeBackendWorkspace } from '../electron/backend/topic-store'
import { collectProtectedEntities } from '../electron/backend/storage-maintenance'
import { generateDailyBriefing } from '../electron/backend/briefing'
import { readAndCacheArticle } from '../electron/backend/article-reader'
import { restoreFullWorkspaceBackupPayload, buildFullWorkspaceBackup, validateBackupPayload } from '../electron/backup-service'
import { querySearchIndex, rebuildSearchIndex } from '../electron/backend/search-index'
import { syncBackendFeed, listBackendFeeds } from '../electron/backend/sync-engine'

let dir = ''
vi.mock('electron', () => ({
  app: { getPath: () => dir ||= mkdtempSync(join(tmpdir(), 'gn-r11-')), getVersion: () => '0.1.0' },
  dialog: {}, safeStorage: { isEncryptionAvailable: () => false },
}))
afterEach(() => {
  closeDatabase()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})
it('protects manual_save without tracking', () => {
  writeBackendWorkspace({ snapshots: [{ topicId: 'abc', trigger: 'manual_save' }] })
  expect(collectProtectedEntities(getDatabase()).topicIds.has('abc')).toBe(true)
})
it('rejects historical regeneration', () => {
  expect(() => generateDailyBriefing({ dateKey: '2001-01-01' })).toThrow()
})
it('preserves a readable pinned document after offline refresh', async () => {
  const url = 'https://example.org/story'
  const good = await readAndCacheArticle({ url }, { fetchImpl: async () => new Response('<html><body><article><p>' + '这是一个测试用的离线阅读段落。'.repeat(90) + '</p></article></body></html>', { headers: { 'Content-Type': 'text/html' } }) })
  expect(good.status).toBe('ok')
  getDatabase().exec('UPDATE article_cache SET offline_pinned=1')
  const next = await readAndCacheArticle({ url, forceRefresh: true }, { fetchImpl: async () => { throw Error('offline') }, retries: 0 })
  expect(next.plainText).toBe(good.plainText)
  expect(getDatabase().prepare('SELECT status FROM article_cache').get()?.status).toBe('ok')
})
it('restores user evidence into an empty library and passes integrity checks', async () => {
  const item = await captureBackendSource({ rawInput:'海上观测台' })
  const id = item.cluster!.id
  writeBackendWorkspace({ trackings: { [id]: {status:'watching'} } })
  const backup = buildFullWorkspaceBackup()
  expect(backup.data.evidence?.sources).toHaveLength(1)
  const db = getDatabase()
  db.exec('DELETE FROM topics; DELETE FROM sources')
  const result = restoreFullWorkspaceBackupPayload(backup)
  expect(result.ok, result.error).toBe(true)
  expect(db.prepare('SELECT topic_id FROM topic_sources').get()?.topic_id).toBe(id)
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  expect(db.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
})
it('rejects truncated current backup', () => {
  const b = buildFullWorkspaceBackup()
  expect(validateBackupPayload({ ...b, data: { ...b.data, swarmRuns: undefined } }).ok).toBe(false)
})
it('indexes a new capture in an already populated index', async () => {
  await captureBackendSource({ rawInput: '先导测试' })
  rebuildSearchIndex()
  await captureBackendSource({ rawInput: 'qzmelody 音乐节' })
  expect(querySearchIndex({ query: 'qzmelody' }).hits.length).toBeGreaterThan(0)
})
it('counts distinct same-host subscriptions', async () => {
  for (const key of ['music','space']) {
    await syncBackendFeed('https://example.org/rss/' + key, undefined, {
      fetchImpl: async () => new Response('<rss><channel><item><title>' + key + '</title><link>https://example.org/' + key + '</link></item></channel></rss>'),
    })
  }
  expect(listBackendFeeds().map(x => x.itemCount)).toEqual([1,1])
})
