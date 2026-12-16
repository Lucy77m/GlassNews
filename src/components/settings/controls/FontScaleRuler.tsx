import { useState, type KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'
import { computeEffectiveMinFontPx } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type FontScaleValue = SettingsV1['appearance']['fontScale']

const SCALE_STOPS: Array<{ value: FontScaleValue; pct: string; label: string }> = [
  { value: 0.92, pct: '92%', get label() { return tr('settings.compact') } },
  { value: 1, pct: '100%', get label() { return tr('settings.standard') } },
  { value: 1.08, pct: '108%', get label() { return tr('settings.stretch') } },
  { value: 1.18, pct: '118%', get label() { return tr('settings.bigCharacters') } },
]

type FontScaleRulerProps = {
  value: FontScaleValue
  onChange: (value: FontScaleValue) => void
  onPreviewStart?: (value: FontScaleValue) => void
  onPreviewEnd?: () => void
}

export function FontScaleRuler({
  value,
  onChange,
  onPreviewStart,
  onPreviewEnd,
}: FontScaleRulerProps) {
  const { t } = useI18n()
  const [previewValue, setPreviewValue] = useState<FontScaleValue | null>(null)
  const effectiveValue = previewValue ?? value
  const minFontPx = computeEffectiveMinFontPx(effectiveValue)

  const beginPreview = (scale: FontScaleValue) => {
    setPreviewValue(scale)
    onPreviewStart?.(scale)
  }

  const endPreview = () => {
    if (previewValue !== null) {
      setPreviewValue(null)
      onPreviewEnd?.()
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = (idx + delta + SCALE_STOPS.length) % SCALE_STOPS.length
    const next = SCALE_STOPS[nextIdx]
    if (next) {
      endPreview()
      onChange(next.value)
      const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      radios?.[nextIdx]?.focus()
    }
  }

  return (
    <div className="w-[300px] max-w-full select-none">
      <div
        role="radiogroup"
        aria-label={t('settings.fontSizeScaling')}
        className="grid grid-cols-4 gap-1 rounded-[var(--r-md)] bg-[var(--segment-track)] p-1"
      >
        {SCALE_STOPS.map((stop, idx) => {
          const active = stop.value === value
          const previewing = stop.value === previewValue
          return (
            <button
              key={stop.value}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              onClick={() => {
                endPreview()
                onChange(stop.value)
              }}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              onPointerDown={() => {
                if (!active) beginPreview(stop.value)
              }}
              onPointerUp={endPreview}
              onPointerLeave={endPreview}
              onPointerCancel={endPreview}
              className={cn(
                'relative cursor-pointer rounded-[var(--r-sm)] px-2 py-1.5 text-center transition-all duration-150',
                active
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-[var(--segment-shadow)] ring-1 ring-[var(--accent-border)]'
                  : previewing
                    ? 'bg-[var(--surface)]/80 text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface)]/55 hover:text-[var(--ink)]',
              )}
            >
              <div className="gn-caption font-semibold tabular-nums">{stop.pct}</div>
              <div className={cn('gn-meta', active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]')}>
                {stop.label}
              </div>
            </button>
          )
        })}
      </div>

      <div className="gn-meta mt-1.5 flex items-center justify-between text-[var(--ink-subtle)] tabular-nums">
        <span>{t('settings.minimumReadableFontSize')}<strong className="font-semibold text-[var(--ink)]">{minFontPx.toFixed(1)}px</strong>
          <span className="ml-1 text-[var(--pine)]">(≥12px)</span>
        </span>
        <span>{previewValue !== null ? t('settings.previewing') : t('settings.pressAndHoldTheScale')}</span>
      </div>
    </div>
  )
}
