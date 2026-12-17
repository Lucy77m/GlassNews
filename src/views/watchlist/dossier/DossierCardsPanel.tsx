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
            <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)]">
              <span className="truncate">{card.filename}</span>
              <span>
                {card.index}/{card.total}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
