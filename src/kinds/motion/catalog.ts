import { loopPack, textPack } from './text-pack'
import { effectPack } from './effect-pack'
import { transitionPack, type Transition } from './transition-pack'

// The names and numbers of everything a layer can have. The schema, the check, the
// guide for agents and the panel all read them from here, so they never differ.

// [normal value, lowest, highest, step]
export type Range = readonly [number, number, number, number]
const far = 100000
const at = (range: Range, title: string) => ({ range, title })
export const amounts = {
  x: at([0, -far, far, 1], 'X'),
  y: at([0, -far, far, 1], 'Y'),
  w: at([0, 1, far, 1], 'W'),
  h: at([0, 1, far, 1], 'H'),
  rotate: at([0, -far, far, 1], 'Angle'),
  opacity: at([1, 0, 1, 0.01], 'Opacity'),
  scale: at([1, 0, 100, 0.01], 'Scale'),
  skewX: at([0, -85, 85, 1], 'Skew X'),
  skewY: at([0, -85, 85, 1], 'Skew Y'),
  anchorX: at([0.5, -10, 10, 0.01], 'Anchor X'),
  anchorY: at([0.5, -10, 10, 0.01], 'Anchor Y'),
  tiltX: at([0, -far, far, 1], 'Tilt X'),
  tiltY: at([0, -far, far, 1], 'Tilt Y'),
  perspective: at([1600, 100, far, 10], 'Depth'),
  cropLeft: at([0, 0, 1, 0.01], 'Crop left'),
  cropRight: at([0, 0, 1, 0.01], 'Crop right'),
  cropTop: at([0, 0, 1, 0.01], 'Crop top'),
  cropBottom: at([0, 0, 1, 0.01], 'Crop bottom'),
  radius: at([0, 0, far, 1], 'Corners'),
  borderWidth: at([0, 0, 1000, 1], 'Border'),
  shadowX: at([0, -2000, 2000, 1], 'Shadow X'),
  shadowY: at([0, -2000, 2000, 1], 'Shadow Y'),
  shadowBlur: at([0, 0, 500, 1], 'Shadow blur'),
  travel: at([0, 0, 1, 0.01], 'Travel'),
  gradientAngle: at([0, -far, far, 1], 'Gradient angle'),
  strokeWidth: at([0, 0, 1000, 1], 'Stroke'),
  dash: at([0, 0, 10000, 1], 'Dash'),
  gap: at([0, 0, 10000, 1], 'Gap'),
  dashShift: at([0, -far, far, 1], 'Dash shift'),
  from: at([0, 0, 1, 0.01], 'Draw from'),
  to: at([1, 0, 1, 0.01], 'Draw to'),
  points: at([5, 3, 64, 1], 'Points'),
  inner: at([0.5, 0, 1, 0.01], 'Inner'),
  angle: at([0, -far, far, 1], 'Start angle'),
  sweep: at([270, 0, 360, 1], 'Sweep'),
  morph: at([0, 0, 1, 0.01], 'Morph'),
  size: at([64, 1, 2000, 1], 'Size'),
  tracking: at([0, -200, 1000, 0.5], 'Tracking'),
  lineHeight: at([1.15, 0.5, 5, 0.05], 'Line height'),
  padding: at([0, 0, 2000, 1], 'Padding'),
  pathShift: at([0, -1, 1, 0.01], 'Path shift'),
} as const
export type Property = keyof typeof amounts
export const properties = Object.keys(amounts) as Property[]

