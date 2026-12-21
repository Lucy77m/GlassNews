import { useRef, type RefObject } from 'react'
import { Plus, Search } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import type { DossierStatus, DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { cn } from '@/lib/utils'
import { DossierFailureNotice, DossierProgress, type DossierFailure } from './DossierFeedback'

export const DOSSIER_STATUSES = ['inbox', 'researching', 'drafting', 'published'] as const
const LABELS = {
  inbox: 'dossier.statusInbox', researching: 'dossier.statusResearching',
  drafting: 'dossier.statusDrafting', published: 'dossier.statusPublished',
} as const
export function dossierStatusLabel(t: ReturnType<typeof useI18n>['t'], status: DossierStatus) {
  return t(LABELS[status])
}

interface CreateFormProps {
  title: string
  busy: boolean
  failure?: DossierFailure
  inputRef: RefObject<HTMLInputElement | null>
  onChange: (title: string) => void
  onSubmit: () => void
  onCancel: () => void
}

export function DossierCreateForm({ title, busy, failure, inputRef, onChange, onSubmit, onCancel }: CreateFormProps) {
  const { t } = useI18n()
  const composing = useRef(false)
  return (
    <form aria-label={t('dossier.newDossier')} aria-busy={busy} onSubmit={(event) => {
      event.preventDefault()
      if (!composing.current && !busy && title.trim()) onSubmit()
    }} className="min-w-0 space-y-2 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] p-2.5">
      <input
        ref={inputRef}
        type="text"
        aria-label={t('dossier.createPrompt')}
        maxLength={160}
        readOnly={busy}
        value={title}
        onChange={(event) => onChange(event.target.value)}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy && !event.nativeEvent.isComposing && !composing.current) {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
        }}
        placeholder={t('dossier.createPrompt')}
        className="w-full min-w-0 rounded border border-[var(--hairline)] bg-[var(--paper)] px-2 py-1.5 text-xs text-[var(--ink)]"
      />
      <div className="flex flex-wrap gap-1.5">
        <EditorialButton type="submit" variant="primary" disabled={busy || !title.trim()}>{t('dossier.createConfirm')}</EditorialButton>
        <EditorialButton variant="ghost" disabled={busy} onClick={onCancel}>{t('dossier.cancel')}</EditorialButton>
      </div>
      {busy && <DossierProgress>{t('common.loading')}</DossierProgress>}
      {failure && <DossierFailureNotice failure={failure} />}
    </form>
  )
}

interface DossierRailProps {
  rows: DossierSummary[]
  selectedId: string
  query: string
  filter: DossierStatus | 'all'
  phase: 'loading' | 'ready' | 'error'
  failure?: DossierFailure
  createButtonRef: RefObject<HTMLButtonElement | null>
  selectedButtonRef: RefObject<HTMLButtonElement | null>
  createForm: CreateFormProps | null
  onBeginCreate: (event: React.MouseEvent<HTMLButtonElement>) => void
  onQuery: (query: string) => void
  onFilter: (filter: DossierStatus | 'all') => void
  onSelect: (id: string) => void
}

export function DossierRail({
  rows, selectedId, query, filter, phase, failure, createButtonRef, selectedButtonRef,
  createForm, onBeginCreate, onQuery, onFilter, onSelect,
}: DossierRailProps) {
  const { t } = useI18n()
  return (
    <RailColumn ariaLabel={t('dossier.title')} header={
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="gn-caption min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
          {t('dossier.title')}{phase === 'ready' ? ' (' + rows.length + ')' : ''}
        </span>
        <EditorialButton ref={createButtonRef} size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={onBeginCreate}>
          {t('dossier.newDossier')}
        </EditorialButton>
      </div>
    }>
      <div className="min-w-0 space-y-2 p-3" aria-busy={phase === 'loading'}>
        {createForm && <DossierCreateForm {...createForm} />}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <label className="relative min-w-0 flex-[1_1_8rem]">
            <Search aria-hidden className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="search"
              aria-label={t('dossier.searchPlaceholder')}
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder={t('dossier.searchPlaceholder')}
              className="w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] py-1 pl-7 pr-2 text-xs text-[var(--ink)]"
            />
          </label>
          <select
            aria-label={t('dossier.allStatuses')}
            value={filter}
            onChange={(event) => onFilter(event.target.value as DossierStatus | 'all')}
            className="max-w-full rounded-[var(--radius-sm)] border border-[var(--hairline)] bg-[var(--paper-soft)] px-2 py-1 text-xs text-[var(--ink)]"
          >
            <option value="all">{t('dossier.allStatuses')}</option>
            {DOSSIER_STATUSES.map((status) =>
              <option key={status} value={status}>{dossierStatusLabel(t, status)}</option>,
            )}
          </select>
        </div>
        {phase === 'loading' && <DossierProgress>{t('common.loading')}</DossierProgress>}
        {failure && <DossierFailureNotice failure={failure} />}
        {phase === 'ready' && rows.length === 0 && (
          <p className="py-8 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
            {t(filter !== 'all' || query.trim() ? 'dossier.emptyFiltered' : 'dossier.emptyList')}
          </p>
        )}
        {rows.length > 0 && (
          <div className="space-y-1.5">
            {rows.map((row) => (
              <button
                ref={selectedId === row.id ? selectedButtonRef : undefined}
                key={row.id}
                type="button"
                aria-current={selectedId === row.id || undefined}
                onClick={() => onSelect(row.id)}
                className={cn(
                  'w-full min-w-0 rounded-[var(--radius-md)] border px-3 py-2 text-left transition-colors',
                  selectedId === row.id ? 'border-[var(--accent)] bg-[var(--paper-soft)]'
                    : 'border-[var(--hairline)] bg-transparent hover:bg-[var(--paper-soft)]',
                )}
              >
                <div className="text-xs font-medium text-[var(--ink)] [overflow-wrap:anywhere]" title={row.title}>{row.title}</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-[var(--ink-muted)]">
                  <span>{dossierStatusLabel(t, row.status)}</span><span>{row.itemCount}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </RailColumn>
  )
}
