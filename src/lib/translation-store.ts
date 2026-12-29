import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { decodeDisplayEntities } from './editorial-display'
import { createSerializedSave, type SaveStatus } from './serialized-save'
import type { TopicCluster } from '@/contracts/glassnews'
import type {
  TranslationBatchRequest,
  TranslationCacheEntry,
  TranslationCacheStoreV1,
  TranslationDisplayMode,
  TranslationEngineKind,
  TranslationEngineTier,
  TranslationErrorCode,
  TranslationUnitInput,
} from '@/contracts/translation'
import type { lookupSampleTranslation as SampleLookupFn } from '@/data/mock/translations'
import { MODEL_LABEL_VERSION, normalizeRecordModelLabel } from './model-label-compat'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  computeGlossaryFingerprint,
  computeTranslationCacheKey,
  detectTextLanguage,
  mergeGlossaryEntries,
  needsTranslation,
  normalizeTranslationText,
  pruneTranslationCacheEntries,
} from './translation-lang'
import { tr } from '@/i18n/runtime'

const MAX_CACHE_ENTRIES = 5000
const WRITE_DEBOUNCE_MS = 800
const BATCH_MAX_UNITS = 8
export const LIST_BATCH_MAX_UNITS = 10
const LOW_COOLDOWN_MS = 45_000
const BATCH_MAX_CHARS = 6000

export interface TranslationStoreSnapshot {
  cache: TranslationCacheStoreV1
  hydrated: boolean
  pendingKeys: ReadonlySet<string>
  errorByKey: Record<string, { code: TranslationErrorCode; message: string }>
  sessionDisplayMode: TranslationDisplayMode | null
  revision: number
  saveStatus?: SaveStatus
  saveError?: string
}

function emptyStore(): TranslationCacheStoreV1 {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    entries: {},
    labelVersion: MODEL_LABEL_VERSION,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function inferTranslationEngineTier(entry: {
  engineTier?: unknown
  engineLabel: string
  origin: 'live' | 'sample'
}): TranslationEngineTier {
  if (
    entry.engineTier === 'free' ||
    entry.engineTier === 'ai' ||
    entry.engineTier === 'deepl' ||
    entry.engineTier === 'sample'
  ) {
    return entry.engineTier
  }
  if (entry.origin === 'sample') return 'sample'
  if (entry.engineLabel.startsWith('免费直译')) return 'free' // i18n-exempt: legacy stored Chinese engine label
  if (/^DeepL\b/i.test(entry.engineLabel)) return 'deepl'
  return 'ai'
}

export function sanitizeTranslationCacheStore(raw: unknown): TranslationCacheStoreV1 {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.entries)) {
    return emptyStore()
  }

  const rawLabelVersion =
    typeof raw.labelVersion === 'number' && Number.isFinite(raw.labelVersion) ? raw.labelVersion : 0
  const needsLabelNormalization = rawLabelVersion < MODEL_LABEL_VERSION

  const entries: Record<string, TranslationCacheEntry> = {}
  for (const [key, item] of Object.entries(raw.entries)) {
    if (!isRecord(item)) continue
    if (
      typeof item.cacheKey !== 'string' ||
      typeof item.sourceText !== 'string' ||
      typeof item.translatedText !== 'string' ||
      typeof item.targetLang !== 'string' ||
      typeof item.style !== 'string' ||
      typeof item.engineLabel !== 'string'
    ) {
      continue
    }
    const normalizedLabel = needsLabelNormalization
      ? normalizeRecordModelLabel(item.engineLabel)
      : item.engineLabel
    const origin = item.origin === 'sample' ? 'sample' : 'live'
    entries[key] = {
      cacheKey: item.cacheKey,
      sourceText: item.sourceText,
      translatedText: item.translatedText,
      detectedLang:
        item.detectedLang === 'zh' ||
        item.detectedLang === 'en' ||
        item.detectedLang === 'ja' ||
        item.detectedLang === 'ko'
          ? item.detectedLang
          : 'other',
      targetLang:
        item.targetLang === 'zh-TW' || item.targetLang === 'en' || item.targetLang === 'ja'
          ? item.targetLang
          : 'zh-CN',
      style: item.style === 'literal' ? 'literal' : 'editorial',
      engineLabel: normalizedLabel,
      engineTier: inferTranslationEngineTier({
        engineTier: item.engineTier,
        engineLabel: normalizedLabel,
        origin,
      }),
      origin,
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      lastAccessedAt:
        typeof item.lastAccessedAt === 'string' ? item.lastAccessedAt : new Date().toISOString(),
    }
  }

  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    entries: pruneTranslationCacheEntries(entries, MAX_CACHE_ENTRIES),
    labelVersion: needsLabelNormalization ? MODEL_LABEL_VERSION : rawLabelVersion,
  }
}

