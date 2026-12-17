import type { MobileTopicRow } from '@/mobile/storage'
import { formatShortClock, type MobileTranslateFn } from './time-format'

export interface FrontPageEntry {
  topic: MobileTopicRow
  distinctPlatforms: number
  sourceCount: number
}

interface MobileHotFrontPageProps {
  stories: FrontPageEntry[]
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
}

export function MobileHotFrontPage({
  stories,
  t,
  onOpenTopic,
}: MobileHotFrontPageProps) {
  if (stories.length === 0) return null

  return (
    <section
      className="gn-mobile-card divide-y divide-[var(--rule)] overflow-hidden"
      aria-label={t('mobile.hot.frontPageTitle')}
      data-testid="mobile-front-page"
    >
      <div className="flex items-center justify-between px-4 py-2.5">
        <h2 className="gn-mobile-masthead-title text-sm font-semibold uppercase tracking-wider">
          {t('mobile.hot.frontPageTitle')}
        </h2>
        <span className="text-xs text-[var(--muted)]">
          {formatShortClock(stories[0]?.topic.updated_at)}
        </span>
      </div>
      {stories.map(({ topic, distinctPlatforms }, idx) => (
        <button
          key={topic.id}
          type="button"
          onClick={() => onOpenTopic(topic.id)}
          className="gn-mobile-touch flex w-full items-start gap-3 px-4 py-3 text-left"
        >
          <span className="gn-mobile-masthead-title shrink-0 text-lg font-bold text-[var(--muted)]">
            {`0${idx + 1}`}
          </span>
          <div className="min-w-0 flex-1">
            <p className="gn-mobile-masthead-title text-base font-semibold leading-snug">
              {topic.headline}
            </p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {t('mobile.hot.sourcesCount', { count: distinctPlatforms })} ·{' '}
              {Math.round(topic.heat_index)}
            </p>
          </div>
        </button>
      ))}
    </section>
  )
}
