import { flushSettings, updateSettings } from '@/settings/store'

export async function saveSiteRule(host: string, value: string) {
  updateSettings(prev => {
    const customSiteSelectors = { ...prev.reading.customSiteSelectors }
    if (value) customSiteSelectors[host] = value.trim()
    else delete customSiteSelectors[host]
    return { ...prev, reading: { ...prev.reading, customSiteSelectors } }
  })
  await flushSettings()
}
