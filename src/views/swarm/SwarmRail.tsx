import { ExternalLink, MessageSquare, Plus, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassTabs } from '@/components/liquid-glass'
import type { SwarmCohortSnapshot, TopicCluster, WhatIfVariable } from '@/contracts/glassnews'
import type { BackendSwarmRun, SwarmPrediction } from '@/contracts/swarm'
import { openExternalUrl } from '@/lib/format'
import { cn } from '@/lib/utils'

export type SwarmRailTab = 'assumptions' | 'conclusion' | 'sources'

type SwarmRailProps = {
  tab: SwarmRailTab
  onTabChange: (tab: SwarmRailTab) => void
  cluster: TopicCluster
  snapshot: SwarmCohortSnapshot
  variables: WhatIfVariable[]
  checkedVarIds: string[]
  onToggleVariable: (id: string) => void
  notes: string[]
  customInput: string
  onCustomInputChange: (value: string) => void
  onAddNote: () => void
  onRemoveNote: (note: string) => void
  customError: string | null
  shockHour: 0 | 12 | 24
  onShockHourChange: (hour: 0 | 12 | 24) => void
  forkDisabled: boolean
  onInterview: (cohortId: string) => void
  runs: BackendSwarmRun[]
  activeRunId: string
  onSelectRun: (runId: string) => void
  brief: string
  summaryWarning?: string
  predictions: SwarmPrediction[]
  isFork: boolean
}

const SHOCK_OPTIONS: Array<0 | 12 | 24> = [0, 12, 24]

