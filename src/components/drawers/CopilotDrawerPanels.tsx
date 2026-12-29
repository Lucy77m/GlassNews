import { useId, useRef } from 'react'
import { BookmarkPlus, Send, Square, Trash2 } from 'lucide-react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { DossierSummary } from '@/contracts/dossier'
import type { CopilotCitation, CopilotMessage } from '@/contracts/r20'
import { translate, type I18nKey } from '@/i18n'
import { LibraryEvidenceList } from './LibraryEvidenceList'
import type { UseI18nResult } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import type { CopilotOpenContext } from './copilot-open'
import type { CopilotConversation, CopilotQuestionMode, copilotModelReadiness } from './use-copilot-conversation'

type Translate = UseI18nResult['t']
type PaperProps = { copilot: CopilotConversation; t: Translate }

export type CopilotScopePreset = 'context' | 'library' | 'dossier' | 'all'

const SCOPE_OPTIONS: readonly { id: CopilotScopePreset; label: I18nKey }[] = [
  { id: 'context', label: 'r34.copilot.scopeContext' },
  { id: 'library', label: 'r34.copilot.scopeLibrary' },
  { id: 'dossier', label: 'r34.copilot.scopeDossier' },
  { id: 'all', label: 'r34.copilot.scopeAll' },
]

export function CopilotScopeBar({
  t,
  scope,
  onScopeChange,
  dossiers,
  selectedDossierId,
  onSelectDossier,
  disabled,
}: {
  t: Translate
  scope: CopilotScopePreset
  onScopeChange: (next: CopilotScopePreset) => void
  dossiers: DossierSummary[]
  selectedDossierId: string
  onSelectDossier: (id: string) => void
  disabled: boolean
}) {
  return (
    <div className="gn-copilot-scope-bar shrink-0" role="group" aria-label={t('r34.copilot.scopeLabel')}>
      {SCOPE_OPTIONS.map((opt) => (
        <button
          key={opt.id}
          type="button"
          data-copilot-scope={opt.id}
          aria-pressed={scope === opt.id}
          disabled={disabled}
          onClick={() => onScopeChange(opt.id)}
          className={cn(
            'gn-meta cursor-pointer rounded-[var(--r-xs)] border px-2 py-1 font-medium transition-colors disabled:opacity-50',
            scope === opt.id
              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
          )}
        >
          {t(opt.label)}
        </button>
      ))}
      {scope === 'dossier' && (
        <select
          aria-label={t('r34.copilot.selectDossier')}
          data-copilot-dossier-select=""
          value={selectedDossierId}
          disabled={disabled || dossiers.length === 0}
          onChange={(e) => onSelectDossier(e.target.value)}
          className="gn-meta min-w-0 max-w-full flex-1 cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]"
        >
          {dossiers.length === 0 ? (
            <option value="">{t('r34.copilot.noDossiers')}</option>
          ) : (
            dossiers.map((d) => (
              <option key={d.id} value={d.id}>{d.title}</option>
            ))
          )}
        </select>
      )}
    </div>
  )
}

export type CopilotChip = { id: 'facts' | 'compare' | 'verify'; label: I18nKey }
const QUICK_QUESTIONS: readonly CopilotChip[] = [
  { id: 'facts', label: 'r30Copilot.chipFacts' },
  { id: 'compare', label: 'r30Copilot.chipCompare' },
  { id: 'verify', label: 'r30Copilot.chipVerify' },
]

function CopilotFailure({ t, message, retry }: { t: Translate; message: I18nKey; retry?: () => void }) {
  return (
    <div className="gn-meta mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
      <p role="alert" className="min-w-0 break-words text-[var(--accent)]">{t(message)}</p>
      {retry && <button type="button" className="gn-caption font-medium underline" onClick={retry}>{t('r30Copilot.retry')}</button>}
    </div>
  )
}

export function CopilotHistory({ t, copilot }: PaperProps) {
  return (
    <div className="shrink-0 border-b border-[var(--rule)] px-4 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <label className="gn-meta flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[var(--ink-muted)]">
          <span>{t('r20.copilot.sessions')}</span>
          <select
            aria-label={t('r20.copilot.sessions')}
            className="gn-caption min-w-0 max-w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-1 py-0.5 text-[var(--ink)]"
            value={copilot.sessionId ?? ''}
            disabled={Boolean(copilot.busy)}
            onChange={(event) => copilot.selectSession(event.target.value || undefined)}
          >
            <option value="">—</option>
            {copilot.sessions.map((session) => <option key={session.id} value={session.id}>{session.title}</option>)}
          </select>
        </label>
        {copilot.sessionId && (
          <button
            type="button" aria-label={t('r20.copilot.sessionDelete')} title={t('r20.copilot.sessionDelete')}
            className="gn-icon-btn size-7 shrink-0" disabled={Boolean(copilot.busy)}
            onClick={() => { if (copilot.sessionId) void copilot.removeSession(copilot.sessionId) }}
          >
            <Trash2 size={14} aria-hidden />
          </button>
        )}
      </div>
      {copilot.sessionState === 'loading' && copilot.sessions.length === 0 && <p className="gn-meta mt-1" role="status">{t('r30Copilot.loading')}</p>}
      {copilot.sessionState === 'failed' && <CopilotFailure t={t} message="r30Copilot.sessionsFailed" retry={() => void copilot.loadSessions()} />}
    </div>
  )
}

