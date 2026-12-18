import { useEffect, useRef, useState } from 'react'
import { Check, Copy, MessageSquarePlus, Trash2, X } from 'lucide-react'
import type { ArticleHighlight, HighlightColor } from '@/contracts/r8'
import { HIGHLIGHT_CATEGORIES, type HighlightCategory } from '@/contracts/r23'
import type { I18nKey } from '@/i18n'
import { HIGHLIGHT_COLOR_LABELS } from '@/lib/highlight-anchor'
import { openCopilotDrawer } from '@/components/drawers/copilot-open'
import { useI18n } from '@/i18n/useI18n'

const COLORS: HighlightColor[] = ['amber', 'pine', 'vermilion']

const CATEGORY_LABEL_KEYS: Record<HighlightCategory, I18nKey> = {
  fact: 'r23.highlight.category.fact',
  insight: 'r23.highlight.category.insight',
  quote: 'r23.highlight.category.quote',
  verify: 'r23.highlight.category.verify',
}

export interface HighlightToolbarProps {
  top: number
  left: number
  quoteText: string
  existing?: ArticleHighlight | null
  onSelectColor: (color: HighlightColor, note?: string, category?: HighlightCategory) => void
  onSaveNote: (color: HighlightColor, note: string, category?: HighlightCategory) => void
  onSelectCategory?: (category: HighlightCategory) => void
  onCopyCitation: () => void
  onDelete?: (id: string) => void
  onClose: () => void
}

export function HighlightToolbar({
  top,
  left,
  quoteText,
  existing,
  onSelectColor,
  onSaveNote,
  onSelectCategory,
  onCopyCitation,
  onDelete,
  onClose,
}: HighlightToolbarProps) {
  const { t } = useI18n()
  const [noteOpen, setNoteOpen] = useState(Boolean(existing?.note))
  const [selectedColor, setSelectedColor] = useState<HighlightColor>(existing?.color ?? 'amber')
  const [selectedCategory, setSelectedCategory] = useState<HighlightCategory>(existing?.category ?? 'quote')
  const [noteDraft, setNoteDraft] = useState(existing?.note ?? '')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSelectedColor(existing?.color ?? 'amber')
    setSelectedCategory(existing?.category ?? 'quote')
    setNoteDraft(existing?.note ?? '')
    setNoteOpen(Boolean(existing?.note))
  }, [existing?.id, existing?.color, existing?.category, existing?.note])

  const applyCategory = (category: HighlightCategory) => {
    setSelectedCategory(category)
    if (existing && onSelectCategory) {
      onSelectCategory(category)
      return
    }
    if (!noteOpen) {
      onSelectColor(selectedColor, existing?.note, category)
    }
  }

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        onClose()
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label={t('common.wordHighlightingAndAnnotationTools')}
      data-highlight-toolbar=""
      className="gn-highlight-toolbar"
      style={{ top: `${Math.max(8, Math.round(top))}px`, left: `${Math.max(12, Math.round(left))}px` }}
      onMouseDown={(event) => {
        if ((event.target as HTMLElement).tagName !== 'TEXTAREA') {
          event.preventDefault()
        }
      }}
    >
      <div className="flex items-center gap-1">
        {COLORS.map((color) => {
          const active = selectedColor === color
          return (
            <button
              key={color}
              type="button"
              aria-label={t('common.highlightUsing', { color: HIGHLIGHT_COLOR_LABELS[color] })}
              title={t('common.highlight', { color: HIGHLIGHT_COLOR_LABELS[color] })}
              aria-pressed={active}
              data-highlight-color-btn={color}
              className="gn-highlight-swatch"
              data-color={color}
              onClick={() => {
                setSelectedColor(color)
                if (!noteOpen) {
                  onSelectColor(color, existing?.note, selectedCategory)
                }
              }}
            >
              {active && <Check size={11} aria-hidden />}
            </button>
          )
        })}

        <span className="mx-0.5 h-4 w-px bg-[var(--rule)]" aria-hidden />

        <button
          type="button"
          className="gn-reader-mini-btn"
          aria-pressed={noteOpen}
          title={t('common.addOrEditComments')}
          onClick={() => setNoteOpen((open) => !open)}
        >
          <MessageSquarePlus size={13} aria-hidden />
          <span>{t('common.annotation')}</span>
        </button>

        <button
          type="button"
          className="gn-reader-mini-btn"
          title={t('r20.copilot.askLocal')}
          onClick={() => {
            openCopilotDrawer({ query: quoteText, selectionText: quoteText, scopeKind: 'selection' })
            onClose()
          }}
        >
          <span>{t('r20.copilot.askLocal')}</span>
        </button>

        <button
          type="button"
          className="gn-reader-mini-btn"
          title={t('common.copyWithCitation')}
          onClick={onCopyCitation}
        >
          <Copy size={13} aria-hidden />
          <span>{t('common.citation')}</span>
        </button>

        {existing && onDelete && (
          <button
            type="button"
            className="gn-reader-mini-btn text-[var(--vermilion)]"
            aria-label={t('common.removeHighlights')}
            title={t('common.removeHighlights')}
            onClick={() => onDelete(existing.id)}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        )}

        <button
          type="button"
          className="gn-reader-mini-btn"
          aria-label={t('common.turnOffTheHighlightTool')}
          title={t('common.close')}
          onClick={onClose}
        >
          <X size={13} aria-hidden />
        </button>
      </div>

      <div
        className="mt-1.5 flex items-center gap-1 border-t border-[var(--rule)] pt-1.5"
        role="group"
        aria-label={t('r23.highlight.categoryAria')}
      >
        {HIGHLIGHT_CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={selectedCategory === category}
            className={`gn-reader-mini-btn${selectedCategory === category ? ' gn-reader-mini-btn-primary' : ''}`}
            onClick={() => applyCategory(category)}
          >
            <span>{t(CATEGORY_LABEL_KEYS[category])}</span>
          </button>
        ))}
      </div>

      {noteOpen && (
        <div className="mt-2 border-t border-[var(--rule)] pt-2">
          <p className="gn-meta mb-1.5 line-clamp-2 text-[var(--ink-subtle)]">
            “{quoteText}”
          </p>
          <textarea
            aria-label={t('common.excerptAnnotation')}
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder={t('common.writeYourCommentsOrExtended')}
            className="gn-reader-note-input"
            autoFocus
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault()
                onSaveNote(selectedColor, noteDraft, selectedCategory)
              }
            }}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="gn-meta text-[var(--ink-subtle)]">{t('common.ctrlEnterSave')}</span>
            <button
              type="button"
              className="gn-reader-mini-btn gn-reader-mini-btn-primary"
              onClick={() => onSaveNote(selectedColor, noteDraft, selectedCategory)}
            >{t('common.saveComments')}</button>
          </div>
        </div>
      )}
    </div>
  )
}