export function SwarmRail({
  tab,
  onTabChange,
  cluster,
  snapshot,
  variables,
  checkedVarIds,
  onToggleVariable,
  notes,
  customInput,
  onCustomInputChange,
  onAddNote,
  onRemoveNote,
  customError,
  shockHour,
  onShockHourChange,
  forkDisabled,
  onInterview,
  runs,
  activeRunId,
  onSelectRun,
  brief,
  summaryWarning,
  predictions,
  isFork,
}: SwarmRailProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <GlassTabs
        aria-label="推演右栏"
        size="sm"
        value={tab}
        onValueChange={(value) => onTabChange(value as SwarmRailTab)}
        options={[
          { value: 'assumptions', label: '假设与发言' },
          { value: 'conclusion', label: '分支与结论' },
          { value: 'sources', label: `信源依据 (${cluster.sources.length})` },
        ]}
        className="mb-3 bg-[var(--segment-track)]"
        highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'assumptions' && (
          <div className="space-y-4">
            <section>
              <div className="flex items-center justify-between gap-2">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">假设条件</h2>
                <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">
                  已选 {checkedVarIds.length + notes.length} 项
                </span>
              </div>
              <p className="gn-caption mt-1 text-[var(--ink-subtle)]">
                勾选可能发生的变化或补充自定义事件，然后在底部滑动确认分叉推演。
              </p>

              <ul className="mt-2.5 space-y-2 border-y border-[var(--rule)] py-2.5">
                {variables.map((variable) => {
                  const checked = checkedVarIds.includes(variable.id)
                  return (
                    <li key={variable.id}>
                      <label
                        className={cn(
                          'flex cursor-pointer items-start gap-2 rounded-[var(--r-xs)] px-1 py-1 transition-colors',
                          checked ? 'bg-[var(--accent-soft)]/60' : 'hover:bg-[var(--surface-tint)]/70',
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleVariable(variable.id)}
                          disabled={forkDisabled}
                          className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-[var(--accent)]"
                        />
                        <span className="min-w-0">
                          <span className="gn-caption block leading-[1.5] text-[var(--ink)]">
                            {variable.label}
                          </span>
                          {variable.impactSummary && (
                            <span className="gn-meta block text-[var(--ink-subtle)]">
                              预期影响：{variable.impactSummary}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
                {variables.length === 0 && (
                  <li className="gn-caption text-[var(--ink-subtle)]">
                    本次推演未生成预设条件，可直接补充自定义事件。
                  </li>
                )}
              </ul>

              <div className="mt-2.5 flex items-center gap-2">
                <input
                  type="text"
                  aria-label="输入自定义突发事件"
                  value={customInput}
                  onChange={(event) => onCustomInputChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return
                    if (event.key === 'Enter') onAddNote()
                  }}
                  disabled={forkDisabled}
                  placeholder="输入自定义事件（回车添加）"
                  className="gn-input gn-caption h-8 flex-1"
                />
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<Plus size={12} />}
                  onClick={onAddNote}
                  disabled={forkDisabled || !customInput.trim()}
                >
                  添加
                </EditorialButton>
              </div>
              {customError && <p className="gn-meta mt-1 text-[var(--vermilion)]">{customError}</p>}

              {notes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {notes.map((note) => (
                    <span
                      key={note}
                      className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] bg-[var(--accent-soft)] py-0.5 pr-1 pl-2 font-medium text-[var(--accent)]"
                    >
                      <span>+ {note}</span>
                      <button
                        type="button"
                        aria-label={`移除自定义条件：${note}`}
                        onClick={() => onRemoveNote(note)}
                        className="grid size-4 cursor-pointer place-items-center rounded-[4px] hover:bg-[var(--surface)]/80"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-3">
                <span className="gn-meta text-[var(--ink-subtle)]">分叉生效时刻</span>
                <div
                  role="group"
                  aria-label="分叉生效时刻"
                  className="gn-meta mt-1 flex items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--segment-track)] p-0.5 tabular-nums"
                >
                  {SHOCK_OPTIONS.map((hour) => (
                    <button
                      key={hour}
                      type="button"
                      aria-pressed={shockHour === hour}
                      disabled={forkDisabled}
                      onClick={() => onShockHourChange(hour)}
                      className={cn(
                        'min-h-6 flex-1 cursor-pointer rounded-[6px] px-2 py-0.5 transition-[background-color,color,box-shadow] duration-150',
                        shockHour === hour
                          ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                          : 'hover:text-[var(--ink)]',
                      )}
                    >
                      +{hour}h
                    </button>
                  ))}
                </div>
                <p className="gn-meta mt-1 text-[var(--ink-subtle)]">
                  早于该时刻的时间步直接继承基准结果，不重复消耗额度。
                </p>
              </div>
            </section>

            <section className="border-t border-[var(--rule)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">模拟群体发言</h2>
                <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                  模拟推演 · 非真实发言
                </span>
              </div>
              <div className="mt-2 space-y-2.5">
                {snapshot.syntheticPosts.map((post) => {
                  const cohort = snapshot.cohorts.find((item) => item.name === post.cohortName)
                  return (
                    <article key={post.id} className="border-l-2 border-[var(--rule-strong)] pl-2.5">
                      <div className="gn-meta flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-[var(--ink)]">
                          {post.personaName}
                        </span>
                        <span className="shrink-0 text-[var(--ink-subtle)] tabular-nums">
                          +{snapshot.stepHour}h
                        </span>
                      </div>
                      <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink)]">{post.content}</p>
                      {cohort && (
                        <button
                          type="button"
                          onClick={() => onInterview(cohort.id)}
                          className="gn-meta mt-1 inline-flex min-h-6 cursor-pointer items-center gap-1 font-medium text-[var(--accent)] hover:underline"
                        >
                          <MessageSquare size={11} /> 访谈该群体
                        </button>
                      )}
                    </article>
                  )
                })}
                {snapshot.syntheticPosts.length === 0 && (
                  <p className="gn-caption text-[var(--ink-subtle)]">
                    该时间步没有生成模拟发言，可在其他时间步查看。
                  </p>
                )}
              </div>
            </section>
          </div>
        )}

        {tab === 'conclusion' && (
          <div className="space-y-4">
            <section>
              <h2 className="gn-caption font-semibold text-[var(--ink)]">推演总评</h2>
              {summaryWarning && (
                <p
                  role="status"
                  className="gn-meta mt-1.5 rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-2 py-1 text-[var(--amber)]"
                >
                  总评已降级保留群体演化：{summaryWarning}
                </p>
              )}
              <p className="gn-caption mt-1.5 leading-[1.7] text-[var(--ink)]">
                {brief || '本次推演尚未生成总评。'}
              </p>
            </section>

            <section className="border-t border-[var(--rule)] pt-3">
              <h2 className="gn-caption font-semibold text-[var(--ink)]">可核验预测</h2>
              <ul className="mt-2 space-y-2">
                {predictions.map((prediction) => (
                  <li
                    key={prediction.claim}
                    className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2"
                  >
                    <p className="gn-caption font-medium leading-[1.5] text-[var(--ink)]">
                      {prediction.claim}
                    </p>
                    <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">
                      核验标准：{prediction.checkCriteria} · 置信度 {prediction.confidence}
                    </p>
                  </li>
                ))}
                {predictions.length === 0 && (
                  <li className="gn-caption text-[var(--ink-subtle)]">暂无可核验预测。</li>
                )}
              </ul>
            </section>

            <section className="border-t border-[var(--rule)] pt-3">
              <h2 className="gn-caption font-semibold text-[var(--ink)]">推演历史</h2>
              <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">
                分叉记录会保留父子关系，可对照基准趋势回看。
              </p>
              <ul className="mt-2 space-y-1.5">
                {runs.map((run) => (
                  <li key={run.id}>
                    <button
                      type="button"
                      aria-pressed={run.id === activeRunId}
                      onClick={() => onSelectRun(run.id)}
                      className={cn(
                        'w-full cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1.5 text-left transition-colors',
                        run.id === activeRunId
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]/60'
                          : 'border-[var(--rule)] bg-[var(--surface)] hover:border-[var(--rule-strong)]',
                      )}
                    >
                      <div className="gn-meta flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--ink)]">
                          {run.parentRunId ? `分叉 +${run.shockHour}h` : '基准趋势'}
                        </span>
                        <span className="text-[var(--ink-subtle)] tabular-nums">
                          {run.status === 'completed'
                            ? '已完成'
                            : run.status === 'aborted'
                              ? `已中止 · ${run.tokensUsed} tokens`
                              : run.status === 'running'
                                ? '进行中'
                                : '失败'}
                        </span>
                      </div>
                      <div className="gn-meta mt-0.5 truncate text-[var(--ink-subtle)] tabular-nums">
                        {new Date(run.startedAt).toLocaleString('zh-CN')} · {run.model}
                      </div>
                      {run.parentRunId && (
                        <div
                          className="gn-meta mt-0.5 truncate text-[var(--accent)]"
                          title={
                            run.doc?.fork
                              ? [
                                  ...(run.doc.fork.conditions ?? []),
                                  ...(run.doc.fork.notes ?? []).map((note) => `突发事件：${note}`),
                                ].join('、') || '未附加额外条件'
                              : '历史记录未保存分叉条件'
                          }
                        >
                          条件：
                          {run.doc?.fork
                            ? [
                                ...(run.doc.fork.conditions ?? []),
                                ...(run.doc.fork.notes ?? []).map((note) => `突发事件：${note}`),
                              ].join('、') || '未附加额外条件'
                            : '未记录'}
                        </div>
                      )}
                    </button>
                  </li>
                ))}
                {runs.length === 0 && (
                  <li className="gn-caption text-[var(--ink-subtle)]">还没有推演记录。</li>
                )}
              </ul>
            </section>

            {isFork && (
              <p className="gn-meta rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-1.5 text-[var(--ink-subtle)]">
                当前展示的是条件分叉结果，基准趋势与真实快照仍叠画在同一张图上用于对照。
              </p>
            )}
          </div>
        )}

        {tab === 'sources' && (
          <div className="divide-y divide-[var(--rule)]">
            <p className="gn-meta pb-2 text-[var(--ink-subtle)]">
              推演与访谈只能引用下列真实信源；引用不在名单内的 ID 会被拒绝。
            </p>
            {cluster.sources.map((source) => (
              <article key={source.id} className="py-2.5">
                <div className="gn-meta flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--accent)]">[{source.id.slice(0, 8)}]</span>
                  <button
                    type="button"
                    onClick={() => void openExternalUrl(source.url)}
                    className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                  >
                    原文 <ExternalLink size={11} />
                  </button>
                </div>
                <h3 className="gn-caption mt-1 font-semibold leading-[1.5] text-[var(--ink)]">
                  {source.title}
                </h3>
                <p className="gn-meta mt-0.5 line-clamp-2 text-[var(--ink-muted)]">{source.excerpt}</p>
              </article>
            ))}
            {cluster.sources.length === 0 && (
              <p className="gn-caption py-2 text-[var(--ink-subtle)]">该议题暂无可用信源。</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
