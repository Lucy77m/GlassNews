import { lazy, Suspense } from 'react'
import { Activity, ChevronRight } from 'lucide-react'
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'
import type { UiLocale } from '@/i18n'
import { cn } from '@/lib/utils'
import type {
  MobileAdapterStateRow,
  MobileLocalSyncRunRow,
  MobileRepository,
  MobileSettings,
} from '@/mobile/storage'
import { MobileA4PrefsCard } from './MobileA4PrefsCard'
import { MobileBackgroundSyncCard } from './MobileBackgroundSyncCard'
import { MobileByokCard } from './MobileByokCard'
import { MobileKeywordsCard } from './MobileKeywordsCard'
import { MobileReadingAudioCard } from './MobileReadingAudioCard'
import { MobileSettingsInteropCard } from './MobileSettingsInteropCard'
import { MobileSettingsAppInfoCard } from './MobileSettingsAppInfoCard'
import { MobileStorageHealthCard } from './MobileStorageHealthCard'
import { MobileWebdavSyncCard } from './MobileWebdavSyncCard'
import type { MobileTranslateFn } from './time-format'

const MobileFeedbackAction = lazy(() => import('./MobileFeedbackAction').then(m => ({ default: m.MobileFeedbackAction })))
const MobileUpdateCheckAction = lazy(() => import('./MobileUpdateCheckAction').then(m => ({ default: m.MobileUpdateCheckAction })))

/* i18n-exempt-start: native language endonyms for locale switcher */
const SUPPORTED_LOCALES: Array<{ id: UiLocale; label: string }> = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en-US', label: 'English' },
  { id: 'ja-JP', label: '日本語' },
  { id: 'ko-KR', label: '한국어' },
]
/* i18n-exempt-end */

const FONT_SCALES = [
  { value: 0.92, label: '92%' },
  { value: 1, label: '100%' },
  { value: 1.08, label: '108%' },
  { value: 1.18, label: '118%' },
]

