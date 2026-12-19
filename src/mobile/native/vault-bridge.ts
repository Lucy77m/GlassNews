import { Capacitor, registerPlugin } from '@capacitor/core'

export interface GlassNewsVaultPluginInterface {
  readProtection?(): Promise<{ level: string }>
  getSecret(options: { key: string }): Promise<{ value: string | null }>
  setSecret(options: { key: string; value: string }): Promise<void>
  deleteSecret(options: { key: string }): Promise<void>
  hasSecret(options: { key: string }): Promise<{ exists: boolean }>
}

const GlassNewsVault = registerPlugin<GlassNewsVaultPluginInterface>('GlassNewsVault')

const ALLOWED_VAULT_KEY_PATTERN = /^(?:webdav-sync-secret|sync-passphrase|byok-api-key|feed-sync-secret):[A-Za-z0-9._-]{1,80}$/

export type MobileVaultBackend = 'android-keystore' | 'memory-fallback'
export type MobileVaultProtection = 'hardware' | 'software' | 'unknown'

export interface MobileVaultInfo {
  backend: MobileVaultBackend
  isHardwareBacked: boolean | null
}

export interface MobileVaultClient {
  readonly backend: MobileVaultBackend
  readonly isHardwareBacked: boolean | null
  readProtection?(): Promise<MobileVaultProtection>
  getSecret(key: string): Promise<string | null>
  setSecret(key: string, value: string): Promise<void>
  deleteSecret(key: string): Promise<void>
  hasSecret(key: string): Promise<boolean>
}

export function isAllowedVaultKey(key: string): boolean {
  return typeof key === 'string' && ALLOWED_VAULT_KEY_PATTERN.test(key)
}

export function assertAllowedVaultKey(key: string): string {
  if (!isAllowedVaultKey(key)) {
    throw new Error(`Vault key rejected by allowlist: ${String(key ?? '').slice(0, 48)}`)
  }
  return key
}

/**
 * Volatile process-memory fallback for Web preview / Playwright / unit tests.
 * Strictly NEVER persists any secret or passphrase to localStorage, sessionStorage, or IndexedDB.
 */
const volatileMemoryVault = new Map<string, string>()

export function resetMemoryVaultForTests(): void {
  volatileMemoryVault.clear()
}

export function getMobileVaultInfo(isNativeOverride?: boolean): MobileVaultInfo {
  const native = isNativeOverride ?? Capacitor.isNativePlatform()
  if (native && Capacitor.isPluginAvailable('GlassNewsVault')) {
    return { backend: 'android-keystore', isHardwareBacked: null }
  }
  return { backend: 'memory-fallback', isHardwareBacked: false }
}

export interface CreateMobileVaultOptions {
  isNative?: boolean
  plugin?: GlassNewsVaultPluginInterface
}

/**
 * Create a system Keystore or process-memory-only vault; hardware backing needs separate confirmation.
 * Rejects any key outside `webdav-sync-secret:*` and `sync-passphrase:*`.
 */
export function createMobileVault(options: CreateMobileVaultOptions = {}): MobileVaultClient {
  const native = options.isNative ?? Capacitor.isNativePlatform()
  const useNative = native && (options.plugin !== undefined || Capacitor.isPluginAvailable('GlassNewsVault'))
  const plugin = options.plugin ?? GlassNewsVault
  const backend: MobileVaultBackend = useNative ? 'android-keystore' : 'memory-fallback'

  return {
    backend,
    isHardwareBacked: useNative ? null : false,
    async readProtection() {
      if (!useNative || !plugin.readProtection) return 'unknown'
      try {
        const { level } = await plugin.readProtection()
        return level === 'hardware' || level === 'software' ? level : 'unknown'
      } catch {
        return 'unknown'
      }
    },

    async getSecret(key: string): Promise<string | null> {
      const safeKey = assertAllowedVaultKey(key)
      if (useNative) {
        const res = await plugin.getSecret({ key: safeKey })
        return typeof res?.value === 'string' && res.value.length > 0 ? res.value : null
      }
      return volatileMemoryVault.get(safeKey) ?? null
    },

    async setSecret(key: string, value: string): Promise<void> {
      const safeKey = assertAllowedVaultKey(key)
      const clean = String(value ?? '')
      if (!clean) {
        await this.deleteSecret(safeKey)
        return
      }
      if (useNative) {
        await plugin.setSecret({ key: safeKey, value: clean })
        return
      }
      volatileMemoryVault.set(safeKey, clean)
    },

    async deleteSecret(key: string): Promise<void> {
      const safeKey = assertAllowedVaultKey(key)
      if (useNative) {
        await plugin.deleteSecret({ key: safeKey })
        return
      }
      volatileMemoryVault.delete(safeKey)
    },

    async hasSecret(key: string): Promise<boolean> {
      const safeKey = assertAllowedVaultKey(key)
      if (useNative) {
        const res = await plugin.hasSecret({ key: safeKey })
        return Boolean(res?.exists)
      }
      return volatileMemoryVault.has(safeKey)
    },
  }
}

export const WEBDAV_PASSWORD_VAULT_KEY = 'webdav-sync-secret:default'
export const SYNC_PASSPHRASE_VAULT_KEY = 'sync-passphrase:default'

function sanitizeVaultKeySegment(raw: string): string {
  return String(raw ?? '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'default'
}

/** BYOK provider API key vault key (`byok-api-key:<providerId>`). */
export function byokApiKeyVaultKey(providerId: string): string {
  return `byok-api-key:${sanitizeVaultKeySegment(providerId)}`
}

/** FreshRSS / Miniflux account secret vault key (`feed-sync-secret:<accountId>`). */
export function feedSyncSecretVaultKey(accountId: string): string {
  return `feed-sync-secret:${sanitizeVaultKeySegment(accountId)}`
}
