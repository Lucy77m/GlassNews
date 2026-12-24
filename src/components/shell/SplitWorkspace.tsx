import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useSettings, updateSettings } from '@/settings/store'
import { DEFAULT_SPLIT_RAIL_PERCENT } from '@/settings/defaults'
import { CollapsedPeekRail, type CollapsedPeekItem } from './CollapsedPeekRail'
import { SplitRailHandle } from './SplitRailHandle'

type SplitWorkspaceProps = {
  collapsed: boolean
  railPosition?: 'left' | 'right'
  main: ReactNode
  /** null: this page has no side column right now, and the main column takes the whole width. */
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
  const { settings } = useSettings()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [dragPercent, setDragPercent] = useState<number | null>(null)
  const configured = settings.appearance.splitRailPercent ?? DEFAULT_SPLIT_RAIL_PERCENT
  const effectivePercent = dragPercent ?? configured
  const folded = collapsed || rail == null
  const layout = splitLayout(railPosition, folded, effectivePercent)
  const { listOnLeft, gridColumns, railVisibility, reveal } = layout
  const padMain = !folded && !listOnLeft

  const commitPercent = (pct: number) => {
    setDragPercent(null)
    if (!persistSplit) return
    updateSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, splitRailPercent: pct },
    }))
  }

  const mainPane = (
    <div
      data-workspace-main=""
      aria-label={mainAriaLabel}
      className={cn(
        'h-full min-h-0 min-w-0 p-2.5 pt-1 pb-3',
        mainOverflowVisible ? 'overflow-visible' : 'overflow-hidden',
        padMain && 'pr-2',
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

  return (
    <div
      ref={rootRef}
      data-rail-position={railPosition}
      className={cn('relative flex h-full flex-col overflow-hidden bg-[var(--canvas)]', className)}
    >
      <SplitTopBand topLeft={topLeft} topRight={topRight} padMain={padMain} layout={layout} />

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

      {!folded && <SplitRailHandle rootRef={rootRef} onLeft={listOnLeft} percent={effectivePercent}
        onDrag={setDragPercent} onCommit={commitPercent} />}

      {collapsed && rail != null && peekItems && peekItems.length > 0 && (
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

function splitLayout(railPosition: NonNullable<SplitWorkspaceProps['railPosition']>, collapsed: boolean, effectivePercent: number) {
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
  return { listOnLeft, gridColumns, railVisibility, reveal }
}

function SplitTopBand({ layout, topLeft, topRight, padMain }: Pick<SplitWorkspaceProps, 'topLeft' | 'topRight'> & {
  layout: ReturnType<typeof splitLayout>
  padMain: boolean
}) {
  const { listOnLeft, gridColumns, railVisibility, reveal } = layout
  if (topLeft === undefined && topRight === undefined) return null
  return (
    <div
      className="grid shrink-0"
      style={{
        gridTemplateColumns: gridColumns,
      }}
    >
      <div
        style={{ gridColumn: listOnLeft ? 2 : 1, gridRow: 1 }}
        className={cn('min-w-0 p-2.5 pt-1 pb-1.5', padMain && 'pr-2')}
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
}
