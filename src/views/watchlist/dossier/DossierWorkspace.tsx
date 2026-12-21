import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Plus } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { DossierStatus, DossierSummary, TopicDossier, UpdateDossierInput } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { DossierCardsPanel } from './DossierCardsPanel'
import { DossierCheckPanel } from './DossierCheckPanel'
import { DossierCitationsPanel } from './DossierCitationsPanel'
import { DossierCreatorPanel } from './DossierCreatorPanel'
import { DossierFailureNotice, DossierProgress } from './DossierFeedback'
import { DossierHeaderBar } from './DossierHeaderBar'
import { DossierMaterialsPanel } from './DossierMaterialsPanel'
import { DossierCreateForm, DossierRail } from './DossierRail'
import { expectDossierOk, expectDossierValue, requireDossierBridge, useDossierAction } from './use-dossier-action'
import { useDossierRead } from './use-dossier-read'

const TABS = [
  ['materials', 'dossier.materialsTab'],
  ['creator', 'dossier.creatorTab'],
  ['cards', 'dossier.cardsTab'],
  ['citations', 'dossier.citationsTab'],
  ['check', 'dossier.checkTab'],
] as const
type SubTab = (typeof TABS)[number][0]
type DraftInput = { dossierId: string; value: string } | null

interface DossierWorkspaceProps {
  settings?: DesktopSettingsV1
  rightRailCollapsed?: boolean
  onToast?: (message: string) => void
}

