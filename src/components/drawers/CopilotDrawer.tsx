import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { BookmarkPlus, Send, Square, Trash2, X } from 'lucide-react'
import type { CopilotCitation, CopilotMessage, CopilotSession } from '@/contracts/r20'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { getPlatformAdapter } from '@/platform'
import { getR20Bridge } from '@/platform/r20-bridge'
import { useSettings } from '@/settings/store'
import { findShortcutActionForEvent } from '@/lib/keymap'
import { COPILOT_OPEN_EVENT, type CopilotOpenContext } from './copilot-open'

/**
 * 本地情报副驾驶抽屉：默认 Zero-AI 本地证据即时展示，可选 ByOK 证据绑定追问；
 * 全程无玻璃宿主、无危险 HTML 注入，引用仅以文字与可点按钮渲染。
 */
export function CopilotDrawer() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const bridge = useMemo(() => getR20Bridge(), [])
  const [open, setOpen] = useState(false)
  const [context, setContext] = useState<CopilotOpenContext>({})
  const [sessions, setSessions] = useState<CopilotSession[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>()
  const [messages, setMessages] = useState<CopilotMessage[]>([])
  const [input, setInput] = useState('')
  const [mode, setMode] = useState<'local' | 'grounded'>('local')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusNote, setStatusNote] = useState<string | null>(null)
  const abortRef = useRef(false)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)

  const refreshSessions = useCallback(async () => {
    if (!bridge) return
    try {
      const list = await bridge.copilot.listSessions()
      setSessions(list)
    } catch {
      // ignore session list failure
    }
  }, [bridge])

  const refreshMessages = useCallback(async (sessionId: string | undefined) => {
    if (!bridge || !sessionId) return
    try {
      const list = await bridge.copilot.listMessages(sessionId)
      setMessages(list)
    } catch {
      setMessages([])
    }
  }, [bridge])

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<CopilotOpenContext>).detail ?? {}
      setContext(detail)
      setOpen(true)
      setError(null)
      setStatusNote(null)
      if (detail.query) setInput(detail.query)
      else if (detail.selectionText) setInput(detail.selectionText.slice(0, 500))
      void refreshSessions()
    }
    window.addEventListener(COPILOT_OPEN_EVENT, handleOpen)
    return () => window.removeEventListener(COPILOT_OPEN_EVENT, handleOpen)
  }, [refreshSessions])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        setOpen(false)
        return
      }
      const action = findShortcutActionForEvent(event, settings.shortcuts.keymap)
      if (action === 'openCopilot') {
        event.preventDefault()
        if (!open) void refreshSessions()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, refreshSessions, settings.shortcuts.keymap])

  const selectSession = (sessionId: string) => {
    setActiveSessionId(sessionId)
    setError(null)
    setStatusNote(null)
    void refreshMessages(sessionId)
  }

  const submit = async (selectedMode: 'local' | 'grounded') => {
    if (!bridge || loading) return
    const query = input.trim()
    if (!query && !context.selectionText) return
    setMode(selectedMode)
    setLoading(true)
    setError(null)
    setStatusNote(null)
    abortRef.current = false
    try {
      if (selectedMode === 'local') {
        const result = await bridge.copilot.askLocal({
          query,
          sessionId: activeSessionId,
          scopeKind: context.scopeKind,
          scopeEntityId: context.scopeEntityId,
          scopeUrl: context.scopeUrl,
          selectionText: context.selectionText,
        })
        setActiveSessionId(result.session.id)
        await refreshMessages(result.session.id)
        await refreshSessions()
        setInput('')
      } else {
        const result = await bridge.copilot.askGrounded({
          query,
          sessionId: activeSessionId,
          scopeKind: context.scopeKind,
          scopeEntityId: context.scopeEntityId,
          scopeUrl: context.scopeUrl,
          selectionText: context.selectionText,
          mode: 'byok_grounded',
        })
        if (result.session) {
          setActiveSessionId(result.session.id)
          await refreshMessages(result.session.id)
          await refreshSessions()
        }
        if (!result.ok) {
          setError(result.errorMessage || t('r20.copilot.errorGeneric'))
        } else {
          setInput('')
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('r20.copilot.errorGeneric'))
    } finally {
      setLoading(false)
      abortRef.current = false
    }
  }

  const abort = async () => {
    if (!bridge) return
    abortRef.current = true
    try {
      await bridge.copilot.abort(activeSessionId)
    } catch {
      // ignore abort errors
    }
  }

  const deleteSession = async (sessionId: string) => {
    if (!bridge) return
    try {
      await bridge.copilot.deleteSession(sessionId)
      if (activeSessionId === sessionId) {
        setActiveSessionId(undefined)
        setMessages([])
      }
      await refreshSessions()
    } catch {
      // ignore
    }
  }

  const saveAsDossierNote = async () => {
    const dossierBridge = getDossierBridge()
    if (!dossierBridge) {
      setStatusNote(t('r20.copilot.saveFailed'))
      return
    }
    const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')
    const content = (lastAssistant?.content ?? '').trim()
    if (!content) {
      setStatusNote(t('r20.copilot.saveFailed'))
      return
    }
    try {
      const title = `Copilot · ${(input.trim() || sessions.find((s) => s.id === activeSessionId)?.title || 'note').slice(0, 60)}`
      const dossier = await dossierBridge.create({ title, targetPlatform: 'research', status: 'researching' })
      await dossierBridge.addItem(dossier.id, {
        itemKind: 'note',
        entityId: `copilot-${activeSessionId ?? Date.now()}`,
        title: t('r20.copilot.title'),
        excerpt: content.slice(0, 4000),
        userNote: content,
      })
      setStatusNote(t('r20.copilot.savedToDossier'))
    } catch {
      setStatusNote(t('r20.copilot.saveFailed'))
    }
  }

  const openCitation = (citation: CopilotCitation) => {
    if (!citation.url) return
    void getPlatformAdapter().external.openUrl(citation.url)
  }

  if (!open) return null

  return (
    <aside
      aria-label={t('r20.copilot.title')}
      data-copilot-drawer=""
      className="fixed inset-y-0 right-0 z-50 flex w-[min(460px,92vw)] flex-col border-l border-[var(--rule-strong)] bg-[var(--paper)] pt-[var(--gn-titlebar-h)] shadow-[var(--shadow-popover)]"
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--rule)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('r20.copilot.title')}</h2>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.copilot.subtitle')}</p>
        </div>
        <button
          type="button"
          className="gn-icon-btn size-7 shrink-0"
          aria-label={t('r20.copilot.close')}
          title={t('r20.copilot.close')}
          onClick={() => setOpen(false)}
        >
          <X size={15} aria-hidden />
        </button>
      </header>

      {!bridge ? (
        <p className="gn-body p-4 text-[var(--ink-muted)]">{t('r20.copilot.noBridge')}</p>
      ) : (
        <>
          {renderSessionPicker({ t, activeSessionId, selectSession, setActiveSessionId, setMessages, sessions, deleteSession })}

          {renderConversation({ bodyScrollRef, messages, t, openCitation, error, statusNote, activeSessionId })}

          {renderComposer({ context, t, input, setInput, mode, loading, submit, abort, saveAsDossierNote })}
        </>
      )}
    </aside>
  )
}

