import { useCallback, useEffect, useState } from 'react'
import { Hand, HardDrive, ShieldCheck, Smartphone } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  clearMobileOfflineImages,
  getMobileOfflineImageCacheStats,
  type MobileOfflineImageCacheStats,
} from '@/mobile/engine'
import type { MobileRepository, MobileSettings } from '@/mobile/storage'
import { MobileLanTransferSheet } from './MobileLanTransferSheet'
import type { MobileTranslateFn } from './time-format'

const QUOTA_OPTIONS = [40, 80, 160, 320] as const

interface MobileA4PrefsCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W5 — mobile A4 preferences card: swipe gesture toggle, offline image LRU quota
 * with real usage stats and the LAN transfer `.gnxfer` sheet entry.
 */
export function MobileA4PrefsCard({
  repo,
  settings,
  t,
  onUpdateSettings,
  onReloadSnapshot,
  onShowToast,
}: MobileA4PrefsCardProps) {
  const [lanOpen, setLanOpen] = useState(false)
  const [stats, setStats] = useState<MobileOfflineImageCacheStats | null>(null)
  const [busy, setBusy] = useState(false)

  const loadStats = useCallback(async () => {
    if (!repo) return
    setStats(await getMobileOfflineImageCacheStats(repo))
  }, [repo])

  useEffect(() => {
    let active = true
    if (!repo) return
    void getMobileOfflineImageCacheStats(repo).then((next) => {
      if (active) setStats(next)
    })
    return () => {
      active = false
    }
  }, [repo, settings.offlineImageCacheMaxMb])

  const handleClear = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const res = await clearMobileOfflineImages(repo, { includePinned: false })
      onShowToast(
        t('mobile.a4.settings.offlineImageCleared', {
          count: res.deleted,
          mb: (res.freedBytes / (1024 * 1024)).toFixed(1),
        }),
      )
      await loadStats()
    } finally {
      setBusy(false)
    }
  }

  const usedMb = stats ? (stats.totalBytes / (1024 * 1024)).toFixed(1) : '0.0'
  const maxMb = stats ? Math.round(stats.maxBytes / (1024 * 1024)) : settings.offlineImageCacheMaxMb
  const percent =
    stats && stats.maxBytes > 0
      ? Math.min(100, Math.round((stats.totalBytes / stats.maxBytes) * 100))
      : 0

  return (
    <div className="gn-mobile-card space-y-4 p-4" data-testid="mobile-a4-prefs-card">
      <h2 className="text-sm font-semibold text-[var(--ink)]">
        {t('mobile.a4.settings.prefsTitle')}
      </h2>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
            <Hand className="h-3.5 w-3.5" />
            <span>{t('mobile.a4.settings.swipeEnabled')}</span>
          </p>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {t('mobile.a4.settings.swipeEnabledDesc')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.swipeGesturesEnabled}
          onClick={() =>
            void onUpdateSettings({ swipeGesturesEnabled: !settings.swipeGesturesEnabled })
          }
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.swipeGesturesEnabled
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
          data-testid="swipe-gestures-toggle"
        >
          {settings.swipeGesturesEnabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>

      <div className="space-y-2.5 border-t border-[var(--rule)] pt-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
            <HardDrive className="h-3.5 w-3.5" />
            <span>{t('mobile.a4.settings.offlineImageQuota')}</span>
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
            {t('mobile.a4.settings.offlineImageQuotaDesc')}
          </p>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {QUOTA_OPTIONS.map((mb) => (
            <button
              key={mb}
              type="button"
              onClick={() => void onUpdateSettings({ offlineImageCacheMaxMb: mb })}
              className={cn(
                'gn-mobile-touch rounded-lg border px-1 text-xs font-medium',
                settings.offlineImageCacheMaxMb === mb
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
              data-testid={`offline-image-quota-${mb}`}
            >
              {t('mobile.a4.settings.quotaMb', { mb })}
            </button>
          ))}
        </div>
        {stats && !stats.supported ? (
          <p className="text-xs text-[var(--muted)]" data-testid="offline-image-usage">
            {t('mobile.a4.settings.offlineImageUnsupported')}
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs text-[var(--muted)]" data-testid="offline-image-usage">
              {t('mobile.a4.settings.offlineImageUsage', {
                used: `${usedMb} MB`,
                max: `${maxMb} MB`,
                count: stats?.count ?? 0,
                pinned: stats?.pinnedCount ?? 0,
              })}
            </p>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--rule)]">
              <div
                className="h-full rounded-full bg-[var(--ink)]"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        )}
        <button
          type="button"
          disabled={busy || !stats?.supported || (stats?.count ?? 0) === 0}
          onClick={() => void handleClear()}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-40"
          data-testid="offline-image-clear-btn"
        >
          {t('mobile.a4.settings.offlineImageClear')}
        </button>
      </div>

      <button
        type="button"
        onClick={() => setLanOpen(true)}
        className="gn-mobile-touch flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--rule-strong)] bg-[var(--canvas)] p-3 text-left"
        data-testid="lan-transfer-open-btn"
      >
        <span className="min-w-0">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
            <Smartphone className="h-4 w-4" />
            <span>{t('mobile.a4.settings.lanEntry')}</span>
          </span>
          <span className="mt-0.5 block text-xs text-[var(--muted)]">
            {t('mobile.a4.settings.lanEntryDesc')}
          </span>
        </span>
        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--muted)]" />
      </button>

      <MobileLanTransferSheet
        repo={repo}
        open={lanOpen}
        t={t}
        onClose={() => setLanOpen(false)}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />
    </div>
  )
}
