/**
 * 二级标签筛选条的溢出测量与滑轨几何（纯函数，零 DOM 依赖）。
 *
 * 设计取舍：滚动条的实测值来自 `ResizeObserver` / `scroll` 事件，但滑块宽度、
 * 拖拽位移与轨道点击的换算全部收敛到这里，便于在 node 环境直接单测，
 * 也避免组件里出现“魔法数字”。
 */

export type SubfilterViewport = {
  scrollLeft: number
  clientWidth: number
  scrollWidth: number
}

export type SubfilterScrollState = {
  hasOverflow: boolean
  canScrollLeft: boolean
  canScrollRight: boolean
  maxScroll: number
  /** clientWidth / scrollWidth，用于滑块宽度估算 */
  ratio: number
}

export type SubfilterThumbGeometry = {
  thumbWidthPx: number
  thumbLeftPx: number
  maxScroll: number
  thumbTravelPx: number
}

/** 滑块最小抓取宽度：标签再多也不能细到抓不住。 */
export const SUBFILTER_MIN_THUMB_PX = 28
/** 标签区按住横拖的判定阈值：小于它仍视为点击。 */
export const SUBFILTER_DRAG_THRESHOLD_PX = 4
/** 滚动边界的亚像素容差，避免设备缩放导致箭头常亮。 */
export const SUBFILTER_SCROLL_EPSILON_PX = 1

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0
}

export function measureSubfilterScroll(
  viewport: SubfilterViewport,
  epsilon = SUBFILTER_SCROLL_EPSILON_PX,
): SubfilterScrollState {
  const clientWidth = Math.max(0, finite(viewport.clientWidth))
  const scrollWidth = Math.max(0, finite(viewport.scrollWidth))
  const scrollLeft = Math.max(0, finite(viewport.scrollLeft))
  const maxScroll = Math.max(0, scrollWidth - clientWidth)
  const hasOverflow = maxScroll > epsilon
  return {
    hasOverflow,
    canScrollLeft: hasOverflow && scrollLeft > epsilon,
    canScrollRight: hasOverflow && scrollLeft < maxScroll - epsilon,
    maxScroll,
    ratio: scrollWidth > 0 ? clamp(clientWidth / scrollWidth, 0, 1) : 1,
  }
}

export function computeThumbGeometry(input: {
  trackWidth: number
  clientWidth: number
  scrollWidth: number
  scrollLeft: number
  minThumbPx?: number
}): SubfilterThumbGeometry {
  const trackWidth = Math.max(0, finite(input.trackWidth))
  const state = measureSubfilterScroll(input)
  const minThumbPx = Math.max(1, finite(input.minThumbPx ?? SUBFILTER_MIN_THUMB_PX))

  if (trackWidth <= 0) {
    return { thumbWidthPx: 0, thumbLeftPx: 0, maxScroll: state.maxScroll, thumbTravelPx: 0 }
  }
  if (!state.hasOverflow) {
    return { thumbWidthPx: trackWidth, thumbLeftPx: 0, maxScroll: 0, thumbTravelPx: 0 }
  }

  const thumbWidthPx = clamp(trackWidth * state.ratio, Math.min(minThumbPx, trackWidth), trackWidth)
  const thumbTravelPx = Math.max(0, trackWidth - thumbWidthPx)
  const progress = state.maxScroll > 0 ? clamp(finite(input.scrollLeft) / state.maxScroll, 0, 1) : 0
  return {
    thumbWidthPx,
    thumbLeftPx: progress * thumbTravelPx,
    maxScroll: state.maxScroll,
    thumbTravelPx,
  }
}

/** 点击轨道：把滑块中心平滑移到点击点；点击点被夹在滑块可达范围内。 */
export function scrollLeftForTrackClick(input: {
  clickX: number
  trackWidth: number
  thumbWidthPx: number
  maxScroll: number
}): number {
  const trackWidth = Math.max(0, finite(input.trackWidth))
  const maxScroll = Math.max(0, finite(input.maxScroll))
  const thumbWidthPx = clamp(finite(input.thumbWidthPx), 0, trackWidth)
  const travel = Math.max(0, trackWidth - thumbWidthPx)
  if (travel <= 0 || maxScroll <= 0) return 0
  const progress = clamp((finite(input.clickX) - thumbWidthPx / 2) / travel, 0, 1)
  return progress * maxScroll
}

/** 拖拽滑块：按拇指位移换算滚动距离，并夹在可滚动区间内。 */
export function scrollLeftFromThumbDrag(input: {
  startScrollLeft: number
  deltaX: number
  maxScroll: number
  thumbTravelPx: number
}): number {
  const maxScroll = Math.max(0, finite(input.maxScroll))
  const thumbTravelPx = Math.max(0, finite(input.thumbTravelPx))
  const start = clamp(finite(input.startScrollLeft), 0, maxScroll)
  if (thumbTravelPx <= 0 || maxScroll <= 0) return start
  return clamp(start + (finite(input.deltaX) * maxScroll) / thumbTravelPx, 0, maxScroll)
}

/** 标签区按住拖动：横向位移过阈值且明显大于纵向位移才算拖动。 */
export function isHorizontalDrag(
  deltaX: number,
  deltaY: number,
  threshold = SUBFILTER_DRAG_THRESHOLD_PX,
): boolean {
  const dx = Math.abs(finite(deltaX))
  const dy = Math.abs(finite(deltaY))
  return dx >= Math.max(1, threshold) && dx > dy
}

/** 拖动松手后保留防误选状态，直到一次指针点击被拦住或用户开始新的主指针手势。 */
export function createSubfilterDragClickGuard() {
  let blockNextPointerClick = false
  return {
    beginPointerGesture() { blockNextPointerClick = false },
    markHorizontalDrag() { blockNextPointerClick = true },
    consumePointerClick(detail: number) {
      // 键盘与辅助技术的无指针激活（detail 0）不受拖拽影响。
      if (!(detail > 0) || !blockNextPointerClick) return false
      blockNextPointerClick = false
      return true
    },
  }
}

/** 竖向滚轮转横向滚动；横向已占优或位移为 0 时交回浏览器。 */
export function wheelToHorizontalScroll(deltaX: number, deltaY: number): number {
  const dx = finite(deltaX)
  const dy = finite(deltaY)
  if (Math.abs(dy) <= Math.abs(dx)) return 0
  return dy
}

/** 左右微箭头/翻页键的单次滚动距离。 */
export function subfilterPageStep(clientWidth: number): number {
  return Math.max(160, Math.round(Math.max(0, finite(clientWidth)) * 0.65))
}
