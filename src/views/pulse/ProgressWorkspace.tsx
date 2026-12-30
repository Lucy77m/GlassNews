import { cn } from '@/lib/utils'
import { ProgressTopicRow } from './ProgressTopicRow'
import { trendDay } from './pulse-heat-summary'
import { HistoryGuideCard } from '@/components/pulse/HistoryGuideCard'
import { getProgressBridge } from '@/platform/progress-bridge'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { EditorialButton } from '@/components/common/EditorialButton'
import { StateLine } from '@/components/common/PaneState'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { SourceItem, TopicCategory, TopicCluster } from '@/contracts/glassnews'
import type { PersonalTrack, ProgressEvidence, TopicProgress, TrendSeries } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { ProgressTrendPicker } from './ProgressTrendPicker'
import { shouldGuideProgress } from './pulse-history-state'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'
import { acknowledgeWithUndo, useAcknowledgedProgress, withoutAcknowledged } from '@/lib/progress-acknowledge'
import type { ContinueReadingEntry } from '@/lib/continue-reading'
import { ContinueReadingPanel } from './ContinueReadingPanel'

type Props = {
  days?: 7 | 30
  settings: DesktopSettingsV1
  mode: 'catch-up' | 'trend'
  category?: TopicCategory
  track?: PersonalTrack
  revision?: number
  savedUrls: Set<string>
  onSave: (source: SourceItem, topicId: string) => void
  webViewSuppressed?: boolean
  onExplore?: () => void
  /** The loaded story behind a topic id, for its category and report count. */
  topicOf?: (topicId: string) => TopicCluster | undefined
}

