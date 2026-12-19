import { describe, expect, it, vi } from 'vitest'
import type { WebdavFetchImpl } from '@/core'
import { testMobileWebdavConnection } from '@/mobile/engine/webdav-sync-service'
import { exportMobileBackupV4, importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { InMemoryMobileRepository } from '@/mobile/storage'

describe('A5 WebDAV address is validated before configuring a connection', () => {
  it('rejects a credential-bearing settings write and an invalid import before replacing a good target', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const original = 'https://dav.example.com/office'
    const unsafe = 'https://dav.example.com/home?auth=fixture-not-for-backup'
    await repo.saveSettings({ webdavUrl: original })
    await expect(repo.saveSettings({ webdavUrl: unsafe })).rejects.toThrow('webdav_unsafe_address')
    const summary = await importMobileBackupV4(repo, JSON.stringify({ version: 4, data: {
      settings: { webdavUrl: unsafe, webdavUsername: 'different' },
    } }))
    expect(summary).toMatchObject({ ok: false, error: 'webdav_unsafe_address' })
    expect((await repo.getSettings()).webdavUrl).toBe(original)
    expect(await repo.getKv('mobile_settings')).not.toContain('fixture-not-for-backup')
  })

  it('does not carry a legacy unsafe address into an exported backup', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    await repo.setKv('mobile_settings', JSON.stringify({ webdavEnabled: true,
      webdavUrl: 'https://fixture-user:fixture-not-for-backup@dav.example.com/base' }))
    const backup = await exportMobileBackupV4(repo)
    expect(backup.data.settings).toMatchObject({ webdavEnabled: false, webdavUrl: '' })
    expect(JSON.stringify(backup)).not.toContain('fixture-not-for-backup')
  })
  it('rejects address fields that could carry a token without touching an adapter', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const fetchImpl = vi.fn<WebdavFetchImpl>(async (_url, init) => ({
      ok: true, status: init.method === 'PROPFIND' ? 207 : 201, text: '',
    }))
    for (const url of [
      'https://dav.example.com/reader?credential=fixture-value',
      'https://dav.example.com/reader#fixture-value',
      'https://fixture-user:fixture-value@dav.example.com/reader',
    ]) {
      const result = await testMobileWebdavConnection(repo, {
        url, username: 'fixture-user', password: 'fixture-separate-password', fetchImpl,
      })
      expect(result).toMatchObject({ ok: false, error: 'webdav_unsafe_address' })
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
