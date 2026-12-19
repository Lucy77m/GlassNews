import { useEffect, useMemo, useState } from 'react'
import { Cloud, Lock, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { localAccessMessageKey } from '@/mobile/native/lan-transfer-bridge'
import { parseMobileWebdavAddress } from '@/mobile/native/webdav-address-policy'
import { resolveConflictAndRetryWebdavSync, runMobileWebdavSync, testMobileWebdavConnection } from '@/mobile/engine'
import {
  createMobileVault,
  type MobileVaultProtection,
  SYNC_PASSPHRASE_VAULT_KEY,
  WEBDAV_PASSWORD_VAULT_KEY,
} from '@/mobile/native/vault-bridge'
import {
  MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD,
  configuredMobileWebdavTarget,
  sameMobileWebdavTarget,
} from '@/mobile/native/webdav-target-policy'
import type { MobileLocalSyncRunRow, MobileRepository, MobileSettings } from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

interface MobileWebdavSyncCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  syncRuns: MobileLocalSyncRunRow[]
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

function useConnectionDraft(settings: MobileSettings) {
  const { webdavUrl, webdavUsername, webdavRemotePath } = settings
  const initial = () => ({
    webdavUrl, webdavUsername, webdavRemotePath,
    url: webdavUrl, username: webdavUsername, remotePath: webdavRemotePath || '/glassnews-sync',
  })
  const [draft, setDraft] = useState(initial)
  if (draft.webdavUrl !== webdavUrl || draft.webdavUsername !== webdavUsername ||
      draft.webdavRemotePath !== webdavRemotePath) {
    setDraft(initial())
  }
  const { url, username, remotePath } = draft
  const setUrl = (url: string) => setDraft(previous => ({ ...previous, url }))
  const setUsername = (username: string) => setDraft(previous => ({ ...previous, username }))
  const setRemotePath = (remotePath: string) => setDraft(previous => ({ ...previous, remotePath }))
  return { url, username, remotePath, setUrl, setUsername, setRemotePath }
}

export function MobileWebdavSyncCard({
  repo,
  settings,
  syncRuns,
  t,
  onUpdateSettings,
  onReloadSnapshot,
  onShowToast,
}: MobileWebdavSyncCardProps) {
  const vault = useMemo(() => createMobileVault(), [])
  const [vaultProtection, setVaultProtection] = useState<MobileVaultProtection>('unknown')

  const { url, username, remotePath, setUrl, setUsername, setRemotePath } = useConnectionDraft(settings)
  const [passwordInput, setPasswordInput] = useState('')
  const [passphraseInput, setPassphraseInput] = useState('')
  const [hasPassword, setHasPassword] = useState(false)
  const [hasPassphrase, setHasPassphrase] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void vault.readProtection?.().then((level) => { if (active) setVaultProtection(level) })
    return () => { active = false }
  }, [vault, hasPassword, hasPassphrase])


  useEffect(() => {
    let active = true
    void Promise.all([
      vault.hasSecret(WEBDAV_PASSWORD_VAULT_KEY),
      vault.hasSecret(SYNC_PASSPHRASE_VAULT_KEY),
    ]).then(([pw, pp]) => {
      if (!active) return
      setHasPassword(pw)
      setHasPassphrase(pp)
    })
    return () => {
      active = false
    }
  }, [vault])

  const handleSave = async () => {
    if (url.trim() && !parseMobileWebdavAddress(url)) {
      onShowToast(t('mobile.a2.webdav.invalidBaseAddress'))
      return
    }
    setBusy(true)
    try {
      const persisted = repo ? await repo.getSettings() : settings
      const target = { url, username, remotePath }
      const matches = sameMobileWebdavTarget(target, configuredMobileWebdavTarget(persisted))
      if (!matches && await Promise.all([
        vault.hasSecret(WEBDAV_PASSWORD_VAULT_KEY), vault.hasSecret(SYNC_PASSPHRASE_VAULT_KEY),
      ]).then((values) => values.some(Boolean), () => true)) {
        if (!url.trim()) {
          // Disabling sync is safe, but the older credential stays bound to its saved target.
          await onUpdateSettings({ webdavEnabled: false })
          onShowToast(t('mobile.a2.webdav.savedToast'))
        } else {
          onShowToast(t('mobile.a2.webdav.clearPasswordBeforeTargetChange'))
        }
        return
      }
      // Restoring a secret-free backup does not disable its existing encryption policy.
      const nextHasPassphrase = settings.webdavPassphraseProtected || Boolean(passphraseInput.trim()) || hasPassphrase
      await onUpdateSettings({
        webdavEnabled: Boolean(url.trim()),
        webdavUrl: url.trim(),
        webdavUsername: username.trim(),
        webdavRemotePath: remotePath.trim() || '/glassnews-sync',
        webdavPassphraseProtected: nextHasPassphrase,
      })
      if (passwordInput.trim() || passphraseInput.trim()) {
        if (!repo || !sameMobileWebdavTarget(target, configuredMobileWebdavTarget(await repo.getSettings()))) {
          onShowToast(t('mobile.a2.webdav.newTargetPasswordRequired'))
          return
        }
        if (passwordInput.trim()) {
          await vault.setSecret(WEBDAV_PASSWORD_VAULT_KEY, passwordInput.trim())
          setHasPassword(true)
          setPasswordInput('')
        }
        if (passphraseInput.trim()) {
          await vault.setSecret(SYNC_PASSPHRASE_VAULT_KEY, passphraseInput.trim())
          setHasPassphrase(true)
          setPassphraseInput('')
        }
      }
      onShowToast(t('mobile.a2.webdav.savedToast'))
    } finally {
      setBusy(false)
    }
  }

  const handleClearSecrets = async () => {
    setBusy(true)
    try {
      await vault.deleteSecret(WEBDAV_PASSWORD_VAULT_KEY)
      await vault.deleteSecret(SYNC_PASSPHRASE_VAULT_KEY)
      setHasPassword(false)
      setHasPassphrase(false)
      setPasswordInput('')
      setPassphraseInput('')
      await onUpdateSettings({ webdavPassphraseProtected: false })
      onShowToast(t('mobile.a2.webdav.clearedToast'))
    } finally {
      setBusy(false)
    }
  }

  const handleTest = async () => {
    if (!repo) return
    setBusy(true)
    try {
      const res = await testMobileWebdavConnection(repo, {
        vault,
        userInitiatedLocalNetwork: true,
        url: url.trim(),
        username: username.trim(),
        remotePath: remotePath.trim() || '/glassnews-sync',
        allowLanSelfHosted: settings.webdavAllowLanSelfHosted,
        ...(passwordInput.trim() ? { password: passwordInput.trim() } : {}),
      })
      onShowToast(
        res.ok
          ? t('mobile.a2.webdav.testOk')
          : localAccessMessageKey(res.error)
            ? t(localAccessMessageKey(res.error)!)
          : res.error === MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD
            ? t('mobile.a2.webdav.newTargetPasswordRequired')
            : t('mobile.a2.webdav.testFail', { error: res.error ?? '' }),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleSync = async () => {
    if (!repo) return
    setBusy(true)
    try {
      const res = await runMobileWebdavSync(repo, {
        vault,
        userInitiatedLocalNetwork: true,
        url: url.trim(),
        username: username.trim(),
        remotePath: remotePath.trim() || '/glassnews-sync',
        allowLanSelfHosted: settings.webdavAllowLanSelfHosted,
        ...(passwordInput.trim() ? { password: passwordInput.trim() } : {}),
        ...(passphraseInput.trim() ? { passphrase: passphraseInput.trim() } : {}),
      })
      await onReloadSnapshot()
      if (res.ok) {
        const mergedCount = res.stats?.mergedEntities ?? 0
        onShowToast(t('mobile.a2.webdav.syncOk', { merged: mergedCount }))
      } else if (localAccessMessageKey(res.error)) {
        onShowToast(t(localAccessMessageKey(res.error)!))
      } else if (res.error === MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD) {
        onShowToast(t('mobile.a2.webdav.newTargetPasswordRequired'))
      } else if (res.skippedReason === 'no_passphrase') {
        onShowToast(t('mobile.a2.webdav.restorePassphrase'))
      } else {
        onShowToast(t('mobile.a2.webdav.syncFail', { error: res.error ?? '' }))
      }
    } finally {
      setBusy(false)
    }
  }

  const latestRun = syncRuns[0]
  const hasConflict = Boolean(
    latestRun &&
      latestRun.status === 'failed' &&
      /ETag|412|conflict|冲突/i.test(latestRun.error_message ?? ''),
  )

  const handleResolveConflict = async () => {
    if (!repo) return
    setBusy(true)
    try {
      const res = await resolveConflictAndRetryWebdavSync(repo, {
        vault,
        userInitiatedLocalNetwork: true,
        url: url.trim(),
        username: username.trim(),
        remotePath: remotePath.trim() || '/glassnews-sync',
        allowLanSelfHosted: settings.webdavAllowLanSelfHosted,
        ...(passwordInput.trim() ? { password: passwordInput.trim() } : {}),
        ...(passphraseInput.trim() ? { passphrase: passphraseInput.trim() } : {}),
      })
      await onReloadSnapshot()
      onShowToast(
        res.ok
          ? t('mobile.a3.settings.webdavConflictSuccess')
          : localAccessMessageKey(res.error)
            ? t(localAccessMessageKey(res.error)!)
          : res.skippedReason === 'no_passphrase'
            ? t('mobile.a2.webdav.restorePassphrase')
            : res.error === MOBILE_WEBDAV_TARGET_REQUIRES_PASSWORD
              ? t('mobile.a2.webdav.newTargetPasswordRequired')
              : t('mobile.a3.settings.webdavConflictFail'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-webdav-sync-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
          <Cloud className="h-4 w-4" />
          <span>{t('mobile.a2.webdav.section')}</span>
        </h2>
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 py-2 text-xs text-[var(--muted)]">
        {vaultProtection === 'hardware' ? (
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--ink)]" />
        ) : (
          <Lock className="h-4 w-4 shrink-0 text-[var(--muted)]" />
        )}
        <span>
          {vault.backend !== 'android-keystore' ? t('mobile.a2.webdav.vaultMemory')
            : vaultProtection === 'hardware' ? t('mobile.a2.webdav.vaultHardware')
            : vaultProtection === 'software' ? t('mobile.a2.webdav.vaultSoftware')
            : t('mobile.a2.webdav.vaultSystemUnknown')}
        </span>
      </div>

      {renderConnectionFields({ t, url, setUrl, username, setUsername, remotePath, setRemotePath, passwordInput, setPasswordInput, hasPassword, passphraseInput, setPassphraseInput, hasPassphrase })}

      <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--ink)]">{t('mobile.a2.webdav.allowLan')}</p>
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.allowLanDesc')}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.webdavAllowLanSelfHosted}
          onClick={() =>
            void onUpdateSettings({
              webdavAllowLanSelfHosted: !settings.webdavAllowLanSelfHosted,
            })
          }
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.webdavAllowLanSelfHosted
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
        >
          {settings.webdavAllowLanSelfHosted ? 'ON' : 'OFF'}
        </button>
      </div>

      {renderSyncActions({ busy, handleSave, t, handleTest, handleSync, hasPassword, hasPassphrase, handleClearSecrets })}

      {hasConflict ? (
        <div
          className="space-y-2 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] p-3 text-xs"
          role="alert"
          data-testid="webdav-conflict-banner"
        >
          <p className="font-semibold text-[var(--ink)]">{t('mobile.a3.settings.webdavConflictTitle')}</p>
          <p className="text-[var(--muted)]">{t('mobile.a3.settings.webdavConflictBody')}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleResolveConflict()}
            className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
            data-testid="webdav-conflict-resolve"
          >
            {t('mobile.a3.settings.webdavConflictAction')}
          </button>
        </div>
      ) : null}

      {renderSyncPreferences({ t, settings, onUpdateSettings })}

      {latestRun ? (
        <p className="text-xs text-[var(--muted)]">
          {t('mobile.a2.webdav.lastRun', {
            status: latestRun.status,
            time: formatShortClock(latestRun.completed_at ?? latestRun.started_at),
          })}
        </p>
      ) : null}
    </div>
  )
}

