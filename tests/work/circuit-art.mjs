// The pictures of the parts are drawn as SVG in art/circuit. The app reads what this makes of them:
// node tests/work/circuit-art.mjs --write
import sharp from 'sharp'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { z } from 'zod'
import './ts.mjs'
const { cans, groups } = await import('../../src/kinds/circuit/kit.ts')
const from = 'art/circuit/',
  to = 'src/kinds/circuit/art/',
  write = process.argv.includes('--write')
// Most parts are described in a sheet beside their picture. What the app does not need stays there.
const sheet = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]+$/), name: z.string().min(2).max(60), short: z.string().min(2).max(24), ref: z.string().max(3), group: z.enum(groups),
  words: z.string().max(200), about: z.string().max(1200), plugs: z.boolean().optional(), draws: z.number().min(0).max(5000).optional(), library: z.string().max(60).optional(),
  address: z.array(z.string().regex(/^0x[0-9A-F]{2}$/)).min(1).optional(),
  pins: z.record(z.string().regex(/^[\w.+/'-]{1,24}$/), z.strictObject({
    ground: z.literal(true).optional(), gives: z.number().positive().max(400).optional(), needs: z.tuple([z.number().min(0), z.number().positive().max(400)]).refine(([a, b]) => a <= b).optional(),
    io: z.string().max(6).optional(), can: z.array(z.enum(cans)).optional(), most: z.number().positive().optional(), high: z.number().positive().optional(),
    wants: z.enum(cans).optional(), care: z.string().max(140).optional(), free: z.literal(true).optional(),
  })).default({}),
  joins: z.array(z.array(z.string()).min(2)).optional(), set: z.record(z.string(), z.looseObject({ kind: z.enum(['number', 'choice']), label: z.string() })).optional(),
  feels: z.record(z.string(), z.looseObject({ kind: z.enum(['number', 'choice']), label: z.string() })).optional(),
  chip: z.strictObject({ name: z.string(), fqbn: z.string().regex(/^[\w-]+:[\w-]+:[\w.-]+(:.*)?$/) }).optional(),
  sources: z.array(z.url()).min(1), look: z.string().optional(), unsure: z.string().optional(),
})
const more = [],
  floating = []
for (const file of readdirSync(from).filter((f) => f.endsWith('.json')).sort()) {
  const r = sheet.safeParse(JSON.parse(readFileSync(from + file, 'utf8')))
  assert(r.success, file + ' ' + JSON.stringify(r.error?.issues))
  const { sources, look, unsure, ...p } = r.data
  assert.equal(p.id + '.json', file)
  assert(existsSync(from + p.id + '.svg'), file + ' has no picture')
  // The app shows the first sentences. The whole text stays in the sheet.
  p.about = p.about.split(/(?<=[.!?]) /).reduce((s, v) => (s && (s + ' ' + v).length > 200 ? s : (s + ' ' + v).trim()), '')
  if (!p.draws) delete p.draws
  if (!p.plugs) delete p.plugs
  for (const v of Object.values(p.pins)) if (!v.can?.length) delete v.can
  const all = Object.values(p.pins)
  if (!p.chip && all.some((v) => v.needs) && !all.some((v) => v.ground)) floating.push(p.id)
  if (p.chip) {
    const core = p.chip.fqbn.split(':').slice(0, 2).join(':')
    p.chip.runs = ({
      'arduino:avr': 'avr', 'digistump:avr': 'avr',
      'esp32:esp32': 'esp', 'esp8266:esp8266': 'esp',
      'rp2040:rp2040': 'pico',
      'arduino:renesas_uno': 'arm', 'STMicroelectronics:stm32': 'arm',
    })[core] ?? false
  }
  more.push(p)
}
const text = `// Made from the sheets in art/circuit by tests/work/circuit-art.mjs --write\nimport type { Part } from '../kit'\nexport const more: Part[] = [\n${more.map((p) => '  ' + JSON.stringify(p) + ',\n').join('')}]\n`
const at = 'src/kinds/circuit/parts/more.ts'
if (write) writeFileSync(at, text)
else assert.equal(existsSync(at) && readFileSync(at, 'utf8'), text, 'parts/more.ts is not up to date. Run: node tests/work/circuit-art.mjs --write')
const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
const made = new Map(),
  places = {}
