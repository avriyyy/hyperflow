// What the parts of the simulation say to each other. Everything runs in one worker of the engine: the chips, the
// electricity and the parts. `host.ts` stands between them, so a part never knows which chip is on the other end.
import type { Part } from '../kit'

// Time on the board in nanoseconds since the start. A whole number.
export type Ns = number
export const us = 1000,
  ms = 1_000_000,
  second = 1_000_000_000

// ---- chips ----

// What a pin of a chip does to its wire. `volts` is for a DAC, `high` is what the supply of the chip makes of a 1.
export type Pad = { does: 'in' | 'up' | 'down' | 'out' | 'dac'; level: 0 | 1; volts?: number }
// One device on a bus. The chip calls these in the order things happen on the wire, at the time `now()` of its chip.
export type I2CDevice = {
  // Where it answers (7 bits). Known before the program starts.
  addresses: number[]
  // The chip calls this after it got the device. True when it takes part.
  start(address: number, reads: boolean): boolean
  // Returns whether it takes the byte.
  write(byte: number): boolean
  read(): number
  stop(): void
}
// `select` with the level of its CS line: false when it is chosen. Data by whole bytes, both ways at once.
export type SPIDevice = { transfer(byte: number): number }
export type Uart = { tx?: string; rx?: string; baud: number }
export type ChipHooks = {
  // A pad changed at `at`. Called in the order of time, also for PWM edges up to 50 kHz unless `plain` is false for the pad.
  pad(io: string, pad: Pad, at: Ns): void
  // Fast PWM made by hardware that nobody watches edge by edge. It holds until the next pad() or pwm() of this pin.
  pwm(io: string, duty: number, hz: number, at: Ns): void
  // A byte left the hardware UART at this pin.
  sent(io: string, byte: number, baud: number, at: Ns): void
  // One I2C bus of the chip as its hardware runs it: which device answers on these two pins? undefined is no answer.
  i2c(sda: string, scl: string, address: number, reads: boolean, at: Ns): I2CDevice | undefined
  // A byte left the hardware SPI. The host finds the device by the CS lines that are low, and gives its answer back.
  spi(pins: { sck: string; mosi: string; miso: string }, byte: number, at: Ns): number
  // Something the person must know: a crash with its reason, a part of the chip that is not simulated.
  said(what: 'crash' | 'note', text: string): void
}
export type Program = {
  // What arduino-cli made: the .hex, .elf or .bin files, or the folder of this computer they are in.
  files?: Record<string, Uint8Array>
  folder?: string
  fqbn: string
  // The network the program asks for. The simulated one has the same name.
  wifi?: { ssid: string; password: string }
  // Where the numbers of its loops stand in memory (control.ts): those it saw, those a person set, and a bit for each that is set.
  loops?: { seen: number; set: number; bits: number; count: number }
}
// What hangs on the buses of a chip, for one that has to know it before it starts.
export type Wiring = {
  i2c: { sda: string; scl: string; address: number }[]
  spi: { cs: string; sck: string; mosi: string; miso: string }[]
  uart: { tx: string; rx: string; baud: number }[]
}
export interface Chip {
  // Volts of a 1, clock in Hz.
  readonly high: number
  readonly now: Ns
  // Runs to this time or a few cycles beyond it. May be called again and again with a later time.
  run(until: Ns): void | Promise<void>
  // The digital level on a pad as the outside makes it. Between runs it counts from now, inside of a hook from that moment.
  // With `at` (later than now) it happens at that time to the cycle: this is how a DHT22 or an HC-SR04 answers.
  set(io: string, level: 0 | 1, at?: Ns): void
  // A wave on one pad, exact to the cycle: levels with the time each one lasts, beginning at `at`.
  wave(io: string, steps: [level: 0 | 1, ns: Ns][], at?: Ns): void
  // Volts on an analog input.
  analog(io: string, volts: number): void
  // A byte arrives at the hardware UART that listens on this pin. False when none does.
  receive(io: string, byte: number): boolean
  // Which pads need every edge at its time. The others may come once per run().
  watch(ios: Set<string>): void
  reset(): void
  // The numbers of its loops, and one that a person turned. Without `turn` they need a new build.
  numbers?(): number[]
  turn?(slot: number, value: number): void
  // 0 to 1: how much of its time the program slept. Only for the bar that says how the simulation keeps up.
  readonly idle?: number
  end(): void | Promise<void>
}
export type MakeChip = (program: Program, part: Part, hooks: ChipHooks, wiring?: Wiring) => Promise<Chip>

// ---- electricity ----

