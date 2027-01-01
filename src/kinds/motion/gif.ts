// Fixed 3:3:2 palette. GIF stores time in centiseconds, so carry rounding
// across frames. Compress each image on a worker with its own LZW dictionary.
function encoder() {
  onmessage = ({ data: { rgba, width, height, index, fps } }) => {
    const bytes: number[] = []
    const word = (n: number) => bytes.push(n & 255, n >> 8)
    if (!index) {
      bytes.push(71, 73, 70, 56, 57, 97)
      word(width)
      word(height)
      bytes.push(247, 0, 0)
      for (let i = 0; i < 256; i++) bytes.push(Math.round(((i >> 5) * 255) / 7), Math.round((((i >> 2) & 7) * 255) / 7), (i & 3) * 85)
      bytes.push(33, 255, 11, ...Array.from('NETSCAPE2.0', (c) => c.charCodeAt(0)), 3, 1, 0, 0, 0)
    }
    bytes.push(33, 249, 4, 0)
    word(Math.round(((index + 1) * 100) / fps) - Math.round((index * 100) / fps))
    bytes.push(0, 0, 44, 0, 0, 0, 0)
    word(width)
    word(height)
    bytes.push(0, 8)
    const dict = new Map<number, number>()
    let bits = 9,
      next = 258,
      buf = 0,
      count = 0,
      prev = -1,
      block = bytes.length
    bytes.push(0)
    function emit(code: number) {
      buf |= code << count
      count += bits
      while (count >= 8) {
        if (bytes[block] === 255) {
          block = bytes.length
          bytes.push(0)
        }
        bytes.push(buf & 255)
        bytes[block]++
        count -= 8
        buf >>>= 8
      }
    }
    emit(256)
    for (let i = 0; i < rgba.length; i += 4) {
      const pixel = (rgba[i] & 224) | ((rgba[i + 1] & 224) >> 3) | (rgba[i + 2] >> 6)
      if (prev < 0) {
        prev = pixel
        continue
      }
      const key = prev * 256 + pixel,
        known = dict.get(key)
      if (known !== undefined) {
        prev = known
        continue
      }
      emit(prev)
      if (next === 1 << bits && bits < 12) bits++
      if (next < 4096) dict.set(key, next++)
      else {
        emit(256)
        bits = 9
        next = 258
        dict.clear()
      }
      prev = pixel
    }
    emit(prev)
    if (next === 1 << bits && bits < 12) bits++
    emit(257)
    if (count) {
      bits = 8 - count
      emit(0)
    }
    bytes.push(0)
    const part = new Uint8Array(bytes)
    postMessage(part, { transfer: [part.buffer] })
  }
}
export class Gif {
  private url = URL.createObjectURL(new Blob(['(' + encoder.toString() + ')()'], { type: 'text/javascript' }))
  private worker = new Worker(this.url)
  private parts: BlobPart[] = []
  async add(canvas: HTMLCanvasElement, index: number, fps: number) {
    const { width, height } = canvas,
      rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
    await new Promise<void>((resolve, reject) => {
      this.worker.onmessage = (e) => {
        this.parts.push(e.data)
        resolve()
      }
      this.worker.onerror = (e) => reject(Error(e.message))
      this.worker.postMessage({ rgba, width, height, index, fps }, [rgba.buffer])
    })
  }
  finish() {
    return new Blob([...this.parts, new Uint8Array([59])], { type: 'image/gif' })
  }
  close() {
    this.worker.terminate()
    URL.revokeObjectURL(this.url)
  }
}
