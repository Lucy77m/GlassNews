import { useEffect, useLayoutEffect, useRef, useState, type Key, type ReactNode, type RefObject } from 'react'

import { EMPTY_VISIBLE_RANGE, FALLBACK_ROWS, getVisibleRange, type VisibleRange } from './virtual-list-model'
import { MeasuredVirtualList } from './MeasuredVirtualList'

export type ListMeasurements = {
  width: number
  key?: string
  rows: Map<Key, { identity: unknown; height: number }>
}

export type VirtualListProps<T> = {
  measurementKey?: string
  measureIdentity?: (item: T) => unknown
  measurementSession?: { cache?: ListMeasurements; current: number }
  items: readonly T[]
  estimateItemHeight: number
  overscan?: number
  scrollRef: RefObject<HTMLDivElement | null>
  selectedIndex?: number
  enabled?: boolean
  getKey: (item: T) => Key
  renderRow: (item: T, index: number) => ReactNode
  onVisibleRangeChange?: (range: VisibleRange) => void
}

export function VirtualList<T>(props: VirtualListProps<T>) {
  return props.measurementKey === undefined ? <FixedVirtualList {...props} /> : <MeasuredVirtualList {...props} />
}

function FixedVirtualList<T>({
  items, estimateItemHeight, overscan = 6, scrollRef, selectedIndex = -1, enabled = true,
  getKey, renderRow, onVisibleRangeChange,
}: VirtualListProps<T>) {
  const listRef = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState(() => getVisibleRange(items.length, 0, 0, estimateItemHeight))
  const [measured, setMeasured] = useState(false)

  useEffect(() => {
    const scroll = scrollRef.current
    const list = listRef.current
    if (!scroll || !list) return
    let frame = 0
    const readRange = () => {
      frame = 0
      const height = scroll.clientHeight || 0
      const offset = scroll.getBoundingClientRect().top - list.getBoundingClientRect().top
      const next = enabled ? getVisibleRange(items.length, height, offset, estimateItemHeight) : EMPTY_VISIBLE_RANGE
      setMeasured(height > 0)
      setRange((previous) => next.start === previous.start && next.end === previous.end ? previous : next)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(readRange)
    }
    readRange()
    scroll.addEventListener('scroll', schedule, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule)
    observer?.observe(scroll)
    return () => {
      cancelAnimationFrame(frame)
      scroll.removeEventListener('scroll', schedule)
      observer?.disconnect()
    }
  }, [enabled, estimateItemHeight, items.length, scrollRef])

  useEffect(() => {
    const scroll = scrollRef.current
    const list = listRef.current
    if (!enabled || !scroll?.clientHeight || !list || selectedIndex < 0 || selectedIndex >= items.length) return
    const listTop = list.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop
    const rowTop = listTop + selectedIndex * estimateItemHeight
    const rowBottom = rowTop + estimateItemHeight
    if (rowTop < scroll.scrollTop) scroll.scrollTop = rowTop
    else if (rowBottom > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = rowBottom - scroll.clientHeight
  }, [enabled, estimateItemHeight, items.length, scrollRef, selectedIndex])

  useLayoutEffect(() => { onVisibleRangeChange?.(enabled ? range : EMPTY_VISIBLE_RANGE) }, [enabled, range, onVisibleRangeChange])

  const start = measured ? Math.max(0, range.start - overscan) : 0
  const end = measured ? Math.min(items.length, range.end + 1 + overscan) : Math.min(items.length, FALLBACK_ROWS)
  return (
    <div ref={listRef} data-virtual-list="" data-item-count={items.length} className="gn-virtual-list"
      style={{ height: items.length * estimateItemHeight }}>
      {enabled && range.end >= range.start && items.slice(start, end).map((item, offset) => {
        const index = start + offset
        return (
          <div key={getKey(item)} data-virtual-row="" data-row-index={index} className="gn-virtual-row"
            style={{ top: index * estimateItemHeight, height: estimateItemHeight }}>
            {renderRow(item, index)}
          </div>
        )
      })}
    </div>
  )
}
