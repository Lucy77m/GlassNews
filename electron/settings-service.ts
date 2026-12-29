import { writeAtomicFile } from './atomic-file'
import { app, nativeTheme, safeStorage } from 'electron'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { getBackendFetch } from './backend/net-client'
import { getDatabase } from './backend/database'
import { recordEvent } from './backend/health-snapshot'
import { readProviderErrorDetail } from './backend/provider'
import { checkSafeSelfHostedUrl } from './backend/url-safety'
import { validateWebhookEndpointUrl } from './backend/webhook-url'
import { showDesktopNotice } from './desktop-notice'
import { mainT } from './i18n-main'
import type { WebhookSecretPayload } from '../src/contracts/automation'
import { CLIPPER_BRIDGE_TOKEN_KEY } from '../src/contracts/r37'
export { CLIPPER_BRIDGE_TOKEN_KEY } from '../src/contracts/r37'

export const WEBHOOK_SECRET_PREFIX = 'webhook-secret:'
export const SIYUAN_TOKEN_KEY = 'siyuan-api-token'
/** R20：大报听读可选 API Key（`local` / `cloud`），与模型凭据隔离。 */
export const TTS_API_KEY_PREFIX = 'tts-api-key:'
/** R20：搜索源可选 BYOK API Key（`<provider>`），与模型凭据隔离。 */
export const SEARCH_API_KEY_PREFIX = 'search-api-key:'
/** R21：自托管阅读生态（FreshRSS / Miniflux）账号凭据，与模型凭据隔离。 */
export const FEED_SYNC_SECRET_PREFIX = 'feed-sync-secret:'
/** R26：可选语义向量重排（OpenAI 兼容端点）独立凭据，与模型/搜索/听读凭据隔离。 */
export const EMBEDDING_RERANK_API_KEY = 'embedding-rerank-api-key:default'
const EMBEDDING_RERANK_API_KEY_PREFIX = 'embedding-rerank-api-key:'
/** R21：Local-First WebDAV 同步凭据（`<profileId>`，默认 default）。 */
export const WEBDAV_SYNC_SECRET_PREFIX = 'webdav-sync-secret:'
/** R21：SMTP 邮件投递密码（固定默认配置）。 */
export const SMTP_SECRET_KEY = 'smtp-secret:default'
/** R21：Local-First 端到端同步口令（固定默认配置）。 */
export const SYNC_PASSPHRASE_KEY = 'sync-passphrase:default'
export const TTS_KEY_SCOPES = ['local', 'cloud'] as const
export const SEARCH_KEY_PROVIDERS = ['tavily', 'brave', 'deepseek-web', 'custom-search-api'] as const
export type TtsKeyScopeId = (typeof TTS_KEY_SCOPES)[number]
export type SearchKeyProviderId = (typeof SEARCH_KEY_PROVIDERS)[number]

export function isProtectedVaultKey(providerId: string): boolean {
  return (
    providerId === 'local-agent-token' ||
    providerId === SIYUAN_TOKEN_KEY ||
    providerId === SMTP_SECRET_KEY ||
    providerId === SYNC_PASSPHRASE_KEY ||
    providerId === CLIPPER_BRIDGE_TOKEN_KEY ||
    providerId.startsWith(WEBHOOK_SECRET_PREFIX) ||
    providerId.startsWith(TTS_API_KEY_PREFIX) ||
    providerId.startsWith(SEARCH_API_KEY_PREFIX) ||
    providerId.startsWith(FEED_SYNC_SECRET_PREFIX) ||
    providerId.startsWith(WEBDAV_SYNC_SECRET_PREFIX) ||
    providerId.startsWith(EMBEDDING_RERANK_API_KEY_PREFIX)
  )
}

export function readEmbeddingRerankApiKey(): string | null {
  return readDecryptedCredential(EMBEDDING_RERANK_API_KEY)
}

/** R37：本机回环接收端配对 Token（仅 safeStorage，绝不入设置/日志/备份/MCP）。 */
export function readClipperBridgeToken(): string | null {
  return readDecryptedCredential(CLIPPER_BRIDGE_TOKEN_KEY)
}

/** 生成并保存新配对口令（覆盖旧值即吊销旧配对）；仅主进程内部调用。 */
export function rotateClipperBridgeToken(): { ok: true; generated: true } | { ok: false; error: string } {
  const token = `gnc_${randomBytes(24).toString('base64url')}`
  const saved = saveCredential(CLIPPER_BRIDGE_TOKEN_KEY, token)
  return saved.ok ? { ok: true, generated: true } : { ok: false, error: saved.error }
}

