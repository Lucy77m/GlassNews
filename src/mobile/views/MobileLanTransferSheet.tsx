import { useRequestScope } from '@/lib/use-request-scope'
import { MobileModalDialog } from './MobileModalDialog'
import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  History,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react'
import { parsePairingUri } from '@/core'
import {
  exportMobileGnxferPackage,
  importMobileGnxferPackage,
  syncMobileWithDesktopLan,
} from '@/mobile/engine'
import { exportMobileTextFile } from '@/mobile/native/device-bridge'
import type { MobileLanTransferRunRow, MobileRepository } from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'
import { localAccessMessageKey } from '@/mobile/native/lan-transfer-bridge'

type LanBusyAction = 'none' | 'sync' | 'export' | 'import'

const STATUS_KEY: Record<
  MobileLanTransferRunRow['status'],
  Parameters<MobileTranslateFn>[0]
> = {
  completed: 'mobile.a4.lan.status.completed',
  failed: 'mobile.a4.lan.status.failed',
  running: 'mobile.a4.lan.status.running',
  aborted: 'mobile.a4.lan.status.aborted',
}

const MODE_KEY: Record<MobileLanTransferRunRow['mode'], Parameters<MobileTranslateFn>[0]> = {
  lan: 'mobile.a4.lan.mode.lan',
  gnxfer: 'mobile.a4.lan.mode.gnxfer',
}

