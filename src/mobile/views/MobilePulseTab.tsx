import { formatShare } from '@/lib/cluster-metrics'
import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  BellRing,
  Bookmark,
  CheckCheck,
  ExternalLink,
  Eye,
  MessageSquareText,
  Pin,
  Plus,
  RefreshCw,
} from 'lucide-react'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { TranslationToolbar } from '@/components/common/TranslationToolbar'
import type { TopicCluster } from '@/contracts/glassnews'
import type { WorkspaceV1 } from '@/contracts/workspace'
import { computeRegionMetrics, getContrastSummary, getDomainTheme } from '@/lib/cluster-metrics'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  DOMAIN_LABELS,
  filterClustersByDomain,
  type DomainFilter,
} from '@/lib/workspace-filters'
import { getUnreadChangeCountForTopic } from '@/lib/workspace-store'
import type { SettingsV1 } from '@/settings/schema'

type MobilePulseTabProps = {
  clusters: TopicCluster[]
  workspace: WorkspaceV1
  settings: SettingsV1
  selectedClusterId: string
  dueReviewCount: number
  onSelectCluster: (id: string) => void
  onOpenDebate: (id: string) => void
  onOpenReview: () => void
  onQuickCapturePrediction: (clusterId: string) => void
  onToggleTrack: (topicId: string) => void
  onTogglePin: (topicId: string) => void
  onDemoRefresh: (cluster: TopicCluster) => void
  onMarkRead: (topicId: string) => void
  onOpenSettings?: () => void
  onToast?: (message: string) => void
}

type PulseSortMode = 'heat' | 'gap'
type MobileLens = 'dual' | 'cn' | 'en' | 'sources'

const DOMAIN_OPTIONS: DomainFilter[] = ['all', 'ai', 'finance', 'governance', 'creator']

const LENS_OPTIONS: Array<{ id: MobileLens; label: string }> = [
  { id: 'dual', label: '双侧对比' },
  { id: 'cn', label: '中文观点' },
  { id: 'en', label: '海外观点' },
  { id: 'sources', label: '原始信源' },
]

function mapDefaultLens(defaultLens: SettingsV1['reading']['defaultLens']): MobileLens {
  if (defaultLens === 'facts') return 'sources'
  return defaultLens
}

