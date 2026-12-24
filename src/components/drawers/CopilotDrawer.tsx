import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { findShortcutActionForEvent } from '@/lib/keymap'
import { getR20Bridge } from '@/platform/r20-bridge'
import { useDesktopSettings } from '@/settings/store'
import { COPILOT_OPEN_EVENT, type CopilotOpenContext } from './copilot-open'
import { setCopilotDrawerOpen } from './copilot-visibility'
import { CopilotComposer, CopilotHistory, CopilotMessages, type CopilotChip } from './CopilotDrawerPanels'
import { copilotModelReadiness, copilotQuestionInput, useCopilotConversation, type CopilotQuestionMode } from './use-copilot-conversation'

/** A paper drawer: local evidence is free; any model call requires a separate explicit action. */
type CopilotDrawerProps = { onOpenModelSettings?: () => void }

export function CopilotDrawer({ onOpenModelSettings }: CopilotDrawerProps) {
  const { t } = useI18n()
  const desktopSettings = useDesktopSettings()
  const bridge = useMemo(() => getR20Bridge()?.copilot, [])
  const [context, setContext] = useState<CopilotOpenContext | null>(null)
  const [input, setInput] = useState('')
  const copilot = useCopilotConversation(bridge)
  const { loadSessions, resetView } = copilot
  const visible = context !== null
  const drawerRef = useRef<HTMLElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  function show(next: CopilotOpenContext) {
    const active = document.activeElement
    if (active instanceof HTMLElement && !drawerRef.current?.contains(active)) returnFocus.current = active
    resetView()
    setContext(next)
    setInput(next.query ?? next.selectionText?.slice(0, 500) ?? '')
    void loadSessions()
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
    // Dialogs and menus above the drawer handle their own Escape first; one press closes one layer.
    if (event.defaultPrevented) return
    if (event.key === 'Escape') {
      if (!visible || event.isComposing || event.keyCode === 229) return
      event.preventDefault()
      close()
      return
    }
    if (findShortcutActionForEvent(event, desktopSettings.settings.shortcuts.keymap) !== 'openCopilot') return
    event.preventDefault()
    if (visible) close()
    else show({})
  })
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
    setCopilotDrawerOpen(visible)
    if (visible) (drawerRef.current?.querySelector<HTMLElement>('textarea') ?? drawerRef.current?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true })
    return () => setCopilotDrawerOpen(false)
  }, [visible])

  if (!context) return null
  const model = copilotModelReadiness(desktopSettings)
  const submit = (mode: CopilotQuestionMode, query = input.trim()) =>
    void copilot.ask(mode, copilotQuestionInput(context, query, copilot.sessionId), () => setInput((draft) => draft === input ? '' : draft))
  const askQuick = (chip: CopilotChip) => {
    const question = t(chip.label)
    const subject = (input.trim() || context.query || '').slice(0, 160)
    // Context (article/topic/selection) remains bound to the existing local evidence call.
    submit('local', subject ? t('r30Copilot.chipSubject', { subject, question }) : question)
  }
  const save = () => {
    const message = copilot.lastAnswer
    if (!message) return
    const title = input.trim() || copilot.sessions.find((item) => item.id === copilot.sessionId)?.title || t('r20.copilot.title')
    void copilot.saveNote(message, title.slice(0, 60), t('r20.copilot.title'))
  }

  return (
    <aside
      ref={drawerRef}
      aria-label={t('r20.copilot.title')}
      data-copilot-drawer=""
      className="fixed inset-y-0 right-0 z-50 flex w-[min(460px,92vw)] min-w-0 flex-col border-l border-[var(--rule-strong)] bg-[var(--paper)] pt-[var(--gn-titlebar-h)] shadow-[var(--shadow-popover)]"
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-[var(--rule)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('r20.copilot.title')}</h2>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.copilot.subtitle')}</p>
        </div>
        <button type="button" className="gn-icon-btn size-7 shrink-0" aria-label={t('r20.copilot.close')} title={t('r20.copilot.close')} onClick={() => close()}>
          <X size={15} aria-hidden />
        </button>
      </header>

      {bridge ? (
        <>
          <CopilotHistory copilot={copilot} t={t} />
          <CopilotMessages copilot={copilot} t={t} onQuick={askQuick} />
          <CopilotComposer
            context={context} t={t} input={input} setInput={setInput} model={model}
            copilot={copilot} onAsk={submit} onSave={save}
            onOpenSettings={onOpenModelSettings ? () => { close(false); onOpenModelSettings() } : undefined}
          />
        </>
      ) : <p className="gn-body p-4 text-[var(--ink-muted)]" role="alert">{t('r20.copilot.noBridge')}</p>}
    </aside>
  )
}