/** 主进程内部：读取现有口令；不存在时生成并保存。口令明文只用于主进程写剪贴板或回环桥验签。 */
export function ensureClipperBridgeToken(): { ok: true; token: string; generated: boolean } | { ok: false; error: string } {
  const existing = readClipperBridgeToken()
  if (existing) return { ok: true, token: existing, generated: false }
  const token = `gnc_${randomBytes(24).toString('base64url')}`
  const saved = saveCredential(CLIPPER_BRIDGE_TOKEN_KEY, token)
  if (!saved.ok) return { ok: false, error: saved.error }
  return { ok: true, token, generated: true }
}

function saveScopedSecret(
  vaultKey: string,
  rawKey: string,
  label: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  const clean = String(rawKey ?? '').trim()
  if (!clean) return { ok: false, error: `请输入有效的${label}` }
  if (clean.length > 512) return { ok: false, error: `${label}长度超出限制` }
  if (!hasSecureStorage()) {
    return {
      ok: false,
      error: process.platform === 'linux'
        ? '请先启用并解锁系统密钥环（Secret Service 或 KWallet），再保存密钥。'
        : '当前系统暂不支持钥匙串加密存储',
    }
  }
  const vault = readVault()
  if (!vault) {
    return { ok: false, error: '无法解锁已有密钥库，请检查系统钥匙串后重试。原文件未修改。' }
  }
  const masked = maskApiKey(clean)
  vault.entries[vaultKey] = {
    secret: clean,
    masked,
    updatedAt: new Date().toISOString(),
  }
  try {
    writeVault(vault)
  } catch {
    return { ok: false, error: '密钥加密或写入失败，请检查系统钥匙串和数据目录。' }
  }
  return { ok: true, masked }
}

export function readTtsApiKey(scope: TtsKeyScopeId): string | null {
  if (!(TTS_KEY_SCOPES as readonly string[]).includes(scope)) return null
  return readDecryptedCredential(`${TTS_API_KEY_PREFIX}${scope}`)
}

export function saveTtsApiKey(
  scope: TtsKeyScopeId,
  rawKey: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  if (!(TTS_KEY_SCOPES as readonly string[]).includes(scope)) return { ok: false, error: '无效的听读密钥作用域' }
  return saveScopedSecret(`${TTS_API_KEY_PREFIX}${scope}`, rawKey, '听读 API Key')
}

export function deleteTtsApiKey(scope: TtsKeyScopeId): { ok: boolean } {
  if (!(TTS_KEY_SCOPES as readonly string[]).includes(scope)) return { ok: false }
  return deleteCredential(`${TTS_API_KEY_PREFIX}${scope}`)
}

export function readSearchApiKey(provider: SearchKeyProviderId): string | null {
  if (!(SEARCH_KEY_PROVIDERS as readonly string[]).includes(provider)) return null
  return readDecryptedCredential(`${SEARCH_API_KEY_PREFIX}${provider}`)
}

export function saveSearchApiKey(
  provider: SearchKeyProviderId,
  rawKey: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  if (!(SEARCH_KEY_PROVIDERS as readonly string[]).includes(provider)) {
    return { ok: false, error: '无效的搜索提供方' }
  }
  return saveScopedSecret(`${SEARCH_API_KEY_PREFIX}${provider}`, rawKey, '搜索 API Key')
}

export function deleteSearchApiKey(provider: SearchKeyProviderId): { ok: boolean } {
  if (!(SEARCH_KEY_PROVIDERS as readonly string[]).includes(provider)) return { ok: false }
  return deleteCredential(`${SEARCH_API_KEY_PREFIX}${provider}`)
}

/* ------------------------- R21 vault helpers ------------------------- */

function cleanScopedId(raw: string): string {
  const clean = String(raw ?? '').trim()
  return /^[A-Za-z0-9_-]{1,80}$/.test(clean) ? clean : ''
}

export function readFeedSyncSecret(accountId: string): string | null {
  const clean = cleanScopedId(accountId)
  if (!clean) return null
  return readDecryptedCredential(`${FEED_SYNC_SECRET_PREFIX}${clean}`)
}

export function saveFeedSyncSecret(
  accountId: string,
  payload: string | Record<string, unknown>,
): { ok: true; masked: string } | { ok: false; error: string } {
  const clean = cleanScopedId(accountId)
  if (!clean) return { ok: false, error: '无效的同步账号标识' }
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {})
  return saveScopedSecret(`${FEED_SYNC_SECRET_PREFIX}${clean}`, serialized, '自托管同步凭据')
}

