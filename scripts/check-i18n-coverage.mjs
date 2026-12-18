#!/usr/bin/env node
/**
 * Static i18n coverage gate for active desktop UI.
 *
 * Scans src/**\/*.{ts,tsx} (excluding frozen/legacy/data modules listed below) and fails
 * when a user-facing Chinese string literal or JSX text node is still hardcoded.
 * A line may opt out with `// i18n-exempt: reason`, or a block with
 * `/* i18n-exempt-start: reason *\/ ... /* i18n-exempt-end *\/`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(process.cwd())
const SRC = join(ROOT, 'src')
const CJK = /[\u4e00-\u9fff]/

const ALLOWED_FILES = new Map([
  ['src/i18n/', 'i18n dictionary and runtime'],
  ['src/data/', 'bundled demo fixtures'],
  ['src/core/', 'shared runtime-agnostic backend core (extracted from electron/backend)'],
  ['src/mobile/engine/', 'mobile business engine layer returns structured results; UI-facing copy is mapped in src/mobile/views via mobile-a3 dictionaries; remaining strings are internal AI prompts / diagnostic error codes (same policy as src/core/)'],
  ['src/components/liquid-glass/', 'vendored liquid-glass optics primitives'],
  ['src/lib/bilingual-synonyms.ts', 'bilingual synonym matching data'],
  ['src/contracts/rss-catalog.ts', 'RSS preset source names and endpoints'],
  ['src/contracts/source-packs.ts', 'R22 source pack definitions with Chinese outlet names'],
  ['src/contracts/source-directory.ts', 'R22 curated source directory with Chinese outlet names and descriptions'],
  ['src/lib/model-label-compat.ts', 'legacy model label compatibility map'],
  ['src/lib/format.ts', 'Chinese media proper names and legacy zh-CN date helpers'],
  ['src/lib/export-markdown.ts', 'Markdown export document templates'],
  ['src/lib/creator-briefs.ts', 'Three-platform creator brief document templates'],
  ['src/lib/export-xhs-cards.ts', '3:4 Canvas info card document templates'],
  ['src/lib/citation-export.ts', 'Academic citation export templates (CSL/BibTeX/RIS/GB/T/APA)'],
  ['src/lib/dossier-self-check.ts', 'Zero-AI pre-publish self-check diagnostic messages'],
  ['src/settings/defaults.ts', 'default local Ollama provider display name'],
  ['src/contracts/webhook-push.ts', 'Agent/MCP webhook push validation messages (API layer, not desktop UI)'],
])

function isAllowed(rel) {
  for (const [key, reason] of ALLOWED_FILES) {
    if (key.endsWith('/') ? rel.startsWith(key) : rel === key) return reason
  }
  return null
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(name) && name !== 'env.d.ts') out.push(full)
  }
  return out
}

const REGEX_PREFIX = new Set(['=', '(', '[', '{', ',', ';', ':', '!', '?', '&', '|', '+', '-', '*', '%', '^', '~', '<', '>', '\n'])
const REGEX_KEYWORDS = new Set(['return', 'case', 'typeof', 'instanceof', 'in', 'of', 'delete', 'void', 'throw', 'new', 'yield', 'await'])

function scanSource(source, file) {
  const violations = []
  let line = 1
  let i = 0
  let lineExempt = false
  let blockExempt = false
  let prevSignificant = '\n'
  let prevWord = ''
  const lines = source.split(/\r?\n/)
  const lineHasMarker = (ln) => /\/\/\s*i18n-exempt\b/.test(lines[ln - 1] || '')

  const report = (kind, ln, snippet) => {
    if (lineExempt || blockExempt) return
    if (lineHasMarker(ln)) return
    violations.push({ file, line: ln, kind, text: snippet.replace(/\s+/g, ' ').slice(0, 72) })
  }

  const readQuoted = (quote, startLine) => {
    let value = ''
    i += 1
    while (i < source.length) {
      const ch = source[i]
      if (ch === '\\') {
        value += source[i + 1] ?? ''
        if (source[i + 1] === '\n') line += 1
        i += 2
        continue
      }
      if (ch === quote) {
        i += 1
        break
      }
      if (ch === '\n') {
        line += 1
        if (quote !== '`') break
      }
      value += ch
      i += 1
    }
    if (CJK.test(value)) report(quote === '`' ? 'template' : 'string', startLine, value)
  }

  while (i < source.length) {
    const ch = source[i]
    const next = source[i + 1]

    if (ch === '\n') {
      line += 1
      i += 1
      prevSignificant = '\n'
      prevWord = ''
      continue
    }
    if (ch === '/' && next === '/') {
      // line comment
      const start = i
      while (i < source.length && source[i] !== '\n') i += 1
      const comment = source.slice(start, i)
      if (/i18n-exempt-start\b/.test(comment)) blockExempt = true
      if (/i18n-exempt-end\b/.test(comment)) blockExempt = false
      continue
    }
    if (ch === '/' && next === '*') {
      const startLine = line
      i += 2
      let comment = ''
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1
        comment += source[i]
        i += 1
      }
      i += 2
      if (/i18n-exempt-start\b/.test(comment)) blockExempt = true
      if (/i18n-exempt-end\b/.test(comment)) blockExempt = false
      void startLine
      continue
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      const startLine = line
      readQuoted(ch, startLine)
      prevSignificant = 'STR'
      prevWord = ''
      continue
    }
    if (ch === '/' && (REGEX_PREFIX.has(prevSignificant) || REGEX_KEYWORDS.has(prevWord))) {
      // regex literal: skip until unescaped closing slash (respecting char classes)
      i += 1
      let inClass = false
      while (i < source.length) {
        const rc = source[i]
        if (rc === '\\') {
          i += 2
          continue
        }
        if (rc === '\n') {
          line += 1
          break
        }
        if (rc === '[') inClass = true
        else if (rc === ']') inClass = false
        else if (rc === '/' && !inClass) {
          i += 1
          break
        }
        i += 1
      }
      prevSignificant = 'REGEX'
      prevWord = ''
      continue
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      while (i < source.length && /[A-Za-z0-9_$]/.test(source[i])) i += 1
      prevWord = source.slice(start, i)
      prevSignificant = 'WORD'
      continue
    }
    if (CJK.test(ch)) {
      // raw CJK in code: JSX text node or unquoted markup
      let end = i
      while (end < source.length && !/[\n<>{}]/.test(source[end])) end += 1
      report('jsx-text', line, source.slice(i, end))
      i = Math.max(i + 1, end)
      continue
    }
    if (!/\s/.test(ch)) {
      prevSignificant = ch
      if (ch !== '.') prevWord = ''
    }
    i += 1
  }
  return violations
}

const files = walk(SRC)
  .map((f) => relative(ROOT, f).replace(/\\/g, '/'))
  .filter((rel) => !isAllowed(rel))
const violations = []
for (const rel of files) {
  const source = readFileSync(join(ROOT, rel), 'utf8')
  violations.push(...scanSource(source, rel))
}

if (violations.length > 0) {
  console.error(`i18n coverage gate failed: ${violations.length} hardcoded Chinese UI string(s) found`)
  for (const v of violations.slice(0, 80)) {
    console.error(`  ${v.file}:${v.line} [${v.kind}] ${v.text}`)
  }
  if (violations.length > 80) console.error(`  ... and ${violations.length - 80} more`)
  process.exit(1)
}
console.log(`i18n coverage OK: 0 hardcoded Chinese UI strings across ${files.length} active desktop files`)
