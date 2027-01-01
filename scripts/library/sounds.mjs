import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const [out, retro] = process.argv.slice(2)
const ff = process.env.FFMPEG || join(process.env.HOME, '.local/bin/ffmpeg')
const rate = 44100
const tau = 2 * Math.PI
const assets = []
mkdirSync(join(out, 'sounds'), { recursive: true })

function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
function encoder(args, input) {
  const result = spawnSync(ff, ['-hide_banner', '-nostdin', '-threads', '1', '-filter_threads', '1', ...args], {
    input, maxBuffer: 4_000_000,
  })
  if (result.status !== 0) throw Error(String(result.error ?? result.stderr))
  return result
}
const input = (channels) => ['-f', 'f32le', '-ar', String(rate), '-ac', String(channels), '-i', 'pipe:0']
const words = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
function keep(title, group, tags, samples, source, bpm) {
  const channels = bpm ? 2 : 1
  const count = samples.length / channels
  const id = (bpm ? 'music-' : 'sound-') + words(title)
  const file = 'sounds/' + id + '.mp3'
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)
  const wave = Array(48).fill(0)
  let max = 0
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i])
    const bin = Math.floor(i * 48 / samples.length)
    wave[bin] = Math.max(wave[bin], a)
    max = Math.max(max, a)
  }
  const shape = wave.map((a) => Math.min(35, Math.round(35 * a / max)).toString(36)).join('')
  let filter = 'highpass=f=25'
  if (bpm) {
    const target = 'loudnorm=I=-16:TP=-1.5:LRA=11'
    const measured = encoder([...input(channels), '-af', target + ':print_format=json', '-f', 'null', '-'], data).stderr.toString()
    const m = JSON.parse(measured.slice(measured.lastIndexOf('{')))
    filter = target + ':linear=true:measured_I=' + m.input_i + ':measured_TP=' + m.input_tp + ':measured_LRA=' + m.input_lra + ':measured_thresh=' + m.input_thresh + ':offset=' + m.target_offset
  }
  const path = join(out, file)
  const encode = (filters) => encoder(['-loglevel','error', '-y', ...input(channels), '-af', filters, '-map_metadata', '-1', '-ar', String(rate),
    '-c:a', 'libmp3lame', '-b:a', bpm ? '128k' : '96k', path], data)
  encode(filter)
  if (source === 'subspaceaudio') {
    // Codec overshoot can put sharp arcade transients above their PCM peak.
    const measured = encoder(['-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr.toString()
    const peak = Number(measured.slice(measured.lastIndexOf('Summary:')).match(/Peak:\s*([\d.-]+) dBFS/)?.[1])
    if (peak > -1.1) encode(filter + ',volume=' + (-1.55 - peak).toFixed(2) + 'dB')
  }
  assets.push({ id, type: bpm ? 'music' : 'sound', title, group, tags: tags.split(' '), file,
    seconds: +(count / rate).toFixed(4), wave: shape, source, ...(bpm && { bpm }) })
}

function trim(a) {
  const first = a.findIndex((v) => Math.abs(v) > 0.018)
  const last = a.findLastIndex((v) => Math.abs(v) > 0.018)
  if (first < 0 || last <= first) return a
  const clipped = a.slice(Math.max(0, first - 220), Math.min(a.length, last + 460))
  for (let i = 0; i < clipped.length; i++) clipped[i] *= Math.min(1, i / 132, (clipped.length - i - 1) / 350)
  return clipped
}
function shapeEffect(family, seconds, seed, k) {
  const noise = random(seed)
  const n = Math.round(seconds * rate)
  const a = new Float32Array(n)
  const room1 = Math.round(rate * (0.014 + noise() * 0.037))
  const room2 = Math.round(rate * (0.029 + noise() * 0.051))
  const base = family.pitch * (0.84 + k * 0.047)
  const cutoff = 0.025 + family.brightness * 0.29
  let low = 0, mid = 0, phase = 0, previous = 0, hp = 0
  for (let i = 0; i < n; i++) {
    const t = i / rate, p = i / n
    const white = noise() * 2 - 1
    low += 0.014 * (white - low)
    mid += (cutoff * (0.45 + p)) * (white - mid)
    const air = (mid - low) * 2.2
    const thud = low * 6
    let x = 0
    if (family.kind === 'sweep' || family.kind === 'rise') {
      const rising = family.kind === 'rise'
      const env = rising ? p ** 0.75 * Math.min(1, (1 - p) * 10) : Math.sin(Math.PI * p) ** (0.85 + k * 0.14)
      phase += tau * base * (rising ? 0.35 + p * p * 2.6 : 1.7 - p * 1.38) / rate
      x = env * (air * 0.7 + thud * 0.35 + Math.sin(phase) * family.tone + Math.sin(phase * 1.49) * family.tone * 0.3)
    } else if (family.kind === 'texture') {
      const sway = 0.58 + Math.sin(tau * (0.55 + k * 0.1) * t) * 0.25 + Math.sin(tau * 1.7 * t) * 0.14
      const crackle = Math.abs(white) > 0.985 ? Math.sign(white) * (0.12 + family.brightness * 0.3) : 0
      phase += tau * base * (1 + 0.008 * Math.sin(tau * 0.7 * t)) / rate
      x = sway * (air * family.brightness + thud * (1 - family.brightness) + crackle + family.tone * (Math.sin(phase) + 0.2 * Math.sin(phase * 2.006)))
    } else {
      const repeat = family.kind === 'pulse' ? Math.max(2, Math.round(seconds * (family.repeat + k * 0.45))) : 1
      const step = seconds / repeat
      const hit = Math.min(repeat - 1, Math.floor(t / step))
      const u = t - hit * step
      const down = family.kind === 'hit'
      const length = Math.min(step, family.decay * (0.75 + k * 0.08))
      const env = Math.min(1, u * 550) * Math.exp(-u * 4.5 / length)
      const pitch = base * (hit % 2 ? family.interval : 1)
      phase += tau * pitch * (down ? 0.52 + 2.4 * Math.exp(-u * 27) : 1 + 0.04 * Math.exp(-u * 12)) / rate
      const harmonic = Math.sin(phase) + 0.31 * Math.sin(phase * 2.003) + 0.11 * Math.sin(phase * 3.02)
      const transient = (air + family.brightness * white * 0.65) * Math.exp(-u * (2.4 + family.brightness) / length)
      x = env * (harmonic * family.tone + transient * (1 - family.tone) + thud * 0.18)
    }
    hp = 0.996 * (hp + x - previous)
    previous = x
    const room = (a[i - room1] || 0) * 0.13 - (a[i - room2] || 0) * 0.07
    a[i] = (hp + room) * Math.min(1, t * 380, (seconds - t) * (family.kind === 'texture' ? 14 : 125))
  }
  if (family.reverse) a.reverse()
  return trim(balance(a))
}
function balance(a) {
  let peak = 0, power = 0, active = 0
  for (const v of a) peak = Math.max(peak, Math.abs(v))
  for (const v of a) if (Math.abs(v) >= peak * 0.035) {
    power += v * v
    active++
  }
  const gain = Math.min(0.61 / peak, 0.19 / Math.sqrt(power / active))
  for (let i = 0; i < a.length; i++) a[i] *= gain
  return a
}

const effects = [
  ['Whooshes','Soft whoosh','sweep',0.26,220,0.27,0.13,'swoosh swish desiran lembut sapuan'],
  ['Whooshes','Wind whoosh','sweep',0.55,153,0.56,0.05,'swoosh air flyby angin desiran'],
  ['Whooshes','Heavy whoosh','sweep',0.42,67,0.17,0.6,'swoosh bass deep berat desiran'],
  ['Whooshes','Metallic swish','sweep',0.22,620,0.78,0.35,'whoosh steel blade logam sapuan'],
  ['Whooshes','Airy pass','sweep',0.85,114,0.85,0.03,'whoosh airy pass udara angin'],
  ['Impacts','Cinematic impact','hit',0.65,64,0.25,0.63,'hit boom slam benturan pukulan'],
  ['Impacts','Soft thud','hit',0.24,56,0.1,0.57,'hit knock dull ketuk lembut'],
  ['Impacts','Wood knock','hit',0.19,240,0.44,0.49,'foley tap wood kayu ketukan'],
  ['Impacts','Glass tap','hit',0.22,1140,0.72,0.67,'glass clink foley kaca denting'],
  ['Impacts','Metal hit','hit',0.6,688,0.7,0.61,'steel clank impact logam pukulan'],
  ['Impacts','Sub drop','hit',1.05,39,0.06,0.91,'bass low boom drop dentuman rendah'],
  ['Impacts','Reverse hit','hit',0.74,82,0.19,0.57,'impact backward reverse balik benturan'],
  ['Risers','Air riser','rise',1.06,157,0.77,0.1,'rise wind buildup naik angin'],
  ['Risers','Bass riser','rise',0.94,51,0.18,0.75,'rise deep crescendo bass naik'],
  ['Risers','Spark riser','rise',0.78,563,0.66,0.45,'rise sparkle shimmer naik kilau'],
  ['Risers','Tension swell','rise',1.35,121,0.4,0.34,'rise suspense swell tegang naik'],
  ['Interface','Soft click','hit',0.085,308,0.52,0.61,'button tap ui klik tombol lembut'],
  ['Interface','Bright click','hit',0.093,780,0.85,0.54,'button tap ui klik tombol terang'],
  ['Interface','Bubble pop','hit',0.14,355,0.25,0.87,'bubble ui pop letup gelembung'],
  ['Interface','Switch on','hit',0.13,469,0.68,0.38,'toggle tap ui sakelar hidup'],
  ['Interface','Switch off','hit',0.12,193,0.6,0.38,'toggle tap ui sakelar mati'],
  ['Interface','Menu tick','hit',0.09,620,0.4,0.32,'select click menu pilihan klik'],
  ['Notifications','Soft notification','pulse',0.44,423,0.17,0.82,'alert message ping pesan notifikasi'],
  ['Notifications','Success chime','pulse',0.56,462,0.15,0.85,'confirm done correct sukses berhasil',1.5],
  ['Notifications','Error alert','pulse',0.32,183,0.77,0.83,'wrong failed alert kesalahan gagal',0.74],
  ['Notifications','Reminder bell','pulse',0.48,785,0.19,0.83,'alarm ring reminder pengingat bel',1.26],
  ['Notifications','Message ping','hit',0.25,882,0.18,0.75,'notification message ping pesan notifikasi'],
  ['Typing and devices','Camera shutter','pulse',0.32,337,0.9,0.27,'photo camera shutter kamera foto',0.68,8],
  ['Typing and devices','Clock tick','pulse',1.35,544,0.83,0.4,'watch time ticking jam detik',0.84,2],
  ['Transitions','Quick transition','sweep',0.3,335,0.65,0.28,'wipe motion swipe transisi sapuan'],
  ['Transitions','Logo sweep','sweep',0.78,254,0.37,0.51,'intro reveal ident logo pembuka'],
  ['Transitions','Tape stop','sweep',0.54,380,0.15,0.76,'rewind tape stop pita berhenti'],
  ['Transitions','Reverse sweep','sweep',0.69,124,0.59,0.3,'rewind whoosh reverse balik sapuan'],
  ['Glitch','Digital glitch','pulse',0.42,241,0.96,0.69,'broken digital noise gangguan digital',1.78,15],
  ['Glitch','Radio static','texture',0.72,74,0.97,0.03,'radio hiss noise bising statis'],
  ['Glitch','Vinyl crackle','texture',0.85,44,0.48,0.03,'vinyl record hiss piringan kresek'],
  ['Glitch','Data stutter','pulse',0.6,440,0.94,0.71,'digital broken stutter data tersendat',0.52,17],
  ['Nature','Gentle rain','texture',1.5,44,0.82,0.005,'rain weather drizzle hujan gerimis'],
  ['Nature','Howling wind','texture',1.7,68,0.39,0.31,'wind gust weather angin badai'],
  ['Nature','Sea wash','texture',1.82,38,0.69,0.01,'ocean waves surf laut ombak'],
  ['Nature','Crackling fire','texture',1.38,57,0.39,0.04,'fire campfire burning api unggun'],
  ['Rooms','Quiet room','texture',1.48,49,0.14,0.03,'background room tone suasana ruangan'],
  ['Rooms','Ventilation hum','texture',1.29,61,0.19,0.38,'room machine fan kipas dengung'],
  ['Rooms','Low drone','texture',1.72,38,0.06,0.63,'drone atmosphere hum dengung rendah'],
  ['Rooms','Heartbeat','pulse',1.35,53,0.08,0.75,'heart pulse rhythm detak jantung',0.81,2.2],
  ['Games','Coin pickup','pulse',0.27,686,0.18,0.86,'game money collect koin ambil',1.59],
  ['Games','Power up','rise',0.61,345,0.25,0.75,'arcade bonus level energi naik'],
  ['Games','Jump','rise',0.19,267,0.18,0.78,'arcade player jump lompat permainan'],
  ['Games','Game over','pulse',0.67,180,0.38,0.86,'arcade lose fail kalah tamat',0.57],
  ['Musical hits','Glass sting','hit',0.44,908,0.23,0.88,'logo ident stinger bunyi kaca'],
  ['Musical hits','Logo sting','pulse',0.66,336,0.23,0.83,'intro ident reveal musik pembuka',1.335],
  ['Musical hits','Bass accent','hit',0.38,49,0.15,0.88,'bass accent musical aksen rendah'],
  ['Musical hits','Soft mallet','hit',0.35,519,0.12,0.87,'mallet pluck percussion musik perkusi'],
]
const lengths = [
  ['short',0.58],['medium',0.84],['long',1.28],['very long',1.63],
  ['low',0.94],['high',0.92],['light',0.75],['strong',1.02],
]
for (const [index, [group,title,kind,time,pitch,brightness,tone,tags,interval=1.32,repeat=5]] of effects.entries()) {
  for (const [k,[label,stretch]] of lengths.entries()) {
    const family = { kind, pitch: pitch * (k === 4 ? 0.73 : k === 5 ? 1.34 : 1), brightness: brightness * (k === 6 ? 0.67 : k === 7 ? 1.13 : 1),
      tone, decay: time * (kind === 'pulse' ? 0.62 : 1.2), interval, repeat, reverse: title.startsWith('Reverse') }
    keep(title + ', ' + label, group, tags, shapeEffect(family, time * stretch, 1001 + index * 19 + k, k), 'hyperflow')
  }
}

const moods = [
  ['Calm',76,[0,5,9,7],[0,4,7,11],'calm gentle relaxing ambient tenang santai lembut'],
  ['Bright',113,[0,7,9,5],[0,4,7,12],'bright cheerful upbeat cheerful cerah riang semangat'],
  ['Focus',98,[0,3,8,5],[0,3,7,10],'focus study steady minimal fokus belajar kerja'],
  ['Cinematic',84,[0,8,3,10],[0,3,7,14],'film atmospheric dramatic cinematic sinematik dramatis'],
  ['Playful',130,[0,5,2,7],[0,4,7,9],'playful games bouncy fun ceria lucu permainan'],
  ['Tense',108,[0,1,8,5],[0,3,6,10],'suspense tension dark tense tegang gelap'],
  ['Warm',92,[0,4,5,7],[0,4,7,11],'warm mellow acoustic background hangat lembut'],
  ['Energetic',145,[0,7,3,5],[0,3,7,12],'energy fast beat upbeat cepat semangat ketukan'],
]
// Two of each mood. A null keeps the tempo of the others.
const titles = [
  ['First light',null,null,'Slow clouds',null],
  ['Day trip',null,null,'Color wheel',null],
  ['Marked page',null,null,'Desk light',null],
  ['Distant shore',null,'Dusk signal',null,null],
  ['Pocket parade',null,null,'Marble run',null],
  [null,null,'Low signal','After hours',null],
  ['Window seat',null,null,'Warm rain',null],
  ['Fast lane',null,null,'City circuit',null],
]
function bed(mood, variation, bpm, roots, chord) {
  const beat = 60 / bpm, n = Math.round(8 * beat * rate)
  const a = new Float32Array(n * 2)
  const r = random(901 + mood * 59 + variation)
  const root = 41 + (mood * 2 + variation * 3) % 11
  const hz = (note) => 440 * 2 ** ((note - 69) / 12)
  function note(at, beats, pitch, gain, pan, timbre) {
    const start = Math.round(at * beat * rate)
    const count = Math.round(beats * beat * rate)
    const f = hz(pitch)
    const rand = r() * tau
    const drum = timbre >= 3
    for (let j = 0; j < count; j++) {
      const t = j / rate, p = j / count
      const phase = tau * f * t
      const attack = Math.min(1, t * (timbre === 0 ? 10 : 350))
      const release = Math.min(1, (1 - p) * 8) * (timbre === 0 ? 1 : Math.exp(-p * (timbre === 2 ? 5 : 6.5)))
      let sig
      if (timbre === 3) sig = Math.sin(phase + Math.sin(t * 13) * 8 * Math.exp(-t * 22)) * 0.96 + (r() - 0.5) * 0.1
      else if (timbre === 4) sig = (r() - 0.5) * 1.1 + 0.25 * Math.sin(phase * 5.67)
      else sig = Math.sin(phase) + 0.35 * Math.sin(phase * (timbre === 2 ? 2.004 : 2.002) + rand) + 0.14 * Math.sin(phase * 3.01 + t * 2)
      const v = sig * attack * release * gain
      const i = ((start + j) % n) * 2
      a[i] += v * Math.sqrt((1 - pan) / 2)
      a[i + 1] += v * Math.sqrt((1 + pan) / 2)
      if (!drum) {
        const d = ((start + j + Math.round(rate * (0.027 + timbre * 0.013))) % n) * 2
        a[d] += v * 0.11 * (1 + pan)
        a[d + 1] += v * 0.11 * (1 - pan)
      }
    }
  }
  for (let bar = 0; bar < 4; bar++) {
    const home = root + roots[(bar + (variation % 2) * 2) % 4]
    note(bar * 2, 1.8, home - 7, 0.36, 0, 1)
    for (let i = 0; i < 3; i++) note(bar * 2 + i * 0.025, 2.33, home + 12 + chord[i], 0.115, (i - 1) * 0.7, 0)
    const steps = mood === 0 || mood === 3 ? [0.5, 1.5] : variation % 2 ? [0, 0.75, 1.5] : [0.25, 1.25, 1.75]
    for (const [i, at] of steps.entries()) {
      const degree = (i * (variation % 3 + 1) + bar + variation) % chord.length
      note(bar * 2 + at, 0.77, home + (mood === 5 ? 12 : 24) + chord[degree], 0.12, i % 2 ? -0.43 : 0.46, 2)
    }
    if (![0,3].includes(mood)) {
      note(bar * 2, 0.46, 30, mood === 7 ? 0.48 : 0.28, 0, 3)
      note(bar * 2 + 1, 0.25, 45, 0.14, -0.16, 4)
      note(bar * 2 + 1.5, 0.11, 58, 0.11, 0.25, 4)
    }
  }
  // Taper the wrap over 2 ms so an MP3 block boundary cannot click.
  for (let i = 0; i < n; i++) {
    const gain = Math.min(1, i / 88, (n - i - 1) / 88)
    a[i * 2] *= gain
    a[i * 2 + 1] *= gain
  }
  return a
}
for (const [mood, [label, tempo, roots, chord, tags]] of moods.entries()) {
  for (const [variation, title] of titles[mood].entries()) {
    if (!title) continue
    const bpm = tempo + (variation - 2) * 5
    keep(title, label + ' music', 'music loop bed underscore instrumental musik putaran ' + tags,
      bed(mood, variation, bpm, roots, chord), 'hyperflow', bpm)
  }
}

if (retro) {
  const { readFileSync } = await import('node:fs')
  const entries = JSON.parse(readFileSync(join(retro, 'retro.json'), 'utf8'))
  for (const entry of entries) {
    const pcm = encoder(['-loglevel','error','-i',join(retro,entry.file),'-f','f32le','-ar',String(rate),'-ac','1','pipe:1']).stdout
    const samples = Float32Array.from(new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4))
    let start = 0, end = samples.length
    while (start < end && Math.abs(samples[start]) < 0.006) start++
    while (end > start && Math.abs(samples[end - 1]) < 0.006) end--
    if (end - start < 700) continue
    const trimmed = samples.slice(start, end)
    for (let i = 0; i < trimmed.length; i++) trimmed[i] *= Math.min(1, i / 70, (trimmed.length - i - 1) / 130)
    keep(entry.title, 'Games', entry.tags, balance(trimmed), 'subspaceaudio')
  }
}
writeFileSync(join(out, 'sounds.json'), JSON.stringify(assets))
console.log(assets.length, 'sounds and music')
