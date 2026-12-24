import {CloudCheck,Loader2,CloudOff,RotateCw,Tag,X,Plus,StickyNote} from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import {FilterChip} from '@/components/common/FilterChip'
import {useUnsavedDraft} from '@/lib/unsaved-drafts'
import {EditorialButton} from '@/components/common/EditorialButton'
import {AddToDossierButton} from '@/components/dossier/AddToDossierButton'
import {useState} from 'react'
import type {SavedArticleItem} from '@/contracts/workspace'
import { useI18n } from '@/i18n/useI18n'
export function SavedArticleMetaBar({
  item,
  onUpdateMeta,
  onRetryOffline,
  onToast,
}: {
  item: SavedArticleItem
  onUpdateMeta?: (url: string, patch: { tags?: string[]; note?: string }) => void
  onRetryOffline?: (item: SavedArticleItem) => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()

  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const note = useUnsavedDraft('saved-note:' + item.url, item.note ?? '')
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note) || note.dirty)

  const noteResetKey = `${item.url}\n${item.note ?? ''}`
  const [prevNoteResetKey, setPrevNoteResetKey] = useState(noteResetKey)
  if (prevNoteResetKey !== noteResetKey) {
    setPrevNoteResetKey(noteResetKey)
    setNoteOpen(Boolean(item.note) || note.dirty)
    setAddingTag(false)
    setTagDraft('')
  }

  const tags = item.tags ?? []

  const commitTag = () => {
    const clean = tagDraft.trim().replace(/^#+/, '').slice(0, 24)
    setTagDraft('')
    setAddingTag(false)
    if (!clean || tags.includes(clean)) return
    onUpdateMeta?.(item.url, { tags: [...tags, clean] })
    onToast?.(t('watchlist.tagAdded', { clean }), 'success')
  }

  const removeTag = (target: string) => {
    onUpdateMeta?.(item.url, { tags: tags.filter((t) => t !== target) })
  }

  const saveNote = () => {
    onUpdateMeta?.(item.url, { note: note.value })
    note.settle(note.value)
    onToast?.(note.value.trim() ? t('watchlist.savedFavoriteNotes') : t('watchlist.collectionNotesCleared'), 'success')
  }

  const renderNoteEditor = () => (
    noteOpen && onUpdateMeta && (
      <div className="mt-2 flex items-start gap-2">
        <textarea
          rows={2}
          value={note.value}
          onChange={(e) => note.set(e.target.value)}
          placeholder={t('watchlist.recordTheReasonsForBookmarking')}
          aria-label={t('watchlist.collectArticleNotes')}
          className="gn-watchlist-note-textarea flex-1"
        />
        <EditorialButton
          variant="secondary"
          size="sm"
          disabled={note.value.trim() === (item.note ?? '').trim()}
          onClick={saveNote}
        >{t('watchlist.saveNotes')}</EditorialButton>
      </div>
    )
  )

  const renderArticleTags = () => (
    <div className="flex flex-wrap items-center gap-1.5">
      {item.offlineStatus === 'ready' && (
        <span className="gn-offline-badge gn-offline-badge-ready" title={t('watchlist.whenOfflineYouCanOnly')}>
          <CloudCheck size={14} aria-hidden="true" />
          <span>{t('watchlist.localSnapshot')}</span>
        </span>
      )}
      {item.offlineStatus === 'saving' && (
        <span className="gn-offline-badge gn-offline-badge-saving">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          <span>{t('watchlist.cachingOffline')}</span>
        </span>
      )}
      {item.offlineStatus === 'failed' && (
        <button
          type="button"
          onClick={() => onRetryOffline?.(item)}
          className="gn-offline-badge gn-offline-badge-failed cursor-pointer"
          title={t('watchlist.clickRetryOfflineSnapshot')}
        >
          <CloudOff size={14} aria-hidden="true" />
          <span>{t('watchlist.failedOfflineTryAgain')}</span>
        </button>
      )}
      {(!item.offlineStatus || item.offlineStatus === 'none') && onRetryOffline && (
        <button
          type="button"
          onClick={() => onRetryOffline(item)}
          className="gn-offline-badge gn-offline-badge-idle cursor-pointer"
          title={t('watchlist.generateOfflineSnapshotImmediately')}
        >
          <RotateCw size={14} aria-hidden="true" />
          <span>{t('watchlist.cacheOffline')}</span>
        </button>
      )}

      <span className="gn-meta text-[var(--ink-subtle)]" aria-hidden="true">
        |
      </span>

      {tags.map((tag) => (
        <span key={tag} className="gn-saved-tag-chip">
          <Tag size={14} aria-hidden="true" />
          <span>{tag}</span>
          {onUpdateMeta && (
            <button
              type="button"
              aria-label={t('watchlist.removeTag', { tag })}
              onClick={() => removeTag(tag)}
              className="gn-saved-tag-remove"
            >
              <X size={14} />
            </button>
          )}
        </span>
      ))}

      {onUpdateMeta &&
        (addingTag ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              commitTag()
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="text"
              autoFocus
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onBlur={commitTag}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setAddingTag(false)
                  setTagDraft('')
                }
              }}
              placeholder={t('watchlist.enterTheLabelAndPress')}
              aria-label={t('watchlist.addFavoriteTag')}
              className="gn-saved-tag-input"
            />
          </form>
        ) : (
          <EditorialButton variant="ghost" icon={<Plus size={14} />} onClick={() => setAddingTag(true)}>{t('watchlist.label')}</EditorialButton>
        ))}
    </div>
  )

  return (
    <div className="gn-saved-meta-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {renderArticleTags()}

        <div className="flex items-center gap-1.5">
          <AddToDossierButton
            itemKind="saved"
            entityId={item.url}
            title={item.title}
            url={item.url}
            excerpt={item.excerpt}
            compact
          />
          {onUpdateMeta && (
            <FilterChip pressed={noteOpen} aria-expanded={noteOpen} onClick={() => setNoteOpen((prev) => !prev)}
              icon={<StickyNote size={14} aria-hidden="true" />}>
              {note.dirty ? t('r31.watchlist.unsaved') : item.note ? t('watchlist.remarksHaveBeenFilledIn') : t('watchlist.addNotes')}
            </FilterChip>
          )}
        </div>
      </div>

      {renderNoteEditor()}
    </div>
  )
}
