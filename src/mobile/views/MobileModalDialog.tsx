import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react'

const modalStack: Array<{ node: HTMLDialogElement; cancel: () => void }> = []

/** Called before route history or app-exit. Busy dialogs consume back without cancelling. */
export function dismissTopMobileDialog(): boolean {
  const entry = modalStack.at(-1)
  if (!entry) return false
  entry.cancel()
  return true
}

type Props = Omit<ComponentPropsWithoutRef<'dialog'>, 'open' | 'onCancel'> & { onDismiss: () => void }

/** A mounted sheet occupies the browser's top layer; unmount returns focus to its invoking control. */
export function MobileModalDialog({ onDismiss, children, ...props }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const onDismissRef = useRef(onDismiss)
  useLayoutEffect(() => { onDismissRef.current = onDismiss }, [onDismiss])
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const entry = { node, cancel: () => onDismissRef.current() }
    modalStack.push(entry)
    node.showModal()
    return () => {
      const wasTop = modalStack.at(-1) === entry
      const i = modalStack.indexOf(entry)
      if (i >= 0) modalStack.splice(i, 1)
      if (node.open) node.close()
      if (wasTop && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog {...props} ref={ref} aria-modal="true" onKeyDown={e => {
    if (e.key !== 'Tab' || modalStack.at(-1)?.node !== ref.current) return
    const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')]
      .filter(el => !el.matches(':disabled') && el.tabIndex >= 0 && el.getClientRects().length > 0)
    const target = e.shiftKey ? buttons.at(-1) : buttons[0]
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1)
    if (!buttons.length || document.activeElement === edge) { e.preventDefault(); target?.focus() }
  }} onCancel={e => {
    e.preventDefault()
    if (modalStack.at(-1)?.node === ref.current) onDismissRef.current()
  }}>{children}</dialog>
}
