import { inflateSync } from 'node:zlib'

// Decodes an 8-bit, non-interlaced RGB or RGBA PNG (the report logo) into separate colour and
// transparency planes, which is how a PDF image and its soft mask are stored.
export function decodePng(file: Buffer) {
  if (file.readUInt32BE(0) !== 0x89504e47) throw new Error('Not a PNG image')
  let at = 8, width = 0, height = 0, colorType = 0
  const data: Buffer[] = []
  while (at < file.length) {
    const length = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), body = file.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); colorType = body[9]!
      if (body[8] !== 8 || body[12] !== 0 || (colorType !== 2 && colorType !== 6)) throw new Error('Unsupported PNG format')
    } else if (type === 'IDAT') data.push(body)
    else if (type === 'IEND') break
    at += 12 + length
  }
  const channels = colorType === 6 ? 4 : 3, stride = width * channels
  const raw = inflateSync(Buffer.concat(data)), pixels = Buffer.alloc(stride * height)
  for (let row = 0; row < height; row++) {
    const filter = raw[row * (stride + 1)]!, source = row * (stride + 1) + 1, target = row * stride
    for (let x = 0; x < stride; x++) {
      const value = raw[source + x]!, left = x >= channels ? pixels[target + x - channels]! : 0
      const up = row ? pixels[target - stride + x]! : 0, upLeft = row && x >= channels ? pixels[target - stride + x - channels]! : 0
      let predicted = 0
      if (filter === 1) predicted = left
      else if (filter === 2) predicted = up
      else if (filter === 3) predicted = (left + up) >> 1
      else if (filter === 4) {
        const estimate = left + up - upLeft, a = Math.abs(estimate - left), b = Math.abs(estimate - up), c = Math.abs(estimate - upLeft)
        predicted = a <= b && a <= c ? left : b <= c ? up : upLeft
      } else if (filter !== 0) throw new Error('Unsupported PNG filter')
      pixels[target + x] = (value + predicted) & 0xff
    }
  }
  const rgb = Buffer.alloc(width * height * 3), alpha = channels === 4 ? Buffer.alloc(width * height) : null
  for (let pixel = 0; pixel < width * height; pixel++) {
    pixels.copy(rgb, pixel * 3, pixel * channels, pixel * channels + 3)
    if (alpha) alpha[pixel] = pixels[pixel * 4 + 3]!
  }
  return { width, height, rgb, alpha }
}
