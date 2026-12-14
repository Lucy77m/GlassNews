const namedEntities: Record<string, string> = {
  amp: '&', nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'",
  ldquo: '"', rdquo: '"', lsquo: "'", rsquo: "'",
  hellip: '…', mdash: '—', ndash: '–', bull: '•', middot: '·',
  copy: '©', reg: '®', trade: '™', laquo: '«', raquo: '»',
}

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
    const key = name.toLowerCase()
    if (!key.startsWith('#')) return Object.hasOwn(namedEntities, key) ? namedEntities[key]! : entity
    const point = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1))
    return point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff)
      ? String.fromCodePoint(point)
      : entity
  })
}
