import { useEffect, useId, useRef, useState } from 'react'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import type { SwarmBacktestPoint } from '@/contracts/swarm'
import { computeAverageSentiment, resolveStepSnapshot } from '@/lib/swarm-engine'
import { useContainerWidth } from '@/lib/use-container-width'
import { useI18n } from '@/i18n/useI18n'

type DualForkChartProps = {
  baseline: SwarmCohortSnapshot[]
  forked?: SwarmCohortSnapshot[]
  currentHour: number
  onSelectHour: (hour: number) => void
  /** 分叉生效时刻：在图上画出条件触发线。 */
  forkStartHour?: number
  /** 已识别拐点时刻（情绪变化最大的一步）。 */
  inflections?: number[]
  /** 真实走势快照点，零额外 Token 叠画对照。 */
  backtest?: SwarmBacktestPoint[]
}

function buildSmoothCurve(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  let path = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return path
}

function buildReverseSmoothSegment(pts: Array<{ x: number; y: number }>): string {
  const rev = [...pts].reverse()
  if (rev.length <= 1) return ''
  let seg = ''
  for (let i = 0; i < rev.length - 1; i++) {
    const p0 = rev[i - 1] ?? rev[i]
    const p1 = rev[i]
    const p2 = rev[i + 1]
    const p3 = rev[i + 2] ?? p2
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6
    seg += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
  }
  return seg
}

