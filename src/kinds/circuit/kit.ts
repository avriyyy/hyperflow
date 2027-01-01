// What a part is, as plain data. What it looks like comes from its picture, where the pins stand too.
export const cans = ['in', 'out', 'pwm', 'adc', 'dac', 'touch', 'sda', 'scl', 'sck', 'mosi', 'miso', 'cs', 'tx', 'rx'] as const
export type Can = (typeof cans)[number]
export type Pin = {
  ground?: true
  // Volts it gives to others, or the least and the most it needs itself.
  gives?: number
  needs?: [number, number]
  // A pin of a chip: its number in code, what it can do, the most volts it stands, and what it puts out.
  io?: string
  can?: Can[]
  most?: number
  high?: number
  // What the part wants from the pin on the other end.
  wants?: Can
  // Said when it is used: a pin that decides how the chip starts, or one that is not free.
  care?: string
  // Connected to nothing inside.
  free?: true
}
export type Setting =
  | { kind: 'number'; label: string; unit: string; start: number; min: number; max: number; common?: number[] }
  | { kind: 'choice'; label: string; start: string; choices: [value: string, label: string][] }
export type ChipKind = 'avr' | 'esp' | 'pico' | 'arm'
export type Part = {
  id: string
  name: string
  // The word for one of them in a list: "Air sensor" is DHT22 1, LED 1.
  short: string
  // The letter of its number in a schematic.
  ref: string
  group: Group
  words: string
  about: string
  pins: Record<string, Pin>
  // Pins that are the same piece of metal inside.
  joins?: string[][]
  set?: Record<string, Setting>
  // What a person can change while it runs, such as the temperature a sensor feels.
  feels?: Record<string, Setting>
  // Goes into the holes of a breadboard.
  plugs?: true
  address?: string[]
  library?: string
  // Milliamperes it takes from its supply when it works.
  draws?: number
  // Has a program.
  chip?: { name: string; fqbn: string; runs: ChipKind | false }
}
export const groups = ['Boards', 'Breadboards', 'Basics', 'Input', 'Sensors', 'Displays', 'Outputs', 'Radio', 'Chips', 'Power', 'Connectors'] as const
export type Group = (typeof groups)[number]

export const ground: Pin = { ground: true }
export const gives = (volts: number): Pin => ({ gives: volts })
export const needs = (least: number, most = least): Pin => ({ needs: [least, most] })
export const free: Pin = { free: true }
