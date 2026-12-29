import { localDocDate, formatBytes } from './local-doc-format'
import { FileText, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { ListState } from '@/components/common/PaneState'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { LocalDocFormat, LocalImportedDocMeta } from '@/contracts/r23'
import type { LocalDocFormatFilter } from '@/contracts/r37'
import { useI18n } from '@/i18n/useI18n'

const LOCAL_DOC_FORMAT_FILTERS: readonly LocalDocFormat[] = ['md', 'html', 'txt', 'pdf', 'eml']

export interface LocalDocsRailModel {
  query: string
  setQuery: (value: string) => void
  format: LocalDocFormatFilter
  setFormat: (value: LocalDocFormatFilter) => void
  docs: LocalImportedDocMeta[]
  total: number
  formatCounts: Record<LocalDocFormat, number>
  hasMore: boolean
  listStatus: 'loading' | 'ready' | 'error'
  loadingMore: boolean
  loadMore: () => void
  retry: () => void
  activeDocId: string | null
  onRemove: (doc: LocalImportedDocMeta) => void
  onSelectDoc: (doc: LocalImportedDocMeta) => void
}

function LocalDocsFormatChips({
  format,
  setFormat,
  formatCounts,
  allCount,
}: Pick<LocalDocsRailModel, 'format' | 'setFormat' | 'formatCounts'> & { allCount: number }) {
  const { t } = useI18n()
  return (
    <div role="group" aria-label={t('r37.localDocs.formatFilterLabel')} className="flex flex-wrap gap-1">
      <FilterChip
        pressed={format === 'all'}
        onClick={() => setFormat('all')}
        data-local-docs-format="all"
        aria-label={t('r37.localDocs.filterChipAria', { format: t('r37.localDocs.formatAll'), count: allCount })}
      >
        {t('r37.localDocs.formatAll')}
        <span className="gn-local-rail-count" data-local-docs-count="all">{allCount}</span>
      </FilterChip>
      {LOCAL_DOC_FORMAT_FILTERS.map((item) => (
        <FilterChip
          key={item}
          pressed={format === item}
          onClick={() => setFormat(item)}
          data-local-docs-format={item}
          aria-label={t('r37.localDocs.filterChipAria', { format: item.toUpperCase(), count: formatCounts[item] ?? 0 })}
        >
          {item.toUpperCase()}
          <span className="gn-local-rail-count" data-local-docs-count={item}>{formatCounts[item] ?? 0}</span>
        </FilterChip>
      ))}
    </div>
  )
}

function LocalDocsRailRows({
  docs,
  activeDocId,
  onRemove, onSelectDoc,
}: Pick<LocalDocsRailModel, 'docs' | 'activeDocId' | 'onRemove' | 'onSelectDoc'>) {
  const { t } = useI18n()
  return (
    <ul className="divide-y divide-[var(--rule)] border-t border-[var(--rule)]" data-local-docs-rail-list="" data-local-doc-list="">
      {docs.map((doc) => {
        const active = activeDocId === doc.id
        return (
          <li
            key={doc.id}
            className="gn-local-rail-row flex items-start gap-1 py-2"
            data-local-doc-rail-id={doc.id}
            data-active={active ? 'true' : undefined}
          >
            <button
              type="button"
              data-local-doc-id={doc.id}
              aria-current={active ? 'true' : undefined}
              onClick={() => onSelectDoc(doc)}
              className="gn-local-rail-open min-w-0 flex-1 cursor-pointer text-left"
            >
              <span className="gn-ui flex items-center gap-1.5 font-medium text-[var(--ink)]">
                <FileText size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
                <span className="truncate">{doc.title}</span>
              </span>
              <span className="gn-meta mt-0.5 flex items-center gap-1.5 pl-5 text-[var(--ink-subtle)]">
                <span className="uppercase">{doc.format}</span>
                <span className="truncate">{doc.fileName}</span>
              </span>
              <span className="gn-meta block truncate pl-5 text-[var(--ink-muted)]">
                {[doc.author, doc.pageCount != null && t('r34.localDocs.pages', { count: doc.pageCount }),
                  formatBytes(doc.byteSize), localDocDate(doc, t)].filter(Boolean).join(' · ')}
              </span>
            </button>
            <AddToDossierButton
              itemKind="saved"
              entityId={doc.docUrl}
              url={doc.docUrl}
              title={doc.title}
              excerpt={doc.fileName}
              compact
            />
            <EditorialButton type="button" variant="icon" className="size-7 shrink-0" onClick={() => onRemove(doc)}
              aria-label={t('r34.localDocs.removeAria', { title: doc.title })}><Trash2 size={14} /></EditorialButton>
          </li>
        )
      })}
    </ul>
  )
}

function LocalDocsRailResults({
  docs,
  listStatus,
  loadingMore,
  hasMore,
  filtered,
  activeDocId,
  loadMore,
  retry,
  onRemove, onSelectDoc,
  onClearFilters,
}: Pick<
  LocalDocsRailModel,
  'docs' | 'listStatus' | 'loadingMore' | 'hasMore' | 'activeDocId' | 'loadMore' | 'retry' | 'onRemove' | 'onSelectDoc'
> & { filtered: boolean; onClearFilters: () => void }) {
  const { t } = useI18n()
  if (listStatus === 'loading') return <ListState kind="loading" title={t('common.loading')} />
  if (listStatus === 'error') {
    return (
      <div data-local-doc-list-state="error">
      <ListState
        kind="error"
        title={t('r36.localDoc.listFailedTitle')}
        action={<EditorialButton variant="primary" size="sm" onClick={retry}>{t('common.retry')}</EditorialButton>}
      >
        {t('r36.localDoc.loadFailedHint')}
      </ListState>
      </div>
    )
  }
  if (docs.length === 0) {
    return (
      <ListState
        kind="empty"
        title={t(filtered ? 'r37.localDocs.railEmptyTitle' : 'r34.localDocs.emptyTitle')}
        action={filtered
          ? <EditorialButton size="sm" onClick={onClearFilters} data-local-docs-clear-filters="">{t('r37.localDocs.clearFilters')}</EditorialButton>
          : undefined}
      >
        {t(filtered ? 'r37.localDocs.railEmptyHint' : 'r34.localDocs.emptyHint')}
      </ListState>
    )
  }
  return (
    <>
      <LocalDocsRailRows docs={docs} activeDocId={activeDocId} onRemove={onRemove} onSelectDoc={onSelectDoc} />
      {hasMore && (
        <EditorialButton
          className="w-full justify-center"
          size="sm"
          disabled={loadingMore}
          onClick={loadMore}
          data-local-docs-load-more="" data-local-docs-pane-load-more=""
        >
          {loadingMore ? t('r37.localDocs.loadingMore') : t('r37.localDocs.loadMore')}
        </EditorialButton>
      )}
    </>
  )
}

/**
 * R37 W4：「关注与收藏 → 本地文档」左侧栏。
 * 搜索框 + 5 格式筛选芯片（带全库真实计数）+ 每页 50 条分页列表（加载更多突破 200 条上限），
 * 点击条目同步右侧精读；条目提供无玻璃「加入选题单」入口。
 */
export function LocalDocsRail({
  query,
  setQuery,
  format,
  setFormat,
  docs,
  total,
  formatCounts,
  hasMore,
  listStatus,
  loadingMore,
  loadMore,
  retry,
  activeDocId,
  onRemove, onSelectDoc,
}: LocalDocsRailModel) {
  const { t } = useI18n()
  const allCount = LOCAL_DOC_FORMAT_FILTERS.reduce((sum, item) => sum + (formatCounts[item] ?? 0), 0)
  const filtered = Boolean(query.trim()) || format !== 'all'
  const clearFilters = () => {
    setQuery('')
    setFormat('all')
  }
  return (
    <div className="space-y-2.5" data-local-docs-rail="">
      <TextField
        type="search"
        labelHidden
        label={t('r37.localDocs.searchLabel')}
        placeholder={t('r37.localDocs.searchPlaceholder')}
        value={query}
        onChange={setQuery}
        data-local-docs-rail-search=""
      />
      <LocalDocsFormatChips format={format} setFormat={setFormat} formatCounts={formatCounts} allCount={allCount} />
      <p className="gn-meta px-1 text-[var(--ink-muted)]" data-local-docs-rail-count="">
        {t('r37.localDocs.railCount', { total, shown: docs.length })}
      </p>
      <LocalDocsRailResults
        docs={docs}
        listStatus={listStatus}
        loadingMore={loadingMore}
        hasMore={hasMore}
        filtered={filtered}
        activeDocId={activeDocId}
        loadMore={loadMore}
        retry={retry}
        onRemove={onRemove} onSelectDoc={onSelectDoc}
        onClearFilters={clearFilters}
      />
    </div>
  )
}
