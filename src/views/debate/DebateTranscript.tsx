import { topicHeatScore } from '@/core/r29-source-metrics'
import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TopicSelect } from '@/components/common/TopicSelect'
import { formatCitationLabel, resolveDistinctSummary } from '@/lib/editorial-display'
import { StateLine } from '@/components/common/PaneState'
import type { DebateMessage, TopicCluster } from '@/contracts/glassnews'
import { observerInitial } from '@/lib/format'
import { cn } from '@/lib/utils'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { DebateViewProps } from './debate-types'
import { renderCitations } from './debate-citations'

const ROUND_TITLES: Record<number, string> = {
  get 1() { return tr('aiDesk.round1OpinionsFromEach') },
  get 2() { return tr('aiDesk.round2SupplementsAndQuestions') },
  get 3() { return tr('aiDesk.round3CrossResponse') },
}

/** The discussion itself: topic, run details, a failed run and every round. */
export function DebateTranscript({
  clusters, cluster, debate, messages, wide, isDemoDebate, totalRounds, onSelectCluster, onRunDebate, debateRunning, debateError,
  onOpenModelSettings, needsModelSetup, modelPrecheckBlocked, modelPrecheckReason, onOpenSwarm, onJumpSource,
}: Pick<DebateViewProps, 'clusters' | 'cluster' | 'debate' | 'onSelectCluster' | 'onRunDebate' | 'debateRunning' | 'debateError'
  | 'onOpenModelSettings' | 'needsModelSetup' | 'modelPrecheckBlocked' | 'modelPrecheckReason' | 'onOpenSwarm'> & {
  messages: DebateMessage[]
  wide: boolean
  isDemoDebate: boolean
  totalRounds: number
  onJumpSource: (id: string) => void
}) {
  const { t } = useI18n()
  const mainScrollRef = useRef<HTMLDivElement | null>(null)
  const score = topicHeatScore(cluster.heatIndex)
  const summary = resolveDistinctSummary(cluster.headline, cluster.neutralSummary)
  const roundSections = Array.from({ length: totalRounds }, (_, index) => index + 1)
  const observerCount = new Set(messages.map((m) => m.observerRole)).size
  const nameById = new Map(messages.map((m) => [m.id, m.observerName]))

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={mainScrollRef} className="gn-section-py min-h-0 flex-1 overflow-y-auto px-8 pb-8">
      <div className={cn(wide && 'mx-auto w-full max-w-[840px]')}>
        <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster}
          action={<AddToDossierButton itemKind="topic" entityId={cluster.id} title={cluster.headline} compact />} />
        {(modelPrecheckBlocked || needsModelSetup) && (
          <div className="mb-3">
            <StateLine kind="stale" title={t('r31.aiDesk.modelNotReady')}
              action={onOpenModelSettings && <EditorialButton size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>}>
              {modelPrecheckReason === 'credential_missing' ? t('aiDesk.modelCredentialMissingPrecheck') : t('aiDesk.modelProviderUnavailablePrecheck')}
            </StateLine>
          </div>
        )}
        <div className="gn-caption flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
          <span>
            {isDemoDebate ? t('aiDesk.demonstrationResearchAndJudgment') : t('aiDesk.modelResearchAndJudgment')}{' '}{t('aiDesk.model')}{' '}<strong className="font-medium text-[var(--ink)]">{debate.modelUsed}</strong>{' '}{t('aiDesk.timeConsuming')}{' '}
            {(debate.durationMs / 1000).toFixed(1)}s · {observerCount}{' '}{t('aiDesk.perspective')}{' '}{totalRounds}{' '}{t('aiDesk.discussionRound')}</span>
          <div className="flex items-center gap-2">
            {onOpenSwarm && (
              <EditorialButton variant="secondary" size="sm" onClick={onOpenSwarm}>{t('aiDesk.bringingInTrendDeduction')}</EditorialButton>
            )}
            {onRunDebate && <EditorialButton variant="secondary" size="sm" onClick={onRunDebate} disabled={debateRunning || modelPrecheckBlocked}>{debateRunning ? t('aiDesk.underReview') : t('aiDesk.rerunTheStudy')}</EditorialButton>}
          </div>
        </div>
        {debateError && (
          <div className="mt-3">
            <StateLine kind="error" title={t('r31.aiDesk.runFailed')} action={<>
              {onRunDebate && <EditorialButton size="sm" onClick={onRunDebate} disabled={debateRunning || modelPrecheckBlocked}>{t('common.retry')}</EditorialButton>}
              {onOpenModelSettings && /credential_missing|密钥|未配置|模型/i.test(debateError) && (
                <EditorialButton size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>
              )}
            </>}>{debateError}</StateLine>
          </div>
        )}

        <h1 className="font-editorial gn-view-title mt-3 font-semibold tracking-[-0.025em] text-[var(--ink)]">
          {cluster.headline}
        </h1>
        {score !== undefined && <span className="gn-meta text-[var(--ink-muted)]">{t('r29.heat.topic', { score })}</span>}
        {summary && <p className="gn-body mt-2.5 text-[var(--ink-muted)]">{summary}</p>}

        {roundSections.map((roundNo) => (
          <DebateRoundSection
            key={roundNo}
            title={ROUND_TITLES[roundNo] ?? t('aiDesk.roundAdditionalDiscussion', { roundNo })}
            messages={messages.filter((m) => m.round === roundNo)}
            nameById={nameById}
            onJumpSource={onJumpSource}
            sources={cluster.sources}
          />
        ))}
      </div>
    </div>
    <ScrollToTopButton scrollRef={mainScrollRef} resetKey={cluster.id} />
    </div>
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
  const { t } = useI18n()
  if (messages.length === 0) return null

  return (
    <div className="mt-6">
      <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
        {title}
      </h2>

      <div className="divide-y divide-[var(--rule)]">
        {messages.map((msg) => {
          const replyTarget = msg.replyToMessageId ? nameById.get(msg.replyToMessageId) : undefined

          return (
            <article key={msg.id} className="gn-row-py relative">
              <div className="gn-caption flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="gn-meta grid size-6 place-items-center rounded-[var(--r-xs)] bg-[var(--surface-subtle)] font-semibold text-[var(--ink-muted)]">
                    {observerInitial(msg.observerRole)}
                  </span>
                  <strong className="font-semibold text-[var(--ink)]">{msg.observerName}</strong>
                  <span className="gn-meta rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium text-[var(--ink-muted)]">
                    {msg.stanceTag}
                  </span>
                  {replyTarget && (
                    <span className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.reply')}{' '}{replyTarget}</span>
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
