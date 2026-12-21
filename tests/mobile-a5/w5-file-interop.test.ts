import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import type { SavedArticleItem, TopicTracking } from '@/contracts/workspace'

const sandbox = vi.hoisted(() => ({ profile: '', selected: '', confirm: 0, confirmation: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => sandbox.profile, getVersion: () => '0.1.1' },
  safeStorage: { isEncryptionAvailable: () => false },
  dialog: {
    showOpenDialog: async () => ({ canceled: false, filePaths: [sandbox.selected] }),
    showMessageBox: async (message: unknown) => { sandbox.confirmation(message); return { response: sandbox.confirm } },
  },
}))

import { getDatabase, closeDatabase } from '../../electron/backend/database'
import { buildFullWorkspaceBackup } from '../../electron/backup-export'
import { importBackupWithDialog, validateBackupPayload } from '../../electron/backup-service'
import { exportDesktopGnxferPackage, importDesktopGnxferPackage } from '../../electron/backend/lan-transfer-server'
import { exportMobileGnxferPackage, importMobileGnxferPackage } from '@/mobile/engine/lan-transfer-client-service'
import { exportMobileBackupV4, importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const TIME = '2026-12-19T09:05:00.000Z'
const DESK_URL = 'https://example.org/w5-desk-article'
const PHONE_URL = 'https://example.org/w5-phone-article'
const WRONG_CASE = 'w5-only-incorrect-test-string'

function newDesktopProfile() {
  closeDatabase()
  // The invoking receipt runner assigns TEMP to its own scratch directory.
  sandbox.profile = mkdtempSync(join(tmpdir(), 'glassnews-w5-desk-'))
  sandbox.selected = join(sandbox.profile, 'fixture-v4.json')
  const db = getDatabase()
  expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('24')
  return db
}

function seedDesktop(db: DatabaseSync, tag: 'origin' | 'receiver') {
  const url = tag === 'origin' ? DESK_URL : 'https://example.org/w5-receiver-article'
  const entry: SavedArticleItem = { id: tag + '-bookmark', url, title: tag + ' saved', excerpt: 'Synthetic', platform: 'rss',
    savedAt: TIME, publishedAt: TIME }
  const tracking: TopicTracking = { topicId: tag + '-topic', status: 'watching', pinned: true, createdAt: TIME, lastChangedAt: TIME }
  // Distinct unsupported/desktop-only records make unintended replacement observable.
  const workspace = { version: 1, updatedAt: TIME, savedArticles: [entry], trackings: { [tracking.topicId]: tracking },
    snapshots: [], changes: [], capsules: [], customClusters: [], appendedSourcesByCluster: {},
    clusterOverrides: {}, demoRefreshStepByCluster: {}, reminderLastNotifiedDate: '2026-12-19' }
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify(workspace),TIME)
  db.prepare('INSERT INTO feeds(id,url,title) VALUES(?,?,?)').run(tag+'-feed','https://example.org/'+tag+'/feed.xml',tag+' feed')
  db.prepare('INSERT INTO saved_searches(id,name,query,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run(tag+'-desk-only',tag+' desktop-only','fixture '+tag,TIME,TIME)
  db.prepare(`INSERT INTO article_highlights
    (id,article_url,normalized_url,article_title,platform,block_index,start_offset,end_offset,quote_text,color,note,created_at,updated_at)
    VALUES(?,?,?,?,?,0,0,7,?,?,?,?,?)`).run(tag+'-highlight',url,url,tag+' saved','rss','Excerpt','sage','Synthetic note',TIME,TIME)
}

function desktopView(db: DatabaseSync) {
  const raw = db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload
  const workspace = JSON.parse(String(raw ?? '{}')) as {
    savedArticles?: SavedArticleItem[]; trackings?: Record<string, TopicTracking>; reminderLastNotifiedDate?: string
  }
  const ids = (table: 'feeds' | 'saved_searches' | 'article_highlights') =>
    db.prepare('SELECT id FROM ' + table + ' ORDER BY id').all().map(row => row.id)
  return {
    saved: (workspace.savedArticles ?? []).map(item => item.url).sort(),
    trackings: Object.keys(workspace.trackings ?? {}).sort(),
    desktopReminder: workspace.reminderLastNotifiedDate,
    feeds: ids('feeds'), searches: ids('saved_searches'), highlights: ids('article_highlights'),
  }
}

async function phoneWithSyntheticRows() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  await repo.upsertBookmark({ item_key: PHONE_URL, url: PHONE_URL, normalized_url: PHONE_URL, title: 'Phone saved',
    platform: 'rss', topic_id: null, excerpt: '', created_at: TIME, updated_at: TIME })
  await repo.upsertFeed({ id: 'phone-feed', title: 'Phone feed', url: 'https://example.org/phone/feed.xml', category: 'tech',
    enabled: 1, created_at: TIME, last_error: null, last_synced_at: null })
  return repo
}
beforeEach(() => { sandbox.confirm = 0; sandbox.confirmation.mockClear() })
afterEach(() => closeDatabase())

