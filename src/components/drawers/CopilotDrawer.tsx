import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { findShortcutActionForEvent } from '@/lib/keymap'
import { useLayer } from '@/lib/layer-stack'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { getR20Bridge } from '@/platform/r20-bridge'
import { useDesktopSettings } from '@/settings/store'
import { COPILOT_OPEN_EVENT, type CopilotOpenContext } from './copilot-open'
import {
  CopilotComposer,
  CopilotHistory,
  CopilotMessages,
  CopilotScopeBar,
  type CopilotChip,
  type CopilotScopePreset,
} from './CopilotDrawerPanels'
import {
  copilotModelReadiness,
  copilotQuestionInput,
  useCopilotConversation,
  type CopilotQuestionMode,
} from './use-copilot-conversation'

/** A paper drawer: local evidence is free; any model call requires a separate explicit action. */
type CopilotDrawerProps = { onOpenModelSettings?: () => void }

function resolveInitialPreset(next: CopilotOpenContext): CopilotScopePreset {
  if (next.scopeKind === 'library') return 'library'
  if (next.scopeKind === 'dossier') return 'dossier'
  if (next.scopeKind === 'query') return 'all'
  return 'context'
}

export function CopilotDrawer({ onOpenModelSettings }: CopilotDrawerProps) {
  const { t } = useI18n()
  const desktopSettings = useDesktopSettings()
  const bridge = useMemo(() => getR20Bridge()?.copilot, [])
  const [context, setContext] = useState<CopilotOpenContext | null>(null)
  const [input, setInput] = useState('')
  const [scopePreset, setScopePreset] = useState<CopilotScopePreset>('context')
  const [dossiers, setDossiers] = useState<DossierSummary[]>([])
  const [selectedDossierId, setSelectedDossierId] = useState('')
  const copilot = useCopilotConversation(bridge)
  const { loadSessions, resetView } = copilot
  const visible = context !== null
  const drawerRef = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  function loadDossierOptions(preferredId?: string) {
    const dossierBridge = getDossierBridge()
    if (!dossierBridge) return
    void dossierBridge
      .list({ status: 'all', limit: 100 })
      .then((rows) => {
        setDossiers(rows)
        setSelectedDossierId((prev) => {
          if (preferredId && rows.some((r) => r.id === preferredId)) return preferredId
          if (prev && rows.some((r) => r.id === prev)) return prev
          return rows[0]?.id ?? ''
        })
      })
      .catch(() => {})
  }

  function show(next: CopilotOpenContext) {
    const active = document.activeElement
    if (active instanceof HTMLElement && !drawerRef.current?.contains(active)) returnFocus.current = active
    resetView()
    setContext(next)
    setScopePreset(resolveInitialPreset(next))
    setSelectedDossierId(next.scopeKind === 'dossier' ? next.scopeEntityId ?? '' : '')
    setInput(next.query ?? next.selectionText?.slice(0, 500) ?? '')
    void loadSessions()
    if (next.scopeKind === 'dossier') loadDossierOptions(next.scopeEntityId)
  }

  function close(restoreFocus = true) {
    const target = returnFocus.current
    returnFocus.current = null
    resetView()
    setContext(null)
    if (restoreFocus && target?.isConnected) target.focus({ preventScroll: true })
  }

  const openFromEvent = useEffectEvent((event: Event) => show((event as CustomEvent<CopilotOpenContext>).detail ?? {}))
  const keyFromEvent = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    if (findShortcutActionForEvent(event, desktopSettings.settings.shortcuts.keymap) !== 'openCopilot') return
    event.preventDefault()
    if (visible) close()
    else show({})
  })
  useLayer(visible, close, { kind: 'drawer' })
  useEffect(() => {
    const onOpen = (event: Event) => openFromEvent(event)
    const onKeyDown = (event: KeyboardEvent) => keyFromEvent(event)
    window.addEventListener(COPILOT_OPEN_EVENT, onOpen)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener(COPILOT_OPEN_EVENT, onOpen)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  useEffect(() => {
    if (visible) (drawerRef.current?.querySelector<HTMLElement>('textarea') ?? drawerRef.current?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
  }, [visible])

  if (!context) return null
  const model = copilotModelReadiness(desktopSettings)

  const resolveEffectiveContext = (): CopilotOpenContext => {
    if (scopePreset === 'library') return { selectionText: context.selectionText, scopeKind: 'library' }
    if (scopePreset === 'dossier') {
      return {
        selectionText: context.selectionText,
        scopeKind: 'dossier',
        scopeEntityId: selectedDossierId || undefined,
      }
    }
    if (scopePreset === 'all') return { selectionText: context.selectionText, scopeKind: 'query' }
    return context
  }

  const dossierBlocked = scopePreset === 'dossier' && !selectedDossierId
  const submit = (mode: CopilotQuestionMode, query = input.trim()) => {
    if (dossierBlocked) return
    const effective = resolveEffectiveContext()
    void copilot.ask(mode, copilotQuestionInput(effective, query, copilot.sessionId), () =>
      setInput((draft) => (draft === input ? '' : draft)),
    )
  }
  const askQuick = (chip: CopilotChip) => {
    const question = t(chip.label)
    const subject = (input.trim() || context.query || '').slice(0, 160)
    submit('local', subject ? t('r30Copilot.chipSubject', { subject, question }) : question)
  }
  const save = () => {
    const message = copilot.lastAnswer
    if (!message) return
    const title = input.trim() || copilot.sessions.find((item) => item.id === copilot.sessionId)?.title || t('r20.copilot.title')
    void copilot.saveNote(message, title.slice(0, 60), t('r20.copilot.title'))
  }

  return (
    <>
    <button type="button" aria-label={t('r20.copilot.close')} tabIndex={-1} onClick={() => close()}
      className="fixed inset-x-0 top-[var(--gn-titlebar-h)] bottom-0 z-40 bg-[var(--ink)]/12 motion-safe:transition-opacity" />
    <aside
      ref={drawerRef}
      aria-label={t('r20.copilot.title')}
      data-copilot-drawer=""
      className="fixed top-[var(--gn-titlebar-h)] bottom-0 right-0 z-50 flex w-[min(460px,92vw)] min-w-0 flex-col border-l border-[var(--rule-strong)] bg-[var(--paper)] shadow-[var(--shadow-popover)]"
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--rule)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('r20.copilot.title')}</h2>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.copilot.subtitle')}</p>
        </div>
        <EditorialButton type="button" variant="icon" className="size-7 shrink-0" aria-label={t('r20.copilot.close')} title={t('r20.copilot.close')} onClick={() => close()}>
          <X size={14} aria-hidden />
        </EditorialButton>
      </header>

      {bridge ? (
        <>
          <CopilotHistory copilot={copilot} t={t} />
          <CopilotScopeBar
            t={t}
            scope={scopePreset}
            onScopeChange={(next) => {
              setScopePreset(next)
              if (next === 'dossier') loadDossierOptions()
            }}
            dossiers={dossiers}
            selectedDossierId={selectedDossierId}
            onSelectDossier={setSelectedDossierId}
            disabled={Boolean(copilot.busy)}
          />
          <CopilotMessages
            copilot={copilot}
            t={t}
            onQuick={askQuick}
            onInAppJump={() => close(false)}
          />
          <CopilotComposer
            context={context} t={t} input={input} setInput={setInput} model={model}
            copilot={copilot} dossierBlocked={dossierBlocked} onAsk={submit} onSave={save}
            onOpenSettings={onOpenModelSettings ? () => { close(false); onOpenModelSettings() } : undefined}
          />
        </>
      ) : <p className="gn-body p-4 text-[var(--ink-muted)]" role="alert">{t('r20.copilot.noBridge')}</p>}
    </aside>
    </>
  )
}
