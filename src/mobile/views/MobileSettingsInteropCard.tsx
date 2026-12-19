import { useRef } from 'react'
import { Download, Trash2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  exportMobileBackupV4,
  exportMobileOpml,
  importMobileBackupV4,
  importMobileOpml,
} from '@/mobile/engine'
import { exportMobileTextFile } from '@/mobile/native/device-bridge'
import {
  runMobileRetentionCleanup,
  type MobileRepository,
  type MobileSettings,
} from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const RETENTION_OPTIONS: Array<7 | 14 | 30> = [7, 14, 30]

interface MobileSettingsInteropCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  counts: { sources: number; topics: number; offline: number; bookmarks: number }
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

export function MobileSettingsInteropCard({
  repo,
  settings,
  counts,
  t,
  onUpdateSettings,
  onReloadSnapshot,
  onShowToast,
}: MobileSettingsInteropCardProps) {
  const opmlInputRef = useRef<HTMLInputElement | null>(null)
  const backupInputRef = useRef<HTMLInputElement | null>(null)

  const handleCleanup = async () => {
    if (!repo) return
    const report = await runMobileRetentionCleanup(repo, settings.retentionDays)
    await onReloadSnapshot()
    onShowToast(
      t('mobile.settings.cleanupDone', {
        sources: report.deletedSources,
        articles: report.deletedArticles,
      }),
    )
  }

  const handleExportOpml = async () => {
    if (!repo) return
    const xml = await exportMobileOpml(repo)
    const outcome = await exportMobileTextFile({
      filename: 'glassnews-mobile-subscriptions.opml',
      content: xml,
      mime: 'application/xml',
      title: t('mobile.settings.exportOpml'),
    })
    if (outcome === 'failed') {
      onShowToast(t('mobile.settings.exportFailed'))
    } else if (outcome === 'copied') {
      onShowToast(t('mobile.settings.exportCopied'))
    } else {
      onShowToast(t('mobile.settings.opmlExported'))
    }
  }

  const handleExportBackup = async () => {
    if (!repo) return
    const payload = await exportMobileBackupV4(repo)
    const outcome = await exportMobileTextFile({
      filename: 'glassnews-mobile-backup-v4.json',
      content: JSON.stringify(payload, null, 2),
      mime: 'application/json',
      title: t('mobile.settings.exportBackup'),
    })
    if (outcome === 'failed') {
      onShowToast(t('mobile.settings.exportFailed'))
    } else if (outcome === 'copied') {
      onShowToast(t('mobile.settings.exportCopied'))
    } else {
      onShowToast(t('mobile.settings.backupExported'))
    }
  }

  const handleImportOpmlFile = async (file: File | undefined) => {
    if (!file || !repo) return
    const xml = await file.text()
    const summary = await importMobileOpml(repo, xml)
    await onReloadSnapshot()
    onShowToast(
      t('mobile.settings.opmlImported', {
        imported: summary.imported,
        dup: summary.skippedDuplicate,
        unsafe: summary.skippedUnsafe,
      }),
    )
  }

  const handleImportBackupFile = async (file: File | undefined) => {
    if (!file || !repo) return
    let raw: string
    try { raw = await file.text() } catch { onShowToast(t('mobile.settings.importFailed')); return }
    const summary = await importMobileBackupV4(repo, raw)
    if (!summary.ok) {
      onShowToast(t(summary.error === 'MOBILE_BACKUP_COMMIT_NOT_CONFIRMED'
        ? 'mobile.settings.backupCommitUnconfirmed' : 'mobile.settings.importFailed'))
      return
    }
    await onReloadSnapshot()
    onShowToast(
      t('mobile.settings.sharedBackupImported', {
        imported: Object.entries(summary).reduce((n, [key, value]) => n + (key.startsWith('imported') && typeof value === 'number' ? value : 0), 0),
        weekly: summary.importedWeeklyReviews ?? 0,
        unsupported: summary.skippedUnsupportedRecords ?? 0,
        skipped: summary.skippedInvalidRecords ?? 0,
      }) + (summary.skippedDeletedRecords ? ' ' + t('mobile.settings.backupKeptDeleted', { count: summary.skippedDeletedRecords }) : ''),
    )
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4">
      <h2 className="text-sm font-semibold">{t('mobile.settings.storageSection')}</h2>
      <p className="text-xs text-[var(--muted)]">{t('mobile.settings.storageStats', counts)}</p>

      <div className="space-y-1.5">
        <p className="text-xs text-[var(--muted)]">{t('mobile.settings.retentionDays')}</p>
        <div className="grid grid-cols-3 gap-2">
          {RETENTION_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => void onUpdateSettings({ retentionDays: days })}
              className={cn(
                'gn-mobile-touch rounded-lg border text-xs font-medium',
                settings.retentionDays === days
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
            >
              {t('mobile.settings.daysOption', { days })}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => void handleCleanup()}
        className="gn-mobile-touch flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--rule-strong)] text-xs font-medium text-[var(--ink)]"
      >
        <Trash2 className="h-4 w-4" />
        <span>{t('mobile.settings.cleanupNow')}</span>
      </button>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={() => void handleExportOpml()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-2 text-xs font-medium"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t('mobile.settings.exportOpml')}</span>
        </button>
        <button
          type="button"
          onClick={() => opmlInputRef.current?.click()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-2 text-xs font-medium"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{t('mobile.settings.importOpml')}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleExportBackup()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-2 text-xs font-medium"
        >
          <Download className="h-3.5 w-3.5" />
          <span>{t('mobile.settings.exportBackup')}</span>
        </button>
        <button
          type="button"
          onClick={() => backupInputRef.current?.click()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] px-2 text-xs font-medium"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{t('mobile.settings.importBackup')}</span>
        </button>
      </div>

      <input
        ref={opmlInputRef}
        type="file"
        accept=".opml,.xml,text/xml,application/xml"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void handleImportOpmlFile(file)
        }}
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void handleImportBackupFile(file)
        }}
      />
    </div>
  )
}
