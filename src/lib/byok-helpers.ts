import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { SettingsSectionId, DesktopSettingsV1 as SettingsV1, SlotKey } from '@/settings/schema'

export function parseModelListDraft(raw: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

const SLOT_KEYS: SlotKey[] = [
  'clusterModel',
  'translateModel',
  'fastDebateModel',
  'swarmAgentModel',
  'reportModel',
]

export function hasSectionModifications(
  settings: SettingsV1,
  section: SettingsSectionId,
): boolean {
  switch (section) {
    case 'appearance': {
      const a = settings.appearance
      const d = DEFAULT_SETTINGS.appearance
      if (
        a.paperTheme !== d.paperTheme || Boolean(a.deskPaper) ||
        a.sansFont !== d.sansFont ||
        a.serifFont !== d.serifFont ||
        a.fontScale !== d.fontScale ||
        a.bodyLeading !== d.bodyLeading ||
        a.measureCh !== d.measureCh ||
        a.density !== d.density ||
        a.sidebarDefault !== d.sidebarDefault ||
        a.rightRailDefault !== d.rightRailDefault ||
        a.startupView !== d.startupView ||
        settings.motion.mode !== DEFAULT_SETTINGS.motion.mode
      ) {
        return true
      }
      const r = settings.reading
      const dr = DEFAULT_SETTINGS.reading
      const t = settings.translation
      const dt = DEFAULT_SETTINGS.translation
      return (
        r.defaultLens !== dr.defaultLens ||
        r.liveWireSort !== dr.liveWireSort ||
        (r.preferEditorialOverHotboard ?? false) !== (dr.preferEditorialOverHotboard ?? false) ||
        r.defaultDomain !== dr.defaultDomain ||
        r.swarmStepHour !== dr.swarmStepHour ||
        r.autoWebViewOnFallback !== dr.autoWebViewOnFallback ||
        (r.frontPageDefault ?? dr.frontPageDefault) !== dr.frontPageDefault ||
        t.engine !== dt.engine ||
        t.targetLang !== dt.targetLang ||
        t.displayMode !== dt.displayMode ||
        t.style !== dt.style ||
        t.autoTranslateOnOpen !== dt.autoTranslateOnOpen ||
        t.autoTranslateListTitles !== dt.autoTranslateListTitles ||
        t.includeInMarkdownExport !== dt.includeInMarkdownExport ||
        t.customGlossary !== dt.customGlossary ||
        (r.recordHistory ?? true) !== (dr.recordHistory ?? true) ||
        (r.includeDeepLinkInExports ?? true) !== (dr.includeDeepLinkInExports ?? true) ||
        (r.onboardingDismissed ?? false) !== (dr.onboardingDismissed ?? false) ||
        (r.readerFontFamily ?? 'serif') !== (dr.readerFontFamily ?? 'serif') ||
        (r.readerMeasure ?? 'standard') !== (dr.readerMeasure ?? 'standard')
      )
    }
    case 'byok': {
      const b = settings.byok
      const db = DEFAULT_SETTINGS.byok
      const t = settings.translation
      const dt = DEFAULT_SETTINGS.translation
      if (
        b.catalogVersion !== db.catalogVersion ||
        b.debateMaxRounds !== db.debateMaxRounds ||
        b.swarmTokenBudget !== db.swarmTokenBudget ||
        b.providers.length !== db.providers.length ||
        t.engine !== dt.engine ||
        t.deeplTier !== dt.deeplTier
      ) {
        return true
      }
      if (
        SLOT_KEYS.some(
          (k) =>
            b.slots[k].providerId !== db.slots[k].providerId ||
            b.slots[k].model !== db.slots[k].model,
        )
      ) {
        return true
      }
      return JSON.stringify(b.providers) !== JSON.stringify(db.providers)
    }
    case 'sources': {
      const s = settings.sources
      const ds = DEFAULT_SETTINGS.sources
      return (
        s.networkMode !== ds.networkMode ||
        s.refreshIntervalMin !== ds.refreshIntervalMin ||
        s.clusterSensitivity !== ds.clusterSensitivity ||
        s.externalRsshubUrl !== ds.externalRsshubUrl ||
        s.customProxyUrl !== ds.customProxyUrl ||
        s.customRssUrls.length > 0 ||
        s.mutedKeywords.length > 0 ||
        s.boostKeywords.length > 0 ||
        JSON.stringify(s.enabledAdapters) !== JSON.stringify(ds.enabledAdapters)
      )
    }
    case 'diagnostics':
      return (
        (settings.desktop.enableProtocolHandler ?? true) !==
          (DEFAULT_SETTINGS.desktop.enableProtocolHandler ?? true) ||
        JSON.stringify(settings.backup?.autoBackup ?? {}) !==
          JSON.stringify(DEFAULT_SETTINGS.backup?.autoBackup ?? {})
      )
    case 'automation': {
      const e = settings.export
      const de = DEFAULT_SETTINGS.export
      const rem = settings.reminders
      const drem = DEFAULT_SETTINGS.reminders
      return (
        e.defaultFormat !== de.defaultFormat ||
        e.posterScale !== de.posterScale ||
        e.includeSourceFooter !== de.includeSourceFooter ||
        e.filenameTemplate !== de.filenameTemplate ||
        rem.inAppDueBanner !== drem.inAppDueBanner ||
        rem.desktopNotifications !== drem.desktopNotifications ||
        rem.notifyOnStartup !== drem.notifyOnStartup ||
        rem.onlyPinnedTopics !== drem.onlyPinnedTopics ||
        rem.mutedUntil !== drem.mutedUntil ||
        settings.shortcuts.globalCapture !== DEFAULT_SETTINGS.shortcuts.globalCapture ||
        JSON.stringify(settings.agentApi ?? {}) !== JSON.stringify(DEFAULT_SETTINGS.agentApi ?? {}) ||
        JSON.stringify(settings.automation ?? { rules: [], webhooks: [] }) !==
          JSON.stringify(DEFAULT_SETTINGS.automation ?? { rules: [], webhooks: [] })
      )
    }
  }
}
