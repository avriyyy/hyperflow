import { fontsHere, tools } from '../../work/draw'
import { faceOf, faceURL, interFace } from '../../studio/fonts'
import type { WorkFile } from '../../work/file'
import type { Effects } from './gl'
import { cropOf, effectsAt, fitted, flatten, ink, parts, plan, rounded } from './layout'
import { event, mediaBytes } from './media'
import { paint, pathOf, type Ctx } from './paint'
import { paths } from './paths'
import { moves } from './scenes'
import { open, outline } from './shapes'
import { box, groupLength, inputsOf, maskLayers, matrix, missingMask, multiply, number, views, type Project, type View } from './timeline'
import type { Layer, Lut, Property } from './schema'
import type { Letters, Sandbox } from './sandbox'

type Placed = { c: HTMLCanvasElement; x: number; y: number; w: number; h: number }
function inverse(m: number[]) {
  const [a, b, c, d, e, f, g, h, i] = m,
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map(
    (n) => n / (det || 1e-9),
  )
}
const over = (l: Layer) =>
  l.blend === 'add' ? 'lighter' : l.blend === undefined || l.blend === 'normal' ? 'source-over' : (l.blend as GlobalCompositeOperation)
export class Renderer {
  private file: WorkFile
  private boxes = new Map<string, { source: string; sandbox: Sandbox; fonts?: Letters[] }>()
  private images = new Map<string, Promise<HTMLImageElement>>()
  private videos = new Map<string, { id: string; video: HTMLVideoElement }>()
  private buffer = document.createElement('canvas')
  // Saving a film waits longer for a frame than watching it does.
  patient = false
  private spare: HTMLCanvasElement[] = []
  private seen = new Set<string>()
  private fx?: Effects | null
  // This browser has no WebGL 2, so effects are left out.
  plain = false
  private ruler = tools(() => undefined)
  private lifetime = new AbortController()
  constructor(file: WorkFile) {
    this.file = file
  }
  private picture(id: string) {
    if (!/^[\w-]{1,128}$/.test(id)) throw Error('Invalid picture id.')
    if (!this.images.has(id)) {
      const img = new Image()
      img.src = this.file.picture(id)
      this.images.set(
        id,
        img.decode().then(() => img),
      )
    }
    return this.images.get(id)!
  }
  // The files of the fonts some code names, in the weights it names.
  private async letters(source: string): Promise<Letters[]> {
    const families = new Set(['Inter', ...Array.from(source.matchAll(/fontFamily\s*:\s*(['"`])(.+?)\1|px\s+["']?([A-Z][\w ]+)/g), (m) => (m[2] ?? m[3]).split(',')[0].replace(/["']/g, '').trim())])
    const weights = new Set([400, 700, ...Array.from(source.matchAll(/\b([1-9]00)\b/g), (m) => Number(m[1]))])
    const slanted = /italic/.test(source)
    const looks = [...families].slice(0, 4).flatMap((family) => [...weights].slice(0, 5).flatMap((weight) => [false, ...(slanted ? [true] : [])].map((italic) => ({ family, weight, italic, size: 40 }))))
    const faces = new Map(looks.flatMap((look) => {
      const face = look.family === 'Inter' && !look.italic ? interFace(look.weight) : faceOf(look)
      return face ? [[look.family + face.name, [look, face] as const]] : []
    }))
    const files = await Promise.all([...faces.values()].map(async ([look, face]): Promise<Letters | undefined> => {
      const got = await fetch(faceURL(face), { signal: this.lifetime.signal }).catch(() => undefined)
      return got?.ok ? [look.family, face.weight, face.italic ? 'italic' : 'normal', await got.arrayBuffer()] : undefined
    }))
    return files.filter((f) => !!f)
  }
  private async code(p: Project, v: View) {
    const { l } = v
    let box = this.boxes.get(l.id)
    if (box?.source !== l.tsx || !box) {
      box?.sandbox.close()
      this.boxes.delete(l.id)
      const [{ compile, errorText }, { Sandbox }] = await Promise.all([import('./compile'), import('./sandbox')])
      this.lifetime.signal.throwIfAborted()
      try {
        box = { source: l.tsx!, sandbox: new Sandbox(compile(l.tsx!), l.tsx!), fonts: await this.letters(l.tsx!) }
      } catch (e) {
        throw Error(errorText(e))
      }
      this.boxes.set(l.id, box)
    }
    const images: [string, ImageBitmap][] = []
    try {
      const inputs = inputsOf(l)
      const ids = new Set(Object.entries(l.inputs ?? {}).flatMap(([k, s]) => s.type === 'picture' && inputs[k] ? [String(inputs[k])] : []))
      for (const id of ids) {
        this.lifetime.signal.throwIfAborted()
        images.push([id, await createImageBitmap(await this.picture(id))])
      }
      const { bitmap, plain } = await box.sandbox.render(l, p.film, v.frame, v.w, v.h, images, box.fonts, this.patient)
      box.fonts = undefined
      this.plain ||= plain
      return bitmap
    } catch (e) {
      box.sandbox.close()
      this.boxes.delete(l.id)
      throw e
    } finally {
      for (const [, image] of images) image.close()
    }
  }
  async still(p: Project, v: View) {
    const bitmap = await this.code(p, v)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1400 / Math.max(v.w, v.h))
    canvas.width = Math.max(1, Math.round(v.w * scale))
    canvas.height = Math.max(1, Math.round(v.h * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Cannot save this still.')))))
    return this.file.upload(blob)
  }
  private releaseVideo(video: HTMLVideoElement) {
    URL.revokeObjectURL(video.src)
    video.removeAttribute('src')
    video.load()
  }
  private async video(p: Project, v: View) {
    const { l } = v,
      { signal } = this.lifetime
    signal.throwIfAborted()
    let entry = this.videos.get(l.id)
    if (!entry || entry.id !== l.media) {
      if (entry) {
        this.releaseVideo(entry.video)
        this.videos.delete(l.id)
      }
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.src = URL.createObjectURL(mediaBytes(this.file, l.media!))
      this.videos.set(l.id, (entry = { video, id: l.media! }))
    }
    const { video } = entry
    try {
      if (video.readyState < video.HAVE_CURRENT_DATA) await event(video, 'loadeddata', signal)
      const time = Math.min(Math.max(0, video.duration - 0.001), (v.frame + (l.trim ?? 0)) / p.film.fps)
      if (Math.abs(video.currentTime - time) > 0.00001) {
        video.currentTime = time
        await event(video, 'seeked', signal)
      }
      return video
    } catch (e) {
      if (this.videos.get(l.id) === entry) {
        this.releaseVideo(video)
        this.videos.delete(l.id)
      }
      throw e
    }
  }
  private async effects() {
    if (this.fx?.lost) {
      this.fx.close()
      this.fx = undefined
    }
    if (this.fx === undefined) {
      const { Effects } = await import('./gl')
      this.lifetime.signal.throwIfAborted()
      try {
        this.fx = new Effects()
      } catch {
        this.fx = null
      }
    }
    this.plain ||= !this.fx
    return this.fx
  }
  private take(w: number, h: number) {
    const width = Math.max(1, Math.round(w)),
      height = Math.max(1, Math.round(h))
    const i = this.spare.findIndex((c) => c.width === width && c.height === height)
    const c = i < 0 ? (this.spare.length > 5 ? this.spare.shift()! : document.createElement('canvas')) : this.spare.splice(i, 1)[0]
    if (i < 0) {
      c.width = width
      c.height = height
    }
    const ctx = c.getContext('2d')!
    ctx.reset()
    return ctx
  }
  private give(ctx: Ctx) {
    this.spare.push(ctx.canvas)
  }
  // How far a layer draws outside its box.
  private room(p: Project, v: View, depth: number): number {
    const { l } = v,
      get = (k: Property) => number(l, k, v.frame)
    const past = (b: { x: number; y: number; w: number; h: number }) => Math.max(0, -b.x, -b.y, b.x + b.w - v.w, b.y + b.h - v.h)
    if (l.runs) {
      const size = Math.max(get('size'), ...l.runs.map((r) => r.size ?? 0)) * (l.fitText ? 1 : 1.5)
      return Math.max(size, l.fitText ? v.h / 2 : 0) + get('strokeWidth') + get('padding') + (l.textPath ? past(paths.bounds(l.textPath)) : 0)
    }
    if (l.type === 'shape') {
      const width = get('strokeWidth') || (open(l.shape) ? 8 : 0),
        edge =
          l.d || l.morphTo
            ? past(paths.bounds(l.morphTo && !/^[a-z]+$/.test(l.morphTo) ? outline(l, v.w, v.h, get) + l.morphTo : outline(l, v.w, v.h, get)))
            : 0
      return width * (l.shape === 'arrow' ? 4 : 1) + edge
    }
    if (l.type !== 'group' || depth > 8) return 0
    return views(p.inside(l.id) as Layer[], v.frame, groupLength(v), p.film).reduce((most, c) => {
      const own = this.room(p, c, depth + 1),
        m = matrix(c.l, p.film, c.frame, c)
      return Math.max(most, past(bounds([m], -own, -own, c.w + own, c.h + own)))
    }, 0)
  }
  private async content(ctx: Ctx, p: Project, v: View, exporting: boolean, depth: number) {
    const { l } = v
    const image = (source: CanvasImageSource, w: number, h: number, fit: string) => {
      if (fit === 'fill' || !w || !h) return ctx.drawImage(source, 0, 0, v.w, v.h)
      const [sx, sy] = fitted(fit, w, h, v.w, v.h)
      ctx.save()
      if (fit !== 'contain') {
        ctx.beginPath()
        ctx.rect(0, 0, v.w, v.h)
        ctx.clip()
      }
      ctx.drawImage(source, (v.w - w * sx) / 2, (v.h - h * sy) / 2, w * sx, h * sy)
      ctx.restore()
    }
    if (l.type === 'code') {
      const bitmap = await this.code(p, v)
      try {
        ctx.drawImage(bitmap, 0, 0, v.w, v.h)
      } finally {
        bitmap.close()
      }
    } else if (l.picture) {
      const img = await this.picture(l.picture)
      image(img, img.naturalWidth, img.naturalHeight, l.fit ?? 'fill')
    } else if (l.type === 'video') {
      const video = await this.video(p, v)
      image(video, video.videoWidth, video.videoHeight, l.fit ?? 'fill')
    } else if (l.type === 'group') {
      if (depth < 8) await this.layers(ctx, p, views(p.inside(l.id) as Layer[], v.frame, groupLength(v), p.film), exporting, depth + 1)
    } else if (l.type === 'nest') {
      const scene = p.scenes.find((c) => c.id === l.scene),
        { w, h } = p.film
      if (!scene || depth > 5) return
      const [sx, sy] = fitted(l.fit ?? 'contain', w, h, v.w, v.h)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, v.w, v.h)
      ctx.clip()
      if (!l.clear) {
        ctx.fillStyle = scene.background ?? p.film.background
        ctx.fillRect(0, 0, v.w, v.h)
      }
      ctx.translate((v.w - w * sx) / 2, (v.h - h * sy) / 2)
      ctx.scale(sx, sy)
      try {
        await this.layers(ctx, p, views(p.inside(scene.id) as Layer[], v.frame, scene.length, p.film), exporting, depth + 2)
      } finally {
        ctx.restore()
      }
    } else {
      let shapes = parts(v, p.film, this.ruler)
      if (exporting && l.runs) {
        await fontsHere()
        shapes = parts(v, p.film, this.ruler)
      }
      for (const shape of shapes) paint(ctx, shape)
    }
  }
  // The content with its crop, corners and border, in the box of the layer.
  private async dressed(ctx: Ctx, p: Project, v: View, exporting: boolean, depth: number) {
    const { l } = v,
      crop = cropOf(v),
      radius = l.type === 'shape' || l.runs ? 0 : Math.min(number(l, 'radius', v.frame), crop.w / 2, crop.h / 2),
      border = number(l, 'borderWidth', v.frame)
    ctx.save()
    try {
      if (radius || crop.x || crop.y || crop.w < v.w || crop.h < v.h) ctx.clip(pathOf(rounded(crop.x, crop.y, crop.w, crop.h, radius)))
      await this.content(ctx, p, v, exporting, depth)
    } finally {
      ctx.restore()
    }
    if (border) {
      ctx.save()
      ctx.lineWidth = border
      ctx.strokeStyle = l.borderColor ?? ink
      ctx.stroke(pathOf(rounded(crop.x + border / 2, crop.y + border / 2, crop.w - border, crop.h - border, Math.max(0, radius - border / 2))))
      ctx.restore()
    }
  }
  private lut = (id: string) => {
    const l = this.file.get(id)
    return l?.type === 'lut' ? (l as Lut) : undefined
  }
  private async layer(ctx: Ctx, p: Project, v: View, list: View[], exporting: boolean, depth: number) {
    const { l, frame } = v,
      get = (k: Property) => number(l, k, frame),
      m = matrix(l, p.film, frame, v),
      tilted = m[8] !== 1 || !!m[6] || !!m[7]
    this.seen.add(l.id)
    if (v.opacity <= 0) return
    const active = l.effects?.length ? effectsAt(v) : [],
      shutter = active.find((e) => e.kind === 'motionBlur')?.n.amount ?? 0,
      looks = active.filter((e) => e.kind !== 'motionBlur')
    const mask = l.mask && list.find((o) => o !== v && o.l.id === l.mask!.layer)
    if (!mask && missingMask(p, l)) return
    const [blur, sx, sy] = [get('shadowBlur'), get('shadowX'), get('shadowY')],
      shadow = !!(blur || sx || sy),
      blend = over(l)
    const inside = l.type === 'group' ? l.id : l.type === 'nest' ? l.scene : undefined
    const mixing = !!inside && (p.inside(inside) as Layer[]).some((i) => i.type === 'adjust' || (i.blend && i.blend !== 'normal'))
    ctx.save()
    try {
      if (!looks.length && !shutter && !mask && !tilted && !shadow && blend === 'source-over' && !mixing && !(inside && v.opacity < 1)) {
        ctx.transform(m[0], m[3], m[1], m[4], m[2], m[5])
        ctx.globalAlpha *= v.opacity
        await this.dressed(ctx, p, v, exporting, depth)
        return
      }
      const now = ctx.getTransform(),
        k = Math.max(0.01, Math.sqrt(Math.abs(now.a * now.d - now.b * now.c)))
      const pad = Math.min(Math.max(p.film.w, p.film.h), Math.ceil(this.room(p, v, depth) + looks.reduce((n, e) => n + reach(e.kind, e.n, v), 0)) + 2)
      const W = v.w + 2 * pad,
        H = v.h + 2 * pad,
        own = Math.min(k * Math.max(1, Math.min(4, get('scale'))), 4096 / W, 4096 / H)
      const local = this.take(W * own, H * own),
        [lw, lh] = [local.canvas.width / W, local.canvas.height / H]
      local.setTransform(lw, 0, 0, lh, pad * lw, pad * lh)
      await this.dressed(local, p, v, exporting, depth)
      const fx = looks.length || tilted || shutter || (mask && l.mask!.by === 'luma') ? await this.effects() : undefined
      let done: HTMLCanvasElement = local.canvas
      if (looks.length && fx)
        done = fx.run(done, { px: lw, frame, fps: p.film.fps, box: [pad / W, pad / H, v.w / W, v.h / H], dim: [v.w, v.h] }, looks, this.lut)
      ctx.globalAlpha *= v.opacity
      ctx.globalCompositeOperation = blend
      if (shadow) {
        ctx.shadowColor = l.shadowColor ?? '#00000066'
        ctx.shadowBlur = blur * k
        ctx.shadowOffsetX = sx * k
        ctx.shadowOffsetY = sy * k
      }
      const times = shutter ? Array.from({ length: 16 }, (_, i) => frame + (i / 15 - 0.5) * shutter) : [frame]
      const ways = times.map((t) => {
        if (t === frame) return m as number[]
        const rect = box(l, p.film, t)
        return multiply(matrix(l, p.film, t, rect), [rect.w / v.w, 0, 0, 0, rect.h / v.h, 0, 0, 0, 1])
      })
      const moved = ways.some((w) => w.some((n, i) => Math.abs(n - ways[0][i]) > 1e-6))
      const flat = flatten(m, v)
      if (!(fx && (tilted || moved)) && !mask) {
        ctx.transform(flat[0], flat[1], flat[2], flat[3], flat[4], flat[5])
        ctx.drawImage(done, -pad, -pad, W, H)
        this.give(local)
        return
      }
      // The layer as it stands in the scene, on a canvas of its own.
      const far = shadow ? blur * 1.5 + Math.max(Math.abs(sx), Math.abs(sy)) : 0
      let area = bounds(moved ? ways : [m], -pad, -pad, v.w + pad, v.h + pad)
      if (!depth) area = meet(area, { x: -far, y: -far, w: p.film.w + 2 * far, h: p.film.h + 2 * far })
      if (area.w <= 0 || area.h <= 0) return this.give(local)
      const dense = Math.min(k, 4096 / area.w, 4096 / area.h)
      // On whole pixels, so nothing gets softer by being moved here.
      if (dense === k && !depth) {
        const [x, y] = [Math.floor(area.x * k) / k, Math.floor(area.y * k) / k]
        area = { x, y, w: Math.ceil((area.x + area.w - x) * k) / k, h: Math.ceil((area.y + area.h - y) * k) / k }
      }
      const out = this.take(area.w * dense, area.h * dense),
        [ow, oh] = [out.canvas.width / area.w, out.canvas.height / area.h]
      const place = (c: Ctx) => c.setTransform(ow, 0, 0, oh, -area.x * ow, -area.y * oh)
      if (fx && (tilted || moved)) {
        if (done !== local.canvas) {
          local.resetTransform()
          local.clearRect(0, 0, done.width, done.height)
          local.drawImage(done, 0, 0)
        }
        const unit = [1 / W, 0, pad / W, 0, 1 / H, pad / H, 0, 0, 1]
        out.drawImage(
          fx.warp(
            local.canvas,
            area,
            dense,
            (moved ? ways : [m]).map((w) => multiply(unit, inverse(w))),
          ),
          0,
          0,
          out.canvas.width,
          out.canvas.height,
        )
      } else {
        place(out)
        out.transform(flat[0], flat[1], flat[2], flat[3], flat[4], flat[5])
        out.drawImage(done, -pad, -pad, W, H)
      }
      this.give(local)
      if (mask) {
        const hole = this.take(out.canvas.width, out.canvas.height)
        place(hole)
        await this.layer(hole, p, { ...mask, l: { ...mask.l, mask: undefined, blend: undefined } }, [], exporting, depth + 1)
        const shape = l.mask!.by === 'luma' ? (fx ? fx.luma(hole.canvas) : gray(hole)) : hole.canvas
        out.resetTransform()
        out.globalCompositeOperation = l.mask!.invert ? 'destination-out' : 'destination-in'
        out.drawImage(shape, 0, 0)
        this.give(hole)
      }
      ctx.drawImage(out.canvas, area.x, area.y, area.w, area.h)
      this.give(out)
    } finally {
      ctx.restore()
    }
  }
  // Effects for everything that is already on the canvas.
  private async adjust(ctx: Ctx, p: Project, v: View, list: View[], exporting: boolean, depth: number) {
    const looks = effectsAt(v).filter((e) => e.kind !== 'motionBlur'),
      mask = v.l.mask && list.find((o) => o !== v && o.l.id === v.l.mask!.layer)
    this.seen.add(v.l.id)
    if (!looks.length || v.opacity <= 0 || (!mask && missingMask(p, v.l))) return
    const fx = await this.effects()
    if (!fx) return
    const { canvas } = ctx,
      { width, height } = canvas,
      now = ctx.getTransform(),
      m = matrix(v.l, p.film, v.frame, v),
      flat = flatten(m, v)
    const area = bounds([m], 0, 0, v.w, v.h)
    const made = fx.run(
      canvas,
      {
        px: now.a,
        frame: v.frame,
        fps: p.film.fps,
        box: [(area.x * now.a + now.e) / width, (area.y * now.d + now.f) / height, (area.w * now.a) / width, (area.h * now.d) / height],
        dim: [area.w, area.h],
      },
      looks,
      this.lut,
    )
    const changed = this.take(width, height)
    changed.drawImage(made, 0, 0)
    // Where it counts, and how much.
    const where = this.take(width, height)
    where.setTransform(now)
    where.transform(flat[0], flat[1], flat[2], flat[3], flat[4], flat[5])
    where.globalAlpha = v.opacity
    const crop = cropOf(v)
    where.fill(pathOf(rounded(crop.x, crop.y, crop.w, crop.h, Math.min(number(v.l, 'radius', v.frame), crop.w / 2, crop.h / 2))))
    if (mask) {
      const hole = this.take(width, height)
      hole.setTransform(now)
      await this.layer(hole, p, { ...mask, l: { ...mask.l, mask: undefined, blend: undefined } }, [], exporting, depth + 1)
      where.resetTransform()
      where.globalAlpha = 1
      where.globalCompositeOperation = v.l.mask!.invert ? 'destination-out' : 'destination-in'
      where.drawImage(v.l.mask!.by === 'luma' ? fx.luma(hole.canvas) : hole.canvas, 0, 0)
      this.give(hole)
    }
    changed.globalCompositeOperation = 'destination-in'
    changed.drawImage(where.canvas, 0, 0)
    ctx.save()
    ctx.resetTransform()
    ctx.globalAlpha = 1
    const blend = over(v.l)
    if (blend === 'source-over') {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(where.canvas, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
    } else ctx.globalCompositeOperation = blend
    ctx.drawImage(changed.canvas, 0, 0)
    ctx.restore()
    this.give(changed)
    this.give(where)
  }
  private async layers(ctx: Ctx, p: Project, list: View[], exporting: boolean, depth: number) {
    const masks = maskLayers(p, list)
    for (const v of list) {
      this.lifetime.signal.throwIfAborted()
      if (masks.has(v.l.id)) continue
      if (v.l.type === 'adjust') await this.adjust(ctx, p, v, list, exporting, depth)
      else await this.layer(ctx, p, v, list, exporting, depth)
    }
  }
  async draw(canvas: HTMLCanvasElement, p: Project, f: number, exporting = false, scale = 1) {
    this.lifetime.signal.throwIfAborted()
    const { w, h } = p.film,
      now = plan(p, f)
    this.seen.clear()
    this.plain = false
    const width = Math.max(1, Math.round(w * scale)),
      height = Math.max(1, Math.round(h * scale))
    const prepare = (c: HTMLCanvasElement) => {
      if (c.width !== width || c.height !== height) {
        c.width = width
        c.height = height
      }
      const ctx = c.getContext('2d')!
      ctx.setTransform(width / w, 0, 0, height / h, 0, 0)
      ctx.clearRect(0, 0, w, h)
      return ctx
    }
    const ctx = prepare(this.buffer)
    const scene = async (c: Ctx, i: number) => {
      const s = now.scenes[i]
      c.setTransform(width / w, 0, 0, height / h, 0, 0)
      c.fillStyle = s.background
      c.fillRect(0, 0, w, h)
      await this.layers(c, p, s.views, exporting, 0)
    }
    if (now.scenes.length === 1) await scene(ctx, 0)
    else if (now.scenes.length) {
      const [a, b] = [this.take(width, height), this.take(width, height)]
      await scene(a, 0)
      await scene(b, 1)
      const fx = now.gl ? await this.effects() : undefined
      if (fx && now.kind === 'flip') {
        const back = now.t >= 0.5,
          way = now.way ?? 'left',
          side = way === 'left' || way === 'right',
          turn = (now.t - (back ? 1 : 0)) * 180 * (way === 'left' || way === 'down' ? -1 : 1)
        const m = matrix({ [side ? 'tiltY' : 'tiltX']: turn, perspective: 1.6 * Math.max(w, h) } as Layer, p.film, 0)
        ctx.fillStyle = p.film.background
        ctx.fillRect(0, 0, w, h)
        const made = fx.warp((back ? b : a).canvas, { x: 0, y: 0, w, h }, width / w, [multiply([1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1], inverse(m))])
        ctx.drawImage(made, 0, 0, w, h)
      } else if (fx) {
        const way: [number, number] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[now.way ?? 'left'] as [number, number]
        ctx.drawImage(fx.between(a.canvas, b.canvas, now.kind, now.t, now.raw, way, width / w, now), 0, 0, w, h)
      } else
        for (const move of now.gl ? moves('fade', now.t, w, h) : now.moves) {
          ctx.save()
          if (move.clip) ctx.clip(pathOf(move.clip))
          ctx.globalAlpha = Math.max(0, Math.min(1, move.alpha))
          ctx.drawImage(
            (move.scene ? b : a).canvas,
            move.x + (w * (1 - move.scale)) / 2,
            move.y + (h * (1 - move.scale)) / 2,
            w * move.scale,
            h * move.scale,
          )
          ctx.restore()
        }
      this.give(a)
      this.give(b)
    }
    for (const [id, b] of this.boxes)
      if (!this.seen.has(id)) {
        b.sandbox.close()
        this.boxes.delete(id)
      }
    for (const [id, b] of this.videos)
      if (!this.seen.has(id)) {
        this.releaseVideo(b.video)
        this.videos.delete(id)
      }
    this.lifetime.signal.throwIfAborted()
    prepare(canvas).drawImage(this.buffer, 0, 0, w, h)
  }
  close() {
    if (this.lifetime.signal.aborted) return
    this.lifetime.abort(Error('Renderer closed.'))
    this.fx?.close()
    for (const b of this.boxes.values()) b.sandbox.close()
    for (const b of this.videos.values()) this.releaseVideo(b.video)
    this.boxes.clear()
    this.videos.clear()
    this.images.clear()
    this.spare = []
  }
}
type Area = { x: number; y: number; w: number; h: number }
// The rectangle around a box after each of these placements.
function bounds(ways: number[][], x: number, y: number, right: number, bottom: number): Area {
  const xs: number[] = [],
    ys: number[] = []
  for (const m of ways)
    for (const [a, b] of [
      [x, y],
      [right, y],
      [x, bottom],
      [right, bottom],
    ]) {
      const q = Math.max(0.05, m[6] * a + m[7] * b + m[8])
      xs.push((m[0] * a + m[1] * b + m[2]) / q)
      ys.push((m[3] * a + m[4] * b + m[5]) / q)
    }
  const left = Math.min(...xs),
    top = Math.min(...ys)
  return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top }
}
function meet(a: Area, b: Area): Area {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
}
// How far an effect reaches outside the picture it is on.
function reach(kind: string, n: Record<string, number>, v: { w: number; h: number }) {
  if (kind === 'blur' || kind === 'glow') return n.amount * 1.5
  if (kind === 'directionalBlur') return n.amount / 2
  if (kind === 'zoomBlur') return n.amount * Math.max(v.w, v.h)
  if (kind === 'glitch') return n.amount * 0.18 * v.w
  if (kind === 'echo') return n.amount * 2
  if (kind === 'sticker') return n.amount * 1.3
  if (kind === 'rgbSplit') return n.amount
  if (['ripple', 'turbulence', 'heatHaze', 'tiltShift', 'bokeh', 'halation', 'longShadow', 'outline', 'chromatic', 'wave'].includes(kind)) return n.amount
  if (kind === 'cameraShake') return n.amount * (1 + Math.max(v.w, v.h) / 700)
  return 0
}
function gray(ctx: Ctx) {
  const { width, height } = ctx.canvas,
    data = ctx.getImageData(0, 0, width, height),
    d = data.data
  for (let i = 0; i < d.length; i += 4) d[i + 3] = ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) * d[i + 3]) / 255
  ctx.putImageData(data, 0, 0)
  return ctx.canvas
}
