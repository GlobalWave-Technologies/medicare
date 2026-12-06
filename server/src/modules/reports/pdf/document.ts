import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { TrueTypeFont } from './truetype.js'
import { decodePng } from './png.js'

// The report PDF writer: A4 pages in portrait or landscape, the OsagyefoCare masthead with the
// infirmary's logo, running headers and footers with page numbers, headings that never end a page
// alone, wrapping tables whose header repeats on every page, summary tiles and notices. Text uses
// embedded Noto Sans (subset to the letters used), falling back to DejaVu Sans for characters Noto
// lacks (arrows, ≤ and ≥), so names such as Ɛfua, Kɔfi or Ɖzidzɔ print exactly as recorded. Every
// text run carries a ToUnicode map, so the PDF can be searched and copied.
export type Rgb = readonly [number, number, number]
const shade = (value: string): Rgb => [1, 3, 5].map((at) => Math.round(parseInt(value.slice(at, at + 2), 16) / 2.55) / 100) as unknown as Rgb
export const palette = {
  ink: shade('#111827'), body: shade('#1f2937'), muted: shade('#4b5563'), faint: shade('#6b7280'), white: shade('#ffffff'),
  brand: shade('#c2410c'), brandDark: shade('#9a3412'), brandDeep: shade('#7c2d12'), brandSoft: shade('#fff1e6'), brandLine: shade('#fed7aa'),
  line: shade('#e5e7eb'), lineStrong: shade('#d1d5db'), zebra: shade('#f9fafb'), note: shade('#f1f5f9'), slate: shade('#475569'),
} as const
export type Style = 'regular' | 'bold'
export type Orientation = 'portrait' | 'landscape'
type FontKey = 'regular' | 'bold' | 'fallbackRegular' | 'fallbackBold'
const resourceName: Record<FontKey, string> = { regular: 'F1', bold: 'F2', fallbackRegular: 'F3', fallbackBold: 'F4' }
const SIZES: Record<Orientation, readonly [number, number]> = { portrait: [595.28, 841.89], landscape: [841.89, 595.28] }
export const MARGIN = 42
const FOOTER_TOP = 70
export const CONFIDENTIAL = 'CONFIDENTIAL — AUTHORIZED HOSPITAL STAFF ONLY'
export const CLINICAL_NOTICE = 'Contains confidential patient medical information. Handle in accordance with infirmary confidentiality and data protection policies.'
export type Confidentiality = 'aggregate' | 'confidential' | 'clinical'

// Fonts and the logo are read once per process.
const asset = (name: string) => readFileSync(new URL(`../../../../assets/${name}`, import.meta.url))
let loaded: { fonts: Record<FontKey, TrueTypeFont>; logo: ReturnType<typeof decodePng> } | undefined
function assets() {
  return loaded ??= {
    fonts: { regular: new TrueTypeFont(asset('fonts/NotoSans-Regular.ttf')), bold: new TrueTypeFont(asset('fonts/NotoSans-Bold.ttf')),
      fallbackRegular: new TrueTypeFont(asset('fonts/DejaVuSans.ttf')), fallbackBold: new TrueTypeFont(asset('fonts/DejaVuSans-Bold.ttf')) },
    logo: decodePng(asset('report-logo.png')),
  }
}

const n = (value: number) => (Math.round(value * 100) / 100).toString()
const rgb = (color: Rgb, stroke = false) => `${color.map(n).join(' ')} ${stroke ? 'RG' : 'rg'}`
type Run = { key: FontKey; glyphs: number[]; chars: string[]; hex?: string }
// Glyph codes as four hex digits, made once per glyph number.
const HEX: string[] = []
const hex4 = (glyph: number) => HEX[glyph] ??= glyph.toString(16).padStart(4, '0')
type Page = { width: number; height: number; ops: string[] }
export type Column = { title: string; width: number; align?: 'left' | 'right' }
export type Row = { cells: string[]; bold?: boolean; fill?: Rgb }
export type Tile = { label: string; value: string; detail?: string }

export interface DocumentOptions {
  title: string
  // Lines under the title: the period, when it was generated, filters.
  meta: string[]
  footer: string
  confidentiality: Confidentiality
  orientation?: Orientation
  created: Date
}

