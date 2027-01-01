// Avatar, cursor and outlines share one colour. Neighbours in this list are
// far apart, and white text stays readable on each. Pink is Hyperflow itself.
export const palette = ['#1769e0', '#c25400', '#3d8000', '#8a3ffc', '#8f6200', '#0a7ea4', '#b0172a', '#00796b']
// One nobody has right now, and never the same twice in a row.
export function anyOf(seen: string[], latest: string) {
  const free = palette.filter((c) => c !== latest && !seen.includes(c)),
    from = free.length ? free : palette.filter((c) => c !== latest)
  return from[Math.floor(Math.random() * from.length)]
}
