import { Capacitor } from '@capacitor/core'
import { GLASSNEWS_REPOSITORY_WEB_URL } from '@/contracts/release-repository'
import { GlassNewsAppShortcuts } from './app-shortcut-bridge'
import { getMobileWebBuildVersion } from './mobile-build-info'

export const MOBILE_FEEDBACK_ISSUES_URL = `${GLASSNEWS_REPOSITORY_WEB_URL}/issues`
export type MobileFeedbackResult = 'opened' | 'copy_failed' | 'open_failed' | 'unavailable'

/** A closed schema, not a filter over local app data. Only a recognized build version may vary. */
export function formatWebFeedbackDiagnostics(buildVersion: unknown): string {
  const version = typeof buildVersion === 'string' && buildVersion.length <= 14 &&
    /^(?:0|[1-9][0-9]{0,3})(?:\.(?:0|[1-9][0-9]{0,3})){2}$/u.exec(buildVersion)?.[0] === buildVersion
    ? buildVersion : 'unknown'
  return 'GlassNews Mobile diagnostics\nPlatform: Web\nApp version: ' + version
}

/** Called only by Settings' explicit feedback action. No logs, settings, or app records are read. */
export async function reportMobileFeedback(): Promise<MobileFeedbackResult> {
  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('GlassNewsAppShortcuts')) {
      return 'unavailable'
    }
    try {
      const status = (await GlassNewsAppShortcuts.reportFeedback?.())?.status
      return status === 'opened' || status === 'copy_failed' || status === 'open_failed'
        ? status : 'unavailable'
    } catch {
      return 'unavailable'
    }
  }

  if (typeof document === 'undefined' || typeof navigator === 'undefined') return 'unavailable'
  try {
    if (!navigator.clipboard?.writeText) return 'copy_failed'
    await navigator.clipboard.writeText(formatWebFeedbackDiagnostics(getMobileWebBuildVersion()))
  } catch {
    return 'copy_failed'
  }
  try {
    // Already in a browser. Stay in its current tab to avoid popup blocking after the await.
    const link = document.createElement('a')
    link.href = MOBILE_FEEDBACK_ISSUES_URL
    link.rel = 'noreferrer noopener'
    link.referrerPolicy = 'no-referrer'
    link.target = '_self'
    link.click()
    return 'opened'
  } catch {
    return 'open_failed'
  }
}
