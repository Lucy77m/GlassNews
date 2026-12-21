import { topicHeatScore } from '@/core/r29-source-metrics'
import { useEffect, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ChevronLeft, ChevronRight, ExternalLink, Send } from 'lucide-react'
import { DuePresetPicker } from '@/components/common/DuePresetPicker'
import { defaultCustomDueLocalValue, resolveDueAt, isDuePresetValid } from '@/lib/due-preset'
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
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'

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
  /** R29：当前研判槽位非 Ollama 且未配置密钥时预检禁用。 */
  modelPrecheckBlocked?: boolean
  modelPrecheckReason?: string
  /** R10 研判 → 推演接力：把本议题的研判结论带进趋势推演的群体建模。 */
  onOpenSwarm?: () => void
}

type RightPanelTab = 'verdict' | 'anchors'

function renderCitations(text: string, sources: TopicCluster['sources'], onJumpSource: (id: string) => void) {
  const seen = new Map<string, number>()
  return text.split(/(\[src_[\w-]+\])/g).map((part) => {
    if (!/^\[src_[\w-]+\]$/.test(part)) return part
    const id = part.slice(1, -1)
    const label = formatCitationLabel(id, sources)
    if (label === '[S#]') return label
    const occurrence = seen.get(id) ?? 0
    seen.set(id, occurrence + 1)
    return (
      <button key={`${id}-${occurrence}`} type="button" data-source-id={id}
        onClick={() => onJumpSource(id)} className="gn-meta text-[var(--accent)] hover:underline">{label}</button>
    )
  })
}

const ROUND_TITLES: Record<number, string> = {
  get 1() { return tr('aiDesk.round1OpinionsFromEach') },
  get 2() { return tr('aiDesk.round2SupplementsAndQuestions') },
  get 3() { return tr('aiDesk.round3CrossResponse') },
}