/** 判断一份原始数据是否会在水合时被归一（供 hydrate 决定是否回写一次）。 */
export function needsTranslationLabelWriteback(raw: unknown): boolean {
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.entries)) return false
  const labelVersion =
    typeof raw.labelVersion === 'number' && Number.isFinite(raw.labelVersion) ? raw.labelVersion : 0
  return labelVersion < MODEL_LABEL_VERSION
}

let state: TranslationStoreSnapshot = {
  cache: emptyStore(),
  hydrated: false,
  pendingKeys: new Set<string>(),
  errorByKey: {},
  sessionDisplayMode: null,
  revision: 0,
}

const listeners = new Set<() => void>()
let observedCache = state.cache
let cacheRevision = 0
let hydrationPromise: Promise<void> | null = null
let generation = 0
type SampleLookup = typeof SampleLookupFn
let sampleLookup: SampleLookup | null = null

/** Sample translations exist only in the browser preview of a development build; packaged builds never carry them. */
export function setSampleTranslations(lookup: SampleLookup | null): void {
  sampleLookup = lookup
}
let lowCooldownUntil = 0
const keyListeners = new Map<string, Set<() => void>>()
const modeListeners = new Set<() => void>()

function subscribeKeys(keys: readonly string[], listener: () => void) {
  for (const key of keys) {
    let listeners = keyListeners.get(key)
    if (!listeners) keyListeners.set(key, listeners = new Set())
    listeners.add(listener)
  }
  return () => {
    for (const key of keys) {
      const listeners = keyListeners.get(key)
      listeners?.delete(listener)
      if (!listeners?.size) keyListeners.delete(key)
    }
  }
}

function emitKeys(keys: Iterable<string>) {
  const affected = new Set<() => void>()
  for (const key of keys) keyListeners.get(key)?.forEach((listener) => affected.add(listener))
  affected.forEach((listener) => listener())
}

function subscribeMode(listener: () => void) {
  modeListeners.add(listener)
  return () => { modeListeners.delete(listener) }
}

export function useTranslationDisplayMode(settings?: SettingsV1): TranslationDisplayMode {
  const snapshot = () => state.sessionDisplayMode ?? settings?.translation.displayMode ?? 'original'
  return useSyncExternalStore(subscribeMode, snapshot, snapshot)
}

export function useTranslationKeySnapshot(text: string, settings?: SettingsV1, allowSample = true, observeStatus = true, cacheScope?: string) {
  const key = useMemo(() => settings ? computeKeyForSettings(text, settings, cacheScope) : '', [
    text, settings, cacheScope,
  ])
  const subscribe = useCallback((listener: () => void) => key ? subscribeKeys([key], listener) : () => {}, [key])
  const cached = useSyncExternalStore(subscribe, () => state.cache.entries[key])
  const pending = useSyncExternalStore(subscribe, () => observeStatus && state.pendingKeys.has(key))
  const error = useSyncExternalStore(subscribe, () => observeStatus ? state.errorByKey[key] : undefined)
  const mode = useTranslationDisplayMode(settings)
  const entry = cached ?? (settings && allowSample ? resolveTranslationEntry(text, settings, { cacheKey: key }) : null)
  return { entry, pending, error, mode }
}

