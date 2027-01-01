import { read } from '../../src/docs/markdown'
import privacy from './pages/privacy.md?raw'
import terms from './pages/terms.md?raw'
import use from './pages/acceptable-use.md?raw'

export const legal = new Map(
  Object.entries({ privacy, terms, 'acceptable-use': use }).map(([slug, source]) => [slug, read(source)]),
)
// The day the texts were last changed. Change it together with them.
export const changed = 'January 1, 2027'