export class ReportDocument {
  private readonly pages: Page[] = []
  private readonly used: Record<FontKey, Map<number, string>> = { regular: new Map(), bold: new Map(), fallbackRegular: new Map(), fallbackBold: new Map() }
  // Each string is shaped once per document (fonts chosen, glyphs, width and codes) and reused for
  // measuring and drawing: long registers repeat the same values many times.
  private readonly shaped: Record<Style, Map<string, { runs: Run[]; units: number }>> = { regular: new Map(), bold: new Map() }
  private logoUsed = false
  y = 0

  constructor(private readonly options: DocumentOptions) {
    this.addPage(options.orientation ?? 'portrait', false)
    this.masthead()
  }

  // Drawing goes to the newest page, or to `target` while footers are added at the end.
  private target: Page | null = null
  private get page() { return this.target ?? this.pages.at(-1)! }
  get contentWidth() { return this.page.width - MARGIN * 2 }
  get left() { return MARGIN }
  private get bottom() { return FOOTER_TOP }

  // ---- text measurement and drawing -------------------------------------------------------------
  private shape(text: string, style: Style) {
    const { fonts } = assets(), primary: FontKey = style, fallback: FontKey = style === 'bold' ? 'fallbackBold' : 'fallbackRegular'
    const runs: Run[] = []
    for (const char of text) {
      const code = char.codePointAt(0)!
      let key: FontKey = primary, glyph = fonts[primary].glyphFor(code)
      if (!glyph && fonts[fallback].has(code)) { key = fallback; glyph = fonts[fallback].glyphFor(code) }
      // A character neither font has prints as the replacement mark, never as a misleading letter.
      if (!glyph) { glyph = fonts[primary].glyphFor(0xfffd); if (!glyph) { key = fallback; glyph = fonts[fallback].glyphFor(0xfffd) } }
      const last = runs.at(-1)
      if (last && last.key === key) { last.glyphs.push(glyph); last.chars.push(char) } else runs.push({ key, glyphs: [glyph], chars: [char] })
    }
    return runs
  }
  private layout(text: string, style: Style) {
    const cache = this.shaped[style]
    let entry = cache.get(text)
    if (!entry) {
      const { fonts } = assets(), runs = this.shape(text, style)
      let units = 0
      for (const run of runs) {
        const font = fonts[run.key], map = this.used[run.key], scale = 1000 / font.unitsPerEm
        let hex = ''
        for (let index = 0; index < run.glyphs.length; index++) {
          const glyph = run.glyphs[index]!
          units += font.advance(glyph) * scale; hex += hex4(glyph)
          if (!map.has(glyph)) map.set(glyph, run.chars[index]!)
        }
        run.hex = hex
      }
      entry = { runs, units }
      if (cache.size < 50000) cache.set(text, entry)
    }
    return entry
  }
  measure(text: string, size: number, style: Style = 'regular') {
    return this.layout(text, style).units * size / 1000
  }
  text(x: number, y: number, value: string, size: number, style: Style = 'regular', color: Rgb = palette.body) {
    if (!value) return
    let ops = `BT ${rgb(color)} ${n(x)} ${n(y)} Td`
    for (const run of this.layout(value, style).runs) ops += ` /${resourceName[run.key]} ${n(size)} Tf <${run.hex}> Tj`
    this.page.ops.push(`${ops} ET`)
  }
  textRight(right: number, y: number, value: string, size: number, style: Style = 'regular', color: Rgb = palette.body) {
    this.text(right - this.measure(value, size, style), y, value, size, style, color)
  }
  // Greedy wrapping that keeps line breaks; a word wider than the line breaks after hyphens first
  // and slashes (patient numbers, combined medicines), then between characters. Nothing is cut off.
  wrap(text: string, width: number, size: number, style: Style = 'regular') {
    const lines: string[] = [], space = this.measure(' ', size, style)
    for (const paragraph of text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n')) {
      let line = '', lineWidth = 0
      const push = (piece: string, pieceWidth: number, gap: boolean) => {
        const extra = line && gap ? space : 0
        if (line && lineWidth + extra + pieceWidth <= width) { line += (gap ? ' ' : '') + piece; lineWidth += extra + pieceWidth; return }
        if (line) lines.push(line)
        line = piece; lineWidth = pieceWidth
      }
      for (const word of paragraph.split(/ +/)) {
        if (!word) continue
        const wordWidth = this.measure(word, size, style)
        if (wordWidth <= width) { push(word, wordWidth, true); continue }
        let first = true
        for (const piece of word.split(/(?<=[-/])/)) {
          const pieceWidth = this.measure(piece, size, style)
          if (pieceWidth <= width) { push(piece, pieceWidth, first); first = false; continue }
          for (const char of piece) { push(char, this.measure(char, size, style), first); first = false }
        }
      }
      lines.push(line)
    }
    return lines
  }
  rect(x: number, y: number, width: number, height: number, color: Rgb) { this.page.ops.push(`${rgb(color)} ${n(x)} ${n(y)} ${n(width)} ${n(height)} re f`) }
  line(x1: number, y1: number, x2: number, y2: number, color: Rgb = palette.line, width = 0.6) {
    this.page.ops.push(`${rgb(color, true)} ${n(width)} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`)
  }
  private logo(x: number, y: number, height: number) {
    const { logo } = assets(), width = height * logo.width / logo.height
    this.logoUsed = true
    this.page.ops.push(`q ${n(width)} 0 0 ${n(height)} ${n(x)} ${n(y)} cm /Logo Do Q`)
    return width
  }

