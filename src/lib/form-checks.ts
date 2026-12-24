/** '' means "not set"; null means the text is not a number of zero or more. */
export function optionalAmount(raw: string): number | undefined | null {
  if (!raw.trim()) return undefined
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? value : null
}

export const isClockTime = (raw: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(raw)

/** Accepts "reader@example.org" and "Name <reader@example.org>". */
export const isMailAddress = (raw: string) => /^[^\s@<>]+@[^\s@<>]+$/.test(raw.match(/<([^<>]*)>\s*$/)?.[1] ?? raw.trim())

/** The rule the main process enforces: https, or http on this computer only. */
export function isWebhookAddress(raw: string) {
  try {
    const { protocol, hostname } = new URL(raw)
    return protocol === 'https:' || (protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname))
  } catch {
    return false
  }
}
