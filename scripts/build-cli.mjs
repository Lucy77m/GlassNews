import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const outDir = resolve(root, 'out/cli')
mkdirSync(outDir, { recursive: true })
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

// Rolldown ships as a transitive dependency of the locked toolchain (vite/electron-vite);
// no extra package is added to package.json for the CLI bundle.
//
// 离线 CLI / Stdio MCP 必须在纯 Node 下运行：依赖图里部分后端模块存在 `import ... from 'electron'`
// 顶层导入（仅桌面态才真正调用 Electron API）。这里把 electron 别名到一个最小空壳，使 CLI 产物
// 不触发 Node 对 electron CJS 具名导出的链接期报错；网络通路自动回退到 globalThis.fetch。
const ELECTRON_SHIM_ID = '\0glassnews-cli-electron-shim'
const ELECTRON_SHIM_SOURCE = `
const fallbackDir = process.env.GLASSNEWS_DATA_DIR || process.cwd()
export const app = {
  getPath: () => fallbackDir,
  getVersion: () => ${JSON.stringify(version)},
  on: () => {},
  once: () => {},
  whenReady: () => Promise.resolve(),
}
export const nativeTheme = { shouldUseDarkColors: false, on: () => {} }
export const safeStorage = {
  isEncryptionAvailable: () => false,
  encryptString: () => { throw new Error('safeStorage unavailable in CLI') },
  decryptString: () => { throw new Error('safeStorage unavailable in CLI') },
  getSelectedStorageBackend: () => 'unknown',
}
export const net = {}
export const session = {}
export class Notification {
  static isSupported() { return false }
  on() {}
  once() {}
  show() {}
  close() {}
}
export default {}
`

const bundle = await rolldown({
  input: resolve(root, 'cli/index.ts'),
  platform: 'node',
  plugins: [
    {
      name: 'glassnews-cli-electron-shim',
      resolveId(source) {
        return source === 'electron' ? ELECTRON_SHIM_ID : null
      },
      load(id) {
        return id === ELECTRON_SHIM_ID ? ELECTRON_SHIM_SOURCE : null
      },
    },
  ],
})
await bundle.write({
  file: resolve(outDir, 'glassnews.mjs'),
  format: 'esm',
  banner: '#!/usr/bin/env node',
})
await bundle.close()
console.log('built out/cli/glassnews.mjs')
