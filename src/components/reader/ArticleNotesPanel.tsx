import { useState } from 'react'
import { ChevronDown, ChevronRight, Copy, Highlighter, Trash2 } from 'lucide-react'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { formatRelativeTimeZh } from '@/lib/format'
import { HIGHLIGHT_COLOR_LABELS } from '@/lib/highlight-anchor'
import { useI18n } from '@/i18n/useI18n'

const COLORS: HighlightColor[] = ['amber', 'pine', 'vermilion']

export interface ArticleNotesPanelProps {
  highlights: ArticleHighlight[]
  onJumpTo: (highlight: ArticleHighlight) => void
  onUpdate: (id: string, patch: { color?: HighlightColor; note?: string }) => void
  onCopyCitation: (highlight: ArticleHighlight) => void
  onDelete: (id: string) => void
}

export function ArticleNotesPanel({
  highlights,
  onJumpTo,
  onUpdate,
  onCopyCitation,
  onDelete,
}: ArticleNotesPanelProps) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(true)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState('')

  if (highlights.length === 0) return null

  const sorted = [...highlights].sort((a, b) =>
    a.blockIndex !== b.blockIndex
      ? a.blockIndex - b.blockIndex
      : a.startOffset - b.startOffset,
  )

  return (
    <section
      aria-label={t('common.excerptsAndNotesFromThis')}
      data-article-notes-panel=""
      className="mt-8 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-4 py-3.5"
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="inline-flex items-center gap-1.5 gn-caption font-semibold text-[var(--ink)]">
          <Highlighter size={14} aria-hidden className="text-[var(--amber)]" />{t('common.excerptsAndNotesFromThis2')}{highlights.length})
        </span>
        <span className="gn-meta inline-flex items-center gap-1 text-[var(--ink-subtle)]">
          {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          {expanded ? t('shell.collapse') : t('shell.expand')}
        </span>
      </button>

      {expanded && (
        <ul className="mt-3 divide-y divide-[var(--rule)]">
          {sorted.map((hl) => {
            const isEditing = editingId === hl.id
            return (
              <li key={hl.id} className="py-3 first:pt-1 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    className="gn-notes-quote text-left"
                    data-color={hl.color}
                    onClick={() => onJumpTo(hl)}
                    title={t('common.locateTheHighlightedPositionOf')}
                  >
                    {hl.quoteText}
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={t('common.changeTo', { color: HIGHLIGHT_COLOR_LABELS[color] })}
                        title={t('common.changeTo', { color: HIGHLIGHT_COLOR_LABELS[color] })}
                        aria-pressed={hl.color === color}
                        className="gn-highlight-swatch gn-highlight-swatch-sm"
                        data-color={color}
                        onClick={() => onUpdate(hl.id, { color })}
                      />
                    ))}
                    <button
                      type="button"
                      className="gn-reader-mini-btn"
                      aria-label={t('common.copyCitation')}
                      title={t('common.copyWithCitation')}
                      onClick={() => onCopyCitation(hl)}
                    >
                      <Copy size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="gn-reader-mini-btn text-[var(--vermilion)]"
                      aria-label={t('common.deleteExcerpt')}
                      title={t('common.deleteExcerpt')}
                      onClick={() => onDelete(hl.id)}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="mt-2 space-y-1.5">
                    <textarea
                      aria-label={t('common.editExcerptAnnotations')}
                      value={draftNote}
                      onChange={(event) => setDraftNote(event.target.value)}
                      rows={2}
                      maxLength={4000}
                      placeholder={t('common.enterComment')}
                      className="gn-reader-note-input"
                      autoFocus
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        className="gn-reader-mini-btn"
                        onClick={() => setEditingId(null)}
                      >{t('common.cancel')}</button>
                      <button
                        type="button"
                        className="gn-reader-mini-btn gn-reader-mini-btn-primary"
                        onClick={() => {
                          onUpdate(hl.id, { note: draftNote })
                          setEditingId(null)
                        }}
                      >{t('common.save')}</button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    {hl.note ? (
                      <p className="gn-caption text-[var(--ink-muted)]">{hl.note}</p>
                    ) : (
                      <span className="gn-meta text-[var(--ink-subtle)]">
                        {formatRelativeTimeZh(hl.updatedAt || hl.createdAt)}
                      </span>
                    )}
                    <button
                      type="button"
                      className="gn-meta shrink-0 text-[var(--accent)] hover:underline"
                      onClick={() => {
                        setEditingId(hl.id)
                        setDraftNote(hl.note)
                      }}
                    >
                      {hl.note ? t('common.editComments') : t('common.addComments')}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
