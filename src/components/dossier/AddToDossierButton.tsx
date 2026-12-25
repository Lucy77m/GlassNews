import { useEffect, useRef, useState } from 'react'
import { FolderPlus, Plus } from 'lucide-react'
import type { DossierItemKind, DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { showToast } from '@/lib/toast-store'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { usePopoverLayer } from '@/lib/use-popover-layer'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { cn } from '@/lib/utils'
import { EditorialButton } from '@/components/common/EditorialButton'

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

  usePopoverLayer({ open, root: rootRef, trigger: triggerRef, onClose: () => setOpen(false) })
  useEffect(() => {
    if (!open || !readerFlow) return
    const frame = window.requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true }))
    return () => window.cancelAnimationFrame(frame)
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
    <div ref={rootRef} className={cn('relative inline-flex', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('dossier.addToDossier')}
        data-r30-reader-dossier={readerFlow ? '' : undefined}
        data-testid="add-to-dossier-btn"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((prev) => !prev)
        }}
        title={t('dossier.addToDossier')}
        className={cn(
          'inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-muted)] hover:text-[var(--ink)]',
          compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1 text-xs',
        )}
      >
        <FolderPlus className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span>{t('dossier.addToDossier')}</span>}
      </button>

      {open && (
        <dialog
          open
          aria-label={t('dossier.addToDossier')}
          onKeyDown={onRovingKeyDown}
          onClick={(e) => e.stopPropagation()}
          className="gn-dossier-popover absolute right-0 left-auto m-0 top-full z-40 mt-1.5 w-64 rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--paper)] p-2 shadow-lg"
        >
          <div className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
            {t('dossier.addToDossier')}
          </div>
          {listFailed && (
            <button
              type="button"
              onClick={() => setAttempt((previous) => previous + 1)}
              className="mb-2 w-full rounded-[var(--radius-sm)] border border-[var(--rule)] px-2 py-1.5 text-left text-xs text-[var(--vermilion)] hover:bg-[var(--surface-tint)]"
            >
              {t('r30.editorial.dossierRetry')}
            </button>
          )}
          {!listFailed && dossiers.length > 0 && (
            <div role="menu" aria-label={t('dossier.title')} className="mb-2 max-h-40 space-y-1 overflow-y-auto">
              {dossiers.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void handleAddToExisting(d.id, d.title)}
                  className="flex w-full items-center justify-between rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-tint)]"
                >
                  <span className="truncate">{d.title}</span>
                  <span className="ml-2 shrink-0 text-xs text-[var(--ink-muted)]">
                    {d.itemCount}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1 border-t border-[var(--rule)] pt-2">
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
              className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1 text-xs text-[var(--ink)] focus:border-[var(--accent)]"
            />
            <EditorialButton variant="primary" disabled={busy} icon={<Plus size={14} />} onClick={() => void handleQuickCreate()}>
              {t('dossier.quickCreateAndAdd')}
            </EditorialButton>
          </div>
        </dialog>
      )}
    </div>
  )
}
