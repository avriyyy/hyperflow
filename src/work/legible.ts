// Colours that stay readable on another background. A colour keeps its hue and only
// gets as much lighter or darker as it needs.

const channels = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
const linear = (n: number) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
const curve = (n: number) => (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055)
const hex = (list: number[]) =>
  '#' +
  list
    .map((n) =>
      Math.round(Math.max(0, Math.min(1, n)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

export const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(c)
export const alpha = (c: string) => (c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1)
export const mix = (a: string, b: string, share: number) => {
  const to = channels(b)
  return hex(channels(a).map((n, i) => n * (1 - share) + to[i] * share))
}
// What a colour that lets something through looks like on top of another one.
export const over = (top: string, below: string) => (alpha(top) === 1 ? top.slice(0, 7) : mix(below, top, alpha(top)))
export function luminance(c: string) {
  const [r, g, b] = channels(c).map(linear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string) {
  const x = luminance(a) + 0.05,
    y = luminance(b) + 0.05
  return x > y ? x / y : y / x
}
export const dark = (c: string) => luminance(c) < 0.183
// The two colours that decide: when both are fine, so is all between them.
export function ends(list: string[]) {
  const sorted = [...list].sort((a, b) => luminance(a) - luminance(b))
  return sorted.length > 1 ? [sorted[0], sorted.at(-1)!] : sorted
}
export const least = (c: string, on: string[]) => Math.min(...on.map((b) => contrast(over(c, b), b)))
// Whether any colour at all can be read on all of these.
export const readable = (on: string[], need = 4.5) => Math.max(least('#000000', on), least('#ffffff', on)) >= need

// OKLab, where the same step in lightness looks the same for every hue.
function toLab(c: string) {
  const [r, g, b] = channels(c).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function fromLab(L: number, a: number, b: number) {
  // Less colourful until the screen can show it.
  for (let k = 1; ; k -= 0.05) {
    const share = Math.max(0, k),
      l = (L + 0.3963377774 * a * share + 0.2158037573 * b * share) ** 3,
      m = (L - 0.1055613458 * a * share - 0.0638541728 * b * share) ** 3,
      s = (L - 0.0894841775 * a * share - 1.291485548 * b * share) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    if (!share || rgb.every((n) => n > -0.002 && n < 1.002)) return hex(rgb.map((n) => curve(Math.max(0, Math.min(1, n)))))
  }
}
// The nearest colour that has the contrast on every background, or undefined when
// there is none.
export function legible(color: string, on: string[], need: number) {
  if (least(color, on) >= need) return color
  const solid = color.slice(0, 7),
    [L, a, b] = toLab(solid)
  let best: string | undefined,
    way = Infinity
  for (const end of [0, 1]) {
    if (least(end ? '#ffffff' : '#000000', on) < need) continue
    let near = L,
      far = end
    for (let i = 0; i < 12; i++) {
      const mid = (near + far) / 2
      if (least(fromLab(mid, a, b), on) >= need) far = mid
      else near = mid
    }
    if (Math.abs(far - L) < way) {
      const found = fromLab(far, a, b)
      way = Math.abs(far - L)
      best = least(found, on) >= need ? found : end ? '#ffffff' : '#000000'
    }
  }
  return best
}
// A colour that was chosen for one background, used on others. Nothing changes while it
// can be read. After that greys stand out as much as they did before, and real colours
// change as little as possible, so they are still the same red or blue.
export function carry(color: string, from: string, on: string[], floor: number) {
  const was = least(color, [from])
  if (least(color, on) >= Math.min(floor, was)) return color
  const [, a, b] = toLab(color.slice(0, 7)),
    most = Math.max(least('#000000', on), least('#ffffff', on))
  const need = Math.min(Math.hypot(a, b) > 0.07 ? Math.min(floor, was) : was, most * 0.9)
  return legible(color, on, Math.max(need, Math.min(floor, was, most))) ?? (least('#000000', on) > least('#ffffff', on) ? '#000000' : '#ffffff')
}
