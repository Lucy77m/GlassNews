import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stub = vi.hoisted(() => ({ root: '', boxes: vi.fn(), sync: vi.fn(), errors: vi.fn(), open: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => stub.root, getVersion: () => '0.1.2', getLocale: () => 'zh-CN' },
  dialog: { showMessageBox: stub.boxes, showMessageBoxSync: stub.sync, showErrorBox: stub.errors, showOpenDialog: stub.open, showOpenDialogSync: () => undefined },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { runAutoBackup, listAutoBackupFiles } from '../../electron/auto-backup-service'
import { conflicts, manifest } from '../../electron/backend/backup-evidence'
import { closeDatabase, getDatabase, getDatabasePath } from '../../electron/backend/database'
import { listGitHubTracks, recordGitHubRefresh, saveGitHubTrack } from '../../electron/backend/github-storage'
import { rebuildSearchIndex } from '../../electron/backend/search-index'
import { applyActiveCurationOverrides, mergeTopics, revertTopicCuration } from '../../electron/backend/topic-curation'
import { MAX_BACKUP_DOC_BYTES, selectBackupDocs } from '../../electron/backup-docs'
import { serializeBackup } from '../../electron/backup-file'
import {
  buildFullWorkspaceBackup, exportFullWorkspaceBackupToFile, importBackupWithDialog, restoreFullWorkspaceBackupFromFile,
  restoreFullWorkspaceBackupPayload, validateBackupPayload, type GlassNewsBackupV4,
} from '../../electron/backup-service'
import { prepareDatabase } from '../../electron/stability/recovery'
import { addSource, addTopic, countRows, dumpTables, expectSound, NOW, openWorkbench, searchOrphans, sourcesOf } from './fixtures'

const roots: string[] = []
const open: DatabaseSync[] = []

beforeEach(() => {
  stub.root = mkdtempSync(join(tmpdir(), 'gn-r43-backup-'))
  roots.push(stub.root)
  for (const mock of [stub.boxes, stub.sync, stub.errors, stub.open]) mock.mockReset()
})
afterEach(() => {
  for (const db of open.splice(0)) if (db.isOpen) db.close()
  closeDatabase()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function library(): DatabaseSync {
  const db = openWorkbench()
  open.push(db)
  return db
}

function setWorkspace(db: DatabaseSync, workspace: Record<string, unknown>): void {
  db.prepare('INSERT OR REPLACE INTO workspace_state (id, payload, updated_at) VALUES (1, ?, ?)').run(JSON.stringify(workspace), NOW)
}

/** A backup as it arrives from disk, optionally edited by hand with a matching manifest. */
function asFile(backup: GlassNewsBackupV4, change?: (data: Record<string, any>) => void): Record<string, unknown> {
  const file = JSON.parse(JSON.stringify(backup)) as { data: Record<string, unknown>; manifest: unknown }
  if (change) {
    change(file.data)
    file.manifest = manifest(file.data)
  }
  return file as unknown as Record<string, unknown>
}

function restore(db: DatabaseSync, payload: unknown): void {
  const result = restoreFullWorkspaceBackupPayload(payload, { dbInstance: db })
  if (!result.ok) throw new Error(result.error)
  expectSound(db)
  expect(searchOrphans(db)).toEqual({ docsWithoutText: 0, textWithoutDoc: 0 })
}

const undo = (db: DatabaseSync) =>
  revertTopicCuration(db, String(db.prepare('SELECT id FROM topic_curation_overrides').get()?.id), NOW)

describe('R43-04 a merge can still be undone after a backup round trip', () => {
  function merged(): DatabaseSync {
    const db = library()
    addTopic(db, 'a', '甲专题')
    addTopic(db, 'b', '乙专题')
    addSource(db, 'only-a', ['a'])
    addSource(db, 'both', ['a', 'b'])
    addSource(db, 'only-b', ['b'])
    expect(mergeTopics(db, { sourceTopicId: 'a', targetTopicId: 'b' }, NOW).ok).toBe(true)
    return db
  }

  it.each(['same library', 'empty library'])('in the %s', (place) => {
    const origin = merged()
    const file = asFile(buildFullWorkspaceBackup(origin))
    const db = place === 'same library' ? origin : library()
    restore(db, file)
    expect(applyActiveCurationOverrides(db)).toBe(0)
    expect(sourcesOf(db, 'b')).toEqual(['both', 'only-a', 'only-b'])
    expect(undo(db).ok).toBe(true)
    expect(sourcesOf(db, 'a')).toEqual(['both', 'only-a'])
    expect(sourcesOf(db, 'b')).toEqual(['both', 'only-b'])
    expect(db.prepare("SELECT headline, category, domain_theme FROM topics WHERE id = 'a'").get())
      .toEqual({ headline: '甲专题', category: 'ai', domain_theme: 'ai' })
    expectSound(db)
  })

  it.each(['same library', 'empty library'])('with the kept original topic and its analysis, in the %s', (place) => {
    const origin = library()
    addTopic(origin, 'a', '甲专题'); addTopic(origin, 'b', '乙专题')
    addSource(origin, 'only-a', ['a']); addSource(origin, 'only-b', ['b'])
    origin.prepare(`INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, output_json)
      VALUES ('run', 'a', 'p', 'byok', 'm', 'completed', ?, '{}')`).run(NOW)
    expect(mergeTopics(origin, { sourceTopicId: 'a', targetTopicId: 'b' }, NOW)).toMatchObject({ ok: true, keptTopicId: 'a' })
    const file = asFile(buildFullWorkspaceBackup(origin))
    const db = place === 'same library' ? origin : library()
    restore(db, file)
    expect(db.prepare('SELECT topic_id FROM debate_runs').all()).toEqual([{ topic_id: 'a' }])
    expect(sourcesOf(db, 'b')).toEqual(['only-a', 'only-b'])
    expect(undo(db).ok).toBe(true)
    expect(sourcesOf(db, 'a')).toEqual(['only-a'])
    expect(countRows(db, 'debate_runs')).toBe(1)
    expectSound(db)
  })

  it('in a library where the same ids mean something else', () => {
    const file = asFile(buildFullWorkspaceBackup(merged()))
    const db = library()
    addTopic(db, 'b', '本机的另一个专题')
    addSource(db, 'only-a', ['b'], { title: '本机的另一篇' })
    restore(db, file)
    const row = db.prepare('SELECT to_topic_id, payload_json FROM topic_curation_overrides').get()!
    const target = String(row.to_topic_id)
    expect(target).toMatch(/^b_restored_/)
    expect(undo(db).ok).toBe(true)
    expect(sourcesOf(db, target)).toEqual(['both', 'only-b'])
    expect(sourcesOf(db, 'a')).toEqual(['both', expect.stringMatching(/^only-a_restored_/)])
    expect(sourcesOf(db, 'b')).toEqual(['only-a'])
  })

  it('carries ids and public labels only', () => {
    const db = merged()
    db.prepare('UPDATE topic_curation_overrides SET payload_json = json_set(payload_json, \'$.article\', \'正文\', \'$.topic.body\', \'正文\')').run()
    const [override] = buildFullWorkspaceBackup(db).data.r23!.topicCurationOverrides
    expect(override.undo).toEqual({
      movedSourceIds: ['only-a'], sharedSourceIds: ['both'], topic: { headline: '甲专题', domainTheme: 'ai', category: 'ai', tagsJson: '["ai"]' },
    })
  })

  it.each([['missing', undefined], ['wrong type', { movedSourceIds: 'only-a' }], ['non-text ids', { movedSourceIds: [1] }]])(
    'says it cannot be undone when the list is %s', (_label, payload) => {
      const db = library()
      restore(db, asFile(buildFullWorkspaceBackup(merged()), (data) => { data.r23.topicCurationOverrides[0].undo = payload }))
      const before = dumpTables(db)
      expect(undo(db)).toMatchObject({ ok: false, error: 'curation_evidence_missing' })
      expect(dumpTables(db)).toEqual(before)
    })
})

describe('R43-05 conflicting ids are rewritten by kind', () => {
  /** Every id is the same text on purpose: topic, source, snapshot, change and plain words. */
  function backupWithSharedIds(): Record<string, unknown> {
    const db = library()
    addTopic(db, 'x', '备份里的专题')
    addSource(db, 'x', ['x'], { title: '备份里的来源' })
    db.exec(`
      INSERT INTO topic_snapshots VALUES ('x', 'x', 'manual', '${NOW}', 1, 1, 0, 0, '["x"]', 'x');
      INSERT INTO topic_changes (id, topic_id, from_snapshot_id, to_snapshot_id, kind, summary, source_ids_json, evidence_quality, created_at)
        VALUES ('x', 'x', 'x', 'x', 'heat', 'x', '["x"]', 'ok', '${NOW}');
      INSERT INTO read_items VALUES ('topic:x', 'topic', '${NOW}'), ('url:https://example.com/x', 'url', '${NOW}');
      INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, output_json)
        VALUES ('x', 'x', 'p', 'byok', 'x', 'completed', '${NOW}', '{"messages":[{"content":"x","citedSourceIds":["x"]}],"consensus":["x"]}');
      INSERT INTO article_highlights (id, article_url, normalized_url, article_title, platform, block_index, start_offset, end_offset,
        quote_text, prefix_text, suffix_text, color, note, category, created_at, updated_at)
        VALUES ('x', 'https://example.com/x', 'https://example.com/x', 'x', 'rss', 0, 0, 1, 'x', '', '', 'amber', 'x', 'quote', '${NOW}', '${NOW}');
      INSERT INTO topic_dossiers (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
        VALUES ('x', 'x', 'x', 'wechat', 'inbox', '["x"]', 'x', '${NOW}', '${NOW}');
      INSERT INTO dossier_items (id, dossier_id, item_kind, entity_id, title, excerpt, user_note, sort_order, added_at) VALUES
        ('i1', 'x', 'topic', 'x', 'x', 'x', 'x', 0, '${NOW}'), ('i2', 'x', 'highlight', 'x', 'x', 'x', 'x', 1, '${NOW}');
      INSERT INTO topic_curation_overrides (id, kind, source_id, from_topic_id, to_topic_id, reason, active, created_at)
        VALUES ('x', 'split', 'x', 'x', 'y', 'x', 1, '${NOW}');
    `)
    setWorkspace(db, {
      version: 1,
      trackings: { x: { topicId: 'x', status: 'watching', pinned: true, createdAt: NOW } },
      snapshots: [{ id: 'x', topicId: 'x', trigger: 'manual_save', sourceIds: ['x'], dominantNarrative: 'x' }],
      changes: [{ id: 'x', topicId: 'x', fromSnapshotId: 'x', toSnapshotId: 'x', summary: 'x', sourceIds: ['x'] }],
      savedArticles: [{ id: 'x', url: 'https://example.com/x', title: 'x', note: 'x', tags: ['x'], clusterId: 'x' }],
      clusterOverrides: { x: { headline: 'x' } },
      capsules: [{ id: 'x', clusterId: 'x', claim: 'x', verificationSourceIds: ['x'] }],
    })
    return asFile(buildFullWorkspaceBackup(db))
  }

  function conflicting(): DatabaseSync {
    const db = library()
    addTopic(db, 'x', '本机专题')
    addSource(db, 'x', ['x'], { title: '本机来源' })
    return db
  }

  it('moves every reference and leaves every word alone', () => {
    const db = conflicting()
    restore(db, backupWithSharedIds())
    const topic = String(db.prepare("SELECT id FROM topics WHERE headline = '备份里的专题'").get()?.id)
    const source = String(db.prepare("SELECT id FROM sources WHERE title = '备份里的来源'").get()?.id)
    const snapshot = String(db.prepare('SELECT id FROM topic_snapshots').get()?.id)
    const change = String(db.prepare('SELECT id FROM topic_changes').get()?.id)
    expect(new Set([topic, source, snapshot, change, 'x']).size).toBeGreaterThanOrEqual(4)
    expect(topic).not.toBe('x')
    expect(source).not.toBe('x')

    expect(db.prepare("SELECT headline FROM topics WHERE id = 'x'").get()?.headline).toBe('本机专题')
    expect(sourcesOf(db, 'x')).toEqual(['x'])
    expect(sourcesOf(db, topic)).toEqual([source])
    expect(db.prepare('SELECT topic_id, source_ids_json, dominant_narrative FROM topic_snapshots').get())
      .toEqual({ topic_id: topic, source_ids_json: JSON.stringify([source]), dominant_narrative: 'x' })
    expect(db.prepare('SELECT topic_id, from_snapshot_id, to_snapshot_id, summary FROM topic_changes').get())
      .toEqual({ topic_id: topic, from_snapshot_id: snapshot, to_snapshot_id: snapshot, summary: 'x' })
    expect(db.prepare('SELECT item_key FROM read_items ORDER BY kind').all().map((row) => row.item_key))
      .toEqual([`topic:${topic}`, 'url:https://example.com/x'])
    const run = db.prepare('SELECT id, topic_id, model, output_json FROM debate_runs').get()!
    expect([run.id, run.topic_id, run.model]).toEqual(['x', topic, 'x'])
    expect(JSON.parse(String(run.output_json))).toEqual({ messages: [{ content: 'x', citedSourceIds: [source] }], consensus: ['x'] })
    expect(db.prepare('SELECT id, note, article_title, quote_text FROM article_highlights').get())
      .toEqual({ id: 'x', note: 'x', article_title: 'x', quote_text: 'x' })
    expect(db.prepare('SELECT id, title, angle_note, tags_json FROM topic_dossiers').get())
      .toEqual({ id: 'x', title: 'x', angle_note: 'x', tags_json: '["x"]' })
    expect(db.prepare('SELECT entity_id, title, user_note FROM dossier_items ORDER BY id').all())
      .toEqual([{ entity_id: topic, title: 'x', user_note: 'x' }, { entity_id: 'x', title: 'x', user_note: 'x' }])
    expect(db.prepare('SELECT id, source_id, from_topic_id, to_topic_id, reason FROM topic_curation_overrides').get())
      .toEqual({ id: 'x', source_id: source, from_topic_id: topic, to_topic_id: 'y', reason: 'x' })

    const workspace = JSON.parse(String(db.prepare('SELECT payload FROM workspace_state').get()?.payload))
    expect(Object.keys(workspace.trackings)).toEqual([topic])
    expect(workspace.trackings[topic].topicId).toBe(topic)
    expect(workspace.snapshots[0]).toMatchObject({ id: snapshot, topicId: topic, sourceIds: [source], dominantNarrative: 'x' })
    expect(workspace.changes[0]).toMatchObject({ id: change, topicId: topic, fromSnapshotId: snapshot, summary: 'x', sourceIds: [source] })
    expect(workspace.savedArticles[0]).toMatchObject({ id: source, title: 'x', note: 'x', tags: ['x'], clusterId: topic })
    expect(workspace.clusterOverrides).toEqual({ [topic]: { headline: 'x' } })
    expect(workspace.capsules[0]).toMatchObject({ id: 'x', clusterId: topic, claim: 'x', verificationSourceIds: [source] })
    expect(workspace).not.toHaveProperty('customClusters')
  })

  it('adds nothing when the same backup is restored again', () => {
    const db = conflicting()
    const file = backupWithSharedIds()
    restore(db, file)
    const before = dumpTables(db)
    restore(db, structuredClone(file))
    const after = dumpTables(db)
    for (const table of ['topics', 'sources', 'topic_sources', 'topic_snapshots', 'topic_changes', 'read_items', 'topic_curation_overrides']) {
      expect(after[table], table).toEqual(before[table])
    }
  })

  it('does not see a conflict in an address that was only cleaned for export', () => {
    const db = library()
    addTopic(db, 't')
    addSource(db, 's', ['t'], { url: 'https://example.com?token=abc' })
    setWorkspace(db, { version: 1, trackings: { t: { topicId: 't', status: 'watching', pinned: true, createdAt: NOW } } })
    const { sources, topics } = conflicts(db, buildFullWorkspaceBackup(db).data.evidence!)
    expect([sources.size, topics.size]).toEqual([0, 0])
  })
})

describe('R43-06 documents left out of a backup are counted and shown', () => {
  function addDocs(db: DatabaseSync, count: number, text = '正文'): void {
    const insert = db.prepare(`INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
      VALUES (?, ?, 'a.md', 'md', ?, '[]', ?, 1, '${NOW}', '${NOW}')`)
    for (let i = 0; i < count; i += 1) insert.run(`doc-${i}`, `local-doc://doc-${i}`, `文档 ${i}`, text)
  }

  it.each([[49, 49, 0], [50, 50, 0], [51, 50, 1]])('%i documents: %i written, %i left out', (total, included, skipped) => {
    const db = library()
    addDocs(db, total)
    const target = join(stub.root, 'out.json')
    const result = exportFullWorkspaceBackupToFile(target, db)
    expect(result.skippedDocs ?? 0).toBe(skipped)
    const { r23 } = (JSON.parse(readFileSync(target, 'utf8')) as GlassNewsBackupV4).data
    expect(r23?.localImportedDocsCoverage).toEqual({ total, included, skippedByCount: skipped, skippedBySize: 0 })
    expect(r23?.localImportedDocs).toHaveLength(included)
  })

  it('fits documents that add up to exactly the size limit and not one byte more', () => {
    const half = 'a'.repeat(MAX_BACKUP_DOC_BYTES / 2)
    const row = (plain_text: string) => ({ blocks_json: '', plain_text })
    expect(selectBackupDocs([row(half), row(half)])).toMatchObject({ included: 2, skippedBySize: 0 })
    expect(selectBackupDocs([row(half), row(`${half}a`), row('b')])).toMatchObject({ included: 2, skippedBySize: 1 })
  })

  async function preview(db: DatabaseSync, payload: unknown): Promise<string> {
    closeDatabase()
    db.exec(`VACUUM INTO '${getDatabasePath().replaceAll("'", "''")}'`)
    const file = join(stub.root, 'pick.json')
    writeFileSync(file, JSON.stringify(payload))
    stub.open.mockResolvedValue({ canceled: false, filePaths: [file] })
    stub.boxes.mockResolvedValue({ response: 0 })
    const before = dumpTables(getDatabase())
    expect(await importBackupWithDialog()).toMatchObject({ ok: false, canceled: true })
    expect(dumpTables(getDatabase())).toEqual(before)
    expect(existsSync(join(stub.root, 'backups'))).toBe(false)
    return String(stub.boxes.mock.calls[0][0].detail)
  }

  it('previews the same numbers a restore then produces, and cancelling writes nothing', async () => {
    const db = library()
    addDocs(db, 51)
    const file = asFile(buildFullWorkspaceBackup(db))
    const detail = await preview(db, file)
    expect(detail).toContain('本地文档 51 → 50，其中 1 篇不在备份里，会被移除')
    expect(detail).toContain('本地文档共 51 篇，收入 50 篇，1 篇超过 50 篇上限')
    const result = restoreFullWorkspaceBackupPayload(file, { dbInstance: db })
    expect(result.documents).toMatchObject({ mode: 'replace', current: 51, restored: 50, removed: 1 })
    expect(countRows(db, 'local_imported_docs')).toBe(50)
  })

  it('treats a missing list, an empty list and an uncounted list as three different things', async () => {
    const db = library()
    addDocs(db, 3)
    const backup = buildFullWorkspaceBackup(db)
    const missing = asFile(backup, (data) => { delete data.r23.localImportedDocs; delete data.r23.localImportedDocsCoverage })
    const noBlock = asFile(backup, (data) => { delete data.r23 })
    const uncounted = asFile(backup, (data) => { delete data.r23.localImportedDocsCoverage; data.r23.localImportedDocs.pop() })
    const empty = asFile(buildFullWorkspaceBackup(library()))
    expect(await preview(db, uncounted)).toContain('这份备份没有记录导出时的文档总数，可能不完整')
    for (const file of [missing, noBlock]) {
      restore(db, file)
      expect(countRows(db, 'local_imported_docs')).toBe(3)
    }
    restore(db, uncounted)
    expect(countRows(db, 'local_imported_docs')).toBe(2)
    restore(db, empty)
    expect(countRows(db, 'local_imported_docs')).toBe(0)
  })

  it('keeps saved searches and curation when the backup predates them', () => {
    const db = library()
    addDocs(db, 1)
    db.exec(`INSERT INTO saved_searches (id, name, query, scope, filters_json, pinned, created_at, updated_at) VALUES ('s', '搜索', 'q', 'all', '{}', 0, '${NOW}', '${NOW}')`)
    restore(db, asFile(buildFullWorkspaceBackup(library()), (data) => { delete data.r23 }))
    expect([countRows(db, 'saved_searches'), countRows(db, 'local_imported_docs')]).toEqual([1, 1])
  })
})

describe('R43-07 a backup that could not be read back is never written', () => {
  it('counts UTF-8 bytes of the final text, to the byte', () => {
    const backup = { data: { workspace: { note: '中文' } } }
    const { bytes } = serializeBackup(backup)
    expect(bytes).toBe(Buffer.byteLength(JSON.stringify(backup, null, 2)))
    expect(serializeBackup(backup, bytes).bytes).toBe(bytes)
    expect(serializeBackup(backup, bytes + 1).bytes).toBe(bytes)
    expect(() => serializeBackup(backup, bytes - 1)).toThrow(/没有写入文件。占用最多的是 工作台/)
  })

  const oversized = () => ({ data: { debateRuns: ['中'.repeat(18 * 1024 * 1024)] } })
  const run = (dir: string, buildBackup: () => unknown, extra: object = {}) => runAutoBackup({
    settings: { enabled: true, cadence: 'daily', keepCount: 3 }, nowMs: Date.parse(NOW), dir, buildBackup, ...extra,
  })
  function withCopies(): { dir: string; read: () => Record<string, string> } {
    const dir = join(stub.root, 'auto')
    mkdirSync(dir)
    for (const day of [1, 2, 3]) writeFileSync(join(dir, `glassnews-auto-2026-12-0${day}.json`), `旧副本 ${day}`)
    return { dir, read: () => Object.fromEntries(readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), 'utf8')])) }
  }

  it.each([
    ['too large', oversized, {}],
    ['cannot be built', () => { throw new Error('第 1 条 GitHub 追踪损坏') }, {}],
    ['cannot be written', () => ({}), { writeFile: () => Promise.reject(new Error('ENOSPC')) }],
  ])('keeps every older copy and the schedule when the new one is %s', async (_label, build, extra) => {
    const { dir, read } = withCopies()
    const before = read()
    const persistLastRun = vi.fn()
    const result = await run(dir, build, { persistLastRun, ...extra })
    expect(result).toMatchObject({ ran: false, reason: 'invalid', pruned: [] })
    expect(result.error).toBeTruthy()
    expect(read()).toEqual(before)
    expect(persistLastRun).not.toHaveBeenCalled()
  })

  it('leaves an existing export alone when the new one is refused', () => {
    const db = library()
    addTopic(db, 't')
    db.prepare("INSERT INTO debate_runs (id, topic_id, provider_id, provider_kind, model, status, started_at, output_json) VALUES ('r', 't', 'p', 'byok', 'm', 'completed', ?, ?)")
      .run(NOW, JSON.stringify({ text: '中'.repeat(18 * 1024 * 1024) }))
    const target = join(stub.root, 'mine.json')
    writeFileSync(target, '上一次的备份')
    const result = exportFullWorkspaceBackupToFile(target, db)
    expect(result.ok).toBe(false)
    expect(result.error).toContain('研判')
    expect(readFileSync(target, 'utf8')).toBe('上一次的备份')
    expect(readdirSync(stub.root).filter((name) => name.includes('.tmp.'))).toEqual([])
  })

  it('reports how many documents an automatic copy left out', async () => {
    const { dir } = withCopies()
    const coverage = { total: 60, included: 50, skippedByCount: 10, skippedBySize: 0 }
    expect(await run(dir, () => ({ data: { r23: { localImportedDocsCoverage: coverage } } }))).toMatchObject({ ran: true, skippedDocs: 10 })
    expect(listAutoBackupFiles(dir)).toHaveLength(3)
  })

  it('lets a damaged library be recovered from an older copy when the newest is unusable', () => {
    const good = JSON.stringify(buildFullWorkspaceBackup(getDatabase()))
    closeDatabase()
    const dir = join(stub.root, 'auto-backups')
    mkdirSync(dir)
    writeFileSync(join(dir, 'glassnews-auto-3.json'), '{"format":')
    writeFileSync(join(dir, 'glassnews-auto-2.json'), '{}')
    writeFileSync(join(dir, 'glassnews-auto-1.json'), good)
    writeFileSync(getDatabasePath(), 'damaged-sample')
    // Restore, then "next copy" twice, then restore the last one.
    for (const choice of [2, 1, 1, 1]) stub.sync.mockReturnValueOnce(choice)
    expect(prepareDatabase()).toBe(true)
    const shown = stub.sync.mock.calls.slice(1).map(([box]) => [box.message, box.detail, box.buttons])
    expect(shown).toEqual([
      ['这份备份读不出来，不能恢复', 'glassnews-auto-3.json', ['取消', '看下一份']],
      ['这份备份的内容不完整，不能恢复', 'glassnews-auto-2.json', ['取消', '看下一份']],
      ['恢复并保留当前库副本', 'glassnews-auto-1.json', ['取消', '恢复并保留当前库副本']],
    ])
    expect(readdirSync(dir)).toHaveLength(3)
  })
})

