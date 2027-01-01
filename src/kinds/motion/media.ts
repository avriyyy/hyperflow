import { many, newId, type Edit, type Item } from '../../work/model'
import type { WorkFile } from '../../work/file'
import { clamp, keyed, span, type Project } from './timeline'
import type { Layer, Media } from './schema'

export function event(el: HTMLMediaElement, name: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      el.removeEventListener(name, ok)
      el.removeEventListener('error', fail)
      signal?.removeEventListener('abort', abort)
      clearTimeout(timer)
    }
    const ok = () => {
        done()
        resolve()
      },
      fail = () => {
        done()
        reject(Error('Cannot read this clip. Check the media format.'))
      }
    const abort = () => {
      done()
      reject(signal!.reason)
    }
    const timer = setTimeout(fail, 6000)
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    el.addEventListener(name, ok)
    el.addEventListener('error', fail)
  })
}
export async function importMedia(file: File, title = file.name) {
  if (file.size > 9_000_000) throw Error('Choose a clip under 9 MB. The workspace currently stores media inside the file.')
  if (!/^(audio|video)\/[\w.+-]+$/.test(file.type)) throw Error('Choose audio or video.')
  const video = document.createElement('video'),
    url = URL.createObjectURL(file)
  let seconds
  try {
    video.src = url
    await event(video, 'loadedmetadata')
    seconds = video.duration
    if (!Number.isFinite(seconds) || seconds > 86400) throw Error('Cannot read clip length.')
  } finally {
    URL.revokeObjectURL(url)
  }
  const id = newId(),
    bytes = new Uint8Array(await file.arrayBuffer()),
    name = title.slice(0, 200)
  const edits: Edit[] = [{ id, data: { type: 'media', name, at: 'Zy', mime: file.type, seconds } }]
  many(Math.ceil(bytes.length / 210000)).forEach((at, k) => {
    const part = bytes.subarray(k * 210000, (k + 1) * 210000)
    let s = ''
    for (let j = 0; j < part.length; j += 30000) s += String.fromCharCode(...part.subarray(j, j + 30000))
    edits.push({ id: newId(), data: { type: 'chunk', in: id, at, bytes: btoa(s) } })
  })
  return { id, edits, seconds, name }
}
export function mediaBytes(file: Pick<WorkFile, 'get' | 'in'>, id: string) {
  const media = file.get(id) as Media | undefined
  if (media?.type !== 'media') throw Error('Missing media.')
  return new Blob(
    file.in(id).map((i) => Uint8Array.from(atob(String(i.bytes)), (c) => c.charCodeAt(0))),
    { type: media.mime },
  )
}
const sounds = new WeakMap<Item, Promise<AudioBuffer>>()
export function sound(file: WorkFile, id: string) {
  const item = file.get(id)
  if (!item) throw Error('Missing audio.')
  if (!sounds.has(item))
    sounds.set(
      item,
      mediaBytes(file, id)
        .arrayBuffer()
        .then((data) => new OfflineAudioContext(1, 1, 48000).decodeAudioData(data)),
    )
  return sounds.get(item)!
}
const reversed = new WeakMap<AudioBuffer, AudioBuffer>()
function backwards(ctx: OfflineAudioContext, sound: AudioBuffer) {
  const old = reversed.get(sound)
  if (old) return old
  const buffer = ctx.createBuffer(sound.numberOfChannels, sound.length, sound.sampleRate)
  for (let i = 0; i < sound.numberOfChannels; i++) {
    const from = sound.getChannelData(i), to = buffer.getChannelData(i)
    for (let j = 0; j < from.length; j++) to[j] = from[from.length - 1 - j]
  }
  reversed.set(sound, buffer)
  return buffer
}

export function limitMix(buffer: AudioBuffer, ceiling = .98) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  let gain = 1
  const release = Math.exp(-1 / (buffer.sampleRate * .055))
  for (let i = 0; i < buffer.length; i++) {
    let peak = 0
    for (const samples of channels) peak = Math.max(peak, Math.abs(samples[i]))
    gain = Math.min(1 - (1 - gain) * release, ceiling / Math.max(ceiling, peak))
    if (gain < 1) for (const samples of channels) samples[i] *= gain
  }
  return buffer
}

export async function mix(file: WorkFile, p: Project) {
  if (!p.audio.length) return
  return renderMix(p, (id) => sound(file, id))
}

function fades(track: Layer, len: number, fps: number) {
  const fadeIn = Math.min(len, (track.fadeIn ?? 0) / fps)
  const fadeOut = Math.min(len - fadeIn, (track.fadeOut ?? 0) / fps)
  return [fadeIn, fadeOut]
}

function volumeAt(track: Layer, t: number, len: number, fps: number) {
  const [fadeIn, fadeOut] = fades(track, len, fps)
  const f = Math.min(fadeIn ? clamp(t / fadeIn) : 1, fadeOut ? clamp((len - t) / fadeOut) : 1)
  const keys = track.volumeKeys
  return f * (keys?.length ? clamp(keyed(keys, t * fps), 4) : track.volume ?? 1)
}

