import { useRef, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { ScrollToTopButton } from './ScrollToTopButton'

type RailColumnProps = {
  ariaLabel: string
  header?: ReactNode
  footer?: ReactNode
  children: ReactNode
  scrollRef?: RefObject<HTMLDivElement | null>
  bodyClassName?: string
  bodyStyle?: CSSProperties
  footerStyle?: CSSProperties
  className?: string
}

export function RailColumn({
  ariaLabel,
  header,
  footer,
  children,
  scrollRef,
  bodyClassName,
  bodyStyle,
  footerStyle,
  className,
}: RailColumnProps) {
  const internalRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = scrollRef ?? internalRef
  return (
    <aside
      aria-label={ariaLabel}
      className={cn(
        'flex h-full min-h-0 flex-col overflow-hidden bg-[var(--canvas)] px-3 pt-1 pb-3',
        className,
      )}
    >
      {header && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1 py-2">
          {header}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={bodyRef}
          style={bodyStyle}
          className={cn(
            'min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-8',
            bodyClassName,
          )}
        >
          {children}
        </div>
        <ScrollToTopButton scrollRef={bodyRef} />
      </div>

      {footer && (
        <div style={footerStyle} className="mt-1.5 shrink-0 border-t border-[var(--rule)] px-1 pt-2.5">
          {footer}
        </div>
      )}
    </aside>
  )
}