function renderSessionPicker({
  t,
  activeSessionId,
  selectSession,
  setActiveSessionId,
  setMessages,
  sessions,
  deleteSession,
}: {
  t: ReturnType<typeof useI18n>['t']
  activeSessionId: string | undefined
  selectSession: (sessionId: string) => void
  setActiveSessionId: React.Dispatch<React.SetStateAction<string | undefined>>
  setMessages: React.Dispatch<React.SetStateAction<CopilotMessage[]>>
  sessions: CopilotSession[]
  deleteSession: (sessionId: string) => Promise<void>
}) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--rule)] px-4 py-2">
      <label className="gn-meta min-w-0 flex-1 truncate text-[var(--ink-muted)]">
        <span className="mr-1">{t('r20.copilot.sessions')}</span>
        <select
          aria-label={t('r20.copilot.sessions')}
          className="gn-caption max-w-[220px] cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-1 py-0.5 text-[var(--ink)]"
          value={activeSessionId ?? ''}
          onChange={(event) => {
            const next = event.target.value
            if (next) selectSession(next)
            else {
              setActiveSessionId(undefined)
              setMessages([])
            }
          }}
        >
          <option value="">—</option>
          {sessions.map((session) => (
            <option key={session.id} value={session.id}>{session.title}</option>
          ))}
        </select>
      </label>
      {activeSessionId && (
        <button
          type="button"
          aria-label={t('r20.copilot.sessionDelete')}
          title={t('r20.copilot.sessionDelete')}
          className="gn-icon-btn size-7"
          onClick={() => void deleteSession(activeSessionId)}
        >
          <Trash2 size={13} aria-hidden />
        </button>
      )}
    </div>
  )
}

