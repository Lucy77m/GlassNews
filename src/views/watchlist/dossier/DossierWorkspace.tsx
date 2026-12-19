import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import type {
  DossierEvidencePacket,
  DossierPlatform,
  DossierStatus,
  DossierSummary,
} from '@/contracts/dossier'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { resolveEffectivePaperTheme } from '@/settings/apply'
import { useI18n } from '@/i18n/useI18n'
import { getDossierBridge } from '@/platform/dossier-bridge'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import { RailColumn } from '@/components/common/RailColumn'
import { EditorialButton } from '@/components/common/EditorialButton'
import { DossierCreatorPanel } from './DossierCreatorPanel'
import { DossierCardsPanel } from './DossierCardsPanel'
import { DossierCitationsPanel } from './DossierCitationsPanel'
import { DossierCheckPanel } from './DossierCheckPanel'
import { cn } from '@/lib/utils'

type DossierSubTab = 'materials' | 'creator' | 'cards' | 'citations' | 'check'

interface DossierWorkspaceProps {
  settings?: DesktopSettingsV1
  rightRailCollapsed?: boolean
  onToast?: (message: string) => void
}

const STATUSES: DossierStatus[] = ['inbox', 'researching', 'drafting', 'published']

export function DossierWorkspace({
  settings,
  rightRailCollapsed = false,
  onToast,
}: DossierWorkspaceProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [list, setList] = useState<DossierSummary[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [packet, setPacket] = useState<DossierEvidencePacket | null>(null)
  const [subTab, setSubTab] = useState<DossierSubTab>('materials')
  const [statusFilter, setStatusFilter] = useState<DossierStatus | 'all'>('all')
  const [query, setQuery] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [creating, setCreating] = useState(false)
  const [angleDraft, setAngleDraft] = useState('')
  const [noteInput, setNoteInput] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const refreshList = useCallback(async (preferredId?: string) => {
    const bridge = getDossierBridge()
    if (!bridge) return
    const rows = await bridge.list({
      status: statusFilter,
      query: query.trim() || undefined,
      limit: 100,
    })
    setList(rows)
    setSelectedId((prev) => {
      if (preferredId && rows.some((r) => r.id === preferredId)) return preferredId
      if (prev && rows.some((r) => r.id === prev)) return prev
      return rows[0]?.id ?? ''
    })
  }, [query, statusFilter])

  const refreshPacket = useCallback(async (dossierId: string) => {
    const bridge = getDossierBridge()
    if (!bridge || !dossierId) {
      setPacket(null)
      return
    }
    const next = await bridge.getPacket(dossierId)
    setPacket(next)
    setAngleDraft(next?.dossier.angleNote ?? '')
  }, [])

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  useEffect(() => {
    setConfirmDelete(false)
    if (selectedId) {
      void refreshPacket(selectedId)
    } else {
      setPacket(null)
    }
  }, [selectedId, refreshPacket])

  const handleCreate = async () => {
    const bridge = getDossierBridge()
    const title = newTitle.trim()
    if (!bridge || !title) return
    const created = await bridge.create({ title, targetPlatform: 'wechat' })
    setNewTitle('')
    setCreating(false)
    await refreshList(created.id)
    await refreshPacket(created.id)
  }

  const handleDelete = async () => {
    const bridge = getDossierBridge()
    if (!bridge || !selectedId) return
    await bridge.delete(selectedId)
    setConfirmDelete(false)
    setSelectedId('')
    await refreshList()
  }

  const handleUpdateMeta = async (patch: {
    status?: DossierStatus
    targetPlatform?: DossierPlatform
    angleNote?: string
  }) => {
    const bridge = getDossierBridge()
    if (!bridge || !packet) return
    await bridge.update(packet.dossier.id, patch)
    await Promise.all([refreshList(packet.dossier.id), refreshPacket(packet.dossier.id)])
  }

  const handleAddCustomNote = async () => {
    const bridge = getDossierBridge()
    const content = noteInput.trim()
    if (!bridge || !packet || !content) return
    await bridge.addItem(packet.dossier.id, {
      itemKind: 'note',
      entityId: `note-${Date.now()}`,
      title: content.slice(0, 40),
      excerpt: content,
      userNote: content,
    })
    setNoteInput('')
    await Promise.all([refreshList(packet.dossier.id), refreshPacket(packet.dossier.id)])
  }

  const handleRemoveItem = async (itemId: string) => {
    const bridge = getDossierBridge()
    if (!bridge || !packet) return
    await bridge.removeItem(packet.dossier.id, itemId)
    await Promise.all([refreshList(packet.dossier.id), refreshPacket(packet.dossier.id)])
  }

  const handleMoveItem = async (index: number, delta: -1 | 1) => {
    const bridge = getDossierBridge()
    if (!bridge || !packet) return
    const target = index + delta
    if (target < 0 || target >= packet.items.length) return
    const ids = packet.items.map((item) => item.id)
    const [moved] = ids.splice(index, 1)
    ids.splice(target, 0, moved)
    await bridge.reorderItems(packet.dossier.id, ids)
    await refreshPacket(packet.dossier.id)
  }

  const statusLabel = (s: DossierStatus) => {
    if (s === 'inbox') return t('dossier.statusInbox')
    if (s === 'researching') return t('dossier.statusResearching')
    if (s === 'drafting') return t('dossier.statusDrafting')
    return t('dossier.statusPublished')
  }

  const paperTheme = settings ? resolveEffectivePaperTheme(settings) : 'studio-white'

  const mainPane = !packet ? (
    <div className="flex h-full items-center justify-center p-8 text-center">
      <div className="max-w-sm space-y-3">
        <p className="text-sm text-[var(--ink-muted)]">{t('dossier.selectPrompt')}</p>
        <EditorialButton variant="primary" size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5" />
          <span>{t('dossier.newDossier')}</span>
        </EditorialButton>
      </div>
    </div>
  ) : (
    <div className="relative flex h-full min-h-0 flex-col">
    <div ref={scrollRef} className="gn-dossier-main h-full overflow-y-auto px-6 py-5" data-testid="dossier-workspace">
      {renderDossierMetadata({ packet, t, handleUpdateMeta, statusLabel, confirmDelete, handleDelete, setConfirmDelete })}

      {packet.hasUnverifiedOrDebunked && (
        <div className="mt-3 flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--tone-warning)]/40 bg-[var(--tone-warning)]/10 px-3 py-2 text-xs text-[var(--ink)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--tone-warning)]" />
          <div>
            <div className="font-medium">{t('dossier.rumorWarningTitle')}</div>
            <div className="mt-0.5 text-[var(--ink-secondary)]">{packet.disclaimer}</div>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-1.5 border-b border-[var(--hairline)] pb-3">
        {(
          [
            ['materials', t('dossier.materialsTab')],
            ['creator', t('dossier.creatorTab')],
            ['cards', t('dossier.cardsTab')],
            ['citations', t('dossier.citationsTab')],
            ['check', t('dossier.checkTab')],
          ] as Array<[DossierSubTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`dossier-subtab-${id}`}
            onClick={() => setSubTab(id)}
            className={cn(
              'rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors',
              subTab === id
                ? 'bg-[var(--ink)] text-[var(--paper)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--paper-soft)] hover:text-[var(--ink)]',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {renderDossierEditor({ subTab, t, angleDraft, setAngleDraft, packet, handleUpdateMeta, noteInput, setNoteInput, handleAddCustomNote, handleMoveItem, handleRemoveItem, settings, onToast, paperTheme, refreshPacket })}
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={packet.dossier.id} />
    </div>
  )

  const railPane = (
    renderDossierList({ t, list, setCreating, creating, newTitle, setNewTitle, handleCreate, query, setQuery, statusFilter, setStatusFilter, statusLabel, setSelectedId, selectedId })
  )

  return (
    <SplitWorkspace
      main={mainPane}
      rail={railPane}
      collapsed={rightRailCollapsed}
    />
  )
}

function renderDossierMetadata({
  packet,
  t,
  handleUpdateMeta,
  statusLabel,
  confirmDelete,
  handleDelete,
  setConfirmDelete,
}: {
  packet: DossierEvidencePacket
  t: ReturnType<typeof useI18n>['t']
  handleUpdateMeta: (patch: { status?: DossierStatus; targetPlatform?: DossierPlatform; angleNote?: string; }) => Promise<void>
  statusLabel: (s: DossierStatus) => string
  confirmDelete: boolean
  handleDelete: () => Promise<void>
  setConfirmDelete: React.Dispatch<React.SetStateAction<boolean>>
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline)] pb-4">
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-serif text-xl font-semibold text-[var(--ink)]">
          {packet.dossier.title}
        </h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('dossier.sourceCount')} {packet.sources.length}
          </span>
          <span>·</span>
          <span>
            {t('dossier.highlightCount')} {packet.highlights.length}
          </span>
          <span>·</span>
          <span>
            {t('dossier.noteCount')} {packet.notes.length}
          </span>
          {packet.reprintCollapsedCount > 0 && (
            <>
              <span>·</span>
              <span>
                {t('dossier.reprintCollapsed')} {packet.reprintCollapsedCount}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t('dossier.allStatuses')}
          value={packet.dossier.status}
          onChange={(e) => void handleUpdateMeta({ status: e.target.value as DossierStatus })}
          className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-2 py-1 text-xs text-[var(--ink)]"
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </select>

        {confirmDelete ? (
          <div className="flex items-center gap-1">
            <EditorialButton size="sm" onClick={() => void handleDelete()}>
              <span>{t('dossier.deleteConfirm')}</span>
            </EditorialButton>
            <EditorialButton size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              <span>{t('dossier.cancel')}</span>
            </EditorialButton>
          </div>
        ) : (
          <EditorialButton size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-3.5 w-3.5" />
          </EditorialButton>
        )}
      </div>
    </div>
  )
}

function renderDossierList({
  t,
  list,
  setCreating,
  creating,
  newTitle,
  setNewTitle,
  handleCreate,
  query,
  setQuery,
  statusFilter,
  setStatusFilter,
  statusLabel,
  setSelectedId,
  selectedId,
}: {
  t: ReturnType<typeof useI18n>['t']
  list: DossierSummary[]
  setCreating: React.Dispatch<React.SetStateAction<boolean>>
  creating: boolean
  newTitle: string
  setNewTitle: React.Dispatch<React.SetStateAction<string>>
  handleCreate: () => Promise<void>
  query: string
  setQuery: React.Dispatch<React.SetStateAction<string>>
  statusFilter: "all" | DossierStatus
  setStatusFilter: React.Dispatch<React.SetStateAction<"all" | DossierStatus>>
  statusLabel: (s: DossierStatus) => string
  setSelectedId: React.Dispatch<React.SetStateAction<string>>
  selectedId: string
}) {
  return (
    <RailColumn
      ariaLabel={t('dossier.title')}
      header={
        <>
          <span className="gn-caption font-semibold text-[var(--ink)]">
            {t('dossier.title')} ({list.length})
          </span>
          <EditorialButton size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus className="h-3.5 w-3.5" />
            <span>{t('dossier.newDossier')}</span>
          </EditorialButton>
        </>
      }
    >
      <div className="space-y-2 p-3">
        {creating && (
          <div className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-2">
            <input
              type="text"
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleCreate()
                }
              }}
              placeholder={t('dossier.createPrompt')}
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] outline-none"
            />
            <EditorialButton size="sm" variant="primary" onClick={() => void handleCreate()}>
              <span>{t('dossier.createConfirm')}</span>
            </EditorialButton>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('dossier.searchPlaceholder')}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] py-1 pl-7 pr-2 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <select
            aria-label={t('dossier.allStatuses')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as DossierStatus | 'all')}
            className="rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-2 py-1 text-xs text-[var(--ink)]"
          >
            <option value="all">{t('dossier.allStatuses')}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </div>

        {list.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
            {t('dossier.emptyList')}
          </p>
        ) : (
          <div className="space-y-1.5">
            {list.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedId(d.id)}
                className={cn(
                  'w-full rounded-[var(--radius-md)] border px-3 py-2 text-left transition-colors',
                  selectedId === d.id
                    ? 'border-[var(--accent)] bg-[var(--paper-soft)]'
                    : 'border-[var(--hairline)] bg-transparent hover:bg-[var(--paper-soft)]',
                )}
              >
                <div className="truncate text-xs font-medium text-[var(--ink)]">{d.title}</div>
                <div className="mt-1 flex items-center justify-between text-xs text-[var(--ink-muted)]">
                  <span>{statusLabel(d.status)}</span>
                  <span>{d.itemCount}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </RailColumn>
  )
}

function renderDossierEditor({
  subTab,
  t,
  angleDraft,
  setAngleDraft,
  packet,
  handleUpdateMeta,
  noteInput,
  setNoteInput,
  handleAddCustomNote,
  handleMoveItem,
  handleRemoveItem,
  settings,
  onToast,
  paperTheme,
  refreshPacket,
}: {
  subTab: DossierSubTab
  t: ReturnType<typeof useI18n>['t']
  angleDraft: string
  setAngleDraft: React.Dispatch<React.SetStateAction<string>>
  packet: DossierEvidencePacket
  handleUpdateMeta: (patch: { status?: DossierStatus; targetPlatform?: DossierPlatform; angleNote?: string; }) => Promise<void>
  noteInput: string
  setNoteInput: React.Dispatch<React.SetStateAction<string>>
  handleAddCustomNote: () => Promise<void>
  handleMoveItem: (index: number, delta: -1 | 1) => Promise<void>
  handleRemoveItem: (itemId: string) => Promise<void>
  settings: DesktopSettingsV1 | undefined
  onToast: ((message: string) => void) | undefined
  paperTheme: "studio-white" | "ivory-carbon" | "newsprint-burgundy" | "stone-pine" | "charcoal-ink"
  refreshPacket: (dossierId: string) => Promise<void>
}) {
  return (
    <div className="mt-4">
      {subTab === 'materials' && (
        <div className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
              {t('dossier.angleNoteLabel')}
            </span>
            <textarea
              rows={2}
              value={angleDraft}
              onChange={(e) => setAngleDraft(e.target.value)}
              onBlur={() => {
                if (angleDraft !== packet.dossier.angleNote) {
                  void handleUpdateMeta({ angleNote: angleDraft })
                }
              }}
              placeholder={t('dossier.angleNotePlaceholder')}
              className="w-full rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleAddCustomNote()
                }
              }}
              placeholder={t('dossier.addNotePlaceholder')}
              className="min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            <EditorialButton size="sm" onClick={() => void handleAddCustomNote()}>
              <Plus className="h-3.5 w-3.5" />
              <span>{t('dossier.addNote')}</span>
            </EditorialButton>
          </div>

          {packet.items.length === 0 ? (
            <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--hairline)] p-6 text-center text-xs text-[var(--ink-muted)]">
              {t('dossier.noItems')}
            </p>
          ) : (
            <div className="space-y-2">
              {packet.items.map((item, idx) => (
                <div
                  key={item.id}
                  className="rounded-[var(--radius-md)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="mr-1.5 rounded bg-[var(--paper)] px-1.5 py-0.5 font-mono text-xs uppercase text-[var(--ink-muted)]">
                        {item.itemKind}
                      </span>
                      <span className="text-xs font-medium text-[var(--ink)]">{item.title}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title={t('dossier.moveUp')}
                        onClick={() => void handleMoveItem(idx, -1)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('dossier.moveDown')}
                        onClick={() => void handleMoveItem(idx, 1)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t('dossier.removeItem')}
                        onClick={() => void handleRemoveItem(item.id)}
                        className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--paper)] hover:text-[var(--tone-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {item.excerpt && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-[var(--ink-secondary)]">
                      {item.excerpt}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'creator' && (
        <DossierCreatorPanel
          packet={packet}
          platform={packet.dossier.targetPlatform}
          onChangePlatform={(p) => void handleUpdateMeta({ targetPlatform: p })}
          settings={settings}
          onToast={onToast}
        />
      )}

      {subTab === 'cards' && (
        <DossierCardsPanel packet={packet} paperTheme={paperTheme} onToast={onToast} />
      )}

      {subTab === 'citations' && (
        <DossierCitationsPanel packet={packet} onToast={onToast} />
      )}

      {subTab === 'check' && (
        <DossierCheckPanel
          packet={packet}
          platform={packet.dossier.targetPlatform}
          onSavedDraft={() => void refreshPacket(packet.dossier.id)}
          onToast={onToast}
        />
      )}
    </div>
  )
}