  // ---- pages ---------------------------------------------------------------------------------------
  private addPage(orientation: Orientation, running = true) {
    const [width, height] = SIZES[orientation]
    this.pages.push({ width, height, ops: [] })
    this.y = height - MARGIN
    if (running) this.runningHeader()
  }
  newPage(orientation?: Orientation) { this.addPage(orientation ?? (this.page.width > this.page.height ? 'landscape' : 'portrait')) }
  ensure(height: number) { if (this.y - height < this.bottom) { this.newPage(); return true } return false }
  space(points: number) { this.y -= points }

  // First page: logo, product and infirmary names, the confidentiality badge, title and details.
  private masthead() {
    const { title, meta, confidentiality } = this.options, top = this.y, right = this.page.width - MARGIN
    const logoWidth = this.logo(MARGIN, top - 50, 50)
    this.text(MARGIN + logoWidth + 12, top - 21, 'OsagyefoCare Infirmary Records', 13.5, 'bold', palette.ink)
    this.text(MARGIN + logoWidth + 12, top - 36, 'Kwame Nkrumah Hall Infirmary', 9.5, 'regular', palette.muted)
    const badge = confidentiality === 'aggregate' ? 'AGGREGATE DATA' : 'CONFIDENTIAL'
    const badgeWidth = this.measure(badge, 7.5, 'bold') + 16
    this.rect(right - badgeWidth, top - 31, badgeWidth, 17, confidentiality === 'aggregate' ? palette.slate : palette.brand)
    this.text(right - badgeWidth + 8, top - 25.5, badge, 7.5, 'bold', palette.white)
    this.y = top - 74
    for (const line of this.wrap(title, this.contentWidth, 19, 'bold')) { this.text(MARGIN, this.y, line, 19, 'bold', palette.ink); this.y -= 23 }
    this.y += 4
    for (const item of meta) for (const line of this.wrap(item, this.contentWidth, 9.5)) { this.text(MARGIN, this.y, line, 9.5, 'regular', palette.muted); this.y -= 13 }
    this.y -= 3
    this.line(MARGIN, this.y, right, this.y, palette.brand, 1.6)
    this.y -= 14
    this.notice()
  }
  // Every patient-identifiable report says so at the top; clinical reports add the handling notice.
  private notice() {
    const { confidentiality } = this.options
    const lines = confidentiality === 'aggregate'
      ? [{ text: 'Aggregate counts only. This report contains no patient names or numbers, clinical notes, diagnoses or medicines, and does not link any complaint to a person.', style: 'regular' as Style }]
      : [{ text: CONFIDENTIAL, style: 'bold' as Style }, ...(confidentiality === 'clinical' ? [{ text: CLINICAL_NOTICE, style: 'regular' as Style }] : [])]
    const wrapped = lines.flatMap((line) => this.wrap(line.text, this.contentWidth - 26, 9).map((text) => ({ text, style: line.style })))
    const height = wrapped.length * 12.5 + 12
    this.rect(MARGIN, this.y - height, this.contentWidth, height, confidentiality === 'aggregate' ? palette.note : palette.brandSoft)
    this.rect(MARGIN, this.y - height, 3, height, confidentiality === 'aggregate' ? palette.slate : palette.brand)
    wrapped.forEach((line, index) => this.text(MARGIN + 13, this.y - 16 - index * 12.5, line.text, 9, line.style,
      confidentiality === 'aggregate' ? palette.body : line.style === 'bold' ? palette.brandDeep : palette.body))
    this.y -= height + 16
  }
  private runningHeader() {
    const top = this.y, right = this.page.width - MARGIN
    this.text(MARGIN, top - 9, 'OsagyefoCare Infirmary Records', 8.5, 'bold', palette.brandDark)
    this.text(MARGIN + this.measure('OsagyefoCare Infirmary Records', 8.5, 'bold') + 8, top - 9, this.options.title, 8.5, 'regular', palette.muted)
    if (this.options.confidentiality !== 'aggregate') this.textRight(right, top - 9, 'CONFIDENTIAL', 8, 'bold', palette.brand)
    this.line(MARGIN, top - 16, right, top - 16, palette.lineStrong, 0.6)
    this.y = top - 32
  }
  private footers() {
    const total = this.pages.length
    this.pages.forEach((page, index) => {
      this.target = page
      const right = page.width - MARGIN, label = `Page ${index + 1} of ${total}`
      this.line(MARGIN, 52, right, 52, palette.lineStrong, 0.6)
      const footer = this.wrap(this.options.footer, page.width - MARGIN * 2 - this.measure(label, 8) - 20, 8)[0] ?? ''
      this.text(MARGIN, 40, footer, 8, 'regular', palette.faint)
      this.textRight(right, 40, label, 8, 'regular', palette.faint)
      if (this.options.confidentiality !== 'aggregate') this.text(MARGIN, 28, CONFIDENTIAL, 7.5, 'bold', palette.brand)
    })
    this.target = null
  }