export function DualForkChart({
  baseline,
  forked,
  currentHour,
  onSelectHour,
  forkStartHour,
  inflections = [],
  backtest = [],
}: DualForkChartProps) {
  const { t } = useI18n()

  const gradId = `fork-diff-${useId().replace(/:/g, '')}`
  const { containerRef, width } = useContainerWidth<HTMLDivElement>(580, 300)
  const [hoverHour, setHoverHour] = useState<number | null>(null)
  const [hoverBacktest, setHoverBacktest] = useState<SwarmBacktestPoint | null>(null)
  const height = 186
  const padLeft = 58
  const padRight = 22
  const padTop = 18
  const padBottom = 32
  const plotW = Math.max(120, width - padLeft - padRight)
  const plotH = height - padTop - padBottom

  const toX = (hour: number) => padLeft + (Math.max(0, Math.min(72, hour)) / 72) * plotW
  const toY = (sentiment: number) => {
    const clamped = Math.max(-0.7, Math.min(0.7, sentiment))
    const norm = (0.7 - clamped) / 1.4
    return padTop + norm * plotH
  }

  // 基准与分叉都按 stepHour 对齐（而非数组下标），避免深度/部分完成导致错位。
  const basePts = [...baseline]
    .sort((a, b) => a.stepHour - b.stepHour)
    .map((snap) => ({
      hour: snap.stepHour,
      val: computeAverageSentiment(snap),
      x: toX(snap.stepHour),
      y: toY(computeAverageSentiment(snap)),
    }))

  const forkPts = forked
    ? [...forked]
        .sort((a, b) => a.stepHour - b.stepHour)
        .map((snap) => ({
          hour: snap.stepHour,
          val: computeAverageSentiment(snap),
          x: toX(snap.stepHour),
          y: toY(computeAverageSentiment(snap)),
        }))
    : null
  const baseByHour = new Map(basePts.map((pt) => [pt.hour, pt]))
  const forkByHour = new Map((forkPts ?? []).map((pt) => [pt.hour, pt]))

  const activeTimeline = forked ?? baseline
  const activeSnap = resolveStepSnapshot(activeTimeline, currentHour)
  const currentSentiment = computeAverageSentiment(activeSnap)

  const basePath = buildSmoothCurve(basePts)
  const forkPath = forkPts ? buildSmoothCurve(forkPts) : ''

  const forkMatchedBase = forkPts
    ? forkPts
        .map((pt) => baseByHour.get(pt.hour))
        .filter((pt): pt is (typeof basePts)[number] => Boolean(pt))
    : []
  const diffAreaPath =
    forkPts && forkPts.length >= 2 && forkMatchedBase.length === forkPts.length
      ? `${forkPath} L ${forkMatchedBase[forkMatchedBase.length - 1].x.toFixed(1)} ${forkMatchedBase[
          forkMatchedBase.length - 1
        ].y.toFixed(1)}${buildReverseSmoothSegment(forkMatchedBase)} Z`
      : ''

  const cursorX = toX(currentHour)

  const hoverBasePt = hoverHour !== null ? (baseByHour.get(hoverHour) ?? null) : null
  const hoverForkPt = hoverHour !== null ? (forkByHour.get(hoverHour) ?? null) : null

  const formatSigned = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`

  const basePtsRef = useRef(basePts)
  useEffect(() => {
    basePtsRef.current = basePts
  }, [basePts])
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleMove = (event: globalThis.PointerEvent) => {
      const rect = el.getBoundingClientRect()
      const points = basePtsRef.current
      if (rect.width <= 0 || points.length === 0) return
      const svgX = ((event.clientX - rect.left) / rect.width) * width
      let nearest = points[0]
      let minDist = Math.abs(svgX - nearest.x)
      for (const pt of points) {
        const dist = Math.abs(svgX - pt.x)
        if (dist < minDist) {
          minDist = dist
          nearest = pt
        }
      }
      setHoverHour(nearest.hour)
    }
    const handleLeave = () => setHoverHour(null)
    el.addEventListener('pointermove', handleMove)
    el.addEventListener('pointerleave', handleLeave)
    return () => {
      el.removeEventListener('pointermove', handleMove)
      el.removeEventListener('pointerleave', handleLeave)
    }
  }, [containerRef, width])

  const renderForkMarker = () => (
    typeof forkStartHour === 'number' && forkStartHour > 0 && (
      <g>
        <line
          x1={toX(forkStartHour)}
          y1={padTop - 4}
          x2={toX(forkStartHour)}
          y2={height - padBottom}
          stroke="var(--accent)"
          strokeOpacity="0.5"
          strokeDasharray="4 3"
          strokeWidth="1.25"
        />
        <text
          x={toX(forkStartHour)}
          y={padTop - 6}
          textAnchor="middle"
          fontSize="11"
          fill="var(--accent)"
          className="tabular-nums"
        >{t('aiDesk.fork')}{forkStartHour}h
        </text>
      </g>
    )
  )

  const renderGrid = () => (
    [
      { val: 0.5, label: '+0.5' },
      { val: 0, label: t('aiDesk.00Neutral') },
      { val: -0.5, label: '-0.5' },
    ].map((tick) => {
      const y = toY(tick.val)
      return (
        <g key={tick.label}>
          <line
            x1={padLeft}
            y1={y}
            x2={width - padRight}
            y2={y}
            stroke={tick.val === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
            strokeDasharray={tick.val === 0 ? undefined : '3 3'}
          />
          <text
            x={padLeft - 8}
            y={y + 4}
            textAnchor="end"
            fontSize="12"
            fill="var(--ink-subtle)"
            className="tabular-nums"
          >
            {tick.label}
          </text>
        </g>
      )
    })
  )

  return (
    <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)]/75 px-4 py-3.5">
      {renderChartHeader({ t, currentHour, formatSigned, currentSentiment, hoverBasePt, hoverForkPt, forkPts, backtest })}

      <div ref={containerRef} className="w-full">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block w-full cursor-crosshair overflow-visible"
          role="group"
          aria-label={t('aiDesk.baselineTrendVsHypotheticalSentiment')}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill="transparent"
            role="button"
            tabIndex={-1}
            aria-label={t('aiDesk.selectTheCurrentPreviewMoment')}
            onClick={() => {
              if (hoverHour !== null) onSelectHour(hoverHour)
            }}
            onKeyDown={(event) => {
              if ((event.key === 'Enter' || event.key === ' ') && hoverHour !== null) {
                event.preventDefault()
                onSelectHour(hoverHour)
              }
            }}
          />

          {renderGrid()}

          {diffAreaPath && <path d={diffAreaPath} fill={`url(#${gradId})`} />}

          {renderForkMarker()}

          <line
            x1={cursorX}
            y1={padTop}
            x2={cursorX}
            y2={height - padBottom}
            stroke="var(--accent)"
            strokeOpacity="0.6"
            strokeWidth="1.75"
          />

          {hoverBasePt && hoverBasePt.hour !== currentHour && (
            <line
              x1={hoverBasePt.x}
              y1={padTop}
              x2={hoverBasePt.x}
              y2={height - padBottom}
              stroke="var(--ink-muted)"
              strokeOpacity="0.45"
              strokeDasharray="3 3"
              strokeWidth="1.25"
            />
          )}

          <path
            d={basePath}
            fill="none"
            stroke="var(--ink-subtle)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={forkPts ? '5 4' : undefined}
          />

          {forkPath && (
            <path
              d={forkPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          )}

          {inflections.map((hour) => {
            const snap = resolveStepSnapshot(activeTimeline, hour)
            const y = toY(computeAverageSentiment(snap))
            return (
              <g key={`inflection-${hour}`} data-testid="dualfork-inflection">
                <circle
                  cx={toX(hour)}
                  cy={y}
                  r={9}
                  fill="none"
                  stroke="var(--vermilion)"
                  strokeOpacity="0.55"
                  strokeWidth="1.25"
                />
                <text
                  x={toX(hour)}
                  y={y - 13}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--vermilion)"
                  className="tabular-nums"
                >{t('aiDesk.inflectionPoint')}</text>
              </g>
            )
          })}

          {renderBacktest({ backtest, hoverBacktest, setHoverBacktest, toX, toY, t, formatSigned })}

          {renderForkPoints({ basePts, forkByHour, currentHour, hoverHour, t, onSelectHour, setHoverHour, height })}
        </svg>
      </div>
    </div>
  )
}

