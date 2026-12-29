import type { Platform, TopicCategory } from '@/contracts/glassnews'
import { PLATFORM_META } from '@/lib/format'
import { sourceMark } from '@/lib/source-mark'

export function SourceMark({ platform, label, category, size = 'md' }: {
  platform: Platform
  label?: string
  category?: TopicCategory
  size?: 'sm' | 'md' | 'lg'
}) {
  const mark = sourceMark(platform, label, category, size === 'sm')
  return <span className="gn-source-mark" aria-hidden title={label || PLATFORM_META[platform].label}
    data-size={size} data-cat={mark.category}>{mark.text}</span>
}
