import { useCallback, useEffect, useState } from 'react'
import { HardDrive, ShieldCheck, Trash2 } from 'lucide-react'
import {
  cleanupMobileStorage,
  getMobileStorageReport,
  runMobileStorageIntegrityCheck,
  vacuumMobileStorage,
} from '@/mobile/engine'
import type { MobileIntegrityReport, MobileRepository, MobileStorageStats } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const CLEANUP_CATEGORIES = [
  'offline-articles',
  'comment-cache',
  'translation-cache',
  'sync-runs',
  'copilot-messages',
] as const

interface MobileStorageHealthCardProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
}

function formatRows(rows: number): string {
  return String(rows)
}

/**
 * Stage A3 D6 — local storage health card: occupancy visualization, per-category safe
 * cleanup (pinned offline + dossier assets never removed), SQLite integrity_check / VACUUM.
 */
export function MobileStorageHealthCard({ repo, t, onShowToast }: MobileStorageHealthCardProps) {
  const [stats, setStats] = useState<MobileStorageStats | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repo) return
    setStats(await getMobileStorageReport(repo))
  }, [repo])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleCleanup = async (category: (typeof CLEANUP_CATEGORIES)[number]) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const report = await cleanupMobileStorage(repo, category)
      onShowToast(t('mobile.a3.settings.cleanupDone', { freed: formatRows(report.deleted) }))
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const handleIntegrity = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const report: MobileIntegrityReport = await runMobileStorageIntegrityCheck(repo)
      onShowToast(report.ok ? t('mobile.a3.settings.integrityOk') : report.integrity)
    } finally {
      setBusy(false)
    }
  }

  const handleVacuum = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      await vacuumMobileStorage(repo)
      onShowToast(t('mobile.a3.settings.vacuumDone'))
      await reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-storage-health-card">
      <div className="flex items-center gap-2">
        <HardDrive className="h-4 w-4" />
        <h2 className="text-sm font-semibold">{t('mobile.a3.settings.storageHealth')}</h2>
        {stats ? (
          <span className="text-xs text-[var(--muted)]">
            {t('mobile.a3.settings.storageTotal', { size: formatRows(stats.totalRows) })}
          </span>
        ) : null}
      </div>

      {stats && stats.tables.length > 0 ? (
        <ul className="space-y-1">
          {stats.tables.slice(0, 6).map((row) => (
            <li key={row.name} className="flex items-center justify-between gap-2 text-xs">
              <span className="capitalize">{row.name}</span>
              <span className="text-[var(--muted)]">{formatRows(row.rows)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {CLEANUP_CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            disabled={busy}
            onClick={() => void handleCleanup(category)}
            className="gn-mobile-capsule shrink-0 gap-1.5 text-xs"
          >
            <Trash2 className="h-3 w-3" />
            {t('mobile.a3.settings.cleanup')} · {category}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleIntegrity()}
          className="gn-mobile-capsule flex-1 justify-center gap-1.5"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {t('mobile.a3.settings.integrity')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleVacuum()}
          className="gn-mobile-capsule flex-1 justify-center"
        >
          {t('mobile.a3.settings.vacuum')}
        </button>
      </div>
    </div>
  )
}
