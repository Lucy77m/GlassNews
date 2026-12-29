import { useCallback, useRef, useState } from 'react'
import type { CopilotAskInput, CopilotCitation, CopilotMessage, CopilotSession, R20CopilotBridge } from '@/contracts/r20'
import { resolveModelSlotReadiness } from '@/core/model-slot-pure'
import type { I18nKey } from '@/i18n'
import { useRequestScope } from '@/lib/use-request-scope'
import { getPlatformAdapter } from '@/platform'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { selectBodyFindTerm } from '@/lib/library-passage-jump'
import {
  requestOpenDossier,
  requestOpenHighlight,
  requestOpenLocalDoc,
  requestOpenSavedArticle,
  requestOpenTopic,
} from '@/lib/watchlist-intent'
import { flushSettings, getSettingsSnapshot } from '@/settings/store'
import type { CopilotOpenContext } from './copilot-open'

type LoadState = 'idle' | 'loading' | 'failed'
export type CopilotQuestionMode = 'local' | 'grounded'
type JobKind = CopilotQuestionMode | 'delete' | 'save'
type Job = {
  kind: JobKind
  valid: () => boolean
  sessionId?: string
  started?: boolean
}
type ActionFailure = { message: I18nKey; retry?: () => void }

export function copilotModelReadiness({ settings, credentials, hydrated }: ReturnType<typeof getSettingsSnapshot>) {
  const slot = resolveModelSlotReadiness(settings.byok, credentials, 'reportModel')
  const baseUrl = settings.byok.providers.find((provider) => provider.id === slot.providerId)?.baseUrl.trim() ?? ''
  // Ollama does not depend on the credential store. No fetch or port discovery is needed.
  return { ...slot, baseUrl, ready: slot.ready && Boolean(slot.model.trim() && baseUrl) && (slot.isOllama || hydrated) }
}

function groundedFailure(code: string | undefined): I18nKey {
  if (code === 'no_api_key') return 'r30Copilot.credentialMissing'
  if (code === 'no_provider') return 'r30Copilot.modelUnavailable'
  if (code === 'provider_timeout') return 'r30Copilot.modelTimedOut'
  return 'r30Copilot.groundedFailed'
}

