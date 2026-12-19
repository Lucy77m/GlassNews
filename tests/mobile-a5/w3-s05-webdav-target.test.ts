import { describe, expect, it, vi } from 'vitest'
import type { WebdavFetchImpl } from '@/core'
import { runMobileWebdavSync, testMobileWebdavConnection } from '@/mobile/engine/webdav-sync-service'
import { WEBDAV_PASSWORD_VAULT_KEY, type MobileVaultClient } from '@/mobile/native/vault-bridge'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { importMobileBackupV4 } from '@/mobile/engine/interop-service'
import { createMobileVault } from '@/mobile/native/vault-bridge'

const SAVED_URL = 'https://dav.example.com/base'
const OTHER_URL = 'https://other-dav.example.com/base'
const SAVED_PASS = 'fixture-existing-password'
const NEW_PASS = 'fixture-new-password'

async function setup() {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  await repo.saveSettings({ webdavEnabled: true, webdavUrl: SAVED_URL, webdavUsername: 'reader' })
  const vault: MobileVaultClient = {
    backend: 'memory-fallback',
    isHardwareBacked: false,
    getSecret: vi.fn(async (key: string) => key === WEBDAV_PASSWORD_VAULT_KEY ? SAVED_PASS : null),
    setSecret: async () => {},
    hasSecret: async (key) => key === WEBDAV_PASSWORD_VAULT_KEY,
    deleteSecret: async () => {},
  }
  const adapter = vi.fn<WebdavFetchImpl>(async (_url, options) => ({
    ok: true, status: options.method === 'PROPFIND' ? 207 : 201, text: '',
  }))
  return { repo, vault, adapter }
}

describe('A5 existing WebDAV password target binding', () => {
  it('a credential-free restore cannot reassign the original saved password or lower protection', async () => {
    const { repo } = await setup()
    const liveVault = createMobileVault({ isNative: false })
    await liveVault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, SAVED_PASS)
    try {
      await repo.saveSettings({ webdavPassphraseProtected: true })
      const payload = (url: string, protect: boolean) => JSON.stringify({ version: 4,
        data: { settings: { webdavUrl: url, webdavUsername: 'reader', webdavPassphraseProtected: protect } } })
      expect((await importMobileBackupV4(repo, payload(OTHER_URL, false))).ok).toBe(true)
      expect((await repo.getSettings()).webdavUrl).toBe(SAVED_URL)
      expect((await importMobileBackupV4(repo, payload(SAVED_URL, false))).ok).toBe(true)
      expect((await repo.getSettings()).webdavPassphraseProtected).toBe(true)
      expect(await liveVault.getSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBe(SAVED_PASS)
      await liveVault.deleteSecret(WEBDAV_PASSWORD_VAULT_KEY)
      const fresh = new InMemoryMobileRepository()
      await fresh.init()
      expect((await importMobileBackupV4(fresh, payload(OTHER_URL, true))).ok).toBe(true)
      expect(await fresh.getSettings()).toMatchObject({ webdavUrl: OTHER_URL, webdavPassphraseProtected: true })
    } finally { await liveVault.deleteSecret(WEBDAV_PASSWORD_VAULT_KEY) }
  })
  it('blocks a different saved host before consulting the vault or making a request', async () => {
    const { repo, vault, adapter } = await setup()
    const result = await testMobileWebdavConnection(repo, { url: OTHER_URL, vault, fetchImpl: adapter })
    expect(result.ok).toBe(false)
    expect(adapter).not.toHaveBeenCalled()
    expect(vault.getSecret).not.toHaveBeenCalled()
  })

  it('also checks username and remote path during real sync orchestration', async () => {
    const { repo, vault, adapter } = await setup()
    for (const target of [{ username: 'other-reader' }, { remotePath: '/different-folder' }]) {
      const result = await runMobileWebdavSync(repo, { ...target, vault, fetchImpl: adapter })
      expect(result.ok).toBe(false)
    }
    expect(adapter).not.toHaveBeenCalled()
    expect(await repo.listLocalSyncRuns()).toEqual([])
  })

  it('reuses the saved secret at a canonically identical target', async () => {
    const { repo, vault, adapter } = await setup()
    const result = await testMobileWebdavConnection(repo, {
      url: 'https://DAV.EXAMPLE.COM:443/base/', vault, fetchImpl: adapter,
    })
    expect(result.ok).toBe(true)
    expect(vault.getSecret).toHaveBeenCalledWith(WEBDAV_PASSWORD_VAULT_KEY)
    expect(adapter.mock.calls.every(([url]) => new URL(url).origin === 'https://dav.example.com')).toBe(true)
  })

  it('allows an explicitly supplied fresh password without reading or changing the saved one', async () => {
    const { repo, vault, adapter } = await setup()
    const result = await testMobileWebdavConnection(repo, {
      url: OTHER_URL, password: NEW_PASS, vault, fetchImpl: adapter,
    })
    expect(result.ok).toBe(true)
    expect(vault.getSecret).not.toHaveBeenCalled()
    expect(adapter.mock.calls.every(([, init]) => init.headers.Authorization ===
      `Basic ${Buffer.from(`reader:${NEW_PASS}`, 'utf8').toString('base64')}`,
    )).toBe(true)
    expect((await repo.getSettings()).webdavUrl).toBe(SAVED_URL)
  })
})
