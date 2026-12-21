import { readGlobalStyles } from './global-styles'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  computeThumbGeometry,
  createSubfilterDragClickGuard,
  isHorizontalDrag,
  measureSubfilterScroll,
  scrollLeftForTrackClick,
  scrollLeftFromThumbDrag,
  subfilterPageStep,
  wheelToHorizontalScroll,
  SUBFILTER_MIN_THUMB_PX,
} from '@/lib/subfilter-scroll'

const ROOT_DIR = resolve(__dirname, '..')
const SUBFILTER_SOURCE = [
  'SubfilterBar.tsx',
  'SubfilterActions.tsx',
  'SubfilterLabels.tsx',
  'SubfilterScrollTrack.tsx',
  'useSubfilterLabelGesture.ts',
  'useSubfilterScrollLayout.ts',
  'useSubfilterContext.ts',
].map((file) => readFileSync(resolve(ROOT_DIR, 'src/components/common', file), 'utf8')).join('\n')
const GLOBALS_CSS = readGlobalStyles()

describe('R6 subfilter overflow measurement', () => {
  it('treats a fitting row as not overflowed and disables both directions', () => {
    expect(measureSubfilterScroll({ scrollLeft: 0, clientWidth: 480, scrollWidth: 480 })).toEqual({
      hasOverflow: false, canScrollLeft: false, canScrollRight: false, maxScroll: 0, ratio: 1,
    })
  })

  it('derives direction flags from the real scroll position and clamps at both ends', () => {
    const start = measureSubfilterScroll({ scrollLeft: 0, clientWidth: 300, scrollWidth: 700 })
    expect(start.hasOverflow).toBe(true)
    expect(start.canScrollLeft).toBe(false)
    expect(start.canScrollRight).toBe(true)
    expect(start.maxScroll).toBe(400)
    expect(start.ratio).toBeCloseTo(300 / 700, 5)

    const middle = measureSubfilterScroll({ scrollLeft: 120, clientWidth: 300, scrollWidth: 700 })
    expect([middle.canScrollLeft, middle.canScrollRight]).toEqual([true, true])

    const end = measureSubfilterScroll({ scrollLeft: 400, clientWidth: 300, scrollWidth: 700 })
    expect([end.canScrollLeft, end.canScrollRight]).toEqual([true, false])

    // 亚像素容差：设备缩放后的 0.6px 残差不应让箭头常亮。
    const almostEnd = measureSubfilterScroll({ scrollLeft: 399.6, clientWidth: 300, scrollWidth: 700 })
    expect(almostEnd.canScrollRight).toBe(false)
  })

  it('ignores negative or non-finite measurements instead of producing broken geometry', () => {
    const state = measureSubfilterScroll({ scrollLeft: -40, clientWidth: Number.NaN, scrollWidth: 900 })
    expect(state.maxScroll).toBe(900)
    expect(state.canScrollLeft).toBe(false)
    expect(state.ratio).toBe(0)
  })
})

describe('R6 subfilter thumb geometry', () => {
  it('keeps the thumb reachable at 28px and maps scroll progress onto the track travel', () => {
    const base = { trackWidth: 240, clientWidth: 300, scrollWidth: 3000, minThumbPx: SUBFILTER_MIN_THUMB_PX }
    const start = computeThumbGeometry({ ...base, scrollLeft: 0 })
    expect(start.thumbWidthPx).toBe(SUBFILTER_MIN_THUMB_PX)
    expect(start.thumbTravelPx).toBe(240 - SUBFILTER_MIN_THUMB_PX)
    expect(start.thumbLeftPx).toBe(0)

    const halfway = computeThumbGeometry({ ...base, scrollLeft: (3000 - 300) / 2 })
    expect(halfway.thumbLeftPx).toBeCloseTo(halfway.thumbTravelPx / 2, 5)

    const end = computeThumbGeometry({ ...base, scrollLeft: 2700 })
    expect(end.thumbLeftPx).toBeCloseTo(end.thumbTravelPx, 5)
  })

  it('uses the proportional width when it is wider than the minimum, and fills the track otherwise', () => {
    const wide = computeThumbGeometry({ trackWidth: 400, clientWidth: 400, scrollWidth: 800, scrollLeft: 0 })
    expect(wide.thumbWidthPx).toBe(200)

    const narrow = computeThumbGeometry({ trackWidth: 400, clientWidth: 400, scrollWidth: 400, scrollLeft: 0 })
    expect(narrow).toEqual({ thumbWidthPx: 400, thumbLeftPx: 0, maxScroll: 0, thumbTravelPx: 0 })

    const unmeasured = computeThumbGeometry({ trackWidth: 0, clientWidth: 300, scrollWidth: 600, scrollLeft: 0 })
    expect(unmeasured.thumbWidthPx).toBe(0)
  })
})

