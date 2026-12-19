import { useState } from 'react'
import { CheckCheck, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { syncSingleChannel } from '@/mobile/engine'
import type { MobileRepository, MobileSourceRow } from '@/mobile/storage'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

interface MobileChannelFeedViewProps {
  repo: MobileRepository | null
  channelId: string
  title: string
  sources: MobileSourceRow[]
  readKeys: Set<string>
  t: MobileTranslateFn
  onSynced: () => Promise<void>
  onMarkAllRead: (items: MobileSourceRow[]) => Promise<void>
  onOpenReader: (url: string, title: string) => void
  onShowToast: (msg: string) => void
}

export function MobileChannelFeedView({
  repo,
  channelId,
  title,
  sources,
  readKeys,
  t,
  onSynced,
  onMarkAllRead,
  onOpenReader,
  onShowToast,
}: MobileChannelFeedViewProps) {
  const [refreshing, setRefreshing] = useState(false)

  const handleSyncChannel = async () => {
    if (!repo || refreshing) return
    setRefreshing(true)
    try {
      const res = await syncSingleChannel(repo, channelId)
      await onSynced()
      if (!res.ok) {
        onShowToast(t('mobile.sync.partialError', { failed: 1 }))
      } else {
        onShowToast(t('mobile.channels.itemsCount', { count: res.itemCount }))
      }
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <section className="space-y-3" aria-label={title}>
      <div className="gn-mobile-card flex items-center justify-between gap-2 p-3.5">
        <div className="min-w-0">
          <h2 className="gn-mobile-masthead-title truncate text-lg font-semibold">{title}</h2>
          <p className="text-xs text-[var(--muted)]">
            {t('mobile.channels.itemsCount', { count: sources.length })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {sources.length > 0 ? (
            <button
              type="button"
              onClick={() => void onMarkAllRead(sources)}
              className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>{t('mobile.channels.markAllRead')}</span>
            </button>
          ) : null}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleSyncChannel()}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-60"
            aria-label={t('mobile.sync.refresh')}
          >
            <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
          </button>
        </div>
      </div>

      {sources.length === 0 ? (
        <div className="gn-mobile-card p-6 text-center">
          <p className="text-sm text-[var(--muted)]">{t('mobile.sync.emptyTitle')}</p>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleSyncChannel()}
            className="gn-mobile-touch mt-3 rounded-full border border-[var(--rule-strong)] px-4 text-xs font-medium"
          >
            {t('mobile.sync.refresh')}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {sources.map((src) => {
            const isRead = readKeys.has(src.normalized_url)
            return (
              <article key={src.id} className={cn('gn-mobile-card p-3.5', isRead && 'opacity-70')}>
                <button
                  type="button"
                  onClick={() => onOpenReader(src.url, src.title)}
                  className="w-full text-left"
                >
                  <p className="text-xs text-[var(--muted)]">{formatHonestMobileTime(src, t)}</p>
                  <h3 className="mt-1 text-sm font-semibold leading-snug text-[var(--ink)]">
                    {src.title}
                  </h3>
                  {src.excerpt ? (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                      {src.excerpt}
                    </p>
                  ) : null}
                </button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
