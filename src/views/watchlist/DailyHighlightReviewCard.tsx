import { useCallback, useEffect, useState } from 'react'
import { BellOff, BookOpen, Check, ChevronDown, ChevronRight, Clock, RotateCcw, Highlighter } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { HighlightReviewAction, HighlightReviewItem, HighlightReviewQueueResult } from '@/contracts/r34'
import { useI18n } from '@/i18n/useI18n'
import { getR34Bridge } from '@/platform/r34-bridge'

export function DailyHighlightReviewCard({
  onLocateItem,
  onMutated,
}: {
  onLocateItem: (item: HighlightReviewItem) => void
  onMutated?: () => void
}) {
  const { t } = useI18n()
  const [queue, setQueue] = useState<HighlightReviewQueueResult | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [showMuted, setShowMuted] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async (includeMuted: boolean) => {
    const bridge = getR34Bridge()
    if (!bridge) return
    try {
      const res = await bridge.listHighlightReview({ limit: includeMuted ? 8 : 3, includeMuted })
      setQueue(res)
    } catch {
      // ignore read failure in non-desktop test shells
    }
  }, [])

  useEffect(() => {
    void load(showMuted)
  }, [load, showMuted])

  const act = async (id: string, action: HighlightReviewAction) => {
    const bridge = getR34Bridge()
    if (!bridge || busyId) return
    setBusyId(id)
    try {
      const res = await bridge.actHighlightReview({ id, action })
      if (res.ok) {
        await load(showMuted)
        onMutated?.()
      }
    } finally {
      setBusyId(null)
    }
  }

  if (!queue || (queue.totalActiveCount === 0 && queue.mutedCount === 0)) return null

  return (
    <section
      data-testid="daily-highlight-review-card"
      aria-label={t('r34.review.title')}
      className="gn-review-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <EditorialButton
          type="button"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((v) => !v)}
          variant="link" className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
        >
          {collapsed ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
          <Highlighter size={14} className="text-[var(--accent)]" aria-hidden />
          <span>{t('r34.review.title')}</span>
          {queue.dueCount > 0 && (
            <span className="gn-framing-chip gn-framing-chip-accent tabular-nums">
              {t('r34.review.dueCount', { count: queue.dueCount })}
            </span>
          )}
        </EditorialButton>

        {queue.mutedCount > 0 && (
          <button
            type="button"
            onClick={() => setShowMuted((v) => !v)}
            className="gn-meta cursor-pointer text-[var(--ink-subtle)] hover:text-[var(--ink)]"
          >
            {showMuted
              ? t('r34.review.hideMuted')
              : t('r34.review.showMuted', { count: queue.mutedCount })}
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3 space-y-2.5">
          {queue.items.length === 0 ? (
            <p className="gn-meta text-[var(--ink-muted)]">{t('r34.review.allDone')}</p>
          ) : (
            queue.items.map((item) => {
              const disabled = busyId === item.id
              return (
                <article
                  key={item.id}
                  data-review-highlight-id={item.id}
                  className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] p-3"
                >
                  <div className="gn-meta flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)]">
                    <span className="truncate font-medium text-[var(--ink)]">{item.articleTitle}</span>
                    {item.reviewCount > 0 && (
                      <span className="shrink-0 tabular-nums">
                        {t('r34.review.reviewCount', { count: item.reviewCount })}
                      </span>
                    )}
                  </div>
                  <p className="gn-caption mt-1.5 line-clamp-3 text-[var(--ink)]">“{item.quoteText}”</p>
                  {item.note.trim() && (
                    <p className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">{item.note}</p>
                  )}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {item.reviewMuted ? (
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<RotateCcw size={14} />}
                        disabled={disabled}
                        onClick={() => void act(item.id, 'unmute')}
                      >
                        {t('r34.review.unmute')}
                      </EditorialButton>
                    ) : (
                      <>
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          icon={<Check size={14} />}
                          data-review-action="remembered"
                          disabled={disabled}
                          onClick={() => void act(item.id, 'remembered')}
                        >
                          {t('r34.review.remembered')}
                        </EditorialButton>
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          icon={<Clock size={14} />}
                          data-review-action="snooze_1d"
                          disabled={disabled}
                          onClick={() => void act(item.id, 'snooze_1d')}
                        >
                          {t('r34.review.snooze1d')}
                        </EditorialButton>
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          icon={<BellOff size={14} />}
                          data-review-action="mute"
                          disabled={disabled}
                          onClick={() => void act(item.id, 'mute')}
                        >
                          {t('r34.review.mute')}
                        </EditorialButton>
                      </>
                    )}
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      icon={<BookOpen size={14} />}
                      className="ml-auto"
                      onClick={() => onLocateItem(item)}
                    >
                      {t('r34.review.locate')}
                    </EditorialButton>
                  </div>
                </article>
              )
            })
          )}
        </div>
      )}
    </section>
  )
}