export function deleteFeedSyncSecret(accountId: string): { ok: boolean } {
  const clean = cleanScopedId(accountId)
  if (!clean) return { ok: false }
  return deleteCredential(`${FEED_SYNC_SECRET_PREFIX}${clean}`)
}

export function readWebdavSyncSecret(profileId = 'default'): string | null {
  const clean = cleanScopedId(profileId) || 'default'
  return readDecryptedCredential(`${WEBDAV_SYNC_SECRET_PREFIX}${clean}`)
}

export function saveWebdavSyncSecret(
  secret: string,
  profileId = 'default',
): { ok: true; masked: string } | { ok: false; error: string } {
  const clean = cleanScopedId(profileId) || 'default'
  return saveScopedSecret(`${WEBDAV_SYNC_SECRET_PREFIX}${clean}`, secret, 'WebDAV 同步凭据')
}

export function deleteWebdavSyncSecret(profileId = 'default'): { ok: boolean } {
  const clean = cleanScopedId(profileId) || 'default'
  return deleteCredential(`${WEBDAV_SYNC_SECRET_PREFIX}${clean}`)
}

export function readSmtpSecret(): string | null {
  return readDecryptedCredential(SMTP_SECRET_KEY)
}

export function saveSmtpSecret(
  password: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  return saveScopedSecret(SMTP_SECRET_KEY, password, 'SMTP 邮箱密码')
}

export function deleteSmtpSecret(): { ok: boolean } {
  return deleteCredential(SMTP_SECRET_KEY)
}

export function readSyncPassphrase(): string | null {
  return readDecryptedCredential(SYNC_PASSPHRASE_KEY)
}

export function saveSyncPassphrase(
  passphrase: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  const clean = String(passphrase ?? '').trim()
  if (clean.length < 8) return { ok: false, error: '同步口令至少需要 8 个字符' }
  return saveScopedSecret(SYNC_PASSPHRASE_KEY, clean, '同步口令')
}

export function deleteSyncPassphrase(): { ok: boolean } {
  return deleteCredential(SYNC_PASSPHRASE_KEY)
}

export function readSiyuanToken(): string | null {
  return readDecryptedCredential(SIYUAN_TOKEN_KEY)
}

export function saveSiyuanToken(
  rawToken: string,
): { ok: true; masked: string } | { ok: false; error: string } {
  const clean = String(rawToken ?? '').trim()
  if (!clean) {
    return { ok: false, error: '请输入有效的思源笔记 API Token' }
  }
  if (!hasSecureStorage()) {
    return {
      ok: false,
      error: process.platform === 'linux'
        ? '请先启用并解锁系统密钥环（Secret Service 或 KWallet），再保存思源 Token。'
        : '当前系统暂不支持钥匙串加密存储',
    }
  }
  const vault = readVault()
  if (!vault) {
    return { ok: false, error: '无法解锁已有密钥库，请检查系统钥匙串后重试。原文件未修改。' }
  }
  const masked = maskApiKey(clean)
  vault.entries[SIYUAN_TOKEN_KEY] = {
    secret: clean,
    masked,
    updatedAt: new Date().toISOString(),
  }
  try {
    writeVault(vault)
  } catch {
    return { ok: false, error: '思源 Token 加密或写入失败，请检查系统钥匙串和数据目录。' }
  }
  return { ok: true, masked }
}

export function deleteSiyuanToken(): { ok: boolean } {
  return deleteCredential(SIYUAN_TOKEN_KEY)
}

export function maskWebhookUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim())
    return `${parsed.protocol}//${parsed.host}/…****`
  } catch {
    return '••••'
  }
}

export function readWebhookSecret(channelId: string): WebhookSecretPayload | null {
  const cleanId = channelId.trim()
  if (!cleanId) return null
  const raw = readDecryptedCredential(`${WEBHOOK_SECRET_PREFIX}${cleanId}`)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<WebhookSecretPayload>
    if (!parsed || typeof parsed.url !== 'string' || !parsed.url.trim()) return null
    return {
      url: parsed.url.trim(),
      ...(typeof parsed.signingSecret === 'string' && parsed.signingSecret.trim() ? { signingSecret: parsed.signingSecret.trim() } : {}),
      ...(typeof parsed.authHeader === 'string' && parsed.authHeader.trim() ? { authHeader: parsed.authHeader.trim() } : {}),
    }
  } catch {
    return null
  }
}

