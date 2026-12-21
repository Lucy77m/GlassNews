import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Copy, ExternalLink, Languages, ListTree, RefreshCw, Star, StarOff } from 'lucide-react'
import { AreaSparkline } from '@/components/charts/AreaSparkline'
import { MoreActions } from '@/components/common/MoreActions'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ArticleTocPopover } from '@/components/reader/ArticleTocPopover'
import { ProxiedArticleImage } from '@/components/reader/ArticleReaderPane'
import { ImageLightbox, type LightboxImageItem } from '@/components/reader/ImageLightbox'
import type { ArticleBlock } from '@/contracts/backend'
import {
  githubRepoUrl, type GitHubBrief, type GitHubReadme, type GitHubRelease, type GitHubRepo,
  type GitHubResult, type GitHubTrack,
} from '@/contracts/github'
import { extractArticleToc, type ArticleTocItem } from '@/lib/article-toc'
import { translateUnits, useTranslationKeySnapshot } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { githubRequest, useGitHubData } from './github-data'
import { GitHubNativePage } from './GitHubNativePage'
import { GitHubStatusNotice } from './GitHubStatusNotice'
import { useI18n } from '@/i18n/useI18n'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { RepoRelatedTopic } from '@/contracts/r23'

const README_CACHE_SCOPE = 'github-readme'
type Tab = 'readme' | 'releases' | 'web'
type ReaderProps = {
  repo: GitHubRepo
  track?: GitHubTrack
  settings: DesktopSettingsV1
  suppressed: boolean
  onTrack: (track: GitHubTrack | null, name: string) => void
  onSelectTopic?: (topicId: string) => void
  onOpenPatSettings?: () => void
}

