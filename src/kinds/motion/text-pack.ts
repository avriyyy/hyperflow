export const textPack = {
  drift: 'Drift', riseBounce: 'Rise and settle', 
  unfurl: 'Unfurl', squeeze: 'Squeeze', stretch: 'Stretch', snapZoom: 'Snap zoom',
  roll: 'Roll', swingIn: 'Swing in', 
  expand: 'Spread apart', gather: 'Gather', 
  flicker: 'Flicker', 
  maskDown: 'Mask down', maskLeft: 'Mask left', maskRight: 'Mask right', centerReveal: 'Center reveal',
  underlineDraw: 'Draw underline', circleDraw: 'Draw circle', swap: 'Swap letters', tallyDown: 'Count down',
  letterFlip: 'Turn sideways',
} as const

export const loopPack = {
  breathe: 'Breathe', float: 'Float', orbit: 'Orbit', heartbeat: 'Heartbeat',
  blink: 'Blink',
} as const

export type TextMotion = {
  alpha: number; dx: number; dy: number; sx: number; sy: number; turn: number; blur: number; wild: number; count: number
  sweep: number; clip: boolean; cropX: number; cropY: number
}

export function enterPack(s: TextMotion, name: keyof typeof textPack, q: number, e: number, size: number, offset: number, out: boolean, random: number) {
  const d = 1 - e, b = Math.sin(q * Math.PI), way = out ? -1 : 1
  s.alpha *= Math.min(1, q * 4)
  switch (name) {
    case 'drift': s.dx += size * d * way; s.dy -= .3 * size * d; break
    case 'riseBounce': s.dy += size * (d - b * .32); break
    case 'unfurl': s.sx *= Math.max(.001, e); s.turn += 40 * d; break
    case 'squeeze': s.sx *= 1 - .8 * d; s.sy *= 1 + .8 * d; break
    case 'stretch': s.sx *= 1 + 1.6 * d; s.sy *= 1 - .5 * d; break
    case 'snapZoom': s.sx *= .15 + .85 * q + .42 * b; s.sy *= .15 + .85 * q + .42 * b; break
    case 'roll': s.turn -= 270 * d; s.dx -= size * 1.4 * d; break
    case 'swingIn': s.turn += 85 * d - 19 * b; s.dx += size * .45 * d; break
    case 'expand': s.dx -= offset * d; s.sx *= .6 + .4 * e; break
    case 'gather': s.dx += offset * 1.6 * d; s.dy += (random - .5) * size * d; break
    case 'flicker': s.alpha *= q > .82 ? 1 : random * .7 + .1; break
    case 'maskDown': s.clip = true; s.dy -= size * 1.12 * d * way; break
    case 'maskLeft': s.clip = true; s.dx += size * 2 * d * way; s.cropX = Math.min(s.cropX, e); break
    case 'maskRight': s.clip = true; s.dx -= size * 2 * d * way; s.cropX = Math.min(s.cropX, e); break
    case 'centerReveal': s.cropX = Math.min(s.cropX, e); s.cropY = Math.min(s.cropY, .1 + .9 * e); break
    case 'underlineDraw': case 'circleDraw': s.sweep = Math.min(s.sweep, e); break
    case 'swap': s.wild = Math.min(s.wild, q * q); s.dy += Math.sin(24 * q) * size * .12 * d; break
    case 'tallyDown': s.count = Math.min(s.count, out ? e : 2 - e); break
    case 'letterFlip': s.sx *= Math.max(.001, Math.sin(e * Math.PI / 2)); break
  }
}

export function loopMotion(s: TextMotion, name: string, phase: number, size: number, offset: number) {
  const p = phase * Math.PI * 2, w = Math.sin(p)
  switch (name) {
    case 'breathe': s.sx *= 1 + .06 * w; s.sy *= 1 + .13 * w; break
    case 'float': s.dy += size * .22 * w; s.turn += 5 * Math.cos(p); break
    case 'orbit': s.dx += size * .11 * Math.cos(p); s.dy += size * .12 * w; break
    case 'heartbeat': s.sx *= 1 + .1 * w ** 12; s.sy *= 1 + .1 * w ** 12; break
    case 'blink': s.alpha *= Math.abs(w) > .62 ? 1 : .35; break
  }
}