// Nodes are nets, or names of a part's own that begin with "~". Node "0" is the ground everything is measured from.
export type Element = { id: string } & (
  | { is: 'resistor'; a: string; b: string; ohms: number }
  | { is: 'capacitor'; a: string; b: string; farads: number }
  | { is: 'inductor'; a: string; b: string; henries: number; ohms: number }
  // A source behind a resistance, from `b` (minus) to `a` (plus). `open` is one that lets go. The pins of chips are these too.
  | { is: 'source'; a: string; b: string; volts: number; ohms: number; open?: boolean }
  // `drop` volts at `at` amperes (20 mA for an LED). `zener` is where it opens backwards.
  | { is: 'diode'; a: string; k: string; drop: number; at: number; zener?: number }
  | { is: 'npn' | 'pnp'; b: string; c: string; e: string; gain: number }
  | { is: 'nmos' | 'pmos'; g: string; d: string; s: string; threshold: number; ohms: number }
  | { is: 'switch'; a: string; b: string; closed: boolean }
)
export type Change = Partial<{ ohms: number; volts: number; closed: boolean; open: boolean; farads: number }>
export interface Volt {
  set(id: string, change: Change): void
  // Solves what changed since the last time. `ns` is how long this state lasts, for capacitors and coils, 0 for "now".
  solve(ns: Ns): void
  // Volts against node "0". A node that hangs in the air gives undefined.
  volts(node: string): number | undefined
  // Amperes through it, from a to b (diode: a to k, transistor: into c or d).
  amps(id: string): number
}
export type MakeVolt = (elements: Element[]) => Volt

// ---- parts ----

// What a part shows. `live.ts` moves the pictures with it. Lamps, contacts and knobs are named as in the picture (data-live).
export type Shown = {
  light?: Record<string, { on: number; color?: string }>
  // Degrees of a horn, knob or needle.
  turn?: number
  // Turns a second, negative for the other way round.
  spin?: number
  closed?: Record<string, boolean>
  press?: Record<string, boolean>
  sound?: { hz: number; level: number }
  air?: 'sends' | 'hears'
  sense?: number
  // The picture on a display: one byte (0 to 255) or three (rgb) for each pixel, or text for a character display.
  screen?: { w: number; h: number; mono?: Uint8Array; rgb?: Uint8Array; text?: string[]; glyphs?: number[][]; on?: string; ink?: string }
  // One sentence. The part is dark and does nothing until the next run.
  broken?: string
  // A few letters for the label: "90°", "12 mA", "closed".
  label?: string
}
export interface PartCtx {
  readonly part: Part
  now(): Ns
  setting(name: string): string | number | undefined
  // What the person or the scenario set: temperature, distance, how far a knob is turned.
  feel(name: string): string | number | undefined
  // Volts at a pin against ground, 0 when it hangs in the air.
  volts(pin: string): number
  // Amperes through one of its own elements, by the id it gave it, as an average over the last millisecond.
  amps(id: string, warm?: true): number
  level(pin: string): 0 | 1
  // It has its supply: between the pins that need it and ground there are enough volts.
  powered(): boolean
  // Changes one of its own elements.
  put(id: string, change: Change): void
  // Puts a level on a pin, or lets go with null. `at` is later than now.
  drive(pin: string, level: 0 | 1 | null, at?: Ns): void
  wave(pin: string, steps: [level: 0 | 1, ns: Ns][], at?: Ns): void
  analog(pin: string, volts: number): void
  after(ns: Ns, then: () => void): () => void
  // Every edge on this pin, at its time. A pin nobody watches costs nothing.
  watch(pin: string, on: (level: 0 | 1, at: Ns) => void): void
  // Its place on a bus. Works for the hardware of the chip and for one that a library makes with plain pins.
  i2c(sda: string, scl: string, device: I2CDevice): void
  // `cs` left out is a part that always listens.
  spi(pins: { sck: string; data: string; answer?: string; cs?: string }, device: SPIDevice & { chosen?(yes: boolean): void }): void
  // Bytes that arrive at its `rx`. Gives back what sends bytes out of its `tx`.
  uart(pins: { rx?: string; tx?: string }, baud: number, got: (byte: number) => void): (bytes: Uint8Array | number[]) => void
  // Merged into what it shows. Cheap to call often: it is sent at most 30 times a second.
  show(now: Shown): void
  // It burned out, with the reason in one sentence.
  broke(why: string): void
}
export type Running = {
  // Every millisecond, after the electricity. For lamps, motors and what changes by itself.
  tick?(): void
  // The person moved a slider or a knob.
  feels?(name: string): void
  // A button, a key of a keypad ("5"), a switch: down and up.
  press?(name: string, down: boolean): void
  // The board was reset or lost its supply.
  reset?(): void
}
export type Model = {
  // What is inside, between its pins (by their names) and nodes of its own ("~a"). Plain resistance, diodes, coils.
  inside?(setting: (name: string) => string | number | undefined, feel: (name: string) => string | number | undefined): Element[]
  // What it does. A part with only `inside` works without it.
  start?(on: PartCtx): Running | void
}
export type Models = Record<string, Model>
