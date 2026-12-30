import { ListRow } from '@/components/common/ListRow'
import { useMemo, useRef, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { FilterChip } from '@/components/common/FilterChip'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubResult, GitHubTrack } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'
import { GitHubLanguage } from './GitHubLanguage'
import { GitHubStatusNotice } from './GitHubStatusNotice'

const SEARCH_ERROR_ID = 'github-search-error'
const boards = [
  ['trending', 'github.soaringHotList'], ['new', 'github.risingStarHotStyle'], ['all', 'github.allTimeList'],
  ['active', 'github.recentlyActive'], ['tracked', 'r42.board.tracked'],
] as const
const trendPeriods = [['daily', 'github.today'], ['weekly', 'github.thisWeek'], ['monthly', 'github.thisMonth']] as const
const starPeriods = [[1, 'github.1Day'], [7, 'github.1Week'], [30, 'github.january'], [180, 'github.halfAYear'], [365, 'github.1Year']] as const
const descriptionKeys = {
  new: 'github.filterByCreationDateCumulative',
  active: 'github.pushedInThePast30',
  all: 'github.cumulativeStarDescendingOrder',
  search: 'github.warehouseSearchCumulativeStarDescending',
  trending: 'github.githubTrendingStarIncrementFor',
  tracked: 'github.tagsNotesAndTrendsAre',
} as const

interface RailControls {
  board: GitHubBoard
  period: GitHubQuery['period']
  days: GitHubQuery['days']
  hideGuides: boolean
  form: { keyword: string; minStars: string }
  formErrors: { keyword?: string; minStars?: string }
  setForm: (form: RailControls['form']) => void
  submitSearch: (event: FormEvent) => void
  changeBoard: (board: GitHubBoard) => void
  setPeriod: (period: GitHubQuery['period']) => void
  setDays: (days: GitHubQuery['days']) => void
  setHideGuides: (hide: boolean) => void
  setRevision: Dispatch<SetStateAction<number>>
}

function GitHubRailControls({
  board, period, days, form, formErrors, setForm, submitSearch, changeBoard,
  setPeriod, setDays, setRevision, unread, starFormat, pending, description,
}: RailControls & { unread: number; starFormat: Intl.NumberFormat; pending: boolean; description: string }) {
  const { t } = useI18n()
  const formError = formErrors.keyword ?? formErrors.minStars
  return (
    <div className="@container grid min-w-0 grid-cols-1 gap-2 border-b border-[var(--rule)] pt-1 pb-2">
      <form noValidate className="gn-github-search grid gap-1" onSubmit={submitSearch}>
        <div className="flex items-start gap-1.5">
          <TextField labelHidden label={t('github.searchGithubRepositories')} placeholder={t('github.warehouseKeywords')} maxLength={120}
            className="min-w-0 flex-1" value={form.keyword}
            aria-invalid={formErrors.keyword ? true : undefined} aria-describedby={formErrors.keyword ? SEARCH_ERROR_ID : undefined}
            onChange={(keyword) => setForm({ ...form, keyword })} />
          <TextField labelHidden label={t('github.lowestStar')} title={t('github.lowestStar')} placeholder={t('github.lowestStar')}
            type="number" min={0} max={1000000} className="w-24 shrink-0" value={form.minStars}
            aria-invalid={formErrors.minStars ? true : undefined} aria-describedby={formErrors.minStars ? SEARCH_ERROR_ID : undefined}
            onChange={(minStars) => setForm({ ...form, minStars })} />
          <EditorialButton type="submit" size="md" iconOnly icon={<Search size={16} />} aria-label={t('github.submitGithubSearch')} title={t('github.submitGithubSearch')} />
        </div>
        {formError && <p id={SEARCH_ERROR_ID} role="alert" className="gn-field-error gn-meta">{formError}</p>}
      </form>
      <div className="flex min-w-0 items-center gap-1">
        <div role="group" aria-label={t('github.githubList')} title={description} className="gn-github-boards flex min-w-0 flex-1 flex-wrap">
          {boards.map(([key, label]) => (
            <FilterChip key={key} pressed={board === key} onClick={() => changeBoard(key)}>
              {t(label)}{key === 'tracked' && unread > 0 ? ' · ' + starFormat.format(unread) : ''}
            </FilterChip>
          ))}
        </div>
        {board !== 'tracked' && (
          <div role="group" aria-label={t('github.githubListFiltering')} className="contents">
            {board === 'trending' && <SelectField size="sm" labelHidden label={t('github.githubListFiltering')} value={period}
              options={trendPeriods.map(([value, label]) => ({ value, label: t(label) }))}
              onChange={(next) => { setPeriod(next); setRevision(0) }} />}
            {board === 'new' && <SelectField size="sm" labelHidden label={t('github.githubListFiltering')} value={String(days)}
              options={starPeriods.map(([value, label]) => ({ value: String(value), label: t(label) }))}
              onChange={(next) => { setDays(Number(next) as GitHubQuery['days']); setRevision(0) }} />}
            <EditorialButton variant="icon" className="size-7 shrink-0" disabled={pending} title={t('github.refreshTheList')}
              onClick={() => setRevision((value) => value + 1)}>
              <RefreshCw size={14} aria-hidden /><span className="sr-only">{t('github.refreshTheList')}</span>
            </EditorialButton>
          </div>
        )}
      </div>
    </div>
  )
}

