import type { WorkFile } from '../../work/file'
import { tools } from '../../work/draw'
import { project } from './timeline'
import { mix } from './media'
import { Renderer } from './renderer'
import { archive } from './files'
import { Gif } from './gif'

export function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Cannot encode this frame.'))), 'image/png'))
}
export async function render(
  file: WorkFile,
  format: string,
  frame: number,
  signal: AbortSignal,
  progress: (n: number) => void,
  note: (s: string) => void,
) {
  const items = new Map(file.items),
    p = project(items),
    { w, h, fps } = p.film
  if (!p.total) throw Error('Add a scene first.')
  const renderer = new Renderer(file),
    canvas = document.createElement('canvas')
  renderer.patient = true
  let last = performance.now()
  const draw = async (f: number) => {
    signal.throwIfAborted()
    await renderer.draw(canvas, p, f, true)
    if (performance.now() - last > 18) {
      progress(Math.min(0.99, (f + 1) / p.total))
      await new Promise((resolve) => setTimeout(resolve, 0))
      last = performance.now()
    }
    signal.throwIfAborted()
  }
  const stop = () => renderer.close()
  signal.addEventListener('abort', stop)
  try {
    if (format === 'png') {
      await draw(frame)
      return { data: await png(canvas), ext: 'png' }
    }
    if (format === 'gif') {
      note('GIF has 256 colors and no audio. Timing rounds to hundredths of a second.')
      const gif = new Gif()
      try {
        for (let i = 0; i < p.total; i++) {
          await draw(i)
          await gif.add(canvas, i, fps)
        }
        return { data: gif.finish(), ext: 'gif' }
      } finally {
        gif.close()
      }
    }
    const m = await import('mediabunny')
    const audio = await mix(file, p)
    const options = { width: w, height: h, frameRate: fps, quality: m.QUALITY_HIGH }
    const supports = async (mp4: boolean) =>
      (await m.canEncodeVideo(mp4 ? 'avc' : 'vp9', options)) &&
      (!audio || (await m.canEncodeAudio(mp4 ? 'aac' : 'opus', { sampleRate: 48000, numberOfChannels: 2 })))
    const mp4 = format !== 'webm' && (await supports(true))
    if (!mp4) {
      if (!(await supports(false)))
        throw Error('No compatible video encoder for this size and sound. Try an even frame size or export GIF or PNG.')
      if (format === 'mp4') note('H.264 or AAC is unavailable here. Exporting WebM with VP9 and Opus instead.')
    }
    const ext = mp4 ? 'mp4' : 'webm'
    const output = new m.Output({ target: new m.BufferTarget(), format: mp4 ? new m.Mp4OutputFormat() : new m.WebMOutputFormat() })
    canvas.width = w
    canvas.height = h
    const video = new m.CanvasSource(canvas, { codec: mp4 ? 'avc' : 'vp9', quality: m.QUALITY_HIGH })
    output.addVideoTrack(video, { frameRate: fps })
    const sound = audio && new m.AudioBufferSource({ codec: mp4 ? 'aac' : 'opus', quality: m.QUALITY_HIGH })
    if (sound) output.addAudioTrack(sound)
    await output.start()
    try {
      const encode = async () => {
        for (let i = 0; i < p.total; i++) {
          await draw(i)
          await video.add(i / fps, 1 / fps)
        }
        video.close()
      }
      await Promise.all([encode(), audio && sound ? sound.add(audio).then(() => sound.close()) : undefined])
      signal.throwIfAborted()
      await output.finalize()
    } catch (e) {
      await output.cancel().catch(() => {})
      throw e
    }
    const data = new Uint8Array(output.target.buffer!)
    if (format !== 'zip') return { data, ext }
    const zip = await archive(
      items,
      {
        name: file.about.name,
        tools: tools((id) => file.picture(id)),
        async picture(id) {
          const r = await fetch(file.picture(id))
          if (!r.ok) return
          return {
            bytes: new Uint8Array(await r.arrayBuffer()),
            type: r.headers.get('content-type')?.includes('svg') ? 'image/svg+xml' : 'image/png',
          }
        },
      },
      { data, ext },
    )
    if (zip.notes.length) note(zip.notes.join(' '))
    return { data: zip.data, ext: 'zip' }
  } finally {
    signal.removeEventListener('abort', stop)
    renderer.close()
  }
}
