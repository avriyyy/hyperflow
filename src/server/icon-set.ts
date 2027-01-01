import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// The drawings of Lucide icons by the names that code imports them with.
export async function namedIcons(names: string[]) {
  const all = (await import('lucide-react')) as Record<string, unknown>
  const found: Record<string, string> = {}
  for (const name of names.slice(0, 300)) {
    if (name === 'Icon' || !/^[A-Z][A-Za-z0-9]{0,60}$/.test(name) || !Object.hasOwn(all, name)) continue
    const icon = all[name]
    if (!icon || typeof icon !== 'object') continue
    try {
      const svg = renderToStaticMarkup(createElement(icon as ComponentType))
      if (svg.startsWith('<svg') && svg.length > 200) found[name] = svg
    } catch {
      // Some exports are helpers, not drawings.
      continue
    }
  }
  return found
}

// Icons found by a word, each as one path on a square of 24.
type Shape = { tagName: string; getAttribute(name: string): string | null; hasAttribute(name: string): boolean }
const usual =
  'User Users House Building2 Phone Mail MessageCircle Calendar Clock MapPin Globe Search Check X Plus ArrowRight ArrowUpRight TrendingUp TrendingDown ChartColumn ChartPie Target Trophy Lightbulb Rocket Heart Star ThumbsUp Shield Lock Key CreditCard Wallet ShoppingCart Package Truck Leaf Sun Cloud Coffee Camera Image Video Music Book GraduationCap Briefcase FileText Folder Settings Wrench Laptop Smartphone Wifi Database'.split(' ')
let names: string[] | undefined
export async function findIcons(word: string) {
  const [all, { pathOf, simplePath }] = await Promise.all([import('lucide-react') as Promise<Record<string, unknown>>, import('../studio/svg-shapes')])
  names ??= Object.keys((all as { icons: object }).icons)
  const spaced = (n: string) => n.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()
  const words = word.trim().toLowerCase().split(/[\s-]+/).filter(Boolean).slice(0, 5)
  const near = (n: string) => (n === words.join(' ') ? 0 : n.startsWith(words[0]) ? 1 : 2)
  const found = words.length
    ? names
        .map((n) => [n, spaced(n)])
        .filter(([, n]) => words.every((w) => n.includes(w)))
        .sort((a, b) => near(a[1]) - near(b[1]) || a[1].length - b[1].length)
        .slice(0, 60)
        .map(([n]) => n)
    : usual
  const svgs = await namedIcons(found)
  return Object.entries(svgs).map(([name, svg]) => {
    const d = [...svg.slice(svg.indexOf('>') + 1).matchAll(/<(\w+)([^>]*)>/g)]
      .map(([, tagName, rest]) => {
        const own = new Map([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))
        return pathOf({ tagName, getAttribute: (n) => own.get(n) ?? null, hasAttribute: (n) => own.has(n) } satisfies Shape)
      })
      .filter(Boolean)
      .map(simplePath)
      .join('')
    return { name: spaced(name), path: d }
  })
}
