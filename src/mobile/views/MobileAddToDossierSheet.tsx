import { MobileModalDialog } from './MobileModalDialog'
import { useCallback, useEffect, useState } from 'react'
import { FolderPlus, Plus, X } from 'lucide-react'
import type { DossierSummary } from '@/contracts/dossier'
import {
  addMobileDossierItem,
  createMobileDossier,
  listMobileDossiers,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import { cn } from '@/lib/utils'
import type { MobileTranslateFn } from './time-format'

export interface MobileAddToDossierSheetProps {
  repo: MobileRepository | null
  open: boolean
  item: {
    itemKind: 'topic' | 'saved' | 'highlight' | 'note'
    entityId: string
    title: string
    excerpt?: string
    url?: string
  } | null
  t: MobileTranslateFn
  onClose: () => void
  onAdded: () => void
  onShowToast: (msg: string) => void
}

/**
 * Stage A4 W1 — shared "Add to dossier" sheet: pick an existing dossier or create a
 * new one (replaces always-creating-new behavior). No glass hosts, touch targets >= 44px.
 */
export function MobileAddToDossierSheet({
  repo,
  open,
  item,
  t,
  onClose,
  onAdded,
  onShowToast,
}: MobileAddToDossierSheetProps) {
  const [dossiers, setDossiers] = useState<DossierSummary[]>([])
  const [newTitle, setNewTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repo) return
    setDossiers(await listMobileDossiers(repo))
  }, [repo])

  useEffect(() => {
    if (!open) return
    void reload()
  }, [open, reload])

  if (!open || !item) return null

  const addToExisting = async (dossierId: string) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      await addMobileDossierItem(repo, dossierId, {
        itemKind: item.itemKind,
        entityId: item.entityId,
        title: item.title,
        ...(item.excerpt ? { excerpt: item.excerpt } : {}),
        ...(item.url ? { url: item.url } : {}),
      })
      onShowToast(t('mobile.a3.dossier.added'))
      onAdded()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const createAndAdd = async () => {
    if (!repo || busy) return
    const title = newTitle.trim()
    if (!title) {
      onShowToast(t('mobile.a3.dossier.titleRequired'))
      return
    }
    setBusy(true)
    try {
      const created = await createMobileDossier(repo, { title })
      await addMobileDossierItem(repo, created.id, {
        itemKind: item.itemKind,
        entityId: item.entityId,
        title: item.title,
        ...(item.excerpt ? { excerpt: item.excerpt } : {}),
        ...(item.url ? { url: item.url } : {}),
      })
      setNewTitle('')
      onShowToast(t('mobile.a3.dossier.added'))
      onAdded()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <MobileModalDialog
      onDismiss={() => { if (!busy) onClose() }}
      className="gn-mobile-dialog fixed inset-0 z-50 flex h-full w-full items-end justify-center bg-black/30 p-3 sm:items-center"
      aria-label={t('mobile.a3.dossier.addSheetTitle')}
      data-testid="mobile-add-dossier-sheet"
    >
      <div className="gn-mobile-card max-h-[80vh] w-full max-w-sm space-y-3 overflow-y-auto bg-[var(--sheet)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
            <FolderPlus className="h-4 w-4" />
            <span>{t('mobile.a3.dossier.addSheetTitle')}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('mobile.a3.common.close')}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="truncate text-xs text-[var(--muted)]">{item.title}</p>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-[var(--ink)]">
            {t('mobile.a3.dossier.chooseExisting')}
          </p>
          {dossiers.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">{t('mobile.a3.dossier.empty')}</p>
          ) : (
            <ul className="space-y-1.5">
              {dossiers.slice(0, 12).map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void addToExisting(d.id)}
                    className={cn(
                      'gn-mobile-touch flex w-full items-center justify-between rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 py-2 text-left text-xs text-[var(--ink)]',
                      'disabled:opacity-50',
                    )}
                    data-testid={`add-dossier-existing-${d.id}`}
                  >
                    <span className="truncate font-medium">{d.title}</span>
                    <span className="ml-2 shrink-0 text-[var(--muted)]">
                      {t('mobile.a3.dossier.items', { count: d.itemCount })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-1.5 border-t border-[var(--rule)] pt-3">
          <p className="text-xs font-medium text-[var(--ink)]">
            {t('mobile.a3.dossier.createNew')}
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t('mobile.a3.dossier.namePlaceholder')}
              aria-label={t('mobile.a3.dossier.namePlaceholder')}
              className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
              data-testid="add-dossier-new-input"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void createAndAdd()}
              className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
              data-testid="add-dossier-new-create"
            >
              <Plus className="h-4 w-4" />
              <span>{t('mobile.a3.dossier.new')}</span>
            </button>
          </div>
        </div>
      </div>
    </MobileModalDialog>
  )
}
