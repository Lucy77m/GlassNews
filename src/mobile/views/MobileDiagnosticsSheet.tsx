import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { syncSingleChannel } from '@/mobile/engine'
import type { MobileAdapterStateRow, MobileRepository } from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

interface MobileDiagnosticsSheetProps {
  repo: MobileRepository | null
  adapterStates: MobileAdapterStateRow[]
  t: MobileTranslateFn
  onSynced: () => Promise<void>
  onShowToast: (msg: string) => void
}

export function MobileDiagnosticsSheet({
  repo,
  adapterStates,
  t,
  onSynced,
  onShowToast,
}: MobileDiagnosticsSheetProps) {
  const [retryingId, setRetryingId] = useState<string | null>(null)

  const okCount = adapterStates.filter((s) => s.consecutive_failures === 0 && s.last_success_at && s.item_count > 0).length

  const sorted = [...adapterStates].sort(
    (a, b) => b.consecutive_failures - a.consecutive_failures || a.adapter_id.localeCompare(b.adapter_id),
  )

  const handleRetry = async (adapterId: string) => {
    if (!repo || retryingId) return
    setRetryingId(adapterId)
    try {
      const res = await syncSingleChannel(repo, adapterId)
      await onSynced()
      if (res.ok) {
        onShowToast(t('mobile.channels.itemsCount', { count: res.itemCount }))
      } else {
        onShowToast(t('mobile.sync.partialError', { failed: 1 }))
      }
    } finally {
      setRetryingId(null)
    }
  }

  return (
    <section className="space-y-3" aria-label={t('mobile.settings.diagnosticsSection')}>
      <div className="gn-mobile-card flex items-center justify-between p-3.5">
        <h2 className="gn-mobile-masthead-title text-base font-semibold">
          {t('mobile.settings.diagnosticsSection')}
        </h2>
        <span className="text-xs font-medium text-[var(--muted)]">
          {t('mobile.settings.healthyCount', { ok: okCount, total: adapterStates.length })}
        </span>
      </div>

      {sorted.length === 0 ? (
        <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
          {t('mobile.sync.emptyTitle')}
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((st) => {
            const hasError = st.consecutive_failures > 0
            const empty = !hasError && st.last_synced_at !== null && st.item_count === 0
            const statusLabel = hasError
              ? t('mobile.settings.statusError')
              : empty ? t('mobile.sync.emptyChannel') : st.last_success_at
                ? t('mobile.settings.statusOk')
                : t('mobile.settings.statusIdle')
            return (
              <div
                key={st.adapter_id}
                className="gn-mobile-card flex items-start justify-between gap-2 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        hasError
                          ? 'bg-red-600'
                          : st.last_success_at && !empty
                            ? 'bg-emerald-600'
                            : 'bg-[var(--rule-strong)]',
                      )}
                    />
                    <p className="truncate text-sm font-medium text-[var(--ink)]">{st.adapter_id}</p>
                    <span className="text-xs text-[var(--muted)]">{statusLabel}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {t('mobile.channels.itemsCount', { count: st.item_count })}
                    {st.last_synced_at ? ` · ${formatShortClock(st.last_synced_at)}` : ''}
                  </p>
                  {st.last_error ? (
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--vermilion)]">{st.last_error}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={retryingId === st.adapter_id}
                  onClick={() => void handleRetry(st.adapter_id)}
                  className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium disabled:opacity-60"
                >
                  <RefreshCw
                    className={cn('h-3.5 w-3.5', retryingId === st.adapter_id && 'animate-spin')}
                  />
                  <span>{t('mobile.settings.retryChannel')}</span>
                </button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