function renderSyncActions({
  busy,
  handleSave,
  t,
  handleTest,
  handleSync,
  hasPassword,
  hasPassphrase,
  handleClearSecrets,
}: {
  busy: boolean
  handleSave: () => Promise<void>
  t: MobileTranslateFn
  handleTest: () => Promise<void>
  handleSync: () => Promise<void>
  hasPassword: boolean
  hasPassphrase: boolean
  handleClearSecrets: () => Promise<void>
}) {
  return (
    <div className="grid grid-cols-2 gap-2 pt-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSave()}
        className="gn-mobile-touch rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
      >
        {t('mobile.a2.webdav.saveConfig')}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleTest()}
        className="gn-mobile-touch rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
      >
        {t('mobile.a2.webdav.testBtn')}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleSync()}
        className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
      >
        <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
        <span>{busy ? t('mobile.a2.webdav.syncing') : t('mobile.a2.webdav.syncBtn')}</span>
      </button>
      <button
        type="button"
        disabled={busy || (!hasPassword && !hasPassphrase)}
        onClick={() => void handleClearSecrets()}
        className="gn-mobile-touch inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--rule)] px-3 text-xs text-[var(--muted)] disabled:opacity-50"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>{t('mobile.a2.webdav.clearSecrets')}</span>
      </button>
    </div>
  )
}

