import { dialog, type BrowserWindow } from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type {
  VaultConflictPolicy,
  VaultDirectoryPickResult,
  VaultExportKind,
  VaultExportRequest,
  VaultExportResult,
} from '../src/contracts/r8'
import { appendDeepLinkToMarkdown, buildExportDeepLink } from './deep-link-format'

export interface VaultExportConfig {
  directory: string
  layout: 'subfolders' | 'flat'
  articlesDir: string
  briefingsDir: string
  topicsDir: string
  dossiersDir?: string
  conflictPolicy: VaultConflictPolicy
  includeBodyInExport?: boolean
  includeTranslationInExport?: boolean
  /** R23：导出 Markdown 是否附带 glassnews:// 回跳链（默认 true，对应 reading.includeDeepLinkInExports）。 */
  includeDeepLink?: boolean
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
])

/**
 * Clean an arbitrary title or filename segment into a safe Windows/POSIX filename
 * without extension. Strips path separators, control chars, illegal Windows chars,
 * trailing dots/spaces, and guards Windows reserved device names (CON/PRN/AUX/NUL/COM1-9/LPT1-9).
 */
export function sanitizeWindowsFilename(raw: string, fallback = 'note'): string {
  const withoutExt = String(raw ?? '').trim().replace(/\.md$/i, '')
  let cleaned = withoutExt
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
    .trim()
    .replace(/[. ]+$/g, '')

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    cleaned = fallback
  }

  const baseUpper = cleaned.split('.')[0]!.toUpperCase()
  if (WINDOWS_RESERVED_NAMES.has(baseUpper)) {
    cleaned = `_${cleaned}`
  }
  return cleaned
}

/**
 * Sanitize a single relative subfolder name (or nested segments) for the vault layout.
 * Rejects path traversal (`..`), drive prefixes, and empty segments.
 */
export function sanitizeVaultSubdir(raw: string): string | null {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  if (isAbsolute(trimmed) || /^[a-zA-Z]:/.test(trimmed)) return null

  const segments = trimmed.split(/[\\/]+/).filter(Boolean)
  const safeSegments: string[] = []
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null
    const cleaned = sanitizeWindowsFilename(seg, '')
    if (!cleaned) return null
    safeSegments.push(cleaned)
  }
  return safeSegments.join(sep)
}

/**
 * Resolve a target Markdown file inside `vaultDir` and verify with `path.resolve`
 * and `path.relative` that it can never escape `vaultDir`.
 */
export function resolveSafeVaultPath(
  vaultDir: string,
  subdir: string,
  filenameBase: string,
): { ok: true; fullPath: string; relativePath: string } | { ok: false; error: string } {
  const trimmedVault = String(vaultDir ?? '').trim()
  if (!trimmedVault || !isAbsolute(trimmedVault)) {
    return { ok: false, error: '请先在设置中选择有效的本地笔记库目录' }
  }

  const resolvedVault = resolve(trimmedVault)
  const safeSubdir = sanitizeVaultSubdir(subdir)
  if (safeSubdir === null) {
    return { ok: false, error: '笔记库子目录路径非法，已阻止路径穿越' }
  }

  const safeBase = sanitizeWindowsFilename(filenameBase, 'glassnews-note')
  const fileName = `${safeBase}.md`
  const targetDir = safeSubdir ? resolve(resolvedVault, safeSubdir) : resolvedVault
  const fullPath = resolve(targetDir, fileName)

  const rel = relative(resolvedVault, fullPath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, error: '目标文件路径越界，已阻止写入' }
  }

  return {
    ok: true,
    fullPath,
    relativePath: rel.replace(/\\/g, '/'),
  }
}

/**
 * Extract `glassnews_id` from leading YAML frontmatter of an existing Markdown file.
 * Returns null if no frontmatter or no `glassnews_id` field is present.
 */
