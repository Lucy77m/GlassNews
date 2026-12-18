import { Download } from 'lucide-react'
import type { OfflinePackProgress } from '@/mobile/engine'
import type { MobileTopicRow } from '@/mobile/storage'
import { SpotlightText } from './SpotlightText'
import { formatShortClock, type MobileTranslateFn } from './time-format'

export interface FrontPageEntry {
  topic: MobileTopicRow
  distinctPlatforms: number
  sourceCount: number
}

interface MobileHotFrontPageProps {
  stories: FrontPageEntry[]
  spotlightKeywords?: readonly string[]
  offlinePackProgress?: OfflinePackProgress | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onRunOfflinePack?: () => void
}

const EMPTY_SPOTLIGHT_KEYWORDS: readonly string[] = []

export function MobileHotFrontPage({
  stories,
  spotlightKeywords = EMPTY_SPOTLIGHT_KEYWORDS,
  offlinePackProgress = null,
  t,
  onOpenTopic,
  onRunOfflinePack,
}: MobileHotFrontPageProps) {
  if (stories.length === 0) return null

  return (
    <section
      className="gn-mobile-card divide-y divide-[var(--rule)] overflow-hidden"
      aria-label={t('mobile.hot.frontPageTitle')}
      data-testid="mobile-front-page"
    >
      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <div className="min-w-0">
          <h2 className="gn-mobile-masthead-title text-sm font-semibold uppercase tracking-wider">
            {t('mobile.hot.frontPageTitle')}
          </h2>
          <span className="text-xs text-[var(--muted)]">
            {formatShortClock(stories[0]?.topic.updated_at)}
          </span>
        </div>
        {onRunOfflinePack ? (
          <button
            type="button"
            disabled={Boolean(offlinePackProgress)}
            onClick={onRunOfflinePack}
            className="gn-mobile-touch inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-60"
            data-testid="mobile-offline-pack-btn"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {offlinePackProgress
                ? t('mobile.a2.hot.offlinePackRunning', {
                    completed: offlinePackProgress.completed,
                    total: offlinePackProgress.total,
                  })
                : t('mobile.a2.hot.offlinePackBtn')}
            </span>
          </button>
        ) : null}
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
              <SpotlightText text={topic.headline} keywords={spotlightKeywords} />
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
