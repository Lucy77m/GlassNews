import { useState, type KeyboardEvent } from 'react'
import { Check, Moon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PAPER_THEMES, type PaperThemeId } from '@/styles/palette'
import { useI18n } from '@/i18n/useI18n'

type PaperSwatchBookProps = {
  value: PaperThemeId
  onChange: (value: PaperThemeId) => void
  onPreviewStart?: (value: PaperThemeId) => void
  onPreviewEnd?: () => void
}

export function PaperSwatchBook({
  value,
  onChange,
  onPreviewStart,
  onPreviewEnd,
}: PaperSwatchBookProps) {
  const { t } = useI18n()
  const [previewValue, setPreviewValue] = useState<PaperThemeId | null>(null)

  const beginPreview = (id: PaperThemeId) => {
    setPreviewValue(id)
    onPreviewStart?.(id)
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
    const nextIdx = (idx + delta + PAPER_THEMES.length) % PAPER_THEMES.length
    const next = PAPER_THEMES[nextIdx]
    if (next) {
      endPreview()
      onChange(next.id)
      const radios =
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
      radios?.[nextIdx]?.focus()
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={t('modals.paperAndInk')}
      className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5"
    >
      {PAPER_THEMES.map((theme, idx) => {
        const active = theme.id === value
        const previewing = theme.id === previewValue
        const p = theme.palette

        return (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            title={theme.description}
            onClick={() => {
              endPreview()
              onChange(theme.id)
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onPointerDown={() => {
              if (!active) beginPreview(theme.id)
            }}
            onPointerUp={endPreview}
            onPointerLeave={endPreview}
            onPointerCancel={endPreview}
            className={cn(
              'group cursor-pointer rounded-[var(--r-md)] border p-2 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.985]',
              active
                ? 'border-[var(--accent)] bg-[var(--surface)] shadow-[var(--segment-shadow)] ring-1 ring-[var(--accent-border)]'
                : previewing
                  ? 'border-[var(--accent-border)] bg-[var(--surface)]'
                  : 'border-[var(--rule)] bg-[var(--surface)]/75 hover:border-[var(--rule-strong)] hover:bg-[var(--surface)]',
            )}
          >
            <div
              aria-hidden
              className="flex h-[58px] items-stretch gap-1.5 rounded-[var(--r-sm)] border p-1.5"
              style={{
                backgroundColor: p.canvas,
                borderColor: p.rule,
              }}
            >
              <div className="flex w-3 shrink-0 flex-col justify-between py-0.5">
                <span
                  className="block h-1.5 w-full rounded-[2px]"
                  style={{ backgroundColor: p.surface, border: `1px solid ${p.rule}` }}
                />
                <span
                  className="block h-1 w-2 rounded-[2px]"
                  style={{ backgroundColor: p.inkSubtle, opacity: 0.7 }}
                />
              </div>

              <div
                className="flex flex-1 flex-col justify-between rounded-[6px] border p-1.5"
                style={{
                  backgroundColor: p.sheet,
                  borderColor: p.rule,
                }}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="block h-[5px] w-3/4 rounded-[1.5px]"
                      style={{ backgroundColor: p.ink }}
                    />
                    <span
                      className="block size-[5px] shrink-0 rounded-full"
                      style={{ backgroundColor: p.accent }}
                    />
                  </div>
                  <span
                    className="block h-[2px] w-full rounded-[1px]"
                    style={{ backgroundColor: p.ruleStrong }}
                  />
                  <span
                    className="block h-[3px] w-3/5 rounded-[1px]"
                    style={{ backgroundColor: p.inkSubtle, opacity: 0.75 }}
                  />
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="block h-[4px] w-6 rounded-[2px]"
                    style={{ backgroundColor: p.accent }}
                  />
                  <span
                    className="block h-[4px] w-3 rounded-[2px]"
                    style={{ backgroundColor: p.accentSoft }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-2 px-0.5">
              <div className="gn-caption flex items-center justify-between gap-1 font-semibold text-[var(--ink)]">
                <span className="truncate">{theme.label}</span>
                {active && (
                  <span
                    aria-hidden
                    className="grid size-4 shrink-0 place-items-center rounded-full text-[var(--surface)]"
                    style={{ backgroundColor: p.accent }}
                  >
                    <Check size={10} strokeWidth={2.75} />
                  </span>
                )}
              </div>
              <div className="gn-meta mt-0.5 flex items-center gap-1 truncate text-[var(--ink-subtle)]">
                {theme.isDark && <Moon size={11} aria-hidden />}
                <span className="truncate">{previewing ? t('settings.previewing') : theme.inkLabel}</span>
              </div>
            </div>
          </button>
        )
      })}
    </div>
  )
}
