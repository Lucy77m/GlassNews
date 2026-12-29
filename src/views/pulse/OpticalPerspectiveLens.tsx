import { SourceMark } from '@/components/common/SourceMark'
import type { ToastFn } from '@/lib/toast-store'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { useEffect, useState } from 'react'
import { Bookmark, BookmarkCheck, ExternalLink } from 'lucide-react'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { TranslationToolbar } from '@/components/common/TranslationToolbar'
import { formatCitationLabel, resolveDistinctSummary } from '@/lib/editorial-display'
import type { PlatformStance, SourceItem, TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics, formatShare, formatSentiment } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { shouldAutoTranslate, collectClusterTranslatableUnits, translateClusterForeignItems } from '@/lib/translation-store'
import { cn } from '@/lib/utils'
import type { PlatformCredentialSummary } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { ProvenanceBadge, ReprintSummaryBanner, useTopicProvenance } from './ProvenanceSourceRow'
import { FramingLensPanel } from './FramingLensPanel'

export type LensMode = 'dual' | 'framing' | 'cn' | 'en' | 'facts'

const BILINGUAL_LENS_OPTIONS = [
  { value: 'dual' as const, get label() { return tr('reader.bilingual') } },
  { value: 'framing' as const, get label() { return tr('r34.framing.tab') } },
  { value: 'cn' as const, get label() { return tr('settings.chinesePerspective2') } },
  { value: 'en' as const, get label() { return tr('settings.englishPointOfView') } },
  { value: 'facts' as const, get label() { return tr('settings.sourceText') } },
]

const DOMESTIC_LENS_OPTIONS = [
  { value: 'dual' as const, get label() { return tr('pulse.multipleSources') } },
  { value: 'framing' as const, get label() { return tr('r34.framing.tab') } },
  { value: 'cn' as const, get label() { return tr('pulse.platformDistribution') } },
  { value: 'facts' as const, get label() { return tr('settings.sourceText') } },
]

function isTranslationEngineReady(
  settings: SettingsV1,
  credentials?: Record<string, PlatformCredentialSummary>,
): boolean {
  if (settings.translation.engine === 'free-direct') {
    return true
  }
  if (settings.translation.engine === 'deepl') {
    return Boolean(credentials?.deepl?.configured)
  }
  const slot = settings.byok.slots.translateModel
  const provider =
    settings.byok.providers.find((p) => p.id === slot.providerId) ?? settings.byok.providers[0]
  if (!provider || !provider.enabled) return false
  if (provider.kind === 'ollama') return true
  return Boolean(credentials?.[provider.id]?.configured)
}

