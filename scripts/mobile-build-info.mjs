import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const fileName = 'mobile-build.json'
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function readMobileWebPackageVersion(root) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version) || version.length > 64) {
    throw new Error('Invalid public GlassNews package version')
  }
  return version
}

/** Digest the final emitted renderer files, excluding this receipt itself. */
export function fingerprintMobileRenderer(dir) {
  const rows = []
  function visit(root, prefix = '') {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const rel = prefix + entry.name
      const path = join(root, entry.name)
      if (entry.isDirectory()) {
        visit(path, rel + '/')
      } else if (entry.isFile()) {
        if (rel === fileName) continue
        const bytes = readFileSync(path)
        rows.push([rel, bytes.length, sha256(bytes)])
      } else {
        throw new Error('Unexpected non-regular mobile build output: ' + rel)
      }
    }
  }
  visit(resolve(dir))
  if (!rows.some(([path]) => path === 'index.html')) throw new Error('Mobile build is missing index.html')
  rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return { schema: 1, rendererSha256: sha256(JSON.stringify(rows)), fileCount: rows.length }
}

export function mobileBuildInformation() {
  return {
    name: 'glassnews-mobile-build-information',
    apply: 'build',
    enforce: 'post',
    writeBundle: {
      order: 'post',
      sequential: true,
      handler({ dir }) {
        if (!dir) throw new Error('Expected a directory for the mobile build')
        const info = fingerprintMobileRenderer(dir)
        writeFileSync(join(dir, fileName), JSON.stringify(info) + '\n', 'utf8')
      },
    },
  }
}
