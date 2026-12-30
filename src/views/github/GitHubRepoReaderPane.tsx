import { EditorialButton } from '@/components/common/EditorialButton'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ArticleTocPopover } from '@/components/reader/ArticleTocPopover'
import { ImageLightbox, type LightboxImageItem } from '@/components/reader/ImageLightbox'
import {
  githubRepoUrl, type GitHubBrief, type GitHubRepo,
  type GitHubResult, type GitHubTrack,
} from '@/contracts/github'
import { extractArticleToc, type ArticleTocItem } from '@/lib/article-toc'
import { translateUnits } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { githubRequest } from './github-data'
import { useGitHubRepoData } from './useGitHubRepoData'
import { GitHubNativePage } from './GitHubNativePage'
import { GitHubReadmePane, GitHubReleasesPane, README_CACHE_SCOPE } from './GitHubRepoContent'
import { GitHubRepositoryDetails } from './GitHubRepositoryDetails'
import { GitHubRepoToolbar, type GitHubRepoTab as Tab } from './GitHubRepoToolbar'
import { useI18n } from '@/i18n/useI18n'
import { getR23Bridge } from '@/platform/r23-bridge'
import type { RepoRelatedTopic } from '@/contracts/r23'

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
            <EditorialButton type="button" variant="plain" className="gn-caption max-w-full border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1 text-left text-[var(--accent)] hover:underline [overflow-wrap:anywhere]"
              onClick={() => onSelectTopic?.(topic.topicId)}>
              {topic.headline}
            </EditorialButton>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function GitHubRepoReaderPane({ repo, track, settings, suppressed, onTrack, onSelectTopic, onOpenPatSettings }: ReaderProps) {
  const { t, locale } = useI18n()
  const stats = useMemo(() => new Intl.NumberFormat(locale), [locale])

  const [tab, setTab] = useState<Tab>('readme')
  const [tocOpen, setTocOpen] = useState(false)
  const [lightboxImageKey, setLightboxImageKey] = useState<string | null>(null)
  const [resolvedImages, setResolvedImages] = useState<LightboxImageItem[]>([])
  const lightboxIndex = lightboxImageKey === null ? -1 :
    resolvedImages.findIndex((image) => (image.originalUrl || image.src) === lightboxImageKey)
  const [bilingual, setBilingual] = useState(false)
  const [translating, setTranslating] = useState(false)
  const [status, setStatus] = useState<string | GitHubResult<GitHubTrack>>('')
  const [busy, setBusy] = useState(false)
  const [brief, setBrief] = useState<GitHubBrief>()
  const controller = useRef<AbortController>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const adapter = getPlatformAdapter()
  const url = githubRepoUrl(repo.name)
  const { readme, pending, releases, releasesPending, metadata, reloadReadme, reloadReleases, refreshReleaseCache } = useGitHubRepoData(repo, track)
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
      refreshReleaseCache()
      return updated.state === 'live' ? t('github.updatedStarSnapshotsAndReleases') : updated
    })
  }

  function switchTab(next: Tab) {
    setTab(next)
    setStatus('')
  }

  function toggleTrack() {
    if (!track) { void saveTrack(); return }
    void action(async () => {
      await githubRequest({ op: 'remove-track', name: repo.name })
      onTrack(null, repo.name)
      return t('github.localTrackingCanceled')
    })
  }

  async function copyClone() {
    try {
      await navigator.clipboard.writeText('git clone ' + url + '.git')
      setStatus(t('github.copiedGitCloneCommand'))
    } catch {
      setStatus(t('github.clipboardIsNotAvailable'))
    }
  }

  function acknowledgeTrack() {
    void action(async () => {
      onTrack(await githubRequest<GitHubTrack | null>({ op: 'acknowledge', name: repo.name }), repo.name)
      return t('github.theVersionReminderHasBeen')
    })
  }

  function showRepoBrief() {
    void action(async () => {
      setBrief(await githubRequest<GitHubBrief>({ op: 'brief', name: repo.name }))
      setTab('readme')
      return ''
    })
  }

  function refreshReadme() {
    reloadReadme()
    setBrief(undefined)
    setTab('readme')
  }

  return (
    <article aria-label={t('github.githubRepositoryIntensiveReading')} className="gn-github-paper relative">
      <GitHubRepoToolbar repoName={repo.name} url={url} tab={tab} stats={stats} releaseCount={releases?.data?.length}
        canOpenWeb={Boolean(adapter.desktop?.readerWeb)} readmeReady={Boolean(readme?.data)}
        busy={busy} pending={pending} tocAvailable={tocItems.length > 0} tocOpen={tocOpen} bilingual={bilingual}
        translating={translating} onSwitchTab={switchTab}
        onToggleToc={() => setTocOpen((prev) => !prev)} onTranslate={() => void translate()}
        onBrief={showRepoBrief} onRefreshReadme={refreshReadme} />
      {tocOpen && tab === 'readme' && (
        <ArticleTocPopover
          items={tocItems}
          onSelect={handleJumpToc}
          onClose={() => setTocOpen(false)}
        />
      )}
      {tab === 'web' ?
        <GitHubNativePage url={url} suppressed={suppressed || tocOpen || lightboxIndex >= 0} /> :
        <>
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-[max(1.25rem,calc((100%_-_760px)/2))] pb-7 sm:px-[max(1.75rem,calc((100%_-_760px)/2))]">
            <GitHubRepositoryDetails name={repo.name} url={url} metadata={metadata} track={track} status={status} busy={busy} stats={stats}
              onToggleTrack={toggleTrack} onCopyClone={copyClone} onRefreshTrack={refreshTrack} onAcknowledge={acknowledgeTrack}
              onSaveTrack={saveTrack} onOpenPatSettings={onOpenPatSettings} />
            {tab === 'readme' ? (
              <GitHubReadmePane url={url} onRefresh={refreshReadme} readme={readme} activeBrief={activeBrief} pending={pending} settings={settings} bilingual={bilingual}
                onOpenPatSettings={onOpenPatSettings} onOpenLightbox={handleOpenLightbox} onImageResolved={handleImageResolved} />
            ) : (
              <GitHubReleasesPane releases={releases} pending={releasesPending}
                onRefresh={reloadReleases} onOpenPatSettings={onOpenPatSettings} />
            )}
          </div>
          <RepoRelatedTopics repoName={repo.name} onSelectTopic={onSelectTopic} />
          <ScrollToTopButton scrollRef={scrollRef} showProgressRing resetKey={repo.name + ':' + tab} />
        </>}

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
