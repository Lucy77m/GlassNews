import {CloudCheck,Loader2,CloudOff,RotateCw,Tag,X,Plus,StickyNote} from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import {FilterChip} from '@/components/common/FilterChip'
import {useUnsavedDraft} from '@/lib/unsaved-drafts'
import {EditorialButton} from '@/components/common/EditorialButton'
import {useId, useState} from 'react'
import type {SavedArticleItem} from '@/contracts/workspace'
import { useI18n } from '@/i18n/useI18n'
import { useLayer } from '@/lib/layer-stack'
import { SAVED_NOTE_MAX, SAVED_TAG_MAX, SAVED_TAGS_MAX, type SaveSavedMeta } from '@/lib/saved-article-limits'

function OfflineBadge({ item, onRetry }: { item: SavedArticleItem; onRetry?: (item: SavedArticleItem) => void }) {
  const { t } = useI18n()
  return (
    <>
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
          onClick={() => onRetry?.(item)}
          className="gn-offline-badge gn-offline-badge-failed cursor-pointer"
          title={t('watchlist.clickRetryOfflineSnapshot')}
        >
          <CloudOff size={14} aria-hidden="true" />
          <span>{t('watchlist.failedOfflineTryAgain')}</span>
        </button>
      )}
      {(!item.offlineStatus || item.offlineStatus === 'none') && onRetry && (
        <button
          type="button"
          onClick={() => onRetry(item)}
          className="gn-offline-badge gn-offline-badge-idle cursor-pointer"
          title={t('watchlist.generateOfflineSnapshotImmediately')}
        >
          <RotateCw size={14} aria-hidden="true" />
          <span>{t('watchlist.cacheOffline')}</span>
        </button>
      )}
    </>
  )
}

type SaveMeta = (patch: { tags?: string[]; note?: string }, done?: string) => Promise<'saved' | 'failed' | 'read-only'>

