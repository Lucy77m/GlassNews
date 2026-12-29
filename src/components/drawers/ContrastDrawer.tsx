import type { ToastFn } from '@/lib/toast-store'
import { formatShare } from '@/lib/cluster-metrics'
import { useEffect, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ExternalLink, Layers3, MessageSquareText, X } from 'lucide-react'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { TranslationToolbar } from '@/components/common/TranslationToolbar'
import { GlassButton } from '@/components/liquid-glass'
import type { PlatformStance, TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics, getContrastSummary, getDomainTheme } from '@/lib/cluster-metrics'
import { openExternalUrl } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { PlatformCredentialSummary } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { FramingLensPanel } from '@/views/pulse/FramingLensPanel'
import { useI18n } from '@/i18n/useI18n'

type ContrastDrawerProps = {
  cluster: TopicCluster
  settings: SettingsV1
  credentials?: Record<string, PlatformCredentialSummary>
  exiting?: boolean
  onClose: () => void
  onDebate: (clusterId: string) => void
  onSwarm: (clusterId: string) => void
  onOpenTranslationSettings?: () => void
  onOpenModelSettings?: () => void
  onToast?: ToastFn
}

export function ContrastDrawer({
  cluster,
  settings,
  credentials,
  exiting = false,
  onClose,
  onDebate,
  onSwarm,
  onOpenTranslationSettings,
  onOpenModelSettings,
  onToast,
}: ContrastDrawerProps) {
  const { t } = useI18n()
  const drawerRef = useRef<HTMLElement>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(drawerRef, onClose, !exiting)

  const hasBilingual = cluster.cnStances.length > 0 && cluster.enStances.length > 0
  const [tab, setTab] = useState<'framing' | 'bilingual'>(() => (hasBilingual ? 'bilingual' : 'framing'))
  useEffect(() => {
    setTab(hasBilingual ? 'bilingual' : 'framing')
  }, [cluster.id, hasBilingual])

  const theme = getDomainTheme(cluster)
  const metrics = computeRegionMetrics(cluster)
  const synthesis = getContrastSummary(cluster)

  return (
    <dialog open
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 m-0 flex h-auto w-auto max-h-none max-w-none justify-end border-0 bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4 backdrop-blur-[2px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.comparisonOfTemperatureDifferencesBetween', { headline: cluster.headline })}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <aside
        ref={drawerRef}
        className={cn(
          'gn-modal-frame relative flex h-full w-[min(680px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)]/98 shadow-[var(--shadow-popover)] backdrop-blur-xl',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] bg-[var(--surface-tint)]/80 px-7 py-5">
          <div className="min-w-0">
            <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
              <span className="font-semibold text-[var(--accent)]">
                {theme.label}
              </span>
              <span aria-hidden>·</span>
              <span>{t('modals.crossPlatformBilingualComparison')}</span>
            </div>
            <h2 className="font-editorial gn-section-title mt-1.5 font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {cluster.headline}
            </h2>
          </div>
          <EditorialButton
            type="button"
            data-autofocus
            aria-label={t('modals.turnOffBilingualComparison')}
            onClick={onClose}
            variant="icon" className="size-8"
          >
            <X size={16} />
          </EditorialButton>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--paper)] px-7 py-2.5">
          <div className="flex items-center gap-1.5" role="tablist" aria-label={t('r34.framing.tab')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'framing'}
              onClick={() => setTab('framing')}
              className={cn(
                'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 font-medium transition-colors',
                tab === 'framing'
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >
              {t('r34.framing.drawerTabFraming')}
            </button>
            {hasBilingual && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'bilingual'}
                onClick={() => setTab('bilingual')}
                className={cn(
                  'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 font-medium transition-colors',
                  tab === 'bilingual'
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                )}
              >
                {t('r34.framing.drawerTabBilingual')}
              </button>
            )}
          </div>
          <TranslationToolbar
            cluster={cluster}
            settings={settings}
            onOpenSettings={onOpenTranslationSettings}
            onToast={onToast}
            compact
          />
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-7 py-6">
          {tab === 'framing' ? (
            <FramingLensPanel
              cluster={cluster}
              settings={settings}
              credentials={credentials}
              compact
              onOpenModelSettings={onOpenModelSettings}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
          ) : (
            <>
              <section className="gn-panel p-4">
                <div className="flex flex-wrap items-center gap-6">
                  <div className="shrink-0">
                    <span className="gn-meta block font-medium text-[var(--ink-subtle)]">{t('common.temperatureDifferenceBetweenInsideAnd')}</span>
                    <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                      <strong className="gn-headline font-bold tracking-[-0.03em] text-[var(--accent)]">
                        {cluster.temperatureGapScore}
                      </strong>
                      <span className="gn-ui text-[var(--ink-subtle)]">/ 100</span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 border-l border-[var(--rule)] pl-5">
                    <div className="gn-caption font-semibold text-[var(--amber)]">
                      {cluster.temperatureGapLabel}
                    </div>
                    <p className="gn-body mt-1.5 text-[var(--ink-muted)]">{synthesis}</p>
                  </div>
                </div>

                <div className="mt-4 border-t border-[var(--rule)] pt-3.5">
                  <div className="gn-caption flex items-center justify-between text-[var(--ink-muted)] tabular-nums">
                    <span>{t('common.chineseVolume')}{' '}<strong className="text-[var(--ink)]">{formatShare(metrics.cnSharePct)}</strong> ·{' '}
                      {metrics.cnSentimentLabel}
                    </span>
                    <span>{t('common.englishVolume')}{' '}<strong className="text-[var(--ink)]">{formatShare(metrics.enSharePct)}</strong> ·{' '}
                      {metrics.enSentimentLabel}
                    </span>
                  </div>
                  <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-[var(--r-sm)] bg-[var(--track-well)]">
                    <span
                      className="block h-full bg-[var(--accent)]"
                      style={{ width: metrics.cnSharePct === null ? '0%' : `calc(${metrics.cnSharePct}% - 1px)` }}
                    />
                    {(metrics.cnSharePct !== null || metrics.enSharePct !== null) && (
                      <span className="block h-full w-[2px] shrink-0 bg-[var(--paper)]" />
                    )}
                    <span
                      className="block h-full bg-[var(--ink-subtle)]"
                      style={{ width: metrics.enSharePct === null ? '0%' : `calc(${metrics.enSharePct}% - 1px)` }}
                    />
                  </div>
                </div>
              </section>

              <section className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-[var(--rule)]">
                <PlatformColumn
                  clusterId={cluster.id}
                  clusterHeadline={cluster.headline}
                  title={t('modals.chinesePlatform')}
                  region="cn"
                  stances={cluster.cnStances}
                  settings={settings}
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                />
                <PlatformColumn
                  clusterId={cluster.id}
                  clusterHeadline={cluster.headline}
                  title={t('modals.englishPlatform')}
                  region="en"
                  stances={cluster.enStances}
                  settings={settings}
                  onOpenTranslationSettings={onOpenTranslationSettings}
                  onToast={onToast}
                />
              </section>
            </>
          )}
        </div>
        <ScrollToTopButton scrollRef={scrollRef} resetKey={cluster.id} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/75 px-7 py-4">
          <span className="gn-meta text-[var(--ink-subtle)]">{t('modals.allQuotesAreFromNumbered')}</span>
          <div className="flex items-center gap-2.5">
            <EditorialButton
              variant="secondary"
              size="md"
              icon={<Layers3 size={14} />}
              onClick={() => onSwarm(cluster.id)}
            >{t('modals.enterTrendDeduction')}</EditorialButton>
            <GlassButton
              size="sm"
              material="tinted"
              pull={false}
              icon={<MessageSquareText size={14} />}
              iconPosition="start"
              onClick={() => onDebate(cluster.id)}
              className="bg-[var(--accent)] text-[var(--surface)]"
            >{t('modals.enterIntoMultiPartyResearch')}</GlassButton>
          </div>
        </div>
      </aside>
    </dialog>
  )
}