const near = (n) => Math.round(n * 100) / 100
for (const file of readdirSync(from).filter((f) => f.endsWith('.svg') && f !== 'notes.svg')) {
  const id = file.slice(0, -4),
    source = readFileSync(from + file, 'utf8'),
    svg = new DOMParser({ onError: (level, m) => assert.fail(file + ': ' + m) }).parseFromString(source, 'image/svg+xml').documentElement,
    [x, y, w, h] = svg.getAttribute('viewBox').split(/\s+/).map(Number)
  assert(!x && !y, file + ' starts at 0 0')
  assert(!/<(script|style|image|foreignObject|filter)\b|\bon\w+=|https?:\/\/(?!www\.w3\.org)/.test(source), file + ' has something it must not have')
  assert(source.length < (id.startsWith('breadboard') ? 120_000 : 45_000), file + ' is too large')
  for (const [, name] of source.matchAll(/\sid="([^"]+)"/g)) assert(name === 'pins' || name.startsWith(id + '-') || /^(screen|led-|btn-|lamp)/.test(name), `${file}: the id ${name} needs the name of the file in front`)
  const pins = {}
  for (const [tag] of source.matchAll(/<circle\b[^>]*\bdata-pin="[^>]*>/g)) {
    const of = (k) => tag.match(new RegExp('\\b' + k + '="([^"]*)"'))[1]
    assert(!(of('data-pin') in pins), `${file}: two pins ${of('data-pin')}`)
    pins[of('data-pin')] = [near(+of('cx')), near(+of('cy'))]
  }
  places[id] = { w, h, pins }
  // The color of a cable that comes with the part, found by going inwards from its end: something narrow that is not bare metal.
  const about = parts.find((p) => p.id === id)
  if (about && !about.plugs && !['Basics', 'Breadboards'].includes(about.group)) {
    const { data, info } = await sharp(Buffer.from(source)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const at = (x, y) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * 4
      return x < 0 || y < 0 || x > info.width - 1 || y > info.height - 1 || data[i + 3] < 20 ? 0 : data[i + 3] > 240 ? [...data.subarray(i, i + 3)] : undefined
    }
    const leads = {}
    for (const [pin, [px, py]] of Object.entries(pins)) {
      const [, dx, dy] = [[px, 1, 0], [w - px, -1, 0], [py, 0, 1], [h - py, 0, -1]].sort((a, b) => a[0] - b[0])[0],
        seen = new Map()
      for (let s = 14; s < 130; s += 2) {
        const [cx, cy] = [px + dx * s, py + dy * s],
          c = at(cx, cy)
        if (!c || ![-1, 1].every((q) => [7, 9, 11, 12].some((m) => at(cx + q * m * dy, cy + q * m * dx) === 0))) continue
        const [most, least] = [Math.max(...c), Math.min(...c)]
        // Bare metal is pale and gray, or gold.
        if ((most > 75 && (most - least) / most < 0.3) || (c[0] > 190 && c[1] > 150 && c[2] > 60 && c[2] < 130 && c[0] - c[1] < 55 && c[0] < 225)) continue
        const k = c.map((v) => v >> 5).join()
        seen.set(k, [...(seen.get(k) ?? []), c])
      }
      const best = [...seen.values()].sort((a, b) => b.length - a.length)[0]
      if (best?.length > 3) leads[pin] = '#' + [0, 1, 2].map((j) => Math.round(best.reduce((s, c) => s + c[j], 0) / best.length).toString(16).padStart(2, '0')).join('')
    }
    if (Object.keys(leads).length > 1) places[id].leads = leads
  }
  // The color a module has from the side: the one most of its picture has.
  if (parts.find((p) => p.id === id)?.plugs) {
    const { data } = await sharp(Buffer.from(source)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
      seen = new Map()
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 250) continue
      const k = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4),
        v = seen.get(k) ?? [0, 0, 0, 0]
      seen.set(k, [v[0] + 1, v[1] + data[i], v[2] + data[i + 1], v[3] + data[i + 2]])
    }
    const [n, ...rgb] = [...seen.values()].sort((a, b) => b[0] - a[0])[0]
    places[id].tint = '#' + rgb.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')
  }
  const inner = source.replace(/^[\s\S]*?<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  const defs = [...inner.matchAll(/<defs>([\s\S]*?)<\/defs>/g)].map((m) => m[1]).join('')
  const body = inner
    .replace(/<defs>[\s\S]*?<\/defs>/g, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/<g id="pins"[\s\S]*$/, '')
  const outside = source.match(/<svg\b[^>]*>/)[0].match(/\b(?:font-[\w-]+|stroke-[\w-]+|text-[\w-]+)="[^"]*"/g) ?? []
  const tight = (s) => s.replace(/>\s+</g, '><').trim()
  made.set(id, `// Made from art/circuit/${file} by tests/work/circuit-art.mjs --write\nexport const defs = ${JSON.stringify(tight(defs))}\nexport const body = ${JSON.stringify(`<g ${outside.join(' ')}>${tight(body)}</g>`)}\n`)
}
made.set('index', `// Made by tests/work/circuit-art.mjs --write
export type Art = { defs: string; body: string }
// Width, height and pins in 0.1 mm.
export const places: Record<string, { w: number; h: number; pins: Record<string, [number, number]>; tint?: string; leads?: Record<string, string> }> = ${JSON.stringify(places)}
export const pictures: Record<string, () => Promise<Art>> = {
${Object.keys(places).map((id) => `  '${id}': () => import('./${id}'),`).join('\n')}
}
`)
for (const [id, text] of made)
  if (write) writeFileSync(to + id + '.ts', text)
  else assert.equal(existsSync(to + id + '.ts') && readFileSync(to + id + '.ts', 'utf8'), text, id + ' is not up to date. Run: node tests/work/circuit-art.mjs --write')
// Data and picture speak of the same pins.
const missing = []
for (const p of parts) {
  const at = places[p.id]
  if (!at) missing.push(p.id)
  else if (p.group !== 'Breadboards') assert.deepEqual(Object.keys(p.pins).sort(), Object.keys(at.pins).sort(), p.id)
  if (at && p.plugs) {
    const [first, ...rest] = Object.values(at.pins)
    for (const [x, y] of rest) for (const d of [x - first[0], y - first[1]]) assert(Math.abs(d / 25.4 - Math.round(d / 25.4)) < 0.06, p.id + ' does not fit into a breadboard')
  }
  for (const pin of (p.joins ?? []).flat()) assert(p.pins[pin], p.id + ' joins ' + pin)
}
if (process.env.STRICT !== '0') assert.deepEqual(missing, [], 'parts without a picture')
console.log(Object.keys(places).length + ' pictures, ' + 'a supply and no ground: ' + floating.join(' ') + ', ' + (missing.length ? 'missing: ' + missing.join(' ') : 'all there'))
