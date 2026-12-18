#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const sha = (value) => createHash('sha256').update(value).digest('hex')
const required = ['items.json', 'pairs.json', 'manifest.json']
const sides = ['dev', 'holdout']
const titleKey = (title) => String(title ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
function urlKey(raw) {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return ''
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^(?:fbclid|gclid|spm|ref)$/i.test(key)) url.searchParams.delete(key)
    }
    url.searchParams.sort()
    return url.hostname.toLowerCase().replace(/^www\./, '') + (url.pathname.replace(/\/+$/, '') || '/') + url.search
  } catch { return '' }
}

function requireThat(condition, reason) {
  if (!condition) throw new Error(reason)
}

export function checkR25XlingualOverlap(root = process.cwd()) {
  const dir = join(root, 'tests/fixtures/r25-xlingual')
  const rawSums = readFileSync(join(dir, 'SHA256SUMS'))
  const sums = new Map()
  for (const line of rawSums.toString('utf8').trim().split(/\r?\n/)) {
    const m = line.match(/^([a-f0-9]{64}) {2}(\S+)$/)
    requireThat(m && required.includes(m[2]) && !sums.has(m[2]), 'Malformed or duplicate SHA256SUMS entry')
    sums.set(m[2], m[1])
  }
  requireThat(sums.size === required.length, 'Missing locked R25 fixture hashes')
  const [items, pairs, manifest] = required.map((name) => {
    const raw = readFileSync(join(dir, name))
    requireThat(sha(raw) === sums.get(name), 'SHA-256 changed: ' + name)
    return JSON.parse(raw.toString('utf8'))
  })
  requireThat(Array.isArray(items) && pairs && sides.every(side => Array.isArray(pairs[side])),
    'Invalid R25 fixture shape')
  requireThat(manifest.format === 'r25-xlingual-v1' && manifest.articles === items.length, 'Manifest article count mismatch')

  const frozen = ['r17-corpus', 'r24-xlingual'].map(name => {
    const rows = JSON.parse(readFileSync(join(root, 'tests/fixtures', name, 'items.json'), 'utf8'))
    return { name, titles: new Set(rows.map(row => titleKey(row.title))), urls: new Set(rows.map(row => urlKey(row.url))) }
  })
  const byId = new Map()
  for (const row of items) {
    const title = titleKey(row.title)
    const url = urlKey(row.url)
    requireThat(typeof row.id === 'string' && row.id.length > 0 && !byId.has(row.id), 'Missing or duplicate article ID')
    requireThat(title && url && ['en', 'zh'].includes(row.lang) && row.publisher && row.event && row.domain &&
      typeof row.excerpt === 'string' && (!row.publishedAt || Number.isFinite(Date.parse(row.publishedAt))),
      'Invalid article metadata: ' + row.id)
    for (const set of frozen) {
      requireThat(!set.titles.has(title), 'R25 title overlaps ' + set.name + ': ' + row.id)
      requireThat(!set.urls.has(url), 'R25 URL overlaps ' + set.name + ': ' + row.id)
    }
    byId.set(row.id, { ...row, titleKey: title, urlKey: url })
  }

  const assigned = new Map()
  const used = new Set()
  const ids = new Set()
  const compared = new Set()
  const counts = {}
  for (const side of sides) {
    let positive = 0
    requireThat(pairs[side].length >= 150, side + ' must contain at least 150 pairs')
    for (const pair of pairs[side]) {
      const a = byId.get(pair.itemA)
      const b = byId.get(pair.itemB)
      requireThat(a?.lang === 'en' && b?.lang === 'zh', 'Pair must reference an English and Chinese article: ' + pair.id)
      const pairKey = pair.itemA + '\0' + pair.itemB
      requireThat(pair.id && !ids.has(pair.id) && !compared.has(pairKey), 'Missing or duplicate pair: ' + pair.id)
      ids.add(pair.id)
      compared.add(pairKey)
      requireThat(['same-event', 'different-event'].includes(pair.label) && typeof pair.rationale === 'string' &&
        pair.rationale.trim() !== '' && (a.event === b.event) === (pair.label === 'same-event'),
        'Invalid or inconsistent independent event annotation: ' + pair.id)
      if (pair.label === 'same-event') positive++
      for (const item of [a, b]) {
        used.add(item.id)
        // Every pair endpoint is assigned as a unit. Common article signatures and
        // event keys propagate the same assignment along any connected path.
        for (const [kind, key] of [['id', item.id], ['url', item.urlKey], ['title', item.titleKey], ['event', item.event]]) {
          const fingerprint = kind + ':' + key
          requireThat(!assigned.has(fingerprint) || assigned.get(fingerprint) === side,
            'Cross-split ' + kind + ' leak at ' + item.id)
          assigned.set(fingerprint, side)
        }
      }
    }
    const total = pairs[side].length
    counts[side] = { total, positive, negative: total - positive }
    const declared = manifest.pairs?.[side]
    requireThat(Object.entries(counts[side]).every(([key, value]) => declared?.[key] === value),
      'Manifest pair totals mismatch: ' + side)
    requireThat(positive > 0 && positive < total, side + ' needs both labels')
  }
  const positive = counts.dev.positive + counts.holdout.positive
  const negative = counts.dev.negative + counts.holdout.negative
  requireThat(positive >= 120 && positive <= 180 && negative >= 120 && negative <= 180 &&
    positive === manifest.pairs.positive && negative === manifest.pairs.negative, 'Class counts outside the 120–180 target')
  requireThat(used.size === items.length && new Set(items.map(item => item.event)).size === manifest.events,
    'Unreferenced fixture articles or inconsistent event count')
  const sampled = readFileSync(join(root, 'docs/design/r25/xlingual-spotcheck-30.md'), 'utf8')
  const sampleSections = [...sampled.matchAll(/^## (dev|holdout)\s*$/gm)]
  requireThat(sampleSections.length === 2 && sampleSections.every((match, i) => sides[i] === match[1]), 'Spotcheck must include both splits')
  for (const [i, section] of sampleSections.entries()) {
    const chunk = sampled.slice(section.index, sampleSections[i + 1]?.index)
    const actual = [...chunk.matchAll(/^### (.+?) · (?:same-event|different-event)\s*$/gm)].map(match => match[1])
    const ordered = [...pairs[section[1]]].sort((a, b) => sha(a.id).localeCompare(sha(b.id))).slice(0, 15).map(pair => pair.id)
    requireThat(actual.join('\n') === ordered.join('\n'), 'Spotcheck is not the required deterministic 15+15 selection')
  }
  return { articles: items.length, domains: Object.keys(manifest.domains ?? {}).length, counts, sha256: sha(rawSums) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkR25XlingualOverlap()
    console.log('[r25-xlingual] PASS: R25 vs frozen R17, R25 vs R24, dev vs holdout each zero overlaps')
    console.log(JSON.stringify(result))
  } catch (error) {
    console.error('[r25-xlingual] FAIL: ' + error.message)
    process.exitCode = 1
  }
}
