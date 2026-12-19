import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useEffect, useState } from 'react'
import { Download, Image as ImageIcon } from 'lucide-react'
import type { DossierEvidencePacket } from '@/contracts/dossier'
import type { PaperThemeId } from '@/settings/schema'
import { renderAllXhsCards, type RenderedXhsCard } from '@/lib/export-xhs-cards'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'

interface DossierCardsPanelProps {
  packet: DossierEvidencePacket
  paperTheme: PaperThemeId
  onToast?: (message: string) => void
}

export function DossierCardsPanel({
  packet,
  paperTheme,
  onToast,
}: DossierCardsPanelProps) {
  const { t } = useI18n()
  const [cards, setCards] = useState<RenderedXhsCard[]>([])
  const [saving, setSaving] = useState(false)

  const handleRender = () => {
    const rendered = renderAllXhsCards(packet, paperTheme)
    setCards(rendered)
  }

  useEffect(() => {
    setCards(renderAllXhsCards(packet, paperTheme))
  }, [packet, paperTheme])

  const handleDownloadSingle = async (card: RenderedXhsCard) => {
    const result = await saveGeneratedFile(card.filename, card.dataUrl)
    if (result === 'canceled') return
    if (result === 'failed') return onToast?.(t('r21.export.failed'))
    onToast?.(`${t('dossier.savedSuccess')} (${card.filename})`)
  }

  const handleSaveAll = async () => {
    const bridge = getDossierBridge()
    if (!bridge || cards.length === 0 || saving) return
    setSaving(true)
    try {
      const res = await bridge.savePngCards({
        folderHint: `${packet.dossier.title}-xhs-cards`,
        cards: cards.map((c) => ({ filename: c.filename, dataUrl: c.dataUrl })),
      })
      if (res.ok) {
        onToast?.(`${t('dossier.savedSuccess')} (${res.savedCount ?? cards.length})`)
      } else if (!res.canceled && res.error) {
        onToast?.(res.error)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[var(--ink-muted)]">
          {cards.length} {t('dossier.cardCountLabel')}
        </div>
        <div className="flex items-center gap-1.5">
          <EditorialButton size="sm" onClick={handleRender}>
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{t('dossier.renderCards')}</span>
          </EditorialButton>
          <EditorialButton
            size="sm"
            variant="primary"
            onClick={() => void handleSaveAll()}
            disabled={cards.length === 0 || saving}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t('dossier.saveAllCards')}</span>
          </EditorialButton>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div
            key={card.index}
            className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)]"
          >
            <img
              src={card.dataUrl}
              alt={card.title}
              className="aspect-[3/4] w-full object-cover"
            />
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-[var(--ink-muted)]">
              <span className="truncate">{card.filename}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                <span>
                  {card.index}/{card.total}
                </span>
                <button
                  type="button"
                  onClick={() => handleDownloadSingle(card)}
                  title={t('dossier.downloadSingleCard')}
                  aria-label={`${t('dossier.downloadSingleCard')} ${card.filename}`}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper)] px-1.5 py-0.5 text-xs text-[var(--ink-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)]"
                >
                  <Download className="h-3 w-3" />
                  <span>{t('dossier.downloadSingleCard')}</span>
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
