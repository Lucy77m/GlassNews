import { Check, FileDown, Link2, Rss } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { CLIP_INTENTS, CLIP_QUOTE_MAX_LENGTH, CLIP_TITLE_MAX_LENGTH } from '@/contracts/r37'
import { useI18n } from '@/i18n/useI18n'
import type { useCapturePanel } from './useCapturePanel'

const INTENT_LABEL_KEYS = {
  read: 'r37.clip.intentRead',
  later: 'r37.clip.intentLater',
  dossier: 'r37.clip.intentDossier',
  feed: 'r37.clip.intentFeed',
} as const

/** R37：富剪藏确认预览（来源 URL、可编辑标题/摘录、推荐意图、RSS 候选与快照选择），确认前零写库零外发。 */
export function CaptureClipPreview({ model }: { model: ReturnType<typeof useCapturePanel> }) {
  const { t } = useI18n()
  const {
    clip,
    clipTitle,
    setClipTitle,
    clipQuote,
    setClipQuote,
    clipIntent,
    setClipIntent,
    clipFeeds,
    subscribedFeeds,
    subscribeClipFeed,
    clipFeedNotice,
    clipSnapshotBytes,
    snapshotChoice,
    setSnapshotChoice,
    snapshotBusy,
    importClipSnapshot,
    submitting,
  } = model
  if (!clip) return null
  const snapshotKb = Math.max(1, Math.ceil(clipSnapshotBytes / 1024))
  const hasSnapshot = Boolean(clip.snapshotHtml)
  return (
    <section
      className="gn-clip-preview mt-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)]/85 p-3.5"
      aria-label={t('r37.clip.title')}
      data-clip-preview={clip.source}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Link2 size={14} className="shrink-0 text-[var(--accent)]" />
          <p className="gn-caption font-semibold text-[var(--ink)]">{t('r37.clip.title')}</p>
        </div>
        <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">
          {clip.source === 'bridge' ? t('r37.clip.sourceBridge') : t('r37.clip.sourceProtocol')}
        </span>
      </div>
      <p className="gn-meta mt-1.5 break-all text-[var(--ink-muted)]" data-clip-source-url>
        {t('r37.clip.sourceUrl')}: {clip.url}
      </p>

      <label htmlFor="gn-r37-clip-title" className="gn-meta mt-2.5 block font-medium text-[var(--ink-muted)]">
        {t('r37.clip.titleLabel')}
      </label>
      <input
        id="gn-r37-clip-title"
        type="text"
        data-clip-title
        value={clipTitle}
        maxLength={CLIP_TITLE_MAX_LENGTH}
        onChange={(event) => setClipTitle(event.target.value)}
        placeholder={t('r37.clip.titlePlaceholder')}
        className="gn-input gn-caption mt-1 h-9 w-full"
      />

      <label htmlFor="gn-r37-clip-quote" className="gn-meta mt-2.5 block font-medium text-[var(--ink-muted)]">
        {t('r37.clip.quoteLabel')}
      </label>
      <textarea
        id="gn-r37-clip-quote"
        data-clip-quote
        rows={3}
        value={clipQuote}
        maxLength={CLIP_QUOTE_MAX_LENGTH}
        onChange={(event) => setClipQuote(event.target.value)}
        placeholder={t('r37.clip.quotePlaceholder')}
        className="gn-input gn-caption mt-1 w-full resize-y"
      />
      <p className="gn-meta mt-1 text-right text-[var(--ink-subtle)]">
        {t('r37.clip.quoteCount', { count: clipQuote.length, max: CLIP_QUOTE_MAX_LENGTH })}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="gn-meta font-medium text-[var(--ink-muted)]">{t('r37.clip.intentLabel')}</span>
        {CLIP_INTENTS.map((value) => {
          const active = clipIntent === value
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              data-clip-intent={value}
              onClick={() => setClipIntent(value)}
              className="gn-clip-intent gn-meta cursor-pointer rounded-[var(--r-xs)] border px-2 py-1"
            >
              {t(INTENT_LABEL_KEYS[value])}
              {active && <span className="gn-clip-intent-mark"> · {t('r37.clip.recommended')}</span>}
            </button>
          )
        })}
      </div>
      <p className="gn-meta mt-1.5 text-[var(--ink-muted)]">{t('r37.clip.intentHint')}</p>

      {clipFeeds.length > 0 && (
        <div className="mt-2.5" data-clip-feeds>
          <p className="gn-meta font-medium text-[var(--ink-muted)]">{t('r37.clip.feedsLabel')}</p>
          <ul className="mt-1.5 space-y-1.5">
            {clipFeeds.map((feed) => {
              const subscribed = subscribedFeeds.some((item) => item.trim() === feed)
              return (
                <li
                  key={feed}
                  className="gn-clip-feed-row flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5"
                >
                  <span className="gn-meta min-w-0 flex-1 break-all text-[var(--ink-muted)]">{feed}</span>
                  <EditorialButton
                    variant={subscribed ? 'ghost' : 'secondary'}
                    size="sm"
                    disabled={subscribed}
                    icon={subscribed ? <Check size={14} /> : <Rss size={14} />}
                    onClick={() => subscribeClipFeed(feed)}
                    data-clip-subscribe-feed={feed}
                  >
                    {subscribed ? t('r18.discovery.alreadySubscribed') : t('r37.clip.subscribeFeed')}
                  </EditorialButton>
                </li>
              )
            })}
          </ul>
          {clipFeedNotice && (
            <p role="status" className="gn-meta mt-1.5 text-[var(--ink-muted)]">{clipFeedNotice}</p>
          )}
        </div>
      )}

      {hasSnapshot && (
        <div
          className="gn-clip-snapshot mt-2.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-2.5"
          data-clip-snapshot-section
        >
          <p className="gn-caption font-medium text-[var(--ink)]">{t('r37.clip.snapshotLabel')}</p>
          <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">
            {t('r37.clip.snapshotSummary', { kb: snapshotKb })}
          </p>
          <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">{t('r37.clip.snapshotHint')}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FileDown size={14} />}
              disabled={snapshotBusy || submitting}
              onClick={() => void importClipSnapshot()}
              data-clip-snapshot="import"
            >
              {t('r37.clip.snapshotImport')}
            </EditorialButton>
            <EditorialButton
              variant={snapshotChoice === 'link' ? 'primary' : 'ghost'}
              size="sm"
              aria-pressed={snapshotChoice === 'link'}
              disabled={snapshotBusy}
              onClick={() => setSnapshotChoice('link')}
              data-clip-snapshot="link"
            >
              {t('r37.clip.snapshotLinkOnly')}
            </EditorialButton>
          </div>
          {snapshotChoice === 'link' && (
            <p role="status" className="gn-meta mt-1.5 text-[var(--ink-muted)]">
              {t('r37.clip.snapshotLinkNotice')}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
