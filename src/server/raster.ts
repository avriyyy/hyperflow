import sharp from 'sharp'
import { Issue } from './store'
export async function raster(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024)
    throw new Issue('Choose an image under 10 MB.')
  try {
    const image = sharp(bytes, { limitInputPixels: 16000000 })
    const { format, pages } = await image.metadata()
    if (!['png', 'jpeg', 'webp'].includes(format) || Number(pages) > 1)
      throw Error()
    const png = await image.rotate().png().toBuffer()
    if (png.length > 16000000) throw Error()
    return png
  } catch {
    throw new Issue('Use a valid still PNG, JPEG or WebP under 16 megapixels.')
  }
}
