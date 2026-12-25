import { useEffect, useEffectEvent, useSyncExternalStore } from 'react'

/**
 * `page`   a surface that replaces the main column (settings). Fields on it may use Escape first.
 * `drawer` / `dialog`  float above pages, whatever was opened first.
 * `menu`   popovers and menus. `inline`  a short edit in place, such as naming a saved search.
 */
export type LayerKind = 'page' | 'drawer' | 'dialog' | 'menu' | 'inline'
export type Layer = {
  kind: LayerKind
  /** Called for Escape. It also decides where focus goes. */
  close: () => void
  element?: HTMLElement
  /** False when the layer can never lie over the native web page. */
  covers?: boolean
}

let layers: readonly Layer[] = []
const listeners = new Set<() => void>()
const isFloating = ({ kind }: Layer) => kind === 'dialog' || kind === 'drawer'

/** What the reader sees on top. A page hides menus opened before it, but not drawers and dialogs. */
export function topLayer(): Layer | undefined {
  let page: Layer | undefined
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]!
    if (page ? isFloating(layer) : layer.kind !== 'page') return layer
    page ??= layer
  }
  return page
}

/** The dialog that owns the Tab key. Menus opened inside it and side drawers do not take that away. */
export const topDialog = (): Layer | undefined => layers.filter(({ kind }) => kind === 'dialog').at(-1)
export const isTopDialog = (layer: Layer): boolean => topDialog() === layer

function onEscape(event: KeyboardEvent, page: boolean) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  const top = topLayer()
  if (!top || (top.kind === 'page') !== page) return
  event.preventDefault()
  event.stopImmediatePropagation()
  // Holding the key must not run through one layer after another.
  if (!event.repeat) top.close()
}
const onCapture = (event: KeyboardEvent) => onEscape(event, false)
const onBubble = (event: KeyboardEvent) => onEscape(event, true)

function publish(next: readonly Layer[]) {
  const wasEmpty = layers.length === 0
  layers = next
  if (wasEmpty && next.length) {
    window.addEventListener('keydown', onCapture, true)
    window.addEventListener('keydown', onBubble)
  } else if (!wasEmpty && !next.length) {
    window.removeEventListener('keydown', onCapture, true)
    window.removeEventListener('keydown', onBubble)
  }
  listeners.forEach((listener) => listener())
}

/** Registers an open layer and returns the function that removes it. */
export function openLayer(layer: Layer): () => void {
  publish([...layers, layer])
  return () => {
    if (layers.includes(layer)) publish(layers.filter((item) => item !== layer))
  }
}

/** Keeps a layer registered while `active`. Escape reaches `onClose` only when it is on top. */
export function useLayer(active: boolean, onClose: () => void, { kind, covers }: Pick<Layer, 'kind' | 'covers'>): void {
  const close = useEffectEvent(() => onClose())
  useEffect(() => {
    if (!active) return
    return openLayer({ kind, covers, close: () => close() })
  }, [active, kind, covers])
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const isCovering = () => layers.some((layer) => layer.covers !== false)

export const hasOpenLayer = (): boolean => layers.length > 0

/** True while anything may lie over the native web page, which always paints above the interface. */
export const useCoveringLayer = () => useSyncExternalStore(subscribe, isCovering, isCovering)
