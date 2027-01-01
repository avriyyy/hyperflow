// The binary format of Figma: a schema followed by a message that uses it.
// The schema comes from the clipboard, so it is only ever read as data here.
const builtin = [
  'bool',
  'byte',
  'int',
  'uint',
  'float',
  'string',
  'int64',
  'uint64',
] as const
type Builtin = (typeof builtin)[number]
type Field = {
  name: string
  type: Builtin | number
  array: boolean
  id: number
}
type Definition = {
  name: string
  kind: 'enum' | 'struct' | 'message'
  fields: Field[]
  byId: Map<number, Field>
  byName: Map<string, Field>
}
export type Schema = Definition[]
export type Message = Record<string, unknown>
const kinds = ['enum', 'struct', 'message'] as const
const scratch = new DataView(new ArrayBuffer(4))
const utf8 = new TextDecoder()

class Reader {
  at = 0
  bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
  byte() {
    if (this.at >= this.bytes.length) throw Error('Unexpected end of data.')
    return this.bytes[this.at++]
  }
  uint() {
    let value = 0
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = this.byte()
      value |= (byte & 127) << shift
      if (!(byte & 128)) break
    }
    return value >>> 0
  }
  int() {
    const value = this.uint()
    return value & 1 ? ~(value >>> 1) : value >>> 1
  }
  uint64() {
    let value = 0n
    for (let shift = 0n; ; shift += 7n) {
      const byte = this.byte()
      if (shift === 56n) return value | (BigInt(byte) << shift)
      value |= BigInt(byte & 127) << shift
      if (!(byte & 128)) return value
    }
  }
  float() {
    const first = this.byte()
    if (!first) return 0
    const bits =
      first | (this.byte() << 8) | (this.byte() << 16) | (this.byte() << 24)
    scratch.setInt32(0, (bits << 23) | (bits >>> 9))
    return scratch.getFloat32(0)
  }
  string() {
    const end = this.bytes.indexOf(0, this.at)
    if (end < 0) throw Error('Unexpected end of data.')
    const value = utf8.decode(this.bytes.subarray(this.at, end))
    this.at = end + 1
    return value
  }
}
const define = (
  name: string,
  kind: Definition['kind'],
  fields: Field[],
): Definition => ({
  name,
  kind,
  fields,
  byId: new Map(fields.map((f) => [f.id, f])),
  byName: new Map(fields.map((f) => [f.name, f])),
})
export function readSchema(bytes: Uint8Array): Schema {
  const r = new Reader(bytes)
  const count = r.uint()
  if (count > 5000) throw Error('Unknown format.')
  return Array.from({ length: count }, () => {
    const name = r.string(),
      kind = kinds[r.byte()],
      size = r.uint()
    if (!kind || size > 5000) throw Error('Unknown format.')
    const fields = Array.from({ length: size }, (): Field => {
      const name = r.string(),
        type = r.int(),
        array = !!(r.byte() & 1),
        id = r.uint()
      if (type >= count || type < -builtin.length) throw Error('Unknown format.')
      return { name, type: type < 0 ? builtin[~type] : type, array, id }
    })
    return define(name, kind, fields)
  })
}
export function readMessage(
  schema: Schema,
  root: string,
  bytes: Uint8Array,
): Message {
  const r = new Reader(bytes)
  function value(type: Field['type'], depth: number): unknown {
    if (typeof type === 'string')
      return type === 'bool'
        ? !!r.byte()
        : type === 'byte'
          ? r.byte()
          : type === 'int64'
            ? ((v) => (v & 1n ? ~(v >> 1n) : v >> 1n))(r.uint64())
            : r[type]()
    const d = schema[type]
    if (d.kind === 'enum') {
      const id = r.uint()
      return d.byId.get(id)?.name ?? id
    }
    if (depth > 60) throw Error('Unknown format.')
    const result: Message = Object.create(null)
    if (d.kind === 'struct')
      for (const f of d.fields) result[f.name] = one(f, depth)
    else
      for (let id = r.uint(); id; id = r.uint()) {
        const f = d.byId.get(id)
        if (!f) throw Error('Unknown format.')
        result[f.name] = one(f, depth)
      }
    return result
  }
  function one(f: Field, depth: number) {
    if (!f.array) return value(f.type, depth + 1)
    const size = r.uint()
    if (size > bytes.length) throw Error('Unknown format.')
    if (f.type === 'byte') {
      const part = bytes.slice(r.at, r.at + size)
      r.at += size
      return part
    }
    return Array.from({ length: size }, () => value(f.type, depth + 1))
  }
  const index = schema.findIndex((d) => d.name === root)
  if (index < 0) throw Error('Unknown format.')
  return value(index, 0) as Message
}

