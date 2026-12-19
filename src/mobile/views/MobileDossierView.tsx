import { useRequestScope } from '@/lib/use-request-scope'
import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardCheck,
  Copy,
  FileDown,
  FileText,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react'
import type { CitationExportOutput } from '@/lib/citation-export'
import type { CitationFormat, DossierItem, SelfCheckReport, TopicDossier } from '@/contracts/dossier'
import {
  buildMobileDossierMarkdown,
  buildMobileDossierPacket,
  deleteMobileDossier,
  exportMobileDossierCitations,
  getMobileDossier,
  removeMobileDossierItem,
  renderMobileDossierCards,
  reorderMobileDossierItems,
  runMobileDossierSelfCheck,
  updateMobileDossierItemNote,
} from '@/mobile/engine'
import { exportMobileTextFile } from '@/mobile/native/device-bridge'
import { shareRenderedCard } from '@/mobile/native/card-share'
import type { MobileRepository } from '@/mobile/storage'
import type { RenderedXhsCard } from '@/lib/export-xhs-cards'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import type { MobileTranslateFn } from './time-format'

const CITATION_FORMATS: CitationFormat[] = ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7']

interface MobileDossierViewProps {
  repo: MobileRepository | null
  dossierId: string
  t: MobileTranslateFn
  onDeleted: () => void
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  onShowToast: (message: string) => void
}

/**
 * Stage A4 W1 — cross-device dossier detail. Fixes binary PNG writes (no UTF8 encoding),
 * adds multi-page card preview/share, item reorder/remove/note edit, citation copy,
 * Markdown export and the shared confirmation sheet.
 */
