import type { ReactNode } from 'react'
import type { SourceItem } from '@/contracts/glassnews'
import { resolveDistinctSummary } from '@/lib/editorial-display'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { SourceMark } from './SourceMark'

/** One report on a thin line. The whole row opens it; the hint on the right only shows on hover and focus. */
export function ReportRow({ source, onOpen, note, hint, aside }: {
  source: SourceItem
  onOpen?: () => void
  note?: string | false
  hint?: ReactNode
  /** A second action beside the row, such as opening the original page. */
  aside?: ReactNode
}) {
  const body = <>
    <SourceMark platform={source.platform} label={source.sourceLabel} category={source.category} />
    <strong className="gn-ui font-semibold text-[var(--ink)]">{source.title}</strong>
    <span className="gn-meta flex justify-between gap-3 text-[var(--ink-subtle)]">
      <span>{[displaySourceName(source), formatRelativeTimeZh(source.publishedAt), note].filter(Boolean).join(' · ')}</span>
      {hint && onOpen && <span className="gn-report-hint">{hint}</span>}
    </span>
    {resolveDistinctSummary(source.title, source.excerpt) && (
      <span className="gn-meta mt-1 line-clamp-2 text-[var(--ink-muted)]">{source.excerpt}</span>
    )}
  </>
  const row = onOpen
    ? <button type="button" className="gn-report-row" onClick={onOpen}>{body}</button>
    : <div className="gn-report-row">{body}</div>
  return aside ? <div className="gn-report-item">{row}{aside}</div> : row
}