interface MobileLanTransferSheetProps {
  repo: MobileRepository | null
  open: boolean
  t: MobileTranslateFn
  onClose: () => void
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W5 — LAN pairing sync + `.gnxfer` passphrase-encrypted migration package
 * import/export with explicit credential-snapshot opt-in and audit history.
 * Pairing codes and passphrases stay ephemeral in component state and are never persisted.
 */
export function MobileLanTransferSheet({
  repo,
  open,
  t,
  onClose,
  onReloadSnapshot,
  onShowToast,
}: MobileLanTransferSheetProps) {
  const [pairingInput, setPairingInput] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [includeCredentials, setIncludeCredentials] = useState(false)
  const [packageText, setPackageText] = useState('')
  const [busy, setBusy] = useState<LanBusyAction>('none')
  const [history, setHistory] = useState<MobileLanTransferRunRow[]>([])

  const transfer = useRequestScope()
  const requests = useRequestScope(open, () => onShowToast(t('mobile.operationFailed')))
  const reloadHistory = useCallback(async () => {
    if (!repo) {
      setHistory([])
      return
    }
    const current = requests.begin()
    try {
      const rows = await repo.listLanTransferRuns(20)
      if (current()) setHistory(rows)
    } catch {
      if (current()) requests.fail()
    }
  }, [repo, requests])

  useEffect(() => {
    if (open) void reloadHistory()
  }, [open, reloadHistory])

  if (!open) return null

  const handleClose = () => {
    setPairingInput('')
    setPassphrase('')
    onClose()
  }

  const handleSync = async () => {
    if (!repo || busy !== 'none') return
    const clean = pairingInput.trim()
    if (!clean) {
      onShowToast(t('mobile.a4.lan.invalidUri'))
      return
    }
    try {
      parsePairingUri(clean)
    } catch {
      onShowToast(t('mobile.a4.lan.invalidUri'))
      return
    }
    setBusy('sync')
    try {
      const res = await syncMobileWithDesktopLan(repo, clean, { userInitiatedLocalNetwork: true })
      if (!requests.active()) return
      if (res.ok) {
        setPairingInput('')
        onShowToast(t('mobile.a4.lan.syncOk', { items: res.itemCount, ms: res.durationMs }))
        await onReloadSnapshot()
      } else if (localAccessMessageKey(res.errorCode)) {
        onShowToast(t(localAccessMessageKey(res.errorCode)!))
      } else if (res.errorCode === 'LAN_NATIVE_UNAVAILABLE') {
        onShowToast(t('mobile.a4.lan.nativeUnavailable'))
      } else {
        onShowToast(t('mobile.a4.lan.syncFail', { error: res.error ?? res.errorCode ?? '' }))
      }
    } catch {
      requests.fail()
    } finally {
      if (transfer.active()) setBusy('none')
      if (requests.active()) await reloadHistory()
    }
  }

  const handleExport = async () => {
    if (!repo || busy !== 'none') return
    if (passphrase.length < 8) {
      onShowToast(t('mobile.a4.lan.passphraseRequired'))
      return
    }
    setBusy('export')
    try {
      const res = await exportMobileGnxferPackage(repo, { passphrase, includeCredentials })
      if (!requests.active()) return
      if (res.ok && res.packageText) {
        setPackageText(res.packageText)
        setPassphrase('')
        onShowToast(t('mobile.a4.lan.exported'))
      } else {
        onShowToast(t('mobile.a4.lan.exportFail', { error: res.error ?? '' }))
      }
    } catch {
      requests.fail()
    } finally {
      if (transfer.active()) setBusy('none')
      if (requests.active()) await reloadHistory()
    }
  }

  const handleImport = async () => {
    if (!repo || busy !== 'none') return
    const text = packageText.trim()
    if (!text) return
    if (!passphrase.trim()) {
      onShowToast(t('mobile.a4.lan.passphraseRequired'))
      return
    }
    setBusy('import')
    try {
      const res = await importMobileGnxferPackage(repo, text, passphrase)
      if (!requests.active()) return
      if (res.ok) {
        const creds =
          (res.credentialsApplied.webdav ? 1 : 0) +
          res.credentialsApplied.feedSync +
          res.credentialsApplied.byok
        onShowToast(
          t('mobile.a4.lan.imported', {
            bookmarks: res.importedBookmarks,
            feeds: res.importedFeeds,
            highlights: res.importedHighlights,
            channels: res.importedSmartChannels,
            rules: res.importedAutomationRules,
            creds,
          }) + (res.skippedDeletedRecords ? ' ' + t('mobile.settings.backupKeptDeleted', { count: res.skippedDeletedRecords }) : ''),
        )
        setPackageText('')
        setPassphrase('')
        await onReloadSnapshot()
      } else {
        onShowToast(t('mobile.a4.lan.importFail', { error: res.error ?? '' }))
      }
    } catch {
      requests.fail()
    } finally {
      if (transfer.active()) setBusy('none')
      if (requests.active()) await reloadHistory()
    }
  }

  const handleCopyPackage = async () => {
    if (!packageText.trim()) return
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(packageText)
        onShowToast(t('mobile.a4.lan.copied'))
        return
      } catch {
        // Fall through to save/share
      }
    }
    await handleSavePackage()
  }

  const handleSavePackage = async () => {
    if (!packageText.trim()) return
    const outcome = await exportMobileTextFile({
      filename: `glassnews-migration-${Date.now()}.gnxfer`,
      content: packageText,
      mime: 'application/octet-stream',
      title: t('mobile.a4.lan.saveShare'),
    })
    if (!requests.active()) return
    if (outcome === 'failed') {
      onShowToast(t('mobile.a4.lan.exportFail', { error: '' }))
    } else if (outcome === 'copied') {
      onShowToast(t('mobile.a4.lan.copied'))
    } else {
      onShowToast(t('mobile.a4.lan.exported'))
    }
  }

  return (
    <MobileModalDialog
      onDismiss={() => { if (busy === 'none') handleClose() }}
      className="gn-mobile-dialog fixed inset-0 z-50 flex h-full w-full items-end justify-center bg-black/35 p-0 sm:p-3"
      aria-label={t('mobile.a4.lan.title')}
      data-testid="mobile-lan-transfer-sheet"
    >
      <div className="gn-mobile-sheet flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] p-4">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
            <ShieldCheck className="h-4 w-4" />
            <span>{t('mobile.a4.lan.title')}</span>
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] text-[var(--muted)]"
            aria-label={t('mobile.a3.common.close')}
            data-testid="lan-sheet-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {renderPairingControls({ onFailure: requests.fail, t, pairingInput, setPairingInput, busy, handleSync, passphrase, setPassphrase, includeCredentials, setIncludeCredentials, packageText, setPackageText, handleExport, handleImport, handleCopyPackage, handleSavePackage, history })}
      </div>
    </MobileModalDialog>
  )
}