  // ---- layout blocks -------------------------------------------------------------------------------
  // A heading never ends a page alone: `keep` is the room the content after it needs.
  heading(text: string, keep = 70) {
    this.ensure(30 + keep)
    this.y -= 6
    this.rect(MARGIN, this.y - 13, 3, 14, palette.brand)
    this.text(MARGIN + 10, this.y - 11, text, 13, 'bold', palette.ink)
    this.y -= 25
  }
  subheading(text: string, keep = 40) {
    this.ensure(20 + keep)
    this.text(MARGIN, this.y - 9, text, 10, 'bold', palette.brandDeep)
    this.y -= 16
  }
  paragraph(text: string, options: { size?: number; style?: Style; color?: Rgb; gap?: number; indent?: number } = {}) {
    const { size = 9.5, style = 'regular', color = palette.body, gap = 6, indent = 0 } = options, leading = size * 1.45
    for (const line of this.wrap(text, this.contentWidth - indent, size, style)) {
      this.ensure(leading)
      this.text(MARGIN + indent, this.y - size, line, size, style, color)
      this.y -= leading
    }
    this.y -= gap
  }
  tiles(items: Tile[]) {
    const perRow = Math.min(items.length, this.contentWidth > 600 ? 6 : 5), gap = 8, width = (this.contentWidth - gap * (perRow - 1)) / perRow
    for (let start = 0; start < items.length; start += perRow) {
      const row = items.slice(start, start + perRow)
      const details = row.map((tile) => tile.detail ? this.wrap(tile.detail, width - 16, 7.5) : [])
      const height = 50 + Math.max(0, ...details.map((lines) => lines.length)) * 9.5
      this.ensure(height + 8)
      row.forEach((tile, index) => {
        const x = MARGIN + index * (width + gap), top = this.y
        this.rect(x, top - height, width, height, palette.zebra)
        this.rect(x, top - 2.2, width, 2.2, palette.brand)
        this.text(x + 8, top - 21, tile.value, 17, 'bold', palette.ink)
        this.text(x + 8, top - 34, this.wrap(tile.label, width - 16, 8, 'bold')[0] ?? '', 8, 'bold', palette.muted)
        details[index]!.forEach((line, at) => this.text(x + 8, top - 46 - at * 9.5, line, 7.5, 'regular', palette.faint))
      })
      this.y -= height + 10
    }
  }
  // Labelled values in a grid (patient and admission details).
  keyValues(pairs: [string, string][], columns = 3) {
    const gap = 14, width = (this.contentWidth - gap * (columns - 1)) / columns
    for (let start = 0; start < pairs.length; start += columns) {
      const row = pairs.slice(start, start + columns), values = row.map(([, value]) => this.wrap(value || '—', width, 9.5))
      const height = 13 + Math.max(...values.map((lines) => lines.length)) * 13
      this.ensure(height + 4)
      row.forEach(([label], index) => {
        const x = MARGIN + index * (width + gap)
        this.text(x, this.y - 8, label.toUpperCase(), 7, 'bold', palette.faint)
        values[index]!.forEach((line, at) => this.text(x, this.y - 21 - at * 13, line, 9.5, 'regular', palette.ink))
      })
      this.y -= height + 6
    }
  }
  // A table with wrapped cells. The header repeats on every page; a row taller than the space left
  // continues on the next page line by line, so long values are never cut.
  table(columns: Column[], rows: Row[], options: { size?: number; continued?: string } = {}) {
    const size = options.size ?? 8.5, leading = size * 1.35, pad = 4.5
    const total = columns.reduce((sum, column) => sum + column.width, 0), scale = this.contentWidth / total
    const widths = columns.map((column) => column.width * scale)
    const header = () => {
      const titles = columns.map((column, index) => this.wrap(column.title, widths[index]! - pad * 2, size - 0.5, 'bold'))
      const height = Math.max(...titles.map((lines) => lines.length)) * leading + pad * 2
      this.rect(MARGIN, this.y - height, this.contentWidth, height, palette.brandSoft)
      let x = MARGIN
      titles.forEach((lines, index) => {
        lines.forEach((line, at) => {
          const y = this.y - pad - (size - 0.5) - at * leading
          if (columns[index]!.align === 'right') this.textRight(x + widths[index]! - pad, y, line, size - 0.5, 'bold', palette.brandDeep)
          else this.text(x + pad, y, line, size - 0.5, 'bold', palette.brandDeep)
        })
        x += widths[index]!
      })
      this.y -= height
      this.line(MARGIN, this.y, MARGIN + this.contentWidth, this.y, palette.brandLine, 0.8)
    }
    const continueOnNewPage = () => {
      this.newPage()
      if (options.continued) { this.text(MARGIN, this.y - 9, `${options.continued} (continued)`, 9.5, 'bold', palette.muted); this.y -= 18 }
      header()
    }
    if (this.y - this.bottom < leading * 3 + pad * 4) this.newPage()
    header()
    rows.forEach((row, rowIndex) => {
      const style: Style = row.bold ? 'bold' : 'regular'
      const lines = row.cells.map((value, index) => this.wrap(value, widths[index]! - pad * 2, size, style))
      const count = Math.max(1, ...lines.map((cell) => cell.length))
      let from = 0
      while (from < count) {
        const room = Math.floor((this.y - this.bottom - pad * 2) / leading)
        // Keep short rows whole; split only rows taller than a page.
        if (room < Math.min(count - from, 2) || (from === 0 && count <= 8 && room < count)) { continueOnNewPage(); continue }
        const take = Math.min(room, count - from), height = take * leading + pad * 2
        const fill = row.fill ?? (rowIndex % 2 ? palette.zebra : undefined)
        if (fill) this.rect(MARGIN, this.y - height, this.contentWidth, height, fill)
        let x = MARGIN
        lines.forEach((cell, index) => {
          cell.slice(from, from + take).forEach((line, at) => {
            const y = this.y - pad - size - at * leading + 1.5
            if (columns[index]!.align === 'right') this.textRight(x + widths[index]! - pad, y, line, size, style, palette.ink)
            else this.text(x + pad, y, line, size, style, palette.ink)
          })
          x += widths[index]!
        })
        this.y -= height
        this.line(MARGIN, this.y, MARGIN + this.contentWidth, this.y)
        from += take
        if (from < count) continueOnNewPage()
      }
    })
    this.y -= 10
  }
  // A bordered block (one clinical record's header).
  band(title: string, details: string) {
    const lines = this.wrap(details, this.contentWidth - 20, 8.5), height = 24 + lines.length * 11.5
    this.ensure(height + 60)
    this.rect(MARGIN, this.y - height, this.contentWidth, height, palette.brandSoft)
    this.rect(MARGIN, this.y - height, 3, height, palette.brand)
    this.text(MARGIN + 11, this.y - 15, title, 11, 'bold', palette.brandDeep)
    lines.forEach((line, index) => this.text(MARGIN + 11, this.y - 28 - index * 11.5, line, 8.5, 'regular', palette.body))
    this.y -= height + 10
  }
  rule() { this.ensure(10); this.line(MARGIN, this.y, MARGIN + this.contentWidth, this.y, palette.lineStrong, 0.6); this.y -= 12 }