function renderComposer({
  context,
  t,
  input,
  setInput,
  mode,
  loading,
  submit,
  abort,
  saveAsDossierNote,
}: {
  context: CopilotOpenContext
  t: ReturnType<typeof useI18n>['t']
  input: string
  setInput: React.Dispatch<React.SetStateAction<string>>
  mode: "local" | "grounded"
  loading: boolean
  submit: (selectedMode: "local" | "grounded") => Promise<void>
  abort: () => Promise<void>
  saveAsDossierNote: () => Promise<void>
}) {
  return (
    <div className="shrink-0 border-t border-[var(--rule)] px-4 py-3">
      {context.selectionText && (
        <p className="gn-meta mb-2 line-clamp-2 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-1 text-[var(--ink-muted)]">
          {context.selectionText.slice(0, 180)}
        </p>
      )}
      <textarea
        aria-label={t('r20.copilot.askPlaceholder')}
        placeholder={t('r20.copilot.askPlaceholder')}
        rows={2}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        className="gn-body w-full resize-none rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5 text-[var(--ink)]"
      />
      {mode === 'grounded' && (
        <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('r20.copilot.groundedHint')}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={loading || !input.trim()}
          className="gn-caption inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-50"
          onClick={() => void submit('local')}
        >
          <Send size={12} aria-hidden />{t('r20.copilot.askLocal')}
        </button>
        <button
          type="button"
          disabled={loading || !input.trim()}
          className="gn-caption inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] disabled:opacity-50"
          onClick={() => void submit('grounded')}
        >
          {t('r20.copilot.askGrounded')}
        </button>
        {loading && (
          <button
            type="button"
            className="gn-caption inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1.5 text-[var(--ink-muted)]"
            onClick={() => void abort()}
          >
            <Square size={11} aria-hidden />{t('r20.copilot.abort')}
          </button>
        )}
        <button
          type="button"
          className="gn-caption ml-auto inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1.5 text-[var(--ink-muted)]"
          onClick={() => void saveAsDossierNote()}
        >
          <BookmarkPlus size={12} aria-hidden />{t('r20.copilot.saveToDossier')}
        </button>
      </div>
    </div>
  )
}

function renderConversation({
  bodyScrollRef,
  messages,
  t,
  openCitation,
  error,
  statusNote,
  activeSessionId,
}: {
  bodyScrollRef: React.RefObject<HTMLDivElement | null>
  messages: CopilotMessage[]
  t: ReturnType<typeof useI18n>['t']
  openCitation: (citation: CopilotCitation) => void
  error: string | null
  statusNote: string | null
  activeSessionId: string | undefined
}) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={bodyScrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {messages.length === 0 ? (
        <p className="gn-body text-[var(--ink-muted)]">{t('r20.copilot.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {messages.map((message) => (
            <li key={message.id} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
              <div className="gn-meta mb-1 flex items-center justify-between gap-2 text-[var(--ink-subtle)]">
                <span>{message.role === 'user' ? t('r20.copilot.send') : message.mode === 'byok_grounded' ? t('r20.copilot.groundedMode') : t('r20.copilot.localMode')}</span>
                {message.status !== 'completed' && (
                  <span className="text-[var(--accent)]">{message.status}</span>
                )}
              </div>
              <p className="gn-body whitespace-pre-wrap text-[var(--ink)]">{message.content || (message.status === 'running' ? t('r20.copilot.thinking') : '')}</p>
              {message.citations.length > 0 && (
                <div className="mt-2 border-t border-[var(--rule)] pt-2">
                  <p className="gn-meta mb-1 text-[var(--ink-subtle)]">{t('r20.copilot.citations')}</p>
                  <div className="flex flex-wrap gap-1">
                    {message.citations.map((citation) => (
                      <button
                        key={`${message.id}-${citation.id}`}
                        type="button"
                        disabled={!citation.url}
                        title={citation.excerpt}
                        onClick={() => openCitation(citation)}
                        className="gn-meta max-w-full cursor-pointer truncate rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-1.5 py-0.5 text-left text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-default"
                      >
                        [{citation.id}] {citation.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="gn-meta mt-3 text-[var(--accent)]" role="alert">{error}</p>}
      {statusNote && <p className="gn-meta mt-2 text-[var(--ink-muted)]" role="status">{statusNote}</p>}
    </div>
    <ScrollToTopButton scrollRef={bodyScrollRef} resetKey={activeSessionId ?? 'new'} />
    </div>
  )
}
