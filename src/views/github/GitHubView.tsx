import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Search, Sparkles } from 'lucide-react'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubTrack } from '@/contracts/github'
import type { GitHubReleaseHighlight } from '@/contracts/r23'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { GitHubRepoReaderPane } from './GitHubRepoReaderPane'
import { GitHubStatusNotice } from './GitHubStatusNotice'
import { githubRequest, useGitHubData } from './github-data'
import { useI18n } from '@/i18n/useI18n'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { getR23Bridge } from '@/platform/r23-bridge'

/** 追踪仓库新 Release 聚合提示条（无玻璃、Zero-AI 只读）。 */
function ReleaseHighlightsStrip({ onOpenRepo }: { onOpenRepo: (key: string) => void }) {
  const { t } = useI18n()
  const [items, setItems] = useState<GitHubReleaseHighlight[]>([])
  useEffect(() => {
    const bridge = getR23Bridge()
    if (!bridge?.github?.releaseHighlights) return
    let active = true
    bridge.github.releaseHighlights().then((list) => {
      if (active) setItems(Array.isArray(list) ? list : [])
    }).catch(() => { if (active) setItems([]) })
    return () => { active = false }
  }, [])
  if (items.length === 0) return null
  return (
    <div role="status" data-github-release-strip className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-1.5 gn-caption text-[var(--ink-muted)]">
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]"><Sparkles size={12} aria-hidden />{t('r23.github.releaseStrip')}</span>
      {items.slice(0, 4).map((item) => (
        <button key={item.key} type="button" className="max-w-full cursor-pointer text-left text-[var(--accent)] underline [overflow-wrap:anywhere]" onClick={() => onOpenRepo(item.key)}>
          {item.fullName} · {item.tag}
        </button>
      ))}
    </div>
  )
}

interface Props {
  language: string
  topic: string
  collapsed: boolean
  suppressed: boolean
  settings: DesktopSettingsV1
  onOpenPatSettings?: () => void
  onSelectTopic?: (topicId: string) => void
}

const boards = [
  ['trending', 'github.soaringHotList'], ['new', 'github.risingStarHotStyle'], ['all', 'github.allTimeList'],
  ['active', 'github.recentlyActive'], ['tracked', 'github.localTracking'],
] as const
const trendPeriods = [['daily', 'github.today'], ['weekly', 'github.thisWeek'], ['monthly', 'github.thisMonth']] as const
const starPeriods = [[1, 'github.1Day'], [7, 'github.1Week'], [30, 'github.january'], [180, 'github.halfAYear'], [365, 'github.1Year']] as const
const emptyRepos: GitHubRepo[] = []

