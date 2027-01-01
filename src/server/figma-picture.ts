import sharp from 'sharp'
import { z } from 'zod'

const side = z.number().min(1).max(20000)
const number = z.number().min(-10000).max(10000)
export const pictures = z
  .array(
    z.object({
      id: z.string().uuid(),
      title: z.string().trim().min(1).max(100),
      url: z.string().max(4000).default(''),
      // Pictures of pasted code come from the browser that pasted it.
      bytes: z.string().max(12000000).optional(),
      w: side,
      h: side,
      mode: z.enum(['fill', 'fit', 'tile', 'crop']),
      matrix: z
        .object({
          m00: number,
          m01: number,
          m02: number,
          m10: number,
          m11: number,
          m12: number,
        })
        .optional(),
      scale: z.number().min(0.001).max(1000),
      turn: z.number().min(-360).max(360),
      radii: z.array(z.number().min(0).max(1500)).length(4),
      ellipse: z.boolean(),
    }),
  )
  .max(200)
type Picture = z.infer<typeof pictures>[number]

// The address comes from a clipboard, so only Figma's own file store counts.
export function allowed(address: string) {
  try {
    const url = new URL(address)
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(blobs|s3-alpha-sig|s3-alpha)\.figma\.com$/.test(url.hostname)
    )
  } catch {
    return false
  }
}
const largest = 20 * 1024 * 1024
async function download(address: string) {
  if (!allowed(address)) throw Error('Address not allowed')
  const response = await fetch(address, {
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok || !response.body) throw Error('Picture unavailable')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > largest) throw Error('Picture too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
const clear = { r: 0, g: 0, b: 0, alpha: 0 }

// Cuts a picture to the box, crop and corners it had in Figma.
export async function shape(bytes: Uint8Array, p: Omit<Picture, 'id' | 'title' | 'url' | 'bytes'>) {
  const options = { limitInputPixels: 60000000 }
  const meta = await sharp(bytes, options).metadata()
  if (!['png', 'jpeg', 'webp', 'gif'].includes(meta.format)) throw Error('Format')
  let source = await sharp(bytes, options).rotate().ensureAlpha().png({ compressionLevel: 1 }).toBuffer()
  const turn = ((Math.round(p.turn / 90) % 4) + 4) % 4
  if (turn) source = await sharp(source, options).rotate(turn * 90).toBuffer()
  const { width: iw = 1, height: ih = 1 } = await sharp(source, options).metadata()
  const m = p.matrix
  const seen =
    p.mode === 'crop' && m
      ? { w: Math.hypot(m.m00, m.m10) * iw, h: Math.hypot(m.m01, m.m11) * ih }
      : { w: iw, h: ih }
  // Keep the detail of the file, up to three pixels for each one on the page.
  const detail =
    p.mode === 'tile'
      ? 1 / p.scale
      : p.mode === 'fit'
        ? Math.max(seen.w / p.w, seen.h / p.h)
        : Math.min(seen.w / p.w, seen.h / p.h)
  const k = Math.min(
    Math.max(1, Math.min(3, detail)),
    4096 / Math.max(p.w, p.h),
    Math.sqrt(12000000 / (p.w * p.h)),
  )
  const w = Math.max(1, Math.round(p.w * k)),
    h = Math.max(1, Math.round(p.h * k))
  let image: Buffer
  if (p.mode === 'fill' || p.mode === 'fit')
    image = await sharp(source, options)
      .resize(w, h, {
        fit: p.mode === 'fill' ? 'cover' : 'contain',
        background: clear,
      })
      .png()
      .toBuffer()
  else if (p.mode === 'tile') {
    const tile = await sharp(source, options)
      .resize(
        Math.max(1, Math.min(w * 2, Math.round(iw * p.scale * k))),
        Math.max(1, Math.min(h * 2, Math.round(ih * p.scale * k))),
        { fit: 'fill' },
      )
      .toBuffer()
    const size = await sharp(tile).metadata()
    const cut = await sharp(tile)
      .extract({
        left: 0,
        top: 0,
        width: Math.min(w, size.width),
        height: Math.min(h, size.height),
      })
      .toBuffer()
    image = await sharp({ create: { width: w, height: h, channels: 4, background: clear } })
      .composite([{ input: cut, tile: true, gravity: 'northwest' }])
      .png()
      .toBuffer()
  } else {
    // From picture to box: the inverse of what Figma stores.
    const t = m || { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    const d = t.m00 * t.m11 - t.m01 * t.m10
    if (Math.abs(d) < 1e-9) throw Error('Crop')
    const a = (t.m11 / d / iw) * w,
      b = (-t.m10 / d / iw) * h,
      c = (-t.m01 / d / ih) * w,
      e = (t.m00 / d / ih) * h,
      x = ((t.m01 * t.m12 - t.m11 * t.m02) / d) * w,
      y = ((t.m10 * t.m02 - t.m00 * t.m12) / d) * h
    image = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}"><image width="${iw}" height="${ih}" transform="matrix(${[a, b, c, e, x, y].join(' ')})" xlink:href="data:image/png;base64,${source.toString('base64')}"/></svg>`,
      ),
      { ...options, unlimited: true },
    )
      .png()
      .toBuffer()
  }
  if (p.ellipse || p.radii.some(Boolean)) {
    const r = p.radii.map((v) => v * k)
    const fit = Math.min(
      1,
      w / (r[0] + r[1] || 1),
      w / (r[2] + r[3] || 1),
      h / (r[0] + r[3] || 1),
      h / (r[1] + r[2] || 1),
    )
    const [tl, tr, br, bl] = r.map((v) => v * fit)
    const outline = p.ellipse
      ? `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}"/>`
      : `<path d="M${tl} 0H${w - tr}A${tr} ${tr} 0 0 1 ${w} ${tr}V${h - br}A${br} ${br} 0 0 1 ${w - br} ${h}H${bl}A${bl} ${bl} 0 0 1 0 ${h - bl}V${tl}A${tl} ${tl} 0 0 1 ${tl} 0Z"/>`
    image = await sharp(image)
      .composite([
        {
          input: Buffer.from(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${outline}</svg>`,
          ),
          blend: 'dest-in',
        },
      ])
      .png()
      .toBuffer()
  }
  return image
}
// Pictures that fail are left out, so the page can show a box instead.
export async function fetchPictures(list: Picture[]) {
  const ready = new Map<string, Buffer>()
  const files = new Map<string, Promise<Buffer>>()
  const queue = [...list]
  await Promise.all(
    [0, 1].map(async () => {
      for (let p = queue.shift(); p; p = queue.shift())
        try {
          if (p.bytes) {
            ready.set(p.id, await shape(Buffer.from(p.bytes, 'base64'), p))
            continue
          }
          if (!files.has(p.url)) files.set(p.url, download(p.url))
          ready.set(p.id, await shape(await files.get(p.url)!, p))
        } catch {
          continue
        }
    }),
  )
  return ready
}
