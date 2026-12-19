import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

export interface MobileAppVersion {
  versionName: string | null
  versionCode: string | null
  kind: 'android' | 'native' | 'web-dev' | 'web-build'
}

export interface MobileBuildInfo extends MobileAppVersion {
  rendererSha256: string | null
}

function publicVersionName(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 64
    && /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(value)
    ? value
    : null
}

/** Browser preview version only. Never a fallback for an installed Android app. */
export function getMobileWebBuildVersion(): string | null {
  return typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined'
    ? null
    : publicVersionName(__GN_MOBILE_WEB_PACKAGE_VERSION__)
}

export async function readMobileAppVersion(): Promise<MobileAppVersion> {
  if (!Capacitor.isNativePlatform()) {
    return { versionName: getMobileWebBuildVersion(), versionCode: null, kind: import.meta.env.DEV ? 'web-dev' : 'web-build' }
  }
  if (Capacitor.getPlatform() !== 'android') {
    return { versionName: null, versionCode: null, kind: 'native' }
  }
  try {
    // Existing Capacitor App plugin reads the installed PackageInfo from Android.
    const info = await App.getInfo()
    if (info.id === 'com.glassnews.app.mobile') {
      return {
        versionName: publicVersionName(info.version),
        versionCode: typeof info.build === 'string' && /^[1-9][0-9]{0,18}$/.test(info.build) ? info.build : null,
        kind: 'android',
      }
    }
  } catch {
    // Missing or unavailable platform evidence is unknown, not a guessed version.
  }
  return { versionName: null, versionCode: null, kind: 'android' }
}

async function readLocalRendererFingerprint(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  const abort = new AbortController()
  const deadline = setTimeout(() => abort.abort(), 2000)
  try {
    const url = new URL('./mobile-build.json', document.baseURI)
    if (url.origin !== window.location.origin || !['http:', 'https:'].includes(url.protocol)) return null
    const response = await fetch(url, {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: abort.signal,
    })
    if (!response.ok) return null
    const record = await response.json()
    return record?.schema === 1 && Number.isSafeInteger(record.fileCount) && record.fileCount > 0
      && typeof record.rendererSha256 === 'string' && /^[0-9a-f]{64}$/.test(record.rendererSha256)
      ? record.rendererSha256
      : null
  } catch {
    return null
  } finally {
    clearTimeout(deadline)
  }
}

export async function readMobileBuildInfo(): Promise<MobileBuildInfo> {
  // A development preview has no emitted asset receipt and must not make a missing-file request.
  const renderer = !Capacitor.isNativePlatform() && import.meta.env.DEV
    ? Promise.resolve(null)
    : readLocalRendererFingerprint()
  const [version, rendererSha256] = await Promise.all([readMobileAppVersion(), renderer])
  return { ...version, rendererSha256 }
}
