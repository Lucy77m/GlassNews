#!/usr/bin/env node
/**
 * R31 W2 · design variable and style class gate.
 *
 * 1. Every `var(--x)` used under src/ has a definition the same bundle can see. A variable declared in
 *    src/styles/desktop/ does not count for code the mobile entry also loads.
 * 2. Every `gn-*` class in a component has a CSS rule. Pure markers belong in data-* attributes.
 * 3. src/styles/desktop/ is imported by src/main.tsx only, and its rules stay in @layer gn-components.
 * 4. Native dialogs, fixed black/white, icon sizes other than 14/16/20 and font sizes in pixels stay at zero.
 *
 * Usage: node scripts/check-design-tokens.mjs [--json] [--root <dir>]
 */
import { parse } from '@babel/parser'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'

const args = process.argv.slice(2)
const root = args.includes('--root') ? resolve(args[args.indexOf('--root') + 1]) : process.cwd()
const BUDGETS = { directButtonIcons: 0, nativeDialogs: 0, fixedBlackWhite: 0, iconSizes: 0, fixedFontSizes: 0,
  layerOrder: 0, radiusTokens: 0, tailwindFixedSizes: 0, fixedCssFontSizes: 0, iconSizeClasses: 0,
  unusedClasses: 0, singleItemGlassCapsule: 0, desktopBreakpoints: 0, longNativeButtons: 40 }
const DESKTOP_DIR = 'src/styles/desktop/'
const GLASS_DIR = 'src/components/liquid-glass/'
const MOBILE_ENTRY = 'src/mobile/main.tsx'

const read = (file) => readFileSync(join(root, file), 'utf8')
const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((name) => 'src/' + name.replaceAll('\\', '/')).filter((name) => /\.(tsx?|css)$/.test(name)).sort()
const known = new Set(files)
/** Comments become blanks of equal length, so reported line numbers stay correct. */
const blank = (text) => text.replace(/[^\n]/g, ' ')
const source = new Map(files.map((file) => [file, read(file)
  .replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|\s)\/\/.*$/gm, blank)]))

