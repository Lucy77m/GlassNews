import { memo } from 'react'
import type { SourceRankPoint } from '@/contracts/lifecycle'
import { useI18n } from '@/i18n/useI18n'

type SourceRankSparklineProps = {
  points: SourceRankPoint[]
  width?: number
  height?: number
  className?: string
}

/** 纯内联 SVG 排名微折线：Y 轴倒序（#1 在顶部），零重型图表库、零 WebGL。 */
export const SourceRankSparkline = memo(function SourceRankSparkline({
  points,
  width = 240,
  height = 64,
  className,
}: SourceRankSparklineProps) {
  const { t } = useI18n()
  const ranked = points.filter((point) => typeof point.rank === 'number' && Number.isFinite(point.rank))
  if (ranked.length === 0) return null
  const paddingX = 10
  const paddingY = 8
  const innerW = Math.max(1, width - paddingX * 2)
  const innerH = Math.max(1, height - paddingY * 2)
  const ranks = ranked.map((point) => Number(point.rank))
  const bestRank = Math.min(...ranks)
  const currentRank = ranks[ranks.length - 1] ?? bestRank
  const worstRank = Math.max(...ranks)
  const span = Math.max(1, worstRank - bestRank)
  const coords = ranked.map((point, index) => {
    const x = ranked.length === 1 ? paddingX + innerW / 2 : paddingX + (index / (ranked.length - 1)) * innerW
    const rank = Number(point.rank)
    const y = paddingY + ((rank - bestRank) / span) * innerH
    return { x, y, rank }
  })
  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')
  const last = coords[coords.length - 1]
  const bestLabel = t('pulse.rankingTrendHighestCurrentObservations', { bestRank, currentRank, length: ranked.length })
  return (
    <svg
      role="img"
      aria-label={bestLabel}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={className}
      style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
    >
      <title>{bestLabel}</title>
      <line
        x1={paddingX}
        x2={width - paddingX}
        y1={paddingY}
        y2={paddingY}
        stroke="var(--rule)"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <line
        x1={paddingX}
        x2={width - paddingX}
        y1={height - paddingY}
        y2={height - paddingY}
        stroke="var(--rule)"
        strokeWidth="1"
      />
      <polyline
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      {coords.map((c, index) => (
        <circle
          key={`${c.x.toFixed(1)}-${c.y.toFixed(1)}-${index}`}
          cx={c.x}
          cy={c.y}
          r={index === coords.length - 1 ? 2.6 : 1.5}
          fill={index === coords.length - 1 ? 'var(--accent)' : 'var(--surface)'}
          stroke="var(--accent)"
          strokeWidth="1.2"
        />
      ))}
      {last && (
        <text
          x={Math.min(width - paddingX, last.x + 4)}
          y={Math.max(10, last.y - 5)}
          textAnchor={last.x > width - paddingX - 18 ? 'end' : 'start'}
          fontSize="9"
          fill="var(--ink-muted)"
        >
          #{last.rank}
        </text>
      )}
    </svg>
  )
})
