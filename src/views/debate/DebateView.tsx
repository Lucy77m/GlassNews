import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Send } from 'lucide-react'
import {
  DuePresetPicker,
  defaultCustomDueLocalValue,
  resolveDueAt,
  isDuePresetValid,
} from '@/components/common/DuePresetPicker'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import { RailColumn } from '@/components/common/RailColumn'
import { TopicSelect } from '@/components/common/TopicSelect'
import { formatCitationLabel, resolveDistinctSummary } from '@/lib/editorial-display'
import { GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { DebateMessage, DebateSession, PredictionCapsule, TopicCluster } from '@/contracts/glassnews'
import type { BackendDebateRun } from '@/contracts/backend'
import { observerInitial, openExternalUrl } from '@/lib/format'
import type { ReviewDuePresetId } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { AnalysisUnavailable } from '@/components/common/AnalysisUnavailable'

type DebateViewProps = {
  clusters: TopicCluster[]
  cluster: TopicCluster
  debate: DebateSession
  rightRailCollapsed?: boolean
  onExpandRightRail?: () => void
  onSelectCluster: (id: string) => void
  onResetDomain: () => void
  onSaveCapsule: (capsule: Omit<PredictionCapsule, 'id' | 'status' | 'createdAt'>) => void
  onRunDebate?: () => void
  debateRunning?: boolean
  debateError?: string
  debateRuns?: BackendDebateRun[]
  onRestoreDebateRun?: (run: BackendDebateRun) => void
  /** 未配置模型 / 凭据缺失时直达模型设置。 */
  onOpenModelSettings?: () => void
  /** 用户在设置里选择的研判轮数（2 或 3）。 */
  maxRounds?: 2 | 3
  needsModelSetup?: boolean
  /** R10 研判 → 推演接力：把本议题的研判结论带进趋势推演的群体建模。 */
  onOpenSwarm?: () => void
}

type RightPanelTab = 'verdict' | 'anchors'

function renderCitations(text: string, sources: TopicCluster['sources'], onJumpSource: (id: string) => void) {
  return text.split(/(\[src_[\w-]+\])/g).map((part, index) => {
    if (index % 2 === 0) return part
    const id = part.slice(1, -1)
    const label = formatCitationLabel(id, sources)
    return label === '[S#]' ? label : (
      <button key={index} type="button" data-source-id={id}
        onClick={() => onJumpSource(id)} className="gn-meta text-[var(--accent)] hover:underline">{label}</button>
    )
  })
}

const ROUND_TITLES: Record<number, string> = {
  1: '第一轮 · 各自观点',
  2: '第二轮 · 补充与质疑',
  3: '第三轮 · 交叉回应',
}

export function DebateView(props: Omit<DebateViewProps, 'debate'> & { debate?: DebateSession }) {
  if (!props.debate || props.debate.clusterId !== props.cluster.id) {
    return (
      <SplitWorkspace railPosition="right" collapsed={props.rightRailCollapsed ?? false}
        main={
          <AnalysisUnavailable
            clusters={props.clusters}
            cluster={props.cluster}
            kind="debate"
            onSelectCluster={props.onSelectCluster}
            onAction={props.onRunDebate}
            actionLabel={props.debateRunning ? '研判中…' : '开始真实研判'}
            actionDisabled={props.debateRunning}
            error={props.debateError}
            onOpenModelSettings={props.onOpenModelSettings}
            needsModelSetup={props.needsModelSetup}
            debateRuns={props.debateRuns}
            onRestoreDebateRun={props.onRestoreDebateRun}
          />
        }
        rail={null}
      />
    )
  }
  return <DebateContent {...props} debate={props.debate} />
}

function DebateContent({
  clusters,
  cluster,
  debate,
  rightRailCollapsed = false,
  onExpandRightRail,
  onSelectCluster,
  onResetDomain,
  onSaveCapsule,
  onRunDebate,
  debateRunning = false,
  debateError,
  debateRuns = [],
  onRestoreDebateRun,
  onOpenModelSettings,
  maxRounds = 2,
  needsModelSetup,
  onOpenSwarm,
}: DebateViewProps) {
  const [rightTab, setRightTab] = useState<RightPanelTab>('verdict')
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null)
  const [selectedCapsuleIdx, setSelectedCapsuleIdx] = useState(0)
  const [followUpInput, setFollowUpInput] = useState('')
  const [duePreset, setDuePreset] = useState<ReviewDuePresetId>('72h')
  const [customDueAt, setCustomDueAt] = useState(() => defaultCustomDueLocalValue(3))
  const [extraMessagesByCluster, setExtraMessagesByCluster] = useState<Record<string, DebateMessage[]>>({})
  const anchorRefs = useRef<Record<string, HTMLElement | null>>({})
  const capsuleOptionRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    setSelectedCapsuleIdx(0)
    setHighlightedSourceId(null)
  }, [cluster.id])

  if (clusters.length === 0) {
    return (
      <SplitWorkspace railPosition="right"
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label="多方研判讨论区"
            className="gn-sheet flex h-full items-center justify-center p-8 text-center"
          >
            <div className="max-w-md">
              <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
                当前筛选领域下暂无研判议题
              </h1>
              <p className="gn-body mt-2 text-[var(--ink-muted)]">
                切换回全部领域即可继续查看全部议题的多方研判。
              </p>
              <div className="mt-5 flex justify-center">
                <EditorialButton variant="primary" size="md" onClick={onResetDomain}>
                  返回全部领域
                </EditorialButton>
              </div>
            </div>
          </section>
        }
        rail={
          <RailColumn ariaLabel="结论与信源参考栏">
            <div className="gn-panel p-4 text-center gn-caption text-[var(--ink-subtle)]">
              清除领域筛选后恢复结论与信源明细。
            </div>
          </RailColumn>
        }
      />
    )
  }

  const summary = resolveDistinctSummary(cluster.headline, cluster.neutralSummary)
  const extraMessages = extraMessagesByCluster[cluster.id] ?? []
  const allMessages = [...debate.messages, ...extraMessages]
  const isDemoDebate = debate.isDemo ?? debate.id.startsWith('debate-')
  const observedMaxRound = allMessages.reduce((max, m) => Math.max(max, m.round), 1)
  const totalRounds = Math.min(3, Math.max(observedMaxRound, maxRounds, 2))
  const roundSections = Array.from({ length: totalRounds }, (_, index) => index + 1)
  const observerCount = new Set(allMessages.map((m) => m.observerRole)).size
  const nameById = new Map(allMessages.map((m) => [m.id, m.observerName]))

  const jumpToSource = (sourceId: string) => {
    onExpandRightRail?.()
    setRightTab('anchors')
    setHighlightedSourceId(sourceId)
    window.setTimeout(() => {
      anchorRefs.current[sourceId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 100)
  }

  const handleFollowUp = () => {
    const trimmed = followUpInput.trim()
    if (!trimmed) return
    const userMsg: DebateMessage = {
      id: `${cluster.id}-ask-${Date.now()}`,
      observerRole: 'public',
      observerName: '我的追问',
      stanceTag: '追问',
      stanceSide: 'neutral',
      content: trimmed,
      citedSourceIds: [],
      round: 2,
    }
    const replyMsg: DebateMessage = {
      id: `${cluster.id}-reply-${Date.now() + 1}`,
      observerRole: 'skeptic',
      // Demo follow-ups are locally generated, not a real analyst — never sign
      // them with a real observer persona. D4 requires explicit [模拟演示] marking.
      observerName: '模拟演示助手',
      stanceTag: '[模拟演示]',
      stanceSide: 'skeptic',
      replyToMessageId: userMsg.id,
      content: `[模拟演示] 追问已记录“${trimmed}”。此回复由本地界面生成，未调用模型；请在实际研判完成后再核对结论与信源。`,
      citedSourceIds: [],
      round: 2,
    }
    setExtraMessagesByCluster((prev) => ({
      ...prev,
      [cluster.id]: [...(prev[cluster.id] ?? []), userMsg, replyMsg],
    }))
    setFollowUpInput('')
  }

  const suggestedTotal = debate.suggestedCapsules.length
  const safeCapsuleIdx = Math.min(selectedCapsuleIdx, Math.max(0, suggestedTotal - 1))
  const activeSuggested = debate.suggestedCapsules[safeCapsuleIdx] ?? debate.suggestedCapsules[0]

  const selectCapsuleIndex = (nextIdx: number) => {
    if (suggestedTotal === 0) return
    const normalized = (nextIdx + suggestedTotal) % suggestedTotal
    setSelectedCapsuleIdx(normalized)
    window.requestAnimationFrame(() => {
      capsuleOptionRefs.current[normalized]?.scrollIntoView({ block: 'nearest' })
    })
  }

  return (
    <SplitWorkspace railPosition="right"
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label="多方研判讨论区"
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          <div className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-8">
            <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[840px]')}>
              <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster} />
              {needsModelSetup && onOpenModelSettings && (
                <p className="gn-meta mb-2 text-[var(--ink-muted)]">
                  <button type="button" className="text-[var(--accent)] hover:underline" onClick={onOpenModelSettings}>配置模型</button>
                  {' '}后可运行新的研判。
                </p>
              )}
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                <span>
                  {isDemoDebate ? '演示研判' : '模型研判'} · 模型 <strong className="font-medium text-[var(--ink)]">{debate.modelUsed}</strong> · 耗时{' '}
                  {(debate.durationMs / 1000).toFixed(1)}s · {observerCount} 个视角 · {totalRounds} 轮讨论
                </span>
                <div className="flex items-center gap-2">
                  {onOpenSwarm && (
                    <EditorialButton variant="secondary" size="sm" onClick={onOpenSwarm}>
                      带入趋势推演
                    </EditorialButton>
                  )}
                  {onRunDebate && <EditorialButton variant="secondary" size="sm" onClick={onRunDebate} disabled={debateRunning}>{debateRunning ? '研判中…' : '重新运行研判'}</EditorialButton>}
                </div>
              </div>
              {debateError && (
                <div className="mt-2 flex flex-wrap items-center gap-2" role="alert">
                  <p className="gn-caption text-[var(--vermilion)]">{debateError}</p>
                  {onOpenModelSettings && /credential_missing|密钥|未配置|模型/i.test(debateError) && (
                    <EditorialButton variant="secondary" size="sm" onClick={onOpenModelSettings}>
                      前往设置 · 模型配置
                    </EditorialButton>
                  )}
                </div>
              )}

              <h1 className="font-editorial gn-view-title mt-3 font-semibold tracking-[-0.025em] text-[var(--ink)]">
                {cluster.headline}
              </h1>
              {summary && <p className="gn-body mt-2.5 text-[var(--ink-muted)]">{summary}</p>}

              {roundSections.map((roundNo) => (
                <DebateRoundSection
                  key={roundNo}
                  title={ROUND_TITLES[roundNo] ?? `第 ${roundNo} 轮 · 补充讨论`}
                  messages={allMessages.filter((m) => m.round === roundNo)}
                  nameById={nameById}
                  onJumpSource={jumpToSource}
                  sources={cluster.sources}
                />
              ))}
            </div>
          </div>

          <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/65 px-8 py-3">
            <div
              className={cn(
                'flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--input-border)] bg-[var(--surface)] py-1 pr-1.5 pl-3.5 shadow-[var(--shadow-card)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-focus-ring)]',
                rightRailCollapsed && 'mx-auto w-full max-w-[840px]',
              )}
            >
              <input
                type="text"
                aria-label="输入追问内容"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  if (e.key === 'Enter') handleFollowUp()
                }}
                placeholder="本地演示，不调用模型。输入追问…"
                className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
              />
              <EditorialButton
                variant="primary"
                size="sm"
                aria-label="提交追问"
                icon={<Send size={13} />}
                disabled={!followUpInput.trim()}
                onClick={handleFollowUp}
              >
                演示追问
              </EditorialButton>
            </div>
          </div>
        </section>
      }
      rail={
        <RailColumn
          ariaLabel="结论与信源参考栏"
          header={
            <>
              <GlassTabs
                aria-label="右栏模式"
                size="sm"
                value={rightTab}
                onValueChange={setRightTab}
                options={[
                  { value: 'verdict' as const, label: '研判结论' },
                  { value: 'anchors' as const, label: `信源原文 (${cluster.sources.length})` },
                ]}
                className="bg-[var(--segment-track)]"
                highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
              />

            </>
          }
          footer={
            activeSuggested ? (
              <div>
                <div className="gn-meta flex items-center justify-between gap-2 text-[var(--ink-muted)]">
                  <span className="font-semibold text-[var(--ink)]">
                    待记录预测 ({safeCapsuleIdx + 1}/{suggestedTotal})
                  </span>
                  <div className="flex items-center gap-1">
                    {suggestedTotal > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="上一条预测"
                          onClick={() => selectCapsuleIndex(safeCapsuleIdx - 1)}
                          className="grid size-6 cursor-pointer place-items-center rounded-[6px] border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--rule-strong)] hover:text-[var(--ink)] active:scale-95"
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label="下一条预测"
                          onClick={() => selectCapsuleIndex(safeCapsuleIdx + 1)}
                          className="grid size-6 cursor-pointer place-items-center rounded-[6px] border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--rule-strong)] hover:text-[var(--ink)] active:scale-95"
                        >
                          <ChevronRight size={13} />
                        </button>
                      </>
                    )}
                    <span className="ml-1 tabular-nums text-[var(--ink-subtle)]">
                      {debate.modelUsed}
                    </span>
                  </div>
                </div>

                <div className="mt-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
                  <p className="gn-caption line-clamp-2 font-medium leading-[1.45] text-[var(--ink)]">
                    {activeSuggested.claim}
                  </p>
                  <p className="gn-meta mt-0.5 line-clamp-1 text-[var(--ink-subtle)]">
                    核验标准：{activeSuggested.checkCriteria}
                  </p>
                </div>

                <DuePresetPicker
                  compact
                  preset={duePreset}
                  customValue={customDueAt}
                  onPresetChange={setDuePreset}
                  onCustomValueChange={setCustomDueAt}
                />

                <div className="mt-2.5">
                  <GlassSlideToConfirm
                    cursorLight={false}
                    hint={false}
                    disabled={!isDuePresetValid(duePreset, customDueAt)}
                    size="md"
                    fillClassName="bg-[var(--accent)] text-[var(--surface)]"
                    pendingLabel="记录中…"
                    successLabel="已记入预测复盘"
                    resetAfter={1600}
                    onConfirm={() => {
                      if (!isDuePresetValid(duePreset, customDueAt)) throw new Error('请选择有效的到期时间')
                      onSaveCapsule({
                        clusterId: cluster.id,
                        clusterHeadline: cluster.headline,
                        originMode: 'debate',
                        claim: activeSuggested.claim,
                        checkCriteria: activeSuggested.checkCriteria,
                        confidenceLabel: isDemoDebate
                          ? '演示建议 · 置信度未评估'
                          : '模型研判建议 · 待核验',
                        modelUsed: debate.modelUsed,
                        dueAt: resolveDueAt(duePreset, customDueAt),
                      })
                    }}
                  >
                    滑动确认 · 记入预测复盘
                  </GlassSlideToConfirm>
                </div>
              </div>
            ) : null
          }
        >
          {debateRuns.length > 0 && (
            <section className="mb-4 border-b border-[var(--rule)] pb-3" aria-label="研判运行历史">
              <div className="flex items-center justify-between gap-2">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">最近运行</h2>
                <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{debateRuns.length} 条</span>
              </div>
              <div className="mt-2 space-y-1.5">
                {debateRuns.slice(0, 6).map((run) => {
                  const completed = run.status === 'completed'
                  return (
                    <div key={run.id} className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="gn-meta truncate font-medium text-[var(--ink)]">{run.model}</span>
                        <span className={cn('gn-meta shrink-0', completed ? 'text-[var(--pine)]' : run.status === 'failed' ? 'text-[var(--vermilion)]' : 'text-[var(--ink-subtle)]')}>
                          {completed ? '已完成' : run.status === 'failed' ? '失败' : '进行中'}
                        </span>
                      </div>
                      <div className="gn-meta mt-1 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                        <span>{new Date(run.completedAt ?? run.startedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        <span>{run.durationMs == null ? '—' : `${(run.durationMs / 1000).toFixed(1)}s`}</span>
                      </div>
                      {run.status === 'failed' && <p className="gn-meta mt-1 line-clamp-2 text-[var(--vermilion)]">{run.errorCode ?? 'provider_request'} · {run.errorMessage ?? '研判失败'}</p>}
                      {completed && onRestoreDebateRun && (
                        <EditorialButton variant="ghost" size="sm" className="mt-1.5 px-1.5" onClick={() => onRestoreDebateRun(run)}>
                          恢复此结果
                        </EditorialButton>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {rightTab === 'verdict' ? (
            <div className="divide-y divide-[var(--rule)]">
              <section className="py-3.5 first:pt-1">
                <h2 className="gn-caption font-semibold text-[var(--pine)]">基本共识</h2>
                <ul className="gn-ui mt-2 space-y-1.5 leading-[1.6] text-[var(--ink)]">
                  {debate.verdict.consensus.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-[var(--pine)]">•</span>
                      <span>{renderCitations(item, cluster.sources, jumpToSource)}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="py-3.5">
                <h2 className="gn-caption font-semibold text-[var(--vermilion)]">核心分歧与风险</h2>
                <ul className="gn-ui mt-2 space-y-1.5 leading-[1.6] text-[var(--ink)]">
                  {debate.verdict.coreDivergences.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="text-[var(--vermilion)]">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="py-3.5">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">未来 72 小时可能走向</h2>
                <div className="mt-2 divide-y divide-[var(--rule)]">
                  {debate.verdict.branches72h.map((branch) => (
                    <div key={branch.title} className="py-2.5 first:pt-1 last:pb-0">
                      <div className="gn-ui flex items-center justify-between gap-2 font-semibold text-[var(--ink)]">
                        <span>{renderCitations(branch.title, cluster.sources, jumpToSource)}</span>
                        <span className="gn-meta shrink-0 rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent)] tabular-nums">
                          {branch.probabilityRange}
                        </span>
                      </div>
                      <p className="gn-caption mt-1 leading-[1.55] text-[var(--ink-muted)]">
                        观察信号：{renderCitations(branch.triggerSignal, cluster.sources, jumpToSource)}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="pt-3.5 pb-1">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">选择要记录的预测</h2>
                <div className="mt-2 space-y-1.5">
                  {debate.suggestedCapsules.map((cap, idx) => {
                    const checked = idx === safeCapsuleIdx
                    return (
                      <button
                        key={cap.claim}
                        ref={(el) => {
                          capsuleOptionRefs.current[idx] = el
                        }}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => setSelectedCapsuleIdx(idx)}
                        className={cn(
                          'relative block w-full cursor-pointer rounded-[var(--r-md)] border px-3.5 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150 active:scale-[0.995]',
                          checked
                            ? 'border-[var(--accent-border)] bg-[var(--sheet)] shadow-[var(--shadow-card)] ring-1 ring-[var(--accent-border)]'
                            : 'border-transparent bg-transparent hover:border-[var(--rule)] hover:bg-[var(--surface)]/70',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="gn-ui font-medium leading-[1.5] text-[var(--ink)]">
                            {cap.claim}
                          </div>
                          {checked && (
                            <span
                              aria-hidden
                              className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--accent)]"
                            />
                          )}
                        </div>
                        <div className="gn-meta mt-1 text-[var(--ink-subtle)]">
                          核验标准：{cap.checkCriteria}
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>
          ) : (
            <div className="divide-y divide-[var(--rule)]">
              {cluster.sources.map((src) => {
                const highlighted = highlightedSourceId === src.id
                return (
                  <article
                    key={src.id}
                    data-source-id={src.id}
                    ref={(el) => {
                      anchorRefs.current[src.id] = el
                    }}
                    className={cn(
                      'py-3.5 first:pt-1 transition-[border-color,background-color,box-shadow]',
                      highlighted &&
                        '-mx-1 rounded-[var(--r-sm)] bg-[var(--accent-soft)]/70 px-3 ring-1 ring-[var(--accent-border)]',
                    )}
                  >
                    <div className="gn-meta flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--accent)] tabular-nums">{formatCitationLabel(src.id, cluster.sources)}</span>
                        <PlatformBadge platform={src.platform} label={src.platform === 'rss' ? src.sourceLabel : undefined} size="sm" />
                      </div>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(src.url)}
                        className="inline-flex min-h-6 cursor-pointer items-center gap-1 rounded-[var(--r-xs)] px-2 py-0.5 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)]"
                      >
                        <span>原文</span>
                        <ExternalLink size={12} />
                      </button>
                    </div>
                    <h3 className="gn-ui mt-1.5 font-semibold text-[var(--ink)]">{src.title}</h3>
                    <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">{src.excerpt}</p>
                  </article>
                )
              })}
            </div>
          )}

        </RailColumn>
      }
    />
  )
}

function DebateRoundSection({
  title,
  messages,
  nameById,
  onJumpSource,
  sources,
}: {
  title: string
  messages: DebateMessage[]
  nameById: Map<string, string>
  onJumpSource: (id: string) => void
  sources: TopicCluster['sources']
}) {
  if (messages.length === 0) return null

  return (
    <div className="mt-6">
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
        {title}
      </h2>

      <div className="divide-y divide-[var(--rule)]">
        {messages.map((msg) => {
          const isSkeptic = msg.stanceSide === 'skeptic'
          const isConstructive = msg.stanceSide === 'constructive'
          const replyTarget = msg.replyToMessageId ? nameById.get(msg.replyToMessageId) : undefined

          return (
            <article key={msg.id} className="gn-row-py relative">
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'gn-meta grid size-6 place-items-center rounded-[var(--r-xs)] font-semibold',
                      isSkeptic
                        ? 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]'
                        : isConstructive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                    )}
                  >
                    {observerInitial(msg.observerRole)}
                  </span>
                  <strong className="font-semibold text-[var(--ink)]">{msg.observerName}</strong>
                  <span
                    className={cn(
                      'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5 font-medium',
                      isSkeptic
                        ? 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]'
                        : isConstructive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                    )}
                  >
                    {msg.stanceTag}
                  </span>
                  {replyTarget && (
                    <span className="gn-meta text-[var(--ink-subtle)]">↳ 回应 {replyTarget}</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 tabular-nums">
                  {msg.citedSourceIds.map((srcId) => (
                    <button
                      key={srcId}
                      type="button"
                      data-source-id={srcId}
                      onClick={() => onJumpSource(srcId)}
                      className="gn-meta inline-flex min-h-6 cursor-pointer items-center rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft-hover)] active:scale-95"
                    >
                      {formatCitationLabel(srcId, sources)}
                    </button>
                  ))}
                </div>
              </div>

              <p className="gn-body mt-2 pl-8 text-[var(--ink)]">
                {renderCitations(msg.content, sources, onJumpSource)}
              </p>
            </article>
          )
        })}
      </div>
    </div>
  )
}