export function useHasFreeTranslation(texts: readonly string[], settings?: SettingsV1): boolean {
  const keys = useMemo(() => settings ? texts.map((text) => computeKeyForSettings(text, settings)) : [], [texts, settings])
  const subscribe = useCallback((listener: () => void) => subscribeKeys(keys, listener), [keys])
  const snapshot = () => keys.some((key, index) => {
    const entry = settings && resolveTranslationEntry(texts[index]!, settings, { cacheKey: key })
    return entry && (entry.engineTier === 'free' || entry.origin === 'sample')
  })
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

function emit(): void {
  if (observedCache !== state.cache) {
    observedCache = state.cache
    cacheRevision += 1
  }
  state = { ...state, revision: state.revision + 1 }
  listeners.forEach((listener) => listener())
}

const cacheSaver = createSerializedSave<TranslationCacheStoreV1>(
  (cache) => getPlatformAdapter().translation.saveCache(cache),
  (saveStatus, saveError) => {
    const wasError = state.saveStatus === 'error'
    if (state.saveStatus === saveStatus && state.saveError === saveError) return
    if (wasError || saveStatus === 'error') {
      state = { ...state, saveStatus, saveError }
      emit()
    }
  },
  WRITE_DEBOUNCE_MS,
)
export const flushTranslations = () => cacheSaver.flush()
function scheduleSave(): void { cacheSaver.schedule(state.cache) }
export function retryTranslationSave(): void { cacheSaver.retry() }

export function resetTranslationStoreForTests(): void {
  sampleLookup = null
  generation += 1
  lowCooldownUntil = 0
  void cacheSaver.discardPending()
  hydrationPromise = null
  state = {
    cache: emptyStore(),
    hydrated: false,
    pendingKeys: new Set<string>(),
    errorByKey: {},
    sessionDisplayMode: null,
    revision: 0,
  }
  emitKeys(keyListeners.keys())
  modeListeners.forEach((listener) => listener())
  emit()
}

export async function hydrateTranslationStore(): Promise<void> {
  if (state.hydrated) return
  if (hydrationPromise) return hydrationPromise

  const hydrationGeneration = generation
  hydrationPromise = (async () => {
    try {
      if (import.meta.env.DEV && import.meta.env.MODE !== 'test' && getPlatformAdapter().runtime === 'browser') {
        void import('@/data/mock/translations').then((samples) => {
          setSampleTranslations(samples.lookupSampleTranslation)
          emitKeys(keyListeners.keys())
          emit()
        })
      }
      const raw = await getPlatformAdapter().translation.loadCache()
      if (hydrationGeneration !== generation) return
      const shouldWriteback = needsTranslationLabelWriteback(raw)
      const sanitized = sanitizeTranslationCacheStore(raw)
      state = {
        ...state,
        cache: sanitized,
        hydrated: true,
      }
      emitKeys(keyListeners.keys())
      emit()
      // 归一后的展示名只回写一次；写入 labelVersion 后下次启动不再触发。
      if (shouldWriteback) {
        scheduleSave()
      }
    } catch {
      if (hydrationGeneration === generation) {
        state = { ...state, hydrated: true }
        emit()
      }
    } finally {
      if (hydrationGeneration === generation) hydrationPromise = null
    }
  })()

  return hydrationPromise
}

export function getEffectiveDisplayMode(settings: SettingsV1): TranslationDisplayMode {
  return state.sessionDisplayMode ?? settings.translation.displayMode
}

export function setSessionDisplayMode(mode: TranslationDisplayMode): void {
  if (state.sessionDisplayMode === mode) return
  state = { ...state, sessionDisplayMode: mode }
  modeListeners.forEach((listener) => listener())
  emit()
}

function buildGlossary(custom: string) {
  const glossary = mergeGlossaryEntries(custom)
  return { custom, glossary, glossaryFingerprint: computeGlossaryFingerprint(glossary) }
}

let lastGlossary: ReturnType<typeof buildGlossary> | undefined

function getGlossary(custom: string) {
  if (lastGlossary?.custom !== custom) lastGlossary = buildGlossary(custom)
  return lastGlossary
}

export function computeKeyForSettings(text: string, settings: SettingsV1, cacheScope?: string): string {
  const { glossaryFingerprint } = getGlossary(settings.translation.customGlossary)
  const key = computeTranslationCacheKey({
    text,
    targetLang: settings.translation.targetLang,
    style: settings.translation.style,
    glossaryFingerprint,
  })
  return cacheScope ? cacheScope + ':' + key : key
}

export function resolveTranslationEntry(
  text: string,
  settings: SettingsV1,
  opts?: { allowSample?: boolean; cacheKey?: string },
): {
  translatedText: string
  engineLabel: string
  engineTier: TranslationEngineTier
  origin: 'live' | 'sample'
  cacheKey: string
} | null {
  const cacheKey = opts?.cacheKey ?? computeKeyForSettings(text, settings)
  const cached = state.cache.entries[cacheKey]
  if (cached) {
    return {
      translatedText: cached.translatedText,
      engineLabel: cached.engineLabel,
      engineTier: inferTranslationEngineTier(cached),
      origin: cached.origin,
      cacheKey,
    }
  }

  if (opts?.allowSample !== false) {
    const sample = sampleLookup?.(text, settings.translation.targetLang)
    if (sample) {
      return {
        translatedText: sample.translatedText,
        engineLabel: sample.engineLabel,
        engineTier: 'sample',
        origin: 'sample',
        cacheKey,
      }
    }
  }

  return null
}

export function getCachedTranslationText(text: string, settings: SettingsV1): string | undefined {
  const entry = state.cache.entries[computeKeyForSettings(text, settings)]
  return entry?.origin === 'live' ? entry.translatedText : undefined
}

const readCacheRevision = () => cacheRevision
const noCacheRevision = () => 0

export function useTranslationCacheRevision(enabled = true): number {
  return useSyncExternalStore(subscribe, enabled ? readCacheRevision : noCacheRevision, noCacheRevision)
}

export function isTranslationKeyPending(cacheKey: string): boolean {
  return state.pendingKeys.has(cacheKey)
}

export function getTranslationErrorForKey(
  cacheKey: string,
): { code: TranslationErrorCode; message: string } | undefined {
  return state.errorByKey[cacheKey]
}

export function shouldAutoTranslate(settings: SettingsV1): boolean {
  return settings.translation.engine === 'free-direct' && settings.translation.autoTranslateOnOpen !== false
}

export function collectClusterTranslatableUnits(
  cluster: TopicCluster,
  targetLang: SettingsV1['translation']['targetLang'],
): TranslationUnitInput[] {
  const seen = new Set<string>()
  const units: TranslationUnitInput[] = []

  const pushUnit = (
    unitId: string,
    rawText: string,
    fieldKind: TranslationUnitInput['fieldKind'],
  ) => {
    const normalized = normalizeTranslationText(rawText)
    if (!normalized || seen.has(normalized)) return
    if (!needsTranslation(normalized, targetLang)) return
    seen.add(normalized)
    units.push({
      unitId,
      text: rawText,
      fieldKind,
      sourceLangHint: detectTextLanguage(normalized),
      contextHeadline: cluster.headline,
    })
  }

  pushUnit('headline:' + cluster.id, cluster.headline, 'title')
  pushUnit('summary:' + cluster.id, cluster.neutralSummary, 'excerpt')
  for (const stance of [...cluster.enStances, ...cluster.cnStances]) {
    for (const quote of stance.representativeQuotes) {
      pushUnit(`quote:${cluster.id}:${stance.platform}:${quote.sourceId}`, quote.text, 'quote')
    }
  }

  for (const src of cluster.sources) {
    pushUnit(`source-title:${cluster.id}:${src.id}`, src.title, 'title')
    pushUnit(`source-excerpt:${cluster.id}:${src.id}`, src.excerpt, 'excerpt')
  }

  return units
}

export function countUntranslatedUnits(
  units: TranslationUnitInput[],
  settings: SettingsV1,
  opts?: { treatSampleAsTranslated?: boolean },
): number {
  const allowSample = opts?.treatSampleAsTranslated ?? true
  let count = 0
  for (const unit of units) {
    const hit = resolveTranslationEntry(unit.text, settings, { allowSample })
    if (!hit) count += 1
  }
  return count
}

type Priority = 'high' | 'low'
type WorkItem = { unit: TranslationUnitInput; cacheKey: string }
type Options = { force?: boolean; signal?: AbortSignal; engineOverride?: TranslationEngineKind; priority?: Priority; cacheScope?: string }
type Result = { translatedCount: number; skippedCount: number; errorCode?: TranslationErrorCode; errorMessage?: string }

type QueuedBatch = () => Promise<void>
const queues: Record<Priority, QueuedBatch[]> = { high: [], low: [] }
let draining = false

async function drainQueue() {
  if (draining) return
  draining = true
  let next = queues.high.shift() ?? queues.low.shift()
  while (next) {
    await next()
    next = queues.high.shift() ?? queues.low.shift()
  }
  draining = false
}

function enqueueBatch<T>(priority: Priority, run: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    queues[priority].push(async () => {
      try {
        resolve(await run())
      } catch (error) {
        reject(error)
      }
    })
    void drainQueue()
  })
}

