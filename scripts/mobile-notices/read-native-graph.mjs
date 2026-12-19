// Mirrors AndroidX aabReport's app_bundle_dependencies_metadata.proto.
// Only provenance fields are interpreted. Unknown coordinate formats fail closed.
function parts(bytes) {
  let pos = 0
  function uint() {
    let result = 0
    for (let i = 0; i < 5 && pos < bytes.length; i++) {
      const b = bytes[pos++]
      result += (b & 127) * 2 ** (7 * i)
      if (b < 128) return result
    }
    throw new Error('Malformed dependency metadata varint')
  }
  const fields = new Map()
  while (pos < bytes.length) {
    const tag = uint(), wire = tag % 8, number = Math.floor(tag / 8)
    if (!number || wire !== 2) throw new Error('Unsupported dependency metadata field')
    const len = uint()
    if (len > bytes.length - pos) throw new Error('Truncated dependency metadata')
    const values = fields.get(number) || []
    values.push(bytes.subarray(pos, pos + len)); fields.set(number, values)
    pos += len
  }
  return fields
}

export function readMavenGraph(data) {
  const rows = (parts(data).get(1) || []).map(bytes => {
    const library = parts(bytes)
    const maven = library.get(1)?.[0]
    const digests = library.get(2)?.[0]
    if (!maven) throw new Error('Unsupported non-Maven artifact')
    const id = parts(maven)
    const text = n => id.get(n)?.[0]?.toString('utf8') || ''
    const [group, artifact, version] = [text(1), text(2), text(5)]
    const hash = digests && parts(digests).get(1)?.[0]
    if (![group, artifact, version].every(x => /^[a-zA-Z0-9._+-]+$/.test(x)) || (digests && hash?.length !== 32))
      throw new Error('Unrecognized artifact coordinate or checksum')
    return { coordinate: [group,artifact,version].join(':'), sha256: hash?.toString('hex') || '' }
  })
  if (!rows.length || new Set(rows.map(x => x.coordinate + ' ' + x.sha256)).size !== rows.length)
    throw new Error('Empty or duplicated AAB dependency inventory')
  return rows.sort((a,b) => a.coordinate < b.coordinate ? -1 : a.coordinate > b.coordinate ? 1 : a.sha256.localeCompare(b.sha256))
}
