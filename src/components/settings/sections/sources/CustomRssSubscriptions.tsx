import { useRef, useState } from 'react'
import { Download, Globe2, Plus, RefreshCw, Upload } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus } from '@/contracts/backend'
import { useI18n } from '@/i18n/useI18n'
import { sourceUrlKey } from '@/lib/source-url-key'
import { isValidHttpUrl } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { CustomRssSubscriptionRow } from './CustomRssSubscriptionRow'
import { useRssOpml } from './useRssOpml'

export type CustomRssSubscriptionsProps = {
  onSyncFeeds: () => void
  syncingFeeds: boolean
  syncStatuses: BackendSyncStatus[]
  onProbe?: (url: string) => void
  probing: boolean
}

export function CustomRssSubscriptions({
  sources: s, onSyncFeeds, syncingFeeds, syncStatuses, onProbe, probing,
}: CustomRssSubscriptionsProps & {
  sources: DesktopSettingsV1['sources']
}) {
  const { t } = useI18n()
  const [newRssUrl, setNewRssUrl] = useState('')
  const [rssError, setRssError] = useState<string | null>(null)
  const [confirmRemoveRssUrl, setConfirmRemoveRssUrl] = useState<string | null>(null)
  const opmlInputRef = useRef<HTMLInputElement | null>(null)
  const { opmlNotice, handleImportOpmlFile, handleExportOpml } = useRssOpml(s)

  const addCustomRss = () => {
    const trimmed = newRssUrl.trim()
    if (!isValidHttpUrl(trimmed)) {
      setRssError(t('settings.pleaseEnterALegalHttp'))
      return
    }
    if (s.customRssUrls.includes(trimmed)) {
      setRssError(t('settings.theFeedAlreadyExists'))
      return
    }
    setRssError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: [...prev.sources.customRssUrls, trimmed],
      },
    }))
    setNewRssUrl('')
  }

  const removeCustomRss = (url: string) => {
    setConfirmRemoveRssUrl(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: prev.sources.customRssUrls.filter((u) => u !== url),
        disabledCustomRssUrls: prev.sources.disabledCustomRssUrls.filter((u) => u !== url),
      },
    }))
  }

  const disabledCustomRssUrlSet = new Set(s.disabledCustomRssUrls)

  return (
    <section data-settings-anchor="sources-custom" aria-label={t('settings.customRssSubscriptionList')}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
        <div className="flex items-center gap-2">
          <Globe2 size={14} className="text-[var(--ink-muted)]" aria-hidden />
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.customRssAtomSubscription')}{s.customRssUrls.length})
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={opmlInputRef}
            type="file"
            accept=".opml,.xml,text/xml,application/xml"
            className="hidden"
            onChange={(e) => {
              void handleImportOpmlFile(e.target.files?.[0])
              e.currentTarget.value = ''
            }}
          />
          <EditorialButton
            variant="ghost"
            size="sm"
            icon={<Upload size={12} />}
            onClick={() => opmlInputRef.current?.click()}
          >{t('settings.importOpml')}</EditorialButton>
          <EditorialButton
            variant="ghost"
            size="sm"
            icon={<Download size={12} />}
            onClick={handleExportOpml}
          >{t('settings.exportOpml')}</EditorialButton>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={13} className={syncingFeeds ? 'animate-spin' : undefined} />}
            onClick={onSyncFeeds}
            disabled={syncingFeeds || s.customRssUrls.length === 0}
          >
            {syncingFeeds ? t('settings.synchronizing') : t('settings.syncRss')}
          </EditorialButton>
        </div>
      </div>
      {opmlNotice && <div className="gn-meta mt-2 text-[var(--accent)]">{opmlNotice}</div>}

      <div className="mt-3 flex items-center gap-2">
        <input
          type="url"
          aria-label={t('settings.addRssSubscriptionAddress')}
          value={newRssUrl}
          onChange={(e) => setNewRssUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addCustomRss()
          }}
          placeholder="https://example.com/feed.xml"
          className="gn-input gn-meta h-8 flex-1 font-mono"
        />
        <EditorialButton
          variant="secondary"
          size="sm"
          icon={<Plus size={13} />}
          onClick={addCustomRss}
        >{t('settings.addSubscription')}</EditorialButton>
      </div>
      {rssError && <div className="gn-meta mt-1.5 text-[var(--vermilion)]">{rssError}</div>}

      {s.customRssUrls.length === 0 ? (
        <p className="gn-caption mt-3 text-[var(--ink-subtle)]">{t('settings.noCustomRssFeedHas')}</p>
      ) : (
        <div className="gn-panel mt-3 divide-y divide-[var(--rule)] px-3.5">
          {s.customRssUrls.map((url) => (
            <CustomRssSubscriptionRow
              key={url}
              url={url}
              status={syncStatuses.find((item) => sourceUrlKey(item.url) === sourceUrlKey(url))}
              enabled={!disabledCustomRssUrlSet.has(url)}
              onProbe={onProbe}
              probing={probing}
              confirming={confirmRemoveRssUrl === url}
              onConfirmRemove={() => setConfirmRemoveRssUrl(url)}
              onCancelRemove={() => setConfirmRemoveRssUrl(null)}
              onRemove={() => removeCustomRss(url)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
