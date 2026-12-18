import { useCallback, useRef, useState } from 'react'
import { BookOpenCheck, Send } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CopilotAskResult, CopilotLocalAskResult, LibraryQaResult } from '@/contracts/r20'
import { askMobileCopilotByok, askMobileCopilotLocal } from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  citations?: LibraryQaResult['citations']
  caveats?: string[]
  mode: 'local' | 'byok'
  failed?: boolean
}

interface MobileCopilotViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onShowToast: (message: string) => void
}

/**
 * Stage A3 D2 — Zero-AI local evidence copilot (default, key-free) with a strictly
 * opt-in BYOK follow-up toggle. BYOK is only invoked on explicit user action and
 * never blocks any free flow.
 */
export function MobileCopilotView({ repo, t, onShowToast }: MobileCopilotViewProps) {
  const [question, setQuestion] = useState('')
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [busy, setBusy] = useState(false)
  const [byokMode, setByokMode] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const submit = useCallback(async () => {
    if (!repo) return
    const query = question.trim()
    if (!query || busy) return
    setBusy(true)
    setQuestion('')
    setTurns((prev) => [...prev, { role: 'user', content: query, mode: byokMode ? 'byok' : 'local' }])
    const controller = new AbortController()
    abortRef.current = controller
    try {
      if (byokMode) {
        const res: CopilotAskResult = await askMobileCopilotByok(
          repo,
          { query },
          { signal: controller.signal },
        )
        if (res.ok && res.assistantMessage) {
          setTurns((prev) => [
            ...prev,
            {
              role: 'assistant',
              content: res.assistantMessage!.content,
              mode: 'byok',
              caveats: res.localResult?.caveats,
            },
          ])
        } else {
          setTurns((prev) => [
            ...prev,
            { role: 'assistant', content: res.errorMessage ?? t('mobile.a3.copilot.failed'), mode: 'byok', failed: true },
          ])
        }
      } else {
        const res: CopilotLocalAskResult = await askMobileCopilotLocal(repo, { query })
        setTurns((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: res.result.answer,
            citations: res.result.citations,
            caveats: res.result.caveats,
            mode: 'local',
          },
        ])
      }
    } catch {
      setTurns((prev) => [
        ...prev,
        { role: 'assistant', content: t('mobile.a3.copilot.failed'), mode: byokMode ? 'byok' : 'local', failed: true },
      ])
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }, [question, busy, byokMode, repo, t])

  return (
    <div className="flex flex-col gap-3 pb-6" data-testid="mobile-copilot">
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => setByokMode(false)}
          className={cn(
            'gn-mobile-capsule flex-1 justify-center',
            !byokMode && 'border-[var(--ink)] font-semibold',
          )}
        >
          <BookOpenCheck className="h-3.5 w-3.5" />
          {t('mobile.a3.copilot.localMode')}
        </button>
        <button
          type="button"
          onClick={() => {
            setByokMode(true)
            onShowToast(t('mobile.a3.copilot.byokHint'))
          }}
          className={cn('gn-mobile-capsule flex-1 justify-center', byokMode && 'border-[var(--ink)] font-semibold')}
        >
          {t('mobile.a3.copilot.byokMode')}
        </button>
      </div>

      {turns.length === 0 ? (
        <p className="py-10 text-center text-sm text-[var(--muted)]">{t('mobile.a3.copilot.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {turns.map((turn) => (
            <li
              key={`${turn.role}:${turn.content}`}
              className={cn(
                'gn-mobile-card p-3 text-sm',
                turn.role === 'user' ? 'border-[var(--ink)]' : '',
                turn.failed === true ? 'border-dashed' : '',
              )}
            >
              <p className={cn('whitespace-pre-wrap', turn.role === 'user' && 'font-medium')}>{turn.content}</p>
              {turn.citations && turn.citations.length > 0 ? (
                <div className="mt-2 border-t border-[var(--rule)] pt-2">
                  <p className="mb-1 text-xs font-semibold text-[var(--muted)]">
                    {t('mobile.a3.copilot.citations')}
                  </p>
                  <ul className="space-y-1">
                    {turn.citations.map((c) => (
                      <li key={c.id} className="text-xs">
                        <span className="font-semibold">[{c.id}]</span>{' '}
                        {c.url ? (
                          <a href={c.url} target="_blank" rel="noreferrer noopener" className="underline">
                            {c.title}
                          </a>
                        ) : (
                          c.title
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {turn.caveats && turn.caveats.length > 0 ? (
                <p className="mt-2 text-xs text-[var(--muted)]">{turn.caveats.join(' ')}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {busy ? (
        <p className="text-center text-xs text-[var(--muted)]">{t('mobile.a3.copilot.running')}</p>
      ) : null}

      <div className="sticky bottom-2 flex gap-2 rounded-xl border border-[var(--rule-strong)] bg-[var(--sheet)] p-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit()
          }}
          placeholder={t('mobile.a3.copilot.placeholder')}
          className="min-w-0 flex-1 bg-transparent px-2 text-sm outline-none"
          data-testid="mobile-copilot-input"
        />
        <button
          type="button"
          disabled={busy || !question.trim()}
          onClick={() => void submit()}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule-strong)] px-3 text-[var(--ink)] disabled:opacity-50"
          aria-label={t('mobile.a3.copilot.ask')}
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
