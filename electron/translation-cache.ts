import { rm } from 'node:fs/promises'
import { serializeFileOperation, writeAtomicFile } from './atomic-file'
import { app } from 'electron'
import { existsSync, readFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_CACHE_ENTRIES = 5000

export function getTranslationsPath(): string {
  return join(app.getPath('userData'), 'translations.json')
}

function pruneDiskCache(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const rec = raw as Record<string, unknown>
  if (rec.version !== 1 || !rec.entries || typeof rec.entries !== 'object' || Array.isArray(rec.entries)) {
    return raw
  }
  const entries = Object.entries(rec.entries as Record<string, Record<string, unknown>>)
  if (entries.length <= MAX_CACHE_ENTRIES) return raw

  entries.sort(([, a], [, b]) => {
    const ta = Date.parse(String(a?.lastAccessedAt ?? a?.createdAt ?? '')) || 0
    const tb = Date.parse(String(b?.lastAccessedAt ?? b?.createdAt ?? '')) || 0
    return tb - ta
  })

  return {
    ...rec,
    entries: Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES)),
  }
}

export function readStoredTranslationCache(): unknown {
  const filePath = getTranslationsPath()
  if (!existsSync(filePath)) return null
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as unknown
  } catch {
    try {
      renameSync(filePath, `${filePath}.bak.${Date.now()}`)
    } catch {
      // Best effort backup
    }
    return null
  }
}

/**
 * Build a read-only map of `sourceText.trim() -> translatedText.trim()` from the
 * persisted translation cache so local FTS5 search can match translated titles/excerpts.
 */
export function loadTranslationsByTextMap(customFilePath?: string): Map<string, string> {
  const result = new Map<string, string>()
  let filePath = customFilePath?.trim()
  if (!filePath) {
    try {
      filePath = getTranslationsPath()
    } catch {
      return result
    }
  }
  if (!filePath || !existsSync(filePath)) return result
  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
    const entries = (raw as { entries?: unknown }).entries
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return result

    const timestamps = new Map<string, number>()
    for (const value of Object.values(entries as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = value as Record<string, unknown>
      const sourceText = typeof entry.sourceText === 'string' ? entry.sourceText.trim() : ''
      const translatedText = typeof entry.translatedText === 'string' ? entry.translatedText.trim() : ''
      if (!sourceText || !translatedText) continue
      const ts = Date.parse(String(entry.lastAccessedAt ?? entry.createdAt ?? '')) || 0
      const prevTs = timestamps.get(sourceText)
      if (prevTs === undefined || ts >= prevTs) {
        result.set(sourceText, translatedText)
        timestamps.set(sourceText, ts)
      }
    }
  } catch {
    // Non-fatal: never block search index rebuild if translation cache is unreadable
  }
  return result
}

let localTranslationIndex: { path: string; mtimeMs: number; size: number; value: Map<string, string> } | undefined

export function loadLocalTranslationIndex(): ReadonlyMap<string, string> {
  try {
    const path = getTranslationsPath()
    const { mtimeMs, size } = statSync(path)
    if (localTranslationIndex?.path === path && localTranslationIndex.mtimeMs === mtimeMs &&
      localTranslationIndex.size === size) return localTranslationIndex.value
    const value = loadTranslationsByTextMap(path)
    localTranslationIndex = { path, mtimeMs, size, value }
    return value
  } catch {
    localTranslationIndex = undefined
    return new Map()
  }
}

export function writeStoredTranslationCache(data: unknown): Promise<void> {
  return writeAtomicFile(getTranslationsPath(), () => JSON.stringify(pruneDiskCache(data)))
}

export function clearStoredTranslationCache(): Promise<void> {
  const path = getTranslationsPath()
  return serializeFileOperation(path, () => rm(path, { force: true }))
}