export function DebateView(props: Omit<DebateViewProps, 'debate'> & { debate?: DebateSession }) {
  const { t } = useI18n()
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
            actionLabel={props.debateRunning ? t('aiDesk.underReview') : t('aiDesk.startRealResearchAndJudgment')}
            actionDisabled={props.debateRunning || Boolean(props.modelPrecheckBlocked)}
            error={props.debateError}
            onOpenModelSettings={props.onOpenModelSettings}
            needsModelSetup={props.needsModelSetup}
            modelBlocked={props.modelPrecheckBlocked}
            modelBlockedReason={props.modelPrecheckReason}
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
  modelPrecheckBlocked = false,
  modelPrecheckReason,
  onOpenSwarm,
}: DebateViewProps) {
  const { t } = useI18n()
  const mainScrollRef = useRef<HTMLDivElement | null>(null)
  const [rightTab, setRightTab] = useState<RightPanelTab>('verdict')
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null)
  const [selectedCapsuleIdx, setSelectedCapsuleIdx] = useState(0)
  const [followUpInput, setFollowUpInput] = useState('')
  const [duePreset, setDuePreset] = useState<ReviewDuePresetId>('72h')
  const [customDueAt, setCustomDueAt] = useState(() => defaultCustomDueLocalValue(3))
  const [extraMessagesByCluster, setExtraMessagesByCluster] = useState<Record<string, DebateMessage[]>>({})
  const anchorRefs = useRef<Record<string, HTMLElement | null>>({})
  const capsuleOptionRefs = useRef<Array<HTMLButtonElement | null>>([])

  const [prevClusterId, setPrevClusterId] = useState(cluster.id)
  if (prevClusterId !== cluster.id) {
    setPrevClusterId(cluster.id)
    setSelectedCapsuleIdx(0)
    setHighlightedSourceId(null)
  }

  if (clusters.length === 0) {
    return (
      <SplitWorkspace railPosition="right"
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label={t('aiDesk.multiPartyResearchAndJudgment')}
            className="gn-sheet flex h-full items-center justify-center p-8 text-center"
          >
            <div className="max-w-md">
              <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('aiDesk.thereAreCurrentlyNoResearch')}</h1>
              <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('aiDesk.switchBackToAllFields')}</p>
              <div className="mt-5 flex justify-center">
                <EditorialButton variant="primary" size="md" onClick={onResetDomain}>{t('aiDesk.returnToAllAreas')}</EditorialButton>
              </div>
            </div>
          </section>
        }
        rail={
          <RailColumn ariaLabel={t('aiDesk.conclusionAndSourceReferenceColumn')}>
            <div className="gn-panel p-4 text-center gn-caption text-[var(--ink-subtle)]">{t('aiDesk.clearingTheFieldFilterRestores')}</div>
          </RailColumn>
        }
      />
    )
  }

  const score = topicHeatScore(cluster.heatIndex)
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
      observerName: t('aiDesk.myQuestion'),
      stanceTag: t('aiDesk.ask'),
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
      observerName: t('aiDesk.simulationDemonstrationAssistant'),
      stanceTag: t('aiDesk.simulationDemonstration'),
      stanceSide: 'skeptic',
      replyToMessageId: userMsg.id,
      content: t('aiDesk.simulationDemonstrationTheQueryHas', { trimmed }),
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

  const renderDebateActions = () => (
    <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/65 px-8 py-3">
      <div
        className={cn(
          'flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--input-border)] bg-[var(--surface)] py-1 pr-1.5 pl-3.5 shadow-[var(--shadow-card)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-focus-ring)]',
          rightRailCollapsed && 'mx-auto w-full max-w-[840px]',
        )}
      >
        <input
          type="text"
          aria-label={t('aiDesk.enterTheQuestionContent')}
          value={followUpInput}
          onChange={(e) => setFollowUpInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter') handleFollowUp()
          }}
          placeholder={t('aiDesk.localDemonstrationNoModelCall')}
          className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
        />
        <EditorialButton
          variant="primary"
          size="sm"
          aria-label={t('aiDesk.submitAFollowUpQuestion')}
          icon={<Send size={13} />}
          disabled={!followUpInput.trim()}
          onClick={handleFollowUp}
        >{t('aiDesk.demonstrationAndQuestioning')}</EditorialButton>
      </div>
    </div>
  )

  const renderTranscript = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={mainScrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-8">
      <div className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[840px]')}>
        <TopicSelect clusters={clusters} cluster={cluster} onSelect={onSelectCluster} />
        <div className="mb-2 flex justify-end">
          <AddToDossierButton itemKind="topic" entityId={cluster.id} title={cluster.headline} compact />
        </div>
        {modelPrecheckBlocked && (
          <div className="mb-2 flex flex-wrap items-center gap-2" role="alert">
            <p className="gn-caption text-[var(--amber)]">
              {modelPrecheckReason === 'credential_missing'
                ? t('aiDesk.modelCredentialMissingPrecheck')
                : t('aiDesk.modelProviderUnavailablePrecheck')}
            </p>
            {onOpenModelSettings && (
              <EditorialButton variant="primary" size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>
            )}
          </div>
        )}
        {needsModelSetup && onOpenModelSettings && (
          <p className="gn-meta mb-2 text-[var(--ink-muted)]">
            <button type="button" className="text-[var(--accent)] hover:underline" onClick={onOpenModelSettings}>{t('aiDesk.configureModel')}</button>
            {' '}{t('aiDesk.aNewStudyCanThen')}</p>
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
          <div className="mt-2 flex flex-wrap items-center gap-2" role="alert">
            <p className="gn-caption text-[var(--vermilion)]">{debateError}</p>
            {onOpenModelSettings && /credential_missing|密钥|未配置|模型/i.test(debateError) && (
              <EditorialButton variant="secondary" size="sm" onClick={onOpenModelSettings}>{t('common.goToSettingsModelConfiguration')}</EditorialButton>
            )}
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
            messages={allMessages.filter((m) => m.round === roundNo)}
            nameById={nameById}
            onJumpSource={jumpToSource}
            sources={cluster.sources}
          />
        ))}
      </div>
    </div>
    <ScrollToTopButton scrollRef={mainScrollRef} resetKey={cluster.id} />
    </div>
  )

  return (
    <SplitWorkspace railPosition="right"
      collapsed={rightRailCollapsed}
      main={
        <section
          aria-label={t('aiDesk.multiPartyResearchAndJudgment')}
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          {renderTranscript()}

          {renderDebateActions()}
        </section>
      }
      rail={
        <RailColumn
          ariaLabel={t('aiDesk.conclusionAndSourceReferenceColumn')}
          header={
            <>
              <GlassTabs
                aria-label={t('aiDesk.rightColumnMode')}
                size="sm"
                value={rightTab}
                onValueChange={setRightTab}
                options={[
                  { value: 'verdict' as const, label: t('aiDesk.researchAndJudgmentConclusion') },
                  { value: 'anchors' as const, label: t('aiDesk.sourceText', { length: cluster.sources.length }) },
                ]}
                className="bg-[var(--segment-track)]"
                highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
              />

            </>
          }
          footer={
            activeSuggested ? (
              renderDebateBudget({ t, safeCapsuleIdx, suggestedTotal, selectCapsuleIndex, debate, activeSuggested, duePreset, customDueAt, setDuePreset, setCustomDueAt, onSaveCapsule, cluster, isDemoDebate })
            ) : null
          }
        >
          {renderPastDebates({ debateRuns, t, onRestoreDebateRun })}

          {renderDebateResult({ rightTab, t, debate, cluster, jumpToSource, safeCapsuleIdx, capsuleOptionRefs, setSelectedCapsuleIdx, highlightedSourceId, anchorRefs })}

        </RailColumn>
      }
    />
  )
}

