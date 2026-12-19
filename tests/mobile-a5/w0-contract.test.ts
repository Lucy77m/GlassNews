import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

describe('Mobile A5 W0 handoff surface', () => {
  it('keeps the top-level plan files limited to the live status and spec', () => {
    const files = readdirSync(new URL('plans/', root), { withFileTypes: true })
    expect(files.filter((entry) => entry.isFile()).map((entry) => entry.name).sort()).toEqual([
      'CURRENT.md',
      'SPEC.md',
    ])
  })

  it('links all four A5 documents and its decision record from the cold-start index', () => {
    const index = read('AGENTS.md')
    const paths = [
      'docs/design/mobile-a5/brief.md',
      'docs/design/mobile-a5/spec-handoff.md',
      'docs/design/mobile-a5/implementation-plan.md',
      'docs/design/mobile-a5/acceptance.md',
      'docs/adr/mobile-a5-merge-and-dual-platform-guardrails.md',
    ]
    for (const path of paths) {
      expect(index).toContain(`](${path})`)
      expect(read(path).trim()).not.toBe('')
    }
  })
})
