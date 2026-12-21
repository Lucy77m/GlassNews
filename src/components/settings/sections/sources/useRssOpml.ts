import { useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { buildOpmlDocument, parseOpmlUrls } from '@/lib/opml'
import { saveGeneratedFile } from '@/platform/save-generated-file'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'

export function useRssOpml(s: Pick<DesktopSettingsV1['sources'], 'cnRssPresets' | 'globalRssPresets' | 'customRssUrls'>) {
  const { t } = useI18n()
  const [opmlNotice, setOpmlNotice] = useState<string | null>(null)

  const handleImportOpmlFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const xml = await file.text()
      const parsed = parseOpmlUrls(xml)
      if (parsed.length === 0) {
        setOpmlNotice(t('settings.noValidHttpHttpsSubscription'))
        return
      }
      const existing = new Set([
        ...s.customRssUrls,
        ...s.cnRssPresets.map((item) => item.url),
        ...s.globalRssPresets.map((item) => item.url),
      ])
      const additions = parsed.map((item) => item.url).filter((url) => !existing.has(url))
      if (additions.length === 0) {
        setOpmlNotice(t('settings.parsedToSubscriptionsAllOf', { length: parsed.length }))
        return
      }
      updateSettings((prev) => ({
        ...prev,
        sources: {
          ...prev.sources,
          customRssUrls: [...prev.sources.customRssUrls, ...additions],
        },
      }))
      setOpmlNotice(t('settings.newRssSubscriptionsHaveBeen', { length: additions.length }))
    } catch {
      setOpmlNotice(t('settings.failedToReadOpmlFile'))
    }
  }

  const handleExportOpml = async () => {
    const xml = buildOpmlDocument({
      cnRssPresets: s.cnRssPresets,
      globalRssPresets: s.globalRssPresets,
      customRssUrls: s.customRssUrls,
    })
    setOpmlNotice(null)
    const filename = `glassnews-feeds-${new Date().toISOString().slice(0, 10)}.opml`
    const result = await saveGeneratedFile(filename, xml)
    if (result === 'canceled') return
    if (result === 'failed') return setOpmlNotice(t('r21.opml.exportFailed'))
    setOpmlNotice(t('settings.exportedOpmlSubscriptionList'))
  }

  return { opmlNotice, handleImportOpmlFile, handleExportOpml }
}
