import { useEffect, useRef, type RefObject } from 'react'
import type { KeymapSettings } from '../contracts/r20'
import { validateEditorialKey } from '../settings/defaults'
import { resolveEditorialKeymap } from './keymap'

export const EDITORIAL_GG_WINDOW_MS = 600
export const EDITORIAL_DISCUSSIONS_EVENT = 'gn:expand-discussions'

export type EditorialNavigationDirection = 'next' | 'prev'

export interface EditorialKeySequenceState {
  lastKey: string | null
  lastTime: number
}

export interface EditorialKeySequenceResult {
  state: EditorialKeySequenceState
  triggerScrollTop: boolean
}

export function resolveEditorialScrollBehavior(motionOff: boolean, prefersReducedMotion = false): ScrollBehavior {
  return motionOff || prefersReducedMotion ? 'auto' : 'smooth'
}

export function hasReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function isEditorialNavTargetIgnored(target: EventTarget | null | undefined): boolean {
  if (!target) return false
  const el = target as Partial<HTMLElement> & {
    tagName?: string
    isContentEditable?: boolean
    closest?: (selector: string) => Element | null
  }
  const tag = el.tagName?.toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable === true) return true
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="combobox"], [role="searchbox"]')) {
        return true
      }
    } catch {
      return false
    }
  }
  return false
}

export function hasEditorialBlockingOverlay(doc?: Document | null): boolean {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null)
  if (!targetDoc || typeof targetDoc.querySelector !== 'function') return false
  try {
    const modal = targetDoc.querySelector('[aria-modal="true"]') as HTMLElement | null
    if (modal) {
      const rects = typeof modal.getClientRects === 'function' ? modal.getClientRects().length : 1
      if (rects > 0) return true
    }
    if (targetDoc.querySelector('main[aria-hidden="true"]')) return true
  } catch {
    return false
  }
  return false
}

export function isEditorialKeyEventIgnored(
  event: Pick<
    KeyboardEvent,
    'defaultPrevented' | 'isComposing' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target'
  >,
  options?: { blocked?: boolean },
): boolean {
  if (options?.blocked) return true
  if (event.defaultPrevented) return true
  if (event.isComposing || event.keyCode === 229) return true
  if (event.ctrlKey || event.metaKey || event.altKey) return true
  if (isEditorialNavTargetIgnored(event.target)) return true
  const target = event.target as Partial<HTMLElement> | null
  if (target && typeof target.closest === 'function') {
    try {
      if (target.closest('[inert], [aria-hidden="true"]')) return true
    } catch {
      return false
    }
  }
  return false
}

export function advanceEditorialSequence(
  previous: EditorialKeySequenceState,
  key: string,
  now: number,
  windowMs = EDITORIAL_GG_WINDOW_MS,
): EditorialKeySequenceResult {
  const normalized = String(key ?? '').toLowerCase()
  const elapsed = now - previous.lastTime
  if (normalized === 'g' && previous.lastKey === 'g' && elapsed >= 0 && elapsed <= windowMs) {
    return { state: { lastKey: null, lastTime: 0 }, triggerScrollTop: true }
  }
  if (normalized === 'g') {
    return { state: { lastKey: 'g', lastTime: now }, triggerScrollTop: false }
  }
  return { state: { lastKey: null, lastTime: 0 }, triggerScrollTop: false }
}

export function normalizeEditorialEventKey(raw: string): string {
  if (raw === ' ') return 'Space'
  return validateEditorialKey(raw) ?? raw
}

export function matchesEditorialKeyBinding(eventKey: string, configured: string): boolean {
  const target = validateEditorialKey(configured)
  if (!target) return false
  return normalizeEditorialEventKey(eventKey) === target
}

export function findPrimaryScrollContainer(root: HTMLElement | Document | null | undefined): HTMLElement | null {
  if (!root) return null
  const ownerDoc: Document | null = (root as Node).ownerDocument ?? (root as Document)
  if (!ownerDoc) return null
  const win: Window | null = ownerDoc.defaultView ?? (typeof window !== 'undefined' ? window : null)
  if (!win) return null
  const Ctor = (win as unknown as { HTMLElement?: typeof HTMLElement }).HTMLElement
  if (!Ctor) return null
  const candidates: Array<{ el: HTMLElement; area: number; scrolled: boolean }> = []
  const consider = (node: Element) => {
    if (!(node instanceof Ctor)) return
    const el = node as HTMLElement
    const range = el.scrollHeight - el.clientHeight
    if (!Number.isFinite(range) || range <= 4) return
    const style = win.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return
    const overflowY = style.overflowY
    if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    candidates.push({ el, area: rect.width * rect.height, scrolled: el.scrollTop > 0 })
  }
  if (root instanceof Ctor) {
    const rootEl = root as HTMLElement
    consider(rootEl)
    rootEl.querySelectorAll('*').forEach(consider)
  } else if (typeof (root as Document).querySelectorAll === 'function') {
    (root as Document).querySelectorAll('*').forEach(consider)
  }
  if (!candidates.length) return null
  candidates.sort((a, b) => {
    if (a.scrolled !== b.scrolled) return a.scrolled ? -1 : 1
    return b.area - a.area
  })
  return candidates[0].el
}

