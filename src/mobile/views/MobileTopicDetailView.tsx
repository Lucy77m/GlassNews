import { useEffect, useMemo, useState } from 'react'
import { Bookmark, ChevronDown, ChevronUp, FolderPlus, Headphones, Pin, Radio, Scale } from 'lucide-react'
import type { ProvenanceKind } from '@/contracts/provenance'
import type { CoverageLensDimension } from '@/contracts/r20'
import type { ReportDifference } from '@/contracts/front-page'
import { computeTopicProvenanceRecords, validatePodcastAudio } from '@/core'
import { computeCoverageLens } from '@/lib/coverage-lens'
import { cn } from '@/lib/utils'
import {
  getMobileTopicDifferences,
  runMobileTopicDebateCardByok,
  type MobileTopicDebateCard,
  type StartPodcastInput,
} from '@/mobile/engine'
import type {
  MobileBookmarkRow,
  MobileRepository,
  MobileSettings,
  MobileSourceRow,
  MobileTopicRow,
  MobileTopicTrackingRow,
} from '@/mobile/storage'
import { MobileCommentsPanel } from './MobileCommentsPanel'
import { MobileAddToDossierSheet } from './MobileAddToDossierSheet'
import { SpotlightText } from './SpotlightText'
import { formatHonestMobileTime, type MobileTranslateFn } from './time-format'

const DIMENSION_KEY_MAP: Record<CoverageLensDimension, Parameters<MobileTranslateFn>[0]> = {
  primary: 'mobile.a2.coverage.dimPrimary',
  cn_mainstream: 'mobile.a2.coverage.dimCnMainstream',
  cn_social: 'mobile.a2.coverage.dimCnSocial',
  tech_dev: 'mobile.a2.coverage.dimTechDev',
  global_media: 'mobile.a2.coverage.dimGlobalMedia',
}

function provenanceBadgeKey(kind: ProvenanceKind): Parameters<MobileTranslateFn>[0] | null {
  if (kind === 'primary_clue') return 'mobile.a2.provenance.primaryClue'
  if (kind === 'earliest_observed') return 'mobile.a2.provenance.earliestObserved'
  if (kind === 'secondary_attribution') return 'mobile.a2.provenance.secondaryAttribution'
  if (kind === 'syndicated_reprint') return 'mobile.a2.provenance.syndicatedReprint'
  return null
}

interface MobileTopicDetailViewProps {
  repo: MobileRepository | null
  settings: MobileSettings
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
  onPlayPodcast: (input: StartPodcastInput) => void
  onShowToast: (msg: string) => void
}

