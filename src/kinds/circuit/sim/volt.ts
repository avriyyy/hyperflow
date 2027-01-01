import type { Change, Element, MakeVolt } from './types'

const leak = 1e-12
const cacheSize = 8
const junctionLimit = Math.exp(8)
const finite = (n: number, fallback = 0) => (Number.isFinite(n) ? n : fallback)
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, finite(n)))
const resistance = (n: number) => limit(finite(n, 1e12), 1e-5, 1e12)

type Node = {
  value: number
  held: boolean
  rail: boolean
  soft: boolean
  ground: boolean
  load: number
  queued: boolean
  drive: number
  sources: Part[]
  dependents: Island[]
  index: number
  island?: Island
}
type Part = {
  data: Element
  a: Node
  b: Node
  c: Node
  x: number
  y: number
  z: number
  branch: number
  key: number
  index: number
  railA: number
  railB: number
  railC: number
  amps: number
  next: number
  nextBase: number
  memory: number
  island?: Island
}

function railOf(part: Part) {
  const { data, a, b } = part
  if (data.is !== 'source' || data.open || data.ohms >= 1 || a === b) return
  return a.ground ? b : b.ground ? a : undefined
}

function reactive(part: Part) {
  return part.data.is === 'capacitor' || part.data.is === 'inductor'
}

function clean(data: Element) {
  if ('ohms' in data) data.ohms = resistance(data.ohms)
  switch (data.is) {
    case 'source':
      data.volts = limit(data.volts, -1e6, 1e6)
      break
    case 'capacitor':
      data.farads = limit(data.farads, 0, 1e9)
      break
    case 'inductor':
      data.henries = limit(data.henries, 1e-12, 1e9)
      break
    case 'diode':
      data.drop = limit(data.drop, 0.05, 1e6)
      data.at = limit(data.at, 1e-12, 1e3)
      if (data.zener !== undefined) data.zener = limit(data.zener, 0.05, 1e6)
      break
    case 'npn':
    case 'pnp':
      data.gain = limit(data.gain, 1, 1e5)
      break
    case 'nmos':
    case 'pmos':
      data.threshold = limit(data.threshold, 0, 1e6)
      break
  }
}