function renderPairingControls({
  onFailure,
  t,
  pairingInput,
  setPairingInput,
  busy,
  handleSync,
  passphrase,
  setPassphrase,
  includeCredentials,
  setIncludeCredentials,
  packageText,
  setPackageText,
  handleExport,
  handleImport,
  handleCopyPackage,
  handleSavePackage,
  history,
}: {
  onFailure: () => void
  t: MobileTranslateFn
  pairingInput: string
  setPairingInput: React.Dispatch<React.SetStateAction<string>>
  busy: LanBusyAction
  handleSync: () => Promise<void>
  passphrase: string
  setPassphrase: React.Dispatch<React.SetStateAction<string>>
  includeCredentials: boolean
  setIncludeCredentials: React.Dispatch<React.SetStateAction<boolean>>
  packageText: string
  setPackageText: React.Dispatch<React.SetStateAction<string>>
  handleExport: () => Promise<void>
  handleImport: () => Promise<void>
  handleCopyPackage: () => Promise<void>
  handleSavePackage: () => Promise<void>
  history: MobileLanTransferRunRow[]
}) {
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <section className="space-y-2.5 rounded-xl border border-[var(--rule)] bg-[var(--canvas)] p-3">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-[var(--ink)]" />
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {t('mobile.a4.lan.pairingTitle')}
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">{t('mobile.a4.lan.desc')}</p>
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a4.lan.pairingLabel')}</span>
          <textarea
            value={pairingInput}
            onChange={(e) => setPairingInput(e.target.value)}
            rows={2}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={t('mobile.a4.lan.pairingPlaceholder')}
            className="gn-mobile-touch w-full resize-none rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
            data-testid="lan-pairing-input"
          />
        </label>
        <button
          type="button"
          disabled={busy !== 'none'}
          onClick={() => void handleSync()}
          className="gn-mobile-touch inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
          data-testid="lan-sync-btn"
        >
          {busy === 'sync' ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span>{busy === 'sync' ? t('mobile.a4.lan.syncing') : t('mobile.a4.lan.sync')}</span>
        </button>
      </section>

      <section className="space-y-2.5 rounded-xl border border-[var(--rule)] bg-[var(--canvas)] p-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[var(--ink)]" />
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {t('mobile.a4.lan.gnxferTitle')}
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          {t('mobile.a4.lan.gnxferDesc')}
        </p>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a4.lan.passphrase')}</span>
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoComplete="new-password"
            placeholder={t('mobile.a4.lan.passphrasePlaceholder')}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
            data-testid="lan-passphrase-input"
          />
        </label>

        <label className="gn-mobile-touch flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--rule)] bg-[var(--sheet)] px-3 py-2">
          <input
            type="checkbox"
            checked={includeCredentials}
            onChange={(e) => setIncludeCredentials(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
            data-testid="lan-include-credentials-toggle"
          />
          <span className="min-w-0">
            <span className="block text-xs font-medium text-[var(--ink)]">
              {t('mobile.a4.lan.includeCredentials')}
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-[var(--muted)]">
              {t('mobile.a4.lan.includeCredentialsDesc')}
            </span>
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a4.lan.packageLabel')}</span>
          <textarea
            value={packageText}
            onChange={(e) => setPackageText(e.target.value)}
            rows={4}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={t('mobile.a4.lan.packagePlaceholder')}
            className="gn-mobile-touch w-full resize-y rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 py-2 font-mono text-xs text-[var(--ink)] placeholder:text-[var(--muted)]"
            data-testid="lan-package-text"
          />
        </label>
        {packageText.trim() ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a4.lan.packageReady')}</p>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy !== 'none'}
            onClick={() => void handleExport()}
            className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
            data-testid="lan-export-btn"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{busy === 'export' ? t('mobile.a4.lan.exporting') : t('mobile.a4.lan.export')}</span>
          </button>
          <button
            type="button"
            disabled={busy !== 'none' || !packageText.trim()}
            onClick={() => void handleImport()}
            className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
            data-testid="lan-import-btn"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{busy === 'import' ? t('mobile.a4.lan.importing') : t('mobile.a4.lan.import')}</span>
          </button>
        </div>

        {packageText.trim() ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPackage().catch(onFailure)}
              className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-3 text-xs font-medium text-[var(--ink)]"
              data-testid="lan-copy-package"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t('mobile.a4.lan.copyPackage')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSavePackage().catch(onFailure)}
              className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-3 text-xs font-medium text-[var(--ink)]"
              data-testid="lan-save-package"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{t('mobile.a4.lan.saveShare')}</span>
            </button>
          </div>
        ) : null}
      </section>

      <section className="space-y-2 rounded-xl border border-[var(--rule)] bg-[var(--canvas)] p-3">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
          <History className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.lan.history')}</span>
        </p>
        {history.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a4.lan.historyEmpty')}</p>
        ) : (
          <ul className="space-y-1.5" data-testid="lan-history-list">
            {history.map((run) => (
              <li key={run.id} className="text-xs text-[var(--muted)]">
                {t('mobile.a4.lan.historyItem', {
                  time: formatShortClock(run.completed_at ?? run.started_at),
                  mode: t(MODE_KEY[run.mode]),
                  status: t(STATUS_KEY[run.status]),
                  count: run.item_count,
                })}
                {run.error_code ? <span> · {run.error_code}</span> : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs leading-relaxed text-[var(--muted)]">{t('mobile.a4.lan.auditNote')}</p>
      </section>
    </div>
  )
}
