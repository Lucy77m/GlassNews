import { HistoryGuideCard } from '@/components/pulse/HistoryGuideCard'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Download,
  GitBranch,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { EntityProfileResult } from '@/contracts/r23'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getR23Bridge } from '@/platform/r23-bridge'
import { updateSettings } from '@/settings/store'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'
import {
  suggestHotEntities,
  type RecentEntityCluster,
} from '@/core/entity-extract-pure'

export interface EntityArchiveWorkspaceProps {
  onExplore?: () => void
  initialEntity?: string
  candidateEntities?: string[]
  recentClusters?: readonly RecentEntityCluster[]
  revision?: number
  rightRailCollapsed?: boolean
  onSelectTopic?: (topicId: string) => void
  onToast?: (message: string) => void
}

/* i18n-exempt-start: exported Markdown brief uses fixed structural headings */
function buildEntityBrief(profile: EntityProfileResult): string {
  const lines: string[] = [`# ${profile.entity} · ${profile.days}d 实体全景简报`, '']
  lines.push(`- 生成时间：${profile.generatedAt}`)
  lines.push(`- 关联议题：${profile.topicCount}，独立来源：${profile.sourceCount}`)
  lines.push('')
  if (profile.topics.length > 0) {
    lines.push('## 关联议题')
    for (const topic of profile.topics.slice(0, 20)) {
      lines.push(`- [${topic.heatIndex}] ${topic.headline}（${topic.sourceCount} 源）`)
    }
    lines.push('')
  }
  const { rumors } = profile
  lines.push('## 传闻核验账本')
  lines.push(`- 待证 ${rumors.unverified} · 已实锤 ${rumors.confirmed} · 已辟谣 ${rumors.debunked} · 争议 ${rumors.disputed}`)
  lines.push('')
  const { differences } = profile
  lines.push('## 报道差异汇总')
  lines.push(`- 合计 ${differences.total}（数值 ${differences.numeric} · 日期 ${differences.date} · 状态 ${differences.status}）`)
  for (const sample of differences.samples.slice(0, 10)) {
    lines.push(`- ${sample.headline}：${sample.summary}`)
  }
  lines.push('')
  lines.push('## 覆盖与中外温差')
  lines.push(`- 平均盲点维度：${profile.coverage.averageBlindspotCount}`)
  lines.push(`- 中外温差：${profile.coverage.averageTemperatureGap}`)
  lines.push(`- 中文均值 ${profile.coverage.cnSentimentAvg} · 英文均值 ${profile.coverage.enSentimentAvg}`)
  lines.push('')
  if (profile.githubRepos.length > 0) {
    lines.push('## 关联 GitHub 仓库')
    for (const repo of profile.githubRepos) lines.push(`- ${repo.fullName}`)
    lines.push('')
  }
  return lines.join('\n')
}
/* i18n-exempt-end */

function DailyHeatChart({ profile }: { profile: EntityProfileResult }) {
  const width = 520
  const height = 96
  const { points, max } = useMemo(() => {
    const daily = profile.daily
    const highest = Math.max(1, ...daily.map((point) => point.heat))
    if (daily.length <= 1) return { points: `${width / 2},${height / 2}`, max: highest }
    const step = width / (daily.length - 1)
    return {
      points: daily
        .map((point, index) => `${index * step},${height - (point.heat / highest) * (height - 8) - 4}`)
        .join(' '),
      max: highest,
    }
  }, [profile])
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-hidden className="h-24 w-full text-[var(--accent)]">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
      <text x={4} y={12} className="fill-[var(--ink-subtle)] text-[12px]">max {max}</text>
    </svg>
  )
}

/**
 * 实体 30 天全景档案（无玻璃 65/35 工作区）：Zero-AI 确定性聚合关联议题时间轴、
 * 每日热度内联 SVG、传闻账本、报道差异、覆盖盲点与中外温差、关联仓库与选题单。
 */
