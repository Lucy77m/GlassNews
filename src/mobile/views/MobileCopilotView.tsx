import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpenCheck, History, Plus, Send, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CopilotLocalAskResult } from '@/contracts/r20'
import { askMobileCopilotByok, askMobileCopilotLocal } from '@/mobile/engine'
import type {
  MobileCopilotMessageRow,
  MobileCopilotSessionRow,
  MobileRepository,
} from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

interface MobileCopilotViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string) => void
  onShowToast: (message: string) => void
}

function parseCitations(raw: string): Array<{ id: string; title: string; url?: string }> {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Stage A4 W1 — copilot view: SQLite-persisted sessions/messages (switchable history),
 * abortable BYOK requests, unique message keys and in-app citation links.
 */
export function MobileCopilotView({ repo, t, onOpenReader, onShowToast }: MobileCopilotViewProps) {
  const [question, setQuestion] = useState('')
  const [sessions, setSessions] = useState<MobileCopilotSessionRow[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [messages, setMessages] = useState<MobileCopilotMessageRow[]>([])
  const [busy, setBusy] = useState(false)
  const [byokMode, setByokMode] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const loadSessions = useCallback(async () => {
    if (!repo) return
    setSessions(await repo.listCopilotSessions())
  }, [repo])

  const loadMessages = useCallback(
    async (sessionId: string | null) => {
      if (!repo || !sessionId) {
        setMessages([])
        return
      }
      setMessages(await repo.listCopilotMessages(sessionId))
    },
    [repo],
  )

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  useEffect(() => {
    void loadMessages(activeSessionId)
  }, [activeSessionId, loadMessages])

  const submit = useCallback(async () => {
    if (!repo) return
    const query = question.trim()
    if (!query || busy) return
    setBusy(true)
    setQuestion('')
    const controller = new AbortController()
    abortRef.current = controller
    let sessionId = activeSessionId
    try {
      if (byokMode) {
        const res = await askMobileCopilotByok(
          repo,
          { query, ...(sessionId ? { sessionId } : {}) },
          { signal: controller.signal },
        )
        if (res.session?.id) sessionId = res.session.id
        if (!res.ok) {
          onShowToast(res.errorCode === 'aborted' || controller.signal.aborted
            ? t('mobile.a3.copilot.aborted')
            : (res.errorMessage ?? t('mobile.a3.copilot.failed')))
        }
      } else {
        const res: CopilotLocalAskResult = await askMobileCopilotLocal(repo, {
          query,
          ...(sessionId ? { sessionId } : {}),
        })
        if (res.session?.id) sessionId = res.session.id
      }
      setActiveSessionId(sessionId ?? null)
      await loadSessions()
      await loadMessages(sessionId ?? null)
    } catch {
      onShowToast(t('mobile.a3.copilot.failed'))
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }, [repo, question, busy, activeSessionId, byokMode, loadSessions, loadMessages, t, onShowToast])

  const abort = useCallback(async () => {
    abortRef.current?.abort()
    if (repo) {
      await repo.abortRunningCopilotMessages()
      await loadMessages(activeSessionId)
    }
    onShowToast(t('mobile.a3.copilot.aborted'))
  }, [repo, activeSessionId, loadMessages, t, onShowToast])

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

      <div className="space-y-1.5" data-testid="copilot-sessions">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--muted)]">
            <History className="h-3.5 w-3.5" />
            {t('mobile.a3.copilot.sessions')}
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveSessionId(null)
              setMessages([])
            }}
            className="gn-mobile-capsule gap-1 text-xs"
            data-testid="copilot-new-session"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('mobile.a3.copilot.newSession')}
          </button>
        </div>
        {sessions.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">{t('mobile.a3.copilot.historyEmpty')}</p>
        ) : (
          <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
            {sessions.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSessionId(s.id)}
                className={cn(
                  'gn-mobile-capsule shrink-0 max-w-[220px] truncate text-xs',
                  activeSessionId === s.id && 'border-[var(--ink)] font-semibold',
                )}
                data-testid={`copilot-session-${s.id}`}
              >
                {s.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {messages.length === 0 ? (
        <p className="py-10 text-center text-sm text-[var(--muted)]">{t('mobile.a3.copilot.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {messages.map((msg) => {
            const citations = parseCitations(msg.citations_json)
            const showText = msg.content || (msg.status === 'failed' ? msg.error_message ?? t('mobile.a3.copilot.failed') : '')
            return (
              <li
                key={msg.id}
                className={cn(
                  'gn-mobile-card p-3 text-sm',
                  msg.role === 'user' ? 'border-[var(--ink)]' : '',
                  msg.status === 'failed' || msg.status === 'aborted' ? 'border-dashed' : '',
                )}
                data-testid="copilot-message"
              >
                <p className={cn('whitespace-pre-wrap', msg.role === 'user' && 'font-medium')}>
                  {msg.status === 'running' ? t('mobile.a3.copilot.running') : showText}
                </p>
                {citations.length > 0 ? (
                  <div className="mt-2 border-t border-[var(--rule)] pt-2">
                    <p className="mb-1 text-xs font-semibold text-[var(--muted)]">
                      {t('mobile.a3.copilot.citations')}
                    </p>
                    <ul className="space-y-1">
                      {citations.map((c) => (
                        <li key={`${msg.id}-${c.id}`} className="text-xs">
                          <span className="font-semibold">[{c.id}]</span>{' '}
                          {c.url ? (
                            <button
                              type="button"
                              onClick={() => onOpenReader(c.url!, c.title)}
                              className="gn-mobile-touch inline text-left underline"
                            >
                              {c.title}
                            </button>
                          ) : (
                            c.title
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      {busy ? (
        <div className="flex items-center justify-center gap-2">
          <p className="text-xs text-[var(--muted)]">{t('mobile.a3.copilot.running')}</p>
          <button
            type="button"
            onClick={() => void abort()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)]"
            data-testid="copilot-abort"
          >
            <Square className="h-3 w-3" />
            {t('mobile.a3.copilot.abort')}
          </button>
        </div>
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
