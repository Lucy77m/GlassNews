import { getProgressBridge } from '@/platform/progress-bridge'
import { useEffect, useState } from 'react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { PaneState, StateLine } from '@/components/common/PaneState'
import type { SourceItem } from '@/contracts/glassnews'
import type { PersonalTrack } from '@/contracts/progress'
import { useI18n } from '@/i18n/useI18n'
import { useAcknowledgedProgress } from '@/lib/progress-acknowledge'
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
  const [attempt, setAttempt] = useState(0)
  const { revision: progressRevision } = useAcknowledgedProgress()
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
  }, [api, settings, revision, mode, progressRevision, attempt])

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
  const renderTrackList = () => (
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
            <TextField labelHidden className="min-w-32 flex-1" maxLength={120} label={t('pulse.r16.name')} value={selected.name} onChange={(name) => patch({ name })} />
            <TextField labelHidden className="min-w-32 flex-1" maxLength={120} label={t('pulse.r16.keyword')} placeholder={t('pulse.r16.keyword')} value={selected.keyword ?? ''} onChange={(keyword) => patch({ keyword })} />
            <TextField labelHidden className="min-w-32 flex-1" maxLength={120} label={t('pulse.r16.excludeWord')} placeholder={t('pulse.r16.excludeWord')} value={selected.excludeKeyword ?? ''} onChange={(excludeKeyword) => patch({ excludeKeyword })} />
            <SelectField labelHidden label={CATEGORY_LABELS.all} value={selected.category ?? 'all'} onChange={(category) => patch({ category })}
              options={CATEGORY_ORDER.map((key) => ({ value: key, label: CATEGORY_LABELS[key] }))} />
            <SelectField labelHidden label={t('pulse.r16.reference')} value={selected.ruleId ? `rule:${selected.ruleId}` : selected.customTopicId ? `custom:${selected.customTopicId}` : ''}
              onChange={(value) => patch({ ruleId: value.startsWith('rule:') ? value.slice(5) : undefined,
                customTopicId: value.startsWith('custom:') ? value.slice(7) : undefined })}
              options={[
                { value: '', label: t('pulse.r16.reference') },
                ...(broken ? [{ value: selected.ruleId ? `rule:${selected.ruleId}` : `custom:${selected.customTopicId}`, label: t('pulse.r16.unavailableTrack') }] : []),
                ...smart.map(({ id, name }) => ({ value: `rule:${id}`, label: name })),
                ...custom.map(({ id, label }) => ({ value: `custom:${id}`, label })),
              ]} />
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
      {error && <StateLine kind="error" title={t('pulse.r16.failure')}
        action={<EditorialButton onClick={() => setAttempt((value) => value + 1)}>{t('common.retry')}</EditorialButton>}>{t('r31.state.localReadHint')}</StateLine>}
    </div>
  )

  return (
    <>
      {renderTrackList()}
      {!tracks.length && !error && <PaneState kind="empty" title={t('r41.tracks.empty')}>{t('r41.tracks.emptyHint')}</PaneState>}
      {selected && !broken && <ProgressWorkspace key={`${selected.id}:${mode}`} {...props} track={selected} mode={mode} />}
    </>
  )
}
