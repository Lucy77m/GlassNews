import { useCallback, useEffect, useMemo, useState } from 'react'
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

const CLEANUP_KEY: Record<(typeof CLEANUP_CATEGORIES)[number], Parameters<MobileTranslateFn>[0]> = {
  'offline-articles': 'mobile.a3.settings.cleanup.offlineArticles',
  'comment-cache': 'mobile.a3.settings.cleanup.commentCache',
  'translation-cache': 'mobile.a3.settings.cleanup.translationCache',
  'sync-runs': 'mobile.a3.settings.cleanup.syncRuns',
  'copilot-messages': 'mobile.a3.settings.cleanup.copilotMessages',
}

const TABLE_KEYS: Record<string, Parameters<MobileTranslateFn>[0]> = {
  sources: 'mobile.a3.settings.table.sources',
  topics: 'mobile.a3.settings.table.topics',
  article_cache: 'mobile.a3.settings.table.article_cache',
  bookmarks: 'mobile.a3.settings.table.bookmarks',
  article_highlights: 'mobile.a3.settings.table.article_highlights',
  translation_cache: 'mobile.a3.settings.table.translation_cache',
  external_comment_cache: 'mobile.a3.settings.table.external_comment_cache',
  report_revisions: 'mobile.a3.settings.table.report_revisions',
  source_rank_history: 'mobile.a3.settings.table.source_rank_history',
  topic_dossiers: 'mobile.a3.settings.table.topic_dossiers',
  dossier_items: 'mobile.a3.settings.table.dossier_items',
  feed_sync_accounts: 'mobile.a3.settings.table.feed_sync_accounts',
  web_watch_sources: 'mobile.a3.settings.table.web_watch_sources',
  search_watch_feeds: 'mobile.a3.settings.table.search_watch_feeds',
  copilot_messages: 'mobile.a3.settings.table.copilot_messages',
  weekly_reviews: 'mobile.a3.settings.table.weekly_reviews',
}

/** Rough per-row byte estimate purely for local occupancy visualization (no storage API needed). */
const ROW_ESTIMATE_BYTES: Record<string, number> = {
  article_cache: 4096,
  external_comment_cache: 1024,
  translation_cache: 512,
  report_revisions: 640,
  sources: 420,
  topics: 320,
  copilot_messages: 512,
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

interface MobileStorageHealthCardProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W1 — localized storage health card: readable table/category names,
 * approximate byte size with occupancy bars, safe cleanup, integrity_check & VACUUM.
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

  const tableRows = useMemo(() => {
    if (!stats) return []
    const rowsWithBytes = stats.tables.map((row) => {
      const perRow = ROW_ESTIMATE_BYTES[row.name] ?? 256
      return { ...row, bytes: row.rows * perRow }
    })
    const totalBytes = rowsWithBytes.reduce((sum, r) => sum + r.bytes, 0)
    return rowsWithBytes
      .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name))
      .map((r) => ({
        ...r,
        percent: totalBytes > 0 ? Math.round((r.bytes / totalBytes) * 100) : 0,
      }))
  }, [stats])

  const totalBytes = useMemo(() => tableRows.reduce((sum, r) => sum + r.bytes, 0), [tableRows])

  const labelForTable = (name: string): string => {
    const key = TABLE_KEYS[name]
    return key ? t(key) : name
  }

  const handleCleanup = async (category: (typeof CLEANUP_CATEGORIES)[number]) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const report = await cleanupMobileStorage(repo, category)
      onShowToast(t('mobile.a3.settings.cleanupDone', { freed: String(report.deleted) }))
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
            {t('mobile.a3.settings.storageTotal', {
              size: t('mobile.a3.settings.storageSize', { size: formatBytes(totalBytes) }),
            })}
          </span>
        ) : null}
      </div>

      {tableRows.length > 0 ? (
        <ul className="space-y-2">
          {tableRows.slice(0, 8).map((row) => (
            <li key={row.name} className="space-y-1 text-xs" data-testid={`storage-table-${row.name}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[var(--ink)]">{labelForTable(row.name)}</span>
                <span className="shrink-0 text-[var(--muted)]">
                  {row.rows} · {formatBytes(row.bytes)} · {row.percent}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--canvas)]">
                <div
                  className="h-full rounded-full bg-[var(--ink)]"
                  style={{ width: `${Math.max(2, row.percent)}%` }}
                />
              </div>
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
            data-testid={`storage-cleanup-${category}`}
          >
            <Trash2 className="h-3 w-3" />
            {t('mobile.a3.settings.storageCleanupCategory', { name: t(CLEANUP_KEY[category]) })}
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
