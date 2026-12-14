import { useState } from 'react'
import { BookmarkPlus, CheckCircle2, ExternalLink, GitBranch, Scale } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import { observerInitial, openExternalUrl } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CapturePredictionInput } from '../lib/mobile-actions'

type MobileDebateTabProps = {
  clusters: TopicCluster[]
  activeCluster: TopicCluster
  debate: DebateSession | undefined
  onSelectCluster: (id: string) => void
  onSavePrediction: (input: CapturePredictionInput) => void
}

export function MobileDebateTab({
  debate,
  ...props
}: MobileDebateTabProps) {
  if (!debate || debate.clusterId !== props.activeCluster.id) {
    return <div className="space-y-4 p-4">
      <select aria-label="选择研判议题" value={props.activeCluster.id} onChange={(event) => props.onSelectCluster(event.target.value)} className="gn-input w-full p-3">
        {props.clusters.map((cluster) => <option key={cluster.id} value={cluster.id}>{cluster.headline}</option>)}
      </select>
      <h2 className="gn-section-title">当前议题尚无研判结果</h2>
      <p className="gn-body">{props.activeCluster.neutralSummary}</p>
      {props.activeCluster.sources.map((source) => <p key={source.id} className="gn-caption">[{source.id}] {source.title}</p>)}
    </div>
  }
  return <MobileDebateContent {...props} debate={debate} />
}