describe('R43-08 a damaged GitHub record is found before it does harm', () => {
  const REPO = { name: 'owner/good', description: '', stars: 1 }
  function tracked(columns: Record<string, string> = {}): DatabaseSync {
    const db = library()
    saveGitHubTrack(db, REPO, ['工具'], '好记录')
    saveGitHubTrack(db, { ...REPO, name: 'owner/zbad' }, ['标签'], '坏记录')
    for (const [column, value] of Object.entries(columns)) {
      db.prepare(`UPDATE github_tracked_repos SET ${column} = ? WHERE key = 'owner/zbad'`).run(value)
    }
    return db
  }
  const damage: Array<[string, string, string]> = [
    ['null unread list', 'unread_json', 'null'],
    ['object instead of a list', 'tags_json', '{}'],
    ['broken JSON', 'unread_json', '[{'],
    ['bad list item', 'unread_json', '[null]'],
    ['repository without a name', 'repo_json', '{"stars":1}'],
    ['release ids of the wrong type', 'release_ids_json', '[1]'],
  ]

  it.each(damage)('%s: refused on export with its position, other records still shown', (_label, column, value) => {
    const db = tracked({ [column]: value })
    expect(() => buildFullWorkspaceBackup(db)).toThrow(`第 2 条 GitHub 追踪（owner/zbad）的 ${column} 内容损坏`)
    const [good, bad] = listGitHubTracks(db)
    expect(good).toMatchObject({ repo: REPO, tags: ['工具'], note: '好记录', unread: [] })
    expect(good.damaged).toBeUndefined()
    expect(bad).toMatchObject({ damaged: true, note: '坏记录' })
    expect(bad.unread).toEqual([])
    expect(bad.repo.name).toBe('owner/zbad')
    expect(() => rebuildSearchIndex(db)).not.toThrow()
    expect(db.prepare(`SELECT ${column} AS value FROM github_tracked_repos WHERE key = 'owner/zbad'`).get()?.value).toBe(value)
  })

  it.each(damage)('%s: refused on restore before anything is written', (_label, column, value) => {
    const db = library()
    addTopic(db, 'mine')
    const before = dumpTables(db)
    const file = asFile(buildFullWorkspaceBackup(tracked()), (data) => { data.githubTrackedRepos[1][column] = value })
    expect(restoreFullWorkspaceBackupPayload(file, { dbInstance: db })).toMatchObject({ ok: false, error: expect.stringContaining('第 2 条') })
    expect(dumpTables(db)).toEqual(before)
  })

  it('accepts empty lists and never stores its own fallback over damaged text', () => {
    expect(validateBackupPayload(asFile(buildFullWorkspaceBackup(tracked({ tags_json: '[]' })))).ok).toBe(true)
    const db = tracked({ tags_json: 'null', unread_json: 'null' })
    saveGitHubTrack(db, { ...REPO, name: 'owner/zbad' }, [], '改了备注')
    recordGitHubRefresh(db, 'owner/zbad', undefined, [{ id: '1', title: 'v1', url: '', date: NOW, notes: '' }])
    expect(db.prepare("SELECT tags_json, unread_json, note FROM github_tracked_repos WHERE key = 'owner/zbad'").get())
      .toEqual({ tags_json: 'null', unread_json: 'null', note: '改了备注' })
  })
})

