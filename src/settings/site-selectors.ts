import { isPrivateOrReservedHost } from '../core/url-safety'

export function validSite(host: string) {
  return host.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)
    && !isPrivateOrReservedHost(host) && !/\.(local|internal|localhost|test|invalid|example|lan)$/.test(host)
}

// Restrict user rules to simple selectors, descendants and direct children.
const atom = /^(?:[a-zA-Z][\w-]*)?(?:[.#][\w-]+|\[[\w-]+(?:=(?:"[\w -]+"|'[\w -]+'|[\w-]+))?\])*/
export function validSelector(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256 || /[\p{Cc}\p{Cf}]/u.test(value)) return false
  let rest = value.trim()
  while (rest) {
    const part = atom.exec(rest)?.[0]
    if (!part) return false
    rest = rest.slice(part.length)
    if (!rest) return true
    const separator = /^(?: *[>,] *| +)/.exec(rest)?.[0]
    if (!separator) return false
    rest = rest.slice(separator.length)
  }
  return false
}

export function sanitizeSiteSelectors(raw: unknown) {
  const rules: Record<string,string> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return rules
  let count = 0
  for (const [host, rule] of Object.entries(raw)) {
    if (!validSite(host) || !validSelector(rule)) continue
    rules[host] = rule.trim()
    if (++count === 100) break
  }
  return rules
}
