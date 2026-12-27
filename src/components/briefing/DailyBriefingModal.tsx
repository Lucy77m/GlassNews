import { BriefingHeader } from './BriefingHeader'
import { briefingToday as today, useDailyBriefing } from './use-daily-briefing'
import type { ToastFn } from '@/lib/toast-store'
import { distinctWatchedTopics } from '@/core/briefing-stats-pure'
import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import {
  Bell,
  ExternalLink,
  GitBranch,
  Sparkles,
  Tag,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { AlertItem, DailyBriefing, DailyBriefingQuery, DailyBriefingSummary } from '@/contracts/r8'
import type { WeeklyReview } from '@/contracts/r21'
import { getR21Bridge } from '@/platform/r21-bridge'
import { getR34Bridge } from '@/platform/r34-bridge'
import { requestOpenHighlight } from '@/lib/watchlist-intent'
import { BRIEFING_TAB_STORAGE } from '@/lib/pulse-view-intent'
import { openExternalUrl } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

type DailyBriefingModalProps = {
  category: NonNullable<DailyBriefingQuery['category']>
  categoryLabel?: string
  categoryTopicIds?: string[]
  settings: SettingsV1
  alerts: AlertItem[]
  onDismissAlert: (id: string) => void
  onClearAlerts: () => void
  onJumpTopic: (topicId: string) => void
  onJumpAlert: (alert: AlertItem) => void
  onToast: ToastFn
  onClose: () => void
}

export function DailyBriefingModal({
  category, categoryLabel, categoryTopicIds,
  settings,
  alerts,
  onDismissAlert,
  onClearAlerts,
  onJumpTopic,
  onJumpAlert,
  onToast,
  onClose,
}: DailyBriefingModalProps) {
  const { t } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(panelRef, onClose)

  const {
    briefing, summaries, selectedDate, loading, dailyFailed, showingCurrent,
    setRequestedDate, selectEdition, refresh,
  } = useDailyBriefing({
    category, includeBroadAi: settings.reading.aiCircleIncludeBroadMentions === true, topicIds: categoryTopicIds,
  })
  const [tab, setTab] = useState<'daily' | 'weekly'>(() => {
    try {
      if (sessionStorage.getItem(BRIEFING_TAB_STORAGE) === 'weekly') {
        sessionStorage.removeItem(BRIEFING_TAB_STORAGE)
        return 'weekly'
      }
    } catch { /* storage unavailable */ }
    return 'daily'
  })
  const [weekly, setWeekly] = useState<WeeklyReview | null>(null)
  const [weeklyLoading, setWeeklyLoading] = useState(false)

  const [weeklyFailed, setWeeklyFailed] = useState(false)
  const [reviewDueCount, setReviewDueCount] = useState(0)
  const [reviewDismissed, setReviewDismissed] = useState(false)
  const reviews = useRequestScope()

  const showDailyReview = settings.reading.showDailyReviewInBriefing !== false
  useEffect(() => {
    if (!showDailyReview) return
    let active = true
    void getR34Bridge()
      ?.listHighlightReview({ limit: 3 })
      .then((res) => {
        if (active) setReviewDueCount(res?.dueCount ?? 0)
      })
      .catch(() => {})
    return () => { active = false }
  }, [showDailyReview])

  const loadWeekly = useCallback(async (generate = false) => {
    const valid = reviews.begin()
    const bridge = getR21Bridge()
    if (!bridge) return
    setWeeklyFailed(false)
    setWeeklyLoading(true)
    try {
      if (generate) {
        const res = await bridge.briefing.generateWeeklyReview()
        if (!valid()) return
        if (res.ok && res.review) setWeekly(res.review)
      } else {
        const existing = await bridge.briefing.getWeeklyReview()
        if (!valid()) return
        setWeekly(existing)
      }
    } catch {
      if (valid()) setWeeklyFailed(true)
    } finally {
      reviews.finish(() => setWeeklyLoading(false), valid)
    }
  }, [reviews])

  useEffect(() => {
    if (tab === 'weekly' && !weekly) void loadWeekly(false)
  }, [tab, weekly, loadWeekly])

  return (
    <dialog open
      className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-4 py-6 backdrop-blur-[3px]"
      aria-modal="true"
      aria-label={t('modals.todaySQuickFacts2')}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div
        ref={panelRef}
        className="relative flex max-h-[calc(100vh-64px)] w-[min(860px,95vw)] flex-col overflow-hidden rounded-[var(--r-xl)] border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-xl"
      >
        {/* Header */}
        <BriefingHeader tab={tab} briefing={briefing} weekly={weekly} selectedDate={selectedDate} loading={loading}
          paperTheme={settings.appearance.paperTheme} vaultDirectory={settings.vault.directory} onToast={onToast}
          onClose={onClose} refresh={refresh} />

        {/* Tabs */}
        <div className="flex items-center gap-1.5 border-b border-[var(--rule)] px-6 py-2">
          <button
            type="button"
            aria-pressed={tab === 'daily'}
            className={cn('gn-filter-pill', tab === 'daily' && 'gn-filter-pill-active')}
            onClick={() => setTab('daily')}
          >{t('r21.export.dailyTab')}</button>
          <button
            type="button"
            aria-pressed={tab === 'weekly'}
            className={cn('gn-filter-pill', tab === 'weekly' && 'gn-filter-pill-active')}
            onClick={() => setTab('weekly')}
          >{t('r21.export.weeklyTab')}</button>
        </div>

        {tab === 'daily' && (
          <div className="flex flex-wrap items-center gap-2 px-6 pt-2" role="group" aria-label={t('modals.briefingScope')}>
            {category !== 'all' && <button type="button" className={cn('gn-filter-pill', showingCurrent && 'gn-filter-pill-active')} aria-pressed={showingCurrent}
              onClick={() => selectEdition('current')}>
              {t('modals.briefingCurrentCategory', { category: categoryLabel || category })}
            </button>}
            <button type="button" className={cn('gn-filter-pill', !showingCurrent && 'gn-filter-pill-active')} aria-pressed={!showingCurrent}
              onClick={() => selectEdition('all')}>{t('modals.briefingWholeSite')}</button>
          </div>
        )}
        {/* Date pills */}
        {tab === 'daily' && <BriefingDates summaries={summaries} selectedDate={selectedDate} selectDate={setRequestedDate} />}

        {/* Body */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={bodyScrollRef} className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {(tab === 'weekly' ? weeklyFailed : dailyFailed) && <p role="alert">{t('common.loadingFailedTryAgain')}</p>}
          {tab === 'weekly' ? (
            <WeeklyReviewBody weekly={weekly} loading={weeklyLoading} onGenerate={() => loadWeekly(true)}
              t={t} onJumpTopic={onJumpTopic} onClose={onClose} />
          ) : (
          <>
          {showDailyReview && !reviewDismissed && reviewDueCount > 0 && (
            <div
              data-testid="briefing-daily-review-strip"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2"
            >
              <span className="gn-caption font-medium text-[var(--ink)]">
                {t('r34.review.briefingEntry', { count: reviewDueCount })}
              </span>
              <div className="flex items-center gap-1.5">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    requestOpenHighlight()
                    onClose()
                  }}
                >
                  {t('r34.review.briefingGo')}
                </EditorialButton>
                <button
                  type="button"
                  aria-label={t('r34.review.briefingDismiss')}
                  onClick={() => setReviewDismissed(true)}
                  className="gn-icon-btn size-6"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}
          {/* Active alerts strip */}
          {renderBriefingAlerts({ alerts, t, onClearAlerts, selectedDate, onSelectDate: setRequestedDate, onDismissAlert, onJumpAlert, onClose })}

          {renderBriefingTopics({ loading, t, briefing, onJumpTopic, onClose })}
          </>
          )}
        </div>
        <ScrollToTopButton scrollRef={bodyScrollRef} resetKey={tab} />
        </div>
      </div>
    </dialog>
  )
}

function BriefingDates({ summaries, selectedDate, selectDate }: {
  summaries: DailyBriefingSummary[]
  selectedDate: string
  selectDate: (dateKey: string) => void
}) {
  if (!summaries.some(item => item.dateKey !== today())) return null
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-6 py-2">
      {summaries.map(item => (
        <button key={item.id} type="button" aria-pressed={item.dateKey === selectedDate} onClick={() => selectDate(item.dateKey)}
          className={cn('gn-filter-pill shrink-0 font-mono', item.dateKey === selectedDate && 'gn-filter-pill-active')}>
          {item.dateKey}
        </button>
      ))}
    </div>
  )
}

