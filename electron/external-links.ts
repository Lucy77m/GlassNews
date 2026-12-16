import { shell, type WebContents } from 'electron'

/** Only hand normal web pages to the OS (xdg-open also accepts files and custom schemes). */
export async function openExternalWebUrl(raw: unknown): Promise<boolean> {
  if (typeof raw !== 'string' || !/^https?:\/\//i.test(raw) || /[\u0000-\u001f\u007f]/.test(raw)) return false
  try {
    const url = new URL(raw)
    if (!url.hostname || url.username || url.password) return false
    await shell.openExternal(url.href)
    return true
  } catch {
    // An incomplete Linux desktop might not have a browser or xdg-open installed.
    return false
  }
}

/** Keep remote pages out of the privileged main and capture renderers. */
export function guardDesktopNavigation(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    void openExternalWebUrl(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    event.preventDefault()
    void openExternalWebUrl(url)
  })
}
