import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useSettings, updateSettings } from '@/settings/store'
import { DEFAULT_SPLIT_RAIL_PERCENT, SPLIT_RAIL_PERCENT_MAX, SPLIT_RAIL_PERCENT_MIN } from '@/settings/defaults'
import { CollapsedPeekRail, type CollapsedPeekItem } from './CollapsedPeekRail'
import { useI18n } from '@/i18n/useI18n'

type SplitWorkspaceProps = {
  collapsed: boolean
  railPosition?: 'left' | 'right'
  main: ReactNode
  rail: ReactNode
  topLeft?: ReactNode
  topRight?: ReactNode
  middleBand?: ReactNode
  mainOverflowVisible?: boolean
  className?: string
  mainAriaLabel?: string
  peekItems?: CollapsedPeekItem[]
  onPeekOpen?: (item: CollapsedPeekItem) => void
  onPeekOpenInNewTab?: (item: CollapsedPeekItem) => void
  /** 测试用：跳过持久化，仅本地调整分栏比例。 */
  persistSplit?: boolean
}

export function SplitWorkspace({
  collapsed,
  railPosition = 'left',
  main,
  rail,
  topLeft,
  topRight,
  middleBand,
  mainOverflowVisible = false,
  className,
  mainAriaLabel,
  peekItems,
  onPeekOpen,
  onPeekOpenInNewTab,
  persistSplit = true,
}: SplitWorkspaceProps) {
  const { t } = useI18n()
  const { settings } = useSettings()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [dragPercent, setDragPercent] = useState<number | null>(null)
  const configured = settings.appearance.splitRailPercent ?? DEFAULT_SPLIT_RAIL_PERCENT
  const effectivePercent = dragPercent ?? configured
  const hasTopBand = topLeft !== undefined || topRight !== undefined
  const listOnLeft = railPosition === 'left'
  // 默认（未设置或 35）严格渲染 minmax(0, 35%)，不引入额外网格列
  const railTrack =
    effectivePercent === DEFAULT_SPLIT_RAIL_PERCENT
      ? 'minmax(0, 35%)'
      : `minmax(0, ${effectivePercent}%)`
  const railColumn = collapsed ? '0px' : railTrack
  const gridColumns = listOnLeft ? railColumn + ' minmax(0, 1fr)' : 'minmax(0, 1fr) ' + railColumn
  const railVisibility = {
    inert: collapsed,
    'aria-hidden': collapsed || undefined,
    'data-background-hidden': collapsed ? 'true' : undefined,
  } as const
  const reveal = collapsed ? 'invisible' : 'animate-rail-reveal'

  const commitPercent = (pct: number) => {
    setDragPercent(null)
    if (!persistSplit) return
    updateSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, splitRailPercent: pct },
    }))
  }

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (collapsed) return
    const root = rootRef.current
    if (!root) return
    event.preventDefault()
    const rect = root.getBoundingClientRect()
    if (rect.width <= 0) return
    const compute = (clientX: number) => {
      const raw = listOnLeft
        ? ((clientX - rect.left) / rect.width) * 100
        : ((rect.right - clientX) / rect.width) * 100
      return Math.min(SPLIT_RAIL_PERCENT_MAX, Math.max(SPLIT_RAIL_PERCENT_MIN, Math.round(raw)))
    }
    const onMove = (moveEvent: PointerEvent) => {
      setDragPercent(compute(moveEvent.clientX))
    }
    const onUp = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      commitPercent(compute(upEvent.clientX))
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const nudgePercent = (delta: number) => {
    const base = dragPercent ?? configured
    const next = Math.min(SPLIT_RAIL_PERCENT_MAX, Math.max(SPLIT_RAIL_PERCENT_MIN, Math.round(base + delta)))
    commitPercent(next)
  }

  const mainPane = (
    <div
      data-workspace-main=""
      aria-label={mainAriaLabel}
      className={cn(
        'h-full min-h-0 min-w-0 p-2.5 pt-1 pb-3',
        mainOverflowVisible ? 'overflow-visible' : 'overflow-hidden',
        !collapsed && !listOnLeft && 'pr-2',
      )}
    >
      {main}
    </div>
  )
  const railPane = (
    <div
      data-workspace-rail=""
      {...railVisibility}
      className={cn('h-full min-h-0 min-w-0 overflow-hidden', reveal)}
    >
      {rail}
    </div>
  )

  const renderSplitHandle = () => (
    !collapsed && (
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('r20.split.dragHandle')}
        title={`${t('r20.split.dragHandle')} · ${t('r20.split.resetHint')}`}
        tabIndex={0}
        data-split-handle=""
        className="absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none hover:bg-[var(--accent-soft)] focus-visible:bg-[var(--accent-soft)] focus-visible:outline-none"
        style={listOnLeft
          ? { left: `calc(${effectivePercent}% - 4px)` }
          : { right: `calc(${effectivePercent}% - 4px)` }}
        onPointerDown={startDrag}
        onDoubleClick={() => commitPercent(DEFAULT_SPLIT_RAIL_PERCENT)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            nudgePercent(listOnLeft ? -1 : 1)
          } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            nudgePercent(listOnLeft ? 1 : -1)
          } else if (event.key === 'Home') {
            event.preventDefault()
            commitPercent(DEFAULT_SPLIT_RAIL_PERCENT)
          }
        }}
      />
    )
  )

  const renderTopBand = () => (
    hasTopBand && (
      <div
        className="grid shrink-0"
        style={{
          gridTemplateColumns: gridColumns,
        }}
      >
        <div
          style={{ gridColumn: listOnLeft ? 2 : 1, gridRow: 1 }}
          className={cn('min-w-0 p-2.5 pt-1 pb-1.5', !collapsed && !listOnLeft && 'pr-2')}
        >
          {topLeft}
        </div>

        <div
          style={{ gridColumn: listOnLeft ? 1 : 2, gridRow: 1 }}
          {...railVisibility}
          className={cn('min-w-0 overflow-hidden', reveal)}
        >
          <div className="h-full px-3 pt-1 pb-1.5">{topRight}</div>
        </div>
      </div>
    )
  )

  return (
    <div
      ref={rootRef}
      data-rail-position={railPosition}
      className={cn('relative flex h-full flex-col overflow-hidden bg-[var(--canvas)]', className)}
    >
      {renderTopBand()}

      {middleBand}

      <div
        className={cn(
          'grid min-h-0 flex-1',
          mainOverflowVisible ? 'overflow-visible' : 'overflow-hidden',
        )}
        style={{
          gridTemplateColumns: gridColumns,
        }}
      >
        {listOnLeft ? <>{railPane}{mainPane}</> : <>{mainPane}{railPane}</>}
      </div>

      {renderSplitHandle()}

      {collapsed && peekItems && peekItems.length > 0 && (
        <CollapsedPeekRail
          position={railPosition}
          items={peekItems}
          onOpen={onPeekOpen}
          onOpenInNewTab={onPeekOpenInNewTab}
        />
      )}
    </div>
  )
}
