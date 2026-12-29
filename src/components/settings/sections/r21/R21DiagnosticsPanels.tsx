import { StateLine } from '@/components/common/PaneState'
import { useUnsavedGuard } from '@/lib/unsaved-guard'
import { useCallback, useEffect, useState } from 'react'
import { Database, HardDriveDownload, RefreshCw, Save, ShieldCheck } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { DbDiagnosticsReport, LocalSyncRun, LocalSyncSettings } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { useI18n } from '@/i18n/useI18n'

const DEFAULT_LOCAL_SYNC: LocalSyncSettings = {
  enabled: false,
  mode: 'folder',
  folderPath: '',
  webdav: { url: '', username: '', remotePath: '/glassnews-sync', allowLanSelfHosted: false, hasSecretConfigured: false },
  passphraseProtected: false,
  hasPassphraseConfigured: false,
  deviceName: '',
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** R21：Local-First 跨设备同步面板（本地文件夹 / WebDAV / 端到端口令加密）。 */
export function LocalSyncPanel() {
  const { t } = useI18n()
  const [settings, setSettings] = useState<LocalSyncSettings>(DEFAULT_LOCAL_SYNC)
  const [saved, setSaved] = useState<LocalSyncSettings>(DEFAULT_LOCAL_SYNC)
  const [secret, setSecret] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [runs, setRuns] = useState<LocalSyncRun[]>([])
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved)
  useUnsavedGuard(t('r21.localSync.title'), dirty || secret !== '' || passphrase !== '')

  const loadRuns = useCallback(async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    try {
      setRuns(await bridge.localSync.listRuns(10))
    } catch {
      setRuns([])
    }
  }, [])

  useEffect(() => {
    const bridge = getR21Bridge()
    if (!bridge) return
    void bridge.localSync.getSettings().then((value) => {
      const next = { ...DEFAULT_LOCAL_SYNC, ...value }
      setSettings(next)
      setSaved(next)
    }).catch(() => setStatus(t('r31.sources.syncSettingsFailed')))
    void loadRuns()
  }, [loadRuns, t])

  const patch = (next: Partial<LocalSyncSettings>) => setSettings((prev) => ({ ...prev, ...next }))
  const patchBoth = (next: Partial<LocalSyncSettings>) => {
    patch(next)
    setSaved((prev) => ({ ...prev, ...next }))
  }

  const save = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    const res = await bridge.localSync.saveSettings(settings)
    if (res.ok && res.settings) {
      setSettings(res.settings)
      setSaved(res.settings)
      setStatus(t('r21.localSync.saved'))
    } else {
      setStatus(res.error ?? t('r21.localSync.syncFailed'))
    }
  }

  const saveSecret = async () => {
    const bridge = getR21Bridge()
    if (!bridge || !secret.trim()) return
    const res = await bridge.localSync.saveWebdavSecret(secret.trim())
    if (res.ok) {
      setSecret('')
      const configured = (prev: LocalSyncSettings) => ({ ...prev, webdav: { ...(prev.webdav ?? DEFAULT_LOCAL_SYNC.webdav!), hasSecretConfigured: true } })
      setSettings(configured)
      setSaved(configured)
      setStatus(t('r21.localSync.saved'))
    } else {
      setStatus(res.error ?? t('r21.localSync.syncFailed'))
    }
  }

  const savePassphrase = async () => {
    const bridge = getR21Bridge()
    if (!bridge || !passphrase.trim()) return
    const res = await bridge.localSync.savePassphrase(passphrase.trim())
    if (res.ok) {
      setPassphrase('')
      patchBoth({ hasPassphraseConfigured: true })
      setStatus(t('r21.localSync.passphraseSaved'))
    } else {
      setStatus(res.error ?? t('r21.localSync.syncFailed'))
    }
  }

  const clearPassphrase = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    await bridge.localSync.deletePassphrase()
    patchBoth({ hasPassphraseConfigured: false })
    setStatus(t('r21.localSync.passphraseDeleted'))
  }

  const syncNow = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setBusy(true)
    try {
      const res = await bridge.localSync.syncNow()
      if (res.ok && res.stats) {
        setStatus(t('r21.localSync.syncDone', { merged: res.stats.mergedEntities, tombstones: res.stats.tombstones }))
      } else {
        setStatus(res.error ?? res.skippedReason ?? t('r21.localSync.syncFailed'))
      }
      await loadRuns()
    } finally {
      setBusy(false)
    }
  }

  const inputClass = 'gn-caption w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]'
  const webdav = settings.webdav ?? DEFAULT_LOCAL_SYNC.webdav!

  return (
    <section aria-label={t('r21.localSync.title')} data-r21-local-sync="" className="space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex items-center gap-1.5">
        <HardDriveDownload size={14} className="text-[var(--accent)]" aria-hidden />
        <div>
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.localSync.title')}</h3>
          <p className="gn-meta text-[var(--ink-muted)]">{t('r21.localSync.desc')}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-muted)]">
          <input type="checkbox" checked={settings.enabled} onChange={(event) => patch({ enabled: event.target.checked })} />
          {t('r21.localSync.enabled')}
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.localSync.mode')}</span>
          <select className={inputClass} value={settings.mode} onChange={(event) => patch({ mode: event.target.value === 'webdav' ? 'webdav' : 'folder' })}>
            <option value="folder">{t('r21.localSync.modeFolder')}</option>
            <option value="webdav">{t('r21.localSync.modeWebdav')}</option>
          </select>
        </label>
        <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
          <span>{t('r21.localSync.deviceName')}</span>
          <input className={inputClass} value={settings.deviceName} onChange={(event) => patch({ deviceName: event.target.value })} placeholder="laptop" />
        </label>
        {settings.mode === 'folder' ? (
          <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
            <span>{t('r21.localSync.folderPath')}</span>
            <input className={inputClass} value={settings.folderPath} onChange={(event) => patch({ folderPath: event.target.value })} />
          </label>
        ) : (
          <>
            <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
              <span>{t('r21.localSync.webdavUrl')}</span>
              <input className={inputClass} value={webdav.url} onChange={(event) => patch({ webdav: { ...webdav, url: event.target.value } })} placeholder="https://dav.example.com" />
            </label>
            <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
              <span>{t('r21.localSync.webdavUser')}</span>
              <input className={inputClass} value={webdav.username} onChange={(event) => patch({ webdav: { ...webdav, username: event.target.value } })} autoComplete="off" />
            </label>
            <label className="gn-meta space-y-1 text-[var(--ink-muted)]">
              <span>{t('r21.localSync.webdavRemotePath')}</span>
              <input className={inputClass} value={webdav.remotePath} onChange={(event) => patch({ webdav: { ...webdav, remotePath: event.target.value } })} />
            </label>
            <label className="gn-meta flex items-end gap-1.5 pb-1 text-[var(--ink-muted)]">
              <input type="checkbox" checked={webdav.allowLanSelfHosted} onChange={(event) => patch({ webdav: { ...webdav, allowLanSelfHosted: event.target.checked } })} />
              {t('r21.localSync.allowLan')}
            </label>
            <div className="flex items-end gap-1.5 sm:col-span-2">
              <input
                className={inputClass}
                type="password"
                autoComplete="off"
                aria-label={t('r21.localSync.webdavSecret')}
                placeholder={t('r21.localSync.webdavSecret')}
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
              />
              <EditorialButton variant="secondary" size="sm" disabled={!secret.trim()} onClick={() => void saveSecret()}>{t('r21.localSync.saveSecret')}</EditorialButton>
            </div>
          </>
        )}
        <label className="gn-meta flex items-center gap-1.5 text-[var(--ink-muted)] sm:col-span-2">
          <input type="checkbox" checked={settings.passphraseProtected} onChange={(event) => patch({ passphraseProtected: event.target.checked })} />
          {t('r21.localSync.passphraseProtected')}
        </label>
        <div className="flex items-end gap-1.5 sm:col-span-2">
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            aria-label={t('r21.localSync.passphrase')}
            placeholder={t('r21.localSync.passphrase')}
            value={passphrase}
            onChange={(event) => setPassphrase(event.target.value)}
          />
          <EditorialButton variant="secondary" size="sm" disabled={!passphrase.trim()} onClick={() => void savePassphrase()}>{t('r21.localSync.savePassphrase')}</EditorialButton>
          <EditorialButton variant="ghost" size="sm" disabled={!settings.hasPassphraseConfigured} onClick={() => void clearPassphrase()}>{t('r21.localSync.deletePassphrase')}</EditorialButton>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <EditorialButton variant="primary" size="sm" icon={<Save size={14} />} onClick={() => void save()}>{t('r21.localSync.save')}</EditorialButton>
        <EditorialButton variant="secondary" size="sm" icon={<RefreshCw size={14} className={busy ? 'animate-spin' : undefined} />} disabled={busy} onClick={() => void syncNow()}>
          {busy ? t('r21.localSync.syncing') : t('r21.localSync.syncNow')}
        </EditorialButton>
        {dirty && <span className="gn-meta text-[var(--amber)]" role="status">{t('r31.watchlist.unsaved')}</span>}
        {status && <span className="gn-meta text-[var(--ink-muted)]" role="status">{status}</span>}
      </div>
      <div>
        <div className="gn-meta mb-1 font-semibold text-[var(--ink-muted)]">{t('r21.localSync.runs')}</div>
        {runs.length === 0 ? (
          <StateLine kind="empty" title={t('r21.localSync.runsEmpty')} />
        ) : (
          <ul className="space-y-1">
            {runs.map((run) => (
              <li key={run.id} className="gn-meta flex items-center justify-between gap-2 text-[var(--ink-muted)]">
                <span>{run.mode === 'webdav' ? t('r21.localSync.modeWebdav') : t('r21.localSync.modeFolder')} · {run.startedAt.slice(0, 16).replace('T', ' ')}</span>
                <span>{run.status === 'completed' ? t('r21.localSync.statusCompleted') : run.status === 'failed' ? t('r21.localSync.statusFailed') : run.status === 'aborted' ? t('r21.localSync.statusAborted') : t('r21.localSync.statusRunning')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** R21：SQLite 体检与维护面板（integrity_check / 表统计 / VACUUM / FTS5 重建）。 */
export function DbDiagnosticsPanel() {
  const { t } = useI18n()
  const [report, setReport] = useState<DbDiagnosticsReport | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const run = useCallback(async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setBusy(true)
    setStatus(t('r21.db.loading'))
    try {
      setReport(await bridge.diagnostics.runCheck())
      setStatus('')
    } finally {
      setBusy(false)
    }
  }, [t])

  useEffect(() => {
    void run()
  }, [run])

  const vacuum = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setBusy(true)
    try {
      setReport(await bridge.diagnostics.vacuum())
      setStatus(t('r21.db.vacuumed'))
    } finally {
      setBusy(false)
    }
  }

  const rebuildFts = async () => {
    const bridge = getR21Bridge()
    if (!bridge) return
    setBusy(true)
    try {
      const res = await bridge.diagnostics.rebuildFts()
      setStatus(t('r21.db.rebuilt', { count: res.rebuilt }))
      setReport(await bridge.diagnostics.runCheck())
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label={t('r21.db.title')} data-r21-db-diagnostics="" className="space-y-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Database size={14} className="text-[var(--accent)]" aria-hidden />
          <div>
            <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r21.db.title')}</h3>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r21.db.desc')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorialButton variant="secondary" size="sm" icon={<ShieldCheck size={14} />} disabled={busy} onClick={() => void run()}>{t('r21.db.run')}</EditorialButton>
          <EditorialButton variant="secondary" size="sm" disabled={busy} onClick={() => void vacuum()}>{t('r21.db.vacuum')}</EditorialButton>
          <EditorialButton variant="secondary" size="sm" disabled={busy} onClick={() => void rebuildFts()}>{t('r21.db.rebuildFts')}</EditorialButton>
        </div>
      </div>
      {report && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.integrity')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.integrity === 'ok' ? t('r21.db.ok') : t('r21.db.broken')} · {report.integrity}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.schema')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">v{report.schemaVersion}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.pages')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.pageCount}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.size')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{formatBytes(report.dbBytes)}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.tables')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.tables.length}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.fts')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.fts.docs} / {report.fts.ftsRows} · {report.fts.healthy ? t('r21.db.ok') : t('r21.db.broken')}</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.outbox')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.syncQueue.outbox} ({report.syncQueue.outboxFailed})</div>
          </div>
          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1.5">
            <div className="gn-meta text-[var(--ink-muted)]">{t('r21.db.tombstones')}</div>
            <div className="gn-caption font-semibold text-[var(--ink)]">{report.syncQueue.tombstones}</div>
          </div>
        </div>
      )}
      {status && <p className="gn-meta text-[var(--ink-muted)]" role="status">{status}</p>}
    </section>
  )
}
