import { useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import type { CitationFormat, DossierEvidencePacket } from '@/contracts/dossier'
import { buildCitationExport } from '@/lib/citation-export'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'

interface DossierCitationsPanelProps {
  packet: DossierEvidencePacket
  onToast?: (message: string) => void
}

const FORMATS: Array<{ id: CitationFormat; label: string }> = [
  { id: 'gbt7714', label: 'GB/T 7714-2015' },
  { id: 'apa7', label: 'APA 7' },
  { id: 'bibtex', label: 'BibTeX (.bib)' },
  { id: 'csl-json', label: 'CSL-JSON' },
  { id: 'ris', label: 'RIS (.ris)' },
]

export function DossierCitationsPanel({ packet, onToast }: DossierCitationsPanelProps) {
  const { t } = useI18n()
  const [format, setFormat] = useState<CitationFormat>('gbt7714')

  const exported = useMemo(() => buildCitationExport(packet, format), [packet, format])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exported.content)
      onToast?.(t('dossier.copiedSuccess'))
    } catch {
      const bridge = getDossierBridge()
      if (bridge) {
        await bridge.writeRichClipboard({ html: '', text: exported.content })
        onToast?.(t('dossier.copiedSuccess'))
      }
    }
  }

  const handleSave = async () => {
    const bridge = getDossierBridge()
    if (!bridge) return
    const ext = exported.extension.includes('.') ? exported.extension.split('.').pop() || 'txt' : exported.extension
    const res = await bridge.saveTextFile({
      title: t('dossier.saveCitation'),
      content: exported.content,
      suggestedFilename: exported.filename,
      filterName: format.toUpperCase(),
      extensions: [ext],
    })
    if (res.ok) onToast?.(t('dossier.savedSuccess'))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFormat(f.id)}
              className={cn(
                'rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors',
                format === f.id
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                  : 'border-[var(--hairline)] bg-[var(--paper-soft)] text-[var(--ink-secondary)] hover:text-[var(--ink)]',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <EditorialButton size="sm" onClick={() => void handleCopy()}>
            <Copy className="h-3.5 w-3.5" />
            <span>{t('dossier.copyCitation')}</span>
          </EditorialButton>
          <EditorialButton size="sm" variant="primary" onClick={() => void handleSave()}>
            <Download className="h-3.5 w-3.5" />
            <span>{t('dossier.saveCitation')}</span>
          </EditorialButton>
        </div>
      </div>

      <pre className="gn-dossier-code-preview max-h-[56vh] overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)]">
        {exported.content || '—'}
      </pre>
    </div>
  )
}