export function extractFrontmatterGlassnewsId(markdown: string): string | null {
  const head = String(markdown ?? '').slice(0, 4096)
  const match = head.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return null
  const frontmatter = match[1]!
  const idMatch = frontmatter.match(/^[ \t]*glassnews_id[ \t]*:[ \t]*(.+?)[ \t]*$/m)
  if (!idMatch) return null
  const rawVal = idMatch[1]!.trim()
  if (!rawVal) return null
  if (
    (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
    (rawVal.startsWith("'") && rawVal.endsWith("'"))
  ) {
    try {
      if (rawVal.startsWith('"')) {
        const parsed = JSON.parse(rawVal)
        return typeof parsed === 'string' ? parsed : null
      }
      return rawVal.slice(1, -1)
    } catch {
      return rawVal.slice(1, -1)
    }
  }
  return rawVal
}

function writeFileAtomically(filePath: string, content: string | Buffer): void {
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
  try {
    writeFileSync(tmpPath, content)
    renameSync(tmpPath, filePath)
  } catch (error) {
    try {
      rmSync(tmpPath, { force: true })
    } catch {
      // Ignore temp cleanup failure
    }
    throw error
  }
}

function resolveKindSubdir(kind: VaultExportKind, vault: VaultExportConfig): string {
  if (vault.layout === 'flat') return ''
  switch (kind) {
    case 'article':
      return vault.articlesDir || 'Articles'
    case 'briefing':
      return vault.briefingsDir || 'Briefings'
    case 'topic':
      return vault.topicsDir || 'Topics'
    case 'dossier':
      return vault.dossiersDir || 'Dossiers'
    case 'highlights':
      return 'Highlights'
    default:
      return ''
  }
}

/**
 * Export a Markdown note into the user's configured local notes folder with
 * path-traversal protection, Windows reserved filename sanitization, atomic write,
 * and `update-owned` ownership verification via YAML `glassnews_id`.
 */
export function exportMarkdownToVault(
  request: VaultExportRequest,
  vault: VaultExportConfig,
): VaultExportResult {
  const vaultDir = String(vault.directory ?? '').trim()
  if (!vaultDir) {
    return { ok: false, error: '尚未绑定本地笔记库文件夹，请先在设置中选择目录' }
  }
  if (!existsSync(vaultDir)) {
    return { ok: false, error: '已绑定的本地笔记库文件夹不存在，请重新选择目录' }
  }
  try {
    if (!statSync(vaultDir).isDirectory()) {
      return { ok: false, error: '已绑定的本地笔记库路径不是有效文件夹' }
    }
  } catch {
    return { ok: false, error: '无法访问本地笔记库文件夹，请检查读写权限' }
  }

  const subdir = resolveKindSubdir(request.kind, vault)
  const rawBase = request.suggestedFilename?.trim() || request.title?.trim() || 'glassnews-note'
  const safeBase = sanitizeWindowsFilename(rawBase, 'glassnews-note')

  const initial = resolveSafeVaultPath(vaultDir, subdir, safeBase)
  if (!initial.ok) {
    return { ok: false, error: initial.error }
  }

  const targetDir = resolve(vaultDir, sanitizeVaultSubdir(subdir) || '')
  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true })
  }

  const expectedId = String(request.glassnewsId ?? '').trim()
  let finalPath = initial.fullPath
  let finalRelative = initial.relativePath
  let action: VaultExportResult['action'] = 'created'

  if (existsSync(finalPath)) {
    let canOverwriteOwned = false
    if (vault.conflictPolicy === 'update-owned' && expectedId) {
      try {
        const existingHead = readFileSync(finalPath, 'utf8')
        const existingId = extractFrontmatterGlassnewsId(existingHead)
        if (existingId && existingId === expectedId) {
          canOverwriteOwned = true
        }
      } catch {
        canOverwriteOwned = false
      }
    }

    if (canOverwriteOwned) {
      action = 'updated'
    } else {
      let foundSuffix = false
      for (let i = 2; i <= 999; i += 1) {
        const candidate = resolveSafeVaultPath(vaultDir, subdir, `${safeBase}-${i}`)
        if (!candidate.ok) continue
        if (!existsSync(candidate.fullPath)) {
          finalPath = candidate.fullPath
          finalRelative = candidate.relativePath
          action = 'suffixed'
          foundSuffix = true
          break
        }
      }
      if (!foundSuffix) {
        return { ok: false, error: '同名文件数量过多，无法自动分配新文件名' }
      }
    }
  }

  try {
    const deepLink = vault.includeDeepLink === false
      ? undefined
      : buildExportDeepLink({ kind: request.kind, glassnewsId: request.glassnewsId })
    writeFileAtomically(finalPath, appendDeepLinkToMarkdown(request.markdown, deepLink))
    return {
      ok: true,
      filePath: finalPath,
      relativePath: finalRelative,
      action,
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '写入本地笔记库失败',
    }
  }
}

export async function pickVaultDirectoryWithDialog(
  parentWindow?: BrowserWindow,
): Promise<VaultDirectoryPickResult> {
  try {
    const options: Electron.OpenDialogOptions = {
      title: '选择本地笔记库文件夹',
      properties: ['openDirectory', 'createDirectory'],
    }
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true }
    }
    return { ok: true, directory: result.filePaths[0] }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '打开目录选择器失败',
    }
  }
}

export async function saveMarkdownWithDialog(
  request: { title: string; markdown: string; suggestedFilename?: string },
  parentWindow?: BrowserWindow,
): Promise<VaultExportResult> {
  try {
    const base = sanitizeWindowsFilename(
      request.suggestedFilename || request.title || 'glassnews-note',
      'glassnews-note',
    )
    const options: Electron.SaveDialogOptions = {
      title: '另存为 Markdown 笔记',
      defaultPath: `${base}.md`,
      filters: [{ name: 'Markdown 笔记', extensions: ['md'] }],
    }
    const result = parentWindow
      ? await dialog.showSaveDialog(parentWindow, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true }
    }
    writeFileAtomically(result.filePath, request.markdown)
    return {
      ok: true,
      filePath: result.filePath,
      action: 'saved-as',
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '保存 Markdown 文件失败',
    }
  }
}

