// Local build gate only. The AppImage runtime is executed to unpack our own
// artifact. Do not use this as a scanner for untrusted downloads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  accessSync, constants, createReadStream, existsSync, mkdtempSync,
  readFileSync, rmSync, writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { extractFile } from '@electron/asar'

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const data of createReadStream(file)) hash.update(data)
  return hash.digest('hex')
}

function checkDesktop(root, desktopFile, exec) {
  const desktop = readFileSync(desktopFile, 'utf8').split('\n')
  for (const entry of ['Name=GlassNews', 'Icon=glassnews', 'StartupWMClass=com.glassnews.app', 'Exec=' + exec + ' %U']) {
    assert.ok(desktop.includes(entry), 'Invalid desktop entry: ' + entry)
  }
  for (const size of [16, 32, 48, 128, 256, 512]) {
    accessSync(join(root, 'usr/share/icons/hicolor', size + 'x' + size, 'apps/glassnews.png'))
  }
}

// Dynamic linking and SQLite can be checked without a display. This does
// not launch the UI or substitute for the separate packaged desktop gate.
function checkRuntime(exe, version) {
  const probe = `
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(':memory:')
    db.exec("CREATE VIRTUAL TABLE notes USING fts5(body); INSERT INTO notes VALUES ('glassnews')")
    const hits = db.prepare("SELECT count(*) AS n FROM notes WHERE notes MATCH 'glassnews'").get().n
    db.close()
    console.log(JSON.stringify([process.platform, process.arch, process.versions.electron, hits]))
  `
  const out = execFileSync(exe, ['-e', probe], {
    encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', APPIMAGE_EXTRACT_AND_RUN: '1' },
  })
  assert.deepEqual(JSON.parse(out), ['linux', 'x64', version, 1])
}

export async function verifyLinuxResources(root, pkg, entries, files) {
  assert.equal(process.platform, 'linux')
  const image = 'GlassNews-' + pkg.version + '-x86_64.AppImage'
  const deb = 'GlassNews-' + pkg.version + '-amd64.deb'
  const unpacked = join(root, 'linux-unpacked')
  const asar = join(unpacked, 'resources/app.asar')
  const packaged = JSON.parse(extractFile(asar, 'package.json'))
  assert.equal(packaged.version, pkg.version)
  assert.equal(packaged.desktopName, 'com.glassnews.app.desktop')
  for (const entry of [pkg.main, 'out/preload/index.cjs', 'out/renderer/index.html', 'LICENSE']) {
    assert.ok(entries.includes(entry), 'Missing in app.asar: ' + entry)
  }

  const control = execFileSync('dpkg-deb', ['--field', join(root, deb)], { encoding: 'utf8' }).split('\n')
  for (const line of ['Package: glassnews', 'Architecture: amd64', 'Version: ' + pkg.version]) {
    assert.ok(control.includes(line), 'Invalid DEB metadata: ' + line)
  }

  const recommends = control.find(line => line.startsWith('Recommends: '))?.slice('Recommends: '.length).split(/,\s*/)
  for (const name of ['libglib2.0-bin', 'notification-daemon']) {
    assert.ok(recommends?.includes(name), 'Missing DEB desktop recommendation: ' + name)
  }

  // Extract in private, disposable directories. No mounts, sudo, postinst or network.
  const temp = mkdtempSync(resolve(root, '.verify-linux-'))
  try {
    const appDir = join(temp, 'squashfs-root')
    const debDir = join(temp, 'deb')
    execFileSync(resolve(root, image), ['--appimage-extract'], { cwd: temp, stdio: ['ignore', 'ignore', 'inherit'] })
    execFileSync('dpkg-deb', ['--extract', join(root, deb), debDir])
    const installed = join(debDir, 'opt/GlassNews')
    checkDesktop(appDir, join(appDir, pkg.desktopName), 'AppRun')
    checkDesktop(debDir, join(debDir, 'usr/share/applications', pkg.desktopName), '/opt/GlassNews/glassnews')

    // electron-builder's stock AppRun can silently opt out of the sandbox.
    // Verify the actual image, not just the launcher staged in linux-unpacked.
    assert.deepEqual(readFileSync(join(appDir, 'AppRun')), readFileSync('build/linux/AppRun'))
    const appHash = await sha256(asar)
    const extraResourceHashes = new Map()
    for (const file of files) extraResourceHashes.set(file, await sha256(join(unpacked, 'resources', file)))
    for (const dir of [unpacked, appDir, installed]) {
      accessSync(join(dir, 'glassnews'), constants.X_OK)
      assert.ok(!existsSync(join(dir, 'resources/app-update.yml')), 'Unexpected Linux auto-update metadata')
      for (const [file, hash] of extraResourceHashes) {
        assert.equal(await sha256(join(dir, 'resources', file)), hash, 'Resource differs across formats: ' + file)
      }
      assert.equal(await sha256(join(dir, 'resources/app.asar')), appHash, 'app.asar differs across formats')
    }
    const electron = JSON.parse(readFileSync('node_modules/electron/package.json')).version
    for (const exe of [join(unpacked, 'glassnews'), resolve(root, image), join(installed, 'glassnews')]) {
      checkRuntime(exe, electron)
    }
    console.log('Linux x64: both package layouts, launchers, Electron', electron, 'and SQLite FTS5 verified; app.asar:', appHash)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }

  const hashes = { [image]: await sha256(join(root, image)), [deb]: await sha256(join(root, deb)) }
  const sums = Object.entries(hashes).map(([name, hash]) => hash + '  ' + name + '\n').join('')
  writeFileSync(join(root, 'SHA256SUMS-linux.txt'), sums)
  console.log(sums.trimEnd())
  return hashes
}
