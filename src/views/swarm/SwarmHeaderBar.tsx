import { Play, Square, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TopicSelect } from '@/components/common/TopicSelect'
import type { TopicCluster } from '@/contracts/glassnews'
import type { BackendSwarmRun, SwarmDepth } from '@/contracts/swarm'
import { SWARM_DEPTH_LABELS } from '@/contracts/swarm'
import { cn } from '@/lib/utils'

type SwarmHeaderBarProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  onSelectCluster: (id: string) => void
  depth: SwarmDepth
  onDepthChange: (depth: SwarmDepth) => void
  running: boolean
  stageLabel: string
  onRun: () => void
  onAbort: () => void
  runs: BackendSwarmRun[]
  activeRunId: string
  onSelectRun: (runId: string) => void
  onDeleteRun: (runId: string) => void
  tokensUsed: number
  tokenBudget: number
  usageEstimated: boolean
  modelReady: boolean
  modelReason?: string
  suggestionLabel?: string
  onApplySuggestion: () => void
  onOpenModelSettings: () => void
}

const DEPTHS: SwarmDepth[] = ['quick', 'standard', 'deep']
const DEPTH_SHORT: Record<SwarmDepth, string> = {
  quick: '快速',
  standard: '标准',
  deep: '深度',
}

export function SwarmHeaderBar({
  clusters,
  cluster,
  onSelectCluster,
  depth,
  onDepthChange,
  running,
  stageLabel,
  onRun,
  onAbort,
  runs,
  activeRunId,
  onSelectRun,
  onDeleteRun,
  tokensUsed,
  tokenBudget,
  usageEstimated,
  modelReady,
  modelReason,
  suggestionLabel,
  onApplySuggestion,
  onOpenModelSettings,
}: SwarmHeaderBarProps) {
  const percent = tokenBudget > 0 ? Math.min(100, Math.round((tokensUsed / tokenBudget) * 100)) : 0

  return (
    <div className="shrink-0 border-b border-[var(--rule)] px-6 py-2.5">
      <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster} />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="推演深度"
            className="gn-meta flex items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--segment-track)] p-0.5 tabular-nums"
          >
            {DEPTHS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={depth === item}
                title={SWARM_DEPTH_LABELS[item]}
                onClick={() => onDepthChange(item)}
                disabled={running}
                className={cn(
                  'inline-flex min-h-6 cursor-pointer items-center rounded-[6px] px-2 py-0.5 transition-[background-color,color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-60',
                  depth === item
                    ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                    : 'hover:text-[var(--ink)]',
                )}
              >
                {DEPTH_SHORT[item]}
              </button>
            ))}
          </div>

          {running ? (
            <EditorialButton
              variant="danger"
              size="sm"
              icon={<Square size={12} />}
              onClick={onAbort}
            >
              中止推演
            </EditorialButton>
          ) : (
            <EditorialButton
              variant="primary"
              size="sm"
              icon={<Play size={12} />}
              onClick={onRun}
              disabled={!modelReady}
            >
              {runs.length > 0 ? '重新运行基准推演' : '开始基准推演'}
            </EditorialButton>
          )}

          {runs.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                aria-label="切换推演记录"
                value={activeRunId}
                onChange={(event) => onSelectRun(event.target.value)}
                className="gn-input gn-meta h-7 max-w-[220px]"
              >
                {runs.map((run) => (
                  <option key={run.id} value={run.id}>
                    {run.parentRunId ? '分叉' : '基准'} · +{run.shockHour}h ·{' '}
                    {new Date(run.startedAt).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    · {run.status === 'completed' ? '已完成' : run.status === 'aborted' ? '已中止' : run.status === 'running' ? '进行中' : '失败'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="删除当前推演记录"
                disabled={running || !activeRunId}
                title={running ? '推演进行中，请先中止后再删除' : '删除当前推演记录及其分叉与访谈'}
                onClick={() => onDeleteRun(activeRunId)}
                className="gn-icon-btn size-7 text-[var(--ink-subtle)] hover:text-[var(--vermilion)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>

        <div className="gn-meta flex min-w-[180px] flex-1 items-center justify-end gap-2 tabular-nums text-[var(--ink-subtle)]">
          <span>
            {tokensUsed.toLocaleString()} / {tokenBudget.toLocaleString()} tokens
            {usageEstimated ? '（含估算）' : ''}
          </span>
          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--track-well)]">
            <span
              className={cn(
                'block h-full rounded-full transition-[width] duration-200',
                percent >= 100 ? 'bg-[var(--vermilion)]' : 'bg-[var(--accent)]',
              )}
              style={{ width: `${percent}%` }}
            />
          </span>
        </div>
      </div>

      {running && stageLabel && (
        <p className="gn-meta mt-1.5 text-[var(--accent)]" role="status">
          {stageLabel}
        </p>
      )}

      {(!modelReady || Boolean(suggestionLabel)) && (
        <div
          role={!modelReady ? 'alert' : 'status'}
          className="gn-meta mt-2 flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-1.5 text-[var(--amber)]"
        >
          <span>{modelReason ?? '推演模型未就绪'}</span>
          {suggestionLabel && (
            <button
              type="button"
              onClick={onApplySuggestion}
              className="cursor-pointer font-semibold underline decoration-dotted underline-offset-2"
            >
              改用已就绪模型：{suggestionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenModelSettings}
            className="cursor-pointer font-semibold underline decoration-dotted underline-offset-2"
          >
            设置 → 模型配置
          </button>
        </div>
      )}
    </div>
  )
}
