import { useCallback, useEffect, useState } from 'react'
import { Download, QrCode, RefreshCw, Smartphone, Square, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { LanTransferBridge, LanTransferSessionInfo } from '@/contracts/lan-transfer'
import { getDesktopLanTransferBridge } from '@/platform'
import { useI18n } from '@/i18n/useI18n'

function getLanBridge(): LanTransferBridge | undefined {
  return getDesktopLanTransferBridge()
}

function downloadPackageText(packageText: string): void {
  try {
    const blob = new Blob([packageText], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    const dateTag = new Date().toISOString().slice(0, 10)
    anchor.href = url
    anchor.download = `glassnews-migration-${dateTag}.gnxfer`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch {
    // Download failure leaves package text visible for manual copy
  }
}

/** Stage A4 — 桌面临时局域网配对会话（ECDSA P-256 自签 HTTPS + 证书指纹）与 `.gnxfer` 加密迁移包。 */
export function LanMobileTransferCard() {
  const { t } = useI18n()
  const [session, setSession] = useState<LanTransferSessionInfo | null>(null)
  const [syncCount, setSyncCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [includeCredentials, setIncludeCredentials] = useState(false)
  const [packageText, setPackageText] = useState('')
  const [importText, setImportText] = useState('')
  const [importPassphrase, setImportPassphrase] = useState('')

  const refreshStatus = useCallback(async () => {
    const bridge = getLanBridge()
    if (!bridge) return
    try {
      const res = await bridge.status()
      if (res.active && res.session) {
        setSession(res.session)
        setSyncCount(res.syncCount ?? 0)
      } else {
        setSession(null)
        setSyncCount(0)
      }
    } catch {
      setSession(null)
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  const startSession = async () => {
    const bridge = getLanBridge()
    if (!bridge) return
    setBusy(true)
    setStatus('')
    try {
      const res = await bridge.startSession()
      if (res.ok && res.session) {
        setSession(res.session)
        setSyncCount(0)
      } else {
        setStatus(t('r21.lanTransfer.startFailed', { error: res.error ?? 'unknown' }))
      }
    } finally {
      setBusy(false)
    }
  }

  const stopSession = async () => {
    const bridge = getLanBridge()
    if (!bridge) return
    setBusy(true)
    try {
      await bridge.stopSession()
      setSession(null)
      setSyncCount(0)
    } finally {
      setBusy(false)
    }
  }

  const exportGnxfer = async () => {
    const bridge = getLanBridge()
    if (!bridge) return
    if (passphrase.trim().length < 8) {
      setStatus(t('r21.lanTransfer.exportFailed', { error: t('r21.lanTransfer.passphrase') }))
      return
    }
    setBusy(true)
    try {
      const res = await bridge.exportGnxfer({ passphrase: passphrase.trim(), includeCredentials })
      if (res.ok && res.packageText) {
        setPackageText(res.packageText)
        downloadPackageText(res.packageText)
        setStatus(t('r21.lanTransfer.exportDone'))
      } else {
        setStatus(t('r21.lanTransfer.exportFailed', { error: res.error ?? 'unknown' }))
      }
    } finally {
      setBusy(false)
    }
  }

  const importGnxfer = async () => {
    const bridge = getLanBridge()
    if (!bridge) return
    if (!importText.trim() || importPassphrase.trim().length < 8) return
    setBusy(true)
    try {
      const res = await bridge.importGnxfer({
        packageText: importText.trim(),
        passphrase: importPassphrase.trim(),
      })
      if (res.ok) {
        setStatus(typeof res.importedRecordCount === 'number'
          ? t('settings.mobileBackupSubsetImported', { count: res.importedRecordCount })
          : t('r21.lanTransfer.importDone'))
        setImportText('')
        setImportPassphrase('')
      } else {
        setStatus(t('r21.lanTransfer.importFailed', { error: res.error ?? 'unknown' }))
      }
    } finally {
      setBusy(false)
    }
  }

  const inputClass =
    'gn-caption w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]'

  return (
    <section
      aria-label={t('r21.lanTransfer.title')}
      data-lan-transfer-card=""
      className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Smartphone size={14} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.lanTransfer.title')}</h3>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.lanTransfer.desc')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={12} />}
            disabled={busy}
            onClick={() => void refreshStatus()}
          >
            {t('r21.lanTransfer.refresh')}
          </EditorialButton>
          {session ? (
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Square size={12} />}
              disabled={busy}
              onClick={() => void stopSession()}
            >
              {t('r21.lanTransfer.stop')}
            </EditorialButton>
          ) : (
            <EditorialButton
              variant="primary"
              size="sm"
              icon={<QrCode size={12} />}
              disabled={busy}
              onClick={() => void startSession()}
            >
              {t('r21.lanTransfer.start')}
            </EditorialButton>
          )}
        </div>
      </div>

      {session ? (
        <div className="grid gap-3 sm:grid-cols-[auto_1fr]" data-lan-transfer-session="active">
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(session.qrSvg)}`}
            alt={t('r21.lanTransfer.qrAlt')}
            width={132}
            height={132}
            className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-white p-1"
          />
          <dl className="grid gap-1 text-[var(--ink-muted)]">
            <div className="gn-meta">
              <dt className="inline font-semibold text-[var(--ink)]">{t('r21.lanTransfer.active')} · </dt>
              <dd className="inline">{session.host}:{session.port}</dd>
            </div>
            <div className="gn-meta">
              <dt className="inline font-semibold text-[var(--ink)]">{t('r21.lanTransfer.code')}：</dt>
              <dd className="inline font-mono text-[var(--ink)]">{session.code}</dd>
            </div>
            <div className="gn-meta break-all">
              <dt className="inline font-semibold text-[var(--ink)]">{t('r21.lanTransfer.fingerprint')}：</dt>
              <dd className="inline font-mono">{session.certFp}</dd>
            </div>
            <div className="gn-meta">
              <dt className="inline font-semibold text-[var(--ink)]">{t('r21.lanTransfer.expires')}：</dt>
              <dd className="inline">{session.expiresAt.slice(0, 19).replace('T', ' ')}</dd>
            </div>
            <div className="gn-meta">{t('r21.lanTransfer.syncCount', { count: syncCount })}</div>
          </dl>
        </div>
      ) : (
        <p className="gn-meta text-[var(--ink-subtle)]" data-lan-transfer-session="inactive">
          {t('r21.lanTransfer.inactive')}
        </p>
      )}

      <div className="grid gap-2 border-t border-[var(--rule)] pt-3">
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.lanTransfer.passphrase')}</span>
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
        </label>
        <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-muted)]">
          <input
            type="checkbox"
            checked={includeCredentials}
            onChange={(event) => setIncludeCredentials(event.target.checked)}
          />
          {t('r21.lanTransfer.includeCredentials')}
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Download size={12} />}
            disabled={busy}
            onClick={() => void exportGnxfer()}
          >
            {t('r21.lanTransfer.export')}
          </EditorialButton>
        </div>
        {packageText && (
          <textarea
            className={`${inputClass} h-16 font-mono`}
            readOnly
            aria-label={t('r21.lanTransfer.export')}
            value={packageText}
          />
        )}
      </div>

      <div className="grid gap-2 border-t border-[var(--rule)] pt-3">
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.lanTransfer.importLabel')}</span>
          <textarea
            className={`${inputClass} h-16 font-mono`}
            placeholder={t('r21.lanTransfer.importPlaceholder')}
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-end gap-1.5">
          <input
            className={`${inputClass} max-w-[260px]`}
            type="password"
            autoComplete="off"
            aria-label={t('r21.lanTransfer.passphrase')}
            placeholder={t('r21.lanTransfer.passphrase')}
            value={importPassphrase}
            onChange={(event) => setImportPassphrase(event.target.value)}
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Upload size={12} />}
            disabled={busy || !importText.trim() || importPassphrase.trim().length < 8}
            onClick={() => void importGnxfer()}
          >
            {t('r21.lanTransfer.import')}
          </EditorialButton>
        </div>
      </div>

      {status && (
        <p className="gn-meta text-[var(--ink-muted)]" role="status">
          {status}
        </p>
      )}
    </section>
  )
}
