#!/usr/bin/env node
/**
 * R37 W2 · 浏览器伴侣扩展构建与强制审计（零外部依赖，仅 Node 内置模块）。
 *
 * 读取 extensions/glassnews-clipper/src/ 的共享源码，输出：
 *   out/extensions/chromium/  （MV3 service worker）
 *   out/extensions/firefox/   （MV3 background scripts）
 * 构建末尾强制审计双 Manifest 权限白名单与四语键集/占位符一致性，
 * 并扫描构建产物确认无 Cookie 读取、无内联脚本、无外部资源加载。
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'

export const ALLOWED_PERMISSIONS = Object.freeze(['activeTab', 'contextMenus', 'scripting', 'storage'])
export const REQUIRED_LOCALES = Object.freeze(['en', 'ja', 'ko', 'zh_CN'])
const FORBIDDEN_MANIFEST_KEYS = [
  'host_permissions',
  'optional_permissions',
  'optional_host_permissions',
  'content_scripts',
  'web_accessible_resources',
  'declarative_net_request',
  'externally_connectable',
  'chrome_url_overrides',
  'sandbox',
  'devtools_page',
  'side_panel',
]
const FORBIDDEN_MANIFEST_TOKENS = [
  { label: '<all_urls>', pattern: /<all_urls>/i },
  { label: 'wildcard host', pattern: /\*:\/\/\*\// },
  { label: 'tabs permission', pattern: /"tabs"/ },
  { label: 'cookies permission', pattern: /"cookies"/ },
  { label: 'webRequest permission', pattern: /"webRequest"/ },
  { label: 'nativeMessaging permission', pattern: /"nativeMessaging"/ },
  { label: 'debugger permission', pattern: /"debugger"/ },
  { label: 'management permission', pattern: /"management"/ },
  { label: 'downloads permission', pattern: /"downloads"/ },
  { label: 'external url', pattern: /https?:\/\//i },
]
const RUNTIME_FILES = [
  'background.js',
  'clip-builder.js',
  'extract.js',
  'popup.html',
  'popup.css',
  'popup.js',
]
const COMMAND_IDS = ['clip-read', 'clip-later', 'clip-dossier', 'clip-feed']
const MANIFEST_FILES = {
  chromium: 'manifest.chromium.json',
  firefox: 'manifest.firefox.json',
}
const TARGETS = ['chromium', 'firefox']

function readJson(filePath, errors) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch (error) {
    errors.push(`${filePath}: JSON 解析失败：${error.message}`)
    return null
  }
}

function sortedUnique(list) {
  return [...new Set(list)].sort()
}

export function auditClipperManifest(manifest, target) {
  const errors = []
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['manifest 必须为 JSON 对象']
  }
  const prefix = `[${target}]`
  if (manifest.manifest_version !== 3) errors.push(`${prefix} manifest_version 必须为 3`)
  if (manifest.default_locale !== 'zh_CN') errors.push(`${prefix} default_locale 必须为 zh_CN`)
  if (manifest.name !== '__MSG_extName__') errors.push(`${prefix} name 必须使用 __MSG_extName__`)
  if (manifest.description !== '__MSG_extDescription__') errors.push(`${prefix} description 必须使用 __MSG_extDescription__`)
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    errors.push(`${prefix} version 必须为 x.y.z`)
  }
  const action = manifest.action
  if (!action || typeof action !== 'object' || action.default_popup !== 'popup.html') {
    errors.push(`${prefix} action.default_popup 必须为 popup.html`)
  } else if (action.default_title !== '__MSG_actionTitle__') {
    errors.push(`${prefix} action.default_title 必须使用 __MSG_actionTitle__`)
  }
  const permissions = manifest.permissions
  if (!Array.isArray(permissions)) {
    errors.push(`${prefix} permissions 必须为数组`)
  } else {
    if (permissions.length !== ALLOWED_PERMISSIONS.length) {
      errors.push(`${prefix} permissions 数量必须为 ${ALLOWED_PERMISSIONS.length}，实际 ${permissions.length}`)
    }
    const sorted = sortedUnique(permissions)
    if (sorted.join(',') !== ALLOWED_PERMISSIONS.join(',')) {
      errors.push(`${prefix} permissions 必须精确等于 ${ALLOWED_PERMISSIONS.join(', ')}，实际 ${permissions.join(', ')}`)
    }
  }
  for (const key of FORBIDDEN_MANIFEST_KEYS) {
    if (Object.prototype.hasOwnProperty.call(manifest, key)) {
      errors.push(`${prefix} 禁止包含 ${key}`)
    }
  }
  const serialized = JSON.stringify(manifest)
  for (const token of FORBIDDEN_MANIFEST_TOKENS) {
    if (token.pattern.test(serialized)) errors.push(`${prefix} 禁止包含 ${token.label}`)
  }
  const background = manifest.background
  if (target === 'chromium') {
    if (!background || background.service_worker !== 'background.js' || background.scripts !== undefined) {
      errors.push(`${prefix} Chromium background 必须为 service_worker=background.js`)
    }
  } else if (target === 'firefox') {
    const scripts = background && Array.isArray(background.scripts) ? background.scripts : null
    if (!scripts || !scripts.includes('clip-builder.js') || !scripts.includes('background.js') || background.service_worker !== undefined) {
      errors.push(`${prefix} Firefox background 必须为 scripts=[clip-builder.js, background.js]`)
    }
  } else {
    errors.push(`${prefix} 未知目标 ${target}`)
  }
  const commands = manifest.commands
  if (!commands || typeof commands !== 'object') {
    errors.push(`${prefix} 缺少 commands`)
  } else {
    for (const id of COMMAND_IDS) {
      const entry = commands[id]
      if (!entry || typeof entry !== 'object' || typeof entry.description !== 'string' || !entry.description.trim()) {
        errors.push(`${prefix} commands.${id} 缺少有效 description`)
      }
    }
  }
  return errors
}

function placeholderKeys(entry) {
  if (!entry.placeholders || typeof entry.placeholders !== 'object') return []
  return Object.keys(entry.placeholders).sort()
}

function placeholderTokens(message) {
  const tokens = []
  const pattern = /\$([A-Za-z0-9_]+)\$/g
  let match
  while ((match = pattern.exec(message)) !== null) tokens.push(match[1].toLowerCase())
  return sortedUnique(tokens)
}

export function auditLocaleMessages(localesDir) {
  const errors = []
  if (!existsSync(localesDir)) return [`缺少 _locales 目录：${localesDir}`]
  const entries = readdirSync(localesDir, { withFileTypes: true }).filter((e) => e.isDirectory())
  const localeCodes = entries.map((e) => e.name).sort()
  if (localeCodes.join(',') !== REQUIRED_LOCALES.join(',')) {
    errors.push(`_locales 必须恰好包含 ${REQUIRED_LOCALES.join(', ')}，实际 ${localeCodes.join(', ') || '(空)'}`)
  }
  const messagesByLocale = {}
  for (const locale of REQUIRED_LOCALES) {
    const filePath = join(localesDir, locale, 'messages.json')
    if (!existsSync(filePath)) {
      errors.push(`缺少 ${locale}/messages.json`)
      continue
    }
    const parsed = readJson(filePath, errors)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      if (parsed !== null) errors.push(`${locale}/messages.json 必须为对象`)
      continue
    }
    messagesByLocale[locale] = parsed
    for (const [key, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        errors.push(`${locale}.${key} 必须为对象`)
        continue
      }
      if (typeof entry.message !== 'string' || !entry.message.trim()) {
        errors.push(`${locale}.${key} 缺少非空 message`)
      }
    }
  }
  const available = REQUIRED_LOCALES.filter((locale) => messagesByLocale[locale])
  if (available.length === 0) return errors
  const baseLocale = available.includes('zh_CN') ? 'zh_CN' : available[0]
  const baseMessages = messagesByLocale[baseLocale]
  const baseKeys = Object.keys(baseMessages).sort()
  if (baseKeys.length === 0) errors.push('四语消息键集不能为空')
  for (const locale of available) {
    const messages = messagesByLocale[locale]
    const keys = Object.keys(messages).sort()
    if (keys.join(',') !== baseKeys.join(',')) {
      const missing = baseKeys.filter((key) => !keys.includes(key))
      const extra = keys.filter((key) => !baseKeys.includes(key))
      errors.push(`${locale} 键集与 ${baseLocale} 不一致：缺少 [${missing.join(', ')}]，多余 [${extra.join(', ')}]`)
    }
    for (const key of baseKeys) {
      const entry = messages[key]
      const baseEntry = baseMessages[key]
      if (!entry) continue
      const tokens = placeholderTokens(String(entry.message || ''))
      const declared = placeholderKeys(entry)
      if (tokens.join(',') !== declared.join(',')) {
        errors.push(`${locale}.${key} 占位符引用 [${tokens.join(', ')}] 与声明 [${declared.join(', ')}] 不一致`)
      }
      if (entry.placeholders && typeof entry.placeholders === 'object') {
        for (const [name, spec] of Object.entries(entry.placeholders)) {
          if (!spec || typeof spec.content !== 'string' || !spec.content.trim()) {
            errors.push(`${locale}.${key}.${name} 缺少 placeholder content`)
          }
        }
      }
      if (baseEntry) {
        const baseDeclared = placeholderKeys(baseEntry)
        const ownDeclared = placeholderKeys(entry)
        if (ownDeclared.join(',') !== baseDeclared.join(',')) {
          errors.push(`${locale}.${key} placeholder 声明与 ${baseLocale} 不一致`)
        }
        for (const name of baseDeclared) {
          const baseContent = baseEntry.placeholders && baseEntry.placeholders[name] ? baseEntry.placeholders[name].content : undefined
          const ownContent = entry.placeholders && entry.placeholders[name] ? entry.placeholders[name].content : undefined
          if (ownContent !== baseContent) {
            errors.push(`${locale}.${key}.${name} placeholder content 与 ${baseLocale} 不一致`)
          }
        }
      }
    }
  }
  return errors
}

function scanJsSource(filePath, source, target, errors) {
  const label = `${target}/${filePath}`
  try {
    new Script(source, { filename: label })
  } catch (error) {
    errors.push(`${label} 语法错误：${error.message}`)
  }
  if (/\bdocument\.cookie\b|\bchrome\.cookies\b/.test(source)) {
    errors.push(`${label} 禁止读取 Cookie`)
  }
  if (/<all_urls>/.test(source)) errors.push(`${label} 禁止包含 <all_urls>`)
  if (/\beval\s*\(/.test(source)) errors.push(`${label} 禁止使用 eval`)
  if (/\bnew\s+Function\s*\(/.test(source)) errors.push(`${label} 禁止使用 new Function`)
  if (/\bfetch\s*\(/.test(source) && !filePath.endsWith('popup.js')) {
    errors.push(`${label} 禁止发起网络请求`)
  }
  if (/XMLHttpRequest|WebSocket|sendBeacon/.test(source)) {
    errors.push(`${label} 禁止使用额外网络 API`)
  }
  if (filePath.endsWith('popup.js')) {
    const httpLiterals = source.match(/https?:\/\/[^\s'"`]+/g) || []
    for (const literal of httpLiterals) {
      if (!literal.startsWith('http://')) errors.push(`${label} 禁止访问远程地址 ${literal}`)
    }
    if (/fetch\s*\(/.test(source) && !source.includes('CLIPPER_BRIDGE_HOST')) {
      errors.push(`${label} fetch 仅允许访问本机回环接收端`)
    }
  }
  if (/\binnerHTML\s*=/.test(source)) errors.push(`${label} 禁止赋值 innerHTML`)
}

function auditPopupHtml(source, errors) {
  if (/<script(?![^>]*\bsrc\s*=)[^>]*>/i.test(source)) errors.push('popup.html 禁止内联脚本')
  if (/\son[a-z]+\s*=/i.test(source)) errors.push('popup.html 禁止内联事件处理器')
  if (/(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i.test(source)) errors.push('popup.html 禁止加载远程资源')
  if (!/<script\s+src="clip-builder\.js"><\/script>/.test(source)) errors.push('popup.html 缺少 clip-builder.js')
  if (!/<script\s+src="popup\.js"><\/script>/.test(source)) errors.push('popup.html 缺少 popup.js')
  for (const intent of ['read', 'later', 'dossier', 'feed']) {
    if (!source.includes(`data-intent="${intent}"`)) errors.push(`popup.html 缺少意图按钮 data-intent="${intent}"`)
  }
  for (const id of ['copy-package', 'download-html', 'bridge-port', 'bridge-token', 'bridge-save', 'bridge-test', 'bridge-clear']) {
    if (!source.includes(`id="${id}"`)) errors.push(`popup.html 缺少 #${id}`)
  }
}

export function auditExtensionOutput(targetDir, target) {
  const errors = []
  const prefix = target
  if (!existsSync(targetDir)) return [`${prefix}: 输出目录不存在：${targetDir}`]
  for (const file of [...RUNTIME_FILES, 'LICENSE']) {
    const filePath = join(targetDir, file)
    if (!existsSync(filePath) || statSync(filePath).size === 0) {
      errors.push(`${prefix}: 缺少或为空 ${file}`)
    }
  }
  const manifestPath = join(targetDir, 'manifest.json')
  const manifest = existsSync(manifestPath) ? readJson(manifestPath, errors) : null
  if (manifest) errors.push(...auditClipperManifest(manifest, target))
  else errors.push(`${prefix}: 缺少 manifest.json`)
  errors.push(...auditLocaleMessages(join(targetDir, '_locales')))
  for (const file of ['background.js', 'clip-builder.js', 'extract.js', 'popup.js']) {
    const filePath = join(targetDir, file)
    if (existsSync(filePath)) scanJsSource(file, readFileSync(filePath, 'utf8'), prefix, errors)
  }
  const popupPath = join(targetDir, 'popup.html')
  if (existsSync(popupPath)) auditPopupHtml(readFileSync(popupPath, 'utf8'), errors)
  const cssPath = join(targetDir, 'popup.css')
  if (existsSync(cssPath)) {
    const css = readFileSync(cssPath, 'utf8')
    if (/@import\b/i.test(css) || /url\(\s*["']?https?:/i.test(css)) {
      errors.push(`${prefix}: popup.css 禁止加载远程样式或字体`)
    }
  }
  return errors
}

export function buildClipper(options = {}) {
  const root = options.root ? resolve(options.root) : resolve(fileURLToPath(new URL('..', import.meta.url)))
  const extensionRoot = join(root, 'extensions/glassnews-clipper')
  const srcDir = join(extensionRoot, 'src')
  const outRoot = join(root, 'out/extensions')
  const errors = []
  if (!existsSync(srcDir)) {
    return { ok: false, errors: [`缺少扩展源码目录：${srcDir}`], targets: [] }
  }
  for (const target of TARGETS) {
    const manifestTemplate = join(srcDir, MANIFEST_FILES[target])
    if (!existsSync(manifestTemplate)) {
      errors.push(`缺少 ${MANIFEST_FILES[target]}`)
      continue
    }
    const manifest = readJson(manifestTemplate, errors)
    const targetDir = join(outRoot, target)
    rmSync(targetDir, { recursive: true, force: true })
    mkdirSync(targetDir, { recursive: true })
    for (const file of RUNTIME_FILES) {
      const from = join(srcDir, file)
      if (!existsSync(from)) {
        errors.push(`缺少源码文件 ${file}`)
        continue
      }
      cpSync(from, join(targetDir, file))
    }
    const license = join(extensionRoot, 'LICENSE')
    if (existsSync(license)) cpSync(license, join(targetDir, 'LICENSE'))
    else errors.push('缺少 extensions/glassnews-clipper/LICENSE')
    const localesSrc = join(srcDir, '_locales')
    if (existsSync(localesSrc)) cpSync(localesSrc, join(targetDir, '_locales'), { recursive: true })
    else errors.push('缺少 _locales')
    if (manifest) {
      writeFileSync(join(targetDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    }
  }
  for (const target of TARGETS) {
    errors.push(...auditExtensionOutput(join(outRoot, target), target))
  }
  return { ok: errors.length === 0, errors, targets: TARGETS.map((target) => join(outRoot, target)) }
}

const isDirectRun = (() => {
  try {
    return Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
})()

if (isDirectRun) {
  const result = buildClipper()
  if (!result.ok) {
    console.error(`[clipper] FAIL（${result.errors.length} 项）`)
    for (const error of result.errors) console.error(`- ${error}`)
    process.exit(1)
  }
  for (const targetDir of result.targets) {
    console.log(`[clipper] built ${targetDir.replace(/\\/g, '/')}`)
  }
  console.log(`[clipper] audit PASS（${TARGETS.length} 目标 · 权限白名单 ${ALLOWED_PERMISSIONS.join('/')} · 四语 ${REQUIRED_LOCALES.join('/')}）`)
}
