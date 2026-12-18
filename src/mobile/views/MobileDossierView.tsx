import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ClipboardCheck, FileDown, Share2, Trash2 } from 'lucide-react'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import type { CitationExportOutput } from '@/lib/citation-export'
import type { CitationFormat, DossierItem, SelfCheckReport, TopicDossier } from '@/contracts/dossier'
import {
  buildMobileDossierPacket,
  deleteMobileDossier,
  exportMobileDossierCitations,
  getMobileDossier,
  renderMobileDossierCards,
  runMobileDossierSelfCheck,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

const CITATION_FORMATS: CitationFormat[] = ['csl-json', 'bibtex', 'ris', 'gbt7714', 'apa7']

interface MobileDossierViewProps {
  repo: MobileRepository | null
  dossierId: string
  t: MobileTranslateFn
  onDeleted: () => void
  onShowToast: (message: string) => void
}

/** Share a rendered 3:4 PNG card via FileProvider (native) or Web Share Level 2 (web). */
async function shareRenderedCard(dataUrl: string, filename: string, title: string): Promise<boolean> {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  try {
    const result = await Filesystem.writeFile({
      path: `exports/${filename}`,
      data: base64,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    })
    if (result.uri) {
      await Share.share({ title, files: [result.uri], dialogTitle: title })
      return true
    }
  } catch {
    // Fall through to Web Share Level 2
  }
  try {
    if (typeof fetch === 'function' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const resp = await fetch(dataUrl)
      if (!resp.ok) return false
      const blob = await resp.blob()
      const file = new File([blob], filename, { type: 'image/png' })
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] })
        return true
      }
    }
  } catch {
    // no-op
  }
  return false
}

/**
 * Stage A3 D3 — cross-device dossier detail: Zero-AI deterministic self-check,
 * academic citations (R17 time honest), 3:4 paper-themed card share via FileProvider,
 * and forced risk/debunk banners for unverified/debunked topics.
 */
export function MobileDossierView({ repo, dossierId, t, onDeleted, onShowToast }: MobileDossierViewProps) {
  const [dossier, setDossier] = useState<TopicDossier | null>(null)
  const [items, setItems] = useState<DossierItem[]>([])
  const [hasRisk, setHasRisk] = useState(false)
  const [selfCheck, setSelfCheck] = useState<SelfCheckReport | null>(null)
  const [citation, setCitation] = useState<CitationExportOutput | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repo) return
    const loaded = await getMobileDossier(repo, dossierId)
    setDossier(loaded)
    const allItems = await repo.listDossierItems()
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
    const packet = await buildMobileDossierPacket(repo, dossierId)
    setHasRisk(packet?.hasUnverifiedOrDebunked ?? false)
  }, [repo, dossierId])

  useEffect(() => {
    void reload()
  }, [reload])

  const runSelfCheck = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const report = await runMobileDossierSelfCheck(repo, dossierId)
      setSelfCheck(report)
      onShowToast(t('mobile.a3.dossier.selfCheckOk'))
    } finally {
      setBusy(false)
    }
  }, [repo, dossierId, t, onShowToast])

  const exportCitations = useCallback(
    async (format: CitationFormat) => {
      if (!repo) return
      setBusy(true)
      try {
        const output = await exportMobileDossierCitations(repo, dossierId, format)
        setCitation(output)
      } finally {
        setBusy(false)
      }
    },
    [repo, dossierId],
  )

  const shareCard = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const cards = await renderMobileDossierCards(repo, dossierId)
      if (cards.length === 0) {
        onShowToast(t('mobile.a3.dossier.empty'))
        return
      }
      const ok = await shareRenderedCard(cards[0].dataUrl, cards[0].filename, dossier?.title ?? 'GlassNews')
      onShowToast(ok ? t('mobile.a3.dossier.shareCard') : t('mobile.a3.comments.synthesisFailed'))
    } finally {
      setBusy(false)
    }
  }, [repo, dossierId, dossier, t, onShowToast])

  const remove = useCallback(async () => {
    if (!repo) return
    if (!window.confirm(t('mobile.a3.dossier.deleteConfirm'))) return
    await deleteMobileDossier(repo, dossierId)
    onDeleted()
  }, [repo, dossierId, t, onDeleted])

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

      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="gn-mobile-card p-3">
            <p className="text-sm font-medium">{item.title}</p>
            {item.excerpt ? (
              <p className="mt-1 line-clamp-3 text-xs text-[var(--muted)]">{item.excerpt}</p>
            ) : null}
            {item.userNote ? (
              <p className="mt-1 text-xs italic">
                {t('mobile.a3.dossier.note')}: {item.userNote}
              </p>
            ) : null}
            {item.url ? (
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer noopener"
                className="mt-1 inline-block text-xs underline"
              >
                {t('mobile.a3.diff.viewSource')}
              </a>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSelfCheck()}
          className="gn-mobile-capsule gap-1.5"
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.selfCheck')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void shareCard()}
          className="gn-mobile-capsule gap-1.5"
        >
          <Share2 className="h-3.5 w-3.5" />
          {t('mobile.a3.dossier.shareCard')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          className="gn-mobile-capsule gap-1.5"
        >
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
    </div>
  )
}