export function applyEditorialScroll(
  action: 'top' | 'bottom',
  container: HTMLElement | null,
  behavior: ScrollBehavior = 'smooth',
): boolean {
  if (!container) return false
  const maxTop = Math.max(0, container.scrollHeight - container.clientHeight)
  const top = action === 'top' ? 0 : maxTop
  try {
    if (typeof container.scrollTo === 'function') container.scrollTo({ top, behavior })
    else container.scrollTop = top
  } catch {
    try {
      container.scrollTop = top
    } catch {
      return false
    }
  }
  return true
}

export function triggerDiscussions(
  root: HTMLElement | Document | null | undefined,
  behavior: ScrollBehavior = 'smooth',
): HTMLElement | null {
  if (!root || typeof (root as ParentNode).querySelector !== 'function') return null
  const anchor = (root as ParentNode).querySelector<HTMLElement>('[data-discussions-anchor]')
  if (!anchor) return null
  try {
    if (typeof anchor.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      anchor.dispatchEvent(new CustomEvent(EDITORIAL_DISCUSSIONS_EVENT, { bubbles: true }))
    }
  } catch {
    /* ignore */
  }
  try {
    if (typeof anchor.scrollIntoView === 'function') anchor.scrollIntoView({ block: 'start', behavior })
  } catch {
    /* ignore */
  }
  return anchor
}

export interface EditorialNavigationActions {
  scrollTop?: boolean
  scrollBottom?: boolean
  moveNext?: boolean
  movePrev?: boolean
  toggleRead?: boolean
  toggleDiscussions?: boolean
}

export interface EditorialNavigationOptions {
  enabled?: boolean
  blocked?: boolean
  rootRef?: RefObject<HTMLElement | null>
  keymap?: KeymapSettings | null
  motionOff?: boolean
  actions?: EditorialNavigationActions
  onMove?: (direction: EditorialNavigationDirection) => void
  onToggleRead?: () => void
  onToggleDiscussions?: (anchor: HTMLElement | null) => void
}

export function useEditorialNavigationKeys(options: EditorialNavigationOptions): void {
  const optionsRef = useRef(options)
  const sequenceRef = useRef<EditorialKeySequenceState>({ lastKey: null, lastTime: 0 })
  const enabled = options.enabled !== false

  useEffect(() => {
    optionsRef.current = options
  })

  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent) => {
      const current = optionsRef.current
      if (current.enabled === false) return
      const blocked = Boolean(current.blocked) || hasEditorialBlockingOverlay()
      if (isEditorialKeyEventIgnored(event, { blocked })) return

      const actions = current.actions ?? {}
      const keymap = resolveEditorialKeymap(current.keymap)
      const key = event.key
      const lower = key.toLowerCase()
      const shift = event.shiftKey
      const resetSequence = () => {
        sequenceRef.current = { lastKey: null, lastTime: 0 }
      }
      const root = () => current.rootRef?.current ?? (typeof document !== 'undefined' ? document : null)

      if (actions.scrollTop && !shift && matchesEditorialKeyBinding(key, keymap.scrollToTop)) {
        event.preventDefault()
        resetSequence()
        const container = findPrimaryScrollContainer(root())
        const behavior = resolveEditorialScrollBehavior(Boolean(current.motionOff), hasReducedMotionPreference())
        applyEditorialScroll('top', container, behavior)
        return
      }

      if (actions.scrollBottom && shift && key === 'G') {
        event.preventDefault()
        resetSequence()
        const container = findPrimaryScrollContainer(root())
        const behavior = resolveEditorialScrollBehavior(Boolean(current.motionOff), hasReducedMotionPreference())
        applyEditorialScroll('bottom', container, behavior)
        return
      }

      if (actions.scrollTop && !shift && lower === 'g') {
        const next = advanceEditorialSequence(sequenceRef.current, 'g', Date.now())
        sequenceRef.current = next.state
        if (next.triggerScrollTop) {
          event.preventDefault()
          const container = findPrimaryScrollContainer(root())
          const behavior = resolveEditorialScrollBehavior(Boolean(current.motionOff), hasReducedMotionPreference())
          applyEditorialScroll('top', container, behavior)
        }
        return
      }

      resetSequence()

      if (actions.toggleDiscussions && !shift && matchesEditorialKeyBinding(key, keymap.toggleDiscussions)) {
        event.preventDefault()
        const behavior = resolveEditorialScrollBehavior(Boolean(current.motionOff), hasReducedMotionPreference())
        const anchor = triggerDiscussions(root(), behavior)
        current.onToggleDiscussions?.(anchor)
        return
      }

      if (!shift && (actions.moveNext || actions.movePrev) && (lower === 'j' || lower === 'k')) {
        if (lower === 'j' && actions.moveNext) {
          event.preventDefault()
          current.onMove?.('next')
          return
        }
        if (lower === 'k' && actions.movePrev) {
          event.preventDefault()
          current.onMove?.('prev')
          return
        }
      }

      if (actions.toggleRead && !shift && lower === 'm') {
        event.preventDefault()
        current.onToggleRead?.()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