export function EntityArchiveWorkspace({
  onExplore, initialEntity,
  candidateEntities,
  recentClusters,
  revision,
  rightRailCollapsed,
  onSelectTopic,
  onToast,
}: EntityArchiveWorkspaceProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState(initialEntity ?? '')
  const [entity, setEntity] = useState(initialEntity ?? '')
  const [days, setDays] = useState<7 | 30>(30)
  const [profile, setProfile] = useState<EntityProfileResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const mountedRef = useRef(true)
  const [prevInitial, setPrevInitial] = useState(initialEntity)
  const hotEntities = useMemo(
    () => suggestHotEntities(recentClusters ?? [], { nowMs: Date.now(), days: 7, limit: 8 }),
    [recentClusters],
  )
  const candidateChips = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of [...(candidateEntities ?? []), ...hotEntities]) {
      const name = raw.trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      out.push(name)
    }
    return out
  }, [candidateEntities, hotEntities])

  // 渲染期同步 prop 变更（替代「effect 里改 state」与随之而来的 effect 链）
  if (initialEntity && initialEntity !== prevInitial) {
    setPrevInitial(initialEntity)
    setQuery(initialEntity)
    setEntity(initialEntity)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const load = useCallback(async (target: string, nextDays: 7 | 30) => {
    const name = target.trim()
    if (!name) {
      setProfile(null)
      setError('')
      return
    }
    const bridge = getR23Bridge()
    if (!bridge?.entityProfile?.get) {
      setError(t('r23.entity.unavailable'))
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await bridge.entityProfile.get({ entity: name, days: nextDays })
      if (!mountedRef.current) return
      setProfile(result)
    } catch {
      if (mountedRef.current) setError(t('r23.entity.unavailable'))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (!entity) return
    void load(entity, days)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, days, revision])

  const submitSearch = () => {
    const name = query.trim()
    if (!name) return
    setEntity(name)
  }

  const selectEntity = (name: string) => {
    const clean = name.trim()
    if (!clean) return
    setQuery(clean)
    setEntity(clean)
  }

  const renderEntityChips = () => {
    if (candidateChips.length === 0) return null
    const hasCandidates = (candidateEntities?.length ?? 0) > 0
    return (
      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        {hasCandidates && (
          <div className="space-y-1.5">
            <p className="gn-meta font-semibold text-[var(--ink-subtle)]">{t('r23.entity.candidates')}</p>
            <div className="flex flex-wrap gap-1.5">
              {(candidateEntities ?? []).map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => selectEntity(name)}
                  className={cn(
                    'gn-meta cursor-pointer rounded-[var(--r-xs)] border px-2 py-1 transition-colors',
                    entity === name
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                  )}
                >{name}</button>
              ))}
            </div>
          </div>
        )}
        {hotEntities.length > 0 && (
          <div className="space-y-1.5">
            <p className="gn-meta font-semibold text-[var(--ink-subtle)]">{t('r23.entity.hotEntities')}</p>
            <div className="flex flex-wrap gap-1.5">
              {hotEntities.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => selectEntity(name)}
                  className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                >{name}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  const exportBrief = async () => {
    if (!profile) return
    const result = await saveGeneratedFile(
      `glassnews-entity-${profile.entity.replace(/[^\w\u4e00-\u9fff-]+/g, '-').slice(0, 40)}.md`,
      buildEntityBrief(profile),
    )
    if (result === 'canceled') return
    if (result === 'failed') return onToast?.(t('r21.export.failed'))
    onToast?.(t('r23.entity.exported'))
  }

  const addToMainline = () => {
    if (!profile) return
    updateSettings((prev) => {
      const current = prev.reading.spotlightKeywords ?? []
      const keyword = profile.entity.trim()
      const next = keyword && !current.includes(keyword) ? [...current, keyword] : current
      return { ...prev, reading: { ...prev.reading, spotlightKeywords: next } }
    })
    onToast?.(t('r23.entity.addMainlineToast', { entity: profile.entity }))
  }

  const renderEntitySearch = () => (
    <RailColumn ariaLabel={t('r23.entity.title')}>
      <div className="space-y-3">
        <div className="gn-watchlist-search">
          <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') submitSearch() }}
            placeholder={t('r23.entity.searchPlaceholder')}
            aria-label={t('r23.entity.searchAria')}
            className="gn-watchlist-search-input"
          />
          {query && (
            <button type="button" aria-label={t('common.close')} onClick={() => setQuery('')} className="gn-icon-btn size-5">
              <X size={12} aria-hidden />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <EditorialButton variant="primary" size="sm" icon={<Search size={13} />} onClick={submitSearch}>
            {t('r23.entity.search')}
          </EditorialButton>
          <div className="gn-pill-strip" role="group" aria-label={t('r23.entity.days30')}>
            {([7, 30] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                onClick={() => setDays(value)}
                className={days === value ? 'gn-filter-pill gn-filter-pill-active' : 'gn-filter-pill'}
              >
                {value === 7 ? t('r23.entity.days7') : t('r23.entity.days30')}
              </button>
            ))}
          </div>
        </div>
        {renderEntityChips()}

        {profile && profile.topicCount > 0 && (
          <div className="space-y-2 border-t border-[var(--rule)] pt-3">
            <p className="font-editorial gn-subtitle font-semibold text-[var(--ink)]">{profile.entity}</p>
            <p className="gn-meta text-[var(--ink-muted)]">
              {t('r23.entity.topicCount', { count: profile.topicCount })} · {t('r23.entity.sourceCount', { count: profile.sourceCount })}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <EditorialButton variant="secondary" size="sm" icon={<Download size={13} />} onClick={exportBrief}>
                {t('r23.entity.exportBrief')}
              </EditorialButton>
              <EditorialButton variant="secondary" size="sm" icon={<Sparkles size={13} />} onClick={addToMainline}>
                {t('r23.entity.addMainline')}
              </EditorialButton>
              <AddToDossierButton
                itemKind="note"
                entityId={`entity:${profile.entity}`}
                title={`${profile.entity} · ${t('r23.entity.title')}`}
                excerpt={`${t('r23.entity.topicCount', { count: profile.topicCount })} / ${t('r23.entity.sourceCount', { count: profile.sourceCount })}`}
                compact
                onAdded={() => onToast?.(t('r23.entity.exported'))}
              />
            </div>
            <p className="gn-meta text-[var(--ink-subtle)]">{t('r23.entity.generatedAt', { time: formatRelativeTimeZh(profile.generatedAt) })}</p>
          </div>
        )}
      </div>
    </RailColumn>
  )

  const rail = (
    renderEntitySearch()
  )

  const entityGuide = <HistoryGuideCard kind="entity" action={onExplore ? "front" : "search"} onAction={onExplore ?? (() => inputRef.current?.focus())} />
  const renderEntityProfile = () => (
    <div className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 pt-6 lg:px-10">
      {!entity ? (
        entityGuide
      ) : loading && !profile ? (
        <p className="gn-caption inline-flex items-center gap-2 text-[var(--ink-subtle)]">
          <Loader2 size={14} className="animate-spin" aria-hidden /> {t('r23.entity.loading')}
        </p>
      ) : error ? (
        <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-6 text-center">
          <p role="alert" className="gn-caption text-[var(--ink)]">{error}</p>
          <div className="mt-2 flex justify-center">
            <EditorialButton variant="secondary" size="sm" icon={<RefreshCw size={13} />} onClick={() => void load(entity, days)}>
              {t('common.retry')}
            </EditorialButton>
          </div>
        </div>
      ) : profile?.topicCount === 0 ? entityGuide : profile ? (
        <div className="mx-auto max-w-[860px] space-y-6">
          <header className="space-y-1 border-b border-[var(--rule)] pb-4">
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{profile.entity}</h1>
            <p className="gn-meta text-[var(--ink-muted)]">{profile.aliases.join(' · ')}</p>
          </header>

          <section aria-label={t('r23.entity.dailyHeat')} className="space-y-1">
            <h2 className="gn-meta font-semibold uppercase tracking-wide text-[var(--ink-subtle)]">{t('r23.entity.dailyHeat')}</h2>
            <DailyHeatChart profile={profile} />
          </section>

          <section aria-label={t('r23.entity.topics')} className="space-y-2">
            <h2 className="gn-ui font-semibold text-[var(--ink)]">{t('r23.entity.topics')}</h2>
            {profile.topics.length === 0 ? (
              <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-4 text-center text-[var(--ink-subtle)]">
                {t('r23.entity.noTopics')}
              </p>
            ) : (
              <ol className="space-y-1.5">
                {profile.topics.map((topic) => (
                  <li key={topic.topicId} className="flex items-center gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelectTopic?.(topic.topicId)}>
                      <span className="gn-ui block truncate font-medium text-[var(--ink)]">{topic.headline}</span>
                      <span className="gn-meta text-[var(--ink-muted)]">
                        {topic.category ? `${topic.category} · ` : ''}{t('r23.entity.sourceCount', { count: topic.sourceCount })} · {formatRelativeTimeZh(topic.updatedAt)}
                      </span>
                    </button>
                    <span className="gn-meta shrink-0 rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono tabular-nums text-[var(--accent)]">{Math.round(topic.heatIndex)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section aria-label={t('r23.entity.rumorLedger')} className="space-y-2">
            <h2 className="gn-ui inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"><ShieldAlert size={14} aria-hidden />{t('r23.entity.rumorLedger')}</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([
                ['r23.entity.rumorUnverified', profile.rumors.unverified],
                ['r23.entity.rumorConfirmed', profile.rumors.confirmed],
                ['r23.entity.rumorDebunked', profile.rumors.debunked],
                ['r23.entity.rumorDisputed', profile.rumors.disputed],
              ] as Array<[I18nKey, number]>).map(([key, value]) => (
                <div key={key} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
                  <p className="gn-section-title font-mono tabular-nums text-[var(--ink)]">{value}</p>
                  <p className="gn-meta text-[var(--ink-muted)]">{t(key, { count: value })}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label={t('r23.entity.differences')} className="space-y-2">
            <h2 className="gn-ui inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"><Layers size={14} aria-hidden />{t('r23.entity.differences')}</h2>
            <p className="gn-caption text-[var(--ink-muted)]">
              {t('r23.entity.diffSummary', { total: profile.differences.total, numeric: profile.differences.numeric, date: profile.differences.date, status: profile.differences.status })}
            </p>
            {profile.differences.samples.slice(0, 6).map((sample) => (
              <p key={`${sample.topicId}|${sample.summary}`} className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)]">
                {sample.headline}：{sample.summary}
              </p>
            ))}
          </section>

          <section aria-label={t('r23.entity.coverage')} className="space-y-2">
            <h2 className="gn-ui font-semibold text-[var(--ink)]">{t('r23.entity.coverage')}</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label={t('r23.entity.blindspotAvg', { count: profile.coverage.averageBlindspotCount })} />
              <Stat label={t('r23.entity.tempGap', { score: profile.coverage.averageTemperatureGap })} />
              <Stat label={t('r23.entity.cnSentiment', { score: profile.coverage.cnSentimentAvg })} />
              <Stat label={t('r23.entity.enSentiment', { score: profile.coverage.enSentimentAvg })} />
            </div>
          </section>

          {profile.githubRepos.length > 0 && (
            <section aria-label={t('r23.entity.github')} className="space-y-2">
              <h2 className="gn-ui inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]"><GitBranch size={14} aria-hidden />{t('r23.entity.github')}</h2>
              <ul className="flex flex-wrap gap-1.5">
                {profile.githubRepos.map((repo) => (
                  <li key={repo.key} className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1 text-[var(--ink)]">{repo.fullName}</li>
                ))}
              </ul>
            </section>
          )}

          {profile.dossierIds.length > 0 && (
            <section aria-label={t('r23.entity.dossiers')} className="space-y-1">
              <h2 className="gn-ui font-semibold text-[var(--ink)]">{t('r23.entity.dossiers')}</h2>
              <p className="gn-meta text-[var(--ink-muted)]">{profile.dossierIds.length}</p>
            </section>
          )}
        </div>
      ) : null}
    </div>
  )

  const main = (
    renderEntityProfile()
  )

  return <SplitWorkspace main={main} rail={rail} collapsed={rightRailCollapsed ?? false} railPosition="right" />
}

function Stat({ label }: { label: string }) {
  return (
    <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2">
      <p className="gn-meta text-[var(--ink-muted)]">{label}</p>
    </div>
  )
}