export async function saveTextFileWithDialog(
  request: {
    title: string
    content: string
    suggestedFilename: string
    filterName: string
    extensions: string[]
  },
  parentWindow?: BrowserWindow,
): Promise<VaultExportResult> {
  try {
    const ext = (request.extensions[0] || 'txt').replace(/^\.+/, '')
    const sortedExts = [...request.extensions]
      .map((e) => e.replace(/^\.+/, '').trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
    let rawBase = request.suggestedFilename.trim()
    let matchedExt = false
    for (const candidateExt of sortedExts) {
      const suffix = `.${candidateExt}`
      if (rawBase.toLowerCase().endsWith(suffix.toLowerCase())) {
        rawBase = rawBase.slice(0, -suffix.length)
        matchedExt = true
        break
      }
    }
    if (!matchedExt) {
      rawBase = rawBase.replace(/\.[^.]+$/, '')
    }
    const base = sanitizeWindowsFilename(rawBase || request.title || 'glassnews-export', 'glassnews-export')
    const defaultName = `${base}.${ext}`
    const options: Electron.SaveDialogOptions = {
      title: request.title || '另存为文件',
      defaultPath: defaultName,
      filters: [{ name: request.filterName || 'Text', extensions: request.extensions }],
    }
    const result = parentWindow
      ? await dialog.showSaveDialog(parentWindow, options)
      : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true }
    }
    writeFileAtomically(result.filePath, request.content)
    return {
      ok: true,
      filePath: result.filePath,
      action: 'saved-as',
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '保存文件失败',
    }
  }
}

export async function savePngCardsToDirectoryWithDialog(
  request: {
    singleFile?: boolean
    folderHint: string
    cards: Array<{ filename: string; dataUrl: string }>
  },
  parentWindow?: BrowserWindow,
): Promise<{ ok: boolean; canceled?: boolean; directory?: string; savedCount?: number; files?: string[]; error?: string }> {
  try {
    if (request.singleFile) {
      const card = request.cards[0]
      if (request.cards.length !== 1 || !card?.dataUrl.startsWith('data:image/png;base64,')) {
        return { ok: false }
      }
      const bytes = Buffer.from(card.dataUrl.slice('data:image/png;base64,'.length), 'base64')
      if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { ok: false }
      const base = sanitizeWindowsFilename(card.filename.replace(/\.png$/i, ''), 'glassnews')
      const options = { defaultPath: base + '.png', filters: [{ name: 'PNG', extensions: ['png'] }] }
      const result = parentWindow
        ? await dialog.showSaveDialog(parentWindow, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false, canceled: true }
      writeFileAtomically(result.filePath, bytes)
      return { ok: true, savedCount: 1, files: [result.filePath] }
    }
    const options: Electron.OpenDialogOptions = {
      title: '选择保存信息图卡的目录',
      properties: ['openDirectory', 'createDirectory'],
    }
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true }
    }
    const targetRoot = result.filePaths[0]
    const safeFolder = sanitizeWindowsFilename(request.folderHint || 'xhs-cards', 'xhs-cards')
    const outDir = join(targetRoot, safeFolder)
    if (!existsSync(outDir)) {
      mkdirSync(outDir, { recursive: true })
    }
    const resolvedOutDir = resolve(outDir)
    const dirPrefix = resolvedOutDir.endsWith(sep) ? resolvedOutDir : `${resolvedOutDir}${sep}`
    const savedFiles: string[] = []
    for (let i = 0; i < request.cards.length; i += 1) {
      const card = request.cards[i]
      const base64 = card.dataUrl.replace(/^data:image\/png;base64,/, '')
      const buf = Buffer.from(base64, 'base64')
      const baseName = sanitizeWindowsFilename(
        card.filename.replace(/\.png$/i, ''),
        `card-${i + 1}`,
      )
      const fullPath = resolve(resolvedOutDir, `${baseName}.png`)
      if (!fullPath.startsWith(dirPrefix)) {
        throw new Error(`非法目标路径：${card.filename}`)
      }
      const tmpPath = `${fullPath}.tmp-${process.pid}-${Date.now()}-${i}`
      try {
        writeFileSync(tmpPath, buf)
        renameSync(tmpPath, fullPath)
      } catch (writeErr) {
        try {
          if (existsSync(tmpPath)) rmSync(tmpPath, { force: true })
        } catch {
          // ignore cleanup failure
        }
        throw writeErr
      }
      savedFiles.push(fullPath)
    }
    return {
      ok: true,
      directory: outDir,
      savedCount: savedFiles.length,
      files: savedFiles,
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '保存信息图卡失败',
    }
  }
}
