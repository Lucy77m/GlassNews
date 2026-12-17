import type {
  CitationFormat,
  DossierEvidencePacket,
  DossierPacketSource,
} from '../contracts/dossier'

export interface CitationExportOutput {
  format: CitationFormat
  extension: string
  filename: string
  mimeType: string
  content: string
  sourceCount: number
}

interface ParsedDateParts {
  year: number
  month: number
  day: number
  isoDate: string
}

const ENGLISH_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

function parseDateParts(iso?: string): ParsedDateParts | null {
  if (!iso) return null
  const trimmed = iso.trim()
  if (!trimmed) return null
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return null
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth() + 1
  const day = date.getUTCDate()
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  return {
    year,
    month,
    day,
    isoDate: `${year}-${mm}-${dd}`,
  }
}

/**
 * R17 time honesty rule: ONLY `source-published` and `source-updated` may be
 * exported as publication dates. `unknown`, `feed-fallback`, and `observed-only`
 * MUST NOT fabricate a publication date from `observedAt`.
 */
export function hasHonestPublicationDate(source: DossierPacketSource): boolean {
  return (
    (source.timeBasis === 'source-published' || source.timeBasis === 'source-updated') &&
    parseDateParts(source.publishedAt) !== null
  )
}

function getPublicationParts(source: DossierPacketSource): ParsedDateParts | null {
  if (!hasHonestPublicationDate(source)) return null
  return parseDateParts(source.publishedAt)
}

function getAccessedParts(source: DossierPacketSource, fallbackIso: string): ParsedDateParts | null {
  return parseDateParts(source.observedAt) ?? parseDateParts(fallbackIso)
}

function buildSourceHonestyNote(
  source: DossierPacketSource,
  packet: DossierEvidencePacket,
): string | undefined {
  const notes: string[] = []
  if (!hasHonestPublicationDate(source)) {
    const accessed = getAccessedParts(source, packet.generatedAt)
    notes.push(
      accessed
        ? `发布时间未知（时间依据：${source.timeBasis}）；首次观测于 ${accessed.isoDate}`
        : `发布时间未知（时间依据：${source.timeBasis}）`,
    )
  }
  if (source.isReprint && source.citedOutlet) {
    notes.push(`转述/引用来源：${source.citedOutlet}`)
  }
  if (source.rumorSignal !== 'none' || packet.hasUnverifiedOrDebunked) {
    notes.push(packet.disclaimer || '公开线索汇总 · 未经本应用独立核实')
  }
  return notes.length > 0 ? notes.join('；') : undefined
}

function makeSlug(text: string, fallback: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned || fallback
}

function makeBibtexKey(source: DossierPacketSource): string {
  const labelPart = (source.authorHandle || source.sourceLabel || source.platform || 'src')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 16) || 'src'
  const pub = getPublicationParts(source)
  const yearPart = pub ? String(pub.year) : 'nd'
  return `${labelPart}_${yearPart}_${source.refIndex}`
}

function escapeBibtex(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, ' ')
    .trim()
}

function sanitizeRisLine(value: string): string {
  return value.replace(/\r?\n/g, ' ').trim()
}

export function buildCslJson(packet: DossierEvidencePacket): string {
  const items = packet.sources.map((source) => {
    const pub = getPublicationParts(source)
    const accessed = getAccessedParts(source, packet.generatedAt)
    const note = buildSourceHonestyNote(source, packet)

    const entry: Record<string, unknown> = {
      id: `glassnews-ref-${source.refIndex}`,
      type: 'webpage',
      title: source.title,
      'container-title': source.sourceLabel || source.platform,
      URL: source.url,
    }

    if (source.authorHandle) {
      entry.author = [{ literal: source.authorHandle }]
    } else if (source.sourceLabel) {
      entry.author = [{ literal: source.sourceLabel }]
    }

    if (pub) {
      entry.issued = { 'date-parts': [[pub.year, pub.month, pub.day]] }
    }

    if (accessed) {
      entry.accessed = { 'date-parts': [[accessed.year, accessed.month, accessed.day]] }
    }

    if (note) {
      entry.note = note
    }

    return entry
  })

  return JSON.stringify(items, null, 2)
}

export function buildBibtex(packet: DossierEvidencePacket): string {
  const headerLines: string[] = [
    `% GlassNews Dossier BibTeX Export: ${packet.dossier.title}`,
  ]
  if (packet.hasUnverifiedOrDebunked) {
    headerLines.push(`% Notice: ${packet.disclaimer}`)
  }

  const entries = packet.sources.map((source) => {
    const key = makeBibtexKey(source)
    const pub = getPublicationParts(source)
    const accessed = getAccessedParts(source, packet.generatedAt)
    const note = buildSourceHonestyNote(source, packet)
    const author = source.authorHandle || source.sourceLabel || source.platform

    const fields: string[] = [
      `  title = {${escapeBibtex(source.title)}}`,
      `  author = {${escapeBibtex(author)}}`,
      `  howpublished = {${escapeBibtex(source.sourceLabel || source.platform)}}`,
      `  url = {${escapeBibtex(source.url)}}`,
    ]

    if (pub) {
      fields.push(`  year = {${pub.year}}`)
      fields.push(`  month = {${String(pub.month).padStart(2, '0')}}`)
      fields.push(`  date = {${pub.isoDate}}`)
    }

    if (accessed) {
      fields.push(`  urldate = {${accessed.isoDate}}`)
    }

    if (note) {
      fields.push(`  note = {${escapeBibtex(note)}}`)
    }

    return `@online{${key},\n${fields.join(',\n')}\n}`
  })

  return [...headerLines, '', ...entries].join('\n\n')
}

