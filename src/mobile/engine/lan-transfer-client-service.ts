/**
 * Stage A4 — Mobile LAN transfer & `.gnxfer` encrypted migration client.
 * - LAN sync: pairing URI -> bundled envelope -> application-layer AES-256-GCM -> native pinned
 *   HTTPS transport (private IPv4 + exact cert SHA-256 pinning + no redirects) -> merged envelope.
 * - `.gnxfer`: passphrase-encrypted package (PBKDF2-SHA256 + AES-256-GCM); optional credential
 *   snapshot is written straight into the Android Keystore vault, never to SQLite or logs.
 */
import {
  decodeGnxferPackage,
  decryptLanSessionBody,
  encodeGnxferPackage,
  encryptLanSessionBody,
  parsePairingUri,
  type GnxferCredentialSnapshot,
  type GnxferPayload,
  type LanPairingInfo,
} from '@/core'
import type { LocalSyncEnvelope } from '@/contracts/r21'
import { parseMobileWebdavAddress, WEBDAV_UNSAFE_ADDRESS } from '@/mobile/native/webdav-address-policy'
import {
  WEBDAV_PASSWORD_VAULT_KEY,
  SYNC_PASSPHRASE_VAULT_KEY,
  createMobileVault,
  byokApiKeyVaultKey,
  feedSyncSecretVaultKey,
  type MobileVaultClient,
} from '@/mobile/native/vault-bridge'
import {
  createMobileLanTransferBridge,
  type MobileLanNativeRequest,
  type MobileLanNativeResponse,
} from '@/mobile/native/lan-transfer-bridge'
import type { MobileLanTransferDirection, MobileLanTransferRunRow, MobileLanTransferRunStatus, MobileRepository } from '@/mobile/storage'
import { buildMobileSyncEnvelope, applyMobileSyncEnvelope } from './webdav-sync-service'
import { importMobileBackupV4, exportMobileBackupV4, type BackupImportSummary } from './interop-service'
import { selectGnxferBackup } from '@/core/gnxfer-backup-shape'

export interface MobileLanSyncOptions {
  /** Set only by the foreground pairing button, never restored from a saved setting. */
  userInitiatedLocalNetwork?: boolean
  requestImpl?: (request: MobileLanNativeRequest) => Promise<MobileLanNativeResponse>
  vault?: MobileVaultClient
  now?: Date
  deviceId?: string
}

export interface MobileLanSyncResult {
  ok: boolean
  itemCount: number
  byteSize: number
  durationMs: number
  auditId?: string
  errorCode?: string
  error?: string
}

export interface MobileGnxferExportOptions {
  passphrase: string
  includeCredentials?: boolean
  vault?: MobileVaultClient
  now?: Date
}

export interface MobileGnxferExportResult {
  ok: boolean
  packageText?: string
  byteSize: number
  includeCredentials: boolean
  auditId?: string
  error?: string
}

export interface MobileGnxferImportResult {
  ok: boolean
  importedBookmarks: number
  importedFeeds: number
  importedHighlights: number
  importedDossiers: number
  importedSmartChannels: number
  importedAutomationRules: number
  credentialsApplied: {
    webdav: boolean
    feedSync: number
    byok: number
  }
  auditId?: string
  error?: string
}

