import { StateLine } from '@/components/common/PaneState'
import { Badge } from '@/components/common/Badge'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { ReportDifference, FrontPageEntry, FrontPageOverview, FrontPageQuery, FrontPageLifecycleFilter, FrontPageRegionFilter } from '@/contracts/front-page'
import type { TopicCategory } from '@/contracts/glassnews'
import type { PersonalTrack } from '@/contracts/progress'
import { flushSettings } from '@/settings/store'
import { getPlatformAdapter } from '@/platform'
import { frontPageFilterLabels, frontPageRequest } from './front-page-filter-labels'
import { useI18n } from '@/i18n/useI18n'
import { startFrontPageListening } from '@/lib/audio-queues'
import { getFrontPageBridge } from '@/platform/front-page-bridge'
import { getProgressBridge } from '@/platform/progress-bridge'
import { acknowledgeWithUndo, useAcknowledgedProgress, withoutAcknowledged } from '@/lib/progress-acknowledge'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { frontPageDeck } from './front-page-deck'

type Props = {
  settings: DesktopSettingsV1
  category?: TopicCategory
  track?: PersonalTrack
  customScope?: FrontPageQuery['customScope']
  lifecycleFilter?: FrontPageLifecycleFilter
  regionFilter?: FrontPageRegionFilter
  unreadOnly?: boolean
  subfilter?: string
  includeBroadAi?: boolean
  readTopicIds?: string[]
  onClearFilters?: () => void
  revision?: number
  refreshToken?: number
  scrollRef?: RefObject<HTMLDivElement | null>
  /** The stored summary of a loaded topic. Without one the lead story shows none. */
  summaryOf?: (topicId: string) => string | undefined
  onContentShown?: () => void
  onOpenTopic: (topicId: string) => void
  onOpenDifference: (topicId: string, difference: ReportDifference) => void
  onToast?: ToastFn
}

function differenceKindKey(kind: ReportDifference['kind']): 'pulse.r17.diffNumber' | 'pulse.r17.diffDate' | 'pulse.r17.diffStatus' {
  return kind === 'number' ? 'pulse.r17.diffNumber' : kind === 'date' ? 'pulse.r17.diffDate' : 'pulse.r17.diffStatus'
}

