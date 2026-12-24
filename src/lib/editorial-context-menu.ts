import { useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react'
import type { AddDossierItemInput } from '@/contracts/dossier'
import type { I18nKey } from '@/i18n'
import { getPlatformAdapter } from '@/platform'
import { isReadTrackingParam } from './read-state-keys'
import type { EditorialCurationTarget } from './editorial-curation-subject'

type Trigger = 'hotspot' | 'channel' | 'saved' | 'toolbar' | 'title'
type Point = { x: number; y: number }
export type EditorialAction = { id: string; label: I18nKey; run: () => void }
export type EditorialGroup = { id: string; items: readonly EditorialAction[] }

export type EditorialSubject = {
  title: string
  url?: string
  dossier?: AddDossierItemInput
  openTab?: () => void
  curation?: EditorialCurationTarget
  read?: { value: boolean; set: () => void }
  follow?: { value: boolean; set: () => void }
  bookmark?: { value: boolean; set: () => void }
  /** Extra action groups can be supplied by the owning editor. */
  extraGroups?: readonly EditorialGroup[]
}

export type EditorialRequest = {
  anchor: Point
  trigger: HTMLElement
  focusReturn: HTMLElement
  curationOnly?: boolean
  /** Opened by a button of its own, so a second press closes it again. */
  fromButton?: boolean
  subject: EditorialSubject
}
export type EditorialTriggerProps = ReturnType<typeof editorialTriggerProps>

let current: EditorialRequest | null = null
const subscribers = new Set<() => void>()
const subscribe = (callback: () => void) => {
  subscribers.add(callback)
  return () => { subscribers.delete(callback) }
}
const getRequest = () => current
const getOpen = () => current !== null

export const useEditorialMenuRequest = () => useSyncExternalStore(subscribe, getRequest, getRequest)
export const useEditorialMenuOpen = () => useSyncExternalStore(subscribe, getOpen, getOpen)

function publish(request: EditorialRequest | null) {
  current = request
  subscribers.forEach((callback) => callback())
}

export function dismissEditorialMenu(restoreFocus = false, request = current) {
  if (!request || current !== request) return
  publish(null)
  if (restoreFocus && request.focusReturn.isConnected) {
    request.focusReturn.focus({ preventScroll: true })
  }
}

function openFromButton(trigger: HTMLElement, subject: EditorialSubject, curationOnly: boolean): void {
  if (!isWindowsEditorialMenu()) return
  if (current?.fromButton && current.trigger === trigger) {
    dismissEditorialMenu(true, current)
    return
  }
  const rect = trigger.getBoundingClientRect()
  publish({ trigger, focusReturn: trigger, subject, anchor: { x: rect.right, y: rect.bottom }, curationOnly, fromButton: true })
}

export function openEditorialCurationMenu(trigger: HTMLElement, subject: EditorialSubject): void {
  openFromButton(trigger, subject, true)
}

/** The full right-click menu, reached from a visible button. */
export function openEditorialMenu(trigger: HTMLElement, subject: EditorialSubject): void {
  openFromButton(trigger, subject, false)
}

export function isWindowsEditorialMenu(): boolean {
  return getPlatformAdapter().desktop?.platform === 'win32'
}

const allowsTrigger = (target: EventTarget | null) => target instanceof Element &&
  !target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-editorial-context-menu]')

function invokeTrigger(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, anchor: Point, subject: () => EditorialSubject | undefined) {
  if (event.defaultPrevented || !allowsTrigger(event.target)) return
  const item = subject()
  if (!item) return
  const focusable = (event.target as Element).closest<HTMLElement>('button:not(:disabled), a[href], [tabindex]')
  const trigger = event.currentTarget
  event.preventDefault()
  event.stopPropagation()
  publish({ anchor, trigger, focusReturn: focusable && trigger.contains(focusable) ? focusable : trigger, subject: item })
}

function hasTitleSelection(root: HTMLElement) {
  const selection = window.getSelection?.()
  return Boolean(selection?.anchorNode && root.contains(selection.anchorNode) && selection.toString())
}

export function editorialTriggerProps(trigger: Trigger, subject: () => EditorialSubject | undefined) {
  if (!isWindowsEditorialMenu()) return undefined
  return {
    'data-editorial-trigger': trigger,
    'aria-haspopup': 'menu' as const,
    onContextMenu(event: MouseEvent<HTMLElement>) {
      if (trigger === 'title' && hasTitleSelection(event.currentTarget)) return
      const rect = event.currentTarget.getBoundingClientRect()
      invokeTrigger(event, event.clientX || event.clientY
        ? { x: event.clientX, y: event.clientY }
        : { x: rect.left, y: rect.bottom }, subject)
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
      if (event.nativeEvent.isComposing || event.repeat || !(event.target instanceof HTMLElement)) return
      const rect = event.target.getBoundingClientRect()
      invokeTrigger(event, { x: rect.left, y: rect.bottom }, subject)
    },
  }
}

export function editorialMenuPosition(anchor: Point, size: { width: number; height: number }, viewport: { width: number; height: number }): Point {
  const gutter = 8
  const axis = (offset: number, extent: number, available: number) =>
    Math.min(Math.max(gutter, offset), Math.max(gutter, available - extent - gutter))
  return { x: axis(anchor.x, size.width, viewport.width), y: axis(anchor.y, size.height, viewport.height) }
}

export function cleanEditorialLink(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return undefined
    // Preserve duplicate parameters, order, path, escaping and meaningful article fragments.
    const kept = url.search.slice(1).split('&').filter((part) => {
      try {
        const key = decodeURIComponent(part.split('=', 1)[0].replaceAll('+', ' '))
        return !isReadTrackingParam(key)
      } catch {
        return true
      }
    }).join('&')
    if (kept !== url.search.slice(1)) url.search = kept
    return url.href
  } catch {
    return undefined
  }
}

export function editorialMarkdownLink(title: string, url: string): string {
  const escapedUrl = url.replace(/[()]/g, (part) => part === '(' ? '%28' : '%29')
  const safeTitle = (title.trim() || url).replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
  return '[' + safeTitle + '](' + escapedUrl + ')'
}

export function editorialReadingActions(subject: EditorialSubject): EditorialAction[] {
  const items: EditorialAction[] = []
  if (subject.openTab) items.push({ id: 'open-tab', label: 'r30.editorial.openTab', run: subject.openTab })
  if (subject.read) items.push({
    id: 'read', label: subject.read.value ? 'channels.markAsUnread' : 'modals.markAsRead', run: subject.read.set,
  })
  if (subject.follow) items.push({
    id: 'follow', label: subject.follow.value ? 'r30.editorial.unfollow' : 'r30.editorial.follow', run: subject.follow.set,
  })
  if (subject.bookmark) items.push({
    id: 'bookmark', label: subject.bookmark.value ? 'r30.editorial.unbookmark' : 'r30.editorial.bookmark', run: subject.bookmark.set,
  })
  return items
}
