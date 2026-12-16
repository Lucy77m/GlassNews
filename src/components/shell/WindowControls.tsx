import { useEffect, useState } from 'react'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

type WindowControlsProps = {
  modalBackdropActive?: boolean
}

function MinimizeGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M2.25 6h7.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  )
}

function MaximizeGlyph({ maximized }: { maximized: boolean }) {
  if (maximized) {
    return (
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
        <rect
          x="2.25"
          y="3.75"
          width="6"
          height="6"
          rx="1.3"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <path
          d="M4.25 3.75V2.75a.75.75 0 0 1 .75-.75h4.25a.75.75 0 0 1 .75.75V7a.75.75 0 0 1-.75.75h-1"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    )
  }

  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <rect
        x="2.35"
        y="2.35"
        width="7.3"
        height="7.3"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  )
}

function CloseGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path
        d="M3 3l6 6M9 3L3 9"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function WindowControls({ modalBackdropActive = false }: WindowControlsProps) {
  const { t } = useI18n()
  const adapter = getPlatformAdapter()
  const desktop = adapter.desktop
  const shouldRender = Boolean(
    adapter.capabilities.hasWindowControls && desktop && desktop.platform !== 'darwin',
  )

  const [maximized, setMaximized] = useState(false)
  const [windowFocused, setWindowFocused] = useState(() =>
    typeof document !== 'undefined' ? document.hasFocus() : true,
  )

  useEffect(() => {
    if (!shouldRender || !desktop) return
    let cancelled = false

    void desktop.isWindowMaximized().then((isMax) => {
      if (!cancelled) setMaximized(Boolean(isMax))
    })

    const unsubMax = desktop.onWindowMaximizedChange((isMax) => {
      setMaximized(Boolean(isMax))
    })
    const unsubFocus = desktop.onWindowFocusChange((focused) =>
      setWindowFocused(Boolean(focused)),
    )

    const onWindowFocus = () => setWindowFocused(true)
    const onWindowBlur = () => setWindowFocused(false)
    window.addEventListener('focus', onWindowFocus)
    window.addEventListener('blur', onWindowBlur)

    return () => {
      cancelled = true
      unsubMax()
      unsubFocus()
      window.removeEventListener('focus', onWindowFocus)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [desktop, shouldRender])

  if (!shouldRender || !desktop) return null

  const hitTargetBaseClass =
    'group flex h-full cursor-pointer items-center focus-visible:outline-none'
  const pillBaseClass = cn(
    'grid h-[28px] w-[34px] place-items-center rounded-[7px] ring-1 ring-transparent transition-[background-color,color,box-shadow,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] group-active:scale-[0.94] group-focus-visible:outline-2 group-focus-visible:outline-[var(--focus-ring)] group-focus-visible:outline-offset-1',
    modalBackdropActive ? 'text-[var(--ink)]' : 'text-[var(--ink-muted)]',
  )
  const neutralPillHoverClass = modalBackdropActive
    ? 'group-hover:bg-[var(--surface)] group-hover:text-[var(--ink)] group-hover:shadow-[var(--shadow-card)] group-hover:ring-[var(--rule-strong)]'
    : 'group-hover:bg-[var(--surface)] group-hover:text-[var(--ink)] group-hover:shadow-[var(--shadow-card)] group-hover:ring-[var(--rule)]'
  const closePillHoverClass =
    'group-hover:bg-[var(--vermilion-soft)] group-hover:text-[var(--vermilion)] group-hover:ring-[var(--vermilion-border)] group-active:bg-[var(--vermilion)] group-active:text-[var(--surface)] group-active:ring-transparent'

  return (
    <div
      data-testid="window-controls"
      role="group"
      aria-label={t('common.windowControl')}
      className="pointer-events-none fixed top-0 right-0 z-[60] flex h-[var(--gn-titlebar-h)] items-center select-none"
    >
      <span
        aria-hidden
        className={cn(
          'mr-[15px] h-3.5 w-px bg-[var(--rule-strong)] transition-opacity duration-150',
          modalBackdropActive ? 'hidden' : 'block min-[1960px]:hidden',
        )}
      />

      <div
        data-testid="window-controls-cluster"
        className={cn(
          'app-no-drag pointer-events-auto flex h-full items-center transition-opacity duration-150',
          !windowFocused && !modalBackdropActive && 'opacity-45 hover:opacity-100 focus-within:opacity-100',
        )}
      >
        <button
          type="button"
          aria-label={t('common.minimize')}
          title={t('common.minimize')}
          onClick={() => void desktop.minimizeWindow()}
          className={cn(hitTargetBaseClass, 'w-[38px] justify-center')}
        >
          <span className={cn(pillBaseClass, neutralPillHoverClass)}>
            <MinimizeGlyph />
          </span>
        </button>

        <button
          type="button"
          aria-label={maximized ? t('common.restoreDown') : t('common.maximize')}
          title={maximized ? t('common.restoreDown') : t('common.maximize')}
          onClick={async () => {
            try {
              setMaximized(Boolean(await desktop.toggleMaximizeWindow()))
            } catch (error) {
              console.warn('Unable to toggle window maximization', error)
            }
          }}
          className={cn(hitTargetBaseClass, 'w-[38px] justify-center')}
        >
          <span className={cn(pillBaseClass, neutralPillHoverClass)}>
            <MaximizeGlyph maximized={maximized} />
          </span>
        </button>

        <button
          type="button"
          aria-label={t('common.closeWindow')}
          title={t('common.closeWindow')}
          onClick={() => void desktop.closeWindow()}
          className={cn(hitTargetBaseClass, 'w-[44px] justify-start pl-[2px] pr-[8px]')}
        >
          <span className={cn(pillBaseClass, closePillHoverClass)}>
            <CloseGlyph />
          </span>
        </button>
      </div>
    </div>
  )
}
