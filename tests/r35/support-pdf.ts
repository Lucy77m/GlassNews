/** 生成最小 PDF：默认用未嵌入 ToUnicode 的中文字体与预定义编码，正文为十六进制码串。 */
export function buildCidPdf(pages: string[][], encoding: string, info = ''): Buffer {
  const objects = ['', '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', '',
    `3 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /SimSun /Encoding /${encoding} /DescendantFonts [4 0 R] >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /CIDFontType0 /BaseFont /SimSun /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 5 0 R /DW 1000 >>\nendobj\n',
    '5 0 obj\n<< /Type /FontDescriptor /FontName /SimSun /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>\nendobj\n',
    `6 0 obj\n<< ${info} >>\nendobj\n`]
  const kids: number[] = []
  let next = 7
  for (const lines of pages) {
    const page = next++
    const content = next++
    kids.push(page)
    const ops = lines.map((hex, i) => `BT /F1 12 Tf 72 ${760 - i * 16} Td <${hex}> Tj ET`).join('\n')
    objects[page] = `${page} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>\nendobj\n`
    objects[content] = `${content} 0 obj\n<< /Length ${ops.length} >>\nstream\n${ops}\nendstream\nendobj\n`
  }
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>\nendobj\n`
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  for (let i = 1; i < next; i += 1) { offsets.push(body.length); body += objects[i] }
  const xref = body.length
  body += `xref\n0 ${next}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${next} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

export const ucs2Hex = (text: string) => [...text].map((char) => char.codePointAt(0)!.toString(16).padStart(4, '0')).join('')
