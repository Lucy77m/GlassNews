/** The two data layouts already emitted by GlassNews' migration-package exporters.
 * This is a post-decode selector only: it neither changes the package nor replaces either restore validator. */
type ObjectFields = Record<string, unknown>
const record = (value: unknown): value is ObjectFields => !!value && typeof value === 'object' && !Array.isArray(value)

export function selectGnxferBackup(payload: { source?: string; data?: ObjectFields; settings?: ObjectFields; exportedAt: string }):
  | { kind: 'desktop'; backup: ObjectFields; includesSettings: boolean }
  | { kind: 'mobile'; backup: ObjectFields }
  | null {
  const data = payload.data
  if (!record(data)) return null
  if ('backup' in data) {
    const b = data.backup
    if (payload.source === 'mobile' || !record(b) || b.format !== 'glassnews-backup'
      || ![1, 2, 3, 4].some((v) => v === b.schemaVersion) || !record(b.data)) return null
    return { kind: 'desktop', backup: b, includesSettings: record(b.data.settings) }
  }
  // Don't interpret an empty package or an arbitrary settings object as a successful backup.
  if (!['feeds', 'bookmarks', 'trackings', 'readItems'].every((key) => Array.isArray(data[key]))) return null
  return { kind: 'mobile', backup: {
    format: 'glassnews-backup', source: 'glassnews-mobile', schemaVersion: 4, version: 4,
    exportedAt: payload.exportedAt, secretFree: true, data: { ...data, settings: payload.settings ?? {} },
  } }
}
