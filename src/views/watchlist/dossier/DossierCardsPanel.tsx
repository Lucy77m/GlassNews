import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Image as ImageIcon } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { DossierEvidencePacket } from '@/contracts/dossier'
import type { PaperThemeId } from '@/settings/schema'
import { renderAllXhsCards, type RenderedXhsCard } from '@/lib/export-xhs-cards'
import { useI18n } from '@/i18n/useI18n'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { EditorialButton } from '@/components/common/EditorialButton'
import { DossierEmpty, DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { expectDossierOk, requireDossierBridge, useDossierAction } from './use-dossier-action'

interface DossierCardsPanelProps {
  packet: DossierEvidencePacket
  paperTheme: PaperThemeId
  onToast?: ToastFn
  onMaterials: () => void
}

export function DossierCardsPanel({ packet, paperTheme, onToast, onMaterials }: DossierCardsPanelProps) {
  const { t } = useI18n()
  const key = useMemo(() => ({ packet, paperTheme }), [packet, paperTheme])
  const [generated, setGenerated] = useState<{ key: typeof key; cards: RenderedXhsCard[] } | null>(null)
  const { run: render, busy: rendering, failure: renderFailure } = useDossierAction(key, t('dossier.cardRenderFailed'))
  const save = useDossierAction(key, t('dossier.exportFailed'))
  const cards = generated?.key === key ? generated.cards : []
  const hasContent = packet.items.length > 0

  const handleRender = useCallback(() => {
    if (!hasContent) return
    void render(async () => {
      const next = renderAllXhsCards(key.packet, key.paperTheme)
      if (!next.length || next.some((card) => card.total !== next.length)) throw new Error('Incomplete dossier cards')
      return next
    }, (next) => setGenerated({ key, cards: next }))
  }, [hasContent, key, render])
  useEffect(() => { handleRender() }, [handleRender])

  const handleDownloadSingle = (card: RenderedXhsCard) => {
    void save.run(async () => {
      const result = await saveGeneratedFile(card.filename, card.dataUrl)
      if (result === 'failed') throw new Error('Dossier single card not saved')
      return result === 'saved'
    }, (saved) => { if (saved) onToast?.(t('dossier.savedSuccess') + ' (' + card.filename + ')', 'success') })
  }
  const handleSaveAll = () => {
    if (cards.length === 0) return
    void save.run(async () => {
      const result = await requireDossierBridge().savePngCards({
        folderHint: packet.dossier.title + '-xhs-cards',
        cards: cards.map(({ filename, dataUrl }) => ({ filename, dataUrl })),
      })
      if (result.canceled) return null
      expectDossierOk(result)
      if (result.savedCount !== cards.length) throw new Error('Dossier cards not all saved')
      return result.savedCount
    }, (saved) => { if (saved) onToast?.(t('dossier.savedSuccess') + ' (' + saved + ')', 'success') })
  }

  if (!hasContent) return <DossierEmpty testId="dossier-empty-cards" action={<EditorialButton onClick={onMaterials}>{t('dossier.materialsTab')}</EditorialButton>}>
    {t('dossier.emptyCards')}
  </DossierEmpty>

  return (
    <div className="min-w-0 space-y-3" aria-busy={rendering || save.busy}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {cards.length > 0 && <div className="text-xs text-[var(--ink-muted)]">{cards.length} {t('dossier.cardCountLabel')}</div>}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <EditorialButton disabled={rendering || save.busy} icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={handleRender}>{t('dossier.renderCards')}</EditorialButton>
          <EditorialButton variant="primary" disabled={!cards.length || rendering || save.busy}
            icon={<Download className="h-3.5 w-3.5" />} onClick={handleSaveAll}>{t('dossier.saveAllCards')}</EditorialButton>
        </div>
      </div>
      {(rendering || save.busy) && <DossierProgress>{t('common.loading')}</DossierProgress>}
      {renderFailure && <DossierFailureNotice failure={renderFailure} />}
      {save.failure && <DossierFailureNotice failure={save.failure} />}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div key={card.index} className="min-w-0 overflow-hidden rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--surface-tint)]">
            <img src={card.dataUrl} alt={card.title} className="aspect-[3/4] w-full object-cover" />
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-[var(--ink-muted)]">
              <span className="min-w-0 flex-auto [overflow-wrap:anywhere]">{card.filename}</span>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span>{card.index}/{card.total}</span>
                <EditorialButton size="sm" variant="ghost" disabled={save.busy || rendering} onClick={() => handleDownloadSingle(card)}
                  title={t('dossier.downloadSingleCard')} aria-label={t('dossier.downloadSingleCard') + ' ' + card.filename}
                  icon={<Download className="h-3.5 w-3.5" />}>{t('dossier.downloadSingleCard')}</EditorialButton>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
