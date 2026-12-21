import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Plus } from 'lucide-react'
import { ContextActions, type ContextAction, type ContextAnchor } from './ContextActions'
import { MoreActions } from './MoreActions'
import type { BuiltInCategoryId, CustomTopicRule } from '@/settings/schema'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { customCategoryKey } from '@/lib/category-preferences'
import {
  computeThumbGeometry,
  createSubfilterDragClickGuard,
  isHorizontalDrag,
  measureSubfilterScroll,
  scrollLeftForTrackClick,
  scrollLeftFromThumbDrag,
  subfilterPageStep,
  wheelToHorizontalScroll,
  type SubfilterScrollState,
  type SubfilterThumbGeometry,
} from '@/lib/subfilter-scroll'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

type SubfilterItem = { id: string; label: string; count: number }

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
const KEYBOARD_STEP_PX = 40

function prefersReducedMotion(): boolean {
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

export function SubfilterBar({ category, items, hidden, topics, active, total, onSelect, onCreate,
  onHide, onRestore, getTopicActions, onMenuOpenChange,
  broadAiCount = 0, includeBroadAi = false, onToggleIncludeBroadAi }: {
  category: 'all' | BuiltInCategoryId
  items: SubfilterItem[]
  hidden: { id: string; label: string }[]
  topics: { rule: CustomTopicRule; count: number }[]
  active: string
  total: number
  onSelect: (id: string) => void
  onCreate: () => void
  onHide: (id: string) => void
  onRestore: (id: string) => void
  getTopicActions: (id: string) => ContextAction[]
  onMenuOpenChange: (open: boolean) => void
  broadAiCount?: number
  includeBroadAi?: boolean
  onToggleIncludeBroadAi?: () => void
}) {
  const { t } = useI18n()
  
  const [menu, setMenu] = useState<{ anchor: ContextAnchor; actions: ContextAction[] } | null>(null)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [prevCategory, setPrevCategory] = useState(category)
  if (prevCategory !== category) {
    setPrevCategory(category)
    if (expandedCategory !== null) setExpandedCategory(null)
  }
  const expanded = expandedCategory === category
  const toggleExpanded = () => setExpandedCategory((prev) => (prev === category ? null : category))
  const [scrollState, setScrollState] = useState<SubfilterScrollState>(EMPTY_SCROLL_STATE)
  const [thumb, setThumb] = useState<SubfilterThumbGeometry>(EMPTY_THUMB)
  const [scrollLeftPx, setScrollLeftPx] = useState(0)
  const [draggingLabels, setDraggingLabels] = useState(false)
  const [draggingThumb, setDraggingThumb] = useState(false)

  const scrollerRef = useRef<HTMLDivElement>(null)
  const scrollerId = useId()
  const barRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const labelDragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startScrollLeft: number
    moved: boolean
  } | null>(null)
  const thumbDragRef = useRef<{
    pointerId: number
    startX: number
    startScrollLeft: number
    thumbTravelPx: number
    maxScroll: number
  } | null>(null)
  const [dragClickGuard] = useState(createSubfilterDragClickGuard)

  const closeMenu = useCallback(() => {
    setMenu(null)
    onMenuOpenChange(false)
  }, [onMenuOpenChange])
  useEffect(() => () => onMenuOpenChange(false), [onMenuOpenChange])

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
    function onWheel(event: WheelEvent) {
      if (!scroller) return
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

  function handleSelect(id: string, event: MouseEvent<HTMLButtonElement>) {
    if (dragClickGuard.consumePointerClick(event.detail)) return
    event.currentTarget.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      inline: 'nearest',
      block: 'nearest',
    })
    onSelect(id)
  }

  function startLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    dragClickGuard.beginPointerGesture()
    if (expanded) return
    labelDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScrollLeft: event.currentTarget.scrollLeft,
      moved: false,
    }
  }

  function moveLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = labelDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaX = event.clientX - drag.startX
    if (!drag.moved) {
      if (!isHorizontalDrag(deltaX, event.clientY - drag.startY)) return
      drag.moved = true
      dragClickGuard.markHorizontalDrag()
      setDraggingLabels(true)
      if (!event.currentTarget.hasPointerCapture(drag.pointerId)) {
        event.currentTarget.setPointerCapture(drag.pointerId)
      }
    }
    setScrollLeft(drag.startScrollLeft - deltaX)
  }

  function endLabelDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = labelDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    labelDragRef.current = null
    setDraggingLabels(false)
    if (event.currentTarget.hasPointerCapture(drag.pointerId)) {
      event.currentTarget.releasePointerCapture(drag.pointerId)
    }
  }

  function startThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    const track = trackRef.current
    if (!track) return
    event.preventDefault()
    track.setPointerCapture(event.pointerId)
    thumbDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: scrollerRef.current?.scrollLeft ?? 0,
      thumbTravelPx: thumb.thumbTravelPx,
      maxScroll: thumb.maxScroll,
    }
    setDraggingThumb(true)
  }

  function moveThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setScrollLeft(scrollLeftFromThumbDrag({
      startScrollLeft: drag.startScrollLeft,
      deltaX: event.clientX - drag.startX,
      maxScroll: drag.maxScroll,
      thumbTravelPx: drag.thumbTravelPx,
    }))
  }

  function endThumbDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = thumbDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    thumbDragRef.current = null
    setDraggingThumb(false)
    const track = trackRef.current
    if (track?.hasPointerCapture(drag.pointerId)) track.releasePointerCapture(drag.pointerId)
  }

  function handleTrackPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const track = trackRef.current
    if (!track || event.button !== 0 || !event.isPrimary) return
    if ((event.target as Element).closest('[data-subfilter-thumb]')) {
      startThumbDrag(event)
      return
    }
    const rect = track.getBoundingClientRect()
    setScrollLeft(scrollLeftForTrackClick({
      clickX: event.clientX - rect.left,
      trackWidth: rect.width,
      thumbWidthPx: thumb.thumbWidthPx,
      maxScroll: thumb.maxScroll,
    }))
  }

  function handleTrackKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      scrollByStep(-KEYBOARD_STEP_PX, false)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      scrollByStep(KEYBOARD_STEP_PX, false)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setScrollLeft(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setScrollLeft(thumb.maxScroll)
    }
  }

  function openMenu(event: MouseEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>, actions: ContextAction[]) {
    event.preventDefault()
    const opener = event.currentTarget
    const rect = opener.getBoundingClientRect()
    setMenu({ anchor: { opener, x: 'clientX' in event ? event.clientX : rect.left,
      y: 'clientY' in event ? event.clientY : rect.bottom }, actions })
    onMenuOpenChange(true)
  }

  function options(actions: ContextAction[]) {
    return {
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => openMenu(event, actions),
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event, actions)
      },
    }
  }

  const showRail = !expanded && scrollState.hasOverflow
  const showExpandToggle = scrollState.hasOverflow || expanded

  return (
    <div ref={barRef} role="group" aria-label={category === 'ai' ? t('common.aiCircleCompaniesAndTopic')
      : category === 'culture' ? t('common.entertainmentSegmentationScreening') : CATEGORY_LABELS[category] + t('common.segmentationFilter')}
      className="gn-subfilter-bar mx-4 shrink-0 border-b border-[var(--rule)] py-1.5">
      <div className="flex items-center gap-1">
        {showRail && (
          <button type="button" aria-label={t('common.labelScrollLeft')} title={t('common.scrollTabLeft')} disabled={!scrollState.canScrollLeft}
            className="gn-subfilter-arrow" onClick={() => scrollByStep(-subfilterPageStep(scrollerRef.current?.clientWidth ?? 0))}>
            <ChevronLeft size={13} aria-hidden />
          </button>
        )}
        <div id={scrollerId} ref={scrollerRef} data-expanded={expanded ? 'true' : undefined}
          data-overflow={scrollState.hasOverflow ? 'true' : undefined}
          data-can-scroll-left={scrollState.canScrollLeft ? 'true' : undefined}
          data-can-scroll-right={scrollState.canScrollRight ? 'true' : undefined}
          data-dragging={draggingLabels ? 'true' : undefined}
          className="gn-subfilters gn-no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto"
          onPointerDown={startLabelDrag} onPointerMove={moveLabelDrag}
          onPointerUp={endLabelDrag} onPointerCancel={endLabelDrag} onLostPointerCapture={endLabelDrag}>
          <button type="button" aria-pressed={active === 'all'} onClick={(event) => handleSelect('all', event)}>
            {category === 'all' ? t('common.allHotspots') : t('common.all2') + CATEGORY_LABELS[category]} {total}
          </button>
          {topics.map(({ rule, count }) => {
            const id = customCategoryKey(rule.id)
            return <button key={id} type="button" data-subfilter-id={id} aria-pressed={active === id}
              onClick={(event) => handleSelect(id, event)} {...options(getTopicActions(id))}>{rule.label} {count}</button>
          })}
          {items.map(({ id, label, count }) => (
            <button key={id} type="button" data-subfilter-id={id} aria-pressed={active === id} aria-disabled={!count || undefined}
              onClick={(event) => { if (count) handleSelect(id, event) }}
              {...options([{ label: t('common.hide') + label + '」', run: () => onHide(id) }])}>{label} {count}</button>
          ))}
        </div>
        {showRail && (
          <button type="button" aria-label={t('common.labelScrollRight')} title={t('common.scrollLabelRight')} disabled={!scrollState.canScrollRight}
            className="gn-subfilter-arrow" onClick={() => scrollByStep(subfilterPageStep(scrollerRef.current?.clientWidth ?? 0))}>
            <ChevronRight size={13} aria-hidden />
          </button>
        )}
        {category === 'ai' && onToggleIncludeBroadAi && (
          <button
            type="button"
            aria-pressed={includeBroadAi}
            onClick={onToggleIncludeBroadAi}
            className={cn(
              'gn-meta shrink-0 whitespace-nowrap cursor-pointer rounded-[var(--r-sm)] border px-2 py-1 transition-colors',
              includeBroadAi
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
            )}
          >{t('common.includeBroadAiMentions', { count: broadAiCount })}</button>
        )}
        <button type="button" className="gn-caption flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[var(--accent)] hover:bg-[var(--accent-soft)]"
          aria-label={t('common.addCustomTopic')} onClick={onCreate}><Plus size={13} aria-hidden />{t('common.customize')}</button>
        {showExpandToggle && (
          <button type="button" aria-expanded={expanded} title={expanded ? t('common.collapseToSingleLine') : t('common.expandAllTabs')}
            aria-label={expanded ? t('common.collapseToSingleLine') : t('common.expandAllTabs')}
            className={cn('gn-subfilter-arrow', expanded && 'text-[var(--accent)]')}
            onClick={toggleExpanded}>
            {expanded ? <ChevronUp size={13} aria-hidden /> : <ChevronDown size={13} aria-hidden />}
          </button>
        )}
        {hidden.length > 0 && <MoreActions label={t('common.restoreHiddenCategories')} onOpenChange={onMenuOpenChange}>
          {hidden.map(({ id, label }) => <button key={id} type="button" onClick={() => onRestore(id)}>{t('common.recover')}{label}」</button>)}
        </MoreActions>}
      </div>
      {showRail && (
        <div ref={trackRef} role="scrollbar" aria-controls={scrollerId} aria-orientation="horizontal" aria-label={t('common.secondaryLabelHorizontalScrolling')}
          aria-valuemin={0} aria-valuemax={Math.round(thumb.maxScroll)} aria-valuenow={Math.round(scrollLeftPx)}
          tabIndex={0} data-dragging={draggingThumb ? 'true' : undefined}
          className="gn-subfilter-track"
          onPointerDown={handleTrackPointerDown} onPointerMove={moveThumbDrag}
          onPointerUp={endThumbDrag} onPointerCancel={endThumbDrag} onLostPointerCapture={endThumbDrag}
          onKeyDown={handleTrackKeyDown}>
          <div data-subfilter-thumb="" className="gn-subfilter-thumb"
            style={{ width: thumb.thumbWidthPx, transform: `translate(${thumb.thumbLeftPx}px, -50%)` }} />
        </div>
      )}
      {menu && <ContextActions anchor={menu.anchor} actions={menu.actions} onClose={closeMenu} />}
    </div>
  )
}
