import { useRef, useState, type MouseEvent } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { useI18n } from '@/i18n/useI18n'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { DossierPacketPane } from './DossierPacketPane'
import { DossierRail } from './DossierRail'
import { DossierCollapsedRailIntro, DossierNoSelection } from './DossierWorkspaceIntro'
import type { DossierSubTab } from './dossier-labels'
import { expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'
import { useDossierMaterialEdits, useDossierRecordWrites } from './use-dossier-edits'
import { useDossierWorkspaceFocus } from './use-dossier-workspace-focus'
import { useDossierWorkspaceLists } from './use-dossier-workspace-lists'

interface DossierWorkspaceProps {
  railLead?: import('react').ReactNode
  settings?: DesktopSettingsV1
  rightRailCollapsed?: boolean
  onToast?: ToastFn
}

function readFailure(phase: string, message: string, reload: () => Promise<void>) {
  return phase === 'error' ? { message, retry: () => void reload() } : undefined
}

export function DossierWorkspace({ railLead, settings, rightRailCollapsed = false, onToast }: DossierWorkspaceProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [subTab, setSubTab] = useState<DossierSubTab>('materials')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const { query, filter, selectedId, setQuery, setFilter, setSelectedId, list, details, reloadList, revealCreated } = useDossierWorkspaceLists()
  const packet = details.value
  const focus = useDossierWorkspaceFocus(creating, rightRailCollapsed, selectedId, packet, details.phase, list.phase)
  const record = useDossierRecordWrites(details, selectedId, reloadList, () => {
    focus.focusAfter.current = 'deleted'
    setSelectedId('')
  })
  const materials = useDossierMaterialEdits(details, selectedId, record)
  const create = useDossierAction(creating, t('dossier.createFailed'))

  const beginCreate = (event: MouseEvent<HTMLButtonElement>) => {
    focus.createOrigin.current = event.currentTarget
    focus.focusAfter.current = null
    if (creating) focus.createInputRef.current?.focus()
    else setCreating(true)
  }
  const closeCreate = () => {
    setCreating(false)
    setNewTitle('')
  }
  const cancelCreate = () => {
    focus.focusAfter.current = 'canceled'
    closeCreate()
  }
  const handleCreate = () => {
    const title = newTitle.trim()
    if (!title) return
    void create.run(
      async () => expectDossierValue(await requireDossierBridge().create({ title, targetPlatform: 'wechat' })),
      (created) => {
        focus.focusAfter.current = 'created'
        closeCreate()
        setSubTab('materials')
        revealCreated(created.id)
      },
    )
  }
  const select = (id: string) => {
    if (id !== selectedId) focus.focusAfter.current = null
    setSelectedId(id)
  }

  const form = creating ? {
    title: newTitle, busy: create.busy, failure: create.failure, inputRef: focus.createInputRef,
    onChange: (value: string) => { setNewTitle(value); create.clear() },
    onSubmit: handleCreate, onCancel: cancelCreate,
  } : null
  const listFailure = readFailure(list.phase, t('dossier.listFailed'), list.reload)
  const detailsFailure = readFailure(details.phase, t('dossier.detailsFailed'), details.reload)
  const showDetailsLoading = details.phase === 'loading' || record.update.busy || materials.angleSave.busy
  const showListLoading = !selectedId && list.phase === 'loading' && rightRailCollapsed
  const empty = !packet && !selectedId && list.phase === 'ready'
  return (
    <SplitWorkspace
      mainAriaLabel={t('dossier.title')}
      main={
        <div className="gn-sheet relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
          <div ref={scrollRef} className="h-full min-w-0 overflow-y-auto px-6 py-5" data-testid="dossier-workspace">
            {rightRailCollapsed && <DossierCollapsedRailIntro form={form} failure={listFailure} buttonRef={focus.mainCreateRef} onNew={beginCreate} />}
            {detailsFailure && <DossierFailureNotice failure={detailsFailure} retryRef={focus.detailsRetryRef} />}
            {(showDetailsLoading || showListLoading) && <DossierProgress>{t('common.loading')}</DossierProgress>}
            {empty && <DossierNoSelection pristine={!query.trim() && filter === 'all' && !list.value?.length && !form} collapsed={rightRailCollapsed} buttonRef={focus.mainCreateRef} onNew={beginCreate} />}
            {packet && <DossierPacketPane key={packet.dossier.id} packet={packet} headingRef={focus.headingRef}
              busy={showDetailsLoading} subTab={subTab} onTab={setSubTab} record={record} materials={materials}
              settings={settings} onToast={onToast} />}
          </div>
          <ScrollToTopButton scrollRef={scrollRef} resetKey={selectedId} />
        </div>
      }
      rail={<DossierRail lead={railLead} rows={list.value ?? []} phase={list.phase} failure={listFailure} selectedId={selectedId} query={query} filter={filter}
        createButtonRef={focus.railCreateRef} selectedButtonRef={focus.selectedButtonRef} createForm={rightRailCollapsed ? null : form}
        onBeginCreate={beginCreate} onQuery={setQuery} onFilter={setFilter} onSelect={select} />}
      collapsed={rightRailCollapsed}
    />
  )
}
