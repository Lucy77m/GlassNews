export function sourceUrlKey(value: string): string {
  const url = URL.parse(value)
  if (!url) return value.trim()
  url.hash = ''
  return url.href
}
