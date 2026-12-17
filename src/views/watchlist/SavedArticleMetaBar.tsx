import {CloudCheck,Loader2,CloudOff,RotateCw,Tag,X,Plus,StickyNote} from 'lucide-react'
import {cn} from '@/lib/utils'
import {EditorialButton} from '@/components/common/EditorialButton'
import {AddToDossierButton} from '@/components/dossier/AddToDossierButton'
import {useState,useEffect} from 'react'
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
  onToast?: (message: string) => void
}) {
  const { t } = useI18n()
  
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note))
  const [noteDraft, setNoteDraft] = useState(item.note ?? '')

  const noteResetKey = `${item.url}\n${item.note ?? ''}`
  const [prevNoteResetKey, setPrevNoteResetKey] = useState(noteResetKey)
  if (prevNoteResetKey !== noteResetKey) {
    setPrevNoteResetKey(noteResetKey)
    setNoteDraft(item.note ?? '')
    setNoteOpen(Boolean(item.note))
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
    onToast?.(t('watchlist.tagAdded', { clean }))
  }

  const removeTag = (target: string) => {
    onUpdateMeta?.(item.url, { tags: tags.filter((t) => t !== target) })
  }

  const saveNote = () => {
    onUpdateMeta?.(item.url, { note: noteDraft })
    onToast?.(noteDraft.trim() ? t('watchlist.savedFavoriteNotes') : t('watchlist.collectionNotesCleared'))
  }

  return (
    <div className="gn-saved-meta-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.offlineStatus === 'ready' && (
            <span className="gn-offline-badge gn-offline-badge-ready" title={t('watchlist.whenOfflineYouCanOnly')}>
              <CloudCheck size={12} aria-hidden="true" />
              <span>{t('watchlist.localSnapshot')}</span>
            </span>
          )}
          {item.offlineStatus === 'saving' && (
            <span className="gn-offline-badge gn-offline-badge-saving">
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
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
              <CloudOff size={12} aria-hidden="true" />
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
              <RotateCw size={12} aria-hidden="true" />
              <span>{t('watchlist.cacheOffline')}</span>
            </button>
          )}

          <span className="gn-meta text-[var(--ink-subtle)]" aria-hidden="true">
            |
          </span>

          {tags.map((tag) => (
            <span key={tag} className="gn-saved-tag-chip">
              <Tag size={11} aria-hidden="true" />
              <span>{tag}</span>
              {onUpdateMeta && (
                <button
                  type="button"
                  aria-label={t('watchlist.removeTag', { tag })}
                  onClick={() => removeTag(tag)}
                  className="gn-saved-tag-remove"
                >
                  <X size={11} />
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
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="gn-filter-pill"
              >
                <Plus size={12} aria-hidden="true" />
                <span>{t('watchlist.label')}</span>
              </button>
            ))}
        </div>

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
            <button
              type="button"
              aria-expanded={noteOpen}
              onClick={() => setNoteOpen((prev) => !prev)}
              className={cn('gn-filter-pill', noteOpen && 'gn-filter-pill-active')}
            >
              <StickyNote size={12} aria-hidden="true" />
              <span>{item.note ? t('watchlist.remarksHaveBeenFilledIn') : t('watchlist.addNotes')}</span>
            </button>
          )}
        </div>
      </div>

      {noteOpen && onUpdateMeta && (
        <div className="mt-2 flex items-start gap-2">
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={t('watchlist.recordTheReasonsForBookmarking')}
            aria-label={t('watchlist.collectArticleNotes')}
            className="gn-watchlist-note-textarea flex-1"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={noteDraft.trim() === (item.note ?? '').trim()}
            onClick={saveNote}
          >{t('watchlist.saveNotes')}</EditorialButton>
        </div>
      )}
    </div>
  )
}
