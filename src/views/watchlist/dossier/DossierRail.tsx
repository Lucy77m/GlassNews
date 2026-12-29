import { StateLine } from '@/components/common/PaneState'
import { useRef, type RefObject } from 'react'
import { Plus } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { RailColumn } from '@/components/common/RailColumn'
import type { DossierStatus, DossierSummary } from '@/contracts/dossier'
import { useI18n } from '@/i18n/useI18n'
import { useLayer } from '@/lib/layer-stack'
import { DossierFailureNotice, DossierProgress, type DossierFailure } from './DossierFeedback'
import { DOSSIER_STATUSES, dossierStatusLabel } from './dossier-labels'

export interface DossierCreateFormProps {
  title: string
  busy: boolean
  failure?: DossierFailure
  inputRef: RefObject<HTMLInputElement | null>
  onChange: (title: string) => void
  onSubmit: () => void
  onCancel: () => void
}

export function DossierCreateForm({ title, busy, failure, inputRef, onChange, onSubmit, onCancel }: DossierCreateFormProps) {
  const { t } = useI18n()
  const composing = useRef(false)
  useLayer(!busy, onCancel, { kind: 'inline', covers: false })
  return (
    <form aria-label={t('dossier.newDossier')} aria-busy={busy} onSubmit={(event) => {
      event.preventDefault()
      if (!composing.current && !busy && title.trim()) onSubmit()
    }} className="min-w-0 space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-2.5">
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
        placeholder={t('dossier.createPrompt')}
        className="gn-field-control"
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
  lead?: import('react').ReactNode
  rows: DossierSummary[]
  selectedId: string
  query: string
  filter: DossierStatus | 'all'
  phase: 'loading' | 'ready' | 'error'
  failure?: DossierFailure
  createButtonRef: RefObject<HTMLButtonElement | null>
  selectedButtonRef: RefObject<HTMLButtonElement | null>
  createForm: DossierCreateFormProps | null
  onBeginCreate: (event: React.MouseEvent<HTMLButtonElement>) => void
  onQuery: (query: string) => void
  onFilter: (filter: DossierStatus | 'all') => void
  onSelect: (id: string) => void
}

export function DossierRail({
  lead, rows, selectedId, query, filter, phase, failure, createButtonRef, selectedButtonRef,
  createForm, onBeginCreate, onQuery, onFilter, onSelect,
}: DossierRailProps) {
  const { t } = useI18n()
  const filtered = filter !== 'all' || Boolean(query.trim())
  return (
    <RailColumn ariaLabel={t('dossier.title')} header={
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
        {lead && <div className="w-full">{lead}</div>}
        <span className="gn-ui min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
          {t('dossier.title')}{phase === 'ready' ? ' (' + rows.length + ')' : ''}
        </span>
        <EditorialButton
          variant={phase === 'ready' && !rows.length && !query && filter === 'all' ? 'link' : 'secondary'}
          className="gn-meta inline-flex h-7 items-center gap-1.5"
          ref={createButtonRef}
          icon={<Plus size={14} />}
          onClick={onBeginCreate}
        >
          {t('dossier.newDossier')}
        </EditorialButton>
      </div>
    }>
      <div className="min-w-0 space-y-2" aria-busy={phase === 'loading'}>
        {createForm && <DossierCreateForm {...createForm} />}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <TextField type="search" labelHidden label={t('dossier.searchPlaceholder')} placeholder={t('dossier.searchPlaceholder')}
            className="min-w-0 flex-[1_1_8rem]" value={query} onChange={onQuery} />
          <SelectField labelHidden label={t('dossier.allStatuses')} className="min-w-0 max-w-full" value={filter} onChange={onFilter}
            options={[{ value: 'all', label: t('dossier.allStatuses') }, ...DOSSIER_STATUSES.map((status) => ({ value: status, label: dossierStatusLabel(t, status) }))]} />
        </div>
        {phase === 'loading' && <DossierProgress>{t('common.loading')}</DossierProgress>}
        {failure && <DossierFailureNotice failure={failure} />}
        {phase === 'ready' && rows.length === 0 && (
          <div className="space-y-2 px-2.5 py-3">
            <StateLine kind="empty" title={t(filtered ? 'dossier.emptyFiltered' : 'dossier.emptyList')} />
            {filtered && <EditorialButton onClick={() => { onQuery(''); onFilter('all') }}>{t('pulse.clearFilters')}</EditorialButton>}
          </div>
        )}
        {rows.length > 0 && (
          <div>
            {rows.map((row) => (
              <button
                ref={selectedId === row.id ? selectedButtonRef : undefined}
                key={row.id}
                type="button"
                aria-current={selectedId === row.id || undefined}
                onClick={() => onSelect(row.id)}
                className="gn-feed-row"
              >
                <div className="gn-lead font-semibold leading-[1.35] text-[var(--ink)] [overflow-wrap:anywhere]" title={row.title}>{row.title}</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gn-meta text-[var(--ink-muted)]">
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
