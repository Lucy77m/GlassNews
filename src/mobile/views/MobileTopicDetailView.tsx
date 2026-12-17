import { Bookmark, Pin, Radio } from 'lucide-react'
import { cn } from '@/lib/utils'
import type {
  MobileBookmarkRow,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

interface MobileTopicDetailViewProps {
  topic: MobileTopicRow | null
  linkedSources: MobileSourceRow[]
  tracking: MobileTopicTrackingRow | null
  bookmarks: MobileBookmarkRow[]
  readKeys: Set<string>
  t: MobileTranslateFn
  onToggleTracking: (topic: MobileTopicRow) => void
  onTogglePin: (topicId: string) => void
  onToggleBookmark: (source: MobileSourceRow, topicId?: string | null) => void
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
}

export function MobileTopicDetailView({
  topic,
  linkedSources,
  tracking,
  bookmarks,
  readKeys,
  t,
  onToggleTracking,
  onTogglePin,
  onToggleBookmark,
  onOpenReader,
}: MobileTopicDetailViewProps) {
  if (!topic) {
    return (
      <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
        {t('mobile.hot.searchEmpty')}
      </div>
    )
  }

  const bookmarkedUrls = new Set(bookmarks.map((b) => b.normalized_url))

  return (
    <section className="space-y-4" aria-label={t('mobile.topic.detailTitle')}>
      <article className="gn-mobile-card space-y-3 p-4">
        <h2 className="gn-mobile-masthead-title text-xl font-semibold leading-snug">
          {topic.headline}
        </h2>
        {topic.neutral_summary ? (
          <p className="text-sm leading-relaxed text-[var(--muted)]">{topic.neutral_summary}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onToggleTracking(topic)}
            className={cn(
              'gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border px-4 text-xs font-medium',
              tracking
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule-strong)] bg-[var(--sheet)] text-[var(--ink)]',
            )}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>{tracking ? t('mobile.topic.tracking') : t('mobile.topic.track')}</span>
          </button>

          {tracking ? (
            <button
              type="button"
              onClick={() => onTogglePin(topic.id)}
              className={cn(
                'gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border px-4 text-xs font-medium',
                tracking.pinned === 1
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule-strong)] bg-[var(--sheet)] text-[var(--ink)]',
              )}
            >
              <Pin className="h-3.5 w-3.5" />
              <span>
                {tracking.pinned === 1 ? t('mobile.topic.unpin') : t('mobile.topic.pin')}
              </span>
            </button>
          ) : null}
        </div>
      </article>

      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          {t('mobile.topic.allSources', { count: linkedSources.length })}
        </h3>
        {linkedSources.map((src) => {
          const isRead = readKeys.has(src.normalized_url)
          const isBookmarked = bookmarkedUrls.has(src.normalized_url)
          return (
            <article
              key={src.id}
              className={cn('gn-mobile-card p-3.5', isRead && 'opacity-70')}
              data-testid="topic-source-item"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onOpenReader(src.url, src.title, topic.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                    <span className="font-medium text-[var(--ink)]">
                      {src.source_label || src.platform}
                    </span>
                    <span>· {formatHonestMobileTime(src, t)}</span>
                  </div>
                  <h4 className="mt-1 text-sm font-semibold leading-snug text-[var(--ink)]">
                    {src.title}
                  </h4>
                  {src.excerpt ? (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                      {src.excerpt}
                    </p>
                  ) : null}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleBookmark(src, topic.id)}
                  className="gn-mobile-touch -mr-1 -mt-1 inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
                  aria-label={
                    isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')
                  }
                >
                  <Bookmark
                    className={cn('h-4 w-4', isBookmarked && 'fill-current text-[var(--ink)]')}
                  />
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
