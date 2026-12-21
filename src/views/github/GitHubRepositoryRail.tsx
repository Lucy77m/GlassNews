import { useMemo, useRef, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Search } from 'lucide-react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubResult, GitHubTrack } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'
import { GitHubStatusNotice } from './GitHubStatusNotice'

const boards = [
  ['trending', 'github.soaringHotList'], ['new', 'github.risingStarHotStyle'], ['all', 'github.allTimeList'],
  ['active', 'github.recentlyActive'], ['tracked', 'github.localTracking'],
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
  setForm: (form: RailControls['form']) => void
  submitSearch: (event: FormEvent) => void
  changeBoard: (board: GitHubBoard) => void
  setPeriod: (period: GitHubQuery['period']) => void
  setDays: (days: GitHubQuery['days']) => void
  setHideGuides: (hide: boolean) => void
  setRevision: Dispatch<SetStateAction<number>>
}

function GitHubRailControls({
  board, period, days, hideGuides, form, setForm, submitSearch, changeBoard,
  setPeriod, setDays, setHideGuides, setRevision, unread, starFormat,
}: RailControls & { unread: number; starFormat: Intl.NumberFormat }) {
  const { t } = useI18n()
  return (
    <>
    <form className="flex gap-1.5 pt-1" onSubmit={submitSearch}>
      <input aria-label={t('github.searchGithubRepositories')} placeholder={t('github.warehouseKeywords')} maxLength={120}
        value={form.keyword} onChange={(event) => setForm({ ...form, keyword: event.target.value })}
        className="gn-github-input min-w-0 flex-1" />
      <input aria-label={t('github.lowestStar')} title={t('github.lowestStar')} placeholder={t('github.lowestStar')} type="number" min={0} max={1000000}
        value={form.minStars} onChange={(event) => setForm({ ...form, minStars: event.target.value })}
        className="gn-github-input w-[78px] min-w-0" />
      <button type="submit" className="gn-github-button" aria-label={t('github.submitGithubSearch')}><Search size={15} aria-hidden /></button>
    </form>
    <div role="group" aria-label={t('github.githubList')} className="mt-3 flex flex-wrap gap-1">
      {boards.map(([key, label]) => (
        <button type="button" key={key} className="gn-github-filter px-2 py-1.5" aria-pressed={board === key}
          onClick={() => changeBoard(key)}>{t(label)}{key === 'tracked' && unread > 0 ? ' · ' + starFormat.format(unread) : ''}</button>
      ))}
    </div>
    <div role="group" aria-label={t('github.githubListFiltering')} className="mt-2 flex flex-wrap items-center gap-1">
      {board === 'trending' && trendPeriods.map(([key, label]) => (
        <button type="button" key={key} className="gn-github-filter px-2 py-1" aria-pressed={period === key}
          onClick={() => { setPeriod(key); setRevision(0) }}>{t(label)}</button>
      ))}
      {board === 'new' && starPeriods.map(([key, label]) => (
        <button type="button" key={key} className="gn-github-filter px-2 py-1" aria-pressed={days === key}
          onClick={() => { setDays(key); setRevision(0) }}>{t(label)}</button>
      ))}
      {board === 'all' && <label className="gn-caption flex items-center gap-2 px-1 py-1">
        <input type="checkbox" checked={hideGuides} onChange={(event) => { setHideGuides(event.target.checked); setRevision(0) }} />{t('github.filterTutorialCollectionLibrary')}</label>}
    </div>
    </>
  )
}

function GitHubRepositoryRow({ repo, board, index, selected, onSelect, unreadReleases, starFormat }: {
  repo: GitHubRepo
  board: GitHubBoard
  index: number
  selected: boolean
  onSelect: () => void
  unreadReleases: number
  starFormat: Intl.NumberFormat
}) {
  const { t } = useI18n()
  return (
    <button type="button" data-github-repo={repo.name} aria-pressed={selected}
      onClick={onSelect} className="gn-github-repo w-full border-b border-[var(--rule)] px-2 py-3 text-left">
      <span className="gn-ui flex min-w-0 items-baseline gap-2">
        {board !== 'tracked' && <span className="gn-caption w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">{starFormat.format(index + 1)}</span>}
        <strong className="min-w-0 truncate" title={repo.name}>{repo.name}</strong>
      </span>
      {repo.description && <span className="gn-caption mt-1 line-clamp-2 text-[var(--ink-muted)]">{repo.description}</span>}
      <span className="gn-caption mt-1 flex flex-wrap gap-x-2 text-[var(--ink-subtle)]">
        {repo.language && <span>{repo.language}</span>}<span>★ {starFormat.format(repo.stars)}</span>
        {board === 'trending' && repo.gain !== undefined && <strong className="text-[var(--accent)]">{t('github.starGain', { count: starFormat.format(repo.gain) })}</strong>}
        {unreadReleases > 0 && <strong className="text-[var(--accent)]">{t('github.unreadReleases', { count: starFormat.format(unreadReleases) })}</strong>}
      </span>
    </button>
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
  const { board, setRevision } = controls
  const description = t(board === 'trending' && topic ? 'github.githubTrendingMatchFieldsBy' : descriptionKeys[board])
  const loadingText = listPending ? t(repos.length ? 'github.checkingForUpdates' : 'github.readingRepository') : trackError
  const onRefresh = () => setRevision((value) => value + 1)
  return (
    <aside aria-label={t('github.githubRepositoryList')} className="flex h-full min-h-0 flex-col border-r border-[var(--rule)] px-3 pb-3">
      <GitHubRailControls {...controls} unread={unread} starFormat={starFormat} />
      <div className="gn-caption flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] py-2 text-[var(--ink-muted)]">
        <span>{description}</span>
        {board !== 'tracked' && <button type="button" className="gn-github-button" disabled={pending}
          onClick={onRefresh}>{t('github.refreshTheList')}</button>}
      </div>
      <div data-github-list-state={listPending ? 'pending' : result?.state ?? board}>
        <GitHubStatusNotice result={result} onOpenPatSettings={onOpenPatSettings}
          loadingOrEmpty={loadingText} />
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={listScrollRef} aria-label={t('github.warehouseResults')} className="gn-editorial-scroll min-h-0 flex-1 overflow-y-auto">
          {!listPending && isEmpty && (
            <p className="gn-caption px-1 py-6 text-[var(--ink-muted)]">
              {t(board === 'tracked' ? 'github.addLocalTrackingInRepository' : 'github.thereIsNoMatchingRepository')}
            </p>
          )}
          {repos.map((repo, index) => <GitHubRepositoryRow key={repo.name} repo={repo} board={board} index={index}
            selected={selected?.name === repo.name} onSelect={() => setSelection(repo.name)} starFormat={starFormat}
            unreadReleases={board === 'tracked' ? tracksByName.get(repo.name.toLowerCase())?.unread.length ?? 0 : 0} />)}
        </div>
        <ScrollToTopButton scrollRef={listScrollRef} resetKey={board + ':' + selection} />
      </div>
    </aside>
  )
}
