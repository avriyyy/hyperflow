import type { Effect, Range } from './catalog'

const unit = (value: number): Range => [value, 0, 1, 0.01]
const signed = (value: number): Range => [value, -1, 1, 0.01]
const px = (value: number, max = 200): Range => [value, 1, max, 1]
const speed: Range = [1, 0, 20, 0.1]
const angle: Range = [30, -360, 360, 1]
const effect = (group: string, title: string, about: string, amounts: Effect['amounts'], colors?: Effect['colors']): Effect =>
  ({ group, title, about, amounts, colors })

export const effectPack = {
  filmBurn: effect('Light', 'Film burn', 'A moving hot edge burns into the frame', { amount: unit(.8), speed }, { color: '#ff521f' }),
  dust: effect('Texture', 'Dust', 'Sparse flecks of uneven size', { amount: unit(.7), size: px(10, 80), speed }, { color: '#fff0d0' }),
  scratches: effect('Texture', 'Film scratches', 'Fine, broken vertical scratches', { amount: unit(.7), size: px(35), speed }, { color: '#fff0d0' }),
  vhs: effect('Distort', 'Tape drift', 'Tape tracking drifts and color smears horizontally', { amount: unit(.6), speed }),
  crt: effect('Texture', 'Tube screen', 'Curved glass with a phosphor grille', { amount: unit(.7), size: px(5, 20) }),
  dither: effect('Texture', 'Ordered dither', 'Ordered thresholds quantize luminance', { amount: unit(.9), size: px(3, 40), levels: [3, 2, 12, 1] }),
  ripple: effect('Distort', 'Ripple', 'Water rings radiate from a point', { amount: px(12), length: px(44, 500), speed, x: unit(.5) }),
  turbulence: effect('Distort', 'Turbulence', 'Two-dimensional flowing displacement', { amount: px(16), size: px(46, 500), speed }),
  lens: effect('Distort', 'Lens distortion', 'Barrel or pincushion curvature', { amount: signed(.45), zoom: [.9, .3, 2, .01] }),
  tiltShift: effect('Blur', 'Tilt shift', 'An angled strip of focus', { amount: px(18), angle, focus: unit(.45), width: unit(.25) }),
  bokeh: effect('Blur', 'Bokeh', 'Bright points take the shape of a lens aperture', { amount: px(13), strength: unit(.6), sides: [6, 3, 12, 1] }),
  halation: effect('Light', 'Halation', 'Warm halos just outside bright detail', { amount: px(12), strength: unit(.7), threshold: unit(.55) }, { color: '#ff3c16' }),
  lensFlare: effect('Light', 'Lens flare', 'A starburst and internal reflections along the optical axis', { amount: unit(.7), x: unit(.23), y: unit(.27) }, { color: '#ffd4a5' }),
  gradientMap: effect('Color', 'Gradient map', 'Maps luminance to three color stops', { amount: unit(.85), midpoint: unit(.45) }, { dark: '#21163e', light: '#ffc87d' }),
  splitTone: effect('Color', 'Split tone', 'Tints shadows and highlights separately', { shadows: unit(.55), highlights: unit(.55), balance: unit(.5) }, { dark: '#2b6abd', light: '#e9a35c' }),
  curves: effect('Color', 'Curves', 'Adjusts low, middle and high tones independently', { shadows: signed(-.25), middle: signed(.2), highlights: signed(.35) }),
  monoMix: effect('Color', 'Monochrome mix', 'Black and white with adjustable channel weights', { red: signed(.5), green: signed(.45), blue: signed(.05), amount: unit(1) }),
  longShadow: effect('Edges', 'Long shadow', 'A hard extrusion behind the silhouette', { amount: px(28, 240), angle }, { color: '#21172c' }),
  sticker: effect('Edges', 'Sticker', 'A white cut line with a thin dark rim', { amount: px(9, 80) }, { color: '#ffffff', rim: '#272137' }),
  emboss: effect('Edges', 'Emboss', 'Tone changes become raised relief', { amount: px(4, 40), angle, strength: unit(.9) }),
  edges: effect('Edges', 'Edge detection', 'Draws tone boundaries on dark ink', { amount: unit(.9), size: px(3, 40) }, { color: '#d4ffe8' }),
  strobe: effect('Light', 'Strobe', 'Periodic flashes at a set frequency', { amount: unit(.6), rate: [3, .1, 20, .1], duty: unit(.45) }, { color: '#fff6e1' }),
  echo: effect('Distort', 'Echo', 'Offset, fading copies of the image', { amount: px(24, 240), angle, strength: unit(.65) }),
  cameraShake: effect('Distort', 'Camera shake', 'Seeded offset and rotation at each frame', { amount: px(12), speed, seed: [0, 0, 10000, 1] }),
  rgbSplit: effect('Distort', 'RGB split', 'Three channels diverge along different axes', { amount: px(11), angle }),
} satisfies Record<string, Effect>