describe('R6 subfilter rail interactions', () => {
  it('jumps so the thumb centre lands on the clicked track point and stays in range', () => {
    const geometry = { trackWidth: 240, thumbWidthPx: 60, maxScroll: 900 }
    expect(scrollLeftForTrackClick({ ...geometry, clickX: 30 })).toBe(0)
    expect(scrollLeftForTrackClick({ ...geometry, clickX: 120 })).toBeCloseTo(450, 5)
    expect(scrollLeftForTrackClick({ ...geometry, clickX: 239 })).toBeCloseTo(900, 5)
    expect(scrollLeftForTrackClick({ ...geometry, clickX: -50 })).toBe(0)
  })

  it('converts thumb travel into scroll distance and clamps at both ends', () => {
    const base = { maxScroll: 1000, thumbTravelPx: 100 }
    expect(scrollLeftFromThumbDrag({ ...base, startScrollLeft: 0, deltaX: 50 })).toBe(500)
    expect(scrollLeftFromThumbDrag({ ...base, startScrollLeft: 900, deltaX: 50 })).toBe(1000)
    expect(scrollLeftFromThumbDrag({ ...base, startScrollLeft: 100, deltaX: -50 })).toBe(0)
    // 无溢出时拖拽不改变位置。
    expect(scrollLeftFromThumbDrag({ startScrollLeft: 0, deltaX: 60, maxScroll: 0, thumbTravelPx: 0 })).toBe(0)
  })

  it('only swallows the click when a horizontal drag passed the 4px threshold', () => {
    expect(isHorizontalDrag(3, 1)).toBe(false)
    expect(isHorizontalDrag(4, 1)).toBe(true)
    expect(isHorizontalDrag(-9, 2)).toBe(true)
    // 纵向为主的移动交给浏览器做页面滚动，不抢手势。
    expect(isHorizontalDrag(6, 18)).toBe(false)
  })

  it('turns a vertical wheel into horizontal scroll and leaves horizontal intent alone', () => {
    expect(wheelToHorizontalScroll(0, 120)).toBe(120)
    expect(wheelToHorizontalScroll(0, -80)).toBe(-80)
    expect(wheelToHorizontalScroll(120, 0)).toBe(0)
    expect(wheelToHorizontalScroll(120, 60)).toBe(0)
    expect(wheelToHorizontalScroll(0, 0)).toBe(0)
  })

  it('pages by at least 160px so a click never feels like nothing happened', () => {
    expect(subfilterPageStep(200)).toBe(160)
    expect(subfilterPageStep(900)).toBe(585)
    expect(subfilterPageStep(Number.NaN)).toBe(160)
  })
})

describe('R6 subfilter drag activation guard', () => {
  it('blocks a single delayed pointer click even after a separate event-loop task', async () => {
    const guard = createSubfilterDragClickGuard()
    guard.beginPointerGesture()
    guard.markHorizontalDrag()
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    expect(guard.consumePointerClick(1)).toBe(true)
    expect(guard.consumePointerClick(1)).toBe(false)
  })

  it('lets a new pointer gesture select even if the drag produced no button click', () => {
    const guard = createSubfilterDragClickGuard()
    guard.beginPointerGesture()
    guard.markHorizontalDrag()
    guard.beginPointerGesture()
    expect(guard.consumePointerClick(1)).toBe(false)
  })

  it('allows keyboard activation without consuming pending pointer suppression', () => {
    const guard = createSubfilterDragClickGuard()
    guard.markHorizontalDrag()
    expect(guard.consumePointerClick(0)).toBe(false)
    expect(guard.consumePointerClick(1)).toBe(true)
  })
})

describe('R6 subfilter component contract', () => {
  it('wires real measurement, rail gestures, click-swallowing and half-cut reveal', () => {
    expect(SUBFILTER_SOURCE).toContain('ResizeObserver')
    expect(SUBFILTER_SOURCE).toContain('gn-subfilter-track')
    expect(SUBFILTER_SOURCE).toContain('setPointerCapture')
    expect(SUBFILTER_SOURCE).toContain("inline: 'nearest'")
    expect(SUBFILTER_SOURCE).toContain('data-can-scroll-left')
    expect(SUBFILTER_SOURCE).toContain('data-can-scroll-right')
    // 展开态隐藏滑轨与箭头，切回单行才恢复。
    expect(SUBFILTER_SOURCE).toContain('const showRail = !expanded && scrollState.hasOverflow')
    expect(SUBFILTER_SOURCE).toContain('const expanded = expandedCategory === category')
    expect(SUBFILTER_SOURCE).toContain('setExpandedCategory')
    expect(SUBFILTER_SOURCE).not.toContain('dangerouslySetInnerHTML')
    expect(SUBFILTER_SOURCE).not.toContain('liquid-glass')
  })

  it('keeps the new rail styles inside the gn-components layer with paper tokens only', () => {
    const layerStart = GLOBALS_CSS.lastIndexOf('@layer gn-components {', GLOBALS_CSS.indexOf('.gn-subfilter-track'))
    expect(layerStart).toBeGreaterThan(-1)
    const block = GLOBALS_CSS.slice(layerStart)
    expect(block).toContain('.gn-subfilter-track')
    expect(block).toContain('.gn-subfilter-thumb')
    expect(block).toContain('var(--rule-strong)')
    expect(block).toContain('data-can-scroll-left')
    // 顶部未分层 reset 是本项目硬禁忌。
    const topLevelReset = /^\s*\*\s*\{/m.test(GLOBALS_CSS)
    expect(topLevelReset).toBe(false)
  })
})
