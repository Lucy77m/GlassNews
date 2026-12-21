import { useState, type FormEvent } from 'react'
import { Copy, ExternalLink, RefreshCw, Star, StarOff } from 'lucide-react'
import { AreaSparkline } from '@/components/charts/AreaSparkline'
import type { GitHubRepo, GitHubResult, GitHubTrack } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { GitHubStatusNotice } from './GitHubStatusNotice'

function TrackNotes({ track, disabled, onSave }: {
  track: GitHubTrack
  disabled: boolean
  onSave: (tags: string[], note: string) => void
}) {
  const { t } = useI18n()

  const [tags, setTags] = useState(() => track.tags.join('、'))
  const [note, setNote] = useState(track.note)
  const save = (event: FormEvent) => {
    event.preventDefault()
    onSave(tags.split(/[,，、]/), note)
  }
  return (
    <form onSubmit={save} className="gn-caption mt-3 space-y-2">
      <label className="block">{t('github.customLabels')}<input value={tags} onChange={(event) => setTags(event.target.value)} maxLength={460}
          placeholder={t('github.separatedByCommas')} className="gn-github-input mt-1 block w-full" />
      </label>
      <label className="block">{t('github.localNotes')}<textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={3000} rows={3}
          className="gn-github-input mt-1 block w-full resize-y" />
      </label>
      <button type="submit" className="gn-github-button" disabled={disabled}>{t('github.saveTrackingInformation')}</button>
    </form>
  )
}

interface TrackingActions {
  busy: boolean
  stats: Intl.NumberFormat
  onAcknowledge: () => void
  onSaveTrack: (tags: string[], note: string) => Promise<void>
}

function GitHubTrackDetails({ track, busy, stats, onAcknowledge, onSaveTrack }: TrackingActions & { track: GitHubTrack }) {
  const { t } = useI18n()
  const adapter = getPlatformAdapter()
  return (
    <details className="gn-caption mt-4 rounded border border-[var(--rule)] p-2">
      <summary className="cursor-pointer font-semibold">{t('github.trackingDetails')}{track.unread.length ? ' · ' + t('github.unreadReleases', { count: stats.format(track.unread.length) }) : ''}</summary>
      <div aria-label={t('github.localStarTrends')} className="mt-2">
        <AreaSparkline values={track.stars.map((point) => point.count)} accentColor="var(--accent)"
          height={48} compact ceiling={null} metric="Star" idSuffix="github-stars" />
      </div>
      {track.unread.length > 0 && <ul className="mt-2 space-y-1">
        {track.unread.map((release) => <li key={release.id}>
          <button type="button" className="cursor-pointer text-[var(--accent)] underline"
            onClick={() => void adapter.external.openUrl(release.url)}>{release.title}</button>
        </li>)}
      </ul>}
      {track.unread.length > 0 && <button type="button" className="gn-github-button mt-2" disabled={busy} onClick={onAcknowledge}>{t('modals.markAsRead')}</button>}
      <TrackNotes track={track} disabled={busy} onSave={(tags, note) => void onSaveTrack(tags, note)} />
    </details>
  )
}

export function GitHubRepositoryDetails({
  name, url, metadata, track, status, busy, stats, onToggleTrack, onCopyClone,
  onRefreshTrack, onOpenPatSettings, onAcknowledge, onSaveTrack,
}: TrackingActions & {
  name: string
  url: string
  metadata: GitHubRepo
  track?: GitHubTrack
  status: string | GitHubResult<GitHubTrack>
  onToggleTrack: () => void
  onCopyClone: () => Promise<void>
  onRefreshTrack: () => void
  onOpenPatSettings?: () => void
}) {
  const { t, formatRelativeTime } = useI18n()
  const adapter = getPlatformAdapter()
  return (
    <header className="min-w-0 break-words border-b border-[var(--rule)] py-5">
      <p className="gn-caption text-[var(--ink-muted)]">{name.split('/')[0]}</p>
      <h1 className="gn-headline font-editorial mt-1 break-words font-semibold">{name.split('/')[1]}</h1>
      {metadata.description && <p className="gn-body mt-2 text-[var(--ink-muted)]">{metadata.description}</p>}
      <dl className="gn-caption mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[var(--ink-muted)]">
        <div className="flex gap-1"><dt>Star</dt><dd className="font-semibold">{stats.format(metadata.stars)}</dd></div>
        <div className="flex gap-1"><dt>Fork</dt><dd>{metadata.forks === undefined ? '—' : stats.format(metadata.forks)}</dd></div>
        <div className="flex gap-1"><dt>License</dt><dd>{metadata.license ?? '—'}</dd></div>
        <div className="flex gap-1"><dt>{t('github.language')}</dt><dd>{metadata.language ?? '—'}</dd></div>
        <div className="flex gap-1"><dt>{t('github.renew')}</dt><dd>{metadata.updatedAt ? formatRelativeTime(metadata.updatedAt) : '—'}</dd></div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="gn-github-button" disabled={busy} aria-pressed={Boolean(track)}
          onClick={onToggleTrack}>
          {track ? <StarOff size={14} aria-hidden /> : <Star size={14} aria-hidden />}{track ? t('github.cancelTracking') : t('github.localTracking')}
        </button>
        <button type="button" className="gn-github-button" onClick={onCopyClone}><Copy size={14} aria-hidden />{t('github.copyGitClone')}</button>
        <button type="button" className="gn-github-button" onClick={() => void adapter.external.openUrl(url)}>
          <ExternalLink size={14} aria-hidden />{t('github.browserOpens')}</button>
        {track && <button type="button" className="gn-github-button" disabled={busy} onClick={onRefreshTrack}>
          <RefreshCw size={14} aria-hidden />{t('github.refreshTracking')}</button>}
      </div>
      {typeof status === 'string'
        ? status && <p role="status" className="gn-caption mt-2 text-[var(--ink-muted)]">{status}</p>
        : <GitHubStatusNotice result={status} onOpenPatSettings={onOpenPatSettings} />}
      {track && <GitHubTrackDetails track={track} busy={busy} stats={stats} onAcknowledge={onAcknowledge} onSaveTrack={onSaveTrack} />}
    </header>
  )
}
