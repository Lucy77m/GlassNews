import { resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { assertSafePublicUrl } from './src/core/url-safety.ts'
import { mobileOfflineNotices } from './scripts/mobile-notices/assets.mjs'
import { mobileBuildInformation, readMobileWebPackageVersion } from './scripts/mobile-build-info.mjs'

const LOOPBACK_BASE = ['http:', '', '127.0.0.1'].join('/')
const MAX_DEV_PROXY_BYTES = 4 * 1024 * 1024
const MAX_DEV_PROXY_REDIRECTS = 3
const DEV_PROXY_TIMEOUT_MS = 12_000
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const FORBIDDEN_MOBILE_IMPORTS = [/^electron(\/|$)/, /^linkedom(\/|$)/, /^node:/]

function isLoopbackAddress(addr?: string): boolean {
  if (!addr) return false
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

function readRequestBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        rejectBody(new Error('Request body exceeds limit'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolveBody(Buffer.concat(chunks)))
    req.on('error', rejectBody)
  })
}

function mobileDevFetchProxyPlugin(): Plugin {
  return {
    name: 'glassnews-mobile-dev-fetch-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__gn_dev_fetch', async (req: IncomingMessage, res: ServerResponse) => {
        if (!isLoopbackAddress(req.socket.remoteAddress)) {
          res.statusCode = 403
          res.end('Forbidden: loopback only')
          return
        }
        try {
          const parsedReqUrl = new URL(req.url ?? '', LOOPBACK_BASE)
          const rawTarget = parsedReqUrl.searchParams.get('url') ?? ''
          let currentUrl = assertSafePublicUrl(rawTarget)

          const forwardHeaders: Record<string, string> = {}
          for (const [key, value] of Object.entries(req.headers)) {
            const lower = key.toLowerCase()
            if (
              lower === 'host' ||
              lower === 'origin' ||
              lower === 'referer' ||
              lower === 'cookie' ||
              lower === 'authorization' ||
              lower === 'proxy-authorization' ||
              lower === 'connection' ||
              lower === 'content-length' ||
              lower === 'accept-encoding'
            ) {
              continue
            }
            if (typeof value === 'string') {
              forwardHeaders[key] = value
            } else if (Array.isArray(value)) {
              forwardHeaders[key] = value.join(', ')
            }
          }

          const method = (req.method ?? 'GET').toUpperCase()
          const bodyBuf =
            method !== 'GET' && method !== 'HEAD'
              ? await readRequestBody(req, 512 * 1024)
              : undefined

          let finalResponse: Response | null = null
          for (let hop = 0; hop <= MAX_DEV_PROXY_REDIRECTS; hop += 1) {
            const controller = new AbortController()
            const timer = setTimeout(() => controller.abort(), DEV_PROXY_TIMEOUT_MS)
            let upstream: Response
            try {
              upstream = await fetch(currentUrl.toString(), {
                method: hop === 0 ? method : 'GET',
                headers: forwardHeaders,
                body: hop === 0 && bodyBuf && bodyBuf.length > 0 ? new Uint8Array(bodyBuf) : undefined,
                redirect: 'manual',
                signal: controller.signal,
              })
            } finally {
              clearTimeout(timer)
            }

            if (REDIRECT_STATUSES.has(upstream.status)) {
              const location = upstream.headers.get('location')
              if (!location) {
                finalResponse = upstream
                break
              }
              if (hop >= MAX_DEV_PROXY_REDIRECTS) {
                res.statusCode = 502
                res.end('Too many redirects')
                return
              }
              const nextUrl = new URL(location, currentUrl).toString()
              currentUrl = assertSafePublicUrl(nextUrl)
              continue
            }

            finalResponse = upstream
            break
          }

          if (!finalResponse) {
            res.statusCode = 502
            res.end('Upstream fetch failed')
            return
          }

          const arrayBuf = await finalResponse.arrayBuffer()
          if (arrayBuf.byteLength > MAX_DEV_PROXY_BYTES) {
            res.statusCode = 502
            res.end('Upstream response exceeds 4MB limit')
            return
          }

          res.statusCode = finalResponse.status
          const contentType = finalResponse.headers.get('content-type')
          if (contentType) {
            res.setHeader('content-type', contentType)
          }
          res.setHeader('x-gn-final-url', currentUrl.toString())
          res.end(Buffer.from(arrayBuf))
        } catch (err) {
          res.statusCode = 400
          res.setHeader('content-type', 'text/plain; charset=utf-8')
          res.end(err instanceof Error ? err.message : 'Dev proxy error')
        }
      })
    },
  }
}

function mobileCspDevPlugin(): Plugin {
  return {
    name: 'glassnews-mobile-csp-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      // Vite dev injects an inline react-refresh preamble and a HMR WebSocket; production builds
      // keep the strict CSP declared in mobile/index.html untouched.
      return html.replace(
        /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]+)(")/,
        (_match, prefix: string, policy: string, suffix: string) => {
          const relaxed = policy
            .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
            .replace(
              /connect-src ([^;]+)/,
              'connect-src $1 http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:* ws://127.0.0.1:* ws://localhost:*',
            )
          return `${prefix}${relaxed}${suffix}`
        },
      )
    },
  }
}

function mobilePortabilityGuardPlugin(): Plugin {
  return {
    name: 'glassnews-mobile-portability-guard',
    apply: 'build',
    resolveId(source) {
      if (FORBIDDEN_MOBILE_IMPORTS.some((re) => re.test(source))) {
        throw new Error(`[mobile-portability-guard] Forbidden import in mobile bundle: ${source}`)
      }
      return null
    },
  }
}

export default defineConfig(({ command }) => ({
  root: resolve(import.meta.dirname, 'mobile'),
  publicDir: resolve(import.meta.dirname, 'public'),
  base: './',
  define: {
    __GN_MOBILE_DEV_PROXY__: JSON.stringify(command === 'serve'),
    __GN_MOBILE_WEB_PACKAGE_VERSION__: JSON.stringify(readMobileWebPackageVersion(import.meta.dirname)),
  },
  resolve: {
    alias: [
      {
        find: /^@\/i18n\/runtime$/,
        replacement: resolve(import.meta.dirname, 'src/mobile/i18n/mobile-runtime.ts'),
      },
      {
        find: /^\.\.\/i18n\/runtime$/,
        replacement: resolve(import.meta.dirname, 'src/mobile/i18n/mobile-runtime.ts'),
      },
      { find: '@', replacement: resolve(import.meta.dirname, 'src') },
    ],
  },
  server: {
    host: '127.0.0.1',
    port: 5174,
    fs: {
      allow: [resolve(import.meta.dirname)],
    },
  },
  build: {
    license: { fileName: 'licenses/web-bundle.json' },
    outDir: resolve(import.meta.dirname, 'dist-mobile'),
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('/node_modules/')) {
            if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
              return 'vendor-react'
            }
            if (id.includes('/@capacitor/') || id.includes('/@capacitor-community/')) {
              return 'vendor-capacitor'
            }
            if (id.includes('/lucide-react/')) return 'vendor-icons'
            if (id.includes('/@noble/') || id.includes('/@mozilla/') || id.includes('/linkedom/')) {
              return 'vendor-text'
            }
            return 'vendor-misc'
          }
          return undefined
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    mobileCspDevPlugin(),
    mobileDevFetchProxyPlugin(),
    mobilePortabilityGuardPlugin(),
    mobileOfflineNotices(import.meta.dirname),
    mobileBuildInformation(),
  ],
}))