function renderConnectionFields({
  t,
  url,
  setUrl,
  username,
  setUsername,
  remotePath,
  setRemotePath,
  passwordInput,
  setPasswordInput,
  hasPassword,
  passphraseInput,
  setPassphraseInput,
  hasPassphrase,
}: {
  t: MobileTranslateFn
  url: string
  setUrl: (value: string) => void
  username: string
  setUsername: (value: string) => void
  remotePath: string
  setRemotePath: (value: string) => void
  passwordInput: string
  setPasswordInput: React.Dispatch<React.SetStateAction<string>>
  hasPassword: boolean
  passphraseInput: string
  setPassphraseInput: React.Dispatch<React.SetStateAction<string>>
  hasPassphrase: boolean
}) {
  return (
    <div className="space-y-2">
      <label className="block space-y-1">
        <span className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.urlLabel')}</span>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://dav.example.com/dav"
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.usernameLabel')}</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.remotePathLabel')}</span>
          <input
            type="text"
            value={remotePath}
            onChange={(e) => setRemotePath(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
          />
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.passwordLabel')}</span>
        <input
          type="password"
          value={passwordInput}
          onChange={(e) => setPasswordInput(e.target.value)}
          placeholder={hasPassword ? t('mobile.a2.webdav.passwordSaved') : ''}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs text-[var(--muted)]">{t('mobile.a2.webdav.passphraseLabel')}</span>
        <input
          type="password"
          value={passphraseInput}
          onChange={(e) => setPassphraseInput(e.target.value)}
          placeholder={hasPassphrase ? t('mobile.a2.webdav.passphraseSaved') : ''}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
        />
      </label>
    </div>
  )
}

function renderSyncPreferences({
  t,
  settings,
  onUpdateSettings,
}: {
  t: MobileTranslateFn
  settings: MobileSettings
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--ink)]">{t('mobile.a3.settings.webdavAutoSyncLabel')}</p>
        <p className="text-xs text-[var(--muted)]">{t('mobile.a3.settings.webdavWifiOnlyLabel')}</p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={settings.webdavAutoSync}
          onClick={() => void onUpdateSettings({ webdavAutoSync: !settings.webdavAutoSync })}
          className={cn(
            'gn-mobile-touch rounded-full border px-3 text-xs font-medium',
            settings.webdavAutoSync
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
          data-testid="webdav-auto-sync-toggle"
        >
          {settings.webdavAutoSync ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={settings.webdavAutoSyncWifiOnly}
          onClick={() =>
            void onUpdateSettings({ webdavAutoSyncWifiOnly: !settings.webdavAutoSyncWifiOnly })
          }
          className={cn(
            'gn-mobile-touch rounded-full border px-3 text-xs font-medium',
            settings.webdavAutoSyncWifiOnly
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
          data-testid="webdav-auto-sync-wifi-toggle"
        >
          {settings.webdavAutoSyncWifiOnly ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>
    </div>
  )
}