function MobileDebateContent({
  clusters,
  activeCluster,
  debate,
  onSelectCluster,
  onSavePrediction,
}: Omit<MobileDebateTabProps, 'debate'> & { debate: DebateSession }) {
  const [roundFilter, setRoundFilter] = useState<'all' | 1 | 2>('all')
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null)

  const filteredMessages =
    roundFilter === 'all'
      ? debate.messages
      : debate.messages.filter((item) => item.round === roundFilter)

  const sourceMap = new Map(activeCluster.sources.map((src) => [src.id, src]))
  const expandedSource = expandedSourceId ? sourceMap.get(expandedSourceId) : undefined

  return (
    <div className="space-y-4">
      <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
        {clusters.map((item) => {
          const active = item.id === activeCluster.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setExpandedSourceId(null)
                onSelectCluster(item.id)
              }}
              className={cn(
                'gn-mobile-touch gn-caption max-w-[220px] shrink-0 truncate rounded-full border px-3.5 font-medium transition-colors',
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                  : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink-muted)]',
              )}
            >
              {item.headline}
            </button>
          )
        })}
      </div>

      <section aria-label="综合研判结论" className="gn-mobile-card space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Scale size={15} className="text-[var(--accent)]" />
            <h2 className="gn-ui font-semibold text-[var(--ink)]">综合研判结论</h2>
          </div>
          <span className="gn-meta text-[var(--ink-subtle)] font-mono">{debate.modelUsed}</span>
        </div>

        <div className="space-y-2 rounded-[var(--r-sm)] border border-[var(--pine-border)] bg-[var(--pine-soft)] p-3">
          <div className="gn-meta flex items-center gap-1.5 font-semibold text-[var(--pine)]">
            <CheckCircle2 size={13} />
            <span>主要共识</span>
          </div>
          <ul className="space-y-1.5">
            {debate.verdict.consensus.map((line, idx) => (
              <li key={idx} className="gn-caption leading-[1.55] text-[var(--ink)]">
                • {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
          <div className="gn-meta font-semibold text-[var(--ink)]">核心分歧</div>
          <ul className="space-y-1.5">
            {debate.verdict.coreDivergences.map((line, idx) => (
              <li key={idx} className="gn-caption leading-[1.55] text-[var(--ink-muted)]">
                • {line}
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <div className="gn-meta flex items-center gap-1.5 font-semibold text-[var(--ink-muted)]">
            <GitBranch size={13} />
            <span>72 小时演化分支</span>
          </div>
          <div className="space-y-2">
            {debate.verdict.branches72h.map((branch, idx) => (
              <div
                key={idx}
                className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="gn-caption font-semibold text-[var(--ink)]">
                    {branch.title}
                  </span>
                  <span className="gn-meta shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] tabular-nums">
                    {branch.probabilityRange}
                  </span>
                </div>
                <p className="gn-caption mt-1 text-[var(--ink-muted)]">{branch.outcomeSummary}</p>
                <p className="gn-meta mt-1 text-[var(--ink-subtle)]">
                  触发信号：{branch.triggerSignal}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-label="多方观点与来源依据" className="gn-mobile-card space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="gn-ui font-semibold text-[var(--ink)]">多方视角讨论</h3>
          <div className="inline-flex rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] p-0.5">
            {([
              { id: 'all', label: '全部' },
              { id: 1, label: '第 1 轮' },
              { id: 2, label: '第 2 轮' },
            ] as const).map((tab) => (
              <button
                key={String(tab.id)}
                type="button"
                onClick={() => setRoundFilter(tab.id)}
                className={cn(
                  'gn-meta rounded-full px-2.5 py-1 font-medium',
                  roundFilter === tab.id
                    ? 'bg-[var(--sheet)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--ink-muted)]',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-[var(--rule)]">
          {filteredMessages.map((msg) => (
            <div key={msg.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="gn-meta grid size-6 shrink-0 place-items-center rounded-full border border-[var(--rule-strong)] bg-[var(--surface-subtle)] font-semibold text-[var(--ink)]">
                    {observerInitial(msg.observerRole)}
                  </span>
                  <div>
                    <div className="gn-caption font-semibold text-[var(--ink)]">
                      {msg.observerName}
                    </div>
                    <div className="gn-meta text-[var(--ink-subtle)]">{msg.stanceTag}</div>
                  </div>
                </div>
                <span className="gn-meta rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-0.5 text-[var(--ink-muted)]">
                  第 {msg.round} 轮
                </span>
              </div>

              <p className="gn-caption leading-[1.65] text-[var(--ink)]">{msg.content}</p>

              {msg.citedSourceIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="gn-meta text-[var(--ink-subtle)]">来源依据：</span>
                  {msg.citedSourceIds.map((srcId) => {
                    const active = expandedSourceId === srcId
                    return (
                      <button
                        key={srcId}
                        type="button"
                        onClick={() => setExpandedSourceId(active ? null : srcId)}
                        className={cn(
                          'gn-meta rounded border px-2 py-0.5 font-mono font-semibold',
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                            : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]',
                        )}
                      >
                        {srcId}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        {expandedSource && (
          <div className="space-y-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="gn-meta font-mono font-semibold text-[var(--accent)]">
                  {expandedSource.id}
                </span>
                <PlatformBadge platform={expandedSource.platform} />
              </div>
              <button
                type="button"
                onClick={() => setExpandedSourceId(null)}
                className="gn-meta font-medium text-[var(--ink-muted)]"
              >
                收起
              </button>
            </div>
            <div className="gn-caption font-semibold text-[var(--ink)]">
              {expandedSource.title}
            </div>
            <p className="gn-caption text-[var(--ink-muted)]">{expandedSource.excerpt}</p>
            {/^https?:\/\//i.test(expandedSource.url) && (
              <button
                type="button"
                onClick={() => void openExternalUrl(expandedSource.url)}
                className="gn-meta inline-flex items-center gap-1 font-semibold text-[var(--accent)]"
              >
                <span>打开来源原文</span>
                <ExternalLink size={12} />
              </button>
            )}
          </div>
        )}
      </section>

      <section aria-label="建议跟踪的预测" className="gn-mobile-card space-y-3 p-4">
        <h3 className="gn-ui font-semibold text-[var(--ink)]">建议跟踪的预测</h3>
        <div className="space-y-2.5">
          {debate.suggestedCapsules.map((item, idx) => (
            <div
              key={idx}
              className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-3"
            >
              <p className="gn-caption font-medium text-[var(--ink)]">{item.claim}</p>
              <p className="gn-meta text-[var(--ink-muted)]">核验标准：{item.checkCriteria}</p>
              <EditorialButton
                size="sm"
                variant="secondary"
                icon={<BookmarkPlus size={13} />}
                onClick={() =>
                  onSavePrediction({
                    clusterId: activeCluster.id,
                    clusterHeadline: activeCluster.headline,
                    claim: item.claim,
                    checkCriteria: item.checkCriteria,
                    duePreset: '72h',
                    confidenceLabel: '研判提取',
                  })
                }
              >
                记入预测复盘
              </EditorialButton>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
