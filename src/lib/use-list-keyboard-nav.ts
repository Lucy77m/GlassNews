import { useEffect } from 'react'

export interface ListKeyboardNavOptions<T> {
  enabled: boolean
  items: readonly T[]
  selectedIndex: number
  onSelectItem: (item: T, index: number) => void
  onOpenExternal?: (item: T) => void
  onToggleSave?: (item: T) => void
}

export function shouldIgnoreListShortcut(
  event: Pick<
    KeyboardEvent,
    'defaultPrevented' | 'isComposing' | 'keyCode' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target'
  >,
): boolean {
  if (event.defaultPrevented) return true
  if (event.isComposing || event.keyCode === 229) return true
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return true

  const target = event.target as HTMLElement | null
  if (!target) return false
  const tag = target.tagName?.toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  if (
    typeof target.closest === 'function' &&
    target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"]')
  ) {
    return true
  }
  return false
}

export function computeNextListIndex(
  selectedIndex: number,
  length: number,
  direction: 'next' | 'prev',
): number {
  if (length <= 0) return -1
  if (selectedIndex < 0 || selectedIndex >= length) {
    return direction === 'next' ? 0 : length - 1
  }
  const delta = direction === 'next' ? 1 : -1
  return Math.max(0, Math.min(length - 1, selectedIndex + delta))
}

export function useListKeyboardNav<T>({
  enabled,
  items,
  selectedIndex,
  onSelectItem,
  onOpenExternal,
  onToggleSave,
}: ListKeyboardNavOptions<T>): void {
  useEffect(() => {
    if (!enabled) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (shouldIgnoreListShortcut(event)) return
      if (items.length === 0) return

      const key = event.key.toLowerCase()
      if (key === 'j' || key === 'k') {
        const nextIdx = computeNextListIndex(selectedIndex, items.length, key === 'j' ? 'next' : 'prev')
        if (nextIdx >= 0 && nextIdx !== selectedIndex) {
          event.preventDefault()
          onSelectItem(items[nextIdx], nextIdx)
        }
        return
      }

      const currentIdx = selectedIndex >= 0 && selectedIndex < items.length ? selectedIndex : 0
      const currentItem = items[currentIdx]
      if (!currentItem) return

      if (key === 'o' && onOpenExternal) {
        event.preventDefault()
        onOpenExternal(currentItem)
        return
      }

      if (key === 's' && onToggleSave) {
        event.preventDefault()
        onToggleSave(currentItem)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, items, selectedIndex, onSelectItem, onOpenExternal, onToggleSave])
}
