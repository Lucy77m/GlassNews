import { Languages } from 'lucide-react'
import { FilterChip } from '@/components/common/FilterChip'
import { LIBRARY_KIND_LABELS } from '@/components/common/library-kind-labels'
import { LIBRARY_KINDS, asLibraryKind, type LibraryFiltersInput } from '@/contracts/library-match'
import { useI18n } from '@/i18n/useI18n'

export function LibraryFilters({ value, onChange }: {
  value: LibraryFiltersInput
  onChange: (next: LibraryFiltersInput) => void
}) {
  const { t } = useI18n()
  const aliases = value.includeAliases !== false
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <select
        className="gn-select max-w-full"
        data-size="sm"
        data-library-kind=""
        aria-label={t('r36.search.kind')}
        value={value.libraryKind ?? ''}
        onChange={(event) => onChange({ ...value, libraryKind: asLibraryKind(event.target.value) })}
      >
        <option value="">{t('r36.search.all')}</option>
        {LIBRARY_KINDS.map((kind) => <option key={kind} value={kind}>{t(LIBRARY_KIND_LABELS[kind])}</option>)}
      </select>
      <FilterChip
        data-library-aliases=""
        pressed={aliases}
        title={t('r36.search.aliasHint')}
        icon={<Languages size={14} aria-hidden />}
        onClick={() => onChange({ ...value, includeAliases: !aliases })}
      >
        {t('r36.search.aliases')}
      </FilterChip>
    </div>
  )
}
