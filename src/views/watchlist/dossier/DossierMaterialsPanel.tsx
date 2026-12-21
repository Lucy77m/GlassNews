import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from 'lucide-react'
import type { DossierEvidencePacket } from '@/contracts/dossier'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { DossierEmpty } from './DossierFeedback'

interface DossierMaterialsPanelProps {
  packet: DossierEvidencePacket
  busy: boolean
  angleBusy: boolean
  angle: string
  note: string
  onAngle: (value: string) => void
  onNote: (value: string) => void
  onSaveAngle: () => void
  onAddNote: () => void
  onRemove: (id: string) => void
  onMove: (index: number, delta: -1 | 1) => void
}

export function DossierMaterialsPanel({
  packet, busy, angleBusy, angle, note, onAngle, onNote, onSaveAngle, onAddNote, onRemove, onMove,
}: DossierMaterialsPanelProps) {
  const { t } = useI18n()
  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0 space-y-1.5">
        <label className="block min-w-0">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">{t('dossier.angleNoteLabel')}</span>
          <textarea rows={2} value={angle} maxLength={2000} readOnly={angleBusy}
            onChange={(event) => onAngle(event.target.value)}
            onBlur={(event) => {
              if (!angleBusy && !event.relatedTarget?.closest('[data-dossier-save-angle]')) onSaveAngle()
            }}
            placeholder={t('dossier.angleNotePlaceholder')}
            className="w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-3 py-2 text-xs text-[var(--ink)]" />
        </label>
        <EditorialButton data-dossier-save-angle="" icon={<Save className="h-3.5 w-3.5" />}
          disabled={angleBusy || angle.trim() === packet.dossier.angleNote} onClick={onSaveAngle}>
          {t('dossier.saveAngle')}
        </EditorialButton>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <input type="text" value={note} maxLength={2000} readOnly={busy}
          onChange={(event) => onNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault()
              if (!busy && note.trim()) onAddNote()
            }
          }}
          aria-label={t('dossier.addNotePlaceholder')} placeholder={t('dossier.addNotePlaceholder')}
          className="min-w-0 flex-[1_1_12rem] rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-3 py-1.5 text-xs text-[var(--ink)]" />
        <EditorialButton icon={<Plus className="h-3.5 w-3.5" />}
          disabled={busy || !note.trim()} onClick={onAddNote}>{t('dossier.addNote')}</EditorialButton>
      </div>
      {packet.items.length === 0 ? <DossierEmpty testId="dossier-empty-materials">{t('dossier.noItems')}</DossierEmpty> : (
        <div className="space-y-2">
          {packet.items.map((item, index) => (
            <div key={item.id} className="min-w-0 rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-[1_1_10rem] [overflow-wrap:anywhere]">
                  <span className="mr-1.5 rounded bg-[var(--paper)] px-1.5 py-0.5 font-mono text-xs uppercase text-[var(--ink-muted)]">{item.itemKind}</span>
                  <span className="text-xs font-medium text-[var(--ink)]">{item.title}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <EditorialButton size="sm" variant="ghost" iconOnly disabled={busy || index === 0}
                    aria-label={t('dossier.moveUp')} title={t('dossier.moveUp')} icon={<ArrowUp className="h-3.5 w-3.5" />}
                    onClick={() => onMove(index, -1)} />
                  <EditorialButton size="sm" variant="ghost" iconOnly disabled={busy || index === packet.items.length - 1}
                    aria-label={t('dossier.moveDown')} title={t('dossier.moveDown')} icon={<ArrowDown className="h-3.5 w-3.5" />}
                    onClick={() => onMove(index, 1)} />
                  <EditorialButton size="sm" variant="ghost" iconOnly disabled={busy}
                    aria-label={t('dossier.removeItem')} title={t('dossier.removeItem')} icon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => onRemove(item.id)} />
                </div>
              </div>
              {item.excerpt && <p className="mt-1.5 line-clamp-2 text-xs text-[var(--ink-secondary)] [overflow-wrap:anywhere]">{item.excerpt}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
