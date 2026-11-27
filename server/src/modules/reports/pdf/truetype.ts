// A small TrueType reader for embedding fonts in report PDFs: character-to-glyph lookup, advance
// widths and the metrics a PDF font descriptor needs, plus subsetting. A subset keeps every glyph
// index (so glyph numbers in the PDF need no remapping) but empties the outlines of glyphs that are
// not used, which makes an embedded font a few kilobytes instead of half a megabyte.
type Table = { offset: number; length: number }

export class TrueTypeFont {
  readonly unitsPerEm: number
  readonly ascent: number
  readonly descent: number
  readonly capHeight: number
  readonly bbox: readonly [number, number, number, number]
  readonly italicAngle: number
  readonly postscriptName: string
  readonly numGlyphs: number
  private readonly tables = new Map<string, Table>()
  private readonly advances: Uint16Array
  private readonly cmap = new Map<number, number>()
  private readonly loca: Uint32Array

  constructor(private readonly data: Buffer) {
    const count = data.readUInt16BE(4)
    for (let index = 0; index < count; index++) {
      const at = 12 + index * 16
      this.tables.set(data.toString('latin1', at, at + 4), { offset: data.readUInt32BE(at + 8), length: data.readUInt32BE(at + 12) })
    }
    const head = this.table('head'), hhea = this.table('hhea'), maxp = this.table('maxp')
    this.unitsPerEm = data.readUInt16BE(head.offset + 18)
    this.bbox = [data.readInt16BE(head.offset + 36), data.readInt16BE(head.offset + 38), data.readInt16BE(head.offset + 40), data.readInt16BE(head.offset + 42)]
    const longLoca = data.readInt16BE(head.offset + 50) === 1
    this.ascent = data.readInt16BE(hhea.offset + 4)
    this.descent = data.readInt16BE(hhea.offset + 6)
    const metrics = data.readUInt16BE(hhea.offset + 34)
    this.numGlyphs = data.readUInt16BE(maxp.offset + 4)
    const os2 = this.tables.get('OS/2')
    this.capHeight = os2 && data.readUInt16BE(os2.offset) >= 2 ? data.readInt16BE(os2.offset + 88) : Math.round(this.ascent * 0.7)
    const post = this.tables.get('post')
    this.italicAngle = post ? data.readInt32BE(post.offset + 4) / 65536 : 0
    // Advance widths: the last full metric repeats for the remaining glyphs.
    const hmtx = this.table('hmtx')
    this.advances = new Uint16Array(this.numGlyphs)
    for (let glyph = 0; glyph < this.numGlyphs; glyph++) {
      this.advances[glyph] = data.readUInt16BE(hmtx.offset + Math.min(glyph, metrics - 1) * 4)
    }
    const loca = this.table('loca')
    this.loca = new Uint32Array(this.numGlyphs + 1)
    for (let glyph = 0; glyph <= this.numGlyphs; glyph++) {
      this.loca[glyph] = longLoca ? data.readUInt32BE(loca.offset + glyph * 4) : data.readUInt16BE(loca.offset + glyph * 2) * 2
    }
    this.readCmap()
    this.postscriptName = this.readPostscriptName()
  }

  private table(tag: string) {
    const table = this.tables.get(tag)
    if (!table) throw new Error(`Font table ${tag} is missing`)
    return table
  }

  // Prefers the full Unicode subtable (format 12), then the Basic Multilingual Plane one (format 4).
  private readCmap() {
    const { data } = this, cmap = this.table('cmap'), count = data.readUInt16BE(cmap.offset + 2)
    const subtables: { platform: number; encoding: number; offset: number; format: number }[] = []
    for (let index = 0; index < count; index++) {
      const at = cmap.offset + 4 + index * 8, offset = cmap.offset + data.readUInt32BE(at + 4)
      subtables.push({ platform: data.readUInt16BE(at), encoding: data.readUInt16BE(at + 2), offset, format: data.readUInt16BE(offset) })
    }
    const chosen = subtables.find((s) => s.format === 12 && (s.platform === 3 || s.platform === 0))
      ?? subtables.find((s) => s.format === 4 && s.platform === 3 && s.encoding === 1) ?? subtables.find((s) => s.format === 4)
    if (!chosen) throw new Error('Font has no usable character map')
    const at = chosen.offset
    if (chosen.format === 12) {
      const groups = data.readUInt32BE(at + 12)
      for (let index = 0; index < groups; index++) {
        const g = at + 16 + index * 12, start = data.readUInt32BE(g), end = data.readUInt32BE(g + 4), glyph = data.readUInt32BE(g + 8)
        for (let code = start; code <= end; code++) this.cmap.set(code, glyph + code - start)
      }
      return
    }
    const segments = data.readUInt16BE(at + 6) / 2
    const ends = at + 14, starts = ends + segments * 2 + 2, deltas = starts + segments * 2, ranges = deltas + segments * 2
    for (let index = 0; index < segments; index++) {
      const end = data.readUInt16BE(ends + index * 2), start = data.readUInt16BE(starts + index * 2)
      const delta = data.readInt16BE(deltas + index * 2), rangeOffset = data.readUInt16BE(ranges + index * 2)
      for (let code = start; code <= end && code !== 0xffff; code++) {
        let glyph: number
        if (rangeOffset === 0) glyph = (code + delta) & 0xffff
        else {
          glyph = data.readUInt16BE(ranges + index * 2 + rangeOffset + (code - start) * 2)
          if (glyph) glyph = (glyph + delta) & 0xffff
        }
        if (glyph) this.cmap.set(code, glyph)
      }
    }
  }

