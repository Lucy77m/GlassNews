import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fakeElectron = vi.hoisted(() => ({
  directory: '',
  selectedFile: '',
  showMessageBox: vi.fn(async () => ({ response: 1, checkboxChecked: false })),
}))
vi.mock('electron', () => ({
  app: { getPath: () => fakeElectron.directory, getVersion: () => '0.1.1' },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: {
    showOpenDialog: async () => ({ canceled: false, filePaths: [fakeElectron.selectedFile] }),
    showMessageBox: fakeElectron.showMessageBox,
  },
}))

import { closeDatabase, getDatabase } from '../../electron/backend/database'
import { buildFullWorkspaceBackup } from '../../electron/backup-export'
import { importBackupWithDialog, validateBackupPayload } from '../../electron/backup-service'
import { exportMobileBackupV4 } from '@/mobile/engine/interop-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const dt = '2026-03-05T12:00:00.000Z'

beforeEach(() => {
  fakeElectron.directory = mkdtempSync(join(tmpdir(), 'glassnews-b01-'))
  fakeElectron.selectedFile = join(fakeElectron.directory, 'fixture-backup.json')
  fakeElectron.showMessageBox.mockClear()
})

afterEach(() => {
  closeDatabase()
  rmSync(fakeElectron.directory, { recursive: true, force: true })
})

async function mobileBackup() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  await repo.upsertFeed({
    id: 'portable-feed', url: 'https://example.org/feed.xml', title: 'Mobile feed', enabled: 1,
    category: 'general', created_at: dt, last_synced_at: null, last_error: null,
  })
  await repo.upsertBookmark({
    item_key: 'portable-bookmark', url: 'https://example.org/story', normalized_url: 'https://example.org/story',
    title: 'Mobile bookmark', platform: 'rss', topic_id: null, excerpt: 'Story', created_at: dt, updated_at: dt,
  })
  await repo.upsertTopicTracking({ topic_id: 'portable-topic', headline: 'Mobile topic', status: 'tracking', pinned: 1, updated_at: dt })
  await repo.upsertWeeklyReview({
    id: 'portable-week', week_key: '2026-W10', range_start: dt, range_end: dt, generated_at: dt,
    payload_json: '{}', topic_ids_json: '[]',
  })
  await repo.upsertTopicDossier({
    id: 'portable-dossier', title: 'A portable dossier', angle: 'Original angle', status: 'inbox',
    target_platform: 'wechat', created_at: dt, updated_at: dt,
  })
  await repo.upsertDossierItem({
    id: 'portable-dossier-item', dossier_id: 'portable-dossier', item_kind: 'saved', entity_id: 'portable-bookmark',
    url: 'https://example.org/story', title: 'A dossier item', excerpt: '', user_note: '', sort_order: 0, added_at: dt,
  })
  return exportMobileBackupV4(repo)
}

function seedDesktop() {
  const db = getDatabase()
  db.prepare('INSERT INTO feeds(id,url,title) VALUES(?,?,?)').run('desk-feed','https://example.com/feed','Existing desktop feed')
  db.prepare('INSERT INTO saved_searches(id,name,query,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run('r23-one','Existing desktop search','existing lookup',dt,dt)
  const base = { version: 1, capsules: [{ id: 'existing-capsule' }], savedArticles: [
    { id: 'desktop-saved', url: 'https://example.com/story', title: 'Desktop bookmark', offlineStatus: 'saved' },
  ], trackings: {} }
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES (1,?,?)').run(JSON.stringify(base),dt)
  return db
}

describe('A5 B01 native mobile backup and desktop restore remain separate', () => {
  it('imports an actual mobile export into the existing canonical desk without replacing unrelated data', async () => {
    const db = seedDesktop()
    const payload = await mobileBackup()
    writeFileSync(fakeElectron.selectedFile, JSON.stringify(payload), 'utf8')
    const imported = await importBackupWithDialog()
    expect(imported).toMatchObject({ ok: true, mobileSubsetRecords: 6 })
    const ws = JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
    expect(ws.savedArticles).toEqual([
      expect.objectContaining({ id: 'desktop-saved', offlineStatus: 'saved' }),
      expect.objectContaining({ id: 'portable-bookmark', title: 'Mobile bookmark' }),
    ])
    expect(ws.trackings['portable-topic']).toMatchObject({ status: 'watching', pinned: true })
    expect(ws.capsules).toEqual([{ id: 'existing-capsule' }])
    expect(db.prepare('SELECT id FROM feeds ORDER BY id').all().map((row) => row.id)).toEqual(['desk-feed','portable-feed'])
    expect(db.prepare('SELECT id FROM saved_searches').get()?.id).toBe('r23-one')
    expect(db.prepare('SELECT id FROM weekly_reviews').get()?.id).toBe('portable-week')
    expect(db.prepare('SELECT angle_note FROM topic_dossiers').get()?.angle_note).toBe('Original angle')
    expect(db.prepare('SELECT id FROM dossier_items').get()?.id).toBe('portable-dossier-item')
    expect(await importBackupWithDialog()).toMatchObject({ ok: true, mobileSubsetRecords: 0 })
  })

  it('rolls back all selected records if a durable write fails', async () => {
    const db = seedDesktop()
    const initial = db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload
    db.exec("CREATE TRIGGER reject_fixture_review BEFORE INSERT ON weekly_reviews BEGIN SELECT RAISE(ABORT, 'synthetic-write-rejection'); END")
    writeFileSync(fakeElectron.selectedFile, JSON.stringify(await mobileBackup()), 'utf8')
    expect(await importBackupWithDialog()).toMatchObject({ ok: false, rolledBack: true })
    expect(db.prepare('SELECT id FROM feeds ORDER BY id').all().map((row) => row.id)).toEqual(['desk-feed'])
    expect(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload).toBe(initial)
  })

  it('keeps the strict full desktop validator for old callers and rejects a desktop v4 with a missing manifest', async () => {
    const payload = await mobileBackup()
    expect(validateBackupPayload(payload).ok).toBe(false)
    const desktop = buildFullWorkspaceBackup(seedDesktop())
    expect(validateBackupPayload(desktop).ok).toBe(true)
    expect(validateBackupPayload({ ...desktop, manifest: undefined }).ok).toBe(false)
  })
})
