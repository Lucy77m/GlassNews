import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { noticeAssets } from './assets.mjs'
import { readMavenGraph } from './read-native-graph.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const materials = noticeAssets(root)
const approvedPslSource = 'https://raw.githubusercontent.com/publicsuffix/list/bf32ba1ae6228a185ebf297d636f1c6541149c45/public_suffix_list.dat'

// Data-only owner exception. These are the exact bytes shipped in the reviewed OkHttp Android AAR
// and reproduced independently from the immutable MPL source snapshot; no wildcard version or asset.
const approvedPsl = {
  path: 'assets/PublicSuffixDatabase.list',
  bytes: 132737,
  sha256: 'c75ab827afd7ffff59a51b14729c25dbfc3b45237eb40ccf02bec7b7d44304a4',
}
const approvedPslDocs = {
  'licenses/OkHttp-PublicSuffixList-NOTICE.txt':'362ad8b05fc7042f86ac08a5747452052fe422d35cd19a36a28da3f42efffa01',
  'licenses/PublicSuffixList-MPL-2.0.txt':'66a3107d5ad6a058aab753eaac2047ccb2ed0e39465dd0fe5844da3e300d5172',
}
const webPackages = [
  '@capacitor-community/sqlite', '@capacitor/app', '@capacitor/browser', '@capacitor/core',
  '@capacitor/filesystem', '@capacitor/haptics', '@capacitor/network', '@capacitor/share',
  '@capacitor/splash-screen', '@capacitor/status-bar', '@capacitor/synapse', '@mozilla/readability',
  '@noble/hashes', 'lucide-react', 'react', 'react-dom', 'scheduler',
]

function webPackageDir(name) {
  const parent = name === 'scheduler' ? 'react-dom' : name === '@capacitor/synapse' ? '@capacitor/filesystem' : null
  if (!parent) return resolve(root, 'node_modules', name)
  // Resolve from the declaring package, so the gate also works with pnpm's isolated linker.
  const req = createRequire(realpathSync(resolve(root, 'node_modules', parent, 'package.json')))
  let dir = dirname(req.resolve(name))
  while (dir !== dirname(dir)) {
    const manifest = resolve(dir, 'package.json')
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name === name) return dir
    dir = dirname(dir)
  }
  throw new Error('Cannot locate installed license for ' + name)
}

export function expectedWebGrants() {
  return webPackages.map(name => {
    const dir = webPackageDir(name)
    const m = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'))
    const licenseFile = ['@mozilla/readability','@capacitor/synapse'].includes(name) ? 'LICENSE.md' : 'LICENSE'
    return {name, version: m.version, identifier: m.license, text: readFileSync(resolve(dir, licenseFile), 'utf8').trim()}
  })
}

export function checkNativeGraph(bytes, reviewed) {
  const expected = reviewed.trim().split(/\r?\n/).filter(x => x && !x.startsWith('#')).map(line => {
    const columns = line.split(' | ')
    if (columns.length !== 3 || !columns[2]) throw new Error('Malformed reviewed native inventory')
    return columns[0] + ' ' + columns[1]
  })
  const actual = readMavenGraph(bytes).map(r => r.coordinate + ' ' + (r.sha256 || '-'))
  if (JSON.stringify(expected.sort()) !== JSON.stringify(actual.sort()))
    throw new Error('AAB Maven coordinates or binary digests changed; review notices before release')
  return actual.length
}

export function checkWebLicenseJson(bytes) {
  const records = JSON.parse(bytes.toString('utf8'))
  const expected = expectedWebGrants()
  if (!Array.isArray(records) || records.length !== expected.length)
    throw new Error('Bundled web inventory changed; review every package before release')
  for (const grant of expected) {
    const row = records.find(r => r.name === grant.name)
    if (!row || !['MIT', 'ISC', 'Apache-2.0', 'OFL-1.1'].includes(grant.identifier)
      || row.version !== grant.version || row.identifier !== grant.identifier || row.text !== grant.text)
      throw new Error('Missing, altered or unreviewed web grant: ' + grant.name)
  }
  return records.length
}

function readExpectedFiles() {
  const docs = Object.fromEntries([...materials].map(([name, bytes]) => [name, digest(bytes)]))
  for (const [name, hash] of Object.entries(approvedPslDocs))
    if (docs[name] !== hash) throw new Error('Publisher PSL notice/license changed: ' + name)
  if (!materials.get('licenses/THIRD_PARTY_NOTICES.md').includes(approvedPslSource))
    throw new Error('Offline notices must identify the exact public PSL source')
  const fonts = {}
  for (const [family, variants] of Object.entries({inter: ['400-normal','500-normal','600-normal','700-normal'],newsreader: ['500-italic','500-normal','600-normal','700-normal']}))
    for (const variant of variants) {
      const name = family + '-latin-' + variant
      fonts[name] = digest(readFileSync(resolve(root,'node_modules/@fontsource',family,'files',name+'.woff2')))
    }
  // Exact unstripped community 4.21.0 AAR JNI bytes and the matching W1 APK/AAB native members.
  const native = {
    'arm64-v8a':'26a256f3b14f1290c4a07a6949adfe927d14d3999fb67363f85f50e8749690a2',
    'armeabi-v7a':'d0c76742a0d781831d6d1e9a466a318bb81e878d4763e46bc957765e5387b552',
    x86:'1131cbc3f3dbe0aeffb556dccf1603aa82f0af8b97fa9d71366e1002dcef8cb3',
    x86_64:'a532a6b1b6d603a6abfae41bcba1c0a629e47719bb678777eccd3433dec57b30',
  }
  return {docs, fonts, native, psl: approvedPsl}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const action = process.argv[2]
  if (action === 'expected') console.log(JSON.stringify(readExpectedFiles()))
  else if (action === 'native') console.log(checkNativeGraph(readFileSync(0), materials.get('licenses/Android-Maven-Inventory.txt').toString('utf8')))
  else if (action === 'web') console.log(checkWebLicenseJson(readFileSync(0)))
  else throw new Error('Specify expected, native, or web')
}
