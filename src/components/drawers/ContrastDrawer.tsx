import { formatShare } from '@/lib/cluster-metrics'
import { useRef } from 'react'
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
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

type ContrastDrawerProps = {
  cluster: TopicCluster
  settings: SettingsV1
  exiting?: boolean
  onClose: () => void
  onDebate: (clusterId: string) => void
  onSwarm: (clusterId: string) => void
  onOpenTranslationSettings?: () => void
  onToast?: (message: string) => void
}

export function ContrastDrawer({
  cluster,
  settings,
  exiting = false,
  onClose,
  onDebate,
  onSwarm,
  onOpenTranslationSettings,
  onToast,
}: ContrastDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null)
  useDialogFocus(drawerRef, onClose)

  const theme = getDomainTheme(cluster)
  const metrics = computeRegionMetrics(cluster)
  const synthesis = getContrastSummary(cluster)

  return (
    <div
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 flex justify-end bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4 backdrop-blur-[2px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`中外温差对照：${cluster.headline}`}
    >
      <aside
        ref={drawerRef}
        className={cn(
          'flex h-full w-[min(680px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)]/98 shadow-[var(--shadow-popover)] backdrop-blur-xl',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] bg-[var(--surface-tint)]/80 px-7 py-5">
          <div className="min-w-0">
            <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
              <span className="font-semibold text-[var(--accent)]">
                {theme.label}
              </span>
              <span aria-hidden>·</span>
              <span>跨平台双语对照</span>
            </div>
            <h2 className="font-editorial gn-section-title mt-1.5 font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {cluster.headline}
            </h2>
          </div>
          <button
            type="button"
            data-autofocus
            aria-label="关闭双语对照"
            onClick={onClose}
            className="gn-icon-btn size-8"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] bg-[var(--paper)] px-7 py-2.5">
          <span className="gn-meta text-[var(--ink-subtle)]">外语阅读与对照控制</span>
          <TranslationToolbar
            cluster={cluster}
            settings={settings}
            onOpenSettings={onOpenTranslationSettings}
            onToast={onToast}
            compact
          />
        </div>

        <div className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-7 py-6">
          <section className="gn-panel p-4">
            <div className="flex flex-wrap items-center gap-6">
              <div className="shrink-0">
                <span className="gn-meta block font-medium text-[var(--ink-subtle)]">中外温差</span>
                <div className="mt-1 flex items-baseline gap-1 tabular-nums">
                  <strong className="text-[34px] font-bold leading-none tracking-[-0.03em] text-[var(--accent)]">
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
                <span>
                  中文声量 <strong className="text-[var(--ink)]">{formatShare(metrics.cnSharePct)}</strong> ·{' '}
                  {metrics.cnSentimentLabel}
                </span>
                <span>
                  英文声量 <strong className="text-[var(--ink)]">{formatShare(metrics.enSharePct)}</strong> ·{' '}
                  {metrics.enSentimentLabel}
                </span>
              </div>
              <div className="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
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
              title="中文平台"
              region="cn"
              stances={cluster.cnStances}
              settings={settings}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
            <PlatformColumn
              clusterId={cluster.id}
              clusterHeadline={cluster.headline}
              title="英文平台"
              region="en"
              stances={cluster.enStances}
              settings={settings}
              onOpenTranslationSettings={onOpenTranslationSettings}
              onToast={onToast}
            />
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] bg-[var(--surface-subtle)]/75 px-7 py-4">
          <span className="gn-meta text-[var(--ink-subtle)]">所有引述均来自编号信源，点击可查看原文</span>
          <div className="flex items-center gap-2.5">
            <EditorialButton
              variant="secondary"
              size="md"
              icon={<Layers3 size={14} />}
              onClick={() => onSwarm(cluster.id)}
            >
              进入趋势推演
            </EditorialButton>
            <GlassButton
              size="sm"
              material="tinted"
              pull={false}
              icon={<MessageSquareText size={14} />}
              iconPosition="start"
              onClick={() => onDebate(cluster.id)}
              className="bg-[var(--accent)] text-[var(--surface)]"
            >
              进入多方研判
            </GlassButton>
          </div>
        </div>
      </aside>
    </div>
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
  onToast?: (message: string) => void
}) {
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
                <span className="text-[var(--ink-subtle)] tabular-nums">
                  声量 {Math.round(stance.heatShare)}% · 情绪{' '}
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
                    <button
                      type="button"
                      aria-label={`查看信源 ${quote.sourceId} 原文`}
                      onClick={() => void openExternalUrl(quote.url)}
                      className="gn-icon-btn mt-0.5 size-7 shrink-0 text-[var(--ink-subtle)] hover:text-[var(--accent)]"
                    >
                      <ExternalLink size={13} />
                    </button>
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