  // Grouped bars with a whole-number scale and legend (the management report's trend).
  chart(series: { label: string; values: number[] }[], labels: string[]) {
    const height = 150, top = 26, total = top + height + 30, colors = [palette.brand, palette.slate]
    this.ensure(total + 10)
    const max = niceTop(Math.max(1, ...series.flatMap((item) => item.values))), base = this.y - top - height
    series.forEach((item, index) => {
      const x = MARGIN + index * 110
      this.rect(x, this.y - 12, 9, 9, colors[index]!); this.text(x + 14, this.y - 11, item.label, 9, 'regular', palette.muted)
    })
    for (const step of max === 1 ? [0, 1] : [0, 0.5, 1]) {
      const y = base + height * step, value = String(Math.round(max * step))
      this.line(MARGIN + 28, y, MARGIN + this.contentWidth, y, palette.line, 0.5)
      this.textRight(MARGIN + 22, y - 3, value, 8, 'regular', palette.muted)
    }
    const plotX = MARGIN + 32, plotWidth = this.contentWidth - 36, group = plotWidth / labels.length, bar = Math.min(14, group * 0.36)
    labels.forEach((_label, index) => {
      const x = plotX + index * group + (group - bar * series.length - 1) / 2
      series.forEach((item, at) => { const value = item.values[index]!; if (value) this.rect(x + at * (bar + 1), base, bar, height * value / max, colors[at]!) })
    })
    for (const index of [...new Set([0, Math.floor((labels.length - 1) / 2), labels.length - 1])]) {
      const text = labels[index]!, centre = plotX + index * group + group / 2
      const x = Math.min(Math.max(centre - this.measure(text, 8) / 2, plotX), MARGIN + this.contentWidth - this.measure(text, 8))
      this.text(x, base - 14, text, 8, 'regular', palette.muted)
    }
    this.y -= total
  }