function newAuditId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `lan-${crypto.randomUUID()}`
  }
  return `lan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

async function recordLanAudit(
  repo: MobileRepository,
  entry: {
    direction: MobileLanTransferDirection
    mode: 'lan' | 'gnxfer'
    status: MobileLanTransferRunStatus
    itemCount: number
    byteSize: number
    durationMs: number
    errorCode: string | null
    startedAt: string
    completedAt: string | null
  },
): Promise<string> {
  const id = newAuditId()
  const row: MobileLanTransferRunRow = {
    id,
    direction: entry.direction,
    mode: entry.mode,
    status: entry.status,
    peer_label: entry.mode === 'lan' ? 'desktop-lan' : 'gnxfer-package',
    item_count: Math.max(0, Math.round(entry.itemCount)),
    byte_size: Math.max(0, Math.round(entry.byteSize)),
    duration_ms: Math.max(0, Math.round(entry.durationMs)),
    error_code: entry.errorCode ? entry.errorCode.slice(0, 80) : null,
    started_at: entry.startedAt,
    completed_at: entry.completedAt,
  }
  await repo.insertLanTransferRun(row).catch(() => {})
  return id
}

function safeErrorCode(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && /^[A-Z0-9_:-]{2,60}$/.test(code)) return code
  }
  return fallback
}

function validateEnvelopeResponse(raw: unknown): LocalSyncEnvelope {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid sync response')
  const rec = raw as Record<string, unknown>
  if (rec.schema !== 1 || !Array.isArray(rec.entities) || !Array.isArray(rec.tombstones)) {
    throw new Error('Invalid sync response envelope')
  }
  return raw as LocalSyncEnvelope
}

/**
 * Perform a bidirectional LWW sync with a desktop session using the pairing URI.
 * Requires the native pinned transport; web preview / unit tests inject `requestImpl`.
 */
export async function syncMobileWithDesktopLan(
  repo: MobileRepository,
  pairingUriOrInfo: string | LanPairingInfo,
  options: MobileLanSyncOptions = {},
): Promise<MobileLanSyncResult> {
  const startedMs = Date.now()
  const startedAt = new Date(startedMs).toISOString()
  const now = options.now ?? new Date()
  let itemCount = 0
  let byteSize = 0
  const fail = async (errorCode: string, error: string): Promise<MobileLanSyncResult> => {
    const completedAt = new Date().toISOString()
    const auditId = await recordLanAudit(repo, {
      direction: 'sync_pull',
      mode: 'lan',
      status: 'failed',
      itemCount,
      byteSize,
      durationMs: Date.now() - startedMs,
      errorCode,
      startedAt,
      completedAt,
    })
    return { ok: false, itemCount, byteSize, durationMs: Date.now() - startedMs, auditId, errorCode, error }
  }

  let pairing: LanPairingInfo
  try {
    pairing =
      typeof pairingUriOrInfo === 'string'
        ? parsePairingUri(pairingUriOrInfo)
        : parsePairingUri(pairingUriOrInfo.uri)
  } catch (error) {
    return fail(safeErrorCode(error, 'INVALID_PAIRING'), error instanceof Error ? error.message : 'Invalid pairing URI')
  }

  try {
    const localEnvelope = await buildMobileSyncEnvelope(repo, {
      deviceId: options.deviceId,
      nowIso: now.toISOString(),
    })
    const requestPlain = JSON.stringify({
      v: 1,
      requestId: newAuditId(),
      sentAt: now.toISOString(),
      envelope: localEnvelope,
    })
    byteSize = requestPlain.length
    const cipher = await encryptLanSessionBody(requestPlain, { code: pairing.code, certFp: pairing.certFp })
    const body = JSON.stringify(cipher)
    const transport = options.requestImpl ?? ((req: MobileLanNativeRequest) => createMobileLanTransferBridge().request(req))
    const response = await transport({
      host: pairing.host,
      userInitiated: options.userInitiatedLocalNetwork === true,
      port: pairing.port,
      certFp: pairing.certFp,
      method: 'POST',
      path: '/v1/sync',
      body,
      headers: { 'content-type': 'application/json' },
    })
    if (response.status !== 200) {
      let code = `HTTP_${response.status}`
      try {
        const parsed = JSON.parse(response.body) as { error?: unknown }
        if (typeof parsed.error === 'string' && /^[A-Z0-9_:-]{2,60}$/.test(parsed.error)) code = parsed.error
      } catch {
        // Ignore non-JSON error body
      }
      return fail(code, `LAN sync failed with status ${response.status}`)
    }
    let responseJson: unknown
    try {
      responseJson = JSON.parse(response.body)
    } catch {
      return fail('INVALID_RESPONSE', 'LAN sync response is not valid JSON')
    }
    let responsePlainText: string
    try {
      responsePlainText = await decryptLanSessionBody(responseJson, { code: pairing.code, certFp: pairing.certFp })
    } catch (error) {
      return fail(safeErrorCode(error, 'DECRYPT_FAILED'), error instanceof Error ? error.message : 'Decrypt failed')
    }
    let responsePlain: Record<string, unknown>
    try {
      const parsed = JSON.parse(responsePlainText)
      if (!parsed || typeof parsed !== 'object') throw new Error('bad')
      responsePlain = parsed as Record<string, unknown>
    } catch {
      return fail('INVALID_RESPONSE', 'LAN sync plaintext response is invalid')
    }
    if (responsePlain.ok !== true) {
      const errorCode = typeof responsePlain.error === 'string' ? responsePlain.error.slice(0, 60) : 'REMOTE_ERROR'
      return fail(errorCode, 'Desktop rejected the LAN sync request')
    }
    const mergedEnvelope = validateEnvelopeResponse(responsePlain.envelope)
    itemCount = mergedEnvelope.entities.length
    await applyMobileSyncEnvelope(repo, mergedEnvelope, now.toISOString())
    const completedAt = new Date().toISOString()
    const durationMs = Date.now() - startedMs
    const auditId = await recordLanAudit(repo, {
      direction: 'sync_pull',
      mode: 'lan',
      status: 'completed',
      itemCount,
      byteSize,
      durationMs,
      errorCode: null,
      startedAt,
      completedAt,
    })
    return { ok: true, itemCount, byteSize, durationMs, auditId }
  } catch (error) {
    return fail(safeErrorCode(error, 'LAN_SYNC_FAILED'), error instanceof Error ? error.message : 'LAN sync failed')
  }
}

async function buildCredentialSnapshot(
  repo: MobileRepository,
  settings: Awaited<ReturnType<MobileRepository['getSettings']>>,
  vault: MobileVaultClient,
): Promise<GnxferCredentialSnapshot | undefined> {
  const snapshot: GnxferCredentialSnapshot = {}
  const [webdavPassword, syncPassphrase] = await Promise.all([
    vault.getSecret(WEBDAV_PASSWORD_VAULT_KEY).catch(() => null),
    vault.getSecret(SYNC_PASSPHRASE_VAULT_KEY).catch(() => null),
  ])
  if (webdavPassword && settings.webdavUrl) {
    snapshot.webdav = {
      url: settings.webdavUrl,
      username: settings.webdavUsername,
      password: webdavPassword,
      ...(settings.webdavRemotePath ? { remotePath: settings.webdavRemotePath } : {}),
      ...(syncPassphrase ? { passphrase: syncPassphrase } : {}),
    }
  }
  const feedAccounts = await repo.listFeedSyncAccounts()
  const feedSync: NonNullable<GnxferCredentialSnapshot['feedSync']> = []
  const resolvedFeedAccounts = await Promise.all(
    feedAccounts.map(async (account) => {
      const rawSecret = await vault.getSecret(feedSyncSecretVaultKey(account.id)).catch(() => null)
      if (!rawSecret) return null
      let secret = rawSecret
      try {
        const parsed = JSON.parse(rawSecret) as { password?: unknown; apiToken?: unknown }
        secret = account.provider === 'miniflux'
          ? String(parsed.apiToken ?? parsed.password ?? '')
          : String(parsed.password ?? parsed.apiToken ?? '')
      } catch {
        secret = rawSecret
      }
      if (!secret.trim()) return null
      return {
        id: account.id,
        provider: account.provider === 'miniflux' ? ('miniflux' as const) : ('freshrss' as const),
        baseUrl: account.base_url,
        username: account.username,
        secret: secret.trim(),
      }
    }),
  )
  for (const entry of resolvedFeedAccounts) {
    if (entry) feedSync.push(entry)
  }
  if (feedSync.length > 0) snapshot.feedSync = feedSync
  const byok: NonNullable<GnxferCredentialSnapshot['byok']> = []
  const resolvedByok = await Promise.all(
    (settings.byokProviders ?? []).map(async (provider) => {
      const apiKey = await vault.getSecret(byokApiKeyVaultKey(provider.id)).catch(() => null)
      return apiKey && apiKey.trim() ? { providerId: provider.id, apiKey: apiKey.trim() } : null
    }),
  )
  for (const entry of resolvedByok) {
    if (entry) byok.push(entry)
  }
  if (byok.length > 0) snapshot.byok = byok
  return Object.keys(snapshot).length > 0 ? snapshot : undefined
}

/** Export a passphrase-encrypted `.gnxfer` migration package from the mobile repository. */
export async function exportMobileGnxferPackage(
  repo: MobileRepository,
  options: MobileGnxferExportOptions,
): Promise<MobileGnxferExportResult> {
  const startedMs = Date.now()
  const startedAt = new Date(startedMs).toISOString()
  const includeCredentials = options.includeCredentials === true
  try {
    const passphrase = String(options.passphrase ?? '')
    if (passphrase.length < 8) {
      return { ok: false, byteSize: 0, includeCredentials, error: 'Migration passphrase must be at least 8 characters' }
    }
    const vault = options.vault ?? createMobileVault()
    const now = options.now ?? new Date()
    const backup = await exportMobileBackupV4(repo)
    const { settings: backupSettings, ...restData } = backup.data
    const payload: GnxferPayload = {
      schema: 1,
      exportedAt: now.toISOString(),
      source: 'mobile',
      settings: backupSettings as unknown as Record<string, unknown>,
      data: restData as unknown as Record<string, unknown>,
    }
    if (includeCredentials) {
      const credentials = await buildCredentialSnapshot(repo, await repo.getSettings(), vault)
      if (credentials) payload.credentials = credentials
    }
    const packageText = await encodeGnxferPackage(payload, passphrase, { includeCredentials })
    const completedAt = new Date().toISOString()
    const auditId = await recordLanAudit(repo, {
      direction: 'export',
      mode: 'gnxfer',
      status: 'completed',
      itemCount: 1,
      byteSize: packageText.length,
      durationMs: Date.now() - startedMs,
      errorCode: null,
      startedAt,
      completedAt,
    })
    return {
      ok: true,
      packageText,
      byteSize: packageText.length,
      includeCredentials,
      auditId,
    }
  } catch (error) {
    const auditId = await recordLanAudit(repo, {
      direction: 'export',
      mode: 'gnxfer',
      status: 'failed',
      itemCount: 0,
      byteSize: 0,
      durationMs: Date.now() - startedMs,
      errorCode: safeErrorCode(error, 'GNXFER_EXPORT_FAILED'),
      startedAt,
      completedAt: new Date().toISOString(),
    })
    return {
      ok: false,
      byteSize: 0,
      includeCredentials,
      auditId,
      error: error instanceof Error ? error.message : 'Failed to export encrypted migration package',
    }
  }
}

/** Import a `.gnxfer` package: merges sanitized backup data and writes credentials only to Keystore. */
export async function importMobileGnxferPackage(
  repo: MobileRepository,
  packageText: string,
  passphrase: string,
  options: { vault?: MobileVaultClient; now?: Date } = {},
): Promise<MobileGnxferImportResult> {
  const startedMs = Date.now()
  const startedAt = new Date(startedMs).toISOString()
  const emptyCredentials = { webdav: false, feedSync: 0, byok: 0 }
  const failure = async (error: string): Promise<MobileGnxferImportResult> => {
    const auditId = await recordLanAudit(repo, {
      direction: 'import',
      mode: 'gnxfer',
      status: 'failed',
      itemCount: 0,
      byteSize: typeof packageText === 'string' ? packageText.length : 0,
      durationMs: Date.now() - startedMs,
      errorCode: 'GNXFER_IMPORT_FAILED',
      startedAt,
      completedAt: new Date().toISOString(),
    })
    return {
      ok: false,
      importedBookmarks: 0,
      importedFeeds: 0,
      importedHighlights: 0,
      importedDossiers: 0,
      importedSmartChannels: 0,
      importedAutomationRules: 0,
      credentialsApplied: emptyCredentials,
      auditId,
      error,
    }
  }

  let payload: GnxferPayload
  try {
    payload = await decodeGnxferPackage(packageText, String(passphrase ?? ''))
  } catch (error) {
    return failure(error instanceof Error ? error.message : 'Failed to decrypt migration package')
  }

  try {
    const nowIso = (options.now ?? new Date()).toISOString()
    const selected = selectGnxferBackup(payload)
    const migratedDav = payload.credentials?.webdav
    if (migratedDav && (typeof migratedDav.url !== 'string' || migratedDav.url.length > 500 ||
        !parseMobileWebdavAddress(migratedDav.url))) return failure(WEBDAV_UNSAFE_ADDRESS)
    if (!selected && (!payload.credentials || Object.keys(payload.data ?? {}).length > 0)) {
      return failure('No supported backup data in migration package')
    }
    const summary: BackupImportSummary = selected
      ? await importMobileBackupV4(repo, JSON.stringify(selected.backup))
      : { ok: true, importedFeeds: 0, importedBookmarks: 0, importedReadItems: 0, importedTrackings: 0 }
    if (!summary.ok) return failure(summary.error || 'Backup import failed')

    const vault = options.vault ?? createMobileVault()
    const applied = { webdav: false, feedSync: 0, byok: 0 }
    const creds = payload.credentials
    if (creds) {
      if (creds.webdav && typeof creds.webdav.url === 'string' && typeof creds.webdav.password === 'string') {
        await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, creds.webdav.password)
        if (typeof creds.webdav.passphrase === 'string' && creds.webdav.passphrase) {
          await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, creds.webdav.passphrase)
        }
        const patch: Record<string, unknown> = {
          webdavUrl: creds.webdav.url.slice(0, 500),
          webdavUsername: typeof creds.webdav.username === 'string' ? creds.webdav.username.slice(0, 200) : '',
        }
        if (typeof creds.webdav.remotePath === 'string' && creds.webdav.remotePath) {
          patch.webdavRemotePath = creds.webdav.remotePath.slice(0, 200)
        }
        if (creds.webdav.passphrase) patch.webdavPassphraseProtected = true
        await repo.saveSettings(patch as never)
        applied.webdav = true
      }
      if (Array.isArray(creds.feedSync)) {
        const existingAccounts = await repo.listFeedSyncAccounts()
        const priorById = new Map(existingAccounts.map((account) => [account.id, account]))
        const importFeedSyncItem = async (item: NonNullable<GnxferCredentialSnapshot['feedSync']>[number]) => {
          if (!item || typeof item.id !== 'string' || typeof item.secret !== 'string' || !item.secret.trim()) return
          const id = item.id.trim().slice(0, 120)
          if (!id) return
          const provider = item.provider === 'miniflux' ? 'miniflux' : 'freshrss'
          const baseUrl = typeof item.baseUrl === 'string' ? item.baseUrl.trim() : ''
          const username = typeof item.username === 'string' ? item.username.trim().slice(0, 200) : ''
          const prior = priorById.get(id)
          if (!prior && /^https:\/\//i.test(baseUrl)) {
            await repo.upsertFeedSyncAccount({
              id,
              provider,
              name: baseUrl.replace(/^https:\/\//i, '').slice(0, 120),
              base_url: baseUrl.slice(0, 500),
              username,
              enabled: 1,
              allow_lan_self_hosted: 0,
              has_secret_configured: 1,
              last_synced_at: null,
              last_success_at: null,
              last_error: null,
              consecutive_failures: 0,
              item_count: 0,
              created_at: nowIso,
              updated_at: nowIso,
            })
          } else if (prior) {
            await repo.upsertFeedSyncAccount({ ...prior, has_secret_configured: 1, updated_at: nowIso })
          }
          const secretPayload = provider === 'miniflux' ? { password: '', apiToken: item.secret } : { password: item.secret, apiToken: '' }
          await vault.setSecret(feedSyncSecretVaultKey(id), JSON.stringify(secretPayload))
          applied.feedSync += 1
        }
        await creds.feedSync
          .slice(0, 20)
          .reduce<Promise<void>>((chain, item) => chain.then(() => importFeedSyncItem(item)), Promise.resolve())
      }
      if (Array.isArray(creds.byok)) {
        const importByokItem = async (item: NonNullable<GnxferCredentialSnapshot['byok']>[number]) => {
          if (!item || typeof item.providerId !== 'string' || typeof item.apiKey !== 'string' || !item.apiKey.trim()) return
          const providerId = item.providerId.trim().slice(0, 80)
          if (!providerId) return
          await vault.setSecret(byokApiKeyVaultKey(providerId), item.apiKey.trim())
          applied.byok += 1
        }
        await creds.byok
          .slice(0, 20)
          .reduce<Promise<void>>((chain, item) => chain.then(() => importByokItem(item)), Promise.resolve())
      }
    }

    const count = Object.entries(summary).reduce((sum, [key, value]) =>
      sum + (key.startsWith('imported') && typeof value === 'number' ? value : 0), 0)
    if (!selected && !applied.webdav && !applied.feedSync && !applied.byok) {
      return failure('Migration package did not apply any data')
    }
    const completedAt = new Date().toISOString()
    const auditId = await recordLanAudit(repo, {
      direction: 'import',
      mode: 'gnxfer',
      status: 'completed',
      itemCount: count,
      byteSize: packageText.length,
      durationMs: Date.now() - startedMs,
      errorCode: null,
      startedAt,
      completedAt,
    })
    return {
      ok: true,
      importedBookmarks: summary.importedBookmarks || 0,
      importedFeeds: summary.importedFeeds || 0,
      importedHighlights: summary.importedHighlights || 0,
      importedDossiers: summary.importedDossiers || 0,
      importedSmartChannels: summary.importedSmartChannels || 0,
      importedAutomationRules: summary.importedAutomationRules || 0,
      credentialsApplied: applied,
      auditId,
    }
  } catch (error) {
    return { ...(await failure(error instanceof Error ? error.message : 'Import failed')) }
  }
}