export function GitHubView({ language, topic, collapsed, suppressed, settings, onOpenPatSettings, onSelectTopic }: Props) {
  const { t, locale } = useI18n()
  const starFormat = useMemo(() => new Intl.NumberFormat(locale), [locale])
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const [board, setBoard] = useState<GitHubBoard>(()=>sessionStorage.getItem('gn-search-repo')?'tracked':'trending')
  const [period, setPeriod] = useState<GitHubQuery['period']>('daily')
  const [days, setDays] = useState<GitHubQuery['days']>(30)
  const [hideGuides, setHideGuides] = useState(false)
  const [form, setForm] = useState({ keyword: '', minStars: '' })
  const [search, setSearch] = useState({ keyword: '', minStars: 0 })
  const [revision, setRevision] = useState(0)
  const [selection, setSelection] = useState(()=>sessionStorage.getItem('gn-search-repo')??'')
  useEffect(()=>{
    function openRepo(){
      const target=sessionStorage.getItem('gn-search-repo')
      if(!target) return
      sessionStorage.removeItem('gn-search-repo')
      setBoard('tracked')
      setSelection(target)
    }
    openRepo()
    window.addEventListener('gn-search-repo',openRepo)
    return ()=>window.removeEventListener('gn-search-repo',openRepo)
  },[])
  const [tracks, setTracks] = useState<GitHubTrack[]>([])
  const [trackError, setTrackError] = useState('')
  const [tracksLoading, setTracksLoading] = useState(true)

  const request = useMemo(() => board === 'tracked' ? null : ({
    op: 'list' as const, query: {
      board, period, days, language, topic, hideGuides,
      keyword: board === 'search' ? search.keyword : '',
      minStars: board === 'search' ? search.minStars : 0,
    },
  }), [board, period, days, language, topic, hideGuides, search])
  const { result, pending } = useGitHubData<GitHubRepo[]>(request, revision)
  useEffect(() => {
    let active = true
    void githubRequest<GitHubTrack[]>({ op: 'tracks' }).then((next) => {
      if (active) setTracks(next)
    }).catch(() => {
      if (active) setTrackError(t('github.unableToReadLocalTrace'))
    }).finally(() => {
      if (active) setTracksLoading(false)
    })
    return () => { active = false }
  }, [t])

  const tracksByName = useMemo(() => new Map(tracks.map((track) => [track.repo.name.toLowerCase(), track])), [tracks])
  const repos = board === 'tracked' ? tracks.map((track) => track.repo) : result?.data ?? emptyRepos
  const selected = repos.find((repo) => repo.name.toLowerCase() === selection.toLowerCase()) ?? repos[0]
  const track = selected ? tracksByName.get(selected.name.toLowerCase()) : undefined
  const changeTrack = (change: GitHubTrack | null, name: string) => {
    setTracks((current) => {
      const others = current.filter((item) => item.repo.name.toLowerCase() !== name.toLowerCase())
      return change ? [...others, change].sort((a, b) => a.repo.name.localeCompare(b.repo.name)) : others
    })
  }

  function changeBoard(next: GitHubBoard) {
    setBoard(next)
    setRevision(0)
  }
  function submitSearch(event: FormEvent) {
    event.preventDefault()
    setSearch({ keyword: form.keyword.trim(), minStars: Math.max(0, Math.floor(Number(form.minStars) || 0)) })
    changeBoard('search')
  }
  const listPending = board === 'tracked' ? tracksLoading : pending
  const listIsEmpty = board === 'tracked' ? !trackError && repos.length === 0 : result?.data?.length === 0
  const unread = tracks.reduce((sum, item) => sum + item.unread.length, 0)
  const description = board === 'new' ? t('github.filterByCreationDateCumulative')
    : board === 'active' ? t('github.pushedInThePast30')
      : board === 'all' ? t('github.cumulativeStarDescendingOrder') : board === 'search' ? t('github.warehouseSearchCumulativeStarDescending')
        : board === 'trending' ? (topic ? t('github.githubTrendingMatchFieldsBy') : t('github.githubTrendingStarIncrementFor'))
          : t('github.tagsNotesAndTrendsAre')
  const renderRepositoryList = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={listScrollRef} aria-label={t('github.warehouseResults')} className="gn-editorial-scroll min-h-0 flex-1 overflow-y-auto">
      {!listPending && listIsEmpty &&
        <p className="gn-caption px-1 py-6 text-[var(--ink-muted)]">{board === 'tracked' ? t('github.addLocalTrackingInRepository') : t('github.thereIsNoMatchingRepository')}</p>}
      {repos.map((repo, index) => {
        const unreadReleases = board === 'tracked' ? tracksByName.get(repo.name.toLowerCase())?.unread.length ?? 0 : 0
        return <button type="button" key={repo.name} data-github-repo={repo.name} aria-pressed={selected?.name === repo.name}
          onClick={() => setSelection(repo.name)} className="gn-github-repo w-full border-b border-[var(--rule)] px-2 py-3 text-left">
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
      })}
    </div>
    <ScrollToTopButton scrollRef={listScrollRef} resetKey={board + ':' + selection} />
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
    <ReleaseHighlightsStrip onOpenRepo={(key) => { setBoard('tracked'); setSelection(key) }} />
    <SplitWorkspace collapsed={collapsed} mainAriaLabel={t('github.githubWarehouseIntensiveReadingArea')}
      rail={
        <aside aria-label={t('github.githubRepositoryList')} className="flex h-full min-h-0 flex-col border-r border-[var(--rule)] px-3 pb-3">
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
          <div className="gn-caption flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] py-2 text-[var(--ink-muted)]">
            <span>{description}</span>
            {board !== 'tracked' && <button type="button" className="gn-github-button" disabled={pending}
              onClick={() => setRevision((value) => value + 1)}>{t('github.refreshTheList')}</button>}
          </div>
          <div data-github-list-state={listPending ? 'pending' : result?.state ?? board}>
            <GitHubStatusNotice result={result} onOpenPatSettings={onOpenPatSettings}
              loadingOrEmpty={listPending ? (repos.length ? t('github.checkingForUpdates') : t('github.readingRepository')) : board === 'tracked' ? trackError || undefined : undefined} />
          </div>
          {renderRepositoryList()}
        </aside>
      }
      main={selected ? <GitHubRepoReaderPane key={selected.name} repo={selected} track={track}
        settings={settings} suppressed={suppressed} onTrack={changeTrack} onSelectTopic={onSelectTopic}
        onOpenPatSettings={onOpenPatSettings} /> :
        <div className="gn-github-paper grid place-items-center p-8">
          <p className="gn-body text-[var(--ink-muted)]">{listPending ? t('github.loadingWarehouse') : t('github.selectARepositoryToOpen')}</p>
        </div>}
    />
    </div>
  )
}
