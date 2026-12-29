import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, History, MessageSquare } from 'lucide-react'
import { LibraryMatchLabel, MatchText } from '@/components/common/LibraryMatchText'
import { openCopilotDrawer } from '@/components/drawers/copilot-open'
import type { ContextRecallItem } from '@/contracts/r34'
import { useI18n } from '@/i18n/useI18n'
import { selectBodyFindTerm } from '@/lib/library-passage-jump'
import {
  requestOpenDossier,
  requestOpenHighlight,
  requestOpenLocalDoc,
} from '@/lib/watchlist-intent'
import { getR34Bridge } from '@/platform/r34-bridge'

const KIND_I18N = {
  highlight: 'r34.recall.kind.highlight',
  dossier: 'r34.recall.kind.dossier',
  local_doc: 'r34.recall.kind.local_doc',
} as const

export function ContextRecallStrip(props: Parameters<typeof RecallResults>[0]) {
  const key = JSON.stringify([props.topicId, props.articleUrl, props.headline, props.summary])
  return <RecallResults key={key} {...props} />
}

function RecallResults({
  topicId,
  articleUrl,
  headline,
  summary,
}: {
  topicId?: string
  articleUrl?: string
  headline: string
  summary?: string
}) {
  const { t } = useI18n()
  const [items, setItems] = useState<ContextRecallItem[]>([])
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let active = true
    const bridge = getR34Bridge()
    if (!bridge || !headline.trim()) return
    void bridge
      .queryContextRecall({
        ...(topicId ? { topicId } : {}),
        ...(articleUrl ? { articleUrl } : {}),
        headline,
        ...(summary ? { summary } : {}),
        limit: 6,
      })
      .then((res) => {
        if (active) setItems(res?.items ?? [])
      })
      .catch(() => {})
    return () => { active = false }
  }, [topicId, articleUrl, headline, summary])

  // Strictly 0 DOM footprint when there are no matching past memories
  if (items.length === 0) return null

  const openRecallItem = (item: ContextRecallItem) => {
    if (item.kind === 'local_doc' && item.localDocId) {
      requestOpenLocalDoc(item.localDocId, { findTerm: selectBodyFindTerm(item.libraryMatches) })
      return
    }
    if (item.kind === 'dossier' && item.dossierId) {
      requestOpenDossier(item.dossierId)
      return
    }
    if (item.kind === 'highlight' && item.highlightId) {
      requestOpenHighlight(item.highlightId, item.articleUrl)
    }
  }

  return (
    <section
      data-testid="context-recall-strip"
      aria-label={t('r34.recall.title', { count: items.length })}
      className="gn-recall-strip"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <EditorialButton
          type="button"
          data-testid="context-recall-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          variant="link" className="gn-caption inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--ink)] hover:text-[var(--accent)]"
        >
          {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <History size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
          <span className="truncate">{t('r34.recall.title', { count: items.length })}</span>
        </EditorialButton>

        <EditorialButton
          type="button"
          onClick={() =>
            openCopilotDrawer({
              scopeKind: 'library',
              query: items[0]?.matchedTerms[0] || headline.slice(0, 60),
            })
          }
          variant="link" className="gn-meta inline-flex shrink-0 items-center gap-1 text-[var(--accent)] hover:underline"
        >
          <MessageSquare size={14} aria-hidden />
          <span>{t('r34.recall.askCopilot')}</span>
        </EditorialButton>
      </div>

      {expanded && (
        <ul className="mt-2.5 divide-y divide-[var(--rule)] border-t border-[var(--rule)] pt-2">
          {items.map((item) => (
            <li key={item.id} className="py-2 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openRecallItem(item)}
                  className="min-w-0 flex-1 cursor-pointer text-left hover:text-[var(--accent)]"
                >
                  <div className="gn-meta flex flex-wrap items-center gap-1.5 text-[var(--ink-subtle)]">
                    <span className="gn-framing-chip gn-framing-chip-accent">{t(KIND_I18N[item.kind])}</span>
                    {item.libraryMatches?.length ? <LibraryMatchLabel matches={item.libraryMatches} /> : item.matchedTerms.slice(0, 2).map((term) => (
                      <span key={term} className="gn-framing-chip">{term}</span>
                    ))}
                  </div>
                  <p className="gn-caption mt-1 font-medium break-words text-[var(--ink)]">
                    <MatchText text={item.title} matches={item.libraryMatches ?? []} />
                  </p>
                  {item.snippet && item.snippet !== item.title && (
                    <p className="gn-library-snippet gn-meta mt-0.5 line-clamp-2">
                      <MatchText text={item.snippet} matches={item.libraryMatches ?? []} />
                    </p>
                  )}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