function renderBacktest({
  backtest,
  hoverBacktest,
  setHoverBacktest,
  toX,
  toY,
  t,
  formatSigned,
}: {
  backtest: SwarmBacktestPoint[]
  hoverBacktest: SwarmBacktestPoint | null
  setHoverBacktest: React.Dispatch<React.SetStateAction<SwarmBacktestPoint | null>>
  toX: (hour: number) => number
  toY: (sentiment: number) => number
  t: ReturnType<typeof useI18n>['t']
  formatSigned: (v: number) => string
}) {
  return (
    backtest.map((point) => {
      const active = hoverBacktest?.snapshotId === point.snapshotId
      return (
        <g
          key={point.snapshotId}
          data-testid="dualfork-backtest"
          onMouseEnter={() => setHoverBacktest(point)}
          onMouseLeave={() => setHoverBacktest(null)}
          className="cursor-help"
        >
          <polygon
            points={`${toX(point.hour)},${toY(point.sentiment) - 6} ${toX(point.hour) + 6},${toY(point.sentiment)} ${toX(point.hour)},${toY(point.sentiment) + 6} ${toX(point.hour) - 6},${toY(point.sentiment)}`}
            fill={active ? 'var(--pine)' : 'var(--sheet)'}
            stroke="var(--pine)"
            strokeWidth="1.6"
          />
          {active && (
            <text
              x={toX(point.hour)}
              y={toY(point.sentiment) - 11}
              textAnchor="middle"
              fontSize="11"
              fill="var(--pine)"
              className="tabular-nums"
            >{t('aiDesk.real')}{point.hour.toFixed(1)}h {formatSigned(point.sentiment)}
            </text>
          )}
        </g>
      )
    })
  )
}

