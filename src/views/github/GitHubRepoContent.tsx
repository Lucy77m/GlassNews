import { ProxiedArticleImage } from '@/components/reader/ArticleReaderPane'
import type { LightboxImageItem } from '@/components/reader/ImageLightbox'
import type { ArticleBlock } from '@/contracts/backend'
import type { GitHubBrief, GitHubReadme, GitHubRelease, GitHubResult } from '@/contracts/github'
import { useI18n } from '@/i18n/useI18n'
import { useTranslationKeySnapshot } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { EditorialButton } from '@/components/common/EditorialButton'
import { PaneState } from '@/components/common/PaneState'
import { GitHubFailure, GitHubStatusNotice } from './GitHubStatusNotice'

export const README_CACHE_SCOPE = 'github-readme'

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

export function GitHubReadmePane({ readme, activeBrief, pending, settings, bilingual, url, onRefresh, onOpenPatSettings, onOpenLightbox, onImageResolved }: {
  url: string
  onRefresh: () => void
  readme?: GitHubResult<GitHubReadme>
  activeBrief?: GitHubBrief
  pending: boolean
  settings: DesktopSettingsV1
  bilingual: boolean
  onOpenPatSettings?: () => void
  onOpenLightbox: (item: LightboxImageItem) => void
  onImageResolved: (item: LightboxImageItem) => void
}) {
  const { t } = useI18n()
  const adapter = getPlatformAdapter()
  return (
    <section aria-label={t('github.readmeText')} className="gn-body break-words leading-[var(--leading-body)]" data-github-readme-state={pending ? 'pending' : readme?.state}>
      {activeBrief && <section aria-label={t('github.aiWarehouseQuickTour')} className="gn-caption my-4 space-y-2 rounded border border-[var(--rule)] p-3">
        <h2 className="gn-ui font-semibold">{t('github.aiWarehouseQuickTour')}</h2>
        <p>{activeBrief.overview}</p>
        {activeBrief.uses.length > 0 && <p>{t('github.applicableScenarios')}{' '}{activeBrief.uses.join('；')}</p>}
        {activeBrief.caveats.length > 0 && <p>{t('github.precautions')}{' '}{activeBrief.caveats.join('；')}</p>}
        {readme?.data && <button type="button" className="cursor-pointer underline"
          onClick={() => void adapter.external.openUrl(readme.data!.source)}>{t('github.viewReadmeSource')}</button>}
      </section>}
      {readme?.data
        ? <GitHubStatusNotice result={readme} onOpenPatSettings={onOpenPatSettings}
          loadingOrEmpty={pending ? t('github.checkingForUpdates') : undefined} />
        : pending
          ? <PaneState kind="loading" title={t('github.readingReadme')} />
          : <GitHubFailure title={t('r31.github.readmeFailed')} problem={readme?.problem} onRetry={onRefresh}
            onOpenRepo={() => void adapter.external.openUrl(url)} />}
      {readme?.data?.blocks.map((block, index) => (
        <ReadmeBlock
          key={articleBlockKey(block)}
          block={block}
          blockIndex={index}
          bilingual={bilingual}
          settings={settings}
          onOpenLightbox={onOpenLightbox}
          onImageResolved={onImageResolved}
        />
      ))}
    </section>
  )
}

export function GitHubReleasesPane({ releases, pending, onRefresh, onOpenPatSettings }: {
  releases?: GitHubResult<GitHubRelease[]>
  pending: boolean
  onRefresh: () => void
  onOpenPatSettings?: () => void
}) {
  const { t, formatRelativeTime } = useI18n()
  const adapter = getPlatformAdapter()
  return (
    <section aria-label={t('github.releasesList')} data-github-releases-state={pending ? 'pending' : releases?.state} className="pt-3">
      <div className="gn-caption flex flex-wrap items-center justify-between gap-2">
        <GitHubStatusNotice result={releases} onOpenPatSettings={onOpenPatSettings}
          loadingOrEmpty={pending ? t('github.gettingReleases') : releases?.data
            ? t(releases.data.length ? 'github.recentlyPublished' : 'github.thereAreCurrentlyNoPublic') : undefined} />
        <EditorialButton disabled={pending} onClick={onRefresh}>{t('github.refreshReleases')}</EditorialButton>
      </div>
      <ol className="divide-y divide-[var(--rule)]">
        {releases?.data?.map((release) => <li key={release.id} className="py-3">
          <EditorialButton type="button" variant="link" className="gn-ui break-words text-left font-semibold text-[var(--accent)] hover:underline"
            onClick={() => void adapter.external.openUrl(release.url)}>{release.title}</EditorialButton>
          {release.date && <p className="gn-caption mt-1 text-[var(--ink-subtle)]">{formatRelativeTime(release.date)}</p>}
          {release.notes && <p className="gn-caption mt-1 break-words leading-relaxed text-[var(--ink-muted)]">{release.notes}</p>}
        </li>)}
      </ol>
    </section>
  )
}