describe('R43 W2 a failed restore puts everything back', () => {
  it('database, settings, workspace and search index', () => {
    const db = getDatabase()
    addTopic(db, 'mine', '本机专题')
    writeFileSync(join(stub.root, 'settings.json'), '{"version":1}')
    writeFileSync(join(stub.root, 'workspace.json'), '{"version":1,"savedArticles":[]}')
    const file = join(stub.root, 'other.json')
    const other = library()
    addTopic(other, 'theirs')
    setWorkspace(other, { version: 1, trackings: { theirs: { topicId: 'theirs', status: 'watching', pinned: true, createdAt: NOW } } })
    writeFileSync(file, JSON.stringify(buildFullWorkspaceBackup(other)))
    rebuildSearchIndex(db)
    const before = dumpTables(db)
    expect(restoreFullWorkspaceBackupFromFile(file, { failBeforeFileWrite: true })).toMatchObject({ ok: false, rolledBack: true })
    const reopened = getDatabase()
    expect(dumpTables(reopened)).toEqual(before)
    expectSound(reopened)
    expect(readFileSync(join(stub.root, 'settings.json'), 'utf8')).toBe('{"version":1}')
    expect(readFileSync(join(stub.root, 'workspace.json'), 'utf8')).toBe('{"version":1,"savedArticles":[]}')
    expect(readdirSync(join(stub.root, 'backups'))).toHaveLength(1)
  })
})
