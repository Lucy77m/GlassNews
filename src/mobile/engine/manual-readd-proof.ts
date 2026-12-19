import type { LocalSyncEnvelope, LocalSyncTombstone } from '@/contracts/r21'
import type { MobileRepository, MobileTombstoneRow } from '@/mobile/storage'
import type { MobileAtomicWriter } from '@/mobile/storage/atomic-writes'

type ManualKind = 'bookmark' | 'tracking'
type Receipt = { issuer: string; removedBy: string; removedAt: string; addedAt: string }
const isManualKind = (kind: string): kind is ManualKind => kind === 'bookmark' || kind === 'tracking'
const known = (s: string): boolean => Boolean(s && s !== 'unknown')
const key = (kind: ManualKind, id: string): string => 'manual-readd:' + kind + ':' + id
const later = (a: string, b: string): boolean => Number.isFinite(Date.parse(a)) && Number.isFinite(Date.parse(b)) && Date.parse(a) > Date.parse(b)

/** Installation-private evidence, never a backup or sync entity. Only an explicit Library action records it. */
export async function rememberManualAdd(tx: MobileAtomicWriter, kind: ManualKind, id: string, removed: MobileTombstoneRow | undefined, addedAt: string): Promise<void> {
  const issuer = await tx.getKv('device_id')
  if (!removed || !issuer || !known(issuer) || !known(removed.device_id) || !later(addedAt, removed.deleted_at)) {
    return forgetManualAdd(tx, kind, id)
  }
  const receipt: Receipt = { issuer, removedBy: removed.device_id, removedAt: removed.deleted_at, addedAt }
  await tx.setKv(key(kind, id), JSON.stringify(receipt))
}

export async function forgetManualAdd(tx: Pick<MobileAtomicWriter, 'getKv' | 'setKv'>, kind: ManualKind, id: string): Promise<void> {
  const k = key(kind, id)
  if (await tx.getKv(k)) await tx.setKv(k, '')
}

/** Discard ONLY a previously observed, exactly identified deletion at this installation;
 * another device cannot infer intent from timestamps or from a restored/imported row. */
export async function honorLocalManualAdds(repo: MobileRepository, envelope: LocalSyncEnvelope): Promise<LocalSyncEnvelope> {
  const tombs = envelope.tombstones ?? []
  if (!tombs.some(t => t && isManualKind(t.kind))) return envelope
  const issuer = await repo.getKv('device_id')
  if (!issuer || !known(issuer)) return envelope
  const [bookmarks, trackings] = await Promise.all([
    tombs.some(t => t?.kind === 'bookmark') ? repo.listBookmarks() : Promise.resolve([]),
    tombs.some(t => t?.kind === 'tracking') ? repo.listTopicTrackings() : Promise.resolve([]),
  ])
  const rows = new Map<string, string>()
  for (const row of bookmarks) if (row.created_at === row.updated_at) rows.set(key('bookmark', row.item_key), row.created_at)
  for (const row of trackings) rows.set(key('tracking', row.topic_id), row.updated_at)
  const waived = new Set<LocalSyncTombstone>()
  const recreated = new Map<string, string>()
  const candidates: Array<{ t: LocalSyncTombstone; k: string; current: string }> = []
  for (const t of tombs) {
    if (!t || !isManualKind(t.kind) || !known(t.deviceId)) continue
    const k = key(t.kind, t.id), current = rows.get(k)
    if (!current || !later(current, t.deletedAt)) continue
    candidates.push({ t, k, current })
  }

  // Bound concurrent local reads and share a single receipt across duplicate tombstones.
  const keys = [...new Set(candidates.map(candidate => candidate.k))]
  const receipts = new Map<string, string | null>()
  let cursor = 0
  async function readNext(): Promise<void> {
    const k = keys[cursor++]
    if (k === undefined) return
    receipts.set(k, await repo.getKv(k))
    return readNext()
  }
  await Promise.all(Array.from({ length: Math.min(4, keys.length) }, readNext))
  for (const { t, k, current } of candidates) {
    let r: Partial<Receipt> | null = null
    const raw = receipts.get(k)
    try { r = raw ? JSON.parse(raw) as Partial<Receipt> : null } catch { /* Missing evidence: deletion wins. */ }
    if (r?.issuer !== issuer || r.removedBy !== t.deviceId || r.removedAt !== t.deletedAt || r.addedAt !== current) continue
    waived.add(t)
    recreated.set(k, current)
  }
  if (!waived.size) return envelope
  return { ...envelope, tombstones: tombs.filter(t => !waived.has(t)),
    entities: (envelope.entities ?? []).filter(e => {
      if (!e || !isManualKind(e.kind)) return true
      const cutoff = recreated.get(key(e.kind, e.id))
      return !cutoff || later(e.updatedAt, cutoff)
    }) }
}
