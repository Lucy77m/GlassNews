import { getDesktopBridge } from './desktop-bridge'
import { getDossierBridge } from './dossier-bridge'

type SaveResult = 'saved' | 'canceled' | 'failed'
const textTypes = {
  html: 'text/html',
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  opml: 'text/x-opml',
  gnxfer: 'application/octet-stream',
}

function browserDownload(filename: string, href: string) {
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
  }
}

// Desktop sessions cancel all browser downloads. Only the native dialog chooses a path.
export async function saveGeneratedFile(filename: string, content: string): Promise<SaveResult> {
  try {
    const extension = filename.split('.').pop()?.toLowerCase()
    if (!extension || !content) return 'failed'
    const bridge = getDossierBridge()
    if (!bridge && getDesktopBridge()) return 'failed'
    if (extension === 'png') {
      if (!content.startsWith('data:image/png;base64,')) return 'failed'
      if (!bridge) {
        browserDownload(filename, content)
        return 'saved'
      }
      const result = await bridge.savePngCards({
        singleFile: true,
        folderHint: '',
        cards: [{ filename, dataUrl: content }],
      })
      if (result.canceled) return 'canceled'
      return result.ok && result.savedCount === 1 ? 'saved' : 'failed'
    }
    if (!Object.hasOwn(textTypes, extension)) return 'failed'
    if (bridge) {
      const result = await bridge.saveTextFile({
        title: filename,
        suggestedFilename: filename,
        extensions: [extension],
        filterName: extension.toUpperCase(),
        content,
      })
      return result.canceled ? 'canceled' : result.ok ? 'saved' : 'failed'
    }
    const type = textTypes[extension as keyof typeof textTypes] + ';charset=utf-8'
    const href = URL.createObjectURL(new Blob([content], { type }))
    try {
      browserDownload(filename, href)
      return 'saved'
    } finally {
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    }
  } catch {
    return 'failed'
  }
}
