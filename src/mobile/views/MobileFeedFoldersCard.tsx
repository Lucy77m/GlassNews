import { useCallback, useEffect, useState } from 'react'
import { FolderPlus, FolderTree, Pencil, Trash2 } from 'lucide-react'
import type {
  MobileFeedGroupMemberRow,
  MobileFeedGroupRow,
  MobileFeedRow,
  MobileRepository,
} from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import type { MobileTranslateFn } from './time-format'

interface MobileFeedFoldersCardProps {
  repo: MobileRepository | null
  feeds: MobileFeedRow[]
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
}

/** Stage A4 W1 — feed_groups folder tree: create / rename / delete folders and assign feeds. */
export function MobileFeedFoldersCard({ repo, feeds, t, onShowToast }: MobileFeedFoldersCardProps) {
  const [groups, setGroups] = useState<MobileFeedGroupRow[]>([])
  const [members, setMembers] = useState<MobileFeedGroupMemberRow[]>([])
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [selectedFeedUrl, setSelectedFeedUrl] = useState('')
  const [pendingDelete, setPendingDelete] = useState<MobileFeedGroupRow | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    if (!repo) return
    const [g, m] = await Promise.all([repo.listFeedGroups(), repo.listFeedGroupMembers()])
    setGroups(g.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)))
    setMembers(m)
  }, [repo])

  useEffect(() => {
    void reload()
  }, [reload])

  const activeFeedUrl = selectedFeedUrl || feeds[0]?.url || ''

  const addFolder = async () => {
    if (!repo || busy) return
    const name = newName.trim()
    if (!name) return
    setBusy(true)
    try {
      await repo.upsertFeedGroup({
        id: `group-${Date.now().toString(36)}`,
        name: name.slice(0, 120),
        parent_id: null,
        sort_order: groups.length,
        source: 'manual',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      setNewName('')
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const saveRename = async (group: MobileFeedGroupRow) => {
    if (!repo) return
    const name = editName.trim()
    if (!name) return
    await repo.upsertFeedGroup({ ...group, name: name.slice(0, 120), updated_at: new Date().toISOString() })
    setEditingId(null)
    await reload()
  }

  const doDeleteFolder = async () => {
    if (!repo || !pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    await repo.deleteFeedGroup(target.id)
    await reload()
    onShowToast(t('mobile.a3.common.delete'))
  }

  const assignFeed = async (groupId: string) => {
    if (!repo || !activeFeedUrl) return
    const feed = feeds.find((f) => f.url === activeFeedUrl)
    await repo.upsertFeedGroupMember({
      group_id: groupId,
      feed_url: activeFeedUrl,
      feed_title: feed?.title || activeFeedUrl,
      created_at: new Date().toISOString(),
    })
    await reload()
  }

  const removeMember = async (groupId: string, feedUrl: string) => {
    if (!repo) return
    await repo.deleteFeedGroupMember(groupId, feedUrl)
    await reload()
  }

  return (
    <div className="gn-mobile-card space-y-3 p-4" data-testid="mobile-feed-folders-card">
      <div className="flex items-center gap-2">
        <FolderTree className="h-4 w-4" />
        <h2 className="text-sm font-semibold">{t('mobile.a3.channels.foldersTitle')}</h2>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={t('mobile.a3.channels.folderNamePlaceholder')}
          aria-label={t('mobile.a3.channels.folderNamePlaceholder')}
          className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
          data-testid="folder-new-input"
        />
        <button
          type="button"
          disabled={busy || !newName.trim()}
          onClick={() => void addFolder()}
          className="gn-mobile-touch inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
          data-testid="folder-add-btn"
        >
          <FolderPlus className="h-4 w-4" />
          <span>{t('mobile.a3.channels.addFolder')}</span>
        </button>
      </div>

      {feeds.length > 0 ? (
        <label className="block space-y-1">
          <span className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.assignFolder')}</span>
          <select
            value={activeFeedUrl}
            onChange={(e) => setSelectedFeedUrl(e.target.value)}
            className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm"
            data-testid="folder-assign-select"
          >
            {feeds.map((f) => (
              <option key={f.id} value={f.url}>
                {f.title || f.url}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {groups.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.folderEmpty')}</p>
      ) : (
        <ul className="space-y-2">
          {groups.map((group) => {
            const groupMembers = members.filter((m) => m.group_id === group.id)
            return (
              <li key={group.id} className="rounded-lg border border-[var(--rule)] bg-[var(--canvas)] p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  {editingId === group.id ? (
                    <div className="flex min-w-0 flex-1 gap-1.5">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label={t('mobile.a3.channels.renameFolder')}
                        className="gn-mobile-touch min-w-0 flex-1 rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void saveRename(group)}
                        className="gn-mobile-touch rounded-full border border-[var(--ink)] px-2.5 font-medium"
                      >
                        {t('mobile.a3.common.save')}
                      </button>
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-[var(--ink)]">{group.name}</p>
                      <p className="text-[var(--muted)]">
                        {t('mobile.a3.channels.folderMembers', { count: groupMembers.length })}
                      </p>
                    </div>
                  )}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(group.id)
                        setEditName(group.name)
                      }}
                      aria-label={t('mobile.a3.channels.renameFolder')}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(group)}
                      aria-label={t('mobile.a3.channels.deleteFolder')}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {feeds.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => void assignFeed(group.id)}
                    className="gn-mobile-touch mt-1.5 rounded-full border border-[var(--rule-strong)] px-2.5 text-xs text-[var(--ink)]"
                  >
                    {t('mobile.a3.channels.assignFolder')}
                  </button>
                ) : null}
                {groupMembers.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 border-t border-[var(--rule)] pt-1.5">
                    {groupMembers.map((m) => (
                      <li key={`${m.group_id}:${m.feed_url}`} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 flex-1 truncate text-[var(--muted)]">{m.feed_title || m.feed_url}</span>
                        <button
                          type="button"
                          onClick={() => void removeMember(m.group_id, m.feed_url)}
                          aria-label={t('mobile.library.remove')}
                          className="gn-mobile-touch rounded-full px-2 text-[var(--muted)]"
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}

      <MobileConfirmSheet
        open={pendingDelete !== null}
        title={t('mobile.a3.channels.deleteFolder')}
        message={pendingDelete?.name ?? ''}
        danger
        t={t}
        onConfirm={() => void doDeleteFolder()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}
