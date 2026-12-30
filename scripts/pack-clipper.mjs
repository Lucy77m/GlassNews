#!/usr/bin/env node
/**
 * 打包浏览器剪藏扩展。先跑 build-clipper 的权限与四语审计，再为 Chromium、Firefox 各出一个 ZIP。
 * manifest.json 在 ZIP 根目录，解压后可直接加载。
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildClipper } from './build-clipper.mjs'
import { createZip } from './zip-writer.mjs'

function filesIn(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

export function packClipper({ root, outDir }) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const build = buildClipper({ root })
  const errors = [...build.errors]
  for (const dir of build.targets) {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    if (manifest.version !== version) errors.push(`${basename(dir)}: 扩展版本 ${manifest.version} 与 package.json ${version} 不一致`)
  }
  if (errors.length > 0) return { ok: false, errors, packages: [] }

  mkdirSync(outDir, { recursive: true })
  const packages = build.targets.map((dir) => {
    const entries = filesIn(dir).map((file) => [relative(dir, file).replaceAll('\\', '/'), readFileSync(file)])
    const path = join(outDir, `glassnews-clipper-${basename(dir)}-${version}.zip`)
    const zip = createZip(entries)
    writeFileSync(path, zip)
    return { path, bytes: zip.length, files: entries.length }
  })
  return { ok: true, errors, packages }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
  const result = packClipper({ root, outDir: join(root, 'release') })
  if (!result.ok) {
    for (const error of result.errors) console.error(`[clipper] ${error}`)
    process.exit(1)
  }
  for (const item of result.packages) console.log(`packaged ${relative(root, item.path)} (${item.bytes} bytes, ${item.files} files)`)
}