  // ---- output --------------------------------------------------------------------------------------
  finish() {
    this.footers()
    return serialize(this.pages, this.fontObjects(), this.logoUsed ? assets().logo : null, this.options.title, this.options.created)
  }
  private fontObjects() {
    const { fonts } = assets()
    return (Object.keys(this.used) as FontKey[]).filter((key) => this.used[key].size).map((key) => {
      const font = fonts[key], glyphs = [...this.used[key].keys()].sort((a, b) => a - b)
      const tag = createHash('sha256').update(key).update(glyphs.join(',')).digest().subarray(0, 6).map((byte) => 65 + (byte % 26))
      return { resource: resourceName[key], name: `${Buffer.from(tag).toString('latin1')}+${font.postscriptName}`, font, glyphs, chars: this.used[key] }
    })
  }
}

function niceTop(max: number) {
  if (max <= 1) return 1
  const magnitude = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 4, 6, 8, 10].map((step) => step * magnitude).find((value) => value >= max) ?? max
}
// PDF text strings in the document information: UTF-16 with a byte-order mark, as hex.
const pdfString = (value: string) => `<FEFF${Buffer.from(value, 'utf16le').swap16().toString('hex').toUpperCase()}>`
const utf16 = (value: string) => Buffer.from(value, 'utf16le').swap16().toString('hex').toUpperCase()