function renderDebateBudget({
  t,
  safeCapsuleIdx,
  suggestedTotal,
  selectCapsuleIndex,
  debate,
  activeSuggested,
  duePreset,
  customDueAt,
  setDuePreset,
  setCustomDueAt,
  onSaveCapsule,
  cluster,
  isDemoDebate,
}: {
  t: ReturnType<typeof useI18n>['t']
  safeCapsuleIdx: number
  suggestedTotal: number
  selectCapsuleIndex: (nextIdx: number) => void
  debate: DebateSession
  activeSuggested: { claim: string; dueAt: string; checkCriteria: string; }
  duePreset: ReviewDuePresetId
  customDueAt: string
  setDuePreset: React.Dispatch<React.SetStateAction<ReviewDuePresetId>>
  setCustomDueAt: React.Dispatch<React.SetStateAction<string>>
  onSaveCapsule: (capsule: Omit<PredictionCapsule, "id" | "status" | "createdAt">) => void
  cluster: DebateViewProps['cluster']
  isDemoDebate: boolean
}) {
  return (
    <div>
      <div className="gn-meta flex items-center justify-between gap-2 text-[var(--ink-muted)]">
        <span className="font-semibold text-[var(--ink)]">{t('aiDesk.forecastToBeRecorded')}{safeCapsuleIdx + 1}/{suggestedTotal})
        </span>
        <div className="flex items-center gap-1">
          {suggestedTotal > 1 && (
            <>
              <button
                type="button"
                aria-label={t('aiDesk.previousPrediction')}
                onClick={() => selectCapsuleIndex(safeCapsuleIdx - 1)}
                className="grid size-6 cursor-pointer place-items-center rounded-[6px] border border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] transition-colors hover:border-[var(--rule-strong)] hover:text-[var(--ink)] active:scale-95"
              >
                <ChevronLeft size={13} />
              </button>
              <button
                type="button"
                aria-label={t('aiDesk.nextPrediction')}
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
        <p className="gn-meta mt-0.5 line-clamp-1 text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards')}{activeSuggested.checkCriteria}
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
          pendingLabel={t('aiDesk.recording')}
          successLabel={t('common.alreadyIncludedInTheForecast')}
          resetAfter={1600}
          onConfirm={() => {
            if (!isDuePresetValid(duePreset, customDueAt)) throw new Error(t('common.pleaseSelectAValidExpiry'))
            onSaveCapsule({
              clusterId: cluster.id,
              clusterHeadline: cluster.headline,
              originMode: 'debate',
              claim: activeSuggested.claim,
              checkCriteria: activeSuggested.checkCriteria,
              confidenceLabel: isDemoDebate
                ? t('aiDesk.demoSuggestionsConfidenceNotEvaluated')
                : t('aiDesk.modelResearchAndJudgmentSuggestions'),
              modelUsed: debate.modelUsed,
              dueAt: resolveDueAt(duePreset, customDueAt),
            })
          }}
        >{t('aiDesk.swipeToConfirmRecordIn')}</GlassSlideToConfirm>
      </div>
    </div>
  )
}

function renderPastDebates({
  debateRuns,
  t,
  onRestoreDebateRun,
}: {
  debateRuns: BackendDebateRun[]
  t: ReturnType<typeof useI18n>['t']
  onRestoreDebateRun: ((run: BackendDebateRun) => void) | undefined
}) {
  return (
    debateRuns.length > 0 && (
      <section className="mb-4 border-b border-[var(--rule)] pb-3" aria-label={t('common.studyAndJudgeOperationHistory')}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('common.recentlyRun')}</h2>
          <span className="gn-meta tabular-nums text-[var(--ink-subtle)]">{debateRuns.length}{' '}{t('common.strip')}</span>
        </div>
        <div className="mt-2 space-y-1.5">
          {debateRuns.slice(0, 6).map((run) => {
            const completed = run.status === 'completed'
            return (
              <div key={run.id} className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="gn-meta truncate font-medium text-[var(--ink)]">{run.model}</span>
                  <span className={cn('gn-meta shrink-0', completed ? 'text-[var(--pine)]' : run.status === 'failed' ? 'text-[var(--vermilion)]' : 'text-[var(--ink-subtle)]')}>
                    {completed ? t('common.completed') : run.status === 'failed' ? t('common.fail') : t('common.inProgress')}
                  </span>
                </div>
                <div className="gn-meta mt-1 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                  <span>{new Date(run.completedAt ?? run.startedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  <span>{run.durationMs == null ? '—' : `${(run.durationMs / 1000).toFixed(1)}s`}</span>
                </div>
                {run.status === 'failed' && <p className="gn-meta mt-1 line-clamp-2 text-[var(--vermilion)]">{run.errorCode ?? 'provider_request'} · {run.errorMessage ?? t('common.researchAndJudgmentFailed')}</p>}
                {completed && onRestoreDebateRun && (
                  <EditorialButton variant="ghost" size="sm" className="mt-1.5 px-1.5" onClick={() => onRestoreDebateRun(run)}>{t('common.restoreThisResult')}</EditorialButton>
                )}
              </div>
            )
          })}
        </div>
      </section>
    )
  )
}

