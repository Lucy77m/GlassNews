import { ipcMain } from 'electron'
import type { FrontPageQuery } from '../../src/contracts/front-page'
import type { PersonalTrack } from '../../src/contracts/progress'
import { isCurationCategoryKey } from '../../src/core/personal-curation-key-pure'
import { getDatabase } from '../backend/database'
import { buildFrontPageOverview, getReportDifferenceById } from '../backend/front-page'
import { asRecord } from '../desktop-settings'
import { readStoredSettings } from '../settings-service'
import type { MainIpcContext } from './types'

function bounded(value: unknown, size = 120): string {
  return typeof value === 'string' ? value.trim().slice(0, size) : ''
}

const categories = ['all', 'ai', 'hot', 'tech', 'finance', 'society', 'culture', 'sports']

function parseCustomScope(input: unknown): FrontPageQuery['customScope'] {
  if (input === undefined) return undefined
  const raw = asRecord(input)
  const key = bounded(raw.key, 180)
  if (!key.startsWith('custom:') || !isCurationCategoryKey(key)) throw new Error('Invalid front page category')
  const ids = Array.isArray(raw.topicIds) ? raw.topicIds : []
  return {
    key: key as `custom:${string}`,
    topicIds: [...new Set(ids.slice(0, 10000).filter((id): id is string => typeof id === 'string' && id.length <= 256 && /^[^\s\p{Cc}]+$/u.test(id)))],
  }
}

export function sanitizeFrontPageQuery(input: unknown): FrontPageQuery {
  const raw = asRecord(input)
  const category = categories.includes(raw.category as string) ? raw.category as FrontPageQuery['category'] : undefined
  const trackRaw = asRecord(raw.track)
  const trackId = bounded(trackRaw.id)
  const track: PersonalTrack | undefined = trackId ? {
    id: trackId,
    name: bounded(trackRaw.name),
    category: categories.includes(trackRaw.category as string) ? trackRaw.category as PersonalTrack['category'] : undefined,
    keyword: bounded(trackRaw.keyword),
    excludeKeyword: bounded(trackRaw.excludeKeyword),
    ruleId: bounded(trackRaw.ruleId),
    customTopicId: bounded(trackRaw.customTopicId),
  } : undefined
  const lifecycleFilter = raw.lifecycleFilter === 'new' || raw.lifecycleFilter === 'surging' || raw.lifecycleFilter === 'cross'
    ? raw.lifecycleFilter
    : undefined
  const regionFilter = raw.regionFilter === 'cn' || raw.regionFilter === 'en' ? raw.regionFilter : undefined
  const subfilter = bounded(raw.subfilter, 60)
  const readTopicIds = Array.isArray(raw.readTopicIds)
    ? raw.readTopicIds.filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim().slice(0, 160)).slice(0, 2000)
    : undefined
  const customScope = parseCustomScope(raw.customScope)
  return {
    category,
    track,
    ...(customScope ? { customScope } : {}),
    ...(lifecycleFilter ? { lifecycleFilter } : {}),
    ...(regionFilter ? { regionFilter } : {}),
    ...(raw.unreadOnly === true ? { unreadOnly: true } : {}),
    ...(subfilter ? { subfilter } : {}),
    ...(raw.includeBroadAi === true ? { includeBroadAi: true } : {}),
    ...(readTopicIds ? { readTopicIds } : {}),
  }
}

export function registerFrontPageIpc(ctx: MainIpcContext): void {
  function database() {
    if (ctx.backupRestoreInFlight || ctx.isQuitting) throw new Error('Workspace is unavailable')
    return getDatabase()
  }
  ipcMain.handle('backend:get-front-page-overview', (_event, input: unknown) => {
    const query = sanitizeFrontPageQuery(input)
    return buildFrontPageOverview(database(), readStoredSettings(), query, new Date(), process.platform === 'win32')
  })
  ipcMain.handle('backend:get-report-difference', (_event, topicId: unknown, differenceId: unknown) =>
    getReportDifferenceById(database(), bounded(topicId), bounded(differenceId, 400), readStoredSettings(), process.platform === 'win32'))
}
