import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const run = process.env.GN_MOBILE_E2E_RUN
const port = Number(process.env.GN_MOBILE_E2E_PORT)
if (!run || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Start via the mobile Playwright config')
const stamp = createHash('sha256').update(readFileSync('mobile/main.tsx')).update(readFileSync('src/mobile/MobileApp.tsx')).update(readFileSync('pnpm-lock.yaml')).digest('hex')
const server = await createServer({
  configFile: resolve('vite.mobile.config.ts'),
  server: { host: '127.0.0.1', port, strictPort: true },
  plugins: [{ name: 'mobile-e2e-run-receipt', configureServer(vite) {
    vite.middlewares.use('/__glassnews_e2e_run', (_req, res) => {
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify({ run, stamp }))
    })
  } }],
})
await server.listen()
