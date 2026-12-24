import { useId, useRef, type KeyboardEvent, type RefObject } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import type { DossierEvidencePacket } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { DossierCardsPanel } from './DossierCardsPanel'
import { DossierCheckPanel } from './DossierCheckPanel'
import { DossierCitationsPanel } from './DossierCitationsPanel'
import { DossierCreatorPanel } from './DossierCreatorPanel'
import { DossierFailureNotice } from './DossierFeedback'
import { DossierHeaderBar } from './DossierHeaderBar'
import { DossierMaterialsPanel } from './DossierMaterialsPanel'
import { DOSSIER_TABS, type DossierSubTab } from './dossier-labels'
import type { useDossierMaterialEdits, useDossierRecordWrites } from './use-dossier-edits'

interface PaneProps {
  packet: DossierEvidencePacket
  headingRef: RefObject<HTMLHeadingElement | null>
  busy: boolean
  subTab: DossierSubTab
  onTab: (id: DossierSubTab) => void
  record: ReturnType<typeof useDossierRecordWrites>
  materials: ReturnType<typeof useDossierMaterialEdits>
  settings?: DesktopSettingsV1
  onToast?: ToastFn
}

function nextTab(index: number, key: string) {
  switch (key) {
    case 'ArrowLeft': return (index - 1 + DOSSIER_TABS.length) % DOSSIER_TABS.length
    case 'ArrowRight': return (index + 1) % DOSSIER_TABS.length
    case 'Home': return 0
    case 'End': return DOSSIER_TABS.length - 1
    default: return -1
  }
}
function isTabNavEvent(event: KeyboardEvent<HTMLDivElement>) {
  return !event.nativeEvent.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
}

function TabContent({ subTab, packet, record, materials, settings, onToast, onMaterials }: Pick<PaneProps, 'subTab' | 'packet' | 'record' | 'materials' | 'settings' | 'onToast'> & { onMaterials: () => void }) {
  const platform = packet.dossier.targetPlatform
  switch (subTab) {
    case 'materials': return <>
      {materials.angleSave.failure && <div className="mb-3"><DossierFailureNotice failure={materials.angleSave.failure} /></div>}
      <DossierMaterialsPanel packet={packet} angle={materials.angle} note={materials.note} busy={record.update.busy}
        angleBusy={materials.angleSave.busy} onAngle={materials.setAngle} onNote={materials.setNote}
        onSaveAngle={materials.saveAngle} onAddNote={materials.addNote} onRemove={materials.removeItem} onMove={materials.moveItem} />
    </>
    case 'creator': return <DossierCreatorPanel packet={packet} platform={platform}
      onChangePlatform={(targetPlatform) => record.patchDossier({ targetPlatform })} platformBusy={record.update.busy}
      settings={settings} onToast={onToast} onMaterials={onMaterials} />
    case 'cards': return <DossierCardsPanel packet={packet} paperTheme={settings ? resolveEffectivePaperTheme(settings) : 'studio-white'}
      onToast={onToast} onMaterials={onMaterials} />
    case 'citations': return <DossierCitationsPanel packet={packet} onToast={onToast} onMaterials={onMaterials} />
    case 'check': return <DossierCheckPanel packet={packet} platform={platform} onSavedDraft={record.handleSavedDraft}
      onToast={onToast} onMaterials={onMaterials} />
  }
}

export function DossierPacketPane({ packet, headingRef, busy, subTab, onTab, record, materials, settings, onToast }: PaneProps) {
  const { t } = useI18n()
  const tabsId = useId()
  const tabRefs = useRef<Partial<Record<DossierSubTab, HTMLButtonElement | null>>>({})
  const chooseTab = (id: DossierSubTab) => { onTab(id); tabRefs.current[id]?.focus() }
  function onTabsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!isTabNavEvent(event)) return
    const next = nextTab(DOSSIER_TABS.findIndex(([id]) => id === subTab), event.key)
    if (next < 0) return
    event.preventDefault()
    event.stopPropagation()
    chooseTab(DOSSIER_TABS[next][0])
  }

  return (
    <div className="min-w-0" aria-busy={busy}>
      <DossierHeaderBar packet={packet} headingRef={headingRef} busy={record.update.busy}
        onStatus={(status) => record.patchDossier({ status })} onDelete={record.deleteSelected} onCancelDelete={record.update.clear} />
      {record.update.failure && <div className="mt-3"><DossierFailureNotice failure={record.update.failure} /></div>}
      <div role="tablist" aria-label={t('dossier.title')} onKeyDown={onTabsKeyDown} className="mt-4 flex min-w-0 flex-wrap gap-1.5 border-b border-[var(--hairline)] pb-3">
        {DOSSIER_TABS.map(([id, label]) => {
          const selected = subTab === id
          return <button key={id} type="button" id={tabsId + '-' + id} role="tab"
            ref={(element) => { tabRefs.current[id] = element }}
            aria-selected={selected} aria-controls={tabsId + '-panel'}
            title={t(label)} tabIndex={selected ? 0 : -1}
            data-testid={'dossier-subtab-' + id} onClick={() => onTab(id)}
            className={cn(
              'max-w-full rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-xs font-medium transition-colors',
              selected ? 'bg-[var(--ink)] text-[var(--paper)]' : 'text-[var(--ink-secondary)] hover:bg-[var(--paper-soft)] hover:text-[var(--ink)]',
            )}>
            <span data-dossier-tab-label className="whitespace-nowrap">{t(label)}</span>
          </button>
        })}
      </div>
      <section role="tabpanel" id={tabsId + '-panel'} aria-labelledby={tabsId + '-' + subTab} tabIndex={0} className="mt-4 min-w-0">
        <TabContent subTab={subTab} packet={packet} record={record} materials={materials}
          settings={settings} onToast={onToast} onMaterials={() => chooseTab('materials')} />
      </section>
    </div>
  )
}
