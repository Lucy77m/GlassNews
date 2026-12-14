import type { BackendDebateRun } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { ContentState } from './ContentState'
import { EditorialButton } from './EditorialButton'
import { TopicSelect } from './TopicSelect'
import { TopicTabStrip } from './TopicTabStrip'
import { openExternalUrl } from '@/lib/format'

type AnalysisUnavailableProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  kind: 'debate' | 'swarm'
  needsModelSetup?: boolean
  onSelectCluster: (id: string) => void
  onAction?: () => void
  actionLabel?: string
  /** 研判进行中时禁用主行动按钮，避免重复发起付费调用。 */
  actionDisabled?: boolean
  /** 上一次研判的真实错误（`role="alert"` 必须可见，不能静默吞掉）。 */
  error?: string
  /** 未配置模型或凭据缺失时，提供直达「设置 → 模型配置」的入口。 */
  onOpenModelSettings?: () => void
  /** 当前专题的历史研判运行记录：失败可看错误，成功可一键恢复结果。 */
  debateRuns?: BackendDebateRun[]
  onRestoreDebateRun?: (run: BackendDebateRun) => void
}

export function AnalysisUnavailable({
  clusters,
  cluster,
  kind,
  needsModelSetup = false,
  onSelectCluster,
  onAction,
  actionLabel,
  actionDisabled = false,
  error,
  onOpenModelSettings,
  debateRuns = [],
  onRestoreDebateRun,
}: AnalysisUnavailableProps) {
  return (
    <div className="gn-sheet h-full overflow-y-auto p-6">
      {kind === 'debate' ? <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster} /> : <TopicTabStrip
        clusters={clusters}
        selectedId={cluster.id}
        onSelect={onSelectCluster}
        ariaLabel="切换议题"
        panelId="unavailable-topic-panel"
      />}
      <div
        id="unavailable-topic-panel"
        role={kind === 'swarm' ? 'tabpanel' : undefined}
        aria-labelledby={kind === 'swarm' ? 'unavailable-topic-panel-tab-' + cluster.id : undefined}
        tabIndex={0}
      >
        <ContentState title={kind === 'debate' ? '该议题暂无研判内容' : '该议题暂无推演结果'}>
          <p className="font-semibold text-[var(--ink)]">{cluster.headline}</p>
          <p className="mt-2">已收录的材料可在下方查看，也可以切换议题继续阅读。</p>
          {error && (
            <p
              role="alert"
              className="gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] px-3 py-2 text-[var(--vermilion)]"
            >
              {error}
            </p>
          )}
          {(onAction || (onOpenModelSettings && (kind === 'swarm' || needsModelSetup || error))) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {onAction && (
                <EditorialButton variant="primary" onClick={onAction} disabled={actionDisabled}>
                  {actionLabel ?? '开始研判'}
                </EditorialButton>
              )}
              {onOpenModelSettings && (kind === 'swarm' || needsModelSetup || error) && (
                <EditorialButton variant="secondary" onClick={onOpenModelSettings}>
                  前往设置 · 模型配置
                </EditorialButton>
              )}
            </div>
          )}
        </ContentState>

        {debateRuns.length > 0 && (
          <section className="mt-4 border-t border-[var(--rule)] pt-3" aria-label="研判运行历史">
            <div className="flex items-center justify-between gap-2">
              <h2 className="gn-caption font-semibold text-[var(--ink)]">最近运行</h2>
              <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">
                {debateRuns.length} 条
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {debateRuns.slice(0, 6).map((run) => {
                const completed = run.status === 'completed'
                return (
                  <div
                    key={run.id}
                    className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="gn-meta truncate font-medium text-[var(--ink)]">
                        {run.model}
                      </span>
                      <span
                        className={
                          completed
                            ? 'gn-meta shrink-0 text-[var(--pine)]'
                            : run.status === 'failed'
                              ? 'gn-meta shrink-0 text-[var(--vermilion)]'
                              : 'gn-meta shrink-0 text-[var(--ink-subtle)]'
                        }
                      >
                        {completed ? '已完成' : run.status === 'failed' ? '失败' : '进行中'}
                      </span>
                    </div>
                    <div className="gn-meta mt-1 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                      <span>
                        {new Date(run.completedAt ?? run.startedAt).toLocaleString('zh-CN', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span>{run.durationMs == null ? '—' : `${(run.durationMs / 1000).toFixed(1)}s`}</span>
                    </div>
                    {run.status === 'failed' && (
                      <p className="gn-meta mt-1 line-clamp-2 text-[var(--vermilion)]">
                        {run.errorCode ?? 'provider_request'} · {run.errorMessage ?? '研判失败'}
                      </p>
                    )}
                    {completed && onRestoreDebateRun && (
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        className="mt-1.5 px-1.5"
                        onClick={() => onRestoreDebateRun(run)}
                      >
                        恢复此结果
                      </EditorialButton>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )}

        <div className="divide-y divide-[var(--rule)]">
          {cluster.sources.map((source) => (
            <div key={source.id} className="gn-row-py flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="gn-ui font-semibold">{source.title}</p>
                <p className="gn-body mt-2 text-[var(--ink-muted)]">{source.excerpt}</p>
              </div>
              {/^https?:\/\//i.test(source.url) && (
                <EditorialButton onClick={() => void openExternalUrl(source.url)}>
                  查看信源
                </EditorialButton>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
