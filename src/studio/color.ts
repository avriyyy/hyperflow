// Colours by lightness, strength and hue, so every palette can be worked out
// and checked instead of guessed.
const channel = (hex: string, k: number) => {
  const v = parseInt(hex.slice(k, k + 2), 16) / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const linear = (hex: string) => [1, 3, 5].map((k) => channel(hex, k))
export function contrast(a: string, b: string) {
  const [x, y] = [a, b].map((hex) => {
    const [r, g, bl] = linear(hex)
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05
  })
  return Math.max(x, y) / Math.min(x, y)
}
export type LCH = { l: number; c: number; h: number }
export function toLCH(hex: string): LCH {
  const [r, g, b] = linear(hex)
  const [l, m, s] = [
    0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b,
    0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b,
  ].map(Math.cbrt)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(x, y),
    h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  }
}
function rgb({ l, c, h }: LCH) {
  const a = c * Math.cos((h * Math.PI) / 180),
    b = c * Math.sin((h * Math.PI) / 180)
  const [x, y, z] = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3)
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ]
}
// A colour no screen can show gives up strength, never its hue or lightness.
export function toHex(v: LCH) {
  let { c } = v
  while (c > 0 && rgb({ ...v, c }).some((n) => n < -0.0005 || n > 1.0005)) c -= 0.004
  return (
    '#' +
    rgb({ ...v, c: Math.max(0, c) })
      .map((n) => {
        const k = Math.min(1, Math.max(0, n))
        const s = k <= 0.0031308 ? 12.92 * k : 1.055 * k ** (1 / 2.4) - 0.055
        return Math.round(s * 255).toString(16).padStart(2, '0')
      })
      .join('')
  )
}
// The same hue, moved just far enough to be read on every given surface.
export function readable(hex: string, on: string[], least: number) {
  const fits = (v: string) => on.every((s) => contrast(v, s) >= least)
  if (fits(hex)) return hex
  const start = toLCH(hex)
  const dark = toLCH(on[0]).l > 0.6
  for (let l = start.l; l >= 0 && l <= 1; l += dark ? -0.01 : 0.01) {
    const v = toHex({ ...start, l })
    if (fits(v)) return v
  }
  return dark ? '#000000' : '#ffffff'
}
