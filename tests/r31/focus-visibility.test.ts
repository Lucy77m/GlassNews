import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .map((name) => join('src', name).replaceAll('\\', '/'))
  .filter((name) => name.endsWith('.tsx') && !name.startsWith('src/mobile/') && !name.startsWith('src/components/liquid-glass/'))

/** Programmatic focus targets: they receive focus from code and are never a Tab stop. */
const PROGRAMMATIC = new Set(['src/views/debate/CalibrationDiagram.tsx'])

describe('R31 W1 every form field has a visible focus state', () => {
  it('never removes the outline from an input, select or textarea without a framed replacement', () => {
    const offenders: string[] = []
    for (const file of files) {
      if (PROGRAMMATIC.has(file)) continue
      const source = readFileSync(file, 'utf8')
      for (const match of source.matchAll(/<(input|select|textarea)\b(?:=>|[^>=]|=(?!>))*?>/g)) {
        const tag = match[0]
        if (!/\boutline-none\b/.test(tag)) continue
        const before = source.slice(0, match.index)
        const framed = before.lastIndexOf('gn-focus-frame') > before.length - 900
        if (!framed) offenders.push(relative('.', file).replaceAll('\\', '/') + ':' + before.split('\n').length)
      }
    }
    expect(offenders).toEqual([])
  })
})
