import { describe, expect, it } from 'vitest'
import { InMemoryMobileRepository } from '@/mobile/storage'
import { testMobileWebdavConnection, runMobileWebdavSync } from '@/mobile/engine/webdav-sync-service'
import { syncMobileWithDesktopLan } from '@/mobile/engine/lan-transfer-client-service'
import { formatPairingUri, generatePairingCode } from '@/core'
import type { WebdavFetchImpl } from '@/core'

describe('A5 scoped sync diagnostics', () => {
  it('returns and stores only a stable WebDAV diagnostic when an adapter reports arbitrary detail', async () => {
    const repo = new InMemoryMobileRepository(); await repo.init()
    const fetchImpl: WebdavFetchImpl = async () => { throw new Error('fixture-adapter-detail:private-note') }
    const opts = { url: 'https://library.example.com/sync', password: 'fixture', username: 'fixture', fetchImpl }
    expect(await testMobileWebdavConnection(repo, opts)).toMatchObject({ ok: false, error: 'WEBDAV_REQUEST_FAILED' })
    expect(await runMobileWebdavSync(repo, opts)).toMatchObject({ ok: false, error: 'WEBDAV_REQUEST_FAILED' })
    const runs = await repo.listLocalSyncRuns()
    expect(runs[0]?.error_message).toBe('WEBDAV_REQUEST_FAILED')
    expect(JSON.stringify(runs)).not.toContain('private-note')
  })

  it('maps unknown peer text to the actual response status without keeping the peer text', async () => {
    const repo = new InMemoryMobileRepository(); await repo.init()
    const uri = formatPairingUri({ host: '192.168.1.25', port: 8443, certFp: 'a'.repeat(64), code: generatePairingCode() })
    const result = await syncMobileWithDesktopLan(repo, uri, {
      requestImpl: async () => ({ status: 503, body: JSON.stringify({ error: 'FIXTURE_PRIVATE_NOTE' }) }),
    })
    expect(result).toMatchObject({ ok: false, errorCode: 'HTTP_503' })
    const runs = await repo.listLanTransferRuns(10)
    expect(runs[0]?.error_code).toBe('HTTP_503')
    expect(JSON.stringify({ result, runs })).not.toContain('FIXTURE_PRIVATE_NOTE')
  })
})
