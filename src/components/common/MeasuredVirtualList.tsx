import { useLayoutEffect, useMemo, useRef, useState, type Key } from 'react'
import type { VirtualListProps } from './VirtualList'
import { EMPTY_VISIBLE_RANGE, FALLBACK_ROWS, type VisibleRange } from './virtual-list-model'

type Measurement = { identity: unknown; height: number }
const identityOf = <T,>(item: T) => item

export function rowAt(offsets: number[], y: number) {
  let lo = 0
  let hi = offsets.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (offsets[mid + 1] <= y) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function MeasuredVirtualList<T>({
  items, estimateItemHeight, overscan = 6, scrollRef, selectedIndex = -1, enabled = true,
  getKey, renderRow, onVisibleRangeChange, measurementKey, measurementSession, measureIdentity = identityOf,
}: VirtualListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [scrollMissing, setScrollMissing] = useState(false)
  const [range, setRange] = useState<VisibleRange>({ start: 0, end: FALLBACK_ROWS - 1 })
  const [cache, setCache] = useState(() => measurementSession?.cache ?? ({
    width: 0, key: measurementKey, rows: new Map<Key, Measurement>(),
  }))
  const offsets = useMemo(() => {
    const result = [0]
    for (const item of items) {
      const entry = cache.rows.get(getKey(item))
      result.push(result[result.length - 1] + (entry && entry.identity === measureIdentity(item) ? entry.height : estimateItemHeight))
    }
    return result
  }, [cache, items, getKey, estimateItemHeight, measureIdentity])
  const previous = useRef(offsets)
  const focus = useRef(false)
  const restoring = useRef(Boolean(measurementSession?.current))
  const selectedKey = selectedIndex >= 0 && selectedIndex < items.length ? getKey(items[selectedIndex]) : null
  useLayoutEffect(() => {
    // Returning from another page must respect a manual scroll past the selected topic.
    focus.current = enabled && selectedKey !== null && !restoring.current
    if (enabled && items.length) restoring.current = false
  }, [enabled, selectedIndex, selectedKey, measurementKey, items.length])

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    const list = listRef.current
    if (!scroll) {
      // On the first commit a parent's scroll ref attaches after this effect. Run once more to
      // measure, and leave the scroll position to the page, which restores its own.
      focus.current = false
      setScrollMissing(true)
    }
    if (!enabled || !scroll || !list) return
    const relativeTop = () => scroll.getBoundingClientRect().top - list.getBoundingClientRect().top
    const before = previous.current
    previous.current = offsets
    if (focus.current && selectedKey !== null && scroll.clientHeight) {
      const top = relativeTop()
      if (offsets[selectedIndex] < top) scroll.scrollTop += offsets[selectedIndex] - top
      else if (offsets[selectedIndex + 1] > top + scroll.clientHeight) {
        scroll.scrollTop += offsets[selectedIndex + 1] - top - scroll.clientHeight
      }
      focus.current = cache.rows.get(selectedKey)?.identity !== measureIdentity(items[selectedIndex])
    } else if (before !== offsets && before.length === offsets.length) {
      // Keep the first visible row fixed when translation reflows overscan rows.
      const anchor = rowAt(before, relativeTop())
      scroll.scrollTop += offsets[anchor] - before[anchor]
    }

    const read = () => {
      if (!scroll.clientHeight) return
      const top = relativeTop()
      const start = rowAt(offsets, top)
      const end = Math.min(items.length - 1, rowAt(offsets, top + scroll.clientHeight - 0.01))
      setRange(old => old.start === start && old.end === end ? old : { start, end })
    }
    read()
    scroll.addEventListener('scroll', read, { passive: true })
    if (typeof ResizeObserver === 'undefined') return () => scroll.removeEventListener('scroll', read)
    const observer = new ResizeObserver(() => {
      read()
      const width = list.clientWidth
      if (!width) return
      const reset = cache.width !== width || cache.key !== measurementKey
      const rows = reset ? new Map<Key, Measurement>() : new Map(cache.rows)
      let changed = reset
      for (const el of list.querySelectorAll<HTMLElement>('[data-virtual-row]')) {
        const item = items[Number(el.dataset.rowIndex)]
        const key = getKey(item)
        const height = el.getBoundingClientRect().height
        const known = rows.get(key)
        if (height && (known?.height !== height || known.identity !== measureIdentity(item))) {
          rows.set(key, { identity: measureIdentity(item), height })
          changed = true
        }
      }
      if (changed) {
        if (rows.size > items.length) {
          const keys = new Set(items.map(getKey))
          for (const key of rows.keys()) if (!keys.has(key)) rows.delete(key)
        }
        const next = { width, key: measurementKey, rows }
        if (measurementSession) measurementSession.cache = next
        setCache(next)
      }
    })
    observer.observe(scroll)
    for (const row of list.children) observer.observe(row)
    return () => {
      observer.disconnect()
      scroll.removeEventListener('scroll', read)
    }
  }, [enabled, offsets, scrollRef, cache, measurementKey, items, selectedIndex, selectedKey, getKey, range, measurementSession, measureIdentity, scrollMissing])

  const visible = useMemo(() => enabled && items.length
    ? { start: range.start, end: Math.min(items.length - 1, range.end) }
    : EMPTY_VISIBLE_RANGE, [enabled, items.length, range])
  useLayoutEffect(() => { onVisibleRangeChange?.(visible) }, [visible, onVisibleRangeChange])
  const start = Math.max(0, visible.start - overscan)
  const end = Math.min(items.length, visible.end + 1 + overscan)
  return (
    <div ref={listRef} data-virtual-list="" data-measured-list="" data-item-count={items.length}
      className="gn-virtual-list" style={{ height: offsets[items.length] }}>
      {enabled && items.slice(start, end).map((item, i) => (
        <div key={getKey(item)} data-virtual-row="" data-row-index={start + i} className="gn-virtual-row"
          style={{ top: offsets[start + i] }}>
          {renderRow(item, start + i)}
        </div>
      ))}
    </div>
  )
}