export type Effect = {
  title: string
  group: string
  about: string
  amounts: Record<string, Range & unknown>
  colors?: Record<string, string>
  choices?: Record<string, string[]>
}
const px = (n: number, max: number): Range => [n, 0, max, 1]
const part = (n: number, max = 1, min = 0): Range => [n, min, max, 0.01]
const turn: Range = [0, -far, far, 1]
export const effects: Record<string, Effect> = {
  blur: { title: 'Blur', group: 'Blur', about: 'Soft in all directions', amounts: { amount: px(12, 200) } },
  directionalBlur: { title: 'Directional blur', group: 'Blur', about: 'Soft along one angle', amounts: { amount: px(40, 400), angle: turn } },
  zoomBlur: { title: 'Zoom blur', group: 'Blur', about: 'Streaks from a point', amounts: { amount: part(0.2), x: part(0.5), y: part(0.5) } },
  motionBlur: { title: 'Motion blur', group: 'Blur', about: 'Follows the keys for position, size and angle', amounts: { amount: part(0.5, 2) } },
  sharpen: { title: 'Sharpen', group: 'Blur', about: 'Clearer edges', amounts: { amount: part(0.6, 4) } },
  brightness: { title: 'Brightness', group: 'Color', about: '1 is unchanged', amounts: { amount: part(1.2, 4) } },
  contrast: { title: 'Contrast', group: 'Color', about: '1 is unchanged', amounts: { amount: part(1.25, 4) } },
  saturation: { title: 'Saturation', group: 'Color', about: '1 is unchanged, 0 is grey', amounts: { amount: part(1.4, 4) } },
  hue: { title: 'Hue', group: 'Color', about: 'Turns all colors', amounts: { amount: [40, -far, far, 1] } },
  exposure: { title: 'Exposure', group: 'Color', about: 'In stops', amounts: { amount: part(0.5, 5, -5) } },
  temperature: { title: 'Temperature', group: 'Color', about: 'Cooler below 0, warmer above', amounts: { amount: part(0.3, 1, -1) } },
  tint: { title: 'Tint', group: 'Color', about: 'Mixes in one color', amounts: { amount: part(0.5) }, colors: { color: '#ee542e' } },
  duotone: {
    title: 'Duotone',
    group: 'Color',
    about: 'One color for dark, one for light',
    amounts: { amount: part(1) },
    colors: { dark: '#132c27', light: '#f5f3e9' },
  },
  grayscale: { title: 'Grayscale', group: 'Color', about: 'Takes the color away', amounts: { amount: part(1) } },
  invert: { title: 'Invert', group: 'Color', about: 'Negative', amounts: { amount: part(1) } },
  posterize: { title: 'Posterize', group: 'Color', about: 'Few steps of color', amounts: { levels: [5, 2, 64, 1] } },
  lut: { title: 'LUT', group: 'Color', about: 'A look from a .cube file', amounts: { amount: part(1) } },
  chromaKey: {
    title: 'Chroma key',
    group: 'Color',
    about: 'Takes one color out',
    amounts: { amount: part(0.3), softness: part(0.1), spill: part(0.5) },
    colors: { color: '#00ff00' },
  },
  glow: { title: 'Glow', group: 'Light', about: 'Bright parts shine', amounts: { amount: px(24, 200), strength: part(1, 4), threshold: part(0.6) } },
  vignette: {
    title: 'Vignette',
    group: 'Light',
    about: 'Darker corners',
    amounts: { amount: part(0.5), size: part(0.6), softness: part(0.5) },
    colors: { color: '#000000' },
  },
  lightLeak: {
    title: 'Light leak',
    group: 'Light',
    about: 'Warm light drifts in',
    amounts: { amount: part(0.6), speed: part(0.3, 10), shift: part(0, far, -far) },
    colors: { color: '#ff8a3d' },
  },
  grain: { title: 'Grain', group: 'Texture', about: 'New on every frame', amounts: { amount: part(0.15), size: px(1.5, 40) } },
  halftone: {
    title: 'Halftone',
    group: 'Texture',
    about: 'Dots of print',
    amounts: { size: [10, 2, 200, 1], angle: [45, -far, far, 1], amount: part(1) },
  },
  pixelate: { title: 'Pixelate', group: 'Texture', about: 'Large squares', amounts: { size: [16, 1, 1000, 1] } },
  scanlines: {
    title: 'Scanlines',
    group: 'Texture',
    about: 'Lines of a screen',
    amounts: { amount: part(0.35), size: [6, 2, 200, 1], speed: part(0, 100, -100) },
  },
  chromatic: { title: 'Chromatic aberration', group: 'Distort', about: 'Red and blue drift apart', amounts: { amount: px(6, 300), angle: turn } },
  wave: {
    title: 'Wave',
    group: 'Distort',
    about: 'Bends like a flag',
    amounts: { amount: px(14, 500), length: [220, 4, 10000, 1], speed: part(0.5, 20, -20), angle: turn },
  },
  glitch: { title: 'Glitch', group: 'Distort', about: 'Strips jump', amounts: { amount: part(0.5), size: [28, 2, 1000, 1], speed: [10, 0, 60, 1] } },
  bulge: {
    title: 'Bulge',
    group: 'Distort',
    about: 'Out above 0, in below',
    amounts: { amount: part(0.4, 1, -1), x: part(0.5), y: part(0.5), size: part(0.5, 2) },
  },
  swirl: {
    title: 'Swirl',
    group: 'Distort',
    about: 'Turns around a point',
    amounts: { amount: [90, -far, far, 1], x: part(0.5), y: part(0.5), size: part(0.5, 2) },
  },
  mirror: { title: 'Mirror', group: 'Distort', about: 'One half shown twice', amounts: {}, choices: { side: ['left', 'right', 'top', 'bottom'] } },
  outline: { title: 'Outline', group: 'Edges', about: 'A line around the picture', amounts: { amount: px(6, 100) }, colors: { color: '#ffffff' } },
  ...effectPack,
}
export const eases = ['linear', 'in', 'out', 'smooth', 'spring', 'hold', 'back', 'bounce', 'elastic'] as const
export const blends = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'add',
] as const
export const shapes = ['rectangle', 'ellipse', 'polygon', 'star', 'line', 'arrow', 'path', 'pie', 'ring', 'orbit'] as const
export const looks = {
  none: 'None',
  fade: 'Fade',
  rise: 'Rise',
  drop: 'Drop',
  slide: 'Slide',
  zoom: 'Zoom',
  pop: 'Pop',
  bounce: 'Bounce',
  blur: 'Blur',
  flip: 'Flip',
  mask: 'Mask up',
  tracking: 'Tracking',
  typewriter: 'Typewriter',
  scramble: 'Scramble',
  highlight: 'Highlight',
  count: 'Count up',
  ...textPack,
} as const
export const emphases = { mark: 'Mark word', underline: 'Underline word', circle: 'Circle word' } as const
export const loops = { none: 'None', wave: 'Wave', hop: 'Hop', pulse: 'Pulse', swing: 'Swing', shake: 'Shake', shimmer: 'Shimmer', ...loopPack } as const
export const ways = ['left', 'right', 'up', 'down'] as const
export const transitions: Record<string, Transition> = {
  ...transitionPack,
  cut: { title: 'Cut', about: 'No overlap' },
  fade: { title: 'Fade', about: 'One scene through the other' },
  push: { title: 'Push', way: 'left', about: 'The new scene pushes the old one out' },
  slide: { title: 'Slide', way: 'left', about: 'The old scene leaves and shows the new one' },
  cover: { title: 'Cover', way: 'left', about: 'The new scene moves over the old one' },
  wipe: { title: 'Wipe', angle: 0, about: 'A straight edge, at any angle' },
  clock: { title: 'Clock', about: 'A hand sweeps around' },
  iris: { title: 'Iris', about: 'A circle opens' },
  zoom: { title: 'Zoom', about: 'Into the new scene' },
  blinds: { title: 'Blinds', way: 'right', about: 'Strips open together' },
  morph: { title: 'Morph', about: 'Layers with the same name move to their new place' },
  blur: { title: 'Blur', gl: true, about: 'Out of focus and back' },
  flip: { title: 'Flip', way: 'left', gl: true, about: 'Turns like a card' },
  whip: { title: 'Whip pan', way: 'left', gl: true, about: 'A fast pan with streaks' },
  light: { title: 'Light leak', gl: true, about: 'Through warm light' },
  glitch: { title: 'Glitch', gl: true, about: 'Strips jump to the new scene' },
  pixels: { title: 'Pixels', gl: true, about: 'Through large squares' },
}