function renderDebateResult({
  rightTab,
  t,
  debate,
  cluster,
  jumpToSource,
  safeCapsuleIdx,
  capsuleOptionRefs,
  setSelectedCapsuleIdx,
  highlightedSourceId,
  anchorRefs,
}: {
  rightTab: RightPanelTab
  t: ReturnType<typeof useI18n>['t']
  debate: DebateSession
  cluster: DebateViewProps['cluster']
  jumpToSource: (sourceId: string) => void
  safeCapsuleIdx: number
  capsuleOptionRefs: React.RefObject<(HTMLButtonElement | null)[]>
  setSelectedCapsuleIdx: React.Dispatch<React.SetStateAction<number>>
  highlightedSourceId: string | null
  anchorRefs: React.RefObject<Record<string, HTMLElement | null>>
}) {
  return (
    rightTab === 'verdict' ? (
      <div className="divide-y divide-[var(--rule)]">
        <section className="py-3.5 first:pt-1">
          <h2 className="gn-caption font-semibold text-[var(--pine)]">{t('aiDesk.basicConsensus')}</h2>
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
          <h2 className="gn-caption font-semibold text-[var(--vermilion)]">{t('aiDesk.coreDifferencesAndRisks')}</h2>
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
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.whereTheNext72Hours')}</h2>
          <div className="mt-2 divide-y divide-[var(--rule)]">
            {debate.verdict.branches72h.map((branch) => (
              <div key={branch.title} className="py-2.5 first:pt-1 last:pb-0">
                <div className="gn-ui flex items-center justify-between gap-2 font-semibold text-[var(--ink)]">
                  <span>{renderCitations(branch.title, cluster.sources, jumpToSource)}</span>
                  <span className="gn-meta shrink-0 rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[var(--accent)] tabular-nums">
                    {branch.probabilityRange}
                  </span>
                </div>
                <p className="gn-caption mt-1 leading-[1.55] text-[var(--ink-muted)]">{t('aiDesk.observeTheSignal')}{renderCitations(branch.triggerSignal, cluster.sources, jumpToSource)}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="pt-3.5 pb-1">
          <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('aiDesk.selectForecastsToRecord')}</h2>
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
                  <div className="gn-meta mt-1 text-[var(--ink-subtle)]">{t('aiDesk.verificationStandards')}{cap.checkCriteria}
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
                  <span>{t('common.original')}</span>
                  <ExternalLink size={12} />
                </button>
              </div>
              <h3 className="gn-ui mt-1.5 font-semibold text-[var(--ink)]">{src.title}</h3>
              <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">{src.excerpt}</p>
            </article>
          )
        })}
      </div>
    )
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
