// Where the names of a program stand in the memory of its chip, from the 32 bit .elf the compiler wrote.
export function symbols(file: Buffer, names: string[]): Map<string, number> {
  const out = new Map<string, number>()
  if (file.readUInt32BE(0) !== 0x7f454c46 || file[4] !== 1) return out
  const sections = file.readUInt32LE(32),
    size = file.readUInt16LE(46),
    count = file.readUInt16LE(48)
  for (let i = 0; i < count; i++) {
    const at = sections + i * size
    // The table of symbols, and the strings it points into.
    if (file.readUInt32LE(at + 4) !== 2) continue
    const from = file.readUInt32LE(at + 16),
      end = from + file.readUInt32LE(at + 20),
      strings = file.readUInt32LE(sections + file.readUInt32LE(at + 24) * size + 16)
    for (let s = from; s < end; s += 16) {
      const name = strings + file.readUInt32LE(s)
      for (const n of names) if (file[name + n.length] === 0 && file.toString('latin1', name, name + n.length) === n) out.set(n, file.readUInt32LE(s + 4))
    }
  }
  return out
}