function SavedTags({ item, editable, save }: { item: SavedArticleItem; editable: boolean; save: SaveMeta }) {
  const { t } = useI18n()
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  useLayer(addingTag, () => {
    setAddingTag(false)
    setTagDraft('')
  }, { kind: 'inline', covers: false })
  const tags = item.tags ?? []

  const cleanTag = tagDraft.trim().replace(/^#+/, '')
  const tagOver = cleanTag.length - SAVED_TAG_MAX
  const tagsFull = tags.length >= SAVED_TAGS_MAX
  const tagProblem = tagOver > 0 ? t('r43.saved.tagTooLong', { max: SAVED_TAG_MAX, over: tagOver })
    : cleanTag && tagsFull ? t('r43.saved.tagsFull', { max: SAVED_TAGS_MAX }) : ''

  const commitTag = () => {
    if (tagProblem) return
    setTagDraft('')
    setAddingTag(false)
    if (!cleanTag || tags.includes(cleanTag)) return
    void save({ tags: [...tags, cleanTag] }, t('watchlist.tagAdded', { clean: cleanTag })).then((result) => {
      // A failed write still shows the tag on the article. A refused one leaves nothing but this text.
      if (result !== 'read-only') return
      setTagDraft(cleanTag)
      setAddingTag(true)
    })
  }

  const removeTag = (target: string) => {
    void save({ tags: tags.filter((t) => t !== target) })
  }

  return (
    <>
      {tags.map((tag) => (
        <span key={tag} className="gn-saved-tag-chip">
          <Tag size={14} aria-hidden="true" />
          <span>{tag}</span>
          {editable && (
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

      {editable &&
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
              aria-invalid={Boolean(tagProblem) || undefined}
              placeholder={t('watchlist.enterTheLabelAndPress')}
              aria-label={t('watchlist.addFavoriteTag')}
              className="gn-saved-tag-input"
            />
            {tagProblem && <span role="status" className="gn-meta text-[var(--vermilion)]">{tagProblem}</span>}
          </form>
        ) : (
          <EditorialButton variant="ghost" icon={<Plus size={14} />}
            blockedReason={tagsFull ? t('r43.saved.tagsFull', { max: SAVED_TAGS_MAX }) : undefined} onClick={() => setAddingTag(true)}>{t('watchlist.label')}</EditorialButton>
        ))}
    </>
  )
}

export function SavedArticleMetaBar({
  item,
  onUpdateMeta,
  onRetryOffline,
  onToast,
}: {
  item: SavedArticleItem
  onUpdateMeta?: SaveSavedMeta
  onRetryOffline?: (item: SavedArticleItem) => void
  onToast?: ToastFn
}) {
  const { t } = useI18n()

  const note = useUnsavedDraft('saved-note:' + item.url, item.note ?? '')
  // Spaces around a note are not kept, so they do not count as a change either.
  const noteChanged = note.value.trim() !== (item.note ?? '').trim()
  const noteOver = note.value.trim().length - SAVED_NOTE_MAX
  const noteHintId = useId()
  const [noteSave, setNoteSave] = useState<{ url: string; state: 'saving' | 'failed' }>()
  const noteSaving = noteSave?.url === item.url && noteSave.state === 'saving'
  const noteFailed = noteSave?.url === item.url && noteSave.state === 'failed'
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note) || noteChanged)

  const noteResetKey = `${item.url}\n${item.note ?? ''}`
  const [prevNoteResetKey, setPrevNoteResetKey] = useState(noteResetKey)
  if (prevNoteResetKey !== noteResetKey) {
    setPrevNoteResetKey(noteResetKey)
    setNoteOpen(Boolean(item.note) || noteChanged)
  }

  /** Reports what really happened to the change. */
  const save: SaveMeta = async (patch, done) => {
    const result = await onUpdateMeta?.(item.url, patch) ?? 'saved'
    if (result === 'saved') { if (done) onToast?.(done, 'success') }
    else onToast?.(t(result === 'read-only' ? 'r43.saved.readOnly' : 'r43.saved.notWritten'), 'error')
    return result
  }

  const saveNote = async () => {
    const text = note.value
    const { url } = item
    setNoteSave({ url, state: 'saving' })
    const saved = await save({ note: text }, text.trim() ? t('watchlist.savedFavoriteNotes') : t('watchlist.collectionNotesCleared')) === 'saved'
    if (saved) note.settle(text)
    setNoteSave((current) => (current?.url === url ? saved ? undefined : { url, state: 'failed' } : current))
  }

  const renderNoteEditor = () => (
    noteOpen && onUpdateMeta && (
      <div className="mt-2">
      <div className="flex items-start gap-2">
        <textarea
          rows={2}
          value={note.value}
          onChange={(e) => note.set(e.target.value)}
          onBlur={() => { if (!noteChanged) note.set(item.note ?? '') }}
          aria-invalid={noteOver > 0 || undefined}
          aria-describedby={noteOver > 0 || noteFailed ? noteHintId : undefined}
          placeholder={t('watchlist.recordTheReasonsForBookmarking')}
          aria-label={t('watchlist.collectArticleNotes')}
          className="gn-watchlist-note-textarea flex-1"
        />
        <EditorialButton
          variant="secondary"
          size="sm"
          disabled={noteSaving || noteOver > 0 || (!noteChanged && !noteFailed)}
          onClick={() => void saveNote()}
        >{t('watchlist.saveNotes')}</EditorialButton>
      </div>
      {(noteOver > 0 || noteFailed) && (
        <p id={noteHintId} role="status" className="gn-meta mt-1 text-[var(--vermilion)]">
          {noteOver > 0 ? t('r43.saved.noteTooLong', { max: SAVED_NOTE_MAX, over: noteOver }) : t('r43.saved.noteKept')}
        </p>
      )}
      </div>
    )
  )

  return (
    <div className="gn-saved-meta-bar">
      <div className="flex flex-wrap items-center gap-2">
        <OfflineBadge item={item} onRetry={onRetryOffline} />
        <SavedTags key={noteResetKey} item={item} editable={Boolean(onUpdateMeta)} save={save} />
        {onUpdateMeta && (
          <FilterChip pressed={noteOpen} aria-expanded={noteOpen} onClick={() => setNoteOpen((prev) => !prev)}
            icon={<StickyNote size={14} aria-hidden="true" />}>
            {noteChanged || noteFailed ? t('r31.watchlist.unsaved') : item.note ? t('watchlist.remarksHaveBeenFilledIn') : t('watchlist.addNotes')}
          </FilterChip>
        )}
      </div>

      {renderNoteEditor()}
    </div>
  )
}
