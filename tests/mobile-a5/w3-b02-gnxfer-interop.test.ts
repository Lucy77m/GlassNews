import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const scratch = vi.hoisted(() => ({ directory: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => scratch.directory, getVersion: () => '0.1.1' },
  safeStorage: { isEncryptionAvailable: () => false },
}))
import { closeDatabase, getDatabase } from '../../electron/backend/database'
import { exportDesktopGnxferPackage, importDesktopGnxferPackage } from '../../electron/backend/lan-transfer-server'
import { exportMobileGnxferPackage, importMobileGnxferPackage } from '@/mobile/engine/lan-transfer-client-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

const date = '2026-03-05T12:00:00.000Z'
const fixturePassphrase = 'fixture-passphrase-no-credentials'

beforeEach(() => { scratch.directory = mkdtempSync(join(tmpdir(), 'glassnews-b02-')) })
afterEach(() => {
  closeDatabase()
  rmSync(scratch.directory, { recursive: true, force: true })
})

async function mobileRepo() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  return repo
}

describe('A5 B02 existing encrypted packages are readable across platforms', () => {
  it('uses the real flat mobile export and desktop selects compatible records instead of replacing workspace/settings', async () => {
    const repo = await mobileRepo()
    await repo.upsertFeed({
      id: 'incoming-feed', url: 'https://example.org/feed', title: 'Phone feed',
      category: 'rss', enabled: 1, created_at: date, last_synced_at: null, last_error: null,
    })
    await repo.upsertBookmark({
      item_key: 'incoming-bookmark', url: 'https://example.org/story', normalized_url: 'https://example.org/story',
      title: 'Phone bookmark', platform: 'rss', topic_id: null, excerpt: '', created_at: date, updated_at: date,
    })
    const db = getDatabase()
    db.prepare('INSERT INTO feeds(id,url,title) VALUES (?,?,?)').run('ambient-feed','https://example.com/feed','Desktop feed')
    const { packageText } = await exportMobileGnxferPackage(repo, { passphrase: fixturePassphrase })
    expect(packageText).toBeTruthy()
    expect(await importDesktopGnxferPackage(packageText!, fixturePassphrase)).toMatchObject({
      ok: true, backupImported: true, importedSettings: false, importedRecordCount: 2,
    })
    expect(db.prepare('SELECT id FROM feeds ORDER BY id').all().map((r) => r.id)).toEqual(['ambient-feed', 'incoming-feed'])
    const workspace = JSON.parse(String(db.prepare('SELECT payload FROM workspace_state WHERE id=1').get()?.payload))
    expect(workspace.savedArticles[0].id).toBe('incoming-bookmark')
    expect(await importDesktopGnxferPackage(packageText!, fixturePassphrase)).toMatchObject({
      ok: true, backupImported: true, importedSettings: false, importedRecordCount: 0,
    })
  })

  it('unwraps the actual desktop backup export and persists both feeds and bookmarks on mobile', async () => {
    const db = getDatabase()
    db.prepare('INSERT INTO feeds(id,url,title) VALUES (?,?,?)').run('desk-feed','https://example.com/feed','Desktop feed')
    const workspace = { version: 1, savedArticles: [
      { id: 'desk-bookmark', url: 'https://example.com/story', title: 'Desk bookmark', publishedAt: '', platform: 'rss', savedAt: date },
    ], trackings: {} }
    db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES (1,?,?)').run(JSON.stringify(workspace),date)
    const { packageText } = await exportDesktopGnxferPackage({ passphrase: fixturePassphrase })
    expect(packageText).toBeTruthy()
    const repo = await mobileRepo()
    expect(await importMobileGnxferPackage(repo, packageText!, fixturePassphrase)).toMatchObject({
      ok: true, importedFeeds: 1, importedBookmarks: 1,
    })
    expect((await repo.listFeeds())[0]?.id).toBe('desk-feed')
    // Mobile user actions key favorites by canonical URL, not by a desktop-only row ID.
    expect((await repo.listBookmarks())[0]).toMatchObject({ item_key: 'https://example.com/story', title: 'Desk bookmark' })
    expect(await importMobileGnxferPackage(repo, packageText!, fixturePassphrase)).toMatchObject({ ok: true })
    expect(await repo.listFeeds()).toHaveLength(1)
    expect(await repo.listBookmarks()).toHaveLength(1)
  })

  it('does not call a settings-only package imported when no backup records exist', async () => {
    const { packageText } = await exportDesktopGnxferPackage({
      passphrase: fixturePassphrase, settings: { appearance: { locale: 'en-US' } }, data: {},
    })
    expect(packageText).toBeTruthy()
    expect(await importDesktopGnxferPackage(packageText!, fixturePassphrase)).toMatchObject({
      ok: false, backupImported: false, importedSettings: false,
    })
    expect(await importMobileGnxferPackage(await mobileRepo(), packageText!, fixturePassphrase)).toMatchObject({
      ok: false, importedFeeds: 0, importedBookmarks: 0,
    })
  })
})
