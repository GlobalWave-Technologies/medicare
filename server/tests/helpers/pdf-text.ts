import { inflateSync } from 'node:zlib'

// Reads the text of a report PDF the way a viewer's search does: it decompresses each page's content,
// maps every glyph back to its character through the font's ToUnicode table, and returns each text
// run (one BT … ET block) per page. Written for the PDFs this server produces.
export function pdfObjects(pdf: Buffer) {
  const text = pdf.toString('latin1'), objects = new Map<number, { dictionary: string; stream: Buffer | null }>()
  for (const match of text.matchAll(/(\d+) 0 obj\n/g)) {
    const start = match.index! + match[0].length, end = text.indexOf('\nendobj', start)
    const body = text.slice(start, end), streamAt = body.indexOf('stream\n')
    if (streamAt < 0) { objects.set(Number(match[1]), { dictionary: body, stream: null }); continue }
    const dictionary = body.slice(0, streamAt), length = Number(/\/Length (\d+)/.exec(dictionary)![1])
    const raw = pdf.subarray(start + streamAt + 7, start + streamAt + 7 + length)
    objects.set(Number(match[1]), { dictionary, stream: dictionary.includes('/FlateDecode') ? inflateSync(raw) : raw })
  }
  return objects
}
export function pdfPages(pdf: Buffer) {
  const objects = pdfObjects(pdf), resources = [...objects.values()].find((o) => /^<< \/Font <</.test(o.dictionary))!
  const fonts = new Map<string, Map<number, string>>()
  for (const [, name, id] of resources.dictionary.matchAll(/\/(F\d) (\d+) 0 R/g)) {
    const unicode = Number(/\/ToUnicode (\d+) 0 R/.exec(objects.get(Number(id))!.dictionary)![1])
    const map = new Map<number, string>()
    for (const [, glyph, chars] of objects.get(unicode)!.stream!.toString('latin1').matchAll(/<([0-9A-F]{4})> <([0-9A-F]+)>/gi)) {
      map.set(parseInt(glyph!, 16), Buffer.from(chars!, 'hex').swap16().toString('utf16le'))
    }
    fonts.set(name!, map)
  }
  const kids = /\/Kids \[([^\]]*)\]/.exec([...objects.values()].find((o) => o.dictionary.includes('/Type /Pages'))!.dictionary)![1]!
  return [...kids.matchAll(/(\d+) 0 R/g)].map(([, id]) => {
    const page = objects.get(Number(id))!.dictionary, content = objects.get(Number(/\/Contents (\d+) 0 R/.exec(page)![1]))!.stream!.toString('latin1')
    const size = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(page)!
    const items = [...content.matchAll(/BT (.*?) ET/g)].map(([, block]) => {
      let font = '', value = '', fontSize = 0
      const used = new Set<string>()
      for (const [, name, points, hex] of block!.matchAll(/\/(F\d) ([\d.]+) Tf|<([0-9a-f]+)> Tj/g)) {
        if (name) { font = name; fontSize = Number(points) }
        else { used.add(font); for (let at = 0; at < hex!.length; at += 4) value += fonts.get(font)!.get(parseInt(hex!.slice(at, at + 4), 16)) ?? '�' }
      }
      return { text: value, size: fontSize, fonts: [...used] }
    })
    const runs = items.map((item) => item.text)
    return { width: Number(size[1]), height: Number(size[2]), items, runs, text: runs.join('\n'), content }
  })
}
export const pdfText = (pdf: Buffer) => pdfPages(pdf).map((page) => page.text).join('\n')
