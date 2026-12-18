import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, FolderPlus, Pin, Radio, Scale } from 'lucide-react'
import type { ReportDifference } from '@/contracts/front-page'
import { computeTopicProvenanceRecords } from '@/core'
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
import { MobileAddToDossierSheet } from './MobileAddToDossierSheet'
import { MobileCommentsPanel } from './MobileCommentsPanel'
import { MobileTopicInsights } from './MobileTopicInsights'
import { MobileTopicSourceCard } from './MobileTopicSourceCard'
import { SpotlightText } from './SpotlightText'
import type { MobileTranslateFn } from './time-format'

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

  const handleRunDebate = async () => {
    if (!repo || !topic || debateBusy) return
    setDebateBusy(true)
    try {
      const res = await runMobileTopicDebateCardByok(repo, topic.id)
      if (res.ok && res.card) setDebateCard(res.card)
      else onShowToast(res.errorMessage ?? t('mobile.a3.debate.failed'))
    } finally {
      setDebateBusy(false)
    }
  }

  const provenanceMap = useMemo(() => {
    if (!topic || linkedSources.length === 0) {
      return new Map<string, ReturnType<typeof computeTopicProvenanceRecords>[number]>()
    }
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
      if (prov?.isReprint) reprints.push(src)
      else primary.push(src)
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
  const renderSourceCard = (src: MobileSourceRow) => (
    <MobileTopicSourceCard
      key={src.id}
      src={src}
      topic={topic}
      settings={settings}
      isRead={readKeys.has(src.normalized_url)}
      isBookmarked={bookmarkedUrls.has(src.normalized_url)}
      provenanceKind={provenanceMap.get(src.id)?.provenanceKind}
      t={t}
      onOpenReader={onOpenReader}
      onToggleBookmark={onToggleBookmark}
      onPlayPodcast={onPlayPodcast}
    />
  )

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
            onClick={() => setDossierSheetOpen(true)}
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
            <span>{debateBusy ? t('mobile.a3.debate.running') : t('mobile.a3.debate.run')}</span>
          </button>
        </div>
      </article>

      <MobileTopicInsights
        debateCard={debateCard}
        differences={differences}
        coverageLens={coverageLens}
        topicId={topic.id}
        t={t}
        onOpenReader={onOpenReader}
      />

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
