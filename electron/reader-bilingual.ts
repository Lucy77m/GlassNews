import type { WebContents } from 'electron'
import type {
  ReaderWebBilingualEngine,
  ReaderWebBilingualState,
  ReaderWebBilingualStatus,
} from '../src/contracts/backend'
import type {
  TranslationBatchRequest,
  TranslationBatchResponse,
  TranslationTargetLang,
} from '../src/contracts/translation'
import {
  GLASSNEWS_BILINGUAL_WORLD_ID,
  buildBilingualApplyScript,
  buildBilingualCollectScript,
  buildBilingualRestoreScript,
  buildBilingualRuntimeSource,
  type BilingualApplyItem,
  type BilingualCollectResult,
  type BilingualRuntimeStats,
  type BilingualSlotInfo,
} from './reader-bilingual-runtime'
import { isTranslationTargetLang } from '../src/contracts/translation'
import { executeTranslationBatch } from './translation-service'
import { readStoredSettings } from './settings-service'

export interface ReaderBilingualSchedulerOptions {
  getWebContents: () => WebContents | null
  getSettings?: () => unknown
  onStateChange?: (state: ReaderWebBilingualState) => void
  translate?: (request: TranslationBatchRequest) => Promise<TranslationBatchResponse>
}

interface SettingsSnapshot {
  targetLang: TranslationTargetLang
  style: 'editorial' | 'literal'
  networkMode: 'cn-direct' | 'global'
  deeplTier: 'free' | 'pro'
  provider?: {
    id: string
    name: string
    kind: 'openai-compatible' | 'anthropic' | 'ollama'
    baseUrl: string
    model: string
  }
}

interface ScriptEnvelope<T = unknown> {
  ok?: boolean
  result?: T
  stats?: BilingualRuntimeStats
  error?: string
}

const MAX_BATCH_UNITS = 12
const MAX_COLLECT_SLOTS = 24
const POLL_INTERVAL_MS = 380
const MAX_CACHE_ENTRIES = 2000

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function isReaderBilingualEngine(value: unknown): value is ReaderWebBilingualEngine {
  return value === 'free-direct' || value === 'byok-llm' || value === 'deepl'
}

function readSettingsSnapshot(raw: unknown): SettingsSnapshot {
  const root = asRecord(raw)
  const translation = asRecord(root.translation)
  const sources = asRecord(root.sources)
  const byok = asRecord(root.byok)
  const targetLang: TranslationTargetLang = isTranslationTargetLang(translation.targetLang)
    ? translation.targetLang
    : 'zh-CN'
  const style = translation.style === 'literal' ? 'literal' : 'editorial'
  const networkMode = sources.networkMode === 'global' ? 'global' : 'cn-direct'
  const deeplTier = translation.deeplTier === 'pro' ? 'pro' : 'free'
  const slot = asRecord(asRecord(byok.slots).translateModel)
  const providerId = typeof slot.providerId === 'string' ? slot.providerId.trim() : ''
  const model = typeof slot.model === 'string' ? slot.model.trim() : ''
  let provider: SettingsSnapshot['provider']
  const providers = Array.isArray(byok.providers) ? byok.providers : []
  if (providerId && model) {
    for (const rawProvider of providers) {
      const record = asRecord(rawProvider)
      if (String(record.id ?? '') !== providerId || record.enabled !== true) continue
      const kind = record.kind
      const baseUrl = typeof record.baseUrl === 'string' ? record.baseUrl.trim() : ''
      if ((kind === 'openai-compatible' || kind === 'anthropic' || kind === 'ollama') && /^https?:\/\//i.test(baseUrl)) {
        provider = {
          id: providerId,
          name: typeof record.name === 'string' && record.name.trim() ? record.name.trim() : providerId,
          kind,
          baseUrl,
          model,
        }
        break
      }
    }
  }
  return { targetLang, style, networkMode, deeplTier, provider }
}

function initialState(): ReaderWebBilingualState {
  return {
    active: false,
    status: 'idle',
    engine: 'free-direct',
    targetLang: 'zh-CN',
    translated: 0,
    pending: 0,
    total: 0,
  }
}

function stateEquals(a: ReaderWebBilingualState, b: ReaderWebBilingualState): boolean {
  return a.active === b.active && a.status === b.status && a.engine === b.engine &&
    a.targetLang === b.targetLang && a.translated === b.translated &&
    a.pending === b.pending && a.total === b.total && a.error === b.error &&
    a.engineLabel === b.engineLabel
}

