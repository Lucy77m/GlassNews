import { Play, Sparkles } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCluster } from '@/contracts/glassnews'

type SwarmEmptyStateProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster | null
  running: boolean
  modelReady: boolean
  modelReason?: string
  onRun: () => void
  onOpenModelSettings: () => void
  onGoRealtime: () => void
}

export function SwarmEmptyState({
  clusters,
  cluster,
  running,
  modelReady,
  modelReason,
  onRun,
  onOpenModelSettings,
  onGoRealtime,
}: SwarmEmptyStateProps) {
  if (!cluster) {
    return (
      <section className="gn-sheet flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-md">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            当前筛选下暂无可推演的议题
          </h2>
          <p className="gn-body mt-2 text-[var(--ink-muted)]">
            先在「实时热点」刷新或导入一则热点，再回到趋势推演建立群体底座。
          </p>
          <div className="mt-5 flex justify-center">
            <EditorialButton variant="primary" size="md" onClick={onGoRealtime}>
              前往实时热点
            </EditorialButton>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="gn-sheet flex h-full items-center justify-center overflow-y-auto p-8">
      <div className="w-full max-w-[560px]">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-[var(--r-sm)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <Sparkles size={15} />
          </span>
          <div>
            <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
              还没有这条议题的推演记录
            </h2>
            <p className="gn-caption text-[var(--ink-subtle)]">
              推演是完全可选的增强功能，按需手动触发，不会自动消耗额度。
            </p>
          </div>
        </div>

        <div className="gn-panel mt-4 p-4">
          <h3 className="gn-caption font-semibold text-[var(--ink)]">{cluster.headline}</h3>
          <p className="gn-caption mt-1.5 leading-[1.65] text-[var(--ink-muted)]">
            {cluster.neutralSummary}
          </p>
          <dl className="gn-meta mt-3 grid grid-cols-3 gap-2 border-t border-[var(--rule)] pt-2.5 tabular-nums">
            <div>
              <dt className="text-[var(--ink-subtle)]">真实信源</dt>
              <dd className="font-semibold text-[var(--ink)]">{cluster.sources.length} 条</dd>
            </div>
            <div>
              <dt className="text-[var(--ink-subtle)]">中外立场</dt>
              <dd className="font-semibold text-[var(--ink)]">
                {cluster.cnStances.length} / {cluster.enStances.length}
              </dd>
            </div>
            <div>
              <dt className="text-[var(--ink-subtle)]">可切换议题</dt>
              <dd className="font-semibold text-[var(--ink)]">{clusters.length} 个</dd>
            </div>
          </dl>
        </div>

        {!modelReady && (
          <div
            role="alert"
            className="gn-meta mt-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3 py-2 text-[var(--amber)]"
          >
            {modelReason ?? '推演模型未就绪'}
            <button
              type="button"
              onClick={onOpenModelSettings}
              className="ml-2 cursor-pointer font-semibold underline decoration-dotted underline-offset-2"
            >
              前往设置 · 模型配置
            </button>
          </div>
        )}

        <div className="mt-4 flex items-center gap-2.5">
          <EditorialButton
            variant="primary"
            size="md"
            icon={<Play size={13} />}
            onClick={onRun}
            disabled={!modelReady || running}
          >
            {running ? '正在建立群体底座…' : '开始基准推演'}
          </EditorialButton>
          <span className="gn-meta text-[var(--ink-subtle)]">
            标准深度约 12K–16K tokens，可在顶部切换快速 / 深度
          </span>
        </div>
      </div>
    </section>
  )
}
