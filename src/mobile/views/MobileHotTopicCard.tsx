import { memo } from 'react'
import { Bookmark } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { MobileSettings, MobileSourceRow, MobileTopicRow } from '@/mobile/storage'
import { SpotlightText } from './SpotlightText'
import { SwipeableMobileRow } from './SwipeableMobileRow'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

interface MobileHotTopicCardProps {
  topic: MobileTopicRow
  lead: MobileSourceRow | undefined
  linkedCount: number
  isRead: boolean
  isBookmarked: boolean
  rumorBadge: string | null
  swipeEnabled: boolean
  spotlightKeywords: MobileSettings['spotlightKeywords']
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onToggleBookmark: (source: MobileSourceRow, topicId?: string | null) => void
  onMarkRead?: (source: MobileSourceRow) => void | Promise<void>
  onUnmarkRead?: (itemKey: string) => void | Promise<void>
}

/** Stage A4 W6 — memoized hot-feed row with optional swipe gestures and rumor micro-badge. */
export const MobileHotTopicCard = memo(function MobileHotTopicCard({
  topic,
  lead,
  linkedCount,
  isRead,
  isBookmarked,
  rumorBadge,
  swipeEnabled,
  spotlightKeywords,
  t,
  onOpenTopic,
  onToggleBookmark,
  onMarkRead,
  onUnmarkRead,
}: MobileHotTopicCardProps) {
  return (
    <SwipeableMobileRow
      enabled={swipeEnabled && Boolean(lead)}
      t={t}
      onSwipeLeft={lead && !isRead ? () => onMarkRead?.(lead) : undefined}
      leftMessage={t('mobile.a4.swipe.markRead')}
      onUndoLeft={lead ? () => onUnmarkRead?.(lead.normalized_url) : undefined}
      onSwipeRight={lead ? () => onToggleBookmark(lead, topic.id) : undefined}
      rightMessage={isBookmarked ? t('mobile.a4.swipe.unbookmark') : t('mobile.a4.swipe.bookmark')}
      onUndoRight={lead ? () => onToggleBookmark(lead, topic.id) : undefined}
      testId="hot-swipeable-row"
    >
      <article className={cn('gn-mobile-card p-3.5', isRead && 'opacity-70')}>
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenTopic(topic.id)}
            className="min-w-0 flex-1 text-left"
          >
            <h3 className="gn-mobile-masthead-title text-base font-semibold leading-snug">
              <SpotlightText text={topic.headline} keywords={spotlightKeywords} />
            </h3>
            {topic.neutral_summary ? (
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                {topic.neutral_summary}
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span>{t('mobile.hot.sourceCountBadge', { count: linkedCount })}</span>
              {rumorBadge ? (
                <span
                  className="rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--ink)]"
                  data-testid="topic-rumor-badge"
                >
                  {rumorBadge}
                </span>
              ) : null}
              {lead ? <span>· {formatHonestMobileTime(lead, t)}</span> : null}
            </div>
          </button>
          {lead ? (
            <button
              type="button"
              onClick={() => onToggleBookmark(lead, topic.id)}
              className="gn-mobile-touch -mr-1 -mt-1 inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
              aria-label={isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')}
            >
              <Bookmark className={cn('h-4 w-4', isBookmarked && 'fill-current text-[var(--ink)]')} />
            </button>
          ) : null}
        </div>
      </article>
    </SwipeableMobileRow>
  )
})
