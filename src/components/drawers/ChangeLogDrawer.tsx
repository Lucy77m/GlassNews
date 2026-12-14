import { useMemo, useRef } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ExternalLink,
  Minus,
  RefreshCw,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicChange, TopicChangeKind, TopicSnapshot } from '@/contracts/workspace'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'

const CHANGE_KIND_LABEL: Record<TopicChangeKind, string> = {
  new_sources: '新增信源',
  source_removed: '移除信源',
  volume_shift: '热度变化',
  temperature_shift: '温差变化',
  sentiment_shift: '情绪变化',
  narrative_shift: '叙事变化',
  debate_changed: '研判变化',
  prediction_affected: '预测关联',
}

function DirectionIcon({ direction }: { direction?: TopicChange['direction'] }) {
  if (direction === 'up') {
    return <ArrowUpRight size={14} className="shrink-0 text-[var(--pine)]" aria-hidden />
  }
  if (direction === 'down') {
    return <ArrowDownRight size={14} className="shrink-0 text-[var(--amber)]" aria-hidden />
  }
  if (direction === 'reversed') {
    return <RefreshCw size={13} className="shrink-0 text-[var(--accent)]" aria-hidden />
  }
  return <Minus size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
}

export function ChangeLogDrawer({
  cluster,
  changes,
  snapshots,
  exiting = false,
  onClose,
  onMarkRead,
  onMarkAllRead,
}: {
  cluster: TopicCluster
  changes: TopicChange[]
  snapshots: TopicSnapshot[]
  exiting?: boolean
  onClose: () => void
  onMarkRead: (id: string) => void
  onMarkAllRead: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  useDialogFocus(ref, onClose)

  const topicSnapshots = useMemo(
    () => snapshots.filter((item) => item.topicId === cluster.id),
    [cluster.id, snapshots],
  )
  const sourceMap = useMemo(
    () => new Map(cluster.sources.map((source) => [source.id, source])),
    [cluster.sources],
  )
  const visibleChanges = useMemo(
    () =>
      changes
        .filter((change) => change.topicId === cluster.id)
        .slice()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [changes, cluster.id],
  )
  const unreadCount = visibleChanges.filter((item) => !item.readAt).length

  return (
    <div
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 flex justify-end bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4 backdrop-blur-[2px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`议题变化：${cluster.headline}`}
    >
      <aside
        ref={ref}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          'flex h-full w-[min(680px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)]/98 shadow-[var(--shadow-popover)] backdrop-blur-xl',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[var(--rule)] bg-[var(--surface-tint)]/80 px-7 py-5">
          <div className="min-w-0">
            <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
              <span>变化记录</span>
              {unreadCount > 0 && (
                <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)] tabular-nums">
                  {unreadCount} 条未读
                </span>
              )}
            </div>
            <h2 className="font-editorial gn-section-title mt-1.5 font-semibold text-[var(--ink)]">
              {cluster.headline}
            </h2>
            <p className="gn-meta mt-1 text-[var(--ink-muted)] tabular-nums">
              共 {visibleChanges.length} 条变化 · {topicSnapshots.length} 次快照
            </p>
          </div>
          <button
            type="button"
            data-autofocus
            aria-label="关闭变化记录"
            onClick={onClose}
            className="gn-icon-btn size-8 shrink-0"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule)] px-7 py-3">
          <span className="gn-meta text-[var(--ink-muted)]">
            未读变化会同步显示在焦点议题角标上
          </span>
          <EditorialButton
            variant="secondary"
            size="sm"
            onClick={onMarkAllRead}
            disabled={unreadCount === 0}
          >
            全部标为已读
          </EditorialButton>
        </div>

        <div className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-7 py-6">
          {visibleChanges.length === 0 ? (
            <div className="gn-panel gn-body p-5 text-center text-[var(--ink-muted)]">
              当前议题暂无变化记录。
            </div>
          ) : (
            <div className="space-y-3">
              {visibleChanges.map((change) => {
                const from = topicSnapshots.find((item) => item.id === change.fromSnapshotId)
                const to = topicSnapshots.find((item) => item.id === change.toSnapshotId)
                const isInsufficient = change.evidenceQuality === 'insufficient'
                const isUnread = !change.readAt

                return (
                  <article
                    key={change.id}
                    className={cn(
                      'gn-panel p-4 transition-colors',
                      isUnread
                        ? 'border-[var(--accent-border)] bg-[var(--sheet)]'
                        : 'opacity-80',
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="gn-meta flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium text-[var(--ink)]">
                            <DirectionIcon direction={change.direction} />
                            <span>{CHANGE_KIND_LABEL[change.kind]}</span>
                          </span>
                          {isInsufficient ? (
                            <span className="rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                              [待核实]
                            </span>
                          ) : (
                            <span className="rounded-[var(--r-xs)] border border-[var(--pine-border)] bg-[var(--pine-soft)] px-1.5 py-0.5 font-medium text-[var(--pine)]">
                              有来源支持
                            </span>
                          )}
                          <span className="text-[var(--ink-subtle)] tabular-nums">
                            {formatRelativeTimeZh(change.createdAt)} · {formatDateZh(change.createdAt)}
                          </span>
                        </div>

                        <div className="gn-caption mt-2 font-semibold leading-[1.5] text-[var(--ink)]">
                          {change.summary}
                        </div>
                      </div>

                      <EditorialButton
                        variant={isUnread ? 'secondary' : 'ghost'}
                        size="sm"
                        aria-label={isUnread ? '标为已读' : '已读'}
                        icon={<Check size={13} />}
                        onClick={() => onMarkRead(change.id)}
                        disabled={!isUnread}
                      >
                        {isUnread ? '标为已读' : '已读'}
                      </EditorialButton>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-3 py-2">
                        <div className="gn-meta text-[var(--ink-subtle)]">变化前</div>
                        <div className="gn-caption mt-0.5 text-[var(--ink)] tabular-nums">
                          {change.beforeValue ?? from?.dominantNarrative ?? '—'}
                        </div>
                      </div>
                      <div className="rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2">
                        <div className="gn-meta text-[var(--ink-subtle)]">变化后</div>
                        <div className="gn-caption mt-0.5 font-medium text-[var(--ink)] tabular-nums">
                          {change.afterValue ?? to?.dominantNarrative ?? '—'}
                        </div>
                      </div>
                    </div>

                    {change.sourceIds.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <span className="gn-meta text-[var(--ink-subtle)]">关联信源：</span>
                        {change.sourceIds.map((id) => {
                          const source = sourceMap.get(id) as SourceItem | undefined
                          return (
                            <button
                              key={id}
                              type="button"
                              title={source?.title ?? id}
                              onClick={() => source && void openExternalUrl(source.url)}
                              className="gn-meta inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-0.5 font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
                            >
                              <span>[{id}]</span>
                              {source?.title && (
                                <span className="max-w-[180px] truncate">{source.title}</span>
                              )}
                              <ExternalLink size={11} />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end border-t border-[var(--rule)] px-7 py-4">
          <EditorialButton variant="primary" size="sm" onClick={onClose}>
            完成
          </EditorialButton>
        </footer>
      </aside>
    </div>
  )
}