export function saveWebhookSecret(
  channelId: string,
  payload: WebhookSecretPayload,
): { ok: true; maskedEndpoint: string } | { ok: false; error: string } {
  const cleanId = channelId.trim()
  if (!cleanId || !/^[A-Za-z0-9_-]{1,80}$/.test(cleanId)) return { ok: false, error: '无效的推送渠道标识' }
  const validation = validateWebhookEndpointUrl(payload?.url ?? '')
  if (!validation.ok) return { ok: false, error: validation.error }
  if (!hasSecureStorage()) {
    return {
      ok: false,
      error: process.platform === 'linux'
        ? '请先启用并解锁系统密钥环（Secret Service 或 KWallet），再保存 Webhook 凭据。'
        : '当前系统暂不支持钥匙串加密存储',
    }
  }
  const vault = readVault()
  if (!vault) return { ok: false, error: '无法解锁已有密钥库，请检查系统钥匙串后重试。原文件未修改。' }
  const normalized: WebhookSecretPayload = {
    url: validation.url.toString(),
    ...(typeof payload.signingSecret === 'string' && payload.signingSecret.trim() ? { signingSecret: payload.signingSecret.trim() } : {}),
    ...(typeof payload.authHeader === 'string' && payload.authHeader.trim() ? { authHeader: payload.authHeader.trim() } : {}),
  }
  const updatedAt = new Date().toISOString()
  const maskedEndpoint = maskWebhookUrl(normalized.url)
  vault.entries[`${WEBHOOK_SECRET_PREFIX}${cleanId}`] = {
    secret: JSON.stringify(normalized),
    masked: maskedEndpoint,
    updatedAt,
  }
  try {
    writeVault(vault)
  } catch {
    return { ok: false, error: 'Webhook 凭据加密或写入失败，请检查系统钥匙串和数据目录。' }
  }
  return { ok: true, maskedEndpoint }
}

export function deleteWebhookSecret(channelId: string): { ok: boolean } {
  const cleanId = channelId.trim()
  if (!cleanId) return { ok: false }
  return deleteCredential(`${WEBHOOK_SECRET_PREFIX}${cleanId}`)
}

export type CredentialSummary = {
  configured: boolean
  masked: string
  updatedAt: string
  storage: 'safeStorage' | 'unavailable'
}

export type CredentialSummaryMap = Record<string, CredentialSummary>

export type OllamaProbeResult = {
  ok: boolean
  models: string[]
  latencyMs: number
  error?: string
}

export type ProviderModelProbeResult = {
  ok: boolean
  models: string[]
  latencyMs: number
  error?: string
}

export type ProviderModelProbePayload = {
  providerId: string
  kind: 'openai-compatible' | 'anthropic'
  baseUrl: string
}

export type DiagnosticsMeta = {
  appVersion: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
  platform: string
  safeStorageAvailable: boolean
  settingsFileReady: boolean
  credentialVaultPresent: boolean
}

type StoredVaultEntry = {
  secret: string
  masked: string
  updatedAt: string
}

export type StoredVault = {
  version: 1
  entries: Record<string, StoredVaultEntry>
}

export const WINDOW_THEME_COLORS = {
  'studio-white': { canvas: '#F3F4F6', ink: '#111214' },
  'ivory-carbon': { canvas: '#F2EFE9', ink: '#161513' },
  'newsprint-burgundy': { canvas: '#F3EAE1', ink: '#1A1514' },
  'stone-pine': { canvas: '#EDEFEC', ink: '#141916' },
  'charcoal-ink': { canvas: '#131312', ink: '#ECE8E0' },
} as const

const LEGACY_WINDOW_THEME_MAP: Record<string, keyof typeof WINDOW_THEME_COLORS> = {
  'warm-porcelain': 'studio-white',
  'smoky-quartz': 'newsprint-burgundy',
  moonstone: 'ivory-carbon',
  tourmaline: 'stone-pine',
}

function systemPrefersDark(override?: boolean): boolean {
  if (typeof override === 'boolean') return override
  try {
    return Boolean(nativeTheme?.shouldUseDarkColors)
  } catch {
    return false
  }
}

const DESK_WINDOW_COLORS = {
  'amethyst-dusk': { fallback: 'studio-white', canvas: '#F4E8F0', ink: '#22163A' },
  'peach-teal': { fallback: 'newsprint-burgundy', canvas: '#FBEADD', ink: '#10272D' },
  'navy-ivory': { fallback: 'ivory-carbon', canvas: '#F8F2E4', ink: '#15172F' },
  'fuji-dawn': { fallback: 'studio-white', canvas: '#EDE0E2', ink: '#1C2338' },
  'aubergine-butter': { fallback: 'charcoal-ink', canvas: '#21121F', ink: '#F7EFE4' },
} satisfies Record<string, { fallback: keyof typeof WINDOW_THEME_COLORS; canvas: string; ink: string }>

