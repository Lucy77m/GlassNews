import { AlertTriangle, Globe, RefreshCw, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

interface MobileHotNoticesProps {
  pullDistance: number
  syncing: boolean
  showNonZhBanner: boolean
  failedAdaptersCount: number
  t: MobileTranslateFn
  onRefresh: () => void
  onSwitchToGlobal: () => void
  onDismissGlobalHint: () => void
  onOpenDiagnostics: () => void
}

/** Stage A4 W6 — pull-to-refresh indicator and honest network/adapter notices. */
export function MobileHotNotices({
  pullDistance,
  syncing,
  showNonZhBanner,
  failedAdaptersCount,
  t,
  onSwitchToGlobal,
  onDismissGlobalHint,
  onOpenDiagnostics,
}: MobileHotNoticesProps) {
  return (
    <>
      {pullDistance > 12 ? (
        <div
          className="flex items-center justify-center gap-1.5 py-1 text-xs text-[var(--muted)]"
          style={{ height: `${Math.min(44, Math.round(pullDistance * 0.55))}px` }}
          data-testid="mobile-pull-to-refresh-indicator"
        >
          <RefreshCw
            className={cn(
              'h-3.5 w-3.5 transition-transform',
              pullDistance >= 64 && 'rotate-180 text-[var(--ink)]',
            )}
          />
          <span>{t('mobile.sync.refresh')}</span>
        </div>
      ) : null}

      {showNonZhBanner ? (
        <div
          className="gn-mobile-card flex flex-col gap-2 border-[var(--rule-strong)] p-3 text-xs"
          data-testid="mobile-cn-direct-hint"
        >
          <div className="flex items-start gap-2">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink)]" />
            <p className="flex-1 leading-relaxed text-[var(--ink)]">
              {t('mobile.mode.cnDirectHint')}
            </p>
            <button
              type="button"
              onClick={onDismissGlobalHint}
              className="gn-mobile-touch -mr-1 -mt-1 inline-flex items-center justify-center rounded-full p-1 text-[var(--muted)]"
              aria-label={t('mobile.mode.dismiss')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <button
              type="button"
              onClick={onSwitchToGlobal}
              className="gn-mobile-touch rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
            >
              {t('mobile.mode.switchToGlobal')}
            </button>
          </div>
        </div>
      ) : null}

      {failedAdaptersCount > 0 ? (
        <button
          type="button"
          onClick={onOpenDiagnostics}
          className="gn-mobile-touch flex w-full items-center gap-2 rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-3 py-2 text-left text-xs text-[var(--ink)]"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="truncate">
            {t('mobile.hot.partialBanner', { failed: failedAdaptersCount })}
          </span>
        </button>
      ) : null}
    </>
  )
}
