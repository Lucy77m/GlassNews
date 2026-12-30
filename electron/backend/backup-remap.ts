import type { SQLInputValue } from 'node:sqlite'
import type { GlassNewsBackupV4 } from '../backup-types'

/** New ids for backup records whose id is taken by a different record here. Kinds never mix. */
export interface IdMaps {
  topics: Map<string, string>
  sources: Map<string, string>
  snapshots: Map<string, string>
  changes: Map<string, string>
}

export const countMappedIds = (maps: IdMaps) => maps.topics.size + maps.sources.size + maps.snapshots.size + maps.changes.size

type Kind = keyof IdMaps
type Json = Record<string, unknown>

/** Every property that holds a reference inside a stored JSON document. Anything else is content and stays as written. */
const REFERENCE_FIELDS: Record<string, Kind> = {
  topicId: 'topics', topicIds: 'topics', clusterId: 'topics',
  sourceId: 'sources', sourceIds: 'sources', citedSourceIds: 'sources', verificationSourceIds: 'sources',
  snapshotId: 'snapshots', fromSnapshotId: 'snapshots', toSnapshotId: 'snapshots',
}

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

type Row = Record<string, SQLInputValue>

function createRemapper(maps: IdMaps) {
  /** One reference. `topic:<id>` is the compound form used by read marks and citations. */
  function ref<T>(kind: Kind, value: T): T {
    if (typeof value !== 'string') return value
    const direct = maps[kind].get(value)
    if (direct) return direct as T
    return value.startsWith('topic:') ? `topic:${ref('topics', value.slice(6))}` as T : value
  }
  const refs = (kind: Kind, value: unknown) => Array.isArray(value) ? value.map((item: unknown) => ref(kind, item)) : ref(kind, value)

  function references(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(references)
    if (!isObject(value)) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) =>
      [key, Object.hasOwn(REFERENCE_FIELDS, key) ? refs(REFERENCE_FIELDS[key], item) : references(item)]))
  }
  function document<T extends SQLInputValue | undefined>(text: T, change: (value: unknown) => unknown = references): T {
    if (typeof text !== 'string' || !text) return text
    try {
      return JSON.stringify(change(JSON.parse(text))) as T
    } catch {
      return text
    }
  }
  const idList = <T extends SQLInputValue | undefined>(kind: Kind, text: T) => document(text, (value) => refs(kind, value))
  const snapshotRow = (row: Row): Row =>
    ({ ...row, id: ref('snapshots', row.id), topic_id: ref('topics', row.topic_id), source_ids_json: idList('sources', row.source_ids_json) })
  const changeRow = (row: Row): Row => ({
    ...row, id: ref('changes', row.id), topic_id: ref('topics', row.topic_id),
    from_snapshot_id: ref('snapshots', row.from_snapshot_id), to_snapshot_id: ref('snapshots', row.to_snapshot_id),
    source_ids_json: idList('sources', row.source_ids_json),
  })
  return { ref, references, document, idList, snapshotRow, changeRow }
}

/** Snapshot and change rows as a restore would store them, for comparing with what is already stored. */
export function remapHistoryRows(maps: IdMaps) {
  const { snapshotRow, changeRow } = createRemapper(maps)
  return { snapshotRow, changeRow }
}