function linear(matrix: Float64Array, rhs: Float64Array, n: number) {
  for (let j = 0; j < n; j++) {
    let pivot = j
    for (let i = j + 1; i < n; i++) if (Math.abs(matrix[i * n + j]) > Math.abs(matrix[pivot * n + j])) pivot = i
    if (pivot !== j) {
      for (let k = j; k < n; k++) {
        const value = matrix[j * n + k]
        matrix[j * n + k] = matrix[pivot * n + k]
        matrix[pivot * n + k] = value
      }
      const value = rhs[j]
      rhs[j] = rhs[pivot]
      rhs[pivot] = value
    }
    const diagonal = matrix[j * n + j]
    if (!Number.isFinite(diagonal) || Math.abs(diagonal) < 1e-20) return false
    for (let i = j + 1; i < n; i++) {
      const entry = matrix[i * n + j]
      if (entry === 0) continue
      const scale = entry / diagonal
      for (let k = j + 1; k < n; k++) matrix[i * n + k] -= scale * matrix[j * n + k]
      rhs[i] -= scale * rhs[j]
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    let value = rhs[i]
    for (let j = i + 1; j < n; j++) value -= matrix[i * n + j] * rhs[j]
    rhs[i] = value / matrix[i * n + i]
    if (!Number.isFinite(rhs[i])) return false
  }
  return true
}

function junctionStep(volts: number, delta: number, drop: number) {
  return delta > 0 ? Math.max(0.35, drop + 0.2 - volts) / delta : 1
}

type RailQueue = { list: Node[]; count: number }

function loadRail(rail: Node, change: number, queue: RailQueue) {
  rail.load += change
  if (!rail.queued && Math.abs(rail.load) > 0.001 * rail.drive) {
    rail.queued = true
    queue.list[queue.count++] = rail
  }
}

type Result = { key: Float64Array; values: Float64Array; loads: Float64Array }

class Island {
  dirty = true
  readonly dynamic: boolean
  readonly nodes: Node[]
  readonly parts: Part[]
  readonly rails: RailQueue
  readonly boundary: Node[]
  readonly loads: Float64Array
  readonly nextLoads: Float64Array
  readonly n: number
  readonly matrix: Float64Array
  readonly flow: Float64Array
  readonly delta: Float64Array
  readonly point: Float64Array
  readonly last: Float64Array
  readonly retry: Float64Array
  readonly seen: Uint8Array
  readonly key: Float64Array
  readonly boundaryKey: number
  readonly cache: Result[]
  active?: Result
  used = 0
  cursor = 0
  previous = 0
  peak = 0
  jacobian = false
  nonlinear = false

  constructor(nodes: Node[], parts: Part[], rails: RailQueue) {
    this.nodes = nodes
    this.parts = parts
    this.rails = rails
    nodes.forEach((node, i) => {
      node.index = i
      node.island = this
    })
    let n = nodes.length
    let keys = 0
    const boundary = new Map<Node, number>()
    function railIndex(node: Node) {
      if (!node.rail) return -1
      if (!boundary.has(node)) boundary.set(node, boundary.size)
      return boundary.get(node)!
    }
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]
      part.island = this
      part.index = i
      part.railA = railIndex(part.a)
      part.railB = railIndex(part.b)
      part.railC = railIndex(part.c)
      part.x = part.a.index
      part.y = part.b.index
      part.z = part.c.index
      part.branch = part.data.is === 'capacitor' && part.a !== part.b ? n++ : -1
      part.key = keys
      switch (part.data.is) {
        case 'source':
          keys += 2
          break
        case 'switch':
        case 'resistor':
        case 'nmos':
        case 'pmos':
          keys++
          break
      }
      switch (part.data.is) {
        case 'diode':
        case 'npn':
        case 'pnp':
        case 'nmos':
        case 'pmos':
          this.nonlinear = true
      }
    }
    this.boundary = [...boundary.keys()]
    this.loads = new Float64Array(boundary.size)
    this.nextLoads = new Float64Array(boundary.size)
    this.dynamic = parts.some(reactive)
    this.n = n
    this.matrix = new Float64Array(n * n)
    this.flow = new Float64Array(n)
    this.delta = new Float64Array(n)
    this.point = new Float64Array(n)
    this.last = new Float64Array(n)
    this.retry = new Float64Array(n)
    this.seen = new Uint8Array(nodes.length)
    this.boundaryKey = keys
    this.key = new Float64Array(keys + boundary.size)
    if (!this.dynamic) {
      for (const part of parts) this.state(part)
      this.boundaryState()
    }
    for (const node of this.boundary) node.dependents.push(this)
    this.cache = this.dynamic
      ? []
      : Array.from({ length: cacheSize }, () => ({
          key: new Float64Array(this.key.length),
          values: new Float64Array(2 * nodes.length + parts.length),
          loads: new Float64Array(boundary.size),
        }))
  }

  state({ data, key }: Part) {
    switch (data.is) {
      case 'source':
        this.key[key] = data.open ? 0 : 1 / data.ohms
        this.key[key + 1] = data.open ? 0 : data.volts
        break
      case 'switch':
        this.key[key] = Number(data.closed)
        break
      case 'resistor':
      case 'nmos':
      case 'pmos':
        this.key[key] = data.ohms
        break
    }
  }

  boundaryState() {
    for (let i = 0; i < this.boundary.length; i++) this.key[this.boundaryKey + i] = this.boundary[i].value
  }

  publishLoads(loads: Float64Array) {
    for (let i = 0; i < loads.length; i++) {
      const change = loads[i] - this.loads[i]
      if (change) {
        loadRail(this.boundary[i], change, this.rails)
        this.loads[i] = loads[i]
      }
    }
  }

  recall() {
    let index = this.previous + 1
    for (let i = 0; i < this.used; i++, index++) {
      if (index === this.used) index = 0
      const entry = this.cache[index],
        key = entry.key
      let j = 0
      while (j < key.length && key[j] === this.key[j]) j++
      if (j !== key.length) continue
      this.previous = index
      this.active = entry
      if (this.boundary.length) this.publishLoads(entry.loads)
      return true
    }
    return false
  }

  remember() {
    const entry = this.cache[this.cursor]
    this.active = entry
    entry.key.set(this.key)
    if (this.boundary.length) entry.loads.set(this.loads)
    this.previous = this.cursor
    this.used = Math.min(this.used + 1, cacheSize)
    this.cursor = (this.cursor + 1) % cacheSize
    let i = 0
    for (const node of this.nodes) {
      entry.values[i++] = node.value
      entry.values[i++] = Number(node.held)
    }
    for (const part of this.parts) entry.values[i++] = part.amps
  }

  value(node: Node) {
    return this.active ? this.active.values[2 * node.index] : node.value
  }

  volts(node: Node) {
    if (this.active) return this.active.values[2 * node.index + 1] ? this.active.values[2 * node.index] : undefined
    return node.held ? node.value : undefined
  }

  amps(part: Part) {
    return this.active ? this.active.values[2 * this.nodes.length + part.index] : part.amps
  }

  add(row: number, col: number, value: number) {
    if (row >= 0 && col >= 0) this.matrix[row * this.n + col] += value
  }

  slope(a: number, b: number, x: number, y: number, g: number) {
    if (a === b || x === y) return
    this.add(a, x, g)
    this.add(a, y, -g)
    this.add(b, x, -g)
    this.add(b, y, g)
  }

  stamp(a: number, b: number, amps: number, g: number) {
    if (a !== b) {
      if (a >= 0) this.flow[a] += amps
      if (b >= 0) this.flow[b] -= amps
      if (this.jacobian) this.slope(a, b, a, b, g)
    }
    this.peak = Math.max(this.peak, Math.abs(amps))
    return amps
  }

  junction(a: number, b: number, x: number, y: number, v: number, scale: number, bias: number, gain: number, sign = 1) {
    const e = (v - bias) / scale
    const near = Math.exp(Math.min(e, 8))
    const floor = Math.exp(-bias / scale)
    const g = gain / (1 - floor)
    const amps = g * (near + junctionLimit * Math.max(0, e - 8) - floor)
    if (this.jacobian) this.slope(a, b, x, y, (sign * g * near) / scale)
    return this.stamp(a, b, amps, 0)
  }

  sample(seconds: number, jacobian: boolean) {
    this.jacobian = jacobian
    this.peak = 0
    this.flow.fill(0)
    if (jacobian) this.matrix.fill(0)
    for (let i = 0; i < this.nodes.length; i++) {
      this.flow[i] = leak * this.point[i]
      if (jacobian) this.add(i, i, leak)
    }
    for (const part of this.parts) {
      const { data, x, y, z, branch } = part
      const a = x < 0 ? part.a.value : this.point[x]
      const b = y < 0 ? part.b.value : this.point[y]
      const v = a - b
      let amps = 0,
        base = 0
      switch (data.is) {
        case 'resistor':
          amps = this.stamp(x, y, v / data.ohms, 1 / data.ohms)
          break
        case 'switch':
          if (data.closed) amps = this.stamp(x, y, v * 20, 20)
          break
        case 'source':
          if (!data.open) amps = this.stamp(x, y, (v - data.volts) / data.ohms, 1 / data.ohms)
          break
        case 'diode':
          amps = this.junction(x, y, x, y, v, 0.05, data.drop, data.at)
          if (data.zener !== undefined) amps -= this.junction(y, x, y, x, -v, 0.05, data.zener, data.at)
          break
        case 'capacitor':
          if (branch < 0) break
          if (data.farads === 0) {
            this.flow[branch] = this.point[branch]
            if (jacobian) this.add(branch, branch, 1)
            break
          }
          amps = this.stamp(x, y, this.point[branch], 0)
          const ohms = Math.max(1e-10, seconds / data.farads)
          this.flow[branch] = v - part.memory - ohms * amps
          if (jacobian) {
            this.add(branch, branch, -ohms)
            this.add(x, branch, 1)
            this.add(y, branch, -1)
            this.add(branch, x, 1)
            this.add(branch, y, -1)
          }
          break
        case 'inductor': {
          const keep = data.henries / (data.henries + seconds * data.ohms)
          const g = (seconds * keep) / data.henries
          amps = this.stamp(x, y, g * v + keep * part.memory, g)
          break
        }
        case 'npn':
        case 'pnp': {
          const sign = data.is === 'npn' ? 1 : -1
          const c = z < 0 ? part.c.value : this.point[z]
          const be = sign * (c - b),
            bc = sign * (c - a)
          const forward = this.junction(x, y, z, y, be, 0.026, 0.66, sign * 0.001, sign)
          const reverse = this.junction(y, x, z, x, bc, 0.026, 0.66, sign * 0.001, sign)
          const reverseBase = this.junction(z, x, z, x, bc, 0.026, 0.66, sign * 0.005, sign)
          base = this.junction(z, y, z, y, be, 0.026, 0.66, (sign * 0.001) / data.gain, sign) + reverseBase
          amps = forward - reverse - reverseBase
          break
        }
        case 'nmos':
        case 'pmos': {
          const sign = data.is === 'nmos' ? 1 : -1
          const c = z < 0 ? part.c.value : this.point[z]
          const low = sign * v >= 0
          const on = Math.max(0, Math.min(1, sign * (c - (low ? b : a)) - data.threshold))
          const g = (on * on * (3 - 2 * on)) / data.ohms
          amps = this.stamp(x, y, g * v, g)
          if (jacobian) this.slope(x, y, z, low ? y : x, (sign * v * 6 * on * (1 - on)) / data.ohms)
          amps += this.junction(x, y, x, y, -sign * v, 0.05, 0.72, -sign * 0.02, -sign)
          break
        }
      }
      part.next = amps
      part.nextBase = base
    }
    let error = 0
    for (let i = 0; i < this.n; i++) error = Math.max(error, Math.abs(this.flow[i]))
    return error
  }

  step(seconds: number) {
    let error = this.sample(seconds, true)
    for (let i = 0; i < 64 && error > 2e-13 + this.peak * 1e-10; i++) {
      for (let j = 0; j < this.n; j++) this.delta[j] = -this.flow[j]
      if (!linear(this.matrix, this.delta, this.n)) break
      this.last.set(this.point)
      let move = 1
      if (this.nonlinear) {
        for (const part of this.parts) {
          const { data, x, y, z } = part
          const a = x < 0 ? 0 : this.delta[x],
            b = y < 0 ? 0 : this.delta[y],
            c = z < 0 ? 0 : this.delta[z]
          const va = x < 0 ? part.a.value : this.point[x],
            vb = y < 0 ? part.b.value : this.point[y],
            vc = z < 0 ? part.c.value : this.point[z]
          switch (data.is) {
            case 'diode':
              move = Math.min(move, junctionStep(va - vb, a - b, data.drop))
              if (data.zener !== undefined) move = Math.min(move, junctionStep(vb - va, b - a, data.zener))
              break
            case 'npn':
            case 'pnp': {
              const sign = data.is === 'npn' ? 1 : -1
              move = Math.min(move, junctionStep(sign * (vc - va), sign * (c - a), 0.66), junctionStep(sign * (vc - vb), sign * (c - b), 0.66))
              break
            }
            case 'nmos':
            case 'pmos': {
              const sign = data.is === 'nmos' ? 1 : -1
              move = Math.min(move, junctionStep(sign * (vb - va), sign * (b - a), 0.72))
              break
            }
          }
        }
      }
      let better = false
      for (let trial = 0; trial < 16; trial++, move *= 0.5) {
        for (let j = 0; j < this.n; j++) this.point[j] = this.last[j] + move * this.delta[j]
        const next = this.sample(seconds, false)
        if (next <= 2e-13 + this.peak * 1e-10) return true
        if (next < error) {
          better = true
          break
        }
      }
      if (!better) {
        this.point.set(this.last)
        error = this.sample(seconds, false)
        break
      }
      error = this.sample(seconds, true)
    }
    return error <= 2e-13 + this.peak * 1e-10
  }

  join(a: number, b: number) {
    const seen = this.seen
    if (a >= 0 && !seen[a] && (b < 0 || seen[b])) {
      seen[a] = 1
      return true
    }
    if (b >= 0 && !seen[b] && (a < 0 || seen[a])) {
      seen[b] = 1
      return true
    }
    return false
  }

  held() {
    this.seen.fill(0)
    let changed = true
    while (changed) {
      changed = false
      for (const { data, x, y, z } of this.parts) {
        if ((data.is === 'source' && data.open) || (data.is === 'switch' && !data.closed) || (data.is === 'capacitor' && !data.farads)) continue
        if (this.join(x, y)) changed = true
        if ((data.is === 'npn' || data.is === 'pnp') && (this.join(z, y) || this.join(z, x))) changed = true
      }
    }
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i].held = Boolean(this.seen[i])
  }

  solve(seconds: number) {
    this.dirty = false
    if (!this.dynamic && this.recall()) return
    for (let i = 0; i < this.nodes.length; i++) this.point[i] = this.value(this.nodes[i])
    this.active = undefined
    const steps = seconds > 0 && this.dynamic ? 32 : 1
    let ok = true
    for (let step = 0; step < steps; step++) {
      const dt = seconds / steps
      ok = this.step(dt)
      if (!ok && this.nonlinear) {
        const error = this.sample(dt, false)
        this.retry.set(this.point)
        this.point.fill(0)
        ok = this.step(dt)
        if (!ok && this.sample(dt, false) > error) {
          this.point.set(this.retry)
          this.sample(dt, false)
        }
      }
      if (seconds > 0) {
        for (const part of this.parts) {
          if (part.data.is === 'capacitor' && part.data.farads > 0) {
            const a = part.x < 0 ? part.a.value : this.point[part.x]
            const b = part.y < 0 ? part.b.value : this.point[part.y]
            part.memory = a - b
          }
          if (part.data.is === 'inductor') part.memory = part.next
        }
      }
    }
    for (let i = 0; i < this.nodes.length; i++) this.nodes[i].value = finite(this.point[i])
    this.held()
    this.nextLoads.fill(0)
    for (const part of this.parts) {
      const amps = (part.amps = finite(part.next)),
        base = finite(part.nextBase)
      if (part.railA >= 0) this.nextLoads[part.railA] += amps
      if (part.railB >= 0) this.nextLoads[part.railB] -= amps + base
      if (part.railC >= 0) this.nextLoads[part.railC] += base
    }
    if (this.boundary.length) this.publishLoads(this.nextLoads)
    if (!this.dynamic && ok) this.remember()
  }
}

