import { BrowserWindow, ipcMain } from 'electron'
import { readStoredSettings } from '../settings-service'
import { runSwarm } from '../backend/swarm-runner'
import { askSwarmInterview } from '../backend/swarm-interview'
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
  const baseUrl = str(record.baseUrl, 400)
  if (!/^https?:\/\//i.test(baseUrl)) return null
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
    baseUrl,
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

export function registerSwarmIpc(_ctx: MainIpcContext): void {
  ipcMain.handle('swarm:run', async (_event, raw: unknown) => {
    const input = normalizeSwarmInput(raw)
    if (!input) {
      return { ok: false, errorCode: 'provider_request', error: '推演参数无效' }
    }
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
    let aborted = 0
    for (const [topicId, controller] of controllers) {
      if (target) {
        const running = listSwarmRuns(topicId).find((run) => run.status === 'running')
        if (!running || running.id !== target) continue
      }
      controller.abort()
      aborted += 1
    }
    return aborted > 0
  })

  ipcMain.handle('swarm:runs', (_event, topicId?: unknown) => {
    const id = str(topicId, 120)
    return listSwarmRuns(id || undefined)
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
    const record = asRecord(raw)
    if (!record) return { ok: false, errorCode: 'provider_request', error: '访谈参数无效' }
    const clusterId = str(record.clusterId, 120)
    const runId = str(record.runId, 120)
    const cohortId = str(record.cohortId, 80)
    const question = str(record.question, 400)
    const providerId = str(record.providerId, 120)
    const model = str(record.model, 160)
    const baseUrl = str(record.baseUrl, 400)
    const kind = KINDS.includes(record.kind as BackendSwarmInput['kind'])
      ? (record.kind as BackendSwarmInput['kind'])
      : null
    if (!clusterId || !runId || !cohortId || !question || !providerId || !model || !kind) {
      return { ok: false, errorCode: 'provider_request', error: '访谈参数无效' }
    }
    if (!/^https?:\/\//i.test(baseUrl)) {
      return { ok: false, errorCode: 'provider_request', error: '模型地址无效' }
    }
    const stepHour = Number(record.stepHour)
    return askSwarmInterview({
      clusterId,
      runId,
      cohortId,
      question,
      stepHour: Number.isFinite(stepHour) ? Math.max(0, Math.min(72, Math.round(stepHour))) : 0,
      activeVariables: strList(record.activeVariables, 6, 120),
      providerId,
      baseUrl,
      model,
      kind,
    })
  })
}
