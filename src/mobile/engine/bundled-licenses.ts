export const WEB_BUNDLE_LICENSE_FILE = 'web-bundle.json'
const MAX_DOCUMENT_BYTES = 256 * 1024
const LICENSE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export interface BundledWebGrant {
  name: string
  version: string
  identifier: string
  text: string
}

/** Both the build-supplied allowlist and a flat filename are required. */
export function bundledLicenseUrl(file: string, packagedFiles: readonly string[], pageUrl: string): URL {
  if (!LICENSE_NAME.test(file) || (file !== WEB_BUNDLE_LICENSE_FILE && !packagedFiles.includes(file))) {
    throw new Error('Not a bundled license document')
  }
  const base = new URL(pageUrl)
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Unsupported local asset origin')
  }
  const result = new URL('licenses/' + file, base)
  if (result.origin !== base.origin) throw new Error('Bundled license origin changed')
  return result
}

export async function readBundledLicense(
  file: string,
  packagedFiles: readonly string[],
  pageUrl: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<string> {
  const url = bundledLicenseUrl(file, packagedFiles, pageUrl)
  const response = await request(url.href, {
    credentials: 'omit',
    mode: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!response.ok || response.redirected || (response.url && response.url !== url.href) ||
    response.headers.get('content-type')?.trim().toLowerCase().startsWith('text/html') ||
    Number(response.headers.get('content-length')) > MAX_DOCUMENT_BYTES || !response.body) {
    throw new Error('Local license document was not available')
  }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const reader = response.body.getReader()
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_DOCUMENT_BYTES) {
        await reader.cancel()
        throw new Error('Local license document is too large')
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } finally {
    reader.releaseLock()
  }
  if (!text.trim() || /^\s*<(?:!doctype\s+html|html[\s>])/i.test(text)) {
    throw new Error('Expected a non-empty license document')
  }
  return text
}

/** Vite produces this catalog from the actual renderer chunks, not all npm dependencies. */
export function parseBundledWebLicenses(text: string): BundledWebGrant[] {
  const parsed: unknown = JSON.parse(text)
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('No bundled web grants')
  const grants: BundledWebGrant[] = []
  const versions = new Set<string>()
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid bundled web grant')
    const { name, version, identifier, text } = entry
    if (![name, version, identifier, text].every((value) => typeof value === 'string' && value.trim())) {
      throw new Error('Expected a complete bundled web grant')
    }
    const id = name + '@' + version
    if (versions.has(id)) throw new Error('Duplicate bundled web grant')
    versions.add(id)
    grants.push({ name, version, identifier, text })
  }
  return grants
}