describe('A5 W5 host file interoperability with independent profiles', () => {
  it('round-trips a real SQLite v23 Backup v4 into mobile and back to another desktop with an explicit confirmation', async () => {
    const origin = newDesktopProfile()
    seedDesktop(origin,'origin')
    const originView = desktopView(origin)
    const desktopExport = buildFullWorkspaceBackup(origin)
    expect(validateBackupPayload(desktopExport).ok).toBe(true)
    expect(desktopExport).toMatchObject({ schemaVersion: 4, data: { r23: { savedSearches: [expect.objectContaining({ id: 'origin-desk-only' })] } } })
    const phone = await phoneWithSyntheticRows()
    const input = JSON.stringify(desktopExport)
    expect(await importMobileBackupV4(phone,input)).toMatchObject({ ok:true,importedFeeds:1,importedBookmarks:1,importedTrackings:1,
      importedHighlights:1,skippedUnsupportedRecords:1 })
    expect(await importMobileBackupV4(phone,input)).toMatchObject({ ok:true })
    expect((await phone.listBookmarks()).map(row=>row.normalized_url).sort()).toEqual([DESK_URL,PHONE_URL])
    expect((await phone.listTopicTrackings()).map(row=>row.topic_id)).toEqual(['origin-topic'])
    expect((await phone.listHighlights()).map(row=>row.id)).toEqual(['origin-highlight'])
    expect(desktopView(origin)).toEqual(originView)

    const mobileExport = JSON.stringify(await exportMobileBackupV4(phone))
    expect(mobileExport).not.toContain('origin-desk-only')
    const receiver = newDesktopProfile()
    seedDesktop(receiver,'receiver')
    const receiverBefore = desktopView(receiver)
    writeFileSync(sandbox.selected,mobileExport,'utf8')
    expect(await importBackupWithDialog()).toMatchObject({ ok:false,canceled:true })
    expect(desktopView(receiver)).toEqual(receiverBefore)
    sandbox.confirm=1
    expect(await importBackupWithDialog()).toMatchObject({ ok:true,mobileSubsetRecords:6 })
    expect(await importBackupWithDialog()).toMatchObject({ ok:true,mobileSubsetRecords:0 })
    expect(sandbox.confirmation).toHaveBeenCalledTimes(3)
    expect(desktopView(receiver)).toEqual({
      saved:[DESK_URL,PHONE_URL,'https://example.org/w5-receiver-article'].sort(),
      trackings:['origin-topic','receiver-topic'], desktopReminder:'2026-12-19',
      feeds:['origin-feed','phone-feed','receiver-feed'], searches:['receiver-desk-only'],
      highlights:['origin-highlight','receiver-highlight'],
    })
    expect(receiver.prepare('PRAGMA integrity_check').get()?.integrity_check).toBe('ok')
  })

  it('uses genuine desktop and mobile .gnxfer exporters/importers without credentials, and replays without duplicate rows', async () => {
    const origin = newDesktopProfile()
    seedDesktop(origin,'origin')
    const phrase = 'W5 fixture-only migration phrase'
    const deskFile = await exportDesktopGnxferPackage({ passphrase:phrase, includeCredentials:false, now:new Date(TIME) })
    expect(deskFile).toMatchObject({ ok:true,includeCredentials:false })
    expect(deskFile.packageText).toBeTruthy()
    expect(deskFile.packageText).not.toContain(DESK_URL)
    const phone = await phoneWithSyntheticRows()
    const phoneBefore = await phone.listBookmarks()
    expect(await importMobileGnxferPackage(phone,deskFile.packageText!,WRONG_CASE)).toMatchObject({ok:false})
    expect(await phone.listBookmarks()).toEqual(phoneBefore)
    expect(await importMobileGnxferPackage(phone,deskFile.packageText!,phrase)).toMatchObject({ok:true,importedBookmarks:1,
      importedFeeds:1,importedHighlights:1,credentialsApplied:{webdav:false,feedSync:0,byok:0}})
    const phoneFile = await exportMobileGnxferPackage(phone,{passphrase:phrase,includeCredentials:false,now:new Date(TIME)})
    expect(phoneFile).toMatchObject({ok:true,includeCredentials:false})
    expect(phoneFile.packageText).toBeTruthy()
    expect(phoneFile.packageText).not.toContain(PHONE_URL)

    const receiver = newDesktopProfile()
    seedDesktop(receiver,'receiver')
    const receiverBefore=desktopView(receiver)
    expect(await importDesktopGnxferPackage(phoneFile.packageText!,WRONG_CASE)).toMatchObject({ok:false,backupImported:false})
    expect(desktopView(receiver)).toEqual(receiverBefore)
    expect(await importDesktopGnxferPackage(phoneFile.packageText!,phrase)).toMatchObject({ok:true,backupImported:true,importedSettings:false,
      importedRecordCount:6,credentialsApplied:{webdav:false,feedSync:0,byok:0}})
    const receiverAfter=desktopView(receiver)
    expect(receiverAfter).toMatchObject({saved:[DESK_URL,PHONE_URL,'https://example.org/w5-receiver-article'].sort(),
      highlights:['origin-highlight','receiver-highlight'],searches:['receiver-desk-only']})
    expect(await importDesktopGnxferPackage(phoneFile.packageText!,phrase)).toMatchObject({ok:true,importedRecordCount:0})
    expect(desktopView(receiver)).toEqual(receiverAfter)
  })
})