/**
 * 原貌网页（WebContentsView）滚屏双语对照调度器：
 * - 仅在用户主动触发时启动，通过隔离世界脚本抽取/插入纯文本译文；
 * - 默认免 Key 多路免费直译，可切换已配置的 AI 精译 / DeepL；
 * - 以 (engine, model, targetLang, textHash) 缓存复用，在途去重；
 * - 页面导航 / 还原 / 切换引擎以 generation token 立即作废在途批次。
 */
export class ReaderBilingualScheduler {
  private readonly options: ReaderBilingualSchedulerOptions
  private state: ReaderWebBilingualState = initialState()
  private generation = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private active = false
  private pumping = false
  private disposed = false
  private readonly cache = new Map<string, string>()
  private readonly inFlight = new Map<string, Promise<TranslationBatchResponse>>()

  constructor(options: ReaderBilingualSchedulerOptions) {
    this.options = options
  }

  getState(): ReaderWebBilingualState {
    return { ...this.state }
  }

  private emit(patch: Partial<ReaderWebBilingualState>): void {
    const next: ReaderWebBilingualState = { ...this.state, ...patch }
    if (stateEquals(this.state, next)) return
    this.state = next
    this.options.onStateChange?.({ ...next })
  }

  private snapshot(): SettingsSnapshot {
    const raw = this.options.getSettings ? this.options.getSettings() : readStoredSettings()
    return readSettingsSnapshot(raw)
  }

