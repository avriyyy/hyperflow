import type { Part } from './kit'

const hosts: Record<string, readonly string[]> = {
  'esp32-expansion-30': ['esp32-devkit-v1'],
  'nano-expansion-shield': ['arduino-nano'],
  'uno-sensor-shield': ['arduino-uno-r3', 'arduino-uno-r4-wifi'],
}

export function shieldHosts(part: string): readonly string[] {
  return hosts[part] ?? []
}

export function shieldPins(shield: Part, board: Part): [string, string][] {
  if (!shieldHosts(shield.id).includes(board.id)) return []
  const byIO = new Map(Object.entries(board.pins).flatMap(([name, pin]) => pin.io === undefined ? [] : [[pin.io, name]]))
  return Object.entries(shield.pins).flatMap(([name, pin]) => {
    const target = board.pins[name] ? name
      : shield.id === 'esp32-expansion-30' && name === '5V' ? 'VIN'
      : pin.io === undefined ? undefined : byIO.get(pin.io)
    return target && board.pins[target] ? [[name, target]] : []
  })
}