// The name somebody most likely meant.
export function nearest(word: string, names: readonly string[]) {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z\d]/g, '')
  const a = plain(word)
  let best = '',
    least = Infinity,
    bestPrefix = 0
  for (const name of names) {
    const b = plain(name)
    let row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      const next = [i]
      for (let k = 1; k <= b.length; k++) next[k] = Math.min(next[k - 1] + 1, row[k] + 1, row[k - 1] + Number(a[i - 1] !== b[k - 1]))
      row = next
    }
    const far = a && b && (a.includes(b) || b.includes(a)) ? Math.min(row[b.length], 1.5) : row[b.length]
    let prefix = 0
    while (prefix < a.length && a[prefix] === b[prefix]) prefix++
    if (far < least || (far === least && prefix > bestPrefix)) {
      least = far
      bestPrefix = prefix
      best = name
    }
  }
  return best
}
export const unknown = (what: string, word: unknown, names: readonly string[]) =>
  'There is no ' + what + ' “' + String(word).slice(0, 60) + '”. Did you mean “' + nearest(String(word).slice(0, 60), names) + '”?'
const span = ([n, low, high]: Range) => n + ' (' + (Math.abs(low) === far ? 'any' : low + '–' + (high === far ? 'any' : high)) + ')'
export const effectList = () =>
  Object.entries(effects)
    .map(
      ([kind, e]) =>
        kind +
        ': ' +
        e.about.toLowerCase() +
        '. ' +
        [
          ...Object.entries(e.amounts).map(([k, r]) => k + ' ' + span(r)),
          ...Object.entries(e.colors ?? {}).map(([k, v]) => k + ' ' + v),
          ...Object.entries(e.choices ?? {}).map(([k, v]) => k + ' ' + v.join('|')),
          ...(kind === 'lut' ? ['lut (id of a lut item)'] : []),
        ].join(', '),
    )
    .join('\n')
export const amountList = () => properties.map((k) => k + ' ' + (k === 'w' || k === 'h' ? 'film size' : span(amounts[k].range))).join(', ')
export const transitionList = () =>
  Object.entries(transitions)
    .map(
      ([k, t]) =>
        k +
        ': ' +
        t.about.toLowerCase() +
        (t.way ? '. way ' + ways.join('|') + ' (' + t.way + ')' : '') +
        (t.angle !== undefined ? '. angle in degrees' : '') +
        (t.softness !== undefined ? '. softness 0–1 (' + t.softness + ')' : '') +
        (t.color ? '. color ' + t.color : ''),
    )
    .join('\n')