export function MobileTopicDetailView({
  repo,
  settings,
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
  onPlayPodcast,
  onShowToast,
}: MobileTopicDetailViewProps) {
  const [showReprints, setShowReprints] = useState(false)
  const [differences, setDifferences] = useState<ReportDifference[]>([])
  const [debateCard, setDebateCard] = useState<MobileTopicDebateCard | null>(null)
  const [debateBusy, setDebateBusy] = useState(false)
  const [dossierSheetOpen, setDossierSheetOpen] = useState(false)

  useEffect(() => {
    if (!repo || !topic) return
    let active = true
    void getMobileTopicDifferences(repo, topic.id).then((rows) => {
      if (active) setDifferences(rows.slice(0, 5))
    })
    return () => {
      active = false
    }
  }, [repo, topic])

  const handleAddToDossier = () => {
    if (!repo || !topic) return
    setDossierSheetOpen(true)
  }

  const handleRunDebate = async () => {
    if (!repo || !topic || debateBusy) return
    setDebateBusy(true)
    try {
      const res = await runMobileTopicDebateCardByok(repo, topic.id)
      if (res.ok && res.card) {
        setDebateCard(res.card)
      } else {
        onShowToast(res.errorMessage ?? t('mobile.a3.debate.failed'))
      }
    } finally {
      setDebateBusy(false)
    }
  }

  const provenanceMap = useMemo(() => {
    if (!topic || linkedSources.length === 0) return new Map<string, ReturnType<typeof computeTopicProvenanceRecords>[number]>()
    const records = computeTopicProvenanceRecords(
      topic.id,
      linkedSources.map((s) => ({
        id: s.id,
        url: s.url,
        platform: s.platform,
        title: s.title,
        excerpt: s.excerpt,
        publishedAt: s.published_at ?? undefined,
        sourceUpdatedAt: s.source_updated_at ?? undefined,
        capturedAt: s.captured_at,
        timeBasis:
          s.time_basis === 'published'
            ? 'source-published'
            : s.time_basis === 'source_updated'
              ? 'source-updated'
              : 'unknown',
      })),
    )
    return new Map(records.map((r) => [r.sourceId, r]))
  }, [topic, linkedSources])

  const coverageLens = useMemo(() => {
    if (!topic || linkedSources.length === 0) return null
    return computeCoverageLens({
      topicId: topic.id,
      sources: linkedSources.map((s) => {
        const prov = provenanceMap.get(s.id)
        return {
          id: s.id,
          platform: s.platform,
          sourceLabel: s.source_label,
          url: s.url,
          region: s.region,
          title: s.title,
          excerpt: s.excerpt,
          provenanceKind: prov?.provenanceKind,
          isReprint: prov?.isReprint,
        }
      }),
    })
  }, [topic, linkedSources, provenanceMap])

  const { primarySources, reprintSources } = useMemo(() => {
    const primary: MobileSourceRow[] = []
    const reprints: MobileSourceRow[] = []
    for (const src of linkedSources) {
      const prov = provenanceMap.get(src.id)
      if (prov?.isReprint) {
        reprints.push(src)
      } else {
        primary.push(src)
      }
    }
    return { primarySources: primary, reprintSources: reprints }
  }, [linkedSources, provenanceMap])

  if (!topic) {
    return (
      <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
        {t('mobile.hot.searchEmpty')}
      </div>
    )
  }

  const bookmarkedUrls = new Set(bookmarks.map((b) => b.normalized_url))

  const renderSourceCard = (src: MobileSourceRow) => {
    const isRead = readKeys.has(src.normalized_url)
    const isBookmarked = bookmarkedUrls.has(src.normalized_url)
    const prov = provenanceMap.get(src.id)
    const badgeKey = prov ? provenanceBadgeKey(prov.provenanceKind) : null
    const podcastCheck = src.audio_url
      ? validatePodcastAudio({
          url: src.audio_url,
          mime: src.audio_mime ?? undefined,
          durationSec: src.audio_duration_sec ?? undefined,
        })
      : null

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
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
              <span className="font-medium text-[var(--ink)]">
                {src.source_label || src.platform}
              </span>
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
  }

  return (
    <section className="space-y-4" aria-label={t('mobile.topic.detailTitle')}>
      <article className="gn-mobile-card space-y-3 p-4">
        <h2 className="gn-mobile-masthead-title text-xl font-semibold leading-snug">
          <SpotlightText text={topic.headline} keywords={settings.spotlightKeywords} />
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
              <span>{tracking.pinned === 1 ? t('mobile.topic.unpin') : t('mobile.topic.pin')}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void handleAddToDossier()}
            className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-4 text-xs font-medium text-[var(--ink)]"
            data-testid="topic-add-to-dossier"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t('mobile.a3.dossier.add')}</span>
          </button>

          <button
            type="button"
            disabled={debateBusy}
            onClick={() => void handleRunDebate()}
            className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--rule-strong)] bg-[var(--sheet)] px-4 text-xs font-medium text-[var(--ink)] disabled:opacity-60"
            data-testid="topic-debate-card"
          >
            <Scale className="h-3.5 w-3.5" />
            <span>
              {debateBusy ? t('mobile.a3.debate.running') : t('mobile.a3.debate.run')}
            </span>
          </button>
        </div>
      </article>

      {debateCard ? (
        <section className="gn-mobile-card space-y-2.5 p-3.5" data-testid="topic-debate-card-result">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a3.debate.title')}
          </h3>
          {debateCard.consensus.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.consensus')}</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                {debateCard.consensus.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {debateCard.coreDivergences.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.divergences')}</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-xs">
                {debateCard.coreDivergences.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {debateCard.branches72h.length > 0 ? (
            <div>
              <p className="text-xs font-semibold">{t('mobile.a3.debate.branches')}</p>
              <ul className="mt-1 space-y-1 text-xs">
                {debateCard.branches72h.map((branch) => (
                  <li key={branch.title} className="rounded-md bg-[var(--canvas)] p-2">
                    <p className="font-medium">{branch.title}</p>
                    <p className="text-[var(--muted)]">
                      {t('mobile.a3.debate.probability', { range: branch.probabilityRange })} ·{' '}
                      {branch.triggerSignal}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {debateCard.citedSourceIds.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a3.debate.cited')}: {debateCard.citedSourceIds.length}
            </p>
          ) : null}
        </section>
      ) : null}

      {differences.length > 0 ? (
        <section className="gn-mobile-card space-y-2 p-3.5" data-testid="topic-differences">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a3.diff.title')}
          </h3>
          <ul className="space-y-2">
            {differences.map((diff) => (
              <li key={diff.id} className="rounded-md bg-[var(--canvas)] p-2 text-xs">
                <p className="font-medium">{diff.key}</p>
                <p className="mt-1 text-[var(--muted)]">
                  {t('mobile.a3.diff.before')}: {diff.before.excerpt.slice(0, 120)}
                </p>
                <p className="text-[var(--muted)]">
                  {t('mobile.a3.diff.after')}: {diff.after.excerpt.slice(0, 120)}
                </p>
          <button
            type="button"
            onClick={() => onOpenReader(diff.after.url, diff.key, topic.id)}
            className="gn-mobile-touch mt-1 inline-block text-xs underline"
          >
            {t('mobile.a3.diff.viewSource')}
          </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {coverageLens ? (
        <section
          className="gn-mobile-card space-y-2.5 p-3.5"
          aria-label={t('mobile.a2.coverage.title')}
          data-testid="mobile-coverage-lens"
        >
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('mobile.a2.coverage.title')}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {coverageLens.buckets.map((bucket) => (
              <span
                key={bucket.dimension}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs',
                  bucket.count > 0
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)] font-medium'
                    : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--muted)]',
                )}
              >
                <span>{t(DIMENSION_KEY_MAP[bucket.dimension])}</span>
                <span>{bucket.count}</span>
              </span>
            ))}
          </div>
          {coverageLens.missingDimensions.length > 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a2.coverage.missing', {
                dims: coverageLens.missingDimensions
                  .map((dim) => t(DIMENSION_KEY_MAP[dim]))
                  .join(' · '),
              })}
            </p>
          ) : null}
          <p className="text-xs text-[var(--muted)]">{t('mobile.a2.coverage.note')}</p>
        </section>
      ) : null}

      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
          {t('mobile.topic.allSources', { count: linkedSources.length })}
        </h3>
        {primarySources.map(renderSourceCard)}

        {reprintSources.length > 0 ? (
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={() => setShowReprints((prev) => !prev)}
              className="gn-mobile-touch flex w-full items-center justify-between rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] px-3.5 text-xs font-medium text-[var(--ink)]"
              data-testid="topic-reprints-toggle"
            >
              <span>
                {showReprints
                  ? t('mobile.a2.provenance.collapseHide')
                  : t('mobile.a2.provenance.collapsedToggle', { count: reprintSources.length })}
              </span>
              {showReprints ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showReprints ? reprintSources.map(renderSourceCard) : null}
          </div>
        ) : null}
      </div>

      <MobileCommentsPanel
        key={`topic:${topic.id}`}
        repo={repo}
        scope="topic"
        topicId={topic.id}
        targetLang={settings.defaultTranslationTarget}
        t={t}
        onShowToast={onShowToast}
      />

      <MobileAddToDossierSheet
        repo={repo}
        open={dossierSheetOpen}
        item={{
          itemKind: 'topic',
          entityId: topic.id,
          title: topic.headline,
          excerpt: topic.neutral_summary,
        }}
        t={t}
        onClose={() => setDossierSheetOpen(false)}
        onAdded={() => onShowToast(t('mobile.a3.dossier.added'))}
        onShowToast={onShowToast}
      />
    </section>
  )
}
