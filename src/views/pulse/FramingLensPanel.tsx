import { StateLine } from '@/components/common/PaneState'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Clock, ExternalLink } from 'lucide-react'
import { BilingualText } from '@/components/common/BilingualText'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { Platform, SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { CoverageLensDimension } from '@/contracts/r20'
import type { FramingBriefResult, FramingLensResult } from '@/contracts/r34'
import { resolveModelSlotReadiness } from '@/core/model-slot-pure'
import { useI18n } from '@/i18n/useI18n'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { computeFramingLensFromSources } from '@/lib/framing-lens-pure'
import type { ToastFn } from '@/lib/toast-store'
import { cn } from '@/lib/utils'
import type { PlatformCredentialSummary } from '@/platform'
import { getR34Bridge } from '@/platform/r34-bridge'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { FramingBriefSection } from './FramingBriefSection'

const DIM_KEY_MAP = {
  primary: 'r34.framing.dim.primary',
  cn_mainstream: 'r34.framing.dim.cn_mainstream',
  cn_social: 'r34.framing.dim.cn_social',
  tech_dev: 'r34.framing.dim.tech_dev',
  global_media: 'r34.framing.dim.global_media',
} as const

function buildFallbackLens(cluster: TopicCluster, collapseReprints: boolean): FramingLensResult {
  return computeFramingLensFromSources({
    topicId: cluster.id,
    headline: cluster.headline,
    collapseReprints,
    sources: cluster.sources.map((s) => ({
      id: s.id,
      url: s.url,
      platform: s.platform,
      region: s.region,
      sourceLabel: s.sourceLabel ?? s.platform,
      title: s.title,
      excerpt: s.excerpt,
      publishedAt: s.publishedAt,
      capturedAt: s.publishedAt,
      timeBasis: s.timeBasis ?? 'unknown',
    })),
  })
}

export function FramingLensPanel(props: Parameters<typeof TopicFraming>[0]) {
  const key = JSON.stringify([props.cluster.id, props.collapseReprints ?? true])
  return <TopicFraming key={key} {...props} />
}

function TopicFraming({
  cluster,
  settings,
  credentials,
  collapseReprints = true,
  compact = false,
  onReadSource,
  onOpenModelSettings,
  onOpenTranslationSettings,
  onToast,
}: {
  cluster: TopicCluster
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  collapseReprints?: boolean
  compact?: boolean
  onReadSource?: (source: SourceItem) => void
  onOpenModelSettings?: () => void
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const fallbackLens = useMemo(
    () => buildFallbackLens(cluster, collapseReprints),
    [cluster, collapseReprints],
  )
  const [ipcLens, setIpcLens] = useState<FramingLensResult | null>(null)
  const [brief, setBrief] = useState<FramingBriefResult | null>(null)
  const [briefLoading, setBriefLoading] = useState(false)

  useEffect(() => {
    let active = true
    const bridge = getR34Bridge()
    if (!bridge) return
    void bridge
      .getFramingLens({ topicId: cluster.id, collapseReprints })
      .then((res) => {
        if (active && res && res.independentSourceCount > 0) setIpcLens(res)
      })
      .catch(() => {})
    return () => { active = false }
  }, [cluster.id, collapseReprints])

  const lens = ipcLens ?? fallbackLens
  const sourceById = useMemo(() => new Map(cluster.sources.map((s) => [s.id, s])), [cluster.sources])
  const slotReadiness = useMemo(
    () => resolveModelSlotReadiness(settings.byok, credentials ?? {}, 'reportModel'),
    [settings.byok, credentials],
  )
  const dimLabel = (dim: CoverageLensDimension) => t(DIM_KEY_MAP[dim])

  const formatLeadLag = (minutes?: number) => {
    if (minutes === undefined) return t('r34.framing.timeUnknown')
    if (minutes === 0) return t('r34.framing.leadFirst')
    if (minutes >= 120) return t('r34.framing.leadLagHour', { hours: Math.round(minutes / 60) })
    return t('r34.framing.leadLagMin', { minutes })
  }

  const handleOpenSource = (sourceId: string, fallbackUrl: string) => {
    const matched = sourceById.get(sourceId)
    if (matched && onReadSource) {
      onReadSource(matched)
      return
    }
    if (/^(http|https):/i.test(fallbackUrl)) void openExternalUrl(fallbackUrl)
  }

  const handleGenerateBrief = async () => {
    const bridge = getR34Bridge()
    if (!bridge || !slotReadiness.ready || lens.independentSourceCount < 2) return
    setBriefLoading(true)
    try {
      const res = await bridge.generateFramingBrief({ topicId: cluster.id, collapseReprints })
      setBrief(res)
      if (!res.ok && res.errorCode !== 'aborted' && onToast) {
        onToast(t('r34.framing.aiFailed', { reason: res.errorMessage ?? res.errorCode ?? '' }), 'warning')
      }
    } catch (err) {
      setBrief({
        ok: false,
        topicId: cluster.id,
        errorCode: 'internal_error',
        errorMessage: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBriefLoading(false)
    }
  }

  const handleAbortBrief = async () => {
    await getR34Bridge()?.generateFramingBrief({ topicId: cluster.id, abort: true }).catch(() => {})
    setBriefLoading(false)
  }

  if (lens.independentSourceCount === 0) {
    return <StateLine kind="empty" title={t('r34.framing.empty')} />
  }

  const aiDisabled = !slotReadiness.ready || lens.independentSourceCount < 2 || !getR34Bridge()
  const aiHint =
    lens.independentSourceCount < 2
      ? t('r34.framing.aiInsufficient')
      : !slotReadiness.ready
        ? slotReadiness.reason === 'credential_missing'
          ? t('r34.framing.aiKeyMissing')
          : t('r34.framing.aiNoProvider')
        : null

  return (
    <div className="space-y-4" data-testid="framing-lens-panel">
      <div className="gn-meta flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-3 py-2 text-[var(--ink-muted)] tabular-nums">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[var(--ink)]">
            {t('r34.framing.summary', {
              camps: lens.coveredDimensions.length,
              sources: lens.independentSourceCount,
            })}
          </span>
          {lens.collapsedReprintCount > 0 && (
            <span>· {t('r34.framing.reprintsCollapsed', { count: lens.collapsedReprintCount })}</span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[var(--ink-subtle)]">
          <Clock size={14} aria-hidden />
          {lens.hasTrustedTimeline && lens.earliestTrustedDimension
            ? t('r34.framing.earliestCamp', { camp: dimLabel(lens.earliestTrustedDimension) })
            : t('r34.framing.timelineUnknown')}
        </span>
      </div>

      {lens.sharedFocusTerms.length > 0 && (
        <div className="gn-meta flex flex-wrap items-center gap-1.5 text-[var(--ink-subtle)]">
          <span>{t('r34.framing.sharedFocus')}:</span>
          {lens.sharedFocusTerms.slice(0, 6).map((term) => (
            <span key={term} className="gn-framing-chip">{term}</span>
          ))}
        </div>
      )}

      <div className={cn('gn-framing-grid', compact && '!grid-cols-1')}>
        {lens.camps.map((camp) => (
          <section
            key={camp.dimension}
            data-framing-camp={camp.dimension}
            className="gn-framing-camp"
            aria-label={dimLabel(camp.dimension)}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="gn-caption truncate font-semibold text-[var(--ink)]">
                  {dimLabel(camp.dimension)}
                </h3>
                <span className="gn-meta shrink-0 text-[var(--ink-subtle)] tabular-nums">
                  {t('r34.framing.campCount', { count: camp.sourceCount })}
                </span>
              </div>
              <span
                className={cn(
                  'gn-meta shrink-0 tabular-nums',
                  camp.leadLagMinutes === 0 ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink-subtle)]',
                )}
              >
                {formatLeadLag(camp.leadLagMinutes)}
              </span>
            </div>

            {(camp.uniqueNumbers.length > 0 || camp.uniqueFocusTerms.length > 0) && (
              <div className="space-y-1.5">
                {camp.uniqueNumbers.length > 0 && (
                  <div className="gn-meta flex flex-wrap items-center gap-1">
                    <span className="text-[var(--ink-subtle)]">{t('r34.framing.uniqueNumbers')}:</span>
                    {camp.uniqueNumbers.slice(0, 4).map((token) => (
                      <span key={token} className="gn-framing-chip gn-framing-chip-accent tabular-nums">{token}</span>
                    ))}
                  </div>
                )}
                {camp.uniqueFocusTerms.length > 0 && (
                  <div className="gn-meta flex flex-wrap items-center gap-1">
                    <span className="text-[var(--ink-subtle)]">{t('r34.framing.uniqueFocus')}:</span>
                    {camp.uniqueFocusTerms.slice(0, 4).map((term) => (
                      <span key={term} className="gn-framing-chip">{term}</span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="divide-y divide-[var(--rule)]">
              {camp.headlines.slice(0, compact ? 3 : 4).map((item) => (
                <div key={item.sourceId} className="py-2 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => handleOpenSource(item.sourceId, item.url)}
                    className="block w-full cursor-pointer text-left hover:text-[var(--accent)]"
                  >
                    <span className="gn-ui block font-medium leading-[1.45] text-[var(--ink)]">
                      <BilingualText
                        inline
                        text={item.title}
                        settings={settings}
                        unitId={`framing:${item.sourceId}`}
                        fieldKind="title"
                        onOpenSettings={onOpenTranslationSettings}
                        onToast={onToast}
                      />
                    </span>
                  </button>
                  <div className="gn-meta mt-1 flex flex-wrap items-center gap-1.5 text-[var(--ink-subtle)]">
                    <PlatformBadge platform={item.platform as Platform} label={item.sourceLabel} size="sm" />
                    <span>{item.publishedAt ? formatRelativeTimeZh(item.publishedAt) : t('r34.framing.timeUnknown')}</span>
                    {item.reprintCount > 0 && <span>· {t('r34.framing.reprintTag', { count: item.reprintCount })}</span>}
                    {/^(http|https):/i.test(item.url) && (
                      <EditorialButton
                        type="button"
                        aria-label={item.title}
                        onClick={() => void openExternalUrl(item.url)}
                        variant="icon" className="ml-auto size-6"
                      >
                        <ExternalLink size={14} />
                      </EditorialButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <div
        data-testid="framing-blindspots"
        className="gn-meta flex flex-wrap items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-3 py-2 text-[var(--ink-muted)]"
      >
        <AlertCircle size={14} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
        <span className="font-medium text-[var(--ink)]">{t('r34.framing.blindspotTitle')}:</span>
        {lens.blindspotDimensions.length > 0 ? (
          lens.blindspotDimensions.map((dim) => <span key={dim} className="gn-framing-chip">{dimLabel(dim)}</span>)
        ) : (
          <span>{t('r34.framing.blindspotNone')}</span>
        )}
      </div>

      <FramingBriefSection
        brief={brief}
        loading={briefLoading}
        disabled={aiDisabled}
        ready={slotReadiness.ready}
        hint={aiHint}
        onGenerate={() => void handleGenerateBrief()}
        onAbort={() => void handleAbortBrief()}
        onOpenModelSettings={onOpenModelSettings}
        onOpenCitation={handleOpenSource}
      />

      <p className="gn-meta text-[var(--ink-subtle)]">{t('r34.framing.neutralityNote')}</p>
    </div>
  )
}