function chunkTranslationUnits(items: WorkItem[], maxUnits: number): WorkItem[][] {
  const chunks: WorkItem[][] = []
  let current: WorkItem[] = []
  let charSum = 0
  for (const item of items) {
    const len = item.unit.text.length
    if (current.length > 0 && (current.length >= maxUnits || charSum + len > BATCH_MAX_CHARS)) {
      chunks.push(current)
      current = []
      charSum = 0
    }
    current.push(item)
    charSum += len
  }
  if (current.length) chunks.push(current)
  return chunks
}

export async function translateUnits(units: TranslationUnitInput[], settings: SettingsV1, opts?: Options): Promise<Result> {
  const priority = opts?.priority ?? 'high'
  const low = priority === 'low'
  const requestGeneration = generation
  const engine = opts?.engineOverride ?? settings.translation.engine
  const aborted = () => opts?.signal?.aborted || requestGeneration !== generation
  const result: Result = { translatedCount: 0, skippedCount: units.length }
  if (aborted()) return { ...result, errorCode: 'aborted', errorMessage: tr('common.translationCanceled') }
  if (low && (engine !== 'free-direct' || Date.now() < lowCooldownUntil)) return result
  await hydrateTranslationStore()
  if (aborted()) return { ...result, errorCode: 'aborted', errorMessage: tr('common.translationCanceled') }

  const { glossary } = getGlossary(settings.translation.customGlossary)
  const slot = settings.byok.slots.translateModel
  const provider = settings.byok.providers.find((item) => item.id === slot.providerId) ?? settings.byok.providers[0]
  const request: Omit<TranslationBatchRequest, 'units'> = {
    engine,
    networkMode: settings.sources.networkMode,
    targetLang: settings.translation.targetLang,
    style: settings.translation.style,
    glossary,
    deeplTier: settings.translation.deeplTier,
    provider: provider ? {
      id: provider.id, name: provider.name, kind: provider.kind, baseUrl: provider.baseUrl, model: slot.model,
    } : undefined,
  }
  const work = new Map<string, WorkItem>()
  for (const unit of units) {
    const text = decodeDisplayEntities(unit.text)
    if (!needsTranslation(text, request.targetLang)) continue
    const cacheKey = computeKeyForSettings(unit.text, settings, opts?.cacheScope)
    if (!work.has(cacheKey)) work.set(cacheKey, { unit: { ...unit, text }, cacheKey })
  }

  for (const batch of chunkTranslationUnits([...work.values()], low ? LIST_BATCH_MAX_UNITS : BATCH_MAX_UNITS)) {
    if (aborted()) break
    const stop = await enqueueBatch(priority, async () => {
      if (aborted() || (low && Date.now() < lowCooldownUntil)) return true
      const active = batch.filter(({ cacheKey, unit }) => opts?.force ||
        (!state.cache.entries[cacheKey] && (low || opts?.cacheScope || !sampleLookup?.(unit.text, request.targetLang))))
      if (!active.length) return false
      result.skippedCount -= active.length

      const keys = active.map(({ cacheKey }) => cacheKey)
      const errors = { ...state.errorByKey }
      for (const key of keys) delete errors[key]
      state = { ...state, pendingKeys: new Set(keys), errorByKey: errors }
      emitKeys(keys)
      emit()

      try {
        const response = await getPlatformAdapter().translation.translateBatch({
          ...request, units: active.map(({ unit }) => unit),
        })
        if (requestGeneration !== generation) return true
        if (!response.ok) {
          if (response.errorCode === 'rate_limited') lowCooldownUntil = Date.now() + LOW_COOLDOWN_MS
          if (!low && !aborted()) {
            result.errorCode = response.errorCode
            result.errorMessage = response.message
            for (const key of keys) errors[key] = { code: response.errorCode, message: response.message }
          }
          return true
        }

        const now = new Date().toISOString()
        const hits = new Map(response.items.map((item) => [item.unitId, item]))
        const entries = { ...state.cache.entries }
        const engineTier = response.engineTier ?? inferTranslationEngineTier({ engineLabel: response.engineLabel, origin: 'live' })
        for (const { unit, cacheKey } of active) {
          const hit = hits.get(unit.unitId)
          if (!hit?.translatedText.trim()) continue
          entries[cacheKey] = {
            cacheKey,
            sourceText: normalizeTranslationText(unit.text),
            translatedText: hit.translatedText.trim(),
            detectedLang: hit.detectedLang ?? detectTextLanguage(unit.text),
            targetLang: request.targetLang,
            style: request.style,
            engineLabel: response.engineLabel,
            engineTier,
            origin: 'live',
            createdAt: now,
            lastAccessedAt: now,
          }
          result.translatedCount += 1
        }
        const pruned = pruneTranslationCacheEntries(entries, MAX_CACHE_ENTRIES)
        if (pruned !== entries) {
          for (const key of keyListeners.keys()) {
            if (entries[key] && !pruned[key]) keys.push(key)
          }
        }
        state = { ...state, cache: { version: 1, updatedAt: now, entries: pruned, labelVersion: MODEL_LABEL_VERSION } }
        scheduleSave()
        return false
      } catch (error) {
        if (!low && !aborted()) {
          const message = error instanceof Error ? error.message : tr('common.translationRequestFailedPleaseTry')
          result.errorCode = 'network_error'
          result.errorMessage = message
          for (const key of keys) errors[key] = { code: 'network_error', message }
        }
        return true
      } finally {
        if (requestGeneration === generation) {
          state = { ...state, pendingKeys: new Set(), errorByKey: errors }
          emitKeys(keys)
          emit()
        }
      }
    })
    if (stop) break
  }

  if (aborted()) return { ...result, errorCode: 'aborted', errorMessage: tr('common.translationCanceled') }
  return result
}

export async function translateClusterForeignItems(
  cluster: TopicCluster,
  settings: SettingsV1,
  opts?: { force?: boolean; signal?: AbortSignal; engineOverride?: TranslationEngineKind },
) {
  const units = collectClusterTranslatableUnits(cluster, settings.translation.targetLang)
  return translateUnits(units, settings, opts)
}

export async function clearTranslationCache(): Promise<void> {
  generation += 1
  await cacheSaver.discardPending()
  await getPlatformAdapter().translation.clearCache()
  hydrationPromise = null
  state = {
    ...state,
    cache: emptyStore(),
    errorByKey: {},
    pendingKeys: new Set<string>(),
    hydrated: true,
  }
  emitKeys(keyListeners.keys())
  emit()
}

export function getTranslationCacheCount(): number {
  return Object.keys(state.cache.entries).length
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): TranslationStoreSnapshot {
  return state
}

export function useTranslationState(): TranslationStoreSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
