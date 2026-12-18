import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import type { RenderedXhsCard } from '@/lib/export-xhs-cards'

/**
 * Stage A4 W1 — share a rendered 3:4 PNG card (binary base64, never UTF-8 encoded)
 * via FileProvider on native, or Web Share Level 2 on browsers.
 */
export async function shareRenderedCard(card: RenderedXhsCard, title: string): Promise<boolean> {
  const base64 = card.dataUrl.slice(card.dataUrl.indexOf(',') + 1)
  try {
    const result = await Filesystem.writeFile({
      path: `exports/${card.filename}`,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    })
    if (result.uri) {
      await Share.share({ title, files: [result.uri], dialogTitle: title })
      return true
    }
  } catch {
    // Fall through to Web Share Level 2
  }
  try {
    if (typeof fetch === 'function' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const response = await fetch(card.dataUrl)
      if (!response.ok) return false
      const blob = await response.blob()
      const file = new File([blob], card.filename, { type: 'image/png' })
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] })
        return true
      }
    }
  } catch {
    // no-op
  }
  return false
}