class Writer {
  bytes = new Uint8Array(1 << 14)
  at = 0
  byte(value: number) {
    if (this.at === this.bytes.length) this.grow(1)
    this.bytes[this.at++] = value
  }
  grow(extra: number) {
    const next = new Uint8Array(
      Math.max(this.bytes.length * 2, this.at + extra),
    )
    next.set(this.bytes)
    this.bytes = next
  }
  raw(part: Uint8Array) {
    if (this.at + part.length > this.bytes.length) this.grow(part.length)
    this.bytes.set(part, this.at)
    this.at += part.length
  }
  uint(value: number) {
    value >>>= 0
    while (value > 127) {
      this.byte((value & 127) | 128)
      value >>>= 7
    }
    this.byte(value)
  }
  int(value: number) {
    this.uint((value << 1) ^ (value >> 31))
  }
  uint64(value: bigint) {
    for (let k = 0; k < 8 && value > 127n; k++) {
      this.byte(Number(value & 127n) | 128)
      value >>= 7n
    }
    this.byte(Number(value))
  }
  float(value: number) {
    scratch.setFloat32(0, value)
    const raw = scratch.getInt32(0),
      bits = (raw >>> 23) | (raw << 9)
    // Zero and values too small for a normal float take one byte.
    if (!(bits & 255)) return this.byte(0)
    for (const shift of [0, 8, 16, 24]) this.byte((bits >>> shift) & 255)
  }
  string(value: string) {
    this.raw(new TextEncoder().encode(value.replace(/\0/g, '')))
    this.byte(0)
  }
}
export function writeSchema(schema: Schema) {
  const w = new Writer()
  w.uint(schema.length)
  for (const d of schema) {
    w.string(d.name)
    w.byte(kinds.indexOf(d.kind))
    w.uint(d.fields.length)
    for (const f of d.fields) {
      w.string(f.name)
      w.int(typeof f.type === 'string' ? ~builtin.indexOf(f.type) : f.type)
      w.byte(Number(f.array))
      w.uint(f.id)
    }
  }
  return w.bytes.slice(0, w.at)
}
export function writeMessage(schema: Schema, root: string, message: Message) {
  const w = new Writer()
  function value(type: Field['type'], v: unknown, path: string) {
    if (typeof type === 'string') {
      if (type === 'bool') w.byte(Number(v))
      else if (type === 'byte') w.byte(v as number)
      else if (type === 'string') w.string(v as string)
      else if (type === 'uint64') w.uint64(v as bigint)
      else if (type === 'int64')
        w.uint64(BigInt.asUintN(64, ((v as bigint) << 1n) ^ ((v as bigint) >> 63n)))
      else w[type](v as number)
      return
    }
    const d = schema[type]
    if (d.kind === 'enum') {
      const f = d.byName.get(v as string)
      if (!f) throw Error('Unknown value ' + v + ' for ' + path)
      return w.uint(f.id)
    }
    const source = v as Message
    if (d.kind === 'struct') {
      for (const f of d.fields) one(f, source[f.name], path + '.' + f.name)
      return
    }
    for (const key of Object.keys(source))
      if (source[key] !== undefined && !d.byName.has(key))
        throw Error('Unknown field ' + path + '.' + key)
    for (const f of d.fields)
      if (source[f.name] !== undefined) {
        w.uint(f.id)
        one(f, source[f.name], path + '.' + f.name)
      }
    w.byte(0)
  }
  function one(f: Field, v: unknown, path: string) {
    if (v === undefined) throw Error('Missing ' + path)
    if (!f.array) return value(f.type, v, path)
    const list = v as ArrayLike<unknown>
    w.uint(list.length)
    if (f.type === 'byte') w.raw(list as Uint8Array)
    else for (let k = 0; k < list.length; k++) value(f.type, list[k], path)
  }
  value(
    schema.findIndex((d) => d.name === root),
    message,
    root,
  )
  return w.bytes.slice(0, w.at)
}

// Reads a schema written as text: a name, a kind, then id:name:type.
// Continued lines start with spaces.
export function parseSchema(source: string): Schema {
  const rows = source
    .trim()
    .replace(/\n +/g, ' ')
    .split('\n')
    .map((row) => row.split(' '))
  const index = new Map(rows.map(([name], k) => [name, k]))
  return rows.map(([name, kind, ...fields]) =>
    define(
      name,
      kind as Definition['kind'],
      fields.map((field) => {
        const [id, name, type = 'bool'] = field.split(':')
        const array = type.endsWith('*'),
          plain = array ? type.slice(0, -1) : type
        return {
          id: Number(id),
          name,
          array,
          type: index.get(plain) ?? (plain as Builtin),
        }
      }),
    ),
  )
}