interface MobileSettingsTabProps {
  repo: MobileRepository | null
  driverName: string
  settings: MobileSettings
  adapterStates: MobileAdapterStateRow[]
  syncRuns: MobileLocalSyncRunRow[]
  counts: { sources: number; topics: number; offline: number; bookmarks: number }
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onOpenDiagnostics: () => void
  onOpenRules: () => void
  onOpenAbout: () => void
  onOpenPrivacy: () => void
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

export function MobileSettingsTab({
  repo,
  driverName,
  settings,
  adapterStates,
  syncRuns,
  counts,
  t,
  onUpdateSettings,
  onOpenDiagnostics,
  onOpenRules,
  onOpenAbout,
  onOpenPrivacy,
  onReloadSnapshot,
  onShowToast,
}: MobileSettingsTabProps) {
  const okCount = adapterStates.filter(
    (s) => s.consecutive_failures === 0 && s.last_success_at && s.item_count > 0,
  ).length

  return (
    <section className="space-y-4" aria-label={t('mobile.nav.settings')}>
      <div className="gn-mobile-card space-y-3 p-4">
        <h2 className="text-sm font-semibold">{t('mobile.settings.networkSection')}</h2>
        <div className="grid grid-cols-2 gap-2">
          {(['cn-direct', 'global'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={settings.networkMode === mode}
              onClick={() => void onUpdateSettings({ networkMode: mode })}
              className={cn(
                'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                settings.networkMode === mode
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
            >
              {mode === 'cn-direct' ? t('mobile.mode.cnDirect') : t('mobile.mode.global')}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenDiagnostics}
          className="gn-mobile-touch flex w-full items-center justify-between rounded-lg border border-[var(--rule)] px-3 py-2 text-xs font-medium text-[var(--ink)]"
        >
          <span className="inline-flex items-center gap-2">
            <Activity className="h-4 w-4" />
            <span>{t('mobile.settings.openDiagnostics')}</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[var(--muted)]">
            <span>
              {t('mobile.settings.healthyCount', { ok: okCount, total: adapterStates.length })}
            </span>
            <ChevronRight className="h-4 w-4" />
          </span>
        </button>
      </div>

      <div className="gn-mobile-card space-y-4 p-4">
        <h2 className="text-sm font-semibold">{t('mobile.settings.appearanceSection')}</h2>

        <div className="space-y-2">
          <p className="text-xs text-[var(--muted)]">{t('mobile.settings.paperTheme')}</p>
          <div className="grid grid-cols-2 gap-2">
            {PAPER_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                data-testid={`paper-theme-${theme.id}`}
                aria-pressed={settings.paperTheme === theme.id}
                onClick={() => void onUpdateSettings({ paperTheme: theme.id as PaperThemeId })}
                className={cn(
                  'gn-mobile-touch flex items-center gap-2 rounded-lg border px-3 text-left text-xs font-medium',
                  settings.paperTheme === theme.id
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                )}
              >
                <span
                  className="h-4 w-4 shrink-0 rounded-full border border-black/20"
                  style={{ backgroundColor: theme.palette.canvas }}
                />
                <span className="truncate">{theme.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--ink)]">
              {t('mobile.settings.followSystemDark')}
            </p>
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.settings.followSystemDarkDesc')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label={t('mobile.settings.followSystemDark')}
            aria-checked={settings.followSystemDark}
            onClick={() => void onUpdateSettings({ followSystemDark: !settings.followSystemDark })}
            className={cn(
              'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
              settings.followSystemDark
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
            )}
          >
            {settings.followSystemDark ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="space-y-2 border-t border-[var(--rule)] pt-3">
          <p className="text-xs text-[var(--muted)]">{t('mobile.settings.fontScale')}</p>
          <div className="grid grid-cols-4 gap-1.5">
            {FONT_SCALES.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={settings.fontScale === item.value}
                onClick={() => void onUpdateSettings({ fontScale: item.value })}
                className={cn(
                  'gn-mobile-touch rounded-lg border text-xs font-medium',
                  settings.fontScale === item.value
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--rule)] pt-3">
          <p className="text-xs text-[var(--muted)]">{t('mobile.settings.language')}</p>
          <div className="grid grid-cols-2 gap-2">
            {SUPPORTED_LOCALES.map((loc) => (
              <button
                key={loc.id}
                type="button"
                data-testid={`locale-btn-${loc.id}`}
                aria-pressed={settings.locale === loc.id}
                onClick={() => void onUpdateSettings({ locale: loc.id })}
                className={cn(
                  'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                  settings.locale === loc.id
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                )}
              >
                {loc.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <MobileReadingAudioCard settings={settings} t={t} onUpdateSettings={onUpdateSettings} />

      <MobileBackgroundSyncCard
        repo={repo}
        settings={settings}
        t={t}
        onUpdateSettings={onUpdateSettings}
        onOpenRules={onOpenRules}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />

      <MobileA4PrefsCard
        repo={repo}
        settings={settings}
        t={t}
        onUpdateSettings={onUpdateSettings}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />

      <MobileKeywordsCard settings={settings} t={t} onUpdateSettings={onUpdateSettings} />

      <MobileByokCard
        repo={repo}
        settings={settings}
        t={t}
        onUpdateSettings={onUpdateSettings}
        onShowToast={onShowToast}
      />

      <MobileStorageHealthCard repo={repo} t={t} onShowToast={onShowToast} />

      <MobileWebdavSyncCard
        repo={repo}
        settings={settings}
        syncRuns={syncRuns}
        t={t}
        onUpdateSettings={onUpdateSettings}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />

      <MobileSettingsInteropCard
        repo={repo}
        settings={settings}
        counts={counts}
        t={t}
        onUpdateSettings={onUpdateSettings}
        onReloadSnapshot={onReloadSnapshot}
        onShowToast={onShowToast}
      />

      <MobileSettingsAppInfoCard
        driverName={driverName}
        t={t}
        onOpenAbout={onOpenAbout}
        onOpenPrivacy={onOpenPrivacy}
        actions={
          <>
            <Suspense fallback={null}><MobileFeedbackAction t={t} /></Suspense>
            <Suspense fallback={null}><MobileUpdateCheckAction t={t} /></Suspense>
          </>
        }
      />
    </section>
  )
}
