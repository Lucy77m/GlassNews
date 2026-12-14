import { getPlatformAdapter } from '@/platform'

export async function loadProxiedImage(url: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) return url || null
  const result = await getPlatformAdapter().backend.proxyImage(url)
  return result.ok ? result.dataUrl ?? null : null
}
