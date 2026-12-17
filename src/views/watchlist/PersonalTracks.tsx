import { getProgressBridge } from '@/platform/progress-bridge'
import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceItem } from '@/contracts/glassnews'
import type { PersonalTrack } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'
import { CATEGORY_ORDER, CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { ProgressWorkspace } from '@/views/pulse/ProgressWorkspace'

type Props = {
  settings: DesktopSettingsV1
  revision?: number
  savedUrls: Set<string>
  onSave: (source: SourceItem, topicId: string) => void
  webViewSuppressed?: boolean
}

export function PersonalTracks(props: Props) {
  const { settings, revision } = props
  const { t } = useI18n()
  const tracks = settings.navigation.personalTracks ?? []
  const [selectedId, setSelectedId] = useState('')
  const [mode, setMode] = useState<'trend' | 'catch-up'>('trend')
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [error, setError] = useState(false)
  const [progressRevision, setProgressRevision] = useState(0)
  const api = getProgressBridge()
  const selected = tracks.find(({ id }) => id === selectedId) ?? tracks[0]
  const smart = (settings.automation?.rules ?? []).filter((rule) => rule.enabled && rule.actions.routeToChannel)
  const custom = settings.navigation.customTopics
  const broken = selected && ((selected.ruleId && !smart.some(({ id }) => id === selected.ruleId))
    || (selected.customTopicId && !custom.some(({ id }) => id === selected.customTopicId)))
  useEffect(() => {
    if (!api || !settings.navigation.personalTracks?.length) return
    let active = true
    void api.getTrackOverview(settings.navigation.personalTracks).then((result) => {
      if (active) { setCounts(result); setError(false) }
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [api, settings, revision, mode, progressRevision])

  const mutate = (transform: (tracks: PersonalTrack[]) => PersonalTrack[]) =>
    updateSettings((current) => ({ ...current, navigation: {
      ...current.navigation, personalTracks: transform(current.navigation.personalTracks ?? []),
    } }))
  const patch = (changes: Partial<PersonalTrack>) =>
    mutate((rows) => rows.map((row) => row.id === selected?.id ? { ...row, ...changes } : row))
  const move = (offset: number) => mutate((rows) => {
    const index = rows.findIndex(({ id }) => id === selected?.id)
    const target = index + offset
    if (index < 0 || target < 0 || target >= rows.length) return rows
    const next = [...rows]
    ;[next[index], next[target]] = [next[target], next[index]]
    return next
  })
  return (
    <>
      <div className="space-y-2 border-b border-[var(--rule)] p-3">
        <div className="flex flex-wrap gap-1">
          {tracks.map((track) => <EditorialButton size="sm" key={track.id} aria-pressed={track.id === selected?.id} onClick={() => setSelectedId(track.id)}>
            {track.name || t('pulse.r16.name')}{counts[track.id] ? ` · ${counts[track.id]}` : ''}
          </EditorialButton>)}
          <EditorialButton size="sm" disabled={tracks.length >= 12} onClick={() => {
            const id = crypto.randomUUID()
            mutate((rows) => rows.length < 12 ? [...rows, { id, name: t('pulse.r16.tracks'), category: 'all' }] : rows)
            setSelectedId(id)
          }}>{t('pulse.r16.add')}</EditorialButton>
        </div>
        {selected && (
          <>
            <div className="flex flex-wrap gap-2">
              <input className="min-w-0 border border-[var(--rule)] px-2" maxLength={120} aria-label={t('pulse.r16.name')} value={selected.name} onChange={(e) => patch({ name: e.target.value })} />
              <input className="min-w-0 border border-[var(--rule)] px-2" maxLength={120} aria-label={t('pulse.r16.keyword')} placeholder={t('pulse.r16.keyword')} value={selected.keyword ?? ''} onChange={(e) => patch({ keyword: e.target.value })} />
              <input className="min-w-0 border border-[var(--rule)] px-2" maxLength={120} aria-label={t('pulse.r16.excludeWord')} placeholder={t('pulse.r16.excludeWord')} value={selected.excludeKeyword ?? ''} onChange={(e) => patch({ excludeKeyword: e.target.value })} />
              <select aria-label={CATEGORY_LABELS.all} value={selected.category ?? 'all'} onChange={(e) => patch({ category: CATEGORY_ORDER.find((item) => item === e.target.value) })}>
                {CATEGORY_ORDER.map((key) => <option key={key} value={key}>{CATEGORY_LABELS[key]}</option>)}
              </select>
              <select aria-label={t('pulse.r16.reference')} value={selected.ruleId ? `rule:${selected.ruleId}` : selected.customTopicId ? `custom:${selected.customTopicId}` : ''}
                onChange={(e) => {
                  const value = e.target.value
                  patch({ ruleId: value.startsWith('rule:') ? value.slice(5) : undefined,
                    customTopicId: value.startsWith('custom:') ? value.slice(7) : undefined })
                }}>
                <option value="">{t('pulse.r16.reference')}</option>
                {broken && <option value={selected.ruleId ? `rule:${selected.ruleId}` : `custom:${selected.customTopicId}`}>{t('pulse.r16.unavailableTrack')}</option>}
                {smart.map(({ id, name }) => <option key={`rule:${id}`} value={`rule:${id}`}>{name}</option>)}
                {custom.map(({ id, label }) => <option key={`custom:${id}`} value={`custom:${id}`}>{label}</option>)}
              </select>
            </div>
            <div className="flex flex-wrap gap-1">
              <EditorialButton size="sm" disabled={selected === tracks[0]} onClick={() => move(-1)}>{t('pulse.r16.up')}</EditorialButton>
              <EditorialButton size="sm" disabled={selected === tracks.at(-1)} onClick={() => move(1)}>{t('pulse.r16.down')}</EditorialButton>
              <EditorialButton size="sm" onClick={() => mutate((rows) => rows.filter(({ id }) => id !== selected.id))}>{t('pulse.r16.remove')}</EditorialButton>
              <EditorialButton size="sm" aria-pressed={mode === 'trend'} onClick={() => setMode('trend')}>{t('pulse.r16.trends')}</EditorialButton>
              <EditorialButton size="sm" aria-pressed={mode === 'catch-up'} onClick={() => setMode('catch-up')}>{t('pulse.r16.catchUp')}</EditorialButton>
            </div>
          </>
        )}
        {error && <p role="alert">{t('pulse.r16.failure')}</p>}
      </div>
      {selected && !broken && <ProgressWorkspace key={`${selected.id}:${mode}`} {...props} track={selected} mode={mode} onProgressChanged={() => setProgressRevision((value) => value + 1)} />}
    </>
  )
}