type FontObject = ReturnType<ReportDocument['fontObjects']>[number]
function serialize(pages: Page[], fonts: FontObject[], logo: ReturnType<typeof decodePng> | null, title: string, created: Date) {
  const objects: Buffer[] = []
  const reserve = () => { objects.push(Buffer.alloc(0)); return objects.length }
  const set = (id: number, value: string | Buffer) => { objects[id - 1] = typeof value === 'string' ? Buffer.from(value, 'latin1') : value }
  const stream = (dictionary: string, data: Buffer, compress = true) => {
    // zlib's default level: nearly the size of level 9 at a fraction of the time for long reports.
    const body = compress ? deflateSync(data) : data
    return Buffer.concat([Buffer.from(`<< ${dictionary}${compress ? ' /Filter /FlateDecode' : ''} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream', 'latin1')])
  }
  const catalog = reserve(), pagesId = reserve(), resources = reserve(), info = reserve()
  const fontRefs: string[] = []
  for (const item of fonts) {
    const type0 = reserve(), cid = reserve(), descriptor = reserve(), file = reserve(), unicode = reserve()
    const { font } = item, scale = (value: number) => Math.round(value * 1000 / font.unitsPerEm)
    const subset = font.subset(item.glyphs).font
    set(file, stream(`/Length1 ${subset.length}`, subset))
    set(descriptor, `<< /Type /FontDescriptor /FontName /${item.name} /Flags 32 /FontBBox [${font.bbox.map(scale).join(' ')}] /ItalicAngle ${font.italicAngle} `
      + `/Ascent ${scale(font.ascent)} /Descent ${scale(font.descent)} /CapHeight ${scale(font.capHeight)} /StemV 80 /FontFile2 ${file} 0 R >>`)
    const widths = item.glyphs.map((glyph) => `${glyph} [${scale(font.advance(glyph))}]`).join(' ')
    set(cid, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${item.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> `
      + `/FontDescriptor ${descriptor} 0 R /CIDToGIDMap /Identity /DW 0 /W [${widths}] >>`)
    const entries = item.glyphs.map((glyph) => `<${glyph.toString(16).padStart(4, '0')}> <${utf16(item.chars.get(glyph)!)}>`)
    const chunks: string[] = []
    for (let at = 0; at < entries.length; at += 100) chunks.push(`${Math.min(100, entries.length - at)} beginbfchar\n${entries.slice(at, at + 100).join('\n')}\nendbfchar`)
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n`
      + `/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join('\n')}\nendcmap\n`
      + 'CMapName currentdict /CMap defineresource pop\nend\nend'
    set(unicode, stream('', Buffer.from(cmap, 'latin1')))
    set(type0, `<< /Type /Font /Subtype /Type0 /BaseFont /${item.name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${unicode} 0 R >>`)
    fontRefs.push(`/${item.resource} ${type0} 0 R`)
  }
  let xobject = ''
  if (logo) {
    const image = reserve(), mask = logo.alpha ? reserve() : 0
    if (logo.alpha) set(mask, stream(`/Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceGray /BitsPerComponent 8`, logo.alpha))
    set(image, stream(`/Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8${mask ? ` /SMask ${mask} 0 R` : ''}`, logo.rgb))
    xobject = ` /XObject << /Logo ${image} 0 R >>`
  }
  set(resources, `<< /Font << ${fontRefs.join(' ')} >>${xobject} >>`)
  const pageIds = pages.map((page) => {
    const id = reserve(), content = reserve()
    set(content, stream('', Buffer.from(page.ops.join('\n'), 'latin1')))
    set(id, `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources ${resources} 0 R /Contents ${content} 0 R >>`)
    return id
  })
  set(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (en-GB) /ViewerPreferences << /DisplayDocTitle true >> >>`)
  const stamp = created.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  set(info, `<< /Title ${pdfString(title)} /Producer (OsagyefoCare Infirmary Records) /Creator (OsagyefoCare Infirmary Records) /CreationDate (D:${stamp}Z) >>`)
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')], offsets: number[] = []
  let length = parts[0]!.length
  objects.forEach((body, index) => {
    offsets.push(length)
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')])
    parts.push(chunk); length += chunk.length
  })
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
    + `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${length}\n%%EOF\n`
  parts.push(Buffer.from(xref, 'latin1'))
  return Buffer.concat(parts)
}
