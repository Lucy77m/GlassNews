import { useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import type { CitationFormat, DossierEvidencePacket } from '@/contracts/dossier'
import { buildCitationExport } from '@/lib/citation-export'
import { useI18n } from '@/i18n/useI18n'
import { EditorialButton } from '@/components/common/EditorialButton'
import { cn } from '@/lib/utils'
import { DossierEmpty, DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { copyDossierText, expectDossierOk, requireDossierBridge, useDossierAction } from './use-dossier-action'

interface DossierCitationsPanelProps {
  packet: DossierEvidencePacket
  onToast?: ToastFn
  onMaterials: () => void
}

const FORMATS: Array<{ id: CitationFormat; label: string }> = [
  { id: 'gbt7714', label: 'GB/T 7714-2015' },
  { id: 'apa7', label: 'APA 7' },
  { id: 'bibtex', label: 'BibTeX (.bib)' },
  { id: 'csl-json', label: 'CSL-JSON' },
  { id: 'ris', label: 'RIS (.ris)' },
]

export function DossierCitationsPanel({ packet, onToast, onMaterials }: DossierCitationsPanelProps) {
  const { t } = useI18n()
  const [format, setFormat] = useState<CitationFormat>('gbt7714')
  const actions = useDossierAction(packet.dossier.id + '/' + format, t('dossier.exportFailed'))
  const exported = useMemo(() => packet.sources.length ? buildCitationExport(packet, format) : null, [packet, format])
  const handleCopy = () => {
    if (exported) void actions.run((current) => copyDossierText(exported.content, current), () => onToast?.(t('dossier.copiedSuccess'), 'success'))
  }
  const handleSave = () => {
    if (!exported) return
    void actions.run(async () => {
      const result = await requireDossierBridge().saveTextFile({
        title: t('dossier.saveCitation'),
        content: exported.content,
        suggestedFilename: exported.filename,
        filterName: format.toUpperCase(),
        extensions: [exported.extension.split('.').at(-1) || 'txt'],
      })
      if (result.canceled) return false
      expectDossierOk(result)
      return true
    }, (saved) => { if (saved) onToast?.(t('dossier.savedSuccess'), 'success') })
  }

  return (
    <div className="min-w-0 space-y-3" aria-busy={actions.busy}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {FORMATS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={id === format} disabled={actions.busy} onClick={() => setFormat(id)}
              className={cn(
                'max-w-full rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs transition-colors',
                format === id ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                  : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}>
              {label}
            </button>
          ))}
        </div>
        {exported && <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <EditorialButton disabled={actions.busy} icon={<Copy className="h-3.5 w-3.5" />} onClick={handleCopy}>{t('dossier.copyCitation')}</EditorialButton>
          <EditorialButton variant="primary" disabled={actions.busy} icon={<Download className="h-3.5 w-3.5" />} onClick={handleSave}>{t('dossier.saveCitation')}</EditorialButton>
        </div>}
      </div>
      {actions.busy && <DossierProgress>{t('common.loading')}</DossierProgress>}
      {actions.failure && <DossierFailureNotice failure={actions.failure} />}
      {exported ? <pre className="gn-dossier-code-preview max-h-[56vh] max-w-full overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-4 font-mono text-xs leading-relaxed text-[var(--ink)] [overflow-wrap:anywhere]">
        {exported.content}
      </pre> : <DossierEmpty testId="dossier-empty-citations" action={<EditorialButton onClick={onMaterials}>{t('dossier.materialsTab')}</EditorialButton>}>
        {t('dossier.emptyCitations')}
      </DossierEmpty>}
    </div>
  )
}
