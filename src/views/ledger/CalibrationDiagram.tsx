import { useState } from 'react'
import type { PredictionCapsule } from '@/contracts/glassnews'
import { useContainerWidth } from '@/lib/use-container-width'
import { computeCalibration } from '@/lib/calibration'
import { useI18n } from '@/i18n/useI18n'

export function CalibrationDiagram({ capsules }: { capsules: PredictionCapsule[] }) {
  const { t } = useI18n()
  const { containerRef, width } = useContainerWidth<HTMLDivElement>(300, 180)
  const [activeBucketLabel, setActiveBucketLabel] = useState<string | null>(null)
  const { buckets, includedCount, excludedCount } = computeCalibration(capsules)

  const activeBuckets = buckets.filter((b) => b.count > 0)
  const focusedBucket = activeBucketLabel
    ? activeBuckets.find((b) => b.label === activeBucketLabel) ?? null
    : null

  const h = 118
  const padL = 44
  const padR = 20
  const padT = 14
  const padB = 26
  const plotW = Math.max(100, width - padL - padR)
  const plotH = h - padT - padB

  const toX = (pct: number) => padL + (pct / 100) * plotW
  const toY = (pct: number) => padT + (1 - pct / 100) * plotH

  const linePath = activeBuckets
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${toX(b.nominal).toFixed(1)} ${toY(b.actual).toFixed(1)}`)
    .join(' ')

  return (
    <div className="px-6 py-4">
      <div className="gn-meta flex items-center justify-between gap-2">
        <h2 className="font-semibold text-[var(--ink)]">{t('aiDesk.confidenceCalibration')}</h2>
        <span data-testid="calibration-readout" className="text-[var(--ink-subtle)] tabular-nums">
          {focusedBucket ? (
            <>{t('aiDesk.interval')}{' '}<strong className="font-semibold text-[var(--ink)]">{focusedBucket.label}</strong>{' '}{t('aiDesk.actualCompliance')}{' '}
              <strong className="font-semibold text-[var(--accent)]">{focusedBucket.actual}%</strong>（
              {focusedBucket.count}{' '}{t('aiDesk.strip')}</>
          ) : (
            t('aiDesk.calibratedItemsMissingValidConfidence', { includedCount, excludedCount })
          )}
        </span>
      </div>

      <div ref={containerRef} className="mt-1.5 w-full">
        <svg
          width={width}
          height={h}
          viewBox={`0 0 ${width} ${h}`}
          className="block w-full overflow-visible"
          role="group"
          aria-label={t('aiDesk.confidenceCalibrationPlotComparingPredicted')}
        >
          {[0, 50, 100].map((v) => (
            <g key={`y-${v}`}>
              <line
                x1={padL}
                y1={toY(v)}
                x2={width - padR}
                y2={toY(v)}
                stroke="var(--rule)"
              />
              <text
                x={padL - 8}
                y={toY(v) + 4}
                textAnchor="end"
                fontSize="12"
                fill="var(--ink-subtle)"
                className="tabular-nums"
              >
                {v}%
              </text>
            </g>
          ))}

          {[0, 50, 75, 100].map((v) => (
            <text
              key={`x-${v}`}
              x={toX(v)}
              y={h - 5}
              textAnchor="middle"
              fontSize="12"
              fill="var(--ink-subtle)"
              className="tabular-nums"
            >
              {v}%
            </text>
          ))}

          <line
            x1={toX(0)}
            y1={toY(0)}
            x2={toX(100)}
            y2={toY(100)}
            stroke="var(--ink-subtle)"
            strokeDasharray="4 3"
            strokeWidth="1.2"
          />

          {activeBuckets.length > 0 && (
            <circle
              cx={toX(50)}
              cy={toY(50)}
              r="3.2"
              fill="var(--sheet)"
              stroke="var(--ink-subtle)"
              strokeWidth="1.2"
            />
          )}

          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}

          {focusedBucket && (
            <g>
              <line
                x1={toX(focusedBucket.nominal)}
                y1={toY(focusedBucket.nominal)}
                x2={toX(focusedBucket.nominal)}
                y2={toY(focusedBucket.actual)}
                stroke="var(--accent)"
                strokeOpacity="0.6"
                strokeDasharray="2.5 2.5"
                strokeWidth="1.4"
              />
              <circle
                cx={toX(focusedBucket.nominal)}
                cy={toY(focusedBucket.nominal)}
                r="3.2"
                fill="var(--sheet)"
                stroke="var(--accent)"
                strokeWidth="1.5"
              />
            </g>
          )}

          {activeBuckets.map((b) => {
            const isActive = b.label === activeBucketLabel
            return (
              <g
                key={b.label}
                tabIndex={0}
                role="img"
                aria-label={t('aiDesk.confidenceIntervalActualAgreementItems', { label: b.label, actual: b.actual, count: b.count })}
                onMouseEnter={() => setActiveBucketLabel(b.label)}
                onMouseLeave={() => setActiveBucketLabel((prev) => (prev === b.label ? null : prev))}
                onFocus={() => setActiveBucketLabel(b.label)}
                onBlur={() => setActiveBucketLabel((prev) => (prev === b.label ? null : prev))}
                className="cursor-pointer focus-visible:outline-none"
              >
                <circle cx={toX(b.nominal)} cy={toY(b.actual)} r="12" fill="transparent" />
                {isActive && (
                  <circle
                    cx={toX(b.nominal)}
                    cy={toY(b.actual)}
                    r="9.5"
                    fill="var(--accent-selection)"
                  />
                )}
                <circle
                  cx={toX(b.nominal)}
                  cy={toY(b.actual)}
                  r={isActive ? 5.4 : 4.2}
                  fill="var(--accent)"
                  stroke="var(--sheet)"
                  strokeWidth="1.6"
                >
                  <title>{t('aiDesk.confidenceIntervalItems', { label: b.label, actual: b.actual, count: b.count })}</title>
                </circle>
              </g>
            )
          })}
        </svg>
        {activeBuckets.length === 0 && (
          <p className="gn-meta mt-1 text-center text-[var(--ink-subtle)]" role="status">{t('aiDesk.thereAreCurrentlyNoVerified')}</p>
        )}
      </div>
    </div>
  )
}
