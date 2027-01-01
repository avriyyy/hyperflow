import { join } from 'node:path'
import { homedir } from 'node:os'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { rolldown } from 'rolldown'
import './ts.mjs'

const { Life } = await import('../../src/kinds/circuit/live.ts')
const { artFor, art, body, plastic } = await import('../../src/kinds/circuit/render.ts')
const { places } = await import('../../src/kinds/circuit/art/index.ts')
const ids = readdirSync('art/circuit').filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4))
await artFor(ids)
const parser = new DOMParser(), serializer = new XMLSerializer()
// xmldom has no closest(), which a browser has. The code only asks for an attribute.
Object.getPrototypeOf(parser.parseFromString('<svg/>', 'image/svg+xml').documentElement).closest ??= function (what) {
  for (let el = this; el?.getAttribute; el = el.parentNode) if (el.hasAttribute(what.slice(1, -1))) return el
  return null
}
const markup = (el) => serializer.serializeToString(el)
const parse = (s) => parser.parseFromString('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">' + s + '</svg>', 'image/svg+xml').documentElement
const nodes = (g) => Array.from(g.getElementsByTagName('*')).filter((el) => el.hasAttribute('data-live'))
const part = (id, set) => {
  const { w, h } = places[id]
  return '<g data-id="' + id + '"><rect width="' + w + '" height="' + h + '" fill="transparent"/>' + body({ item: { part: id, set }, w, h, turn: 0 }) + '</g>'
}
let time = 0, callback, pixels
globalThis.performance = { now: () => time }
globalThis.requestAnimationFrame = (fn) => {
  assert(!callback, 'only one clock')
  callback = fn
  return 1
}
globalThis.cancelAnimationFrame = () => callback = undefined
const advance = (ms) => {
  const fn = callback
  callback = undefined
  fn?.(time += ms)
}
const motion = { matches: false, addEventListener() {}, removeEventListener() {} }
globalThis.matchMedia = () => motion
const ctx = {
  fillRect() {},
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  getImageData: () => ({ data: ctx.fillStyle === '#101b26' ? [0, 0, 0] : [255, 255, 255] }),
  putImageData: (img) => pixels = [...img.data],
}
globalThis.document = { createElement: () => ({ getContext: () => ctx, toDataURL: () => 'data:image/png;base64,' + btoa(String(pixels)) }) }
const scene = (id) => {
  const root = parse(part(id) + '<g/>'), g = root.firstChild, ink = root.lastChild
  const life = new Life(() => g, ink)
  return { root, g, ink, life, show: (s) => life.frame([[id, s]]) }
}
const counts = {}
for (const id of ids) {
  const source = nodes(parse(readFileSync('art/circuit/' + id + '.svg', 'utf8')))
  if (!source.length) continue
  const { root, g, ink, life, show } = scene(id)
  const list = nodes(g), before = markup(root)
  assert.equal(list.length, source.length, id)
  for (const [i, el] of list.entries()) {
    const kind = el.getAttribute('data-live'), name = el.getAttribute('data-name') || '0'
    counts[kind] = (counts[kind] ?? 0) + 1
    const original = markup(el)
    if (kind === 'band') {
      const other = nodes(parse(part(id, { ohms: 9870000 })))[i]
      assert.notEqual(other.getAttribute('fill'), source[i].getAttribute('fill'))
      assert.equal(markup(nodes(parse(part(id)))[i]), original)
      continue
    }
    const values = {
      light: { light: { [name]: { on: 1, color: '#fc5142' } } },
      slide: { closed: { [name]: true } }, flow: { closed: { [name]: true } },
      stick: { press: { [name]: true } }, press: { press: { [name]: true } },
      spin: { spin: 1 }, turn: { turn: 60 }, air: { air: 'sends' }, sense: { sense: 0.5 },
      screen: { screen: { w: 1, h: 1, mono: 'gA==' } }, sound: { sound: { hz: 400, level: 1 } },
    }
    assert(values[kind], kind)
    show(values[kind])
    advance(20)
    const where = id + ' ' + kind + ' ' + name
    if (kind === 'screen') assert(markup(g).includes('data:image/png'), where)
    else if (['sound', 'air', 'sense'].includes(kind)) assert(markup(ink).includes('<path'), where)
    else assert.notEqual(markup(el), original, where)
    life.rest()
    advance(160)
    assert.equal(markup(root), before, where)
    assert(!callback)
  }
  life.destroy()
}
console.log('Changed and restored all ' + Object.values(counts).reduce((a, b) => a + b) + ' picture layers including ' + counts.band + ' bands through body()')
{
  const { show, g, life } = scene('servo-sg90')
  show({ turn: 120 })
  advance(100)
  assert.match(markup(g), /rotate\(60.00 164 164\)/)
  life.pause(true)
  assert(!callback)
  life.redraw('servo-sg90')
  assert.match(markup(g), /rotate\(60.00 164 164\)/)
  life.pause(false)
  advance(100)
  advance(16)
  assert(!callback)
  assert.match(markup(g), /rotate\(120.00 164 164\)/)
  life.destroy()
  console.log('Servo turns 60° in 100 ms, keeps its angle on paused redraw and sleeps at the target')
}
{
  const { life, show, ink } = scene('buzzer-passive')
  for (let i = 0; i < 49; i++) {
    show({ sound: { hz: 180 + i, level: 1 } })
    advance(20)
  }
  assert.equal(ink.getElementsByTagName('path').length, 5)
  show({ broken: 'Overload.' })
  advance(1000)
  assert.equal(ink.getElementsByTagName('title')[0].textContent, 'Overload.')
  assert.equal(ink.getElementsByTagName('path').length, 1)
  assert(!callback)
  life.destroy()
  motion.matches = true
  const still = scene('fan-dc-40')
  still.show({ spin: 2, label: '120 rpm' })
  assert(markup(still.ink).includes('120 rpm') && !callback)
  still.life.destroy()
  motion.matches = false
  console.log('Limited notes to five in a second, cleared smoke and kept the fault, honored reduced motion')
}
{
  const { show, life } = scene('oled-ssd1306-096')
  for (const mono of [Uint8Array.of(128), 'gA==']) {
    show({ screen: { w: 1, h: 1, mono } })
    assert.deepEqual(pixels, [128, 128, 128, 255])
  }
  for (const rgb of [Uint8Array.of(1, 2, 3), 'AQID']) {
    show({ screen: { w: 1, h: 1, rgb } })
    assert.deepEqual(pixels, [1, 2, 3, 255])
  }
  life.destroy()
  console.log('Decoded monochrome and RGB pixels from base64 and byte arrays')
}
{
  const root = parse(Array.from({ length: 100 }, (_, i) => part(i < 40 ? 'fan-dc-40' : 'led-5mm')).join('') + '<g/>')
  const life = new Life((id) => root.childNodes[+id], root.lastChild)
  life.frame(Array.from({ length: 100 }, (_, i) => [String(i), i < 40 ? { spin: 1 } : { light: { led: { on: 1 } } }]))
  const start = process.hrtime.bigint()
  for (let i = 0; i < 300; i++) advance(1000 / 60)
  console.log('100 parts, 40 spinning, xmldom mean ' + (Number(process.hrtime.bigint() - start) / 3e8).toFixed(3) + ' ms/frame over 300 frames')
  life.destroy()
}

