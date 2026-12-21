import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import { computeAverageSentiment, resolveStepSnapshot } from '@/lib/swarm-engine'

type Coordinates = { x: number; y: number }
export type ForkChartPoint = Coordinates & { hour: number; val: number }

function createForkChartScale(width: number) {
  const height = 186
  const padLeft = 58
  const padRight = 22
  const padTop = 18
  const padBottom = 32
  const plotW = Math.max(120, width - padLeft - padRight)
  const plotH = height - padTop - padBottom
  const toX = (hour: number) => padLeft + (Math.max(0, Math.min(72, hour)) / 72) * plotW
  const toY = (sentiment: number) => padTop + (0.7 - Math.max(-0.7, Math.min(0.7, sentiment))) / 1.4 * plotH
  return { height, padLeft, padRight, padTop, padBottom, toX, toY }
}

export type ForkChartScale = ReturnType<typeof createForkChartScale>

function curveSegments(pts: Coordinates[]): string {
  let segments = ''
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const [a, b, c, d, x, y] = [
      p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y,
    ].map((value) => value.toFixed(1))
    segments += ' C ' + a + ' ' + b + ', ' + c + ' ' + d + ', ' + x + ' ' + y
  }
  return segments
}

function pointString(point: Coordinates) {
  return point.x.toFixed(1) + ' ' + point.y.toFixed(1)
}

function smoothCurve(pts: Coordinates[]) {
  return pts.length ? 'M ' + pointString(pts[0]) + curveSegments(pts) : ''
}

function buildTimelinePoints(timeline: SwarmCohortSnapshot[], scale: ForkChartScale): ForkChartPoint[] {
  return [...timeline].sort((a, b) => a.stepHour - b.stepHour).map((snap) => {
    const val = computeAverageSentiment(snap)
    return { hour: snap.stepHour, val, x: scale.toX(snap.stepHour), y: scale.toY(val) }
  })
}

function buildDiffArea(forkPts: ForkChartPoint[] | null, baseByHour: Map<number, ForkChartPoint>, forkPath: string) {
  if (!forkPts || forkPts.length < 2) return ''
  const matched = forkPts.map((point) => baseByHour.get(point.hour)).filter((point): point is ForkChartPoint => Boolean(point))
  if (matched.length !== forkPts.length) return ''
  return forkPath + ' L ' + pointString(matched[matched.length - 1]) + curveSegments(matched.reverse()) + ' Z'
}

export function buildForkChartModel(
  width: number, baseline: SwarmCohortSnapshot[], forked: SwarmCohortSnapshot[] | undefined, currentHour: number,
) {
  const scale = createForkChartScale(width)
  // Align by hour, not array position, when a timeline is partial.
  const basePts = buildTimelinePoints(baseline, scale)
  const forkPts = forked ? buildTimelinePoints(forked, scale) : null
  const baseByHour = new Map(basePts.map((point) => [point.hour, point]))
  const forkByHour = new Map((forkPts ?? []).map((point) => [point.hour, point]))
  const activeTimeline = forked ?? baseline
  const currentSentiment = computeAverageSentiment(resolveStepSnapshot(activeTimeline, currentHour))
  const basePath = smoothCurve(basePts)
  const forkPath = forkPts ? smoothCurve(forkPts) : ''
  const diffAreaPath = buildDiffArea(forkPts, baseByHour, forkPath)
  return { scale, basePts, forkPts, baseByHour, forkByHour, activeTimeline, currentSentiment, basePath, forkPath, diffAreaPath }
}

export function nearestForkChartPoint(points: ForkChartPoint[], x: number) {
  let nearest: ForkChartPoint | undefined
  let minDistance = Number.POSITIVE_INFINITY
  for (const point of points) {
    const distance = Math.abs(x - point.x)
    if (distance < minDistance) {
      nearest = point
      minDistance = distance
    }
  }
  return nearest
}
