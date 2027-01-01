import { lutSize } from './schema'

// Reads a .cube table. Larger ones are made smaller, which nobody can see in a film.
export function readCube(text: string, file: string) {
  if (text.length > 20_000_000) throw Error('This .cube file is too large.')
  let size = 0,
    low = [0, 0, 0],
    high = [1, 1, 1],
    name = ''
  const rows: number[] = []
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim()
    if (!s || s[0] === '#') continue
    const [key, ...rest] = s.split(/\s+/)
    if (key === 'TITLE') name = s.slice(5).trim().replace(/^"|"$/g, '')
    else if (key === 'LUT_3D_SIZE') size = Number(rest[0])
    else if (key === 'LUT_1D_SIZE') throw Error('This is a 1D table. Choose a 3D .cube file.')
    else if (key === 'DOMAIN_MIN') low = rest.map(Number)
    else if (key === 'DOMAIN_MAX') high = rest.map(Number)
    else if (/^[-+.\d]/.test(key)) {
      const c = s.split(/\s+/).map(Number)
      if (c.length !== 3 || !c.every(Number.isFinite)) throw Error('This .cube file cannot be read.')
      rows.push(...c)
    }
  }
  if (!Number.isInteger(size) || size < 2 || size > 129 || rows.length !== size ** 3 * 3) throw Error('This .cube file cannot be read.')
  if (low.some((n) => n !== 0) || high.some((n) => n !== 1)) throw Error('Only .cube files for colors from 0 to 1 work here.')
  const to = Math.min(size, lutSize),
    bytes = new Uint8Array(to ** 3 * 3)
  const at = (r: number, g: number, b: number, c: number) => rows[(r + size * (g + size * b)) * 3 + c]
  for (let i = 0; i < to ** 3; i++) {
    const p = [i % to, Math.floor(i / to) % to, Math.floor(i / to / to)].map((n) => (n * (size - 1)) / (to - 1)),
      a = p.map((n) => Math.min(size - 2, Math.floor(n))),
      f = p.map((n, k) => n - a[k])
    for (let c = 0; c < 3; c++) {
      let v = 0
      for (let k = 0; k < 8; k++) {
        const d = [k & 1, (k >> 1) & 1, (k >> 2) & 1]
        v += d.reduce((w, on, n) => w * (on ? f[n] : 1 - f[n]), 1) * at(a[0] + d[0], a[1] + d[1], a[2] + d[2], c)
      }
      bytes[i * 3 + c] = Math.round(Math.max(0, Math.min(1, v)) * 255)
    }
  }
  let s = ''
  for (let i = 0; i < bytes.length; i += 30000) s += String.fromCharCode(...bytes.subarray(i, i + 30000))
  return { name: (name || file.replace(/\.cube$/i, '') || 'LUT').slice(0, 200), size: to, bytes: btoa(s) }
}