  private getWebContents(): WebContents | null {
    const wc = this.options.getWebContents()
    if (!wc || (typeof wc.isDestroyed === 'function' && wc.isDestroyed())) return null
    return wc
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private startTimer(generation: number): void {
    this.clearTimer()
    const timer = setInterval(() => {
      void this.pump(generation)
    }, POLL_INTERVAL_MS)
    const maybeUnref = timer as unknown as { unref?: () => void }
    maybeUnref.unref?.()
    this.timer = timer
  }

  private cacheKey(engine: ReaderWebBilingualEngine, model: string, targetLang: string, hash: string): string {
    return `${engine}|${model}|${targetLang}|${hash}`
  }

  private modelFor(engine: ReaderWebBilingualEngine, snapshot: SettingsSnapshot): string {
    if (engine === 'byok-llm') return snapshot.provider?.model ?? 'unconfigured'
    if (engine === 'deepl') return `deepl-${snapshot.deeplTier}`
    return 'free-direct'
  }

  private cacheSet(key: string, value: string): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value
      if (typeof oldest === 'string') this.cache.delete(oldest)
    }
    this.cache.set(key, value)
  }

  private async runScript<T = unknown>(wc: WebContents, code: string): Promise<ScriptEnvelope<T>> {
    try {
      const result = await wc.executeJavaScriptInIsolatedWorld(GLASSNEWS_BILINGUAL_WORLD_ID, [{ code }])
      if (!result || typeof result !== 'object') return { ok: false, error: '隔离脚本无返回' }
      return result as ScriptEnvelope<T>
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '隔离脚本执行失败' }
    }
  }

  private fail(generation: number, message: string): void {
    if (generation !== this.generation) return
    this.clearTimer()
    this.active = false
    this.emit({
      active: false,
      status: 'error' satisfies ReaderWebBilingualStatus,
      error: message,
    })
  }

  private applyStats(generation: number, stats: BilingualRuntimeStats | undefined): void {
    if (generation !== this.generation || !stats) return
    this.emit({
      total: Math.max(0, Number(stats.total) || 0),
      translated: Math.max(0, Number(stats.translated) || 0),
      pending: Math.max(0, Number(stats.pending) || 0),
    })
  }

  private async applyItems(
    generation: number,
    wc: WebContents,
    items: BilingualApplyItem[],
  ): Promise<BilingualRuntimeStats | undefined> {
    if (items.length === 0) return undefined
    const result = await this.runScript<{ applied: number; stats: BilingualRuntimeStats }>(
      wc,
      buildBilingualApplyScript(items),
    )
    if (generation !== this.generation || !this.active) return undefined
    if (!result.ok) {
      this.fail(generation, result.error || '双语译文写入失败')
      return undefined
    }
    this.applyStats(generation, result.result?.stats)
    return result.result?.stats
  }

  private async translateEntries(
    generation: number,
    engine: ReaderWebBilingualEngine,
    snapshot: SettingsSnapshot,
    entries: Array<{ key: string; text: string }>,
  ): Promise<TranslationBatchResponse | null> {
    const model = this.modelFor(engine, snapshot)
    const missing = entries.filter((entry) => !this.inFlight.has(entry.key))
    if (engine === 'byok-llm' && !snapshot.provider) {
      return {
        ok: false,
        errorCode: 'invalid_request',
        message: '未配置可用的 AI 翻译模型，请在「设置 → AI 与模型」选择翻译模型，或切回免费直译。',
      }
    }
    const request: TranslationBatchRequest = {
      engine,
      networkMode: snapshot.networkMode,
      targetLang: snapshot.targetLang,
      style: snapshot.style,
      glossary: [],
      deeplTier: snapshot.deeplTier,
      ...(engine === 'byok-llm' && snapshot.provider ? { provider: snapshot.provider } : {}),
      units: missing.map((entry) => ({ unitId: entry.key, text: entry.text, fieldKind: 'paragraph' })),
    }
    if (missing.length === 0) return { ok: true, engineLabel: model, items: entries.map((entry) => ({ unitId: entry.key, translatedText: this.cache.get(entry.key) ?? '' })) }
    const translateImpl = this.options.translate ??
      ((req: TranslationBatchRequest) => executeTranslationBatch(req) as unknown as Promise<TranslationBatchResponse>)
    const promise: Promise<TranslationBatchResponse> = Promise.resolve()
      .then(() => translateImpl(request))
      .catch((error): TranslationBatchResponse => ({
        ok: false,
        errorCode: 'network_error',
        message: error instanceof Error ? error.message : '翻译请求失败',
      }))
    for (const entry of missing) this.inFlight.set(entry.key, promise)
    const result = await promise
    for (const entry of missing) this.inFlight.delete(entry.key)
    if (generation !== this.generation) return null
    if (result.ok) {
      for (const item of result.items) {
        const text = typeof item.translatedText === 'string' ? item.translatedText.trim() : ''
        if (text) this.cacheSet(item.unitId, text)
      }
    }
    return result
  }

  /** 执行一轮：增量收集待译块（视口优先）→ 缓存命中秒回 / 未命中批量翻译 → 写回。 */
  async pump(generation: number): Promise<void> {
    if (this.disposed || generation !== this.generation || !this.active || this.pumping) return
    this.pumping = true
    try {
      const wc = this.getWebContents()
      if (!wc) {
        this.fail(generation, '原貌网页已关闭')
        return
      }
      const collected = await this.runScript<BilingualCollectResult>(wc, buildBilingualCollectScript(MAX_COLLECT_SLOTS))
      if (generation !== this.generation || !this.active) return
      if (!collected.ok || !collected.result) {
        this.fail(generation, collected.error || '双语脚本不可用')
        return
      }
      const { stats, slots } = collected.result
      this.applyStats(generation, stats)
      if (stats.pending === 0) {
        this.clearTimer()
        this.emit({ active: true, status: 'complete', pending: 0 })
        return
      }
      const snapshot = this.snapshot()
      const engine = this.state.engine
      if (snapshot.targetLang !== this.state.targetLang) {
        this.emit({ targetLang: snapshot.targetLang })
      }
      const model = this.modelFor(engine, snapshot)
      const immediate: BilingualApplyItem[] = []
      const grouped = new Map<string, { key: string; text: string; slots: BilingualSlotInfo[] }>()
      for (const slot of slots) {
        if (!slot || typeof slot.slotId !== 'string' || typeof slot.text !== 'string') continue
        const key = this.cacheKey(engine, model, snapshot.targetLang, slot.hash)
        const cached = this.cache.get(key)
        if (cached) {
          immediate.push({ slotId: slot.slotId, text: cached, hash: slot.hash })
          continue
        }
        let group = grouped.get(key)
        if (!group) {
          group = { key, text: slot.text, slots: [] }
          grouped.set(key, group)
        }
        group.slots.push(slot)
      }
      let latestStats: BilingualRuntimeStats | undefined
      if (immediate.length > 0) {
        latestStats = await this.applyItems(generation, wc, immediate)
        if (generation !== this.generation) return
      }
      const entries = Array.from(grouped.values()).slice(0, MAX_BATCH_UNITS)
      if (entries.length > 0) {
        const result = await this.translateEntries(
          generation,
          engine,
          snapshot,
          entries.map((entry) => ({ key: entry.key, text: entry.text })),
        )
        if (result === null || generation !== this.generation || !this.active) return
        if (!result.ok) {
          this.fail(generation, result.message || '翻译请求失败')
          return
        }
        const items: BilingualApplyItem[] = []
        for (const item of result.items) {
          const group = grouped.get(item.unitId)
          if (!group) continue
          const text = typeof item.translatedText === 'string' ? item.translatedText.trim() : ''
          if (!text) continue
          for (const slot of group.slots) items.push({ slotId: slot.slotId, text, hash: slot.hash })
        }
        if (items.length > 0) {
          latestStats = await this.applyItems(generation, wc, items)
          if (generation !== this.generation) return
          const label = 'engineLabel' in result && typeof result.engineLabel === 'string' ? result.engineLabel : undefined
          if (label && label !== this.state.engineLabel) this.emit({ engineLabel: label })
        } else {
          this.fail(generation, '翻译结果为空')
          return
        }
      }
      if (latestStats && latestStats.pending === 0) {
        this.clearTimer()
        this.emit({ active: true, status: 'complete', pending: 0 })
      }
    } catch (error) {
      this.fail(generation, error instanceof Error ? error.message : '双语翻译失败')
    } finally {
      this.pumping = false
    }
  }

  /** 用户点击「双语对照」启动：注入隔离运行时并立即执行首轮，之后按滚屏轮询增量推进。 */
  async start(engine?: ReaderWebBilingualEngine): Promise<ReaderWebBilingualState> {
    if (this.disposed) return this.getState()
    const snapshot = this.snapshot()
    const nextEngine: ReaderWebBilingualEngine = isReaderBilingualEngine(engine)
      ? engine
      : isReaderBilingualEngine(this.state.engine) ? this.state.engine : 'free-direct'
    const generation = ++this.generation
    this.clearTimer()
    this.active = true
    this.pumping = false
    const wc = this.getWebContents()
    this.emit({
      active: true,
      status: 'running',
      engine: nextEngine,
      targetLang: snapshot.targetLang,
      translated: 0,
      pending: 0,
      total: 0,
      error: undefined,
      engineLabel: undefined,
    })
    if (!wc) {
      this.fail(generation, '尚未打开原貌网页')
      return this.getState()
    }
    const injected = await this.runScript(wc, buildBilingualRuntimeSource(snapshot.targetLang))
    if (generation !== this.generation) return this.getState()
    if (!injected.ok) {
      this.fail(generation, injected.error || '双语脚本注入失败')
      return this.getState()
    }
    this.startTimer(generation)
    await this.pump(generation)
    return this.getState()
  }

  /** 一键还原原文：删除全部注入译文与标记，作废在途批次。 */
  async restore(): Promise<ReaderWebBilingualState> {
    if (this.disposed) return this.getState()
    const generation = ++this.generation
    this.clearTimer()
    this.active = false
    this.pumping = false
    this.inFlight.clear()
    const wc = this.getWebContents()
    if (wc) {
      await this.runScript(wc, buildBilingualRestoreScript())
    }
    if (generation !== this.generation) return this.getState()
    this.emit({
      active: false,
      status: 'idle',
      translated: 0,
      pending: 0,
      total: 0,
      error: undefined,
      engineLabel: undefined,
    })
    return this.getState()
  }

  /** 切换翻译引擎（免费直译 / AI 精译 / DeepL）：活动状态下先清空当前注入再以新引擎重译。 */
  async switchEngine(engine: unknown): Promise<ReaderWebBilingualState> {
    if (this.disposed || !isReaderBilingualEngine(engine)) return this.getState()
    const wasActive = this.active
    const previousEngine = this.state.engine
    if (engine === previousEngine && wasActive) return this.getState()
    if (!wasActive) {
      this.emit({ engine, error: undefined, engineLabel: undefined })
      return this.getState()
    }
    ++this.generation
    this.clearTimer()
    this.active = false
    this.pumping = false
    this.inFlight.clear()
    const wc = this.getWebContents()
    if (wc) await this.runScript(wc, buildBilingualRestoreScript())
    this.emit({
      engine,
      active: false,
      status: 'running',
      translated: 0,
      pending: 0,
      total: 0,
      error: undefined,
      engineLabel: undefined,
    })
    return this.start(engine)
  }

  /** 页面导航 / 关闭时调用：取消全部在途批次并回到空闲态（新页面的隔离运行时重新注入）。 */
  handleNavigation(): void {
    if (this.disposed) return
    const hadWork = this.active || this.timer !== null || this.state.status !== 'idle'
    this.generation += 1
    this.clearTimer()
    this.active = false
    this.pumping = false
    this.inFlight.clear()
    if (hadWork) {
      this.emit({
        active: false,
        status: 'idle',
        translated: 0,
        pending: 0,
        total: 0,
        error: undefined,
        engineLabel: undefined,
      })
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation += 1
    this.clearTimer()
    this.active = false
    this.inFlight.clear()
  }
}
