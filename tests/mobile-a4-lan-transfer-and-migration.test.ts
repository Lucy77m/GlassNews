import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decodeGnxferPackage,
  decryptLanSessionBody,
  encodeGnxferPackage,
  encodeQrMatrix,
  encryptLanSessionBody,
  formatPairingUri,
  generatePairingCode,
  inspectGnxferPackage,
  isLoopbackIpv4,
  isPrivateLanIpv4,
  isRfc1918Ipv4,
  isTailscaleIpv4,
  LanTransferProtocolError,
  parseIpv4Octets,
  parsePairingUri,
  QrCodeError,
  renderQrMatrixSvg,
  renderQrSvg,
  validatePairingCode,
  GNXFER_PBKDF2_ITERATIONS,
  type GnxferPayload,
} from '@/core'
import {
  InMemoryMobileRepository,
  normalizeMobileTombstoneKind,
  type MobileLanTransferRunRow,
} from '@/mobile/storage'
import {
  byokApiKeyVaultKey,
  createMobileVault,
  feedSyncSecretVaultKey,
  resetMemoryVaultForTests,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'
import {
  exportMobileGnxferPackage,
  importMobileGnxferPackage,
  saveMobileAutomationRule,
  saveMobileFeedSyncAccount,
  saveMobileSmartChannel,
  syncMobileWithDesktopLan,
  toggleBookmark,
  buildMobileSyncEnvelope,
} from '@/mobile/engine'

const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

afterEach(() => {
  resetMemoryVaultForTests()
})

describe('Mobile Stage A4 W7 — LAN transfer pairing protocol, .gnxfer migration and AES-256-GCM', () => {
  it('strictly validates private IPv4 targets, pairing codes and gnpair://v1 URIs', () => {
    expect(parseIpv4Octets('192.168.1.10')).toEqual([192, 168, 1, 10])
    expect(parseIpv4Octets('192.168.01.10')).toBeNull()
    expect(parseIpv4Octets('10.0.0')).toBeNull()
    expect(parseIpv4Octets('example.com')).toBeNull()
    expect(isRfc1918Ipv4('10.0.0.5')).toBe(true)
    expect(isRfc1918Ipv4('172.31.255.1')).toBe(true)
    expect(isRfc1918Ipv4('172.32.0.1')).toBe(false)
    expect(isTailscaleIpv4('100.64.0.1')).toBe(true)
    expect(isTailscaleIpv4('100.127.255.1')).toBe(true)
    expect(isTailscaleIpv4('100.128.0.1')).toBe(false)
    expect(isLoopbackIpv4('127.0.0.1')).toBe(true)
    expect(isPrivateLanIpv4('192.168.1.10')).toBe(true)
    expect(isPrivateLanIpv4('100.100.1.2')).toBe(true)
    expect(isPrivateLanIpv4('127.0.0.1')).toBe(false)
    expect(isPrivateLanIpv4('169.254.169.254')).toBe(false)
    expect(isPrivateLanIpv4('8.8.8.8')).toBe(false)
    expect(isPrivateLanIpv4('::1')).toBe(false)

    const code = generatePairingCode()
    expect(code).toHaveLength(32)
    expect(validatePairingCode(code)).toBe(true)
    expect(validatePairingCode('short')).toBe(false)
    expect(validatePairingCode('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).toBe(false)
    expect(validatePairingCode('abcdefghijklmnop')).toBe(false)

    const fp = 'a'.repeat(64)
    const uri = formatPairingUri({ host: '192.168.1.20', port: 8443, certFp: fp, code })
    expect(uri.startsWith('gnpair://v1?')).toBe(true)
    const parsed = parsePairingUri(uri)
    expect(parsed).toMatchObject({ version: 1, host: '192.168.1.20', port: 8443, certFp: fp, code })
    expect(parsed.uri).toBe(uri)

    expect(() => formatPairingUri({ host: '8.8.8.8', port: 8443, certFp: fp, code })).toThrow(LanTransferProtocolError)
    expect(() => formatPairingUri({ host: '127.0.0.1', port: 8443, certFp: fp, code })).toThrow(LanTransferProtocolError)
    expect(() => formatPairingUri({ host: '192.168.1.20', port: 80, certFp: fp, code })).toThrow(LanTransferProtocolError)
    expect(() => formatPairingUri({ host: '192.168.1.20', port: 8443, certFp: 'zz', code })).toThrow(LanTransferProtocolError)
    expect(() => formatPairingUri({ host: '192.168.1.20', port: 8443, certFp: fp, code: 'short' })).toThrow(LanTransferProtocolError)

    const rejects: Array<[string, string]> = [
      [`gnpair://v1?host=8.8.8.8&port=8443&fp=${fp}&code=${code}`, 'PUBLIC_HOST_FORBIDDEN'],
      [`gnpair://v1?host=127.0.0.1&port=8443&fp=${fp}&code=${code}`, 'LOOPBACK_FORBIDDEN'],
      [`gnpair://v1?host=192.168.1.20&port=443&fp=${fp}&code=${code}`, 'INVALID_PORT'],
      [`gnpair://v1?host=192.168.1.20&port=8443&fp=1234&code=${code}`, 'INVALID_FINGERPRINT'],
      [`gnpair://v1?host=192.168.1.20&port=8443&fp=${fp}&code=${code}&extra=1`, 'INVALID_URI'],
      [`gnpair://v1?host=192.168.1.20&port=8443&fp=${fp}&code=${code}#frag`, 'INVALID_URI'],
      [`gnpair://v2?host=192.168.1.20&port=8443&fp=${fp}&code=${code}`, 'INVALID_SCHEME'],
      [`gnpair://v1?host=192.168.1.20&port=8443&fp=${fp}&code=short`, 'INVALID_CODE'],
    ]
    for (const [bad, codeName] of rejects) {
      try {
        parsePairingUri(bad)
        throw new Error(`expected reject: ${bad}`)
      } catch (error) {
        expect(error).toBeInstanceOf(LanTransferProtocolError)
        expect((error as LanTransferProtocolError).code).toBe(codeName)
      }
    }
  })

  it('encodes QR matrices into escaped SVG and encrypts/decrypts LAN session bodies with tamper rejection', async () => {
    const matrix = encodeQrMatrix('gnpair://v1?host=192.168.1.20&port=8443')
    expect(matrix.size).toBe(17 + matrix.version * 4)
    expect(matrix.mask).toBeGreaterThanOrEqual(0)
    expect(matrix.mask).toBeLessThanOrEqual(7)
    expect(matrix.modules[0]?.[0]).toBe(true)
    expect(matrix.modules[0]?.[matrix.size - 1]).toBe(true)
    expect(matrix.modules[matrix.size - 1]?.[0]).toBe(true)
    expect(matrix.modules[matrix.size - 8]?.[8]).toBe(true)
    const svg = renderQrMatrixSvg(matrix, { title: '"><script>', moduleSize: 4, margin: 2 })
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('aria-label="&quot;&gt;&lt;script&gt;"')
    expect(svg).not.toContain('<script>')
    expect(renderQrSvg('https://example.com/' + 'x'.repeat(120))).toContain('<svg')
    expect(encodeQrMatrix('short').version).toBeLessThan(encodeQrMatrix('x'.repeat(120)).version)
    expect(() => encodeQrMatrix('')).toThrow(QrCodeError)
    expect(() => encodeQrMatrix('x'.repeat(2000))).toThrow(QrCodeError)

    const code = generatePairingCode()
    const certFp = 'b'.repeat(64)
    const material = { code, certFp }
    const plaintext = JSON.stringify({ v: 1, envelope: { entities: [{ id: 'a' }] } })
    const cipher = await encryptLanSessionBody(plaintext, material)
    expect(cipher.v).toBe(1)
    expect(cipher.iv).toMatch(/^[0-9a-f]{24}$/)
    expect(await decryptLanSessionBody(cipher, material)).toBe(plaintext)

    await expect(decryptLanSessionBody(cipher, { code: generatePairingCode(), certFp })).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })
    await expect(decryptLanSessionBody(cipher, { code, certFp: 'c'.repeat(64) })).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })
    const tampered = { ...cipher, ciphertext: cipher.ciphertext.slice(0, -4) + 'AAAA' }
    await expect(decryptLanSessionBody(tampered, material)).rejects.toMatchObject({ code: 'DECRYPT_FAILED' })
    await expect(decryptLanSessionBody({ ...cipher, v: 2 }, material)).rejects.toMatchObject({
      code: 'UNSUPPORTED_VERSION',
    })
    await expect(decryptLanSessionBody({ v: 1, iv: 'zz', ciphertext: '' }, material)).rejects.toMatchObject({
      code: 'INVALID_BODY',
    })
  })

  it('round-trips passphrase-encrypted .gnxfer packages and rejects tampering or forbidden secret keys', async () => {
    const payload: GnxferPayload = {
      schema: 1,
      exportedAt: '2026-06-20T00:00:00.000Z',
      source: 'mobile',
      settings: { paperTheme: 'studio-white', locale: 'zh-CN' },
      data: { bookmarks: [{ item_key: 'b1' }] },
      credentials: {
        webdav: { url: mkUrl('dav.example.com', '/dav'), username: 'reader', password: 'dav-secret-123' },
        feedSync: [{ id: 'acc1', provider: 'freshrss', baseUrl: mkUrl('fresh.example.com', ''), username: 'u', secret: 'fresh-secret' }],
        byok: [{ providerId: 'p1', apiKey: 'sk-secret' }],
      },
    }
    const withoutCreds = await encodeGnxferPackage(payload, 'strong-passphrase-1')
    expect(withoutCreds.startsWith('GNXFER/1\n')).toBe(true)
    expect(inspectGnxferPackage(withoutCreds)).toEqual({
      version: 1,
      includeCredentials: false,
      iterations: GNXFER_PBKDF2_ITERATIONS,
    })
    const decodedWithout = await decodeGnxferPackage(withoutCreds, 'strong-passphrase-1')
    expect(decodedWithout.credentials).toBeUndefined()
    expect(decodedWithout.settings?.paperTheme).toBe('studio-white')

    const withCreds = await encodeGnxferPackage(payload, 'strong-passphrase-1', { includeCredentials: true })
    expect(inspectGnxferPackage(withCreds).includeCredentials).toBe(true)
    expect(withCreds).not.toContain('dav-secret-123')
    expect(withCreds).not.toContain('fresh-secret')
    expect(withCreds).not.toContain('sk-secret')
    const decodedWith = await decodeGnxferPackage(withCreds, 'strong-passphrase-1')
    expect(decodedWith.credentials?.webdav?.password).toBe('dav-secret-123')
    expect(decodedWith.credentials?.byok?.[0]?.apiKey).toBe('sk-secret')

    await expect(decodeGnxferPackage(withCreds, 'wrong-passphrase')).rejects.toMatchObject({ code: 'DECRYPT_FAILED' })
    const lines = withCreds.split('\n')
    const tamperedCipher = [...lines]
    const c = tamperedCipher[6]!
    tamperedCipher[6] = c.slice(0, 8) + (c[8] === 'A' ? 'B' : 'A') + c.slice(9)
    await expect(decodeGnxferPackage(tamperedCipher.join('\n'), 'strong-passphrase-1')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })
    const tamperedFlags = [...lines]
    tamperedFlags[1] = 'flags=0'
    await expect(decodeGnxferPackage(tamperedFlags.join('\n'), 'strong-passphrase-1')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })

    await expect(encodeGnxferPackage(payload, 'short')).rejects.toMatchObject({ code: 'WEAK_PASSPHRASE' })
    await expect(
      encodeGnxferPackage({ ...payload, settings: { password: 'leak' } }, 'strong-passphrase-1'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_CREDENTIAL' })
    await expect(
      encodeGnxferPackage({ ...payload, data: { externalCommentCache: [] } }, 'strong-passphrase-1'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN_DATA' })
    await expect(
      encodeGnxferPackage({ ...payload, credentials: undefined }, 'strong-passphrase-1', { includeCredentials: true }),
    ).rejects.toMatchObject({ code: 'MISSING_CREDENTIALS' })
  })

  it('exports/imports mobile .gnxfer packages with credential snapshots applied only to the vault', async () => {
    resetMemoryVaultForTests()
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const vault = createMobileVault({ isNative: false })
    const sourceUrl = mkUrl('example.com', '/migrated')
    await toggleBookmark(repo, { itemKey: sourceUrl, url: sourceUrl, title: 'Migrated Bookmark', platform: 'rss' })
    await saveMobileSmartChannel(repo, { id: 'ch-mig', name: 'Migrated Channel', includeKeywords: ['AI'] })
    await saveMobileAutomationRule(repo, {
      id: 'rule-mig',
      name: 'Migrated Rule',
      conditions: { matchMode: 'all', keywords: ['AI'] },
      actions: { autoBookmark: true },
    })
    await repo.saveSettings({
      webdavUrl: mkUrl('dav.example.com', '/dav'),
      webdavUsername: 'reader',
      byokProviders: [{ id: 'p1', kind: 'openai-compatible', label: 'Provider', baseUrl: mkUrl('api.example.com', '/v1'), model: 'm1' }],
    })
    const feedAccount = await saveMobileFeedSyncAccount(repo, {
      id: 'acc1',
      provider: 'freshrss',
      name: 'Fresh',
      baseUrl: mkUrl('fresh.example.com', ''),
      username: 'u',
    })
    expect(feedAccount.ok).toBe(true)
    await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, 'dav-secret-123')
    await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, 'sync-pass-123')
    await vault.setSecret(feedSyncSecretVaultKey('acc1'), JSON.stringify({ password: 'fresh-secret', apiToken: '' }))
    await vault.setSecret(byokApiKeyVaultKey('p1'), 'sk-secret')

    const exported = await exportMobileGnxferPackage(repo, {
      passphrase: 'migration-passphrase',
      includeCredentials: true,
      vault,
      now: new Date('2026-06-20T00:00:00.000Z'),
    })
    expect(exported.ok).toBe(true)
    expect(exported.packageText).toBeTruthy()
    expect(exported.includeCredentials).toBe(true)
    expect(exported.packageText).not.toContain('dav-secret-123')
    expect(exported.packageText).not.toContain('fresh-secret')
    expect(exported.packageText).not.toContain('sk-secret')
    expect(inspectGnxferPackage(exported.packageText!).includeCredentials).toBe(true)

    // Fresh device import: data goes to repo, credentials only to the Keystore vault
    resetMemoryVaultForTests()
    const target = new InMemoryMobileRepository()
    await target.init()
    const targetVault = createMobileVault({ isNative: false })
    const imported = await importMobileGnxferPackage(target, exported.packageText!, 'migration-passphrase', {
      vault: targetVault,
      now: new Date('2026-06-20T00:00:00.000Z'),
    })
    expect(imported.ok).toBe(true)
    expect(imported.importedBookmarks).toBeGreaterThanOrEqual(1)
    expect(imported.importedSmartChannels).toBe(1)
    expect(imported.importedAutomationRules).toBe(1)
    expect(imported.credentialsApplied).toEqual({ webdav: true, feedSync: 1, byok: 1 })
    expect(await targetVault.getSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBe('dav-secret-123')
    expect(await targetVault.getSecret(SYNC_PASSPHRASE_VAULT_KEY)).toBe('sync-pass-123')
    expect(await targetVault.getSecret(byokApiKeyVaultKey('p1'))).toBe('sk-secret')
    const freshFeedSecret = await targetVault.getSecret(feedSyncSecretVaultKey('acc1'))
    expect(JSON.parse(freshFeedSecret ?? '{}')).toMatchObject({ password: 'fresh-secret' })
    expect((await target.getSettings()).webdavUrl).toBe(mkUrl('dav.example.com', '/dav'))
    expect((await target.getSmartChannel('ch-mig'))?.name).toBe('Migrated Channel')
    const targetAccounts = await target.listFeedSyncAccounts()
    expect(targetAccounts.find((a) => a.id === 'acc1')?.has_secret_configured).toBe(1)
    const auditRows: MobileLanTransferRunRow[] = await target.listLanTransferRuns(20)
    expect(auditRows.some((row) => row.mode === 'gnxfer' && row.direction === 'import' && row.status === 'completed')).toBe(true)
    expect(JSON.stringify(auditRows)).not.toMatch(/dav-secret|fresh-secret|sk-secret|migration-passphrase/)
    expect(JSON.stringify(await target.listFeedSyncAccounts())).not.toContain('fresh-secret')

    // Export without credentials never leaks them and imports without touching vault
    resetMemoryVaultForTests()
    const plainExport = await exportMobileGnxferPackage(repo, {
      passphrase: 'migration-passphrase',
      includeCredentials: false,
      vault,
    })
    expect(plainExport.ok).toBe(true)
    expect(inspectGnxferPackage(plainExport.packageText!).includeCredentials).toBe(false)
    expect(plainExport.packageText).not.toContain('dav-secret-123')
    const plainTarget = new InMemoryMobileRepository()
    await plainTarget.init()
    const plainVault = createMobileVault({ isNative: false })
    const plainImport = await importMobileGnxferPackage(plainTarget, plainExport.packageText!, 'migration-passphrase', {
      vault: plainVault,
    })
    expect(plainImport.ok).toBe(true)
    expect(plainImport.credentialsApplied).toEqual({ webdav: false, feedSync: 0, byok: 0 })
    expect(await plainVault.getSecret(WEBDAV_PASSWORD_VAULT_KEY)).toBeNull()

    const wrong = await importMobileGnxferPackage(plainTarget, plainExport.packageText!, 'wrong-passphrase', { vault: plainVault })
    expect(wrong.ok).toBe(false)
    expect(wrong.error).toBeTruthy()
  })

  it('syncs with a desktop LAN session through encrypted requests and records secret-free audit rows', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const remote = new InMemoryMobileRepository()
    await remote.init()
    const remoteUrl = mkUrl('example.com', '/from-desktop')
    await toggleBookmark(remote, {
      itemKey: remoteUrl,
      url: remoteUrl,
      title: 'Desktop Bookmark',
      platform: 'rss',
    })
    const nowIso = '2026-06-20T12:00:00.000Z'
    const remoteEnvelope = await buildMobileSyncEnvelope(remote, { deviceId: 'desktop-1', nowIso })
    const code = generatePairingCode()
    const certFp = 'd'.repeat(64)
    const pairing = parsePairingUri(formatPairingUri({ host: '192.168.1.30', port: 8443, certFp, code }))

    const requestImpl = vi.fn(async (request: { host: string; port: number; certFp: string; method: string; path: string; body: string }) => {
      expect(request).toMatchObject({ host: '192.168.1.30', port: 8443, certFp, method: 'POST', path: '/v1/sync' })
      const plain = await decryptLanSessionBody(JSON.parse(request.body), { code, certFp })
      const parsed = JSON.parse(plain) as { v: number; envelope: { schema: number } }
      expect(parsed.v).toBe(1)
      expect(parsed.envelope.schema).toBe(1)
      const responseCipher = await encryptLanSessionBody(
        JSON.stringify({ ok: true, syncedAt: nowIso, envelope: remoteEnvelope }),
        { code, certFp },
      )
      return { status: 200, body: JSON.stringify(responseCipher) }
    })
    const synced = await syncMobileWithDesktopLan(repo, pairing.uri, {
      requestImpl,
      deviceId: 'phone-1',
      now: new Date(nowIso),
    })
    expect(synced.ok).toBe(true)
    expect(synced.itemCount).toBe(remoteEnvelope.entities.length)
    expect(requestImpl).toHaveBeenCalledTimes(1)
    expect((await repo.listBookmarks()).some((b) => b.normalized_url === remoteUrl)).toBe(true)
    const audit = await repo.listLanTransferRuns(10)
    expect(
      audit.some(
        (row) =>
          row.mode === 'lan' &&
          row.status === 'completed' &&
          row.direction === 'sync_pull' &&
          row.peer_label === 'desktop-lan',
      ),
    ).toBe(true)
    expect(JSON.stringify(audit)).not.toContain(code)
    expect(JSON.stringify(audit)).not.toContain(certFp)

    const failed = await syncMobileWithDesktopLan(repo, pairing.uri, {
      requestImpl: async () => ({ status: 403, body: JSON.stringify({ error: 'UNAUTHORIZED' }) }),
      now: new Date(nowIso),
    })
    expect(failed.ok).toBe(false)
    expect(failed.errorCode).toBe('UNAUTHORIZED')
    const failedAudit = await repo.listLanTransferRuns(10)
    expect(failedAudit.some((row) => row.mode === 'lan' && row.status === 'failed' && row.error_code === 'UNAUTHORIZED')).toBe(true)

    const badUri = await syncMobileWithDesktopLan(
      repo,
      `gnpair://v1?host=8.8.8.8&port=8443&fp=${certFp}&code=${code}`,
      { requestImpl },
    )
    expect(badUri.ok).toBe(false)
    expect(badUri.errorCode).toBe('PUBLIC_HOST_FORBIDDEN')

    // Tombstone kind helpers stay canonical for A4 sync kinds
    expect(normalizeMobileTombstoneKind('smart_channel')).toBe('smart_channel')
    expect(normalizeMobileTombstoneKind('automation_rule')).toBe('automation_rule')
    expect(normalizeMobileTombstoneKind('read_item')).toBe('read_state')
  })
})
