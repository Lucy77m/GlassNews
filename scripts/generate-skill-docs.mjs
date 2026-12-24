import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const registryPath = resolve(root, 'crates/gn-mcp/src/registry.rs')
const docPath = resolve(root, 'skills/glassnews-assistant/references/tools-and-cli.md')

if (!existsSync(registryPath)) {
  console.error('Missing Rust MCP registry: crates/gn-mcp/src/registry.rs')
  process.exit(2)
}
if (!existsSync(docPath)) {
  console.error('Missing Skill reference doc: skills/glassnews-assistant/references/tools-and-cli.md')
  process.exit(2)
}

const regSrc = readFileSync(registryPath, 'utf8')
const doc = readFileSync(docPath, 'utf8')

// Parse tools, resources, and prompts directly from Rust single source of truth (`crates/gn-mcp/src/registry.rs`).
const toolBlocks = [...regSrc.matchAll(/(?<!struct\s)McpToolDef\s*\{\s*name:\s*"([^"]+)"[\s\S]*?access:\s*McpAccessLevel::(Read|Write|Webhook|Ai)/g)]
const resourceBlocks = [...regSrc.matchAll(/(?<!struct\s)McpResourceDef\s*\{\s*uri:\s*"([^"]+)"/g)]
const promptBlocks = [...regSrc.matchAll(/(?<!struct\s)McpPromptDef\s*\{\s*name:\s*"([^"]+)"/g)]

const tools = toolBlocks.map((m) => ({ name: m[1], access: m[2] }))
const resources = resourceBlocks.map((m) => m[1])
const prompts = promptBlocks.map((m) => m[1])

const counts = {
  read: tools.filter((t) => t.access === 'Read').length,
  write: tools.filter((t) => t.access === 'Write').length,
  webhook: tools.filter((t) => t.access === 'Webhook').length,
  ai: tools.filter((t) => t.access === 'Ai').length,
}

const errors = []
if (tools.length !== 51 || counts.read !== 37 || counts.write !== 11 || counts.webhook !== 1 || counts.ai !== 2) {
  errors.push(`unexpected tool counts: total=${tools.length} (read=${counts.read}, write=${counts.write}, webhook=${counts.webhook}, ai=${counts.ai}); expected 51 (37/11/1/2)`)
}
if (resources.length !== 9) {
  errors.push(`unexpected resource count: ${resources.length}; expected 9`)
}
if (prompts.length !== 7) {
  errors.push(`unexpected prompt count: ${prompts.length}; expected 7`)
}

for (const tool of tools) {
  if (!doc.includes(`\`${tool.name}\``)) {
    errors.push(`tool \`${tool.name}\` missing from skills/glassnews-assistant/references/tools-and-cli.md`)
  }
}
for (const uri of resources) {
  if (!doc.includes(`\`${uri}\``)) {
    errors.push(`resource \`${uri}\` missing from skills/glassnews-assistant/references/tools-and-cli.md`)
  }
}
for (const prompt of prompts) {
  if (!doc.includes(`\`${prompt}\``)) {
    errors.push(`prompt \`${prompt}\` missing from skills/glassnews-assistant/references/tools-and-cli.md`)
  }
}

if (errors.length > 0) {
  for (const err of errors) console.error(err)
  process.exit(1)
}

console.log(`skill docs in sync (${tools.length} tools / ${resources.length} resources / ${prompts.length} prompts; source: crates/gn-mcp/src/registry.rs)`)
