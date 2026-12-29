import { SourceMark } from '@/components/common/SourceMark'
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
  return (
    <Badge data-platform-badge={platform} size={size} className={cn('gap-1.5', size === 'sm' && 'px-2', meta.badgeClass, className)}>
      <SourceMark platform={platform} label={label} size="sm" />
      <span>{label || meta.label}</span>
    </Badge>
  )
}
