import type { Graphic, Placement } from './model'
import { glassy, shadeCSS, shadowsOf, textPaint } from './paint'
export function layer(
  type: Graphic['type'],
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  extra: Partial<Graphic> = {},
): Placement {
  const id = crypto.randomUUID()
  return {
    id,
    asset: id,
    x,
    y,
    w,
    h,
    graphic: {
      name: type,
      type,
      fill,
      size: 28,
      radius: 0,
      weight: 500,
      opacity: 1,
      rotation: 0,
      content: type === 'Text' ? 'Double click to edit' : '',
      ...extra,
    },
  }
}
export function effectStyle(g: Graphic) {
  const { Border, Outline, Filters } = g.effects || {}
  // Without a background there is no box to cast a shadow, only the glyphs.
  const glyphs = g.type === 'Text' && !g.background
  const clipped = g.type === 'Text' && !!textPaint(g)
  const shades = shadowsOf(g)
  const shadows = [
    Border && 'inset 0 0 0 ' + Border.amount + 'px ' + Border.color,
    Outline && '0 0 0 ' + Outline.amount + 'px ' + Outline.color,
    ...(glyphs ? [] : shades.map((s) => shadeCSS(s))),
  ].filter(Boolean)
  const blur = glassy(g) ? 'blur(' + g.backdropBlur + 'px)' : undefined
  const filters = [
    Filters && 'blur(' + Filters.amount + 'px)',
    // text-shadow would paint over glyphs that are cut out of a gradient.
    ...(glyphs && clipped
      ? shades.map((s) => 'drop-shadow(' + shadeCSS(s, true) + ')')
      : []),
  ].filter(Boolean)
  return {
    backdropFilter: blur,
    WebkitBackdropFilter: blur,
    boxShadow: shadows.join(',') || undefined,
    textShadow:
      glyphs && !clipped
        ? shades.map((s) => shadeCSS(s, true)).join(',') || undefined
        : undefined,
    filter: filters.join(' ') || undefined,
  }
}
// Natural pixel size, reduced only when it exceeds the 3000 px layer limit.
export async function imageSize(src: string) {
  const image = new Image()
  image.src = src
  try {
    await image.decode()
  } catch {
    throw Error('This image could not be read.')
  }
  const w = image.naturalWidth || 300,
    h = image.naturalHeight || 150
  const k = Math.min(1, 3000 / Math.max(w, h))
  return {
    w: Math.max(2, Math.round(w * k)),
    h: Math.max(2, Math.round(h * k)),
  }
}
