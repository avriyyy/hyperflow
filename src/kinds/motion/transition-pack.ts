type Direction = 'left' | 'right' | 'up' | 'down'
export type Transition = { title: string; about: string; way?: Direction; angle?: number; softness?: number; color?: string; gl?: boolean }
const pass = (title: string, about: string, options: Omit<Transition, 'title' | 'about' | 'gl'> = {}): Transition =>
  ({ title, about, gl: true, ...options })
const edge = { softness: .03 }
export const transitionPack = {
  feather: pass('Feather wipe', 'A soft straight edge', { angle: 0, softness: .16 }),
  split: pass('Center split', 'The frame opens along an axis', { angle: 0, ...edge }),
  barnDoors: pass('Barn doors', 'The old image pulls apart', { way: 'left' }),
  diamond: pass('Diamond', 'Four edges open from the middle', edge),
  checker: pass('Checkerboard', 'Alternating squares reveal the next scene', edge),
  mosaic: pass('Mosaic dissolve', 'Individual squares switch in a seeded order', edge),
  waves: pass('Wave wipe', 'A wavy edge sweeps across the screen', { angle: 0, ...edge }),
  dip: pass('Dip to color', 'The old scene fades to a solid color', { color: '#1d2336' }),
  flash: pass('Flash', 'A brief burst of light exposes the next frame', { color: '#fff2d1' }),
  filmStrip: pass('Film strip', 'Frames advance behind a dark divider', { way: 'up', color: '#231e26' }),
  cube: pass('Cube turn', 'Two angled faces share a rotating edge', { way: 'left' }),
  rippleCut: pass('Water ripple', 'Circular refraction breaks up the change', { softness: .2 }),
  shutter: pass('Shutter', 'A brief closing aperture divides the scenes', { color: '#22252f', softness: .03 }),
} satisfies Record<string, Transition>
