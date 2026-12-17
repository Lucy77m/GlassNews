import { useRef } from 'react'
import { Download, Trash2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  exportMobileBackupV4,
  exportMobileOpml,
  importMobileBackupV4,
  importMobileOpml,
} from '@/mobile/engine'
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

function triggerTextDownload(filename: string, content: string, mime: string): void {
  if (typeof document === 'undefined') return
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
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
    triggerTextDownload('glassnews-mobile-subscriptions.opml', xml, 'application/xml')
    onShowToast(t('mobile.settings.opmlExported'))
  }

  const handleExportBackup = async () => {
    if (!repo) return
    const payload = await exportMobileBackupV4(repo)
    triggerTextDownload(
      'glassnews-mobile-backup-v4.json',
      JSON.stringify(payload, null, 2),
      'application/json',
    )
    onShowToast(t('mobile.settings.backupExported'))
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
    const raw = await file.text()
    const summary = await importMobileBackupV4(repo, raw)
    if (!summary.ok) {
      onShowToast(t('mobile.settings.importFailed'))
      return
    }
    await onReloadSnapshot()
    onShowToast(
      t('mobile.settings.backupImported', {
        feeds: summary.importedFeeds,
        bookmarks: summary.importedBookmarks,
        trackings: summary.importedTrackings,
      }),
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
