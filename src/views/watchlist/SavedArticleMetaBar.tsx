import {CloudCheck,Loader2,CloudOff,RotateCw,Tag,X,Plus,StickyNote} from 'lucide-react'
import {cn} from '@/lib/utils'
import {EditorialButton} from '@/components/common/EditorialButton'
import {useState,useEffect} from 'react'
import type {SavedArticleItem} from '@/contracts/workspace'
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
  const [addingTag, setAddingTag] = useState(false)
  const [tagDraft, setTagDraft] = useState('')
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note))
  const [noteDraft, setNoteDraft] = useState(item.note ?? '')

  useEffect(() => {
    setNoteDraft(item.note ?? '')
    setNoteOpen(Boolean(item.note))
    setAddingTag(false)
    setTagDraft('')
  }, [item.url, item.note])

  const tags = item.tags ?? []

  const commitTag = () => {
    const clean = tagDraft.trim().replace(/^#+/, '').slice(0, 24)
    setTagDraft('')
    setAddingTag(false)
    if (!clean || tags.includes(clean)) return
    onUpdateMeta?.(item.url, { tags: [...tags, clean] })
    onToast?.(`已添加标签 #${clean}`)
  }

  const removeTag = (target: string) => {
    onUpdateMeta?.(item.url, { tags: tags.filter((t) => t !== target) })
  }

  const saveNote = () => {
    onUpdateMeta?.(item.url, { note: noteDraft })
    onToast?.(noteDraft.trim() ? '已保存收藏备注' : '已清空收藏备注')
  }

  return (
    <div className="gn-saved-meta-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.offlineStatus === 'ready' && (
            <span className="gn-offline-badge gn-offline-badge-ready" title="离线时只能查看已缓存的正文和配图，部分内容可能未缓存">
              <CloudCheck size={12} aria-hidden="true" />
              <span>本地快照</span>
            </span>
          )}
          {item.offlineStatus === 'saving' && (
            <span className="gn-offline-badge gn-offline-badge-saving">
              <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              <span>正在离线缓存…</span>
            </span>
          )}
          {item.offlineStatus === 'failed' && (
            <button
              type="button"
              onClick={() => onRetryOffline?.(item)}
              className="gn-offline-badge gn-offline-badge-failed cursor-pointer"
              title="点击重试离线快照"
            >
              <CloudOff size={12} aria-hidden="true" />
              <span>离线失败 · 重试</span>
            </button>
          )}
          {(!item.offlineStatus || item.offlineStatus === 'none') && onRetryOffline && (
            <button
              type="button"
              onClick={() => onRetryOffline(item)}
              className="gn-offline-badge gn-offline-badge-idle cursor-pointer"
              title="立即生成离线快照"
            >
              <RotateCw size={12} aria-hidden="true" />
              <span>缓存离线</span>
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
                  aria-label={`移除标签 ${tag}`}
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
                  placeholder="输入标签后回车"
                  aria-label="新增收藏标签"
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
                <span>标签</span>
              </button>
            ))}
        </div>

        {onUpdateMeta && (
          <button
            type="button"
            aria-expanded={noteOpen}
            onClick={() => setNoteOpen((prev) => !prev)}
            className={cn('gn-filter-pill', noteOpen && 'gn-filter-pill-active')}
          >
            <StickyNote size={12} aria-hidden="true" />
            <span>{item.note ? '备注已填' : '添加备注'}</span>
          </button>
        )}
      </div>

      {noteOpen && onUpdateMeta && (
        <div className="mt-2 flex items-start gap-2">
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="记录收藏这篇文章的原因、要点或后续跟进…"
            aria-label="收藏文章备注"
            className="gn-watchlist-note-textarea flex-1"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={noteDraft.trim() === (item.note ?? '').trim()}
            onClick={saveNote}
          >
            保存备注
          </EditorialButton>
        </div>
      )}
    </div>
  )
}
