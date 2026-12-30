import { BrowserWindow, ipcMain } from 'electron'
import { readStoredSettings } from '../settings-service'
import { runSwarm } from '../backend/swarm-runner'
import { askSwarmInterview, listFailedInterviewUsage } from '../backend/swarm-interview'
import { resolveStoredSwarmProvider } from '../backend/swarm-provider'
import {
  deleteSwarmRun,
  getSwarmRun,
  listSwarmInterviews,
  listSwarmRuns,
  clearSwarmInterviews,
} from '../backend/swarm-store'
import type { BackendSwarmInput, SwarmDepth, SwarmProgressEvent } from '../../src/contracts/swarm'
import type { MainIpcContext } from './types'

const DEPTHS: SwarmDepth[] = ['quick', 'standard', 'deep']
const KINDS: Array<BackendSwarmInput['kind']> = ['openai-compatible', 'anthropic', 'ollama']
const SHOCK_HOURS = [0, 12, 24]

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function str(value: unknown, max = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function strList(value: unknown, max = 4, itemMax = 120): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => str(item, itemMax))
    .filter(Boolean)
    .slice(0, max)
}

function normalizeSwarmInput(raw: unknown): BackendSwarmInput | null {
  const record = asRecord(raw)
  if (!record) return null
  const clusterId = str(record.clusterId, 120)
  const providerId = str(record.providerId, 120)
  const model = str(record.model, 160)
  const kind = KINDS.includes(record.kind as BackendSwarmInput['kind'])
    ? (record.kind as BackendSwarmInput['kind'])
    : null
  if (!clusterId || !providerId || !model || !kind) return null
  const depth = DEPTHS.includes(record.depth as SwarmDepth)
    ? (record.depth as SwarmDepth)
    : 'standard'
  const shockHour = SHOCK_HOURS.includes(Number(record.shockHour))
    ? (Number(record.shockHour) as 0 | 12 | 24)
    : 0
  const parentRunId = str(record.parentRunId, 120)
  return {
    clusterId,
    providerId,
    model,
    kind,
    baseUrl: '',
    depth,
    variableIds: strList(record.variableIds, 6, 80),
    customNotes: strList(record.customNotes, 4, 120),
    parentRunId: parentRunId || undefined,
    shockHour,
  }
}

function resolveTokenBudget(): number {
  try {
    const byok = asRecord(asRecord(readStoredSettings())?.byok)
    const value = Number(byok?.swarmTokenBudget)
    if (Number.isFinite(value) && value >= 4000) return Math.min(100_000, Math.round(value))
  } catch {
    // 设置不可读时退回默认预算
  }
  return 16_000
}

function broadcast(event: SwarmProgressEvent): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.isDestroyed()) continue
    window.webContents.send('swarm:event', event)
  }
}

/** 单进程内推演中止控制器：topicId → AbortController。 */
const controllers = new Map<string, AbortController>()

