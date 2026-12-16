import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Use the same YAML parser already installed with electron-builder.
const { load } = createRequire(import.meta.url)('js-yaml')
const build = load(readFileSync('electron-builder.yml', 'utf8'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))

describe('Linux x64 packaging', () => {
  it('keeps the GNOME portal ID, installed binary and launcher in sync', () => {
    expect(pkg.desktopName).toBe(build.appId + '.desktop')
    expect(build.linux.syncDesktopName).toBe(true)
    expect(build.linux.executableName).toBe('glassnews')
    expect(build.linux.target).toEqual([
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ])
    expect(build.deb.depends).toEqual(expect.arrayContaining(['libsecret-1-0', 'xdg-utils']))
    expect(build.deb.recommends).toEqual(expect.arrayContaining(['libglib2.0-bin', 'notification-daemon']))
    expect(build.deb.depends).not.toContain('notification-daemon')
    expect(build.deb.recommends).toContain('fonts-noto-cjk')
    expect(build.deb.depends).not.toContain('fonts-noto-cjk')
    expect(build.extraResources).toContainEqual({
      from: 'node_modules/@fontsource-variable/noto-sans-sc/LICENSE',
      to: 'licenses/NotoSansSC-OFL.txt',
    })
  })

  it('requires an explicit nonpublishing build and never inherits the Windows auto-update feed', () => {
    expect(build.linux.publish).toBeNull()
    expect(build.publish).toContainEqual(expect.objectContaining({ provider: 'github', repo: 'GlassNews' }))
    for (const key of ['package:linux', 'package:linux:dir']) {
      expect(pkg.scripts[key]).toContain('--x64 --publish never')
    }
    expect(pkg.scripts['package:linux']).toContain('&& pnpm verify:linux:resources')
    expect(build.linux.extraFiles).toContainEqual({ from: 'build/linux/AppRun', to: 'AppRun' })
    expect(readFileSync('build/linux/AppRun', 'utf8')).not.toContain('--no-sandbox')
  })

  it.runIf(process.platform === 'linux')('preserves argument boundaries and launches from a path with spaces', () => {
    const appDir = mkdtempSync(join(tmpdir(), 'GlassNews 便携版 '))
    try {
      const launcher = join(appDir, 'AppRun')
      copyFileSync('build/linux/AppRun', launcher)
      writeFileSync(join(appDir, 'glassnews'), '#!/bin/sh\nprintf "%s\\n" "$XDG_DATA_DIRS" "$@"\n', { mode: 0o755 })
      const args = ['--user-data-dir=/tmp/测试 Profile', '', '--literal=$HOME; echo not-a-command']
      const output = execFileSync(launcher, args, {
        env: { ...process.env, XDG_DATA_DIRS: '/example/data' }, encoding: 'utf8',
      })
      expect(output.split('\n')).toEqual([appDir + '/usr/share:/example/data', ...args, ''])
    } finally {
      rmSync(appDir, { recursive: true, force: true })
    }
  })
})