function PlatformColumn({
  clusterId,
  clusterHeadline,
  title,
  region,
  stances,
  settings,
  onOpenTranslationSettings,
  onToast,
}: {
  clusterId: string
  clusterHeadline: string
  title: string
  region: 'cn' | 'en'
  stances: PlatformStance[]
  settings: SettingsV1
  onOpenTranslationSettings?: () => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const isCn = region === 'cn'

  return (
    <div className={cn('space-y-4', isCn ? 'sm:pr-5' : 'sm:pl-5')}>
      <h3 className="gn-caption flex items-center gap-2 border-b border-[var(--rule)] pb-2 font-semibold text-[var(--ink)]">
        <span
          aria-hidden
          className={cn(
            'size-2 rounded-full',
            isCn ? 'bg-[var(--accent)]' : 'bg-[var(--ink-muted)]',
          )}
        />
        <span>{title}</span>
      </h3>

      <div className="divide-y divide-[var(--rule)]">
        {stances.map((stance) => {
          const clamped = Math.max(-1, Math.min(1, stance.sentimentScore))
          return (
            <article key={`${region}-${stance.sourceLabel ?? stance.platform}`} className="py-3.5 first:pt-0">
              <div className="gn-meta flex items-center justify-between gap-2">
                <PlatformBadge platform={stance.platform} label={stance.sourceLabel} size="sm" />
                <span className="text-[var(--ink-subtle)] tabular-nums">{t('modals.volume')}{' '}{Math.round(stance.heatShare)}{t('modals.mood')}{' '}
                  <strong
                    className={cn(
                      clamped >= 0.08
                        ? 'text-[var(--pine)]'
                        : clamped <= -0.08
                          ? 'text-[var(--vermilion)]'
                          : 'text-[var(--ink)]',
                    )}
                  >
                    {clamped > 0 ? '+' : ''}
                    {clamped.toFixed(2)}
                  </strong>
                </span>
              </div>

              <p className="gn-ui mt-2 leading-[1.6] text-[var(--ink-muted)]">
                {stance.stanceSummary}
              </p>

              <div className="mt-2.5 space-y-2">
                {stance.representativeQuotes.map((quote) => (
                  <div
                    key={quote.sourceId}
                    className="flex items-start justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)]/85 p-2.5 text-left"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="gn-meta font-semibold text-[var(--accent)] tabular-nums">
                        [{quote.sourceId}]
                      </div>
                      {isCn ? (
                        <p className="gn-caption leading-[1.55] text-[var(--ink)]">
                          “{quote.text}”
                        </p>
                      ) : (
                        <BilingualText
                          text={quote.text}
                          unitId={`quote:${clusterId}:${stance.platform}:${quote.sourceId}`}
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
                      aria-label={t('modals.viewSourceOriginalText', { sourceId: quote.sourceId })}
                      onClick={() => void openExternalUrl(quote.url)}
                      variant="icon" className="mt-0.5 size-7 shrink-0 text-[var(--ink-subtle)] hover:text-[var(--accent)]"
                    >
                      <ExternalLink size={14} />
                    </EditorialButton>
                  </div>
                ))}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
