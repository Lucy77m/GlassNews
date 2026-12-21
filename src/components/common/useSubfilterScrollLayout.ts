import { useCallback, useEffect, useRef, useState } from 'react'
import {
  computeThumbGeometry,
  measureSubfilterScroll,
  wheelToHorizontalScroll,
  type SubfilterScrollState,
  type SubfilterThumbGeometry,
} from '@/lib/subfilter-scroll'

const EMPTY_SCROLL_STATE: SubfilterScrollState = {
  hasOverflow: false,
  canScrollLeft: false,
  canScrollRight: false,
  maxScroll: 0,
  ratio: 1,
}
const EMPTY_THUMB: SubfilterThumbGeometry = {
  thumbWidthPx: 0,
  thumbLeftPx: 0,
  maxScroll: 0,
  thumbTravelPx: 0,
}
export function prefersReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.motion === 'off') return true
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function sameScrollState(a: SubfilterScrollState, b: SubfilterScrollState): boolean {
  return a.hasOverflow === b.hasOverflow &&
    a.canScrollLeft === b.canScrollLeft &&
    a.canScrollRight === b.canScrollRight &&
    Math.abs(a.maxScroll - b.maxScroll) < 0.5 &&
    Math.abs(a.ratio - b.ratio) < 0.001
}

function sameThumb(a: SubfilterThumbGeometry, b: SubfilterThumbGeometry): boolean {
  return Math.abs(a.thumbWidthPx - b.thumbWidthPx) < 0.5 &&
    Math.abs(a.thumbLeftPx - b.thumbLeftPx) < 0.5 &&
    Math.abs(a.maxScroll - b.maxScroll) < 0.5 &&
    Math.abs(a.thumbTravelPx - b.thumbTravelPx) < 0.5
}

export function useSubfilterScrollLayout({
  expanded, items, topics, hidden, category,
}: {
  expanded: boolean
  items: readonly unknown[]
  topics: readonly unknown[]
  hidden: readonly unknown[]
  category: string
}) {
  const [scrollState, setScrollState] = useState<SubfilterScrollState>(EMPTY_SCROLL_STATE)
  const [thumb, setThumb] = useState<SubfilterThumbGeometry>(EMPTY_THUMB)
  const [scrollLeftPx, setScrollLeftPx] = useState(0)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  const measure = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const next = measureSubfilterScroll({
      scrollLeft: scroller.scrollLeft,
      clientWidth: scroller.clientWidth,
      scrollWidth: scroller.scrollWidth,
    })
    setScrollState((prev) => (sameScrollState(prev, next) ? prev : next))
    setScrollLeftPx((prev) => (Math.abs(prev - scroller.scrollLeft) < 0.5 ? prev : scroller.scrollLeft))
    const geometry = computeThumbGeometry({
      trackWidth: trackRef.current?.clientWidth ?? 0,
      clientWidth: scroller.clientWidth,
      scrollWidth: scroller.scrollWidth,
      scrollLeft: scroller.scrollLeft,
    })
    setThumb((prev) => (sameThumb(prev, geometry) ? prev : geometry))
  }, [])

  // 监听器只挂一次：scroll / resize / ResizeObserver 都走 rAF 合并的 measure。
  useEffect(() => {
    const scroller = scrollerRef.current
    const bar = barRef.current
    if (!scroller) return
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(scroller)
    if (bar) observer?.observe(bar)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
    }
  }, [measure])

  // 标签数量、展开态或滑轨出现时补测一次（内容宽度变化 RO 不一定捕捉得到）。
  useEffect(() => {
    measure()
  }, [measure, expanded, items, topics, hidden, category, scrollState.hasOverflow])

  // 展开多行后滑轨与箭头让位，这里同步收起几何态。
  const [prevExpanded, setPrevExpanded] = useState(expanded)
  if (prevExpanded !== expanded) {
    setPrevExpanded(expanded)
    if (expanded) {
      setThumb(EMPTY_THUMB)
      setScrollState((prev) => (prev.hasOverflow ? { ...prev, hasOverflow: false, canScrollLeft: false, canScrollRight: false } : prev))
    }
  }

  // 竖向滚轮转横向：React 的 onWheel 在根节点是 passive，改用原生监听才能 preventDefault。
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || expanded) return
    const onWheel = (event: WheelEvent) => {
      if (!scrollState.hasOverflow) return
      const delta = wheelToHorizontalScroll(event.deltaX, event.deltaY)
      if (!delta) return
      event.preventDefault()
      scroller.scrollLeft += delta
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [expanded, scrollState.hasOverflow])

  function scrollByStep(delta: number, smooth = true) {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollBy({ left: delta, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' })
  }

  function setScrollLeft(value: number) {
    const scroller = scrollerRef.current
    if (!scroller) return
    scroller.scrollLeft = value
  }

  return { scrollerRef, barRef, trackRef, scrollState, thumb, scrollLeftPx, scrollByStep, setScrollLeft }
}
