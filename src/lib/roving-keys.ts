import type { KeyboardEvent } from 'react'

const ITEMS = '[role="tab"], [role="radio"], [role^="menuitem"]'
const KEYS = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End']

/** A group has one tab stop: the selected item, or the first when none is selected. */
export const rovingTabIndex = (index: number, selected: number): 0 | -1 => (index === Math.max(0, selected) ? 0 : -1)

/**
 * Arrow keys, Home and End for a tab strip, a segmented control or a menu. Put it on the container.
 * Tabs and segments also select what they reach; `select: false` leaves that to Enter and Space.
 * From elsewhere in the container, such as a text field, only up and down enter the group.
 */
export function onRovingKeyDown(event: KeyboardEvent<HTMLElement>, { items = ITEMS, select = true }: { items?: string; select?: boolean } = {}): void {
  if (event.defaultPrevented || !KEYS.includes(event.key) || event.nativeEvent.isComposing) return
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const group = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(items)).filter((node) => !node.hasAttribute('disabled'))
  const from = group.indexOf((event.target as Element).closest<HTMLElement>(items)!)
  if (!group.length || (from < 0 && event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  event.preventDefault()
  event.stopPropagation()
  const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? group.length - 1
    : from < 0 ? (back ? group.length - 1 : 0) : (from + (back ? -1 : 1) + group.length) % group.length
  const target = group[next]!
  target.focus()
  if (select && /^(tab|radio)$/.test(target.getAttribute('role') ?? '')) target.click()
}