export function MobilePulseTab({
  clusters,
  workspace,
  settings,
  selectedClusterId,
  dueReviewCount,
  onSelectCluster,
  onOpenDebate,
  onOpenReview,
  onQuickCapturePrediction,
  onToggleTrack,
  onTogglePin,
  onDemoRefresh,
  onMarkRead,
  onOpenSettings,
  onToast,
}: MobilePulseTabProps) {
  const [viewMode, setViewMode] = useState<'list' | 'detail'>('list')
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('all')
  const [sortMode, setSortMode] = useState<PulseSortMode>(settings.reading.liveWireSort)
  const [lens, setLens] = useState<MobileLens>(() => mapDefaultLens(settings.reading.defaultLens))

  const filteredClusters = useMemo(() => {
    const subset = filterClustersByDomain(clusters, domainFilter)
    return [...subset].sort((a, b) => {
      const aPinned = workspace.trackings[a.id]?.pinned ? 1 : 0
      const bPinned = workspace.trackings[b.id]?.pinned ? 1 : 0
      if (aPinned !== bPinned) return bPinned - aPinned
      return sortMode === 'gap'
        ? b.temperatureGapScore - a.temperatureGapScore
        : b.heatIndex - a.heatIndex
    })
  }, [clusters, domainFilter, sortMode, workspace.trackings])

  const activeCluster = useMemo(
    () =>
      filteredClusters.find((c) => c.id === selectedClusterId) ??
      filteredClusters[0] ??
      clusters[0],
    [filteredClusters, selectedClusterId, clusters],
  )

  if (viewMode === 'detail' && activeCluster) {
    const tracking = workspace.trackings[activeCluster.id]
    const isWatching = tracking?.status === 'watching'
    const isPinned = tracking?.pinned ?? false
    const theme = getDomainTheme(activeCluster)
    const regionMetrics = computeRegionMetrics(activeCluster)
    const contrastSummary = getContrastSummary(activeCluster)
    const topicChanges = [...workspace.changes]
      .filter((item) => item.topicId === activeCluster.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    const unreadCount = getUnreadChangeCountForTopic(workspace, activeCluster.id)

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className="gn-mobile-touch gn-caption inline-flex items-center gap-1.5 rounded-full border border-[var(--rule)] bg-[var(--sheet)] px-3.5 font-medium text-[var(--ink)]"
          >
            <ArrowLeft size={15} />
            <span>返回议题列表</span>
          </button>

          <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
            {formatRelativeTimeZh(activeCluster.updatedAt)}更新
          </span>
        </div>

        <article className="gn-mobile-card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'gn-meta rounded-full border px-2.5 py-0.5 font-medium',
                theme.pillClass,
              )}
            >
              {theme.label}
            </span>
            <span className="gn-meta rounded-full border border-[var(--rule)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[var(--ink-muted)] tabular-nums">
              热度 {activeCluster.heatIndex} · 温差 {activeCluster.temperatureGapScore}
            </span>
          </div>

          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            {activeCluster.headline}
          </h2>

          <p className="gn-prose text-[var(--ink-muted)]">{activeCluster.neutralSummary}</p>

          <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2.5">
            <div className="gn-meta font-semibold text-[var(--ink)]">中英文舆论温差</div>
            <p className="gn-caption mt-1 leading-[1.55] text-[var(--ink-muted)]">
              {activeCluster.temperatureGapLabel}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <EditorialButton
              size="md"
              variant={isWatching ? 'primary' : 'secondary'}
              icon={<Eye size={14} />}
              onClick={() => onToggleTrack(activeCluster.id)}
              className="gn-mobile-touch"
            >
              {isWatching ? '关注中' : '开始关注'}
            </EditorialButton>

            <EditorialButton
              size="md"
              variant={isPinned ? 'primary' : 'secondary'}
              icon={<Pin size={14} />}
              onClick={() => onTogglePin(activeCluster.id)}
              className="gn-mobile-touch"
            >
              {isPinned ? '已置顶' : '置顶'}
            </EditorialButton>

            <EditorialButton
              size="md"
              variant="secondary"
              icon={<RefreshCw size={14} />}
              onClick={() => onDemoRefresh(activeCluster)}
              className="gn-mobile-touch"
            >
              演示刷新
            </EditorialButton>
          </div>
        </article>

        <section aria-label="自上次查看以来的变化" className="gn-mobile-card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="gn-ui font-semibold text-[var(--ink)]">自上次查看以来的变化</h3>
              {unreadCount > 0 && (
                <span className="gn-meta rounded-full bg-[var(--accent)] px-2 py-0.5 font-semibold text-[var(--surface)] tabular-nums">
                  {unreadCount} 条未读
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <EditorialButton
                size="sm"
                variant="secondary"
                icon={<CheckCheck size={13} />}
                onClick={() => onMarkRead(activeCluster.id)}
              >
                全部标为已读
              </EditorialButton>
            )}
          </div>

          {topicChanges.length === 0 ? (
            <p className="gn-caption text-[var(--ink-muted)]">
              暂无变化记录，可点击上方「演示刷新」或底部「速记」补充新信源。
            </p>
          ) : (
            <ul className="divide-y divide-[var(--rule)]">
              {topicChanges.slice(0, 6).map((change) => (
                <li key={change.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {!change.readAt && (
                        <span
                          aria-label="未读"
                          className="mt-0.5 size-2 shrink-0 rounded-full bg-[var(--accent)]"
                        />
                      )}
                      <span className="gn-caption font-medium text-[var(--ink)]">
                        {change.summary}
                      </span>
                    </div>
                    <span className="gn-meta shrink-0 text-[var(--ink-subtle)] tabular-nums">
                      {formatRelativeTimeZh(change.createdAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-4">
                    {change.beforeValue && change.afterValue && (
                      <span className="gn-meta text-[var(--ink-muted)] tabular-nums">
                        {change.beforeValue} → {change.afterValue}
                      </span>
                    )}
                    <span
                      className={cn(
                        'gn-meta rounded-full px-2 py-0.5 font-medium',
                        change.evidenceQuality === 'anchored'
                          ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                          : 'bg-[var(--amber-soft)] text-[var(--amber)]',
                      )}
                    >
                      {change.evidenceQuality === 'anchored'
                        ? `关联 ${change.sourceIds.length} 条信源`
                        : '待核实'}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="双语视角与来源" className="gn-mobile-card space-y-3 p-4">
          <TranslationToolbar
            cluster={activeCluster}
            settings={settings}
            onOpenSettings={onOpenSettings}
            onToast={onToast}
            compact
          />

          <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            {LENS_OPTIONS.map((item) => {
              const active = lens === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLens(item.id)}
                  className={cn(
                    'gn-mobile-touch gn-caption shrink-0 rounded-full border px-3.5 font-medium transition-colors',
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                      : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
                  )}
                >
                  {item.label}
                </button>
              )
            })}
          </div>

          {lens === 'dual' && (
            <div className="space-y-3">
              <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
                <div className="gn-meta font-semibold text-[var(--ink)]">双侧对照小结</div>
                <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">
                  {contrastSummary}
                </p>
                <div className="gn-meta mt-2 flex justify-between text-[var(--ink-subtle)] tabular-nums">
                  <span>中文声量 {formatShare(regionMetrics.cnSharePct)} · {regionMetrics.cnSentimentLabel}</span>
                  <span>海外声量 {formatShare(regionMetrics.enSharePct)} · {regionMetrics.enSentimentLabel}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    {regionMetrics.leadCnQuote && <PlatformBadge platform={regionMetrics.leadCnQuote.platform} />}
                    <span className="gn-meta text-[var(--ink-subtle)]">中文代表观点</span>
                  </div>
                  <p className="gn-caption mt-2 leading-[1.6] text-[var(--ink)]">
                    {regionMetrics.leadCnQuote ? `“${regionMetrics.leadCnQuote.text}”` : '暂无可追溯的中文代表观点'}
                  </p>
                </div>

                <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    {regionMetrics.leadEnQuote && <PlatformBadge platform={regionMetrics.leadEnQuote.platform} />}
                    <span className="gn-meta text-[var(--ink-subtle)]">海外代表观点</span>
                  </div>
                  <div className="mt-2">
                    {regionMetrics.leadEnQuote ? <BilingualText
                      text={regionMetrics.leadEnQuote.text}
                      unitId={`quote:${activeCluster.id}:${regionMetrics.leadEnQuote.platform}:${regionMetrics.leadEnQuote.sourceId}`}
                      fieldKind="quote"
                      contextHeadline={activeCluster.headline}
                      settings={settings}
                      variant="quote"
                      quoteWrap
                      compact
                      onOpenSettings={onOpenSettings}
                      onToast={onToast}
                    /> : <p className="gn-caption">暂无可追溯的英文代表观点</p>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {(lens === 'cn' || lens === 'en') && (
            <div className="space-y-2.5">
              {(lens === 'cn' ? activeCluster.cnStances : activeCluster.enStances).length === 0 ? (
                <p className="gn-caption text-[var(--ink-muted)]">当前议题暂未收录该语区立场样本。</p>
              ) : (
                (lens === 'cn' ? activeCluster.cnStances : activeCluster.enStances).map(
                  (stance, index) => (
                    <div
                      key={`${stance.platform}-${index}`}
                      className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <PlatformBadge platform={stance.platform} />
                        <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
                          声量占比 {stance.heatShare}%
                        </span>
                      </div>
                      <p className="gn-caption font-medium text-[var(--ink)]">
                        {stance.stanceSummary}
                      </p>
                      {stance.representativeQuotes[0] && (
                        <div className="border-l-2 border-[var(--accent-border)] pl-2.5">
                          {lens === 'cn' ? (
                            <p className="gn-caption text-[var(--ink-muted)]">
                              “{stance.representativeQuotes[0].text}”
                            </p>
                          ) : (
                            <BilingualText
                              text={stance.representativeQuotes[0].text}
                              unitId={`quote:${activeCluster.id}:${stance.platform}:${stance.representativeQuotes[0].sourceId}`}
                              fieldKind="quote"
                              contextHeadline={activeCluster.headline}
                              settings={settings}
                              variant="quote"
                              quoteWrap
                              compact
                              onOpenSettings={onOpenSettings}
                              onToast={onToast}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ),
                )
              )}
            </div>
          )}

          {lens === 'sources' && (
            <ul className="divide-y divide-[var(--rule)]">
              {activeCluster.sources.map((source) => (
                <li key={source.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="gn-meta rounded border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono font-semibold text-[var(--ink)]">
                        {source.id}
                      </span>
                      <PlatformBadge platform={source.platform} />
                    </div>
                    <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
                      {formatDateZh(source.publishedAt)}
                    </span>
                  </div>
                  <div className="gn-ui font-medium text-[var(--ink)]">
                    <BilingualText
                      text={source.title}
                      unitId={`source-title:${activeCluster.id}:${source.id}`}
                      fieldKind="title"
                      contextHeadline={activeCluster.headline}
                      settings={settings}
                      variant="title"
                      compact
                      onOpenSettings={onOpenSettings}
                      onToast={onToast}
                    />
                  </div>
                  <div className="gn-caption text-[var(--ink-muted)]">
                    <BilingualText
                      text={source.excerpt}
                      unitId={`source-excerpt:${activeCluster.id}:${source.id}`}
                      fieldKind="excerpt"
                      contextHeadline={activeCluster.headline}
                      settings={settings}
                      variant="excerpt"
                      compact
                      onOpenSettings={onOpenSettings}
                      onToast={onToast}
                    />
                  </div>
                  {/^https?:\/\//i.test(source.url) && !source.url.includes('glassnews.local') && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(source.url)}
                      className="gn-meta inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                    >
                      <span>打开原始链接</span>
                      <ExternalLink size={12} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="grid grid-cols-2 gap-2.5">
          <EditorialButton
            size="md"
            variant="primary"
            icon={<MessageSquareText size={15} />}
            onClick={() => onOpenDebate(activeCluster.id)}
            className="gn-mobile-touch w-full"
          >
            查看多方研判
          </EditorialButton>

          <EditorialButton
            size="md"
            variant="secondary"
            icon={<Bookmark size={15} />}
            onClick={() => onQuickCapturePrediction(activeCluster.id)}
            className="gn-mobile-touch w-full"
          >
            记一条预测
          </EditorialButton>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3.5">
      {settings.reminders.inAppDueBanner && dueReviewCount > 0 && (
        <button
          type="button"
          onClick={onOpenReview}
          className="gn-mobile-touch flex w-full items-center justify-between gap-3 rounded-[var(--r-md)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3.5 py-2.5 text-left"
        >
          <div className="flex items-center gap-2.5">
            <BellRing size={16} className="shrink-0 text-[var(--amber)]" />
            <div>
              <div className="gn-caption font-semibold text-[var(--ink)]">
                有 {dueReviewCount} 条预测已到期待核验
              </div>
              <div className="gn-meta text-[var(--ink-muted)]">点击前往预测复盘核对结论</div>
            </div>
          </div>
          <span className="gn-meta shrink-0 font-semibold text-[var(--amber)]">去复盘 →</span>
        </button>
      )}

      <div className="space-y-2">
        <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {DOMAIN_OPTIONS.map((domain) => {
            const active = domainFilter === domain
            return (
              <button
                key={domain}
                type="button"
                onClick={() => setDomainFilter(domain)}
                className={cn(
                  'gn-mobile-touch gn-caption shrink-0 rounded-full border px-3.5 font-medium transition-colors',
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                    : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink-muted)]',
                )}
              >
                {DOMAIN_LABELS[domain]}
              </button>
            )
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
            共 {filteredClusters.length} 个议题
          </span>
          <div className="inline-flex rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] p-0.5">
            <button
              type="button"
              onClick={() => setSortMode('heat')}
              className={cn(
                'gn-meta rounded-full px-3 py-1 font-medium',
                sortMode === 'heat'
                  ? 'bg-[var(--sheet)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--ink-muted)]',
              )}
            >
              按热度
            </button>
            <button
              type="button"
              onClick={() => setSortMode('gap')}
              className={cn(
                'gn-meta rounded-full px-3 py-1 font-medium',
                sortMode === 'gap'
                  ? 'bg-[var(--sheet)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--ink-muted)]',
              )}
            >
              按温差
            </button>
          </div>
        </div>
      </div>

      {filteredClusters.length === 0 ? (
        <div className="gn-mobile-card space-y-3 p-6 text-center">
          <p className="gn-ui font-semibold text-[var(--ink)]">当前领域下暂无议题</p>
          <p className="gn-caption text-[var(--ink-muted)]">
            可切换回全部领域，或通过右上角「速记」添加一条素材。
          </p>
          <EditorialButton
            size="md"
            variant="secondary"
            icon={<Plus size={14} />}
            onClick={() => setDomainFilter('all')}
          >
            查看全部领域
          </EditorialButton>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredClusters.map((cluster) => {
            const theme = getDomainTheme(cluster)
            const tracking = workspace.trackings[cluster.id]
            const unread = getUnreadChangeCountForTopic(workspace, cluster.id)
            const isSelected = cluster.id === activeCluster?.id
            return (
              <button
                key={cluster.id}
                type="button"
                onClick={() => {
                  onSelectCluster(cluster.id)
                  setViewMode('detail')
                }}
                className={cn(
                  'gn-mobile-card block w-full space-y-2.5 p-4 text-left transition-colors',
                  isSelected && 'border-[var(--accent-border)]',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        'gn-meta rounded-full border px-2 py-0.5 font-medium',
                        theme.pillClass,
                      )}
                    >
                      {theme.label}
                    </span>
                    {tracking?.pinned && (
                      <span className="gn-meta rounded-full border border-[var(--rule)] bg-[var(--surface-subtle)] px-2 py-0.5 font-medium text-[var(--ink-muted)]">
                        置顶
                      </span>
                    )}
                    {tracking?.status === 'watching' && (
                      <span className="gn-meta rounded-full bg-[var(--pine-soft)] px-2 py-0.5 font-medium text-[var(--pine)]">
                        关注中
                      </span>
                    )}
                  </div>

                  {unread > 0 ? (
                    <span className="gn-meta rounded-full bg-[var(--accent)] px-2 py-0.5 font-semibold text-[var(--surface)] tabular-nums">
                      +{unread} 更新
                    </span>
                  ) : (
                    <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
                      {formatRelativeTimeZh(cluster.updatedAt)}
                    </span>
                  )}
                </div>

                <h3 className="font-editorial gn-ui font-semibold leading-[1.35] text-[var(--ink)]">
                  {cluster.headline}
                </h3>

                <p className="gn-caption line-clamp-2 leading-[1.55] text-[var(--ink-muted)]">
                  {cluster.neutralSummary}
                </p>

                <div className="flex items-center justify-between border-t border-[var(--rule-subtle)] pt-2 text-[var(--ink-subtle)] tabular-nums">
                  <span className="gn-meta">
                    热度 {cluster.heatIndex} · 温差 {cluster.temperatureGapScore}
                  </span>
                  <span className="gn-meta font-medium text-[var(--accent)]">
                    阅读与变化 →
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
