import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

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
}: SplitWorkspaceProps) {
  const hasTopBand = topLeft !== undefined || topRight !== undefined
  const listOnLeft = railPosition === 'left'
  const railColumn = collapsed ? '0px' : 'minmax(0, 35%)'
  const gridColumns = listOnLeft ? railColumn + ' minmax(0, 1fr)' : 'minmax(0, 1fr) ' + railColumn
  const railVisibility = {
    inert: collapsed,
    'aria-hidden': collapsed || undefined,
    'data-background-hidden': collapsed ? 'true' : undefined,
  } as const
  const reveal = collapsed ? 'invisible' : 'animate-rail-reveal'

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
        className={cn("h-full min-h-0 min-w-0 overflow-hidden", reveal)}
      >
        {rail}
      </div>
  )

  return (
    <div
      data-rail-position={railPosition}
      className={cn('flex h-full flex-col overflow-hidden bg-[var(--canvas)]', className)}
    >
      {hasTopBand && (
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
            className={cn("min-w-0 overflow-hidden", reveal)}
          >
            <div className="h-full px-3 pt-1 pb-1.5">{topRight}</div>
          </div>
        </div>
      )}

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
    </div>
  )
}
