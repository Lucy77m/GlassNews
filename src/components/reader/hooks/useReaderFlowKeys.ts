import { useEffect, useEffectEvent, type RefObject } from 'react'
import { isWindowsEditorialMenu, useEditorialMenuOpen } from '@/lib/editorial-context-menu'
import {
  getReadingFlowTarget, hasReadingFlowMenu, isReadingFlowGloballyBlocked, isReadingFlowInteractive,
  isReadingFlowVisible, readerEscapeLayer, resolveReadingFlowKey, type ReaderEscapeLayer, type ReadingFlowKey,
} from '@/lib/reading-flow-keys'

type Handler = () => void
type ReaderActions = Partial<Record<'save' | 'follow' | 'read', Handler>>
/** Menus, the find bar and the contents list close through the layer stack before this runs. */
type EscapeActions = Partial<Record<Extract<ReaderEscapeLayer, 'original' | 'related' | 'exit'>, Handler>>

export function useReaderFlowKeys(
  rootRef: RefObject<HTMLElement | null>,
  blocked: boolean,
  actions: () => ReaderActions,
  escape: EscapeActions,
) {
  const editorialOpen = useEditorialMenuOpen()
  const enabled = isWindowsEditorialMenu()
  const handleKey = useEffectEvent((event: KeyboardEvent) => {
    const root = rootRef.current
    if (!isReadingFlowVisible(root)) return
    const target = getReadingFlowTarget(event)
    if (target && !root.contains(target) && isReadingFlowInteractive(target)) return
    const action = resolveReadingFlowKey(event, isReadingFlowGloballyBlocked(blocked || editorialOpen))
    if (!action) return

    if (action === 'escape') {
      const layer = readerEscapeLayer({
        original: Boolean(escape.original), related: Boolean(escape.related), exit: Boolean(escape.exit),
      })
      const run = layer && escape[layer as keyof EscapeActions]
      if (!run) return
      event.preventDefault()
      run()
      if (layer !== 'exit') root.focus({ preventScroll: true })
      return
    }
    if (hasReadingFlowMenu()) return
    const ownAction = action === 'save' || action === 'follow' || action === 'read'
      ? actions()[action] : buttonAction(root, action)
    if (!ownAction) return
    event.preventDefault()
    ownAction()
  })

  useEffect(() => {
    if (!enabled) return
    const onKey = (event: KeyboardEvent) => handleKey(event)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])
}

function buttonAction(root: HTMLElement, action: ReadingFlowKey): Handler | undefined {
  const selector = action === 'translate' ? '[data-r30-reader-bilingual]' :
    action === 'dossier' ? '[data-r30-reader-dossier]' : undefined
  if (!selector) return
  const button = root.querySelector<HTMLButtonElement>(selector)
  return isReadingFlowVisible(button) && !button.disabled ? () => button.click() : undefined
}