/** Zero-AI 匹配的本地相关实时热点（在仓库阅读器底部展示，可跳转）。 */
function RepoRelatedTopics({ repoName, onSelectTopic }: { repoName: string; onSelectTopic?: (topicId: string) => void }) {
  const { t } = useI18n()
  const [topics, setTopics] = useState<RepoRelatedTopic[]>([])
  useEffect(() => {
    const bridge = getR23Bridge()
    if (!bridge?.github?.relatedTopics) return
    let active = true
    bridge.github.relatedTopics(repoName).then((list) => {
      if (active) setTopics(Array.isArray(list) ? list : [])
    }).catch(() => { if (active) setTopics([]) })
    return () => { active = false }
  }, [repoName])
  if (topics.length === 0) return null
  return (
    <section aria-label={t('r23.github.relatedTopics')} data-repo-related-topics className="mt-6 border-t border-[var(--rule)] pt-4">
      <h2 className="gn-caption mb-2 font-semibold text-[var(--ink)]">{t('r23.github.relatedTopics')}</h2>
      <ul className="flex flex-wrap gap-1.5">
        {topics.map((topic) => (
          <li key={topic.topicId} className="min-w-0 max-w-full">
            <button type="button" className="gn-caption max-w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1 text-left text-[var(--accent)] hover:underline [overflow-wrap:anywhere]"
              onClick={() => onSelectTopic?.(topic.topicId)}>
              {topic.headline}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function articleBlockKey(block: ArticleBlock): string {
  if (block.type === 'image') return `image:${block.proxyUrl}`
  if (block.type === 'list') return `list:${block.items.join('|')}`
  return `${block.type}:${block.text}`
}

function ReaderText({ text, bilingual, settings }: { text: string; bilingual: boolean; settings: DesktopSettingsV1 }) {
  const { entry } = useTranslationKeySnapshot(text, settings, false, false, README_CACHE_SCOPE)
  return <>{text}{bilingual && entry?.engineTier === 'free' &&
    <span data-github-translation="" className="gn-caption mt-1 block border-l border-[var(--rule-strong)] pl-2 text-[var(--ink-muted)]">
      {entry.translatedText}
    </span>}</>
}

function ReadmeBlock({
  block,
  blockIndex,
  bilingual,
  settings,
  onOpenLightbox,
  onImageResolved,
}: {
  block: ArticleBlock
  blockIndex: number
  bilingual: boolean
  settings: DesktopSettingsV1
  onOpenLightbox: (item: LightboxImageItem) => void
  onImageResolved: (item: LightboxImageItem) => void
}) {
  const read = (text: string) => bilingual ? <ReaderText text={text} settings={settings} bilingual /> : text
  switch (block.type) {
    case 'heading': {
      const Heading = block.level === 2 ? 'h2' : 'h3'
      return (
        <Heading
          id={`gn-heading-${blockIndex}`}
          data-block-index={blockIndex}
          className="font-editorial gn-section-title mt-5 mb-2 font-semibold"
        >
          {read(block.text)}
        </Heading>
      )
    }
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul'
      return <List data-block-index={blockIndex} className={'my-3 space-y-1 pl-6 ' + (block.ordered ? 'list-decimal' : 'list-disc')}>
        {block.items.map((text) => <li key={text}>{read(text)}</li>)}
      </List>
    }
    case 'image':
      return (
        <div data-block-index={blockIndex}>
          <ProxiedArticleImage
            proxyUrl={block.proxyUrl}
            originalUrl={block.originalUrl}
            alt={block.alt}
            onOpenLightbox={onOpenLightbox}
            onImageResolved={onImageResolved}
            showOriginalOnFailure
          />
        </div>
      )
    case 'code': return <pre data-block-index={blockIndex} className="gn-caption my-4 overflow-x-auto rounded border border-[var(--rule)] bg-[var(--surface-tint)] p-3"><code>{block.text}</code></pre>
    case 'blockquote': return <blockquote data-block-index={blockIndex} className="my-3 border-l-2 border-[var(--accent-border)] pl-3">{read(block.text)}</blockquote>
    case 'paragraph': return <p data-block-index={blockIndex} className="my-3">{read(block.text)}</p>
  }
}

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

export function GitHubRepoReaderPane({ repo, track, settings, suppressed, onTrack, onSelectTopic, onOpenPatSettings }: ReaderProps) {
  const { t, locale, formatRelativeTime } = useI18n()
  const stats = useMemo(() => new Intl.NumberFormat(locale), [locale])

  const [tab, setTab] = useState<Tab>('readme')
  const [menuOpen, setMenuOpen] = useState(false)
  const [tocOpen, setTocOpen] = useState(false)
  const [lightboxImageKey, setLightboxImageKey] = useState<string | null>(null)
  const [resolvedImages, setResolvedImages] = useState<LightboxImageItem[]>([])
  const lightboxIndex = lightboxImageKey === null ? -1 :
    resolvedImages.findIndex((image) => (image.originalUrl || image.src) === lightboxImageKey)
  const [bilingual, setBilingual] = useState(false)
  const [translating, setTranslating] = useState(false)
  const [revision, setRevision] = useState(0)
  const [releaseRevision, setReleaseRevision] = useState(0)
  const [releaseCacheRevision, setReleaseCacheRevision] = useState(0)
  const [status, setStatus] = useState<string | GitHubResult<GitHubTrack>>('')
  const [busy, setBusy] = useState(false)
  const [brief, setBrief] = useState<GitHubBrief>()
  const controller = useRef<AbortController>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const adapter = getPlatformAdapter()
  const url = githubRepoUrl(repo.name)
  const readmeRequest = useMemo(() => ({ op: 'readme' as const, repo }), [repo])
  // Releases depend on the repository name, not the refreshed Star metadata.
  const releasesRequest = useMemo(() => ({
    op: 'releases' as const, repo: { name: repo.name, stars: 0, description: '' },
  }), [repo.name])
  const metadataRequest = useMemo(() => repo.forks === undefined || !repo.license
    ? { op: 'metadata' as const, repo } : null, [repo])
  const { result: readme, pending } = useGitHubData<GitHubReadme>(readmeRequest, revision)
  const { result: releases, pending: releasesPending } = useGitHubData<GitHubRelease[]>(releasesRequest, releaseRevision, releaseCacheRevision)
  const { result: publicMetadata } = useGitHubData<GitHubRepo>(metadataRequest, 0)
  const metadata = { ...(publicMetadata?.data ?? repo), ...track?.repo,
    forks: track?.repo.forks ?? publicMetadata?.data?.forks ?? repo.forks,
    license: track?.repo.license ?? publicMetadata?.data?.license ?? repo.license,
    updatedAt: track?.repo.updatedAt ?? publicMetadata?.data?.updatedAt ?? repo.updatedAt }
  const activeBrief = brief ?? readme?.data?.brief
  const tocItems = useMemo(() => extractArticleToc(readme?.data?.blocks ?? []), [readme?.data?.blocks])

  const [prevRepoName, setPrevRepoName] = useState(repo.name)
  if (prevRepoName !== repo.name) {
    setPrevRepoName(repo.name)
    setTocOpen(false)
    setLightboxImageKey(null)
    setResolvedImages([])
  }

  const handleImageResolved = useCallback((item: LightboxImageItem) => {
    const key = item.originalUrl || item.src
    setResolvedImages((prev) => {
      if (prev.some((existing) => (existing.originalUrl || existing.src) === key)) return prev
      return [...prev, item]
    })
  }, [])

  const handleOpenLightbox = useCallback((item: LightboxImageItem) => {
    handleImageResolved(item)
    setLightboxImageKey(item.originalUrl || item.src)
  }, [handleImageResolved])

  const handleJumpToc = useCallback((item: ArticleTocItem) => {
    const target = scrollRef.current?.querySelector<HTMLElement>(`#${item.id}`)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => () => controller.current?.abort(), [])

  async function translate() {
    if (bilingual) {
      controller.current?.abort()
      setBilingual(false)
      setTranslating(false)
      return
    }
    const blocks = readme?.data?.blocks
    if (!blocks) return
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setBilingual(true)
    setTranslating(true)
    const units = blocks.flatMap((block) =>
      block.type === 'image' || block.type === 'code' ? [] : block.type === 'list' ? block.items : [block.text])
      .map((text, index) => ({ text, unitId: 'github:' + repo.name + ':' + index, fieldKind: 'paragraph' as const }))
    try {
      const result = await translateUnits(units, settings, {
        engineOverride: 'free-direct', signal: abort.signal, cacheScope: README_CACHE_SCOPE,
      })
      if (!abort.signal.aborted) setStatus(result.errorMessage ?? t('github.availableFreeTranslationsAreShown'))
    } catch {
      if (!abort.signal.aborted) setStatus(t('github.theFreeLiteralTranslationHas'))
    } finally {
      if (!abort.signal.aborted) setTranslating(false)
    }
  }

  async function action(work: () => Promise<string | GitHubResult<GitHubTrack>>) {
    setBusy(true)
    setStatus('')
    try {
      setStatus(await work())
    } catch {
      setStatus(t('github.theOperationFailedPleaseTry'))
    } finally {
      setBusy(false)
    }
  }

  async function saveTrack(tags?: string[], note?: string) {
    await action(async () => {
      const saved = await githubRequest<GitHubTrack | null>({ op: 'save-track', repo: metadata, tags, note })
      onTrack(saved, repo.name)
      return track ? t('github.trackingInformationSaved') : t('github.localTrackingHasStarted')
    })
  }

  function refreshTrack() {
    void action(async () => {
      const updated = await githubRequest<GitHubResult<GitHubTrack> | null>({ op: 'refresh-track', name: repo.name })
      if (!updated) return t('github.theOperationFailedPleaseTry')
      if (updated.data) onTrack(updated.data, repo.name)
      setReleaseCacheRevision((n) => n + 1)
      return updated.state === 'live' ? t('github.updatedStarSnapshotsAndReleases') : updated
    })
  }

  function switchTab(next: Tab) {
    setTab(next)
    setStatus('')
  }

  const renderRepositoryDetails = () => (
    <header className="min-w-0 break-words border-b border-[var(--rule)] py-5">
      <p className="gn-caption text-[var(--ink-muted)]">{repo.name.split('/')[0]}</p>
      <h1 className="gn-headline font-editorial mt-1 break-words font-semibold">{repo.name.split('/')[1]}</h1>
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
          onClick={() => track ? void action(async () => {
            await githubRequest({ op: 'remove-track', name: repo.name })
            onTrack(null, repo.name)
            return t('github.localTrackingCanceled')
          }) : void saveTrack()}>
          {track ? <StarOff size={14} aria-hidden /> : <Star size={14} aria-hidden />}{track ? t('github.cancelTracking') : t('github.localTracking')}
        </button>
        <button type="button" className="gn-github-button" onClick={async () => {
          try {
            await navigator.clipboard.writeText('git clone ' + url + '.git')
            setStatus(t('github.copiedGitCloneCommand'))
          } catch {
            setStatus(t('github.clipboardIsNotAvailable'))
          }
        }}><Copy size={14} aria-hidden />{t('github.copyGitClone')}</button>
        <button type="button" className="gn-github-button" onClick={() => void adapter.external.openUrl(url)}>
          <ExternalLink size={14} aria-hidden />{t('github.browserOpens')}</button>
        {track && <button type="button" className="gn-github-button" disabled={busy} onClick={refreshTrack}>
          <RefreshCw size={14} aria-hidden />{t('github.refreshTracking')}</button>}
      </div>
      {typeof status === 'string'
        ? status && <p role="status" className="gn-caption mt-2 text-[var(--ink-muted)]">{status}</p>
        : <GitHubStatusNotice result={status} onOpenPatSettings={onOpenPatSettings} />}
      {track && <details className="gn-caption mt-4 rounded border border-[var(--rule)] p-2">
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
        {track.unread.length > 0 && <button type="button" className="gn-github-button mt-2" disabled={busy} onClick={() => void action(async () => {
          onTrack(await githubRequest<GitHubTrack | null>({ op: 'acknowledge', name: repo.name }), repo.name)
          return t('github.theVersionReminderHasBeen')
        })}>{t('modals.markAsRead')}</button>}
        <TrackNotes track={track} disabled={busy} onSave={(tags, note) => void saveTrack(tags, note)} />
      </details>}
    </header>
  )

  const renderRepositoryTab = () => (
    tab === 'readme' ? (
      <section aria-label={t('github.readmeText')} className="gn-body break-words leading-[var(--leading-body)]" data-github-readme-state={pending ? 'pending' : readme?.state}>
        {activeBrief && <section aria-label={t('github.aiWarehouseQuickTour')} className="gn-caption my-4 space-y-2 rounded border border-[var(--rule)] p-3">
          <h2 className="gn-ui font-semibold">{t('github.aiWarehouseQuickTour')}</h2>
          <p>{activeBrief.overview}</p>
          {activeBrief.uses.length > 0 && <p>{t('github.applicableScenarios')}{' '}{activeBrief.uses.join('；')}</p>}
          {activeBrief.caveats.length > 0 && <p>{t('github.precautions')}{' '}{activeBrief.caveats.join('；')}</p>}
          {readme?.data && <button type="button" className="cursor-pointer underline"
            onClick={() => void adapter.external.openUrl(readme.data!.source)}>{t('github.viewReadmeSource')}</button>}
        </section>}
        <GitHubStatusNotice result={readme} onOpenPatSettings={onOpenPatSettings}
          loadingOrEmpty={pending ? t('github.readingReadme') : undefined} />
        {readme?.data?.blocks.map((block, index) => (
          <ReadmeBlock
            key={articleBlockKey(block)}
            block={block}
            blockIndex={index}
            bilingual={bilingual}
            settings={settings}
            onOpenLightbox={handleOpenLightbox}
            onImageResolved={handleImageResolved}
          />
        ))}
      </section>
    ) : (
      <section aria-label={t('github.releasesList')} data-github-releases-state={releasesPending ? 'pending' : releases?.state} className="pt-3">
        <div className="gn-caption flex flex-wrap items-center justify-between gap-2">
          <GitHubStatusNotice result={releases} onOpenPatSettings={onOpenPatSettings}
            loadingOrEmpty={releasesPending ? t('github.gettingReleases') : releases?.data
              ? t(releases.data.length ? 'github.recentlyPublished' : 'github.thereAreCurrentlyNoPublic') : undefined} />
          <button type="button" className="gn-github-button" disabled={releasesPending} onClick={() => setReleaseRevision((n) => n + 1)}>{t('github.refreshReleases')}</button>
        </div>
        <ol className="divide-y divide-[var(--rule)]">
          {releases?.data?.map((release) => <li key={release.id} className="py-3">
            <button type="button" className="gn-ui cursor-pointer break-words text-left font-semibold text-[var(--accent)] hover:underline"
              onClick={() => void adapter.external.openUrl(release.url)}>{release.title}</button>
            {release.date && <p className="gn-caption mt-1 text-[var(--ink-subtle)]">{formatRelativeTime(release.date)}</p>}
            {release.notes && <p className="gn-caption mt-1 break-words leading-relaxed text-[var(--ink-muted)]">{release.notes}</p>}
          </li>)}
        </ol>
      </section>
    )
  )

  return (
    <article aria-label={t('github.githubRepositoryIntensiveReading')} className="gn-github-paper relative">
      <div role="toolbar" aria-label={t('github.githubReadingTool')} className="gn-github-toolbar">
        <div role="group" aria-label={t('github.githubReadingMode')} className="flex min-w-0 max-w-full flex-wrap gap-1">
          <button type="button" className="gn-github-filter px-2 py-1" aria-pressed={tab === 'readme'} onClick={() => switchTab('readme')}>{t('github.readmeIntensiveReading')}</button>
          <button type="button" className="gn-github-filter px-2 py-1" aria-pressed={tab === 'releases'} onClick={() => switchTab('releases')}>
            Releases{releases?.data ? ' (' + stats.format(releases.data.length) + ')' : ''}
          </button>
          {adapter.desktop?.readerWeb && <button type="button" className="gn-github-filter px-2 py-1" aria-pressed={tab === 'web'}
            onClick={() => switchTab('web')}>{t('reader.webMode')}</button>}
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
          <AddToDossierButton itemKind="note" entityId={repo.name} title={repo.name} url={githubRepoUrl(repo.name)} compact />
          {tab === 'readme' && tocItems.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label={t('github.readmeDirectory')}
              aria-expanded={tocOpen}
              title={t('github.readmeDirectory')}
              onClick={() => setTocOpen((prev) => !prev)}
            >
              <ListTree size={14} aria-hidden />
            </button>
          )}
          {tab === 'readme' && <button type="button" className="gn-github-button" aria-pressed={bilingual} disabled={!readme?.data}
            onClick={() => void translate()} title={t('github.originalTextAndKeylessTranslation')}>
            <Languages size={15} aria-hidden />{bilingual ? translating ? t('github.translating') : t('reader.bilingualShort') : t('github.freeBilingual')}
          </button>}
          <MoreActions label={t('github.warehousemore')} onOpenChange={setMenuOpen}>
            <button type="button" disabled={busy || !readme?.data} onClick={() => void action(async () => {
              const next = await githubRequest<GitHubBrief>({ op: 'brief', name: repo.name })
              setBrief(next)
              setTab('readme')
              return ''
            })}>{t('github.aiWarehouseQuickTour')}</button>
            <button type="button" disabled={pending} onClick={() => { setRevision((n) => n + 1); setBrief(undefined); setTab('readme') }}>{t('github.refreshReadme')}</button>
          </MoreActions>
        </div>
      </div>
      {tocOpen && tab === 'readme' && (
        <ArticleTocPopover
          items={tocItems}
          onSelect={handleJumpToc}
          onClose={() => setTocOpen(false)}
        />
      )}
      {tab === 'web' ?
        <GitHubNativePage url={url} suppressed={suppressed || menuOpen || tocOpen || lightboxIndex >= 0} /> :
        <div ref={scrollRef} className="gn-editorial-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-7 sm:px-7">
          {renderRepositoryDetails()}
          {renderRepositoryTab()}
        </div>}
      {tab !== 'web' && <RepoRelatedTopics repoName={repo.name} onSelectTopic={onSelectTopic} />}
      {tab !== 'web' && <ScrollToTopButton scrollRef={scrollRef} showProgressRing resetKey={repo.name + ':' + tab} />}

      {lightboxIndex >= 0 && (
        <ImageLightbox
          images={resolvedImages}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxImageKey(null)}
        />
      )}
    </article>
  )
}
