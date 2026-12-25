import type { PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { DEFAULT_SPLIT_RAIL_PERCENT, SPLIT_RAIL_PERCENT_MAX, SPLIT_RAIL_PERCENT_MIN } from '@/settings/defaults'

type Props = {
  rootRef: RefObject<HTMLDivElement | null>
  onLeft: boolean
  percent: number
  onDrag: (percent: number) => void
  onCommit: (percent: number) => void
}

const clamp = (percent: number) => Math.min(SPLIT_RAIL_PERCENT_MAX, Math.max(SPLIT_RAIL_PERCENT_MIN, Math.round(percent)))

function startSplitDrag(event: ReactPointerEvent<HTMLDivElement>, { rootRef, onLeft, onDrag, onCommit }: Props) {
  const root = rootRef.current
  if (!root) return
  event.preventDefault()
  const rect = root.getBoundingClientRect()
  if (rect.width <= 0) return
  const compute = (clientX: number) => clamp((onLeft ? clientX - rect.left : rect.right - clientX) / rect.width * 100)
  const onMove = (moveEvent: PointerEvent) => onDrag(compute(moveEvent.clientX))
  const onUp = (upEvent: PointerEvent) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    onCommit(compute(upEvent.clientX))
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

export function SplitRailHandle(props: Props) {
  const { t } = useI18n()
  const { onLeft, percent, onCommit } = props
  const reset = () => onCommit(DEFAULT_SPLIT_RAIL_PERCENT)
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('r20.split.dragHandle')}
      title={`${t('r20.split.dragHandle')} · ${t('r20.split.resetHint')}`}
      tabIndex={0}
      data-split-handle=""
      className="absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none hover:bg-[var(--accent-soft)] focus-visible:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      style={{ [onLeft ? 'left' : 'right']: `calc(${percent}% - 4px)` }}
      onPointerDown={(event) => startSplitDrag(event, props)}
      onDoubleClick={reset}
      onKeyDown={(event) => {
        if (event.key === 'Home') {
          event.preventDefault()
          reset()
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          onCommit(clamp(percent + (event.key === 'ArrowLeft' ? -1 : 1) * (onLeft ? 1 : -1)))
        }
      }}
    />
  )
}
