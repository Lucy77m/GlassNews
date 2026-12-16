import { useId, useMemo } from 'react'
import { computeDueAtFromPreset, type ReviewDuePresetId } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const PRESETS: Array<{ id: ReviewDuePresetId; label: string }> = [
  { id: '24h', get label() { return tr('common.24Hours') } },
  { id: '72h', get label() { return tr('common.72Hours') } },
  { id: '7d', get label() { return tr('common.7Days') } },
  { id: '30d', get label() { return tr('common.30Days') } },
  { id: 'custom', get label() { return tr('common.customize') } },
]

export function defaultCustomDueLocalValue(daysAhead = 3): string {
  const target = new Date(Date.now() + daysAhead * 24 * 3_600_000)
  const yyyy = target.getFullYear()
  const mm = String(target.getMonth() + 1).padStart(2, '0')
  const dd = String(target.getDate()).padStart(2, '0')
  const hh = String(target.getHours()).padStart(2, '0')
  const min = String(target.getMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`
}

export function resolveDueAt(preset: ReviewDuePresetId, customValue: string): string {
  return computeDueAtFromPreset(preset, new Date(), customValue)
}

export function isDuePresetValid(preset: ReviewDuePresetId, customValue: string): boolean {
  return preset !== 'custom' || Boolean(customValue && Number.isFinite(Date.parse(customValue)))
}

export function DuePresetPicker({
  preset,
  customValue,
  onPresetChange,
  onCustomValueChange,
  compact = false,
}: {
  preset: ReviewDuePresetId
  customValue: string
  onPresetChange: (next: ReviewDuePresetId) => void
  onCustomValueChange: (next: string) => void
  compact?: boolean
}) {
  const { t } = useI18n()
  const inputId = useId()
  const valid = isDuePresetValid(preset, customValue)
  const minLocal = useMemo(() => {
    const now = new Date()
    const yyyy = now.getFullYear()
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const dd = String(now.getDate()).padStart(2, '0')
    return `${yyyy}-${mm}-${dd}T00:00`
  }, [])

  return (
    <div className={cn('space-y-1.5 overflow-visible', compact ? 'mt-2' : 'mt-2.5')}>
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="gn-meta font-medium text-[var(--ink-muted)]">{t('common.verificationExpirationCycle')}</span>
        <div
          role="group"
          aria-label={t('common.verificationExpirationCycle')}
          className="inline-flex flex-wrap items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--segment-track)] p-0.5"
        >
          {PRESETS.map((item) => {
            const active = preset === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onPresetChange(item.id)}
                className={cn(
                  'gn-meta cursor-pointer rounded-[6px] px-2 py-0.5 font-medium transition-[background-color,color,box-shadow] duration-150 tabular-nums',
                  active
                    ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]',
                )}
              >
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="flex items-center justify-end gap-2 overflow-visible">
          <label htmlFor={inputId} className="gn-meta text-[var(--ink-subtle)]">{t('common.customExpirationTime')}</label>
          <input
            id={inputId}
            aria-invalid={!valid}
            aria-describedby={!valid ? `${inputId}-error` : undefined}
            type="datetime-local"
            min={minLocal}
            value={customValue}
            onChange={(event) => onCustomValueChange(event.target.value)}
            className="gn-input gn-meta h-8 cursor-pointer px-2.5 tabular-nums"
          />
        </div>
      )}
      {!valid && <p id={`${inputId}-error`} role="alert" className="gn-meta text-[var(--vermilion)]">{t('common.pleaseSelectAValidExpiry')}</p>}
    </div>
  )
}