const STATUS_KEYS = {
  running: 'r30Copilot.statusRunning',
  failed: 'r30Copilot.statusFailed',
  aborted: 'r30Copilot.statusAborted',
} as const

function isInAppCitation(citation: CopilotCitation): boolean {
  return Boolean(
    citation.libraryKind === 'saved' ||
      citation.kind === 'local_doc' ||
      citation.localDocId ||
      citation.url?.startsWith('local-doc://') ||
      (citation.kind === 'highlight' && citation.highlightId) ||
      (citation.kind === 'dossier' && citation.dossierId) ||
      (citation.kind === 'topic' && citation.topicId),
  )
}

function CopilotMessageItem({ message, t, openCitation }: {
  message: CopilotMessage
  t: Translate
  openCitation: (citation: CopilotCitation) => void
}) {
  const localAnswer = message.mode === 'local_evidence' && message.role === 'assistant'
  const library = localAnswer && message.citations.length > 0 && message.citations.every((item) => item.libraryKind)
  const content = localAnswer && !message.citations.length && message.content === translate('zh-CN', 'r36.evidence.none')
    ? t('r36.evidence.none') : message.content
  return (
    <li className="min-w-0 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
      <div className="gn-meta mb-1 flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)]">
        <span>{message.role === 'user' ? t('r20.copilot.send') : message.mode === 'byok_grounded' ? t('r20.copilot.groundedMode') : t('r20.copilot.localMode')}</span>
        {message.status !== 'completed' && <span className="text-[var(--accent)]">{t(STATUS_KEYS[message.status])}</span>}
      </div>
      {library ? <LibraryEvidenceList citations={message.citations} onOpen={openCitation} /> : (
        <p className="gn-body whitespace-pre-wrap break-words text-[var(--ink)]">{content || (message.status === 'running' ? t('r20.copilot.thinking') : '')}</p>
      )}
      {!library && message.citations.length > 0 && (
        <div className="mt-2 border-t border-[var(--rule)] pt-2">
          <p className="gn-meta mb-1 text-[var(--ink-subtle)]">{t('r20.copilot.citations')}</p>
          <div className="flex min-w-0 flex-wrap gap-1">
            {message.citations.map((citation) => {
              const clickable = Boolean(citation.url) || isInAppCitation(citation)
              return (
                <button
                  key={citation.id} type="button" disabled={!clickable} title={citation.excerpt}
                  data-copilot-citation-kind={citation.kind}
                  onClick={() => openCitation(citation)}
                  className="gn-meta max-w-full cursor-pointer truncate rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-1.5 py-0.5 text-left text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:cursor-default"
                >
                  [{citation.id}] {citation.title}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </li>
  )
}

export function CopilotMessages({ t, copilot, onQuick, onInAppJump }: PaperProps & {
  onQuick: (chip: CopilotChip) => void
  onInAppJump?: () => void
}) {
  const scroll = useRef<HTMLDivElement | null>(null)
  const handleCitation = (citation: CopilotCitation) => {
    void copilot.openCitation(citation)
    if (isInAppCitation(citation)) onInAppJump?.()
  }
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scroll} data-copilot-conversation="" className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-3">
        {copilot.failure && <CopilotFailure t={t} {...copilot.failure} />}
        {copilot.notice && <p role="status" className="gn-meta mb-2 text-[var(--ink-muted)]">{t(copilot.notice)}</p>}
        {(copilot.busy === 'local' || copilot.busy === 'grounded') && copilot.messageState !== 'loading' && <p role="status" className="gn-meta">{t('r20.copilot.thinking')}</p>}
        {copilot.messageState === 'loading' && <p role="status" className="gn-meta">{t('r30Copilot.loading')}</p>}
        {copilot.messageState === 'failed' && <CopilotFailure t={t} message="r30Copilot.messagesFailed" retry={copilot.retryMessages} />}
        {copilot.messages.length > 0 ? (
          <ul className="space-y-3">
            {copilot.messages.map((message) => <CopilotMessageItem key={message.id} message={message} t={t} openCitation={handleCitation} />)}
          </ul>
        ) : copilot.messageState === 'idle' && (
          <div>
            <p className="gn-body text-[var(--ink-muted)]">{t('r20.copilot.empty')}</p>
            <div role="group" aria-label={t('r30Copilot.quickLabel')} className="mt-3 flex flex-wrap gap-2">
              {QUICK_QUESTIONS.map((chip) => (
                <button
                  type="button" key={chip.id} data-copilot-quick-question={chip.id}
                  disabled={Boolean(copilot.busy)} className="gn-caption max-w-full rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1.5 text-left break-words disabled:opacity-50"
                  onClick={() => onQuick(chip)}
                >{t(chip.label)}</button>
              ))}
            </div>
            <p className="gn-meta mt-2 text-[var(--ink-muted)]">{t('r30Copilot.localOnly')}</p>
          </div>
        )}
      </div>
      <ScrollToTopButton scrollRef={scroll} resetKey={copilot.sessionId ?? 'new'} />
    </div>
  )
}

export function CopilotComposer({ t, copilot, context, input, setInput, model, dossierBlocked = false, onAsk, onSave, onOpenSettings }: PaperProps & {
  context: CopilotOpenContext
  input: string
  setInput: (value: string) => void
  model: ReturnType<typeof copilotModelReadiness>
  dossierBlocked?: boolean
  onAsk: (mode: CopilotQuestionMode) => void
  onSave: () => void
  onOpenSettings?: () => void
}) {
  const hintId = useId()
  const waiting = Boolean(copilot.busy) || copilot.messageState === 'loading'
  const canAsk = !dossierBlocked && Boolean(input.trim() || context.selectionText?.trim())
  const { modelReady, label } = copilotAvailability(model, copilot.failure?.message)
  return (
    <div className="shrink-0 border-t border-[var(--rule)] px-4 py-3">
      {dossierBlocked && (
        <p className="gn-meta mb-1.5 text-[var(--accent)]">{t('r34.copilot.dossierRequired')}</p>
      )}
      {context.selectionText && (
        <p className="gn-meta mb-2 line-clamp-2 rounded-[var(--r-xs)] bg-[var(--surface-subtle)] px-2 py-1 break-words text-[var(--ink-muted)]">{context.selectionText.slice(0, 180)}</p>
      )}
      <textarea
        aria-label={t('r20.copilot.askPlaceholder')} placeholder={t('r20.copilot.askPlaceholder')}
        rows={2} value={input} onChange={(event) => setInput(event.target.value)} disabled={Boolean(copilot.busy)}
        className="gn-body w-full resize-none rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5 text-[var(--ink)]"
      />
      <CopilotModelNotice hintId={hintId} modelReady={modelReady} label={label} onOpenSettings={onOpenSettings} t={t} />
      <CopilotComposerActions
        t={t} hintId={hintId} modelReady={modelReady} canAsk={canAsk} waiting={waiting}
        hasAnswer={Boolean(copilot.lastAnswer)} onAsk={onAsk} onSave={onSave}
        onStop={copilot.canStop ? () => void copilot.stop() : undefined}
      />
    </div>
  )
}

function copilotAvailability(model: ReturnType<typeof copilotModelReadiness>, failure?: I18nKey) {
  const blockingFailure = failure === 'r30Copilot.credentialMissing' || failure === 'r30Copilot.modelUnavailable'
    ? failure : undefined
  const modelReady = model.ready && !blockingFailure
  const label = blockingFailure ?? (model.reason === 'credential_missing' ? 'r30Copilot.credentialMissing' : 'r30Copilot.modelUnavailable')
  return { modelReady, label }
}

function CopilotModelNotice({ t, hintId, modelReady, label, onOpenSettings }: {
  t: Translate; hintId: string; modelReady: boolean; label: I18nKey; onOpenSettings?: () => void
}) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <p id={hintId} className="gn-meta min-w-0 break-words text-[var(--ink-muted)]">
        {t(modelReady ? 'r20.copilot.groundedHint' : label)}
      </p>
      {!modelReady && onOpenSettings && (
        <button type="button" data-copilot-model-settings="" className="gn-caption font-medium underline" onClick={onOpenSettings}>
          {t('r30Copilot.openModelSettings')}
        </button>
      )}
    </div>
  )
}

function CopilotComposerActions({ t, hintId, modelReady, canAsk, waiting, hasAnswer, onAsk, onStop, onSave }: {
  t: Translate; hintId: string; modelReady: boolean; canAsk: boolean; waiting: boolean; hasAnswer: boolean
  onAsk: (mode: CopilotQuestionMode) => void; onStop?: () => void; onSave: () => void
}) {
  return (
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
      <button type="button" data-copilot-ask-local="" disabled={waiting || !canAsk} onClick={() => onAsk('local')}
        className="gn-caption inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-50"
      ><Send size={14} aria-hidden />{t('r20.copilot.askLocal')}</button>
      <button type="button" data-copilot-ask-grounded="" aria-describedby={hintId} disabled={waiting || !canAsk || !modelReady} onClick={() => onAsk('grounded')}
        className="gn-caption inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] disabled:opacity-50"
      >{t('r20.copilot.askGrounded')}</button>
      {onStop && <button type="button" onClick={onStop} className="gn-caption inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1.5 text-[var(--ink-muted)]">
        <Square size={14} aria-hidden />{t('r20.copilot.abort')}
      </button>}
      <button type="button" onClick={onSave} disabled={waiting || !hasAnswer}
        className="gn-caption ml-auto inline-flex cursor-pointer items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1.5 text-[var(--ink-muted)] disabled:opacity-50"
      ><BookmarkPlus size={14} aria-hidden />{t('r20.copilot.saveToDossier')}</button>
    </div>
  )
}
