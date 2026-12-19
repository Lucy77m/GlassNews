import { describe, expect, it, vi } from 'vitest'
import type { WebdavFetchImpl } from '@/core'
import { InMemoryMobileRepository } from '@/mobile/storage'
import type { MobileVaultClient } from '@/mobile/native/vault-bridge'
import { runMobileWebdavSync } from '@/mobile/engine/webdav-sync-service'

const DAV_ADDRESS = 'https://dav.example.com/reading'
const SYNTHETIC_PASSWORD = 'fixture-password-never-sent-over-network'
const SYNTHETIC_PASSPHRASE = 'fixture-sync-phrase'

function getEmptyVault(): MobileVaultClient {
  return {
    backend: 'memory-fallback',
    isHardwareBacked: false,
    getSecret: async () => null,
    hasSecret: async () => false,
    setSecret: async () => {},
    deleteSecret: async () => {},
  }
}

function simulatedWebdav() {
  const files = new Map<string,string>()
  return vi.fn<WebdavFetchImpl>(async (url, init) => {
    if (init.method === 'MKCOL') return { ok: true, status: 201, text: '' }
    if (init.method === 'GET') return files.has(url) ? { ok:true,status:200,text:files.get(url)!,etag:'"fixture"' } : { ok: false, status: 404, text: '' }
    if (init.method === 'PUT') { files.set(url,init.body??''); return { ok: true, status: 201, text: '' } }
    throw new Error('Unexpected fixture request')
  })
}

async function protectedRepo(protectedSync: boolean) {
  const repo = new InMemoryMobileRepository()
  await repo.init()
  await repo.saveSettings({
    webdavEnabled: true,
    webdavUrl: DAV_ADDRESS,
    webdavUsername: 'fixture-reader',
    webdavPassphraseProtected: protectedSync,
  })
  return repo
}

describe('A5 WebDAV privacy boundaries', () => {
  it('refuses protected sync before any I/O or local apply when the vault has no passphrase', async () => {
    const repo = await protectedRepo(true)
    const fetchImpl = simulatedWebdav()
    const runsBefore = await repo.listLocalSyncRuns()

    const result = await runMobileWebdavSync(repo, {
      vault: getEmptyVault(),
      password: SYNTHETIC_PASSWORD,
      fetchImpl,
    })

    expect(result).toMatchObject({ ok: false, skippedReason: 'no_passphrase' })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(await repo.listLocalSyncRuns()).toEqual(runsBefore)
  })

  it('puts an authenticated encrypted device envelope when protected sync has its passphrase', async () => {
    const repo = await protectedRepo(true)
    const fetchImpl = simulatedWebdav()

    const result = await runMobileWebdavSync(repo, {
      vault: getEmptyVault(),
      password: SYNTHETIC_PASSWORD,
      passphrase: SYNTHETIC_PASSPHRASE,
      fetchImpl,
    })

    expect(result.ok).toBe(true)
    const ownDevicePut = fetchImpl.mock.calls.find(([url, request]) => url.includes('/devices/') && request.method === 'PUT')
    expect(ownDevicePut).toBeDefined()
    const envelope = JSON.parse(ownDevicePut?.[1].body ?? '{}')
    expect(envelope).toMatchObject({ encrypted: true, algorithm: 'aes-256-gcm', kdf: 'scrypt' })
    expect(envelope).not.toHaveProperty('entities')
  })

  it('keeps the existing unprotected WebDAV format when protection was never enabled', async () => {
    const repo = await protectedRepo(false)
    const fetchImpl = simulatedWebdav()

    const result = await runMobileWebdavSync(repo, {
      vault: getEmptyVault(),
      password: SYNTHETIC_PASSWORD,
      fetchImpl,
    })

    expect(result.ok).toBe(true)
    const ownDevicePut = fetchImpl.mock.calls.find(([url, request]) => url.includes('/devices/') && request.method === 'PUT')
    expect(ownDevicePut).toBeDefined()
    const envelope = JSON.parse(ownDevicePut?.[1].body ?? '{}')
    expect(envelope).toMatchObject({ schema: 1 })
    expect(envelope.entities).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'settings_subset', id: 'default' }),
    ]))
    expect(envelope).not.toHaveProperty('encrypted')
  })
})