function WeeklyReviewBody({ weekly, loading, onGenerate, t, onJumpTopic, onClose }: {
  weekly: WeeklyReview | null
  loading: boolean
  onGenerate: () => Promise<void>
  t: ReturnType<typeof useI18n>['t']
  onJumpTopic: (topicId: string) => void
  onClose: () => void
}) {
  if (loading) return <p className="gn-body py-12 text-center text-[var(--ink-subtle)]">{t('modals.loading')}</p>
  if (weekly) return renderWeeklyReview({ weekly, t, onJumpTopic, onClose })
  return (
    <div className="space-y-3 py-12 text-center">
      <p className="gn-body text-[var(--ink-subtle)]">{t('r21.export.weeklyEmpty')}</p>
      <EditorialButton variant="primary" size="sm" onClick={() => void onGenerate()}>{t('r21.export.generateWeekly')}</EditorialButton>
    </div>
  )
}

function renderWeeklyReview({
  weekly,
  t,
  onJumpTopic,
  onClose,
}: {
  weekly: WeeklyReview
  t: ReturnType<typeof useI18n>['t']
  onJumpTopic: (topicId: string) => void
  onClose: () => void
}) {
  return (
    <div className="space-y-4" data-weekly-review="">
      <blockquote className="rounded-[var(--r-md)] border-l-2 border-[var(--accent)] bg-[var(--surface-tint)]/75 px-4 py-3">
        <p className="gn-body leading-relaxed text-[var(--ink)]">{weekly.payload.overview}</p>
      </blockquote>
      <section className="space-y-2">
        <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('r21.export.weeklyTopics')}</h2>
        <ol className="space-y-1.5">
          {weekly.payload.topTopics.map((topic, index) => (
            <li key={topic.topicId} className="rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2">
              <button type="button" className="w-full text-left" onClick={() => { onJumpTopic(topic.topicId); onClose() }}>
                <span className="gn-body font-medium text-[var(--ink)]">{index + 1}. {topic.headline}</span>
              </button>
              <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{topic.category} · {topic.sourceCount} · {topic.heatIndex}</p>
            </li>
          ))}
        </ol>
      </section>
      {weekly.payload.changes.length > 0 && (
        <section className="space-y-2">
          <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('r21.export.weeklyChanges')}</h2>
          <ul className="space-y-1">
            {weekly.payload.changes.map((change) => (
              <li key={`${change.label}-${change.detail}`} className="gn-caption rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-1.5 text-[var(--ink)]">{change.detail}</li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('r21.export.weeklyReading')}</h2>
        <p className="gn-caption text-[var(--ink)]">{t('r21.stats.read7d')} {weekly.payload.reading.readLast7d} · {t('r21.stats.streak')} {weekly.payload.reading.streakDays}</p>
      </section>
      <section className="space-y-1.5">
        <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('r21.export.weeklyCaveats')}</h2>
        {weekly.payload.caveats.map((caveat) => (
          <p key={caveat} className="gn-meta text-[var(--ink-muted)]">{caveat}</p>
        ))}
      </section>
    </div>
  )
}

function renderBriefingAlerts({
  alerts,
  t,
  onClearAlerts,
  selectedDate,
  onSelectDate,
  onDismissAlert,
  onJumpAlert,
  onClose,
}: {
  alerts: AlertItem[]
  t: ReturnType<typeof useI18n>['t']
  onClearAlerts: () => void
  selectedDate: string
  onSelectDate: (dateKey: string) => void
  onDismissAlert: (id: string) => void
  onJumpAlert: (alert: AlertItem) => void
  onClose: () => void
}) {
  return (
    alerts.length > 0 && (
      <section className="space-y-2 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)]/50 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <Bell size={14} className="text-[var(--amber)]" aria-hidden="true" />{t('modals.recentRulesReminder')}{alerts.length})
          </span>
          <EditorialButton variant="ghost" size="sm" onClick={onClearAlerts}>{t('modals.clearAll')}</EditorialButton>
        </div>
        <div className="space-y-1.5">
          {alerts.slice(0, 6).map((alert) => (
            <div
              key={alert.id}
              className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] bg-[var(--surface)]/85 px-2.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  if (alert.targetView === 'briefing') {
                    const targetDate = alert.targetId?.startsWith('briefing:')
                      ? alert.targetId.slice('briefing:'.length)
                      : undefined
                    if (targetDate && targetDate !== selectedDate) {
                      onSelectDate(targetDate)
                    }
                    onDismissAlert(alert.id)
                    return
                  }
                  onJumpAlert(alert)
                  onClose()
                }}
                className="min-w-0 flex-1 text-left"
              >
                <p className="gn-caption truncate font-medium text-[var(--ink)]">{alert.title}</p>
                {alert.subtitle && (
                  <p className="gn-meta truncate text-[var(--ink-subtle)]">{alert.subtitle}</p>
                )}
              </button>
              <button
                type="button"
                aria-label={t('modals.ignoreReminder')}
                onClick={() => onDismissAlert(alert.id)}
                className="gn-icon-btn size-6 shrink-0"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>
    )
  )
}

function renderBriefingTopics({
  loading,
  t,
  briefing,
  onJumpTopic,
  onClose,
}: {
  loading: boolean
  t: ReturnType<typeof useI18n>['t']
  briefing: DailyBriefing | null
  onJumpTopic: (topicId: string) => void
  onClose: () => void
}) {
  return (
    loading ? (
      <p className="gn-body py-12 text-center text-[var(--ink-subtle)]">{t('modals.generatingTodaySSnapshot')}</p>
    ) : !briefing ? (
      <p className="gn-body py-12 text-center text-[var(--ink-subtle)]">{t('modals.thereAreNoQuickBrowsing')}</p>
    ) : (
      <>
        {/* Lead summary */}
        <blockquote className="rounded-[var(--r-md)] border-l-2 border-[var(--accent)] bg-[var(--surface-tint)]/75 px-4 py-3">
          <p className="gn-body leading-relaxed text-[var(--ink)]">
            {briefing.aiPolishedLead || briefing.leadSummary}
          </p>
        </blockquote>

        {/* 1. Top topics */}
        <section className="space-y-2.5">
          <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
            <Sparkles size={14} aria-hidden="true" />{t('modals.frontPageHotSpots')}{briefing.topTopics.length})
          </h2>
          {briefing.topTopics.length === 0 ? (
            <p className="gn-caption text-[var(--ink-subtle)]">{t('modals.thereIsCurrentlyNoHotspot')}</p>
          ) : (
            <ol className="space-y-2">
              {briefing.topTopics.map((topic, index) => (
                <li
                  key={topic.topicId}
                  className="flex items-start justify-between gap-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-3.5 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onJumpTopic(topic.topicId)
                      onClose()
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="gn-body font-medium text-[var(--ink)] hover:text-[var(--accent)]">
                      <span className="mr-2 font-mono text-[var(--ink-subtle)]">{index + 1}.</span>
                      {topic.headline}
                    </p>
                    <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{t('modals.heat')}{' '}{topic.heatIndex} · {topic.sourceCount}{' '}{t('modals.newsSource')}{topic.sourceLabels.length > 0 ? ` · ${topic.sourceLabels.join(' / ')}` : ''}
                    </p>
                  </button>
                  {/^https?:\/\//i.test(topic.leadUrl) && (
                    <button
                      type="button"
                      aria-label={t('modals.openTheOriginalTextOf')}
                      onClick={() => void openExternalUrl(topic.leadUrl)}
                      className="gn-icon-btn size-7 shrink-0"
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* 2. Keyword hits */}
        {briefing.keywordHits.length > 0 && (
          <section className="space-y-2">
            <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
              <Tag size={14} aria-hidden="true" />{t('modals.payAttentionToKeywordHits')}{briefing.keywordHits.length})
            </h2>
            <ul className="space-y-1.5">
              {briefing.keywordHits.map((hit) => (
                <li
                  key={`${hit.keyword}-${hit.url}`}
                  className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <span className="gn-meta mr-2 inline-block rounded bg-[var(--amber-soft)] px-1.5 py-0.5 font-medium text-[var(--ink)]">
                      {hit.keyword}
                    </span>
                    <span className="gn-caption text-[var(--ink)]">{hit.title}</span>
                  </div>
                  {/^https?:\/\//i.test(hit.url) && (
                    <button
                      type="button"
                      aria-label={t('modals.openTheOriginalText')}
                      onClick={() => void openExternalUrl(hit.url)}
                      className="gn-icon-btn size-7 shrink-0"
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 3. Watched updates */}
        {briefing.watchedUpdates.length > 0 && (
          <section className="space-y-2">
            <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('modals.followTheTopicUpdates')}{briefing.watchedTopicCount ?? distinctWatchedTopics(briefing.watchedUpdates)})
            </h2>
            <ul className="space-y-1.5">
              {briefing.watchedUpdates.map((upd) => (
                <li key={upd.changeId ?? `${upd.topicId}-${upd.updatedAt}-${upd.changeSummary}`}>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpTopic(upd.topicId)
                      onClose()
                    }}
                    className="w-full rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2 text-left hover:border-[var(--rule-strong)]"
                  >
                    <p className="gn-caption font-medium text-[var(--ink)]">{upd.headline}</p>
                    <p className="gn-meta text-[var(--ink-muted)]">{upd.changeSummary}</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* 4. GitHub releases */}
        {briefing.githubReleases.length > 0 && (
          <section className="space-y-2">
            <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
              <GitBranch size={14} aria-hidden="true" />{t('modals.githubNewVersionReleased')}{briefing.githubReleases.length})
            </h2>
            <ul className="space-y-1.5">
              {briefing.githubReleases.map((rel) => (
                <li
                  key={`${rel.repoKey}-${rel.tagName}`}
                  className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <span className="gn-caption font-mono font-medium text-[var(--ink)]">
                      {rel.fullName} {rel.tagName}
                    </span>
                    <span className="gn-meta ml-2 text-[var(--ink-muted)]">{rel.title}</span>
                  </div>
                  {/^https?:\/\//i.test(rel.url) && (
                    <button
                      type="button"
                      aria-label={t('modals.openRelease')}
                      onClick={() => void openExternalUrl(rel.url)}
                      className="gn-icon-btn size-7 shrink-0"
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    )
  )
}
