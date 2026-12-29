import type { SourceItem } from '@/contracts/glassnews'
import { PLATFORM_META } from '@/lib/format'
import { cn } from '@/lib/utils'

type PlatformBadgeProps = {
  platform: SourceItem['platform']
  label?: string
  size?: 'sm' | 'md'
  className?: string
}

export function PlatformBadge({ platform, label, size = 'sm', className }: PlatformBadgeProps) {
  const meta = PLATFORM_META[platform]
  // The night vermilion alone measures 4.45:1 on the badge surface.
  const night = meta.dotVar === 'var(--vermilion)'
    ? 'color-mix(in srgb, var(--vermilion) 92%, var(--ink))'
    : meta.dotVar
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[var(--r-xs)] border font-medium whitespace-nowrap leading-none',
        size === 'sm' ? 'px-2 py-0.5 gn-meta' : 'px-2.5 py-1 gn-caption',
        meta.badgeClass,
        className,
      )}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: 'light-dark(' + meta.dotColor + ', ' + night + ')' }}
      />
      <span>{label || meta.label}</span>
    </span>
  )
}