export function ProgressWorkspace({ settings, days = 7, mode, category, track, revision, savedUrls, onSave, webViewSuppressed, onExplore, topicOf }: Props) {
  const { t, locale } = useI18n()
  const leftScrollRef = useRef<HTMLDivElement | null>(null)
  const rightScrollRef = useRef<HTMLDivElement | null>(null)
  const api = getProgressBridge()
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), [locale])
  const [loadedTopics, setTopics] = useState<TopicProgress[]>([])
  const acknowledged = useAcknowledgedProgress()
  const [trend, setTrend] = useState<TrendSeries>()
  const [manual, setDay] = useState('')
  const day = trendDay(trend?.buckets ?? [], manual)
  const bucket = trend?.buckets.find(item => item.start === day)
  const [selected, setSelected] = useState<TopicProgress>()
  /** Belongs to one topic. Without rows, that topic could not be read. */
  const [loadedEvidence, setEvidence] = useState<{ topicId: string; rows?: ProgressEvidence[] }>()
  const [article, setArticle] = useState<SourceItem>()
  const [resume, setResume] = useState<{ entry: ContinueReadingEntry; nonce: number }>()
  const continuationNonce = useRef(0)
  const continuationTrigger = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!resume) return
    const frame = window.requestAnimationFrame(() =>
      leftScrollRef.current?.querySelector<HTMLElement>('[data-r30-reading-flow]')?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
  }, [resume])
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [before, setBefore] = useState<number>()
  const [excludedOnly, setExcludedOnly] = useState(false)
  const topics = excludedOnly ? loadedTopics : withoutAcknowledged(loadedTopics, acknowledged)
  const selectedId = selected?.topicId
  const { networkMode, mutedKeywords } = settings.sources
  const rules = settings.automation
  useEffect(() => {
    if (!api) return
    let active = true
    setLoading(true)
    setFailed(false)
    const input = { category, track, days, before, excludedOnly }
    const request = mode === 'catch-up'
      ? api.listCatchUp(input).then((result) => { if (active) setTopics(result) })
      : api.getTrendSeries(input).then((result) => { if (active) setTrend(result) })
    void request.catch(() => { if (active) setFailed(true) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, mode, category, track, revision, days, refresh, acknowledged.revision, before, excludedOnly, networkMode, mutedKeywords, rules])

  useEffect(() => {
    if (!api || !selectedId) return
    let active = true
    void api.getProgressEvidence(selectedId).then((rows) => {
      if (active) setEvidence({ topicId: selectedId, rows })
    }).catch(() => {
      // A failed refresh keeps the records already on screen.
      if (active) setEvidence((current) => current?.topicId === selectedId && current.rows ? current : { topicId: selectedId })
    })
    return () => { active = false }
  }, [api, selectedId, refresh, revision, networkMode, mutedKeywords, rules])

  // Turning a page can remove the pressed button. Keyboard users continue from the list then.
  const pageTurned = useRef(false)
  useEffect(() => {
    if (loading || !pageTurned.current) return
    pageTurned.current = false
    if (document.activeElement === document.body) rightScrollRef.current?.focus({ preventScroll: true })
  }, [loading])

  if (!api) return null
  const currentEvidence = loadedEvidence?.topicId === selectedId ? loadedEvidence : undefined
  const evidence = currentEvidence?.rows ?? []
  const evidenceState = !currentEvidence ? 'loading' : currentEvidence.rows ? 'ready' : 'failed'
  const comparable = evidence.filter((item) => !item.excluded)
  const leadPair = [...new Map(comparable.slice().reverse().map((item) => [item.label, item])).values()].slice(-2).reverse()
  const excluded = [...new Map(evidence.filter((item) => item.excluded).map((item) => [item.sourceId, item])).values()]
  const visible = mode === 'catch-up' ? topics : (bucket?.topics ?? [])
  const dateLabel = (value: string) => Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : value
  const reload = () => setRefresh((value) => value + 1)
  const closeResume = (restoreFocus: boolean) => {
    setResume(undefined)
    if (restoreFocus) window.requestAnimationFrame(() => continuationTrigger.current?.focus({ preventScroll: true }))
    reload()
  }
  const continuation = mode === 'catch-up' && isWindowsEditorialMenu() ? (
    <ContinueReadingPanel revision={(revision ?? 0) + ':' + refresh} recordHistory={settings.reading.recordHistory !== false}
      onResume={(entry, trigger) => {
        continuationTrigger.current = trigger
        setResume({ entry, nonce: ++continuationNonce.current })
      }} beforeChange={(entry) => {
        if (resume?.entry.progress.normalizedUrl === entry.progress.normalizedUrl) closeResume(false)
      }} />
  ) : null
  const select = (topic: TopicProgress) => {
    if (topic.topicId === selectedId && evidenceState === 'failed') reload()
    setSelected(topic)
    setResume(undefined)
    setArticle(undefined)
  }
  const turnPage = (next?: number) => {
    setBefore(next)
    pageTurned.current = true
    if (rightScrollRef.current) rightScrollRef.current.scrollTop = 0
  }
  const acknowledge = (batch: TopicProgress[]) => {
    acknowledgeWithUndo(api, batch)
    if (batch.some((topic) => topic.topicId === selectedId)) {
      setSelected(undefined)
      setArticle(undefined)
    }
  }
  const open = async (item: ProgressEvidence) => {
    if (!selectedId) return
    setBusy(true)
    try {
      const detail = await getPlatformAdapter().backend.getTopicDetail(selectedId)
      const source = detail?.cluster.sources.find(({ id }) => id === item.sourceId)
      if (source) setArticle(source)
      else if (/^https?:\/\//i.test(item.url)) await getPlatformAdapter().external.openUrl(item.url)
      else setFailed(true)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }

  const renderProgressState = () => (
    <div className="mb-3 flex flex-wrap gap-1">
      {!excludedOnly && <EditorialButton size="sm" disabled={busy || loading || !topics.length} onClick={() => acknowledge(topics)}>{t('pulse.r16.ackBatch')}</EditorialButton>}
      <EditorialButton size="sm" aria-pressed={excludedOnly} onClick={() => {
        setExcludedOnly((value) => !value)
        setBefore(undefined)
        setSelected(undefined)
        setArticle(undefined)
      }}>{t('pulse.r16.exclusions')}</EditorialButton>
      {before && <EditorialButton size="sm" aria-label={t('r43.progress.newest')} title={t('r43.progress.newest')}
        onClick={() => turnPage()}>↑</EditorialButton>}
      {loadedTopics.length === 50 && <EditorialButton size="sm" aria-label={t('r43.progress.older')} title={t('r43.progress.older')}
        onClick={() => turnPage(loadedTopics.at(-1)?.version)}>↓</EditorialButton>}
    </div>
  )

  const renderDateComparison = (selected: TopicProgress) => (
    comparable.map((item) => (
      <article className="my-4 border-t border-[var(--rule)] py-3" key={item.seq}>
        <div className="gn-meta">{item.label} · {t(`pulse.r16.${item.kind}`)} · {t('pulse.r16.observed', { time: dateLabel(item.observedAt) })}</div>
        {item.publishedAt && <div className="gn-meta">{t('pulse.r16.published', { time: dateLabel(item.publishedAt) })}</div>}
        <div className={item.priorTitle ? 'my-2 grid grid-cols-2 gap-3 break-words' : 'my-2 break-words'}>
          {item.priorTitle && <p><del>{item.priorTitle}</del></p>}
          <p>{item.priorTitle ? <ins>{item.title}</ins> : item.title}{item.rank != null ? ` · #${item.rank}` : ''}</p>
        </div>
        {item.excerpt && item.excerpt !== item.title && (
          <p className="gn-meta mb-2 break-words text-[var(--ink-muted)]">{item.excerpt}</p>
        )}
        <EditorialButton size="sm" disabled={busy} onClick={() => void open(item)}>{t('pulse.r16.open')}</EditorialButton>
        <EditorialButton size="sm" variant="ghost" disabled={busy} onClick={() => {
          void api.setEvidenceExclusion(selected.topicId, item.sourceId, !item.excluded)
            .then(reload).catch(() => setFailed(true))
        }}>{t('pulse.r16.exclude')}</EditorialButton>
      </article>
    ))
  )

  const renderEvidencePanel = () => (
    <div className="relative flex min-h-0 min-w-0 flex-col">
    <section ref={leftScrollRef} className="min-h-0 min-w-0 flex-1 overflow-auto px-6 py-4" aria-label={t('pulse.r16.select')}>
      {failed && <p role="alert">{t('pulse.r16.failure')}</p>}
      {resume ? (
        <ArticleReaderPane source={resume.entry.source} settings={settings} startInPureMode webViewSuppressed={webViewSuppressed}
          resumeIntent={{ progress: resume.entry.progress, nonce: resume.nonce }}
          onBack={() => closeResume(true)} onKeyboardExit={() => closeResume(true)} savedUrls={savedUrls}
          isSaved={savedUrls.has(resume.entry.source.url)} onToggleSave={(source) => onSave(source, resume.entry.topicId ?? '')} />
      ) : article && selectedId ? (
        <ArticleReaderPane source={article} settings={settings} webViewSuppressed={webViewSuppressed}
          onBack={() => setArticle(undefined)} savedUrls={savedUrls} isSaved={savedUrls.has(article.url)}
          onToggleSave={(source) => onSave(source, selectedId)} />
      ) : selected ? (
        <>
          {mode === 'trend' && <EditorialButton variant="link" onClick={() => setSelected(undefined)}>{t('r40.back')}</EditorialButton>}
          <h2 className="gn-headline mb-4">{selected.headline}</h2>
          {mode === 'catch-up' && !excludedOnly && <EditorialButton disabled={busy || !topics.some((row) => row.topicId === selectedId)} onClick={() => acknowledge([selected])}>{t('pulse.r16.ack')}</EditorialButton>}
          {evidenceState === 'loading' && <StateLine kind="loading" title={t('common.loading')} />}
          {evidenceState === 'failed' && <StateLine kind="error" title={t('r43.progress.evidenceFailed')}
            action={<EditorialButton size="sm" onClick={reload}>{t('common.retry')}</EditorialButton>}>{t('r31.state.localReadHint')}</StateLine>}
          {evidenceState === 'ready' && !comparable.length && <p>{t('pulse.r16.missing')}</p>}
          {leadPair.length > 1 && <div className="my-4 grid grid-cols-2 gap-3">
            {leadPair.map((item) => <div className="min-w-0 break-words border border-[var(--rule)] p-2" key={item.sourceId}>
              <p className="gn-meta">{item.label} · {dateLabel(item.observedAt)}</p>
              <button type="button" className="text-start underline" disabled={busy} onClick={() => void open(item)}>{item.title}</button>
            </div>)}
          </div>}
          {renderDateComparison(selected)}
          {excluded.map((item) => <div className="my-2 flex items-center gap-2 border-t border-[var(--rule)] py-2" key={item.sourceId}>
            <span className="gn-meta">{item.label}</span>
            <EditorialButton size="sm" variant="ghost" onClick={() => {
              void api.setEvidenceExclusion(selected.topicId, item.sourceId, false).then(reload).catch(() => setFailed(true))
            }}>{t('pulse.r16.undo')}</EditorialButton>
          </div>)}
        </>
      ) : <p>{t('pulse.r16.select')}</p>}
    </section>
    <ScrollToTopButton scrollRef={leftScrollRef} resetKey={selectedId ?? mode} />
    </div>
  )

  const renderProgressList = () => (
    <div className="relative flex min-h-0 min-w-0 flex-col">
    <aside ref={rightScrollRef} tabIndex={-1} className={cn('min-h-0 min-w-0 flex-1 overflow-auto px-4 py-4',
      // The page scrolls at its own edge; only the content is held to a reading width.
      mode === 'trend' && !selected && 'px-[max(1rem,calc((100%_-_908px)/2))]')} style={{ borderInlineStart: mode === 'catch-up' || selected ? '1px solid var(--rule)' : undefined }} aria-busy={loading}>
      {mode === 'trend' ? (
        <>
          {failed && !selected && <p role="alert">{t('pulse.r16.failure')} <EditorialButton onClick={reload}>{t('common.retry')}</EditorialButton></p>}
          <ProgressTrendPicker trend={trend} selectedDay={day} compact={!!selected} dateLabel={dateLabel}
            onDayChange={value => { setDay(value); setSelected(undefined); setArticle(undefined) }} />
          {bucket && <h2 className="gn-lead my-3 font-semibold">
            {new Date(day).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
            {!bucket.observed && ' · ' + t('r40.noDay')}
          </h2>}
        </>
      ) : (
        renderProgressState()
      )}
      {!loading && mode === 'catch-up' && !visible.length && <p>{t(excludedOnly ? 'pulse.r16.noExclusions' : 'pulse.r16.empty')}</p>}
      <ul>{visible.map((topic) => <li key={topic.topicId}>
        <ProgressTopicRow topic={topic} cluster={topicOf?.(topic.topicId)} pressed={topic.topicId === selectedId} disabled={busy}
          time={dateLabel(topic.latestAt)} hourOnly={mode === 'trend'} onSelect={() => select(topic)} />
      </li>)}</ul>
    </aside>
    <ScrollToTopButton scrollRef={rightScrollRef} resetKey={mode + ':' + (selectedId ?? '') + ':' + days + ':' + day} />
    </div>
  )

  if (!resume && shouldGuideProgress({ mode, loading, failed, selected, trend, excludedOnly, before, topicCount: topics.length })) {
    return (
      <div className="min-h-0 overflow-auto">
        {continuation}
        <div className="px-4">
          <HistoryGuideCard kind={mode === 'trend' ? 'trend' : 'catchUp'} onAction={onExplore ?? reload} action={onExplore ? 'front' : 'retry'} />
          {mode === 'catch-up' && renderProgressState()}
        </div>
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {continuation}
      {mode === 'trend' && !selected ? (
        <div className="grid min-h-0 w-full flex-1">{renderProgressList()}</div>
      ) : <div className="grid min-h-0 flex-1 grid-cols-[65%_35%]">
        {renderEvidencePanel()}
        {renderProgressList()}
      </div>}
    </div>
  )
}
