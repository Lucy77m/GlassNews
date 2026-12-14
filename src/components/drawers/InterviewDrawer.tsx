import { useRef, useState } from 'react'
import { Send, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SwarmCohortSnapshot, TopicCluster } from '@/contracts/glassnews'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'

type InterviewDrawerProps = {
  cluster: TopicCluster
  cohort: SwarmCohortSnapshot['cohorts'][number]
  stepHour?: number
  activeVariables?: string[]
  exiting?: boolean
  onClose: () => void
}

export function InterviewDrawer({
  cluster,
  cohort,
  stepHour = 24,
  activeVariables = [],
  exiting = false,
  onClose,
}: InterviewDrawerProps) {
  const drawerRef = useRef<HTMLElement>(null)
  useDialogFocus(drawerRef, onClose)

  const [question, setQuestion] = useState('')
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([])

  const submitQuestion = () => {
    const trimmed = question.trim()
    if (!trimmed) return
    const contextVar =
      activeVariables.length > 0
        ? `尤其在「${activeVariables[0]}」介入之后，`
        : ''
    const sentimentDesc =
      cohort.avgSentiment >= 0.1
        ? '保持谨慎乐观'
        : cohort.avgSentiment <= -0.1
          ? '仍然维持戒备怀疑'
          : '还在观望更多实测证据'
    const reply = `【+${stepHour} 小时 · ${cohort.name}】${contextVar}我们这一群体目前声量占比约 ${cohort.sharePercent.toFixed(1)}%，整体态度${sentimentDesc}。针对你问的“${trimmed}”，我们的核心关注点依然落在「${cohort.dominantNarrative}」。`

    setHistory((prev) => [...prev, { q: trimmed, a: reply }])
    setQuestion('')
  }

  return (
    <div
      className={cn(
        'fixed inset-x-0 top-[44px] bottom-0 z-40 flex justify-end bg-[var(--scrim)] pt-1 pr-2.5 pb-3 pl-4 backdrop-blur-[2px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`模拟群体访谈：${cohort.name}`}
    >
      <aside
        ref={drawerRef}
        className={cn(
          'flex h-full w-[min(520px,calc(100vw-24px))] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule)] bg-[var(--paper)]/98 shadow-[var(--shadow-popover)] backdrop-blur-xl',
          exiting ? 'animate-drawer-out' : 'animate-drawer-in',
        )}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] bg-[var(--surface-tint)]/80 px-6 py-5">
          <div>
            <div className="gn-meta text-[var(--ink-subtle)] tabular-nums">
              模拟群体访谈 · +{stepHour} 小时
            </div>
            <h2 className="font-editorial gn-section-title mt-1 font-semibold text-[var(--ink)]">
              {cohort.name}
            </h2>
          </div>

          <button
            type="button"
            aria-label="关闭访谈"
            onClick={onClose}
            className="gn-icon-btn size-8"
          >
            <X size={16} />
          </button>
        </div>

        <div className="gn-meta mx-6 mt-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-3.5 py-2 font-semibold text-[var(--amber)]">
          [模拟推演 · 非真实发言] — 以下回答仅基于当前推演生成，不构成真实新闻来源
        </div>

        <div className="gn-scroll-fade min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="gn-panel gn-caption grid grid-cols-2 gap-4 p-4 tabular-nums">
            <div>
              <div className="gn-meta text-[var(--ink-subtle)]">当前声量占比</div>
              <div className="mt-0.5 text-[20px] font-bold text-[var(--ink)]">
                {cohort.sharePercent.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="gn-meta text-[var(--ink-subtle)]">当前平均态度</div>
              <div className="mt-0.5 text-[20px] font-bold text-[var(--accent)]">
                {cohort.avgSentiment > 0 ? '+' : ''}
                {cohort.avgSentiment.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="gn-panel p-4">
            <div className="gn-meta font-medium text-[var(--ink-subtle)]">核心关注点</div>
            <p className="gn-body mt-1 text-[var(--ink)]">
              {cohort.dominantNarrative}
            </p>
          </div>

          <div className="gn-panel p-4">
            <div className="gn-meta font-medium text-[var(--ink-subtle)]">关联议题</div>
            <p className="gn-ui mt-1 leading-[1.55] text-[var(--ink-muted)]">
              {cluster.headline}
            </p>
          </div>

          {activeVariables.length > 0 && (
            <div className="gn-panel p-4">
              <div className="gn-meta font-medium text-[var(--accent)]">当前生效的假设条件</div>
              <ul className="gn-caption mt-1.5 space-y-1 text-[var(--ink-muted)]">
                {activeVariables.map((v) => (
                  <li key={v}>• {v}</li>
                ))}
              </ul>
            </div>
          )}

          {history.length > 0 && (
            <div className="space-y-3 pt-1">
              {history.map((item, idx) => (
                <div key={idx} className="gn-panel space-y-2 p-3.5">
                  <div className="gn-caption font-semibold text-[var(--ink)]">问：{item.q}</div>
                  <div className="gn-ui rounded-[var(--r-sm)] bg-[var(--accent-soft)]/55 p-3 leading-[1.65] text-[var(--ink-muted)]">
                    {item.a}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-6 py-3.5">
          <div className="flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--input-border)] bg-[var(--surface)] py-1 pr-1.5 pl-3.5 focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-focus-ring)]">
            <input
              type="text"
              data-autofocus
              aria-label="向模拟群体提问"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (!event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && event.key === 'Enter') submitQuestion()
              }}
              placeholder={`向「${cohort.name}」提问他们当前关注的问题…`}
              className="gn-ui w-full bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
            />
            <EditorialButton
              variant="primary"
              size="sm"
              aria-label="发送提问"
              icon={<Send size={13} />}
              disabled={!question.trim()}
              onClick={submitQuestion}
            >
              提问
            </EditorialButton>
          </div>
        </div>
      </aside>
    </div>
  )
}
