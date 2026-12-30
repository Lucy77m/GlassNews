import { useState, type FormEvent, type ReactNode } from 'react'
import { Copy, ExternalLink, RefreshCw, Star } from 'lucide-react'
import { AreaSparkline } from '@/components/charts/AreaSparkline'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { GitHubRepo, GitHubResult, GitHubTrack } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { GitHubLanguage } from './GitHubLanguage'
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
      <EditorialButton type="submit" disabled={disabled}>{t('github.saveTrackingInformation')}</EditorialButton>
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
      {track.unread.length > 0 && <EditorialButton className="mt-2" disabled={busy} onClick={onAcknowledge}>{t('modals.markAsRead')}</EditorialButton>}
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
  const metrics: ReadonlyArray<readonly [string, ReactNode]> = [
    ['Star', stats.format(metadata.stars)],
    ['Fork', metadata.forks === undefined ? '—' : stats.format(metadata.forks)],
    ['License', metadata.license ?? '—'],
    [t('github.language'), metadata.language ? <GitHubLanguage name={metadata.language} /> : '—'],
    [t('github.renew'), metadata.updatedAt ? formatRelativeTime(metadata.updatedAt) : '—'],
  ]
  return (
    <header className="gn-github-masthead min-w-0 break-words">
      <div className="gn-feature gn-github-card">
      <p className="gn-caption text-[var(--ink-muted)]">{name.split('/')[0]}</p>
      <h1 className="gn-headline font-editorial mt-1 break-words font-semibold">{name.split('/')[1]}</h1>
      {metadata.description && <p className="gn-body mt-2 text-[var(--ink-muted)]">{metadata.description}</p>}
      <dl className="gn-github-metrics">
        {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className="gn-pill-actions mt-4 flex flex-wrap items-center gap-1.5">
        <EditorialButton variant={track ? 'secondary' : 'primary'} disabled={busy} aria-pressed={Boolean(track)} onClick={onToggleTrack}
          icon={<Star size={14} fill={track ? 'currentColor' : 'none'} />}>
          {track ? t('github.cancelTracking') : t('github.localTracking')}
        </EditorialButton>
        {track && <EditorialButton variant="ghost" icon={<RefreshCw size={14} />} disabled={busy} onClick={onRefreshTrack}>{t('github.refreshTracking')}</EditorialButton>}
        <EditorialButton variant="ghost" icon={<Copy size={14} />} onClick={() => void onCopyClone()}>{t('github.copyGitClone')}</EditorialButton>
        <EditorialButton variant="ghost" icon={<ExternalLink size={14} />} onClick={() => void adapter.external.openUrl(url)}>{t('github.browserOpens')}</EditorialButton>
      </div>
      </div>
      {typeof status === 'string'
        ? status && <p role="status" className="gn-caption mt-2 text-[var(--ink-muted)]">{status}</p>
        : <GitHubStatusNotice result={status} onOpenPatSettings={onOpenPatSettings} />}
      {track?.damaged && <p role="status" className="gn-caption mt-2 text-[var(--vermilion)]">{t('r43.github.damaged')}</p>}
      {track && <GitHubTrackDetails track={track} busy={busy} stats={stats} onAcknowledge={onAcknowledge} onSaveTrack={onSaveTrack} />}
    </header>
  )
}
