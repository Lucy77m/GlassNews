import { useId, useState, type PointerEvent } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { tr } from '@/i18n/runtime'

type AreaSparklineProps = {
  values: number[]
  accentColor: string
  height?: number
  showHeader?: boolean
  compact?: boolean
  ceiling?: number | null
  metric?: string
  idSuffix: string
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return ''
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`

  let path = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] ?? p2

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
  }
  return path
}

export function AreaSparkline({
  values,
  accentColor,
  height = 64,
  showHeader = false,
  compact = false,
  ceiling = 105,
  metric = tr('modals.heat'),
  idSuffix,
}: AreaSparklineProps) {
  const { t } = useI18n()
  const reactId = useId().replace(/:/g, '')
  const gradientId = `spark-fill-${idSuffix}-${reactId}`
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  // Fewer than two real points cannot form a trend — render an explicit empty
  // state instead of inventing [40, 48] sample data (P1-7).
  if (values.length < 2) {
    return (
      <div className="w-full" style={{ height }}>
        {showHeader && (
          <div className="gn-meta mb-1.5 flex items-center justify-between text-[var(--ink-subtle)]">
            <span>{t('common.discussionPopularityInThePast')}</span>
            <span data-testid="sparkline-readout">{t('common.notEnoughDataYet')}</span>
          </div>
        )}
        <div
          className="flex h-full min-h-[40px] items-center justify-center rounded-[var(--r-sm)] border border-dashed border-[var(--rule)] px-3 text-center gn-meta text-[var(--ink-subtle)]"
          role="img"
          aria-label={metric + t('common.trendDoesNotHaveEnough')}
        >{t('common.notEnoughDataToPlot')}</div>
      </div>
    )
  }

  const safeValues = values
  const minVal = Math.min(...safeValues)
  const maxVal = Math.max(...safeValues)
  const span = Math.max(maxVal - minVal, 8)
  const lower = Math.max(0, minVal - span * 0.16)
  const upper = Math.min(ceiling ?? Infinity, maxVal + span * 0.14)
  const range = Math.max(upper - lower, 1)

  const svgWidth = 320
  const svgHeight = height
  const padX = 4
  const padTop = 6
  const padBottom = 4
  const usableWidth = svgWidth - padX * 2
  const usableHeight = svgHeight - padTop - padBottom

  const points = safeValues.map((val, idx) => {
    const x = padX + (idx / (safeValues.length - 1)) * usableWidth
    const normalized = (val - lower) / range
    const y = padTop + (1 - normalized) * usableHeight
    return { x, y, val }
  })

  const linePath = buildSmoothPath(points)
  const firstPoint = points[0]
  const lastPoint = points[points.length - 1]
  const areaPath = `${linePath} L ${lastPoint.x.toFixed(2)} ${svgHeight} L ${firstPoint.x.toFixed(2)} ${svgHeight} Z`

  let peakPoint = points[0]
  for (const pt of points) {
    if (pt.val >= peakPoint.val) peakPoint = pt
  }

  const interactive = !compact
  const hoveredPoint =
    interactive && hoveredIdx !== null ? (points[hoveredIdx] ?? null) : null
  const hoveredHoursAgo =
    hoveredIdx !== null
      ? Math.round(((points.length - 1 - hoveredIdx) / Math.max(1, points.length - 1)) * 24)
      : 0

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!interactive) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const relX = ((event.clientX - rect.left) / rect.width) * svgWidth
    const clampedX = Math.max(padX, Math.min(svgWidth - padX, relX))
    const ratio = (clampedX - padX) / usableWidth
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))))
    setHoveredIdx(idx)
  }

  const renderChartHeader = () => (
    showHeader && (
      <div className="gn-meta mb-1.5 flex items-center justify-between text-[var(--ink-subtle)] tabular-nums">
        <span>{t('common.discussionPopularityInThePast')}</span>
        <span data-testid="sparkline-readout">
          {hoveredPoint ? (
            <>
              {hoveredHoursAgo === 0 ? t('common.current') : t('common.hoursAgo', { hoveredHoursAgo })}{' '}{t('common.popularity')}{' '}
              <strong className="font-semibold text-[var(--accent)]">
                {Math.round(hoveredPoint.val)}
              </strong>
            </>
          ) : (
            <>{t('common.peak')}{' '}<strong className="font-semibold text-[var(--ink)]">{Math.round(maxVal)}</strong>{' '}{t('common.current2')}{' '}
              <strong className="font-semibold text-[var(--ink)]">{Math.round(lastPoint.val)}</strong>
            </>
          )}
        </span>
      </div>
    )
  )

  const renderPointMarker = () => (
    hoveredPoint && (
      <line
        x1={hoveredPoint.x}
        y1={padTop}
        x2={hoveredPoint.x}
        y2={svgHeight - padBottom}
        stroke="var(--ink-subtle)"
        strokeOpacity="0.45"
        strokeDasharray="2.5 2.5"
        strokeWidth="1.2"
      />
    )
  )

  const renderPointLabel = () => (
    hoveredPoint && (
      <g>
        <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r={7} fill={accentColor} fillOpacity="0.14" />
        <circle
          cx={hoveredPoint.x}
          cy={hoveredPoint.y}
          r={3.8}
          fill={accentColor}
          stroke="var(--sheet)"
          strokeWidth="1.8"
        />
      </g>
    )
  )

  return (
    <div className="w-full">
      {renderChartHeader()}
      <div className="relative">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className={interactive ? 'block w-full cursor-crosshair overflow-visible' : 'block w-full overflow-visible'}
          style={{ height }}
          aria-hidden
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={accentColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <line
            x1={padX}
            y1={svgHeight * 0.35}
            x2={svgWidth - padX}
            y2={svgHeight * 0.35}
            stroke="var(--rule)"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={svgHeight * 0.72}
            x2={svgWidth - padX}
            y2={svgHeight * 0.72}
            stroke="var(--rule)"
            strokeDasharray="3 3"
          />
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={accentColor}
            strokeWidth={compact ? 1.8 : 2.1}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {renderPointMarker()}
          <circle
            cx={peakPoint.x}
            cy={peakPoint.y}
            r={compact ? 2.5 : 3}
            fill="var(--paper)"
            stroke={accentColor}
            strokeWidth="1.8"
          />
          <circle cx={lastPoint.x} cy={lastPoint.y} r={compact ? 2.8 : 3.4} fill={accentColor} />
          {renderPointLabel()}
        </svg>
      </div>
    </div>
  )
}
