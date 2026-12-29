import { Badge } from './Badge'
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
    <Badge data-platform-badge={platform} size={size} className={cn('gap-1.5', size === 'sm' && 'px-2', meta.badgeClass, className)}>
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: 'light-dark(' + meta.dotColor + ', ' + night + ')' }}
      />
      <span>{label || meta.label}</span>
    </Badge>
  )
}
