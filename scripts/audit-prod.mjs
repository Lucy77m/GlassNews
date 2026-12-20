import { spawnSync } from 'node:child_process'

// Reuse the invoking pnpm CLI on Windows too, without a shell or registry fallback.
const args = ['audit', '--prod', '--json', '--registry', 'https://registry.npmjs.org']
const cli = process.env.npm_execpath
const result = cli && /pnpm\.(?:c?js|mjs)$/i.test(cli)
  ? spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  : spawnSync('pnpm', args, { encoding: 'utf8' })

try {
  const { vulnerabilities } = JSON.parse(result.stdout).metadata
  const counts = ['info', 'low', 'moderate', 'high', 'critical'].map(key => vulnerabilities[key])
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error()
  const found = counts.some(n => n > 0)
  if (result.status !== 0 && !(found && result.status === 1)) throw new Error()
  console.log('Production audit', vulnerabilities)
  process.exitCode = found ? 1 : 0
} catch {
  console.error('Production audit unavailable. Check pnpm and https://registry.npmjs.org (exit 2).')
  process.exitCode = 2
}