export function useCopilotConversation(bridge: R20CopilotBridge | undefined) {
  const [sessions, setSessions] = useState<CopilotSession[]>([])
  const [sessionState, setSessionState] = useState<LoadState>('idle')
  const [messages, setMessages] = useState<CopilotMessage[]>([])
  const [messageState, setMessageState] = useState<LoadState>('idle')
  const [sessionId, setSessionId] = useState<string>()
  const [busy, setBusy] = useState<JobKind | null>(null)
  const [canStop, setCanStop] = useState(false)
  const [failure, setFailure] = useState<ActionFailure | null>(null)
  const [notice, setNotice] = useState<I18nKey | null>(null)
  const running = useRef<Job | null>(null)
  const noteTargets = useRef(new Map<string, string>())
  const sessionRequests = useRequestScope()
  const messageRequests = useRequestScope()
  const actions = useRequestScope()
  const auxiliaries = useRequestScope()

  const loadSessions = useCallback(async () => {
    if (!bridge) return
    const current = sessionRequests.begin()
    setSessionState('loading')
    try {
      const next = await bridge.listSessions()
      if (current()) {
        setSessions(next)
        setSessionState('idle')
      }
    } catch {
      if (current()) setSessionState('failed')
    }
  }, [bridge, sessionRequests])

  async function loadMessages(id: string) {
    if (!bridge) return
    const current = messageRequests.begin()
    setMessageState('loading')
    try {
      const next = await bridge.listMessages(id)
      if (current()) {
        setMessages(next)
        setMessageState('idle')
      }
    } catch {
      if (current()) setMessageState('failed')
    }
  }

  const resetView = useCallback(() => {
    sessionRequests.begin()
    messageRequests.begin()
    actions.begin()
    auxiliaries.begin()
    setSessionState('idle')
    setMessageState('idle')
    setCanStop(false)
    setFailure(null)
    setNotice(null)
    setMessages([])
    setSessionId(undefined)
  }, [actions, auxiliaries, messageRequests, sessionRequests])

  function selectSession(id: string | undefined) {
    if (running.current) return
    messageRequests.begin()
    auxiliaries.begin()
    setSessionId(id)
    setMessages([])
    setMessageState('idle')
    setFailure(null)
    setNotice(null)
    if (id) void loadMessages(id)
  }

  function startWork(kind: JobKind): Job | null {
    if (running.current) return null
    const job: Job = { kind, valid: actions.begin() }
    running.current = job
    setBusy(kind)
    setCanStop(kind === 'grounded')
    setFailure(null)
    setNotice(null)
    return job
  }

  function finishWork(job: Job) {
    if (running.current !== job) return
    running.current = null
    // Busy covers the actual IPC lifetime even if the visible context was closed or replaced.
    actions.finish(() => { setBusy(null); setCanStop(false) })
  }

  function report(job: Job, message: I18nKey, retry?: () => void) {
    if (job.valid()) setFailure({ message, retry })
  }

  async function ask(mode: CopilotQuestionMode, input: CopilotAskInput, onSuccess: () => void) {
    if (!bridge || (!input.query.trim() && !input.selectionText)) return
    const job = startWork(mode)
    if (!job) return
    let retrySessionId = input.sessionId
    const retry = () => { void ask(mode, { ...input, sessionId: retrySessionId }, onSuccess) }
    try {
      if (mode === 'local') {
        const response = await bridge.askLocal(input)
        if (!job.valid()) return
        if (!response.ok) {
          report(job, 'r30Copilot.localFailed', retry)
          return
        }
        setSessionId(response.session.id)
        onSuccess()
        await Promise.all([loadMessages(response.session.id), loadSessions()])
        return
      }

      const initial = copilotModelReadiness(getSettingsSnapshot())
      if (!initial.ready) {
        report(job, initial.reason === 'credential_missing' ? 'r30Copilot.credentialMissing' : 'r30Copilot.modelUnavailable')
        return
      }
      try {
        // The main process reads the saved setting, not a caller-provided model or URL.
        await flushSettings()
      } catch {
        report(job, 'r30Copilot.settingsSaveFailed', retry)
        return
      }
      if (!job.valid()) return
      const ready = copilotModelReadiness(getSettingsSnapshot())
      if (!ready.ready || ready.providerId !== initial.providerId || ready.model !== initial.model
        || ready.kind !== initial.kind || ready.baseUrl !== initial.baseUrl) {
        report(job, 'r30Copilot.modelChanged', retry)
        return
      }
      job.sessionId = input.sessionId
      job.started = true
      const response = await bridge.askGrounded({ ...input, mode: 'byok_grounded', providerId: ready.providerId })
      if (!job.valid()) return
      setCanStop(false)
      retrySessionId = response.session?.id ?? input.sessionId
      if (response.ok) onSuccess()
      else if (response.errorCode === 'aborted') setNotice('r30Copilot.aborted')
      else {
        const reason = groundedFailure(response.errorCode)
        report(job, reason, response.errorCode === 'no_provider' || response.errorCode === 'no_api_key' ? undefined : retry)
      }
      if (response.session) {
        const id = response.session.id
        setSessionId(id)
        await Promise.all([loadMessages(id), loadSessions()])
      }
    } catch {
      report(job, mode === 'local' ? 'r30Copilot.localFailed' : 'r30Copilot.groundedFailed', retry)
    } finally {
      finishWork(job)
    }
  }

  async function stop() {
    const job = running.current
    if (!bridge || job?.kind !== 'grounded' || !job.valid()) return
    if (!job.started) {
      actions.begin()
      setCanStop(false)
      setNotice('r30Copilot.aborted')
      return
    }
    const current = auxiliaries.begin()
    try {
      const result = await bridge.abort(job.sessionId)
      if (current() && running.current === job && !result.ok) setFailure({ message: 'r30Copilot.abortFailed', retry: () => void stop() })
    } catch {
      if (current() && running.current === job) setFailure({ message: 'r30Copilot.abortFailed', retry: () => void stop() })
    }
  }

  async function removeSession(id: string) {
    if (!bridge) return
    const job = startWork('delete')
    if (!job) return
    try {
      const result = await bridge.deleteSession(id)
      if (!job.valid()) return
      if (!result.ok) throw new Error('DELETE_SESSION_FAILED')
      messageRequests.begin()
      setSessionId(undefined)
      setMessages([])
      setMessageState('idle')
      await loadSessions()
    } catch {
      report(job, 'r30Copilot.deleteFailed', () => void removeSession(id))
    } finally {
      finishWork(job)
    }
  }

  async function saveNote(message: CopilotMessage, title: string, noteTitle: string) {
    const job = startWork('save')
    if (!job) return
    try {
      const dossier = getDossierBridge()
      if (!dossier) throw new Error('DOSSIER_BRIDGE_UNAVAILABLE')
      let target = noteTargets.current.get(message.id)
      if (!target) {
        target = (await dossier.create({ title, targetPlatform: 'research', status: 'researching' })).id
        // Reuse the same local destination if adding the item fails and is retried.
        noteTargets.current.set(message.id, target)
      }
      await dossier.addItem(target, {
        itemKind: 'note',
        entityId: `copilot-${message.sessionId}`,
        title: noteTitle,
        excerpt: message.content.slice(0, 4000),
        userNote: message.content,
      })
      if (job.valid()) setNotice('r20.copilot.savedToDossier')
    } catch {
      report(job, 'r20.copilot.saveFailed', () => void saveNote(message, title, noteTitle))
    } finally {
      finishWork(job)
    }
  }

  async function openCitation(citation: CopilotCitation) {
    if (citation.kind === 'highlight' && citation.highlightId) {
      requestOpenHighlight(citation.highlightId, citation.url)
      return
    }
    if (citation.libraryKind === 'saved' && citation.url) {
      requestOpenSavedArticle(citation.url)
      return
    }
    if (citation.kind === 'local_doc' || citation.localDocId || citation.url?.startsWith('local-doc://')) {
      const docId = citation.localDocId || citation.url?.replace(/^local-doc:\/\//i, '') || ''
      if (docId) {
        requestOpenLocalDoc(docId, { findTerm: selectBodyFindTerm(citation.libraryMatches) })
        return
      }
    }
    if (citation.kind === 'dossier' && citation.dossierId) {
      requestOpenDossier(citation.dossierId)
      return
    }
    if (citation.kind === 'topic' && citation.topicId) {
      requestOpenTopic(citation.topicId)
      return
    }
    if (!citation.url) return
    const current = auxiliaries.begin()
    try {
      await getPlatformAdapter().external.openUrl(citation.url)
    } catch {
      if (current()) setFailure({ message: 'r30Copilot.citationFailed', retry: () => void openCitation(citation) })
    }
  }

  const retryMessages = () => { if (sessionId) void loadMessages(sessionId) }
  const lastAnswer = [...messages].reverse().find((item) => item.role === 'assistant' && item.status === 'completed' && item.content.trim())
  return {
    sessions, sessionState, messages, messageState, sessionId, busy, canStop, failure, notice, lastAnswer,
    resetView, loadSessions, retryMessages, selectSession, ask, stop, removeSession, saveNote, openCitation,
  }
}

export type CopilotConversation = ReturnType<typeof useCopilotConversation>

export function copilotQuestionInput(context: CopilotOpenContext, query: string, sessionId?: string): CopilotAskInput {
  return {
    query, sessionId, scopeKind: context.scopeKind,
    scopeEntityId: context.scopeEntityId, scopeUrl: context.scopeUrl, selectionText: context.selectionText,
  }
}