export function OpticalPerspectiveLens({
  cluster,
  defaultLens = 'dual',
  settings,
  credentials,
  savedUrls,
  onReadSource,
  onToggleSaveSource,
  onDebate,
  onOpenTranslationSettings,
  onOpenModelSettings,
  onToast,
}: {
  cluster: TopicCluster
  defaultLens?: LensMode
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  savedUrls?: Set<string>
  onReadSource: (source: SourceItem) => void
  onToggleSaveSource?: (source: SourceItem) => void
  onDebate: () => void
  onOpenTranslationSettings?: () => void
  onOpenModelSettings?: () => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()

  const hasForeignContent = collectClusterTranslatableUnits(cluster, settings.translation.targetLang).length > 0
  const hasBilingual = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const [mode, setMode] = useState<LensMode>(() =>
    !hasBilingual && defaultLens === 'en' ? 'dual' : defaultLens,
  )
  useEffect(() => {
    setMode(!hasBilingual && defaultLens === 'en' ? 'dual' : defaultLens)
  }, [defaultLens, hasBilingual])

  useEffect(() => {
    if (!hasForeignContent || !shouldAutoTranslate(settings)) return
    if (!isTranslationEngineReady(settings, credentials)) return
    const controller = new AbortController()
    void translateClusterForeignItems(cluster, settings, { signal: controller.signal })
    return () => controller.abort()
  }, [
    cluster,
    credentials,
    hasForeignContent,
    settings,
    settings.translation.autoTranslateOnOpen,
    settings.translation.engine,
    settings.translation.targetLang,
    settings.translation.style,
    settings.translation.customGlossary,
  ])

  const metrics = computeRegionMetrics(cluster)
  const options = hasBilingual ? BILINGUAL_LENS_OPTIONS : DOMESTIC_LENS_OPTIONS
  const provenancePacket = useTopicProvenance(cluster.id)
  const [collapseReprints, setCollapseReprints] = useState(
    () => settings.reading.collapseSyndicatedReprints ?? true,
  )
  const provBySourceId = new Map(
    (provenancePacket?.primaryAndTimeline.timeline ?? []).map((entry) => [entry.sourceId, entry]),
  )
  const sortedSources = [...cluster.sources]
    .filter((src) => !(collapseReprints && provBySourceId.get(src.id)?.isReprint))
    .sort((a, b) => {
      const rankA = typeof a.sourceRank === 'number' && a.sourceRank > 0 ? a.sourceRank : 999
      const rankB = typeof b.sourceRank === 'number' && b.sourceRank > 0 ? b.sourceRank : 999
      if (rankA !== rankB) return rankA - rankB
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
    })

  const renderProvenance = () => (
    (mode === 'facts' || mode === 'dual') && (
      <div>
        {provenancePacket && (
          <ReprintSummaryBanner
            packet={provenancePacket}
            collapsed={collapseReprints}
            onToggleCollapse={() => setCollapseReprints((v) => !v)}
          />
        )}
        <div className="divide-y divide-[var(--rule)] border-t border-[var(--rule)]" aria-label={t('pulse.specialReport')}>
        {sortedSources.map((source) => {
          const saved = savedUrls?.has(source.url) ?? false
          const excerpt = resolveDistinctSummary(source.title, source.excerpt)
          const provEntry = provBySourceId.get(source.id)
          return (
            <div key={source.id} className="group relative">
              <button type="button" data-report-source-id={source.id}
                className="gn-feed-row pr-20" onClick={() => onReadSource(source)}>
                <SourceMark platform={source.platform} label={source.sourceLabel} size="lg" />
                <span className="block min-w-0">
                  <span className="gn-meta mb-1 flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                    <strong>{displaySourceName(source)}</strong>
                    <ProvenanceBadge kind={provEntry?.provenanceKind} />
                    {formatRelativeTimeZh(source.publishedAt)}
                  </span>
                  <span className="gn-ui block font-semibold leading-[1.45]">
                    <BilingualText inline text={source.title} settings={settings} unitId={'title:' + source.id} fieldKind="title" />
                  </span>
                  {excerpt && <span className="gn-caption mt-1 line-clamp-2 text-[var(--ink-muted)]">
                    <BilingualText inline text={excerpt} settings={settings} unitId={'excerpt:' + source.id} fieldKind="excerpt" />
                  </span>}
                </span>
              </button>
              <div className="absolute top-2 right-1 flex">
                {onToggleSaveSource && (
                  <EditorialButton type="button" aria-label={(saved ? t('channels.cancelFavorites') : t('channels.collect')) + source.title}
                    onClick={() => onToggleSaveSource(source)}
                    variant="icon" className={cn(' gn-row-action size-7', saved && 'opacity-100 text-[var(--accent)]')}>
                    {saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                  </EditorialButton>
                )}
                {/^(http|https):/i.test(source.url) && (
                  <EditorialButton type="button" aria-label={t('pulse.openInBrowser') + source.title}
                    onClick={() => void openExternalUrl(source.url)} variant="icon" className="gn-row-action size-7">
                    <ExternalLink size={14} />
                  </EditorialButton>
                )}
              </div>
            </div>
          )
        })}
        </div>
      </div>
    )
  )

  const renderCoverageMetrics = () => (
    mode === 'dual' && hasBilingual && (
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-[var(--rule)]">
        <div className="md:pr-6">
          <div className="gn-caption flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--accent)]">
              <span aria-hidden className="size-2 rounded-full bg-[var(--accent)]" />{t('pulse.chineseCommunity')}{' '}{formatShare(metrics.cnSharePct)}
            </span>
            <span className="text-[var(--ink-muted)] tabular-nums">{t('pulse.mood')}{' '}{formatSentiment(metrics.cnAvgSentiment)}（{metrics.cnSentimentLabel}）
            </span>
          </div>
          <p className="gn-prose mt-2 text-[var(--ink-muted)]">
            {metrics.leadCnQuote?.stanceSummary ?? t('pulse.thereIsCurrentlyNoTraceable')}
          </p>
          {metrics.leadCnQuote && <blockquote className="gn-prose mt-3 border-l-2 border-[var(--accent-border)] pl-3.5 py-0.5 text-[var(--ink)]">
            “{metrics.leadCnQuote.text}”
            <div className="gn-meta mt-2 flex items-center gap-2 text-[var(--ink-subtle)]">
              <PlatformBadge platform={metrics.leadCnQuote.platform} label={cluster.sources.find(s => s.id === metrics.leadCnQuote?.sourceId)?.sourceLabel} size="sm" />
              <EditorialButton
                type="button"
                onClick={() => void openExternalUrl(metrics.leadCnQuote!.url)}
                variant="plain" className="inline-flex min-h-6 items-center gap-1 bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft-hover)] tabular-nums"
              >
                <span>{formatCitationLabel(metrics.leadCnQuote.sourceId, cluster.sources)}</span>
                <ExternalLink size={14} />
              </EditorialButton>
            </div>
          </blockquote>}
        </div>

        <div className="md:pl-6">
          <div className="gn-caption flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
              <span aria-hidden className="size-2 rounded-full bg-[var(--ink-subtle)]" />{t('pulse.englishCommunity')}{' '}{formatShare(metrics.enSharePct)}
            </span>
            <span className="text-[var(--ink-muted)] tabular-nums">{t('pulse.mood')}{' '}{formatSentiment(metrics.enAvgSentiment)}（{metrics.enSentimentLabel}）
            </span>
          </div>
          <p className="gn-prose mt-2 text-[var(--ink-muted)]">
            {metrics.leadEnQuote?.stanceSummary ?? t('pulse.thereIsCurrentlyNoTraceable2')}
          </p>
          {metrics.leadEnQuote && <blockquote className="mt-3 border-l-2 border-[var(--rule-strong)] pl-3.5 py-0.5 text-[var(--ink)]">
            <BilingualText
              text={metrics.leadEnQuote.text}
              unitId={`quote:${cluster.id}:${metrics.leadEnQuote.platform}:${metrics.leadEnQuote.sourceId}`}
              fieldKind="quote"
              contextHeadline={cluster.headline}
              settings={settings}
              variant="quote"
              quoteWrap
              onOpenSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
            <div className="font-sans-ui gn-meta not-italic mt-2 flex items-center gap-2 text-[var(--ink-subtle)]">
              <PlatformBadge platform={metrics.leadEnQuote.platform} label={cluster.sources.find(s => s.id === metrics.leadEnQuote?.sourceId)?.sourceLabel} size="sm" />
              <EditorialButton
                type="button"
                onClick={() => void openExternalUrl(metrics.leadEnQuote!.url)}
                variant="plain" className="inline-flex min-h-6 items-center gap-1 bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft-hover)] tabular-nums"
              >
                <span>{formatCitationLabel(metrics.leadEnQuote.sourceId, cluster.sources)}</span>
                <ExternalLink size={14} />
              </EditorialButton>
            </div>
          </blockquote>}
        </div>
      </div>
    )
  )

  return (
    <section aria-label={hasBilingual ? t('pulse.comparisonOfChineseAndEnglish') : t('pulse.multiSourceContextAndOriginal')} className="gn-topic-lenses pt-1">
      <h2 className="sr-only">{hasBilingual ? t('pulse.comparisonOfChineseAndEnglish') : t('pulse.multiSourceContextAndOriginal')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedControl compact ariaLabel={t('pulse.perspectiveSwitch')} value={mode} onChange={setMode} options={options} />

        {hasForeignContent && (
          <div className="flex flex-wrap items-center gap-2">
            <TranslationToolbar
              cluster={cluster}
              settings={settings}
              onOpenSettings={onOpenTranslationSettings}
              onToast={onToast}
              compact
            />

          </div>
        )}
        <EditorialButton variant="ghost" size="sm" onClick={onDebate}>{t('common.aiInDepthResearchAnd')}</EditorialButton>
      </div>

      <div className="mt-3">
        {renderCoverageMetrics()}

        {mode === 'framing' && (
          <FramingLensPanel
            cluster={cluster}
            settings={settings}
            credentials={credentials}
            collapseReprints={collapseReprints}
            onReadSource={onReadSource}
            onOpenModelSettings={onOpenModelSettings}
            onOpenTranslationSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        )}

        {mode === 'cn' && (
          <StanceList
            clusterId={cluster.id}
            clusterHeadline={cluster.headline}
            regionLabel={t('pulse.chinesePlatformDistribution')}
            stances={cluster.cnStances}
            isCn
            settings={settings}
            onOpenTranslationSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        )}
        {mode === 'en' && (
          <StanceList
            clusterId={cluster.id}
            clusterHeadline={cluster.headline}
            regionLabel={t('pulse.englishPlatformDistribution')}
            stances={cluster.enStances}
            isCn={false}
            settings={settings}
            onOpenTranslationSettings={onOpenTranslationSettings}
            onToast={onToast}
          />
        )}

        {renderProvenance()}
      </div>
    </section>
  )
}

function StanceList({
  clusterId,
  clusterHeadline,
  regionLabel,
  stances,
  isCn,
  settings,
  onOpenTranslationSettings,
  onToast,
}: {
  clusterId: string
  clusterHeadline: string
  regionLabel: string
  stances: PlatformStance[]
  isCn: boolean
  settings: SettingsV1
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()

  return (
    <div className="space-y-3">
      <div className="gn-meta font-medium text-[var(--ink-subtle)]">{regionLabel}</div>
      <div className="divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
        {stances.map((st) => {
          const quote = st.representativeQuotes[0]
          return (
            <div key={st.sourceLabel ?? st.platform} className="gn-card-py last:pb-0">
              <div className="gn-caption flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <PlatformBadge platform={st.platform} label={st.sourceLabel} size="sm" />
                  <span className="font-medium text-[var(--ink)]">{st.stanceSummary}</span>
                </div>
                <span className="shrink-0 text-[var(--ink-muted)] tabular-nums">{t('modals.volume')}{' '}{Math.round(st.heatShare)}{t('modals.mood')}{' '}
                  <strong
                    className={cn(
                      st.sentimentScore >= 0.1
                        ? 'text-[var(--pine)]'
                        : st.sentimentScore <= -0.1
                          ? 'text-[var(--vermilion)]'
                          : 'text-[var(--ink)]',
                    )}
                  >
                    {st.sentimentScore > 0 ? '+' : ''}
                    {st.sentimentScore.toFixed(2)}
                  </strong>
                </span>
              </div>
              {quote && (
                <div className="mt-2 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    {isCn ? (
                      <p className="gn-ui text-[var(--ink-muted)]">“{quote.text}”</p>
                    ) : (
                      <BilingualText
                        text={quote.text}
                        unitId={`quote:${clusterId}:${st.platform}:${quote.sourceId}`}
                        fieldKind="quote"
                        contextHeadline={clusterHeadline}
                        settings={settings}
                        variant="quote"
                        quoteWrap
                        compact
                        onOpenSettings={onOpenTranslationSettings}
                        onToast={onToast}
                      />
                    )}
                  </div>
                  <EditorialButton
                    type="button"
                    aria-label={t('pulse.openSourceOriginalText', { sourceId: quote.sourceId })}
                    onClick={() => void openExternalUrl(quote.url)}
                    variant="plain" className="gn-meta inline-flex min-h-6 shrink-0 items-center gap-1 bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft-hover)] tabular-nums"
                  >
                    <span>{t('common.original')}</span>
                    <ExternalLink size={14} />
                  </EditorialButton>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
