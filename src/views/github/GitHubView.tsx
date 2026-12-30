import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Tag } from 'lucide-react'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubTrack } from '@/contracts/github'
import type { GitHubReleaseHighlight } from '@/contracts/r23'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { GitHubRepoReaderPane } from './GitHubRepoReaderPane'
import { GitHubFailure } from './GitHubStatusNotice'
import { GitHubRepositoryRail } from './GitHubRepositoryRail'
import { githubRequest, useGitHubData } from './github-data'
import { useI18n } from '@/i18n/useI18n'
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
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]"><Tag size={14} aria-hidden />{t('r23.github.releaseStrip')}</span>
      {items.slice(0, 4).map((item) => (
        <EditorialButton key={item.key} type="button" variant="link" className="max-w-full text-left text-[var(--accent)] underline [overflow-wrap:anywhere]" onClick={() => onOpenRepo(item.key)}>
          {item.fullName} · {item.tag}
        </EditorialButton>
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

const emptyRepos: GitHubRepo[] = []

export function GitHubView({ language, topic, collapsed, suppressed, settings, onOpenPatSettings, onSelectTopic }: Props) {
  const { t } = useI18n()
  const [board, setBoard] = useState<GitHubBoard>(()=>sessionStorage.getItem('gn-search-repo')?'tracked':'trending')
  const [period, setPeriod] = useState<GitHubQuery['period']>('daily')
  const [days, setDays] = useState<GitHubQuery['days']>(30)
  const [hideGuides, setHideGuides] = useState(false)
  const [form, setForm] = useState({ keyword: '', minStars: '' })
  const [formErrors, setFormErrors] = useState<{ keyword?: string; minStars?: string }>({})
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
  const [trackAttempt, setTrackAttempt] = useState(0)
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
    setTracksLoading(true)
    setTrackError('')
    void githubRequest<GitHubTrack[]>({ op: 'tracks' }).then((next) => {
      if (active) setTracks(next)
    }).catch(() => {
      if (active) setTrackError(t('github.unableToReadLocalTrace'))
    }).finally(() => {
      if (active) setTracksLoading(false)
    })
    return () => { active = false }
  }, [t, trackAttempt])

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
    const keyword = form.keyword.trim()
    const minStars = Number(form.minStars || 0)
    if (!Number.isInteger(minStars) || minStars < 0 || minStars > 1000000) {
      setFormErrors({ minStars: t('r31.github.badStars') })
      return
    }
    // A language or field picked in the sidebar is a search of its own.
    if (!keyword && !minStars && !language && !topic) {
      setFormErrors({ keyword: t('r31.github.needKeyword') })
      return
    }
    setFormErrors({})
    setSearch({ keyword, minStars })
    changeBoard('search')
  }
  const listPending = board === 'tracked' ? tracksLoading : pending
  const listIsEmpty = board === 'tracked' ? !trackError && repos.length === 0 : result?.data?.length === 0
  const unread = tracks.reduce((sum, item) => sum + item.unread.length, 0)
  /** The reading pane has no repository: say what happened to the list and what to do next. */
  const renderListState = () => {
    if (listPending) return <PaneState kind="loading" title={t('github.loadingWarehouse')} />
    if (board === 'tracked') {
      return trackError
        ? <PaneState kind="error" title={trackError} action={
          <EditorialButton size="md" variant="primary" onClick={() => setTrackAttempt((attempt) => attempt + 1)}>{t('common.retry')}</EditorialButton>}>
          {t('r31.state.localReadHint')}
        </PaneState>
        : <PaneState kind="empty" title={t('github.localTracking')} action={
          <EditorialButton size="md" variant="primary" onClick={() => changeBoard('trending')}>{t('r42.board.openTrending')}</EditorialButton>}>
          {t('github.addLocalTrackingInRepository')}
        </PaneState>
    }
    if (!result?.data) {
      return <GitHubFailure title={t('r31.github.listFailed')} problem={result?.problem} onRetry={() => setRevision((value) => value + 1)} />
    }
    return <PaneState kind="empty" title={t('github.thereIsNoMatchingRepository')} action={board === 'trending'
      ? <EditorialButton size="md" variant="primary" onClick={() => setRevision((value) => value + 1)}>{t('common.retry')}</EditorialButton>
      : <EditorialButton size="md" variant="primary" onClick={() => changeBoard('trending')}>{t('r42.board.openTrending')}</EditorialButton>} />
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
    <ReleaseHighlightsStrip onOpenRepo={(key) => { setBoard('tracked'); setSelection(key) }} />
    <SplitWorkspace collapsed={collapsed} mainAriaLabel={t('github.githubWarehouseIntensiveReadingArea')}
      rail={<GitHubRepositoryRail
        controls={{ board, period, days, hideGuides, form, formErrors, submitSearch, setForm: (next) => { setForm(next); setFormErrors({}) }, changeBoard, setPeriod, setDays, setHideGuides, setRevision }}
        topic={topic} repos={repos} selected={selected} selection={selection} setSelection={setSelection} tracksByName={tracksByName}
        unread={unread} pending={pending} listPending={listPending} isEmpty={listIsEmpty} result={result}
        trackError={board === 'tracked' ? trackError || undefined : undefined} onOpenPatSettings={onOpenPatSettings} />}
      main={selected ? <GitHubRepoReaderPane key={selected.name} repo={selected} track={track}
        settings={settings} suppressed={suppressed} onTrack={changeTrack} onSelectTopic={onSelectTopic}
        onOpenPatSettings={onOpenPatSettings} /> :
        <div className="gn-github-paper">{renderListState()}</div>}
    />
    </div>
  )
}
