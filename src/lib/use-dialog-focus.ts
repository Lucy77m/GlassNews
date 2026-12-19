import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')
const dialogStack: HTMLElement[] = []

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => {
      if (el.tabIndex < 0 || el.hasAttribute('disabled')) return false
      if (el.getAttribute('aria-hidden') === 'true') return false
      if (el.closest('[inert]') || el.getClientRects().length === 0) return false
      const style = window.getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') return false
      return true
    },
  )
}

export function useDialogFocus(
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  active = true,
): void {
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!active) return
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const container = containerRef.current
    if (!container) return
    dialogStack.push(container)

    const focusTimer = window.requestAnimationFrame(() => {
      if (dialogStack.at(-1) !== container) return
      const currentActive = document.activeElement
      if (currentActive instanceof HTMLElement && currentActive !== container && container.contains(currentActive)) {
        return
      }
      const preferred =
        container.querySelector<HTMLElement>('[data-autofocus]') ??
        getFocusableElements(container)[0] ??
        container
      if (!container.hasAttribute('tabindex') && preferred === container) {
        container.setAttribute('tabindex', '-1')
      }
      preferred.focus({ preventScroll: true })
    })

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || dialogStack.at(-1) !== container) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onCloseRef.current()
        return
      }

      if (event.key !== 'Tab' || !container) return
      const focusables = getFocusableElements(container)
      if (focusables.length === 0) {
        event.preventDefault()
        return
      }

      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const activeEl = document.activeElement as HTMLElement | null

      if (!activeEl || !container.contains(activeEl)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
        return
      }

      if (event.shiftKey && activeEl === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.cancelAnimationFrame(focusTimer)
      window.removeEventListener('keydown', handleKeyDown, true)
      const index = dialogStack.lastIndexOf(container)
      if (index >= 0) dialogStack.splice(index, 1)
      window.requestAnimationFrame(() => {
        const activeDialog = dialogStack.at(-1)
        if (previousFocus?.isConnected && !previousFocus.closest('[inert]') && (!activeDialog || activeDialog.contains(previousFocus))) previousFocus.focus({ preventScroll: true })
      })
    }
  }, [active, containerRef])
}
