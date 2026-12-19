import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bell, Clock, RefreshCw, ShieldCheck, SlidersHorizontal, Wifi } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  consumeMobileBackgroundSyncInbox,
  saveMobileBackgroundSyncConfig,
} from '@/mobile/engine'
import { createMobileBgSyncBridge } from '@/mobile/native/bg-sync-bridge'
import type { MobileRepository, MobileSettings } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const INTERVAL_OPTIONS = [30, 60, 120, 240] as const
const CAP_OPTIONS = [1, 3, 5, 10] as const

const SWITCH_BASE = 'gn-mobile-touch shrink-0 rounded-full border px-3.5 text-xs font-medium'
const SWITCH_ON = 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
const SWITCH_OFF = 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]'

interface MobileBackgroundSyncCardProps {
  repo: MobileRepository | null
  settings: MobileSettings
  t: MobileTranslateFn
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
  onOpenRules: () => void
  onReloadSnapshot: () => Promise<void>
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W5 — Settings card for native JobScheduler background summaries and local
 * notifications, Android 13+ on-demand permission guidance, inbox consumption and the
 * entry to local If-Then rules. Never renders a fake platform switch.
 */
export function MobileBackgroundSyncCard({
  repo,
  settings,
  t,
  onUpdateSettings,
  onOpenRules,
  onReloadSnapshot,
  onShowToast,
}: MobileBackgroundSyncCardProps) {
  const bridge = useMemo(() => createMobileBgSyncBridge(), [])
  const [busy, setBusy] = useState(false)
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown')

  const autoPush = useCallback(async () => {
    if (!repo) return
    await saveMobileBackgroundSyncConfig(repo, { bridge }).catch(() => {})
  }, [bridge, repo])

  useEffect(() => {
    if (!repo) return
    const timer = window.setTimeout(() => {
      void autoPush()
    }, 600)
    return () => window.clearTimeout(timer)
  }, [
    repo,
    autoPush,
    settings.backgroundSyncEnabled,
    settings.backgroundSyncIntervalMinutes,
    settings.backgroundSyncWifiOnly,
    settings.notificationsEnabled,
    settings.quietHoursStart,
    settings.quietHoursEnd,
    settings.dailyNotificationCap,
  ])

  const handleRequestPermission = async () => {
    setBusy(true)
    try {
      const granted = await bridge.ensureNotificationPermission()
      setPermission(granted ? 'granted' : 'denied')
      onShowToast(
        granted
          ? t('mobile.a4.settings.bgPermissionGranted')
          : t('mobile.a4.settings.bgPermissionDenied'),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const res = await saveMobileBackgroundSyncConfig(repo, { bridge })
      onShowToast(
        !res.ok ? t('mobile.a4.settings.bgScheduleRejected') :
          res.uploaded ? t('mobile.a4.settings.bgSaved') : t('mobile.a4.settings.bgSavedLocalOnly'),
      )
    } finally {
      setBusy(false)
    }
  }

  const handleConsume = async () => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const res = await consumeMobileBackgroundSyncInbox(repo, { bridge })
      onShowToast(
        t('mobile.a4.settings.bgConsumed', {
          inserted: res.insertedSources,
          dup: res.duplicateSources,
        }),
      )
      await onReloadSnapshot()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gn-mobile-card space-y-4 p-4" data-testid="mobile-background-sync-card">
      <div className="space-y-1">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
          <Bell className="h-4 w-4" />
          <span>{t('mobile.a4.settings.bgTitle')}</span>
        </h2>
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          {t('mobile.a4.settings.bgDesc')}
        </p>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-[var(--ink)]">{t('mobile.a4.settings.bgEnabled')}</p>
        <button
          type="button"
          role="switch"
          aria-checked={settings.backgroundSyncEnabled}
          onClick={() =>
            void onUpdateSettings({ backgroundSyncEnabled: !settings.backgroundSyncEnabled })
          }
          className={cn(SWITCH_BASE, settings.backgroundSyncEnabled ? SWITCH_ON : SWITCH_OFF)}
          data-testid="bg-sync-enabled-toggle"
        >
          {settings.backgroundSyncEnabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
        <p className="text-xs font-medium text-[var(--ink)]">
          {t('mobile.a4.settings.bgNotifications')}
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={settings.notificationsEnabled}
          onClick={() => void onUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled })}
          className={cn(SWITCH_BASE, settings.notificationsEnabled ? SWITCH_ON : SWITCH_OFF)}
          data-testid="bg-sync-notifications-toggle"
        >
          {settings.notificationsEnabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="text-xs text-[var(--muted)]">{t('mobile.a4.settings.bgInterval')}</p>
        <div className="grid grid-cols-4 gap-1.5">
          {INTERVAL_OPTIONS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              onClick={() => void onUpdateSettings({ backgroundSyncIntervalMinutes: minutes })}
              className={cn(
                'gn-mobile-touch rounded-lg border px-1 text-xs font-medium',
                settings.backgroundSyncIntervalMinutes === minutes
                  ? SWITCH_ON
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
              data-testid={`bg-sync-interval-${minutes}`}
            >
              {t('mobile.a4.settings.bgIntervalMinutes', { minutes })}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
          <Wifi className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.settings.bgWifiOnly')}</span>
        </p>
        <button
          type="button"
          role="switch"
          aria-checked={settings.backgroundSyncWifiOnly}
          onClick={() =>
            void onUpdateSettings({ backgroundSyncWifiOnly: !settings.backgroundSyncWifiOnly })
          }
          className={cn(SWITCH_BASE, settings.backgroundSyncWifiOnly ? SWITCH_ON : SWITCH_OFF)}
          data-testid="bg-sync-wifi-toggle"
        >
          {settings.backgroundSyncWifiOnly ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
        </button>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)]">
          <Clock className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.settings.bgQuietHours')}</span>
        </p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">
              {t('mobile.a4.settings.bgQuietStart')}
            </span>
            <input
              type="time"
              value={settings.quietHoursStart}
              onChange={(e) => void onUpdateSettings({ quietHoursStart: e.target.value })}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-2 text-sm text-[var(--ink)]"
              data-testid="bg-sync-quiet-start"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">
              {t('mobile.a4.settings.bgQuietEnd')}
            </span>
            <input
              type="time"
              value={settings.quietHoursEnd}
              onChange={(e) => void onUpdateSettings({ quietHoursEnd: e.target.value })}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-2 text-sm text-[var(--ink)]"
              data-testid="bg-sync-quiet-end"
            />
          </label>
        </div>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <p className="text-xs text-[var(--muted)]">{t('mobile.a4.settings.bgDailyCap')}</p>
        <div className="grid grid-cols-4 gap-1.5">
          {CAP_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => void onUpdateSettings({ dailyNotificationCap: count })}
              className={cn(
                'gn-mobile-touch rounded-lg border px-1 text-xs font-medium',
                settings.dailyNotificationCap === count
                  ? SWITCH_ON
                  : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
              data-testid={`bg-sync-cap-${count}`}
            >
              {t('mobile.a4.settings.bgCapValue', { count })}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRequestPermission()}
          className="gn-mobile-touch inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          data-testid="bg-permission-btn"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.settings.bgPermission')}</span>
        </button>
        {permission !== 'unknown' ? (
          <p className="text-xs text-[var(--muted)]" data-testid="bg-permission-status">
            {permission === 'granted'
              ? t('mobile.a4.settings.bgPermissionGranted')
              : t('mobile.a4.settings.bgPermissionDenied')}
          </p>
        ) : null}
        <p className="text-xs leading-relaxed text-[var(--muted)]">
          {t('mobile.a4.settings.bgNativeHint')}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-[var(--rule)] pt-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
          data-testid="bg-sync-save-btn"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.settings.bgSave')}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleConsume()}
          className="gn-mobile-touch inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
          data-testid="bg-sync-consume-btn"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
          <span>{t('mobile.a4.settings.bgConsume')}</span>
        </button>
      </div>

      <button
        type="button"
        onClick={onOpenRules}
        className="gn-mobile-touch flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--rule-strong)] bg-[var(--canvas)] p-3 text-left"
        data-testid="bg-open-rules"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-[var(--ink)]">
            {t('mobile.a4.settings.rulesEntry')}
          </span>
          <span className="mt-0.5 block text-xs text-[var(--muted)]">
            {t('mobile.a4.settings.rulesEntryDesc')}
          </span>
        </span>
      </button>
    </div>
  )
}
