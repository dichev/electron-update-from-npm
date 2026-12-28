// Icon files from a nativeImage, with PNG entries
export const pngAt = (image, size) => image.resize({ width: size, height: size, quality: 'best' }).toPNG()

// ICONDIR (reserved, type 1, count) + an ICONDIRENTRY per image (width and height with 0 = 256, planes 1, 32 bpp, byte length, offset),
// then the PNGs
export function toIco(images) {
  const pngs = Object.values(images)
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let offset = head.length
  Object.entries(images).forEach(([size, png], i) => {
    const entry = 6 + 16 * i
    head[entry] = head[entry + 1] = size % 256
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(png.length, entry + 8)
    head.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...pngs])
}

// 'icns' + total length, then per image its type + length (both big-endian, lengths including the 8-byte headers)
export function toIcns(images) {
  const block = (type, data) => {
    const head = Buffer.alloc(8)
    head.write(type)
    head.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([head, data])
  }
  return block('icns', Buffer.concat(Object.entries(images).map(([type, png]) => block(type, png))))
}
