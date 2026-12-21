import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Sparkles } from 'lucide-react'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubTrack } from '@/contracts/github'
import type { GitHubReleaseHighlight } from '@/contracts/r23'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { GitHubRepoReaderPane } from './GitHubRepoReaderPane'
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

const emptyRepos: GitHubRepo[] = []

export function GitHubView({ language, topic, collapsed, suppressed, settings, onOpenPatSettings, onSelectTopic }: Props) {
  const { t } = useI18n()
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
  return (
    <div className="flex h-full min-h-0 flex-col">
    <ReleaseHighlightsStrip onOpenRepo={(key) => { setBoard('tracked'); setSelection(key) }} />
    <SplitWorkspace collapsed={collapsed} mainAriaLabel={t('github.githubWarehouseIntensiveReadingArea')}
      rail={<GitHubRepositoryRail
        controls={{ board, period, days, hideGuides, form, setForm, submitSearch, changeBoard, setPeriod, setDays, setHideGuides, setRevision }}
        topic={topic} repos={repos} selected={selected} selection={selection} setSelection={setSelection} tracksByName={tracksByName}
        unread={unread} pending={pending} listPending={listPending} isEmpty={listIsEmpty} result={result}
        trackError={board === 'tracked' ? trackError || undefined : undefined} onOpenPatSettings={onOpenPatSettings} />}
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