let pendingInterviews=0
const interviewControllers = new Map<string, AbortController>()
const interviewKey = (runId: string, cohortId: string) => `${runId}:${cohortId}`
export function hasActiveInterview(){return pendingInterviews>0}
export function registerSwarmIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('swarm:run', async (_event, raw: unknown) => {
    if(_ctx.backupRestoreInFlight) return {ok:false,error:'工作台正在恢复'}
    const normalized = normalizeSwarmInput(raw)
    if (!normalized) {
      return { ok: false, errorCode: 'provider_request', error: '推演参数无效' }
    }
    const provider = resolveStoredSwarmProvider(readStoredSettings(), normalized.providerId)
    if (!provider) {
      return {
        ok: false,
        errorCode: 'provider_request',
        error: '所选模型服务不存在或未启用，请在「设置 → AI 与模型」检查',
      }
    }
    const input = { ...normalized, baseUrl: provider.baseUrl, kind: provider.kind }
    if (controllers.has(input.clusterId)) {
      return {
        ok: false,
        errorCode: 'run_in_progress',
        error: '该专题已有推演正在进行，请先中止',
      }
    }
    const controller = new AbortController()
    controllers.set(input.clusterId, controller)
    try {
      return await runSwarm(input, {
        signal: controller.signal,
        tokenBudget: resolveTokenBudget(),
        emit: broadcast,
      })
    } finally {
      controllers.delete(input.clusterId)
    }
  })

  ipcMain.handle('swarm:abort', (_event, runId?: unknown) => {
    const target = typeof runId === 'string' ? runId.trim() : ''
    if (!target) return false
    const run = getSwarmRun(target)
    if (!run || run.status !== 'running') return false
    const controller = controllers.get(run.topicId)
    if (!controller) return false
    controller.abort()
    return true
  })

  ipcMain.handle('swarm:runs', (_event, topicId?: unknown) => {
    const id = str(topicId, 120)
    // 列表只回摘要（不携带完整时间轴/总评 payload），详情由 swarm:run-detail 按需读取。
    return listSwarmRuns(id || undefined, { includeDoc: false })
  })

  ipcMain.handle('swarm:run-detail', (_event, runId: unknown) => {
    const id = str(runId, 120)
    return id ? getSwarmRun(id) : null
  })

  ipcMain.handle('swarm:delete-run', (_event, runId: unknown) => {
    const id = str(runId, 120)
    return id ? deleteSwarmRun(id) : false
  })

  ipcMain.handle('swarm:interviews', (_event, runId: unknown, cohortId?: unknown) => {
    const id = str(runId, 120)
    if (!id) return []
    return listSwarmInterviews(id, str(cohortId, 80) || undefined)
  })

  ipcMain.handle('swarm:interviews-clear', (_event, runId: unknown, cohortId?: unknown) => {
    const id = str(runId, 120)
    if (!id) return false
    clearSwarmInterviews(id, str(cohortId, 80) || undefined)
    return true
  })

  ipcMain.handle('swarm:interview', async (_event, raw: unknown) => {
    if(_ctx.backupRestoreInFlight) return {ok:false,error:'工作台正在恢复'}
    const record = asRecord(raw)
    if (!record) return { ok: false, errorCode: 'provider_request', error: '访谈参数无效' }
    const clusterId = str(record.clusterId, 120)
    const runId = str(record.runId, 120)
    const cohortId = str(record.cohortId, 80)
    const question = str(record.question, 400)
    const providerId = str(record.providerId, 120)
    const model = str(record.model, 160)
    const kind = KINDS.includes(record.kind as BackendSwarmInput['kind'])
      ? (record.kind as BackendSwarmInput['kind'])
      : null
    if (!clusterId || !runId || !cohortId || !question || !providerId || !model || !kind) {
      return { ok: false, errorCode: 'provider_request', error: '访谈参数无效' }
    }
    const provider = resolveStoredSwarmProvider(readStoredSettings(), providerId)
    if (!provider) {
      return {
        ok: false,
        errorCode: 'provider_request',
        error: '所选模型服务不存在或未启用，请在「设置 → AI 与模型」检查',
      }
    }
    const stepHour = Number(record.stepHour)
    const key = interviewKey(runId, cohortId)
    const controller = new AbortController()
    interviewControllers.set(key, controller)
    pendingInterviews++
    return askSwarmInterview({
      previewOnly:record.previewOnly===true,
      clusterId,
      runId,
      cohortId,
      question,
      stepHour: Number.isFinite(stepHour) ? Math.max(0, Math.min(72, Math.round(stepHour))) : 0,
      activeVariables: strList(record.activeVariables, 6, 120),
      providerId,
      baseUrl: provider.baseUrl,
      model,
      kind: provider.kind,
    }, {
      signal: controller.signal,
      tokenBudget: Math.min(8000,Math.max(2000,Math.round(Number(asRecord(asRecord(readStoredSettings())?.byok)?.interviewTokenBudget)||4000))),
    }).finally(()=>{
      pendingInterviews--
      if (interviewControllers.get(key) === controller) interviewControllers.delete(key)
    })
  })

  ipcMain.handle('swarm:interview-abort', (_event, runId?: unknown, cohortId?: unknown) => {
    const id = str(runId, 120)
    const cohort = str(cohortId, 80)
    if (!id || !cohort) return false
    const controller = interviewControllers.get(interviewKey(id, cohort))
    if (!controller) return false
    controller.abort()
    return true
  })

  ipcMain.handle('swarm:interview-failed-usage', (_event, runId?: unknown, cohortId?: unknown) => {
    const id = str(runId, 120)
    if (!id) return []
    return listFailedInterviewUsage(id, str(cohortId, 80) || undefined)
  })
}