  private readPostscriptName() {
    const name = this.tables.get('name')
    if (!name) return 'Font'
    const { data } = this, count = data.readUInt16BE(name.offset + 2), strings = name.offset + data.readUInt16BE(name.offset + 4)
    for (let index = 0; index < count; index++) {
      const at = name.offset + 6 + index * 12
      if (data.readUInt16BE(at + 6) !== 6) continue
      const platform = data.readUInt16BE(at), length = data.readUInt16BE(at + 8), offset = strings + data.readUInt16BE(at + 10)
      const raw = data.subarray(offset, offset + length)
      const text = platform === 3 || platform === 0 ? Buffer.from(raw).swap16().toString('utf16le') : raw.toString('latin1')
      const clean = text.replace(/[^A-Za-z0-9-]/g, '')
      if (clean) return clean
    }
    return 'Font'
  }

  glyphFor(codePoint: number) { return this.cmap.get(codePoint) ?? 0 }
  has(codePoint: number) { return this.cmap.has(codePoint) }
  advance(glyph: number) { return this.advances[glyph] ?? 0 }

  // The glyphs a composite glyph is built from must be kept with it.
  private components(glyph: number) {
    const { data } = this, glyf = this.table('glyf')
    const start = glyf.offset + this.loca[glyph]!, end = glyf.offset + this.loca[glyph + 1]!
    if (end - start < 10 || data.readInt16BE(start) >= 0) return []
    const result: number[] = []
    let at = start + 10, flags: number
    do {
      flags = data.readUInt16BE(at); result.push(data.readUInt16BE(at + 2)); at += 4
      at += flags & 0x0001 ? 4 : 2
      if (flags & 0x0008) at += 2
      else if (flags & 0x0040) at += 4
      else if (flags & 0x0080) at += 8
    } while (flags & 0x0020)
    return result
  }

  subset(used: Iterable<number>) {
    const keep = new Set<number>([0]), queue = [...used]
    while (queue.length) {
      const glyph = queue.pop()!
      if (glyph < 0 || glyph >= this.numGlyphs || keep.has(glyph)) continue
      keep.add(glyph); queue.push(...this.components(glyph))
    }
    const { data } = this, glyf = this.table('glyf')
    const parts: Buffer[] = [], loca = Buffer.alloc((this.numGlyphs + 1) * 4)
    let offset = 0
    for (let glyph = 0; glyph < this.numGlyphs; glyph++) {
      loca.writeUInt32BE(offset, glyph * 4)
      if (!keep.has(glyph)) continue
      const bytes = data.subarray(glyf.offset + this.loca[glyph]!, glyf.offset + this.loca[glyph + 1]!)
      const padded = Buffer.alloc((bytes.length + 3) & ~3); bytes.copy(padded)
      parts.push(padded); offset += padded.length
    }
    loca.writeUInt32BE(offset, this.numGlyphs * 4)
    const head = Buffer.from(this.slice('head'))
    head.writeUInt32BE(0, 8) // checkSumAdjustment, set below
    head.writeInt16BE(1, 50) // long loca offsets
    const tables = new Map<string, Buffer>([['glyf', Buffer.concat(parts)], ['head', head], ['hhea', this.slice('hhea')], ['hmtx', this.slice('hmtx')],
      ['loca', loca], ['maxp', this.slice('maxp')]])
    for (const tag of ['cvt ', 'fpgm', 'prep']) if (this.tables.has(tag)) tables.set(tag, this.slice(tag))
    const font = assemble(tables)
    font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, headOffset(font) + 8)
    return { font, glyphs: keep.size }
  }

  private slice(tag: string) {
    const table = this.table(tag)
    return this.data.subarray(table.offset, table.offset + table.length)
  }
}

function checksum(bytes: Buffer) {
  let sum = 0
  const padded = bytes.length % 4 ? Buffer.concat([bytes, Buffer.alloc(4 - (bytes.length % 4))]) : bytes
  for (let at = 0; at < padded.length; at += 4) sum = (sum + padded.readUInt32BE(at)) >>> 0
  return sum
}
function assemble(tables: Map<string, Buffer>) {
  const tags = [...tables.keys()].sort(), count = tags.length
  const power = 2 ** Math.floor(Math.log2(count))
  const header = Buffer.alloc(12 + count * 16)
  header.writeUInt32BE(0x00010000, 0); header.writeUInt16BE(count, 4)
  header.writeUInt16BE(power * 16, 6); header.writeUInt16BE(Math.log2(power), 8); header.writeUInt16BE(count * 16 - power * 16, 10)
  const bodies: Buffer[] = []
  let offset = header.length
  tags.forEach((tag, index) => {
    const body = tables.get(tag)!, at = 12 + index * 16
    header.write(tag, at, 4, 'latin1'); header.writeUInt32BE(checksum(body), at + 4)
    header.writeUInt32BE(offset, at + 8); header.writeUInt32BE(body.length, at + 12)
    const padded = Buffer.alloc((body.length + 3) & ~3); body.copy(padded)
    bodies.push(padded); offset += padded.length
  })
  return Buffer.concat([header, ...bodies])
}
function headOffset(font: Buffer) {
  const count = font.readUInt16BE(4)
  for (let index = 0; index < count; index++) {
    if (font.toString('latin1', 12 + index * 16, 16 + index * 16) === 'head') return font.readUInt32BE(12 + index * 16 + 8)
  }
  throw new Error('Subset font has no head table')
}
