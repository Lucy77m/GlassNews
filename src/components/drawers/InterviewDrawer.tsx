import type { RegionTag } from '@/contracts/glassnews'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { Send, Trash2, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import type { SwarmFailedInterviewUsage, SwarmInterviewRecord } from '@/contracts/swarm'
import { resolveSwarmSlot } from '@/lib/swarm-engine'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import { useDesktopSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'

type InterviewDrawerProps = {
  cluster: TopicCluster
  cohort: SwarmCohortSnapshot['cohorts'][number]
  stepHour?: number
  activeVariables?: string[]
  /** 绑定到具体推演运行：问答会按 (run_id, cohort_id) 落盘。 */
  runId?: string
  exiting?: boolean
  onClose: () => void
}

const QUICK_QUESTIONS = [
  'modals.whatAreYouMostWorried',
  'modals.whatEvidenceWouldCauseYou',
  'modals.whatSignalIsMostLikely',
] as const

export function InterviewDrawer({
  cluster,
  cohort,
  stepHour = 24,
  activeVariables = [],
  runId,
  exiting = false,
  onClose,
}: InterviewDrawerProps) {
  const { t } = useI18n()

  const drawerRef = useRef<HTMLElement>(null)
  useDialogFocus(drawerRef, onClose)
  const { settings, credentials } = useDesktopSettings()
  const slot = resolveSwarmSlot(settings, credentials)

  const [question, setQuestion] = useState('')
  const [promptEstimate,setPromptEstimate]=useState<number>()
  const variables=JSON.stringify(activeVariables)
  useEffect(()=>{
    if(!runId || !slot.ready) return
    let live=true
    const timer=setTimeout(()=>{
      void getPlatformAdapter().swarm.ask({previewOnly:true,clusterId:cluster.id,runId,cohortId:cohort.id,
        question:question.trim()||'…',stepHour,activeVariables:JSON.parse(variables),providerId:slot.providerId,
        baseUrl:slot.baseUrl,model:slot.model,kind:slot.kind}).then(r=>{
          if(live) setPromptEstimate(r.promptEstimate)
        }).catch(()=>{if(live)setPromptEstimate(undefined)})
    },150)
    return ()=>{live=false;clearTimeout(timer)}
  },[cluster.id,runId,cohort.id,question,stepHour,variables,slot.ready,slot.providerId,slot.baseUrl,slot.model,slot.kind])
  const [history, setHistory] = useState<SwarmInterviewRecord[]>([])
  const [failedUsage, setFailedUsage] = useState<SwarmFailedInterviewUsage[]>([])
  const [asking, setAsking] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const askSeqRef = useRef(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const reload = useCallback(async () => {
    if (!runId) {
      setHistory([])
      setFailedUsage([])
      return
    }
    try {
      const rows = await getPlatformAdapter().swarm.listInterviews(runId, cohort.id)
      setHistory(rows)
    } catch {
      setHistory([])
    }
    try {
      const usage = await getPlatformAdapter().swarm.listFailedInterviewUsage(runId, cohort.id)
      setFailedUsage(usage)
    } catch {
      setFailedUsage([])
    }
  }, [cohort.id, runId])

  useEffect(() => {
    void reload()
  }, [reload])

  const cancelInterview = async () => {
    if (!runId || !asking || canceling) return
    setCanceling(true)
    try {
      const aborted = await getPlatformAdapter().swarm.abortInterview(runId, cohort.id)
      if (!aborted) {
        setError(t('modals.thereAreCurrentlyNoInterview'))
        setCanceling(false)
      }
    } catch {
      setError(t('modals.failedToCancelInterviewPlease'))
      setCanceling(false)
    }
  }

  const submitQuestion = async (raw?: string) => {
    const trimmed = (raw ?? question).trim()
    if (!trimmed || asking) return
    if (!runId) {
      setError(t('modals.thisGroupDoesNotHave'))
      return
    }
    if (!slot.ready) {
      setError(slot.reason ?? t('modals.interviewsRequireAvailableModelServices'))
      return
    }
    const seq = askSeqRef.current + 1
    askSeqRef.current = seq
    setAsking(true)
    setCanceling(false)
    setError(null)
    try {
      const result = await getPlatformAdapter().swarm.ask({
        clusterId: cluster.id,
        runId,
        cohortId: cohort.id,
        question: trimmed,
        stepHour,
        activeVariables,
        providerId: slot.providerId,
        baseUrl: slot.baseUrl,
        model: slot.model,
        kind: slot.kind,
      })
      if (askSeqRef.current !== seq) return
      if (!result.ok) {
        setError(result.error ?? t('modals.interviewRequestFailed'))
        await reload()
        return
      }
      setQuestion('')
      await reload()
    } catch (caught) {
      if (askSeqRef.current === seq) {
        setError(caught instanceof Error ? caught.message : t('modals.interviewRequestFailed'))
        await reload()
      }
    } finally {
      if (askSeqRef.current === seq) {
        setAsking(false)
        setCanceling(false)
      }
    }
  }

  const clearHistory = async () => {
    if (!runId) return
    await getPlatformAdapter().swarm.clearInterviews(runId, cohort.id)
    await reload()
  }

  const sourceLabel = (sourceId: string) => {
    const hit = cluster.sources.find((source) => source.id === sourceId)
    return hit ? `S·${hit.title.slice(0, 10)}` : sourceId.slice(0, 8)
  }

  return (
    <dialog open
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 m-0 flex h-auto w-auto max-h-none max-w-none justify-end border-0 bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4 backdrop-blur-[2px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.simulatedGroupInterview', { name: cohort.name })}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <aside
        ref={drawerRef}
        className={cn(
          'relative flex h-full w-[min(520px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)]/98 shadow-[var(--shadow-popover)] backdrop-blur-xl',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] bg-[var(--surface-tint)]/80 px-6 py-5">
          <div>
            <div className="gn-meta text-[var(--ink-subtle)] tabular-nums">{t('modals.simulatedGroupInterview2')}{stepHour}{' '}{t('modals.hour')}</div>
            <h2 className="font-editorial gn-section-title mt-1 font-semibold text-[var(--ink)]">
              {cohort.name}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t('modals.closeInterview')}
            onClick={onClose}
            className="gn-icon-btn size-8"
          >
            <X size={16} />
          </button>
        </div>

        <div className="gn-meta mx-6 mt-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3.5 py-2 font-semibold text-[var(--amber)]">{t('modals.simulatedDeductionNotRealSpeech')}</div>

        {renderInterviewTranscript({ scrollRef, t, cohort, activeVariables, history, clearHistory, asking, submitQuestion, sourceLabel, canceling, cancelInterview, error, stepHour })}

        {failedUsage.length > 0 && (
          <p className="gn-meta px-6 pb-2 text-[var(--ink-subtle)]" role="status">{t('modals.thisGroupHasRecorded')}{' '}{failedUsage.length}{' '}{t('modals.failedOutOfBoundsRequests')}{' '}{failedUsage.reduce((sum, item) => sum + item.tokensUsed, 0)} tokens
            {failedUsage.some((item) => item.usageEstimated) ? t('modals.includingEstimate') : ''}
          </p>
        )}
        <p className="gn-meta px-6">{slot.model}{' '}{t('modals.promptWordsAbout')}{' '}{promptEstimate??"…"}{' '}{t('modals.tokensThisIndependentBudget')}{' '}{settings.byok.interviewTokenBudget}{' '}{t('modals.tokensActualUsageMayExceed')}</p>
        <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-6 py-3.5">
          <div className="flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--input-border)] bg-[var(--surface)] py-1 pr-1.5 pl-3.5 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-focus-ring)]">
            <input
              type="text"
              data-autofocus
              aria-label={t('modals.askAQuestionToThe')}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (event.key === 'Enter') void submitQuestion()
              }}
              placeholder={t('modals.askAboutTheirCurrentConcerns', { name: cohort.name })}
              className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            <EditorialButton
              variant="primary"
              size="sm"
              aria-label={t('modals.sendAQuestion')}
              icon={<Send size={13} />}
              disabled={!question.trim() || asking}
              onClick={() => void submitQuestion()}
            >{t('modals.askAQuestion')}</EditorialButton>
          </div>
        </div>
      </aside>
    </dialog>
  )
}

function renderInterviewTranscript({
  scrollRef,
  t,
  cohort,
  activeVariables,
  history,
  clearHistory,
  asking,
  submitQuestion,
  sourceLabel,
  canceling,
  cancelInterview,
  error,
  stepHour,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>
  t: ReturnType<typeof useI18n>['t']
  cohort: { id: string; name: string; regionFocus?: RegionTag; sharePercent: number; avgSentiment: number; dominantNarrative: string; x: number; y: number; }
  activeVariables: string[]
  history: SwarmInterviewRecord[]
  clearHistory: () => Promise<void>
  asking: boolean
  submitQuestion: (raw?: string) => Promise<void>
  sourceLabel: (sourceId: string) => string
  canceling: boolean
  cancelInterview: () => Promise<void>
  error: string | null
  stepHour: number
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scrollRef} className="gn-scroll-fade min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
      <div className="gn-panel gn-caption grid grid-cols-2 gap-4 p-4 tabular-nums">
        <div>
          <div className="gn-meta text-[var(--ink-subtle)]">{t('modals.currentSoundVolumeRatio')}</div>
          <div className="mt-0.5 text-[20px] font-bold text-[var(--ink)]">
            {cohort.sharePercent.toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="gn-meta text-[var(--ink-subtle)]">{t('modals.currentAverageAttitude')}</div>
          <div className="mt-0.5 text-[20px] font-bold text-[var(--accent)]">
            {cohort.avgSentiment > 0 ? '+' : ''}
            {cohort.avgSentiment.toFixed(2)}
          </div>
        </div>
      </div>

      <div className="gn-panel p-4">
        <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('modals.coreConcerns')}</div>
        <p className="gn-body mt-1 text-[var(--ink)]">{cohort.dominantNarrative}</p>
      </div>

      {activeVariables.length > 0 && (
        <div className="gn-panel p-4">
          <div className="gn-meta font-medium text-[var(--accent)]">{t('modals.assumptionsCurrentlyInEffect')}</div>
          <ul className="gn-caption mt-1.5 space-y-1 text-[var(--ink-muted)]">
            {activeVariables.map((item) => (
              <li key={item}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <div className="gn-meta mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[var(--ink-subtle)]">{t('modals.oneClickToAsk')}</span>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => void clearHistory()}
              className="inline-flex cursor-pointer items-center gap-1 text-[var(--ink-subtle)] hover:text-[var(--vermilion)]"
            >
              <Trash2 size={11} />{' '}{t('modals.clearAndAskAgain')}</button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((item) => (
            <button
              key={item}
              type="button"
              disabled={asking}
              onClick={() => void submitQuestion(t(item))}
              className="gn-meta cursor-pointer rounded-full border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1 text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t(item)}
            </button>
          ))}
        </div>
      </div>

      {history.length > 0 && (
        <div className="space-y-3 pt-1">
          {history.map((item) => (
            <div key={item.id} className="gn-panel space-y-2 p-3.5">
              <div className="gn-caption font-semibold text-[var(--ink)]">{t('modals.ask')}{item.question}</div>
              <div className="gn-ui rounded-[var(--r-sm)] bg-[var(--accent-soft)]/55 p-3 leading-[1.65] text-[var(--ink-muted)]">
                {item.answer}
              </div>
              <div className="gn-meta flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                <span>+{item.stepHour}h · {item.model} {item.tokensUsed!=null && `· ${item.usageEstimated?t('modals.estimate'):t('modals.actual')} ${item.tokensUsed}/${item.tokenBudget} tokens`}</span>
                {item.citedSourceIds.map((sourceId) => (
                  <span
                    key={sourceId}
                    className="rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--accent)]"
                  >
                    {sourceLabel(sourceId)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {asking && (
        <div className="flex items-center justify-between gap-2" role="status">
          <p className="gn-meta text-[var(--accent)]">
            {canceling ? t('modals.cancelingInterview') : t('modals.generatingAnswersFromThisGroup')}
          </p>
          <button
            type="button"
            disabled={canceling}
            onClick={() => void cancelInterview()}
            className="gn-meta cursor-pointer rounded-full border border-[var(--rule)] px-2.5 py-1 text-[var(--vermilion)] transition-colors hover:border-[var(--vermilion)] disabled:cursor-not-allowed disabled:opacity-60"
          >{t('modals.cancelInterview')}</button>
        </div>
      )}
      {error && (
        <p className="gn-meta text-[var(--vermilion)]" role="alert">
          {error}
        </p>
      )}
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={cohort.id + ':' + (stepHour ?? 0)} />
    </div>
  )
}
