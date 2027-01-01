// esp_cosim.proto uses only varints and length-delimited fields on these buses.
type Value = number | Uint8Array | undefined
export function message(...fields: [number, Value][]) {
  const bytes: number[] = []
  function put(n: number) {
    while (n >= 128) {
      bytes.push((n & 127) | 128)
      n = Math.floor(n / 128)
    }
    bytes.push(n)
  }
  for (const [key, value] of fields) {
    if (value === undefined) continue
    if (typeof value === 'number') {
      put(key * 8)
      put(value)
    } else {
      put(key * 8 + 2)
      put(value.length)
      for (const byte of value) bytes.push(byte)
    }
  }
  return Uint8Array.from(bytes)
}

const empty = new Uint8Array()
export function decode(bytes: Uint8Array) {
  const numbers: number[] = [], data: Uint8Array[] = []
  let i = 0
  function take() {
    let n = 0, base = 1
    while (i < bytes.length) {
      const b = bytes[i++]
      n += (b & 127) * base
      if (b < 128) return n
      base *= 128
    }
    throw new Error('Incomplete message from esp-emu.')
  }
  while (i < bytes.length) {
    const tag = take(), key = tag >> 3
    if (!(tag & 7)) numbers[key] = take()
    else if ((tag & 7) === 2) {
      const size = take()
      data[key] = bytes.subarray(i, i + size)
      i += size
    } else throw new Error('Unknown message format from esp-emu.')
  }
  return {
    number: (key: number) => numbers[key] ?? 0,
    bytes: (key: number) => data[key] ?? empty,
    has: (key: number) => data[key] !== undefined,
  }
}