{
  const { life, show, ink, g } = scene('relay-1ch-5v')
  const initial = markup(g)
  document.hidden = true
  show({ closed: { no: true, nc: false }, label: 'NO closed' })
  assert.equal(markup(g), initial)
  document.hidden = false
  life.pause(false)
  life.label(['relay-1ch-5v'])
  assert.match(markup(ink), /NO closed/)
  assert.match(markup(ink), /M59.5 85v-50.8/)
  life.label([])
  show({ closed: { no: false, nc: true } })
  assert.match(markup(ink), /M59.5 85v50.8/)
  assert(!markup(ink).includes('NO closed'))
  life.destroy()
  assert.equal(markup(g), initial)
  console.log('Deferred hidden changes, toggled selected labels and switched relay contacts')
}
{
  const { life, show, g, ink } = scene('ws2812-ring-16')
  const list = nodes(g)
  show({ light: { arbitrary: { on: 1, color: '#ffaa00' }, 'led-16': { on: 1, color: '#1122dd' } } })
  assert.notEqual(list[0].getAttribute('color'), list[1].getAttribute('color'))
  assert.notEqual(list[15].getAttribute('color'), list[1].getAttribute('color'))
  assert.equal(ink.getElementsByTagName('radialGradient').length, 0)
  life.destroy()
  console.log('Matched named and positional lamps without individual ring halos')
}
{
  const { life, show, ink } = scene('ldr-module')
  show({ sense: 0.7 })
  assert.equal(ink.getElementsByTagName('circle').length, 1)
  advance(400)
  show({ sense: 0.7 })
  assert(!callback)
  assert.equal(ink.getElementsByTagName('circle').length, 0)
  life.destroy()
  console.log('Unmarked sensor emitted a single ring only on change')
}
const bundle = await rolldown({ input: 'src/kinds/circuit/live.ts' })
const { output } = await bundle.generate({ format: 'iife', name: 'circuits' })
await bundle.close()
const cards = [], used = new Set()
function card(id, title, mode, pad = 0.16, set = {}) {
  const { w, h } = places[id], gap = Math.max(w, h) * 0.12
  used.add(id)
  cards.push(`<figure data-mode="${mode}"><svg viewBox="${-gap} ${-h * pad - gap} ${w + 2 * gap} ${h * (1 + pad) + 2 * gap}" aria-label="${title}">${part(id, set)}<g></g></svg><figcaption>${title}</figcaption></figure>`)
}
for (const color of Object.keys(plastic)) for (const level of [5, 30, 100]) card('led-5mm', color + ' · ' + level + '%', color + '-' + level, 0.1, { color })
card('led-rgb-5mm', 'RGB', 'rgb')
card('servo-sg90', 'Servo · SG90', 'servo')
for (const speed of [0.5, 2, 30]) card('fan-dc-40', 'Fan · ' + speed + ' r/s', 'fan-' + speed)
card('buzzer-passive', 'Piezo', 'sound', 0.85)
card('relay-1ch-5v', 'Relay · 5 V', 'relay')
for (const cm of [25, 150, 380]) card('hc-sr04', 'HC-SR04 · ' + cm + ' cm', 'range-' + cm, 1.25)
card('pir-hc-sr501', 'PIR', 'pir', 0.65)
card('oled-ssd1306-096', 'OLED · 128 × 64', 'oled')
card('lcd-1602-i2c', 'LCD · 16 × 2', 'lcd')
card('seven-segment-1', 'Seven segments', 'digit')
card('ws2812-ring-16', 'WS2812 · 16 pixels', 'ring')
card('potentiometer-10k', 'Potentiometer · 10 kΩ', 'pot')
card('button-6mm', 'Push button', 'press')
card('led-5mm', 'Failed LED', 'broken')
function demo() {
  const dark = document.querySelector('#dark'), quiet = document.querySelector('#quiet'), audio = document.querySelector('#audio')
  const media = new EventTarget()
  quiet.checked = media.matches = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const native = window.matchMedia.bind(window)
  window.matchMedia = (q) => q.includes('reduced-motion') ? media : native(q)
  const views = [...document.querySelectorAll('figure')].map((figure) => {
    const svg = figure.querySelector('svg'), mode = figure.dataset.mode
    const life = new circuits.Life(() => svg.firstElementChild, svg.lastElementChild)
    return { life, mode }
  })
  window.matchMedia = native
  dark.onchange = () => document.body.classList.toggle('dark', dark.checked)
  audio.onchange = () => views.find((v) => v.mode === 'sound').life.sound(audio.checked)
  const colors = { red: '#ff3b30', green: '#2fd65b', yellow: '#ffcf33', blue: '#3b7bff', white: '#f4f7ff', orange: '#ff8a1f' }
  const mono = Uint8Array.from({ length: 128 * 64 }, (_, i) => {
    const x = i % 128, y = i >> 7
    const hills = 42 + Math.sin(x / 11) * 9 + Math.cos(x / 6) * 3
    return Math.hypot(x - 89, y - 19) < 10 || Math.abs(hills - y) < 1 || (y > hills + 3 && y < 60 && (x + y) % 6 === 0) || (y < 23 && i % 223 === 0) ? 255 : 0
  })
  function state(mode, t) {
    const [name, n] = mode.split('-'), down = Math.floor(t / 1100) % 2 === 0
    const wave = Math.sin(t / 1150)
    if (name in colors) return { light: { led: { on: +n / 100, color: colors[name] } } }
    if (name === 'fan') return { spin: +n, label: n + ' r/s' }
    if (name === 'servo') return { turn: 90 + 87 * wave, label: Math.round(90 + 87 * wave) + '°' }
    if (name === 'pot') return { turn: 135 * wave, label: Math.round((1 + wave) * 50) + '%' }
    if (name === 'press') return { press: { button: down }, label: down ? 'Held' : 'Open' }
    if (name === 'relay') return { closed: { no: down, nc: !down }, light: { power: { on: 1, color: colors.red } }, label: down ? 'NO closed' : 'NC closed' }
    if (name === 'range') return { sense: +n / 400, label: n + ' cm' }
    if (name === 'pir') return { sense: +down, label: down ? 'Motion' : 'Still' }
    if (name === 'broken') return { broken: 'LED1 burned out at 74 mA without a resistor.' }
    if (name === 'lcd') return { screen: { w: 16, h: 2, text: ['Room     23.5°C', 'Humidity    48%'] }, light: { backlight: { on: 1, color: '#285aba' } } }
    if (name === 'oled') return { screen: { w: 128, h: 64, mono } }
    if (name === 'sound') {
      const hz = [330, 494, 740, 622, 0, 415, 554, 0, 0, 0][Math.floor(t / 350) % 10]
      return { sound: { hz, level: hz ? 0.5 : 0 }, label: hz ? hz + ' Hz' : 'Rest' }
    }
    if (name === 'digit') {
      const segments = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'][Math.floor(t / 950) % 10]
      return { light: Object.fromEntries([...'abcdefg'].map((k) => [k, { color: '#ff472f', on: +segments.includes(k) }])) }
    }
    return { light: Object.fromEntries(Array.from({ length: name === 'ring' ? 16 : 1 }, (_, i) => [i, { on: 1, color: 'hsl(' + (i * 22.5 + t / 35) % 360 + ', 86%, 58%)' }])) }
  }
  function update(force) {
    if (document.hidden || quiet.checked && !force) return
    const t = quiet.checked ? 850 : performance.now()
    for (const v of views) {
      if (!force && /^(lcd|oled|broken|fan|red|blue|green|white|yellow|orange)/.test(v.mode)) continue
      v.life.frame([[v.mode, state(v.mode, t)]])
    }
  }
  quiet.onchange = () => {
    media.matches = quiet.checked
    media.dispatchEvent(new Event('change'))
    update(true)
  }
  update(true)
  setInterval(() => update(false), 40)
}
const out = join(homedir(), '.cache', 'hf-circuits', 'work', 'live')
mkdirSync(out, { recursive: true })
writeFileSync(out + '/index.html', `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Circuits · Moving parts</title><style>
${readFileSync('src/kinds/circuit/live.css', 'utf8')}
*{box-sizing:border-box}body{margin:0;background:#e6e8e8;color:#222e34;--paper:#fff;font:14px system-ui}
.dark{background:#34393d;color:#e9edef;--paper:#1a1e21;color-scheme:dark}
header,main{max-width:1380px;margin:auto}header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:18px;flex-wrap:wrap;padding:20px 24px;background:var(--paper)}
h1{font-size:18px;letter-spacing:-.4px;margin:0 auto 0 0}label{display:flex;align-items:center;gap:5px;cursor:pointer}input{accent-color:#328074}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:1px;margin-top:1px}
figure{margin:0;padding:20px 14px 14px;background:var(--paper);text-align:center;overflow:hidden}
figure svg{overflow:visible;width:100%;height:182px}figcaption{font-size:13px;font-variant-numeric:tabular-nums;margin-top:12px;text-transform:capitalize}
</style><body><header><h1>Circuits · Moving parts</h1><label><input type="checkbox" id="dark">Dark</label><label><input type="checkbox" id="quiet">Reduced motion</label><label><input type="checkbox" id="audio">Sound</label></header>
<svg width="0" height="0" style="position:absolute"><defs>${[...used].map((id) => art.get(id).defs).join('')}</defs></svg>
<main>${cards.join('')}</main><script>${output[0].code}
;(${demo.toString()})()</script></body></html>`)
console.log('Wrote ' + cards.length + ' examples to ' + out + '/index.html')