export function buildRis(packet: DossierEvidencePacket): string {
  const records = packet.sources.map((source) => {
    const pub = getPublicationParts(source)
    const accessed = getAccessedParts(source, packet.generatedAt)
    const note = buildSourceHonestyNote(source, packet)
    const author = source.authorHandle || source.sourceLabel || source.platform

    const lines: string[] = [
      'TY  - ELEC',
      `TI  - ${sanitizeRisLine(source.title)}`,
      `AU  - ${sanitizeRisLine(author)}`,
      `PB  - ${sanitizeRisLine(source.sourceLabel || source.platform)}`,
      `UR  - ${sanitizeRisLine(source.url)}`,
    ]

    if (pub) {
      const mm = String(pub.month).padStart(2, '0')
      const dd = String(pub.day).padStart(2, '0')
      lines.push(`PY  - ${pub.year}`)
      lines.push(`DA  - ${pub.year}/${mm}/${dd}`)
    }

    if (accessed) {
      const mm = String(accessed.month).padStart(2, '0')
      const dd = String(accessed.day).padStart(2, '0')
      lines.push(`Y2  - ${accessed.year}/${mm}/${dd}`)
    }

    if (note) {
      lines.push(`N1  - ${sanitizeRisLine(note)}`)
    }

    lines.push('ER  -')
    return lines.join('\n')
  })

  return records.join('\n\n')
}

export function buildGbt7714(packet: DossierEvidencePacket): string {
  const lines: string[] = []
  if (packet.hasUnverifiedOrDebunked) {
    lines.push(`※ 核查提示：${packet.disclaimer}`, '')
  }

  for (const source of packet.sources) {
    const author = source.authorHandle || source.sourceLabel || source.platform
    const pub = getPublicationParts(source)
    const accessed = getAccessedParts(source, packet.generatedAt)
    const dateSegment = pub
      ? `(${pub.isoDate})[${accessed ? accessed.isoDate : '引用日期未知'}]`
      : `[${accessed ? accessed.isoDate : '引用日期未知'}]`
    const suffix =
      !pub || source.rumorSignal !== 'none'
        ? `（${buildSourceHonestyNote(source, packet)}）`
        : ''
    lines.push(
      `[${source.refIndex}] ${author}. ${source.title}[EB/OL]. ${dateSegment}. ${source.url}.${suffix}`,
    )
  }

  return lines.join('\n')
}

export function buildApa7(packet: DossierEvidencePacket): string {
  const lines: string[] = []
  if (packet.hasUnverifiedOrDebunked) {
    lines.push(`Note: ${packet.disclaimer}`, '')
  }

  for (const source of packet.sources) {
    const author = source.authorHandle || source.sourceLabel || source.platform
    const pub = getPublicationParts(source)
    const accessed = getAccessedParts(source, packet.generatedAt)
    const datePart = pub
      ? `(${pub.year}, ${ENGLISH_MONTHS[pub.month - 1]} ${pub.day})`
      : '(n.d.)'
    const sitePart = source.sourceLabel || source.platform
    const retrievalPart = accessed
      ? `Retrieved ${ENGLISH_MONTHS[accessed.month - 1]} ${accessed.day}, ${accessed.year}, from ${source.url}`
      : source.url
    const notePart =
      source.rumorSignal !== 'none' || packet.hasUnverifiedOrDebunked
        ? ` [${packet.disclaimer}]`
        : ''

    lines.push(
      `${author}. ${datePart}. ${source.title}. ${sitePart}. ${retrievalPart}${notePart}`,
    )
  }

  return lines.join('\n\n')
}

export function buildCitationExport(
  packet: DossierEvidencePacket,
  format: CitationFormat,
): CitationExportOutput {
  const slug = makeSlug(packet.dossier.title, 'dossier-citations')
  switch (format) {
    case 'csl-json':
      return {
        format,
        extension: 'csl.json',
        filename: `${slug}.csl.json`,
        mimeType: 'application/json',
        content: buildCslJson(packet),
        sourceCount: packet.sources.length,
      }
    case 'bibtex':
      return {
        format,
        extension: 'bib',
        filename: `${slug}.bib`,
        mimeType: 'application/x-bibtex',
        content: buildBibtex(packet),
        sourceCount: packet.sources.length,
      }
    case 'ris':
      return {
        format,
        extension: 'ris',
        filename: `${slug}.ris`,
        mimeType: 'application/x-research-info-systems',
        content: buildRis(packet),
        sourceCount: packet.sources.length,
      }
    case 'gbt7714':
      return {
        format,
        extension: 'txt',
        filename: `${slug}-gbt7714.txt`,
        mimeType: 'text/plain',
        content: buildGbt7714(packet),
        sourceCount: packet.sources.length,
      }
    case 'apa7':
      return {
        format,
        extension: 'txt',
        filename: `${slug}-apa7.txt`,
        mimeType: 'text/plain',
        content: buildApa7(packet),
        sourceCount: packet.sources.length,
      }
  }
}
