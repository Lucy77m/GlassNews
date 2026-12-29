#!/usr/bin/env node
/**
 * R24 W6 · 核心文件行数上限检查（AGENTS.md 红线 10 / R23 拆弹基线）。
 *
 * 读取真实文件行数（按 \r?\n 切分，末尾换行不计空行）并对照硬上限。
 * 任一超出即以非零退出码失败，供 CI 作为独立门禁。
 *
 * 使用方法：node scripts/check-core-line-limits.mjs [--json]
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const LIMITS = [
  ['src/settings/defaults.ts', 420],
  ['electron/mcp/tools-registry.ts', 120],
  ['electron/backend/search-index.ts', 350],
  ['electron/backend/storage-maintenance.ts', 350],
  ['electron/translation-service.ts', 320],
  ['src/views/pulse/PulseView.tsx', 380],
  ['src/views/channels/ChannelsView.tsx', 380],
  ['src/components/modals/usePaletteCommandItems.ts', 280],
  ['src/components/modals/QuickCaptureModal.tsx', 340],
  ['src/styles/globals.css', 120],
  ['src/mobile/MobileApp.tsx', 350],
  ['src/mobile/views/MobileReaderView.tsx', 450],
  ...['global', 'desktop'].flatMap(dir => readdirSync(join(root, 'src/styles', dir)).filter(name => name.endsWith('.css'))
    .map(name => [`src/styles/${dir}/${name}`, 380])),
  ['electron/main.ts', 350],
  ['electron/backend-service.ts', 250],
  ['src/app/App.tsx', 450],
  ['src/components/reader/ArticleReaderPane.tsx', 500],
  ['src/components/settings/sections/SourcesSection.tsx', 320],
  ['src/components/settings/inspector/SettingsInspector.tsx', 220],
  ['src/views/swarm/SwarmView.tsx', 380],
  ['src/views/watchlist/dossier/DossierWorkspace.tsx', 380],
  ...['DesktopWorkspace', 'WorkspaceNavigation', 'WorkspaceLayers', 'WorkspaceReading', 'WorkspaceData']
    .map(name => [`src/app/hooks/use${name}.ts`, 380]),
  ['src/views/debate/DebateView.tsx', 380],
  ['src/components/comments/ExternalCommentsPanel.tsx', 380],
  ['src/views/watchlist/HighlightsTab.tsx', 380],
  ['src/components/modals/CommandPaletteModal.tsx', 380],
]

function countLines(rel) {
  const abs = join(root, rel)
  if (!existsSync(abs)) return null
  const text = readFileSync(abs, 'utf8')
  if (text.length === 0) return 0
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text
  return trimmed.split(/\r?\n/).length
}

const json = process.argv.includes('--json')
const rows = []
let failed = 0
for (const [rel, limit] of LIMITS) {
  const lines = countLines(rel)
  if (lines === null) {
    rows.push({ file: rel, lines: null, limit, ok: false, reason: 'missing' })
    failed++
    continue
  }
  const ok = lines <= limit
  if (!ok) failed++
  rows.push({ file: rel, lines, limit, ok, headroom: limit - lines })
}

if (json) {
  console.log(JSON.stringify({ ok: failed === 0, rows }, null, 2))
} else {
  for (const r of rows) {
    if (r.lines === null) {
      console.error(`[line-limits] MISSING ${r.file}`)
    } else {
      const tag = r.ok ? 'OK  ' : 'FAIL'
      console.log(`[line-limits] ${tag} ${r.file}: ${r.lines}/${r.limit} (headroom ${r.headroom})`)
    }
  }
  if (failed) console.error(`[line-limits] ${failed} file(s) exceed the hard limit`)
  else console.log('[line-limits] all core files within limits')
}

process.exit(failed === 0 ? 0 : 1)
