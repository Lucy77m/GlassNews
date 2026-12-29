import { EditorialButton } from '@/components/common/EditorialButton'
import { useMemo, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'

export interface RankSparklinePoint {
  at?: string
  rank?: number | null
  heat?: number
}

type RankSparklinePopoverProps = {
  points: RankSparklinePoint[]
  className?: string
  width?: number
  height?: number
}

/**
 * 悬停 / 键盘聚焦按需展示缓存的 24h 轨迹（零轮询、零图表库、零 WebGL）。
 * 若轨迹包含排名则按排名倒序绘制；仅有热度时按热度归一化为折线。
 */
export function RankSparklinePopover({ points, className, width = 180, height = 48 }: RankSparklinePopoverProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const values = useMemo(() => {
    const cleaned = points
      .filter((point) => point && (typeof point.rank === 'number' && Number.isFinite(point.rank) || typeof point.heat === 'number' && Number.isFinite(point.heat)))
      .slice(-24)
    const hasRank = cleaned.some((point) => typeof point.rank === 'number' && Number.isFinite(point.rank))
    if (cleaned.length === 0) return { coords: [] as Array<{ x: number; y: number }>, hasRank }
    const numeric = cleaned.map((point) => (hasRank ? Number(point.rank) : Number(point.heat)))
    const min = Math.min(...numeric)
    const max = Math.max(...numeric)
    const span = Math.max(1e-6, max - min)
    const paddingX = 6
    const paddingY = 5
    const innerW = Math.max(1, width - paddingX * 2)
    const innerH = Math.max(1, height - paddingY * 2)
    const coords = numeric.map((value, index) => {
      const x = numeric.length === 1 ? paddingX + innerW / 2 : paddingX + (index / (numeric.length - 1)) * innerW
      const ratio = hasRank ? (value - min) / span : 1 - (value - min) / span
      return { x, y: paddingY + ratio * innerH }
    })
    return { coords, hasRank }
  }, [height, points, width])

  if (values.coords.length === 0) {
    return (
      <span className={cn('gn-meta text-[var(--ink-subtle)]', className)} title={t('r20.sparkline.noHistory')}>
        {t('r20.sparkline.noHistory')}
      </span>
    )
  }
  const polyline = values.coords.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
  const last = values.coords[values.coords.length - 1]
  return (
    <span
      className={cn('relative inline-flex items-center', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      <EditorialButton
        type="button"
        aria-label={t('r20.sparkline.popoverLabel')}
        aria-expanded={open}
        variant="plain" className="border border-[var(--rule)] px-1 py-0.5 gn-meta text-[var(--ink-muted)] hover:text-[var(--ink)]"
      >
        <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden>
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={values.coords
              .map((point) => {
                const x = 2 + (point.x / Math.max(1, width)) * 22
                const y = 1 + (point.y / Math.max(1, height)) * 10
                return `${x.toFixed(1)},${y.toFixed(1)}`
              })
              .join(' ')}
          />
        </svg>
      </EditorialButton>
      {open && (
        <dialog
          open
          aria-label={t('r20.sparkline.popoverLabel')}
          className="absolute right-0 top-full z-40 mt-1 m-0 block w-[220px] max-w-none rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] p-2 shadow-[var(--shadow-popover)]"
        >
          <span className="gn-meta mb-1 block font-semibold text-[var(--ink-muted)]">
            {t('r20.sparkline.popoverLabel')}
          </span>
          <svg role="img" aria-label={t('r20.sparkline.popoverLabel')} viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block h-auto max-w-full">
            <polyline
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyline}
            />
            <circle cx={last.x} cy={last.y} r="2.4" fill="var(--accent)" />
          </svg>
        </dialog>
      )}
    </span>
  )
}
