import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArticleReaderPane } from '@/components/reader/ArticleReaderPane'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { EvidenceReference, ReportDifference } from '@/contracts/front-page'
import type { SourceItem } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { getFrontPageBridge } from '@/platform/front-page-bridge'
import { getProgressBridge } from '@/platform/progress-bridge'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'

type Props = {
  settings: DesktopSettingsV1
  topicId: string
  differenceId: string
  fallback?: ReportDifference
  savedUrls: Set<string>
  onToggleSave: (source: SourceItem, clusterId?: string) => void
  webViewSuppressed?: boolean
  onChanged?: () => void
}

function differenceKindKey(kind: ReportDifference['kind']): 'pulse.r17.diffNumber' | 'pulse.r17.diffDate' | 'pulse.r17.diffStatus' {
  return kind === 'number' ? 'pulse.r17.diffNumber' : kind === 'date' ? 'pulse.r17.diffDate' : 'pulse.r17.diffStatus'
}

export function DifferenceEvidence({ settings, topicId, differenceId, fallback, savedUrls, onToggleSave, webViewSuppressed, onChanged }: Props) {
  const { t, locale } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const bridge = getFrontPageBridge()
  const progress = getProgressBridge()
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), [locale])
  const [difference, setDifference] = useState<ReportDifference | undefined>(fallback)
  const [loading, setLoading] = useState(!fallback)
  const [missing, setMissing] = useState(false)
  const [excludedSelf, setExcludedSelf] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [article, setArticle] = useState<SourceItem>()
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!bridge) return
    let active = true
    setLoading(true)
    bridge.getReportDifference(topicId, differenceId).then((result) => {
      if (!active) return
      if (result) {
        setDifference(result)
        setMissing(false)
      } else {
        setDifference(undefined)
        setMissing(true)
      }
      setFailed(false)
    }).catch(() => { if (active) setFailed(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [bridge, topicId, differenceId, tick])

  const openReport = useCallback(async (ref: EvidenceReference) => {
    setBusy(true)
    setFailed(false)
    try {
      const detail = await getPlatformAdapter().backend.getTopicDetail(topicId)
      const source = detail?.cluster.sources.find(({ id }) => id === ref.sourceId)
      if (source) setArticle(source)
      else if (/^https?:\/\//i.test(ref.url)) await getPlatformAdapter().external.openUrl(ref.url)
      else setFailed(true)
    } catch { setFailed(true) } finally { setBusy(false) }
  }, [topicId])

  const excludeSource = useCallback(async (ref: EvidenceReference) => {
    if (!progress) return
    setBusy(true)
    setFailed(false)
    try {
      await progress.setEvidenceExclusion(topicId, ref.sourceId, true)
      setDifference(undefined)
      setMissing(true)
      setExcludedSelf(true)
      onChanged?.()
    } catch { setFailed(true) } finally { setBusy(false) }
  }, [progress, topicId, onChanged])

  const dateLabel = (value?: string) => value && Number.isFinite(Date.parse(value)) ? date.format(new Date(value)) : ''

  if (article) {
    return (
      <ArticleReaderPane
        source={article}
        settings={settings}
        webViewSuppressed={webViewSuppressed}
        onBack={() => setArticle(undefined)}
        backLabel={t('pulse.r17.evidenceTitle')}
        isSaved={savedUrls.has(article.url)}
        savedUrls={savedUrls}
        onToggleSave={(source) => onToggleSave(source, topicId)}
      />
    )
  }

  const renderColumn = (title: string, ref: EvidenceReference) => {
    const trusted = ref.timeBasis !== 'unknown' && Boolean(ref.publishedAt)
    return (
      <article className="min-w-0 border-t border-[var(--rule)] pt-3">
        <p className="gn-meta text-[var(--ink-muted)]">{title} · {ref.label}</p>
        <p className="gn-meta text-[var(--ink-muted)]">
          {trusted ? t('pulse.r17.publishedAt', { time: dateLabel(ref.publishedAt) }) : t('pulse.r17.publishedUnknown')}
        </p>
        <p className="gn-meta text-[var(--ink-muted)]">{t('pulse.r17.observedAt', { time: dateLabel(ref.observedAt) })}</p>
        <p className="gn-caption mt-2 font-semibold text-[var(--accent)]">{ref.value}</p>
        <blockquote className="gn-body mt-1 border-l-2 border-[var(--rule)] pl-2 break-words text-[var(--ink)]">{ref.snippet}</blockquote>
        <p className="font-editorial gn-body mt-2 break-words text-[var(--ink)]">{ref.title}</p>
        {ref.excerpt && ref.excerpt !== ref.title && (
          <p className="gn-meta mt-1 break-words text-[var(--ink-muted)]">{ref.excerpt}</p>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          <EditorialButton size="sm" disabled={busy} onClick={() => void openReport(ref)}>{t('pulse.r17.openReport')}</EditorialButton>
          <EditorialButton size="sm" variant="ghost" disabled={busy || !progress}
            onClick={() => void excludeSource(ref)}>{t('pulse.r17.excludeSource')}</EditorialButton>
        </div>
      </article>
    )
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10" aria-busy={loading}>
      <div className="mx-auto max-w-[760px]">
        {failed && <p className="gn-meta text-[var(--accent)]" role="alert">{t('pulse.r16.failure')}</p>}
        {loading && !difference && !missing && <p className="gn-body text-[var(--ink-muted)]" role="status">{t('pulse.r17.loading')}</p>}
        {missing && !difference && (
          <div role="status">
            <p className="gn-body text-[var(--ink)]">
              {excludedSelf ? t('pulse.r17.excludedSide') : t('pulse.r17.diffMissing')}
            </p>
          </div>
        )}
        {difference && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
              <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.r17.evidenceTitle')}</h2>
              <span className="gn-meta text-[var(--ink-muted)]">{t(differenceKindKey(difference.kind))}</span>
            </div>
            <p className="gn-lead mt-3 break-words text-[var(--ink)]">
              {t('pulse.r17.changeLine', { before: difference.before.value, after: difference.after.value })}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {renderColumn(t('pulse.r17.before'), difference.before)}
              {renderColumn(t('pulse.r17.after'), difference.after)}
            </div>
          </>
        )}
      </div>
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={differenceId} />
    </div>
  )
}
