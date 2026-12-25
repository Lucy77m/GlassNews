import { useEffect, useEffectEvent, useRef, type RefObject } from 'react'
import { useLayer } from './layer-stack'
import { READING_FLOW_ROOT } from './reading-flow-keys'

/**
 * A menu or popover: a press elsewhere closes it, Escape closes it and returns to what opened it.
 * When nothing on the page had focus, the article around it takes the focus back.
 */
export function usePopoverLayer({ open, root, trigger, onClose, covers }: {
  open: boolean
  root: RefObject<HTMLElement | null>
  trigger?: RefObject<HTMLElement | null>
  onClose: () => void
  covers?: boolean
}): void {
  const opener = useRef<HTMLElement | null>(null)
  const close = useEffectEvent(() => onClose())
  useEffect(() => {
    if (!open) return
    const active = document.activeElement
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, root])
  useLayer(open, () => {
    const article = root.current?.closest<HTMLElement>(READING_FLOW_ROOT)
    const target = trigger?.current ?? (opener.current?.isConnected ? opener.current : article)
    onClose()
    target?.focus({ preventScroll: true })
  }, { kind: 'menu', covers })
}
