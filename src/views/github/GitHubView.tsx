import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { GitHubBoard, GitHubQuery, GitHubRepo, GitHubTrack } from '@/contracts/github'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { GitHubRepoReaderPane } from './GitHubRepoReaderPane'
import { githubRequest, useGitHubData } from './github-data'

const boards = [
  ['trending', '飙升热榜'], ['new', '新星爆款'], ['all', '历史总榜'],
  ['active', '近期活跃'], ['tracked', '本地追踪'],
] as const
const trendPeriods = [['daily', '今日'], ['weekly', '本周'], ['monthly', '本月']] as const
const starPeriods = [[1, '1天'], [7, '1周'], [30, '1月'], [180, '半年'], [365, '1年']] as const
const starFormat = new Intl.NumberFormat('zh-CN')
const emptyRepos: GitHubRepo[] = []

interface Props {
  language: string
  topic: string
  collapsed: boolean
  suppressed: boolean
  settings: DesktopSettingsV1
  onSources: () => void
}

export function GitHubView({ language, topic, collapsed, suppressed, settings, onSources }: Props) {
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
      if (active) setTrackError('无法读取本地追踪。')
    }).finally(() => {
      if (active) setTracksLoading(false)
    })
    return () => { active = false }
  }, [])

  const repos = board === 'tracked' ? tracks.map((track) => track.repo) : result?.data ?? emptyRepos
  const selected = repos.find((repo) => repo.name.toLowerCase() === selection.toLowerCase()) ?? repos[0]
  const track = tracks.find((item) => item.repo.name.toLowerCase() === selected?.name.toLowerCase())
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
  const listMessage = board === 'tracked' ? trackError : result?.message
  const unread = tracks.reduce((sum, item) => sum + item.unread.length, 0)
  const isStale = result?.state === 'stale' && Boolean(result?.data)
  const description = board === 'new' ? '按创建日期筛选 · 累计 Star 降序'
    : board === 'active' ? '近 30 天有推送 · 至少 1,000 Star'
      : board === 'all' ? '累计 Star 降序' : board === 'search' ? '仓库搜索 · 累计 Star 降序'
        : board === 'trending' ? (topic ? 'GitHub Trending · 按名称与简介匹配领域' : 'GitHub Trending · 所选时段 Star 增量')
          : '标签、备注和趋势仅存本机'
  return (
    <SplitWorkspace collapsed={collapsed} mainAriaLabel="GitHub 仓库精读区"
      rail={
        <aside aria-label="GitHub 仓库列表" className="flex h-full min-h-0 flex-col border-r border-[var(--rule)] px-3 pb-3">
          <form className="flex gap-1.5 pt-1" onSubmit={submitSearch}>
            <input aria-label="搜索 GitHub 仓库" placeholder="仓库关键词" maxLength={120}
              value={form.keyword} onChange={(event) => setForm({ ...form, keyword: event.target.value })}
              className="gn-github-input min-w-0 flex-1" />
            <input aria-label="最低 Star" title="最低 Star" placeholder="最低 Star" type="number" min={0} max={1000000}
              value={form.minStars} onChange={(event) => setForm({ ...form, minStars: event.target.value })}
              className="gn-github-input w-[78px] min-w-0" />
            <button type="submit" className="gn-github-button" aria-label="提交 GitHub 搜索"><Search size={15} aria-hidden /></button>
          </form>
          <div role="group" aria-label="GitHub 榜单" className="mt-3 flex flex-wrap gap-1">
            {boards.map(([key, label]) => (
              <button type="button" key={key} className="gn-github-filter px-2 py-1.5" aria-pressed={board === key}
                onClick={() => changeBoard(key)}>{label}{key === 'tracked' && unread > 0 ? ' · ' + unread : ''}</button>
            ))}
          </div>
          <div role="group" aria-label="GitHub 榜单筛选" className="mt-2 flex flex-wrap items-center gap-1">
            {board === 'trending' && trendPeriods.map(([key, label]) => (
              <button type="button" key={key} className="gn-github-filter px-2 py-1" aria-pressed={period === key}
                onClick={() => { setPeriod(key); setRevision(0) }}>{label}</button>
            ))}
            {board === 'new' && starPeriods.map(([key, label]) => (
              <button type="button" key={key} className="gn-github-filter px-2 py-1" aria-pressed={days === key}
                onClick={() => { setDays(key); setRevision(0) }}>{label}</button>
            ))}
            {board === 'all' && <label className="gn-caption flex items-center gap-2 px-1 py-1">
              <input type="checkbox" checked={hideGuides} onChange={(event) => { setHideGuides(event.target.checked); setRevision(0) }} />
              过滤教程/合集库
            </label>}
          </div>
          <div className="gn-caption flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] py-2 text-[var(--ink-muted)]">
            <span>{description}</span>
            {board !== 'tracked' && <button type="button" className="gn-github-button" disabled={pending}
              onClick={() => setRevision((value) => value + 1)}>刷新榜单</button>}
          </div>
          <div role="status" className="gn-caption text-[var(--ink-muted)]" data-github-list-state={listPending ? 'pending' : result?.state ?? board}>
            {listPending && <p className="px-1 py-2">{repos.length ? '正在检查更新…' : '正在读取仓库…'}</p>}
            {(listMessage || isStale) && <p className="px-1 py-2">{isStale && '正在显示缓存。'}{listMessage}
              {board !== 'tracked' && listMessage && <button type="button" onClick={onSources}
                className="ml-1 cursor-pointer text-[var(--accent)] underline">信源管理</button>}
            </p>}
          </div>
          <div aria-label="仓库结果" className="gn-editorial-scroll min-h-0 flex-1 overflow-y-auto">
            {!listPending && !repos.length && !listMessage &&
              <p className="gn-caption px-1 py-6 text-[var(--ink-muted)]">{board === 'tracked' ? '在仓库精读中添加本地追踪。' : '没有匹配的仓库。'}</p>}
            {repos.map((repo, index) => (
              <button type="button" key={repo.name} data-github-repo={repo.name} aria-pressed={selected?.name === repo.name}
                onClick={() => setSelection(repo.name)} className="gn-github-repo w-full border-b border-[var(--rule)] px-2 py-3 text-left">
                <span className="gn-ui flex min-w-0 items-baseline gap-2">
                  {board !== 'tracked' && <span className="gn-caption w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">{index + 1}</span>}
                  <strong className="min-w-0 truncate" title={repo.name}>{repo.name}</strong>
                </span>
                {repo.description && <span className="gn-caption mt-1 line-clamp-2 text-[var(--ink-muted)]">{repo.description}</span>}
                <span className="gn-caption mt-1 flex flex-wrap gap-x-2 text-[var(--ink-subtle)]">
                  {repo.language && <span>{repo.language}</span>}<span>★ {starFormat.format(repo.stars)}</span>
                  {board === 'trending' && repo.gain !== undefined && <strong className="text-[var(--accent)]">+{starFormat.format(repo.gain)} stars</strong>}
                  {board === 'tracked' && (tracks[index]?.unread.length ?? 0) > 0 && <strong className="text-[var(--accent)]">新版本 {tracks[index].unread.length}</strong>}
                </span>
              </button>
            ))}
          </div>
        </aside>
      }
      main={selected ? <GitHubRepoReaderPane key={selected.name} repo={selected} track={track}
        settings={settings} suppressed={suppressed} onTrack={changeTrack} /> :
        <div className="gn-github-paper grid place-items-center p-8">
          <p className="gn-body text-[var(--ink-muted)]">{listPending ? '正在载入仓库…' : '选择仓库以打开精读。'}</p>
        </div>}
    />
  )
}
