/** What a merge needs to be undone. Only ids and the topic's own public labels, never article text. */
export interface CurationTopicFields {
  headline: string
  neutralSummary?: string
  domainTheme?: string
  category?: string
  tagsJson?: string
}

export interface CurationPayload {
  /** Sources that belonged to the merged topic only. */
  movedSourceIds?: string[]
  /** Sources both topics already had. */
  sharedSourceIds?: string[]
  topic?: CurationTopicFields
}

export const MAX_CURATION_SOURCE_IDS = 5000
const MAX_ID_LENGTH = 200

function readIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_CURATION_SOURCE_IDS) return undefined
  return value.every((id) => typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LENGTH) ? [...new Set(value)] : undefined
}

function readTopic(value: unknown): CurationTopicFields | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const text = (key: string, max: number) => typeof raw[key] === 'string' ? raw[key].slice(0, max) : undefined
  const headline = text('headline', 500)
  if (!headline) return undefined
  const neutralSummary = text('neutralSummary', 4000)
  const domainTheme = text('domainTheme', 80)
  const category = text('category', 80)
  let tagsJson: string | undefined
  try {
    const tags: unknown = JSON.parse(text('tagsJson', 4000) ?? '')
    if (Array.isArray(tags) && tags.every((tag) => typeof tag === 'string')) tagsJson = JSON.stringify(tags)
  } catch { /* Tags are optional. */ }
  return {
    headline,
    ...(neutralSummary ? { neutralSummary } : {}),
    ...(domainTheme ? { domainTheme } : {}),
    ...(category ? { category } : {}),
    ...(tagsJson ? { tagsJson } : {}),
  }
}

/** Accepts the stored text or a parsed object. A malformed list counts as missing instead of as empty. */
export function parseCurationPayload(raw: unknown): CurationPayload | null {
  let value = raw
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw) } catch { return null }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const movedSourceIds = readIds(record.movedSourceIds)
  const sharedSourceIds = readIds(record.sharedSourceIds)
  const topic = readTopic(record.topic)
  return {
    ...(movedSourceIds ? { movedSourceIds } : {}),
    ...(sharedSourceIds ? { sharedSourceIds } : {}),
    ...(topic ? { topic } : {}),
  }
}
