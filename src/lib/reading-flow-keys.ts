import { hasEditorialBlockingOverlay, isEditorialKeyEventIgnored } from '@/lib/use-editorial-navigation-keys'

export const READING_FLOW_ROOT = '[data-r30-reading-flow]'
export const PULSE_KEY_RAIL = '[data-pulse-key-rail]'
export const PULSE_KEY_ROW = '[data-pulse-key-row]'
export type ReadingFlowKey = 'next' | 'prev' | 'open' | 'translate' | 'save' | 'follow' | 'dossier' |
  'read' | 'prev-tab' | 'next-tab' | 'escape' | 'external'
type KeyEvent = Parameters<typeof isEditorialKeyEventIgnored>[0] & Pick<KeyboardEvent, 'key' | 'repeat'>

const bindings: ReadonlyMap<string, ReadingFlowKey> = new Map([
  ['j', 'next'], ['k', 'prev'], ['Enter', 'open'], ['t', 'translate'], ['s', 'save'],
  ['w', 'follow'], ['d', 'dossier'], ['m', 'read'], ['[', 'prev-tab'], [']', 'next-tab'],
  ['Escape', 'escape'], ['o', 'external'],
])

export function resolveReadingFlowKey(event: KeyEvent, blocked = false): ReadingFlowKey | undefined {
  if (event.shiftKey || isEditorialKeyEventIgnored(event, { blocked })) return undefined
  const action = bindings.get(event.key)
  return event.repeat && action !== 'next' && action !== 'prev' ? undefined : action
}

export function getReadingFlowTarget(event: Pick<KeyboardEvent, 'target'>): HTMLElement | null {
  return typeof HTMLElement !== 'undefined' && event.target instanceof HTMLElement ? event.target : null
}

export function isReadingFlowVisible(element: HTMLElement | null): element is HTMLElement {
  return Boolean(element && !element.closest('[hidden], [inert], [aria-hidden="true"]') && element.getClientRects().length)
}

export function hasReadingFlowMenu(root: ParentNode = document): boolean {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="menu"], [data-editorial-context-menu], .gn-dossier-popover')).some(isReadingFlowVisible)
}

export function isReadingFlowGloballyBlocked(blocked: boolean): boolean {
  return blocked || hasEditorialBlockingOverlay()
}

type ReaderLayers = {
  dossier?: boolean
  more?: boolean
  find?: boolean
  toc?: boolean
  highlight?: boolean
  original?: boolean
  related?: boolean
  exit?: boolean
}
export type ReaderEscapeLayer = keyof ReaderLayers

/** Only the first actual layer is dismissed in one Escape keydown. Modal dialogs handle capture themselves. */
export function readerEscapeLayer(layers: ReaderLayers): ReaderEscapeLayer | undefined {
  const order: ReaderEscapeLayer[] = ['dossier', 'more', 'find', 'toc', 'highlight', 'original', 'related', 'exit']
  return order.find((layer) => layers[layer])
}

export function isReadingFlowInteractive(node: HTMLElement | null): boolean {
  return Boolean(node?.closest('button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]'))
}
