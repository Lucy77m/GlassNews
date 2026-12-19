import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const nativeNames = [
  'Android-Maven-Inventory.txt', 'Android-Maven-Notices.txt', 'Apache-2.0.txt',
  'Ionic-Filesystem-MIT.txt', 'LibTomCrypt-LICENSE.txt',
  'Sqlcipher-Android-LICENSE.txt', 'Sqlcipher-Core-LICENSE.txt',
  'OkHttp-PublicSuffixList-NOTICE.txt', 'PublicSuffixList-MPL-2.0.txt',
  'Kotlin-ThreeTen-BSD-3-Clause.txt', 'Kotlin-Boost-BSL-1.0.txt',
]
const capacitor = [
  'android', 'core', 'app', 'browser', 'filesystem', 'haptics', 'network', 'share', 'splash-screen', 'status-bar',
]
const browserInventoryId = 'virtual:glassnews/mobile-license-files'

function noticeSources() {
  return new Map([
    ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.md'],
    ['LICENSE', 'LICENSE'],
    ['Inter-OFL.txt', 'node_modules/@fontsource/inter/LICENSE'],
    ['Newsreader-OFL.txt', 'node_modules/@fontsource/newsreader/LICENSE'],
    ['capacitor-community-sqlite-MIT.txt', 'node_modules/@capacitor-community/sqlite/LICENSE'],
    ...capacitor.map(name => ['capacitor-' + name + '-MIT.txt', 'node_modules/@capacitor/' + name + '/LICENSE']),
    ...nativeNames.map(name => [name, 'mobile/legal/' + name]),
  ])
}

/** Build-time only. Vite receives original bytes; nothing is fetched from the internet. */
export function noticeAssets(root) {
  return new Map([...noticeSources()].map(([name, source]) => ['licenses/' + name, readFileSync(join(root, source))]))
}

/** Host build tool, never imported by the mobile JS runtime. */
export function mobileOfflineNotices(root) {
  return {
    name: 'glassnews-mobile-offline-notices',
    resolveId(id) {
      if (id === browserInventoryId) return '\0' + browserInventoryId
    },
    load(id) {
      if (id === '\0' + browserInventoryId) {
        // The viewer gets only filenames of the very same assets emitted below, never host paths.
        return 'export const bundledNoticeFiles = ' + JSON.stringify([...noticeSources().keys()])
      }
    },
    generateBundle() {
      for (const [fileName, source] of noticeAssets(root))
        this.emitFile({ type: 'asset', fileName, source })
    },
    configureServer(server) {
      // Whitelist exact names rather than opening paths supplied by the request.
      server.middlewares.use((req, res, next) => {
        const path = (req.url || '').split('?')[0]
        if (!path.startsWith('/licenses/')) return next()
        const doc = noticeAssets(root).get(path.slice(1))
        if (!doc) return next()
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.end(doc)
      })
    },
  }
}