export function DossierWorkspace({ settings, rightRailCollapsed = false, onToast }: DossierWorkspaceProps) {
  const { t } = useI18n()
  const tabsId = useId()
  const scrollRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Partial<Record<SubTab, HTMLButtonElement | null>>>({})
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<DossierStatus | 'all'>('all')
  const [selectedId, setSelectedId] = useState('')
  const [subTab, setSubTab] = useState<SubTab>('materials')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [angleDraft, setAngleDraft] = useState<DraftInput>(null)
  const [noteDraft, setNoteDraft] = useState<DraftInput>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const detailsRetryRef = useRef<HTMLButtonElement>(null)
  const railCreateRef = useRef<HTMLButtonElement>(null)
  const mainCreateRef = useRef<HTMLButtonElement>(null)
  const createInputRef = useRef<HTMLInputElement>(null)
  const selectedButtonRef = useRef<HTMLButtonElement>(null)
  const createOrigin = useRef<HTMLButtonElement | null>(null)
  const focusAfter = useRef<'created' | 'deleted' | 'canceled' | null>(null)

  const search = query.trim()
  const readRows = useCallback(() => requireDossierBridge().list({ status: filter, query: search || undefined, limit: 100 }), [filter, search])
  const reconcileSelection = useCallback((rows: DossierSummary[]) => setSelectedId((previous) =>
    rows.some((row) => row.id === previous) ? previous : rows[0]?.id ?? '',
  ), [])
  const list = useDossierRead(JSON.stringify([filter, search]), readRows, reconcileSelection)
  const readPacket = useCallback(async () => {
    const next = expectDossierValue(await requireDossierBridge().getPacket(selectedId))
    if (next.dossier.id !== selectedId) throw new Error('Wrong dossier packet')
    return next
  }, [selectedId])
  const details = useDossierRead(selectedId, readPacket, undefined, Boolean(selectedId))
  const packet = details.value
  const create = useDossierAction(creating, t('dossier.createFailed'))
  const update = useDossierAction(selectedId, t('dossier.changeFailed'))
  const saveAngle = useDossierAction(selectedId, t('dossier.changeFailed'))
  const latestList = useRef({ reload: list.reload, filtered: false })
  useLayoutEffect(() => { latestList.current = { reload: list.reload, filtered: filter !== 'all' || Boolean(search) } }, [list.reload, filter, search])

  useLayoutEffect(() => {
    if (creating) createInputRef.current?.focus()
  }, [creating, rightRailCollapsed])
  useLayoutEffect(() => {
    if (focusAfter.current === null) return
    let target: HTMLElement | null = null
    if (focusAfter.current === 'canceled') {
      target = createOrigin.current?.isConnected && !createOrigin.current.closest('[inert]')
        ? createOrigin.current : rightRailCollapsed ? mainCreateRef.current : railCreateRef.current
    } else if (focusAfter.current === 'created') {
      target = headingRef.current
      if (!target && details.phase === 'error') target = detailsRetryRef.current
    } else if (list.phase !== 'loading') {
      target = rightRailCollapsed
        ? headingRef.current ?? mainCreateRef.current
        : selectedButtonRef.current ?? railCreateRef.current
    }
    if (!target) return
    focusAfter.current = null
    target.focus()
  }, [creating, rightRailCollapsed, selectedId, packet, details.phase, list.phase])

  const beginCreate = (event: MouseEvent<HTMLButtonElement>) => {
    createOrigin.current = event.currentTarget
    focusAfter.current = null
    if (creating) createInputRef.current?.focus()
    else setCreating(true)
  }
  const cancelCreate = () => {
    focusAfter.current = 'canceled'
    setCreating(false)
    setNewTitle('')
  }
  const handleCreate = () => {
    const title = newTitle.trim()
    if (!title) return
    void create.run(
      async () => expectDossierValue(await requireDossierBridge().create({ title, targetPlatform: 'wechat' })),
      (created) => {
        focusAfter.current = 'created'
        setCreating(false)
        setNewTitle('')
        setSubTab('materials')
        setSelectedId(created.id)
        if (!latestList.current.filtered) void latestList.current.reload()
        else { setQuery(''); setFilter('all') }
      },
    )
  }

  const refreshCurrent = () => {
    void latestList.current.reload()
    void details.reload()
  }
  const handleDelete = () => {
    const id = packet?.dossier.id
    if (!id) return
    void update.run(async () => expectDossierOk(await requireDossierBridge().delete(id)), () => {
      focusAfter.current = 'deleted'
      setSelectedId('')
      void latestList.current.reload()
    })
  }
  const patchDossier = (patch: UpdateDossierInput, action = update, committed?: () => void) => {
    const id = packet?.dossier.id
    if (!id) return
    void action.run(async () => expectDossierValue(await requireDossierBridge().update(id, patch)), (result) => {
      // Concurrent edits to different fields can legitimately return at different times.
      // Only project the fields that this confirmed write owned.
      details.apply((before) => {
        const dossier = { ...before.dossier }
        if (patch.status !== undefined) dossier.status = result.status
        if (patch.targetPlatform !== undefined) dossier.targetPlatform = result.targetPlatform
        if (patch.angleNote !== undefined) dossier.angleNote = result.angleNote
        return { ...before, dossier }
      })
      committed?.()
      refreshCurrent()
    })
  }

  const note = noteDraft?.dossierId === selectedId ? noteDraft.value : ''
  const angle = angleDraft?.dossierId === selectedId ? angleDraft.value : packet?.dossier.angleNote ?? ''
  const handleSaveAngle = () => {
    if (!packet || angle.trim() === packet.dossier.angleNote) return
    const id = packet.dossier.id
    patchDossier({ angleNote: angle }, saveAngle, () => setAngleDraft((previous) =>
      previous?.dossierId === id && previous.value === angle ? null : previous,
    ))
  }
  const handleAddNote = () => {
    const content = note.trim()
    if (!packet || !content) return
    const id = packet.dossier.id
    // Retrying the same submitted note keeps its identity for the store's existing dedup.
    const input = { itemKind: 'note' as const, entityId: 'note-' + crypto.randomUUID(), title: content.slice(0, 40), excerpt: content, userNote: content }
    void update.run(async () => expectDossierValue(await requireDossierBridge().addItem(id, input)), () => {
      setNoteDraft((previous) => previous?.dossierId === id && previous.value === note ? null : previous)
      refreshCurrent()
    })
  }
  const handleRemoveItem = (itemId: string) => {
    if (!packet) return
    const id = packet.dossier.id
    void update.run(async () => expectDossierOk(await requireDossierBridge().removeItem(id, itemId)), refreshCurrent)
  }
  const handleMoveItem = (index: number, delta: -1 | 1) => {
    if (!packet) return
    const id = packet.dossier.id
    const ids = packet.items.map((item) => item.id)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    const moved = ids[index]
    ids[index] = ids[target]
    ids[target] = moved
    void update.run(async () => expectDossierOk(await requireDossierBridge().reorderItems(id, ids)), () => { void details.reload() })
  }

  const handleSavedDraft = (saved: TopicDossier) => {
    if (!details.active() || saved.id !== selectedId) return
    details.apply((before) => before.dossier.id === saved.id
      ? { ...before, dossier: { ...before.dossier, draftMarkdown: saved.draftMarkdown } }
      : before)
    refreshCurrent()
  }
  const chooseSubTab = (id: SubTab) => { setSubTab(id); tabRefs.current[id]?.focus() }
  function onTabsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const index = TABS.findIndex(([id]) => id === subTab)
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const next = step ? (index + step + TABS.length) % TABS.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : -1
    if (next < 0) return
    event.preventDefault()
    event.stopPropagation()
    chooseSubTab(TABS[next][0])
  }

  const form = creating ? {
    title: newTitle, busy: create.busy, failure: create.failure, inputRef: createInputRef,
    onChange: (value: string) => { setNewTitle(value); create.clear() },
    onSubmit: handleCreate, onCancel: cancelCreate,
  } : null
  const listFailure = list.phase === 'error' ? { message: t('dossier.listFailed'), retry: () => void list.reload() } : undefined
  const detailsFailure = details.phase === 'error' ? { message: t('dossier.detailsFailed'), retry: () => void details.reload() } : undefined
  const showLoading = details.phase === 'loading' || update.busy || saveAngle.busy
  const notesBusy = update.busy
  const goToMaterials = () => chooseSubTab('materials')
  const paperTheme = settings ? resolveEffectivePaperTheme(settings) : 'studio-white'
  return (
    <SplitWorkspace
      mainAriaLabel={t('dossier.title')}
      main={
        <div className="relative flex h-full min-h-0 min-w-0 flex-col">
          <div ref={scrollRef} className="gn-dossier-main h-full min-w-0 overflow-y-auto px-6 py-5" data-testid="dossier-workspace">
            {rightRailCollapsed && (form ? <DossierCreateForm {...form} /> : (
              <div className="mb-3 flex flex-wrap gap-2">
                <EditorialButton ref={mainCreateRef} variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={beginCreate}>
                  {t('dossier.newDossier')}
                </EditorialButton>
              </div>
            ))}
            {rightRailCollapsed && listFailure && <DossierFailureNotice failure={listFailure} />}
            {detailsFailure && <DossierFailureNotice failure={detailsFailure} retryRef={detailsRetryRef} />}
            {showLoading && <DossierProgress>{t('common.loading')}</DossierProgress>}
            {!selectedId && list.phase === 'loading' && rightRailCollapsed && <DossierProgress>{t('common.loading')}</DossierProgress>}
            {!packet && !selectedId && list.phase === 'ready' && (
              <div className="flex min-h-[16rem] min-w-0 items-center justify-center text-center">
                <div className="w-full max-w-sm space-y-3">
                  <p className="text-sm text-[var(--ink-muted)]">{t('dossier.selectPrompt')}</p>
                  {!rightRailCollapsed && <EditorialButton ref={mainCreateRef} variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={beginCreate}>{t('dossier.newDossier')}</EditorialButton>}
                </div>
              </div>
            )}
            {packet && (
              <div key={packet.dossier.id} className="min-w-0" aria-busy={showLoading}>
                <DossierHeaderBar packet={packet} headingRef={headingRef} busy={notesBusy}
                  onStatus={(status) => patchDossier({ status })} onDelete={handleDelete} onCancelDelete={update.clear} />
                {update.failure && <div className="mt-3"><DossierFailureNotice failure={update.failure} /></div>}
                <div role="tablist" aria-label={t('dossier.title')} onKeyDown={onTabsKeyDown} className="mt-4 flex min-w-0 flex-wrap gap-1.5 border-b border-[var(--hairline)] pb-3">
                  {TABS.map(([id, label]) => (
                    <button
                      key={id} type="button" id={tabsId + '-' + id} role="tab"
                      ref={(element) => { tabRefs.current[id] = element }}
                      aria-selected={subTab === id} aria-controls={tabsId + '-panel'}
                      title={t(label)} tabIndex={subTab === id ? 0 : -1}
                      data-testid={'dossier-subtab-' + id} onClick={() => setSubTab(id)}
                      className={cn(
                        'max-w-full rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-xs font-medium transition-colors',
                        subTab === id ? 'bg-[var(--ink)] text-[var(--paper)]' : 'text-[var(--ink-secondary)] hover:bg-[var(--paper-soft)] hover:text-[var(--ink)]',
                      )}
                    >
                      <span data-dossier-tab-label className="whitespace-nowrap">{t(label)}</span>
                    </button>
                  ))}
                </div>
                <section role="tabpanel" id={tabsId + '-panel'} aria-labelledby={tabsId + '-' + subTab} tabIndex={0} className="mt-4 min-w-0">
                  {subTab === 'materials' && <>
                    {saveAngle.failure && <div className="mb-3"><DossierFailureNotice failure={saveAngle.failure} /></div>}
                    <DossierMaterialsPanel packet={packet} angle={angle} note={note} busy={notesBusy}
                      angleBusy={saveAngle.busy}
                      onAngle={(value) => { saveAngle.clear(); setAngleDraft({ dossierId: selectedId, value }) }}
                      onNote={(value) => { update.clear(); setNoteDraft({ dossierId: selectedId, value }) }}
                      onSaveAngle={handleSaveAngle} onAddNote={handleAddNote} onRemove={handleRemoveItem} onMove={handleMoveItem} />
                  </>}
                  {subTab === 'creator' && <DossierCreatorPanel packet={packet} platform={packet.dossier.targetPlatform}
                    onChangePlatform={(targetPlatform) => patchDossier({ targetPlatform })} platformBusy={notesBusy}
                    settings={settings} onToast={onToast} onMaterials={goToMaterials} />}
                  {subTab === 'cards' && <DossierCardsPanel packet={packet} paperTheme={paperTheme} onToast={onToast} onMaterials={goToMaterials} />}
                  {subTab === 'citations' && <DossierCitationsPanel packet={packet} onToast={onToast} onMaterials={goToMaterials} />}
                  {subTab === 'check' && <DossierCheckPanel packet={packet} platform={packet.dossier.targetPlatform}
                    onSavedDraft={handleSavedDraft} onToast={onToast} onMaterials={goToMaterials} />}
                </section>
              </div>
            )}
          </div>
          <ScrollToTopButton scrollRef={scrollRef} resetKey={selectedId} />
        </div>
      }
      rail={<DossierRail rows={list.value ?? []} phase={list.phase} failure={listFailure} selectedId={selectedId} query={query} filter={filter}
        createButtonRef={railCreateRef} selectedButtonRef={selectedButtonRef} createForm={!rightRailCollapsed ? form : null}
        onBeginCreate={beginCreate} onQuery={setQuery} onFilter={setFilter}
        onSelect={(id) => { if (id !== selectedId) focusAfter.current = null; setSelectedId(id) }} />}
      collapsed={rightRailCollapsed}
    />
  )
}