export function resolveWindowThemeColors(
  rawSettings: unknown,
  systemDarkOverride?: boolean,
) {
  const appearance = (rawSettings as { appearance?: unknown } | null)?.appearance
  const rec = (appearance && typeof appearance === 'object' ? appearance : {}) as Record<string, unknown>
  const auto = rec.followSystemDark === true
  const dark = auto && systemPrefersDark(systemDarkOverride)
  const choice = auto ? (dark ? rec.deskNightPaper : rec.deskLightPaper) : rec.deskPaper
  const desk = typeof choice === 'string' && Object.hasOwn(DESK_WINDOW_COLORS, choice)
    ? DESK_WINDOW_COLORS[choice as keyof typeof DESK_WINDOW_COLORS] : undefined
  const isTheme = (id: unknown): id is keyof typeof WINDOW_THEME_COLORS =>
    typeof id === 'string' && Object.hasOwn(WINDOW_THEME_COLORS, id)
  const preferred = isTheme(rec.preferredLightTheme) && rec.preferredLightTheme !== 'charcoal-ink'
    ? rec.preferredLightTheme : undefined
  const raw = rec.paperTheme
  const manual = isTheme(raw) ? raw
    : typeof raw === 'string' && Object.hasOwn(LEGACY_WINDOW_THEME_MAP, raw)
      ? LEGACY_WINDOW_THEME_MAP[raw] : preferred ?? 'studio-white'
  const light = preferred ?? (manual === 'charcoal-ink' ? 'studio-white' : manual)
  const id = auto ? (dark ? 'charcoal-ink' : light) : manual
  const { canvas, ink } = desk?.fallback === id ? desk : WINDOW_THEME_COLORS[id]
  return { canvas, ink, isDark: id === 'charcoal-ink' }
}

export function getSettingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function getCredentialsPath(): string {
  return join(app.getPath('userData'), 'credentials.enc')
}

function atomicWriteFile(filePath: string, data: string | Uint8Array): void {
  const dir = dirname(filePath)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  const tmpPath = `${filePath}.tmp.${randomUUID()}`
  writeFileSync(tmpPath, data, { mode: 0o600, flag: 'wx' })
  try {
    renameSync(tmpPath, filePath)
  } catch (error) {
    unlinkSync(tmpPath)
    throw error
  }
}

const SETTINGS_BACKUP_KEEP = 5
let settingsCorruptNotified = false
let settingsWriteBlocked = false

function pauseSettingsWrites(): null {
  if (settingsWriteBlocked) return null
  settingsWriteBlocked = true
  try {
    showDesktopNotice({
      title: 'GlassNews',
      body: mainT('notify.settingsRecoveryFailed'),
      category: 'alert-batch',
      settings: {},
      respectQuietAndMute: false,
    })
  } catch {
    // File protection must not depend on desktop notifications.
  }
  return null
}

function pruneSettingsBackups(settingsPath: string): void {
  try {
    const dir = dirname(settingsPath)
    const prefix = `${basename(settingsPath)}.bak.`
    const names = readdirSync(dir).filter((name) => name.startsWith(prefix))
    if (names.length <= SETTINGS_BACKUP_KEEP) return
    const ranked = names
      .map((name) => {
        const full = join(dir, name)
        let mtime = 0
        try { mtime = statSync(full).mtimeMs } catch { /* ignore stat failure */ }
        const stamp = Number(name.slice(prefix.length).split('-')[0]) || 0
        return { full, stamp, mtime, name }
      })
      .sort((a, b) => (b.stamp - a.stamp) || (b.mtime - a.mtime) || b.name.localeCompare(a.name))
    for (const stale of ranked.slice(SETTINGS_BACKUP_KEEP)) {
      try { unlinkSync(stale.full) } catch { /* ignore cleanup failure */ }
    }
  } catch {
    // Rolling cleanup must never break settings loading.
  }
}

function handleCorruptSettings(settingsPath: string): void {
  const stamp = Date.now()
  let backupPath = `${settingsPath}.bak.${stamp}`
  let sequence = 1
  while (existsSync(backupPath) && sequence < 1000) {
    backupPath = `${settingsPath}.bak.${stamp}-${sequence}`
    sequence += 1
  }
  try {
    if (existsSync(backupPath)) throw new Error('Backup name unavailable')
    renameSync(settingsPath, backupPath)
  } catch {
    pauseSettingsWrites()
    return
  }
  settingsWriteBlocked = false
  pruneSettingsBackups(settingsPath)
  try {
    recordEvent(getDatabase(), 'settings-corrupt', 'error')
  } catch {
    // Stability diagnostics are best-effort when settings are damaged.
  }
  if (!settingsCorruptNotified) {
    settingsCorruptNotified = true
    try {
      showDesktopNotice({
        title: mainT('notify.settingsCorruptTitle'),
        body: mainT('notify.settingsCorruptBody'),
        category: 'alert-batch',
        respectQuietAndMute: false,
      })
    } catch {
      // A missing notification backend must not block startup.
    }
  }
}

