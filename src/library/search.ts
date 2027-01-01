type Searchable = { title: string; group: string; tags: string[] }

const normalized = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
const terms = new WeakMap<Searchable, { title: string; words: string[] }>()
function near(a: string, b: string) {
  if (b.startsWith(a)) return 0
  if (b.includes(a)) return 1
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return Infinity
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1)) return 3
  if (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return 3
  return Infinity
}
export function searchAssets<T extends Searchable>(assets: T[], query = '', group = '') {
  const words = normalized(query).slice(0, 8)
  const list = group ? assets.filter((a) => a.group === group) : assets
  if (!words.length) return list
  return list.flatMap((asset) => {
    let each = terms.get(asset)
    if (!each) {
      each = { title: normalized(asset.title).join(' '), words: normalized([asset.title, asset.group, ...asset.tags].join(' ')) }
      terms.set(asset, each)
    }
    let score = each.title.startsWith(words.join(' ')) ? -8 : each.title.includes(words.join(' ')) ? -4 : 0
    for (const word of words) {
      let best = Infinity
      for (const entry of each.words) {
        best = Math.min(near(word, entry), best)
        if (best === 0) break
      }
      if (!Number.isFinite(best)) return []
      score += best
    }
    return [{ asset, score }]
  }).sort((a, b) => a.score - b.score).map(({ asset }) => asset)
}
