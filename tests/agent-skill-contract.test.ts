import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MCP_TOOL_DEFINITIONS } from '../electron/mcp/tools-registry'

const doc = readFileSync('skills/glassnews-assistant/SKILL.md', 'utf8')
for (const [access, section] of [['write', '2'], ['ai', '3'], ['webhook', '4']] as const) {
  const names = MCP_TOOL_DEFINITIONS.filter(t => t.access === access).map(t => t.name).sort()
  function listed(text: string) {
    const line = text.split('## 铁律')[1].split('\n').find(l => l.startsWith(section + '. '))!
    const refs = [...line.split(' 前')[0].matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(m => m[1])
    return refs.sort()
  }
  it(access + ' confirmation list matches registry', () => {
    expect(listed(doc)).toEqual(names)
    for (const name of names) expect(listed(doc.replaceAll(name, 'omitted'))).not.toContain(name)
  })
}
