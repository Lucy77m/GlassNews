import { useRef, useState } from 'react'
import { defaultCustomDueLocalValue } from '@/lib/due-preset'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { DebateRunHistory } from '@/components/common/DebateRunHistory'
import { PaneState } from '@/components/common/PaneState'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { DebateMessage, DebateSession } from '@/contracts/glassnews'
import type { ReviewDuePresetId } from '@/lib/review-queue'
import { AnalysisUnavailable } from '@/components/common/AnalysisUnavailable'
import { useI18n } from '@/i18n/useI18n'
import type { DebateViewProps, RightPanelTab } from './debate-types'
import { DebateTranscript } from './DebateTranscript'
import { DebateFollowUp } from './DebateFollowUp'
import { DebateForecastForm } from './DebateForecastForm'
import { DebateResult } from './DebateResult'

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
            onReloadDebateRuns={props.onReloadDebateRuns}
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
  debateRuns,
  onRestoreDebateRun,
  onReloadDebateRuns,
  onOpenModelSettings,
  maxRounds = 2,
  needsModelSetup,
  modelPrecheckBlocked = false,
  modelPrecheckReason,
  onOpenSwarm,
}: DebateViewProps) {
  const { t } = useI18n()
  const [rightTab, setRightTab] = useState<RightPanelTab>('verdict')
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null)
  const [selectedCapsuleIdx, setSelectedCapsuleIdx] = useState(0)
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
          <section aria-label={t('aiDesk.multiPartyResearchAndJudgment')} className="gn-sheet h-full">
            <PaneState kind="empty" title={t('aiDesk.thereAreCurrentlyNoResearch')}
              action={<EditorialButton variant="primary" onClick={onResetDomain}>{t('aiDesk.returnToAllAreas')}</EditorialButton>}>
              {t('aiDesk.switchBackToAllFields')}
            </PaneState>
          </section>
        }
        rail={null}
      />
    )
  }

  const extraMessages = extraMessagesByCluster[cluster.id] ?? []
  const allMessages = [...debate.messages, ...extraMessages]
  const isDemoDebate = debate.isDemo ?? debate.id.startsWith('debate-')
  const observedMaxRound = allMessages.reduce((max, m) => Math.max(max, m.round), 1)
  const totalRounds = Math.min(3, Math.max(observedMaxRound, maxRounds, 2))

  const jumpToSource = (sourceId: string) => {
    onExpandRightRail?.()
    setRightTab('anchors')
    setHighlightedSourceId(sourceId)
    window.setTimeout(() => {
      anchorRefs.current[sourceId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 100)
  }

  const askFollowUp = (question: string) => {
    const userMsg: DebateMessage = {
      id: `${cluster.id}-ask-${Date.now()}`,
      observerRole: 'public',
      observerName: t('aiDesk.myQuestion'),
      stanceTag: t('aiDesk.ask'),
      stanceSide: 'neutral',
      content: question,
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
      content: t('aiDesk.simulationDemonstrationTheQueryHas', { trimmed: question }),
      citedSourceIds: [],
      round: 2,
    }
    setExtraMessagesByCluster((prev) => ({
      ...prev,
      [cluster.id]: [...(prev[cluster.id] ?? []), userMsg, replyMsg],
    }))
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
          aria-label={t('aiDesk.multiPartyResearchAndJudgment')}
          className="gn-sheet flex h-full flex-col overflow-hidden"
        >
          <DebateTranscript {...{ clusters, cluster, debate, messages: allMessages, wide: rightRailCollapsed, isDemoDebate, totalRounds,
            onSelectCluster, onRunDebate, debateRunning, debateError, onOpenModelSettings, needsModelSetup, modelPrecheckBlocked,
            modelPrecheckReason, onOpenSwarm }} onJumpSource={jumpToSource} />

          {isDemoDebate && <DebateFollowUp wide={rightRailCollapsed} onAsk={askFollowUp} />}
        </section>
      }
      rail={
        <RailColumn
          ariaLabel={t('aiDesk.conclusionAndSourceReferenceColumn')}
          header={
            <SegmentedControl
              compact
              ariaLabel={t('aiDesk.rightColumnMode')}
              value={rightTab}
              onChange={setRightTab}
              options={[
                { value: 'verdict' as const, label: t('aiDesk.researchAndJudgmentConclusion') },
                { value: 'anchors' as const, label: t('aiDesk.sourceText', { length: cluster.sources.length }) },
              ]}
            />
          }
          footer={
            activeSuggested ? (
              <DebateForecastForm {...{ safeCapsuleIdx, suggestedTotal, selectCapsuleIndex, debate, activeSuggested, duePreset, customDueAt, setDuePreset, setCustomDueAt, onSaveCapsule, cluster, isDemoDebate }} />
            ) : null
          }
        >
          <DebateRunHistory runs={debateRuns} onRestore={onRestoreDebateRun} onReload={onReloadDebateRuns} className="mb-4 border-b pb-3" />

          <DebateResult {...{ rightTab, debate, cluster, jumpToSource, safeCapsuleIdx, capsuleOptionRefs, setSelectedCapsuleIdx, highlightedSourceId, anchorRefs }} />

        </RailColumn>
      }
    />
  )
}
