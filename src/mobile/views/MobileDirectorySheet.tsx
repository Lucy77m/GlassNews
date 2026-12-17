import { useMemo, useState } from 'react'
import { Check, Plus, Search } from 'lucide-react'
import {
  SOURCE_DIRECTORY,
  normalizeArticleUrl,
  sha256Hex,
  type SourceDirectoryEntry,
} from '@/core'
import { cn } from '@/lib/utils'
import type { MobileFeedRow } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

interface MobileDirectorySheetProps {
  feeds: MobileFeedRow[]
  t: MobileTranslateFn
  onSubscribeEntry: (feed: MobileFeedRow) => Promise<void>
}

export function MobileDirectorySheet({
  feeds,
  t,
  onSubscribeEntry,
}: MobileDirectorySheetProps) {
  const [query, setQuery] = useState('')
  const [tierFilter, setTierFilter] = useState<'all' | 'cn-direct' | 'global'>('all')
  const [busyId, setBusyId] = useState<string | null>(null)

  const subscribedUrls = useMemo(
    () => new Set(feeds.map((f) => normalizeArticleUrl(f.url))),
    [feeds],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return SOURCE_DIRECTORY.filter((entry) => {
      if (tierFilter !== 'all' && entry.networkTier !== tierFilter) return false
      if (!q) return true
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.url.toLowerCase().includes(q)
      )
    })
  }, [query, tierFilter])

  const handleSubscribe = async (entry: SourceDirectoryEntry) => {
    setBusyId(entry.id)
    try {
      const normalized = normalizeArticleUrl(entry.url)
      await onSubscribeEntry({
        id: `feed-${sha256Hex(normalized).slice(0, 16)}`,
        url: entry.url,
        title: entry.label,
        category: entry.category,
        enabled: 1,
        last_synced_at: null,
        last_error: null,
        created_at: new Date().toISOString(),
      })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="space-y-3" aria-label={t('mobile.channels.directory')}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('mobile.channels.directorySearch')}
          className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
        />
      </div>

      <div className="flex gap-1.5">
        {(
          [
            { id: 'all', label: t('mobile.channels.directoryAll') },
            { id: 'cn-direct', label: t('mobile.mode.cnDirect') },
            { id: 'global', label: t('mobile.mode.global') },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTierFilter(tab.id)}
            className={cn(
              'gn-mobile-touch rounded-full border px-3.5 text-xs font-medium',
              tierFilter === tab.id
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink)]',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-[var(--muted)]">
        {t('mobile.channels.itemsCount', { count: filtered.length })}
      </p>

      <div className="space-y-2">
        {filtered.map((entry) => {
          const isSubscribed = subscribedUrls.has(normalizeArticleUrl(entry.url))
          return (
            <div
              key={entry.id}
              className="gn-mobile-card flex items-start justify-between gap-3 p-3.5"
              data-testid="directory-entry"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-semibold text-[var(--ink)]">{entry.label}</p>
                  <span className="rounded-full border border-[var(--rule)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                    {entry.networkTier === 'cn-direct'
                      ? t('mobile.channels.packCnReady')
                      : t('mobile.channels.packGlobalOnly')}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{entry.description}</p>
                {entry.capabilities.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {entry.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="rounded border border-[var(--rule)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--muted)]"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                disabled={isSubscribed || busyId === entry.id}
                onClick={() => void handleSubscribe(entry)}
                className={cn(
                  'gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-full border px-3.5 text-xs font-medium',
                  isSubscribed
                    ? 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--muted)]'
                    : 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]',
                )}
              >
                {isSubscribed ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>
                  {isSubscribed
                    ? t('mobile.channels.subscribed')
                    : t('mobile.channels.subscribe')}
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
