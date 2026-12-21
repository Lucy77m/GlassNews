import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { parseHTML } from 'linkedom'
import { SettingsInspector } from '@/components/settings/inspector/SettingsInspector'
import { cloneDefaultSettings } from '@/settings/constants'
import type { SettingsSectionId } from '@/settings/schema'
vi.mock('@/i18n/useI18n', () => ({useI18n: () => ({t: (key: string) => key, locale: 'en-US'})}))
function render(section: SettingsSectionId, settings = cloneDefaultSettings()) {
  const html = renderToStaticMarkup(createElement(SettingsInspector, { section, settings, previewAppearance: null,
    cluster: null, credentials: {}, storageBackend: 'local-storage', shortcutStatus: {activeAccelerator: ''},
    probe: null, adapterStatuses: [], onRefreshProbe: () => {}, onOpenContrast: () => {} }))
  return parseHTML('<html><body>' + html + '</body></html>').document
}
describe('R29 context-sensitive settings inspector', () => {
  it('reading summarizes switches instead of rendering a page proof', () => {
    const s = cloneDefaultSettings(); s.reading.recordHistory = false; s.reading.includeDeepLinkInExports = true
    const doc = render('reading', s)
    expect(doc.querySelector('h2')?.textContent).toBe('r29.context.readingOverview')
    expect([...doc.querySelectorAll('dd')].map(e => e.textContent)).toEqual(['settings.notEnabled', s.reading.autoWebViewOnFallback ? 'settings.enabled3' : 'settings.notEnabled', 'settings.enabled3'])
    expect(doc.body.textContent).not.toContain('settings.layoutRealTimePreview')
  })
  it('automation counts configured entries and only their enabled subset without exposing endpoints', () => {
    const s = cloneDefaultSettings()
    s.automation = { rules: [], webhooks: [true,false].map((enabled,i) => ({
      id: 'synthetic-' + i, createdAt: '2026-01-01', updatedAt: '2026-01-02', name: 'do-not-print-channel', type: 'generic' as const, enabled,
      triggers: {dailyBriefing:false,ruleMatches:false,watchedTopics:false,githubReleases:false}, quietHoursMode:'off' as const,
    })) }
    const doc = render('automation', s)
    expect(doc.querySelector('h2')?.textContent).toBe('r29.context.automationOverview')
    expect([...doc.querySelectorAll('dd')].map(e => e.textContent)).toEqual(['0 / 0','1 / 2'])
    expect(doc.body.textContent).not.toContain('do-not-print-channel')
  })
  it('agent describes configured permissions without claiming that a server is running', () => {
    const s = cloneDefaultSettings(); s.agentApi = {enabled:false,allowWrites:true,allowAiExecution:false,allowWebhookPush:false}
    const doc = render('agent', s)
    expect(doc.querySelector('h2')?.textContent).toBe('r29.context.agentOverview')
    expect([...doc.querySelectorAll('dd')].map(e => e.textContent)).toEqual(['settings.notEnabled','settings.enabled3','settings.notEnabled','settings.notEnabled'])
  })
  it('documents all five navigation keys', () => {
    const keys = [...render('shortcuts').querySelectorAll('kbd')].map(e => e.textContent)
    expect(keys).toContain('1 – 5'); expect(keys).not.toContain('1 – 4')
  })
})