/** How this list is made. It scrolls away with the list, so the first repository stays high. */
function GitHubListBasis({ board, description, hideGuides, setHideGuides, setRevision }:
  Pick<RailControls, 'board' | 'hideGuides' | 'setHideGuides' | 'setRevision'> & { description: string }) {
  const { t } = useI18n()
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 pt-2 pb-1">
      <p className="gn-meta min-w-0 text-[var(--ink-subtle)]">{description}</p>
      {board === 'all' && <FilterChip pressed={hideGuides}
        onClick={() => { setHideGuides(!hideGuides); setRevision(0) }}>{t('github.filterTutorialCollectionLibrary')}</FilterChip>}
    </div>
  )
}

function GitHubRepositoryRow({ repo, board, index, selected, onSelect, unreadReleases, damaged, starFormat }: {
  repo: GitHubRepo
  board: GitHubBoard
  index: number
  selected: boolean
  onSelect: () => void
  unreadReleases: number
  damaged: boolean
  starFormat: Intl.NumberFormat
}) {
  const { t } = useI18n()
  return (
    <ListRow type="button" data-github-repo={repo.name} aria-pressed={selected}
      onClick={onSelect} className={board === 'tracked' ? 'gn-github-repo' : 'gn-github-repo gn-github-ranked'}>
      <span className="gn-lead flex min-w-0 items-baseline gap-2">
        {board !== 'tracked' && <span className="gn-caption -ml-7 w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">{starFormat.format(index + 1)}</span>}
        <strong className="min-w-0 truncate font-semibold" title={repo.name}>{repo.name}</strong>
      </span>
      {repo.description && <span className="gn-ui mt-1.5 line-clamp-2 break-words text-[var(--ink-muted)]">{repo.description}</span>}
      <span className="gn-meta mt-2 flex flex-wrap items-baseline gap-x-2 text-[var(--ink-subtle)]">
        {repo.language && <GitHubLanguage name={repo.language} />}<span>★ {starFormat.format(repo.stars)}</span>
        {board === 'trending' && repo.gain !== undefined && <strong className="gn-caption ml-auto font-semibold text-[var(--accent)]">{t('github.starGain', { count: starFormat.format(repo.gain) })}</strong>}
        {damaged && <strong className="text-[var(--vermilion)]">{t('r43.github.damagedTag')}</strong>}
        {unreadReleases > 0 && <strong className="text-[var(--ink-muted)]">{t('github.unreadReleases', { count: starFormat.format(unreadReleases) })}</strong>}
      </span>
    </ListRow>
  )
}

interface GitHubRepositoryRailProps {
  controls: RailControls
  topic: string
  repos: GitHubRepo[]
  selected?: GitHubRepo
  selection: string
  setSelection: (name: string) => void
  tracksByName: ReadonlyMap<string, GitHubTrack>
  unread: number
  pending: boolean
  listPending: boolean
  isEmpty: boolean
  trackError?: string
  result?: GitHubResult<GitHubRepo[]>
  onOpenPatSettings?: () => void
}

export function GitHubRepositoryRail({
  controls, topic, repos, selected, selection, setSelection, tracksByName, unread,
  pending, listPending, isEmpty, trackError, result, onOpenPatSettings,
}: GitHubRepositoryRailProps) {
  const { t, locale } = useI18n()
  const starFormat = useMemo(() => new Intl.NumberFormat(locale), [locale])
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const { board } = controls
  const description = t(board === 'trending' && topic ? 'github.githubTrendingMatchFieldsBy' : descriptionKeys[board])
  const loadingText = listPending ? t(repos.length ? 'github.checkingForUpdates' : 'github.readingRepository') : trackError
  return (
    <aside aria-label={t('github.githubRepositoryList')} className="flex h-full min-h-0 flex-col border-r border-[var(--rule)] px-3 pb-3">
      <GitHubRailControls {...controls} unread={unread} starFormat={starFormat} pending={pending} description={description} />
      <div data-github-list-state={listPending ? 'pending' : result?.state ?? board}>
        <GitHubStatusNotice result={result} onOpenPatSettings={onOpenPatSettings}
          loadingOrEmpty={loadingText} />
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={listScrollRef} aria-label={t('github.warehouseResults')} className="min-h-0 flex-1 overflow-y-auto">
          <GitHubListBasis {...controls} description={description} />
          {!listPending && isEmpty && (
            <p className="gn-ui px-2.5 py-4 text-[var(--ink-muted)]">
              {t(board === 'tracked' ? 'github.addLocalTrackingInRepository' : 'github.thereIsNoMatchingRepository')}
            </p>
          )}
          {repos.map((repo, index) => <GitHubRepositoryRow key={repo.name} repo={repo} board={board} index={index}
            selected={selected?.name === repo.name} onSelect={() => setSelection(repo.name)} starFormat={starFormat}
            damaged={board === 'tracked' && Boolean(tracksByName.get(repo.name.toLowerCase())?.damaged)}
            unreadReleases={board === 'tracked' ? tracksByName.get(repo.name.toLowerCase())?.unread.length ?? 0 : 0} />)}
        </div>
        <ScrollToTopButton scrollRef={listScrollRef} resetKey={board + ':' + selection} />
      </div>
    </aside>
  )
}
