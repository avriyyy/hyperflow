import type { Kind } from '../../work/kind'

export const piece: Kind['piece'] = {
  fit(_, to) {
    const names = new Set([...to.values()].filter((i) => i.type === 'sheet').map((i) => String(i.name).toLowerCase()))
    return (item) => {
      if (item.type !== 'sheet') return item
      const name = String(item.name)
      let next = name
      for (let n = 2; names.has(next.toLowerCase()); n++) next = name.slice(0, 27) + ' ' + n
      names.add(next.toLowerCase())
      return { ...item, name: next }
    }
  },
}
