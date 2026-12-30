import type { ReactNode } from 'react'
import type { SourceItem, TopicCategory } from '@/contracts/glassnews'
import { displaySourceName } from '@/lib/format'
import { sourceMark } from '@/lib/source-mark'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { SourceMark } from './SourceMark'

/** The line above a title: who reported it, its category in the category color, then quiet facts. */
export function TopicEyebrow({ source, category, named = false, children }: {
  source?: SourceItem
  category?: TopicCategory
  /** Reading pages name the source; topic pages carry several, so the mark alone is enough. */
  named?: boolean
  children?: ReactNode
}) {
  const own = category && category !== 'all' ? category : source?.category
  const shown = own ?? (source ? sourceMark(source.platform, source.sourceLabel).category : 'hot')
  return (
    <div className="gn-eyebrow" data-cat={shown}>
      {source && <SourceMark platform={source.platform} label={source.sourceLabel} category={shown} />}
      {named && source && <span>{displaySourceName(source)}</span>}
      <strong>{CATEGORY_LABELS[shown]}</strong>
      {children}
    </div>
  )
}