export function MobileDossierView({
  repo,
  dossierId,
  t,
  onDeleted,
  onOpenReader,
  onShowToast,
}: MobileDossierViewProps) {
  const [dossier, setDossier] = useState<TopicDossier | null>(null)
  const [items, setItems] = useState<DossierItem[]>([])
  const [hasRisk, setHasRisk] = useState(false)
  const [selfCheck, setSelfCheck] = useState<SelfCheckReport | null>(null)
  const [citation, setCitation] = useState<CitationExportOutput | null>(null)
  const [cards, setCards] = useState<RenderedXhsCard[]>([])
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pendingItemDelete, setPendingItemDelete] = useState<DossierItem | null>(null)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState('')

  const requests = useRequestScope(dossierId, () => onShowToast(t('mobile.operationFailed')))
  const reload = useCallback(async () => {
    if (!repo) return
    const current = requests.begin()
    const [loaded, allItems, packet] = await Promise.all([
      getMobileDossier(repo, dossierId),
      repo.listDossierItems(),
      buildMobileDossierPacket(repo, dossierId),
    ])
    if (!current()) return
    setDossier(loaded)
    const rows = allItems
      .filter((row) => row.dossier_id === dossierId)
      .sort((a, b) => a.sort_order - b.sort_order)
    setItems(
      rows.map((row) => ({
        id: row.id,
        dossierId: row.dossier_id,
        itemKind: row.item_kind,
        entityId: row.entity_id,
        title: row.title,
        ...(row.url ? { url: row.url } : {}),
        excerpt: row.excerpt,
        userNote: row.user_note,
        sortOrder: row.sort_order,
        addedAt: row.added_at,
      })),
    )
    setHasRisk(packet?.hasUnverifiedOrDebunked ?? false)
  }, [repo, dossierId, requests])

  useEffect(() => {
    setBusy(false)
    void reload().catch(requests.fail)
  }, [reload, requests])

  const runSelfCheck = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const report = await runMobileDossierSelfCheck(repo, dossierId)
      if (!requests.active()) return
      setSelfCheck(report)
      onShowToast(t('mobile.a3.dossier.selfCheckOk'))
    } catch {
      requests.fail()
    } finally {
      requests.finish(setBusy)
    }
  }, [repo, dossierId, t, onShowToast, requests])

  const exportCitations = useCallback(
    async (format: CitationFormat) => {
      if (!repo) return
      setBusy(true)
      try {
        const output = await exportMobileDossierCitations(repo, dossierId, format)
        if (!requests.active()) return
        setCitation(output)
      } catch {
        requests.fail()
      } finally {
        requests.finish(setBusy)
      }
    },
    [repo, dossierId, requests],
  )

  const copyCitation = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const output = await exportMobileDossierCitations(repo, dossierId, 'gbt7714')
      if (!requests.active()) return
      if (!output) return
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(output.content)
        if (!requests.active()) return
      }
      onShowToast(t('mobile.a3.dossier.copiedCitation'))
    } catch {
      requests.fail()
    } finally {
      requests.finish(setBusy)
    }
  }, [repo, dossierId, t, onShowToast, requests])

  const exportMarkdown = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const markdown = await buildMobileDossierMarkdown(repo, dossierId)
      if (!requests.active()) return
      if (!markdown) return
      const outcome = await exportMobileTextFile({
        filename: `${dossier?.title || 'dossier'}.md`,
        content: markdown,
        mime: 'text/markdown',
      })
      if (!requests.active()) return
      if (outcome === 'failed') return requests.fail()
      onShowToast(t('mobile.a3.dossier.markdownExported'))
    } catch {
      requests.fail()
    } finally {
      requests.finish(setBusy)
    }
  }, [repo, dossierId, dossier, t, onShowToast, requests])

  const loadCards = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const rendered = await renderMobileDossierCards(repo, dossierId)
      if (!requests.active()) return
      if (rendered.length === 0) {
        onShowToast(t('mobile.a3.dossier.empty'))
        return
      }
      setCards(rendered)
    } catch {
      requests.fail()
    } finally {
      requests.finish(setBusy)
    }
  }, [repo, dossierId, t, onShowToast, requests])

  const shareCard = useCallback(
    async (card: RenderedXhsCard) => {
      setBusy(true)
      try {
        const ok = await shareRenderedCard(card, dossier?.title ?? 'GlassNews')
        if (!requests.active()) return
        onShowToast(ok ? t('mobile.a3.dossier.shareCard') : t('mobile.a3.comments.synthesisFailed'))
      } catch {
        requests.fail()
      } finally {
        requests.finish(setBusy)
      }
    },
    [dossier, t, onShowToast, requests],
  )

  const confirmDeleteDossier = useCallback(async () => {
    if (!repo) return
    setConfirmOpen(false)
    await deleteMobileDossier(repo, dossierId)
    if (!requests.active()) return
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mobile:dossiers-changed'))
    }
    onDeleted()
  }, [repo, dossierId, onDeleted, requests])

  const confirmRemoveItem = useCallback(async () => {
    if (!repo || !pendingItemDelete) return
    setPendingItemDelete(null)
    await removeMobileDossierItem(repo, dossierId, pendingItemDelete.id)
    if (!requests.active()) return
    await reload()
    if (!requests.active()) return
    onShowToast(t('mobile.a3.dossier.itemRemoved'))
  }, [repo, dossierId, pendingItemDelete, reload, t, onShowToast, requests])

  const moveItem = useCallback(
    async (item: DossierItem, delta: number) => {
      if (!repo) return
      const ordered = items.map((i) => i.id)
      const index = ordered.indexOf(item.id)
      const target = index + delta
      if (index < 0 || target < 0 || target >= ordered.length) return
      ;[ordered[index], ordered[target]] = [ordered[target], ordered[index]]
      await reorderMobileDossierItems(repo, dossierId, ordered)
      if (!requests.active()) return
      await reload()
    },
    [repo, dossierId, items, reload, requests],
  )

  const saveNote = useCallback(
    async (itemId: string) => {
      if (!repo) return
      await updateMobileDossierItemNote(repo, dossierId, itemId, noteDraft)
      if (!requests.active()) return
      setEditingNoteId(null)
      await reload()
    },
    [repo, dossierId, noteDraft, reload, requests],
  )

  if (!dossier) {
    return <p className="py-10 text-center text-sm text-[var(--muted)]">{t('mobile.a3.dossier.empty')}</p>
  }

  return (
    <div className="space-y-3 pb-6" data-testid="mobile-dossier-detail">
      <h2 className="gn-mobile-masthead-title text-lg font-semibold">{dossier.title}</h2>
      <p className="text-xs text-[var(--muted)]">
        {t('mobile.a3.dossier.items', { count: items.length })}
      </p>

      {hasRisk ? (
        <p className="flex items-start gap-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 py-2 text-xs font-medium">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('mobile.a3.dossier.riskBanner')}
        </p>
      ) : null}

      {renderDossierItems({ onFailure: requests.fail, items, editingNoteId, t, onOpenReader, moveItem, setEditingNoteId, setNoteDraft, setPendingItemDelete, noteDraft, saveNote })}

      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={() => void runSelfCheck()} className="gn-mobile-capsule gap-1.5">
          <ClipboardCheck className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.selfCheck')}
        </button>
        <button type="button" disabled={busy} onClick={() => void copyCitation()} className="gn-mobile-capsule gap-1.5">
          <Copy className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.copyCitation')}
        </button>
        <button type="button" disabled={busy} onClick={() => void exportMarkdown()} className="gn-mobile-capsule gap-1.5">
          <FileText className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.exportMarkdown')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void loadCards()}
          className="gn-mobile-capsule gap-1.5"
          data-testid="dossier-cards-preview"
        >
          <Share2 className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.cardsPreview')}
        </button>
        <button type="button" disabled={busy} onClick={() => setConfirmOpen(true)} className="gn-mobile-capsule gap-1.5">
          <Trash2 className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.delete')}
        </button>
      </div>

      <div className="gn-mobile-no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {CITATION_FORMATS.map((format) => (
          <button
            key={format}
            type="button"
            disabled={busy}
            onClick={() => void exportCitations(format)}
            className="gn-mobile-capsule shrink-0 gap-1.5 text-xs uppercase"
          >
            <FileDown className="h-3.5 w-3.5" />
            {format}
          </button>
        ))}
      </div>

      {cards.length > 0 ? (
        <div className="grid grid-cols-2 gap-2" data-testid="dossier-cards-grid">
          {cards.map((card) => (
            <div key={card.filename} className="gn-mobile-card space-y-1.5 p-2">
              <img
                src={card.dataUrl}
                alt={t('mobile.a3.dossier.sharePage', { index: card.index, total: card.total })}
                className="w-full rounded-md border border-[var(--rule)] object-contain"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void shareCard(card)}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] px-2 text-xs font-medium text-[var(--ink)]"
              >
                {t('mobile.a3.dossier.sharePage', { index: card.index, total: card.total })}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {selfCheck ? (
        <div className="gn-mobile-card p-3 text-xs">
          <p className="mb-1 font-semibold">
            {t('mobile.a3.dossier.selfCheck')} · {selfCheck.passed ? '✓' : `⚠ ${selfCheck.issueCount}`}
          </p>
          {selfCheck.issues.length > 0 ? (
            <ul className="list-inside list-disc space-y-1">
              {selfCheck.issues.map((issue) => (
                <li key={issue.id}>
                  [{issue.severity}] {issue.message}
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('mobile.a3.dossier.selfCheckOk')}</p>
          )}
        </div>
      ) : null}

      {citation ? (
        <div className="gn-mobile-card p-3 text-xs">
          <p className="mb-1 font-semibold">
            {t('mobile.a3.dossier.export')} · {citation.format}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all">{citation.content}</pre>
        </div>
      ) : null}

      <MobileConfirmSheet
        open={confirmOpen}
        title={t('mobile.a3.dossier.deleteTitle')}
        message={t('mobile.a3.dossier.deleteConfirm')}
        danger
        t={t}
        onConfirm={() => void confirmDeleteDossier().catch(requests.fail)}
        onCancel={() => setConfirmOpen(false)}
      />
      <MobileConfirmSheet
        open={pendingItemDelete !== null}
        title={t('mobile.a3.dossier.removeItem')}
        message={t('mobile.a3.dossier.deleteItemConfirm')}
        danger
        t={t}
        onConfirm={() => void confirmRemoveItem().catch(requests.fail)}
        onCancel={() => setPendingItemDelete(null)}
      />
    </div>
  )
}

function renderDossierItems({
  onFailure,
  items,
  editingNoteId,
  t,
  onOpenReader,
  moveItem,
  setEditingNoteId,
  setNoteDraft,
  setPendingItemDelete,
  noteDraft,
  saveNote,
}: {
  onFailure: () => void
  items: DossierItem[]
  editingNoteId: string | null
  t: MobileTranslateFn
  onOpenReader: (url: string, title: string, topicId?: string | null) => void
  moveItem: (item: DossierItem, delta: number) => Promise<void>
  setEditingNoteId: React.Dispatch<React.SetStateAction<string | null>>
  setNoteDraft: React.Dispatch<React.SetStateAction<string>>
  setPendingItemDelete: React.Dispatch<React.SetStateAction<DossierItem | null>>
  noteDraft: string
  saveNote: (itemId: string) => Promise<void>
}) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id} className="gn-mobile-card space-y-2 p-3" data-testid={`dossier-item-${item.id}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{item.title}</p>
              {item.excerpt ? (
                <p className="mt-1 line-clamp-3 text-xs text-[var(--muted)]">{item.excerpt}</p>
              ) : null}
              {item.userNote && editingNoteId !== item.id ? (
                <p className="mt-1 text-xs italic">
                  {t('mobile.a3.dossier.note')}: {item.userNote}
                </p>
              ) : null}
              {item.url ? (
                <button
                  type="button"
                  onClick={() => onOpenReader(item.url!, item.title || item.entityId)}
                  className="gn-mobile-touch mt-1 inline-block text-xs underline"
                >
                  {t('mobile.a3.diff.viewSource')}
                </button>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => void moveItem(item, -1).catch(onFailure)}
                aria-label={t('mobile.a3.dossier.moveUp')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void moveItem(item, 1).catch(onFailure)}
                aria-label={t('mobile.a3.dossier.moveDown')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingNoteId(item.id)
                  setNoteDraft(item.userNote ?? '')
                }}
                aria-label={t('mobile.a3.dossier.editNote')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPendingItemDelete(item)}
                aria-label={t('mobile.a3.dossier.removeItem')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {editingNoteId === item.id ? (
            <div className="flex gap-2">
              <input
                type="text"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder={t('mobile.a3.dossier.note')}
                className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs"
                data-testid="dossier-note-input"
              />
              <button
                type="button"
                onClick={() => void saveNote(item.id).catch(onFailure)}
                className="gn-mobile-touch rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)]"
                data-testid="dossier-note-save"
              >
                {t('mobile.a3.dossier.saveNote')}
              </button>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