export const volt: MakeVolt = (elements) => {
  const nodes = new Map<string, Node>(),
    parts = new Map<string, Part>()
  const rails: RailQueue = { list: [], count: 0 },
    dirty: Island[] = []
  let moving: Island[] = [],
    dirtyCount = 0,
    rebuild = true

  function node(name: string) {
    let found = nodes.get(name)
    if (!found) {
      found = {
        value: 0,
        held: name === '0',
        ground: name === '0',
        rail: false,
        soft: false,
        index: -1,
        load: 0,
        queued: false,
        drive: 0,
        sources: [],
        dependents: [],
      }
      nodes.set(name, found)
    }
    return found
  }
  const ground = node('0')
  for (const element of elements) {
    const data = { ...element }
    clean(data)
    let a = ground,
      b = ground,
      c = ground
    switch (data.is) {
      case 'diode':
        a = node(data.a)
        b = node(data.k)
        break
      case 'npn':
      case 'pnp':
        a = node(data.c)
        b = node(data.e)
        c = node(data.b)
        break
      case 'nmos':
      case 'pmos':
        a = node(data.d)
        b = node(data.s)
        c = node(data.g)
        break
      default:
        if ('a' in data) {
          a = node(data.a)
          b = node(data.b)
        }
    }
    parts.set(data.id, {
      data,
      a,
      b,
      c,
      x: -1,
      y: -1,
      z: -1,
      branch: -1,
      key: 0,
      index: 0,
      railA: -1,
      railB: -1,
      railC: -1,
      amps: 0,
      next: 0,
      nextBase: 0,
      memory: 0,
    })
  }

  function split() {
    dirtyCount = 0
    moving = []
    rails.count = 0
    for (const node of nodes.values()) {
      if (node.island) node.value = node.island.value(node)
      node.island = undefined
      node.index = -1
      node.rail = false
      node.load = 0
      node.queued = false
      node.drive = 0
      node.sources.length = 0
      node.dependents.length = 0
    }
    for (const part of parts.values()) {
      part.amps = 0
      part.island = undefined
      const rail = railOf(part)
      if (rail && !rail.soft) {
        rail.rail = true
        rail.sources.push(part)
      }
    }

    const groups = new Map<Node, { nodes: Node[]; parts: Part[] }>()
    const list: { nodes: Node[]; parts: Part[] }[] = []
    function group() {
      const result = { nodes: new Array<Node>(), parts: new Array<Part>() }
      list.push(result)
      return result
    }
    for (const part of parts.values()) {
      if (railOf(part)?.rail) continue
      const pins = [part.a, part.b, part.c].filter((pin) => !pin.ground && !pin.rail)
      const own = pins.map((pin) => groups.get(pin)).find((found) => found) ?? group()
      own.parts.push(part)
      for (const pin of pins) {
        const before = groups.get(pin)
        if (before === own) continue
        if (before) {
          own.nodes.push(...before.nodes)
          own.parts.push(...before.parts)
          for (const moved of before.nodes) groups.set(moved, own)
          before.parts.length = before.nodes.length = 0
        } else {
          own.nodes.push(pin)
          groups.set(pin, own)
        }
      }
    }

    const uses = new Map<Node, Set<(typeof list)[number]>>()
    for (const own of list) {
      for (const { a, b, c } of own.parts) {
        for (const pin of [a, b, c])
          if (pin.rail) {
            let used = uses.get(pin)
            if (!used) uses.set(pin, (used = new Set()))
            used.add(own)
          }
      }
    }
    let again = false
    for (const pin of nodes.values()) {
      if (!pin.rail) continue
      const used = uses.get(pin)
      if (used && used.size > 1) {
        if ([...used].some((own) => own.parts.some(reactive))) {
          pin.soft = true
          again = true
        }
        drive(pin)
        pin.held = true
      } else {
        pin.rail = false
        const own = used?.values().next().value ?? group()
        own.nodes.push(pin)
        own.parts.push(...pin.sources)
      }
    }
    if (again) return false

    for (const own of list) {
      if (!own.parts.length) continue
      const island = new Island(own.nodes, own.parts, rails)
      dirty[dirtyCount++] = island
      if (island.dynamic) moving.push(island)
    }
    return true
  }

  function drive(rail: Node) {
    let g = 0,
      target = 0
    for (const { data, a } of rail.sources)
      if (data.is === 'source') {
        g += 1 / data.ohms
        target += (a === rail ? data.volts : -data.volts) / data.ohms
      }
    rail.drive = g
    rail.value = target / g
  }

  function queue(island: Island) {
    if (island.dirty) return
    island.dirty = true
    dirty[dirtyCount++] = island
  }

  function changeRail(rail: Node) {
    const before = rail.value
    drive(rail)
    if (rail.value !== before)
      for (const island of rail.dependents) {
        island.boundaryState()
        queue(island)
      }
    loadRail(rail, 0, rails)
  }

  function set(id: string, change: Change) {
    const part = parts.get(id)
    if (!part) return
    const { data, island } = part
    if (data.is === 'source' && change.ohms === undefined && change.open === undefined && change.volts !== undefined) {
      const volts = limit(change.volts, -1e6, 1e6)
      if (volts === data.volts) return
      data.volts = volts
      if (rebuild) return
      if (island) {
        if (!island.dynamic) island.key[part.key + 1] = data.open ? 0 : volts
        queue(island)
      } else {
        const rail = railOf(part)
        if (rail) changeRail(rail)
      }
      return
    }
    const before = railOf(part)
    let changed = false
    if ('ohms' in data && change.ohms !== undefined) {
      const ohms = resistance(change.ohms)
      if (ohms !== data.ohms) {
        data.ohms = ohms
        changed = true
      }
    }
    if (data.is === 'source') {
      if (change.volts !== undefined) {
        const volts = limit(change.volts, -1e6, 1e6)
        if (volts !== data.volts) {
          data.volts = volts
          changed = true
        }
      }
      if (change.open !== undefined && Boolean(data.open) !== change.open) {
        data.open = change.open
        changed = true
      }
    }
    if (data.is === 'switch' && change.closed !== undefined && data.closed !== change.closed) {
      data.closed = change.closed
      changed = true
    }
    if (data.is === 'capacitor' && change.farads !== undefined) {
      const farads = limit(change.farads, 0, 1e9)
      if (farads !== data.farads) {
        data.farads = farads
        changed = true
      }
    }
    if (!changed || rebuild) return
    if (before !== railOf(part)) rebuild = true
    else if (island) {
      if (!island.dynamic) island.state(part)
      queue(island)
    } else if (before) changeRail(before)
  }

  return {
    set,
    solve(ns) {
      const seconds = ns > 0 && (moving.length || rebuild) ? limit(ns, 0, 1e21) / 1e9 : 0
      do {
        if (rebuild) {
          while (!split()) {}
          rebuild = false
        }
        for (let i = 0; i < dirtyCount; i++) if (!dirty[i].dynamic) dirty[i].solve(0)
        // A rail under appreciable load needs its series resistance in the matrix.
        for (let i = 0; i < rails.count; i++) {
          const rail = rails.list[i]
          rail.queued = false
          if (Math.abs(rail.load / rail.drive) > 0.001) {
            rail.soft = true
            rebuild = true
          }
        }
        rails.count = 0
      } while (rebuild)
      if (seconds > 0) for (const island of moving) island.solve(seconds)
      else if (moving.length) for (let i = 0; i < dirtyCount; i++) if (dirty[i].dynamic) dirty[i].solve(0)
      dirtyCount = 0
    },
    volts(name) {
      const node = nodes.get(name)
      return node?.island ? node.island.volts(node) : node?.held ? node.value : undefined
    },
    amps(id) {
      const part = parts.get(id)
      if (!part) return 0
      if (part.island) return part.island.amps(part)
      if (part.data.is !== 'source') return 0
      const rail = railOf(part)
      if (!rail?.rail) return 0
      const sign = part.a === rail ? 1 : -1
      return finite((sign * rail.value - part.data.volts - (sign * rail.load) / rail.drive) / part.data.ohms)
    },
  }
}
