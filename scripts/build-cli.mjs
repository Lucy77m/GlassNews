import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const outDir = resolve(root, 'out/cli')
mkdirSync(outDir, { recursive: true })

// Rolldown ships as a transitive dependency of the locked toolchain (vite/electron-vite);
// no extra package is added to package.json for the CLI bundle.
const bundle = await rolldown({
  input: resolve(root, 'cli/index.ts'),
  platform: 'node',
  external: ['electron'],
})
await bundle.write({
  file: resolve(outDir, 'glassnews.mjs'),
  format: 'esm',
  banner: '#!/usr/bin/env node',
})
await bundle.close()
console.log('built out/cli/glassnews.mjs')