function renderChartHeader({
  t,
  currentHour,
  formatSigned,
  currentSentiment,
  hoverBasePt,
  hoverForkPt,
  forkPts,
  backtest,
}: {
  t: ReturnType<typeof useI18n>['t']
  currentHour: number
  formatSigned: (v: number) => string
  currentSentiment: number
  hoverBasePt: { hour: number; val: number; x: number; y: number; } | null
  hoverForkPt: { hour: number; val: number; x: number; y: number; } | null
  forkPts: { hour: number; val: number; x: number; y: number; }[] | null
  backtest: SwarmBacktestPoint[]
}) {
  return (
    <div className="gn-meta mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.groupSentimentChangesInThe')}</h2>
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)] tabular-nums">
          +{currentHour}{t('aiDesk.hMean')}{' '}{formatSigned(currentSentiment)}
        </span>
      </div>
      {hoverBasePt ? (
        <div
          data-testid="dualfork-probe-readout"
          className="flex items-center gap-2 text-[var(--ink-muted)] tabular-nums"
        >
          <span className="font-semibold text-[var(--ink)]">{t('aiDesk.preview')}{hoverBasePt.hour}h</span>
          <span>{t('aiDesk.benchmark')}{' '}{formatSigned(hoverBasePt.val)}</span>
          {hoverForkPt && (
            <span className="font-semibold text-[var(--accent)]">{t('aiDesk.newConditions')}{' '}{formatSigned(hoverForkPt.val)} (Δ {formatSigned(hoverForkPt.val - hoverBasePt.val)})
            </span>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-4 text-[var(--ink-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-[1.5px] w-4 border-t border-dashed border-[var(--ink-muted)]" />
            <span>{t('aiDesk.baseTrend')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-[2px] w-4 rounded-full"
              style={{ backgroundColor: forkPts ? 'var(--accent)' : 'var(--rule-strong)' }}
            />
            <span className={forkPts ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink-subtle)]'}>
              {forkPts ? t('aiDesk.newConditionDeduction') : t('aiDesk.noConditionsAdded')}
            </span>
          </span>
          {backtest.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2 rotate-45 border border-[var(--pine)] bg-[var(--pine)]/25" />
              <span>{t('aiDesk.realObservation')}{' '}{backtest.length}{' '}{t('aiDesk.point')}</span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function renderForkPoints({
  basePts,
  forkByHour,
  currentHour,
  hoverHour,
  t,
  onSelectHour,
  setHoverHour,
  height,
}: {
  basePts: { hour: number; val: number; x: number; y: number; }[]
  forkByHour: Map<number, { hour: number; val: number; x: number; y: number; }>
  currentHour: number
  hoverHour: number | null
  t: ReturnType<typeof useI18n>['t']
  onSelectHour: (hour: number) => void
  setHoverHour: React.Dispatch<React.SetStateAction<number | null>>
  height: 186
}) {
  return (
    basePts.map((pt) => {
      const forkPt = forkByHour.get(pt.hour)
      const isCurrent = pt.hour === currentHour
      const isHovered = pt.hour === hoverHour
      const activeVal = forkPt ? forkPt.val : pt.val
      const nodeY = forkPt ? forkPt.y : pt.y
      return (
        <g
          key={pt.hour}
          role="button"
          tabIndex={0}
          aria-label={t('aiDesk.selectHourNodeAverageSentiment', { hour: pt.hour, v1: activeVal > 0 ? '+' : '', v2: activeVal.toFixed(2) })}
          aria-pressed={isCurrent}
          onClick={(e) => {
            e.stopPropagation()
            onSelectHour(pt.hour)
          }}
          onMouseEnter={() => setHoverHour(pt.hour)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelectHour(pt.hour)
            }
          }}
          className="cursor-pointer focus-visible:outline-none"
        >
          <circle cx={pt.x} cy={nodeY} r={14} fill="transparent" />
          {(isCurrent || isHovered) && (
            <circle
              cx={forkPt ? forkPt.x : pt.x}
              cy={nodeY}
              r={isCurrent ? 8 : 6.5}
              fill={isCurrent ? 'var(--accent-selection)' : 'var(--accent-tint)'}
            />
          )}
          <circle
            cx={pt.x}
            cy={pt.y}
            r={isCurrent || isHovered ? 4.4 : 3.2}
            fill="var(--sheet)"
            stroke="var(--ink-subtle)"
            strokeWidth="1.8"
          />
          {forkPt && (
            <circle
              cx={forkPt.x}
              cy={forkPt.y}
              r={isCurrent ? 4.8 : 3.4}
              fill="var(--accent)"
              stroke="var(--sheet)"
              strokeWidth="1.6"
            />
          )}
          <text
            x={pt.x}
            y={height - 7}
            textAnchor="middle"
            fontSize="12"
            fontWeight={isCurrent ? '700' : '500'}
            fill={isCurrent ? 'var(--accent)' : 'var(--ink-subtle)'}
            className="tabular-nums"
          >
            {pt.hour}h
          </text>
        </g>
      )
    })
  )
}