export function FrontPageOverview({
  settings, category, track, customScope, lifecycleFilter = 'all', regionFilter = 'all', unreadOnly = false,
  subfilter = 'all', includeBroadAi = false, readTopicIds, onClearFilters,
  revision, refreshToken, scrollRef, summaryOf, onContentShown, onOpenTopic, onOpenDifference, onToast,
}: Props) {
  const { t, locale } = useI18n()
  const bridge = getFrontPageBridge()
  const progress = getProgressBridge()
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), [locale])
  const [response, setResponse] = useState<{ key: string; overview: FrontPageOverview }>()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  const requestRef = useRef(0)
  const internalScrollRef = useRef<HTMLDivElement | null>(null)
  const bodyScrollRef = scrollRef ?? internalScrollRef
  const personalCuration = getPlatformAdapter().desktop?.platform === 'win32'
  const currentCustomScope = personalCuration ? customScope : undefined
  const { networkMode, mutedKeywords, boostKeywords, mutedSources, demotedSources } = settings.sources
  const { categoryExclusions, hiddenTopicIds } = settings.reading
  const automation = settings.automation
  const curationKey = useMemo(() => personalCuration ? JSON.stringify({
    mutedSources, demotedSources, mutedKeywords, boostKeywords, categoryExclusions, hiddenTopicIds, customScope: currentCustomScope,
  }) : '', [personalCuration, mutedSources, demotedSources, mutedKeywords, boostKeywords, categoryExclusions, hiddenTopicIds, currentCustomScope])
  const loaded = response?.key === curationKey ? response.overview : undefined
  const acknowledged = useAcknowledgedProgress()
  const overview = useMemo(() => {
    return loaded && {
      ...loaded, headlines: withoutAcknowledged(loaded.headlines, acknowledged), changes: withoutAcknowledged(loaded.changes, acknowledged),
    }
  }, [loaded, acknowledged])
  const contentShown = Boolean(loaded)
  const reportContent = useEffectEvent(() => onContentShown?.())
  useLayoutEffect(() => { if (contentShown) reportContent() }, [contentShown])
  const readIdsKey = (readTopicIds ?? []).join('\n')

  useEffect(() => {
    if (!bridge) return
    let active = true
    const requestId = ++requestRef.current
    const current = () => active && requestRef.current === requestId
    setLoading(true)
    setFailed(false)
    // The main process reads saved settings; the live list already reflects this edit.
    // Wait for the real write (including immediate Undo) before fetching this edition.
    void (personalCuration ? flushSettings() : Promise.resolve()).then(() => {
      if (!current()) return
      const query = frontPageRequest({ category, track, lifecycleFilter, regionFilter, unreadOnly, subfilter, includeBroadAi, customScope: currentCustomScope }, readIdsKey)
      return bridge.getFrontPageOverview(query)
    }).then((overview) => {
      if (current() && overview) setResponse({ key: curationKey, overview })
    }).catch(() => {
      if (current()) setFailed(true)
    }).finally(() => {
      if (current()) setLoading(false)
    })
    return () => { active = false }
  }, [bridge, category, track, revision, refreshToken, acknowledged.revision, tick, networkMode, automation, lifecycleFilter, regionFilter,
    unreadOnly, subfilter, includeBroadAi, readIdsKey, curationKey, personalCuration, currentCustomScope, mutedKeywords])

  const refresh = useCallback(() => setTick((value) => value + 1), [])

  if (!bridge) return null

  const dateLabel = (value: string) => Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : value
  const reasonLabel = (entry: FrontPageEntry) => entry.reasons.slice(0, 2).map((reason) => {
    switch (reason.kind) {
      case 'platforms': return t('pulse.r17.reasonPlatforms', { count: reason.count ?? 0 })
      case 'topRank': return t('pulse.r17.reasonTopRank', { rank: reason.rank ?? 0 })
      case 'rankRise': return t('pulse.r17.reasonRankRise', { delta: reason.delta ?? 0 })
      case 'newEvent': return t('pulse.r17.reasonNewEvent')
      case 'numberChange': return t('pulse.r17.reasonNumberChange')
      case 'dateChange': return t('pulse.r17.reasonDateChange')
      case 'statusChange': return t('pulse.r17.reasonStatusChange')
      default: return t('pulse.r17.reasonUpdated')
    }
  }).join(' · ')

  const openEntry = (entry: FrontPageEntry) => {
    if (entry.kind === 'change' && entry.difference) onOpenDifference(entry.topicId, entry.difference)
    else onOpenTopic(entry.topicId)
  }

  const renderEntryText = (entry: FrontPageEntry, lead: boolean) => {
    const deck = lead ? frontPageDeck(entry.headline, summaryOf?.(entry.topicId)) : null
    return <>
      <EditorialButton type="button" onClick={() => openEntry(entry)}
        variant="link" className={'font-editorial block w-full break-words text-start text-[var(--ink)] hover:underline ' +
 (lead ? 'gn-headline font-semibold' : 'gn-lead font-medium')}>
        {entry.headline}
      </EditorialButton>
      {deck && <p data-front-page-deck="" className="gn-lead mt-2 line-clamp-3 break-words text-[var(--ink-muted)]">{deck}</p>}
      {entry.kind === 'change' && entry.difference && (
        <p className="gn-meta mt-1 break-words text-[var(--ink)]">
          {t(differenceKindKey(entry.difference.kind))}{' · '}
          {t('pulse.r17.changeLine', { before: entry.difference.before.value, after: entry.difference.after.value })}
        </p>
      )}
      <p className={'gn-meta text-[var(--ink-muted)] ' + (lead ? 'mt-2' : 'mt-1')}>
        {reasonLabel(entry)}{' · '}{dateLabel(entry.latestObservedAt)}
      </p>
    </>
  }

  const renderEntry = (entry: FrontPageEntry, index: number) => {
    const lead = entry.kind === 'headline' && index === 0
    return (
      <li className={'border-t border-[var(--rule)] ' + (lead ? 'py-4' : 'py-3')} key={`${entry.kind}:${entry.topicId}`} data-front-page-lead={lead || undefined}>
        <div className="flex items-start gap-3">
          <span className={'gn-meta w-6 shrink-0 tabular-nums text-[var(--ink-muted)] ' + (lead ? 'pt-2' : 'pt-1')}>{String(index + 1).padStart(2, '0')}</span>
          <div className={'min-w-0 flex-1 ' + (lead ? '' : 'flex items-start gap-3')}>
            <div className="min-w-0 flex-1">{renderEntryText(entry, lead)}</div>
            <div className={'flex shrink-0 items-center gap-1 ' + (lead ? 'mt-2 -ml-2' : '')}>
              <AddToDossierButton itemKind="topic" entityId={entry.topicId} title={entry.headline} compact />
              {entry.kind === 'change' && (
                <EditorialButton size="sm" variant="ghost" onClick={() => openEntry(entry)}>{t('pulse.r17.open')}</EditorialButton>
              )}
              <EditorialButton size="sm" variant="ghost" disabled={!progress}
                onClick={() => { if (progress) acknowledgeWithUndo(progress, [entry]) }}>{t('pulse.r17.ack')}</EditorialButton>
            </div>
          </div>
        </div>
      </li>
    )
  }

  const showEmpty = Boolean(overview && !overview.headlines.length && !overview.changes.length)
  const showLoading = loading && !overview
  const activeFilterLabels = frontPageFilterLabels(t, { category, lifecycleFilter, regionFilter, unreadOnly, subfilter, includeBroadAi })
  const failureReasons = overview?.coverage.failureReasons ?? []

  const renderFrontPageContent = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={bodyScrollRef} data-front-page-scroll
      className="min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10"
      aria-busy={loading} aria-label={t('pulse.r17.headlines')}>
      <div className="mx-auto max-w-[760px]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.r17.headlines')}</h2>
          <div className="flex shrink-0 items-center gap-1">
            <EditorialButton
              size="sm"
              variant="ghost"
              disabled={!overview || overview.headlines.length + overview.changes.length === 0}
              onClick={() => {
                if (!overview) return
                const started = startFrontPageListening([...overview.headlines, ...overview.changes], t('r20.audio.queueFrontPage'))
                if (!started) onToast?.(t('r20.audio.noSegments'), 'warning')
              }}
            >{t('r20.audio.listenFrontPage')}</EditorialButton>
            <EditorialButton size="sm" variant="ghost" onClick={refresh}>{t('pulse.r17.refresh')}</EditorialButton>
          </div>
        </div>

        {activeFilterLabels.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" data-front-page-filters="">
            {activeFilterLabels.map((label) => (
              <Badge
                key={label}
                className="border-[var(--rule)] bg-[var(--surface-tint)] px-2 text-[var(--ink-muted)]"
              >{label}</Badge>
            ))}
            {onClearFilters && (
              <EditorialButton
                type="button"
                onClick={onClearFilters}
                variant="link" className="gn-meta rounded-[var(--r-sm)] px-2 py-0.5 text-[var(--accent)] hover:underline"
              >{t('pulse.clearFilters')}</EditorialButton>
            )}
          </div>
        )}

        {showLoading && <p className="gn-body mt-4 text-[var(--ink-muted)]" role="status">{t('pulse.r17.loading')}</p>}

        {failed && !overview && (
          <div className="mt-6" role="alert">
            <p className="gn-body text-[var(--ink)]">{t('pulse.r17.failure')}</p>
            <EditorialButton size="sm" className="mt-3" onClick={refresh}>{t('pulse.r17.retry')}</EditorialButton>
          </div>
        )}

        {failed && overview && (
          <p className="gn-meta mt-2 text-[var(--accent)]" role="alert">{t('pulse.r17.failure')}</p>
        )}

        {overview && (
          <>
            {overview.coverage.partial && <p className="gn-meta mt-3 text-[var(--ink-muted)]">{t('pulse.r17.partial')}</p>}
            {overview.coverage.stale && <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('pulse.r17.stale')}</p>}
            {!overview.hasHistory && <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('pulse.r17.noHistory')}</p>}

            {showEmpty ? (
              <div className="mt-8">
                <StateLine kind="empty" title={activeFilterLabels.length ? t('pulse.r17.filteredEmpty') : t('pulse.r17.empty')}>
                  {t('pulse.r17.emptyHint')}
                </StateLine>
                {failureReasons.length > 0 && (
                  <div className="mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2" role="status">
                    <p className="gn-meta font-semibold text-[var(--ink)]">{t('pulse.r17.failureReasons')}</p>
                    <ul className="gn-meta mt-1 space-y-0.5 text-[var(--ink-muted)]">
                      {failureReasons.slice(0, 4).map((reason) => (
                        <li key={reason} className="break-words">{reason}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <EditorialButton size="sm" onClick={refresh}>{t('pulse.r17.retry')}</EditorialButton>
                  {activeFilterLabels.length > 0 && onClearFilters && (
                    <EditorialButton size="sm" variant="ghost" onClick={onClearFilters}>{t('pulse.clearFilters')}</EditorialButton>
                  )}
                </div>
              </div>
            ) : (
              <>
                {overview.headlines.length > 0 && (
                  <ul className="mt-2" aria-label={t('pulse.r17.headlines')}>
                    {overview.headlines.map((entry, index) => renderEntry(entry, index))}
                  </ul>
                )}
                {overview.changes.length > 0 && (
                  <>
                    <h3 className="font-editorial gn-caption mt-6 border-b border-[var(--rule)] pb-1 font-semibold text-[var(--ink)]">
                      {t('pulse.r17.changes')}
                    </h3>
                    <ul className="mt-1" aria-label={t('pulse.r17.changes')}>
                      {overview.changes.map((entry, index) => renderEntry(entry, overview.headlines.length + index))}
                    </ul>
                  </>
                )}
              </>
            )}

            <p className="gn-meta mt-6 border-t border-[var(--rule)] pt-2 text-[var(--ink-muted)]">
              {overview.coverage.lastSuccessfulAt
                ? t('pulse.r17.coverage', {
                  time: dateLabel(overview.coverage.lastSuccessfulAt),
                  ok: overview.coverage.successfulBoards,
                  failed: overview.coverage.failedBoards,
                })
                : t('pulse.r17.coverageNone')}
            </p>
          </>
        )}
      </div>
    </div>
    <ScrollToTopButton scrollRef={bodyScrollRef} resetKey={category ?? 'all'} />
    </div>
  )

  return (
    renderFrontPageContent()
  )
}