function resolveImport(from, spec) {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return null
  const base = spec.startsWith('@/') ? 'src/' + spec.slice(2) : posix.join(posix.dirname(from), spec)
  return [base, base + '.ts', base + '.tsx', base + '/index.ts', base + '/index.tsx'].find((path) => known.has(path)) ?? null
}
function importsOf(file) {
  const text = source.get(file)
  const pattern = file.endsWith('.css') ? /@import\s+['"]([^'"]+)['"]/g : /(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g
  return [...text.matchAll(pattern)].map((match) => resolveImport(file, match[1])).filter(Boolean)
}
function reachable(entry) {
  const seen = new Set()
  const queue = known.has(entry) ? [entry] : []
  while (queue.length) {
    const file = queue.pop()
    if (seen.has(file)) continue
    seen.add(file)
    queue.push(...importsOf(file))
  }
  return seen
}
const mobileFiles = reachable(MOBILE_ENTRY)

function definitionsIn(text) {
  const names = [...text.matchAll(/(--[a-zA-Z][\w-]*)['"]?(?:\s+as\s+\w+)?\]?\s*:/g)].map((match) => match[1])
  for (const match of text.matchAll(/@property\s+(--[\w-]+)/g)) names.push(match[1])
  for (const match of text.matchAll(/(?:setProperty\(\s*|\bconst\s+\w+\s*=\s*)['"`](--[\w-]+)/g)) names.push(match[1])
  return names
}
function tailwindTheme() {
  for (let dir = root; ; dir = dirname(dir)) {
    const path = join(dir, 'node_modules/tailwindcss/theme.css')
    if (existsSync(path)) return definitionsIn(readFileSync(path, 'utf8'))
    if (dirname(dir) === dir) return []
  }
}
const theme = tailwindTheme()
const collect = (pick) => new Set([...theme, ...files.filter(pick).flatMap((file) => definitionsIn(source.get(file)))])
const defined = {
  desktop: collect((file) => !file.startsWith('src/mobile/')),
  mobile: collect((file) => mobileFiles.has(file) || (file.startsWith('src/mobile/'))),
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length
const undefinedVariables = []
// The frozen glass components read a few optional variables that callers may set; they carry fallbacks.
for (const file of files.filter((name) => !name.startsWith(GLASS_DIR))) {
  const text = source.get(file)
  const scopes = file.startsWith('src/mobile/') ? ['mobile'] : mobileFiles.has(file) ? ['desktop', 'mobile'] : ['desktop']
  for (const match of text.matchAll(/var\(\s*(--[a-zA-Z][\w-]*)/g)) {
    if (match[1].startsWith('--tw-')) continue
    const missing = scopes.filter((scope) => !defined[scope].has(match[1]))
    if (missing.length) undefinedVariables.push({ file, line: lineOf(text, match.index), name: match[1], bundle: missing.join('+') })
  }
}

const cssClasses = new Set(files.filter((file) => file.endsWith('.css'))
  .flatMap((file) => [...source.get(file).matchAll(/\.(gn-[\w-]+)/g)].map((match) => match[1])))
const NOT_A_CLASS = /(?:\bid|[a-z]Id|htmlFor|aria-[a-z]+|Item\(|Event\(|Listener\()\s*=?\s*\{?\s*$/
const hasRule = (name) => name.endsWith('-') ? [...cssClasses].some((rule) => rule.startsWith(name)) : cssClasses.has(name)
const undefinedClasses = []
// The mobile views are frozen in R31 and keep their own marker classes.
for (const file of files.filter((name) => name.endsWith('.tsx') && !name.startsWith(GLASS_DIR) && !name.startsWith('src/mobile/'))) {
  const text = source.get(file)
  for (const literal of text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*?\bgn-(?:(?!\1)[^\\\n]|\\.)*?)\1/g)) {
    if (NOT_A_CLASS.test(text.slice(Math.max(0, literal.index - 40), literal.index))) continue
    for (const name of literal[2].match(/(?<![\w-])gn-[a-z][\w-]*/g) ?? []) {
      if (!hasRule(name)) undefinedClasses.push({ file, line: lineOf(text, literal.index), name })
    }
  }
}

const isolation = []
for (const file of files) {
  if (file.startsWith(DESKTOP_DIR)) {
    if (mobileFiles.has(file)) isolation.push(`${file}: reachable from ${MOBILE_ENTRY}`)
    // Drop every balanced @layer gn-components block; nothing may be left outside.
    let rest = source.get(file)
    for (let start; (start = rest.search(/@layer\s+gn-components\s*\{/)) >= 0;) {
      let end = rest.indexOf('{', start) + 1
      for (let depth = 1; depth && end < rest.length; end++) depth += rest[end] === '{' ? 1 : rest[end] === '}' ? -1 : 0
      rest = rest.slice(0, start) + rest.slice(end)
    }
    if (rest.trim()) isolation.push(`${file}: rules outside @layer gn-components`)
  } else if (file !== 'src/main.tsx' && importsOf(file).some((target) => target.startsWith(DESKTOP_DIR))) {
    isolation.push(`${file}: only src/main.tsx may import ${DESKTOP_DIR}`)
  }
}

const desktopCode = files.filter((file) => /\.tsx?$/.test(file) && !file.startsWith('src/mobile/') && !file.startsWith(GLASS_DIR))
const count = (pattern) => desktopCode.reduce((total, file) => total + (source.get(file).match(pattern)?.length ?? 0), 0)
const order = 'properties,theme,base,components,gn-components,utilities'
const invalidLayers = []
const hasShell = existsSync(join(root, 'index.html')) || known.has('src/app/App.tsx')
for (const file of ['index.html', 'src/styles/globals.css', 'out/renderer/index.html']) {
  if (!hasShell && file !== 'out/renderer/index.html') continue
  if (file.startsWith('out/') && !existsSync(join(root, 'out/renderer'))) continue
  const raw = existsSync(join(root, file)) ? read(file).replace(/\/\*[\s\S]*?\*\//g, '') : ''
  const first = raw.match(/@layer\s+([^;{]+);/)
  if (first?.[1].replace(/\s/g, '') !== order ||
      (file.endsWith('.css') && !/^@import\s+['"]tailwindcss['"];\s*@layer\s+/.test(raw.trim())) ||
      (file.endsWith('.html') && /<link[^>]*stylesheet/i.test(raw.slice(0, first?.index)))) invalidLayers.push(file)
}
const styles = files.filter(f => f.startsWith(DESKTOP_DIR) && f.endsWith('.css')).map(f => source.get(f)).join('\n')
const queries = styles.match(/@(?:media|container)\s+[^{;]*\bwidth\s*(?:[:<>=]|\))/g) ?? []
const references = new Set(files.filter(f => /\.tsx?$/.test(f)).flatMap(f =>
  source.get(f).match(/(?<![\w-])gn-[\w-]+/g) ?? []))
// Frozen mobile-only selectors have no bearing on desktop class usage.
const desktopClasses = new Set(files.filter(f => f.endsWith('.css') && !f.startsWith('src/mobile/'))
  .flatMap(f => [...source.get(f).matchAll(/\.(gn-[\w-]+)/g)].map(m => m[1])))
const unused = [...desktopClasses].filter(name => !references.has(name) &&
  !['gn-hl-dot-', 'gn-hl-rail-card-', 'gn-hl-quote-card-'].some(prefix =>
    name.startsWith(prefix) && references.has(prefix) && /^(amber|pine|vermilion)$/.test(name.slice(prefix.length))))
const longButtons = []
const singleGroups = []
const directButtonIcons = []
function containsIcon(node, icons) {
  switch (node?.type) {
    case 'JSXElement': return icons.has(node.openingElement.name.name)
    case 'JSXFragment': return node.children.some(child => containsIcon(child, icons))
    case 'JSXExpressionContainer': return containsIcon(node.expression, icons)
    case 'ConditionalExpression': return containsIcon(node.consequent, icons) || containsIcon(node.alternate, icons)
    case 'LogicalExpression': return containsIcon(node.right, icons)
    default: return false
  }
}
function inspectJsx(node, file, icons) {
  if (!node || typeof node !== 'object') return
  if (node.type === 'JSXElement') {
    const { name, attributes } = node.openingElement
    const value = attributes.find(a => a.name?.name === 'className')?.value
    if (name.name === 'button' && value && value.end - value.start - 2 > 80) longButtons.push(file + ':' + node.loc.start.line)
    if (name.name === 'EditorialButton') {
      const variant = attributes.find(a => a.name?.name === 'variant')?.value
      if (!['plain', 'link', 'icon'].includes(variant?.value ?? variant?.expression?.value)
        && node.children.some(child => containsIcon(child, icons))) directButtonIcons.push(file + ':' + node.loc.start.line)
    }
    if (name.name === 'GlassButtonGroup') {
      const countItems = children => children.reduce((sum, child) => {
        if (child.type === 'JSXFragment') return sum + countItems(child.children)
        if (child.type === 'JSXExpressionContainer') return sum + (child.expression.type === 'JSXEmptyExpression' ? 0 : 1)
        return sum + Number(child.type === 'JSXElement' && child.openingElement.name.name !== 'GlassButtonGroupSeparator')
      }, 0)
      const forwarded = file === 'src/components/common/GlassCapsule.tsx' && /items\.length >= 2/.test(source.get(file)) && node.children.some(child => child.type === 'JSXExpressionContainer' && child.expression.name === 'children')
      if (!forwarded && countItems(node.children) === 1) singleGroups.push(file + ':' + node.loc.start.line)
    }
  }
  for (const [key, child] of Object.entries(node)) if (key !== 'loc' && typeof child === 'object') inspectJsx(child, file, icons)
}
for (const file of desktopCode.filter(f => f.endsWith('.tsx'))) {
  const program = parse(read(file), { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program
  const icons = new Set(program.body.filter(node => node.type === 'ImportDeclaration' && node.source.value === 'lucide-react')
    .flatMap(node => node.specifiers.map(spec => spec.local.name)))
  inspectJsx(program, file, icons)
}
const details = { directButtonIcons, invalidLayers, unused, longButtons, singleGroups, desktopBreakpoints: queries.length }
const debts = {
  directButtonIcons: directButtonIcons.length,
  layerOrder: invalidLayers.length,
  radiusTokens: count(/var\(--radius-[\w-]+\)/g),
  tailwindFixedSizes: count(/\btext-(xs|sm|base|lg|xl|2xl)\b/g),
  fixedCssFontSizes: (styles.match(/font-size:\s*[\d.]+px\b/g) ?? []).length,
  iconSizeClasses: count(/\b(?:h-(3(?:\.5)?|4|5|6)\s+w-\1|w-(3(?:\.5)?|4|5|6)\s+h-\2)\b(?![/.])/g),
  unusedClasses: unused.length,
  singleItemGlassCapsule: singleGroups.length,
  desktopBreakpoints: hasShell ? Math.max(0, 2 - queries.length) : 0,
  longNativeButtons: longButtons.length,
  nativeDialogs: count(/window\.(?:confirm|alert|prompt)\(/g),
  fixedBlackWhite: count(/(?<![\w-])(?:text-white|bg-black|bg-white)(?![\w-])/g),
  iconSizes: count(/\bsize=\{(?!(?:14|16|20)\})\d+(?:\.\d+)?\}/g),
  fixedFontSizes: count(/(?<![\w-])text-\[[\d.]+(?:px|rem|em)\]/g),
}
const overBudget = Object.entries(debts).filter(([key, value]) => value > BUDGETS[key])
  .map(([key, value]) => ({ key, value, budget: BUDGETS[key] }))

const ok = !undefinedVariables.length && !undefinedClasses.length && !isolation.length && !overBudget.length
if (args.includes('--json')) {
  console.log(JSON.stringify({ ok, undefinedVariables, undefinedClasses, isolation, debts, details, budgets: BUDGETS }, null, 2))
} else {
  if (overBudget.length) console.error(details)
  const where = ({ file, line, name, bundle }) => `  ${file}:${line} ${name}${bundle ? ` (${bundle})` : ''}`
  const distinct = (rows) => new Set(rows.map((row) => row.file)).size
  console.log(`[design-tokens] undefined variables: ${undefinedVariables.length} in ${distinct(undefinedVariables)} file(s)`)
  undefinedVariables.forEach((row) => console.error(where(row)))
  console.log(`[design-tokens] gn- classes without a rule: ${undefinedClasses.length} in ${distinct(undefinedClasses)} file(s)`)
  undefinedClasses.forEach((row) => console.error(where(row)))
  isolation.forEach((row) => console.error('[design-tokens] ' + row))
  for (const [key, value] of Object.entries(debts)) console.log(`[design-tokens] ${key}: ${value} (budget ${BUDGETS[key]})`)
  console.log(ok ? '[design-tokens] OK' : '[design-tokens] FAIL')
}
process.exit(ok ? 0 : 1)
