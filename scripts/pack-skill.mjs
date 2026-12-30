import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createZip } from './zip-writer.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const skillDir = resolve(root, 'skills/glassnews-assistant')
const zipPath = resolve(root, process.env.GLASSNEWS_SKILL_OUTPUT_DIR || 'release', `glassnews-skill-${pkg.version}.zip`)

const entries = ['SKILL.md', 'references/tools-and-cli.md']
  .map((name) => [`glassnews-assistant/${name}`, readFileSync(join(skillDir, name))])
const zip = createZip(entries)

mkdirSync(dirname(zipPath), { recursive: true })
writeFileSync(zipPath, zip)
console.log(`packaged ${zipPath.slice(root.length + 1)} (${zip.length} bytes, ${entries.length} files, v${pkg.version})`)