export async function renderMix(p: Project, load: (id: string) => Promise<AudioBuffer>) {
  const rate = 48000, fps = p.film.fps, duration = p.total / fps
  if (!duration || !p.audio.length) return
  if (duration > 600) throw Error('Offline sound is limited to ten minutes.')
  const ctx = new OfflineAudioContext(2, Math.ceil(rate * duration), rate)
  const tracks = await Promise.all(p.audio.filter((l) => (l.start ?? 0) < p.total).map(async (track) => {
    const source = await load(track.media!), from = (track.start ?? 0) / fps, speed = track.speed ?? 1
    const offset = (track.trim ?? 0) / fps
    const len = Math.min(span(track, p.total) / fps, duration - from, track.loopAudio ? Infinity : (source.duration - offset) / speed)
    return { track, source, from, len, speed, offset }
  }))
  const controlRate = 120
  const ducking = tracks.some(({ track }) => track.role === 'music' && track.duck)
  const activity = ducking ? new Float32Array(Math.ceil(duration * controlRate) + 1) : undefined
  if (activity) {
    for (const { track, source, from, len, speed, offset } of tracks) {
      if (track.role !== 'voice' || len <= 0) continue
      const samples = Array.from({ length: source.numberOfChannels }, (_, i) => source.getChannelData(i))
      for (let i = Math.ceil(from * controlRate); i < (from + len) * controlRate; i++) {
        const t = i / controlRate - from
        const gain = volumeAt(track, t, len, fps)
        if (!gain) continue
        const count = Math.max(1, Math.floor(source.sampleRate * speed / controlRate / 8))
        let power = 0
        for (let j = 0; j < count; j++) {
          let index = Math.floor((offset + t * speed) * source.sampleRate) + j * 8
          if (track.loopAudio) index %= source.length
          if (track.reverse) index = source.length - 1 - index
          for (const channel of samples) power += (channel[index] ?? 0) ** 2
        }
        const rms = Math.sqrt(power / (count * samples.length)) * gain
        activity[i] = Math.max(activity[i], clamp((rms - .007) / .036))
      }
    }
    const lookahead = Math.round(.06 * controlRate)
    const release = Math.exp(-1 / (.12 * controlRate))
    let envelope = 0
    for (let i = 0; i < activity.length; i++) {
      envelope = Math.max(envelope * release, activity[i + lookahead] ?? 0)
      activity[i] = envelope
    }
  }
  for (const { track, source, from, len, speed, offset } of tracks) {
    if (len <= 0) continue
    const node = ctx.createBufferSource(), gain = ctx.createGain()
    node.buffer = track.reverse ? backwards(ctx, source) : source
    node.playbackRate.value = speed
    node.loop = !!track.loopAudio
    const [fadeIn, fadeOut] = fades(track, len, fps)
    const keys = track.volumeKeys
    const duck = track.role === 'music' ? track.duck ?? 0 : 0
    const level = (t: number) => {
      const at = (from + t) * controlRate, i = Math.floor(at)
      const speaking = activity ? (activity[i] ?? 0) * (1 - (at - i)) + (activity[i + 1] ?? 0) * (at - i) : 0
      return volumeAt(track, t, len, fps) * (1 - duck * speaking)
    }
    gain.gain.setValueAtTime(level(0), from)
    const times = new Set([len, fadeIn, len - fadeOut])
    if (keys?.length || duck) {
      for (let t = 1 / controlRate; t < len; t += 1 / controlRate) times.add(t)
      for (const k of keys ?? []) if (k.frame/fps < len) times.add(k.frame/fps)
    }
    for (const t of [...times].sort((a,b)=>a-b)) if (t>0) gain.gain.linearRampToValueAtTime(level(t), from + t)
    let out: AudioNode = gain
    for (const [type, frequency, amount] of [['lowshelf',180,track.low],['peaking',1050,track.mid],['highshelf',4500,track.high]] as const) {
      if (!amount) continue
      const eq = ctx.createBiquadFilter()
      eq.type = type
      eq.frequency.value = frequency
      eq.Q.value = .75
      eq.gain.value = amount
      out.connect(eq)
      out = eq
    }
    node.connect(gain)
    out.connect(ctx.destination)
    node.start(from, offset % source.duration)
    node.stop(from + len)
  }
  return limitMix(await ctx.startRendering())
}

export function beats(buffer: AudioBuffer) {
  const rate = buffer.sampleRate, hop = Math.round(rate * .0125), data = buffer.getChannelData(0)
  const flux: number[] = []
  let base = 0, low = 0
  for (let i = 0; i + hop <= data.length; i += hop) {
    let energy = 0
    for (let j = i; j < i + hop; j++) {
      low += (data[j] - low) * Math.min(1, 2 * Math.PI * 155 / rate)
      energy += low * low
    }
    energy = Math.sqrt(energy / hop)
    flux.push(Math.max(0, energy - base * 1.06))
    base += (energy - base) * .3
  }
  const peaks: number[] = []
  let floor = 0
  for (let i = 0; i < flux.length - 1; i++) {
    const hit = flux[i]
    if (hit >= (flux[i-1] ?? 0) && hit > flux[i+1] && hit > Math.max(.006,floor*2.2) && i * hop / rate - (peaks.at(-1) ?? -1) >= .22) peaks.push(i * hop / rate)
    floor += (hit - floor) * .045
  }
  return peaks
}
