import type { Kind } from '../../work/kind'
import { roles, split, type Styles } from './data'

const known = new Set(Object.keys(roles))
export const piece: Kind['piece'] = {
  // The document keeps its own look. Styles it does not have come along.
  also(from, to) {
    const styles = split(to).styles as Styles,
      used = new Set([...from.values()].map((i) => i.style))
    const missing = Object.entries((split(from).styles as Styles).names ?? {}).filter(([name]) => used.has(name) && !name.includes('/') && !styles.names?.[name])
    // Styles both start with, such as Heading 1, stay as they are here.
    const own = missing.filter(([name]) => !known.has(name))
    return own.length && to.has(styles.id) ? [{ id: styles.id, set: Object.fromEntries(own.map(([name, look]) => ['names/' + name, look])) }] : []
  },
}
