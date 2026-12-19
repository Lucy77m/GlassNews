import { parseMobileWebdavAddress } from './webdav-address-policy'
import type { MobileSettings } from '@/mobile/storage/schema'
import { byokApiKeyVaultKey, createMobileVault, SYNC_PASSPHRASE_VAULT_KEY, WEBDAV_PASSWORD_VAULT_KEY, type MobileVaultClient } from './vault-bridge'

/** Metadata that may be persisted or restored without a vault secret. */
export interface MobileWebdavTarget {
  url: string
  username: string
  remotePath: string
}

export function normalizeMobileWebdavEndpoint(raw: string): string | null {
  const url = parseMobileWebdavAddress(raw)
  return url ? `${url.origin}${url.pathname.replace(/\/+$/, '')}` : null
}

function normalizedRemotePath(value: string): string {
  return (value.trim() || '/glassnews-sync').split('/').map((part) => part.trim()).filter(Boolean).join('/')
}

/** The existing vault entry is safe to reuse only with this exact normalized target. */
export function sameMobileWebdavTarget(a: MobileWebdavTarget, b: MobileWebdavTarget): boolean {
  const left = normalizeMobileWebdavEndpoint(a.url)
  const right = normalizeMobileWebdavEndpoint(b.url)
  return left !== null && left === right &&
    a.username.trim() === b.username.trim() &&
    normalizedRemotePath(a.remotePath) === normalizedRemotePath(b.remotePath)
}

export const MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD = 'webdav_target_requires_password'

export async function canEditMobileByokTarget(
  provider: { id: string; kind: string; baseUrl: string }, nextUrl: string | undefined,
  vault: Pick<MobileVaultClient, 'hasSecret'> = createMobileVault(),
): Promise<boolean> {
  if (provider.kind === 'ollama' || nextUrl === undefined || provider.baseUrl.trim() === nextUrl.trim()) return true
  return !(await vault.hasSecret(byokApiKeyVaultKey(provider.id)).catch(() => true))
}

/** Keep existing target metadata together with its existing vault entries during a secret-free restore. */
export async function protectWebdavSettingsOnRestore(
  current: MobileSettings, patch: Partial<MobileSettings>, vault: MobileVaultClient = createMobileVault(),
): Promise<void> {
  if (!Object.keys(patch).some((key) => key.startsWith('webdav'))) return
  if (current.webdavPassphraseProtected && patch.webdavPassphraseProtected === false) {
    delete patch.webdavPassphraseProtected
  }
  const next = configuredMobileWebdavTarget({ ...current, ...patch })
  if (sameMobileWebdavTarget(configuredMobileWebdavTarget(current), next)) return
  const occupied = await Promise.all([
    vault.hasSecret(WEBDAV_PASSWORD_VAULT_KEY), vault.hasSecret(SYNC_PASSPHRASE_VAULT_KEY),
  ]).then((present) => present.some(Boolean), () => true)
  if (occupied) {
    delete patch.webdavUrl
    delete patch.webdavUsername
    delete patch.webdavRemotePath
    delete patch.webdavEnabled
    delete patch.webdavAllowLanSelfHosted
    delete patch.webdavPassphraseProtected
  }
}

export function configuredMobileWebdavTarget(settings: {
  webdavUrl: string
  webdavUsername: string
  webdavRemotePath: string
}): MobileWebdavTarget {
  return {
    url: settings.webdavUrl,
    username: settings.webdavUsername,
    remotePath: settings.webdavRemotePath,
  }
}
