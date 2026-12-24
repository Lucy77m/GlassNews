import { useEffect, useRef, useState } from 'react'
import { FolderPlus, Plus } from 'lucide-react'
import type { DossierItemKind, DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { showToast } from '@/lib/toast-store'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { cn } from '@/lib/utils'

export interface AddToDossierButtonProps {
  itemKind: DossierItemKind
  entityId: string
  title: string
  url?: string
  excerpt?: string
  compact?: boolean
  className?: string
  onAdded?: (dossierId: string) => void
  readerFlow?: boolean
}

export function AddToDossierButton({
  itemKind,
  entityId,
  title,
  url,
  excerpt = '',
  compact = false,
  className,
  onAdded,
  readerFlow = false,
}: AddToDossierButtonProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [dossiers, setDossiers] = useState<DossierSummary[]>([])
  const [listFailed, setListFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [newTitle, setNewTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  /** A dossier created by an attempt whose item write failed; retrying the same title fills it instead of making another. */
  const createdRef = useRef<{ requestedTitle: string; dossier: Pick<DossierSummary, 'id' | 'title'> } | null>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    void getDossierBridge()?.list({ limit: 30 }).then((rows) => {
      if (!alive) return
      setDossiers(rows)
      setListFailed(false)
    }).catch(() => {
      if (alive) setListFailed(true)
    })
    return () => { alive = false }
  }, [attempt, open])

  useEffect(() => {
    if (!open) return
    const focusFrame = readerFlow ? window.requestAnimationFrame(() =>
      rootRef.current?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true })) : undefined
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, readerFlow])

  const handleAddToExisting = async (dossierId: string, dossierTitle: string) => {
    const bridge = getDossierBridge()
    if (!bridge || busy) return
    setBusy(true)
    try {
      const added = await bridge.addItem(dossierId, {
        itemKind,
        entityId,
        title,
        url,
        excerpt,
      })
      if (!added) {
        showToast(t('r30.editorial.dossierFailed'), 'error')
        return
      }
      showToast(`${t('dossier.addedToDossier')}：${dossierTitle}`, 'success')
      onAdded?.(dossierId)
      setOpen(false)
    } catch {
      showToast(t('r30.editorial.dossierFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleQuickCreate = async () => {
    const bridge = getDossierBridge()
    if (!bridge || busy) return
    const cleanTitle = newTitle.trim() || title.slice(0, 48)
    setBusy(true)
    let created = createdRef.current?.requestedTitle === cleanTitle ? createdRef.current.dossier : null
    try {
      if (!created) {
        created = await bridge.create({ title: cleanTitle, targetPlatform: 'wechat' })
        createdRef.current = { requestedTitle: cleanTitle, dossier: created }
      }
      const added = await bridge.addItem(created.id, {
        itemKind,
        entityId,
        title,
        url,
        excerpt,
      })
      if (!added) {
        showToast(t('r30.editorial.dossierPartial'), 'error')
        return
      }
      createdRef.current = null
      showToast(`${t('dossier.addedToDossier')}：${created.title}`, 'success')
      onAdded?.(created.id)
      setNewTitle('')
      setOpen(false)
    } catch {
      showToast(t(created ? 'r30.editorial.dossierPartial' : 'r30.editorial.dossierFailed'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={rootRef} className={cn('relative inline-flex', className)}
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        triggerRef.current?.focus({ preventScroll: true })
      }}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t('dossier.addToDossier')}
        data-r30-reader-dossier={readerFlow ? '' : undefined}
        data-testid="add-to-dossier-btn"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((prev) => !prev)
        }}
        title={t('dossier.addToDossier')}
        className={cn(
          'gn-dossier-add-btn inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] text-[var(--ink-secondary)] transition-colors hover:border-[var(--ink-muted)] hover:text-[var(--ink)]',
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1 text-xs',
        )}
      >
        <FolderPlus className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span>{t('dossier.addToDossier')}</span>}
      </button>

      {open && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="gn-dossier-popover absolute right-0 top-full z-40 mt-1.5 w-64 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper)] p-2 shadow-lg"
        >
          <div className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
            {t('dossier.addToDossier')}
          </div>
          {listFailed && (
            <button
              type="button"
              onClick={() => setAttempt((previous) => previous + 1)}
              className="mb-2 w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] px-2 py-1.5 text-left text-xs text-[var(--vermilion)] hover:bg-[var(--paper-soft)]"
            >
              {t('r30.editorial.dossierRetry')}
            </button>
          )}
          {!listFailed && dossiers.length > 0 && (
            <div className="mb-2 max-h-40 space-y-1 overflow-y-auto">
              {dossiers.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAddToExisting(d.id, d.title)}
                  className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--paper-soft)]"
                >
                  <span className="truncate">{d.title}</span>
                  <span className="ml-2 shrink-0 text-xs text-[var(--ink-muted)]">
                    {d.itemCount}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1 border-t border-[var(--hairline)] pt-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleQuickCreate()
                }
              }}
              placeholder={t('dossier.createPrompt')}
              className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--accent)]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleQuickCreate()}
              className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent)] px-2 py-1 text-xs font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3 w-3" />
              <span>{t('dossier.quickCreateAndAdd')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
