import { Volume2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const SPEED_OPTIONS = [0.8, 1.0, 1.25, 1.5, 2.0] as const

interface MobileReadingAudioCardProps {
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}

export function MobileReadingAudioCard({
  settings,
  t,
  onUpdateSettings,
}: MobileReadingAudioCardProps) {
  return (
    <div className="gn-mobile-card space-y-4 p-4" data-testid="mobile-reading-audio-card">
      <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
        <Volume2 className="h-4 w-4" />
        <span>{t('mobile.a2.prefs.section')}</span>
      </h2>

      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--ink)]">
            {t('mobile.a2.prefs.wifiOnlyImages')}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t('mobile.a2.prefs.wifiOnlyImagesDesc')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label={t('mobile.a2.prefs.wifiOnlyImages')}
          aria-checked={settings.wifiOnlyImages}
          onClick={() => void onUpdateSettings({ wifiOnlyImages: !settings.wifiOnlyImages })}
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.wifiOnlyImages
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
        >
          {settings.wifiOnlyImages ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--ink)]">
            {t('mobile.a2.prefs.wifiAutoRefresh')}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t('mobile.a2.prefs.wifiAutoRefreshDesc')}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label={t('mobile.a2.prefs.wifiAutoRefresh')}
          aria-checked={settings.wifiAutoRefreshOnLaunch}
          onClick={() =>
            void onUpdateSettings({ wifiAutoRefreshOnLaunch: !settings.wifiAutoRefreshOnLaunch })
          }
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.wifiAutoRefreshOnLaunch
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
        >
          {settings.wifiAutoRefreshOnLaunch ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
        <p className="text-xs font-medium text-[var(--ink)]">{t('mobile.a2.prefs.haptics')}</p>
        <button
          type="button"
          role="switch"
          aria-label={t('mobile.a2.prefs.haptics')}
          aria-checked={settings.hapticsEnabled}
          onClick={() => void onUpdateSettings({ hapticsEnabled: !settings.hapticsEnabled })}
          className={cn(
            'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium',
            settings.hapticsEnabled
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
          )}
        >
          {settings.hapticsEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="text-xs text-[var(--muted)]">{t('mobile.a2.prefs.ttsRate')}</p>
        <div className="grid grid-cols-5 gap-1.5">
          {SPEED_OPTIONS.map((rate) => (
            <button
              key={`tts-${rate}`}
              type="button"
              aria-label={`${t('mobile.a2.prefs.ttsRate')} ${rate}×`}
              aria-pressed={Math.abs(settings.ttsRate - rate) < 0.05}
              onClick={() => void onUpdateSettings({ ttsRate: rate })}
              className={cn(
                'gn-mobile-touch rounded-lg border text-xs font-medium',
                Math.abs(settings.ttsRate - rate) < 0.05
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
            >
              {`${rate}x`}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="text-xs text-[var(--muted)]">{t('mobile.a2.prefs.podcastRate')}</p>
        <div className="grid grid-cols-5 gap-1.5">
          {SPEED_OPTIONS.map((rate) => (
            <button
              key={`pod-${rate}`}
              type="button"
              aria-label={`${t('mobile.a2.prefs.podcastRate')} ${rate}×`}
              aria-pressed={Math.abs(settings.podcastRate - rate) < 0.05}
              onClick={() => void onUpdateSettings({ podcastRate: rate })}
              className={cn(
                'gn-mobile-touch rounded-lg border text-xs font-medium',
                Math.abs(settings.podcastRate - rate) < 0.05
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
            >
              {`${rate}x`}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
