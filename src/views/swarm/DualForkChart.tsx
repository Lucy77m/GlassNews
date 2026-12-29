import { Badge } from '@/components/common/Badge'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { SwarmCohortSnapshot } from '@/contracts/glassnews'
import type { SwarmBacktestPoint } from '@/contracts/swarm'
import { computeAverageSentiment, resolveStepSnapshot } from '@/lib/swarm-engine'
import { useContainerWidth } from '@/lib/use-container-width'
import { useI18n } from '@/i18n/useI18n'
import { buildForkChartModel, nearestForkChartPoint, type ForkChartPoint, type ForkChartScale } from './dual-fork-chart-model'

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

function useForkChartPointer(
  containerRef: RefObject<HTMLDivElement | null>,
  width: number,
  basePts: ForkChartPoint[],
) {
  const [hoverHour, setHoverHour] = useState<number | null>(null)
  const pointsRef = useRef(basePts)
  useEffect(() => { pointsRef.current = basePts }, [basePts])
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const move = (event: PointerEvent) => {
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) return
      const svgX = ((event.clientX - rect.left) / rect.width) * width
      const nearest = nearestForkChartPoint(pointsRef.current, svgX)
      if (nearest) setHoverHour(nearest.hour)
    }
    const leave = () => setHoverHour(null)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
    }
  }, [containerRef, width])
  return { hoverHour, setHoverHour }
}

function hoverPoint(points: Map<number, ForkChartPoint>, hour: number | null) {
  return hour === null ? null : points.get(hour) ?? null
}

function formatSigned(value: number): string {
  return (value > 0 ? '+' : '') + value.toFixed(2)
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
  const [hoverBacktest, setHoverBacktest] = useState<SwarmBacktestPoint | null>(null)
  const chart = buildForkChartModel(width, baseline, forked, currentHour)
  const { scale, basePts, forkPts, baseByHour, forkByHour, activeTimeline, currentSentiment, basePath, forkPath, diffAreaPath } = chart
  const { height, padTop, padBottom, toX, toY } = scale
  const { hoverHour, setHoverHour } = useForkChartPointer(containerRef, width, basePts)
  const cursorX = toX(currentHour)
  const hoverBasePt = hoverPoint(baseByHour, hoverHour)
  const hoverForkPt = hoverPoint(forkByHour, hoverHour)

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

          <ForkChartGrid scale={scale} width={width} t={t} />

          {diffAreaPath && <path d={diffAreaPath} fill={`url(#${gradId})`} />}

          <ForkMarker scale={scale} forkStartHour={forkStartHour} t={t} />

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

type Translate = ReturnType<typeof useI18n>['t']

function ForkMarker({ scale, forkStartHour, t }: { scale: ForkChartScale; forkStartHour?: number; t: Translate }) {
  if (typeof forkStartHour !== 'number' || forkStartHour <= 0) return null
  const { toX, padTop, height, padBottom } = scale
  const x = toX(forkStartHour)
  return (
    <g>
      <line x1={x} y1={padTop - 4} x2={x} y2={height - padBottom}
        stroke="var(--accent)" strokeOpacity="0.5" strokeDasharray="4 3" strokeWidth="1.25" />
      <text x={x} y={padTop - 6} textAnchor="middle" fontSize="11" fill="var(--accent)" className="tabular-nums">
        {t('aiDesk.fork')}{forkStartHour}h
      </text>
    </g>
  )
}

function ForkChartGrid({ scale, width, t }: { scale: ForkChartScale; width: number; t: Translate }) {
  const { padLeft, padRight, toY } = scale
  return [
    { val: 0.5, label: '+0.5' }, { val: 0, label: t('aiDesk.00Neutral') }, { val: -0.5, label: '-0.5' },
  ].map(({ val, label }) => {
    const y = toY(val)
    return (
      <g key={label}>
        <line x1={padLeft} y1={y} x2={width - padRight} y2={y}
          stroke={val === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
          strokeDasharray={val === 0 ? undefined : '3 3'} />
        <text x={padLeft - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--ink-subtle)" className="tabular-nums">
          {label}
        </text>
      </g>
    )
  })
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
  hoverBasePt: ForkChartPoint | null
  hoverForkPt: ForkChartPoint | null
  forkPts: ForkChartPoint[] | null
  backtest: SwarmBacktestPoint[]
}) {
  return (
    <div className="gn-meta mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.groupSentimentChangesInThe')}</h2>
        <Badge tone="accent" className="px-2 font-semibold tabular-nums">
          +{currentHour}{t('aiDesk.hMean')}{' '}{formatSigned(currentSentiment)}
        </Badge>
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
              className="inline-block h-[2px] w-4 rounded-[var(--r-sm)]"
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
  basePts: ForkChartPoint[]
  forkByHour: Map<number, ForkChartPoint>
  currentHour: number
  hoverHour: number | null
  t: ReturnType<typeof useI18n>['t']
  onSelectHour: (hour: number) => void
  setHoverHour: React.Dispatch<React.SetStateAction<number | null>>
  height: number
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