export function remapBackup(backup: GlassNewsBackupV4, maps: IdMaps): GlassNewsBackupV4 {
  if (!countMappedIds(maps)) return backup
  const { ref, references, document, idList, snapshotRow, changeRow } = createRemapper(maps)
  const owned = (kind: Kind) => (value: unknown) =>
    isObject(value) ? { ...references(value) as Json, id: ref(kind, value.id) } : value
  const mapList = (value: unknown, change: (item: unknown) => unknown) => Array.isArray(value) ? value.map(change) : value
  const byTopic = (value: unknown, change: (item: unknown) => unknown = references) =>
    isObject(value) ? Object.fromEntries(Object.entries(value).map(([id, item]) => [ref('topics', id), change(item)])) : value
  const cluster = (value: unknown) => isObject(value)
    ? { ...owned('topics')(value) as Json, sources: mapList(value.sources, owned('sources')) }
    : value

  function workspace(value: Json): Json {
    return {
      ...value,
      trackings: byTopic(value.trackings),
      snapshots: mapList(value.snapshots, owned('snapshots')),
      changes: mapList(value.changes, owned('changes')),
      capsules: mapList(value.capsules, references),
      customClusters: mapList(value.customClusters, cluster),
      appendedSourcesByCluster: byTopic(value.appendedSourcesByCluster, (list) => mapList(list, owned('sources'))),
      clusterOverrides: byTopic(value.clusterOverrides, (item) => item),
      demoRefreshStepByCluster: byTopic(value.demoRefreshStepByCluster, (item) => item),
      savedArticles: mapList(value.savedArticles, owned('sources')),
    }
  }

  const { data } = backup
  const { evidence, dossiers, r20, r21, r23 } = data
  return {
    ...backup,
    data: {
      ...data,
      workspace: data.workspace && definedLike(data.workspace, workspace(data.workspace)),
      debateRuns: data.debateRuns.map((row) => ({ ...row, topic_id: ref('topics', row.topic_id), output_json: document(row.output_json) })),
      swarmRuns: data.swarmRuns.map((row) => ({ ...row, topic_id: ref('topics', row.topic_id), payload_json: document(row.payload_json) })),
      swarmInterviews: data.swarmInterviews.map((row) => ({
        ...row, cluster_id: ref('topics', row.cluster_id), cited_source_ids_json: idList('sources', row.cited_source_ids_json),
      })),
      readItems: data.readItems.map((row) => row.item_key.startsWith('topic:') ? { ...row, item_key: ref('topics', row.item_key) } : row),
      dailyBriefings: data.dailyBriefings.map((row) => ({ ...row, payload_json: document(row.payload_json) })),
      ...(evidence ? {
        evidence: {
          topics: evidence.topics.map((row) => ({ ...row, id: ref('topics', row.id) })),
          sources: evidence.sources.map((row) => ({ ...row, id: ref('sources', row.id) })),
          topic_sources: evidence.topic_sources.map((row) =>
            ({ ...row, topic_id: ref('topics', row.topic_id), source_id: ref('sources', row.source_id) })),
          topic_snapshots: evidence.topic_snapshots.map(snapshotRow),
          topic_changes: evidence.topic_changes.map(changeRow),
          topic_identity_map: evidence.topic_identity_map.map((row) => ({ ...row, topic_id: ref('topics', row.topic_id) })),
          feed_sources: evidence.feed_sources.map((row) => ({ ...row, source_id: ref('sources', row.source_id) })),
        },
      } : {}),
      ...(dossiers ? {
        dossiers: {
          ...dossiers,
          dossierItems: dossiers.dossierItems.map((row) => row.item_kind === 'topic' || row.item_kind === 'saved'
            ? { ...row, entity_id: ref(row.item_kind === 'topic' ? 'topics' : 'sources', row.entity_id) }
            : row),
          dossierDrafts: dossiers.dossierDrafts.map((row) => ({ ...row, payload_json: document(row.payload_json) })),
        },
      } : {}),
      ...(r20 ? {
        r20: {
          ...r20,
          copilotSessions: r20.copilotSessions.map((row) =>
            row.scope_kind === 'topic' ? { ...row, scope_entity_id: ref('topics', row.scope_entity_id) } : row),
          copilotMessages: r20.copilotMessages.map((row) => ({ ...row, citations_json: document(row.citations_json) })),
        },
      } : {}),
      ...(r21 ? {
        r21: {
          ...r21,
          weeklyReviews: r21.weeklyReviews.map((row) =>
            ({ ...row, topic_ids_json: idList('topics', row.topic_ids_json), payload_json: document(row.payload_json) })),
          localSyncTombstones: r21.localSyncTombstones.map((row) =>
            row.entity_kind === 'tracking' || (row.entity_kind === 'read_state' && row.entity_id.startsWith('topic:'))
              ? { ...row, entity_id: ref('topics', row.entity_id) }
              : row),
        },
      } : {}),
      ...(r23 ? {
        r23: {
          ...r23,
          topicCurationOverrides: r23.topicCurationOverrides.map((row) => ({
            ...row,
            source_id: ref('sources', row.source_id),
            from_topic_id: ref('topics', row.from_topic_id),
            to_topic_id: ref('topics', row.to_topic_id),
            ...(row.undo ? {
              undo: {
                ...row.undo,
                ...(row.undo.movedSourceIds ? { movedSourceIds: row.undo.movedSourceIds.map((id) => ref('sources', id)) } : {}),
                ...(row.undo.sharedSourceIds ? { sharedSourceIds: row.undo.sharedSourceIds.map((id) => ref('sources', id)) } : {}),
              },
            } : {}),
          })),
        },
      } : {}),
    },
  }
}

/** Keeps the original shape: a key the workspace never had is not added. */
function definedLike(original: Json, changed: Json): Json {
  return Object.fromEntries(Object.entries(changed).filter(([key]) => Object.hasOwn(original, key)))
}
