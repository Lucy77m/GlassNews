import { ipcMain } from 'electron'
import type { FeedGroupAssignInput } from '../../src/contracts/r22'
import { getDatabase } from '../backend/database'
import { assignFeedUrlToGroup, listFeedGroups } from '../backend/feed-groups'
import type { MainIpcContext } from './types'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export function registerR22DiscussionsIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('r22:feed-groups-list', () => listFeedGroups(getDatabase()))

  ipcMain.handle('r22:feed-groups-assign', (_event, input: unknown) => {
    const rec = asRecord(input)
    const payload: FeedGroupAssignInput = {
      feedUrl: typeof rec.feedUrl === 'string' ? rec.feedUrl : '',
      ...(typeof rec.feedTitle === 'string' ? { feedTitle: rec.feedTitle } : {}),
      ...(typeof rec.groupId === 'string' ? { groupId: rec.groupId } : {}),
      ...(typeof rec.groupName === 'string' ? { groupName: rec.groupName } : {}),
      ...(typeof rec.parentId === 'string' ? { parentId: rec.parentId } : {}),
    }
    return assignFeedUrlToGroup(getDatabase(), payload)
  })
}
