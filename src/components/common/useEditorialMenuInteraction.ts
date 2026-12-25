import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useLayer } from '@/lib/layer-stack'
import { dismissEditorialMenu, editorialMenuPosition, type EditorialRequest } from '@/lib/editorial-context-menu'

function enabledMenuItems(menu: HTMLElement): HTMLButtonElement[] {
  return [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])')]
}

function focusItem(menu: HTMLElement, item: HTMLElement | undefined) {
  const target = item ?? menu
  target.focus({ preventScroll: true })
  item?.scrollIntoView?.({ block: 'nearest' })
}

function navigate(menu: HTMLElement, key: string) {
  const items = enabledMenuItems(menu)
  if (!items.length) return
  const index = items.findIndex((item) => item === document.activeElement)
  const step = key === 'ArrowUp' ? -1 : 1
  const offset = index === -1 && step < 0 ? 0 : index
  const target = key === 'Home' ? 0 : key === 'End' ? items.length - 1 :
    (offset + step + items.length) % items.length
  focusItem(menu, items[target])
}

function handleMenuKey(event: KeyboardEvent, menu: HTMLElement, request: EditorialRequest) {
  // Escape belongs to the layer stack.
  if (event.isComposing || event.key === 'Escape') return
  if (event.key === 'Tab') {
    dismissEditorialMenu(true, request)
    event.stopPropagation()
    return
  }
  // The portal owns keys until dismissal; never also trigger a shell shortcut.
  event.preventDefault()
  event.stopImmediatePropagation()
  if (menu.getAttribute('aria-hidden') === 'true') {
    return
  } else if (event.key === 'Enter' || event.key === ' ') {
    enabledMenuItems(menu).find((button) => button === document.activeElement)?.click()
  } else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    navigate(menu, event.key)
  }
}

export function useEditorialMenuInteraction(
  menuRef: RefObject<HTMLDivElement | null>, request: EditorialRequest, returnAction: string | undefined, ready: boolean,
) {
  const backTo = useRef<{ request: EditorialRequest; id: string } | null>(null)
  useLayer(true, () => dismissEditorialMenu(true, request), { kind: 'menu' })
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu) return
    const position = () => {
      const { width, height } = menu.getBoundingClientRect()
      const { x, y } = editorialMenuPosition(request.anchor, { width, height }, {
        width: window.innerWidth, height: window.innerHeight,
      })
      menu.style.left = x + 'px'
      menu.style.top = y + 'px'
    }
    position()
    const sizing = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(position)
    sizing?.observe(menu)
    const onPointer = (event: Event) => {
      if (!(event.target instanceof Node) || menu.contains(event.target)) return
      if (request.fromButton && request.trigger.contains(event.target)) return
      dismissEditorialMenu(false, request)
    }
    const onBlur = () => dismissEditorialMenu(false, request)
    const onKey = (event: KeyboardEvent) => handleMenuKey(event, menu, request)
    window.addEventListener('resize', position)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      sizing?.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [menuRef, request])
  useLayoutEffect(() => {
    const menu = menuRef.current
    if (!menu || !ready) return
    const previous = backTo.current
    const preferred = !returnAction && previous?.request === request
      ? enabledMenuItems(menu).find((button) => button.dataset.editorialAction === previous.id) : undefined
    focusItem(menu, preferred ?? enabledMenuItems(menu)[0])
    backTo.current = returnAction ? { request, id: returnAction } : null
  }, [menuRef, request, returnAction, ready])
}