export function readStoredSettings(): unknown {
  const path = getSettingsPath()
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return pauseSettingsWrites()
    settingsWriteBlocked = false
    return null
  }
  try {
    const settings: unknown = JSON.parse(raw)
    settingsWriteBlocked = false
    return settings
  } catch {
    handleCorruptSettings(path)
    return null
  }
}

export function writeStoredSettings(data: unknown): Promise<void> {
  return writeAtomicFile(getSettingsPath(), () => {
    if (settingsWriteBlocked) throw new Error(mainT('notify.settingsRecoveryFailed'))
    return JSON.stringify(data, null, 2)
  })
}

export function maskApiKey(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length <= 8) {
    return `••••${trimmed.slice(-2)}`
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`
}

// Linux's "basic_text" backend uses a shared fallback password, not a keyring.
// No backend (or a locked/unavailable one) must never block the news reader.
export function hasSecureStorage(platform: NodeJS.Platform = process.platform): boolean {
  try {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (platform !== 'linux') return true
    return ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(
      safeStorage.getSelectedStorageBackend(),
    )
  } catch {
    return false
  }
}

function readVault(): StoredVault | null {
  const path = getCredentialsPath()
  try {
    // An inaccessible path, symlink or unreadable vault isn't an empty vault.
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return { version: 1, entries: {} }
    if (!stat.isFile() || !hasSecureStorage()) return null
    const buf = readFileSync(path)
    const decrypted = safeStorage.decryptString(buf)
    const parsed = JSON.parse(decrypted) as Partial<StoredVault>
    if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object' && !Array.isArray(parsed.entries)) {
      return { version: 1, entries: parsed.entries }
    }
  } catch {
    // Do not overwrite an existing vault when the keyring is locked or changed.
  }
  return null
}

function writeVault(vault: StoredVault): void {
  const path = getCredentialsPath()
  const keys = Object.keys(vault.entries)
  if (keys.length === 0) {
    unlinkSync(path)
    return
  }
  const encrypted = safeStorage.encryptString(JSON.stringify(vault))
  atomicWriteFile(path, encrypted)
}

export function listCredentialSummaries(): CredentialSummaryMap {
  const vault = readVault()
  if (!vault) return {}
  const result: CredentialSummaryMap = {}
  for (const [providerId, entry] of Object.entries(vault.entries)) {
    // Agent MCP Bearer Token 与 Webhook 凭据共存于同一 safeStorage 密钥库，但绝不作为模型凭据列出。
    if (isProtectedVaultKey(providerId)) continue
    if (!entry || typeof entry.masked !== 'string') continue
    result[providerId] = {
      configured: true,
      masked: entry.masked,
      updatedAt: entry.updatedAt,
      storage: 'safeStorage',
    }
  }
  return result
}

// Main-process internal helper only: never expose plaintext credentials over IPC.
export function readDecryptedCredential(providerId: string): string | null {
  const cleanId = providerId.trim()
  if (!cleanId) return null
  const vault = readVault()
  const entry = vault?.entries[cleanId]
  return entry && typeof entry.secret === 'string' && entry.secret.trim()
    ? entry.secret.trim()
    : null
}

export function saveCredential(
  providerId: string,
  apiKey: string,
): { ok: true; summary: CredentialSummary } | { ok: false; error: string } {
  const cleanId = providerId.trim()
  const cleanKey = apiKey.trim()
  if (!cleanId) {
    return { ok: false, error: '无效的模型服务标识' }
  }
  if (!cleanKey) {
    return { ok: false, error: '密钥不能为空' }
  }
  if (!hasSecureStorage()) {
    return {
      ok: false,
      error: process.platform === 'linux'
        ? '请先启用并解锁系统密钥环（Secret Service 或 KWallet），再保存密钥。未保存密钥不影响阅读。'
        : '当前系统暂不支持钥匙串加密存储',
    }
  }

  const vault = readVault()
  if (!vault) return { ok: false, error: '无法解锁已有密钥库，请检查系统钥匙串后重试。原文件未修改。' }
  const updatedAt = new Date().toISOString()
  const masked = maskApiKey(cleanKey)
  vault.entries[cleanId] = {
    secret: cleanKey,
    masked,
    updatedAt,
  }
  try {
    writeVault(vault)
  } catch {
    return { ok: false, error: '密钥加密或写入失败，请检查系统钥匙串和数据目录。' }
  }

  return {
    ok: true,
    summary: {
      configured: true,
      masked,
      updatedAt,
      storage: 'safeStorage',
    },
  }
}

export function deleteCredential(providerId: string): { ok: boolean } {
  const cleanId = providerId.trim()
  if (!cleanId) return { ok: false }
  const vault = readVault()
  if (!vault) return { ok: false }
  if (!Object.hasOwn(vault.entries, cleanId)) return { ok: true }
  delete vault.entries[cleanId]
  try {
    writeVault(vault)
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

function credentialVaultPresent(): boolean {
  try {
    return lstatSync(getCredentialsPath(), { throwIfNoEntry: false })?.isFile() ?? false
  } catch {
    return false
  }
}

export function clearAllCredentialsVault(): { ok: boolean } {
  // 显式清理模型 / DeepL / GitHub PAT 凭据，但绝不误删 local-agent-token 与 webhook-secret:*。
  try {
    const path = getCredentialsPath()
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (!stat) return { ok: true }
    if (!stat.isFile()) return { ok: false }
    const vault = readVault()
    if (vault) {
      let changed = false
      for (const key of Object.keys(vault.entries)) {
        if (isProtectedVaultKey(key)) continue
        delete vault.entries[key]
        changed = true
      }
      if (changed) writeVault(vault)
      return { ok: true }
    }
    // 密钥库不可解密（钥匙串丢失/锁定）时保留原有整库清除恢复路径。
    unlinkSync(path)
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

export async function probeLocalOllama(rawBaseUrl: string): Promise<OllamaProbeResult> {
  const started = Date.now()
  let parsed: URL
  try {
    parsed = new URL(rawBaseUrl.trim())
  } catch {
    return { ok: false, models: [], latencyMs: 0, error: 'Ollama 地址格式无效' }
  }

  const host = parsed.hostname.toLowerCase()
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
  if (!isLocal || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: '仅允许探测本机 Ollama（127.0.0.1 / localhost）',
    }
  }

  const endpoint = `${parsed.origin}/api/tags`
  try {
    const response = await getBackendFetch(endpoint)(endpoint, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
    const latencyMs = Date.now() - started
    if (!response.ok) {
      return {
        ok: false,
        models: [],
        latencyMs,
        error: `本地 Ollama 返回状态 ${response.status}`,
      }
    }
    const data = (await response.json()) as { models?: Array<{ name?: string }> }
    const models = Array.isArray(data.models)
      ? data.models
          .map((m) => (typeof m?.name === 'string' ? m.name.trim() : ''))
          .filter(Boolean)
      : []
    return { ok: true, models, latencyMs }
  } catch (err) {
    const latencyMs = Date.now() - started
    const message = err instanceof Error ? err.message : '连接失败'
    return {
      ok: false,
      models: [],
      latencyMs,
      error: `无法连接本地 Ollama（${message}）`,
    }
  }
}

// 非对话/非文本模型：拉取云端模型列表时剔除，避免污染对话槽位。
const NON_CHAT_MODEL_PATTERN =
  /embedding|embed|whisper|tts|audio|realtime|transcribe|moderation|dall-e|gpt-image|imagen|veo|sora|babbage|davinci|rerank|speech/i

// 常用前沿模型优先排序（仅影响展示顺序，不改变模型 ID）。
const FRONTIER_MODEL_BONUS = [
  /^gpt-6/,
  /^claude-(opus|sonnet|fable|haiku)-5/,
  /^gemini-4/,
  /^deepseek-(flash|v4)/,
  /^qwen4/,
]

function isChatModel(id: string): boolean {
  return id.trim().length > 0 && !NON_CHAT_MODEL_PATTERN.test(id)
}

function scoreModel(id: string): number {
  const lower = id.toLowerCase()
  const bonus = FRONTIER_MODEL_BONUS.findIndex((re) => re.test(lower))
  return bonus < 0 ? 100 : bonus
}

function normalizeProviderModelIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const all = raw
    .map((entry) => {
      if (typeof entry === 'string') return entry.trim()
      if (entry && typeof entry === 'object') {
        const id = (entry as { id?: unknown }).id
        return typeof id === 'string' ? id.trim() : ''
      }
      return ''
    })
    .map((id) => id.replace(/^models\//i, '')) // Gemini 返回 models/gemini-... 前缀
    .filter(Boolean)
  const unique = Array.from(new Set(all))
  const chatModels = unique.filter(isChatModel)
  // 过滤后为空则回退保留原列表，避免服务商只暴露非常规命名时同步不到任何模型。
  const filtered = chatModels.length > 0 ? chatModels : unique
  return filtered
    .sort((a, b) => {
      const sa = scoreModel(a)
      const sb = scoreModel(b)
      return sa !== sb ? sa - sb : a.localeCompare(b)
    })
    .slice(0, 30)
}

/**
 * 兼容各家 `/models` 响应形态，避免把 OpenAI-compatible 的 `{ data: [...] }` 误判为空：
 * - OpenAI / DeepSeek / OpenRouter / Anthropic / Gemini OpenAI-compat → `{ data: [...] }`
 * - 部分自建网关 → `{ models: [...] }`
 * - 少数网关 → 裸数组 `[...]`
 */
function extractProviderModelIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return normalizeProviderModelIds(raw)
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    for (const key of ['data', 'models', 'items', 'result'] as const) {
      const value = record[key]
      if (Array.isArray(value)) return normalizeProviderModelIds(value)
    }
  }
  return []
}

/**
 * 在主进程用本机加密保存的密钥直连云端 GET /models，拉取账号下真实可用模型。
 * 密钥只在本进程读取，绝不通过 IPC 返回给渲染进程；仅允许 https 公网地址。
 */
export async function probeProviderModels(
  payload: ProviderModelProbePayload,
): Promise<ProviderModelProbeResult> {
  const started = Date.now()
  const providerId = typeof payload?.providerId === 'string' ? payload.providerId.trim() : ''
  const kind = payload?.kind
  const rawBaseUrl = typeof payload?.baseUrl === 'string' ? payload.baseUrl.trim() : ''
  if (!providerId || (kind !== 'openai-compatible' && kind !== 'anthropic') || !rawBaseUrl) {
    return { ok: false, models: [], latencyMs: 0, error: '服务商探测参数无效' }
  }

  let parsed: URL
  try {
    parsed = new URL(rawBaseUrl)
  } catch {
    return { ok: false, models: [], latencyMs: 0, error: '接口地址格式无效' }
  }

  const host = parsed.hostname.toLowerCase()
  const isLocal = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return { ok: false, models: [], latencyMs: 0, error: '仅允许通过 HTTPS 或本机地址拉取云端模型' }
  }
  const endpointCheck = checkSafeSelfHostedUrl(rawBaseUrl)
  if (!endpointCheck.ok) {
    return { ok: false, models: [], latencyMs: 0, error: endpointCheck.error }
  }

  const secret = readDecryptedCredential(providerId)
  if (!secret && !isLocal) {
    return {
      ok: false,
      models: [],
      latencyMs: 0,
      error: '请先配置该服务商的 API 密钥，再拉取可用模型',
    }
  }

  const endpoint =
    kind === 'anthropic'
      ? `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}/models?limit=100`
      : `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}/models`
  const headers: Record<string, string> =
    kind === 'anthropic'
      ? {
          'x-api-key': secret ?? '',
          'anthropic-version': '2023-06-01',
        }
      : secret
        ? { Authorization: `Bearer ${secret}` }
        : {}

  try {
    const response = await getBackendFetch(endpoint)(endpoint, { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(12_000) })
    const latencyMs = Date.now() - started
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return { ok: false, models: [], latencyMs, error: '密钥鉴权失败，请检查 API Key 是否有效' }
      }
      const detail = await readProviderErrorDetail(response, secret)
      return {
        ok: false,
        models: [],
        latencyMs,
        error: `云端接口返回状态 ${response.status}${detail ? `：${detail}` : ''}`,
      }
    }

    const rawData = (await response.json()) as unknown
    const ids = extractProviderModelIds(rawData)
    if (ids.length === 0) {
      return { ok: false, models: [], latencyMs, error: '接口未返回可用对话模型' }
    }
    return { ok: true, models: ids, latencyMs }
  } catch (err) {
    const latencyMs = Date.now() - started
    const detail = err instanceof Error ? err.message : '连接失败'
    return { ok: false, models: [], latencyMs, error: `无法连接云端服务（${detail}）` }
  }
}

export function getDiagnosticsMeta(): DiagnosticsMeta {
  return {
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron ?? 'unknown',
    chromeVersion: process.versions.chrome ?? 'unknown',
    nodeVersion: process.versions.node ?? 'unknown',
    platform: process.platform,
    safeStorageAvailable: hasSecureStorage(),
    settingsFileReady: existsSync(getSettingsPath()),
    credentialVaultPresent: credentialVaultPresent(),
  }
}
