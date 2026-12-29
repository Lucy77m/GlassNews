import { LibraryMatchLabel, MatchText } from '@/components/common/LibraryMatchText'
import type { CopilotCitation } from '@/contracts/r20'
import { useI18n } from '@/i18n/useI18n'

function EvidenceDate({ citation }: { citation: CopilotCitation }) {
  const { locale, t } = useI18n()
  const published = citation.timeBasis === 'source-published' && citation.publishedAt
  const stamp = published || citation.observedAt
  const date = stamp && Number.isFinite(Date.parse(stamp)) ? new Date(stamp).toLocaleDateString(locale) : ''
  if (published && date) return <>{t('r36.evidence.published', { date })}</>
  return <>{t('r34.framing.timeUnknown')}{date && <> · {t('r36.evidence.recorded', { date })}</>}</>
}

/** Use the persisted citation IDs as the links. No additional lookup or
 * regenerated snippets when opening an older question. */
export function LibraryEvidenceList({ citations, onOpen }: {
  citations: CopilotCitation[]
  onOpen: (citation: CopilotCitation) => void
}) {
  const { t } = useI18n()
  return (
    <div data-library-evidence="">
      <p className="gn-caption font-medium">{t('r36.evidence.count', { count: citations.length })}</p>
      <ol className="mt-1 divide-y divide-[var(--rule)]">
        {citations.map((item) => {
          const matches = item.libraryMatches ?? []
          return (
            <li key={item.id}>
              <button
                type="button"
                data-copilot-citation-kind={item.kind}
                data-library-kind={item.libraryKind}
                className="gn-library-citation"
                onClick={() => onOpen(item)}
              >
                <span className="gn-caption font-medium">
                  <span className="text-[var(--accent)]">[{item.id}]</span>{' '}
                  <MatchText text={item.title} matches={matches} />
                </span>
                <LibraryMatchLabel kind={item.libraryKind} matches={matches} />
                {item.excerpt && item.excerpt !== item.title && (
                  <span className="gn-caption text-[var(--ink-muted)]">
                    <MatchText text={item.excerpt} matches={matches} />
                  </span>
                )}
                <span className="gn-meta text-[var(--ink-muted)]">
                  {item.sourceLabel && item.libraryKind !== 'dossier' && item.libraryKind !== 'saved' && <>{item.sourceLabel} · </>}
                  <EvidenceDate citation={item} />
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
