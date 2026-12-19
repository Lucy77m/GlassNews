import { memo } from 'react'
import { Bookmark, Headphones } from 'lucide-react'
import type { ProvenanceKind } from '@/contracts/provenance'
import { validatePodcastAudio } from '@/core'
import { cn } from '@/lib/utils'
import type { StartPodcastInput } from '@/mobile/engine'
import type { MobileSourceRow, MobileSettings, MobileTopicRow } from '@/mobile/storage'
import { SpotlightText } from './SpotlightText'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

export function topicProvenanceBadgeKey(kind: ProvenanceKind): Parameters<MobileTranslateFn>[0] | null {
  if (kind === 'primary_clue') return 'mobile.a2.provenance.primaryClue'
  if (kind === 'earliest_observed') return 'mobile.a2.provenance.earliestObserved'
  if (kind === 'secondary_attribution') return 'mobile.a2.provenance.secondaryAttribution'
  if (kind === 'syndicated_reprint') return 'mobile.a2.provenance.syndicatedReprint'
  return null
}

interface MobileTopicSourceCardProps {
  src: MobileSourceRow
  topic: MobileTopicRow
  settings: MobileSettings
  isRead: boolean
  isBookmarked: boolean
  provenanceKind: ProvenanceKind | undefined
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onToggleBookmark: (source: MobileSourceRow, topicId?: string | null) => void
  onPlayPodcast: (input: StartPodcastInput) => void
}

/** Stage A4 W6 — extracted topic source card (provenance badge + podcast play + bookmark). */
export const MobileTopicSourceCard = memo(function MobileTopicSourceCard({
  src,
  topic,
  settings,
  isRead,
  isBookmarked,
  provenanceKind,
  t,
  onOpenReader,
  onToggleBookmark,
  onPlayPodcast,
}: MobileTopicSourceCardProps) {
  const badgeKey = provenanceKind ? topicProvenanceBadgeKey(provenanceKind) : null
  const podcastCheck = src.audio_url
    ? validatePodcastAudio({
        url: src.audio_url,
        mime: src.audio_mime ?? undefined,
        durationSec: src.audio_duration_sec ?? undefined,
      })
    : null

  return (
    <article
      className={cn('gn-mobile-card p-3.5', isRead && 'opacity-70')}
      data-testid="topic-source-item"
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenReader(src.url, src.title, topic.id)}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
            <span className="font-medium text-[var(--ink)]">{src.source_label || src.platform}</span>
            <span>· {formatHonestMobileTime(src, t)}</span>
            {badgeKey ? (
              <span className="rounded-full border border-[var(--rule-strong)] bg-[var(--canvas)] px-2 py-0.5 text-xs text-[var(--ink)]">
                {t(badgeKey)}
              </span>
            ) : null}
          </div>
          <h4 className="mt-1 text-sm font-semibold leading-snug text-[var(--ink)]">
            <SpotlightText text={src.title} keywords={settings.spotlightKeywords} />
          </h4>
          {src.excerpt ? (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
              {src.excerpt}
            </p>
          ) : null}
        </button>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <button
            type="button"
            onClick={() => onToggleBookmark(src, topic.id)}
            className="gn-mobile-touch -mr-1 -mt-1 inline-flex shrink-0 items-center justify-center rounded-full p-2 text-[var(--muted)]"
            aria-label={isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')}
          >
            <Bookmark className={cn('h-4 w-4', isBookmarked && 'fill-current text-[var(--ink)]')} />
          </button>
          {podcastCheck ? (
            <button
              type="button"
              onClick={() =>
                onPlayPodcast({
                  audioUrl: podcastCheck.audioUrl,
                  audioMime: podcastCheck.audioMime,
                  audioDurationSec: podcastCheck.audioDurationSec,
                  title: src.title,
                  articleUrl: src.url,
                  rate: settings.podcastRate,
                })
              }
              className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-2.5 text-xs font-medium text-[var(--ink)]"
              aria-label={t('mobile.a2.audio.playPodcast')}
              data-testid="topic-source-podcast-btn"
            >
              <Headphones className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
})
